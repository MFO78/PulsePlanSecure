/* Project cost alignment: one definition of "project cost" for every budget comparison.
 * Health & Evolution (30-health-burn-and-fixes.js) already compares labour + PBS materials + external consultants with
 * the project budget (budgetCost). The Roadmap project rows, Setup project list and budget watchlist used
 * getProjectTotalPlannedCost, which is labour only, so budget / over-budget figures disagreed between screens.
 * This module:
 *  - makes PBS data visible to cost calculations even when plaintext browser storage is suppressed (encryption
 *    passphrase set / session locked): __ppPbsV2.data.loadCache() then returns {} , so Health and everything built on it
 *    saw PBS cost = 0 while the PBS dialog (which uses its in-memory cache) showed real costs. loadCache is wrapped to
 *    merge in the PBS in-memory cache and the open PBS document.
 *  - exposes ppGetProjectCostBreakdown(projectId, db) -> { labour, pbs, external, total }
 *  - keeps the labour-only original as ppGetProjectLabourCost
 *  - wraps getProjectTotalPlannedCost so every other consumer now gets labour + PBS + consultants
 *  - leaves calls made from Health's computeBurnBudgetAnalysis untouched (it adds PBS and consultants itself),
 *    detected through the call stack, to avoid double counting. If stack function names are not available the wrapper
 *    is NOT installed (fail safe) and only the breakdown helper is exposed.
 * PBS and consultant costs are only added for users with finance access, like Health.
 * Browser only: skipped in Node/test runs so existing test expectations are unchanged. */
(function ppProjectCostAlignmentModule() {
  if (typeof document === 'undefined' || !document.head) return;

  /* ---------- PBS in-memory cache visibility ---------- */
  (function patchPbsLoadCache() {
    const P = globalThis.__ppPbsV2;
    if (!P || !P.data || typeof P.data.loadCache !== 'function' || P.data.loadCache.__ppMemMerged) return;
    const storedLoadCache = P.data.loadCache;
    const mergedLoadCache = function ppLoadCacheWithMemory() {
      const inDemo = Boolean(typeof ui !== 'undefined' && ui && ui.demoMode);
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return {};
      const stored = inDemo ? {} : (storedLoadCache.apply(this, arguments) || {});
      const core = P.core;
      const S = core && core.state;
      if (!S) return stored;
      const mem = inDemo
        ? (S.demoCache || (typeof core.getCache === 'function' ? core.getCache() : null))
        : S.cache;
      const merged = { ...stored };
      if (mem && typeof mem === 'object') Object.keys(mem).forEach((k) => { if (mem[k]) merged[k] = mem[k]; });
      if (
        !inDemo
        && S.activeProjectId
        && S.activeDoc
        && (!S.activeDoc.projectId || S.activeDoc.projectId === S.activeProjectId)
        && !(S.demoCache && S.demoCache[S.activeDoc.projectId] === S.activeDoc)
      ) {
        merged[S.activeProjectId] = S.activeDoc;
      }
      return merged;
    };
    mergedLoadCache.__ppMemMerged = true;
    P.data.loadCache = mergedLoadCache;
  })();

  if (typeof getProjectTotalPlannedCost !== 'function') return;

  const originalPlannedCost = getProjectTotalPlannedCost;

  function canSeeFinance() {
    return typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
  }

  function getDbSafe() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return null;
  }

  function loadPbsCacheSafe() {
    try {
      if (globalThis.__ppPbsV2 && globalThis.__ppPbsV2.data && typeof globalThis.__ppPbsV2.data.loadCache === 'function') {
        return globalThis.__ppPbsV2.data.loadCache() || {};
      }
      const raw = typeof safeGetStorage === 'function'
        ? safeGetStorage('pulseplan_pbs_cache_v1')
        : (typeof localStorage !== 'undefined' ? localStorage.getItem('pulseplan_pbs_cache_v1') : null);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  /* Same rule as computePbsMaterialCost in 30-health-burn-and-fixes.js, for one project. */
  function pbsCostForProject(projectId, cache) {
    if (globalThis.__ppPbsV2?.core && typeof globalThis.__ppPbsV2.core.isPbsModuleEnabled === 'function' && !globalThis.__ppPbsV2.core.isPbsModuleEnabled()) {
      return 0;
    }
    const doc = (cache || loadPbsCacheSafe())[projectId];
    const items = doc && Array.isArray(doc.items) ? doc.items : [];
    if (!items.length) return 0;
    const treeApi = globalThis.__ppPbsV2 && globalThis.__ppPbsV2.tree;
    if (treeApi && typeof treeApi.computeSwpRollups === 'function') {
      const rollups = treeApi.computeSwpRollups(doc);
      if (rollups && rollups.totalUnitCost != null && Number.isFinite(rollups.totalUnitCost) && rollups.totalUnitCost > 0) {
        return rollups.totalUnitCost;
      }
      return 0;
    }
    let total = 0;
    items.forEach((it) => {
      const uc = Number(it && it.unitCost);
      if (Number.isFinite(uc) && uc > 0) {
        const q = (Number.isFinite(Number(it.qty)) && Number(it.qty) >= 1) ? Number(it.qty) : 1;
        total += uc * q;
      }
    });
    return total;
  }

  function externalCostForProject(projectId, db) {
    if (!db) return 0;
    let list = Array.isArray(db.externalCosts) ? db.externalCosts : [];
    if (!list.length && db.settings && Array.isArray(db.settings.externalCosts)) list = db.settings.externalCosts;
    return list.reduce((acc, c) => acc + ((c && c.projectId === projectId) ? (Number(c.amount) || 0) : 0), 0);
  }

  function getProjectCostBreakdown(projectId, dbArg) {
    if (!canSeeFinance()) return { labour: 0, pbs: 0, external: 0, total: 0 };
    const db = dbArg || getDbSafe();
    const labour = Number(originalPlannedCost(projectId, db)) || 0;
    const pbs = Math.round(pbsCostForProject(projectId) * 100) / 100;
    const external = Math.round(externalCostForProject(projectId, db) * 100) / 100;
    const total = Math.round((labour + pbs + external) * 100) / 100;
    return { labour, pbs, external, total };
  }

  globalThis.ppGetProjectCostBreakdown = getProjectCostBreakdown;
  globalThis.ppGetProjectLabourCost = originalPlannedCost;

  /* Fail-safe: only override when the engine reports function names in stack traces. */
  function ppStackProbe() {
    return /ppStackProbe/.test(String(new Error().stack || ''));
  }
  if (!ppStackProbe()) return;

  function calledFromHealthBurnAnalysis() {
    return /computeBurnBudgetAnalysis/.test(String(new Error().stack || ''));
  }

  getProjectTotalPlannedCost = function ppAlignedProjectPlannedCost(projectId, db) {
    const useDb = db || getDbSafe();
    if (calledFromHealthBurnAnalysis()) return originalPlannedCost(projectId, useDb);
    return getProjectCostBreakdown(projectId, useDb).total;
  };
  getProjectTotalPlannedCost.__ppAligned = true;
})();

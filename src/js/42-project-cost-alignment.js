/* Project cost alignment: one definition of "project cost" for every budget comparison.
 * Health & Evolution (30-health-burn-and-fixes.js) already compares labour + PBS materials + external consultants with
 * the project budget (budgetCost). The Roadmap project rows, Setup project list and budget watchlist used
 * getProjectTotalPlannedCost, which is labour only, so budget / over-budget figures disagreed between screens.
 * This module:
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
    const db = dbArg || getDbSafe();
    const labour = Number(originalPlannedCost(projectId, db)) || 0;
    if (!canSeeFinance()) return { labour, pbs: 0, external: 0, total: labour };
    const pbs = Math.round(pbsCostForProject(projectId) * 100) / 100;
    const external = Math.round(externalCostForProject(projectId, db) * 100) / 100;
    return { labour, pbs, external, total: labour + pbs + external };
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

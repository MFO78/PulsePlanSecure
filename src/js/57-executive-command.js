/* 57. Executive Command Center — zero external deps */
(function ppExecutiveCommandModule() {
  const G = globalThis;
  const VW = [4, 8, 12, 13];
  const EC_PREFS_KEY = 'pp_ec_user_prefs_v1';

  let bdOpen = 0;
  let selProj = '';
  let selDept = '';
  let lastM = null;
  let loadedPrefUser = '';
  const quadOpts = {
    project: { arrows: true, moving: false },
    department: { arrows: true, moving: false },
  };

  const gFn = k => (typeof G[k] === 'function' ? G[k] : null);
  const esc = v => (typeof escapeHtml === 'function'
    ? escapeHtml(String(v ?? ''))
    : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const clp = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(n) ? n : a));
  const r1 = n => Math.round((Number(n) || 0) * 10) / 10;
  const f1 = x => x.toFixed(1);
  const M = Math.round, A = Math.abs, N = Number, D = Date.parse;
  const isLk = () => typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
  const canFin = () => !isLk() && (typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance());
  const isAdmin = () => typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
  const gDb = () => (typeof getActiveDB === 'function' ? getActiveDB() : null);
  const gUi = () => (typeof ui !== 'undefined' && ui ? ui : {});
  const aWk = (w, d) => (typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(w, d) : w);
  const wS = w => String(w || '').split('-')[1] || String(w || '');
  const tone = s => (s >= 78 ? 'good' : s >= 58 ? 'watch' : 'bad');
  const fSgn = (n, s = '') => {
    const v = r1(n);
    return A(v) < 0.05 ? `0${s}` : `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : f1(v)}${s}`;
  };
  const acPair = () => {
    const a = typeof getWorkspaceAccentPalette === 'function' ? getWorkspaceAccentPalette().primary : '#0d9488';
    return [a, a === '#0d9488' ? '#4f46e5' : '#0d9488'];
  };
  const sT = (x, y, t, a = '') => `<text x="${x}" y="${y}" ${a}>${t}</text>`;
  const sL = (a, b, c, d, z = '') => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" ${z}/>`;
  const sR = (x, y, w, h, a = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`;
  const hexRgb = h => {
    const x = String(h || '#6366f1').replace('#', '');
    return x.length === 6 ? [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)) : [99, 102, 241];
  };
  const tRgb = t => (t === 'good' ? [16, 185, 129] : t === 'watch' ? [245, 158, 11] : [244, 63, 94]);
  const dv = (c, h) => `<div class="${c}">${h}</div>`;
  const sp = (c, h) => `<span class="${c}">${h}</span>`;
  const op = (v, s, t) => `<option value="${v}"${s ? ' selected' : ''}>${t}</option>`;
  const nonFte = p => typeof isNonFteProject === 'function' && isNonFteProject(p);
  const notDone = s => !/^(completed|done)$/i.test(String(s || '').trim());
  const dMs = s => (typeof getMilestoneDriftDays === 'function' ? getMilestoneDriftDays(s) : 0);

  // Per-user preference persistence (keyed by signed-in userId or role/name)
  function activePrefUser() {
    const sess = typeof ppGetAuthSession === 'function' ? ppGetAuthSession() : null;
    if (sess && sess.userId) return `u:${sess.userId}`;
    if (sess && sess.mode === 'admin') return 'role:admin';
    return `n:${String(gUi().userName || 'default').trim().toLowerCase()}`;
  }
  function readAllUserPrefs() {
    try {
      const raw = typeof safeGetStorage === 'function'
        ? safeGetStorage(EC_PREFS_KEY)
        : (typeof localStorage !== 'undefined' ? localStorage.getItem(EC_PREFS_KEY) : null);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) { return {}; }
  }
  function writeAllUserPrefs(map) {
    try {
      const s = JSON.stringify(map);
      if (typeof safeSetStorage === 'function') safeSetStorage(EC_PREFS_KEY, s);
      else if (typeof localStorage !== 'undefined') localStorage.setItem(EC_PREFS_KEY, s);
    } catch (_e) {}
  }
  function loadUserEcPrefs(force = false) {
    const uid = activePrefUser();
    if (!force && loadedPrefUser === uid) return false;
    loadedPrefUser = uid;
    const saved = readAllUserPrefs()[uid];
    if (!saved || typeof saved !== 'object') return false;
    const u = gUi();
    if (VW.includes(+saved.windowWeeks)) u.execCommandWindow = +saved.windowWeeks;
    if (typeof saved.filterDept === 'string') u.execCommandFilterDept = saved.filterDept;
    if (typeof saved.baselineId === 'string') u.execCommandBaselineId = saved.baselineId;
    if (typeof saved.projArrows === 'boolean') quadOpts.project.arrows = saved.projArrows;
    if (typeof saved.projMoving === 'boolean') quadOpts.project.moving = saved.projMoving;
    if (typeof saved.deptArrows === 'boolean') quadOpts.department.arrows = saved.deptArrows;
    if (typeof saved.deptMoving === 'boolean') quadOpts.department.moving = saved.deptMoving;
    return true;
  }
  function saveUserEcPrefs() {
    const uid = activePrefUser();
    loadedPrefUser = uid;
    const u = gUi();
    const map = readAllUserPrefs();
    map[uid] = {
      windowWeeks: VW.includes(+u.execCommandWindow) ? +u.execCommandWindow : 8,
      filterDept: String(u.execCommandFilterDept || 'all'),
      baselineId: String(u.execCommandBaselineId || ''),
      projArrows: Boolean(quadOpts.project.arrows),
      projMoving: Boolean(quadOpts.project.moving),
      deptArrows: Boolean(quadOpts.department.arrows),
      deptMoving: Boolean(quadOpts.department.moving),
    };
    writeAllUserPrefs(map);
  }

  function getTargets(db) {
    const r = db?.settings?.execCommandTargets && typeof db.settings.execCommandTargets === 'object'
      ? db.settings.execCommandTargets
      : {};
    const overFallback = clp(M(N(db?.settings?.overThreshold) || 100), 60, 200);
    const clpT = (v, lo, hi, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? clp(M(n), lo, hi) : fb;
    };
    return {
      sayDoTargetPct: clpT(r.sayDoTargetPct, 30, 100, 75),
      maxDriftDays: clpT(r.maxDriftDays, 0, 180, 10),
      maxPeakLoadPct: clpT(r.maxPeakLoadPct, 60, 200, overFallback),
    };
  }

  function wIso(wk) {
    if (typeof parseISOWeekStart === 'function') {
      const d = parseISOWeekStart(wk);
      if (d && !isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
    const m = /^(\d{4})-W(\d{2})$/.exec(String(wk || ''));
    if (!m) return '';
    const j = new Date(Date.UTC(+m[1], 0, 4));
    const mon = j.getTime() - ((j.getUTCDay() || 7) - 1) * 864e5;
    return new Date(mon + (+m[2] - 1) * 6048e5).toISOString().slice(0, 10);
  }

  function fmtC(val, db) {
    if (typeof formatCurrency === 'function') return formatCurrency(val, db);
    const sym = db?.settings?.currency || '€', n = N(val) || 0, a = A(n), sg = n < 0 ? '-' : '';
    return a >= 1e6 ? `${sg}${sym}${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${sg}${sym}${M(a / 1e3)}k` : `${sg}${sym}${M(a).toLocaleString()}`;
  }

  function buildWindowWeeks(tw, ww) {
    const w = VW.includes(+ww) ? +ww : 8, prevWeeks = [], curWeeks = [], projWeeks = [];
    for (let i = 2 * w - 1; i >= w; i--) prevWeeks.push(aWk(tw, -i));
    for (let i = w - 1; i >= 0; i--) curWeeks.push(aWk(tw, -i));
    for (let i = 1; i <= w; i++) projWeeks.push(aWk(tw, i));
    return { windowWeeks: w, prevWeeks, curWeeks, projWeeks };
  }

  function resBase(db, id, curIso) {
    const sn = Array.isArray(db?.snapshots) ? db.snapshots.filter(Boolean) : [];
    if (!sn.length) return { snap: null, src: 'none', list: [] };
    const list = sn.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    if (id && id !== '__AUTO__') {
      const e = list.find(s => s.id === id);
      if (e) return { snap: e, src: 'explicit', list };
    }
    const m0 = curIso ? D(curIso + 'T00:00:00Z') : NaN;
    const pr = !isNaN(m0) ? list.find(s => { const m = D(String(s.createdAt || '')); return !isNaN(m) && m <= m0; }) : null;
    return { snap: pr || list[0], src: pr ? 'auto-prior' : 'auto-latest', list };
  }

  function computeTaskWindowStats(tasks, wks, tw, dS, pS) {
    const wkS = new Set(wks), wm = new Map(wks.map(w => [w, { d: 0, t: 0 }]));
    let doneCount = 0, openMissed = 0, createdCount = 0, completedCount = 0, openInWindow = 0, agingCount = 0, blockedCount = 0;
    const eF = typeof ppGetEffectiveTaskState === 'function' ? ppGetEffectiveTaskState : null;
    const mF = typeof ppIsTaskMissedInWeek === 'function' ? ppIsTaskMissedInWeek : null;
    tasks.forEach(r => {
      if (!r || r.dropped || (dS && !dS.has(r.deptId)) || (pS && !pS.has(r.projectId))) return;
      const e = eF ? eF(r, tw) : r;
      if (!e) return;
      const o = e.originWeek || e.currentWeek, c = e.currentWeek || o, dw = e.done ? e.doneWeek || c : '';
      if (o && wkS.has(o)) createdCount++;
      if (e.done && dw && wkS.has(dw)) completedCount++;
      wks.forEach(wk => {
        const b = wm.get(wk);
        if (c === wk) {
          b.t++;
          if (e.done) { b.d++; doneCount++; }
          else {
            openInWindow++;
            if ((N(e.rollCount) || 0) >= 2) agingCount++;
            if (e.blocked) blockedCount++;
          }
        } else if (mF && mF(e, wk, tw)) { b.t++; openMissed++; }
      });
    });
    const denom = doneCount + openInWindow + openMissed;
    return {
      doneCount, openInWindow, openMissed, denom,
      sayDoPct: denom ? M((doneCount / denom) * 100) : null,
      createdCount, completedCount, netFlow: createdCount - completedCount,
      agingCount, blockedCount,
      weekly: wks.map(wk => {
        const b = wm.get(wk);
        return { wk, sayDoPct: b.t ? M((b.d / b.t) * 100) : null };
      }),
    };
  }

  function computeCapacityWindowStats(db, wks, depts, projs, incT, wT, oT, allocSrc = null) {
    const allocs = allocSrc || db.allocations || {};
    const acc = new Map(depts.map(d => [d.id, { d, a: 0, c: 0, ex: 0, pk: 0, pw: wks[0] || '' }]));
    const pm = new Map();
    const gC = typeof getDeptCapacityForPeriod === 'function' ? getDeptCapacityForPeriod : null;
    const gA = typeof getAllocationForPeriod === 'function' ? getAllocationForPeriod : null;
    let tA = 0, tC = 0, tCm = 0, tEx = 0, pkP = 0, pkW = wks[0] || '';
    const weekly = wks.map(wk => {
      let wA = 0, wC = 0;
      depts.forEach(d => {
        const cap = gC ? gC(d.id, wk, 'week', db).avgFte : N(d.defaultCapacity) || 0;
        let dCm = 0, dTn = 0;
        projs.forEach(p => {
          if (nonFte(p) || (!incT && p.tentative)) return;
          const f = gA ? gA(d.id, p.id, wk, 'week', allocs).avgFte : N(allocs[`${d.id}::${p.id}::${wk}`]) || 0;
          if (f <= 1e-4) return;
          if (p.tentative) dTn += f; else dCm += f;
          pm.set(p.id, (pm.get(p.id) || 0) + f);
        });
        const dt = dCm + dTn;
        const pct = cap > 0 ? M((dt / cap) * 100) : dt > 0 ? 999 : 0;
        const thr = (cap * oT) / 100;
        const ex = dt > thr + 1e-4 ? dt - thr : 0;
        const a = acc.get(d.id);
        a.a += dt; a.c += cap; a.ex += ex;
        if (pct > a.pk) { a.pk = pct; a.pw = wk; }
        wA += dt; wC += cap; tCm += dCm; tEx += ex;
      });
      const wp = wC > 0 ? M((wA / wC) * 100) : wA > 0 ? 999 : 0;
      if (wp > pkP) { pkP = wp; pkW = wk; }
      tA += wA; tC += wC;
      return { wk, pct: wp };
    });
    const cs = tA > 0 ? M((tCm / tA) * 100) : 100;
    const deptList = [...acc.values()].map(x => ({
      deptId: x.d.id, code: x.d.code || x.d.id, name: x.d.name || x.d.id, color: x.d.color || '#6366f1',
      capFteWks: r1(x.c), headroomFteWks: r1(x.c - x.a),
      avgPct: x.c > 0 ? M((x.a / x.c) * 100) : x.a > 0 ? 999 : 0,
      peakPct: x.pk, peakWeek: x.pw, excessFteWks: r1(x.ex),
      excessSharePct: tEx > 1e-3 ? M((x.ex / tEx) * 100) : 0,
    }));
    const tb = deptList.slice().sort((a, b) => b.excessFteWks - a.excessFteWks || b.peakPct - a.peakPct)[0] || null;
    const sd = deptList.slice().sort((a, b) => b.headroomFteWks - a.headroomFteWks || a.avgPct - b.avgPct)[0] || null;
    let tbP = null;
    if (tb?.excessFteWks > 0.05) {
      let bv = 0;
      projs.forEach(p => {
        if (nonFte(p)) return;
        let s = 0;
        wks.forEach(w => { s += N(allocs[`${tb.deptId}::${p.id}::${w}`]) || 0; });
        if (s > bv) { bv = s; tbP = { code: p.code || p.id }; }
      });
    }
    return {
      totalCap: r1(tC), utilPct: tC > 0 ? M((tA / tC) * 100) : 0, peakPct: pkP, peakWeek: pkW,
      excessFteWks: r1(tEx), committedSharePct: cs, pipelineSharePct: tA > 0 ? 100 - cs : 0,
      topBottleneck: tb && (tb.excessFteWks > 0 || tb.peakPct > wT) ? tb : null,
      topBottleneckProj: tbP, spareDept: sd?.headroomFteWks > 0.1 ? sd : null,
      deptList, projAllocMap: pm, weekly,
    };
  }

  function slope(vals) {
    const p = [];
    vals.forEach((v, i) => { if (v !== null && Number.isFinite(v)) p.push([i, v]); });
    if (p.length < 2) return 0;
    const n = p.length;
    const sx = p.reduce((a, x) => a + x[0], 0);
    const sy = p.reduce((a, x) => a + x[1], 0);
    const den = n * p.reduce((a, x) => a + x[0] * x[0], 0) - sx * sx;
    return den ? (n * p.reduce((a, x) => a + x[0] * x[1], 0) - sx * sy) / den : 0;
  }

  const exSc = (s, tg) => {
    if (!s?.denom) return 85;
    const sd = s.sayDoPct ?? 85;
    const gapAdj = tg ? (sd >= tg.sayDoTargetPct ? 4 : -clp((tg.sayDoTargetPct - sd) * 0.25, 0, 12)) : 0;
    return M(clp(
      sd + gapAdj
      - (s.openInWindow > 0 ? clp((s.agingCount / s.openInWindow) * 22, 0, 18) + clp((s.blockedCount / s.openInWindow) * 18, 0, 14) : 0)
      - (s.netFlow > 0 ? clp(s.netFlow * 2.5, 0, 12) : 0)
      + (s.netFlow < 0 ? 4 : 0),
      0, 100
    ));
  };
  const caSc = (c, oT, wT, tg) => {
    if (!c || c.totalCap <= 0) return 85;
    const pLim = tg?.maxPeakLoadPct || oT;
    return M(clp(
      96
      - clp(c.excessFteWks * 11, 0, 48)
      - (c.peakPct > pLim ? clp((c.peakPct - pLim) * 0.65, 0, 22) : 0)
      - (c.utilPct < 45 ? clp((45 - c.utilPct) * 0.35, 0, 12) : 0)
      + (c.utilPct >= 65 && c.utilPct <= wT && c.excessFteWks <= 0.05 ? 4 : 0),
      0, 100
    ));
  };
  const dlSc = (d, tg) => {
    const drLim = tg ? tg.maxDriftDays : 10;
    const drOver = Math.max(0, d.totalDriftDays - drLim);
    return M(clp(
      100
      - clp(d.slippedMilestones * 6 + Math.max(0, d.totalDriftDays) * 0.35 + drOver * 0.4, 0, 34)
      - clp(d.ganttOverdueTasks * 5 + Math.max(0, d.ganttMaxSlipDays) * 0.55, 0, 28)
      - clp(d.pbsRiskCount * 9 + d.pbsOrderOverdueCount * 5, 0, 26)
      - clp(d.uncoveredGanttSlots * 2.5, 0, 16),
      0, 100
    ));
  };
  const fiSc = f => (!f ? null : f.totalBudgetCost <= 0 && f.eacTotalCost <= 0 ? 85 : M(clp(
    96
    - (f.eacVariancePct > 0 ? clp(f.eacVariancePct * 2.6, 0, 50) : 0)
    - clp(f.overBudgetCount * 8, 0, 24)
    - (f.burnDeltaPct !== null && f.burnDeltaPct > 15 ? clp((f.burnDeltaPct - 15) * 0.4, 0, 14) : 0),
    0, 100
  )));
  const verdictFromPulse = (s, d) => (
    s >= 80 ? { label: d >= 3 ? 'Improving' : 'Healthy', tone: 'good' }
      : s >= 62 ? { label: d >= 4 ? 'Recovering' : d <= -4 ? 'Degrading' : 'Watch', tone: d >= 4 ? 'good' : 'watch' }
        : { label: d >= 5 ? 'Recovering' : 'Action Needed', tone: 'bad' }
  );

  function ppComputeExecutiveCommandModel(dbO = null, o = {}) {
    const db = dbO || gDb();
    if (!db || isLk()) return null;
    const u = gUi();
    const tw = o.todayWeek || (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '2026-W53');
    const { windowWeeks: ww, prevWeeks: pW, curWeeks: cW, projWeeks: nW } = buildWindowWeeks(tw, o.windowWeeks ?? u.execCommandWindow ?? 8);
    const shF = gFn('ppEnsurePeriodShardsForPeriods');
    if (!o.skipShardLoad && shF && !u.demoMode && !u.whatIfMode && db === (typeof liveDB !== 'undefined' ? liveDB : null)) {
      try { shF([...pW, ...cW], 'week'); } catch (_e) {}
    }
    const aF = o.forceFinance !== undefined ? !!o.forceFinance : canFin();
    const incT = o.includeTentative !== undefined ? !!o.includeTentative : u.includeTentative !== false;
    const fD = o.filterDept !== undefined ? o.filterDept : u.execCommandFilterDept || 'all';
    const wT = N(db.settings?.warnThreshold) || 85;
    const oT = N(db.settings?.overThreshold) || 100;
    const dpw = N(db.settings?.daysPerWeek) || 5;
    const targets = getTargets(db);

    const depts = (db.departments || []).filter(d => d && (fD === 'all' || d.id === fD));
    const dS = fD !== 'all' ? new Set(depts.map(d => d.id)) : null;
    const aP = (db.projects || []).filter(p => p && !p.archived && (incT || !p.tentative));
    const pS = new Set(aP.map(p => p.id));
    const fP = aP.filter(p => !nonFte(p));
    const cIso = wIso(cW[0]), pIso = wIso(pW[0]);
    const bI = resBase(db, o.baselineId ?? u.execCommandBaselineId ?? '', cIso);
    const bS = bI.snap;

    const rBD = new Map((db.departments || []).map(d => [d.id, N(d.dayRate) || 0]));
    const labBP = new Map(), extBP = new Map();
    const inSc = k => { const [dI, pI] = k.split('::'); return pS.has(pI) && (!dS || dS.has(dI)); };
    Object.entries(db.allocations || {}).forEach(([k, f]) => {
      const [dI, pI] = k.split('::');
      if (!dS || dS.has(dI)) labBP.set(pI, (labBP.get(pI) || 0) + (N(f) || 0) * dpw * (rBD.get(dI) || 0));
    });
    (db.externalCosts || []).forEach(c => {
      if (c?.projectId) extBP.set(c.projectId, (extBP.get(c.projectId) || 0) + (N(c.amount) || 0));
    });

    // Baseline aggregates & per-project / per-dept context
    let allocDeltaVsBase = null, bAllocN = 0, bMsN = 0, baseAvgLoadPct = null;
    let bCapCur = null;
    const bMsDriftByProj = new Map();
    if (bS?.data) {
      if (Array.isArray(bS.data.milestones)) {
        bMsN = bS.data.milestones.length;
        bS.data.milestones.forEach(bm => {
          if (!bm || !pS.has(bm.projectId) || !notDone(bm.status)) return;
          const dr = Math.max(0, dMs(bm));
          bMsDriftByProj.set(bm.projectId, Math.max(bMsDriftByProj.get(bm.projectId) || 0, dr));
        });
      }
      if (bS.data.allocations) {
        const sF = o2 => Object.entries(o2 || {}).reduce((a, [k, f]) => (inSc(k) ? a + (N(f) || 0) : a), 0);
        bAllocN = Object.keys(bS.data.allocations).length;
        allocDeltaVsBase = r1(sF(db.allocations) - sF(bS.data.allocations));
        bCapCur = computeCapacityWindowStats(db, cW, depts, fP, incT, wT, targets.maxPeakLoadPct, bS.data.allocations);
        baseAvgLoadPct = bCapCur.utilPct;
      }
    }

    // Execution pillar
    const rT = Array.isArray(db.allocationTasks) ? db.allocationTasks : [];
    const eC = computeTaskWindowStats(rT, cW, tw, dS, pS);
    const eP = computeTaskWindowStats(rT, pW, tw, dS, pS);
    const oL = rT.filter(t => t && !t.done && !t.dropped && (!dS || dS.has(t.deptId)) && pS.has(t.projectId));
    const eF = typeof ppGetEffectiveTaskState === 'function' ? ppGetEffectiveTaskState : null;
    const oA = oL.filter(t => (N((eF ? eF(t, tw) : t)?.rollCount) || 0) >= 2).length;
    const oB = oL.filter(t => !!t.blocked).length;
    const sdD = eC.sayDoPct !== null && eP.sayDoPct !== null ? eC.sayDoPct - eP.sayDoPct : null;
    const aDW = eC.completedCount / ww, aNW = r1(eC.netFlow / ww);
    const eProj = !oL.length && eC.denom > 0 ? 'All weekly tasks cleared; 0 backlog debt.'
      : aNW > 0.05 ? `Backlog +${aNW}/wk — proj. +${M(aNW * ww)} WIP in ${ww}w.`
        : oL.length && aDW > 0.1
          ? (aNW < -0.05 ? `Draining ${aNW}/wk — clears ${oL.length} open in ~${Math.max(1, M(oL.length / Math.max(0.25, A(aNW))))}w.` : `Balanced (${r1(aDW)} done/wk); ${oL.length} open.`)
          : oL.length ? `${oL.length} open task(s), low velocity.` : 'No weekly task activity.';
    const es = exSc({ ...eC, openInWindow: oL.length, agingCount: oA, blockedCount: oB }, targets);
    const ep = exSc(eP, targets);
    const execution = {
      curSayDo: eC.sayDoPct, prevSayDo: eP.sayDoPct, sayDoDelta: sdD, targetPct: targets.sayDoTargetPct,
      doneCur: eC.doneCount, denomCur: eC.denom, netFlowCur: eC.netFlow,
      agingCount: oA, agingPct: oL.length ? M((oA / oL.length) * 100) : 0, blockedCount: oB,
      projectionText: eProj, score: es, prevScore: ep, tone: tone(es),
      spark: eC.weekly.map(w => w.sayDoPct),
      sparkTarget: targets.sayDoTargetPct,
    };

    // Capacity pillar
    const cC = computeCapacityWindowStats(db, cW, depts, fP, incT, wT, oT);
    const cP = computeCapacityWindowStats(db, pW, depts, fP, incT, wT, oT);
    const cN = computeCapacityWindowStats(db, nW, depts, fP, incT, wT, oT);
    const cs = caSc(cC, oT, wT, targets), cp = caSc(cP, oT, wT, targets);
    const pwd = cN.topBottleneck, psd = cN.spareDept;
    const cProj = pwd?.excessFteWks > 0.05
      ? `Cliff: ${pwd.code} ${pwd.peakPct}% in ${wS(pwd.peakWeek)} (${fSgn(pwd.excessFteWks)} over)${psd && psd.deptId !== pwd.deptId ? ` · ${psd.code} +${psd.headroomFteWks} free` : ''}.`
      : cN.totalCap > 0 && cN.utilPct < 55 ? `Next ${ww}w avg ${cN.utilPct}% — spare capacity.` : `Next ${ww}w peak ${cN.peakPct}% (${wS(cN.peakWeek)}).`;
    const capacity = {
      curUtilPct: cC.utilPct, curExcessFteWks: cC.excessFteWks, prevExcessFteWks: cP.excessFteWks,
      excessDelta: r1(cC.excessFteWks - cP.excessFteWks), allocDeltaVsBase,
      committedSharePct: cC.committedSharePct, pipelineSharePct: cC.pipelineSharePct,
      peakPctCur: cC.peakPct, peakWeekCur: cC.peakWeek, topBottleneck: cC.topBottleneck,
      projPeakPct: cN.peakPct, projExcessFteWks: cN.excessFteWks, targetPeakPct: targets.maxPeakLoadPct,
      projectionText: cProj, score: cs, prevScore: cp, tone: tone(cs),
      spark: cC.weekly.map(w => w.pct),
      sparkTarget: targets.maxPeakLoadPct,
    };

    // Delivery pillar
    const aMs = (db.milestones || []).filter(m => m && pS.has(m.projectId) && (!dS || !m.deptId || dS.has(m.deptId)) && notDone(m.status));
    const nEnd = wIso(aWk(nW[nW.length - 1], 1)), tIso = wIso(tw);
    let tDr = 0, slMs = 0, upMs = 0;
    aMs.forEach(m => {
      const d = dMs(m);
      if (d > 0) { slMs++; tDr += d; }
      if (m.date && tIso && m.date >= tIso && m.date <= nEnd && (d > 0 || m.status === 'At Risk')) upMs++;
    });
    const dBase = Array.isArray(bS?.data?.milestones)
      ? M(tDr - bS.data.milestones.reduce((a, bm) => (!bm || !pS.has(bm.projectId) || !notDone(bm.status) ? a : a + Math.max(0, dMs(bm))), 0))
      : null;
    const cO = { ignoreUiFilters: 1, includeTentative: incT };
    const gRows = !o.skipExternalModules && gFn('ppCollectGanttHealthRows') ? gFn('ppCollectGanttHealthRows')(db, cO) : [];
    const gOv = gRows.reduce((a, r) => a + (N(r.overdueCount) || 0), 0);
    const gSl = M(gRows.reduce((m, r) => Math.max(m, N(r.baselineSlipDays) || 0), 0));
    const wG = gRows.find(r => r.overdueCount > 0 || (N(r.baselineSlipDays) || 0) > 0) || null;
    const pbAll = !o.skipExternalModules && gFn('ppCollectPbsLeadTimeRows') ? gFn('ppCollectPbsLeadTimeRows')(db, cO) : [];
    const pbR = (dS ? pbAll.filter(r => !r?.item?.deptId || dS.has(r.item.deptId)) : pbAll).filter(r => r && !r.delivered && r.status === 'risk');
    const pbO = pbAll.filter(r => r?.orderByOverdue).length;
    const wPb = r1(pbR.reduce((m, r) => Math.max(m, N(r.deltaWeeks) || 0), 0));
    let uG = 0, tGp = null;
    if (!o.skipExternalModules && gFn('ppAnalyzeGanttRoadmapGaps')) {
      try {
        const sc = (gFn('ppAnalyzeGanttRoadmapGaps')(db, '')?.uncovered || []).filter(s => (!dS || dS.has(s.deptId)) && pS.has(s.projectId));
        uG = sc.length;
        if (uG) {
          const cm = new Map();
          sc.forEach(s => cm.set(s.projectId, (cm.get(s.projectId) || 0) + 1));
          const tp = [...cm.entries()].sort((a, b) => b[1] - a[1])[0];
          const pr = aP.find(p => p.id === tp[0]);
          if (pr) tGp = { id: pr.id, code: pr.code || pr.id, count: tp[1] };
        }
      } catch (_e) {}
    }
    const delSpark = cW.map(wk => {
      const end = wIso(aWk(wk, 1));
      return aMs.reduce((acc, ms) => (ms.date && end && ms.date <= end ? acc + Math.max(0, dMs(ms)) : acc), 0);
    });
    const dO = {
      slippedMilestones: slMs, totalDriftDays: M(tDr), driftDeltaVsBaseline: dBase,
      ganttOverdueTasks: gOv, ganttMaxSlipDays: gSl, pbsRiskCount: pbR.length,
      pbsOrderOverdueCount: pbO, uncoveredGanttSlots: uG, maxDriftTarget: targets.maxDriftDays,
    };
    const ds = dlSc(dO, targets);
    const dp = dBase !== null ? M(clp(ds + clp(dBase * 0.6, -20, 20), 0, 100)) : ds;
    const dProj = pbR.length ? `Next ${ww}w: ${upMs} ms at risk, ${pbR.length} PBS breach(es) (max +${wPb}w).`
      : gSl > 0 ? `Next ${ww}w: ${upMs} ms at risk, max Gantt slip +${gSl}d.`
        : !upMs && !uG ? `Next ${ww}w: milestones & supply on track.` : `Next ${ww}w: ${upMs} milestone(s) at risk.`;
    const delivery = {
      ...dO, projectionText: dProj, score: ds, prevScore: dp, tone: tone(ds),
      spark: delSpark, sparkTarget: targets.maxDriftDays,
    };

    // Financial pillar (strict RBAC)
    let financial = null, topOv = null;
    if (aF) {
      const bnF = gFn('ppComputeBurnBudgetAnalysis'), pmF = gFn('ppComputePbsMaterialCost');
      let tB = 0, eac = 0, cBu = 0, pBu = 0, nBu = 0, piE = 0, ovC = 0, tOv = 0, eD = null;
      if (bnF) {
        const bC = bnF(db, cW, 'week', 'all', fD, incT);
        const bP = bnF(db, pW, 'week', 'all', fD, incT);
        const bN = bnF(db, nW, 'week', 'all', fD, incT);
        tB = N(bC.totalBudgetCost) || 0; eac = N(bC.effectiveTotalCost) || 0;
        cBu = N(bC.windowCost) || 0; pBu = N(bP.windowCost) || 0; nBu = N(bN.windowCost) || 0;
      }
      (db.projects || []).forEach(p => {
        if (!p || p.archived || nonFte(p)) return;
        const pE = (labBP.get(p.id) || 0) + (extBP.get(p.id) || 0) + (pmF ? pmF([p.id]).total || 0 : 0);
        if (p.tentative) { piE += pE; if (!incT) return; }
        const pb = N(p.budgetCost) || 0;
        if (pb > 0 && pE > pb) {
          const ov = pE - pb; ovC++; tOv += ov;
          if (!topOv || ov > topOv.ov) topOv = { id: p.id, code: p.code || p.id, name: p.name || p.id, ov: M(ov), pct: M((ov / pb) * 100) };
        }
      });
      if (bS?.data?.allocations) {
        const bR = new Map((bS.data.departments || db.departments || []).map(d => [d.id, N(d.dayRate) || 0]));
        const bL = Object.entries(bS.data.allocations).reduce((a, [k, f]) => (inSc(k) ? a + (N(f) || 0) * dpw * (bR.get(k.split('::')[0]) || 0) : a), 0);
        eD = M([...labBP.entries()].reduce((a, [pI, v]) => (pS.has(pI) ? a + v : a), 0) - bL);
      }
      const finSpark = cW.map(wk => {
        let tot = 0;
        depts.forEach(d => {
          const rate = rBD.get(d.id) || 0;
          fP.forEach(pr => { tot += (N(db.allocations?.[`${d.id}::${pr.id}::${wk}`]) || 0) * dpw * rate; });
        });
        return M(tot);
      });
      const cWB = cBu / ww, pWB = pBu / ww, nWB = nBu / ww;
      const bDP = pWB > 1 ? M(((cWB - pWB) / pWB) * 100) : null;
      const eVC = eac - tB, eVP = tB > 0 ? M((eVC / tB) * 100) : 0;
      const ft = {
        totalBudgetCost: M(tB), eacTotalCost: M(eac), eacVarianceCost: M(eVC), eacVariancePct: eVP,
        curWeeklyBurn: M(cWB), burnDeltaPct: bDP, pipelineExposureCost: M(piE),
        overBudgetCount: ovC, totalOverrunCost: M(tOv), eacDeltaVsBaseline: eD,
      };
      const fs = fiSc(ft), fp = eD !== null && tB > 0 ? M(clp(fs + clp((eD / tB) * 150, -15, 15), 0, 100)) : fs;
      financial = {
        ...ft,
        projectionText: ovC ? `${ovC} project(s) over budget (+${fmtC(tOv, db)}).`
          : tB > 0 ? `Within budget (${fmtC(Math.max(0, tB - eac), db)} free).`
            : nWB > 0 ? `Proj. burn ${fmtC(nWB, db)}/wk next ${ww}w.` : 'No budgets set.',
        score: fs, prevScore: fp, tone: tone(fs),
        spark: finSpark,
        sparkTarget: tB > 0 && ww > 0 ? M(tB / Math.max(ww, 12)) : null,
      };
    }

    const bRows = aF
      ? [['execution', 'Execution Momentum', 30, execution], ['capacity', 'Capacity Stability', 25, capacity], ['delivery', 'Delivery & Supply', 25, delivery], ['financial', 'Financial Trajectory', 20, financial]]
      : [['execution', 'Execution Momentum', 36, execution], ['capacity', 'Capacity Stability', 32, capacity], ['delivery', 'Delivery & Supply', 32, delivery]];
    const scoreBreakdown = bRows.map(([key, label, weight, x]) => ({ key, label, weight, score: x.score, prevScore: x.prevScore }));
    const pulseScore = M(scoreBreakdown.reduce((a, b) => a + (b.score * b.weight) / 100, 0));
    const prevPulseScore = M(scoreBreakdown.reduce((a, b) => a + (b.prevScore * b.weight) / 100, 0));
    const pulseDelta = pulseScore - prevPulseScore;

    const nowMs = Date.now(), cEMs = D(wIso(aWk(cW[cW.length - 1], 1)) + 'T00:00:00Z');
    const cSMs = D(cIso + 'T00:00:00Z'), pSMs = D(pIso + 'T00:00:00Z');
    let chC = 0, chP = 0;
    (db.changeLog || []).forEach(e => {
      const m = e?.timestamp ? D(e.timestamp) : NaN;
      if (!isNaN(m)) { if (m >= cSMs && m <= cEMs) chC++; else if (m >= pSMs && m < cSMs) chP++; }
    });
    const selAge = bS ? Math.max(0, Math.floor((nowMs - D(bS.createdAt || '')) / 864e5)) : null;
    const governance = {
      freshCheckIns: depts.filter(d => { const t = d?.lastCheckInAt ? D(d.lastCheckInAt) : NaN; return !isNaN(t) && nowMs - t <= 864e6; }).length,
      totalDepts: depts.length, lastSnapAgeDays: Number.isFinite(selAge) ? selAge : null,
      changeVelocityCur: chC, changeVelocityPrev: chP,
      baselineName: bS?.name || '', baselineSource: bI.src,
      baselineDate: bS?.createdAt ? String(bS.createdAt).slice(0, 10) : '',
      baselineMsCount: bMsN, baselineAllocCount: bAllocN, allocDeltaVsBase, baselineAvgLoadPct: baseAvgLoadPct,
      snapshots: bI.list.map(s => ({ id: s.id, name: s.name || 'Baseline', date: s.createdAt ? String(s.createdAt).slice(0, 10) : '' })),
    };

    const sdArr = eC.weekly.map(w => w.sayDoPct), sl = slope(sdArr);
    const vSd = sdArr.filter(v => v !== null), lSd = vSd.length ? vSd[vSd.length - 1] : null;
    const trajectory = [
      ...pW.map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'prev', loadPct: cP.weekly[i]?.pct ?? 0, sayDoPct: eP.weekly[i]?.sayDoPct ?? null, sayDoProjected: null })),
      ...cW.map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'cur', loadPct: cC.weekly[i]?.pct ?? 0, sayDoPct: eC.weekly[i]?.sayDoPct ?? null, sayDoProjected: null })),
      ...nW.slice(0, Math.min(ww, 8)).map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'proj', loadPct: cN.weekly[i]?.pct ?? 0, sayDoPct: null, sayDoProjected: lSd !== null ? M(clp(lSd + sl * (i + 1), 0, 100)) : null })),
    ];

    const pbRP = new Map();
    pbR.forEach(r => pbRP.set(r.proj.id, (pbRP.get(r.proj.id) || 0) + 1));
    const gBP = new Map(gRows.map(r => [r.proj.id, r]));
    const pdBP = typeof getProjectTotalPlannedDays === 'function' ? getProjectTotalPlannedDays : null;
    const bDM = bCapCur ? new Map(bCapCur.deptList.map(d => [d.deptId, d])) : null;

    const qP = fP.map(p => {
      const e1 = cC.projAllocMap.get(p.id) || 0, e0 = cP.projAllocMap.get(p.id) || 0;
      const mD = aMs.filter(m => m.projectId === p.id).reduce((mx, m) => Math.max(mx, dMs(m)), 0);
      const tC = computeTaskWindowStats(rT, cW, tw, dS, new Set([p.id]));
      const tP = computeTaskWindowStats(rT, pW, tw, dS, new Set([p.id]));
      const gR = gBP.get(p.id), pR = pbRP.get(p.id) || 0;
      let x = clp(e1 * 8, 8, 65);
      if (aF && N(p.budgetCost) > 0) x = clp((((labBP.get(p.id) || 0) + (extBP.get(p.id) || 0)) / N(p.budgetCost) * 100 - 40) * 1.15, 5, 96);
      else if (N(p.budgetDays) > 0 && pdBP) x = clp((pdBP(p.id, db) / N(p.budgetDays) * 100 - 40) * 1.15, 5, 96);
      const pX = clp(x * (e1 > 0.05 ? clp(e0 / e1, 0.55, 1.35) : 0.85), 5, 96);
      const y = M(clp((tC.sayDoPct !== null ? (100 - tC.sayDoPct) * 0.45 : 10) + Math.max(0, mD) * 2.1 + (gR ? gR.overdueCount * 15 : 0) + pR * 20 + (p.status === 'At Risk' ? 18 : 0), 4, 96));
      const pY = M(clp((tP.sayDoPct !== null ? (100 - tP.sayDoPct) * 0.45 : 10) + Math.max(0, mD) * 1.4 + (p.status === 'At Risk' ? 12 : 0), 4, 96));
      const baseParts = [];
      if (bCapCur) {
        const bA = bCapCur.projAllocMap.get(p.id) || 0;
        const ad = r1(e1 - bA);
        if (A(ad) >= 0.1 || bA > 0) baseParts.push(`${fSgn(ad, ' FTE-w')} vs base`);
      }
      if (bMsDriftByProj.has(p.id)) {
        const dd = M(mD - bMsDriftByProj.get(p.id));
        if (dd !== 0) baseParts.push(`${fSgn(dd, 'd')} drift vs base`);
      }
      return {
        id: p.id, code: p.code || p.id, name: p.name || p.id, color: p.color || '#6366f1',
        x: M(x), y, prevX: M(pX), prevY: pY, size: clp(Math.sqrt(Math.max(1, e1)) * 5.2, 9, 20),
        quadrant: x >= 50 && y >= 50 ? 'Intervene' : y >= 50 ? 'Schedule Risk' : x >= 50 ? 'High Stress' : 'Healthy',
        summary: `${r1(e1)} FTE-wk · ${mD > 0 ? `+${mD}d drift` : 'On schedule'}${pR ? ` · ${pR} PBS risk` : ''}${gR?.overdueCount ? ` · ${gR.overdueCount} Gantt late` : ''}`,
        vsBaseText: baseParts.join(' · '),
        drillType: gR ? 'gantt' : 'project', drillId: p.id,
      };
    });

    const pDM = new Map(cP.deptList.map(d => [d.deptId, d]));
    const qD = cC.deptList.map(d => {
      const pd = pDM.get(d.deptId), bd = bDM ? bDM.get(d.deptId) : null;
      const dC = computeTaskWindowStats(rT, cW, tw, new Set([d.deptId]), pS);
      const dP = computeTaskWindowStats(rT, pW, tw, new Set([d.deptId]), pS);
      const x = M(clp((d.peakPct - 40) * 1.05, 5, 96));
      const pX = M(clp(((pd ? pd.peakPct : d.peakPct) - 40) * 1.05, 5, 96));
      const y = M(clp((dC.sayDoPct !== null ? (100 - dC.sayDoPct) * 0.7 : 12) + dC.blockedCount * 14 + dC.agingCount * 10, 4, 96));
      const pY = M(clp((dP.sayDoPct !== null ? (100 - dP.sayDoPct) * 0.7 : 12) + dP.blockedCount * 10 + dP.agingCount * 8, 4, 96));
      const vsBaseText = bd ? `Peak ${fSgn(d.peakPct - bd.peakPct, ' pts')} · Util ${fSgn(d.avgPct - bd.avgPct, ' pts')} vs base` : '';
      return {
        id: d.deptId, code: d.code, name: d.name, color: d.color || '#0d9488',
        x, y, prevX: pX, prevY: pY, size: clp(Math.sqrt(Math.max(1, d.capFteWks)) * 4.4, 9, 20),
        quadrant: x >= 50 && y >= 50 ? 'Intervene' : y >= 50 ? 'Execution Risk' : x >= 50 ? 'Overloaded' : 'Healthy',
        summary: `Peak ${d.peakPct}% (${wS(d.peakWeek)}) · ${dC.sayDoPct !== null ? `${dC.sayDoPct}% Say-Do` : 'No tasks'}${dC.blockedCount ? ` · ${dC.blockedCount} blk` : ''}`,
        vsBaseText,
        drillType: 'dept', drillId: d.deptId, drillWeek: d.peakWeek,
      };
    });

    const acts = [];
    const add = (id, rankScore, severity, domain, title, detail, impactMetric, actionLabel, actionType, actionArgs = {}) =>
      acts.push({ id, rankScore, severity, domain, title, detail, impactMetric, actionLabel, actionType, actionArgs });
    if (cC.topBottleneck?.excessFteWks > 0.05 || cC.peakPct > targets.maxPeakLoadPct) {
      const tb = cC.topBottleneck || cC.deptList.slice().sort((a, b) => b.peakPct - a.peakPct)[0];
      if (tb) {
        add(`cap:${tb.deptId}`, 80 + tb.excessFteWks * 10 + (tb.peakPct > targets.maxPeakLoadPct ? 15 : 0),
          tb.peakPct >= 115 || tb.excessFteWks >= 1.5 ? 'critical' : 'high', 'Capacity',
          `[${tb.code}] ${tb.peakPct}% in ${wS(tb.peakWeek)}${cC.topBottleneckProj ? ` (${cC.topBottleneckProj.code})` : ''}`,
          `${tb.excessFteWks} FTE-wk >${oT}% (target ≤${targets.maxPeakLoadPct}%)${psd && psd.deptId !== tb.deptId ? ` · ${psd.code} +${psd.headroomFteWks} free` : ''}`,
          tb.excessFteWks > 0 ? `+${tb.excessFteWks} FTE-wk` : `${tb.peakPct}% peak`, 'Resolve', 'bottleneck', { deptId: tb.deptId, weekKey: tb.peakWeek });
      }
    }
    if (pbR.length) {
      const r0 = pbR[0];
      add(`pbs:${r0.proj.id}`, 78 + pbR.length * 8 + wPb * 3, wPb >= 2 || pbR.length >= 2 ? 'critical' : 'high',
        'Supply', `${pbR.length} PBS breach(es) led by [${r0.proj.code || r0.proj.id}]`,
        `ETA +${wPb}w past milestone (${pbO} overdue)`, `+${wPb}w slip`, 'PBS Risks', 'delivery');
    }
    if (oB > 0 || oA >= 2 || (sdD !== null && sdD <= -10) || (eC.sayDoPct !== null && eC.sayDoPct < targets.sayDoTargetPct - 10)) {
      add('exec:triage', 68 + oB * 9 + oA * 6 + (sdD < 0 ? A(sdD) * 0.6 : 0),
        oB >= 2 || (eC.sayDoPct !== null && eC.sayDoPct < Math.min(60, targets.sayDoTargetPct - 15)) ? 'critical' : 'high',
        'Execution', `${oB} blocked & ${oA} aging (≥2×) task(s)`,
        `Say-Do ${eC.sayDoPct ?? '—'}% vs ${targets.sayDoTargetPct}% target · Net ${fSgn(eC.netFlow)}`,
        `${oB + oA} urgent`, 'Triage', 'triage', { deptId: fD });
    }
    if (gOv > 0 || gSl >= 5 || tDr > targets.maxDriftDays) {
      add('gantt:slip', 66 + gOv * 6 + gSl * 0.8 + (tDr > targets.maxDriftDays ? 6 : 0),
        gSl >= 10 || gOv >= 3 || tDr > targets.maxDriftDays * 2 ? 'critical' : 'high', 'Schedule',
        gOv > 0 ? `${gOv} overdue Gantt task(s), max slip +${gSl}d` : `Drift +${M(tDr)}d (target ≤${targets.maxDriftDays}d)`,
        wG ? `Worst: [${wG.proj.code || wG.proj.id}] ${wG.proj.name}` : 'Review critical path & milestones',
        `+${Math.max(gSl, M(tDr))}d`, 'Gantt', 'gantt', { projId: wG?.proj?.id || '' });
    }
    if (uG > 0) {
      add('align:gaps', 55 + uG * 3, uG >= 6 ? 'high' : 'watch', 'Alignment',
        `${uG} Gantt slot(s) at 0 FTE on Roadmap`,
        tGp ? `Top: [${tGp.code}] (${tGp.count} slots)` : 'Unstaffed schedule work',
        `${uG} gaps`, 'Seed', 'gaps', { projId: tGp?.id || '' });
    }
    if (aF && financial?.overBudgetCount > 0) {
      const t = topOv;
      add(`fin:${t?.id || 'all'}`, 72 + financial.overBudgetCount * 7 + (t ? Math.min(20, t.pct * 0.5) : 0),
        t?.pct >= 15 ? 'critical' : 'high', 'Budget',
        `${financial.overBudgetCount} project(s) over budget (+${fmtC(financial.totalOverrunCost, db)})`,
        t ? `Top: [${t.code}] ${t.name} (+${fmtC(t.ov, db)}, +${t.pct}%)` : 'Review burn',
        `+${fmtC(financial.totalOverrunCost, db)}`, 'Burn', 'budget');
    }
    if (!governance.snapshots.length || (governance.lastSnapAgeDays !== null && governance.lastSnapAgeDays > 30)) {
      add('gov:baseline', 30, 'watch', 'Governance',
        !governance.snapshots.length ? 'No baseline snapshot frozen' : `Baseline is ${governance.lastSnapAgeDays}d old`,
        'Freeze a baseline to track deltas.', 'Baseline', 'Freeze', 'snapshot');
    }

    return {
      todayWk: tw, windowWeeks: ww, prevWeeks: pW, curWeeks: cW, projWeeks: nW,
      filterDept: fD, canFinance: aF, targets, pulseScore, prevPulseScore, pulseDelta,
      verdict: verdictFromPulse(pulseScore, pulseDelta), scoreBreakdown,
      pillars: { execution, capacity, delivery, financial }, governance, trajectory,
      quadrant: { projects: qP, departments: qD },
      actions: acts.sort((a, b) => b.rankScore - a.rankScore).slice(0, 5),
    };
  }

  const dPill = (d, sfx = '', inv = 0, pre = '') => {
    if (d === null || d === undefined || !Number.isFinite(d)) return sp('pp-ec-delta pp-ec-delta-flat', 'No prior');
    const v = r1(d), pr = pre ? ' ' + esc(pre) : '';
    if (A(v) < 0.05) return sp('pp-ec-delta pp-ec-delta-flat', `&rarr; 0${esc(sfx)}${pr}`);
    return sp(`pp-ec-delta ${(inv ? v < 0 : v > 0) ? 'pp-ec-delta-good' : 'pp-ec-delta-bad'}`, `${v > 0 ? '&#9650;' : '&#9660;'} ${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : f1(v)}${esc(sfx)}${pr}`);
  };
  const cPill = (d, db, pre = 'base') => (
    d === null || !Number.isFinite(d) ? sp('pp-ec-delta pp-ec-delta-flat', '—')
      : A(d) < 1 ? sp('pp-ec-delta pp-ec-delta-flat', `&rarr; ${esc(fmtC(0, db))} ${pre}`)
        : sp(`pp-ec-delta ${d < 0 ? 'pp-ec-delta-good' : 'pp-ec-delta-bad'}`, `${d > 0 ? '&#9650; +' : '&#9660; '}${esc(fmtC(d, db))} ${pre}`)
  );
  const ringSvg = (s, t) => {
    const c = 2 * Math.PI * 17;
    return `<svg class="pp-ec-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="17" fill="none" stroke="#cbd5e1" stroke-opacity=".45" stroke-width="4.5"/><circle cx="22" cy="22" r="17" fill="none" stroke="${t === 'good' ? '#10b981' : t === 'watch' ? '#f59e0b' : '#f43f5e'}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${f1(c)}" stroke-dashoffset="${f1(c * (1 - clp(s, 0, 100) / 100))}" transform="rotate(-90 22 22)"/>${sT(22, 26.5, s, 'text-anchor="middle" font-size="13.5" font-weight="800" fill="currentColor"')}</svg>`;
  };
  const fa = (s, w, f, a = '') => `font-size="${s}" font-weight="${w}" fill="${f}"${a ? ' ' + a : ''}`;

  function buildSparkSvg(vals, tn, targetVal = null) {
    const pts = (vals || []).map((v, i) => [i, v]).filter(([, v]) => v !== null && Number.isFinite(v));
    if (!pts.length) return '';
    const W = 92, H = 24, P = 3;
    const raw = pts.map(x => x[1]);
    if (targetVal !== null && Number.isFinite(targetVal)) raw.push(targetVal);
    const minV = Math.min(...raw, 0), maxV = Math.max(...raw, 1), span = Math.max(1, maxV - minV);
    const denomX = Math.max(1, (vals.length || 1) - 1);
    const xO = i => P + (i / denomX) * (W - P * 2);
    const yO = v => H - P - ((v - minV) / span) * (H - P * 2);
    const col = tn === 'good' ? '#10b981' : tn === 'watch' ? '#f59e0b' : '#f43f5e';
    const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${f1(xO(i))},${f1(yO(v))}`).join(' ');
    const last = pts[pts.length - 1];
    const tLine = targetVal !== null && Number.isFinite(targetVal)
      ? sL(P, f1(yO(targetVal)), W - P, f1(yO(targetVal)), 'stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 2"')
      : '';
    return `<svg class="pp-ec-spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">${tLine}${pts.length > 1 ? `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<circle cx="${f1(xO(last[0]))}" cy="${f1(yO(last[1]))}" r="2.3" fill="${col}"/></svg>`;
  }

  const mkPillar = (k, t, tn, vH, sub, dH, st, fc, ex, sparkVals, sparkTgt, tgtLbl) => (
    `<div class="pp-ec-pillar pp-ec-pillar-${tn}" data-pp-ec-pillar="${k}">${dv('flex items-start justify-between gap-2 min-w-0', dv('min-w-0', dv('pp-ec-lbl', t) + dv('pp-ec-val', vH) + dv('pp-ec-sub', sub)) + dH)}<div class="pp-ec-spark-row"><p class="pp-ec-exp">${ex}${tgtLbl ? ` <b>(${tgtLbl})</b>` : ''}</p>${buildSparkSvg(sparkVals, tn, sparkTgt)}</div>${dv('pp-ec-pillar-stats', st.map(([l, v, c]) => dv('', dv('pp-ec-pillar-stat-lbl', l) + dv('pp-ec-pillar-stat-val ' + (c || ''), v))).join(''))}${dv('pp-ec-forecast', sp('pp-ec-lbl mr-1', 'Proj:') + esc(fc))}</div>`
  );

  function buildTrajSvg(m) {
    const pts = m.trajectory || [];
    if (pts.length < 2) return dv('text-xs text-slate-500 py-8 text-center', 'Insufficient weekly data.');
    const W = 960, H = 228, pL = 44, pR = 18, pT = 22, pW = W - pL - pR, pH = H - pT - 26;
    const dk = !!gUi().darkMode, tC = dk ? '#cbd5e1' : '#334155', gC = dk ? '#334155' : '#e2e8f0', [aL, aS] = acPair();
    const bLoad = m.governance?.baselineAvgLoadPct;
    const maxL = Math.max(120, Math.ceil(Math.max(...pts.map(p => p.loadPct || 0), bLoad || 0, 100) / 20) * 20);
    const xO = i => pL + (i / (pts.length - 1)) * pW;
    const yO = v => pT + pH - (clp(v, 0, maxL) / maxL) * pH;
    const fC = pts.findIndex(p => p.band === 'cur'), fP = pts.findIndex(p => p.band === 'proj');
    const px = fC > 0 ? (xO(fC - 1) + xO(fC)) / 2 : pL, nx = fP > 0 ? (xO(fP - 1) + xO(fP)) / 2 : W - pR;
    const mkP = (fn, vf) => {
      let d = '', u = 1;
      pts.forEach((p, i) => {
        const v = vf(p, i);
        if (!fn(p, i) || v === null || !Number.isFinite(v)) { u = 1; return; }
        d += `${u ? 'M' : 'L'}${f1(xO(i))},${f1(yO(v))} `; u = 0;
      });
      return d.trim();
    };
    const lp = fP - 1, lSi = pts.reduce((a, p, i) => (p.band !== 'proj' && p.sayDoPct !== null ? i : a), -1);
    const st = pts.length > 26 ? 3 : pts.length > 16 ? 2 : 1;
    const pth = (d, c, w, da = '') => (d ? `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${da ? ` stroke-dasharray="${da}"` : ''}/>` : '');
    const grid = [0, 25, 50, 75, 100, maxL].filter((v, i, a) => a.indexOf(v) === i).map(v => (
      sL(pL, f1(yO(v)), W - pR, f1(yO(v)), `stroke="${v === 100 ? '#f43f5e' : gC}" stroke-width="${v === 100 ? 1.5 : 0.9}"${v === 100 ? ' stroke-dasharray="5 3"' : ''}`)
      + sT(pL - 6, f1(yO(v) + 4), v + '%', fa(10, v === 100 ? 800 : 600, v === 100 ? '#e11d48' : tC, 'text-anchor="end"'))
    )).join('');
    const baseLine = (bLoad !== null && bLoad !== undefined && Number.isFinite(bLoad))
      ? sL(pL, f1(yO(bLoad)), W - pR, f1(yO(bLoad)), 'stroke="#6366f1" stroke-width="1.35" stroke-dasharray="2 3" opacity=".8"')
        + sT(W - pR - 2, f1(Math.max(pT + 9, yO(bLoad) - 4)), `Base load ${bLoad}%`, fa(9.5, 700, dk ? '#a5b4fc' : '#4338ca', 'text-anchor="end"'))
      : '';
    const xL = pts.map((p, i) => (i % st && i !== pts.length - 1 && i !== lp ? '' : sT(f1(xO(i)), H - 7, esc(p.shortLbl), fa(10, p.band === 'cur' ? 700 : 500, tC, 'text-anchor="middle"')))).join('');
    const cr = (x, y, r, f, sk, sw, tt) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${f}" stroke="${sk}" stroke-width="${sw}"><title>${tt}</title></circle>`;
    const dots = pts.map((p, i) => (
      cr(xO(i), yO(p.loadPct ?? 0), 3.4, aL, '#fff', 1, `${esc(p.wk)}: Load ${p.loadPct}%${bLoad !== null ? ` (base avg ${bLoad}%)` : ''}`)
      + (p.band !== 'proj' && p.sayDoPct !== null ? cr(xO(i), yO(p.sayDoPct), 3.4, aS, '#fff', 1, `${esc(p.wk)}: Say-Do ${p.sayDoPct}%`) : '')
      + (p.band === 'proj' && p.sayDoProjected !== null ? cr(xO(i), yO(p.sayDoProjected), 3.1, '#fff', aS, 1.4, `${esc(p.wk)}: Say-Do proj ${p.sayDoProjected}%`) : '')
    )).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trajectory">${sR(pL, pT, f1(Math.max(0, px - pL)), pH, `fill="${dk ? '#1e293b' : '#f1f5f9'}" opacity=".6"`)}${sR(f1(nx), pT, f1(Math.max(0, W - pR - nx)), pH, `fill="${aL}" opacity="${dk ? '.11' : '.06'}"`)}${grid}${baseLine}${sL(f1(px), pT, f1(px), pT + pH, `stroke="${gC}" stroke-width="1.2" stroke-dasharray="3 3"`)}${sL(f1(nx), pT, f1(nx), pT + pH, `stroke="${aL}" stroke-width="1.8" stroke-dasharray="4 3"`)}${sT(pL + 8, pT - 6, `PREV ${m.windowWeeks}W`, fa(10, 700, tC))}${sT(px + 8, pT - 6, `CURRENT ${m.windowWeeks}W`, fa(10, 700, tC))}${sT(Math.min(W - pR - 6, nx + 8), pT - 6, `FORECAST (+${m.windowWeeks}W)`, fa(10, 800, aL))}${pth(mkP(p => p.band !== 'proj', p => p.loadPct), aL, 2.8)}${pth(mkP((_, i) => lp >= 0 && i >= lp, p => p.loadPct), aL, 2.4, '6 4')}${pth(mkP(p => p.band !== 'proj', p => p.sayDoPct), aS, 2.5)}${pth(mkP((p, i) => (lSi >= 0 && i === lSi) || p.band === 'proj', (p, i) => (i === lSi ? p.sayDoPct : p.sayDoProjected)), aS, 2.2, '5 4')}${dots}${xL}</svg>`;
  }

  function findOverlapGroups(items, tol = 2) {
    const arr = items || [], seen = new Set(), groups = [];
    for (let i = 0; i < arr.length; i++) {
      if (seen.has(arr[i].id)) continue;
      const g = [arr[i]];
      for (let j = i + 1; j < arr.length; j++) {
        if (!seen.has(arr[j].id) && Math.hypot(arr[i].x - arr[j].x, arr[i].y - arr[j].y) <= tol) {
          g.push(arr[j]);
        }
      }
      if (g.length >= 2) { g.forEach(x => seen.add(x.id)); groups.push(g); }
    }
    return groups;
  }

  function layoutQuad(items, xO, yO, pL, pT, pW, pH, rFn, lH, mG) {
    const ls = (items || []).map(it => {
      const tx = xO(it.x), ty = yO(it.y), lb = String(it.code).slice(0, 7);
      return { it, tx, ty, cx: tx, cy: ty, ox: xO(it.prevX), oy: yO(it.prevY), r: rFn(it), lb, lw: Math.max(lH * 2.1, lb.length * lH * 0.63) };
    }).sort((a, b) => a.ty - b.ty || a.tx - b.tx || a.lb.localeCompare(b.lb));
    const x0 = pL + 2, x1 = pL + pW - 2, y0 = pT + 2, y1 = pT + pH - 2;
    for (let k = 0; k < 12; k++) {
      let mv = 0;
      for (let a = 0; a < ls.length; a++) {
        for (let b = a + 1; b < ls.length; b++) {
          const A = ls[a], B = ls[b], md = (A.r + B.r) * 0.95 + mG;
          const dx = B.cx - A.cx, dy = B.cy - A.cy, d = Math.hypot(dx, dy);
          if (d < md) {
            const ag = d > 1e-3 ? Math.atan2(dy, dx) : b * 2.39996;
            const sh = (md - d) * 0.52, ux = Math.cos(ag) * sh, uy = Math.sin(ag) * sh;
            A.cx = clp(A.cx - ux, x0 + A.r, x1 - A.r); A.cy = clp(A.cy - uy, y0 + A.r, y1 - A.r);
            B.cx = clp(B.cx + ux, x0 + B.r, x1 - B.r); B.cy = clp(B.cy + uy, y0 + B.r, y1 - B.r);
            mv = 1;
          }
        }
      }
      if (!mv) break;
    }
    const bxs = [], g = Math.max(mG, lH * 0.28), sq = lH * lH;
    const ov = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])) / sq;
    ls.forEach(n => {
      const pts = [];
      [1, 1.65, 2.3].forEach(m => {
        const dr = n.r * m + g, lx = n.r * m + n.lw / 2 + g, ly = n.r * m + lH * 0.92 + g;
        pts.push(
          [n.cx, n.cy - dr], [n.cx, n.cy + ly], [n.cx + lx, n.cy + lH * 0.32], [n.cx - lx, n.cy + lH * 0.32],
          [n.cx + lx * 0.72, n.cy - dr * 0.8], [n.cx - lx * 0.72, n.cy - dr * 0.8],
          [n.cx + lx * 0.72, n.cy + ly * 0.8], [n.cx - lx * 0.72, n.cy + ly * 0.8]
        );
      });
      let best = null, bs = 1e9;
      pts.forEach(([px, py], i) => {
        const lx = clp(px, x0 + n.lw / 2, x1 - n.lw / 2), ly = clp(py, y0 + lH * 0.9, y1 - lH * 0.2);
        const bx = [lx - n.lw / 2 - 1, ly - lH * 0.92, lx + n.lw / 2 + 1, ly + lH * 0.18];
        let sc = (Math.hypot(lx - px, ly - py) / lH) * 12 + i * 0.5;
        bxs.forEach(b => { sc += ov(bx, b) * 55; });
        ls.forEach(o => { sc += ov(bx, [o.cx - o.r - 1, o.cy - o.r - 1, o.cx + o.r + 1, o.cy + o.r + 1]) * (o === n ? 26 : 16); });
        if (sc < bs) { bs = sc; best = { lx, ly, bx }; }
      });
      n.lx = best.lx; n.ly = best.ly;
      n.sh = Math.hypot(n.cx - n.tx, n.cy - n.ty) > lH * 0.18;
      n.ldr = Math.hypot(n.lx - n.cx, n.ly - lH * 0.35 - n.cy) > n.r + lH * 0.95;
      bxs.push(best.bx);
    });
    return ls;
  }

  function buildQuadSvg(items, ax, selId, opts) {
    const qOpt = opts || quadOpts[ax] || { arrows: true, moving: false };
    const W = 600, H = 305, pL = 44, pR = 16, pT = 22, pW = W - pL - pR, pH = H - pT - 44;
    const dk = !!gUi().darkMode, tC = dk ? '#cbd5e1' : '#334155', gC = dk ? '#334155' : '#cbd5e1';
    const mX = pL + pW / 2, mY = pT + pH / 2, mId = 'ppEcA_' + ax[0], isP = ax === 'project';
    const xO = v => pL + 16 + (clp(v, 0, 100) / 100) * (pW - 32);
    const yO = v => pT + pH - 16 - (clp(v, 0, 100) / 100) * (pH - 32);
    const shown = qOpt.moving ? (items || []).filter(it => Math.hypot(it.x - it.prevX, it.y - it.prevY) >= 2) : (items || []);
    const ovGroups = findOverlapGroups(shown);
    const ovCount = new Map();
    ovGroups.forEach(g => g.forEach(it => ovCount.set(it.id, g.length)));

    const ls = layoutQuad(shown, xO, yO, pL, pT, pW, pH, it => clp(it.size, 9, 19), 10.5, 2);
    let ln = '', bu = '', ld = '', tx = '';
    ls.forEach(n => {
      const it = n.it, c = esc(it.color), sel = selId === it.id;
      const mv = Math.hypot(n.tx - n.ox, n.ty - n.oy) >= 8;
      const ovN = ovCount.get(it.id) || 0;
      const da = `data-pp-ec-qax="${ax}" data-pp-ec-qitem="${esc(it.id)}"`;
      const at = `${da} role="button" tabindex="0" aria-label="[${esc(it.code)}] ${esc(it.name)}, ${esc(it.quadrant)} (${it.x},${it.y})"`;
      const tt = `<title>[${esc(it.code)}] ${esc(it.name)} — ${esc(it.quadrant)} (${it.x},${it.y})${ovN ? ` · stacked ×${ovN}` : ''} · ${esc(it.summary)}${it.vsBaseText ? ` · ${esc(it.vsBaseText)}` : ''}</title>`;
      if (qOpt.arrows && mv) {
        ln += `<g class="pp-ec-q-arrow" data-pp-ec-qfor="${esc(it.id)}">` + sL(f1(n.ox), f1(n.oy), f1(n.cx), f1(n.cy), `stroke="${c}" stroke-width="1.5" stroke-dasharray="3 2" opacity=".72" marker-end="url(#${mId})"`) + `<circle cx="${f1(n.ox)}" cy="${f1(n.oy)}" r="2.8" fill="${c}" opacity=".5"/></g>`;
      }
      if (n.sh) {
        ln += `<g class="pp-ec-q-arrow" data-pp-ec-qfor="${esc(it.id)}">` + sL(f1(n.tx), f1(n.ty), f1(n.cx), f1(n.cy), `stroke="${tC}" stroke-width=".9" stroke-dasharray="2 2" opacity=".55"`) + `<circle cx="${f1(n.tx)}" cy="${f1(n.ty)}" r="2.2" fill="${tC}" opacity=".45"/></g>`;
      }
      bu += `<g class="pp-ec-quad-bubble" ${at} data-pp-ec-qfor="${esc(it.id)}"><circle cx="${f1(n.cx)}" cy="${f1(n.cy)}" r="${f1(n.r)}" fill="${c}" fill-opacity="${sel ? 0.97 : 0.82}" stroke="${sel ? (dk ? '#fff' : '#0f172a') : '#fff'}" stroke-width="${sel ? 2.6 : 1.6}">${tt}</circle></g>`;
      if (n.ldr) ld += `<line class="pp-ec-q-ldr" data-pp-ec-qfor="${esc(it.id)}" x1="${f1(n.cx)}" y1="${f1(n.cy)}" x2="${f1(n.lx)}" y2="${f1(n.ly - 3.5)}" stroke="${tC}" stroke-width=".85" opacity=".55"/>`;
      tx += sT(f1(n.lx), f1(n.ly), esc(n.lb) + tt, `${fa(10.2, 800, dk ? '#f8fafc' : '#0f172a', 'text-anchor="middle"')} class="pp-ec-qlbl" ${da} data-pp-ec-qfor="${esc(it.id)}"`);
    });
    const tks = [0, 50, 100].map(v => sT(f1(xO(v)), pT + pH + 14, v, fa(9.5, 500, tC, 'text-anchor="middle"')) + sT(pL - 6, f1(yO(v) + 3), v, fa(9.5, 500, tC, 'text-anchor="end"'))).join('');
    const emptyMsg = qOpt.moving ? 'No moving items (disable Moving filter)' : 'No active items';
    return `<svg class="pp-ec-quad-svg" data-pp-ec-quad-svg="${ax}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${ax} quadrant"><defs><marker id="${mId}" markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="${dk ? '#cbd5e1' : '#475569'}"/></marker></defs>${sR(mX, pT, pW / 2, pH / 2, `fill="#f43f5e" opacity="${dk ? '.15' : '.08'}"`)}${sR(pL, mY, pW / 2, pH / 2, `fill="#10b981" opacity="${dk ? '.12' : '.07'}"`)}${sR(pL, pT, pW, pH, `fill="none" stroke="${gC}" stroke-width="1.2"`)}${sL(mX, pT, mX, pT + pH, `stroke="${gC}" stroke-width="1.2" stroke-dasharray="4 3"`)}${sL(pL, mY, W - pR, mY, `stroke="${gC}" stroke-width="1.2" stroke-dasharray="4 3"`)}${sT(pL + 2, 14, isP ? 'SCHEDULE RISK' : 'EXECUTION RISK', fa(9.5, 800, tC))}${sT(W - pR - 2, 14, 'INTERVENE NOW', fa(9.5, 800, '#e11d48', 'text-anchor="end"'))}${sT(pL + 2, H - 18, 'HEALTHY', fa(9.5, 800, '#059669'))}${sT(W - pR - 2, H - 18, isP ? 'HIGH STRESS' : 'OVERLOADED', fa(9.5, 800, tC, 'text-anchor="end"'))}${tks}${sT(mX, H - 6, isP ? 'Budget / Effort Stress (0–100) →' : 'Peak Capacity Load (0–100) →', fa(10.5, 700, tC, 'text-anchor="middle"'))}${sT(14, mY, isP ? 'Delivery &amp; Schedule Risk →' : 'Execution &amp; Task Risk →', fa(10.5, 700, tC, `text-anchor="middle" transform="rotate(-90 14 ${mY})"`))}${ls.length ? ln + bu + ld + tx : sT(mX, mY, emptyMsg, fa(11.5, 500, tC, 'text-anchor="middle"'))}</svg>`;
  }

  function ppToggleExecCommandHud(force) {
    if (typeof document === 'undefined' || !document.documentElement) return false;
    const cl = document.documentElement.classList;
    const nx = force !== undefined ? !!force : !cl.contains('pp-exec-hud-mode');
    cl.toggle('pp-exec-hud-mode', nx);
    const b = document.getElementById('ppEcHudToggleBtn');
    if (b) { b.textContent = nx ? 'Exit HUD' : 'Fullscreen HUD'; b.setAttribute('aria-pressed', String(nx)); }
    return nx;
  }

  const setP = (k, v, r) => {
    gUi()[k] = v;
    if (r) { selProj = ''; selDept = ''; }
    saveUserEcPrefs();
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    ppRenderExecutiveCommand();
  };
  const ppExecCommandSetWindow = w => setP('execCommandWindow', VW.includes(+w) ? +w : 8);
  const ppExecCommandSetBaseline = id => setP('execCommandBaselineId', String(id || ''));
  const ppExecCommandSetDept = d => setP('execCommandFilterDept', String(d || 'all'), 1);
  const ppExecCommandSetQuadrantAxis = a => setP('execCommandQuadrantAxis', a === 'department' ? 'department' : 'project');
  const ppExecCommandToggleQuadArrows = ax => {
    const k = ax === 'department' ? 'department' : 'project';
    quadOpts[k].arrows = !quadOpts[k].arrows;
    saveUserEcPrefs();
    ppRenderExecutiveCommand();
  };
  const ppExecCommandToggleQuadMoving = ax => {
    const k = ax === 'department' ? 'department' : 'project';
    quadOpts[k].moving = !quadOpts[k].moving;
    saveUserEcPrefs();
    ppRenderExecutiveCommand();
  };
  const ppToggleExecCommandBreakdown = () => { bdOpen = !bdOpen; ppRenderExecutiveCommand(); };
  const ppExecCommandJumpTargets = () => {
    ppToggleExecCommandHud(false);
    if (typeof switchTab === 'function') switchTab('data');
    if (typeof switchDataSubTab === 'function') switchDataSubTab('settings');
    setTimeout(() => {
      const el = document.getElementById('setEcSayDoTarget');
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); }
    }, 80);
  };

  function ppBuildExecutiveSummaryText(m) {
    const mo = m || lastM || ppComputeExecutiveCommandModel();
    if (!mo) return '';
    const db = gDb(), p = mo.pillars, gv = mo.governance;
    const lines = [
      `PulsePlanSecure — Executive Command Brief (${mo.windowWeeks}W: ${mo.curWeeks[0]} → ${mo.curWeeks[mo.curWeeks.length - 1]})`,
      `Pulse Score: ${mo.pulseScore}/100 · ${mo.verdict.label} (${fSgn(mo.pulseDelta, ' pts')} vs prior ${mo.windowWeeks}W)`,
      gv.baselineName
        ? `Baseline: "${gv.baselineName}" (${gv.baselineDate}, ${gv.lastSnapAgeDays ?? 0}d ago) · Drift Δ: ${fSgn(p.delivery.driftDeltaVsBaseline, 'd')} · Effort Δ: ${gv.allocDeltaVsBase !== null ? fSgn(gv.allocDeltaVsBase, ' FTE-w') : '—'}${mo.canFinance && p.financial?.eacDeltaVsBaseline !== null ? ` · Labor Δ: ${fSgn(p.financial.eacDeltaVsBaseline) === '0' ? fmtC(0, db) : fmtC(p.financial.eacDeltaVsBaseline, db)}` : ''}`
        : 'Baseline: None saved',
      '',
      `• Execution Momentum (${p.execution.score}/100): Say-Do ${p.execution.curSayDo ?? '—'}% (target ${p.execution.targetPct}%), Net ${fSgn(p.execution.netFlowCur)}, ${p.execution.agingCount} aging, ${p.execution.blockedCount} blocked`,
      `• Capacity Pressure (${p.capacity.score}/100): ${fSgn(p.capacity.curExcessFteWks, ' FTE-wk')} overload, Util ${p.capacity.curUtilPct}%, Peak ${p.capacity.peakPctCur}% (target ≤${p.capacity.targetPeakPct}%)`,
      `• Delivery & Supply (${p.delivery.score}/100): +${p.delivery.totalDriftDays}d drift (target ≤${p.delivery.maxDriftTarget}d), ${p.delivery.slippedMilestones} slipped ms, ${p.delivery.pbsRiskCount} PBS risk, ${p.delivery.ganttOverdueTasks} Gantt late`,
    ];
    if (mo.canFinance && p.financial) {
      lines.push(`• Financial Trajectory (${p.financial.score}/100): ${p.financial.totalBudgetCost > 0 ? `EAC var ${fSgn(p.financial.eacVariancePct, '%')} (${fmtC(p.financial.eacVarianceCost, db)})` : `Burn ${fmtC(p.financial.curWeeklyBurn, db)}/wk`}, ${p.financial.overBudgetCount} over budget`);
    }
    if (mo.actions.length) {
      lines.push('', `Top Actions (${mo.actions.length}):`);
      mo.actions.forEach((a, i) => lines.push(`${i + 1}. [${a.severity.toUpperCase()}] ${a.domain}: ${a.title} (${a.impactMetric})`));
    }
    return lines.join('\n');
  }

  function ppCopyExecutiveCommandSummary() {
    if (isLk()) return false;
    const txt = ppBuildExecutiveSummaryText();
    if (!txt) return false;
    const done = () => { if (typeof showToast === 'function') showToast('Copied executive summary.', 'success'); };
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
    } else fallbackCopy(txt, done);
    return true;
  }
  function fallbackCopy(txt, onOk) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:-99px';
      document.body.appendChild(ta); ta.select();
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      ta.remove();
      if (ok) onOk();
    } catch (_e) {}
  }

  const canGantt = () => typeof openProjectGanttModal === 'function' && (typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data'));

  function ppExecCommandRunAction(i) {
    const a = lastM?.actions?.[+i];
    if (!a) return false;
    ppToggleExecCommandHud(false);
    const g = a.actionArgs || {}, t = a.actionType;
    const sH = typeof switchHealthSubTab === 'function' ? switchHealthSubTab : null;
    if (t === 'bottleneck' && typeof openBottleneckResolverModal === 'function') { openBottleneckResolverModal(g.deptId, g.weekKey); return true; }
    if (t === 'triage' && typeof ppOpenCarryOverTriageModal === 'function') { ppOpenCarryOverTriageModal(g.deptId || 'all'); return true; }
    if (t === 'gaps' && gFn('ppOpenGanttRoadmapGapModal')) { gFn('ppOpenGanttRoadmapGapModal')(g.projId || ''); return true; }
    if (t === 'gantt' && g.projId && canGantt()) { openProjectGanttModal(g.projId); return true; }
    if (t === 'delivery' && sH) { sH('delivery'); return true; }
    if (t === 'budget' && canFin() && sH) { sH('budget'); return true; }
    if (t === 'snapshot' && typeof openSnapshotModal === 'function') { openSnapshotModal(); return true; }
    if (sH) sH('capacity');
    return false;
  }

  function drillQ(ax, id) {
    const u = gUi();
    const it = lastM ? (ax === 'department' ? lastM.quadrant.departments : lastM.quadrant.projects).find(x => x.id === id) : null;
    if (!it) return;
    ppToggleExecCommandHud(false);
    if (it.drillType === 'gantt' && canGantt()) openProjectGanttModal(it.drillId);
    else if (it.drillType === 'dept' && typeof switchTab === 'function') {
      u.filterDept = it.drillId; u.timeUnit = 'week'; if (it.drillWeek) u.startWeek = it.drillWeek; switchTab('matrix');
    } else if (typeof switchTab === 'function') { u.filterProj = it.drillId; switchTab('projects'); }
  }

  function quadPanel(ax, title, desc, items, selId, fm) {
    const qOpt = quadOpts[ax] || { arrows: true, moving: false };
    const q = selId ? items.find(x => x.id === selId) : null;
    const shown = qOpt.moving ? items.filter(it => Math.hypot(it.x - it.prevX, it.y - it.prevY) >= 2) : items;
    const ovGroups = findOverlapGroups(shown);
    const ovHtml = ovGroups.length
      ? ovGroups.map(g => `<div class="pp-ec-ov-row" data-pp-ec-ov="${ax}"><b>Stacked &times;${g.length}:</b>${g.map(it => `<button type="button" class="pp-ec-ov-pill${selId === it.id ? ' is-sel' : ''}" data-pp-ec-qax="${ax}" data-pp-ec-qitem="${esc(it.id)}">[${esc(it.code)}]</button>`).join('')}</div>`).join('')
      : '';
    const tgls = `<div class="pp-ec-grp"><button type="button" class="pp-ec-qchip${qOpt.arrows ? ' is-on' : ''}" data-pp-ec-qarr="${ax}" onclick="ppExecCommandToggleQuadArrows('${ax}')" aria-pressed="${qOpt.arrows}">Arrows</button><button type="button" class="pp-ec-qchip${qOpt.moving ? ' is-on' : ''}" data-pp-ec-qmov="${ax}" onclick="ppExecCommandToggleQuadMoving('${ax}')" aria-pressed="${qOpt.moving}">Moving</button>${sp('pp-ec-sub', `${shown.length}/${items.length}`)}</div>`;
    return `<div class="pp-ec-panel" data-pp-ec-quad="${ax}">${dv('pp-ec-row', `<h3 class="pp-ec-h">${title}</h3>${tgls}`)}<p class="pp-ec-exp">${desc}</p>${dv('pp-ec-svg-wrap', buildQuadSvg(items, ax, selId, qOpt))}${ovHtml}${q ? dv('pp-ec-qsel', sp('truncate', `<b>[${esc(q.code)}] ${esc(q.name)}</b> &middot; ${esc(q.quadrant)} (${q.x},${q.y}) &middot; ${esc(q.summary)}${q.vsBaseText ? ` &middot; <b>${esc(q.vsBaseText)}</b>` : ''}`) + `<button type="button" data-pp-ec-drill-ax="${ax}" data-pp-ec-drill="${esc(q.id)}" class="pp-ec-cta shrink-0">Open &rarr;</button>`) : '<div class="pp-ec-exp">Click or arrow-key a bubble to inspect &amp; jump (Esc clears selection first; chart stays unchanged on return).</div>'}${dv('pp-ec-fm', `<b>How risk is estimated:</b> ${fm}`)}</div>`;
  }

  function wireQuadInteractions(mt) {
    // Click / Enter / Space selection on bubbles, labels, and overlap pills
    mt.querySelectorAll('[data-pp-ec-qitem]').forEach(el => {
      const sel = () => {
        const id = el.getAttribute('data-pp-ec-qitem') || '';
        const ax = el.getAttribute('data-pp-ec-qax') || 'project';
        if (ax === 'department') selDept = selDept === id ? '' : id;
        else selProj = selProj === id ? '' : id;
        ppRenderExecutiveCommand();
      };
      el.addEventListener('click', sel);
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sel(); return; }
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
          const ax = el.getAttribute('data-pp-ec-qax') || 'project';
          const svg = mt.querySelector(`[data-pp-ec-quad-svg="${ax}"]`);
          if (!svg) return;
          const bubs = [...svg.querySelectorAll('.pp-ec-quad-bubble')];
          if (bubs.length < 2) return;
          const curIdx = bubs.findIndex(b => b.getAttribute('data-pp-ec-qitem') === el.getAttribute('data-pp-ec-qitem'));
          const step = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
          const nextIdx = (curIdx + step + bubs.length) % bubs.length;
          e.preventDefault();
          bubs[nextIdx].focus();
        }
      });
    });

    // Hover & focus dimming of non-active items inside each quadrant SVG
    mt.querySelectorAll('[data-pp-ec-quad-svg]').forEach(svg => {
      const els = [...svg.querySelectorAll('[data-pp-ec-qfor]')];
      const focusId = id => {
        els.forEach(node => {
          const hit = node.getAttribute('data-pp-ec-qfor') === id;
          node.classList.toggle('is-focus', hit);
          node.classList.toggle('is-dim', !hit);
        });
      };
      const clearFocus = () => els.forEach(node => node.classList.remove('is-focus', 'is-dim'));
      svg.querySelectorAll('.pp-ec-quad-bubble, .pp-ec-qlbl').forEach(node => {
        const id = node.getAttribute('data-pp-ec-qfor');
        node.addEventListener('pointerenter', () => focusId(id));
        node.addEventListener('focus', () => focusId(id));
      });
      svg.addEventListener('pointerleave', clearFocus);
      svg.addEventListener('focusout', e => { if (!svg.contains(e.relatedTarget)) clearFocus(); });
    });

    mt.querySelectorAll('[data-pp-ec-drill]').forEach(el => {
      el.addEventListener('click', e => drillQ(
        e.currentTarget.getAttribute('data-pp-ec-drill-ax') || 'project',
        e.currentTarget.getAttribute('data-pp-ec-drill') || ''
      ));
    });
  }

  function ppRenderExecutiveCommand() {
    if (typeof document === 'undefined') return null;
    const mt = document.getElementById('healthMountCommand');
    if (!mt) return null;
    const db = gDb();
    if (isLk() || !db) { mt.innerHTML = ''; lastM = null; return null; }
    loadUserEcPrefs(false);
    const m = ppComputeExecutiveCommandModel(db);
    lastM = m;
    if (!m) { mt.innerHTML = ''; return null; }
    const u = gUi(), p = m.pillars, gv = m.governance, tg = m.targets;
    const hud = !!document.documentElement?.classList?.contains('pp-exec-hud-mode');
    const [aL, aS] = acPair();
    let wiH = '';
    if (u.whatIfMode && typeof liveDB !== 'undefined' && liveDB && liveDB !== db) {
      const lm = ppComputeExecutiveCommandModel(liveDB, { skipShardLoad: 1, windowWeeks: m.windowWeeks });
      if (lm) {
        wiH = `<div class="pp-ec-whatif-strip" role="status">${sp('', `<b>What-If:</b> Pulse ${lm.pulseScore}&rarr;<b>${m.pulseScore}</b> (${fSgn(m.pulseScore - lm.pulseScore)})`)}${sp('flex flex-wrap gap-3', sp('', `Peak ${lm.pillars.capacity.projPeakPct}%&rarr;${p.capacity.projPeakPct}%`) + (m.canFinance && p.financial && lm.pillars.financial ? sp('', `Overrun ${fmtC(lm.pillars.financial.totalOverrunCost, db)}&rarr;${fmtC(p.financial.totalOverrunCost, db)}`) : ''))}</div>`;
      }
    }
    const snO = op('', !u.execCommandBaselineId, `Auto${gv.baselineName ? ` (${esc(gv.baselineName)})` : ''}`)
      + gv.snapshots.map(s => op(esc(s.id), u.execCommandBaselineId === s.id, esc(s.name))).join('');
    const baseH = gv.baselineName
      ? `<div class="pp-ec-base${u.execCommandBaselineId ? ' pp-ec-base-on' : ''}" data-pp-ec-base-strip="1">${dv('pp-ec-grp', `<label class="pp-ec-blbl" for="ppEcBaseSel">Baseline</label><select id="ppEcBaseSel" class="pp-ec-sel pp-ec-base-sel" aria-label="Baseline" onchange="ppExecCommandSetBaseline(this.value)">${snO}</select>${sp('pp-ec-chip', `${gv.baselineDate} · ${gv.lastSnapAgeDays ?? 0}d ago`)}${sp('pp-ec-sub whitespace-nowrap', `${gv.baselineMsCount} ms · ${gv.baselineAllocCount} allocs`)}`)}${dv('pp-ec-grp shrink-0', sp('whitespace-nowrap', 'Drift &Delta;: ' + (p.delivery.driftDeltaVsBaseline !== null ? dPill(p.delivery.driftDeltaVsBaseline, 'd', 1) : '—')) + sp('whitespace-nowrap', 'Effort &Delta;: ' + (gv.allocDeltaVsBase !== null ? dPill(gv.allocDeltaVsBase, ' FTE-w', 1) : '—')) + (m.canFinance && p.financial?.eacDeltaVsBaseline !== null ? sp('whitespace-nowrap', 'Labor &Delta;: ' + cPill(p.financial.eacDeltaVsBaseline, db, '')) : ''))}</div>`
      : `<div class="pp-ec-base" data-pp-ec-base-strip="1"><b>Baseline:</b> Save a snapshot in Baselines &amp; Audit to track deltas.</div>`;
    const bdH = bdOpen
      ? `<div class="pp-ec-breakdown" role="region">${dv('pp-ec-row mb-1.5', `<b>Pulse Formula (${m.canFinance ? '4 pillars' : '3 pillars · non-Finance'})</b>${sp('pp-ec-sub', `Prev ${m.windowWeeks}W: <b>${m.prevPulseScore}</b> · Targets: SD≥${tg.sayDoTargetPct}%, Drift≤${tg.maxDriftDays}d, Peak≤${tg.maxPeakLoadPct}%`)}`)}${dv(`grid grid-cols-2 sm:grid-cols-${m.scoreBreakdown.length} gap-2`, m.scoreBreakdown.map(b => dv('pp-ec-bd-c', dv('pp-ec-lbl', `${esc(b.label)} (${b.weight}%)`) + dv('text-sm font-extrabold tabular-nums', `${b.score} ${sp('pp-ec-sub', `(${fSgn(b.score - b.prevScore)})`)}`))).join(''))}</div>`
      : '';
    const wb = (w, l) => `<button type="button" class="pp-ec-ctrl-btn${m.windowWeeks === w ? ' is-active' : ''}" data-pp-ec-win="${w}" onclick="ppExecCommandSetWindow(${w})">${l}</button>`;
    const bn = p.capacity.topBottleneck;
    const bnTxt = bn ? `${esc(bn.code)} ${bn.excessFteWks > 0 ? bn.excessSharePct : bn.peakPct}%` : 'None';
    const eX = p.execution, cX = p.capacity, dX = p.delivery, fX = p.financial;
    const cards = [
      mkPillar('execution', 'Execution Momentum', eX.tone, eX.curSayDo !== null ? `${eX.curSayDo}%` : '&mdash;', `Say-Do (${eX.doneCur}/${eX.denomCur})`, dPill(eX.sayDoDelta, ' pts'), [['Net Flow', fSgn(eX.netFlowCur), eX.netFlowCur > 0 ? 'text-amber-700' : 'text-emerald-700'], ['Aging &ge;2&times;', `${eX.agingCount} (${eX.agingPct}%)`, eX.agingCount ? 'text-amber-700' : ''], ['Blocked', eX.blockedCount, eX.blockedCount ? 'text-rose-600' : '']], eX.projectionText, 'Weekly reliability & WIP.', eX.spark, eX.sparkTarget, `Tgt &ge;${tg.sayDoTargetPct}%`),
      mkPillar('capacity', 'Capacity Pressure', cX.tone, `${cX.curExcessFteWks > 0 ? '+' : ''}${cX.curExcessFteWks} ${sp('text-xs font-bold text-slate-500', 'FTE-wk')}`, `Overload (&gt;${N(db.settings?.overThreshold) || 100}%)`, dPill(cX.excessDelta, ' FTE-w', 1), [['Util Avg', `${cX.curUtilPct}%`], ['Comm/Pipe', `${cX.committedSharePct}/${cX.pipelineSharePct}%`], ['Bottleneck', bnTxt, bn?.excessFteWks > 0 ? 'text-rose-600' : '']], cX.projectionText, 'FTE-w over threshold.', cX.spark, cX.sparkTarget, `Peak &le;${tg.maxPeakLoadPct}%`),
      mkPillar('delivery', 'Delivery &amp; Supply Risk', dX.tone, dX.totalDriftDays > 0 ? `+${dX.totalDriftDays}d` : '0d', `${dX.slippedMilestones} slipped ms`, dX.driftDeltaVsBaseline !== null ? dPill(dX.driftDeltaVsBaseline, 'd', 1, 'base') : sp('pp-ec-delta pp-ec-delta-flat', 'No base'), [['Gantt Over', dX.ganttOverdueTasks, dX.ganttOverdueTasks ? 'text-rose-600' : ''], ['PBS Risk', dX.pbsRiskCount, dX.pbsRiskCount ? 'text-rose-600' : ''], ['0-FTE Gaps', dX.uncoveredGanttSlots, dX.uncoveredGanttSlots ? 'text-amber-700' : '']], dX.projectionText, 'Drift, Gantt, PBS & gaps.', dX.spark, dX.sparkTarget, `Tgt &le;${tg.maxDriftDays}d`),
    ];
    if (m.canFinance && fX) {
      cards.push(mkPillar('financial', 'Financial Trajectory', fX.tone, fX.totalBudgetCost > 0 ? fSgn(fX.eacVariancePct, '%') : `${esc(fmtC(fX.curWeeklyBurn, db))}/wk`, fX.totalBudgetCost > 0 ? `EAC vs Bud (${esc(fmtC(fX.eacVarianceCost, db))})` : 'Weekly Burn', fX.eacDeltaVsBaseline !== null ? cPill(fX.eacDeltaVsBaseline, db) : dPill(fX.burnDeltaPct, '%', 1, 'burn'), [['Burn/wk', esc(fmtC(fX.curWeeklyBurn, db))], ['Pipeline', esc(fmtC(fX.pipelineExposureCost, db))], ['Over Bud', fX.overBudgetCount, fX.overBudgetCount ? 'text-rose-600' : '']], fX.projectionText, 'EAC vs budget & burn.', fX.spark, fX.sparkTarget, ''));
    }
    const actH = !m.actions.length
      ? dv('text-xs font-semibold text-emerald-700 py-2', '&#10003; All pillars within targets.')
      : dv('pp-ec-actions-list', m.actions.map((a, i) => `<div class="pp-ec-action-row" data-pp-ec-action="${esc(a.id)}">${dv('pp-ec-grp flex-1', sp('pp-ec-sev pp-ec-sev-' + a.severity, esc(a.severity)) + sp('pp-ec-dom', esc(a.domain)) + sp('text-xs font-bold', esc(a.title)) + sp('pp-ec-sub hidden md:inline', '&mdash; ' + esc(a.detail)))}${dv('flex items-center gap-2 shrink-0', sp('text-xs font-extrabold tabular-nums', esc(a.impactMetric)) + `<button type="button" onclick="ppExecCommandRunAction(${i})" class="pp-ec-cta">${esc(a.actionLabel)} &rarr;</button>`)}</div>`).join(''));
    const lg = (bg, tx) => sp('inline-flex items-center gap-1.5', `<span class="w-3 h-0.5 rounded" style="${bg}"></span>${tx}`);
    const pFm = `X=(${m.canFinance ? 'Bud%' : 'Days%'}−40)&times;1.15 (fallback effort&times;8). Y=(100−Say-Do%)&times;.45 + drift&times;2.1 + Gantt&times;15 + PBS&times;20 + At-Risk(+18). Size=&radic;FTE-wk; arrow=prev ${m.windowWeeks}W&rarr;cur.`;
    const dFm = `X=(Peak%−40)&times;1.05. Y=(100−Say-Do%)&times;.7 + blocked&times;14 + aging(&ge;2&times;)&times;10. Size=&radic;cap FTE-wk; arrow=prev ${m.windowWeeks}W&rarr;cur.`;
    const bLoadLeg = gv.baselineAvgLoadPct !== null ? sp('inline-flex items-center gap-1.5', `<span class="w-3 border-t-2 border-dotted border-indigo-500"></span>Base (${gv.baselineAvgLoadPct}%)`) : '';
    const tgtBtn = isAdmin() ? `<button type="button" onclick="ppExecCommandJumpTargets()" class="pp-ec-btn" title="Configure Admin KPI alert targets">Targets</button>` : '';

    mt.innerHTML = `<div class="pp-ec-shell" data-pp-exec-command="1">${dv('pp-ec-bar', dv('pp-ec-grp', `<button type="button" class="pp-ec-score-btn" onclick="ppToggleExecCommandBreakdown()" aria-expanded="${!!bdOpen}">${ringSvg(m.pulseScore, m.verdict.tone)}${dv('text-left leading-tight', dv('flex items-center gap-1.5', sp('text-xs font-extrabold whitespace-nowrap', 'Pulse Score') + sp('pp-ec-verdict pp-ec-verdict-' + m.verdict.tone, esc(m.verdict.label))) + dv('flex items-center gap-1.5 mt-0.5', dPill(m.pulseDelta, ' pts', 0, `vs ${m.windowWeeks}W`) + sp('text-[10px] font-semibold text-slate-400', 'Formula&#9662;')))}</button>` + dv('pp-ec-grp', sp('pp-ec-chip', `Check-in ${gv.freshCheckIns}/${gv.totalDepts}`) + sp('pp-ec-chip', `Base ${gv.lastSnapAgeDays !== null ? gv.lastSnapAgeDays + 'd' : 'None'}`) + sp('pp-ec-chip', `Vel ${gv.changeVelocityCur}/${gv.changeVelocityPrev}`))) + dv('pp-ec-grp shrink-0', `<div class="pp-ec-ctrl-grp" role="group">${wb(4, '4W')}${wb(8, '8W')}${wb(12, '12W')}${wb(13, 'Qtr')}</div><select class="pp-ec-sel" aria-label="Filter dept" onchange="ppExecCommandSetDept(this.value)">${op('all', m.filterDept === 'all', 'All Depts')}${(db.departments || []).filter(Boolean).map(d => op(esc(d.id), m.filterDept === d.id, `[${esc(d.code)}] ${esc(d.name)}`)).join('')}</select><button type="button" class="pp-ec-btn${u.includeTentative !== false ? ' pp-ec-btn-on' : ''}" onclick="if(typeof toggleIncludeTentative==='function')toggleIncludeTentative();">${u.includeTentative !== false ? 'Pipe: ON' : 'Committed'}</button>${tgtBtn}<button type="button" id="ppEcCopyBtn" onclick="ppCopyExecutiveCommandSummary()" class="pp-ec-btn">Copy Summary</button><button type="button" onclick="ppExportExecutiveCommandPdf()" class="pp-ec-btn">Brief PDF</button><button type="button" id="ppEcHudToggleBtn" aria-pressed="${hud}" onclick="ppToggleExecCommandHud()" class="pp-ec-hud">${hud ? 'Exit HUD' : 'Fullscreen HUD'}</button>`))}${baseH}${bdH}${wiH}${dv(`grid grid-cols-1 sm:grid-cols-2 ${m.canFinance ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3`, cards.join(''))}${dv('pp-ec-panel', dv('pp-ec-row', `<h3 class="pp-ec-h">Unified Trajectory &amp; Forecast</h3>` + dv('pp-ec-leg', lg('background:' + aL, 'Load %') + lg('background:' + aS, 'Say-Do %') + bLoadLeg + sp('inline-flex items-center gap-1.5', '<span class="w-3 border-t-2 border-dashed border-rose-500"></span>100%'))) + `<p class="pp-ec-exp">Org load (%) vs Say-Do (%) across prev ${m.windowWeeks}W, current &amp; forecast (dashed=projection; &gt;100%=overload${gv.baselineAvgLoadPct !== null ? `; dotted=selected baseline avg ${gv.baselineAvgLoadPct}%` : ''}).</p>` + dv('pp-ec-svg-wrap', buildTrajSvg(m)))}${dv('pp-ec-quads', quadPanel('project', 'Project Risk Quadrant &amp; Drift', 'Stress (X) vs delivery risk (Y). Top-right needs action. Hover to focus.', m.quadrant.projects, selProj, pFm) + quadPanel('department', 'Department Risk Quadrant &amp; Drift', 'Peak load (X) vs execution risk (Y). Top-right=overload &amp; missed tasks.', m.quadrant.departments, selDept, dFm))}<div class="pp-ec-panel" data-pp-ec-actions="1">${dv('pp-ec-row', `<h3 class="pp-ec-h">Corrective Actions Radar (Top ${m.actions.length})</h3>${sp('pp-ec-sub', 'Severity &times; impact')}`)}<p class="pp-ec-exp">Top bottlenecks, target breaches, slips &amp; overruns. Click to resolve.</p>${actH}</div></div>`;

    wireQuadInteractions(mt);
    return m;
  }

  function ppExportExecutiveCommandPdf() {
    if (isLk()) return false;
    const ns = typeof window !== 'undefined' ? window.jspdf : null;
    if (!ns?.jsPDF) { if (typeof showToast === 'function') showToast('PDF engine unavailable.', 'error'); return false; }
    const m = lastM || ppComputeExecutiveCommandModel();
    if (!m) return false;
    const db = gDb(), d = new ns.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const mg = 12, W = 297, uW = W - mg * 2, p = m.pillars, gv = m.governance, tg = m.targets, [aL, aS] = acPair();
    const pdS = s => String(s ?? '').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/→/g, '->').replace(/[−–—]/g, '-').replace(/×/g, 'x').replace(/[“”]/g, '"');
    const tx = (sz, b, c, s, x, y, o) => { d.setFontSize(sz); d.setFont(undefined, b ? 'bold' : 'normal'); d.setTextColor(...c); d.text(Array.isArray(s) ? s.map(pdS) : pdS(s), x, y, o); };
    const rf = (c, x, y, w, h) => { d.setFillColor(...c); d.rect(x, y, w, h, 'F'); };
    const bx = (x, y, w, h, f, s, r = 2) => { d.setFillColor(...f); d.setDrawColor(...s); d.roundedRect(x, y, w, h, r, r, 'FD'); };
    const tb = (y, h, b, f) => d.autoTable?.({ startY: y, margin: { left: mg, right: mg }, head: [h.map(pdS)], body: b.map(r => r.map(pdS)), styles: { fontSize: 6.7, cellPadding: 1.25 }, headStyles: { fillColor: f, textColor: 255, fontSize: 6.7 } });
    const ft = pg => tx(6.5, 0, [100, 116, 139], `Page ${pg}/2 · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · PulsePlanSecure${m.canFinance ? '' : ' (Non-Finance)'}`, mg, 203);
    const SL = [15, 23, 42], MD = [71, 85, 105], MU = [100, 116, 139], BD = [203, 213, 225], WH = [255, 255, 255];

    rf(SL, 0, 0, W, 24); d.setDrawColor(...tRgb(m.verdict.tone)); d.setLineWidth(1.6); d.circle(mg + 9, 12, 7.5, 'S'); d.setLineWidth(0.2);
    tx(10.5, 1, WH, String(m.pulseScore), mg + 9, 13.5, { align: 'center' });
    tx(13, 1, WH, 'PulsePlanSecure - Executive Command Center', mg + 21, 9.5);
    tx(7.8, 0, BD, `${m.windowWeeks}W (${m.curWeeks[0]} to ${m.curWeeks[m.curWeeks.length - 1]}) | ${m.verdict.label.toUpperCase()} (${fSgn(m.pulseDelta)} pts) | Targets: SD>=${tg.sayDoTargetPct}%, Drift<=${tg.maxDriftDays}d, Peak<=${tg.maxPeakLoadPct}%`, mg + 21, 15.5);
    tx(7.5, 0, BD, `Baseline: ${gv.baselineName ? `"${gv.baselineName}" (${gv.baselineDate}, ${gv.lastSnapAgeDays}d) · Drift ${fSgn(p.delivery.driftDeltaVsBaseline, 'd')} · Effort ${gv.allocDeltaVsBase !== null ? fSgn(gv.allocDeltaVsBase, ' FTE-w') : '-'}` : 'None'}`, mg + 21, 20.5);

    const eX = p.execution, cX = p.capacity, dX = p.delivery, fX = p.financial;
    const cs = [
      ['Execution', eX.tone, eX.curSayDo !== null ? `${eX.curSayDo}%` : '-', `Say-Do (${eX.doneCur}/${eX.denomCur}) · Tgt >=${tg.sayDoTargetPct}%`, `Net ${fSgn(eX.netFlowCur)} | Aging ${eX.agingCount} | Blk ${eX.blockedCount}`, eX.projectionText],
      ['Capacity', cX.tone, `${cX.curExcessFteWks > 0 ? '+' : ''}${cX.curExcessFteWks} FTE-wk`, `Util ${cX.curUtilPct}% | Peak <=${tg.maxPeakLoadPct}%`, `Bottl. ${cX.topBottleneck?.code || 'None'} | Peak ${cX.projPeakPct}%`, cX.projectionText],
      ['Delivery', dX.tone, `${dX.totalDriftDays > 0 ? '+' : ''}${dX.totalDriftDays}d`, `${dX.slippedMilestones} slipped · Tgt <=${tg.maxDriftDays}d`, `Gantt ${dX.ganttOverdueTasks} | PBS ${dX.pbsRiskCount} | Gap ${dX.uncoveredGanttSlots}`, dX.projectionText],
    ];
    if (m.canFinance && fX) cs.push(['Financial', fX.tone, fX.totalBudgetCost > 0 ? fSgn(fX.eacVariancePct, '%') : `${fmtC(fX.curWeeklyBurn, db)}/wk`, `Burn ${fmtC(fX.curWeeklyBurn, db)}/wk`, `Pipe ${fmtC(fX.pipelineExposureCost, db)} | Over ${fX.overBudgetCount}`, fX.projectionText]);
    const cw = (uW - 3.5 * (cs.length - 1)) / cs.length;
    cs.forEach((c, i) => {
      const cx = mg + i * (cw + 3.5);
      bx(cx, 28, cw, 31, [248, 250, 252], BD); rf(tRgb(c[1]), cx, 28, cw, 1.4);
      tx(6.8, 1, MU, c[0].toUpperCase(), cx + 3, 33.5); tx(12, 1, SL, c[2], cx + 3, 40.5);
      tx(6.8, 0, MD, c[3], cx + 3, 45); tx(6.8, 1, SL, c[4], cx + 3, 49.5);
      tx(6.4, 0, [79, 70, 229], d.splitTextToSize(pdS('Proj: ' + c[5]), cw - 6).slice(0, 2), cx + 3, 53.5);
    });

    const ty = 63, th = 72, gX = mg + 11, gY = ty + 11, gW = uW - 16, gH = th - 19;
    bx(mg, ty, uW, th, WH, BD);
    tx(8, 1, SL, 'UNIFIED TRAJECTORY & FORECAST', mg + 4, ty + 5.5);
    tx(6.2, 0, MU, 'Load (%) vs Say-Do (%) across prev, current & forecast (dashed=proj; 100%=overload).', mg + 62, ty + 5.5);
    const pts = m.trajectory || [];
    if (pts.length > 1) {
      const bLoad = gv.baselineAvgLoadPct;
      const mxL = Math.max(120, Math.ceil(Math.max(...pts.map(z => z.loadPct || 0), bLoad || 0, 100) / 20) * 20);
      const xO = i => gX + (i / (pts.length - 1)) * gW, yO = v => gY + gH - (clp(v, 0, mxL) / mxL) * gH;
      const fC = pts.findIndex(z => z.band === 'cur'), fP = pts.findIndex(z => z.band === 'proj');
      const pbx = fC > 0 ? (xO(fC - 1) + xO(fC)) / 2 : gX, nbx = fP > 0 ? (xO(fP - 1) + xO(fP)) / 2 : gX + gW;
      rf([241, 245, 249], gX, gY, Math.max(0, pbx - gX), gH); rf([240, 253, 250], nbx, gY, Math.max(0, gX + gW - nbx), gH);
      [0, 50, 100, mxL].filter((v, i, a) => a.indexOf(v) === i).forEach(v => {
        d.setDrawColor(...(v === 100 ? [244, 63, 94] : [226, 232, 240]));
        d.setLineDashPattern(v === 100 ? [2, 1.5] : [], 0);
        d.line(gX, yO(v), gX + gW, yO(v)); d.setLineDashPattern([], 0);
        tx(6, v === 100, v === 100 ? [225, 29, 72] : MD, v + '%', gX - 1.5, yO(v) + 1.5, { align: 'right' });
      });
      if (bLoad !== null && Number.isFinite(bLoad)) {
        d.setDrawColor(99, 102, 241); d.setLineDashPattern([1, 1.5], 0);
        d.line(gX, yO(bLoad), gX + gW, yO(bLoad)); d.setLineDashPattern([], 0);
        tx(5.6, 1, [67, 56, 202], `Base load ${bLoad}%`, gX + gW - 1, Math.max(gY + 3, yO(bLoad) - 1.2), { align: 'right' });
      }
      tx(6, 1, MD, `PREV ${m.windowWeeks}W`, gX + 2, gY - 1.5); tx(6, 1, MD, `CUR ${m.windowWeeks}W`, pbx + 2, gY - 1.5); tx(6, 1, hexRgb(aL), 'FORECAST', nbx + 2, gY - 1.5);
      const ser = (rgb, vals, da) => {
        d.setDrawColor(...rgb); d.setLineWidth(da ? 0.5 : 0.65); d.setLineDashPattern(da ? [2, 1.2] : [], 0);
        let x0 = null, y0 = null;
        vals.forEach((v, i) => {
          if (v == null) { x0 = null; return; }
          const x = xO(i), y = yO(v);
          if (x0 !== null) d.line(x0, y0, x, y);
          d.setFillColor(...rgb); d.circle(x, y, 0.7, 'F');
          x0 = x; y0 = y;
        });
        d.setLineDashPattern([], 0); d.setLineWidth(0.2);
      };
      ser(hexRgb(aL), pts.map((z, i) => (i < fP ? z.loadPct : null)), 0);
      ser(hexRgb(aL), pts.map((z, i) => (i >= fP - 1 ? z.loadPct : null)), 1);
      ser(hexRgb(aS), pts.map(z => (z.band !== 'proj' ? z.sayDoPct : null)), 0);
      const lSi = pts.reduce((a, z, i) => (z.band !== 'proj' && z.sayDoPct !== null ? i : a), -1);
      ser(hexRgb(aS), pts.map((z, i) => (i === lSi ? z.sayDoPct : z.band === 'proj' ? z.sayDoProjected : null)), 1);
      pts.forEach((z, i) => { if (!(i % (pts.length > 22 ? 3 : 2)) || i === pts.length - 1) tx(5.8, 0, MD, z.shortLbl, xO(i), gY + gH + 4, { align: 'center' }); });
    }
    tx(8.5, 1, SL, `CORRECTIVE ACTIONS RADAR (TOP ${m.actions.length})`, mg, 141);
    if (m.actions.length) tb(143, ['Severity', 'Domain', 'Issue', 'Detail', 'Impact', 'Action'], m.actions.map(a => [a.severity.toUpperCase(), a.domain, a.title, a.detail, a.impactMetric, a.actionLabel]), [30, 41, 59]);
    ft(1);

    d.addPage(); rf(SL, 0, 0, W, 13); tx(10.5, 1, WH, 'Risk Quadrant & Drift Analysis - Projects & Departments', mg, 8.5);
    const drawQ = (qx, title, items, ax, fm) => {
      const qw = (uW - 5) / 2, qy = 16, qh = 88, px = qx + 11, py = qy + 11, pw = qw - 15, ph = qh - 29;
      const mx = px + pw / 2, my = py + ph / 2, isP = ax === 'project';
      bx(qx, qy, qw, qh, WH, BD); tx(7.8, 1, SL, title, qx + 4, qy + 5);
      rf([255, 241, 242], mx, py, pw / 2, ph / 2); rf([236, 253, 245], px, my, pw / 2, ph / 2);
      d.setDrawColor(...BD); d.rect(px, py, pw, ph, 'S'); d.setLineDashPattern([1.5, 1.5], 0); d.line(mx, py, mx, py + ph); d.line(px, my, px + pw, my); d.setLineDashPattern([], 0);
      tx(5.6, 1, MD, isP ? 'SCHEDULE RISK' : 'EXECUTION RISK', px + 1, py - 1.3); tx(5.6, 1, [225, 29, 72], 'INTERVENE NOW', px + pw - 1, py - 1.3, { align: 'right' });
      tx(5.6, 1, [5, 150, 105], 'HEALTHY', px + 1, py + ph + 3.2); tx(5.6, 1, MD, isP ? 'HIGH STRESS' : 'OVERLOADED', px + pw - 1, py + ph + 3.2, { align: 'right' });
      tx(5.8, 0, MD, isP ? 'Budget / Effort Stress (0-100) ->' : 'Peak Capacity Load (0-100) ->', mx, py + ph + 6.5, { align: 'center' });
      const xO = v => px + 4 + (clp(v, 0, 100) / 100) * (pw - 8), yO = v => py + ph - 4 - (clp(v, 0, 100) / 100) * (ph - 8);
      const ls = layoutQuad(items, xO, yO, px, py, pw, ph, it => clp(it.size / 4.4, 1.7, 3.6), 2.2, 0.6);
      ls.forEach(n => {
        const rgb = hexRgb(n.it.color);
        if (Math.hypot(n.tx - n.ox, n.ty - n.oy) > 1.5) { d.setDrawColor(...rgb); d.setLineDashPattern([1, 0.8], 0); d.line(n.ox, n.oy, n.cx, n.cy); d.setLineDashPattern([], 0); d.setFillColor(...rgb); d.circle(n.ox, n.oy, 0.75, 'F'); }
        if (n.sh) { d.setDrawColor(...MU); d.setLineDashPattern([0.6, 0.6], 0); d.line(n.tx, n.ty, n.cx, n.cy); d.setLineDashPattern([], 0); d.setFillColor(...MU); d.circle(n.tx, n.ty, 0.55, 'F'); }
      });
      ls.forEach(n => { d.setFillColor(...hexRgb(n.it.color)); d.setDrawColor(...WH); d.circle(n.cx, n.cy, n.r, 'FD'); });
      ls.forEach(n => { if (n.ldr) { d.setDrawColor(...MD); d.setLineWidth(0.18); d.line(n.cx, n.cy, n.lx, n.ly - 0.8); d.setLineWidth(0.2); } });
      ls.forEach(n => { rf(WH, n.lx - n.lw / 2 - 0.3, n.ly - 1.95, n.lw + 0.6, 2.55); tx(5.6, 1, SL, n.lb, n.lx, n.ly, { align: 'center' }); });
      bx(qx + 3, qy + qh - 9.2, qw - 6, 7.6, [248, 250, 252], [226, 232, 240], 1);
      tx(5.2, 0, MD, d.splitTextToSize(pdS('Risk formula: ' + fm), qw - 10).slice(0, 2), qx + 4.5, qy + qh - 6.1);
    };
    drawQ(mg, 'PROJECT RISK QUADRANT & DRIFT', m.quadrant.projects, 'project', `X=(${m.canFinance ? 'Bud%' : 'Days%'}-40)x1.15; Y=(100-SayDo)x.45+driftx2.1+Ganttx15+PBSx20+AtRisk(18).`);
    drawQ(mg + (uW - 5) / 2 + 5, 'DEPARTMENT RISK QUADRANT & DRIFT', m.quadrant.departments, 'department', 'X=(Peak%-40)x1.05; Y=(100-SayDo)x.7+blkx14+agingx10.');
    const qRow = r => [r.code, r.name, r.quadrant, String(r.x), String(r.y), `${r.prevX},${r.prevY}->${r.x},${r.y}`, r.summary + (r.vsBaseText ? ` | ${r.vsBaseText}` : '')];
    tx(8, 1, SL, 'PROJECT EXPOSURE', mg, 109);
    tb(111, ['Code', 'Project', 'Quadrant', 'X', 'Y', 'Prev->Cur', 'Summary'], m.quadrant.projects.slice().sort((a, b) => (b.x + b.y) - (a.x + a.y)).slice(0, 8).map(qRow), [15, 118, 110]);
    const dy = (d.lastAutoTable?.finalY || 140) + 5; tx(8, 1, SL, 'DEPARTMENT EXPOSURE', mg, dy);
    tb(dy + 2, ['Code', 'Department', 'Quadrant', 'X', 'Y', 'Prev->Cur', 'Summary'], m.quadrant.departments.slice().sort((a, b) => (b.x + b.y) - (a.x + a.y)).map(qRow), [51, 65, 85]);
    tx(6.6, 1, MD, `Pulse Formula: ${m.scoreBreakdown.map(b => `${b.label} ${b.score} (${b.weight}%)`).join(' | ')} = ${m.pulseScore}/100 (prev ${m.prevPulseScore})`, mg, (d.lastAutoTable?.finalY || 178) + 6);
    ft(2);

    const fn = `PulsePlan_Executive_Brief_${m.todayWk}.pdf`; d.save(fn);
    if (typeof showToast === 'function') showToast(`Exported ${fn}`, 'success');
    return true;
  }

  if (typeof ppHooks !== 'undefined' && typeof ppHooks.on === 'function') {
    ppHooks.on('afterRenderHealth', () => { if (gUi().healthSubTab === 'command') ppRenderExecutiveCommand(); });
    ['afterPbsCommit', 'afterGanttCommit'].forEach(ev => ppHooks.on(ev, () => {
      if (gUi().activeTab === 'health' && gUi().healthSubTab === 'command') try { ppRenderExecutiveCommand(); } catch (_e) {}
    }));
  }
  if (typeof switchTab === 'function') {
    const oS = switchTab;
    switchTab = function (...a) { if (a[0] !== 'health') ppToggleExecCommandHud(false); return oS.apply(this, a); };
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !document.__ppExecCmdKeyWired) {
    document.__ppExecCmdKeyWired = true;
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return;
      const ov = document.getElementById('modalOverlay');
      if ((ov && !ov.classList?.contains('hidden')) || document.querySelector('dialog[open]')) return;
      // Clear selected bubble first before exiting HUD mode
      if (selProj || selDept) {
        if (gUi().activeTab === 'health' && gUi().healthSubTab === 'command') {
          ev.preventDefault();
          selProj = ''; selDept = '';
          ppRenderExecutiveCommand();
          return;
        }
      }
      if (document.documentElement?.classList?.contains('pp-exec-hud-mode')) {
        ev.preventDefault();
        ppToggleExecCommandHud(false);
      }
    });
  }

  Object.assign(G, {
    ppComputeExecutiveCommandModel,
    ppRenderExecutiveCommand,
    ppToggleExecCommandHud,
    ppToggleExecCommandBreakdown,
    ppExportExecutiveCommandPdf,
    ppCopyExecutiveCommandSummary,
    ppBuildExecutiveSummaryText,
    ppExecCommandSetWindow,
    ppExecCommandSetBaseline,
    ppExecCommandSetDept,
    ppExecCommandSetQuadrantAxis,
    ppExecCommandToggleQuadArrows,
    ppExecCommandToggleQuadMoving,
    ppExecCommandJumpTargets,
    ppExecCommandRunAction,
    __ppExecCommandTestApi: {
      ppComputeExecutiveCommandModel, ppRenderExecutiveCommand, ppToggleExecCommandHud,
      ppExportExecutiveCommandPdf, ppBuildExecutiveSummaryText, buildWindowWeeks,
      computeTaskWindowStats, computeCapacityWindowStats, verdictFromPulse, layoutQuad,
      findOverlapGroups, getTargets, loadUserEcPrefs, saveUserEcPrefs,
    },
  });
})();

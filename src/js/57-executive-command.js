/* 57. Executive Command Center — zero external deps */
(function ppExecutiveCommandModule() {
  const G = globalThis, VW = [4, 8, 12, 13];
  let bdOpen = false, selQId = '', lastM = null;
  const gFn = (k) => (typeof G[k] === 'function' ? G[k] : null);
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(String(v ?? '')) : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const clp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
  const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
  const M = Math.round, A = Math.abs, N = Number, D = Date.parse;
  const isLk = () => typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
  const canFin = () => !isLk() && (typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance());
  const gDb = () => (typeof getActiveDB === 'function' ? getActiveDB() : null);
  const gUi = () => (typeof ui !== 'undefined' && ui ? ui : {});
  const aWk = (w, d) => (typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(w, d) : w);
  const wS = (w) => { const s = String(w || ''); return s.split('-')[1] || s; };
  const tone = (s) => (s >= 78 ? 'good' : (s >= 58 ? 'watch' : 'bad'));
  const fSgn = (n, s = '') => { const v = r1(n); return A(v) < .05 ? `0${s}` : `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)}${s}`; };
  const acPair = () => { const a = typeof getWorkspaceAccentPalette === 'function' ? getWorkspaceAccentPalette().primary : '#0d9488'; return [a, a === '#0d9488' ? '#4f46e5' : '#0d9488']; };
  const f1 = (x) => x.toFixed(1);
  const sT = (x, y, t, a = '') => `<text x="${x}" y="${y}" ${a}>${t}</text>`;
  const sL = (x1, y1, x2, y2, a = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${a}/>`;
  const sR = (x, y, w, h, a = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`;

  function wIso(wk) {
    if (typeof parseISOWeekStart === 'function') { const d = parseISOWeekStart(wk); if (d && !isNaN(d.getTime())) return d.toISOString().slice(0, 10); }
    const m = /^(\d{4})-W(\d{2})$/.exec(String(wk || ''));
    if (!m) return '';
    const j4 = new Date(Date.UTC(+m[1], 0, 4)), mon = j4.getTime() - ((j4.getUTCDay() || 7) - 1) * 864e5;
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
    if (id && id !== '__AUTO__') { const e = list.find(s => s.id === id); if (e) return { snap: e, src: 'explicit', list }; }
    const m0 = curIso ? D(curIso + 'T00:00:00Z') : NaN;
    const pr = !isNaN(m0) ? list.find(s => { const m = D(String(s.createdAt || '')); return !isNaN(m) && m <= m0; }) : null;
    return { snap: pr || list[0], src: pr ? 'auto-prior' : 'auto-latest', list };
  }
  function computeTaskWindowStats(tasks, wks, tw, dS, pS) {
    const wkS = new Set(wks), wm = new Map(wks.map(w => [w, { d: 0, t: 0 }]));
    let doneCount = 0, openMissed = 0, createdCount = 0, completedCount = 0, openInWindow = 0, agingCount = 0, blockedCount = 0;
    const effFn = typeof ppGetEffectiveTaskState === 'function' ? ppGetEffectiveTaskState : null;
    const msFn = typeof ppIsTaskMissedInWeek === 'function' ? ppIsTaskMissedInWeek : null;
    tasks.forEach(raw => {
      if (!raw || raw.dropped || (dS && !dS.has(raw.deptId)) || (pS && !pS.has(raw.projectId))) return;
      const e = effFn ? effFn(raw, tw) : raw; if (!e) return;
      const orig = e.originWeek || e.currentWeek, cur = e.currentWeek || orig, dw = e.done ? (e.doneWeek || cur) : '';
      if (orig && wkS.has(orig)) createdCount++;
      if (e.done && dw && wkS.has(dw)) completedCount++;
      wks.forEach(wk => {
        const b = wm.get(wk);
        if (cur === wk) {
          b.t++;
          if (e.done) { b.d++; doneCount++; }
          else { openInWindow++; if ((N(e.rollCount) || 0) >= 2) agingCount++; if (e.blocked) blockedCount++; }
        } else if (msFn && msFn(e, wk, tw)) { b.t++; openMissed++; }
      });
    });
    const denom = doneCount + openInWindow + openMissed;
    return { doneCount, openInWindow, openMissed, denom, sayDoPct: denom ? M((doneCount / denom) * 100) : null, createdCount, completedCount, netFlow: createdCount - completedCount, agingCount, blockedCount, weekly: wks.map(wk => { const b = wm.get(wk); return { wk, sayDoPct: b.t ? M((b.d / b.t) * 100) : null }; }) };
  }
  function computeCapacityWindowStats(db, wks, depts, projs, incT, warnT, overT) {
    const acc = new Map(depts.map(d => [d.id, { d, a: 0, c: 0, ex: 0, pk: 0, pw: wks[0] || '' }]));
    const pm = new Map(), nf = (p) => typeof isNonFteProject === 'function' && isNonFteProject(p);
    const gcFn = typeof getDeptCapacityForPeriod === 'function' ? getDeptCapacityForPeriod : null;
    const gaFn = typeof getAllocationForPeriod === 'function' ? getAllocationForPeriod : null;
    let tA = 0, tC = 0, tCm = 0, tEx = 0, pkP = 0, pkW = wks[0] || '';
    const weekly = wks.map(wk => {
      let wA = 0, wC = 0;
      depts.forEach(d => {
        const cap = gcFn ? gcFn(d.id, wk, 'week', db).avgFte : (N(d.defaultCapacity) || 0);
        let dCm = 0, dTn = 0;
        projs.forEach(p => {
          if (nf(p) || (!incT && p.tentative)) return;
          const f = gaFn ? gaFn(d.id, p.id, wk, 'week', db.allocations).avgFte : (N(db.allocations?.[`${d.id}::${p.id}::${wk}`]) || 0);
          if (f <= 1e-4) return;
          if (p.tentative) dTn += f; else dCm += f;
          pm.set(p.id, (pm.get(p.id) || 0) + f);
        });
        const dt = dCm + dTn, pct = cap > 0 ? M((dt / cap) * 100) : (dt > 0 ? 999 : 0), thr = cap * (overT / 100), ex = dt > thr + 1e-4 ? dt - thr : 0, a = acc.get(d.id);
        a.a += dt; a.c += cap; a.ex += ex; if (pct > a.pk) { a.pk = pct; a.pw = wk; }
        wA += dt; wC += cap; tCm += dCm; tEx += ex;
      });
      const wp = wC > 0 ? M((wA / wC) * 100) : (wA > 0 ? 999 : 0);
      if (wp > pkP) { pkP = wp; pkW = wk; }
      tA += wA; tC += wC;
      return { wk, pct: wp };
    });
    const cs = tA > 0 ? M((tCm / tA) * 100) : 100;
    const deptList = [...acc.values()].map(x => ({ deptId: x.d.id, code: x.d.code || x.d.id, name: x.d.name || x.d.id, color: x.d.color || '#6366f1', capFteWks: r1(x.c), headroomFteWks: r1(x.c - x.a), avgPct: x.c > 0 ? M((x.a / x.c) * 100) : (x.a > 0 ? 999 : 0), peakPct: x.pk, peakWeek: x.pw, excessFteWks: r1(x.ex), excessSharePct: tEx > 1e-3 ? M((x.ex / tEx) * 100) : 0 }));
    const tb = deptList.slice().sort((a, b) => (b.excessFteWks - a.excessFteWks) || (b.peakPct - a.peakPct))[0] || null;
    const sd = deptList.slice().sort((a, b) => (b.headroomFteWks - a.headroomFteWks) || (a.avgPct - b.avgPct))[0] || null;
    let tbP = null;
    if (tb && tb.excessFteWks > .05) {
      let bv = 0;
      projs.forEach(p => { if (nf(p)) return; let s = 0; wks.forEach(w => { s += N(db.allocations?.[`${tb.deptId}::${p.id}::${w}`]) || 0; }); if (s > bv) { bv = s; tbP = { code: p.code || p.id }; } });
    }
    return { totalCap: r1(tC), utilPct: tC > 0 ? M((tA / tC) * 100) : 0, peakPct: pkP, peakWeek: pkW, excessFteWks: r1(tEx), committedSharePct: cs, pipelineSharePct: tA > 0 ? 100 - cs : 0, topBottleneck: tb && (tb.excessFteWks > 0 || tb.peakPct > warnT) ? tb : null, topBottleneckProj: tbP, spareDept: sd && sd.headroomFteWks > .1 ? sd : null, deptList, projAllocMap: pm, weekly };
  }
  function slope(vals) {
    const p = []; vals.forEach((v, i) => { if (v !== null && Number.isFinite(v)) p.push([i, v]); });
    if (p.length < 2) return 0;
    const n = p.length, sx = p.reduce((a, x) => a + x[0], 0), sy = p.reduce((a, x) => a + x[1], 0), den = n * p.reduce((a, x) => a + x[0] * x[0], 0) - sx * sx;
    return den ? (n * p.reduce((a, x) => a + x[0] * x[1], 0) - sx * sy) / den : 0;
  }
  const exSc = (s) => (!s || !s.denom) ? 85 : M(clp((s.sayDoPct ?? 85) - (s.openInWindow > 0 ? clp(s.agingCount / s.openInWindow * 22, 0, 18) + clp(s.blockedCount / s.openInWindow * 18, 0, 14) : 0) - (s.netFlow > 0 ? clp(s.netFlow * 2.5, 0, 12) : 0) + (s.netFlow < 0 ? 4 : 0), 0, 100));
  const caSc = (c, oT, wT) => (!c || c.totalCap <= 0) ? 85 : M(clp(96 - clp(c.excessFteWks * 11, 0, 48) - (c.peakPct > oT ? clp((c.peakPct - oT) * .65, 0, 22) : 0) - (c.utilPct < 45 ? clp((45 - c.utilPct) * .35, 0, 12) : 0) + (c.utilPct >= 65 && c.utilPct <= wT && c.excessFteWks <= .05 ? 4 : 0), 0, 100));
  const dlSc = (d) => M(clp(100 - clp(d.slippedMilestones * 6 + Math.max(0, d.totalDriftDays) * .45, 0, 32) - clp(d.ganttOverdueTasks * 5 + Math.max(0, d.ganttMaxSlipDays) * .55, 0, 28) - clp(d.pbsRiskCount * 9 + d.pbsOrderOverdueCount * 5, 0, 26) - clp(d.uncoveredGanttSlots * 2.5, 0, 16), 0, 100));
  const fiSc = (f) => !f ? null : (f.totalBudgetCost <= 0 && f.eacTotalCost <= 0 ? 85 : M(clp(96 - (f.eacVariancePct > 0 ? clp(f.eacVariancePct * 2.6, 0, 50) : 0) - clp(f.overBudgetCount * 8, 0, 24) - (f.burnDeltaPct !== null && f.burnDeltaPct > 15 ? clp((f.burnDeltaPct - 15) * .4, 0, 14) : 0), 0, 100)));
  const verdictFromPulse = (s, d) => s >= 80 ? { label: d >= 3 ? 'Improving' : 'Healthy', tone: 'good' } : s >= 62 ? { label: d >= 4 ? 'Recovering' : (d <= -4 ? 'Degrading' : 'Watch'), tone: d >= 4 ? 'good' : 'watch' } : { label: d >= 5 ? 'Recovering' : 'Action Needed', tone: 'bad' };

  function ppComputeExecutiveCommandModel(dbO = null, o = {}) {
    const db = dbO || gDb(); if (!db || isLk()) return null;
    const u = gUi(), tw = o.todayWeek || (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '2026-W53');
    const { windowWeeks: ww, prevWeeks: pW, curWeeks: cW, projWeeks: nW } = buildWindowWeeks(tw, o.windowWeeks ?? u.execCommandWindow ?? 8);
    const shFn = gFn('ppEnsurePeriodShardsForPeriods');
    if (!o.skipShardLoad && shFn && !u.demoMode && !u.whatIfMode && db === (typeof liveDB !== 'undefined' ? liveDB : null)) try { shFn([...pW, ...cW], 'week'); } catch (_e) {}
    const aF = o.forceFinance !== undefined ? !!o.forceFinance : canFin(), incT = o.includeTentative !== undefined ? !!o.includeTentative : u.includeTentative !== false;
    const fD = o.filterDept !== undefined ? o.filterDept : (u.filterDept || 'all'), wT = N(db.settings?.warnThreshold) || 85, oT = N(db.settings?.overThreshold) || 100, dpw = N(db.settings?.daysPerWeek) || 5;
    const depts = (db.departments || []).filter(d => d && (fD === 'all' || d.id === fD)), dS = fD !== 'all' ? new Set(depts.map(d => d.id)) : null;
    const aP = (db.projects || []).filter(p => p && !p.archived && (incT || !p.tentative)), pS = new Set(aP.map(p => p.id));
    const nf = (p) => typeof isNonFteProject === 'function' && isNonFteProject(p), fP = aP.filter(p => !nf(p));
    const cIso = wIso(cW[0]), pIso = wIso(pW[0]), bI = resBase(db, o.baselineId ?? u.execCommandBaselineId ?? '', cIso), bS = bI.snap;
    const rBD = new Map((db.departments || []).map(d => [d.id, N(d.dayRate) || 0])), labBP = new Map(), extBP = new Map();
    Object.entries(db.allocations || {}).forEach(([k, f]) => { const [dI, pI] = k.split('::'); if (!dS || dS.has(dI)) labBP.set(pI, (labBP.get(pI) || 0) + (N(f) || 0) * dpw * (rBD.get(dI) || 0)); });
    (db.externalCosts || []).forEach(c => { if (c?.projectId) extBP.set(c.projectId, (extBP.get(c.projectId) || 0) + (N(c.amount) || 0)); });

    const rT = Array.isArray(db.allocationTasks) ? db.allocationTasks : [], eC = computeTaskWindowStats(rT, cW, tw, dS, pS), eP = computeTaskWindowStats(rT, pW, tw, dS, pS);
    const oL = rT.filter(t => t && !t.done && !t.dropped && (!dS || dS.has(t.deptId)) && pS.has(t.projectId)), effFn = typeof ppGetEffectiveTaskState === 'function' ? ppGetEffectiveTaskState : null;
    const oA = oL.filter(t => (N((effFn ? effFn(t, tw) : t)?.rollCount) || 0) >= 2).length, oB = oL.filter(t => !!t.blocked).length;
    const sdD = (eC.sayDoPct !== null && eP.sayDoPct !== null) ? eC.sayDoPct - eP.sayDoPct : null, aDW = eC.completedCount / ww, aNW = r1(eC.netFlow / ww);
    const eProj = (!oL.length && eC.denom > 0) ? 'All weekly tasks cleared; 0 backlog debt.' : aNW > .05 ? `Backlog +${aNW}/wk — proj. +${M(aNW * ww)} WIP in ${ww}w.` : (oL.length && aDW > .1) ? (aNW < -.05 ? `Draining ${aNW}/wk — clears ${oL.length} open in ~${Math.max(1, M(oL.length / Math.max(.25, A(aNW))))}w.` : `Balanced (${r1(aDW)} done/wk); ${oL.length} open.`) : oL.length ? `${oL.length} open task(s), low velocity.` : 'No weekly task activity.';
    const es = exSc({ ...eC, openInWindow: oL.length, agingCount: oA, blockedCount: oB }), ep = exSc(eP);
    const execution = { curSayDo: eC.sayDoPct, prevSayDo: eP.sayDoPct, sayDoDelta: sdD, doneCur: eC.doneCount, denomCur: eC.denom, netFlowCur: eC.netFlow, agingCount: oA, agingPct: oL.length ? M((oA / oL.length) * 100) : 0, blockedCount: oB, projectionText: eProj, score: es, prevScore: ep, tone: tone(es) };

    const cC = computeCapacityWindowStats(db, cW, depts, fP, incT, wT, oT), cP = computeCapacityWindowStats(db, pW, depts, fP, incT, wT, oT), cN = computeCapacityWindowStats(db, nW, depts, fP, incT, wT, oT);
    const cs = caSc(cC, oT, wT), cp = caSc(cP, oT, wT), pwd = cN.topBottleneck, psd = cN.spareDept;
    const cProj = (pwd && pwd.excessFteWks > .05) ? `Cliff: ${pwd.code} ${pwd.peakPct}% in ${wS(pwd.peakWeek)} (${fSgn(pwd.excessFteWks)} over)${psd && psd.deptId !== pwd.deptId ? ` · ${psd.code} +${psd.headroomFteWks} free` : ''}.` : (cN.totalCap > 0 && cN.utilPct < 55) ? `Next ${ww}w avg ${cN.utilPct}% — spare capacity.` : cN.totalCap > 0 ? `Next ${ww}w steady: peak ${cN.peakPct}% (${wS(cN.peakWeek)}).` : `Next ${ww}w peak ${cN.peakPct}% (${wS(cN.peakWeek)}).`;
    const capacity = { curUtilPct: cC.utilPct, curExcessFteWks: cC.excessFteWks, prevExcessFteWks: cP.excessFteWks, excessDelta: r1(cC.excessFteWks - cP.excessFteWks), committedSharePct: cC.committedSharePct, pipelineSharePct: cC.pipelineSharePct, peakPctCur: cC.peakPct, peakWeekCur: cC.peakWeek, topBottleneck: cC.topBottleneck, projPeakPct: cN.peakPct, projExcessFteWks: cN.excessFteWks, projectionText: cProj, score: cs, prevScore: cp, tone: tone(cs) };

    const aMs = (db.milestones || []).filter(m => m && pS.has(m.projectId) && (!dS || !m.deptId || dS.has(m.deptId)) && !/^(completed|done)$/i.test(String(m.status || '').trim()));
    const nEnd = wIso(aWk(nW[nW.length - 1], 1)), tIso = wIso(tw), drFn = typeof getMilestoneDriftDays === 'function' ? getMilestoneDriftDays : () => 0;
    let tDr = 0, slMs = 0, upMs = 0;
    aMs.forEach(m => { const d = drFn(m); if (d > 0) { slMs++; tDr += d; } if (m.date && tIso && m.date >= tIso && m.date <= nEnd && (d > 0 || m.status === 'At Risk')) upMs++; });
    const dBase = (bS?.data && Array.isArray(bS.data.milestones)) ? M(tDr - bS.data.milestones.reduce((a, bm) => (!bm || !pS.has(bm.projectId) || /^(completed|done)$/i.test(String(bm.status || '').trim())) ? a : a + Math.max(0, drFn(bm)), 0)) : null;
    const gRows = (!o.skipExternalModules && gFn('ppCollectGanttHealthRows')) ? gFn('ppCollectGanttHealthRows')(db) : [];
    const gOv = gRows.reduce((a, r) => a + (N(r.overdueCount) || 0), 0), gSl = M(gRows.reduce((m, r) => Math.max(m, N(r.baselineSlipDays) || 0), 0)), wG = gRows.find(r => r.overdueCount > 0 || (N(r.baselineSlipDays) || 0) > 0) || null;
    const pbRows = (!o.skipExternalModules && gFn('ppCollectPbsLeadTimeRows')) ? gFn('ppCollectPbsLeadTimeRows')(db) : [];
    const pbR = pbRows.filter(r => r && !r.delivered && r.status === 'risk'), pbO = pbRows.filter(r => r?.orderByOverdue).length, wPb = r1(pbR.reduce((m, r) => Math.max(m, N(r.deltaWeeks) || 0), 0));
    let uG = 0, tGp = null;
    if (!o.skipExternalModules && gFn('ppAnalyzeGanttRoadmapGaps')) try {
      const sc = ((gFn('ppAnalyzeGanttRoadmapGaps')('', db) || {}).uncovered || []).filter(s => (!dS || dS.has(s.deptId)) && pS.has(s.projectId));
      uG = sc.length;
      if (uG) { const cm = new Map(); sc.forEach(s => cm.set(s.projectId, (cm.get(s.projectId) || 0) + 1)); const tp = [...cm.entries()].sort((a, b) => b[1] - a[1])[0], pr = aP.find(p => p.id === tp[0]); if (pr) tGp = { id: pr.id, code: pr.code || pr.id, count: tp[1] }; }
    } catch (_e) {}
    const dO = { slippedMilestones: slMs, totalDriftDays: M(tDr), driftDeltaVsBaseline: dBase, ganttOverdueTasks: gOv, ganttMaxSlipDays: gSl, pbsRiskCount: pbR.length, pbsOrderOverdueCount: pbO, uncoveredGanttSlots: uG };
    const ds = dlSc(dO), dp = dBase !== null ? M(clp(ds + clp(dBase * .6, -20, 20), 0, 100)) : ds;
    const dProj = pbR.length ? `Next ${ww}w: ${upMs} ms at risk, ${pbR.length} PBS breach(es) (max +${wPb}w).` : gSl > 0 ? `Next ${ww}w: ${upMs} ms at risk, max Gantt slip +${gSl}d.` : (!upMs && !uG) ? `Next ${ww}w: milestones & supply on track.` : `Next ${ww}w: ${upMs} milestone(s) at risk.`;
    const delivery = { ...dO, projectionText: dProj, score: ds, prevScore: dp, tone: tone(ds) };

    let financial = null, topOv = null;
    if (aF) {
      const bnFn = gFn('ppComputeBurnBudgetAnalysis'), pmFn = gFn('ppComputePbsMaterialCost');
      let tB = 0, eac = 0, cBu = 0, pBu = 0, nBu = 0, piE = 0, ovC = 0, tOv = 0;
      if (bnFn) { const bC = bnFn(db, cW, 'week', 'all', fD, incT), bP = bnFn(db, pW, 'week', 'all', fD, incT), bN = bnFn(db, nW, 'week', 'all', fD, incT); tB = N(bC.totalBudgetCost) || 0; eac = N(bC.effectiveTotalCost) || 0; cBu = N(bC.windowCost) || 0; pBu = N(bP.windowCost) || 0; nBu = N(bN.windowCost) || 0; }
      (db.projects || []).forEach(p => {
        if (!p || p.archived || nf(p)) return;
        const pE = (labBP.get(p.id) || 0) + (extBP.get(p.id) || 0) + (pmFn ? (pmFn([p.id]).total || 0) : 0);
        if (p.tentative) { piE += pE; if (!incT) return; }
        const pb = N(p.budgetCost) || 0;
        if (pb > 0 && pE > pb) { const ov = pE - pb; ovC++; tOv += ov; if (!topOv || ov > topOv.ov) topOv = { id: p.id, code: p.code || p.id, name: p.name || p.id, ov: M(ov), pct: M((ov / pb) * 100) }; }
      });
      let eD = null;
      if (bS?.data?.allocations) {
        const bR = new Map(((bS.data.departments || db.departments) || []).map(d => [d.id, N(d.dayRate) || 0]));
        const bL = Object.entries(bS.data.allocations).reduce((a, [k, f]) => { const [dI, pI] = k.split('::'); return (!pS.has(pI) || (dS && !dS.has(dI))) ? a : a + (N(f) || 0) * dpw * (bR.get(dI) || 0); }, 0);
        eD = M([...labBP.entries()].reduce((a, [pI, v]) => pS.has(pI) ? a + v : a, 0) - bL);
      }
      const cWB = cBu / ww, pWB = pBu / ww, nWB = nBu / ww, bDP = pWB > 1 ? M(((cWB - pWB) / pWB) * 100) : null, eVC = eac - tB, eVP = tB > 0 ? M((eVC / tB) * 100) : 0;
      const ft = { totalBudgetCost: M(tB), eacTotalCost: M(eac), eacVarianceCost: M(eVC), eacVariancePct: eVP, curWeeklyBurn: M(cWB), burnDeltaPct: bDP, pipelineExposureCost: M(piE), overBudgetCount: ovC, totalOverrunCost: M(tOv) };
      const fs = fiSc(ft), fp = (eD !== null && tB > 0) ? M(clp(fs + clp((eD / tB) * 150, -15, 15), 0, 100)) : fs;
      const fProj = ovC ? `${ovC} project(s) over budget (+${fmtC(tOv, db)}).` : tB > 0 ? `Within budget (${fmtC(Math.max(0, tB - eac), db)} free).` : nWB > 0 ? `Proj. burn ${fmtC(nWB, db)}/wk next ${ww}w.` : 'No budgets set.';
      financial = { ...ft, projectionText: fProj, score: fs, prevScore: fp, tone: tone(fs) };
    }

    const bRows = aF ? [['execution', 'Execution Momentum', 30, execution], ['capacity', 'Capacity Stability', 25, capacity], ['delivery', 'Delivery & Supply', 25, delivery], ['financial', 'Financial Trajectory', 20, financial]] : [['execution', 'Execution Momentum', 36, execution], ['capacity', 'Capacity Stability', 32, capacity], ['delivery', 'Delivery & Supply', 32, delivery]];
    const scoreBreakdown = bRows.map(([key, label, weight, x]) => ({ key, label, weight, score: x.score, prevScore: x.prevScore }));
    const pulseScore = M(scoreBreakdown.reduce((a, b) => a + b.score * b.weight / 100, 0)), prevPulseScore = M(scoreBreakdown.reduce((a, b) => a + b.prevScore * b.weight / 100, 0)), pulseDelta = pulseScore - prevPulseScore;
    const nowMs = Date.now(), cEMs = D(wIso(aWk(cW[cW.length - 1], 1)) + 'T00:00:00Z'), cSMs = D(cIso + 'T00:00:00Z'), pSMs = D(pIso + 'T00:00:00Z');
    let chC = 0, chP = 0; (db.changeLog || []).forEach(e => { const m = e?.timestamp ? D(e.timestamp) : NaN; if (!isNaN(m)) { if (m >= cSMs && m <= cEMs) chC++; else if (m >= pSMs && m < cSMs) chP++; } });
    const snAge = bI.list.length ? Math.max(0, Math.floor((nowMs - D(bI.list[0].createdAt || '')) / 864e5)) : null;
    const governance = { freshCheckIns: depts.filter(d => { const t = d?.lastCheckInAt ? D(d.lastCheckInAt) : NaN; return !isNaN(t) && (nowMs - t) <= 864e6; }).length, totalDepts: depts.length, lastSnapAgeDays: Number.isFinite(snAge) ? snAge : null, changeVelocityCur: chC, changeVelocityPrev: chP, baselineName: bS?.name || '', snapshots: bI.list.map(s => ({ id: s.id, name: s.name || 'Baseline' })) };

    const sdArr = eC.weekly.map(w => w.sayDoPct), sl = slope(sdArr), vSd = sdArr.filter(v => v !== null), lSd = vSd.length ? vSd[vSd.length - 1] : null;
    const trajectory = [
      ...pW.map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'prev', loadPct: cP.weekly[i]?.pct ?? 0, sayDoPct: eP.weekly[i]?.sayDoPct ?? null, sayDoProjected: null })),
      ...cW.map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'cur', loadPct: cC.weekly[i]?.pct ?? 0, sayDoPct: eC.weekly[i]?.sayDoPct ?? null, sayDoProjected: null })),
      ...nW.slice(0, Math.min(ww, 8)).map((wk, i) => ({ wk, shortLbl: wS(wk), band: 'proj', loadPct: cN.weekly[i]?.pct ?? 0, sayDoPct: null, sayDoProjected: lSd !== null ? M(clp(lSd + sl * (i + 1), 0, 100)) : null })),
    ];

    const pbRP = new Map(); pbR.forEach(r => pbRP.set(r.proj.id, (pbRP.get(r.proj.id) || 0) + 1));
    const gBP = new Map(gRows.map(r => [r.proj.id, r])), pdBP = typeof getProjectTotalPlannedDays === 'function' ? getProjectTotalPlannedDays : null;
    const qP = fP.map(p => {
      const e1 = cC.projAllocMap.get(p.id) || 0, e0 = cP.projAllocMap.get(p.id) || 0, mD = aMs.filter(m => m.projectId === p.id).reduce((mx, m) => Math.max(mx, drFn(m)), 0);
      const tC = computeTaskWindowStats(rT, cW, tw, dS, new Set([p.id])), tP = computeTaskWindowStats(rT, pW, tw, dS, new Set([p.id])), gR = gBP.get(p.id), pR = pbRP.get(p.id) || 0;
      let x = clp(e1 * 8, 8, 65);
      if (aF && N(p.budgetCost) > 0) x = clp((((labBP.get(p.id) || 0) + (extBP.get(p.id) || 0)) / N(p.budgetCost) * 100 - 40) * 1.15, 5, 96);
      else if (N(p.budgetDays) > 0 && pdBP) x = clp(((pdBP(p.id, db) / N(p.budgetDays)) * 100 - 40) * 1.15, 5, 96);
      const pX = clp(x * (e1 > .05 ? clp(e0 / e1, .55, 1.35) : .85), 5, 96);
      const y = M(clp((tC.sayDoPct !== null ? (100 - tC.sayDoPct) * .45 : 10) + Math.max(0, mD) * 2.1 + (gR ? gR.overdueCount * 15 : 0) + pR * 20 + (p.status === 'At Risk' ? 18 : 0), 4, 96));
      const pY = M(clp((tP.sayDoPct !== null ? (100 - tP.sayDoPct) * .45 : 10) + Math.max(0, mD) * 1.4 + (p.status === 'At Risk' ? 12 : 0), 4, 96));
      return { id: p.id, code: p.code || p.id, name: p.name || p.id, color: p.color || '#6366f1', x: M(x), y, prevX: M(pX), prevY: pY, size: clp(Math.sqrt(Math.max(1, e1)) * 5, 7, 19), quadrant: x >= 50 && y >= 50 ? 'Intervene' : y >= 50 ? 'Schedule Risk' : x >= 50 ? 'High Stress' : 'Healthy', summary: `${r1(e1)} FTE-wk · ${mD > 0 ? `+${mD}d drift` : 'On schedule'}${pR ? ` · ${pR} PBS risk` : ''}`, drillType: gR ? 'gantt' : 'project', drillId: p.id };
    });
    const pDM = new Map(cP.deptList.map(d => [d.deptId, d]));
    const qD = cC.deptList.map(d => {
      const pd = pDM.get(d.deptId), dC = computeTaskWindowStats(rT, cW, tw, new Set([d.deptId]), pS), dP = computeTaskWindowStats(rT, pW, tw, new Set([d.deptId]), pS);
      const x = M(clp((d.peakPct - 40) * 1.05, 5, 96)), pX = M(clp(((pd ? pd.peakPct : d.peakPct) - 40) * 1.05, 5, 96));
      const y = M(clp((dC.sayDoPct !== null ? (100 - dC.sayDoPct) * .7 : 12) + dC.blockedCount * 14 + dC.agingCount * 10, 4, 96)), pY = M(clp((dP.sayDoPct !== null ? (100 - dP.sayDoPct) * .7 : 12) + dP.blockedCount * 10 + dP.agingCount * 8, 4, 96));
      return { id: d.deptId, code: d.code, name: d.name, color: d.color || '#0d9488', x, y, prevX: pX, prevY: pY, size: clp(Math.sqrt(Math.max(1, d.capFteWks)) * 4.2, 7, 19), quadrant: x >= 50 && y >= 50 ? 'Intervene' : y >= 50 ? 'Execution Risk' : x >= 50 ? 'Overloaded' : 'Healthy', summary: `Peak ${d.peakPct}% (${wS(d.peakWeek)}) · ${dC.sayDoPct !== null ? `${dC.sayDoPct}% Say-Do` : 'No tasks'}`, drillType: 'dept', drillId: d.deptId, drillWeek: d.peakWeek };
    });

    const acts = [], add = (id, rankScore, severity, domain, title, detail, impactMetric, actionLabel, actionType, actionArgs = {}) => acts.push({ id, rankScore, severity, domain, title, detail, impactMetric, actionLabel, actionType, actionArgs });
    if (cC.topBottleneck?.excessFteWks > .05) { const tb = cC.topBottleneck; add(`cap:${tb.deptId}`, 80 + tb.excessFteWks * 10 + (tb.peakPct > 120 ? 15 : 0), tb.peakPct >= 115 || tb.excessFteWks >= 1.5 ? 'critical' : 'high', 'Capacity', `[${tb.code}] ${tb.peakPct}% in ${wS(tb.peakWeek)}${cC.topBottleneckProj ? ` (${cC.topBottleneckProj.code})` : ''}`, `${tb.excessFteWks} FTE-wk >${oT}% (${tb.excessSharePct}%)${psd && psd.deptId !== tb.deptId ? ` · ${psd.code} +${psd.headroomFteWks} free` : ''}`, `+${tb.excessFteWks} FTE-wk`, 'Resolve', 'bottleneck', { deptId: tb.deptId, weekKey: tb.peakWeek }); }
    if (pbR.length) { const r0 = pbR[0]; add(`pbs:${r0.proj.id}`, 78 + pbR.length * 8 + wPb * 3, wPb >= 2 || pbR.length >= 2 ? 'critical' : 'high', 'Supply', `${pbR.length} PBS breach(es) led by [${r0.proj.code || r0.proj.id}]`, `ETA +${wPb}w past milestone (${pbO} overdue)`, `+${wPb}w slip`, 'PBS Risks', 'delivery'); }
    if (oB > 0 || oA >= 2 || (sdD !== null && sdD <= -10)) add('exec:triage', 68 + oB * 9 + oA * 6 + (sdD < 0 ? A(sdD) * .6 : 0), oB >= 2 || (eC.sayDoPct !== null && eC.sayDoPct < 60) ? 'critical' : 'high', 'Execution', `${oB} blocked & ${oA} aging (≥2×) task(s)`, `Say-Do ${eC.sayDoPct ?? '—'}%${sdD !== null ? ` (${fSgn(sdD, ' pts')})` : ''} · Net ${fSgn(eC.netFlow)}`, `${oB + oA} urgent`, 'Triage', 'triage', { deptId: fD });
    if (gOv > 0 || gSl >= 5) add('gantt:slip', 66 + gOv * 6 + gSl * .8, gSl >= 10 || gOv >= 3 ? 'critical' : 'high', 'Schedule', gOv > 0 ? `${gOv} overdue Gantt task(s), max slip +${gSl}d` : `Gantt baseline slip +${gSl}d`, wG ? `Worst: [${wG.proj.code || wG.proj.id}] ${wG.proj.name}` : 'Review critical path', `+${gSl}d max`, 'Gantt', 'gantt', { projId: wG?.proj?.id || '' });
    if (uG > 0) add('align:gaps', 55 + uG * 3, uG >= 6 ? 'high' : 'watch', 'Alignment', `${uG} Gantt slot(s) at 0 FTE on Roadmap`, tGp ? `Top: [${tGp.code}] (${tGp.count} slots)` : 'Unstaffed schedule work', `${uG} gaps`, 'Seed', 'gaps', { projId: tGp?.id || '' });
    if (aF && financial?.overBudgetCount > 0) { const t = topOv; add(`fin:${t?.id || 'all'}`, 72 + financial.overBudgetCount * 7 + (t ? Math.min(20, t.pct * .5) : 0), t?.pct >= 15 ? 'critical' : 'high', 'Budget', `${financial.overBudgetCount} project(s) over budget (+${fmtC(financial.totalOverrunCost, db)})`, t ? `Top: [${t.code}] ${t.name} (+${fmtC(t.ov, db)}, +${t.pct}%)` : 'Review burn', `+${fmtC(financial.totalOverrunCost, db)}`, 'Burn', 'budget'); }
    if (!governance.snapshots.length || (governance.lastSnapAgeDays !== null && governance.lastSnapAgeDays > 30)) add('gov:baseline', 30, 'watch', 'Governance', !governance.snapshots.length ? 'No baseline snapshot frozen' : `Baseline is ${governance.lastSnapAgeDays}d old`, 'Freeze a baseline to track deltas.', 'Baseline', 'Freeze', 'snapshot');

    return { todayWk: tw, windowWeeks: ww, prevWeeks: pW, curWeeks: cW, projWeeks: nW, canFinance: aF, pulseScore, prevPulseScore, pulseDelta, verdict: verdictFromPulse(pulseScore, pulseDelta), scoreBreakdown, pillars: { execution, capacity, delivery, financial }, governance, trajectory, quadrant: { projects: qP, departments: qD }, actions: acts.sort((a, b) => b.rankScore - a.rankScore).slice(0, 5) };
  }

  const dPill = (d, sfx = '', inv = false, pre = '') => {
    if (d === null || d === undefined || !Number.isFinite(d)) return '<span class="pp-ec-delta pp-ec-delta-flat">No prior</span>';
    const v = r1(d), pr = pre ? ' ' + esc(pre) : '';
    if (A(v) < .05) return `<span class="pp-ec-delta pp-ec-delta-flat">&rarr; 0${esc(sfx)}${pr}</span>`;
    return `<span class="pp-ec-delta ${(inv ? v < 0 : v > 0) ? 'pp-ec-delta-good' : 'pp-ec-delta-bad'}">${v > 0 ? '&#9650;' : '&#9660;'} ${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : f1(v)}${esc(sfx)}${pr}</span>`;
  };
  const ringSvg = (s, t) => { const c = 2 * Math.PI * 17, col = t === 'good' ? '#10b981' : t === 'watch' ? '#f59e0b' : '#f43f5e'; return `<svg class="pp-ec-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="17" fill="none" stroke="#cbd5e1" stroke-opacity=".45" stroke-width="4.5"/><circle cx="22" cy="22" r="17" fill="none" stroke="${col}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${f1(c)}" stroke-dashoffset="${f1(c * (1 - clp(s, 0, 100) / 100))}" transform="rotate(-90 22 22)"/>${sT(22, 26, s, 'text-anchor="middle" font-size="13" font-weight="800" fill="currentColor"')}</svg>`; };
  const mkPillar = (k, t, tn, vH, sub, dH, st, fc) => `<div class="pp-ec-pillar pp-ec-pillar-${tn}" data-pp-ec-pillar="${k}"><div class="flex items-start justify-between gap-2 min-w-0"><div class="min-w-0"><div class="pp-ec-lbl">${t}</div><div class="pp-ec-val">${vH}</div><div class="pp-ec-sub">${sub}</div></div>${dH}</div><div class="pp-ec-pillar-stats">${st.map(([l, v, c]) => `<div><div class="pp-ec-pillar-stat-lbl">${l}</div><div class="pp-ec-pillar-stat-val ${c || ''}">${v}</div></div>`).join('')}</div><div class="pp-ec-forecast"><span class="pp-ec-lbl mr-1">Proj:</span>${esc(fc)}</div></div>`;

  function buildTrajSvg(m) {
    const pts = m.trajectory || []; if (pts.length < 2) return '<div class="text-xs text-slate-500 py-6 text-center">Insufficient data.</div>';
    const W = 720, H = 166, pL = 36, pR = 12, pT = 16, pW = W - pL - pR, pH = H - pT - 22, dk = !!gUi().darkMode, tC = dk ? '#cbd5e1' : '#475569', gC = dk ? '#334155' : '#e2e8f0', [aL, aS] = acPair();
    const maxL = Math.max(120, Math.ceil(Math.max(...pts.map(p => p.loadPct || 0), 100) / 20) * 20), xO = (i) => pL + i / (pts.length - 1) * pW, yO = (v) => pT + pH - clp(v, 0, maxL) / maxL * pH;
    const fC = pts.findIndex(p => p.band === 'cur'), fP = pts.findIndex(p => p.band === 'proj'), px = fC > 0 ? (xO(fC - 1) + xO(fC)) / 2 : pL, nx = fP > 0 ? (xO(fP - 1) + xO(fP)) / 2 : W - pR;
    const mkP = (fn, vf) => { let d = '', u = 1; pts.forEach((p, i) => { const v = vf(p, i); if (!fn(p, i) || v === null || !Number.isFinite(v)) { u = 1; return; } d += `${u ? 'M' : 'L'}${f1(xO(i))},${f1(yO(v))} `; u = 0; }); return d.trim(); };
    const lp = fP - 1, lSi = pts.reduce((a, p, i) => p.band !== 'proj' && p.sayDoPct !== null ? i : a, -1), st = pts.length > 18 ? 3 : pts.length > 12 ? 2 : 1;
    const pth = (d, c, w, da = '') => d ? `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${da ? ` stroke-dasharray="${da}"` : ''}/>` : '';
    const grid = [0, 50, 100, maxL].filter((v, i, a) => a.indexOf(v) === i).map(v => sL(pL, f1(yO(v)), W - pR, f1(yO(v)), `stroke="${v === 100 ? '#f43f5e' : gC}" stroke-width="${v === 100 ? 1.2 : .8}"${v === 100 ? ' stroke-dasharray="4 3"' : ''}`) + sT(pL - 4, f1(yO(v) + 3), v + '%', `text-anchor="end" font-size="8.5" font-weight="${v === 100 ? 800 : 600}" fill="${v === 100 ? '#e11d48' : tC}"`)).join('');
    const xL = pts.map((p, i) => (i % st && i !== pts.length - 1 && i !== lp) ? '' : sT(f1(xO(i)), H - 6, esc(p.shortLbl), `text-anchor="middle" font-size="8.5" font-weight="${p.band === 'cur' ? 700 : 500}" fill="${tC}"`)).join('');
    const cr = (x, y, r, f, sk, sw, tt) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${f}" stroke="${sk}" stroke-width="${sw}"><title>${tt}</title></circle>`;
    const dots = pts.map((p, i) => cr(xO(i), yO(p.loadPct ?? 0), 2.6, aL, '#fff', .8, `${esc(p.wk)}: Load ${p.loadPct}%`) + (p.band !== 'proj' && p.sayDoPct !== null ? cr(xO(i), yO(p.sayDoPct), 2.6, aS, '#fff', .8, `${esc(p.wk)}: Say-Do ${p.sayDoPct}%`) : '') + (p.band === 'proj' && p.sayDoProjected !== null ? cr(xO(i), yO(p.sayDoProjected), 2.4, '#fff', aS, 1.3, `${esc(p.wk)}: Say-Do proj ${p.sayDoProjected}%`) : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trajectory">${sR(pL, pT, f1(Math.max(0, px - pL)), pH, `fill="${dk ? '#1e293b' : '#f1f5f9'}" opacity=".55"`)}${sR(f1(nx), pT, f1(Math.max(0, W - pR - nx)), pH, `fill="${aL}" opacity="${dk ? '.09' : '.05'}"`)}${grid}${sL(f1(px), pT, f1(px), pT + pH, `stroke="${gC}" stroke-dasharray="2 3"`)}${sL(f1(nx), pT, f1(nx), pT + pH, `stroke="${aL}" stroke-width="1.4" stroke-dasharray="3 2"`)}${sT(pL + 5, pT - 5, `PREV ${m.windowWeeks}W`, `font-size="8" font-weight="700" fill="${tC}"`)}${sT(px + 5, pT - 5, `CURRENT ${m.windowWeeks}W`, `font-size="8" font-weight="700" fill="${tC}"`)}${sT(Math.min(W - pR - 4, nx + 5), pT - 5, 'FORECAST', `font-size="8" font-weight="800" fill="${aL}"`)}${pth(mkP(p => p.band !== 'proj', p => p.loadPct), aL, 2.2)}${pth(mkP((_, i) => lp >= 0 && i >= lp, p => p.loadPct), aL, 2, '5 3')}${pth(mkP(p => p.band !== 'proj', p => p.sayDoPct), aS, 2)}${pth(mkP((p, i) => (lSi >= 0 && i === lSi) || p.band === 'proj', (p, i) => i === lSi ? p.sayDoPct : p.sayDoProjected), aS, 1.8, '4 3')}${dots}${xL}</svg>`;
  }
  function buildQuadSvg(items, ax) {
    const W = 514, H = 166, pL = 30, pR = 12, pT = 16, pW = W - pL - pR, pH = H - pT - 30, dk = !!gUi().darkMode, tC = dk ? '#cbd5e1' : '#475569', gC = dk ? '#334155' : '#cbd5e1', mX = pL + pW / 2, mY = pT + pH / 2;
    const xO = (v) => pL + 10 + clp(v, 0, 100) / 100 * (pW - 20), yO = (v) => pT + pH - 10 - clp(v, 0, 100) / 100 * (pH - 20);
    const bub = (items || []).map((it, idx) => {
      const cx = xO(it.x), cy = yO(it.y), px = xO(it.prevX), py = yO(it.prevY), mv = Math.hypot(cx - px, cy - py) >= 6, sel = selQId === it.id, r = Math.min(13, it.size), col = esc(it.color);
      const ly = clp(cy < pT + 22 ? cy + r + 9 : cy - r - 3, pT + 9, pT + pH - 3), lx = cx + (idx % 2 && mv ? 2 : 0);
      return `<g class="pp-ec-quad-bubble" data-pp-ec-qitem="${esc(it.id)}" role="button" tabindex="0" aria-label="${esc(it.code)}">${mv ? `${sL(f1(px), f1(py), f1(cx), f1(cy), `stroke="${col}" stroke-width="1.2" stroke-dasharray="2 2" opacity=".65" marker-end="url(#ppEcA)"`)}<circle cx="${f1(px)}" cy="${f1(py)}" r="2" fill="${col}" opacity=".45"/>` : ''}<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${col}" fill-opacity="${sel ? .96 : .78}" stroke="${sel ? (dk ? '#fff' : '#0f172a') : '#fff'}" stroke-width="${sel ? 2.2 : 1.3}"><title>[${esc(it.code)}] ${esc(it.name)} — ${esc(it.quadrant)}: ${esc(it.summary)}</title></circle>${sT(f1(lx), f1(ly), esc(String(it.code).slice(0, 6)), `text-anchor="middle" font-size="8.2" font-weight="800" fill="${dk ? '#f1f5f9' : '#0f172a'}"`)}</g>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Risk quadrant"><defs><marker id="ppEcA" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="${dk ? '#94a3b8' : '#475569'}"/></marker></defs>${sR(mX, pT, pW / 2, pH / 2, `fill="#f43f5e" opacity="${dk ? '.13' : '.07'}"`)}${sR(pL, mY, pW / 2, pH / 2, `fill="#10b981" opacity="${dk ? '.11' : '.06'}"`)}${sR(pL, pT, pW, pH, `fill="none" stroke="${gC}"`)}${sL(mX, pT, mX, pT + pH, `stroke="${gC}" stroke-dasharray="3 3"`)}${sL(pL, mY, W - pR, mY, `stroke="${gC}" stroke-dasharray="3 3"`)}${sT(pL + 2, 11, ax === 'project' ? 'SCHEDULE RISK' : 'EXECUTION RISK', `font-size="7.5" font-weight="700" fill="${tC}"`)}${sT(W - pR - 2, 11, 'INTERVENE NOW', 'text-anchor="end" font-size="7.5" font-weight="800" fill="#e11d48"')}${sT(pL + 2, pT + pH + 10, 'HEALTHY', 'font-size="7.5" font-weight="700" fill="#059669"')}${sT(W - pR - 2, pT + pH + 10, ax === 'project' ? 'HIGH STRESS' : 'OVERLOADED', `text-anchor="end" font-size="7.5" font-weight="700" fill="${tC}"`)}${sT(mX, H - 5, ax === 'project' ? 'Budget / Effort Stress →' : 'Peak Capacity Load →', `text-anchor="middle" font-size="8.2" font-weight="700" fill="${tC}"`)}${sT(10, mY, 'Delivery &amp; Task Risk →', `text-anchor="middle" font-size="8.2" font-weight="700" fill="${tC}" transform="rotate(-90 10 ${mY})"`)}${bub || sT(mX, mY, 'No active items', `text-anchor="middle" font-size="10.5" fill="${tC}"`)}</svg>`;
  }

  function ppToggleExecCommandHud(force) {
    if (typeof document === 'undefined' || !document.documentElement) return false;
    const cl = document.documentElement.classList, nx = force !== undefined ? !!force : !cl.contains('pp-exec-hud-mode');
    cl.toggle('pp-exec-hud-mode', nx);
    const b = document.getElementById('ppEcHudToggleBtn');
    if (b) { b.textContent = nx ? 'Exit HUD' : 'Fullscreen HUD'; b.setAttribute('aria-pressed', String(nx)); }
    return nx;
  }
  const setP = (k, v, rst) => { gUi()[k] = v; if (rst) selQId = ''; if (typeof persistUIPrefs === 'function') persistUIPrefs(); ppRenderExecutiveCommand(); };
  const ppExecCommandSetWindow = (w) => setP('execCommandWindow', VW.includes(+w) ? +w : 8);
  const ppExecCommandSetBaseline = (id) => setP('execCommandBaselineId', String(id || ''));
  const ppExecCommandSetQuadrantAxis = (ax) => setP('execCommandQuadrantAxis', ax === 'department' ? 'department' : 'project', 1);
  const ppToggleExecCommandBreakdown = () => { bdOpen = !bdOpen; ppRenderExecutiveCommand(); };
  const canGantt = () => typeof openProjectGanttModal === 'function' && (typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data'));

  function ppExecCommandRunAction(i) {
    const a = lastM?.actions?.[+i]; if (!a) return false;
    ppToggleExecCommandHud(false);
    const g = a.actionArgs || {}, t = a.actionType, sH = typeof switchHealthSubTab === 'function' ? switchHealthSubTab : null;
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
  function drillQ(id) {
    const u = gUi(), ax = u.execCommandQuadrantAxis === 'department' ? 'department' : 'project';
    const it = lastM ? (ax === 'department' ? lastM.quadrant.departments : lastM.quadrant.projects).find(x => x.id === id) : null;
    if (!it) return;
    ppToggleExecCommandHud(false);
    if (it.drillType === 'gantt' && canGantt()) openProjectGanttModal(it.drillId);
    else if (it.drillType === 'dept' && typeof switchTab === 'function') { u.filterDept = it.drillId; u.timeUnit = 'week'; if (it.drillWeek) u.startWeek = it.drillWeek; switchTab('matrix'); }
    else if (typeof switchTab === 'function') { u.filterProj = it.drillId; switchTab('projects'); }
  }

  function ppRenderExecutiveCommand() {
    if (typeof document === 'undefined') return null;
    const mt = document.getElementById('healthMountCommand'); if (!mt) return null;
    const db = gDb(); if (isLk() || !db) { mt.innerHTML = ''; lastM = null; return null; }
    const m = ppComputeExecutiveCommandModel(db); lastM = m; if (!m) { mt.innerHTML = ''; return null; }
    const u = gUi(), p = m.pillars, hud = !!document.documentElement?.classList?.contains('pp-exec-hud-mode');
    const qA = u.execCommandQuadrantAxis === 'department' ? 'department' : 'project', qI = qA === 'department' ? m.quadrant.departments : m.quadrant.projects;
    const sQ = selQId ? qI.find(q => q.id === selQId) : null, [aL, aS] = acPair(), gv = m.governance;
    let wiH = '';
    if (u.whatIfMode && typeof liveDB !== 'undefined' && liveDB && liveDB !== db) {
      const lm = ppComputeExecutiveCommandModel(liveDB, { skipShardLoad: 1, windowWeeks: m.windowWeeks });
      if (lm) wiH = `<div class="pp-ec-whatif-strip" role="status"><span><strong>What-If:</strong> Pulse ${lm.pulseScore} &rarr; <strong>${m.pulseScore}</strong> (${fSgn(m.pulseScore - lm.pulseScore)})</span><span class="flex flex-wrap gap-3"><span>Peak ${lm.pillars.capacity.projPeakPct}% &rarr; ${p.capacity.projPeakPct}% (${fSgn(p.capacity.projPeakPct - lm.pillars.capacity.projPeakPct, '%')})</span>${m.canFinance && p.financial && lm.pillars.financial ? `<span>Overrun ${fmtC(lm.pillars.financial.totalOverrunCost, db)} &rarr; ${fmtC(p.financial.totalOverrunCost, db)}</span>` : ''}</span></div>`;
    }
    const bdH = bdOpen ? `<div class="pp-ec-breakdown" role="region" aria-label="Pulse formula"><div class="pp-ec-row mb-1.5"><b>Pulse Formula (${m.canFinance ? '4 pillars · Finance' : '3 pillars · non-Finance'})</b><span class="pp-ec-sub">Prev ${m.windowWeeks}W: <b>${m.prevPulseScore}</b></span></div><div class="grid grid-cols-2 sm:grid-cols-${m.scoreBreakdown.length} gap-2">${m.scoreBreakdown.map(b => `<div class="pp-ec-bd-c"><div class="pp-ec-lbl">${esc(b.label)} (${b.weight}%)</div><div class="text-sm font-extrabold tabular-nums">${b.score} <span class="pp-ec-sub">(${fSgn(b.score - b.prevScore)})</span></div></div>`).join('')}</div></div>` : '';
    const wb = (w, l) => `<button type="button" class="pp-ec-ctrl-btn${m.windowWeeks === w ? ' is-active' : ''}" data-pp-ec-win="${w}" onclick="ppExecCommandSetWindow(${w})">${l}</button>`;
    const snO = `<option value=""${!u.execCommandBaselineId ? ' selected' : ''}>Base: Auto${gv.baselineName ? ` (${esc(gv.baselineName)})` : ''}</option>` + gv.snapshots.map(s => `<option value="${esc(s.id)}"${u.execCommandBaselineId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
    const bn = p.capacity.topBottleneck, bnTxt = bn ? `${esc(bn.code)} ${bn.excessFteWks > 0 ? bn.excessSharePct : bn.peakPct}%` : 'None';
    const cards = [
      mkPillar('execution', 'Execution Momentum', p.execution.tone, p.execution.curSayDo !== null ? `${p.execution.curSayDo}%` : '&mdash;', `Say-Do (${p.execution.doneCur}/${p.execution.denomCur})`, dPill(p.execution.sayDoDelta, ' pts'), [['Net Flow', fSgn(p.execution.netFlowCur), p.execution.netFlowCur > 0 ? 'text-amber-700' : 'text-emerald-700'], ['Aging &ge;2&times;', `${p.execution.agingCount} (${p.execution.agingPct}%)`, p.execution.agingCount ? 'text-amber-700' : ''], ['Blocked', p.execution.blockedCount, p.execution.blockedCount ? 'text-rose-600' : '']], p.execution.projectionText),
      mkPillar('capacity', 'Capacity Pressure', p.capacity.tone, `${p.capacity.curExcessFteWks > 0 ? '+' : ''}${p.capacity.curExcessFteWks} <span class="text-xs font-bold text-slate-500">FTE-wk</span>`, `Overload (&gt;${N(db.settings?.overThreshold) || 100}%)`, dPill(p.capacity.excessDelta, ' FTE-w', 1), [['Util Avg', `${p.capacity.curUtilPct}%`], ['Comm/Pipe', `${p.capacity.committedSharePct}/${p.capacity.pipelineSharePct}%`], ['Bottleneck', bnTxt, bn?.excessFteWks > 0 ? 'text-rose-600' : '']], p.capacity.projectionText),
      mkPillar('delivery', 'Delivery &amp; Supply Risk', p.delivery.tone, p.delivery.totalDriftDays > 0 ? `+${p.delivery.totalDriftDays}d` : '0d', `${p.delivery.slippedMilestones} slipped milestone(s)`, p.delivery.driftDeltaVsBaseline !== null ? dPill(p.delivery.driftDeltaVsBaseline, 'd', 1, 'base') : '<span class="pp-ec-delta pp-ec-delta-flat">No base</span>', [['Gantt Over', p.delivery.ganttOverdueTasks, p.delivery.ganttOverdueTasks ? 'text-rose-600' : ''], ['PBS Risk', p.delivery.pbsRiskCount, p.delivery.pbsRiskCount ? 'text-rose-600' : ''], ['0-FTE Gaps', p.delivery.uncoveredGanttSlots, p.delivery.uncoveredGanttSlots ? 'text-amber-700' : '']], p.delivery.projectionText),
    ];
    if (m.canFinance && p.financial) {
      const f = p.financial;
      cards.push(mkPillar('financial', 'Financial Trajectory', f.tone, f.totalBudgetCost > 0 ? fSgn(f.eacVariancePct, '%') : `${esc(fmtC(f.curWeeklyBurn, db))}/wk`, f.totalBudgetCost > 0 ? `EAC vs Bud (${esc(fmtC(f.eacVarianceCost, db))})` : 'Weekly Burn', dPill(f.burnDeltaPct, '%', 1, 'burn'), [['Burn/wk', esc(fmtC(f.curWeeklyBurn, db))], ['Pipeline', esc(fmtC(f.pipelineExposureCost, db))], ['Over Bud', f.overBudgetCount, f.overBudgetCount ? 'text-rose-600' : '']], f.projectionText));
    }
    const actH = !m.actions.length ? '<div class="text-xs font-semibold text-emerald-700 py-1.5">&#10003; All pillars within target thresholds.</div>' : `<div class="pp-ec-actions-list">${m.actions.map((a, i) => `<div class="pp-ec-action-row" data-pp-ec-action="${esc(a.id)}"><div class="pp-ec-grp flex-1"><span class="pp-ec-sev pp-ec-sev-${a.severity}">${esc(a.severity)}</span><span class="pp-ec-dom">${esc(a.domain)}</span><span class="text-xs font-bold truncate">${esc(a.title)}</span><span class="pp-ec-sub hidden lg:inline">&mdash; ${esc(a.detail)}</span></div><div class="flex items-center gap-2 shrink-0"><span class="text-[10.5px] font-extrabold tabular-nums">${esc(a.impactMetric)}</span><button type="button" onclick="ppExecCommandRunAction(${i})" class="pp-ec-cta">${esc(a.actionLabel)} &rarr;</button></div></div>`).join('')}</div>`;
    const lg = (bg, tx) => `<span class="inline-flex items-center gap-1"><span class="w-2.5 h-0.5 rounded" style="${bg}"></span>${tx}</span>`;
    mt.innerHTML = `<div class="pp-ec-shell" data-pp-exec-command="1"><div class="pp-ec-bar"><div class="pp-ec-grp"><button type="button" class="pp-ec-score-btn" onclick="ppToggleExecCommandBreakdown()" aria-expanded="${bdOpen}" title="Pulse Score formula">${ringSvg(m.pulseScore, m.verdict.tone)}<div class="text-left leading-tight"><div class="flex items-center gap-1.5"><span class="text-xs font-extrabold whitespace-nowrap">Pulse Score</span><span class="pp-ec-verdict pp-ec-verdict-${m.verdict.tone}">${esc(m.verdict.label)}</span></div><div class="flex items-center gap-1 mt-0.5">${dPill(m.pulseDelta, ' pts', 0, `${m.windowWeeks}W`)}<span class="text-[9.5px] font-semibold text-slate-400">Formula&#9662;</span></div></div></button><div class="pp-ec-grp gap-1"><span class="pp-ec-chip" title="Depts updated within 10d">Check-in ${gv.freshCheckIns}/${gv.totalDepts}</span><span class="pp-ec-chip" title="Baseline age">Base ${gv.lastSnapAgeDays !== null ? gv.lastSnapAgeDays + 'd' : 'None'}</span><span class="pp-ec-chip" title="Change Log velocity">Vel ${gv.changeVelocityCur}/${gv.changeVelocityPrev}</span></div></div><div class="pp-ec-grp shrink-0"><div class="pp-ec-ctrl-grp" role="group" aria-label="Window">${wb(4, '4W')}${wb(8, '8W')}${wb(12, '12W')}${wb(13, 'Qtr')}</div><select class="pp-ec-sel" aria-label="Filter department" onchange="ui.filterDept=this.value||'all';if(typeof persistUIPrefs==='function')persistUIPrefs();if(typeof renderAll==='function')renderAll();"><option value="all"${u.filterDept === 'all' ? ' selected' : ''}>All Depts</option>${(db.departments || []).filter(Boolean).map(d => `<option value="${esc(d.id)}"${u.filterDept === d.id ? ' selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('')}</select><button type="button" class="pp-ec-btn${u.includeTentative !== false ? ' pp-ec-btn-on' : ''}" onclick="if(typeof toggleIncludeTentative==='function')toggleIncludeTentative();">${u.includeTentative !== false ? 'Pipe: ON' : 'Committed'}</button><select class="pp-ec-sel" aria-label="Baseline" onchange="ppExecCommandSetBaseline(this.value)">${snO}</select><button type="button" onclick="ppExportExecutiveCommandPdf()" class="pp-ec-btn">Brief PDF</button><button type="button" id="ppEcHudToggleBtn" aria-pressed="${hud}" onclick="ppToggleExecCommandHud()" class="pp-ec-hud">${hud ? 'Exit HUD' : 'Fullscreen HUD'}</button></div></div>${bdH}${wiH}<div class="grid grid-cols-1 sm:grid-cols-2 ${m.canFinance ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2">${cards.join('')}</div><div class="pp-ec-deck"><div class="pp-ec-panel"><div class="pp-ec-row"><div class="flex items-baseline gap-2"><h3 class="pp-ec-h">Unified Trajectory &amp; Forecast</h3><span class="pp-ec-sub">Prev ${m.windowWeeks}W &rarr; Cur &rarr; Forecast</span></div><div class="pp-ec-leg">${lg('background:' + aL, 'Load%')}${lg('background:' + aS, 'Say-Do%')}<span class="inline-flex items-center gap-1"><span class="w-2.5 border-t border-dashed border-rose-500"></span>100%</span></div></div><div class="pp-ec-svg-wrap">${buildTrajSvg(m)}</div></div><div class="pp-ec-panel"><div class="pp-ec-row"><div class="flex items-baseline gap-2"><h3 class="pp-ec-h">Risk Quadrant &amp; Drift</h3><span class="pp-ec-sub">Arrows from prev ${m.windowWeeks}W</span></div><div class="pp-ec-ctrl-grp" role="group" aria-label="Quadrant axis"><button type="button" class="pp-ec-ctrl-btn${qA === 'project' ? ' is-active' : ''}" onclick="ppExecCommandSetQuadrantAxis('project')">Projects</button><button type="button" class="pp-ec-ctrl-btn${qA === 'department' ? ' is-active' : ''}" onclick="ppExecCommandSetQuadrantAxis('department')">Depts</button></div></div><div class="pp-ec-svg-wrap">${buildQuadSvg(qI, qA)}</div>${sQ ? `<div class="pp-ec-qsel"><span class="truncate"><b>[${esc(sQ.code)}] ${esc(sQ.name)}</b> &middot; ${esc(sQ.summary)}</span><button type="button" data-pp-ec-drill="${esc(sQ.id)}" class="pp-ec-cta shrink-0">Open &rarr;</button></div>` : '<div class="pp-ec-sub">Click any bubble to inspect &amp; jump to detail.</div>'}</div></div><div class="pp-ec-panel" data-pp-ec-actions="1"><div class="pp-ec-row"><h3 class="pp-ec-h">Corrective Actions Radar (Top ${m.actions.length})</h3><span class="pp-ec-sub">Ranked by severity &times; impact</span></div>${actH}</div></div>`;
    mt.querySelectorAll('[data-pp-ec-qitem]').forEach(el => {
      const sel = () => { const id = el.getAttribute('data-pp-ec-qitem') || ''; selQId = selQId === id ? '' : id; ppRenderExecutiveCommand(); };
      el.addEventListener('click', sel); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sel(); } });
    });
    mt.querySelector('[data-pp-ec-drill]')?.addEventListener('click', e => drillQ(e.currentTarget.getAttribute('data-pp-ec-drill') || ''));
    return m;
  }

  function ppExportExecutiveCommandPdf() {
    if (isLk()) return false;
    const ns = typeof window !== 'undefined' ? window.jspdf : null;
    if (!ns?.jsPDF) { if (typeof showToast === 'function') showToast('PDF engine unavailable.', 'error'); return false; }
    const m = lastM || ppComputeExecutiveCommandModel(); if (!m) return false;
    const db = gDb(), d = new ns.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }), mg = 14, W = 297, p = m.pillars;
    const st = (sz, b, c) => { d.setFontSize(sz); d.setFont(undefined, b ? 'bold' : 'normal'); d.setTextColor(...c); };
    const tbl = (y, head, body, fill) => d.autoTable?.({ startY: y, margin: { left: mg, right: mg }, head: [head], body, styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: fill, textColor: 255 } });
    d.setFillColor(15, 23, 42); d.rect(0, 0, W, 24, 'F');
    st(14, 1, [255, 255, 255]); d.text('PulsePlanSecure — Executive Command Brief', mg, 11);
    st(9, 0, [255, 255, 255]); d.text(`${m.windowWeeks}W (${m.curWeeks[0]} to ${m.curWeeks[m.curWeeks.length - 1]}) | Pulse: ${m.pulseScore}/100 (${fSgn(m.pulseDelta)} pts) — ${m.verdict.label}`, mg, 18);
    const cs = [
      ['Execution', p.execution.curSayDo !== null ? `${p.execution.curSayDo}% Say-Do` : 'N/A', `Delta: ${fSgn(p.execution.sayDoDelta, ' pts')} | Net: ${fSgn(p.execution.netFlowCur)} | Blk: ${p.execution.blockedCount}`, p.execution.projectionText],
      ['Capacity', `${p.capacity.curExcessFteWks > 0 ? '+' : ''}${p.capacity.curExcessFteWks} FTE-wk`, `Util: ${p.capacity.curUtilPct}% | Peak: ${p.capacity.peakPctCur}% (${wS(p.capacity.peakWeekCur)})`, p.capacity.projectionText],
      ['Delivery', `+${p.delivery.totalDriftDays}d drift`, `Slipped: ${p.delivery.slippedMilestones} | Gantt: ${p.delivery.ganttOverdueTasks} | PBS: ${p.delivery.pbsRiskCount}`, p.delivery.projectionText],
    ];
    if (m.canFinance && p.financial) cs.push(['Financial', `${fSgn(p.financial.eacVariancePct, '%')} EAC`, `Burn/wk: ${fmtC(p.financial.curWeeklyBurn, db)} | Over: ${p.financial.overBudgetCount}`, p.financial.projectionText]);
    const cw = (W - mg * 2 - 4 * (cs.length - 1)) / cs.length;
    cs.forEach((c, i) => {
      const cx = mg + i * (cw + 4);
      d.setDrawColor(203, 213, 225); d.setFillColor(248, 250, 252); d.roundedRect(cx, 30, cw, 32, 2, 2, 'FD');
      st(8, 1, [100, 116, 139]); d.text(c[0].toUpperCase(), cx + 4, 36);
      st(13, 1, [15, 23, 42]); d.text(c[1], cx + 4, 44);
      st(7.5, 0, [51, 65, 85]); d.text(d.splitTextToSize(c[2], cw - 8), cx + 4, 50);
      st(7.5, 0, [79, 70, 229]); d.text(d.splitTextToSize(c[3], cw - 8), cx + 4, 56);
    });
    st(10.5, 1, [15, 23, 42]); d.text('Corrective Actions Radar', mg, 74);
    if (m.actions.length) tbl(78, ['Severity', 'Domain', 'Issue', 'Detail', 'Impact', 'Action'], m.actions.map(a => [a.severity.toUpperCase(), a.domain, a.title, a.detail, a.impactMetric, a.actionLabel]), [30, 41, 59]);
    const qY = (d.lastAutoTable?.finalY || 120) + 8, rk = m.quadrant.projects.slice().sort((a, b) => (b.x + b.y) - (a.x + a.y)).slice(0, 6);
    st(10.5, 1, [15, 23, 42]); d.text('Top Portfolio Exposure', mg, qY);
    if (rk.length) tbl(qY + 4, ['Code', 'Project', 'Quadrant', 'X', 'Y', 'Summary'], rk.map(r => [r.code, r.name, r.quadrant, String(r.x), String(r.y), r.summary]), [15, 118, 110]);
    st(7.5, 0, [100, 116, 139]); d.text(`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC • PulsePlanSecure${m.canFinance ? '' : ' (Non-Finance)'}`, mg, 202);
    const fn = `PulsePlan_Executive_Brief_${m.todayWk}.pdf`; d.save(fn);
    if (typeof showToast === 'function') showToast(`Exported ${fn}`, 'success');
    return true;
  }

  if (typeof ppHooks !== 'undefined' && typeof ppHooks.on === 'function') {
    ppHooks.on('afterRenderHealth', () => { if (gUi().healthSubTab === 'command') ppRenderExecutiveCommand(); });
    ['afterPbsCommit', 'afterGanttCommit'].forEach(ev => ppHooks.on(ev, () => { if (gUi().activeTab === 'health' && gUi().healthSubTab === 'command') try { ppRenderExecutiveCommand(); } catch (_e) {} }));
  }
  if (typeof switchTab === 'function') { const oS = switchTab; switchTab = function (...a) { if (a[0] !== 'health') ppToggleExecCommandHud(false); return oS.apply(this, a); }; }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !document.__ppExecCmdKeyWired) {
    document.__ppExecCmdKeyWired = true;
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return;
      const ov = document.getElementById('modalOverlay');
      if ((ov && !ov.classList?.contains('hidden')) || document.querySelector('dialog[open]')) return;
      if (document.documentElement?.classList?.contains('pp-exec-hud-mode')) { ev.preventDefault(); ppToggleExecCommandHud(false); }
    });
  }
  Object.assign(G, {
    ppComputeExecutiveCommandModel, ppRenderExecutiveCommand, ppToggleExecCommandHud, ppToggleExecCommandBreakdown,
    ppExportExecutiveCommandPdf, ppExecCommandSetWindow, ppExecCommandSetBaseline, ppExecCommandSetQuadrantAxis, ppExecCommandRunAction,
    __ppExecCommandTestApi: { ppComputeExecutiveCommandModel, ppRenderExecutiveCommand, ppToggleExecCommandHud, ppExportExecutiveCommandPdf, buildWindowWeeks, computeTaskWindowStats, computeCapacityWindowStats, verdictFromPulse },
  });
})();

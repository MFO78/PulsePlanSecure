/* 54. 10-Step Interactive Demo Walkthrough */
(function ppDemoWalkthroughModule() {
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const G = globalThis, U = () => (typeof ui !== 'undefined' ? ui : null), D = () => (typeof document !== 'undefined' ? document : null);
  const $ = (s) => D()?.querySelector(s) || null, $id = (id) => D()?.getElementById(id) || null, js = (v) => JSON.stringify(v || {});
  const db = () => (typeof getActiveDB === 'function' ? getActiveDB() : (typeof demoDB !== 'undefined' ? demoDB : null));
  const locked = () => typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
  const undoN = () => { try { return _undoStack.length; } catch (_e) { return 0; } };
  const dOpen = (id) => Boolean($id(id)?.hasAttribute?.('open'));
  const gRev = () => G.__ppGantt?.core?.state?.activeDoc?.meta?.revision || G.__ppGantt?.core?.getCache?.()?.p_nova?.meta?.revision || 0;
  const shut = () => { try { isModalOpen?.() && closeModal?.(); } catch (_e) {} try { G.__ppGantt?.ui?.close?.(); } catch (_e) {} try { $id('ppPbsV2Dialog')?.close?.(); } catch (_e) {} };
  const st = { active: false, idx: 0, completed: new Set(), minimized: false, finished: false, snap: null, advancing: false, timer: 0, hooks: false, dlg: '' };
  let spotEl = null, lastEv = null;
  const mk = (id, txt, sp, go, chk, sn) => { const [b, title, p, tip] = txt.split('|'); return { id, b, title, p, tip, sp, go, chk, sn }; };
  const tabGo = (t, fn) => () => { shut(); switchTab?.(t); fn?.(); };

  const STEPS = [
    mk('roadmap', '1·Roadmap|Balance Capacity|Edit any FTE cell (e.g. Engineering).|Red/amber headers flag overloads.', '#matrixWrapper td[data-kb-cell="1"]',
      tabGo('matrix', () => { if (U()) { U().axis = 'department'; U().timeUnit = 'month'; } }),
      (s) => js(db()?.allocations) !== s.a, () => ({ a: js(db()?.allocations) })),
    mk('undo', '2·Undo|Roll Back (Ctrl+Z)|Press Ctrl+Z or click Undo.|Undo works in Roadmap, Gantt & PBS.', '#btnUndo',
      () => switchTab?.('matrix'), (s, e) => e?.type === 'undo' || (s.n > 0 && undoN() < s.n), () => ({ n: undoN() })),
    mk('whatif', '3·Scenarios|Pipeline & Bottlenecks|Toggle Tentative/Pipeline or open Bottleneck Resolver.|Live mode adds What-If Sandbox.', '[onclick*="openBottleneckResolverModal"],#tentativeToggleBtn',
      () => { switchTab?.('matrix'); $('[onclick*="openBottleneckResolverModal"]')?.click?.(); },
      (s, e) => Boolean(U() && Boolean(U().includeTentative) !== s.t) || Boolean($id('modalCard')?.textContent?.includes('Bottleneck')) || e?.type === 'b',
      () => ({ t: Boolean(U()?.includeTentative) })),
    mk('portfolio', '4·Portfolio|Filter Projects|Open Projects -> Portfolio; search "Nova" or filter.|Gantt/PBS/MSP counts update live.', '#projectsSearchInput,#nav-projects',
      tabGo('projects', () => G.switchProjectsSubTab?.('portfolio')),
      () => Boolean(U()?.activeTab === 'projects' && (String(U().projectsSearch || '').trim() || (U().projectsStatusFilter && U().projectsStatusFilter !== 'all')))),
    mk('gantt', '5·CPM Gantt|Schedule & Critical Path|Open [NVA] Gantt; edit task or toggle Critical/Driving/Fit.|Driving Path traces pinned chains.', '#ppGanttDialog[open] [data-gt-act="toggle-crit"],button[data-pp-gantt-btn="p_nova"]',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; switchTab?.('projects'); G.openProjectGanttModal?.('p_nova'); },
      (s, e) => Boolean(dOpen('ppGanttDialog') || G.__ppGantt?.core?.state?.activeProjectId) && (gRev() > s.r || e?.type === 'gv'), () => ({ r: gRev() })),
    mk('gantt_tools', '6·Gantt Tools|Loading, Flowchart & XML|Open Loading Check, Flowchart, or MS Project XML.|Check FTE gaps & MS Project .xml.', '#ppGanttDialog[open] [data-gt-act="loading-check"],#ppGanttDialog[open] [data-gt-act="open-xml"]',
      () => { !dOpen('ppGanttDialog') && G.openProjectGanttModal?.('p_nova'); },
      (_s, e) => Boolean($('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm')) || e?.type === 'gt'),
    mk('pbs', '7·PBS v2|Long-Lead & -> Gantt|Open [NVA] PBS; edit Order/Lead, Pareto, or -> Gantt.|Sync long-lead parts to Gantt.', '#ppPbsV2Dialog[open] [data-pbs-act="pareto"],button[data-pp-pbs-btn="p_nova"]',
      () => { shut(); G.openProjectPbsModal?.('p_nova'); },
      (_s, e) => e?.type === 'pbs-commit' || e?.type === 'pi' || Boolean($id('ppPbsV2Dialog')?.querySelector?.('.pp-pbs-pareto,#ppPbsForm'))),
    mk('weekly_ops', '8·Weekly Ops|Cadence & Say-Do %|Enable Weekly Ops, tick task, or open Minutes/Facilitator.|Say-Do % tracks weekly completion.', 'input[data-pp-task-cb],#btnWeeklyFacilitator,#btnPresetWeeklyOps',
      tabGo('matrix', () => !G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(true)),
      (s) => Boolean(G.ppIsWeeklyOpsActive?.()) && (js(db()?.allocationTasks) !== s.t || Boolean($id('ppFacilitatorBar') || $id('ppMinutesDraft'))), () => ({ t: js(db()?.allocationTasks) })),
    mk('health', '9·Health|Burn & Pareto|Open Health; switch to Delivery or Budget & Pareto.|Pareto flags cost & lead risks.', '#healthSubnav-delivery,#healthSubnav-budget,#nav-health',
      () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); switchTab?.('health'); },
      (s) => Boolean(U()?.activeTab === 'health' && U().healthSubTab !== s.sub), () => ({ sub: U()?.healthSubTab || 'capacity' })),
    mk('export_sync', '10·PDF & Sync|Export & AES Sync|Open Export PDF or Sync & Backup (AES-256-GCM).|Offline sync via local folders.', '#nav-sync,[onclick*="openExportPdfModal"]',
      () => { U()?.activeTab === 'sync' ? openExportPdfModal?.() : switchTab?.('sync'); },
      (s) => Boolean(U() && s.tab !== 'sync' && U().activeTab === 'sync') || Boolean($id('modalCard')?.textContent?.includes('PDF')), () => ({ tab: U()?.activeTab })),
  ];

  function css() {
    if (!D()?.head || $id('ppWtS')) return;
    const s = D().createElement('style');
    s.id = 'ppWtS';
    s.textContent = '.wt-sp{outline:2.5px solid #0d9488!important;outline-offset:2px;box-shadow:0 0 0 4px rgba(13,148,136,.22)!important;border-radius:6px}#ppWalkthroughCard{position:fixed;inset:auto 1rem 1rem auto;margin:0;padding:0;width:min(94vw,22rem);z-index:99999;border-radius:.8rem;border:1px solid #99f6e4;background:#fff;color:#0f172a;box-shadow:0 14px 34px rgba(15,23,42,.28);font:12px/1.4 system-ui,sans-serif;overflow:hidden}#ppWalkthroughCard::backdrop{background:transparent;pointer-events:none}#ppWalkthroughCard.min{width:auto}.wt-h,.wt-f,.wt-r{display:flex;align-items:center;gap:.3rem;flex-wrap:wrap}.wt-h,.wt-f{justify-content:space-between}.wt-h{padding:.42rem .68rem;background:linear-gradient(135deg,#0f766e,#4f46e5);color:#fff;font-size:11.5px;font-weight:800}.wt-g{height:3px;background:#e2e8f0}.wt-g>div{height:100%;background:#14b8a6}.wt-b{padding:.58rem .68rem}.wt-b p{margin:.2rem 0 0}.wt-t{margin-top:.32rem;padding:.28rem .42rem;border-radius:.4rem;background:#f0fdfa;color:#115e59;font-size:11px;border:1px solid #ccfbf1}.wt-ok{margin-top:.32rem;padding:.24rem .42rem;border-radius:.4rem;background:#d1fae5;color:#065f46;font-weight:700;font-size:11px}.wt-f{padding:.38rem .68rem;border-top:1px solid #e2e8f0;background:#f8fafc}.wt-k{padding:.2rem .46rem;border-radius:.4rem;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:11px;font-weight:700;cursor:pointer}.wt-x{padding:1px 6px}.wt-k:disabled{opacity:.4}.wt-p{background:#0d9488;border-color:#0d9488;color:#fff}html.dark #ppWalkthroughCard{background:#0f172a;color:#e2e8f0;border-color:#115e59}html.dark .wt-t{background:rgba(13,148,136,.16);color:#99f6e4;border-color:rgba(45,212,191,.3)}html.dark .wt-f{background:#1e293b;border-color:#334155}html.dark .wt-k{background:#0f172a;color:#e2e8f0;border-color:#475569}';
    D().head.appendChild(s);
  }
  const clrSp = () => { spotEl?.classList?.remove?.('wt-sp'); spotEl = null; };
  function setSp() {
    clrSp();
    if (!st.active || st.minimized || st.finished || !D()) return;
    for (const r of (STEPS[st.idx]?.sp || '').split(',')) {
      const el = r.trim() ? $(r.trim()) : null;
      if (el?.classList && !(el.offsetParent === null && getComputedStyle?.(el)?.display === 'none')) { el.classList.add('wt-sp'); spotEl = el; break; }
    }
  }
  function topPop(c) {
    if (!c?.showPopover || !D()) return;
    const k = Array.from(D().querySelectorAll('dialog[open]')).map(d => d.id || 'd').join(',') + (isModalOpen?.() ? ':m' : '');
    if (st.dlg !== k || !c.matches?.(':popover-open')) { st.dlg = k; try { c.matches?.(':popover-open') && c.hidePopover(); c.showPopover(); } catch (_e) {} }
  }
  const B = (a, l, c = '', d = false) => `<button type="button" class="wt-k ${c}" data-wt-act="${a}"${d ? ' disabled' : ''}>${l}</button>`;
  const H = (h, bd, ft) => `<div class="wt-h">${h}</div><div class="wt-g"><div style="width:${st.finished ? 100 : Math.round(((st.idx + (st.advancing ? 1 : 0)) / 10) * 100)}%"></div></div><div class="wt-b">${bd}</div><div class="wt-f">${ft}</div>`;
  function draw() {
    if (!D()?.body) return;
    let c = $id('ppWalkthroughCard');
    if (!st.active) { if (c) { try { c.hidePopover?.(); } catch (_e) {} c.remove(); } return; }
    css();
    if (!c) { c = D().createElement('aside'); c.id = 'ppWalkthroughCard'; c.setAttribute('aria-label', 'Demo Walkthrough'); c.showPopover && c.setAttribute('popover', 'manual'); D().body.appendChild(c); }
    c.classList.toggle('min', st.minimized);
    const s = STEPS[st.idx], xBtn = B('close', '&times;', 'wt-x');
    c.innerHTML = st.minimized
      ? `<div class="wt-h" style="cursor:pointer" data-wt-act="min"><span>Tour ${st.finished ? 'Done' : `${st.idx + 1}/10`} · Expand</span>${xBtn}</div>`
      : st.finished
        ? H(`<span>Walkthrough Complete!</span>${xBtn}`, `<strong>Completed ${st.completed.size}/10 missions!</strong><p>Explored Roadmap, Undo, Portfolio, Gantt, XML, PBS, Weekly Ops, Health &amp; Sync.</p><div class="wt-r" style="margin-top:.45rem">${B('reset', 'Reset Demo', 'wt-p')}${B('setup', 'Open Setup')}${B('showcase', 'Showcase')}</div>`, `<span>Isolated Demo DB</span>${B('close', 'Finish')}`)
        : H(`<span>Demo · ${esc(s.b)} (${st.idx + 1}/10)</span><div class="wt-r">${B('min', '&minus;', 'wt-x')}${xBtn}</div>`, `<strong>${esc(s.title)}</strong><p>${esc(s.p)}</p><div class="wt-t"><strong>Why:</strong> ${esc(s.tip)}</div>${st.advancing ? '<div class="wt-ok">&#10003; Done! Next...</div>' : ''}`, `<div class="wt-r">${B('prev', '&larr; Back', '', !st.idx)}${B('skip', 'Skip &rarr;')}</div>${B('go', st.idx ? 'Go There' : 'Focus Target', 'wt-p')}`);
    topPop(c);
    if (!c.__wt) {
      c.__wt = true;
      const acts = { close: stopDemoWalkthrough, min: () => { st.minimized = !st.minimized; draw(); }, prev: () => goStep(st.idx - 1, true), skip: () => adv(false), go: () => { STEPS[st.idx]?.go?.(); setSp(); }, reset: () => startDemoWalkthrough({ reset: true }), setup: () => { stopDemoWalkthrough(); U()?.demoMode && toggleDemoMode?.(); switchTab?.('data'); }, showcase: () => { stopDemoWalkthrough(); G.openLandingShowcase?.(false); } };
      c.addEventListener('click', (e) => acts[e.target?.closest?.('[data-wt-act]')?.getAttribute('data-wt-act')]?.());
    }
    setSp();
  }
  function goStep(i, nav) {
    if (!st.active) return;
    st.idx = Math.max(0, Math.min(9, i)); st.finished = st.advancing = false; lastEv = null;
    if (nav) { try { STEPS[st.idx]?.go?.(); } catch (_e) {} }
    st.snap = STEPS[st.idx]?.sn ? STEPS[st.idx].sn() : {};
    draw();
  }
  function adv(done) {
    if (!st.active || st.finished) return;
    done && st.completed.add(STEPS[st.idx].id);
    if (st.idx >= 9) { st.finished = true; st.advancing = false; clrSp(); draw(); return; }
    goStep(st.idx + 1, false);
  }
  function evaluate(ev) {
    if (!st.active) return false;
    if (locked() || (U() && !U().demoMode)) { stopDemoWalkthrough(); return false; }
    topPop($id('ppWalkthroughCard'));
    if (st.finished || st.advancing) return false;
    const step = STEPS[st.idx], sig = ev || lastEv;
    lastEv = null;
    let ok = false;
    try { ok = Boolean(step?.chk(st.snap || {}, sig)); } catch (_e) {}
    if (!ok) { setSp(); return false; }
    st.completed.add(step.id);
    if (G.__PP_TEST_MODE__) { adv(true); return true; }
    st.advancing = true; draw();
    setTimeout(() => st.active && st.advancing && adv(true), 700);
    return true;
  }
  function wire() {
    if (st.hooks) return;
    st.hooks = true;
    const emit = (t, d) => st.active && evaluate((lastEv = { type: t, data: d }));
    G.ppHooks?.on && (G.ppHooks.on('history:changed', (d) => emit(d?.action === 'undo' ? 'undo' : 'h', d)), G.ppHooks.on('afterPbsCommit', (d) => emit('pbs-commit', d)), ['matrix:rendered', 'projects:rendered', 'afterRenderHealth', 'afterRenderAll'].forEach((n) => G.ppHooks.on(n, () => evaluate())));
    D()?.addEventListener?.('click', (e) => {
      if (!st.active) return;
      const g = e.target?.closest?.('[data-gt-act]')?.getAttribute('data-gt-act'), p = e.target?.closest?.('[data-pbs-act]')?.getAttribute('data-pbs-act');
      if (/^(toggle-crit|toggle-driving|fit-all|edit-selected|edit-task)$/.test(g || '')) lastEv = { type: 'gv' };
      else if (/^(export-xml|open-xml|loading-check|open-flowchart)$/.test(g || '')) lastEv = { type: 'gt' };
      if (/^(pareto|add-root|view-change|push-gantt)$/.test(p || '')) lastEv = { type: 'pi' };
      if (e.target?.closest?.('[onclick*="openBottleneckResolverModal"]')) lastEv = { type: 'b' };
      setTimeout(() => evaluate(), 40);
    }, true);
  }
  function startDemoWalkthrough(opts = {}) {
    if (locked()) return false;
    if (typeof ppIsStandardUser === 'function' && ppIsStandardUser()) { showToast?.('Disabled for Standard Users.', 'info'); return false; }
    try { G.isLandingShowcaseOpen?.() && G.dismissLandingShowcase?.({ markWelcomeSeen: true, skipRender: true }); } catch (_e) {}
    try { isModalOpen?.() && closeModal?.(); } catch (_e) {}
    if (U() && !U().demoMode) toggleDemoMode?.();
    if (opts.reset && typeof createSampleDemoDB === 'function') { demoDB = createSampleDemoDB(); try { G.ppResetDemoGanttCache?.(); G.ppResetDemoPbsCache?.(); } catch (_e) {} }
    shut();
    if (U()) { U().axis = 'department'; U().timeUnit = 'month'; }
    try { switchTab?.('matrix'); } catch (_e) {}
    wire();
    st.active = true; st.finished = st.minimized = st.advancing = false; st.completed = new Set(); st.dlg = '';
    goStep(Number(opts.stepIndex) || 0, false);
    if (!st.timer && !G.__PP_TEST_MODE__ && typeof setInterval === 'function') st.timer = setInterval(() => evaluate(), 450);
    return true;
  }
  function stopDemoWalkthrough() { st.active = st.advancing = false; if (st.timer) { clearInterval(st.timer); st.timer = 0; } clrSp(); draw(); }
  G.startDemoWalkthrough = startDemoWalkthrough;
  G.stopDemoWalkthrough = stopDemoWalkthrough;
  if (G.__PP_TEST_MODE__) G.__ppWalkthroughTestApi = { start: startDemoWalkthrough, stop: stopDemoWalkthrough, getState: () => ({ active: st.active, idx: st.idx, finished: st.finished, minimized: st.minimized, completed: Array.from(st.completed) }), getSteps: () => STEPS.map(s => ({ id: s.id, title: s.title })), goCurrent: () => { STEPS[st.idx]?.go?.(); setSp(); }, skip: () => adv(false), prev: () => goStep(Math.max(0, st.idx - 1), true), evaluate };
})();

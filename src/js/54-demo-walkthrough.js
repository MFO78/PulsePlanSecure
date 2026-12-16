/* 54. 12-Step Interactive Guided Demo Walkthrough */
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
  const st = { active: false, idx: 0, subIdx: 0, mapOpen: false, completed: new Set(), minimized: false, finished: false, snap: null, advancing: false, timer: 0, hooks: false, dlg: '', pinDlg: '' };
  let spotEl = null, lastScrolled = null, lastEv = null;
  const tabGo = (t, fn) => () => { shut(); switchTab?.(t); fn?.(); };
  const sub = (label, spot, pin, done) => ({ label, spot, pin, done });
  const step = (id, b, title, tip, go, subs, sn) => ({ id, b, title, tip, go, subs, sn });

  const STEPS = [
    step('roadmap', '1·Roadmap', 'Balance Overloaded Capacity', 'Red/amber column headers flag weeks over department capacity.',
      tabGo('matrix', () => { if (U()) { U().axis = 'department'; U().timeUnit = 'month'; } }),
      [
        sub('Click the highlighted Engineering FTE cell', '#matrixWrapper td[data-kb-dept="d_eng"][data-kb-cell="1"],#matrixWrapper td[data-kb-cell="1"]', 'Click an Engineering cell to edit FTE',
          (s) => Boolean($id('modalCard')?.querySelector?.('input,form') || $('#matrixWrapper input')) || js(db()?.allocations) !== s.a),
        sub('Adjust the FTE value and save it', '#matrixWrapper input,#modalCard input[type="number"],#modalCard button[type="submit"]', 'Enter a new FTE value & save',
          (s) => js(db()?.allocations) !== s.a),
      ],
      () => ({ a: js(db()?.allocations) })),

    step('undo', '2·Undo', 'Roll Back with Lossless Undo', 'Ctrl+Z / Undo works cleanly across Roadmap, Gantt & PBS.',
      () => switchTab?.('matrix'),
      [
        sub('Press Ctrl+Z or click Undo in the toolbar', '#btnUndo', 'Click Undo (or press Ctrl+Z)',
          (s, e) => e?.type === 'undo' || (s.n > 0 && undoN() < s.n)),
      ],
      () => ({ n: undoN() })),

    step('whatif', '3·Scenarios', 'Pipeline & Bottleneck Resolver', 'Demo edits are isolated; Live mode adds What-If Sandbox.',
      () => { switchTab?.('matrix'); $('[onclick*="openBottleneckResolverModal"]')?.click?.(); },
      [
        sub('Click an overload badge (or toggle Pipeline projects)', '[onclick*="openBottleneckResolverModal"],#tentativeToggleBtn', 'Click overload badge or Pipeline toggle',
          (s, e) => Boolean(U() && Boolean(U().includeTentative) !== s.t) || Boolean($id('modalCard')?.textContent?.includes('Bottleneck')) || e?.type === 'b'),
      ],
      () => ({ t: Boolean(U()?.includeTentative) })),

    step('portfolio', '4·Portfolio', 'Search & Filter Projects', 'Live Gantt, PBS & MSP counts update with zero table shift.',
      tabGo('projects', () => G.switchProjectsSubTab?.('portfolio')),
      [
        sub('Open the Projects tab', '#nav-projects', 'Click Projects tab',
          () => U()?.activeTab === 'projects'),
        sub('Type "Nova" in Search or click a status pill', '#projectsSearchInput,#projectsStatusFilterPills button', 'Type "Nova" or filter by status',
          () => Boolean(U()?.activeTab === 'projects' && (String(U().projectsSearch || '').trim() || (U().projectsStatusFilter && U().projectsStatusFilter !== 'all')))),
      ]),

    step('milestones', '5·Milestones', 'Filter & Track Key Gates', 'Quickly spot At Risk, Completed, or Pending gates across projects.',
      tabGo('projects', () => G.switchProjectsSubTab?.('milestones')),
      [
        sub('Open Projects -> Milestones sub-tab', '#projSubnav-milestones,#nav-projects', 'Click Milestones sub-tab',
          () => U()?.activeTab === 'projects' && U()?.projectsSubTab === 'milestones'),
        sub('Filter milestones using Search or Status pills', '#milestonesSearchInput,#milestonesStatusFilterPills button', 'Search or filter milestones',
          (_s, e) => U()?.activeTab === 'projects' && U()?.projectsSubTab === 'milestones' && (String(U()?.milestonesSearch || '').trim() !== '' || (U()?.milestonesStatusFilter && U().milestonesStatusFilter !== 'all') || e?.type === 'ms')),
      ]),

    step('gantt', '6·CPM Gantt', 'Schedule & Critical Path', 'Driving Path traces upstream chains behind pinned SNET/MSO dates.',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; switchTab?.('projects'); G.openProjectGanttModal?.('p_nova'); },
      [
        sub('Open [NVA] Project Nova Gantt', 'button[data-pp-gantt-btn="p_nova"],#nav-projects', 'Click Gantt on [NVA] Project Nova',
          () => Boolean(dOpen('ppGanttDialog') || G.__ppGantt?.core?.state?.activeProjectId)),
        sub('Toggle Critical Path, Driving Path, Fit All, or edit a task', '#ppGanttDialog[open] [data-gt-act="toggle-crit"],#ppGanttDialog[open] [data-gt-act="fit-all"]', 'Toggle Critical/Driving/Fit All or edit task',
          (s, e) => Boolean(dOpen('ppGanttDialog') || G.__ppGantt?.core?.state?.activeProjectId) && (gRev() > s.r || e?.type === 'gv')),
      ],
      () => ({ r: gRev() })),

    step('gantt_tools', '7·Gantt Tools', 'Loading Check, Flowchart & XML', 'Verify FTEs vs. Gantt weeks and round-trip MS Project .xml files.',
      () => { !dOpen('ppGanttDialog') && G.openProjectGanttModal?.('p_nova'); },
      [
        sub('Click Loading Check, Flowchart, or Import/Export MS Project', '#ppGanttDialog[open] [data-gt-act="loading-check"],#ppGanttDialog[open] [data-gt-act="open-flowchart"],#ppGanttDialog[open] [data-gt-act="open-xml"]', 'Try Loading Check, Flowchart, or MS Project XML',
          (_s, e) => Boolean($('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm')) || e?.type === 'gt'),
      ]),

    step('pbs', '8·PBS v2', 'Long-Lead Parts & -> Gantt', 'Long-lead procurement items sync into Gantt with Order Date (SNET).',
      () => { shut(); G.openProjectPbsModal?.('p_nova'); },
      [
        sub('Open [NVA] Project Nova PBS', 'button[data-pp-pbs-btn="p_nova"],#nav-projects', 'Click PBS on [NVA] Project Nova',
          (_s, e) => Boolean(dOpen('ppPbsV2Dialog') || G.__ppPbsV2?.core?.state?.activeProjectId || e?.type === 'pbs-commit')),
        sub('Inspect Pareto, edit Order Date/Lead Time, or push -> Gantt', '#ppPbsV2Dialog[open] [data-pbs-act="pareto"],#ppPbsV2Dialog[open] [data-pbs-act="add-root"]', 'Open Pareto, edit part, or push -> Gantt',
          (_s, e) => e?.type === 'pbs-commit' || e?.type === 'pi' || Boolean($id('ppPbsV2Dialog')?.querySelector?.('.pp-pbs-pareto,#ppPbsForm'))),
      ]),

    step('weekly_ops', '9·Weekly Ops', 'Weekly Cadence & Say-Do %', 'Track Last + This Week loading, rolled blockers & team Say-Do %.',
      tabGo('matrix', () => !G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(true)),
      [
        sub('Activate Weekly Ops preset (Last + This Week)', '#btnPresetWeeklyOps,#nav-matrix', 'Click Weekly Ops (Last + This Week)',
          () => Boolean(G.ppIsWeeklyOpsActive?.())),
        sub('Tick any weekly task checkbox or open Facilitator / Minutes', 'input[data-pp-task-cb],#btnWeeklyFacilitator', 'Tick a task checkbox or open Facilitator',
          (s) => Boolean(G.ppIsWeeklyOpsActive?.()) && (js(db()?.allocationTasks) !== s.t || Boolean($id('ppFacilitatorBar') || $id('ppMinutesDraft')))),
      ],
      () => ({ t: js(db()?.allocationTasks) })),

    step('health', '10·Health', 'Burn Radar & Cost Pareto', 'Surface overload alerts, budget burn & SWaP-C risk concentration.',
      () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); switchTab?.('health'); },
      [
        sub('Open the Health tab', '#nav-health', 'Click Health tab',
          () => U()?.activeTab === 'health'),
        sub('Switch to Delivery & Lead-Time or Budget & Pareto', '#healthSubnav-delivery,#healthSubnav-budget', 'Switch to Delivery or Budget & Pareto',
          (s) => U()?.activeTab === 'health' && U()?.healthSubTab !== s.sub),
      ],
      () => ({ sub: U()?.healthSubTab || 'capacity' })),

    step('setup', '11·Setup', 'Departments, People & Holidays', 'Manage team capacities, Owners/Leads directory & company shutdowns.',
      tabGo('data'),
      [
        sub('Open the Setup tab', '#nav-data', 'Click Setup tab',
          () => U()?.activeTab === 'data'),
        sub('Switch to People Directory or Units & Holidays Settings', '#subnav-people,#subnav-settings', 'Click People Directory or Settings',
          (s, e) => U()?.activeTab === 'data' && (U()?.dataSubTab !== s.dsub || e?.type === 'ds')),
      ],
      () => ({ dsub: U()?.dataSubTab || 'departments' })),

    step('export_sync', '12·Export & Sync', 'Vector PDF & Encrypted Sync', 'Zero cloud servers: AES-256-GCM sync via OneDrive/SharePoint/Drive.',
      () => { U()?.activeTab === 'sync' ? openExportPdfModal?.() : switchTab?.('sync'); },
      [
        sub('Visit Sync & Backup or open Export Vector PDF', '#nav-sync,[onclick*="openExportPdfModal"]', 'Open Sync & Backup or Export PDF',
          (s) => Boolean(U() && s.tab !== 'sync' && U().activeTab === 'sync') || Boolean($id('modalCard')?.textContent?.includes('PDF'))),
      ],
      () => ({ tab: U()?.activeTab })),
  ];

  function css() {
    if (!D()?.head || $id('ppWtS')) return;
    const s = D().createElement('style');
    s.id = 'ppWtS';
    s.textContent = '@keyframes wtPulse{0%,100%{box-shadow:0 0 0 4px rgba(13,148,136,.32)}50%{box-shadow:0 0 0 8px rgba(79,70,229,.22)}}.wt-sp{outline:2.5px solid #0d9488!important;outline-offset:2px;border-radius:6px;animation:wtPulse 1.5s infinite}#ppWtPin{position:fixed;left:0;top:0;margin:0;padding:.3rem .62rem;border:1.5px solid #14b8a6;border-radius:.55rem;background:#0f172a;color:#fff;font:700 11px/1.3 system-ui,sans-serif;box-shadow:0 8px 22px rgba(15,23,42,.35);pointer-events:none;z-index:100000;max-width:17.5rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#ppWtPin::backdrop{background:transparent;pointer-events:none}#ppWtPin::after{content:"";position:absolute;left:18px;bottom:-6px;border-width:6px 6px 0;border-style:solid;border-color:#0f172a transparent transparent}#ppWtPin.below::after{bottom:auto;top:-6px;border-width:0 6px 6px;border-color:transparent transparent #0f172a}#ppWalkthroughCard{position:fixed;inset:auto 1rem 1rem auto;margin:0;padding:0;width:min(94vw,24.5rem);z-index:99999;border-radius:.85rem;border:1px solid #99f6e4;background:#fff;color:#0f172a;box-shadow:0 16px 40px rgba(15,23,42,.28);font:12px/1.4 system-ui,sans-serif;overflow:hidden}#ppWalkthroughCard::backdrop{background:transparent;pointer-events:none}#ppWalkthroughCard.min{width:auto}.wt-h,.wt-f,.wt-r{display:flex;align-items:center;gap:.35rem;flex-wrap:wrap}.wt-h,.wt-f{justify-content:space-between}.wt-h{padding:.48rem .72rem;background:linear-gradient(135deg,#0f766e,#4f46e5);color:#fff;font-size:11.5px;font-weight:800}.wt-g{height:3px;background:#e2e8f0}.wt-g>div{height:100%;background:#14b8a6;transition:width .25s}.wt-b{padding:.62rem .75rem}.wt-st{list-style:none;margin:.42rem 0 0;padding:0;display:flex;flex-direction:column;gap:.26rem}.wt-li{display:flex;align-items:flex-start;gap:.38rem;padding:.28rem .45rem;border-radius:.45rem;font-size:11.5px;border:1px solid transparent;color:#64748b}.wt-li.cur{background:#f0fdfa;border-color:#5eead4;color:#0f172a;font-weight:700}.wt-li.ok{color:#059669}.wt-t{margin-top:.4rem;padding:.3rem .45rem;border-radius:.45rem;background:#f8fafc;color:#475569;font-size:11px;border:1px solid #e2e8f0}.wt-ok{margin-top:.38rem;padding:.28rem .45rem;border-radius:.45rem;background:#d1fae5;color:#065f46;font-weight:700;font-size:11px}.wt-map{max-height:11.5rem;overflow-y:auto;margin:.4rem 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.28rem}.wt-mp{text-align:left;padding:.25rem .4rem;border-radius:.4rem;border:1px solid #e2e8f0;background:#f8fafc;color:#334155;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wt-mp.cur{border-color:#0d9488;background:#ccfbf1;color:#0f766e}.wt-f{padding:.4rem .72rem;border-top:1px solid #e2e8f0;background:#f8fafc}.wt-k{padding:.22rem .5rem;border-radius:.42rem;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:11px;font-weight:700;cursor:pointer}.wt-x{padding:1px 6px}.wt-k:disabled{opacity:.4}.wt-p{background:#0d9488;border-color:#0d9488;color:#fff}html.dark #ppWalkthroughCard{background:#0f172a;color:#e2e8f0;border-color:#115e59}html.dark .wt-li.cur{background:rgba(13,148,136,.2);border-color:#14b8a6;color:#f8fafc}html.dark .wt-t,html.dark .wt-f,html.dark .wt-mp{background:#1e293b;color:#cbd5e1;border-color:#334155}html.dark .wt-k{background:#0f172a;color:#e2e8f0;border-color:#475569}';
    D().head.appendChild(s);
  }

  function evalSubs(sObj, snap, ev) {
    const subs = sObj?.subs || [];
    let activeIdx = subs.length;
    const states = subs.map((sb, i) => {
      let d = false;
      try { d = Boolean(sb.done(snap || {}, ev)); } catch (_e) {}
      if (!d && activeIdx === subs.length) activeIdx = i;
      return d;
    });
    const allDone = subs.length > 0 && states.every(Boolean);
    const curSub = subs[Math.min(activeIdx, Math.max(0, subs.length - 1))] || null;
    return { activeIdx: allDone ? subs.length - 1 : activeIdx, states, allDone, curSub };
  }

  function topPop(el, keyName) {
    if (!el?.showPopover || !D()) return;
    const k = Array.from(D().querySelectorAll('dialog[open]')).map(d => d.id || 'd').join(',') + (isModalOpen?.() ? ':m' : '');
    if (st[keyName] !== k || !el.matches?.(':popover-open')) {
      st[keyName] = k;
      try { el.matches?.(':popover-open') && el.hidePopover(); el.showPopover(); } catch (_e) {}
    }
  }

  function hidePin() {
    const p = $id('ppWtPin');
    if (p) { try { p.hidePopover?.(); } catch (_e) {} p.remove(); }
  }

  function placePin(el, text) {
    if (!el || !text || !D()?.body || typeof el.getBoundingClientRect !== 'function') { hidePin(); return; }
    const rect = el.getBoundingClientRect();
    if (!rect || (rect.width <= 0 && rect.height <= 0)) { hidePin(); return; }
    let pin = $id('ppWtPin');
    if (!pin) {
      pin = D().createElement('div');
      pin.id = 'ppWtPin';
      pin.setAttribute('aria-hidden', 'true');
      pin.showPopover && pin.setAttribute('popover', 'manual');
      D().body.appendChild(pin);
    }
    pin.textContent = text;
    topPop(pin, 'pinDlg');
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const pw = Math.min(280, pin.offsetWidth || 210), ph = pin.offsetHeight || 28;
    const below = rect.top < ph + 18 && rect.bottom + ph + 18 < vh;
    const left = Math.max(8, Math.min(vw - pw - 8, rect.left + Math.min(rect.width / 2, 48) - 24));
    const top = below ? Math.min(vh - ph - 8, rect.bottom + 8) : Math.max(8, rect.top - ph - 8);
    pin.classList.toggle('below', below);
    pin.style.left = `${Math.round(left)}px`;
    pin.style.top = `${Math.round(top)}px`;
  }

  const clrSp = () => { spotEl?.classList?.remove?.('wt-sp'); spotEl = null; hidePin(); };

  function setSp(curSub) {
    spotEl?.classList?.remove?.('wt-sp');
    spotEl = null;
    if (!st.active || st.minimized || st.finished || !D()) { hidePin(); lastScrolled = null; return; }
    const targetSub = curSub || evalSubs(STEPS[st.idx], st.snap || {}, lastEv).curSub;
    for (const r of (targetSub?.spot || '').split(',')) {
      const el = r.trim() ? $(r.trim()) : null;
      if (el?.classList && !(el.offsetParent === null && getComputedStyle?.(el)?.display === 'none')) {
        el.classList.add('wt-sp');
        spotEl = el;
        if (lastScrolled !== el && typeof el.scrollIntoView === 'function') {
          lastScrolled = el;
          try { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); } catch (_e) {}
        }
        placePin(el, targetSub.pin);
        return;
      }
    }
    hidePin();
  }

  const B = (a, l, c = '', d = false) => `<button type="button" class="wt-k ${c}" data-wt-act="${a}"${d ? ' disabled' : ''}>${l}</button>`;
  const H = (h, bd, ft) => `<div class="wt-h">${h}</div><div class="wt-g"><div style="width:${st.finished ? 100 : Math.round(((st.idx + (st.advancing ? 1 : 0)) / STEPS.length) * 100)}%"></div></div><div class="wt-b">${bd}</div><div class="wt-f">${ft}</div>`;

  function draw(subEval) {
    if (!D()?.body) return;
    let c = $id('ppWalkthroughCard');
    if (!st.active) { if (c) { try { c.hidePopover?.(); } catch (_e) {} c.remove(); } hidePin(); return; }
    css();
    if (!c) { c = D().createElement('aside'); c.id = 'ppWalkthroughCard'; c.setAttribute('aria-label', 'Guided Demo Walkthrough'); c.showPopover && c.setAttribute('popover', 'manual'); D().body.appendChild(c); }
    c.classList.toggle('min', st.minimized);
    const total = STEPS.length, s = STEPS[st.idx], xBtn = B('close', '&times;', 'wt-x');
    const evRes = subEval || evalSubs(s, st.snap || {}, lastEv);
    st.subIdx = evRes.activeIdx;

    if (st.minimized) {
      c.innerHTML = `<div class="wt-h" style="cursor:pointer" data-wt-act="min"><span>Tour ${st.finished ? 'Done' : `${st.idx + 1}/${total}`} · Expand</span>${xBtn}</div>`;
    } else if (st.finished) {
      c.innerHTML = H(`<span>Walkthrough Complete!</span>${xBtn}`,
        `<strong>Completed ${st.completed.size}/${total} guided missions!</strong><p style="margin:.25rem 0 0">You walked through Roadmap, Undo, Bottlenecks, Portfolio, Milestones, Gantt, XML, PBS, Weekly Ops, Health, Setup &amp; Sync.</p><div class="wt-r" style="margin-top:.5rem">${B('reset', 'Reset Demo', 'wt-p')}${B('setup', 'Open Setup')}${B('showcase', 'Showcase')}</div>`,
        `<span>Isolated Demo DB</span>${B('close', 'Finish')}`);
    } else {
      const mapHtml = st.mapOpen ? `<div class="wt-map">${STEPS.map((sp, i) => `<button type="button" class="wt-mp ${i === st.idx ? 'cur' : ''}" data-wt-jump="${i}">${st.completed.has(sp.id) ? '&#10003;' : (i === st.idx ? '&#9654;' : `${i + 1}.`)} ${esc(sp.title)}</button>`).join('')}</div>` : '';
      const listHtml = `<ul class="wt-st">${s.subs.map((sb, i) => {
        const done = evRes.states[i] || st.advancing, isCur = !done && i === evRes.activeIdx;
        return `<li class="wt-li ${done ? 'ok' : (isCur ? 'cur' : '')}"><span>${done ? '&#10003;' : (isCur ? '&#9654;' : '&#9675;')}</span><span>${esc(sb.label)}</span></li>`;
      }).join('')}</ul>`;
      c.innerHTML = H(
        `<span>Demo · ${esc(s.b)} (${st.idx + 1}/${total})</span><div class="wt-r">${B('map', st.mapOpen ? 'Hide Map' : 'Map', 'wt-x')}${B('min', '&minus;', 'wt-x')}${xBtn}</div>`,
        `<strong>${esc(s.title)}</strong>${mapHtml}${listHtml}<div class="wt-t"><strong>Why:</strong> ${esc(s.tip)}</div>${st.advancing ? '<div class="wt-ok">&#10003; Step completed! Advancing...</div>' : ''}`,
        `<div class="wt-r">${B('prev', '&larr; Back', '', !st.idx)}${B('skip', 'Skip &rarr;')}</div>${B('go', st.idx ? 'Go There' : 'Focus Target', 'wt-p')}`
      );
    }
    topPop(c, 'dlg');
    if (!c.__wt) {
      c.__wt = true;
      const acts = {
        close: stopDemoWalkthrough,
        min: () => { st.minimized = !st.minimized; draw(); },
        map: () => { st.mapOpen = !st.mapOpen; draw(); },
        prev: () => goStep(st.idx - 1, true),
        skip: () => adv(false),
        go: () => { STEPS[st.idx]?.go?.(); draw(); },
        reset: () => startDemoWalkthrough({ reset: true }),
        setup: () => { stopDemoWalkthrough(); U()?.demoMode && toggleDemoMode?.(); switchTab?.('data'); },
        showcase: () => { stopDemoWalkthrough(); G.openLandingShowcase?.(false); },
      };
      c.addEventListener('click', (e) => {
        const jEl = e.target?.closest?.('[data-wt-jump]');
        if (jEl) { st.mapOpen = false; goStep(Number(jEl.getAttribute('data-wt-jump')), true); return; }
        acts[e.target?.closest?.('[data-wt-act]')?.getAttribute('data-wt-act')]?.();
      });
    }
    setSp(evRes.curSub);
  }

  function goStep(i, nav) {
    if (!st.active) return;
    st.idx = Math.max(0, Math.min(STEPS.length - 1, i));
    st.subIdx = 0; st.finished = st.advancing = false; lastEv = null; lastScrolled = null;
    if (nav) { try { STEPS[st.idx]?.go?.(); } catch (_e) {} }
    st.snap = STEPS[st.idx]?.sn ? STEPS[st.idx].sn() : {};
    draw();
  }

  function adv(done) {
    if (!st.active || st.finished) return;
    done && st.completed.add(STEPS[st.idx].id);
    if (st.idx >= STEPS.length - 1) { st.finished = true; st.advancing = false; clrSp(); draw(); return; }
    goStep(st.idx + 1, false);
  }

  function evaluate(ev) {
    if (!st.active) return false;
    if (locked() || (U() && !U().demoMode)) { stopDemoWalkthrough(); return false; }
    topPop($id('ppWalkthroughCard'), 'dlg');
    if (st.finished || st.advancing) return false;
    const s = STEPS[st.idx], sig = ev || lastEv;
    lastEv = null;
    const evRes = evalSubs(s, st.snap || {}, sig);
    if (!evRes.allDone) {
      if (evRes.activeIdx !== st.subIdx) draw(evRes);
      else setSp(evRes.curSub);
      return false;
    }
    st.completed.add(s.id);
    if (G.__PP_TEST_MODE__) { adv(true); return true; }
    st.advancing = true;
    draw(evRes);
    setTimeout(() => st.active && st.advancing && adv(true), 700);
    return true;
  }

  function wire() {
    if (st.hooks) return;
    st.hooks = true;
    const emit = (t, d) => st.active && evaluate((lastEv = { type: t, data: d }));
    G.ppHooks?.on && (
      G.ppHooks.on('history:changed', (d) => emit(d?.action === 'undo' ? 'undo' : 'h', d)),
      G.ppHooks.on('afterPbsCommit', (d) => emit('pbs-commit', d)),
      ['matrix:rendered', 'projects:rendered', 'afterRenderHealth', 'afterRenderAll'].forEach((n) => G.ppHooks.on(n, () => evaluate()))
    );
    D()?.addEventListener?.('click', (e) => {
      if (!st.active) return;
      const t = e.target;
      if (t?.closest?.('#ppWalkthroughCard')) return;
      const g = t?.closest?.('[data-gt-act]')?.getAttribute('data-gt-act'), p = t?.closest?.('[data-pbs-act]')?.getAttribute('data-pbs-act');
      if (/^(toggle-crit|toggle-driving|fit-all|edit-selected|edit-task)$/.test(g || '')) lastEv = { type: 'gv' };
      else if (/^(export-xml|open-xml|loading-check|open-flowchart)$/.test(g || '')) lastEv = { type: 'gt' };
      if (/^(pareto|add-root|view-change|push-gantt)$/.test(p || '')) lastEv = { type: 'pi' };
      if (t?.closest?.('[onclick*="openBottleneckResolverModal"]')) lastEv = { type: 'b' };
      if (t?.closest?.('#milestonesStatusFilterPills')) lastEv = { type: 'ms' };
      if (t?.closest?.('#subnav-people,#subnav-settings,#subnav-departments')) lastEv = { type: 'ds' };
      setTimeout(() => evaluate(), 40);
    }, true);
    const repo = () => { if (st.active && spotEl) placePin(spotEl, evalSubs(STEPS[st.idx], st.snap || {}, null).curSub?.pin); };
    D()?.addEventListener?.('scroll', repo, true);
    G.addEventListener?.('resize', repo);
  }

  function startDemoWalkthrough(opts = {}) {
    if (locked()) return false;
    if (typeof ppIsStandardUser === 'function' && ppIsStandardUser()) { showToast?.('Disabled for Standard Users.', 'info'); return false; }
    try { G.isLandingShowcaseOpen?.() && G.dismissLandingShowcase?.({ markWelcomeSeen: true, skipRender: true }); } catch (_e) {}
    try { isModalOpen?.() && closeModal?.(); } catch (_e) {}
    if (U() && !U().demoMode) toggleDemoMode?.();
    if (opts.reset && typeof createSampleDemoDB === 'function') {
      demoDB = createSampleDemoDB();
      try { G.ppResetDemoGanttCache?.(); G.ppResetDemoPbsCache?.(); } catch (_e) {}
    }
    shut();
    if (U()) { U().axis = 'department'; U().timeUnit = 'month'; }
    try { switchTab?.('matrix'); } catch (_e) {}
    wire();
    st.active = true; st.finished = st.minimized = st.advancing = st.mapOpen = false;
    st.completed = new Set(); st.dlg = ''; st.pinDlg = ''; lastScrolled = null;
    goStep(Number(opts.stepIndex) || 0, false);
    if (!st.timer && !G.__PP_TEST_MODE__ && typeof setInterval === 'function') st.timer = setInterval(() => evaluate(), 450);
    return true;
  }

  function stopDemoWalkthrough() {
    st.active = st.advancing = false;
    if (st.timer) { clearInterval(st.timer); st.timer = 0; }
    clrSp(); draw();
  }

  G.startDemoWalkthrough = startDemoWalkthrough;
  G.stopDemoWalkthrough = stopDemoWalkthrough;
  if (G.__PP_TEST_MODE__) {
    G.__ppWalkthroughTestApi = {
      start: startDemoWalkthrough, stop: stopDemoWalkthrough,
      getState: () => ({ active: st.active, idx: st.idx, subIdx: st.subIdx, finished: st.finished, minimized: st.minimized, completed: Array.from(st.completed) }),
      getSteps: () => STEPS.map(s => ({ id: s.id, title: s.title, subCount: s.subs.length })),
      getActiveInstruction: () => {
        if (!st.active) return null;
        const s = STEPS[st.idx], res = evalSubs(s, st.snap || {}, lastEv);
        return { stepId: s.id, subIndex: res.activeIdx, subLabel: res.curSub?.label || '', spot: res.curSub?.spot || '', pin: res.curSub?.pin || '' };
      },
      goStep: (i) => goStep(i, true),
      goCurrent: () => { STEPS[st.idx]?.go?.(); draw(); },
      skip: () => adv(false),
      prev: () => goStep(Math.max(0, st.idx - 1), true),
      evaluate,
    };
  }
})();

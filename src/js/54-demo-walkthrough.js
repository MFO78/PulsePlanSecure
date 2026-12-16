/* 54. 14-Step Interactive Role-Based Story Walkthrough */
(function ppDemoWalkthroughModule() {
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const G = globalThis, U = () => (typeof ui !== 'undefined' ? ui : null), D = () => (typeof document !== 'undefined' ? document : null);
  const $ = (s) => D()?.querySelector(s) || null, $id = (id) => D()?.getElementById(id) || null, js = (v) => JSON.stringify(v || {});
  const db = () => (typeof getActiveDB === 'function' ? getActiveDB() : (typeof demoDB !== 'undefined' ? demoDB : null));
  const locked = () => typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
  const isMob = () => (typeof ppIsSmallMobileScreen === 'function' && ppIsSmallMobileScreen()) || (typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth < 768);
  const rs = (v) => (typeof v === 'function' ? String(v() || '') : String(v || ''));
  const undoN = () => { try { return _undoStack.length; } catch (_e) { return 0; } };
  const dOpen = (id) => Boolean($id(id)?.hasAttribute?.('open'));
  const pOpen = () => ($id('ppPbsDialog') ? dOpen('ppPbsDialog') : Boolean(G.__ppPbsV2?.core?.state?.activeProjectId));
  const gOpen = () => ($id('ppGanttDialog') ? dOpen('ppGanttDialog') : Boolean(G.__ppGantt?.core?.state?.activeProjectId));
  const gRev = () => G.__ppGantt?.core?.state?.activeDoc?.meta?.revision || G.__ppGantt?.core?.getCache?.()?.p_nova?.meta?.revision || 0;
  const pRev = () => G.__ppPbsV2?.core?.state?.activeDoc?.meta?.revision || G.__ppPbsV2?.core?.getCache?.()?.p_nova?.meta?.revision || 0;
  const tStat = () => { const a = db()?.allocationTasks || []; return { n: a.length, d: a.filter(t => t && t.done).length }; };
  const facOn = () => Boolean($id('ppWeeklyFacilitatorBar') || U()?.weeklyFacilitatorMode);
  const facD = () => U()?.filterDept || $id('ppFacilitatorDeptSelect')?.value || '';
  const pbsGN = () => {
    const seen = new Set(); let n = 0;
    const add = (d) => (d?.tasks || []).forEach((t) => { if (t && (t.pbsItemId || t.externalSource === 'pbs') && !seen.has(t.id)) { seen.add(t.id); n++; } });
    try { const c = G.__ppGantt?.core?.getCache?.(); c && Object.values(c).forEach(add); } catch (_e) {}
    try { add(G.__ppGantt?.core?.state?.activeDoc); } catch (_e) {}
    return n;
  };
  const shut = () => { try { isModalOpen?.() && closeModal?.(); } catch (_e) {} try { G.__ppGantt?.ui?.close?.(); } catch (_e) {} try { $id('ppPbsDialog')?.close?.(); } catch (_e) {} };
  const st = { active: false, idx: 0, subIdx: 0, subDone: [], mapOpen: false, completed: new Set(), minimized: false, finished: false, snap: null, advancing: false, timer: 0, advTimer: 0, hooks: false, renderKey: '' };
  let spotEl = null, lSc = null, lastEv = null, dlgObs = null, oTg = null, sEv = false;
  const tabGo = (t, fn) => () => { shut(); switchTab?.(t); fn?.(); };
  const prjGo = (s, fid) => tabGo('projects', () => { G.switchProjectsSubTab?.(s); fid && setTimeout(() => $id(fid)?.focus?.(), 30); });
  const sub = (label, spot, pin, done, o) => ({ label, spot, pin, done, gate: Boolean(o?.gate) });
  const step = (id, b, role, title, story, what, tip, go, subs, sn) => ({ id, b, role, title, story, what, tip, go, subs, sn });
  const tabIs = (t) => U()?.activeTab === t;
  const inPrj = (s) => tabIs('projects') && U()?.projectsSubTab === s;
  const clsSel = '#modalCard button[onclick*="closeModal"]';
  const gtSel = (a) => '#ppGanttDialog[open] [data-gt-act="' + a + '"]';
  const pbsSel = (s) => '#ppPbsDialog[open] ' + s;

  const STEPS = [
    step('portfolio', '1·Portfolio', 'PM', 'Locate [NVA] Project Nova',
      'Act 1 (Project Manager): You are the PM for [NVA] Project Nova preparing for next week\'s review. Find Nova first.',
      'Open Projects and search "Nova" (or filter by status) to inspect its owner, budget burn & live PBS/Gantt counters.',
      'Portfolio Hub keeps row alignment steady across filters and shows which projects already have local Gantt/PBS plans (locking MSP import once Gantt drives).',
      prjGo('portfolio', 'projectsSearchInput'), [
        sub('Open the Projects tab', '#nav-projects', 'Click Projects tab', () => tabIs('projects')),
        sub('Search "Nova" or click a Status pill', '#projectsSearchInput,#projectsStatusFilterPills button', 'Type "Nova" or pick Status',
          () => Boolean(tabIs('projects') && (String(U().projectsSearch || '').trim() || (U().projectsStatusFilter && U().projectsStatusFilter !== 'all'))), { gate: true }),
      ]),
    step('milestones', '2·Milestones', 'PM', 'Check Delivery Gates & Slippage',
      'Still as PM: before modifying Project Nova\'s hardware tree, verify upcoming delivery dates & baseline slippage.',
      'Switch to Milestones & MSP and filter via Search or Status pills to inspect Nova\'s upcoming programme gates.',
      'Linked milestones bridge PBS hardware procurement ETAs and CPM Gantt schedules into programme-wide slip alerts.',
      prjGo('milestones', 'milestonesSearchInput'), [
        sub('Switch to Milestones & MSP', '#projSubnav-milestones,#nav-projects', 'Click Milestones & MSP', () => inPrj('milestones')),
        sub('Filter via Search or Status', '#milestonesSearchInput,#milestonesStatusFilterPills button', 'Search or filter milestones',
          (_s, e) => inPrj('milestones') && (String(U()?.milestonesSearch || '').trim() !== '' || (U()?.milestonesStatusFilter && U().milestonesStatusFilter !== 'all') || e?.type === 'ms'), { gate: true }),
      ]),
    step('pbs', '3·PBS v2', 'PM', 'Update Nova PBS, Procurement & Pareto',
      'Still as PM: return to Portfolio to update [NVA] Project Nova\'s Product Breakdown Structure with latest long-lead hardware updates.',
      'Switch back to Portfolio, open Nova PBS, show Procurement columns (Order Date & Lead Time), edit & save a row, check Pareto, then Close PBS.',
      'PBS prevents Cost/Mass/Power double-counting across parent assemblies and feeds Order Dates + Lead Times into Executive Health radar.',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; prjGo('portfolio')(); G.openProjectPbsModal?.('p_nova'); }, [
        sub('Switch back to Projects -> Portfolio', '#projSubnav-portfolio,#nav-projects', 'Click Portfolio sub-tab', () => inPrj('portfolio') || pOpen()),
        sub('Click PBS on [NVA] Project Nova', 'button[data-pp-pbs-btn="p_nova"]', 'Click PBS on [NVA] Project Nova', (_s, e) => pOpen() || e?.type === 'pbs-commit', { gate: true }),
        sub('Show Procurement columns (Order/Lead)', pbsSel('[data-pbs-col-group="proc"]'), 'Click + Procurement',
          (_s, e) => e?.type === 'pbs-proc' || Boolean($(pbsSel('[data-pbs-col-group="proc"][aria-pressed="true"]'))), { gate: true }),
        sub('Edit any PBS row & click Save Changes',
          () => ($id('ppPbsItemForm') ? '#ppPbsItemForm button[type="submit"]' : pbsSel('[data-pbs-edit]')),
          () => ($id('ppPbsItemForm') ? 'Adjust field & Save Changes' : 'Click Edit on a PBS row'),
          (s, e) => e?.type === 'pbs-commit' || pRev() > s.r, { gate: true }),
        sub('Click Pareto to inspect 80/20 Cost & Mass', pbsSel('#ppPbsParetoBtn'), 'Click Pareto',
          (_s, e) => e?.type === 'pbs-pareto' || Boolean($(pbsSel('#ppPbsParetoPanel'))), { gate: true }),
        sub('Click Close to exit PBS & return to Portfolio', pbsSel('#ppPbsCloseBtn'), 'Click Close to exit PBS', (_s, e) => !pOpen() || e?.type === 'pbs-close', { gate: true }),
      ], () => ({ r: pRev() })),
    step('gantt', '4·CPM Gantt', 'PM', 'Review Nova Gantt & Critical Path',
      'Next as PM: review Project Nova\'s schedule after your PBS updates and verify critical & pinned driving chains.',
      'Open [NVA] Project Nova\'s Gantt and toggle Critical Path, Driving Path, or Fit All to inspect schedule constraints.',
      'Critical Path highlights zero-float chains in rose, while Driving Path exposes upstream work driving pinned milestones.',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; prjGo('portfolio')(); G.openProjectGanttModal?.('p_nova'); }, [
        sub('Open Gantt on [NVA] Nova', () => (!tabIs('projects') ? '#nav-projects' : (!inPrj('portfolio') ? '#projSubnav-portfolio' : 'button[data-pp-gantt-btn="p_nova"]')),
          'Click Gantt on [NVA] Nova', gOpen),
        sub('Toggle Critical, Driving, or Fit All', `${gtSel('toggle-crit')},${gtSel('toggle-driving')},${gtSel('fit-all')}`,
          'Click Critical, Driving, or Fit All', (s, e) => gOpen() && (gRev() > s.r || e?.type === 'gt-view'), { gate: true }),
      ], () => ({ r: gRev() })),
    step('gantt_loading', '5·Loading Check', 'PM', 'Spot 0-FTE Gaps & Warn Dept Lead',
      'Still in Gantt: cross-check scheduled tasks against allocated FTEs—you notice weeks with 0 Engineering FTE planned!',
      'Run Loading Check (or Flowchart / MS Project XML), review any uncovered weeks, close the popup & close Gantt so you can alert the Engineering Lead.',
      'Loading Check catches resourcing blind spots early—where Gantt tasks exist on paper but nobody is allocated on the Roadmap.',
      () => { if (!gOpen()) { prjGo('portfolio')(); G.openProjectGanttModal?.('p_nova'); } }, [
        sub('Click Loading Check (or Flowchart/XML)', `${gtSel('loading-check')},${gtSel('open-flowchart')},${gtSel('open-xml')}`,
          'Click Loading Check to spot gaps', (_s, e) => Boolean($('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm')) || e?.type === 'gt-load' || e?.type === 'gt-tool'),
        sub('Review 0-FTE gaps & close the dialog', '[data-pp-gap-modal="1"] button[onclick="closeModal()"],[data-gt-act="close-overlay"]',
          'Close Loading Check dialog', () => !$('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm'), { gate: true }),
        sub('Click x on Gantt so you can alert Dept Lead', '#ppGanttCloseBtn', 'Click x to Close Gantt', (_s, e) => !gOpen() || e?.type === 'gt-close', { gate: true }),
      ]),
    step('roadmap_fte', '6·Roadmap FTE', 'Dept Lead', 'Assign Engineering FTE on Roadmap',
      'Act 2 (Engineering Dept Lead): After the PM\'s heads-up, you switch to the Roadmap to book Engineering FTE on those uncovered periods.',
      'Go to Roadmap Matrix, click a project card (avoiding task checkboxes inside it!), adjust the FTE number & click Save Update.',
      'Editing FTE updates department utilisation %, project cost burn & red/amber capacity headers immediately across all views.',
      tabGo('matrix', () => { if (U()) { U().axis = 'department'; U().timeUnit = 'month'; renderAll?.(); } }), [
        sub('Go to the Roadmap Matrix tab', '#nav-matrix', 'Click Roadmap tab', () => tabIs('matrix')),
        sub('Click a project card to open Allocation Editor', '#matrixWrapper td[data-kb-dept="d_eng"] [onclick*="openAllocationModal"],#matrixWrapper [onclick*="openAllocationModal"]',
          'Click project card (not checkbox)', (s) => Boolean($id('modalCard')?.querySelector?.('[data-pp-alloc-modal="1"]')) || js(db()?.allocations) !== s.a, { gate: true }),
        sub('Change FTE & click Save Update',
          () => (($id('mAllocOptionalManpower') && !$id('mAllocOptionalManpower').open) ? '#mAllocOptionalManpower summary' : '#mAllocValue,#mAllocSaveBtn'),
          () => (($id('mAllocOptionalManpower') && !$id('mAllocOptionalManpower').open) ? 'Expand Allocate Manpower' : 'Adjust FTE & Save Update'),
          (s) => js(db()?.allocations) !== s.a, { gate: true }),
      ], () => ({ a: js(db()?.allocations) })),
    step('undo', '7·Undo', 'Dept Lead', 'Test Lossless Undo (Ctrl+Z)',
      'Still as Engineering Lead: oops—wrong month or FTE number? Test PulsePlanSecure\'s lossless rollback.',
      'Click Undo in the toolbar (or press Ctrl+Z) to restore the exact prior allocation.',
      'Global Undo/Redo covers Roadmap edits, weekly tasks, milestones, Gantt bars & PBS—even inside open dialogs.',
      tabGo('matrix'), [sub('Click Undo (or press Ctrl+Z)', '#btnUndo', 'Click Undo (or Ctrl+Z)', (s, e) => e?.type === 'undo' || (s.n > 0 && undoN() < s.n))],
      () => ({ n: undoN() })),
    step('scenarios', '8·Bottlenecks', 'Dept Lead', 'Fix Overloads & Toggle Pipeline',
      'Still as Dept Lead: spot a red overload week? Check whether cutting low-priority load or excluding tentative Pipeline bids cures it.',
      'Click a red "Fix" badge for Bottleneck Resolver, close it, open Filters & Display, then toggle "Pipeline: ON/OFF".',
      'Separating Committed vs. Pipeline bids lets leadership see true baseline demand before staffing tentative proposals (Live mode also adds What-If Sandbox).',
      tabGo('matrix', () => { const b = $('[onclick*="openBottleneckResolverModal"]'); if (b?.click) b.click(); else { const dr = $id('matrixSettingsDrawer'); if (dr && dr.classList.contains('hidden')) G.toggleMatrixSettingsDrawer?.(); } }), [
        sub('Click a red "Fix" badge for Bottleneck Resolver', '[onclick*="openBottleneckResolverModal"]', 'Click Fix on an overloaded week',
          (_s, e) => Boolean($id('modalCard')?.textContent?.includes('Bottleneck')) || e?.type === 'b'),
        sub('Close dialog & open Filters & Display', () => (isModalOpen?.() ? clsSel : '#matrixSettingsToggleBtn'),
          () => (isModalOpen?.() ? 'Close Bottleneck dialog' : 'Click Filters & Display'),
          (s) => !isModalOpen?.() && (Boolean($id('matrixSettingsDrawer') && !$id('matrixSettingsDrawer').classList.contains('hidden')) || Boolean(U() && Boolean(U().includeTentative) !== s.t)), { gate: true }),
        sub('Toggle "Pipeline: ON/OFF" inside Filters & Display', '#tentativeToggleBtn', 'Click Pipeline: ON/OFF',
          (s) => Boolean(U() && Boolean(U().includeTentative) !== s.t), { gate: true }),
      ], () => ({ t: Boolean(U()?.includeTentative) })),
    step('weekly_prep', '9·Weekly Prep', 'Dept Lead', 'Pre-Monday Prep: Add & Tick Tasks',
      'Friday/Monday morning prep (Dept Lead): before the weekly review meeting, add your team\'s weekly deliverables and update task progress.',
      'Close filters/popups if open, click Weekly Ops (Last + This Week), click "+ Task" on any card to add a task, then tick a checkbox.',
      'Weekly Ops locks the grid onto Last Week vs. This Week, auto-rolling missed items forward and computing honest team Say-Do %.',
      tabGo('matrix', () => { !G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(true); }), [
        sub('Close popups & click Weekly Ops (Last + This Week)', () => (isModalOpen?.() ? clsSel : '#btnPresetWeeklyOps,#nav-matrix'),
          () => (isModalOpen?.() ? 'Close popup first' : 'Click Weekly Ops'), () => !isModalOpen?.() && Boolean(G.ppIsWeeklyOpsActive?.())),
        sub('Click "+ Task", type deliverable & press Enter', () => ($('.pp-task-quick-input') ? '.pp-task-quick-input,.pp-task-quick-save' : '#matrixWrapper .pp-task-add-btn'),
          () => ($('.pp-task-quick-input') ? 'Type task & press Enter' : 'Click + Task on a card'), (s) => tStat().n > s.n, { gate: true }),
        sub('Tick any weekly task checkbox', '#matrixWrapper input.pp-task-cb', 'Tick a task checkbox', (s) => tStat().d !== s.d, { gate: true }),
      ], () => tStat()),
    step('facilitator', '10·Monday Sync', 'Facilitator', 'Facilitate Meeting & Minutes',
      'Act 3 (Monday Meeting Facilitator): Teams are gathered for the weekly standup! Switch from Weekly Ops into Facilitate focus mode to walk department by department.',
      'First click "Exit Weekly Ops" to restore the main toolbar, click "Facilitate", step through teams with "Next >", then click "Minutes".',
      'Focus Mode spotlights one department at a time with load KPIs, Say-Do % & blockers, then builds grouped Markdown minutes in one click.',
      tabGo('matrix', () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); !facOn() && G.ppToggleWeeklyFacilitator?.(true); }), [
        sub('Click "Exit Weekly Ops" to restore toolbar', '#ppWeeklyOpsFocusBar button[onclick*="ppToggleWeeklyOps(false)"]', 'Click Exit Weekly Ops first',
          () => !U()?.weeklyOpsFocusMode || facOn()),
        sub('Click "Facilitate" to launch Focus Mode', '#btnWeeklyFacilitator', 'Click Facilitate',
          (s) => { if (!facOn()) return false; if (!s.fOn) { s.fOn = true; s.fd = facD(); } return true; }, { gate: true }),
        sub('Click "Next >" to review the next department', '#ppWeeklyFacilitatorBar button[onclick*="ppStepFacilitatorDept(1)"]', 'Click Next > department',
          (s, e) => e?.type === 'fac-next' || (facOn() && facD() !== s.fd), { gate: true }),
        sub('Click "Minutes" to edit & copy notes', '#ppWeeklyFacilitatorBar button[onclick*="ppCopyWeeklyMeetingMinutes"]', 'Click Minutes to open draft',
          (_s, e) => e?.type === 'fac-min' || Boolean($id('ppWeeklyMinutesText') || $id('modalCard')?.textContent?.includes('Minutes')), { gate: true }),
      ], () => ({ fOn: facOn(), fd: facD() })),
    step('health_audit', '11·Health & Audit', 'Executive', 'Inspect Pareto & Audit Trail',
      'Act 4 (Executive / Director): After the meeting, review portfolio cost Pareto, baseline variance & audit logs.',
      'Close Minutes, click "Exit Focus" to restore top navigation, open Health & Audit, and click Budget & Drivers or Baselines & Audit.',
      'Executives get 80/20 burn Pareto charts, frozen baseline comparisons & a full timestamped audit trail without cluttering daily planning.',
      () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); facOn() && G.ppToggleWeeklyFacilitator?.(false); tabGo('health', () => G.switchHealthSubTab?.('capacity'))(); }, [
        sub('Close Minutes & click "Exit Focus" to restore nav', () => (isModalOpen?.() ? clsSel : '#ppWeeklyFacilitatorBar button[onclick*="ppToggleWeeklyFacilitator(false)"]'),
          () => (isModalOpen?.() ? 'Close Minutes dialog first' : 'Click Exit Focus'), () => !isModalOpen?.() && !facOn()),
        sub('Open the Health & Audit tab', '#nav-health', 'Click Health & Audit', () => tabIs('health'), { gate: true }),
        sub('Click Budget & Drivers or Baselines & Audit', '#healthSubnav-budget,#healthSubnav-evolution', 'Click Budget or Baselines & Audit',
          (_s, e) => tabIs('health') && (U()?.healthSubTab === 'budget' || U()?.healthSubTab === 'evolution' || e?.type === 'hlt-aud'), { gate: true }),
      ]),
    step('health_push', '12·PBS -> Gantt', 'Executive', 'Spot Risk & Push PBS -> Gantt',
      'Still as Executive: open Delivery & Schedule in Health—you spot Nova long-lead parts threatening Milestone 1 and push procurement straight onto Nova\'s Gantt!',
      'Click Delivery & Schedule, review ETA vs. Milestone dates, and click "-> Gantt" on any long-lead PBS row.',
      'One click closes the loop between engineering BOM and schedule by creating a Gantt procurement task linked FS to its milestone.',
      () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); facOn() && G.ppToggleWeeklyFacilitator?.(false); tabGo('health', () => G.switchHealthSubTab?.('delivery'))(); }, [
        sub('Click Delivery & Schedule sub-tab', '#healthSubnav-delivery,#nav-health', 'Click Delivery & Schedule', () => tabIs('health') && U()?.healthSubTab === 'delivery'),
        sub('Click "-> Gantt" on a long-lead PBS row', '#ppHealthPbsLeadCard button[data-hlt-push-gantt]', 'Click -> Gantt to push task',
          (s, e) => tabIs('health') && U()?.healthSubTab === 'delivery' && (e?.type === 'hlt-push' || pbsGN() > s.pg), { gate: true }),
      ], () => ({ pg: pbsGN() })),
    step('setup', '13·Setup', 'Admin', 'Configure Teams, People & Holidays',
      'Act 5 (Workspace Admin): Finally, inspect where teams, rates, company shutdowns, user directory & optional modules are configured.',
      'Open Setup to inspect Departments & Holidays, then switch to People Directory or Workspace Settings.',
      'Company holidays defined here sync into CPM Gantt working calendars; Workspace Settings controls RBAC roles & optional Gantt/PBS modules.',
      tabGo('data', () => G.switchDataSubTab?.('departments')), [
        sub('Open the Setup tab', '#nav-data', 'Click Setup tab', () => tabIs('data')),
        sub('Click People Directory or Workspace Settings', '#subnav-people,#subnav-settings', 'Click People or Settings',
          (s, e) => tabIs('data') && (U()?.dataSubTab !== s.dsub || e?.type === 'setup-sub'), { gate: true }),
      ], () => ({ dsub: U()?.dataSubTab || 'departments' })),
    step('export_sync', '14·Sync & PDF', 'Admin', 'Encrypted Sync, Security & PDF',
      'Still as Admin: finish by checking offline local file linking, Split-DEK AES-256-GCM encryption & board-ready Vector PDF packs.',
      'Open Data & Sync to see Sync & Storage (file link & Admin Reset), then check Security & Access, Exports & Diagnostics, or Export PDF.',
      'Everything runs 100% offline in one HTML file—zero servers, zero external calls, zero seat fees, with automatic encrypted sync & Vector PDFs.',
      tabGo('sync', () => G.switchSyncSubTab?.('storage')), [
        sub('Open the Data & Sync tab', '#nav-sync', 'Click Data & Sync', () => tabIs('sync')),
        sub('Open Security, Exports, or Export PDF', '#syncSubnav-security,#syncSubnav-exports,[onclick*="openExportPdfModal"]', 'Click Security, Exports, or PDF',
          (_s, e) => (tabIs('sync') && (U()?.syncSubTab === 'security' || U()?.syncSubTab === 'exports' || e?.type === 'sync-sub')) || Boolean($id('modalCard')?.textContent?.includes('PDF')), { gate: true }),
      ]),
  ];

  function css() {
    if (!D()?.head || $id('ppWtS')) return;
    const s = D().createElement('style'); s.id = 'ppWtS';
    s.textContent = '@keyframes wtPulse{0%,100%{box-shadow:0 0 0 4px rgba(13,148,136,.35)}50%{box-shadow:0 0 0 9px rgba(79,70,229,.22)}}.wt-sp{outline:2.5px solid #0d9488!important;outline-offset:2px;border-radius:6px;animation:wtPulse 1.45s infinite}#ppWtPin{position:fixed;left:0;top:0;margin:0;padding:.3rem .6rem;border:1.5px solid #14b8a6;border-radius:.5rem;background:#0f172a;color:#fff;font:700 11px/1.3 system-ui,sans-serif;box-shadow:0 8px 20px rgba(15,23,42,.38);pointer-events:none;z-index:2147483001;max-width:19rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#ppWtPin::after{content:"";position:absolute;left:18px;bottom:-6px;border-width:6px 6px 0;border-style:solid;border-color:#0f172a transparent transparent}#ppWtPin.below::after{bottom:auto;top:-6px;border-width:0 6px 6px;border-color:transparent transparent #0f172a}#ppWalkthroughCard{position:fixed;inset:auto 1rem 1rem auto;margin:0;padding:0;width:min(94vw,26.5rem);z-index:2147483000;border-radius:.9rem;border:1.5px solid #5eead4;background:#fff;color:#0f172a;box-shadow:0 18px 44px rgba(15,23,42,.34);font:12px/1.4 system-ui,sans-serif;overflow:hidden}#ppWalkthroughCard.min{width:auto}.wt-h,.wt-f,.wt-r{display:flex;align-items:center;gap:.35rem;flex-wrap:wrap}.wt-h,.wt-f{justify-content:space-between}.wt-h{padding:.5rem .75rem;background:linear-gradient(135deg,#0f766e,#4f46e5);color:#fff;font-size:11.5px;font-weight:800}.wt-g{height:3px;background:#e2e8f0}.wt-g>div{height:100%;background:#14b8a6;transition:width .25s}.wt-b{padding:.62rem .78rem}.wt-rl{display:inline-block;padding:.08rem .42rem;border-radius:999px;background:#eef2ff;color:#4338ca;font-size:10px;font-weight:800;margin-right:.35rem;vertical-align:middle}.wt-sc{margin:.28rem 0 0;padding:.26rem .46rem;border-radius:.42rem;background:#eef2ff;color:#312e81;font-size:11px;font-style:italic;border-left:2.5px solid #6366f1}.wt-w{margin:.26rem 0 0;font-size:11.5px;color:#334155}.wt-st{list-style:none;margin:.42rem 0 0;padding:0;display:flex;flex-direction:column;gap:.22rem}.wt-li{display:flex;align-items:flex-start;gap:.38rem;padding:.24rem .44rem;border-radius:.45rem;font-size:11px;border:1px solid transparent;color:#64748b}.wt-li.cur{background:#f0fdfa;border-color:#5eead4;color:#0f172a;font-weight:700}.wt-li.ok{color:#059669}.wt-t{margin-top:.4rem;padding:.3rem .46rem;border-radius:.45rem;background:#f8fafc;color:#475569;font-size:11px;border:1px solid #e2e8f0}.wt-ok{margin-top:.36rem;padding:.28rem .46rem;border-radius:.45rem;background:#d1fae5;color:#065f46;font-weight:700;font-size:11px}.wt-map{max-height:12rem;overflow-y:auto;margin:.4rem 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.26rem}.wt-mp{text-align:left;padding:.24rem .4rem;border-radius:.4rem;border:1px solid #e2e8f0;background:#f8fafc;color:#334155;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wt-mp.cur{border-color:#0d9488;background:#ccfbf1;color:#0f766e}.wt-f{padding:.42rem .75rem;border-top:1px solid #e2e8f0;background:#f8fafc}.wt-k{padding:.24rem .54rem;border-radius:.45rem;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:11px;font-weight:700;cursor:pointer}.wt-x{padding:1px 6px}.wt-k:disabled{opacity:.4;cursor:default}.wt-p{background:#0d9488;border-color:#0d9488;color:#fff}html.dark #ppWalkthroughCard{background:#0f172a;color:#e2e8f0;border-color:#115e59}html.dark .wt-rl{background:rgba(79,70,229,.28);color:#c7d2fe}html.dark .wt-sc{background:rgba(79,70,229,.18);color:#e0e7ff;border-left-color:#818cf8}html.dark .wt-w{color:#cbd5e1}html.dark .wt-li.cur{background:rgba(13,148,136,.2);border-color:#14b8a6;color:#f8fafc}html.dark .wt-t,html.dark .wt-f,html.dark .wt-mp{background:#1e293b;color:#cbd5e1;border-color:#334155}html.dark .wt-k{background:#0f172a;color:#e2e8f0;border-color:#475569}';
    D().head.appendChild(s);
  }

  function getHost() {
    if (!D()) return null;
    const dlgs = Array.from(D().querySelectorAll('dialog[open]'));
    return dlgs.length ? dlgs[dlgs.length - 1] : (D().body || null);
  }

  function syncDlgObserver(host) {
    if (typeof MutationObserver !== 'function') return;
    const t = host && host.tagName === 'DIALOG' ? host : null;
    if (t === oTg) return;
    if (dlgObs) { dlgObs.disconnect(); dlgObs = null; }
    oTg = t; if (!t) return;
    dlgObs = new MutationObserver(() => {
      if (!st.active) return;
      const c = $id('ppWalkthroughCard'); if (c && !t.contains(c)) t.appendChild(c);
      const p = $id('ppWtPin'); if (p && !t.contains(p)) t.appendChild(p);
    });
    dlgObs.observe(t, { childList: true });
  }

  function evalSubs(sObj, snap, ev) {
    const subs = sObj?.subs || [], states = []; let activeIdx = subs.length;
    for (let i = 0; i < subs.length; i++) {
      const sb = subs[i]; let d = Boolean(st.subDone[i]);
      if (!d && (!sb.gate || i === 0 || states.every(Boolean))) {
        try { d = Boolean(sb.done(snap || {}, ev)); } catch (_e) {}
        if (d && !sEv) st.subDone[i] = true;
      }
      states.push(d); if (!d && activeIdx === subs.length) activeIdx = i;
    }
    const allDone = subs.length > 0 && states.every(Boolean);
    return { activeIdx: allDone ? subs.length - 1 : activeIdx, states, allDone, curSub: subs[Math.min(activeIdx, Math.max(0, subs.length - 1))] || null };
  }

  const hidePin = () => $id('ppWtPin')?.remove?.();

  function placePin(el, text) {
    const host = getHost();
    if (!el || !text || !host || typeof el.getBoundingClientRect !== 'function') { hidePin(); return; }
    const rect = el.getBoundingClientRect(); if (!rect || (rect.width <= 0 && rect.height <= 0)) { hidePin(); return; }
    let pin = $id('ppWtPin');
    if (!pin) { pin = D().createElement('div'); pin.id = 'ppWtPin'; pin.setAttribute('aria-hidden', 'true'); }
    if (pin.parentElement !== host) host.appendChild(pin);
    pin.textContent = text;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200, vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const pw = Math.min(304, pin.offsetWidth || 220), ph = pin.offsetHeight || 28, below = rect.top < ph + 18 && rect.bottom + ph + 18 < vh;
    pin.classList.toggle('below', below);
    pin.style.left = `${Math.round(Math.max(8, Math.min(vw - pw - 8, rect.left + Math.min(rect.width / 2, 48) - 24)))}px`;
    pin.style.top = `${Math.round(below ? Math.min(vh - ph - 8, rect.bottom + 8) : Math.max(8, rect.top - ph - 8))}px`;
  }

  const clrSp = () => { spotEl?.classList?.remove?.('wt-sp'); spotEl = null; hidePin(); };

  function setSp(curSub) {
    spotEl?.classList?.remove?.('wt-sp'); spotEl = null;
    if (!st.active || st.minimized || st.finished || !D()) { hidePin(); lSc = null; return; }
    const tSub = curSub || evalSubs(STEPS[st.idx], st.snap || {}, lastEv).curSub;
    for (const r of rs(tSub?.spot).split(',')) {
      const el = r.trim() ? $(r.trim()) : null;
      if (el?.classList && !(el.offsetParent === null && getComputedStyle?.(el)?.display === 'none')) {
        el.classList.add('wt-sp'); spotEl = el;
        if (lSc !== el && typeof el.scrollIntoView === 'function') { lSc = el; try { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); } catch (_e) {} }
        placePin(el, rs(tSub?.pin)); return;
      }
    }
    hidePin();
  }

  const B = (a, l, c = '', d = false) => `<button type="button" class="wt-k ${c}" data-wt-act="${a}"${d ? ' disabled' : ''}>${l}</button>`;
  const H = (h, bd, ft) => `<div class="wt-h">${h}</div><div class="wt-g"><div style="width:${st.finished ? 100 : Math.round(((st.idx + (st.advancing ? 1 : 0)) / STEPS.length) * 100)}%"></div></div><div class="wt-b">${bd}</div><div class="wt-f">${ft}</div>`;

  function runGo(rSn) {
    sEv = true; try { STEPS[st.idx]?.go?.(); } catch (_e) {} finally { sEv = false; }
    if (rSn) st.snap = STEPS[st.idx]?.sn ? STEPS[st.idx].sn() : {};
  }

  function wireCardEvents(c) {
    if (!c || c.__wt) return;
    c.__wt = true;
    ['pointerdown', 'mousedown', 'mouseup', 'dblclick'].forEach((evN) => c.addEventListener(evN, (e) => e.stopPropagation()));
    const acts = {
      close: stopDemoWalkthrough, min: () => { st.minimized = !st.minimized; st.renderKey = ''; draw(); },
      map: () => { st.mapOpen = !st.mapOpen; st.renderKey = ''; draw(); }, prev: () => goStep(st.idx - 1, true),
      skip: () => adv(false), go: () => { runGo(true); lSc = null; st.renderKey = ''; evaluate(); draw(); },
      reset: () => startDemoWalkthrough({ reset: true }), setup: () => { stopDemoWalkthrough(); U()?.demoMode && toggleDemoMode?.(); switchTab?.('data'); },
      showcase: () => { stopDemoWalkthrough(); G.openLandingShowcase?.(false); },
    };
    c.addEventListener('click', (e) => {
      e.stopPropagation();
      const j = e.target?.closest?.('[data-wt-jump]'); if (j) { e.preventDefault(); st.mapOpen = false; goStep(Number(j.getAttribute('data-wt-jump')), true); return; }
      const a = e.target?.closest?.('[data-wt-act]'); if (!a) return;
      e.preventDefault(); acts[a.getAttribute('data-wt-act')]?.();
    });
  }

  function draw(subEval, force) {
    const host = getHost(); if (!host) return;
    let c = $id('ppWalkthroughCard');
    if (!st.active) { c?.remove?.(); hidePin(); syncDlgObserver(null); return; }
    css(); syncDlgObserver(host);
    if (!c) { c = D().createElement('aside'); c.id = 'ppWalkthroughCard'; c.setAttribute('aria-label', 'Guided Demo Walkthrough'); wireCardEvents(c); }
    if (c.parentElement !== host) host.appendChild(c);
    c.classList.toggle('min', st.minimized);
    const total = STEPS.length, s = STEPS[st.idx], xBtn = B('close', '&times;', 'wt-x'), evRes = subEval || evalSubs(s, st.snap || {}, lastEv);
    st.subIdx = evRes.activeIdx;
    const nextKey = `${st.idx}:${st.subIdx}:${st.minimized ? 1 : 0}:${st.finished ? 1 : 0}:${st.advancing ? 1 : 0}:${st.mapOpen ? 1 : 0}:${evRes.states.map(x => (x ? 1 : 0)).join('')}:${rs(evRes.curSub?.spot).slice(0, 28)}`;
    if (force || nextKey !== st.renderKey) {
      st.renderKey = nextKey;
      if (st.minimized) {
        c.innerHTML = `<div class="wt-h" style="cursor:pointer" data-wt-act="min"><span>Tour ${st.finished ? 'Done' : `${st.idx + 1}/${total}`} &middot; Expand</span>${xBtn}</div>`;
      } else if (st.finished) {
        c.innerHTML = H(`<span>Story Walkthrough Complete!</span>${xBtn}`,
          `<strong>Completed ${st.completed.size}/${total} role missions!</strong><p class="wt-w">Covered: PM (Portfolio, Milestones, PBS, Gantt, Loading) &rarr; Dept Lead (FTE, Undo, Bottlenecks, Tasks) &rarr; Facilitator (Meeting, Minutes) &rarr; Executive (Audit, Delivery &rarr; Gantt) &rarr; Admin (Setup, Sync).</p><div class="wt-r" style="margin-top:.55rem">${B('reset', 'Reset Demo', 'wt-p')}${B('setup', 'Open Setup')}${B('showcase', 'Showcase')}</div>`,
          `<span>Isolated Demo DB</span>${B('close', 'Finish')}`);
      } else {
        const mapHtml = st.mapOpen ? `<div class="wt-map">${STEPS.map((sp, i) => `<button type="button" class="wt-mp ${i === st.idx ? 'cur' : ''}" data-wt-jump="${i}">${st.completed.has(sp.id) ? '&#10003;' : (i === st.idx ? '&#9654;' : `${i + 1}.`)} [${esc(sp.role)}] ${esc(sp.title)}</button>`).join('')}</div>` : '';
        const listHtml = `<ul class="wt-st">${s.subs.map((sb, i) => {
          const done = evRes.states[i] || st.advancing, isCur = !done && i === evRes.activeIdx;
          return `<li class="wt-li ${done ? 'ok' : (isCur ? 'cur' : '')}"><span>${done ? '&#10003;' : (isCur ? '&#9654;' : '&#9675;')}</span><span>${esc(sb.label)}</span></li>`;
        }).join('')}</ul>`;
        c.innerHTML = H(
          `<span>Story &middot; ${esc(s.b)} (${st.idx + 1}/${total})</span><div class="wt-r">${B('map', st.mapOpen ? 'Hide Map' : 'Map', 'wt-x')}${B('min', '&minus;', 'wt-x')}${xBtn}</div>`,
          `<div><span class="wt-rl">${esc(s.role)}</span><strong>${esc(s.title)}</strong></div><div class="wt-sc">${esc(s.story)}</div><p class="wt-w"><strong>What to do:</strong> ${esc(s.what)}</p>${mapHtml}${listHtml}<div class="wt-t"><strong>Why it matters:</strong> ${esc(s.tip)}</div>${st.advancing ? '<div class="wt-ok">&#10003; Step completed! Next mission...</div>' : ''}`,
          `<div class="wt-r">${B('prev', '&larr; Back', '', !st.idx)}${B('skip', 'Skip &rarr;')}</div>${B('go', st.idx ? 'Go There' : 'Focus Target', 'wt-p')}`
        );
      }
    }
    setSp(evRes.curSub);
  }

  function clearAdv() { if (st.advTimer) { clearTimeout(st.advTimer); st.advTimer = 0; } st.advancing = false; }

  function goStep(i, nav) {
    if (!st.active) return;
    clearAdv();
    st.idx = Math.max(0, Math.min(STEPS.length - 1, i));
    st.subIdx = 0; st.subDone = (STEPS[st.idx]?.subs || []).map(() => false);
    st.finished = false; st.renderKey = ''; lastEv = null; lSc = null;
    if (nav) runGo(false);
    st.snap = STEPS[st.idx]?.sn ? STEPS[st.idx].sn() : {};
    draw(null, true);
  }

  function adv(done) {
    if (!st.active || st.finished) return;
    clearAdv();
    done && st.completed.add(STEPS[st.idx].id);
    if (st.idx >= STEPS.length - 1) { st.finished = true; st.renderKey = ''; clrSp(); draw(null, true); return; }
    goStep(st.idx + 1, false);
  }

  function evaluate(ev) {
    if (sEv || !st.active) return false;
    if (locked() || isMob() || (U() && !U().demoMode)) { stopDemoWalkthrough(); return false; }
    if (st.finished || st.advancing) { draw(); return false; }
    const s = STEPS[st.idx], sig = ev || lastEv; lastEv = null;
    const evRes = evalSubs(s, st.snap || {}, sig);
    if (!evRes.allDone) { draw(evRes); return false; }
    st.completed.add(s.id);
    if (G.__PP_TEST_MODE__) { adv(true); return true; }
    st.advancing = true; draw(evRes, true);
    st.advTimer = setTimeout(() => { st.advTimer = 0; st.active && st.advancing && adv(true); }, 700);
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
      const t = e.target; if (t?.closest?.('#ppWalkthroughCard')) return;
      const g = t?.closest?.('[data-gt-act]')?.getAttribute('data-gt-act');
      if (/^(toggle-crit|toggle-driving|fit-all|edit-selected|edit-task)$/.test(g || '')) lastEv = { type: 'gt-view' };
      else if (g === 'loading-check') lastEv = { type: 'gt-load' };
      else if (/^(export-xml|open-xml|open-flowchart)$/.test(g || '')) lastEv = { type: 'gt-tool' };
      [
        [pbsSel('[data-pbs-col-group="proc"]'), 'pbs-proc'], ['#ppPbsParetoBtn', 'pbs-pareto'], ['#ppPbsCloseBtn', 'pbs-close'], ['#ppGanttCloseBtn', 'gt-close'],
        ['#ppWeeklyFacilitatorBar button[onclick*="ppStepFacilitatorDept"]', 'fac-next'],
        ['#ppWeeklyFacilitatorBar button[onclick*="ppCopyWeeklyMeetingMinutes"]', 'fac-min'],
        ['[onclick*="openBottleneckResolverModal"]', 'b'], ['#milestonesStatusFilterPills', 'ms'],
        ['#healthSubnav-budget,#healthSubnav-evolution', 'hlt-aud'], ['button[data-hlt-push-gantt]', 'hlt-push'],
        ['#subnav-people,#subnav-settings', 'setup-sub'], ['#syncSubnav-security,#syncSubnav-exports,[onclick*="openExportPdfModal"]', 'sync-sub'],
      ].forEach(([sel, evN]) => { if (t?.closest?.(sel)) lastEv = { type: evN }; });
      setTimeout(() => evaluate(), 40);
    }, true);
    const onView = () => {
      if (!st.active) return;
      if (isMob()) { stopDemoWalkthrough(); return; }
      if (spotEl) placePin(spotEl, rs(evalSubs(STEPS[st.idx], st.snap || {}, null).curSub?.pin));
    };
    D()?.addEventListener?.('scroll', onView, true);
    D()?.addEventListener?.('close', () => {
      if (!st.active) return;
      evaluate(); draw(null, true);
      setTimeout(() => { if (st.active) { evaluate(); draw(null, true); } }, 15);
    }, true);
    G.addEventListener?.('resize', onView);
  }

  function startDemoWalkthrough(opts = {}) {
    if (locked()) return false;
    if (isMob()) { showToast?.('Interactive Demo Walkthrough is available on desktop and tablet screens.', 'info'); return false; }
    if (typeof ppIsStandardUser === 'function' && ppIsStandardUser()) { showToast?.('Disabled for Standard Users.', 'info'); return false; }
    try { G.isLandingShowcaseOpen?.() && G.dismissLandingShowcase?.({ markWelcomeSeen: true, skipRender: true }); } catch (_e) {}
    try { isModalOpen?.() && closeModal?.(); } catch (_e) {}
    if (U() && !U().demoMode) toggleDemoMode?.();
    if (opts.reset && typeof createSampleDemoDB === 'function') {
      demoDB = createSampleDemoDB();
      try { G.ppResetDemoGanttCache?.(); G.ppResetDemoPbsCache?.(); } catch (_e) {}
    }
    shut();
    if (U()) { U().weeklyOpsFocusMode = false; U().weeklyFacilitatorMode = false; U().axis = 'department'; U().timeUnit = 'month'; U().projectsSearch = ''; U().projectsStatusFilter = 'all'; }
    try { switchTab?.('matrix'); } catch (_e) {}
    wire(); clearAdv();
    st.active = true; st.finished = st.minimized = st.mapOpen = false;
    st.completed = new Set(); st.renderKey = ''; lSc = null;
    goStep(Number(opts.stepIndex) || 0, false);
    if (!st.timer && !G.__PP_TEST_MODE__ && typeof setInterval === 'function') st.timer = setInterval(() => evaluate(), 450);
    return true;
  }

  function stopDemoWalkthrough() {
    clearAdv(); st.active = false;
    if (st.timer) { clearInterval(st.timer); st.timer = 0; }
    syncDlgObserver(null); clrSp(); draw();
  }

  G.startDemoWalkthrough = startDemoWalkthrough; G.stopDemoWalkthrough = stopDemoWalkthrough;
  if (G.__PP_TEST_MODE__) {
    G.__ppWalkthroughTestApi = {
      start: startDemoWalkthrough, stop: stopDemoWalkthrough,
      getState: () => ({ active: st.active, idx: st.idx, subIdx: st.subIdx, subDone: st.subDone.slice(), advancing: st.advancing, finished: st.finished, minimized: st.minimized, completed: Array.from(st.completed) }),
      getSteps: () => STEPS.map(s => ({ id: s.id, role: s.role, story: s.story, title: s.title, what: s.what, tip: s.tip, subCount: s.subs.length })),
      getActiveInstruction: () => {
        if (!st.active) return null;
        const s = STEPS[st.idx], res = evalSubs(s, st.snap || {}, lastEv);
        return { stepId: s.id, role: s.role, subIndex: res.activeIdx, subLabel: res.curSub?.label || '', spot: rs(res.curSub?.spot), pin: rs(res.curSub?.pin) };
      },
      forceAdvancingForTest: () => { st.advancing = true; }, emitForTest: (type, data) => evaluate((lastEv = { type, data })),
      goStep: (i) => goStep(i, true), goCurrent: () => { runGo(true); evaluate(); draw(null, true); },
      skip: () => adv(false), prev: () => goStep(Math.max(0, st.idx - 1), true), evaluate,
    };
  }
})();

/* 54. 17-Step Interactive Company Story Walkthrough — "A Week Inside AeroNova Systems" */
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
  const finOpen = () => Boolean($id('ppFinVaultModalBg')?.hasAttribute?.('open'));
  const gRev = () => G.__ppGantt?.core?.state?.activeDoc?.meta?.revision || G.__ppGantt?.core?.getCache?.()?.p_nova?.meta?.revision || 0;
  const pRev = () => G.__ppPbsV2?.core?.state?.activeDoc?.meta?.revision || G.__ppPbsV2?.core?.getCache?.()?.p_nova?.meta?.revision || 0;
  const pplN = () => (db()?.peopleDirectory || []).length;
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
  const shut = () => {
    try { isModalOpen?.() && closeModal?.(); } catch (_e) {}
    try { G.__ppGantt?.ui?.close?.(); } catch (_e) {}
    try { $id('ppPbsDialog')?.close?.(); } catch (_e) {}
    try { $id('ppFinVaultModalBg')?.close?.(); } catch (_e) {}
  };

  const st = { active: false, idx: 0, subIdx: 0, subDone: [], demoRbacUsers: [], mapOpen: false, completed: new Set(), minimized: false, finished: false, snap: null, advancing: false, timer: 0, advTimer: 0, hooks: false, renderKey: '' };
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
    step('portfolio', '1·Portfolio', 'PM', 'Find [NVA] Project Nova in Portfolio',
      'Monday 08:30 — AeroNova Systems weekly kick-off. As Project Manager for [NVA] Project Nova, an optics supplier just emailed about a cryocooler lead-time slip. Locate Nova first.',
      'Open the Projects tab and type "Nova" in Search (or click a Status pill) to review its owner, budget burn & live PBS/Gantt counters.',
      'Portfolio Hub shows live PBS/Gantt counts per project, retains selections across filters, and locks MSP import whenever a local Gantt drives the schedule.',
      prjGo('portfolio', 'projectsSearchInput'), [
        sub('Open the Projects tab', '#nav-projects', 'Click Projects tab', () => tabIs('projects')),
        sub('Search "Nova" or click a Status pill', '#projectsSearchInput,#projectsStatusFilterPills button', 'Type "Nova" or pick Status',
          () => Boolean(tabIs('projects') && (String(U().projectsSearch || '').trim() || (U().projectsStatusFilter && U().projectsStatusFilter !== 'all'))), { gate: true }),
      ]),
    step('milestones', '2·Milestones', 'PM', 'Check Programme Gates & Drift',
      'Still as Nova PM: before inspecting hardware bills of material, check whether Nova\'s upcoming delivery gates already show baseline slippage.',
      'Switch to Milestones & MSP and filter by search or status pill to review customer milestones.',
      'Linked milestones connect long-lead PBS components and CPM Gantt schedules directly into company-wide baseline drift tracking.',
      prjGo('milestones', 'milestonesSearchInput'), [
        sub('Switch to Milestones & MSP', '#projSubnav-milestones,#nav-projects', 'Click Milestones & MSP', () => inPrj('milestones')),
        sub('Filter via Search or Status pills', '#milestonesSearchInput,#milestonesStatusFilterPills button', 'Search or filter milestones',
          (_s, e) => inPrj('milestones') && (String(U()?.milestonesSearch || '').trim() !== '' || (U()?.milestonesStatusFilter && U().milestonesStatusFilter !== 'all') || e?.type === 'ms'), { gate: true }),
      ]),
    step('pbs', '3·PBS v2', 'PM', 'Update Nova PBS, Procurement & Pareto',
      'Back on Portfolio as PM: open [NVA] Project Nova\'s Product Breakdown Structure (PBS) to check Procurement Order Dates & Lead Times and inspect 80/20 cost drivers.',
      'Return to Portfolio, open Nova\'s PBS, enable + Procurement columns, edit & save an assembly, inspect Pareto, then click Close.',
      'PBS rolls up Cost/Mass/Power without double-counting parent nodes and feeds Order Dates + Lead Times directly into Executive Health.',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; prjGo('portfolio')(); G.openProjectPbsModal?.('p_nova'); }, [
        sub('Return to Projects -> Portfolio', '#projSubnav-portfolio,#nav-projects', 'Click Portfolio sub-tab', () => inPrj('portfolio') || pOpen()),
        sub('Open PBS on [NVA] Project Nova', 'button[data-pp-pbs-btn="p_nova"]', 'Click PBS on [NVA] Project Nova', (_s, e) => pOpen() || e?.type === 'pbs-commit', { gate: true }),
        sub('Show Procurement columns (Order Date & Lead)', pbsSel('[data-pbs-col-group="proc"]'), 'Click + Procurement columns',
          (_s, e) => e?.type === 'pbs-proc' || Boolean($(pbsSel('[data-pbs-col-group="proc"][aria-pressed="true"]'))), { gate: true }),
        sub('Edit any PBS item & click Save Changes',
          () => ($id('ppPbsItemForm') ? '#ppPbsItemForm button[type="submit"]' : pbsSel('[data-pbs-edit]')),
          () => ($id('ppPbsItemForm') ? 'Adjust field & Save Changes' : 'Click Edit on a PBS row'),
          (s, e) => e?.type === 'pbs-commit' || pRev() > s.r, { gate: true }),
        sub('Open Pareto 80/20 Cost & Mass drivers', pbsSel('#ppPbsParetoBtn'), 'Click Pareto to inspect drivers',
          (_s, e) => e?.type === 'pbs-pareto' || Boolean($(pbsSel('#ppPbsParetoPanel'))), { gate: true }),
        sub('Close PBS back to Portfolio', pbsSel('#ppPbsCloseBtn'), 'Click Close to exit PBS', (_s, e) => !pOpen() || e?.type === 'pbs-close', { gate: true }),
      ], () => ({ r: pRev() })),
    step('gantt', '4·CPM Gantt', 'PM', 'Review Nova Gantt & Critical Path',
      'Next as PM: open Nova\'s per-project CPM Gantt to verify task dependencies and spot pinned constraint bottlenecks.',
      'Open Gantt on [NVA] Project Nova and toggle Critical Path, Driving Path, or Fit All.',
      'Critical Path marks zero-float chains in rose; Driving Path exposes upstream chains behind pinned milestone/constraint dates in amber.',
      () => { if (U()?.projectsSearch) U().projectsSearch = ''; prjGo('portfolio')(); G.openProjectGanttModal?.('p_nova'); }, [
        sub('Open Gantt on [NVA] Project Nova', () => (!tabIs('projects') ? '#nav-projects' : (!inPrj('portfolio') ? '#projSubnav-portfolio' : 'button[data-pp-gantt-btn="p_nova"]')),
          'Click Gantt on [NVA] Nova', gOpen),
        sub('Toggle Critical, Driving, or Fit All', `${gtSel('toggle-crit')},${gtSel('toggle-driving')},${gtSel('fit-all')}`,
          'Click Critical, Driving, or Fit All', (s, e) => gOpen() && (gRev() > s.r || e?.type === 'gt-view'), { gate: true }),
      ], () => ({ r: gRev() })),
    step('gantt_loading', '5·Loading Check', 'PM', 'Spot 0-FTE Gaps & Alert Dept Lead',
      'Uh-oh! While inspecting Nova\'s Gantt, you want to verify if Engineering actually has headcount booked for scheduled tasks.',
      'Click Loading Check (or Flowchart / MS Project), close the popup after inspecting 0-FTE gaps, then close Gantt (×) to alert the Engineering Lead.',
      'Loading Check cross-checks Gantt workweeks against Roadmap FTEs so staffing gaps never blindside delivery gates.',
      () => { if (!gOpen()) { prjGo('portfolio')(); G.openProjectGanttModal?.('p_nova'); } }, [
        sub('Click Loading Check (or Flowchart/XML)', `${gtSel('loading-check')},${gtSel('open-flowchart')},${gtSel('open-xml')}`,
          'Click Loading Check to spot 0-FTE gaps', (_s, e) => Boolean($('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm')) || e?.type === 'gt-load' || e?.type === 'gt-tool'),
        sub('Close Loading Check dialog', '[data-pp-gap-modal="1"] button[onclick="closeModal()"],[data-gt-act="close-overlay"]',
          'Close Loading Check dialog', () => !$('[data-pp-gap-modal="1"],#ppGtFcViewport,#ppGtXmlImportForm'), { gate: true }),
        sub('Close Gantt (x) to go alert Engineering Lead', '#ppGanttCloseBtn', 'Click x to Close Gantt', (_s, e) => !gOpen() || e?.type === 'gt-close', { gate: true }),
      ]),
    step('roadmap_fte', '6·Roadmap FTE', 'Dept Lead', 'Fix Engineering Staffing on Roadmap',
      'Act 2 (Engineering Dept Lead): After receiving the PM\'s heads-up, you switch to the Roadmap Matrix to book Engineering FTE on uncovered weeks.',
      'Go to Roadmap, click any Engineering project card (not a task checkbox!), adjust the FTE value & click Save Update.',
      'Every FTE edit recalculates team utilisation %, cost burn, and red/amber overload headers across the company horizon immediately.',
      tabGo('matrix', () => { if (U()) { U().axis = 'department'; U().timeUnit = 'month'; renderAll?.(); } }), [
        sub('Go to the Roadmap Matrix tab', '#nav-matrix', 'Click Roadmap tab', () => tabIs('matrix')),
        sub('Click a project card to edit FTE', '#matrixWrapper td[data-kb-dept="d_eng"] [onclick*="openAllocationModal"],#matrixWrapper [onclick*="openAllocationModal"]',
          'Click project card (not checkbox)', (s) => Boolean($id('modalCard')?.querySelector?.('[data-pp-alloc-modal="1"]')) || js(db()?.allocations) !== s.a, { gate: true }),
        sub('Change FTE value & click Save Update',
          () => (($id('mAllocOptionalManpower') && !$id('mAllocOptionalManpower').open) ? '#mAllocOptionalManpower summary' : '#mAllocValue,#mAllocSaveBtn'),
          () => (($id('mAllocOptionalManpower') && !$id('mAllocOptionalManpower').open) ? 'Expand Allocate Manpower' : 'Adjust FTE & Save Update'),
          (s) => js(db()?.allocations) !== s.a, { gate: true }),
      ], () => ({ a: js(db()?.allocations) })),
    step('undo', '7·Undo', 'Dept Lead', 'Test Lossless Undo (Ctrl+Z)',
      'Still as Engineering Lead: realised you adjusted the wrong week? Test PulsePlanSecure\'s instant global rollback.',
      'Click Undo in the toolbar (or press Ctrl+Z) to restore the previous allocation cleanly.',
      'Undo/Redo protects Roadmap FTEs, tasks, milestones, Gantt schedules & PBS trees—even while menus or modals are open.',
      tabGo('matrix'), [sub('Click Undo (or press Ctrl+Z)', '#btnUndo', 'Click Undo (or Ctrl+Z)', (s, e) => e?.type === 'undo' || (s.n > 0 && undoN() < s.n))],
      () => ({ n: undoN() })),
    step('scenarios', '8·Bottlenecks', 'Dept Lead', 'Fix Overloads & Toggle Pipeline',
      'Engineering shows a red overload week! Investigate whether trimming lower-priority projects or excluding tentative Pipeline bids relieves capacity.',
      'Click a red "Fix" badge to open Bottleneck Resolver, close it, open Filters & Display, then toggle "Pipeline: ON/OFF".',
      'Comparing Committed vs. Pipeline demand helps managers avoid premature hiring (and Live mode adds What-If Sandbox cloning).',
      tabGo('matrix', () => { const b = $('[onclick*="openBottleneckResolverModal"]'); if (b?.click) b.click(); else { const dr = $id('matrixSettingsDrawer'); if (dr && dr.classList.contains('hidden')) G.toggleMatrixSettingsDrawer?.(); } }), [
        sub('Click red "Fix" badge for Bottleneck Resolver', '[onclick*="openBottleneckResolverModal"]', 'Click Fix on an overloaded week',
          (_s, e) => Boolean($id('modalCard')?.textContent?.includes('Bottleneck')) || e?.type === 'b'),
        sub('Close dialog & open Filters & Display', () => (isModalOpen?.() ? clsSel : '#matrixSettingsToggleBtn'),
          () => (isModalOpen?.() ? 'Close Bottleneck dialog' : 'Click Filters & Display'),
          (s) => !isModalOpen?.() && (Boolean($id('matrixSettingsDrawer') && !$id('matrixSettingsDrawer').classList.contains('hidden')) || Boolean(U() && Boolean(U().includeTentative) !== s.t)), { gate: true }),
        sub('Toggle "Pipeline: ON/OFF" inside drawer', '#tentativeToggleBtn', 'Click Pipeline: ON/OFF',
          (s) => Boolean(U() && Boolean(U().includeTentative) !== s.t), { gate: true }),
      ], () => ({ t: Boolean(U()?.includeTentative) })),
    step('weekly_prep', '9·Weekly Prep', 'Dept Lead', 'Pre-Monday Prep: Add & Tick Tasks',
      'Before AeroNova\'s Monday standup meeting, every Dept Lead adds this week\'s deliverables and ticks completed items.',
      'Close popups, switch Roadmap into Weekly Ops (Last + This Week), click "+ Task" on a project card to add work, and tick a checkbox.',
      'Weekly Ops zooms onto Last Week vs. This Week, auto-carries missed tasks forward, and calculates honest Say-Do % completion.',
      tabGo('matrix', () => { !G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(true); }), [
        sub('Close popups & activate Weekly Ops', () => (isModalOpen?.() ? clsSel : '#btnPresetWeeklyOps,#nav-matrix'),
          () => (isModalOpen?.() ? 'Close popup first' : 'Click Weekly Ops'), () => !isModalOpen?.() && Boolean(G.ppIsWeeklyOpsActive?.())),
        sub('Click "+ Task", type deliverable & press Enter', () => ($('.pp-task-quick-input') ? '.pp-task-quick-input,.pp-task-quick-save' : '#matrixWrapper .pp-task-add-btn'),
          () => ($('.pp-task-quick-input') ? 'Type task & press Enter' : 'Click + Task on a card'), (s) => tStat().n > s.n, { gate: true }),
        sub('Tick any weekly task checkbox', '#matrixWrapper input.pp-task-cb', 'Tick a task checkbox', (s) => tStat().d !== s.d, { gate: true }),
      ], () => tStat()),
    step('facilitator', '10·Monday Sync', 'Facilitator', 'Facilitate Monday Sync & Minutes',
      'Act 3 (Monday Meeting Facilitator): Teams gather for the weekly review! Launch Focus Mode to step departments cleanly and publish minutes.',
      'First click "Exit Weekly Ops" to restore the main toolbar, click "Facilitate", step to the next team ("Next >"), then click "Minutes".',
      'Facilitator Focus Mode surfaces one department at a time with KPIs & Say-Do % and generates 2-level editable Markdown minutes in 1 click.',
      tabGo('matrix', () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); !facOn() && G.ppToggleWeeklyFacilitator?.(true); }), [
        sub('Click "Exit Weekly Ops" to restore toolbar', '#ppWeeklyOpsFocusBar button[onclick*="ppToggleWeeklyOps(false)"]', 'Click Exit Weekly Ops first',
          () => !U()?.weeklyOpsFocusMode || facOn()),
        sub('Click "Facilitate" to launch Focus Mode', '#btnWeeklyFacilitator', 'Click Facilitate',
          (s) => { if (!facOn()) return false; if (!s.fOn) { s.fOn = true; s.fd = facD(); } return true; }, { gate: true }),
        sub('Step to next department ("Next >")', '#ppWeeklyFacilitatorBar button[onclick*="ppStepFacilitatorDept(1)"]', 'Click Next > department',
          (s, e) => e?.type === 'fac-next' || (facOn() && facD() !== s.fd), { gate: true }),
        sub('Click "Minutes" to review & share notes', '#ppWeeklyFacilitatorBar button[onclick*="ppCopyWeeklyMeetingMinutes"]', 'Click Minutes to open draft',
          (_s, e) => e?.type === 'fac-min' || Boolean($id('ppWeeklyMinutesText') || $id('modalCard')?.textContent?.includes('Minutes')), { gate: true }),
      ], () => ({ fOn: facOn(), fd: facD() })),
    step('health_cap_deliv', '11·Health: Cap & Push', 'Executive', 'Capacity Heatmap & Push PBS -> Gantt',
      'Act 4 (AeroNova Director): After Monday sync, open Health & Audit to inspect Capacity & Tasks, then jump to Delivery & Schedule where Nova\'s long-lead cryocooler threatens Milestone 1!',
      'Close Minutes, click "Exit Focus", open Health & Audit (Capacity & Tasks heatmap), switch to Delivery & Schedule, and click "-> Gantt" on a PBS risk item.',
      'Clicking "-> Gantt" converts a PBS Order Date + Lead Time directly into a Gantt procurement task linked FS to its milestone.',
      () => { G.ppIsWeeklyOpsActive?.() && G.ppToggleWeeklyOps?.(false); facOn() && G.ppToggleWeeklyFacilitator?.(false); tabGo('health', () => G.switchHealthSubTab?.('capacity'))(); }, [
        sub('Close Minutes & click "Exit Focus"', () => (isModalOpen?.() ? clsSel : '#ppWeeklyFacilitatorBar button[onclick*="ppToggleWeeklyFacilitator(false)"]'),
          () => (isModalOpen?.() ? 'Close Minutes first' : 'Click Exit Focus'), () => !isModalOpen?.() && !facOn()),
        sub('Open Health & Audit (Capacity & Tasks)', '#nav-health', 'Click Health & Audit', () => tabIs('health'), { gate: true }),
        sub('Click Delivery & Schedule sub-tab', '#healthSubnav-delivery', 'Click Delivery & Schedule', () => tabIs('health') && U()?.healthSubTab === 'delivery', { gate: true }),
        sub('Click "-> Gantt" on a long-lead PBS row', '#ppHealthPbsLeadCard button[data-hlt-push-gantt]', 'Click -> Gantt to schedule procurement',
          (s, e) => tabIs('health') && U()?.healthSubTab === 'delivery' && (e?.type === 'hlt-push' || pbsGN() > s.pg), { gate: true }),
      ], () => ({ pg: pbsGN() })),
    step('health_budget_audit', '12·Health: Budget & Audit', 'Executive', 'Inspect Financial Pareto & Baselines',
      'Still as Director: complete your executive tour of Health & Audit by reviewing cost drivers and frozen programme baselines.',
      'Click Budget & Drivers to view spend burn & 80/20 financial Pareto, then click Baselines & Audit to inspect snapshots & the Change Log.',
      'Separating Financial metrics (Finance Vault / RBAC) from Capacity & Delivery lets technical leads plan while protecting sensitive day-rate margins.',
      () => tabGo('health', () => G.switchHealthSubTab?.('budget'))(), [
        sub('Click Budget & Drivers sub-tab', '#healthSubnav-budget', 'Click Budget & Drivers', (_s, e) => tabIs('health') && (U()?.healthSubTab === 'budget' || e?.type === 'hlt-bdg')),
        sub('Click Baselines & Audit sub-tab', '#healthSubnav-evolution', 'Click Baselines & Audit', (_s, e) => tabIs('health') && (U()?.healthSubTab === 'evolution' || e?.type === 'hlt-evo'), { gate: true }),
      ]),
    step('setup_depts_people', '13·Setup: Teams & People', 'Admin', 'Departments, Holidays & People Directory',
      'Act 5 (Workspace Admin): AeroNova just hired an engineer and needs company shutdowns synced to every Gantt calendar.',
      'Open Setup (review Departments, FTE rates & Company Holidays), switch to People Directory, and add a new engineer name (+ Add Person).',
      'Company-wide holiday overrides defined in Setup propagate automatically into every project\'s CPM Gantt working-day calendar.',
      tabGo('data', () => G.switchDataSubTab?.('departments')), [
        sub('Open Setup tab (Departments & Holidays)', '#nav-data', 'Click Setup tab', () => tabIs('data')),
        sub('Switch to People Directory sub-tab', '#subnav-people', 'Click People Directory', () => tabIs('data') && U()?.dataSubTab === 'people', { gate: true }),
        sub('Add an engineer in People Directory', '#ppPersonNameInput,#ppAddPersonForm button[type="submit"]', 'Enter name & click + Add Person',
          (s) => pplN() > s.pc, { gate: true }),
      ], () => ({ pc: pplN() })),
    step('setup_settings', '14·Setup: Settings', 'Admin', 'Workspace Settings, Units & Modules',
      'Still as Admin: finish touring Setup by reviewing how AeroNova configures FTE math, thresholds, theme accents & optional modules.',
      'Click Workspace Settings to inspect Workdays/Week, Currency, Accent Colour & Optional Modules, then toggle Accent or click Save Settings.',
      'Customising conversion factors, warning thresholds, and toggling PBS/Gantt modules tailors PulsePlanSecure to each PMO.',
      tabGo('data', () => G.switchDataSubTab?.('settings')), [
        sub('Switch to Workspace Settings sub-tab', '#subnav-settings', 'Click Workspace Settings', () => tabIs('data') && U()?.dataSubTab === 'settings'),
        sub('Toggle Accent Colour or click Save Settings', '#accent-indigo,#accent-teal,#subtab-settings button[onclick*="saveSettingsFromTab"]', 'Toggle Accent or click Save Settings',
          (s, e) => e?.type === 'settings-save' || U()?.accentTheme !== s.acc || js(db()?.settings) !== s.set, { gate: true }),
      ], () => ({ acc: U()?.accentTheme, set: js(db()?.settings) })),
    step('sync_storage', '15·Sync: Storage & Vault', 'Admin', 'Local Storage, Finance Vault & Admin Reset',
      'Now open Data & Sync to tour AeroNova\'s offline-first architecture: 4 storage tiles (Main DB, Finance Vault, PBS folder, Gantt folder) plus Workspace Reset.',
      'Open Data & Sync (Sync & Storage sub-tab), click Open Finance Vault to inspect split encrypted cost storage, then close it.',
      'Zero cloud servers: Teams sync via OneDrive/SharePoint/Drive folders, while Split-DEK isolates confidential financial rates in an optional Finance Vault.',
      tabGo('sync', () => G.switchSyncSubTab?.('storage')), [
        sub('Open Data & Sync (Sync & Storage)', '#nav-sync', 'Click Data & Sync tab', () => tabIs('sync')),
        sub('Click "Open Finance Vault" to inspect vault', '#syncHeroFinBtn', 'Click Open Finance Vault', (_s, e) => finOpen() || e?.type === 'fin-open', { gate: true }),
        sub('Close Finance Vault dialog', '#ppFinCloseBtn,#ppFinCloseTopBtn', 'Close Finance Vault', (_s, e) => !finOpen() || e?.type === 'fin-close', { gate: true }),
      ]),
    step('sync_security_user', '16·Security & Limited User', 'Admin', 'Add a User with Limited RBAC Access',
      'Your new AeroNova engineer shouldn\'t edit budgets or workspace settings! Let\'s create a restricted Roadmap-only account.',
      'Click Security & Access, open Team Users, then pick a Limited Role ("Dept Contributor") & create a Demo Limited-Access User below (or via live form if encrypted).',
      'Wrapped-key RBAC encrypts each user\'s credentials with per-tab & Finance permissions—so contributors can\'t access restricted tabs or confidential costs.',
      () => { shut(); switchTab?.('sync'); G.switchSyncSubTab?.('security'); }, [
        sub('Switch to Security & Access sub-tab', '#syncSubnav-security', 'Click Security & Access', () => tabIs('sync') && U()?.syncSubTab === 'security'),
        sub('Click Team Users to inspect RBAC controls', '#syncHeroTeamBtn', 'Click Team Users',
          (_s, e) => e?.type === 'team-open' || Boolean($id('modalCard')?.querySelector?.('[data-pp-users-list],[data-pp-add-user-form],[data-pp-open-admin-enc]') || $id('syncMountTeamAccess')?.querySelector?.('[data-pp-users-list]')), { gate: true }),
        sub('Create a limited-access user (Contributor / No Finance)',
          '[data-pp-role-preset="contributor"],[data-pp-add-submit],[data-wt-act="demo-user-add"]',
          'Create limited-access user (or click + Create Demo Limited User)',
          (_s, e) => st.demoRbacUsers.length > 0 || e?.type === 'demo-user-added' || Boolean($id('modalCard')?.querySelector?.('[data-pp-role-preset="contributor"].border-indigo-300')), { gate: true }),
      ]),
    step('sync_exports', '17·Sync: Exports & PDF', 'Admin', 'Portable Exports & Executive Vector PDF',
      'Final stop for AeroNova Systems! Generate the weekly board pack and review JSON payload hygiene.',
      'Close the Team Users dialog, switch to Exports & Diagnostics, and click Export PDF to launch the Vector PDF pack.',
      '100% single-file offline workspace: automatic encrypted folder sync, ICS milestones, CSV exports, hygiene compacting & board-ready Vector PDFs.',
      () => { shut(); switchTab?.('sync'); G.switchSyncSubTab?.('exports'); }, [
        sub('Close modal & click Exports & Diagnostics', () => (isModalOpen?.() ? clsSel : '#syncSubnav-exports'),
          () => (isModalOpen?.() ? 'Close Team Users modal first' : 'Click Exports & Diagnostics'),
          () => !isModalOpen?.() && tabIs('sync') && U()?.syncSubTab === 'exports'),
        sub('Click Export PDF for AeroNova\'s board pack', '#syncPanel-exports button[onclick*="openExportPdfModal"]', 'Click Export PDF',
          (_s, e) => e?.type === 'sync-pdf' || Boolean($id('modalCard')?.textContent?.includes('PDF')), { gate: true }),
      ]),
  ];

  function css() {
    if (!D()?.head || $id('ppWtS')) return;
    const s = D().createElement('style'); s.id = 'ppWtS';
    s.textContent = '@keyframes wtPulse{0%,100%{box-shadow:0 0 0 4px rgba(13,148,136,.35)}50%{box-shadow:0 0 0 9px rgba(79,70,229,.22)}}.wt-sp{outline:2.5px solid #0d9488!important;outline-offset:2px;border-radius:6px;animation:wtPulse 1.45s infinite}#ppWtPin{position:fixed;left:0;top:0;margin:0;padding:.36rem .72rem;border:1.5px solid #14b8a6;border-radius:.55rem;background:#0f172a;color:#fff;font:700 12px/1.35 system-ui,sans-serif;box-shadow:0 8px 22px rgba(15,23,42,.38);pointer-events:none;z-index:2147483001;max-width:22rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#ppWtPin::after{content:"";position:absolute;left:18px;bottom:-6px;border-width:6px 6px 0;border-style:solid;border-color:#0f172a transparent transparent}#ppWtPin.below::after{bottom:auto;top:-6px;border-width:0 6px 6px;border-color:transparent transparent #0f172a}#ppWalkthroughCard{position:fixed;inset:auto auto 1rem 1rem;margin:0;padding:0;width:min(94vw,31.5rem);max-height:calc(100vh - 2rem);display:flex;flex-direction:column;z-index:2147483000;border-radius:1rem;border:1.5px solid #5eead4;background:#fff;color:#0f172a;box-shadow:0 18px 46px rgba(15,23,42,.34);font:13.5px/1.48 system-ui,sans-serif;overflow:hidden}#ppWalkthroughCard.min{width:auto;max-height:none}.wt-h,.wt-f,.wt-r{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}.wt-h,.wt-f{justify-content:space-between;flex-shrink:0}.wt-h{padding:.62rem .9rem;background:linear-gradient(135deg,#0f766e,#4f46e5);color:#fff;font-size:13px;font-weight:800}.wt-g{height:3.5px;background:#e2e8f0;flex-shrink:0}.wt-g>div{height:100%;background:#14b8a6;transition:width .25s}.wt-b{padding:.8rem .95rem;overflow-y:auto;flex:1 1 auto}.wt-b strong{font-size:15px}.wt-rl{display:inline-block;padding:.12rem .5rem;border-radius:999px;background:#eef2ff;color:#4338ca;font-size:11px;font-weight:800;margin-right:.4rem;vertical-align:middle}.wt-sc{margin:.38rem 0 0;padding:.42rem .6rem;border-radius:.48rem;background:#eef2ff;color:#312e81;font-size:12.5px;line-height:1.45;font-style:italic;border-left:3px solid #6366f1}.wt-w{margin:.36rem 0 0;font-size:12.5px;color:#334155;line-height:1.48}.wt-st{list-style:none;margin:.52rem 0 0;padding:0;display:flex;flex-direction:column;gap:.28rem}.wt-li{display:flex;align-items:flex-start;gap:.42rem;padding:.34rem .54rem;border-radius:.48rem;font-size:12.5px;border:1px solid transparent;color:#64748b}.wt-li.cur{background:#f0fdfa;border-color:#5eead4;color:#0f172a;font-weight:700}.wt-li.ok{color:#059669}.wt-t{margin-top:.5rem;padding:.4rem .6rem;border-radius:.48rem;background:#f8fafc;color:#475569;font-size:12px;line-height:1.45;border:1px solid #e2e8f0}.wt-ok{margin-top:.42rem;padding:.36rem .56rem;border-radius:.48rem;background:#d1fae5;color:#065f46;font-weight:700;font-size:12px}.wt-map{max-height:14rem;overflow-y:auto;margin:.48rem 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.32rem}.wt-mp{text-align:left;padding:.32rem .48rem;border-radius:.44rem;border:1px solid #e2e8f0;background:#f8fafc;color:#334155;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wt-mp.cur{border-color:#0d9488;background:#ccfbf1;color:#0f766e}.wt-rbac{margin-top:.52rem;padding:.55rem .65rem;border-radius:.55rem;background:#f8fafc;border:1px solid #cbd5e1;display:flex;flex-direction:column;gap:.4rem;font-size:12px}.wt-rbac input,.wt-rbac select{padding:.3rem .45rem;border-radius:.4rem;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:12px;flex:1 1 8rem;min-width:0}.wt-chips{display:flex;flex-wrap:wrap;gap:.25rem;font-size:11px}.wt-ch-on{padding:.1rem .4rem;border-radius:999px;background:#dcfce7;color:#166534;font-weight:700}.wt-ch-off{padding:.1rem .4rem;border-radius:999px;background:#fee2e2;color:#991b1b;font-weight:700}.wt-f{padding:.52rem .9rem;border-top:1px solid #e2e8f0;background:#f8fafc}.wt-k{padding:.34rem .7rem;border-radius:.48rem;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:12px;font-weight:700;cursor:pointer}.wt-x{padding:2px 8px}.wt-k:disabled{opacity:.4;cursor:default}.wt-p{background:#0d9488;border-color:#0d9488;color:#fff}html.dark #ppWalkthroughCard{background:#0f172a;color:#e2e8f0;border-color:#115e59}html.dark .wt-rl{background:rgba(79,70,229,.28);color:#c7d2fe}html.dark .wt-sc{background:rgba(79,70,229,.18);color:#e0e7ff;border-left-color:#818cf8}html.dark .wt-w{color:#cbd5e1}html.dark .wt-li.cur{background:rgba(13,148,136,.2);border-color:#14b8a6;color:#f8fafc}html.dark .wt-t,html.dark .wt-f,html.dark .wt-mp,html.dark .wt-rbac{background:#1e293b;color:#cbd5e1;border-color:#334155}html.dark .wt-rbac input,html.dark .wt-rbac select{background:#0f172a;color:#e2e8f0;border-color:#475569}html.dark .wt-k{background:#0f172a;color:#e2e8f0;border-color:#475569}';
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

  function createDemoLimitedUser(name, roleKey) {
    const clean = String(name || 'Maya Lin').trim() || 'Maya Lin';
    const rk = roleKey === 'lead' ? 'lead' : 'contributor';
    const perms = rk === 'lead'
      ? { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, fin: false }
      : { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, fin: false };
    st.demoRbacUsers.push({ name: clean, roleKey: rk, ...perms });
    const d = db();
    if (d) {
      d.peopleDirectory = Array.isArray(d.peopleDirectory) ? d.peopleDirectory : [];
      if (!d.peopleDirectory.some(p => p && String(p.name || '').toLowerCase() === clean.toLowerCase())) {
        d.peopleDirectory.push({ id: 'ppl_wt_' + st.demoRbacUsers.length, name: clean, role: rk === 'lead' ? 'Tech Lead' : 'Owner' });
      }
    }
    showToast?.(`Created Demo limited user "${clean}" (Roadmap${rk === 'lead' ? ' + Projects' : ' only'}, Finance hidden — Live DB untouched)`, 'success');
    return evaluate((lastEv = { type: 'demo-user-added' }));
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
    const pw = Math.min(352, pin.offsetWidth || 240), ph = pin.offsetHeight || 30, below = rect.top < ph + 18 && rect.bottom + ph + 18 < vh;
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
      'demo-user-add': () => createDemoLimitedUser(c.querySelector('[data-wt-demo-name]')?.value, c.querySelector('[data-wt-demo-role]')?.value),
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
    if (!c) { c = D().createElement('aside'); c.id = 'ppWalkthroughCard'; c.setAttribute('aria-label', 'Guided Company Story Walkthrough'); wireCardEvents(c); }
    if (c.parentElement !== host) host.appendChild(c);
    c.classList.toggle('min', st.minimized);
    const total = STEPS.length, s = STEPS[st.idx], xBtn = B('close', '&times;', 'wt-x'), evRes = subEval || evalSubs(s, st.snap || {}, lastEv);
    st.subIdx = evRes.activeIdx;
    const nextKey = `${st.idx}:${st.subIdx}:${st.minimized ? 1 : 0}:${st.finished ? 1 : 0}:${st.advancing ? 1 : 0}:${st.mapOpen ? 1 : 0}:${st.demoRbacUsers.length}:${evRes.states.map(x => (x ? 1 : 0)).join('')}:${rs(evRes.curSub?.spot).slice(0, 28)}`;
    if (force || nextKey !== st.renderKey) {
      st.renderKey = nextKey;
      if (st.minimized) {
        c.innerHTML = `<div class="wt-h" style="cursor:pointer" data-wt-act="min"><span>Story ${st.finished ? 'Done' : `${st.idx + 1}/${total}`} &middot; Expand</span>${xBtn}</div>`;
      } else if (st.finished) {
        c.innerHTML = H(`<span>AeroNova Story Complete!</span>${xBtn}`,
          `<strong>Completed ${st.completed.size}/${total} AeroNova Systems missions!</strong><p class="wt-w">You lived a full week inside AeroNova Systems across every workspace screen: PM (Portfolio, Milestones, PBS, Gantt, Loading Check) &rarr; Dept Lead (Roadmap FTE, Undo, Bottlenecks, Weekly Prep) &rarr; Facilitator (Monday Sync &amp; Minutes) &rarr; Director (All 4 Health Sub-Tabs + PBS &rarr; Gantt) &rarr; Admin (All 3 Setup Sub-Tabs, Sync &amp; Vault, Limited-Access RBAC User &amp; Vector PDF).</p><div class="wt-r" style="margin-top:.6rem">${B('reset', 'Restart Story', 'wt-p')}${B('setup', 'Open Live Setup')}${B('showcase', 'Showcase')}</div>`,
          `<span>Isolated Demo DB</span>${B('close', 'Finish')}`);
      } else {
        const mapHtml = st.mapOpen ? `<div class="wt-map">${STEPS.map((sp, i) => `<button type="button" class="wt-mp ${i === st.idx ? 'cur' : ''}" data-wt-jump="${i}">${st.completed.has(sp.id) ? '&#10003;' : (i === st.idx ? '&#9654;' : `${i + 1}.`)} [${esc(sp.role)}] ${esc(sp.title)}</button>`).join('')}</div>` : '';
        const listHtml = `<ul class="wt-st">${s.subs.map((sb, i) => {
          const done = evRes.states[i] || st.advancing, isCur = !done && i === evRes.activeIdx;
          return `<li class="wt-li ${done ? 'ok' : (isCur ? 'cur' : '')}"><span>${done ? '&#10003;' : (isCur ? '&#9654;' : '&#9675;')}</span><span>${esc(sb.label)}</span></li>`;
        }).join('')}</ul>`;
        const rbacHtml = s.id === 'sync_security_user'
          ? `<div class="wt-rbac"><strong>Demo Limited-Access User Simulator (Safe Sandbox)</strong><div class="wt-r"><input type="text" data-wt-demo-name value="Maya Lin" aria-label="Demo limited user name" /><select data-wt-demo-role aria-label="Demo limited role preset"><option value="contributor">Dept Contributor (Roadmap only)</option><option value="lead">Project Lead (Roadmap + Projects)</option></select>${B('demo-user-add', '+ Create Demo Limited User', 'wt-p')}</div><div class="wt-chips"><span class="wt-ch-on">&#10003; Roadmap</span><span class="wt-ch-off">&times; Health</span><span class="wt-ch-off">&times; Setup</span><span class="wt-ch-off">&times; Sync</span><span class="wt-ch-off">&times; Finance Vault</span></div></div>`
          : '';
        c.innerHTML = H(
          `<span>AeroNova Story &middot; ${esc(s.b)} (${st.idx + 1}/${total})</span><div class="wt-r">${B('map', st.mapOpen ? 'Hide Map' : 'Map', 'wt-x')}${B('min', '&minus;', 'wt-x')}${xBtn}</div>`,
          `<div><span class="wt-rl">${esc(s.role)}</span><strong>${esc(s.title)}</strong></div><div class="wt-sc">${esc(s.story)}</div><p class="wt-w"><strong>What to do:</strong> ${esc(s.what)}</p>${mapHtml}${listHtml}${rbacHtml}<div class="wt-t"><strong>Why it matters:</strong> ${esc(s.tip)}</div>${st.advancing ? '<div class="wt-ok">&#10003; Mission accomplished! Next chapter...</div>' : ''}`,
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
        ['#ppWeeklyFacilitatorBar button[onclick*="ppStepFacilitatorDept"]', 'fac-next'], ['#ppWeeklyFacilitatorBar button[onclick*="ppCopyWeeklyMeetingMinutes"]', 'fac-min'],
        ['[onclick*="openBottleneckResolverModal"]', 'b'], ['#milestonesStatusFilterPills', 'ms'],
        ['#healthSubnav-budget', 'hlt-bdg'], ['#healthSubnav-evolution', 'hlt-evo'], ['button[data-hlt-push-gantt]', 'hlt-push'],
        ['#accent-indigo,#accent-teal,#subtab-settings button[onclick*="saveSettingsFromTab"]', 'settings-save'],
        ['#syncHeroFinBtn', 'fin-open'], ['#ppFinCloseBtn,#ppFinCloseTopBtn', 'fin-close'],
        ['#syncHeroTeamBtn', 'team-open'], ['[data-pp-role-preset="contributor"],[data-pp-add-submit]', 'demo-user-added'],
        ['#syncPanel-exports button[onclick*="openExportPdfModal"]', 'sync-pdf'],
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
    st.completed = new Set(); st.demoRbacUsers = []; st.renderKey = ''; lSc = null;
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
      getState: () => ({ active: st.active, idx: st.idx, subIdx: st.subIdx, subDone: st.subDone.slice(), demoUsers: st.demoRbacUsers.length, advancing: st.advancing, finished: st.finished, minimized: st.minimized, completed: Array.from(st.completed) }),
      getSteps: () => STEPS.map(s => ({ id: s.id, role: s.role, story: s.story, title: s.title, what: s.what, tip: s.tip, subCount: s.subs.length })),
      getActiveInstruction: () => {
        if (!st.active) return null;
        const s = STEPS[st.idx], res = evalSubs(s, st.snap || {}, lastEv);
        return { stepId: s.id, role: s.role, subIndex: res.activeIdx, subLabel: res.curSub?.label || '', spot: rs(res.curSub?.spot), pin: rs(res.curSub?.pin) };
      },
      createDemoLimitedUserForTest: createDemoLimitedUser,
      forceAdvancingForTest: () => { st.advancing = true; }, emitForTest: (type, data) => evaluate((lastEv = { type, data })),
      goStep: (i) => goStep(i, true), goCurrent: () => { runGo(true); evaluate(); draw(null, true); },
      skip: () => adv(false), prev: () => goStep(Math.max(0, st.idx - 1), true), evaluate,
    };
  }
})();

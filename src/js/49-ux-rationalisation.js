/* ============================================================================
 * 49. UX RATIONALISATION: COMMAND PALETTE (CTRL+K) & SHIFT-CLICK BULK SELECT
 * ============================================================================ */
(function ppUxRationalisationModule() {
  const esc = (str) => (typeof escapeHtml === 'function'
    ? escapeHtml(String(str ?? ''))
    : String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

  function canTab(t) {
    return typeof ppCanAccessTab !== 'function' || ppCanAccessTab(t);
  }
  function canFin() {
    return typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
  }
  function isLocked() {
    return typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
  }

  function ppGetCommandPaletteItems(rawQuery = '') {
    if (isLocked()) return [];
    const q = String(rawQuery || '').trim().toLowerCase();
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const items = [];

    // 1. Navigation & Sub-tabs
    if (canTab('matrix')) {
      items.push({ id: 'tab:matrix', group: 'Navigate', label: 'Roadmap Matrix', hint: 'Main planning grid', run: () => switchTab('matrix') });
    }
    if (canTab('projects')) {
      items.push({ id: 'tab:proj:port', group: 'Navigate', label: 'Projects: Portfolio', hint: 'Projects, PBS, Gantt, MSP & Burn', run: () => { ui.projectsSubTab = 'portfolio'; switchTab('projects'); } });
      items.push({ id: 'tab:proj:ms', group: 'Navigate', label: 'Projects: Milestones & MSP', hint: 'Milestones, drift, .ics & MS Project XML', run: () => { ui.projectsSubTab = 'milestones'; switchTab('projects'); } });
    }
    if (canTab('health')) {
      items.push({ id: 'tab:health:cmd', group: 'Navigate', label: 'Health: Executive Command (KPI Battle HUD)', hint: 'Top-down trends, projections & ranked corrective actions', run: () => { ui.healthSubTab = 'command'; switchTab('health'); } });
      items.push({ id: 'tab:health:cap', group: 'Navigate', label: 'Health: Capacity & Tasks', hint: 'KPIs, Load chart, Heatmap & Say-Do', run: () => { ui.healthSubTab = 'capacity'; switchTab('health'); } });
      items.push({ id: 'tab:health:del', group: 'Navigate', label: 'Health: Delivery & Schedule', hint: 'Gantt Schedule Rollup & PBS Lead-Time Risks', run: () => { ui.healthSubTab = 'delivery'; switchTab('health'); } });
      if (canFin()) {
        items.push({ id: 'tab:health:fin', group: 'Navigate', label: 'Health: Budget & Drivers', hint: 'Burn analysis, External costs & Pareto 80/20', run: () => { ui.healthSubTab = 'budget'; switchTab('health'); } });
      }
      items.push({ id: 'tab:health:evo', group: 'Navigate', label: 'Health: Baselines & Audit', hint: 'Freeze/Pin Snapshots, Diff & Change log', run: () => { ui.healthSubTab = 'evolution'; switchTab('health'); } });
    }
    if (canTab('data')) {
      items.push({ id: 'tab:data:depts', group: 'Navigate', label: 'Setup: Departments & Holidays', hint: 'Teams, capacities, rates & shutdowns', run: () => { ui.dataSubTab = 'departments'; switchTab('data'); } });
      items.push({ id: 'tab:data:ppl', group: 'Navigate', label: 'Setup: People Directory', hint: 'Project Owners & Technical Leads', run: () => { ui.dataSubTab = 'people'; switchTab('data'); } });
      items.push({ id: 'tab:data:set', group: 'Navigate', label: 'Setup: Workspace Settings', hint: 'Units, Accent theme, 3-Level, Gantt module & Caps', run: () => { ui.dataSubTab = 'settings'; switchTab('data'); } });
    }
    if (canTab('sync')) {
      items.push({ id: 'tab:sync:stor', group: 'Navigate', label: 'Data & Sync: Sync & Storage', hint: 'Main DB, Finance Vault, PBS & Gantt folders', run: () => { ui.syncSubTab = 'storage'; switchTab('sync'); } });
      items.push({ id: 'tab:sync:sec', group: 'Navigate', label: 'Data & Sync: Security & Access', hint: 'AES-256-GCM encryption & Team Users', run: () => { ui.syncSubTab = 'security'; switchTab('sync'); } });
      items.push({ id: 'tab:sync:exp', group: 'Navigate', label: 'Data & Sync: Exports & Diagnostics', hint: 'JSON/CSV/PDF, Compaction & Debug Log', run: () => { ui.syncSubTab = 'exports'; switchTab('sync'); } });
    }

    // 2. Quick Actions
    const isWeeklyOpsOnly = typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser();
    if (canTab('matrix')) {
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:weekly_ops', group: 'Actions', label: 'Toggle Weekly Ops (Last & This Week)', hint: 'Shortcut: W · Toggle Monday meeting view ON/OFF', run: () => typeof ppToggleWeeklyOps === 'function' ? ppToggleWeeklyOps() : (typeof ppApplyMeetingPreset === 'function' && ppApplyMeetingPreset('weekly')) });
      }
      if (typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess()) {
        items.push({ id: 'act:weekly_fac', group: 'Actions', label: 'Weekly Facilitator Focus Mode (Dept-by-Dept)', hint: 'Admin · Hide menus & step through teams with [ and ]', run: () => typeof ppToggleWeeklyFacilitator === 'function' && ppToggleWeeklyFacilitator(true) });
      }
      items.push({ id: 'act:triage', group: 'Actions', label: 'Carry-Over Triage Queue (Rolled & Blocked Tasks)', hint: 'Done / Keep / Defer / Drop in 60s', run: () => typeof ppOpenCarryOverTriageModal === 'function' && ppOpenCarryOverTriageModal() });
      items.push({ id: 'act:minutes', group: 'Actions', label: 'Weekly Meeting Minutes (Edit & Share)', hint: 'Editable Markdown summary for Last & This Week — copy or download', run: () => typeof ppCopyWeeklyMeetingMinutes === 'function' && ppCopyWeeklyMeetingMinutes() });
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:monthly_preset', group: 'Actions', label: 'Monthly Loading Preset (4 Months)', hint: 'Shortcut: M · 4M dept loading grid', run: () => typeof ppApplyMeetingPreset === 'function' && ppApplyMeetingPreset('monthly') });
      }
      items.push({ id: 'act:alloc', group: 'Actions', label: 'Allocate Manpower', hint: 'Shortcut: A', run: () => typeof openAllocationModal === 'function' && openAllocationModal() });
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:today', group: 'Actions', label: 'Jump Roadmap to Today', hint: 'Shortcut: T', run: () => typeof jumpToToday === 'function' && jumpToToday() });
      }
    }
    if (canTab('sync') || canTab('health')) {
      items.push({ id: 'act:snap', group: 'Actions', label: 'Freeze Baseline Snapshot', hint: 'Save named roadmap baseline', run: () => typeof openSnapshotModal === 'function' && openSnapshotModal() });
    }
    if (!isWeeklyOpsOnly && typeof globalThis.ppOpenGanttRoadmapGapModal === 'function' && (!globalThis.__ppGantt?.core?.isGanttModuleEnabled || globalThis.__ppGantt.core.isGanttModuleEnabled())) {
      items.push({ id: 'act:gantt_loading_check', group: 'Actions', label: 'Gantt vs. Roadmap Loading Check', hint: 'Find scheduled Gantt weeks with 0 FTE allocated', run: () => globalThis.ppOpenGanttRoadmapGapModal('') });
    }
    if (!isWeeklyOpsOnly && (canTab('sync') || canTab('health') || canTab('matrix'))) {
      items.push({ id: 'act:pdf', group: 'Actions', label: 'Export Vector PDF Report', hint: 'Executive roadmap & health PDF', run: () => typeof openExportPdfModal === 'function' && openExportPdfModal() });
    }
    if (canTab('sync')) {
      items.push({ id: 'act:json', group: 'Actions', label: 'Download JSON Copy', hint: 'Portable backup file', run: () => typeof downloadJsonBackup === 'function' && downloadJsonBackup() });
    }
    items.push({ id: 'act:dark', group: 'Actions', label: 'Toggle Dark Mode', hint: 'Switch light / dark surface theme', run: () => typeof toggleDarkMode === 'function' && toggleDarkMode() });
    if (!isWeeklyOpsOnly && !(typeof ppIsStandardUser === 'function' && ppIsStandardUser()) && !(typeof ppIsSmallMobileScreen === 'function' && ppIsSmallMobileScreen())) {
      items.push({
        id: 'act:demo_walkthrough', group: 'Actions',
        label: 'Start 17-Step Company Story Walkthrough',
        hint: 'AeroNova Systems story across every tab, sub-tab & limited-user RBAC',
        run: () => typeof startDemoWalkthrough === 'function' && startDemoWalkthrough(),
      });
    }
    if (!isWeeklyOpsOnly) {
      items.push({
        id: 'act:landing_showcase', group: 'Actions',
        label: 'Open Product Showcase (Landing Page)',
        hint: 'Tailored High-Tech / Mechanical / Software / Startup interactive preview',
        run: () => typeof openLandingShowcase === 'function' && openLandingShowcase(false),
      });
      items.push({
        id: 'act:reset_showcase', group: 'Actions',
        label: 'Reset Product Showcase on Next Reload',
        hint: 'Re-enable automatic Showcase launch when reloading',
        run: () => typeof resetLandingShowcaseOnReload === 'function' && resetLandingShowcaseOnReload(),
      });
    }
    items.push({
      id: 'act:visual_guide', group: 'Actions',
      label: 'Open Visual Quick Guide (Tour)',
      hint: 'Illustrated feature overview & quick-start paths',
      run: () => typeof openWelcomeModal === 'function' && openWelcomeModal(false),
    });
    items.push({
      id: 'act:accent', group: 'Actions',
      label: `Switch Accent Colour (${typeof ui !== 'undefined' && ui.accentTheme === 'indigo' ? 'to Teal' : 'to Indigo'})`,
      hint: 'Teal brand / Indigo classic',
      run: () => typeof setAccentTheme === 'function' && setAccentTheme(ui.accentTheme === 'indigo' ? 'teal' : 'indigo'),
    });
    if ((canTab('projects') || canTab('data')) && globalThis.__ppGantt?.ui?.openMaster && (!globalThis.__ppGantt?.core?.isGanttModuleEnabled || globalThis.__ppGantt.core.isGanttModuleEnabled())) {
      items.push({
        id: 'act:master_gantt', group: 'Actions',
        label: 'Open Automatic Master Gantt',
        hint: 'Read-only portfolio Gantt generated from all available project Gantts',
        run: () => globalThis.__ppGantt.ui.openMaster(),
      });
    }

    // 3. Projects (Spotlight + PBS)
    if (db && Array.isArray(db.projects)) {
      db.projects.filter(p => p && !p.archived).forEach(p => {
        const title = `[${p.code}] ${p.name}`;
        if (canTab('matrix')) {
          items.push({
            id: `proj:spot:${p.id}`,
            group: 'Projects',
            label: `Spotlight ${title}`,
            hint: p.owner ? `Owner: ${p.owner}` : 'Highlight on Roadmap',
            run: () => {
              ui.spotlightProjId = p.id;
              ui.activeTab = 'matrix';
              persistUIPrefs();
              renderAll();
            },
          });
        }
        const allowProjTools = canTab('projects') || canTab('data');
        const pbsApi = globalThis.__ppPbsV2;
        const pbsEnabled = Boolean(pbsApi?.ui?.open && (!pbsApi?.core?.isPbsModuleEnabled || pbsApi.core.isPbsModuleEnabled()));
        if (allowProjTools && pbsEnabled) {
          items.push({
            id: `proj:pbs:${p.id}`,
            group: 'PBS Deliverables',
            label: `Open PBS — ${title}`,
            hint: 'Product Breakdown Structure',
            run: () => globalThis.__ppPbsV2.ui.open(p.id),
          });
        }
        const ganttApi = globalThis.__ppGantt;
        const ganttEnabled = Boolean(ganttApi?.ui?.open && (!ganttApi?.core?.isGanttModuleEnabled || ganttApi.core.isGanttModuleEnabled()));
        if (allowProjTools && ganttEnabled) {
          items.push({
            id: `proj:gantt:${p.id}`,
            group: 'Gantt Schedules',
            label: `Open Gantt — ${title}`,
            hint: 'CPM Schedule, Critical Path & Dependencies',
            run: () => ganttApi.ui.open(p.id),
          });
          const gCount = ganttApi?.core?.getTaskCount ? ganttApi.core.getTaskCount(p.id) : 0;
          if (gCount > 0) {
            items.push({
              id: `proj:gantt_fc:${p.id}`,
              group: 'Gantt Flowcharts',
              label: `Open Gantt Flowchart — ${title}`,
              hint: `PERT / DAG dependency diagram (${gCount} tasks)`,
              run: () => ganttApi.ui.open(p.id, { openFlowchart: true }),
            });
          }
        }
      });
    }

    // 3b. Milestones
    if (db && Array.isArray(db.milestones) && (canTab('projects') || canTab('matrix'))) {
      const projMap = new Map((db.projects || []).map(pr => [pr.id, pr]));
      db.milestones.forEach(m => {
        if (!m) return;
        const pr = projMap.get(m.projectId);
        items.push({
          id: `ms:${m.id}`,
          group: 'Milestones',
          label: `Milestone: ${m.title}${pr ? ` [${pr.code}]` : ''}`,
          hint: `${m.date || 'Unscheduled'} · ${m.status || 'Pending'}`,
          run: () => typeof openMilestoneModal === 'function' && openMilestoneModal(m.id),
        });
      });
    }

    // 4. Departments
    if (db && Array.isArray(db.departments) && canTab('matrix')) {
      db.departments.filter(Boolean).forEach(d => {
        items.push({
          id: `dept:${d.id}`,
          group: 'Departments',
          label: `Filter Dept: [${d.code}] ${d.name}`,
          hint: (d.manager || d.lead)
            ? [d.manager ? `Manager: ${d.manager}` : '', d.lead ? `Lead: ${d.lead}` : ''].filter(Boolean).join(' · ')
            : 'Filter Roadmap to department',
          run: () => {
            ui.filterDept = d.id;
            ui.activeTab = 'matrix';
            persistUIPrefs();
            renderAll();
          },
        });
      });
    }

    // 5. Saved Views
    if (canTab('matrix') && typeof getSavedViews === 'function') {
      (getSavedViews() || []).forEach(v => {
        items.push({
          id: `view:${v.id}`,
          group: 'Saved Views',
          label: `Load View: ${v.name}`,
          hint: 'Saved preset',
          run: () => typeof applySavedViewPreset === 'function' && applySavedViewPreset(v.id),
        });
      });
    }

    if (!q) return items;
    const tokens = q.split(/\s+/).filter(Boolean);
    return items.filter(it => {
      const hay = `${it.group} ${it.label} ${it.hint || ''}`.toLowerCase();
      return tokens.every(tok => hay.includes(tok));
    });
  }

  function openCommandPalette() {
    if (isLocked() || typeof showModal !== 'function') return;
    let activeIdx = 0;
    let filtered = ppGetCommandPaletteItems('');

    showModal(`
      <div class="p-4 space-y-3 text-xs">
        <h2 id="modalTitle" class="sr-only">Command Palette</h2>
        <div class="flex items-center gap-2 border-b border-slate-200 pb-2.5">
          <svg class="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
          <input id="ppCmdInput" type="text" autofocus role="combobox" aria-expanded="true" aria-controls="ppCmdResults" aria-autocomplete="list"
            placeholder="Jump to project, PBS, department, tab, or action..."
            class="flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none" aria-label="Command palette search" />
          <kbd class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-500">Esc</kbd>
        </div>
        <div id="ppCmdResults" class="space-y-1 max-h-80 overflow-y-auto pr-1" role="listbox" aria-label="Matching commands"></div>
      </div>`, 'max-w-lg');

    const inp = document.getElementById('ppCmdInput');
    const listEl = document.getElementById('ppCmdResults');
    if (!inp || !listEl) return;

    const runAt = (idx) => {
      const target = filtered[idx];
      if (!target || typeof target.run !== 'function') return;
      if (typeof closeModal === 'function') closeModal();
      if (target.id !== 'act:landing_showcase' && typeof isLandingShowcaseOpen === 'function' && isLandingShowcaseOpen() && typeof dismissLandingShowcase === 'function') {
        dismissLandingShowcase({ markWelcomeSeen: true, skipRender: true });
      }
      target.run();
    };

    const draw = () => {
      if (!filtered.length) {
        listEl.innerHTML = '<div class="py-6 text-center text-slate-400 text-xs">No matching views, projects, or actions.</div>';
        return;
      }
      if (activeIdx >= filtered.length) activeIdx = filtered.length - 1;
      if (activeIdx < 0) activeIdx = 0;
      listEl.innerHTML = filtered.slice(0, 30).map((it, idx) => `
        <button type="button" data-pp-cmd-idx="${idx}" role="option" aria-selected="${idx === activeIdx}"
          class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left transition cursor-pointer ${idx === activeIdx ? 'bg-indigo-50 border border-indigo-200 text-indigo-950' : 'border border-transparent hover:bg-slate-50 text-slate-800'}">
          <div class="min-w-0">
            <div class="font-bold text-xs truncate">${esc(it.label)}</div>
            <div class="text-[10px] text-slate-500 truncate">${esc(it.hint || '')}</div>
          </div>
          <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">${esc(it.group)}</span>
        </button>`).join('');

      listEl.querySelectorAll('[data-pp-cmd-idx]').forEach(btn => {
        btn.addEventListener('click', () => runAt(Number(btn.getAttribute('data-pp-cmd-idx'))));
      });
    };

    inp.addEventListener('input', () => {
      filtered = ppGetCommandPaletteItems(inp.value);
      activeIdx = 0;
      draw();
    });

    inp.addEventListener('keydown', (ev) => {
      const shownCount = Math.min(filtered.length, 30);
      if (ev.key === 'ArrowDown' && shownCount > 0) {
        ev.preventDefault();
        activeIdx = (activeIdx + 1) % shownCount;
        draw();
      } else if (ev.key === 'ArrowUp' && shownCount > 0) {
        ev.preventDefault();
        activeIdx = (activeIdx - 1 + shownCount) % shownCount;
        draw();
      } else if (ev.key === 'Enter' && shownCount > 0) {
        ev.preventDefault();
        runAt(activeIdx);
      }
    });

    draw();
    setTimeout(() => inp.focus(), 10);
  }

  /* ---------- Universal Shift-Click Range Selection & Esc Clear ---------- */
  const BULK_CB_SELECTOR = '[data-pp-bulk-row], [data-pbs-sel], [data-pp-sel-ext], [data-pp-sel-ov], [data-pp-sel-snap], [data-pp-sel-view], [data-pp-sel-user], [data-pp-sel-task]';
  const lastAnchorByScope = typeof WeakMap !== 'undefined' ? new WeakMap() : new Map();
  let lastPbsAnchorId = '';

  function ppApplyShiftRangeSelection(checkboxList, anchorEl, targetEl, targetChecked) {
    if (!Array.isArray(checkboxList) || !anchorEl || !targetEl) return 0;
    const iA = checkboxList.indexOf(anchorEl);
    const iB = checkboxList.indexOf(targetEl);
    if (iA < 0 || iB < 0) return 0;
    const lo = Math.min(iA, iB);
    const hi = Math.max(iA, iB);
    let updated = 0;
    for (let i = lo; i <= hi; i++) {
      const cb = checkboxList[i];
      if (!cb || cb.disabled) continue;
      if (Boolean(cb.checked) !== Boolean(targetChecked)) {
        cb.checked = Boolean(targetChecked);
        updated++;
      }
    }
    return updated;
  }

  function findBulkScope(cb) {
    if (!cb || typeof cb.closest !== 'function') return null;
    return cb.closest('table, #snapshotsList, #ppSavedViewsList, [data-pp-users-list], #mAllocTasksWrap, #tab-projects, #tab-data, #ppPbsDialog') || document;
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', (e) => {
      const cb = e.target && e.target.matches && e.target.matches(BULK_CB_SELECTOR) ? e.target : null;
      if (!cb || cb.disabled) return;
      const scope = findBulkScope(cb);
      if (!scope) return;
      const list = Array.from(scope.querySelectorAll(BULK_CB_SELECTOR)).filter(x => !x.disabled);
      const pbsId = cb.getAttribute('data-pbs-sel');
      if (pbsId && globalThis.__ppPbsV2?.ui?.toggleSelectId) {
        const targetChecked = Boolean(cb.checked);
        const anchorCb = lastPbsAnchorId ? list.find(x => x.getAttribute('data-pbs-sel') === lastPbsAnchorId) : null;
        if (e.shiftKey && anchorCb && anchorCb !== cb) {
          const iA = list.indexOf(anchorCb);
          const iB = list.indexOf(cb);
          if (iA >= 0 && iB >= 0) {
            for (let i = Math.min(iA, iB); i <= Math.max(iA, iB); i++) {
              const idVal = list[i]?.getAttribute('data-pbs-sel');
              if (idVal) {
                list[i].checked = targetChecked;
                globalThis.__ppPbsV2.ui.toggleSelectId(idVal, targetChecked);
              }
            }
          }
        }
        lastPbsAnchorId = pbsId;
        return;
      }

      const prevAnchor = lastAnchorByScope.get(scope);
      if (e.shiftKey && prevAnchor && prevAnchor !== cb && list.includes(prevAnchor)) {
        const targetChecked = Boolean(cb.checked);
        ppApplyShiftRangeSelection(list, prevAnchor, cb, targetChecked);
        list.forEach(item => {
          if (item !== cb && typeof Event === 'function') {
            item.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
      }
      lastAnchorByScope.set(scope, cb);
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const cb = document.activeElement && document.activeElement.matches && document.activeElement.matches(BULK_CB_SELECTOR)
        ? document.activeElement
        : null;
      if (!cb) return;
      const scope = findBulkScope(cb);
      if (!scope) return;
      const checkedCbs = Array.from(scope.querySelectorAll(BULK_CB_SELECTOR)).filter(x => x.checked && !x.disabled);
      if (!checkedCbs.length) return;
      e.stopPropagation();
      checkedCbs.forEach(x => {
        x.checked = false;
        if (typeof Event === 'function') x.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }

  globalThis.ppGetCommandPaletteItems = ppGetCommandPaletteItems;
  globalThis.openCommandPalette = openCommandPalette;
  globalThis.ppApplyShiftRangeSelection = ppApplyShiftRangeSelection;
})();

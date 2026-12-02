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
    if (canTab('health')) {
      items.push({ id: 'tab:health:cap', group: 'Navigate', label: 'Health: Capacity & Tasks', hint: 'KPIs, Load chart, Heatmap & Say-Do', run: () => { ui.healthSubTab = 'capacity'; switchTab('health'); } });
      if (canFin()) {
        items.push({ id: 'tab:health:fin', group: 'Navigate', label: 'Health: Budget & PBS Risks', hint: 'Burn analysis, External costs, Pareto & Lead-time', run: () => { ui.healthSubTab = 'budget'; switchTab('health'); } });
      }
      items.push({ id: 'tab:health:evo', group: 'Navigate', label: 'Health: Snapshots & Audit', hint: 'Snapshot comparison & Change log', run: () => { ui.healthSubTab = 'evolution'; switchTab('health'); } });
    }
    if (canTab('data')) {
      items.push({ id: 'tab:data:depts', group: 'Navigate', label: 'Setup: Departments', hint: 'Departments, rates & holidays', run: () => { ui.dataSubTab = 'departments'; switchTab('data'); } });
      items.push({ id: 'tab:data:projs', group: 'Navigate', label: 'Setup: Projects & PBS', hint: 'Projects, owners & PBS editor', run: () => { ui.dataSubTab = 'projects'; switchTab('data'); } });
      items.push({ id: 'tab:data:ms', group: 'Navigate', label: 'Setup: Milestones', hint: 'Milestones & MS Project import', run: () => { ui.dataSubTab = 'milestones'; switchTab('data'); } });
    }
    if (canTab('sync')) {
      items.push({ id: 'tab:sync', group: 'Navigate', label: 'Sync, Security & Snapshots', hint: 'Shared files, encryption & backups', run: () => switchTab('sync') });
    }

    // 2. Quick Actions
    if (canTab('matrix')) {
      const isWeeklyOpsOnly = typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser();
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:weekly_ops', group: 'Actions', label: 'Toggle Weekly Ops (Last & This Week)', hint: 'Shortcut: W · Toggle Monday meeting view ON/OFF', run: () => typeof ppToggleWeeklyOps === 'function' ? ppToggleWeeklyOps() : (typeof ppApplyMeetingPreset === 'function' && ppApplyMeetingPreset('weekly')) });
      }
      if (typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess()) {
        items.push({ id: 'act:weekly_fac', group: 'Actions', label: 'Weekly Facilitator Focus Mode (Dept-by-Dept)', hint: 'Admin · Hide menus & step through teams with [ and ]', run: () => typeof ppToggleWeeklyFacilitator === 'function' && ppToggleWeeklyFacilitator(true) });
      }
      items.push({ id: 'act:triage', group: 'Actions', label: 'Carry-Over Triage Queue (Rolled & Blocked Tasks)', hint: 'Done / Keep / Defer / Drop in 60s', run: () => typeof ppOpenCarryOverTriageModal === 'function' && ppOpenCarryOverTriageModal() });
      items.push({ id: 'act:minutes', group: 'Actions', label: 'Copy Weekly Meeting Minutes', hint: 'Markdown summary for Last & This Week', run: () => typeof ppCopyWeeklyMeetingMinutes === 'function' && ppCopyWeeklyMeetingMinutes() });
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:monthly_preset', group: 'Actions', label: 'Monthly Loading Preset (4 Months)', hint: 'Shortcut: M · 4M dept loading grid', run: () => typeof ppApplyMeetingPreset === 'function' && ppApplyMeetingPreset('monthly') });
      }
      items.push({ id: 'act:alloc', group: 'Actions', label: 'Allocate Manpower', hint: 'Shortcut: A', run: () => typeof openAllocationModal === 'function' && openAllocationModal() });
      if (!isWeeklyOpsOnly) {
        items.push({ id: 'act:today', group: 'Actions', label: 'Jump Roadmap to Today', hint: 'Shortcut: T', run: () => typeof jumpToToday === 'function' && jumpToToday() });
      }
    }
    items.push({ id: 'act:snap', group: 'Actions', label: 'Freeze Baseline Snapshot', hint: 'Save named roadmap baseline', run: () => typeof openSnapshotModal === 'function' && openSnapshotModal() });
    items.push({ id: 'act:pdf', group: 'Actions', label: 'Export Vector PDF Report', hint: 'Executive roadmap & health PDF', run: () => typeof openExportPdfModal === 'function' && openExportPdfModal() });
    items.push({ id: 'act:json', group: 'Actions', label: 'Download JSON Copy', hint: 'Portable backup file', run: () => typeof downloadJsonBackup === 'function' && downloadJsonBackup() });
    items.push({ id: 'act:dark', group: 'Actions', label: 'Toggle Dark Mode', hint: 'Switch light / dark surface theme', run: () => typeof toggleDarkMode === 'function' && toggleDarkMode() });
    items.push({
      id: 'act:accent', group: 'Actions',
      label: `Switch Accent Colour (${typeof ui !== 'undefined' && ui.accentTheme === 'indigo' ? 'to Teal' : 'to Indigo'})`,
      hint: 'Teal brand / Indigo classic',
      run: () => typeof setAccentTheme === 'function' && setAccentTheme(ui.accentTheme === 'indigo' ? 'teal' : 'indigo'),
    });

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
        if (canTab('data') && globalThis.__ppPbsV2?.ui?.open) {
          items.push({
            id: `proj:pbs:${p.id}`,
            group: 'PBS Deliverables',
            label: `Open PBS — ${title}`,
            hint: 'Product Breakdown Structure',
            run: () => globalThis.__ppPbsV2.ui.open(p.id),
          });
        }
      });
    }

    // 4. Departments
    if (db && Array.isArray(db.departments) && canTab('matrix')) {
      db.departments.filter(Boolean).forEach(d => {
        items.push({
          id: `dept:${d.id}`,
          group: 'Departments',
          label: `Filter Dept: [${d.code}] ${d.name}`,
          hint: d.manager ? `Manager: ${d.manager}` : 'Filter Roadmap to department',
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
    return cb.closest('table, #snapshotsList, #ppSavedViewsList, [data-pp-users-list], #mAllocTasksWrap, #tab-data, #ppPbsDialog') || document;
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

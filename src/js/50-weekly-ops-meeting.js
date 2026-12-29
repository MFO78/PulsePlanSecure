/* ============================================================================
 * 50. WEEKLY OPS SUITE (MONDAY CADENCE: LAST WEEK + THIS WEEK)
 * ============================================================================
 * Streamlines Monday weekly department loading & task allocation meetings:
 * - One-click Meeting Presets (Weekly Ops: Last + This Week, Monthly, Timeline)
 * - Pre-Meeting Check-In Readiness indicator per department
 * - Dept-by-Dept Weekly Facilitator Walkthrough ([ / ] shortcuts + Quick Capture)
 * - 60-Second Carry-Over & Blocker Triage Queue
 * - One-Click Weekly Meeting Minutes Markdown generator & clipboard export
 * ============================================================================ */
(function ppWeeklyOpsMeetingModule() {
  const esc = (str) => (typeof escapeHtml === 'function'
    ? escapeHtml(String(str ?? ''))
    : String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

  const READINESS_WINDOW_MS = 5 * 24 * 60 * 60 * 1000; // 5 days (120 hours)
  let _preFacilitatorState = null;
  let _preWeeklyOpsState = null;
  const _triageAcknowledgedIds = new Set();
  let _triageScopeDeptId = 'all';
  let _triageOwnerFilter = 'all';
  let _triageSortBy = 'priority';
  let _triageSessionIds = [];
  const _triageDecisions = new Map();
  let _triageExpanded = false;
  let _facCapMobOpen = false;

  function ppToggleMobileFacCapture() {
    _facCapMobOpen = !_facCapMobOpen;
    const bar = typeof document !== 'undefined' ? document.getElementById('ppWeeklyFacilitatorBar') : null;
    if (bar) bar.classList.toggle('is-mob-open', _facCapMobOpen);
    const btn = typeof document !== 'undefined' ? document.getElementById('ppFacCapMobToggle') : null;
    if (btn) btn.setAttribute('aria-expanded', _facCapMobOpen ? 'true' : 'false');
    return _facCapMobOpen;
  }

  function ensureInTriageSession(taskId) {
    if (taskId && !_triageSessionIds.includes(taskId)) _triageSessionIds.push(taskId);
  }
  function seedTriageSessionForScope(db, scopeDeptId) {
    _triageDecisions.clear();
    _triageSessionIds = ppGetCarryOverTriageItems(db, scopeDeptId).map(t => t.id);
  }

  /* ---------- A. Monday Meeting Window & One-Click Presets ---------- */
  function ppGetMondayWeeklyWindow(todayWeek) {
    const curWeek = (typeof todayWeek === 'string' && /^\d{4}-W\d{2}$/.test(todayWeek.trim()))
      ? todayWeek.trim()
      : (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '2026-W01');
    const prevWeek = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(curWeek, -1) : curWeek;
    const nextWeek = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(curWeek, 1) : curWeek;
    return { prevWeek, curWeek, nextWeek };
  }

  function ppIsWeeklyOpsActive() {
    if (typeof ui === 'undefined' || !ui) return false;
    return Boolean(ui.weeklyOpsFocusMode);
  }

  function snapshotCurrentMatrixView() {
    const activeHor = typeof getActiveHorizon === 'function' ? getActiveHorizon() : (Number(ui.horizon) || 4);
    return {
      axis: ui.axis || 'department',
      timeUnit: ui.timeUnit || 'month',
      horizon: activeHor,
      startMonth: ui.startMonth,
      startWeek: ui.startWeek,
      compactRowLabels: Boolean(ui.compactRowLabels),
      matrixSettingsOpen: Boolean(ui.matrixSettingsOpen),
      filterDept: ui.filterDept || 'all',
    };
  }

  function restoreMatrixViewSnapshot(snap, opts = {}) {
    const preserveTimeline = opts.preserveTimeline !== false;
    if (!snap) {
      if (!preserveTimeline) {
        ui.axis = 'department';
        ui.timeUnit = 'month';
        ui.horizon = 4;
        ui.startMonth = typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : ui.startMonth;
      }
      ui.filterDept = 'all';
      return;
    }
    if (!preserveTimeline) {
      ui.axis = snap.axis || 'department';
      ui.timeUnit = snap.timeUnit || 'month';
      ui.horizon = Number(snap.horizon) || 4;
      if (snap.startMonth) ui.startMonth = snap.startMonth;
      if (snap.startWeek) ui.startWeek = snap.startWeek;
    }
    if (snap.compactRowLabels !== undefined) ui.compactRowLabels = Boolean(snap.compactRowLabels);
    if (snap.matrixSettingsOpen !== undefined) ui.matrixSettingsOpen = Boolean(snap.matrixSettingsOpen);
    ui.filterDept = snap.filterDept || 'all';
  }

  function ppToggleWeeklyOps(forceState) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof ui === 'undefined' || !ui) return;
    const currentlyActive = ppIsWeeklyOpsActive();
    const nextOn = forceState !== undefined ? Boolean(forceState) : !currentlyActive;
    if (!nextOn && typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser()) return;

    if (nextOn) {
      if (!currentlyActive) {
        _preWeeklyOpsState = snapshotCurrentMatrixView();
      }
      ppApplyMeetingPreset('weekly');
      return;
    }

    if (ui.weeklyFacilitatorMode) {
      ui.weeklyFacilitatorMode = false;
      _preFacilitatorState = null;
    }
    ui.weeklyOpsFocusMode = false;
    const snap = _preWeeklyOpsState;
    _preWeeklyOpsState = null;
    restoreMatrixViewSnapshot(snap, { preserveTimeline: true });
    ui.meetingPreset = '';
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.remove('pp-facilitator-focus');
      document.documentElement.classList.remove('pp-weekly-ops-focus');
    }
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    if (typeof renderAll === 'function') renderAll();
    if (typeof showToast === 'function') showToast('Exited Weekly Ops Focus Mode', 'info');
  }

  function resolveWeeklyOpsDefaultDept() {
    const activeDb = (typeof getActiveDB === 'function' ? getActiveDB() : null) || (typeof liveDB !== 'undefined' ? liveDB : null);
    const authDb = (typeof liveDB !== 'undefined' && liveDB) ? liveDB : activeDb;
    if (!activeDb || typeof ppResolveUserDepartment !== 'function') return null;
    const sess = typeof ppGetAuthSession === 'function' ? ppGetAuthSession() : null;
    let candidate = null;
    if (sess && sess.mode === 'user' && sess.userId) {
      const users = authDb && authDb.accessControl && Array.isArray(authDb.accessControl.users) ? authDb.accessControl.users : [];
      const userRec = users.find(u => u && u.id === sess.userId);
      candidate = userRec || { name: sess.userName || (typeof ui !== 'undefined' ? ui.userName : '') || '', roleTitle: sess.roleTitle || '', defaultDeptId: '' };
    } else {
      const liveName = (typeof ui !== 'undefined' && ui && ui.userName) || '';
      const resolvedName = (sess && sess.mode === 'admin') ? (sess.userName || liveName) : (liveName || (sess && sess.userName) || '');
      candidate = { name: resolvedName, roleTitle: (sess && sess.roleTitle) || '', defaultDeptId: '' };
    }
    return ppResolveUserDepartment(candidate, activeDb);
  }

  function ppApplyMeetingPreset(preset) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof ui === 'undefined' || !ui) return;
    const mode = ['weekly', 'monthly', 'timeline'].includes(preset) ? preset : 'weekly';
    if (mode !== 'weekly' && typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser()) return;

    if (mode === 'weekly') {
      if (typeof ppEnsureStartupViewApplied === 'function') ppEnsureStartupViewApplied();
      if (!ppIsWeeklyOpsActive()) {
        _preWeeklyOpsState = snapshotCurrentMatrixView();
      }
      const win = ppGetMondayWeeklyWindow();
      ui.weeklyOpsFocusMode = true;
      ui.weeklyFacilitatorMode = false;
      _preFacilitatorState = null;
      ui.activeTab = 'matrix';
      ui.axis = 'department';
      ui.timeUnit = 'week';
      ui.horizon = 2;
      ui.startWeek = win.prevWeek;
      ui.compactRowLabels = true;
      ui.matrixSettingsOpen = false;
      ui.showCellComments = true;
      ui.meetingPreset = 'weekly';
      if (!ui.filterDept || ui.filterDept === 'all') {
        const matchedDept = resolveWeeklyOpsDefaultDept();
        if (matchedDept && matchedDept.id) ui.filterDept = matchedDept.id;
      }
      if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
        document.documentElement.classList.remove('pp-facilitator-focus');
        document.documentElement.classList.add('pp-weekly-ops-focus');
      }
      if (typeof persistUIPrefs === 'function') persistUIPrefs();
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') {
        showToast(`Weekly Ops Focus ON: Last Week (${win.prevWeek}) + This Week (${win.curWeek}) — Esc or W to exit`, 'info');
      }
      return;
    }

    // Monthly / Timeline presets exit focus/facilitator modes if active
    _preWeeklyOpsState = null;
    ui.weeklyOpsFocusMode = false;
    if (ui.weeklyFacilitatorMode) {
      ui.weeklyFacilitatorMode = false;
      ui.filterDept = (_preFacilitatorState && _preFacilitatorState.filterDept) ? _preFacilitatorState.filterDept : 'all';
      _preFacilitatorState = null;
    }
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.remove('pp-facilitator-focus');
      document.documentElement.classList.remove('pp-weekly-ops-focus');
    }

    ui.activeTab = 'matrix';
    ui.timeUnit = 'month';
    ui.startMonth = typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : ui.startMonth;
    ui.matrixSettingsOpen = false;
    if (mode === 'monthly') {
      ui.axis = 'department';
      ui.horizon = 4;
      ui.meetingPreset = 'monthly';
      if (typeof persistUIPrefs === 'function') persistUIPrefs();
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') showToast('Monthly Loading view (4 months)', 'info');
      return;
    }

    ui.axis = 'timeline';
    ui.horizon = 6;
    ui.meetingPreset = 'timeline';
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    if (typeof renderAll === 'function') renderAll();
    if (typeof showToast === 'function') showToast('Portfolio Timeline view (6 months)', 'info');
  }

  /* ---------- B. Pre-Meeting Check-In Readiness Tracking ---------- */
  function ppRecordDeptCheckIn(deptId, db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    if (!deptId || !db || typeof db !== 'object') return null;
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    if (!db.settings.deptLastCheckIn || typeof db.settings.deptLastCheckIn !== 'object' || Array.isArray(db.settings.deptLastCheckIn)) {
      db.settings.deptLastCheckIn = {};
    }
    const stamp = {
      at: new Date().toISOString(),
      by: String((typeof ui !== 'undefined' && ui && ui.userName) || 'User').trim().slice(0, 80),
      week: typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '',
    };
    db.settings.deptLastCheckIn[deptId] = stamp;
    return stamp;
  }

  function formatRelativeAge(diffMs) {
    const mins = Math.max(0, Math.floor(diffMs / 60000));
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 48) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function ppGetDeptCheckInReadiness(dept, db = (typeof getActiveDB === 'function' ? getActiveDB() : null), nowMs = Date.now()) {
    const deptId = dept && dept.id ? dept.id : '';
    const empty = {
      ready: false,
      lastAt: '',
      by: '',
      ageLabel: 'Not updated this week',
      tooltip: `${dept ? dept.name : 'Department'} — Update pending for this week`,
    };
    if (!deptId || !db) return empty;

    let bestMs = 0;
    let bestAt = '';
    let bestBy = '';

    const consider = (iso, by = '') => {
      if (!iso) return;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms) || ms <= 0) return;
      if (ms > bestMs) {
        bestMs = ms;
        bestAt = iso;
        bestBy = String(by || '').trim();
      }
    };

    const recorded = db.settings && db.settings.deptLastCheckIn && db.settings.deptLastCheckIn[deptId];
    if (recorded && recorded.at) consider(recorded.at, recorded.by || '');

    if (Array.isArray(db.allocationTasks)) {
      db.allocationTasks.forEach(t => {
        if (!t || t.deptId !== deptId) return;
        consider(t.updatedAt || t.doneAt || t.createdAt, t.owner || '');
      });
    }

    if (Array.isArray(db.changeLog) && dept) {
      const codeNeedle = dept.code ? `[${dept.code}` : '';
      const nameNeedle = dept.name ? `${dept.name} ->` : '';
      for (let i = 0; i < Math.min(80, db.changeLog.length); i++) {
        const entry = db.changeLog[i];
        if (!entry || !entry.timestamp) continue;
        const sum = String(entry.summary || '');
        if ((codeNeedle && sum.includes(codeNeedle)) || (nameNeedle && sum.includes(nameNeedle))) {
          consider(entry.timestamp, entry.user || '');
        }
      }
    }

    if (!bestMs) return empty;
    const diff = Math.max(0, nowMs - bestMs);
    const ready = diff <= READINESS_WINDOW_MS;
    const age = formatRelativeAge(diff);
    const byTxt = bestBy ? ` · ${bestBy}` : '';
    return {
      ready,
      lastAt: bestAt,
      by: bestBy,
      ageLabel: ready ? `Updated ${age}${byTxt}` : `Last edit ${age}`,
      tooltip: `${dept.name}: ${ready ? 'Updated' : 'Update pending'} (${ready ? 'updated ' : 'last edit '}${age}${bestBy ? ' by ' + bestBy : ''})`,
    };
  }

  function ppRenderDeptReadinessDotHtml(dept, db, compact = false) {
    if (!dept) return '';
    const r = ppGetDeptCheckInReadiness(dept, db);
    if (compact) {
      return `<span class="pp-readiness-dot ${r.ready ? 'is-ready' : 'is-pending'}" title="${esc(r.tooltip)}" aria-label="${esc(r.tooltip)}"></span>`;
    }
    return `<span class="pp-readiness-pill ${r.ready ? 'is-ready' : 'is-pending'}" title="${esc(r.tooltip)}">
      <span class="pp-readiness-dot ${r.ready ? 'is-ready' : 'is-pending'}" aria-hidden="true"></span>
      <span>${r.ready ? esc(r.ageLabel) : 'Update pending'}</span>
    </span>`;
  }

  /* ---------- C. Weekly Meeting Facilitator Mode (Dept Walkthrough, Admin Only) ---------- */
  function canFacilitate() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    return typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
  }

  function getSortedDeptsSafe(db) {
    if (!db || !Array.isArray(db.departments)) return [];
    return typeof getSortedDepartments === 'function' ? getSortedDepartments(db) : db.departments.filter(Boolean);
  }

  function ppToggleWeeklyFacilitator(forceState) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof ui === 'undefined' || !ui) return;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const depts = getSortedDeptsSafe(db);
    const nextOn = forceState !== undefined ? Boolean(forceState) : !Boolean(ui.weeklyFacilitatorMode);

    if (nextOn) {
      if (!canFacilitate()) {
        ui.weeklyFacilitatorMode = false;
        if (typeof persistUIPrefs === 'function') persistUIPrefs();
        if (typeof renderAll === 'function') renderAll();
        if (typeof showToast === 'function') showToast('Weekly Facilitator Mode is restricted to Administrators.', 'warning');
        return;
      }
      if (!depts.length) {
        if (typeof showToast === 'function') showToast('Add at least one department in Setup before starting Weekly Facilitator.', 'warning');
        return;
      }
      if (!ui.weeklyFacilitatorMode) {
        _preFacilitatorState = snapshotCurrentMatrixView();
      }
      const win = ppGetMondayWeeklyWindow();
      const targetDept = (ui.filterDept && ui.filterDept !== 'all' && depts.some(d => d.id === ui.filterDept))
        ? ui.filterDept
        : depts[0].id;
      ui.weeklyOpsFocusMode = false;
      ui.weeklyFacilitatorMode = true;
      ui.meetingPreset = 'weekly';
      ui.activeTab = 'matrix';
      ui.axis = 'department';
      ui.timeUnit = 'week';
      ui.horizon = 2;
      ui.startWeek = win.prevWeek;
      ui.compactRowLabels = true;
      ui.matrixSettingsOpen = false;
      ui.showCellComments = true;
      ui.filterDept = targetDept;
      if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
        document.documentElement.classList.remove('pp-weekly-ops-focus');
        document.documentElement.classList.add('pp-facilitator-focus');
      }
      if (typeof persistUIPrefs === 'function') persistUIPrefs();
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') {
        const dObj = depts.find(d => d.id === targetDept);
        showToast(`Weekly Focus Mode: ${dObj ? dObj.name : ''} (Last + This Week · [ / ] to step · Esc to exit)`, 'info');
      }
      return;
    }

    ui.weeklyFacilitatorMode = false;
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.remove('pp-facilitator-focus');
    }
    if (_preFacilitatorState) {
      restoreMatrixViewSnapshot(_preFacilitatorState, { preserveTimeline: true });
      _preFacilitatorState = null;
    } else {
      ui.filterDept = 'all';
    }
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    if (typeof renderAll === 'function') renderAll();
  }

  function ppSelectFacilitatorDept(deptId) {
    if (typeof ui === 'undefined' || !ui || !deptId) return;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const depts = getSortedDeptsSafe(db);
    if (!depts.some(d => d.id === deptId)) return;
    ui.filterDept = deptId;
    if (!ui.weeklyFacilitatorMode) ui.weeklyFacilitatorMode = true;
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    if (typeof renderAll === 'function') renderAll();
  }

  function ppStepFacilitatorDept(delta = 1) {
    if (typeof ui === 'undefined' || !ui) return;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const depts = getSortedDeptsSafe(db);
    if (!depts.length) return;
    const step = delta >= 0 ? 1 : -1;
    let idx = depts.findIndex(d => d.id === ui.filterDept);
    if (idx < 0) idx = 0;
    else idx = (idx + step + depts.length) % depts.length;
    ppSelectFacilitatorDept(depts[idx].id);
  }

  function buildOwnerSelectOptions(db, deptObj, selected = '') {
    const codeByKey = new Map();
    (db?.peopleDirectory || []).forEach(p => {
      const clean = String(p && p.name || '').trim();
      if (!clean) return;
      const code = String(p.code || '').trim().toUpperCase();
      const key = clean.toLowerCase();
      if (!codeByKey.has(key) || code) codeByKey.set(key, code);
    });
    const names = [];
    const seen = new Set();
    const push = (val) => {
      const clean = String(val || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      names.push(clean);
    };
    if (deptObj && deptObj.manager) push(deptObj.manager);
    if (deptObj && deptObj.lead) push(deptObj.lead);
    const dirList = Array.isArray(db?.peopleDirectory) ? db.peopleDirectory : [];
    if (deptObj && deptObj.id) {
      dirList.forEach(p => { if (p && p.deptId === deptObj.id) push(p.name); });
    }
    dirList.forEach(p => push(p && p.name));
    if (selected) push(selected);
    return `<option value="">Owner (opt.)</option>` + names.map(n => {
      const code = codeByKey.get(n.toLowerCase()) || '';
      const lbl = `${code ? `[${code}] ` : ''}@${n}`;
      return `<option value="${esc(n)}" ${selected === n ? 'selected' : ''}>${esc(lbl)}</option>`;
    }).join('');
  }

  function getUpcomingDeptMilestones(db, deptId, nowMs = Date.now()) {
    if (!db || !Array.isArray(db.milestones)) return [];
    const startIso = new Date(nowMs - 86400000).toISOString().slice(0, 10);
    const endIso = new Date(nowMs + 14 * 86400000).toISOString().slice(0, 10);
    const win = ppGetMondayWeeklyWindow();

    // Include milestones assigned directly to this dept OR belonging to a project active in this dept around this window
    const deptActiveProjIds = new Set();
    Object.keys(db.allocations || {}).forEach(k => {
      const [d, p, wk] = k.split('::');
      if (d === deptId && (wk === win.prevWeek || wk === win.curWeek || wk === win.nextWeek) && Number(db.allocations[k]) > 0) {
        deptActiveProjIds.add(p);
      }
    });

    return db.milestones
      .filter(m => m && m.date && m.date >= startIso && m.date <= endIso && (m.deptId === deptId || deptActiveProjIds.has(m.projectId)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  function ppToggleWeeklyOpsAlign(forceState) {
    if (typeof ui === 'undefined' || !ui) return false;
    const next = forceState !== undefined ? Boolean(forceState) : (ui.weeklyOpsAlignMode === false);
    ui.weeklyOpsAlignMode = next;
    if (typeof persistUIPrefs === 'function') persistUIPrefs();
    if (typeof renderAll === 'function') renderAll();
    if (typeof showToast === 'function') {
      showToast(
        next
          ? 'LW↔TW alignment active — new allocations & tasks are inserted in priority & numerical/alphabetical order, not at the bottom of the list.'
          : 'Switched to default compact alignment — newly added allocations & tasks appear at the bottom until refresh.',
        'info'
      );
    }
    return next;
  }

  function renderWeeklyOpsAlignToggleBtn() {
    const alignOn = typeof ui === 'undefined' || !ui || ui.weeklyOpsAlignMode !== false;
    const cls = alignOn
      ? 'px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 text-[11px] font-bold transition whitespace-nowrap'
      : 'px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-[11px] font-semibold transition whitespace-nowrap';
    const title = alignOn
      ? 'LW↔TW alignment is ON (new allocations & tasks are placed in priority & numerical/alphabetical order, not at the bottom). Click to switch to Default alignment.'
      : 'Default compact alignment is ON (new allocations & tasks appear at the bottom until refresh). Click to align Last Week & This Week horizontally.';
    return `<button type="button" data-pp-wops-align-toggle="1" aria-pressed="${alignOn ? 'true' : 'false'}" onclick="ppToggleWeeklyOpsAlign()" title="${title}" class="${cls}">${alignOn ? 'Align: LW&harr;TW' : 'Align: Default'}</button>`;
  }

  function renderWeeklyOpsAlignNoticeHtml() {
    const alignOn = typeof ui === 'undefined' || !ui || ui.weeklyOpsAlignMode !== false;
    if (!alignOn) return '';
    return `<div data-pp-wops-align-notice="1" role="status" class="mt-1.5 px-2.5 py-1 rounded-lg border border-indigo-200/80 bg-indigo-50/70 text-[10.5px] font-medium text-indigo-900">
      LW&harr;TW alignment active: new allocations &amp; tasks are placed in priority &amp; numerical/alphabetical order rather than at the bottom of the list.
    </div>`;
  }

  function ppRenderWeeklyOpsFocusBar(db, periods, visibleProjs) {
    if (typeof ui === 'undefined' || !ui || !ui.weeklyOpsFocusMode) return '';
    const depts = getSortedDeptsSafe(db);
    const win = ppGetMondayWeeklyWindow();
    const prevShort = win.prevWeek.split('-')[1] || win.prevWeek;
    const curShort = win.curWeek.split('-')[1] || win.curWeek;
    const deptScopeIds = (ui.filterDept && ui.filterDept !== 'all') ? [ui.filterDept] : depts.map(d => d.id);
    const projIds = (visibleProjs || getSortedProjects(db).filter(p => p && !p.archived)).map(p => p.id);
    const hasTasks = Boolean(db && Array.isArray(db.allocationTasks) && db.allocationTasks.length > 0);
    const stats = hasTasks && typeof ppComputeWeeklyTaskStats === 'function'
      ? ppComputeWeeklyTaskStats(db, [win.prevWeek, win.curWeek], 'week', deptScopeIds, projIds)
      : null;
    const scopeDeptKey = (ui.filterDept && ui.filterDept !== 'all') ? ui.filterDept : 'all';
    const triageCount = hasTasks ? ppGetCarryOverTriageItems(db, scopeDeptKey).length : 0;
    const activeTaskFilter = ui.taskFilter || 'all';
    const filterPill = (mode, label) => {
      const on = activeTaskFilter === mode;
      return `<button type="button" onclick="ppSetTaskFilter('${mode}')" class="px-2 py-0.5 rounded-full border text-[10.5px] font-bold transition ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50'}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
    };
    const scopeDeptAttr = (ui.filterDept && ui.filterDept !== 'all') ? `'${esc(ui.filterDept)}'` : `'all'`;
    const deptOptionsHtml = `<option value="all" ${!ui.filterDept || ui.filterDept === 'all' ? 'selected' : ''}>All Departments (${depts.length})</option>` +
      depts.map(d => `<option value="${esc(d.id)}" ${ui.filterDept === d.id ? 'selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('');

    return `
      <div id="ppWeeklyOpsFocusBar" class="pp-facilitator-bar" role="region" aria-label="Weekly Ops Focus Mode">
        <div class="flex flex-wrap items-center justify-between gap-2 min-w-0 max-w-full">
          <div class="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <span class="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0">Weekly Ops</span>
            <span class="text-[11px] font-bold text-slate-600 min-w-0">${esc(prevShort)} (Last Wk) + ${esc(curShort)} (This Wk)</span>
            <label for="ppWeeklyOpsDeptSelect" class="sr-only">Filter department</label>
            <select id="ppWeeklyOpsDeptSelect" onchange="setFilterDept(this.value)"
              class="w-full sm:w-auto min-w-0 max-w-full px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none">
              ${deptOptionsHtml}
            </select>
            ${stats && (stats.sayDoDenominator > 0 || stats.currentWeekTotal > 0) ? `
              <span class="pp-fac-kpi">${stats.sayDoBasis === 'current' ? 'This Wk Say-Do' : 'Last Wk Say-Do'} <strong>${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</strong></span>
              ${stats.currentWeekTotal > 0 ? `<span class="pp-fac-kpi">This Wk <strong>${stats.currentWeekDone}/${stats.currentWeekTotal}</strong></span>` : ''}
            ` : ''}
          </div>
          <div class="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            ${hasTasks ? `
              <div class="inline-flex flex-wrap items-center gap-1 max-w-full">
                ${filterPill('all', 'All')}
                ${filterPill('open', 'Open')}
                ${filterPill('rolled', 'Rolled')}
                ${filterPill('blocked', 'Blocked')}
              </div>` : ''}
            ${renderWeeklyOpsAlignToggleBtn()}
            ${triageCount > 0 ? `<button type="button" onclick="ppOpenCarryOverTriageModal(${scopeDeptAttr})"
              class="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-[11px] font-bold transition">Triage (${triageCount})</button>` : ''}
            ${(typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser())
              ? `<button type="button" id="ppWeeklyOpsUserMenuBtn" aria-haspopup="dialog" onclick="if(typeof ppOpenWeeklyOpsUserMenu==='function')ppOpenWeeklyOpsUserMenu()" title="Account, appearance, help &amp; sign out"
                   class="inline-flex items-center gap-1.5 max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 text-[11px] font-bold transition cursor-pointer">
                   <span class="w-4 h-4 rounded bg-indigo-100 text-indigo-700 text-[9px] font-extrabold inline-flex items-center justify-center shrink-0">${esc(typeof getInitials === 'function' ? getInitials((ui.userName || 'Account').trim()) : 'U')}</span>
                   <span class="pp-wops-user-label truncate max-w-[140px] sm:max-w-[200px]">${esc((ui.userName || 'Account').trim())}</span>
                   <span class="text-[9px] text-slate-400 shrink-0" aria-hidden="true">&#9662;</span>
                 </button>`
              : `${(typeof ppCanAccessTab === 'function' && ppCanAccessTab('projects')) ? `<button type="button" onclick="if(typeof ui!=='undefined')ui.weeklyOpsFocusMode=false;if(typeof switchTab==='function')switchTab('projects')" title="Open Projects Hub (exit Weekly Ops Focus)"
                   class="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold transition">Projects</button>` : ''}<button type="button" onclick="ppToggleWeeklyOps(false)" title="Exit Weekly Ops Focus Mode (W or Esc)"
                   class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-600 text-white text-[11px] font-bold transition">Exit Weekly Ops</button>`}
          </div>
        </div>
        ${renderWeeklyOpsAlignNoticeHtml()}
      </div>`;
  }

  function ppRenderWeeklyFacilitatorBar(db, periods, visibleProjs) {
    if (typeof ui === 'undefined' || !ui) return '';
    if (!ui.weeklyFacilitatorMode || !canFacilitate()) {
      return ui.weeklyOpsFocusMode ? ppRenderWeeklyOpsFocusBar(db, periods, visibleProjs) : '';
    }
    const depts = getSortedDeptsSafe(db);
    if (!depts.length) return '';

    let deptIdx = depts.findIndex(d => d.id === ui.filterDept);
    if (deptIdx < 0) {
      deptIdx = 0;
      ui.filterDept = depts[0].id;
    }
    const dept = depts[deptIdx];
    const win = ppGetMondayWeeklyWindow();
    const warnT = db?.settings?.warnThreshold || 85;
    const overT = db?.settings?.overThreshold || 100;

    const getLoadPct = (wk) => {
      const cap = typeof getDeptCapacityForPeriod === 'function' ? getDeptCapacityForPeriod(dept.id, wk, 'week', db).avgFte : 0;
      const alloc = typeof getDeptTotalAllocatedFte === 'function' ? getDeptTotalAllocatedFte(dept.id, wk, 'week', db) : 0;
      return cap > 0 ? Math.round((alloc / cap) * 100) : (alloc > 0 ? 999 : 0);
    };
    const prevPct = getLoadPct(win.prevWeek);
    const curPct = getLoadPct(win.curWeek);
    const loadToneCls = curPct > overT ? 'is-over' : (curPct >= warnT ? 'is-warn' : 'is-ok');

    const projIds = (visibleProjs || getSortedProjects(db).filter(p => p && !p.archived)).map(p => p.id);
    const taskStats = typeof ppComputeWeeklyTaskStats === 'function'
      ? ppComputeWeeklyTaskStats(db, [win.prevWeek, win.curWeek], 'week', [dept.id], projIds)
      : { done: 0, activeTotal: 0, sayDoPct: 0, rolledOpen: 0, agingOpen: 0, blockedOpen: 0 };
    const allDeptStats = typeof ppComputeWeeklyTaskStats === 'function'
      ? ppComputeWeeklyTaskStats(db, null, 'week', [dept.id], projIds)
      : { rolledOpen: 0, agingOpen: 0, blockedOpen: 0 };

    const triageCount = ppGetCarryOverTriageItems(db, dept.id).length;
    const upcomingMs = getUpcomingDeptMilestones(db, dept.id);

    const activeProjs = (typeof getSortedProjects === 'function' ? getSortedProjects(db) : (db.projects || [])).filter(p => p && !p.archived);
    const defaultCaptureProj = activeProjs.find(p => typeof isNonFteProject === 'function' && isNonFteProject(p)) || activeProjs[0];

    const deptOptionsHtml = depts.map((d, i) =>
      `<option value="${esc(d.id)}" ${d.id === dept.id ? 'selected' : ''}>${i + 1}/${depts.length} · [${esc(d.code)}] ${esc(d.name)}</option>`
    ).join('');

    const prevShort = win.prevWeek.split('-')[1] || win.prevWeek;
    const curShort = win.curWeek.split('-')[1] || win.curWeek;
    const nextShort = win.nextWeek.split('-')[1] || win.nextWeek;

    const projSelectHtml = activeProjs.map(p =>
      `<option value="${esc(p.id)}" ${defaultCaptureProj && p.id === defaultCaptureProj.id ? 'selected' : ''}>[${esc(p.code)}] ${esc(p.name)}</option>`
    ).join('');

    return `
      <div id="ppWeeklyFacilitatorBar" class="pp-facilitator-bar${_facCapMobOpen ? ' is-mob-open' : ''}" role="region" aria-label="Monday Weekly Meeting Facilitator">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold uppercase tracking-wider">Weekly Focus</span>
            <div class="inline-flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden">
              <button type="button" onclick="ppStepFacilitatorDept(-1)" title="Previous department ( [ )"
                class="px-2.5 py-1 hover:bg-slate-100 text-slate-700 font-bold text-xs transition">&lsaquo; Prev</button>
              <label for="ppFacilitatorDeptSelect" class="sr-only">Walkthrough department</label>
              <select id="ppFacilitatorDeptSelect" onchange="ppSelectFacilitatorDept(this.value)"
                class="px-2.5 py-1 border-x border-slate-200 bg-white text-xs font-extrabold text-slate-900 focus:outline-none">
                ${deptOptionsHtml}
              </select>
              <button type="button" onclick="ppStepFacilitatorDept(1)" title="Next department ( ] )"
                class="px-2.5 py-1 hover:bg-slate-100 text-slate-700 font-bold text-xs transition">Next &rsaquo;</button>
            </div>
            <span class="hidden md:inline-flex items-center gap-1.5 text-[11px]">
              <span class="pp-fac-kpi ${loadToneCls}" title="Load change from Last Week (${win.prevWeek}) to This Week (${win.curWeek})">
                ${esc(prevShort)} ${prevPct > 990 ? '&infin;' : prevPct + '%'} &rarr; ${esc(curShort)} ${curPct > 990 ? '&infin;' : curPct + '%'}
              </span>
              <span class="pp-fac-kpi" title="Last Week closed commitments vs This Week active tasks">
                Say-Do <strong>${taskStats.sayDoDone}/${taskStats.sayDoDenominator} (${taskStats.sayDoPct}%)</strong>
              </span>
              ${taskStats.sayDoBasis === 'closed' && taskStats.currentWeekTotal > 0 ? `<span class="pp-fac-kpi">Now ${esc(curShort)}: <strong>${taskStats.currentWeekDone}/${taskStats.currentWeekTotal}</strong></span>` : ''}
              ${allDeptStats.blockedOpen > 0 ? `<button type="button" onclick="ppSetTaskFilter(ui.taskFilter === 'blocked' ? 'all' : 'blocked')" class="pp-fac-kpi is-over cursor-pointer">${allDeptStats.blockedOpen} blocked</button>` : ''}
              ${upcomingMs.length > 0 ? `<span class="pp-fac-kpi is-violet" title="${esc(upcomingMs.map(m => m.title + ' (' + m.date + ')').join('\n'))}">&#9670; ${esc(upcomingMs[0].title)} &middot; ${esc(String(upcomingMs[0].date).slice(5))}</span>` : ''}
            </span>
            ${ppRenderDeptReadinessDotHtml(dept, db, false)}
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${renderWeeklyOpsAlignToggleBtn()}
            ${triageCount > 0 ? `<button type="button" onclick="ppOpenCarryOverTriageModal('${esc(dept.id)}')"
              class="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-[11px] font-bold transition">
              Triage (${triageCount})
            </button>` : ''}
            <button id="ppFacCapMobToggle" type="button" aria-expanded="${_facCapMobOpen ? 'true' : 'false'}" onclick="ppToggleMobileFacCapture()"
              class="md:hidden px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-bold transition">
              + Capture &#9662;
            </button>
            <button type="button" onclick="ppCopyWeeklyMeetingMinutes('all')"
              title="Review, edit &amp; share Weekly Meeting Minutes (All Departments)"
              class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 text-slate-700 text-[11px] font-bold transition">
              Minutes
            </button>
            <button type="button" onclick="ppToggleWeeklyFacilitator(false)" title="Exit Weekly Focus Mode (Esc)"
              class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-600 text-white text-[11px] font-bold transition">
              Exit Focus
            </button>
          </div>
        </div>
        ${renderWeeklyOpsAlignNoticeHtml()}

        <div class="pp-fac-capture-row flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70">
          <span class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 shrink-0">Quick Capture:</span>
          <select id="ppFacCapKind" aria-label="Capture type"
            onchange="const b=document.getElementById('ppFacCapBlockedWrap');if(b)b.classList.toggle('hidden',this.value==='note');const o=document.getElementById('ppFacCapOwner');if(o)o.classList.toggle('hidden',this.value==='note');const i=document.getElementById('ppFacCapText');if(i)i.placeholder=this.value==='note'?'Add note for selected project & week (Enter)...':'Add Last/This Week action or decision (Enter)...';"
            class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-indigo-700">
            <option value="task" selected>Task</option>
            <option value="note">Note</option>
          </select>
          <select id="ppFacCapProj" aria-label="Action project" class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 max-w-[175px]">
            ${projSelectHtml}
          </select>
          <select id="ppFacCapWeek" aria-label="Action week" class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800">
            <option value="${esc(win.curWeek)}" selected>This Week (${esc(curShort)})</option>
            <option value="${esc(win.prevWeek)}">Last Week (${esc(prevShort)})</option>
            <option value="${esc(win.nextWeek)}">Next Week (${esc(nextShort)})</option>
          </select>
          <select id="ppFacCapOwner" aria-label="Action owner" class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 max-w-[160px]">
            ${buildOwnerSelectOptions(db, dept, typeof ppGetDefaultTaskOwner === 'function' ? ppGetDefaultTaskOwner(db) : '')}
          </select>
          <label id="ppFacCapBlockedWrap" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50/70 text-[11px] font-bold text-rose-700 cursor-pointer shrink-0" title="Mark captured task as blocked">
            <input id="ppFacCapBlocked" type="checkbox" class="w-3 h-3 rounded" style="accent-color:#e11d48" />
            <span>Blocked</span>
          </label>
          <input id="ppFacCapText" type="text" maxlength="300" placeholder="Add Last/This Week action or decision for ${esc(dept.code)} (Enter)..."
            onkeydown="if(event.key==='Enter'){event.preventDefault();ppCaptureFacilitatorAction();}"
            class="flex-1 min-w-[200px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-900" />
          <button type="button" onclick="ppCaptureFacilitatorAction()"
            class="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0 transition">+ Add</button>
        </div>
      </div>`;
  }

  function ppCaptureFacilitatorAction() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return null;
    const depts = getSortedDeptsSafe(db);
    const deptId = (typeof ui !== 'undefined' && ui && ui.filterDept && ui.filterDept !== 'all' && depts.some(d => d.id === ui.filterDept))
      ? ui.filterDept
      : (depts[0] && depts[0].id) || '';
    const projId = document.getElementById('ppFacCapProj')?.value || '';
    const wk = document.getElementById('ppFacCapWeek')?.value || ppGetMondayWeeklyWindow().curWeek;
    const kind = document.getElementById('ppFacCapKind')?.value || 'task';
    const owner = document.getElementById('ppFacCapOwner')?.value || '';
    const blkEl = document.getElementById('ppFacCapBlocked');
    const blocked = Boolean(blkEl && blkEl.checked);
    const txtEl = document.getElementById('ppFacCapText');
    const txt = String(txtEl ? txtEl.value : '').trim();

    if (!deptId || !projId) {
      if (typeof showToast === 'function') showToast('Select a department and project first.', 'warning');
      return null;
    }
    if (!txt) {
      if (txtEl && typeof txtEl.focus === 'function') txtEl.focus();
      return null;
    }
    const d = depts.find(x => x.id === deptId);

    if (kind === 'note') {
      const prevNote = (db.comments && typeof getCommentKey === 'function')
        ? String(db.comments[getCommentKey(deptId, projId, wk)] || '').trim()
        : '';
      const combined = prevNote ? `${prevNote}\n${txt}` : txt;
      const saved = typeof ppSaveInlineCellNote === 'function'
        ? ppSaveInlineCellNote(deptId, projId, wk, combined)
        : false;
      if (saved && txtEl) txtEl.value = '';
      if (saved && typeof showToast === 'function') {
        showToast(`Note saved for [${d ? d.code : deptId}] (${wk})`, 'success', { undoable: true });
      }
      return saved ? { kind: 'note', deptId, projectId: projId, week: wk, text: combined } : null;
    }

    const created = typeof ppAddAllocationTask === 'function'
      ? ppAddAllocationTask(deptId, projId, wk, txt, 'week', { owner, ...(blocked ? { blocked: true } : {}) })
      : null;
    if (created && txtEl) txtEl.value = '';
    if (created && blkEl) blkEl.checked = false;
    if (created && typeof showToast === 'function') {
      showToast(`Action logged for [${d ? d.code : deptId}] (${wk})`, 'success', { undoable: true });
    }
    return created;
  }

  /* ---------- D. 60-Second Carry-Over Triage Queue ---------- */
  function ppGetCarryOverTriageItems(db = (typeof getActiveDB === 'function' ? getActiveDB() : null), scopeDeptId = 'all') {
    if (!db || !Array.isArray(db.allocationTasks)) return [];
    if (typeof ppAutoRolloverAllocationTasks === 'function') ppAutoRolloverAllocationTasks(db);
    const useDept = scopeDeptId && scopeDeptId !== 'all' ? scopeDeptId : null;

    return db.allocationTasks
      .filter(t => {
        if (!t || t.done || t.dropped) return false;
        if (useDept && t.deptId !== useDept) return false;
        if (_triageAcknowledgedIds.has(t.id)) return false;
        return (Number(t.rollCount) || 0) > 0 || Boolean(t.blocked);
      })
      .sort((a, b) => {
        const blkDiff = (b.blocked ? 1 : 0) - (a.blocked ? 1 : 0);
        if (blkDiff !== 0) return blkDiff;
        const rollDiff = (Number(b.rollCount) || 0) - (Number(a.rollCount) || 0);
        if (rollDiff !== 0) return rollDiff;
        return String(a.originWeek || '').localeCompare(String(b.originWeek || ''));
      });
  }

  function getTriageDecisionStyle(dec, task) {
    if (!dec) return null;
    if (dec.action === 'done') {
      return {
        cardCls: 'border-emerald-300 bg-emerald-50/70',
        badgeCls: 'bg-emerald-600 text-white',
        badgeText: '&#10003; Done',
        titleCls: 'line-through text-emerald-900/75',
        hideEditRow: true,
      };
    }
    if (dec.action === 'keep') {
      return {
        cardCls: 'border-sky-300 bg-sky-50/70',
        badgeCls: 'bg-sky-600 text-white',
        badgeText: '&#10003; Kept for This Week',
        titleCls: 'text-slate-900',
        hideEditRow: false,
      };
    }
    if (dec.action === 'defer') {
      const targetWk = dec.targetWeek || (task && task.currentWeek) || '';
      const shortWk = String(targetWk).split('-')[1] || targetWk || 'Next Wk';
      return {
        cardCls: 'border-indigo-300 bg-indigo-50/70',
        badgeCls: 'bg-indigo-600 text-white',
        badgeText: `&rarr; Deferred to ${esc(shortWk)}`,
        titleCls: 'text-slate-900',
        hideEditRow: false,
      };
    }
    if (dec.action === 'drop') {
      return {
        cardCls: 'border-rose-300 bg-rose-50/60',
        badgeCls: 'bg-rose-600 text-white',
        badgeText: '&times; Dropped',
        titleCls: 'line-through text-rose-900/65',
        hideEditRow: true,
      };
    }
    if (dec.action === 'unblocked') {
      return {
        cardCls: 'border-teal-300 bg-teal-50/70',
        badgeCls: 'bg-teal-600 text-white',
        badgeText: '&#10003; Unblocked',
        titleCls: 'text-slate-900',
        hideEditRow: false,
      };
    }
    return null;
  }

  function resolveTriageDeptColor(dept, deptIndex = 0) {
    const fallbackPalette = (typeof PALETTE !== 'undefined' && Array.isArray(PALETTE) && PALETTE.length)
      ? PALETTE
      : ['#4f46e5', '#0d9488', '#d97706', '#e11d48', '#7c3aed', '#0284c7'];
    const idxColor = dept && dept.colorIdx !== undefined
      ? fallbackPalette[Math.abs(Number(dept.colorIdx) || 0) % fallbackPalette.length]
      : fallbackPalette[deptIndex % fallbackPalette.length];
    const raw = (dept && dept.color) || idxColor;
    let hex = typeof sanitizeHexColor === 'function' ? sanitizeHexColor(raw, idxColor) : String(raw || '#4f46e5').trim();
    if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
      hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = '#4f46e5';
    return hex;
  }

  function hexToRgbTuple(hex) {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return [r, g, b];
  }

  function renderCarryOverTriageBody() {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return '';
    const depts = getSortedDeptsSafe(db);
    const deptMap = new Map(depts.map(d => [d.id, d]));
    const deptIdxMap = new Map(depts.map((d, idx) => [d.id, idx]));
    const projMap = new Map((db.projects || []).map(p => [p.id, p]));
    const taskMap = new Map((db.allocationTasks || []).filter(Boolean).map(t => [t.id, t]));
    const useDept = _triageScopeDeptId && _triageScopeDeptId !== 'all' ? _triageScopeDeptId : null;
    const isDark = Boolean(
      (typeof ui !== 'undefined' && ui && ui.darkMode)
      || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('dark'))
    );
    const pendingItems = ppGetCarryOverTriageItems(db, _triageScopeDeptId);
    const pendingIdSet = new Set(pendingItems.map(t => t.id));

    const orderedIds = [];
    const seenIds = new Set();
    _triageSessionIds.forEach(id => {
      if (seenIds.has(id)) return;
      const t = taskMap.get(id);
      if (!t) return;
      if (useDept && t.deptId !== useDept) return;
      if (!_triageDecisions.has(id) && !pendingIdSet.has(id)) return;
      seenIds.add(id);
      orderedIds.push(id);
    });
    pendingItems.forEach(t => {
      if (seenIds.has(t.id)) return;
      seenIds.add(t.id);
      orderedIds.push(t.id);
      _triageSessionIds.push(t.id);
    });

    const scopeTasks = orderedIds.map(id => taskMap.get(id)).filter(Boolean);
    const codeByKey = new Map();
    (db?.peopleDirectory || []).forEach(p => {
      if (!p || !p.name) return;
      const k = String(p.name).trim().toLowerCase();
      const c = String(p.code || '').trim().toUpperCase();
      if (k && c && !codeByKey.has(k)) codeByKey.set(k, c);
    });

    const ownerCountMap = new Map();
    let unassignedCnt = 0;
    scopeTasks.forEach(t => {
      const cleanOwner = String(t.owner || '').trim();
      if (!cleanOwner) {
        unassignedCnt++;
        return;
      }
      const key = cleanOwner.toLowerCase();
      const existing = ownerCountMap.get(key);
      if (existing) existing.count++;
      else ownerCountMap.set(key, { name: cleanOwner, count: 1, code: codeByKey.get(key) || '' });
    });
    const curOwnerFilter = String(_triageOwnerFilter || 'all');
    const curOwnerFilterKey = (curOwnerFilter !== 'all' && curOwnerFilter !== '__unassigned__') ? curOwnerFilter.toLowerCase() : curOwnerFilter;
    if (curOwnerFilterKey !== 'all' && curOwnerFilterKey !== '__unassigned__' && !ownerCountMap.has(curOwnerFilterKey)) {
      ownerCountMap.set(curOwnerFilterKey, { name: curOwnerFilter, count: 0, code: codeByKey.get(curOwnerFilterKey) || '' });
    }
    const ownerFilterEntries = Array.from(ownerCountMap.values()).sort((a, b) => a.name.localeCompare(b.name));

    const filteredTasks = scopeTasks.filter(t => {
      if (curOwnerFilterKey === 'all') return true;
      const cleanOwner = String(t.owner || '').trim();
      if (curOwnerFilterKey === '__unassigned__') return !cleanOwner;
      return cleanOwner.toLowerCase() === curOwnerFilterKey;
    });

    const orderIdx = new Map(filteredTasks.map((t, i) => [t.id, i]));
    const displayedTasks = filteredTasks.slice();
    if (_triageSortBy === 'owner' || _triageSortBy === 'owner_desc') {
      const dir = _triageSortBy === 'owner_desc' ? -1 : 1;
      displayedTasks.sort((a, b) => {
        const oa = String(a.owner || '').trim();
        const ob = String(b.owner || '').trim();
        if (!oa && ob) return 1;
        if (oa && !ob) return -1;
        if (oa && ob) {
          const cmp = oa.localeCompare(ob, undefined, { sensitivity: 'base' }) * dir;
          if (cmp !== 0) return cmp;
        }
        return (orderIdx.get(a.id) || 0) - (orderIdx.get(b.id) || 0);
      });
    } else if (_triageSortBy === 'dept') {
      displayedTasks.sort((a, b) => {
        const da = deptMap.get(a.deptId);
        const db2 = deptMap.get(b.deptId);
        const sa = da ? `${da.code} ${da.name}` : String(a.deptId || '');
        const sb = db2 ? `${db2.code} ${db2.name}` : String(b.deptId || '');
        const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return (orderIdx.get(a.id) || 0) - (orderIdx.get(b.id) || 0);
      });
    } else if (_triageSortBy === 'project') {
      displayedTasks.sort((a, b) => {
        const pa = projMap.get(a.projectId);
        const pb = projMap.get(b.projectId);
        const sa = pa ? `${pa.code} ${pa.name}` : String(a.projectId || '');
        const sb = pb ? `${pb.code} ${pb.name}` : String(b.projectId || '');
        const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return (orderIdx.get(a.id) || 0) - (orderIdx.get(b.id) || 0);
      });
    } else if (_triageSortBy === 'origin') {
      displayedTasks.sort((a, b) => {
        const cmp = String(a.originWeek || '').localeCompare(String(b.originWeek || ''));
        if (cmp !== 0) return cmp;
        return (orderIdx.get(a.id) || 0) - (orderIdx.get(b.id) || 0);
      });
    }

    const decidedCount = displayedTasks.filter(t => _triageDecisions.has(t.id)).length;
    const pendingCount = displayedTasks.filter(t => !_triageDecisions.has(t.id) && pendingIdSet.has(t.id)).length;

    const rowsHtml = displayedTasks.length
      ? displayedTasks.map(t => {
          const safeId = esc(t.id);
          const d = deptMap.get(t.deptId);
          const p = projMap.get(t.projectId);
          const rCount = Number(t.rollCount) || 0;
          const rollCls = rCount >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1';
          const dec = _triageDecisions.get(t.id) || null;
          const style = getTriageDecisionStyle(dec, t);
          const deptColor = resolveTriageDeptColor(d, deptIdxMap.get(t.deptId) || 0);
          const deptTheme = typeof getFilledCardTheme === 'function'
            ? getFilledCardTheme(deptColor)
            : { bg: deptColor, text: '#ffffff' };
          const [cr, cg, cb] = hexToRgbTuple(deptColor);
          const useDeptTint = Boolean(d && !style && !t.blocked);
          const cardToneCls = style
            ? style.cardCls
            : (t.blocked ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-white');
          const cardInlineStyle = useDeptTint
            ? `background-color:rgba(${cr},${cg},${cb},${isDark ? '0.14' : '0.06'}); border-color:rgba(${cr},${cg},${cb},${isDark ? '0.38' : '0.28'}); border-left:4px solid ${deptColor};`
            : `border-left:4px solid ${deptColor};`;
          const titleCls = style ? style.titleCls : 'text-slate-900';
          const rightControlsHtml = style
            ? `<div class="flex flex-wrap items-center gap-1.5 shrink-0">
                 <span class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ${style.badgeCls}">${style.badgeText}</span>
                 <button type="button" onclick="ppTriageUndoDecision('${safeId}')" title="Undo decision and return task to pending triage"
                   class="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[10.5px] font-bold transition">Undo</button>
               </div>`
            : `<div class="flex flex-wrap items-center gap-1 shrink-0">
                 <button type="button" onclick="ppTriageMarkDone('${safeId}')" title="Mark task completed"
                   class="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold transition">&#10003; Done</button>
                 <button type="button" onclick="ppTriageAcknowledge('${safeId}')" title="Confirm carrying this week (marks Kept in triage)"
                   class="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[10.5px] font-bold transition">Keep</button>
                 <button type="button" onclick="ppTriageDeferNextWeek('${safeId}')" title="Defer to Next Week"
                   class="px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10.5px] font-bold transition">Next Wk &rarr;</button>
                 <button type="button" onclick="ppTriageDropTask('${safeId}')" title="Drop/cancel task permanently"
                   class="px-2 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[10.5px] font-bold transition">Drop</button>
               </div>`;
          const bottomRowHtml = style && style.hideEditRow
            ? ((t.owner || t.carryReason)
                ? `<div class="text-[10.5px] text-slate-500 flex flex-wrap gap-2">
                     ${t.owner ? `<span class="font-semibold">@${esc(t.owner)}</span>` : ''}
                     ${t.carryReason ? `<span>Note: ${esc(t.carryReason)}</span>` : ''}
                   </div>`
                : '')
            : `<div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                 <select aria-label="Task owner" onchange="ppTriageUpdateMeta('${safeId}', { owner: this.value })"
                   class="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-semibold max-w-[155px]">
                   ${buildOwnerSelectOptions(db, d, t.owner || '')}
                 </select>
                 <button type="button" onclick="ppTriageToggleBlocked('${safeId}')" aria-pressed="${t.blocked ? 'true' : 'false'}"
                   class="px-2 py-1 rounded-lg border font-bold transition ${t.blocked ? 'border-rose-300 bg-rose-100 text-rose-800' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-rose-50'}">
                   ${t.blocked ? '&#9888; Blocked' : 'Flag Blocked'}
                 </button>
                 ${t.blocked ? `<input type="text" value="${esc(t.blockerNote || '')}" maxlength="200" placeholder="Blocker dependency / escalation..."
                   onchange="ppTriageUpdateMeta('${safeId}', { blockerNote: this.value })"
                   class="flex-1 min-w-[140px] px-2 py-1 rounded-lg border border-rose-200 bg-white text-slate-800" />` : ''}
                 <input type="text" value="${esc(t.carryReason || '')}" maxlength="200" placeholder="Why rolled / action agreed..."
                   onchange="ppTriageUpdateMeta('${safeId}', { carryReason: this.value })"
                   class="flex-1 min-w-[160px] px-2 py-1 rounded-lg border border-amber-200 bg-amber-50/40 text-slate-800" />
               </div>`;

          return `<div data-pp-triage-row="${safeId}" data-pp-triage-dept-color="${esc(deptColor)}" ${dec ? `data-pp-triage-decision="${esc(dec.action)}"` : ''} style="${cardInlineStyle}" class="p-2.5 rounded-xl border ${cardToneCls} space-y-1.5 transition">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                  ${d ? `<span class="px-1.5 py-0.5 rounded font-mono font-bold shadow-2xs" title="${esc(d.name)}" style="background-color:${esc(deptTheme.bg)}; color:${esc(deptTheme.text)};">${esc(d.code)}</span>` : ''}
                  ${p ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono font-bold">${esc(p.code)}</span>` : ''}
                  <span class="text-slate-500 font-mono">Origin ${esc(t.originWeek)} &rarr; ${esc(t.currentWeek)}</span>
                  ${rCount > 0 ? `<span class="pp-task-roll ${rollCls}">&#8635;${rCount}</span>` : ''}
                  ${t.blocked ? '<span class="pp-task-blocked-pill">Blocked</span>' : ''}
                </div>
                <div class="text-xs font-bold ${titleCls} break-words">${esc(t.text)}</div>
              </div>
              ${rightControlsHtml}
            </div>
            ${bottomRowHtml}
          </div>`;
        }).join('')
      : (scopeTasks.length > 0 && curOwnerFilterKey !== 'all'
          ? `<div class="p-6 text-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-semibold text-xs space-y-2">
               <div>No triage tasks match the selected owner filter.</div>
               <button type="button" onclick="ppTriageChangeOwnerFilter('all')" class="px-3 py-1 rounded-lg bg-white border border-slate-200 hover:bg-indigo-50 text-indigo-700 font-bold text-[11px]">Show All Owners</button>
             </div>`
          : `<div class="p-6 text-center rounded-xl border border-emerald-200 bg-emerald-50/60 text-emerald-900 font-semibold text-xs">
               &#10003; Carry-over triage clear! No unreviewed rolled or blocked tasks remain${_triageScopeDeptId !== 'all' ? ' in this department' : ''}.
             </div>`);

    const allTriagedBannerHtml = (pendingCount === 0 && decidedCount > 0)
      ? `<div class="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50/80 text-emerald-900 font-semibold text-[11.5px]">
           &#10003; All items triaged &mdash; review decisions below or click Done Triaging.
         </div>`
      : '';

    const ownerFilterOptionsHtml = `<option value="all" ${curOwnerFilterKey === 'all' ? 'selected' : ''}>All Owners (${scopeTasks.length})</option>`
      + (unassignedCnt > 0 || curOwnerFilterKey === '__unassigned__'
          ? `<option value="__unassigned__" ${curOwnerFilterKey === '__unassigned__' ? 'selected' : ''}>Unassigned (${unassignedCnt})</option>`
          : '')
      + ownerFilterEntries.map(o => {
          const lbl = `${o.code ? `[${o.code}] ` : ''}@${o.name} (${o.count})`;
          const sel = curOwnerFilterKey === o.name.toLowerCase();
          return `<option value="${esc(o.name)}" ${sel ? 'selected' : ''}>${esc(lbl)}</option>`;
        }).join('');

    return `
      <div data-pp-triage-modal="1" class="p-4 space-y-3 text-xs">
        <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">Carry-Over &amp; Blocker Triage
              ${pendingCount > 0 ? `<span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold">${pendingCount} pending</span>` : ''}
              ${decidedCount > 0 ? `<span class="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">${decidedCount} decided</span>` : ''}
            </h2>
            <p class="text-[11px] text-slate-500 mt-0.5">Clear last week&rsquo;s unfinished &amp; blocked items in 60 seconds: Done, Keep, Defer to Next Week, or Drop.</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button id="ppTriageExpandBtn" type="button" aria-pressed="${_triageExpanded ? 'true' : 'false'}" onclick="ppTriageToggleExpand()"
              title="${_triageExpanded ? 'Restore compact size' : 'Expand full screen'}"
              class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition shrink-0">
              ${_triageExpanded ? 'Restore' : 'Expand'}
            </button>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <select id="ppTriageDeptFilter" aria-label="Filter triage by department" onchange="ppTriageChangeScope(this.value)"
            class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 max-w-[200px]">
            <option value="all" ${_triageScopeDeptId === 'all' ? 'selected' : ''}>All Departments</option>
            ${depts.map(d => `<option value="${esc(d.id)}" ${_triageScopeDeptId === d.id ? 'selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('')}
          </select>
          <select id="ppTriageOwnerFilter" aria-label="Filter triage by owner" onchange="ppTriageChangeOwnerFilter(this.value)"
            class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 max-w-[210px]">
            ${ownerFilterOptionsHtml}
          </select>
          <select id="ppTriageSortSelect" aria-label="Reorder triage tasks" onchange="ppTriageChangeSort(this.value)"
            class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800">
            <option value="priority" ${_triageSortBy === 'priority' ? 'selected' : ''}>Order: Priority</option>
            <option value="owner" ${_triageSortBy === 'owner' ? 'selected' : ''}>Order: Owner (A&ndash;Z)</option>
            <option value="owner_desc" ${_triageSortBy === 'owner_desc' ? 'selected' : ''}>Order: Owner (Z&ndash;A)</option>
            <option value="dept" ${_triageSortBy === 'dept' ? 'selected' : ''}>Order: Department</option>
            <option value="project" ${_triageSortBy === 'project' ? 'selected' : ''}>Order: Project</option>
            <option value="origin" ${_triageSortBy === 'origin' ? 'selected' : ''}>Order: Oldest Week</option>
          </select>
        </div>
        ${allTriagedBannerHtml}
        <div class="pp-triage-list space-y-2.5 max-h-[60dvh] overflow-y-auto pr-1">${rowsHtml}</div>
        <div class="flex items-center justify-end pt-2 border-t border-slate-100">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Done Triaging</button>
        </div>
      </div>`;
  }

  function ppOpenCarryOverTriageModal(scopeDeptId) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof showModal !== 'function') return;
    if (scopeDeptId !== undefined) _triageScopeDeptId = scopeDeptId || 'all';
    else if (typeof ui !== 'undefined' && ui && ui.filterDept && ui.filterDept !== 'all') _triageScopeDeptId = ui.filterDept;
    else _triageScopeDeptId = 'all';
    _triageOwnerFilter = 'all';
    _triageSortBy = 'priority';
    _triageExpanded = false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    seedTriageSessionForScope(db, _triageScopeDeptId);
    showModal(renderCarryOverTriageBody(), 'max-w-xl');
  }

  function ppTriageToggleExpand() {
    _triageExpanded = !_triageExpanded;
    refreshTriageModal();
    return _triageExpanded;
  }

  function refreshTriageModal() {
    if (typeof showModal === 'function') showModal(renderCarryOverTriageBody(), _triageExpanded ? 'pp-triage-expanded' : 'max-w-xl');
  }

  function ppTriageChangeScope(deptId) {
    _triageScopeDeptId = deptId || 'all';
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    seedTriageSessionForScope(db, _triageScopeDeptId);
    refreshTriageModal();
  }

  function ppTriageChangeOwnerFilter(ownerVal) {
    _triageOwnerFilter = ownerVal ? String(ownerVal) : 'all';
    refreshTriageModal();
  }

  function ppTriageChangeSort(sortVal) {
    _triageSortBy = ['priority', 'owner', 'owner_desc', 'dept', 'project', 'origin'].includes(sortVal) ? sortVal : 'priority';
    refreshTriageModal();
  }
  function ppTriageMarkDone(taskId) {
    const task = typeof ppToggleAllocationTask === 'function' ? ppToggleAllocationTask(taskId) : null;
    ensureInTriageSession(taskId);
    if (task && task.done) _triageDecisions.set(taskId, { action: 'done', label: 'Marked Done' });
    else _triageDecisions.delete(taskId);
    refreshTriageModal();
  }
  function ppTriageAcknowledge(taskId) {
    if (taskId) {
      ensureInTriageSession(taskId);
      _triageAcknowledgedIds.add(taskId);
      _triageDecisions.set(taskId, { action: 'keep', label: 'Kept for This Week' });
    }
    if (typeof renderAll === 'function') renderAll();
    refreshTriageModal();
  }
  function ppTriageResetAck() {
    _triageAcknowledgedIds.clear();
    for (const [id, dec] of _triageDecisions.entries()) {
      if (dec && (dec.action === 'keep' || dec.action === 'defer')) _triageDecisions.delete(id);
    }
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    seedTriageSessionForScope(db, _triageScopeDeptId);
    if (typeof renderAll === 'function') renderAll();
    refreshTriageModal();
  }
  function ppTriageDeferNextWeek(taskId) {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const beforeTask = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    const prevWeek = beforeTask ? beforeTask.currentWeek : '';
    const updated = typeof ppDeferAllocationTask === 'function' ? ppDeferAllocationTask(taskId, 1) : null;
    ensureInTriageSession(taskId);
    if (taskId) {
      _triageAcknowledgedIds.add(taskId);
      const targetWeek = (updated && updated.currentWeek) || prevWeek;
      _triageDecisions.set(taskId, {
        action: 'defer',
        label: 'Deferred to ' + targetWeek,
        targetWeek,
        prevWeek,
      });
    }
    if (typeof renderAll === 'function') renderAll();
    refreshTriageModal();
  }
  function ppTriageDropTask(taskId) {
    const task = typeof ppToggleDropAllocationTask === 'function' ? ppToggleDropAllocationTask(taskId) : null;
    ensureInTriageSession(taskId);
    if (task && task.dropped) _triageDecisions.set(taskId, { action: 'drop', label: 'Dropped' });
    else _triageDecisions.delete(taskId);
    refreshTriageModal();
  }
  function ppTriageUpdateMeta(taskId, patch) {
    if (typeof ppUpdateAllocationTaskMeta === 'function') ppUpdateAllocationTaskMeta(taskId, patch);
    refreshTriageModal();
  }
  function ppTriageToggleBlocked(taskId) {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (!task) return;
    const prevBlockerNote = task.blockerNote || '';
    const nextBlocked = !task.blocked;
    ensureInTriageSession(taskId);
    if (typeof ppUpdateAllocationTaskMeta === 'function') ppUpdateAllocationTaskMeta(taskId, { blocked: nextBlocked });
    if (!nextBlocked && (Number(task.rollCount) || 0) === 0) {
      _triageDecisions.set(taskId, { action: 'unblocked', label: 'Unblocked', prevBlockerNote });
    } else if (nextBlocked) {
      const existing = _triageDecisions.get(taskId);
      if (existing && existing.action === 'unblocked') _triageDecisions.delete(taskId);
    }
    refreshTriageModal();
  }
  function ppTriageUndoDecision(taskId) {
    const dec = _triageDecisions.get(taskId);
    _triageDecisions.delete(taskId);
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (dec) {
      if (dec.action === 'done') {
        if (task && task.done && typeof ppToggleAllocationTask === 'function') ppToggleAllocationTask(taskId);
      } else if (dec.action === 'drop') {
        if (task && task.dropped && typeof ppToggleDropAllocationTask === 'function') ppToggleDropAllocationTask(taskId);
      } else if (dec.action === 'keep') {
        _triageAcknowledgedIds.delete(taskId);
      } else if (dec.action === 'defer') {
        _triageAcknowledgedIds.delete(taskId);
        if (task && dec.prevWeek && task.currentWeek !== dec.prevWeek) {
          if (typeof pushUndoState === 'function') pushUndoState('Undo Defer Weekly Task');
          task.currentWeek = dec.prevWeek;
          task.updatedAt = new Date().toISOString();
          if (typeof touchDBAndSave === 'function') touchDBAndSave();
        }
      } else if (dec.action === 'unblocked') {
        if (task && !task.blocked && typeof ppUpdateAllocationTaskMeta === 'function') {
          const patch = { blocked: true };
          if (dec.prevBlockerNote) patch.blockerNote = dec.prevBlockerNote;
          ppUpdateAllocationTaskMeta(taskId, patch);
        }
      }
    }
    if (typeof renderAll === 'function') renderAll();
    refreshTriageModal();
  }

  /* ---------- E. One-Click Weekly Meeting Minutes (2-Level Grouping & Content Filters) ---------- */
  function ppBuildWeeklyMeetingMinutes(db = (typeof getActiveDB === 'function' ? getActiveDB() : null), opts = {}) {
    if (!db) return '';
    if (typeof ppAutoRolloverAllocationTasks === 'function') ppAutoRolloverAllocationTasks(db);
    const win = ppGetMondayWeeklyWindow(opts.todayWeek);
    const requestedDept = (opts && opts.deptId && opts.deptId !== 'all') ? opts.deptId : 'all';
    const allDepts = getSortedDeptsSafe(db);
    const depts = (requestedDept && requestedDept !== 'all')
      ? allDepts.filter(d => d.id === requestedDept)
      : allDepts;
    const deptIds = depts.map(d => d.id);
    const deptIdSet = new Set(deptIds);
    const allProjsRaw = (typeof getSortedProjects === 'function' ? getSortedProjects(db) : (db.projects || []));
    const allProjs = allProjsRaw.filter(p => p && !p.archived);
    const allProjsMap = new Map((db.projects || []).map(p => [p.id, p]));
    const projOrderMap = new Map(allProjs.map((p, idx) => [p.id, idx]));

    const validL1 = ['dept', 'project', 'section'];
    const validL2 = ['dept', 'project', 'section', 'none'];
    const groupBy1 = validL1.includes(opts?.groupBy1) ? opts.groupBy1 : 'dept';
    let groupBy2 = validL2.includes(opts?.groupBy2)
      ? opts.groupBy2
      : (groupBy1 === 'dept' ? 'project' : 'dept');
    if (groupBy2 === groupBy1) {
      groupBy2 = groupBy1 === 'dept' ? 'project' : 'dept';
    }

    const rawInc = (opts && opts.include && typeof opts.include === 'object') ? opts.include : {};
    const inc = {
      summary: rawInc.summary !== false,
      fte: rawInc.fte !== false,
      notes: rawInc.notes !== false,
      completed: rawInc.completed !== false,
      carriedBlocked: rawInc.carriedBlocked !== false,
      actions: rawInc.actions !== false,
      milestones: rawInc.milestones !== false,
    };

    const warnT = Number(db?.settings?.warnThreshold) || 85;
    const overT = Number(db?.settings?.overThreshold) || 100;
    const todayIso = new Date().toISOString().slice(0, 10);
    const scopeLabel = (requestedDept !== 'all' && depts.length === 1)
      ? `[${depts[0].code}] ${depts[0].name}`
      : `All Departments (${depts.length})`;
    const groupLabels = { dept: 'Department', project: 'Project', section: 'Section / Topic', none: 'None' };
    const fmtWkShort = (wk) => String(wk || '').split('-')[1] || wk;
    const prevShort = fmtWkShort(win.prevWeek);
    const curShort = fmtWkShort(win.curWeek);
    const nextShort = fmtWkShort(win.nextWeek);

    const computeDeptLoad = (dId, wk) => {
      const capObj = typeof getDeptCapacityForPeriod === 'function'
        ? getDeptCapacityForPeriod(dId, wk, 'week', db)
        : { avgFte: 0, hasOverride: false };
      const cap = Number(capObj?.avgFte || 0);
      const alloc = typeof getDeptTotalAllocatedFte === 'function'
        ? Number(getDeptTotalAllocatedFte(dId, wk, 'week', db) || 0)
        : 0;
      const pct = cap > 0 ? Math.round((alloc / cap) * 100) : (alloc > 0 ? 999 : 0);
      return { cap, alloc, pct, hasOverride: Boolean(capObj?.hasOverride) };
    };

    const fmtPct = (pct) => (pct > 990 ? 'INF' : `${pct}%`);
    const fmtLoadFlag = (pct) => (pct > overT ? ' [OVERALLOCATED]' : (pct >= warnT ? ' [HIGH LOAD]' : ''));
    const fmtProjLabel = (proj, fallbackId) => (proj ? `[${proj.code}] ${proj.name}` : String(fallbackId || 'Unknown Project'));
    const fmtProjTags = (p) => {
      if (!p) return '';
      const isNonFte = typeof isNonFteProject === 'function' && isNonFteProject(p);
      const tags = [];
      if (isNonFte) tags.push('Non-FTE / Admin');
      if (p.tentative) tags.push('Pipeline');
      if (p.status && p.status !== 'Active') tags.push(p.status);
      if (p.priority === 'Critical' || p.priority === 'High') tags.push(`${p.priority} Prio`);
      if (p.techLead) tags.push(`Lead: ${p.techLead}`);
      return tags.length ? ` *(${tags.join(' · ')})*` : '';
    };
    const fmtFteText = (b) => {
      const isNonFte = b.proj && typeof isNonFteProject === 'function' && isNonFteProject(b.proj);
      if (isNonFte && !b.fte.hasFte) return 'Non-FTE / Admin';
      if (!b.fte.hasFte) return `${prevShort} 0.0 -> ${curShort} 0.0 FTE`;
      return `${prevShort} ${b.fte.prev.toFixed(1)} -> ${curShort} ${b.fte.cur.toFixed(1)} FTE${b.fte.next > 0.0001 ? ` (${nextShort}: ${b.fte.next.toFixed(1)})` : ''}`;
    };
    const fmtTaskTags = (t) => {
      const tags = [];
      if (t.owner) tags.push(`@${t.owner}`);
      if (Number(t.rollCount) > 0) tags.push(`↻${t.rollCount}`);
      if (t.blocked) tags.push(`BLOCKED${t.blockerNote ? ': ' + t.blockerNote : ''}`);
      if (t.carryReason) tags.push(`Reason: ${t.carryReason}`);
      return tags.length ? ` (${tags.join(' | ')})` : '';
    };
    const parseIsoSafe = (s) => {
      if (typeof parseISODate === 'function') return parseISODate(s);
      const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
    };
    const formatSlipDelta = (m) => {
      if (!m || !m.baselineDate || !m.date || m.baselineDate === m.date) return '';
      const bD = parseIsoSafe(m.baselineDate);
      const cD = parseIsoSafe(m.date);
      if (!bD || !cD) return '';
      const days = Math.round((cD.getTime() - bD.getTime()) / 86400000);
      if (!days) return '';
      return days > 0 ? ` (+${days}d slip vs ${m.baselineDate})` : ` (${days}d early vs ${m.baselineDate})`;
    };
    const emitNoteLines = (noteObj, baseIndent, prefix) => {
      const out = [];
      if (noteObj.lines.length <= 1) {
        out.push(`${baseIndent}- ${prefix}*(${noteObj.period} / ${noteObj.periodShort})*: ${noteObj.lines[0] || ''}`);
      } else {
        out.push(`${baseIndent}- ${prefix}*(${noteObj.period} / ${noteObj.periodShort})*:`);
        noteObj.lines.forEach(rl => {
          out.push(rl.startsWith('- ') || rl.startsWith('* ') ? `${baseIndent}  ${rl}` : `${baseIndent}  - ${rl}`);
        });
      }
      return out;
    };

    // Company holidays within prevWeek .. nextWeek window
    let windowHolidays = [];
    const rawHols = Array.isArray(db?.settings?.companyHolidays) ? db.settings.companyHolidays : [];
    if (rawHols.length && typeof isoWeekKeyToMonday === 'function') {
      try {
        const winStart = isoWeekKeyToMonday(win.prevWeek);
        const winEnd = new Date(isoWeekKeyToMonday(win.nextWeek).getTime() + 6 * 86400000);
        const startIso = winStart.toISOString().slice(0, 10);
        const endIso = winEnd.toISOString().slice(0, 10);
        windowHolidays = rawHols.filter(h => typeof h === 'string' && h >= startIso && h <= endIso).sort();
      } catch (_e) {}
    }

    const lines = [
      `# PulsePlanSecure — Weekly Meeting Minutes (${todayIso})`,
      `Scope: ${scopeLabel} | Grouping: ${groupLabels[groupBy1]}${groupBy2 !== 'none' ? ` -> ${groupLabels[groupBy2]}` : ' (Flat)'} | Window: Last Week (${win.prevWeek}) & This Week (${win.curWeek}) | Next: ${win.nextWeek}`,
    ];
    if (windowHolidays.length && (inc.summary || inc.fte)) {
      lines.push(`Company Holidays in Window: ${windowHolidays.join(', ')}`);
    }

    const commentsMap = db.comments || {};
    const allocMap = db.allocations || {};
    const allTasksInScope = (db.allocationTasks || []).filter(t => t && deptIdSet.has(t.deptId));
    const allProjIds = allProjs.map(p => p.id);
    const portfolioStats = typeof ppComputeWeeklyTaskStats === 'function'
      ? ppComputeWeeklyTaskStats(db, [win.prevWeek, win.curWeek], 'week', deptIds, allProjIds)
      : null;

    const ownMonthCur = typeof getWeekOwningMonth === 'function' ? getWeekOwningMonth(win.curWeek) : '';
    const ownMonthPrev = typeof getWeekOwningMonth === 'function' ? getWeekOwningMonth(win.prevWeek) : '';
    const notePeriods = [win.prevWeek, win.curWeek, win.nextWeek];
    if (ownMonthPrev && !notePeriods.includes(ownMonthPrev)) notePeriods.push(ownMonthPrev);
    if (ownMonthCur && !notePeriods.includes(ownMonthCur)) notePeriods.push(ownMonthCur);
    const notePeriodSet = new Set(notePeriods);

    let totalCapCur = 0;
    let totalAllocCur = 0;
    const msGlobalSeen = new Set();
    const deptSummaryRows = [];
    const deptEntries = [];

    depts.forEach(d => {
      const prev = computeDeptLoad(d.id, win.prevWeek);
      const cur = computeDeptLoad(d.id, win.curWeek);
      const next = computeDeptLoad(d.id, win.nextWeek);
      totalCapCur += cur.cap;
      totalAllocCur += cur.alloc;

      const readiness = typeof ppGetDeptCheckInReadiness === 'function' ? ppGetDeptCheckInReadiness(d, db) : { ready: false, ageLabel: 'Update pending' };
      const readinessLabel = readiness.ready ? readiness.ageLabel : 'Update pending';

      const deptTasks = allTasksInScope.filter(t => t.deptId === d.id);
      const deptStats = (typeof ppComputeWeeklyTaskStats === 'function' && deptTasks.length)
        ? ppComputeWeeklyTaskStats(db, [win.prevWeek, win.curWeek], 'week', [d.id], allProjIds)
        : null;
      const completed = deptTasks.filter(t => t.done && (t.doneWeek === win.prevWeek || t.doneWeek === win.curWeek || t.currentWeek === win.prevWeek || t.currentWeek === win.curWeek));
      const carriedOrBlocked = deptTasks.filter(t => !t.done && !t.dropped && (t.blocked || (Number(t.rollCount) || 0) > 0));
      const thisWeekFresh = deptTasks.filter(t => !t.done && !t.dropped && !t.blocked && (Number(t.rollCount) || 0) === 0 && (t.currentWeek === win.curWeek || t.currentWeek === win.nextWeek));
      const blockedCount = deptTasks.filter(t => !t.done && !t.dropped && t.blocked).length;

      const upcomingMs = getUpcomingDeptMilestones(db, d.id);
      upcomingMs.forEach(m => msGlobalSeen.add(m.id));

      const byProj = new Map();
      const generalMilestones = [];
      const ensureProjBucket = (projId) => {
        const key = String(projId || '');
        if (!key) return null;
        if (!byProj.has(key)) {
          const projObj = allProjsMap.get(key) || null;
          const fPrev = Number(allocMap[`${d.id}::${key}::${win.prevWeek}`] || 0);
          const fCur = Number(allocMap[`${d.id}::${key}::${win.curWeek}`] || 0);
          const fNext = Number(allocMap[`${d.id}::${key}::${win.nextWeek}`] || 0);
          byProj.set(key, {
            dept: d,
            projId: key,
            proj: projObj,
            fte: { prev: fPrev, cur: fCur, next: fNext, hasFte: fPrev > 0.0001 || fCur > 0.0001 || fNext > 0.0001 },
            notes: [],
            completed: [],
            carriedBlocked: [],
            actions: [],
            milestones: [],
          });
        }
        return byProj.get(key);
      };

      // Seed active non-archived projects with FTE
      allProjs.forEach(p => {
        const fPrev = Number(allocMap[`${d.id}::${p.id}::${win.prevWeek}`] || 0);
        const fCur = Number(allocMap[`${d.id}::${p.id}::${win.curWeek}`] || 0);
        const fNext = Number(allocMap[`${d.id}::${p.id}::${win.nextWeek}`] || 0);
        if (fPrev > 0.0001 || fCur > 0.0001 || fNext > 0.0001) ensureProjBucket(p.id);
      });

      // Collect Roadmap notes ordered by active project order then any fallback comment keys
      const seenNoteKeys = new Set();
      const pushNote = (pId, pk, rawTxt) => {
        const txt = String(rawTxt || '').trim();
        if (!txt) return;
        const bucket = ensureProjBucket(pId);
        if (!bucket) return;
        const pkShort = pk.includes('-W') ? fmtWkShort(pk) : pk;
        const rawLines = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        bucket.notes.push({ period: pk, periodShort: pkShort, lines: rawLines.length ? rawLines : [txt] });
      };
      allProjs.forEach(p => {
        notePeriods.forEach(pk => {
          const k = `${d.id}::${p.id}::${pk}`;
          if (Object.prototype.hasOwnProperty.call(commentsMap, k) && commentsMap[k]) {
            seenNoteKeys.add(k);
            pushNote(p.id, pk, commentsMap[k]);
          }
        });
      });
      Object.keys(commentsMap).forEach(k => {
        if (seenNoteKeys.has(k) || !k.startsWith(`${d.id}::`)) return;
        const [, pId, pk] = k.split('::');
        if (notePeriodSet.has(pk) && commentsMap[k]) pushNote(pId, pk, commentsMap[k]);
      });

      completed.forEach(t => ensureProjBucket(t.projectId)?.completed.push(t));
      carriedOrBlocked.forEach(t => ensureProjBucket(t.projectId)?.carriedBlocked.push(t));
      thisWeekFresh.forEach(t => ensureProjBucket(t.projectId)?.actions.push(t));
      upcomingMs.forEach(m => {
        if (m.projectId) ensureProjBucket(m.projectId)?.milestones.push(m);
        else generalMilestones.push(m);
      });

      const hasIncludedData = (b) => Boolean(
        (inc.fte && (b.fte.hasFte || (b.proj && typeof isNonFteProject === 'function' && isNonFteProject(b.proj) && (b.notes.length || b.completed.length || b.carriedBlocked.length || b.actions.length))))
        || (inc.notes && b.notes.length)
        || (inc.completed && b.completed.length)
        || (inc.carriedBlocked && b.carriedBlocked.length)
        || (inc.actions && b.actions.length)
        || (inc.milestones && b.milestones.length)
      );

      const orderedBuckets = [...byProj.values()]
        .filter(hasIncludedData)
        .sort((a, b) => (b.fte.cur - a.fte.cur) || (b.fte.prev - a.fte.prev) || ((projOrderMap.get(a.projId) ?? 9999) - (projOrderMap.get(b.projId) ?? 9999)));

      const summaryParts = [];
      if (inc.fte) summaryParts.push(`${win.prevWeek} ${fmtPct(prev.pct)} -> ${win.curWeek} ${fmtPct(cur.pct)} (${cur.alloc.toFixed(1)}/${cur.cap.toFixed(1)} FTE)${fmtLoadFlag(cur.pct)}`);
      if (inc.completed && deptStats && deptStats.sayDoDenominator > 0) summaryParts.push(`Say-Do: ${deptStats.sayDoDone}/${deptStats.sayDoDenominator} (${deptStats.sayDoPct}%)`);
      if (inc.carriedBlocked && blockedCount > 0) summaryParts.push(`${blockedCount} blocked`);
      summaryParts.push(`Check-In: ${readinessLabel}`);
      deptSummaryRows.push(`- **${d.code} (${d.name})**: ${summaryParts.join(' | ')}`);

      deptEntries.push({
        dept: d,
        prev,
        cur,
        next,
        readinessLabel,
        deptStats,
        buckets: orderedBuckets,
        generalMilestones,
      });
    });

    if (inc.summary) {
      const totalPctCur = totalCapCur > 0 ? Math.round((totalAllocCur / totalCapCur) * 100) : (totalAllocCur > 0 ? 999 : 0);
      const totalBlocked = allTasksInScope.filter(t => !t.done && !t.dropped && t.blocked).length;
      const totalOpen = allTasksInScope.filter(t => !t.done && !t.dropped).length;
      lines.push('', '## 1. Executive Summary & Department Load');
      if (depts.length) {
        const pulseBits = [];
        if (inc.fte) pulseBits.push(`${totalAllocCur.toFixed(1)}/${totalCapCur.toFixed(1)} FTE (${fmtPct(totalPctCur)})`);
        if (inc.completed && portfolioStats && portfolioStats.sayDoDenominator > 0) {
          pulseBits.push(`Say-Do: ${portfolioStats.sayDoDone}/${portfolioStats.sayDoDenominator} (${portfolioStats.sayDoPct}%)`);
        }
        if (inc.carriedBlocked || inc.actions) pulseBits.push(`Open Tasks: ${totalOpen}${inc.carriedBlocked ? ` (${totalBlocked} blocked)` : ''}`);
        if (inc.milestones) pulseBits.push(`Milestones (14d): ${msGlobalSeen.size}`);
        lines.push(`- **Portfolio Pulse (${curShort}):** ${pulseBits.join(' | ') || `${depts.length} departments in scope`}`);
        lines.push(...deptSummaryRows);
      } else {
        lines.push('- No departments available.');
      }
    }

    const anyContentEnabled = inc.fte || inc.notes || inc.completed || inc.carriedBlocked || inc.actions || inc.milestones;
    if (!anyContentEnabled) {
      if (!inc.summary) lines.push('', '- All content sections are deselected. Enable one or more items above to populate the minutes.');
      return lines.join('\n');
    }

    if (!depts.length) return lines.join('\n');

    const emitBucketFlatItems = (b, baseIndent, ownerTag) => {
      const tag = ownerTag ? `**${ownerTag}** ` : '';
      if (inc.fte && (b.fte.hasFte || (b.proj && typeof isNonFteProject === 'function' && isNonFteProject(b.proj)))) {
        lines.push(`${baseIndent}- **FTE:** ${tag}${fmtFteText(b)}`);
      }
      if (inc.notes && b.notes.length) {
        b.notes.forEach(n => lines.push(...emitNoteLines(n, baseIndent, `${tag}**Note** `)));
      }
      if (inc.completed && b.completed.length) {
        b.completed.forEach(t => lines.push(`${baseIndent}- **Done** ${tag}*(${t.currentWeek})*: ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.carriedBlocked && b.carriedBlocked.length) {
        b.carriedBlocked.forEach(t => lines.push(`${baseIndent}- **${t.blocked ? 'Blocked' : 'Carried'}** ${tag}*(${t.currentWeek})*: ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.actions && b.actions.length) {
        b.actions.forEach(t => lines.push(`${baseIndent}- **Action** ${tag}*(${t.currentWeek})*: ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.milestones && b.milestones.length) {
        b.milestones.forEach(m => lines.push(`${baseIndent}- **Milestone** ${tag}**${m.date}** — ${m.title}${formatSlipDelta(m)}`));
      }
    };

    const emitBucketGroupedByTopicLines = (b) => {
      const out = [];
      if (inc.fte && (b.fte.hasFte || (b.proj && typeof isNonFteProject === 'function' && isNonFteProject(b.proj)))) {
        out.push(`- **FTE:** ${fmtFteText(b)}`);
      }
      if (inc.notes && b.notes.length) {
        out.push('- **Notes:**');
        b.notes.forEach(n => out.push(...emitNoteLines(n, '  ', '')));
      }
      if (inc.completed && b.completed.length) {
        out.push('- **Completed:**');
        b.completed.forEach(t => out.push(`  - *(${t.currentWeek})* ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.carriedBlocked && b.carriedBlocked.length) {
        out.push('- **Carried / Blocked:**');
        b.carriedBlocked.forEach(t => out.push(`  - *(${t.currentWeek})* ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.actions && b.actions.length) {
        out.push('- **Actions:**');
        b.actions.forEach(t => out.push(`  - *(${t.currentWeek})* ${t.text}${fmtTaskTags(t)}`));
      }
      if (inc.milestones && b.milestones.length) {
        out.push('- **Milestones (14d):**');
        b.milestones.forEach(m => out.push(`  - **${m.date}** — ${m.title}${formatSlipDelta(m)}`));
      }
      return out;
    };

    const TOPIC_DEFS = [
      { key: 'fte', heading: `Active FTE Allocations (${prevShort} -> ${curShort})`, enabled: inc.fte },
      { key: 'notes', heading: 'Roadmap Notes', enabled: inc.notes },
      { key: 'completed', heading: 'Completed Tasks', enabled: inc.completed },
      { key: 'carriedBlocked', heading: 'Carried-Over & Blocked Items', enabled: inc.carriedBlocked },
      { key: 'actions', heading: 'Planned Actions (This Week & Next Week)', enabled: inc.actions },
      { key: 'milestones', heading: 'Upcoming Milestones (Next 14 Days)', enabled: inc.milestones },
    ].filter(s => s.enabled);

    const renderSectionLinesForBuckets = (topicKey, buckets, prefixMode, generalMs = []) => {
      const out = [];
      const mkPrefix = (b) => {
        if (prefixMode === 'proj') return `[${b.proj ? b.proj.code : b.projId}] `;
        if (prefixMode === 'dept') return `[${b.dept.code}] `;
        if (prefixMode === 'deptProj') return `[${b.dept.code} -> ${b.proj ? b.proj.code : b.projId}] `;
        return '';
      };
      if (topicKey === 'fte') {
        buckets.forEach(b => {
          if (b.fte.hasFte || (b.proj && typeof isNonFteProject === 'function' && isNonFteProject(b.proj))) {
            const label = prefixMode === 'dept' ? `**[${b.dept.code}] ${b.dept.name}**` : (prefixMode === 'deptProj' ? `**[${b.dept.code}] -> ${fmtProjLabel(b.proj, b.projId)}**` : `**${fmtProjLabel(b.proj, b.projId)}**${fmtProjTags(b.proj)}`);
            out.push(`- ${label}: ${fmtFteText(b)}`);
          }
        });
      } else if (topicKey === 'notes') {
        buckets.forEach(b => {
          const ownerLbl = prefixMode === 'none' ? '' : (prefixMode === 'dept' ? `**[${b.dept.code}] ${b.dept.name}** ` : (prefixMode === 'deptProj' ? `**[${b.dept.code}] ${fmtProjLabel(b.proj, b.projId)}** ` : `**${fmtProjLabel(b.proj, b.projId)}** `));
          b.notes.forEach(n => out.push(...emitNoteLines(n, '', ownerLbl)));
        });
      } else if (topicKey === 'completed' || topicKey === 'carriedBlocked' || topicKey === 'actions') {
        buckets.forEach(b => {
          b[topicKey].forEach(t => out.push(`- **${mkPrefix(b)}${t.currentWeek}:** ${t.text}${fmtTaskTags(t)}`));
        });
      } else if (topicKey === 'milestones') {
        const msSeenLocal = new Set();
        buckets.forEach(b => {
          b.milestones.forEach(m => {
            const dk = `${b.dept.id}::${m.id}`;
            if (msSeenLocal.has(dk)) return;
            msSeenLocal.add(dk);
            const scopeBit = prefixMode === 'dept' ? `[${b.dept.code}] ` : (prefixMode === 'deptProj' ? `[${b.dept.code} · ${fmtProjLabel(b.proj, b.projId)}] ` : `[${fmtProjLabel(b.proj, b.projId)}] `);
            out.push(`- **${m.date}** — ${prefixMode === 'none' ? '' : scopeBit}${m.title}${formatSlipDelta(m)}`);
          });
        });
        generalMs.forEach(m => {
          out.push(`- **${m.date}** — ${m.title}${formatSlipDelta(m)}`);
        });
      }
      return out;
    };

    if (groupBy1 === 'dept') {
      deptEntries.forEach(({ dept: d, prev, cur, next, readinessLabel, deptStats, buckets, generalMilestones }) => {
        lines.push('', '---', '', `## [${d.code}] ${d.name}`);
        const metaBits = [];
        if (d.manager) metaBits.push(`**Manager:** ${d.manager}`);
        if (d.lead) metaBits.push(`**Lead:** ${d.lead}`);
        metaBits.push(`**Check-In:** ${readinessLabel}`);
        lines.push(`- ${metaBits.join(' | ')}`);
        if (inc.fte) {
          lines.push(`- **Load & Capacity:** Last Week (${win.prevWeek}) ${fmtPct(prev.pct)} (${prev.alloc.toFixed(1)}/${prev.cap.toFixed(1)} FTE) -> This Week (${win.curWeek}) ${fmtPct(cur.pct)} (${cur.alloc.toFixed(1)}/${cur.cap.toFixed(1)} FTE)${fmtLoadFlag(cur.pct)}${cur.hasOverride ? ' *(Var Cap)*' : ''} | Next Week (${win.nextWeek}) ${fmtPct(next.pct)} (${next.alloc.toFixed(1)}/${next.cap.toFixed(1)} FTE)`);
        }
        if ((inc.completed || inc.carriedBlocked || inc.actions) && deptStats && (deptStats.sayDoDenominator > 0 || deptStats.currentWeekTotal > 0 || deptStats.open > 0)) {
          const sayDoPart = inc.completed && deptStats.sayDoDenominator > 0
            ? `${deptStats.sayDoBasis === 'current' ? curShort : prevShort} ${deptStats.sayDoDone}/${deptStats.sayDoDenominator} (${deptStats.sayDoPct}%)`
            : '';
          const curPart = inc.completed && deptStats.currentWeekTotal > 0 ? `This Wk: ${deptStats.currentWeekDone}/${deptStats.currentWeekTotal} done` : '';
          const queuePart = (inc.carriedBlocked || inc.actions) ? `Open: ${deptStats.open} (${deptStats.rolledOpen} rolled, ${deptStats.blockedOpen} blocked)` : '';
          const taskBits = [sayDoPart, curPart, queuePart].filter(Boolean);
          if (taskBits.length) lines.push(`- **Say-Do & Tasks:** ${taskBits.join(' | ')}`);
        }

        if (groupBy2 === 'project') {
          let emittedAny = false;
          buckets.forEach(b => {
            const subLines = emitBucketGroupedByTopicLines(b);
            if (!subLines.length) return;
            emittedAny = true;
            lines.push('', `### ${fmtProjLabel(b.proj, b.projId)}${fmtProjTags(b.proj)}`, ...subLines);
          });
          if (inc.milestones && generalMilestones.length) {
            emittedAny = true;
            lines.push('', '### Department Milestones (Next 14 Days)');
            generalMilestones.forEach(m => lines.push(`- **${m.date}** — ${m.title}${formatSlipDelta(m)}`));
          }
          if (!emittedAny) lines.push('- No matching items logged for this window.');
        } else if (groupBy2 === 'section') {
          let emittedAny = false;
          TOPIC_DEFS.forEach(td => {
            const secLines = renderSectionLinesForBuckets(td.key, buckets, 'proj', td.key === 'milestones' ? generalMilestones : []);
            if (secLines.length) {
              emittedAny = true;
              lines.push('', `### ${td.heading}`, ...secLines);
            }
          });
          if (!emittedAny) lines.push('- No matching items logged for this window.');
        } else {
          const startLen = lines.length;
          buckets.forEach(b => emitBucketFlatItems(b, '', `[${b.proj ? b.proj.code : b.projId}]`));
          if (inc.milestones && generalMilestones.length) {
            generalMilestones.forEach(m => lines.push(`- **Milestone** **${m.date}** — ${m.title}${formatSlipDelta(m)}`));
          }
          if (lines.length === startLen) lines.push('- No matching items logged for this window.');
        }
      });
    } else if (groupBy1 === 'project') {
      const projGroupMap = new Map();
      const generalMsAll = [];
      deptEntries.forEach(({ buckets, generalMilestones, dept }) => {
        buckets.forEach(b => {
          if (!projGroupMap.has(b.projId)) {
            projGroupMap.set(b.projId, { projId: b.projId, proj: b.proj, totalCurFte: 0, totalPrevFte: 0, buckets: [] });
          }
          const g = projGroupMap.get(b.projId);
          g.totalCurFte += b.fte.cur;
          g.totalPrevFte += b.fte.prev;
          g.buckets.push(b);
        });
        generalMilestones.forEach(m => generalMsAll.push({ dept, m }));
      });
      const projGroups = [...projGroupMap.values()].sort(
        (a, b) => (b.totalCurFte - a.totalCurFte) || (b.totalPrevFte - a.totalPrevFte) || ((projOrderMap.get(a.projId) ?? 9999) - (projOrderMap.get(b.projId) ?? 9999))
      );

      projGroups.forEach(pg => {
        const p = pg.proj;
        lines.push('', '---', '', `## ${fmtProjLabel(p, pg.projId)}`);
        const metaBits = [];
        if (p?.status) metaBits.push(`**Status:** ${p.status}${p.tentative ? ' (Pipeline)' : ''}`);
        if (p?.priority) metaBits.push(`**Priority:** ${p.priority}`);
        if (p?.owner) metaBits.push(`**Owner:** ${p.owner}`);
        if (p?.techLead) metaBits.push(`**Tech Lead:** ${p.techLead}`);
        if (inc.fte && (pg.totalCurFte > 0.0001 || pg.totalPrevFte > 0.0001)) {
          metaBits.push(`**Total FTE:** ${prevShort} ${pg.totalPrevFte.toFixed(1)} -> ${curShort} ${pg.totalCurFte.toFixed(1)} FTE`);
        }
        if (metaBits.length) lines.push(`- ${metaBits.join(' | ')}`);

        if (groupBy2 === 'dept') {
          pg.buckets.forEach(b => {
            const subLines = emitBucketGroupedByTopicLines(b);
            if (subLines.length) lines.push('', `### [${b.dept.code}] ${b.dept.name}`, ...subLines);
          });
        } else if (groupBy2 === 'section') {
          TOPIC_DEFS.forEach(td => {
            const secLines = renderSectionLinesForBuckets(td.key, pg.buckets, 'dept');
            if (secLines.length) lines.push('', `### ${td.heading}`, ...secLines);
          });
        } else {
          pg.buckets.forEach(b => emitBucketFlatItems(b, '', `[${b.dept.code}]`));
        }
      });

      if (inc.milestones && generalMsAll.length) {
        lines.push('', '---', '', '## Department Milestones (No Project Assigned)');
        generalMsAll.forEach(({ dept, m }) => lines.push(`- **${m.date}** — [${dept.code}] ${m.title}${formatSlipDelta(m)}`));
      }
      if (!projGroups.length && !(inc.milestones && generalMsAll.length)) {
        lines.push('', '- No matching project items logged for this window.');
      }
    } else {
      // groupBy1 === 'section'
      const allBuckets = [];
      const generalMsAll = [];
      deptEntries.forEach(({ buckets, generalMilestones, dept }) => {
        buckets.forEach(b => allBuckets.push(b));
        generalMilestones.forEach(m => generalMsAll.push({ dept, m }));
      });
      const projGroupMap = new Map();
      allBuckets.forEach(b => {
        if (!projGroupMap.has(b.projId)) projGroupMap.set(b.projId, { projId: b.projId, proj: b.proj, buckets: [] });
        projGroupMap.get(b.projId).buckets.push(b);
      });

      TOPIC_DEFS.forEach(td => {
        const secLines = ['', '---', '', `## ${td.heading}`];
        let hasItems = false;
        if (groupBy2 === 'dept') {
          deptEntries.forEach(({ dept, buckets, generalMilestones }) => {
            const sub = renderSectionLinesForBuckets(td.key, buckets, 'proj', td.key === 'milestones' ? generalMilestones : []);
            if (sub.length) {
              hasItems = true;
              secLines.push('', `### [${dept.code}] ${dept.name}`, ...sub);
            }
          });
        } else if (groupBy2 === 'project') {
          projGroupMap.forEach(pg => {
            const sub = renderSectionLinesForBuckets(td.key, pg.buckets, 'dept');
            if (sub.length) {
              hasItems = true;
              secLines.push('', `### ${fmtProjLabel(pg.proj, pg.projId)}`, ...sub);
            }
          });
          if (td.key === 'milestones' && generalMsAll.length) {
            hasItems = true;
            secLines.push('', '### Department Milestones', ...generalMsAll.map(({ dept, m }) => `- **${m.date}** — [${dept.code}] ${m.title}${formatSlipDelta(m)}`));
          }
        } else {
          const flat = renderSectionLinesForBuckets(td.key, allBuckets, 'deptProj', td.key === 'milestones' ? generalMsAll.map(g => ({ ...g.m, title: `[${g.dept.code}] ${g.m.title}` })) : []);
          if (flat.length) {
            hasItems = true;
            secLines.push(...flat);
          }
        }
        if (!hasItems) secLines.push('- None logged for this window.');
        lines.push(...secLines);
      });
    }

    return lines.join('\n');
  }

  function ppUpdateWeeklyMinutesMeta() {
    if (typeof document === 'undefined') return;
    const ta = document.getElementById('ppWeeklyMinutesText');
    const metaEl = document.getElementById('ppWeeklyMinutesMeta');
    if (!ta || !metaEl) return;
    const txt = String(ta.value || '');
    const lineCount = txt ? txt.split(/\r?\n/).length : 0;
    metaEl.textContent = `${lineCount} lines · ${txt.length.toLocaleString()} chars`;
  }

  function ppReadWeeklyMinutesOptions() {
    const getVal = (id, fallback) => {
      if (typeof document === 'undefined') return fallback;
      const el = document.getElementById(id);
      return (el && typeof el.value === 'string' && el.value) ? el.value : fallback;
    };
    const isChecked = (id) => {
      if (typeof document === 'undefined') return true;
      const el = document.getElementById(id);
      return el && typeof el.checked === 'boolean' ? el.checked : true;
    };
    return {
      deptId: getVal('ppWeeklyMinutesScope', 'all'),
      groupBy1: getVal('ppWeeklyMinutesGroup1', 'dept'),
      groupBy2: getVal('ppWeeklyMinutesGroup2', 'project'),
      include: {
        summary: isChecked('ppMinIncSummary'),
        fte: isChecked('ppMinIncFte'),
        notes: isChecked('ppMinIncNotes'),
        completed: isChecked('ppMinIncCompleted'),
        carriedBlocked: isChecked('ppMinIncCarried'),
        actions: isChecked('ppMinIncActions'),
        milestones: isChecked('ppMinIncMilestones'),
      },
    };
  }

  function ppOnWeeklyMinutesGroupChange(changedLevel) {
    if (typeof document !== 'undefined') {
      const g1El = document.getElementById('ppWeeklyMinutesGroup1');
      const g2El = document.getElementById('ppWeeklyMinutesGroup2');
      if (g1El && g2El && g2El.value === g1El.value && g2El.value !== 'none') {
        const nextComp = g1El.value === 'dept' ? 'project' : 'dept';
        if (changedLevel === 1) {
          g2El.value = nextComp;
        } else {
          g1El.value = g2El.value === 'dept' ? 'project' : 'dept';
        }
      }
    }
    ppRefreshWeeklyMinutesDraft(undefined, false);
  }

  function ppSetAllWeeklyMinutesIncludes(checked) {
    if (typeof document !== 'undefined') {
      ['ppMinIncSummary', 'ppMinIncFte', 'ppMinIncNotes', 'ppMinIncCompleted', 'ppMinIncCarried', 'ppMinIncActions', 'ppMinIncMilestones'].forEach(id => {
        const cb = document.getElementById(id);
        if (cb) cb.checked = Boolean(checked);
      });
    }
    ppRefreshWeeklyMinutesDraft(undefined, false);
  }

  function ppRefreshWeeklyMinutesDraft(scopeDeptId, notifyReset = false, extraOpts = null) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return '';
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return '';
    const domOpts = ppReadWeeklyMinutesOptions();
    const resolvedScope = (typeof scopeDeptId === 'string' && scopeDeptId) ? scopeDeptId : domOpts.deptId;
    const mergedOpts = {
      deptId: resolvedScope && resolvedScope !== 'all' ? resolvedScope : 'all',
      groupBy1: extraOpts?.groupBy1 || domOpts.groupBy1,
      groupBy2: extraOpts?.groupBy2 || domOpts.groupBy2,
      include: extraOpts?.include ? { ...domOpts.include, ...extraOpts.include } : domOpts.include,
    };
    const minutes = ppBuildWeeklyMeetingMinutes(db, mergedOpts);
    const ta = typeof document !== 'undefined' ? document.getElementById('ppWeeklyMinutesText') : null;
    if (ta) ta.value = minutes;
    ppUpdateWeeklyMinutesMeta();
    if (notifyReset && typeof showToast === 'function') {
      showToast('Minutes draft regenerated from current roadmap data', 'info');
    }
    return minutes;
  }

  async function ppCopyEditedWeeklyMinutes() {
    const ta = typeof document !== 'undefined' ? document.getElementById('ppWeeklyMinutesText') : null;
    const text = ta ? String(ta.value || '') : '';
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_e) {}
    if (!copied && ta && typeof ta.select === 'function' && typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      try {
        ta.select();
        copied = Boolean(document.execCommand('copy'));
      } catch (_e) {}
    }
    if (copied && typeof showToast === 'function') {
      showToast('Weekly Meeting Minutes copied to clipboard', 'success');
    } else if (!copied && ta && typeof ta.select === 'function') {
      ta.select();
      if (typeof showToast === 'function') showToast('Select all and press Ctrl+C / Cmd+C to copy minutes', 'info');
    }
    return text;
  }

  async function ppDownloadWeeklyMinutes() {
    const ta = typeof document !== 'undefined' ? document.getElementById('ppWeeklyMinutesText') : null;
    const text = ta ? String(ta.value || '') : '';
    const todayIso = new Date().toISOString().slice(0, 10);
    const fname = `pulseplan_weekly_minutes_${todayIso}.md`;
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    if (typeof shareOrDownloadFile === 'function') {
      const outcome = await shareOrDownloadFile(blob, fname, 'text/markdown', 'Weekly Meeting Minutes');
      if (typeof showToast === 'function' && outcome !== 'cancelled') {
        showToast(outcome === 'shared' ? 'Weekly Meeting Minutes shared' : `Downloaded ${fname}`, 'success');
      }
      return fname;
    }
    if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (typeof showToast === 'function') showToast(`Downloaded ${fname}`, 'success');
    }
    return fname;
  }

  async function ppShareWeeklyMinutes() {
    const ta = typeof document !== 'undefined' ? document.getElementById('ppWeeklyMinutesText') : null;
    const text = ta ? String(ta.value || '') : '';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Weekly Meeting Minutes', text });
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }
    await ppCopyEditedWeeklyMinutes();
    return false;
  }

  function ppOpenWeeklyMeetingMinutesModal(deptId = 'all', opts = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return '';
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return '';
    const initialScope = (deptId && deptId !== 'all') ? deptId : 'all';
    const initialGroup1 = ['dept', 'project', 'section'].includes(opts?.groupBy1) ? opts.groupBy1 : 'dept';
    const initialGroup2 = ['dept', 'project', 'section', 'none'].includes(opts?.groupBy2) ? opts.groupBy2 : 'project';
    const minutes = ppBuildWeeklyMeetingMinutes(db, { deptId: initialScope, groupBy1: initialGroup1, groupBy2: initialGroup2 });
    const depts = getSortedDeptsSafe(db);
    const lineCount = minutes ? minutes.split(/\r?\n/).length : 0;
    const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    const scopeOptionsHtml = `<option value="all"${initialScope === 'all' ? ' selected' : ''}>All Departments (${depts.length})</option>` +
      depts.map(d => `<option value="${esc(d.id)}"${initialScope === d.id ? ' selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('');
    const incPill = (id, label) => `
      <label class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer select-none hover:border-indigo-300">
        <input id="${id}" type="checkbox" checked onchange="ppRefreshWeeklyMinutesDraft(undefined, false)" class="w-3.5 h-3.5 accent-indigo-600 cursor-pointer" />
        <span>${label}</span>
      </label>`;

    if (typeof showModal === 'function') {
      showModal(`
        <div class="p-4 sm:p-5 space-y-3 text-xs">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 id="modalTitle" class="text-base font-extrabold text-slate-900">Weekly Meeting Minutes</h2>
              <p class="text-[11px] text-slate-500 mt-0.5">Group, filter, and edit the Markdown summary before copying or sharing.</p>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none shrink-0 cursor-pointer">&times;</button>
          </div>
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <label for="ppWeeklyMinutesScope" class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Scope</label>
              <select id="ppWeeklyMinutesScope" aria-label="Minutes scope" onchange="ppRefreshWeeklyMinutesDraft(this.value, false)"
                class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 max-w-full">
                ${scopeOptionsHtml}
              </select>
              <label for="ppWeeklyMinutesGroup1" class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Group 1</label>
              <select id="ppWeeklyMinutesGroup1" aria-label="Primary grouping level" onchange="ppOnWeeklyMinutesGroupChange(1)"
                class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800">
                <option value="dept"${initialGroup1 === 'dept' ? ' selected' : ''}>Department</option>
                <option value="project"${initialGroup1 === 'project' ? ' selected' : ''}>Project</option>
                <option value="section"${initialGroup1 === 'section' ? ' selected' : ''}>Topic / Section</option>
              </select>
              <label for="ppWeeklyMinutesGroup2" class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Then</label>
              <select id="ppWeeklyMinutesGroup2" aria-label="Secondary grouping level" onchange="ppOnWeeklyMinutesGroupChange(2)"
                class="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800">
                <option value="project"${initialGroup2 === 'project' ? ' selected' : ''}>Project</option>
                <option value="dept"${initialGroup2 === 'dept' ? ' selected' : ''}>Department</option>
                <option value="section"${initialGroup2 === 'section' ? ' selected' : ''}>Topic / Section</option>
                <option value="none"${initialGroup2 === 'none' ? ' selected' : ''}>None (Flat)</option>
              </select>
              <button type="button" onclick="ppRefreshWeeklyMinutesDraft(undefined, true)"
                title="Regenerate draft from current roadmap &amp; tasks"
                class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition cursor-pointer">
                Reset
              </button>
              <span id="ppWeeklyMinutesMeta" class="ml-auto text-[11px] font-mono text-slate-400">${lineCount} lines · ${minutes.length.toLocaleString()} chars</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70" role="group" aria-label="Include sections in minutes">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-0.5">Include:</span>
              ${incPill('ppMinIncSummary', 'Exec Summary')}
              ${incPill('ppMinIncFte', 'FTE / Load')}
              ${incPill('ppMinIncNotes', 'Notes')}
              ${incPill('ppMinIncCompleted', 'Completed')}
              ${incPill('ppMinIncCarried', 'Carried / Blocked')}
              ${incPill('ppMinIncActions', 'Actions')}
              ${incPill('ppMinIncMilestones', 'Milestones')}
              <button type="button" onclick="ppSetAllWeeklyMinutesIncludes(true)"
                class="ml-auto px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-indigo-50 text-[10px] font-bold text-indigo-700 transition cursor-pointer">
                All
              </button>
            </div>
          </div>
          <textarea id="ppWeeklyMinutesText" rows="14" spellcheck="true" aria-label="Editable weekly meeting minutes" oninput="ppUpdateWeeklyMinutesMeta()"
            class="w-full p-3 rounded-xl border border-slate-200 bg-white text-slate-800 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-400">${esc(minutes)}</textarea>
          <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" onclick="ppDownloadWeeklyMinutes()"
              class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition cursor-pointer">
              Download .md
            </button>
            ${canNativeShare ? `<button type="button" onclick="ppShareWeeklyMinutes()"
              class="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold transition cursor-pointer">
              Share
            </button>` : ''}
            <button type="button" onclick="ppCopyEditedWeeklyMinutes()"
              class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition cursor-pointer">
              Copy Minutes
            </button>
            <button type="button" onclick="closeModal()"
              class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition cursor-pointer">
              Close
            </button>
          </div>
        </div>`, 'max-w-2xl');

      if (!(typeof globalThis !== 'undefined' && globalThis.__PP_TEST_MODE__)) {
        setTimeout(() => {
          const ta = typeof document !== 'undefined' ? document.getElementById('ppWeeklyMinutesText') : null;
          if (ta && typeof ta.focus === 'function') ta.focus();
        }, 40);
      }
    }
    return minutes;
  }

  async function ppCopyWeeklyMeetingMinutes(deptId) {
    return ppOpenWeeklyMeetingMinutesModal(deptId);
  }

  /**
   * Account, theme, help, and sign-out menu modal for simplified Weekly-Ops-only users
   * whose main header and bottom nav are hidden in Weekly Ops Focus mode.
   */
  function ppOpenWeeklyOpsUserMenu() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof showModal !== 'function') return;
    const sess = typeof ppGetAuthSession === 'function' ? ppGetAuthSession() : null;
    const activeName = String(
      (sess && sess.userName) || (typeof ui !== 'undefined' && ui && ui.userName) || 'Team Member'
    ).trim() || 'Team Member';
    const initials = typeof getInitials === 'function' ? getInitials(activeName) : activeName.slice(0, 2).toUpperCase();
    const roleSub = String((sess && sess.roleTitle) || 'Weekly Ops Focus').trim();
    const isProtectedSession = Boolean(
      (typeof getMasterKeyActive === 'function' && getMasterKeyActive())
      || (sess && (sess.mode === 'user' || sess.mode === 'admin'))
    );
    const isDark = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode);
    const hasPwModal = typeof ppOpenChangeMyPasswordModal === 'function' || typeof ppOpenPasswordActionModal === 'function';
    const hasPwaInstall = typeof promptPwaInstall === 'function';

    showModal(`
      <div class="p-4 sm:p-5 space-y-3 text-xs">
        <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
        <div class="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100 pp-modal-header-row">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 font-extrabold text-xs flex items-center justify-center shrink-0">${esc(initials)}</span>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <h2 id="modalTitle" class="text-sm font-extrabold text-slate-900 truncate">${esc(activeName)}</h2>
                <span class="pp-role-badge pp-role-user">Member</span>
              </div>
              <div class="text-[11px] text-slate-500 truncate mt-0.5">${esc(roleSub)}</div>
            </div>
          </div>
          <button type="button" aria-label="Close dialog" onclick="closeModal()"
            class="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold shrink-0 cursor-pointer">&times;</button>
        </div>

        <!-- Group 1: Account & Access -->
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Account &amp; Access</div>
          ${hasPwModal ? `
            <button type="button" onclick="closeModal(); if (typeof ppOpenChangeMyPasswordModal === 'function') ppOpenChangeMyPasswordModal(false); else if (typeof ppOpenPasswordActionModal === 'function') ppOpenPasswordActionModal();"
              class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
              <span>Change My Password</span>
              <span class="text-[10px] text-slate-400">Key</span>
            </button>` : ''}
          <button type="button" onclick="closeModal(); if (typeof ppOpenSwitchLoginModal === 'function') ppOpenSwitchLoginModal();"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
            <span>Switch Account / Sign In</span>
            <span class="text-[10px] text-slate-400">Sign In</span>
          </button>
          ${isProtectedSession ? `
            <button type="button" onclick="closeModal(); if (typeof ppSignOutAndLockSession === 'function') ppSignOutAndLockSession('manual');"
              class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 font-semibold transition cursor-pointer">
              <span>Sign Out &amp; Lock</span>
              <span class="text-[10px] font-bold">Lock</span>
            </button>` : ''}
        </div>

        <!-- Group 2: Appearance & App -->
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Appearance &amp; App</div>
          <button id="ppWoMenuDarkBtn" type="button" aria-pressed="${String(isDark)}"
            onclick="if (typeof toggleDarkMode === 'function') toggleDarkMode(); const d = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode); this.setAttribute('aria-pressed', String(d)); const chip = document.getElementById('ppWoMenuDarkChip'); if (chip) { chip.textContent = d ? 'ON' : 'OFF'; chip.className = d ? 'text-[10px] font-bold text-indigo-600' : 'text-[10px] font-bold text-slate-400'; }"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold transition cursor-pointer">
            <span>Dark Mode</span>
            <span id="ppWoMenuDarkChip" class="text-[10px] font-bold ${isDark ? 'text-indigo-600' : 'text-slate-400'}">${isDark ? 'ON' : 'OFF'}</span>
          </button>
          ${hasPwaInstall ? `
            <button type="button" onclick="closeModal(); promptPwaInstall();"
              class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
              <span>Install App</span>
              <span class="text-[10px] font-bold text-indigo-600">PWA</span>
            </button>` : ''}
        </div>

        <!-- Group 3: Help & Documentation -->
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Help &amp; Documentation</div>
          <button type="button" onclick="closeModal(); if (typeof openWelcomeModal === 'function') openWelcomeModal(false);"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
            <span>Visual Quick Guide</span>
            <span class="text-[10px] text-slate-400">Tour</span>
          </button>
          <button type="button" onclick="closeModal(); if (typeof openManualModal === 'function') openManualModal();"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
            <span>User Manual</span>
            <code class="px-1 rounded bg-slate-100 font-mono text-[10px] text-slate-500">?</code>
          </button>
          <button type="button" onclick="closeModal(); if (typeof openLicenceDialog === 'function') openLicenceDialog();"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold transition cursor-pointer">
            <span>EUPL-1.2 Licence</span>
            <span class="text-[10px] text-slate-400">Licence</span>
          </button>
        </div>
      </div>`, 'max-w-sm');
  }

  function ppDeleteWholeProjectAllocation(deptId, projId, periodKey, opts = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (!deptId || !projId || !periodKey) return;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return;
    const timeUnit = (typeof ui !== 'undefined' && ui && ui.timeUnit) ? ui.timeUnit : 'week';
    if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, timeUnit)) {
      if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('delete past allocations, notes, or tasks');
      return false;
    }
    const isMonth = timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(periodKey));
    const weekKeys = isMonth
      ? (typeof getWeeksInMonth === 'function' ? getWeeksInMonth(periodKey) : [])
      : [String(periodKey)];
    const weekSet = new Set(weekKeys);

    const dept = (db.departments || []).find(d => d && d.id === deptId);
    const proj = (db.projects || []).find(p => p && p.id === projId);
    const dCode = dept ? dept.code : deptId;
    const pCode = proj ? proj.code : projId;
    const pName = proj ? proj.name : projId;

    const alloc = typeof getAllocationForPeriod === 'function'
      ? getAllocationForPeriod(deptId, projId, periodKey, timeUnit, db.allocations)
      : { hasData: false, avgFte: 0 };
    const cmt = typeof getCellProjectComments === 'function'
      ? getCellProjectComments(deptId, projId, periodKey, timeUnit, db)
      : { direct: '', weekEntries: [], hasAny: false };
    const matchingTasks = Array.isArray(db.allocationTasks)
      ? db.allocationTasks.filter(t => t && t.deptId === deptId && t.projectId === projId && weekSet.has(t.currentWeek))
      : [];

    const parts = [];
    if (alloc.hasData && typeof formatValue === 'function' && typeof fteToDisplayValue === 'function') {
      parts.push(`\u2022 Manpower: ${formatValue(fteToDisplayValue(alloc.avgFte, periodKey, timeUnit))}`);
    } else if (alloc.hasData) {
      parts.push(`\u2022 Manpower: ${Number(alloc.avgFte).toFixed(2)} FTE`);
    }
    if (cmt.hasAny) {
      parts.push('\u2022 Cell comments / progress notes');
    }
    if (matchingTasks.length > 0) {
      parts.push(`\u2022 ${matchingTasks.length} weekly task${matchingTasks.length === 1 ? '' : 's'}`);
    }
    if (parts.length === 0) {
      parts.push('\u2022 Empty project slot');
    }

    const hdrTitle = typeof formatPeriodHeader === 'function'
      ? formatPeriodHeader(periodKey, timeUnit).title
      : periodKey;
    const confirmMsg = `Delete the entire [${pCode}] ${pName} project allocation for [${dCode}] in ${hdrTitle}?\n\nThis will remove:\n${parts.join('\n')}`;

    const runDelete = () => {
      if (typeof pushUndoState === 'function') pushUndoState(`Delete project allocation [${dCode} -> ${pCode}]`);
      if (typeof setAllocationForPeriod === 'function') {
        setAllocationForPeriod(deptId, projId, periodKey, timeUnit, 0, db);
      } else if (db.allocations) {
        weekKeys.forEach(wk => { delete db.allocations[`${deptId}::${projId}::${wk}`]; });
      }
      if (db.comments && typeof db.comments === 'object') {
        const directKey = typeof getCommentKey === 'function'
          ? getCommentKey(deptId, projId, periodKey)
          : `${deptId}::${projId}::${periodKey}`;
        delete db.comments[directKey];
        if (isMonth) {
          weekKeys.forEach(wk => {
            const wKey = typeof getCommentKey === 'function'
              ? getCommentKey(deptId, projId, wk)
              : `${deptId}::${projId}::${wk}`;
            delete db.comments[wKey];
          });
        }
      }
      if (Array.isArray(db.allocationTasks) && weekSet.size > 0) {
        db.allocationTasks = db.allocationTasks.filter(
          t => !(t && t.deptId === deptId && t.projectId === projId && weekSet.has(t.currentWeek))
        );
      }
      if (typeof ppForgetSessionCellAlloc === 'function') {
        ppForgetSessionCellAlloc(deptId, projId, periodKey);
        weekKeys.forEach(wk => ppForgetSessionCellAlloc(deptId, projId, wk));
      }
      if (typeof ppRecordDeptCheckIn === 'function') ppRecordDeptCheckIn(deptId, db);
      const removedSummary = [
        alloc.hasData ? 'FTE' : '',
        cmt.hasAny ? 'notes' : '',
        matchingTasks.length > 0 ? `${matchingTasks.length} task(s)` : '',
      ].filter(Boolean).join(', ') || 'slot';
      if (typeof recordChange === 'function') {
        recordChange('Allocation', `Deleted whole project allocation [${dCode} -> ${pCode}] in ${periodKey} (${removedSummary})`);
      } else if (typeof touchDBAndSave === 'function') {
        touchDBAndSave();
      }
      if (opts && opts.closeModal && typeof closeModal === 'function') closeModal();
      if (typeof triggerHaptic === 'function') triggerHaptic(12);
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') {
        showToast(`Deleted [${pCode}] allocation in ${hdrTitle}`, 'info', { undoable: true });
      }
    };

    if (typeof openConfirmModal === 'function') {
      openConfirmModal(
        'Delete Whole Allocation',
        confirmMsg,
        'Delete Allocation',
        runDelete,
        { tone: 'danger' }
      );
    } else {
      runDelete();
    }
  }

  globalThis.ppGetMondayWeeklyWindow = ppGetMondayWeeklyWindow;
  globalThis.ppDeleteWholeProjectAllocation = ppDeleteWholeProjectAllocation;
  globalThis.ppIsWeeklyOpsActive = ppIsWeeklyOpsActive;
  globalThis.ppToggleWeeklyOps = ppToggleWeeklyOps;
  globalThis.ppToggleWeeklyOpsAlign = ppToggleWeeklyOpsAlign;
  globalThis.ppApplyMeetingPreset = ppApplyMeetingPreset;
  globalThis.ppRecordDeptCheckIn = ppRecordDeptCheckIn;
  globalThis.ppGetDeptCheckInReadiness = ppGetDeptCheckInReadiness;
  globalThis.ppRenderDeptReadinessDotHtml = ppRenderDeptReadinessDotHtml;
  globalThis.ppToggleWeeklyFacilitator = ppToggleWeeklyFacilitator;
  globalThis.ppStepFacilitatorDept = ppStepFacilitatorDept;
  globalThis.ppSelectFacilitatorDept = ppSelectFacilitatorDept;
  globalThis.ppRenderWeeklyOpsFocusBar = ppRenderWeeklyOpsFocusBar;
  globalThis.ppOpenWeeklyOpsUserMenu = ppOpenWeeklyOpsUserMenu;
  globalThis.ppRenderWeeklyFacilitatorBar = ppRenderWeeklyFacilitatorBar;
  globalThis.ppToggleMobileFacCapture = ppToggleMobileFacCapture;
  globalThis.ppCaptureFacilitatorAction = ppCaptureFacilitatorAction;
  globalThis.ppGetCarryOverTriageItems = ppGetCarryOverTriageItems;
  globalThis.ppOpenCarryOverTriageModal = ppOpenCarryOverTriageModal;
  globalThis.ppTriageToggleExpand = ppTriageToggleExpand;
  globalThis.ppTriageChangeScope = ppTriageChangeScope;
  globalThis.ppTriageChangeOwnerFilter = ppTriageChangeOwnerFilter;
  globalThis.ppTriageChangeSort = ppTriageChangeSort;
  globalThis.ppTriageMarkDone = ppTriageMarkDone;
  globalThis.ppTriageAcknowledge = ppTriageAcknowledge;
  globalThis.ppTriageResetAck = ppTriageResetAck;
  globalThis.ppTriageDeferNextWeek = ppTriageDeferNextWeek;
  globalThis.ppTriageDropTask = ppTriageDropTask;
  globalThis.ppTriageUpdateMeta = ppTriageUpdateMeta;
  globalThis.ppTriageToggleBlocked = ppTriageToggleBlocked;
  globalThis.ppTriageUndoDecision = ppTriageUndoDecision;
  globalThis.ppBuildWeeklyMeetingMinutes = ppBuildWeeklyMeetingMinutes;
  globalThis.ppReadWeeklyMinutesOptions = ppReadWeeklyMinutesOptions;
  globalThis.ppOnWeeklyMinutesGroupChange = ppOnWeeklyMinutesGroupChange;
  globalThis.ppSetAllWeeklyMinutesIncludes = ppSetAllWeeklyMinutesIncludes;
  globalThis.ppOpenWeeklyMeetingMinutesModal = ppOpenWeeklyMeetingMinutesModal;
  globalThis.ppRefreshWeeklyMinutesDraft = ppRefreshWeeklyMinutesDraft;
  globalThis.ppUpdateWeeklyMinutesMeta = ppUpdateWeeklyMinutesMeta;
  globalThis.ppCopyEditedWeeklyMinutes = ppCopyEditedWeeklyMinutes;
  globalThis.ppDownloadWeeklyMinutes = ppDownloadWeeklyMinutes;
  globalThis.ppShareWeeklyMinutes = ppShareWeeklyMinutes;
  globalThis.ppCopyWeeklyMeetingMinutes = ppCopyWeeklyMeetingMinutes;
})();

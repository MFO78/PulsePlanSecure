/* ============================================================================
 * 31. WEEKLY ALLOCATION TASKS, AUTOMATIC ROLLOVER & SAY-DO EXECUTION TRACKING
 * ============================================================================
 * Adds checkable weekly deliverables beside notes on each Department × Project
 * allocation cell (including Admin Non-FTE cells).
 *
 * Automatic Rollover:
 * - Every unchecked, non-dropped task whose currentWeek < todayWeek automatically
 *   rolls forward into todayWeek, incrementing rollCount by the number of weeks
 *   elapsed (deterministic & idempotent across clients — zero sync storms).
 * - Completed (done) or Dropped tasks stay frozen on their week with their exact
 *   rollCount for accurate weekly Say-Do history and auditability.
 * ============================================================================ */
(function ppAllocationTasksModule() {
  const ISO_WEEK_RE = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;
  let modalTaskContextKey = '';
  let modalTaskSelectMode = false;
  let modalSelectedTaskIds = new Set();

  function injectTaskStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('ppAllocTaskStyles')) return;
    const style = document.createElement('style');
    style.id = 'ppAllocTaskStyles';
    style.textContent = `
      .pp-cell-tasks { margin-top: .32rem; padding: .3rem .4rem; border-radius: .5rem; font-size: 11px; line-height: 1.3; user-select: text; }
      .pp-cell-tasks.pp-tasks-sz-sm { margin-top: .25rem; padding: .28rem .45rem; font-size: .75rem; line-height: 1.375; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-list { gap: .2rem; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-cb { width: 13px; height: 13px; margin-top: 2px; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-hdr { font-size: 10px; }
      .pp-cell-tasks.pp-tasks-sz-md { margin-top: .375rem; padding: .375rem .625rem; font-size: .875rem; line-height: 1.5; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-list { gap: .3rem; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-cb { width: 15px; height: 15px; margin-top: 3px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-hdr { font-size: 11px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-missed-icon { width: 15px; height: 15px; font-size: 13px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-roll,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-owner-pill,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-blocked-pill,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-missed-badge,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-wk-tag,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-reason-line { font-size: 10.5px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-add-btn { font-size: 11px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-quick-input { font-size: 13px; }
      .pp-cell-tasks.pp-tasks-sz-lg { margin-top: .5rem; padding: .5rem .75rem; font-size: 1rem; line-height: 1.55; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-list { gap: .38rem; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-cb { width: 17px; height: 17px; margin-top: 3px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-hdr { font-size: 12px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-missed-icon { width: 17px; height: 17px; font-size: 14px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-roll,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-owner-pill,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-blocked-pill,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-missed-badge,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-wk-tag,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-reason-line { font-size: 11.5px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-add-btn { font-size: 11.5px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-quick-input { font-size: 14px; }
      .pp-cell-tasks-accent { background: #f8fafc; border: 1px solid #e2e8f0; color: #1e293b; }
      .pp-task-list { display: flex; flex-direction: column; gap: .22rem; }
      .pp-task-row { display: flex; align-items: flex-start; gap: .32rem; min-width: 0; }
      .pp-task-cb { width: 13px; height: 13px; margin-top: 2px; accent-color: #4f46e5; cursor: pointer; flex-shrink: 0; }
      .pp-task-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: .16rem; }
      .pp-task-txt { display: block; min-width: 0; overflow-wrap: break-word; word-break: normal; font-weight: 500; }
      .pp-task-txt.is-done { text-decoration: line-through; opacity: .80; }
      .pp-task-meta { display: flex; flex-wrap: wrap; align-items: center; gap: .22rem; min-width: 0; }
      .pp-task-txt.is-dropped { text-decoration: line-through; font-style: italic; opacity: .52; }
      .pp-task-row.is-missed-trace { opacity: .82; }
      .pp-task-missed-icon { display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; margin-top: 1px; font-size: 11px; font-weight: 800; color: #e11d48; flex-shrink: 0; line-height: 1; }
      .pp-task-txt.is-missed { font-style: italic; opacity: .78; }
      .pp-task-missed-badge { display: inline-flex; align-items: center; gap: .1rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9px; font-weight: 800; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #fff1f2; color: #be123c; border: 1px dashed #fda4af; }
      .pp-task-wk-tag { font-family: ui-monospace, monospace; font-size: 9.5px; font-weight: 700; opacity: .75; margin-right: .22rem; }
      .pp-task-roll { display: inline-flex; align-items: center; gap: .1rem; padding: 0 .3rem; border-radius: 9999px; font-size: 9.5px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.35; flex-shrink: 0; white-space: nowrap; }
      .pp-task-roll-1 { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
      .pp-task-roll-2 { background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; }
      .pp-task-roll-done { background: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; }
      .pp-task-add-btn { display: inline-flex; align-items: center; gap: .18rem; padding: .1rem .34rem; border-radius: .35rem; font-size: 10px; font-weight: 700; cursor: pointer; opacity: .78; transition: opacity .12s, background .12s; }
      .pp-task-add-btn:hover { opacity: 1; }
      .pp-task-quick-wrap { display: flex; align-items: center; gap: .25rem; margin-top: .25rem; }
      .pp-task-quick-input { flex: 1 1 auto; min-width: 0; padding: .2rem .38rem; border-radius: .38rem; border: 1px solid #6366f1; background: #ffffff; color: #0f172a; font-size: 11px; outline: none; }
      .pp-task-quick-save { padding: .18rem .42rem; border-radius: .38rem; background: #4f46e5; color: #ffffff; font-size: 10px; font-weight: 700; cursor: pointer; flex-shrink: 0; }
      .pp-task-quick-save:hover { background: #4338ca; }
      .pp-saydo-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .5rem .85rem; margin-bottom: .6rem; border-radius: .85rem; border: 1px solid #e2e8f0; background: #ffffff; font-size: 11.5px; }
      .pp-saydo-pill { display: inline-flex; align-items: center; gap: .25rem; padding: .18rem .52rem; border-radius: 9999px; font-size: 10.5px; font-weight: 700; border: 1px solid transparent; }
      .pp-saydo-filter { cursor: pointer; background: #f8fafc; color: #475569; border-color: #cbd5e1; transition: all .12s; }
      .pp-saydo-filter:hover { background: #eef2ff; color: #3730a3; border-color: #a5b4fc; }
      .pp-saydo-filter.is-active { background: #4f46e5; color: #ffffff; border-color: #4f46e5; }
      .pp-task-owner-pill { display: inline-flex; align-items: center; gap: .12rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9.5px; font-weight: 700; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
      .pp-task-blocked-pill { display: inline-flex; align-items: center; gap: .12rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9.5px; font-weight: 800; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; }
      .pp-task-reason-line { display: block; font-size: 9.5px; line-height: 1.25; color: #9f1239; opacity: .9; margin-top: 1px; }
      html.dark .pp-cell-tasks-accent, body.dark .pp-cell-tasks-accent { background: rgba(15, 23, 42, .65); border-color: #334155; color: #e2e8f0; }
      html.dark .pp-task-quick-input, body.dark .pp-task-quick-input { background: #0f172a; color: #f8fafc; border-color: #818cf8; }
      html.dark .pp-task-roll-1, body.dark .pp-task-roll-1 { background: rgba(217, 119, 6, .28); color: #fde68a; border-color: #d97706; }
      html.dark .pp-task-roll-2, body.dark .pp-task-roll-2 { background: rgba(225, 29, 72, .28); color: #fda4af; border-color: #e11d48; }
      html.dark .pp-task-roll-done, body.dark .pp-task-roll-done { background: #334155; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-task-missed-icon, body.dark .pp-task-missed-icon { color: #fb7185; }
      html.dark .pp-task-missed-badge, body.dark .pp-task-missed-badge { background: rgba(190, 18, 60, .25); color: #fda4af; border-color: #f43f5e; }
      html.dark .pp-saydo-bar, body.dark .pp-saydo-bar { background: #0f172a; border-color: #334155; color: #e2e8f0; }
      html.dark .pp-saydo-filter, body.dark .pp-saydo-filter { background: #1e293b; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-saydo-filter:hover, body.dark .pp-saydo-filter:hover { background: #334155; color: #ffffff; }
      html.dark .pp-saydo-filter.is-active, body.dark .pp-saydo-filter.is-active { background: #4f46e5; color: #ffffff; border-color: #6366f1; }
      html.dark .pp-task-owner-pill, body.dark .pp-task-owner-pill { background: #1e293b; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-task-blocked-pill, body.dark .pp-task-blocked-pill { background: rgba(225, 29, 72, .28); color: #fda4af; border-color: #e11d48; }
      html.dark .pp-task-reason-line, body.dark .pp-task-reason-line { color: #fda4af; }
    `;
    document.head.appendChild(style);
  }

  function isValidWeekKey(wk) {
    return typeof wk === 'string' && ISO_WEEK_RE.test(wk.trim());
  }

  function safeTodayWeek(overrideWeek) {
    if (isValidWeekKey(overrideWeek)) return overrideWeek.trim();
    if (typeof getCurrentWeekKey === 'function') return getCurrentWeekKey();
    return '2026-W01';
  }

  /* Exact signed ISO week difference (wEnd - wStart). Positive if wEnd is after wStart. */
  function ppWeeksBetweenIsoWeeks(wStart, wEnd) {
    if (!isValidWeekKey(wStart) || !isValidWeekKey(wEnd)) return 0;
    if (wStart === wEnd) return 0;
    if (typeof isoWeekKeyToMonday === 'function') {
      const a = isoWeekKeyToMonday(wStart).getTime();
      const b = isoWeekKeyToMonday(wEnd).getTime();
      return Math.round((b - a) / (7 * 86400000));
    }
    return wEnd > wStart ? 1 : -1;
  }

  function ppResolveTaskWeekForPeriod(periodKey, timeUnit, todayWeek) {
    const pk = String(periodKey || '').trim();
    if (isValidWeekKey(pk)) return pk;
    const nowWk = safeTodayWeek(todayWeek);
    if (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(pk)) {
      const wks = typeof getWeeksInMonth === 'function' ? getWeeksInMonth(pk) : [];
      if (wks.length) {
        return wks.includes(nowWk) ? nowWk : wks[0];
      }
    }
    return nowWk;
  }

  function ppNormalizeAllocationTasksCollection(rawList, validDeptIds, validProjIds) {
    const arr = Array.isArray(rawList) ? rawList : [];
    const seenIds = new Set();
    const out = [];
    const fallbackWk = safeTodayWeek();

    arr.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const text = String(raw.text || raw.title || raw.label || '').trim().slice(0, 300);
      if (!text) return;
      const deptId = String(raw.deptId || '').trim();
      const projectId = String(raw.projectId || raw.projId || '').trim();
      if (!deptId || !projectId) return;
      if (validDeptIds && validDeptIds.size && !validDeptIds.has(deptId)) return;
      if (validProjIds && validProjIds.size && !validProjIds.has(projectId)) return;

      let id = String(raw.id || '').trim();
      if (!id || seenIds.has(id)) {
        id = typeof uid === 'function' ? uid('tsk') : `tsk_${idx}_${Date.now()}`;
      }
      seenIds.add(id);

      const rawOrigin = String(raw.originWeek || raw.weekKey || raw.currentWeek || '').trim();
      const originWeek = isValidWeekKey(rawOrigin) ? rawOrigin : fallbackWk;
      const rawCurrent = String(raw.currentWeek || originWeek).trim();
      const currentWeek = isValidWeekKey(rawCurrent) ? rawCurrent : originWeek;

      const done = Boolean(raw.done);
      const dropped = !done && Boolean(raw.dropped);
      const rollCount = Math.max(0, Math.floor(Number(raw.rollCount) || 0));
      const owner = String(raw.owner || '').trim().slice(0, 80);
      const blocked = Boolean(raw.blocked);
      const blockerNote = String(raw.blockerNote || '').trim().slice(0, 200);
      const carryReason = String(raw.carryReason || '').trim().slice(0, 200);

      out.push({
        id,
        deptId,
        projectId,
        originWeek,
        currentWeek,
        text,
        done,
        doneAt: done ? String(raw.doneAt || '') : '',
        doneWeek: done && isValidWeekKey(raw.doneWeek) ? raw.doneWeek : (done ? currentWeek : ''),
        rollCount,
        dropped,
        ...(owner ? { owner } : {}),
        ...(blocked ? { blocked: true } : {}),
        ...(blockerNote ? { blockerNote } : {}),
        ...(carryReason ? { carryReason } : {}),
        createdAt: String(raw.createdAt || ''),
        updatedAt: String(raw.updatedAt || ''),
      });
    });

    return out;
  }

  /* Deterministic, path-independent automatic rollover calculation for a single task. */
  function ppGetEffectiveTaskState(task, todayWeek) {
    if (!task) return null;
    const nowWk = safeTodayWeek(todayWeek);
    const curWk = isValidWeekKey(task.currentWeek) ? task.currentWeek : nowWk;
    const baseRolls = Math.max(0, Math.floor(Number(task.rollCount) || 0));

    if (!task.done && !task.dropped) {
      const delta = ppWeeksBetweenIsoWeeks(curWk, nowWk);
      if (delta > 0) {
        return {
          ...task,
          currentWeek: nowWk,
          rollCount: baseRolls + delta,
          wasAutoRolled: true,
        };
      }
    }
    return {
      ...task,
      currentWeek: curWk,
      rollCount: baseRolls,
      wasAutoRolled: false,
    };
  }

  /* Materializes automatic rollovers in-place on db.allocationTasks (idempotent, no unsolicited disk write). */
  function ppAutoRolloverAllocationTasks(db = (typeof getActiveDB === 'function' ? getActiveDB() : null), todayWeek) {
    if (!db || typeof db !== 'object') return { rolledCount: 0, tasks: [] };
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    const nowWk = safeTodayWeek(todayWeek);
    let rolledCount = 0;

    db.allocationTasks.forEach(task => {
      if (!task || task.done || task.dropped) return;
      const curWk = isValidWeekKey(task.currentWeek) ? task.currentWeek : nowWk;
      const delta = ppWeeksBetweenIsoWeeks(curWk, nowWk);
      if (delta > 0) {
        task.currentWeek = nowWk;
        task.rollCount = Math.max(0, Math.floor(Number(task.rollCount) || 0)) + delta;
        rolledCount++;
      }
    });

    return { rolledCount, tasks: db.allocationTasks };
  }

  /* Returns true if a past weekKey was missed (open/planned in weekKey and rolled forward past it without being performed).
   * Never marks current or future weeks (weekKey >= todayWeek) as missed when a task is deferred ahead. */
  function ppIsTaskMissedInWeek(eff, weekKey, todayWeek) {
    if (!eff || !isValidWeekKey(weekKey)) return false;
    const nowWk = safeTodayWeek(todayWeek);
    if (ppWeeksBetweenIsoWeeks(weekKey, nowWk) <= 0) return false;
    const orig = isValidWeekKey(eff.originWeek) ? eff.originWeek : eff.currentWeek;
    const cur = isValidWeekKey(eff.currentWeek) ? eff.currentWeek : orig;
    if (!orig || !cur) return false;
    return ppWeeksBetweenIsoWeeks(orig, weekKey) >= 0 && ppWeeksBetweenIsoWeeks(weekKey, cur) > 0;
  }

  /* Returns tasks visible in a (deptId, projId, periodKey) cell, including read-only missed traces for past weeks/months where a task rolled forward. */
  function ppGetCellTasks(deptId, projId, periodKey, timeUnit, db = (typeof getActiveDB === 'function' ? getActiveDB() : null), todayWeek) {
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return [];
    const nowWk = safeTodayWeek(todayWeek);
    const isMonth = (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(periodKey || '')));
    const targetWeeksArr = isMonth
      ? (typeof getWeeksInMonth === 'function' ? getWeeksInMonth(periodKey) : [])
      : [String(periodKey || '')];
    const targetWeeks = new Set(targetWeeksArr);

    const list = [];
    db.allocationTasks.forEach(raw => {
      if (!raw || raw.deptId !== deptId || raw.projectId !== projId) return;
      const eff = ppGetEffectiveTaskState(raw, nowWk);
      if (!eff) return;
      if (targetWeeks.has(eff.currentWeek)) {
        list.push({ ...eff, isMissedTrace: false });
      } else {
        // Leave a read-only trace in every past week (or earlier month) the task rolled through unperformed
        const missedWk = targetWeeksArr.find(wk => ppIsTaskMissedInWeek(eff, wk, nowWk));
        if (missedWk) {
          list.push({
            ...eff,
            isMissedTrace: true,
            missedInWeek: missedWk,
            rolledToWeek: eff.currentWeek,
          });
        }
      }
    });

    // Sort: live open rolled-most first -> live open fresh -> live done -> live dropped -> missed traces
    list.sort((a, b) => {
      const rank = (t) => (t.isMissedTrace ? 4 : (t.dropped ? 3 : (t.done ? 2 : 0)));
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      if (b.rollCount !== a.rollCount) return b.rollCount - a.rollCount;
      return String(a.originWeek || '').localeCompare(String(b.originWeek || '')) || String(a.text || '').localeCompare(String(b.text || ''));
    });

    return list;
  }

  /* Checks if a task list satisfies the active Roadmap meeting task filter (ui.taskFilter). */
  function ppMatchesTaskFilter(cellTasks, filterMode) {
    const mode = filterMode || (typeof ui !== 'undefined' && ui && ui.taskFilter) || 'all';
    if (!mode || mode === 'all') return true;
    const list = Array.isArray(cellTasks) ? cellTasks : [];
    if (mode === 'hasTasks') return list.length > 0;
    if (mode === 'open') return list.some(t => t.isMissedTrace || (!t.done && !t.dropped));
    if (mode === 'rolled') return list.some(t => t.isMissedTrace || (!t.done && !t.dropped && t.rollCount > 0));
    if (mode === 'blocked') return list.some(t => !t.isMissedTrace && !t.done && !t.dropped && Boolean(t.blocked));
    return true;
  }

  /* Computes Say-Do completion and rollover statistics across visible periods, departments, and projects.
   * True Say-Do scores closed past weeks (< todayWeek) without penalizing current-week / future planned tasks. */
  function ppComputeWeeklyTaskStats(db, periods, timeUnit, visibleDeptIds, visibleProjIds, todayWeek) {
    const nowWk = safeTodayWeek(todayWeek);
    const lastWeek = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(nowWk, -1) : '';
    const empty = {
      total: 0, activeTotal: 0, done: 0, open: 0, missedOut: 0, dropped: 0, rolledOpen: 0, agingOpen: 0, blockedOpen: 0,
      sayDoPct: 0, sayDoDone: 0, sayDoDenominator: 0, sayDoBasis: 'closed',
      closedWeeksCount: 0, closedDone: 0, closedMissed: 0, closedTotal: 0, closedSayDoPct: 0,
      lastWeek, lastWeekDone: 0, lastWeekMissed: 0, lastWeekTotal: 0, lastWeekSayDoPct: 0,
      currentWeek: nowWk,
      currentWeekTotal: 0, currentWeekDone: 0, currentWeekOpen: 0, currentWeekSayDoPct: 0,
      topAgingTasks: [], allVisibleTasks: [],
    };
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return empty;
    const deptSet = visibleDeptIds ? new Set(visibleDeptIds) : null;
    const projSet = visibleProjIds ? new Set(visibleProjIds) : null;

    let periodWeekSet = null;
    let periodWeekArr = null;
    if (Array.isArray(periods) && periods.length) {
      periodWeekSet = new Set();
      periods.forEach(pk => {
        if (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(pk))) {
          (typeof getWeeksInMonth === 'function' ? getWeeksInMonth(pk) : []).forEach(w => periodWeekSet.add(w));
        } else {
          periodWeekSet.add(pk);
        }
      });
      periodWeekArr = Array.from(periodWeekSet);
    }

    const closedWeeks = periodWeekArr ? periodWeekArr.filter(wk => ppWeeksBetweenIsoWeeks(wk, nowWk) > 0) : [];
    const closedWeekSet = new Set(closedWeeks);

    let total = 0; let done = 0; let open = 0; let missedOut = 0; let dropped = 0; let rolledOpen = 0; let agingOpen = 0; let blockedOpen = 0;
    let cwDone = 0; let cwOpen = 0;
    let closedDone = 0; let closedMissed = 0;
    let lastWeekDone = 0; let lastWeekMissed = 0;
    const allVisibleTasks = [];

    db.allocationTasks.forEach(raw => {
      if (!raw) return;
      if (deptSet && !deptSet.has(raw.deptId)) return;
      if (projSet && !projSet.has(raw.projectId)) return;
      const eff = ppGetEffectiveTaskState(raw, nowWk);
      if (!eff) return;

      if (!eff.dropped) {
        if (lastWeek) {
          if (eff.done && eff.currentWeek === lastWeek) lastWeekDone++;
          else if (ppIsTaskMissedInWeek(eff, lastWeek, nowWk)) lastWeekMissed++;
        }
        if (closedWeeks.length) {
          if (eff.done && closedWeekSet.has(eff.currentWeek)) {
            closedDone++;
          } else if (closedWeeks.some(wk => ppIsTaskMissedInWeek(eff, wk, nowWk))) {
            closedMissed++;
          }
        }
      }

      const inWindowByCurrent = !periodWeekSet || periodWeekSet.has(eff.currentWeek);
      if (inWindowByCurrent) {
        total++;
        allVisibleTasks.push(eff);
        if (eff.dropped) {
          dropped++;
        } else if (eff.done) {
          done++;
          if (eff.currentWeek === nowWk) cwDone++;
        } else {
          open++;
          if (eff.rollCount > 0) rolledOpen++;
          if (eff.rollCount >= 2) agingOpen++;
          if (eff.blocked) blockedOpen++;
          if (eff.currentWeek === nowWk) cwOpen++;
        }
      } else if (periodWeekArr && !eff.dropped && periodWeekArr.some(wk => ppIsTaskMissedInWeek(eff, wk, nowWk))) {
        // Task was active in the viewed past window and left unperformed (rolled forward past it)
        total++;
        missedOut++;
      }
    });

    const activeTotal = done + open + missedOut;
    const cwTotal = cwDone + cwOpen;
    const cwSayDoPct = cwTotal > 0 ? Math.round((cwDone / cwTotal) * 100) : 0;
    const closedTotal = closedDone + closedMissed;
    const closedSayDoPct = closedTotal > 0 ? Math.round((closedDone / closedTotal) * 100) : 0;
    const lastWeekTotal = lastWeekDone + lastWeekMissed;
    const lastWeekSayDoPct = lastWeekTotal > 0 ? Math.round((lastWeekDone / lastWeekTotal) * 100) : 0;

    let sayDoPct = 0;
    let sayDoDone = 0;
    let sayDoDenominator = 0;
    let sayDoBasis = 'window';
    if (closedWeeks.length > 0 && closedTotal > 0) {
      sayDoPct = closedSayDoPct;
      sayDoDone = closedDone;
      sayDoDenominator = closedTotal;
      sayDoBasis = 'closed';
    } else if (cwTotal > 0) {
      sayDoPct = cwSayDoPct;
      sayDoDone = cwDone;
      sayDoDenominator = cwTotal;
      sayDoBasis = 'current';
    } else {
      sayDoPct = activeTotal > 0 ? Math.round((done / activeTotal) * 100) : 0;
      sayDoDone = done;
      sayDoDenominator = activeTotal;
      sayDoBasis = 'window';
    }

    const topAgingTasks = allVisibleTasks
      .filter(t => !t.done && !t.dropped && t.rollCount > 0)
      .sort((a, b) => (b.rollCount - a.rollCount) || String(a.originWeek).localeCompare(String(b.originWeek)))
      .slice(0, 8);

    return {
      total,
      activeTotal,
      done,
      open,
      missedOut,
      dropped,
      rolledOpen,
      agingOpen,
      blockedOpen,
      sayDoPct,
      sayDoDone,
      sayDoDenominator,
      sayDoBasis,
      closedWeeksCount: closedWeeks.length,
      closedDone,
      closedMissed,
      closedTotal,
      closedSayDoPct,
      lastWeek,
      lastWeekDone,
      lastWeekMissed,
      lastWeekTotal,
      lastWeekSayDoPct,
      currentWeek: nowWk,
      currentWeekTotal: cwTotal,
      currentWeekDone: cwDone,
      currentWeekOpen: cwOpen,
      currentWeekSayDoPct: cwSayDoPct,
      topAgingTasks,
      allVisibleTasks,
    };
  }

  function renderRollBadgeHtml(task) {
    const r = Number(task.rollCount) || 0;
    if (r <= 0) return '';
    const tip = `Rolled over ${r} week${r === 1 ? '' : 's'} (started in ${task.originWeek || task.currentWeek})`;
    if (task.done || task.dropped) {
      return `<span class="pp-task-roll pp-task-roll-done" title="${escapeHtml(tip)}">&#8635;${r}</span>`;
    }
    const cls = r >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1';
    return `<span class="pp-task-roll ${cls}" title="${escapeHtml(tip)}">&#8635;${r}</span>`;
  }

  /* Renders interactive task checklist + read-only missed traces + inline quick-add right inside a Roadmap cell card (Desktop & Mobile). */
  function ppRenderInlineCellTasksHtml(deptId, projId, periodKey, cellTasks, filledTheme = null, isPresent = false, isOverview = false) {
    injectTaskStyles();
    const list = Array.isArray(cellTasks) ? cellTasks : [];
    const isMonth = typeof ui !== 'undefined' && ui && ui.timeUnit === 'month';

    const active = list.filter(t => t.isMissedTrace || !t.dropped);
    const doneCnt = active.filter(t => !t.isMissedTrace && t.done).length;
    const missedCnt = list.filter(t => t.isMissedTrace).length;

    // In 12–24 period simplified overview mode, show a compact status chip only
    if (isOverview) {
      if (!list.length) return '';
      const maxRoll = active.filter(t => !t.isMissedTrace && !t.done).reduce((m, t) => Math.max(m, t.rollCount || 0), 0);
      const chipStyle = filledTheme
        ? `background-color:${filledTheme.chipBg}; color:${filledTheme.text};`
        : '';
      return `<div class="mt-0.5 flex items-center gap-1 text-[9px] font-bold" onclick="event.stopPropagation()">
        <span class="px-1 rounded ${filledTheme ? '' : 'bg-indigo-50 text-indigo-700'}" style="${chipStyle}" title="${doneCnt}/${active.length} weekly tasks completed${missedCnt > 0 ? ` (${missedCnt} missed)` : ''}">&#9745; ${doneCnt}/${active.length}</span>
        ${maxRoll > 0 ? `<span class="pp-task-roll ${maxRoll >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1'}">&#8635;${maxRoll}</span>` : ''}
        ${missedCnt > 0 ? `<span class="pp-task-missed-badge" title="${missedCnt} unperformed task(s) rolled forward">&#8618;${missedCnt}</span>` : ''}
      </div>`;
    }

    const safeD = escapeHtml(deptId);
    const safeP = escapeHtml(projId);
    const safePk = escapeHtml(periodKey);
    const containerKey = `${deptId}::${projId}::${periodKey}`;

    const rowsHtml = list.map(t => {
      if (t.isMissedTrace) {
        const destShort = String(t.rolledToWeek || t.currentWeek || '').split('-')[1] || t.currentWeek || '';
        const statusLabel = t.done
          ? `Not performed in ${t.missedInWeek || periodKey} — rolled to ${t.currentWeek} (completed there)`
          : `Not performed in ${t.missedInWeek || periodKey} — rolled over to ${t.currentWeek} (↻${t.rollCount || 1})`;
        return `<div class="pp-task-row is-missed-trace" title="${escapeHtml(statusLabel)}" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
          <span class="pp-task-missed-icon" aria-hidden="true">&#8618;</span>
          <span class="pp-task-body">
            <span class="pp-task-txt is-missed">${escapeHtml(t.text)}</span>
            <span class="pp-task-meta"><span class="pp-task-missed-badge" title="${escapeHtml(statusLabel)}">Missed &rarr; ${escapeHtml(destShort)}</span></span>
          </span>
        </div>`;
      }
      const safeId = escapeHtml(t.id);
      const wkTag = isMonth && t.currentWeek ? `<span class="pp-task-wk-tag">${escapeHtml(t.currentWeek.split('-')[1] || t.currentWeek)}</span>` : '';
      const txtCls = t.dropped ? 'is-dropped' : (t.done ? 'is-done' : '');
      const ownerBadge = t.owner
        ? `<span class="pp-task-owner-pill" title="Owner: ${escapeHtml(t.owner)}">@${escapeHtml(t.owner)}</span>`
        : '';
      const blockedBadge = (t.blocked && !t.done && !t.dropped)
        ? `<span class="pp-task-blocked-pill" title="${escapeHtml(t.blockerNote ? 'Blocked: ' + t.blockerNote : 'Task is blocked')}">Blocked</span>`
        : '';
      const rollBadge = renderRollBadgeHtml(t);
      const metaBadges = `${blockedBadge}${ownerBadge}${rollBadge}`;
      const metaHtml = metaBadges ? `<span class="pp-task-meta">${metaBadges}</span>` : '';
      const statusTip = t.dropped
        ? 'Dropped task (will not roll over)'
        : (t.done
            ? `Completed${t.doneWeek ? ' in ' + t.doneWeek : ''}`
            : `Open task (origin ${t.originWeek})${t.owner ? ' • Owner: ' + t.owner : ''}${t.blocked ? ' • BLOCKED' + (t.blockerNote ? ': ' + t.blockerNote : '') : ''}${t.carryReason ? ' • Reason: ' + t.carryReason : ''}`);
      return `<label class="pp-task-row" title="${escapeHtml(statusTip)}" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
        <input type="checkbox" class="pp-task-cb" ${t.done ? 'checked' : ''} ${isPresent || t.dropped ? 'disabled' : ''}
          onchange="ppToggleAllocationTask('${safeId}', event)" aria-label="Toggle task: ${escapeHtml(t.text)}" />
        <span class="pp-task-body">
          <span class="pp-task-txt ${txtCls}">${wkTag}${escapeHtml(t.text)}${t.carryReason && !t.done && !t.dropped ? `<span class="pp-task-reason-line">&#8627; ${escapeHtml(t.carryReason)}</span>` : ''}</span>
          ${metaHtml}
        </span>
      </label>`;
    }).join('');

    const addBtnStyle = filledTheme
      ? `color:${filledTheme.commentText}; background-color:${filledTheme.chipBg};`
      : 'color:#4338ca; background-color:rgba(79,70,229,.08);';

    const quickAddBtn = !isPresent
      ? `<button type="button" class="pp-task-add-btn ${list.length ? '' : 'desktop-hover-reveal opacity-0 group-hover/pill:opacity-100'}" style="${addBtnStyle}"
           onclick="ppOpenInlineTaskInput('${safeD}', '${safeP}', '${safePk}', event)" onmousedown="event.stopPropagation()"
           title="Add a weekly checkable task directly to this allocation">+ Task</button>`
      : '';

    const taskSize = (typeof ui !== 'undefined' && ui && (ui.noteSize === 'sm' || ui.noteSize === 'lg')) ? ui.noteSize : 'md';
    const missedTagHtml = missedCnt > 0 ? ` <span class="opacity-75">&middot; ${missedCnt} missed</span>` : '';
    const headerHtml = list.length
      ? `<div class="flex items-center justify-between gap-1 mb-1 pp-task-hdr font-bold" style="opacity:.82">
           <span>Tasks ${doneCnt}/${active.length}${missedTagHtml}</span>
           ${quickAddBtn}
         </div>`
      : '';

    if (!list.length) {
      if (isPresent) return '';
      return `<div class="mt-1 flex items-center justify-between" data-pp-task-slot="${escapeHtml(containerKey)}" draggable="false" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
        ${quickAddBtn}
      </div>`;
    }

    const boxStyle = filledTheme
      ? `background-color:${filledTheme.commentBg}; border: 1px solid ${filledTheme.commentBorder}; color:${filledTheme.commentText};`
      : '';
    const boxCls = filledTheme
      ? `pp-cell-tasks pp-tasks-sz-${taskSize}`
      : `pp-cell-tasks pp-cell-tasks-accent pp-tasks-sz-${taskSize}`;

    return `<div class="${boxCls}" data-pp-task-slot="${escapeHtml(containerKey)}" style="${boxStyle}" draggable="false" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
      ${headerHtml}
      <div class="pp-task-list">${rowsHtml}</div>
    </div>`;
  }

  /* Renders the compact Weekly Meeting Task Completion (Say-Do) bar & Meeting Filter pills above the Roadmap. */
  function ppRenderWeeklyTaskSummaryBar(db, periods, visibleDepts, visibleProjs) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks)) return '';
    const activeFilter = (typeof ui !== 'undefined' && ui && ui.taskFilter) || 'all';
    const deptIds = (visibleDepts || []).map(d => d.id);
    const projIds = (visibleProjs || []).map(p => p.id);
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, deptIds, projIds);
    const allStats = ppComputeWeeklyTaskStats(db, null, ui.timeUnit, deptIds, projIds);

    if (allStats.total === 0 && activeFilter === 'all') return '';

    const barColor = stats.sayDoPct >= 80 ? '#059669' : (stats.sayDoPct >= 50 ? '#d97706' : '#4f46e5');
    const filterBtn = (mode, label) => {
      const on = activeFilter === mode;
      return `<button type="button" onclick="ppSetTaskFilter('${mode}')" class="pp-saydo-pill pp-saydo-filter${on ? ' is-active' : ''}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
    };

    const basisLabel = stats.sayDoBasis === 'closed'
      ? (stats.closedWeeksCount === 1 && stats.lastWeek ? `Last Wk (${stats.lastWeek.split('-')[1] || stats.lastWeek}) Say-Do` : `Past ${stats.closedWeeksCount} Wks Say-Do`)
      : (stats.sayDoBasis === 'current' ? `This Wk (${stats.currentWeek.split('-')[1] || stats.currentWeek}) Progress` : 'Planned Tasks');

    const cwShort = stats.currentWeek.split('-')[1] || stats.currentWeek;
    const lwShort = stats.lastWeek ? (stats.lastWeek.split('-')[1] || stats.lastWeek) : '';
    const secondaryWeekPill = stats.sayDoBasis === 'closed' && stats.currentWeekTotal > 0
      ? `<span class="pp-saydo-pill" style="background:#f0fdfa;color:#0f766e;border-color:#99f6e4" title="Active tasks scheduled in This Week (${escapeHtml(stats.currentWeek)})">This Wk ${escapeHtml(cwShort)}: ${stats.currentWeekDone}/${stats.currentWeekTotal}</span>`
      : (stats.sayDoBasis !== 'closed' && stats.lastWeekTotal > 0
          ? `<span class="pp-saydo-pill" style="background:#fffbeb;color:#92400e;border-color:#fcd34d" title="Last Week (${escapeHtml(stats.lastWeek)}) closed commitment score">Last Wk ${escapeHtml(lwShort)} Say-Do: ${stats.lastWeekDone}/${stats.lastWeekTotal} (${stats.lastWeekSayDoPct}%)</span>`
          : '');

    const triageTotal = (allStats.rolledOpen || 0) + (allStats.blockedOpen || 0);
    const scopeDeptAttr = (typeof ui !== 'undefined' && ui && ui.filterDept && ui.filterDept !== 'all') ? `'${escapeHtml(ui.filterDept)}'` : `'all'`;
    const triageBtnHtml = triageTotal > 0
      ? `<button type="button" onclick="typeof ppOpenCarryOverTriageModal==='function'&&ppOpenCarryOverTriageModal(${scopeDeptAttr})"
          title="Open 60-second Carry-Over & Blocker Triage Queue"
          class="pp-saydo-pill pp-saydo-filter" style="background:#fffbeb;color:#92400e;border-color:#fcd34d">Triage (${triageTotal})</button>`
      : '';

    return `<div id="ppWeeklyTaskBar" class="pp-saydo-bar" role="region" aria-label="Weekly meeting task completion summary">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-extrabold text-slate-800 dark:text-slate-100 uppercase tracking-wide text-[10px]">&#9745; Weekly Tasks (Say-Do)</span>
        <span class="font-extrabold tabular-nums" title="${escapeHtml(basisLabel)}">${escapeHtml(basisLabel)}: ${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
        <div role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.sayDoPct}" style="width:74px;height:7px;border-radius:9999px;background:#e2e8f0;overflow:hidden"><div style="width:${stats.sayDoPct}%;height:100%;background:${barColor}"></div></div>
        ${secondaryWeekPill}
        ${stats.open > 0 ? `<span class="pp-saydo-pill" style="background:#f1f5f9;color:#334155">${stats.open} open</span>` : ''}
        ${stats.missedOut > 0 ? `<span class="pp-saydo-pill pp-task-missed-badge" title="Tasks planned in this visible window that were not performed and rolled forward">&#8618; ${stats.missedOut} missed</span>` : ''}
        ${stats.rolledOpen > 0 ? `<span class="pp-saydo-pill pp-task-roll-1" title="Unchecked tasks automatically rolled from previous weeks">&#8635; ${stats.rolledOpen} rolled</span>` : ''}
        ${stats.agingOpen > 0 ? `<span class="pp-saydo-pill pp-task-roll-2" title="Tasks rolled 2 or more consecutive weeks — review blockers">&#9888; ${stats.agingOpen} aging (&ge;2&times;)</span>` : ''}
        ${stats.blockedOpen > 0 ? `<span class="pp-saydo-pill pp-task-blocked-pill" title="Blocked open tasks requiring escalation or decision">${stats.blockedOpen} blocked</span>` : ''}
      </div>
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter roadmap by tasks">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Meeting Filter:</span>
        ${filterBtn('all', 'All')}
        ${filterBtn('hasTasks', 'Has Tasks')}
        ${filterBtn('open', 'Open Only')}
        ${filterBtn('rolled', '&#8635; Rolled Only')}
        ${filterBtn('blocked', 'Blocked')}
        ${triageBtnHtml}
      </div>
    </div>`;
  }

  /* Renders a compact per-row Tasks / Say-Do status block for Detailed Department & Project row headers in the Roadmap. */
  function ppRenderRowTaskSummaryHtml(db, periods, deptId, projId, visibleDeptIds, visibleProjIds) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return '';
    const dFilter = deptId ? [deptId] : visibleDeptIds;
    const pFilter = projId ? [projId] : visibleProjIds;
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, dFilter, pFilter);
    if (!stats || stats.activeTotal === 0) return '';

    const barCls = stats.sayDoPct >= 80 ? 'bg-emerald-500' : (stats.sayDoPct >= 50 ? 'bg-amber-500' : 'bg-indigo-500');
    const txtCls = stats.sayDoPct >= 80 ? 'text-emerald-700 font-bold' : (stats.sayDoPct >= 50 ? 'text-amber-700 font-bold' : 'text-indigo-700 font-bold');
    const rollPill = stats.rolledOpen > 0
      ? `<span class="pp-task-roll ${stats.agingOpen > 0 ? 'pp-task-roll-2' : 'pp-task-roll-1'}" title="${stats.rolledOpen} open task(s) rolled from prior week(s)${stats.agingOpen > 0 ? ` (${stats.agingOpen} aging ≥2×)` : ''}">&#8635;${stats.rolledOpen}</span>`
      : '';
    const missedPill = stats.missedOut > 0
      ? `<span class="pp-task-missed-badge" title="${stats.missedOut} unperformed task(s) rolled forward past this window">&#8618;${stats.missedOut}</span>`
      : '';
    const tip = `Weekly Tasks Say-Do: ${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)${stats.open > 0 ? `, ${stats.open} open` : ''}${stats.missedOut > 0 ? `, ${stats.missedOut} missed` : ''}${stats.rolledOpen > 0 ? `, ${stats.rolledOpen} rolled` : ''}`;

    return `<div class="mt-1.5 pp-row-task-summary" title="${escapeHtml(tip)}">
      <div class="flex items-center justify-between gap-1 text-[9px] leading-none mb-0.5">
        <span class="text-slate-500 uppercase font-semibold">&#9745; ${stats.sayDoBasis === 'closed' ? 'Say-Do' : 'Tasks'}</span>
        <span class="inline-flex items-center gap-1 tabular-nums ${txtCls}">
          <span>${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
          ${rollPill}${missedPill}
        </span>
      </div>
      <div class="w-full h-1 rounded-full bg-slate-200/80 overflow-hidden" aria-hidden="true">
        <div class="h-full ${barCls} rounded-full" style="width:${Math.min(100, stats.sayDoPct)}%"></div>
      </div>
    </div>`;
  }

  /* Refreshes open Cell Detail Modal (preserving unsaved note drafts) after an inline task mutation. */
  function refreshOpenCellDetailModalIfAny() {
    const root = typeof document !== 'undefined' ? document.getElementById('cellDetailModalRoot') : null;
    if (!root || !root.dataset || !root.dataset.cellRowId || !root.dataset.cellPeriodKey) return;
    if (typeof openCellDetailModal !== 'function') return;
    const rowId = root.dataset.cellRowId;
    const periodKey = root.dataset.cellPeriodKey;
    const drafts = new Map();
    root.querySelectorAll('.cell-comment-input').forEach(ta => {
      if (ta && ta.dataset && ta.dataset.commentDept && ta.dataset.commentProj) {
        drafts.set(`${ta.dataset.commentDept}::${ta.dataset.commentProj}`, ta.value);
      }
    });
    openCellDetailModal(rowId, periodKey);
    const nextRoot = document.getElementById('cellDetailModalRoot');
    if (nextRoot && drafts.size > 0) {
      nextRoot.querySelectorAll('.cell-comment-input').forEach(ta => {
        if (ta && ta.dataset && ta.dataset.commentDept && ta.dataset.commentProj) {
          const key = `${ta.dataset.commentDept}::${ta.dataset.commentProj}`;
          if (drafts.has(key)) ta.value = drafts.get(key);
        }
      });
    }
  }

  function stampDeptCheckInIfAvailable(deptId, db) {
    if (deptId && typeof ppRecordDeptCheckIn === 'function') {
      ppRecordDeptCheckIn(deptId, db);
    }
  }

  /* ---------- Direct Interactive Actions ---------- */
  function ppSetTaskFilter(mode) {
    if (typeof ui === 'undefined' || !ui) return;
    ui.taskFilter = ['all', 'hasTasks', 'open', 'rolled', 'blocked'].includes(mode) ? mode : 'all';
    if (typeof renderAll === 'function') renderAll();
  }

  function ppAddAllocationTask(deptId, projId, periodKey, text, timeUnitOverride, meta = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const cleanText = String(text || '').trim().slice(0, 300);
    if (!cleanText) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return null;
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];

    const unit = timeUnitOverride || (typeof ui !== 'undefined' && ui ? ui.timeUnit : 'week');
    const wk = ppResolveTaskWeekForPeriod(periodKey, unit);
    const nowIso = new Date().toISOString();

    if (typeof pushUndoState === 'function') pushUndoState('Add Weekly Task');
    ppAutoRolloverAllocationTasks(db);

    const safeMeta = (meta && typeof meta === 'object') ? meta : {};
    const owner = String(safeMeta.owner || '').trim().slice(0, 80);
    const blocked = Boolean(safeMeta.blocked);
    const blockerNote = String(safeMeta.blockerNote || '').trim().slice(0, 200);
    const carryReason = String(safeMeta.carryReason || '').trim().slice(0, 200);

    const task = {
      id: typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      deptId: String(deptId),
      projectId: String(projId),
      originWeek: wk,
      currentWeek: wk,
      text: cleanText,
      done: false,
      doneAt: '',
      doneWeek: '',
      rollCount: 0,
      dropped: false,
      ...(owner ? { owner } : {}),
      ...(blocked ? { blocked: true } : {}),
      ...(blockerNote ? { blockerNote } : {}),
      ...(carryReason ? { carryReason } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.allocationTasks.push(task);
    stampDeptCheckInIfAvailable(deptId, db);

    const d = (db.departments || []).find(x => x.id === deptId);
    const p = (db.projects || []).find(x => x.id === projId);
    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `Added task [${d ? d.code : deptId} -> ${p ? p.code : projId} · ${wk}]: ${cleanText.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppToggleAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;

    ppAutoRolloverAllocationTasks(db);
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    if (typeof pushUndoState === 'function') pushUndoState(task.done ? 'Reopen Task' : 'Complete Task');
    const nowIso = new Date().toISOString();
    const nowWk = safeTodayWeek();
    task.done = !task.done;
    task.dropped = false;
    task.updatedAt = nowIso;
    if (task.done) {
      task.doneAt = nowIso;
      task.doneWeek = nowWk;
    } else {
      task.doneAt = '';
      task.doneWeek = '';
      // If reopening a past-week task, auto-roll it forward immediately
      ppAutoRolloverAllocationTasks(db, nowWk);
    }
    stampDeptCheckInIfAvailable(task.deptId, db);

    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `${task.done ? 'Completed' : 'Reopened'} task (${task.currentWeek}${task.rollCount ? ` ↻${task.rollCount}` : ''}): ${task.text.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppToggleDropAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;

    ppAutoRolloverAllocationTasks(db);
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    if (typeof pushUndoState === 'function') pushUndoState(task.dropped ? 'Restore Task' : 'Drop Task');
    task.dropped = !task.dropped;
    if (task.dropped) {
      task.done = false;
      task.doneAt = '';
      task.doneWeek = '';
    } else {
      ppAutoRolloverAllocationTasks(db);
    }
    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);

    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `${task.dropped ? 'Dropped' : 'Restored'} task (${task.currentWeek}): ${task.text.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppUpdateAllocationTaskMeta(taskId, patch = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !patch || typeof patch !== 'object') return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    let changed = false;
    const applyStr = (field, maxLen) => {
      if (!Object.prototype.hasOwnProperty.call(patch, field)) return false;
      const next = String(patch[field] || '').trim().slice(0, maxLen);
      const prev = String(task[field] || '');
      if (next === prev) return false;
      if (next) task[field] = next;
      else delete task[field];
      return true;
    };

    if (typeof pushUndoState === 'function') pushUndoState('Update Task Metadata');
    if (applyStr('owner', 80)) changed = true;
    if (applyStr('blockerNote', 200)) changed = true;
    if (applyStr('carryReason', 200)) changed = true;
    if (Object.prototype.hasOwnProperty.call(patch, 'blocked')) {
      const nextBlk = Boolean(patch.blocked);
      if (Boolean(task.blocked) !== nextBlk) {
        if (nextBlk) task.blocked = true;
        else {
          delete task.blocked;
          if (!Object.prototype.hasOwnProperty.call(patch, 'blockerNote')) delete task.blockerNote;
        }
        changed = true;
      }
    }
    if (!changed) return task;

    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);
    if (typeof addChangeLog === 'function') {
      const tag = task.blocked ? ' [BLOCKED]' : (task.owner ? ` [@${task.owner}]` : '');
      addChangeLog('Task', `Updated task metadata${tag}: ${task.text.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppDeferAllocationTask(taskId, weeksDelta = 1) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task || task.done || task.dropped) return null;

    const delta = Math.max(1, Math.min(12, parseInt(weeksDelta, 10) || 1));
    const nowWk = safeTodayWeek();
    const baseWk = (isValidWeekKey(task.currentWeek) && ppWeeksBetweenIsoWeeks(nowWk, task.currentWeek) > 0)
      ? task.currentWeek
      : nowWk;
    const targetWk = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(baseWk, delta) : baseWk;
    if (!isValidWeekKey(targetWk) || targetWk === task.currentWeek) return task;

    if (typeof pushUndoState === 'function') pushUndoState('Defer Weekly Task');
    const prevWk = task.currentWeek;
    task.currentWeek = targetWk;
    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);

    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `Deferred task (${prevWk} -> ${targetWk}): ${task.text.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppUpdateAllocationTaskText(taskId, newText) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const clean = String(newText || '').trim().slice(0, 300);
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !clean) return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task || task.text === clean) return task;
    if (typeof pushUndoState === 'function') pushUndoState('Edit Task');
    task.text = clean;
    task.updatedAt = new Date().toISOString();
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppDeleteAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return false;
    const idx = db.allocationTasks.findIndex(t => t && t.id === taskId);
    if (idx < 0) return false;
    const removed = db.allocationTasks[idx];
    if (typeof pushUndoState === 'function') pushUndoState('Delete Task');
    db.allocationTasks.splice(idx, 1);
    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `Deleted task (${removed.currentWeek}): ${removed.text.slice(0, 80)}`);
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return true;
  }

  /* Inline quick-add input directly inside the Roadmap cell card or Cell Detail Modal */
  function ppOpenInlineTaskInput(deptId, projId, periodKey, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    const slotKey = `${deptId}::${projId}::${periodKey}`;
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    const slot = (triggerEl && typeof triggerEl.closest === 'function' && triggerEl.closest('[data-pp-task-slot]'))
      || document.querySelector(`[data-pp-task-slot="${CSS.escape(slotKey)}"]`);
    if (!slot) {
      if (typeof openAllocationModal === 'function') openAllocationModal(deptId, projId, periodKey);
      return;
    }
    const existingInput = slot.querySelector('.pp-task-quick-input');
    if (existingInput) { existingInput.focus(); return; }

    const wrap = document.createElement('div');
    wrap.className = 'pp-task-quick-wrap';
    wrap.setAttribute('onclick', 'event.stopPropagation()');
    wrap.setAttribute('onmousedown', 'event.stopPropagation()');

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'pp-task-quick-input';
    inp.placeholder = 'New weekly task... (Enter)';
    inp.maxLength = 300;
    inp.setAttribute('aria-label', 'New weekly task');

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'pp-task-quick-save';
    saveBtn.textContent = 'Add';

    const commitInline = () => {
      const val = inp.value.trim();
      if (!val) { wrap.remove(); return; }
      ppAddAllocationTask(deptId, projId, periodKey, val);
    };

    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commitInline(); }
      else if (e.key === 'Escape') { e.preventDefault(); wrap.remove(); }
    });
    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); commitInline(); });

    wrap.appendChild(inp);
    wrap.appendChild(saveBtn);
    slot.appendChild(wrap);
    inp.focus();
  }

  /* ---------- Allocation Modal Task Editor ---------- */
  function ppRenderAllocModalTasks() {
    injectTaskStyles();
    const wrap = document.getElementById('mAllocTasksWrap');
    if (!wrap) return;
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!deptId || !projId || !pk || !db) { wrap.innerHTML = ''; return; }

    ppAutoRolloverAllocationTasks(db);
    const tasks = ppGetCellTasks(deptId, projId, pk, ui.timeUnit, db);
    const liveTasks = tasks.filter(t => !t.isMissedTrace);
    const ctxKey = `${deptId}::${projId}::${pk}`;
    if (ctxKey !== modalTaskContextKey) {
      modalTaskContextKey = ctxKey;
      modalTaskSelectMode = false;
      modalSelectedTaskIds = new Set();
    }
    const liveIdSet = new Set(liveTasks.map(t => t.id));
    Array.from(modalSelectedTaskIds).forEach(id => { if (!liveIdSet.has(id)) modalSelectedTaskIds.delete(id); });
    if (liveTasks.length < 2) {
      modalTaskSelectMode = false;
      modalSelectedTaskIds.clear();
    }
    const active = tasks.filter(t => t.isMissedTrace || !t.dropped);
    const doneCnt = active.filter(t => !t.isMissedTrace && t.done).length;
    const rolledOpenCnt = liveTasks.filter(t => !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0).length;
    const blockedOpenCnt = liveTasks.filter(t => !t.done && !t.dropped && Boolean(t.blocked)).length;
    const targetWk = ppResolveTaskWeekForPeriod(pk, ui.timeUnit);
    const allLiveSelected = liveTasks.length > 0 && liveTasks.every(t => modalSelectedTaskIds.has(t.id));

    const buildOwnerOptionsHtml = (selectedOwner, taskDeptId) => {
      const names = [];
      const seen = new Set();
      const pushName = (rawName) => {
        const clean = String(rawName || '').trim();
        if (!clean || seen.has(clean.toLowerCase())) return;
        seen.add(clean.toLowerCase());
        names.push(clean);
      };
      const deptObj = (db.departments || []).find(d => d && d.id === taskDeptId);
      if (deptObj && deptObj.manager) pushName(deptObj.manager);
      (db.peopleDirectory || []).forEach(p => pushName(p && p.name));
      if (selectedOwner) pushName(selectedOwner);
      return `<option value="">Owner: Unassigned</option>` + names.map(n =>
        `<option value="${escapeHtml(n)}" ${selectedOwner === n ? 'selected' : ''}>@${escapeHtml(n)}</option>`
      ).join('');
    };

    const rowsHtml = tasks.length
      ? tasks.map(t => {
          if (t.isMissedTrace) {
            const destShort = String(t.rolledToWeek || t.currentWeek || '').split('-')[1] || t.currentWeek || '';
            const traceSub = t.done
              ? `Not performed in ${t.missedInWeek || targetWk} • Rolled to ${t.currentWeek} (completed)`
              : `Not performed in ${t.missedInWeek || targetWk} • Rolled to ${t.currentWeek} (↻${t.rollCount || 1})`;
            return `<div class="flex items-center gap-2 p-2 rounded-xl border border-dashed border-rose-200 bg-rose-50/40 dark:bg-rose-950/20 dark:border-rose-900/50 opacity-85">
              <span class="pp-task-missed-icon" aria-hidden="true">&#8618;</span>
              <div class="flex-1 min-w-0">
                <div class="text-xs font-medium italic text-slate-700 dark:text-slate-300 break-words">${escapeHtml(t.text)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(traceSub)}</div>
              </div>
              <span class="pp-task-missed-badge">Missed &rarr; ${escapeHtml(destShort)}</span>
            </div>`;
          }
          const safeId = escapeHtml(t.id);
          const originNote = t.rollCount > 0 ? `Started ${t.originWeek} • Rolled ${t.rollCount}×` : `Origin ${t.originWeek}`;
          const selChecked = modalSelectedTaskIds.has(t.id);
          const isRolledOpen = !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0;
          const showMetaRow = !t.dropped;
          const showRollReason = isRolledOpen || (!t.done && !t.dropped && Boolean(t.carryReason));
          const cardToneCls = selChecked
            ? 'border-rose-300 bg-rose-50/50 dark:bg-rose-950/20'
            : (t.blocked && !t.done && !t.dropped
                ? 'border-rose-200 bg-rose-50/25 dark:bg-slate-900 dark:border-rose-800/70'
                : (isRolledOpen
                    ? 'border-amber-300 bg-amber-50/45 dark:bg-amber-950/20 dark:border-amber-800/70'
                    : 'border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700'));
          return `<div class="p-2 rounded-xl border space-y-1.5 ${cardToneCls}">
            <div class="flex items-center gap-2">
              ${modalTaskSelectMode ? `<input type="checkbox" data-pp-sel-task="${safeId}" ${selChecked ? 'checked' : ''} onchange="ppModalToggleTaskSelect('${safeId}', this.checked)" aria-label="Select task for bulk delete" class="w-3.5 h-3.5 rounded cursor-pointer shrink-0" style="accent-color:#e11d48" />` : ''}
              <input type="checkbox" class="pp-task-cb" ${t.done ? 'checked' : ''} ${t.dropped ? 'disabled' : ''}
                onchange="ppModalToggleTask('${safeId}')" aria-label="Toggle task completion" />
              <div class="flex-1 min-w-0">
                <input type="text" value="${escapeHtml(t.text)}" onchange="ppModalUpdateTaskText('${safeId}', this.value)"
                  class="w-full bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:underline ${t.done || t.dropped ? 'line-through opacity-60' : ''}" />
                <div class="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                  <span>${escapeHtml(originNote)}</span>
                  ${t.dropped ? '<span class="px-1 rounded bg-slate-100 text-slate-600 font-bold">Dropped</span>' : ''}
                </div>
              </div>
              ${renderRollBadgeHtml(t)}
              ${!t.done && !t.dropped ? `<button type="button" onclick="ppModalDeferTask('${safeId}')" title="Defer task to Next Week"
                class="px-1.5 py-1 rounded-lg text-[10px] font-bold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:text-indigo-300 shrink-0">Next Wk &rarr;</button>` : ''}
              <button type="button" onclick="ppModalToggleDropTask('${safeId}')" title="${t.dropped ? 'Restore task so it tracks again' : 'Drop/cancel task so it stops rolling over'}"
                class="px-1.5 py-1 rounded-lg text-[10px] font-bold border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 shrink-0">${t.dropped ? 'Restore' : 'Drop'}</button>
              <button type="button" onclick="ppModalDeleteTask('${safeId}')" title="Delete task permanently" aria-label="Delete task"
                class="w-6 h-6 rounded-lg text-rose-600 hover:bg-rose-50 font-bold flex items-center justify-center shrink-0">&times;</button>
            </div>
            ${showMetaRow ? `<div class="flex flex-wrap items-center gap-1.5 pl-5 text-[10px]">
              <select aria-label="Task owner" onchange="ppModalUpdateTaskMeta('${safeId}', { owner: this.value })"
                class="px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-semibold max-w-[140px]">
                ${buildOwnerOptionsHtml(t.owner || '', t.deptId)}
              </select>
              ${!t.done ? `<button type="button" onclick="ppModalToggleTaskBlocked('${safeId}')" aria-pressed="${t.blocked ? 'true' : 'false'}"
                class="px-1.5 py-0.5 rounded-lg border font-bold transition ${t.blocked ? 'border-rose-300 bg-rose-100 text-rose-800' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-rose-50 hover:text-rose-700'}">
                ${t.blocked ? '&#9888; Blocked' : 'Flag Blocked'}
              </button>` : ''}
              ${t.blocked && !t.done ? `<input type="text" value="${escapeHtml(t.blockerNote || '')}" maxlength="200" placeholder="Blocker dependency / owner..."
                onchange="ppModalUpdateTaskMeta('${safeId}', { blockerNote: this.value })"
                class="flex-1 min-w-[140px] px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50/40 text-rose-900 placeholder:text-rose-400" />` : ''}
              ${showRollReason ? `<input type="text" value="${escapeHtml(t.carryReason || '')}" maxlength="200" placeholder="Carry-over reason (rolled ${t.rollCount}×)..."
                onchange="ppModalUpdateTaskMeta('${safeId}', { carryReason: this.value })"
                class="flex-1 min-w-[150px] px-2 py-0.5 rounded-lg border border-amber-200 bg-amber-50/40 text-amber-950 placeholder:text-amber-600/70" />` : ''}
            </div>` : ''}
          </div>`;
        }).join('')
      : `<div class="text-[11px] text-slate-400 italic py-1">No weekly tasks yet. Unchecked tasks automatically roll to the next week and increment their &#8635; counter.</div>`;

    const selectToggleBtn = liveTasks.length >= 2
      ? `<button type="button" onclick="ppModalToggleTaskSelectMode()" class="px-2 py-0.5 rounded-lg border text-[10px] font-bold transition ${modalTaskSelectMode ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'}">${modalTaskSelectMode ? 'Done' : 'Select'}</button>`
      : '';
    const bulkTaskBar = modalTaskSelectMode ? `
      <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-rose-50/70 border border-rose-200 text-[11px]">
        <label class="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" ${allLiveSelected ? 'checked' : ''} onchange="ppModalSelectAllTasks(this.checked)" class="w-3.5 h-3.5 rounded cursor-pointer" style="accent-color:#e11d48" />
          <span>Select all (${liveTasks.length})</span>
        </label>
        <div class="flex items-center gap-1.5">
          ${modalSelectedTaskIds.size > 0 ? `<button type="button" onclick="ppModalBulkDeleteTasks()" class="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px]">Delete Selected (${modalSelectedTaskIds.size})</button>` : '<span class="text-slate-400">Pick tasks to delete</span>'}
        </div>
      </div>` : '';

    const deptObj = (db.departments || []).find(d => d && d.id === deptId);
    const deptCode = deptObj ? deptObj.code : deptId;
    const projMap = new Map((db.projects || []).map(p => [p.id, p]));
    const otherDeptCarry = (db.allocationTasks || [])
      .filter(t => t && !t.done && !t.dropped && t.deptId === deptId && t.projectId !== projId && ((Number(t.rollCount) || 0) > 0 || Boolean(t.blocked)))
      .sort((a, b) => ((b.blocked ? 1 : 0) - (a.blocked ? 1 : 0)) || ((Number(b.rollCount) || 0) - (Number(a.rollCount) || 0)));

    const otherCarryHtml = otherDeptCarry.length > 0
      ? `<div class="mt-2 p-2.5 rounded-xl border border-amber-200 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-800/60 space-y-1.5">
           <div class="flex items-center justify-between gap-2 text-[10.5px] font-bold text-amber-900 dark:text-amber-200">
             <span>&#8635; Carried-Over &amp; Blocked on Other Projects in [${escapeHtml(deptCode)}] (${otherDeptCarry.length})</span>
           </div>
           <div class="space-y-1 max-h-32 overflow-y-auto pr-0.5">
             ${otherDeptCarry.map(ot => {
               const safeOId = escapeHtml(ot.id);
               const op = projMap.get(ot.projectId);
               const opCode = op ? op.code : ot.projectId;
               return `<div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/90 dark:bg-slate-900 border border-amber-200/80 text-[11px]">
                 <input type="checkbox" class="pp-task-cb" onchange="ppModalToggleTask('${safeOId}')" aria-label="Mark task done" />
                 <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono font-bold text-[10px] shrink-0">${escapeHtml(opCode)}</span>
                 ${renderRollBadgeHtml(ot)}
                 ${ot.blocked ? '<span class="pp-task-blocked-pill shrink-0">Blocked</span>' : ''}
                 <span class="flex-1 min-w-0 truncate font-medium text-slate-800 dark:text-slate-100" title="${escapeHtml(ot.text)}">${escapeHtml(ot.text)}</span>
                 <button type="button" onclick="if(typeof ppSelectAllocModalProject==='function')ppSelectAllocModalProject('${escapeHtml(ot.projectId)}')"
                   class="px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-indigo-700 font-bold text-[10px] shrink-0">Open &rarr;</button>
               </div>`;
             }).join('')}
           </div>
         </div>`
      : '';

    wrap.innerHTML = `
      <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/80 dark:bg-slate-800/60 dark:border-slate-700 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label for="mAllocNewTaskInput" class="font-semibold text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-1.5">
            <span>Weekly Tasks (${escapeHtml(targetWk)})</span>
            ${active.length ? `<span class="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">${doneCnt}/${active.length}</span>` : ''}
            ${rolledOpenCnt > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">&#8635;${rolledOpenCnt} rolled</span>` : ''}
            ${blockedOpenCnt > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">&#9888; ${blockedOpenCnt} blocked</span>` : ''}
          </label>
          <div class="flex items-center gap-2">
            ${typeof ppFindActiveGanttTasksForCell === 'function' ? (() => {
              const gMatches = ppFindActiveGanttTasksForCell(deptId, projId, targetWk, db);
              return gMatches.length > 0
                ? `<button type="button" onclick="if(typeof ppPullGanttTasksIntoWeeklyOps==='function')ppPullGanttTasksIntoWeeklyOps('${escapeHtml(deptId)}','${escapeHtml(projId)}','${escapeHtml(pk)}')" title="Pull ${gMatches.length} active Gantt task(s) scheduled in ${escapeHtml(targetWk)}" class="px-2 py-0.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[10px] font-bold transition">&darr; Pull Gantt (${gMatches.length})</button>`
                : '';
            })() : ''}
            ${selectToggleBtn}
            <span class="text-[10px] text-slate-400 hidden sm:inline">Auto-rolls unchecked tasks weekly</span>
          </div>
        </div>
        ${bulkTaskBar}
        <div class="space-y-1.5 max-h-44 overflow-y-auto">${rowsHtml}</div>
        <div class="flex items-center gap-1.5 pt-1">
          <input id="mAllocNewTaskInput" type="text" maxlength="300" placeholder="Add a deliverable or action item for ${escapeHtml(targetWk)}..."
            onkeydown="if(event.key==='Enter'){event.preventDefault();ppModalAddTask();}"
            class="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700 text-xs" />
          <button type="button" onclick="ppModalAddTask()" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">+ Add</button>
        </div>
      </div>
      ${otherCarryHtml}`;
  }

  function ppModalAddTask() {
    const inp = document.getElementById('mAllocNewTaskInput');
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    if (!inp || !deptId || !projId || !pk) return;
    const txt = inp.value.trim();
    if (!txt) { if (typeof inp.focus === 'function') inp.focus(); return; }
    const requestedWk = ppResolveTaskWeekForPeriod(pk, ui.timeUnit);
    const created = ppAddAllocationTask(deptId, projId, pk, txt);
    inp.value = '';
    if (created && created.currentWeek !== requestedWk && typeof showToast === 'function') {
      showToast(`Added task & rolled forward to This Week (${created.currentWeek})`, 'info', { undoable: true });
    }
    ppRenderAllocModalTasks();
    if (typeof renderAllocModalRecentProjectsStrip === 'function') renderAllocModalRecentProjectsStrip();
    if (typeof refreshAllocModalPrevContext === 'function') refreshAllocModalPrevContext();
    const nextInp = document.getElementById('mAllocNewTaskInput');
    if (nextInp && typeof nextInp.focus === 'function') nextInp.focus();
  }

  function ppFlushPendingModalTask(deptId, projId, pk) {
    const inp = document.getElementById('mAllocNewTaskInput');
    if (!inp) return false;
    const txt = inp.value.trim();
    if (!txt) return false;
    inp.value = '';
    return Boolean(ppAddAllocationTask(deptId, projId, pk, txt));
  }

  function ppModalDeferTask(taskId) {
    const res = ppDeferAllocationTask(taskId, 1);
    ppRenderAllocModalTasks();
    if (typeof renderAllocModalRecentProjectsStrip === 'function') renderAllocModalRecentProjectsStrip();
    if (typeof refreshAllocModalPrevContext === 'function') refreshAllocModalPrevContext();
    if (res && typeof showToast === 'function') {
      showToast(`Deferred task to ${res.currentWeek}`, 'info', { undoable: true });
    }
    return res;
  }

  function ppModalToggleTask(taskId) {
    ppToggleAllocationTask(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalUpdateTaskText(taskId, val) {
    ppUpdateAllocationTaskText(taskId, val);
    ppRenderAllocModalTasks();
  }

  function ppModalToggleDropTask(taskId) {
    ppToggleDropAllocationTask(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalDeleteTask(taskId) {
    ppDeleteAllocationTask(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalUpdateTaskMeta(taskId, patch) {
    ppUpdateAllocationTaskMeta(taskId, patch);
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskBlocked(taskId) {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (!task) return;
    ppUpdateAllocationTaskMeta(taskId, { blocked: !task.blocked });
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskSelectMode() {
    modalTaskSelectMode = !modalTaskSelectMode;
    if (!modalTaskSelectMode) modalSelectedTaskIds.clear();
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskSelect(taskId, checked) {
    if (!taskId) return;
    if (checked) modalSelectedTaskIds.add(taskId);
    else modalSelectedTaskIds.delete(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalSelectAllTasks(checked) {
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!deptId || !projId || !pk || !db) return;
    const live = ppGetCellTasks(deptId, projId, pk, ui.timeUnit, db).filter(t => !t.isMissedTrace);
    modalSelectedTaskIds.clear();
    if (checked) live.forEach(t => modalSelectedTaskIds.add(t.id));
    ppRenderAllocModalTasks();
  }

  function ppModalBulkDeleteTasks() {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !modalSelectedTaskIds.size) return;
    const idSet = new Set(modalSelectedTaskIds);
    const matching = db.allocationTasks.filter(t => t && idSet.has(t.id));
    if (!matching.length) return;
    if (typeof pushUndoState === 'function') pushUndoState(`Delete ${matching.length} weekly task${matching.length === 1 ? '' : 's'}`);
    db.allocationTasks = db.allocationTasks.filter(t => !t || !idSet.has(t.id));
    if (typeof addChangeLog === 'function') {
      addChangeLog('Task', `Bulk deleted ${matching.length} weekly task(s)`);
    }
    modalSelectedTaskIds.clear();
    modalTaskSelectMode = false;
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    ppRenderAllocModalTasks();
    if (typeof showToast === 'function') showToast(`Deleted ${matching.length} task${matching.length === 1 ? '' : 's'}`, 'info', { undoable: true });
  }

  /* ---------- Drag/Move/Copy & Project Shift Helpers ---------- */
  function ppMoveOrCopyCellTasks(srcDept, srcProj, srcPeriod, dstDept, dstProj, dstPeriod, timeUnit, isCopy, db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return;
    const srcWeeks = (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(srcPeriod)))
      ? new Set(typeof getWeeksInMonth === 'function' ? getWeeksInMonth(srcPeriod) : [])
      : new Set([String(srcPeriod)]);
    const dstWeek = ppResolveTaskWeekForPeriod(dstPeriod, timeUnit);
    const matches = db.allocationTasks.filter(t => t && t.deptId === srcDept && t.projectId === srcProj && srcWeeks.has(t.currentWeek));
    if (!matches.length) return;

    const nowIso = new Date().toISOString();
    matches.forEach(t => {
      if (isCopy) {
        db.allocationTasks.push({
          ...t,
          id: typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          deptId: dstDept,
          projectId: dstProj,
          originWeek: dstWeek,
          currentWeek: dstWeek,
          done: false,
          doneAt: '',
          doneWeek: '',
          rollCount: 0,
          dropped: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else {
        t.deptId = dstDept;
        t.projectId = dstProj;
        t.currentWeek = dstWeek;
        t.updatedAt = nowIso;
      }
    });
  }

  function ppShiftProjectAllocationTasks(projId, weekDelta, db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    if (!db || !Array.isArray(db.allocationTasks) || !weekDelta || typeof addWeeksToWeekKey !== 'function') return 0;
    let moved = 0;
    db.allocationTasks.forEach(t => {
      if (!t || t.projectId !== projId) return;
      if (isValidWeekKey(t.originWeek)) t.originWeek = addWeeksToWeekKey(t.originWeek, weekDelta);
      if (isValidWeekKey(t.currentWeek)) t.currentWeek = addWeeksToWeekKey(t.currentWeek, weekDelta);
      if (t.done && isValidWeekKey(t.doneWeek)) t.doneWeek = addWeeksToWeekKey(t.doneWeek, weekDelta);
      moved++;
    });
    return moved;
  }

  /* ---------- Health & Evolution Say-Do Summary Card ---------- */
  function ppRenderHealthTasksWidget(db, periods, filteredDepts, filteredProjs) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return '';
    const deptIds = (filteredDepts || db.departments || []).map(d => d.id);
    const projIds = (filteredProjs || db.projects || []).map(p => p.id);
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, deptIds, projIds);
    const allStats = ppComputeWeeklyTaskStats(db, null, ui.timeUnit, deptIds, projIds);
    if (allStats.total === 0) return '';

    const deptMap = new Map((db.departments || []).map(d => [d.id, d]));
    const projMap = new Map((db.projects || []).map(p => [p.id, p]));
    const agingRows = allStats.topAgingTasks.map(t => {
      const d = deptMap.get(t.deptId);
      const p = projMap.get(t.projectId);
      return `<tr class="border-t border-slate-100 dark:border-slate-700">
        <td class="py-1.5 pr-2 font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(t.text)}</td>
        <td class="py-1.5 pr-2 text-slate-500 whitespace-nowrap">${d ? `[${escapeHtml(d.code)}] ${escapeHtml(d.name)}` : '—'}</td>
        <td class="py-1.5 pr-2 text-slate-500 whitespace-nowrap">${p ? `[${escapeHtml(p.code)}] ${escapeHtml(p.name)}` : '—'}</td>
        <td class="py-1.5 pr-2 font-mono text-slate-500 whitespace-nowrap">${escapeHtml(t.originWeek)} &rarr; ${escapeHtml(t.currentWeek)}</td>
        <td class="py-1.5 text-right whitespace-nowrap">${renderRollBadgeHtml(t)}</td>
      </tr>`;
    }).join('');

    return `<div id="ppHealthTasksCard" class="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-xs space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-bold text-slate-900 dark:text-slate-100">Weekly Task Execution (Say-Do &amp; Rollover Tracker)</h3>
          <p class="text-[11px] text-slate-500">Tracks weekly deliverables completion rate and unchecked tasks automatically carried forward across weeks.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-extrabold">Window Say-Do: ${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
          <span class="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 font-bold">&#8635; ${allStats.rolledOpen} Rolled Open</span>
          ${allStats.agingOpen > 0 ? `<span class="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-extrabold">&#9888; ${allStats.agingOpen} Aging (&ge;2&times;)</span>` : ''}
        </div>
      </div>
      ${agingRows ? `<div class="overflow-x-auto"><table class="w-full text-xs text-left"><thead><tr class="text-[10px] uppercase tracking-wider text-slate-400"><th class="pb-1.5 pr-2">Carried-Over Open Task</th><th class="pb-1.5 pr-2">Department</th><th class="pb-1.5 pr-2">Project</th><th class="pb-1.5 pr-2">Origin &rarr; Current</th><th class="pb-1.5 text-right">Rolls</th></tr></thead><tbody>${agingRows}</tbody></table></div>` : '<div class="text-xs text-emerald-700 font-semibold">&#10003; No carried-over open tasks in the selected scope.</div>'}
    </div>`;
  }

  // Expose public API cleanly on globalThis
  globalThis.ppWeeksBetweenIsoWeeks = ppWeeksBetweenIsoWeeks;
  globalThis.ppResolveTaskWeekForPeriod = ppResolveTaskWeekForPeriod;
  globalThis.ppNormalizeAllocationTasksCollection = ppNormalizeAllocationTasksCollection;
  globalThis.ppGetEffectiveTaskState = ppGetEffectiveTaskState;
  globalThis.ppAutoRolloverAllocationTasks = ppAutoRolloverAllocationTasks;
  globalThis.ppIsTaskMissedInWeek = ppIsTaskMissedInWeek;
  globalThis.ppGetCellTasks = ppGetCellTasks;
  globalThis.ppMatchesTaskFilter = ppMatchesTaskFilter;
  globalThis.ppComputeWeeklyTaskStats = ppComputeWeeklyTaskStats;
  globalThis.ppRenderInlineCellTasksHtml = ppRenderInlineCellTasksHtml;
  globalThis.ppRenderWeeklyTaskSummaryBar = ppRenderWeeklyTaskSummaryBar;
  globalThis.ppRenderRowTaskSummaryHtml = ppRenderRowTaskSummaryHtml;
  globalThis.ppSetTaskFilter = ppSetTaskFilter;
  globalThis.ppAddAllocationTask = ppAddAllocationTask;
  globalThis.ppToggleAllocationTask = ppToggleAllocationTask;
  globalThis.ppToggleDropAllocationTask = ppToggleDropAllocationTask;
  globalThis.ppUpdateAllocationTaskText = ppUpdateAllocationTaskText;
  globalThis.ppUpdateAllocationTaskMeta = ppUpdateAllocationTaskMeta;
  globalThis.ppDeferAllocationTask = ppDeferAllocationTask;
  globalThis.ppDeleteAllocationTask = ppDeleteAllocationTask;
  globalThis.ppOpenInlineTaskInput = ppOpenInlineTaskInput;
  globalThis.ppRenderAllocModalTasks = ppRenderAllocModalTasks;
  globalThis.ppModalAddTask = ppModalAddTask;
  globalThis.ppFlushPendingModalTask = ppFlushPendingModalTask;
  globalThis.ppModalToggleTask = ppModalToggleTask;
  globalThis.ppModalUpdateTaskText = ppModalUpdateTaskText;
  globalThis.ppModalUpdateTaskMeta = ppModalUpdateTaskMeta;
  globalThis.ppModalToggleTaskBlocked = ppModalToggleTaskBlocked;
  globalThis.ppModalToggleDropTask = ppModalToggleDropTask;
  globalThis.ppModalDeferTask = ppModalDeferTask;
  globalThis.ppModalDeleteTask = ppModalDeleteTask;
  globalThis.ppModalToggleTaskSelectMode = ppModalToggleTaskSelectMode;
  globalThis.ppModalToggleTaskSelect = ppModalToggleTaskSelect;
  globalThis.ppModalSelectAllTasks = ppModalSelectAllTasks;
  globalThis.ppModalBulkDeleteTasks = ppModalBulkDeleteTasks;
  globalThis.ppMoveOrCopyCellTasks = ppMoveOrCopyCellTasks;
  globalThis.ppShiftProjectAllocationTasks = ppShiftProjectAllocationTasks;
  globalThis.ppRenderHealthTasksWidget = ppRenderHealthTasksWidget;
})();

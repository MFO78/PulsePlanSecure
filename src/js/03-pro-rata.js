    /* ============================================================================
     * 3. PRO-RATA CONVERSION & AGGREGATION ENGINE
     * ============================================================================ */

    function unitShortLabel(unit = ui.manpowerUnit) {
      if (unit === 'days') return 'Days';
      if (unit === 'hours') return 'Hours';
      return 'FTE';
    }

    function formatValue(val, unit = ui.manpowerUnit, includeUnit = true) {
      if (val === null || val === undefined || isNaN(val)) return '-';
      const rounded = unit === 'fte'
        ? Math.round(val * 100) / 100
        : Math.round(val * 10) / 10;
      const numStr = Number.isInteger(rounded) ? String(rounded) : String(rounded);
      if (!includeUnit) return numStr;
      if (unit === 'days') return `${numStr}d`;
      if (unit === 'hours') return `${numStr}h`;
      return `${numStr} FTE`;
    }

    function formatSignedValue(val, unit = ui.manpowerUnit, includeUnit = true) {
      if (Math.abs(val) < 0.005) return includeUnit ? `0${unit === 'fte' ? ' FTE' : unit === 'days' ? 'd' : 'h'}` : '0';
      const sign = val > 0 ? '+' : '-';
      return `${sign}${formatValue(Math.abs(val), unit, includeUnit)}`;
    }

    function fteToDisplayValue(fte, periodKey, timeUnit, unit = ui.manpowerUnit) {
      const db = getActiveDB();
      const dpw = Number(db.settings.daysPerWeek) || 5;
      const hpd = Number(db.settings.hoursPerDay) || 8;
      if (unit === 'fte') return fte;
      const numWeeks = timeUnit === 'month' ? getWeeksInMonth(periodKey).length : 1;
      const days = fte * dpw * numWeeks;
      if (unit === 'days') return days;
      return days * hpd;
    }

    function displayValueToFte(displayVal, periodKey, timeUnit, unit = ui.manpowerUnit) {
      const db = getActiveDB();
      const dpw = Number(db.settings.daysPerWeek) || 5;
      const hpd = Number(db.settings.hoursPerDay) || 8;
      if (unit === 'fte') return displayVal;
      const numWeeks = timeUnit === 'month' ? getWeeksInMonth(periodKey).length : 1;
      if (unit === 'days') return displayVal / (dpw * numWeeks);
      return displayVal / (dpw * hpd * numWeeks);
    }

    function getVisiblePeriods() {
      const periods = [];
      const count = Math.max(1, Math.min(24, getActiveHorizon()));
      for (let i = 0; i < count; i++) {
        if (ui.timeUnit === 'month') periods.push(addMonthsToMonthKey(ui.startMonth, i));
        else periods.push(addWeeksToWeekKey(ui.startWeek, i));
      }
      return periods;
    }

    function getHealthVisiblePeriods() {
      const unit = typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : (ui.healthTimeUnit === 'month' ? 'month' : 'week');
      const count = typeof getHealthHorizon === 'function'
        ? getHealthHorizon()
        : Math.max(1, Math.min(24, Math.round(Number(ui.healthHorizon) || 7)));
      let start = unit === 'month' ? ui.healthStartMonth : ui.healthStartWeek;
      if (!start) {
        start = typeof getCenteredStartPeriod === 'function'
          ? getCenteredStartPeriod(unit, count)
          : (unit === 'month'
              ? addMonthsToMonthKey(getCurrentMonthKey(), -Math.floor((count - 1) / 2))
              : addWeeksToWeekKey(getCurrentWeekKey(), -Math.floor((count - 1) / 2)));
      }
      const periods = [];
      for (let i = 0; i < count; i++) {
        if (unit === 'month') periods.push(addMonthsToMonthKey(start, i));
        else periods.push(addWeeksToWeekKey(start, i));
      }
      return periods;
    }

    function getAllocationForPeriod(deptId, projId, periodKey, timeUnit, allocMap = getActiveDB().allocations) {
      const weeks = timeUnit === 'month' ? getWeeksInMonth(periodKey) : [periodKey];
      let sum = 0;
      let hasData = false;
      const vals = [];
      weeks.forEach(wk => {
        const v = Number((allocMap && allocMap[`${deptId}::${projId}::${wk}`]) || 0);
        if (v > 0.0001) hasData = true;
        sum += v;
        vals.push(v);
      });
      const avgFte = weeks.length ? sum / weeks.length : 0;
      const isUneven = timeUnit === 'month' && vals.some(v => Math.abs(v - vals[0]) > 0.001);
      return { avgFte, hasData, isUneven, weeks };
    }

    function ppIsAdminForPastLock() {
      return typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
    }

    function ppIsPastWeekKey(weekKey, todayWeek) {
      const wk = String(weekKey || '').trim();
      if (!/^\d{4}-W\d{2}$/.test(wk)) return false;
      const nowWk = String(todayWeek || (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '') || '').trim();
      return Boolean(nowWk && /^\d{4}-W\d{2}$/.test(nowWk) && wk < nowWk);
    }

    function ppIsPastPeriod(periodKey, timeUnit = 'week', todayWeek) {
      const pk = String(periodKey || '').trim();
      if (!pk) return false;
      if (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(pk)) {
        const wks = typeof getWeeksInMonth === 'function' ? getWeeksInMonth(pk) : [];
        return wks.length > 0 && wks.every(w => ppIsPastWeekKey(w, todayWeek));
      }
      return ppIsPastWeekKey(pk, todayWeek);
    }

    function ppIsPastPeriodReadOnly(periodKey, timeUnit = 'week', todayWeek) {
      return !ppIsAdminForPastLock() && ppIsPastPeriod(periodKey, timeUnit, todayWeek);
    }

    function ppNotifyPastPeriodReadOnly(actionLabel = 'edit past weeks') {
      if (typeof showToast === 'function') {
        showToast(`Past weeks are read-only — only Administrators can ${actionLabel}.`, 'warning');
      }
    }

    let _ppSessionAllocSeq = 0;
    const _ppSessionAddedCellPairs = new Map(); // `${deptId}::${periodKey}` -> Map<projId, seq>
    const _ppSessionAddedTaskSeq = new Map();   // taskId -> seq

    function ppCellHasAnyContentForProj(deptId, projId, periodKey, timeUnit, db = getActiveDB()) {
      if (!db) return false;
      if (getAllocationForPeriod(deptId, projId, periodKey, timeUnit, db.allocations).hasData) return true;
      if (getCellProjectComments(deptId, projId, periodKey, timeUnit, db).hasAny) return true;
      if (typeof ppGetCellTasks === 'function' && ppGetCellTasks(deptId, projId, periodKey, timeUnit, db).length > 0) return true;
      return false;
    }

    function ppRecordSessionNewCellAlloc(deptId, projId, periodKey) {
      if (!deptId || !projId || !periodKey) return 0;
      const cellKey = `${deptId}::${periodKey}`;
      let cellMap = _ppSessionAddedCellPairs.get(cellKey);
      if (!cellMap) {
        cellMap = new Map();
        _ppSessionAddedCellPairs.set(cellKey, cellMap);
      }
      if (cellMap.has(projId)) return cellMap.get(projId);
      const seq = ++_ppSessionAllocSeq;
      cellMap.set(projId, seq);
      return seq;
    }

    function ppRecordSessionNewCellAllocIfEmpty(deptId, projId, periodKey, timeUnit, db = getActiveDB()) {
      if (!ppCellHasAnyContentForProj(deptId, projId, periodKey, timeUnit, db)) {
        return ppRecordSessionNewCellAlloc(deptId, projId, periodKey);
      }
      return 0;
    }

    function ppForgetSessionCellAlloc(deptId, projId, periodKey) {
      if (!deptId || !projId || !periodKey) return;
      const cellKey = `${deptId}::${periodKey}`;
      const cellMap = _ppSessionAddedCellPairs.get(cellKey);
      if (!cellMap) return;
      cellMap.delete(projId);
      if (cellMap.size === 0) _ppSessionAddedCellPairs.delete(cellKey);
    }

    function ppGetSessionCellProjSeq(deptId, projId, periodKey) {
      if (_ppSessionAddedCellPairs.size === 0) return 0;
      const cellMap = _ppSessionAddedCellPairs.get(`${deptId}::${periodKey}`);
      return (cellMap && cellMap.get(projId)) || 0;
    }

    function ppOrderCellProjsForDefaultView(deptId, periodKey, projs) {
      if (_ppSessionAddedCellPairs.size === 0 || !Array.isArray(projs) || projs.length < 2) return projs;
      const cellMap = _ppSessionAddedCellPairs.get(`${deptId}::${periodKey}`);
      if (!cellMap || cellMap.size === 0) return projs;
      const existing = [];
      const added = [];
      for (let i = 0; i < projs.length; i++) {
        const p = projs[i];
        if (p && cellMap.has(p.id)) added.push(p);
        else existing.push(p);
      }
      if (added.length === 0) return projs;
      added.sort((a, b) => (cellMap.get(a.id) || 0) - (cellMap.get(b.id) || 0));
      return existing.concat(added);
    }

    function ppOrderCellDeptsForDefaultView(projId, periodKey, depts) {
      if (_ppSessionAddedCellPairs.size === 0 || !Array.isArray(depts) || depts.length < 2) return depts;
      const existing = [];
      const added = [];
      for (let i = 0; i < depts.length; i++) {
        const d = depts[i];
        const seq = d ? ppGetSessionCellProjSeq(d.id, projId, periodKey) : 0;
        if (seq > 0) added.push({ d, seq });
        else existing.push(d);
      }
      if (added.length === 0) return depts;
      added.sort((a, b) => a.seq - b.seq);
      return existing.concat(added.map(x => x.d));
    }

    function ppRecordSessionNewTask(taskId) {
      if (!taskId) return 0;
      const key = String(taskId);
      const seq = ++_ppSessionAllocSeq;
      _ppSessionAddedTaskSeq.set(key, seq);
      return seq;
    }

    function ppGetSessionTaskSeq(taskId) {
      if (!taskId || _ppSessionAddedTaskSeq.size === 0) return 0;
      return _ppSessionAddedTaskSeq.get(String(taskId)) || 0;
    }

    function ppClearSessionAllocOrder() {
      _ppSessionAddedCellPairs.clear();
      _ppSessionAddedTaskSeq.clear();
      _ppSessionAllocSeq = 0;
    }

    globalThis.ppIsAdminForPastLock = ppIsAdminForPastLock;
    globalThis.ppIsPastWeekKey = ppIsPastWeekKey;
    globalThis.ppIsPastPeriod = ppIsPastPeriod;
    globalThis.ppIsPastPeriodReadOnly = ppIsPastPeriodReadOnly;
    globalThis.ppNotifyPastPeriodReadOnly = ppNotifyPastPeriodReadOnly;
    globalThis.ppRecordSessionNewCellAlloc = ppRecordSessionNewCellAlloc;
    globalThis.ppRecordSessionNewCellAllocIfEmpty = ppRecordSessionNewCellAllocIfEmpty;
    globalThis.ppForgetSessionCellAlloc = ppForgetSessionCellAlloc;
    globalThis.ppGetSessionCellProjSeq = ppGetSessionCellProjSeq;
    globalThis.ppOrderCellProjsForDefaultView = ppOrderCellProjsForDefaultView;
    globalThis.ppOrderCellDeptsForDefaultView = ppOrderCellDeptsForDefaultView;
    globalThis.ppRecordSessionNewTask = ppRecordSessionNewTask;
    globalThis.ppGetSessionTaskSeq = ppGetSessionTaskSeq;
    globalThis.ppClearSessionAllocOrder = ppClearSessionAllocOrder;

    function setAllocationForPeriod(deptId, projId, periodKey, timeUnit, fteVal, db = getActiveDB()) {
      let weeks = timeUnit === 'month' ? getWeeksInMonth(periodKey) : [periodKey];
      if (!ppIsAdminForPastLock()) {
        weeks = weeks.filter(wk => !ppIsPastWeekKey(wk));
        if (weeks.length === 0) return false;
      }
      const cleanFte = Math.max(0, Math.round(fteVal * 1000) / 1000);
      if (cleanFte > 0.0001) {
        const monthWasEmpty = timeUnit === 'month' && !ppCellHasAnyContentForProj(deptId, projId, periodKey, 'month', db);
        weeks.forEach(wk => {
          const wkWasEmpty = !ppCellHasAnyContentForProj(deptId, projId, wk, 'week', db);
          const key = `${deptId}::${projId}::${wk}`;
          db.allocations[key] = cleanFte;
          if (wkWasEmpty) ppRecordSessionNewCellAlloc(deptId, projId, wk);
        });
        if (monthWasEmpty) ppRecordSessionNewCellAlloc(deptId, projId, periodKey);
      } else {
        weeks.forEach(wk => {
          const key = `${deptId}::${projId}::${wk}`;
          delete db.allocations[key];
          if (!ppCellHasAnyContentForProj(deptId, projId, wk, 'week', db)) {
            ppForgetSessionCellAlloc(deptId, projId, wk);
          }
        });
        if (timeUnit === 'month' && !ppCellHasAnyContentForProj(deptId, projId, periodKey, 'month', db)) {
          ppForgetSessionCellAlloc(deptId, projId, periodKey);
        }
      }
      return true;
    }

    function getDeptCapacityForPeriod(deptId, periodKey, timeUnit, db = getActiveDB(), overrideMap = null) {
      const dept = db.departments.find(d => d.id === deptId);
      const base = dept ? Number(dept.defaultCapacity || 0) : 0;
      const capOverrides = overrideMap !== null ? overrideMap : (db.capacityOverrides || {});
      const weeks = timeUnit === 'month' ? getWeeksInMonth(periodKey) : [periodKey];
      let sum = 0;
      let hasOverride = false;
      weeks.forEach(wk => {
        const key = `${deptId}::${wk}`;
        const raw = capOverrides ? capOverrides[key] : undefined;
        const num = Number(raw);
        if (raw !== undefined && raw !== null && raw !== '' && !isNaN(num) && Math.abs(num - base) > 0.0005) {
          sum += num;
          hasOverride = true;
        } else {
          sum += base;
        }
      });
      return { avgFte: weeks.length ? sum / weeks.length : base, hasOverride };
    }

    function getDeptTotalAllocatedFte(deptId, periodKey, timeUnit, db = getActiveDB(), opts = {}) {
      const includeTentative = opts && opts.includeTentative !== undefined ? Boolean(opts.includeTentative) : Boolean(ui.includeTentative);
      let total = 0;
      db.projects.forEach(p => {
        if (isNonFteProject(p)) return;
        if (p.archived && ui.filterProj !== p.id) return;
        if (ui.filterProj !== 'all' && p.id !== ui.filterProj) return;
        if (!includeTentative && p.tentative && ui.filterProj !== p.id) return;
        total += getAllocationForPeriod(deptId, p.id, periodKey, timeUnit, db.allocations).avgFte;
      });
      return total;
    }

    function getDeptCommittedVsTentativeFte(deptId, periodKey, timeUnit, db = getActiveDB()) {
      let committed = 0;
      let tentative = 0;
      db.projects.forEach(p => {
        if (isNonFteProject(p)) return;
        if (p.archived && ui.filterProj !== p.id) return;
        if (ui.filterProj !== 'all' && p.id !== ui.filterProj) return;
        const val = getAllocationForPeriod(deptId, p.id, periodKey, timeUnit, db.allocations).avgFte;
        if (val <= 0.0001) return;
        if (p.tentative) {
          if (ui.includeTentative || ui.filterProj === p.id) tentative += val;
        } else {
          committed += val;
        }
      });
      return { committed, tentative, total: committed + tentative };
    }

    function getProjTotalAllocatedFte(projId, periodKey, timeUnit, db = getActiveDB()) {
      const proj = (db.projects || []).find(p => p.id === projId);
      if (isNonFteProject(proj)) return 0;
      let total = 0;
      db.departments.forEach(d => {
        if (ui.filterDept !== 'all' && d.id !== ui.filterDept) return;
        total += getAllocationForPeriod(d.id, projId, periodKey, timeUnit, db.allocations).avgFte;
      });
      return total;
    }

    function getMilestonesInPeriod(periodKey, timeUnit, msList = getActiveDB().milestones) {
      return msList.filter(m => {
        if (!m.date) return false;
        if (timeUnit === 'month') return m.date.slice(0, 7) === periodKey;
        return dateToISOWeekKey(parseISODate(m.date)) === periodKey;
      });
    }

    function getMilestoneDriftDays(ms) {
      if (!ms.baselineDate || !ms.date) return 0;
      const b = parseISODate(ms.baselineDate);
      const c = parseISODate(ms.date);
      return Math.round((c - b) / 86400000);
    }

    function getCommentKey(deptId, projId, periodKey) {
      return `${deptId}::${projId}::${periodKey}`;
    }

    function getCellProjectComments(deptId, projId, periodKey, timeUnit, db = getActiveDB()) {
      const commentsMap = db.comments || {};
      const pick = (pk) => (commentsMap[getCommentKey(deptId, projId, pk)] || '').trim();
      const direct = pick(periodKey);
      const weekEntries = [];
      let monthNote = '';

      if (timeUnit === 'month') {
        getWeeksInMonth(periodKey).forEach(wk => {
          const txt = pick(wk);
          if (txt) weekEntries.push({ weekKey: wk, weekShort: wk.split('-')[1], text: txt });
        });
      } else {
        const owningMonth = getWeekOwningMonth(periodKey);
        monthNote = pick(owningMonth);
      }

      return { direct, weekEntries, monthNote, hasAny: Boolean(direct || weekEntries.length > 0) };
    }

    function setCellProjectComment(deptId, projId, periodKey, text, db = getActiveDB()) {
      const unit = /^\d{4}-\d{2}$/.test(String(periodKey || '')) ? 'month' : 'week';
      if (ppIsPastPeriodReadOnly(periodKey, unit)) return false;
      if (!db.comments) db.comments = {};
      const key = getCommentKey(deptId, projId, periodKey);
      const trimmed = String(text || '').trim();
      if (!trimmed) {
        delete db.comments[key];
        if (!ppCellHasAnyContentForProj(deptId, projId, periodKey, unit, db)) {
          ppForgetSessionCellAlloc(deptId, projId, periodKey);
        }
      } else {
        const wasEmpty = !ppCellHasAnyContentForProj(deptId, projId, periodKey, unit, db);
        db.comments[key] = trimmed;
        if (wasEmpty) ppRecordSessionNewCellAlloc(deptId, projId, periodKey);
        if (deptId && typeof ppRecordDeptCheckIn === 'function') ppRecordDeptCheckIn(deptId, db);
      }
      return true;
    }

    function getCellTotalCommentCount(rowId, periodKey, axis, timeUnit, db = getActiveDB()) {
      let count = 0;
      if (axis === 'department') {
        db.projects.forEach(p => {
          if (p.archived && ui.filterProj !== p.id) return;
          if (ui.filterProj !== 'all' && p.id !== ui.filterProj) return;
          if (!ui.includeTentative && p.tentative && ui.filterProj !== p.id) return;
          if (getCellProjectComments(rowId, p.id, periodKey, timeUnit, db).hasAny) count++;
        });
      } else {
        db.departments.forEach(d => {
          if (ui.filterDept !== 'all' && d.id !== ui.filterDept) return;
          if (getCellProjectComments(d.id, rowId, periodKey, timeUnit, db).hasAny) count++;
        });
      }
      return count;
    }

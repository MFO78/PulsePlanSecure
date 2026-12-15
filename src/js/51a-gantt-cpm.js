/* Gantt Module 1/7: Pure Critical Path Method (CPM) scheduling engine, UTC working-day calendar,
 * WBS hierarchy helpers, and MS Project predecessor shorthand parser.
 * Zero DOM dependencies — runs identically in browser and headless Node tests. */
(function ppGanttCpmModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const DAY_MS = 86400000;
  const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];
  const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];

  function parseIsoDate(iso) {
    const m = String(iso || '').trim().match(ISO_RE);
    if (!m) return NaN;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, d);
    const dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return NaN;
    return ms;
  }

  function formatIsoDate(utcMs) {
    if (!Number.isFinite(utcMs)) return '';
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getTodayIsoUtc() {
    const now = new Date();
    return formatIsoDate(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  function isoWeekToMondayMs(weekKey) {
    if (typeof isoWeekKeyToMonday === 'function') {
      try {
        const d = isoWeekKeyToMonday(weekKey);
        if (d && Number.isFinite(d.getTime())) return d.getTime();
      } catch (_e) {}
    }
    const m = String(weekKey || '').trim().match(/^(\d{4})-W(\d{2})$/);
    if (!m) return NaN;
    const year = parseInt(m[1], 10);
    const week = parseInt(m[2], 10);
    const jan4 = Date.UTC(year, 0, 4);
    const jan4Day = new Date(jan4).getUTCDay() || 7;
    const week1Mon = jan4 - (jan4Day - 1) * DAY_MS;
    return week1Mon + (week - 1) * 7 * DAY_MS;
  }

  function extractCompanyCalendarEvents(db) {
    const companyHolidayDates = new Set();
    const rawCoHols = db && db.settings && db.settings.companyHolidays;
    if (Array.isArray(rawCoHols)) {
      rawCoHols.forEach(h => {
        const s = String(h || '').trim();
        if (ISO_RE.test(s)) companyHolidayDates.add(s);
      });
    }

    const shutdownDates = new Set();
    const partialHolidayDates = new Map();
    const shutdownWeeks = [];
    const partialHolidayWeeks = [];

    if (db && typeof getStructuredCapacityOverrides === 'function') {
      try {
        const entries = getStructuredCapacityOverrides(db, 'all') || [];
        entries.forEach(entry => {
          if (!entry || entry.kind !== 'company' || !Array.isArray(entry.weekKeys)) return;
          if (entry.eventType === 'shutdown') {
            entry.weekKeys.forEach(wk => {
              const monMs = isoWeekToMondayMs(wk);
              if (!Number.isFinite(monMs)) return;
              for (let d = 0; d < 7; d++) {
                shutdownDates.add(formatIsoDate(monMs + d * DAY_MS));
              }
              shutdownWeeks.push({
                weekKey: wk,
                label: entry.label || 'Company Shutdown',
                startIso: formatIsoDate(monMs),
                endIso: formatIsoDate(monMs + 6 * DAY_MS),
              });
            });
          } else if (entry.eventType === 'holiday' || entry.eventType === 'mixed-holiday') {
            entry.weekKeys.forEach(wk => {
              const monMs = isoWeekToMondayMs(wk);
              if (!Number.isFinite(monMs)) return;
              for (let d = 0; d < 7; d++) {
                partialHolidayDates.set(formatIsoDate(monMs + d * DAY_MS), {
                  weekKey: wk,
                  pctLabel: entry.pctLabel || '',
                  label: entry.label || 'Company Holiday',
                });
              }
              partialHolidayWeeks.push({
                weekKey: wk,
                pctLabel: entry.pctLabel || '',
                label: entry.label || 'Company Holiday',
                startIso: formatIsoDate(monMs),
                endIso: formatIsoDate(monMs + 6 * DAY_MS),
              });
            });
          }
        });
      } catch (_e) {}
    }

    return {
      companyHolidayDates,
      shutdownDates,
      partialHolidayDates,
      shutdownWeeks,
      partialHolidayWeeks,
    };
  }

  function buildCalendar(calInput, db, opts = {}) {
    let workDays = Array.isArray(calInput && calInput.workDays)
      ? calInput.workDays.map(n => Number(n)).filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
      : [];
    if (workDays.length === 0) {
      const dpw = Number(db && db.settings && db.settings.daysPerWeek);
      if (dpw >= 7) workDays = [0, 1, 2, 3, 4, 5, 6];
      else if (dpw >= 6) workDays = [1, 2, 3, 4, 5, 6];
      else workDays = [...DEFAULT_WORKDAYS];
    }
    workDays = [...new Set(workDays)].sort((a, b) => a - b);
    const includeCompanyShutdowns = (calInput ? calInput.includeCompanyShutdowns !== false : true)
      && (opts.includeCompanyShutdowns !== false);

    const projectHolidays = new Set();
    const rawHols = calInput && calInput.holidays;
    if (rawHols instanceof Set) {
      rawHols.forEach(h => { if (ISO_RE.test(String(h || '').trim())) projectHolidays.add(String(h).trim()); });
    } else if (Array.isArray(rawHols)) {
      rawHols.forEach(h => { if (ISO_RE.test(String(h || '').trim())) projectHolidays.add(String(h).trim()); });
    }

    const events = extractCompanyCalendarEvents(db);
    const holidays = new Set(projectHolidays);
    if (includeCompanyShutdowns) {
      events.companyHolidayDates.forEach(d => holidays.add(d));
      events.shutdownDates.forEach(d => holidays.add(d));
    }

    return {
      workDays,
      workDaySet: new Set(workDays),
      holidays,
      includeCompanyShutdowns,
      projectHolidays,
      companyHolidayDates: events.companyHolidayDates,
      shutdownDates: events.shutdownDates,
      partialHolidayDates: events.partialHolidayDates,
      shutdownWeeks: events.shutdownWeeks,
      partialHolidayWeeks: events.partialHolidayWeeks,
    };
  }

  function isWorkingDay(utcMs, cal) {
    if (!Number.isFinite(utcMs)) return false;
    const c = cal && cal.workDaySet ? cal : buildCalendar(cal);
    const dow = new Date(utcMs).getUTCDay();
    if (!c.workDaySet.has(dow)) return false;
    if (c.holidays && c.holidays.size > 0 && c.holidays.has(formatIsoDate(utcMs))) return false;
    return true;
  }

  function snapToNextWorkDay(utcMs, cal) {
    let cur = utcMs;
    for (let i = 0; i < 3650; i++) {
      if (isWorkingDay(cur, cal)) return cur;
      cur += DAY_MS;
    }
    return utcMs;
  }

  function snapToPrevWorkDay(utcMs, cal) {
    let cur = utcMs;
    for (let i = 0; i < 3650; i++) {
      if (isWorkingDay(cur, cal)) return cur;
      cur -= DAY_MS;
    }
    return utcMs;
  }

  function addWorkOffset(utcMs, deltaWorkDays, cal) {
    const delta = Math.trunc(Number(deltaWorkDays) || 0);
    let cur = snapToNextWorkDay(utcMs, cal);
    if (delta === 0) return cur;
    if (delta > 0) {
      let left = delta;
      for (let i = 0; i < 15000 && left > 0; i++) {
        cur += DAY_MS;
        if (isWorkingDay(cur, cal)) left--;
      }
      return cur;
    }
    let left = -delta;
    for (let i = 0; i < 15000 && left > 0; i++) {
      cur -= DAY_MS;
      if (isWorkingDay(cur, cal)) left--;
    }
    return cur;
  }

  function addWorkingDays(startIso, deltaWorkingDays, calInput, db) {
    const ms = parseIsoDate(startIso);
    if (!Number.isFinite(ms)) return '';
    const cal = calInput && calInput.workDaySet ? calInput : buildCalendar(calInput, db);
    return formatIsoDate(addWorkOffset(ms, deltaWorkingDays, cal));
  }

  function workingDaysDelta(fromMs, toMs, cal) {
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
    if (fromMs === toMs) return 0;
    let count = 0;
    if (toMs > fromMs) {
      for (let cur = fromMs + DAY_MS, g = 0; cur <= toMs && g < 15000; cur += DAY_MS, g++) {
        if (isWorkingDay(cur, cal)) count++;
      }
      return count;
    }
    for (let cur = toMs + DAY_MS, g = 0; cur <= fromMs && g < 15000; cur += DAY_MS, g++) {
      if (isWorkingDay(cur, cal)) count++;
    }
    return -count;
  }

  function workingDaysBetween(startIso, finishIso, calInput, db) {
    const s = parseIsoDate(startIso);
    const f = parseIsoDate(finishIso);
    if (!Number.isFinite(s) || !Number.isFinite(f) || f < s) return 0;
    const cal = calInput && calInput.workDaySet ? calInput : buildCalendar(calInput, db);
    let count = 0;
    for (let cur = s, g = 0; cur <= f && g < 15000; cur += DAY_MS, g++) {
      if (isWorkingDay(cur, cal)) count++;
    }
    return count;
  }

  /* ---------- WBS & Hierarchy Helpers ---------- */
  function buildTreeStructure(tasks) {
    const list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    const byId = new Map();
    list.forEach(t => byId.set(String(t.id), t));
    const childrenMap = new Map();
    const roots = [];
    list.forEach(t => {
      const id = String(t.id);
      const pid = t.parentId && byId.has(String(t.parentId)) && String(t.parentId) !== id ? String(t.parentId) : null;
      if (!pid) roots.push(t);
      else {
        if (!childrenMap.has(pid)) childrenMap.set(pid, []);
        childrenMap.get(pid).push(t);
      }
    });
    return { list, byId, childrenMap, roots };
  }

  function computeWbsCodes(tasks) {
    const { childrenMap, roots } = buildTreeStructure(tasks);
    const ordered = [];
    const metaById = new Map();
    const visited = new Set();
    const hasZeroRoot = roots.length > 0 && String(roots[0].wbs ?? '').trim() === '0';
    const singleZeroProjectRoot = roots.length === 1 && hasZeroRoot;

    function walk(node, computedWbs, depth, isZeroProjectRoot) {
      const id = String(node.id);
      if (visited.has(id)) return;
      visited.add(id);
      const kids = childrenMap.get(id) || [];
      const rowNum = ordered.length + 1;
      const explicitWbs = (node.wbs !== undefined && node.wbs !== null) ? String(node.wbs).trim() : '';
      const wbs = (depth === 0 && explicitWbs !== '') ? explicitWbs : computedWbs;
      const entry = {
        task: node,
        id,
        rowNum,
        wbs,
        depth,
        isSummary: kids.length > 0,
        childrenIds: kids.map(k => String(k.id)),
      };
      ordered.push(entry);
      metaById.set(id, entry);
      kids.forEach((child, idx) => {
        const childWbs = (depth === 0 && isZeroProjectRoot) ? String(idx + 1) : `${wbs}.${idx + 1}`;
        walk(child, childWbs, depth + 1, false);
      });
    }

    roots.forEach((r, idx) => walk(r, String(hasZeroRoot ? idx : idx + 1), 0, singleZeroProjectRoot));
    return { ordered, metaById, childrenMap };
  }

  function getSubtreeIds(tasks, rootId) {
    const { childrenMap } = buildTreeStructure(tasks);
    const out = [];
    const seen = new Set();
    function collect(id) {
      const sid = String(id);
      if (seen.has(sid)) return;
      seen.add(sid);
      out.push(sid);
      (childrenMap.get(sid) || []).forEach(c => collect(c.id));
    }
    collect(rootId);
    return out;
  }

  function canIndent(tasks, taskId) {
    const { ordered, metaById } = computeWbsCodes(tasks);
    const cur = metaById.get(String(taskId));
    if (!cur) return false;
    const pid = cur.task.parentId ? String(cur.task.parentId) : null;
    const siblings = ordered.filter(e => (e.task.parentId ? String(e.task.parentId) : null) === pid);
    const idx = siblings.findIndex(e => e.id === cur.id);
    return idx > 0;
  }

  function canOutdent(tasks, taskId) {
    const { byId } = buildTreeStructure(tasks);
    const t = byId.get(String(taskId));
    return Boolean(t && t.parentId && byId.has(String(t.parentId)));
  }

  function indentTask(tasks, taskId) {
    const { ordered, metaById } = computeWbsCodes(tasks);
    const cur = metaById.get(String(taskId));
    if (!cur) return tasks;
    const pid = cur.task.parentId ? String(cur.task.parentId) : null;
    const siblings = ordered.filter(e => (e.task.parentId ? String(e.task.parentId) : null) === pid);
    const idx = siblings.findIndex(e => e.id === cur.id);
    if (idx <= 0) return tasks;
    const newParentId = siblings[idx - 1].id;
    const next = ordered.map(e => ({ ...e.task }));
    const target = next.find(t => String(t.id) === cur.id);
    if (target) target.parentId = newParentId;
    return computeWbsCodes(next).ordered.map(e => e.task);
  }

  function outdentTask(tasks, taskId) {
    const { ordered, byId } = computeWbsCodes(tasks);
    const cur = byId.get(String(taskId));
    if (!cur || !cur.parentId) return tasks;
    const parent = byId.get(String(cur.parentId));
    if (!parent) return tasks;
    const grandParentId = parent.parentId ? String(parent.parentId) : null;
    const parentSubtree = new Set(getSubtreeIds(tasks, parent.id));
    const movingSubtree = new Set(getSubtreeIds(tasks, cur.id));
    const reordered = [];
    const movingRows = [];
    ordered.forEach(e => {
      if (movingSubtree.has(e.id)) {
        const copy = { ...e.task };
        if (e.id === String(cur.id)) {
          copy.parentId = grandParentId;
          if (!grandParentId && 'wbs' in copy) copy.wbs = '';
        }
        movingRows.push(copy);
      } else {
        reordered.push({ ...e.task });
      }
    });
    // Insert right after parent's remaining subtree
    let insertAt = -1;
    reordered.forEach((t, i) => {
      if (parentSubtree.has(String(t.id))) insertAt = i;
    });
    if (insertAt >= 0) reordered.splice(insertAt + 1, 0, ...movingRows);
    else reordered.push(...movingRows);
    return computeWbsCodes(reordered).ordered.map(e => e.task);
  }

  /* ---------- Predecessor Shorthand Parser & Formatter ---------- */
  function parsePredecessorString(str, rowNumToIdMap) {
    const raw = String(str || '').trim();
    if (!raw) return [];
    const map = rowNumToIdMap instanceof Map ? rowNumToIdMap : new Map(Object.entries(rowNumToIdMap || {}));
    const out = [];
    const seen = new Set();
    const parts = raw.split(/[,;]+/);
    parts.forEach(part => {
      const m = String(part || '').trim().match(/^(\d+)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+(?:\.\d+)?)\s*(d|day|days|w|wk|wks|week|weeks)?)?$/i);
      if (!m) return;
      const rowNum = Number(m[1]);
      const targetId = map.get(rowNum) || map.get(String(rowNum));
      if (!targetId) return;
      const type = m[2] ? m[2].toUpperCase() : 'FS';
      if (!LINK_TYPES.includes(type)) return;
      let lagDays = 0;
      if (m[4] !== undefined) {
        const unit = String(m[5] || '').toLowerCase();
        const mult = unit.startsWith('w') ? 5 : 1;
        lagDays = Math.round(Number(m[4]) * mult) * (m[3] === '-' ? -1 : 1);
      }
      const key = `${targetId}::${type}::${lagDays}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ taskId: String(targetId), type, lagDays });
    });
    return out;
  }

  function formatPredecessorString(preds, idToRowNumMap) {
    if (!Array.isArray(preds) || preds.length === 0) return '';
    const map = idToRowNumMap instanceof Map ? idToRowNumMap : new Map(Object.entries(idToRowNumMap || {}));
    const tokens = [];
    preds.forEach(p => {
      if (!p || !p.taskId) return;
      const rowNum = map.get(String(p.taskId));
      if (!rowNum) return;
      const type = LINK_TYPES.includes(String(p.type || '').toUpperCase()) ? String(p.type).toUpperCase() : 'FS';
      const lag = Math.trunc(Number(p.lagDays) || 0);
      const typePart = (type === 'FS' && lag === 0) ? '' : type;
      const lagPart = lag === 0 ? '' : (lag > 0 ? `+${lag}d` : `${lag}d`);
      tokens.push(`${rowNum}${typePart}${lagPart}`);
    });
    return tokens.join(', ');
  }

  /* ---------- Cycle Detection ---------- */
  function wouldCreateCycle(tasks, targetId, predTaskId) {
    const tId = String(targetId || '');
    const pId = String(predTaskId || '');
    if (!tId || !pId || tId === pId) return true;
    const { ordered, metaById } = computeWbsCodes(tasks);
    if (!metaById.has(tId) || !metaById.has(pId)) return false;

    const leavesCache = new Map();
    function getLeaves(id) {
      if (leavesCache.has(id)) return leavesCache.get(id);
      const meta = metaById.get(id);
      if (!meta || !meta.isSummary) {
        leavesCache.set(id, [id]);
        return [id];
      }
      const res = [];
      meta.childrenIds.forEach(cid => res.push(...getLeaves(cid)));
      leavesCache.set(id, res);
      return res;
    }

    const targetLeaves = new Set(getLeaves(tId));
    const predLeaves = new Set(getLeaves(pId));
    for (const tl of targetLeaves) {
      if (predLeaves.has(tl)) return true;
    }

    // Build effective leaf dependency graph: predLeaf -> succLeaf
    const adj = new Map();
    ordered.forEach(e => {
      if (!e.isSummary) adj.set(e.id, new Set());
    });
    ordered.forEach(e => {
      const succLeaves = getLeaves(e.id);
      const preds = Array.isArray(e.task.predecessors) ? e.task.predecessors : [];
      preds.forEach(pr => {
        if (!pr || !pr.taskId || !metaById.has(String(pr.taskId))) return;
        const pLeaves = getLeaves(String(pr.taskId));
        pLeaves.forEach(pl => {
          const set = adj.get(pl);
          if (set) succLeaves.forEach(sl => set.add(sl));
        });
      });
    });

    // Adding edge predTaskId -> targetId means every predLeaf -> targetLeaf.
    // Cycle exists if any targetLeaf can already reach any predLeaf.
    const stack = [...targetLeaves];
    const seen = new Set();
    while (stack.length > 0) {
      const cur = stack.pop();
      if (predLeaves.has(cur)) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const nexts = adj.get(cur);
      if (nexts) nexts.forEach(n => { if (!seen.has(n)) stack.push(n); });
    }
    return false;
  }

  /* ---------- Core CPM Scheduler ---------- */
  function scheduleGantt(doc, opts = {}) {
    const cal = buildCalendar(doc && doc.calendar, opts.db);
    const rawStartMs = parseIsoDate(doc && doc.projectStart);
    const baseStartMs = snapToNextWorkDay(Number.isFinite(rawStartMs) ? rawStartMs : parseIsoDate(getTodayIsoUtc()), cal);

    const rawTasks = Array.isArray(doc && doc.tasks) ? doc.tasks : [];
    const { ordered, metaById } = computeWbsCodes(rawTasks);

    if (ordered.length === 0) {
      const pStart = formatIsoDate(baseStartMs);
      return {
        tasks: [],
        byId: new Map(),
        calendar: cal,
        projectStart: pStart,
        projectFinish: pStart,
        totalWorkingDays: 0,
        criticalCount: 0,
        completedCount: 0,
        milestoneCount: 0,
        overallPercent: 0,
        cycleWarnings: [],
        cycleDetails: [],
      };
    }

    const leavesCache = new Map();
    function getLeaves(id) {
      if (leavesCache.has(id)) return leavesCache.get(id);
      const m = metaById.get(id);
      if (!m || !m.isSummary) {
        leavesCache.set(id, [id]);
        return [id];
      }
      const out = [];
      m.childrenIds.forEach(cid => out.push(...getLeaves(cid)));
      leavesCache.set(id, out);
      return out;
    }

    const leafEntries = ordered.filter(e => !e.isSummary);
    const leafSet = new Set(leafEntries.map(e => e.id));
    const leafDur = new Map();
    const leafIsMs = new Map();
    leafEntries.forEach(e => {
      const isMs = Boolean(e.task.isMilestone);
      const durRaw = Number(e.task.durationDays);
      const dur = isMs
        ? (Number.isFinite(durRaw) && durRaw >= 0 ? Math.round(durRaw) : 0)
        : (Number.isFinite(durRaw) && durRaw >= 1 ? Math.round(durRaw) : 1);
      leafIsMs.set(e.id, isMs);
      leafDur.set(e.id, dur);
    });

    // Expand direct + summary-inherited predecessors onto leaf-to-leaf edges
    // Each edge stored on succId: { predId, type, lagDays }
    const leafPreds = new Map();
    const leafSuccs = new Map();
    leafEntries.forEach(e => {
      leafPreds.set(e.id, []);
      leafSuccs.set(e.id, []);
    });

    const rawEdgeSeen = new Set();
    ordered.forEach(e => {
      const preds = Array.isArray(e.task.predecessors) ? e.task.predecessors : [];
      const succLeaves = getLeaves(e.id);
      preds.forEach(pr => {
        if (!pr || !pr.taskId || !metaById.has(String(pr.taskId))) return;
        const pId = String(pr.taskId);
        const type = LINK_TYPES.includes(String(pr.type || '').toUpperCase()) ? String(pr.type).toUpperCase() : 'FS';
        const lagDays = Math.trunc(Number(pr.lagDays) || 0);
        const pLeaves = getLeaves(pId);
        const predIsSummary = Boolean(metaById.get(pId)?.isSummary);
        if (predIsSummary && (type === 'SS' || type === 'SF')) {
          succLeaves.forEach(sl => {
            const predLeaves = pLeaves.filter(pl => pl !== sl);
            if (predLeaves.length === 0) return;
            const key = `sum:${pId}->${sl}::${type}::${lagDays}`;
            if (rawEdgeSeen.has(key)) return;
            rawEdgeSeen.add(key);
            leafPreds.get(sl).push({ predSummaryId: pId, predLeaves, type, lagDays });
          });
          return;
        }
        pLeaves.forEach(pl => {
          succLeaves.forEach(sl => {
            if (pl === sl) return;
            const key = `${pl}->${sl}::${type}::${lagDays}`;
            if (rawEdgeSeen.has(key)) return;
            rawEdgeSeen.add(key);
            leafPreds.get(sl).push({ predId: pl, type, lagDays });
          });
        });
      });
    });

    // Topological sort (Kahn + cycle breaker)
    const inDeg = new Map();
    const outAdj = new Map();
    leafEntries.forEach(e => { inDeg.set(e.id, 0); outAdj.set(e.id, []); });
    leafEntries.forEach(e => {
      const uniquePreds = new Set();
      const addDep = (predLeafId) => {
        if (!predLeafId || uniquePreds.has(predLeafId)) return;
        uniquePreds.add(predLeafId);
        outAdj.get(predLeafId).push(e.id);
        inDeg.set(e.id, inDeg.get(e.id) + 1);
      };
      leafPreds.get(e.id).forEach(edge => {
        if (edge.predSummaryId) {
          edge.predLeaves.forEach(addDep);
        } else {
          addDep(edge.predId);
        }
      });
    });

    const queue = [];
    leafEntries.forEach(e => { if (inDeg.get(e.id) === 0) queue.push(e.id); });
    const topoOrder = [];
    const placed = new Set();
    const cycleWarnings = [];
    const cycleDetails = [];
    const cycleTaskIds = new Set();

    while (topoOrder.length < leafEntries.length) {
      if (queue.length === 0) {
        // Break cycle gracefully at first unplaced leaf in display order
        const nextLeaf = leafEntries.find(e => !placed.has(e.id));
        if (!nextLeaf) break;
        cycleWarnings.push(nextLeaf.id);
        cycleTaskIds.add(nextLeaf.id);
        // Drop back-edges from unplaced predecessors into nextLeaf and record diagnostics
        const kept = [];
        const droppedPreds = [];
        const recordDropped = (pLeafId, type, lagDays, summaryId) => {
          const pm = metaById.get(summaryId || pLeafId) || metaById.get(pLeafId);
          droppedPreds.push({
            predId: String(summaryId || pLeafId),
            predRowNum: pm ? pm.rowNum : 0,
            predWbs: pm ? pm.wbs : '',
            predName: pm ? pm.task.name : String(pLeafId),
            type: type || 'FS',
            lagDays: Number(lagDays) || 0,
            isSummaryStart: Boolean(summaryId),
          });
        };
        leafPreds.get(nextLeaf.id).forEach(edge => {
          if (edge.predSummaryId) {
            const validLeaves = edge.predLeaves.filter(pl => placed.has(pl));
            const droppedLeaves = edge.predLeaves.filter(pl => !placed.has(pl));
            if (droppedLeaves.length > 0) recordDropped(droppedLeaves[0], edge.type, edge.lagDays, edge.predSummaryId);
            if (validLeaves.length > 0) kept.push({ ...edge, predLeaves: validLeaves });
          } else if (placed.has(edge.predId)) {
            kept.push(edge);
          } else {
            recordDropped(edge.predId, edge.type, edge.lagDays, null);
          }
        });
        cycleDetails.push({
          taskId: nextLeaf.id,
          rowNum: nextLeaf.rowNum,
          wbs: nextLeaf.wbs,
          name: nextLeaf.task.name,
          droppedPreds,
        });
        leafPreds.set(nextLeaf.id, kept);
        inDeg.set(nextLeaf.id, 0);
        queue.push(nextLeaf.id);
      }
      const cur = queue.shift();
      if (placed.has(cur)) continue;
      placed.add(cur);
      topoOrder.push(cur);
      outAdj.get(cur).forEach(succId => {
        const nd = inDeg.get(succId) - 1;
        inDeg.set(succId, nd);
        if (nd === 0 && !placed.has(succId)) queue.push(succId);
      });
    }

    function resolveEdgePredTimes(edge, esMap, efMap) {
      let pEs = NaN;
      let pEf = NaN;
      if (edge.predSummaryId) {
        edge.predLeaves.forEach(pl => {
          const v = esMap.get(pl);
          if (Number.isFinite(v) && (!Number.isFinite(pEs) || v < pEs)) pEs = v;
        });
      } else {
        pEs = esMap.get(edge.predId);
        pEf = efMap.get(edge.predId);
      }
      return { pEs, pEf };
    }

    function computeEdgeReqEs(edge, esMap, efMap, succDur, baseMs) {
      const { pEs, pEf } = resolveEdgePredTimes(edge, esMap, efMap);
      if (!Number.isFinite(pEs) || (!edge.predSummaryId && !Number.isFinite(pEf))) return NaN;
      const predZeroDur = !edge.predSummaryId && (leafDur.get(edge.predId) === 0);
      const succZeroDur = succDur === 0;
      if (edge.type === 'FS') {
        const gap = (predZeroDur || succZeroDur) ? 0 : 1;
        return addWorkOffset(pEf, gap + edge.lagDays, cal);
      }
      if (edge.type === 'SS') return addWorkOffset(pEs, edge.lagDays, cal);
      if (edge.type === 'FF') {
        const reqEf = addWorkOffset(pEf, edge.lagDays, cal);
        return succZeroDur ? reqEf : addWorkOffset(reqEf, -(succDur - 1), cal);
      }
      if (edge.type === 'SF') {
        const reqEf = addWorkOffset(pEs, edge.lagDays, cal);
        return succZeroDur ? reqEf : addWorkOffset(reqEf, -(succDur - 1), cal);
      }
      return baseMs;
    }

    function computeSuccConstraint(edge, idEs, idEf, sLs, sLf, sEs, sEf, succDur, predDur, curProjEndMs) {
      let reqLf = curProjEndMs;
      let slackToSucc = Infinity;
      const predZeroDur = predDur === 0;
      const succZeroDur = succDur === 0;
      if (edge.type === 'FS') {
        const gap = (predZeroDur || succZeroDur) ? 0 : 1;
        reqLf = addWorkOffset(sLs, -(gap + edge.lagDays), cal);
        slackToSucc = workingDaysDelta(addWorkOffset(idEf, gap + edge.lagDays, cal), sEs, cal);
      } else if (edge.type === 'SS') {
        const reqLs = addWorkOffset(sLs, -edge.lagDays, cal);
        reqLf = predZeroDur ? reqLs : addWorkOffset(reqLs, predDur - 1, cal);
        slackToSucc = workingDaysDelta(addWorkOffset(idEs, edge.lagDays, cal), sEs, cal);
      } else if (edge.type === 'FF') {
        reqLf = addWorkOffset(sLf, -edge.lagDays, cal);
        slackToSucc = workingDaysDelta(addWorkOffset(idEf, edge.lagDays, cal), sEf, cal);
      } else if (edge.type === 'SF') {
        const reqLs = addWorkOffset(sLf, -edge.lagDays, cal);
        reqLf = predZeroDur ? reqLs : addWorkOffset(reqLs, predDur - 1, cal);
        slackToSucc = workingDaysDelta(addWorkOffset(idEs, edge.lagDays, cal), sEf, cal);
      }
      return { reqLf, slackToSucc };
    }

    // Forward Pass
    const ES = new Map();
    const EF = new Map();

    topoOrder.forEach(id => {
      const meta = metaById.get(id);
      const t = meta.task;
      const dur = leafDur.get(id);
      const cType = (t.constraintType === 'MSO' || t.constraintType === 'SNET') ? t.constraintType : 'ASAP';
      const cDateMs = parseIsoDate(t.constraintDate);

      let es = baseStartMs;
      const preds = leafPreds.get(id);
      if (cType === 'MSO' && Number.isFinite(cDateMs)) {
        es = snapToNextWorkDay(cDateMs, cal);
      } else {
        preds.forEach(edge => {
          const reqEs = computeEdgeReqEs(edge, ES, EF, dur, baseStartMs);
          if (Number.isFinite(reqEs) && reqEs > es) es = reqEs;
        });
        if (cType === 'SNET' && Number.isFinite(cDateMs)) {
          const snappedC = snapToNextWorkDay(cDateMs, cal);
          if (snappedC > es) es = snappedC;
        }
      }

      const ef = dur === 0 ? es : addWorkOffset(es, dur - 1, cal);
      ES.set(id, es);
      EF.set(id, ef);
    });

    // Build clean successor adjacency after Forward Pass so summary SS/SF drives earliest-starting child(ren)
    topoOrder.forEach(id => {
      leafPreds.get(id).forEach(edge => {
        if (edge.predSummaryId) {
          let minEs = Infinity;
          edge.predLeaves.forEach(pl => {
            const v = ES.get(pl);
            if (Number.isFinite(v) && v < minEs) minEs = v;
          });
          edge.predLeaves.forEach(pl => {
            if (ES.get(pl) === minEs) {
              leafSuccs.get(pl).push({ succId: id, type: edge.type, lagDays: edge.lagDays });
            }
          });
        } else {
          leafSuccs.get(edge.predId).push({ succId: id, type: edge.type, lagDays: edge.lagDays });
        }
      });
    });

    let projectStartMs = Infinity;
    let projectFinishMs = -Infinity;
    topoOrder.forEach(id => {
      if (ES.get(id) < projectStartMs) projectStartMs = ES.get(id);
      if (EF.get(id) > projectFinishMs) projectFinishMs = EF.get(id);
    });
    if (!Number.isFinite(projectStartMs)) projectStartMs = baseStartMs;
    if (!Number.isFinite(projectFinishMs)) projectFinishMs = baseStartMs;

    // Backward Pass
    const LS = new Map();
    const LF = new Map();
    const totalFloat = new Map();
    const freeFloat = new Map();

    for (let i = topoOrder.length - 1; i >= 0; i--) {
      const id = topoOrder[i];
      const isMs = leafIsMs.get(id);
      const dur = leafDur.get(id);
      const succs = leafSuccs.get(id);

      let lf = projectFinishMs;
      let minFree = Infinity;

      succs.forEach(edge => {
        const sLs = LS.get(edge.succId);
        const sLf = LF.get(edge.succId);
        const sEs = ES.get(edge.succId);
        const sEf = EF.get(edge.succId);
        const succDur = leafDur.get(edge.succId);
        if (!Number.isFinite(sLs) || !Number.isFinite(sLf)) return;

        const { reqLf, slackToSucc } = computeSuccConstraint(
          edge, ES.get(id), EF.get(id), sLs, sLf, sEs, sEf, succDur, dur, projectFinishMs
        );
        if (reqLf < lf) lf = reqLf;
        if (slackToSucc < minFree) minFree = slackToSucc;
      });

      const ls = dur === 0 ? lf : addWorkOffset(lf, -(dur - 1), cal);
      LS.set(id, ls);
      LF.set(id, lf);
      const tf = workingDaysDelta(ES.get(id), ls, cal);
      totalFloat.set(id, tf);
      freeFloat.set(id, succs.length === 0 ? tf : Math.max(0, minFree));
    }

    // Remaining-Work Critical Path pass (Option 2: keeps scheduled dates fixed while driving critical path through incomplete chain)
    const completedLeafIds = new Set();
    topoOrder.forEach(id => {
      const t = metaById.get(id).task;
      const pct = Math.max(0, Math.min(100, Math.round(Number(t.percentComplete) || 0)));
      if (pct >= 100) completedLeafIds.add(id);
    });
    const remTotalFloat = new Map();
    if (completedLeafIds.size > 0 && completedLeafIds.size < topoOrder.length) {
      const rES = new Map();
      const rEF = new Map();
      const remActivePreds = new Map();
      const remSuccs = new Map();
      topoOrder.forEach(id => { if (!completedLeafIds.has(id)) remSuccs.set(id, []); });

      topoOrder.forEach(id => {
        if (completedLeafIds.has(id)) return;
        const meta = metaById.get(id);
        const t = meta.task;
        const isMs = leafIsMs.get(id);
        const dur = leafDur.get(id);
        const cType = (t.constraintType === 'MSO' || t.constraintType === 'SNET') ? t.constraintType : 'ASAP';
        const cDateMs = parseIsoDate(t.constraintDate);

        const activeEdges = [];
        leafPreds.get(id).forEach(edge => {
          if (edge.predSummaryId) {
            const remLeaves = edge.predLeaves.filter(pl => !completedLeafIds.has(pl));
            if (remLeaves.length > 0) activeEdges.push({ ...edge, predLeaves: remLeaves });
          } else if (!completedLeafIds.has(edge.predId)) {
            activeEdges.push(edge);
          }
        });
        remActivePreds.set(id, activeEdges);

        let rEs;
        if ((cType === 'MSO' && Number.isFinite(cDateMs)) || activeEdges.length === 0) {
          rEs = ES.get(id);
        } else {
          rEs = baseStartMs;
          activeEdges.forEach(edge => {
            const reqEs = computeEdgeReqEs(edge, rES, rEF, dur, baseStartMs);
            if (Number.isFinite(reqEs) && reqEs > rEs) rEs = reqEs;
          });
          if (cType === 'SNET' && Number.isFinite(cDateMs)) {
            const snappedC = snapToNextWorkDay(cDateMs, cal);
            if (snappedC > rEs) rEs = snappedC;
          }
        }
        const rEf = dur === 0 ? rEs : addWorkOffset(rEs, dur - 1, cal);
        rES.set(id, rEs);
        rEF.set(id, rEf);
      });

      topoOrder.forEach(id => {
        if (completedLeafIds.has(id)) return;
        (remActivePreds.get(id) || []).forEach(edge => {
          if (edge.predSummaryId) {
            let minEs = Infinity;
            edge.predLeaves.forEach(pl => {
              const v = rES.get(pl);
              if (Number.isFinite(v) && v < minEs) minEs = v;
            });
            edge.predLeaves.forEach(pl => {
              if (rES.get(pl) === minEs && remSuccs.has(pl)) {
                remSuccs.get(pl).push({ succId: id, type: edge.type, lagDays: edge.lagDays });
              }
            });
          } else if (remSuccs.has(edge.predId)) {
            remSuccs.get(edge.predId).push({ succId: id, type: edge.type, lagDays: edge.lagDays });
          }
        });
      });

      let remProjectFinishMs = -Infinity;
      topoOrder.forEach(id => {
        if (!completedLeafIds.has(id) && rEF.get(id) > remProjectFinishMs) remProjectFinishMs = rEF.get(id);
      });
      if (!Number.isFinite(remProjectFinishMs)) remProjectFinishMs = projectFinishMs;

      const rLS = new Map();
      const rLF = new Map();
      for (let i = topoOrder.length - 1; i >= 0; i--) {
        const id = topoOrder[i];
        if (completedLeafIds.has(id)) continue;
        const isMs = leafIsMs.get(id);
        const dur = leafDur.get(id);
        let rLf = remProjectFinishMs;
        (remSuccs.get(id) || []).forEach(edge => {
          const sLs = rLS.get(edge.succId);
          const sLf = rLF.get(edge.succId);
          if (!Number.isFinite(sLs) || !Number.isFinite(sLf)) return;
          const { reqLf } = computeSuccConstraint(
            edge, rES.get(id), rEF.get(id), sLs, sLf, rES.get(edge.succId), rEF.get(edge.succId),
            leafDur.get(edge.succId), dur, remProjectFinishMs
          );
          if (reqLf < rLf) rLf = reqLf;
        });
        const rLs = dur === 0 ? rLf : addWorkOffset(rLf, -(dur - 1), cal);
        rLS.set(id, rLs);
        rLF.set(id, rLf);
        remTotalFloat.set(id, workingDaysDelta(rES.get(id), rLs, cal));
      }
    }

    // Longest Driving Path trace (tracks tightest incomplete predecessor links backward, even behind positive-float pinned gates)
    const drivingPredsById = new Map();
    topoOrder.forEach(id => {
      if (completedLeafIds.has(id)) {
        drivingPredsById.set(id, []);
        return;
      }
      const meta = metaById.get(id);
      const t = meta.task;
      const cType = (t.constraintType === 'MSO' || t.constraintType === 'SNET') ? t.constraintType : 'ASAP';
      const cDateMs = parseIsoDate(t.constraintDate);
      if (cType === 'MSO' && Number.isFinite(cDateMs)) {
        drivingPredsById.set(id, []);
        return;
      }
      const dur = leafDur.get(id);
      let maxReqEs = -Infinity;
      const candidates = [];
      (leafPreds.get(id) || []).forEach(edge => {
        const reqEs = computeEdgeReqEs(edge, ES, EF, dur, baseStartMs);
        if (!Number.isFinite(reqEs)) return;
        let predLeafIds = [];
        let edgeFromId = '';
        if (edge.predSummaryId) {
          edgeFromId = edge.predSummaryId;
          let minEs = Infinity;
          edge.predLeaves.forEach(pl => {
            const v = ES.get(pl);
            if (Number.isFinite(v) && v < minEs) minEs = v;
          });
          predLeafIds = edge.predLeaves.filter(pl => !completedLeafIds.has(pl) && ES.get(pl) === minEs);
        } else if (!completedLeafIds.has(edge.predId)) {
          edgeFromId = edge.predId;
          predLeafIds = [edge.predId];
        }
        if (predLeafIds.length === 0) return;
        if (reqEs > maxReqEs) maxReqEs = reqEs;
        predLeafIds.forEach(pid => {
          candidates.push({ predId: pid, edgeFromId, reqEs });
        });
      });
      const tight = Number.isFinite(maxReqEs)
        ? candidates.filter(c => c.reqEs === maxReqEs).map(({ predId, edgeFromId }) => ({ predId, edgeFromId }))
        : [];
      drivingPredsById.set(id, tight);
    });

    const projectDrivingIds = new Set();
    const projectDrivingEdges = new Set();
    const driveQueue = [];
    topoOrder.forEach(id => {
      if (!completedLeafIds.has(id) && EF.get(id) === projectFinishMs) {
        projectDrivingIds.add(id);
        driveQueue.push(id);
      }
    });
    while (driveQueue.length > 0) {
      const cur = driveQueue.shift();
      (drivingPredsById.get(cur) || []).forEach(({ predId, edgeFromId }) => {
        projectDrivingEdges.add(`${predId}->${cur}`);
        if (edgeFromId) projectDrivingEdges.add(`${edgeFromId}->${cur}`);
        if (!projectDrivingIds.has(predId)) {
          projectDrivingIds.add(predId);
          driveQueue.push(predId);
        }
      });
    }

    // Build output objects + bottom-up summary rollups
    const resultById = new Map();
    const idToRowNum = new Map();
    ordered.forEach(e => idToRowNum.set(e.id, e.rowNum));

    let criticalCount = 0;
    let drivingCount = 0;
    let completedCount = 0;
    let milestoneCount = 0;
    let overdueCount = 0;
    let hasBaseline = false;
    let maxBaselineFinishMs = -Infinity;
    const todayIso = getTodayIsoUtc();

    leafEntries.forEach(e => {
      const t = e.task;
      const isMs = leafIsMs.get(e.id);
      const dur = leafDur.get(e.id);
      const pct = Math.max(0, Math.min(100, Math.round(Number(t.percentComplete) || 0)));
      const isCompleted = pct >= 100;
      const tf = (!isCompleted && remTotalFloat.has(e.id))
        ? Math.min(totalFloat.get(e.id) || 0, remTotalFloat.get(e.id) || 0)
        : (totalFloat.get(e.id) || 0);
      const ff = freeFloat.get(e.id) || 0;
      const isCritical = !isCompleted && tf <= 0;
      const isDriving = !isCompleted && projectDrivingIds.has(e.id);
      const esMs = ES.get(e.id);
      const efMs = EF.get(e.id);
      const finishIso = formatIsoDate(efMs);
      const isOverdue = !isCompleted && Boolean(finishIso) && finishIso < todayIso;
      if (isCritical) criticalCount++;
      if (isDriving) drivingCount++;
      if (isCompleted) completedCount++;
      if (isMs) milestoneCount++;
      if (isOverdue) overdueCount++;

      const bStartMs = parseIsoDate(t.baselineStart);
      const bFinishMs = parseIsoDate(t.baselineFinish);
      const hasTaskBase = Number.isFinite(bStartMs) && Number.isFinite(bFinishMs);
      if (hasTaskBase) {
        hasBaseline = true;
        if (bFinishMs > maxBaselineFinishMs) maxBaselineFinishMs = bFinishMs;
      }

      resultById.set(e.id, {
        ...t,
        id: e.id,
        rowNum: e.rowNum,
        wbs: e.wbs,
        depth: e.depth,
        isSummary: false,
        isMilestone: isMs,
        durationDays: dur,
        percentComplete: pct,
        isCompleted,
        isOverdue,
        start: formatIsoDate(esMs),
        finish: finishIso,
        startMs: esMs,
        finishMs: efMs,
        earlyStart: formatIsoDate(esMs),
        earlyFinish: finishIso,
        lateStart: formatIsoDate(LS.get(e.id)),
        lateFinish: formatIsoDate(LF.get(e.id)),
        baselineStart: hasTaskBase ? formatIsoDate(bStartMs) : '',
        baselineFinish: hasTaskBase ? formatIsoDate(bFinishMs) : '',
        baselineStartMs: hasTaskBase ? bStartMs : NaN,
        baselineFinishMs: hasTaskBase ? bFinishMs : NaN,
        startVarianceDays: hasTaskBase ? workingDaysDelta(bStartMs, esMs, cal) : null,
        finishVarianceDays: hasTaskBase ? workingDaysDelta(bFinishMs, efMs, cal) : null,
        totalFloat: tf,
        freeFloat: ff,
        isCritical,
        isDriving,
        hasCycleWarning: cycleTaskIds.has(e.id),
        predecessorText: formatPredecessorString(t.predecessors, idToRowNum),
      });
    });

    // Bottom-up summary calculation (reverse ordered guarantees children processed before parents)
    for (let i = ordered.length - 1; i >= 0; i--) {
      const e = ordered[i];
      if (!e.isSummary) continue;
      const t = e.task;
      const leaves = getLeaves(e.id).map(lid => resultById.get(lid)).filter(Boolean);
      let sMs = Infinity;
      let fMs = -Infinity;
      let bSMs = Infinity;
      let bFMs = -Infinity;
      let weightedSum = 0;
      let weightTotal = 0;
      let hasCriticalChild = false;
      let hasDrivingChild = false;
      let hasOverdueChild = false;
      let allDone = leaves.length > 0;
      leaves.forEach(lf => {
        if (lf.startMs < sMs) sMs = lf.startMs;
        if (lf.finishMs > fMs) fMs = lf.finishMs;
        if (Number.isFinite(lf.baselineStartMs) && lf.baselineStartMs < bSMs) bSMs = lf.baselineStartMs;
        if (Number.isFinite(lf.baselineFinishMs) && lf.baselineFinishMs > bFMs) bFMs = lf.baselineFinishMs;
        if (lf.durationDays > 0) {
          weightedSum += lf.percentComplete * lf.durationDays;
          weightTotal += lf.durationDays;
        }
        if (lf.isCritical) hasCriticalChild = true;
        if (lf.isDriving) hasDrivingChild = true;
        if (lf.isOverdue) hasOverdueChild = true;
        if (!lf.isCompleted) allDone = false;
      });
      if (!Number.isFinite(sMs)) sMs = baseStartMs;
      if (!Number.isFinite(fMs)) fMs = baseStartMs;
      const sIso = formatIsoDate(sMs);
      const fIso = formatIsoDate(fMs);
      const dur = workingDaysBetween(sIso, fIso, cal);
      const pct = weightTotal > 0 ? Math.round(weightedSum / weightTotal) : 0;
      const isCompleted = allDone || (weightTotal > 0 && pct >= 100);
      if (isCompleted) completedCount++;
      const hasSumBase = Number.isFinite(bSMs) && Number.isFinite(bFMs);

      resultById.set(e.id, {
        ...t,
        id: e.id,
        rowNum: e.rowNum,
        wbs: e.wbs,
        depth: e.depth,
        isSummary: true,
        isMilestone: false,
        durationDays: dur,
        percentComplete: pct,
        isCompleted,
        isOverdue: !isCompleted && hasOverdueChild,
        start: sIso,
        finish: fIso,
        startMs: sMs,
        finishMs: fMs,
        earlyStart: sIso,
        earlyFinish: fIso,
        lateStart: sIso,
        lateFinish: fIso,
        baselineStart: hasSumBase ? formatIsoDate(bSMs) : '',
        baselineFinish: hasSumBase ? formatIsoDate(bFMs) : '',
        baselineStartMs: hasSumBase ? bSMs : NaN,
        baselineFinishMs: hasSumBase ? bFMs : NaN,
        startVarianceDays: hasSumBase ? workingDaysDelta(bSMs, sMs, cal) : null,
        finishVarianceDays: hasSumBase ? workingDaysDelta(bFMs, fMs, cal) : null,
        totalFloat: 0,
        freeFloat: 0,
        isCritical: !isCompleted && hasCriticalChild,
        isDriving: !isCompleted && hasDrivingChild,
        predecessorText: formatPredecessorString(t.predecessors, idToRowNum),
      });
    }

    const scheduledTasks = ordered.map(e => resultById.get(e.id));
    let totalW = 0;
    let doneW = 0;
    leafEntries.forEach(e => {
      const r = resultById.get(e.id);
      if (!r || r.durationDays <= 0) return;
      totalW += r.durationDays;
      doneW += r.percentComplete * r.durationDays;
    });
    const overallPercent = totalW > 0 ? Math.round(doneW / totalW) : 0;
    const projectStart = formatIsoDate(projectStartMs);
    const projectFinish = formatIsoDate(projectFinishMs);
    const baselineFinish = hasBaseline && Number.isFinite(maxBaselineFinishMs) ? formatIsoDate(maxBaselineFinishMs) : '';
    const baselineSlipDays = (hasBaseline && Number.isFinite(maxBaselineFinishMs))
      ? workingDaysDelta(maxBaselineFinishMs, projectFinishMs, cal)
      : null;

    return {
      tasks: scheduledTasks,
      byId: resultById,
      idToRowNum,
      projectStart,
      projectFinish,
      totalWorkingDays: workingDaysBetween(projectStart, projectFinish, cal),
      criticalCount,
      drivingCount,
      drivingPathIds: projectDrivingIds,
      drivingEdgeKeys: projectDrivingEdges,
      drivingPredsById,
      completedCount,
      milestoneCount,
      overdueCount,
      hasBaseline,
      baselineFinish,
      baselineSlipDays,
      overallPercent,
      cycleWarnings,
      cycleDetails,
      calendar: cal,
    };
  }

  function computeDrivingPathToTarget(scheduled, targetTaskId) {
    const empty = { nodeIds: new Set(), edgeKeys: new Set(), targetId: '', targetLabel: '' };
    if (!scheduled || !scheduled.byId || !scheduled.drivingPredsById) return empty;
    const target = scheduled.byId.get(String(targetTaskId || ''));
    if (!target || target.isCompleted) return empty;

    let seeds = [];
    if (!target.isSummary) {
      seeds = [target.id];
    } else {
      const descendants = getSubtreeIds(scheduled.tasks, target.id);
      let maxFin = -Infinity;
      const leafTargets = descendants
        .map(did => scheduled.byId.get(did))
        .filter(r => r && !r.isSummary && !r.isCompleted);
      leafTargets.forEach(r => { if (r.finishMs > maxFin) maxFin = r.finishMs; });
      seeds = leafTargets.filter(r => r.finishMs === maxFin).map(r => r.id);
    }
    if (seeds.length === 0) return empty;

    const nodeIds = new Set(seeds);
    const edgeKeys = new Set();
    const queue = [...seeds];
    while (queue.length > 0) {
      const cur = queue.shift();
      const list = scheduled.drivingPredsById.get(cur) || [];
      list.forEach(({ predId, edgeFromId }) => {
        edgeKeys.add(`${predId}->${cur}`);
        if (edgeFromId) edgeKeys.add(`${edgeFromId}->${cur}`);
        if (!nodeIds.has(predId)) {
          nodeIds.add(predId);
          queue.push(predId);
        }
      });
    }
    return {
      nodeIds,
      edgeKeys,
      targetId: target.id,
      targetLabel: `#${target.rowNum} ${target.name}`,
    };
  }

  function computeDragDateResult(mode, origStartMs, origFinishMs, origDur, calDaysDelta, cal) {
    const startMs = Number(origStartMs);
    const finishMs = Number.isFinite(Number(origFinishMs)) ? Number(origFinishMs) : startMs;
    const dur = Math.max(1, Math.round(Number(origDur) || 1));
    const delta = Math.trunc(Number(calDaysDelta) || 0);
    if (!Number.isFinite(startMs)) {
      return { targetStartMs: startMs, targetDur: dur, snappedCalDelta: 0, changed: false };
    }
    if (mode === 'move') {
      if (delta === 0) {
        return { targetStartMs: startMs, targetDur: dur, snappedCalDelta: 0, changed: false };
      }
      const rawMs = startMs + delta * DAY_MS;
      const snappedMs = delta > 0 ? snapToNextWorkDay(rawMs, cal) : snapToPrevWorkDay(rawMs, cal);
      const snappedCalDelta = Math.round((snappedMs - startMs) / DAY_MS);
      return {
        targetStartMs: snappedMs,
        targetDur: dur,
        snappedCalDelta,
        changed: snappedMs !== startMs,
      };
    }
    const rawEndMs = finishMs + delta * DAY_MS;
    let snappedEndMs = rawEndMs >= startMs ? snapToPrevWorkDay(rawEndMs, cal) : startMs;
    if (!Number.isFinite(snappedEndMs) || snappedEndMs < startMs) snappedEndMs = startMs;
    const nextDur = Math.max(1, workingDaysBetween(formatIsoDate(startMs), formatIsoDate(snappedEndMs), cal));
    return {
      targetStartMs: startMs,
      targetDur: nextDur,
      snappedCalDelta: delta,
      changed: nextDur !== dur,
    };
  }

  function expandHolidayDateRange(startIso, endIso, opts) {
    const startStr = String(startIso || '').trim();
    const endStr = String(endIso || '').trim() || startStr;
    const startMs = parseIsoDate(startStr);
    const endMs = parseIsoDate(endStr);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return { ok: false, error: 'Please select a valid start and end date.' };
    }
    if (endMs < startMs) {
      return { ok: false, error: 'End date must be on or after the start date.' };
    }
    const maxDays = (opts && Number(opts.maxDays) > 0) ? Math.floor(Number(opts.maxDays)) : 366;
    const totalCalendarDays = Math.round((endMs - startMs) / DAY_MS) + 1;
    if (totalCalendarDays > maxDays) {
      return { ok: false, error: `Holiday range cannot exceed ${maxDays} days at once.` };
    }
    const skipNonWorking = Boolean(opts && opts.skipNonWorking) && endMs > startMs;
    const workDaysArr = (opts && Array.isArray(opts.workDays) && opts.workDays.length) ? opts.workDays : DEFAULT_WORKDAYS;
    const workDaySet = new Set(workDaysArr.map(Number));
    const dates = [];
    let skippedNonWorking = 0;
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      if (skipNonWorking && !workDaySet.has(new Date(ms).getUTCDay())) {
        skippedNonWorking += 1;
        continue;
      }
      dates.push(formatIsoDate(ms));
    }
    return {
      ok: true,
      dates,
      totalCalendarDays,
      skippedNonWorking,
      start: formatIsoDate(startMs),
      end: formatIsoDate(endMs),
    };
  }

  function groupHolidayRanges(isoDates) {
    const valid = [...new Set((Array.isArray(isoDates) ? isoDates : [])
      .map(d => String(d || '').trim())
      .filter(d => Number.isFinite(parseIsoDate(d))))].sort();
    const ranges = [];
    valid.forEach(d => {
      const ms = parseIsoDate(d);
      const last = ranges[ranges.length - 1];
      if (last && (ms - last._endMs) === DAY_MS) {
        last.end = d;
        last.count += 1;
        last.dates.push(d);
        last._endMs = ms;
      } else {
        ranges.push({ start: d, end: d, count: 1, dates: [d], _endMs: ms });
      }
    });
    return ranges.map(({ start, end, count, dates }) => ({ start, end, count, dates }));
  }

  G.cpm = {
    DAY_MS,
    LINK_TYPES,
    parseIsoDate,
    formatIsoDate,
    getTodayIsoUtc,
    buildCalendar,
    extractCompanyCalendarEvents,
    isWorkingDay,
    snapToNextWorkDay,
    snapToPrevWorkDay,
    addWorkOffset,
    addWorkingDays,
    workingDaysDelta,
    workingDaysBetween,
    computeWbsCodes,
    getSubtreeIds,
    canIndent,
    canOutdent,
    indentTask,
    outdentTask,
    parsePredecessorString,
    formatPredecessorString,
    wouldCreateCycle,
    scheduleGantt,
    computeDrivingPathToTarget,
    computeDragDateResult,
    expandHolidayDateRange,
    groupHolidayRanges,
  };
})();

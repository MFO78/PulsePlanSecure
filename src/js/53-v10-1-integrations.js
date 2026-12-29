/* ============================================================================
 * 53. PULSEPLANSECURE v10.1 INTEGRATIONS:
 *     - Gantt <-> Roadmap Loading Gap Check & Effort Seeding
 *     - Gantt -> Weekly Ops Task Pull & Bidirectional Progress Sync
 *     - PBS Long-Lead Items -> Gantt Procurement Tasks
 *     - Portfolio Master Multi-Project Gantt SVG & Vector PDF Embed
 *     - Roadmap Matrix Keyboard Arrow Navigation & Inline Quick-Edit
 *     - "What Changed Since Last Open" Digest on Shared File Load
 * ============================================================================ */
(function ppV101IntegrationsModule() {
  const LAST_SEEN_KEY = 'pulseplan_last_seen_log_v1';

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getDb() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return { departments: [], projects: [], allocations: {}, allocationTasks: [], milestones: [], changeLog: [], settings: {} };
  }

  function toast(msg, type, opts) {
    if (typeof showToast === 'function') showToast(msg, type || 'info', opts);
  }

  function parseIsoMs(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatIsoMs(ms) {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function isoWeekSpanMs(weekKey) {
    if (typeof isoWeekKeyToMonday === 'function') {
      const mon = isoWeekKeyToMonday(weekKey);
      if (mon && !isNaN(mon.getTime())) {
        const startMs = Date.UTC(mon.getUTCFullYear(), mon.getUTCMonth(), mon.getUTCDate());
        return { startMs, endMs: startMs + 6 * 86400000 };
      }
    }
    const m = String(weekKey || '').match(/^(\d{4})-W(\d{2})$/);
    if (!m) return null;
    const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4));
    const day = jan4.getUTCDay() || 7;
    const w1Mon = Date.UTC(Number(m[1]), 0, 4 - (day - 1));
    const startMs = w1Mon + (Number(m[2]) - 1) * 7 * 86400000;
    return { startMs, endMs: startMs + 6 * 86400000 };
  }

  function getGanttScheduledForProject(project, db) {
    const gt = globalThis.__ppGantt;
    if (!gt || !gt.core || !gt.cpm) return null;
    if (typeof gt.core.isGanttModuleEnabled === 'function' && !gt.core.isGanttModuleEnabled()) return null;
    const S = gt.core.state;
    let doc = null;
    if (S && S.activeProjectId === project.id && S.activeDoc) doc = S.activeDoc;
    else if (typeof gt.core.getCache === 'function') doc = gt.core.getCache()[project.id] || null;
    if (!doc || !Array.isArray(doc.tasks) || doc.tasks.length === 0) return null;
    const sched = gt.cpm.scheduleGantt(doc, { db });
    return { doc, sched };
  }

  function getWeeksOverlappingRange(startIso, finishIso) {
    const sMs = parseIsoMs(startIso);
    const fMs = parseIsoMs(finishIso);
    if (sMs === null || fMs === null) return [];
    const lo = Math.min(sMs, fMs);
    const hi = Math.max(sMs, fMs);
    const weeks = [];
    const seen = new Set();
    for (let cur = lo; cur <= hi; cur += 86400000) {
      const d = new Date(cur);
      const wk = typeof dateToISOWeekKey === 'function' ? dateToISOWeekKey(d) : '';
      if (wk && !seen.has(wk)) {
        seen.add(wk);
        weeks.push(wk);
      }
    }
    return weeks;
  }

  /* ---------- 1. Gantt <-> Roadmap Loading Gap Check & Effort Seeding ---------- */
  function ppAnalyzeGanttRoadmapGaps(dbInput, projectIdOpt = '') {
    const db = dbInput || getDb();
    const projs = (db.projects || []).filter(p => p && !p.archived && (!projectIdOpt || p.id === projectIdOpt));
    const deptMap = new Map((db.departments || []).map(d => [d.id, d]));
    const allocs = (db && db.allocations && typeof db.allocations === 'object') ? db.allocations : {};

    const ganttSlots = new Map(); // "deptId::projId::weekKey" -> { projectId, projectCode, projectName, deptId, deptName, weekKey, taskNames }
    projs.forEach(p => {
      const res = getGanttScheduledForProject(p, db);
      if (!res || !res.sched || !Array.isArray(res.sched.tasks)) return;
      res.sched.tasks.forEach(t => {
        if (!t || t.isSummary || !t.deptId || !deptMap.has(t.deptId)) return;
        if (t.percentComplete >= 100) return;
        const wks = getWeeksOverlappingRange(t.start, t.finish);
        wks.forEach(wk => {
          const key = `${t.deptId}::${p.id}::${wk}`;
          let slot = ganttSlots.get(key);
          if (!slot) {
            const dept = deptMap.get(t.deptId);
            slot = {
              key,
              projectId: p.id,
              projectCode: p.code || p.id,
              projectName: p.name || '',
              deptId: t.deptId,
              deptName: dept ? dept.name : t.deptId,
              deptCode: dept ? dept.code : '',
              weekKey: wk,
              taskCount: 0,
              taskNames: [],
            };
            ganttSlots.set(key, slot);
          }
          slot.taskCount += 1;
          if (t.name && !slot.taskNames.includes(t.name)) slot.taskNames.push(t.name);
        });
      });
    });

    const uncovered = [];
    ganttSlots.forEach((slot, key) => {
      const fte = Number(allocs[key]) || 0;
      if (fte <= 0.0001) uncovered.push(slot);
    });
    uncovered.sort((a, b) => a.weekKey.localeCompare(b.weekKey) || a.projectCode.localeCompare(b.projectCode) || a.deptName.localeCompare(b.deptName));

    const unscheduled = [];
    const projMap = new Map(projs.map(p => [p.id, p]));
    const projsWithGantt = new Set(projs.filter(p => Boolean(getGanttScheduledForProject(p, db))).map(p => p.id));
    Object.keys(allocs).forEach(key => {
      const fte = Number(allocs[key]) || 0;
      if (fte <= 0.0001) return;
      const [deptId, projId, weekKey] = key.split('::');
      if (!projsWithGantt.has(projId)) return;
      if (projectIdOpt && projId !== projectIdOpt) return;
      if (!ganttSlots.has(key)) {
        const p = projMap.get(projId);
        const d = deptMap.get(deptId);
        if (p && d) {
          unscheduled.push({
            key,
            projectId: projId,
            projectCode: p.code || projId,
            projectName: p.name || '',
            deptId,
            deptName: d.name || deptId,
            weekKey,
            fte,
          });
        }
      }
    });
    unscheduled.sort((a, b) => a.weekKey.localeCompare(b.weekKey) || a.projectCode.localeCompare(b.projectCode));

    return {
      uncovered,
      unscheduled,
      summary: {
        ganttSlotCount: ganttSlots.size,
        uncoveredCount: uncovered.length,
        unscheduledCount: unscheduled.length,
        scheduledProjectsCount: projsWithGantt.size,
      },
    };
  }

  function ppSeedRoadmapFromGantt(projectIdOpt = '', defaultFte = 0.5) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return 0;
    if (typeof ppCanAccessTab === 'function' && !ppCanAccessTab('matrix')) {
      toast('Roadmap access is required to seed capacity allocations.', 'warning');
      return 0;
    }
    const fteVal = Math.max(0.05, Math.min(20, Number(defaultFte) || 0.5));
    const db = getDb();
    const { uncovered: allUncovered } = ppAnalyzeGanttRoadmapGaps(db, projectIdOpt);
    const isAdminSeed = typeof ppIsAdminForPastLock !== 'function' || ppIsAdminForPastLock();
    const uncovered = isAdminSeed ? allUncovered : allUncovered.filter(slot => !(typeof ppIsPastWeekKey === 'function' && ppIsPastWeekKey(slot.weekKey)));
    if (uncovered.length === 0) {
      if (allUncovered.length > 0 && typeof ppNotifyPastPeriodReadOnly === 'function') {
        ppNotifyPastPeriodReadOnly('seed allocations in past weeks');
      } else {
        toast('All scheduled Gantt department-weeks already have Roadmap FTE allocated.', 'info');
      }
      return 0;
    }
    if (typeof pushUndoState === 'function') pushUndoState(`Seed ${uncovered.length} week(s) from Gantt`);
    if (!db.allocations || typeof db.allocations !== 'object') db.allocations = {};
    uncovered.forEach(slot => {
      if (typeof setAllocationForPeriod === 'function') {
        setAllocationForPeriod(slot.deptId, slot.projectId, slot.weekKey, 'week', fteVal, db);
      } else {
        db.allocations[slot.key] = fteVal;
      }
    });
    if (typeof recordChange === 'function') {
      recordChange('Allocation', `Seeded ${uncovered.length} uncovered Gantt week(s) at ${fteVal} FTE`);
    } else if (typeof persistAppChanges === 'function') {
      persistAppChanges();
    }
    if (typeof renderAll === 'function') renderAll();
    toast(`Seeded ${uncovered.length} uncovered Gantt week(s) at ${fteVal} FTE.`, 'success', { undoable: true });
    return uncovered.length;
  }

  function ppOpenGanttRoadmapGapModal(projectIdOpt = '') {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof showModal !== 'function') return;
    const db = getDb();
    const selProjId = String(projectIdOpt || '');
    const analysis = ppAnalyzeGanttRoadmapGaps(db, selProjId);
    const projs = (db.projects || []).filter(p => p && !p.archived);
    const canEditMatrix = (typeof ppCanAccessTab !== 'function' || ppCanAccessTab('matrix'))
      && !(typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser());

    const uncovRows = analysis.uncovered.slice(0, 60).map(u => `
      <tr class="border-b border-slate-100">
        <td class="px-3 py-1.5 font-mono font-bold text-indigo-700 whitespace-nowrap">${esc(u.weekKey)}</td>
        <td class="px-3 py-1.5 font-semibold text-slate-800 whitespace-nowrap">[${esc(u.projectCode)}] ${esc(u.projectName)}</td>
        <td class="px-3 py-1.5 text-slate-700 whitespace-nowrap">${esc(u.deptName)}</td>
        <td class="px-3 py-1.5 text-slate-500">${esc(u.taskNames.slice(0, 3).join(', '))}${u.taskNames.length > 3 ? ` (+${u.taskNames.length - 3})` : ''}</td>
      </tr>`).join('');

    const unschedRows = analysis.unscheduled.slice(0, 40).map(u => `
      <tr class="border-b border-slate-100">
        <td class="px-3 py-1.5 font-mono font-semibold text-slate-700 whitespace-nowrap">${esc(u.weekKey)}</td>
        <td class="px-3 py-1.5 text-slate-800 whitespace-nowrap">[${esc(u.projectCode)}] ${esc(u.projectName)}</td>
        <td class="px-3 py-1.5 text-slate-700 whitespace-nowrap">${esc(u.deptName)}</td>
        <td class="px-3 py-1.5 text-right font-mono font-bold text-amber-700">${Number(u.fte).toFixed(2)} FTE</td>
      </tr>`).join('');

    showModal(`
      <div data-pp-gap-modal="1" data-pp-gap-proj="${esc(selProjId)}" class="p-5 space-y-4 text-xs">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">Gantt &harr; Roadmap Loading Check</h2>
            <p class="text-[11px] text-slate-500 mt-0.5">Cross-check active Gantt task schedules against weekly Roadmap FTE allocations.</p>
          </div>
          <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold">&times;</button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="flex flex-wrap items-center gap-2">
            <label for="ppGapProjSel" class="font-semibold text-slate-700">Scope:</label>
            <select id="ppGapProjSel" onchange="ppOpenGanttRoadmapGapModal(this.value)" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold">
              <option value="">All Scheduled Projects (${analysis.summary.scheduledProjectsCount})</option>
              ${projs.map(p => `<option value="${esc(p.id)}" ${p.id === selProjId ? 'selected' : ''}>[${esc(p.code)}] ${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          ${canEditMatrix && analysis.uncovered.length > 0 ? `
            <div class="flex flex-wrap items-center gap-2">
              <label for="ppGapSeedFte" class="font-semibold text-slate-700">Seed FTE:</label>
              <input id="ppGapSeedFte" type="number" step="0.25" min="0.05" max="10" value="0.5" class="w-16 px-2 py-1 rounded-lg border border-slate-200 bg-white text-center font-mono font-bold" />
              <button type="button" onclick="const v=parseFloat(document.getElementById('ppGapSeedFte')?.value)||0.5; ppSeedRoadmapFromGantt('${esc(selProjId)}', v); ppOpenGanttRoadmapGapModal('${esc(selProjId)}');"
                class="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold transition">Seed ${analysis.uncovered.length} Uncovered Week(s)</button>
            </div>` : ''}
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-slate-800">Gantt Weeks with 0 FTE Allocated (${analysis.uncovered.length})</h3>
            ${analysis.uncovered.length === 0 ? '<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">All Covered</span>' : '<span class="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold">Capacity Gap</span>'}
          </div>
          ${analysis.uncovered.length > 0 ? `
            <div class="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr><th class="px-3 py-1.5">Week</th><th class="px-3 py-1.5">Project</th><th class="px-3 py-1.5">Dept</th><th class="px-3 py-1.5">Active Gantt Tasks</th></tr>
                </thead>
                <tbody>${uncovRows}</tbody>
              </table>
            </div>` : '<p class="text-[11px] text-slate-400">Every scheduled Gantt department-week has capacity assigned on the Roadmap.</p>'}
        </div>

        <div class="space-y-1.5">
          <h3 class="font-bold text-slate-800">Roadmap Allocations Outside Active Gantt Tasks (${analysis.unscheduled.length})</h3>
          ${analysis.unscheduled.length > 0 ? `
            <div class="max-h-36 overflow-y-auto rounded-xl border border-slate-200">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr><th class="px-3 py-1.5">Week</th><th class="px-3 py-1.5">Project</th><th class="px-3 py-1.5">Dept</th><th class="px-3 py-1.5 text-right">Allocated</th></tr>
                </thead>
                <tbody>${unschedRows}</tbody>
              </table>
            </div>` : '<p class="text-[11px] text-slate-400">No unscheduled Roadmap allocations on Gantt-tracked projects.</p>'}
        </div>

        <div class="flex justify-end pt-2 border-t border-slate-100">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold">Close</button>
        </div>
      </div>`, 'max-w-3xl');
  }

  /* ---------- 2. Gantt -> Weekly Ops Task Pull & Progress Sync ---------- */
  function ppFindActiveGanttTasksForCell(deptId, projectId, weekKey, dbInput) {
    const db = dbInput || getDb();
    const proj = (db.projects || []).find(p => p.id === projectId);
    if (!proj) return [];
    const span = isoWeekSpanMs(weekKey);
    if (!span) return [];
    const res = getGanttScheduledForProject(proj, db);
    if (!res || !res.sched || !Array.isArray(res.sched.tasks)) return [];

    const existingPulled = new Set(
      (db.allocationTasks || [])
        .filter(t => t && t.deptId === deptId && t.projectId === projectId && t.ganttTaskId)
        .map(t => String(t.ganttTaskId))
    );

    return res.sched.tasks.filter(t => {
      if (!t || t.isSummary || t.isMilestone || t.percentComplete >= 100) return false;
      if (t.deptId && t.deptId !== deptId) return false;
      if (existingPulled.has(String(t.id))) return false;
      const sMs = parseIsoMs(t.start);
      const fMs = parseIsoMs(t.finish);
      if (sMs === null || fMs === null) return false;
      return sMs <= span.endMs && fMs >= span.startMs;
    });
  }

  function ppPullGanttTasksIntoWeeklyOps(deptId, projectId, periodKey) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return 0;
    const db = getDb();
    const targetWk = typeof ppResolveTaskWeekForPeriod === 'function'
      ? ppResolveTaskWeekForPeriod(periodKey, typeof ui !== 'undefined' ? ui.timeUnit : 'week')
      : String(periodKey || '');
    if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(targetWk, 'week')) {
      if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('pull tasks into past weeks');
      return 0;
    }
    const matches = ppFindActiveGanttTasksForCell(deptId, projectId, targetWk, db);
    if (matches.length === 0) {
      toast('No additional active Gantt tasks overlap this week.', 'info');
      return 0;
    }
    if (typeof pushUndoState === 'function') pushUndoState(`Pull ${matches.length} Gantt task(s)`);
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    const nowIso = new Date().toISOString();
    matches.forEach(gtTask => {
      const id = typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      db.allocationTasks.push({
        id,
        deptId,
        projectId,
        text: String(gtTask.name || 'Gantt Task').slice(0, 300),
        done: false,
        dropped: false,
        blocked: false,
        reason: '',
        owner: '',
        originWeek: targetWk,
        currentWeek: targetWk,
        rollCount: 0,
        createdAt: nowIso,
        doneAt: '',
        ganttTaskId: gtTask.id,
        ganttProjectId: projectId,
      });
    });
    if (typeof recordChange === 'function') {
      recordChange('Task', `Pulled ${matches.length} active Gantt task(s) into Weekly Ops (${targetWk})`);
    } else if (typeof persistAppChanges === 'function') {
      persistAppChanges();
    }
    if (typeof ppRenderAllocModalTasks === 'function') ppRenderAllocModalTasks();
    if (typeof renderAll === 'function') renderAll();
    toast(`Pulled ${matches.length} Gantt task(s) into ${targetWk}.`, 'success', { undoable: true });
    return matches.length;
  }

  // Wrap ppToggleAllocationTask so completing/reopening a Gantt-linked Weekly Ops task syncs back to the Gantt task
  if (typeof globalThis.ppToggleAllocationTask === 'function' && !globalThis.ppToggleAllocationTask.__ppGanttSyncWrapped) {
    const nativeToggleTask = globalThis.ppToggleAllocationTask;
    const wrappedToggle = function (taskId, ev) {
      const db = getDb();
      const task = (db.allocationTasks || []).find(t => t && t.id === taskId);
      const res = nativeToggleTask.apply(this, arguments);
      if (task && task.ganttTaskId && task.ganttProjectId) {
        const gt = globalThis.__ppGantt;
        if (gt && gt.core && (!gt.core.isGanttModuleEnabled || gt.core.isGanttModuleEnabled())) {
          const cache = gt.core.getCache();
          const doc = (gt.core.state?.activeProjectId === task.ganttProjectId && gt.core.state?.activeDoc)
            ? gt.core.state.activeDoc
            : cache[task.ganttProjectId];
          if (doc && Array.isArray(doc.tasks)) {
            const gTask = doc.tasks.find(x => x && x.id === task.ganttTaskId);
            if (gTask) {
              gTask.percentComplete = task.done ? 100 : (gTask.percentComplete >= 100 ? 0 : gTask.percentComplete);
              if (gt.core.state?.activeProjectId === task.ganttProjectId) {
                gt.core.recomputeSchedule({ syncMilestones: true });
                gt.core.scheduleSave();
              } else {
                cache[task.ganttProjectId] = doc;
                gt.core.persistCache();
              }
              gt.ui?.refreshProjectsTableBadges?.();
              if (typeof globalThis.ppRenderHealthGanttRollup === 'function' && typeof ui !== 'undefined' && ui.activeTab === 'health') {
                try { globalThis.ppRenderHealthGanttRollup(); } catch (_e) {}
              }
            }
          }
        }
      }
      return res;
    };
    wrappedToggle.__ppGanttSyncWrapped = true;
    globalThis.ppToggleAllocationTask = wrappedToggle;
  }

  /* ---------- 3. PBS Long-Lead Item -> Gantt Procurement Task ---------- */
  function ppPushPbsItemToGantt(projectId, pbsItemId) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
      toast('Projects or Setup access required to push PBS items to Gantt.', 'warning');
      return null;
    }
    const gt = globalThis.__ppGantt;
    const pbs = globalThis.__ppPbsV2;
    if (pbs?.core && typeof pbs.core.isPbsModuleEnabled === 'function' && !pbs.core.isPbsModuleEnabled()) {
      toast('Per-Project PBS module is disabled in Setup.', 'info');
      return null;
    }
    if (!gt || !gt.core || !gt.data || !gt.cpm) {
      toast('Gantt module is unavailable.', 'warning');
      return null;
    }
    if (typeof gt.core.isGanttModuleEnabled === 'function' && !gt.core.isGanttModuleEnabled()) {
      toast('Enable the Per-Project Gantt module in Setup first.', 'info');
      return null;
    }
    const db = getDb();
    const project = (db.projects || []).find(p => p.id === projectId);
    if (!project) return null;

    let pbsDoc = null;
    if (pbs && pbs.core) {
      pbsDoc = (pbs.core.state?.activeProjectId === projectId && pbs.core.state?.activeDoc)
        ? pbs.core.state.activeDoc
        : pbs.core.getCache()[projectId];
    }
    const item = pbsDoc && Array.isArray(pbsDoc.items) ? pbsDoc.items.find(it => it && it.id === pbsItemId) : null;
    if (!item) {
      toast('Could not locate PBS item in cache.', 'warning');
      return null;
    }

    const cache = gt.core.getCache();
    let gDoc = (gt.core.state?.activeProjectId === projectId && gt.core.state?.activeDoc)
      ? gt.core.state.activeDoc
      : cache[projectId];
    if (!gDoc) {
      gDoc = gt.data.createEmptyGantt(project, typeof gt.core.getUserName === 'function' ? gt.core.getUserName() : 'User', projectId);
    }
    const daysPerWk = Math.max(1, Number(db.settings?.daysPerWeek) || 5);
    const durDays = Math.max(1, Math.round((Number(item.leadTime) || 1) * daysPerWk));
    const taskName = `Procure: [${item.code || 'PBS'}] ${item.name || 'Item'}`.slice(0, 140);
    const orderDate = (pbs && pbs.data && typeof pbs.data.normalizeIsoDate === 'function')
      ? pbs.data.normalizeIsoDate(item.orderDate)
      : (typeof item.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.orderDate.trim()) ? item.orderDate.trim() : '');
    const notesText = `Pushed from PBS [${item.code || ''}] (${item.leadTime || 0} wks lead time${orderDate ? `, order date ${orderDate}` : ''})`;

    let gTask = gDoc.tasks.find(t => t && t.pbsItemId === pbsItemId);
    const created = !gTask;
    if (gTask) {
      gTask.name = taskName;
      gTask.durationDays = durDays;
      if (item.deptId) gTask.deptId = item.deptId;
      if (orderDate) {
        gTask.constraintType = 'SNET';
        gTask.constraintDate = orderDate;
      } else if (gTask.externalSource === 'pbs' && gTask.constraintType === 'SNET') {
        gTask.constraintType = 'ASAP';
        gTask.constraintDate = '';
      }
      gTask.notes = notesText;
    } else {
      const id = gt.data.makeId('gt');
      gTask = {
        id,
        parentId: null,
        name: taskName,
        deptId: item.deptId || '',
        durationDays: durDays,
        start: '',
        finish: '',
        baselineStart: '',
        baselineFinish: '',
        percentComplete: String(item.procurementStatus || '').toLowerCase() === 'received' ? 100 : 0,
        isMilestone: false,
        predecessors: [],
        constraintType: orderDate ? 'SNET' : 'ASAP',
        constraintDate: orderDate || '',
        notes: notesText,
        collapsed: false,
        milestoneId: '',
        syncToRoadmap: true,
        externalUid: '',
        externalSource: 'pbs',
        pbsItemId,
      };
      gDoc.tasks.push(gTask);
    }

    let linkedMsName = '';
    if (item.milestoneId) {
      const targetMsTask = gDoc.tasks.find(t => t && t.isMilestone && t.milestoneId === item.milestoneId);
      if (targetMsTask) {
        if (!Array.isArray(targetMsTask.predecessors)) targetMsTask.predecessors = [];
        if (!targetMsTask.predecessors.some(pr => pr.taskId === gTask.id)) {
          targetMsTask.predecessors.push({ taskId: gTask.id, type: 'FS', lagDays: 0 });
        }
        linkedMsName = targetMsTask.name;
      }
    }

    const sched = gt.cpm.scheduleGantt(gDoc, { db });
    cache[projectId] = gDoc;
    if (gt.core.state?.activeProjectId === projectId) {
      gt.core.state.activeDoc = gDoc;
      gt.core.state.activeScheduled = sched;
      gt.core.scheduleSave();
    } else {
      gt.core.persistCache();
    }
    gt.ui?.refreshProjectsTableBadges?.();
    if (typeof globalThis.ppRenderHealthGanttRollup === 'function' && typeof ui !== 'undefined' && ui.activeTab === 'health') {
      try { globalThis.ppRenderHealthGanttRollup(); } catch (_e) {}
    }
    if (typeof recordChange === 'function') {
      recordChange('Gantt', `${created ? 'Added' : 'Updated'} PBS procurement task "${taskName}" in [${project.code}] Gantt`);
    }
    toast(
      `${created ? 'Added' : 'Updated'} "${taskName}" (${durDays}d${orderDate ? ` starting ${orderDate}` : ''}) in [${project.code}] Gantt${linkedMsName ? ` -> linked FS to ${linkedMsName}` : ''}.`,
      'success'
    );
    return { task: gTask, created, linkedMsName, orderDate };
  }

  /* ---------- 4. Master Multi-Project Portfolio Gantt SVG & Vector PDF ---------- */
  function ppBuildMasterPortfolioGanttModel(dbInput) {
    const db = dbInput || getDb();
    const uiObj = typeof ui !== 'undefined' ? ui : null;
    const projs = (db.projects || []).filter(p => {
      if (!p || p.archived) return false;
      if (uiObj && uiObj.filterProj && uiObj.filterProj !== 'all' && p.id !== uiObj.filterProj) return false;
      if (p.tentative && uiObj && !uiObj.includeTentative && uiObj.filterProj !== p.id) return false;
      return true;
    });

    const entries = [];
    let minMs = Infinity;
    let maxMs = -Infinity;

    projs.forEach(p => {
      const res = getGanttScheduledForProject(p, db);
      if (!res || !res.sched) return;
      const sched = res.sched;
      const sMs = parseIsoMs(sched.projectStart);
      const fMs = parseIsoMs(sched.projectFinish);
      if (sMs === null || fMs === null) return;
      minMs = Math.min(minMs, sMs);
      maxMs = Math.max(maxMs, fMs);

      const baseFinishes = sched.tasks.map(t => parseIsoMs(t.baselineFinish)).filter(v => v !== null);
      const baselineFinish = baseFinishes.length ? formatIsoMs(Math.max(...baseFinishes)) : '';
      if (baseFinishes.length) maxMs = Math.max(maxMs, ...baseFinishes);

      const milestones = sched.tasks
        .filter(t => t.isMilestone)
        .map(t => ({ name: t.name, date: t.finish, dateMs: parseIsoMs(t.finish), isCritical: Boolean(t.isCritical), done: t.percentComplete >= 100 }))
        .filter(m => m.dateMs !== null);

      entries.push({
        id: p.id,
        code: p.code || p.id,
        name: p.name || '',
        color: p.color || '#0d9488',
        start: sched.projectStart,
        finish: sched.projectFinish,
        startMs: sMs,
        finishMs: fMs,
        baselineFinish,
        percentComplete: sched.overallPercent || 0,
        slipDays: (sched.hasBaseline && typeof sched.baselineSlipDays === 'number') ? sched.baselineSlipDays : 0,
        criticalCount: sched.criticalCount || 0,
        milestones,
      });
    });

    if (entries.length === 0) {
      return { minMs: 0, maxMs: 0, todayMs: Date.now(), months: [], projects: [] };
    }

    const padMs = 4 * 86400000;
    minMs -= padMs;
    maxMs += padMs * 2;
    const months = [];
    const curD = new Date(minMs);
    let y = curD.getUTCFullYear();
    let m = curD.getUTCMonth();
    while (Date.UTC(y, m, 1) <= maxMs) {
      const ms = Date.UTC(y, m, 1);
      months.push({
        ms,
        label: new Date(ms).toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      });
      m++;
      if (m > 11) { m = 0; y++; }
    }

    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return { minMs, maxMs, todayMs, months, projects: entries };
  }

  function ppBuildMasterPortfolioGanttHtml(model) {
    if (!model || !Array.isArray(model.projects) || model.projects.length === 0) return '';
    const spanMs = Math.max(86400000, model.maxMs - model.minMs);
    const pctOf = (ms) => Math.max(0, Math.min(100, ((ms - model.minMs) / spanMs) * 100));

    const monthLabelsHtml = (model.months || []).map(mo => {
      const left = pctOf(mo.ms);
      if (left > 94) return '';
      return `<span class="pp-hg-mg-mo" style="left:${left.toFixed(2)}%">${esc(mo.label)}</span>`;
    }).join('');

    const monthGridHtml = (model.months || []).map(mo => {
      const left = pctOf(mo.ms);
      return `<span class="pp-hg-mg-gridline" style="left:${left.toFixed(2)}%" aria-hidden="true"></span>`;
    }).join('');

    const todayPct = pctOf(model.todayMs);
    const showToday = model.todayMs >= model.minMs && model.todayMs <= model.maxMs;
    const todayHtml = showToday ? `<span class="pp-hg-mg-today" style="left:${todayPct.toFixed(2)}%" aria-hidden="true"></span>` : '';

    const rowsHtml = model.projects.map(p => {
      const lPct = pctOf(p.startMs);
      const rPct = Math.max(lPct + 1.2, pctOf(p.finishMs));
      const wPct = Math.max(1.2, rPct - lPct);
      const progW = Math.max(0, Math.min(100, Number(p.percentComplete) || 0));
      const slipLbl = p.slipDays > 0 ? `+${p.slipDays}d` : `${p.percentComplete}%`;
      const valCls = p.slipDays > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-teal-700 dark:text-teal-300';
      const label = `[${p.code}] ${p.name}`;
      const tip = `${label}: ${p.start} → ${p.finish} · ${p.percentComplete}%${p.slipDays > 0 ? ` (+${p.slipDays}d vs baseline)` : ''}`;
      const msHtml = (p.milestones || []).map(ms => {
        const ml = pctOf(ms.dateMs);
        return `<span class="pp-hg-mg-ms" style="left:${ml.toFixed(2)}%;background:${ms.isCritical ? '#e11d48' : '#7c3aed'}" title="${esc(ms.name)} (${esc(ms.date)})"></span>`;
      }).join('');
      const barBg = hexToRgbaSafe(p.color || '#0d9488', 0.24);
      return `<button type="button" data-hg-open-gantt="${esc(p.id)}" title="${esc(tip)}" class="pp-hg-mg-item">
        <span class="w-36 sm:w-44 shrink-0 text-[11px] font-bold truncate text-right text-slate-600 dark:text-slate-300">${esc(label)}</span>
        <span class="pp-hg-mg-track">
          ${monthGridHtml}
          <span class="pp-hg-mg-bar" style="left:${lPct.toFixed(2)}%;width:${wPct.toFixed(2)}%;background:${barBg};border-color:${esc(p.color || '#0d9488')}">
            <span class="pp-hg-mg-prog" style="width:${progW.toFixed(1)}%;background:${esc(p.color || '#0d9488')}"></span>
          </span>
          ${msHtml}
          ${todayHtml}
        </span>
        <span class="w-12 shrink-0 text-[11px] font-extrabold tabular-nums text-left ${valCls}">${esc(slipLbl)}</span>
      </button>`;
    }).join('');

    return `<div class="pp-hg-mg-list" role="region" aria-label="Portfolio Master Gantt">
      <div class="pp-hg-mg-axis-row" aria-hidden="true">
        <span class="w-36 sm:w-44 shrink-0"></span>
        <span class="pp-hg-mg-axis">${monthLabelsHtml}</span>
        <span class="w-12 shrink-0"></span>
      </div>
      ${rowsHtml}
    </div>`;
  }

  function hexToRgbaSafe(hex, alpha) {
    const clean = String(hex || '#0d9488').trim().replace('#', '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha})`;
    }
    return `rgba(13,148,136,${alpha})`;
  }

  function ppBuildMasterPortfolioGanttSvg(model) {
    if (!model || !Array.isArray(model.projects) || model.projects.length === 0) return '';
    const W = 860;
    const labelW = 190;
    const rightPad = 48;
    const chartW = W - labelW - rightPad;
    const topH = 24;
    const rowH = 28;
    const H = topH + model.projects.length * rowH + 8;
    const spanMs = Math.max(86400000, model.maxMs - model.minMs);
    const xOf = (ms) => labelW + ((ms - model.minMs) / spanMs) * chartW;

    const monthGrid = model.months.map(mo => {
      const x = xOf(mo.ms);
      if (x < labelW || x > W - rightPad) return '';
      return `<line x1="${x.toFixed(1)}" y1="${topH - 4}" x2="${x.toFixed(1)}" y2="${H - 4}" stroke="#cbd5e1" stroke-opacity="0.6" stroke-dasharray="2,2" />`
        + `<text x="${(x + 3).toFixed(1)}" y="15" font-size="10" font-weight="700" fill="#64748b">${esc(mo.label)}</text>`;
    }).join('');

    const todayX = xOf(model.todayMs);
    const todayLine = (todayX >= labelW && todayX <= W - rightPad)
      ? `<line x1="${todayX.toFixed(1)}" y1="${topH - 6}" x2="${todayX.toFixed(1)}" y2="${H - 4}" stroke="#e11d48" stroke-width="1.4" stroke-dasharray="3,2" />`
      : '';

    const rowsSvg = model.projects.map((p, idx) => {
      const y = topH + idx * rowH;
      const x1 = Math.max(labelW, xOf(p.startMs));
      const x2 = Math.max(x1 + 6, xOf(p.finishMs));
      const bw = x2 - x1;
      const progW = Math.max(0, Math.min(bw, (bw * p.percentComplete) / 100));
      const slipLbl = p.slipDays > 0 ? `+${p.slipDays}d` : `${p.percentComplete}%`;
      const slipColor = p.slipDays > 0 ? '#e11d48' : '#0f766e';
      const msSvg = p.milestones.map(ms => {
        const mx = xOf(ms.dateMs);
        const cy = y + 14;
        return `<polygon points="${mx.toFixed(1)},${cy - 4.5} ${(mx + 4.5).toFixed(1)},${cy} ${mx.toFixed(1)},${cy + 4.5} ${(mx - 4.5).toFixed(1)},${cy}" fill="${ms.isCritical ? '#e11d48' : '#7c3aed'}" stroke="#ffffff" stroke-width="1"><title>${esc(ms.name)} (${esc(ms.date)})</title></polygon>`;
      }).join('');
      return `
        <g data-hg-open-gantt="${esc(p.id)}" style="cursor:pointer">
          <rect x="0" y="${y}" width="${W}" height="${rowH}" fill="${idx % 2 === 0 ? '#ffffff' : '#f8fafc'}" fill-opacity="0.65" />
          <text x="8" y="${y + 18}" font-size="11" font-weight="700" fill="#475569">[${esc(p.code)}] ${esc(p.name.slice(0, 20))}${p.name.length > 20 ? '…' : ''}</text>
          <rect x="${x1.toFixed(1)}" y="${y + 5}" width="${bw.toFixed(1)}" height="18" rx="3" fill="${esc(p.color)}" fill-opacity="0.24" stroke="${esc(p.color)}" stroke-width="1.1" />
          <rect x="${x1.toFixed(1)}" y="${y + 5}" width="${progW.toFixed(1)}" height="18" rx="3" fill="${esc(p.color)}" fill-opacity="0.82" />
          ${msSvg}
          <text x="${(x2 + 6).toFixed(1)}" y="${y + 18}" font-size="11" font-weight="800" fill="${slipColor}">${esc(slipLbl)}</text>
        </g>`;
    }).join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="font-family:'Inter',system-ui,-apple-system,sans-serif" class="w-full min-w-[640px] h-auto select-none" role="img" aria-label="Portfolio Master Gantt">${monthGrid}${rowsSvg}${todayLine}</svg>`;
  }

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('beforePdfFooters', (ctx) => {
      if (!ctx || !ctx.doc || !ctx.opts || ctx.opts.includeMasterGantt === false) return;
      const model = ppBuildMasterPortfolioGanttModel(ctx.db);
      if (!model.projects.length) return;
      const doc = ctx.doc;
      doc.addPage('a4', 'landscape');
      const marginX = ctx.marginX || 12;
      const pageW = ctx.pageW || doc.internal.pageSize.getWidth();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(15, 23, 42);
      doc.text('Portfolio Master Gantt Schedule', marginX, 18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`Cross-project schedule bars, progress, and milestones across ${model.projects.length} project(s).`, marginX, 23.5);

      const labelW = 54;
      const chartX = marginX + labelW;
      const chartW = pageW - marginX * 2 - labelW - 18;
      const spanMs = Math.max(86400000, model.maxMs - model.minMs);
      const xOf = (ms) => chartX + ((ms - model.minMs) / spanMs) * chartW;
      let y = 32;

      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      model.months.forEach(mo => {
        const x = xOf(mo.ms);
        if (x >= chartX && x <= chartX + chartW) {
          doc.setDrawColor(226, 232, 240);
          doc.line(x, y, x, y + model.projects.length * 10 + 4);
          doc.text(mo.label, x + 1, y - 1.5);
        }
      });
      y += 2;
      model.projects.forEach((p, idx) => {
        if (y > 188) {
          doc.addPage('a4', 'landscape');
          y = 20;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        doc.text(`[${p.code}] ${String(p.name || '').slice(0, 24)}`, marginX, y + 6);
        const x1 = Math.max(chartX, xOf(p.startMs));
        const x2 = Math.max(x1 + 3, xOf(p.finishMs));
        const bw = x2 - x1;
        doc.setFillColor(224, 242, 254);
        doc.setDrawColor(13, 148, 136);
        doc.roundedRect(x1, y + 1.5, bw, 6, 1.2, 1.2, 'FD');
        const pw = (bw * p.percentComplete) / 100;
        if (pw > 0.5) {
          doc.setFillColor(13, 148, 136);
          doc.roundedRect(x1, y + 1.5, pw, 6, 1.2, 1.2, 'F');
        }
        doc.setFontSize(7);
        doc.setTextColor(p.slipDays > 0 ? 190 : 15, p.slipDays > 0 ? 18 : 118, p.slipDays > 0 ? 60 : 110);
        doc.text(p.slipDays > 0 ? `+${p.slipDays}d` : `${p.percentComplete}%`, x2 + 2, y + 5.8);
        y += 10;
      });
    });
  }

  /* ---------- 5. Roadmap Matrix Keyboard Navigation & Inline Edit ---------- */
  function wireMatrixKeyboardNav() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const host = document.getElementById('matrixWrapper');
    if (!host || host.__ppKbWired || typeof host.addEventListener !== 'function') return;
    host.__ppKbWired = true;
    host.addEventListener('keydown', (e) => {
      const td = e.target && e.target.closest ? e.target.closest('td[data-kb-cell="1"]') : null;
      if (!td) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (typeof isModalOpen === 'function' && isModalOpen()) return;

      if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        e.stopPropagation();
        const span = td.querySelector('span[onclick*="startInlineValueEdit("]');
        if (span && typeof span.click === 'function') {
          span.click();
          return;
        }
        const deptId = td.getAttribute('data-kb-dept') || '';
        const projId = td.getAttribute('data-kb-proj') || '';
        const pk = td.getAttribute('data-kb-period') || '';
        if (typeof openAllocationModal === 'function' && pk) {
          openAllocationModal(deptId, projId, pk);
        }
        return;
      }

      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const tr = td.parentElement;
      const tbody = tr && tr.parentElement;
      if (!tr || !tbody) return;
      const rowCells = Array.from(tr.children).filter(c => c.getAttribute && c.getAttribute('data-kb-cell') === '1');
      const colIdx = rowCells.indexOf(td);
      const rows = Array.from(tbody.children).filter(r => r.querySelector && r.querySelector('td[data-kb-cell="1"]'));
      const rowIdx = rows.indexOf(tr);
      if (colIdx < 0 || rowIdx < 0) return;

      let nextCell = null;
      if (e.key === 'ArrowRight' && colIdx + 1 < rowCells.length) nextCell = rowCells[colIdx + 1];
      else if (e.key === 'ArrowLeft' && colIdx - 1 >= 0) nextCell = rowCells[colIdx - 1];
      else if (e.key === 'ArrowDown' && rowIdx + 1 < rows.length) {
        const nextCells = Array.from(rows[rowIdx + 1].children).filter(c => c.getAttribute && c.getAttribute('data-kb-cell') === '1');
        nextCell = nextCells[Math.min(colIdx, nextCells.length - 1)] || null;
      } else if (e.key === 'ArrowUp' && rowIdx - 1 >= 0) {
        const prevCells = Array.from(rows[rowIdx - 1].children).filter(c => c.getAttribute && c.getAttribute('data-kb-cell') === '1');
        nextCell = prevCells[Math.min(colIdx, prevCells.length - 1)] || null;
      }
      if (nextCell && typeof nextCell.focus === 'function') {
        e.preventDefault();
        e.stopPropagation();
        nextCell.focus();
      }
    });
  }

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('matrix:rendered', wireMatrixKeyboardNav);
  }

  /* ---------- 6. "What Changed Since Last Open" Digest ---------- */
  function readLastSeenMap() {
    try {
      const raw = typeof safeGetStorage === 'function'
        ? safeGetStorage(LAST_SEEN_KEY)
        : (typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_SEEN_KEY) : '');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function writeLastSeenMap(map) {
    if (typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage()) return;
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    try {
      const json = JSON.stringify(map || {});
      if (typeof safeSetStorage === 'function') safeSetStorage(LAST_SEEN_KEY, json);
      else if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_SEEN_KEY, json);
    } catch (_e) {}
  }

  function ppComputeSinceLastOpenDigest(changeLog, lastSeenIso, currentUser) {
    const logs = Array.isArray(changeLog) ? changeLog : [];
    const seenMs = lastSeenIso ? Date.parse(lastSeenIso) : NaN;
    if (!lastSeenIso || Number.isNaN(seenMs)) {
      return { total: 0, byOthers: 0, grouped: {}, entries: [] };
    }
    const me = String(currentUser || '').trim().toLowerCase();
    const entries = logs.filter(l => {
      if (!l || !l.timestamp) return false;
      const ms = Date.parse(l.timestamp);
      return !Number.isNaN(ms) && ms > seenMs;
    });
    const grouped = {};
    let byOthers = 0;
    entries.forEach(l => {
      const cat = String(l.type || 'Update');
      grouped[cat] = (grouped[cat] || 0) + 1;
      if (!me || String(l.user || '').trim().toLowerCase() !== me) byOthers++;
    });
    return { total: entries.length, byOthers, grouped, entries };
  }

  function showSinceLastOpenBanner(fileName, digest) {
    if (typeof document === 'undefined' || !document.body || !digest || digest.total === 0) return;
    document.getElementById('ppSinceOpenDigestBanner')?.remove();
    const banner = document.createElement('div');
    banner.id = 'ppSinceOpenDigestBanner';
    banner.setAttribute('role', 'status');
    banner.style.cssText = 'position:fixed;bottom:1rem;right:1rem;z-index:55;max-width:26rem;background:#ffffff;border:1px solid #c7d2fe;border-radius:1rem;box-shadow:0 18px 40px -12px rgba(15,23,42,.28);padding:.85rem 1rem;font-size:12px;color:#0f172a;';
    const cats = Object.entries(digest.grouped).map(([k, v]) => `<span style="padding:.12rem .45rem;border-radius:.4rem;background:#eef2ff;color:#3730a3;font-weight:700;font-size:10.5px">${esc(k)}: ${v}</span>`).join(' ');
    const previewList = digest.entries.slice(0, 4).map(l => {
      const sum = typeof ppSanitizeChangeLogSummary === 'function' ? ppSanitizeChangeLogSummary(l.summary, l.type) : l.summary;
      return `<li style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>${esc(l.user)}</strong>: ${esc(sum)}</li>`;
    }).join('');
    banner.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem;margin-bottom:.35rem">
        <div style="font-weight:800;font-size:12.5px;color:#312e81">What Changed Since Last Open (${digest.total})</div>
        <button type="button" id="ppCloseDigestBtn" aria-label="Dismiss digest" style="border:0;background:transparent;font-size:16px;line-height:1;cursor:pointer;color:#64748b">&times;</button>
      </div>
      <div style="font-size:11px;color:#475569;margin-bottom:.45rem">${esc(fileName)} &mdash; ${digest.byOthers} update(s) by teammates</div>
      <div style="display:flex;flex-wrap:wrap;gap:.3rem;margin-bottom:.45rem">${cats}</div>
      <ul style="margin:0 0 .55rem;padding-left:1rem;list-style:disc;font-size:11px;color:#334155">${previewList}</ul>
      <div style="display:flex;justify-content:flex-end;gap:.4rem">
        <button type="button" id="ppReadDigestBtn" style="padding:.28rem .65rem;border-radius:.5rem;border:0;background:#4f46e5;color:#fff;font-weight:700;font-size:11px;cursor:pointer">Mark as Read</button>
      </div>`;
    document.body.appendChild(banner);
    const markRead = () => {
      const m = readLastSeenMap();
      m[fileName] = new Date().toISOString();
      writeLastSeenMap(m);
      banner.remove();
    };
    banner.querySelector('#ppCloseDigestBtn')?.addEventListener('click', markRead);
    banner.querySelector('#ppReadDigestBtn')?.addEventListener('click', markRead);
  }

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('file:loaded', (info) => {
      if (!info || !info.db || !info.fileName) return;
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      if (typeof ui !== 'undefined' && ui && (ui.demoMode || ui.whatIfMode)) return;
      const map = readLastSeenMap();
      const prevIso = map[info.fileName] || '';
      const digest = ppComputeSinceLastOpenDigest(info.db.changeLog, prevIso, typeof ui !== 'undefined' && ui ? ui.userName : '');
      if (digest.total > 0) {
        showSinceLastOpenBanner(info.fileName, digest);
      } else {
        map[info.fileName] = new Date().toISOString();
        writeLastSeenMap(map);
      }
    });

    globalThis.ppHooks.on('history:changed', () => {
      if (typeof isModalOpen !== 'function' || !isModalOpen()) return;
      const card = typeof document !== 'undefined' ? document.getElementById('modalCard') : null;
      if (!card || typeof card.querySelector !== 'function') return;
      const gapEl = card.querySelector('[data-pp-gap-modal="1"]');
      if (gapEl) {
        ppOpenGanttRoadmapGapModal(gapEl.getAttribute('data-pp-gap-proj') || '');
        return;
      }
      if (card.querySelector('[data-pp-alloc-modal="1"]') && typeof onAllocModalContextChange === 'function') {
        onAllocModalContextChange();
        return;
      }
      if (typeof refreshOpenCellDetailModalIfAny === 'function') {
        refreshOpenCellDetailModalIfAny();
      }
      if (card.querySelector('[data-pp-triage-row]') && typeof ppOpenCarryOverTriageModal === 'function') {
        ppOpenCarryOverTriageModal();
      }
    });
  }

  /* ---------- Global Exports ---------- */
  globalThis.ppAnalyzeGanttRoadmapGaps = ppAnalyzeGanttRoadmapGaps;
  globalThis.ppSeedRoadmapFromGantt = ppSeedRoadmapFromGantt;
  globalThis.ppOpenGanttRoadmapGapModal = ppOpenGanttRoadmapGapModal;
  globalThis.ppFindActiveGanttTasksForCell = ppFindActiveGanttTasksForCell;
  globalThis.ppPullGanttTasksIntoWeeklyOps = ppPullGanttTasksIntoWeeklyOps;
  globalThis.ppPushPbsItemToGantt = ppPushPbsItemToGantt;
  globalThis.ppBuildMasterPortfolioGanttModel = ppBuildMasterPortfolioGanttModel;
  globalThis.ppBuildMasterPortfolioGanttHtml = ppBuildMasterPortfolioGanttHtml;
  globalThis.ppBuildMasterPortfolioGanttSvg = ppBuildMasterPortfolioGanttSvg;
  globalThis.ppComputeSinceLastOpenDigest = ppComputeSinceLastOpenDigest;

  globalThis.__ppV101TestApi = {
    ppAnalyzeGanttRoadmapGaps,
    ppSeedRoadmapFromGantt,
    ppFindActiveGanttTasksForCell,
    ppPullGanttTasksIntoWeeklyOps,
    ppPushPbsItemToGantt,
    ppBuildMasterPortfolioGanttModel,
    ppBuildMasterPortfolioGanttHtml,
    ppBuildMasterPortfolioGanttSvg,
    ppComputeSinceLastOpenDigest,
  };
})();

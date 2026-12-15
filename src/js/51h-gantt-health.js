/* Gantt Module 8/8: Cross-project Gantt Schedule Health Summary rollup card for Health & Evolution.
 * Surfaces overall % complete, critical-task counts, overdue tasks, baseline slip, and next critical milestone.
 * Pure collector works in headless Node tests; DOM card is cleanly hidden when Gantt is disabled or session is locked. */
(function ppGanttHealthModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const STYLE_ID = 'pp-health-gantt-style';

  const state = {
    filter: 'all', // 'all' | 'attention'
  };

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(str);
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function injectStyles() {
    if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #ppHealthGanttRollupCard .pp-hg-chip {
        display: inline-flex; align-items: center; padding: .24rem .6rem; border-radius: 9999px;
        border: 1px solid #cbd5e1; background: #ffffff; color: #475569; font-size: 11px; font-weight: 700; cursor: pointer;
      }
      #ppHealthGanttRollupCard .pp-hg-chip.is-active { background: #f0fdfa; border-color: #0d9488; color: #0f766e; }
      #ppHealthGanttRollupCard .pp-hg-badge-risk { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 800; background: #ffe4e6; color: #9f1239; }
      #ppHealthGanttRollupCard .pp-hg-badge-tight { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 700; background: #fef3c7; color: #92400e; }
      #ppHealthGanttRollupCard .pp-hg-badge-ok { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 700; background: #dcfce7; color: #166534; }
      html.dark #ppHealthGanttRollupCard .pp-hg-chip, body.dark #ppHealthGanttRollupCard .pp-hg-chip { background: #0f172a; border-color: #475569; color: #cbd5e1; }
      html.dark #ppHealthGanttRollupCard .pp-hg-chip.is-active, body.dark #ppHealthGanttRollupCard .pp-hg-chip.is-active { background: rgba(13,148,136,.28); border-color: #2dd4bf; color: #99f6e4; }
    `;
    document.head.appendChild(style);
  }

  function getGanttDocForProject(projId) {
    const C = G.core;
    if (!C) return null;
    if (C.state && C.state.activeProjectId === projId && C.state.activeDoc) return C.state.activeDoc;
    if (typeof C.getCache === 'function') {
      const cache = C.getCache();
      if (cache && cache[projId]) return cache[projId];
    }
    if (C.state && C.state.cache && C.state.cache[projId]) return C.state.cache[projId];
    return null;
  }

  function collectGanttHealthRows(db) {
    if (!db || !G.cpm || !G.core) return [];
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return [];
    if (typeof G.core.isGanttModuleEnabled === 'function' && !G.core.isGanttModuleEnabled()) return [];
    if (db.settings && db.settings.ganttEnabled === false) return [];

    const uiObj = typeof ui !== 'undefined' ? ui : null;
    const visibleProjs = (db.projects || []).filter(p => {
      if (!p || p.archived) return false;
      if (uiObj && uiObj.filterProj && uiObj.filterProj !== 'all' && p.id !== uiObj.filterProj) return false;
      if (p.tentative && uiObj && !uiObj.includeTentative && uiObj.filterProj !== p.id) return false;
      return true;
    });

    const rows = [];
    visibleProjs.forEach(proj => {
      const doc = getGanttDocForProject(proj.id);
      if (!doc || !Array.isArray(doc.tasks) || doc.tasks.length === 0) return;
      const sched = G.cpm.scheduleGantt(doc, { db });
      const leafTasks = sched.tasks.filter(t => !t.isSummary);
      if (leafTasks.length === 0) return;

      const upcomingMs = sched.tasks
        .filter(t => t.isMilestone && !t.isCompleted)
        .sort((a, b) => String(a.finish || '').localeCompare(String(b.finish || '')))[0] || null;

      const slipDays = (sched.hasBaseline && typeof sched.baselineSlipDays === 'number') ? sched.baselineSlipDays : 0;
      let status = 'ok';
      if (sched.overdueCount > 0 || slipDays > 0) status = 'attention';
      else if (sched.criticalCount > 0 && sched.overallPercent < 100) status = 'tight';

      rows.push({
        proj,
        taskCount: leafTasks.length,
        milestoneCount: sched.milestoneCount,
        overallPercent: sched.overallPercent,
        projectStart: sched.projectStart,
        projectFinish: sched.projectFinish,
        criticalCount: sched.criticalCount,
        overdueCount: sched.overdueCount || 0,
        hasBaseline: Boolean(sched.hasBaseline),
        baselineSlipDays: sched.baselineSlipDays,
        nextMilestone: upcomingMs ? { title: upcomingMs.name, date: upcomingMs.finish, isCritical: upcomingMs.isCritical } : null,
        status,
      });
    });

    const rank = (r) => (r.status === 'attention' ? 0 : (r.status === 'tight' ? 1 : 2));
    rows.sort((a, b) => (rank(a) - rank(b)) || ((b.overdueCount - a.overdueCount)) || (((b.baselineSlipDays || 0) - (a.baselineSlipDays || 0))));
    return rows;
  }

  function renderHealthGanttRollup() {
    if (typeof document === 'undefined' || typeof getActiveDB !== 'function') return;
    const existing = document.getElementById('ppHealthGanttRollupCard');
    if (G.core && typeof G.core.isGanttModuleEnabled === 'function' && !G.core.isGanttModuleEnabled()) {
      if (existing) existing.remove();
      return;
    }
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) {
      if (existing) existing.remove();
      return;
    }

    const mountHost = document.getElementById('healthMountGanttRollup');
    const anchor = document.getElementById('healthHeatmapCard')
      || document.getElementById('healthCapacityHeatmap')
      || document.getElementById('ppHealthPbsLeadCard')
      || document.getElementById('ppHealthParetoCard');
    const anchorCard = anchor
      ? ((anchor.id === 'healthHeatmapCard' || anchor.id === 'ppHealthPbsLeadCard' || anchor.id === 'ppHealthParetoCard')
        ? anchor
        : (anchor.closest('div.bg-white, section') || anchor.parentElement))
      : null;
    if (!mountHost && (!anchorCard || !anchorCard.parentElement)) return;

    injectStyles();
    let card = existing;
    if (!card) {
      card = document.createElement('div');
      card.id = 'ppHealthGanttRollupCard';
      card.className = 'bg-white rounded-2xl border border-slate-200 p-4 md:p-5 shadow-xs space-y-3';
      if (mountHost && typeof mountHost.appendChild === 'function') mountHost.appendChild(card);
      else if (anchorCard && typeof anchorCard.insertAdjacentElement === 'function') anchorCard.insertAdjacentElement('afterend', card);
      else if (anchorCard && anchorCard.parentElement && anchorCard.parentElement.appendChild) anchorCard.parentElement.appendChild(card);
    } else if (mountHost && card.parentElement !== mountHost && typeof mountHost.appendChild === 'function') {
      mountHost.appendChild(card);
    }
    if (card.classList) {
      const hideCard = typeof ui !== 'undefined' && ui && ui.healthSubTab && ui.healthSubTab !== 'delivery';
      card.classList.toggle('hidden', Boolean(hideCard));
    }

    const db = getActiveDB();
    const allRows = collectGanttHealthRows(db);
    const attentionRows = allRows.filter(r => r.status === 'attention');
    const shownRows = state.filter === 'attention' ? attentionRows : allRows;

    const totalOverdue = allRows.reduce((s, r) => s + r.overdueCount, 0);
    const totalCritical = allRows.reduce((s, r) => s + r.criticalCount, 0);
    const worstSlip = allRows.reduce((m, r) => (typeof r.baselineSlipDays === 'number' && r.baselineSlipDays > m ? r.baselineSlipDays : m), 0);

    const chips = [
      ['all', `All Scheduled (${allRows.length})`],
      ['attention', `Needs Attention (${attentionRows.length})`],
    ].map(([k, lbl]) => `<button type="button" class="pp-hg-chip ${state.filter === k ? 'is-active' : ''}" data-hg-filter="${k}">${lbl}</button>`).join('');

    const kpisHtml = allRows.length ? `
      <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Scheduled Projects</div>
          <div class="text-base font-extrabold text-teal-600 tabular-nums mt-0.5">${allRows.length}</div>
          <div class="text-[11px] text-slate-500">With active Gantt plans</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Overdue Tasks</div>
          <div class="text-base font-extrabold ${totalOverdue > 0 ? 'text-rose-600' : 'text-emerald-600'} tabular-nums mt-0.5">${totalOverdue}</div>
          <div class="text-[11px] text-slate-500">Incomplete past finish date</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Critical Tasks</div>
          <div class="text-base font-extrabold text-indigo-600 tabular-nums mt-0.5">${totalCritical}</div>
          <div class="text-[11px] text-slate-500">Zero-float active chain</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Max Baseline Slip</div>
          <div class="text-base font-extrabold ${worstSlip > 0 ? 'text-rose-600' : 'text-slate-900'} tabular-nums mt-0.5">${worstSlip > 0 ? `+${worstSlip}d` : 'On track'}</div>
          <div class="text-[11px] text-slate-500">Across baselined schedules</div>
        </div>
      </div>` : '';

    const canOpenGantt = typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data');
    const trHtml = shownRows.map(r => {
      const badgeCls = r.status === 'attention' ? 'pp-hg-badge-risk' : (r.status === 'tight' ? 'pp-hg-badge-tight' : 'pp-hg-badge-ok');
      const statusLabel = r.status === 'attention'
        ? `${r.overdueCount > 0 ? `${r.overdueCount} overdue` : ''}${r.overdueCount > 0 && r.baselineSlipDays > 0 ? ' · ' : ''}${r.baselineSlipDays > 0 ? `+${r.baselineSlipDays}d slip` : ''}`
        : (r.status === 'tight' ? `${r.criticalCount} critical` : 'On Track');
      const projLabel = esc(r.proj.code ? `[${r.proj.code}] ${r.proj.name}` : r.proj.name);
      const projCell = canOpenGantt
        ? `<button type="button" class="font-bold text-teal-700 hover:underline text-left" data-hg-open-gantt="${esc(r.proj.id)}">${projLabel}</button>`
        : `<span class="font-bold text-slate-700">${projLabel}</span>`;
      const slipCell = r.hasBaseline && typeof r.baselineSlipDays === 'number'
        ? (r.baselineSlipDays > 0 ? `<span class="text-rose-600 font-bold">+${r.baselineSlipDays}d</span>` : (r.baselineSlipDays < 0 ? `<span class="text-emerald-600 font-bold">${r.baselineSlipDays}d</span>` : '0d'))
        : '<span class="text-slate-400">&mdash;</span>';
      const nextMsCell = r.nextMilestone
        ? `${esc(r.nextMilestone.title)} <span class="text-slate-400 tabular-nums">(${esc(r.nextMilestone.date)})</span>`
        : '<span class="text-slate-400">All gates complete</span>';

      return `
        <tr class="border-b border-slate-100">
          <td class="px-3 py-1.5 whitespace-nowrap">${projCell}</td>
          <td class="px-3 py-1.5 text-center tabular-nums font-bold">${r.overallPercent}%</td>
          <td class="px-3 py-1.5 text-center tabular-nums whitespace-nowrap">${esc(r.projectFinish)}</td>
          <td class="px-3 py-1.5 text-center tabular-nums">${r.criticalCount}</td>
          <td class="px-3 py-1.5 text-center tabular-nums">${r.overdueCount}</td>
          <td class="px-3 py-1.5 text-center tabular-nums">${slipCell}</td>
          <td class="px-3 py-1.5">${nextMsCell}</td>
          <td class="px-3 py-1.5 text-center whitespace-nowrap"><span class="${badgeCls}">${esc(statusLabel)}</span></td>
        </tr>`;
    }).join('');

    const masterGanttModel = typeof globalThis.ppBuildMasterPortfolioGanttModel === 'function'
      ? globalThis.ppBuildMasterPortfolioGanttModel(db)
      : null;
    const masterGanttHtml = (masterGanttModel && masterGanttModel.projects.length > 0 && typeof globalThis.ppBuildMasterPortfolioGanttSvg === 'function')
      ? `<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 overflow-x-auto">
           <div class="flex items-center justify-between gap-2 mb-1.5">
             <span class="text-[11px] font-bold uppercase tracking-wider text-slate-600">Portfolio Master Gantt (${masterGanttModel.projects.length} scheduled)</span>
             <span class="text-[10px] text-slate-400">Click any project bar to open its interactive Gantt</span>
           </div>
           ${globalThis.ppBuildMasterPortfolioGanttSvg(masterGanttModel)}
         </div>`
      : '';

    const bodyHtml = shownRows.length ? `
      ${kpisHtml}
      ${masterGanttHtml}
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left">
          <caption class="sr-only">Cross-project Gantt schedule health summary</caption>
          <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th scope="col" class="px-3 py-2">Project</th>
              <th scope="col" class="px-3 py-2 text-center">% Done</th>
              <th scope="col" class="px-3 py-2 text-center">Finish</th>
              <th scope="col" class="px-3 py-2 text-center">Critical</th>
              <th scope="col" class="px-3 py-2 text-center">Overdue</th>
              <th scope="col" class="px-3 py-2 text-center">vs Base</th>
              <th scope="col" class="px-3 py-2">Next Milestone</th>
              <th scope="col" class="px-3 py-2 text-center">Status</th>
            </tr>
          </thead>
          <tbody>${trHtml}</tbody>
        </table>
      </div>` : `${kpisHtml}<p class="text-xs text-slate-400 py-4 text-center">${allRows.length ? 'No Gantt schedules currently need attention.' : 'No cached or active per-project Gantt schedules yet. Open Gantt on any project in Projects &rarr; Portfolio.'}</p>`;

    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">Gantt Schedule Health Rollup</h3>
          <p class="text-[11px] text-slate-500">Live progress, critical path load, overdue tasks, baseline slip &amp; next milestone across scheduled projects.</p>
        </div>
        <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Gantt health filter">
          ${typeof globalThis.ppOpenGanttRoadmapGapModal === 'function' ? `<button type="button" class="pp-hg-chip" data-hg-loading-check="1" title="Audit Gantt schedule weeks vs Roadmap FTE allocations">Loading Check</button>` : ''}
          ${chips}
        </div>
      </div>
      ${bodyHtml}
    `;

    if (!card.__ppWired) {
      card.__ppWired = true;
      card.addEventListener('click', (e) => {
        const fBtn = e.target && e.target.closest ? e.target.closest('button[data-hg-filter]') : null;
        if (fBtn) {
          state.filter = fBtn.getAttribute('data-hg-filter');
          renderHealthGanttRollup();
          return;
        }
        const lcBtn = e.target && e.target.closest ? e.target.closest('button[data-hg-loading-check]') : null;
        if (lcBtn && typeof globalThis.ppOpenGanttRoadmapGapModal === 'function') {
          globalThis.ppOpenGanttRoadmapGapModal('');
          return;
        }
        const gBtn = e.target && e.target.closest ? e.target.closest('[data-hg-open-gantt]') : null;
        if (gBtn && typeof openProjectGanttModal === 'function') {
          if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) return;
          openProjectGanttModal(gBtn.getAttribute('data-hg-open-gantt'));
        }
      });
    }
    if (typeof syncHealthSubTabVisibility === 'function') syncHealthSubTabVisibility();
  }

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try { renderHealthGanttRollup(); } catch (_e) {}
      return res;
    };
  }

  G.health = {
    collectGanttHealthRows,
    renderHealthGanttRollup,
  };
  if (typeof globalThis !== 'undefined' && globalThis.__ppGanttTestApi) {
    globalThis.__ppGanttTestApi.health = G.health;
  }
  globalThis.ppRenderHealthGanttRollup = renderHealthGanttRollup;
})();

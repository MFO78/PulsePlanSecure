    /* ============================================================================
     * 6. TOUCH-READY HEALTH DASHBOARD & MOD 2 SNAPSHOT COMPARISON ENGINE
     * ============================================================================ */

    let _lastHealthChartStats = [];

    function selectHealthChartBar(idx) {
      ui.selectedChartPeriodIdx = idx;
      const chartBox = document.getElementById('healthSvgChart');
      if (chartBox && typeof chartBox.querySelectorAll === 'function') {
        chartBox.querySelectorAll('[data-hc-bar-idx]').forEach(el => {
          const active = Number(el.getAttribute('data-hc-bar-idx')) === Number(idx);
          el.classList.toggle('is-selected', active);
          el.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }
      const readout = document.getElementById('healthChartReadout');
      const s = _lastHealthChartStats[idx];
      if (!readout || !s) return;
      const db = getActiveDB();
      const overT = db.settings.overThreshold || 100;
      const warnT = db.settings.warnThreshold || 85;
      const statusTxt = s.pct > overT ? 'Overallocated' : s.pct >= warnT ? 'High Load' : 'Healthy';
      const statusCls = s.pct > overT ? 'text-rose-600' : s.pct >= warnT ? 'text-amber-700' : 'text-emerald-700';
      readout.classList.remove('hidden');
      const oppAccent = typeof getOppositeWorkspaceAccentPalette === 'function'
        ? getOppositeWorkspaceAccentPalette()
        : { primaryDark: '#0f766e', primaryLight: '#14b8a6' };
      const pipeNote = s.tentativeDisp > 0.005
        ? ` <span class="font-semibold" style="color:${ui.darkMode ? oppAccent.primaryLight : oppAccent.primaryDark}">(Committed ${formatValue(s.committedDisp)} + Pipeline ${formatValue(s.tentativeDisp)})</span>`
        : '';
      readout.innerHTML = `
        <span class="min-w-0 break-words"><strong>${escapeHtml(s.label)}</strong>: Allocated ${formatValue(s.allocDisp)} / Cap ${formatValue(s.capDisp)}${pipeNote}</span>
        <span class="font-extrabold shrink-0 ${statusCls}">${s.pct}% (${statusTxt})</span>`;
      triggerHaptic(6);
    }

    function switchHealthSubTab(subTab) {
      const prev = ui.healthSubTab;
      const next = ['command', 'capacity', 'delivery', 'budget', 'evolution'].includes(subTab) ? subTab : 'command';
      ui.healthSubTab = next;
      if (next !== 'command' && typeof ppToggleExecCommandHud === 'function') {
        ppToggleExecCommandHud(false);
      }
      if (prev !== next && typeof ppHealthClearSessionCheckedTasks === 'function') {
        ppHealthClearSessionCheckedTasks(true);
      }
      persistUIPrefs();
      syncHealthSubTabVisibility();
      if (next === 'command' && typeof ppRenderExecutiveCommand === 'function') {
        ppRenderExecutiveCommand();
      }
    }

    function syncHealthSubTabVisibility() {
      const hasFinance = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
      const budgetBtn = document.getElementById('healthSubnav-budget');
      if (budgetBtn) budgetBtn.classList.toggle('hidden', !hasFinance);

      if (!['command', 'capacity', 'delivery', 'budget', 'evolution'].includes(ui.healthSubTab)) ui.healthSubTab = 'command';
      if (!hasFinance && ui.healthSubTab === 'budget') ui.healthSubTab = 'command';
      const active = ui.healthSubTab;

      ['command', 'capacity', 'delivery', 'budget', 'evolution'].forEach(key => {
        const btn = document.getElementById(`healthSubnav-${key}`);
        if (!btn) return;
        const isActive = key === active;
        btn.setAttribute('aria-selected', String(isActive));
        btn.setAttribute('tabindex', isActive ? '0' : '-1');
        btn.className = isActive
          ? 'pp-health-subtab-btn px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs leading-tight font-bold bg-indigo-600 text-white transition text-center'
          : 'pp-health-subtab-btn px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs leading-tight font-semibold text-slate-600 hover:text-slate-900 transition text-center';
      });

      const toggleId = (id, show) => {
        const el = document.getElementById(id);
        if (el && el.classList && typeof el.classList.toggle === 'function') el.classList.toggle('hidden', !show);
      };
      toggleId('ppHealthCtrlBar', active !== 'command');
      toggleId('healthMountCommand', active === 'command');

      toggleId('healthKpis', active === 'capacity');
      toggleId('healthMountTasks', active === 'capacity');
      toggleId('ppHealthTasksCard', active === 'capacity');
      toggleId('healthChartsGrid', active === 'capacity');
      toggleId('healthHeatmapCard', active === 'capacity');

      toggleId('healthMountDelivery', active === 'delivery');
      toggleId('ppHealthGanttRollupCard', active === 'delivery');
      toggleId('ppHealthPbsLeadCard', active === 'delivery');
      if (active === 'delivery') {
        const gCard = document.getElementById('ppHealthGanttRollupCard');
        const pCard = document.getElementById('ppHealthPbsLeadCard');
        const hasVisibleCard = Boolean(
          (gCard && gCard.classList && !gCard.classList.contains('hidden') && gCard.innerHTML && gCard.innerHTML.trim()) ||
          (pCard && pCard.classList && !pCard.classList.contains('hidden') && pCard.innerHTML && pCard.innerHTML.trim())
        );
        toggleId('healthDeliveryEmptyHint', !hasVisibleCard);
      } else {
        toggleId('healthDeliveryEmptyHint', false);
      }

      toggleId('healthMountBudget', active === 'budget');
      toggleId('ppHealthBurnBudgetFrame', active === 'budget');
      toggleId('ppHealthParetoCard', active === 'budget');

      toggleId('snapshotsManagerCard', active === 'evolution');
      toggleId('healthEvolutionCard', active === 'evolution');
      toggleId('healthChangeLogCard', active === 'evolution');
    }

    function renderHealthDashboard() {
      const db = getActiveDB();
      const healthUnit = typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : (ui.healthTimeUnit === 'month' ? 'month' : 'week');
      const periods = typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : getVisiblePeriods();
      const curPeriodKey = healthUnit === 'month' ? getCurrentMonthKey() : getCurrentWeekKey();
      const accent = typeof getWorkspaceAccentPalette === 'function'
        ? getWorkspaceAccentPalette()
        : { name: 'indigo', primary: '#4f46e5', primaryLight: '#6366f1', primaryDark: '#4338ca', rgb: [79, 70, 229] };
      const oppAccent = typeof getOppositeWorkspaceAccentPalette === 'function'
        ? getOppositeWorkspaceAccentPalette()
        : (accent.name === 'teal'
            ? { name: 'indigo', primary: '#4f46e5', primaryLight: '#6366f1', primaryDark: '#4338ca', rgb: [79, 70, 229] }
            : { name: 'teal', primary: '#0d9488', primaryLight: '#14b8a6', primaryDark: '#0f766e', rgb: [13, 148, 136] });
      const legNowEl = document.getElementById('healthLegendNowDot');
      if (legNowEl && legNowEl.style) legNowEl.style.backgroundColor = accent.primary;
      const legPipeEl = document.getElementById('healthLegendPipeDot');
      if (legPipeEl && legPipeEl.style) {
        legPipeEl.style.backgroundColor = oppAccent.primaryLight;
        legPipeEl.style.borderColor = oppAccent.primaryDark;
      }
      const warnT = db.settings.warnThreshold || 85;
      const overT = db.settings.overThreshold || 100;
      const visibleDepts = db.departments.filter(d => ui.filterDept === 'all' || d.id === ui.filterDept);

      let totalAllocFte = 0, totalCapFte = 0, overSlots = 0, highSlots = 0;
      const stats = periods.map(pk => {
        let a = 0, comm = 0, tent = 0, c = 0;
        visibleDepts.forEach(d => {
          const split = getDeptCommittedVsTentativeFte(d.id, pk, healthUnit, db);
          const dc = getDeptCapacityForPeriod(d.id, pk, healthUnit, db).avgFte;
          comm += split.committed;
          tent += split.tentative;
          a += split.total;
          c += dc;
          const dpct = dc > 0 ? Math.round((split.total / dc) * 100) : (split.total > 0 ? 999 : 0);
          if (dpct > overT) overSlots++;
          else if (dpct >= warnT) highSlots++;
        });
        totalAllocFte += a; totalCapFte += c;
        const pct = c > 0 ? Math.round((a / c) * 100) : (a > 0 ? 999 : 0);
        return {
          pk,
          isCurrent: pk === curPeriodKey,
          label: formatPeriodHeader(pk, healthUnit).title,
          allocDisp: fteToDisplayValue(a, pk, healthUnit),
          committedDisp: fteToDisplayValue(comm, pk, healthUnit),
          tentativeDisp: fteToDisplayValue(tent, pk, healthUnit),
          capDisp: fteToDisplayValue(c, pk, healthUnit),
          pct,
        };
      });
      _lastHealthChartStats = stats;

      const avgPct = totalCapFte > 0 ? Math.round((totalAllocFte / totalCapFte) * 100) : (totalAllocFte > 0 ? 999 : 0);
      const visibleMilestones = (db.milestones || []).filter(m => {
        if (ui.filterProj !== 'all' && m.projectId !== ui.filterProj) return false;
        if (ui.filterDept !== 'all' && m.deptId && m.deptId !== ui.filterDept) return false;
        return true;
      });
      const slippedMs = visibleMilestones.filter(m => getMilestoneDriftDays(m) > 0 && m.status !== 'Completed').length;
      const activeProjs = db.projects.filter(p => {
        if (!p || isNonFteProject(p)) return false;
        if (ui.filterProj !== 'all') return p.id === ui.filterProj;
        return !p.archived && isProjectIncludedInPlan(p);
      });
      const deptIdSet = ui.filterDept !== 'all' ? new Set(visibleDepts.map(d => d.id)) : null;
      const getScopedProjDays = (projId) => {
        if (!deptIdSet) return getProjectTotalPlannedDays(projId, db);
        const dpw = Number(db?.settings?.daysPerWeek) || 5;
        let days = 0;
        Object.entries(db?.allocations || {}).forEach(([key, fte]) => {
          const parts = key.split('::');
          if (parts[1] === projId && deptIdSet.has(parts[0])) days += (Number(fte) || 0) * dpw;
        });
        return Math.round(days * 10) / 10;
      };
      const getScopedProjCost = (projId) => {
        if (!deptIdSet) return getProjectTotalPlannedCost(projId, db);
        const dpw = Number(db?.settings?.daysPerWeek) || 5;
        const rateByDept = new Map(visibleDepts.map(d => [d.id, typeof getEffectiveDeptDayRate === 'function' ? getEffectiveDeptDayRate(d, db) : (Number(d.dayRate) || Number(db?.settings?.defaultDayRate) || 0)]));
        let cost = 0;
        Object.entries(db?.allocations || {}).forEach(([key, fte]) => {
          const parts = key.split('::');
          if (parts[1] === projId && deptIdSet.has(parts[0])) {
            const rate = rateByDept.get(parts[0]) || 0;
            if (rate > 0) cost += (Number(fte) || 0) * dpw * rate;
          }
        });
        return Math.round(cost);
      };
      const budgetedProjs = activeProjs.filter(p => (Number(p.budgetDays) || 0) > 0);
      const overBudgetCount = budgetedProjs.filter(p => getScopedProjDays(p.id) > Number(p.budgetDays)).length;
      const hasRates = hasAnyDayRates(db);
      const totalPortfolioCost = hasRates ? activeProjs.reduce((acc, p) => acc + getScopedProjCost(p.id), 0) : 0;
      const costBudgetProjs = activeProjs.filter(p => (Number(p.budgetCost) || 0) > 0);
      const overCostCount = hasRates ? costBudgetProjs.filter(p => getScopedProjCost(p.id) > Number(p.budgetCost)).length : 0;

      let kpi4Html = '';
      if (hasRates && totalPortfolioCost > 0) {
        kpi4Html = `
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400">Planned Cost</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 tabular-nums ${overCostCount > 0 ? 'text-rose-600' : 'text-indigo-600'}">${formatCurrency(totalPortfolioCost, db)}</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">${costBudgetProjs.length > 0 ? (overCostCount > 0 ? `${overCostCount}/${costBudgetProjs.length} over cost budget` : `${costBudgetProjs.length} cost budgets OK`) : `${budgetedProjs.length > 0 ? `${budgetedProjs.length - overBudgetCount}/${budgetedProjs.length} day budgets OK` : `${db.snapshots.length} snapshots`}`}</div>`;
      } else if (budgetedProjs.length > 0) {
        kpi4Html = `
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400">Project Budgets</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 ${overBudgetCount > 0 ? 'text-rose-600' : 'text-emerald-600'}">${budgetedProjs.length - overBudgetCount} / ${budgetedProjs.length}</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">${overBudgetCount > 0 ? `${overBudgetCount} over budget` : 'All within budget'} &bull; ${db.snapshots.length} snaps</div>`;
      } else {
        kpi4Html = `
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400">Plan Evolution</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 text-indigo-600">${db.changeLog.length}</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">${db.snapshots.length} saved snapshots</div>`;
      }

      const healthKpisEl = document.getElementById('healthKpis');
      if (typeof globalThis.ppEnsurePeriodShardsForPeriods === 'function' && !ui.demoMode && !ui.whatIfMode) {
        globalThis.ppEnsurePeriodShardsForPeriods(periods, healthUnit);
      }
      if (healthKpisEl) healthKpisEl.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 md:p-4 shadow-xs min-w-0 break-words">
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-tight">Avg Org Utilisation</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 ${avgPct > overT ? 'text-rose-600' : avgPct >= warnT ? 'text-amber-600' : 'text-emerald-600'}">${avgPct}%</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">Across ${periods.length} ${healthUnit}${periods.length === 1 ? '' : 's'}${!ui.includeTentative ? ' (Comm. only)' : ''}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 md:p-4 shadow-xs min-w-0 break-words">
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-tight">Bottleneck Slots</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 ${overSlots > 0 ? 'text-rose-600' : 'text-slate-900'}">${overSlots}</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">${highSlots} high-load (&ge;${warnT}%)</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 md:p-4 shadow-xs min-w-0 break-words">
          <div class="text-[10px] md:text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-tight">Milestones Health</div>
          <div class="text-xl md:text-2xl font-extrabold mt-1 ${slippedMs > 0 ? 'text-amber-600' : 'text-emerald-600'}">${visibleMilestones.length - slippedMs} / ${visibleMilestones.length}</div>
          <div class="text-[11px] text-slate-500 mt-1 leading-snug">${slippedMs} slipped vs. base</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 md:p-4 shadow-xs min-w-0 break-words">
          ${kpi4Html}
        </div>`;

      // Interactive Touch-Tappable Crisp HTML/CSS Chart (aligned with Open WIP / Portfolio Master Gantt / Say-Do Trend)
      const chartBox = document.getElementById('healthSvgChart');
      const readoutEl = document.getElementById('healthChartReadout');
      if (chartBox) {
      if (stats.length === 0) {
        chartBox.innerHTML = '<p class="text-xs text-slate-400 py-8 text-center">No periods to chart.</p>';
        if (readoutEl) readoutEl.classList.add('hidden');
      } else {
        const maxVal = Math.max(1, ...stats.map(s => Math.max(s.allocDisp, s.capDisp))) * 1.15;
        const pctOfMax = v => Math.max(0, Math.min(100, (v / maxVal) * 100));
        const capStroke = ui.darkMode ? '#f8fafc' : '#0f172a';
        const nonCurCommFill = ui.darkMode ? '#94a3b8' : '#64748b';
        const minWStyle = stats.length > 6 ? ` style="min-width:${stats.length * 56}px"` : '';
        const gridColsStyle = `grid-template-columns:repeat(${stats.length},minmax(0,1fr));`;

        let yTicksHtml = '';
        let gridLinesHtml = '';
        for (let i = 0; i <= 4; i++) {
          const val = (maxVal / 4) * i;
          const topPct = 100 - (i * 25);
          yTicksHtml += `<span style="top:${topPct}%">${escapeHtml(formatValue(val, ui.manpowerUnit, false))}</span>`;
          if (i > 0) gridLinesHtml += `<div class="pp-hc-gridline" style="top:${topPct}%"></div>`;
        }

        const capPts = [];
        const capDotsHtml = [];
        const colsHtml = stats.map((s, idx) => {
          const isOver = s.pct > overT;
          const commOver = s.capDisp > 0 && (s.committedDisp / s.capDisp) * 100 > overT;
          const isCur = Boolean(s.isCurrent);
          const hCommPct = pctOfMax(s.committedDisp);
          const hAllocPct = pctOfMax(s.allocDisp);
          const hTentPct = Math.max(0, hAllocPct - hCommPct);
          const hCapPct = pctOfMax(s.capDisp);
          const commIsRed = commOver || (isOver && hTentPct < 0.3);
          const fillComm = commIsRed ? '#f43f5e' : (isCur ? accent.primary : nonCurCommFill);
          const commRing = (isCur && commIsRed) ? `box-shadow:0 0 0 2px ${accent.primary};` : '';
          const fillTent = isOver ? '#fb7185' : oppAccent.primaryLight;
          const tentBorder = isOver ? '#e11d48' : oppAccent.primaryDark;
          const isSel = Number(ui.selectedChartPeriodIdx) === idx;

          const cxPct = ((idx + 0.5) / stats.length) * 100;
          capPts.push(`${(cxPct * 10).toFixed(1)},${(100 - hCapPct).toFixed(2)}`);
          capDotsHtml.push(`<span class="pp-hc-dot" style="left:${cxPct.toFixed(2)}%;bottom:${hCapPct.toFixed(2)}%;border-color:${capStroke};"></span>`);

          const curTag = isCur ? ' (Current)' : '';
          const titleTxt = s.tentativeDisp > 0.005
            ? `${escapeHtml(s.label)}${curTag}: Committed ${formatValue(s.committedDisp)} + Pipeline ${formatValue(s.tentativeDisp)} = ${formatValue(s.allocDisp)} / Cap ${formatValue(s.capDisp)} (${s.pct}%)`
            : `${escapeHtml(s.label)}${curTag}: Allocated ${formatValue(s.allocDisp)} / Capacity ${formatValue(s.capDisp)} (${s.pct}%)`;

          const lblBottomPct = Math.min(98, Math.max(hAllocPct, hCapPct));
          const lblColorCls = isOver ? 'text-rose-500 dark:text-rose-400' : '';
          const tentSeg = hTentPct > 0.3
            ? `<div class="pp-hc-bar-seg" style="height:${hTentPct.toFixed(2)}%;background:${fillTent};border:1px dashed ${tentBorder};border-bottom:0;border-radius:4px 4px 0 0;opacity:.9;"></div>`
            : '';
          const commSeg = hCommPct > 0.1
            ? `<div class="pp-hc-bar-seg" style="height:${hCommPct.toFixed(2)}%;background:${fillComm};${commRing}border-radius:${hTentPct > 0.3 ? '0' : '4px 4px 0 0'};opacity:${isCur ? '.98' : '.86'};"></div>`
            : '';

          return `
            <button type="button" data-hc-bar-idx="${idx}" aria-pressed="${isSel ? 'true' : 'false'}"
              aria-label="${escapeHtml(s.label)}${curTag}: ${formatValue(s.allocDisp)} of ${formatValue(s.capDisp)} (${s.pct}%)"
              title="${titleTxt}" onclick="selectHealthChartBar(${idx})"
              class="pp-hc-col is-clickable${isCur ? ' is-current-period' : ''}${isSel ? ' is-selected' : ''}">
              <span class="pp-hc-bar-pct ${lblColorCls}" style="bottom:calc(${lblBottomPct.toFixed(2)}% + 5px);">${s.pct}%</span>
              <span class="pp-hc-bar-stack">${tentSeg}${commSeg}</span>
            </button>`;
        }).join('');

        const capLineSvg = `<svg class="pp-hc-line-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${capStroke}" stroke-width="2" stroke-dasharray="6,4" vector-effect="non-scaling-stroke" points="${capPts.join(' ')}" /></svg>`;
        const xAxisHtml = stats.map(s => s.isCurrent
          ? `<span class="pp-hc-xlbl is-current-period" title="${escapeHtml(s.label)} (Current)">${escapeHtml(s.label)}<span class="pp-hc-now-pill">Now</span></span>`
          : `<span class="pp-hc-xlbl" title="${escapeHtml(s.label)}">${escapeHtml(s.label)}</span>`).join('');

        chartBox.innerHTML = `
          <div class="pp-hc-surface" role="region" aria-label="Organisation load versus variable capacity chart">
            <div class="pp-hc-chart"${minWStyle}>
              <div class="pp-hc-plot-row">
                <div class="pp-hc-yaxis" aria-hidden="true">${yTicksHtml}</div>
                <div class="pp-hc-plot" style="${gridColsStyle}">
                  ${gridLinesHtml}
                  ${colsHtml}
                  ${capLineSvg}
                  ${capDotsHtml.join('')}
                </div>
              </div>
              <div class="pp-hc-xaxis" style="${gridColsStyle}">${xAxisHtml}</div>
            </div>
          </div>`;

        if (ui.selectedChartPeriodIdx >= 0 && ui.selectedChartPeriodIdx < stats.length) {
          selectHealthChartBar(ui.selectedChartPeriodIdx);
        } else if (readoutEl) {
          readoutEl.classList.add('hidden');
        }
      }
      }

      // Per-Department Health Bars
      const deptList = document.getElementById('deptHealthList');
      if (deptList) {
      if (visibleDepts.length === 0) {
        const canSetup = typeof ppCanAccessTab !== 'function' || ppCanAccessTab('data');
        deptList.innerHTML = `<div class="text-xs text-slate-500 space-y-2 py-2"><p>No departments configured yet.</p>${canSetup ? '<button type="button" onclick="switchTab(\'data\')" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold transition">Open Setup &rarr;</button>' : ''}</div>`;
      } else {
        deptList.innerHTML = visibleDepts.map(d => {
          let sumA = 0, sumC = 0, peakPct = 0;
          periods.forEach(pk => {
            const a = getDeptTotalAllocatedFte(d.id, pk, healthUnit, db);
            const c = getDeptCapacityForPeriod(d.id, pk, healthUnit, db).avgFte;
            sumA += a; sumC += c;
            const p = c > 0 ? Math.round((a / c) * 100) : (a > 0 ? 999 : 0);
            if (p > peakPct) peakPct = p;
          });
          const avg = sumC > 0 ? Math.round((sumA / sumC) * 100) : (sumA > 0 ? 999 : 0);
          const barCls = peakPct > overT ? 'bg-rose-500' : avg >= warnT ? 'bg-amber-500' : 'bg-emerald-500';
          return `
            <div class="space-y-1">
              <div class="flex items-center justify-between gap-2 text-xs min-w-0">
                <span class="font-semibold text-slate-800 flex items-center gap-1.5 min-w-0 truncate">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${d.color}" aria-hidden="true"></span>
                  <span class="truncate">${escapeHtml(d.name)}</span>
                </span>
                <span class="text-[11px] font-bold tabular-nums text-slate-600 shrink-0">Avg ${avg}% <span class="text-slate-400">|</span> Peak <span class="${peakPct > overT ? 'text-rose-600' : ''}">${peakPct}%</span></span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                <div class="h-full ${barCls} rounded-full" style="width:${Math.min(100, avg)}%"></div>
              </div>
            </div>`;
        }).join('');
      }
      }

      // Render Department x Period Capacity Heatmap
      const heatmapEl = document.getElementById('healthCapacityHeatmap');
      if (heatmapEl) {
        if (visibleDepts.length === 0 || periods.length === 0) {
          heatmapEl.innerHTML = '<p class="text-xs text-slate-400 py-4 text-center">No departments or periods to display.</p>';
        } else {
          const thCells = periods.map(pk => {
            const h = formatPeriodHeader(pk, healthUnit);
            const isCur = pk === curPeriodKey;
            return `<th scope="col" class="px-2 py-2 text-center font-bold text-[11px] ${isCur ? 'heatmap-now-th' : 'text-slate-600'} border-b border-slate-200 whitespace-nowrap">${escapeHtml(h.shortTitle)}${isCur ? '<span class="pp-hc-now-pill">Now</span>' : ''}</th>`;
          }).join('');
          const heatRows = visibleDepts.map(d => {
            const tds = periods.map(pk => {
              const isCur = pk === curPeriodKey;
              const a = getDeptTotalAllocatedFte(d.id, pk, healthUnit, db);
              const cObj = getDeptCapacityForPeriod(d.id, pk, healthUnit, db);
              const c = cObj.avgFte;
              const pct = c > 0 ? Math.round((a / c) * 100) : (a > 0 ? 999 : 0);
              const aStr = formatValue(fteToDisplayValue(a, pk, healthUnit));
              const cStr = formatValue(fteToDisplayValue(c, pk, healthUnit));
              let cellCls = 'heatmap-empty';
              if (pct > overT) cellCls = 'heatmap-over font-extrabold';
              else if (pct >= warnT) cellCls = 'heatmap-warn font-bold';
              else if (pct > 0) cellCls = 'heatmap-ok font-bold';
              return `
                <td class="p-1 text-center border-b border-slate-100${isCur ? ' heatmap-now-col' : ''}">
                  <button type="button" onclick="jumpToMatrixCell('${d.id}', '${pk}')"
                    title="${escapeHtml(d.name)} — ${escapeHtml(formatPeriodHeader(pk, healthUnit).title)}${isCur ? ' (Current)' : ''}: ${aStr} / ${cStr} (${pct > 990 ? '>100%' : pct + '%'}) • Click to open in Roadmap"
                    class="heatmap-cell w-full min-w-[56px] px-2 py-1.5 rounded-lg border text-[11px] tabular-nums cursor-pointer ${cellCls}">
                    ${pct > 990 ? '&infin;' : pct + '%'}
                  </button>
                </td>`;
            }).join('');
            return `
              <tr class="heatmap-row transition">
                <th scope="row" class="px-3 py-1.5 text-left text-xs font-bold text-slate-800 border-b border-slate-100 whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${d.color}" aria-hidden="true"></span>
                    ${escapeHtml(d.name)}
                  </span>
                </th>
                ${tds}
              </tr>`;
          }).join('');
          heatmapEl.innerHTML = `
            <table class="w-full border-collapse text-xs">
              <caption class="sr-only">Department utilisation percentage heatmap by period</caption>
              <thead>
                <tr class="bg-slate-50">
                  <th scope="col" class="px-3 py-2 text-left font-bold text-[11px] text-slate-500 uppercase tracking-wider border-b border-slate-200">Department</th>
                  ${thCells}
                </tr>
              </thead>
              <tbody>${heatRows}</tbody>
            </table>`;
        }
      }

      const isWi = Boolean(ui.whatIfMode && whatIfDB && liveDB);
      const liveOpt = id => isWi ? `<option value="__LIVE__" ${id === '__LIVE__' ? 'selected' : ''}>Live DB (Present Plan)</option>` : '';
      const selA = document.getElementById('compareSnapshotSelect');
      const selB = document.getElementById('compareTargetSelect');
      if (selA) {
        selA.innerHTML = `<option value="">Select Baseline Snapshot...</option>` + liveOpt(ui.compareSnapshotId) +
          db.snapshots.map(s => `<option value="${s.id}" ${ui.compareSnapshotId === s.id ? 'selected' : ''}>${s.pinned ? '📌 ' : ''}${escapeHtml(s.name)} (${new Date(s.createdAt).toLocaleDateString()})</option>`).join('');
      }
      if (selB) {
        selB.innerHTML = `<option value="__CURRENT__" ${ui.compareTargetId === '__CURRENT__' ? 'selected' : ''}>${isWi ? 'What-If Sandbox (Active)' : 'Current Active Plan'}</option>` + liveOpt(ui.compareTargetId) +
          db.snapshots.map(s => `<option value="${s.id}" ${ui.compareTargetId === s.id ? 'selected' : ''}>${s.pinned ? '📌 ' : ''}${escapeHtml(s.name)} (${new Date(s.createdAt).toLocaleDateString()})</option>`).join('');
      }
      const chkChanged = document.getElementById('chkCompareChangedOnly');
      if (chkChanged) chkChanged.checked = Boolean(ui.compareChangedOnly);

      // Weekly Task Execution (Say-Do & Rollover) card (mounts cleanly into #healthMountTasks)
      const prevTasksCard = document.getElementById('ppHealthTasksCard');
      if (prevTasksCard) prevTasksCard.remove();
      const tasksMountEl = document.getElementById('healthMountTasks');
      const kpisEl = document.getElementById('healthKpis');
      if (typeof ppRenderHealthTasksWidget === 'function') {
        const visibleTaskProjs = (db.projects || []).filter(p => p && !p.archived && (ui.filterProj === 'all' || p.id === ui.filterProj) && (ui.includeTentative || !p.tentative));
        const tasksCardHtml = ppRenderHealthTasksWidget(db, periods, visibleDepts, visibleTaskProjs);
        const shardBannerHtml = (typeof globalThis.ppGetMatrixPeriodSplitBannerHtml === 'function' && !ui.demoMode && !ui.whatIfMode)
          ? globalThis.ppGetMatrixPeriodSplitBannerHtml(periods, healthUnit)
          : '';
        const bannerCardHtml = shardBannerHtml
          ? `<div id="ppHealthShardBannerCard" class="p-3 mb-3 rounded-2xl border border-amber-200 bg-amber-50/60 dark:bg-amber-950/25 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold text-amber-900 dark:text-amber-200">Older period data covers part of the selected Health range.</span>
            ${shardBannerHtml}
          </div>`
          : '';
        if (tasksCardHtml) {
          const combinedHtml = bannerCardHtml + tasksCardHtml;
          if (tasksMountEl) tasksMountEl.innerHTML = combinedHtml;
          else if (kpisEl && typeof kpisEl.insertAdjacentHTML === 'function') kpisEl.insertAdjacentHTML('afterend', combinedHtml);
          const mountedTasksCard = document.getElementById('ppHealthTasksCard');
          if (mountedTasksCard && globalThis.ppTableSort && typeof globalThis.ppTableSort.enhanceHealthAndEvolution === 'function') {
            globalThis.ppTableSort.enhanceHealthAndEvolution(mountedTasksCard);
          }
        } else if (bannerCardHtml && tasksMountEl) {
          tasksMountEl.innerHTML = bannerCardHtml;
        } else if (tasksMountEl) {
          tasksMountEl.innerHTML = '';
        }
      }

      if (typeof renderSnapshotsManager === 'function') renderSnapshotsManager(db);
      renderSnapshotComparison();
      renderChangeLog();
      syncHealthSubTabVisibility();
    }

    function collectCurrentPbsDocsSafe() {
      const out = {};
      const P = globalThis.__ppPbsV2;
      const cache = (P && P.core && typeof P.core.getCache === 'function')
        ? P.core.getCache()
        : (P && P.data && typeof P.data.loadCache === 'function' ? P.data.loadCache() : {});
      if (cache && typeof cache === 'object') Object.keys(cache).forEach(pid => { if (cache[pid]) out[pid] = cache[pid]; });
      if (P && P.core && P.core.state?.activeProjectId && P.core.state?.activeDoc) out[P.core.state.activeProjectId] = P.core.state.activeDoc;
      return out;
    }

    function collectCurrentGanttDocsSafe() {
      const out = {};
      const GMod = globalThis.__ppGantt;
      const cache = (GMod && GMod.core && typeof GMod.core.getCache === 'function')
        ? GMod.core.getCache()
        : (GMod && GMod.data && typeof GMod.data.loadCache === 'function' ? GMod.data.loadCache() : {});
      if (cache && typeof cache === 'object') Object.keys(cache).forEach(pid => { if (cache[pid]) out[pid] = cache[pid]; });
      if (GMod && GMod.core && GMod.core.state?.activeProjectId && GMod.core.state?.activeDoc) out[GMod.core.state.activeProjectId] = GMod.core.state.activeDoc;
      return out;
    }

    function collectLiveModuleDocsSafe(mod) {
      const out = {};
      const cache = (mod && mod.core && mod.core.state && mod.core.state.cache)
        || (mod && mod.data && typeof mod.data.loadCache === 'function' ? mod.data.loadCache() : {});
      if (cache && typeof cache === 'object') Object.keys(cache).forEach(pid => { if (cache[pid]) out[pid] = cache[pid]; });
      return out;
    }

    function resolveComparisonState(db, idOrCurrent) {
      if (!idOrCurrent || idOrCurrent === '__CURRENT__') {
        return {
          id: '__CURRENT__',
          label: (ui.whatIfMode && whatIfDB) ? 'What-If Sandbox (Active)' : 'Current Active Plan',
          allocations: db.allocations || {},
          capacityOverrides: db.capacityOverrides || {},
          milestones: db.milestones || [],
          comments: db.comments || {},
          departments: db.departments || [],
          projects: db.projects || [],
          externalCosts: db.externalCosts || [],
          pbsDocs: collectCurrentPbsDocsSafe(),
          ganttDocs: collectCurrentGanttDocsSafe(),
        };
      }
      if (idOrCurrent === '__LIVE__') {
        if (!ui.whatIfMode || !liveDB) return null;
        return {
          id: '__LIVE__',
          label: 'Live DB (Present Plan)',
          allocations: liveDB.allocations || {},
          capacityOverrides: liveDB.capacityOverrides || {},
          milestones: liveDB.milestones || [],
          comments: liveDB.comments || {},
          departments: liveDB.departments || [],
          projects: liveDB.projects || [],
          externalCosts: liveDB.externalCosts || [],
          pbsDocs: collectLiveModuleDocsSafe(globalThis.__ppPbsV2),
          ganttDocs: collectLiveModuleDocsSafe(globalThis.__ppGantt),
        };
      }
      const snap = (db.snapshots || []).find(s => s.id === idOrCurrent);
      if (!snap) return null;
      if (snap.externalFile && typeof window !== 'undefined' && window.ppAuditLogSidecar) {
        const cached = window.ppAuditLogSidecar.getCachedSnapshotPayload?.(snap.id);
        if (cached && cached.db) {
          return {
            id: snap.id,
            label: snap.name,
            createdAt: snap.createdAt,
            allocations: cached.db.allocations || {},
            capacityOverrides: cached.db.capacityOverrides || {},
            milestones: cached.db.milestones || [],
            comments: cached.db.comments || {},
            departments: cached.db.departments || [],
            projects: cached.db.projects || [],
            externalCosts: cached.db.externalCosts || [],
            pbsDocs: cached.pbsDocs || {},
            ganttDocs: cached.ganttDocs || {},
            hasFinanceDecrypted: Boolean(cached.hasFinanceDecrypted),
          };
        }
        if (typeof window.ppAuditLogSidecar.loadExternalSnapshotPayload === 'function') {
          window.ppAuditLogSidecar.loadExternalSnapshotPayload(snap.id).then(loaded => {
            if (loaded && typeof renderSnapshotComparison === 'function') renderSnapshotComparison();
          }).catch(() => {});
        }
        return {
          id: snap.id,
          label: snap.name,
          createdAt: snap.createdAt,
          loadingExternal: true,
          fileName: snap.fileName || '',
          allocations: {},
          capacityOverrides: {},
          milestones: [],
          comments: {},
        };
      }
      return {
        id: snap.id,
        label: snap.name,
        createdAt: snap.createdAt,
        allocations: (snap.data && snap.data.allocations) || {},
        capacityOverrides: (snap.data && snap.data.capacityOverrides) || {},
        milestones: (snap.data && snap.data.milestones) || [],
        comments: (snap.data && snap.data.comments) || {},
      };
    }

    function computeSnapshotDiff(db, stateA, stateB, periods, timeUnit, unit = ui.manpowerUnit) {
      const visibleDepts = db.departments.filter(d => ui.filterDept === 'all' || d.id === ui.filterDept);
      const visibleProjs = getSortedProjects(db).filter(p => ui.filterProj === 'all' || p.id === ui.filterProj);
      const isRateUnit = unit === 'fte';
      const divisor = (isRateUnit && periods.length > 0) ? periods.length : 1;

      const byDeptPeriod = [];
      const capChanges = [];
      const cellChanges = [];
      const projMap = new Map();
      visibleProjs.forEach(p => projMap.set(p.id, { proj: p, sumA: 0, sumB: 0, deptDeltas: new Map() }));

      let totalLoadA = 0, totalLoadB = 0;
      let totalCapA = 0, totalCapB = 0;
      let addedCells = 0, incCells = 0, decCells = 0, remCells = 0;

      visibleDepts.forEach(d => {
        let dSumA = 0, dSumB = 0;
        let dCapSumA = 0, dCapSumB = 0;
        const cells = [];

        periods.forEach(pk => {
          let pLoadA = 0, pLoadB = 0;

          visibleProjs.forEach(p => {
            const fteA = getAllocationForPeriod(d.id, p.id, pk, timeUnit, stateA.allocations).avgFte;
            const fteB = getAllocationForPeriod(d.id, p.id, pk, timeUnit, stateB.allocations).avgFte;
            const valA = fteToDisplayValue(fteA, pk, timeUnit, unit);
            const valB = fteToDisplayValue(fteB, pk, timeUnit, unit);
            const delta = valB - valA;

            pLoadA += valA;
            pLoadB += valB;

            const pm = projMap.get(p.id);
            if (pm) {
              pm.sumA += valA;
              pm.sumB += valB;
              if (Math.abs(delta) > 0.005) {
                pm.deptDeltas.set(d.code, (pm.deptDeltas.get(d.code) || 0) + delta);
              }
            }

            if (Math.abs(delta) > 0.005) {
              let status = 'increased';
              if (valA <= 0.005 && valB > 0.005) { status = 'added'; addedCells++; }
              else if (valA > 0.005 && valB <= 0.005) { status = 'removed'; remCells++; }
              else if (delta > 0) { status = 'increased'; incCells++; }
              else { status = 'decreased'; decCells++; }
              cellChanges.push({ dept: d, proj: p, periodKey: pk, periodLabel: formatPeriodHeader(pk, timeUnit).title, valA, valB, delta, status });
            }
          });

          const capFteA = getDeptCapacityForPeriod(d.id, pk, timeUnit, db, stateA.capacityOverrides).avgFte;
          const capFteB = getDeptCapacityForPeriod(d.id, pk, timeUnit, db, stateB.capacityOverrides).avgFte;
          const capValA = fteToDisplayValue(capFteA, pk, timeUnit, unit);
          const capValB = fteToDisplayValue(capFteB, pk, timeUnit, unit);
          const capDelta = capValB - capValA;

          if (Math.abs(capDelta) > 0.005) {
            capChanges.push({ dept: d, periodKey: pk, periodLabel: formatPeriodHeader(pk, timeUnit).title, capA: capValA, capB: capValB, delta: capDelta });
          }

          dSumA += pLoadA; dSumB += pLoadB;
          dCapSumA += capValA; dCapSumB += capValB;
          cells.push({ periodKey: pk, loadA: pLoadA, loadB: pLoadB, loadDelta: pLoadB - pLoadA, capA: capValA, capB: capValB, capDelta });
        });

        totalLoadA += dSumA; totalLoadB += dSumB;
        totalCapA += dCapSumA; totalCapB += dCapSumB;

        const aggA = dSumA / divisor;
        const aggB = dSumB / divisor;
        byDeptPeriod.push({
          dept: d, cells, totalA: aggA, totalB: aggB, totalDelta: aggB - aggA,
          hasAnyChange: cells.some(c => Math.abs(c.loadDelta) > 0.005 || Math.abs(c.capDelta) > 0.005),
        });
      });

      const byProject = [...projMap.values()].map(pm => {
        const totalA = pm.sumA / divisor;
        const totalB = pm.sumB / divisor;
        const delta = totalB - totalA;
        const pct = totalA > 0.005 ? Math.round(((totalB - totalA) / totalA) * 100) : (totalB > 0.005 ? 100 : 0);
        const drivers = [...pm.deptDeltas.entries()]
          .map(([code, rawDelta]) => ({ code, delta: rawDelta / divisor }))
          .filter(x => Math.abs(x.delta) > 0.005)
          .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
          .slice(0, 3);
        return { proj: pm.proj, totalA, totalB, delta, pct, drivers, hasChange: Math.abs(delta) > 0.005 || drivers.length > 0 };
      }).sort((a, b) => String(a.proj.code || '').localeCompare(String(b.proj.code || ''), undefined, { sensitivity: 'base', numeric: true }));

      cellChanges.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

      const msMapA = new Map((stateA.milestones || []).map(m => [m.id, m]));
      const msMapB = new Map((stateB.milestones || []).map(m => [m.id, m]));
      const allMsIds = new Set([...msMapA.keys(), ...msMapB.keys()]);
      const milestones = [];
      let msSlipped = 0, msEarly = 0, msAdded = 0, msRemoved = 0, totalSlipDays = 0;

      allMsIds.forEach(id => {
        const mA = msMapA.get(id);
        const mB = msMapB.get(id);
        const ref = mB || mA;
        if (ui.filterProj !== 'all' && ref.projectId !== ui.filterProj) return;
        if (ui.filterDept !== 'all' && ref.deptId && ref.deptId !== ui.filterDept) return;

        let lifecycle = 'unchanged';
        let driftDays = 0;
        const statusChanged = Boolean(mA && mB && mA.status !== mB.status);

        if (!mA && mB) { lifecycle = 'added'; msAdded++; }
        else if (mA && !mB) { lifecycle = 'removed'; msRemoved++; }
        else if (mA && mB && mA.date && mB.date) {
          driftDays = Math.round((parseISODate(mB.date) - parseISODate(mA.date)) / 86400000);
          if (driftDays > 0) { lifecycle = 'slipped'; msSlipped++; totalSlipDays += driftDays; }
          else if (driftDays < 0) { lifecycle = 'early'; msEarly++; }
        }

        milestones.push({
          id, title: ref.title, projectId: ref.projectId, deptId: ref.deptId,
          dateA: mA ? mA.date : null, dateB: mB ? mB.date : null,
          statusA: mA ? mA.status : null, statusB: mB ? mB.status : null,
          statusChanged, driftDays, lifecycle,
          hasChange: lifecycle !== 'unchanged' || statusChanged,
        });
      });

      const orderRank = { slipped: 0, removed: 1, added: 2, early: 3, unchanged: 4 };
      milestones.sort((a, b) => (orderRank[a.lifecycle] - orderRank[b.lifecycle]) || (b.driftDays - a.driftDays));

      const netLoadA = totalLoadA / divisor;
      const netLoadB = totalLoadB / divisor;
      const netLoadDelta = netLoadB - netLoadA;
      const netLoadPct = netLoadA > 0.005 ? Math.round(((netLoadB - netLoadA) / netLoadA) * 1000) / 10 : (netLoadB > 0.005 ? 100 : 0);
      const netCapDelta = (totalCapB - totalCapA) / divisor;

      // PBS & Gantt diff (when either state carries sidecar docs)
      const pbsGanttChanges = [];
      const pbsA = stateA.pbsDocs || {};
      const pbsB = stateB.pbsDocs || {};
      const gtA = stateA.ganttDocs || {};
      const gtB = stateB.ganttDocs || {};
      if (Object.keys(pbsA).length || Object.keys(pbsB).length || Object.keys(gtA).length || Object.keys(gtB).length) {
        visibleProjs.forEach(p => {
          const pCntA = Array.isArray(pbsA[p.id]?.items) ? pbsA[p.id].items.length : 0;
          const pCntB = Array.isArray(pbsB[p.id]?.items) ? pbsB[p.id].items.length : 0;
          const gCntA = Array.isArray(gtA[p.id]?.tasks) ? gtA[p.id].tasks.length : 0;
          const gCntB = Array.isArray(gtB[p.id]?.tasks) ? gtB[p.id].tasks.length : 0;
          if (pCntA > 0 || pCntB > 0 || gCntA > 0 || gCntB > 0) {
            pbsGanttChanges.push({
              proj: p,
              pbsA: pCntA,
              pbsB: pCntB,
              pbsDelta: pCntB - pCntA,
              ganttA: gCntA,
              ganttB: gCntB,
              ganttDelta: gCntB - gCntA,
              hasChange: (pCntB !== pCntA) || (gCntB !== gCntA),
            });
          }
        });
      }

      // Financials diff — STRICTLY gated by ppCanAccessFinance()
      const canSeeFin = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
      let financialDiff = null;
      if (canSeeFin) {
        const computeStateFinTotals = (st) => {
          const depts = st.departments || db.departments || [];
          const projs = st.projects || db.projects || [];
          const dById = new Map(depts.map(d => [d.id, d]));
          let labourCost = 0;
          visibleDepts.forEach(d => {
            const dRef = dById.get(d.id) || d;
            const rate = Number(dRef.dayRate) || 0;
            if (rate <= 0) return;
            periods.forEach(pk => {
              visibleProjs.forEach(p => {
                const fte = getAllocationForPeriod(d.id, p.id, pk, timeUnit, st.allocations).avgFte;
                const days = fteToDisplayValue(fte, pk, timeUnit, 'days');
                labourCost += days * rate;
              });
            });
          });
          const pById = new Map(projs.map(p => [p.id, p]));
          let budgetCost = 0;
          visibleProjs.forEach(p => {
            const pRef = pById.get(p.id) || p;
            budgetCost += Number(pRef.budgetCost) || 0;
          });
          const visiblePidSet = new Set(visibleProjs.map(p => p.id));
          const extList = Array.isArray(st.externalCosts) ? st.externalCosts : [];
          const externalCost = extList.reduce((acc, c) => acc + (c && visiblePidSet.has(c.projectId) ? (Number(c.amount) || 0) : 0), 0);
          let pbsMaterialCost = 0;
          const pDocs = st.pbsDocs || {};
          visibleProjs.forEach(p => {
            const items = pDocs[p.id]?.items || [];
            items.forEach(it => {
              const uc = Number(it && it.unitCost);
              if (Number.isFinite(uc) && uc > 0) {
                const q = Number.isFinite(Number(it.qty)) && Number(it.qty) >= 1 ? Number(it.qty) : 1;
                pbsMaterialCost += uc * q;
              }
            });
          });
          return {
            labourCost: Math.round(labourCost),
            budgetCost: Math.round(budgetCost),
            externalCost: Math.round(externalCost),
            pbsMaterialCost: Math.round(pbsMaterialCost),
            totalPlannedCost: Math.round(labourCost + externalCost + pbsMaterialCost),
          };
        };
        const finA = computeStateFinTotals(stateA);
        const finB = computeStateFinTotals(stateB);
        financialDiff = {
          finA,
          finB,
          deltaLabour: finB.labourCost - finA.labourCost,
          deltaBudget: finB.budgetCost - finA.budgetCost,
          deltaExternal: finB.externalCost - finA.externalCost,
          deltaPbs: finB.pbsMaterialCost - finA.pbsMaterialCost,
          deltaTotal: finB.totalPlannedCost - finA.totalPlannedCost,
        };
      }

      return {
        labelA: stateA.label, labelB: stateB.label, unit, isRateUnit, periods,
        kpis: { netLoadA, netLoadB, netLoadDelta, netLoadPct, netCapDelta, addedCells, incCells, decCells, remCells, totalChangedCells: cellChanges.length, msSlipped, msEarly, msAdded, msRemoved, totalSlipDays },
        byDeptPeriod, byProject, cellChanges, milestones, capChanges, pbsGanttChanges, financialDiff,
      };
    }

    function renderSnapshotComparison() {
      const db = getActiveDB();
      const kpisBox = document.getElementById('snapshotCompareKpis');
      const tabsBox = document.getElementById('snapshotCompareTabs');
      const contentBox = document.getElementById('snapshotCompareContent');
      const exportBtn = document.getElementById('btnExportDiffCsv');
      if (!contentBox) return;

      const stateA = ui.compareSnapshotId ? resolveComparisonState(db, ui.compareSnapshotId) : null;
      const stateB = resolveComparisonState(db, ui.compareTargetId || '__CURRENT__');

      if (!stateA || !stateB) {
        if (kpisBox) kpisBox.classList.add('hidden');
        if (tabsBox) tabsBox.classList.add('hidden');
        if (exportBtn) exportBtn.disabled = true;
        contentBox.innerHTML = `<p class="text-xs text-slate-400">Select a <strong>Baseline (A)</strong> snapshot above (or save a new snapshot) to inspect period-by-period deltas, project scope shifts, capacity overrides, and milestone lifecycle drift.</p>`;
        return;
      }

      if (stateA.id === stateB.id) {
        if (kpisBox) kpisBox.classList.add('hidden');
        if (tabsBox) tabsBox.classList.add('hidden');
        if (exportBtn) exportBtn.disabled = true;
        contentBox.innerHTML = `<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">Baseline (A) and Target (B) point to the same snapshot. Pick a different snapshot or choose <strong>Current Active Plan</strong>.</p>`;
        return;
      }

      if (stateA.loadingExternal || stateB.loadingExternal) {
        if (kpisBox) kpisBox.classList.add('hidden');
        if (tabsBox) tabsBox.classList.add('hidden');
        if (exportBtn) exportBtn.disabled = true;
        const missing = stateA.loadingExternal ? stateA : stateB;
        contentBox.innerHTML = `<div class="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex flex-wrap items-center justify-between gap-2">
          <span>Encrypted snapshot <strong>${escapeHtml(missing.label)}</strong> (${escapeHtml(missing.fileName || 'external file')}) is not loaded into memory yet. Link your Snapshots &amp; Audit folder to auto-load it.</span>
          <button type="button" onclick="window.ppLinkAuditSnapshotsFolder && window.ppLinkAuditSnapshotsFolder()" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold text-[11px] cursor-pointer">Link Backups Folder</button>
        </div>`;
        return;
      }

      if (exportBtn) exportBtn.disabled = false;
      const healthUnit = typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : ui.timeUnit;
      const periods = typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : getVisiblePeriods();
      const diff = computeSnapshotDiff(db, stateA, stateB, periods, healthUnit, ui.manpowerUnit);
      const k = diff.kpis;
      const aggLabel = diff.isRateUnit ? `Avg ${unitShortLabel()}` : `Total ${unitShortLabel()}`;
      const changedOnly = Boolean(ui.compareChangedOnly);
      const mobileCards = isMobileViewport();

      if (kpisBox) {
        kpisBox.classList.remove('hidden');
        const loadCls = k.netLoadDelta > 0.01 ? 'text-rose-600' : k.netLoadDelta < -0.01 ? 'text-emerald-600' : 'text-slate-700';
        const loadGlyph = k.netLoadDelta > 0.01 ? '▲ ' : k.netLoadDelta < -0.01 ? '▼ ' : '';
        const capCls = k.netCapDelta > 0.01 ? 'text-emerald-600' : k.netCapDelta < -0.01 ? 'text-rose-600' : 'text-slate-700';
        const capGlyph = k.netCapDelta > 0.01 ? '▲ ' : k.netCapDelta < -0.01 ? '▼ ' : '';

        kpisBox.innerHTML = `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0 break-words">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Net Load Delta</div>
            <div class="text-base md:text-lg font-extrabold mt-0.5 tabular-nums ${loadCls}">${loadGlyph}${formatSignedValue(k.netLoadDelta)}</div>
            <div class="text-[11px] text-slate-500">${k.netLoadPct > 0 ? '+' : ''}${k.netLoadPct}% vs. base</div>
          </div>
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0 break-words">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Net Cap Delta</div>
            <div class="text-base md:text-lg font-extrabold mt-0.5 tabular-nums ${capCls}">${capGlyph}${formatSignedValue(k.netCapDelta)}</div>
            <div class="text-[11px] text-slate-500">${diff.capChanges.length} override shift${diff.capChanges.length === 1 ? '' : 's'}</div>
          </div>
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0 break-words">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Cell Shifts</div>
            <div class="text-base md:text-lg font-extrabold mt-0.5 tabular-nums text-indigo-700">${k.totalChangedCells}</div>
            <div class="text-[11px] text-slate-500">+${k.addedCells} &uarr;${k.incCells} &darr;${k.decCells} &minus;${k.remCells}</div>
          </div>
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0 break-words">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Milestones</div>
            <div class="text-base md:text-lg font-extrabold mt-0.5 tabular-nums ${k.msSlipped > 0 || k.msRemoved > 0 ? 'text-rose-600' : 'text-emerald-600'}">${k.msSlipped} Slip${k.totalSlipDays > 0 ? ` (+${k.totalSlipDays}d)` : ''}</div>
            <div class="text-[11px] text-slate-500">${k.msEarly} early &bull; ${k.msAdded} new &bull; ${k.msRemoved} rm</div>
          </div>`;
      }

      if (tabsBox) {
        tabsBox.classList.remove('hidden');
        const hasPbsGantt = Array.isArray(diff.pbsGanttChanges) && diff.pbsGanttChanges.length > 0;
        const hasFin = Boolean(diff.financialDiff);
        const tabCounts = {
          deptPeriod: '',
          project: ` (${diff.byProject.filter(x => x.hasChange).length})`,
          cells: ` (${diff.cellChanges.length})`,
          milestones: ` (${diff.milestones.filter(x => x.hasChange).length})`,
          capacity: ` (${diff.capChanges.length})`,
          pbsGantt: ` (${(diff.pbsGanttChanges || []).filter(x => x.hasChange).length})`,
          financials: '',
        };
        const tabLabels = {
          deptPeriod: 'Period Diff',
          project: 'By Project',
          cells: 'Cells',
          milestones: 'Milestones',
          capacity: 'Capacity',
          pbsGantt: 'PBS & Gantt',
          financials: 'Financials',
        };
        if ((ui.compareSubTab === 'pbsGantt' && !hasPbsGantt) || (ui.compareSubTab === 'financials' && !hasFin)) {
          ui.compareSubTab = 'deptPeriod';
        }
        Object.keys(tabLabels).forEach(key => {
          const btn = document.getElementById(`snapTab-${key}`);
          if (!btn) return;
          if (key === 'pbsGantt') btn.classList.toggle('hidden', !hasPbsGantt);
          if (key === 'financials') btn.classList.toggle('hidden', !hasFin);
          const active = ui.compareSubTab === key;
          btn.setAttribute('aria-selected', String(active));
          btn.setAttribute('tabindex', active ? '0' : '-1');
          btn.textContent = tabLabels[key] + tabCounts[key];
          btn.className = `${(key === 'pbsGantt' && !hasPbsGantt) || (key === 'financials' && !hasFin) ? 'hidden ' : ''}${active
            ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-indigo-700 shadow-xs transition whitespace-nowrap'
            : 'px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 transition whitespace-nowrap'}`;
        });
      }

      const sub = ui.compareSubTab || 'deptPeriod';

      if (sub === 'deptPeriod') {
        const rows = changedOnly ? diff.byDeptPeriod.filter(r => r.hasAnyChange) : diff.byDeptPeriod;
        if (rows.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No department workload or capacity differences across the visible ${periods.length} ${healthUnit}s.</p>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <caption class="sr-only">Department by period delta heat map comparing ${escapeHtml(diff.labelA)} and ${escapeHtml(diff.labelB)}</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2 font-bold">Department</th>
                  ${periods.map(pk => `<th scope="col" class="px-2.5 py-2 font-bold text-center whitespace-nowrap">${escapeHtml(formatPeriodHeader(pk, healthUnit).shortTitle)}</th>`).join('')}
                  <th scope="col" class="px-3 py-2 font-bold text-right whitespace-nowrap">${aggLabel} &Delta;</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${rows.map(r => `
                  <tr class="hover:bg-slate-50/70">
                    <th scope="row" class="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">
                      <span class="inline-block w-2.5 h-2.5 rounded-full mr-1.5 align-middle" style="background:${r.dept.color}" aria-hidden="true"></span>${escapeHtml(r.dept.name)}
                    </th>
                    ${r.cells.map(c => {
                      const isInc = c.loadDelta > 0.005;
                      const isDec = c.loadDelta < -0.005;
                      const bgCls = isInc ? 'bg-rose-50/60 text-rose-700 font-bold' : isDec ? 'bg-emerald-50/60 text-emerald-700 font-bold' : 'text-slate-400';
                      const txt = isInc ? `▲ ${formatSignedValue(c.loadDelta)}` : isDec ? `▼ ${formatSignedValue(c.loadDelta)}` : '—';
                      const capBadge = Math.abs(c.capDelta) > 0.005
                        ? `<div class="text-[9px] font-semibold mt-0.5 ${c.capDelta > 0 ? 'text-sky-700' : 'text-amber-700'}">Cap ${formatSignedValue(c.capDelta)}</div>`
                        : '';
                      return `<td class="px-2.5 py-2 text-center tabular-nums border-l border-slate-100 ${bgCls}"><div>${txt}</div>${capBadge}</td>`;
                    }).join('')}
                    <td class="px-3 py-2 text-right font-extrabold tabular-nums border-l border-slate-200 ${r.totalDelta > 0.005 ? 'text-rose-600' : r.totalDelta < -0.005 ? 'text-emerald-600' : 'text-slate-400'}">
                      ${Math.abs(r.totalDelta) > 0.005 ? (r.totalDelta > 0 ? '▲ ' : '▼ ') + formatSignedValue(r.totalDelta) : '0'}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'project') {
        const rows = changedOnly ? diff.byProject.filter(r => r.hasChange) : diff.byProject;
        if (rows.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No project scope changes detected across the visible horizon.</p>`;
          return;
        }
        if (mobileCards) {
          contentBox.innerHTML = `<div class="space-y-2.5">${rows.map(r => {
            const dCls = r.delta > 0.005 ? 'bg-rose-100 text-rose-700' : r.delta < -0.005 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500';
            const glyph = r.delta > 0.005 ? '▲ ' : r.delta < -0.005 ? '▼ ' : '';
            return `
              <div class="accent-card p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs" style="--accent-color:${r.proj.color}; --accent-w:4px; border-left:4px solid ${r.proj.color};">
                <div class="flex items-center justify-between gap-2">
                  <div class="font-bold text-slate-900 truncate"><span class="font-mono text-indigo-700 mr-1">[${escapeHtml(r.proj.code)}]</span>${escapeHtml(r.proj.name)}</div>
                  <span class="px-2 py-0.5 rounded-lg font-extrabold tabular-nums shrink-0 ${dCls}">${glyph}${formatSignedValue(r.delta)}</span>
                </div>
                <div class="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>${formatValue(r.totalA)} &rarr; <strong class="text-slate-800">${formatValue(r.totalB)}</strong></span>
                  <span>${r.pct > 0 ? '+' : ''}${r.pct}%</span>
                </div>
                ${r.drivers.length ? `<div class="flex flex-wrap gap-1 pt-0.5">${r.drivers.map(dr => `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">${escapeHtml(dr.code)} ${formatSignedValue(dr.delta)}</span>`).join('')}</div>` : ''}
              </div>`;
          }).join('')}</div>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">Project level workload shifts</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2">Project</th>
                  <th scope="col" class="px-3 py-2 text-right">Baseline (A)</th>
                  <th scope="col" class="px-3 py-2 text-right">Target (B)</th>
                  <th scope="col" class="px-3 py-2 text-right">Delta (${aggLabel})</th>
                  <th scope="col" class="px-3 py-2 text-right">% Shift</th>
                  <th scope="col" class="px-3 py-2">Top Driving Departments</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${rows.map(r => {
                  const dCls = r.delta > 0.005 ? 'text-rose-600 font-bold' : r.delta < -0.005 ? 'text-emerald-600 font-bold' : 'text-slate-400';
                  const glyph = r.delta > 0.005 ? '▲ ' : r.delta < -0.005 ? '▼ ' : '';
                  const driversTxt = r.drivers.length
                    ? r.drivers.map(dr => `<span class="inline-block px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px] mr-1">${escapeHtml(dr.code)} ${formatSignedValue(dr.delta)}</span>`).join('')
                    : '<span class="text-slate-400">—</span>';
                  return `
                    <tr class="hover:bg-slate-50/70">
                      <th scope="row" class="px-3 py-2 font-bold text-slate-900">
                        <span class="inline-block w-2.5 h-2.5 rounded-full mr-1.5 align-middle" style="background:${r.proj.color}" aria-hidden="true"></span>
                        <span class="font-mono text-indigo-700 mr-1">[${escapeHtml(r.proj.code)}]</span>${escapeHtml(r.proj.name)}
                      </th>
                      <td class="px-3 py-2 text-right tabular-nums text-slate-600">${formatValue(r.totalA)}</td>
                      <td class="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">${formatValue(r.totalB)}</td>
                      <td class="px-3 py-2 text-right tabular-nums ${dCls}">${glyph}${formatSignedValue(r.delta)}</td>
                      <td class="px-3 py-2 text-right tabular-nums ${dCls}">${r.pct > 0 ? '+' : ''}${r.pct}%</td>
                      <td class="px-3 py-2">${driversTxt}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'cells') {
        if (diff.cellChanges.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No individual cell allocation changes between ${escapeHtml(diff.labelA)} and ${escapeHtml(diff.labelB)}.</p>`;
          return;
        }
        const badgeStyles = { added: 'bg-indigo-100 text-indigo-700', increased: 'bg-rose-100 text-rose-700', decreased: 'bg-emerald-100 text-emerald-700', removed: 'bg-slate-200 text-slate-700' };
        const badgeLabels = { added: '● Added', increased: '▲ Inc', decreased: '▼ Dec', removed: '✕ Rm' };
        if (mobileCards) {
          contentBox.innerHTML = `<div class="space-y-2 max-h-96 overflow-y-auto">${diff.cellChanges.map(c => `
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="px-2 py-0.5 rounded-md font-bold text-[10px] ${badgeStyles[c.status]}">${badgeLabels[c.status]}</span>
                <span class="font-mono font-bold text-slate-600">${escapeHtml(c.periodLabel)}</span>
                <span class="font-extrabold tabular-nums ${c.delta > 0 ? 'text-rose-600' : 'text-emerald-600'}">${formatSignedValue(c.delta)}</span>
              </div>
              <div class="font-bold text-slate-900">${escapeHtml(c.dept.name)} &rarr; [${escapeHtml(c.proj.code)}] ${escapeHtml(c.proj.name)}</div>
              <div class="text-[11px] text-slate-500 tabular-nums">${formatValue(c.valA)} &rarr; <strong class="text-slate-800">${formatValue(c.valB)}</strong></div>
            </div>`).join('')}</div>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto max-h-80 overflow-y-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">Granular cell-level allocation differences</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                <tr>
                  <th scope="col" class="px-3 py-2">Status</th>
                  <th scope="col" class="px-3 py-2">Period</th>
                  <th scope="col" class="px-3 py-2">Department</th>
                  <th scope="col" class="px-3 py-2">Project</th>
                  <th scope="col" class="px-3 py-2 text-right">Baseline (A)</th>
                  <th scope="col" class="px-3 py-2 text-right">Target (B)</th>
                  <th scope="col" class="px-3 py-2 text-right">Delta</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${diff.cellChanges.map(c => `
                  <tr class="hover:bg-slate-50/70">
                    <td class="px-3 py-2"><span class="px-2 py-0.5 rounded-md font-bold text-[10px] ${badgeStyles[c.status]}">${badgeLabels[c.status]}</span></td>
                    <td class="px-3 py-2 font-mono font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(c.periodLabel)}</td>
                    <th scope="row" class="px-3 py-2 font-semibold text-slate-900">${escapeHtml(c.dept.name)}</th>
                    <td class="px-3 py-2 text-slate-800"><span class="font-mono text-indigo-700 mr-1">[${escapeHtml(c.proj.code)}]</span>${escapeHtml(c.proj.name)}</td>
                    <td class="px-3 py-2 text-right tabular-nums text-slate-500">${formatValue(c.valA)}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">${formatValue(c.valB)}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-bold ${c.delta > 0 ? 'text-rose-600' : 'text-emerald-600'}">${formatSignedValue(c.delta)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'milestones') {
        const rows = changedOnly ? diff.milestones.filter(m => m.hasChange) : diff.milestones;
        if (rows.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No milestone schedule or status differences detected.</p>`;
          return;
        }
        const getMsBadge = (m) => {
          if (m.lifecycle === 'slipped') return `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-bold text-[10px]">▲ +${m.driftDays}d Slip</span>`;
          if (m.lifecycle === 'early') return `<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 font-bold text-[10px]">▼ ${m.driftDays}d Early</span>`;
          if (m.lifecycle === 'added') return `<span class="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-bold text-[10px]">● Added</span>`;
          if (m.lifecycle === 'removed') return `<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold text-[10px]">✕ Removed</span>`;
          return '<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold text-[10px]">Unchanged</span>';
        };
        if (mobileCards) {
          contentBox.innerHTML = `<div class="space-y-2">${rows.map(m => {
            const p = db.projects.find(x => x.id === m.projectId);
            return `
              <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-slate-900 truncate"><span class="text-violet-600 mr-1">&#9670;</span>${escapeHtml(m.title)}</span>
                  ${getMsBadge(m)}
                </div>
                <div class="text-[11px] text-slate-600">${p ? `[${escapeHtml(p.code)}] ${escapeHtml(p.name)}` : '—'}</div>
                <div class="font-mono text-[11px] text-slate-500">${escapeHtml(m.dateA || '—')} &rarr; <strong class="text-slate-900">${escapeHtml(m.dateB || '—')}</strong></div>
              </div>`;
          }).join('')}</div>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">Milestone schedule drift and lifecycle changes</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2">Milestone</th>
                  <th scope="col" class="px-3 py-2">Project</th>
                  <th scope="col" class="px-3 py-2">Baseline (A)</th>
                  <th scope="col" class="px-3 py-2">Target (B)</th>
                  <th scope="col" class="px-3 py-2">Schedule / Lifecycle</th>
                  <th scope="col" class="px-3 py-2">Status Change</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${rows.map(m => {
                  const p = db.projects.find(x => x.id === m.projectId);
                  const stTxt = m.statusChanged
                    ? `<span class="text-slate-500">${escapeHtml(m.statusA)}</span> &rarr; <span class="font-bold text-indigo-700">${escapeHtml(m.statusB)}</span>`
                    : `<span class="text-slate-600">${escapeHtml(m.statusB || m.statusA || '—')}</span>`;
                  return `
                    <tr class="hover:bg-slate-50/70">
                      <th scope="row" class="px-3 py-2 font-bold text-slate-900"><span class="text-violet-600 mr-1" aria-hidden="true">◆</span>${escapeHtml(m.title)}</th>
                      <td class="px-3 py-2 text-slate-700">${p ? `[${escapeHtml(p.code)}] ${escapeHtml(p.name)}` : '—'}</td>
                      <td class="px-3 py-2 font-mono text-slate-500">${escapeHtml(m.dateA || '—')}</td>
                      <td class="px-3 py-2 font-mono font-semibold text-slate-900">${escapeHtml(m.dateB || '—')}</td>
                      <td class="px-3 py-2">${getMsBadge(m)}</td>
                      <td class="px-3 py-2">${stTxt}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'capacity') {
        if (diff.capChanges.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No variable capacity override changes between ${escapeHtml(diff.labelA)} and ${escapeHtml(diff.labelB)}.</p>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">Department capacity override differences</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2">Department</th>
                  <th scope="col" class="px-3 py-2">Period</th>
                  <th scope="col" class="px-3 py-2 text-right">Baseline Cap (A)</th>
                  <th scope="col" class="px-3 py-2 text-right">Target Cap (B)</th>
                  <th scope="col" class="px-3 py-2 text-right">Delta</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${diff.capChanges.map(c => `
                  <tr class="hover:bg-slate-50/70">
                    <th scope="row" class="px-3 py-2 font-bold text-slate-900">
                      <span class="inline-block w-2.5 h-2.5 rounded-full mr-1.5 align-middle" style="background:${c.dept.color}" aria-hidden="true"></span>${escapeHtml(c.dept.name)}
                    </th>
                    <td class="px-3 py-2 font-mono font-semibold text-slate-700">${escapeHtml(c.periodLabel)}</td>
                    <td class="px-3 py-2 text-right tabular-nums text-slate-500">${formatValue(c.capA)}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">${formatValue(c.capB)}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-bold ${c.delta > 0 ? 'text-emerald-600' : 'text-rose-600'}">${c.delta > 0 ? '▲ ' : '▼ '}${formatSignedValue(c.delta)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'pbsGantt') {
        const rows = changedOnly ? (diff.pbsGanttChanges || []).filter(r => r.hasChange) : (diff.pbsGanttChanges || []);
        if (rows.length === 0) {
          contentBox.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No PBS or Gantt item count changes between ${escapeHtml(diff.labelA)} and ${escapeHtml(diff.labelB)}.</p>`;
          return;
        }
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">PBS deliverable and Gantt task count deltas</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2">Project</th>
                  <th scope="col" class="px-3 py-2 text-right">PBS (A &rarr; B)</th>
                  <th scope="col" class="px-3 py-2 text-right">PBS &Delta;</th>
                  <th scope="col" class="px-3 py-2 text-right">Gantt Tasks (A &rarr; B)</th>
                  <th scope="col" class="px-3 py-2 text-right">Gantt &Delta;</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${rows.map(r => `
                  <tr class="hover:bg-slate-50/70">
                    <th scope="row" class="px-3 py-2 font-bold text-slate-900"><span class="font-mono text-indigo-700 mr-1">[${escapeHtml(r.proj.code)}]</span>${escapeHtml(r.proj.name)}</th>
                    <td class="px-3 py-2 text-right tabular-nums">${r.pbsA} &rarr; ${r.pbsB}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-bold ${r.pbsDelta > 0 ? 'text-indigo-700' : r.pbsDelta < 0 ? 'text-rose-600' : 'text-slate-400'}">${r.pbsDelta > 0 ? `+${r.pbsDelta}` : r.pbsDelta}</td>
                    <td class="px-3 py-2 text-right tabular-nums">${r.ganttA} &rarr; ${r.ganttB}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-bold ${r.ganttDelta > 0 ? 'text-teal-700' : r.ganttDelta < 0 ? 'text-rose-600' : 'text-slate-400'}">${r.ganttDelta > 0 ? `+${r.ganttDelta}` : r.ganttDelta}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (sub === 'financials' && diff.financialDiff) {
        const fd = diff.financialDiff;
        const fmt = (v) => formatCurrency(v, db);
        const fmtS = (v) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${formatCurrency(Math.abs(v), db)}`;
        const finRows = [
          ['Labour Planned Cost', fd.finA.labourCost, fd.finB.labourCost, fd.deltaLabour],
          ['External / Consultants', fd.finA.externalCost, fd.finB.externalCost, fd.deltaExternal],
          ['PBS Materials', fd.finA.pbsMaterialCost, fd.finB.pbsMaterialCost, fd.deltaPbs],
          ['Total Planned Spend', fd.finA.totalPlannedCost, fd.finB.totalPlannedCost, fd.deltaTotal],
          ['Project Cost Budgets', fd.finA.budgetCost, fd.finB.budgetCost, fd.deltaBudget],
        ];
        contentBox.innerHTML = `
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <caption class="sr-only">Financial comparison between snapshots</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-3 py-2">Financial Metric</th>
                  <th scope="col" class="px-3 py-2 text-right">Baseline (A)</th>
                  <th scope="col" class="px-3 py-2 text-right">Target (B)</th>
                  <th scope="col" class="px-3 py-2 text-right">Delta</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${finRows.map(([lbl, a, b, d]) => `
                  <tr class="hover:bg-slate-50/70">
                    <th scope="row" class="px-3 py-2 font-bold text-slate-900">${escapeHtml(lbl)}</th>
                    <td class="px-3 py-2 text-right tabular-nums text-slate-600">${escapeHtml(fmt(a))}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">${escapeHtml(fmt(b))}</td>
                    <td class="px-3 py-2 text-right tabular-nums font-bold ${d > 0 ? 'text-rose-600' : d < 0 ? 'text-emerald-600' : 'text-slate-400'}">${escapeHtml(fmtS(d))}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      }
    }

    async function exportSnapshotDiffCSV() {
      const db = getActiveDB();
      const stateA = ui.compareSnapshotId ? resolveComparisonState(db, ui.compareSnapshotId) : null;
      const stateB = resolveComparisonState(db, ui.compareTargetId || '__CURRENT__');
      if (!stateA || !stateB || stateA.id === stateB.id) {
        showToast('Select two distinct states to export a diff CSV.', 'warning');
        return;
      }
      const healthUnit = typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : ui.timeUnit;
      const periods = typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : getVisiblePeriods();
      const diff = computeSnapshotDiff(db, stateA, stateB, periods, healthUnit, ui.manpowerUnit);
      const uLbl = unitShortLabel();
      const rows = [
        ['Section', 'Status/Type', 'Period', 'Department', 'Project/Milestone', `Baseline (${stateA.label})`, `Target (${stateB.label})`, `Delta (${uLbl}/Days)`]
      ];
      diff.cellChanges.forEach(c => {
        rows.push(['Allocation', c.status, c.periodLabel, `${c.dept.name} [${c.dept.code}]`, `[${c.proj.code}] ${c.proj.name}`, formatValue(c.valA, ui.manpowerUnit, false), formatValue(c.valB, ui.manpowerUnit, false), formatSignedValue(c.delta, ui.manpowerUnit, false)]);
      });
      diff.capChanges.forEach(c => {
        rows.push(['Capacity', 'override', c.periodLabel, `${c.dept.name} [${c.dept.code}]`, '-', formatValue(c.capA, ui.manpowerUnit, false), formatValue(c.capB, ui.manpowerUnit, false), formatSignedValue(c.delta, ui.manpowerUnit, false)]);
      });
      diff.milestones.filter(m => m.hasChange).forEach(m => {
        rows.push(['Milestone', m.lifecycle, '-', '-', m.title, m.dateA || 'N/A', m.dateB || 'N/A', m.driftDays ? `${m.driftDays}d` : (m.statusChanged ? `${m.statusA}->${m.statusB}` : '0d')]);
      });
      (diff.pbsGanttChanges || []).filter(r => r.hasChange).forEach(r => {
        rows.push(['PBS/Gantt', 'items/tasks', '-', '-', `[${r.proj.code}] ${r.proj.name}`, `${r.pbsA} PBS / ${r.ganttA} Gantt`, `${r.pbsB} PBS / ${r.ganttB} Gantt`, `${r.pbsDelta >= 0 ? '+' : ''}${r.pbsDelta} PBS / ${r.ganttDelta >= 0 ? '+' : ''}${r.ganttDelta} Gantt`]);
      });
      if (diff.financialDiff && (typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance())) {
        const fd = diff.financialDiff;
        rows.push(['Financials', 'totalSpend', '-', '-', 'Total Planned Spend', fd.finA.totalPlannedCost, fd.finB.totalPlannedCost, fd.deltaTotal]);
      }

      const csv = rows.map(r => r.map(csvCell).join(',')).join('\n');
      const fname = `pulseplan_snapshot_diff_${new Date().toISOString().slice(0, 10)}.csv`;
      const outcome = await shareOrDownloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), fname, 'text/csv', 'PulsePlan Snapshot Diff CSV');
      if (outcome !== 'cancelled') {
        recordDumpEvent('CSV', fname, csv.length, `Snapshot diff: ${stateA.label} vs ${stateB.label}`);
        showToast(outcome === 'shared' ? 'Snapshot Diff CSV shared' : 'Snapshot Diff CSV exported', 'success');
      }
    }

    const PP_FIN_LOG_RE = /(€|\$|£|¥|\bCHF\b|\bkr\b|day\s*rate|dayrate|budget\s*cost|budgetcost|cost\s*budget|external\s*cost|unit\s*cost|\/d\b|\bcost\b|\brate\b|\bfinance\b)/i;

    function ppSanitizeChangeLogSummary(summary, entryType = '') {
      const txt = String(summary || '');
      if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) {
        if (String(entryType || '').trim().toLowerCase() === 'finance') {
          return '[Finance Restricted]';
        }
        if (/(€|\$|£|¥|\bCHF\b|\bkr\b|day\s*rate|dayrate|budget\s*cost|budgetcost|cost\s*budget|external\s*cost|\/d\b|\bcost\b|\brate\b)/i.test(txt)) {
          const redacted = txt.replace(/,?\s*(?:(?:€|\$|£|¥|\bCHF\b|\bkr\b)\s*[\d,.]+(?:\s*[kMB])?(?:\/d)?|[\d,.]+(?:\s*[kMB])?\s*(?:€|\$|£|¥|\bCHF\b|\bkr\b)(?:\/d)?)/gi, ' [Finance Restricted]');
          return redacted !== txt ? redacted : '[Finance Restricted]';
        }
      }
      return txt;
    }

    function ppIsFinancialLogEntry(entry) {
      if (!entry || typeof entry !== 'object') return false;
      if (entry.financial === true) return true;
      const t = String(entry.type || '').trim().toLowerCase();
      if (t === 'finance') return true;
      const sum = String(entry.summary || '').trim();
      if (/^(Added|Updated|Removed)\s+(?:\d+\s+)?external\s+cost/i.test(sum)) return true;
      if (/finance\s+vault/i.test(sum)) return true;
      return false;
    }

    function ppFilterVisibleLogDetails(entry) {
      if (!entry || !Array.isArray(entry.details) || entry.details.length === 0) return [];
      const canFin = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
      return entry.details.filter(d => {
        if (!d || !d.field) return false;
        if (canFin) return true;
        if (d.financial) return false;
        return !PP_FIN_LOG_RE.test(`${d.field} ${d.before || ''} ${d.after || ''}`);
      });
    }

    function ppGetVisibleChangeLogEntries(db = getActiveDB()) {
      const canFin = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
      const rawLogs = (typeof window !== 'undefined' && window.ppAuditLogSidecar && typeof window.ppAuditLogSidecar.getMergedChangeLog === 'function')
        ? window.ppAuditLogSidecar.getMergedChangeLog(db)
        : (Array.isArray(db?.changeLog) ? db.changeLog : []);
      return (Array.isArray(rawLogs) ? rawLogs : []).filter(l => l && (canFin || !ppIsFinancialLogEntry(l)));
    }

    function setChangeLogTypeFilter(type) {
      ui.changeLogTypeFilter = String(type || 'all').trim() || 'all';
      renderChangeLog();
    }

    function toggleChangeLogGrouping() {
      ui.changeLogGrouped = ui.changeLogGrouped === false;
      renderChangeLog();
    }

    function toggleChangeLogExpandAll() {
      ui.changeLogExpandedAll = !ui.changeLogExpandedAll;
      renderChangeLog();
    }

    function renderChangeLogEntryDetailsHtml(details, forceOpen = false) {
      if (!Array.isArray(details) || details.length === 0) return '';
      return `
        <details class="pp-log-details mt-1" ${forceOpen ? 'open' : ''}>
          <summary class="inline-flex items-center gap-1 text-[10.5px] font-semibold text-indigo-600 hover:text-indigo-800 select-none">
            <span class="pp-log-dchev inline-block transition-transform">&#9656;</span>
            <span>${details.length} field change${details.length === 1 ? '' : 's'}</span>
          </summary>
          <div class="mt-1.5 rounded-lg border border-slate-200 bg-slate-50/80 overflow-x-auto">
            <table class="w-full text-left text-[11px]">
              <thead class="text-[9.5px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-2 py-1">Field</th>
                  <th scope="col" class="px-2 py-1">Before</th>
                  <th scope="col" class="px-2 py-1">After</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200/70">
                ${details.map(d => `
                  <tr>
                    <td class="px-2 py-1 font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(d.field)}</td>
                    <td class="px-2 py-1 text-slate-500 font-mono break-all">${escapeHtml(d.before || '—')}</td>
                    <td class="px-2 py-1 text-slate-900 font-mono break-all">${escapeHtml(d.after || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </details>`;
    }

    function renderChangeLog() {
      const db = getActiveDB();
      const ret = getRetentionSettings(db);
      const allLogs = ppGetVisibleChangeLogEntries(db);
      const countBadge = document.getElementById('changeLogCountBadge');
      if (countBadge) countBadge.textContent = `${allLogs.length} / ${ret.maxChangeLog} max`;
      const logSlot = document.getElementById('ppAuditLogStatusSlot');
      if (logSlot && typeof window !== 'undefined' && window.ppAuditLogSidecar) {
        const info = window.ppAuditLogSidecar.getFolderSyncSummary();
        if (info.connected) {
          logSlot.innerHTML = `<span class="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">Encrypted File (${escapeHtml(info.folderName)})</span>`;
        } else if (info.rememberedName) {
          logSlot.innerHTML = `<button type="button" onclick="window.ppAuditLogSidecar.reconnectFolder()" class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100 text-[10px] font-bold cursor-pointer">Reconnect Audit File</button>`;
        } else if (info.supported) {
          logSlot.innerHTML = `<button type="button" onclick="window.ppLinkAuditSnapshotsFolder && window.ppLinkAuditSnapshotsFolder()" class="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 text-[10px] font-semibold cursor-pointer">Link Encrypted Log File</button>`;
        } else {
          logSlot.innerHTML = '';
        }
      }

      const typeSel = document.getElementById('changeLogTypeFilter');
      let activeType = String(ui.changeLogTypeFilter || 'all');
      const types = [...new Set(allLogs.map(item => String(item.type || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      if (activeType !== 'all' && !types.includes(activeType)) {
        activeType = 'all';
        ui.changeLogTypeFilter = 'all';
      }
      if (typeSel) {
        const optsHtml = `<option value="all">All Categories</option>` +
          types.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
        if (typeSel.innerHTML !== optsHtml) typeSel.innerHTML = optsHtml;
        typeSel.value = activeType;
      }

      const grpBtn = document.getElementById('btnToggleChangeLogGrouping');
      const grouped = ui.changeLogGrouped !== false;
      if (grpBtn) {
        grpBtn.textContent = grouped ? 'Grouped' : 'Flat';
        grpBtn.setAttribute('aria-pressed', String(grouped));
        grpBtn.className = grouped
          ? 'px-2.5 py-2 md:py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition shrink-0 whitespace-nowrap'
          : 'px-2.5 py-2 md:py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition shrink-0 whitespace-nowrap';
      }
      const expBtn = document.getElementById('btnToggleChangeLogExpandAll');
      const expandAll = Boolean(ui.changeLogExpandedAll);
      if (expBtn) {
        expBtn.textContent = expandAll ? 'Collapse All' : 'Expand All';
        expBtn.setAttribute('aria-pressed', String(expandAll));
      }

      const searchEl = document.getElementById('changeLogSearch');
      const rawQ = (searchEl?.value || '').trim();
      const clearLogBtn = document.getElementById('btnClearChangeLogSearch');
      if (clearLogBtn) clearLogBtn.classList.toggle('hidden', !rawQ);
      const q = rawQ.toLowerCase();
      const filtered = allLogs.filter(item => {
        if (activeType !== 'all' && String(item.type || '').trim() !== activeType) return false;
        if (!q) return true;
        const safeSummary = ppSanitizeChangeLogSummary(item.summary, item.type);
        const visDetails = ppFilterVisibleLogDetails(item);
        const detailText = visDetails.map(d => `${d.field} ${d.before} ${d.after}`).join(' ').toLowerCase();
        return safeSummary.toLowerCase().includes(q) ||
          String(item.type || '').toLowerCase().includes(q) ||
          String(item.user || '').toLowerCase().includes(q) ||
          String(item.entity || '').toLowerCase().includes(q) ||
          detailText.includes(q);
      });

      const container = document.getElementById('changeLogTable');
      if (!container) return;
      if (filtered.length === 0) {
        container.innerHTML = '<p class="text-xs text-slate-400 py-4 text-center">No matching changes recorded yet.</p>';
        return;
      }

      const slice = filtered.slice(0, 150);
      const forceOpen = expandAll || Boolean(q);

      if (!grouped) {
        container.innerHTML = `
          <table class="w-full text-left text-xs">
            <caption class="sr-only">Audit trail of roadmap changes</caption>
            <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200 sticky top-0">
              <tr>
                <th scope="col" class="px-3 py-2">When</th>
                <th scope="col" class="px-3 py-2">User</th>
                <th scope="col" class="px-3 py-2">Category</th>
                <th scope="col" class="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${slice.map(l => {
                const visDetails = ppFilterVisibleLogDetails(l);
                return `
                <tr class="hover:bg-slate-50 align-top">
                  <td class="px-3 py-2 text-slate-500 whitespace-nowrap font-mono text-[11px]">${new Date(l.timestamp).toLocaleString()}</td>
                  <td class="px-3 py-2 font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(l.user)}</td>
                  <td class="px-3 py-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px]">${escapeHtml(l.type)}</span></td>
                  <td class="px-3 py-2 text-slate-800">
                    <div>${escapeHtml(ppSanitizeChangeLogSummary(l.summary, l.type))}</div>
                    ${renderChangeLogEntryDetailsHtml(visDetails, forceOpen)}
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>`;
        return;
      }

      // Grouped mode: group consecutive entries sharing local day + type + user + entity (within 30m burst)
      const groups = [];
      slice.forEach(l => {
        const tsMs = Date.parse(l.timestamp) || 0;
        const dayKey = l.timestamp ? String(l.timestamp).slice(0, 10) : '';
        const entKey = String(l.entity || '').trim();
        const gKey = `${dayKey}::${l.type}::${l.user}::${entKey}`;
        const prev = groups[groups.length - 1];
        if (prev && prev.key === gKey && Math.abs(prev.lastMs - tsMs) <= 30 * 60 * 1000) {
          prev.items.push(l);
          prev.lastMs = tsMs;
        } else {
          groups.push({ key: gKey, type: l.type, user: l.user, entity: entKey, firstMs: tsMs, lastMs: tsMs, items: [l] });
        }
      });

      container.innerHTML = groups.map(g => {
        if (g.items.length === 1) {
          const l = g.items[0];
          const visDetails = ppFilterVisibleLogDetails(l);
          return `
            <div class="px-3 py-2 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50/70 text-xs space-y-1">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2 min-w-0">
                  <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px]">${escapeHtml(l.type)}</span>
                  <span class="font-semibold text-slate-700">${escapeHtml(l.user)}</span>
                  <span class="text-slate-800 break-words">${escapeHtml(ppSanitizeChangeLogSummary(l.summary, l.type))}</span>
                </div>
                <span class="text-slate-400 font-mono text-[10.5px] whitespace-nowrap">${new Date(l.timestamp).toLocaleString()}</span>
              </div>
              ${renderChangeLogEntryDetailsHtml(visDetails, forceOpen)}
            </div>`;
        }
        const latestTs = new Date(g.items[0].timestamp).toLocaleString();
        const oldestTime = new Date(g.items[g.items.length - 1].timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const latestSummary = ppSanitizeChangeLogSummary(g.items[0].summary, g.type);
        return `
          <details class="pp-log-group text-xs" ${forceOpen ? 'open' : ''}>
            <summary class="px-3 py-2 bg-slate-50/80 hover:bg-slate-100/70 flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2 min-w-0">
                <span class="pp-log-chev inline-block text-slate-400 transition-transform">&#9656;</span>
                <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[10px]">${escapeHtml(g.type)} &times;${g.items.length}</span>
                <span class="font-semibold text-slate-700">${escapeHtml(g.user)}</span>
                ${g.entity ? `<span class="font-semibold text-slate-800">${escapeHtml(g.entity)}</span>` : ''}
                <span class="text-slate-500 truncate max-w-md">${escapeHtml(latestSummary)}</span>
              </div>
              <span class="text-slate-400 font-mono text-[10.5px] whitespace-nowrap">${oldestTime} – ${latestTs}</span>
            </summary>
            <div class="divide-y divide-slate-100 border-t border-slate-200/80">
              ${g.items.map(l => {
                const visDetails = ppFilterVisibleLogDetails(l);
                return `
                  <div class="px-3 py-2 bg-white space-y-1">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-slate-800 break-words">${escapeHtml(ppSanitizeChangeLogSummary(l.summary, l.type))}</span>
                      <span class="text-slate-400 font-mono text-[10.5px] whitespace-nowrap">${new Date(l.timestamp).toLocaleTimeString()}</span>
                    </div>
                    ${renderChangeLogEntryDetailsHtml(visDetails, forceOpen)}
                  </div>`;
              }).join('')}
            </div>
          </details>`;
      }).join('');
    }


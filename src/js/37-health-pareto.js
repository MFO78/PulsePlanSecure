/* Pareto Analysis two-frame row for the Health & Evolution dashboard.
 * Uses the exact same 2:1 desktop grid (lg:grid-cols-3: 2/3 chart frame + 1/3 side data frame)
 * as Organisation Load vs. Variable Capacity + Department Health (Avg & Peak).
 * Locks SVG viewBox strictly to #healthSvgChart (fixed width & height) so zoom never changes across categories.
 * Displays concise project/department/consultant/period codes on the x-axis (full names in tooltips & side table).
 * Renders persistent coloured code pills in Pareto Breakdown and shows all rows without vertical scrolling.
 * Includes External / Consultant Costs (db.externalCosts) in Planned Cost mode across all groupings.
 * Safe in Node.js test environments (guards document/head). */
(function ppHealthParetoModule() {
  if (typeof document === 'undefined' || !document.head) return;

  const STYLE_ID = 'pp-health-pareto-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #ppHealthParetoCard .pp-hp-chip {
        display: inline-flex;
        align-items: center;
        padding: .22rem .55rem;
        border-radius: 9999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #475569;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color .12s, color .12s, border-color .12s;
      }
      #ppHealthParetoCard .pp-hp-chip:hover { background: #f1f5f9; color: #0f172a; }
      #ppHealthParetoCard .pp-hp-chip.is-active { background: #eef2ff; border-color: #6366f1; color: #3730a3; }
      #ppHealthParetoCard .pp-hp-chip:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
      #ppHealthParetoCard .pp-hp-code-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: .05rem .42rem;
        border-radius: 9999px;
        font-size: 10px;
        font-weight: 700;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        line-height: 1.3;
        margin-right: .35rem;
        vertical-align: middle;
        border: 1px solid transparent;
      }
      #ppHealthParetoCard .pp-hp-badge-vital { display: inline-block; padding: .08rem .4rem; border-radius: 9999px; font-size: 9.5px; font-weight: 700; background: #eef2ff; color: #3730a3; }
      #ppHealthParetoCard .pp-hp-badge-tail { display: inline-block; padding: .08rem .4rem; border-radius: 9999px; font-size: 9.5px; font-weight: 600; background: #f1f5f9; color: #64748b; }
      html.dark #ppHealthParetoCard .pp-hp-chip, body.dark #ppHealthParetoCard .pp-hp-chip { background: #0f172a; border-color: #475569; color: #cbd5e1; }
      html.dark #ppHealthParetoCard .pp-hp-chip:hover, body.dark #ppHealthParetoCard .pp-hp-chip:hover { background: #334155; color: #f8fafc; }
      html.dark #ppHealthParetoCard .pp-hp-chip.is-active, body.dark #ppHealthParetoCard .pp-hp-chip.is-active { background: rgba(79, 70, 229, .3); border-color: #818cf8; color: #c7d2fe; }
      html.dark #ppHealthParetoCard .pp-hp-badge-vital, body.dark #ppHealthParetoCard .pp-hp-badge-vital { background: rgba(99, 102, 241, .28); color: #c7d2fe; }
      html.dark #ppHealthParetoCard .pp-hp-badge-tail, body.dark #ppHealthParetoCard .pp-hp-badge-tail { background: #334155; color: #cbd5e1; }
    `;
    document.head.appendChild(style);
  }

  const state = {
    groupBy: 'projects', // 'projects' | 'departments' | 'periods'
    metric: 'effort',    // 'effort' | 'cost'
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

  function codePillStyle(hex) {
    const c = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? hex : '#6366f1';
    return `background-color:${c}1a;border-color:${c}66;color:${c};`;
  }

  function getExternalCostsList(db) {
    if (!db || typeof db !== 'object') return [];
    if (Array.isArray(db.externalCosts) && db.externalCosts.length) return db.externalCosts;
    if (db.settings && Array.isArray(db.settings.externalCosts) && db.settings.externalCosts.length) return db.settings.externalCosts;
    return [];
  }

  function matchExternalCostForPeriod(cost, pk, timeUnit) {
    const p = String((cost && cost.period) || '').trim();
    const amt = Number(cost && cost.amount) || 0;
    if (!p || amt <= 0) return 0;
    if (p === pk) return amt;
    const isMonthPeriod = /^\d{4}-\d{2}$/.test(p);
    const isWeekPeriod = /^\d{4}-W\d{2}$/i.test(p);
    if (timeUnit === 'week' && isMonthPeriod && typeof getWeeksInMonth === 'function') {
      const wks = getWeeksInMonth(p);
      if (Array.isArray(wks) && wks.includes(pk) && wks.length > 0) {
        return amt / wks.length;
      }
    }
    if (timeUnit === 'month' && isWeekPeriod && typeof getWeekOwningMonth === 'function') {
      if (getWeekOwningMonth(p.toUpperCase()) === pk) {
        return amt;
      }
    }
    return 0;
  }

  function canUseCost(db) {
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return false;
    const hasRates = typeof hasAnyDayRates === 'function' && hasAnyDayRates(db);
    const hasExt = getExternalCostsList(db).some((c) => Number(c && c.amount) > 0);
    return hasRates || hasExt;
  }

  function computeItems(db, periods, visibleDepts, visibleProjs) {
    const useCost = state.metric === 'cost' && canUseCost(db);
    const dpw = Number(db?.settings?.daysPerWeek) || 5;
    const rateByDept = new Map(visibleDepts.map((d) => [d.id, Number(d.dayRate) || 0]));
    const timeUnit = (typeof ui !== 'undefined' && ui && ui.timeUnit) ? ui.timeUnit : 'month';
    const visibleProjIds = new Set(visibleProjs.map((p) => p.id));
    const projById = new Map(visibleProjs.map((p) => [p.id, p]));
    const extCosts = useCost
      ? getExternalCostsList(db).filter((c) => c && visibleProjIds.has(c.projectId) && Number(c.amount) > 0)
      : [];

    function cellVal(deptId, projId, pk) {
      if (typeof getAllocationForPeriod !== 'function') return 0;
      const alloc = getAllocationForPeriod(deptId, projId, pk, timeUnit, db.allocations);
      const fte = alloc ? (Number(alloc.avgFte) || 0) : 0;
      if (fte <= 0) return 0;
      if (useCost) {
        const rate = rateByDept.get(deptId) || 0;
        if (rate <= 0) return 0;
        const days = typeof fteToDisplayValue === 'function'
          ? fteToDisplayValue(fte, pk, timeUnit, 'days')
          : fte * dpw;
        return days * rate;
      }
      return typeof fteToDisplayValue === 'function'
        ? fteToDisplayValue(fte, pk, timeUnit)
        : fte;
    }

    const raw = [];
    if (state.groupBy === 'projects') {
      visibleProjs.forEach((p) => {
        let val = 0;
        visibleDepts.forEach((d) => {
          periods.forEach((pk) => { val += cellVal(d.id, p.id, pk); });
        });
        if (useCost) {
          extCosts.forEach((c) => {
            if (c.projectId !== p.id) return;
            const hasPeriod = Boolean(String(c.period || '').trim());
            if (!hasPeriod) {
              val += Number(c.amount) || 0;
            } else {
              periods.forEach((pk) => { val += matchExternalCostForPeriod(c, pk, timeUnit); });
            }
          });
        }
        if (val > 0.005) raw.push({ id: p.id, code: p.code || p.name || p.id, name: p.name || p.id, color: p.color || '#6366f1', val });
      });
    } else if (state.groupBy === 'departments') {
      visibleDepts.forEach((d) => {
        let val = 0;
        visibleProjs.forEach((p) => {
          periods.forEach((pk) => { val += cellVal(d.id, p.id, pk); });
        });
        if (val > 0.005) raw.push({ id: d.id, code: d.code || d.name || d.id, name: d.name || d.id, color: d.color || '#6366f1', val });
      });
      if (useCost) {
        const extGrouped = new Map();
        extCosts.forEach((c) => {
          const hasPeriod = Boolean(String(c.period || '').trim());
          let amt = 0;
          if (!hasPeriod) {
            amt = Number(c.amount) || 0;
          } else {
            periods.forEach((pk) => { amt += matchExternalCostForPeriod(c, pk, timeUnit); });
          }
          if (amt <= 0.005) return;
          const proj = projById.get(c.projectId);
          const projCode = (proj && (proj.code || proj.name)) || c.projectId;
          const lbl = String(c.label || 'External Consultant').trim();
          const key = `${c.projectId}::${lbl.toLowerCase()}`;
          if (!extGrouped.has(key)) {
            extGrouped.set(key, {
              id: `ext_${c.id}`,
              code: `EXT:${projCode}`,
              name: `${lbl} (${projCode})`,
              color: '#0ea5e9',
              val: 0,
            });
          }
          extGrouped.get(key).val += amt;
        });
        extGrouped.forEach((entry) => raw.push(entry));
      }
    } else {
      periods.forEach((pk) => {
        let val = 0;
        visibleDepts.forEach((d) => {
          visibleProjs.forEach((p) => { val += cellVal(d.id, p.id, pk); });
        });
        if (useCost) {
          extCosts.forEach((c) => { val += matchExternalCostForPeriod(c, pk, timeUnit); });
        }
        if (val > 0.005) {
          const hdr = typeof formatPeriodHeader === 'function' ? formatPeriodHeader(pk, timeUnit) : { title: pk, shortTitle: pk };
          raw.push({ id: pk, code: hdr.shortTitle || hdr.title || pk, name: hdr.title || pk, color: '#6366f1', val });
        }
      });
    }

    raw.sort((a, b) => b.val - a.val);
    const total = raw.reduce((acc, r) => acc + r.val, 0);
    let running = 0;
    let vitalCount = 0;
    let vitalPct = 0;
    const rows = raw.map((r, idx) => {
      const share = total > 0 ? (r.val / total) * 100 : 0;
      const prevCum = total > 0 ? (running / total) * 100 : 0;
      running += r.val;
      const cum = total > 0 ? (running / total) * 100 : 0;
      const isVital = idx === 0 || prevCum < 80;
      if (isVital) {
        vitalCount++;
        vitalPct = Math.round(cum);
      }
      return { ...r, rank: idx + 1, share, cum, isVital };
    });

    return { rows, total, vitalCount, vitalPct, useCost };
  }

  function formatMetric(val, useCost, db) {
    if (useCost) {
      return typeof formatCurrency === 'function' ? formatCurrency(Math.round(val), db) : String(Math.round(val));
    }
    return typeof formatValue === 'function' ? formatValue(val) : (Math.round(val * 10) / 10).toString();
  }

  function getReferenceChartDims() {
    const refSvg = document.querySelector('#healthSvgChart svg');
    if (refSvg) {
      const vb = String(refSvg.getAttribute('viewBox') || '').trim().split(/\s+/);
      if (vb.length === 4) {
        const w = Number(vb[2]);
        const h = Number(vb[3]);
        if (Number.isFinite(w) && w >= 520 && Number.isFinite(h) && h >= 180) {
          return { width: w, height: h };
        }
      }
    }
    return { width: 720, height: 240 };
  }

  function buildSvg(rows, total, useCost, db) {
    if (!rows.length) return '';
    const displayRows = rows.slice(0, 12);
    const dark = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode);
    const { width, height } = getReferenceChartDims();
    const pad = { top: 26, right: 38, bottom: 34, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const maxVal = Math.max(1, displayRows[0].val) * 1.15;

    const yBar = (v) => pad.top + plotH - (v / maxVal) * plotH;
    const yPct = (p) => pad.top + plotH - (Math.min(100, p) / 100) * plotH;
    const slotW = plotW / displayRows.length;
    const barW = Math.min(42, slotW * 0.56);

    const gridCol = dark ? '#334155' : '#e2e8f0';
    const axisCol = dark ? '#94a3b8' : '#64748b';
    const labelCol = dark ? '#cbd5e1' : '#475569';
    const lineCol = '#f59e0b';
    const refCol = '#ef4444';

    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const pct = i * 25;
      const y = yPct(pct);
      grid += `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="${gridCol}" stroke-dasharray="${i === 0 ? '' : '3,3'}" />`;
      grid += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="${axisCol}">${esc(useCost ? formatMetric(val, true, db) : (typeof formatValue === 'function' ? formatValue(val, ui && ui.manpowerUnit, false) : Math.round(val)))}</text>`;
      grid += `<text x="${width - pad.right + 6}" y="${y + 4}" text-anchor="start" font-size="10" fill="${axisCol}">${pct}%</text>`;
    }
    const y80 = yPct(80);
    grid += `<line x1="${pad.left}" y1="${y80}" x2="${width - pad.right}" y2="${y80}" stroke="${refCol}" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.8" />`;
    grid += `<text x="${pad.left + 6}" y="${y80 - 5}" font-size="10" font-weight="700" fill="${refCol}">80%</text>`;

    let bars = '';
    const pts = [];
    displayRows.forEach((r, idx) => {
      const cx = pad.left + idx * slotW + slotW / 2;
      const x = cx - barW / 2;
      const y = yBar(r.val);
      const h = Math.max(2, pad.top + plotH - y);
      const fill = r.isVital ? '#6366f1' : (dark ? '#475569' : '#cbd5e1');
      const axisLbl = r.code || r.name;
      const tip = `[${axisLbl}] ${r.name}: ${formatMetric(r.val, useCost, db)} (${Math.round(r.share)}% share, ${Math.round(r.cum)}% cumulative)`;
      bars += `<g><rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" fill="${fill}" opacity="0.92"><title>${esc(tip)}</title></rect>`;
      bars += `<text x="${cx}" y="${height - 14}" text-anchor="middle" font-size="10" font-weight="600" fill="${labelCol}">${esc(axisLbl)}</text></g>`;
      pts.push({ cx, cy: yPct(r.cum), tip });
    });

    const poly = `<polyline fill="none" stroke="${lineCol}" stroke-width="2.5" stroke-dasharray="6,4" points="${pts.map((p) => `${p.cx},${p.cy}`).join(' ')}" />`;
    const dots = pts.map((p) => `<circle cx="${p.cx}" cy="${p.cy}" r="3.5" fill="${dark ? '#0f172a' : '#ffffff'}" stroke="${lineCol}" stroke-width="2"><title>${esc(p.tip)}</title></circle>`).join('');

    const svgMinWCls = width > 520 ? 'min-w-[480px]' : 'min-w-0';
    const groupLbl = state.groupBy === 'departments' ? 'departments and consultants' : state.groupBy;
    return `<svg role="img" aria-label="Pareto chart of ${esc(groupLbl)} by ${useCost ? 'planned cost' : 'allocation effort'}" viewBox="0 0 ${width} ${height}" class="w-full ${svgMinWCls} h-auto">${grid}${bars}${poly}${dots}</svg>`;
  }

  function renderHealthPareto() {
    if (typeof getActiveDB !== 'function' || typeof getVisiblePeriods !== 'function') return;
    const anchor = document.getElementById('healthCapacityHeatmap');
    if (!anchor) return;
    const anchorCard = anchor.closest('div.bg-white, section') || anchor.parentElement;
    if (!anchorCard || !anchorCard.parentElement) return;

    let card = document.getElementById('ppHealthParetoCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'ppHealthParetoCard';
      card.className = 'grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4 items-start';
      anchorCard.insertAdjacentElement('afterend', card);
    } else {
      card.className = 'grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4 items-start';
    }

    const db = getActiveDB();
    const periods = getVisiblePeriods();
    const visibleDepts = (db.departments || []).filter((d) => !ui || ui.filterDept === 'all' || d.id === ui.filterDept);
    const visibleProjs = (db.projects || []).filter((p) => {
      if (!p || p.archived) return false;
      if (typeof isNonFteProject === 'function' && isNonFteProject(p)) return false;
      if (typeof isProjectIncludedInPlan === 'function' && !isProjectIncludedInPlan(p)) return false;
      if (ui && ui.filterProj !== 'all' && p.id !== ui.filterProj) return false;
      return true;
    });

    const costAllowed = canUseCost(db);
    if (state.metric === 'cost' && !costAllowed) state.metric = 'effort';

    const { rows, total, vitalCount, vitalPct, useCost } = computeItems(db, periods, visibleDepts, visibleProjs);

    const groupChips = [
      ['projects', 'Projects'],
      ['departments', 'Departments & Consultants'],
      ['periods', 'Periods'],
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.groupBy === k ? 'is-active' : ''}" data-hp-group="${k}">${lbl}</button>`).join('');

    const metricChips = [
      ['effort', 'Allocation'],
      ...(costAllowed ? [['cost', 'Planned Cost']] : []),
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.metric === k ? 'is-active' : ''}" data-hp-metric="${k}">${lbl}</button>`).join('');

    const colHeader = state.groupBy === 'projects' ? 'Project' : state.groupBy === 'departments' ? 'Department / Consultant' : 'Period';

    const tableRows = rows.map((r) => `
      <tr class="border-b border-slate-100">
        <td class="px-2 py-1.5 font-semibold text-slate-800 truncate max-w-[160px]" title="${esc(r.name)}"><span class="pp-hp-code-pill" style="${codePillStyle(r.color)}">${esc(r.code)}</span>${esc(r.name)}</td>
        <td class="px-2 py-1.5 text-right tabular-nums font-bold whitespace-nowrap">${esc(formatMetric(r.val, useCost, db))}</td>
        <td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">${r.share.toFixed(0)}%</td>
        <td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">${r.cum.toFixed(0)}%</td>
        <td class="px-2 py-1.5 text-center whitespace-nowrap"><span class="${r.isVital ? 'pp-hp-badge-vital' : 'pp-hp-badge-tail'}">${r.isVital ? '80%' : 'Tail'}</span></td>
      </tr>`).join('');

    const leftFrameHtml = `
      <div class="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 md:p-5 shadow-xs space-y-3 min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold text-slate-900">Pareto Analysis (80/20 Drivers)</h3>
            <p class="text-[11px] text-slate-500">Top contributors driving 80% of ${useCost ? 'planned cost (incl. external consultants)' : 'allocation effort'}.</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto grouping">${groupChips}</div>
            <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto metric">${metricChips}</div>
          </div>
        </div>
        <div class="overflow-x-auto">
          ${rows.length ? buildSvg(rows, total, useCost, db) : '<p class="text-xs text-slate-400 py-8 text-center">No allocation data in the current scope.</p>'}
        </div>
      </div>`;

    const rightFrameHtml = `
      <div class="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 shadow-xs space-y-3 min-w-0 flex flex-col">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">Pareto Breakdown</h3>
            <p class="text-[11px] text-slate-500">${rows.length ? `Top ${vitalCount} of ${rows.length} drive ${vitalPct}%` : 'No active contributors'}</p>
          </div>
          ${rows.length ? `<span class="text-xs font-extrabold tabular-nums text-indigo-600">${esc(formatMetric(total, useCost, db))}</span>` : ''}
        </div>
        ${rows.length ? `
          <div class="overflow-x-auto rounded-xl border border-slate-200">
            <table class="w-full text-[11px] text-left">
              <caption class="sr-only">Pareto breakdown by ${esc(colHeader)}</caption>
              <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th scope="col" class="px-2 py-1.5">${colHeader}</th>
                  <th scope="col" class="px-2 py-1.5 text-right">${useCost ? 'Cost' : 'Alloc'}</th>
                  <th scope="col" class="px-2 py-1.5 text-right">Share</th>
                  <th scope="col" class="px-2 py-1.5 text-right">Cum.</th>
                  <th scope="col" class="px-2 py-1.5 text-center">Class</th>
                </tr>
              </thead>
              <tbody>
                ${tableRows}
                <tr class="bg-slate-50 font-extrabold border-t-2 border-slate-200" data-sort-pin="1">
                  <td class="px-2 py-1.5">TOTAL</td>
                  <td class="px-2 py-1.5 text-right tabular-nums">${esc(formatMetric(total, useCost, db))}</td>
                  <td class="px-2 py-1.5 text-right tabular-nums">100%</td>
                  <td class="px-2 py-1.5 text-right tabular-nums">100%</td>
                  <td class="px-2 py-1.5 text-center">${vitalCount}/${rows.length}</td>
                </tr>
              </tbody>
            </table>
          </div>` : '<p class="text-xs text-slate-400 py-4 text-center">No data to display.</p>'}
      </div>`;

    card.innerHTML = leftFrameHtml + rightFrameHtml;

    if (!card.__ppWired) {
      card.__ppWired = true;
      card.addEventListener('click', (e) => {
        const gBtn = e.target && e.target.closest ? e.target.closest('button[data-hp-group]') : null;
        if (gBtn) {
          state.groupBy = gBtn.getAttribute('data-hp-group');
          renderHealthPareto();
          return;
        }
        const mBtn = e.target && e.target.closest ? e.target.closest('button[data-hp-metric]') : null;
        if (mBtn) {
          state.metric = mBtn.getAttribute('data-hp-metric');
          renderHealthPareto();
        }
      });
    }
  }

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try { renderHealthPareto(); } catch (_e) {}
      return res;
    };
  }

  globalThis.ppRenderHealthPareto = renderHealthPareto;
})();

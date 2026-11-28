/* Pareto Analysis card for the Health & Evolution dashboard.
 * Groups by Projects, Departments & Consultants, or Periods across Allocation and Planned Cost (Finance-gated).
 * Matches the scale, typography, and proportions of the Organisation Load vs. Variable Capacity chart.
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
        padding: .24rem .6rem;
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
      #ppHealthParetoCard .pp-hp-badge-vital { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 700; background: #eef2ff; color: #3730a3; }
      #ppHealthParetoCard .pp-hp-badge-tail { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 600; background: #f1f5f9; color: #64748b; }
      #ppHealthParetoCard .pp-hp-svg-wrap svg { max-height: 240px; width: 100%; height: auto; display: block; margin: 0 auto; }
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

  function canUseCost(db) {
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return false;
    return typeof hasAnyDayRates === 'function' && hasAnyDayRates(db);
  }

  function computeItems(db, periods, visibleDepts, visibleProjs) {
    const useCost = state.metric === 'cost' && canUseCost(db);
    const dpw = Number(db?.settings?.daysPerWeek) || 5;
    const rateByDept = new Map(visibleDepts.map((d) => [d.id, Number(d.dayRate) || 0]));
    const timeUnit = (typeof ui !== 'undefined' && ui && ui.timeUnit) ? ui.timeUnit : 'month';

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
        if (val > 0.005) raw.push({ id: p.id, code: p.code || '', name: p.name || p.id, color: p.color || '#6366f1', val });
      });
    } else if (state.groupBy === 'departments') {
      visibleDepts.forEach((d) => {
        let val = 0;
        visibleProjs.forEach((p) => {
          periods.forEach((pk) => { val += cellVal(d.id, p.id, pk); });
        });
        if (val > 0.005) raw.push({ id: d.id, code: d.code || '', name: d.name || d.id, color: d.color || '#6366f1', val });
      });
    } else {
      periods.forEach((pk) => {
        let val = 0;
        visibleDepts.forEach((d) => {
          visibleProjs.forEach((p) => { val += cellVal(d.id, p.id, pk); });
        });
        if (val > 0.005) {
          const hdr = typeof formatPeriodHeader === 'function' ? formatPeriodHeader(pk, timeUnit) : { title: pk };
          raw.push({ id: pk, code: pk, name: hdr.title || pk, color: '#6366f1', val });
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

  function buildSvg(rows, total, useCost, db) {
    if (!rows.length) return '';
    const displayRows = rows.slice(0, 14);
    const dark = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode);
    const width = Math.max(520, displayRows.length * 72);
    const height = 240;
    const pad = { top: 26, right: 44, bottom: 34, left: 48 };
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
      grid += `<text x="${width - pad.right + 8}" y="${y + 4}" text-anchor="start" font-size="10" fill="${axisCol}">${pct}%</text>`;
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
      const shortLbl = r.name.length > 10 ? r.name.slice(0, 9) + '\u2026' : r.name;
      const tip = `${r.name}: ${formatMetric(r.val, useCost, db)} (${Math.round(r.share)}% share, ${Math.round(r.cum)}% cumulative)`;
      bars += `<g><rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" fill="${fill}" opacity="0.92"><title>${esc(tip)}</title></rect>`;
      bars += `<text x="${cx}" y="${height - 14}" text-anchor="middle" font-size="10" font-weight="600" fill="${labelCol}">${esc(shortLbl)}</text></g>`;
      pts.push({ cx, cy: yPct(r.cum), tip });
    });

    const poly = `<polyline fill="none" stroke="${lineCol}" stroke-width="2.5" stroke-dasharray="6,4" points="${pts.map((p) => `${p.cx},${p.cy}`).join(' ')}" />`;
    const dots = pts.map((p) => `<circle cx="${p.cx}" cy="${p.cy}" r="3.5" fill="${dark ? '#0f172a' : '#ffffff'}" stroke="${lineCol}" stroke-width="2"><title>${esc(p.tip)}</title></circle>`).join('');

    const svgMinWCls = displayRows.length > 6 ? 'min-w-[480px]' : 'min-w-0';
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
      card.className = 'bg-white rounded-2xl border border-slate-200 p-4 md:p-5 shadow-xs space-y-3 mt-4';
      anchorCard.insertAdjacentElement('afterend', card);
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
    const top = rows[0] || null;

    const groupChips = [
      ['projects', 'Projects'],
      ['departments', 'Departments & Consultants'],
      ['periods', 'Periods'],
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.groupBy === k ? 'is-active' : ''}" data-hp-group="${k}">${lbl}</button>`).join('');

    const metricChips = [
      ['effort', 'Allocation'],
      ...(costAllowed ? [['cost', 'Planned Cost']] : []),
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.metric === k ? 'is-active' : ''}" data-hp-metric="${k}">${lbl}</button>`).join('');

    const kpisHtml = rows.length ? `
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total ${useCost ? 'Planned Cost' : 'Allocation'}</div>
          <div class="text-base font-extrabold text-slate-900 tabular-nums mt-0.5">${esc(formatMetric(total, useCost, db))}</div>
          <div class="text-[11px] text-slate-500">${rows.length} active contributor${rows.length === 1 ? '' : 's'}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Vital Few (80/20)</div>
          <div class="text-base font-extrabold text-indigo-600 tabular-nums mt-0.5">Top ${vitalCount} of ${rows.length}</div>
          <div class="text-[11px] text-slate-500">Drive ${vitalPct}% of total</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Top Driver</div>
          <div class="text-base font-extrabold text-slate-900 truncate mt-0.5">${esc(top.name)}</div>
          <div class="text-[11px] text-slate-500 tabular-nums">${esc(formatMetric(top.val, useCost, db))} (${Math.round(top.share)}%)</div>
        </div>
      </div>` : '';

    const tableRows = rows.map((r) => `
      <tr class="border-b border-slate-100">
        <td class="px-3 py-1.5 text-center tabular-nums text-slate-500">${r.rank}</td>
        <td class="px-3 py-1.5 font-semibold text-slate-800">${esc(r.name)}</td>
        <td class="px-3 py-1.5 text-right tabular-nums font-bold">${esc(formatMetric(r.val, useCost, db))}</td>
        <td class="px-3 py-1.5 text-right tabular-nums">${r.share.toFixed(1)}%</td>
        <td class="px-3 py-1.5 text-right tabular-nums">${r.cum.toFixed(1)}%</td>
        <td class="px-3 py-1.5 text-center"><span class="${r.isVital ? 'pp-hp-badge-vital' : 'pp-hp-badge-tail'}">${r.isVital ? 'Vital Few' : 'Tail'}</span></td>
      </tr>`).join('');

    const colHeader = state.groupBy === 'projects' ? 'Project' : state.groupBy === 'departments' ? 'Department / Consultant' : 'Period';
    const bodyHtml = rows.length ? `
      ${kpisHtml}
      <div class="pp-hp-svg-wrap overflow-x-auto rounded-xl border border-slate-200 p-2 bg-white">${buildSvg(rows, total, useCost, db)}</div>
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left">
          <caption class="sr-only">Pareto breakdown by ${esc(colHeader)}</caption>
          <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th scope="col" class="px-3 py-2 text-center">#</th>
              <th scope="col" class="px-3 py-2">${colHeader}</th>
              <th scope="col" class="px-3 py-2 text-right">${useCost ? 'Planned Cost' : 'Allocation'}</th>
              <th scope="col" class="px-3 py-2 text-right">Share %</th>
              <th scope="col" class="px-3 py-2 text-right">Cum. %</th>
              <th scope="col" class="px-3 py-2 text-center">Class</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
            <tr class="bg-slate-50 font-extrabold border-t-2 border-slate-200" data-sort-pin="1">
              <td class="px-3 py-2 text-center"></td>
              <td class="px-3 py-2">TOTAL</td>
              <td class="px-3 py-2 text-right tabular-nums">${esc(formatMetric(total, useCost, db))}</td>
              <td class="px-3 py-2 text-right tabular-nums">100.0%</td>
              <td class="px-3 py-2 text-right tabular-nums">100.0%</td>
              <td class="px-3 py-2 text-center">Top ${vitalCount} = ${vitalPct}%</td>
            </tr>
          </tbody>
        </table>
      </div>` : '<p class="text-xs text-slate-400 py-4 text-center">No allocation data in the current scope for Pareto analysis.</p>';

    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">Pareto Analysis (80/20 Drivers)</h3>
          <p class="text-[11px] text-slate-500">Identify the vital few contributors driving 80% of ${useCost ? 'planned cost' : 'allocation effort'} in the active scope.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto grouping">${groupChips}</div>
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto metric">${metricChips}</div>
        </div>
      </div>
      ${bodyHtml}
    `;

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

/* Health & Evolution Pareto (80/20 Drivers) PDF Export Option.
 * Adds a "Health & Evolution Pareto (80/20)" master checkbox to the Export Comprehensive PDF Report modal, with a
 * sub-group to choose which Pareto analyses to include (Projects, Departments & Consultants, Periods) and which metric
 * to use (as shown on screen, Allocation effort or Planned cost). Every selected grouping is appended as its own page:
 * a vector-drawn Pareto Analysis chart (Internal indigo-500 #6366f1 + Consultants sky-500 #0ea5e9, matching Spending
 * Split by Period) plus the Pareto Breakdown table, after the generated jsPDF document's regular pages.
 * Both regular pages and appended Pareto pages share the unified footer pass emitted by 08-export-pdf.js (`beforePdfFooters`).
 * Safe in Node.js test environments (guards document/window). */
(function ppParetoPdfModule() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const PARETO_GROUPS = [
    ['projects', 'Projects'],
    ['departments', 'Departments & Consultants'],
    ['periods', 'Periods'],
  ];
  const PARETO_METRICS = [
    ['screen', 'As shown on screen'],
    ['effort', 'Allocation effort'],
    ['cost', 'Planned cost'],
  ];

  let paretoChoice = true;
  if (typeof ui !== 'undefined' && ui && ui.pdfOptions && ui.pdfOptions.includePareto === false) paretoChoice = false;
  let paretoGroups = null; // null = not chosen yet (default to the grouping shown on screen)
  let paretoMetric = 'screen';
  if (typeof ui !== 'undefined' && ui && ui.pdfOptions) {
    if (Array.isArray(ui.pdfOptions.paretoGroups)) {
      paretoGroups = ui.pdfOptions.paretoGroups.filter((g) => PARETO_GROUPS.some(([k]) => k === g));
    }
    if (PARETO_METRICS.some(([k]) => k === ui.pdfOptions.paretoMetric)) paretoMetric = ui.pdfOptions.paretoMetric;
  }

  function activeScreenGroup() {
    const el = document.querySelector('#ppHealthParetoCard [data-hp-group].is-active');
    const g = el ? el.getAttribute('data-hp-group') : '';
    return PARETO_GROUPS.some(([k]) => k === g) ? g : 'projects';
  }

  function activeScreenMetric() {
    const el = document.querySelector('#ppHealthParetoCard [data-hp-metric].is-active');
    const m = el ? el.getAttribute('data-hp-metric') : '';
    return m === 'cost' ? 'cost' : 'effort';
  }

  function persistParetoOptions() {
    if (typeof ui === 'undefined' || !ui) return;
    if (!ui.pdfOptions) ui.pdfOptions = {};
    ui.pdfOptions.includePareto = paretoChoice;
    ui.pdfOptions.paretoGroups = paretoGroups ? paretoGroups.slice() : null;
    ui.pdfOptions.paretoMetric = paretoMetric;
  }

  function injectParetoCheckbox() {
    const target = document.getElementById('pdfIncDeptHealth');
    if (!target) return;
    const financeOk = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
    if (!financeOk && paretoMetric === 'cost') paretoMetric = 'screen';
    if (document.getElementById('pdfIncPareto')) {
      const existingSel = document.getElementById('pdfParetoMetric');
      if (existingSel) {
        const costOpt = existingSel.querySelector('option[value="cost"]');
        if (costOpt) costOpt.disabled = !financeOk;
        if (!financeOk && existingSel.value === 'cost') {
          existingSel.value = 'screen';
          persistParetoOptions();
        }
      }
      return;
    }
    const grid = target.closest('div.grid');
    if (!grid) return;

    if (!paretoGroups) paretoGroups = [activeScreenGroup()];

    const groupBoxes = PARETO_GROUPS.map(([k, lbl]) => `
      <label class="inline-flex items-center gap-1.5 cursor-pointer">
        <input type="checkbox" data-pp-pareto-group="${k}" ${paretoGroups.includes(k) ? 'checked' : ''} class="rounded text-indigo-600" />
        <span class="font-medium text-slate-700">${lbl.replace(/&/g, '&amp;')}</span>
      </label>`).join('');
    const metricOpts = PARETO_METRICS.map(([k, lbl]) => {
      const disabled = k === 'cost' && !financeOk ? 'disabled' : '';
      return `<option value="${k}" ${paretoMetric === k ? 'selected' : ''} ${disabled}>${lbl}</option>`;
    }).join('');

    const wrap = document.createElement('div');
    wrap.setAttribute('data-pp-pareto-pdf', '1');
    wrap.style.gridColumn = '1 / -1';
    wrap.innerHTML = `
      <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
        <input id="pdfIncPareto" type="checkbox" ${paretoChoice ? 'checked' : ''} class="rounded text-indigo-600" />
        <span class="font-semibold text-slate-800">Health &amp; Evolution Pareto (80/20)</span>
      </label>
      <div id="pdfParetoOptions" role="group" aria-label="Pareto analyses to include in the PDF" class="mt-1.5 ml-3 pl-3 border-l-2 border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
        <span class="font-semibold text-slate-500">Include:</span>
        ${groupBoxes}
        <label class="inline-flex items-center gap-1.5">
          <span class="font-semibold text-slate-500">Metric:</span>
          <select id="pdfParetoMetric" class="px-1.5 py-0.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-[11px]">${metricOpts}</select>
        </label>
        <span class="basis-full text-[10.5px] text-slate-400">Each ticked analysis is added as its own page. With nothing ticked, the Pareto currently shown on screen is exported.</span>
      </div>`;

    const deptLbl = target.closest('label');
    if (deptLbl && deptLbl.parentElement === grid) {
      deptLbl.insertAdjacentElement('afterend', wrap);
    } else {
      grid.appendChild(wrap);
    }

    const master = wrap.querySelector('#pdfIncPareto');
    const subInputs = Array.from(wrap.querySelectorAll('#pdfParetoOptions input, #pdfParetoOptions select'));
    const metricSel = wrap.querySelector('#pdfParetoMetric');

    function syncDisabled() {
      subInputs.forEach((el) => {
        const keepDisabled = el.tagName === 'OPTION';
        if (!keepDisabled) el.disabled = !master.checked;
      });
      const box = wrap.querySelector('#pdfParetoOptions');
      if (box) box.style.opacity = master.checked ? '1' : '0.55';
    }

    function readSelection() {
      paretoChoice = Boolean(master.checked);
      paretoGroups = PARETO_GROUPS
        .map(([k]) => k)
        .filter((k) => {
          const el = wrap.querySelector(`[data-pp-pareto-group="${k}"]`);
          return el && el.checked;
        });
      paretoMetric = metricSel ? metricSel.value : 'screen';
      persistParetoOptions();
    }

    master.addEventListener('change', () => { syncDisabled(); readSelection(); });
    subInputs.forEach((el) => el.addEventListener('change', readSelection));
    syncDisabled();
  }

  function currentSelection() {
    const master = document.getElementById('pdfIncPareto');
    const includePareto = master ? Boolean(master.checked) : paretoChoice;
    let groups = paretoGroups ? paretoGroups.slice() : [];
    const boxes = document.querySelectorAll('[data-pp-pareto-group]');
    if (boxes.length) {
      groups = Array.from(boxes).filter((b) => b.checked).map((b) => b.getAttribute('data-pp-pareto-group'));
    }
    if (!groups.length) groups = [activeScreenGroup()];
    groups = PARETO_GROUPS.map(([k]) => k).filter((k) => groups.includes(k));
    const metricSel = document.getElementById('pdfParetoMetric');
    const metricChoice = metricSel ? metricSel.value : paretoMetric;
    const metric = metricChoice === 'screen' ? activeScreenMetric() : metricChoice;
    return { includePareto, groups, metric };
  }

  function safeTxt(s) {
    if (typeof pdfSafeText === 'function') return pdfSafeText(String(s ?? ''));
    return String(s ?? '').replace(/[^\x20-\x7E]/g, ' ');
  }

  function drawParetoPdfPage(doc, opts, groupBy, metric) {
    if (typeof globalThis.ppGetHealthParetoData !== 'function' || typeof getActiveDB !== 'function') return;
    const db = getActiveDB();
    const periods = typeof getPdfExportPeriods === 'function'
      ? getPdfExportPeriods(opts)
      : (typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : (typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : []));
    if (!db || !periods.length) return;

    const data = globalThis.ppGetHealthParetoData(db, periods, groupBy, metric);
    if (!data || !data.rows || !data.rows.length || !(data.total > 0)) return;
    const accent = typeof getWorkspaceAccentPalette === 'function'
      ? getWorkspaceAccentPalette()
      : { rgb: [79, 70, 229] };
    const accentRgb = accent.rgb || [79, 70, 229];

    doc.addPage();
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 14;
    let y = 16;

    const groupLabel = data.groupBy === 'projects'
      ? 'Projects'
      : data.groupBy === 'departments'
        ? 'Departments & Consultants'
        : 'Periods';
    const metricLabel = data.useCost ? 'Planned Cost' : 'Allocation Effort';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(`Health & Evolution: Pareto Analysis (80/20 Drivers) - ${groupLabel}`), margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      safeTxt(`Metric: ${metricLabel} | Top ${data.vitalCount} of ${data.rows.length} drive ${data.vitalPct}% of total (${data.totalFormatted})`),
      margin,
      y
    );
    y += 6;

    const chartX = margin;
    const chartY = y;
    const chartW = pageW - margin * 2;
    const chartH = 72;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(chartX, chartY, chartW, chartH, 2, 2, 'FD');

    const padL = data.useCost ? 24 : 18;
    const padR = 14;
    const padT = 10;
    const padB = 14;
    const plotX = chartX + padL;
    const plotY = chartY + padT;
    const plotW = chartW - padL - padR;
    const plotH = chartH - padT - padB;

    const isPeriods = data.groupBy === 'periods';
    const displayRows = isPeriods ? data.rows : data.rows.slice(0, 12);
    const maxVal = Math.max(1, ...displayRows.map((r) => Number(r.val) || 0)) * 1.15;
    const slotW = plotW / displayRows.length;
    const barW = Math.min(16, slotW * 0.56);

    const hasExt = data.useCost && displayRows.some((r) => (Number(r.externalVal) || 0) > 0.005);
    doc.setFontSize(7);
    let lx = chartX + chartW - 14;
    doc.setTextColor(71, 85, 105);
    doc.text('80% Line', lx, chartY + 6, { align: 'right' });
    doc.setDrawColor(239, 68, 68);
    doc.setLineWidth(0.5);
    doc.line(lx - 18, chartY + 5, lx - 13, chartY + 5);
    lx -= 24;
    doc.text('Cumulative', lx, chartY + 6, { align: 'right' });
    doc.setDrawColor(245, 158, 11);
    doc.line(lx - 21, chartY + 5, lx - 16, chartY + 5);
    lx -= 28;
    if (hasExt) {
      doc.text('Consultants', lx, chartY + 6, { align: 'right' });
      doc.setFillColor(14, 165, 233);
      doc.rect(lx - 21, chartY + 3.4, 3, 3, 'F');
      lx -= 26;
      doc.text('Internal', lx, chartY + 6, { align: 'right' });
      doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.rect(lx - 15, chartY + 3.4, 3, 3, 'F');
    }

    for (let i = 0; i <= 4; i++) {
      const pct = i * 25;
      const tickVal = (maxVal / 4) * i;
      const gy = plotY + plotH - (pct / 100) * plotH;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      const tickStr = safeTxt(data.useCost
        ? (typeof formatCurrency === 'function' ? formatCurrency(Math.round(tickVal), db) : String(Math.round(tickVal)))
        : (typeof formatValue === 'function'
            ? formatValue(tickVal, typeof ui !== 'undefined' ? ui.manpowerUnit : undefined, false)
            : String(Math.round(tickVal))));
      doc.text(tickStr, plotX - 2, gy + 1.8, { align: 'right' });
      doc.text(`${pct}%`, plotX + plotW + 2, gy + 1.8);
    }
    const y80 = plotY + plotH - 0.8 * plotH;
    doc.setDrawColor(239, 68, 68);
    doc.setLineWidth(0.45);
    doc.line(plotX, y80, plotX + plotW, y80);

    const pts = [];
    displayRows.forEach((r, idx) => {
      const cx = plotX + idx * slotW + slotW / 2;
      const bx = cx - barW / 2;
      const totalH = Math.max(1, (r.val / maxVal) * plotH);
      const extVal = data.useCost ? (Number(r.externalVal) || 0) : 0;
      const intVal = Math.max(0, r.val - extVal);
      const intH = r.val > 0 ? (intVal / r.val) * totalH : 0;
      const extH = r.val > 0 ? (extVal / r.val) * totalH : 0;

      if (intH > 0.2) {
        if (isPeriods) {
          if (r.isCurrentPeriod) doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
          else if (r.isVital) doc.setFillColor(148, 163, 184);
          else doc.setFillColor(203, 213, 225);
        } else {
          if (r.isVital) doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
          else doc.setFillColor(203, 213, 225);
        }
        doc.rect(bx, plotY + plotH - intH, barW, intH, 'F');
      }
      if (extH > 0.2) {
        doc.setFillColor(14, 165, 233);
        doc.rect(bx, plotY + plotH - intH - extH, barW, extH, 'F');
      }

      doc.setFontSize(6.5);
      if (isPeriods && r.isCurrentPeriod) doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      else doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(String(r.code || r.name).slice(0, 10)), cx, plotY + plotH + 5, { align: 'center' });

      pts.push({ x: cx, y: plotY + plotH - (Math.min(100, r.cum) / 100) * plotH });
    });

    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.7);
    for (let i = 1; i < pts.length; i++) {
      doc.line(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    }
    pts.forEach((p) => {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(245, 158, 11);
      doc.circle(p.x, p.y, 1.1, 'FD');
    });

    y = chartY + chartH + 8;

    if (typeof doc.autoTable === 'function') {
      const headCols = data.useCost
        ? [['#', groupLabel, 'Total', 'Consultants', 'Share', 'Cum %', 'Tier']]
        : [['#', groupLabel, 'Effort', 'Share', 'Cum %', 'Tier']];
      const bodyRows = data.rows.map((r) => (data.useCost
        ? [
            String(r.rank),
            safeTxt(`${r.code ? `[${r.code}] ` : ''}${r.name}`),
            safeTxt(r.valFormatted),
            safeTxt(r.externalVal > 0.005 ? r.extFormatted : '-'),
            `${Math.round(r.share)}%`,
            `${Math.round(r.cum)}%`,
            r.isVital ? 'Vital 80%' : 'Tail',
          ]
        : [
            String(r.rank),
            safeTxt(`${r.code ? `[${r.code}] ` : ''}${r.name}`),
            safeTxt(r.valFormatted),
            `${Math.round(r.share)}%`,
            `${Math.round(r.cum)}%`,
            r.isVital ? 'Vital 80%' : 'Tail',
          ]));
      doc.autoTable({
        startY: y,
        margin: { top: 14, left: margin, right: margin, bottom: 14 },
        head: headCols,
        body: bodyRows,
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2 },
        headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });
    }
  }

  if (typeof openExportPdfModal === 'function') {
    const nativeOpenPdf = openExportPdfModal;
    openExportPdfModal = function (...args) {
      const res = nativeOpenPdf.apply(this, args);
      try { injectParetoCheckbox(); } catch (_e) {}
      return res;
    };
  }

  if (typeof ppHooks !== 'undefined' && typeof ppHooks.on === 'function') {
    ppHooks.on('beforePdfFooters', (ctx) => {
      const doc = ctx && ctx.doc;
      if (!doc || doc.__ppParetoAppended) return;
      const opts = (ctx && ctx.opts) || {};
      const sel = currentSelection();
      const includePareto = opts.includePareto !== undefined ? Boolean(opts.includePareto) : sel.includePareto;
      paretoChoice = includePareto;
      if (!includePareto) return;
      doc.__ppParetoAppended = true;

      const groups = Array.isArray(opts.paretoGroups) && opts.paretoGroups.length
        ? opts.paretoGroups
        : (Array.isArray(sel.groups) && sel.groups.length ? sel.groups : ['projects']);
      const metric = opts.paretoMetric !== undefined
        ? (opts.paretoMetric === 'screen' ? activeScreenMetric() : opts.paretoMetric)
        : sel.metric;

      groups.forEach((g) => {
        try {
          drawParetoPdfPage(doc, opts, g, metric);
        } catch (err) {
          if (typeof console !== 'undefined') console.warn(`Pareto PDF page (${g}) skipped:`, err);
        }
      });
    });
  }
})();

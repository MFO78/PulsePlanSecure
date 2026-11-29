/* Health & Evolution Pareto (80/20 Drivers) PDF Export Option.
 * Adds a "Health & Evolution Pareto (80/20)" checkbox to the Export Comprehensive PDF Report modal and appends a
 * vector-drawn Pareto Analysis chart (Internal indigo-500 #6366f1 + Consultants sky-500 #0ea5e9, matching Spending Split
 * by Period) plus the Pareto Breakdown table as the final page of the generated jsPDF document.
 * jsPDF copies plugin methods (output, save, ...) onto each instance at construction, so patching the prototype has no
 * effect. This module therefore wraps window.jspdf.jsPDF for the duration of generateRoadmapPDF and patches the
 * instance's output() so the Pareto page is appended right before the PDF blob is produced.
 * Safe in Node.js test environments (guards document/window). */
(function ppParetoPdfModule() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  let paretoChoice = true;
  if (typeof ui !== 'undefined' && ui && ui.pdfOptions && ui.pdfOptions.includePareto === false) paretoChoice = false;

  function injectParetoCheckbox() {
    const target = document.getElementById('pdfIncDeptHealth');
    if (!target || document.getElementById('pdfIncPareto')) return;
    const grid = target.closest('div.grid');
    if (!grid) return;
    const lbl = document.createElement('label');
    lbl.className = 'flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer';
    lbl.innerHTML = `
      <input id="pdfIncPareto" type="checkbox" ${paretoChoice ? 'checked' : ''} class="rounded text-indigo-600" />
      <span class="font-semibold text-slate-800">Health &amp; Evolution Pareto (80/20)</span>`;
    const deptLbl = target.closest('label');
    if (deptLbl && deptLbl.parentElement === grid) {
      deptLbl.insertAdjacentElement('afterend', lbl);
    } else {
      grid.appendChild(lbl);
    }
    const cb = lbl.querySelector('#pdfIncPareto');
    if (cb) {
      cb.addEventListener('change', () => {
        paretoChoice = Boolean(cb.checked);
        if (typeof ui !== 'undefined' && ui) {
          if (!ui.pdfOptions) ui.pdfOptions = {};
          ui.pdfOptions.includePareto = paretoChoice;
        }
      });
    }
  }

  function safeTxt(s) {
    if (typeof pdfSafeText === 'function') return pdfSafeText(String(s ?? ''));
    return String(s ?? '').replace(/[^\x20-\x7E]/g, ' ');
  }

  function drawParetoPdfPage(doc, opts) {
    if (typeof globalThis.ppGetHealthParetoData !== 'function' || typeof getActiveDB !== 'function') return;
    const db = getActiveDB();
    const periods = typeof getPdfExportPeriods === 'function'
      ? getPdfExportPeriods(opts)
      : (typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : []);
    if (!db || !periods.length) return;

    const data = globalThis.ppGetHealthParetoData(db, periods);
    if (!data || !data.rows || !data.rows.length) return;

    doc.addPage();
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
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

    const padL = 22;
    const padR = 14;
    const padT = 10;
    const padB = 14;
    const plotX = chartX + padL;
    const plotY = chartY + padT;
    const plotW = chartW - padL - padR;
    const plotH = chartH - padT - padB;

    const displayRows = data.rows.slice(0, 12);
    const maxVal = Math.max(1, displayRows[0].val) * 1.15;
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
      doc.setFillColor(99, 102, 241);
      doc.rect(lx - 15, chartY + 3.4, 3, 3, 'F');
    }

    for (let i = 0; i <= 4; i++) {
      const pct = i * 25;
      const gy = plotY + plotH - (pct / 100) * plotH;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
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
        if (r.isVital) doc.setFillColor(99, 102, 241);
        else doc.setFillColor(203, 213, 225);
        doc.rect(bx, plotY + plotH - intH, barW, intH, 'F');
      }
      if (extH > 0.2) {
        doc.setFillColor(14, 165, 233);
        doc.rect(bx, plotY + plotH - intH - extH, barW, extH, 'F');
      }

      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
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
        margin: { left: margin, right: margin },
        head: headCols,
        body: bodyRows,
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2 },
        headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('PulsePlan - Health & Evolution Pareto (80/20)', margin, pageH - 8);
  }

  function wrapJsPdf(Orig, mergedOpts) {
    function PatchedJsPDF(...args) {
      const doc = new Orig(...args);
      let appended = false;
      const nativeOutput = doc.output;
      doc.output = function (...a) {
        if (!appended) {
          appended = true;
          try {
            drawParetoPdfPage(doc, mergedOpts);
          } catch (err) {
            if (typeof console !== 'undefined') console.warn('Pareto PDF page skipped:', err);
          }
        }
        return nativeOutput.apply(doc, a);
      };
      return doc;
    }
    PatchedJsPDF.prototype = Orig.prototype;
    Object.keys(Orig).forEach((k) => { try { PatchedJsPDF[k] = Orig[k]; } catch (_e) {} });
    PatchedJsPDF.API = Orig.API;
    return PatchedJsPDF;
  }

  if (typeof openExportPdfModal === 'function') {
    const nativeOpenPdf = openExportPdfModal;
    openExportPdfModal = function (...args) {
      const res = nativeOpenPdf.apply(this, args);
      try { injectParetoCheckbox(); } catch (_e) {}
      return res;
    };
  }

  if (typeof generateRoadmapPDF === 'function') {
    const nativeGenPdf = generateRoadmapPDF;
    generateRoadmapPDF = async function (opts = {}) {
      const cb = document.getElementById('pdfIncPareto');
      const includePareto = cb ? Boolean(cb.checked) : paretoChoice;
      paretoChoice = includePareto;
      const mergedOpts = { ...opts, includePareto };

      const g = window.jspdf;
      const Orig = g && g.jsPDF;
      if (!includePareto || !Orig) {
        return nativeGenPdf.call(this, mergedOpts);
      }

      g.jsPDF = wrapJsPdf(Orig, mergedOpts);
      try {
        return await nativeGenPdf.call(this, mergedOpts);
      } finally {
        g.jsPDF = Orig;
      }
    };
  }
})();

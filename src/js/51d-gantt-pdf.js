/* Gantt Module 4/7: Pure vector jsPDF Gantt chart exporter (Landscape A4/A3,
 * Fit-to-Page or 2D Horizontal/Vertical Tiled pagination, critical path, progress fills,
 * milestone diamonds, dependency arrows, Today marker) + print HTML fallback. */
(function ppGanttPdfModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const DAY_MS = 86400000;
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function pdfSafe(str) {
    return String(str ?? '')
      .replace(/\u20AC/g, 'EUR ')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\u2026/g, '...')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  }

  function sanitizePart(raw) {
    if (G.data && typeof G.data.sanitizeFilenamePart === 'function') return G.data.sanitizeFilenamePart(raw);
    return String(raw || 'project').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'project';
  }

  function pdfFilename(project, fallbackId, dateStr) {
    return `gantt_${sanitizePart(project ? (project.code || project.id) : fallbackId)}_${dateStr}.pdf`;
  }

  function fitText(doc, text, maxW) {
    const clean = pdfSafe(text);
    if (!clean || maxW <= 2) return '';
    if (typeof doc.getTextWidth !== 'function') return clean.slice(0, Math.max(1, Math.floor(maxW / 1.8)));
    if (doc.getTextWidth(clean) <= maxW) return clean;
    let lo = 0;
    let hi = clean.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const cand = clean.slice(0, mid) + '...';
      if (doc.getTextWidth(cand) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? clean.slice(0, lo) + '...' : clean.slice(0, 1);
  }

  function parseIso(iso) {
    if (G.cpm && typeof G.cpm.parseIsoDate === 'function') return G.cpm.parseIsoDate(iso);
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  }

  function fmtIso(ms) {
    if (G.cpm && typeof G.cpm.formatIsoDate === 'function') return G.cpm.formatIsoDate(ms);
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function buildPdfModel(ganttDoc, scheduled, project, userName, dateStr, opts = {}) {
    const format = opts.format === 'a3' ? 'a3' : 'a4';
    const scaleMode = opts.scaleMode === 'tile' ? 'tile' : 'fit';
    const showDeps = opts.showDeps !== false;
    const highlightCritical = opts.highlightCritical !== false;
    const includeCompleted = opts.includeCompleted !== false;
    const showToday = opts.showToday !== false;
    const hasBaseline = Boolean(scheduled && scheduled.hasBaseline);
    const showBaseline = opts.showBaseline !== undefined ? Boolean(opts.showBaseline) : hasBaseline;
    const colorByDept = Boolean(opts.colorByDept);
    const deptMap = {};
    (Array.isArray(opts.departments) ? opts.departments : []).forEach(d => {
      if (d && d.id) deptMap[String(d.id)] = d;
    });

    const allTasks = (scheduled && Array.isArray(scheduled.tasks)) ? scheduled.tasks : [];
    const rows = includeCompleted ? allTasks : allTasks.filter(t => t.isSummary || !t.isCompleted);

    let minMs = parseIso(scheduled && scheduled.projectStart);
    let maxMs = parseIso(scheduled && scheduled.projectFinish);
    rows.forEach(r => {
      if (Number.isFinite(r.startMs) && (!Number.isFinite(minMs) || r.startMs < minMs)) minMs = r.startMs;
      if (Number.isFinite(r.finishMs) && (!Number.isFinite(maxMs) || r.finishMs > maxMs)) maxMs = r.finishMs;
    });
    const todayIso = G.cpm ? G.cpm.getTodayIsoUtc() : fmtIso(Date.now());
    const todayMs = parseIso(todayIso);
    if (!Number.isFinite(minMs)) minMs = todayMs;
    if (!Number.isFinite(maxMs) || maxMs < minMs) maxMs = minMs + 14 * DAY_MS;

    // Pad slightly on left/right so milestone diamonds & labels fit cleanly inside grid
    const spanStartMs = minMs - 2 * DAY_MS;
    const spanEndMs = maxMs + 5 * DAY_MS;
    const totalCalDays = Math.max(7, Math.round((spanEndMs - spanStartMs) / DAY_MS) + 1);

    const sliceCalDays = scaleMode === 'tile' ? (format === 'a3' ? 84 : 56) : totalCalDays;
    const hSlices = [];
    for (let s = spanStartMs; s <= spanEndMs; s += sliceCalDays * DAY_MS) {
      const e = Math.min(spanEndMs, s + (sliceCalDays - 1) * DAY_MS);
      hSlices.push({ startMs: s, endMs: e, calDays: Math.max(1, Math.round((e - s) / DAY_MS) + 1) });
      if (e >= spanEndMs) break;
    }

    return {
      format,
      scaleMode,
      showDeps,
      highlightCritical,
      includeCompleted,
      showToday,
      hasBaseline,
      showBaseline,
      colorByDept,
      deptMap,
      projectCode: project ? (project.code || '') : (ganttDoc?.projectCode || ''),
      projectName: project ? (project.name || 'Project') : (ganttDoc?.projectName || 'Project'),
      userName: pdfSafe(userName || 'Project Mgr'),
      dateStr: pdfSafe(dateStr || todayIso),
      todayMs,
      todayIso,
      projectStart: scheduled?.projectStart || fmtIso(minMs),
      projectFinish: scheduled?.projectFinish || fmtIso(maxMs),
      totalWorkingDays: scheduled?.totalWorkingDays || 0,
      overallPercent: scheduled?.overallPercent || 0,
      criticalCount: scheduled?.criticalCount || 0,
      milestoneCount: scheduled?.milestoneCount || 0,
      completedCount: scheduled?.completedCount || 0,
      rows,
      hSlices,
      spanStartMs,
      spanEndMs,
      calendar: scheduled?.calendar || null,
    };
  }

  function hexToRgb(hex, fallback) {
    const clean = String(hex || '').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
    }
    return fallback || [79, 70, 229];
  }

  function tintRgb(rgb, ratio) {
    return rgb.map(c => Math.round(255 - (255 - c) * ratio));
  }

  function drawDiamond(doc, cx, cy, r, fillRgb, strokeRgb) {
    doc.setFillColor(...fillRgb);
    doc.setDrawColor(...strokeRgb);
    doc.setLineWidth(0.25);
    doc.lines([[r, -r], [r, r], [-r, r], [-r, -r]], cx - r, cy, [1, 1], 'FD', true);
  }

  function renderPdf(JsPdfCtor, model) {
    const isA3 = model.format === 'a3';
    const doc = new JsPdfCtor({ orientation: 'landscape', unit: 'mm', format: isA3 ? 'a3' : 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 10;
    const contentW = pageW - margin * 2;

    const leftCols = isA3
      ? { wbs: 14, name: 66, dur: 11, start: 21, finish: 21, pct: 11 }
      : { wbs: 12, name: 48, dur: 10, start: 19, finish: 19, pct: 10 };
    const tableW = leftCols.wbs + leftCols.name + leftCols.dur + leftCols.start + leftCols.finish + leftCols.pct;
    const tlX = margin + tableW;
    const tlW = contentW - tableW;

    const headerH = 18;
    const legendH = 7;
    const tlHeaderH = 11;
    const rowH = 6.2;
    const footerH = 8;

    const firstPageGridTop = margin + headerH + legendH + 2;
    const contPageGridTop = margin + 12;

    const rowsFirstPage = Math.max(5, Math.floor((pageH - margin - footerH - firstPageGridTop - tlHeaderH) / rowH));
    const rowsContPage = Math.max(5, Math.floor((pageH - margin - footerH - contPageGridTop - tlHeaderH) / rowH));

    const vChunks = [];
    if (model.rows.length === 0) {
      vChunks.push({ rows: [], startIdx: 0, isFirst: true });
    } else {
      let idx = 0;
      let isFirst = true;
      while (idx < model.rows.length) {
        const cap = isFirst ? rowsFirstPage : rowsContPage;
        vChunks.push({ rows: model.rows.slice(idx, idx + cap), startIdx: idx, isFirst });
        idx += cap;
        isFirst = false;
      }
    }

    const totalPages = vChunks.length * model.hSlices.length;
    let pageNum = 0;

    vChunks.forEach((vChunk, vIdx) => {
      model.hSlices.forEach((slice, hIdx) => {
        if (pageNum > 0) doc.addPage();
        pageNum++;

        // Header
        if (vChunk.isFirst && hIdx === 0) {
          doc.setFillColor(15, 23, 42);
          doc.rect(margin, margin, contentW, headerH, 'F');
          doc.setFillColor(13, 148, 136);
          doc.rect(margin, margin + headerH - 1.2, contentW, 1.2, 'F');

          doc.setTextColor(255, 255, 255);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(12);
          const title = pdfSafe(`Project Gantt Schedule - [${model.projectCode}] ${model.projectName}`);
          doc.text(fitText(doc, title, contentW - 60), margin + 4, margin + 7.2);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(203, 213, 225);
          const sub = pdfSafe(
            `Span: ${model.projectStart} to ${model.projectFinish} (${model.totalWorkingDays} workdays)  |  ` +
            `${model.rows.length} tasks  |  ${model.milestoneCount} milestones  |  ` +
            `${model.criticalCount} critical  |  ${model.overallPercent}% overall`
          );
          doc.text(fitText(doc, sub, contentW - 8), margin + 4, margin + 13.4);

          doc.setFontSize(7.5);
          doc.text(pdfSafe(`Generated ${model.dateStr} by ${model.userName}`), pageW - margin - 4, margin + 7.2, { align: 'right' });

          // Legend strip
          const ly = margin + headerH + 1.5;
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.rect(margin, ly, contentW, legendH - 1, 'FD');

          let lx = margin + 3;
          const items = [
            { type: 'bar', color: [79, 70, 229], label: 'Task' },
            { type: 'bar', color: [225, 29, 72], label: 'Critical Path' },
            { type: 'bar', color: [5, 150, 105], label: 'Completed' },
            { type: 'summary', color: [51, 65, 85], label: 'Summary' },
            { type: 'diamond', color: [217, 119, 6], label: 'Milestone' },
            ...(model.showBaseline && model.hasBaseline ? [{ type: 'baseline', color: [100, 116, 139], label: 'Baseline' }] : []),
            { type: 'today', color: [14, 165, 233], label: 'Today' },
          ];
          doc.setFontSize(7);
          doc.setFont('helvetica', 'bold');
          items.forEach(it => {
            if (it.type === 'bar') {
              doc.setFillColor(...it.color);
              doc.roundedRect(lx, ly + 1.7, 5, 2.6, 0.7, 0.7, 'F');
            } else if (it.type === 'summary') {
              doc.setFillColor(...it.color);
              doc.rect(lx, ly + 1.9, 5, 1.4, 'F');
            } else if (it.type === 'baseline') {
              doc.setFillColor(...it.color);
              doc.rect(lx, ly + 2.6, 5, 1.1, 'F');
            } else if (it.type === 'diamond') {
              drawDiamond(doc, lx + 2.5, ly + 3, 1.5, it.color, [120, 53, 15]);
            } else if (it.type === 'today') {
              doc.setDrawColor(...it.color);
              doc.setLineWidth(0.4);
              doc.line(lx + 2.5, ly + 1.1, lx + 2.5, ly + 4.9);
            }
            doc.setTextColor(51, 65, 85);
            doc.text(it.label, lx + 6.8, ly + 4);
            lx += 6.8 + (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(it.label) : it.label.length * 1.6) + 6;
          });
        } else {
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(203, 213, 225);
          doc.rect(margin, margin, contentW, 9, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          doc.text(
            fitText(doc, pdfSafe(`[${model.projectCode}] ${model.projectName} - Gantt Schedule (Part ${vIdx + 1}.${hIdx + 1})`), contentW - 50),
            margin + 3,
            margin + 5.8
          );
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(71, 85, 105);
          doc.text(`${fmtIso(slice.startMs)} to ${fmtIso(slice.endMs)}`, pageW - margin - 3, margin + 5.8, { align: 'right' });
        }

        const gridTop = (vChunk.isFirst && hIdx === 0) ? firstPageGridTop : contPageGridTop;
        const bodyTop = gridTop + tlHeaderH;
        const bodyH = Math.max(rowH, vChunk.rows.length * rowH);

        // Table + Timeline Header Frame
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.rect(margin, gridTop, contentW, tlHeaderH, 'FD');

        // Left Table Column Headers
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(51, 65, 85);
        let cx = margin;
        const cols = [
          { w: leftCols.wbs, label: 'WBS', align: 'left' },
          { w: leftCols.name, label: 'Task / Milestone', align: 'left' },
          { w: leftCols.dur, label: 'Dur', align: 'right' },
          { w: leftCols.start, label: 'Start', align: 'center' },
          { w: leftCols.finish, label: 'Finish', align: 'center' },
          { w: leftCols.pct, label: '%', align: 'right' },
        ];
        cols.forEach(c => {
          doc.line(cx + c.w, gridTop, cx + c.w, gridTop + tlHeaderH + bodyH);
          const tx = c.align === 'right' ? cx + c.w - 1.5 : (c.align === 'center' ? cx + c.w / 2 : cx + 1.5);
          doc.text(c.label, tx, gridTop + tlHeaderH - 3.2, { align: c.align });
          cx += c.w;
        });

        // Timeline Calendar Header + Gridlines
        const sliceSpanMs = Math.max(DAY_MS, slice.endMs - slice.startMs + DAY_MS);
        const msToX = (ms) => tlX + ((ms - slice.startMs) / sliceSpanMs) * tlW;

        // Top tier: Months
        let mCur = Date.UTC(new Date(slice.startMs).getUTCFullYear(), new Date(slice.startMs).getUTCMonth(), 1);
        doc.setFontSize(6.8);
        doc.setFont('helvetica', 'bold');
        while (mCur <= slice.endMs) {
          const dt = new Date(mCur);
          const nextM = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1);
          const x0 = Math.max(tlX, msToX(mCur));
          const x1 = Math.min(tlX + tlW, msToX(nextM));
          if (x1 - x0 >= 4) {
            const cellW = x1 - x0;
            doc.setDrawColor(203, 213, 225);
            doc.line(x0, gridTop, x0, gridTop + tlHeaderH / 2);
            const fullLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(2)}`;
            const shortLbl = MONTHS_SHORT[dt.getUTCMonth()];
            const wOf = (s) => (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(s) : s.length * 1.6);
            doc.setTextColor(30, 41, 59);
            if (wOf(fullLbl) + 2.5 <= cellW) doc.text(fullLbl, x0 + 1.5, gridTop + 3.8);
            else if (wOf(shortLbl) + 2.2 <= cellW) doc.text(shortLbl, x0 + 1.2, gridTop + 3.8);
          }
          mCur = nextM;
        }
        doc.line(tlX, gridTop + 5.2, tlX + tlW, gridTop + 5.2);

        // Bottom tier: Weeks or Days + Weekend/Shutdown/Holiday Shading
        const cal = model.calendar;
        const pxPerDay = tlW / slice.calDays;
        const stepDays = pxPerDay >= 3.2 ? 1 : (pxPerDay >= 0.7 ? 7 : 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        for (let dMs = slice.startMs; dMs <= slice.endMs; dMs += DAY_MS) {
          const dt = new Date(dMs);
          const dow = dt.getUTCDay();
          const x = msToX(dMs);
          const wDay = Math.min(tlX + tlW - x, pxPerDay);
          const iso = fmtIso(dMs);
          const isShutdown = Boolean(cal && cal.includeCompanyShutdowns && cal.shutdownDates && cal.shutdownDates.has(iso));
          const isHol = Boolean(cal && cal.holidays && cal.holidays.has(iso));
          const isPartial = Boolean(cal && cal.partialHolidayDates && cal.partialHolidayDates.has(iso));
          if (wDay > 0.2) {
            if (isShutdown) {
              doc.setFillColor(255, 228, 230);
              doc.rect(x, bodyTop, wDay, bodyH, 'F');
            } else if (isHol) {
              doc.setFillColor(254, 243, 199);
              doc.rect(x, bodyTop, wDay, bodyH, 'F');
            } else if (pxPerDay >= 1.2 && (dow === 0 || dow === 6)) {
              doc.setFillColor(248, 250, 252);
              doc.rect(x, bodyTop, wDay, bodyH, 'F');
            }
            if (isPartial) {
              doc.setFillColor(139, 92, 246);
              doc.rect(x, bodyTop - 1, wDay, 1, 'F');
            }
          }
          const isTick = stepDays === 1 || (stepDays === 7 && dow === 1) || (stepDays === 14 && dow === 1 && Math.round((dMs - slice.startMs) / DAY_MS) % 14 < 7);
          if (isTick && x >= tlX && x <= tlX + tlW - 2) {
            doc.setDrawColor(226, 232, 240);
            doc.line(x, gridTop + 5.2, x, bodyTop + bodyH);
            doc.setTextColor(100, 116, 139);
            const lbl = stepDays === 1 ? String(dt.getUTCDate()) : `${dt.getUTCDate()}/${dt.getUTCMonth() + 1}`;
            doc.text(lbl, x + 0.8, gridTop + 9.2);
          }
        }

        // Rows
        const rowYMap = new Map();
        vChunk.rows.forEach((r, rIdx) => {
          const ry = bodyTop + rIdx * rowH;
          rowYMap.set(r.id, ry + rowH / 2);

          if (rIdx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(margin, ry, tableW, rowH, 'F');
          }
          doc.setDrawColor(226, 232, 240);
          doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

          // Left columns text
          const isSum = Boolean(r.isSummary);
          const isCrit = model.highlightCritical && Boolean(r.isCritical);
          const isDone = Boolean(r.isCompleted);

          doc.setFont('helvetica', isSum ? 'bold' : 'normal');
          doc.setFontSize(7);
          doc.setTextColor(isCrit ? 190 : (isDone ? 4 : 30), isCrit ? 18 : (isDone ? 120 : 41), isCrit ? 60 : (isDone ? 87 : 59));

          let colX = margin;
          doc.text(fitText(doc, r.wbs, leftCols.wbs - 2), colX + 1.2, ry + 4.2);
          colX += leftCols.wbs;

          const indentMm = Math.min(14, (r.depth || 0) * 2.8);
          const prefix = r.isMilestone ? '* ' : '';
          doc.text(fitText(doc, prefix + r.name, leftCols.name - 2.5 - indentMm), colX + 1.5 + indentMm, ry + 4.2);
          colX += leftCols.name;

          doc.setFont('helvetica', 'normal');
          doc.setTextColor(71, 85, 105);
          doc.text(r.isMilestone ? '0d' : `${r.durationDays}d`, colX + leftCols.dur - 1.5, ry + 4.2, { align: 'right' });
          colX += leftCols.dur;

          doc.text(String(r.start || '').slice(2), colX + leftCols.start / 2, ry + 4.2, { align: 'center' });
          colX += leftCols.start;

          doc.text(String(r.finish || '').slice(2), colX + leftCols.finish / 2, ry + 4.2, { align: 'center' });
          colX += leftCols.finish;

          doc.text(`${r.percentComplete}%`, colX + leftCols.pct - 1.5, ry + 4.2, { align: 'right' });

          // Timeline bar or diamond
          const bStartMs = r.startMs;
          const bEndMs = r.finishMs + DAY_MS;
          if (!Number.isFinite(bStartMs) || !Number.isFinite(bEndMs)) return;
          const rawX0 = msToX(bStartMs);
          const rawX1 = msToX(bEndMs);
          const visX0 = Math.max(tlX, rawX0);
          const visX1 = Math.min(tlX + tlW, rawX1);

          // Baseline bar / diamond underlay
          if (model.showBaseline && Number.isFinite(r.baselineStartMs) && Number.isFinite(r.baselineFinishMs)) {
            if (r.isMilestone) {
              const bCx = msToX(r.baselineStartMs + DAY_MS * 0.5);
              if (bCx >= tlX && bCx <= tlX + tlW) {
                drawDiamond(doc, bCx, ry + rowH - 1.7, 1.15, [226, 232, 240], [100, 116, 139]);
              }
            } else {
              const bx0 = Math.max(tlX, msToX(r.baselineStartMs));
              const bx1 = Math.min(tlX + tlW, msToX(r.baselineFinishMs + DAY_MS));
              if (bx1 > bx0 + 0.3) {
                const bbw = Math.min(tlX + tlW - bx0, Math.max(1.0, bx1 - bx0));
                if (bbw > 0.2) {
                  doc.setFillColor(148, 163, 184);
                  doc.rect(bx0, ry + rowH - 1.5, bbw, 1.0, 'F');
                }
              }
            }
          }

          if (r.isMilestone) {
            const mCx = msToX(bStartMs + DAY_MS * 0.5);
            if (mCx >= tlX && mCx <= tlX + tlW) {
              const fill = isDone ? [5, 150, 105] : (isCrit ? [225, 29, 72] : [217, 119, 6]);
              const stroke = isDone ? [4, 120, 87] : (isCrit ? [159, 18, 57] : [146, 64, 14]);
              drawDiamond(doc, mCx, ry + rowH / 2, 1.85, fill, stroke);
              const rightSpace = tlX + tlW - (mCx + 3);
              const leftSpace = (mCx - 3) - tlX;
              const slipTxt = (model.showBaseline && typeof r.finishVarianceDays === 'number' && r.finishVarianceDays !== 0)
                ? ` (${r.finishVarianceDays > 0 ? '+' : ''}${r.finishVarianceDays}d)`
                : '';
              const msLabel = r.name + slipTxt;
              doc.setFontSize(6.0);
              doc.setFont('helvetica', 'bold');
              doc.setTextColor(51, 65, 85);
              const needW = (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(pdfSafe(msLabel)) : pdfSafe(msLabel).length * 1.45) + 1;
              if (rightSpace >= Math.min(needW, 52) || (rightSpace >= 8 && rightSpace >= leftSpace)) {
                doc.text(fitText(doc, msLabel, Math.min(55, rightSpace)), mCx + 3, ry + 4.1);
              } else if (leftSpace >= 8) {
                doc.text(fitText(doc, msLabel, Math.min(55, leftSpace)), mCx - 3, ry + 4.1, { align: 'right' });
              }
            }
          } else if (visX1 > visX0 + 0.3) {
            const bw = Math.min(tlX + tlW - visX0, Math.max(1.2, visX1 - visX0));
            const rawProgX = rawX0 + Math.max(0, rawX1 - rawX0) * (r.percentComplete / 100);
            const progVisX1 = Math.min(visX1, rawProgX);
            const rightRoom = tlX + tlW - (visX0 + bw + 1.8);
            const leftRoom = visX0 - tlX - 1.8;
            const lblTxt = `${r.name}${r.percentComplete > 0 ? ` (${r.percentComplete}%)` : ''}`;
            const estW = (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(pdfSafe(lblTxt)) : pdfSafe(lblTxt).length * 1.4) + 1;
            if (isSum) {
              doc.setFillColor(51, 65, 85);
              doc.rect(visX0, ry + 1.8, bw, 1.6, 'F');
              if (rawX0 >= tlX && rawX0 + 1.5 <= tlX + tlW) doc.triangle(rawX0, ry + 3.4, rawX0 + 1.5, ry + 3.4, rawX0, ry + 4.8, 'F');
              if (rawX1 - 1.5 >= tlX && rawX1 <= tlX + tlW) doc.triangle(rawX1, ry + 3.4, rawX1 - 1.5, ry + 3.4, rawX1, ry + 4.8, 'F');
              if (r.percentComplete > 0 && progVisX1 > visX0 + 0.2) {
                const pw = Math.min(bw, Math.max(0.6, progVisX1 - visX0));
                doc.setFillColor(16, 185, 129);
                doc.rect(visX0, ry + 2.1, pw, 0.9, 'F');
              }
              doc.setFontSize(5.8);
              doc.setFont('helvetica', 'bold');
              doc.setTextColor(30, 41, 59);
              if (rightRoom >= Math.min(estW, 55)) {
                doc.text(fitText(doc, lblTxt, Math.min(55, rightRoom)), visX0 + bw + 1.8, ry + 4.0);
              } else if (leftRoom >= Math.min(estW, 55)) {
                doc.text(fitText(doc, lblTxt, Math.min(55, leftRoom)), visX0 - 1.8, ry + 4.0, { align: 'right' });
              } else if (bw >= 16 && (bw - 4.4) >= Math.max(rightRoom, leftRoom)) {
                doc.text(fitText(doc, lblTxt, bw - 4.4), visX0 + 2.2, ry + 5.1);
              } else if (rightRoom >= leftRoom && rightRoom >= 8) {
                doc.text(fitText(doc, lblTxt, rightRoom), visX0 + bw + 1.8, ry + 4.0);
              } else if (leftRoom >= 8) {
                doc.text(fitText(doc, lblTxt, leftRoom), visX0 - 1.8, ry + 4.0, { align: 'right' });
              }
            } else {
              const deptObj = model.colorByDept && r.deptId ? model.deptMap[r.deptId] : null;
              let baseFill = isDone ? [167, 243, 208] : (isCrit ? [254, 205, 211] : [199, 210, 254]);
              let progFill = isDone ? [5, 150, 105] : (isCrit ? [225, 29, 72] : [79, 70, 229]);
              let borderCol = isDone ? [5, 150, 105] : (isCrit ? [190, 18, 60] : [99, 102, 241]);
              if (deptObj && deptObj.color && !isDone) {
                const dRgb = hexToRgb(deptObj.color);
                baseFill = tintRgb(dRgb, 0.28);
                progFill = dRgb;
                borderCol = isCrit ? [225, 29, 72] : dRgb;
              }
              doc.setFillColor(...baseFill);
              doc.setDrawColor(...borderCol);
              doc.setLineWidth(isCrit && deptObj ? 0.42 : 0.2);
              const barH = (model.showBaseline && Number.isFinite(r.baselineStartMs)) ? rowH - 3.4 : rowH - 2.8;
              doc.roundedRect(visX0, ry + 1.1, bw, barH, 0.8, 0.8, 'FD');
              if (r.percentComplete > 0 && progVisX1 > visX0 + 0.2) {
                const pw = Math.min(bw, Math.max(0.6, progVisX1 - visX0));
                doc.setFillColor(...progFill);
                doc.roundedRect(visX0, ry + 1.1, pw, barH, 0.7, 0.7, 'F');
              }
              doc.setFontSize(5.8);
              doc.setFont('helvetica', 'normal');
              const uniformInside = bw >= 20 && (r.percentComplete === 0 || r.percentComplete === 100)
                && ((bw - 3.2) >= Math.min(estW, 55) || (bw - 3.2) >= Math.max(rightRoom, leftRoom));
              if (uniformInside) {
                const tc = r.percentComplete === 100 ? [255, 255, 255] : [15, 23, 42];
                doc.setTextColor(...tc);
                doc.text(fitText(doc, lblTxt, bw - 3.2), visX0 + 1.6, ry + 4.0);
              } else if (rightRoom >= Math.min(estW, 55) || (rightRoom >= 12 && rightRoom >= leftRoom && (r.percentComplete > 0 && r.percentComplete < 100 ? rightRoom >= bw - 4 : true))) {
                doc.setTextColor(51, 65, 85);
                doc.text(fitText(doc, lblTxt, Math.min(55, rightRoom)), visX0 + bw + 1.8, ry + 4.0);
              } else if (leftRoom >= Math.min(estW, 55) || (leftRoom >= 12 && leftRoom >= rightRoom)) {
                doc.setTextColor(51, 65, 85);
                doc.text(fitText(doc, lblTxt, Math.min(55, leftRoom)), visX0 - 1.8, ry + 4.0, { align: 'right' });
              } else if (bw >= 10) {
                const innerW = bw - 2.4;
                if (r.percentComplete > 0 && r.percentComplete < 100) {
                  doc.setFillColor(255, 255, 255);
                  doc.roundedRect(visX0 + 0.8, ry + 1.45, Math.max(4, bw - 1.6), Math.max(2.2, barH - 0.7), 0.5, 0.5, 'F');
                }
                doc.setTextColor(r.percentComplete === 100 ? 255 : 15, r.percentComplete === 100 ? 255 : 23, r.percentComplete === 100 ? 255 : 42);
                doc.text(fitText(doc, lblTxt, innerW), visX0 + 1.4, ry + 4.0);
              } else if (rightRoom >= leftRoom && rightRoom >= 6) {
                doc.setTextColor(51, 65, 85);
                doc.text(fitText(doc, lblTxt, rightRoom), visX0 + bw + 1.8, ry + 4.0);
              } else if (leftRoom >= 6) {
                doc.setTextColor(51, 65, 85);
                doc.text(fitText(doc, lblTxt, leftRoom), visX0 - 1.8, ry + 4.0, { align: 'right' });
              }
            }
          }
        });

        // Dependency Arrows (clipped cleanly to visible timeline box)
        if (model.showDeps) {
          vChunk.rows.forEach(succ => {
            const sy = rowYMap.get(succ.id);
            if (!sy) return;
            (succ.predecessors || []).forEach(pr => {
              const pred = model.rows.find(x => x.id === pr.taskId);
              if (!pred) return;
              const py = rowYMap.get(pred.id);
              if (!py) return;
              const pX = (pr.type === 'SS' || pr.type === 'SF')
                ? msToX(pred.startMs)
                : msToX(pred.isMilestone ? pred.finishMs + DAY_MS * 0.5 : pred.finishMs + DAY_MS);
              const sX = (pr.type === 'FF' || pr.type === 'SF')
                ? msToX(succ.isMilestone ? succ.finishMs + DAY_MS * 0.5 : succ.finishMs + DAY_MS)
                : msToX(succ.isMilestone ? succ.startMs + DAY_MS * 0.5 : succ.startMs);

              if ((pX < tlX && sX < tlX) || (pX > tlX + tlW && sX > tlX + tlW)) return;
              const clampX = (x) => Math.max(tlX, Math.min(tlX + tlW, x));
              const isEdgeCrit = model.highlightCritical && pred.isCritical && succ.isCritical;
              doc.setDrawColor(...(isEdgeCrit ? [225, 29, 72] : [148, 163, 184]));
              doc.setFillColor(...(isEdgeCrit ? [225, 29, 72] : [148, 163, 184]));
              doc.setLineWidth(isEdgeCrit ? 0.32 : 0.22);

              const cpX = clampX(pX);
              const csX = clampX(sX);
              const stub = clampX(pX + (pr.type === 'SS' || pr.type === 'SF' ? -2 : 2));
              const midY = py < sy ? sy - rowH * 0.42 : sy + rowH * 0.42;
              doc.line(cpX, py, stub, py);
              doc.line(stub, py, stub, midY);
              doc.line(stub, midY, csX, midY);
              doc.line(csX, midY, csX, sy);
              if (sX >= tlX && sX <= tlX + tlW) {
                const dir = py < sy ? 1 : -1;
                doc.triangle(csX, sy, csX - 0.9, sy - dir * 1.3, csX + 0.9, sy - dir * 1.3, 'F');
              }
            });
          });
        }

        // Today Marker Line
        if (model.showToday && model.todayMs >= slice.startMs && model.todayMs <= slice.endMs) {
          const tx = msToX(model.todayMs + DAY_MS * 0.5);
          if (tx >= tlX && tx <= tlX + tlW) {
            doc.setDrawColor(14, 165, 233);
            doc.setLineWidth(0.42);
            doc.line(tx, gridTop + tlHeaderH, tx, bodyTop + bodyH);
          }
        }

        // Outer Frame Border
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.3);
        doc.rect(margin, gridTop, contentW, tlHeaderH + bodyH, 'S');

        // Footer
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(pdfSafe(`PulsePlanSecure - Gantt Schedule [${model.projectCode}]`), margin, pageH - 4.5);
        doc.text(`Page ${pageNum} of ${totalPages}`, pageW - margin, pageH - 4.5, { align: 'right' });
      });
    });

    return doc;
  }

  function escHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function buildFallbackPrintChartSvg(model) {
    const headerH = 42;
    const rowH = 34;
    const rows = Array.isArray(model.rows) ? model.rows : [];
    const spanMs = Math.max(DAY_MS * 7, model.spanEndMs - model.spanStartMs + DAY_MS);
    const svgW = 720;
    const bodyH = Math.max(rowH * 4, rows.length * rowH);
    const totalH = headerH + bodyH;
    const msToX = (ms) => ((ms - model.spanStartMs) / spanMs) * svgW;
    const calDays = Math.max(7, Math.round(spanMs / DAY_MS));
    const pxPerDay = svgW / calDays;
    const stepDays = pxPerDay >= 14 ? 1 : 7;

    const parts = [];
    parts.push(`<rect x="0" y="0" width="${svgW}" height="${headerH}" fill="#f1f5f9"/>`);
    parts.push(`<line x1="0" y1="20" x2="${svgW}" y2="20" stroke="#cbd5e1"/>`);
    parts.push(`<line x1="0" y1="${headerH}" x2="${svgW}" y2="${headerH}" stroke="#cbd5e1"/>`);

    const mClipDefs = [];
    let mClipIdx = 0;
    let mCur = Date.UTC(new Date(model.spanStartMs).getUTCFullYear(), new Date(model.spanStartMs).getUTCMonth(), 1);
    while (mCur <= model.spanEndMs) {
      const dt = new Date(mCur);
      const nextM = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1);
      const x0 = Math.max(0, msToX(mCur));
      const x1 = Math.min(svgW, msToX(nextM));
      const cellW = x1 - x0;
      if (cellW >= 6) {
        parts.push(`<line x1="${x0.toFixed(1)}" y1="0" x2="${x0.toFixed(1)}" y2="20" stroke="#cbd5e1"/>`);
        let mLbl = '';
        if (cellW >= 62) mLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
        else if (cellW >= 42) mLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} '${String(dt.getUTCFullYear()).slice(2)}`;
        else if (cellW >= 26) mLbl = MONTHS_SHORT[dt.getUTCMonth()];
        if (mLbl) {
          const cid = `ppGtPrClip_${mClipIdx++}`;
          mClipDefs.push(`<clipPath id="${cid}"><rect x="${x0.toFixed(1)}" y="0" width="${Math.max(0, cellW - 2).toFixed(1)}" height="20"/></clipPath>`);
          parts.push(`<text x="${(x0 + 4).toFixed(1)}" y="14" font-size="10" font-weight="700" fill="#334155" clip-path="url(#${cid})">${mLbl}</text>`);
        }
      }
      mCur = nextM;
    }

    for (let dMs = model.spanStartMs; dMs <= model.spanEndMs; dMs += DAY_MS) {
      const dt = new Date(dMs);
      const dow = dt.getUTCDay();
      const x = msToX(dMs);
      if (dow === 0 || dow === 6) {
        parts.push(`<rect x="${x.toFixed(1)}" y="${headerH}" width="${Math.max(1, pxPerDay).toFixed(1)}" height="${bodyH}" fill="rgba(241,245,249,0.85)"/>`);
      }
      if (stepDays === 1 || dow === 1) {
        parts.push(`<line x1="${x.toFixed(1)}" y1="20" x2="${x.toFixed(1)}" y2="${totalH}" stroke="#e2e8f0"/>`);
        parts.push(`<text x="${(x + 2).toFixed(1)}" y="34" font-size="9" fill="#64748b">${stepDays === 1 ? dt.getUTCDate() : `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]}`}</text>`);
      }
    }

    const rowY = new Map();
    rows.forEach((r, idx) => {
      const y = headerH + idx * rowH;
      rowY.set(r.id, y + rowH / 2);
      if (r.isSummary) parts.push(`<rect x="0" y="${y}" width="${svgW}" height="${rowH}" fill="rgba(241,245,249,0.55)"/>`);
      parts.push(`<line x1="0" y1="${y + rowH}" x2="${svgW}" y2="${y + rowH}" stroke="#e2e8f0"/>`);
    });

    if (model.showDeps) {
      const byId = new Map(rows.map(r => [r.id, r]));
      rows.forEach(succ => {
        const sy = rowY.get(succ.id);
        if (!sy) return;
        (succ.predecessors || []).forEach(pr => {
          const pred = byId.get(pr.taskId);
          if (!pred) return;
          const py = rowY.get(pred.id);
          if (!py) return;
          const pX = (pr.type === 'SS' || pr.type === 'SF') ? msToX(pred.startMs) : msToX(pred.isMilestone ? pred.finishMs + DAY_MS * 0.5 : pred.finishMs + DAY_MS);
          const sX = (pr.type === 'FF' || pr.type === 'SF') ? msToX(succ.isMilestone ? succ.finishMs + DAY_MS * 0.5 : succ.finishMs + DAY_MS) : msToX(succ.isMilestone ? succ.startMs + DAY_MS * 0.5 : succ.startMs);
          const col = model.highlightCritical && pred.isCritical && succ.isCritical ? '#e11d48' : '#64748b';
          const dir = pr.type === 'SS' || pr.type === 'SF' ? -8 : 8;
          const elbowY = py < sy ? sy - rowH * 0.4 : sy + rowH * 0.4;
          parts.push(`<path d="M ${pX.toFixed(1)} ${py.toFixed(1)} L ${(pX + dir).toFixed(1)} ${py.toFixed(1)} L ${(pX + dir).toFixed(1)} ${elbowY.toFixed(1)} L ${sX.toFixed(1)} ${elbowY.toFixed(1)} L ${sX.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="${col}" stroke-width="1.2"/>`);
        });
      });
    }

    const truncSvg = (str, maxPx, charPx = 5.4) => {
      const s = String(str ?? '').trim();
      if (!s || maxPx < 18) return '';
      const maxChars = Math.max(3, Math.floor(maxPx / charPx));
      const cut = s.length > maxChars ? s.slice(0, maxChars - 1) + '...' : s;
      return escHtml(cut);
    };

    rows.forEach((r, idx) => {
      if (!Number.isFinite(r.startMs) || !Number.isFinite(r.finishMs)) return;
      const y = headerH + idx * rowH;
      const cy = y + rowH / 2;
      const x0 = msToX(r.startMs);
      const x1 = msToX(r.finishMs + DAY_MS);
      const bw = Math.max(4, x1 - x0);
      const isCrit = model.highlightCritical && r.isCritical;
      const isDone = r.isCompleted;
      const lblTxt = `${r.name}${r.percentComplete > 0 ? ` (${r.percentComplete}%)` : ''}`;
      if (model.showBaseline && Number.isFinite(r.baselineStartMs) && Number.isFinite(r.baselineFinishMs)) {
        if (r.isMilestone) {
          const bCx = msToX(r.baselineStartMs + DAY_MS * 0.5);
          parts.push(`<polygon points="${bCx.toFixed(1)},${y + rowH - 9.5} ${(bCx + 4).toFixed(1)},${y + rowH - 5.5} ${bCx.toFixed(1)},${y + rowH - 1.5} ${(bCx - 4).toFixed(1)},${y + rowH - 5.5}" fill="#e2e8f0" stroke="#64748b" stroke-width="1"/>`);
        } else {
          const bx0 = msToX(r.baselineStartMs);
          const bx1 = msToX(r.baselineFinishMs + DAY_MS);
          parts.push(`<rect x="${bx0.toFixed(1)}" y="${y + rowH - 6}" width="${Math.max(3, bx1 - bx0).toFixed(1)}" height="3" rx="1.5" fill="#94a3b8" opacity="0.75"/>`);
        }
      }
      if (r.isMilestone) {
        const cx = msToX(r.startMs + DAY_MS * 0.5);
        const fill = isDone ? '#059669' : (isCrit ? '#e11d48' : '#d97706');
        const pts = `${cx.toFixed(1)},${cy - 7} ${cx + 7},${cy} ${cx.toFixed(1)},${cy + 7} ${cx - 7},${cy}`;
        parts.push(`<polygon points="${pts}" fill="${fill}" stroke="#334155" stroke-width="1"/>`);
        const rSpace = svgW - (cx + 10);
        const lSpace = (cx - 10);
        const needPx = r.name.length * 5.8 + 8;
        if (rSpace >= Math.min(needPx, 220) || (rSpace >= 40 && rSpace >= lSpace)) {
          parts.push(`<text x="${(cx + 10).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="10" font-weight="700" fill="#1e293b" text-anchor="start">${truncSvg(r.name, Math.min(240, rSpace - 4), 5.6)}</text>`);
        } else if (lSpace >= 30) {
          parts.push(`<text x="${(cx - 10).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="10" font-weight="700" fill="#1e293b" text-anchor="end">${truncSvg(r.name, Math.min(240, lSpace - 4), 5.6)}</text>`);
        }
      } else if (r.isSummary) {
        parts.push(`<rect x="${x0.toFixed(1)}" y="${y + 10}" width="${bw.toFixed(1)}" height="6" rx="2" fill="#334155"/>`);
        if (r.percentComplete > 0) parts.push(`<rect x="${x0.toFixed(1)}" y="${y + 12}" width="${(bw * r.percentComplete / 100).toFixed(1)}" height="2.5" fill="#10b981"/>`);
        const rSpace = svgW - (x0 + bw + 6);
        const lSpace = x0 - 6;
        const needPx = lblTxt.length * 5.5 + 8;
        if (rSpace >= Math.min(needPx, 220)) {
          parts.push(`<text x="${(x0 + bw + 6).toFixed(1)}" y="${(y + 16.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="#1e293b" text-anchor="start">${truncSvg(lblTxt, Math.min(240, rSpace - 4), 5.4)}</text>`);
        } else if (lSpace >= Math.min(needPx, 220)) {
          parts.push(`<text x="${(x0 - 6).toFixed(1)}" y="${(y + 16.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="#1e293b" text-anchor="end">${truncSvg(lblTxt, Math.min(240, lSpace - 4), 5.4)}</text>`);
        } else if (bw >= 56 && (bw - 12) >= Math.max(rSpace, lSpace)) {
          parts.push(`<text x="${(x0 + 6).toFixed(1)}" y="${(y + 28).toFixed(1)}" font-size="9.5" font-weight="700" fill="#1e293b">${truncSvg(lblTxt, bw - 12, 5.4)}</text>`);
        } else if (rSpace >= lSpace && rSpace >= 30) {
          parts.push(`<text x="${(x0 + bw + 6).toFixed(1)}" y="${(y + 16.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="#1e293b" text-anchor="start">${truncSvg(lblTxt, rSpace - 4, 5.4)}</text>`);
        } else if (lSpace >= 30) {
          parts.push(`<text x="${(x0 - 6).toFixed(1)}" y="${(y + 16.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="#1e293b" text-anchor="end">${truncSvg(lblTxt, lSpace - 4, 5.4)}</text>`);
        }
      } else {
        const deptObj = model.colorByDept && r.deptId ? model.deptMap[r.deptId] : null;
        let bgCol = isDone ? '#a7f3d0' : (isCrit ? '#fecdd3' : '#c7d2fe');
        let fgCol = isDone ? '#059669' : (isCrit ? '#e11d48' : '#4f46e5');
        let brCol = isDone ? '#047857' : (isCrit ? '#be123c' : '#4338ca');
        if (deptObj && deptObj.color && !isDone) {
          const dRgb = hexToRgb(deptObj.color);
          const tRgb = tintRgb(dRgb, 0.28);
          bgCol = `rgb(${tRgb[0]},${tRgb[1]},${tRgb[2]})`;
          fgCol = deptObj.color;
          brCol = isCrit ? '#e11d48' : deptObj.color;
        }
        const barTop = (model.showBaseline && Number.isFinite(r.baselineStartMs)) ? y + 5 : y + 7;
        const barH = (model.showBaseline && Number.isFinite(r.baselineStartMs)) ? rowH - 15 : rowH - 14;
        parts.push(`<rect x="${x0.toFixed(1)}" y="${barTop}" width="${bw.toFixed(1)}" height="${barH}" rx="4" fill="${bgCol}" stroke="${brCol}" stroke-width="1"/>`);
        if (r.percentComplete > 0) parts.push(`<rect x="${x0.toFixed(1)}" y="${barTop}" width="${Math.max(3, bw * r.percentComplete / 100).toFixed(1)}" height="${barH}" rx="3.5" fill="${fgCol}"/>`);
        const rSpace = svgW - (x0 + bw + 6);
        const lSpace = x0 - 6;
        const needPx = lblTxt.length * 5.5 + 8;
        if (bw >= 80 && (r.percentComplete === 0 || r.percentComplete === 100) && ((bw - 12) >= Math.min(needPx, 200) || (bw - 12) >= Math.max(rSpace, lSpace))) {
          const tc = r.percentComplete === 100 ? '#ffffff' : '#0f172a';
          parts.push(`<text x="${(x0 + 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="${tc}">${truncSvg(lblTxt, bw - 12, 5.4)}</text>`);
        } else if (rSpace >= Math.min(needPx, 220)) {
          parts.push(`<text x="${(x0 + bw + 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="#334155" text-anchor="start">${truncSvg(lblTxt, Math.min(240, rSpace - 4), 5.4)}</text>`);
        } else if (lSpace >= Math.min(needPx, 220)) {
          parts.push(`<text x="${(x0 - 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="#334155" text-anchor="end">${truncSvg(lblTxt, Math.min(240, lSpace - 4), 5.4)}</text>`);
        } else if (bw >= 44) {
          parts.push(`<rect x="${(x0 + 3).toFixed(1)}" y="${(barTop + 2).toFixed(1)}" width="${Math.max(18, bw - 6).toFixed(1)}" height="${Math.max(10, barH - 4).toFixed(1)}" rx="3" fill="rgba(255,255,255,0.88)"/>`);
          parts.push(`<text x="${(x0 + 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="#0f172a">${truncSvg(lblTxt, bw - 12, 5.4)}</text>`);
        } else if (rSpace >= lSpace && rSpace >= 30) {
          parts.push(`<text x="${(x0 + bw + 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="#334155" text-anchor="start">${truncSvg(lblTxt, rSpace - 4, 5.4)}</text>`);
        } else if (lSpace >= 30) {
          parts.push(`<text x="${(x0 - 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="600" fill="#334155" text-anchor="end">${truncSvg(lblTxt, lSpace - 4, 5.4)}</text>`);
        }
      }
    });

    if (model.showToday && model.todayMs >= model.spanStartMs && model.todayMs <= model.spanEndMs) {
      const tx = msToX(model.todayMs + DAY_MS * 0.5);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="20" x2="${tx.toFixed(1)}" y2="${totalH}" stroke="#0ea5e9" stroke-width="1.5" stroke-dasharray="4 3"/>`);
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${totalH}" style="width:100%;height:${totalH}px;display:block">${mClipDefs.length ? `<defs>${mClipDefs.join('')}</defs>` : ''}${parts.join('')}</svg>`;
  }

  function buildPrintHtml(model, svgHtml) {
    const chartSvg = svgHtml || buildFallbackPrintChartSvg(model);
    const rowsHtml = model.rows.map(r => `
      <tr>
        <td>${escHtml(r.wbs)}</td>
        <td style="padding-left:${8 + (r.depth || 0) * 14}px;font-weight:${r.isSummary ? 700 : 400}">${r.isMilestone ? '&#9670; ' : ''}${escHtml(r.name)}</td>
        <td style="text-align:right">${r.isMilestone ? '0d' : `${r.durationDays}d`}</td>
        <td>${escHtml(String(r.start || '').slice(2))}</td>
        <td>${escHtml(String(r.finish || '').slice(2))}</td>
        <td style="text-align:right">${r.percentComplete}%</td>
      </tr>`).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Gantt - ${escHtml(model.projectCode)}</title>
      <style>
        @page{size:landscape;margin:8mm}
        *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:14px;color:#0f172a;background:#fff}
        .no-print{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;margin-bottom:10px;border-radius:8px;background:#f0fdfa;border:1px solid #99f6e4;font-size:12px}
        .no-print button{padding:6px 12px;border-radius:6px;border:0;background:#0d9488;color:#fff;font-weight:700;cursor:pointer}
        @media print{.no-print{display:none!important}body{padding:0}}
        .hdr{background:#0f172a;color:#fff;padding:10px 14px;border-radius:6px 6px 0 0;border-bottom:3px solid #0d9488}
        .hdr h2{margin:0;font-size:15px}
        .hdr p{margin:3px 0 0;font-size:11px;color:#cbd5e1}
        .wrap{display:flex;border:1px solid #cbd5e1;border-top:0;align-items:flex-start}
        .tbl-pane{flex:0 0 430px;border-right:1px solid #cbd5e1}
        .chart-pane{flex:1 1 auto;min-width:0;overflow:hidden}
        .chart-pane svg{width:100%!important;height:auto!important;display:block}
        table{width:100%;border-collapse:collapse;font-size:11px;table-layout:fixed}
        thead tr{height:42px;background:#f1f5f9}
        tbody tr{height:34px}
        th,td{border-bottom:1px solid #e2e8f0;border-right:1px solid #e2e8f0;padding:0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        th{text-align:left;color:#334155;font-weight:700}
      </style>
      </head><body>
      <div class="no-print"><span>Print Preview — click <strong>Save as PDF / Print</strong> in landscape mode</span><button type="button" onclick="window.print()">Print / Save as PDF</button></div>
      <div class="hdr">
        <h2>Gantt Schedule &mdash; [${escHtml(model.projectCode)}] ${escHtml(model.projectName)}</h2>
        <p>${escHtml(model.projectStart)} to ${escHtml(model.projectFinish)} &middot; ${model.rows.length} tasks &middot; ${model.milestoneCount} milestones &middot; ${model.criticalCount} critical &middot; ${model.overallPercent}% overall</p>
      </div>
      <div class="wrap">
        <div class="tbl-pane">
          <table><thead><tr><th style="width:40px">WBS</th><th>Task / Milestone</th><th style="width:38px;text-align:right">Dur</th><th style="width:62px">Start</th><th style="width:62px">Finish</th><th style="width:40px;text-align:right">%</th></tr></thead><tbody>${rowsHtml}</tbody></table>
        </div>
        <div class="chart-pane">${chartSvg}</div>
      </div>
      </body></html>`;
  }

  G.pdf = {
    pdfSafe,
    pdfFilename,
    buildPdfModel,
    renderPdf,
    buildPrintHtml,
  };
})();

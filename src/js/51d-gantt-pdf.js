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

  function wrapTextLines(doc, text, maxW, maxLines = 2) {
    const clean = pdfSafe(text).replace(/\s+/g, ' ').trim();
    if (!clean || maxW <= 2) return [''];
    const widthOf = (s) => (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(s) : s.length * 1.65);
    if (widthOf(clean) <= maxW || maxLines <= 1) return [fitText(doc, clean, maxW)];
    const words = clean.split(' ');
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const cand = cur ? `${cur} ${w}` : w;
      if (widthOf(cand) <= maxW) {
        cur = cand;
      } else if (!cur) {
        const fitted = fitText(doc, w, maxW);
        lines.push(fitted);
        if (lines.length >= maxLines) return lines;
      } else {
        lines.push(cur);
        if (lines.length >= maxLines - 1) {
          const rest = words.slice(i).join(' ');
          lines.push(fitText(doc, rest, maxW));
          return lines;
        }
        cur = w;
      }
    }
    if (cur) lines.push(fitText(doc, cur, maxW));
    return lines.length > 0 ? lines.slice(0, maxLines) : [''];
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
    const orientation = opts.orientation === 'portrait' ? 'portrait' : 'landscape';
    const scaleMode = (opts.scaleMode === 'tile' || opts.scaleMode === 'fit_page') ? opts.scaleMode : 'fit';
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
    const allRowNumToId = new Map();
    const origRowNumById = new Map();
    allTasks.forEach((t, i) => {
      if (!t || !t.id) return;
      const rn = Number(t.rowNum) || (i + 1);
      allRowNumToId.set(rn, String(t.id));
      origRowNumById.set(String(t.id), rn);
    });
    const rows = (includeCompleted ? allTasks : allTasks.filter(t => t.isSummary || !t.isCompleted))
      .map((r, idx) => {
        const predStr = String(r.predecessorText || '');
        let preds = Array.isArray(r.predecessors)
          ? r.predecessors
            .filter(p => p && p.taskId)
            .map(p => ({
              taskId: String(p.taskId),
              type: String(p.type || 'FS').toUpperCase(),
              lagDays: Math.trunc(Number(p.lagDays) || 0),
            }))
          : [];
        if (preds.length === 0 && predStr.trim() && G.cpm && typeof G.cpm.parsePredecessorString === 'function') {
          preds = G.cpm.parsePredecessorString(predStr, allRowNumToId);
        }
        return {
          ...r,
          id: String(r.id),
          rowNum: Number(r.rowNum) || origRowNumById.get(String(r.id)) || (idx + 1),
          predecessorText: predStr,
          predecessors: preds,
        };
      });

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

    const sliceCalDays = scaleMode === 'tile'
      ? (orientation === 'portrait' ? (format === 'a3' ? 56 : 42) : (format === 'a3' ? 84 : 56))
      : totalCalDays;
    const hSlices = [];
    for (let s = spanStartMs; s <= spanEndMs; s += sliceCalDays * DAY_MS) {
      const e = Math.min(spanEndMs, s + (sliceCalDays - 1) * DAY_MS);
      hSlices.push({ startMs: s, endMs: e, calDays: Math.max(1, Math.round((e - s) / DAY_MS) + 1) });
      if (e >= spanEndMs) break;
    }

    return {
      format,
      orientation,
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

  function getPdfCols(isA3, isPortrait) {
    if (isA3) {
      return isPortrait
        ? { id: 6.5, wbs: 10.5, name: 43, dur: 8.5, start: 15, finish: 15, pred: 16, pct: 8.5 }
        : { id: 8.5, wbs: 13.5, name: 60, dur: 11, start: 19, finish: 19, pred: 22, pct: 10.5 };
    }
    return isPortrait
      ? { id: 5.5, wbs: 8.5, name: 33, dur: 7.5, start: 13.5, finish: 13.5, pred: 13.5, pct: 7.5 }
      : { id: 6.5, wbs: 10.5, name: 43, dur: 8.5, start: 15, finish: 15, pred: 16, pct: 8.5 };
  }

  function renderPdf(JsPdfCtor, model) {
    const isA3 = model.format === 'a3';
    const orientation = model.orientation === 'portrait' ? 'portrait' : 'landscape';
    const isPortrait = orientation === 'portrait';
    const doc = new JsPdfCtor({ orientation, unit: 'mm', format: isA3 ? 'a3' : 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = isPortrait ? 8 : 10;
    const contentW = pageW - margin * 2;

    const leftCols = getPdfCols(isA3, isPortrait);
    const tableW = leftCols.id + leftCols.wbs + leftCols.name + leftCols.dur + leftCols.start + leftCols.finish + leftCols.pred + leftCols.pct;
    const tlX = margin + tableW;
    const tlW = contentW - tableW;

    const headerH = 18;
    const legendH = 7;
    const tlHeaderH = 11;
    const singleRowH = 6.0;
    const doubleRowH = 8.8;
    const footerH = 8;

    const firstPageGridTop = margin + headerH + legendH + 2;
    const contPageGridTop = margin + 12;

    const availFirstH = Math.max(30, pageH - margin - footerH - firstPageGridTop - tlHeaderH);
    const availContH = Math.max(30, pageH - margin - footerH - contPageGridTop - tlHeaderH);

    // Precompute authoritative row heights with up to 2 wrapped lines for long task names & multi-predecessor lists
    const isFitPage = model.scaleMode === 'fit_page';
    const baseFontSize = isPortrait ? 6.4 : 6.8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(baseFontSize);
    let preparedRows = (model.rows || []).map((r, idx) => {
      const indentMm = Math.min(isPortrait ? 8.5 : 12, (r.depth || 0) * (isPortrait ? 2.0 : 2.5));
      const prefix = r.isMilestone ? '* ' : '';
      doc.setFont('helvetica', r.isSummary ? 'bold' : 'normal');
      const nameLines = wrapTextLines(doc, prefix + r.name, leftCols.name - 2.4 - indentMm, 2);
      doc.setFont('helvetica', 'normal');
      const predLines = wrapTextLines(doc, r.predecessorText || '', leftCols.pred - 1.6, 2);
      const rowH = (nameLines.length > 1 || predLines.length > 1) ? doubleRowH : singleRowH;
      return {
        ...r,
        id: String(r.id),
        rowNum: Number(r.rowNum) || (idx + 1),
        _globalIdx: idx,
        _indentMm: indentMm,
        _nameLines: nameLines,
        _predLines: predLines,
        _rowH: rowH,
      };
    });

    let pdfRowScale = 1;
    let tableFontSize = baseFontSize;
    const vChunks = [];
    if (preparedRows.length === 0) {
      vChunks.push({ rows: [], startIdx: 0, isFirst: true, bodyH: singleRowH });
    } else if (isFitPage) {
      const naturalH = preparedRows.reduce((acc, r) => acc + r._rowH, 0);
      if (naturalH > availFirstH) {
        const singlePassH = preparedRows.length * singleRowH;
        const targetRowH = singlePassH <= availFirstH ? singleRowH : (availFirstH / preparedRows.length);
        pdfRowScale = Math.min(1, targetRowH / singleRowH);
        tableFontSize = Math.max(4.1, baseFontSize * (0.45 + 0.55 * pdfRowScale));
        doc.setFontSize(tableFontSize);
        preparedRows = preparedRows.map(r => {
          const prefix = r.isMilestone ? '* ' : '';
          doc.setFont('helvetica', r.isSummary ? 'bold' : 'normal');
          const nameLines = [fitText(doc, prefix + r.name, leftCols.name - 2.2 - r._indentMm)];
          doc.setFont('helvetica', 'normal');
          const predLines = [fitText(doc, r.predecessorText || '', leftCols.pred - 1.4)];
          return { ...r, _nameLines: nameLines, _predLines: predLines, _rowH: targetRowH };
        });
      }
      const totalBodyH = preparedRows.reduce((acc, r) => acc + r._rowH, 0);
      vChunks.push({ rows: preparedRows, startIdx: 0, isFirst: true, bodyH: Math.max(2.5, totalBodyH) });
    } else {
      let idx = 0;
      let isFirst = true;
      while (idx < preparedRows.length) {
        const capH = isFirst ? availFirstH : availContH;
        const chunkRows = [];
        let usedH = 0;
        const startIdx = idx;
        while (idx < preparedRows.length) {
          const candidate = preparedRows[idx];
          if (chunkRows.length > 0 && usedH + candidate._rowH > capH) break;
          chunkRows.push(candidate);
          usedH += candidate._rowH;
          idx++;
        }
        vChunks.push({ rows: chunkRows, startIdx, isFirst, bodyH: Math.max(singleRowH, usedH) });
        isFirst = false;
      }
    }

    const rowChunkIndex = new Map();
    vChunks.forEach((vc, vIdx) => vc.rows.forEach(r => rowChunkIndex.set(String(r.id), vIdx)));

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
          doc.setFontSize(isPortrait ? 10.5 : 12);
          const title = pdfSafe(`Project Gantt Schedule - [${model.projectCode}] ${model.projectName}`);
          doc.text(fitText(doc, title, contentW - (isPortrait ? 45 : 60)), margin + 4, margin + 7.2);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(isPortrait ? 7.2 : 8);
          doc.setTextColor(203, 213, 225);
          const sub = pdfSafe(
            `Span: ${model.projectStart} to ${model.projectFinish} (${model.totalWorkingDays} workdays)  |  ` +
            `${model.rows.length} tasks  |  ${model.milestoneCount} milestones  |  ` +
            `${model.criticalCount} critical  |  ${model.overallPercent}% overall`
          );
          doc.text(fitText(doc, sub, contentW - 8), margin + 4, margin + 13.4);

          doc.setFontSize(7.2);
          doc.text(pdfSafe(`Generated ${model.dateStr} by ${model.userName}`), pageW - margin - 4, margin + 7.2, { align: 'right' });

          // Legend strip
          const ly = margin + headerH + 1.5;
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.rect(margin, ly, contentW, legendH - 1, 'FD');

          const items = [
            { type: 'bar', color: [79, 70, 229], label: 'Task' },
            { type: 'bar', color: [225, 29, 72], label: 'Critical Path' },
            { type: 'bar', color: [5, 150, 105], label: 'Completed' },
            { type: 'summary', color: [51, 65, 85], label: 'Summary' },
            { type: 'diamond', color: [217, 119, 6], label: 'Milestone' },
            ...(model.showBaseline && model.hasBaseline ? [{ type: 'baseline', color: [100, 116, 139], label: 'Baseline' }] : []),
            { type: 'today', color: [14, 165, 233], label: 'Today' },
            { type: 'shade', fill: [254, 243, 199], stroke: [245, 158, 11], label: 'Holiday' },
            { type: 'shade', fill: [254, 226, 226], stroke: [225, 29, 72], label: 'Shutdown' },
            { type: 'partial', color: [139, 92, 246], label: 'Partial Holiday' },
          ];
          doc.setFont('helvetica', 'bold');
          let fontSize = isPortrait ? 6.2 : 6.8;
          let swatchW = isPortrait ? 4.2 : 5.0;
          let labelPad = isPortrait ? 1.4 : 1.8;
          let itemGap = isPortrait ? 3.2 : 5.0;
          const measureLegendWidth = (fz, sw, pad, gap) => {
            doc.setFontSize(fz);
            return items.reduce((sum, it, idx) => {
              const tw = typeof doc.getTextWidth === 'function' ? doc.getTextWidth(it.label) : it.label.length * fz * 0.24;
              return sum + sw + pad + tw + (idx < items.length - 1 ? gap : 0);
            }, 0);
          };
          let guard = 0;
          while (
            guard++ < 12
            && measureLegendWidth(fontSize, swatchW, labelPad, itemGap) > contentW - 5
            && (fontSize > 4.8 || swatchW > 2.8 || labelPad > 0.8 || itemGap > 1.0)
          ) {
            fontSize = Math.max(4.8, Number((fontSize - 0.3).toFixed(2)));
            swatchW = Math.max(2.8, Number((swatchW - 0.2).toFixed(2)));
            labelPad = Math.max(0.8, Number((labelPad - 0.1).toFixed(2)));
            itemGap = Math.max(1.0, Number((itemGap - 0.4).toFixed(2)));
          }
          doc.setFontSize(fontSize);
          let lx = margin + 2.5;
          items.forEach(it => {
            if (it.type === 'bar') {
              doc.setFillColor(...it.color);
              doc.roundedRect(lx, ly + 1.7, swatchW, 2.6, 0.7, 0.7, 'F');
            } else if (it.type === 'summary') {
              doc.setFillColor(...it.color);
              doc.rect(lx, ly + 1.9, swatchW, 1.4, 'F');
            } else if (it.type === 'baseline') {
              doc.setFillColor(...it.color);
              doc.rect(lx, ly + 2.6, swatchW, 1.1, 'F');
            } else if (it.type === 'diamond') {
              drawDiamond(doc, lx + swatchW * 0.5, ly + 3, Math.min(1.5, swatchW * 0.34), it.color, [120, 53, 15]);
            } else if (it.type === 'today') {
              doc.setDrawColor(...it.color);
              doc.setLineWidth(0.4);
              doc.line(lx + swatchW * 0.5, ly + 1.1, lx + swatchW * 0.5, ly + 4.9);
            } else if (it.type === 'shade') {
              doc.setFillColor(...it.fill);
              doc.setDrawColor(...it.stroke);
              doc.setLineWidth(0.22);
              doc.rect(lx, ly + 1.5, swatchW, 3.0, 'FD');
            } else if (it.type === 'partial') {
              doc.setFillColor(...it.color);
              doc.rect(lx, ly + 2.35, swatchW, 1.3, 'F');
            }
            doc.setTextColor(51, 65, 85);
            doc.text(it.label, lx + swatchW + labelPad, ly + 4);
            const tw = typeof doc.getTextWidth === 'function' ? doc.getTextWidth(it.label) : it.label.length * fontSize * 0.24;
            lx += swatchW + labelPad + tw + itemGap;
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
        const bodyH = vChunk.bodyH;

        // Table + Timeline Header Frame
        doc.setFillColor(226, 232, 240);
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.24);
        doc.rect(margin, gridTop, contentW, tlHeaderH, 'FD');

        // Left Table Column Headers
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isPortrait ? 6.4 : 7);
        doc.setTextColor(15, 23, 42);
        let cx = margin;
        const cols = [
          { w: leftCols.id, label: 'ID', align: 'right' },
          { w: leftCols.wbs, label: 'WBS', align: 'left' },
          { w: leftCols.name, label: 'Task / Milestone', align: 'left' },
          { w: leftCols.dur, label: 'Dur', align: 'right' },
          { w: leftCols.start, label: 'Start', align: 'center' },
          { w: leftCols.finish, label: 'Finish', align: 'center' },
          { w: leftCols.pred, label: 'Pred', align: 'left' },
          { w: leftCols.pct, label: '%', align: 'right' },
        ];
        const colDividers = [];
        cols.forEach(c => {
          colDividers.push(cx + c.w);
          const tx = c.align === 'right' ? cx + c.w - 1.2 : (c.align === 'center' ? cx + c.w / 2 : cx + 1.2);
          doc.text(c.label, tx, gridTop + tlHeaderH - 3.2, { align: c.align });
          cx += c.w;
        });

        // Precompute row Y coordinates and paint full-width zebra + summary shading across BOTH table & timeline
        const rowSlots = [];
        let preRy = bodyTop;
        vChunk.rows.forEach((r, rIdx) => {
          const rh = r._rowH;
          const ry = preRy;
          preRy += rh;
          rowSlots.push({ r, rIdx, ry, rowH: rh });
          if (r.isSummary) {
            doc.setFillColor(228, 234, 242);
            doc.rect(margin, ry, contentW, rh, 'F');
          } else if (rIdx % 2 === 1) {
            doc.setFillColor(241, 245, 249);
            doc.rect(margin, ry, contentW, rh, 'F');
          }
        });

        // Timeline Calendar Header + Gridlines + Vertical Shading (weekend shading preserves zebra bands)
        const sliceSpanMs = Math.max(DAY_MS, slice.endMs - slice.startMs + DAY_MS);
        const msToX = (ms) => tlX + ((ms - slice.startMs) / sliceSpanMs) * tlW;

        const cal = model.calendar;
        const pxPerDay = tlW / slice.calDays;
        const stepDays = pxPerDay >= 3.2 ? 1 : (pxPerDay >= 0.6 ? 7 : 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isPortrait ? 5.4 : 6);
        let lastTickLabelEndX = tlX - 1;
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
              doc.setFillColor(254, 226, 226);
              doc.rect(x, bodyTop, wDay, bodyH, 'F');
            } else if (isHol) {
              doc.setFillColor(254, 243, 199);
              doc.rect(x, bodyTop, wDay, bodyH, 'F');
            } else if (pxPerDay >= 1.0 && (dow === 0 || dow === 6)) {
              if (rowSlots.length > 0) {
                rowSlots.forEach(sl => {
                  const colBg = sl.r.isSummary ? [220, 227, 237] : (sl.rIdx % 2 === 1 ? [234, 239, 246] : [244, 247, 251]);
                  doc.setFillColor(...colBg);
                  doc.rect(x, sl.ry, wDay, sl.rowH, 'F');
                });
              } else {
                doc.setFillColor(244, 247, 251);
                doc.rect(x, bodyTop, wDay, bodyH, 'F');
              }
            }
            if (isPartial) {
              doc.setFillColor(139, 92, 246);
              doc.rect(x, bodyTop - 1, wDay, 1, 'F');
            }
          }
          const isTick = stepDays === 1 || (stepDays === 7 && dow === 1) || (stepDays === 14 && dow === 1 && Math.round((dMs - slice.startMs) / DAY_MS) % 14 < 7);
          if (isTick && x >= tlX && x <= tlX + tlW - 2) {
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.15);
            doc.line(x, gridTop + 5.2, x, bodyTop + bodyH);
            const lbl = String(dt.getUTCDate());
            const lblX = x + 0.8;
            const lblW = typeof doc.getTextWidth === 'function' ? doc.getTextWidth(lbl) : lbl.length * 1.35;
            if (lblX >= tlX + 0.5 && lblX >= lastTickLabelEndX + 1.4 && lblX + lblW <= tlX + tlW - 0.5) {
              doc.setTextColor(71, 85, 105);
              doc.text(lbl, lblX, gridTop + 9.2);
              lastTickLabelEndX = lblX + lblW;
            }
          }
        }

        // Top tier: Months + full-height month boundary guide lines
        let mCur = Date.UTC(new Date(slice.startMs).getUTCFullYear(), new Date(slice.startMs).getUTCMonth(), 1);
        doc.setFontSize(isPortrait ? 6.2 : 6.8);
        doc.setFont('helvetica', 'bold');
        while (mCur <= slice.endMs) {
          const dt = new Date(mCur);
          const nextM = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1);
          const x0 = Math.max(tlX, msToX(mCur));
          const x1 = Math.min(tlX + tlW, msToX(nextM));
          if (x1 - x0 >= 4) {
            const cellW = x1 - x0;
            doc.setDrawColor(148, 163, 184);
            doc.setLineWidth(0.22);
            doc.line(x0, gridTop, x0, gridTop + tlHeaderH / 2);
            if (x0 > tlX + 0.5 && x0 < tlX + tlW - 0.5) {
              doc.setDrawColor(203, 213, 225);
              doc.setLineWidth(0.22);
              doc.line(x0, bodyTop, x0, bodyTop + bodyH);
            }
            const fullLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(2)}`;
            const shortLbl = MONTHS_SHORT[dt.getUTCMonth()];
            const wOf = (s) => (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(s) : s.length * 1.6);
            doc.setTextColor(15, 23, 42);
            if (wOf(fullLbl) + 2.5 <= cellW) doc.text(fullLbl, x0 + 1.5, gridTop + 3.8);
            else if (wOf(shortLbl) + 2.2 <= cellW) doc.text(shortLbl, x0 + 1.2, gridTop + 3.8);
          }
          mCur = nextM;
        }
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        doc.line(tlX, gridTop + 5.2, tlX + tlW, gridTop + 5.2);
        colDividers.forEach(dx => {
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.18);
          doc.line(dx, gridTop, dx, gridTop + tlHeaderH + bodyH);
        });

        // Rows text & Timeline bars
        const rowGeomMap = new Map();
        const deferredBarLabels = [];
        rowSlots.forEach(({ r, ry, rowH }) => {
          const rScale = Math.min(1, rowH / singleRowH);
          const rowFontSz = isFitPage ? tableFontSize : baseFontSize;
          rowGeomMap.set(String(r.id), { cy: ry + rowH / 2, rowH, ry, rScale });

          const isSum = Boolean(r.isSummary);
          const isCrit = model.highlightCritical && Boolean(r.isCritical);
          const isDone = Boolean(r.isCompleted);
          doc.setDrawColor(isSum ? 186 : 218, isSum ? 198 : 226, isSum ? 214 : 236);
          doc.setLineWidth(isSum ? 0.24 : 0.16);
          doc.line(margin, ry + rowH, margin + contentW, ry + rowH);

          // Left columns text
          const singleMidY = ry + rowH / 2 + rowFontSz * 0.145;

          doc.setFontSize(rowFontSz);
          let colX = margin;
          doc.setFont('helvetica', isSum ? 'bold' : 'normal');
          doc.setTextColor(isSum ? 51 : 71, isSum ? 65 : 85, isSum ? 85 : 105);
          doc.text(fitText(doc, String(r.rowNum || (r._globalIdx + 1)), leftCols.id - 1.4), colX + leftCols.id - 1.1, singleMidY, { align: 'right' });
          colX += leftCols.id;

          doc.setFont('helvetica', isSum ? 'bold' : 'normal');
          doc.setTextColor(isCrit ? 185 : (isDone ? 4 : 15), isCrit ? 28 : (isDone ? 120 : 23), isCrit ? 28 : (isDone ? 87 : 42));

          doc.text(fitText(doc, r.wbs, leftCols.wbs - 1.8), colX + 1.1, singleMidY);
          colX += leftCols.wbs;

          const nameLines = r._nameLines || [r.name];
          if (nameLines.length > 1) {
            doc.text(nameLines[0], colX + 1.2 + r._indentMm, ry + 3.4);
            doc.text(nameLines[1], colX + 1.2 + r._indentMm, ry + 6.9);
          } else {
            doc.text(nameLines[0], colX + 1.2 + r._indentMm, singleMidY);
          }
          colX += leftCols.name;

          doc.setFont('helvetica', isSum ? 'bold' : 'normal');
          doc.setTextColor(isSum ? 15 : 51, isSum ? 23 : 65, isSum ? 42 : 85);
          doc.text(`${r.durationDays}d`, colX + leftCols.dur - 1.2, singleMidY, { align: 'right' });
          colX += leftCols.dur;

          doc.text(String(r.start || '').slice(2), colX + leftCols.start / 2, singleMidY, { align: 'center' });
          colX += leftCols.start;

          doc.text(String(r.finish || '').slice(2), colX + leftCols.finish / 2, singleMidY, { align: 'center' });
          colX += leftCols.finish;

          const predLines = r._predLines || [fitText(doc, r.predecessorText || '', leftCols.pred - 1.6)];
          if (predLines.length > 1) {
            doc.text(predLines[0], colX + 1.0, ry + 3.4);
            doc.text(predLines[1], colX + 1.0, ry + 6.9);
          } else {
            doc.text(predLines[0], colX + 1.0, singleMidY);
          }
          colX += leftCols.pred;

          doc.text(`${r.percentComplete}%`, colX + leftCols.pct - 1.2, singleMidY, { align: 'right' });

          // Timeline bar or diamond
          const bStartMs = r.startMs;
          const bEndMs = r.finishMs + DAY_MS;
          if (!Number.isFinite(bStartMs) || !Number.isFinite(bEndMs)) return;
          const rawX0 = msToX(bStartMs);
          const rawX1 = msToX(bEndMs);
          const visX0 = Math.max(tlX, rawX0);
          const visX1 = Math.min(tlX + tlW, rawX1);
          const cy = ry + rowH / 2;

          // Baseline bar / diamond underlay
          const baseUnderOffset = Math.max(0.55, 1.5 * rScale);
          if (model.showBaseline && Number.isFinite(r.baselineStartMs) && Number.isFinite(r.baselineFinishMs)) {
            if (r.isMilestone) {
              const bCx = msToX(r.baselineStartMs + DAY_MS * 0.5);
              if (bCx >= tlX && bCx <= tlX + tlW) {
                drawDiamond(doc, bCx, ry + rowH - baseUnderOffset, Math.max(0.55, 1.15 * rScale), [226, 232, 240], [100, 116, 139]);
              }
            } else {
              const bx0 = Math.max(tlX, msToX(r.baselineStartMs));
              const bx1 = Math.min(tlX + tlW, msToX(r.baselineFinishMs + DAY_MS));
              if (bx1 > bx0 + 0.3) {
                const bbw = Math.min(tlX + tlW - bx0, Math.max(1.0, bx1 - bx0));
                if (bbw > 0.2) {
                  doc.setFillColor(148, 163, 184);
                  doc.rect(bx0, ry + rowH - baseUnderOffset, bbw, Math.max(0.45, 1.0 * rScale), 'F');
                }
              }
            }
          }

          if (r.isMilestone) {
            const mCx = msToX(bStartMs + DAY_MS * 0.5);
            if (mCx >= tlX && mCx <= tlX + tlW) {
              const msR = Math.max(0.85, 1.8 * rScale);
              const fill = isDone ? [5, 150, 105] : (isCrit ? [225, 29, 72] : [217, 119, 6]);
              const stroke = isDone ? [4, 120, 87] : (isCrit ? [159, 18, 57] : [146, 64, 14]);
              drawDiamond(doc, mCx, cy, msR, fill, stroke);
              const rightSpace = tlX + tlW - (mCx + 3);
              const leftSpace = (mCx - 3) - tlX;
              const slipTxt = (model.showBaseline && typeof r.finishVarianceDays === 'number' && r.finishVarianceDays !== 0)
                ? ` (${r.finishVarianceDays > 0 ? '+' : ''}${r.finishVarianceDays}d)`
                : '';
              const msLabel = r.name + slipTxt;
              const fontSizeMs = Math.max(3.8, (isPortrait ? 5.4 : 6.0) * (0.45 + 0.55 * rScale));
              const msTextDy = fontSizeMs * 0.16;
              doc.setFontSize(fontSizeMs);
              doc.setFont('helvetica', 'bold');
              const maxLblW = isPortrait ? 38 : 55;
              const needW = (typeof doc.getTextWidth === 'function' ? doc.getTextWidth(pdfSafe(msLabel)) : pdfSafe(msLabel).length * 1.45) + 1;
              if (rightSpace >= Math.min(needW, maxLblW) || (rightSpace >= 8 && rightSpace >= leftSpace)) {
                const txtOut = fitText(doc, msLabel, Math.min(maxLblW, rightSpace));
                deferredBarLabels.push(() => {
                  doc.setFontSize(fontSizeMs);
                  doc.setFont('helvetica', 'bold');
                  doc.setTextColor(15, 23, 42);
                  doc.text(txtOut, mCx + msR + 1.2, cy + msTextDy);
                });
              } else if (leftSpace >= 8) {
                const txtOut = fitText(doc, msLabel, Math.min(maxLblW, leftSpace));
                deferredBarLabels.push(() => {
                  doc.setFontSize(fontSizeMs);
                  doc.setFont('helvetica', 'bold');
                  doc.setTextColor(15, 23, 42);
                  doc.text(txtOut, mCx - msR - 1.2, cy + msTextDy, { align: 'right' });
                });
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
            const maxLblW = isPortrait ? 38 : 55;
            if (isSum) {
              const sumH = Math.max(0.8, 1.6 * rScale);
              const sumTick = Math.max(0.65, 1.4 * rScale);
              const syTop = cy - sumH * 0.8;
              doc.setFillColor(51, 65, 85);
              doc.rect(visX0, syTop, bw, sumH, 'F');
              if (rawX0 >= tlX && rawX0 + sumTick <= tlX + tlW) doc.triangle(rawX0, syTop + sumH, rawX0 + sumTick, syTop + sumH, rawX0, syTop + sumH + sumTick, 'F');
              if (rawX1 - sumTick >= tlX && rawX1 <= tlX + tlW) doc.triangle(rawX1, syTop + sumH, rawX1 - sumTick, syTop + sumH, rawX1, syTop + sumH + sumTick, 'F');
              if (r.percentComplete > 0 && progVisX1 > visX0 + 0.2) {
                const pw = Math.min(bw, Math.max(0.6, progVisX1 - visX0));
                doc.setFillColor(16, 185, 129);
                doc.rect(visX0, syTop + sumH * 0.2, pw, Math.max(0.45, sumH * 0.56), 'F');
              }
              const fontSizeSum = Math.max(3.8, (isPortrait ? 5.3 : 5.8) * (0.45 + 0.55 * rScale));
              const sumTextDy = fontSizeSum * 0.15;
              doc.setFontSize(fontSizeSum);
              doc.setFont('helvetica', 'bold');
              if (rightRoom >= Math.min(estW, maxLblW)) {
                const txtOut = fitText(doc, lblTxt, Math.min(maxLblW, rightRoom));
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeSum); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 + bw + 1.8, cy + sumTextDy); });
              } else if (leftRoom >= Math.min(estW, maxLblW)) {
                const txtOut = fitText(doc, lblTxt, Math.min(maxLblW, leftRoom));
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeSum); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 - 1.8, cy + sumTextDy, { align: 'right' }); });
              } else if (bw >= 16 && (bw - 4.4) >= Math.max(rightRoom, leftRoom)) {
                const txtOut = fitText(doc, lblTxt, bw - 4.4);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeSum); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 + 2.2, syTop + sumH + sumTextDy * 2); });
              } else if (rightRoom >= leftRoom && rightRoom >= 8) {
                const txtOut = fitText(doc, lblTxt, rightRoom);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeSum); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 + bw + 1.8, cy + sumTextDy); });
              } else if (leftRoom >= 8) {
                const txtOut = fitText(doc, lblTxt, leftRoom);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeSum); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 - 1.8, cy + sumTextDy, { align: 'right' }); });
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
              doc.setLineWidth(isCrit && deptObj ? 0.36 : 0.18);
              const hasTaskBase = model.showBaseline && Number.isFinite(r.baselineStartMs);
              const barH = Math.max(1.2, ((hasTaskBase ? 2.8 : 3.2) * rScale));
              const barY = cy - barH / 2 - (hasTaskBase ? 0.4 * rScale : 0);
              const rx = Math.min(0.8, barH * 0.25);
              doc.roundedRect(visX0, barY, bw, barH, rx, rx, 'FD');
              if (r.percentComplete > 0 && progVisX1 > visX0 + 0.2) {
                const pw = Math.min(bw, Math.max(0.6, progVisX1 - visX0));
                doc.setFillColor(...progFill);
                doc.roundedRect(visX0, barY, pw, barH, rx * 0.85, rx * 0.85, 'F');
              }
              const fontSizeTask = Math.max(3.8, (isPortrait ? 5.3 : 5.8) * (0.45 + 0.55 * rScale));
              const taskTextDy = fontSizeTask * 0.15;
              doc.setFontSize(fontSizeTask);
              doc.setFont('helvetica', 'normal');
              const uniformInside = bw >= 20 && (r.percentComplete === 0 || r.percentComplete === 100)
                && ((bw - 3.2) >= Math.min(estW, maxLblW) || (bw - 3.2) >= Math.max(rightRoom, leftRoom));
              if (uniformInside) {
                const tc = r.percentComplete === 100 ? [255, 255, 255] : [15, 23, 42];
                const txtOut = fitText(doc, lblTxt, bw - 3.2);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(...tc); doc.text(txtOut, visX0 + 1.6, cy + taskTextDy); });
              } else if (rightRoom >= Math.min(estW, maxLblW) || (rightRoom >= 12 && rightRoom >= leftRoom && (r.percentComplete > 0 && r.percentComplete < 100 ? rightRoom >= bw - 4 : true))) {
                const txtOut = fitText(doc, lblTxt, Math.min(maxLblW, rightRoom));
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 + bw + 1.8, cy + taskTextDy); });
              } else if (leftRoom >= Math.min(estW, maxLblW) || (leftRoom >= 12 && leftRoom >= rightRoom)) {
                const txtOut = fitText(doc, lblTxt, Math.min(maxLblW, leftRoom));
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 - 1.8, cy + taskTextDy, { align: 'right' }); });
              } else if (bw >= 10) {
                const innerW = bw - 2.4;
                if (r.percentComplete > 0 && r.percentComplete < 100) {
                  doc.setFillColor(255, 255, 255);
                  doc.roundedRect(visX0 + 0.8, barY + barH * 0.1, Math.max(4, bw - 1.6), Math.max(0.8, barH * 0.78), 0.4, 0.4, 'F');
                }
                const txtOut = fitText(doc, lblTxt, innerW);
                const tc = r.percentComplete === 100 ? [255, 255, 255] : [15, 23, 42];
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(...tc); doc.text(txtOut, visX0 + 1.4, cy + taskTextDy); });
              } else if (rightRoom >= leftRoom && rightRoom >= 6) {
                const txtOut = fitText(doc, lblTxt, rightRoom);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 + bw + 1.8, cy + taskTextDy); });
              } else if (leftRoom >= 6) {
                const txtOut = fitText(doc, lblTxt, leftRoom);
                deferredBarLabels.push(() => { doc.setFontSize(fontSizeTask); doc.setFont('helvetica', 'normal'); doc.setTextColor(15, 23, 42); doc.text(txtOut, visX0 - 1.8, cy + taskTextDy, { align: 'right' }); });
              }
            }
          }
        });

        // Dependency Arrows (multi-predecessor routing, lane staggering & cross-page spans)
        if (model.showDeps) {
          const clampX = (x) => Math.max(tlX, Math.min(tlX + tlW, x));
          const rowsById = new Map(preparedRows.map(x => [String(x.id), x]));
          const rowOrderById = new Map(preparedRows.map((x, i) => [String(x.id), i]));
          const allEdges = [];
          preparedRows.forEach(succ => {
            const succId = String(succ.id);
            const succV = rowChunkIndex.get(succId);
            const succOrder = rowOrderById.get(succId) ?? 0;
            (succ.predecessors || []).forEach(pr => {
              const pred = rowsById.get(String(pr.taskId));
              if (!pred) return;
              const predId = String(pred.id);
              const predV = rowChunkIndex.get(predId);
              const predOrder = rowOrderById.get(predId) ?? 0;
              if (!Number.isFinite(pred.startMs) || !Number.isFinite(succ.startMs)) return;
              const pType = String(pr.type || 'FS').toUpperCase();
              const pX = (pType === 'SS' || pType === 'SF')
                ? msToX(pred.isMilestone ? pred.startMs + DAY_MS * 0.5 : pred.startMs)
                : msToX(pred.isMilestone ? pred.finishMs + DAY_MS * 0.5 : pred.finishMs + DAY_MS);
              const sX = (pType === 'FF' || pType === 'SF')
                ? msToX(succ.isMilestone ? succ.finishMs + DAY_MS * 0.5 : succ.finishMs + DAY_MS)
                : msToX(succ.isMilestone ? succ.startMs + DAY_MS * 0.5 : succ.startMs);
              if (!Number.isFinite(pX) || !Number.isFinite(sX)) return;
              const outSide = (pType === 'SS' || pType === 'SF') ? 'L' : 'R';
              const targetSide = (pType === 'FF' || pType === 'SF') ? 'F' : 'S';
              const comingFromAbove = predV !== succV ? predV < succV : predOrder < succOrder;
              allEdges.push({
                pred,
                succ,
                predId,
                succId,
                predV,
                succV,
                predOrder,
                succOrder,
                pType,
                pX,
                sX,
                outSide,
                targetSide,
                comingFromAbove,
                isEdgeCrit: model.highlightCritical && Boolean(pred.isCritical),
                inIdx: 0,
                inCount: 1,
                outIdx: 0,
              });
            });
          });

          const fanInGroups = new Map();
          const outGroups = new Map();
          allEdges.forEach(e => {
            const fk = `${e.succId}|${e.comingFromAbove ? 'U' : 'D'}|${e.targetSide}`;
            if (!fanInGroups.has(fk)) fanInGroups.set(fk, []);
            fanInGroups.get(fk).push(e);
            const ok = `${Math.round(e.pX * 2)}|${e.outSide}`;
            if (!outGroups.has(ok)) outGroups.set(ok, []);
            outGroups.get(ok).push(e);
          });
          fanInGroups.forEach(list => {
            list.sort((a, b) => (a.predV - b.predV) || (a.predOrder - b.predOrder));
            list.forEach((e, i) => { e.inIdx = i; e.inCount = list.length; });
          });
          outGroups.forEach(list => {
            list.sort((a, b) => (a.predV - b.predV) || (a.predOrder - b.predOrder) || (a.succV - b.succV) || (a.succOrder - b.succOrder));
            list.forEach((e, i) => { e.outIdx = i; });
          });

          const pageEdges = allEdges.filter(e => {
            const predOnPage = e.predV === vIdx && Boolean(rowGeomMap.get(e.predId));
            const succOnPage = e.succV === vIdx && Boolean(rowGeomMap.get(e.succId));
            const spansThroughPage = !predOnPage && !succOnPage && e.predV !== undefined && e.succV !== undefined
              && Math.min(e.predV, e.succV) < vIdx && vIdx < Math.max(e.predV, e.succV);
            if (!predOnPage && !succOnPage && !spansThroughPage) return false;
            if ((e.pX < tlX && e.sX < tlX) || (e.pX > tlX + tlW && e.sX > tlX + tlW)) return false;
            return true;
          });
          pageEdges.sort((a, b) => (a.isEdgeCrit ? 1 : 0) - (b.isEdgeCrit ? 1 : 0));

          pageEdges.forEach(e => {
            const predGeom = rowGeomMap.get(e.predId);
            const succGeom = rowGeomMap.get(e.succId);
            const predOnPage = e.predV === vIdx && Boolean(predGeom);
            const succOnPage = e.succV === vIdx && Boolean(succGeom);
            const spansThroughPage = !predOnPage && !succOnPage;

            doc.setDrawColor(...(e.isEdgeCrit ? [225, 29, 72] : [148, 163, 184]));
            doc.setFillColor(...(e.isEdgeCrit ? [225, 29, 72] : [148, 163, 184]));
            doc.setLineWidth(e.isEdgeCrit ? 0.22 : 0.14);

            const cpX = clampX(e.pX);
            const csX = clampX(e.sX);
            const stubDelta = 1.6 + (e.outIdx % 5) * 0.85;
            const stub = clampX(e.pX + (e.outSide === 'L' ? -stubDelta : stubDelta));

            if (spansThroughPage) {
              doc.line(stub, bodyTop, stub, bodyTop + bodyH);
              return;
            }

            let landX = csX;
            let midY = 0;
            let endY = 0;
            let dirY = 1;
            let succScale = 1;
            if (succOnPage) {
              const succ = e.succ;
              succScale = succGeom.rScale || 1;
              const barHalfH = succ.isMilestone
                ? Math.max(0.85, 1.8 * succScale)
                : (succ.isSummary ? Math.max(0.75, 1.3 * succScale) : Math.max(0.6, ((model.showBaseline && Number.isFinite(succ.baselineStartMs)) ? 1.4 : 1.6) * succScale));
              const sy = succGeom.cy;
              endY = e.comingFromAbove ? (sy - barHalfH) : (sy + barHalfH);
              dirY = e.comingFromAbove ? 1 : -1;
              const tLow = e.comingFromAbove ? (succGeom.ry + 0.25 * succScale) : (succGeom.ry + succGeom.rowH - 0.25 * succScale);
              const tHigh = e.comingFromAbove ? Math.max(tLow + 0.12, endY - 0.65 * succScale) : Math.min(tLow - 0.12, endY + 0.65 * succScale);
              midY = e.inCount > 1
                ? tLow + (tHigh - tLow) * (e.inIdx / (e.inCount - 1))
                : tLow + (tHigh - tLow) * 0.5;

              if (e.inCount > 1) {
                if (succ.isMilestone) {
                  const spread = Math.min(2.2, (e.inCount - 1) * 0.65);
                  landX = clampX(csX + (e.inIdx / (e.inCount - 1) - 0.5) * spread);
                } else {
                  const rawBx0 = msToX(succ.startMs);
                  const rawBx1 = msToX(succ.finishMs + DAY_MS);
                  const barSpan = Math.max(0, rawBx1 - rawBx0);
                  if (barSpan >= 2.2) {
                    const usable = Math.min(barSpan - 0.8, (e.inCount - 1) * 1.3);
                    const stepX = usable / (e.inCount - 1);
                    const targetX = e.targetSide === 'F'
                      ? (rawBx1 - 0.4 - e.inIdx * stepX)
                      : (rawBx0 + 0.4 + e.inIdx * stepX);
                    landX = clampX(targetX);
                  } else {
                    const spread = Math.min(2.4, (e.inCount - 1) * 0.7);
                    landX = clampX(csX + (e.inIdx / (e.inCount - 1) - 0.5) * spread);
                  }
                }
              }
            }

            const arrHalfW = Math.max(0.35, 0.55 * succScale);
            const arrLen = Math.max(0.55, 0.85 * succScale);
            if (predOnPage && succOnPage) {
              const py = predGeom.cy;
              doc.line(cpX, py, stub, py);
              doc.line(stub, py, stub, midY);
              doc.line(stub, midY, landX, midY);
              doc.line(landX, midY, landX, endY);
              if (e.sX >= tlX - 1 && e.sX <= tlX + tlW + 1) {
                doc.triangle(landX, endY, landX - arrHalfW, endY - dirY * arrLen, landX + arrHalfW, endY - dirY * arrLen, 'F');
              }
            } else if (predOnPage && !succOnPage) {
              const py = predGeom.cy;
              const targetEdgeY = e.succV > vIdx ? (bodyTop + bodyH) : bodyTop;
              doc.line(cpX, py, stub, py);
              doc.line(stub, py, stub, targetEdgeY);
            } else if (!predOnPage && succOnPage) {
              const entryEdgeY = e.predV < vIdx ? bodyTop : (bodyTop + bodyH);
              doc.line(stub, entryEdgeY, stub, midY);
              doc.line(stub, midY, landX, midY);
              doc.line(landX, midY, landX, endY);
              if (e.sX >= tlX - 1 && e.sX <= tlX + tlW + 1) {
                doc.triangle(landX, endY, landX - arrHalfW, endY - dirY * arrLen, landX + arrHalfW, endY - dirY * arrLen, 'F');
              }
            }
          });
        }

        // Draw timeline bar & milestone text labels on top of dependency lines
        deferredBarLabels.forEach(drawLbl => drawLbl());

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

  function getPrintSheetConfig(format, orientation) {
    const fmt = format === 'a3' ? 'a3' : 'a4';
    const orient = orientation === 'portrait' ? 'portrait' : 'landscape';
    const isA3 = fmt === 'a3';
    const isPortrait = orient === 'portrait';
    const sheetWidthMm = isA3 ? (isPortrait ? 297 : 420) : (isPortrait ? 210 : 297);
    const sheetHeightMm = isA3 ? (isPortrait ? 420 : 297) : (isPortrait ? 297 : 210);
    const marginMm = 8;
    const sheetWidthPx = isA3 ? (isPortrait ? 1123 : 1587) : (isPortrait ? 794 : 1123);
    const sheetHeightPx = isA3 ? (isPortrait ? 1587 : 1123) : (isPortrait ? 1123 : 794);
    const marginPx = 30;
    const contentW = sheetWidthPx - marginPx * 2;
    const contentH = sheetHeightPx - marginPx * 2;
    const cols = isA3
      ? (isPortrait
        ? { id: 24, wbs: 36, name: 174, dur: 32, start: 54, finish: 54, pred: 58, pct: 30 }
        : { id: 28, wbs: 44, name: 238, dur: 38, start: 60, finish: 60, pred: 72, pct: 36 })
      : (isPortrait
        ? { id: 22, wbs: 30, name: 126, dur: 27, start: 46, finish: 46, pred: 46, pct: 27 }
        : { id: 24, wbs: 36, name: 174, dur: 32, start: 54, finish: 54, pred: 58, pct: 30 });
    const tableW = cols.id + cols.wbs + cols.name + cols.dur + cols.start + cols.finish + cols.pred + cols.pct;
    const chartW = contentW - tableW;
    return {
      format: fmt,
      orientation: orient,
      marginMm,
      marginPx,
      sheetWidthMm,
      sheetHeightMm,
      sheetWidthPx,
      sheetHeightPx,
      contentW,
      contentH,
      cols,
      tableW,
      chartW,
      headerH: 40,
      singleRowH: 22,
      doubleRowH: 34,
    };
  }

  function wrapPrintText(text, maxPx, charPx = 5.3, maxLines = 2) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean || maxPx <= 12) return [''];
    const maxChars = Math.max(4, Math.floor(maxPx / charPx));
    if (clean.length <= maxChars || maxLines <= 1) {
      return [clean.length > maxChars ? clean.slice(0, Math.max(1, maxChars - 3)) + '...' : clean];
    }
    const words = clean.split(' ');
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const cand = cur ? `${cur} ${w}` : w;
      if (cand.length <= maxChars) {
        cur = cand;
      } else if (!cur) {
        lines.push(w.slice(0, Math.max(1, maxChars - 3)) + '...');
        if (lines.length >= maxLines) return lines;
      } else {
        lines.push(cur);
        if (lines.length >= maxLines - 1) {
          const rest = words.slice(i).join(' ');
          lines.push(rest.length > maxChars ? rest.slice(0, Math.max(1, maxChars - 3)) + '...' : rest);
          return lines;
        }
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines.length > 0 ? lines.slice(0, maxLines) : [''];
  }

  function computePrintSlices(model, cfg) {
    if (model.scaleMode !== 'tile') {
      const calDays = Math.max(7, Math.round((model.spanEndMs - model.spanStartMs) / DAY_MS) + 1);
      return [{ startMs: model.spanStartMs, endMs: model.spanEndMs, calDays }];
    }
    const sliceCalDays = cfg.orientation === 'portrait'
      ? (cfg.format === 'a3' ? 56 : 42)
      : (cfg.format === 'a3' ? 84 : 56);
    const out = [];
    for (let s = model.spanStartMs; s <= model.spanEndMs; s += sliceCalDays * DAY_MS) {
      const e = Math.min(model.spanEndMs, s + (sliceCalDays - 1) * DAY_MS);
      out.push({ startMs: s, endMs: e, calDays: Math.max(1, Math.round((e - s) / DAY_MS) + 1) });
      if (e >= model.spanEndMs) break;
    }
    return out;
  }

  function computePrintLayout(model, orientationOverride) {
    const orient = orientationOverride === 'portrait'
      ? 'portrait'
      : (orientationOverride === 'landscape' ? 'landscape' : (model.orientation === 'portrait' ? 'portrait' : 'landscape'));
    const cfg = getPrintSheetConfig(model.format, orient);
    const rows = Array.isArray(model.rows) ? model.rows : [];
    const hSlices = computePrintSlices(model, cfg);
    const isFitPage = model.scaleMode === 'fit_page';

    let prepared = rows.map((r, idx) => {
      const indentPx = Math.min(24, (r.depth || 0) * (orient === 'portrait' ? 6.5 : 8.5));
      const prefix = r.isMilestone ? '\u25C6 ' : '';
      const nameMaxPx = Math.max(24, cfg.cols.name - 10 - indentPx);
      const charPx = orient === 'portrait' ? 5.2 : 5.3;
      const nameLines = wrapPrintText(prefix + r.name, nameMaxPx, charPx, 2);
      const predLines = wrapPrintText(r.predecessorText || '', Math.max(18, cfg.cols.pred - 8), orient === 'portrait' ? 5.0 : 5.2, 2);
      const height = (nameLines.length > 1 || predLines.length > 1) ? cfg.doubleRowH : cfg.singleRowH;
      return {
        ...r,
        id: String(r.id),
        rowNum: Number(r.rowNum) || (idx + 1),
        _idx: idx,
        indentPx,
        nameLines,
        predLines,
        height,
      };
    });

    // Reserve vertical pixels for title banner + legend (page 1) or continuation header (page 2+), table header, and footer
    const firstAvailBodyH = Math.max(120, cfg.contentH - 118 - cfg.headerH - 24);
    const contAvailBodyH = Math.max(120, cfg.contentH - 36 - cfg.headerH - 24);

    let rowScale = 1;
    let fontSizePx = 10;
    const vChunks = [];
    if (prepared.length === 0) {
      vChunks.push({ rows: [], bodyH: cfg.singleRowH, isFirst: true });
    } else if (isFitPage) {
      const naturalH = prepared.reduce((acc, r) => acc + r.height, 0);
      if (naturalH > firstAvailBodyH) {
        const singlePassH = prepared.length * cfg.singleRowH;
        const fitRowH = singlePassH <= firstAvailBodyH
          ? cfg.singleRowH
          : Math.max(10, Math.floor(firstAvailBodyH / prepared.length));
        rowScale = Math.min(1, fitRowH / cfg.singleRowH);
        fontSizePx = Math.max(7.2, Math.round(10 * (0.45 + 0.55 * rowScale) * 10) / 10);
        const charPxScaled = (orient === 'portrait' ? 5.2 : 5.3) * (fontSizePx / 10);
        const predCharPxScaled = (orient === 'portrait' ? 5.0 : 5.2) * (fontSizePx / 10);
        let curY = cfg.headerH;
        prepared = prepared.map(r => {
          const prefix = r.isMilestone ? '\u25C6 ' : '';
          const nameMaxPx = Math.max(24, cfg.cols.name - 8 - r.indentPx);
          const nameLines = wrapPrintText(prefix + r.name, nameMaxPx, charPxScaled, 1);
          const predLines = wrapPrintText(r.predecessorText || '', Math.max(18, cfg.cols.pred - 6), predCharPxScaled, 1);
          const item = { ...r, nameLines, predLines, height: fitRowH, y: curY };
          curY += fitRowH;
          return item;
        });
      } else {
        let curY = cfg.headerH;
        prepared = prepared.map(r => {
          const item = { ...r, y: curY };
          curY += r.height;
          return item;
        });
      }
      const totalBodyH = prepared.reduce((acc, r) => acc + r.height, 0);
      vChunks.push({ rows: prepared, bodyH: Math.max(cfg.singleRowH, totalBodyH), isFirst: true });
    } else {
      let i = 0;
      let isFirst = true;
      while (i < prepared.length) {
        const capH = isFirst ? firstAvailBodyH : contAvailBodyH;
        const group = [];
        let usedH = 0;
        while (i < prepared.length) {
          const item = prepared[i];
          if (group.length > 0 && usedH + item.height > capH) break;
          group.push({ ...item, y: cfg.headerH + usedH });
          usedH += item.height;
          i++;
        }
        vChunks.push({ rows: group, bodyH: Math.max(cfg.singleRowH, usedH), isFirst });
        isFirst = false;
      }
    }

    const rowVChunkMap = new Map();
    vChunks.forEach((vc, vIdx) => vc.rows.forEach(r => rowVChunkMap.set(String(r.id), vIdx)));

    const pages = [];
    let pageNum = 0;
    const totalPages = vChunks.length * hSlices.length;
    vChunks.forEach((vc, vIdx) => {
      hSlices.forEach((slice, hIdx) => {
        pageNum++;
        const spanMs = Math.max(DAY_MS, slice.endMs - slice.startMs + DAY_MS);
        const calDays = Math.max(1, Math.round(spanMs / DAY_MS));
        pages.push({
          pageNum,
          totalPages,
          vIndex: vIdx,
          hIndex: hIdx,
          isFirst: vc.isFirst && hIdx === 0,
          slice,
          spanMs,
          calDays,
          pxPerDay: cfg.chartW / calDays,
          rows: vc.rows,
          bodyH: vc.bodyH,
          totalH: cfg.headerH + vc.bodyH,
        });
      });
    });

    return {
      ...cfg,
      rowScale,
      fontSizePx,
      preparedRows: prepared,
      rowVChunkMap,
      pages,
    };
  }

  function buildPrintPageChartSvg(model, layout, page) {
    const headerH = layout.headerH;
    const svgW = layout.chartW;
    const bodyH = page.bodyH;
    const totalH = page.totalH;
    const slice = page.slice;
    const rowScale = layout.rowScale || 1;
    const msToX = (ms) => ((ms - slice.startMs) / page.spanMs) * svgW;
    const pxPerDay = page.pxPerDay;
    const stepDays = pxPerDay >= 14 ? 1 : (pxPerDay >= 3.2 ? 7 : 14);
    const snapLine = (v) => Math.floor(v) + 0.5;
    const cal = model.calendar;

    const parts = [];
    parts.push(`<rect x="0" y="0" width="${svgW}" height="${headerH}" fill="#e2e8f0"/>`);
    parts.push(`<line x1="0" y1="19.5" x2="${svgW}" y2="19.5" stroke="#cbd5e1" stroke-width="1"/>`);
    parts.push(`<line x1="0" y1="${headerH - 0.5}" x2="${svgW}" y2="${headerH - 0.5}" stroke="#94a3b8" stroke-width="1.2"/>`);

    // Paint full-width zebra & summary shading first so weekend/month guides layer cleanly over them
    const rowGeom = new Map();
    const rowDividers = [];
    page.rows.forEach((r, idx) => {
      const y = r.y;
      const h = r.height;
      rowGeom.set(String(r.id), { y, h, cy: y + h / 2 });
      if (r.isSummary) {
        parts.push(`<rect x="0" y="${y}" width="${svgW}" height="${h}" fill="rgba(226,232,240,0.78)"/>`);
      } else if (idx % 2 === 1) {
        parts.push(`<rect x="0" y="${y}" width="${svgW}" height="${h}" fill="rgba(241,245,249,0.85)"/>`);
      }
      const lineCol = r.isSummary ? '#cbd5e1' : '#e2e8f0';
      rowDividers.push(`<line x1="0" y1="${y + h - 0.5}" x2="${svgW}" y2="${y + h - 0.5}" stroke="${lineCol}" stroke-width="${r.isSummary ? '1.1' : '0.9'}"/>`);
    });

    const clipDefs = [`<clipPath id="ppPrBodyClip_${page.pageNum}"><rect x="0" y="${headerH}" width="${svgW}" height="${bodyH}"/></clipPath>`];
    let mClipIdx = 0;
    let mCur = Date.UTC(new Date(slice.startMs).getUTCFullYear(), new Date(slice.startMs).getUTCMonth(), 1);
    while (mCur <= slice.endMs) {
      const dt = new Date(mCur);
      const nextM = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1);
      const x0 = Math.max(0, msToX(mCur));
      const x1 = Math.min(svgW, msToX(nextM));
      const cellW = x1 - x0;
      if (cellW >= 6) {
        const lx = snapLine(x0);
        parts.push(`<line x1="${lx}" y1="0" x2="${lx}" y2="20" stroke="#94a3b8" stroke-width="1"/>`);
        if (x0 > 2 && x0 < svgW - 2) {
          parts.push(`<line x1="${lx}" y1="${headerH}" x2="${lx}" y2="${totalH}" stroke="#cbd5e1" stroke-width="0.95"/>`);
        }
        let mLbl = '';
        if (cellW >= 58) mLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
        else if (cellW >= 38) mLbl = `${MONTHS_SHORT[dt.getUTCMonth()]} '${String(dt.getUTCFullYear()).slice(2)}`;
        else if (cellW >= 22) mLbl = MONTHS_SHORT[dt.getUTCMonth()];
        if (mLbl) {
          const cid = `ppGtPrClip_${page.pageNum}_${mClipIdx++}`;
          clipDefs.push(`<clipPath id="${cid}"><rect x="${x0.toFixed(1)}" y="0" width="${Math.max(0, cellW - 2).toFixed(1)}" height="19"/></clipPath>`);
          parts.push(`<text x="${(x0 + 4).toFixed(1)}" y="13.5" font-size="9.5" font-weight="700" fill="#0f172a" clip-path="url(#${cid})">${mLbl}</text>`);
        }
      }
      mCur = nextM;
    }

    let lastTickLabelEndX = -10;
    for (let dMs = slice.startMs; dMs <= slice.endMs; dMs += DAY_MS) {
      const dt = new Date(dMs);
      const dow = dt.getUTCDay();
      const x = msToX(dMs);
      const colW = Math.min(svgW - x, Math.max(1, pxPerDay));
      const iso = fmtIso(dMs);
      const isShutdown = Boolean(cal && cal.includeCompanyShutdowns && cal.shutdownDates && cal.shutdownDates.has(iso));
      const isHol = Boolean(cal && cal.holidays && cal.holidays.has(iso));
      const isPartial = Boolean(cal && cal.partialHolidayDates && cal.partialHolidayDates.has(iso));
      if (colW > 0.3) {
        if (isShutdown) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${headerH}" width="${colW.toFixed(2)}" height="${bodyH}" fill="rgba(244,63,94,0.16)"/>`);
        } else if (isHol) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${headerH}" width="${colW.toFixed(2)}" height="${bodyH}" fill="rgba(251,191,36,0.24)"/>`);
        } else if (pxPerDay >= 2.2 && (dow === 0 || dow === 6)) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${headerH}" width="${colW.toFixed(2)}" height="${bodyH}" fill="rgba(203,213,225,0.26)"/>`);
        }
        if (isPartial) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${headerH - 3}" width="${colW.toFixed(2)}" height="3" fill="#8b5cf6"/>`);
        }
      }
      const isTick = stepDays === 1 || (stepDays === 7 && dow === 1) || (stepDays === 14 && dow === 1 && Math.round((dMs - slice.startMs) / DAY_MS) % 14 < 7);
      if (isTick && x >= 0 && x <= svgW - 2) {
        const lx = snapLine(x);
        parts.push(`<line x1="${lx}" y1="20" x2="${lx}" y2="${totalH}" stroke="#e2e8f0" stroke-width="0.85"/>`);
        const lbl = String(dt.getUTCDate());
        const lblX = x + 2;
        const lblW = lbl.length * 5.2 + 2;
        if (lblX >= 2 && lblX >= lastTickLabelEndX + 4 && lblX + lblW <= svgW - 1) {
          parts.push(`<text x="${lblX.toFixed(1)}" y="33.5" font-size="8.5" fill="#475569">${lbl}</text>`);
          lastTickLabelEndX = lblX + lblW;
        }
      }
    }
    if (rowDividers.length > 0) parts.push(rowDividers.join(''));

    const truncSvg = (str, maxPx, charPx = 5.0) => {
      const s = String(str ?? '').trim();
      if (!s || maxPx < 16) return '';
      const maxChars = Math.max(3, Math.floor(maxPx / charPx));
      const cut = s.length > maxChars ? s.slice(0, maxChars - 1) + '...' : s;
      return escHtml(cut);
    };

    const lblFontSz = Math.max(6.8, rowScale < 1 ? 8.8 * (0.55 + 0.45 * rowScale) : 8.8);
    const lblFontAttr = lblFontSz.toFixed(1);
    const lblDy = (lblFontSz * 0.34).toFixed(1);
    const charPxSvg = 4.9 * (lblFontSz / 8.8);
    const haloAttr = 'paint-order="stroke" stroke="rgba(255,255,255,0.88)" stroke-width="2.4" stroke-linejoin="round"';
    const msR = Math.max(3.0, 5.5 * rowScale);
    const barShapeParts = [];
    const barLabelParts = [];
    page.rows.forEach(r => {
      if (!Number.isFinite(r.startMs) || !Number.isFinite(r.finishMs)) return;
      const y = r.y;
      const h = r.height;
      const cy = y + h / 2;
      const rawX0 = msToX(r.startMs);
      const rawX1 = msToX(r.finishMs + DAY_MS);
      const x0 = Math.max(0, rawX0);
      const x1 = Math.min(svgW, rawX1);
      const bw = Math.max(3, x1 - x0);
      const isCrit = model.highlightCritical && r.isCritical;
      const isDone = r.isCompleted;
      const lblTxt = `${r.name}${r.percentComplete > 0 ? ` (${r.percentComplete}%)` : ''}`;

      if (model.showBaseline && Number.isFinite(r.baselineStartMs) && Number.isFinite(r.baselineFinishMs)) {
        const baseYOff = Math.max(2.0, 4.5 * rowScale);
        if (r.isMilestone) {
          const bCx = msToX(r.baselineStartMs + DAY_MS * 0.5);
          if (bCx >= 0 && bCx <= svgW) {
            const bR = Math.max(1.8, 3.2 * rowScale);
            const bCy = y + h - baseYOff;
            barShapeParts.push(`<polygon points="${bCx.toFixed(1)},${(bCy - bR).toFixed(1)} ${(bCx + bR).toFixed(1)},${bCy.toFixed(1)} ${bCx.toFixed(1)},${(bCy + bR).toFixed(1)} ${(bCx - bR).toFixed(1)},${bCy.toFixed(1)}" fill="#e2e8f0" stroke="#64748b" stroke-width="0.9"/>`);
          }
        } else {
          const bx0 = Math.max(0, msToX(r.baselineStartMs));
          const bx1 = Math.min(svgW, msToX(r.baselineFinishMs + DAY_MS));
          if (bx1 > bx0 + 0.5) {
            barShapeParts.push(`<rect x="${bx0.toFixed(1)}" y="${(y + h - baseYOff).toFixed(1)}" width="${Math.max(2, bx1 - bx0).toFixed(1)}" height="${Math.max(1.4, 2.4 * rowScale).toFixed(1)}" rx="1.2" fill="#94a3b8" opacity="0.8"/>`);
          }
        }
      }

      if (r.isMilestone) {
        const cx = msToX(r.startMs + DAY_MS * 0.5);
        if (cx >= -4 && cx <= svgW + 4) {
          const fill = isDone ? '#059669' : (isCrit ? '#e11d48' : '#d97706');
          const pts = `${cx.toFixed(1)},${(cy - msR).toFixed(1)} ${(cx + msR).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + msR).toFixed(1)} ${(cx - msR).toFixed(1)},${cy.toFixed(1)}`;
          barShapeParts.push(`<polygon points="${pts}" fill="${fill}" stroke="#334155" stroke-width="0.9"/>`);
          const lblGap = msR + 2.5;
          const rSpace = svgW - (cx + lblGap);
          const lSpace = cx - lblGap;
          const needPx = r.name.length * charPxSvg + 8;
          if (rSpace >= Math.min(needPx, 190) || (rSpace >= 30 && rSpace >= lSpace)) {
            barLabelParts.push(`<text x="${(cx + lblGap).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="start">${truncSvg(r.name, Math.min(210, rSpace - 3), charPxSvg)}</text>`);
          } else if (lSpace >= 26) {
            barLabelParts.push(`<text x="${(cx - lblGap).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="end">${truncSvg(r.name, Math.min(210, lSpace - 3), charPxSvg)}</text>`);
          }
        }
      } else if (x1 > x0 + 0.5) {
        const rawProgX = rawX0 + Math.max(0, rawX1 - rawX0) * (r.percentComplete / 100);
        const progW = Math.max(0, Math.min(x1, rawProgX) - x0);
        const rSpace = svgW - (x0 + bw + 5);
        const lSpace = x0 - 5;
        const needPx = lblTxt.length * charPxSvg + 8;
        if (r.isSummary) {
          const sumH = Math.max(2.6, 5 * rowScale);
          const syTop = cy - sumH * 0.8;
          barShapeParts.push(`<rect x="${x0.toFixed(1)}" y="${syTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${sumH.toFixed(1)}" rx="1.5" fill="#334155"/>`);
          if (progW > 0.5) barShapeParts.push(`<rect x="${x0.toFixed(1)}" y="${(syTop + sumH * 0.28).toFixed(1)}" width="${progW.toFixed(1)}" height="${Math.max(1.2, sumH * 0.44).toFixed(1)}" fill="#10b981"/>`);
          if (rSpace >= Math.min(needPx, 190)) {
            barLabelParts.push(`<text x="${(x0 + bw + 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="start">${truncSvg(lblTxt, Math.min(210, rSpace - 3), charPxSvg)}</text>`);
          } else if (lSpace >= Math.min(needPx, 190)) {
            barLabelParts.push(`<text x="${(x0 - 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="end">${truncSvg(lblTxt, Math.min(210, lSpace - 3), charPxSvg)}</text>`);
          } else if (bw >= 54 && (bw - 10) >= Math.max(rSpace, lSpace) && rowScale >= 0.75) {
            barLabelParts.push(`<text x="${(x0 + 5).toFixed(1)}" y="${(syTop + sumH + 10).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr}>${truncSvg(lblTxt, bw - 10, charPxSvg)}</text>`);
          } else if (rSpace >= lSpace && rSpace >= 24) {
            barLabelParts.push(`<text x="${(x0 + bw + 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="start">${truncSvg(lblTxt, rSpace - 3, charPxSvg)}</text>`);
          } else if (lSpace >= 24) {
            barLabelParts.push(`<text x="${(x0 - 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="700" fill="#0f172a" ${haloAttr} text-anchor="end">${truncSvg(lblTxt, lSpace - 3, charPxSvg)}</text>`);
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
          const hasBase = model.showBaseline && Number.isFinite(r.baselineStartMs);
          const barH = Math.max(5.5, (hasBase ? 10 : 12) * rowScale);
          const barTop = cy - barH / 2 - (hasBase ? 1.2 * rowScale : 0);
          barShapeParts.push(`<rect x="${x0.toFixed(1)}" y="${barTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH.toFixed(1)}" rx="${Math.min(3, barH * 0.25).toFixed(1)}" fill="${bgCol}" stroke="${brCol}" stroke-width="0.9"/>`);
          if (progW > 0.5) barShapeParts.push(`<rect x="${x0.toFixed(1)}" y="${barTop.toFixed(1)}" width="${Math.max(2.5, progW).toFixed(1)}" height="${barH.toFixed(1)}" rx="${Math.min(2.5, barH * 0.22).toFixed(1)}" fill="${fgCol}"/>`);
          if (bw >= 75 && (r.percentComplete === 0 || r.percentComplete === 100) && ((bw - 10) >= Math.min(needPx, 180) || (bw - 10) >= Math.max(rSpace, lSpace))) {
            const tc = r.percentComplete === 100 ? '#ffffff' : '#0f172a';
            barLabelParts.push(`<text x="${(x0 + 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="${tc}">${truncSvg(lblTxt, bw - 10, charPxSvg)}</text>`);
          } else if (rSpace >= Math.min(needPx, 190)) {
            barLabelParts.push(`<text x="${(x0 + bw + 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="#0f172a" ${haloAttr} text-anchor="start">${truncSvg(lblTxt, Math.min(210, rSpace - 3), charPxSvg)}</text>`);
          } else if (lSpace >= Math.min(needPx, 190)) {
            barLabelParts.push(`<text x="${(x0 - 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="#0f172a" ${haloAttr} text-anchor="end">${truncSvg(lblTxt, Math.min(210, lSpace - 3), charPxSvg)}</text>`);
          } else if (bw >= 44) {
            barLabelParts.push(`<text x="${(x0 + 4).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="${r.percentComplete === 100 ? '#ffffff' : '#0f172a'}">${truncSvg(lblTxt, bw - 8, charPxSvg)}</text>`);
          } else if (rSpace >= lSpace && rSpace >= 22) {
            barLabelParts.push(`<text x="${(x0 + bw + 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="#0f172a" ${haloAttr} text-anchor="start">${truncSvg(lblTxt, rSpace - 3, charPxSvg)}</text>`);
          } else if (lSpace >= 22) {
            barLabelParts.push(`<text x="${(x0 - 5).toFixed(1)}" y="${(cy + Number(lblDy)).toFixed(1)}" font-size="${lblFontAttr}" font-weight="600" fill="#0f172a" ${haloAttr} text-anchor="end">${truncSvg(lblTxt, lSpace - 3, charPxSvg)}</text>`);
          }
        }
      }
    });
    if (barShapeParts.length > 0) {
      parts.push(`<g clip-path="url(#ppPrBodyClip_${page.pageNum})">${barShapeParts.join('')}</g>`);
    }

    if (model.showDeps) {
      const depParts = [];
      const byId = new Map(layout.preparedRows.map(r => [String(r.id), r]));
      const rowOrder = new Map(layout.preparedRows.map((r, i) => [String(r.id), i]));
      const allEdges = [];
      layout.preparedRows.forEach(succ => {
        const succId = String(succ.id);
        const succV = layout.rowVChunkMap.get(succId);
        const succOrd = rowOrder.get(succId) ?? 0;
        (succ.predecessors || []).forEach(pr => {
          const pred = byId.get(String(pr.taskId));
          if (!pred) return;
          if (!Number.isFinite(pred.startMs) || !Number.isFinite(succ.startMs)) return;
          const predId = String(pred.id);
          const predV = layout.rowVChunkMap.get(predId);
          const predOrd = rowOrder.get(predId) ?? 0;
          const pType = String(pr.type || 'FS').toUpperCase();
          const pX = (pType === 'SS' || pType === 'SF')
            ? msToX(pred.isMilestone ? pred.startMs + DAY_MS * 0.5 : pred.startMs)
            : msToX(pred.isMilestone ? pred.finishMs + DAY_MS * 0.5 : pred.finishMs + DAY_MS);
          const sX = (pType === 'FF' || pType === 'SF')
            ? msToX(succ.isMilestone ? succ.finishMs + DAY_MS * 0.5 : succ.finishMs + DAY_MS)
            : msToX(succ.isMilestone ? succ.startMs + DAY_MS * 0.5 : succ.startMs);
          if (!Number.isFinite(pX) || !Number.isFinite(sX)) return;
          const outSide = (pType === 'SS' || pType === 'SF') ? 'L' : 'R';
          const targetSide = (pType === 'FF' || pType === 'SF') ? 'F' : 'S';
          const comingFromAbove = predV !== succV ? predV < succV : predOrd < succOrd;
          allEdges.push({
            pred,
            succ,
            predId,
            succId,
            predV,
            succV,
            predOrd,
            succOrd,
            pType,
            pX,
            sX,
            outSide,
            targetSide,
            comingFromAbove,
            isEdgeCrit: model.highlightCritical && Boolean(pred.isCritical),
            inIdx: 0,
            inCount: 1,
            outIdx: 0,
          });
        });
      });

      const fanInGroups = new Map();
      const outGroups = new Map();
      allEdges.forEach(e => {
        const fk = `${e.succId}|${e.comingFromAbove ? 'U' : 'D'}|${e.targetSide}`;
        if (!fanInGroups.has(fk)) fanInGroups.set(fk, []);
        fanInGroups.get(fk).push(e);
        const ok = `${Math.round(e.pX / 2)}|${e.outSide}`;
        if (!outGroups.has(ok)) outGroups.set(ok, []);
        outGroups.get(ok).push(e);
      });
      fanInGroups.forEach(list => {
        list.sort((a, b) => (a.predV - b.predV) || (a.predOrd - b.predOrd));
        list.forEach((e, i) => { e.inIdx = i; e.inCount = list.length; });
      });
      outGroups.forEach(list => {
        list.sort((a, b) => (a.predV - b.predV) || (a.predOrd - b.predOrd) || (a.succV - b.succV) || (a.succOrd - b.succOrd));
        list.forEach((e, i) => { e.outIdx = i; });
      });

      const pageEdges = allEdges.filter(e => {
        const predOnPage = e.predV === page.vIndex && Boolean(rowGeom.get(e.predId));
        const succOnPage = e.succV === page.vIndex && Boolean(rowGeom.get(e.succId));
        const spansThrough = !predOnPage && !succOnPage && e.predV !== undefined && e.succV !== undefined
          && Math.min(e.predV, e.succV) < page.vIndex && page.vIndex < Math.max(e.predV, e.succV);
        if (!predOnPage && !succOnPage && !spansThrough) return false;
        if ((e.pX < 0 && e.sX < 0) || (e.pX > svgW && e.sX > svgW)) return false;
        return true;
      });
      pageEdges.sort((a, b) => (a.isEdgeCrit ? 1 : 0) - (b.isEdgeCrit ? 1 : 0));

      pageEdges.forEach(e => {
        const predG = rowGeom.get(e.predId);
        const succG = rowGeom.get(e.succId);
        const predOnPage = e.predV === page.vIndex && Boolean(predG);
        const succOnPage = e.succV === page.vIndex && Boolean(succG);
        const spansThrough = !predOnPage && !succOnPage;

        const col = e.isEdgeCrit ? '#e11d48' : '#64748b';
        const markerId = e.isEdgeCrit ? `ppPrArrCrit_${page.pageNum}` : `ppPrArr_${page.pageNum}`;
        const sw = e.isEdgeCrit ? '0.95' : '0.72';
        const stubDelta = 5.5 + (e.outIdx % 5) * 3.2;
        const midX = e.pX + (e.outSide === 'L' ? -stubDelta : stubDelta);

        if (spansThrough) {
          depParts.push(`<path d="M ${midX.toFixed(1)} ${headerH.toFixed(1)} L ${midX.toFixed(1)} ${totalH.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="0.86"/>`);
          return;
        }

        let landX = e.sX;
        let elbowY = 0;
        let endY = 0;
        if (succOnPage) {
          const succ = e.succ;
          const sy = succG.cy;
          const barHalfH = succ.isMilestone
            ? msR
            : (succ.isSummary ? Math.max(2.0, 4.0 * rowScale) : Math.max(2.75, ((model.showBaseline && Number.isFinite(succ.baselineStartMs)) ? 5.0 : 6.0) * rowScale));
          endY = e.comingFromAbove ? (sy - barHalfH) : (sy + barHalfH);
          const gOuter = e.comingFromAbove ? (succG.y + 1.1 * rowScale) : (succG.y + succG.h - 1.1 * rowScale);
          const gInner = e.comingFromAbove ? Math.max(gOuter + 0.6, endY - 2.0 * rowScale) : Math.min(gOuter - 0.6, endY + 2.0 * rowScale);
          elbowY = e.inCount > 1
            ? gOuter + (gInner - gOuter) * (e.inIdx / (e.inCount - 1))
            : gOuter + (gInner - gOuter) * 0.5;

          if (e.inCount > 1) {
            if (succ.isMilestone) {
              const spread = Math.min(8.0, (e.inCount - 1) * 2.4);
              landX = e.sX + (e.inIdx / (e.inCount - 1) - 0.5) * spread;
            } else {
              const bx0 = msToX(succ.startMs);
              const bx1 = msToX(succ.finishMs + DAY_MS);
              const barSpan = Math.max(0, bx1 - bx0);
              if (barSpan >= 8) {
                const usable = Math.min(barSpan - 3.0, (e.inCount - 1) * 4.8);
                const stepX = usable / (e.inCount - 1);
                landX = e.targetSide === 'F'
                  ? (bx1 - 1.5 - e.inIdx * stepX)
                  : (bx0 + 1.5 + e.inIdx * stepX);
              } else {
                const spread = Math.min(9.0, (e.inCount - 1) * 2.8);
                landX = e.sX + (e.inIdx / (e.inCount - 1) - 0.5) * spread;
              }
            }
          }
        }

        if (predOnPage && succOnPage) {
          const py = predG.cy;
          depParts.push(`<path d="M ${e.pX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${elbowY.toFixed(1)} L ${landX.toFixed(1)} ${elbowY.toFixed(1)} L ${landX.toFixed(1)} ${endY.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="0.86" marker-end="url(#${markerId})"/>`);
        } else if (predOnPage && !succOnPage) {
          const py = predG.cy;
          const edgeY = e.succV > page.vIndex ? totalH : headerH;
          depParts.push(`<path d="M ${e.pX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${edgeY.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="0.86"/>`);
        } else if (!predOnPage && succOnPage) {
          const entryY = e.predV < page.vIndex ? headerH : totalH;
          depParts.push(`<path d="M ${midX.toFixed(1)} ${entryY.toFixed(1)} L ${midX.toFixed(1)} ${elbowY.toFixed(1)} L ${landX.toFixed(1)} ${elbowY.toFixed(1)} L ${landX.toFixed(1)} ${endY.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="0.86" marker-end="url(#${markerId})"/>`);
        }
      });
      if (depParts.length > 0) {
        parts.push(`<g clip-path="url(#ppPrBodyClip_${page.pageNum})">${depParts.join('')}</g>`);
      }
    }

    if (barLabelParts.length > 0) {
      parts.push(`<g clip-path="url(#ppPrBodyClip_${page.pageNum})">${barLabelParts.join('')}</g>`);
    }

    if (model.showToday && model.todayMs >= slice.startMs && model.todayMs <= slice.endMs) {
      const tx = snapLine(msToX(model.todayMs + DAY_MS * 0.5));
      parts.push(`<line x1="${tx}" y1="20" x2="${tx}" y2="${totalH}" stroke="#0ea5e9" stroke-width="1.4" stroke-dasharray="4 3"/>`);
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${totalH}" viewBox="0 0 ${svgW} ${totalH}" style="width:${svgW}px;height:${totalH}px;display:block;flex:0 0 ${svgW}px">
      <defs>
        ${clipDefs.join('')}
        <marker id="ppPrArr_${page.pageNum}" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="4.4" markerHeight="4.4" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b"/></marker>
        <marker id="ppPrArrCrit_${page.pageNum}" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="4.8" markerHeight="4.8" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48"/></marker>
      </defs>
      ${parts.join('')}
    </svg>`;
  }

  function renderPrintPagesHtml(model, layout, customSvgHtml) {
    const c = layout.cols;
    const fz = layout.fontSizePx || 10;
    const nameLh = Math.max(9, Math.round(fz * 1.2));
    const compactStyle = (layout.rowScale && layout.rowScale < 1)
      ? `font-size:${fz}px;line-height:${nameLh}px;max-height:${nameLh * 2}px`
      : '';
    return layout.pages.map(page => {
      const chartSvg = (customSvgHtml && page.pageNum === 1) ? customSvgHtml : buildPrintPageChartSvg(model, layout, page);
      const rowsHtml = page.rows.map((r, idx) => {
        const isCrit = model.highlightCritical && r.isCritical;
        const rowBg = r.isSummary ? '#e2e8f0' : (idx % 2 === 1 ? '#f1f5f9' : '#ffffff');
        const txtCol = isCrit ? '#b91c1c' : (r.isCompleted ? '#047857' : '#0f172a');
        const numCol = r.isSummary ? '#0f172a' : '#334155';
        const btmCol = r.isSummary ? '#cbd5e1' : '#e2e8f0';
        const linesHtml = (r.nameLines || [r.name]).map(ln => `<div>${escHtml(ln)}</div>`).join('');
        const predLinesHtml = (r.predLines || [r.predecessorText || '']).map(ln => `<div>${escHtml(ln)}</div>`).join('');
        return `
        <tr data-row-id="${escHtml(r.id)}" data-row-y="${r.y}" data-row-h="${r.height}" style="height:${r.height}px;background:${rowBg};color:${txtCol};font-size:${fz}px">
          <td style="width:${c.id}px;height:${r.height}px;text-align:right;color:#475569;font-weight:600;border-bottom-color:${btmCol}">${escHtml(String(r.rowNum || (r._idx + 1)))}</td>
          <td style="width:${c.wbs}px;height:${r.height}px;font-weight:${r.isSummary ? 700 : 500};border-bottom-color:${btmCol}">${escHtml(r.wbs)}</td>
          <td style="width:${c.name}px;height:${r.height}px;font-weight:${r.isSummary ? 700 : 500};border-bottom-color:${btmCol}"><div class="pp-pr-name" style="padding-left:${r.indentPx}px${compactStyle ? ';' + compactStyle : ''}">${linesHtml}</div></td>
          <td style="width:${c.dur}px;height:${r.height}px;text-align:right;color:${numCol};font-weight:${r.isSummary ? 700 : 400};border-bottom-color:${btmCol}">${r.durationDays}d</td>
          <td style="width:${c.start}px;height:${r.height}px;text-align:center;color:${numCol};font-weight:${r.isSummary ? 700 : 400};border-bottom-color:${btmCol}">${escHtml(String(r.start || '').slice(2))}</td>
          <td style="width:${c.finish}px;height:${r.height}px;text-align:center;color:${numCol};font-weight:${r.isSummary ? 700 : 400};border-bottom-color:${btmCol}">${escHtml(String(r.finish || '').slice(2))}</td>
          <td style="width:${c.pred}px;height:${r.height}px;color:${numCol};border-bottom-color:${btmCol}"><div class="pp-pr-name"${compactStyle ? ` style="${compactStyle}"` : ''}>${predLinesHtml}</div></td>
          <td style="width:${c.pct}px;height:${r.height}px;text-align:right;color:${numCol};font-weight:${r.isSummary ? 700 : 400};border-bottom-color:${btmCol}">${r.percentComplete}%</td>
        </tr>`;
      }).join('');

      const headerBlock = page.isFirst
        ? `<div class="hdr">
            <h2>Gantt Schedule &mdash; [${escHtml(model.projectCode)}] ${escHtml(model.projectName)}</h2>
            <p>${escHtml(model.projectStart)} to ${escHtml(model.projectFinish)} (${model.totalWorkingDays} workdays) &middot; ${model.rows.length} tasks &middot; ${model.milestoneCount} milestones &middot; ${model.criticalCount} critical &middot; ${model.overallPercent}% overall</p>
          </div>
          <div class="legend">
            <span><i style="background:#4f46e5"></i>Task</span>
            <span><i style="background:#e11d48"></i>Critical Path</span>
            <span><i style="background:#059669"></i>Completed</span>
            <span><i style="background:#334155;height:4px"></i>Summary</span>
            <span><i style="background:#d97706;transform:rotate(45deg);width:8px;height:8px;border-radius:1px"></i>Milestone</span>
            ${model.showBaseline && model.hasBaseline ? '<span><i style="background:#64748b;height:3px"></i>Baseline</span>' : ''}
            <span><i style="background:#0ea5e9;width:2px;height:10px"></i>Today</span>
            <span><i style="background:#fef3c7;border:1px solid #f59e0b"></i>Holiday</span>
            <span><i style="background:#fee2e2;border:1px solid #e11d48"></i>Shutdown</span>
            <span><i style="background:#8b5cf6;height:4px"></i>Partial Holiday</span>
          </div>`
        : `<div class="cont-hdr">
            <strong>[${escHtml(model.projectCode)}] ${escHtml(model.projectName)} &mdash; Part ${page.vIndex + 1}.${page.hIndex + 1}</strong>
            <span>${escHtml(fmtIso(page.slice.startMs))} to ${escHtml(fmtIso(page.slice.endMs))}</span>
          </div>`;

      return `<section class="pp-print-page" data-page-num="${page.pageNum}" style="width:${layout.contentW}px">
        ${headerBlock}
        <div class="wrap" style="width:${layout.contentW}px">
          <div class="tbl-pane" style="width:${layout.tableW}px;flex:0 0 ${layout.tableW}px">
            <table style="width:${layout.tableW}px">
              <thead>
                <tr style="height:${layout.headerH}px">
                  <th style="width:${c.id}px;height:${layout.headerH}px;text-align:right">ID</th>
                  <th style="width:${c.wbs}px;height:${layout.headerH}px">WBS</th>
                  <th style="width:${c.name}px;height:${layout.headerH}px">Task / Milestone</th>
                  <th style="width:${c.dur}px;height:${layout.headerH}px;text-align:right">Dur</th>
                  <th style="width:${c.start}px;height:${layout.headerH}px;text-align:center">Start</th>
                  <th style="width:${c.finish}px;height:${layout.headerH}px;text-align:center">Finish</th>
                  <th style="width:${c.pred}px;height:${layout.headerH}px">Pred</th>
                  <th style="width:${c.pct}px;height:${layout.headerH}px;text-align:right">%</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          <div class="chart-pane" style="width:${layout.chartW}px;flex:0 0 ${layout.chartW}px">${chartSvg}</div>
        </div>
        <div class="pg-foot"><span>PulsePlanSecure &mdash; Gantt Schedule [${escHtml(model.projectCode)}]</span><span>Page ${page.pageNum} of ${page.totalPages}</span></div>
      </section>`;
    }).join('');
  }

  function buildPrintHtml(model, svgHtml) {
    const orientation = model.orientation === 'portrait' ? 'portrait' : 'landscape';
    const layout = computePrintLayout(model, orientation);
    const pagesHtml = renderPrintPagesHtml(model, layout, svgHtml);
    const fmtUpper = layout.format.toUpperCase();
    const safeModelJson = JSON.stringify({
      format: model.format,
      orientation,
      scaleMode: model.scaleMode,
      showDeps: model.showDeps,
      highlightCritical: model.highlightCritical,
      showToday: model.showToday,
      showBaseline: model.showBaseline,
      hasBaseline: Boolean(model.hasBaseline),
      colorByDept: model.colorByDept,
      deptMap: model.deptMap,
      projectCode: model.projectCode,
      projectName: model.projectName,
      projectStart: model.projectStart,
      projectFinish: model.projectFinish,
      totalWorkingDays: model.totalWorkingDays,
      overallPercent: model.overallPercent,
      criticalCount: model.criticalCount,
      milestoneCount: model.milestoneCount,
      todayMs: model.todayMs,
      spanStartMs: model.spanStartMs,
      spanEndMs: model.spanEndMs,
      rows: model.rows,
      calendar: model.calendar ? {
        includeCompanyShutdowns: Boolean(model.calendar.includeCompanyShutdowns),
        holidays: [...(model.calendar.holidays || [])],
        shutdownDates: [...(model.calendar.shutdownDates || [])],
        partialHolidayDates: model.calendar.partialHolidayDates instanceof Map ? [...model.calendar.partialHolidayDates.keys()] : [],
      } : null,
    }).replace(/</g, '\\u003c');

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Gantt - ${escHtml(model.projectCode)}</title>
      <style id="print-orientation-style">@page{size:${fmtUpper} ${orientation};margin:${layout.marginMm}mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>
      <style>
        *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:12px;color:#0f172a;background:#e2e8f0}
        .no-print{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 14px;margin:0 auto 12px;max-width:1160px;border-radius:8px;background:#ffffff;border:1px solid #cbd5e1;font-size:12px;box-shadow:0 2px 8px rgba(15,23,42,.08)}
        .no-print-grp{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
        .no-print button{padding:6px 12px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-weight:700;cursor:pointer;font-size:11.5px}
        .no-print button.is-active{background:#0f172a;border-color:#0f172a;color:#ffffff}
        .no-print button.primary{border:0;background:#0d9488;color:#fff}
        .pp-print-page{background:#ffffff;margin:0 auto 14px;box-shadow:0 4px 16px rgba(15,23,42,.12);break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}
        .pp-print-page:last-child{break-after:auto;page-break-after:auto}
        @media print{.no-print{display:none!important}body{padding:0;background:#fff}.pp-print-page{margin:0;box-shadow:none}}
        .hdr{background:#0f172a;color:#fff;padding:10px 14px;border-bottom:3px solid #0d9488}
        .hdr h2{margin:0;font-size:14px;line-height:1.25}
        .hdr p{margin:3px 0 0;font-size:10.5px;color:#cbd5e1}
        .legend{display:flex;gap:4px 10px;flex-wrap:wrap;align-items:center;padding:5px 10px;background:#f8fafc;border:1px solid #cbd5e1;border-top:0;font-size:10px;font-weight:700;color:#334155}
        .legend span{display:inline-flex;align-items:center;gap:5px}
        .legend i{display:inline-block;width:12px;height:7px;border-radius:2px}
        .cont-hdr{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:#f1f5f9;border:1px solid #cbd5e1;font-size:10.5px;color:#0f172a}
        .wrap{display:flex;border:1px solid #cbd5e1;border-top:0;align-items:flex-start;background:#fff;overflow:hidden}
        .tbl-pane{border-right:1px solid #cbd5e1;overflow:hidden}
        .chart-pane{overflow:hidden}
        table{border-collapse:separate;border-spacing:0;font-size:10px;table-layout:fixed;margin:0;padding:0;font-variant-numeric:tabular-nums}
        thead tr{background:#e2e8f0}
        tbody tr{break-inside:avoid;page-break-inside:avoid}
        th,td{box-sizing:border-box;border-bottom:1px solid #e2e8f0;border-right:1px solid #cbd5e1;padding:0 4px;vertical-align:middle;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
        th{text-align:left;color:#0f172a;font-weight:700;border-bottom:1.5px solid #94a3b8}
        th:last-child,td:last-child{border-right:0}
        .pp-pr-name{font-size:10px;line-height:12px;max-height:24px;overflow:hidden;white-space:normal;word-break:break-word}
        .pp-pr-name div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .pg-foot{display:flex;justify-content:space-between;padding:4px 2px 0;font-size:9.5px;color:#475569}
      </style>
      </head><body>
      <div class="no-print">
        <div class="no-print-grp">
          <strong>Print Preview (${fmtUpper})</strong>
          <span id="ppPrDimLabel" style="color:#64748b">${layout.sheetWidthMm} &times; ${layout.sheetHeightMm} mm (${orientation})</span>
        </div>
        <div class="no-print-grp">
          <span>Scale:</span>
          <button type="button" id="ppPrBtnScaleFit" class="${model.scaleMode === 'fit' ? 'is-active' : ''}" onclick="ppSetPrintScaleMode('fit')">1 Page Wide</button>
          <button type="button" id="ppPrBtnScaleFitPage" class="${model.scaleMode === 'fit_page' ? 'is-active' : ''}" onclick="ppSetPrintScaleMode('fit_page')">1 Page (All)</button>
          <button type="button" id="ppPrBtnScaleTile" class="${model.scaleMode === 'tile' ? 'is-active' : ''}" onclick="ppSetPrintScaleMode('tile')">Tiled</button>
          <span style="width:1px;height:18px;background:#cbd5e1;margin:0 2px"></span>
          <span>Orientation:</span>
          <button type="button" id="ppPrBtnLandscape" class="${orientation === 'landscape' ? 'is-active' : ''}" onclick="ppSetPrintOrientation('landscape')">Landscape</button>
          <button type="button" id="ppPrBtnPortrait" class="${orientation === 'portrait' ? 'is-active' : ''}" onclick="ppSetPrintOrientation('portrait')">Portrait</button>
          <button type="button" class="primary" onclick="window.print()">Print / Save as PDF</button>
        </div>
      </div>
      <div id="ppPrPagesRoot">${pagesHtml}</div>
      <script id="ppPrModelData" type="application/json">${safeModelJson}${'</' + 'script>'}
      <script>
        (function(){
          var DAY_MS = 86400000;
          var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
          var rawEl = document.getElementById('ppPrModelData');
          if (!rawEl) return;
          var model = JSON.parse(rawEl.textContent || '{}');
          if (model.calendar) {
            model.calendar = {
              includeCompanyShutdowns: Boolean(model.calendar.includeCompanyShutdowns),
              holidays: new Set(model.calendar.holidays || []),
              shutdownDates: new Set(model.calendar.shutdownDates || []),
              partialHolidayDates: new Set(model.calendar.partialHolidayDates || [])
            };
          }
          function escHtml(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
          function fmtIso(ms){var d=new Date(ms);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0');}
          function hexToRgb(hex){var c=String(hex||'').replace('#','').trim();return /^[0-9a-fA-F]{6}$/.test(c)?[parseInt(c.slice(0,2),16),parseInt(c.slice(2,4),16),parseInt(c.slice(4,6),16)]:[79,70,229];}
          function tintRgb(rgb,r){return rgb.map(function(c){return Math.round(255-(255-c)*r);});}
          var getCfg = ${getPrintSheetConfig.toString()};
          var wrapTxt = ${wrapPrintText.toString()};
          var compSlices = ${computePrintSlices.toString()};
          var compLayout = ${computePrintLayout.toString()};
          var buildSvg = ${buildPrintPageChartSvg.toString()};
          var renderPages = ${renderPrintPagesHtml.toString()};
          function getPrintSheetConfig(f,o){return getCfg(f,o);}
          function wrapPrintText(t,m,c,l){return wrapTxt(t,m,c,l);}
          function computePrintSlices(m,cfg){return compSlices(m,cfg);}
          function computePrintLayout(m,o){return compLayout(m,o);}
          function buildPrintPageChartSvg(m,l,p){return buildSvg(m,l,p);}
          function renderPrintPagesHtml(m,l,s){return renderPages(m,l,s);}
          function rerenderPrintPreview(){
            var next = model.orientation === 'portrait' ? 'portrait' : 'landscape';
            var mode = (model.scaleMode === 'tile' || model.scaleMode === 'fit_page') ? model.scaleMode : 'fit';
            var layout = computePrintLayout(model, next);
            var fmtUpper = layout.format.toUpperCase();
            var stEl = document.getElementById('print-orientation-style');
            if (stEl) stEl.textContent = '@page{size:' + fmtUpper + ' ' + next + ';margin:' + layout.marginMm + 'mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}';
            var root = document.getElementById('ppPrPagesRoot');
            if (root) root.innerHTML = renderPrintPagesHtml(model, layout, null);
            var dim = document.getElementById('ppPrDimLabel');
            if (dim) dim.textContent = layout.sheetWidthMm + ' \\u00d7 ' + layout.sheetHeightMm + ' mm (' + next + ')';
            var bL = document.getElementById('ppPrBtnLandscape');
            var bP = document.getElementById('ppPrBtnPortrait');
            if (bL) bL.className = next === 'landscape' ? 'is-active' : '';
            if (bP) bP.className = next === 'portrait' ? 'is-active' : '';
            var bFit = document.getElementById('ppPrBtnScaleFit');
            var bFitP = document.getElementById('ppPrBtnScaleFitPage');
            var bTile = document.getElementById('ppPrBtnScaleTile');
            if (bFit) bFit.className = mode === 'fit' ? 'is-active' : '';
            if (bFitP) bFitP.className = mode === 'fit_page' ? 'is-active' : '';
            if (bTile) bTile.className = mode === 'tile' ? 'is-active' : '';
            try {
              var k = 'pulseplan_gantt_print_prefs_v1';
              var cur = JSON.parse(localStorage.getItem(k) || '{}');
              cur.orientation = next;
              cur.format = layout.format;
              cur.scaleMode = mode;
              localStorage.setItem(k, JSON.stringify(cur));
            } catch(_e) {}
          }
          window.ppSetPrintOrientation = function(orient){
            model.orientation = orient === 'portrait' ? 'portrait' : 'landscape';
            rerenderPrintPreview();
          };
          window.ppSetPrintScaleMode = function(scaleMode){
            model.scaleMode = (scaleMode === 'tile' || scaleMode === 'fit_page') ? scaleMode : 'fit';
            rerenderPrintPreview();
          };
        })();
      ${'</' + 'script>'}
      </body></html>`;
  }

  G.pdf = {
    pdfSafe,
    pdfFilename,
    buildPdfModel,
    renderPdf,
    computePrintLayout,
    buildPrintHtml,
  };
})();

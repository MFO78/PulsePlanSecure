/* Gantt Module 7/7: Interactive controller, pointer drag-to-move/resize,
 * Setup & Data -> Projects injection, Admin Settings enable/disable toggle,
 * host lifecycle hooks, and test API registration. */
(function ppGanttUiModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  if (!G.cpm || !G.data || !G.xml || !G.pdf || !G.core || !G.view) return;

  const C = G.core;
  const D = G.data;
  const M = G.cpm;
  const V = G.view;
  const cssEsc = (v) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(v)) : String(v));
  const encFormat = () => ((typeof PP_ENC_FORMAT === 'string' && PP_ENC_FORMAT) ? PP_ENC_FORMAT : 'pulseplan-encrypted-v1');
  const PRINT_PREFS_KEY = 'pulseplan_gantt_print_prefs_v1';

  function shouldSuppressPrintStorage() {
    return (typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage())
      || (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked());
  }

  function loadPrintPrefs() {
    if (shouldSuppressPrintStorage()) return {};
    try {
      const raw = typeof safeGetStorage === 'function'
        ? safeGetStorage(PRINT_PREFS_KEY)
        : (typeof localStorage !== 'undefined' ? localStorage.getItem(PRINT_PREFS_KEY) : '');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function savePrintPrefs(opts) {
    if (!opts || typeof opts !== 'object' || shouldSuppressPrintStorage()) return;
    try {
      const scaleMode = (opts.scaleMode === 'tile' || opts.scaleMode === 'fit_page') ? opts.scaleMode : 'fit';
      const payload = JSON.stringify({
        orientation: opts.orientation === 'portrait' ? 'portrait' : 'landscape',
        format: opts.format === 'a3' ? 'a3' : 'a4',
        scaleMode,
      });
      if (typeof safeSetStorage === 'function') safeSetStorage(PRINT_PREFS_KEY, payload);
      else if (typeof localStorage !== 'undefined') localStorage.setItem(PRINT_PREFS_KEY, payload);
    } catch (_e) {}
  }

  const initPrintPrefs = loadPrintPrefs();

  const uiState = {
    zoom: 'week',
    customPxPerDay: 0,
    rowHeight: 34,
    fitAll: false,
    prevZoom: 'week',
    prevRowHeight: 34,
    prevCustomPxPerDay: 0,
    showCritical: true,
    showDriving: false,
    _userToggledDriving: false,
    showDeps: true,
    hideCompleted: false,
    showBaseline: true,
    colorByDept: false,
    filterDept: 'all',
    splitWidthPx: 640,
    expanded: false,
    masterCollapsed: new Set(),
    masterUserExpanded: new Set(),
    selectedId: '',
    selectedIds: new Set(),
    lastSelectedId: '',
    overlay: null,
    holidayScope: 'workspace',
    holidaySkipWeekends: true,
    flowchartOpts: {
      scope: 'all',
      layoutDir: 'LR',
      groupByPhase: true,
      showDates: true,
      showEdgeLabels: true,
      hideCompleted: false,
      colorByDept: false,
      targetTaskId: '',
    },
    pdfOpts: {
      orientation: initPrintPrefs.orientation === 'portrait' ? 'portrait' : 'landscape',
      format: initPrintPrefs.format === 'a3' ? 'a3' : 'a4',
      scaleMode: (initPrintPrefs.scaleMode === 'tile' || initPrintPrefs.scaleMode === 'fit_page') ? initPrintPrefs.scaleMode : 'fit',
      highlightCritical: true,
      showDeps: true,
      includeCompleted: true,
      showToday: true,
      showBaseline: true,
      colorByDept: false,
    },
  };

  let dragSession = null;
  let splitterSession = null;
  let linkSession = null;
  let fcPanSession = null;
  let fcJustPanned = false;
  const fcView = { zoom: 1, panX: 12, panY: 12, focusTaskId: '', fitPending: true };
  let lastPointerShift = false;
  let lastRowClick = { id: '', ts: 0 };
  let lastBarMoved = false;
  let dialogToastTimer = null;
  let docKeyBound = false;
  let hoveredTaskId = '';

  function setHoveredRow(dlg, nextId) {
    if (!dlg || typeof dlg.querySelectorAll !== 'function') return;
    const id = nextId ? String(nextId) : '';
    if (id === hoveredTaskId) return;
    dlg.querySelectorAll('.pp-gt-row-hover').forEach(el => el.classList.remove('pp-gt-row-hover'));
    dlg.querySelectorAll('.pp-gt-tl-row-hover').forEach(el => el.classList.remove('pp-gt-tl-row-hover'));
    hoveredTaskId = id;
    if (!id) return;
    const safeSelVal = cssEsc(id).replace(/"/g, '\\"');
    let tr = null;
    let band = null;
    try {
      tr = dlg.querySelector(`table.pp-gt-table tbody tr[data-task-id="${safeSelVal}"]`);
      band = dlg.querySelector(`.pp-gt-tl-row-band[data-tl-row-id="${safeSelVal}"]`);
    } catch (_e) {
      tr = Array.from(dlg.querySelectorAll('table.pp-gt-table tbody tr[data-task-id]')).find(el => el.getAttribute('data-task-id') === id) || null;
      band = Array.from(dlg.querySelectorAll('.pp-gt-tl-row-band[data-tl-row-id]')).find(el => el.getAttribute('data-tl-row-id') === id) || null;
    }
    if (tr) tr.classList.add('pp-gt-row-hover');
    if (band) band.classList.add('pp-gt-tl-row-hover');
  }

  function syncPaneScrollbarBottom(gridPane, tlPane) {
    if (!gridPane || !tlPane || !gridPane.offsetHeight || !tlPane.offsetHeight) return;
    const gh = Math.max(0, gridPane.offsetHeight - (gridPane.clientHeight || 0));
    const th = Math.max(0, tlPane.offsetHeight - (tlPane.clientHeight || 0));
    const tbl = gridPane.querySelector && gridPane.querySelector('table.pp-gt-table');
    const tlBody = tlPane.querySelector && tlPane.querySelector('.pp-gt-tl-body');
    if (tbl && tbl.style) tbl.style.marginBottom = `${Math.max(0, th - gh)}px`;
    if (tlBody && tlBody.style) tlBody.style.paddingBottom = `${Math.max(0, gh - th)}px`;
  }

  function syncRowHeightIfExpanded(dlg, ctx, effectiveRowH) {
    if (!dlg || typeof dlg.querySelectorAll !== 'function') return;
    const trs = Array.from(dlg.querySelectorAll('table.pp-gt-table tbody tr[data-task-id]'));
    if (trs.length === 0 || typeof trs[0].getBoundingClientRect !== 'function') return;
    let maxH = 0;
    trs.forEach(tr => {
      const h = tr.getBoundingClientRect().height || 0;
      if (h > maxH) maxH = h;
    });
    if (maxH <= 0 || Math.round(maxH) <= effectiveRowH + 0.5) return;
    const actualH = Math.max(effectiveRowH, Math.ceil(maxH));
    const split = dlg.querySelector('.pp-gt-split');
    const tlInner = dlg.querySelector('.pp-gt-tl-inner');
    const gridPane = dlg.querySelector('#ppGtGridPane');
    const tlPane = dlg.querySelector('#ppGtTlPane');
    if (split && split.style) split.style.setProperty('--gt-row-h', `${actualH}px`);
    const badge = dlg.querySelector('#ppGtRowHBadge');
    if (badge) badge.textContent = `${actualH}px`;
    if (tlInner && ctx && ctx.scheduled) {
      const visRows = V.getVisibleRows(ctx.scheduled, uiState);
      const scale = V.resolveTimelineScale(
        ctx.scheduled,
        visRows,
        uiState,
        (tlPane && tlPane.clientWidth > 0) ? tlPane.clientWidth : (ctx.timelineWidth || 720),
      );
      const deptMap = {};
      (Array.isArray(ctx.departments) ? ctx.departments : []).forEach(d => { if (d && d.id) deptMap[d.id] = d; });
      tlInner.innerHTML = V.buildTimelineSvg(
        ctx.scheduled,
        visRows,
        scale,
        { ...uiState, selectedId: ctx.selectedId, _effectiveRowH: actualH, _selectedId: ctx.selectedId, _selectedIds: uiState.selectedIds },
        ctx.scheduled.calendar,
        deptMap,
      );
      syncPaneScrollbarBottom(gridPane, tlPane);
    }
  }

  let ganttDialogEl = null;
  let isTransferringWindow = false;
  let ganttDetachBinders = null;
  const isGanttDetached = () => Boolean(typeof globalThis !== 'undefined' && globalThis.ppWindowDetach && typeof globalThis.ppWindowDetach.isDetached === 'function' && globalThis.ppWindowDetach.isDetached('gantt'));
  function getDialog() {
    if (ganttDialogEl && ganttDialogEl.isConnected) return ganttDialogEl;
    const found = typeof document !== 'undefined' ? document.getElementById('ppGanttDialog') : null;
    if (found) ganttDialogEl = found;
    return found || (isGanttDetached() ? ganttDialogEl : null);
  }
  function ganttWindowTitle() {
    const S = C.state;
    if (typeof C.isMasterActive === 'function' && C.isMasterActive()) return 'Master Gantt — PulsePlanSecure';
    const p = S && S.activeProjectId ? C.getProject(S.activeProjectId) : null;
    return p ? `Gantt — [${p.code}] ${p.name}` : 'Gantt — PulsePlanSecure';
  }

  function showDialogFeedback(msg, tone) {
    if (typeof showToast === 'function') showToast(msg, tone || 'info');
    const dlg = getDialog();
    if (!dlg || !isDialogOpen()) return;
    const ownerDoc = dlg.ownerDocument || document;
    let el = dlg.querySelector('#ppGtDialogToast');
    if (!el) {
      el = ownerDoc.createElement('div');
      el.id = 'ppGtDialogToast';
      dlg.appendChild(el);
    }
    const cls = tone === 'warning' ? 'pp-gt-toast pp-gt-toast-warn'
      : (tone === 'success' ? 'pp-gt-toast pp-gt-toast-ok'
        : (tone === 'error' ? 'pp-gt-toast pp-gt-toast-err' : 'pp-gt-toast'));
    el.className = cls;
    el.textContent = msg;
    if (dialogToastTimer) clearTimeout(dialogToastTimer);
    dialogToastTimer = setTimeout(() => {
      try { el.remove(); } catch (_e) {}
    }, 3400);
  }

  function ensureDialog() {
    if (typeof document === 'undefined' || !document.body) return null;
    V.injectStyles();
    let dlg = getDialog();
    if (dlg) {
      ganttDialogEl = dlg;
      return dlg;
    }
    dlg = document.createElement('dialog');
    dlg.id = 'ppGanttDialog';
    dlg.tabIndex = -1;
    dlg.setAttribute('aria-labelledby', 'ppGanttTitle');
    document.body.appendChild(dlg);
    ganttDialogEl = dlg;
    wireDialogEvents(dlg);
    return dlg;
  }

  function isDialogOpen() {
    const dlg = getDialog();
    if (!dlg) return false;
    const attrOpen = typeof dlg.hasAttribute === 'function'
      ? dlg.hasAttribute('open')
      : (typeof dlg.getAttribute === 'function' && dlg.getAttribute('open') !== null);
    return Boolean(dlg.open || attrOpen || isGanttDetached());
  }

  function cleanupDragVisual(ds, restoreOrig) {
    if (!ds) return;
    if (ds.tipEl && ds.tipEl.parentNode) ds.tipEl.remove();
    if (ds.ghostEl && ds.ghostEl.parentNode) ds.ghostEl.remove();
    if (Array.isArray(ds.guideEls)) {
      ds.guideEls.forEach(g => { if (g && g.parentNode) g.remove(); });
    }
    if (ds.groupEl) {
      if (ds.groupEl.classList) {
        ds.groupEl.classList.remove('is-dragging', 'is-resizing');
      }
      if (typeof ds.groupEl.removeAttribute === 'function') {
        ds.groupEl.removeAttribute('transform');
      }
      if (restoreOrig) {
        if (ds.barMain && ds.origBarW !== null && typeof ds.barMain.setAttribute === 'function') {
          ds.barMain.setAttribute('width', ds.origBarW.toFixed(1));
        }
        if (ds.barProg && ds.origProgW !== null && typeof ds.barProg.setAttribute === 'function') {
          ds.barProg.setAttribute('width', ds.origProgW.toFixed(1));
        }
        if (ds.resizeHandle && ds.origHandleX !== null && typeof ds.resizeHandle.setAttribute === 'function') {
          ds.resizeHandle.setAttribute('x', ds.origHandleX.toFixed(1));
        }
        if (ds.linkDot && ds.origLinkCx !== null && typeof ds.linkDot.setAttribute === 'function') {
          ds.linkDot.setAttribute('cx', ds.origLinkCx.toFixed(1));
        }
        if (ds.barLabel && ds.origLabelX !== null && typeof ds.barLabel.setAttribute === 'function') {
          ds.barLabel.setAttribute('x', ds.origLabelX.toFixed(1));
        }
      }
    }
    if (ds.tlPane && ds.tlPane.classList) {
      ds.tlPane.classList.remove('is-bar-dragging', 'is-bar-resizing');
    }
  }

  function cancelActivePointerSessions() {
    if (dragSession) {
      cleanupDragVisual(dragSession, true);
      dragSession = null;
    }
    if (linkSession) {
      if (linkSession.preview && linkSession.preview.style) linkSession.preview.style.display = 'none';
      if (linkSession.tipEl && linkSession.tipEl.parentNode) linkSession.tipEl.remove();
      linkSession = null;
    }
    if (splitterSession) {
      if (splitterSession.splitterEl && splitterSession.splitterEl.classList) {
        splitterSession.splitterEl.classList.remove('is-dragging');
      }
      splitterSession = null;
    }
    if (fcPanSession) {
      if (fcPanSession.vpEl && fcPanSession.vpEl.classList) {
        fcPanSession.vpEl.classList.remove('is-panning');
      }
      fcPanSession = null;
    }
  }

  function close() {
    cancelActivePointerSessions();
    hoveredTaskId = '';
    if (typeof C.flushPendingTimerNow === 'function') C.flushPendingTimerNow();
    if (isGanttDetached() && globalThis.ppWindowDetach && typeof globalThis.ppWindowDetach.close === 'function') {
      isTransferringWindow = true;
      try { globalThis.ppWindowDetach.close('gantt'); } finally { isTransferringWindow = false; }
      uiState.overlay = null;
      refreshProjectsTableBadges();
      return;
    }
    const dlg = getDialog();
    if (!dlg) return;
    uiState.overlay = null;
    try {
      if (dlg.open && typeof dlg.close === 'function') dlg.close();
      else if (typeof dlg.removeAttribute === 'function') dlg.removeAttribute('open');
    } catch (_e) {}
    refreshProjectsTableBadges();
  }

  function isActiveGanttReadOnly() {
    const S = C.state;
    if (!S || !S.activeProjectId) return false;
    if (typeof C.isMasterActive === 'function' && C.isMasterActive()) return true;
    if (typeof C.isProjectXmlLinked === 'function' && C.isProjectXmlLinked(S.activeProjectId)) return true;
    return false;
  }

  function refreshEncryptionBadge() {
    const dlg = getDialog();
    if (!dlg || typeof dlg.querySelector !== 'function') return;
    const btn = dlg.querySelector('button[data-gt-act="passphrase"]');
    if (!btn) return;
    const hasPass = Boolean(C.getSessionPassphrase());
    btn.textContent = hasPass ? 'AES On' : 'Set Passphrase';
    btn.className = `pp-gt-btn pp-gt-btn-xs ${hasPass ? 'pp-gt-btn-emerald-soft' : 'pp-gt-btn-amber-soft'}`;
  }

  function updateTaskEditComputedPreview(form) {
    const S = C.state;
    if (!form || !S || !S.activeDoc || !Array.isArray(S.activeDoc.tasks)) return null;
    const tid = form.getAttribute && form.getAttribute('data-task-id');
    if (!tid) return null;
    const origTask = S.activeDoc.tasks.find(x => x.id === tid);
    if (!origTask) return null;
    const origSchedRow = S.activeScheduled && S.activeScheduled.byId && S.activeScheduled.byId.get(tid);
    if (origSchedRow && origSchedRow.isSummary) return null;

    const clonedTasks = S.activeDoc.tasks.map(x => ({
      ...x,
      predecessors: Array.isArray(x.predecessors) ? x.predecessors.map(p => ({ ...p })) : [],
    }));
    const t = clonedTasks.find(x => x.id === tid);
    if (!t) return null;

    const isMsIn = form.querySelector('input[name="isMilestone"]');
    if (isMsIn && !isMsIn.disabled) t.isMilestone = Boolean(isMsIn.checked);
    const durIn = form.querySelector('input[name="durationDays"]');
    if (durIn && !durIn.disabled) {
      const rawVal = String(durIn.value ?? '').trim();
      const parsed = Number(rawVal);
      if (rawVal !== '' && Number.isFinite(parsed)) {
        const rounded = Math.round(parsed);
        t.durationDays = t.isMilestone ? Math.max(0, rounded) : Math.max(1, rounded);
      }
    }
    const pctIn = form.querySelector('input[name="percentComplete"]');
    if (pctIn && !pctIn.disabled) {
      const rawP = Number(pctIn.value);
      if (Number.isFinite(rawP)) t.percentComplete = Math.max(0, Math.min(100, Math.round(rawP)));
    }
    const cTypeSel = form.querySelector('select[name="constraintType"]');
    const cDateEl = form.querySelector('#gtEdCDate');
    if (cTypeSel && !cTypeSel.disabled) {
      let nextCType = String(cTypeSel.value || 'ASAP');
      const rawCDate = cDateEl ? String(cDateEl.value || '').trim() : '';
      const origStart = cDateEl ? (cDateEl.getAttribute('data-orig-start') || '') : '';
      if (nextCType === 'ASAP' && /^\d{4}-\d{2}-\d{2}$/.test(rawCDate) && rawCDate !== origStart) {
        nextCType = 'SNET';
      }
      t.constraintType = nextCType;
      t.constraintDate = nextCType === 'ASAP' ? '' : rawCDate;
    }
    const predsIn = form.querySelector('#gtEdPreds');
    if (predsIn && typeof applyParsedPredecessorsSafe === 'function') {
      applyParsedPredecessorsSafe(clonedTasks, t, predsIn.value);
    }
    const critCb = form.querySelector('input[name="manualCritical"]');
    if (critCb && !critCb.disabled) {
      const baseAuto = Boolean(origSchedRow && origSchedRow.autoCritical);
      if (Boolean(critCb.checked) === baseAuto) delete t.manualCritical;
      else t.manualCritical = Boolean(critCb.checked);
    }

    const previewDoc = { ...S.activeDoc, tasks: clonedTasks };
    const previewSched = M.scheduleGantt(previewDoc, { db: C.getDb() });
    const st = previewSched && previewSched.byId && previewSched.byId.get(tid);
    if (!st) return null;

    const sEl = form.querySelector('#gtEdComputedStart');
    const fEl = form.querySelector('#gtEdComputedFinish');
    const flEl = form.querySelector('#gtEdComputedFloat');
    const crEl = form.querySelector('#gtEdComputedCrit');
    if (sEl) sEl.textContent = st.start;
    if (fEl) fEl.textContent = st.finish;
    if (flEl) flEl.textContent = `${st.totalFloat}d`;
    if (crEl) crEl.innerHTML = st.isCritical ? ' &middot; <strong style="color:#e11d48">Critical Path</strong>' : '';
    return st;
  }

  function refreshStatus() {
    const dlg = getDialog();
    const badge = (dlg && typeof dlg.querySelector === 'function' ? dlg.querySelector('#ppGanttSyncBadge') : null)
      || (typeof document !== 'undefined' ? document.getElementById('ppGanttSyncBadge') : null);
    if (!badge) return;
    const S = C.state;
    badge.textContent = S.syncStatusText;
    badge.className = S.syncStatusTone === 'ok' ? 'pp-gt-badge pp-gt-badge-ok'
      : (S.syncStatusTone === 'warn' ? 'pp-gt-badge pp-gt-badge-warn'
        : (S.syncStatusTone === 'error' ? 'pp-gt-badge pp-gt-badge-crit' : 'pp-gt-badge'));
  }

  function render() {
    const dlg = ensureDialog();
    if (!dlg) return;
    const S = C.state;
    const project = C.getProject(S.activeProjectId);
    if (!project || !S.activeDoc) return;
    if (!S.activeScheduled) C.recomputeSchedule({ syncMilestones: false });

    const tlPanePrev = dlg.querySelector('#ppGtTlPane');
    const gridPanePrev = dlg.querySelector('#ppGtGridPane');
    const prevScrollTop = gridPanePrev ? gridPanePrev.scrollTop : 0;
    const prevScrollLeft = tlPanePrev ? tlPanePrev.scrollLeft : 0;
    const tlWidth = (tlPanePrev && tlPanePrev.clientWidth > 0) ? tlPanePrev.clientWidth : 720;
    const tlH = (tlPanePrev && tlPanePrev.clientHeight > 0) ? tlPanePrev.clientHeight : 0;
    const grH = (gridPanePrev && gridPanePrev.clientHeight > 0) ? gridPanePrev.clientHeight : 0;
    const tlHeight = (tlH > 0 && grH > 0) ? Math.min(tlH, grH) : (tlH || grH || 520);

    dlg.classList.toggle('pp-gt-expanded', Boolean(uiState.expanded));
    const tasks = S.activeDoc.tasks || [];
    const validIds = new Set(tasks.map(t => t.id));
    if (uiState.selectedId && !validIds.has(uiState.selectedId)) {
      uiState.selectedId = '';
    }
    if (uiState.selectedIds instanceof Set) {
      [...uiState.selectedIds].forEach(id => { if (!validIds.has(id)) uiState.selectedIds.delete(id); });
    } else {
      uiState.selectedIds = new Set();
    }
    if (uiState.lastSelectedId && !validIds.has(uiState.lastSelectedId)) {
      uiState.lastSelectedId = '';
    }

    const isMaster = typeof C.isMasterActive === 'function' && C.isMasterActive();
    const xmlLinkInfo = typeof C.getProjectXmlLinkInfo === 'function' ? C.getProjectXmlLinkInfo(S.activeProjectId) : { enabled: false };
    const isReadOnly = Boolean(isMaster || xmlLinkInfo.enabled);
    const syncInfo = C.getFolderSyncSummary();
    const ctx = {
      project,
      doc: S.activeDoc,
      scheduled: S.activeScheduled,
      uiState,
      syncText: S.syncStatusText,
      syncTone: S.syncStatusTone,
      canUndo: !isReadOnly && C.canUndo(),
      canRedo: !isReadOnly && C.canRedo(),
      selectedId: uiState.selectedId,
      canIndent: !isReadOnly && (uiState.selectedId ? M.canIndent(tasks, uiState.selectedId) : false),
      canOutdent: !isReadOnly && (uiState.selectedId ? M.canOutdent(tasks, uiState.selectedId) : false),
      hasConflict: !isMaster && Boolean(S.conflictRemoteText),
      fileName: C.fileNameFor(),
      mspLinkedFile: isMaster ? '' : C.hasActiveMspLink(S.activeProjectId),
      isMaster,
      xmlLinkInfo,
      isReadOnly,
      isDetached: isGanttDetached(),
      isWhatIfMode: typeof C.isWhatIfMode === 'function' ? C.isWhatIfMode() : false,
      canDirSync: syncInfo.supported,
      dirConnected: syncInfo.connected,
      hasPassphrase: Boolean(C.getSessionPassphrase()),
      timelineWidth: tlWidth,
      timelineHeight: tlHeight,
      overlay: uiState.overlay,
      flowchartOpts: uiState.flowchartOpts,
      pdfOpts: uiState.pdfOpts,
      companyHolidays: (C.getDb()?.settings?.companyHolidays) || [],
      departments: (C.getDb()?.departments) || [],
    };

    hoveredTaskId = '';
    dlg.innerHTML = V.buildDialogHtml(ctx);

    const gridPane = dlg.querySelector('#ppGtGridPane');
    const tlPane = dlg.querySelector('#ppGtTlPane');
    if (gridPane && tlPane) {
      gridPane.scrollTop = prevScrollTop;
      tlPane.scrollTop = prevScrollTop;
      tlPane.scrollLeft = prevScrollLeft;
      let syncingScroll = false;
      gridPane.addEventListener('scroll', () => {
        if (syncingScroll) return;
        syncingScroll = true;
        tlPane.scrollTop = gridPane.scrollTop;
        syncingScroll = false;
      }, { passive: true });
      tlPane.addEventListener('scroll', () => {
        if (syncingScroll) return;
        syncingScroll = true;
        gridPane.scrollTop = tlPane.scrollTop;
        syncingScroll = false;
      }, { passive: true });
      syncPaneScrollbarBottom(gridPane, tlPane);
    }
    const visRowsRendered = V.getVisibleRows(S.activeScheduled, uiState);
    const effectiveRowH = V.resolveRowHeight(visRowsRendered, uiState, tlHeight);
    syncRowHeightIfExpanded(dlg, ctx, effectiveRowH);
    if (uiState.overlay && uiState.overlay.type === 'flowchart') {
      if (fcView.fitPending) {
        fitFlowchartToViewport(dlg);
        fcView.fitPending = false;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (uiState.overlay && uiState.overlay.type === 'flowchart') fitFlowchartToViewport(dlg);
          });
        }
      } else {
        applyFlowchartTransform(dlg);
      }
      if (fcView.focusTaskId) {
        const focusedStillThere = dlg.querySelector && dlg.querySelector(`.pp-fc-node[data-task-id="${fcView.focusTaskId}"]`);
        if (focusedStillThere) applyFlowchartNodeFocus(dlg, fcView.focusTaskId, true);
        else fcView.focusTaskId = '';
      }
    }
    if (isDialogOpen() && (!document.activeElement || !dlg.contains(document.activeElement))) {
      try { dlg.focus({ preventScroll: true }); } catch (_e) {}
    }
  }

  function applyParsedPredecessorsSafe(tasks, task, rawPredText) {
    const { ordered } = M.computeWbsCodes(tasks);
    const rowMap = new Map(ordered.map(e => [e.rowNum, e.id]));
    const parsed = M.parsePredecessorString(rawPredText, rowMap);
    const kept = [];
    let skipped = 0;
    const workingTasks = tasks.map(t => (t.id === task.id ? { ...t, predecessors: kept } : t));
    parsed.forEach(p => {
      if (M.wouldCreateCycle(workingTasks, task.id, p.taskId)) {
        skipped++;
      } else {
        kept.push(p);
      }
    });
    task.predecessors = kept;
    if (skipped > 0) {
      showDialogFeedback(`Skipped ${skipped} predecessor link(s) that would create a dependency cycle.`, 'warning');
    }
  }

  function applyCollapseStateToScheduled(taskId, collapsedVal) {
    const S = C.state;
    if (!S.activeScheduled) return;
    if (Array.isArray(S.activeScheduled.tasks)) {
      S.activeScheduled.tasks.forEach(st => {
        if (!taskId || st.id === taskId) st.collapsed = Boolean(collapsedVal);
      });
    }
    if (S.activeScheduled.byId && taskId) {
      const m = S.activeScheduled.byId.get(taskId);
      if (m) m.collapsed = Boolean(collapsedVal);
    }
  }

  function selectRangeBetween(fromId, toId) {
    const S = C.state;
    if (!S.activeScheduled) return;
    const vis = V.getVisibleRows(S.activeScheduled, uiState).map(r => r.id);
    const a = vis.indexOf(fromId);
    const b = vis.indexOf(toId);
    if (a < 0 || b < 0) return;
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    for (let i = lo; i <= hi; i++) uiState.selectedIds.add(vis[i]);
  }

  function commitScheduleEdit(label, opts = {}) {
    if (isActiveGanttReadOnly()) return;
    C.recomputeSchedule({ syncMilestones: opts.syncMilestones !== false });
    C.scheduleSave();
    render();
    if (label && opts.log !== false) {
      C.logChange(label, opts.details ? { details: opts.details } : null);
    }
    if (typeof ui !== 'undefined' && ui && ui.activeTab === 'health' && typeof globalThis.ppRenderHealthGanttRollup === 'function') {
      try { globalThis.ppRenderHealthGanttRollup(); } catch (_e) {}
    }
  }

  /* ---------- Task Mutations ---------- */
  function addTask({ isMilestone = false, asChild = false } = {}) {
    const S = C.state;
    if (!S.activeDoc || isActiveGanttReadOnly()) return;
    C.pushUndo(isMilestone ? 'Add milestone' : 'Add task');
    const tasks = S.activeDoc.tasks;
    const sel = uiState.selectedId ? tasks.find(t => t.id === uiState.selectedId) : null;
    const parentId = asChild && sel ? sel.id : (sel ? sel.parentId : null);
    const id = D.makeId('gt');
    const newTask = {
      id,
      parentId,
      name: isMilestone ? 'New Milestone' : 'New Task',
      deptId: uiState.filterDept && uiState.filterDept !== 'all' && uiState.filterDept !== '__none__' ? uiState.filterDept : '',
      durationDays: isMilestone ? 0 : 5,
      start: '',
      finish: '',
      baselineStart: '',
      baselineFinish: '',
      percentComplete: 0,
      isMilestone: Boolean(isMilestone),
      predecessors: sel && !asChild ? [{ taskId: sel.id, type: 'FS', lagDays: 0 }] : [],
      constraintType: 'ASAP',
      constraintDate: '',
      notes: '',
      collapsed: false,
      milestoneId: '',
      syncToRoadmap: true,
      externalUid: '',
      externalSource: '',
    };

    if (sel) {
      const subIds = new Set(M.getSubtreeIds(tasks, sel.id));
      let insertIdx = tasks.length;
      for (let i = 0; i < tasks.length; i++) {
        if (subIds.has(tasks[i].id)) insertIdx = i + 1;
      }
      tasks.splice(insertIdx, 0, newTask);
      if (asChild) sel.collapsed = false;
    } else {
      tasks.push(newTask);
    }
    uiState.selectedId = id;
    uiState.selectedIds = new Set([id]);
    uiState.lastSelectedId = id;
    commitScheduleEdit(isMilestone ? `Added milestone "${newTask.name}"` : `Added task "${newTask.name}"`, {
      details: [
        { field: 'Type', before: '—', after: isMilestone ? 'Milestone' : 'Task' },
        { field: 'Duration', before: '—', after: `${newTask.durationDays}d` },
        ...(sel ? [{ field: asChild ? 'Parent' : 'After', before: '—', after: sel.name }] : []),
      ],
    });
  }

  function deleteSelectedTasks() {
    const S = C.state;
    if (!S.activeDoc || isActiveGanttReadOnly()) return;
    const roots = new Set();
    if (uiState.selectedIds instanceof Set && uiState.selectedIds.size > 0) {
      uiState.selectedIds.forEach(id => roots.add(id));
    } else if (uiState.selectedId) {
      roots.add(uiState.selectedId);
    }
    if (roots.size === 0) return;
    const subIds = new Set();
    roots.forEach(id => {
      M.getSubtreeIds(S.activeDoc.tasks, id).forEach(sid => subIds.add(sid));
    });
    if (subIds.size === 0) return;
    C.pushUndo(`Delete ${subIds.size} task(s)`);
    const removedTasks = S.activeDoc.tasks.filter(t => subIds.has(t.id));
    S.activeDoc.tasks = S.activeDoc.tasks
      .filter(t => !subIds.has(t.id))
      .map(t => ({
        ...t,
        predecessors: (t.predecessors || []).filter(p => !subIds.has(p.taskId)),
      }));
    uiState.selectedId = '';
    uiState.selectedIds.clear();
    uiState.lastSelectedId = '';
    commitScheduleEdit(`Deleted ${subIds.size} task(s)`, {
      details: removedTasks.slice(0, 15).map(t => ({ field: 'Deleted Task', before: t.name, after: '—' })),
    });
    showDialogFeedback(`Deleted ${subIds.size} task(s) (Ctrl+Z to undo)`, 'info');
  }

  function moveSelectedTask(dir) {
    const S = C.state;
    if (!S.activeDoc || !uiState.selectedId || isActiveGanttReadOnly()) return;
    const tasks = S.activeDoc.tasks;
    const { ordered, metaById } = M.computeWbsCodes(tasks);
    const cur = metaById.get(uiState.selectedId);
    if (!cur) return;
    const pid = cur.task.parentId ? String(cur.task.parentId) : null;
    const siblings = ordered.filter(e => (e.task.parentId ? String(e.task.parentId) : null) === pid);
    const sIdx = siblings.findIndex(e => e.id === cur.id);
    const swapIdx = sIdx + dir;
    if (sIdx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;

    const aSub = new Set(M.getSubtreeIds(tasks, siblings[sIdx].id));
    const bSub = new Set(M.getSubtreeIds(tasks, siblings[swapIdx].id));
    const aRows = ordered.filter(e => aSub.has(e.id)).map(e => e.task);
    const bRows = ordered.filter(e => bSub.has(e.id)).map(e => e.task);

    const firstSet = dir < 0 ? bSub : aSub;
    const secondSet = dir < 0 ? aSub : bSub;
    const firstRows = dir < 0 ? aRows : bRows;
    const secondRows = dir < 0 ? bRows : aRows;

    const rebuilt = [];
    let inserted = false;
    ordered.forEach(e => {
      if (firstSet.has(e.id) || secondSet.has(e.id)) {
        if (!inserted) {
          rebuilt.push(...firstRows, ...secondRows);
          inserted = true;
        }
      } else {
        rebuilt.push(e.task);
      }
    });
    C.pushUndo('Reorder task');
    S.activeDoc.tasks = rebuilt;
    commitScheduleEdit(`Reordered "${cur.task.name}" ${dir < 0 ? 'up' : 'down'}`);
  }

  /* ---------- Pointer Drag-to-Move & Resize on Timeline Bars ---------- */
  function startDrag(ev, handleEl) {
    if (isActiveGanttReadOnly()) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const S = C.state;
    if (!S.activeDoc || !S.activeScheduled) return;
    const taskId = handleEl.getAttribute('data-task-id');
    const mode = handleEl.getAttribute('data-gantt-drag');
    const task = S.activeDoc.tasks.find(t => t.id === taskId);
    const st = S.activeScheduled.byId.get(taskId);
    if (!task || !st || st.isSummary) return;

    const dlg = getDialog();
    const tlPane = dlg && typeof dlg.querySelector === 'function' ? dlg.querySelector('#ppGtTlPane') : null;
    const visRows = V.getVisibleRows(S.activeScheduled, uiState);
    const scale = V.resolveTimelineScale(S.activeScheduled, visRows, uiState, tlPane ? tlPane.clientWidth : 720);

    const groupEl = (handleEl.closest ? handleEl.closest('g.pp-gt-bar-group') : null) || handleEl;
    const svgEl = groupEl.closest ? groupEl.closest('svg') : null;
    const ownerDoc = (dlg && dlg.ownerDocument) ? dlg.ownerDocument : document;
    const tipEl = ownerDoc.createElement('div');
    tipEl.className = 'pp-gt-drag-tip';
    if (ownerDoc.body && typeof ownerDoc.body.appendChild === 'function') ownerDoc.body.appendChild(tipEl);

    const qInGroup = (sel) => (groupEl && typeof groupEl.querySelector === 'function' ? groupEl.querySelector(sel) : null);
    const numAttr = (el, attr) => {
      if (!el || typeof el.getAttribute !== 'function') return null;
      const v = parseFloat(el.getAttribute(attr));
      return Number.isFinite(v) ? v : null;
    };

    const barMain = qInGroup('.pp-gt-bar-main');
    const barProg = qInGroup('.pp-gt-bar-prog');
    const resizeHandle = qInGroup('.pp-gt-resize-handle');
    const linkDot = qInGroup('.pp-gt-link-dot');
    const barLabel = qInGroup('.pp-gt-bar-label');
    const msDiamond = qInGroup('.pp-gt-ms-diamond');

    const origBarX = numAttr(barMain, 'x');
    const origBarY = numAttr(barMain, 'y');
    const origBarW = numAttr(barMain, 'width');
    const origBarH = numAttr(barMain, 'height');
    const origProgW = numAttr(barProg, 'width');
    const origHandleX = numAttr(resizeHandle, 'x');
    const origLinkCx = numAttr(linkDot, 'cx');
    const origLabelX = numAttr(barLabel, 'x');
    const origLabelAnchor = barLabel && typeof barLabel.getAttribute === 'function' ? (barLabel.getAttribute('text-anchor') || '') : '';

    let origMsCx = null;
    if (msDiamond && typeof msDiamond.getAttribute === 'function') {
      const pts = String(msDiamond.getAttribute('points') || '').trim().split(/\s+/);
      if (pts[0]) {
        const px = parseFloat(pts[0].split(',')[0]);
        if (Number.isFinite(px)) origMsCx = px;
      }
    }

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svgBodyH = svgEl && typeof svgEl.getAttribute === 'function'
      ? (parseFloat(svgEl.getAttribute('height')) || Math.max(220, visRows.length * 34))
      : Math.max(220, visRows.length * 34);

    let ghostEl = null;
    const guideEls = [];
    if (svgEl && typeof document.createElementNS === 'function') {
      if (st.isMilestone && msDiamond && groupEl.parentNode) {
        ghostEl = document.createElementNS(SVG_NS, 'polygon');
        ghostEl.setAttribute('class', 'pp-gt-drag-ghost');
        ghostEl.setAttribute('points', msDiamond.getAttribute('points') || '');
        groupEl.parentNode.insertBefore(ghostEl, groupEl);
      } else if (!st.isMilestone && barMain && origBarX !== null && origBarY !== null && origBarW !== null && origBarH !== null && groupEl.parentNode) {
        ghostEl = document.createElementNS(SVG_NS, 'rect');
        ghostEl.setAttribute('class', 'pp-gt-drag-ghost');
        ghostEl.setAttribute('x', origBarX.toFixed(1));
        ghostEl.setAttribute('y', origBarY.toFixed(1));
        ghostEl.setAttribute('width', origBarW.toFixed(1));
        ghostEl.setAttribute('height', origBarH.toFixed(1));
        ghostEl.setAttribute('rx', barMain.getAttribute('rx') || '4');
        groupEl.parentNode.insertBefore(ghostEl, groupEl);
      }

      const guidePrimary = document.createElementNS(SVG_NS, 'line');
      guidePrimary.setAttribute('class', 'pp-gt-drag-guide');
      guidePrimary.setAttribute('y1', '0');
      guidePrimary.setAttribute('y2', svgBodyH.toFixed(1));
      svgEl.appendChild(guidePrimary);
      guideEls.push(guidePrimary);

      if (mode === 'move' && !st.isMilestone) {
        const guideFinish = document.createElementNS(SVG_NS, 'line');
        guideFinish.setAttribute('class', 'pp-gt-drag-guide-sub');
        guideFinish.setAttribute('y1', '0');
        guideFinish.setAttribute('y2', svgBodyH.toFixed(1));
        svgEl.appendChild(guideFinish);
        guideEls.push(guideFinish);
      }
    }

    if (groupEl.classList) {
      groupEl.classList.add('is-dragging');
      if (mode !== 'move') groupEl.classList.add('is-resizing');
    }
    if (tlPane && tlPane.classList) {
      tlPane.classList.add(mode === 'move' ? 'is-bar-dragging' : 'is-bar-resizing');
    }

    dragSession = {
      taskId,
      mode,
      startX: ev.clientX,
      pxPerDay: scale.pxPerDay,
      spanStartMs: scale.spanStartMs,
      origStartMs: st.startMs,
      origFinishMs: st.finishMs,
      origDur: st.durationDays,
      origPct: st.percentComplete || 0,
      isMilestone: Boolean(st.isMilestone),
      groupEl,
      tlPane,
      barMain,
      barProg,
      resizeHandle,
      linkDot,
      barLabel,
      origBarX,
      origBarY,
      origBarW,
      origBarH,
      origProgW,
      origHandleX,
      origLinkCx,
      origLabelX,
      origLabelAnchor,
      origMsCx,
      ghostEl,
      guideEls,
      tipEl,
      targetStartMs: st.startMs,
      targetDur: st.durationDays,
      changed: false,
      cal: S.activeScheduled.calendar,
    };
    updateDragVisual(ev);
    ev.preventDefault();
    ev.stopPropagation();
  }

  function updateDragVisual(ev) {
    if (!dragSession) return;
    const dx = ev.clientX - dragSession.startX;
    const calDaysDelta = Math.round(dx / dragSession.pxPerDay);
    const {
      mode, origStartMs, origFinishMs, origDur, origPct, isMilestone, cal,
      groupEl, tipEl, barMain, barProg, resizeHandle, linkDot, barLabel,
      origBarX, origBarW, origMsCx, origLabelAnchor, guideEls, pxPerDay, spanStartMs,
    } = dragSession;
    const res = M.computeDragDateResult(mode, origStartMs, origFinishMs, origDur, calDaysDelta, cal);
    dragSession.targetStartMs = res.targetStartMs;
    dragSession.targetDur = res.targetDur;
    dragSession.changed = res.changed;

    if (mode === 'move') {
      const dxPx = res.snappedCalDelta * pxPerDay;
      if (groupEl && typeof groupEl.setAttribute === 'function') {
        groupEl.setAttribute('transform', `translate(${dxPx.toFixed(1)}, 0)`);
      }
      const primaryBaseX = isMilestone
        ? (origMsCx !== null ? origMsCx : ((origStartMs + 86400000 * 0.5 - spanStartMs) / 86400000) * pxPerDay)
        : (origBarX !== null ? origBarX : ((origStartMs - spanStartMs) / 86400000) * pxPerDay);
      if (guideEls && guideEls[0] && typeof guideEls[0].setAttribute === 'function') {
        const gx = (primaryBaseX + dxPx).toFixed(1);
        guideEls[0].setAttribute('x1', gx);
        guideEls[0].setAttribute('x2', gx);
      }
      if (guideEls && guideEls[1] && origBarX !== null && origBarW !== null && typeof guideEls[1].setAttribute === 'function') {
        const fx = (origBarX + origBarW + dxPx).toFixed(1);
        guideEls[1].setAttribute('x1', fx);
        guideEls[1].setAttribute('x2', fx);
      }
      const shiftDays = res.snappedCalDelta;
      const shiftTag = shiftDays !== 0 ? ` (${shiftDays > 0 ? `+${shiftDays}d` : `${shiftDays}d`})` : '';
      const targetFinishMs = isMilestone ? res.targetStartMs : M.addWorkOffset(res.targetStartMs, Math.max(1, origDur) - 1, cal);
      tipEl.textContent = isMilestone
        ? `Move milestone -> ${M.formatIsoDate(res.targetStartMs)}${shiftTag}`
        : `Move -> ${M.formatIsoDate(res.targetStartMs)} to ${M.formatIsoDate(targetFinishMs)}${shiftTag}`;
    } else {
      const targetFinishMs = M.addWorkOffset(origStartMs, res.targetDur - 1, cal);
      const baseX = origBarX !== null ? origBarX : ((origStartMs - spanStartMs) / 86400000) * pxPerDay;
      const newX1 = ((targetFinishMs + 86400000 - spanStartMs) / 86400000) * pxPerDay;
      const newBw = Math.max(5, newX1 - baseX);

      if (barMain && typeof barMain.setAttribute === 'function') {
        barMain.setAttribute('width', newBw.toFixed(1));
      }
      if (barProg && typeof barProg.setAttribute === 'function') {
        const nextPw = origPct > 0 ? Math.max(4, newBw * (origPct / 100)) : 0;
        barProg.setAttribute('width', nextPw.toFixed(1));
      }
      if (resizeHandle && typeof resizeHandle.setAttribute === 'function') {
        resizeHandle.setAttribute('x', (baseX + newBw - 6).toFixed(1));
      }
      if (linkDot && typeof linkDot.setAttribute === 'function') {
        linkDot.setAttribute('cx', (baseX + newBw + 4).toFixed(1));
      }
      if (barLabel && origLabelAnchor !== 'end' && typeof barLabel.setAttribute === 'function') {
        barLabel.setAttribute('x', (baseX + newBw + 10).toFixed(1));
      }
      if (guideEls && guideEls[0] && typeof guideEls[0].setAttribute === 'function') {
        const rx = (baseX + newBw).toFixed(1);
        guideEls[0].setAttribute('x1', rx);
        guideEls[0].setAttribute('x2', rx);
      }

      const durDelta = res.targetDur - origDur;
      const durTag = durDelta !== 0 ? ` (${durDelta > 0 ? `+${durDelta}d` : `${durDelta}d`})` : '';
      tipEl.textContent = `Duration: ${res.targetDur}d${durTag} · Finish ${M.formatIsoDate(targetFinishMs)}`;
    }
    tipEl.style.left = `${ev.clientX + 12}px`;
    tipEl.style.top = `${ev.clientY - 26}px`;
  }

  function syncAutoDrivingForPinnedSchedule() {
    const sched = C.state && C.state.activeScheduled;
    if (!sched || uiState._userToggledDriving) return;
    uiState.showDriving = Boolean(uiState.showCritical && sched.drivingCount > sched.criticalCount);
  }

  function openTaskEditorById(tid) {
    const S = C.state;
    if (!tid || !S.activeDoc || !Array.isArray(S.activeDoc.tasks)) return false;
    const t = S.activeDoc.tasks.find(x => x.id === tid);
    if (!t) return false;
    if (typeof C.isMasterActive === 'function' && C.isMasterActive()) {
      if (t.sourceProjectId) openProjectGanttModal(t.sourceProjectId);
      return false;
    }
    if (isActiveGanttReadOnly()) {
      showDialogFeedback('Linked XML Gantt is read-only — modify the source XML or click Unlink XML.', 'info');
      return false;
    }
    uiState.selectedId = tid;
    uiState.selectedIds = new Set([tid]);
    uiState.lastSelectedId = tid;
    uiState.overlay = { type: 'task', task: t };
    render();
    return true;
  }

  function finishDrag() {
    if (!dragSession) return;
    const ds = dragSession;
    dragSession = null;
    lastBarMoved = Boolean(ds.changed);
    cleanupDragVisual(ds, !ds.changed);

    const S = C.state;
    const task = S.activeDoc && S.activeDoc.tasks.find(t => t.id === ds.taskId);
    if (!task || !ds.changed) return;

    C.pushUndo(ds.mode === 'move' ? 'Drag task date' : 'Resize task duration');
    let feedbackMsg = '';
    if (ds.mode === 'move') {
      const prevStart = task.constraintDate || (S.activeScheduled?.byId?.get(task.id)?.start) || 'ASAP';
      const newStartIso = M.formatIsoDate(ds.targetStartMs);
      const hasPreds = Array.isArray(task.predecessors) && task.predecessors.length > 0;
      task.constraintType = hasPreds ? 'SNET' : 'MSO';
      task.constraintDate = newStartIso;
      commitScheduleEdit(`Moved "${task.name}"`, {
        details: [{ field: 'Start Constraint', before: `${prevStart}`, after: `${newStartIso} (${task.constraintType})` }],
      });
      if (hasPreds) {
        const st = C.state.activeScheduled && C.state.activeScheduled.byId && C.state.activeScheduled.byId.get(task.id);
        if (st && st.start > newStartIso) {
          feedbackMsg = `Start set as SNET (${newStartIso}); predecessor(s) hold start at ${st.start}.`;
        }
      }
    } else if (!ds.isMilestone) {
      const prevDur = task.durationDays;
      task.durationDays = Math.max(1, ds.targetDur);
      commitScheduleEdit(`Resized "${task.name}"`, {
        details: [{ field: 'Duration', before: `${prevDur}d`, after: `${task.durationDays}d` }],
      });
    } else {
      commitScheduleEdit(`Updated "${task.name}"`);
    }
    if (feedbackMsg) showDialogFeedback(feedbackMsg, 'info');
  }

  function startSplitter(ev, splitterEl) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const dlg = getDialog();
    const splitEl = dlg && dlg.querySelector('.pp-gt-split');
    if (!splitEl) return;
    splitterEl.classList.add('is-dragging');
    splitterSession = {
      startX: ev.clientX,
      origWidth: uiState.splitWidthPx || 540,
      maxWidth: Math.max(420, Math.round((dlg.clientWidth || 1000) * 0.72)),
      splitEl,
      splitterEl,
    };
    ev.preventDefault();
  }

  function updateSplitter(ev) {
    if (!splitterSession) return;
    const next = Math.max(320, Math.min(splitterSession.maxWidth, splitterSession.origWidth + (ev.clientX - splitterSession.startX)));
    uiState.splitWidthPx = next;
    splitterSession.splitEl.style.setProperty('--gt-split-w', `${Math.round(next)}px`);
  }

  function finishSplitter() {
    if (!splitterSession) return;
    splitterSession.splitterEl.classList.remove('is-dragging');
    splitterSession = null;
    if (uiState.zoom === 'fit' || uiState.fitAll) {
      render();
    } else if (typeof document !== 'undefined') {
      const dlg = getDialog();
      if (dlg) syncPaneScrollbarBottom(dlg.querySelector('#ppGtGridPane'), dlg.querySelector('#ppGtTlPane'));
    }
  }

  function stepTimelineZoom(dir) {
    const S = C.state;
    if (!S.activeScheduled) return;
    const dlg = getDialog();
    const tlPane = dlg && dlg.querySelector('#ppGtTlPane');
    const visRows = V.getVisibleRows(S.activeScheduled, uiState);
    const curW = (tlPane && tlPane.clientWidth > 0) ? tlPane.clientWidth : 720;
    const curScale = V.resolveTimelineScale(S.activeScheduled, visRows, uiState, curW);
    const ratio = dir > 0 ? 1.35 : (1 / 1.35);
    const nextPx = Math.max(0.6, Math.min(56, Number((curScale.pxPerDay * ratio).toFixed(2))));
    const centerRatio = (tlPane && curScale.totalWidth > curW)
      ? (tlPane.scrollLeft + curW / 2) / curScale.totalWidth
      : 0;
    uiState.zoom = 'custom';
    uiState.customPxPerDay = nextPx;
    uiState.fitAll = false;
    render();
    const nextPane = dlg && dlg.querySelector('#ppGtTlPane');
    if (nextPane && centerRatio > 0) {
      const nw = (nextPane.clientWidth > 0) ? nextPane.clientWidth : curW;
      const nextScale = V.resolveTimelineScale(S.activeScheduled, visRows, uiState, nw);
      nextPane.scrollLeft = Math.max(0, centerRatio * nextScale.totalWidth - nw / 2);
    }
  }

  function stepRowHeight(dir) {
    const S = C.state;
    const dlg = getDialog();
    const tlPane = dlg && dlg.querySelector('#ppGtTlPane');
    const visRows = S.activeScheduled ? V.getVisibleRows(S.activeScheduled, uiState) : [];
    const curH = V.resolveRowHeight(visRows, uiState, (tlPane && tlPane.clientHeight) || 520);
    const steps = [16, 20, 24, 28, 34, 40, 46, 52];
    let idx = steps.findIndex(s => s >= curH);
    if (idx < 0) idx = steps.length - 1;
    if (dir > 0) idx = Math.min(steps.length - 1, steps[idx] === curH ? idx + 1 : idx);
    else idx = Math.max(0, idx - 1);
    uiState.rowHeight = steps[idx];
    uiState.fitAll = false;
    render();
  }

  function fitAllGantt() {
    uiState._masterAutoFit = false;
    if (uiState.fitAll) {
      uiState.fitAll = false;
      uiState.zoom = (uiState.prevZoom && uiState.prevZoom !== 'fit') ? uiState.prevZoom : 'week';
      uiState.rowHeight = Number(uiState.prevRowHeight) >= 16 ? uiState.prevRowHeight : 34;
      uiState.customPxPerDay = Number(uiState.prevCustomPxPerDay) || 0;
      render();
      return;
    }
    if (uiState.zoom !== 'fit') uiState.prevZoom = uiState.zoom || 'week';
    if (uiState.rowHeight >= 16) uiState.prevRowHeight = uiState.rowHeight;
    uiState.prevCustomPxPerDay = uiState.customPxPerDay || 0;
    uiState.zoom = 'fit';
    uiState.fitAll = true;
    uiState.customPxPerDay = 0;
    render();
    const resetScroll = () => {
      const dlg = getDialog();
      if (!dlg) return;
      const gp = dlg.querySelector('#ppGtGridPane');
      const tp = dlg.querySelector('#ppGtTlPane');
      if (gp) { gp.scrollTop = 0; gp.scrollLeft = 0; }
      if (tp) { tp.scrollTop = 0; tp.scrollLeft = 0; }
    };
    resetScroll();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (uiState.fitAll) {
          render();
          resetScroll();
        }
      });
    }
  }

  function startLinkDrag(ev, dotEl) {
    if (isActiveGanttReadOnly()) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const sourceId = dotEl.getAttribute('data-gantt-link-from');
    const svg = dotEl.closest('svg');
    const preview = svg && svg.querySelector('#ppGtLinkPreview');
    if (!sourceId || !svg || !preview) return;
    const rect = svg.getBoundingClientRect();
    const x1 = Number(dotEl.getAttribute('cx')) || (ev.clientX - rect.left);
    const y1 = Number(dotEl.getAttribute('cy')) || (ev.clientY - rect.top);
    preview.setAttribute('x1', x1.toFixed(1));
    preview.setAttribute('y1', y1.toFixed(1));
    preview.setAttribute('x2', x1.toFixed(1));
    preview.setAttribute('y2', y1.toFixed(1));
    preview.style.display = 'block';
    const tipEl = document.createElement('div');
    tipEl.className = 'pp-gt-drag-tip';
    tipEl.textContent = 'Drop on target bar to link (FS)';
    document.body.appendChild(tipEl);
    linkSession = { sourceId, svg, rect, preview, tipEl };
    updateLinkDrag(ev);
    ev.preventDefault();
    ev.stopPropagation();
  }

  function updateLinkDrag(ev) {
    if (!linkSession) return;
    const rect = linkSession.svg.getBoundingClientRect();
    const x2 = Math.max(0, ev.clientX - rect.left);
    const y2 = Math.max(0, ev.clientY - rect.top);
    linkSession.preview.setAttribute('x2', x2.toFixed(1));
    linkSession.preview.setAttribute('y2', y2.toFixed(1));
    linkSession.tipEl.style.left = `${ev.clientX + 12}px`;
    linkSession.tipEl.style.top = `${ev.clientY - 26}px`;
  }

  function finishLinkDrag(ev) {
    if (!linkSession) return;
    const ls = linkSession;
    linkSession = null;
    ls.preview.style.display = 'none';
    if (ls.tipEl && ls.tipEl.parentNode) ls.tipEl.remove();

    const S = C.state;
    if (!S.activeDoc || typeof document.elementFromPoint !== 'function') return;
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const targetGroup = hit && hit.closest ? hit.closest('[data-task-id]') : null;
    const targetId = targetGroup ? targetGroup.getAttribute('data-task-id') : '';
    if (!targetId || targetId === ls.sourceId) return;

    const targetTask = S.activeDoc.tasks.find(t => t.id === targetId);
    const srcTask = S.activeDoc.tasks.find(t => t.id === ls.sourceId);
    if (!targetTask || !srcTask) return;
    if (M.wouldCreateCycle(S.activeDoc.tasks, targetId, ls.sourceId)) {
      C.toast('Cannot link predecessor: would create a dependency cycle.', 'warning');
      return;
    }
    const exists = (targetTask.predecessors || []).some(p => p.taskId === ls.sourceId && p.type === 'FS');
    if (exists) {
      C.toast(`"${srcTask.name}" is already a predecessor of "${targetTask.name}".`, 'info');
      return;
    }
    C.pushUndo('Drag-link predecessor');
    if (!Array.isArray(targetTask.predecessors)) targetTask.predecessors = [];
    targetTask.predecessors.push({ taskId: ls.sourceId, type: 'FS', lagDays: 0 });
    commitScheduleEdit(`Linked "${srcTask.name}" -> "${targetTask.name}" (FS)`);
    showDialogFeedback(`Linked "${srcTask.name}" -> "${targetTask.name}"`, 'success');
  }

  function scrollTimelineToToday() {
    const dlg = getDialog();
    const S = C.state;
    if (!dlg || !S.activeScheduled) return;
    const tlPane = dlg.querySelector('#ppGtTlPane');
    if (!tlPane) return;
    const visRows = V.getVisibleRows(S.activeScheduled, uiState);
    const scale = V.resolveTimelineScale(S.activeScheduled, visRows, uiState, tlPane.clientWidth || 720);
    if (scale.todayMs < scale.spanStartMs || scale.todayMs > scale.spanEndMs) {
      tlPane.scrollLeft = scale.todayMs < scale.spanStartMs ? 0 : tlPane.scrollWidth;
      showDialogFeedback(`Today (${M.getTodayIsoUtc()}) is outside this schedule's date span.`, 'info');
      return;
    }
    const todayX = ((scale.todayMs - scale.spanStartMs) / M.DAY_MS) * scale.pxPerDay;
    tlPane.scrollLeft = Math.max(0, todayX - (tlPane.clientWidth || 600) * 0.35);
  }

  function exportActiveGanttXml() {
    const S = C.state;
    if (!S.activeProjectId || !S.activeDoc) return;
    if (!S.activeScheduled) C.recomputeSchedule({ syncMilestones: false });
    const project = C.getProject(S.activeProjectId);
    const db = typeof C.getDb === 'function' ? C.getDb() : null;
    const xmlStr = G.xml.exportGanttToMspXml(S.activeDoc, S.activeScheduled, project, {
      departments: db && Array.isArray(db.departments) ? db.departments : [],
    });
    const fname = G.xml.xmlFilename(project, S.activeProjectId);
    C.downloadText(fname, xmlStr, 'application/xml');
    showDialogFeedback(`Exported ${fname}`, 'success');
  }

  /* ---------- Export / Import Handlers ---------- */
  function readPdfFormOpts(form) {
      const rawScale = form.querySelector('select[name="scaleMode"]')?.value;
      const scaleMode = (rawScale === 'tile' || rawScale === 'fit_page') ? rawScale : 'fit';
      const opts = {
        orientation: form.querySelector('select[name="orientation"]')?.value === 'portrait' ? 'portrait' : 'landscape',
        format: form.querySelector('select[name="format"]')?.value === 'a3' ? 'a3' : 'a4',
        scaleMode,
      highlightCritical: Boolean(form.querySelector('input[name="highlightCritical"]')?.checked),
      showDeps: Boolean(form.querySelector('input[name="showDeps"]')?.checked),
      includeCompleted: Boolean(form.querySelector('input[name="includeCompleted"]')?.checked),
      showToday: Boolean(form.querySelector('input[name="showToday"]')?.checked),
      showBaseline: Boolean(form.querySelector('input[name="showBaseline"]')?.checked),
      colorByDept: Boolean(form.querySelector('input[name="colorByDept"]')?.checked),
    };
    savePrintPrefs(opts);
    return opts;
  }

  async function exportActiveGanttPdf(opts, forcePrint = false) {
    const S = C.state;
    if (!S.activeProjectId || !S.activeDoc) return;
    if (!S.activeScheduled) C.recomputeSchedule({ syncMilestones: false });
    const project = C.getProject(S.activeProjectId);
    const date = new Date().toISOString().slice(0, 10);
    const baseOpts = opts || uiState.pdfOpts;
    const model = G.pdf.buildPdfModel(S.activeDoc, S.activeScheduled, project, C.getUserName(), date, {
      ...baseOpts,
      departments: (C.getDb()?.departments) || [],
    });
    const JsPdf = !forcePrint && typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF ? window.jspdf.jsPDF : null;
    if (JsPdf) {
      try {
        const fname = G.pdf.pdfFilename(project, S.activeProjectId, date);
        const pdfDoc = G.pdf.renderPdf(JsPdf, model);
        const pdfBlob = typeof pdfDoc.output === 'function' ? pdfDoc.output('blob') : null;
        if (pdfBlob && typeof shareOrDownloadFile === 'function') {
          const outcome = await shareOrDownloadFile(pdfBlob, fname, 'application/pdf', `Gantt Schedule — ${project.code || 'Project'}`, { mode: 'download' });
          if (outcome !== 'cancelled') {
            if (typeof recordDumpEvent === 'function') {
              recordDumpEvent('PDF', fname, pdfBlob.size || 0, `Gantt vector PDF (${model.rows.length} rows)`);
            }
            const doneMsg = (baseOpts && baseOpts.mobileReadOnly)
              ? `Full Gantt PDF downloaded (${model.rows.length} rows, all options \u2014 read-only on mobile; edit on tablet/desktop).`
              : `Saved ${fname} (${model.rows.length} rows)`;
            showDialogFeedback(doneMsg, 'success');
          }
          return;
        }
        if (pdfBlob) {
          const url = URL.createObjectURL(pdfBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fname;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 10000);
          const doneMsg = (baseOpts && baseOpts.mobileReadOnly)
            ? `Full Gantt PDF downloaded (${model.rows.length} rows, all options \u2014 read-only on mobile; edit on tablet/desktop).`
            : `Saved ${fname}`;
          showDialogFeedback(doneMsg, 'success');
          return;
        }
        pdfDoc.save(fname);
        showDialogFeedback(`Saved ${fname}`, 'success');
        return;
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) console.error('[Gantt PDF]', err);
        showDialogFeedback((err && err.message) || 'Vector PDF failed; opening print preview with chart.', 'warning');
      }
    }
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      const html = G.pdf.buildPrintHtml(model);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const w = window.open(url, '_blank');
      if (!w) { showDialogFeedback('Popup blocked — allow popups for print preview.', 'warning'); return; }
      w.addEventListener('load', () => { try { w.focus(); } catch (_e) {} });
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 60000);
    }
  }

  async function exportActiveGanttJson() {
    const S = C.state;
    if (!S.activeDoc) return;
    try {
      const requireEnc = Boolean(C.getSessionPassphrase());
      const { text, encrypted } = await D.encodeGanttForDisk(S.activeDoc, requireEnc);
      const fname = C.fileNameFor();
      C.downloadText(fname, text, 'application/json');
      C.toast(`Exported ${fname}${encrypted ? ' (AES-256-GCM)' : ''}`, 'success');
    } catch (err) {
      C.toast((err && err.message) || 'Could not export Gantt JSON.', 'error');
    }
  }

  /* ---------- Interactive SVG Flowchart Preview Helpers ---------- */
  function getActiveFlowchartModelAndSvg() {
    const S = C.state;
    if (!S.activeDoc || !S.activeScheduled || !G.flowchart) return null;
    const project = C.getProject(S.activeProjectId) || { id: S.activeProjectId, code: 'PRJ', name: 'Gantt' };
    const deptMap = {};
    ((C.getDb() && C.getDb().departments) || []).forEach(d => { if (d && d.id) deptMap[d.id] = d; });
    const opts = { ...(uiState.flowchartOpts || {}), filterDept: uiState.filterDept || 'all' };
    const model = G.flowchart.buildFlowchartModel(S.activeScheduled, project, opts, deptMap);
    const svg = G.flowchart.buildFlowchartSvg(model);
    return { model, svg, project };
  }

  function applyFlowchartTransform(dlg) {
    if (!dlg || typeof dlg.querySelector !== 'function') return;
    const canvas = dlg.querySelector('#ppGtFcCanvas');
    if (canvas && canvas.style) {
      canvas.style.transform = `translate(${fcView.panX.toFixed(1)}px, ${fcView.panY.toFixed(1)}px) scale(${fcView.zoom.toFixed(4)})`;
    }
    const lbl = dlg.querySelector('#ppGtFcZoomLbl');
    if (lbl) lbl.textContent = `${Math.round(fcView.zoom * 100)}%`;
  }

  function fitFlowchartToViewport(dlg) {
    if (!dlg || typeof dlg.querySelector !== 'function') return;
    const vp = dlg.querySelector('#ppGtFcViewport');
    const svgEl = dlg.querySelector('#ppGtFcCanvas svg');
    if (!vp || !svgEl) return;
    const vw = vp.clientWidth || 0;
    const vh = vp.clientHeight || 0;
    const sw = Number(svgEl.getAttribute('data-fc-width') || svgEl.getAttribute('width')) || 900;
    const sh = Number(svgEl.getAttribute('data-fc-height') || svgEl.getAttribute('height')) || 480;
    if (vw > 40 && vh > 40) {
      const z = Math.max(0.18, Math.min(1.25, Math.min((vw - 24) / sw, (vh - 24) / sh)));
      fcView.zoom = z;
      fcView.panX = Math.max(8, (vw - sw * z) / 2);
      fcView.panY = Math.max(8, (vh - sh * z) / 2);
    } else {
      fcView.zoom = 1;
      fcView.panX = 12;
      fcView.panY = 12;
    }
    applyFlowchartTransform(dlg);
  }

  function stepFlowchartZoom(dlg, factor, clientX, clientY) {
    if (!dlg || typeof dlg.querySelector !== 'function') return;
    const vp = dlg.querySelector('#ppGtFcViewport');
    const prevZoom = fcView.zoom || 1;
    const nextZoom = Math.max(0.18, Math.min(2.6, prevZoom * factor));
    if (vp && typeof vp.getBoundingClientRect === 'function') {
      const rect = vp.getBoundingClientRect();
      const px = Number.isFinite(clientX) ? (clientX - rect.left) : ((vp.clientWidth || 600) / 2);
      const py = Number.isFinite(clientY) ? (clientY - rect.top) : ((vp.clientHeight || 400) / 2);
      fcView.panX = px - (px - fcView.panX) * (nextZoom / prevZoom);
      fcView.panY = py - (py - fcView.panY) * (nextZoom / prevZoom);
    }
    fcView.zoom = nextZoom;
    applyFlowchartTransform(dlg);
  }

  function applyFlowchartNodeFocus(dlg, taskId, keepSame) {
    if (!dlg || typeof dlg.querySelectorAll !== 'function') return;
    const clearBtn = dlg.querySelector('#ppGtFcClearFocusBtn');
    const nextId = (!keepSame && taskId && taskId === fcView.focusTaskId) ? '' : String(taskId || '');
    const allNodes = Array.from(dlg.querySelectorAll('#ppGtFcCanvas .pp-fc-node'));
    const allEdges = Array.from(dlg.querySelectorAll('#ppGtFcCanvas .pp-fc-edge'));
    allNodes.forEach(n => n.classList.remove('is-focus', 'is-dim'));
    allEdges.forEach(e => e.classList.remove('is-focus', 'is-dim'));
    fcView.focusTaskId = nextId;
    if (!nextId) {
      if (clearBtn && clearBtn.style) clearBtn.style.display = 'none';
      return;
    }

    const outAdj = new Map();
    const inAdj = new Map();
    allEdges.forEach(edgeEl => {
      const f = edgeEl.getAttribute('data-fc-from');
      const t = edgeEl.getAttribute('data-fc-to');
      if (!f || !t) return;
      if (!outAdj.has(f)) outAdj.set(f, []);
      if (!inAdj.has(t)) inAdj.set(t, []);
      outAdj.get(f).push(t);
      inAdj.get(t).push(f);
    });

    const chainIds = new Set([nextId]);
    const walk = (adjMap) => {
      const q = [nextId];
      const seen = new Set([nextId]);
      while (q.length > 0) {
        const cur = q.shift();
        (adjMap.get(cur) || []).forEach(nb => {
          chainIds.add(nb);
          if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
        });
      }
    };
    walk(inAdj);
    walk(outAdj);

    allNodes.forEach(nodeEl => {
      const nid = nodeEl.getAttribute('data-task-id');
      if (chainIds.has(nid)) nodeEl.classList.add('is-focus');
      else nodeEl.classList.add('is-dim');
    });
    allEdges.forEach(edgeEl => {
      const f = edgeEl.getAttribute('data-fc-from');
      const t = edgeEl.getAttribute('data-fc-to');
      if (chainIds.has(f) && chainIds.has(t)) edgeEl.classList.add('is-focus');
      else edgeEl.classList.add('is-dim');
    });
    if (clearBtn && clearBtn.style) clearBtn.style.display = 'inline-flex';
  }

  function exportActiveGanttFlowchartSvg() {
    const built = getActiveFlowchartModelAndSvg();
    if (!built || !built.svg) return;
    const code = String((built.project && built.project.code) || 'PRJ').replace(/[^A-Za-z0-9_-]+/g, '_');
    const fname = `gantt_flowchart_${code}_${M.getTodayIsoUtc()}.svg`;
    C.downloadText(fname, built.svg, 'image/svg+xml;charset=utf-8');
    if (typeof recordDumpEvent === 'function') {
      recordDumpEvent('SVG', fname, built.svg.length, `Gantt flowchart (${built.model.stats.totalNodes} nodes, ${built.model.stats.edges} links)`);
    }
    showDialogFeedback(`Downloaded ${fname}`, 'success');
  }

  function printActiveGanttFlowchart() {
    const built = getActiveFlowchartModelAndSvg();
    if (!built || !built.svg) return;
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      const html = G.flowchart.buildFlowchartPrintHtml(built.model, built.svg);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const w = window.open(url, '_blank');
      if (!w) { showDialogFeedback('Popup blocked — allow popups for flowchart print view.', 'warning'); return; }
      w.addEventListener('load', () => { try { w.focus(); } catch (_e) {} });
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 60000);
    }
  }

  /* ---------- Dialog Event Delegation ---------- */
  function wireDialogEvents(dlg) {
    if (dlg.__ppGanttWired) return;
    dlg.__ppGanttWired = true;

    dlg.addEventListener('pointerover', (ev) => {
      if (splitterSession) return;
      const t = ev.target;
      const tr = t && t.closest ? t.closest('tr[data-task-id]') : null;
      if (tr) {
        setHoveredRow(dlg, tr.getAttribute('data-task-id'));
        return;
      }
      const tlRowEl = t && t.closest ? t.closest('[data-tl-row-id], g[data-task-id]') : null;
      if (tlRowEl) {
        setHoveredRow(dlg, tlRowEl.getAttribute('data-tl-row-id') || tlRowEl.getAttribute('data-task-id'));
        return;
      }
      setHoveredRow(dlg, '');
    });

    dlg.addEventListener('pointerleave', () => {
      setHoveredRow(dlg, '');
    });

    dlg.addEventListener('pointerdown', (ev) => {
      lastPointerShift = Boolean(ev.shiftKey);
      const fcVp = ev.target && ev.target.closest ? ev.target.closest('#ppGtFcViewport') : null;
      if (fcVp && (ev.button === undefined || ev.button === 0)) {
        fcJustPanned = false;
        fcPanSession = {
          startX: ev.clientX,
          startY: ev.clientY,
          origPanX: fcView.panX,
          origPanY: fcView.panY,
          moved: false,
          vpEl: fcVp,
        };
        return;
      }
      if (ev.target && ev.target.id === 'ppGtSplitter') {
        startSplitter(ev, ev.target);
        return;
      }
      const linkDot = ev.target && ev.target.closest ? ev.target.closest('[data-gantt-link-from]') : null;
      if (linkDot) {
        startLinkDrag(ev, linkDot);
        return;
      }
      const dragEl = ev.target && ev.target.closest ? ev.target.closest('[data-gantt-drag]') : null;
      if (dragEl) startDrag(ev, dragEl);
    });

    dlg.addEventListener('dblclick', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('button, input, select, [data-gt-sel-row]')) return;
      const barGroup = ev.target && ev.target.closest ? ev.target.closest('g[data-task-id], tr[data-task-id]') : null;
      if (!barGroup || !C.state.activeDoc) return;
      const tid = barGroup.getAttribute('data-task-id');
      const t = C.state.activeDoc.tasks.find(x => x.id === tid);
      if (t) {
        openTaskEditorById(tid);
      }
    });

    const onWinPointerMove = (ev) => {
      if (fcPanSession) {
        const dx = ev.clientX - fcPanSession.startX;
        const dy = ev.clientY - fcPanSession.startY;
        if (!fcPanSession.moved && Math.hypot(dx, dy) > 4) {
          fcPanSession.moved = true;
          if (fcPanSession.vpEl && fcPanSession.vpEl.classList) fcPanSession.vpEl.classList.add('is-panning');
        }
        if (fcPanSession.moved) {
          fcView.panX = fcPanSession.origPanX + dx;
          fcView.panY = fcPanSession.origPanY + dy;
          applyFlowchartTransform(dlg);
        }
      }
      else if (splitterSession) updateSplitter(ev);
      else if (linkSession) updateLinkDrag(ev);
      else if (dragSession) updateDragVisual(ev);
    };
    const onWinPointerUp = (ev) => {
      if (fcPanSession) {
        fcJustPanned = fcPanSession.moved;
        if (fcPanSession.vpEl && fcPanSession.vpEl.classList) fcPanSession.vpEl.classList.remove('is-panning');
        fcPanSession = null;
      }
      else if (splitterSession) finishSplitter();
      else if (linkSession) finishLinkDrag(ev);
      else if (dragSession) finishDrag();
    };
    const onWinPointerCancel = () => {
      cancelActivePointerSessions();
    };
    let fitResizeTimer = 0;
    const onWinResize = () => {
      if (!isDialogOpen() || (!uiState.fitAll && uiState.zoom !== 'fit')) return;
      const curDlg = getDialog();
      if (typeof ppIsUserActivelyEditing === 'function' && ppIsUserActivelyEditing(curDlg)) return;
      if (fitResizeTimer) clearTimeout(fitResizeTimer);
      fitResizeTimer = setTimeout(() => {
        const dNow = getDialog();
        if (typeof ppIsUserActivelyEditing === 'function' && ppIsUserActivelyEditing(dNow)) return;
        if (isDialogOpen() && (uiState.fitAll || uiState.zoom === 'fit')) render();
      }, 80);
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pointermove', onWinPointerMove);
      window.addEventListener('pointerup', onWinPointerUp);
      window.addEventListener('pointercancel', onWinPointerCancel);
      window.addEventListener('resize', onWinResize);
    }

    const isTextEditable = (el) => Boolean(el && (
      el.tagName === 'TEXTAREA'
      || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(String(el.type || '').toLowerCase()))
    ));
    function handleGanttKeydown(ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
        if (isTextEditable(ev.target) || isActiveGanttReadOnly()) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (C.undo()) showDialogFeedback('Undid last Gantt change.', 'info');
      } else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey))) {
        if (isTextEditable(ev.target) || isActiveGanttReadOnly()) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (C.redo()) showDialogFeedback('Redid Gantt change.', 'info');
      } else if (ev.key === 'Enter' && !uiState.overlay && uiState.selectedId) {
        const tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
        ev.preventDefault();
        ev.stopPropagation();
        openTaskEditorById(uiState.selectedId);
      } else if (ev.key === 'Escape' && uiState.overlay) {
        ev.preventDefault();
        ev.stopPropagation();
        uiState.overlay = null;
        render();
      } else if (ev.key === 'Delete' && !uiState.overlay) {
        const tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || isActiveGanttReadOnly()) return;
        ev.preventDefault();
        ev.stopPropagation();
        deleteSelectedTasks();
      }
    }
    dlg.addEventListener('keydown', handleGanttKeydown);
    dlg.addEventListener('cancel', (ev) => {
      if (uiState.overlay) {
        ev.preventDefault();
        uiState.overlay = null;
        render();
      }
    });
    dlg.addEventListener('close', () => {
      if (isTransferringWindow) return;
      cancelActivePointerSessions();
      uiState.overlay = null;
      refreshProjectsTableBadges();
    });
    const onDocKeydown = (ev) => {
      const curDlg = getDialog();
      if (!curDlg || !isDialogOpen()) return;
      const docRef = ev && ev.currentTarget && typeof ev.currentTarget.querySelector === 'function' ? ev.currentTarget : document;
      if (ev.target && curDlg.contains(ev.target)) return;
      const modalOv = typeof docRef.getElementById === 'function' ? docRef.getElementById('modalOverlay') : null;
      if (modalOv && !modalOv.classList.contains('hidden')) return;
      if (typeof docRef.querySelector === 'function' && docRef.querySelector('dialog[open]:not(#ppGanttDialog)')) return;
      handleGanttKeydown(ev);
    };
    if (!docKeyBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      docKeyBound = true;
      document.addEventListener('keydown', onDocKeydown);
    }

    ganttDetachBinders = (popWin, popDoc) => {
      if (popWin && typeof popWin.addEventListener === 'function') {
        popWin.addEventListener('pointermove', onWinPointerMove);
        popWin.addEventListener('pointerup', onWinPointerUp);
        popWin.addEventListener('pointercancel', onWinPointerCancel);
        popWin.addEventListener('resize', onWinResize);
      }
      if (popDoc && typeof popDoc.addEventListener === 'function') {
        popDoc.addEventListener('keydown', onDocKeydown);
      }
      return () => {
        if (popWin && typeof popWin.removeEventListener === 'function') {
          popWin.removeEventListener('pointermove', onWinPointerMove);
          popWin.removeEventListener('pointerup', onWinPointerUp);
          popWin.removeEventListener('pointercancel', onWinPointerCancel);
          popWin.removeEventListener('resize', onWinResize);
        }
        if (popDoc && typeof popDoc.removeEventListener === 'function') {
          popDoc.removeEventListener('keydown', onDocKeydown);
        }
      };
    };

    dlg.addEventListener('click', async (ev) => {
      const fcNodeEl = ev.target && ev.target.closest ? ev.target.closest('.pp-fc-node[data-task-id]') : null;
      if (fcNodeEl) {
        if (!fcJustPanned) {
          applyFlowchartNodeFocus(dlg, fcNodeEl.getAttribute('data-task-id'));
        }
        fcJustPanned = false;
        return;
      }
      if (ev.target && ev.target.closest && ev.target.closest('#ppGtFcViewport') && !fcJustPanned && fcView.focusTaskId) {
        applyFlowchartNodeFocus(dlg, '');
        return;
      }
      fcJustPanned = false;

      const spanSelEl = ev.target && ev.target.closest ? ev.target.closest('[data-gt-sel-row]') : null;
      if (spanSelEl && spanSelEl.tagName !== 'INPUT') {
        const rid = spanSelEl.getAttribute('data-gt-sel-row');
        if (rid) {
          if ((ev.shiftKey || lastPointerShift) && uiState.lastSelectedId) {
            selectRangeBetween(uiState.lastSelectedId, rid);
            uiState.selectedId = rid;
          } else {
            if (uiState.selectedIds.has(rid)) {
              uiState.selectedIds.delete(rid);
              if (uiState.selectedId === rid) uiState.selectedId = [...uiState.selectedIds][0] || '';
            } else {
              uiState.selectedIds.add(rid);
              uiState.selectedId = rid;
              uiState.lastSelectedId = rid;
            }
          }
          lastPointerShift = false;
          render();
          return;
        }
      }

      const row = ev.target && ev.target.closest ? ev.target.closest('tr[data-task-id]') : null;
      if (row && !ev.target.closest('button, input, select, [data-gt-act], [data-gt-sel-row]')) {
        const rid = row.getAttribute('data-task-id');
        if (rid) {
          const now = Date.now();
          const isSynthDbl = !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && lastRowClick.id === rid && (now - lastRowClick.ts) <= 450;
          const isCompactRetap = !ev.shiftKey && !ev.ctrlKey && !ev.metaKey
            && row.classList && row.classList.contains('pp-gt-row-compact')
            && rid === uiState.selectedId && uiState.selectedIds.size <= 1;
          if (isSynthDbl || isCompactRetap) {
            lastRowClick = { id: '', ts: 0 };
            openTaskEditorById(rid);
            return;
          }
          lastRowClick = { id: rid, ts: now };
          if (ev.shiftKey && uiState.lastSelectedId) {
            selectRangeBetween(uiState.lastSelectedId, rid);
            uiState.selectedId = rid;
          } else if (ev.ctrlKey || ev.metaKey) {
            if (uiState.selectedIds.has(rid)) uiState.selectedIds.delete(rid);
            else uiState.selectedIds.add(rid);
            uiState.selectedId = rid;
            uiState.lastSelectedId = rid;
          } else if (rid !== uiState.selectedId || uiState.selectedIds.size > 1) {
            uiState.selectedId = rid;
            uiState.selectedIds = new Set([rid]);
            uiState.lastSelectedId = rid;
          }
          render();
          return;
        }
      }

      const svgBar = ev.target && ev.target.closest ? ev.target.closest('g[data-task-id]') : null;
      if (svgBar && !ev.target.closest('[data-gantt-link-from]')) {
        if (lastBarMoved) {
          lastBarMoved = false;
          return;
        }
        const bid = svgBar.getAttribute('data-task-id');
        if (bid) {
          const now = Date.now();
          if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey && lastRowClick.id === bid && (now - lastRowClick.ts) <= 450) {
            lastRowClick = { id: '', ts: 0 };
            openTaskEditorById(bid);
            return;
          }
          lastRowClick = { id: bid, ts: now };
          if (bid !== uiState.selectedId || uiState.selectedIds.size > 1) {
            uiState.selectedId = bid;
            uiState.selectedIds = new Set([bid]);
            uiState.lastSelectedId = bid;
            render();
          }
          return;
        }
      }

      if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-gt-overlay-bg') === '1') {
        uiState.overlay = null;
        render();
        return;
      }

      if (ev.target && ev.target.id === 'ppGanttCloseBtn') {
        close();
        return;
      }

      const actEl = ev.target && ev.target.closest ? ev.target.closest('[data-gt-act]') : null;
      if (!actEl) return;
      const act = actEl.getAttribute('data-gt-act');
      const tid = actEl.getAttribute('data-task-id') || '';
      const S = C.state;

      if (act === 'toggle-expand') {
        uiState.expanded = !uiState.expanded;
        render();
        if ((uiState.zoom === 'fit' || uiState.fitAll) && typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => render());
        }
      }
      else if (act === 'toggle-detach') toggleDetachWindow();
      else if (act === 'popout-copy') openSideBySideReference();
      else if (act === 'zoom-in') stepTimelineZoom(1);
      else if (act === 'zoom-out') stepTimelineZoom(-1);
      else if (act === 'row-grow') stepRowHeight(1);
      else if (act === 'row-shrink') stepRowHeight(-1);
      else if (act === 'fit-all') fitAllGantt();
      else if (act === 'close-overlay') { uiState.overlay = null; render(); }
      else if (act === 'add-task') addTask({ isMilestone: false, asChild: false });
      else if (act === 'add-ms') addTask({ isMilestone: true, asChild: false });
      else if (act === 'add-sub') addTask({ isMilestone: false, asChild: true });
      else if (act === 'edit-selected' && uiState.selectedId) openTaskEditorById(uiState.selectedId);
      else if (act === 'del-task') deleteSelectedTasks();
      else if (act === 'clear-selection') {
        uiState.selectedIds.clear();
        uiState.selectedId = '';
        uiState.lastSelectedId = '';
        render();
      } else if (act === 'open-master') { openMasterGanttModal(); }
      else if (act === 'refresh-master') {
        if (typeof C.refreshMasterSession === 'function') {
          C.refreshMasterSession(uiState.masterCollapsed);
          render();
          showDialogFeedback('Master Gantt refreshed.', 'info');
        }
      } else if (act === 'open-source-project') {
        const srcPid = actEl.getAttribute('data-source-project-id');
        if (srcPid) openProjectGanttModal(srcPid);
      } else if (act === 'open-link-xml') {
        if (S.activeProjectId && !(typeof C.isMasterActive === 'function' && C.isMasterActive())) {
          uiState.overlay = { type: 'link-xml', syncRoadmap: true };
          render();
        }
      } else if (act === 'link-xml') {
        if (S.activeProjectId && !(typeof C.isMasterActive === 'function' && C.isMasterActive())) {
          const syncCb = dlg.querySelector('#ppGtLinkXmlSyncRoadmap');
          const syncRoadmap = syncCb ? Boolean(syncCb.checked) : true;
          uiState.linkXmlSyncRoadmap = syncRoadmap;
          const triggerFallbackInput = () => {
            const inp = dlg.querySelector('#ppGtXmlLinkInput');
            if (inp) { inp.value = ''; inp.click(); }
          };
          if (typeof window === 'undefined' || typeof window.showOpenFilePicker !== 'function') {
            triggerFallbackInput();
          } else {
            const ok = await C.linkXmlFile(S.activeProjectId, { syncRoadmap, onFallbackFileInput: triggerFallbackInput });
            if (ok) uiState.overlay = null;
            render();
          }
        }
      } else if (act === 'reconnect-xml') {
        if (S.activeProjectId) { await C.reconnectXmlFile(S.activeProjectId); render(); }
      } else if (act === 'sync-xml-now') {
        if (S.activeProjectId) { await C.syncLinkedXmlNow(S.activeProjectId, { force: true, silent: false }); render(); }
      } else if (act === 'unlink-xml') {
        if (S.activeProjectId) { await C.unlinkXmlFile(S.activeProjectId); render(); }
      } else if (act === 'expand-all' && S.activeDoc) {
        if (typeof C.isMasterActive === 'function' && C.isMasterActive()) {
          uiState.masterCollapsed = new Set();
          uiState.masterUserExpanded = new Set((S.activeDoc.tasks || []).map(t => t && t.id).filter(Boolean));
        }
        S.activeDoc.tasks.forEach(t => { t.collapsed = false; });
        applyCollapseStateToScheduled(null, false);
        if (!(typeof C.isMasterActive === 'function' && C.isMasterActive())) {
          C.getCache()[S.activeProjectId] = S.activeDoc;
          C.persistCache();
        }
        render();
      } else if (act === 'collapse-all' && S.activeDoc && S.activeScheduled) {
        const nextSet = new Set();
        S.activeDoc.tasks.forEach(t => {
          const st = S.activeScheduled.byId && S.activeScheduled.byId.get(t.id);
          const isSum = Boolean(st && st.isSummary);
          t.collapsed = isSum;
          if (isSum) {
            if (st) st.collapsed = true;
            nextSet.add(t.id);
          }
        });
        if (typeof C.isMasterActive === 'function' && C.isMasterActive()) {
          uiState.masterCollapsed = nextSet;
          uiState.masterUserExpanded = new Set();
        } else {
          C.getCache()[S.activeProjectId] = S.activeDoc;
          C.persistCache();
        }
        render();
      } else if (act === 'fix-cycles' && S.activeDoc && S.activeScheduled && !isActiveGanttReadOnly()) {
        const details = Array.isArray(S.activeScheduled.cycleDetails) ? S.activeScheduled.cycleDetails : [];
        if (details.length > 0) {
          C.pushUndo('Remove cyclic predecessor links');
          let removed = 0;
          details.forEach(cd => {
            const task = S.activeDoc.tasks.find(x => x.id === cd.taskId);
            if (!task || !Array.isArray(task.predecessors)) return;
            const badIds = new Set((cd.droppedPreds || []).map(dp => String(dp.predId)));
            const before = task.predecessors.length;
            task.predecessors = task.predecessors.filter(p => !badIds.has(String(p.taskId)));
            removed += (before - task.predecessors.length);
          });
          commitScheduleEdit(`Removed ${removed} cyclic predecessor link(s)`);
          showDialogFeedback(`Removed ${removed} circular link(s).`, 'success');
        }
      } else if (act === 'print-pdf') {
        const form = dlg.querySelector('#ppGtPdfForm');
        if (form) uiState.pdfOpts = readPdfFormOpts(form);
        uiState.overlay = null;
        await exportActiveGanttPdf(uiState.pdfOpts, true);
        render();
      } else if (act === 'move-up') moveSelectedTask(-1);
      else if (act === 'move-down') moveSelectedTask(1);
      else if (act === 'undo') {
        if (C.undo()) showDialogFeedback('Undid last Gantt change.', 'info');
      } else if (act === 'redo') {
        if (C.redo()) showDialogFeedback('Redid Gantt change.', 'info');
      }
      else if (act === 'indent' && uiState.selectedId && S.activeDoc) {
        const t = S.activeDoc.tasks.find(x => x.id === uiState.selectedId);
        C.pushUndo('Indent task');
        S.activeDoc.tasks = M.indentTask(S.activeDoc.tasks, uiState.selectedId);
        commitScheduleEdit(t ? `Indented "${t.name}"` : 'Indented task');
      } else if (act === 'outdent' && uiState.selectedId && S.activeDoc) {
        const t = S.activeDoc.tasks.find(x => x.id === uiState.selectedId);
        C.pushUndo('Outdent task');
        S.activeDoc.tasks = M.outdentTask(S.activeDoc.tasks, uiState.selectedId);
        commitScheduleEdit(t ? `Outdented "${t.name}"` : 'Outdented task');
      } else if (act === 'toggle-crit') { uiState.showCritical = !uiState.showCritical; render(); }
      else if (act === 'toggle-driving') { uiState._userToggledDriving = true; uiState.showDriving = !uiState.showDriving; render(); }
      else if (act === 'toggle-color-dept') { uiState.colorByDept = !uiState.colorByDept; render(); }
      else if (act === 'toggle-deps') { uiState.showDeps = !uiState.showDeps; render(); }
      else if (act === 'toggle-baseline') { uiState.showBaseline = !uiState.showBaseline; render(); }
      else if (act === 'set-baseline' && S.activeDoc) {
        C.pushUndo('Set baseline');
        D.captureGanttBaseline(S.activeDoc, S.activeScheduled);
        uiState.showBaseline = true;
        commitScheduleEdit('Captured schedule baseline');
        C.toast('Baseline saved for all tasks & milestones.', 'success');
      } else if (act === 'clear-baseline' && S.activeDoc) {
        C.pushUndo('Clear baseline');
        D.clearGanttBaseline(S.activeDoc);
        commitScheduleEdit('Cleared schedule baseline');
        C.toast('Baseline cleared.', 'info');
      } else if (act === 'scroll-today') {
        scrollTimelineToToday();
      } else if (act === 'clear-constraint' && tid && S.activeDoc) {
        const t = S.activeDoc.tasks.find(x => x.id === tid);
        if (t) {
          C.pushUndo('Reset constraint to ASAP');
          t.constraintType = 'ASAP';
          t.constraintDate = '';
          commitScheduleEdit(`Reset "${t.name}" to ASAP`);
          syncAutoDrivingForPinnedSchedule();
          render();
          C.toast(`Reset "${t.name}" constraint to ASAP.`, 'info');
        }
      } else if (act === 'clear-critical-pins' && S.activeDoc && S.activeScheduled) {
        const toClear = S.activeDoc.tasks.filter(t => {
          const st = S.activeScheduled.byId && S.activeScheduled.byId.get(t.id);
          return st && !st.isSummary && st.isCritical && (t.constraintType === 'SNET' || t.constraintType === 'MSO');
        });
        if (toClear.length > 0) {
          C.pushUndo('Reset critical pin(s) to ASAP');
          toClear.forEach(t => { t.constraintType = 'ASAP'; t.constraintDate = ''; });
          uiState._userToggledDriving = false;
          commitScheduleEdit(`Reset ${toClear.length} pinned constraint(s) to ASAP`);
          syncAutoDrivingForPinnedSchedule();
          render();
          showDialogFeedback(`Reset ${toClear.length} pinned date(s) to ASAP — full critical path active.`, 'info');
        }
      } else if (act === 'export-xml') {
        exportActiveGanttXml();
      } else if (act === 'toggle-hide-done') { uiState.hideCompleted = !uiState.hideCompleted; render(); }
      else if (act === 'toggle-collapse' && tid && S.activeDoc) {
        const t = S.activeDoc.tasks.find(x => x.id === tid);
        if (t) {
          t.collapsed = !t.collapsed;
          applyCollapseStateToScheduled(tid, t.collapsed);
          if (typeof C.isMasterActive === 'function' && C.isMasterActive()) {
            if (!(uiState.masterCollapsed instanceof Set)) uiState.masterCollapsed = new Set();
            if (!(uiState.masterUserExpanded instanceof Set)) uiState.masterUserExpanded = new Set();
            if (t.collapsed) {
              uiState.masterCollapsed.add(tid);
              uiState.masterUserExpanded.delete(tid);
            } else {
              uiState.masterCollapsed.delete(tid);
              uiState.masterUserExpanded.add(tid);
            }
          } else {
            C.getCache()[S.activeProjectId] = S.activeDoc;
            C.persistCache();
          }
          render();
        }
      } else if (act === 'toggle-roadmap' && tid && S.activeDoc && !isActiveGanttReadOnly()) {
        const t = S.activeDoc.tasks.find(x => x.id === tid);
        if (t && t.isMilestone) {
          C.pushUndo('Toggle roadmap milestone sync');
          const prevSync = t.syncToRoadmap !== false;
          t.syncToRoadmap = !prevSync;
          commitScheduleEdit(`${t.syncToRoadmap ? 'Enabled' : 'Disabled'} roadmap sync for "${t.name}"`, {
            details: [{ field: 'Sync to Roadmap', before: prevSync ? 'On' : 'Off', after: t.syncToRoadmap ? 'On' : 'Off' }],
          });
        }
      } else if (act === 'toggle-done' && tid && S.activeDoc && !isActiveGanttReadOnly()) {
        const t = S.activeDoc.tasks.find(x => x.id === tid);
        const st = S.activeScheduled && S.activeScheduled.byId && S.activeScheduled.byId.get(tid);
        if (t && !(st && st.isSummary)) {
          C.pushUndo('Toggle task complete');
          const prevPct = t.percentComplete;
          t.percentComplete = t.percentComplete >= 100 ? 0 : 100;
          commitScheduleEdit(`${t.percentComplete === 100 ? 'Completed' : 'Reopened'} "${t.name}"`, {
            details: [{ field: '% Complete', before: `${prevPct}%`, after: `${t.percentComplete}%` }],
          });
        }
      } else if (act === 'toggle-critical' && tid && S.activeDoc && !isActiveGanttReadOnly()) {
        const t = S.activeDoc.tasks.find(x => x.id === tid);
        const st = S.activeScheduled && S.activeScheduled.byId && S.activeScheduled.byId.get(tid);
        if (t && st && !st.isSummary && !st.isCompleted) {
          C.pushUndo('Toggle critical task');
          const nextCrit = !st.isCritical;
          const prevLbl = st.isCritical ? 'Critical' : 'Normal';
          if (nextCrit === Boolean(st.autoCritical)) delete t.manualCritical;
          else t.manualCritical = nextCrit;
          commitScheduleEdit(`Marked "${t.name}" ${nextCrit ? 'Critical' : 'Not Critical'}`, {
            details: [{ field: 'Critical', before: prevLbl, after: nextCrit ? 'Critical' : 'Normal' }],
          });
        }
      } else if (act === 'edit-task' && tid && S.activeDoc) {
        openTaskEditorById(tid);
      } else if (act === 'open-xml') {
        uiState.overlay = { type: 'xml', preview: null, fileName: '' };
        render();
      } else if (act === 'pick-xml') {
        const xmlInp = dlg.querySelector('#ppGtXmlFileInput');
        if (xmlInp) { xmlInp.value = ''; xmlInp.click(); }
      } else if (act === 'pull-ms' && S.activeDoc) {
        C.pushUndo('Pull project milestones');
        const res = D.importDbMilestonesIntoGantt(S.activeDoc, S.activeProjectId, C.getDb());
        if (res.addedCount > 0) {
          commitScheduleEdit(`Pulled ${res.addedCount} roadmap milestone(s)`);
          C.toast(`Added ${res.addedCount} project milestone(s) to Gantt.`, 'success');
        } else {
          C.toast('All existing Roadmap milestones for this project are already in the Gantt schedule.', 'info');
        }
      } else if (act === 'open-pdf') {
        const latestPrefs = loadPrintPrefs();
        if (latestPrefs.orientation === 'portrait' || latestPrefs.orientation === 'landscape') {
          uiState.pdfOpts.orientation = latestPrefs.orientation;
        }
        if (latestPrefs.format === 'a3' || latestPrefs.format === 'a4') {
          uiState.pdfOpts.format = latestPrefs.format;
        }
        if (latestPrefs.scaleMode === 'fit' || latestPrefs.scaleMode === 'fit_page' || latestPrefs.scaleMode === 'tile') {
          uiState.pdfOpts.scaleMode = latestPrefs.scaleMode;
        }
        uiState.overlay = { type: 'pdf' };
        render();
      } else if (act === 'open-flowchart') {
        uiState.flowchartOpts = {
          ...(uiState.flowchartOpts || {}),
          colorByDept: Boolean(uiState.colorByDept),
          hideCompleted: Boolean(uiState.hideCompleted),
        };
        fcView.focusTaskId = '';
        fcView.fitPending = true;
        uiState.overlay = { type: 'flowchart' };
        render();
      } else if (act === 'loading-check') {
        if (typeof globalThis.ppOpenGanttRoadmapGapModal === 'function') {
          globalThis.ppOpenGanttRoadmapGapModal(S.activeProjectId);
        } else {
          C.toast('Loading Check module is unavailable.', 'info');
        }
      } else if (act === 'fc-download-svg') {
        exportActiveGanttFlowchartSvg();
      } else if (act === 'fc-print') {
        printActiveGanttFlowchart();
      } else if (act === 'fc-zoom-in') {
        stepFlowchartZoom(dlg, 1.18);
      } else if (act === 'fc-zoom-out') {
        stepFlowchartZoom(dlg, 1 / 1.18);
      } else if (act === 'fc-zoom-100') {
        fcView.zoom = 1;
        fcView.panX = 16;
        fcView.panY = 16;
        applyFlowchartTransform(dlg);
      } else if (act === 'fc-zoom-fit') {
        fitFlowchartToViewport(dlg);
      } else if (act === 'fc-clear-focus') {
        applyFlowchartNodeFocus(dlg, '');
      } else if (act === 'open-calendar') {
        uiState.overlay = { type: 'calendar' };
        render();
      } else if (act === 'remove-holiday' && S.activeDoc) {
        const scope = actEl.getAttribute('data-scope');
        const date = actEl.getAttribute('data-date');
        const endDate = actEl.getAttribute('data-end-date') || '';
        if (date) {
          const isRange = Boolean(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate >= date);
          const matches = (d) => (isRange ? (d >= date && d <= endDate) : (d === date));
          const lbl = isRange ? `${date}\u2013${endDate}` : date;
          if (scope === 'workspace') {
            const db = C.getDb();
            if (db && db.settings && Array.isArray(db.settings.companyHolidays)) {
              const prev = db.settings.companyHolidays;
              const next = prev.filter(d => !matches(d));
              if (next.length !== prev.length) {
                C.pushUndo(isRange ? 'Remove workspace holidays' : 'Remove workspace holiday');
                db.settings.companyHolidays = next;
                if (typeof touchDBAndSave === 'function') touchDBAndSave();
                commitScheduleEdit(`Removed workspace holiday${isRange ? 's' : ''} ${lbl}`);
                showDialogFeedback(`Removed workspace holiday${isRange ? 's' : ''} ${lbl}.`, 'info');
              }
            }
          } else {
            const prev = (S.activeDoc.calendar && Array.isArray(S.activeDoc.calendar.holidays)) ? S.activeDoc.calendar.holidays : [];
            const next = prev.filter(d => !matches(d));
            if (next.length !== prev.length) {
              C.pushUndo(isRange ? 'Remove project holidays' : 'Remove project holiday');
              S.activeDoc.calendar.holidays = next;
              commitScheduleEdit(`Removed project holiday${isRange ? 's' : ''} ${lbl}`);
              showDialogFeedback(`Removed project holiday${isRange ? 's' : ''} ${lbl}.`, 'info');
            }
          }
        }
      } else if (act === 'export-json') {
        await exportActiveGanttJson();
      } else if (act === 'import-json') {
        const jsonInp = dlg.querySelector('#ppGtJsonFileInput');
        if (jsonInp) { jsonInp.value = ''; jsonInp.click(); }
      } else if (act === 'link-folder') {
        await C.linkFolder();
        render();
      } else if (act === 'passphrase' && typeof openSyncEncryptionDialog === 'function') {
        openSyncEncryptionDialog('Set or unlock the single session passphrase shared by your roadmap, PBS, and Gantt files.');
      } else if (act === 'conflict-merge' && S.conflictRemoteDoc && S.activeDoc) {
        C.pushUndo('Merge remote Gantt');
        const merged = D.mergeConflictDocs(S.activeDoc, S.conflictRemoteDoc);
        C.replaceDoc(merged, S.activeWasEncrypted);
        await C.writeToFolder(true);
        C.logChange(`Merged remote Gantt schedule (${merged.tasks.length} tasks)`);
        render();
      } else if (act === 'conflict-keep') {
        await C.writeToFolder(true);
        C.logChange('Kept local Gantt schedule after sync conflict');
        render();
      } else if (act === 'conflict-remote') {
        await C.syncFromFolder({ forceDiscard: true });
        C.logChange('Loaded remote Gantt schedule (discarded local conflict)');
        render();
      }
    });

    dlg.addEventListener('input', (ev) => {
      const el = ev.target;
      if (!el || !el.closest) return;
      const form = el.closest('#ppGtTaskEditForm');
      if (!form) return;
      if (el.id === 'gtEdDur' || el.id === 'gtEdPct' || el.id === 'gtEdCDate' || el.id === 'gtEdConstraint' || el.id === 'gtEdPreds' || el.name === 'isMilestone' || el.name === 'manualCritical') {
        updateTaskEditComputedPreview(form);
      }
    });

    dlg.addEventListener('change', async (ev) => {
      const el = ev.target;
      const S = C.state;
      if (!el || !S.activeDoc) return;

      if (el.getAttribute && el.getAttribute('data-gt-sel-all') === '1') {
        const vis = S.activeScheduled ? V.getVisibleRows(S.activeScheduled, uiState) : [];
        if (el.checked) {
          vis.forEach(r => uiState.selectedIds.add(r.id));
          if (!uiState.selectedId && vis.length > 0) uiState.selectedId = vis[0].id;
        } else {
          uiState.selectedIds.clear();
          uiState.selectedId = '';
          uiState.lastSelectedId = '';
        }
        render();
        return;
      }
      const selRowId = el.getAttribute && el.getAttribute('data-gt-sel-row');
      if (selRowId) {
        if (lastPointerShift && uiState.lastSelectedId) {
          selectRangeBetween(uiState.lastSelectedId, selRowId);
          uiState.selectedId = selRowId;
        } else if (el.checked) {
          uiState.selectedIds.add(selRowId);
          uiState.selectedId = selRowId;
          uiState.lastSelectedId = selRowId;
        } else {
          uiState.selectedIds.delete(selRowId);
          if (uiState.selectedId === selRowId) {
            uiState.selectedId = [...uiState.selectedIds][0] || '';
          }
        }
        lastPointerShift = false;
        render();
        return;
      }
      if (el.id === 'ppGtZoomSel') {
        const nextZoom = el.value || 'week';
        if (nextZoom === 'fit') {
          fitAllGantt();
          return;
        }
        uiState.zoom = nextZoom;
        uiState.fitAll = false;
        if (uiState.zoom !== 'custom') uiState.customPxPerDay = 0;
        render();
        return;
      }
      if (el.id === 'ppGtDeptFilter') {
        uiState.filterDept = el.value || 'all';
        render();
        return;
      }
      if (el.id === 'ppGtSyncShutdownsCb' || (el.getAttribute && el.getAttribute('data-gt-act') === 'toggle-company-shutdowns')) {
        C.pushUndo('Toggle Setup shutdown sync');
        if (!S.activeDoc.calendar || typeof S.activeDoc.calendar !== 'object') {
          S.activeDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: true };
        }
        S.activeDoc.calendar.includeCompanyShutdowns = Boolean(el.checked);
        commitScheduleEdit('Toggled Setup shutdown/holiday sync');
        return;
      }
      if (el.id === 'gtEdCDate' && el.closest && el.closest('#ppGtTaskEditForm')) {
        const form = el.closest('#ppGtTaskEditForm');
        const cSel = form.querySelector('#gtEdConstraint');
        const orig = el.getAttribute('data-orig-start') || '';
        if (cSel && !cSel.disabled && cSel.value === 'ASAP' && el.value && el.value !== orig) {
          cSel.value = 'SNET';
        }
        updateTaskEditComputedPreview(form);
        return;
      }
      if (el.name === 'isMilestone' && el.closest && el.closest('#ppGtTaskEditForm')) {
        const form = el.closest('#ppGtTaskEditForm');
        const durIn = form.querySelector('input[name="durationDays"]');
        if (durIn) {
          durIn.disabled = false;
          if (el.checked) {
            const curD = Math.round(Number(durIn.value) || 0);
            if (curD > 1) durIn.value = '0';
          } else {
            durIn.value = String(Math.max(1, Math.round(Number(durIn.value) || 5)));
          }
        }
        updateTaskEditComputedPreview(form);
        return;
      }
      if ((el.id === 'gtEdDur' || el.id === 'gtEdConstraint' || el.id === 'gtEdPreds' || el.name === 'manualCritical') && el.closest && el.closest('#ppGtTaskEditForm')) {
        updateTaskEditComputedPreview(el.closest('#ppGtTaskEditForm'));
        return;
      }
      const fcFilters = el.closest && el.closest('#ppGtFcFilters');
      if (fcFilters) {
        uiState.flowchartOpts = {
          scope: (dlg.querySelector('#gtFcScope') && dlg.querySelector('#gtFcScope').value) || 'all',
          targetTaskId: (dlg.querySelector('#gtFcTarget') && dlg.querySelector('#gtFcTarget').value) || '',
          layoutDir: (dlg.querySelector('#gtFcDir') && dlg.querySelector('#gtFcDir').value) === 'TB' ? 'TB' : 'LR',
          groupByPhase: Boolean(dlg.querySelector('#gtFcGroupPhase')?.checked),
          showDates: Boolean(dlg.querySelector('#gtFcShowDates')?.checked),
          showEdgeLabels: Boolean(dlg.querySelector('#gtFcShowLags')?.checked),
          hideCompleted: Boolean(dlg.querySelector('#gtFcHideDone')?.checked),
          colorByDept: dlg.querySelector('#gtFcColorDept') ? Boolean(dlg.querySelector('#gtFcColorDept').checked) : Boolean(uiState.flowchartOpts?.colorByDept),
        };
        fcView.focusTaskId = '';
        fcView.fitPending = true;
        render();
        return;
      }
      const pdfForm = el.closest && el.closest('#ppGtPdfForm');
      if (pdfForm && (el.id === 'gtPdfOrient' || el.id === 'gtPdfFmt')) {
        uiState.pdfOpts = readPdfFormOpts(pdfForm);
        render();
        return;
      }
      if (el.id === 'gtHolScope') {
        uiState.holidayScope = el.value === 'project' ? 'project' : 'workspace';
        return;
      }
      if (el.id === 'gtHolSkipWeekends') {
        uiState.holidaySkipWeekends = Boolean(el.checked);
        return;
      }
      if (el.id === 'gtHolDate') {
        const endEl = dlg.querySelector('#gtHolEndDate');
        if (endEl) {
          endEl.min = el.value || '';
          if (endEl.value && el.value && endEl.value < el.value) endEl.value = el.value;
        }
        return;
      }
      if (el.id === 'ppGtProjStart' && /^\d{4}-\d{2}-\d{2}$/.test(el.value)) {
        if (isActiveGanttReadOnly()) return;
        const prevStart = S.activeDoc.projectStart || '—';
        C.pushUndo('Change project start date');
        S.activeDoc.projectStart = el.value;
        commitScheduleEdit(`Updated Gantt project start (${el.value})`, {
          details: [{ field: 'Project Start', before: prevStart, after: el.value }],
        });
        return;
      }
      if (el.id === 'ppGtXmlFileInput') {
        const f = el.files && el.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          const project = C.getProject(S.activeProjectId);
          const db = typeof C.getDb === 'function' ? C.getDb() : null;
          const parsed = G.xml.parseMspXmlToGantt(text, project, {
            userName: C.getUserName(),
            departments: db && Array.isArray(db.departments) ? db.departments : [],
          });
          uiState.overlay = { type: 'xml', preview: parsed, fileName: f.name };
          render();
        } catch (err) {
          C.toast((err && err.message) || 'Could not parse MS Project XML file.', 'error');
        } finally {
          el.value = '';
        }
        return;
      }
      if (el.id === 'ppGtXmlLinkInput') {
        const f = el.files && el.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          const res = C.applyLinkedXmlText(S.activeProjectId, text, {
            fileName: f.name,
            lastModified: Number(f.lastModified) || Date.now(),
            syncRoadmap: uiState.linkXmlSyncRoadmap !== false,
          });
          if (!res || !res.ok) {
            showDialogFeedback((res && res.error) || 'Could not link MS Project XML file.', 'error');
            return;
          }
          uiState.overlay = null;
          render();
          showDialogFeedback(`Linked "${f.name}" (Read-Only, ${res.taskCount} tasks). Click Reload XML when the source file updates.`, 'success');
        } catch (err) {
          showDialogFeedback((err && err.message) || 'Could not link MS Project XML file.', 'error');
        } finally {
          el.value = '';
        }
        return;
      }
      if (el.id === 'ppGtJsonFileInput') {
        const f = el.files && el.files[0];
        if (!f) return;
        try {
          const rawText = await f.text();
          const project = C.getProject(S.activeProjectId);
          const { doc, wasEncrypted } = await D.decodeGanttFromText(rawText, project, undefined, C.getUserName());
          C.pushUndo('Import Gantt JSON');
          C.replaceDoc(doc, wasEncrypted);
          C.scheduleSave();
          C.logChange(`Imported Gantt JSON from "${f.name}" (${(doc.tasks || []).length} tasks)`);
          render();
          C.toast(`Loaded Gantt from ${f.name}`, 'success');
        } catch (err) {
          C.toast((err && err.message) || 'Could not import Gantt JSON.', 'error');
        } finally {
          el.value = '';
        }
        return;
      }

      const field = el.getAttribute && el.getAttribute('data-gt-field');
      const tid = el.getAttribute && el.getAttribute('data-task-id');
      if (!field || !tid) return;
      if (isActiveGanttReadOnly()) return;
      const task = S.activeDoc.tasks.find(t => t.id === tid);
      if (!task) return;

      C.pushUndo(`Edit ${field}`);
      const fieldDetails = [];
      if (field === 'done') {
        const prev = task.percentComplete;
        task.percentComplete = el.checked ? 100 : 0;
        if (prev !== task.percentComplete) fieldDetails.push({ field: '% Complete', before: `${prev}%`, after: `${task.percentComplete}%` });
      } else if (field === 'manualCritical') {
        const st = S.activeScheduled && S.activeScheduled.byId && S.activeScheduled.byId.get(tid);
        const prevCrit = Boolean(st && st.isCritical);
        const nextCrit = Boolean(el.checked);
        const autoCrit = Boolean(st && st.autoCritical);
        if (nextCrit === autoCrit) delete task.manualCritical;
        else task.manualCritical = nextCrit;
        if (prevCrit !== nextCrit) fieldDetails.push({ field: 'Critical', before: prevCrit ? 'Critical' : 'Normal', after: nextCrit ? 'Critical' : 'Normal' });
      } else if (field === 'name') {
        const prev = task.name;
        task.name = String(el.value || '').trim() || 'Untitled Task';
        if (prev !== task.name) fieldDetails.push({ field: 'Name', before: prev, after: task.name });
      } else if (field === 'durationDays') {
        const prev = task.durationDays;
        const rawD = Math.round(Number(el.value) || 0);
        task.durationDays = task.isMilestone ? Math.max(0, rawD) : Math.max(1, rawD || 1);
        if (prev !== task.durationDays) fieldDetails.push({ field: 'Duration', before: `${prev}d`, after: `${task.durationDays}d` });
      } else if (field === 'start') {
        const val = String(el.value || '').trim();
        const prevC = task.constraintDate ? `${task.constraintDate} (${task.constraintType})` : 'ASAP';
        if (!val) {
          task.constraintType = 'ASAP';
          task.constraintDate = '';
          commitScheduleEdit(`Reset "${task.name}" to ASAP`, {
            details: [{ field: 'Start Constraint', before: prevC, after: 'ASAP' }],
          });
          showDialogFeedback(`Reset "${task.name}" start to ASAP.`, 'info');
          return;
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          const hasPreds = Array.isArray(task.predecessors) && task.predecessors.length > 0;
          const beforeProjStart = !hasPreds && Boolean(S.activeDoc.projectStart) && val < S.activeDoc.projectStart;
          task.constraintType = beforeProjStart ? 'MSO' : 'SNET';
          task.constraintDate = val;
          commitScheduleEdit(`Set "${task.name}" start to ${val}`, {
            details: [{ field: 'Start Constraint', before: prevC, after: `${val} (${task.constraintType})` }],
          });
          const st = S.activeScheduled && S.activeScheduled.byId && S.activeScheduled.byId.get(task.id);
          if (task.constraintType === 'SNET' && st && st.start > val) {
            showDialogFeedback(`Start saved as SNET (${val}); predecessor(s) push start to ${st.start}. Use Details → MSO to override predecessors.`, 'info');
          } else if (st) {
            showDialogFeedback(`Start set to ${st.start} (${task.constraintType}${hasPreds ? ' — respects predecessors' : ''}).`, 'success');
          }
          return;
        }
        return;
      } else if (field === 'percentComplete') {
        const prev = task.percentComplete;
        task.percentComplete = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
        if (prev !== task.percentComplete) fieldDetails.push({ field: '% Complete', before: `${prev}%`, after: `${task.percentComplete}%` });
      } else if (field === 'preds') {
        const prevP = (task.predecessors || []).map(p => `${p.taskId}:${p.type}${p.lagDays ? `+${p.lagDays}d` : ''}`).join(', ') || '—';
        applyParsedPredecessorsSafe(S.activeDoc.tasks, task, el.value);
        const nextP = (task.predecessors || []).map(p => `${p.taskId}:${p.type}${p.lagDays ? `+${p.lagDays}d` : ''}`).join(', ') || '—';
        if (prevP !== nextP) fieldDetails.push({ field: 'Predecessors', before: prevP, after: String(el.value || '').trim() || '—' });
      }
      commitScheduleEdit(`Updated "${task.name}"`, fieldDetails.length ? { details: fieldDetails } : {});
    });

    dlg.addEventListener('wheel', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('#ppGtFcViewport')) {
        ev.preventDefault();
        stepFlowchartZoom(dlg, ev.deltaY < 0 ? 1.12 : 0.89, ev.clientX, ev.clientY);
        return;
      }
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const inTl = Boolean(ev.target && ev.target.closest && ev.target.closest('#ppGtTlPane'));
      const inGrid = Boolean(ev.target && ev.target.closest && ev.target.closest('#ppGtGridPane'));
      if (!inTl && !inGrid) return;
      ev.preventDefault();
      const dir = ev.deltaY < 0 ? 1 : -1;
      if (inGrid || ev.shiftKey) stepRowHeight(dir);
      else stepTimelineZoom(dir);
    }, { passive: false });

    dlg.addEventListener('submit', (ev) => {
      const form = ev.target;
      const S = C.state;
      if (!form || !S.activeDoc) return;

      if (form.id === 'ppGtTaskEditForm') {
        ev.preventDefault();
        if (isActiveGanttReadOnly()) { uiState.overlay = null; render(); return; }
        const tid = form.getAttribute('data-task-id');
        const task = S.activeDoc.tasks.find(t => t.id === tid);
        if (!task) return;
        C.pushUndo('Edit task details');
        const fd = new FormData(form);
        const beforeSnap = {
          name: task.name,
          isMilestone: Boolean(task.isMilestone),
          durationDays: task.durationDays,
          percentComplete: task.percentComplete,
          constraint: task.constraintDate ? `${task.constraintType} ${task.constraintDate}` : task.constraintType,
          syncToRoadmap: task.syncToRoadmap !== false,
          deptId: task.deptId || '',
          notes: task.notes || '',
          preds: JSON.stringify(task.predecessors || []),
        };
        task.name = String(fd.get('name') || '').trim() || task.name;
        const isMsInput = form.querySelector('input[name="isMilestone"]');
        if (isMsInput && !isMsInput.disabled) {
          task.isMilestone = Boolean(isMsInput.checked);
        }
        const durIn = form.querySelector('input[name="durationDays"]');
        const wasSummary = Boolean(C.state.activeScheduled?.byId?.get(task.id)?.isSummary);
        if (task.isMilestone) {
          const rawD = durIn ? Math.round(Number(fd.get('durationDays')) || 0) : 0;
          task.durationDays = Math.max(0, rawD);
        } else if (durIn && (!durIn.disabled || !wasSummary)) {
          task.durationDays = Math.max(1, Math.round(Number(fd.get('durationDays')) || task.durationDays || 1));
        }
        const pctIn = form.querySelector('input[name="percentComplete"]');
        if (pctIn && !pctIn.disabled) {
          task.percentComplete = Math.max(0, Math.min(100, Math.round(Number(fd.get('percentComplete')) || 0)));
        }
        const cTypeSel = form.querySelector('select[name="constraintType"]');
        if (cTypeSel && !cTypeSel.disabled) {
          let nextCType = String(fd.get('constraintType') || 'ASAP');
          const rawCDate = String(fd.get('constraintDate') || '').trim();
          const cDateEl = form.querySelector('#gtEdCDate');
          const origStart = cDateEl ? (cDateEl.getAttribute('data-orig-start') || '') : '';
          if (nextCType === 'ASAP' && /^\d{4}-\d{2}-\d{2}$/.test(rawCDate) && rawCDate !== origStart) {
            nextCType = 'SNET';
          }
          task.constraintType = nextCType;
          task.constraintDate = nextCType === 'ASAP' ? '' : rawCDate;
        }
        const syncCb = form.querySelector('input[name="syncToRoadmap"]');
        if (syncCb) task.syncToRoadmap = Boolean(syncCb.checked);
        const critCb = form.querySelector('input[name="manualCritical"]');
        if (critCb && !critCb.disabled) {
          const stNow = C.state.activeScheduled && C.state.activeScheduled.byId && C.state.activeScheduled.byId.get(task.id);
          const autoCrit = Boolean(stNow && stNow.autoCritical);
          const nextCrit = Boolean(critCb.checked);
          if (nextCrit === autoCrit) delete task.manualCritical;
          else task.manualCritical = nextCrit;
        }
        const deptSel = form.querySelector('select[name="deptId"]');
        if (deptSel) task.deptId = String(deptSel.value || '').trim();
        task.notes = String(fd.get('notes') || '').trim();

        applyParsedPredecessorsSafe(S.activeDoc.tasks, task, fd.get('preds'));

        const details = [];
        if (beforeSnap.name !== task.name) details.push({ field: 'Name', before: beforeSnap.name, after: task.name });
        if (beforeSnap.isMilestone !== Boolean(task.isMilestone)) details.push({ field: 'Milestone', before: beforeSnap.isMilestone ? 'Yes' : 'No', after: task.isMilestone ? 'Yes' : 'No' });
        if (beforeSnap.durationDays !== task.durationDays) details.push({ field: 'Duration', before: `${beforeSnap.durationDays}d`, after: `${task.durationDays}d` });
        if (beforeSnap.percentComplete !== task.percentComplete) details.push({ field: '% Complete', before: `${beforeSnap.percentComplete}%`, after: `${task.percentComplete}%` });
        const nextC = task.constraintDate ? `${task.constraintType} ${task.constraintDate}` : task.constraintType;
        if (beforeSnap.constraint !== nextC) details.push({ field: 'Constraint', before: beforeSnap.constraint, after: nextC });
        if (beforeSnap.deptId !== (task.deptId || '')) {
          const depts = C.getDb()?.departments || [];
          const dCode = (did) => depts.find(x => x.id === did)?.code || '—';
          details.push({ field: 'Department', before: dCode(beforeSnap.deptId), after: dCode(task.deptId) });
        }
        if (beforeSnap.syncToRoadmap !== (task.syncToRoadmap !== false)) details.push({ field: 'Roadmap Sync', before: beforeSnap.syncToRoadmap ? 'On' : 'Off', after: task.syncToRoadmap !== false ? 'On' : 'Off' });
        if (beforeSnap.preds !== JSON.stringify(task.predecessors || [])) details.push({ field: 'Predecessors', before: 'Updated', after: String(fd.get('preds') || '').trim() || '—' });
        if (beforeSnap.notes !== task.notes) details.push({ field: 'Notes', before: beforeSnap.notes || '—', after: task.notes || '—' });

        uiState.overlay = null;
        commitScheduleEdit(`Updated "${task.name}"`, details.length ? { details } : {});
      } else if (form.id === 'ppGtXmlImportForm') {
        ev.preventDefault();
        const ov = uiState.overlay;
        if (!ov || ov.type !== 'xml' || !ov.preview) return;
        const fd = new FormData(form);
        const mode = String(fd.get('xmlMode') || 'replace');
        const syncRoadmap = Boolean(form.querySelector('input[name="syncRoadmap"]')?.checked);
        const incoming = ov.preview.doc;
        incoming.tasks.forEach(t => { t.syncToRoadmap = syncRoadmap; });

        C.pushUndo('Import MS Project XML');
        if (mode === 'append' && S.activeDoc.tasks.length > 0) {
          const idRemap = new Map();
          incoming.tasks.forEach(t => idRemap.set(t.id, D.makeId('gt')));
          const phaseId = D.makeId('gt');
          S.activeDoc.tasks.push({
            id: phaseId,
            parentId: null,
            name: ov.fileName ? ov.fileName.replace(/\.xml$/i, '') : 'Imported XML Phase',
            deptId: '',
            durationDays: 1,
            start: '',
            finish: '',
            baselineStart: '',
            baselineFinish: '',
            percentComplete: 0,
            isMilestone: false,
            predecessors: [],
            constraintType: 'ASAP',
            constraintDate: '',
            notes: '',
            collapsed: false,
            milestoneId: '',
            syncToRoadmap: true,
            externalUid: '',
            externalSource: 'msproject',
          });
          incoming.tasks.forEach(t => {
            S.activeDoc.tasks.push({
              ...t,
              id: idRemap.get(t.id),
              parentId: t.parentId ? idRemap.get(t.parentId) : phaseId,
              predecessors: (t.predecessors || []).map(p => ({ ...p, taskId: idRemap.get(p.taskId) })).filter(p => p.taskId),
            });
          });
        } else {
          S.activeDoc = incoming;
        }
        uiState.overlay = null;
        C.replaceDoc(S.activeDoc, S.activeWasEncrypted, { syncMilestones: syncRoadmap });
        C.scheduleSave();
        C.logChange(`Imported MS Project XML (${ov.preview.stats.taskCount} tasks)`);
        uiState._userToggledDriving = false;
        syncAutoDrivingForPinnedSchedule();
        render();
        C.toast(`Imported ${ov.preview.stats.taskCount} tasks (${ov.preview.stats.milestoneCount} milestones) from ${ov.fileName}.`, 'success');
      } else if (form.id === 'ppGtPdfForm') {
        ev.preventDefault();
        uiState.pdfOpts = readPdfFormOpts(form);
        uiState.overlay = null;
        exportActiveGanttPdf(uiState.pdfOpts, false);
        render();
      } else if (form.id === 'ppGtHolidayForm') {
        ev.preventDefault();
        const fd = new FormData(form);
        const startDate = String(fd.get('date') || '').trim();
        const endDate = String(fd.get('endDate') || '').trim();
        const scope = String(fd.get('scope') || 'workspace');
        const skipWeekends = Boolean(fd.get('skipWeekends'));
        uiState.holidayScope = scope === 'project' ? 'project' : 'workspace';
        uiState.holidaySkipWeekends = skipWeekends;
        const workDays = (S.activeDoc && S.activeDoc.calendar && Array.isArray(S.activeDoc.calendar.workDays))
          ? S.activeDoc.calendar.workDays
          : [1, 2, 3, 4, 5];
        const rangeRes = G.cpm.expandHolidayDateRange(startDate, endDate || startDate, {
          skipNonWorking: skipWeekends,
          workDays,
        });
        if (!rangeRes.ok) {
          showDialogFeedback(rangeRes.error || 'Invalid holiday date range.', 'warning');
          return;
        }
        if (!rangeRes.dates.length) {
          showDialogFeedback('Selected range contains only non-working weekend days. Uncheck "Skip weekends" to include them.', 'warning');
          return;
        }
        if (scope === 'workspace') {
          const db = C.getDb();
          if (db) {
            if (!db.settings || typeof db.settings !== 'object') db.settings = {};
            const existing = Array.isArray(db.settings.companyHolidays) ? db.settings.companyHolidays : [];
            const set = new Set(existing);
            let added = 0;
            rangeRes.dates.forEach(d => {
              if (!set.has(d)) { set.add(d); added += 1; }
            });
            if (added === 0) {
              showDialogFeedback('All selected date(s) are already in Workspace Holidays.', 'info');
              return;
            }
            C.pushUndo(added === 1 ? 'Add workspace holiday' : `Add ${added} workspace holidays`);
            db.settings.companyHolidays = Array.from(set).sort();
            if (typeof touchDBAndSave === 'function') touchDBAndSave();
            const rangeLabel = rangeRes.dates.length === 1 ? rangeRes.dates[0] : `${rangeRes.start}\u2013${rangeRes.end} (${added}d)`;
            commitScheduleEdit(`Added workspace holiday${added === 1 ? '' : 's'} ${rangeLabel}`);
            showDialogFeedback(`Added ${added} workspace holiday${added === 1 ? '' : 's'}.`, 'success');
          }
        } else {
          const existing = (S.activeDoc.calendar && Array.isArray(S.activeDoc.calendar.holidays))
            ? S.activeDoc.calendar.holidays
            : [];
          const set = new Set(existing);
          let added = 0;
          rangeRes.dates.forEach(d => {
            if (!set.has(d)) { set.add(d); added += 1; }
          });
          if (added === 0) {
            showDialogFeedback('All selected date(s) are already in Project Holidays.', 'info');
            return;
          }
          C.pushUndo(added === 1 ? 'Add project holiday' : `Add ${added} project holidays`);
          if (!S.activeDoc.calendar || typeof S.activeDoc.calendar !== 'object') {
            S.activeDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: true };
          }
          S.activeDoc.calendar.holidays = Array.from(set).sort();
          const rangeLabel = rangeRes.dates.length === 1 ? rangeRes.dates[0] : `${rangeRes.start}\u2013${rangeRes.end} (${added}d)`;
          commitScheduleEdit(`Added project holiday${added === 1 ? '' : 's'} ${rangeLabel}`);
          showDialogFeedback(`Added ${added} project holiday${added === 1 ? '' : 's'}.`, 'success');
        }
      }
    });
  }

  async function exportFullPdfDirect(projectId) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return { exported: false, reason: 'locked' };
    if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
      C.toast('Projects or Setup & Data permission is required to export the Gantt schedule.', 'warning');
      return { exported: false, reason: 'forbidden' };
    }
    if (!C.isGanttModuleEnabled()) {
      C.toast('The Gantt Schedule module is currently disabled by an Administrator.', 'info');
      return { exported: false, reason: 'disabled' };
    }
    const project = C.getProject(projectId);
    if (!project) return { exported: false, reason: 'not-found' };
    C.openSession(projectId);
    if (C.state && C.state.dirHandle) {
      await C.initFolder({ allowPrompt: false });
    }
    const tasks = (C.state && C.state.activeDoc && Array.isArray(C.state.activeDoc.tasks)) ? C.state.activeDoc.tasks : [];
    if (tasks.length === 0) {
      C.toast(`No Gantt tasks recorded for [${project.code || project.id}] yet. Open on a tablet or desktop to create or edit the schedule.`, 'info');
      return { exported: false, reason: 'empty' };
    }
    const allOpts = {
      orientation: loadPrintPrefs().orientation === 'portrait' ? 'portrait' : 'landscape',
      format: 'a4',
      scaleMode: 'fit',
      highlightCritical: true,
      showDeps: true,
      includeCompleted: true,
      showToday: true,
      showBaseline: true,
      colorByDept: true,
      mobileReadOnly: true,
    };
    await exportActiveGanttPdf(allOpts, false);
    return { exported: true, taskCount: tasks.length, opts: allOpts };
  }

  function toggleDetachWindow() {
    const mgr = typeof globalThis !== 'undefined' ? globalThis.ppWindowDetach : null;
    if (!mgr) {
      C.toast('Window detachment is unavailable in this environment.', 'warning');
      return false;
    }
    const dlg = ensureDialog();
    if (!dlg) return false;
    if (isGanttDetached()) {
      isTransferringWindow = true;
      try {
        mgr.dock('gantt', { reopenModal: true });
      } finally {
        isTransferringWindow = false;
      }
      return true;
    }
    cancelActivePointerSessions();
    isTransferringWindow = true;
    try {
      if (dlg.open && typeof dlg.close === 'function') dlg.close();
      const res = mgr.detach({
        key: 'gantt',
        title: ganttWindowTitle(),
        width: 1320,
        height: 840,
        dialogEl: dlg,
        bindEvents: ganttDetachBinders,
        onDock: ({ reopenModal }) => {
          if (reopenModal && dlg && C.state.activeProjectId) {
            if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
            else if (typeof dlg.setAttribute === 'function') dlg.setAttribute('open', 'open');
            render();
            if ((uiState.zoom === 'fit' || uiState.fitAll) && typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(() => render());
            }
          }
        },
        onExternalClose: () => {
          cancelActivePointerSessions();
          uiState.overlay = null;
          refreshProjectsTableBadges();
        },
      });
      if (!res || !res.ok) {
        if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
        else if (typeof dlg.setAttribute === 'function') dlg.setAttribute('open', 'open');
        C.toast(res && res.reason === 'popup-blocked'
          ? 'Popup blocked by browser — allow popups for this page to detach Gantt.'
          : 'Could not detach Gantt window.', 'warning');
        return false;
      }
      mgr.syncTheme();
      render();
      if ((uiState.zoom === 'fit' || uiState.fitAll) && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => render());
      }
      return true;
    } finally {
      isTransferringWindow = false;
    }
  }

  function openSideBySideReference() {
    const mgr = typeof globalThis !== 'undefined' ? globalThis.ppWindowDetach : null;
    if (!mgr || typeof mgr.openSideBySideWindow !== 'function') {
      C.toast('Side-by-side windows are unavailable in this environment.', 'warning');
      return false;
    }
    const S = C.state;
    const projectId = S && S.activeProjectId;
    if (!projectId) return false;
    const dlg = getDialog();
    const project = C.getProject(projectId);
    const buildSnapshotHtml = () => {
      const curBody = (dlg && dlg.querySelector && dlg.querySelector('.pp-gt-shell'))
        ? dlg.querySelector('.pp-gt-shell').outerHTML
        : (dlg ? dlg.innerHTML : '');
      const banner = `<div style="padding:6px 12px;background:#f0fdfa;color:#115e59;border-bottom:1px solid #99f6e4;font-size:11px;font-weight:700;display:flex;justify-content:space-between;align-items:center;"><span>Side-by-Side Reference &mdash; ${project ? `[${project.code}] ${project.name}` : 'Gantt'} (Read-Only Snapshot)</span><span style="opacity:.75;">Close window anytime</span></div>`;
      return `${banner}<div style="pointer-events:none;user-select:text;">${curBody}</div>`;
    };
    const title = `Ref Gantt — ${project ? `[${project.code}] ${project.name}` : 'PulsePlanSecure'}`;
    const res = mgr.openSideBySideWindow({
      key: `gantt_view_${projectId}`,
      title,
      width: 1180,
      height: 780,
      html: buildSnapshotHtml(),
      onRefresh: () => ((C.state && C.state.activeProjectId === projectId) ? buildSnapshotHtml() : undefined),
    });
    if (!res || !res.ok) {
      C.toast(res && res.reason === 'popup-blocked'
        ? 'Popup blocked by browser — allow popups for this page to open a side-by-side window.'
        : 'Could not open side-by-side Gantt window.', 'warning');
      return false;
    }
    mgr.syncTheme();
    C.toast(`Opened side-by-side reference for ${project ? project.code : 'Gantt'}.`, 'success');
    return true;
  }

  async function openProjectGanttModal(projectId, opts = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
      C.toast('Projects or Setup & Data permission is required to open the Gantt schedule.', 'warning');
      return;
    }
    if (!C.isGanttModuleEnabled()) {
      C.toast('The Gantt Schedule module is currently disabled by an Administrator.', 'info');
      return;
    }
    const project = C.getProject(projectId);
    if (!project) return;
    if (typeof ppIsSmallMobileScreen === 'function' && ppIsSmallMobileScreen()) {
      return exportFullPdfDirect(projectId);
    }
    uiState.selectedId = '';
    uiState.selectedIds = new Set();
    uiState.lastSelectedId = '';
    if (uiState._masterAutoFit) {
      uiState._masterAutoFit = false;
      uiState.fitAll = false;
      uiState.zoom = (uiState.prevZoom && uiState.prevZoom !== 'fit') ? uiState.prevZoom : 'week';
      uiState.rowHeight = Number(uiState.prevRowHeight) >= 16 ? uiState.prevRowHeight : 34;
      uiState.customPxPerDay = Number(uiState.prevCustomPxPerDay) || 0;
    }
    if (opts && opts.openFlowchart) {
      uiState.flowchartOpts = {
        ...(uiState.flowchartOpts || {}),
        colorByDept: Boolean(uiState.colorByDept),
        hideCompleted: Boolean(uiState.hideCompleted),
      };
      fcView.focusTaskId = '';
      fcView.fitPending = true;
      uiState.overlay = { type: 'flowchart' };
    } else {
      uiState.overlay = null;
    }
    C.openSession(projectId);
    uiState._userToggledDriving = false;
    syncAutoDrivingForPinnedSchedule();
    const dlg = ensureDialog();
    if (!dlg) return;
    render();
    if (isGanttDetached() && globalThis.ppWindowDetach) {
      globalThis.ppWindowDetach.setTitle('gantt', ganttWindowTitle());
      globalThis.ppWindowDetach.focus('gantt');
    } else if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', 'open');
    }
    await C.initFolder({ allowPrompt: true });
    syncAutoDrivingForPinnedSchedule();
    render();
  }

  async function openMasterGanttModal() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
      C.toast('Projects or Setup & Data permission is required to open the Master Gantt.', 'warning');
      return;
    }
    if (!C.isGanttModuleEnabled()) {
      C.toast('The Gantt Schedule module is currently disabled by an Administrator.', 'info');
      return;
    }
    uiState.selectedId = '';
    uiState.selectedIds = new Set();
    uiState.lastSelectedId = '';
    uiState.overlay = null;
    if (!uiState.fitAll) {
      uiState.prevZoom = uiState.zoom || 'week';
      if (uiState.rowHeight >= 16) uiState.prevRowHeight = uiState.rowHeight;
      uiState.prevCustomPxPerDay = uiState.customPxPerDay || 0;
    }
    uiState.zoom = 'fit';
    uiState.fitAll = true;
    uiState.customPxPerDay = 0;
    uiState._masterAutoFit = true;
    uiState.masterUserExpanded = new Set();
    const built = typeof C.openMasterSession === 'function' ? C.openMasterSession(null) : null;
    uiState.masterCollapsed = new Set(
      ((built && built.doc && Array.isArray(built.doc.tasks)) ? built.doc.tasks : [])
        .filter(t => t && t.collapsed)
        .map(t => t.id)
    );
    const dlg = ensureDialog();
    if (!dlg) return;
    render();
    if (isGanttDetached() && globalThis.ppWindowDetach) {
      globalThis.ppWindowDetach.setTitle('gantt', ganttWindowTitle());
      globalThis.ppWindowDetach.focus('gantt');
    } else if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', 'open');
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (isDialogOpen() && uiState.fitAll) {
          render();
          const curDlg = getDialog();
          if (curDlg) {
            const gp = curDlg.querySelector('#ppGtGridPane');
            const tp = curDlg.querySelector('#ppGtTlPane');
            if (gp) { gp.scrollTop = 0; gp.scrollLeft = 0; }
            if (tp) { tp.scrollTop = 0; tp.scrollLeft = 0; }
          }
        }
      });
    }
    if (typeof C.pollLinkedXmlFiles === 'function') C.pollLinkedXmlFiles({ force: false }).catch(() => {});
    if (typeof C.pollFolderBackground === 'function') {
      C.pollFolderBackground({ force: false, minIntervalMs: 3000 }).then(() => {
        if (isDialogOpen() && typeof C.isMasterActive === 'function' && C.isMasterActive()) {
          const curCache = C.getCache ? C.getCache() : {};
          const userExp = uiState.masterUserExpanded instanceof Set ? uiState.masterUserExpanded : new Set();
          if (!(uiState.masterCollapsed instanceof Set)) uiState.masterCollapsed = new Set();
          Object.keys(curCache || {}).forEach(pid => {
            const rid = `master_proj__${pid}`;
            if (!userExp.has(rid)) uiState.masterCollapsed.add(rid);
          });
          C.refreshMasterSession(uiState.masterCollapsed);
          render();
        }
      }).catch(() => {});
    }
  }

  /* ---------- Host Integration: Projects Table, Folder Sync Bar & Admin Settings Toggle ---------- */
  function refreshProjectsSyncBar() {
    if (typeof document === 'undefined') return;
    const sidecarHost = document.getElementById('ppProjectsSidecarHost');
    const panel = document.getElementById('subtab-projects');
    const mountTarget = sidecarHost || panel;
    const existing = document.getElementById('ppGanttProjectsSyncBar');
    const bannerHost = document.getElementById('ppMasterGanttBannerHost');
    if (!C.isGanttModuleEnabled()) {
      if (existing) existing.remove();
      if (bannerHost) bannerHost.innerHTML = '';
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return;
    }
    if (!mountTarget || typeof mountTarget.insertBefore !== 'function' || typeof C.getFolderSyncSummary !== 'function') return;
    const info = C.getFolderSyncSummary();
    const availCount = ((C.getDb() && C.getDb().projects) || []).filter(p => p && !p.archived && C.getTaskCount(p.id) > 0).length;
    if (bannerHost) {
      const countLbl = availCount > 0 ? ` (${availCount} project schedule${availCount === 1 ? '' : 's'})` : '';
      bannerHost.innerHTML = `<button type="button" id="ppMasterGanttBannerBtn" data-gantt-bar-act="open-master" title="Open Automatic Master Gantt built from all available project Gantts" class="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-xs transition cursor-pointer"><svg class="w-4 h-4 shrink-0" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h10M7 12h12M5 18h8" /></svg><span>Open Automatic Master Gantt${countLbl}</span></button>`;
      if (!bannerHost.__ppMasterWired) {
        bannerHost.__ppMasterWired = true;
        bannerHost.addEventListener('click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('button[data-gantt-bar-act="open-master"]') : null;
          if (btn) openMasterGanttModal().catch(() => {});
        });
      }
    }
    V.injectStyles();
    let bar = existing;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ppGanttProjectsSyncBar';
      bar.className = 'pp-gt-syncbar';
      const pbsBar = document.getElementById('ppPbsProjectsSyncBar');
      if (pbsBar && pbsBar.parentElement === mountTarget && pbsBar.nextSibling) mountTarget.insertBefore(bar, pbsBar.nextSibling);
      else if (sidecarHost) mountTarget.appendChild(bar);
      else mountTarget.insertBefore(bar, mountTarget.firstChild);
    } else if (sidecarHost && bar.parentElement !== sidecarHost) {
      sidecarHost.appendChild(bar);
    }
    let dotColor = '#94a3b8';
    let textHtml = '<strong>Gantt Folder Sync:</strong> Local browser cache';
    let actionsHtml = info.supported ? '<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gantt-bar-act="link">Link Gantt Folder</button>' : '';
    if (info.connected) {
      dotColor = '#10b981';
      textHtml = `<strong>Gantt Auto-Sync:</strong> <span>${V.esc(info.folderName || 'Shared Folder')}</span> <span style="opacity:.72">(syncing automatically)</span>`;
      actionsHtml = '<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gantt-bar-act="sync">Sync Now</button> <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gantt-bar-act="link">Change Folder</button>';
    } else if (info.rememberedName) {
      dotColor = '#f59e0b';
      textHtml = `<strong>Gantt Folder remembered:</strong> <span>${V.esc(info.rememberedName)}</span> <span style="opacity:.78">&mdash; click to resume automatic sync</span>`;
      actionsHtml = '<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gantt-bar-act="reconnect">Reconnect Gantt Folder</button>';
    } else if (info.dbFolderName) {
      dotColor = '#6366f1';
      textHtml = `<strong>Team Gantt Folder:</strong> <span>${V.esc(info.dbFolderName)}</span> <span style="opacity:.78">&mdash; link folder on this device to auto-sync</span>`;
      actionsHtml = '<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gantt-bar-act="link">Link Gantt Folder</button>';
    } else if (!info.supported) {
      textHtml = '<strong>Gantt Schedules:</strong> Local browser cache';
    }
    bar.innerHTML = `<div style="display:flex;align-items:center;gap:.45rem;min-width:0;flex-wrap:wrap"><span class="pp-gt-syncbar-dot" style="background:${dotColor}" aria-hidden="true"></span><span>${textHtml}</span></div><div style="display:flex;align-items:center;gap:.35rem;flex-shrink:0">${actionsHtml}</div>`;
    if (!bar.__ppWired) {
      bar.__ppWired = true;
      bar.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-gantt-bar-act]') : null;
        if (!btn) return;
        const act = btn.getAttribute('data-gantt-bar-act');
        if (act === 'open-master') openMasterGanttModal().catch(() => {});
        else if (act === 'reconnect') C.reconnectFolder().catch(() => {});
        else if (act === 'link') C.linkFolder().catch(() => {});
        else if (act === 'sync') C.pollFolderBackground({ force: true, notify: true }).catch(() => {});
      });
    }
    if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
  }

  function refreshProjectsTableBadges() {
    refreshProjectsSyncBar();
    if (typeof document === 'undefined') return;
    const tbody = document.getElementById('dataProjectsBody');
    if (!tbody || typeof tbody.querySelectorAll !== 'function') return;

    const enabled = C.isGanttModuleEnabled();
    if (!enabled) {
      tbody.querySelectorAll('button[data-pp-gantt-btn]').forEach(b => b.remove());
      C.stopPolling();
      if (isDialogOpen()) close();
      if (typeof globalThis.ppRefreshMspButtons === 'function') globalThis.ppRefreshMspButtons();
      return;
    }

    tbody.querySelectorAll('tr').forEach(tr => {
      const editBtn = tr.querySelector('button[onclick*="openProjectModal("]');
      if (!editBtn) return;
      const m = (editBtn.getAttribute('onclick') || '').match(/openProjectModal\(\s*['"]([^'"]+)['"]\s*\)/);
      if (!m) return;
      const projId = m[1];
      const cell = editBtn.closest('td');
      if (!cell) return;
      const count = C.getTaskCount(projId);
      const isXmlLinked = typeof C.isProjectXmlLinked === 'function' && C.isProjectXmlLinked(projId);
      const isPhone = typeof ppIsSmallMobileScreen === 'function' && ppIsSmallMobileScreen();
      const baseLabel = isPhone
        ? (count > 0 ? `Gantt PDF (${count})` : 'Gantt PDF')
        : (count > 0 ? `Gantt (${count})` : 'Gantt');
      const label = isXmlLinked ? `${baseLabel} · XML` : baseLabel;
      const project = C.getProject(projId);
      let btn = cell.querySelector(`button[data-pp-gantt-btn="${cssEsc(projId)}"]`);
      if (!btn) {
        V.injectStyles();
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pp-gt-trigger';
        btn.setAttribute('data-pp-gantt-btn', projId);
        btn.addEventListener('click', () => openProjectGanttModal(projId));
        const pbsBtn = cell.querySelector(`button[data-pp-pbs-btn="${cssEsc(projId)}"]`);
        if (typeof cell.insertBefore === 'function') {
          if (pbsBtn && pbsBtn.nextSibling) cell.insertBefore(btn, pbsBtn.nextSibling);
          else cell.insertBefore(btn, cell.firstChild);
        }
      }
      btn.title = isPhone
        ? 'Download complete Gantt PDF (read-only on mobile — open on tablet or desktop to edit)'
        : 'Open per-project Microsoft Project-style Gantt schedule (encrypted sidecar)';
      btn.setAttribute('aria-label', `${isPhone ? 'Download complete Gantt PDF' : 'Gantt schedule'} for ${project ? project.name : projId}${count > 0 ? `, ${count} task${count === 1 ? '' : 's'}` : ''}`);
      if (btn.textContent !== label) btn.textContent = label;
    });
    if (typeof globalThis.ppRefreshMspButtons === 'function') globalThis.ppRefreshMspButtons();
  }

  function renderSettingsModuleToggle() {
    if (typeof document === 'undefined') return;
    const mountHost = document.getElementById('setupMountModules');
    const panel = document.getElementById('subtab-settings');
    const targetParent = mountHost || panel;
    if (!targetParent || typeof targetParent.appendChild !== 'function') return;
    let fieldset = document.getElementById('ppOptionalModulesFieldset');
    if (!fieldset) {
      fieldset = document.createElement('fieldset');
      fieldset.id = 'ppOptionalModulesFieldset';
      fieldset.className = 'space-y-3 pt-4 border-t border-slate-200';
      fieldset.innerHTML = '<legend class="text-sm font-bold text-slate-900">Optional Workspace Modules</legend>';
      targetParent.appendChild(fieldset);
    } else if (mountHost && fieldset.parentElement !== mountHost) {
      mountHost.appendChild(fieldset);
    }
    const enabled = C.isGanttModuleEnabled();
    const isAdmin = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
    let card = document.getElementById('ppGanttModuleSettingsCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'ppGanttModuleSettingsCard';
      fieldset.appendChild(card);
    } else if (card.parentElement !== fieldset) {
      fieldset.appendChild(card);
    }
    card.innerHTML = `
      <label class="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs ${isAdmin ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'}">
        <input id="ppGanttEnabledToggle" type="checkbox" class="mt-0.5 rounded" ${enabled ? 'checked' : ''} ${isAdmin ? '' : 'disabled'} />
        <div class="min-w-0 flex-1">
          <div class="font-bold text-slate-800 flex items-center gap-2">
            <span>Per-Project Gantt Schedule Module</span>
            ${isAdmin ? '' : '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">Admin only</span>'}
          </div>
          <p class="text-slate-500 mt-0.5 leading-relaxed">
            Adds MS Project&ndash;inspired Gantt scheduling (predecessors, critical path, XML import, vector PDF export, and encrypted <code>gantt_&lt;CODE&gt;.json</code> sidecars) to <strong>Projects &rarr; Portfolio</strong>. Disabling hides the Gantt UI cleanly without affecting existing Roadmap milestones or the lightweight MSP monitor.
          </p>
        </div>
      </label>`;

    const cb = card.querySelector('#ppGanttEnabledToggle');
    if (cb && isAdmin) {
      cb.addEventListener('change', (ev) => {
        const db = C.getLiveDbRef();
        if (!db) return;
        if (!db.settings || typeof db.settings !== 'object') db.settings = {};
        const nextEnabled = Boolean(ev.target.checked);
        db.settings.ganttEnabled = nextEnabled;
        if (typeof recordChange === 'function') {
          recordChange('Settings', `${nextEnabled ? 'Enabled' : 'Disabled'} Per-Project Gantt Schedule module`);
        }
        if (typeof touchDBAndSave === 'function') touchDBAndSave();
        if (!nextEnabled) {
          C.stopPolling();
          close();
          if (typeof document !== 'undefined') document.getElementById('ppHealthGanttRollupCard')?.remove();
        } else {
          C.tryAutoReconnectFolder({ allowPrompt: false }).catch(() => {});
          if (typeof ui !== 'undefined' && ui && ui.activeTab === 'health' && typeof globalThis.ppRenderHealthGanttRollup === 'function') {
            try { globalThis.ppRenderHealthGanttRollup(); } catch (_e) {}
          }
        }
        refreshProjectsTableBadges();
        if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
        C.toast(nextEnabled ? 'Per-Project Gantt module enabled.' : 'Per-Project Gantt module disabled (existing milestones preserved).', 'info');
      });
    }
  }

  /* ---------- Host Hooks ---------- */
  C.state.hooks.rerender = render;
  C.state.hooks.onStatus = refreshStatus;
  C.state.hooks.onNotify = (msg, tone) => showDialogFeedback(msg, tone);
  C.state.hooks.isDialogOpen = isDialogOpen;
  C.state.hooks.onBadges = refreshProjectsTableBadges;

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('data:rendered', refreshProjectsTableBadges);
    globalThis.ppHooks.on('projects:rendered', refreshProjectsTableBadges);
    globalThis.ppHooks.on('file:loaded', (payload) => {
      refreshProjectsTableBadges();
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
      const defer = Boolean(payload && payload.deferSidecarReconnect);
      if (!locked && !inDemo && !defer && C.isGanttModuleEnabled()) {
        C.pollFolderBackground({ force: true }).catch(() => {});
      }
    });
  }
  if (typeof renderDataTab === 'function') {
    const nativeRenderDataTab = renderDataTab;
    renderDataTab = function (...args) {
      const res = nativeRenderDataTab.apply(this, args);
      if (!globalThis.ppHooks) refreshProjectsTableBadges();
      renderSettingsModuleToggle();
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
      if (!locked && !inDemo && C.isGanttModuleEnabled()) {
        C.pollFolderBackground({ force: false, minIntervalMs: 3000 }).catch(() => {});
      }
      return res;
    };
  }
  if (typeof renderProjectsTab === 'function') {
    const nativeRenderProjectsTab = renderProjectsTab;
    renderProjectsTab = function (...args) {
      const res = nativeRenderProjectsTab.apply(this, args);
      if (!globalThis.ppHooks) refreshProjectsTableBadges();
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
      if (!locked && !inDemo && C.isGanttModuleEnabled()) {
        C.pollFolderBackground({ force: false, minIntervalMs: 3000 }).catch(() => {});
      }
      return res;
    };
  }

  let lastPassphraseSeen = (typeof C.getSessionPassphrase === 'function')
    ? C.getSessionPassphrase()
    : ((typeof ppSyncPassphrase === 'string' && ppSyncPassphrase) ? ppSyncPassphrase : '');
  if (typeof updateSyncEncryptionBadges === 'function') {
    const nativeUpdateEncBadges = updateSyncEncryptionBadges;
    updateSyncEncryptionBadges = function (...args) {
      const res = nativeUpdateEncBadges.apply(this, args);
      if (isDialogOpen()) refreshEncryptionBadge();
      refreshProjectsTableBadges();
      const curPass = (typeof C.getSessionPassphrase === 'function')
        ? C.getSessionPassphrase()
        : ((typeof ppSyncPassphrase === 'string' && ppSyncPassphrase) ? ppSyncPassphrase : '');
      if (curPass && curPass !== lastPassphraseSeen) {
        lastPassphraseSeen = curPass;
        const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
        const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
        if (!locked && !inDemo && C.isGanttModuleEnabled()) {
          C.pollFolderBackground({ force: true }).catch(() => {});
        }
      } else if (!curPass) {
        lastPassphraseSeen = '';
      }
      return res;
    };
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !globalThis.__PP_TEST_MODE__) {
    window.addEventListener('focus', () => {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      if (typeof ui !== 'undefined' && ui && ui.demoMode) return;
      if (!C.isGanttModuleEnabled()) return;
      C.pollFolderBackground({ force: false, minIntervalMs: 2500 }).catch(() => {});
    }, { passive: true });
  }

  if (typeof MANUAL_SECTIONS !== 'undefined' && Array.isArray(MANUAL_SECTIONS)) {
    const wn = MANUAL_SECTIONS.find(s => s && s.id === 'whatsnew');
    if (wn && typeof wn.bodyHtml === 'string' && !wn.bodyHtml.includes('Per-Project Gantt Schedule')) {
      wn.keywords = `${wn.keywords || ''} gantt critical path predecessors xml ms project pdf schedule sidecar`;
      wn.bodyHtml = wn.bodyHtml.replace(
        '</ul>',
        `<li>&bull; <strong>Per-Project Gantt Schedule (MS Project&ndash;Inspired):</strong> Open <strong>Gantt</strong> on any project row in <strong>Projects &rarr; Portfolio</strong> to manage WBS tasks, predecessors (<code>FS/SS/FF/SF</code> + lag), milestones, completed tasks, and live critical path highlighting with timeline drag-to-move/resize, MS Project XML import, vector PDF export, and separate AES-256-GCM encrypted sidecars (<code class="px-1 rounded bg-white font-mono">gantt_&lt;CODE&gt;.json</code>). Synced milestones integrate bidirectionally with Roadmap milestones, and Administrators can toggle the module in <strong>Setup &rarr; Units &amp; Modules</strong>.</li></ul>`
      );
    }
  }

  globalThis.openProjectGanttModal = openProjectGanttModal;
  globalThis.openMasterGanttModal = openMasterGanttModal;
  if (typeof window !== 'undefined') {
    window.ppFlushGanttBeforeLock = () => C.flushBeforeLock();
    window.ppClearGanttMemoryAndStopSync = () => {
      close();
      C.clearMemoryAndStopSync();
      refreshProjectsTableBadges();
      if (typeof document !== 'undefined') document.getElementById('ppHealthGanttRollupCard')?.remove();
    };
    window.ppReencryptAllGanttFilesInFolder = (oldPass, newPass) => C.reencryptAllGanttFilesInFolder(oldPass, newPass);
    window.ppTryAutoReconnectGanttFolder = (opts) => C.tryAutoReconnectFolder(opts);
    window.ppPollGanttFolderNow = (opts) => C.pollFolderBackground(opts);
    window.ppOnProjectCodeRenamedForGantt = (pid, prevCode, nextCode) => C.onProjectCodeRenamed(pid, prevCode, nextCode);
    window.ppResetDemoGanttCache = () => {
      C.state.demoCache = null;
      refreshProjectsTableBadges();
    };
  }

  if (typeof globalThis !== 'undefined' && globalThis.__PP_TEST_MODE__) {
    globalThis.__ppGanttTestApi = {
      cpm: M,
      data: D,
      xml: G.xml,
      pdf: G.pdf,
      flowchart: G.flowchart,
      core: C,
      view: V,
      uiState,
      fitAllGantt,
      openTaskEditorById,
      openMasterGanttModal,
      updateTaskEditComputedPreview,
      isActiveGanttReadOnly,
      syncAutoDrivingForPinnedSchedule,
      collectHealthRows: (db) => (G.health ? G.health.collectGanttHealthRows(db) : []),
      encFormat,
      isGanttModuleEnabled: () => C.isGanttModuleEnabled(),
    };
  }

  G.ui = { open: openProjectGanttModal, openMaster: openMasterGanttModal, close, render, refreshStatus, refreshProjectsTableBadges, renderSettingsModuleToggle, exportFullPdfDirect, getDialog, isDetached: isGanttDetached, toggleDetach: toggleDetachWindow };
  G.activated = true;

  if (!globalThis.__PP_TEST_MODE__) {
    refreshProjectsTableBadges();
    renderSettingsModuleToggle();
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        const mql = window.matchMedia('(max-width: 767px)');
        if (mql && typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', () => refreshProjectsTableBadges());
        }
      } catch (_e) {}
    }
    if (!(typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) && C.isGanttModuleEnabled()) {
      C.tryAutoReconnectFolder({ allowPrompt: false }).catch(() => {});
    }
  }
})();

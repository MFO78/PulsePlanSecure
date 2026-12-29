    /* ============================================================================
     * 10. TOUCH-OPTIMIZED MODALS & FOCUS MANAGEMENT (WCAG 2.2 / MOBILE ERGONOMICS)
     * ============================================================================ */

    let _pendingConfirmCallback = null;
    let _pendingConfirmReject = null;
    let _activeConfirmDialog = null;

    function showModal(innerHtml, maxWidthClass = 'max-w-lg') {
      const overlay = document.getElementById('modalOverlay');
      const card = document.getElementById('modalCard');
      if (!overlay || !card) return;
      if (overlay.classList.contains('hidden')) {
        lastFocusedBeforeModal = document.activeElement;
      }
      card.className = `bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto overscroll-contain mobile-sheet-body sm:pb-0`;
      card.innerHTML = innerHtml;
      overlay.classList.remove('hidden');
      if (typeof overlay.showModal === 'function' && !overlay.open) {
        try { overlay.showModal(); } catch (_e) {}
      }

      // Focus first interactive element inside modal (skip auto-focusing text inputs on coarse touch to avoid sudden keyboard jump)
      setTimeout(() => {
        const isCoarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const selector = isCoarse
          ? 'button[aria-label="Close dialog"], button:not([disabled])'
          : 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])';
        const focusable = card.querySelector(selector);
        if (focusable && typeof focusable.focus === 'function') focusable.focus();
      }, 25);
    }

    function closeModal(force = false) {
      if (force !== true && typeof document !== 'undefined' && document.querySelector && document.querySelector('#ppChangeMyPwForm[data-forced="1"]')) {
        if (typeof showToast === 'function') showToast('Please set your personal password before continuing.', 'warning');
        return;
      }
      const overlay = document.getElementById('modalOverlay');
      const card = document.getElementById('modalCard');
      if (overlay) {
        if (typeof overlay.close === 'function' && overlay.open) {
          try { overlay.close(); } catch (_e) {}
        }
        overlay.classList.add('hidden');
      }
      if (card) card.innerHTML = '';
      if (typeof _weeklyCheckInDrafts !== 'undefined') _weeklyCheckInDrafts = {};
      if (typeof _weeklyCheckInExtraProjs !== 'undefined') _weeklyCheckInExtraProjs = [];
      if (typeof window !== 'undefined' && typeof window.ppOnModalClosed === 'function') {
        try { window.ppOnModalClosed(); } catch (_e) {}
      }

      if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
        try { lastFocusedBeforeModal.focus(); } catch (e) {}
      }
      lastFocusedBeforeModal = null;

      if (pendingAutoReload && ui.autoReloadFromFile && linkedFileHandle && !isSavingToFile) {
        pendingAutoReload = false;
        setTimeout(() => checkExternalFileUpdates(), 120);
      }
    }

    function closeStackedConfirm(accepted = false) {
      const dlg = _activeConfirmDialog || (typeof document !== 'undefined' ? document.getElementById('ppConfirmDialog') : null);
      _activeConfirmDialog = null;
      if (dlg) {
        try {
          if (typeof dlg.close === 'function' && dlg.open) dlg.close();
          else dlg.removeAttribute('open');
        } catch (_e) {}
        try { dlg.remove(); } catch (_e) {}
      }
      if (!accepted) {
        const rej = _pendingConfirmReject;
        _pendingConfirmCallback = null;
        _pendingConfirmReject = null;
        if (typeof rej === 'function') rej();
      }
    }

    function openConfirmModal(title, message, confirmLabel = 'Confirm', onConfirm = null, opts = {}) {
      closeStackedConfirm(false);
      _pendingConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
      _pendingConfirmReject = typeof opts.onCancel === 'function' ? opts.onCancel : null;
      const cancelLabel = opts.cancelLabel || 'Cancel';
      const tone = opts.tone || 'danger';
      const isWarn = tone === 'amber' || tone === 'warning';
      const confirmBtnCls = tone === 'primary'
        ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
        : (isWarn
            ? 'bg-amber-600 hover:bg-amber-700 text-white'
            : 'bg-rose-600 hover:bg-rose-700 text-white');

      const canUseStackedDialog = typeof document !== 'undefined' && document.body && typeof document.createElement === 'function';
      if (canUseStackedDialog) {
        const dlg = document.createElement('dialog');
        dlg.id = 'ppConfirmDialog';
        dlg.className = 'rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl p-0 w-[calc(100%-2rem)] max-w-md';
        dlg.setAttribute('aria-labelledby', 'ppConfirmTitle');
        dlg.innerHTML = `
          <div class="p-5 space-y-4 text-xs">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-start gap-2.5 min-w-0">
                <div class="w-9 h-9 rounded-xl ${tone === 'primary' ? 'bg-indigo-50 text-indigo-600 border-indigo-200' : (isWarn ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-rose-50 text-rose-600 border-rose-200')} border flex items-center justify-center shrink-0">
                  <svg class="w-4.5 h-4.5" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                  </svg>
                </div>
                <div class="min-w-0">
                  <h3 id="ppConfirmTitle" class="text-base font-extrabold text-slate-900 leading-snug">${escapeHtml(title)}</h3>
                  <p class="text-slate-600 leading-relaxed text-xs mt-1 whitespace-pre-line">${escapeHtml(message)}</p>
                </div>
              </div>
              <button type="button" id="ppConfirmCloseX" aria-label="Close confirmation" class="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold leading-none shrink-0 cursor-pointer">&times;</button>
            </div>
            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" id="ppConfirmCancelBtn" class="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold transition cursor-pointer">${escapeHtml(cancelLabel)}</button>
              <button type="button" id="ppConfirmOkBtn" class="px-4 py-2 rounded-xl ${confirmBtnCls} font-semibold transition cursor-pointer">${escapeHtml(confirmLabel)}</button>
            </div>
          </div>`;
        document.body.appendChild(dlg);
        _activeConfirmDialog = dlg;
        dlg.querySelector('#ppConfirmCloseX')?.addEventListener('click', () => closeStackedConfirm(false));
        dlg.querySelector('#ppConfirmCancelBtn')?.addEventListener('click', () => closeStackedConfirm(false));
        dlg.querySelector('#ppConfirmOkBtn')?.addEventListener('click', () => executePendingConfirm());
        dlg.addEventListener('cancel', (ev) => {
          ev.preventDefault();
          closeStackedConfirm(false);
        });
        dlg.addEventListener('click', (ev) => {
          if (ev.target === dlg) closeStackedConfirm(false);
        });
        if (typeof dlg.showModal === 'function') {
          try { dlg.showModal(); } catch (_e) { dlg.setAttribute('open', 'open'); }
        } else {
          dlg.setAttribute('open', 'open');
        }
        setTimeout(() => { dlg.querySelector('#ppConfirmCancelBtn')?.focus(); }, 15);
        return;
      }

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">${escapeHtml(title)}</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          <p class="text-slate-600 leading-relaxed text-sm sm:text-xs">${escapeHtml(message)}</p>
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">${escapeHtml(cancelLabel)}</button>
            <button type="button" onclick="executePendingConfirm()" class="px-4 py-2.5 sm:py-2 rounded-xl ${confirmBtnCls} font-semibold transition">${escapeHtml(confirmLabel)}</button>
          </div>
        </div>`);
    }

    function executePendingConfirm() {
      const cb = _pendingConfirmCallback;
      _pendingConfirmCallback = null;
      _pendingConfirmReject = null;
      if (_activeConfirmDialog || (typeof document !== 'undefined' && document.getElementById('ppConfirmDialog'))) {
        closeStackedConfirm(true);
      } else {
        closeModal();
      }
      if (typeof cb === 'function') cb();
    }

    function ppConfirmAction({ title = 'Confirm Action', message = 'Are you sure?', confirmLabel = 'Delete', cancelLabel = 'Cancel', tone = 'danger' } = {}) {
      if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
        if (typeof globalThis.confirm === 'function') return Promise.resolve(Boolean(globalThis.confirm(message)));
        return Promise.resolve(true);
      }
      return new Promise((resolve) => {
        openConfirmModal(title, message, confirmLabel, () => resolve(true), {
          cancelLabel,
          tone,
          onCancel: () => resolve(false),
        });
      });
    }

    function ppConfirmWithPassword({
      title = 'Confirm Destructive Action',
      message = '',
      confirmLabel = 'Confirm',
      expectedPassword = '',
      requireWord = 'CLEAR',
      verifyFn = null,
    } = {}) {
      if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
        return Promise.resolve(false);
      }
      closeStackedConfirm(false);
      const needsPassword = Boolean(expectedPassword || typeof verifyFn === 'function');
      return new Promise((resolve) => {
        const dlg = document.createElement('dialog');
        dlg.id = 'ppConfirmDialog';
        dlg.className = 'rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl p-0 w-[calc(100%-2rem)] max-w-md';
        dlg.setAttribute('aria-labelledby', 'ppConfirmPwTitle');
        dlg.innerHTML = `
          <form id="ppConfirmPwForm" class="p-5 space-y-4 text-xs" onsubmit="return false;">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h3 id="ppConfirmPwTitle" class="text-base font-extrabold text-rose-700 leading-snug">${escapeHtml(title)}</h3>
                <p class="text-slate-600 leading-relaxed text-xs mt-1 whitespace-pre-line">${escapeHtml(message)}</p>
              </div>
              <button type="button" id="ppConfirmPwCloseX" aria-label="Close confirmation" class="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-lg font-bold leading-none shrink-0 cursor-pointer">&times;</button>
            </div>
            <div class="space-y-1.5">
              <label for="ppConfirmPwInput" class="block font-semibold text-slate-700">
                ${needsPassword ? 'Enter Administrator Password to confirm' : `Type ${escapeHtml(requireWord)} to confirm`}
              </label>
              <div class="flex items-center gap-1.5">
                <input id="ppConfirmPwInput" type="${needsPassword ? 'password' : 'text'}" autocomplete="${needsPassword ? 'current-password' : 'off'}"
                  placeholder="${needsPassword ? 'Administrator password...' : escapeHtml(requireWord)}"
                  class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900" />
                ${needsPassword ? '<button type="button" id="ppConfirmPwEye" class="px-2.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold cursor-pointer shrink-0">Show</button>' : ''}
              </div>
              <div id="ppConfirmPwErr" role="alert" class="hidden rounded-lg px-2.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold"></div>
            </div>
            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" id="ppConfirmPwCancel" class="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" id="ppConfirmPwSubmit" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer">${escapeHtml(confirmLabel)}</button>
            </div>
          </form>`;
        document.body.appendChild(dlg);
        _activeConfirmDialog = dlg;

        const finish = (ok) => {
          _activeConfirmDialog = null;
          try { if (dlg.open && typeof dlg.close === 'function') dlg.close(); } catch (_e) {}
          try { dlg.remove(); } catch (_e) {}
          resolve(Boolean(ok));
        };

        const inp = dlg.querySelector('#ppConfirmPwInput');
        const errEl = dlg.querySelector('#ppConfirmPwErr');
        const eyeBtn = dlg.querySelector('#ppConfirmPwEye');
        eyeBtn?.addEventListener('click', () => {
          if (!inp) return;
          const show = inp.type === 'password';
          inp.type = show ? 'text' : 'password';
          eyeBtn.textContent = show ? 'Hide' : 'Show';
        });
        dlg.querySelector('#ppConfirmPwCloseX')?.addEventListener('click', () => finish(false));
        dlg.querySelector('#ppConfirmPwCancel')?.addEventListener('click', () => finish(false));
        dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); finish(false); });
        dlg.addEventListener('click', (ev) => { if (ev.target === dlg) finish(false); });
        dlg.querySelector('#ppConfirmPwForm')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const rawVal = inp?.value || '';
          const val = needsPassword ? rawVal : rawVal.trim();
          if (needsPassword) {
            let valid = false;
            try {
              valid = typeof verifyFn === 'function' ? Boolean(await verifyFn(val)) : (val === expectedPassword);
            } catch (_e) { valid = false; }
            if (!valid) {
              if (errEl) {
                errEl.textContent = 'Incorrect password. Action cancelled.';
                errEl.classList.remove('hidden');
              }
              inp?.select();
              inp?.focus();
              return;
            }
            finish(true);
            return;
          }
          if (val.toUpperCase() !== String(requireWord || 'CLEAR').toUpperCase()) {
            if (errEl) {
              errEl.textContent = `Please type ${requireWord} to confirm.`;
              errEl.classList.remove('hidden');
            }
            inp?.focus();
            return;
          }
          finish(true);
        });

        if (typeof dlg.showModal === 'function') {
          try { dlg.showModal(); } catch (_e) { dlg.setAttribute('open', 'open'); }
        } else {
          dlg.setAttribute('open', 'open');
        }
        setTimeout(() => inp?.focus(), 20);
      });
    }

    function openSyncConflictModal(extMeta, diskLastModified, diskDB = null, conflicts = []) {
      const who = escapeHtml(extMeta?.lastModifiedBy || 'a teammate');
      const rev = escapeHtml(String(extMeta?.revision || '?'));
      const when = diskLastModified ? new Date(diskLastModified).toLocaleTimeString() : 'just now';
      const fname = escapeHtml(linkedFileHandle?.name || 'shared database');
      const hasAccessConflict = Array.isArray(conflicts) && conflicts.some(c => c && String(c.section || '').startsWith('accessControl'));
      const isAdminUser = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
      const blockOverwrite = hasAccessConflict && !isAdminUser;

      let diffPreviewHtml = '';
      if (diskDB && liveDB && typeof computeSnapshotDiff === 'function') {
        try {
          const deptMap = new Map();
          [...(diskDB.departments || []), ...(liveDB.departments || [])].forEach(d => deptMap.set(d.id, d));
          const projMap = new Map();
          [...(diskDB.projects || []), ...(liveDB.projects || [])].forEach(p => projMap.set(p.id, p));
          const mergedDB = { ...liveDB, departments: [...deptMap.values()], projects: [...projMap.values()] };
          const allWkKeys = new Set();
          [diskDB.allocations, liveDB.allocations].forEach(m => {
            Object.keys(m || {}).forEach(k => {
              const wk = k.split('::')[2];
              if (wk && /^\d{4}-W\d{2}$/.test(wk)) allWkKeys.add(wk);
            });
          });
          [diskDB.capacityOverrides, liveDB.capacityOverrides].forEach(m => {
            Object.keys(m || {}).forEach(k => {
              const wk = k.split('::')[1];
              if (wk && /^\d{4}-W\d{2}$/.test(wk)) allWkKeys.add(wk);
            });
          });
          const diffPeriods = allWkKeys.size > 0
            ? [...allWkKeys].sort().slice(0, 52)
            : getVisiblePeriods();
          const diffTimeUnit = allWkKeys.size > 0 ? 'week' : ui.timeUnit;
          const stateDisk = { label: `Disk (Rev ${rev})`, allocations: diskDB.allocations || {}, capacityOverrides: diskDB.capacityOverrides || {}, milestones: diskDB.milestones || [], comments: diskDB.comments || {} };
          const stateMine = { label: 'Your Local Plan', allocations: liveDB.allocations || {}, capacityOverrides: liveDB.capacityOverrides || {}, milestones: liveDB.milestones || [], comments: liveDB.comments || {} };
          const diff = computeSnapshotDiff(mergedDB, stateDisk, stateMine, diffPeriods, diffTimeUnit, ui.manpowerUnit);
          const changedMs = diff.milestones.filter(m => m.hasChange);
          const topCells = diff.cellChanges.slice(0, 6);
          const totalDiffItems = diff.cellChanges.length + diff.capChanges.length + changedMs.length;

          diffPreviewHtml = `
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="font-bold text-slate-800">Visual Diff (Disk Rev ${rev} &rarr; Your Local Edits)</div>
                <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">${diff.cellChanges.length} cell${diff.cellChanges.length === 1 ? '' : 's'}</span>
                  <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">${diff.capChanges.length} cap</span>
                  <span class="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">${changedMs.length} milestone${changedMs.length === 1 ? '' : 's'}</span>
                </div>
              </div>
              ${totalDiffItems === 0
                ? '<div class="text-[11px] text-slate-500">Metadata or settings differ; no allocation, capacity, or milestone deltas detected.</div>'
                : `<div class="space-y-1 max-h-36 overflow-y-auto text-[11px]">
                     ${topCells.map(c => `
                       <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-slate-200/80">
                         <span class="truncate font-semibold text-slate-800">${escapeHtml(c.dept.code)} &rarr; [${escapeHtml(c.proj.code)}] <span class="font-mono text-slate-500">${escapeHtml(c.periodKey)}</span></span>
                         <span class="font-mono font-bold shrink-0 tabular-nums">${formatValue(c.valA, diff.unit, false)} &rarr; <span class="${c.delta > 0 ? 'text-rose-600' : 'text-emerald-600'}">${formatValue(c.valB, diff.unit)}</span></span>
                       </div>`).join('')}
                     ${diff.cellChanges.length > 6 ? `<div class="text-[10px] text-slate-400 pl-1">+ ${diff.cellChanges.length - 6} more allocation difference(s)</div>` : ''}
                     ${diff.capChanges.slice(0, 3).map(cp => `
                       <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-sky-50/70 border border-sky-200 text-sky-900">
                         <span class="truncate font-semibold">Cap: ${escapeHtml(cp.dept.code)} (${escapeHtml(cp.periodKey)})</span>
                         <span class="font-mono font-bold shrink-0 tabular-nums">${formatValue(cp.capA, diff.unit, false)} &rarr; ${formatValue(cp.capB, diff.unit)}</span>
                       </div>`).join('')}
                     ${changedMs.slice(0, 3).map(m => `
                       <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-violet-50/70 border border-violet-200 text-violet-900">
                         <span class="truncate font-semibold">&#9670; ${escapeHtml(m.title)}</span>
                         <span class="font-mono font-bold shrink-0">${escapeHtml(m.dateA || '—')} &rarr; ${escapeHtml(m.dateB || 'removed')}</span>
                       </div>`).join('')}
                   </div>`}
            </div>`;
        } catch (diffErr) {}
      }

      const isSameUserOtherTab = Boolean(extMeta && extMeta.lastModifiedBy && ui.userName && String(extMeta.lastModifiedBy).trim().toLowerCase() === String(ui.userName).trim().toLowerCase());
      const sourceSubtitle = isSameUserOtherTab
        ? 'Another tab or device signed in with your name modified the same cell(s).'
        : 'Auto-save was paused because the same cell(s) were edited elsewhere.';
      const reloadLabel = isSameUserOtherTab
        ? 'Reload Disk Version (Recommended)'
        : 'Reload Teammate&rsquo;s Version (Recommended)';

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 id="modalTitle" class="text-base font-bold text-rose-700">Sync Conflict Detected</h2>
              <p class="text-[11px] text-slate-500 mt-0.5">${sourceSubtitle}</p>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>

          <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 leading-relaxed space-y-1">
            <div><strong>${who}</strong> updated <code class="px-1 rounded bg-white/70 font-mono break-all">${fname}</code> at <strong>${escapeHtml(when)}</strong> (Rev ${rev}) while you had conflicting local changes on the same cell(s).</div>
            <div class="text-[11px]">Non-overlapping edits are auto-merged automatically. Review the remaining collision below:</div>
          </div>

          ${diffPreviewHtml}

          <div class="grid grid-cols-1 gap-2">
            <button type="button" onclick="closeModal(); reloadFromLinkedFile();"
              class="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs text-left flex items-center justify-between gap-2 transition">
              <span>${reloadLabel}</span>
              <span class="text-[10px] opacity-80 shrink-0">Discard my unsaved edit</span>
            </button>
            ${blockOverwrite ? `
              <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                An Administrator updated team user permissions on disk. Reload the disk version to apply those access changes safely.
              </div>` : `
            <button type="button" onclick="forceOverwriteLinkedFile()"
              class="w-full px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs text-left flex items-center justify-between gap-2 transition">
              <span>Keep Mine &amp; Overwrite Shared File</span>
              <span class="text-[10px] shrink-0">Replace Rev ${rev}</span>
            </button>`}
            <button type="button" onclick="downloadJsonBackup()"
              class="w-full px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs text-left flex items-center justify-between gap-2 transition">
              <span>Download Backup of My Local Plan (.json)</span>
              <span class="text-[10px] text-slate-400 shrink-0">Safe copy first</span>
            </button>
          </div>
        </div>`, 'max-w-xl');
    }

    /* ---------- Mod 4: Quick 3-Level FTE Threshold Tuner Modal ---------- */

    function ppGuardModalAction(checkFn, deniedMsg) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
      const canTab = (t) => typeof ppCanAccessTab !== 'function' || ppCanAccessTab(t);
      const isWo = typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser();
      if (!checkFn(canTab, isWo)) {
        if (deniedMsg && typeof showToast === 'function') showToast(deniedMsg, 'warning');
        return false;
      }
      return true;
    }

    function openFte3TuneModal() {
      if (!ppGuardModalAction((canTab, isWo) => canTab('data') || (canTab('matrix') && !isWo), 'Threshold tuning is restricted for your account.')) return;
      const cfg = getFte3Settings(getActiveDB());
      const isAbs = cfg.basis === 'absoluteFte';
      const isSolid = cfg.style === 'solid';
      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <div>
              <h2 id="modalTitle" class="text-base font-bold text-slate-900">Tune 3-Level Demand Thresholds</h2>
              <p class="text-[11px] text-slate-500">Highlight the most demanding projects with Green / Yellow / Red tiers.</p>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mFte3Basis" class="block font-semibold text-slate-700 mb-1">Evaluation Basis</label>
              <select id="mFte3Basis" onchange="document.getElementById('mFte3PctRow').classList.toggle('hidden', this.value==='absoluteFte'); document.getElementById('mFte3AbsRow').classList.toggle('hidden', this.value!=='absoluteFte');"
                class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold">
                <option value="capacityPct" ${!isAbs ? 'selected' : ''}>% of Dept Capacity</option>
                <option value="absoluteFte" ${isAbs ? 'selected' : ''}>Absolute Headcount FTE</option>
              </select>
            </div>
            <div>
              <label for="mFte3Style" class="block font-semibold text-slate-700 mb-1">Card Surface Style</label>
              <select id="mFte3Style" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold">
                <option value="glass" ${!isSolid ? 'selected' : ''}>Translucent Glass</option>
                <option value="solid" ${isSolid ? 'selected' : ''}>Classic Solid</option>
              </select>
            </div>
          </div>

          <div id="mFte3PctRow" class="${isAbs ? 'hidden' : ''} grid grid-cols-2 gap-3">
            <div>
              <label for="mFte3YellowPct" class="block font-semibold text-slate-700 mb-1">&#9650; Yellow Cutoff (% Cap)</label>
              <div class="flex items-center gap-1">
                <button type="button" aria-label="Decrease yellow cutoff" onclick="stepNumericInput('mFte3YellowPct', -5, 5, 95, 0)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">&minus;</button>
                <input id="mFte3YellowPct" type="number" inputmode="numeric" min="5" max="95" step="5" value="${cfg.yellowPct}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
                <button type="button" aria-label="Increase yellow cutoff" onclick="stepNumericInput('mFte3YellowPct', 5, 5, 95, 0)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">+</button>
              </div>
            </div>
            <div>
              <label for="mFte3RedPct" class="block font-semibold text-slate-700 mb-1">&#8252; Red Cutoff (% Cap)</label>
              <div class="flex items-center gap-1">
                <button type="button" aria-label="Decrease red cutoff" onclick="stepNumericInput('mFte3RedPct', -5, 10, 150, 0)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">&minus;</button>
                <input id="mFte3RedPct" type="number" inputmode="numeric" min="10" max="150" step="5" value="${cfg.redPct}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
                <button type="button" aria-label="Increase red cutoff" onclick="stepNumericInput('mFte3RedPct', 5, 10, 150, 0)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">+</button>
              </div>
            </div>
          </div>

          <div id="mFte3AbsRow" class="${isAbs ? '' : 'hidden'} grid grid-cols-2 gap-3">
            <div>
              <label for="mFte3YellowFte" class="block font-semibold text-slate-700 mb-1">&#9650; Yellow Cutoff (FTE)</label>
              <div class="flex items-center gap-1">
                <button type="button" aria-label="Decrease yellow FTE" onclick="stepNumericInput('mFte3YellowFte', -0.25, 0.25, 50, 2)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">&minus;</button>
                <input id="mFte3YellowFte" type="number" inputmode="decimal" min="0.25" max="50" step="0.25" value="${cfg.yellowFte}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
                <button type="button" aria-label="Increase yellow FTE" onclick="stepNumericInput('mFte3YellowFte', 0.25, 0.25, 50, 2)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">+</button>
              </div>
            </div>
            <div>
              <label for="mFte3RedFte" class="block font-semibold text-slate-700 mb-1">&#8252; Red Cutoff (FTE)</label>
              <div class="flex items-center gap-1">
                <button type="button" aria-label="Decrease red FTE" onclick="stepNumericInput('mFte3RedFte', -0.25, 0.5, 100, 2)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">&minus;</button>
                <input id="mFte3RedFte" type="number" inputmode="decimal" min="0.5" max="100" step="0.25" value="${cfg.redFte}" class="w-full px-2 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
                <button type="button" aria-label="Increase red FTE" onclick="stepNumericInput('mFte3RedFte', 0.25, 0.5, 100, 2)" class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 font-bold shrink-0">+</button>
              </div>
            </div>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3 text-[11px] font-semibold">
            <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded text-white" style="background:#15803d">&#9679; Green</span> Low</span>
            <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded text-slate-900" style="background:#facc15">&#9650; Yellow</span> Moderate</span>
            <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded text-white" style="background:#dc2626">&#8252; Red</span> High Demand</span>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
            <button type="button" onclick="saveFte3TuneModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Apply Thresholds</button>
          </div>
        </div>`, 'max-w-md');
    }

    function saveFte3TuneModal() {
      if (!ppGuardModalAction((canTab, isWo) => canTab('data') || (canTab('matrix') && !isWo), 'Threshold tuning is restricted for your account.')) return;
      const db = getActiveDB();
      const basis = document.getElementById('mFte3Basis').value === 'absoluteFte' ? 'absoluteFte' : 'capacityPct';
      const styleEl = document.getElementById('mFte3Style');
      const style = (styleEl ? styleEl.value : getFte3Settings(db).style) === 'solid' ? 'solid' : 'glass';
      const yellowPct = Math.max(5, Math.min(95, parseInt(document.getElementById('mFte3YellowPct').value, 10) || 25));
      const redPct = Math.max(yellowPct + 5, Math.min(150, parseInt(document.getElementById('mFte3RedPct').value, 10) || 50));
      const yellowFte = Math.max(0.25, Math.min(50, parseFloat(document.getElementById('mFte3YellowFte').value) || 1.0));
      const redFte = Math.max(yellowFte + 0.25, Math.min(100, parseFloat(document.getElementById('mFte3RedFte').value) || 2.5));
      db.settings.fte3Scheme = { basis, yellowPct, redPct, yellowFte, redFte, style };
      recordChange('Settings', `Updated 3-Level FTE demand thresholds (${basis === 'absoluteFte' ? `${yellowFte}/${redFte} FTE` : `${yellowPct}%/${redPct}%`}, ${style})`);
      closeModal();
      renderAll();
      showToast('3-Level demand thresholds updated', 'success');
    }

    /* ---------- Active User Display & Switcher Modal ---------- */

    function getSuggestedTeamUsers() {
      const db = getActiveDB();
      const hidden = new Set((ui.removedUsers || []).map(u => String(u || '').trim().toLowerCase()).filter(Boolean));
      const seen = new Map();
      const addName = (n, allowHidden = false) => {
        const clean = String(n || '').trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (!allowHidden && hidden.has(key)) return;
        if (!seen.has(key)) seen.set(key, clean);
      };
      addName(ui.userName, true);
      (ui.recentUsers || []).forEach(u => addName(u));
      (db.departments || []).forEach(d => addName(d.manager));
      (db.projects || []).forEach(p => { addName(p.owner); addName(p.techLead); });
      (db.changeLog || []).slice(0, 30).forEach(l => addName(l.user));
      (db.snapshots || []).forEach(s => addName(s.createdBy));
      return [...seen.values()];
    }

    function setActiveUserName(newName, shouldRender = true) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const clean = String(newName || '').trim() || 'Project Mgr';
      const key = clean.toLowerCase();
      ui.userName = clean;
      if (Array.isArray(ui.removedUsers)) {
        ui.removedUsers = ui.removedUsers.filter(u => String(u || '').trim().toLowerCase() !== key);
      }
      const list = Array.isArray(ui.recentUsers) ? ui.recentUsers.filter(u => u.toLowerCase() !== key) : [];
      list.unshift(clean);
      ui.recentUsers = list.slice(0, 10);
      persistUIPrefs();
      if (shouldRender) renderAll();
    }

    function removeQuickUser(name) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();

      if (!Array.isArray(ui.removedUsers)) ui.removedUsers = [];
      if (!ui.removedUsers.some(u => String(u || '').trim().toLowerCase() === key)) {
        ui.removedUsers.push(clean);
      }
      ui.recentUsers = (Array.isArray(ui.recentUsers) ? ui.recentUsers : []).filter(
        u => String(u || '').trim().toLowerCase() !== key
      );

      // If removing the currently active user, fall back to the next remaining suggested user (or Project Mgr)
      if ((ui.userName || '').trim().toLowerCase() === key) {
        const prevName = ui.userName;
        ui.userName = '';
        const remaining = getSuggestedTeamUsers();
        ui.userName = remaining[0] || (key === 'project mgr' ? prevName : 'Project Mgr');
      }

      persistUIPrefs();
      renderAll();
      openUserSwitcherModal();
      showToast(`Removed "${clean}" from users`, 'info');
    }

    function confirmRemoveQuickUser(name) {
      const clean = String(name || '').trim();
      if (!clean) return;
      openConfirmModal(
        'Remove Quick-Switch User',
        `Remove "${clean}" from your Quick Switch list? You can restore removed users later.`,
        'Remove User',
        () => removeQuickUser(clean)
      );
    }

    function restoreRemovedUsers() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      ui.removedUsers = [];
      persistUIPrefs();
      openUserSwitcherModal();
      showToast('Restored removed users', 'info');
    }

    function openUserSwitcherModal() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const current = (ui.userName || 'Project Mgr').trim();
      const suggestions = getSuggestedTeamUsers();
      const removedCount = Array.isArray(ui.removedUsers) ? ui.removedUsers.length : 0;

      const chipsHtml = suggestions.map(name => {
        const isCur = name.toLowerCase() === current.toLowerCase();
        const canRemove = suggestions.length > 1 || name.toLowerCase() !== 'project mgr';
        return `
          <div class="inline-flex items-center rounded-xl border text-xs font-semibold transition overflow-hidden ${isCur ? 'border-indigo-400 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-slate-50 text-slate-700'}">
            <button type="button" data-user-name="${escapeHtml(name)}" onclick="selectQuickUser(this.dataset.userName)"
              class="inline-flex items-center gap-1.5 pl-2.5 ${canRemove ? 'pr-1.5' : 'pr-3'} py-1.5 hover:bg-slate-100 transition cursor-pointer">
              <span class="w-5 h-5 rounded-md ${isCur ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700'} text-[9px] font-extrabold flex items-center justify-center shrink-0">${escapeHtml(getUserInitials(name))}</span>
              <span>${escapeHtml(name)}</span>
            </button>
            ${canRemove ? `<button type="button" data-user-name="${escapeHtml(name)}" onclick="confirmRemoveQuickUser(this.dataset.userName)"
              title="Remove ${escapeHtml(name)}" aria-label="Remove user ${escapeHtml(name)}"
              class="px-2 py-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 font-bold leading-none transition cursor-pointer">&times;</button>` : ''}
          </div>`;
      }).join('');

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <span class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 font-extrabold text-xs flex items-center justify-center">${escapeHtml(getUserInitials(current))}</span>
              <div>
                <h2 id="modalTitle" class="text-base font-bold text-slate-900">Active User</h2>
                <p class="text-[11px] text-slate-500">Shown in Change Log, Snapshots &amp; Sync metadata</p>
              </div>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>

          <form onsubmit="event.preventDefault(); saveUserSwitcherModal();" class="space-y-3">
            <div>
              <label for="mUserNameInput" class="block font-semibold text-slate-700 mb-1">Switch or Enter User Name / Role</label>
              <input id="mUserNameInput" type="text" value="${escapeHtml(current)}" placeholder="e.g., Alex (PM)"
                class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30" />
            </div>

            ${suggestions.length > 0 || removedCount > 0 ? `
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Quick Switch</div>
                  ${removedCount > 0 ? `<button type="button" onclick="restoreRemovedUsers()" class="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer">Restore ${removedCount} removed</button>` : ''}
                </div>
                <div class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">${chipsHtml}</div>
              </div>` : ''}

            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">Cancel</button>
              <button type="submit" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Switch User</button>
            </div>
          </form>
        </div>`, 'max-w-md');
    }

    function selectQuickUser(name) {
      setActiveUserName(name, true);
      closeModal();
      showToast(`Switched user to ${ui.userName}`, 'success');
    }

    function saveUserSwitcherModal() {
      const val = (document.getElementById('mUserNameInput')?.value || '').trim();
      if (!val) { showToast('Please enter a user name.', 'warning'); return; }
      setActiveUserName(val, true);
      closeModal();
      showToast(`Switched user to ${ui.userName}`, 'success');
    }

    /* ---------- Cell Detail & Project Comments Modal ---------- */

    function openCellDetailModal(rowId, periodKey) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      if (typeof ppAutoRolloverAllocationTasks === 'function') ppAutoRolloverAllocationTasks(db);
      const isDeptAxis = ui.axis === 'department';
      const primaryRow = isDeptAxis
        ? db.departments.find(d => d.id === rowId)
        : db.projects.find(p => p.id === rowId);
      if (!primaryRow) return;

      const isPastRO = typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, ui.timeUnit);
      const hdr = formatPeriodHeader(periodKey, ui.timeUnit);
      const secondaryList = isDeptAxis ? getSortedProjects(db) : getSortedDepartments(db);
      const warnT = db.settings.warnThreshold || 85;
      const overT = db.settings.overThreshold || 100;

      let summaryBadgeHtml = '';
      let isOverallocatedSlot = false;
      if (isDeptAxis) {
        const cap = getDeptCapacityForPeriod(rowId, periodKey, ui.timeUnit, db).avgFte;
        const alloc = getDeptTotalAllocatedFte(rowId, periodKey, ui.timeUnit, db);
        const pct = cap > 0 ? Math.round((alloc / cap) * 100) : (alloc > 0 ? 999 : 0);
        isOverallocatedSlot = pct > overT;
        const badgeCls = pct > overT ? 'bg-rose-100 text-rose-700' : pct >= warnT ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800';
        summaryBadgeHtml = `<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold ${badgeCls}">${formatValue(fteToDisplayValue(alloc, periodKey, ui.timeUnit))} / ${formatValue(fteToDisplayValue(cap, periodKey, ui.timeUnit))} (${pct > 990 ? '&infin;' : pct + '%'})</span>`;
      } else if (isNonFteProject(primaryRow)) {
        summaryBadgeHtml = `<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">Admin &middot; Non-FTE (Issues &amp; Meetings)</span>`;
      } else {
        const tot = getProjTotalAllocatedFte(rowId, periodKey, ui.timeUnit, db);
        summaryBadgeHtml = `<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700">Total Effort: ${formatValue(fteToDisplayValue(tot, periodKey, ui.timeUnit))}</span>`;
      }

      const activeItems = [];
      const unusedItems = [];
      let cellTasksActive = 0, cellTasksDone = 0, cellTasksRolled = 0, cellTasksAging = 0, cellTasksMissed = 0;
      secondaryList.forEach(item => {
        const deptId = isDeptAxis ? rowId : item.id;
        const projId = isDeptAxis ? item.id : rowId;
        const pairProj = isDeptAxis ? item : primaryRow;
        const alloc = getAllocationForPeriod(deptId, projId, periodKey, ui.timeUnit, db.allocations);
        const cmt = getCellProjectComments(deptId, projId, periodKey, ui.timeUnit, db);
        const cellTasks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, projId, periodKey, ui.timeUnit, db) : [];
        cellTasks.forEach(t => {
          if (t.isMissedTrace) {
            cellTasksActive++;
            cellTasksMissed++;
            return;
          }
          if (t.dropped) return;
          cellTasksActive++;
          if (t.done) cellTasksDone++;
          else if ((t.rollCount || 0) > 0) {
            cellTasksRolled++;
            if ((t.rollCount || 0) >= 2) cellTasksAging++;
          }
        });
        if (alloc.hasData || cmt.hasAny || cellTasks.length > 0 || (isNonFteProject(pairProj) && Boolean(cmt.monthNote))) {
          activeItems.push({ item, deptId, projId, alloc, cmt, cellTasks });
        } else {
          unusedItems.push(item);
        }
      });

      const cellTaskBadgeHtml = cellTasksActive > 0
        ? (() => {
            const pct = Math.round((cellTasksDone / cellTasksActive) * 100);
            const cls = pct >= 80 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : (pct >= 50 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200');
            const rollHtml = cellTasksRolled > 0
              ? ` <span class="pp-task-roll ${cellTasksAging > 0 ? 'pp-task-roll-2' : 'pp-task-roll-1'}">&#8635;${cellTasksRolled}</span>`
              : '';
            const missedHtml = cellTasksMissed > 0
              ? ` <span class="pp-task-missed-badge" title="${cellTasksMissed} unperformed task(s) rolled forward">&#8618;${cellTasksMissed} missed</span>`
              : '';
            return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border ${cls}" title="Weekly tasks in this cell: ${cellTasksDone}/${cellTasksActive} completed (${pct}%)${cellTasksMissed > 0 ? `, ${cellTasksMissed} missed` : ''}">&#9745; ${cellTasksDone}/${cellTasksActive} tasks (${pct}%)${rollHtml}${missedHtml}</span>`;
          })()
        : '';

      const buildCommentCardHtml = (item, deptId, projId, alloc, cmt, cellTasks) => {
        const pairProj = isDeptAxis ? item : primaryRow;
        const isAdminPair = isNonFteProject(pairProj);
        const valStr = alloc && alloc.hasData
          ? formatValue(fteToDisplayValue(alloc.avgFte, periodKey, ui.timeUnit))
          : '0 ' + unitShortLabel();
        const fmtNote = (txt) => (typeof ppFormatRoadmapNoteHtml === 'function')
          ? ppFormatRoadmapNoteHtml(txt, 'inline')
          : escapeHtml(txt);
        const weekNotesHtml = (cmt && cmt.weekEntries && cmt.weekEntries.length > 0)
          ? `<div class="mt-1.5 p-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px] text-indigo-900 space-y-1">
               <div class="font-bold text-[10px] uppercase tracking-wider text-indigo-700">Weekly Notes inside ${escapeHtml(hdr.title)}:</div>
               ${cmt.weekEntries.map(we => `<div><span class="font-mono font-bold">${escapeHtml(we.weekShort)}:</span> ${fmtNote(we.text)}</div>`).join('')}
             </div>`
          : '';
        const monthNoteRefHtml = (cmt && cmt.monthNote)
          ? `<div class="mt-1 text-[11px] text-slate-500 italic">Month note (${escapeHtml(getWeekOwningMonth(periodKey))}): ${fmtNote(cmt.monthNote)}</div>`
          : '';
        const tasksHtml = typeof ppRenderInlineCellTasksHtml === 'function'
          ? ppRenderInlineCellTasksHtml(deptId, projId, periodKey, cellTasks || [], null, Boolean(ui.presentMode || isPastRO), false)
          : '';
        const rightControlsHtml = isAdminPair
          ? `<div class="flex items-center gap-1.5 shrink-0">
               <span class="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold uppercase">Admin &middot; Non-FTE</span>
               <button type="button" onclick="openAllocationModal('${deptId}', '${projId}', '${periodKey}')"
                 class="px-2.5 py-1.5 sm:px-2 sm:py-0.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 text-[11px] font-semibold transition">${isPastRO ? 'View' : 'Edit'}</button>
             </div>`
          : (isPastRO
            ? `<div class="flex items-center gap-1.5 shrink-0">
                 <span class="text-xs font-bold text-slate-700 tabular-nums px-2 py-0.5 rounded-lg border border-slate-200 bg-white">${valStr}</span>
                 <button type="button" onclick="openAllocationModal('${deptId}', '${projId}', '${periodKey}')"
                   class="px-2.5 py-1.5 sm:px-2 sm:py-0.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 text-[11px] font-semibold transition">View</button>
               </div>`
            : `<div class="flex items-center gap-1.5 shrink-0">
                 <div class="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                   <button type="button" aria-label="Decrease ${escapeHtml(item.name)} allocation" onclick="stepAllocationInCellModal('${rowId}', '${deptId}', '${projId}', '${periodKey}', -1)" title="Decrease allocation"
                     class="px-2.5 py-1.5 sm:px-2 sm:py-0.5 hover:bg-rose-50 hover:text-rose-700 text-slate-700 font-bold transition">&minus;</button>
                   <span class="text-xs font-bold text-slate-800 tabular-nums px-2 border-x border-slate-200">${valStr}</span>
                   <button type="button" aria-label="Increase ${escapeHtml(item.name)} allocation" onclick="stepAllocationInCellModal('${rowId}', '${deptId}', '${projId}', '${periodKey}', 1)" title="Increase allocation"
                     class="px-2.5 py-1.5 sm:px-2 sm:py-0.5 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 font-bold transition">+</button>
                 </div>
                 <button type="button" onclick="openAllocationModal('${deptId}', '${projId}', '${periodKey}')"
                   class="px-2.5 py-1.5 sm:px-2 sm:py-0.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 text-[11px] font-semibold transition">Edit</button>
               </div>`);
        const placeholderTxt = isAdminPair
          ? `Log expected departmental issues or meetings for ${escapeHtml(hdr.title)}... (start a line with "- " for bullets)`
          : `Add comments for [${escapeHtml(item.code)}] in ${escapeHtml(hdr.title)}... (start a line with "- " for bullets)`;

        return `
          <div class="group/pill ${isAdminPair ? 'admin-hashed-card' : 'accent-card border border-slate-200 bg-slate-50/70'} p-3 rounded-xl space-y-2" style="${isAdminPair ? `--admin-accent:${item.color}; --accent-w:4px;` : `--accent-color:${item.color}; --accent-w:4px; border-left: 4px solid ${item.color};`}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">${escapeHtml(item.code)}</span>
                <span class="font-bold text-xs text-slate-900 truncate">${escapeHtml(item.name)}</span>
              </div>
              ${rightControlsHtml}
            </div>
            <textarea rows="3"
              data-bullet-notes="true"
              aria-label="Comments for ${escapeHtml(item.name)} in ${escapeHtml(hdr.title)}"
              data-comment-dept="${deptId}" data-comment-proj="${projId}"
              ${isPastRO ? 'disabled readonly' : ''}
              placeholder="${isPastRO ? 'No comments recorded (read-only)' : placeholderTxt}"
              class="cell-comment-input w-full px-3 py-2 rounded-xl border border-slate-200 ${isPastRO ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white text-slate-800'} text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/30">${escapeHtml(cmt ? cmt.direct : '')}</textarea>
            ${weekNotesHtml}
            ${monthNoteRefHtml}
            ${tasksHtml}
          </div>`;
      };

      const cardsHtml = activeItems.length > 0
        ? activeItems.map(x => buildCommentCardHtml(x.item, x.deptId, x.projId, x.alloc, x.cmt, x.cellTasks)).join('')
        : `<div id="cellCommentsEmptyState" class="p-4 rounded-xl border border-dashed border-slate-300 text-center text-slate-500 text-xs">
             No projects allocated in this cell yet. Click <strong>+ Allocate</strong> below or pick a ${isDeptAxis ? 'project' : 'department'} to add comments.
           </div>`;

      const addMoreDropdownHtml = (!isPastRO && unusedItems.length > 0)
        ? `<div class="flex items-center gap-2 pt-1">
             <label for="cellAddCommentItemSelect" class="sr-only">Choose item to add comment box</label>
             <select id="cellAddCommentItemSelect" class="flex-1 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium">
               <option value="">+ Add comments for another ${isDeptAxis ? 'project' : 'department'}...</option>
               ${unusedItems.map(it => `<option value="${escapeHtml(it.id)}">${escapeHtml(isDeptAxis ? formatProjectOptionLabel(it) : `${it.name} [${it.code}]`)}</option>`).join('')}
             </select>
             <button type="button" onclick="addProjectCommentRowInModal('${rowId}', '${periodKey}')"
               class="px-3 py-2 sm:py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition shrink-0">Add Box</button>
           </div>`
        : '';

      showModal(`
        <div id="cellDetailModalRoot" data-cell-row-id="${escapeHtml(rowId)}" data-cell-period-key="${escapeHtml(periodKey)}" class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-start justify-between gap-3">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="w-3 h-3 rounded-full shrink-0" style="background:${primaryRow.color}" aria-hidden="true"></span>
                <h2 id="modalTitle" class="text-base font-bold text-slate-900">[${escapeHtml(primaryRow.code)}] ${escapeHtml(primaryRow.name)} &times; ${escapeHtml(hdr.title)}</h2>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[11px] text-slate-500">${ui.timeUnit === 'week' ? 'ISO Week' : 'Month'} (${escapeHtml(hdr.sub)})</span>
                ${summaryBadgeHtml}
                ${cellTaskBadgeHtml}
              </div>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none shrink-0">&times;</button>
          </div>

          ${isPastRO
            ? `<div id="mCellPastLockBanner" class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">&#128274; Past week &mdash; read-only for non-administrators.</div>`
            : `<div class="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
                 <button type="button" onclick="openAllocationModal('${isDeptAxis ? rowId : ''}', '${isDeptAxis ? '' : rowId}', '${periodKey}')"
                   class="px-3 py-2 sm:py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold transition">${!isDeptAxis && isNonFteProject(primaryRow) ? '+ Add Issue / Meeting Note' : '+ Allocate Manpower'}</button>
                 ${isDeptAxis ? `<button type="button" onclick="openCapacityModal('${rowId}', '${periodKey}')" class="px-3 py-2 sm:py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold transition">Variable Capacity</button>` : ''}
                 ${isOverallocatedSlot ? `<button type="button" onclick="openBottleneckResolverModal('${rowId}', '${periodKey}')" class="px-3 py-2 sm:py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition">&#9888; Fix Overallocation</button>` : ''}
                 <button type="button" onclick="openMilestoneModal('', '${isDeptAxis ? '' : rowId}', '${getPeriodMidDateISO(periodKey, ui.timeUnit)}', '${isDeptAxis ? rowId : ''}')"
                   class="px-3 py-2 sm:py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 font-semibold transition">&#9670; Add Milestone</button>
               </div>`}

          <div class="space-y-2">
            <div class="font-bold text-slate-700">Project Comments for ${escapeHtml(hdr.title)}</div>
            <div id="cellCommentsCardsContainer" class="space-y-2.5 max-h-[42dvh] overflow-y-auto pr-1">
              ${cardsHtml}
            </div>
            ${addMoreDropdownHtml}
          </div>

          <input type="hidden" id="cellDetailRowId" value="${rowId}" />
          <input type="hidden" id="cellDetailPeriodKey" value="${periodKey}" />

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">Close</button>
            ${isPastRO ? '' : '<button type="button" onclick="saveCellCommentsModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Save Comments</button>'}
          </div>
        </div>`);
    }

    function addProjectCommentRowInModal(rowId, periodKey) {
      if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, ui.timeUnit)) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('add comments to past weeks');
        return;
      }
      const sel = document.getElementById('cellAddCommentItemSelect');
      if (!sel || !sel.value) return;
      const itemId = sel.value;
      const db = getActiveDB();
      const isDeptAxis = ui.axis === 'department';
      const item = isDeptAxis
        ? db.projects.find(p => p.id === itemId)
        : db.departments.find(d => d.id === itemId);
      if (!item) return;

      const deptId = isDeptAxis ? rowId : item.id;
      const projId = isDeptAxis ? item.id : rowId;
      const hdr = formatPeriodHeader(periodKey, ui.timeUnit);

      const empty = document.getElementById('cellCommentsEmptyState');
      if (empty) empty.remove();

      const container = document.getElementById('cellCommentsCardsContainer');
      const div = document.createElement('div');
      div.className = 'accent-card p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2';
      div.style.setProperty('--accent-color', item.color);
      div.style.setProperty('--accent-w', '4px');
      div.style.borderLeft = `4px solid ${item.color}`;
      div.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">${escapeHtml(item.code)}</span>
            <span class="font-bold text-xs text-slate-900 truncate">${escapeHtml(item.name)}</span>
          </div>
          <span class="text-[11px] text-slate-500 font-semibold">0 ${unitShortLabel()}</span>
        </div>
        <textarea rows="3"
          data-bullet-notes="true"
          aria-label="Comments for ${escapeHtml(item.name)} in ${escapeHtml(hdr.title)}"
          data-comment-dept="${deptId}" data-comment-proj="${projId}"
          placeholder="Add comments for [${escapeHtml(item.code)}] in ${escapeHtml(hdr.title)}... (start a line with &quot;- &quot; for bullets)"
          class="cell-comment-input w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/30"></textarea>`;
      container.appendChild(div);
      div.querySelector('textarea')?.focus();
      sel.querySelector(`option[value="${itemId}"]`)?.remove();
      sel.value = '';
    }

    function saveCellCommentsModal() {
      const db = getActiveDB();
      const periodKey = document.getElementById('cellDetailPeriodKey')?.value;
      if (!periodKey) return;
      if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, ui.timeUnit)) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit comments in past weeks');
        return;
      }

      const textareas = document.querySelectorAll('.cell-comment-input');
      let updatedCount = 0;
      const pendingUpdates = [];
      textareas.forEach(ta => {
        const deptId = ta.dataset.commentDept;
        const projId = ta.dataset.commentProj;
        const key = getCommentKey(deptId, projId, periodKey);
        const prev = (db.comments && db.comments[key]) || '';
        const next = ta.value.trim();
        if (prev !== next) {
          pendingUpdates.push({ deptId, projId, next });
          updatedCount++;
        }
      });

      if (updatedCount > 0) {
        const hdr = formatPeriodHeader(periodKey, ui.timeUnit).title;
        pushUndoState(`Update comments in ${hdr}`);
        pendingUpdates.forEach(u => setCellProjectComment(u.deptId, u.projId, periodKey, u.next, db));
        recordChange('Comment', `Updated ${updatedCount} project comment${updatedCount === 1 ? '' : 's'} in ${hdr}`);
        ui.showCellComments = true;
        persistUIPrefs();
        showToast(`Saved ${updatedCount} project comment${updatedCount === 1 ? '' : 's'}`, 'success', { undoable: true });
      } else {
        showToast('No comment changes to save', 'info');
      }

      closeModal();
      renderAll();
    }

    function stepAllocationInCellModal(rowId, deptId, projId, periodKey, dir) {
      if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, ui.timeUnit)) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit past allocations');
        return;
      }
      const db = getActiveDB();
      const dCode = db.departments.find(d => d.id === deptId)?.code || deptId;
      const pCode = db.projects.find(p => p.id === projId)?.code || projId;
      const cur = getAllocationForPeriod(deptId, projId, periodKey, ui.timeUnit, db.allocations);
      const { step, decimals } = getManpowerStep(ui.manpowerUnit);
      const curDisp = fteToDisplayValue(cur.avgFte, periodKey, ui.timeUnit, ui.manpowerUnit);
      const factor = Math.pow(10, decimals);
      const nextDisp = Math.max(0, Math.round((curDisp + dir * step) * factor) / factor);
      const nextFte = displayValueToFte(nextDisp, periodKey, ui.timeUnit, ui.manpowerUnit);

      const applyStep = () => {
        pushUndoState(`Adjust [${dCode} -> ${pCode}]`);
        document.querySelectorAll('.cell-comment-input').forEach(ta => {
          const dId = ta.dataset.commentDept;
          const pId = ta.dataset.commentProj;
          if (dId && pId) setCellProjectComment(dId, pId, periodKey, ta.value, db);
        });
        setAllocationForPeriod(deptId, projId, periodKey, ui.timeUnit, nextFte, db);
        recordChange('Allocation', nextDisp <= 0.0001
          ? `Removed [${dCode} -> ${pCode}] allocation in ${periodKey}`
          : `[${dCode} -> ${pCode}] adjusted to ${formatValue(nextDisp)} in ${periodKey}`);
        triggerHaptic(8);
        renderAll();
        openCellDetailModal(rowId, periodKey);
      };

      if (cur.hasData && nextDisp <= 0.0001) {
        openConfirmModal(
          'Remove Allocation',
          `Stepping [${dCode} → ${pCode}] in ${periodKey} to 0 will delete this allocation${ui.timeUnit === 'month' ? ' (all weeks in this month)' : ''}. Continue?`,
          'Remove',
          applyStep
        );
        return;
      }
      applyStep();
    }

    /* ---------- Allocation Modal (Touch-Ready Numeric Keypad & Steppers) ---------- */

    function classifyAllocModalProjects(db, deptId, sortedProjs, curPeriod) {
      const prevPeriod = ui.timeUnit === 'month'
        ? addMonthsToMonthKey(curPeriod, -1)
        : addWeeksToWeekKey(curPeriod, -1);
      const recentProjs = [];
      const otherProjs = [];

      sortedProjs.forEach((p, naturalIdx) => {
        const lwAlloc = getAllocationForPeriod(deptId, p.id, prevPeriod, ui.timeUnit, db.allocations);
        const cwAlloc = getAllocationForPeriod(deptId, p.id, curPeriod, ui.timeUnit, db.allocations);
        const lwCmt = String((db.comments && db.comments[getCommentKey(deptId, p.id, prevPeriod)]) || '').trim();
        const cwCmt = String((db.comments && db.comments[getCommentKey(deptId, p.id, curPeriod)]) || '').trim();
        const lwTasks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, p.id, prevPeriod, ui.timeUnit, db) : [];
        const cwTasks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, p.id, curPeriod, ui.timeUnit, db) : [];

        const rolledCount = cwTasks.filter(t => !t.isMissedTrace && !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0).length;
        const blockedCount = cwTasks.filter(t => !t.isMissedTrace && !t.done && !t.dropped && Boolean(t.blocked)).length;
        const openCount = cwTasks.filter(t => !t.isMissedTrace && !t.done && !t.dropped).length;
        const inLastWeek = Boolean(lwAlloc.hasData || lwCmt || lwTasks.length > 0);
        const inCurWeek = Boolean(cwAlloc.hasData || cwCmt || cwTasks.length > 0);

        const entry = {
          proj: p,
          naturalIdx,
          inLastWeek,
          inCurWeek,
          lwFte: lwAlloc.hasData ? lwAlloc.avgFte : 0,
          lwHasData: lwAlloc.hasData,
          cwHasData: cwAlloc.hasData,
          rolledCount,
          blockedCount,
          openCount,
          prevPeriod,
        };
        if (inLastWeek || inCurWeek) recentProjs.push(entry);
        else otherProjs.push(entry);
      });

      recentProjs.sort((a, b) => {
        if (a.inLastWeek !== b.inLastWeek) return a.inLastWeek ? -1 : 1;
        const urgA = (a.blockedCount * 10) + a.rolledCount;
        const urgB = (b.blockedCount * 10) + b.rolledCount;
        if (urgA !== urgB) return urgB - urgA;
        return a.naturalIdx - b.naturalIdx;
      });

      return {
        prevPeriod,
        recentProjs,
        otherProjs,
        recentSet: new Set(recentProjs.map(r => r.proj.id)),
      };
    }

    function buildAllocModalProjectSelectOptions(db, deptId, sortedProjs, curPeriod, preferredProjId = '', preferRecentOnSwitch = false) {
      const info = classifyAllocModalProjects(db, deptId, sortedProjs, curPeriod);
      const validSet = new Set(sortedProjs.map(p => p.id));
      let selectedProjId = (preferredProjId && validSet.has(preferredProjId)) ? preferredProjId : '';
      if (!selectedProjId || (preferRecentOnSwitch && !info.recentSet.has(selectedProjId) && info.recentProjs.length > 0)) {
        selectedProjId = (info.recentProjs[0] && info.recentProjs[0].proj.id)
          || (sortedProjs[0] && sortedProjs[0].id)
          || '';
      }

      const fmtRecentOption = (e) => {
        const hints = [];
        if (e.inLastWeek) {
          hints.push(e.lwHasData ? `LW ${formatValue(fteToDisplayValue(e.lwFte, e.prevPeriod, ui.timeUnit))}` : 'LW active');
        } else {
          hints.push('This Wk');
        }
        if (e.rolledCount > 0) hints.push(`↻${e.rolledCount}`);
        if (e.blockedCount > 0) hints.push(`${e.blockedCount} blocked`);
        return `<option value="${e.proj.id}" ${e.proj.id === selectedProjId ? 'selected' : ''}>${escapeHtml(formatProjectOptionLabel(e.proj))} (${escapeHtml(hints.join(' · '))})</option>`;
      };

      const prevLbl = ui.timeUnit === 'month' ? 'Last Month' : 'Last Week';
      let html = '';
      if (info.recentProjs.length > 0) {
        html += `<optgroup label="${prevLbl} &amp; Active Projects (${info.recentProjs.length})">${info.recentProjs.map(fmtRecentOption).join('')}</optgroup>`;
        if (info.otherProjs.length > 0) {
          html += `<optgroup label="+ Add Another Project (${info.otherProjs.length})">${info.otherProjs.map(e => `<option value="${e.proj.id}" ${e.proj.id === selectedProjId ? 'selected' : ''}>${escapeHtml(formatProjectOptionLabel(e.proj))}</option>`).join('')}</optgroup>`;
        }
      } else {
        html = sortedProjs.map(p => `<option value="${p.id}" ${p.id === selectedProjId ? 'selected' : ''}>${escapeHtml(formatProjectOptionLabel(p))}</option>`).join('');
      }

      return { html, selectedProjId, info };
    }

    function renderAllocModalRecentProjectsStrip() {
      const host = document.getElementById('mAllocRecentProjStrip');
      const deptSel = document.getElementById('mAllocDept');
      const projSel = document.getElementById('mAllocProj');
      const pkSel = document.getElementById('mAllocPeriod');
      if (!host || !deptSel || !projSel || !pkSel) return;
      const db = getActiveDB();
      const sortedProjs = getSortedProjects(db).filter(p => !p.archived || p.id === projSel.value);
      const info = classifyAllocModalProjects(db, deptSel.value, sortedProjs, pkSel.value);
      const prevShort = ui.timeUnit === 'month' ? 'Last Mo' : 'Last Wk';

      if (!info.recentProjs.length && !info.otherProjs.length) {
        host.innerHTML = '';
        return;
      }

      const pillsHtml = info.recentProjs.map(e => {
        const p = e.proj;
        const active = p.id === projSel.value;
        const badges = [];
        if (e.rolledCount > 0) badges.push(`<span class="px-1 rounded text-[9.5px] font-extrabold ${active ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-800'}">&#8635;${e.rolledCount}</span>`);
        if (e.blockedCount > 0) badges.push(`<span class="px-1 rounded text-[9.5px] font-extrabold ${active ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700'}">!</span>`);
        return `<button type="button" data-pp-alloc-proj-pill="${escapeHtml(p.id)}" onclick="ppSelectAllocModalProject('${escapeHtml(p.id)}')"
          class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-bold transition cursor-pointer ${active ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs' : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/70'}">
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${active ? '#ffffff' : p.color}" aria-hidden="true"></span>
          <span class="font-mono">${escapeHtml(p.code)}</span>
          ${badges.join('')}
        </button>`;
      }).join('');

      const otherBtnHtml = info.otherProjs.length > 0
        ? `<button type="button" onclick="const s=document.getElementById('mAllocProj'); if(s){s.focus();}" title="Pick from ${info.otherProjs.length} other project(s) in dropdown above"
             class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-slate-600 hover:text-indigo-700 text-[10.5px] font-semibold transition cursor-pointer">+ Add Project (${info.otherProjs.length})</button>`
        : '';

      host.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <span class="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 shrink-0">${info.recentProjs.length ? `${prevShort} &amp; Active:` : 'Quick Pick:'}</span>
          ${pillsHtml || '<span class="text-[10.5px] text-slate-400">None in this dept yet</span>'}
          ${otherBtnHtml}
        </div>`;
    }

    function refreshAllocModalPrevContext() {
      const host = document.getElementById('mAllocPrevContext');
      const deptId = document.getElementById('mAllocDept')?.value;
      const projId = document.getElementById('mAllocProj')?.value;
      const pk = document.getElementById('mAllocPeriod')?.value;
      if (!host || !deptId || !projId || !pk) return;
      const db = getActiveDB();
      const proj = db.projects.find(p => p.id === projId);
      const isAdminProj = isNonFteProject(proj);

      if (ui.timeUnit === 'week') {
        const curWk = getCurrentWeekKey();
        if (typeof ppWeeksBetweenIsoWeeks === 'function' && ppWeeksBetweenIsoWeeks(pk, curWk) > 0) {
          const isPastRO = typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(pk, 'week');
          host.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-900 text-[11px]">
              <span>${isPastRO
                ? `<strong>Past week (${escapeHtml(pk)}) is read-only:</strong> Switch to <strong>This Week (${escapeHtml(curWk)})</strong> to edit allocations, notes, or tasks.`
                : `<strong>Past week (${escapeHtml(pk)}):</strong> New open tasks automatically roll into <strong>This Week (${escapeHtml(curWk)})</strong>.`}</span>
              <button type="button" onclick="ppSwitchAllocModalPeriod('${escapeHtml(curWk)}')"
                class="px-2 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10.5px] shrink-0 transition cursor-pointer">Switch to This Week</button>
            </div>`;
          return;
        }
      }

      const prevPk = ui.timeUnit === 'month' ? addMonthsToMonthKey(pk, -1) : addWeeksToWeekKey(pk, -1);
      const prevHdr = formatPeriodHeader(prevPk, ui.timeUnit);
      const lwAlloc = getAllocationForPeriod(deptId, projId, prevPk, ui.timeUnit, db.allocations);
      const lwCmt = String((db.comments && db.comments[getCommentKey(deptId, projId, prevPk)]) || '').trim();
      const lwTasks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, projId, prevPk, ui.timeUnit, db) : [];
      const curTasks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, projId, pk, ui.timeUnit, db) : [];
      const rolledToHere = curTasks.filter(t => !t.isMissedTrace && !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0).length;

      if (!lwAlloc.hasData && !lwCmt && lwTasks.length === 0 && rolledToHere === 0) {
        host.innerHTML = '';
        return;
      }

      const parts = [];
      if (!isAdminProj && lwAlloc.hasData) {
        parts.push(`<strong>${formatValue(fteToDisplayValue(lwAlloc.avgFte, prevPk, ui.timeUnit))}</strong>`);
      }
      if (lwTasks.length > 0) {
        const lwDone = lwTasks.filter(t => !t.isMissedTrace && t.done).length;
        const lwMissed = lwTasks.filter(t => t.isMissedTrace).length;
        parts.push(`Tasks ${lwDone}/${lwTasks.length}${lwMissed > 0 ? ` (${lwMissed} rolled)` : ''}`);
      }
      if (rolledToHere > 0) {
        parts.push(`<span class="text-amber-800 font-bold">&#8635; ${rolledToHere} rolled here</span>`);
      }
      if (lwCmt) {
        const snippet = lwCmt.replace(/\s+/g, ' ').slice(0, 75) + (lwCmt.length > 75 ? '...' : '');
        parts.push(`<span class="italic text-slate-600">&ldquo;${escapeHtml(snippet)}&rdquo;</span>`);
      }

      const rawValStr = String(document.getElementById('mAllocValue')?.value ?? '').trim();
      const canCopyLwFte = !isAdminProj && lwAlloc.hasData && lwAlloc.avgFte > 0 && (rawValStr === '' || parseFloat(rawValStr) === 0);

      host.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/90 text-[11px] text-slate-700">
          <div class="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span class="font-bold text-slate-800 shrink-0">${escapeHtml(prevHdr.title)} Reference:</span>
            ${parts.join('<span class="text-slate-300">&bull;</span>')}
          </div>
          ${canCopyLwFte ? `<button type="button" onclick="ppCopyLastWeekFteToAllocModal()" class="px-2 py-0.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-700 font-bold text-[10.5px] shrink-0 transition cursor-pointer">Copy LW FTE</button>` : ''}
        </div>`;
    }

    function ppSelectAllocModalProject(projId) {
      const sel = document.getElementById('mAllocProj');
      if (!sel || !projId) return;
      sel.value = projId;
      onAllocModalContextChange('proj');
    }

    function ppSwitchAllocModalPeriod(periodKey) {
      const sel = document.getElementById('mAllocPeriod');
      if (!sel || !periodKey) return;
      if (!Array.from(sel.options || []).some(o => o.value === periodKey)) {
        const opt = document.createElement('option');
        opt.value = periodKey;
        const h = formatPeriodHeader(periodKey, ui.timeUnit);
        opt.textContent = `${h.title} (${h.dateRange || h.sub})`;
        sel.appendChild(opt);
      }
      sel.value = periodKey;
      onAllocModalContextChange('period');
    }

    function ppCopyLastWeekFteToAllocModal() {
      const deptId = document.getElementById('mAllocDept')?.value;
      const projId = document.getElementById('mAllocProj')?.value;
      const pk = document.getElementById('mAllocPeriod')?.value;
      const valInp = document.getElementById('mAllocValue');
      if (!deptId || !projId || !pk || !valInp) return;
      const db = getActiveDB();
      const prevPk = ui.timeUnit === 'month' ? addMonthsToMonthKey(pk, -1) : addWeeksToWeekKey(pk, -1);
      const lwAlloc = getAllocationForPeriod(deptId, projId, prevPk, ui.timeUnit, db.allocations);
      if (!lwAlloc.hasData) return;
      valInp.value = String(Math.round(fteToDisplayValue(lwAlloc.avgFte, pk, ui.timeUnit) * 100) / 100);
      const optDetails = document.getElementById('mAllocOptionalManpower');
      if (optDetails) optDetails.open = true;
      refreshAllocModalPreview();
      refreshAllocModalPrevContext();
    }

    function openAllocationModal(preDept = '', preProj = '', prePeriod = '', opts = {}) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      if (typeof ppAutoRolloverAllocationTasks === 'function') ppAutoRolloverAllocationTasks(db);
      if (db.departments.length === 0 || db.projects.length === 0) {
        showToast('Please add at least one Department and one Project in Setup first.', 'warning');
        switchTab('data');
        return;
      }

      const sortedDepts = getSortedDepartments(db);
      const sortedProjs = getSortedProjects(db).filter(p => !p.archived || p.id === preProj);
      if (sortedProjs.length === 0) {
        showToast('All projects are archived. Restore or add a project in Projects first.', 'warning');
        if (typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects')) {
          ui.projectsSubTab = 'portfolio';
          switchTab('projects');
        } else {
          switchTab('data');
        }
        return;
      }
      const periods = getVisiblePeriods();
      const deptIdSet = new Set(sortedDepts.map(d => d.id));
      let matchedUserDeptId = '';
      if (typeof ppGetAuthSession === 'function' && typeof ppResolveUserDepartment === 'function') {
        const sess = ppGetAuthSession();
        if (sess && sess.mode === 'user' && sess.userId) {
          const userRec = (db.accessControl?.users || []).find(u => u && u.id === sess.userId);
          const md = userRec ? ppResolveUserDepartment(userRec, db) : null;
          if (md && deptIdSet.has(md.id)) matchedUserDeptId = md.id;
        }
      }
      const selDept = (preDept && deptIdSet.has(preDept))
        ? preDept
        : ((ui.filterDept && ui.filterDept !== 'all' && deptIdSet.has(ui.filterDept))
          ? ui.filterDept
          : (matchedUserDeptId || sortedDepts[0].id));

      const curPeriodKey = ui.timeUnit === 'month' ? getCurrentMonthKey() : getCurrentWeekKey();
      const prevPeriodKey = ui.timeUnit === 'month' ? addMonthsToMonthKey(curPeriodKey, -1) : addWeeksToWeekKey(curPeriodKey, -1);
      const nextPeriodKey = ui.timeUnit === 'month' ? addMonthsToMonthKey(curPeriodKey, 1) : addWeeksToWeekKey(curPeriodKey, 1);

      const selPeriod = prePeriod
        || ((periods.includes(curPeriodKey) || (ui.timeUnit === 'week' && (ui.weeklyOpsFocusMode || ui.weeklyFacilitatorMode)))
          ? curPeriodKey
          : (shouldRenderMobileCards() ? getMobileSelectedPeriod() : periods[0]));

      const periodSet = new Set(periods);
      periodSet.add(selPeriod);
      if (ui.timeUnit === 'week') {
        periodSet.add(prevPeriodKey);
        periodSet.add(curPeriodKey);
        periodSet.add(nextPeriodKey);
      }
      const modalPeriods = [...periodSet].sort();

      const explicitProjPref = preProj || (ui.filterProj && ui.filterProj !== 'all' ? ui.filterProj : '');
      const projOptRes = buildAllocModalProjectSelectOptions(db, selDept, sortedProjs, selPeriod, explicitProjPref, false);
      const selProj = projOptRes.selectedProjId;

      const existing = getAllocationForPeriod(selDept, selProj, selPeriod, ui.timeUnit, db.allocations);
      const dispVal = existing.hasData
        ? Math.round(fteToDisplayValue(existing.avgFte, selPeriod, ui.timeUnit) * 100) / 100
        : '';
      const existingComment = (db.comments && db.comments[getCommentKey(selDept, selProj, selPeriod)]) || '';
      const selProjObj = db.projects.find(p => p.id === selProj);
      const initIsAdmin = isNonFteProject(selProjObj);
      const simplified = !initIsAdmin && !opts?.forceFull && (typeof ppIsSimplifiedCheckInUser === 'function' && ppIsSimplifiedCheckInUser());

      const renderPeriodOptionsHtml = () => modalPeriods.map(pk => {
        const h = formatPeriodHeader(pk, ui.timeUnit);
        const tag = ui.timeUnit === 'week'
          ? (pk === curPeriodKey ? ' — This Week' : (pk === prevPeriodKey ? ' — Last Week' : (pk === nextPeriodKey ? ' — Next Week' : '')))
          : (pk === curPeriodKey ? ' — Current' : '');
        return `<option value="${pk}" ${pk === selPeriod ? 'selected' : ''}>${escapeHtml(h.title)}${tag} (${escapeHtml(h.dateRange || h.sub)})</option>`;
      }).join('');

      if (simplified) {
        const currentAllocText = dispVal !== ''
          ? `${dispVal} ${unitShortLabel()}`
          : 'None';
        showModal(`
          <div data-pp-alloc-modal="1" data-pp-simplified-modal="1" class="p-5 space-y-3.5 text-xs">
            <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 id="modalTitle" class="text-base font-bold text-slate-900">Weekly Ops &mdash; Comments &amp; Tasks</h2>
                <p class="text-[11px] text-slate-500 mt-0.5">Defaults to This Week with Last Week&rsquo;s active projects on top. Manpower is optional below.</p>
              </div>
              <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label for="mAllocDept" class="block font-semibold text-slate-700 mb-1">Department</label>
                <select id="mAllocDept" onchange="onAllocModalContextChange('dept')" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                  ${sortedDepts.map(d => `<option value="${d.id}" ${d.id === selDept ? 'selected' : ''}>${escapeHtml(d.name)} [${escapeHtml(d.code)}]</option>`).join('')}
                </select>
              </div>
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label for="mAllocProj" class="block font-semibold text-slate-700">Project</label>
                  <span id="mAllocProjCodeBadge" class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200"></span>
                </div>
                <select id="mAllocProj" onchange="onAllocModalContextChange('proj')" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                  ${projOptRes.html}
                </select>
              </div>
              <div>
                <label for="mAllocPeriod" class="block font-semibold text-slate-700 mb-1">${ui.timeUnit === 'month' ? 'Month' : 'ISO Week'}</label>
                <select id="mAllocPeriod" onchange="onAllocModalContextChange('period')" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                  ${renderPeriodOptionsHtml()}
                </select>
              </div>
            </div>

            <div id="mAllocPastLockBanner" class="hidden px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">&#128274; Past week &mdash; read-only for non-administrators.</div>
            <div id="mAllocRecentProjStrip"></div>
            <div id="mAllocPrevContext"></div>

            <div>
              <div class="flex items-center justify-between gap-2 mb-1">
                <label id="mAllocCommentLabel" for="mAllocComment" class="block font-semibold text-slate-700">Comments / Progress Notes</label>
                <span class="text-[10px] text-slate-400 font-medium hidden sm:inline">Start a line with <code class="px-1 rounded bg-slate-100 font-mono">- </code> for bullets</span>
              </div>
              <textarea id="mAllocComment" data-bullet-notes="true" rows="3" autofocus placeholder="Share updates, blockers, or key deliverables... (start with &quot;- &quot; for bullets)"
                class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs leading-relaxed">${escapeHtml(existingComment)}</textarea>
            </div>

            <div id="mAllocTasksWrap"></div>

            <details id="mAllocOptionalManpower" class="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
              <summary class="cursor-pointer font-semibold text-slate-700 flex items-center justify-between gap-2 list-none">
                <span>Allocate Manpower (Optional)</span>
                <span id="mAllocOptionalSummaryBadge" class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10.5px] font-bold text-slate-600">${escapeHtml(currentAllocText)}</span>
              </summary>
              <div class="pt-2 border-t border-slate-200/80 space-y-3">
                <div id="mAllocFteFieldWrap">
                  <label for="mAllocValue" class="block font-semibold text-slate-700 mb-1">Allocation (${unitShortLabel()})</label>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Decrease allocation" onclick="stepAllocModalValue(-1)" title="Decrease allocation"
                      class="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">&minus;</button>
                    <input id="mAllocValue" type="number" inputmode="decimal" step="0.1" min="0" value="${dispVal}" placeholder="Leave blank to keep unchanged" oninput="refreshAllocModalPreview()"
                      class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 text-center" />
                    <button type="button" aria-label="Increase allocation" onclick="stepAllocModalValue(1)" title="Increase allocation"
                      class="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">+</button>
                  </div>
                </div>
                <div id="mAllocAdminBadgeWrap" class="hidden flex-col justify-end">
                  <div class="px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 font-semibold text-[11px] leading-snug">
                    <span class="font-extrabold text-sky-700 uppercase text-[10px]">Admin &middot; Non-FTE</span>
                    <div class="mt-0.5">No FTE required &mdash; zero impact on utilisation or cost.</div>
                  </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label for="mAllocRepeat" class="block font-semibold text-slate-700 mb-1">Repeat across ${ui.timeUnit}s</label>
                    <div class="inline-flex items-center gap-1.5">
                      <button type="button" aria-label="Decrease repeat count" onclick="stepNumericInput('mAllocRepeat', -1, 1, 24, 0, syncAllocEndPeriodFromRepeat)"
                        class="w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-base transition">&minus;</button>
                      <input id="mAllocRepeat" type="number" inputmode="numeric" min="1" max="24" value="1" oninput="syncAllocEndPeriodFromRepeat()" class="w-16 px-2 py-1.5 rounded-xl border border-slate-200 bg-white font-semibold text-center" />
                      <button type="button" aria-label="Increase repeat count" onclick="stepNumericInput('mAllocRepeat', 1, 1, 24, 0, syncAllocEndPeriodFromRepeat)"
                        class="w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-base transition">+</button>
                    </div>
                  </div>
                  <div>
                    <label for="mAllocEndPeriod" class="block font-semibold text-slate-700 mb-1">Through ${ui.timeUnit === 'month' ? 'End Month' : 'End Week'}</label>
                    <select id="mAllocEndPeriod" onchange="syncAllocRepeatFromEndPeriod()" class="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-medium"></select>
                  </div>
                </div>
                <div id="mAllocConversionPreview" class="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-950 space-y-1"></div>
              </div>
            </details>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div class="flex items-center gap-2">
                <button id="mAllocDeleteBtn" type="button" onclick="deleteAllocationFromModal()" class="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold transition">Remove</button>
                <button type="button" onclick="openAllocationModal(document.getElementById('mAllocDept').value, document.getElementById('mAllocProj').value, document.getElementById('mAllocPeriod').value, { forceFull: true })"
                  class="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 hover:underline transition">Full editor</button>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" onclick="closeModal()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">Cancel</button>
                <button id="mAllocSaveBtn" type="button" onclick="saveAllocationModal()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Save Update</button>
              </div>
            </div>
          </div>`);

        rebuildAllocEndPeriodOptions();
        renderAllocModalRecentProjectsStrip();
        refreshAllocModalPrevContext();
        refreshAllocModalPreview();
        if (typeof ppRenderAllocModalTasks === 'function') ppRenderAllocModalTasks();
        return;
      }

      showModal(`
        <div data-pp-alloc-modal="1" class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">${initIsAdmin ? 'Admin — Issues &amp; Meetings' : 'Allocate Manpower'}</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mAllocDept" class="block font-semibold text-slate-700 mb-1">Department</label>
              <select id="mAllocDept" onchange="onAllocModalContextChange('dept')" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${sortedDepts.map(d => `<option value="${d.id}" ${d.id === selDept ? 'selected' : ''}>${escapeHtml(d.name)} [${escapeHtml(d.code)}]</option>`).join('')}
              </select>
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <label for="mAllocProj" class="block font-semibold text-slate-700">Project</label>
                <span id="mAllocProjCodeBadge" class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200"></span>
              </div>
              <select id="mAllocProj" onchange="onAllocModalContextChange('proj')" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${projOptRes.html}
              </select>
            </div>
          </div>

          <div id="mAllocPastLockBanner" class="hidden px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">&#128274; Past week &mdash; read-only for non-administrators.</div>
          <div id="mAllocRecentProjStrip"></div>
          <div id="mAllocPrevContext"></div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mAllocPeriod" class="block font-semibold text-slate-700 mb-1">${ui.timeUnit === 'month' ? 'Month' : 'ISO Week'}</label>
              <select id="mAllocPeriod" onchange="onAllocModalContextChange('period')" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${renderPeriodOptionsHtml()}
              </select>
            </div>
            <div id="mAllocFteFieldWrap" class="${initIsAdmin ? 'hidden' : ''}">
              <label for="mAllocValue" class="block font-semibold text-slate-700 mb-1">Allocation (${unitShortLabel()})</label>
              <div class="flex items-center gap-1.5">
                <button type="button" aria-label="Decrease allocation" onclick="stepAllocModalValue(-1)" title="Decrease allocation"
                  class="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">&minus;</button>
                <input id="mAllocValue" type="number" inputmode="decimal" step="0.1" min="0" value="${dispVal}" placeholder="e.g. 1.5" oninput="refreshAllocModalPreview()"
                  class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 text-center" />
                <button type="button" aria-label="Increase allocation" onclick="stepAllocModalValue(1)" title="Increase allocation"
                  class="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">+</button>
              </div>
            </div>
            <div id="mAllocAdminBadgeWrap" class="${initIsAdmin ? 'flex' : 'hidden'} flex-col justify-end">
              <div class="px-3 py-2.5 sm:py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 font-semibold text-[11px] leading-snug">
                <span class="font-extrabold text-sky-700 uppercase text-[10px]">Admin &middot; Non-FTE</span>
                <div class="mt-0.5">No FTE required &mdash; zero impact on utilisation or cost.</div>
              </div>
            </div>
          </div>

          <div>
            <div class="flex items-center justify-between gap-2 mb-1">
              <label id="mAllocCommentLabel" for="mAllocComment" class="block font-semibold text-slate-700">${initIsAdmin ? 'Expected Departmental Issues &amp; Requested Meetings (shown inside cell)' : 'Cell Comments / Notes (optional, shown inside cell)'}</label>
              <span class="text-[10px] text-slate-400 font-medium hidden sm:inline">Start a line with <code class="px-1 rounded bg-slate-100 font-mono">- </code> for bullets</span>
            </div>
            <textarea id="mAllocComment" data-bullet-notes="true" rows="${initIsAdmin ? '3' : '2'}" placeholder="${initIsAdmin ? 'List expected departmental issues, risks, or requested meetings... (start with "- " for bullets)' : 'Add context, blockers, or deliverables... (start with "- " for bullets)'}"
              class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs leading-relaxed">${escapeHtml(existingComment)}</textarea>
          </div>

          <div id="mAllocTasksWrap"></div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mAllocRepeat" class="block font-semibold text-slate-700 mb-1">Repeat across ${ui.timeUnit}s</label>
              <div class="inline-flex items-center gap-1.5">
                <button type="button" aria-label="Decrease repeat count" onclick="stepNumericInput('mAllocRepeat', -1, 1, 24, 0, syncAllocEndPeriodFromRepeat)"
                  class="w-10 h-10 sm:w-8 sm:h-8 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition">&minus;</button>
                <input id="mAllocRepeat" type="number" inputmode="numeric" min="1" max="24" value="1" oninput="syncAllocEndPeriodFromRepeat()" class="w-16 px-2 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-center" />
                <button type="button" aria-label="Increase repeat count" onclick="stepNumericInput('mAllocRepeat', 1, 1, 24, 0, syncAllocEndPeriodFromRepeat)"
                  class="w-10 h-10 sm:w-8 sm:h-8 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition">+</button>
              </div>
            </div>
            <div>
              <label for="mAllocEndPeriod" class="block font-semibold text-slate-700 mb-1">Through ${ui.timeUnit === 'month' ? 'End Month' : 'End Week'}</label>
              <select id="mAllocEndPeriod" onchange="syncAllocRepeatFromEndPeriod()" class="w-full px-3 py-2.5 sm:py-1.5 rounded-xl border border-slate-200 bg-slate-50 font-medium"></select>
            </div>
          </div>

          <div id="mAllocConversionPreview" class="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-950 space-y-1"></div>

          <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button id="mAllocDeleteBtn" type="button" onclick="deleteAllocationFromModal()" class="px-3 py-2.5 sm:py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold transition">${initIsAdmin ? 'Remove Note' : 'Remove'}</button>
            <div class="flex items-center gap-2">
              <button type="button" onclick="closeModal()" class="px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">Cancel</button>
              <button id="mAllocSaveBtn" type="button" onclick="saveAllocationModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">${initIsAdmin ? 'Save Admin Note' : 'Save'}</button>
            </div>
          </div>
        </div>`);

      rebuildAllocEndPeriodOptions();
      renderAllocModalRecentProjectsStrip();
      refreshAllocModalPrevContext();
      refreshAllocModalPreview();
      if (typeof ppRenderAllocModalTasks === 'function') ppRenderAllocModalTasks();
    }

    function rebuildAllocEndPeriodOptions() {
      const startPk = document.getElementById('mAllocPeriod')?.value;
      const endSel = document.getElementById('mAllocEndPeriod');
      const repInput = document.getElementById('mAllocRepeat');
      if (!startPk || !endSel) return;
      const curRep = Math.max(1, Math.min(24, parseInt(repInput?.value, 10) || 1));
      const opts = [];
      let pk = startPk;
      for (let i = 1; i <= 24; i++) {
        const h = formatPeriodHeader(pk, ui.timeUnit);
        opts.push(`<option value="${i}" ${i === curRep ? 'selected' : ''}>${escapeHtml(h.title)}${i === 1 ? ' (single)' : ` (${i} ${ui.timeUnit}s)`}</option>`);
        pk = ui.timeUnit === 'month' ? addMonthsToMonthKey(pk, 1) : addWeeksToWeekKey(pk, 1);
      }
      endSel.innerHTML = opts.join('');
    }

    function syncAllocEndPeriodFromRepeat() {
      const repInput = document.getElementById('mAllocRepeat');
      const endSel = document.getElementById('mAllocEndPeriod');
      if (!repInput || !endSel) return;
      const n = Math.max(1, Math.min(24, parseInt(repInput.value, 10) || 1));
      endSel.value = String(n);
    }

    function syncAllocRepeatFromEndPeriod() {
      const repInput = document.getElementById('mAllocRepeat');
      const endSel = document.getElementById('mAllocEndPeriod');
      if (!repInput || !endSel) return;
      const n = Math.max(1, Math.min(24, parseInt(endSel.value, 10) || 1));
      repInput.value = String(n);
    }

    function stepAllocModalValue(dir) {
      const { step, decimals } = getManpowerStep(ui.manpowerUnit);
      stepNumericInput('mAllocValue', dir * step, 0, 10000, decimals, refreshAllocModalPreview);
    }

    function onAllocModalContextChange(changedField = '') {
      const db = getActiveDB();
      const deptSel = document.getElementById('mAllocDept');
      const projSel = document.getElementById('mAllocProj');
      const pkSel = document.getElementById('mAllocPeriod');
      const deptId = deptSel?.value;
      const pk = pkSel?.value;
      let projId = projSel?.value;

      if (deptId && projSel && pk) {
        const sortedProjs = getSortedProjects(db).filter(p => !p.archived || p.id === projId);
        const optRes = buildAllocModalProjectSelectOptions(db, deptId, sortedProjs, pk, projId, changedField === 'dept');
        projSel.innerHTML = optRes.html;
        if (optRes.selectedProjId) {
          projSel.value = optRes.selectedProjId;
          projId = optRes.selectedProjId;
        }
      }

      const valInput = document.getElementById('mAllocValue');
      const cmtInput = document.getElementById('mAllocComment');

      if (deptId && projId && pk) {
        const existing = getAllocationForPeriod(deptId, projId, pk, ui.timeUnit, db.allocations);
        if (valInput) {
          valInput.value = existing.hasData
            ? Math.round(fteToDisplayValue(existing.avgFte, pk, ui.timeUnit) * 100) / 100
            : '';
        }
        if (cmtInput) {
          cmtInput.value = (db.comments && db.comments[getCommentKey(deptId, projId, pk)]) || '';
        }
      }
      rebuildAllocEndPeriodOptions();
      renderAllocModalRecentProjectsStrip();
      refreshAllocModalPrevContext();
      refreshAllocModalPreview();
      if (typeof ppRenderAllocModalTasks === 'function') ppRenderAllocModalTasks();
    }

    function refreshAllocModalPreview() {
      const db = getActiveDB();
      const projId = document.getElementById('mAllocProj')?.value;
      const pk = document.getElementById('mAllocPeriod')?.value;
      const rawVal = parseFloat(document.getElementById('mAllocValue')?.value);
      const box = document.getElementById('mAllocConversionPreview');
      const codeBadge = document.getElementById('mAllocProjCodeBadge');

      const proj = db.projects.find(p => p.id === projId);
      const isAdminProj = isNonFteProject(proj);

      const titleEl = document.getElementById('modalTitle');
      const isSimplified = Boolean(document.querySelector('[data-pp-simplified-modal="1"]'));
      const fteWrap = document.getElementById('mAllocFteFieldWrap');
      const adminWrap = document.getElementById('mAllocAdminBadgeWrap');
      const cmtLbl = document.getElementById('mAllocCommentLabel');
      const cmtEl = document.getElementById('mAllocComment');
      const delBtn = document.getElementById('mAllocDeleteBtn');
      const saveBtn = document.getElementById('mAllocSaveBtn');
      const optSummaryBadge = document.getElementById('mAllocOptionalSummaryBadge');
      if (titleEl) titleEl.textContent = isAdminProj ? 'Admin — Issues & Meetings' : (isSimplified ? 'Weekly Ops — Comments & Tasks' : 'Allocate Manpower');
      if (fteWrap) fteWrap.classList.toggle('hidden', isAdminProj);
      if (adminWrap) {
        adminWrap.classList.toggle('hidden', !isAdminProj);
        adminWrap.classList.toggle('flex', isAdminProj);
      }
      if (cmtLbl) cmtLbl.textContent = isAdminProj ? 'Expected Departmental Issues & Requested Meetings (shown inside cell)' : (isSimplified ? 'Comments / Progress Notes' : 'Cell Comments / Notes (optional, shown inside cell)');
      if (cmtEl) cmtEl.placeholder = isAdminProj ? 'List expected departmental issues, risks, or requested meetings for this period...' : 'Add context, blockers, or key deliverables for this period...';
      if (delBtn) delBtn.textContent = (ui.weeklyOpsFocusMode || ui.weeklyFacilitatorMode) ? 'Delete Allocation' : (isAdminProj ? 'Remove Note' : 'Remove');
      const isPastRO = Boolean(pk && typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(pk, ui.timeUnit));
      const pastBanner = document.getElementById('mAllocPastLockBanner');
      if (pastBanner && pastBanner.classList) pastBanner.classList.toggle('hidden', !isPastRO);
      ['mAllocValue', 'mAllocComment', 'mAllocRepeat', 'mAllocEndPeriod'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = isPastRO;
      });
      document.querySelectorAll('[data-pp-alloc-modal] button[onclick*="stepAllocModalValue"], [data-pp-alloc-modal] button[onclick*="mAllocRepeat"]').forEach(btn => {
        btn.disabled = isPastRO;
        if (btn.classList) {
          btn.classList.toggle('opacity-40', isPastRO);
          btn.classList.toggle('cursor-not-allowed', isPastRO);
        }
      });
      if (delBtn && delBtn.classList) delBtn.classList.toggle('hidden', isPastRO);
      if (saveBtn) {
        if (saveBtn.classList) saveBtn.classList.toggle('hidden', isPastRO);
        saveBtn.textContent = isAdminProj ? 'Save Admin Note' : (isSimplified ? 'Save Update' : 'Save');
      }
      if (optSummaryBadge) {
        const rawStr = String(document.getElementById('mAllocValue')?.value ?? '').trim();
        optSummaryBadge.textContent = isAdminProj ? 'Non-FTE' : (rawStr !== '' && !isNaN(rawVal) ? `${rawVal} ${unitShortLabel()}` : 'None');
      }

      if (codeBadge && proj) {
        codeBadge.textContent = isAdminProj ? `Admin: ${proj.code}` : `Code: ${proj.code}`;
        codeBadge.classList.add('accent-card');
        if (codeBadge.style && typeof codeBadge.style.setProperty === 'function') {
          codeBadge.style.setProperty('--accent-color', proj.color);
          codeBadge.style.setProperty('--accent-w', '3px');
        }
        if (codeBadge.style) codeBadge.style.borderLeft = `3px solid ${proj.color}`;
      }
      if (!box || !pk) return;

      if (isAdminProj) {
        box.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2 font-semibold">
            <span>Admin (Non-FTE) Entry${proj ? ` (${escapeHtml(proj.code)})` : ''}:</span>
            <span class="font-mono text-sky-700">0 FTE &bull; Notes Only</span>
          </div>
          <div class="text-[11px] text-indigo-800/80">Appears directly in this department&rsquo;s cell(s) without affecting FTE utilisation %, bottlenecks, or project cost burn.</div>`;
        return;
      }

      const fte = isNaN(rawVal) ? 0 : displayValueToFte(rawVal, pk, ui.timeUnit, ui.manpowerUnit);
      const days = fteToDisplayValue(fte, pk, ui.timeUnit, 'days');
      const hours = fteToDisplayValue(fte, pk, ui.timeUnit, 'hours');
      const weeks = ui.timeUnit === 'month' ? getWeeksInMonth(pk) : [pk];
      const perWkDays = fteToDisplayValue(fte, weeks[0], 'week', 'days');

      box.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 font-semibold">
          <span>Auto-Conversion${proj ? ` (${escapeHtml(proj.code)})` : ''}:</span>
          <span class="font-mono text-indigo-700">${formatValue(fte, 'fte')} = ${formatValue(days, 'days')} = ${formatValue(hours, 'hours')}</span>
        </div>
        ${ui.timeUnit === 'month' ? `<div class="text-[11px] text-indigo-800/80">Pro-rata across <strong>${weeks.length} ISO weeks</strong> (${weeks.map(w => w.split('-')[1]).join(', ')}): <strong>${formatValue(fte, 'fte')}</strong> (${formatValue(perWkDays, 'days')}) per week.</div>` : ''}`;
    }

    function saveAllocationModal() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      const deptId = document.getElementById('mAllocDept').value;
      const projId = document.getElementById('mAllocProj').value;
      const startPk = document.getElementById('mAllocPeriod').value;
      const rawValStr = String(document.getElementById('mAllocValue')?.value ?? '').trim();
      const rawVal = parseFloat(rawValStr);
      const commentTxt = document.getElementById('mAllocComment')?.value || '';
      const repeat = Math.max(1, Math.min(24, parseInt(document.getElementById('mAllocRepeat')?.value, 10) || 1));
      const isSimplified = Boolean(document.querySelector('[data-pp-simplified-modal="1"]'));
      if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(startPk, ui.timeUnit)) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit past weeks');
        return;
      }

      const flushedTask = typeof ppFlushPendingModalTask === 'function'
        ? Boolean(ppFlushPendingModalTask(deptId, projId, startPk))
        : false;

      const proj = db.projects.find(p => p.id === projId);
      const dCode = db.departments.find(d => d.id === deptId)?.code || deptId;
      const pCode = proj?.code || projId;
      const prevComment = (db.comments && db.comments[getCommentKey(deptId, projId, startPk)]) || '';
      const hasCellTasksNow = typeof ppGetCellTasks === 'function' && ppGetCellTasks(deptId, projId, startPk, ui.timeUnit, db).length > 0;

      if (isNonFteProject(proj)) {
        const cleanNote = commentTxt.trim();
        if (!cleanNote && !hasCellTasksNow) {
          showToast('Enter departmental issues, requested meetings, or a weekly task, or click Remove Note.', 'warning');
          return;
        }
        pushUndoState(`Update Admin note [${dCode} -> ${pCode}]`);
        let curPk = startPk;
        for (let i = 0; i < repeat; i++) {
          setAllocationForPeriod(deptId, projId, curPk, ui.timeUnit, 0, db);
          if (cleanNote || i === 0) setCellProjectComment(deptId, projId, curPk, cleanNote, db);
          curPk = ui.timeUnit === 'month' ? addMonthsToMonthKey(curPk, 1) : addWeeksToWeekKey(curPk, 1);
        }
        recordChange('Comment', `Updated Admin (Non-FTE) entry [${dCode} -> ${pCode}] in ${startPk}${repeat > 1 ? ` (+${repeat - 1} more)` : ''}`, {
          entity: `[${dCode} -> ${pCode}]`,
          details: [{ field: 'Period', before: startPk, after: `${repeat} period(s)` }, ...(cleanNote ? [{ field: 'Note', before: prevComment || '—', after: cleanNote }] : [])],
        });
        triggerHaptic(10);
        closeModal();
        renderAll();
        showToast('Admin entry saved', 'success', { undoable: true });
        return;
      }

      // Allow saving comments & tasks without touching or re-entering manpower allocation
      if (rawValStr === '' && (isSimplified || flushedTask || commentTxt.trim() !== String(prevComment).trim() || hasCellTasksNow)) {
        pushUndoState(`Update cell notes [${dCode} -> ${pCode}]`);
        setCellProjectComment(deptId, projId, startPk, commentTxt, db);
        recordChange('Comment', `Updated cell comments/tasks [${dCode} -> ${pCode}] in ${startPk}`, {
          entity: `[${dCode} -> ${pCode}]`,
          details: [{ field: 'Comment', before: prevComment || '—', after: commentTxt.trim() || '—' }],
        });
        triggerHaptic(10);
        closeModal();
        renderAll();
        showToast('Cell updated', 'success', { undoable: true });
        return;
      }

      if (isNaN(rawVal) || rawVal < 0) {
        showToast('Enter a valid non-negative allocation number.', 'warning');
        return;
      }

      const doSaveAllocation = () => {
        pushUndoState(`Set [${dCode} -> ${pCode}]`);
        const prevDisp = fteToDisplayValue(getAllocationForPeriod(deptId, projId, startPk, ui.timeUnit, db.allocations).avgFte, startPk, ui.timeUnit, ui.manpowerUnit);

        let curPk = startPk;
        for (let i = 0; i < repeat; i++) {
          const fte = displayValueToFte(rawVal, curPk, ui.timeUnit, ui.manpowerUnit);
          setAllocationForPeriod(deptId, projId, curPk, ui.timeUnit, fte, db);
          curPk = ui.timeUnit === 'month' ? addMonthsToMonthKey(curPk, 1) : addWeeksToWeekKey(curPk, 1);
        }

        setCellProjectComment(deptId, projId, startPk, commentTxt, db);

        recordChange('Allocation', `[${dCode} -> ${pCode}] set to ${formatValue(rawVal)} in ${startPk}${repeat > 1 ? ` (+${repeat - 1} more)` : ''}`, {
          entity: `[${dCode} -> ${pCode}]`,
          details: [
            { field: `Effort (${startPk})`, before: formatValue(prevDisp), after: formatValue(rawVal) },
            ...(repeat > 1 ? [{ field: 'Repeat', before: '1', after: `${repeat} period(s)` }] : []),
            ...(commentTxt.trim() !== String(prevComment).trim() ? [{ field: 'Comment', before: prevComment || '—', after: commentTxt.trim() || '—' }] : []),
          ],
        });
        triggerHaptic(10);
        closeModal();
        renderAll();
        showToast('Allocation updated', 'success', { undoable: true });
      };

      if (rawVal <= 0.0001) {
        let existingCount = 0;
        let checkPk = startPk;
        for (let i = 0; i < repeat; i++) {
          if (getAllocationForPeriod(deptId, projId, checkPk, ui.timeUnit, db.allocations).hasData) existingCount++;
          checkPk = ui.timeUnit === 'month' ? addMonthsToMonthKey(checkPk, 1) : addWeeksToWeekKey(checkPk, 1);
        }
        if (existingCount > 0) {
          openConfirmModal(
            'Remove Allocation',
            `Setting [${dCode} → ${pCode}] to 0 will remove ${existingCount} existing ${ui.timeUnit}${existingCount === 1 ? '' : 's'} starting ${startPk}. Continue?`,
            'Remove',
            doSaveAllocation
          );
          return;
        }
      }
      doSaveAllocation();
    }

    function deleteAllocationFromModal() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      const deptId = document.getElementById('mAllocDept').value;
      const projId = document.getElementById('mAllocProj').value;
      const pk = document.getElementById('mAllocPeriod').value;
      if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(pk, ui.timeUnit)) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('delete past allocations or notes');
        return;
      }
      if ((ui.weeklyOpsFocusMode || ui.weeklyFacilitatorMode) && typeof ppDeleteWholeProjectAllocation === 'function') {
        ppDeleteWholeProjectAllocation(deptId, projId, pk, { closeModal: true });
        return;
      }
      const proj = db.projects.find(p => p.id === projId);
      const dCode = db.departments.find(d => d.id === deptId)?.code || deptId;
      const pCode = proj?.code || projId;
      const isNonFte = isNonFteProject(proj);

      openConfirmModal(
        isNonFte ? 'Remove Admin Note' : 'Remove Allocation',
        isNonFte
          ? `Delete the Admin (Non-FTE) note for [${dCode} → ${pCode}] in ${pk}?`
          : `Delete the [${dCode} → ${pCode}] allocation in ${pk}${ui.timeUnit === 'month' ? ' (all weeks in this month)' : ''}?`,
        isNonFte ? 'Remove Note' : 'Remove Allocation',
        () => {
          pushUndoState(`Remove [${dCode} -> ${pCode}]`);
          setAllocationForPeriod(deptId, projId, pk, ui.timeUnit, 0, db);
          if (isNonFte) {
            setCellProjectComment(deptId, projId, pk, '', db);
            recordChange('Comment', `Removed Admin (Non-FTE) note [${dCode} -> ${pCode}] in ${pk}`);
            triggerHaptic(10);
            closeModal();
            renderAll();
            showToast('Admin note removed', 'info', { undoable: true });
            return;
          }
          recordChange('Allocation', `Removed [${dCode} -> ${pCode}] allocation in ${pk}`);
          triggerHaptic(10);
          closeModal();
          renderAll();
          showToast('Allocation removed', 'info', { undoable: true });
        }
      );
    }

    /* ---------- One-Screen Weekly Check-In Drawer (Colorful Monday & Contributor Flow) ---------- */

    let _weeklyCheckInExtraProjs = [];
    let _weeklyCheckInDrafts = {};
    let _weeklyCheckInDeptId = '';
    let _weeklyCheckInMode = 'monday';

    function captureWeeklyCheckInDraftsFromDOM() {
      if (typeof document === 'undefined' || !document.querySelectorAll) return;
      const cells = Array.from(document.querySelectorAll('[data-wc-cell]'));
      cells.forEach(cell => {
        const dId = cell.getAttribute('data-wc-dept');
        const pId = cell.getAttribute('data-wc-proj');
        const wk = cell.getAttribute('data-wc-wk');
        if (!dId || !pId || !wk) return;
        const key = `${dId}::${pId}::${wk}`;
        const prevDraft = _weeklyCheckInDrafts[key] || {};
        const cmtEl = cell.querySelector('[data-wc-comment]');
        const fteEl = cell.querySelector('[data-wc-fte]');
        const newInpEl = cell.querySelector('[data-wc-new-task]');
        const taskChecks = { ...(prevDraft.taskChecks || {}) };
        cell.querySelectorAll('[data-wc-task-id]').forEach(cb => {
          const tId = cb.getAttribute('data-wc-task-id');
          if (tId) taskChecks[tId] = Boolean(cb.checked);
        });
        _weeklyCheckInDrafts[key] = {
          comment: cmtEl ? String(cmtEl.value || '') : prevDraft.comment,
          fte: fteEl ? String(fteEl.value ?? '') : prevDraft.fte,
          pendingInput: newInpEl ? String(newInpEl.value || '') : (prevDraft.pendingInput || ''),
          taskChecks,
          queuedTasks: Array.isArray(prevDraft.queuedTasks) ? [...prevDraft.queuedTasks] : [],
        };
      });
    }

    function ppWcQueueNewTask(cellKey) {
      captureWeeklyCheckInDraftsFromDOM();
      const draft = _weeklyCheckInDrafts[cellKey];
      if (!draft) return;
      const parts = String(cellKey || '').split('::');
      const wk = parts[parts.length - 1] || '';
      const isAdminUser = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
      if (!isAdminUser && typeof ppIsPastTaskWeek === 'function' && ppIsPastTaskWeek(wk)) {
        if (typeof showToast === 'function') showToast('Only Administrators can allocate tasks to past weeks.', 'warning');
        return;
      }
      const txt = String(draft.pendingInput || '').trim().slice(0, 300);
      if (!txt) return;
      draft.queuedTasks = Array.isArray(draft.queuedTasks) ? draft.queuedTasks : [];
      draft.queuedTasks.push({ text: txt, done: false });
      draft.pendingInput = '';
      openWeeklyCheckInModal(_weeklyCheckInDeptId, false, _weeklyCheckInMode, false);
    }

    function ppWcToggleQueuedTask(cellKey, idx) {
      captureWeeklyCheckInDraftsFromDOM();
      const draft = _weeklyCheckInDrafts[cellKey];
      if (!draft || !Array.isArray(draft.queuedTasks) || !draft.queuedTasks[idx]) return;
      draft.queuedTasks[idx].done = !draft.queuedTasks[idx].done;
      openWeeklyCheckInModal(_weeklyCheckInDeptId, false, _weeklyCheckInMode, false);
    }

    function ppWcRemoveQueuedTask(cellKey, idx) {
      captureWeeklyCheckInDraftsFromDOM();
      const draft = _weeklyCheckInDrafts[cellKey];
      if (!draft || !Array.isArray(draft.queuedTasks)) return;
      draft.queuedTasks.splice(idx, 1);
      openWeeklyCheckInModal(_weeklyCheckInDeptId, false, _weeklyCheckInMode, false);
    }

    function ppWcSwitchWindowMode(nextMode) {
      captureWeeklyCheckInDraftsFromDOM();
      openWeeklyCheckInModal(_weeklyCheckInDeptId, false, nextMode, false);
    }

    function ppWcAddExtraProject() {
      captureWeeklyCheckInDraftsFromDOM();
      const sel = document.getElementById('mWcAddProjSelect');
      const v = sel ? sel.value : '';
      if (!v) return;
      if (!_weeklyCheckInExtraProjs.includes(v)) _weeklyCheckInExtraProjs.push(v);
      openWeeklyCheckInModal(_weeklyCheckInDeptId, false, _weeklyCheckInMode, false);
    }

    function resolveWeeklyCheckInDeptId(db, preDeptId = '') {
      const sortedDepts = getSortedDepartments(db);
      if (!sortedDepts.length) return '';
      if (preDeptId && sortedDepts.some(d => d.id === preDeptId)) return preDeptId;
      if (typeof ppGetAuthSession === 'function' && globalThis.__ppHealthBurnTestApi?.resolveUserDepartment) {
        const sess = ppGetAuthSession();
        if (sess && sess.mode === 'user' && sess.userId) {
          const userRec = (db.accessControl?.users || []).find(u => u && u.id === sess.userId);
          const matched = userRec ? globalThis.__ppHealthBurnTestApi.resolveUserDepartment(userRec, db) : null;
          if (matched && sortedDepts.some(d => d.id === matched.id)) return matched.id;
        }
      }
      if (ui.filterDept && ui.filterDept !== 'all' && sortedDepts.some(d => d.id === ui.filterDept)) {
        return ui.filterDept;
      }
      return sortedDepts[0].id;
    }

    function openWeeklyCheckInModal(preDeptId = '', resetExtras = true, windowMode = 'monday', resetDrafts = null) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      const sortedDepts = getSortedDepartments(db);
      const activeProjs = getSortedProjects(db).filter(p => !p.archived);
      if (!sortedDepts.length || !activeProjs.length) {
        showToast('Please add at least one Department and active Project in Setup first.', 'warning');
        return;
      }
      const shouldResetDrafts = resetDrafts !== null ? Boolean(resetDrafts) : Boolean(resetExtras);
      if (resetExtras) _weeklyCheckInExtraProjs = [];
      if (shouldResetDrafts) _weeklyCheckInDrafts = {};

      const deptId = resolveWeeklyCheckInDeptId(db, preDeptId);
      const deptObj = sortedDepts.find(d => d.id === deptId) || sortedDepts[0];
      const useForward = windowMode === 'forward';
      const modeArg = useForward ? 'forward' : 'monday';
      _weeklyCheckInDeptId = deptId;
      _weeklyCheckInMode = modeArg;

      const curWk = getCurrentWeekKey();
      const prevWk = addWeeksToWeekKey(curWk, -1);
      const nextWk = addWeeksToWeekKey(curWk, 1);
      const weeks = useForward ? [curWk, nextWk] : [prevWk, curWk];
      const weekLabels = useForward ? ['This Week', 'Next Week'] : ['Last Week', 'This Week'];

      const deptTheme = getFilledCardTheme(deptObj.color || '#0d9488');
      const readinessHtml = typeof ppRenderDeptReadinessDotHtml === 'function'
        ? ppRenderDeptReadinessDotHtml(deptObj, db, false)
        : '';

      const hasActivity = (pId) => weeks.some(wk => {
        const al = getAllocationForPeriod(deptId, pId, wk, 'week', db.allocations);
        const cmt = (db.comments && db.comments[getCommentKey(deptId, pId, wk)]) || '';
        const tks = typeof ppGetCellTasks === 'function' ? ppGetCellTasks(deptId, pId, wk, 'week', db) : [];
        const dKey = `${deptId}::${pId}::${wk}`;
        const hasDraft = Boolean(_weeklyCheckInDrafts[dKey] && (_weeklyCheckInDrafts[dKey].queuedTasks?.length || _weeklyCheckInDrafts[dKey].comment || _weeklyCheckInDrafts[dKey].fte));
        return al.hasData || String(cmt).trim().length > 0 || tks.length > 0 || hasDraft;
      });

      const includedIds = new Set(activeProjs.filter(p => hasActivity(p.id) || _weeklyCheckInExtraProjs.includes(p.id)).map(p => p.id));
      if (includedIds.size === 0 && activeProjs.length > 0) {
        activeProjs.slice(0, Math.min(2, activeProjs.length)).forEach(p => includedIds.add(p.id));
      }
      const listedProjs = activeProjs.filter(p => includedIds.has(p.id));
      const remainingProjs = activeProjs.filter(p => !includedIds.has(p.id));

      const cardsHtml = listedProjs.map(p => {
        const isAdm = isNonFteProject(p);
        const projColor = /^#[0-9a-fA-F]{6}$/.test(String(p.color || '')) ? p.color : '#0d9488';
        const projTheme = getFilledCardTheme(projColor);
        const weekColsHtml = weeks.map((wk, idx) => {
          const hdr = formatPeriodHeader(wk, 'week');
          const cellKey = `${deptId}::${p.id}::${wk}`;
          const draft = _weeklyCheckInDrafts[cellKey] || null;
          const al = getAllocationForPeriod(deptId, p.id, wk, 'week', db.allocations);
          const origFteStr = al.hasData ? String(Math.round(fteToDisplayValue(al.avgFte, wk, 'week') * 100) / 100) : '';
          const fteVal = draft && draft.fte !== undefined ? draft.fte : origFteStr;
          const origCmt = (db.comments && db.comments[getCommentKey(deptId, p.id, wk)]) || '';
          const cmtVal = draft && draft.comment !== undefined ? draft.comment : origCmt;
          const pendingNewVal = draft && draft.pendingInput !== undefined ? draft.pendingInput : '';

          const allCellTasks = typeof ppGetCellTasks === 'function'
            ? ppGetCellTasks(deptId, p.id, wk, 'week', db).filter(t => !t.dropped)
            : [];
          const liveTasks = allCellTasks.filter(t => !t.isMissedTrace);
          const missedTraces = allCellTasks.filter(t => t.isMissedTrace);

          const isCurrentWkCol = wk === curWk;
          const isPastWkCol = !isCurrentWkCol && wk < curWk;
          const isAdminUserWc = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
          const pastCheckLockedWc = isPastWkCol && !isAdminUserWc;

          const tasksHtml = liveTasks.map(t => {
            const isChecked = (draft && draft.taskChecks && Object.prototype.hasOwnProperty.call(draft.taskChecks, t.id))
              ? Boolean(draft.taskChecks[t.id])
              : Boolean(t.done);
            const rollBadge = Number(t.rollCount) > 0
              ? `<span class="pp-task-roll ${t.rollCount >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1'}">&#8635;${t.rollCount}</span>`
              : '';
            const blkBadge = t.blocked && !isChecked
              ? `<span class="pp-task-blocked-pill" title="${escapeHtml(t.blockerNote || 'Blocked')}">Blocked</span>`
              : '';
            const ownerBadge = t.owner
              ? `<span class="pp-task-owner-pill">@${escapeHtml(t.owner)}</span>`
              : '';
            return `
              <label class="flex items-start gap-1.5 text-[11px] text-slate-700 ${pastCheckLockedWc ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}">
                <input type="checkbox" data-wc-task-id="${escapeHtml(t.id)}" ${isChecked ? 'checked' : ''} ${pastCheckLockedWc ? 'disabled title="Past week — only Administrators can check or reopen this task"' : ''} class="mt-0.5 w-3.5 h-3.5 rounded ${pastCheckLockedWc ? 'cursor-not-allowed' : 'cursor-pointer'} shrink-0" />
                <span class="${isChecked ? 'line-through opacity-60' : 'font-medium'} flex-1 min-w-0 break-words">${escapeHtml(t.text)}</span>
                <span class="inline-flex items-center gap-1 shrink-0">${blkBadge}${ownerBadge}${rollBadge}</span>
              </label>`;
          }).join('');

          const tracesHtml = missedTraces.map(t => {
            const destShort = String(t.rolledToWeek || t.currentWeek || '').split('-')[1] || t.currentWeek || '';
            const missedWk = String(t.missedInWeek || wk || '');
            const traceCtrl = (isAdminUserWc && t.id && typeof ppAdminCheckMissedTask === 'function')
              ? `<input type="checkbox" class="pp-task-cb pp-task-cb-missed-admin shrink-0" data-missed-task-id="${escapeHtml(t.id)}" data-missed-week="${escapeHtml(missedWk)}"
                   onchange="ppAdminCheckMissedTask(this.dataset.missedTaskId, this.dataset.missedWeek, event)"
                   title="Admin: mark this missed task completed in ${escapeHtml(missedWk)}" aria-label="Admin complete missed task: ${escapeHtml(t.text)}" />`
              : `<span class="shrink-0">&#8618;</span>`;
            return `<div class="flex items-center justify-between gap-1.5 text-[10.5px] text-rose-700/80 italic opacity-85">
              <span class="inline-flex items-center gap-1.5 min-w-0 truncate">${traceCtrl}<span class="truncate">${escapeHtml(t.text)}</span></span>
              <span class="pp-task-missed-badge shrink-0">Missed &rarr; ${escapeHtml(destShort)}</span>
            </div>`;
          }).join('');

          const queuedTasks = (draft && Array.isArray(draft.queuedTasks)) ? draft.queuedTasks : [];
          const queuedHtml = queuedTasks.map((qt, qIdx) => `
            <div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-teal-50/90 border border-teal-200 text-[11px] text-teal-950">
              <input type="checkbox" ${qt.done ? 'checked' : ''} onchange="ppWcToggleQueuedTask('${escapeHtml(cellKey)}', ${qIdx})"
                aria-label="Mark queued task completed" class="w-3.5 h-3.5 rounded cursor-pointer shrink-0" />
              <span class="${qt.done ? 'line-through opacity-65' : 'font-semibold'} flex-1 min-w-0 break-words">${escapeHtml(qt.text)}</span>
              <span class="px-1 rounded bg-teal-600 text-white text-[9px] font-bold">New</span>
              <button type="button" onclick="ppWcRemoveQueuedTask('${escapeHtml(cellKey)}', ${qIdx})" aria-label="Remove queued task"
                class="w-4 h-4 rounded text-rose-600 hover:bg-rose-100 font-bold leading-none flex items-center justify-center shrink-0">&times;</button>
            </div>`).join('');

          const colToneCls = isCurrentWkCol ? 'pp-wc-col-now' : (isPastWkCol ? 'pp-wc-col-past' : 'pp-wc-col-next');
          const badgeToneCls = isCurrentWkCol
            ? 'bg-teal-600 text-white'
            : (isPastWkCol ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-violet-100 text-violet-900 border border-violet-300');

          const newTaskRowHtml = (isPastWkCol && !isAdminUserWc)
            ? `<div class="text-[10.5px] italic text-amber-800 px-1 py-0.5">Past week &mdash; read-only for non-administrators.</div>`
            : `<div class="flex items-center gap-1.5">
                <input type="text" data-wc-new-task="1" value="${escapeHtml(pendingNewVal)}" maxlength="300"
                  placeholder="+ Add weekly task (Enter or +)..."
                  onkeydown="if(event.key==='Enter'){event.preventDefault();ppWcQueueNewTask('${escapeHtml(cellKey)}');}"
                  class="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-slate-200/90 bg-white/95 text-[11px]" />
                <button type="button" onclick="ppWcQueueNewTask('${escapeHtml(cellKey)}')" title="Queue task into this week"
                  class="px-2 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-extrabold shrink-0">+</button>
              </div>`;

          return `
            <div class="p-3 rounded-xl border ${colToneCls} space-y-2" data-wc-cell data-wc-dept="${escapeHtml(deptId)}" data-wc-proj="${escapeHtml(p.id)}" data-wc-wk="${escapeHtml(wk)}">
              <div class="flex items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span class="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold ${badgeToneCls}">${weekLabels[idx]} &middot; ${escapeHtml(hdr.title)}</span>
                  <span class="font-medium text-[10.5px] text-slate-500">(${escapeHtml(hdr.dateRange)})</span>
                </div>
                ${isAdm ? '<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700 text-[9.5px] font-bold shrink-0">Non-FTE</span>' : `
                  <label class="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-700 shrink-0">
                    <span>${unitShortLabel()}:</span>
                    <input type="number" step="0.1" min="0" data-wc-fte="1" data-wc-orig="${escapeHtml(origFteStr)}" value="${escapeHtml(String(fteVal))}" placeholder="0" ${pastCheckLockedWc ? 'disabled readonly' : ''}
                      class="w-16 px-1.5 py-0.5 rounded-lg border border-slate-300 ${pastCheckLockedWc ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'} text-[11px] font-extrabold text-center shadow-2xs" />
                  </label>`}
              </div>
              <textarea data-wc-comment="1" data-wc-orig="${escapeHtml(origCmt)}" data-bullet-notes="true" rows="2" ${pastCheckLockedWc ? 'disabled readonly' : ''} placeholder="${pastCheckLockedWc ? 'Past week — read-only' : 'Comments / progress notes for ' + escapeHtml(hdr.title) + '...'}"
                class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200/90 ${pastCheckLockedWc ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white/95'} text-xs leading-relaxed">${escapeHtml(cmtVal)}</textarea>
              ${(tasksHtml || tracesHtml || queuedHtml) ? `<div class="space-y-1 pt-0.5">${tasksHtml}${queuedHtml}${tracesHtml}</div>` : ''}
              ${newTaskRowHtml}
            </div>`;
        }).join('');

        const statusCls = p.status === 'At Risk'
          ? 'bg-rose-100 text-rose-800 border-rose-200'
          : (p.status === 'Active' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200');

        return `
          <div class="pp-wc-proj-card rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs" style="border-left:5px solid ${escapeHtml(projColor)}">
            <div class="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100"
              style="background:linear-gradient(90deg, ${escapeHtml(projColor)}1c 0%, rgba(248,250,252,0.4) 85%);">
              <div class="flex items-center gap-2 min-w-0">
                <span class="px-2 py-0.5 rounded-md font-mono text-[10.5px] font-extrabold shadow-2xs shrink-0"
                  style="background:${escapeHtml(projTheme.bg)}; color:${escapeHtml(projTheme.text)};">${escapeHtml(p.code)}</span>
                <span class="font-extrabold text-slate-900 text-xs truncate">${escapeHtml(p.name)}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                ${p.status && !isAdm ? `<span class="px-1.5 py-0.5 rounded-full border text-[9.5px] font-bold ${statusCls}">${escapeHtml(p.status)}</span>` : ''}
                ${p.tentative ? '<span class="px-1.5 py-0.5 rounded-full bg-violet-100 border border-violet-200 text-violet-800 text-[9.5px] font-bold">Pipeline</span>' : ''}
                ${isAdm ? '<span class="px-1.5 py-0.5 rounded-full bg-sky-100 border border-sky-200 text-sky-800 text-[9.5px] font-bold">Admin &middot; Non-FTE</span>' : ''}
              </div>
            </div>
            <div class="p-3 grid grid-cols-1 md:grid-cols-2 gap-2.5">${weekColsHtml}</div>
          </div>`;
      }).join('');

      const addProjSelectHtml = remainingProjs.length > 0 ? `
        <div class="flex items-center gap-2">
          <label for="mWcAddProjSelect" class="sr-only">Add project to weekly check-in</label>
          <select id="mWcAddProjSelect" class="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium">
            <option value="">+ Add another project to this check-in...</option>
            ${remainingProjs.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(formatProjectOptionLabel(p))}</option>`).join('')}
          </select>
          <button type="button" onclick="ppWcAddExtraProject()"
            class="px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition">+ Add Project</button>
        </div>` : '';

      const deptTintColor = /^#[0-9a-fA-F]{6}$/.test(String(deptObj.color || '')) ? deptObj.color : '#0d9488';

      showModal(`
        <div data-pp-weekly-checkin-modal="1" class="text-xs overflow-hidden rounded-2xl">
          <div class="pp-wc-header px-5 pt-4 pb-3.5 border-b border-slate-200/80 space-y-3"
            style="background:linear-gradient(135deg, ${escapeHtml(deptTintColor)}22 0%, rgba(13, 148, 136, 0.08) 55%, rgba(99, 102, 241, 0.08) 100%);">
            <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex items-start gap-2.5 min-w-0">
                <span class="px-2.5 py-1 rounded-xl font-mono text-xs font-extrabold shadow-xs shrink-0"
                  style="background:${escapeHtml(deptTheme.bg)}; color:${escapeHtml(deptTheme.text)};">${escapeHtml(deptObj.code)}</span>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 id="modalTitle" class="text-base font-extrabold text-slate-900">Weekly Check-In &mdash; ${escapeHtml(deptObj.name)}</h2>
                    ${readinessHtml}
                  </div>
                  <p class="text-[11px] text-slate-600 mt-0.5">${deptObj.manager ? `Lead: <strong>${escapeHtml(deptObj.manager)}</strong> &middot; ` : ''}Comments, deliverables &amp; optional ${unitShortLabel()} across ${useForward ? 'This Week & Next Week' : 'Last Week & This Week'}.</p>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Check-in week window" class="inline-flex rounded-xl bg-white/85 p-0.5 border border-slate-200/90 shadow-2xs">
                  <button type="button" onclick="ppWcSwitchWindowMode('monday')" aria-pressed="${!useForward ? 'true' : 'false'}"
                    class="px-2.5 py-1 rounded-lg text-[11px] ${!useForward ? 'font-extrabold bg-indigo-600 text-white shadow-2xs' : 'font-semibold text-slate-600 hover:text-slate-900'}">Last &amp; This Wk</button>
                  <button type="button" onclick="ppWcSwitchWindowMode('forward')" aria-pressed="${useForward ? 'true' : 'false'}"
                    class="px-2.5 py-1 rounded-lg text-[11px] ${useForward ? 'font-extrabold bg-indigo-600 text-white shadow-2xs' : 'font-semibold text-slate-600 hover:text-slate-900'}">This &amp; Next Wk</button>
                </div>
                <select id="mWcDeptSelect" aria-label="Department" onchange="openWeeklyCheckInModal(this.value, true, '${modeArg}', true)"
                  class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 shadow-2xs">
                  ${sortedDepts.map(d => `<option value="${escapeHtml(d.id)}" ${d.id === deptId ? 'selected' : ''}>${escapeHtml(d.name)} [${escapeHtml(d.code)}]</option>`).join('')}
                </select>
                <button type="button" aria-label="Close dialog" onclick="_weeklyCheckInDrafts={}; closeModal();" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-white/80 text-xl font-bold leading-none">&times;</button>
              </div>
            </div>
          </div>

          <div class="p-4 sm:p-5 space-y-3.5">
            <div class="space-y-3 max-h-[56dvh] overflow-y-auto pr-1">${cardsHtml}</div>
            ${addProjSelectHtml}

            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onclick="_weeklyCheckInDrafts={}; closeModal();" class="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition">Cancel</button>
              <button type="button" onclick="saveWeeklyCheckInModal()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs transition">Save Check-In Updates</button>
            </div>
          </div>
        </div>`, 'max-w-4xl');
    }

    function saveWeeklyCheckInModal() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const db = getActiveDB();
      const cells = Array.from(document.querySelectorAll('[data-wc-cell]'));
      if (!cells.length) {
        _weeklyCheckInDrafts = {};
        closeModal();
        return;
      }

      const commentChanges = [];
      const newTasks = [];
      const allocChanges = [];
      const taskToggles = [];
      const seenNewTaskKeys = new Set();

      cells.forEach(cell => {
        const deptId = cell.getAttribute('data-wc-dept');
        const projId = cell.getAttribute('data-wc-proj');
        const wk = cell.getAttribute('data-wc-wk');
        if (!deptId || !projId || !wk) return;
        if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(wk, 'week')) return;
        const cellKey = `${deptId}::${projId}::${wk}`;

        const cmtEl = cell.querySelector('[data-wc-comment]');
        if (cmtEl) {
          const prevCmt = cmtEl.getAttribute('data-wc-orig') || '';
          const nextCmt = String(cmtEl.value || '');
          if (nextCmt !== prevCmt) commentChanges.push({ deptId, projId, wk, nextCmt });
        }

        const draft = _weeklyCheckInDrafts[cellKey];
        if (draft && Array.isArray(draft.queuedTasks)) {
          draft.queuedTasks.forEach(qt => {
            const clean = String(qt?.text || '').trim().slice(0, 300);
            if (!clean) return;
            const dupKey = `${cellKey}::${clean}`;
            seenNewTaskKeys.add(dupKey);
            newTasks.push({ deptId, projId, wk, txt: clean, done: Boolean(qt.done) });
          });
        }

        const newTaskEl = cell.querySelector('[data-wc-new-task]');
        if (newTaskEl) {
          const txt = String(newTaskEl.value || '').trim().slice(0, 300);
          if (txt && !seenNewTaskKeys.has(`${cellKey}::${txt}`)) {
            newTasks.push({ deptId, projId, wk, txt, done: false });
          }
        }

        cell.querySelectorAll('[data-wc-task-id]').forEach(cb => {
          const tId = cb.getAttribute('data-wc-task-id');
          const taskRec = (db.allocationTasks || []).find(t => t && t.id === tId);
          if (taskRec && Boolean(cb.checked) !== Boolean(taskRec.done)) {
            taskToggles.push(tId);
          }
        });

        const fteEl = cell.querySelector('[data-wc-fte]');
        if (fteEl) {
          const origStr = String(fteEl.getAttribute('data-wc-orig') || '').trim();
          const curStr = String(fteEl.value ?? '').trim();
          if (curStr !== origStr) {
            if (curStr === '' && origStr !== '') {
              allocChanges.push({ deptId, projId, wk, rawVal: 0 });
            } else if (curStr !== '') {
              const num = parseFloat(curStr);
              if (!isNaN(num) && num >= 0) {
                allocChanges.push({ deptId, projId, wk, rawVal: num });
              }
            }
          }
        }
      });

      const touchedDepts = new Set();
      [...commentChanges, ...newTasks, ...allocChanges].forEach(x => { if (x && x.deptId) touchedDepts.add(x.deptId); });
      cells.forEach(c => { const dId = c.getAttribute('data-wc-dept'); if (dId) touchedDepts.add(dId); });

      const totalEdits = commentChanges.length + newTasks.length + allocChanges.length + taskToggles.length;
      if (totalEdits === 0) {
        if (typeof ppRecordDeptCheckIn === 'function') touchedDepts.forEach(dId => ppRecordDeptCheckIn(dId, db));
        _weeklyCheckInDrafts = {};
        if (typeof touchDBAndSave === 'function') touchDBAndSave();
        closeModal();
        renderAll();
        showToast('Check-In confirmed (no changes)', 'info');
        return;
      }

      pushUndoState('Weekly Check-In update');
      commentChanges.forEach(c => setCellProjectComment(c.deptId, c.projId, c.wk, c.nextCmt, db));
      allocChanges.forEach(a => {
        const fte = displayValueToFte(a.rawVal, a.wk, 'week', ui.manpowerUnit);
        setAllocationForPeriod(a.deptId, a.projId, a.wk, 'week', fte, db);
      });

      if (newTasks.length > 0 || taskToggles.length > 0) {
        if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
        const nowIso = new Date().toISOString();
        const curNowWk = getCurrentWeekKey();

        newTasks.forEach(nt => {
          const isDone = Boolean(nt.done);
          db.allocationTasks.push({
            id: typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            deptId: String(nt.deptId),
            projectId: String(nt.projId),
            originWeek: nt.wk,
            currentWeek: nt.wk,
            text: nt.txt,
            done: isDone,
            doneAt: isDone ? nowIso : '',
            doneWeek: isDone ? nt.wk : '',
            rollCount: 0,
            dropped: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        });

        taskToggles.forEach(tId => {
          const taskRec = db.allocationTasks.find(t => t && t.id === tId);
          if (!taskRec) return;
          taskRec.done = !taskRec.done;
          taskRec.dropped = false;
          taskRec.updatedAt = nowIso;
          if (taskRec.done) {
            taskRec.doneAt = nowIso;
            taskRec.doneWeek = curNowWk;
          } else {
            taskRec.doneAt = '';
            taskRec.doneWeek = '';
          }
        });

        if (typeof ppAutoRolloverAllocationTasks === 'function') ppAutoRolloverAllocationTasks(db);
      }

      if (typeof ppRecordDeptCheckIn === 'function') touchedDepts.forEach(dId => ppRecordDeptCheckIn(dId, db));

      _weeklyCheckInDrafts = {};
      recordChange('Comment', `Weekly Check-In saved (${commentChanges.length} note(s), ${newTasks.length + taskToggles.length} task update(s), ${allocChanges.length} allocation(s))`);
      triggerHaptic(10);
      closeModal();
      renderAll();
      showToast('Weekly Check-In saved', 'success', { undoable: true });
    }

    /* ---------- Variable Capacity Modal (Single or Date Range with Start & End) ---------- */

    function collectPeriodKeysInRange(startPk, endPk, unit) {
      const keys = [];
      if (!startPk) return keys;
      const safeEnd = (!endPk || endPk < startPk) ? startPk : endPk;
      let cur = startPk;
      let guard = 0;
      while (cur <= safeEnd && guard < 60) {
        keys.push(cur);
        if (cur === safeEnd) break;
        cur = unit === 'month' ? addMonthsToMonthKey(cur, 1) : addWeeksToWeekKey(cur, 1);
        guard++;
      }
      return keys;
    }

    function buildPeriodEndSelectOptionsHtml(startPk, unit, selectedEndPk = startPk, maxSpan = 26) {
      const opts = [];
      let cur = startPk;
      const limit = Math.max(maxSpan, collectPeriodKeysInRange(startPk, selectedEndPk, unit).length);
      let matched = false;
      for (let i = 1; i <= Math.min(52, limit); i++) {
        const h = formatPeriodHeader(cur, unit);
        const isSel = cur === selectedEndPk;
        if (isSel) matched = true;
        const unitLbl = unit === 'month' ? (i === 1 ? '1 mo' : `${i} mos`) : (i === 1 ? '1 wk' : `${i} wks`);
        opts.push(`<option value="${cur}" ${isSel ? 'selected' : ''}>${escapeHtml(h.title)} (${escapeHtml(h.dateRange)}) &bull; ${unitLbl}</option>`);
        cur = unit === 'month' ? addMonthsToMonthKey(cur, 1) : addWeeksToWeekKey(cur, 1);
      }
      if (!matched && opts.length > 0) {
        opts[0] = opts[0].replace('<option ', '<option selected ');
      }
      return opts.join('');
    }

    function formatPeriodRangeSummaryText(startPk, endPk, unit) {
      const pks = collectPeriodKeysInRange(startPk, endPk, unit);
      if (pks.length === 0) return '';
      const allWks = [];
      pks.forEach(pk => {
        const wks = unit === 'month' ? getWeeksInMonth(pk) : [pk];
        wks.forEach(w => { if (!allWks.includes(w)) allWks.push(w); });
      });
      allWks.sort((a, b) => a.localeCompare(b));
      const firstWk = allWks[0];
      const lastWk = allWks[allWks.length - 1];
      const dateSpan = (firstWk && lastWk) ? formatWeekSpanDateRange(firstWk, lastWk) : '';
      const spanLbl = pks.length === 1 ? pks[0] : `${pks[0]} → ${pks[pks.length - 1]}`;
      return `${spanLbl} (${allWks.length} wk${allWks.length === 1 ? '' : 's'}${dateSpan ? ' · ' + dateSpan : ''})`;
    }

    function syncCapacityModalEndOptions(preferredEndPk = '') {
      const startEl = document.getElementById('mCapStart');
      const endEl = document.getElementById('mCapEnd');
      const unitEl = document.getElementById('mCapUnit');
      const sumEl = document.getElementById('mCapRangeSummary');
      if (!startEl || !endEl || !unitEl) return;
      const unit = unitEl.value === 'month' ? 'month' : 'week';
      const startPk = startEl.value;
      let targetEnd = preferredEndPk || endEl.value || startPk;
      if (targetEnd < startPk) targetEnd = startPk;
      endEl.innerHTML = buildPeriodEndSelectOptionsHtml(startPk, unit, targetEnd, 26);
      if (sumEl) {
        sumEl.textContent = formatPeriodRangeSummaryText(startPk, endEl.value, unit);
      }
    }

    function updateCapacityModalSummary() {
      const startEl = document.getElementById('mCapStart');
      const endEl = document.getElementById('mCapEnd');
      const unitEl = document.getElementById('mCapUnit');
      const sumEl = document.getElementById('mCapRangeSummary');
      if (!startEl || !endEl || !unitEl || !sumEl) return;
      const unit = unitEl.value === 'month' ? 'month' : 'week';
      sumEl.textContent = formatPeriodRangeSummaryText(startEl.value, endEl.value, unit);
    }

    function setCapacityModalUnit(nextUnit) {
      const deptId = document.getElementById('mCapDept')?.value;
      const curStart = document.getElementById('mCapStart')?.value || '';
      const curUnit = document.getElementById('mCapUnit')?.value === 'month' ? 'month' : 'week';
      if (!deptId || nextUnit === curUnit) return;
      let nextStart = curStart;
      if (nextUnit === 'week' && /^\d{4}-\d{2}$/.test(curStart)) {
        nextStart = getWeeksInMonth(curStart)[0] || ui.startWeek;
      } else if (nextUnit === 'month' && /^\d{4}-W\d{2}$/.test(curStart)) {
        nextStart = getWeekOwningMonth(curStart);
      }
      openCapacityModal(deptId, nextStart, { timeUnit: nextUnit });
    }

    function openCapacityModal(deptId, periodKey, opts = {}) {
      if (!ppGuardModalAction((canTab, isWo) => canTab('data') || (canTab('matrix') && !isWo), 'Capacity overrides are restricted for your account.')) return;
      const db = getActiveDB();
      const dept = db.departments.find(d => d.id === deptId);
      if (!dept) return;

      let effectiveUnit = opts && opts.forceWeeks ? 'week' : ((opts && (opts.timeUnit === 'week' || opts.timeUnit === 'month')) ? opts.timeUnit : ui.timeUnit);
      let startPk = periodKey || (effectiveUnit === 'month' ? ui.startMonth : ui.startWeek);
      if (effectiveUnit === 'week' && /^\d{4}-\d{2}$/.test(startPk)) {
        startPk = getWeeksInMonth(startPk)[0] || ui.startWeek;
      } else if (effectiveUnit === 'month' && /^\d{4}-W\d{2}$/.test(startPk)) {
        effectiveUnit = 'week';
      }
      let endPk = opts && opts.endPeriod ? opts.endPeriod : startPk;
      if (endPk < startPk) endPk = startPk;

      const capObj = getDeptCapacityForPeriod(deptId, startPk, effectiveUnit, db);
      const startOpts = buildPeriodSelectOptions(startPk, effectiveUnit, 12, 36);
      const endOptsHtml = buildPeriodEndSelectOptionsHtml(startPk, effectiveUnit, endPk, 26);
      const summaryTxt = formatPeriodRangeSummaryText(startPk, endPk, effectiveUnit);

      const deptSpans = getGroupedCapacityOverrides(db, deptId);
      const existingOverridesHtml = deptSpans.length > 0
        ? `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
             <div class="flex items-center justify-between">
               <span class="font-bold text-slate-700">Active Overrides for ${escapeHtml(dept.name)} (${deptSpans.length})</span>
               <span class="text-[10px] text-slate-500">Base: ${dept.defaultCapacity} FTE</span>
             </div>
             <div class="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
               ${deptSpans.map(sp => {
                 const spanLbl = sp.startWk === sp.endWk ? sp.startWk : `${sp.startWk} → ${sp.endWk}`;
                 const dateSpan = formatWeekSpanDateRange(sp.startWk, sp.endWk);
                 const dSign = sp.deltaFte > 0 ? `+${sp.deltaFte}` : String(sp.deltaFte);
                 return `
                   <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80 text-[11px]">
                     <div class="min-w-0">
                       <span class="font-mono font-bold text-slate-800">${escapeHtml(spanLbl)}</span>
                       <span class="text-slate-400 ml-1">(${sp.weekKeys.length}w)</span>
                       <div class="text-[10px] text-slate-500">${escapeHtml(dateSpan)}</div>
                     </div>
                     <div class="flex items-center gap-1.5 shrink-0">
                       <span class="font-extrabold text-sky-700 tabular-nums">${sp.fte} FTE <span class="text-[10px] font-semibold text-slate-500">(${dSign})</span></span>
                       <button type="button" onclick="openCapacityModal('${deptId}', '${sp.startWk}', { forceWeeks: true, endPeriod: '${sp.endWk}' })"
                         class="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-[10px] transition">Edit</button>
                       <button type="button" onclick="confirmResetCapacityOverrideSpan('${deptId}', '${sp.startWk}', '${sp.endWk}', () => openCapacityModal('${deptId}', '${startPk}', { timeUnit: '${effectiveUnit}' }));"
                         class="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-[10px] transition">Reset</button>
                     </div>
                   </div>`;
               }).join('')}
             </div>
           </div>`
        : '';

      const unitBtnCls = (active) => active
        ? 'px-2.5 py-1 rounded-lg bg-white text-indigo-700 font-bold shadow-xs text-[11px] transition cursor-pointer'
        : 'px-2.5 py-1 rounded-lg text-slate-600 hover:text-slate-900 font-semibold text-[11px] transition cursor-pointer';

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 id="modalTitle" class="text-base font-bold text-slate-900">Variable Capacity — ${escapeHtml(dept.name)}</h2>
              <p class="text-[11px] text-slate-500 mt-0.5">Base capacity: <strong>${dept.defaultCapacity} FTE</strong>. Define exact start &amp; end range for hiring ramps, PTO dips, or contractors.</p>
            </div>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none shrink-0">&times;</button>
          </div>

          <input type="hidden" id="mCapDept" value="${deptId}" />
          <input type="hidden" id="mCapUnit" value="${effectiveUnit}" />

          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold text-slate-700">Override Granularity</span>
            <div class="inline-flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200" role="group" aria-label="Capacity override granularity">
              <button type="button" onclick="setCapacityModalUnit('week')" class="${unitBtnCls(effectiveUnit === 'week')}">ISO Weeks</button>
              <button type="button" onclick="setCapacityModalUnit('month')" class="${unitBtnCls(effectiveUnit === 'month')}">Months</button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mCapStart" class="block font-semibold text-slate-700 mb-1">Start ${effectiveUnit === 'month' ? 'Month' : 'ISO Week'}</label>
              <select id="mCapStart" onchange="syncCapacityModalEndOptions()" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${startOpts.map(o => `<option value="${o.key}" ${o.key === startPk ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="mCapEnd" class="block font-semibold text-slate-700 mb-1">End ${effectiveUnit === 'month' ? 'Month' : 'ISO Week'}</label>
              <select id="mCapEnd" onchange="updateCapacityModalSummary()" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${endOptsHtml}
              </select>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px]">
            <span class="text-slate-500 font-semibold">Selected Span</span>
            <span id="mCapRangeSummary" class="font-mono font-bold text-slate-800">${escapeHtml(summaryTxt)}</span>
          </div>

          <div>
            <label for="mCapValue" class="block font-semibold text-slate-700 mb-1">Overridden Capacity (FTE Rate)</label>
            <div class="flex items-center gap-1.5">
              <button type="button" aria-label="Decrease capacity" onclick="stepNumericInput('mCapValue', -0.25, 0, 1000, 2)"
                class="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">&minus;</button>
              <input id="mCapValue" type="number" inputmode="decimal" step="0.25" min="0" value="${Math.round(capObj.avgFte * 100) / 100}"
                class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
              <button type="button" aria-label="Increase capacity" onclick="stepNumericInput('mCapValue', 0.25, 0, 1000, 2)"
                class="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">+</button>
            </div>
          </div>

          ${existingOverridesHtml}

          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-[11px]">
            <span>Need a company-wide holiday or shutdown dip across teams?</span>
            <button type="button" onclick="openPeriodCapacityModal(document.getElementById('mCapStart')?.value || '${startPk}', { timeUnit: document.getElementById('mCapUnit')?.value || '${effectiveUnit}', initialMode: 'holiday' })"
              class="px-2.5 py-1 rounded-lg bg-white border border-sky-200 hover:bg-sky-100 text-sky-700 font-bold transition shrink-0">Holiday % Tool</button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="resetCapacityOverrideFromModal()" class="px-3 py-2.5 sm:py-2 rounded-xl text-amber-700 hover:bg-amber-50 font-semibold transition">Reset Range (${dept.defaultCapacity} FTE)</button>
            <div class="flex items-center gap-2">
              <button type="button" onclick="closeModal()" class="px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
              <button type="button" onclick="saveCapacityModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Capacity</button>
            </div>
          </div>
        </div>`, 'max-w-xl');
    }

    function saveCapacityModal() {
      if (!ppGuardModalAction((canTab, isWo) => canTab('data') || (canTab('matrix') && !isWo), 'Capacity overrides are restricted for your account.')) return;
      const db = getActiveDB();
      const deptId = document.getElementById('mCapDept').value;
      const unit = document.getElementById('mCapUnit')?.value === 'month' ? 'month' : 'week';
      const startPk = document.getElementById('mCapStart').value;
      const endPk = document.getElementById('mCapEnd').value || startPk;
      const val = parseFloat(document.getElementById('mCapValue').value);

      if (isNaN(val) || val < 0) { showToast('Enter a valid FTE capacity.', 'warning'); return; }

      const pks = collectPeriodKeysInRange(startPk, endPk, unit);
      if (pks.length === 0) { showToast('Select a valid start and end period.', 'warning'); return; }
      const isAdminCap = typeof ppIsAdminForPastLock !== 'function' || ppIsAdminForPastLock();
      const targetWks = [];
      pks.forEach(pk => {
        (unit === 'month' ? getWeeksInMonth(pk) : [pk]).forEach(wk => {
          if (isAdminCap || !(typeof ppIsPastWeekKey === 'function' && ppIsPastWeekKey(wk))) targetWks.push(wk);
        });
      });
      if (targetWks.length === 0) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('modify past capacity overrides');
        return;
      }

      const dept = db.departments.find(d => d.id === deptId);
      pushUndoState(`Update ${dept?.name || deptId} capacity`);
      targetWks.forEach(wk => { db.capacityOverrides[`${deptId}::${wk}`] = val; });

      const spanTxt = pks.length > 1 ? `${pks[0]} → ${pks[pks.length - 1]}` : pks[0];
      recordChange('Capacity', `${dept?.name || deptId} capacity set to ${val} FTE (${spanTxt})`, {
        entity: dept ? `[${dept.code}] ${dept.name}` : deptId,
        details: [{ field: 'Capacity Override', before: spanTxt, after: `${val} FTE` }],
      });
      closeModal();
      renderAll();
      showToast(`Variable capacity updated (${pks.length} ${unit}${pks.length === 1 ? '' : 's'})`, 'success', { undoable: true });
    }

    function resetCapacityOverrideFromModal() {
      if (!ppGuardModalAction((canTab, isWo) => canTab('data') || (canTab('matrix') && !isWo), 'Capacity overrides are restricted for your account.')) return;
      const db = getActiveDB();
      const deptId = document.getElementById('mCapDept').value;
      const unit = document.getElementById('mCapUnit')?.value === 'month' ? 'month' : 'week';
      const startPk = document.getElementById('mCapStart').value;
      const endPk = document.getElementById('mCapEnd').value || startPk;
      const pks = collectPeriodKeysInRange(startPk, endPk, unit);
      if (pks.length === 0) return;
      const isAdminCapRst = typeof ppIsAdminForPastLock !== 'function' || ppIsAdminForPastLock();
      const targetWks = [];
      pks.forEach(pk => {
        (unit === 'month' ? getWeeksInMonth(pk) : [pk]).forEach(wk => {
          if (isAdminCapRst || !(typeof ppIsPastWeekKey === 'function' && ppIsPastWeekKey(wk))) targetWks.push(wk);
        });
      });
      if (targetWks.length === 0) {
        if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('reset past capacity overrides');
        return;
      }

      const dept = db.departments.find(d => d.id === deptId);
      const spanTxt = pks.length > 1 ? `${pks[0]} → ${pks[pks.length - 1]}` : pks[0];
      openConfirmModal(
        'Reset Capacity Override Range',
        `Delete custom capacity overrides for "${dept?.name || deptId}" across ${spanTxt} and revert to default ${dept?.defaultCapacity ?? ''} FTE?`,
        'Reset Range',
        () => {
          pushUndoState(`Reset ${dept?.name || deptId} capacity`);
          targetWks.forEach(wk => { delete db.capacityOverrides[`${deptId}::${wk}`]; });
          recordChange('Capacity', `Reset ${dept?.name || deptId} capacity override (${spanTxt}) back to default`, {
            entity: dept ? `[${dept.code}] ${dept.name}` : deptId,
            details: [{ field: 'Capacity Override', before: spanTxt, after: `Default (${dept?.defaultCapacity ?? ''} FTE)` }],
          });
          closeModal();
          renderAll();
          showToast('Capacity reset to default', 'info', { undoable: true });
        }
      );
    }

    /* ---------- Department Modal & Cleanup ---------- */

    function isFinanceVaultLockedForEdits(db) {
      const finMeta = db?.settings?.financeVault;
      const finStatus = typeof window !== 'undefined' && typeof window.ppGetFinanceVaultStatus === 'function'
        ? window.ppGetFinanceVaultStatus()
        : null;
      return Boolean((finMeta && finMeta.enabled) && !(finStatus && finStatus.unlocked));
    }

    function buildPeopleSelectOptions(db, currentVal, placeholder = 'Optional — Select person') {
      const raw = (typeof window !== 'undefined' && typeof window.ppGetPeopleDirectory === 'function')
        ? window.ppGetPeopleDirectory()
        : (Array.isArray(db?.peopleDirectory) ? db.peopleDirectory : []);
      const list = raw
        .filter(p => p && String(p.name || '').trim())
        .slice()
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));
      const cur = String(currentVal || '').trim();
      const hasCur = cur && !list.some(p => String(p.name).trim() === cur);
      return [
        `<option value="">${escapeHtml(placeholder)}</option>`,
        ...list.map(p => {
          const name = String(p.name).trim();
          const code = String(p.code || '').trim().toUpperCase();
          const label = code ? `${name} [${code}]` : name;
          return `<option value="${escapeHtml(name)}" ${name === cur ? 'selected' : ''}>${escapeHtml(label)}</option>`;
        }),
        hasCur ? `<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>` : '',
      ].join('');
    }

    function openDeptModal(deptId = '') {
      if (typeof ppCanAccessTab === 'function' && !ppCanAccessTab('data')) {
        showToast('Setup & Data access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const d = db.departments.find(x => x.id === deptId);
      const color = d ? d.color : PALETTE[db.departments.length % PALETTE.length];
      const finLocked = isFinanceVaultLockedForEdits(db);

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">${d ? 'Edit Department' : 'New Department'}</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          <input type="hidden" id="mDeptId" value="${d ? d.id : ''}" />
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="sm:col-span-2">
              <label for="mDeptName" class="block font-semibold text-slate-700 mb-1">Department Name</label>
              <input id="mDeptName" type="text" value="${escapeHtml(d?.name || '')}" placeholder="e.g. Engineering" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold" />
            </div>
            <div>
              <label for="mDeptCode" class="block font-semibold text-slate-700 mb-1">Short Code</label>
              <input id="mDeptCode" type="text" maxlength="6" value="${escapeHtml(d?.code || '')}" placeholder="ENG" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono uppercase font-bold" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mDeptCap" class="block font-semibold text-slate-700 mb-1">Default Capacity (FTE)</label>
              <div class="flex items-center gap-1">
                <button type="button" aria-label="Decrease default capacity" onclick="stepNumericInput('mDeptCap', -0.5, 0, 1000, 2)"
                  class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">&minus;</button>
                <input id="mDeptCap" type="number" inputmode="decimal" step="0.5" min="0" value="${d ? d.defaultCapacity : 5}" class="w-full px-2 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center" />
                <button type="button" aria-label="Increase default capacity" onclick="stepNumericInput('mDeptCap', 0.5, 0, 1000, 2)"
                  class="w-9 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base transition shrink-0">+</button>
              </div>
            </div>
            <div>
              <label for="mDeptColor" class="block font-semibold text-slate-700 mb-1">Accent Color</label>
              <input id="mDeptColor" type="color" value="${color}" class="w-full h-10 rounded-xl border border-slate-200 cursor-pointer" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mDeptMgr" class="block font-semibold text-slate-700 mb-1">Manager</label>
              <select id="mDeptMgr" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50">
                ${buildPeopleSelectOptions(db, d?.manager || '', 'Optional — Select Manager')}
              </select>
            </div>
            <div>
              <label for="mDeptLead" class="block font-semibold text-slate-700 mb-1">Lead</label>
              <select id="mDeptLead" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50">
                ${buildPeopleSelectOptions(db, d?.lead || '', 'Optional — Select Lead')}
              </select>
            </div>
          </div>
          ${typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance() ? '' : `
          <div>
            <label for="mDeptDayRate" class="block font-semibold text-slate-700 mb-1">Blended Day Rate (${escapeHtml(getCurrencySymbol(db))}/day, optional)</label>
            <input id="mDeptDayRate" type="number" inputmode="decimal" min="0" step="25" value="${Number(d?.dayRate) > 0 ? d.dayRate : ''}" ${finLocked ? 'disabled title="Unlock Finance Vault first to edit day rates"' : ''} placeholder="${finLocked ? 'Unlock Finance Vault to view/edit rates' : 'Leave blank if cost tracking is not needed'}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold disabled:opacity-60" />
            ${finLocked ? '<div class="text-[10.5px] text-amber-700 font-semibold mt-1">Separate Finance Vault is locked — unlock it first to view or change day rates.</div>' : ''}
          </div>`}
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
            <button type="button" onclick="saveDeptModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Department</button>
          </div>
        </div>`);
    }

    function saveDeptModal() {
      if (typeof ppCanAccessTab === 'function' && !ppCanAccessTab('data')) {
        showToast('Setup & Data access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const id = document.getElementById('mDeptId').value;
      const name = document.getElementById('mDeptName').value.trim();
      const code = (document.getElementById('mDeptCode').value.trim() || name.slice(0, 3)).toUpperCase();
      const defaultCapacity = Math.max(0, parseFloat(document.getElementById('mDeptCap').value) || 0);
      const manager = String(document.getElementById('mDeptMgr')?.value || '').trim();
      const lead = String(document.getElementById('mDeptLead')?.value || '').trim();
      const color = document.getElementById('mDeptColor').value || '#4f46e5';
      const canFin = (typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance()) && !isFinanceVaultLockedForEdits(db);
      const existingDept = id ? db.departments.find(x => x.id === id) : null;
      const dayRate = canFin
        ? Math.max(0, parseFloat(document.getElementById('mDeptDayRate')?.value) || 0)
        : (Number(existingDept?.dayRate) || 0);

      if (!name) { showToast('Department name is required.', 'warning'); return; }

      pushUndoState(`${id ? 'Update' : 'Add'} department [${code}]`);
      const finVaultActive = Boolean(db?.settings?.financeVault?.enabled);
      const curSym = getCurrencySymbol(db);
      if (id) {
        const d = db.departments.find(x => x.id === id);
        const details = [];
        if (d) {
          if (d.name !== name) details.push({ field: 'Name', before: d.name, after: name });
          if (d.code !== code) details.push({ field: 'Code', before: d.code, after: code });
          if (Number(d.defaultCapacity) !== defaultCapacity) details.push({ field: 'Default Capacity', before: `${d.defaultCapacity} FTE`, after: `${defaultCapacity} FTE` });
          if ((d.manager || '') !== manager) details.push({ field: 'Manager', before: d.manager || '—', after: manager || '—' });
          if ((d.lead || '') !== lead) details.push({ field: 'Lead', before: d.lead || '—', after: lead || '—' });
          if (canFin && (Number(d.dayRate) || 0) !== dayRate) details.push({ field: 'Day Rate', before: `${curSym}${Number(d.dayRate) || 0}/d`, after: `${curSym}${dayRate}/d`, financial: true });
          Object.assign(d, { name, code, defaultCapacity, manager, lead, color, dayRate });
        }
        recordChange('Department', `Updated department [${code}] ${name} (${defaultCapacity} FTE${canFin && dayRate > 0 && !finVaultActive ? `, ${curSym}${dayRate}/d` : ''})`, { entity: `[${code}] ${name}`, details });
      } else {
        const details = [
          { field: 'Code', before: '—', after: code },
          { field: 'Name', before: '—', after: name },
          { field: 'Default Capacity', before: '—', after: `${defaultCapacity} FTE` },
          ...(manager ? [{ field: 'Manager', before: '—', after: manager }] : []),
          ...(lead ? [{ field: 'Lead', before: '—', after: lead }] : []),
          ...(canFin && dayRate > 0 ? [{ field: 'Day Rate', before: '—', after: `${curSym}${dayRate}/d`, financial: true }] : []),
        ];
        db.departments.push({ id: uid('d'), name, code, defaultCapacity, manager, lead, color, dayRate });
        recordChange('Department', `Added department [${code}] ${name} (${defaultCapacity} FTE${canFin && dayRate > 0 && !finVaultActive ? `, ${curSym}${dayRate}/d` : ''})`, { entity: `[${code}] ${name}`, details });
      }
      closeModal();
      renderAll();
      showToast('Department saved', 'success', { undoable: true });
    }

    function deleteDept(id) {
      if (typeof ppCanAccessTab === 'function' && !ppCanAccessTab('data')) {
        showToast('Setup & Data access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const d = db.departments.find(x => x.id === id);
      if (!d) return;
      openConfirmModal('Delete Department', `Delete "${d.name}" and remove all its allocations, comments, and capacity overrides?`, 'Delete', () => {
        pushUndoState(`Delete department [${d.code}]`);
        db.departments = db.departments.filter(x => x.id !== id);
        Object.keys(db.allocations || {}).forEach(k => { if (k.startsWith(`${id}::`)) delete db.allocations[k]; });
        Object.keys(db.capacityOverrides || {}).forEach(k => { if (k.startsWith(`${id}::`)) delete db.capacityOverrides[k]; });
        Object.keys(db.comments || {}).forEach(k => { if (k.startsWith(`${id}::`)) delete db.comments[k]; });
        if (Array.isArray(db.allocationTasks)) db.allocationTasks = db.allocationTasks.filter(t => t && t.deptId !== id);
        if (Array.isArray(db.milestones)) db.milestones.forEach(m => { if (m && m.deptId === id) m.deptId = ''; });
        if (db.settings && db.settings.deptLastCheckIn && id in db.settings.deptLastCheckIn) delete db.settings.deptLastCheckIn[id];
        if (db.accessControl && Array.isArray(db.accessControl.users)) {
          db.accessControl.users.forEach(u => { if (u && u.defaultDeptId === id) u.defaultDeptId = ''; });
        }
        if (Array.isArray(db.peopleDirectory)) {
          db.peopleDirectory.forEach(p => { if (p && p.deptId === id) p.deptId = ''; });
        }
        if (ui.filterDept === id) ui.filterDept = 'all';
        recordChange('Department', `Deleted department [${d.code}] ${d.name}`);
        renderAll();
        showToast('Department deleted', 'info', { undoable: true });
      });
    }

    /* ---------- Project Modal & Cleanup ---------- */

    function syncProjectModalCategory() {
      const cat = document.getElementById('mProjCategory')?.value || 'standard';
      const isAdmin = cat === 'admin';
      const budRow = document.getElementById('mProjBudgetRow');
      const admInfo = document.getElementById('mProjAdminInfo');
      if (budRow) budRow.classList.toggle('hidden', isAdmin);
      if (admInfo) admInfo.classList.toggle('hidden', !isAdmin);
    }

    function openProjectModal(projId = '') {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
        showToast('Projects access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const p = db.projects.find(x => x.id === projId);
      const color = p ? p.color : PALETTE[(db.projects.length + 2) % PALETTE.length];
      const curCategory = isNonFteProject(p) ? 'admin' : (p?.tentative ? 'tentative' : 'standard');
      const isAdmin = curCategory === 'admin';
      const canFin = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">${p ? 'Edit Project' : 'New Project'}</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          <input type="hidden" id="mProjId" value="${p ? p.id : ''}" />
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="sm:col-span-2">
              <label for="mProjName" class="block font-semibold text-slate-700 mb-1">Project Name</label>
              <input id="mProjName" type="text" value="${escapeHtml(p?.name || '')}" placeholder="e.g. Project Nova or Dept Admin / Meetings" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold" />
            </div>
            <div>
              <label for="mProjCode" class="block font-semibold text-slate-700 mb-1">Project Code</label>
              <input id="mProjCode" type="text" maxlength="8" value="${escapeHtml(p?.code || '')}" placeholder="NVA" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono uppercase font-bold" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label for="mProjCategory" class="block font-semibold text-slate-700 mb-1">Category</label>
              <select id="mProjCategory" onchange="syncProjectModalCategory()" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold">
                <option value="standard" ${curCategory === 'standard' ? 'selected' : ''}>Committed (FTE)</option>
                <option value="tentative" ${curCategory === 'tentative' ? 'selected' : ''}>Pipeline / Tentative</option>
                <option value="admin" ${curCategory === 'admin' ? 'selected' : ''}>Admin (Non-FTE)</option>
              </select>
            </div>
            <div>
              <label for="mProjStatus" class="block font-semibold text-slate-700 mb-1">Status</label>
              <select id="mProjStatus" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${['Active', 'Planned', 'At Risk', 'On Hold', 'Completed'].map(s => `<option ${p?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="mProjPriority" class="block font-semibold text-slate-700 mb-1">Priority</label>
              <select id="mProjPriority" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${['Critical', 'High', 'Medium', 'Low'].map(pr => `<option ${(p?.priority || 'Medium') === pr ? 'selected' : ''}>${pr}</option>`).join('')}
              </select>
            </div>
          </div>
          <div id="mProjAdminInfo" class="${isAdmin ? '' : 'hidden'} p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-[11px] leading-relaxed">
            <strong>Admin (Non-FTE) Category:</strong> Requires no FTE input and never affects department utilisation %, bottlenecks, or cost burn. Ideal for logging expected departmental issues, risks, and requested meetings inside each period.
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div class="sm:col-span-2">
              <label for="mProjOwner" class="block font-semibold text-slate-700 mb-1">Project Owner</label>
              <input id="mProjOwner" type="text" value="${escapeHtml(p?.owner || '')}" placeholder="Optional" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50" />
            </div>
            <div class="sm:col-span-2">
              <label for="mProjTechLead" class="block font-semibold text-slate-700 mb-1">Technical Lead</label>
              <input id="mProjTechLead" type="text" value="${escapeHtml(p?.techLead || '')}" placeholder="Optional" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50" />
            </div>
            <div>
              <label for="mProjColor" class="block font-semibold text-slate-700 mb-1">Color Tag</label>
              <input id="mProjColor" type="color" value="${color}" class="w-full h-10 rounded-xl border border-slate-200 cursor-pointer" />
            </div>
          </div>
          <div id="mProjBudgetRow" class="${isAdmin ? 'hidden' : ''} grid grid-cols-1 ${canFin ? 'sm:grid-cols-2' : ''} gap-3">
            <div>
              <label for="mProjBudget" class="block font-semibold text-slate-700 mb-1">Effort Budget (Person-Days, optional)</label>
              <input id="mProjBudget" type="number" inputmode="decimal" min="0" step="5" value="${Number(p?.budgetDays) > 0 ? p.budgetDays : ''}" placeholder="e.g. 120" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold" />
            </div>
            ${canFin ? (() => {
              const finLocked = isFinanceVaultLockedForEdits(db);
              return `
            <div>
              <label for="mProjBudgetCost" class="block font-semibold text-slate-700 mb-1">Cost Budget (${escapeHtml(getCurrencySymbol(db))}, optional)</label>
              <input id="mProjBudgetCost" type="number" inputmode="decimal" min="0" step="1000" value="${Number(p?.budgetCost) > 0 ? p.budgetCost : ''}" ${finLocked ? 'disabled title="Unlock Finance Vault first to edit cost budgets"' : ''} placeholder="${finLocked ? 'Unlock Finance Vault to view/edit' : 'e.g. 150000'}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold disabled:opacity-60" />
              ${finLocked ? '<div class="text-[10.5px] text-amber-700 font-semibold mt-1">Separate Finance Vault is locked — unlock it first to change cost budgets.</div>' : ''}
            </div>`;
            })() : ''}
          </div>
          <label class="inline-flex items-center gap-2 px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer select-none w-full">
            <input id="mProjArchived" type="checkbox" ${p?.archived ? 'checked' : ''} class="rounded text-indigo-600" />
            <span class="font-semibold text-slate-700">Archive (hide from active Roadmap)</span>
          </label>
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
            <button type="button" onclick="saveProjectModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Project</button>
          </div>
        </div>`);
    }

    function saveProjectModal() {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
        showToast('Projects access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const id = document.getElementById('mProjId').value;
      const name = document.getElementById('mProjName').value.trim();
      const code = (document.getElementById('mProjCode').value.trim() || name.slice(0, 3)).toUpperCase();
      const categoryVal = document.getElementById('mProjCategory')?.value || 'standard';
      const nonFte = categoryVal === 'admin';
      const tentative = categoryVal === 'tentative';
      const category = nonFte ? 'admin' : (tentative ? 'tentative' : 'standard');
      const status = document.getElementById('mProjStatus').value;
      const priority = document.getElementById('mProjPriority').value;
      const owner = document.getElementById('mProjOwner').value.trim();
      const techLead = (document.getElementById('mProjTechLead')?.value || '').trim();
      const color = document.getElementById('mProjColor').value || '#4f46e5';
      const budgetDays = nonFte ? 0 : Math.max(0, parseFloat(document.getElementById('mProjBudget')?.value) || 0);
      const canFin = (typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance()) && !isFinanceVaultLockedForEdits(db);
      const existingProj = id ? db.projects.find(x => x.id === id) : null;
      const budgetCost = nonFte ? 0 : (canFin ? Math.max(0, parseFloat(document.getElementById('mProjBudgetCost')?.value) || 0) : (Number(existingProj?.budgetCost) || 0));
      const archived = Boolean(document.getElementById('mProjArchived')?.checked);

      if (!name) { showToast('Project name is required.', 'warning'); return; }
      const dupCode = (db.projects || []).find(x => x && x.id !== id && String(x.code || '').trim().toUpperCase() === code);
      if (dupCode) {
        showToast(`Project code "${code}" is already used by "${dupCode.name}". Choose a unique code so PBS files never collide.`, 'warning');
        return;
      }

      const doCommitProject = () => {
        const prevCode = existingProj ? existingProj.code : '';
        pushUndoState(`${id ? 'Update' : 'Add'} project [${code}]`);
        if (id) {
          const p = db.projects.find(x => x.id === id);
          const pDetails = [];
          if (p) {
            const curSym = getCurrencySymbol(db);
            if (p.name !== name) pDetails.push({ field: 'Name', before: p.name, after: name });
            if (p.code !== code) pDetails.push({ field: 'Code', before: p.code, after: code });
            if (p.status !== status) pDetails.push({ field: 'Status', before: p.status, after: status });
            if (p.priority !== priority) pDetails.push({ field: 'Priority', before: p.priority, after: priority });
            if ((p.owner || '') !== owner) pDetails.push({ field: 'Owner', before: p.owner || '—', after: owner || '—' });
            if ((p.techLead || '') !== techLead) pDetails.push({ field: 'Technical Lead', before: p.techLead || '—', after: techLead || '—' });
            if ((Number(p.budgetDays) || 0) !== budgetDays) pDetails.push({ field: 'Budget Days', before: `${Number(p.budgetDays) || 0}d`, after: `${budgetDays}d` });
            if (canFin && (Number(p.budgetCost) || 0) !== budgetCost) pDetails.push({ field: 'Cost Budget', before: `${curSym}${Number(p.budgetCost) || 0}`, after: `${curSym}${budgetCost}`, financial: true });
            if (Boolean(p.archived) !== archived) pDetails.push({ field: 'Archived', before: p.archived ? 'Yes' : 'No', after: archived ? 'Yes' : 'No' });
            Object.assign(p, { name, code, status, priority, owner, techLead, color, budgetDays, budgetCost, tentative, nonFte, category, archived });
          }
          if (nonFte) {
            Object.keys(db.allocations || {}).forEach(k => { if (k.split('::')[1] === id) delete db.allocations[k]; });
          }
          db.projects = getSortedProjects(db);
          if (archived && ui.filterProj === id) ui.filterProj = 'all';
          if (archived && ui.spotlightProjId === id) ui.spotlightProjId = '';
          recordChange('Project', `Updated project [${code}] ${name} (${status}${nonFte ? ', Admin Non-FTE' : tentative ? ', pipeline' : ''}${techLead ? `, TL: ${techLead}` : ''}${budgetDays > 0 ? `, budget ${budgetDays}d` : ''}${archived ? ', archived' : ''})`, {
            entity: `[${code}] ${name}`,
            details: pDetails,
          });
          if (prevCode && prevCode !== code && typeof window !== 'undefined' && typeof window.ppOnProjectCodeRenamedForPbs === 'function') {
            window.ppOnProjectCodeRenamedForPbs(id, prevCode, code).catch(() => {});
          }
          if (prevCode && prevCode !== code && typeof window !== 'undefined' && typeof window.ppOnProjectCodeRenamedForGantt === 'function') {
            window.ppOnProjectCodeRenamedForGantt(id, prevCode, code).catch(() => {});
          }
        } else {
          const curSym = getCurrencySymbol(db);
          db.projects.push({ id: uid('p'), name, code, status, priority, owner, techLead, color, budgetDays, budgetCost, tentative, nonFte, category, archived });
          db.projects = getSortedProjects(db);
          recordChange('Project', `Added project [${code}] ${name}${nonFte ? ' (Admin Non-FTE)' : tentative ? ' (pipeline)' : ''}${techLead ? ` (TL: ${techLead})` : ''}${budgetDays > 0 ? ` (budget ${budgetDays}d)` : ''}`, {
            entity: `[${code}] ${name}`,
            details: [
              { field: 'Code', before: '—', after: code },
              { field: 'Status', before: '—', after: status },
              ...(owner ? [{ field: 'Owner', before: '—', after: owner }] : []),
              ...(techLead ? [{ field: 'Technical Lead', before: '—', after: techLead }] : []),
              ...(budgetDays > 0 ? [{ field: 'Budget Days', before: '—', after: `${budgetDays}d` }] : []),
              ...(canFin && budgetCost > 0 ? [{ field: 'Cost Budget', before: '—', after: `${curSym}${budgetCost}`, financial: true }] : []),
            ],
          });
        }
        closeModal();
        renderAll();
        showToast('Project saved', 'success', { undoable: true });
      };

      if (id && nonFte) {
        const existingAllocKeys = Object.keys(db.allocations || {}).filter(k => k.split('::')[1] === id && Number(db.allocations[k]) > 0);
        if (existingAllocKeys.length > 0) {
          openConfirmModal(
            'Clear FTE Allocations?',
            `Switching "[${code}] ${name}" to Admin (Non-FTE) will delete all ${existingAllocKeys.length} existing weekly FTE allocation(s) and zero its budgets. Continue?`,
            'Switch & Clear Allocations',
            doCommitProject
          );
          return;
        }
      }
      doCommitProject();
    }

    function deleteProject(id) {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) {
        showToast('Projects access required.', 'warning');
        return;
      }
      const db = getActiveDB();
      const p = db.projects.find(x => x.id === id);
      if (!p) return;
      openConfirmModal('Delete Project', `Delete "[${p.code}] ${p.name}" along with its allocations, comments, and milestones?`, 'Delete', () => {
        pushUndoState(`Delete project [${p.code}]`);
        db.projects = db.projects.filter(x => x.id !== id);
        db.milestones = db.milestones.filter(m => m.projectId !== id);
        if (Array.isArray(db.externalCosts)) db.externalCosts = db.externalCosts.filter(c => c && c.projectId !== id);
        if (db.settings && Array.isArray(db.settings.externalCosts)) db.settings.externalCosts = db.settings.externalCosts.filter(c => c && c.projectId !== id);
        if (Array.isArray(db.allocationTasks)) db.allocationTasks = db.allocationTasks.filter(t => t && t.projectId !== id);
        Object.keys(db.allocations || {}).forEach(k => { if (k.split('::')[1] === id) delete db.allocations[k]; });
        Object.keys(db.comments || {}).forEach(k => { if (k.split('::')[1] === id) delete db.comments[k]; });
        if (ui.filterProj === id) ui.filterProj = 'all';
        if (ui.spotlightProjId === id) ui.spotlightProjId = '';
        recordChange('Project', `Deleted project [${p.code}] ${p.name}`);
        renderAll();
        showToast('Project deleted', 'info', { undoable: true });
      });
    }

    /* ---------- Milestone Modal ---------- */

    function openMilestoneModal(msId = '', preProjId = '', preDate = '', preDeptId = '') {
      if (!ppGuardModalAction((canTab, isWo) => canTab('projects') || canTab('data') || (canTab('matrix') && !isWo), 'Milestone editing is restricted for your account.')) return;
      const db = getActiveDB();
      if (db.projects.length === 0) {
        showToast('Please add a Project first before creating milestones.', 'warning');
        return;
      }
      const sortedProjs = getSortedProjects(db);
      const sortedDepts = getSortedDepartments(db);
      const ms = db.milestones.find(x => x.id === msId);
      const todayISO = new Date().toISOString().slice(0, 10);
      const selProj = ms ? ms.projectId : (preProjId || sortedProjs[0].id);
      const selDept = ms ? (ms.deptId || '') : preDeptId;
      const targetDate = ms ? ms.date : (preDate || todayISO);
      const baseDate = ms ? (ms.baselineDate || ms.date) : targetDate;

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">${ms ? 'Edit Milestone' : 'New Milestone'}</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          <input type="hidden" id="mMsId" value="${ms ? ms.id : ''}" />
          ${ms && (ms.externalSource === 'gantt' || String(ms.externalUid || '').startsWith('gantt:')) ? `
            <div class="p-2.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-[11px] flex flex-wrap items-center justify-between gap-2">
              <span><strong>Gantt-Driven Milestone:</strong> Linked to this project&rsquo;s local Gantt schedule &mdash; manual date edits may be overwritten on the next Gantt sync.</span>
              ${typeof openProjectGanttModal === 'function' ? `<button type="button" onclick="closeModal(); openProjectGanttModal('${ms.projectId}')" class="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-[10px] shrink-0">Open Gantt</button>` : ''}
            </div>` : (ms && (ms.externalSource === 'msproject' || String(ms.externalUid || '').startsWith('msp:')) ? `
            <div class="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-[11px]">
              <strong>MS Project XML Milestone:</strong> Tracked via MSP monitor &mdash; manual edits may be overwritten when the linked XML updates.
            </div>` : '')}
          <div>
            <label for="mMsTitle" class="block font-semibold text-slate-700 mb-1">Milestone Title</label>
            <input id="mMsTitle" type="text" value="${escapeHtml(ms?.title || '')}" placeholder="e.g. Beta Launch" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="mMsProj" class="block font-semibold text-slate-700 mb-1">Project</label>
              <select id="mMsProj" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${sortedProjs.map(p => `<option value="${p.id}" ${p.id === selProj ? 'selected' : ''}>${escapeHtml(formatProjectOptionLabel(p))}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="mMsDept" class="block font-semibold text-slate-700 mb-1">Owning Department (Optional)</label>
              <select id="mMsDept" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                <option value="">Auto (Active Depts)</option>
                ${sortedDepts.map(d => `<option value="${d.id}" ${d.id === selDept ? 'selected' : ''}>${escapeHtml(d.name)} [${escapeHtml(d.code)}]</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div class="flex items-center justify-between mb-1">
                <label for="mMsDate" class="block font-semibold text-slate-700">Target Date</label>
                <div class="inline-flex items-center gap-1 text-[10px]">
                  <button type="button" onclick="stepDateInput('mMsDate', -7)" title="Move earlier by 1 week" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition">&minus;1w</button>
                  <button type="button" onclick="stepDateInput('mMsDate', 7)" title="Move later by 1 week" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition">+1w</button>
                </div>
              </div>
              <input id="mMsDate" type="date" value="${targetDate}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono" />
            </div>
            <div>
              <label for="mMsBase" class="block font-semibold text-slate-700 mb-1">Baseline Date</label>
              <input id="mMsBase" type="date" value="${baseDate}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono" />
            </div>
            <div>
              <label for="mMsStatus" class="block font-semibold text-slate-700 mb-1">Status</label>
              <select id="mMsStatus" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium">
                ${['Pending', 'In Progress', 'At Risk', 'Completed'].map(st => `<option ${(ms?.status || 'Pending') === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
          </div>
          <div>
            <label for="mMsNotes" class="block font-semibold text-slate-700 mb-1">Notes</label>
            <input id="mMsNotes" type="text" value="${escapeHtml(ms?.notes || '')}" placeholder="Dependencies or drift reason..." class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50" />
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            ${ms ? `<button type="button" onclick="deleteMilestoneFromModal('${ms.id}')" class="px-3 py-2.5 sm:py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold">Delete</button>` : '<span></span>'}
            <div class="flex items-center gap-2">
              <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
              <button type="button" onclick="saveMilestoneModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Milestone</button>
            </div>
          </div>
        </div>`);
    }

    function saveMilestoneModal() {
      if (!ppGuardModalAction((canTab, isWo) => canTab('projects') || canTab('data') || (canTab('matrix') && !isWo), 'Milestone editing is restricted for your account.')) return;
      const db = getActiveDB();
      const id = document.getElementById('mMsId').value;
      const title = document.getElementById('mMsTitle').value.trim();
      const projectId = document.getElementById('mMsProj').value;
      const deptId = document.getElementById('mMsDept').value;
      const date = document.getElementById('mMsDate').value;
      const baselineDate = document.getElementById('mMsBase').value || date;
      const status = document.getElementById('mMsStatus').value;
      const notes = document.getElementById('mMsNotes').value.trim();

      if (!title || !date) { showToast('Title and target date are required.', 'warning'); return; }

      pushUndoState(`${id ? 'Update' : 'Add'} milestone "${title}"`);
      if (id) {
        const ms = db.milestones.find(x => x.id === id);
        const msDetails = [];
        if (ms) {
          if (ms.title !== title) msDetails.push({ field: 'Title', before: ms.title, after: title });
          if (ms.date !== date) msDetails.push({ field: 'Target Date', before: ms.date || '—', after: date });
          if ((ms.baselineDate || '') !== baselineDate) msDetails.push({ field: 'Baseline Date', before: ms.baselineDate || '—', after: baselineDate });
          if (ms.status !== status) msDetails.push({ field: 'Status', before: ms.status, after: status });
          Object.assign(ms, { title, projectId, deptId, date, baselineDate, status, notes });
        }
        recordChange('Milestone', `Updated milestone "${title}" (${date}, ${status})`, { entity: title, details: msDetails });
      } else {
        db.milestones.push({ id: uid('ms'), title, projectId, deptId, date, baselineDate, status, notes });
        recordChange('Milestone', `Added milestone "${title}" (${date})`, {
          entity: title,
          details: [
            { field: 'Target Date', before: '—', after: date },
            { field: 'Status', before: '—', after: status },
          ],
        });
      }
      closeModal();
      renderAll();
      showToast('Milestone saved', 'success', { undoable: true });
    }

    function deleteMilestoneFromModal(id) {
      if (!ppGuardModalAction((canTab, isWo) => canTab('projects') || canTab('data') || (canTab('matrix') && !isWo), 'Milestone editing is restricted for your account.')) return;
      const db = getActiveDB();
      const ms = db.milestones.find(x => x.id === id);
      if (!ms) return;
      openConfirmModal(
        'Delete Milestone',
        `Delete milestone "${ms.title}" (${ms.date || 'no date'})?`,
        'Delete Milestone',
        () => {
          pushUndoState(`Delete milestone "${ms.title}"`);
          db.milestones = db.milestones.filter(x => x.id !== id);
          recordChange('Milestone', `Deleted milestone "${ms.title}"`);
          closeModal();
          renderAll();
          showToast('Milestone deleted', 'info', { undoable: true });
        }
      );
    }

    /* ---------- Snapshot Modal & Actions ---------- */

    function openSnapshotModal() {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('sync') || ppCanAccessTab('health'))) {
        showToast('Health or Data & Sync access required to manage snapshots.', 'warning');
        return;
      }
      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">Save Baseline Snapshot</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          <div>
            <label for="mSnapName" class="block font-semibold text-slate-700 mb-1">Snapshot Name</label>
            <input id="mSnapName" type="text" placeholder="e.g. Q4 Steering Committee Plan" value="Plan Snapshot (${new Date().toISOString().slice(0, 10)})"
              class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold" />
          </div>
          <div>
            <label for="mSnapNotes" class="block font-semibold text-slate-700 mb-1">Notes (Optional)</label>
            <textarea id="mSnapNotes" rows="2" placeholder="Key assumptions or context..." class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"></textarea>
          </div>
          <label class="inline-flex items-center gap-2 cursor-pointer py-1">
            <input id="mSnapPinned" type="checkbox" class="rounded text-amber-600" />
            <span class="font-semibold text-slate-700">📌 Pin as protected baseline (exempt from rolling max-snapshots eviction)</span>
          </label>
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold">Cancel</button>
            <button type="button" onclick="saveSnapshotModal()" class="px-4 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Snapshot</button>
          </div>
        </div>`);
    }

    async function saveSnapshotModal() {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('sync') || ppCanAccessTab('health'))) {
        showToast('Health or Data & Sync access required to manage snapshots.', 'warning');
        return;
      }
      const db = getActiveDB();
      const name = document.getElementById('mSnapName').value.trim();
      const notes = document.getElementById('mSnapNotes').value.trim();
      const pinned = Boolean(document.getElementById('mSnapPinned')?.checked);
      if (!name) { showToast('Snapshot name is required.', 'warning'); return; }

      if (typeof window !== 'undefined' && window.ppAuditLogSidecar && typeof window.ppAuditLogSidecar.saveSnapshotAsEncryptedFile === 'function') {
        const res = await window.ppAuditLogSidecar.saveSnapshotAsEncryptedFile({ name, notes, pinned });
        if (!res || !res.ok) return;
        ui.compareSnapshotId = res.id;
        ui.compareTargetId = '__CURRENT__';
        recordChange('Snapshot', `Saved ${pinned ? 'pinned ' : ''}encrypted snapshot "${name}"`, {
          entity: name,
          details: [
            ...(res.fileName ? [{ field: 'File', before: '—', after: res.fileName }] : []),
            ...(res.manifest?.summary ? [{ field: 'Included', before: '—', after: `${res.manifest.summary.projects} projs, ${res.manifest.summary.pbsTrees} PBS, ${res.manifest.summary.ganttSchedules} Gantt` }] : []),
          ],
        });
        closeModal();
        renderAll();
        showToast(res.savedToFolder ? `Encrypted snapshot "${name}" saved to folder` : `Snapshot "${name}" saved`, 'success');
        return;
      }

      const snap = {
        id: uid('snap'),
        name,
        notes,
        pinned,
        createdAt: new Date().toISOString(),
        createdBy: ui.userName || 'Project Mgr',
        data: {
          allocations: JSON.parse(JSON.stringify(db.allocations)),
          capacityOverrides: JSON.parse(JSON.stringify(db.capacityOverrides)),
          comments: JSON.parse(JSON.stringify(db.comments || {})),
          milestones: JSON.parse(JSON.stringify(db.milestones)),
          allocationTasks: JSON.parse(JSON.stringify(db.allocationTasks || [])),
        }
      };
      db.snapshots.unshift(snap);
      ui.compareSnapshotId = snap.id;
      ui.compareTargetId = '__CURRENT__';
      recordChange('Snapshot', `Saved ${pinned ? 'pinned ' : ''}snapshot "${name}"`);
      closeModal();
      renderAll();
      showToast(`Snapshot "${name}" saved`, 'success');
    }

    function restoreSnapshot(id) {
      if (typeof ppHasAdminAccess === 'function' && !ppHasAdminAccess()) {
        showToast('Only Administrators can restore snapshots.', 'warning');
        return false;
      }
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('sync') || ppCanAccessTab('health'))) {
        showToast('Health or Data & Sync access required to manage snapshots.', 'warning');
        return false;
      }
      const db = getActiveDB();
      const snap = db.snapshots.find(s => s.id === id);
      if (!snap) return false;
      if ((snap.externalFile || (typeof window !== 'undefined' && window.ppAuditLogSidecar?.getCachedSnapshotPayload?.(id))) && typeof window !== 'undefined' && window.ppAuditLogSidecar?.restoreFullSnapshotById) {
        return window.ppAuditLogSidecar.restoreFullSnapshotById(id);
      }
      openConfirmModal('Restore Snapshot', `Restore allocations, variable capacities, comments, weekly tasks, and milestones from "${snap.name}"? Current unsaved changes will be replaced.`, 'Restore', () => {
        pushUndoState(`Restore snapshot "${snap.name}"`);
        db.allocations = JSON.parse(JSON.stringify(snap.data.allocations || {}));
        db.capacityOverrides = JSON.parse(JSON.stringify(snap.data.capacityOverrides || {}));
        db.comments = JSON.parse(JSON.stringify(snap.data.comments || {}));
        db.milestones = JSON.parse(JSON.stringify(snap.data.milestones || []));
        if (Array.isArray(snap.data.allocationTasks)) {
          db.allocationTasks = JSON.parse(JSON.stringify(snap.data.allocationTasks));
        }
        recordChange('Snapshot', `Restored roadmap state from snapshot "${snap.name}"`);
        renderAll();
        showToast(`Restored "${snap.name}"`, 'success', { undoable: true });
      }, { tone: 'primary' });
      return true;
    }

    function deleteSnapshot(id) {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('sync') || ppCanAccessTab('health'))) {
        showToast('Health or Data & Sync access required to manage snapshots.', 'warning');
        return;
      }
      const db = getActiveDB();
      const snap = db.snapshots.find(s => s.id === id);
      if (!snap) return;
      const pinnedWarn = snap.pinned ? ' This snapshot is PINNED as a protected baseline.' : '';
      openConfirmModal(
        snap.pinned ? 'Delete Pinned Baseline Snapshot?' : 'Delete Snapshot',
        `Delete snapshot "${snap.name}"?${pinnedWarn} You can undo this with Ctrl+Z.`,
        'Delete Snapshot',
        () => {
          pushUndoState(`Delete snapshot "${snap.name}"`, { includeSnapshots: true });
          db.snapshots = db.snapshots.filter(s => s.id !== id);
          if (ui.compareSnapshotId === id) ui.compareSnapshotId = '';
          if (ui.compareTargetId === id) ui.compareTargetId = '__CURRENT__';
          touchDBAndSave();
          renderAll();
          showToast(`Snapshot "${snap.name}" deleted`, 'info', { undoable: true });
        }
      );
    }

    function syncSnapshotBulkBar() {
      const listEl = document.getElementById('snapshotsList');
      if (!listEl) return;
      const allCb = listEl.querySelector('#ppSnapSelectAll');
      const rowCbs = Array.from(listEl.querySelectorAll('[data-pp-sel-snap]'));
      const checked = rowCbs.filter(cb => cb.checked);
      if (allCb) {
        allCb.checked = rowCbs.length > 0 && checked.length === rowCbs.length;
        allCb.indeterminate = checked.length > 0 && checked.length < rowCbs.length;
      }
      const actions = listEl.querySelector('#ppSnapBulkActions');
      const cnt = listEl.querySelector('#ppSnapBulkCount');
      if (actions) actions.classList.toggle('hidden', checked.length === 0);
      if (cnt) cnt.textContent = `${checked.length} selected`;
    }

    function toggleSelectAllSnapshots(checked) {
      const listEl = document.getElementById('snapshotsList');
      if (!listEl) return;
      listEl.querySelectorAll('[data-pp-sel-snap]').forEach(cb => { cb.checked = Boolean(checked); });
      syncSnapshotBulkBar();
    }

    function clearSnapshotSelection() {
      toggleSelectAllSnapshots(false);
    }

    function confirmBulkDeleteSnapshots() {
      if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('sync') || ppCanAccessTab('health'))) {
        showToast('Health or Data & Sync access required to manage snapshots.', 'warning');
        return;
      }
      const listEl = document.getElementById('snapshotsList');
      if (!listEl) return;
      const ids = Array.from(listEl.querySelectorAll('[data-pp-sel-snap]:checked'))
        .map(cb => cb.getAttribute('data-pp-sel-snap'))
        .filter(Boolean);
      if (!ids.length) return;
      const db = getActiveDB();
      const idSet = new Set(ids);
      const targets = (db.snapshots || []).filter(s => idSet.has(s.id));
      if (!targets.length) return;
      const pinnedCount = targets.filter(s => s.pinned).length;
      const pinnedWarn = pinnedCount > 0 ? ` Includes ${pinnedCount} PINNED baseline snapshot${pinnedCount === 1 ? '' : 's'}.` : '';
      openConfirmModal(
        `Delete ${targets.length} Snapshot${targets.length === 1 ? '' : 's'}?`,
        `Delete ${targets.length} selected snapshot${targets.length === 1 ? '' : 's'}?${pinnedWarn} You can undo this with Ctrl+Z.`,
        `Delete Selected (${targets.length})`,
        () => {
          pushUndoState(`Delete ${targets.length} snapshot${targets.length === 1 ? '' : 's'}`, { includeSnapshots: true });
          db.snapshots = (db.snapshots || []).filter(s => !idSet.has(s.id));
          if (idSet.has(ui.compareSnapshotId)) ui.compareSnapshotId = '';
          if (idSet.has(ui.compareTargetId)) ui.compareTargetId = '__CURRENT__';
          recordChange('Snapshot', `Bulk deleted ${targets.length} snapshot(s)`);
          renderAll();
          showToast(`Deleted ${targets.length} snapshot${targets.length === 1 ? '' : 's'}`, 'info', { undoable: true });
        }
      );
    }

    async function confirmClearCurrentData() {
      const isDemo = Boolean(ui.demoMode);
      const modeName = isDemo ? 'Demo Sandbox' : 'Live Company Database';
      if (!isDemo) {
        const hasUsers = Array.isArray(liveDB?.accessControl?.users) && liveDB.accessControl.users.length > 0;
        const isNamed = typeof ppIsNamedUser === 'function' && ppIsNamedUser();
        const hasAdmin = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
        if (!hasAdmin || (isNamed && hasUsers)) {
          showToast('Only the Main Administrator can clear the entire Live Company Database (which also removes team user logins). Use "Clear Plan (Keep Setup & Data)" instead.', 'warning');
          return;
        }
      }
      const linkedNote = (!isDemo && linkedFileHandle)
        ? `\n\nWarning: This will also overwrite your linked shared file "${linkedFileHandle.name}".`
        : '';
      const usersNote = (!isDemo && Array.isArray(liveDB?.accessControl?.users) && liveDB.accessControl.users.length > 0)
        ? `\n\nThis will also remove all ${liveDB.accessControl.users.length} team user login(s) and reset permissions.`
        : '';
      const hasEnc = !isDemo && typeof ppSyncPassphrase === 'string' && ppSyncPassphrase.length >= 8;
      const adminSlot = hasEnc ? (liveDB?.accessControl?.adminKeySlot || null) : null;
      const verifyAdminFn = (adminSlot && typeof ppUnwrapAdminMainKey === 'function')
        ? async (pw) => {
            try {
              const unwrapped = await ppUnwrapAdminMainKey(adminSlot, pw);
              return unwrapped === ppSyncPassphrase;
            } catch (_e) {
              return false;
            }
          }
        : null;
      const expectedPass = (hasEnc && !verifyAdminFn) ? ppSyncPassphrase : '';

      const ok = isDemo
        ? await ppConfirmAction({
            title: `Clear ${modeName}`,
            message: `Erase all departments, projects, allocations, milestones, and snapshots in the ${modeName}?`,
            confirmLabel: 'Clear Sandbox',
          })
        : await ppConfirmWithPassword({
            title: `Clear ${modeName}`,
            message: `This will permanently erase ALL departments, projects, allocations, milestones, and snapshots in the ${modeName}.${usersNote}${linkedNote}`,
            confirmLabel: 'Clear Entire Database',
            expectedPassword: expectedPass,
            verifyFn: verifyAdminFn,
            requireWord: 'CLEAR',
          });
      if (!ok) return;

      clearUndoHistory();
      if (isDemo) {
        demoDB = createEmptyDB();
      } else {
        if (typeof window !== 'undefined') {
          window.ppLockFinanceVaultSilently?.(true);
          window.ppClearPbsMemoryAndStopSync?.();
          window.ppClearGanttMemoryAndStopSync?.();
          window.ppClearMspMemoryAndStopSync?.();
          window.ppClearAuditSnapshotsMemoryAndStopSync?.();
          window.ppResetPeopleDirectoryMemory?.();
        }
        liveDB = createEmptyDB();
      }
      touchDBAndSave();
      renderAll();
      showToast(`${modeName} cleared`, 'info');
    }

    function resetDemoData() {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      if (typeof ppIsStandardUser === 'function' && ppIsStandardUser()) {
        showToast('Administrator access required to reset Demo Sandbox.', 'warning');
        return;
      }
      openConfirmModal(
        'Reset Demo Sandbox',
        'Reset the Demo Sandbox back to default sample data? Any edits made in Demo mode will be discarded.',
        'Reset Demo Data',
        () => {
          clearUndoHistory();
          demoDB = createSampleDemoDB();
          safeSetStorage(STORAGE_KEYS.DEMO_DB, JSON.stringify(demoDB));
          if (typeof window !== 'undefined' && typeof window.ppResetDemoPbsCache === 'function') window.ppResetDemoPbsCache();
          if (typeof window !== 'undefined' && typeof window.ppResetDemoGanttCache === 'function') window.ppResetDemoGanttCache();
          renderAll();
          showToast('Demo sample data reset', 'success');
        }
      );
    }

    /* ---------- Simplified Visual Product Tour & First-Use Welcome Guide ---------- */

    function openWelcomeModal(isAutoFirstRun = false) {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      const hasLiveData = Boolean(liveDB && ((liveDB.departments || []).length > 0 || (liveDB.projects || []).length > 0));
      const liveSummary = hasLiveData
        ? `${liveDB.departments.length} dept${liveDB.departments.length === 1 ? '' : 's'} &bull; ${liveDB.projects.length} proj${liveDB.projects.length === 1 ? '' : 's'} ready`
        : 'Start adding teams &amp; projects';
      const installed = typeof isPwaInstalled === 'function' ? isPwaInstalled() : false;
      const canNativeInstall = Boolean(deferredPwaPrompt) && !installed;
      const checkedAttr = (isAutoFirstRun || ui.welcomeSeen) ? 'checked' : '';
      const hasFs = typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
      const verBadge = (typeof PP_BUILD_INFO !== 'undefined' && PP_BUILD_INFO && PP_BUILD_INFO.version) ? PP_BUILD_INFO.version : 'v10.4-secure';

      showModal(`
        <div class="p-4 sm:p-6 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>

          <!-- Marketing Hero Banner -->
          <div class="pp-vg-hero">
            <div class="flex items-start justify-between gap-3 relative z-10">
              <div class="flex items-start gap-3.5 min-w-0">
                <div class="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shadow-md shrink-0" aria-hidden="true">
                  <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" stroke-width="2.3" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M3 13h3l2.5-7 4 14 3-9 2 2H21" />
                  </svg>
                </div>
                <div class="min-w-0 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <h2 id="modalTitle" class="text-base sm:text-xl font-extrabold text-white tracking-tight">Welcome to PulsePlan</h2>
                    <span class="pp-vg-pill">${escapeHtml(verBadge)}</span>
                    <span class="pp-vg-pill">100% Offline &bull; Zero Cloud &bull; AES-256-GCM</span>
                  </div>
                  <p class="text-[11px] sm:text-xs text-indigo-100 leading-relaxed max-w-2xl">
                    Your complete engineering &amp; portfolio command centre &mdash; uniting live capacity roadmaps, CPM Gantt schedules, hardware/software PBS trees, and financial burn radar in one private, zero-server app.
                  </p>
                </div>
              </div>
              <button type="button" aria-label="Close welcome dialog" onclick="dismissWelcomeModal()"
                class="w-9 h-9 rounded-xl flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 text-xl font-bold leading-none shrink-0 cursor-pointer">&times;</button>
            </div>
          </div>

          <!-- Identity Strip -->
          <div class="pp-vg-identity">
            <div class="min-w-0">
              <label for="welcomeUserNameInput" class="block font-bold text-slate-800">Your Display Name</label>
              <p class="text-[11px] text-slate-500">${typeof ppIsNamedUser === 'function' && ppIsNamedUser() ? 'Managed by your signed-in account for audit integrity.' : 'Stamps baseline snapshots, exports, and the audit Change Log.'}</p>
            </div>
            <input id="welcomeUserNameInput" type="text" maxlength="40" value="${escapeHtml(ui.userName || 'Project Mgr')}" placeholder="e.g. Marco Rossi"
              ${typeof ppIsNamedUser === 'function' && ppIsNamedUser() ? 'readonly disabled' : ''}
              class="w-full sm:w-52 px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800 shrink-0 disabled:opacity-70" />
          </div>

          <!-- Visual Core Capabilities Grid (6 Illustrated Feature Cards) -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="font-extrabold text-slate-900 text-xs sm:text-sm tracking-tight">What You Can Run in PulsePlanSecure</div>
              <span class="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Visual Tour</span>
            </div>
            <div class="pp-vg-grid">
              <!-- Card 1: Roadmap & Weekly Ops -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <rect x="6" y="7" width="56" height="48" rx="6" fill="#ecfdf5" stroke="#10b981" stroke-width="1.2"/>
                    <rect x="11" y="13" width="22" height="7" rx="3" fill="#059669"/>
                    <text x="14" y="31" font-size="8.5" font-weight="800" fill="#065f46" font-family="system-ui">1.5 FTE</text>
                    <path d="M12 41l2.5 2.5L19 39" stroke="#059669" stroke-width="1.5" fill="none" stroke-linecap="round"/>
                    <rect x="22" y="40" width="32" height="3.5" rx="1.5" fill="#6ee7b7"/>
                    <rect x="69" y="7" width="56" height="48" rx="6" fill="#fefce8" stroke="#eab308" stroke-width="1.2"/>
                    <rect x="74" y="13" width="24" height="7" rx="3" fill="#d97706"/>
                    <text x="77" y="31" font-size="8.5" font-weight="800" fill="#854d0e" font-family="system-ui">2.5 FTE</text>
                    <rect x="74" y="40" width="42" height="4" rx="2" fill="#fde047"/>
                    <rect x="132" y="7" width="62" height="48" rx="6" fill="#fff1f2" stroke="#f43f5e" stroke-width="1.4"/>
                    <rect x="137" y="12" width="24" height="8" rx="3" fill="#e11d48"/>
                    <text x="142" y="18.2" font-size="5.5" font-weight="800" fill="#ffffff" font-family="system-ui">OVER</text>
                    <text x="137" y="31" font-size="8.5" font-weight="800" fill="#9f1239" font-family="system-ui">3.8 FTE</text>
                    <rect x="137" y="39" width="50" height="10" rx="4" fill="#4f46e5"/>
                    <text x="146" y="46.2" font-size="6" font-weight="700" fill="#ffffff" font-family="system-ui">1-Click Fix</text>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">1. Live Roadmap &amp; Weekly Ops</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Balance monthly/weekly FTE demand across teams, run 2-week standups with Say-Do metrics, and resolve bottlenecks in one click.</p>
                </div>
              </div>

              <!-- Card 2: Per-Project Gantt & Critical Path -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <rect x="8" y="8" width="184" height="4" rx="2" fill="#475569"/>
                    <rect x="10" y="18" width="58" height="9" rx="3" fill="#4f46e5"/>
                    <rect x="10" y="18" width="44" height="9" rx="3" fill="#818cf8"/>
                    <text x="72" y="25" font-size="6.5" font-weight="700" fill="#334155" font-family="system-ui">Optics ICD</text>
                    <path d="M68 22.5H78V35H84" stroke="#e11d48" stroke-width="1.4" fill="none"/>
                    <rect x="84" y="30" width="66" height="9" rx="3" fill="#e11d48"/>
                    <text x="89" y="36.8" font-size="6" font-weight="700" fill="#ffffff" font-family="system-ui">Critical Path</text>
                    <path d="M150 34.5H160V48H166" stroke="#e11d48" stroke-width="1.4" fill="none"/>
                    <polygon points="172,42 178,48 172,54 166,48" fill="#f59e0b" stroke="#b45309" stroke-width="1"/>
                    <rect x="84" y="42" width="62" height="3" rx="1.5" fill="#94a3b8"/>
                    <text x="12" y="51" font-size="6" font-weight="700" fill="#64748b" font-family="system-ui">Baseline + PDF + XML</text>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">2. Per-Project Gantt &amp; CPM</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Schedule WBS phases, FS/SS/FF/SF links, baselines &amp; holidays &mdash; with live critical path, MS Project XML sync &amp; vector PDFs.</p>
                </div>
              </div>

              <!-- Card 3: Product Breakdown (PBS) & SWaP -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <rect x="10" y="9" width="76" height="14" rx="4" fill="#0f766e"/>
                    <text x="17" y="18.5" font-size="7" font-weight="700" fill="#ffffff" font-family="system-ui">1. Nova Payload</text>
                    <path d="M22 23v24h10M22 35h10" stroke="#94a3b8" stroke-width="1.4" fill="none"/>
                    <rect x="34" y="28" width="74" height="11" rx="3" fill="#ffffff" stroke="#0d9488" stroke-width="1.2"/>
                    <text x="39" y="36" font-size="6.5" font-weight="700" fill="#0f172a" font-family="system-ui">1.1 LWIR Optics</text>
                    <rect x="34" y="43" width="74" height="11" rx="3" fill="#ffffff" stroke="#6366f1" stroke-width="1.2"/>
                    <text x="39" y="51" font-size="6.5" font-weight="700" fill="#0f172a" font-family="system-ui">1.2 Edge VPX</text>
                    <rect x="118" y="10" width="72" height="13" rx="6.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1"/>
                    <text x="125" y="18.5" font-size="6.5" font-weight="700" fill="#0369a1" font-family="system-ui">Mass: 32.4 kg</text>
                    <rect x="118" y="27" width="72" height="13" rx="6.5" fill="#fef3c7" stroke="#d97706" stroke-width="1"/>
                    <text x="125" y="35.5" font-size="6.5" font-weight="700" fill="#92400e" font-family="system-ui">Power: 254 W</text>
                    <rect x="118" y="44" width="72" height="13" rx="6.5" fill="#ede9fe" stroke="#7c3aed" stroke-width="1"/>
                    <text x="125" y="52.5" font-size="6.5" font-weight="700" fill="#5b21b6" font-family="system-ui">LT Risk: 18 wk</text>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">3. Product Breakdown &amp; SWaP</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Build multi-level deliverable trees with automatic Mass/Power/Cost rollups, procurement lead-time alerts &amp; 80/20 Pareto.</p>
                </div>
              </div>

              <!-- Card 4: Health, Burn & Baseline Audit -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <rect x="10" y="34" width="14" height="20" rx="2.5" fill="#4f46e5"/>
                    <rect x="10" y="26" width="14" height="8" rx="2" fill="#0d9488"/>
                    <rect x="29" y="22" width="14" height="32" rx="2.5" fill="#4f46e5"/>
                    <rect x="29" y="14" width="14" height="8" rx="2" fill="#f59e0b"/>
                    <rect x="48" y="16" width="14" height="38" rx="2.5" fill="#e11d48"/>
                    <rect x="67" y="28" width="14" height="26" rx="2.5" fill="#4f46e5"/>
                    <line x1="8" y1="20" x2="86" y2="20" stroke="#0f172a" stroke-width="1.2" stroke-dasharray="3 2"/>
                    <text x="95" y="16" font-size="6.5" font-weight="800" fill="#334155" font-family="system-ui">DEPT HEATMAP</text>
                    <rect x="95" y="22" width="20" height="12" rx="2.5" fill="#22c55e"/>
                    <rect x="118" y="22" width="20" height="12" rx="2.5" fill="#eab308"/>
                    <rect x="141" y="22" width="20" height="12" rx="2.5" fill="#ef4444"/>
                    <rect x="164" y="22" width="22" height="12" rx="2.5" fill="#22c55e"/>
                    <rect x="95" y="38" width="20" height="12" rx="2.5" fill="#22c55e"/>
                    <rect x="118" y="38" width="20" height="12" rx="2.5" fill="#22c55e"/>
                    <rect x="141" y="38" width="20" height="12" rx="2.5" fill="#eab308"/>
                    <rect x="164" y="38" width="22" height="12" rx="2.5" fill="#ef4444"/>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">4. Health, Burn &amp; Audit Radar</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Track Capacity, Schedule Delivery, Labour + External + PBS budgets, Pareto cost drivers &amp; pinned Baseline A vs B diffs.</p>
                </div>
              </div>

              <!-- Card 5: What-If & Executive Slides -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <rect x="10" y="10" width="78" height="42" rx="6" fill="#ffffff" stroke="#8b5cf6" stroke-width="1.3"/>
                    <rect x="16" y="16" width="38" height="7" rx="3" fill="#ede9fe"/>
                    <text x="19" y="21.5" font-size="5.5" font-weight="800" fill="#6d28d9" font-family="system-ui">WHAT-IF SIM</text>
                    <text x="16" y="34" font-size="8" font-weight="800" fill="#059669" font-family="system-ui">-3 Bottlenecks</text>
                    <text x="16" y="44" font-size="6.5" font-weight="600" fill="#64748b" font-family="system-ui">+1.5 FTE Hiring</text>
                    <path d="M92 31h14m-4-4l4 4-4 4" stroke="#6366f1" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                    <rect x="110" y="10" width="80" height="42" rx="6" fill="#1e1b4b"/>
                    <rect x="116" y="16" width="44" height="5" rx="2" fill="#818cf8"/>
                    <rect x="116" y="26" width="68" height="6" rx="2" fill="#34d399"/>
                    <rect x="116" y="36" width="52" height="6" rx="2" fill="#38bdf8"/>
                    <text x="116" y="48.5" font-size="5.5" font-weight="700" fill="#c7d2fe" font-family="system-ui">PRESENT / VECTOR PDF</text>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">5. What-If &amp; Executive Decks</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Test reschedules &amp; hiring ramps in an isolated sandbox with KPI diffs, then present fullscreen or export crisp PDF packs.</p>
                </div>
              </div>

              <!-- Card 6: Split-Vault Security & Sync -->
              <div class="pp-vg-card">
                <div class="pp-vg-svg-stage" aria-hidden="true">
                  <svg viewBox="0 0 200 62" class="w-full h-full">
                    <path d="M36 10l20 7v14c0 11.5-8.5 19.5-20 23-11.5-3.5-20-11.5-20-23V17l20-7z" fill="#0f766e"/>
                    <rect x="29" y="27" width="14" height="11" rx="2.5" fill="#ffffff"/>
                    <path d="M32.5 27v-3.5a3.5 3.5 0 017 0V27" stroke="#ffffff" stroke-width="2" fill="none"/>
                    <rect x="68" y="11" width="122" height="17" rx="5" fill="#ffffff" stroke="#0d9488" stroke-width="1.2"/>
                    <text x="75" y="22" font-size="6.8" font-weight="800" fill="#0f766e" font-family="system-ui">AES-256-GCM Shared Folder</text>
                    <rect x="68" y="33" width="58" height="18" rx="5" fill="#eef2ff" stroke="#6366f1" stroke-width="1.1"/>
                    <text x="74" y="44.5" font-size="6.5" font-weight="700" fill="#3730a3" font-family="system-ui">Split DEK</text>
                    <rect x="131" y="33" width="59" height="18" rx="5" fill="#fef3c7" stroke="#d97706" stroke-width="1.1"/>
                    <text x="137" y="44.5" font-size="6.5" font-weight="700" fill="#92400e" font-family="system-ui">RBAC Roles</text>
                  </svg>
                </div>
                <div>
                  <div class="font-bold text-slate-900">6. Split-Vault Security &amp; Sync</div>
                  <p class="text-[11px] text-slate-600 leading-snug mt-0.5">Sync encrypted JSON files via SharePoint, Drive or network folders with conflict guard, RBAC &amp; an isolated Finance Vault.</p>
                </div>
              </div>
            </div>
          </div>

          <!-- Who Uses It Strip -->
          <div class="pp-vg-roles">
            <div class="pp-vg-role-pill">
              <div class="font-extrabold text-indigo-700 text-[11px]">Directors &amp; VPs</div>
              <p class="text-[10.5px] text-slate-600 mt-0.5 leading-snug">24-period capacity view, Present mode &amp; executive slides.</p>
            </div>
            <div class="pp-vg-role-pill">
              <div class="font-extrabold text-teal-700 text-[11px]">Project Managers</div>
              <p class="text-[10.5px] text-slate-600 mt-0.5 leading-snug">Gantt schedules, PBS trees, milestones &amp; MS Project XML.</p>
            </div>
            <div class="pp-vg-role-pill">
              <div class="font-extrabold text-amber-700 text-[11px]">Dept Leads</div>
              <p class="text-[10.5px] text-slate-600 mt-0.5 leading-snug">Weekly Ops standups, @Owner tasks &amp; holiday dips.</p>
            </div>
            <div class="pp-vg-role-pill">
              <div class="font-extrabold text-violet-700 text-[11px]">Finance &amp; PMO</div>
              <p class="text-[10.5px] text-slate-600 mt-0.5 leading-snug">Split-DEK Finance Vault, Pareto burn &amp; baseline audit.</p>
            </div>
          </div>

          <!-- Choose How You Want to Start -->
          <div class="space-y-2">
            <div class="font-extrabold text-slate-900 text-xs sm:text-sm tracking-tight">Choose How You Want to Start</div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              ${typeof ppIsStandardUser === 'function' && ppIsStandardUser() ? '' : `
              <button type="button" onclick="welcomeQuickAction('demo')"
                class="text-left p-3.5 rounded-xl border-2 border-amber-300 bg-amber-50/60 hover:border-amber-500 hover:bg-amber-50 transition space-y-1.5 cursor-pointer shadow-2xs">
                <div class="flex items-center justify-between gap-1">
                  <span class="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 font-extrabold flex items-center justify-center text-sm" aria-hidden="true">&#9733;</span>
                  <span class="px-2 py-0.5 rounded-full bg-amber-200/80 text-[10px] font-extrabold text-amber-900">${ui.demoMode ? 'Active' : 'Recommended Tour'}</span>
                </div>
                <div class="font-extrabold text-slate-900">Explore Demo Sandbox</div>
                <p class="text-[11px] text-slate-600 leading-snug">Inspect a rich sample portfolio: Roadmap, 3 Gantt plans, 4 PBS trees, milestones &amp; burn live.</p>
                <div class="text-[10px] font-bold text-amber-800 pt-0.5">100% isolated from Live DB &rarr;</div>
              </button>`}

              <button type="button" onclick="welcomeQuickAction('setup')"
                class="text-left p-3.5 rounded-xl border border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/50 transition space-y-1.5 cursor-pointer">
                <div class="flex items-center justify-between gap-1">
                  <span class="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 font-extrabold flex items-center justify-center text-sm" aria-hidden="true">+</span>
                  <span class="text-[10px] font-bold text-indigo-600">Setup &amp; Projects &rarr;</span>
                </div>
                <div class="font-bold text-slate-900">Build Your Roadmap</div>
                <p class="text-[11px] text-slate-500 leading-snug">Add departments, People Directory, company holidays, and projects from scratch.</p>
                <div class="text-[10px] font-semibold text-slate-400 pt-0.5">${liveSummary}</div>
              </button>

              <div class="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-1.5 flex flex-col justify-between">
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-1">
                    <span class="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 font-extrabold flex items-center justify-center text-sm" aria-hidden="true">&#8644;</span>
                    <span class="text-[10px] font-bold text-emerald-700">Team Sync</span>
                  </div>
                  <div class="font-bold text-slate-900">Load Shared Database</div>
                  <p class="text-[11px] text-slate-600 leading-snug">Open an existing <code class="font-mono">.json</code> file from OneDrive, Google Drive, or SharePoint.</p>
                </div>
                <div class="flex flex-wrap items-center gap-1.5 pt-1">
                  ${hasFs
                    ? `<button type="button" onclick="welcomeQuickAction('openFile')" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition cursor-pointer">Open &amp; Link</button>`
                    : ''}
                  <button type="button" onclick="welcomeQuickAction('importJson')" class="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 text-[10px] font-bold transition cursor-pointer">Import JSON</button>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer Controls -->
          ${(() => {
            const fromShowcase = typeof isLandingShowcaseOpen === 'function' && isLandingShowcaseOpen();
            return `
          <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label class="inline-flex items-center gap-2 cursor-pointer text-[11px] text-slate-600 font-medium">
              <input id="welcomeDontShowAgain" type="checkbox" ${checkedAttr} class="rounded text-indigo-600" />
              <span>Don&rsquo;t show automatically on startup</span>
            </label>
            <div class="flex flex-wrap items-center gap-2 ml-auto">
              ${!fromShowcase && typeof openLandingShowcase === 'function' ? `<button type="button" onclick="dismissWelcomeModal(); openLandingShowcase(false);"
                class="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold transition cursor-pointer">Product Showcase</button>` : ''}
              ${!installed ? `<button type="button" onclick="welcomeQuickAction('install')"
                class="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition cursor-pointer">${canNativeInstall ? 'Install App' : 'Install Guide'}</button>` : ''}
              <button type="button" onclick="welcomeQuickAction('manual')"
                class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition cursor-pointer">Full User Manual</button>
              <button type="button" onclick="dismissWelcomeModal()"
                class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs transition cursor-pointer">${fromShowcase ? 'Back to Showcase' : 'Get Started'}</button>
            </div>
          </div>`;
          })()}
        </div>`, 'max-w-4xl');
    }

    function dismissWelcomeModal() {
      const nameInp = document.getElementById('welcomeUserNameInput');
      if (nameInp && !(typeof ppIsNamedUser === 'function' && ppIsNamedUser())) {
        const nextName = nameInp.value.trim();
        if (nextName && nextName !== ui.userName) {
          setActiveUserName(nextName, false);
        }
      }
      const chk = document.getElementById('welcomeDontShowAgain');
      ui.welcomeSeen = chk ? Boolean(chk.checked) : true;
      persistUIPrefs();
      closeModal();
      renderAll();
    }

    function welcomeQuickAction(action) {
      const nameInp = document.getElementById('welcomeUserNameInput');
      if (nameInp && !(typeof ppIsNamedUser === 'function' && ppIsNamedUser())) {
        const nextName = nameInp.value.trim();
        if (nextName && nextName !== ui.userName) {
          setActiveUserName(nextName, false);
        }
      }
      const chk = document.getElementById('welcomeDontShowAgain');
      ui.welcomeSeen = chk ? Boolean(chk.checked) : true;
      persistUIPrefs();
      closeModal();

      if (action === 'manual') {
        renderAll();
        setTimeout(() => openManualModal(), 40);
        return;
      }
      if (typeof isLandingShowcaseOpen === 'function' && isLandingShowcaseOpen() && typeof dismissLandingShowcase === 'function') {
        dismissLandingShowcase({ markWelcomeSeen: true, skipRender: true });
      }
      if (action === 'setup') {
        if (ui.demoMode) ui.demoMode = false;
        switchTab('data');
      } else if (action === 'demo') {
        if (!ui.demoMode) toggleDemoMode();
        else switchTab('matrix');
      } else if (action === 'openFile') {
        if (ui.demoMode) ui.demoMode = false;
        switchTab('sync');
        setTimeout(() => openSharedDatabaseFile(), 80);
      } else if (action === 'importJson') {
        if (ui.demoMode) ui.demoMode = false;
        switchTab('sync');
        setTimeout(() => triggerJsonImportPicker(), 80);
      } else if (action === 'install') {
        renderAll();
        setTimeout(() => promptPwaInstall(), 40);
      } else {
        renderAll();
      }
    }

    function openPwaInstallHelpModal() {
      const installed = typeof isPwaInstalled === 'function' ? isPwaInstalled() : false;
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
      const isIOS = /iPad|iPhone|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const isAndroid = /Android/i.test(ua);
      const isLocalFile = typeof location !== 'undefined' && location.protocol === 'file:';

      let bodyHtml = '';
      if (installed) {
        bodyHtml = `
          <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1">
            <div class="font-bold">PulsePlan is already installed on this device!</div>
            <p class="text-[11px] leading-relaxed">You are running PulsePlan in standalone app mode with offline support enabled.</p>
          </div>`;
      } else if (isLocalFile) {
        bodyHtml = `
          <div class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
            <div class="font-bold">Open over HTTPS to install as an app</div>
            <p class="text-[11px] leading-relaxed">You are opening a local <code class="font-mono">file://</code> copy. Browsers only allow Progressive Web App installation when loaded over <strong>HTTPS</strong> (e.g. your GitHub Pages URL).</p>
          </div>`;
      } else if (isIOS) {
        bodyHtml = `
          <div class="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-2">
            <div class="font-bold">Install on iPhone / iPad (Safari)</div>
            <ol class="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
              <li>Tap the <strong>Share</strong> icon in Safari&rsquo;s toolbar (square with upward arrow).</li>
              <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> in the top-right corner to launch PulsePlan full-screen offline.</li>
            </ol>
          </div>`;
      } else if (isAndroid) {
        bodyHtml = `
          <div class="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-2">
            <div class="font-bold">Install on Android (Chrome / Edge)</div>
            <p class="text-[11px] leading-relaxed">For 1-tap install whenever Chrome/Edge enables it, click your <strong>user name / initials (top-right) &rarr; Appearance &amp; Help &rarr; Install App</strong> (or tap <strong>Install</strong> in the header).</p>
            <div class="text-[11px] font-bold pt-0.5">If the 1-tap prompt isn&rsquo;t ready yet (e.g. first load or previously dismissed):</div>
            <ol class="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
              <li>Tap the browser menu <strong>(&#8942;)</strong> in the top-right corner.</li>
              <li>Tap <strong>Install app</strong> (or <strong>Add to Home screen &rarr; Install</strong>).</li>
              <li>Confirm <strong>Install</strong> &mdash; PulsePlan will appear in your app drawer as a genuine standalone app.</li>
            </ol>
          </div>`;
      } else {
        bodyHtml = `
          <div class="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-2">
            <div class="font-bold">Install on Desktop (Chrome / Edge)</div>
            <p class="text-[11px] leading-relaxed">Whenever Chrome/Edge enables 1-click install, click your <strong>user name / initials (top-right) &rarr; Appearance &amp; Help &rarr; Install App</strong> (or the <strong>Install</strong> button in the header).</p>
            <div class="text-[11px] font-bold pt-0.5">If the 1-click prompt isn&rsquo;t available right now (first visit before reload, already installed, or dismissed):</div>
            <ol class="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
              <li>Look for the <strong>Install PulsePlan</strong> icon on the right side of the browser address bar, or open the browser menu <strong>(&#8942;) &rarr; Cast, save, and share &rarr; Install page as app</strong>.</li>
              <li>Click <strong>Install</strong> to pin PulsePlan to your taskbar/dock with full offline support.</li>
            </ol>
            <p class="text-[10px] text-indigo-800/80">Note: Firefox and Safari on desktop do not expose the native 1-click install prompt; use Chrome or Edge for full PWA + Shared File Sync support.</p>
          </div>`;
      }

      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex items-center justify-between gap-2">
            <h2 id="modalTitle" class="text-base font-bold text-slate-900">Install PulsePlan App (PWA)</h2>
            <button type="button" aria-label="Close dialog" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none">&times;</button>
          </div>
          ${bodyHtml}
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Got It</button>
          </div>
        </div>`, 'max-w-md');
    }



/* Window Detachment Manager for multi-monitor Gantt & PBS pop-out windows.
 * Uses pure DOM APIs (zero inline <script> tags) to stay compliant with strict CSP
 * (`script-src 'self' 'unsafe-inline'; connect-src 'none'`). */
(function ppWindowDetachModule() {
  const entries = new Map();
  let mainUnloadBound = false;

  const HOST_OVERRIDE_CSS = [
    'html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; overflow: hidden !important; }',
    'dialog.pp-detached-dialog { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; margin: 0 !important; border: none !important; border-radius: 0 !important; box-shadow: none !important; display: flex !important; flex-direction: column !important; z-index: 1 !important; }',
    'dialog.pp-detached-dialog::backdrop { display: none !important; }',
  ].join('\n');

  function bindMainUnload() {
    if (mainUnloadBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    mainUnloadBound = true;
    window.addEventListener('beforeunload', () => {
      try { closeAll(); } catch (_e) {}
    });
  }

  function cloneStylesIntoPopup(popDoc) {
    if (typeof document === 'undefined' || !document.head || !popDoc || !popDoc.head) return;
    const srcStyles = document.head.querySelectorAll ? Array.from(document.head.querySelectorAll('style')) : [];
    const existingKeys = new Set();
    if (popDoc.head.querySelectorAll) {
      Array.from(popDoc.head.querySelectorAll('style')).forEach(st => {
        const k = st.getAttribute ? (st.getAttribute('data-pp-src-id') || st.id || '') : '';
        if (k) existingKeys.add(k);
      });
    }

    // Remove previously cloned styles without id only when syncing cleanly
    srcStyles.forEach((src, idx) => {
      const key = src.id || `pp_style_${idx}`;
      if (existingKeys.has(key)) {
        const dst = popDoc.head.querySelector ? popDoc.head.querySelector(`style[data-pp-src-id="${key}"]`) : null;
        if (dst && dst.textContent !== src.textContent) dst.textContent = src.textContent || '';
        return;
      }
      const cloned = popDoc.createElement('style');
      if (cloned.setAttribute) cloned.setAttribute('data-pp-src-id', key);
      cloned.textContent = src.textContent || '';
      popDoc.head.appendChild(cloned);
      existingKeys.add(key);
    });

    const existingOverride = popDoc.getElementById ? popDoc.getElementById('ppDetachedHostOverrides') : null;
    if (!existingOverride) {
      const ov = popDoc.createElement('style');
      ov.id = 'ppDetachedHostOverrides';
      ov.textContent = HOST_OVERRIDE_CSS;
      popDoc.head.appendChild(ov);
    } else if (popDoc.head.appendChild) {
      popDoc.head.appendChild(existingOverride);
    }
  }

  function applyThemeToPopup(popDoc) {
    if (typeof document === 'undefined' || !document.documentElement || !popDoc || !popDoc.documentElement) return;
    const isThemeCls = (c) => c === 'dark' || /^theme-/.test(c) || /^pp-accent-/.test(c) || /^pp-theme-/.test(c);
    const cl = document.documentElement.classList;
    const rawClasses = (cl && typeof cl.length === 'number')
      ? Array.from(cl)
      : String(document.documentElement.className || '').split(/\s+/).filter(Boolean);
    const srcClasses = rawClasses.filter(isThemeCls);
    popDoc.documentElement.className = srcClasses.join(' ');
    if (document.body && popDoc.body) {
      const isDark = srcClasses.includes('dark');
      if (popDoc.body.classList && typeof popDoc.body.classList.toggle === 'function') {
        popDoc.body.classList.toggle('dark', Boolean(isDark));
      }
    }
  }

  function restoreDialogToMain(entry) {
    if (!entry || !entry.dialogEl) return;
    const dlg = entry.dialogEl;
    if (typeof entry.cleanup === 'function') {
      try { entry.cleanup(); } catch (_e) {}
      entry.cleanup = null;
    }
    try {
      if (typeof document !== 'undefined' && document.body) {
        if (typeof document.adoptNode === 'function') {
          try { document.adoptNode(dlg); } catch (_e) {}
        }
        if (dlg.classList && typeof dlg.classList.remove === 'function') {
          dlg.classList.remove('pp-detached-dialog');
        }
        if (typeof dlg.removeAttribute === 'function') dlg.removeAttribute('open');
        if (typeof document.body.appendChild === 'function' && dlg.parentElement !== document.body) {
          document.body.appendChild(dlg);
        }
      }
    } catch (_e) {}
  }

  function detach(opts = {}) {
    const key = String(opts.key || '').trim();
    const dialogEl = opts.dialogEl;
    if (!key || !dialogEl) return { ok: false, reason: 'invalid-args' };
    if (typeof window === 'undefined' || typeof window.open !== 'function') {
      return { ok: false, reason: 'unsupported' };
    }
    bindMainUnload();

    const prev = entries.get(key);
    if (prev && prev.win && !prev.win.closed) {
      setTitle(key, opts.title || prev.title);
      focus(key);
      return { ok: true, win: prev.win, doc: prev.doc, reused: true };
    }
    if (prev) entries.delete(key);

    const width = Math.max(640, Math.round(Number(opts.width) || 1280));
    const height = Math.max(480, Math.round(Number(opts.height) || 820));
    const features = `popup=yes,width=${width},height=${height},resizable=yes,scrollbars=yes`;
    const popWin = window.open('', `pp_detach_${key}`, features);
    if (!popWin || !popWin.document) {
      return { ok: false, reason: 'popup-blocked' };
    }

    const popDoc = popWin.document;
    const title = String(opts.title || 'PulsePlanSecure');
    try { popDoc.title = title; } catch (_e) {}
    applyThemeToPopup(popDoc);
    cloneStylesIntoPopup(popDoc);

    if (typeof popDoc.adoptNode === 'function') {
      try { popDoc.adoptNode(dialogEl); } catch (_e) {}
    }
    if (dialogEl.classList && typeof dialogEl.classList.add === 'function') {
      dialogEl.classList.add('pp-detached-dialog');
    }
    if (typeof dialogEl.setAttribute === 'function') {
      dialogEl.setAttribute('open', '');
    }
    if (popDoc.body && typeof popDoc.body.appendChild === 'function') {
      popDoc.body.appendChild(dialogEl);
    }

    const entry = {
      key,
      title,
      win: popWin,
      doc: popDoc,
      dialogEl,
      isSideBySide: false,
      onRefresh: null,
      onDock: typeof opts.onDock === 'function' ? opts.onDock : null,
      onExternalClose: typeof opts.onExternalClose === 'function' ? opts.onExternalClose : null,
      cleanup: null,
      isClosingProgrammatically: false,
      handledExternalClose: false,
    };

    const handlePopupClosed = () => {
      if (entry.isClosingProgrammatically || entry.handledExternalClose) return;
      entry.handledExternalClose = true;
      entries.delete(key);
      restoreDialogToMain(entry);
      if (entry.onExternalClose) {
        try { entry.onExternalClose(); } catch (_e) {}
      }
    };

    if (typeof popWin.addEventListener === 'function') {
      popWin.addEventListener('beforeunload', handlePopupClosed);
      popWin.addEventListener('pagehide', handlePopupClosed);
    }

    entries.set(key, entry);

    if (typeof opts.bindEvents === 'function') {
      try {
        const ret = opts.bindEvents(popWin, popDoc);
        if (typeof ret === 'function') entry.cleanup = ret;
      } catch (_e) {}
    }

    try { if (typeof popWin.focus === 'function') popWin.focus(); } catch (_e) {}
    return { ok: true, win: popWin, doc: popDoc };
  }

  function openSideBySideWindow(opts = {}) {
    const key = String(opts.key || '').trim();
    if (!key) return { ok: false, reason: 'invalid-args' };
    if (typeof window === 'undefined' || typeof window.open !== 'function') {
      return { ok: false, reason: 'unsupported' };
    }
    bindMainUnload();

    const applyHtml = (entry, nextHtml) => {
      if (!entry || !entry.doc || !entry.doc.body) return;
      let root = entry.doc.getElementById ? entry.doc.getElementById('ppSideBySideRoot') : null;
      if (!root) {
        root = entry.doc.createElement('div');
        root.id = 'ppSideBySideRoot';
        root.style.cssText = 'width:100vw;height:100vh;overflow:auto;box-sizing:border-box;background:var(--surface-card,#fff);color:var(--text-primary,#0f172a);';
        entry.doc.body.innerHTML = '';
        entry.doc.body.appendChild(root);
      }
      root.innerHTML = String(nextHtml || '');
    };

    const prev = entries.get(key);
    if (prev && prev.win && !prev.win.closed && prev.isSideBySide) {
      if (opts.title) setTitle(key, opts.title);
      if (typeof opts.onRefresh === 'function') prev.onRefresh = opts.onRefresh;
      if (opts.html !== undefined) applyHtml(prev, opts.html);
      applyThemeToPopup(prev.doc);
      cloneStylesIntoPopup(prev.doc);
      focus(key);
      return { ok: true, reused: true, win: prev.win, doc: prev.doc, updateHtml: (h) => applyHtml(prev, h) };
    }
    if (prev) entries.delete(key);

    const width = Math.max(640, Math.round(Number(opts.width) || 1180));
    const height = Math.max(480, Math.round(Number(opts.height) || 780));
    const features = `popup=yes,width=${width},height=${height},resizable=yes,scrollbars=yes`;
    const popWin = window.open('', `pp_sbs_${key}`, features);
    if (!popWin || !popWin.document) {
      return { ok: false, reason: 'popup-blocked' };
    }

    const popDoc = popWin.document;
    const title = String(opts.title || 'PulsePlanSecure — Side-by-Side');
    try { popDoc.title = title; } catch (_e) {}
    applyThemeToPopup(popDoc);
    cloneStylesIntoPopup(popDoc);

    const entry = {
      key,
      title,
      win: popWin,
      doc: popDoc,
      dialogEl: null,
      isSideBySide: true,
      onRefresh: typeof opts.onRefresh === 'function' ? opts.onRefresh : null,
      onDock: null,
      onExternalClose: typeof opts.onExternalClose === 'function' ? opts.onExternalClose : null,
      cleanup: null,
      isClosingProgrammatically: false,
      handledExternalClose: false,
    };

    applyHtml(entry, opts.html || '');

    const handlePopupClosed = () => {
      if (entry.isClosingProgrammatically || entry.handledExternalClose) return;
      entry.handledExternalClose = true;
      entries.delete(key);
      if (entry.onExternalClose) {
        try { entry.onExternalClose(); } catch (_e) {}
      }
    };
    if (typeof popWin.addEventListener === 'function') {
      popWin.addEventListener('beforeunload', handlePopupClosed);
      popWin.addEventListener('pagehide', handlePopupClosed);
    }

    entries.set(key, entry);
    try { if (typeof popWin.focus === 'function') popWin.focus(); } catch (_e) {}
    return { ok: true, win: popWin, doc: popDoc, updateHtml: (h) => applyHtml(entry, h) };
  }

  function refreshSideBySide(key, html) {
    const entry = entries.get(String(key || ''));
    if (!entry || !entry.isSideBySide) return false;
    if (entry.win && entry.win.closed) {
      entries.delete(entry.key);
      return false;
    }
    const nextHtml = html !== undefined ? html : (typeof entry.onRefresh === 'function' ? entry.onRefresh() : undefined);
    if (nextHtml === undefined) return false;
    const root = entry.doc && entry.doc.getElementById ? entry.doc.getElementById('ppSideBySideRoot') : null;
    if (root) root.innerHTML = String(nextHtml);
    return true;
  }

  function refreshAllSideBySide(prefix = '') {
    let count = 0;
    entries.forEach((entry, k) => {
      if (!entry.isSideBySide) return;
      if (prefix && !k.startsWith(prefix)) return;
      if (refreshSideBySide(k)) count++;
    });
    return count;
  }

  function listKeys() {
    return Array.from(entries.keys()).filter(k => isDetached(k));
  }

  function dock(key, { reopenModal = true } = {}) {
    const entry = entries.get(String(key || ''));
    if (!entry) return false;
    entry.isClosingProgrammatically = true;
    entries.delete(entry.key);
    restoreDialogToMain(entry);
    try {
      if (entry.win && !entry.win.closed && typeof entry.win.close === 'function') {
        entry.win.close();
      }
    } catch (_e) {}
    if (entry.onDock) {
      try { entry.onDock({ reopenModal: Boolean(reopenModal) }); } catch (_e) {}
    }
    return true;
  }

  function close(key) {
    return dock(key, { reopenModal: false });
  }

  function closeAll() {
    Array.from(entries.keys()).forEach(k => close(k));
  }

  function syncTheme() {
    entries.forEach((entry, k) => {
      if (!entry.win || entry.win.closed) {
        entries.delete(k);
        return;
      }
      applyThemeToPopup(entry.doc);
      cloneStylesIntoPopup(entry.doc);
    });
  }

  function isDetached(key) {
    const entry = entries.get(String(key || ''));
    if (!entry) return false;
    if (entry.win && entry.win.closed) {
      if (!entry.isClosingProgrammatically && !entry.handledExternalClose) {
        entry.handledExternalClose = true;
        entries.delete(entry.key);
        restoreDialogToMain(entry);
      }
      return false;
    }
    return true;
  }

  function getWindow(key) {
    const entry = entries.get(String(key || ''));
    if (!entry || (entry.win && entry.win.closed)) return null;
    return entry.win;
  }

  function setTitle(key, title) {
    const entry = entries.get(String(key || ''));
    if (!entry || !entry.doc) return;
    entry.title = String(title || 'PulsePlanSecure');
    try { entry.doc.title = entry.title; } catch (_e) {}
  }

  function focus(key) {
    const win = getWindow(key);
    if (!win) return false;
    try { if (typeof win.focus === 'function') win.focus(); return true; } catch (_e) { return false; }
  }

  async function confirm(key, opts = {}) {
    const message = String(opts.message || opts.title || 'Are you sure?');
    const win = getWindow(key);
    if (win && typeof win.confirm === 'function') {
      try { if (typeof win.focus === 'function') win.focus(); } catch (_e) {}
      return Boolean(win.confirm(message));
    }
    if (typeof ppConfirmAction === 'function') {
      return Boolean(await ppConfirmAction({
        title: opts.title || 'Confirm',
        message,
        confirmLabel: opts.confirmLabel || 'Confirm',
        cancelLabel: opts.cancelLabel || 'Cancel',
      }));
    }
    if (typeof openConfirmModal === 'function') {
      return new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(Boolean(v)); } };
        openConfirmModal(opts.title || 'Confirm', message, opts.confirmLabel || 'Confirm', () => finish(true));
        if (typeof document !== 'undefined') {
          const btn = document.getElementById('mConfirmCancelBtn');
          if (btn && typeof btn.addEventListener === 'function') {
            btn.addEventListener('click', () => finish(false), { once: true });
          }
          const closeBtn = document.getElementById('appModalCloseBtn');
          if (closeBtn && typeof closeBtn.addEventListener === 'function') {
            closeBtn.addEventListener('click', () => finish(false), { once: true });
          }
          const appModal = document.getElementById('appModal');
          if (appModal && typeof appModal.addEventListener === 'function') {
            appModal.addEventListener('close', () => finish(false), { once: true });
          }
        }
      });
    }
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Boolean(window.confirm(message));
    }
    return false;
  }

  globalThis.ppWindowDetach = {
    detach,
    openSideBySideWindow,
    refreshSideBySide,
    refreshAllSideBySide,
    listKeys,
    dock,
    close,
    closeAll,
    syncTheme,
    confirm,
    isDetached,
    getWindow,
    setTitle,
    focus,
  };
})();

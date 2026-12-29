    /* ============================================================================
     * 1. STORAGE KEYS, COLOR CONTRAST HELPERS, MOD 4 CLASSIFIER & ISO UTILITIES
     * ============================================================================ */
    const STORAGE_KEYS = {
      LIVE_DB: 'pulseplan_live_db_v2',
      DEMO_DB: 'pulseplan_demo_db_v2',
      UI_PREFS: 'pulseplan_ui_prefs_v2',
      SAVED_VIEWS: 'pulseplan_saved_views_v1',
      SECURE_MODE: 'pulseplan_secure_mode_v1',
    };

    const IDB_NAME = 'pulseplan_handles_db';
    const IDB_STORE = 'file_handles';
    const HANDLE_KEY = 'shared_db_handle';

    const PALETTE = [
      '#4f46e5', '#0ea5e9', '#10b981', '#f59e0b',
      '#ec4899', '#8b5cf6', '#14b8a6', '#f97316', '#64748b'
    ];

    const DEFAULT_RETENTION = {
      maxChangeLog: 100,
      maxSnapshots: 10,
      maxDumpHistory: 15,
      autoPruneOnSave: true,
    };

    const DEFAULT_FTE3_SCHEME = {
      basis: 'capacityPct', // 'capacityPct' | 'absoluteFte'
      yellowPct: 25,
      redPct: 50,
      yellowFte: 1.0,
      redFte: 2.5,
      style: 'glass', // 'glass' | 'solid'
    };

    const PULSEPLAN_BUILD_ID = '2026-12-28-v10.4';
    const ppHooks = (typeof globalThis !== 'undefined' && globalThis.ppHooks) ? globalThis.ppHooks : (() => {
      const _listeners = Object.create(null);
      const bus = {
        on(evt, fn) {
          if (!evt || typeof fn !== 'function') return () => {};
          const list = _listeners[evt] || (_listeners[evt] = []);
          if (!list.includes(fn)) list.push(fn);
          return () => bus.off(evt, fn);
        },
        off(evt, fn) {
          const list = _listeners[evt];
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
        emit(evt, ...args) {
          const list = _listeners[evt];
          if (!list || !list.length) return;
          list.slice().forEach(fn => {
            try { fn(...args); } catch (_e) {}
          });
        },
      };
      if (typeof globalThis !== 'undefined') globalThis.ppHooks = bus;
      return bus;
    })();
    const _debugLogEntries = [];
    const MAX_DEBUG_LOG_ENTRIES = 120;

    function ppDebug(level, message, details = null) {
      const lvl = String(level || 'INFO').toUpperCase();
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
      let detailStr = '';
      if (details !== null && details !== undefined) {
        try {
          detailStr = typeof details === 'string' ? details : JSON.stringify(details);
        } catch (e) {
          detailStr = String(details);
        }
      }
      _debugLogEntries.push({ time, iso: now.toISOString(), level: lvl, message: String(message || ''), details: detailStr });
      if (_debugLogEntries.length > MAX_DEBUG_LOG_ENTRIES) {
        _debugLogEntries.splice(0, _debugLogEntries.length - MAX_DEBUG_LOG_ENTRIES);
      }
      try {
        const prefix = `[PulsePlan ${time}]`;
        if (lvl === 'ERROR') console.error(prefix, message, details ?? '');
        else if (lvl === 'WARN') console.warn(prefix, message, details ?? '');
        else console.info(prefix, message, details ?? '');
      } catch (e) {}
      try {
        if (typeof renderSyncDebugPanel === 'function' && typeof ui !== 'undefined' && ui && ui.activeTab === 'sync') {
          renderSyncDebugPanel();
        }
      } catch (e) {}
    }

    function withTimeout(promise, ms, timeoutMessage = 'Operation timed out') {
      let timerId = null;
      return Promise.race([
        Promise.resolve(promise),
        new Promise((_, reject) => {
          timerId = setTimeout(() => {
            const err = new Error(timeoutMessage);
            err.name = 'TimeoutError';
            reject(err);
          }, ms);
        }),
      ]).finally(() => {
        if (timerId !== null) clearTimeout(timerId);
      });
    }

    function getDebugEnvironmentSummary() {
      let swControlled = false;
      try { swControlled = Boolean(typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.controller); } catch (e) {}
      let inIframe = false;
      try { inIframe = typeof window !== 'undefined' && window.self !== window.top; } catch (e) { inIframe = true; }
      return {
        build: PULSEPLAN_BUILD_ID,
        protocol: typeof location !== 'undefined' ? location.protocol : 'n/a',
        origin: typeof location !== 'undefined' ? location.origin : 'n/a',
        isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false,
        inIframe,
        hasFsApi: typeof supportsFileSystemAccess === 'function' ? supportsFileSystemAccess() : false,
        hasIndexedDB: typeof indexedDB !== 'undefined',
        swControlled,
        linkedFile: typeof linkedFileHandle !== 'undefined' && linkedFileHandle ? linkedFileHandle.name : null,
        rememberedFile: typeof rememberedFileHandle !== 'undefined' && rememberedFileHandle ? rememberedFileHandle.name : null,
        activeTab: typeof ui !== 'undefined' && ui ? ui.activeTab : 'n/a',
        demoMode: typeof ui !== 'undefined' && ui ? Boolean(ui.demoMode) : false,
        whatIfMode: typeof ui !== 'undefined' && ui ? Boolean(ui.whatIfMode) : false,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'n/a',
      };
    }

    function formatDebugReport() {
      const env = getDebugEnvironmentSummary();
      const lines = [
        `PulsePlan Diagnostics Report (${env.build})`,
        `Generated: ${new Date().toISOString()}`,
        `URL: ${env.origin} (${env.protocol}) | SecureContext: ${env.isSecureContext} | Iframe: ${env.inIframe}`,
        `FS Access API: ${env.hasFsApi} | IndexedDB: ${env.hasIndexedDB} | SW Controlled: ${env.swControlled}`,
        `State: tab=${env.activeTab}, demo=${env.demoMode}, whatIf=${env.whatIfMode}, linked=${env.linkedFile || 'none'}, remembered=${env.rememberedFile || 'none'}`,
        `UA: ${env.userAgent}`,
        '--- Event Log ---',
        ..._debugLogEntries.map(e => `[${e.time}] [${e.level}] ${e.message}${e.details ? ' | ' + e.details : ''}`),
      ];
      return lines.join('\n');
    }

    function clearDebugLog() {
      _debugLogEntries.length = 0;
      ppDebug('INFO', 'Debug log cleared by user');
      if (typeof renderSyncDebugPanel === 'function') renderSyncDebugPanel();
    }

    function confirmClearDebugLog() {
      if (_debugLogEntries.length === 0) return;
      if (typeof openConfirmModal === 'function') {
        openConfirmModal(
          'Clear Debug Log',
          `Clear all ${_debugLogEntries.length} diagnostic log entries from this session?`,
          'Clear Log',
          () => clearDebugLog()
        );
      } else {
        clearDebugLog();
      }
    }

    async function copyDebugReport() {
      const text = formatDebugReport();
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
          showToast('Diagnostics debug log copied to clipboard', 'success');
          return;
        }
      } catch (e) {}
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('Diagnostics debug log copied to clipboard', 'success');
      } catch (e) {
        showToast('Could not copy automatically — open browser console (F12) for [PulsePlan] logs.', 'warning');
      }
    }

    function safeGetStorage(key) {
      try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    let _lastQuotaWarnAt = 0;
    function safeSetStorage(key, val) {
      try {
        localStorage.setItem(key, val);
      } catch (e) {
        ppDebug('WARN', 'localStorage.setItem failed', { key, bytes: String(val || '').length, name: e?.name, message: e?.message });
        if (e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014)) {
          const now = Date.now();
          if (now - _lastQuotaWarnAt > 15000) {
            _lastQuotaWarnAt = now;
            if (typeof showToast === 'function') {
              showToast('Browser storage is full — export a JSON backup or link a shared file so changes are not lost.', 'warning');
            }
          }
        }
      }
    }

    function uid(prefix = 'id') {
      return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    }

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    function ppAnnounceStatus(msg) {
      if (typeof document === 'undefined' || !document.getElementById) return;
      const el = document.getElementById('ppSrAnnouncer');
      if (!el) return;
      const text = String(msg || '').trim();
      el.textContent = '';
      if (!text) return;
      setTimeout(() => {
        if (el) el.textContent = text;
      }, 20);
    }

    function csvCell(val) {
      let s = val === null || val === undefined ? '' : String(val);
      if (/^[\t\r\n]|^\s*[=+@]|^\s*-(?!\d+(?:\.\d+)?$)/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    }

    function formatBytes(bytes) {
      const b = Math.max(0, Number(bytes) || 0);
      if (b < 1024) return `${b} B`;
      if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
      return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    }

    function getUserInitials(name) {
      const cleaned = String(name || 'PM').trim();
      if (!cleaned) return 'PM';
      const parts = cleaned.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return cleaned.slice(0, 2).toUpperCase();
    }

    /**
     * Progressive subtle haptic pulse on supported mobile touch devices.
     */
    function triggerHaptic(ms = 10) {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(ms);
        }
      } catch (e) {}
    }

    /**
     * Feature-detects native <input type="week"> support (Safari falls back to text).
     */
    let _nativeWeekSupport = null;
    function supportsNativeWeekInput() {
      if (_nativeWeekSupport !== null) return _nativeWeekSupport;
      try {
        const inp = document.createElement('input');
        inp.setAttribute('type', 'week');
        inp.value = '2026-W01';
        _nativeWeekSupport = inp.type === 'week' && inp.value === '2026-W01';
      } catch (e) {
        _nativeWeekSupport = false;
      }
      return _nativeWeekSupport;
    }

    /**
     * Universal export helper:
     * - mode 'disk': Save directly to a user-chosen disk path via showSaveFilePicker (or pre-acquired fileHandle), with <a download> fallback
     * - mode 'download': Direct browser download to disk (never opens OS Share sheet)
     * - mode 'share': Web Share API when supported, with <a download> fallback
     * - mode 'auto' (default): Web Share ONLY on narrow touch-first phones; desktop (incl. Windows touch laptops) always downloads to disk
     */
    async function shareOrDownloadFile(blob, filename, mimeType, title = 'PulsePlan Export', opts = {}) {
      const mode = opts && opts.mode ? String(opts.mode) : 'auto';
      const resolvedMime = mimeType || blob?.type || 'application/octet-stream';

      if (mode === 'disk') {
        const preHandle = opts && opts.fileHandle ? opts.fileHandle : null;
        let handle = preHandle;
        if (!handle && typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function' && (typeof location === 'undefined' || location.protocol !== 'file:')) {
          const extMatch = String(filename || '').match(/(\.[a-z0-9]+)$/i);
          const ext = extMatch ? extMatch[1].toLowerCase() : '';
          const pickerOpts = { suggestedName: filename };
          if (ext && resolvedMime) {
            pickerOpts.types = [{ description: title || 'PulsePlan File', accept: { [resolvedMime.split(';')[0]]: [ext] } }];
          }
          try {
            handle = await window.showSaveFilePicker(pickerOpts);
          } catch (err) {
            if (err && err.name === 'AbortError') return 'cancelled';
            handle = null; // Fall back cleanly to direct browser download
          }
        }
        if (handle && typeof handle.createWritable === 'function') {
          try {
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            return 'saved';
          } catch (err) {
            if (err && err.name === 'AbortError') return 'cancelled';
            // Fall through to direct download on unexpected disk write error
          }
        }
      }

      const isNarrowViewport = Boolean(window.matchMedia && window.matchMedia('(max-width: 767px)').matches);
      const isFinePointer = Boolean(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
      const isTouchPhone = isNarrowViewport && !isFinePointer;
      const shouldShare = mode === 'share' || (mode === 'auto' && isTouchPhone);

      if (shouldShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
        try {
          const file = new File([blob], filename, { type: resolvedMime });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({ title, files: [file] });
            return 'shared';
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return 'cancelled';
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 15000);
      return 'downloaded';
    }

    /**
     * Computes high-contrast text, border, chip, and nested comment styles
     * for color-filled project/department/FTE cards (WCAG AA compliant).
     */
    function getFilledCardTheme(hexColor) {
      let hex = String(hexColor || '#4f46e5').trim();
      if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
        hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
        hex = '#4f46e5';
      }
      let r = parseInt(hex.slice(1, 3), 16);
      let g = parseInt(hex.slice(3, 5), 16);
      let b = parseInt(hex.slice(5, 7), 16);
      if (typeof ui !== 'undefined' && ui && ui.darkMode) {
        r = Math.round(r * 0.82 + 15 * 0.18);
        g = Math.round(g * 0.82 + 23 * 0.18);
        b = Math.round(b * 0.82 + 42 * 0.18);
        hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
      }
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const isLight = luminance > 0.62;
      return {
        bg: hex,
        text: isLight ? '#0f172a' : '#ffffff',
        mutedText: isLight ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
        border: isLight ? 'rgba(15, 23, 42, 0.24)' : 'rgba(255, 255, 255, 0.26)',
        chipBg: isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.22)',
        commentBg: isLight ? 'rgba(255, 255, 255, 0.62)' : 'rgba(15, 23, 42, 0.26)',
        commentBorder: isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.22)',
        commentText: isLight ? '#0f172a' : 'rgba(255, 255, 255, 0.96)',
      };
    }

    /**
     * Elegantly semitransparent frosted-glass theme for the 3-level FTE demand scheme (fte3).
     * Maintains WCAG AA text contrast in both Light and Dark mode.
     */
    function getFte3CardTheme(tierOrObj, db = getActiveDB()) {
      const tier = (tierOrObj && typeof tierOrObj === 'object') ? String(tierOrObj.tier || 'note') : String(tierOrObj || 'note');
      const style = getFte3Settings(db).style;
      const isDark = Boolean(
        (typeof ui !== 'undefined' && ui && ui.darkMode)
        || (typeof document !== 'undefined' && document.documentElement?.classList?.contains('dark'))
      );
      if (style === 'solid') {
        const SOLID_LIGHT = {
          low: '#15803d',
          med: '#facc15',
          high: '#dc2626',
          note: '#64748b',
        };
        const SOLID_DARK = {
          low: '#15803d',
          med: '#d97706',
          high: '#e11d48',
          note: '#64748b',
        };
        const SOLID_DARK_BORDER = {
          low: '#166534',
          med: '#b45309',
          high: '#be123c',
          note: '#475569',
        };
        if (isDark) {
          const hex = SOLID_DARK[tier] || SOLID_DARK.note;
          const base = getFilledCardTheme(hex);
          return { ...base, bg: hex, text: '#ffffff', border: SOLID_DARK_BORDER[tier] || base.border, isGlass: false };
        }
        const hex = (tierOrObj && typeof tierOrObj === 'object' && tierOrObj.color)
          ? tierOrObj.color
          : (SOLID_LIGHT[tier] || SOLID_LIGHT.note);
        return { ...getFilledCardTheme(hex), isGlass: false };
      }
      const LIGHT = {
        low: {
          bg: 'rgba(16, 185, 129, 0.24)',
          text: '#064e3b',
          mutedText: 'rgba(6, 78, 59, 0.86)',
          border: 'rgba(5, 150, 105, 0.52)',
          chipBg: 'rgba(16, 185, 129, 0.24)',
          commentBg: 'rgba(255, 255, 255, 0.86)',
          commentBorder: 'rgba(5, 150, 105, 0.34)',
          commentText: '#064e3b',
        },
        med: {
          bg: 'rgba(245, 158, 11, 0.26)',
          text: '#78350f',
          mutedText: 'rgba(120, 53, 15, 0.86)',
          border: 'rgba(217, 119, 6, 0.55)',
          chipBg: 'rgba(245, 158, 11, 0.26)',
          commentBg: 'rgba(255, 255, 255, 0.86)',
          commentBorder: 'rgba(217, 119, 6, 0.36)',
          commentText: '#78350f',
        },
        high: {
          bg: 'rgba(225, 29, 72, 0.22)',
          text: '#881337',
          mutedText: 'rgba(136, 19, 55, 0.86)',
          border: 'rgba(225, 29, 72, 0.52)',
          chipBg: 'rgba(225, 29, 72, 0.22)',
          commentBg: 'rgba(255, 255, 255, 0.86)',
          commentBorder: 'rgba(225, 29, 72, 0.34)',
          commentText: '#881337',
        },
        note: {
          bg: 'rgba(100, 116, 139, 0.20)',
          text: '#1e293b',
          mutedText: 'rgba(30, 41, 59, 0.84)',
          border: 'rgba(100, 116, 139, 0.46)',
          chipBg: 'rgba(100, 116, 139, 0.22)',
          commentBg: 'rgba(255, 255, 255, 0.86)',
          commentBorder: 'rgba(100, 116, 139, 0.32)',
          commentText: '#1e293b',
        },
      };
      const DARK = {
        low: {
          bg: 'rgba(16, 185, 129, 0.36)',
          text: '#ecfdf5',
          mutedText: 'rgba(236, 253, 245, 0.90)',
          border: 'rgba(16, 185, 129, 0.58)',
          chipBg: 'rgba(6, 78, 59, 0.58)',
          commentBg: 'rgba(15, 23, 42, 0.74)',
          commentBorder: 'rgba(16, 185, 129, 0.42)',
          commentText: '#f0fdf4',
        },
        med: {
          bg: 'rgba(245, 158, 11, 0.36)',
          text: '#fefce8',
          mutedText: 'rgba(254, 252, 232, 0.90)',
          border: 'rgba(245, 158, 11, 0.60)',
          chipBg: 'rgba(120, 53, 15, 0.58)',
          commentBg: 'rgba(15, 23, 42, 0.74)',
          commentBorder: 'rgba(245, 158, 11, 0.42)',
          commentText: '#fef9c3',
        },
        high: {
          bg: 'rgba(244, 63, 94, 0.38)',
          text: '#fff1f2',
          mutedText: 'rgba(255, 241, 242, 0.92)',
          border: 'rgba(244, 63, 94, 0.62)',
          chipBg: 'rgba(136, 19, 55, 0.58)',
          commentBg: 'rgba(15, 23, 42, 0.74)',
          commentBorder: 'rgba(244, 63, 94, 0.44)',
          commentText: '#fff1f2',
        },
        note: {
          bg: 'rgba(100, 116, 139, 0.36)',
          text: '#f8fafc',
          mutedText: 'rgba(241, 245, 249, 0.88)',
          border: 'rgba(148, 163, 184, 0.54)',
          chipBg: 'rgba(30, 41, 59, 0.62)',
          commentBg: 'rgba(15, 23, 42, 0.74)',
          commentBorder: 'rgba(148, 163, 184, 0.40)',
          commentText: '#f8fafc',
        },
      };
      const map = isDark ? DARK : LIGHT;
      return { ...(map[tier] || map.note), isGlass: true };
    }

    /**
     * 6-Tier FTE Heat-Scale color based on % share of department available capacity.
     */
    function getFteCardColor(fte, capacityFte) {
      const val = Number(fte) || 0;
      if (val <= 0.0001) return '#64748b'; // Note-only / 0% (Slate)
      const cap = Number(capacityFte) || 0;
      if (cap <= 0.0001) return '#e11d48'; // >100% (Rose)
      const pct = (val / cap) * 100;
      if (pct <= 20) return '#0284c7';     // <= 20% (Sky)
      if (pct <= 40) return '#059669';     // 20-40% (Emerald)
      if (pct <= 65) return '#4f46e5';     // 40-65% (Indigo)
      if (pct <= 100) return '#d97706';    // 65-100% (Amber)
      return '#e11d48';                    // > 100% (Rose)
    }

    /* ---------- Mod 4: 3-Level FTE Demand Classifier (Green / Yellow / Red) ---------- */

    function getFte3Settings(db = getActiveDB()) {
      const raw = (db && db.settings && db.settings.fte3Scheme) || {};
      const basis = raw.basis === 'absoluteFte' ? 'absoluteFte' : 'capacityPct';
      const yellowPct = Math.max(5, Math.min(95, Number(raw.yellowPct ?? DEFAULT_FTE3_SCHEME.yellowPct) || 25));
      const redPct = Math.max(yellowPct + 5, Math.min(150, Number(raw.redPct ?? DEFAULT_FTE3_SCHEME.redPct) || 50));
      const yellowFte = Math.max(0.25, Math.min(50, Number(raw.yellowFte ?? DEFAULT_FTE3_SCHEME.yellowFte) || 1.0));
      const redFte = Math.max(yellowFte + 0.25, Math.min(100, Number(raw.redFte ?? DEFAULT_FTE3_SCHEME.redFte) || 2.5));
      const style = raw.style === 'solid' ? 'solid' : 'glass';
      return { basis, yellowPct, redPct, yellowFte, redFte, style };
    }

    /**
     * Classifies an allocation into 3 unmistakable WCAG AA demand tiers:
     * Green (#15803d + white), Yellow (#facc15 + slate-900), Red (#dc2626 + white)
     * plus non-colour glyphs for WCAG 1.4.1 accessibility.
     */
    function getFte3DemandTier(fte, capacityFte, db = getActiveDB()) {
      const val = Number(fte) || 0;
      if (val <= 0.0001) {
        return {
          tier: 'note',
          color: '#64748b',
          symbol: '✎',
          shortLabel: 'Note',
          ariaLabel: 'Note only (0 FTE)',
        };
      }
      const cfg = getFte3Settings(db);
      if (cfg.basis === 'absoluteFte') {
        if (val >= cfg.redFte) {
          return { tier: 'high', color: '#dc2626', symbol: '‼', shortLabel: 'High', ariaLabel: 'High demand (Red)' };
        }
        if (val >= cfg.yellowFte) {
          return { tier: 'med', color: '#facc15', symbol: '▲', shortLabel: 'Med', ariaLabel: 'Moderate demand (Yellow)' };
        }
        return { tier: 'low', color: '#15803d', symbol: '●', shortLabel: 'Low', ariaLabel: 'Low demand (Green)' };
      }
      const cap = Number(capacityFte) || 0;
      const pct = cap <= 0.0001 ? 999 : (val / cap) * 100;
      if (pct >= cfg.redPct) {
        return { tier: 'high', color: '#dc2626', symbol: '‼', shortLabel: 'High', ariaLabel: 'High demand (Red)' };
      }
      if (pct >= cfg.yellowPct) {
        return { tier: 'med', color: '#facc15', symbol: '▲', shortLabel: 'Med', ariaLabel: 'Moderate demand (Yellow)' };
      }
      return { tier: 'low', color: '#15803d', symbol: '●', shortLabel: 'Low', ariaLabel: 'Low demand (Green)' };
    }

    function renderFte3Legend(db = getActiveDB()) {
      const el = document.getElementById('fte3LegendLabels');
      if (!el) return;
      const cfg = getFte3Settings(db);
      const lowTh = getFte3CardTheme('low', db);
      const medTh = getFte3CardTheme('med', db);
      const highTh = getFte3CardTheme('high', db);
      const glassCls = cfg.style === 'glass' ? 'fte3-glass-card ' : '';
      const chipStyle = (th) => `background:${th.bg}; color:${th.text}; border:1px solid ${th.border};`;
      if (cfg.basis === 'absoluteFte') {
        el.innerHTML = `
          <span class="text-[10px] text-slate-400 uppercase tracking-wider font-bold">3-Level (FTE):</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(lowTh)}" aria-hidden="true">&#9679;</span>&lt; ${cfg.yellowFte}</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(medTh)}" aria-hidden="true">&#9650;</span>${cfg.yellowFte}–&lt;${cfg.redFte}</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(highTh)}" aria-hidden="true">&#8252;</span>&ge; ${cfg.redFte} FTE</span>`;
      } else {
        el.innerHTML = `
          <span class="text-[10px] text-slate-400 uppercase tracking-wider font-bold">3-Level (% Cap):</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(lowTh)}" aria-hidden="true">&#9679;</span>&lt; ${cfg.yellowPct}%</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(medTh)}" aria-hidden="true">&#9650;</span>${cfg.yellowPct}–${cfg.redPct - 1}%</span>
          <span class="inline-flex items-center gap-1"><span class="${glassCls}inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-bold" style="${chipStyle(highTh)}" aria-hidden="true">&#8252;</span>&ge; ${cfg.redPct}%</span>`;
      }
      const glassBtn = document.getElementById('fte3StyleGlassBtn');
      const solidBtn = document.getElementById('fte3StyleSolidBtn');
      if (glassBtn && solidBtn) {
        const isGlass = cfg.style !== 'solid';
        glassBtn.setAttribute('aria-pressed', String(isGlass));
        solidBtn.setAttribute('aria-pressed', String(!isGlass));
        glassBtn.className = isGlass
          ? 'px-2 py-0.5 rounded-md bg-indigo-600 text-white font-bold shadow-2xs transition cursor-pointer'
          : 'px-2 py-0.5 rounded-md text-slate-600 hover:text-slate-900 font-semibold transition cursor-pointer';
        solidBtn.className = !isGlass
          ? 'px-2 py-0.5 rounded-md bg-indigo-600 text-white font-bold shadow-2xs transition cursor-pointer'
          : 'px-2 py-0.5 rounded-md text-slate-600 hover:text-slate-900 font-semibold transition cursor-pointer';
      }
    }

    function setFte3Style(nextStyle) {
      const db = getActiveDB();
      if (!db || !db.settings) return;
      const cur = getFte3Settings(db);
      const valid = nextStyle === 'solid' ? 'solid' : 'glass';
      if (cur.style === valid) return;
      db.settings.fte3Scheme = { ...cur, style: valid };
      if (typeof recordChange === 'function') {
        recordChange('Settings', `Switched 3-Level FTE style to ${valid === 'solid' ? 'Classic Solid' : 'Translucent Glass'}`);
      }
      if (typeof touchDBAndSave === 'function') touchDBAndSave();
      renderFte3Legend(db);
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') {
        showToast(`3-Level style: ${valid === 'solid' ? 'Classic Solid' : 'Translucent Glass'}`, 'info');
      }
    }

    /**
     * Sorted copies of departments & projects for dropdown menus
     * (never mutates custom display order in db.departments / db.projects).
     */
    function getSortedDepartments(db = getActiveDB()) {
      return [...(db.departments || [])].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true })
      );
    }

    function getSortedProjects(db = getActiveDB()) {
      return [...(db.projects || [])].sort((a, b) => {
        const aAdmin = isNonFteProject(a);
        const bAdmin = isNonFteProject(b);
        if (aAdmin !== bAdmin) return aAdmin ? 1 : -1;
        const codeA = String(a.code || '').trim();
        const codeB = String(b.code || '').trim();
        if (codeA && codeB) {
          const cmp = codeA.localeCompare(codeB, undefined, { sensitivity: 'base', numeric: true });
          if (cmp !== 0) return cmp;
        } else if (codeA && !codeB) {
          return -1;
        } else if (!codeA && codeB) {
          return 1;
        }
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true });
      });
    }

    function isNonFteProject(p) {
      return Boolean(p && (p.nonFte || p.category === 'admin'));
    }

    function formatProjectOptionLabel(p) {
      const code = String(p?.code || '').trim();
      const name = String(p?.name || '').trim();
      const base = code ? `[${code}] ${name}` : name;
      if (isNonFteProject(p)) return `${base} (Admin · Non-FTE)`;
      if (p?.tentative) return `${base} (Pipeline)`;
      return base;
    }

    function getManpowerStep(unit = ui.manpowerUnit) {
      if (unit === 'days') return { step: 1, decimals: 1 };
      if (unit === 'hours') return { step: 4, decimals: 1 };
      return { step: 0.25, decimals: 2 };
    }

    function stepNumericInput(inputId, delta, min = 0, max = 999999, decimals = 2, onAfterChange = null) {
      const el = document.getElementById(inputId);
      if (!el) return;
      const cur = parseFloat(el.value);
      const base = isNaN(cur) ? 0 : cur;
      const factor = Math.pow(10, decimals);
      const next = Math.max(min, Math.min(max, Math.round((base + delta) * factor) / factor));
      el.value = String(next);
      triggerHaptic(8);
      if (typeof onAfterChange === 'function') onAfterChange(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function stepDateInput(inputId, deltaDays) {
      const el = document.getElementById(inputId);
      if (!el) return;
      const base = el.value && /^\d{4}-\d{2}-\d{2}$/.test(el.value)
        ? parseISODate(el.value)
        : new Date();
      base.setUTCDate(base.getUTCDate() + deltaDays);
      el.value = dateToISODate(base);
      triggerHaptic(8);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    /* ---------- ISO Week & Month Helpers (Weekly Source of Truth) ---------- */

    function pad2(n) { return String(n).padStart(2, '0'); }

    function dateToISODate(d) {
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }

    function parseISODate(isoStr) {
      const [y, m, d] = isoStr.split('-').map(Number);
      return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    }

    function dateToISOWeekKey(dateObj) {
      const d = new Date(Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate()));
      const dayNum = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
      return `${d.getUTCFullYear()}-W${pad2(weekNo)}`;
    }

    function isoWeekKeyToMonday(weekKey) {
      const [yStr, wStr] = weekKey.split('-W');
      const year = parseInt(yStr, 10);
      const week = parseInt(wStr, 10);
      const jan4 = new Date(Date.UTC(year, 0, 4));
      const jan4Day = jan4.getUTCDay() || 7;
      const week1Mon = new Date(jan4);
      week1Mon.setUTCDate(jan4.getUTCDate() - jan4Day + 1);
      const target = new Date(week1Mon);
      target.setUTCDate(week1Mon.getUTCDate() + (week - 1) * 7);
      return target;
    }

    function isoWeekKeyToThursday(weekKey) {
      const mon = isoWeekKeyToMonday(weekKey);
      const thu = new Date(mon);
      thu.setUTCDate(mon.getUTCDate() + 3);
      return thu;
    }

    function addWeeksToWeekKey(weekKey, delta) {
      const mon = isoWeekKeyToMonday(weekKey);
      mon.setUTCDate(mon.getUTCDate() + delta * 7);
      return dateToISOWeekKey(mon);
    }

    function addMonthsToMonthKey(monthKey, delta) {
      const [y, m] = monthKey.split('-').map(Number);
      const d = new Date(Date.UTC(y, (m - 1) + delta, 1));
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
    }

    function getCurrentMonthKey() {
      const now = new Date();
      return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
    }

    function getCurrentWeekKey() {
      const now = new Date();
      return dateToISOWeekKey(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    }

    const _monthWeeksCache = {};
    function getWeeksInMonth(monthKey) {
      if (_monthWeeksCache[monthKey]) return _monthWeeksCache[monthKey];
      const [y, m] = monthKey.split('-').map(Number);
      const firstDay = new Date(Date.UTC(y, m - 1, 1));
      const lastDay = new Date(Date.UTC(y, m, 0));
      const weeks = [];
      const seen = new Set();

      const cursor = new Date(firstDay);
      cursor.setUTCDate(cursor.getUTCDate() - 7);
      const end = new Date(lastDay);
      end.setUTCDate(end.getUTCDate() + 7);

      while (cursor <= end) {
        const wk = dateToISOWeekKey(cursor);
        if (!seen.has(wk)) {
          seen.add(wk);
          const thu = isoWeekKeyToThursday(wk);
          const thuMonth = `${thu.getUTCFullYear()}-${pad2(thu.getUTCMonth() + 1)}`;
          if (thuMonth === monthKey) weeks.push(wk);
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      _monthWeeksCache[monthKey] = weeks;
      return weeks;
    }

    function getWeekOwningMonth(weekKey) {
      const thu = isoWeekKeyToThursday(weekKey);
      return `${thu.getUTCFullYear()}-${pad2(thu.getUTCMonth() + 1)}`;
    }

    const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function formatPeriodHeader(periodKey, timeUnit) {
      const monthNames = MONTH_NAMES_SHORT;
      if (timeUnit === 'month') {
        const [y, m] = periodKey.split('-').map(Number);
        const wks = getWeeksInMonth(periodKey);
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return {
          title: `${monthNames[m - 1]} ${y}`,
          shortTitle: `${monthNames[m - 1]} '${String(y).slice(2)}`,
          sub: `${wks.length} wks`,
          dateRange: `1–${lastDay} ${monthNames[m - 1]} • ${wks.length} wks`
        };
      } else {
        const mon = isoWeekKeyToMonday(periodKey);
        const sun = new Date(mon);
        sun.setUTCDate(mon.getUTCDate() + 6);
        const [isoYearStr, wkNum] = periodKey.split('-');
        const m1 = monthNames[mon.getUTCMonth()];
        const m2 = monthNames[sun.getUTCMonth()];
        const y1 = mon.getUTCFullYear();
        const y2 = sun.getUTCFullYear();
        let dateRange;
        if (y1 !== y2) {
          dateRange = `${mon.getUTCDate()} ${m1} '${String(y1).slice(2)} – ${sun.getUTCDate()} ${m2} '${String(y2).slice(2)}`;
        } else if (m1 !== m2) {
          dateRange = `${mon.getUTCDate()} ${m1} – ${sun.getUTCDate()} ${m2}`;
        } else {
          dateRange = `${mon.getUTCDate()}–${sun.getUTCDate()} ${m1}`;
        }
        return {
          title: `${wkNum} '${String(isoYearStr || y1).slice(2)}`,
          shortTitle: `${wkNum} '${String(isoYearStr || y1).slice(2)}`,
          sub: `${mon.getUTCDate()} ${m1}`,
          dateRange
        };
      }
    }

    function getPeriodMidDateISO(periodKey, timeUnit) {
      if (timeUnit === 'month') return `${periodKey}-15`;
      return dateToISODate(isoWeekKeyToThursday(periodKey));
    }

    function addDaysToISODate(isoDate, deltaDays) {
      if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
      const d = parseISODate(isoDate);
      d.setUTCDate(d.getUTCDate() + (parseInt(deltaDays, 10) || 0));
      return dateToISODate(d);
    }

    /**
     * Builds universal period dropdown options (works in Safari, iOS, Firefox & Chrome).
     */
    function buildPeriodSelectOptions(anchorKey, timeUnit, backCount = 12, fwdCount = 24) {
      const options = [];
      for (let i = -backCount; i <= fwdCount; i++) {
        const pk = timeUnit === 'month'
          ? addMonthsToMonthKey(anchorKey, i)
          : addWeeksToWeekKey(anchorKey, i);
        const h = formatPeriodHeader(pk, timeUnit);
        options.push({ key: pk, label: `${h.title} (${h.dateRange || h.sub})` });
      }
      return options;
    }

    /**
     * Returns true when the user is actively typing or editing inside a text/number/date field,
     * select, textarea, contenteditable element, or an open inline quick-editor popover.
     */
    function ppIsUserActivelyEditing(rootEl = null) {
      if (typeof document === 'undefined') return false;
      const docRef = (rootEl && rootEl.ownerDocument) ? rootEl.ownerDocument : document;
      const active = docRef.activeElement;
      if (active && (!rootEl || (typeof rootEl.contains === 'function' && rootEl.contains(active)))) {
        const tag = String(active.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) return true;
        if (tag === 'INPUT') {
          const type = String(active.type || 'text').toLowerCase();
          if (!['checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(type)) return true;
        }
      }
      if (!rootEl && typeof docRef.querySelector === 'function') {
        if (docRef.querySelector('.pp-task-quick-wrap, .pp-note-quick-wrap, .inline-val-input, [data-pp-inline-quick-alloc], .pp-task-text-edit-wrap')) {
          return true;
        }
      }
      return false;
    }

    /**
     * Runs fn() immediately when not editing, or waits until the active field loses focus
     * (without focus moving to another input in the same editor wrapper).
     */
    function ppDeferUntilEditingEnds(fn, rootEl = null) {
      if (typeof fn !== 'function') return;
      const docRef = (rootEl && rootEl.ownerDocument) ? rootEl.ownerDocument : (typeof document !== 'undefined' ? document : null);
      if (!ppIsUserActivelyEditing(rootEl) || !docRef || typeof docRef.addEventListener !== 'function') {
        fn();
        return;
      }
      let settled = false;
      let timer = null;
      const checkAndRun = () => {
        if (settled) return;
        if (!ppIsUserActivelyEditing(rootEl)) {
          settled = true;
          docRef.removeEventListener('focusout', onFocusOut, true);
          fn();
        }
      };
      const onFocusOut = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(checkAndRun, 120);
      };
      docRef.addEventListener('focusout', onFocusOut, true);
    }

    globalThis.ppIsUserActivelyEditing = ppIsUserActivelyEditing;
    globalThis.ppDeferUntilEditingEnds = ppDeferUntilEditingEnds;



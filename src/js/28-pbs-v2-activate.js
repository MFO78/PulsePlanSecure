/* PBS v2 - part 6/7: activation layer (project-table buttons, host hooks, compatibility API).
 * Dormant while the legacy module (21-project-pbs.js) is present or the DOM is not a real browser DOM (test.mjs stub);
 * it activates automatically once 21-project-pbs.js is replaced by the stub. Registers nothing else at load. */
(function ppPbsV2Activate() {
  if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;
  const P = globalThis.__ppPbsV2;
  if (!P) return;
  if (!P.core || !P.ui || !P.view || !P.data || !P.tree || !P.io || !P.report) {
    if (typeof console !== 'undefined') console.warn('PBS v2: modules incomplete, PBS is disabled.');
    return;
  }
  if (typeof globalThis.openProjectPbsModal === 'function' || globalThis.__ppPbsTestApi) return; // legacy module still active

  const C = P.core;
  const D = P.data;
  const R = P.report;
  const PASS_MSG = 'Set or unlock the single session passphrase shared by your roadmap and all PBS files.';
  const cssEsc = (v) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(v)) : String(v));
  const encFormat = () => ((typeof PP_ENC_FORMAT === 'string' && PP_ENC_FORMAT) ? PP_ENC_FORMAT : 'pulseplan-encrypted-v1');

  /* ---------- Project-table PBS sync status bar & row buttons (Projects -> Portfolio) ---------- */
  function refreshProjectsSyncBar() {
    const sidecarHost = document.getElementById('ppProjectsSidecarHost');
    const panel = document.getElementById('subtab-projects');
    const mountTarget = sidecarHost || panel;
    if (!mountTarget || typeof C.getFolderSyncSummary !== 'function') return;
    const pbsOn = typeof C.isPbsModuleEnabled !== 'function' || C.isPbsModuleEnabled();
    const info = C.getFolderSyncSummary();
    let bar = document.getElementById('ppPbsProjectsSyncBar');
    if (!pbsOn || !info.supported) {
      if (bar) bar.remove();
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return;
    }
    P.view.injectStyles();
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ppPbsProjectsSyncBar';
      bar.className = 'pp-pbs-syncbar';
      mountTarget.insertBefore(bar, mountTarget.firstChild);
    } else if (sidecarHost && bar.parentElement !== sidecarHost) {
      sidecarHost.insertBefore(bar, sidecarHost.firstChild);
    }
    const esc = P.view.esc;
    let dotColor = '#94a3b8';
    let textHtml = '<strong>PBS Folder Sync:</strong> Local browser cache';
    let actionsHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-xs" data-pbs-bar-act="link">Link PBS Folder</button>';
    if (info.connected) {
      dotColor = '#10b981';
      textHtml = `<strong>PBS Auto-Sync:</strong> <span>${esc(info.folderName || 'Shared Folder')}</span> <span style="opacity:.72">(syncing automatically)</span>`;
      actionsHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-xs" data-pbs-bar-act="sync">Sync Now</button> <button type="button" class="pp-pbs-btn pp-pbs-btn-xs" data-pbs-bar-act="link">Change Folder</button>';
    } else if (info.rememberedName) {
      dotColor = '#f59e0b';
      textHtml = `<strong>PBS Folder remembered:</strong> <span>${esc(info.rememberedName)}</span> <span style="opacity:.78">&mdash; click to resume automatic sync</span>`;
      actionsHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-xs pp-pbs-btn-primary" data-pbs-bar-act="reconnect">Reconnect PBS Folder</button>';
    } else if (info.dbFolderName) {
      dotColor = '#6366f1';
      textHtml = `<strong>Team PBS Folder:</strong> <span>${esc(info.dbFolderName)}</span> <span style="opacity:.78">&mdash; link folder on this device to auto-sync</span>`;
      actionsHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-xs pp-pbs-btn-primary" data-pbs-bar-act="link">Link PBS Folder</button>';
    }
    bar.innerHTML = `<div style="display:flex;align-items:center;gap:.45rem;min-width:0;flex-wrap:wrap"><span class="pp-pbs-syncbar-dot" style="background:${dotColor}" aria-hidden="true"></span><span>${textHtml}</span></div><div style="display:flex;align-items:center;gap:.35rem;flex-shrink:0">${actionsHtml}</div>`;
    if (!bar.__ppWired) {
      bar.__ppWired = true;
      bar.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-pbs-bar-act]') : null;
        if (!btn) return;
        const act = btn.getAttribute('data-pbs-bar-act');
        if (act === 'reconnect') C.reconnectFolder().catch(() => {});
        else if (act === 'link') C.linkFolder().catch(() => {});
        else if (act === 'sync') C.pollFolderBackground({ force: true, notify: true }).catch(() => {});
      });
    }
    if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
  }

  function refreshProjectsTableBadges() {
    refreshProjectsSyncBar();
    const tbody = document.getElementById('dataProjectsBody');
    if (!tbody) return;
    const pbsOn = typeof C.isPbsModuleEnabled !== 'function' || C.isPbsModuleEnabled();
    if (!pbsOn) {
      tbody.querySelectorAll('button[data-pp-pbs-btn]').forEach(btn => btn.remove());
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
      const count = C.getItemCount(projId);
      const isPhone = typeof ppIsSmallMobileScreen === 'function' && ppIsSmallMobileScreen();
      const label = isPhone
        ? (count > 0 ? `PBS PDF (${count})` : 'PBS PDF')
        : (count > 0 ? `PBS (${count})` : 'PBS');
      const project = C.getProject(projId);
      let btn = cell.querySelector(`button[data-pp-pbs-btn="${cssEsc(projId)}"]`);
      if (!btn) {
        P.view.injectStyles();
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pp-pbs-trigger pp-pbs-proj-btn';
        btn.setAttribute('data-pp-pbs-btn', projId);
        btn.addEventListener('click', () => openProjectPbsModal(projId));
        cell.insertBefore(btn, cell.firstChild);
      }
      btn.title = isPhone
        ? 'Download complete PBS PDF (read-only on mobile — open on tablet or desktop to edit)'
        : 'Open separate encrypted Product Breakdown Structure (PBS)';
      btn.setAttribute('aria-label', `${isPhone ? 'Download complete PBS PDF' : 'Product Breakdown Structure'} for ${project ? project.name : projId}${count > 0 ? `, ${count} item${count === 1 ? '' : 's'}` : ''}`);
      if (btn.textContent !== label) btn.textContent = label;
    });
  }

  /* ---------- Dialog extras: passphrase button (decorates the pure view, wired once per dialog) ---------- */
  const baseBuildDialogHtml = P.view.buildDialogHtml;
  P.view.buildDialogHtml = function buildDialogHtmlWithPassphrase(ctx) {
    const html = baseBuildDialogHtml.call(this, ctx);
    if (typeof openSyncEncryptionDialog !== 'function') return html;
    const marker = '<input type="file" id="ppPbsJsonFileInput"';
    if (!html.includes(marker)) return html;
    const label = C.getSessionPassphrase() ? 'Encryption: on' : 'Set Passphrase';
    const btn = `<button type="button" class="pp-pbs-btn" id="ppPbsPassBtn" title="${PASS_MSG}">${label}</button>\n      `;
    return html.replace(marker, () => btn + marker);
  };

  function wireDialogExtras() {
    const dlg = (P.ui && typeof P.ui.getDialog === 'function') ? P.ui.getDialog() : document.getElementById('ppPbsDialog');
    if (!dlg || dlg.__ppPbsV2Extras) return;
    dlg.__ppPbsV2Extras = true;
    dlg.addEventListener('click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('#ppPbsPassBtn') : null;
      if (t && typeof openSyncEncryptionDialog === 'function') openSyncEncryptionDialog(PASS_MSG);
    });
  }

  async function openProjectPbsModal(projectId) {
    if (typeof C.isPbsModuleEnabled === 'function' && !C.isPbsModuleEnabled()) {
      C.toast('Per-Project PBS module is currently disabled in Setup -> Workspace Settings.', 'warning');
      return;
    }
    try {
      const pending = P.ui.open(projectId);
      wireDialogExtras();
      return await pending;
    } catch (err) {
      if (typeof console !== 'undefined') console.error(err);
      C.toast((err && err.message) || 'Could not open the PBS dialog.', 'error');
    }
  }

  /* ---------- PDF (kept as a standalone entry point for compatibility) ---------- */
  function openPrintView(model) {
    if (typeof window === 'undefined' || typeof window.open !== 'function') return;
    const url = URL.createObjectURL(new Blob([R.buildPrintHtml(model)], { type: 'text/html' }));
    const w = window.open(url, '_blank');
    if (!w) { C.toast('Popup blocked \u2014 allow popups or connect online for direct PDF export.', 'warning'); return; }
    w.addEventListener('load', () => { try { w.focus(); } catch (_e) {} });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function exportActivePbsPdf() {
    const S = C.state;
    if (!S.activeProjectId || !S.activeDoc) return;
    const project = C.getProject(S.activeProjectId);
    const date = new Date().toISOString().slice(0, 10);
    const model = R.buildReportModel(S.activeDoc, project, C.getDb(), C.getUserName(), date);
    const JsPdf = typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF ? window.jspdf.jsPDF : null;
    if (JsPdf) {
      try {
        const name = R.pdfFilename(project, S.activeProjectId, date);
        const pdfDoc = R.renderPdf(JsPdf, model);
        const pdfBlob = typeof pdfDoc.output === 'function' ? pdfDoc.output('blob') : null;
        if (pdfBlob && typeof shareOrDownloadFile === 'function') {
          const outcome = await shareOrDownloadFile(pdfBlob, name, 'application/pdf', `PBS Report — ${project ? project.code : 'Project'}`, { mode: 'download' });
          if (outcome === 'cancelled') return;
        } else if (pdfBlob) {
          const url = URL.createObjectURL(pdfBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 10000);
        } else {
          pdfDoc.save(name);
        }
        C.toast(`Exported ${name}`, 'success');
        return;
      } catch (err) {
        C.toast((err && err.message) || 'Vector PDF failed; opening print view.', 'warning');
      }
    }
    openPrintView(model);
  }

  function renderPbsSettingsModuleToggle() {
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
    const enabled = typeof C.isPbsModuleEnabled !== 'function' || C.isPbsModuleEnabled();
    const isAdmin = typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
    let row = document.getElementById('ppPbsModuleSettingsCard');
    if (!row) {
      row = document.createElement('div');
      row.id = 'ppPbsModuleSettingsCard';
      fieldset.insertBefore(row, document.getElementById('ppGanttModuleSettingsCard') || null);
    } else if (row.parentElement !== fieldset) {
      fieldset.insertBefore(row, document.getElementById('ppGanttModuleSettingsCard') || null);
    }
    row.innerHTML = `
      <label class="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs ${isAdmin ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'}">
        <input id="ppPbsEnabledToggle" type="checkbox" class="mt-0.5 rounded" ${enabled ? 'checked' : ''} ${isAdmin ? '' : 'disabled'} />
        <div class="min-w-0 flex-1">
          <div class="font-bold text-slate-800 flex items-center gap-2">
            <span>Per-Project Product Breakdown Structure (PBS) Module</span>
            ${isAdmin ? '' : '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">Admin only</span>'}
          </div>
          <p class="text-slate-500 mt-0.5 leading-relaxed">
            Adds hierarchical deliverable trees, maturity gates, SWaP-C roll-ups, lead-time vs. milestone risk tracking, and encrypted <code>pbs_&lt;CODE&gt;.json</code> sidecars to <strong>Projects &rarr; Portfolio</strong>. Disabling hides PBS UI and material cost roll-ups cleanly without deleting existing PBS files.
          </p>
        </div>
      </label>`;
    const cb = row.querySelector('#ppPbsEnabledToggle');
    if (cb && isAdmin) {
      cb.addEventListener('change', (ev) => {
        const db = typeof C.getLiveDbRef === 'function' ? C.getLiveDbRef() : C.getDb();
        if (!db) return;
        if (!db.settings || typeof db.settings !== 'object') db.settings = {};
        const nextEnabled = Boolean(ev.target.checked);
        db.settings.pbsEnabled = nextEnabled;
        if (typeof recordChange === 'function') {
          recordChange('Settings', `${nextEnabled ? 'Enabled' : 'Disabled'} Per-Project PBS module`);
        }
        if (typeof touchDBAndSave === 'function') touchDBAndSave();
        if (!nextEnabled) {
          C.stopPolling();
          P.ui.close();
          if (typeof document !== 'undefined') document.getElementById('ppHealthPbsLeadCard')?.remove();
        } else {
          C.tryAutoReconnectFolder({ allowPrompt: false }).catch(() => {});
          if (typeof ui !== 'undefined' && ui && ui.activeTab === 'health' && typeof globalThis.ppRenderHealthPbsLeadTime === 'function') {
            try { globalThis.ppRenderHealthPbsLeadTime(); } catch (_e) {}
          }
        }
        refreshProjectsTableBadges();
        if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
        C.toast(nextEnabled ? 'Per-Project PBS module enabled.' : 'Per-Project PBS module disabled (existing PBS files preserved).', 'info');
      });
    }
  }

  /* ---------- Host hooks ---------- */
  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('data:rendered', () => {
      refreshProjectsTableBadges();
      renderPbsSettingsModuleToggle();
    });
    globalThis.ppHooks.on('projects:rendered', refreshProjectsTableBadges);
    globalThis.ppHooks.on('auth:changed', renderPbsSettingsModuleToggle);
    globalThis.ppHooks.on('file:loaded', (payload) => {
      refreshProjectsTableBadges();
      renderPbsSettingsModuleToggle();
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
      const defer = Boolean(payload && payload.deferSidecarReconnect);
      if (!locked && !inDemo && !defer && typeof C.pollFolderBackground === 'function') {
        C.pollFolderBackground({ force: true }).catch(() => {});
      }
    });
  }
  if (typeof renderDataTab === 'function') {
    const nativeRenderDataTab = renderDataTab;
    renderDataTab = function (...args) {
      const res = nativeRenderDataTab.apply(this, args);
      if (!globalThis.ppHooks) {
        refreshProjectsTableBadges();
        renderPbsSettingsModuleToggle();
      }
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
      if (!locked && !inDemo && typeof C.pollFolderBackground === 'function') {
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
      if (!locked && !inDemo && typeof C.pollFolderBackground === 'function') {
        C.pollFolderBackground({ force: false, minIntervalMs: 3000 }).catch(() => {});
      }
      return res;
    };
  }

  let lastPassphraseSeen = C.getSessionPassphrase();
  if (typeof updateSyncEncryptionBadges === 'function') {
    const nativeUpdateEncBadges = updateSyncEncryptionBadges;
    updateSyncEncryptionBadges = function (...args) {
      const res = nativeUpdateEncBadges.apply(this, args);
      if (typeof P.ui.refreshStatus === 'function') P.ui.refreshStatus();
      else P.ui.render();
      refreshProjectsTableBadges();
      const curPass = C.getSessionPassphrase();
      if (curPass && curPass !== lastPassphraseSeen) {
        lastPassphraseSeen = curPass;
        const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
        const inDemo = typeof ui !== 'undefined' && ui && ui.demoMode;
        if (!locked && !inDemo && typeof C.pollFolderBackground === 'function') {
          C.pollFolderBackground({ force: true }).catch(() => {});
        }
      } else if (!curPass) {
        lastPassphraseSeen = '';
      }
      return res;
    };
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', () => {
      if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
      if (typeof ui !== 'undefined' && ui && ui.demoMode) return;
      C.pollFolderBackground({ force: false, minIntervalMs: 2500 }).catch(() => {});
    }, { passive: true });
  }

  if (typeof MANUAL_SECTIONS !== 'undefined' && Array.isArray(MANUAL_SECTIONS)) {
    const wn = MANUAL_SECTIONS.find(s => s && s.id === 'whatsnew');
    if (wn && typeof wn.bodyHtml === 'string' && !wn.bodyHtml.includes('Product Breakdown Structure (PBS)')) {
      wn.keywords = `${wn.keywords || ''} pbs product breakdown structure expand fullscreen pdf field selector svg csv folder sync maturity acronym mass power mtbf lru spare manufacturer part number drawings procurement qty quantity renumber undo paste lead time risk`;
      wn.bodyHtml = wn.bodyHtml.replace(
        '</ul>',
        `<li>&bull; <strong>Per-Project Product Breakdown Structure (PBS):</strong> Open <strong>PBS</strong> on any project row in <strong>Projects &rarr; Portfolio</strong> to build a hierarchical deliverable tree with fullscreen <strong>Expand / Restore</strong> mode, maturity gates, optional engineering/procurement/documentation fields, persisted column-group toggles, automatic non-double-counting SWaP roll-ups, lead-time slip &amp; spares-gap risk alerts, Undo/Redo, auto-renumbering, and Excel paste. Files stay separate (<code class="px-1 rounded bg-white font-mono">pbs_&lt;CODE&gt;.json</code>) and reuse your single AES-256-GCM session passphrase, with Chrome/Edge folder auto-sync, rename migration, password-rotation re-encryption, and per-field conflict merge. Export <strong>CSV</strong>, an <strong>SVG diagram</strong>, or a customizable <strong>PDF</strong> with a per-field selector and quick presets.</li></ul>`
      );
    }
  }

  /* ---------- Public API (same global names as the legacy module) + Lifecycle Hooks ---------- */
  P.ui.setBadgeRefresh(refreshProjectsTableBadges);
  if (C.state && C.state.hooks) C.state.hooks.onBadges = refreshProjectsTableBadges;
  globalThis.openProjectPbsModal = openProjectPbsModal;
  if (typeof window !== 'undefined') {
    window.ppFlushPbsBeforeLock = () => C.flushBeforeLock();
    window.ppClearPbsMemoryAndStopSync = () => {
      P.ui.close();
      C.clearMemoryAndStopSync();
      refreshProjectsTableBadges();
    };
    window.ppReencryptAllPbsFilesInFolder = (oldPass, newPass) => C.reencryptAllPbsFilesInFolder(oldPass, newPass);
    window.ppTryAutoReconnectPbsFolder = (opts) => C.tryAutoReconnectFolder(opts);
    window.ppPollPbsFolderNow = (opts) => C.pollFolderBackground(opts);
    window.ppOnProjectCodeRenamedForPbs = (pid, prevCode, nextCode) => C.onProjectCodeRenamed(pid, prevCode, nextCode);
    window.ppResetDemoPbsCache = () => {
      C.state.demoCache = null;
      refreshProjectsTableBadges();
    };
  }
  if (typeof globalThis !== 'undefined' && globalThis.__PP_TEST_MODE__) {
    globalThis.__ppPbsTestApi = {
      normalizePbsDoc: (raw, project) => D.normalizePbsDoc(raw, project, C.getUserName()),
      encodePbsForDisk: async (doc, requireEncryption) => {
        const res = await D.encodePbsForDisk(doc, Boolean(requireEncryption) || C.state.activeWasEncrypted);
        if (res.encrypted) C.state.activeWasEncrypted = true;
        return res;
      },
      decodePbsFromText: async (rawText, project) => {
        let pre = null;
        try { pre = JSON.parse(rawText); } catch (_e) { /* decode reports invalid JSON */ }
        if (pre && typeof pre === 'object' && pre.format === encFormat() && typeof decryptPulsePlanData !== 'function') {
          throw new Error('Encryption engine unavailable in this environment.');
        }
        return D.decodePbsFromText(rawText, project, undefined, C.getUserName());
      },
      getPbsFilename: (project) => D.getPbsFilename(project, C.state.activeProjectId),
      supportsDirSync: () => C.supportsDirSync(),
      exportActivePbsPdf,
      core: C,
    };
  }
  P.activated = true;
  refreshProjectsTableBadges();
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      const mql = window.matchMedia('(max-width: 767px)');
      if (mql && typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', () => refreshProjectsTableBadges());
      }
    } catch (_e) {}
  }
  if (!(typeof ppIsSessionLocked === 'function' && ppIsSessionLocked())) {
    C.tryAutoReconnectFolder({ allowPrompt: false }).catch(() => {});
  }
})();

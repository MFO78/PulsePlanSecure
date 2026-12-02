/* "Sync now" button in Sync & Snapshots (Sync Connection tile).
 * Saves pending changes to the linked shared file (existing conflict guard + auto-merge in writeDBToLinkedFile)
 * and then checks the file for teammate updates (checkExternalFileUpdates). Also exposed as window.ppSyncNow(). */
(function ppSyncNowModule() {
  if (typeof document === 'undefined' || !document.head) return;

  let busy = false;

  function notify(msg, type) {
    if (typeof showToast === 'function') showToast(msg, type || 'info');
  }

  function setBusy(btn, on) {
    busy = on;
    if (!btn) return;
    btn.disabled = on;
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
    const label = btn.querySelector('[data-pp-sync-now-label]');
    if (label) {
      const hasDirty = !on && typeof cloneSyncSnapshot === 'function' && typeof areDBDataEqual === 'function' && typeof lastSyncedSnapshot !== 'undefined' && lastSyncedSnapshot && typeof liveDB !== 'undefined'
        ? !areDBDataEqual(cloneSyncSnapshot(liveDB), lastSyncedSnapshot)
        : false;
      label.textContent = on ? 'Syncing\u2026' : (hasDirty ? 'Save to Linked File' : 'Sync now');
    }
  }

  async function ppSyncNow(btn) {
    if (busy) return;
    const hasLink = typeof linkedFileHandle !== 'undefined' && linkedFileHandle;
    if (!hasLink) {
      notify('No shared file is linked yet. Link a shared .json file in Sync & Snapshots first.', 'warning');
      return;
    }
    if (typeof ui !== 'undefined' && ui && ui.demoMode) {
      notify('Sync is disabled in Demo mode.', 'info');
      return;
    }
    if (typeof ui !== 'undefined' && ui && ui.whatIfMode) {
      notify('Exit or commit What-If mode before syncing.', 'info');
      return;
    }
    setBusy(btn, true);
    try {
      const hadPendingDebounce = Boolean(typeof saveDebounceTimer !== 'undefined' && saveDebounceTimer);
      if (hadPendingDebounce) {
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = null;
      }
      const hasQueued = Boolean((typeof saveQueued !== 'undefined' && saveQueued) || hadPendingDebounce);
      const hasSnapshot = typeof lastSyncedSnapshot !== 'undefined' && Boolean(lastSyncedSnapshot);
      const isDirty = hasSnapshot && typeof liveDB !== 'undefined' && typeof cloneSyncSnapshot === 'function' && typeof areDBDataEqual === 'function'
        ? !areDBDataEqual(cloneSyncSnapshot(liveDB), lastSyncedSnapshot)
        : true;
      let res = null;
      if ((isDirty || hasQueued || !hasSnapshot) && typeof writeDBToLinkedFile === 'function') {
        res = await writeDBToLinkedFile();
      }
      if (res && res.locked) { notify('Session is locked. Unlock it before syncing.', 'warning'); return; }
      if (res && res.revoked) { notify('Your account access was revoked or requires an Administrator reset.', 'error'); return; }
      if (res && res.connectionLost) { notify('Shared file connection was lost. Reconnect to continue.', 'error'); return; }
      if (res && res.rejected) { notify('Shared file was rejected due to invalid data.', 'error'); return; }
      if (res && res.error) { notify(`Sync failed: ${res.error}`, 'error'); return; }
      if (res && res.conflict) return; // the Sync Conflict dialog is already open
      if (typeof checkExternalFileUpdates === 'function') await checkExternalFileUpdates();
      if (res && res.ok) notify('Synced with the shared file.', 'success');
      else if (res && res.queued) notify('A save is already in progress; it will finish shortly.', 'info');
      else notify('Checked the shared file for updates.', 'info');
    } catch (err) {
      notify(`Sync failed: ${(err && err.message) || 'unknown error'}`, 'error');
    } finally {
      setBusy(btn, false);
    }
  }
  globalThis.ppSyncNow = ppSyncNow;

  function injectButton() {
    const title = document.getElementById('syncHeroConnTitle');
    const tile = title && title.closest('.pp-sync-tile');
    if (!tile || tile.querySelector('[data-pp-sync-now]')) return;
    const wrap = document.createElement('div');
    wrap.className = 'pt-2';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-pp-sync-now', '1');
    btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60';
    btn.setAttribute('aria-label', 'Sync now: save changes to the shared file and check for teammate updates');
    btn.innerHTML = '<svg class="w-3.5 h-3.5" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h5M20 20v-5h-5M5.6 15A8 8 0 0018.4 9M18.4 9L20 9M5.6 15L4 15"/></svg><span data-pp-sync-now-label>Sync now</span>';
    btn.addEventListener('click', () => { ppSyncNow(btn); });
    wrap.appendChild(btn);
    tile.appendChild(wrap);
  }

  function start() {
    injectButton();
    if (typeof MutationObserver === 'undefined') return;
    const target = document.getElementById('tab-sync') || document.body;
    if (!target) return;
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      queueMicrotask(() => { pending = false; injectButton(); });
    }).observe(target, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

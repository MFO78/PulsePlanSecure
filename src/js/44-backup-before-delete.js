/* Backup before destructive deletes.
 * Deleting a project, department or milestone first downloads a JSON backup of the database
 * (the app's own downloadJsonBackup, encrypted when a passphrase is set). If the backup fails the delete is cancelled.
 * Hooks the two confirmation helpers from 09-modals.js:
 *  - openConfirmModal(title, message, confirmLabel, onConfirm, opts)   e.g. 'Delete Project', 'Delete Department'
 *  - ppConfirmAction({ title, message, ... }) -> Promise<boolean>      e.g. 'Delete N Milestone(s)?' (MS Project sync)
 * Skipped in Demo and What-If mode (no real data at risk). */
(function ppBackupBeforeDeleteModule() {
  if (typeof document === 'undefined' || !document.head) return;
  if (typeof openConfirmModal !== 'function') return;

  const GUARDED_TITLE_RE = /^\s*(delete|remove)\b[^?]*\b(projects?|departments?|milestones?)\b/i;
  const NOTE = 'A backup of the database will be downloaded first.';

  function isGuarded(title) {
    return GUARDED_TITLE_RE.test(String(title || ''));
  }

  function backupApplies() {
    if (typeof downloadJsonBackup !== 'function') return false;
    if (typeof ui !== 'undefined' && ui && (ui.demoMode || ui.whatIfMode)) return false;
    return true;
  }

  function withNote(message) {
    const m = String(message || '');
    return m.includes(NOTE) ? m : `${m}${m ? '\n\n' : ''}${NOTE}`;
  }

  function notify(msg, type) {
    if (typeof showToast === 'function') showToast(msg, type || 'info');
  }

  async function runBackup() {
    if (!backupApplies()) return true;
    try {
      const res = await downloadJsonBackup();
      if (res === false) throw new Error('Backup was not created');
      return true;
    } catch (err) {
      notify(`Backup failed (${(err && err.message) || 'unknown error'}). Nothing was deleted.`, 'error');
      return false;
    }
  }

  let suppressOpenWrap = false;

  const nativeOpenConfirmModal = openConfirmModal;
  openConfirmModal = function ppOpenConfirmModalWithBackup(title, message, confirmLabel, onConfirm, opts) {
    if (suppressOpenWrap || !isGuarded(title) || typeof onConfirm !== 'function' || !backupApplies()) {
      return nativeOpenConfirmModal.apply(this, arguments);
    }
    const guardedConfirm = async function () {
      if (await runBackup()) return onConfirm();
      return undefined;
    };
    return nativeOpenConfirmModal.call(this, title, withNote(message), confirmLabel, guardedConfirm, opts);
  };

  if (typeof ppConfirmAction === 'function') {
    const nativePpConfirmAction = ppConfirmAction;
    ppConfirmAction = function ppConfirmActionWithBackup(options) {
      const opts = options || {};
      if (!isGuarded(opts.title) || !backupApplies()) return nativePpConfirmAction.apply(this, arguments);
      let pending;
      suppressOpenWrap = true;
      try {
        pending = nativePpConfirmAction.call(this, { ...opts, message: withNote(opts.message) });
      } finally {
        suppressOpenWrap = false;
      }
      return Promise.resolve(pending).then(async (ok) => {
        if (!ok) return false;
        return runBackup();
      });
    };
  }
})();

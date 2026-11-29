/* Prompts the user inside the PBS dialog to link or reconnect a PBS Folder
 * when folder sync is not connected, preventing accidental data loss on reload
 * when plaintext browser storage is suppressed (encryption active).
 * Safe in Node.js test environments (guards document/head). */
(function ppPbsFolderPrompt() {
  if (typeof document === 'undefined' || !document.head) return;

  const STYLE_ID = 'pp-pbs-folder-prompt-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #ppPbsDialog .pp-pbs-folder-prompt {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: .6rem;
        margin-bottom: .75rem;
        padding: .65rem .85rem;
        border-radius: .7rem;
        border: 1px solid #f59e0b;
        background: #fffbeb;
        color: #78350f;
        font-size: 11.5px;
        line-height: 1.4;
      }
      #ppPbsDialog .pp-pbs-folder-prompt-msg {
        flex: 1 1 260px;
        min-width: 0;
      }
      #ppPbsDialog .pp-pbs-folder-prompt-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: .4rem;
        flex: 0 0 auto;
      }
      html.dark #ppPbsDialog .pp-pbs-folder-prompt,
      body.dark #ppPbsDialog .pp-pbs-folder-prompt {
        background: rgba(180, 83, 9, .22);
        border-color: #d97706;
        color: #fde68a;
      }
    `;
    document.head.appendChild(style);
  }

  let dismissedInSession = false;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isPlaintextSuppressed() {
    if (typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage()) return true;
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return true;
    return false;
  }

  function updatePrompt() {
    const dlg = document.getElementById('ppPbsDialog');
    if (!dlg) return;
    const body = dlg.querySelector('.pp-pbs-body');
    if (!body) return;

    const existing = body.querySelector('#ppPbsFolderPromptBanner');
    const P = globalThis.__ppPbsV2;
    const C = P && P.core;
    if (!C || typeof C.getFolderSyncSummary !== 'function') {
      if (existing) existing.remove();
      return;
    }

    if (typeof ui !== 'undefined' && ui && ui.demoMode) {
      if (existing) existing.remove();
      return;
    }

    const info = C.getFolderSyncSummary();
    if (info.connected) {
      dismissedInSession = false;
      if (existing) existing.remove();
      return;
    }

    if (dismissedInSession) {
      if (existing) existing.remove();
      return;
    }

    const encryptedMode = isPlaintextSuppressed();
    let msgHtml = '';
    let btnHtml = '';

    if (info.supported) {
      if (info.rememberedName) {
        msgHtml = `<strong>PBS Folder disconnected (${esc(info.rememberedName)}):</strong> Reconnect your PBS Folder to load and auto-save encrypted PBS files across reloads.`;
        btnHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-primary pp-pbs-btn-xs" data-pp-fp-act="reconnect">Reconnect PBS Folder</button>';
      } else {
        const extra = encryptedMode
          ? 'While encryption is active, PBS edits stay in memory only and will be lost on reload.'
          : 'Link a local or shared folder to auto-save encrypted PBS files across reloads.';
        msgHtml = `<strong>No PBS Folder linked:</strong> ${extra}`;
        btnHtml = '<button type="button" class="pp-pbs-btn pp-pbs-btn-primary pp-pbs-btn-xs" data-pp-fp-act="link">Link PBS Folder</button>';
      }
    } else if (encryptedMode) {
      msgHtml = '<strong>Folder sync unavailable in this browser:</strong> While encryption is active, export your PBS JSON before reloading to keep your changes.';
    } else {
      if (existing) existing.remove();
      return;
    }

    let banner = existing;
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'ppPbsFolderPromptBanner';
      banner.className = 'pp-pbs-folder-prompt';
      banner.setAttribute('role', 'alert');
      body.insertBefore(banner, body.firstChild);
    }

    const bannerHtml = `
      <div class="pp-pbs-folder-prompt-msg">${msgHtml}</div>
      <div class="pp-pbs-folder-prompt-actions">
        ${btnHtml}
        <button type="button" class="pp-pbs-btn pp-pbs-btn-xs" data-pp-fp-act="dismiss" aria-label="Dismiss PBS folder reminder">Dismiss</button>
      </div>
    `;
    /* Only rewrite when the content changed: an unconditional innerHTML write fires the body MutationObserver
     * and re-schedules updatePrompt() every frame (infinite DOM loop, repeated role="alert" announcements). */
    if (banner.__ppHtml !== bannerHtml) {
      banner.__ppHtml = bannerHtml;
      banner.innerHTML = bannerHtml;
    }

    if (!banner.__ppWired) {
      banner.__ppWired = true;
      banner.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-pp-fp-act]') : null;
        if (!btn) return;
        const act = btn.getAttribute('data-pp-fp-act');
        if (act === 'dismiss') {
          dismissedInSession = true;
          banner.remove();
        } else if (act === 'reconnect' && typeof C.reconnectFolder === 'function') {
          C.reconnectFolder().then(updatePrompt).catch(() => {});
        } else if (act === 'link' && typeof C.linkFolder === 'function') {
          C.linkFolder().then(updatePrompt).catch(() => {});
        }
      });
    }
  }

  let rafId = 0;
  function scheduleUpdate() {
    if (rafId) return;
    const cb = () => {
      rafId = 0;
      updatePrompt();
    };
    if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(cb);
    else rafId = setTimeout(cb, 30);
  }

  function init() {
    updatePrompt();
    if (typeof MutationObserver === 'function' && document.body) {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const inBanner = m.target && m.target.closest && m.target.closest('#ppPbsFolderPromptBanner');
          if (!inBanner && m.addedNodes && m.addedNodes.length) {
            scheduleUpdate();
            break;
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

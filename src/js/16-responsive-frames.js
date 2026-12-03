/* Shared screen-dialog containment, mobile touch-target ergonomics & virtual-keyboard viewport sync.
 * Deliberately excludes PDF/print geometry. */
(function ppInstallResponsiveFrames() {
  if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;
  if (document.getElementById('pp-responsive-frames')) return;
  const style = document.createElement('style');
  style.id = 'pp-responsive-frames';
  style.textContent = `
@media screen {
  button, a, summary, select, input, textarea, [role="button"] {
    touch-action: manipulation;
  }
  #modalCard, dialog.mobile-sheet {
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    max-width: calc(100vw - 1.5rem);
    max-height: calc(100vh - 2rem);
    max-height: calc(100dvh - 2rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    max-height: calc(var(--pp-vvh, 100dvh) - 2rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    scroll-padding-bottom: 5rem;
    overflow-wrap: anywhere;
  }
  dialog.mobile-sheet {
    max-width: 100vw;
  }
  #modalCard :where(div, section, article, form, fieldset, legend, label),
  dialog.mobile-sheet :where(div, section, article, form, fieldset, legend, label) {
    min-width: 0;
    box-sizing: border-box;
  }
  #modalCard fieldset, dialog.mobile-sheet fieldset {
    min-inline-size: 0;
    max-inline-size: 100%;
  }
  #modalCard :where(input, select, textarea),
  dialog.mobile-sheet :where(input, select, textarea) {
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  #modalCard :where(img, video, canvas, iframe),
  dialog.mobile-sheet :where(img, video, canvas, iframe) {
    max-width: 100%;
  }
  #modalCard :where(img, video), dialog.mobile-sheet :where(img, video) { height: auto; }
}
@media screen and (max-width: 767px) {
  #modalCard { width: calc(100% - 1.5rem); }
  dialog.mobile-sheet { width: 100%; max-width: 100vw; }
  #modalCard > div { padding: 1rem; }
  #modalCard :where(h1, h2, h3, p, label, legend),
  dialog.mobile-sheet :where(h1, h2, h3, p, label, legend) {
    overflow-wrap: anywhere;
  }
  #modalCard .grid,
  dialog.mobile-sheet .grid:not(.grid-cols-2):not(.grid-cols-3):not(.grid-cols-4) {
    grid-template-columns: minmax(0, 1fr);
  }
  dialog.mobile-sheet .grid-cols-4 > button {
    padding: .45rem .2rem;
    font-size: 11px;
    white-space: nowrap;
  }
  #modalCard .flex, dialog.mobile-sheet .flex { flex-wrap: wrap; }
  #modalCard label.flex, dialog.mobile-sheet label.flex { flex-wrap: nowrap; }
  #modalCard .flex:has(> button[aria-label="Close dialog"]) {
    flex-wrap: nowrap !important;
    align-items: flex-start !important;
    justify-content: space-between;
    gap: .5rem;
  }
  #modalCard .flex:has(> button[aria-label="Close dialog"]) > :first-child {
    min-width: 0;
    flex: 1 1 auto;
  }
  #modalCard button[aria-label="Close dialog"] {
    flex: 0 0 auto !important;
    width: 36px;
    min-width: 36px;
    height: 36px;
    min-height: 36px;
    padding: 0;
  }
  #modalCard .flex:has(> input[type="number"]),
  #modalCard .inline-flex:has(> input[type="number"]) {
    flex-wrap: nowrap !important;
    align-items: center !important;
    width: 100%;
  }
  #modalCard :where(.flex, .inline-flex):has(> input[type="number"]) > input[type="number"] {
    flex: 1 1 0% !important;
    width: auto !important;
    min-width: 0 !important;
  }
  #modalCard :where(.flex, .inline-flex):has(> input[type="number"]) > button {
    flex: 0 0 auto !important;
    width: 42px;
    min-width: 42px;
  }
  #modalCard :where([class*="max-h-"]):not(#ppCmdResults) {
    max-height: none !important;
    overflow-y: visible !important;
  }
  #modalCard select, dialog.mobile-sheet select, #tab-health select {
    height: 42px;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #modalCard :where(input[type=checkbox], input[type=radio]),
  dialog.mobile-sheet :where(input[type=checkbox], input[type=radio]) { flex-shrink: 0; }
  #modalCard button, dialog.mobile-sheet button {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  #modalCard .truncate, dialog.mobile-sheet .truncate {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    overflow-wrap: anywhere;
  }
  #modalCard #mPdfHorizonSummary { flex: 1 1 12rem; }
  #modalCard #btnGeneratePdfSubmit { flex: 1 1 12rem; min-height: 44px; }
  #modalCard :where(select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])),
  dialog.mobile-sheet :where(select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])),
  #ppPbsDialog :where(select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])) {
    font-size: max(16px, 1rem);
  }
  #modalCard :where(select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=color])) {
    width: 100%;
  }
}
@media screen and (max-width: 767px) and (pointer: coarse) {
  #modalCard button, dialog.mobile-sheet button {
    min-height: 44px;
  }
  #modalCard :where(select, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])),
  dialog.mobile-sheet :where(select, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])) {
    min-height: 44px;
  }
  #modalCard select, dialog.mobile-sheet select, #tab-health select {
    height: 44px;
  }
  .pp-fin-pill {
    height: 2rem;
    min-height: 32px;
    padding: .2rem .42rem;
    font-size: 10px;
  }
}
`;
  document.head.appendChild(style);

  /* Track visualViewport height so modals shrink cleanly above mobile virtual keyboards. */
  if (typeof window !== 'undefined' && window.visualViewport && document.documentElement && document.documentElement.style) {
    const vv = window.visualViewport;
    let rafId = 0;
    const syncViewportHeight = () => {
      rafId = 0;
      if (Number.isFinite(vv.height) && vv.height > 120) {
        document.documentElement.style.setProperty('--pp-vvh', `${Math.round(vv.height)}px`);
      }
    };
    const scheduleSync = () => {
      if (rafId) return;
      rafId = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(syncViewportHeight)
        : setTimeout(syncViewportHeight, 16);
    };
    syncViewportHeight();
    if (typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', scheduleSync, { passive: true });
      vv.addEventListener('scroll', scheduleSync, { passive: true });
    }
  }
})();

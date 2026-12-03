/* Compact header selector and touch-friendly paired-card action controls. */
(function ppCompactMobileControls() {
  if (typeof document === 'undefined' || !document.head || typeof document.head.appendChild !== 'function' || typeof document.createElement !== 'function' || typeof syncMobileControlsUI !== 'function' || typeof renderMobileMatrixCards !== 'function') return;
  const sync = syncMobileControlsUI;
  const render = renderMobileMatrixCards;
  const css = document.createElement('style');
  css.id = 'pp-mobile-compact-controls-style';
  css.textContent = `
@media (max-width: 767px) {
  #pp-mobile-layout { font-size: 12px; width: auto !important; min-width: 0; max-width: 4.85rem; min-height: 32px; height: auto !important; line-height: 1.2; padding: .2rem .25rem; border-radius: .5rem; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--surface-subtle, #f8fafc); touch-action: manipulation; }
}
@media (max-width: 767px) and (pointer: coarse) {
  #pp-mobile-layout { font-size: max(16px, 1rem) !important; max-width: 5.15rem; min-height: 36px; padding: .2rem .3rem; }
}
.pp-period-pair [class~="p-2"], .pp-period-pair [class~="p-2.5"], .pp-period-pair [class~="p-3"], .pp-period-pair [class~="p-3.5"], .pp-period-pair [class~="p-4"] { padding: .35rem; }
.pp-period-pair [class~="px-2.5"], .pp-period-pair [class~="px-3"] { padding-left: .35rem; padding-right: .35rem; }
.pp-period-pair [class~="gap-2"], .pp-period-pair [class~="gap-2.5"] { gap: .3rem; }
.pp-period-pair .pp-mcard-controls { flex-wrap: wrap; gap: .3rem; }
.pp-period-pair .pp-mcard-stepper { flex: 1 1 100%; justify-content: space-between; gap: .2rem; min-width: 0; }
.pp-period-pair .pp-mcard-stepper > button { flex: 0 0 32px; width: 32px; min-width: 32px; height: 32px; min-height: 32px; padding: 0; touch-action: manipulation; }
.pp-period-pair .pp-mcard-stepper > span { flex: 1 1 0%; min-width: 0; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-period-pair button.pp-compact-action { display: inline-flex; align-items: center; justify-content: center; flex: 1 1 100%; width: 100%; max-width: none; min-width: 0; min-height: 30px; padding: .2rem .45rem; font-size: 11px; line-height: 1.15; white-space: nowrap; overflow-wrap: normal; touch-action: manipulation; }
.pp-period-pair .pp-compact-footer { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .3rem; }
.pp-period-pair .pp-compact-footer:has(> :nth-child(3)) > :first-child { grid-column: 1 / -1; }
.pp-period-pair button.pp-compact-footer-button { width: 100%; min-width: 0; max-width: 100%; min-height: 36px; padding: .28rem .35rem; font-size: 11px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; touch-action: manipulation; }
@media (pointer: coarse) {
  .pp-period-pair .pp-mcard-stepper > button { flex: 0 0 36px; width: 36px; min-width: 36px; height: 36px; min-height: 36px; }
  .pp-period-pair button.pp-compact-action { min-height: 34px; }
  .pp-period-pair button.pp-compact-footer-button { min-height: 38px; padding: .35rem .4rem; }
}
`;
  document.head.appendChild(css);
  function matchLive() {
    if (!isMobileViewport() || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return;
    const select = document.getElementById('pp-mobile-layout');
    const chip = document.getElementById('mobileHeaderModeChip');
    if (!select || !chip) return;
    const themeKey = document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    if (select.dataset && select.dataset.ppFontSynced === themeKey) return;
    const live = window.getComputedStyle(chip);
    /* Preserve typography family/weight without forcing sub-16px font-size that triggers iOS Safari auto-zoom. */
    ['font-family', 'font-weight', 'letter-spacing'].forEach(property => {
      const value = live.getPropertyValue(property);
      if (value) select.style.setProperty(property, value);
    });
    if (select.dataset) select.dataset.ppFontSynced = themeKey;
  }
  syncMobileControlsUI = function(db) { const result = sync(db); matchLive(); return result; };
  function abbreviateActions(pair) {
    pair.querySelectorAll('button').forEach(button => {
      const text = button.textContent.replace(/\s+/g,' ').trim();
      if (!/^actions?[\s.\u22ef\u2026\u00b7]*$/i.test(text)) return;
      button.textContent = 'Actions \u22ef';
      button.classList.add('pp-compact-action');
      if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', 'Period actions');
      button.setAttribute('title', 'Period actions');
    });
  }
  function compactFooterButtons(pair) {
    const isFooter = button => button.tagName === 'BUTTON' && /^(?:\+\s*)?allocate$|^capacity$|^notes$/i.test(button.textContent.replace(/\s+/g,' ').trim());
    pair.querySelectorAll('button').forEach(button => {
      if (!isFooter(button)) return;
      button.classList.add('pp-compact-footer-button');
      const parent = button.parentElement;
      if (parent && Array.from(parent.children).every(isFooter)) parent.classList.add('pp-compact-footer');
    });
  }
  renderMobileMatrixCards = function() {
    const result = render();
    if (!isMobileViewport() || ui.mobileLayoutMode !== 'cards2') return result;
    const deck = document.getElementById('mobileMatrixDeck');
    const pair = deck && deck.querySelector('.pp-period-pair');
    if (pair) { abbreviateActions(pair); compactFooterButtons(pair); }
    return result;
  };
})();

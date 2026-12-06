/* Phase 2 Mobile UX enhancements:
 * 1. Restores Health & Evolution quick controls (.pp-health-ctrl-bar) on mobile inside a native
 *    semantic <details> disclosure drawer (collapsed by default on phones; transparent on desktop).
 * 2. Makes the Health Pareto SVG fluid on narrow viewports (removes min-w-[480px] overflow floor).
 * 3. Adds subtle horizontal scroll-shadow cues and a sticky Project column for mobile data tables.
 * 4. Adds a collapsible "Summary, Filters & Columns" toggle inside #ppPbsDialog on mobile so PBS
 *    deliverable rows are immediately visible without excessive vertical scrolling.
 * Safe in Node.js test environments (guards document/head). */
(function ppMobileUxPhase2Module() {
  if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;

  const STYLE_ID = 'pp-mobile-ux-phase2-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .pp-mobile-health-drawer > summary { display: none; }
      .pp-pbs-mobile-chrome-toggle { display: none; }

      /* Subtle horizontal scroll-shadow cues for responsive tables */
      #ppHealthPbsLeadCard .overflow-x-auto,
      #tab-projects .overflow-x-auto,
      #tab-health .overflow-x-auto,
      #tab-data .overflow-x-auto,
      #ppPbsDialog .pp-pbs-table-wrap {
        -webkit-overflow-scrolling: touch;
        overscroll-behavior-x: contain;
        background-image:
          linear-gradient(to right, rgba(255, 255, 255, 1), rgba(255, 255, 255, 0)),
          linear-gradient(to left, rgba(255, 255, 255, 1), rgba(255, 255, 255, 0)),
          radial-gradient(farthest-side at 0 50%, rgba(15, 23, 42, 0.14), rgba(15, 23, 42, 0)),
          radial-gradient(farthest-side at 100% 50%, rgba(15, 23, 42, 0.14), rgba(15, 23, 42, 0));
        background-position: left center, right center, left center, right center;
        background-repeat: no-repeat;
        background-size: 20px 100%, 20px 100%, 10px 100%, 10px 100%;
        background-attachment: local, local, scroll, scroll;
      }
      html.dark #ppHealthPbsLeadCard .overflow-x-auto,
      body.dark #ppHealthPbsLeadCard .overflow-x-auto,
      html.dark #tab-projects .overflow-x-auto,
      body.dark #tab-projects .overflow-x-auto,
      html.dark #tab-health .overflow-x-auto,
      body.dark #tab-health .overflow-x-auto,
      html.dark #tab-data .overflow-x-auto,
      body.dark #tab-data .overflow-x-auto,
      html.dark #ppPbsDialog .pp-pbs-table-wrap,
      body.dark #ppPbsDialog .pp-pbs-table-wrap {
        background-image:
          linear-gradient(to right, rgba(15, 23, 42, 1), rgba(15, 23, 42, 0)),
          linear-gradient(to left, rgba(15, 23, 42, 1), rgba(15, 23, 42, 0)),
          radial-gradient(farthest-side at 0 50%, rgba(0, 0, 0, 0.45), rgba(0, 0, 0, 0)),
          radial-gradient(farthest-side at 100% 50%, rgba(0, 0, 0, 0.45), rgba(0, 0, 0, 0));
      }

      @media screen and (max-width: 767px) {
        /* 1. Native collapsible Health controls drawer */
        .pp-mobile-health-drawer {
          margin-bottom: .75rem;
          border: 1px solid var(--border-subtle, #e2e8f0);
          border-radius: .85rem;
          background: var(--surface-card, #ffffff);
          overflow: hidden;
        }
        .pp-mobile-health-drawer > summary {
          display: flex;
          align-items: center;
          justify-content: space-between;
          min-height: 44px;
          padding: .5rem .85rem;
          font-size: 12px;
          font-weight: 700;
          color: var(--text-primary, #0f172a);
          cursor: pointer;
          list-style: none;
          touch-action: manipulation;
        }
        .pp-mobile-health-drawer > summary::-webkit-details-marker { display: none; }
        .pp-mobile-health-drawer > summary::after {
          content: '+';
          font-size: 15px;
          font-weight: 700;
          color: #6366f1;
          line-height: 1;
        }
        .pp-mobile-health-drawer[open] > summary::after { content: '-'; }
        .pp-mobile-health-drawer[open] > .pp-health-ctrl-bar {
          display: flex !important;
          margin-bottom: 0;
          border: 0;
          border-top: 1px solid var(--border-subtle, #e2e8f0);
          border-radius: 0;
          padding: .65rem .75rem;
        }
        .pp-mobile-health-drawer .pp-health-seg {
          min-height: 36px;
          padding: .35rem .6rem;
        }

        /* 2. Fluid Health Pareto SVG on narrow phones */
        #ppHealthParetoCard svg {
          min-width: 0 !important;
          width: 100%;
          height: auto;
        }

        /* 3. Sticky Project column in PBS Lead Time risk table */
        #ppHealthPbsLeadCard table th:first-child,
        #ppHealthPbsLeadCard table td:first-child {
          position: sticky;
          left: 0;
          z-index: 1;
          background: var(--surface-card, #ffffff);
          box-shadow: 2px 0 6px -3px rgba(15, 23, 42, 0.14);
        }
        #ppHealthPbsLeadCard table thead th:first-child {
          background: var(--surface-subtle, #f8fafc);
          z-index: 2;
        }
        html.dark #ppHealthPbsLeadCard table td:first-child,
        body.dark #ppHealthPbsLeadCard table td:first-child {
          background: #0f172a;
        }
        html.dark #ppHealthPbsLeadCard table thead th:first-child,
        body.dark #ppHealthPbsLeadCard table thead th:first-child {
          background: #1e293b;
        }

        /* 4. Collapsible PBS summary, filters & column picker chrome */
        #ppPbsDialog .pp-pbs-table-wrap {
          max-height: none !important;
          overflow: visible !important;
          border: 0 !important;
        }
        #ppPbsDialog .pp-pbs-toolbar,
        #ppPbsDialog .pp-pbs-colbar {
          padding-right: 1.25rem;
          -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 16px), transparent 100%);
          mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 16px), transparent 100%);
        }
        #ppPbsDialog .pp-pbs-mobile-chrome-toggle {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          min-height: 40px;
          padding: .4rem .85rem;
          border: 0;
          border-bottom: 1px solid var(--border-subtle, #e2e8f0);
          background: var(--surface-subtle, #f8fafc);
          color: var(--text-primary, #334155);
          font-size: 11.5px;
          font-weight: 700;
          text-align: left;
          cursor: pointer;
          touch-action: manipulation;
        }
        html.dark #ppPbsDialog .pp-pbs-mobile-chrome-toggle,
        body.dark #ppPbsDialog .pp-pbs-mobile-chrome-toggle {
          background: #1e293b;
          color: #e2e8f0;
          border-bottom-color: #334155;
        }
        #ppPbsDialog[data-pp-pbs-chrome-open="0"] .pp-pbs-summary,
        #ppPbsDialog[data-pp-pbs-chrome-open="0"] .pp-pbs-filters,
        #ppPbsDialog[data-pp-pbs-chrome-open="0"] .pp-pbs-colbar {
          display: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  let pbsChromeOpen = false;

  function isNarrowScreen() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 767px)').matches;
    }
    return typeof window !== 'undefined' && Number(window.innerWidth) > 0 && window.innerWidth <= 767;
  }

  function enhanceHealthControlDrawer() {
    const bar = document.querySelector('#tab-health .pp-health-ctrl-bar') || document.querySelector('.pp-health-ctrl-bar');
    if (!bar || !bar.parentElement) return;
    let drawer = bar.parentElement.classList && bar.parentElement.classList.contains('pp-mobile-health-drawer')
      ? bar.parentElement
      : null;
    if (!drawer) {
      drawer = document.createElement('details');
      drawer.className = 'pp-mobile-health-drawer';
      drawer.setAttribute('data-pp-mobile-health-drawer', '1');
      if (!isNarrowScreen()) drawer.open = true;
      const summary = document.createElement('summary');
      summary.textContent = 'Health Controls & Horizon';
      drawer.appendChild(summary);
      bar.parentElement.insertBefore(drawer, bar);
      drawer.appendChild(bar);
    }
    if (!isNarrowScreen()) drawer.open = true;
  }

  function updatePbsChromeToggleLabel(dlg, btn) {
    const activeFilterCount = dlg
      ? Array.from(dlg.querySelectorAll('.pp-pbs-filters input, .pp-pbs-filters select')).filter((el) => String(el.value || '').trim() !== '').length
      : 0;
    const filterSuffix = (!pbsChromeOpen && activeFilterCount > 0) ? ` (${activeFilterCount} active)` : '';
    btn.setAttribute('aria-expanded', pbsChromeOpen ? 'true' : 'false');
    btn.textContent = pbsChromeOpen
      ? '− Hide Summary, Filters & Columns'
      : `+ Show Summary, Filters & Columns${filterSuffix}`;
  }

  function enhancePbsMobileChrome() {
    const dlg = document.getElementById('ppPbsDialog');
    if (!dlg) return;
    dlg.setAttribute('data-pp-pbs-chrome-open', pbsChromeOpen ? '1' : '0');
    const toolbar = dlg.querySelector('.pp-pbs-toolbar');
    if (!toolbar || !toolbar.parentElement) return;
    let btn = dlg.querySelector('.pp-pbs-mobile-chrome-toggle');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-pbs-mobile-chrome-toggle';
      btn.addEventListener('click', () => {
        pbsChromeOpen = !pbsChromeOpen;
        dlg.setAttribute('data-pp-pbs-chrome-open', pbsChromeOpen ? '1' : '0');
        updatePbsChromeToggleLabel(dlg, btn);
      });
      toolbar.insertAdjacentElement('afterend', btn);
    }
    updatePbsChromeToggleLabel(dlg, btn);
  }

  if (typeof renderHealthDashboard === 'function' && !renderHealthDashboard.__ppMobilePhase2Wrapped) {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function ppRenderHealthMobilePhase2(...args) {
      const res = nativeRenderHealth.apply(this, args);
      try { enhanceHealthControlDrawer(); } catch (_e) {}
      return res;
    };
    renderHealthDashboard.__ppMobilePhase2Wrapped = true;
  }

  const P = globalThis.__ppPbsV2;
  if (P && P.ui && typeof P.ui.render === 'function' && !P.ui.render.__ppMobilePhase2Wrapped) {
    const nativePbsRender = P.ui.render;
    const wrappedPbsRender = function ppPbsRenderMobilePhase2(...args) {
      const res = nativePbsRender.apply(this, args);
      try { enhancePbsMobileChrome(); } catch (_e) {}
      return res;
    };
    wrappedPbsRender.__ppMobilePhase2Wrapped = true;
    P.ui.render = wrappedPbsRender;
  }

  function init() {
    try { enhanceHealthControlDrawer(); } catch (_e) {}
    try { enhancePbsMobileChrome(); } catch (_e) {}
  }

  /* The drawer's <summary> is hidden outside the phone layout, so a drawer collapsed on a narrow screen
   * would leave the controls unreachable after widening (rotation / window resize). Force it open. */
  function syncDrawerToBreakpoint() {
    if (isNarrowScreen()) return;
    document.querySelectorAll('.pp-mobile-health-drawer').forEach((d) => { d.open = true; });
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(max-width: 767px)');
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', syncDrawerToBreakpoint);
    else if (typeof mq.addListener === 'function') mq.addListener(syncDrawerToBreakpoint);
  } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', syncDrawerToBreakpoint, { passive: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  globalThis.ppEnhanceMobilePhase2 = { enhanceHealthControlDrawer, enhancePbsMobileChrome };
})();

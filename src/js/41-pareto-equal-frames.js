/* Pareto Analysis (80/20 Drivers) + Pareto Breakdown: equal-height frames.
 * 37-health-pareto.js lays the two frames out in a grid with items-start so each sizes to its own content.
 * This rule overrides that on desktop so both frames stretch to the taller of the two for the CURRENT grouping only
 * (pure CSS grid stretch: no JavaScript height syncing and no cross-grouping padding). On small screens the frames stack.
 * Safe in Node.js test environments (guards document/head). */
(function ppParetoEqualFramesModule() {
  if (typeof document === 'undefined' || !document.head) return;
  const STYLE_ID = 'pp-pareto-equal-frames-style';
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    @media (min-width: 1024px) {
      #ppHealthParetoCard { align-items: stretch !important; }
      #ppHealthParetoCard > [data-pp-pareto-chart-frame],
      #ppHealthParetoCard > [data-pp-pareto-breakdown-frame] { height: 100%; }
    }
  `;
  document.head.appendChild(style);
})();

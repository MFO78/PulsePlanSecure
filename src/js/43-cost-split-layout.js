/* Layout for the Burn & Budget KPI row once the "Cost split" card (39-external-costs-edit.js) is added:
 * Budget, Window Burn, Over Budget, Avg Burn / Week and Cost split share one line on wide screens.
 * The row is found through the card itself (:has), so no markup of 30-health-burn-and-fixes.js is touched.
 * Below 1024px the row keeps its own layout and the Cost split card spans the full row. */
(function ppCostSplitLayoutModule() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById('ppCostSplitLayoutStyle')) return;
  const style = document.createElement('style');
  style.id = 'ppCostSplitLayoutStyle';
  style.textContent = `
    #ppHealthBurnBudgetFrame [data-pp-cost-split] { grid-column: 1 / -1; min-width: 0; }
    @media (min-width: 1024px) {
      #ppHealthBurnBudgetFrame div:has(> [data-pp-cost-split]) {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
      }
      #ppHealthBurnBudgetFrame [data-pp-cost-split] { grid-column: auto; }
    }
  `;
  document.head.appendChild(style);
})();

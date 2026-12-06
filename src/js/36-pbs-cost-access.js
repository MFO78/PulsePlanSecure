/* Allows users with Projects or Setup tab access (ppCanAccessTab('projects') || ppCanAccessTab('data')) to view and export
 * PBS unit costs (table, form, Pareto, CSV, PDF/SVG reports) even without Finance access,
 * while keeping all non-PBS financial data (day rates, budgets, Health burn, Finance Vault)
 * strictly restricted by ppCanAccessFinance() without mutating global permissions. */
(function ppPbsCostAccessForSetupUsers() {
  function canViewPbsCosts() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    if (typeof ppCanAccessFinance === 'function' && ppCanAccessFinance()) return true;
    if (typeof ppCanAccessTab === 'function' && (ppCanAccessTab('projects') || ppCanAccessTab('data'))) return true;
    return false;
  }

  globalThis.ppCanAccessPbsCost = canViewPbsCosts;
})();

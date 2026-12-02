/* Allows users with Setup & Data tab access (ppCanAccessTab('data')) to view and export
 * PBS unit costs (table, form, Pareto, CSV, PDF/SVG reports) even without Finance access,
 * while keeping all non-PBS financial data (day rates, budgets, Health burn, Finance Vault)
 * strictly restricted by ppCanAccessFinance(). */
(function ppPbsCostAccessForSetupUsers() {
  const P = globalThis.__ppPbsV2;
  if (!P) return;

  function canViewPbsCosts() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    if (typeof ppCanAccessFinance === 'function' && ppCanAccessFinance()) return true;
    if (typeof ppCanAccessTab === 'function' && ppCanAccessTab('data')) return true;
    return false;
  }

  globalThis.ppCanAccessPbsCost = canViewPbsCosts;

  function withPbsCostAccess(fn) {
    if (typeof fn !== 'function') return fn;
    return function ppPbsCostWrapped(...args) {
      const orig = globalThis.ppCanAccessFinance;
      if (typeof orig !== 'function' || orig() || !canViewPbsCosts()) {
        return fn.apply(this, args);
      }
      globalThis.ppCanAccessFinance = () => true;
      try {
        return fn.apply(this, args);
      } finally {
        globalThis.ppCanAccessFinance = orig;
      }
    };
  }

  function wrapMethods(obj, names) {
    if (!obj || typeof obj !== 'object') return;
    names.forEach((name) => {
      if (typeof obj[name] === 'function' && !obj[name].__ppPbsCostWrapped) {
        const wrapped = withPbsCostAccess(obj[name]);
        wrapped.__ppPbsCostWrapped = true;
        obj[name] = wrapped;
      }
    });
  }

  wrapMethods(P.view, ['buildDialogHtml']);
  wrapMethods(P.ui, ['render']);
  wrapMethods(P.tree, ['getAvailableParetoMetrics', 'getParetoMetricCounts', 'computeParetoData']);
  /* buildPbsCsv is the function that applies the Unit Cost finance gate (exportCsv is private to 27g). */
  wrapMethods(P.io, ['buildPbsCsv', 'exportCsv']);
  wrapMethods(P.report, ['buildReportModel', 'buildSvg', 'buildPrintHtml', 'renderPdf']);
})();

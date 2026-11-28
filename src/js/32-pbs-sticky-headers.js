/* Phase 1: Sticky vertical column headers for PBS tables.
 * Uses #ppPbsDialog specificity so rules apply cleanly regardless of style injection order.
 * Safe in Node.js test environments (guards document/head). */
(function ppPbsStickyHeaders() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById('pp-pbs-sticky-headers-style')) return;

  const style = document.createElement('style');
  style.id = 'pp-pbs-sticky-headers-style';
  style.textContent = `
    #ppPbsDialog .pp-pbs-table-wrap {
      overflow: auto;
      max-height: calc(92vh - 240px);
      max-height: calc(92dvh - 240px);
      min-height: 220px;
      border: 1px solid var(--border-subtle, #e2e8f0);
      border-radius: .6rem;
    }
    #ppPbsDialog.pp-pbs-expanded .pp-pbs-table-wrap {
      max-height: calc(100vh - 250px);
      max-height: calc(100dvh - 250px);
    }
    #ppPbsDialog .pp-pbs-table {
      border-collapse: separate;
      border-spacing: 0;
    }
    #ppPbsDialog .pp-pbs-table thead th {
      position: sticky;
      top: 0;
      z-index: 3;
      background: var(--surface-subtle, #f8fafc);
      box-shadow: inset 0 -1px 0 var(--border-subtle, #e2e8f0), 0 3px 8px -4px rgba(15, 23, 42, .14);
    }
    #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-code,
    #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-name {
      z-index: 6;
      background: var(--surface-subtle, #f8fafc);
    }
    @media (min-width: 900px) {
      #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-actions {
        z-index: 6;
        background: var(--surface-subtle, #f8fafc);
      }
    }
    html.dark #ppPbsDialog .pp-pbs-table-wrap,
    body.dark #ppPbsDialog .pp-pbs-table-wrap {
      border-color: #334155;
    }
    html.dark #ppPbsDialog .pp-pbs-table thead th,
    body.dark #ppPbsDialog .pp-pbs-table thead th,
    html.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-code,
    body.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-code,
    html.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-name,
    body.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-name {
      background: #1e293b;
      box-shadow: inset 0 -1px 0 #334155, 0 3px 10px -4px rgba(0, 0, 0, .55);
    }
    @media (min-width: 900px) {
      html.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-actions,
      body.dark #ppPbsDialog .pp-pbs-table.pp-pbs-sticky thead th.pp-pbs-th-actions {
        background: #1e293b;
        box-shadow: inset 0 -1px 0 #334155, 0 3px 10px -4px rgba(0, 0, 0, .55);
      }
    }
  `;
  document.head.appendChild(style);
})();

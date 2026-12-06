/* Phase 3: Sibling-preserving column sorting for PBS tables + global flat-table sorting.
 * Reuses globalThis.ppTableSort (from 33-table-sort.js).
 * Preserves PBS parent-child hierarchy, excludes Roadmap Matrix (table[data-period-count]),
 * and guards document/head for Node.js test environments. */
(function ppPbsAndGlobalSort() {
  if (typeof document === 'undefined' || !document.head) return;

  function getParser() {
    if (globalThis.ppTableSort && typeof globalThis.ppTableSort.parseSortValue === 'function') {
      return globalThis.ppTableSort.parseSortValue;
    }
    return (raw) => {
      const s = String(raw ?? '').trim();
      if (!s || s === '-') return { empty: true, type: 'empty', val: '' };
      const n = Number(s.replace(/[€$£,\s%]/g, ''));
      if (Number.isFinite(n) && s !== '') return { empty: false, type: 'num', val: n };
      return { empty: false, type: 'str', val: s.toLowerCase() };
    };
  }

  function compareParsed(a, b, dir) {
    if (a.empty && b.empty) return 0;
    if (a.empty) return 1;
    if (b.empty) return -1;
    let cmp = 0;
    if (a.type === 'num' && b.type === 'num') cmp = a.val - b.val;
    else cmp = String(a.val).localeCompare(String(b.val), undefined, { numeric: true, sensitivity: 'base' });
    return dir === 'descending' ? -cmp : cmp;
  }

  function getPbsRowDepth(tr) {
    if (tr.dataset && tr.dataset.depth !== undefined && tr.dataset.depth !== '') {
      const d = Number(tr.dataset.depth);
      if (Number.isFinite(d) && d >= 0) return d;
    }
    const codeCell = tr.querySelector('.pp-pbs-cell-code') || tr.children[0];
    if (codeCell) {
      const code = codeCell.textContent.replace(/\s+/g, ' ').trim();
      if (/^\d+(?:\.\d+)*$/.test(code)) {
        return code.split('.').length - 1;
      }
    }
    return 0;
  }

  function buildPbsTree(rows) {
    const roots = [];
    const stack = [];
    rows.forEach((tr) => {
      const depth = getPbsRowDepth(tr);
      const node = {
        tr,
        depth,
        orig: Number(tr.getAttribute('data-pp-orig-idx')),
        children: [],
      };
      while (stack.length && stack[stack.length - 1].depth >= depth) {
        stack.pop();
      }
      if (stack.length) {
        stack[stack.length - 1].children.push(node);
      } else {
        roots.push(node);
      }
      stack.push(node);
    });
    return roots;
  }

  function getCellText(tr, colIdx) {
    const cell = tr.children[colIdx];
    if (!cell) return '';
    if (cell.hasAttribute('data-sort-value')) return cell.getAttribute('data-sort-value');
    return cell.textContent || '';
  }

  function sortPbsTableByColumn(table, colIdx) {
    const theadRow = table.tHead && table.tHead.rows[0];
    const tbody = table.tBodies && table.tBodies[0];
    if (!theadRow || !tbody) return;

    const th = theadRow.children[colIdx];
    if (!th) return;

    const cur = th.getAttribute('aria-sort') || 'none';
    const next = cur === 'none' ? 'ascending' : cur === 'ascending' ? 'descending' : 'none';

    const allRows = Array.from(tbody.rows);
    allRows.forEach((tr, i) => {
      if (!tr.hasAttribute('data-pp-orig-idx')) tr.setAttribute('data-pp-orig-idx', String(i));
    });

    // Always reconstruct tree from canonical original order so parent-child nesting stays exact
    const canonicalRows = allRows.slice().sort(
      (a, b) => Number(a.getAttribute('data-pp-orig-idx')) - Number(b.getAttribute('data-pp-orig-idx'))
    );
    const roots = buildPbsTree(canonicalRows);
    const parseVal = getParser();

    function sortBranch(nodes) {
      nodes.forEach((n) => {
        if (n.children.length) sortBranch(n.children);
      });
      if (nodes.length <= 1) return;
      if (next === 'none') {
        nodes.sort((a, b) => a.orig - b.orig);
      } else {
        nodes.forEach((n) => {
          n._parsed = parseVal(getCellText(n.tr, colIdx));
        });
        nodes.sort((a, b) => {
          const c = compareParsed(a._parsed, b._parsed, next);
          return c !== 0 ? c : a.orig - b.orig;
        });
      }
    }

    sortBranch(roots);

    const frag = document.createDocumentFragment();
    function appendPreOrder(nodes) {
      nodes.forEach((n) => {
        frag.appendChild(n.tr);
        if (n.children.length) appendPreOrder(n.children);
      });
    }
    appendPreOrder(roots);
    tbody.appendChild(frag);

    Array.from(theadRow.children).forEach((hdr, idx) => {
      if (!hdr.classList.contains('pp-sortable-th')) return;
      const state = idx === colIdx ? next : 'none';
      hdr.setAttribute('aria-sort', state);
      const ind = hdr.querySelector('.pp-sort-ind');
      if (ind) {
        ind.textContent = state === 'ascending' ? '\u25b2' : state === 'descending' ? '\u25bc' : '\u21c5';
      }
    });
  }

  function enhancePbsTable(table) {
    if (!table || table.dataset.ppPbsSortEnhanced === '1') return false;
    const tHead = table.tHead;
    const tBody = table.tBodies && table.tBodies[0];
    if (!tHead || tHead.rows.length !== 1 || !tBody || tBody.rows.length < 2) return false;

    const headerRow = tHead.rows[0];
    const ths = Array.from(headerRow.children);
    if (!ths.length || ths.some((th) => th.colSpan > 1 || th.rowSpan > 1)) return false;

    let count = 0;
    ths.forEach((th, idx) => {
      if (th.tagName !== 'TH') return;
      if (th.classList.contains('pp-pbs-th-actions')) return;
      if (th.querySelector('input, select, button')) return;
      const label = th.textContent.replace(/\s+/g, ' ').trim();
      if (!label || /^actions?$/i.test(label)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-sort-btn';
      btn.setAttribute('aria-label', 'Sort PBS by ' + label);
      while (th.firstChild) btn.appendChild(th.firstChild);

      const ind = document.createElement('span');
      ind.className = 'pp-sort-ind';
      ind.setAttribute('aria-hidden', 'true');
      ind.textContent = '\u21c5';
      btn.appendChild(ind);

      btn.addEventListener('click', () => sortPbsTableByColumn(table, idx));

      th.classList.add('pp-sortable-th');
      th.setAttribute('aria-sort', 'none');
      th.appendChild(btn);
      count++;
    });

    if (count > 0) {
      table.dataset.ppPbsSortEnhanced = '1';
      return true;
    }
    return false;
  }

  function enhanceAllTables(root) {
    const scope = root || document;
    if (!scope.querySelectorAll) return;

    // 1. Sibling-preserving sort for hierarchical PBS tables
    scope.querySelectorAll('table.pp-pbs-table').forEach((tbl) => enhancePbsTable(tbl));

    // 2. Standard flat-table sort for all other eligible tables across the app
    if (globalThis.ppTableSort && typeof globalThis.ppTableSort.enhanceTable === 'function') {
      scope.querySelectorAll('table').forEach((tbl) => {
        if (tbl.classList.contains('pp-pbs-table') || tbl.classList.contains('pp-gt-table') || tbl.classList.contains('pp-lp-table')) return;
        globalThis.ppTableSort.enhanceTable(tbl);
      });
    }
  }

  let rafId = 0;
  function scheduleScan() {
    if (rafId) return;
    const cb = () => {
      rafId = 0;
      enhanceAllTables(document);
    };
    if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(cb);
    else rafId = setTimeout(cb, 30);
  }

  function init() {
    if (globalThis.ppTableSort && globalThis.ppTableSort._healthObserver) {
      try { globalThis.ppTableSort._healthObserver.disconnect(); } catch (_e) {}
      globalThis.ppTableSort._healthObserver = null;
    }
    enhanceAllTables(document);
    if (typeof MutationObserver === 'function' && document.body) {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length) {
            scheduleScan();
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

  if (globalThis.ppTableSort) {
    globalThis.ppTableSort.enhancePbsTable = enhancePbsTable;
    globalThis.ppTableSort.enhanceAllTables = enhanceAllTables;
  }
})();

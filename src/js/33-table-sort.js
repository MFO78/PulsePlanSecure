/* Phase 2: Reusable accessible table sorting utility + auto-enhancement for Health & Evolution tables.
 * View-layer only: preserves underlying state, pins total/summary rows, supports typed numeric/currency/percentage/date sorting.
 * Safe in Node.js test environments (guards document/window). */
(function ppTableSortModule() {
  if (typeof document === 'undefined' || !document.head) return;

  const STYLE_ID = 'pp-table-sort-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      th.pp-sortable-th { padding: 0 !important; }
      .pp-sort-btn {
        display: inline-flex;
        align-items: center;
        gap: .3rem;
        width: 100%;
        padding: .45rem .55rem;
        background: transparent;
        border: 0;
        color: inherit;
        font: inherit;
        text-transform: inherit;
        letter-spacing: inherit;
        text-align: inherit;
        cursor: pointer;
        user-select: none;
        transition: color .12s ease, background-color .12s ease;
      }
      th.text-right .pp-sort-btn, .pp-sort-btn.pp-sort-right { justify-content: flex-end; }
      th.text-center .pp-sort-btn, .pp-sort-btn.pp-sort-center { justify-content: center; }
      .pp-sort-btn:hover { background: rgba(79, 70, 229, .06); color: #4338ca; }
      .pp-sort-btn:focus-visible { outline: 2px solid #4f46e5; outline-offset: -2px; border-radius: .25rem; }
      .pp-sort-ind {
        display: inline-block;
        font-size: .75em;
        line-height: 1;
        opacity: .42;
        flex-shrink: 0;
      }
      th[aria-sort="ascending"] .pp-sort-ind,
      th[aria-sort="descending"] .pp-sort-ind { opacity: 1; color: #4f46e5; }
      html.dark .pp-sort-btn:hover, body.dark .pp-sort-btn:hover { background: rgba(129, 140, 248, .12); color: #a5b4fc; }
      html.dark th[aria-sort="ascending"] .pp-sort-ind,
      body.dark th[aria-sort="ascending"] .pp-sort-ind,
      html.dark th[aria-sort="descending"] .pp-sort-ind,
      body.dark th[aria-sort="descending"] .pp-sort-ind { color: #a5b4fc; }
    `;
    document.head.appendChild(style);
  }

  const MONTH_MAP = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };

  function parseSortValue(raw) {
    const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!s || s === '-' || s === '\u2013' || s === '\u2014' || /^n\/?a$/i.test(s)) {
      return { empty: true, type: 'empty', val: '' };
    }
    if (s === '\u221e' || s === '>100%') {
      return { empty: false, type: 'num', val: Number.POSITIVE_INFINITY };
    }

    // ISO date YYYY-MM-DD (optionally with time)
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (isoMatch) {
      const ts = Date.UTC(
        Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]),
        Number(isoMatch[4] || 0), Number(isoMatch[5] || 0)
      );
      return { empty: false, type: 'num', val: ts };
    }

    // ISO week YYYY-Wnn or Wnn YYYY
    const wkA = s.match(/^(\d{4})-W(\d{1,2})$/i);
    if (wkA) return { empty: false, type: 'num', val: Number(wkA[1]) * 100 + Number(wkA[2]) };
    const wkB = s.match(/^W(\d{1,2})\s+(\d{4})$/i);
    if (wkB) return { empty: false, type: 'num', val: Number(wkB[2]) * 100 + Number(wkB[1]) };

    // Month-Year e.g. "Nov 2026" or "2026-11"
    const ymMatch = s.match(/^(\d{4})-(\d{2})$/);
    if (ymMatch) return { empty: false, type: 'num', val: Number(ymMatch[1]) * 100 + Number(ymMatch[2]) };
    const monYr = s.match(/^([A-Za-z]{3})[a-z]*[\s'-]+(\d{2,4})$/);
    if (monYr && MONTH_MAP[monYr[1].toLowerCase()]) {
      const yr = monYr[2].length === 2 ? 2000 + Number(monYr[2]) : Number(monYr[2]);
      return { empty: false, type: 'num', val: yr * 100 + MONTH_MAP[monYr[1].toLowerCase()] };
    }

    // Numeric / currency / percentage / unit suffixes (e.g. "€12,500", "+14.2%", "1.5k", "-3.0 d")
    const numMatch = s.match(/^([+-]?)\s*[€$£¥]?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([kKmMbB])?\s*(?:%|fte|d|days|h|hrs|x|\u00d7)?$/i);
    if (numMatch) {
      const sign = numMatch[1] === '-' ? -1 : 1;
      const intPart = numMatch[2].replace(/,/g, '');
      const decPart = numMatch[3] ? '.' + numMatch[3] : '';
      let val = Number(intPart + decPart) * sign;
      const mult = (numMatch[4] || '').toLowerCase();
      if (mult === 'k') val *= 1e3;
      else if (mult === 'm') val *= 1e6;
      else if (mult === 'b') val *= 1e9;
      if (Number.isFinite(val)) return { empty: false, type: 'num', val };
    }

    return { empty: false, type: 'str', val: s.toLowerCase() };
  }

  function compareParsed(a, b, dir) {
    if (a.empty && b.empty) return 0;
    if (a.empty) return 1;
    if (b.empty) return -1;
    let cmp = 0;
    if (a.type === 'num' && b.type === 'num') {
      cmp = a.val - b.val;
    } else {
      cmp = String(a.val).localeCompare(String(b.val), undefined, { numeric: true, sensitivity: 'base' });
    }
    return dir === 'descending' ? -cmp : cmp;
  }

  function isPinnedRow(tr) {
    if (!tr) return false;
    const cls = String(tr.className || '');
    if (/\b(total|summary|foot|subtotal)\b/i.test(cls) || tr.hasAttribute('data-sort-pin')) return true;
    const firstCell = tr.children[0];
    if (firstCell) {
      const txt = firstCell.textContent.replace(/\s+/g, ' ').trim();
      if (/^(total|grand total|subtotal)$/i.test(txt)) return true;
    }
    return false;
  }

  function getCellSortText(tr, colIdx) {
    const cell = tr.children[colIdx];
    if (!cell) return '';
    if (cell.hasAttribute('data-sort-value')) return cell.getAttribute('data-sort-value');
    return cell.textContent || '';
  }

  function updateIndicators(theadRow, activeIdx, state) {
    Array.from(theadRow.children).forEach((th, idx) => {
      if (!th.classList.contains('pp-sortable-th')) return;
      const nextState = idx === activeIdx ? state : 'none';
      th.setAttribute('aria-sort', nextState);
      const ind = th.querySelector('.pp-sort-ind');
      if (ind) {
        ind.textContent = nextState === 'ascending' ? '\u25b2' : nextState === 'descending' ? '\u25bc' : '\u21c5';
      }
    });
  }

  function sortTableByColumn(table, colIdx) {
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

    const pinned = [];
    const sortable = [];
    allRows.forEach((tr) => {
      if (isPinnedRow(tr)) pinned.push(tr);
      else sortable.push(tr);
    });

    if (next === 'none') {
      sortable.sort((a, b) => Number(a.getAttribute('data-pp-orig-idx')) - Number(b.getAttribute('data-pp-orig-idx')));
    } else {
      const keyed = sortable.map((tr) => ({
        tr,
        parsed: parseSortValue(getCellSortText(tr, colIdx)),
        orig: Number(tr.getAttribute('data-pp-orig-idx')),
      }));
      keyed.sort((a, b) => {
        const c = compareParsed(a.parsed, b.parsed, next);
        return c !== 0 ? c : a.orig - b.orig;
      });
      sortable.length = 0;
      keyed.forEach((k) => sortable.push(k.tr));
    }

    const frag = document.createDocumentFragment();
    sortable.forEach((tr) => frag.appendChild(tr));
    pinned.forEach((tr) => frag.appendChild(tr));
    tbody.appendChild(frag);

    updateIndicators(theadRow, colIdx, next);
  }

  function enhanceTable(table) {
    if (!table || table.dataset.ppSortEnhanced === '1') return false;
    if (table.hasAttribute('data-no-sort') || table.hasAttribute('data-period-count')) return false;
    if (table.classList.contains('pp-pbs-table')) return false;

    const tHead = table.tHead;
    const tBody = table.tBodies && table.tBodies[0];
    if (!tHead || tHead.rows.length !== 1 || !tBody || tBody.rows.length < 2) return false;

    const headerRow = tHead.rows[0];
    const ths = Array.from(headerRow.children);
    if (!ths.length || ths.some((th) => th.colSpan > 1 || th.rowSpan > 1)) return false;

    let enhancedCount = 0;
    ths.forEach((th, idx) => {
      if (th.tagName !== 'TH') return;
      if (th.querySelector('input, select, button')) return;
      const label = th.textContent.replace(/\s+/g, ' ').trim();
      if (!label || /^actions?$/i.test(label)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-sort-btn';
      btn.setAttribute('aria-label', 'Sort by ' + label);
      while (th.firstChild) btn.appendChild(th.firstChild);

      const ind = document.createElement('span');
      ind.className = 'pp-sort-ind';
      ind.setAttribute('aria-hidden', 'true');
      ind.textContent = '\u21c5';
      btn.appendChild(ind);

      btn.addEventListener('click', () => sortTableByColumn(table, idx));

      th.classList.add('pp-sortable-th');
      th.setAttribute('aria-sort', 'none');
      th.appendChild(btn);
      enhancedCount++;
    });

    if (enhancedCount > 0) {
      table.dataset.ppSortEnhanced = '1';
      return true;
    }
    return false;
  }

  const HEALTH_EVOLUTION_SELECTOR = [
    '#healthCapacityHeatmap table',
    '#ppHealthTasksCard table',
    '[id*="health" i] table',
    '[id*="Health"] table',
    '[id*="evolution" i] table',
    '[id*="snapshot" i] table',
    '[id*="changeLog" i] table',
    '[id*="burn" i] table',
    '[id*="Burn"] table',
  ].join(', ');

  function enhanceHealthAndEvolution(root) {
    const scope = root || document;
    if (!scope.querySelectorAll) return;
    scope.querySelectorAll(HEALTH_EVOLUTION_SELECTOR).forEach((tbl) => enhanceTable(tbl));
  }

  let rafId = 0;
  function scheduleScan() {
    if (rafId) return;
    const cb = () => {
      rafId = 0;
      enhanceHealthAndEvolution(document);
    };
    if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(cb);
    else rafId = setTimeout(cb, 30);
  }

  function init() {
    enhanceHealthAndEvolution(document);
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

  globalThis.ppTableSort = {
    enhanceTable,
    enhanceHealthAndEvolution,
    parseSortValue,
  };
})();

/* Phase 2: Reusable accessible table sorting utility + auto-enhancement for Health & Evolution tables.
 * View-layer only: preserves underlying state, pins total/summary rows, supports typed numeric/currency/percentage/date/period sorting.
 * Year-aware period sorting ensures e.g. W49 2026 sorts before W01 2027 and Dec 2026 before Jan 2027.
 * Safe in Node.js test environments (guards document/window). */
(function ppTableSortModule() {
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

    // ISO week YYYY-Wnn (including ranges like "2026-W49..2027-W02" or "2026-W49 to 2027-W02")
    const wkIso = s.match(/^(\d{4})-W(\d{1,2})(?:\b|\.\.|\s+to\b)/i);
    if (wkIso) return { empty: false, type: 'num', val: Number(wkIso[1]) * 100 + Number(wkIso[2]) };

    // Week + Year labels: "W49 2026", "Week 49 2026", "W49 '26", "W49 W49 2026", "W49 (2026)", "W49 2026 (Nov 30)"
    const wkYr = s.match(/(?:^|\s)(?:W|Week\s*)(\d{1,2})[\s'(-]+(?:'?(\d{2})|(\d{4}))(?:\)|\s|$)/i);
    if (wkYr) {
      const wkNum = Number(wkYr[1]);
      const yrNum = wkYr[3] ? Number(wkYr[3]) : (2000 + Number(wkYr[2]));
      if (wkNum >= 1 && wkNum <= 53 && yrNum >= 1970 && yrNum <= 2999) {
        return { empty: false, type: 'num', val: yrNum * 100 + wkNum };
      }
    }

    // ISO Month YYYY-MM (including ranges like "2026-12..2027-02" or "2026-12 to 2027-02")
    const ymMatch = s.match(/^(\d{4})-(\d{2})(?:\b|\.\.|\s+to\b)/);
    if (ymMatch) {
      const mo = Number(ymMatch[2]);
      if (mo >= 1 && mo <= 12) return { empty: false, type: 'num', val: Number(ymMatch[1]) * 100 + mo };
    }

    // Month + Year labels: "Nov 2026", "Nov '26", "Nov Nov 2026"
    const monYr = s.match(/(?:^|\s)([A-Za-z]{3})[a-z]*[\s'-]+(?:'?(\d{2})|(\d{4}))(?:\s|$)/);
    if (monYr && MONTH_MAP[monYr[1].toLowerCase()]) {
      const yr = monYr[3] ? Number(monYr[3]) : (2000 + Number(monYr[2]));
      return { empty: false, type: 'num', val: yr * 100 + MONTH_MAP[monYr[1].toLowerCase()] };
    }

    // Numeric / currency / percentage / unit suffixes (e.g. "€12,500", "CHF 5,000", "kr 9,000", "+14.2%", "1.5k", "-3.0 d")
    const numMatch = s.match(/^([+-]?)\s*(?:CHF\s*|kr\s*|[€$£¥])?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([kKmMbB])?\s*(?:%|fte|d|days|h|hrs|x|\u00d7)?$/i);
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

  if (typeof document === 'undefined' || !document.head) {
    globalThis.ppTableSort = { parseSortValue, compareParsed };
    return;
  }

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
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        transition: color .12s ease, background-color .12s ease;
      }
      th.pp-sortable-th.px-4 > .pp-sort-btn { padding-left: 1rem; padding-right: 1rem; }
      th.pp-sortable-th.py-3 > .pp-sort-btn { padding-top: 0.75rem; padding-bottom: 0.75rem; }
      th.pp-sortable-th.px-3 > .pp-sort-btn { padding-left: 0.75rem; padding-right: 0.75rem; }
      th.pp-sortable-th.py-2 > .pp-sort-btn { padding-top: 0.5rem; padding-bottom: 0.5rem; }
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

  const savedSortByKey = new Map();

  function getTableSortKey(table) {
    if (!table || typeof table.getAttribute !== 'function') return '';
    const explicit = table.getAttribute('data-sort-key');
    if (explicit) return explicit;
    const htKey = table.getAttribute('data-pp-health-tasks-table');
    if (htKey) return 'ppht:' + htKey;
    return table.id ? 'id:' + table.id : '';
  }

  function applyTableSort(table, colIdx, dir, opts = null) {
    const theadRow = table.tHead && table.tHead.rows[0];
    const tbody = table.tBodies && table.tBodies[0];
    if (!theadRow || !tbody) return;
    const th = theadRow.children[colIdx];
    if (!th) return;
    const next = ['none', 'ascending', 'descending'].includes(dir) ? dir : 'none';

    if (!(opts && opts.skipSave)) {
      const sortKey = getTableSortKey(table);
      if (sortKey) {
        if (next === 'none') savedSortByKey.delete(sortKey);
        else savedSortByKey.set(sortKey, { colIdx, dir: next });
      }
    }

    const allRows = Array.from(tbody.rows);
    allRows.forEach((tr, i) => {
      if (!tr.hasAttribute('data-pp-orig-idx')) tr.setAttribute('data-pp-orig-idx', String(i));
    });

    const pinned = [];
    const units = [];
    let currentUnit = null;
    allRows.forEach((tr) => {
      if (isPinnedRow(tr)) {
        currentUnit = null;
        pinned.push(tr);
        return;
      }
      if (tr.hasAttribute('data-override-group-child')) {
        const gid = tr.getAttribute('data-override-group-child');
        const owner = (gid && units.find((u) => u.tr.getAttribute('data-override-group-id') === gid)) || currentUnit;
        if (owner) {
          owner.children.push(tr);
          return;
        }
      }
      currentUnit = { tr, children: [] };
      units.push(currentUnit);
    });

    if (next === 'none') {
      units.sort((a, b) => Number(a.tr.getAttribute('data-pp-orig-idx')) - Number(b.tr.getAttribute('data-pp-orig-idx')));
    } else {
      const keyed = units.map((u) => ({
        unit: u,
        parsed: parseSortValue(getCellSortText(u.tr, colIdx)),
        orig: Number(u.tr.getAttribute('data-pp-orig-idx')),
      }));
      keyed.sort((a, b) => {
        const c = compareParsed(a.parsed, b.parsed, next);
        return c !== 0 ? c : a.orig - b.orig;
      });
      units.length = 0;
      keyed.forEach((k) => units.push(k.unit));
    }

    const frag = document.createDocumentFragment();
    units.forEach((u) => {
      frag.appendChild(u.tr);
      u.children.forEach((c) => frag.appendChild(c));
    });
    pinned.forEach((tr) => frag.appendChild(tr));
    tbody.appendChild(frag);

    updateIndicators(theadRow, colIdx, next);
  }

  function sortTableByColumn(table, colIdx) {
    const theadRow = table.tHead && table.tHead.rows[0];
    if (!theadRow) return;
    const th = theadRow.children[colIdx];
    if (!th) return;
    const cur = th.getAttribute('aria-sort') || 'none';
    const next = cur === 'none' ? 'ascending' : cur === 'ascending' ? 'descending' : 'none';
    applyTableSort(table, colIdx, next);
  }

  function reapplySort(table) {
    if (!table || !table.tHead || !table.tBodies || !table.tBodies[0]) return false;
    const theadRow = table.tHead.rows[0];
    const tbody = table.tBodies[0];
    if (!theadRow || tbody.rows.length < 2) return false;
    const ths = Array.from(theadRow.children);
    for (let idx = 0; idx < ths.length; idx++) {
      const state = ths[idx].getAttribute('aria-sort');
      if (state === 'ascending' || state === 'descending') {
        applyTableSort(table, idx, state, { skipSave: true });
        return true;
      }
    }
    const sortKey = getTableSortKey(table);
    const saved = sortKey ? savedSortByKey.get(sortKey) : null;
    if (saved && saved.colIdx >= 0 && saved.colIdx < ths.length && (saved.dir === 'ascending' || saved.dir === 'descending')) {
      applyTableSort(table, saved.colIdx, saved.dir, { skipSave: true });
      return true;
    }
    return false;
  }

  function resetSortState(table) {
    if (!table) return;
    const sortKey = getTableSortKey(table);
    if (sortKey) savedSortByKey.delete(sortKey);
    if (!table.tHead || !table.tHead.rows[0]) return;
    updateIndicators(table.tHead.rows[0], -1, 'none');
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

      btn.addEventListener('click', () => {
        const liveIdx = Array.from(th.parentElement.children).indexOf(th);
        if (liveIdx >= 0) sortTableByColumn(table, liveIdx);
      });

      th.classList.add('pp-sortable-th');
      th.setAttribute('aria-sort', 'none');
      th.appendChild(btn);
      enhancedCount++;
    });

    if (enhancedCount > 0) {
      table.dataset.ppSortEnhanced = '1';
      const sortKey = getTableSortKey(table);
      const saved = sortKey ? savedSortByKey.get(sortKey) : null;
      if (saved && saved.colIdx >= 0 && saved.colIdx < ths.length && (saved.dir === 'ascending' || saved.dir === 'descending')) {
        applyTableSort(table, saved.colIdx, saved.dir, { skipSave: true });
      }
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

  let _healthObserver = null;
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
      _healthObserver = obs;
      if (globalThis.ppTableSort) globalThis.ppTableSort._healthObserver = obs;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  function reapplyInScope(scopeId) {
    const el = document.getElementById(scopeId);
    if (!el || typeof el.querySelectorAll !== 'function') return;
    el.querySelectorAll('table').forEach((tbl) => {
      enhanceTable(tbl);
      reapplySort(tbl);
    });
  }

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('projects:rendered', () => reapplyInScope('tab-projects'));
    globalThis.ppHooks.on('data:rendered', () => reapplyInScope('tab-data'));
  }

  globalThis.ppTableSort = {
    enhanceTable,
    enhanceHealthAndEvolution,
    applyTableSort,
    reapplySort,
    resetSortState,
    getSavedSort: (key) => savedSortByKey.get(key) || null,
    clearSavedSort: (key) => (key ? savedSortByKey.delete(key) : savedSortByKey.clear()),
    parseSortValue,
    compareParsed,
    _healthObserver,
  };
})();

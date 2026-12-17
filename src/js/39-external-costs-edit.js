/* External / Consultant Costs inline editing, period range (From/To) support,
 * project-attributed Spending Split, and consultant-highlighted Spending Split by Period.
 * Enhances #ppHealthBurnBudgetFrame rendered by 30-health-burn-and-fixes.js:
 * 1. Upgrades #ppExtCostForm with From/To period range selectors (in addition to Project-wide)
 *    with a balanced 12-column desktop grid, and reflects From/To selection in inline Edit rows.
 * 2. Replaces the generic "External Consultants (N, project-wide)" row in
 *    "Spending Split by Department & Non-Labour" (5-column Cost mode: Dept, Rate, Days, Spend, Share)
 *    with individual consultant rows aligned to all columns and referencing the hired project & period.
 *    PBS materials are listed the same way: one amber row per project with PBS cost.
 *    Spend and Total cells in this table use 4 significant digits with exact amounts in tooltips.
 * 3. Enhances "Spending Split by Period" (5-column Cost mode: Period, Effort, Spend, Cumulative, Profile)
 *    to show the consultant portion of spending per period. Single-period and From/To range costs are placed in their
 *    periods; project-wide costs (no period) are spread pro-rata, equally per week, across every week from the
 *    project's first to its last allocated week (shutdown / holiday weeks without allocations included). The profile
 *    bar has three colours: Internal (indigo), Consultants (sky) and the part of the period's spend that exceeds the
 *    total budget (rose). Window/Avg Burn KPIs are kept in sync.
 * 4. Adds a small "Cost split" (Labour / External / PBS) KPI card next to "Avg Burn / Week"
 *    using 4 significant digits with exact amounts in tooltips.
 * Safe in Node.js test environments (guards document/head). */
(function ppExternalCostsEditModule() {
  if (typeof document === 'undefined' || !document.head) return;

  let _enhancing = false;

  function flushOwnMutations() {
    if (document.__ppExtEditObs && typeof document.__ppExtEditObs.takeRecords === 'function') {
      document.__ppExtEditObs.takeRecords();
    }
  }

  function getPeriodApi() {
    if (globalThis.ppExternalCostPeriodApi) return globalThis.ppExternalCostPeriodApi;
    const MONTH_RE = /^\d{4}-\d{2}$/;
    const WEEK_RE = /^\d{4}-W\d{2}$/i;
    function parseExternalCostPeriod(raw) {
      const s = String(raw || '').trim();
      if (!s) return { kind: 'project-wide', from: '', to: '', periods: [] };
      const parts = s.split('..').map((x) => x.trim()).filter(Boolean);
      const from = parts[0] || '';
      const to = parts.length > 1 ? parts[1] : from;
      if (MONTH_RE.test(from)) return { kind: 'month', from, to, periods: [from] };
      if (WEEK_RE.test(from)) return { kind: 'week', from: from.toUpperCase(), to: to.toUpperCase(), periods: [from.toUpperCase()] };
      return { kind: 'custom', from: s, to: s, periods: [s] };
    }
    function encodeExternalCostPeriod(fromRaw, toRaw) {
      const from = String(fromRaw || '').trim();
      const to = String(toRaw || '').trim();
      if (!from) return '';
      if (!to || to === from) return from;
      return from > to ? `${to}..${from}` : `${from}..${to}`;
    }
    function formatExternalCostPeriod(raw) {
      const p = parseExternalCostPeriod(raw);
      if (p.kind === 'project-wide') return 'Project-wide';
      return p.from !== p.to ? `${p.from} to ${p.to}` : p.from;
    }
    function matchExternalCostForPeriod(cost, pk) {
      const p = parseExternalCostPeriod(cost && cost.period);
      return p.from === pk ? (Number(cost && cost.amount) || 0) : 0;
    }
    return { parseExternalCostPeriod, encodeExternalCostPeriod, formatExternalCostPeriod, matchExternalCostForPeriod };
  }

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getCurrencySym(db) {
    if (typeof getCurrencySymbol === 'function') return getCurrencySymbol(db);
    return (db && db.settings && (db.settings.currency || db.settings.currencySymbol)) || '€';
  }

  function fmtMoney(val, db) {
    if (typeof formatCurrency === 'function') return formatCurrency(val, db);
    const sym = getCurrencySym(db);
    return `${sym}${Math.round(Number(val) || 0).toLocaleString('en-GB')}`;
  }

  function fmtMoneyExact(val, db) {
    const sym = getCurrencySym(db);
    const n = Number(val) || 0;
    const sign = n < 0 ? '-' : '';
    return `${sign}${sym}${Math.round(Math.abs(n)).toLocaleString('en-GB')}`;
  }

  /* Compact currency with up to 4 significant digits (e.g. 38750 -> €38.75k, 78500 -> €78.5k, 14000 -> €14k). */
  function fmtMoney4(val, db) {
    const sym = getCurrencySym(db);
    const n = Number(val) || 0;
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    const trim = (s) => s.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
    if (abs >= 1e6) {
      const m = abs / 1e6;
      const dec = m >= 100 ? 1 : (m >= 10 ? 2 : 3);
      return `${sign}${sym}${trim(m.toFixed(dec))}M`;
    }
    if (abs >= 1e3) {
      const k = abs / 1e3;
      const dec = k >= 100 ? 1 : (k >= 10 ? 2 : 3);
      return `${sign}${sym}${trim(k.toFixed(dec))}k`;
    }
    return `${sign}${sym}${Math.round(abs).toLocaleString('en-GB')}`;
  }

  function getDbSafe() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return null;
  }

  function getDeptRateSafe(dept, db) {
    if (typeof getEffectiveDeptDayRate === 'function') return getEffectiveDeptDayRate(dept, db);
    if (!dept) return 0;
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return 0;
    const direct = Number(dept.dayRate);
    if (!isNaN(direct) && direct > 0) return direct;
    const def = Number(db && db.settings && db.settings.defaultDayRate);
    return !isNaN(def) && def > 0 ? def : 0;
  }

  function fmtDaysSafe(val) {
    const n = Math.round((Number(val) || 0) * 10) / 10;
    return `${Number.isInteger(n) ? n : n.toFixed(1)}d`;
  }

  function getActiveProjects(db) {
    if (!db) return [];
    const filterProj = (typeof ui !== 'undefined' && ui && ui.filterProj) ? ui.filterProj : 'all';
    return (db.projects || []).filter((p) => {
      if (!p) return false;
      if (typeof isNonFteProject === 'function' && isNonFteProject(p)) return false;
      if (p.nonFte || p.category === 'admin') return false;
      if (filterProj !== 'all') return p.id === filterProj;
      if (p.archived) return false;
      if (typeof isProjectIncludedInPlan === 'function') return isProjectIncludedInPlan(p);
      return true;
    });
  }

  function getActiveExternalCosts(db) {
    if (!db) return [];
    const list = Array.isArray(db.externalCosts) ? db.externalCosts : [];
    const activeProjIds = new Set(getActiveProjects(db).map((p) => p.id));
    return list.filter((c) => c && activeProjIds.has(c.projectId));
  }

  /* Weeks (YYYY-Www) of each project's life: every week from its first to its last allocated week (any department),
   * including shutdown / holiday weeks that carry no allocation. The department filter is ignored so a project's own
   * timeline does not change with the filter. */
  function getProjectActiveWeeks(db) {
    const byProj = new Map();
    const allocs = (db && db.allocations) || {};
    Object.keys(allocs).forEach((key) => {
      if (!(Number(allocs[key]) > 0.0001)) return;
      const parts = key.split('::');
      if (parts.length < 3) return;
      const projId = parts[1];
      const wk = String(parts[2] || '').toUpperCase();
      if (!/^\d{4}-W\d{2}$/.test(wk)) return;
      if (!byProj.has(projId)) byProj.set(projId, new Set());
      byProj.get(projId).add(wk);
    });
    const expand = globalThis.ppExternalCostPeriodApi && globalThis.ppExternalCostPeriodApi.expandWeekRange;
    const out = new Map();
    byProj.forEach((set, projId) => {
      const sorted = [...set].sort();
      const span = (typeof expand === 'function' && sorted.length > 1)
        ? expand(sorted[0], sorted[sorted.length - 1])
        : sorted;
      out.set(projId, (span && span.length) ? span : sorted);
    });
    return out;
  }

  /* Cost of one external-cost entry falling in period pk. Entries with a period/range use the shared period API;
   * project-wide entries (no period) are spread equally across the project's weeks (shutdown weeks included). */
  function externalCostForPeriod(cost, pk, timeUnit, periodApi, weeksByProj) {
    const parsed = periodApi.parseExternalCostPeriod(cost && cost.period);
    if (parsed.kind !== 'project-wide') {
      return periodApi.matchExternalCostForPeriod(cost, pk, timeUnit);
    }
    const amt = Number(cost && cost.amount) || 0;
    const weeks = (weeksByProj && weeksByProj.get(cost && cost.projectId)) || [];
    if (amt <= 0 || !weeks.length) return 0;
    const perWeek = amt / weeks.length;
    if (timeUnit === 'week') {
      return weeks.includes(String(pk).toUpperCase()) ? perWeek : 0;
    }
    if (typeof getWeekOwningMonth !== 'function') return 0;
    let count = 0;
    weeks.forEach((wk) => { if (getWeekOwningMonth(wk) === pk) count++; });
    return perWeek * count;
  }

  function buildPeriodOptionsList(extraValues) {
    const vis = typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : [];
    const set = new Set(vis);
    (extraValues || []).forEach((v) => {
      const s = String(v || '').trim();
      if (s) set.add(s);
    });
    return [...set].sort().map((pk) => {
      const pkUnit = /^\d{4}-W\d{2}$/i.test(pk) ? 'week' : 'month';
      const hdr = typeof formatPeriodHeader === 'function' ? formatPeriodHeader(pk, pkUnit) : null;
      const lbl = (hdr && hdr.title) ? hdr.title : pk;
      return { value: pk, label: lbl };
    });
  }

  function wireFromToSelectPair(fromEl, toEl, onChange) {
    if (!fromEl || !toEl) return;
    function sync(source) {
      const fromVal = String(fromEl.value || '').trim();
      if (!fromVal) {
        toEl.value = '';
        toEl.disabled = true;
      } else {
        toEl.disabled = false;
        let toVal = String(toEl.value || '').trim();
        if (!toVal) {
          toEl.value = fromVal;
          toVal = fromVal;
        } else if (toVal < fromVal) {
          if (source === 'from') {
            toEl.value = fromVal;
            toVal = fromVal;
          } else {
            fromEl.value = toVal;
          }
        }
      }
      if (typeof onChange === 'function') onChange();
    }
    fromEl.addEventListener('change', () => sync('from'));
    toEl.addEventListener('change', () => sync('to'));
    sync('init');
  }

  /* ---------- 1. Upgrade Add Consultancy Form with From/To Period Range ---------- */
  function enhanceAddExternalCostForm(frame) {
    const form = frame.querySelector('#ppExtCostForm');
    if (!form || form.getAttribute('data-pp-range-upgraded') === '1') return;

    const origSelect = form.querySelector('#ppExtCostPeriod');
    if (!origSelect) return;

    const periodApi = getPeriodApi();
    const opts = buildPeriodOptionsList([]);
    const optionsHtml = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');

    const labelEl = origSelect.closest('label') || origSelect.parentElement;
    if (!labelEl) return;

    // Expand form to a balanced 12-column desktop grid so From/To selects + Add button have room
    form.className = 'p-3 bg-slate-50/40 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end';
    const formChildren = Array.from(form.children);
    if (formChildren.length >= 4) {
      formChildren[0].classList.add('sm:col-span-2');
      formChildren[1].classList.remove('sm:col-span-2');
      formChildren[1].classList.add('sm:col-span-3');
      formChildren[2].classList.add('sm:col-span-2');
      formChildren[3].classList.add('sm:col-span-5');
    }

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.id = 'ppExtCostPeriod';
    hidden.value = '';

    const wrap = document.createElement('div');
    wrap.className = 'flex-1 min-w-0 block text-[11px] font-semibold text-slate-600';
    wrap.innerHTML = `
      <span>Period / Range</span>
      <div class="mt-0.5 grid grid-cols-2 gap-1.5">
        <select id="ppExtCostPeriodFrom" aria-label="Consultancy start period" class="w-full min-w-0 px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs">
          <option value="">Project-wide</option>
          ${optionsHtml}
        </select>
        <select id="ppExtCostPeriodTo" aria-label="Consultancy end period" disabled class="w-full min-w-0 px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs disabled:opacity-50">
          <option value="">To</option>
          ${optionsHtml}
        </select>
      </div>`;
    wrap.appendChild(hidden);

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.classList.add('shrink-0');

    labelEl.replaceWith(wrap);
    form.setAttribute('data-pp-range-upgraded', '1');

    const fromEl = wrap.querySelector('#ppExtCostPeriodFrom');
    const toEl = wrap.querySelector('#ppExtCostPeriodTo');
    const syncHidden = () => {
      hidden.value = periodApi.encodeExternalCostPeriod(fromEl.value, toEl.value);
    };
    wireFromToSelectPair(fromEl, toEl, syncHidden);
  }

  /* ---------- 2. Enhance Spending Split by Department & Non-Labour ---------- */
  function enhanceSpendingSplitTable(frame, db, extCosts) {
    if (!frame || !extCosts.length) return;
    const periodApi = getPeriodApi();
    const projMap = new Map((db.projects || []).map((p) => [p.id, p]));
    const rows = Array.from(frame.querySelectorAll('tbody tr'));
    const targetRow = rows.find((tr) => /External Consultants\s*\(/i.test(tr.textContent || ''));
    if (!targetRow || !targetRow.parentElement) return;

    const extTotal = extCosts.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    // Count ALL cells (<th> + <td>) so 5-column Cost mode (Dept, Rate, Days, Spend, Share) aligns exactly
    const totalCols = targetRow.children.length || 5;

    const splitTotals = getCostSplitTotals(db);
    const grandTotal = (splitTotals && splitTotals.total > 0) ? splitTotals.total : extTotal;

    const sorted = extCosts.slice().sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
    const frag = document.createDocumentFragment();
    sorted.forEach((c) => {
      const amt = Number(c.amount) || 0;
      const proj = projMap.get(c.projectId);
      const projCode = proj ? (proj.code || proj.name || c.projectId) : c.projectId;
      const projName = proj ? (proj.name || projCode) : c.projectId;
      const sharePct = grandTotal > 0 ? Math.round((amt / grandTotal) * 1000) / 10 : 0;
      const shareStr = grandTotal > 0 ? `${sharePct}%` : '-';
      const formattedPeriod = periodApi.formatExternalCostPeriod(c.period);
      const periodBadge = c.period ? `<span class="text-[10px] font-normal text-slate-400 ml-1">(${esc(formattedPeriod)})</span>` : '';

      const nameCellHtml = `
        <th scope="row" class="px-3 py-2 text-left font-semibold text-slate-800">
          <span class="inline-flex items-center gap-1.5 flex-wrap">
            <span class="w-2.5 h-2.5 rounded-full shrink-0 bg-sky-500" aria-hidden="true"></span>
            <span>${esc(c.label || 'External Consultant')}</span>
            <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-mono text-[10px] font-bold" title="${esc(projName)}">${esc(projCode)}</span>
            <span class="text-[10px] font-normal text-slate-400 truncate max-w-[140px]" title="${esc(projName)}">${esc(projName)}</span>${periodBadge}
          </span>
        </th>`;

      const shareCellHtml = `
        <td class="px-3 py-2" data-sort-value="${sharePct}">
          <div class="flex items-center gap-2 min-w-[90px]">
            <div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
              <div class="h-full rounded-full bg-sky-500" style="width:${Math.min(100, sharePct)}%"></div>
            </div>
            <span class="text-[10px] font-semibold text-slate-500 tabular-nums w-9 text-right">${esc(shareStr)}</span>
          </div>
        </td>`;

      const spendCellHtml = `<td class="px-3 py-2 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap" data-sort-value="${amt}" title="${esc(fmtMoneyExact(amt, db))}">${esc(fmtMoney4(amt, db))}</td>`;

      const tr = document.createElement('tr');
      tr.className = 'border-b border-slate-100 hover:bg-slate-50/70';
      tr.setAttribute('data-pp-ext-split-row', c.id);
      if (totalCols >= 5) {
        // 5 columns: Department/Non-Labour | Rate | Days | Spend | Share
        tr.innerHTML = `
          ${nameCellHtml}
          <td class="px-3 py-2 text-right text-slate-400 tabular-nums">-</td>
          <td class="px-3 py-2 text-right text-slate-400 tabular-nums">-</td>
          ${spendCellHtml}
          ${shareCellHtml}`;
      } else if (totalCols === 4) {
        // 4 columns: Department/Non-Labour | Days | Spend | Share
        tr.innerHTML = `
          ${nameCellHtml}
          <td class="px-3 py-2 text-right text-slate-400 tabular-nums">-</td>
          ${spendCellHtml}
          ${shareCellHtml}`;
      } else {
        // 3 columns fallback: Department/Non-Labour | Spend | Share
        tr.innerHTML = `
          ${nameCellHtml}
          ${spendCellHtml}
          ${shareCellHtml}`;
      }
      frag.appendChild(tr);
    });

    targetRow.parentElement.replaceChild(frag, targetRow);
  }

  /* ---------- 2b. Cost split totals (labour / external / PBS) for the projects in scope ---------- */
  function getCostSplitTotals(db) {
    const api = globalThis.ppGetProjectCostBreakdown;
    if (typeof api !== 'function') return null;
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return null;
    const projs = getActiveProjects(db);
    let labour = 0;
    let external = 0;
    let pbs = 0;
    const perProject = [];
    projs.forEach((p) => {
      const b = api(p.id, db) || {};
      labour += Number(b.labour) || 0;
      external += Number(b.external) || 0;
      pbs += Number(b.pbs) || 0;
      perProject.push({ proj: p, pbs: Number(b.pbs) || 0, external: Number(b.external) || 0 });
    });

    // With a department filter Health counts only that department's allocation cost as labour
    const filterDept = (typeof ui !== 'undefined' && ui && ui.filterDept) ? ui.filterDept : 'all';
    if (filterDept !== 'all') {
      const dpw = Number(db && db.settings && db.settings.daysPerWeek) || 5;
      const dept = (db.departments || []).find((d) => d.id === filterDept);
      const rate = getDeptRateSafe(dept, db);
      const ids = new Set(projs.map((p) => p.id));
      labour = 0;
      Object.keys(db.allocations || {}).forEach((key) => {
        const parts = key.split('::');
        if (parts[0] !== filterDept || !ids.has(parts[1])) return;
        labour += (Number(db.allocations[key]) || 0) * dpw * rate;
      });
    }
    return { labour, external, pbs, total: labour + external + pbs, perProject };
  }

  /* ---------- 2c. PBS rows in Spending Split by Department & Non-Labour ---------- */
  function enhanceSpendingSplitPbs(frame, db) {
    if (!frame || !db) return;
    const totals = getCostSplitTotals(db);
    if (!totals || totals.pbs <= 0.005) return;
    const rows = Array.from(frame.querySelectorAll('tbody tr'));
    if (rows.some((tr) => tr.hasAttribute('data-pp-pbs-split-row'))) return;

    // Anchor on the Spending Split by Department table: any row of its tbody tells us the column count
    const splitCard = Array.from(frame.querySelectorAll('div.rounded-xl')).find((box) => {
      const hdr = box.firstElementChild;
      return hdr && /Spending Split by Department/i.test(hdr.textContent || '');
    });
    const tbody = splitCard ? splitCard.querySelector('tbody') : null;
    if (!tbody) return;
    const genericPbsRow = Array.from(tbody.querySelectorAll('tr')).find((tr) => /PBS Materials\s*\(/i.test(tr.textContent || ''));
    const sampleRow = genericPbsRow || tbody.querySelector('tr');
    if (!sampleRow) return;
    const totalCols = sampleRow.children.length || 5;
    const grand = totals.total > 0 ? totals.total : 0;

    const frag = document.createDocumentFragment();
    totals.perProject
      .filter((r) => r.pbs > 0.005)
      .sort((a, b) => b.pbs - a.pbs)
      .forEach((r) => {
        const p = r.proj;
        const projCode = p.code || p.name || p.id;
        const projName = p.name || projCode;
        const sharePct = grand > 0 ? Math.round((r.pbs / grand) * 1000) / 10 : 0;
        const shareStr = grand > 0 ? `${sharePct}%` : '-';
        const nameCellHtml = `
          <th scope="row" class="px-3 py-2 text-left font-semibold text-slate-800">
            <span class="inline-flex items-center gap-1.5 flex-wrap">
              <span class="w-2.5 h-2.5 rounded-full shrink-0 bg-amber-500" aria-hidden="true"></span>
              <span>PBS Materials</span>
              <span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-mono text-[10px] font-bold" title="${esc(projName)}">${esc(projCode)}</span>
              <span class="text-[10px] font-normal text-slate-400 truncate max-w-[140px]" title="${esc(projName)}">${esc(projName)}</span>
            </span>
          </th>`;
        const shareCellHtml = `
          <td class="px-3 py-2" data-sort-value="${sharePct}">
            <div class="flex items-center gap-2 min-w-[90px]">
              <div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                <div class="h-full rounded-full bg-amber-500" style="width:${Math.min(100, sharePct)}%"></div>
              </div>
              <span class="text-[10px] font-semibold text-slate-500 tabular-nums w-9 text-right">${esc(shareStr)}</span>
            </div>
          </td>`;
        const spendCellHtml = `<td class="px-3 py-2 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap" data-sort-value="${r.pbs}" title="${esc(fmtMoneyExact(r.pbs, db))}">${esc(fmtMoney4(r.pbs, db))}</td>`;
        const dash = '<td class="px-3 py-2 text-right text-slate-400 tabular-nums">-</td>';
        const tr = document.createElement('tr');
        tr.className = 'border-b border-slate-100 hover:bg-slate-50/70';
        tr.setAttribute('data-pp-pbs-split-row', p.id);
        if (totalCols >= 5) tr.innerHTML = `${nameCellHtml}${dash}${dash}${spendCellHtml}${shareCellHtml}`;
        else if (totalCols === 4) tr.innerHTML = `${nameCellHtml}${dash}${spendCellHtml}${shareCellHtml}`;
        else tr.innerHTML = `${nameCellHtml}${spendCellHtml}${shareCellHtml}`;
        frag.appendChild(tr);
      });

    if (genericPbsRow && genericPbsRow.parentElement) {
      genericPbsRow.parentElement.replaceChild(frag, genericPbsRow);
    } else {
      tbody.appendChild(frag);
    }
  }

  /* ---------- 2c-bis. 4-sig-fig precision + Full Plan coherence on Dept & Total rows ---------- */
  function enhanceSpendingSplitPrecision(frame, db) {
    if (!frame || !db) return;
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return;
    const splitCard = Array.from(frame.querySelectorAll('div.rounded-xl')).find((box) => {
      const hdr = box.firstElementChild;
      return hdr && /Spending Split by Department/i.test(hdr.textContent || '');
    });
    if (!splitCard) return;

    const hdrEl = splitCard.firstElementChild;
    if (hdrEl && !hdrEl.querySelector('[data-pp-fullplan-badge]')) {
      const badge = document.createElement('span');
      badge.setAttribute('data-pp-fullplan-badge', '1');
      badge.className = 'ml-1.5 text-[10px] font-normal text-slate-400';
      badge.textContent = '(Full Plan)';
      hdrEl.appendChild(badge);
    }

    const projs = getActiveProjects(db);
    const projIds = new Set(projs.map((p) => p.id));
    const filterDept = (typeof ui !== 'undefined' && ui && ui.filterDept) ? ui.filterDept : 'all';
    const dpw = Number(db && db.settings && db.settings.daysPerWeek) || 5;
    const deptByName = new Map();
    let totalFullPlanDays = 0;
    (db.departments || []).forEach((d) => {
      if (!d || (filterDept !== 'all' && d.id !== filterDept)) return;
      const rate = getDeptRateSafe(d, db);
      let days = 0;
      let spend = 0;
      Object.keys(db.allocations || {}).forEach((key) => {
        const parts = key.split('::');
        if (parts[0] !== d.id || !projIds.has(parts[1])) return;
        const wkDays = (Number(db.allocations[key]) || 0) * dpw;
        days += wkDays;
        spend += wkDays * rate;
      });
      totalFullPlanDays += days;
      if (d.name) deptByName.set(String(d.name).trim(), { dept: d, rate, days, spend });
    });

    const totals = getCostSplitTotals(db);
    const grandTotal = (totals && totals.total > 0) ? totals.total : 0;

    const tbody = splitCard.querySelector('tbody');
    if (tbody) {
      const matchedNames = new Set();
      Array.from(tbody.querySelectorAll('tr')).forEach((tr) => {
        if (tr.hasAttribute('data-pp-ext-split-row') || tr.hasAttribute('data-pp-pbs-split-row')) return;
        const cells = tr.children;
        if (cells.length < 3) return;
        const label = String(cells[0].textContent || '').trim();
        if (!deptByName.has(label)) return;
        matchedNames.add(label);
        const entry = deptByName.get(label);
        if (!(entry.spend > 0.005) && !(entry.days > 0.001)) return;

        if (cells.length >= 5) {
          const daysCell = cells[cells.length - 3];
          if (daysCell) {
            daysCell.textContent = fmtDaysSafe(entry.days);
            daysCell.setAttribute('data-sort-value', String(entry.days));
          }
        }

        const spendCell = cells[cells.length - 2];
        if (spendCell && entry.spend > 0.005) {
          spendCell.textContent = fmtMoney4(entry.spend, db);
          spendCell.title = fmtMoneyExact(entry.spend, db);
          spendCell.setAttribute('data-sort-value', String(entry.spend));
        }

        const shareCell = cells[cells.length - 1];
        if (shareCell && grandTotal > 0) {
          const sharePct = Math.round((entry.spend / grandTotal) * 1000) / 10;
          shareCell.setAttribute('data-sort-value', String(sharePct));
          const barInner = shareCell.querySelector('[style*="width"]');
          if (barInner) barInner.style.width = `${Math.min(100, sharePct)}%`;
          const pctLabel = shareCell.querySelector('span:last-child');
          if (pctLabel) pctLabel.textContent = `${sharePct}%`;
        }
      });

      const missingEntries = [];
      deptByName.forEach((entry, name) => {
        if (!matchedNames.has(name) && (entry.days > 0.001 || entry.spend > 0.005)) {
          missingEntries.push(entry);
        }
      });
      if (missingEntries.length > 0) {
        const placeholderRow = tbody.querySelector('td[colspan]')?.closest('tr');
        if (placeholderRow) placeholderRow.remove();
        const thCount = splitCard.querySelectorAll('thead th').length;
        const isCostTable = thCount >= 5 || (grandTotal > 0.005 && missingEntries.some(e => e.spend > 0.005));
        const insertBeforeRow = Array.from(tbody.querySelectorAll('tr')).find((tr) => {
          if (tr.hasAttribute('data-pp-pbs-split-row') || tr.hasAttribute('data-pp-ext-split-row')) return true;
          const thTxt = String(tr.querySelector('th')?.textContent || '');
          return /PBS Materials|External Consultants/i.test(thTxt);
        }) || null;
        missingEntries.sort((a, b) => (isCostTable ? (b.spend - a.spend) : (b.days - a.days)) || (b.days - a.days));
        missingEntries.forEach((entry) => {
          const denom = isCostTable ? grandTotal : totalFullPlanDays;
          const num = isCostTable ? entry.spend : entry.days;
          const sharePct = denom > 0 ? Math.round((num / denom) * 1000) / 10 : 0;
          const color = esc(entry.dept.color || '#6366f1');
          const tr = document.createElement('tr');
          tr.className = 'border-b border-slate-100 hover:bg-slate-50/70';
          tr.setAttribute('data-pp-fullplan-dept-row', entry.dept.id);
          tr.innerHTML = `
            <th scope="row" class="px-3 py-2 text-left font-semibold text-slate-800 whitespace-nowrap">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${color}" aria-hidden="true"></span>
                <span>${esc(entry.dept.name)}</span>
              </span>
            </th>
            ${isCostTable ? `<td class="px-3 py-2 text-right tabular-nums text-slate-500">${esc(fmtMoney(entry.rate, db))}/d</td>` : ''}
            <td class="px-3 py-2 text-right tabular-nums text-slate-700" data-sort-value="${entry.days}">${esc(fmtDaysSafe(entry.days))}</td>
            ${isCostTable ? `<td class="px-3 py-2 text-right tabular-nums font-bold text-slate-900" data-sort-value="${entry.spend}" title="${esc(fmtMoneyExact(entry.spend, db))}">${esc(fmtMoney4(entry.spend, db))}</td>` : ''}
            <td class="px-3 py-2" data-sort-value="${sharePct}">
              <div class="flex items-center gap-2">
                <div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                  <div class="h-full rounded-full" style="width:${Math.min(100, sharePct)}%;background:${color}"></div>
                </div>
                <span class="text-[11px] font-bold tabular-nums text-slate-700 w-11 text-right">${sharePct}%</span>
              </div>
            </td>`;
          if (insertBeforeRow && insertBeforeRow.parentElement === tbody) {
            tbody.insertBefore(tr, insertBeforeRow);
          } else {
            tbody.appendChild(tr);
          }
        });
      }
    }

    const tfootRow = splitCard.querySelector('tfoot tr');
    if (tfootRow && tfootRow.children.length >= 3) {
      if (tfootRow.children.length >= 5) {
        const footDaysCell = tfootRow.children[tfootRow.children.length - 3];
        if (footDaysCell) footDaysCell.textContent = fmtDaysSafe(totalFullPlanDays);
      }
      if (totals && totals.total > 0.005) {
        const totalCell = tfootRow.children[tfootRow.children.length - 2];
        if (totalCell) {
          totalCell.textContent = fmtMoney4(totals.total, db);
          totalCell.title = fmtMoneyExact(totals.total, db);
        }
      }
    }
  }

  /* ---------- 2d. Small KPI card next to Avg Burn / Week: Labour / External / PBS ---------- */
  function enhanceCostSplitCard(frame, db) {
    if (!frame || !db) return;
    frame.querySelectorAll('[data-pp-cost-split]').forEach((n) => n.remove());
    const totals = getCostSplitTotals(db);
    if (!totals || totals.total <= 0.005) return;

    const avgCard = Array.from(frame.querySelectorAll('div')).find((el) => {
      const lbl = el.firstElementChild;
      return lbl && el.children.length <= 4 && /^Avg Burn/i.test(String(lbl.textContent || '').trim());
    });
    const grid = avgCard && avgCard.parentElement;
    if (!avgCard || !grid) return;

    const parts = [
      { key: 'labour', label: 'Labour', val: totals.labour, bar: 'bg-indigo-500', dot: 'bg-indigo-500' },
      { key: 'external', label: 'External', val: totals.external, bar: 'bg-sky-500', dot: 'bg-sky-500' },
      { key: 'pbs', label: 'PBS', val: totals.pbs, bar: 'bg-amber-500', dot: 'bg-amber-500' },
    ];
    const pct = (v) => (totals.total > 0 ? (v / totals.total) * 100 : 0);
    const summary = `Total plan ${fmtMoneyExact(totals.total, db)}: ` + parts.map((p) => `${p.label} ${fmtMoneyExact(p.val, db)} (${Math.round(pct(p.val))}%)`).join(', ');

    // Same wrapper and label styling as the neighbouring KPI cards, without copying ids, handlers or data attributes
    const card = avgCard.cloneNode(false);
    Array.from(card.attributes).forEach((a) => { if (a.name !== 'class') card.removeAttribute(a.name); });
    card.setAttribute('data-pp-cost-split', '1');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `Cost split. ${summary}`);
    card.setAttribute('title', summary);

    const label = avgCard.firstElementChild.cloneNode(false);
    Array.from(label.attributes).forEach((a) => { if (a.name !== 'class') label.removeAttribute(a.name); });
    label.textContent = 'Cost split';
    card.appendChild(label);

    const body = document.createElement('div');
    body.className = 'mt-1 space-y-1';
    const barHtml = parts
      .filter((p) => p.val > 0.005)
      .map((p) => `<div class="h-full ${p.bar}" style="width:${pct(p.val).toFixed(2)}%" data-pp-split-seg="${p.key}"></div>`)
      .join('');
    const rowsHtml = parts.map((p) => `
      <div class="flex items-center justify-between gap-2 text-[11px] leading-tight tabular-nums" title="${esc(`${p.label}: ${fmtMoneyExact(p.val, db)} (${Math.round(pct(p.val))}%)`)}">
        <span class="inline-flex items-center gap-1 min-w-0"><span class="w-2 h-2 rounded-full shrink-0 ${p.dot}" aria-hidden="true"></span><span class="truncate">${esc(p.label)}</span></span>
        <span class="font-semibold whitespace-nowrap">${esc(fmtMoney4(p.val, db))} <span class="font-normal opacity-60">${Math.round(pct(p.val))}%</span></span>
      </div>`).join('');
    body.innerHTML = `<div class="h-1.5 rounded-full bg-slate-100 overflow-hidden flex" aria-hidden="true">${barHtml}</div>${rowsHtml}`;
    card.appendChild(body);

    // Keep the KPI row on one line using static Tailwind classes so build.mjs compiles them
    const cardCount = grid.children.length;
    if (grid.classList && cardCount === 4) {
      if (grid.classList.contains('lg:grid-cols-4')) {
        grid.classList.remove('lg:grid-cols-4');
        grid.classList.add('lg:grid-cols-5');
      }
      if (grid.classList.contains('xl:grid-cols-4')) {
        grid.classList.remove('xl:grid-cols-4');
        grid.classList.add('xl:grid-cols-5');
      }
      if (grid.classList.contains('md:grid-cols-4')) {
        grid.classList.remove('md:grid-cols-4');
        grid.classList.add('md:grid-cols-5');
      }
    }
    grid.insertBefore(card, avgCard.nextSibling);
  }

  /* ---------- 3. Enhance Spending Split by Period (Consultant Portion + 3-colour Bar) ---------- */
  function enhanceSpendingSplitByPeriod(frame, db, extCosts) {
    if (!frame || !db) return;
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return;

    const cards = Array.from(frame.querySelectorAll('div.rounded-xl'));
    const periodCard = cards.find((box) => {
      const hdr = box.firstElementChild;
      return hdr && /Spending Split by Period/i.test(hdr.textContent || '');
    });
    if (!periodCard || periodCard.getAttribute('data-pp-period-ext-done') === '1') return;

    const periods = typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : [];
    const tbody = periodCard.querySelector('tbody');
    if (!tbody || !periods.length) return;

    const bodyRows = Array.from(tbody.querySelectorAll('tr'));
    if (bodyRows.length !== periods.length) return;

    const periodApi = getPeriodApi();
    const weeksByProj = getProjectActiveWeeks(db);
    const timeUnit = (typeof ui !== 'undefined' && ui && ui.timeUnit) ? ui.timeUnit : 'month';
    const filterDept = (typeof ui !== 'undefined' && ui && ui.filterDept) ? ui.filterDept : 'all';
    const allDepts = (db.departments || []).filter((d) => filterDept === 'all' || d.id === filterDept);
    const activeProjs = getActiveProjects(db);
    const dpw = Number(db && db.settings && db.settings.daysPerWeek) || 5;
    const totalBudgetCost = activeProjs.reduce((acc, p) => acc + (Number(p.budgetCost) || 0), 0);
    const totalBudgetDays = activeProjs.reduce((acc, p) => acc + (Number(p.budgetDays) || 0), 0);
    const useEffortBudgetFallback = totalBudgetCost <= 0 && totalBudgetDays > 0;
    const budgetPrimary = useEffortBudgetFallback ? totalBudgetDays : totalBudgetCost;

    let cumCost = 0;
    let cumDays = 0;
    let windowTotalCost = 0;
    let windowExtCost = 0;

    const computed = periods.map((pk) => {
      let labourCost = 0;
      let pDays = 0;
      allDepts.forEach((d) => {
        const rate = getDeptRateSafe(d, db);
        let dFte = 0;
        activeProjs.forEach((p) => {
          if (typeof getAllocationForPeriod === 'function') {
            dFte += getAllocationForPeriod(d.id, p.id, pk, timeUnit, db.allocations).avgFte;
          }
        });
        if (dFte > 0.0001) {
          const days = typeof fteToDisplayValue === 'function'
            ? fteToDisplayValue(dFte, pk, timeUnit, 'days')
            : dFte * dpw;
          pDays += days;
          labourCost += days * rate;
        }
      });

      const consultantCost = extCosts.reduce((acc, c) => acc + externalCostForPeriod(c, pk, timeUnit, periodApi, weeksByProj), 0);
      const totalCost = labourCost + consultantCost;
      cumCost += totalCost;
      cumDays += pDays;
      windowTotalCost += totalCost;
      windowExtCost += consultantCost;

      const label = typeof formatPeriodHeader === 'function'
        ? formatPeriodHeader(pk, timeUnit).title
        : pk;
      return { pk, label, labourCost, consultantCost, totalCost, pDays, cumCost, cumDays };
    });

    periodCard.setAttribute('data-pp-period-ext-done', '1');

    const hasExtWindow = windowExtCost > 0.005;
    const anyOverBudget = budgetPrimary > 0 && computed.some((r) => (useEffortBudgetFallback ? r.cumDays : r.cumCost) > budgetPrimary);

    // Legend: Internal (indigo), Consultants (sky) and Over budget (rose segment = spend above the total budget)
    const hdrEl = periodCard.firstElementChild;
    if (hdrEl && (hasExtWindow || anyOverBudget) && !hdrEl.querySelector('[data-pp-period-ext-legend]')) {
      hdrEl.className = 'px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700 flex flex-wrap items-center justify-between gap-2';
      const legend = document.createElement('span');
      legend.setAttribute('data-pp-period-ext-legend', '1');
      legend.className = 'inline-flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-500';
      legend.innerHTML = `
        <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-indigo-500" aria-hidden="true"></span>Internal</span>
        ${hasExtWindow ? '<span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-sky-500" aria-hidden="true"></span>Consultants</span>' : ''}
        ${anyOverBudget ? '<span class="inline-flex items-center gap-1" title="The rose part of a bar is the spend that pushes cumulative spend above the total budget"><span class="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true"></span>Over budget (cumulative)</span>' : ''}`;
      hdrEl.appendChild(legend);
    }

    if (!hasExtWindow && !anyOverBudget) return;

    const maxPeriodVal = Math.max(1, ...computed.map((r) => r.totalCost));
    const hasBudget = budgetPrimary > 0;

    // 5-column Cost mode layout: <th>Period</th>, tds[0]=Effort(Days), tds[1]=Spend, tds[2]=Cumulative, tds[3]=Profile
    const byLabel = new Map(computed.map((r) => [String(r.label || '').trim(), r]));
    bodyRows.forEach((tr, idx) => {
      const thText = String(tr.querySelector('th')?.textContent || '').trim();
      const r = byLabel.get(thText) || computed[idx];
      if (!r) return;
      const tds = tr.querySelectorAll('td');
      if (tds.length < 4) return;

      const spendTd = tds[1];
      const cumTd = tds[2];
      const profileTd = tds[3];

      const extPct = r.totalCost > 0.005 ? Math.round((r.consultantCost / r.totalCost) * 100) : 0;
      const extLine = r.consultantCost > 0.005
        ? `<div class="text-[10px] font-semibold text-sky-600 tabular-nums whitespace-nowrap" data-pp-period-ext-amt>incl. ${esc(fmtMoney(r.consultantCost, db))} ext. (${extPct}%)</div>`
        : '';

      spendTd.setAttribute('data-sort-value', String(r.totalCost));
      spendTd.innerHTML = `<div class="font-bold text-slate-900 tabular-nums whitespace-nowrap">${esc(fmtMoney(r.totalCost, db))}</div>${extLine}`;
      cumTd.setAttribute('data-sort-value', String(r.cumCost));
      cumTd.textContent = fmtMoney(r.cumCost, db);

      const cumBudgetRef = useEffortBudgetFallback ? r.cumDays : r.cumCost;
      const periodRef = useEffortBudgetFallback ? r.pDays : r.totalCost;
      const overBudget = hasBudget && cumBudgetRef > budgetPrimary;
      const cumPct = hasBudget ? `${Math.round((cumBudgetRef / budgetPrimary) * 100)}%` : '-';

      // Share of this period's spend that lies above the total budget (0 = none, 1 = whole period)
      const overFrac = overBudget && periodRef > 0
        ? Math.min(1, Math.max(0, (cumBudgetRef - budgetPrimary) / periodRef))
        : 0;
      const overAmt = r.totalCost * overFrac;
      const totalW = Math.min(100, (r.totalCost / maxPeriodVal) * 100);
      const overW = totalW * overFrac;
      const withinW = totalW - overW;
      const internalShare = r.totalCost > 0.005 ? Math.min(1, Math.max(0, r.labourCost / r.totalCost)) : 0;
      const labourW = withinW * internalShare;
      const extW = withinW - labourW;

      const barTitle = `Total ${fmtMoney(r.totalCost, db)}: Internal ${fmtMoney(r.labourCost, db)}`
        + (r.consultantCost > 0.005 ? `, Consultants ${fmtMoney(r.consultantCost, db)} (${extPct}%)` : '')
        + (overAmt > 0.005 ? `; ${fmtMoney(overAmt, db)} of this period is over budget` : '');

      profileTd.innerHTML = `
        <div class="flex items-center gap-2 min-w-[110px]">
          <div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden flex" role="img" aria-label="${esc(barTitle)}" title="${esc(barTitle)}">
            ${labourW > 0.05 ? `<div class="h-full bg-indigo-500" style="width:${labourW.toFixed(2)}%" data-pp-bar-internal></div>` : ''}
            ${extW > 0.05 ? `<div class="h-full bg-sky-500" style="width:${extW.toFixed(2)}%" data-pp-bar-consultant></div>` : ''}
            ${overW > 0.05 ? `<div class="h-full bg-rose-500" style="width:${overW.toFixed(2)}%" data-pp-bar-over></div>` : ''}
          </div>
          <span class="text-[10px] font-semibold text-slate-500 tabular-nums w-9 text-right">${esc(cumPct)}</span>
        </div>`;
    });

    // Sync tfoot totals (tfootTds[0]=Effort Days untouched, tfootTds[1]=Window Spend, tfootTds[2]=Window Cumulative, tfootTds[3]=Budget %)
    const tfootTds = periodCard.querySelectorAll('tfoot tr td');
    if (tfootTds.length >= 3) {
      const winExtPct = windowTotalCost > 0.005 ? Math.round((windowExtCost / windowTotalCost) * 100) : 0;
      tfootTds[1].innerHTML = `<div class="tabular-nums whitespace-nowrap">${esc(fmtMoney(windowTotalCost, db))}</div>`
        + (hasExtWindow ? `<div class="text-[10px] font-semibold text-sky-600 tabular-nums whitespace-nowrap">incl. ${esc(fmtMoney(windowExtCost, db))} ext. (${winExtPct}%)</div>` : '');
      tfootTds[2].textContent = fmtMoney(windowTotalCost, db);
      if (tfootTds.length >= 4 && budgetPrimary > 0 && !useEffortBudgetFallback) {
        tfootTds[3].textContent = `${Math.round((windowTotalCost / budgetPrimary) * 100)}%`;
      }
    }

    // Keep Window Burn and Avg Burn KPI cards consistent when range or project-wide external costs are spread across periods
    const needsKpiSync = extCosts.some((c) => !String(c.period || '').trim() || String(c.period || '').includes('..'));
    if (needsKpiSync) {
      const kpiCards = Array.from(frame.querySelectorAll('div'));
      kpiCards.forEach((el) => {
        const lbl = el.firstElementChild;
        const valEl = lbl && lbl.nextElementSibling;
        if (!lbl || !valEl || el.children.length > 4) return;
        const txt = String(lbl.textContent || '').trim();
        if (/^Window Burn$/i.test(txt)) {
          valEl.textContent = fmtMoney(windowTotalCost, db);
        } else if (/^Avg Burn\s*\//i.test(txt) && periods.length > 0) {
          valEl.textContent = fmtMoney(windowTotalCost / periods.length, db);
        }
      });
    }
  }

  /* ---------- 4. Inline Edit for External / Consultant Costs (with From/To Period Range) ---------- */
  function resolveEntryForRow(tr, extCosts, idx) {
    const btns = Array.from(tr.querySelectorAll('button'));
    for (const btn of btns) {
      for (const attr of Array.from(btn.attributes || [])) {
        if (attr.name.startsWith('data-') && attr.value) {
          const hit = extCosts.find((c) => c && c.id === attr.value);
          if (hit) return hit;
        }
      }
    }
    return extCosts[idx] || null;
  }

  function enhanceExternalCostsTable(frame, db, extCosts) {
    if (!frame || !extCosts.length) return;
    const periodApi = getPeriodApi();
    const tables = Array.from(frame.querySelectorAll('table'));
    const extTable = tables.find((tbl) => {
      const box = tbl.closest('div.rounded-xl, div.border') || tbl.parentElement;
      return box && /External\s*\/\s*Consultant\s*Costs/i.test(box.textContent || '');
    });
    if (!extTable) return;
    const tbody = extTable.querySelector('tbody');
    if (!tbody) return;

    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.forEach((tr, idx) => {
      if (tr.querySelector('[data-pp-edit-save]')) return;
      if (tr.querySelector('td[colspan]')) return;
      const entry = resolveEntryForRow(tr, extCosts, idx);
      if (!entry) return;

      // Format period cell cleanly (e.g. "2026-03 to 2026-06" instead of "2026-03..2026-06")
      const tds = tr.querySelectorAll('td');
      const hasSelCell = Boolean(tr.querySelector('[data-pp-sel-ext]'));
      const periodColIdx = hasSelCell ? 3 : 2;
      if (tds.length > periodColIdx && String(entry.period || '').includes('..')) {
        const formatted = periodApi.formatExternalCostPeriod(entry.period);
        if (tds[periodColIdx].textContent !== formatted) tds[periodColIdx].textContent = formatted;
      }

      const actionCell = tr.lastElementChild;
      if (!actionCell || actionCell.querySelector('[data-pp-ext-edit]')) return;

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.setAttribute('data-pp-ext-edit', entry.id);
      editBtn.className = 'text-[11px] font-bold text-indigo-600 hover:text-indigo-800 mr-2 cursor-pointer';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('aria-label', `Edit external cost ${entry.label || ''}`);
      actionCell.insertBefore(editBtn, actionCell.firstChild);

      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openInlineEditRow(tr, entry, db);
      });
    });
  }

  function openInlineEditRow(tr, entry, db) {
    if ((typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) || (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked())) {
      return;
    }
    const periodApi = getPeriodApi();
    const parsed = periodApi.parseExternalCostPeriod(entry.period);
    const projs = (db.projects || []).filter((p) => {
      if (!p) return false;
      const isAdmin = (typeof isNonFteProject === 'function' && isNonFteProject(p)) || p.nonFte || p.category === 'admin';
      if (p.id === entry.projectId) return !isAdmin;
      return !p.archived && !isAdmin;
    });
    const projOptions = projs.map((p) => {
      const sel = p.id === entry.projectId ? 'selected' : '';
      return `<option value="${esc(p.id)}" ${sel}>${esc(p.code ? `${p.code} - ${p.name}` : p.name)}</option>`;
    }).join('');

    const periodOpts = buildPeriodOptionsList([parsed.from, parsed.to]);
    const fromOptsHtml = periodOpts.map((o) => `<option value="${esc(o.value)}" ${o.value === parsed.from ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const toTarget = parsed.from ? (parsed.to || parsed.from) : '';
    const toOptsHtml = periodOpts.map((o) => `<option value="${esc(o.value)}" ${o.value === toTarget ? 'selected' : ''}>${esc(o.label)}</option>`).join('');

    const hasSelCell = Boolean(tr.querySelector('[data-pp-sel-ext]') || tr.closest('table')?.querySelector('#ppExtSelectAll'));
    _enhancing = true;
    try {
      tr.innerHTML = `
        ${hasSelCell ? '<td class="px-2 py-1.5 text-center"></td>' : ''}
        <td class="px-2 py-1.5">
          <select data-pp-edit-proj aria-label="Project" class="w-full text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white">${projOptions}</select>
        </td>
        <td class="px-2 py-1.5">
          <input type="text" data-pp-edit-label maxlength="120" aria-label="Consultant or description" value="${esc(entry.label || '')}" placeholder="Consultant / description" class="w-full text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white" />
        </td>
        <td class="px-2 py-1.5">
          <div class="grid grid-cols-2 gap-1 min-w-[170px]">
            <select data-pp-edit-period-from aria-label="Start period" class="w-full text-[11px] rounded border border-slate-300 px-1 py-1 bg-white">
              <option value="" ${!parsed.from ? 'selected' : ''}>Project-wide</option>
              ${fromOptsHtml}
            </select>
            <select data-pp-edit-period-to aria-label="End period" ${!parsed.from ? 'disabled' : ''} class="w-full text-[11px] rounded border border-slate-300 px-1 py-1 bg-white disabled:opacity-50">
              <option value="" ${!toTarget ? 'selected' : ''}>To</option>
              ${toOptsHtml}
            </select>
          </div>
        </td>
        <td class="px-2 py-1.5">
          <input type="number" data-pp-edit-amount aria-label="Amount" value="${esc(entry.amount ?? 0)}" min="0.01" step="any" class="w-24 text-right text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white tabular-nums" />
        </td>
        <td class="px-2 py-1.5 text-right whitespace-nowrap">
          <button type="button" data-pp-edit-save class="px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 mr-1 cursor-pointer">Save</button>
          <button type="button" data-pp-edit-cancel class="px-2 py-0.5 rounded border border-slate-300 text-slate-600 text-[11px] font-bold hover:bg-slate-100 cursor-pointer">Cancel</button>
        </td>`;
    } finally {
      flushOwnMutations();
      _enhancing = false;
    }

    const fromEl = tr.querySelector('[data-pp-edit-period-from]');
    const toEl = tr.querySelector('[data-pp-edit-period-to]');
    wireFromToSelectPair(fromEl, toEl);

    const saveBtn = tr.querySelector('[data-pp-edit-save]');
    const cancelBtn = tr.querySelector('[data-pp-edit-cancel]');

    saveBtn?.addEventListener('click', () => {
      if ((typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) || (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked())) {
        return;
      }
      const freshDb = getDbSafe();
      if (!freshDb || !Array.isArray(freshDb.externalCosts)) return;
      const rec = freshDb.externalCosts.find((x) => x && x.id === entry.id);
      if (!rec) return;

      const newProjId = tr.querySelector('[data-pp-edit-proj]')?.value || rec.projectId;
      const newLabel = String(tr.querySelector('[data-pp-edit-label]')?.value || '').trim().slice(0, 120);
      const newFrom = String(fromEl?.value || '').trim();
      const newTo = String(toEl?.value || '').trim();
      const newPeriod = periodApi.encodeExternalCostPeriod(newFrom, newTo);
      const newAmount = Number(tr.querySelector('[data-pp-edit-amount]')?.value);

      if (!newLabel || !Number.isFinite(newAmount) || newAmount <= 0) {
        if (typeof showToast === 'function') showToast('Please enter a valid description and positive amount (> 0).', 'error');
        return;
      }

      if (typeof pushUndoState === 'function') pushUndoState(`Edit external cost: ${newLabel}`);
      const prevAmt = rec.amount;
      const prevLabel = rec.label;
      rec.projectId = newProjId;
      rec.label = newLabel;
      rec.period = newPeriod;
      rec.amount = Math.round(newAmount * 100) / 100;

      if (typeof recordChange === 'function') {
        const finVaultActive = Boolean(freshDb?.settings?.financeVault?.enabled);
        recordChange(
          'Finance',
          finVaultActive ? `Updated external cost: ${rec.label}` : `Updated external cost: ${rec.label} (${fmtMoney(rec.amount, freshDb)})`,
          {
            entity: rec.label,
            financial: true,
            details: [
              ...(prevLabel !== rec.label ? [{ field: 'Label', before: prevLabel, after: rec.label }] : []),
              { field: 'Amount', before: fmtMoney(prevAmt, freshDb), after: fmtMoney(rec.amount, freshDb), financial: true },
            ],
          }
        );
      } else if (typeof touchDBAndSave === 'function') {
        touchDBAndSave();
      }
      if (typeof showToast === 'function') showToast(`Updated external cost "${rec.label}"`, 'success');
      if (typeof renderHealthDashboard === 'function') renderHealthDashboard();
      else if (typeof renderAll === 'function') renderAll();
    });

    cancelBtn?.addEventListener('click', () => {
      if (typeof renderHealthDashboard === 'function') renderHealthDashboard();
    });
  }

  function enhanceExternalCostsUI() {
    if (_enhancing) return;
    const frame = document.getElementById('ppHealthBurnBudgetFrame');
    if (!frame) return;
    const db = getDbSafe();
    if (!db) return;
    _enhancing = true;
    try {
      const extCosts = getActiveExternalCosts(db);
      enhanceAddExternalCostForm(frame);
      enhanceSpendingSplitTable(frame, db, extCosts);
      try { enhanceSpendingSplitPbs(frame, db); } catch (_e) {}
      try { enhanceSpendingSplitPrecision(frame, db); } catch (_e) {}
      try { enhanceCostSplitCard(frame, db); } catch (_e) {}
      enhanceSpendingSplitByPeriod(frame, db, extCosts);
      enhanceExternalCostsTable(frame, db, extCosts);
    } finally {
      flushOwnMutations();
      _enhancing = false;
    }
  }

  function wireObserver() {
    if (typeof MutationObserver === 'undefined' || document.__ppExtEditObs) return;
    const target = document.getElementById('tab-health') || document.body;
    if (!target) return;
    let _pending = false;
    document.__ppExtEditObs = new MutationObserver(() => {
      if (_enhancing || _pending) return;
      if (!document.getElementById('ppHealthBurnBudgetFrame')) return;
      _pending = true;
      queueMicrotask(() => {
        _pending = false;
        if (!_enhancing && document.getElementById('ppHealthBurnBudgetFrame')) {
          enhanceExternalCostsUI();
        }
      });
    });
    document.__ppExtEditObs.observe(target, { childList: true, subtree: true });
  }

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try {
        wireObserver();
        enhanceExternalCostsUI();
      } catch (_e) {}
      return res;
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireObserver);
  } else {
    wireObserver();
  }

  globalThis.ppEnhanceExternalCostsUI = enhanceExternalCostsUI;
})();

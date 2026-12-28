/* Pareto Analysis two-frame row for the Health & Evolution dashboard.
 * Uses the exact same 2:1 desktop grid (lg:grid-cols-3: 2/3 chart frame + 1/3 side data frame)
 * as Organisation Load vs. Variable Capacity + Department Health (Avg & Peak).
 * Baseline scope matches Organisation Load vs. Variable Capacity: non-FTE projects excluded, project filter honoured,
 * tentative projects follow the Include Tentative toggle, archived projects are not excluded, and every period in the
 * horizon is listed (including empty ones).
 * Locks SVG viewBox strictly to #healthSvgChart (fixed width & height) so zoom never changes across categories.
 * Sizes naturally to the active grouping's content without artificial cross-grouping vertical padding.
 * Displays concise project/department/consultant/period codes on the x-axis (full names in tooltips & side table).
 * Renders persistent coloured code pills in Pareto Breakdown and shows all rows without vertical scrolling.
 * Includes External / Consultant Costs (db.externalCosts) in Planned Cost mode across all groupings,
 * using the same colour scheme as Spending Split by Period (Internal indigo-500 #6366f1, Consultants sky-500 #0ea5e9).
 * In the Periods grouping, project-wide consultant costs (no period) are spread equally across every week from the
 * project's first to its last allocated week (shutdown / holiday weeks without allocations included), exactly like
 * Spending Split by Period.
 * Refreshes itself automatically when its inputs change (e.g. a consultancy is removed): a save hook and a DOM observer
 * trigger a re-render whenever the input signature differs from the last render.
 * Safe in Node.js test environments (guards document/head). */
(function ppHealthParetoModule() {
  /* ---------- Shared External Cost Period Range Helpers (available in Node & Browser) ---------- */
  const MONTH_RE = /^\d{4}-\d{2}$/;
  const WEEK_RE = /^\d{4}-W\d{2}$/i;

  function isoWeekToUtcMonday(weekKey) {
    const m = String(weekKey || '').toUpperCase().match(/^(\d{4})-W(\d{2})$/);
    if (!m) return null;
    const year = Number(m[1]);
    const week = Number(m[2]);
    if (!Number.isFinite(year) || !Number.isFinite(week) || week < 1 || week > 53) return null;
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const jan4Day = (jan4.getUTCDay() + 6) % 7; // Monday = 0
    const week1Mon = new Date(Date.UTC(year, 0, 4 - jan4Day));
    return new Date(week1Mon.getTime() + (week - 1) * 7 * 86400000);
  }

  function utcMondayToIsoWeekKey(date) {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayNum = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dayNum + 3); // Thursday determines ISO week-year
    const isoYear = d.getUTCFullYear();
    const jan4 = new Date(Date.UTC(isoYear, 0, 4));
    const jan4Day = (jan4.getUTCDay() + 6) % 7;
    const week1Thu = new Date(Date.UTC(isoYear, 0, 4 - jan4Day + 3));
    const weekNo = 1 + Math.round((d.getTime() - week1Thu.getTime()) / (7 * 86400000));
    return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
  }

  function expandMonthRange(from, to) {
    const fm = from.match(/^(\d{4})-(\d{2})$/);
    const tm = to.match(/^(\d{4})-(\d{2})$/);
    if (!fm || !tm) return [];
    let y = Number(fm[1]);
    let mo = Number(fm[2]);
    const endY = Number(tm[1]);
    const endMo = Number(tm[2]);
    if (mo < 1 || mo > 12 || endMo < 1 || endMo > 12) return [];
    const out = [];
    let guard = 0;
    while ((y < endY || (y === endY && mo <= endMo)) && guard < 120) {
      out.push(`${y}-${String(mo).padStart(2, '0')}`);
      mo++;
      if (mo > 12) { mo = 1; y++; }
      guard++;
    }
    return out;
  }

  function expandWeekRange(from, to) {
    const start = isoWeekToUtcMonday(from);
    const end = isoWeekToUtcMonday(to);
    if (!start || !end || start.getTime() > end.getTime()) return [];
    const out = [];
    let cur = start.getTime();
    const endMs = end.getTime();
    let guard = 0;
    while (cur <= endMs && guard < 520) {
      out.push(utcMondayToIsoWeekKey(new Date(cur)));
      cur += 7 * 86400000;
      guard++;
    }
    return out;
  }

  function parseExternalCostPeriod(rawPeriod) {
    const s = String(rawPeriod || '').trim();
    if (!s) return { kind: 'project-wide', from: '', to: '', periods: [] };
    const rangeParts = s.split('..').map((x) => x.trim()).filter(Boolean);
    let from = rangeParts[0] || '';
    let to = rangeParts.length > 1 ? rangeParts[1] : from;

    if (MONTH_RE.test(from) && MONTH_RE.test(to)) {
      if (from > to) { const tmp = from; from = to; to = tmp; }
      return { kind: 'month', from, to, periods: expandMonthRange(from, to) };
    }
    if (WEEK_RE.test(from) && WEEK_RE.test(to)) {
      from = from.toUpperCase();
      to = to.toUpperCase();
      if (from > to) { const tmp = from; from = to; to = tmp; }
      return { kind: 'week', from, to, periods: expandWeekRange(from, to) };
    }
    if (MONTH_RE.test(from)) return { kind: 'month', from, to: from, periods: [from] };
    if (WEEK_RE.test(from)) {
      const w = from.toUpperCase();
      return { kind: 'week', from: w, to: w, periods: [w] };
    }
    return { kind: 'custom', from: s, to: s, periods: [s] };
  }

  function encodeExternalCostPeriod(fromRaw, toRaw) {
    let from = String(fromRaw || '').trim();
    let to = String(toRaw || '').trim();
    if (!from) return '';
    if (WEEK_RE.test(from)) from = from.toUpperCase();
    if (WEEK_RE.test(to)) to = to.toUpperCase();
    if (!to || to === from) return from;
    if ((MONTH_RE.test(from) && MONTH_RE.test(to)) || (WEEK_RE.test(from) && WEEK_RE.test(to))) {
      if (from > to) { const tmp = from; from = to; to = tmp; }
      return from === to ? from : `${from}..${to}`;
    }
    return from;
  }

  function formatExternalCostPeriod(rawPeriod) {
    const parsed = parseExternalCostPeriod(rawPeriod);
    if (parsed.kind === 'project-wide') return 'Project-wide';
    if (parsed.from && parsed.to && parsed.from !== parsed.to) {
      return `${parsed.from} to ${parsed.to}`;
    }
    return parsed.from || 'Project-wide';
  }

  function matchExternalCostForPeriod(cost, pk, timeUnit) {
    const amt = Number(cost && cost.amount) || 0;
    if (amt <= 0 || !pk) return 0;
    const parsed = parseExternalCostPeriod(cost && cost.period);
    if (parsed.kind === 'project-wide' || !parsed.periods.length) return 0;

    const normPk = WEEK_RE.test(String(pk)) ? String(pk).toUpperCase() : String(pk);

    if (parsed.kind === 'month') {
      const perMonth = amt / parsed.periods.length;
      if (timeUnit === 'month') {
        return parsed.periods.includes(normPk) ? perMonth : 0;
      }
      if (timeUnit === 'week' && typeof getWeeksInMonth === 'function') {
        let share = 0;
        for (const mKey of parsed.periods) {
          const wks = getWeeksInMonth(mKey);
          if (Array.isArray(wks) && wks.length > 0 && wks.includes(normPk)) {
            share += perMonth / wks.length;
          }
        }
        return share;
      }
      return 0;
    }

    if (parsed.kind === 'week') {
      const perWeek = amt / parsed.periods.length;
      if (timeUnit === 'week') {
        return parsed.periods.includes(normPk) ? perWeek : 0;
      }
      if (timeUnit === 'month' && typeof getWeekOwningMonth === 'function') {
        let matchCount = 0;
        for (const wk of parsed.periods) {
          if (getWeekOwningMonth(wk) === normPk) matchCount++;
        }
        return perWeek * matchCount;
      }
      return 0;
    }

    return parsed.from === normPk ? amt : 0;
  }

  globalThis.ppExternalCostPeriodApi = {
    parseExternalCostPeriod,
    encodeExternalCostPeriod,
    formatExternalCostPeriod,
    matchExternalCostForPeriod,
    expandMonthRange,
    expandWeekRange,
  };

  if (typeof document === 'undefined' || !document.head) return;

  const STYLE_ID = 'pp-health-pareto-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #ppHealthParetoCard .pp-hp-chip {
        display: inline-flex;
        align-items: center;
        padding: .22rem .55rem;
        border-radius: 9999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #475569;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color .12s, color .12s, border-color .12s;
      }
      #ppHealthParetoCard .pp-hp-chip:hover { background: #f1f5f9; color: #0f172a; }
      #ppHealthParetoCard .pp-hp-chip.is-active { background: #eef2ff; border-color: #6366f1; color: #3730a3; }
      #ppHealthParetoCard .pp-hp-chip:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
      #ppHealthParetoCard .pp-hp-code-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: .05rem .42rem;
        border-radius: 9999px;
        font-size: 10px;
        font-weight: 700;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        line-height: 1.3;
        margin-right: .35rem;
        vertical-align: middle;
        border: 1px solid transparent;
      }
      #ppHealthParetoCard .pp-hp-badge-vital { display: inline-block; padding: .08rem .4rem; border-radius: 9999px; font-size: 9.5px; font-weight: 700; background: #eef2ff; color: #3730a3; }
      #ppHealthParetoCard .pp-hp-badge-tail { display: inline-block; padding: .08rem .4rem; border-radius: 9999px; font-size: 9.5px; font-weight: 600; background: #f1f5f9; color: #64748b; }
      #ppHealthParetoCard .pp-hp-explainer {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 0.75rem;
        padding: 0.75rem 0.875rem;
      }
      html.dark #ppHealthParetoCard .pp-hp-chip, body.dark #ppHealthParetoCard .pp-hp-chip { background: #0f172a; border-color: #475569; color: #cbd5e1; }
      html.dark #ppHealthParetoCard .pp-hp-chip:hover, body.dark #ppHealthParetoCard .pp-hp-chip:hover { background: #334155; color: #f8fafc; }
      html.dark #ppHealthParetoCard .pp-hp-chip.is-active, body.dark #ppHealthParetoCard .pp-hp-chip.is-active { background: rgba(79, 70, 229, .3); border-color: #818cf8; color: #c7d2fe; }
      html.dark #ppHealthParetoCard .pp-hp-badge-vital, body.dark #ppHealthParetoCard .pp-hp-badge-vital { background: rgba(99, 102, 241, .28); color: #c7d2fe; }
      html.dark #ppHealthParetoCard .pp-hp-badge-tail, body.dark #ppHealthParetoCard .pp-hp-badge-tail { background: #334155; color: #cbd5e1; }
      html.dark #ppHealthParetoCard .pp-hp-explainer, body.dark #ppHealthParetoCard .pp-hp-explainer { background: #1e293b; border-color: #334155; color: #cbd5e1; }
    `;
    document.head.appendChild(style);
  }

  const state = {
    groupBy: 'projects', // 'projects' | 'departments' | 'periods'
    metric: 'effort',    // 'effort' | 'cost'
  };

  let _lastParetoSig = '';
  let _paretoRefreshTimer = null;

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(str);
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function codePillStyle(hex) {
    const c = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? hex : '#6366f1';
    return `background-color:${c}1a;border-color:${c}66;color:${c};`;
  }

  function getExternalCostsList(db) {
    if (!db || typeof db !== 'object') return [];
    if (Array.isArray(db.externalCosts) && db.externalCosts.length) return db.externalCosts;
    if (db.settings && Array.isArray(db.settings.externalCosts) && db.settings.externalCosts.length) return db.settings.externalCosts;
    return [];
  }

  function canUseCost(db) {
    if (typeof ppCanAccessFinance === 'function' && !ppCanAccessFinance()) return false;
    const hasRates = typeof hasAnyDayRates === 'function' && hasAnyDayRates(db);
    const hasExt = getExternalCostsList(db).some((c) => Number(c && c.amount) > 0);
    return hasRates || hasExt;
  }

  /* Weeks (YYYY-Www) of each project's life: every week from its first to its last allocated week (any department),
   * including shutdown / holiday weeks that carry no allocation. Used to spread project-wide consultant costs
   * pro-rata (same rule as Spending Split by Period). */
  function getProjectActiveWeeks(db) {
    const byProj = new Map();
    const allocs = (db && db.allocations) || {};
    Object.keys(allocs).forEach((key) => {
      if (!(Number(allocs[key]) > 0.0001)) return;
      const parts = key.split('::');
      if (parts.length < 3) return;
      const projId = parts[1];
      const wk = String(parts[2] || '').toUpperCase();
      if (!WEEK_RE.test(wk)) return;
      if (!byProj.has(projId)) byProj.set(projId, new Set());
      byProj.get(projId).add(wk);
    });
    const out = new Map();
    byProj.forEach((set, projId) => {
      const sorted = [...set].sort();
      const span = sorted.length > 1 ? expandWeekRange(sorted[0], sorted[sorted.length - 1]) : sorted;
      out.set(projId, span.length ? span : sorted);
    });
    return out;
  }

  /* Share of a project-wide external cost (no period) that falls in period pk; 0 for costs that carry a period. */
  function projectWideCostForPeriod(cost, pk, timeUnit, weeksByProj, periods) {
    if (String((cost && cost.period) || '').trim()) return 0;
    const amt = Number(cost && cost.amount) || 0;
    if (amt <= 0) return 0;
    const weeks = (weeksByProj && weeksByProj.get(cost && cost.projectId)) || [];
    if (!weeks.length) {
      return Array.isArray(periods) && periods.length > 0 ? amt / periods.length : 0;
    }
    const perWeek = amt / weeks.length;
    if (timeUnit === 'week') {
      return weeks.includes(String(pk).toUpperCase()) ? perWeek : 0;
    }
    if (typeof getWeekOwningMonth !== 'function') return 0;
    let count = 0;
    weeks.forEach((wk) => { if (getWeekOwningMonth(wk) === pk) count++; });
    return perWeek * count;
  }

  /* Same project scope as active plan analytics:
   * non-FTE excluded, archived excluded unless explicitly selected, tentative only when Include Tentative is on or selected. */
  function getScopedProjects(db) {
    const filterProj = (typeof ui !== 'undefined' && ui && ui.filterProj) ? ui.filterProj : 'all';
    const includeTentative = Boolean(typeof ui !== 'undefined' && ui && ui.includeTentative);
    return (db.projects || []).filter((p) => {
      if (!p) return false;
      if (typeof isNonFteProject === 'function' && isNonFteProject(p)) return false;
      if (p.archived && filterProj !== p.id) return false;
      if (filterProj !== 'all' && p.id !== filterProj) return false;
      if (p.tentative && !includeTentative && filterProj !== p.id) return false;
      return true;
    });
  }

  function getScopedDepartments(db) {
    return (db.departments || []).filter((d) => !ui || ui.filterDept === 'all' || d.id === ui.filterDept);
  }

  function computeItems(db, periods, visibleDepts, visibleProjs, groupByOverride, metricOverride) {
    const activeGroup = groupByOverride || state.groupBy;
    const activeMetric = metricOverride || state.metric;
    const useCost = activeMetric === 'cost' && canUseCost(db);
    const dpw = Number(db?.settings?.daysPerWeek) || 5;
    const rateByDept = new Map(visibleDepts.map((d) => [
      d.id,
      typeof getEffectiveDeptDayRate === 'function'
        ? getEffectiveDeptDayRate(d, db)
        : ((Number(d.dayRate) || 0) || (Number(db?.settings?.defaultDayRate) || 0)),
    ]));
    const firstPk = Array.isArray(periods) && periods.length ? String(periods[0] || '') : '';
    const timeUnit = MONTH_RE.test(firstPk)
      ? 'month'
      : (WEEK_RE.test(firstPk) ? 'week' : (typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : ((typeof ui !== 'undefined' && ui && ui.timeUnit) ? ui.timeUnit : 'week')));
    const curPeriodKey = timeUnit === 'month'
      ? (typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : '')
      : (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '');
    const visibleProjIds = new Set(visibleProjs.map((p) => p.id));
    const projById = new Map(visibleProjs.map((p) => [p.id, p]));
    const extCosts = useCost
      ? getExternalCostsList(db).filter((c) => c && visibleProjIds.has(c.projectId) && Number(c.amount) > 0)
      : [];
    const weeksByProj = (useCost && activeGroup === 'periods') ? getProjectActiveWeeks(db) : null;

    function cellVal(deptId, projId, pk) {
      if (typeof getAllocationForPeriod !== 'function') return 0;
      const alloc = getAllocationForPeriod(deptId, projId, pk, timeUnit, db.allocations);
      const fte = alloc ? (Number(alloc.avgFte) || 0) : 0;
      if (fte <= 0) return 0;
      if (useCost) {
        const rate = rateByDept.get(deptId) || 0;
        if (rate <= 0) return 0;
        const days = typeof fteToDisplayValue === 'function'
          ? fteToDisplayValue(fte, pk, timeUnit, 'days')
          : fte * dpw;
        return days * rate;
      }
      return typeof fteToDisplayValue === 'function'
        ? fteToDisplayValue(fte, pk, timeUnit)
        : fte;
    }

    const raw = [];
    if (activeGroup === 'projects') {
      visibleProjs.forEach((p) => {
        let internalVal = 0;
        let externalVal = 0;
        visibleDepts.forEach((d) => {
          periods.forEach((pk) => { internalVal += cellVal(d.id, p.id, pk); });
        });
        if (useCost) {
          extCosts.forEach((c) => {
            if (c.projectId !== p.id) return;
            const hasPeriod = Boolean(String(c.period || '').trim());
            if (!hasPeriod) {
              externalVal += Number(c.amount) || 0;
            } else {
              periods.forEach((pk) => { externalVal += matchExternalCostForPeriod(c, pk, timeUnit); });
            }
          });
        }
        const val = internalVal + externalVal;
        if (val > 0.005) {
          raw.push({
            id: p.id,
            code: p.code || p.name || p.id,
            name: p.name || p.id,
            color: p.color || '#6366f1',
            internalVal,
            externalVal,
            val,
          });
        }
      });
    } else if (activeGroup === 'departments') {
      visibleDepts.forEach((d) => {
        let internalVal = 0;
        visibleProjs.forEach((p) => {
          periods.forEach((pk) => { internalVal += cellVal(d.id, p.id, pk); });
        });
        if (internalVal > 0.005) {
          raw.push({
            id: d.id,
            code: d.code || d.name || d.id,
            name: d.name || d.id,
            color: d.color || '#6366f1',
            internalVal,
            externalVal: 0,
            val: internalVal,
          });
        }
      });
      if (useCost) {
        const extGrouped = new Map();
        extCosts.forEach((c) => {
          const hasPeriod = Boolean(String(c.period || '').trim());
          let amt = 0;
          if (!hasPeriod) {
            amt = Number(c.amount) || 0;
          } else {
            periods.forEach((pk) => { amt += matchExternalCostForPeriod(c, pk, timeUnit); });
          }
          if (amt <= 0.005) return;
          const proj = projById.get(c.projectId);
          const projCode = (proj && (proj.code || proj.name)) || c.projectId;
          const lbl = String(c.label || 'External Consultant').trim();
          const key = `${c.projectId}::${lbl.toLowerCase()}`;
          if (!extGrouped.has(key)) {
            extGrouped.set(key, {
              id: `ext_${c.id}`,
              code: `EXT:${projCode}`,
              name: `${lbl} (${projCode})`,
              color: '#0ea5e9',
              internalVal: 0,
              externalVal: 0,
              val: 0,
              isExternal: true,
            });
          }
          const rec = extGrouped.get(key);
          rec.externalVal += amt;
          rec.val += amt;
        });
        extGrouped.forEach((entry) => raw.push(entry));
      }
    } else {
      periods.forEach((pk) => {
        let internalVal = 0;
        let externalVal = 0;
        visibleDepts.forEach((d) => {
          visibleProjs.forEach((p) => { internalVal += cellVal(d.id, p.id, pk); });
        });
        if (useCost) {
          extCosts.forEach((c) => {
            externalVal += matchExternalCostForPeriod(c, pk, timeUnit)
              + projectWideCostForPeriod(c, pk, timeUnit, weeksByProj, periods);
          });
        }
        const val = internalVal + externalVal;
        const hdr = typeof formatPeriodHeader === 'function' ? formatPeriodHeader(pk, timeUnit) : { title: pk, shortTitle: pk };
        raw.push({
          id: pk,
          code: hdr.shortTitle || hdr.title || pk,
          name: hdr.title || pk,
          color: pk === curPeriodKey && typeof getWorkspaceAccentPalette === 'function' ? getWorkspaceAccentPalette().primary : '#64748b',
          internalVal,
          externalVal,
          val,
          isCurrentPeriod: Boolean(curPeriodKey && pk === curPeriodKey),
        });
      });
    }

    raw.sort((a, b) => b.val - a.val);
    const total = raw.reduce((acc, r) => acc + r.val, 0);
    let running = 0;
    let vitalCount = 0;
    let vitalPct = 0;
    let rows = raw.map((r, idx) => {
      const share = total > 0 ? (r.val / total) * 100 : 0;
      const prevCum = total > 0 ? (running / total) * 100 : 0;
      running += r.val;
      const cum = total > 0 ? (running / total) * 100 : 0;
      const isVital = total > 0 && (idx === 0 || prevCum < 80);
      if (isVital) {
        vitalCount++;
        vitalPct = Math.round(cum);
      }
      return { ...r, rank: idx + 1, share, cum, isVital };
    });

    // In Periods grouping, order chronologically left-to-right so current week sits in the middle
    if (activeGroup === 'periods') {
      const orderIdx = new Map(periods.map((pk, i) => [pk, i]));
      rows = rows.slice().sort((a, b) => (orderIdx.get(a.id) ?? 0) - (orderIdx.get(b.id) ?? 0));
      let chronoRun = 0;
      rows = rows.map((r) => {
        chronoRun += r.val;
        const chronoCum = total > 0 ? (chronoRun / total) * 100 : 0;
        return { ...r, cum: chronoCum };
      });
    }

    return { rows, total, vitalCount, vitalPct, useCost, groupBy: activeGroup, timeUnit };
  }

  function formatMetric(val, useCost, db) {
    if (useCost) {
      return typeof formatCurrency === 'function' ? formatCurrency(Math.round(val), db) : String(Math.round(val));
    }
    return typeof formatValue === 'function' ? formatValue(val) : (Math.round(val * 10) / 10).toString();
  }

  function getReferenceChartDims() {
    const refSvg = document.querySelector('#healthSvgChart svg');
    if (refSvg) {
      const vb = String(refSvg.getAttribute('viewBox') || '').trim().split(/\s+/);
      if (vb.length === 4) {
        const w = Number(vb[2]);
        const h = Number(vb[3]);
        if (Number.isFinite(w) && w >= 520 && Number.isFinite(h) && h >= 180) {
          return { width: w, height: h };
        }
      }
    }
    return { width: 720, height: 240 };
  }

  function buildParetoChartHtml(rows, total, useCost, db) {
    if (!rows.length || !(total > 0)) return '';
    const isPeriods = state.groupBy === 'periods';
    const displayRows = isPeriods ? rows : rows.slice(0, 12);
    const dark = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode);
    const accent = typeof getWorkspaceAccentPalette === 'function'
      ? getWorkspaceAccentPalette()
      : { primary: '#4f46e5', primaryLight: '#6366f1', primaryDark: '#4338ca', rgb: [79, 70, 229] };
    const maxVal = Math.max(1, ...displayRows.map((r) => Number(r.val) || 0)) * 1.15;
    const pctOfMax = (v) => Math.max(0, Math.min(100, (v / maxVal) * 100));
    const lineCol = '#f59e0b';
    const extCol = '#0ea5e9'; // sky-500 matching Spending Split by Period
    const groupLbl = state.groupBy === 'departments' ? 'departments and consultants' : state.groupBy;
    const minWStyle = displayRows.length > 6 ? ` style="min-width:${displayRows.length * 58}px"` : '';
    const gridColsStyle = `grid-template-columns:repeat(${displayRows.length},minmax(0,1fr));`;

    let leftTicks = '';
    let rightTicks = '';
    let gridLines = '';
    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const pct = i * 25;
      const topPct = 100 - pct;
      const leftLbl = useCost
        ? formatMetric(val, true, db)
        : (typeof formatValue === 'function' ? formatValue(val, ui && ui.manpowerUnit, false) : Math.round(val));
      leftTicks += `<span style="top:${topPct}%">${esc(leftLbl)}</span>`;
      rightTicks += `<span style="top:${topPct}%">${pct}%</span>`;
      if (i > 0) gridLines += `<div class="pp-hc-gridline" style="top:${topPct}%"></div>`;
    }
    gridLines += `<div class="pp-hc-gridline is-ref" style="top:20%"><span class="pp-hc-ref-badge">80%</span></div>`;

    const pts = [];
    const dotsHtml = [];
    const colsHtml = displayRows.map((r, idx) => {
      const totalH = Math.max(1.5, pctOfMax(r.val));
      const extVal = useCost ? (Number(r.externalVal) || 0) : 0;
      const intVal = Math.max(0, r.val - extVal);
      const intH = r.val > 0 ? (intVal / r.val) * totalH : 0;
      const extH = r.val > 0 ? (extVal / r.val) * totalH : 0;
      const isCur = Boolean(isPeriods && r.isCurrentPeriod);
      const intFill = isPeriods
        ? (isCur ? accent.primary : (r.isVital ? (dark ? '#64748b' : '#94a3b8') : (dark ? '#475569' : '#cbd5e1')))
        : (r.isVital ? accent.primary : (dark ? '#475569' : '#cbd5e1'));
      const axisLblRaw = String(r.code || r.name || '');
      const curTag = isCur ? ' (Current)' : '';
      const splitTip = extVal > 0.005
        ? ` [Internal ${formatMetric(intVal, true, db)}, Consultants ${formatMetric(extVal, true, db)}]`
        : '';
      const tip = `[${axisLblRaw}] ${r.name}${curTag}: ${formatMetric(r.val, useCost, db)}${splitTip} (${Math.round(r.share)}% share, ${Math.round(r.cum)}% cumulative)`;
      const cxPct = ((idx + 0.5) / displayRows.length) * 100;
      const cumPct = Math.max(0, Math.min(100, Number(r.cum) || 0));
      pts.push(`${(cxPct * 10).toFixed(1)},${(100 - cumPct).toFixed(2)}`);
      dotsHtml.push(`<span class="pp-hc-dot is-interactive" title="${esc(tip)}" style="left:${cxPct.toFixed(2)}%;bottom:${cumPct.toFixed(2)}%;border-color:${lineCol};"></span>`);

      const extSeg = extH > 0.3
        ? `<div class="pp-hc-bar-seg" style="height:${extH.toFixed(2)}%;background:${extCol};border-radius:4px 4px 0 0;opacity:.94;"></div>`
        : '';
      const intSeg = intH > 0.1
        ? `<div class="pp-hc-bar-seg" style="height:${intH.toFixed(2)}%;background:${intFill};border-radius:${extH > 0.3 ? '0' : '4px 4px 0 0'};opacity:${isCur ? '.98' : '.90'};"></div>`
        : '';
      return `
        <div class="pp-hc-col${isCur ? ' is-current-period' : ''}" title="${esc(tip)}">
          <span class="pp-hc-bar-stack">${extSeg}${intSeg}</span>
        </div>`;
    }).join('');

    const polySvg = `<svg class="pp-hc-line-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${lineCol}" stroke-width="2" stroke-dasharray="6,4" vector-effect="non-scaling-stroke" points="${pts.join(' ')}" /></svg>`;
    const xAxisHtml = displayRows.map((r) => {
      const axisLblRaw = String(r.code || r.name || '');
      const axisLbl = axisLblRaw.length > 14 ? `${axisLblRaw.slice(0, 13)}\u2026` : axisLblRaw;
      const isCur = Boolean(isPeriods && r.isCurrentPeriod);
      return isCur
        ? `<span class="pp-hc-xlbl is-current-period" title="${esc(r.name || axisLblRaw)} (Current)">${esc(axisLbl)}<span class="pp-hc-now-pill">Now</span></span>`
        : `<span class="pp-hc-xlbl" title="${esc(r.name || axisLblRaw)}">${esc(axisLbl)}</span>`;
    }).join('');

    const wideCls = useCost ? ' is-wide' : '';
    return `
      <div class="pp-hc-surface" role="region" aria-label="Pareto chart of ${esc(groupLbl)} by ${useCost ? 'planned cost' : 'allocation effort'}">
        <div class="pp-hc-chart"${minWStyle}>
          <div class="pp-hc-plot-row">
            <div class="pp-hc-yaxis${wideCls}" aria-hidden="true">${leftTicks}</div>
            <div class="pp-hc-plot" style="${gridColsStyle}">
              ${gridLines}
              ${colsHtml}
              ${polySvg}
              ${dotsHtml.join('')}
            </div>
            <div class="pp-hc-yaxis-r" aria-hidden="true">${rightTicks}</div>
          </div>
          <div class="pp-hc-xaxis${wideCls} has-right" style="${gridColsStyle}">${xAxisHtml}</div>
        </div>
      </div>`;
  }

  function buildExplanatoryNotes(rows, total, vitalCount, vitalPct, useCost, db) {
    const groupNoun = state.groupBy === 'projects'
      ? 'projects'
      : state.groupBy === 'departments'
        ? 'departments and consultants'
        : 'periods';
    const metricNoun = useCost ? 'planned cost' : 'allocation effort';
    const summaryLine = rows.length
      ? `In this scope, the top ${vitalCount} of ${rows.length} ${groupNoun} drive ${vitalPct}% of total ${metricNoun} (${formatMetric(total, useCost, db)}).${rows.length > 12 ? ` The chart displays the top 12 contributors; all ${rows.length} entries are listed in the breakdown table.` : ''}`
      : 'No active allocations or costs match the current filters. Adjust the horizon or department/project filters to inspect Pareto drivers.';

    const costNote = useCost
      ? '<p class="text-[11px] text-slate-500 leading-relaxed">Planned Cost combines internal department day-rate allocations (indigo) with external consultant costs (sky-blue) across the active horizon, matching Spending Split by Period.</p>'
      : '<p class="text-[11px] text-slate-500 leading-relaxed">Switch to Planned Cost (when day rates or consultant costs are configured) to compare financial concentration against effort distribution.</p>';

    return `
      <aside class="pp-hp-explainer space-y-2.5 text-[11px] text-slate-600" aria-label="How to read this Pareto analysis">
        <div class="space-y-1">
          <p class="font-bold text-slate-800">Reading Guide &amp; Scope Insight</p>
          <p class="leading-relaxed">${esc(summaryLine)}</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-slate-200/70">
          <div class="flex items-start gap-2">
            <span class="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0 mt-1" aria-hidden="true"></span>
            <p class="leading-snug"><strong class="text-slate-800">Internal (Vital 80%):</strong> Primary internal drivers accounting for the bulk of ${metricNoun}. Sky-blue segments highlight external consultants.</p>
          </div>
          <div class="flex items-start gap-2">
            <span class="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0 mt-1" aria-hidden="true"></span>
            <p class="leading-snug"><strong class="text-slate-800">Cumulative Curve:</strong> Tracks the running percentage from largest to smallest against the right-hand axis.</p>
          </div>
          <div class="flex items-start gap-2">
            <span class="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 mt-1" aria-hidden="true"></span>
            <p class="leading-snug"><strong class="text-slate-800">80% Threshold:</strong> Separates vital drivers from the slate tail. Hover any bar or point for full names and figures.</p>
          </div>
        </div>
        ${costNote}
      </aside>`;
  }

  /* Cheap fingerprint of everything the Pareto card depends on. Used to decide whether a refresh is needed. */
  function paretoInputSignature() {
    if (typeof getActiveDB !== 'function') return '';
    const db = getActiveDB();
    if (!db) return '';
    const u = (typeof ui !== 'undefined' && ui) ? ui : {};
    let allocN = 0;
    let allocSum = 0;
    const allocs = db.allocations || {};
    Object.keys(allocs).forEach((k) => { allocN++; allocSum += Number(allocs[k]) || 0; });
    const ext = JSON.stringify(getExternalCostsList(db).map((c) => [c && c.id, c && c.projectId, c && c.label, c && c.period, c && c.amount]));
    const projs = (db.projects || []).map((p) => `${p && p.id}:${p && p.tentative ? 1 : 0}:${p && p.archived ? 1 : 0}:${p && p.nonFte ? 1 : 0}`).join(',');
    const rates = (db.departments || []).map((d) => `${d && d.id}:${(d && d.dayRate) || 0}`).join(',');
    const periods = typeof getHealthVisiblePeriods === 'function'
      ? getHealthVisiblePeriods().join(',')
      : (typeof getVisiblePeriods === 'function' ? getVisiblePeriods().join(',') : '');
    const hUnit = typeof getHealthTimeUnit === 'function' ? getHealthTimeUnit() : u.timeUnit;
    return [ext, projs, rates, allocN, allocSum.toFixed(4), periods, u.filterProj, u.filterDept, hUnit, u.includeTentative, u.accentTheme || 'teal', state.groupBy, state.metric].join('|');
  }

  function renderHealthPareto() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (typeof getActiveDB !== 'function' || (typeof getHealthVisiblePeriods !== 'function' && typeof getVisiblePeriods !== 'function')) return;
    const mountHost = document.getElementById('healthMountPareto');
    const anchor = document.getElementById('healthCapacityHeatmap');
    const anchorCard = anchor ? (anchor.closest('div.bg-white, section') || anchor.parentElement) : null;
    if (!mountHost && (!anchorCard || !anchorCard.parentElement)) return;

    const hasFinance = typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance();
    const hidePareto = !hasFinance || (typeof ui !== 'undefined' && ui.healthSubTab && ui.healthSubTab !== 'budget');
    const paretoCls = 'grid grid-cols-1 lg:grid-cols-3 gap-4 items-start' + (hidePareto ? ' hidden' : '');
    let card = document.getElementById('ppHealthParetoCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'ppHealthParetoCard';
      card.className = paretoCls;
      if (mountHost) mountHost.appendChild(card);
      else anchorCard.insertAdjacentElement('afterend', card);
    } else {
      card.className = paretoCls;
      if (mountHost && card.parentElement !== mountHost) mountHost.appendChild(card);
    }

    const db = getActiveDB();
    const periods = typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : getVisiblePeriods();
    const visibleDepts = getScopedDepartments(db);
    const visibleProjs = getScopedProjects(db);

    const costAllowed = canUseCost(db);
    if (state.metric === 'cost' && !costAllowed) state.metric = 'effort';

    const { rows, total, vitalCount, vitalPct, useCost } = computeItems(db, periods, visibleDepts, visibleProjs);

    const groupChips = [
      ['projects', 'Projects'],
      ['departments', 'Departments & Consultants'],
      ['periods', 'Periods'],
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.groupBy === k ? 'is-active' : ''}" data-hp-group="${k}">${lbl}</button>`).join('');

    const metricChips = [
      ['effort', 'Allocation'],
      ...(costAllowed ? [['cost', 'Planned Cost']] : []),
    ].map(([k, lbl]) => `<button type="button" class="pp-hp-chip ${state.metric === k ? 'is-active' : ''}" data-hp-metric="${k}">${lbl}</button>`).join('');

    const colHeader = state.groupBy === 'projects' ? 'Project' : state.groupBy === 'departments' ? 'Department / Consultant' : 'Period';
    const hasExtInChart = useCost && rows.some((r) => (Number(r.externalVal) || 0) > 0.005);
    const legendHtml = hasExtInChart
      ? `<span class="inline-flex items-center gap-3 text-[10px] font-semibold text-slate-500">
           <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-indigo-500" aria-hidden="true"></span>Internal</span>
           <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-sky-500" aria-hidden="true"></span>Consultants</span>
         </span>`
      : '';

    const accent = typeof getWorkspaceAccentPalette === 'function'
      ? getWorkspaceAccentPalette()
      : { softBg: 'rgba(79, 70, 229, 0.12)' };
    const tableRowsHtml = rows.map((r) => {
      const sortAttr = state.groupBy === 'periods' ? ` data-sort-value="${esc(r.id)}"` : '';
      const pill = r.code
        ? `<span class="pp-hp-code-pill" style="${codePillStyle(r.color)}">${esc(r.code)}</span>`
        : '';
      const isCurRow = Boolean(state.groupBy === 'periods' && r.isCurrentPeriod);
      const nowBadge = isCurRow ? `<span class="pp-hc-now-pill">Now</span>` : '';
      const extBadge = useCost && r.externalVal > 0.005 && !r.isExternal
        ? `<div class="text-[10px] font-semibold text-sky-600 tabular-nums">incl. ${esc(formatMetric(r.externalVal, true, db))} ext.</div>`
        : '';
      const rowStyle = isCurRow ? ` style="background:${accent.softBg}"` : '';
      return `
        <tr class="border-b border-slate-100 hover:bg-slate-50/70"${rowStyle}>
          <td class="px-2.5 py-1.5 text-slate-800 font-medium"${sortAttr}>${pill}<span>${esc(r.name)}</span>${nowBadge}</td>
          <td class="px-2.5 py-1.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap" data-sort-value="${r.val}">
            <div>${esc(formatMetric(r.val, useCost, db))}</div>${extBadge}
          </td>
          <td class="px-2.5 py-1.5 text-right text-slate-600 tabular-nums whitespace-nowrap" data-sort-value="${r.share}">${Math.round(r.share)}%</td>
          <td class="px-2.5 py-1.5 text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap" data-sort-value="${r.cum}">${Math.round(r.cum)}%</td>
          <td class="px-2.5 py-1.5 text-center whitespace-nowrap">
            <span class="${r.isVital ? 'pp-hp-badge-vital' : 'pp-hp-badge-tail'}">${r.isVital ? 'Vital 80%' : 'Tail'}</span>
          </td>
        </tr>`;
    }).join('');

    const subtitleTxt = state.groupBy === 'periods'
      ? 'Chronological view with the current period highlighted and running cumulative percentage.'
      : 'Top contributors ranked largest to smallest with cumulative percentage curve.';

    card.innerHTML = `
      <div data-pp-pareto-chart-frame class="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col gap-3 min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-bold text-slate-900">Pareto Analysis (80/20 Drivers)</h3>
            <p class="text-[11px] text-slate-500">${subtitleTxt}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${legendHtml}
            <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto grouping">${groupChips}</div>
            <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Pareto metric">${metricChips}</div>
          </div>
        </div>
        <div class="overflow-x-auto">
          ${rows.length && total > 0 ? buildParetoChartHtml(rows, total, useCost, db) : '<p class="text-xs text-slate-400 py-8 text-center">No active data in the selected horizon.</p>'}
        </div>
        ${buildExplanatoryNotes(rows, total, vitalCount, vitalPct, useCost, db)}
      </div>
      <div data-pp-pareto-breakdown-frame class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col gap-2 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-bold text-slate-900">Pareto Breakdown</h3>
          <span class="text-[11px] font-semibold text-slate-500 tabular-nums">${rows.length} items</span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-xs">
            <caption class="sr-only">Pareto breakdown of ${esc(colHeader)}</caption>
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th scope="col" class="px-2.5 py-2 text-left">${esc(colHeader)}</th>
                <th scope="col" class="px-2.5 py-2 text-right">${useCost ? 'Cost' : 'Effort'}</th>
                <th scope="col" class="px-2.5 py-2 text-right">Share</th>
                <th scope="col" class="px-2.5 py-2 text-right">Cum %</th>
                <th scope="col" class="px-2.5 py-2 text-center">Tier</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml || '<tr><td colspan="5" class="px-3 py-6 text-center text-slate-400">No items to display.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    card.querySelectorAll('[data-hp-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-hp-group');
        if (g && g !== state.groupBy) {
          state.groupBy = g;
          renderHealthPareto();
        }
      });
    });
    card.querySelectorAll('[data-hp-metric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.getAttribute('data-hp-metric');
        if (m && m !== state.metric) {
          state.metric = m;
          renderHealthPareto();
        }
      });
    });

    if (globalThis.ppTableSort && typeof globalThis.ppTableSort.enhanceHealthAndEvolution === 'function') {
      globalThis.ppTableSort.enhanceHealthAndEvolution(card);
    }

    _lastParetoSig = paretoInputSignature();
  }

  /* Re-render the Pareto card as soon as its inputs change (e.g. a consultancy is removed, edited or added). */
  function scheduleParetoRefresh() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    if (_paretoRefreshTimer) return;
    _paretoRefreshTimer = setTimeout(() => {
      _paretoRefreshTimer = null;
      try {
        if (!document.getElementById('ppHealthParetoCard')) return;
        if (paretoInputSignature() !== _lastParetoSig) renderHealthPareto();
      } catch (_e) {}
    }, 0);
  }

  function wireParetoAutoRefresh() {
    if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function' && !globalThis.__ppParetoHookWired) {
      globalThis.__ppParetoHookWired = true;
      globalThis.ppHooks.on('beforeSave', scheduleParetoRefresh);
    }
    if (typeof MutationObserver === 'undefined' || document.__ppParetoObs) return;
    const target = document.getElementById('tab-health') || document.body;
    if (!target) return;
    document.__ppParetoObs = new MutationObserver(scheduleParetoRefresh);
    document.__ppParetoObs.observe(target, { childList: true, subtree: true });
  }

  globalThis.ppGetHealthParetoData = function ppGetHealthParetoData(db, periods, groupByOverride, metricOverride) {
    const safeDb = db || (typeof getActiveDB === 'function' ? getActiveDB() : null);
    const safePeriods = Array.isArray(periods) && periods.length
      ? periods
      : (typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : (typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : []));
    if (!safeDb || !safePeriods.length) return null;
    const visibleDepts = getScopedDepartments(safeDb);
    const visibleProjs = getScopedProjects(safeDb);
    const grp = groupByOverride || state.groupBy;
    const met = metricOverride || state.metric;
    const res = computeItems(safeDb, safePeriods, visibleDepts, visibleProjs, grp, met);
    return {
      ...res,
      groupBy: grp,
      totalFormatted: formatMetric(res.total, res.useCost, safeDb),
      rows: res.rows.map((r) => ({
        ...r,
        valFormatted: formatMetric(r.val, res.useCost, safeDb),
        extFormatted: formatMetric(r.externalVal || 0, true, safeDb),
      })),
    };
  };

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try { renderHealthPareto(); } catch (_e) {}
      try { wireParetoAutoRefresh(); } catch (_e) {}
      return res;
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireParetoAutoRefresh);
  } else {
    wireParetoAutoRefresh();
  }

  globalThis.ppRenderHealthPareto = renderHealthPareto;
})();

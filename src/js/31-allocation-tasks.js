/* ============================================================================
 * 31. WEEKLY ALLOCATION TASKS, AUTOMATIC ROLLOVER & SAY-DO EXECUTION TRACKING
 * ============================================================================
 * Adds checkable weekly deliverables beside notes on each Department × Project
 * allocation cell (including Admin Non-FTE cells).
 *
 * Automatic Rollover:
 * - Every unchecked, non-dropped task whose currentWeek < todayWeek automatically
 *   rolls forward into todayWeek, incrementing rollCount by the number of weeks
 *   elapsed (deterministic & idempotent across clients — zero sync storms).
 * - Completed (done) or Dropped tasks stay frozen on their week with their exact
 *   rollCount for accurate weekly Say-Do history and auditability.
 * ============================================================================ */
(function ppAllocationTasksModule() {
  const ISO_WEEK_RE = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;
  let modalTaskContextKey = '';
  let modalTaskSelectMode = false;
  let modalSelectedTaskIds = new Set();
  const healthTasksState = {
    view: 'all',
    owner: 'all',
    status: 'all',
    search: '',
  };
  const healthSessionCheckedTaskIds = new Set();
  let lastHealthWidgetCtx = null;
  let mobileSayDoExpanded = false;
  let healthMobToolsOpen = false;

  function injectTaskStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('ppAllocTaskStyles')) return;
    const style = document.createElement('style');
    style.id = 'ppAllocTaskStyles';
    style.textContent = `
      .pp-cell-tasks { margin-top: .32rem; padding: .3rem .4rem; border-radius: .5rem; font-size: 11px; line-height: 1.3; user-select: text; }
      .pp-cell-tasks.pp-tasks-sz-sm { margin-top: .25rem; padding: .28rem .45rem; font-size: .75rem; line-height: 1.375; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-list { gap: .2rem; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-cb { width: 13px; height: 13px; margin-top: 2px; }
      .pp-cell-tasks.pp-tasks-sz-sm .pp-task-hdr { font-size: 10px; }
      .pp-cell-tasks.pp-tasks-sz-md { margin-top: .375rem; padding: .375rem .625rem; font-size: .875rem; line-height: 1.5; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-list { gap: .3rem; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-cb { width: 15px; height: 15px; margin-top: 3px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-hdr { font-size: 11px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-missed-icon { width: 15px; height: 15px; font-size: 13px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-roll,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-owner-pill,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-blocked-pill,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-missed-badge,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-wk-tag,
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-reason-line { font-size: 10.5px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-add-btn { font-size: 11px; }
      .pp-cell-tasks.pp-tasks-sz-md .pp-task-quick-input { font-size: 13px; }
      .pp-cell-tasks.pp-tasks-sz-lg { margin-top: .5rem; padding: .5rem .75rem; font-size: 1rem; line-height: 1.55; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-list { gap: .38rem; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-cb { width: 17px; height: 17px; margin-top: 3px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-hdr { font-size: 12px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-missed-icon { width: 17px; height: 17px; font-size: 14px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-roll,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-owner-pill,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-blocked-pill,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-missed-badge,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-wk-tag,
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-reason-line { font-size: 11.5px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-add-btn { font-size: 11.5px; }
      .pp-cell-tasks.pp-tasks-sz-lg .pp-task-quick-input { font-size: 14px; }
      .pp-cell-tasks-accent { background: #f8fafc; border: 1px solid #e2e8f0; color: #1e293b; }
      .pp-task-list { display: flex; flex-direction: column; gap: .22rem; }
      .pp-task-row { display: flex; align-items: flex-start; gap: .32rem; min-width: 0; }
      .pp-task-cb { width: 13px; height: 13px; margin-top: 2px; accent-color: #4f46e5; cursor: pointer; flex-shrink: 0; }
      .pp-task-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: .16rem; }
      .pp-task-txt { display: block; min-width: 0; overflow-wrap: break-word; word-break: normal; font-weight: 500; }
      .pp-task-txt.is-done { text-decoration: line-through; opacity: .80; }
      .pp-task-meta, .pp-task-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .22rem; min-width: 0; }
      .pp-task-txt.is-dropped { text-decoration: line-through; font-style: italic; opacity: .52; }
      .pp-task-row.is-missed-trace { opacity: .82; }
      .pp-task-missed-icon { display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; margin-top: 1px; font-size: 11px; font-weight: 800; color: #e11d48; flex-shrink: 0; line-height: 1; }
      .pp-task-txt.is-missed { font-style: italic; opacity: .78; }
      .pp-task-missed-badge { display: inline-flex; align-items: center; gap: .1rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9px; font-weight: 800; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #fff1f2; color: #be123c; border: 1px dashed #fda4af; }
      .pp-task-wk-tag { font-family: ui-monospace, monospace; font-size: 9.5px; font-weight: 700; opacity: .75; margin-right: .22rem; }
      .pp-task-roll { display: inline-flex; align-items: center; gap: .1rem; padding: 0 .3rem; border-radius: 9999px; font-size: 9.5px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.35; flex-shrink: 0; white-space: nowrap; }
      .pp-task-roll-1 { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
      .pp-task-roll-2 { background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; }
      .pp-task-roll-done { background: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; }
      .pp-task-add-btn, .pp-note-add-btn { display: inline-flex; align-items: center; gap: .18rem; padding: .1rem .34rem; border-radius: .35rem; font-size: 10px; font-weight: 700; cursor: pointer; opacity: .78; transition: opacity .12s, background .12s; }
      .pp-task-add-btn:hover, .pp-note-add-btn:hover { opacity: 1; }
      .pp-task-quick-wrap { display: flex; align-items: center; gap: .25rem; margin-top: .25rem; }
      .pp-task-quick-input { flex: 1 1 auto; min-width: 0; padding: .2rem .38rem; border-radius: .38rem; border: 1px solid #6366f1; background: #ffffff; color: #0f172a; font-size: 11px; outline: none; }
      .pp-task-quick-save { padding: .18rem .42rem; border-radius: .38rem; background: #4f46e5; color: #ffffff; font-size: 10px; font-weight: 700; cursor: pointer; flex-shrink: 0; }
      .pp-task-quick-save:hover { background: #4338ca; }
      .pp-note-quick-wrap { display: flex; flex-direction: column; gap: .25rem; margin-top: .28rem; }
      .pp-note-quick-ta { width: 100%; resize: vertical; min-height: 44px; line-height: 1.35; font-family: inherit; }
      .pp-note-quick-actions { display: flex; align-items: center; justify-content: flex-end; gap: .25rem; }
      .pp-task-pill-btn { cursor: pointer; transition: filter .12s, transform .1s, opacity .12s; }
      .pp-task-pill-btn:hover { filter: brightness(.95); }
      .pp-task-action-pill { display: inline-flex; align-items: center; gap: .12rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9.5px; font-weight: 700; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: rgba(248, 250, 252, .92); color: #475569; border: 1px solid #cbd5e1; cursor: pointer; transition: opacity .12s, background .12s, color .12s, border-color .12s; }
      .pp-task-action-pill:hover { background: #eef2ff; color: #3730a3; border-color: #a5b4fc; }
      .pp-task-remove-pill:hover { background: #fff1f2; color: #be123c; border-color: #fda4af; }
      .pp-task-row.is-pair-hover { background: rgba(99, 102, 241, .10); border-radius: .35rem; outline: 1px dashed rgba(99, 102, 241, .45); }
      .pp-task-pill-subtle { opacity: .68; }
      .pp-task-row:hover .pp-task-pill-subtle, .pp-task-pill-subtle:hover, .pp-task-pill-subtle:focus-visible { opacity: 1; }
      .pp-task-inline-select { font-size: 10px; font-weight: 700; padding: 0 .25rem; border-radius: .35rem; border: 1px solid #6366f1; background: #ffffff; color: #0f172a; max-width: 150px; outline: none; }
      .pp-task-blocker-line { display: block; font-size: 9.5px; line-height: 1.25; color: #be123c; opacity: .92; margin-top: 1px; background: transparent; border: 0; padding: 0; cursor: pointer; text-align: left; }
      .pp-task-blocker-line:hover { text-decoration: underline; opacity: 1; }
      .pp-saydo-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .5rem .85rem; margin-bottom: .6rem; border-radius: .85rem; border: 1px solid #e2e8f0; background: #ffffff; font-size: 11.5px; }
      .pp-saydo-pill { display: inline-flex; align-items: center; gap: .25rem; padding: .18rem .52rem; border-radius: 9999px; font-size: 10.5px; font-weight: 700; border: 1px solid transparent; }
      .pp-saydo-filter { cursor: pointer; background: #f8fafc; color: #475569; border-color: #cbd5e1; transition: all .12s; }
      .pp-saydo-filter:hover { background: #eef2ff; color: #3730a3; border-color: #a5b4fc; }
      .pp-saydo-filter.is-active { background: #4f46e5; color: #ffffff; border-color: #4f46e5; }
      .pp-task-owner-pill { display: inline-flex; align-items: center; gap: .12rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9.5px; font-weight: 700; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
      .pp-task-blocked-pill { display: inline-flex; align-items: center; gap: .12rem; padding: 0 .32rem; border-radius: 9999px; font-size: 9.5px; font-weight: 800; line-height: 1.35; flex-shrink: 0; white-space: nowrap; background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; }
      .pp-task-reason-line { display: block; font-size: 9.5px; line-height: 1.25; color: #b45309; opacity: .92; margin-top: 1px; background: transparent; border: 0; padding: 0; cursor: pointer; text-align: left; }
      .pp-task-reason-line:hover { text-decoration: underline; opacity: 1; }
      html.dark .pp-cell-tasks-accent, body.dark .pp-cell-tasks-accent { background: rgba(15, 23, 42, .65); border-color: #334155; color: #e2e8f0; }
      html.dark .pp-task-quick-input, body.dark .pp-task-quick-input { background: #0f172a; color: #f8fafc; border-color: #818cf8; }
      html.dark .pp-task-roll-1, body.dark .pp-task-roll-1 { background: rgba(217, 119, 6, .28); color: #fde68a; border-color: #d97706; }
      html.dark .pp-task-roll-2, body.dark .pp-task-roll-2 { background: rgba(225, 29, 72, .28); color: #fda4af; border-color: #e11d48; }
      html.dark .pp-task-roll-done, body.dark .pp-task-roll-done { background: #334155; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-task-missed-icon, body.dark .pp-task-missed-icon { color: #fb7185; }
      html.dark .pp-task-missed-badge, body.dark .pp-task-missed-badge { background: rgba(190, 18, 60, .25); color: #fda4af; border-color: #f43f5e; }
      html.dark .pp-saydo-bar, body.dark .pp-saydo-bar { background: #0f172a; border-color: #334155; color: #e2e8f0; }
      html.dark .pp-saydo-filter, body.dark .pp-saydo-filter { background: #1e293b; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-saydo-filter:hover, body.dark .pp-saydo-filter:hover { background: #334155; color: #ffffff; }
      html.dark .pp-saydo-filter.is-active, body.dark .pp-saydo-filter.is-active { background: #4f46e5; color: #ffffff; border-color: #6366f1; }
      html.dark .pp-task-owner-pill, body.dark .pp-task-owner-pill { background: #1e293b; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-task-action-pill, body.dark .pp-task-action-pill { background: #1e293b; color: #cbd5e1; border-color: #475569; }
      html.dark .pp-task-action-pill:hover, body.dark .pp-task-action-pill:hover { background: #334155; color: #ffffff; border-color: #818cf8; }
      html.dark .pp-task-remove-pill:hover, body.dark .pp-task-remove-pill:hover { background: rgba(225, 29, 72, .28); color: #fda4af; border-color: #e11d48; }
      html.dark .pp-task-row.is-pair-hover, body.dark .pp-task-row.is-pair-hover { background: rgba(129, 140, 248, .18); outline-color: rgba(129, 140, 248, .55); }
      html.pp-accent-teal .pp-task-row.is-pair-hover { background: rgba(13, 148, 136, .10); outline-color: rgba(13, 148, 136, .48); }
      html.dark.pp-accent-teal .pp-task-row.is-pair-hover { background: rgba(45, 212, 191, .16); outline-color: rgba(45, 212, 191, .52); }
      html.dark .pp-task-inline-select, body.dark .pp-task-inline-select { background: #0f172a; color: #f8fafc; border-color: #818cf8; }
      html.dark .pp-task-blocker-line, body.dark .pp-task-blocker-line { color: #fda4af; }
      html.dark .pp-task-blocked-pill, body.dark .pp-task-blocked-pill { background: rgba(225, 29, 72, .28); color: #fda4af; border-color: #e11d48; }
      html.dark .pp-task-reason-line, body.dark .pp-task-reason-line { color: #fcd34d; }
      .pp-ht-chart-wrap { display: flex; flex-direction: column; flex: 1 1 auto; width: 100%; min-height: 225px; padding-top: 14px; }
      .pp-ht-plot-row { display: flex; align-items: stretch; flex: 1 1 auto; min-height: 175px; }
      .pp-ht-yaxis { position: relative; width: 34px; flex-shrink: 0; font-size: 10px; font-weight: 600; font-family: ui-monospace, monospace; color: #94a3b8; }
      .pp-ht-yaxis > span { position: absolute; right: 6px; transform: translateY(-50%); line-height: 1; }
      .pp-ht-plot { position: relative; flex: 1 1 auto; display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); border-bottom: 1.5px solid #cbd5e1; }
      .pp-ht-gridline { position: absolute; left: 0; right: 0; border-top: 1px solid #e2e8f0; pointer-events: none; }
      .pp-ht-gridline.is-target { border-top: 1.5px dashed rgba(16,185,129,.7); }
      .pp-ht-col { position: relative; display: flex; align-items: flex-end; justify-content: center; height: 100%; z-index: 2; }
      .pp-ht-col.pp-ht-trend-live { background: rgba(99,102,241,.07); border-left: 1px dashed rgba(99,102,241,.42); border-right: 1px dashed rgba(99,102,241,.26); border-top: 1px dashed rgba(99,102,241,.26); border-radius: .45rem .45rem 0 0; }
      .pp-ht-bar { width: 54%; max-width: 46px; min-width: 12px; border-radius: .3rem .3rem 0 0; position: relative; transition: height .18s ease; }
      .pp-ht-bar-pct { position: absolute; left: 50%; bottom: calc(100% + 5px); transform: translateX(-50%); font-size: 10.5px; font-weight: 800; line-height: 1; white-space: nowrap; color: #334155; }
      .pp-ht-trend-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 3; overflow: visible; }
      .pp-ht-dot { position: absolute; width: 8px; height: 8px; border-radius: 9999px; border: 1.5px solid #ffffff; transform: translate(-50%, 50%); pointer-events: none; z-index: 4; }
      .pp-ht-xaxis { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); margin-left: 34px; padding-top: 6px; text-align: center; }
      .pp-ht-wip-list { display: flex; flex-direction: column; justify-content: space-evenly; flex: 1 1 auto; gap: .45rem; min-height: 225px; }
      .pp-ht-wip-item { display: flex; align-items: center; gap: .55rem; width: 100%; text-align: left; padding: .24rem .38rem; border-radius: .5rem; transition: background .12s; }
      .pp-ht-wip-item.is-clickable { cursor: pointer; }
      .pp-ht-wip-item.is-clickable:hover { background: rgba(99,102,241,.08); }
      .pp-ht-wip-item.is-selected { background: rgba(99,102,241,.14); }
      .pp-ht-wip-track { flex: 1 1 auto; height: 18px; border-radius: .35rem; background: rgba(148,163,184,.16); display: flex; align-items: stretch; gap: 1px; overflow: hidden; }
      html.dark .pp-ht-plot, body.dark .pp-ht-plot { border-bottom-color: #475569; }
      html.dark .pp-ht-gridline, body.dark .pp-ht-gridline { border-top-color: #334155; }
      html.dark .pp-ht-bar-pct, body.dark .pp-ht-bar-pct { color: #e2e8f0; }
      html.dark .pp-ht-wip-track, body.dark .pp-ht-wip-track { background: rgba(51,65,85,.55); }
      .pp-ht-sec-hdr { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: .35rem .55rem; border-radius: .65rem; background: #f8fafc; border: 1px solid #e2e8f0; }
      html.dark .pp-ht-sec-hdr, body.dark .pp-ht-sec-hdr { background: rgba(15, 23, 42, .55); border-color: #334155; }
      .pp-task-mob-more-btn { display: none; }
      @media (max-width: 767px) {
        .pp-task-mob-more-btn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: .35rem; font-size: 13px; line-height: 1; font-weight: 800; color: inherit; opacity: .55; background: transparent; border: 0; flex-shrink: 0; cursor: pointer; }
        .pp-task-row:not(.is-mob-actions-open) .pp-task-actions { display: none; }
        .pp-task-row:not(.is-mob-actions-open) .pp-task-empty-prompt { display: none; }
        .pp-task-row.is-mob-actions-open .pp-task-mob-more-btn { opacity: 1; background: rgba(79, 70, 229, .14); }
        #ppWeeklyTaskBar { padding: .42rem .65rem; }
        #ppWeeklyTaskBar:not(.is-mob-open):not(.has-active-filter) .pp-saydo-mob-extra { display: none !important; }
        html.pp-weekly-ops-focus #ppWeeklyTaskBar, html.pp-facilitator-focus #ppWeeklyTaskBar { display: none !important; }
      }
      @media (max-width: 639px) {
        #ppHealthTasksCard:not(.is-mob-tools-open) .pp-ht-mob-tools { display: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  function isValidWeekKey(wk) {
    return typeof wk === 'string' && ISO_WEEK_RE.test(wk.trim());
  }

  function safeTodayWeek(overrideWeek) {
    if (isValidWeekKey(overrideWeek)) return overrideWeek.trim();
    if (typeof getCurrentWeekKey === 'function') return getCurrentWeekKey();
    return '2026-W01';
  }

  function normalizeOwnerKey(name) {
    const clean = String(name || '').trim();
    return clean ? clean.toLowerCase() : '__unassigned__';
  }

  function buildPeopleLookup(db) {
    const map = new Map();
    if (!db || !Array.isArray(db.peopleDirectory)) return map;
    db.peopleDirectory.forEach(p => {
      if (!p || !p.name) return;
      const cleanName = String(p.name).trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      const cleanCode = String(p.code || '').trim().toUpperCase();
      const prev = map.get(key);
      if (!prev || (!prev.code && cleanCode)) {
        map.set(key, { name: cleanName, code: cleanCode });
      }
    });
    return map;
  }

  function collectCandidateOwners(db, taskDeptId, extraOwner = '') {
    const peopleLookup = buildPeopleLookup(db);
    const out = [];
    const seen = new Set();
    const pushName = (rawName) => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const entry = peopleLookup.get(key);
      out.push({ name: clean, code: entry ? entry.code : '' });
    };
    const deptObj = taskDeptId ? (db?.departments || []).find(d => d && d.id === taskDeptId) : null;
    if (deptObj && deptObj.manager) pushName(deptObj.manager);
    if (deptObj && deptObj.lead) pushName(deptObj.lead);
    const people = Array.isArray(db?.peopleDirectory) ? db.peopleDirectory : [];
    if (taskDeptId) {
      people.forEach(p => { if (p && p.deptId === taskDeptId) pushName(p.name); });
    }
    people.forEach(p => pushName(p && p.name));
    if (extraOwner) pushName(extraOwner);
    return out;
  }

  function formatOwnerLabelPlain(ownerName, peopleLookup, emptyLabel = 'Unassigned') {
    const clean = String(ownerName || '').trim();
    if (!clean) return emptyLabel;
    const entry = peopleLookup ? peopleLookup.get(clean.toLowerCase()) : null;
    return entry && entry.code ? `[${entry.code}] ${clean}` : clean;
  }

  function formatOwnerBadgeHtml(ownerName, peopleLookup, opts = {}) {
    const clean = String(ownerName || '').trim();
    if (!clean) {
      return opts.emptyHtml || `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800">Unassigned</span>`;
    }
    const entry = peopleLookup ? peopleLookup.get(clean.toLowerCase()) : null;
    const codeTag = entry && entry.code
      ? `<span class="font-mono text-[9.5px] font-extrabold opacity-80">[${escapeHtml(entry.code)}]</span> `
      : '';
    return `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100">${codeTag}${escapeHtml(clean)}</span>`;
  }

  function buildOwnerOptionsHtml(db, selectedOwner, taskDeptId, opts = {}) {
    const owners = collectCandidateOwners(db, taskDeptId, selectedOwner);
    const selKey = String(selectedOwner || '').trim().toLowerCase();
    const unassignedLabel = opts.unassignedLabel || 'Owner: Unassigned';
    const prefix = opts.prefixAt !== false ? '@' : '';
    return `<option value="">${escapeHtml(unassignedLabel)}</option>` + owners.map(o => {
      const isSel = selKey && o.name.toLowerCase() === selKey;
      const lbl = `${o.code ? `[${o.code}] ` : ''}${prefix}${o.name}`;
      return `<option value="${escapeHtml(o.name)}" ${isSel ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
    }).join('');
  }

  function logTaskChange(summary, entity = '', details = null) {
    if (typeof recordChange === 'function') {
      const meta = {};
      if (entity) meta.entity = entity;
      if (Array.isArray(details) && details.length > 0) meta.details = details;
      recordChange('Task', summary, Object.keys(meta).length ? meta : null);
      return true;
    }
    return false;
  }

  /* Exact signed ISO week difference (wEnd - wStart). Positive if wEnd is after wStart. */
  function ppWeeksBetweenIsoWeeks(wStart, wEnd) {
    if (!isValidWeekKey(wStart) || !isValidWeekKey(wEnd)) return 0;
    if (wStart === wEnd) return 0;
    if (typeof isoWeekKeyToMonday === 'function') {
      const a = isoWeekKeyToMonday(wStart).getTime();
      const b = isoWeekKeyToMonday(wEnd).getTime();
      return Math.round((b - a) / (7 * 86400000));
    }
    return wEnd > wStart ? 1 : -1;
  }

  function ppResolveTaskWeekForPeriod(periodKey, timeUnit, todayWeek) {
    const pk = String(periodKey || '').trim();
    if (isValidWeekKey(pk)) return pk;
    const nowWk = safeTodayWeek(todayWeek);
    if (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(pk)) {
      const wks = typeof getWeeksInMonth === 'function' ? getWeeksInMonth(pk) : [];
      if (wks.length) {
        return wks.includes(nowWk) ? nowWk : wks[0];
      }
    }
    return nowWk;
  }

  function ppNormalizeAllocationTasksCollection(rawList, validDeptIds, validProjIds) {
    const arr = Array.isArray(rawList) ? rawList : [];
    const seenIds = new Set();
    const out = [];
    const fallbackWk = safeTodayWeek();

    arr.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const text = String(raw.text || raw.title || raw.label || '').trim().slice(0, 300);
      if (!text) return;
      const deptId = String(raw.deptId || '').trim();
      const projectId = String(raw.projectId || raw.projId || '').trim();
      if (!deptId || !projectId) return;
      if (validDeptIds && validDeptIds.size && !validDeptIds.has(deptId)) return;
      if (validProjIds && validProjIds.size && !validProjIds.has(projectId)) return;

      let id = String(raw.id || '').trim();
      if (!id || seenIds.has(id)) {
        id = typeof uid === 'function' ? uid('tsk') : `tsk_${idx}_${Date.now()}`;
      }
      seenIds.add(id);

      const rawOrigin = String(raw.originWeek || raw.weekKey || raw.currentWeek || '').trim();
      const originWeek = isValidWeekKey(rawOrigin) ? rawOrigin : fallbackWk;
      const rawCurrent = String(raw.currentWeek || originWeek).trim();
      const currentWeek = isValidWeekKey(rawCurrent) ? rawCurrent : originWeek;

      const done = Boolean(raw.done);
      const dropped = !done && Boolean(raw.dropped);
      const rollCount = Math.max(0, Math.floor(Number(raw.rollCount) || 0));
      const owner = String(raw.owner || '').trim().slice(0, 80);
      const blocked = Boolean(raw.blocked);
      const blockerNote = String(raw.blockerNote || '').trim().slice(0, 200);
      const carryReason = String(raw.carryReason || '').trim().slice(0, 200);

      out.push({
        id,
        deptId,
        projectId,
        originWeek,
        currentWeek,
        text,
        done,
        doneAt: done ? String(raw.doneAt || '') : '',
        doneWeek: done && isValidWeekKey(raw.doneWeek) ? raw.doneWeek : (done ? currentWeek : ''),
        rollCount,
        dropped,
        ...(owner ? { owner } : {}),
        ...(blocked ? { blocked: true } : {}),
        ...(blockerNote ? { blockerNote } : {}),
        ...(carryReason ? { carryReason } : {}),
        createdAt: String(raw.createdAt || ''),
        updatedAt: String(raw.updatedAt || ''),
      });
    });

    return out;
  }

  /* Deterministic, path-independent automatic rollover calculation for a single task. */
  function ppGetEffectiveTaskState(task, todayWeek) {
    if (!task) return null;
    const nowWk = safeTodayWeek(todayWeek);
    const curWk = isValidWeekKey(task.currentWeek) ? task.currentWeek : nowWk;
    const baseRolls = Math.max(0, Math.floor(Number(task.rollCount) || 0));

    if (!task.done && !task.dropped) {
      const delta = ppWeeksBetweenIsoWeeks(curWk, nowWk);
      if (delta > 0) {
        return {
          ...task,
          currentWeek: nowWk,
          rollCount: baseRolls + delta,
          wasAutoRolled: true,
        };
      }
    }
    return {
      ...task,
      currentWeek: curWk,
      rollCount: baseRolls,
      wasAutoRolled: false,
    };
  }

  /* Materializes automatic rollovers in-place on db.allocationTasks (idempotent, no unsolicited disk write). */
  function ppAutoRolloverAllocationTasks(db = (typeof getActiveDB === 'function' ? getActiveDB() : null), todayWeek) {
    if (!db || typeof db !== 'object') return { rolledCount: 0, tasks: [] };
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    const nowWk = safeTodayWeek(todayWeek);
    let rolledCount = 0;

    db.allocationTasks.forEach(task => {
      if (!task || task.done || task.dropped) return;
      const curWk = isValidWeekKey(task.currentWeek) ? task.currentWeek : nowWk;
      const delta = ppWeeksBetweenIsoWeeks(curWk, nowWk);
      if (delta > 0) {
        task.currentWeek = nowWk;
        task.rollCount = Math.max(0, Math.floor(Number(task.rollCount) || 0)) + delta;
        rolledCount++;
      }
    });

    return { rolledCount, tasks: db.allocationTasks };
  }

  /* Returns true if a past weekKey was missed (open/planned in weekKey and rolled forward past it without being performed).
   * Never marks current or future weeks (weekKey >= todayWeek) as missed when a task is deferred ahead. */
  function ppIsTaskMissedInWeek(eff, weekKey, todayWeek) {
    if (!eff || !isValidWeekKey(weekKey)) return false;
    const nowWk = safeTodayWeek(todayWeek);
    if (ppWeeksBetweenIsoWeeks(weekKey, nowWk) <= 0) return false;
    const orig = isValidWeekKey(eff.originWeek) ? eff.originWeek : eff.currentWeek;
    const cur = isValidWeekKey(eff.currentWeek) ? eff.currentWeek : orig;
    if (!orig || !cur) return false;
    return ppWeeksBetweenIsoWeeks(orig, weekKey) >= 0 && ppWeeksBetweenIsoWeeks(weekKey, cur) > 0;
  }

  /* Returns tasks visible in a (deptId, projId, periodKey) cell, including read-only missed traces for past weeks/months where a task rolled forward. */
  function ppGetCellTasks(deptId, projId, periodKey, timeUnit, db = (typeof getActiveDB === 'function' ? getActiveDB() : null), todayWeek) {
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return [];
    const nowWk = safeTodayWeek(todayWeek);
    const isMonth = (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(periodKey || '')));
    const targetWeeksArr = isMonth
      ? (typeof getWeeksInMonth === 'function' ? getWeeksInMonth(periodKey) : [])
      : [String(periodKey || '')];
    const targetWeeks = new Set(targetWeeksArr);

    const list = [];
    db.allocationTasks.forEach(raw => {
      if (!raw || raw.deptId !== deptId || raw.projectId !== projId) return;
      const eff = ppGetEffectiveTaskState(raw, nowWk);
      if (!eff) return;
      if (targetWeeks.has(eff.currentWeek)) {
        list.push({ ...eff, isMissedTrace: false });
      } else {
        // Leave a read-only trace in every past week (or earlier month) the task rolled through unperformed
        const missedWk = targetWeeksArr.find(wk => ppIsTaskMissedInWeek(eff, wk, nowWk));
        if (missedWk) {
          list.push({
            ...eff,
            isMissedTrace: true,
            missedInWeek: missedWk,
            rolledToWeek: eff.currentWeek,
          });
        }
      }
    });

    // Sort: live open rolled-most first -> live open fresh (session-added last in default view) -> live done -> live dropped -> missed traces
    const useSessionBottomOrder = !(typeof ui !== 'undefined' && ui && (ui.weeklyOpsFocusMode || ui.weeklyFacilitatorMode) && ui.weeklyOpsAlignMode !== false);
    const hasSessionTaskSeq = useSessionBottomOrder && typeof ppGetSessionTaskSeq === 'function';
    list.sort((a, b) => {
      const rank = (t) => (t.isMissedTrace ? 4 : (t.dropped ? 3 : (t.done ? 2 : 0)));
      const rA = rank(a);
      const rDiff = rA - rank(b);
      if (rDiff !== 0) return rDiff;
      if (b.rollCount !== a.rollCount) return b.rollCount - a.rollCount;
      if (hasSessionTaskSeq && rA === 0 && a.rollCount === 0) {
        const seqA = ppGetSessionTaskSeq(a.id);
        const seqB = ppGetSessionTaskSeq(b.id);
        if (seqA !== seqB) {
          if (seqA === 0) return -1;
          if (seqB === 0) return 1;
          return seqA - seqB;
        }
      }
      return String(a.originWeek || '').localeCompare(String(b.originWeek || '')) || String(a.text || '').localeCompare(String(b.text || ''), undefined, { numeric: true, sensitivity: 'base' });
    });

    return list;
  }

  /* Pairs and orders Last Week vs This Week tasks so tasks present in both weeks appear first in identical row order. */
  function ppBuildWeeklyOpsAlignedTasks(lwTasks, twTasks) {
    const lwArr = Array.isArray(lwTasks) ? lwTasks : [];
    const twArr = Array.isArray(twTasks) ? twTasks : [];
    const normTxt = (t) => String((t && t.text) || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const rankTw = (t) => (t.isMissedTrace ? 4 : (t.dropped ? 3 : (t.done ? 2 : 0)));

    const lwUsed = new Set();
    const twUsed = new Set();
    const pairs = [];

    // Pass 1: exact task.id match (pairs rolled-over missed traces in LW with live rolled/done/dropped in TW)
    const lwById = new Map();
    lwArr.forEach((t, i) => {
      if (t && t.id && !lwById.has(t.id)) lwById.set(t.id, { t, i });
    });
    twArr.forEach((tw, ti) => {
      if (!tw || !tw.id) return;
      const hit = lwById.get(tw.id);
      if (hit && !lwUsed.has(hit.i)) {
        lwUsed.add(hit.i);
        twUsed.add(ti);
        pairs.push({ lw: hit.t, tw, pairKey: `id:${tw.id}` });
      }
    });

    // Pass 2: normalized text match among remaining unmatched tasks (recurring tasks with identical text)
    const lwByText = new Map();
    lwArr.forEach((t, i) => {
      if (lwUsed.has(i) || !t) return;
      const k = normTxt(t);
      if (!k) return;
      if (!lwByText.has(k)) lwByText.set(k, []);
      lwByText.get(k).push(i);
    });
    let txtPairSeq = 0;
    twArr.forEach((tw, ti) => {
      if (twUsed.has(ti) || !tw) return;
      const k = normTxt(tw);
      const q = k ? lwByText.get(k) : null;
      if (q && q.length > 0) {
        const li = q.shift();
        lwUsed.add(li);
        twUsed.add(ti);
        txtPairSeq++;
        pairs.push({ lw: lwArr[li], tw, pairKey: `txt:${txtPairSeq}:${tw.id || k.slice(0, 24)}` });
      }
    });

    // Sort matched pairs consistently by TW priority so both columns share identical top ordering
    pairs.sort((a, b) => {
      const rDiff = rankTw(a.tw) - rankTw(b.tw);
      if (rDiff !== 0) return rDiff;
      const rollDiff = (Number(b.tw.rollCount) || 0) - (Number(a.tw.rollCount) || 0);
      if (rollDiff !== 0) return rollDiff;
      return String(a.tw.originWeek || '').localeCompare(String(b.tw.originWeek || ''))
        || String(a.tw.text || '').localeCompare(String(b.tw.text || ''), undefined, { numeric: true, sensitivity: 'base' });
    });

    const lwOrdered = [
      ...pairs.map(p => ({ ...p.lw, alignPairKey: p.pairKey })),
      ...lwArr.filter((_, i) => !lwUsed.has(i)),
    ];
    const twOrdered = [
      ...pairs.map(p => ({ ...p.tw, alignPairKey: p.pairKey })),
      ...twArr.filter((_, i) => !twUsed.has(i)),
    ];
    return { lwOrdered, twOrdered, matchedCount: pairs.length };
  }

  /* Checks if a task list satisfies the active Roadmap meeting task filter (ui.taskFilter). */
  function ppMatchesTaskFilter(cellTasks, filterMode) {
    const mode = filterMode || (typeof ui !== 'undefined' && ui && ui.taskFilter) || 'all';
    if (!mode || mode === 'all') return true;
    const list = Array.isArray(cellTasks) ? cellTasks : [];
    if (mode === 'hasTasks') return list.length > 0;
    if (mode === 'open') return list.some(t => t.isMissedTrace || (!t.done && !t.dropped));
    if (mode === 'rolled') return list.some(t => t.isMissedTrace || (!t.done && !t.dropped && t.rollCount > 0));
    if (mode === 'blocked') return list.some(t => !t.isMissedTrace && !t.done && !t.dropped && Boolean(t.blocked));
    return true;
  }

  function resolveTaskPeriodWindow(periods, timeUnit, nowWk) {
    const lastWeek = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(nowWk, -1) : '';
    let periodWeekSet = null;
    let periodWeekArr = null;
    if (Array.isArray(periods) && periods.length) {
      periodWeekSet = new Set();
      periods.forEach(pk => {
        if (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(pk))) {
          (typeof getWeeksInMonth === 'function' ? getWeeksInMonth(pk) : []).forEach(w => periodWeekSet.add(w));
        } else {
          periodWeekSet.add(pk);
        }
      });
      periodWeekArr = Array.from(periodWeekSet);
    }
    const closedWeeks = periodWeekArr ? periodWeekArr.filter(wk => ppWeeksBetweenIsoWeeks(wk, nowWk) > 0) : [];
    return { nowWk, lastWeek, periodWeekSet, periodWeekArr, closedWeeks, closedWeekSet: new Set(closedWeeks) };
  }

  function createTaskStatsBucket() {
    return {
      total: 0, done: 0, open: 0, missedOut: 0, dropped: 0, rolledOpen: 0, agingOpen: 0, blockedOpen: 0,
      cwDone: 0, cwOpen: 0, closedDone: 0, closedMissed: 0, lastWeekDone: 0, lastWeekMissed: 0,
      allVisibleTasks: [],
    };
  }

  function accumulateTaskIntoBucket(b, eff, win) {
    if (!eff.dropped) {
      if (win.lastWeek) {
        if (eff.done && eff.currentWeek === win.lastWeek) b.lastWeekDone++;
        else if (ppIsTaskMissedInWeek(eff, win.lastWeek, win.nowWk)) b.lastWeekMissed++;
      }
      if (win.closedWeeks.length) {
        if (eff.done && win.closedWeekSet.has(eff.currentWeek)) {
          b.closedDone++;
        } else if (win.closedWeeks.some(wk => ppIsTaskMissedInWeek(eff, wk, win.nowWk))) {
          b.closedMissed++;
        }
      }
    }

    const inWindowByCurrent = !win.periodWeekSet || win.periodWeekSet.has(eff.currentWeek);
    if (inWindowByCurrent) {
      b.total++;
      b.allVisibleTasks.push(eff);
      if (eff.dropped) {
        b.dropped++;
      } else if (eff.done) {
        b.done++;
        if (eff.currentWeek === win.nowWk) b.cwDone++;
      } else {
        b.open++;
        if (eff.rollCount > 0) b.rolledOpen++;
        if (eff.rollCount >= 2) b.agingOpen++;
        if (eff.blocked) b.blockedOpen++;
        if (eff.currentWeek === win.nowWk) b.cwOpen++;
      }
    } else if (win.periodWeekArr && !eff.dropped && win.periodWeekArr.some(wk => ppIsTaskMissedInWeek(eff, wk, win.nowWk))) {
      // Task was active in the viewed past window and left unperformed (rolled forward past it)
      b.total++;
      b.missedOut++;
    }
  }

  function finalizeTaskStatsBucket(b, win, forcedBasis = null) {
    const activeTotal = b.done + b.open + b.missedOut;
    const cwTotal = b.cwDone + b.cwOpen;
    const cwSayDoPct = cwTotal > 0 ? Math.round((b.cwDone / cwTotal) * 100) : 0;
    const closedTotal = b.closedDone + b.closedMissed;
    const closedSayDoPct = closedTotal > 0 ? Math.round((b.closedDone / closedTotal) * 100) : 0;
    const lastWeekTotal = b.lastWeekDone + b.lastWeekMissed;
    const lastWeekSayDoPct = lastWeekTotal > 0 ? Math.round((b.lastWeekDone / lastWeekTotal) * 100) : 0;

    let sayDoPct = 0;
    let sayDoDone = 0;
    let sayDoDenominator = 0;
    let sayDoBasis = forcedBasis || 'window';
    if (sayDoBasis === 'closed' || (!forcedBasis && win.closedWeeks.length > 0 && closedTotal > 0)) {
      sayDoPct = closedSayDoPct;
      sayDoDone = b.closedDone;
      sayDoDenominator = closedTotal;
      sayDoBasis = 'closed';
    } else if (sayDoBasis === 'current' || (!forcedBasis && cwTotal > 0)) {
      sayDoPct = cwSayDoPct;
      sayDoDone = b.cwDone;
      sayDoDenominator = cwTotal;
      sayDoBasis = 'current';
    } else {
      sayDoPct = activeTotal > 0 ? Math.round((b.done / activeTotal) * 100) : 0;
      sayDoDone = b.done;
      sayDoDenominator = activeTotal;
      sayDoBasis = 'window';
    }

    const topAgingTasks = b.allVisibleTasks
      .filter(t => !t.done && !t.dropped && t.rollCount > 0)
      .sort((a, b2) => (b2.rollCount - a.rollCount) || String(a.originWeek).localeCompare(String(b2.originWeek)))
      .slice(0, 8);

    return {
      total: b.total,
      activeTotal,
      done: b.done,
      open: b.open,
      missedOut: b.missedOut,
      dropped: b.dropped,
      rolledOpen: b.rolledOpen,
      agingOpen: b.agingOpen,
      blockedOpen: b.blockedOpen,
      sayDoPct,
      sayDoDone,
      sayDoDenominator,
      sayDoBasis,
      closedWeeksCount: win.closedWeeks.length,
      closedDone: b.closedDone,
      closedMissed: b.closedMissed,
      closedTotal,
      closedSayDoPct,
      lastWeek: win.lastWeek,
      lastWeekDone: b.lastWeekDone,
      lastWeekMissed: b.lastWeekMissed,
      lastWeekTotal,
      lastWeekSayDoPct,
      currentWeek: win.nowWk,
      currentWeekTotal: cwTotal,
      currentWeekDone: b.cwDone,
      currentWeekOpen: b.cwOpen,
      currentWeekSayDoPct: cwSayDoPct,
      topAgingTasks,
      allVisibleTasks: b.allVisibleTasks,
    };
  }

  /* Computes Say-Do completion and rollover statistics across visible periods, departments, and projects.
   * True Say-Do scores closed past weeks (< todayWeek) without penalizing current-week / future planned tasks. */
  function ppComputeWeeklyTaskStats(db, periods, timeUnit, visibleDeptIds, visibleProjIds, todayWeek) {
    const nowWk = safeTodayWeek(todayWeek);
    const win = resolveTaskPeriodWindow(periods, timeUnit, nowWk);
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) {
      return finalizeTaskStatsBucket(createTaskStatsBucket(), win);
    }
    const deptSet = visibleDeptIds ? new Set(visibleDeptIds) : null;
    const projSet = visibleProjIds ? new Set(visibleProjIds) : null;
    const totalBucket = createTaskStatsBucket();

    db.allocationTasks.forEach(raw => {
      if (!raw) return;
      if (deptSet && !deptSet.has(raw.deptId)) return;
      if (projSet && !projSet.has(raw.projectId)) return;
      const eff = ppGetEffectiveTaskState(raw, nowWk);
      if (!eff) return;
      accumulateTaskIntoBucket(totalBucket, eff, win);
    });

    return finalizeTaskStatsBucket(totalBucket, win);
  }

  /* Computes per-owner Say-Do execution (matched to window basis) & full open WIP counts (rolled, aging, blocked). */
  function ppComputeOwnerTaskBreakdown(db, periods, timeUnit, visibleDeptIds, visibleProjIds, todayWeek) {
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return [];
    const nowWk = safeTodayWeek(todayWeek);
    const win = resolveTaskPeriodWindow(periods, timeUnit, nowWk);
    const allWin = resolveTaskPeriodWindow(null, timeUnit, nowWk);
    const deptSet = visibleDeptIds ? new Set(visibleDeptIds) : null;
    const projSet = visibleProjIds ? new Set(visibleProjIds) : null;
    const peopleLookup = buildPeopleLookup(db);

    const overallWinBucket = createTaskStatsBucket();
    const groups = new Map();
    const ensureGroup = (rawOwner) => {
      const clean = String(rawOwner || '').trim();
      const key = normalizeOwnerKey(clean);
      let g = groups.get(key);
      if (!g) {
        const person = key !== '__unassigned__' ? peopleLookup.get(key) : null;
        g = {
          ownerKey: key,
          ownerName: key === '__unassigned__' ? 'Unassigned' : (person ? person.name : clean),
          ownerCode: person ? person.code : '',
          isUnassigned: key === '__unassigned__',
          winBucket: createTaskStatsBucket(),
          allBucket: createTaskStatsBucket(),
          thisWeekOpen: 0,
          upcomingOpen: 0,
        };
        groups.set(key, g);
      }
      return g;
    };

    db.allocationTasks.forEach(raw => {
      if (!raw) return;
      if (deptSet && !deptSet.has(raw.deptId)) return;
      if (projSet && !projSet.has(raw.projectId)) return;
      const eff = ppGetEffectiveTaskState(raw, nowWk);
      if (!eff) return;

      accumulateTaskIntoBucket(overallWinBucket, eff, win);
      const g = ensureGroup(eff.owner);
      accumulateTaskIntoBucket(g.winBucket, eff, win);
      accumulateTaskIntoBucket(g.allBucket, eff, allWin);
      if (!eff.done && !eff.dropped) {
        if (eff.currentWeek === nowWk) g.thisWeekOpen++;
        else if (ppWeeksBetweenIsoWeeks(nowWk, eff.currentWeek) > 0) g.upcomingOpen++;
      }
    });

    const overallWin = finalizeTaskStatsBucket(overallWinBucket, win);
    const rows = [];
    groups.forEach(g => {
      const winStats = finalizeTaskStatsBucket(g.winBucket, win, overallWin.sayDoBasis);
      const allStats = finalizeTaskStatsBucket(g.allBucket, allWin);
      if (allStats.total === 0 && winStats.sayDoDenominator === 0) return;
      rows.push({
        ownerKey: g.ownerKey,
        ownerName: g.ownerName,
        ownerCode: g.ownerCode,
        isUnassigned: g.isUnassigned,
        sayDoDone: winStats.sayDoDone,
        sayDoDenominator: winStats.sayDoDenominator,
        sayDoPct: winStats.sayDoPct,
        sayDoBasis: winStats.sayDoBasis,
        done: allStats.done,
        open: allStats.open,
        rolledOpen: allStats.rolledOpen,
        agingOpen: allStats.agingOpen,
        blockedOpen: allStats.blockedOpen,
        thisWeekOpen: g.thisWeekOpen,
        upcomingOpen: g.upcomingOpen,
        total: allStats.total,
      });
    });

    rows.sort((a, b) =>
      (b.open - a.open)
      || (b.rolledOpen - a.rolledOpen)
      || (b.blockedOpen - a.blockedOpen)
      || (b.sayDoDenominator - a.sayDoDenominator)
      || a.ownerName.localeCompare(b.ownerName)
    );
    return rows;
  }

  /* Computes weekly closed Say-Do % trend over the last N closed ISO weeks (excluding current open week). */
  function ppComputeWeeklySayDoTrend(db, weekCount = 8, visibleDeptIds, visibleProjIds, ownerFilter = 'all', todayWeek) {
    const nowWk = safeTodayWeek(todayWeek);
    const count = Math.max(2, Math.min(16, Math.floor(Number(weekCount) || 8)));
    const weekKeys = [];
    for (let offset = -count; offset <= -1; offset++) {
      const wk = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(nowWk, offset) : '';
      if (isValidWeekKey(wk)) weekKeys.push(wk);
    }
    const buckets = new Map(weekKeys.map(wk => [wk, { weekKey: wk, shortLabel: wk.split('-')[1] || wk, done: 0, missed: 0, total: 0, pct: null }]));
    const curBucket = { weekKey: nowWk, shortLabel: nowWk.split('-')[1] || nowWk, done: 0, open: 0, total: 0, pct: null, isLive: true };
    const deptSet = visibleDeptIds ? new Set(visibleDeptIds) : null;
    const projSet = visibleProjIds ? new Set(visibleProjIds) : null;
    const cleanOwner = String(ownerFilter || 'all').trim();
    const ownerNorm = (cleanOwner && cleanOwner !== 'all') ? normalizeOwnerKey(cleanOwner === '__unassigned__' ? '' : cleanOwner) : 'all';

    if (db && Array.isArray(db.allocationTasks) && (weekKeys.length || nowWk)) {
      db.allocationTasks.forEach(raw => {
        if (!raw) return;
        if (deptSet && !deptSet.has(raw.deptId)) return;
        if (projSet && !projSet.has(raw.projectId)) return;
        if (ownerNorm !== 'all' && normalizeOwnerKey(raw.owner) !== ownerNorm) return;
        const eff = ppGetEffectiveTaskState(raw, nowWk);
        if (!eff || eff.dropped) return;

        if (eff.currentWeek === nowWk) {
          if (eff.done) curBucket.done++;
          else curBucket.open++;
        }
        weekKeys.forEach(wk => {
          const entry = buckets.get(wk);
          if (eff.done && eff.currentWeek === wk) {
            entry.done++;
          } else if (ppIsTaskMissedInWeek(eff, wk, nowWk)) {
            entry.missed++;
          }
        });
      });
    }

    let totalDone = 0;
    let totalCommitted = 0;
    const weeks = weekKeys.map(wk => {
      const entry = buckets.get(wk);
      entry.total = entry.done + entry.missed;
      entry.pct = entry.total > 0 ? Math.round((entry.done / entry.total) * 100) : null;
      totalDone += entry.done;
      totalCommitted += entry.total;
      return entry;
    });
    curBucket.total = curBucket.done + curBucket.open;
    curBucket.pct = curBucket.total > 0 ? Math.round((curBucket.done / curBucket.total) * 100) : null;
    const avgPct = totalCommitted > 0 ? Math.round((totalDone / totalCommitted) * 100) : null;
    return { weeks, avgPct, totalDone, totalCommitted, currentWeek: curBucket };
  }

  function renderRollBadgeHtml(task) {
    const r = Number(task.rollCount) || 0;
    if (r <= 0) return '';
    const tip = `Rolled over ${r} week${r === 1 ? '' : 's'} (started in ${task.originWeek || task.currentWeek})`;
    if (task.done || task.dropped) {
      return `<span class="pp-task-roll pp-task-roll-done" title="${escapeHtml(tip)}">&#8635;${r}</span>`;
    }
    const cls = r >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1';
    return `<span class="pp-task-roll ${cls}" title="${escapeHtml(tip)}">&#8635;${r}</span>`;
  }

  function ppIsAdminForTaskRules() {
    return typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess();
  }

  function ppIsPastTaskWeek(weekKey, todayWeek) {
    if (!isValidWeekKey(weekKey)) return false;
    return ppWeeksBetweenIsoWeeks(weekKey, safeTodayWeek(todayWeek)) > 0;
  }

  function ppIsPastPeriodForTasks(periodKey, timeUnit, todayWeek) {
    return ppIsPastTaskWeek(ppResolveTaskWeekForPeriod(periodKey, timeUnit, todayWeek), todayWeek);
  }

  /* Renders interactive task checklist + read-only missed traces (Admin-checkable) + inline quick-add right inside a Roadmap cell card (Desktop & Mobile). */
  function ppRenderInlineCellTasksHtml(deptId, projId, periodKey, cellTasks, filledTheme = null, isPresent = false, isOverview = false) {
    injectTaskStyles();
    const list = Array.isArray(cellTasks) ? cellTasks : [];
    const isMonth = typeof ui !== 'undefined' && ui && ui.timeUnit === 'month';
    const liveDb = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const peopleLookup = buildPeopleLookup(liveDb);

    const active = list.filter(t => t.isMissedTrace || !t.dropped);
    const doneCnt = active.filter(t => !t.isMissedTrace && t.done).length;
    const missedCnt = list.filter(t => t.isMissedTrace).length;

    // In 12–24 period simplified overview mode, show a compact status chip only
    if (isOverview) {
      if (!list.length) return '';
      const maxRoll = active.filter(t => !t.isMissedTrace && !t.done).reduce((m, t) => Math.max(m, t.rollCount || 0), 0);
      const chipStyle = filledTheme
        ? `background-color:${filledTheme.chipBg}; color:${filledTheme.text};`
        : '';
      return `<div class="mt-0.5 flex items-center gap-1 text-[9px] font-bold" onclick="event.stopPropagation()">
        <span class="px-1 rounded ${filledTheme ? '' : 'bg-indigo-50 text-indigo-700'}" style="${chipStyle}" title="${doneCnt}/${active.length} weekly tasks completed${missedCnt > 0 ? ` (${missedCnt} missed)` : ''}">&#9745; ${doneCnt}/${active.length}</span>
        ${maxRoll > 0 ? `<span class="pp-task-roll ${maxRoll >= 2 ? 'pp-task-roll-2' : 'pp-task-roll-1'}">&#8635;${maxRoll}</span>` : ''}
        ${missedCnt > 0 ? `<span class="pp-task-missed-badge" title="${missedCnt} unperformed task(s) rolled forward">&#8618;${missedCnt}</span>` : ''}
      </div>`;
    }

    const safeD = escapeHtml(deptId);
    const safeP = escapeHtml(projId);
    const safePk = escapeHtml(periodKey);
    const containerKey = `${deptId}::${projId}::${periodKey}`;
    const isLocked = Boolean(isPresent) || (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked());
    const isAdminUser = ppIsAdminForTaskRules();
    const isPastPeriodLocked = !isAdminUser && ppIsPastPeriodForTasks(periodKey, isMonth ? 'month' : 'week');

    const rowsHtml = list.map(t => {
      const pairAttr = t.alignPairKey ? ` data-pp-task-pair="${escapeHtml(t.alignPairKey)}"` : '';
      const pairCls = t.alignPairKey ? ' pp-task-paired' : '';
      if (t.isMissedTrace) {
        const safeId = escapeHtml(t.id);
        const missedWk = String(t.missedInWeek || periodKey || '');
        const safeMissedWk = escapeHtml(missedWk);
        const destShort = String(t.rolledToWeek || t.currentWeek || '').split('-')[1] || t.currentWeek || '';
        const statusLabel = t.done
          ? `Not performed in ${missedWk} — rolled to ${t.currentWeek} (completed there)`
          : `Not performed in ${missedWk} — rolled over to ${t.currentWeek} (↻${t.rollCount || 1})`;
        const missedCtrlHtml = (isAdminUser && !isLocked && t.id && isValidWeekKey(missedWk))
          ? `<input type="checkbox" class="pp-task-cb pp-task-cb-missed-admin" data-missed-task-id="${safeId}" data-missed-week="${safeMissedWk}"
               onchange="ppAdminCheckMissedTask(this.dataset.missedTaskId, this.dataset.missedWeek, event)"
               title="Admin: mark this missed task completed in ${safeMissedWk}" aria-label="Admin complete missed task: ${escapeHtml(t.text)}" />`
          : `<span class="pp-task-missed-icon" aria-hidden="true">&#8618;</span>`;
        return `<div class="pp-task-row is-missed-trace${pairCls}"${pairAttr} title="${escapeHtml(statusLabel)}" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
          ${missedCtrlHtml}
          <span class="pp-task-body">
            <span class="pp-task-txt is-missed">${escapeHtml(t.text)}</span>
            <span class="pp-task-meta"><span class="pp-task-missed-badge" title="${escapeHtml(statusLabel)}">Missed &rarr; ${escapeHtml(destShort)}</span></span>
          </span>
        </div>`;
      }
      const safeId = escapeHtml(t.id);
      const cbDomId = `ppTaskCb_${safeId}`;
      const pastCheckLocked = !isAdminUser && ppIsPastTaskWeek(t.currentWeek);
      const isRowReadOnly = isLocked || pastCheckLocked;
      const wkTag = isMonth && t.currentWeek ? `<span class="pp-task-wk-tag">${escapeHtml(t.currentWeek.split('-')[1] || t.currentWeek)}</span>` : '';
      const txtCls = t.dropped ? 'is-dropped' : (t.done ? 'is-done' : '');
      const ownerEntry = t.owner ? peopleLookup.get(String(t.owner).trim().toLowerCase()) : null;
      const ownerCode = ownerEntry && ownerEntry.code ? ownerEntry.code : '';
      const ownerText = `${ownerCode ? `[${ownerCode}] ` : ''}@${t.owner}`;

      const ownerBadge = t.owner
        ? (!isRowReadOnly && !t.dropped
            ? `<button type="button" class="pp-task-owner-pill pp-task-pill-btn" data-task-id="${safeId}" onclick="ppOpenInlineTaskOwnerMenu(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Owner: ${escapeHtml(ownerCode ? `[${ownerCode}] ${t.owner}` : t.owner)} (click to change)">${escapeHtml(ownerText)}</button>`
            : `<span class="pp-task-owner-pill" title="Owner: ${escapeHtml(ownerCode ? `[${ownerCode}] ${t.owner}` : t.owner)}">${escapeHtml(ownerText)}</span>`)
        : '';

      const addOwnerAction = (!t.owner && !t.done && !t.dropped && !isRowReadOnly)
        ? `<button type="button" class="pp-task-owner-pill pp-task-pill-btn pp-task-pill-subtle" data-task-id="${safeId}" onclick="ppOpenInlineTaskOwnerMenu(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Assign owner from directory">+ Owner</button>`
        : '';

      const blockedMetaBadge = (t.blocked && !t.done && !t.dropped)
        ? (!isRowReadOnly
            ? `<button type="button" class="pp-task-blocked-pill pp-task-pill-btn" data-task-id="${safeId}" onclick="ppInlineToggleTaskBlocked(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" aria-pressed="true" title="${escapeHtml(t.blockerNote ? 'Blocked: ' + t.blockerNote + ' (click to unblock)' : 'Blocked — click to unblock')}">Blocked</button>`
            : `<span class="pp-task-blocked-pill" title="${escapeHtml(t.blockerNote ? 'Blocked: ' + t.blockerNote : 'Task is blocked')}">Blocked</span>`)
        : '';

      const blockActionPill = (!t.blocked && !t.done && !t.dropped && !isRowReadOnly)
        ? `<button type="button" class="pp-task-action-pill pp-task-pill-subtle" data-task-id="${safeId}" onclick="ppInlineToggleTaskBlocked(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" aria-pressed="false" title="Flag task as blocked">Block</button>`
        : '';

      const restoreMetaPill = (t.dropped && !t.done && !isRowReadOnly)
        ? `<button type="button" class="pp-task-action-pill" data-task-id="${safeId}" onclick="ppToggleDropAllocationTask(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Restore dropped task so it tracks again">Restore</button>`
        : '';

      const dropActionPill = (!t.dropped && !t.done && !isRowReadOnly)
        ? `<button type="button" class="pp-task-action-pill pp-task-pill-subtle" data-task-id="${safeId}" onclick="ppToggleDropAllocationTask(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Drop/cancel task so it stops rolling over">Drop</button>`
        : '';

      const removeActionPill = !isRowReadOnly
        ? `<button type="button" class="pp-task-action-pill pp-task-remove-pill pp-task-pill-subtle" data-task-id="${safeId}" onclick="ppConfirmDeleteAllocationTask(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Remove task permanently">Remove</button>`
        : '';

      const rollBadge = renderRollBadgeHtml(t);
      const metaBadges = `${blockedMetaBadge}${ownerBadge}${restoreMetaPill}${rollBadge}`;
      const metaHtml = metaBadges ? `<span class="pp-task-meta">${metaBadges}</span>` : '';
      const actionPills = `${blockActionPill}${addOwnerAction}${dropActionPill}${removeActionPill}`;
      const actionsHtml = actionPills ? `<span class="pp-task-actions">${actionPills}</span>` : '';
      const blockerLineHtml = (t.blocked && !t.done && !t.dropped)
        ? (!isRowReadOnly
            ? `<button type="button" class="pp-task-blocker-line${t.blockerNote ? '' : ' pp-task-empty-prompt'}" data-task-id="${safeId}" onclick="ppOpenInlineTaskBlockerNote(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Click to add or edit blocker note">&#9888; ${t.blockerNote ? escapeHtml(t.blockerNote) : 'Add blocker note...'}</button>`
            : (t.blockerNote ? `<span class="pp-task-blocker-line">&#9888; ${escapeHtml(t.blockerNote)}</span>` : ''))
        : '';
      const rollNoteLineHtml = (!t.done && !t.dropped && ((Number(t.rollCount) || 0) > 0 || Boolean(t.carryReason)))
        ? (!isRowReadOnly
            ? `<button type="button" class="pp-task-reason-line${t.carryReason ? '' : ' pp-task-empty-prompt'}" data-task-id="${safeId}" onclick="ppOpenInlineTaskRollNote(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Click to add or edit why this task rolled over">&#8627; ${t.carryReason ? escapeHtml(t.carryReason) : 'Add rolled note...'}</button>`
            : (t.carryReason ? `<span class="pp-task-reason-line">&#8627; ${escapeHtml(t.carryReason)}</span>` : ''))
        : '';
      const hasMobTaskEdit = Boolean(actionPills || (t.blocked && !t.blockerNote && !t.done && !t.dropped && !isRowReadOnly) || (!t.done && !t.dropped && !t.carryReason && (Number(t.rollCount) || 0) > 0 && !isRowReadOnly));
      const mobTaskMoreBtnHtml = hasMobTaskEdit
        ? `<button type="button" class="pp-task-mob-more-btn" aria-expanded="false" aria-label="Task actions" title="Owner, Block, Drop, Remove or notes" onclick="ppToggleMobileTaskActions(this, event)" onmousedown="event.stopPropagation()">&#8943;</button>`
        : '';
      const statusTip = t.dropped
        ? `Dropped task (will not roll over)${pastCheckLocked ? ' (past week — read-only)' : ''}`
        : (t.done
            ? `Completed${t.doneWeek ? ' in ' + t.doneWeek : ''}${pastCheckLocked ? ' (past week — read-only)' : ''}`
            : `Open task (origin ${t.originWeek})${t.owner ? ' • Owner: ' + t.owner : ''}${t.blocked ? ' • BLOCKED' + (t.blockerNote ? ': ' + t.blockerNote : '') : ''}${t.carryReason ? ' • Rolled note: ' + t.carryReason : ''}`);
      return `<div class="pp-task-row${pairCls}"${pairAttr} title="${escapeHtml(statusTip)}" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
        <input type="checkbox" id="${cbDomId}" class="pp-task-cb" ${t.done ? 'checked' : ''} ${isRowReadOnly || t.dropped ? 'disabled' : ''}
          ${pastCheckLocked ? 'title="Past week — read-only for non-administrators"' : ''}
          onchange="ppToggleAllocationTask('${safeId}', event)" aria-label="Toggle task: ${escapeHtml(t.text)}" />
        <span class="pp-task-body">
          <span class="pp-task-txt ${txtCls} ${isRowReadOnly ? '' : 'cursor-text hover:underline'}" ${isRowReadOnly ? '' : `data-task-id="${safeId}" role="button" tabindex="0" onclick="ppOpenInlineTaskTextEdit(this.dataset.taskId, event)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();ppOpenInlineTaskTextEdit(this.dataset.taskId, event);}" onmousedown="event.stopPropagation()" title="Click to edit task text"`}>${wkTag}${escapeHtml(t.text)}</span>
          ${blockerLineHtml}
          ${rollNoteLineHtml}
          ${metaHtml}
          ${actionsHtml}
        </span>
        ${mobTaskMoreBtnHtml}
      </div>`;
    }).join('');

    const addBtnStyle = filledTheme
      ? `color:${filledTheme.commentText}; background-color:${filledTheme.chipBg};`
      : 'color:#4338ca; background-color:rgba(79,70,229,.08);';

    const existingDirectNote = (liveDb && typeof getCommentKey === 'function' && liveDb.comments)
      ? String(liveDb.comments[getCommentKey(deptId, projId, periodKey)] || '').trim()
      : '';

    const canAddTaskHere = !isLocked && !isPastPeriodLocked;
    const quickAddBtn = canAddTaskHere
      ? `<button type="button" class="pp-task-add-btn" style="${addBtnStyle}"
           onclick="ppOpenInlineTaskInput('${safeD}', '${safeP}', '${safePk}', event)" onmousedown="event.stopPropagation()"
           title="Add a weekly checkable task directly to this allocation">+ Task</button>`
      : '';

    const canEditNoteHere = !isLocked && !isPastPeriodLocked;
    const quickNoteBtn = canEditNoteHere
      ? `<button type="button" class="pp-note-add-btn" style="${addBtnStyle}"
           onclick="ppOpenInlineNoteInput('${safeD}', '${safeP}', '${safePk}', event)" onmousedown="event.stopPropagation()"
           title="${existingDirectNote ? 'Edit cell note inline' : 'Add a cell note inline'}">${existingDirectNote ? '&#9998; Note' : '+ Note'}</button>`
      : '';

    const inlineActionsPairHtml = (quickAddBtn || quickNoteBtn)
      ? `<span class="inline-flex items-center gap-1">${quickAddBtn}${quickNoteBtn}</span>`
      : '';

    const taskSize = (typeof ui !== 'undefined' && ui && (ui.noteSize === 'sm' || ui.noteSize === 'lg')) ? ui.noteSize : 'md';
    const missedTagHtml = missedCnt > 0 ? ` <span class="opacity-75">&middot; ${missedCnt} missed</span>` : '';
    const headerHtml = list.length
      ? `<div class="flex items-center justify-between gap-1 mb-1 pp-task-hdr font-bold" style="opacity:.82">
           <span>Tasks ${doneCnt}/${active.length}${missedTagHtml}</span>
           ${inlineActionsPairHtml}
         </div>`
      : '';

    if (!list.length) {
      if (isLocked || isPastPeriodLocked) return '';
      return `<div class="mt-1 space-y-1" data-pp-task-slot="${escapeHtml(containerKey)}" draggable="false" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
        <div class="flex items-center gap-1 desktop-hover-reveal opacity-0 group-hover/pill:opacity-100">${quickAddBtn}${quickNoteBtn}</div>
      </div>`;
    }

    const boxStyle = filledTheme
      ? `background-color:${filledTheme.commentBg}; border: 1px solid ${filledTheme.commentBorder}; color:${filledTheme.commentText};`
      : '';
    const boxCls = filledTheme
      ? `pp-cell-tasks pp-tasks-sz-${taskSize}`
      : `pp-cell-tasks pp-cell-tasks-accent pp-tasks-sz-${taskSize}`;

    return `<div class="${boxCls}" data-pp-task-slot="${escapeHtml(containerKey)}" style="${boxStyle}" draggable="false" onclick="event.stopPropagation()" onmousedown="event.stopPropagation()">
      ${headerHtml}
      <div class="pp-task-list">${rowsHtml}</div>
    </div>`;
  }

  /* Renders the compact Weekly Meeting Task Completion (Say-Do) bar & Meeting Filter pills above the Roadmap. */
  function ppRenderWeeklyTaskSummaryBar(db, periods, visibleDepts, visibleProjs) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks)) return '';
    const activeFilter = (typeof ui !== 'undefined' && ui && ui.taskFilter) || 'all';
    const deptIds = (visibleDepts || []).map(d => d.id);
    const projIds = (visibleProjs || []).map(p => p.id);
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, deptIds, projIds);
    const allStats = ppComputeWeeklyTaskStats(db, null, ui.timeUnit, deptIds, projIds);

    if (allStats.total === 0 && activeFilter === 'all') return '';

    const barColor = stats.sayDoPct >= 80 ? '#059669' : (stats.sayDoPct >= 50 ? '#d97706' : '#4f46e5');
    const filterBtn = (mode, label) => {
      const on = activeFilter === mode;
      return `<button type="button" onclick="ppSetTaskFilter('${mode}')" class="pp-saydo-pill pp-saydo-filter${on ? ' is-active' : ''}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
    };

    const basisLabel = stats.sayDoBasis === 'closed'
      ? (stats.closedWeeksCount === 1 && stats.lastWeek ? `Last Wk (${stats.lastWeek.split('-')[1] || stats.lastWeek}) Say-Do` : `Past ${stats.closedWeeksCount} Wks Say-Do`)
      : (stats.sayDoBasis === 'current' ? `This Wk (${stats.currentWeek.split('-')[1] || stats.currentWeek}) Progress` : 'Planned Tasks');

    const cwShort = stats.currentWeek.split('-')[1] || stats.currentWeek;
    const lwShort = stats.lastWeek ? (stats.lastWeek.split('-')[1] || stats.lastWeek) : '';
    const secondaryWeekPill = stats.sayDoBasis === 'closed' && stats.currentWeekTotal > 0
      ? `<span class="pp-saydo-pill" style="background:#f0fdfa;color:#0f766e;border-color:#99f6e4" title="Active tasks scheduled in This Week (${escapeHtml(stats.currentWeek)})">This Wk ${escapeHtml(cwShort)}: ${stats.currentWeekDone}/${stats.currentWeekTotal}</span>`
      : (stats.sayDoBasis !== 'closed' && stats.lastWeekTotal > 0
          ? `<span class="pp-saydo-pill" style="background:#fffbeb;color:#92400e;border-color:#fcd34d" title="Last Week (${escapeHtml(stats.lastWeek)}) closed commitment score">Last Wk ${escapeHtml(lwShort)} Say-Do: ${stats.lastWeekDone}/${stats.lastWeekTotal} (${stats.lastWeekSayDoPct}%)</span>`
          : '');

    const triageTotal = (allStats.rolledOpen || 0) + (allStats.blockedOpen || 0);
    const scopeDeptAttr = (typeof ui !== 'undefined' && ui && ui.filterDept && ui.filterDept !== 'all') ? `'${escapeHtml(ui.filterDept)}'` : `'all'`;
    const triageBtnHtml = triageTotal > 0
      ? `<button type="button" onclick="typeof ppOpenCarryOverTriageModal==='function'&&ppOpenCarryOverTriageModal(${scopeDeptAttr})"
          title="Open 60-second Carry-Over & Blocker Triage Queue"
          class="pp-saydo-pill pp-saydo-filter" style="background:#fffbeb;color:#92400e;border-color:#fcd34d">Triage (${triageTotal})</button>`
      : '';

    const sayDoBarCls = `pp-saydo-bar${mobileSayDoExpanded ? ' is-mob-open' : ''}${activeFilter !== 'all' ? ' has-active-filter' : ''}`;
    const mobToggleLabel = activeFilter !== 'all' ? `Filter: ${activeFilter}` : 'Filters';

    return `<div id="ppWeeklyTaskBar" class="${sayDoBarCls}" role="region" aria-label="Weekly meeting task completion summary">
      <div class="flex flex-wrap items-center justify-between gap-2 w-full md:w-auto">
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          <span class="font-extrabold text-slate-800 dark:text-slate-100 uppercase tracking-wide text-[10px]">&#9745; Weekly Tasks (Say-Do)</span>
          <span class="font-extrabold tabular-nums" title="${escapeHtml(basisLabel)}"><span class="hidden md:inline">${escapeHtml(basisLabel)}: </span>${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
          <div class="pp-saydo-mob-extra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.sayDoPct}" style="width:74px;height:7px;border-radius:9999px;background:#e2e8f0;overflow:hidden"><div style="width:${stats.sayDoPct}%;height:100%;background:${barColor}"></div></div>
          ${secondaryWeekPill ? `<span class="pp-saydo-mob-extra">${secondaryWeekPill}</span>` : ''}
          ${stats.open > 0 ? `<span class="pp-saydo-pill" style="background:#f1f5f9;color:#334155">${stats.open} open</span>` : ''}
          ${stats.missedOut > 0 ? `<span class="pp-saydo-pill pp-task-missed-badge pp-saydo-mob-extra" title="Tasks planned in this visible window that were not performed and rolled forward">&#8618; ${stats.missedOut} missed</span>` : ''}
          ${stats.rolledOpen > 0 ? `<span class="pp-saydo-pill pp-task-roll-1" title="Unchecked tasks automatically rolled from previous weeks">&#8635; ${stats.rolledOpen} rolled</span>` : ''}
          ${stats.agingOpen > 0 ? `<span class="pp-saydo-pill pp-task-roll-2 pp-saydo-mob-extra" title="Tasks rolled 2 or more consecutive weeks — review blockers">&#9888; ${stats.agingOpen} aging (&ge;2&times;)</span>` : ''}
          ${stats.blockedOpen > 0 ? `<span class="pp-saydo-pill pp-task-blocked-pill" title="Blocked open tasks requiring escalation or decision">${stats.blockedOpen} blocked</span>` : ''}
        </div>
        <div class="md:hidden flex items-center gap-1 shrink-0">
          ${triageBtnHtml}
          <button id="ppMobSayDoToggle" type="button" aria-expanded="${mobileSayDoExpanded ? 'true' : 'false'}" onclick="ppToggleMobileSayDoBar()"
            class="pp-saydo-pill pp-saydo-filter">${escapeHtml(mobToggleLabel)} &#9662;</button>
        </div>
      </div>
      <div class="pp-saydo-mob-extra flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter roadmap by tasks">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Meeting Filter:</span>
        ${filterBtn('all', 'All')}
        ${filterBtn('hasTasks', 'Has Tasks')}
        ${filterBtn('open', 'Open Only')}
        ${filterBtn('rolled', '&#8635; Rolled Only')}
        ${filterBtn('blocked', 'Blocked')}
        <span class="hidden md:inline-flex">${triageBtnHtml}</span>
      </div>
    </div>`;
  }

  /* Renders a compact per-row Tasks / Say-Do status block for Detailed Department & Project row headers in the Roadmap. */
  function ppRenderRowTaskSummaryHtml(db, periods, deptId, projId, visibleDeptIds, visibleProjIds) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return '';
    const dFilter = deptId ? [deptId] : visibleDeptIds;
    const pFilter = projId ? [projId] : visibleProjIds;
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, dFilter, pFilter);
    if (!stats || stats.activeTotal === 0) return '';

    const barCls = stats.sayDoPct >= 80 ? 'bg-emerald-500' : (stats.sayDoPct >= 50 ? 'bg-amber-500' : 'bg-indigo-500');
    const txtCls = stats.sayDoPct >= 80 ? 'text-emerald-700 font-bold' : (stats.sayDoPct >= 50 ? 'text-amber-700 font-bold' : 'text-indigo-700 font-bold');
    const rollPill = stats.rolledOpen > 0
      ? `<span class="pp-task-roll ${stats.agingOpen > 0 ? 'pp-task-roll-2' : 'pp-task-roll-1'}" title="${stats.rolledOpen} open task(s) rolled from prior week(s)${stats.agingOpen > 0 ? ` (${stats.agingOpen} aging ≥2×)` : ''}">&#8635;${stats.rolledOpen}</span>`
      : '';
    const missedPill = stats.missedOut > 0
      ? `<span class="pp-task-missed-badge" title="${stats.missedOut} unperformed task(s) rolled forward past this window">&#8618;${stats.missedOut}</span>`
      : '';
    const tip = `Weekly Tasks Say-Do: ${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)${stats.open > 0 ? `, ${stats.open} open` : ''}${stats.missedOut > 0 ? `, ${stats.missedOut} missed` : ''}${stats.rolledOpen > 0 ? `, ${stats.rolledOpen} rolled` : ''}`;

    return `<div class="mt-1.5 pp-row-task-summary" title="${escapeHtml(tip)}">
      <div class="flex items-center justify-between gap-1 text-[9px] leading-none mb-0.5">
        <span class="text-slate-500 uppercase font-semibold">&#9745; ${stats.sayDoBasis === 'closed' ? 'Say-Do' : 'Tasks'}</span>
        <span class="inline-flex items-center gap-1 tabular-nums ${txtCls}">
          <span>${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
          ${rollPill}${missedPill}
        </span>
      </div>
      <div class="w-full h-1 rounded-full bg-slate-200/80 overflow-hidden" aria-hidden="true">
        <div class="h-full ${barCls} rounded-full" style="width:${Math.min(100, stats.sayDoPct)}%"></div>
      </div>
    </div>`;
  }

  /* Refreshes open Cell Detail Modal (preserving unsaved note drafts) after an inline task mutation. */
  function refreshOpenCellDetailModalIfAny() {
    const root = typeof document !== 'undefined' ? document.getElementById('cellDetailModalRoot') : null;
    if (!root || !root.dataset || !root.dataset.cellRowId || !root.dataset.cellPeriodKey) return;
    if (typeof openCellDetailModal !== 'function') return;
    const rowId = root.dataset.cellRowId;
    const periodKey = root.dataset.cellPeriodKey;
    const drafts = new Map();
    root.querySelectorAll('.cell-comment-input').forEach(ta => {
      if (ta && ta.dataset && ta.dataset.commentDept && ta.dataset.commentProj) {
        drafts.set(`${ta.dataset.commentDept}::${ta.dataset.commentProj}`, ta.value);
      }
    });
    openCellDetailModal(rowId, periodKey);
    const nextRoot = document.getElementById('cellDetailModalRoot');
    if (nextRoot && drafts.size > 0) {
      nextRoot.querySelectorAll('.cell-comment-input').forEach(ta => {
        if (ta && ta.dataset && ta.dataset.commentDept && ta.dataset.commentProj) {
          const key = `${ta.dataset.commentDept}::${ta.dataset.commentProj}`;
          if (drafts.has(key)) ta.value = drafts.get(key);
        }
      });
    }
  }

  function stampDeptCheckInIfAvailable(deptId, db) {
    if (deptId && typeof ppRecordDeptCheckIn === 'function') {
      ppRecordDeptCheckIn(deptId, db);
    }
  }

  function ppToggleMobileSayDoBar() {
    mobileSayDoExpanded = !mobileSayDoExpanded;
    const bar = typeof document !== 'undefined' ? document.getElementById('ppWeeklyTaskBar') : null;
    if (bar) bar.classList.toggle('is-mob-open', mobileSayDoExpanded);
    const btn = typeof document !== 'undefined' ? document.getElementById('ppMobSayDoToggle') : null;
    if (btn) btn.setAttribute('aria-expanded', mobileSayDoExpanded ? 'true' : 'false');
    return mobileSayDoExpanded;
  }

  function ppToggleMobileTaskActions(btn, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (!btn || typeof btn.closest !== 'function') return false;
    const row = btn.closest('.pp-task-row');
    if (!row) return false;
    const open = row.classList.toggle('is-mob-actions-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    return open;
  }

  function ppHealthToggleMobTools() {
    healthMobToolsOpen = !healthMobToolsOpen;
    const card = typeof document !== 'undefined' ? document.getElementById('ppHealthTasksCard') : null;
    if (card) card.classList.toggle('is-mob-tools-open', healthMobToolsOpen);
    const btn = typeof document !== 'undefined' ? document.getElementById('ppHealthMobToolsBtn') : null;
    if (btn) btn.setAttribute('aria-expanded', healthMobToolsOpen ? 'true' : 'false');
    return healthMobToolsOpen;
  }

  /* ---------- Direct Interactive Actions ---------- */
  function ppSetTaskFilter(mode) {
    if (typeof ui === 'undefined' || !ui) return;
    ui.taskFilter = ['all', 'hasTasks', 'open', 'rolled', 'blocked'].includes(mode) ? mode : 'all';
    if (typeof renderAll === 'function') renderAll();
  }

  function ppGetDefaultTaskOwner(db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    let rawName = '';
    const sess = typeof ppGetAuthSession === 'function' ? ppGetAuthSession() : null;
    const uiName = (typeof ui !== 'undefined' && ui && typeof ui.userName === 'string') ? ui.userName.trim() : '';
    const adminName = (db && db.accessControl && typeof db.accessControl.adminName === 'string') ? db.accessControl.adminName.trim() : '';
    if (sess && sess.mode === 'locked') return '';
    if (sess && sess.mode === 'user') {
      rawName = String(sess.userName || '').trim() || uiName;
    } else if (sess && sess.mode === 'admin') {
      const sName = String(sess.userName || '').trim();
      rawName = (sName && sName !== 'Administrator')
        ? sName
        : ((adminName && adminName !== 'Administrator') ? adminName : (uiName || sName || adminName));
    } else {
      rawName = uiName || String((sess && sess.userName) || '').trim();
    }
    rawName = rawName.trim().slice(0, 80);
    if (!rawName) return '';
    const lower = rawName.toLowerCase();
    const list = (db && Array.isArray(db.peopleDirectory)) ? db.peopleDirectory : [];
    const matched = list.find(p => {
      if (!p) return false;
      const pName = String(p.name || '').trim().toLowerCase();
      const pCode = String(p.code || '').trim().toLowerCase();
      return (pName && pName === lower) || (pCode && pCode === lower);
    });
    return (matched && matched.name ? String(matched.name).trim() : rawName).slice(0, 80);
  }

  function ppAddAllocationTask(deptId, projId, periodKey, text, timeUnitOverride, meta = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const cleanText = String(text || '').trim().slice(0, 300);
    if (!cleanText) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return null;
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];

    const unit = timeUnitOverride || (typeof ui !== 'undefined' && ui ? ui.timeUnit : 'week');
    const wk = ppResolveTaskWeekForPeriod(periodKey, unit);
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(wk)) {
      if (typeof showToast === 'function') showToast('Only Administrators can allocate tasks to past weeks.', 'warning');
      return null;
    }
    const nowIso = new Date().toISOString();

    if (typeof pushUndoState === 'function') pushUndoState('Add Weekly Task');
    ppAutoRolloverAllocationTasks(db);

    const safeMeta = (meta && typeof meta === 'object') ? meta : {};
    const hasExplicitOwner = Object.prototype.hasOwnProperty.call(safeMeta, 'owner');
    const rawOwner = hasExplicitOwner ? safeMeta.owner : ppGetDefaultTaskOwner(db);
    const owner = String(rawOwner || '').trim().slice(0, 80);
    const blocked = Boolean(safeMeta.blocked);
    const blockerNote = String(safeMeta.blockerNote || '').trim().slice(0, 200);
    const carryReason = String(safeMeta.carryReason || '').trim().slice(0, 200);

    const task = {
      id: typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      deptId: String(deptId),
      projectId: String(projId),
      originWeek: wk,
      currentWeek: wk,
      text: cleanText,
      done: false,
      doneAt: '',
      doneWeek: '',
      rollCount: 0,
      dropped: false,
      ...(owner ? { owner } : {}),
      ...(blocked ? { blocked: true } : {}),
      ...(blockerNote ? { blockerNote } : {}),
      ...(carryReason ? { carryReason } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (typeof ppRecordSessionNewCellAllocIfEmpty === 'function') {
      ppRecordSessionNewCellAllocIfEmpty(deptId, projId, wk, 'week', db);
      if (unit === 'month' && periodKey) ppRecordSessionNewCellAllocIfEmpty(deptId, projId, periodKey, 'month', db);
    }
    db.allocationTasks.push(task);
    if (typeof ppRecordSessionNewTask === 'function') ppRecordSessionNewTask(task.id);
    stampDeptCheckInIfAvailable(deptId, db);

    const d = (db.departments || []).find(x => x.id === deptId);
    const p = (db.projects || []).find(x => x.id === projId);
    const entity = `${d ? d.code : deptId} \u2192 ${p ? p.code : projId}`;
    const addDetails = [
      { field: 'Task', before: '', after: cleanText },
      { field: 'Week', before: '', after: wk },
      ...(owner ? [{ field: 'Owner', before: '', after: owner }] : []),
      ...(blocked ? [{ field: 'Blocked', before: 'No', after: blockerNote ? `Yes (${blockerNote})` : 'Yes' }] : []),
    ];
    const logged = logTaskChange(`Added task [${d ? d.code : deptId} -> ${p ? p.code : projId} · ${wk}]: ${cleanText.slice(0, 80)}`, entity, addDetails);
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppAdminCheckMissedTask(taskId, missedWeekKey, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    if (!ppIsAdminForTaskRules()) {
      if (typeof showToast === 'function') showToast('Only Administrators can check past (missed) tasks.', 'warning');
      if (typeof renderAll === 'function') renderAll();
      return null;
    }
    if (!isValidWeekKey(missedWeekKey)) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    if (typeof pushUndoState === 'function') pushUndoState('Complete Past (Missed) Task');
    const nowIso = new Date().toISOString();
    const prevWeek = task.currentWeek;
    task.done = true;
    task.dropped = false;
    task.currentWeek = missedWeekKey;
    task.doneWeek = missedWeekKey;
    task.doneAt = nowIso;
    task.updatedAt = nowIso;
    task.rollCount = Math.max(0, ppWeeksBetweenIsoWeeks(task.originWeek, missedWeekKey));
    stampDeptCheckInIfAvailable(task.deptId, db);

    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(
      `Admin completed past (missed) task in ${missedWeekKey}: ${task.text.slice(0, 80)}`,
      entity,
      [
        { field: 'Status', before: `Missed (${prevWeek})`, after: `Done (${missedWeekKey})` },
        { field: 'Week', before: prevWeek, after: missedWeekKey },
      ]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppToggleAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;

    // Check past-week RBAC before auto-rollover mutates currentWeek
    const rawTask = db.allocationTasks.find(t => t && t.id === taskId);
    if (rawTask && !ppIsAdminForTaskRules() && ppIsPastTaskWeek(rawTask.currentWeek)) {
      if (typeof showToast === 'function') showToast('Only Administrators can check or reopen tasks in past weeks.', 'warning');
      if (typeof renderAll === 'function') renderAll();
      return null;
    }

    ppAutoRolloverAllocationTasks(db);
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    if (typeof pushUndoState === 'function') pushUndoState(task.done ? 'Reopen Task' : 'Complete Task');
    const nowIso = new Date().toISOString();
    const nowWk = safeTodayWeek();
    task.done = !task.done;
    task.dropped = false;
    task.updatedAt = nowIso;
    if (task.done) {
      task.doneAt = nowIso;
      task.doneWeek = nowWk;
    } else {
      task.doneAt = '';
      task.doneWeek = '';
      // If reopening a past-week task, auto-roll it forward immediately
      ppAutoRolloverAllocationTasks(db, nowWk);
    }
    stampDeptCheckInIfAvailable(task.deptId, db);

    const wasDone = Boolean(task.done);
    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(
      `${task.done ? 'Completed' : 'Reopened'} task (${task.currentWeek}${task.rollCount ? ` \u21bb${task.rollCount}` : ''}): ${task.text.slice(0, 80)}`,
      entity,
      [
        { field: 'Status', before: wasDone ? 'Open' : 'Done', after: task.done ? 'Done' : 'Open' },
        { field: 'Week', before: '', after: task.currentWeek },
      ]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppToggleDropAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;

    const rawTask = db.allocationTasks.find(t => t && t.id === taskId);
    if (rawTask && !ppIsAdminForTaskRules() && ppIsPastTaskWeek(rawTask.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can drop or restore past tasks.', 'warning');
      return null;
    }

    ppAutoRolloverAllocationTasks(db);
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;

    if (typeof pushUndoState === 'function') pushUndoState(task.dropped ? 'Restore Task' : 'Drop Task');
    task.dropped = !task.dropped;
    if (task.dropped) {
      task.done = false;
      task.doneAt = '';
      task.doneWeek = '';
    } else {
      ppAutoRolloverAllocationTasks(db);
    }
    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);

    const wasDropped = Boolean(task.dropped);
    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(
      `${task.dropped ? 'Dropped' : 'Restored'} task (${task.currentWeek}): ${task.text.slice(0, 80)}`,
      entity,
      [{ field: 'Status', before: wasDropped ? 'Open' : 'Dropped', after: task.dropped ? 'Dropped' : 'Open' }]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppUpdateAllocationTaskMeta(taskId, patch = {}) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !patch || typeof patch !== 'object') return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return null;
    }

    let changed = false;
    const metaDetails = [];
    const applyStr = (field, label, maxLen) => {
      if (!Object.prototype.hasOwnProperty.call(patch, field)) return false;
      const next = String(patch[field] || '').trim().slice(0, maxLen);
      const prev = String(task[field] || '');
      if (next === prev) return false;
      if (next) task[field] = next;
      else delete task[field];
      metaDetails.push({ field: label, before: prev || '—', after: next || '—' });
      return true;
    };

    if (typeof pushUndoState === 'function') pushUndoState('Update Task Metadata');
    if (applyStr('owner', 'Owner', 80)) changed = true;
    if (applyStr('blockerNote', 'Blocker Note', 200)) changed = true;
    if (applyStr('carryReason', 'Carry-Over Reason', 200)) changed = true;
    if (Object.prototype.hasOwnProperty.call(patch, 'blocked')) {
      const nextBlk = Boolean(patch.blocked);
      const prevBlk = Boolean(task.blocked);
      if (prevBlk !== nextBlk) {
        if (nextBlk) task.blocked = true;
        else {
          delete task.blocked;
          if (!Object.prototype.hasOwnProperty.call(patch, 'blockerNote') && task.blockerNote) {
            metaDetails.push({ field: 'Blocker Note', before: task.blockerNote, after: '—' });
            delete task.blockerNote;
          }
        }
        metaDetails.push({ field: 'Blocked', before: prevBlk ? 'Yes' : 'No', after: nextBlk ? 'Yes' : 'No' });
        changed = true;
      }
    }
    if (!changed) return task;

    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);
    const tag = task.blocked ? ' [BLOCKED]' : (task.owner ? ` [@${task.owner}]` : '');
    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(`Updated task metadata${tag}: ${task.text.slice(0, 80)}`, entity, metaDetails);
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppDeferAllocationTask(taskId, weeksDelta = 1) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task || task.done || task.dropped) return null;

    const delta = Math.max(1, Math.min(12, parseInt(weeksDelta, 10) || 1));
    const nowWk = safeTodayWeek();
    const baseWk = (isValidWeekKey(task.currentWeek) && ppWeeksBetweenIsoWeeks(nowWk, task.currentWeek) > 0)
      ? task.currentWeek
      : nowWk;
    const targetWk = typeof addWeeksToWeekKey === 'function' ? addWeeksToWeekKey(baseWk, delta) : baseWk;
    if (!isValidWeekKey(targetWk) || targetWk === task.currentWeek) return task;
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(targetWk)) {
      if (typeof showToast === 'function') showToast('Only Administrators can move tasks into past weeks.', 'warning');
      return null;
    }

    if (typeof pushUndoState === 'function') pushUndoState('Defer Weekly Task');
    const prevWk = task.currentWeek;
    task.currentWeek = targetWk;
    task.updatedAt = new Date().toISOString();
    stampDeptCheckInIfAvailable(task.deptId, db);

    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(
      `Deferred task (${prevWk} -> ${targetWk}): ${task.text.slice(0, 80)}`,
      entity,
      [{ field: 'Target Week', before: prevWk, after: targetWk }]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppUpdateAllocationTaskText(taskId, newText) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const clean = String(newText || '').trim().slice(0, 300);
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !clean) return null;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return null;
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return null;
    }
    if (task.text === clean) return task;
    if (typeof pushUndoState === 'function') pushUndoState('Edit Task');
    const prevText = task.text;
    task.text = clean;
    task.updatedAt = new Date().toISOString();
    const d = (db.departments || []).find(x => x.id === task.deptId);
    const p = (db.projects || []).find(x => x.id === task.projectId);
    const entity = `${d ? d.code : task.deptId} \u2192 ${p ? p.code : task.projectId}`;
    const logged = logTaskChange(
      `Edited task (${task.currentWeek}): ${clean.slice(0, 80)}`,
      entity,
      [{ field: 'Task Text', before: prevText, after: clean }]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return task;
  }

  function ppDeleteAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return false;
    const idx = db.allocationTasks.findIndex(t => t && t.id === taskId);
    if (idx < 0) return false;
    const removed = db.allocationTasks[idx];
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(removed.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can delete past tasks.', 'warning');
      return false;
    }
    if (typeof pushUndoState === 'function') pushUndoState('Delete Task');
    db.allocationTasks.splice(idx, 1);
    const d = (db.departments || []).find(x => x.id === removed.deptId);
    const p = (db.projects || []).find(x => x.id === removed.projectId);
    const entity = `${d ? d.code : removed.deptId} \u2192 ${p ? p.code : removed.projectId}`;
    const logged = logTaskChange(
      `Deleted task (${removed.currentWeek}): ${removed.text.slice(0, 80)}`,
      entity,
      [{ field: 'Deleted Task', before: removed.text, after: '' }]
    );
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return true;
  }

  function ppConfirmDeleteAllocationTask(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks)) return false;
    const task = db.allocationTasks.find(t => t && t.id === taskId);
    if (!task) return false;
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can delete past tasks.', 'warning');
      return false;
    }
    const msg = `Permanently remove "${task.text}"?\n\nThis removes the task from this allocation and Say-Do history (Undo is available).`;
    if (typeof openConfirmModal === 'function') {
      openConfirmModal('Remove Weekly Task', msg, 'Remove Task', () => ppDeleteAllocationTask(taskId), { tone: 'danger' });
      return true;
    }
    if (typeof ppConfirmAction === 'function') {
      Promise.resolve(ppConfirmAction({
        title: 'Remove Weekly Task',
        message: msg,
        confirmLabel: 'Remove Task',
        tone: 'danger',
      })).then(ok => { if (ok) ppDeleteAllocationTask(taskId); });
      return true;
    }
    if (typeof globalThis.confirm === 'function' ? globalThis.confirm(msg) : false) {
      return ppDeleteAllocationTask(taskId);
    }
    return false;
  }

  /* Inline quick-add input directly inside the Roadmap cell card or Cell Detail Modal */
  function ppOpenInlineTaskInput(deptId, projId, periodKey, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (!ppIsAdminForTaskRules() && ppIsPastPeriodForTasks(periodKey, typeof ui !== 'undefined' && ui ? ui.timeUnit : 'week')) {
      if (typeof showToast === 'function') showToast('Only Administrators can allocate tasks to past weeks.', 'warning');
      return false;
    }
    const slotKey = `${deptId}::${projId}::${periodKey}`;
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    const slot = (triggerEl && typeof triggerEl.closest === 'function' && triggerEl.closest('[data-pp-task-slot]'))
      || document.querySelector(`[data-pp-task-slot="${CSS.escape(slotKey)}"]`);
    if (!slot) {
      if (typeof openAllocationModal === 'function') openAllocationModal(deptId, projId, periodKey);
      return;
    }
    const existingInput = slot.querySelector('.pp-task-quick-input:not(.pp-note-quick-ta)');
    if (existingInput) { existingInput.focus(); return; }

    const wrap = document.createElement('div');
    wrap.className = 'pp-task-quick-wrap';
    wrap.setAttribute('onclick', 'event.stopPropagation()');
    wrap.setAttribute('onmousedown', 'event.stopPropagation()');

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'pp-task-quick-input';
    inp.placeholder = 'New weekly task... (Enter)';
    inp.maxLength = 300;
    inp.setAttribute('aria-label', 'New weekly task');

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'pp-task-quick-save';
    saveBtn.textContent = 'Add';

    const commitInline = () => {
      const val = inp.value.trim();
      if (!val) { wrap.remove(); return; }
      ppAddAllocationTask(deptId, projId, periodKey, val);
    };

    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commitInline(); }
      else if (e.key === 'Escape') { e.preventDefault(); wrap.remove(); }
    });
    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); commitInline(); });

    wrap.appendChild(inp);
    wrap.appendChild(saveBtn);
    slot.appendChild(wrap);
    inp.focus();
  }

  function ppInlineToggleTaskBlocked(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (!task) return null;
    if (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return null;
    }
    return ppUpdateAllocationTaskMeta(taskId, { blocked: !task.blocked });
  }

  function ppOpenInlineTaskOwnerMenu(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (task && !ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return false;
    }
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    if (!task || !triggerEl || !triggerEl.parentElement) return false;

    const existingSel = triggerEl.parentElement.querySelector('select.pp-task-inline-select');
    if (existingSel) { existingSel.focus(); return true; }

    const sel = document.createElement('select');
    sel.className = 'pp-task-inline-select';
    sel.setAttribute('aria-label', `Assign owner for ${task.text || 'task'}`);
    sel.innerHTML = buildOwnerOptionsHtml(db, task.owner || '', task.deptId);

    const stopEv = (e) => e.stopPropagation();
    sel.addEventListener('click', stopEv);
    sel.addEventListener('mousedown', stopEv);

    let committed = false;
    const restoreBtn = () => {
      if (sel.parentElement) sel.replaceWith(triggerEl);
    };
    sel.addEventListener('change', (e) => {
      e.stopPropagation();
      committed = true;
      ppUpdateAllocationTaskMeta(taskId, { owner: sel.value });
    });
    sel.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); committed = true; restoreBtn(); }
    });
    sel.addEventListener('blur', () => {
      if (!committed) restoreBtn();
    });

    triggerEl.replaceWith(sel);
    sel.focus();
    return true;
  }

  function openInlineTaskMetaNoteEditor(taskId, ev, opts) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (task && !ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return false;
    }
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    const containerEl = (triggerEl && typeof triggerEl.closest === 'function' && triggerEl.closest('.pp-task-body, td')) || null;
    if (!task || !containerEl) return false;

    const { field, dataAttr, placeholder, ariaLabel, includeBlockedTrue } = opts;
    const existing = containerEl.querySelector(`.pp-task-quick-input[${dataAttr}="1"]`);
    if (existing) { existing.focus(); return true; }

    const wrap = document.createElement('div');
    wrap.className = 'pp-task-quick-wrap';
    wrap.setAttribute('onclick', 'event.stopPropagation()');
    wrap.setAttribute('onmousedown', 'event.stopPropagation()');

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'pp-task-quick-input';
    inp.setAttribute(dataAttr, '1');
    inp.maxLength = 200;
    inp.value = task[field] || '';
    inp.placeholder = placeholder;
    inp.setAttribute('aria-label', ariaLabel);

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'pp-task-quick-save';
    saveBtn.textContent = 'Save';

    const commit = () => {
      const val = inp.value.trim();
      wrap.remove();
      const patch = { [field]: val };
      if (includeBlockedTrue) patch.blocked = true;
      ppUpdateAllocationTaskMeta(taskId, patch);
    };

    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); wrap.remove(); }
    });
    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); commit(); });

    wrap.appendChild(inp);
    wrap.appendChild(saveBtn);
    triggerEl.insertAdjacentElement('afterend', wrap);
    inp.focus();
    return true;
  }

  function ppOpenInlineTaskBlockerNote(taskId, ev) {
    return openInlineTaskMetaNoteEditor(taskId, ev, {
      field: 'blockerNote',
      dataAttr: 'data-pp-blocker-edit',
      placeholder: 'Blocker dependency / escalation...',
      ariaLabel: 'Edit blocker note',
      includeBlockedTrue: true,
    });
  }

  function ppOpenInlineTaskRollNote(taskId, ev) {
    return openInlineTaskMetaNoteEditor(taskId, ev, {
      field: 'carryReason',
      dataAttr: 'data-pp-rollnote-edit',
      placeholder: 'Why rolled / next step...',
      ariaLabel: 'Edit rolled note',
      includeBlockedTrue: false,
    });
  }

  function ppSaveInlineCellNote(deptId, projId, periodKey, text) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !deptId || !projId || !periodKey) return false;
    const noteUnit = /^\d{4}-\d{2}$/.test(String(periodKey)) ? 'month' : 'week';
    if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, noteUnit)) {
      if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit past notes');
      return false;
    }
    if (typeof getCommentKey !== 'function' || typeof setCellProjectComment !== 'function') return false;

    const cKey = getCommentKey(deptId, projId, periodKey);
    const prev = String((db.comments && db.comments[cKey]) || '').trim();
    const next = String(text || '').trim();
    if (prev === next) return false;

    if (typeof pushUndoState === 'function') pushUndoState('Update Cell Note');
    if (setCellProjectComment(deptId, projId, periodKey, next, db) === false) return false;
    const d = (db.departments || []).find(x => x && x.id === deptId);
    const p = (db.projects || []).find(x => x && x.id === projId);
    const dCode = d ? d.code : deptId;
    const pCode = p ? p.code : projId;
    const entity = `${dCode} \u2192 ${pCode}`;
    const summary = next
      ? `${prev ? 'Updated' : 'Added'} note [${dCode} -> ${pCode} · ${periodKey}]: ${next.slice(0, 80)}`
      : `Cleared note [${dCode} -> ${pCode} · ${periodKey}]`;
    let logged = false;
    if (typeof recordChange === 'function') {
      recordChange('Comment', summary, {
        entity,
        details: [{ field: 'Note', before: prev || '—', after: next || '—' }],
      });
      logged = true;
    }
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    return true;
  }

  function ppOpenInlineTaskTextEdit(taskId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (task && !ppIsAdminForTaskRules() && ppIsPastTaskWeek(task.currentWeek)) {
      if (typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can edit past tasks.', 'warning');
      return false;
    }
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    if (!task || !triggerEl || !triggerEl.parentElement) return false;

    const existing = triggerEl.parentElement.querySelector('.pp-task-text-edit-wrap');
    if (existing) {
      const exInp = existing.querySelector('input');
      if (exInp && typeof exInp.focus === 'function') exInp.focus();
      return true;
    }

    const parentCard = triggerEl.closest ? triggerEl.closest('.matrix-card[draggable="true"]') : null;
    if (parentCard) parentCard.setAttribute('draggable', 'false');
    const restoreDraggable = () => { if (parentCard) parentCard.setAttribute('draggable', 'true'); };

    const wrap = document.createElement('div');
    wrap.className = 'pp-task-quick-wrap pp-task-text-edit-wrap';
    wrap.setAttribute('onclick', 'event.stopPropagation()');
    wrap.setAttribute('onmousedown', 'event.stopPropagation()');

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'pp-task-quick-input';
    inp.maxLength = 300;
    inp.value = task.text || '';
    inp.setAttribute('aria-label', 'Edit task text');

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'pp-task-quick-save';
    saveBtn.textContent = 'Save';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'pp-task-action-pill';
    cancelBtn.textContent = '\u00d7';
    cancelBtn.title = 'Cancel';

    let closed = false;
    const restoreTrigger = () => {
      if (closed) return;
      closed = true;
      restoreDraggable();
      if (wrap.parentElement) wrap.replaceWith(triggerEl);
    };
    const commit = () => {
      const next = inp.value.trim();
      if (!next || next === task.text) {
        restoreTrigger();
        return;
      }
      closed = true;
      restoreDraggable();
      ppUpdateAllocationTaskText(taskId, next);
    };

    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); restoreTrigger(); }
    });
    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); commit(); });
    cancelBtn.addEventListener('click', (e) => { e.stopPropagation(); restoreTrigger(); });

    wrap.appendChild(inp);
    wrap.appendChild(saveBtn);
    wrap.appendChild(cancelBtn);
    triggerEl.replaceWith(wrap);
    inp.focus();
    if (typeof inp.select === 'function') inp.select();
    return true;
  }

  function ppOpenInlineNoteInput(deptId, projId, periodKey, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    const noteUnit = /^\d{4}-\d{2}$/.test(String(periodKey || '')) ? 'month' : 'week';
    if (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(periodKey, noteUnit)) {
      if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit past notes');
      return false;
    }

    const slotKey = `${deptId}::${projId}::${periodKey}`;
    const triggerEl = (ev && (ev.currentTarget || ev.target)) || null;
    const isNoteBtn = Boolean(triggerEl && triggerEl.classList && triggerEl.classList.contains('pp-note-add-btn'));
    const cardRoot = triggerEl && typeof triggerEl.closest === 'function' ? triggerEl.closest('.matrix-card, .rounded-xl') : null;
    const slot = (triggerEl && typeof triggerEl.closest === 'function' && triggerEl.closest('[data-pp-task-slot]'))
      || (cardRoot && cardRoot.querySelector ? cardRoot.querySelector('[data-pp-task-slot]') : null)
      || document.querySelector(`[data-pp-task-slot="${CSS.escape(slotKey)}"]`);
    if (!slot && !triggerEl) {
      if (typeof openAllocationModal === 'function') openAllocationModal(deptId, projId, periodKey);
      return false;
    }
    const hostEl = slot || triggerEl.parentElement || triggerEl;

    const existingWrap = hostEl.querySelector('.pp-note-quick-wrap');
    if (existingWrap) {
      if (isNoteBtn && existingWrap.getAttribute('data-pp-note-pk') === periodKey) {
        existingWrap.remove();
        return true;
      }
      if (existingWrap.getAttribute('data-pp-note-pk') === periodKey) {
        const exTa = existingWrap.querySelector('textarea');
        if (exTa && typeof exTa.focus === 'function') exTa.focus();
        return true;
      }
      existingWrap.remove();
    }

    const parentCard = (slot || triggerEl)?.closest ? (slot || triggerEl).closest('.matrix-card[draggable="true"]') : null;
    if (parentCard) parentCard.setAttribute('draggable', 'false');
    const restoreDraggable = () => { if (parentCard) parentCard.setAttribute('draggable', 'true'); };

    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const curNote = (db && typeof getCommentKey === 'function' && db.comments)
      ? String(db.comments[getCommentKey(deptId, projId, periodKey)] || '').trim()
      : '';

    const wrap = document.createElement('div');
    wrap.className = 'pp-note-quick-wrap';
    wrap.setAttribute('data-pp-note-pk', periodKey);
    wrap.setAttribute('onclick', 'event.stopPropagation()');
    wrap.setAttribute('onmousedown', 'event.stopPropagation()');

    if (typeof ui !== 'undefined' && ui && ui.timeUnit === 'month' && /W\d{2}$/.test(String(periodKey || ''))) {
      const subLbl = document.createElement('div');
      subLbl.className = 'text-[9.5px] font-bold text-indigo-600 mb-0.5';
      subLbl.textContent = `Editing ${periodKey} note`;
      wrap.appendChild(subLbl);
    }

    const ta = document.createElement('textarea');
    ta.rows = 2;
    ta.className = 'pp-task-quick-input pp-note-quick-ta';
    ta.setAttribute('data-bullet-notes', 'true');
    if (ta.dataset) ta.dataset.bulletNotes = 'true';
    ta.value = curNote;
    ta.placeholder = 'Note for this cell (start line with "- " for bullets; Ctrl+Enter saves)...';
    ta.maxLength = 800;
    ta.setAttribute('aria-label', 'Cell note');

    const actRow = document.createElement('div');
    actRow.className = 'pp-note-quick-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'pp-task-quick-save';
    saveBtn.textContent = 'Save Note';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'pp-task-action-pill';
    cancelBtn.textContent = 'Cancel';

    const closeWrap = () => { restoreDraggable(); wrap.remove(); };
    const commitNote = (valOverride) => {
      const nextVal = valOverride !== undefined ? valOverride : ta.value;
      restoreDraggable();
      const saved = ppSaveInlineCellNote(deptId, projId, periodKey, nextVal);
      if (!saved) wrap.remove();
    };

    ta.addEventListener('click', (e) => e.stopPropagation());
    ta.addEventListener('mousedown', (e) => e.stopPropagation());
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); commitNote(); }
      else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeWrap(); }
    });
    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); commitNote(); });
    cancelBtn.addEventListener('click', (e) => { e.stopPropagation(); closeWrap(); });

    if (curNote) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'pp-task-action-pill';
      clearBtn.textContent = 'Clear';
      clearBtn.addEventListener('click', (e) => { e.stopPropagation(); commitNote(''); });
      actRow.appendChild(clearBtn);
    }
    actRow.appendChild(cancelBtn);
    actRow.appendChild(saveBtn);

    wrap.appendChild(ta);
    wrap.appendChild(actRow);
    hostEl.appendChild(wrap);
    ta.focus();
    return true;
  }

  /* ---------- Allocation Modal Task Editor ---------- */
  function ppRenderAllocModalTasks() {
    injectTaskStyles();
    const wrap = document.getElementById('mAllocTasksWrap');
    if (!wrap) return;
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!deptId || !projId || !pk || !db) { wrap.innerHTML = ''; return; }

    ppAutoRolloverAllocationTasks(db);
    const tasks = ppGetCellTasks(deptId, projId, pk, ui.timeUnit, db);
    const liveTasks = tasks.filter(t => !t.isMissedTrace);
    const ctxKey = `${deptId}::${projId}::${pk}`;
    if (ctxKey !== modalTaskContextKey) {
      modalTaskContextKey = ctxKey;
      modalTaskSelectMode = false;
      modalSelectedTaskIds = new Set();
    }
    const liveIdSet = new Set(liveTasks.map(t => t.id));
    Array.from(modalSelectedTaskIds).forEach(id => { if (!liveIdSet.has(id)) modalSelectedTaskIds.delete(id); });
    if (liveTasks.length < 2) {
      modalTaskSelectMode = false;
      modalSelectedTaskIds.clear();
    }
    const active = tasks.filter(t => t.isMissedTrace || !t.dropped);
    const doneCnt = active.filter(t => !t.isMissedTrace && t.done).length;
    const rolledOpenCnt = liveTasks.filter(t => !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0).length;
    const blockedOpenCnt = liveTasks.filter(t => !t.done && !t.dropped && Boolean(t.blocked)).length;
    const targetWk = ppResolveTaskWeekForPeriod(pk, ui.timeUnit);
    const isAdminUserModal = ppIsAdminForTaskRules();
    const isPastTargetModal = ppIsPastTaskWeek(targetWk);
    const isModalPastRO = !isAdminUserModal && (isPastTargetModal || (typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(pk, ui.timeUnit)));
    const allLiveSelected = liveTasks.length > 0 && liveTasks.every(t => modalSelectedTaskIds.has(t.id));

    const rowsHtml = tasks.length
      ? tasks.map(t => {
          if (t.isMissedTrace) {
            const safeId = escapeHtml(t.id);
            const missedWk = String(t.missedInWeek || targetWk || '');
            const safeMissedWk = escapeHtml(missedWk);
            const destShort = String(t.rolledToWeek || t.currentWeek || '').split('-')[1] || t.currentWeek || '';
            const traceSub = t.done
              ? `Not performed in ${missedWk} • Rolled to ${t.currentWeek} (completed)`
              : `Not performed in ${missedWk} • Rolled to ${t.currentWeek} (↻${t.rollCount || 1})`;
            const missedCtrl = (isAdminUserModal && t.id && isValidWeekKey(missedWk))
              ? `<input type="checkbox" class="pp-task-cb pp-task-cb-missed-admin shrink-0" data-missed-task-id="${safeId}" data-missed-week="${safeMissedWk}"
                   onchange="ppAdminCheckMissedTask(this.dataset.missedTaskId, this.dataset.missedWeek, event)"
                   title="Admin: mark this missed task completed in ${safeMissedWk}" aria-label="Admin complete missed task: ${escapeHtml(t.text)}" />`
              : `<span class="pp-task-missed-icon" aria-hidden="true">&#8618;</span>`;
            return `<div class="flex items-center gap-2 p-2 rounded-xl border border-dashed border-rose-200 bg-rose-50/40 dark:bg-rose-950/20 dark:border-rose-900/50 opacity-85">
              ${missedCtrl}
              <div class="flex-1 min-w-0">
                <div class="text-xs font-medium italic text-slate-700 dark:text-slate-300 break-words">${escapeHtml(t.text)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(traceSub)}</div>
              </div>
              <span class="pp-task-missed-badge">Missed &rarr; ${escapeHtml(destShort)}</span>
            </div>`;
          }
          const safeId = escapeHtml(t.id);
          const pastCheckLocked = isModalPastRO || (!isAdminUserModal && ppIsPastTaskWeek(t.currentWeek));
          const originNote = t.rollCount > 0 ? `Started ${t.originWeek} • Rolled ${t.rollCount}×` : `Origin ${t.originWeek}`;
          const selChecked = modalSelectedTaskIds.has(t.id);
          const isRolledOpen = !t.done && !t.dropped && (Number(t.rollCount) || 0) > 0;
          const showMetaRow = !t.dropped;
          const showRollReason = isRolledOpen || (!t.done && !t.dropped && Boolean(t.carryReason));
          const cardToneCls = selChecked
            ? 'border-rose-300 bg-rose-50/50 dark:bg-rose-950/20'
            : (t.blocked && !t.done && !t.dropped
                ? 'border-rose-200 bg-rose-50/25 dark:bg-slate-900 dark:border-rose-800/70'
                : (isRolledOpen
                    ? 'border-amber-300 bg-amber-50/45 dark:bg-amber-950/20 dark:border-amber-800/70'
                    : 'border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700'));
          return `<div class="p-2 rounded-xl border space-y-1.5 ${cardToneCls}">
            <div class="flex items-center gap-2">
              ${modalTaskSelectMode && !pastCheckLocked ? `<input type="checkbox" data-pp-sel-task="${safeId}" ${selChecked ? 'checked' : ''} onchange="ppModalToggleTaskSelect('${safeId}', this.checked)" aria-label="Select task for bulk delete" class="w-3.5 h-3.5 rounded cursor-pointer shrink-0" style="accent-color:#e11d48" />` : ''}
              <input type="checkbox" class="pp-task-cb${pastCheckLocked ? ' opacity-50 cursor-not-allowed' : ''}" ${t.done ? 'checked' : ''} ${t.dropped || pastCheckLocked ? 'disabled' : `onchange="ppModalToggleTask('${safeId}')"`}
                ${pastCheckLocked ? 'title="Past week — read-only for non-administrators"' : ''}
                aria-label="Toggle task completion" />
              <div class="flex-1 min-w-0">
                <input type="text" value="${escapeHtml(t.text)}" ${pastCheckLocked ? 'disabled readonly' : `onchange="ppModalUpdateTaskText('${safeId}', this.value)"`}
                  class="w-full bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none ${pastCheckLocked ? 'cursor-not-allowed' : 'focus:underline'} ${t.done || t.dropped ? 'line-through opacity-60' : ''}" />
                <div class="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                  <span>${escapeHtml(originNote)}</span>
                  ${t.dropped ? '<span class="px-1 rounded bg-slate-100 text-slate-600 font-bold">Dropped</span>' : ''}
                  ${pastCheckLocked ? '<span class="px-1 rounded bg-amber-50 border border-amber-200 text-amber-800 font-bold">Read-only</span>' : ''}
                </div>
              </div>
              ${renderRollBadgeHtml(t)}
              ${!pastCheckLocked && !t.done && !t.dropped ? `<button type="button" onclick="ppModalDeferTask('${safeId}')" title="Defer task to Next Week"
                class="px-1.5 py-1 rounded-lg text-[10px] font-bold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:text-indigo-300 shrink-0">Next Wk &rarr;</button>` : ''}
              ${!pastCheckLocked ? `<button type="button" onclick="ppModalToggleDropTask('${safeId}')" title="${t.dropped ? 'Restore task so it tracks again' : 'Drop/cancel task so it stops rolling over'}"
                class="px-1.5 py-1 rounded-lg text-[10px] font-bold border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 shrink-0">${t.dropped ? 'Restore' : 'Drop'}</button>` : ''}
              ${!pastCheckLocked ? `<button type="button" onclick="ppModalDeleteTask('${safeId}')" title="Delete task permanently" aria-label="Delete task"
                class="w-6 h-6 rounded-lg text-rose-600 hover:bg-rose-50 font-bold flex items-center justify-center shrink-0">&times;</button>` : ''}
            </div>
            ${showMetaRow ? `<div class="flex flex-wrap items-center gap-1.5 pl-5 text-[10px]">
              <select aria-label="Task owner" ${pastCheckLocked ? 'disabled' : `onchange="ppModalUpdateTaskMeta('${safeId}', { owner: this.value })"`}
                class="px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-semibold max-w-[165px] ${pastCheckLocked ? 'opacity-75 cursor-not-allowed' : ''}">
                ${buildOwnerOptionsHtml(db, t.owner || '', t.deptId)}
              </select>
              ${!pastCheckLocked && !t.done ? `<button type="button" onclick="ppModalToggleTaskBlocked('${safeId}')" aria-pressed="${t.blocked ? 'true' : 'false'}"
                class="px-1.5 py-0.5 rounded-lg border font-bold transition ${t.blocked ? 'border-rose-300 bg-rose-100 text-rose-800' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-rose-50 hover:text-rose-700'}">
                ${t.blocked ? '&#9888; Blocked' : 'Flag Blocked'}
              </button>` : (t.blocked && !t.done ? `<span class="px-1.5 py-0.5 rounded-lg border border-rose-300 bg-rose-100 text-rose-800 font-bold">&#9888; Blocked</span>` : '')}
              ${t.blocked && !t.done ? (pastCheckLocked
                ? (t.blockerNote ? `<span class="flex-1 min-w-[140px] px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50/40 text-rose-900">${escapeHtml(t.blockerNote)}</span>` : '')
                : `<input type="text" value="${escapeHtml(t.blockerNote || '')}" maxlength="200" placeholder="Blocker dependency / owner..."
                    onchange="ppModalUpdateTaskMeta('${safeId}', { blockerNote: this.value })"
                    class="flex-1 min-w-[140px] px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50/40 text-rose-900 placeholder:text-rose-400" />`) : ''}
              ${showRollReason ? (pastCheckLocked
                ? (t.carryReason ? `<span class="flex-1 min-w-[150px] px-2 py-0.5 rounded-lg border border-amber-200 bg-amber-50/40 text-amber-950">${escapeHtml(t.carryReason)}</span>` : '')
                : `<input type="text" value="${escapeHtml(t.carryReason || '')}" maxlength="200" placeholder="Carry-over reason (rolled ${t.rollCount}×)..."
                    onchange="ppModalUpdateTaskMeta('${safeId}', { carryReason: this.value })"
                    class="flex-1 min-w-[150px] px-2 py-0.5 rounded-lg border border-amber-200 bg-amber-50/40 text-amber-950 placeholder:text-amber-600/70" />`) : ''}
            </div>` : ''}
          </div>`;
        }).join('')
      : `<div class="text-[11px] text-slate-400 italic py-1">No weekly tasks yet. Unchecked tasks automatically roll to the next week and increment their &#8635; counter.</div>`;

    const editableLiveCount = liveTasks.filter(t => isAdminUserModal || (!isModalPastRO && !ppIsPastTaskWeek(t.currentWeek))).length;
    const selectToggleBtn = editableLiveCount >= 2
      ? `<button type="button" onclick="ppModalToggleTaskSelectMode()" class="px-2 py-0.5 rounded-lg border text-[10px] font-bold transition ${modalTaskSelectMode ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'}">${modalTaskSelectMode ? 'Done' : 'Select'}</button>`
      : '';
    const bulkTaskBar = modalTaskSelectMode && editableLiveCount >= 1 ? `
      <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-rose-50/70 border border-rose-200 text-[11px]">
        <label class="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" ${allLiveSelected ? 'checked' : ''} onchange="ppModalSelectAllTasks(this.checked)" class="w-3.5 h-3.5 rounded cursor-pointer" style="accent-color:#e11d48" />
          <span>Select all (${editableLiveCount})</span>
        </label>
        <div class="flex items-center gap-1.5">
          ${modalSelectedTaskIds.size > 0 ? `<button type="button" onclick="ppModalBulkDeleteTasks()" class="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px]">Delete Selected (${modalSelectedTaskIds.size})</button>` : '<span class="text-slate-400">Pick tasks to delete</span>'}
        </div>
      </div>` : '';

    const deptObj = (db.departments || []).find(d => d && d.id === deptId);
    const deptCode = deptObj ? deptObj.code : deptId;
    const projMap = new Map((db.projects || []).map(p => [p.id, p]));
    const otherDeptCarry = (db.allocationTasks || [])
      .filter(t => t && !t.done && !t.dropped && t.deptId === deptId && t.projectId !== projId && ((Number(t.rollCount) || 0) > 0 || Boolean(t.blocked)))
      .sort((a, b) => ((b.blocked ? 1 : 0) - (a.blocked ? 1 : 0)) || ((Number(b.rollCount) || 0) - (Number(a.rollCount) || 0)));

    const otherCarryHtml = otherDeptCarry.length > 0
      ? `<div class="mt-2 p-2.5 rounded-xl border border-amber-200 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-800/60 space-y-1.5">
           <div class="flex items-center justify-between gap-2 text-[10.5px] font-bold text-amber-900 dark:text-amber-200">
             <span>&#8635; Carried-Over &amp; Blocked on Other Projects in [${escapeHtml(deptCode)}] (${otherDeptCarry.length})</span>
             ${isModalPastRO ? '<span class="text-[9.5px] font-semibold text-amber-800/80 dark:text-amber-300/80">Read-only on past week</span>' : ''}
           </div>
           <div class="space-y-1 max-h-32 overflow-y-auto pr-0.5">
             ${otherDeptCarry.map(ot => {
               const safeOId = escapeHtml(ot.id);
               const op = projMap.get(ot.projectId);
               const opCode = op ? op.code : ot.projectId;
               const otPastLocked = isModalPastRO || (!isAdminUserModal && ppIsPastTaskWeek(ot.currentWeek));
               return `<div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/90 dark:bg-slate-900 border border-amber-200/80 text-[11px]">
                 <input type="checkbox" class="pp-task-cb${otPastLocked ? ' opacity-50 cursor-not-allowed' : ''}" ${otPastLocked ? 'disabled title="Past week — read-only for non-administrators"' : `onchange="ppModalToggleTask('${safeOId}')"`} aria-label="Mark task done" />
                 <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono font-bold text-[10px] shrink-0">${escapeHtml(opCode)}</span>
                 ${renderRollBadgeHtml(ot)}
                 ${ot.blocked ? '<span class="pp-task-blocked-pill shrink-0">Blocked</span>' : ''}
                 <span class="flex-1 min-w-0 truncate font-medium text-slate-800 dark:text-slate-100" title="${escapeHtml(ot.text)}">${escapeHtml(ot.text)}</span>
                 <button type="button" onclick="if(typeof ppSelectAllocModalProject==='function')ppSelectAllocModalProject('${escapeHtml(ot.projectId)}')"
                   class="px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-indigo-700 font-bold text-[10px] shrink-0">Open &rarr;</button>
               </div>`;
             }).join('')}
           </div>
         </div>`
      : '';

    const modalCanAddHere = isAdminUserModal || !isPastTargetModal;
    const modalAddTaskRowHtml = modalCanAddHere
      ? `<div class="flex items-center gap-1.5 pt-1">
          <input id="mAllocNewTaskInput" type="text" maxlength="300" placeholder="Add a deliverable or action item for ${escapeHtml(targetWk)}..."
            onkeydown="if(event.key==='Enter'){event.preventDefault();ppModalAddTask();}"
            class="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700 text-xs" />
          <button type="button" onclick="ppModalAddTask()" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">+ Add</button>
        </div>`
      : `<div class="text-[11px] italic text-slate-500 pt-1">Past week &mdash; read-only for non-administrators.</div>`;

    wrap.innerHTML = `
      <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/80 dark:bg-slate-800/60 dark:border-slate-700 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label for="mAllocNewTaskInput" class="font-semibold text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-1.5">
            <span>Weekly Tasks (${escapeHtml(targetWk)})</span>
            ${active.length ? `<span class="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">${doneCnt}/${active.length}</span>` : ''}
            ${rolledOpenCnt > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">&#8635;${rolledOpenCnt} rolled</span>` : ''}
            ${blockedOpenCnt > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">&#9888; ${blockedOpenCnt} blocked</span>` : ''}
          </label>
          <div class="flex items-center gap-2">
            ${modalCanAddHere && typeof ppFindActiveGanttTasksForCell === 'function' ? (() => {
              const gMatches = ppFindActiveGanttTasksForCell(deptId, projId, targetWk, db);
              return gMatches.length > 0
                ? `<button type="button" onclick="if(typeof ppPullGanttTasksIntoWeeklyOps==='function')ppPullGanttTasksIntoWeeklyOps('${escapeHtml(deptId)}','${escapeHtml(projId)}','${escapeHtml(pk)}')" title="Pull ${gMatches.length} active Gantt task(s) scheduled in ${escapeHtml(targetWk)}" class="px-2 py-0.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[10px] font-bold transition">&darr; Pull Gantt (${gMatches.length})</button>`
                : '';
            })() : ''}
            ${selectToggleBtn}
            <span class="text-[10px] text-slate-400 hidden sm:inline">Auto-rolls unchecked tasks weekly</span>
          </div>
        </div>
        ${bulkTaskBar}
        <div class="space-y-1.5 max-h-44 overflow-y-auto">${rowsHtml}</div>
        ${modalAddTaskRowHtml}
      </div>
      ${otherCarryHtml}`;
  }

  function ppModalAddTask() {
    const inp = document.getElementById('mAllocNewTaskInput');
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    if (!inp || !deptId || !projId || !pk) return;
    const txt = inp.value.trim();
    if (!txt) { if (typeof inp.focus === 'function') inp.focus(); return; }
    const requestedWk = ppResolveTaskWeekForPeriod(pk, ui.timeUnit);
    const created = ppAddAllocationTask(deptId, projId, pk, txt);
    inp.value = '';
    if (created && created.currentWeek !== requestedWk && typeof showToast === 'function') {
      showToast(`Added task & rolled forward to This Week (${created.currentWeek})`, 'info', { undoable: true });
    }
    ppRenderAllocModalTasks();
    if (typeof renderAllocModalRecentProjectsStrip === 'function') renderAllocModalRecentProjectsStrip();
    if (typeof refreshAllocModalPrevContext === 'function') refreshAllocModalPrevContext();
    const nextInp = document.getElementById('mAllocNewTaskInput');
    if (nextInp && typeof nextInp.focus === 'function') nextInp.focus();
  }

  function ppFlushPendingModalTask(deptId, projId, pk) {
    const inp = document.getElementById('mAllocNewTaskInput');
    if (!inp) return false;
    const txt = inp.value.trim();
    if (!txt) return false;
    inp.value = '';
    return Boolean(ppAddAllocationTask(deptId, projId, pk, txt));
  }

  function ppModalDeferTask(taskId) {
    const res = ppDeferAllocationTask(taskId, 1);
    ppRenderAllocModalTasks();
    if (typeof renderAllocModalRecentProjectsStrip === 'function') renderAllocModalRecentProjectsStrip();
    if (typeof refreshAllocModalPrevContext === 'function') refreshAllocModalPrevContext();
    if (res && typeof showToast === 'function') {
      showToast(`Deferred task to ${res.currentWeek}`, 'info', { undoable: true });
    }
    return res;
  }

  function ppModalToggleTask(taskId) {
    const modalPk = document.getElementById('mAllocPeriod')?.value;
    if (modalPk && typeof ppIsPastPeriodReadOnly === 'function' && ppIsPastPeriodReadOnly(modalPk, ui.timeUnit)) {
      if (typeof ppNotifyPastPeriodReadOnly === 'function') ppNotifyPastPeriodReadOnly('edit past tasks');
      ppRenderAllocModalTasks();
      return null;
    }
    const toggleFn = typeof globalThis.ppToggleAllocationTask === 'function' ? globalThis.ppToggleAllocationTask : ppToggleAllocationTask;
    const res = toggleFn(taskId);
    ppRenderAllocModalTasks();
    return res;
  }

  function ppModalUpdateTaskText(taskId, val) {
    ppUpdateAllocationTaskText(taskId, val);
    ppRenderAllocModalTasks();
  }

  function ppModalToggleDropTask(taskId) {
    ppToggleDropAllocationTask(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalDeleteTask(taskId) {
    ppDeleteAllocationTask(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalUpdateTaskMeta(taskId, patch) {
    ppUpdateAllocationTaskMeta(taskId, patch);
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskBlocked(taskId) {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (!task) return;
    ppUpdateAllocationTaskMeta(taskId, { blocked: !task.blocked });
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskSelectMode() {
    modalTaskSelectMode = !modalTaskSelectMode;
    if (!modalTaskSelectMode) modalSelectedTaskIds.clear();
    ppRenderAllocModalTasks();
  }

  function ppModalToggleTaskSelect(taskId, checked) {
    if (!taskId) return;
    if (checked) modalSelectedTaskIds.add(taskId);
    else modalSelectedTaskIds.delete(taskId);
    ppRenderAllocModalTasks();
  }

  function ppModalSelectAllTasks(checked) {
    const deptId = document.getElementById('mAllocDept')?.value;
    const projId = document.getElementById('mAllocProj')?.value;
    const pk = document.getElementById('mAllocPeriod')?.value;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!deptId || !projId || !pk || !db) return;
    const isAdminNow = ppIsAdminForTaskRules();
    const live = ppGetCellTasks(deptId, projId, pk, ui.timeUnit, db).filter(t => !t.isMissedTrace && (isAdminNow || !ppIsPastTaskWeek(t.currentWeek)));
    modalSelectedTaskIds.clear();
    if (checked) live.forEach(t => modalSelectedTaskIds.add(t.id));
    ppRenderAllocModalTasks();
  }

  function ppModalBulkDeleteTasks() {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db || !Array.isArray(db.allocationTasks) || !modalSelectedTaskIds.size) return;
    const idSet = new Set(modalSelectedTaskIds);
    const isAdminNow = ppIsAdminForTaskRules();
    const matching = db.allocationTasks.filter(t => t && idSet.has(t.id) && (isAdminNow || !ppIsPastTaskWeek(t.currentWeek)));
    if (!matching.length) {
      if (!isAdminNow && typeof showToast === 'function') showToast('Past weeks are read-only — only Administrators can delete past tasks.', 'warning');
      return;
    }
    const delSet = new Set(matching.map(t => t.id));
    if (typeof pushUndoState === 'function') pushUndoState(`Delete ${matching.length} weekly task${matching.length === 1 ? '' : 's'}`);
    db.allocationTasks = db.allocationTasks.filter(t => !t || !delSet.has(t.id));
    const logged = logTaskChange(
      `Bulk deleted ${matching.length} weekly task(s)`,
      'Tasks',
      [{ field: 'Deleted Count', before: String(matching.length), after: '0' }]
    );
    modalSelectedTaskIds.clear();
    modalTaskSelectMode = false;
    if (!logged && typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    refreshOpenCellDetailModalIfAny();
    ppRenderAllocModalTasks();
    if (typeof showToast === 'function') showToast(`Deleted ${matching.length} task${matching.length === 1 ? '' : 's'}`, 'info', { undoable: true });
  }

  /* ---------- Drag/Move/Copy & Project Shift Helpers ---------- */
  function ppMoveOrCopyCellTasks(srcDept, srcProj, srcPeriod, dstDept, dstProj, dstPeriod, timeUnit, isCopy, db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return;
    if (!ppIsAdminForTaskRules()) {
      const dstPast = typeof ppIsPastPeriod === 'function' ? ppIsPastPeriod(dstPeriod, timeUnit) : ppIsPastPeriodForTasks(dstPeriod, timeUnit);
      const srcPast = typeof ppIsPastPeriod === 'function' ? ppIsPastPeriod(srcPeriod, timeUnit) : ppIsPastPeriodForTasks(srcPeriod, timeUnit);
      if (dstPast || (!isCopy && srcPast)) return;
    }
    const srcWeeks = (timeUnit === 'month' || /^\d{4}-\d{2}$/.test(String(srcPeriod)))
      ? new Set(typeof getWeeksInMonth === 'function' ? getWeeksInMonth(srcPeriod) : [])
      : new Set([String(srcPeriod)]);
    const dstWeek = ppResolveTaskWeekForPeriod(dstPeriod, timeUnit);
    const matches = db.allocationTasks.filter(t => t && t.deptId === srcDept && t.projectId === srcProj && srcWeeks.has(t.currentWeek));
    if (!matches.length) return;

    const nowIso = new Date().toISOString();
    matches.forEach(t => {
      if (isCopy) {
        db.allocationTasks.push({
          ...t,
          id: typeof uid === 'function' ? uid('tsk') : `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          deptId: dstDept,
          projectId: dstProj,
          originWeek: dstWeek,
          currentWeek: dstWeek,
          done: false,
          doneAt: '',
          doneWeek: '',
          rollCount: 0,
          dropped: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else {
        t.deptId = dstDept;
        t.projectId = dstProj;
        t.currentWeek = dstWeek;
        t.updatedAt = nowIso;
      }
    });
  }

  function ppShiftProjectAllocationTasks(projId, weekDelta, db = (typeof getActiveDB === 'function' ? getActiveDB() : null)) {
    if (!db || !Array.isArray(db.allocationTasks) || !weekDelta || typeof addWeeksToWeekKey !== 'function') return 0;
    let moved = 0;
    db.allocationTasks.forEach(t => {
      if (!t || t.projectId !== projId) return;
      if (isValidWeekKey(t.originWeek)) t.originWeek = addWeeksToWeekKey(t.originWeek, weekDelta);
      if (isValidWeekKey(t.currentWeek)) t.currentWeek = addWeeksToWeekKey(t.currentWeek, weekDelta);
      if (t.done && isValidWeekKey(t.doneWeek)) t.doneWeek = addWeeksToWeekKey(t.doneWeek, weekDelta);
      moved++;
    });
    return moved;
  }

  /* ---------- Health & Evolution Say-Do Summary Card ---------- */
  function isHealthTaskEditLocked() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return true;
    if (typeof ui !== 'undefined' && ui && ui.presentationMode) return true;
    return false;
  }

  function getHealthTaskFilterContext(db) {
    const ctx = lastHealthWidgetCtx || {};
    const deptSet = Array.isArray(ctx.deptIds) ? new Set(ctx.deptIds) : null;
    const projSet = Array.isArray(ctx.projIds) ? new Set(ctx.projIds) : null;
    const filteredDepts = (db.departments || []).filter(d => d && (!deptSet || deptSet.has(d.id)));
    const filteredProjs = (db.projects || []).filter(p => p && !p.archived && (!projSet || projSet.has(p.id)));
    const periods = Array.isArray(ctx.periods) && ctx.periods.length
      ? ctx.periods
      : (typeof getHealthVisiblePeriods === 'function' ? getHealthVisiblePeriods() : (typeof getVisiblePeriods === 'function' ? getVisiblePeriods() : []));
    return { periods, filteredDepts, filteredProjs };
  }

  function matchesHealthTaskFilter(t, peopleLookup, deptMap, projMap, nowWk) {
    if (!t || t.dropped) return false;
    const isSessionChecked = Boolean(t.done && healthSessionCheckedTaskIds.has(t.id));
    if (t.done && !isSessionChecked) return false;
    if (healthTasksState.owner === '__unassigned__') {
      if (t.owner) return false;
    } else if (healthTasksState.owner !== 'all') {
      if (normalizeOwnerKey(t.owner) !== normalizeOwnerKey(healthTasksState.owner)) return false;
    }

    const st = healthTasksState.status;
    if (st === 'rolled' && (Number(t.rollCount) || 0) <= 0) return false;
    if (st === 'blocked' && !t.blocked) return false;
    if (st === 'thisWeek' && t.currentWeek !== nowWk) return false;
    if (st === 'upcoming' && ppWeeksBetweenIsoWeeks(nowWk, t.currentWeek) <= 0) return false;

    const q = String(healthTasksState.search || '').trim().toLowerCase();
    if (q) {
      const d = deptMap.get(t.deptId);
      const p = projMap.get(t.projectId);
      const person = t.owner ? peopleLookup.get(String(t.owner).trim().toLowerCase()) : null;
      const hay = [
        t.text, t.owner, person ? person.code : '',
        d ? d.code : '', d ? d.name : '',
        p ? p.code : '', p ? p.name : '',
        t.originWeek, t.currentWeek, t.blockerNote, t.carryReason,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function sortHealthTaskRows(a, b) {
    return String(a.currentWeek || '').localeCompare(String(b.currentWeek || ''))
      || ((b.blocked ? 1 : 0) - (a.blocked ? 1 : 0))
      || ((Number(b.rollCount) || 0) - (Number(a.rollCount) || 0))
      || String(a.text || '').localeCompare(String(b.text || ''));
  }

  function computeFilteredHealthTaskLists(db, deptIds, projIds) {
    const nowWk = safeTodayWeek();
    const allStats = ppComputeWeeklyTaskStats(db, null, ui.timeUnit, deptIds, projIds, nowWk);
    const peopleLookup = buildPeopleLookup(db);
    const deptMap = new Map((db.departments || []).map(d => [d.id, d]));
    const projMap = new Map((db.projects || []).map(p => [p.id, p]));
    const openTasks = allStats.allVisibleTasks.filter(t => !t.done && !t.dropped);
    const tableCandidates = allStats.allVisibleTasks.filter(t => !t.dropped && (!t.done || healthSessionCheckedTaskIds.has(t.id)));
    const filteredOpen = tableCandidates
      .filter(t => matchesHealthTaskFilter(t, peopleLookup, deptMap, projMap, nowWk))
      .sort(sortHealthTaskRows);
    const filteredOpenForCsv = openTasks
      .filter(t => matchesHealthTaskFilter(t, peopleLookup, deptMap, projMap, nowWk))
      .sort(sortHealthTaskRows);
    return { nowWk, allStats, openTasks, filteredOpen, filteredOpenForCsv, peopleLookup, deptMap, projMap };
  }

  function renderHealthTaskMainCellHtml(t, isLocked, d, p) {
    const safeId = escapeHtml(t.id);
    const blkPill = t.blocked && !t.done
      ? `<span class="pp-task-blocked-pill" title="${escapeHtml(t.blockerNote ? 'Blocked: ' + t.blockerNote : 'Task is blocked')}">Blocked</span>`
      : '';
    const canEditNotes = !isLocked && !t.done && !t.dropped;
    const isRolled = (Number(t.rollCount) || 0) > 0;
    const notesParts = [];
    if (t.blocked) {
      if (canEditNotes) {
        notesParts.push(`<button type="button" class="pp-task-blocker-line" data-task-id="${safeId}" onclick="ppOpenInlineTaskBlockerNote(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Click to add or edit blocker note">&#9888; ${t.blockerNote ? 'Blocker: ' + escapeHtml(t.blockerNote) : 'Add blocker note...'}</button>`);
      } else if (t.blockerNote) {
        notesParts.push(`<span class="text-rose-700 dark:text-rose-300">&#9888; Blocker: ${escapeHtml(t.blockerNote)}</span>`);
      }
    }
    if (isRolled || t.carryReason) {
      if (canEditNotes) {
        notesParts.push(`<button type="button" class="pp-task-reason-line" data-task-id="${safeId}" onclick="ppOpenInlineTaskRollNote(this.dataset.taskId, event)" onmousedown="event.stopPropagation()" title="Click to add or edit why this task rolled over">&#8627; ${t.carryReason ? escapeHtml(t.carryReason) : 'Add rolled note...'}</button>`);
      } else if (t.carryReason) {
        notesParts.push(`<span class="text-amber-800 dark:text-amber-300">&#8627; ${escapeHtml(t.carryReason)}</span>`);
      }
    }
    const subNotesHtml = notesParts.length
      ? `<div class="text-[10.5px] leading-snug mt-0.5 flex flex-wrap gap-x-2">${notesParts.join('')}</div>`
      : '';
    const wkShort = String(t.currentWeek || '').split('-')[1] || t.currentWeek || '';
    const origShort = String(t.originWeek || '').split('-')[1] || t.originWeek || '';
    const wkTagMob = isRolled && origShort && origShort !== wkShort ? `${escapeHtml(origShort)}&rarr;${escapeHtml(wkShort)}` : escapeHtml(wkShort);
    const mobCtxParts = [];
    if (d) mobCtxParts.push(`[${escapeHtml(d.code)}]`);
    if (p) mobCtxParts.push(`[${escapeHtml(p.code)}]`);
    if (wkTagMob) mobCtxParts.push(wkTagMob);
    const mobCtxHtml = mobCtxParts.length
      ? `<div class="sm:hidden text-[10px] font-mono font-semibold text-slate-400 mt-0.5">${mobCtxParts.join(' &middot; ')}</div>`
      : '';
    const cbHtml = !isLocked
      ? `<input type="checkbox" class="pp-task-cb mt-0.5" ${t.done ? 'checked' : ''} data-task-id="${safeId}" onchange="ppHealthToggleTaskDone(this.dataset.taskId)" aria-label="${t.done ? 'Reopen task' : 'Mark task done'}: ${escapeHtml(t.text)}" />`
      : '';
    const txtCls = t.done ? 'font-semibold line-through opacity-65 text-slate-500 dark:text-slate-400 break-words' : 'font-semibold text-slate-800 dark:text-slate-100 break-words';
    return `<td class="py-1.5 pr-2 align-top" data-sort-value="${escapeHtml(t.text)}">
      <div class="flex items-start gap-1.5 min-w-[140px] sm:min-w-[180px]">
        ${cbHtml}
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="${txtCls}">${escapeHtml(t.text)}</span>
            ${blkPill}
          </div>
          ${mobCtxHtml}
          ${subNotesHtml}
        </div>
      </div>
    </td>`;
  }

  function renderHealthTaskOwnerCellHtml(t, db, peopleLookup, isLocked) {
    const safeId = escapeHtml(t.id);
    const sortVal = formatOwnerLabelPlain(t.owner, peopleLookup, 'Unassigned');
    if (isLocked) {
      return `<td class="py-1.5 pr-2 align-top whitespace-nowrap" data-sort-value="${escapeHtml(sortVal)}">${formatOwnerBadgeHtml(t.owner, peopleLookup)}</td>`;
    }
    return `<td class="py-1.5 pr-2 align-top whitespace-nowrap" data-sort-value="${escapeHtml(sortVal)}">
      <select data-task-id="${safeId}" onchange="ppHealthSetTaskOwner(this.dataset.taskId, this.value)" aria-label="Reassign owner for ${escapeHtml(t.text)}"
        class="px-1.5 py-0.5 rounded-lg border ${t.owner ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200' : 'border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200'} text-[11px] font-semibold max-w-[170px]">
        ${buildOwnerOptionsHtml(db, t.owner || '', t.deptId, { unassignedLabel: 'Unassigned', prefixAt: false })}
      </select>
    </td>`;
  }

  function renderHealthTaskActionsCellHtml(t, isLocked) {
    if (isLocked) {
      return `<td class="py-1.5 text-right whitespace-nowrap text-[10px] text-slate-400">Read-only</td>`;
    }
    const safeId = escapeHtml(t.id);
    const safeDept = escapeHtml(t.deptId);
    const safeProj = escapeHtml(t.projectId);
    const safeWk = escapeHtml(t.currentWeek);
    if (t.done) {
      return `<td class="py-1.5 text-right whitespace-nowrap align-top">
        <div class="inline-flex items-center justify-end gap-1">
          <button type="button" data-dept-id="${safeDept}" data-proj-id="${safeProj}" data-week="${safeWk}"
            onclick="ppHealthOpenTaskCell(this.dataset.deptId, this.dataset.projId, this.dataset.week)" title="Open allocation modal for this deliverable"
            class="px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 text-[10px] font-bold">Cell</button>
        </div>
      </td>`;
    }
    return `<td class="py-1.5 text-right whitespace-nowrap align-top">
      <div class="inline-flex items-center justify-end gap-1">
        <button type="button" data-task-id="${safeId}" onclick="ppHealthToggleTaskBlocked(this.dataset.taskId)" aria-pressed="${t.blocked ? 'true' : 'false'}"
          title="${t.blocked ? 'Clear blocked flag' : 'Flag task as blocked'}"
          class="px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition ${t.blocked ? 'border-rose-300 bg-rose-100 text-rose-800 hover:bg-rose-200 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200' : 'border-slate-200 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}">${t.blocked ? 'Unblock' : 'Block'}</button>
        <button type="button" data-task-id="${safeId}" onclick="ppHealthDeferTask(this.dataset.taskId)" title="Defer task by 1 week"
          class="px-1.5 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 text-[10px] font-bold">+1w</button>
        <button type="button" data-dept-id="${safeDept}" data-proj-id="${safeProj}" data-week="${safeWk}"
          onclick="ppHealthOpenTaskCell(this.dataset.deptId, this.dataset.projId, this.dataset.week)" title="Open allocation modal for this deliverable"
          class="px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 text-[10px] font-bold">Cell</button>
      </div>
    </td>`;
  }

  function renderHealthTaskStatusCellHtml(t, nowWk) {
    const rollN = Number(t.rollCount) || 0;
    if (t.done) {
      const donePill = `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800">&#10003; Done</span>`;
      const rollBadge = rollN > 0 ? renderRollBadgeHtml(t) : '';
      return `<td class="py-1.5 pr-2 align-top whitespace-nowrap" data-sort-value="-1"><div class="inline-flex items-center gap-1">${donePill}${rollBadge}</div></td>`;
    }
    const isThisWk = t.currentWeek === nowWk;
    const isFuture = ppWeeksBetweenIsoWeeks(nowWk, t.currentWeek) > 0;
    const sortRank = (t.blocked ? 1000 : 0) + (rollN > 0 ? 500 + rollN : (isThisWk ? 200 : (isFuture ? 100 : 50)));
    let timingBadge = '';
    if (rollN > 0) {
      timingBadge = renderRollBadgeHtml(t);
    } else if (isThisWk) {
      timingBadge = `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-800">This Wk</span>`;
    } else if (isFuture) {
      timingBadge = `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">Upcoming</span>`;
    } else {
      timingBadge = `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 text-slate-600">Open</span>`;
    }
    const blkBadge = t.blocked ? `<span class="pp-task-blocked-pill">Blocked</span>` : '';
    return `<td class="py-1.5 pr-2 align-top whitespace-nowrap" data-sort-value="${sortRank}"><div class="inline-flex items-center gap-1">${timingBadge}${blkBadge}</div></td>`;
  }

  function ppRenderHealthTasksWidget(db, periods, filteredDepts, filteredProjs) {
    injectTaskStyles();
    if (!db || !Array.isArray(db.allocationTasks) || !db.allocationTasks.length) return '';
    const deptIds = (filteredDepts || db.departments || []).map(d => d.id);
    const projIds = (filteredProjs || db.projects || []).map(p => p.id);
    lastHealthWidgetCtx = { periods: Array.isArray(periods) ? [...periods] : null, deptIds, projIds };

    const nowWk = safeTodayWeek();
    const stats = ppComputeWeeklyTaskStats(db, periods, ui.timeUnit, deptIds, projIds, nowWk);
    const {
      allStats, openTasks, filteredOpen, peopleLookup, deptMap, projMap,
    } = computeFilteredHealthTaskLists(db, deptIds, projIds);
    if (allStats.total === 0) return '';

    const isLocked = isHealthTaskEditLocked();
    const ownerRows = ppComputeOwnerTaskBreakdown(db, periods, ui.timeUnit, deptIds, projIds, nowWk);
    const trend = ppComputeWeeklySayDoTrend(db, 8, deptIds, projIds, healthTasksState.owner, nowWk);
    const unassignedOpenCount = openTasks.filter(t => !t.owner).length;
    const rolledOpenCount = openTasks.filter(t => (Number(t.rollCount) || 0) > 0).length;

    const ownerFilterOptionsList = [];
    const seenOwnerFilter = new Set();
    const pushOwnerOpt = (rawName, codeHint = '') => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seenOwnerFilter.has(key)) return;
      seenOwnerFilter.add(key);
      const entry = peopleLookup.get(key);
      ownerFilterOptionsList.push({ name: entry ? entry.name : clean, code: (entry && entry.code) || codeHint || '' });
    };
    (db.peopleDirectory || []).forEach(p => pushOwnerOpt(p && p.name, p && p.code));
    ownerRows.forEach(r => { if (!r.isUnassigned) pushOwnerOpt(r.ownerName, r.ownerCode); });
    ownerFilterOptionsList.sort((a, b) => a.name.localeCompare(b.name));

    const curOwnerKey = healthTasksState.owner === 'all'
      ? 'all'
      : (healthTasksState.owner === '__unassigned__' ? '__unassigned__' : normalizeOwnerKey(healthTasksState.owner));
    const ownerSelectOptsHtml = `<option value="all" ${curOwnerKey === 'all' ? 'selected' : ''}>Owner: All (${ownerRows.length})</option>`
      + `<option value="__unassigned__" ${curOwnerKey === '__unassigned__' ? 'selected' : ''}>Unassigned (${unassignedOpenCount})</option>`
      + ownerFilterOptionsList.map(o => {
          const isSel = curOwnerKey === o.name.toLowerCase();
          const lbl = o.code ? `[${o.code}] ${o.name}` : o.name;
          return `<option value="${escapeHtml(o.name)}" ${isSel ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
        }).join('');

    const hasActiveFilters = curOwnerKey !== 'all' || healthTasksState.status !== 'all' || Boolean(String(healthTasksState.search || '').trim());
    const triageTotal = (allStats.rolledOpen || 0) + (allStats.blockedOpen || 0);
    const scopeDeptAttr = (typeof ui !== 'undefined' && ui && ui.filterDept && ui.filterDept !== 'all') ? `'${escapeHtml(ui.filterDept)}'` : `'all'`;

    const viewTabBtn = (mode, label) => {
      const on = healthTasksState.view === mode;
      return `<button type="button" data-pp-ht-view="${mode}" onclick="ppHealthSetTasksView('${mode}')" aria-pressed="${on ? 'true' : 'false'}"
        class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'}">${label}</button>`;
    };

    const statusChipBtn = (mode, label) => {
      const on = healthTasksState.status === mode;
      return `<button type="button" data-pp-ht-status="${mode}" onclick="ppHealthSetTasksStatus('${mode}')" aria-pressed="${on ? 'true' : 'false'}"
        class="px-2 py-0.5 rounded-full text-[10.5px] font-bold border transition ${on ? 'bg-slate-800 text-white border-slate-800 dark:bg-indigo-600 dark:border-indigo-500' : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'}">${label}</button>`;
    };

    // Left Chart: Full-Bleed Fluid 8-Week Closed Say-Do Trend + Live This Week Column
    const allTrendCols = [...trend.weeks.map(w => ({ ...w, isLive: false })), { ...trend.currentWeek, isLive: true }];
    const totalCols = allTrendCols.length;
    const closedPts = [];
    let livePt = null;
    const dotsHtmlParts = [];

    const plotColsHtml = allTrendCols.map((w, idx) => {
      const isLive = Boolean(w.isLive);
      const hasData = w.pct !== null;
      const pct = hasData ? w.pct : 0;
      const barFill = isLive
        ? (hasData && pct >= 80 ? '#10b981' : '#6366f1')
        : (pct >= 80 ? '#10b981' : (pct >= 50 ? '#f59e0b' : '#f43f5e'));
      const tip = w.total > 0
        ? `${w.weekKey}${isLive ? ' (Live)' : ''}: ${w.done}/${w.total} (${pct}%)`
        : `${w.weekKey}${isLive ? ' (Live)' : ''}: No tasks`;

      let inner = `<span class="mb-1.5 text-[10px] font-semibold text-slate-300 dark:text-slate-600">&mdash;</span>`;
      if (hasData) {
        const sx = Math.round(((idx + 0.5) / totalCols) * 900);
        const sy = 100 - pct;
        if (isLive) livePt = { x: sx, y: sy };
        else closedPts.push({ x: sx, y: sy });
        const leftPct = (((idx + 0.5) / totalCols) * 100).toFixed(2);
        dotsHtmlParts.push(`<span class="pp-ht-dot" style="left:${leftPct}%;bottom:${pct}%;background:${barFill};"></span>`);
        const hStyle = pct === 0 ? '4px' : `${Math.max(4, pct)}%`;
        const lblStyle = isLive ? ' style="color:#4f46e5"' : '';
        inner = `<div class="pp-ht-bar" style="height:${hStyle};background:${barFill};opacity:${isLive ? '.9' : '.86'}"><span class="pp-ht-bar-pct"${lblStyle}>${pct}%</span></div>`;
      }
      return `<div class="pp-ht-col${isLive ? ' pp-ht-trend-live' : ''}" title="${escapeHtml(tip)}">${inner}</div>`;
    }).join('');

    const xAxisHtml = allTrendCols.map(w => {
      const isLive = Boolean(w.isLive);
      const lbl = isLive ? 'Now' : escapeHtml(w.shortLabel);
      const sub = w.total > 0 ? `<div class="text-[9.5px] tabular-nums text-slate-400 leading-tight">${w.done}/${w.total}</div>` : '';
      return `<div class="min-w-0"><div class="text-[10.5px] font-mono ${isLive ? 'font-bold text-indigo-600 dark:text-indigo-300' : 'font-semibold text-slate-600 dark:text-slate-300'} leading-tight">${lbl}</div>${sub}</div>`;
    }).join('');

    const trendPolyHtml = closedPts.length >= 2
      ? `<polyline fill="none" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${closedPts.map(p => `${p.x},${p.y}`).join(' ')}" />`
      : '';
    const liveConnHtml = (closedPts.length >= 1 && livePt)
      ? `<line x1="${closedPts[closedPts.length - 1].x}" y1="${closedPts[closedPts.length - 1].y}" x2="${livePt.x}" y2="${livePt.y}" stroke="#6366f1" stroke-width="1.75" stroke-dasharray="4 3" vector-effect="non-scaling-stroke" />`
      : '';
    const overlaySvgHtml = `<svg class="pp-ht-trend-svg" viewBox="0 0 900 100" preserveAspectRatio="none" aria-hidden="true">${trendPolyHtml}${liveConnHtml}</svg>`;

    const curTrend = trend.currentWeek;
    const trendOwnerNote = curOwnerKey !== 'all'
      ? ` (${escapeHtml(curOwnerKey === '__unassigned__' ? 'Unassigned' : healthTasksState.owner)})`
      : '';
    const sayDoCardHtml = `<div data-pp-health-saydo-trend class="lg:col-span-7 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 flex flex-col gap-2 h-full">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-baseline gap-2">
          <span class="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">8-Week Say-Do Trend${trendOwnerNote}</span>
          <span class="text-sm font-extrabold text-slate-900 dark:text-slate-100">${trend.avgPct !== null ? `${trend.avgPct}% avg <span class="text-[11px] font-semibold text-slate-500">(${trend.totalDone}/${trend.totalCommitted})</span>` : '<span class="text-xs font-semibold text-slate-400">No closed weeks yet</span>'}</span>
          ${curTrend && curTrend.total > 0 ? `<span class="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-300">Now (${escapeHtml(curTrend.shortLabel)}): ${curTrend.done}/${curTrend.total} (${curTrend.pct}%)</span>` : ''}
        </div>
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] font-semibold text-slate-500">
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>&ge;80%</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-amber-500"></span>50–79%</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-rose-500"></span>&lt;50%</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-indigo-500"></span>Live</span>
        </div>
      </div>
      <div class="pp-ht-chart-wrap" role="img" aria-label="8-Week Say-Do Trend chart">
        <div class="pp-ht-plot-row">
          <div class="pp-ht-yaxis" aria-hidden="true">
            <span style="top:0%">100%</span>
            <span style="top:20%;color:#059669">80%</span>
            <span style="top:50%">50%</span>
            <span style="top:75%">25%</span>
            <span style="top:100%">0%</span>
          </div>
          <div class="pp-ht-plot">
            <div class="pp-ht-gridline" style="top:0%"></div>
            <div class="pp-ht-gridline is-target" style="top:20%"></div>
            <div class="pp-ht-gridline" style="top:50%"></div>
            <div class="pp-ht-gridline" style="top:75%;opacity:.55"></div>
            ${plotColsHtml}
            ${overlaySvgHtml}
            ${dotsHtmlParts.join('')}
          </div>
        </div>
        <div class="pp-ht-xaxis">${xAxisHtml}</div>
      </div>
    </div>`;

    // Right Chart: Full-Bleed Open WIP & Rollover by Owner Stacked Horizontal Bars (interactive filter)
    const wipGroupMap = new Map();
    openTasks.forEach(t => {
      const clean = String(t.owner || '').trim();
      const key = normalizeOwnerKey(clean);
      const person = key !== '__unassigned__' ? peopleLookup.get(key) : null;
      let g = wipGroupMap.get(key);
      if (!g) {
        g = {
          ownerKey: key,
          filterVal: key === '__unassigned__' ? '__unassigned__' : clean,
          label: key === '__unassigned__' ? 'Unassigned' : (person && person.code ? `[${person.code}] ${person.name}` : clean),
          fresh: 0,
          rolled: 0,
          blocked: 0,
          total: 0,
        };
        wipGroupMap.set(key, g);
      }
      g.total++;
      if (t.blocked) g.blocked++;
      else if ((Number(t.rollCount) || 0) > 0) g.rolled++;
      else g.fresh++;
    });
    const wipSorted = Array.from(wipGroupMap.values()).sort((a, b) => (b.total - a.total) || (b.blocked - a.blocked) || (b.rolled - a.rolled) || a.label.localeCompare(b.label));
    const maxWipRows = 6;
    const wipDisplay = wipSorted.slice(0, maxWipRows);
    if (wipSorted.length > maxWipRows) {
      const rest = wipSorted.slice(maxWipRows).reduce((acc, r) => {
        acc.fresh += r.fresh; acc.rolled += r.rolled; acc.blocked += r.blocked; acc.total += r.total; return acc;
      }, { ownerKey: '', filterVal: '', label: `Others (+${wipSorted.length - maxWipRows})`, fresh: 0, rolled: 0, blocked: 0, total: 0 });
      wipDisplay.push(rest);
    }

    let wipBodyHtml = `<div class="pp-ht-wip-list items-center justify-center text-xs font-semibold text-emerald-700 dark:text-emerald-300">&#10003; Zero open WIP in selected scope</div>`;
    if (wipDisplay.length) {
      const maxTot = Math.max(1, ...wipDisplay.map(r => r.total));
      const rowsHtml = wipDisplay.map(r => {
        const isSel = Boolean(r.ownerKey && curOwnerKey === r.ownerKey);
        const seg = (cnt, color) => {
          if (!cnt) return '';
          const wPct = ((cnt / maxTot) * 100).toFixed(2);
          return `<span style="width:${wPct}%;background:${color};border-radius:3px;"></span>`;
        };
        const segs = `${seg(r.fresh, '#4f46e5')}${seg(r.rolled, '#f59e0b')}${seg(r.blocked, '#f43f5e')}`;
        const tip = `${r.label}: ${r.total} open (${r.fresh} on track, ${r.rolled} rolled, ${r.blocked} blocked)`;
        const cntTxt = `${r.total}${r.blocked > 0 ? ` (${r.blocked}b)` : ''}`;
        const inner = `<span class="w-28 sm:w-32 shrink-0 text-[11px] font-bold truncate text-right ${isSel ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-300'}">${escapeHtml(r.label)}</span>`
          + `<span class="pp-ht-wip-track">${segs}</span>`
          + `<span class="w-12 shrink-0 text-[11px] font-extrabold tabular-nums text-left text-slate-700 dark:text-slate-200">${escapeHtml(cntTxt)}</span>`;
        if (r.filterVal) {
          return `<button type="button" data-owner-key="${escapeHtml(r.filterVal)}" onclick="ppHealthToggleOwnerFilter(this.dataset.ownerKey)" title="${escapeHtml(tip)}" class="pp-ht-wip-item is-clickable${isSel ? ' is-selected' : ''}">${inner}</button>`;
        }
        return `<div title="${escapeHtml(tip)}" class="pp-ht-wip-item">${inner}</div>`;
      }).join('');
      wipBodyHtml = `<div class="pp-ht-wip-list" role="region" aria-label="Open WIP by Owner chart">${rowsHtml}</div>`;
    }

    const wipCardHtml = `<div data-pp-health-wip-chart class="lg:col-span-5 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 flex flex-col gap-2 h-full">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">Open WIP by Owner (${openTasks.length})</span>
        <div class="flex flex-wrap items-center gap-x-2 text-[9.5px] font-semibold text-slate-500">
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-indigo-600"></span>On Track</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-amber-500"></span>Rolled</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-rose-500"></span>Blocked</span>
        </div>
      </div>
      ${wipBodyHtml}
    </div>`;

    const trendHtml = `<div class="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">${sayDoCardHtml}${wipCardHtml}</div>`;

    // Section 1: By-Owner Execution & WIP Summary Table
    const ownerTableRowsHtml = ownerRows.map(r => {
      const activeRow = curOwnerKey === r.ownerKey;
      const sayDoBadge = r.sayDoDenominator > 0
        ? `<div class="inline-flex items-center gap-1.5">
            <span class="font-bold tabular-nums ${r.sayDoPct >= 80 ? 'text-emerald-700 dark:text-emerald-300' : (r.sayDoPct >= 50 ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')}">${r.sayDoDone}/${r.sayDoDenominator} (${r.sayDoPct}%)</span>
            <span class="hidden sm:inline-block w-10 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><span class="block h-full ${r.sayDoPct >= 80 ? 'bg-emerald-500' : (r.sayDoPct >= 50 ? 'bg-amber-500' : 'bg-rose-500')}" style="width:${Math.min(100, r.sayDoPct)}%"></span></span>
          </div>`
        : '<span class="text-slate-400">—</span>';
      const ownerSortVal = r.isUnassigned ? 'zzz_Unassigned' : (r.ownerCode ? `[${r.ownerCode}] ${r.ownerName}` : r.ownerName);
      const ownerFilterVal = r.isUnassigned ? '__unassigned__' : r.ownerName;
      return `<tr class="border-t border-slate-100 dark:border-slate-700 ${activeRow ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/60'}">
        <td class="py-1.5 pr-2" data-sort-value="${escapeHtml(ownerSortVal)}">
          <button type="button" data-owner-key="${escapeHtml(ownerFilterVal)}" onclick="ppHealthToggleOwnerFilter(this.dataset.ownerKey)"
            title="Click to filter task tables by ${escapeHtml(r.ownerName)}"
            class="inline-flex items-center gap-1 text-left font-semibold rounded-md px-1 py-0.5 transition ${activeRow ? 'ring-1 ring-indigo-500 bg-white dark:bg-slate-900' : 'hover:underline'}">
            ${formatOwnerBadgeHtml(r.isUnassigned ? '' : r.ownerName, peopleLookup)}
          </button>
        </td>
        <td class="py-1.5 pr-2 whitespace-nowrap" data-sort-value="${r.sayDoDenominator > 0 ? r.sayDoPct : -1}">${sayDoBadge}</td>
        <td class="py-1.5 pr-2 text-right font-bold tabular-nums text-slate-800 dark:text-slate-100" data-sort-value="${r.open}">${r.open}</td>
        <td class="py-1.5 pr-2 text-right font-semibold tabular-nums ${r.rolledOpen > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-400'}" data-sort-value="${r.rolledOpen}">${r.rolledOpen}</td>
        <td class="hidden sm:table-cell py-1.5 pr-2 text-right font-semibold tabular-nums ${r.agingOpen > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-400'}" data-sort-value="${r.agingOpen}">${r.agingOpen}</td>
        <td class="py-1.5 text-right font-semibold tabular-nums ${r.blockedOpen > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-400'}" data-sort-value="${r.blockedOpen}">${r.blockedOpen}</td>
      </tr>`;
    }).join('');

    const showOwnersSec = healthTasksState.view === 'all' || healthTasksState.view === 'owners';
    const showOpenSec = healthTasksState.view === 'all' || healthTasksState.view === 'open';

    const ownersSectionHtml = showOwnersSec ? `<div class="space-y-1.5">
      <div class="pp-ht-sec-hdr">
        <span class="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">By Owner — Execution &amp; Open WIP (${ownerRows.length})</span>
        <span class="hidden sm:inline text-[10px] text-slate-400">Click an owner to filter tasks below</span>
      </div>
      <div class="overflow-x-auto max-h-[280px] overflow-y-auto">
        <table data-pp-health-tasks-table="owners" class="w-full text-xs text-left">
          <thead>
            <tr class="text-[10px] uppercase tracking-wider text-slate-400">
              <th class="pb-1.5 pr-2">Owner</th>
              <th class="pb-1.5 pr-2">Window Say-Do</th>
              <th class="pb-1.5 pr-2 text-right">Open WIP</th>
              <th class="pb-1.5 pr-2 text-right">Rolled</th>
              <th class="hidden sm:table-cell pb-1.5 pr-2 text-right">Aging (&ge;2&times;)</th>
              <th class="pb-1.5 text-right">Blocked</th>
            </tr>
          </thead>
          <tbody>${ownerTableRowsHtml}</tbody>
        </table>
      </div>
    </div>` : '';

    // Section 2: Unified Open & Rolled Tasks Table (keeps newly checked rows visible until menu switch)
    const openRowsHtml = filteredOpen.map(t => {
      const d = deptMap.get(t.deptId);
      const p = projMap.get(t.projectId);
      const rowLocked = isLocked || (!ppIsAdminForTaskRules() && ppIsPastTaskWeek(t.currentWeek));
      const isRolled = (Number(t.rollCount) || 0) > 0;
      const weekCellHtml = isRolled && t.originWeek && t.originWeek !== t.currentWeek
        ? `${escapeHtml(t.originWeek)} &rarr; ${escapeHtml(t.currentWeek)}`
        : escapeHtml(t.currentWeek);
      const rowCls = t.done
        ? 'border-t border-slate-100 dark:border-slate-700 bg-emerald-50/40 dark:bg-emerald-950/20'
        : 'border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800/50';
      return `<tr class="${rowCls}">
        ${renderHealthTaskMainCellHtml(t, rowLocked, d, p)}
        ${renderHealthTaskOwnerCellHtml(t, db, peopleLookup, rowLocked)}
        <td class="hidden sm:table-cell py-1.5 pr-2 align-top text-slate-500 whitespace-nowrap">${d ? `[${escapeHtml(d.code)}] ${escapeHtml(d.name)}` : '—'}</td>
        <td class="hidden sm:table-cell py-1.5 pr-2 align-top text-slate-500 whitespace-nowrap">${p ? `[${escapeHtml(p.code)}] ${escapeHtml(p.name)}` : '—'}</td>
        <td class="hidden sm:table-cell py-1.5 pr-2 align-top font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap" data-sort-value="${escapeHtml(t.currentWeek)}">${weekCellHtml}</td>
        ${renderHealthTaskStatusCellHtml(t, nowWk)}
        ${renderHealthTaskActionsCellHtml(t, rowLocked)}
      </tr>`;
    }).join('');

    const openSectionHtml = showOpenSec ? `<div class="space-y-1.5">
      <div class="pp-ht-sec-hdr">
        <span class="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">&#9744; Open &amp; Rolled Tasks (${filteredOpen.length})</span>
        <span class="hidden sm:inline text-[10px] text-slate-400">Rolled tasks stay highlighted with &#8635;; checked tasks stay visible until you switch menus</span>
      </div>
      ${openRowsHtml
        ? `<div class="overflow-x-auto max-h-[420px] overflow-y-auto"><table data-pp-health-tasks-table="open" class="w-full text-xs text-left"><thead><tr class="text-[10px] uppercase tracking-wider text-slate-400"><th class="pb-1.5 pr-2">Open Task</th><th class="pb-1.5 pr-2">Owner</th><th class="hidden sm:table-cell pb-1.5 pr-2">Department</th><th class="hidden sm:table-cell pb-1.5 pr-2">Project</th><th class="hidden sm:table-cell pb-1.5 pr-2">Week</th><th class="pb-1.5 pr-2">Status</th><th class="pb-1.5 text-right">Actions</th></tr></thead><tbody>${openRowsHtml}</tbody></table></div>`
        : `<div class="text-xs text-slate-500 dark:text-slate-400 font-semibold px-1">${hasActiveFilters ? 'No open or rolled tasks match the active filters.' : '&#10003; All deliverables in the selected scope are completed.'}</div>`}
    </div>` : '';

    return `<div id="ppHealthTasksCard" class="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-xs space-y-3${healthMobToolsOpen ? ' is-mob-tools-open' : ''}">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 class="text-sm font-bold text-slate-900 dark:text-slate-100">Weekly Task Execution (Say-Do &amp; Rollover Tracker)</h3>
          <p class="hidden sm:block text-[11px] text-slate-500">Tracks weekly deliverables completion rate, owner accountability, open WIP, and rolled tasks still open.</p>
        </div>
        <div class="w-full sm:w-auto flex flex-wrap items-center sm:justify-end gap-1.5 text-xs">
          <span class="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 font-extrabold">Window Say-Do: ${stats.sayDoDone}/${stats.sayDoDenominator} (${stats.sayDoPct}%)</span>
          <span class="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold">${openTasks.length} Open</span>
          <span class="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 font-bold">&#8635; ${allStats.rolledOpen} Rolled Open</span>
          ${allStats.agingOpen > 0 ? `<span class="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 font-extrabold">&#9888; ${allStats.agingOpen} Aging (&ge;2&times;)</span>` : ''}
          ${allStats.blockedOpen > 0 ? `<span class="px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-extrabold">${allStats.blockedOpen} Blocked</span>` : ''}
          ${unassignedOpenCount > 0 ? `<span class="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-bold">${unassignedOpenCount} Unassigned</span>` : ''}
          ${!isLocked && triageTotal > 0 ? `<button type="button" onclick="typeof ppOpenCarryOverTriageModal==='function'&&ppOpenCarryOverTriageModal(${scopeDeptAttr})" title="Open Rolled & Blocker Triage Queue" class="px-2.5 py-1 rounded-full border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold">Triage (${triageTotal})</button>` : ''}
          <button type="button" onclick="ppHealthExportTasksCsv()" title="Export filtered open tasks to CSV" class="hidden sm:inline-flex px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">Export CSV</button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div class="flex flex-wrap items-center gap-1" role="tablist" aria-label="Task tracker view">
          ${viewTabBtn('all', 'All Sections')}
          ${viewTabBtn('owners', `By Owner (${ownerRows.length})`)}
          ${viewTabBtn('open', `Open & Rolled (${filteredOpen.length})`)}
        </div>
        <button id="ppHealthMobToolsBtn" type="button" aria-expanded="${healthMobToolsOpen ? 'true' : 'false'}" onclick="ppHealthToggleMobTools()"
          class="sm:hidden px-2.5 py-1 rounded-lg border ${hasActiveFilters ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-slate-50 text-slate-700'} text-[11px] font-bold">
          Filters &amp; Trend${hasActiveFilters ? ' &bull;' : ''} &#9662;
        </button>
      </div>

      <div class="pp-ht-mob-tools space-y-2.5">
        ${trendHtml}
        <div class="flex flex-wrap items-center gap-1.5">
          <select id="ppHealthTasksOwnerFilter" onchange="ppHealthSetTasksOwner(this.value)" aria-label="Filter tasks by owner"
            class="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            ${ownerSelectOptsHtml}
          </select>
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Filter open tasks by status">
            ${statusChipBtn('all', 'All Open')}
            ${statusChipBtn('rolled', `Rolled (${rolledOpenCount})`)}
            ${statusChipBtn('blocked', 'Blocked')}
            ${statusChipBtn('thisWeek', 'This Wk')}
            ${statusChipBtn('upcoming', 'Upcoming')}
          </div>
          <input id="ppHealthTasksSearch" type="search" value="${escapeHtml(healthTasksState.search)}" oninput="ppHealthSetTasksSearch(this.value)"
            placeholder="Search tasks, owners..." aria-label="Search open tasks"
            class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-100 w-40 sm:w-44" />
          ${hasActiveFilters ? `<button type="button" onclick="ppHealthResetTasksFilters()" class="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Reset</button>` : ''}
          <button type="button" onclick="ppHealthExportTasksCsv()" class="sm:hidden px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-bold">Export CSV</button>
        </div>
      </div>

      <div class="space-y-4">
        ${ownersSectionHtml}
        ${openSectionHtml}
      </div>
    </div>`;
  }

  /* ---------- Health Tasks Widget Interactive Handlers & CSV Export ---------- */
  function ppRefreshHealthTasksCard() {
    if (typeof document === 'undefined') return false;
    const card = document.getElementById('ppHealthTasksCard');
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!card || !db) return false;

    const activeEl = document.activeElement;
    const keepSearchFocus = activeEl && activeEl.id === 'ppHealthTasksSearch';
    const selStart = keepSearchFocus && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
    const selEnd = keepSearchFocus && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;

    const { periods, filteredDepts, filteredProjs } = getHealthTaskFilterContext(db);
    const html = ppRenderHealthTasksWidget(db, periods, filteredDepts, filteredProjs);
    if (html) {
      card.outerHTML = html;
      const nextCard = document.getElementById('ppHealthTasksCard');
      if (nextCard && globalThis.ppTableSort && typeof globalThis.ppTableSort.enhanceHealthAndEvolution === 'function') {
        globalThis.ppTableSort.enhanceHealthAndEvolution(nextCard);
      }
      if (keepSearchFocus) {
        const nextSearch = document.getElementById('ppHealthTasksSearch');
        if (nextSearch && typeof nextSearch.focus === 'function') {
          nextSearch.focus();
          if (selStart !== null && typeof nextSearch.setSelectionRange === 'function') {
            try { nextSearch.setSelectionRange(selStart, selEnd); } catch (_e) {}
          }
        }
      }
      return true;
    }
    return false;
  }

  function ppHealthSetTasksView(view) {
    if (view === 'rolled') {
      healthTasksState.view = 'open';
      healthTasksState.status = 'rolled';
    } else {
      healthTasksState.view = ['all', 'owners', 'open'].includes(view) ? view : 'all';
    }
    ppRefreshHealthTasksCard();
  }

  function ppHealthSetTasksOwner(owner) {
    healthTasksState.owner = owner ? String(owner) : 'all';
    ppRefreshHealthTasksCard();
  }

  function ppHealthToggleOwnerFilter(ownerKey) {
    if (!ownerKey) return;
    const cur = healthTasksState.owner === 'all'
      ? 'all'
      : (healthTasksState.owner === '__unassigned__' ? '__unassigned__' : normalizeOwnerKey(healthTasksState.owner));
    const target = ownerKey === '__unassigned__' ? '__unassigned__' : normalizeOwnerKey(ownerKey);
    healthTasksState.owner = (cur === target) ? 'all' : ownerKey;
    ppRefreshHealthTasksCard();
  }

  function ppHealthSetTasksStatus(status) {
    healthTasksState.status = ['all', 'rolled', 'blocked', 'thisWeek', 'upcoming'].includes(status) ? status : 'all';
    ppRefreshHealthTasksCard();
  }

  function ppHealthSetTasksSearch(query) {
    healthTasksState.search = String(query || '').slice(0, 120);
    ppRefreshHealthTasksCard();
  }

  function ppHealthResetTasksFilters() {
    healthTasksState.view = 'all';
    healthTasksState.owner = 'all';
    healthTasksState.status = 'all';
    healthTasksState.search = '';
    ppRefreshHealthTasksCard();
  }

  function ppHealthToggleTaskDone(taskId) {
    if (isHealthTaskEditLocked() || !taskId) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    const wasDone = Boolean(task && task.done);
    if (!wasDone) healthSessionCheckedTaskIds.add(taskId);
    else healthSessionCheckedTaskIds.delete(taskId);
    const res = ppToggleAllocationTask(taskId);
    if (!res) {
      if (!wasDone) healthSessionCheckedTaskIds.delete(taskId);
      else healthSessionCheckedTaskIds.add(taskId);
    }
    return res;
  }

  function ppHealthClearSessionCheckedTasks(refreshCard = false) {
    if (!healthSessionCheckedTaskIds.size) return false;
    healthSessionCheckedTaskIds.clear();
    if (refreshCard) ppRefreshHealthTasksCard();
    return true;
  }

  function ppHealthSetTaskOwner(taskId, owner) {
    if (isHealthTaskEditLocked() || !taskId) return null;
    return ppUpdateAllocationTaskMeta(taskId, { owner: owner || '' });
  }

  function ppHealthToggleTaskBlocked(taskId) {
    if (isHealthTaskEditLocked() || !taskId) return null;
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    const task = db && Array.isArray(db.allocationTasks) ? db.allocationTasks.find(t => t && t.id === taskId) : null;
    if (!task) return null;
    return ppUpdateAllocationTaskMeta(taskId, { blocked: !task.blocked });
  }

  function ppHealthDeferTask(taskId) {
    if (isHealthTaskEditLocked() || !taskId) return null;
    const res = ppDeferAllocationTask(taskId, 1);
    if (res && typeof showToast === 'function') {
      showToast(`Deferred task to ${res.currentWeek}`, 'info', { undoable: true });
    }
    return res;
  }

  function ppHealthOpenTaskCell(deptId, projId, currentWeek) {
    if (isHealthTaskEditLocked() || !deptId || !projId) return false;
    if (typeof openAllocationModal !== 'function') return false;
    let targetPeriod = currentWeek || '';
    if (typeof ui !== 'undefined' && ui && ui.timeUnit === 'month' && isValidWeekKey(currentWeek) && typeof isoWeekKeyToMonday === 'function') {
      const mon = isoWeekKeyToMonday(currentWeek);
      if (mon && !Number.isNaN(mon.getTime())) {
        const y = mon.getUTCFullYear();
        const m = String(mon.getUTCMonth() + 1).padStart(2, '0');
        targetPeriod = `${y}-${m}`;
      }
    }
    openAllocationModal(deptId, projId, targetPeriod);
    return true;
  }

  function csvQuoteField(val) {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function ppHealthBuildTasksCsv(db, tasks, todayWeek) {
    const nowWk = safeTodayWeek(todayWeek);
    const peopleLookup = buildPeopleLookup(db);
    const deptMap = new Map(((db && db.departments) || []).map(d => [d.id, d]));
    const projMap = new Map(((db && db.projects) || []).map(p => [p.id, p]));
    const headers = [
      'Task', 'Owner', 'Owner Code', 'Department', 'Project',
      'Origin Week', 'Target Week', 'Status', 'Rolls', 'Blocked', 'Blocker Note', 'Carry-Over Reason',
    ];
    const rows = [headers.map(csvQuoteField).join(',')];
    (tasks || []).forEach(raw => {
      if (!raw) return;
      const t = ppGetEffectiveTaskState(raw, nowWk) || raw;
      const d = deptMap.get(t.deptId);
      const p = projMap.get(t.projectId);
      const person = t.owner ? peopleLookup.get(String(t.owner).trim().toLowerCase()) : null;
      const rollN = Number(t.rollCount) || 0;
      const statusLabel = t.done
        ? 'Done'
        : (t.dropped
            ? 'Dropped'
            : (rollN > 0 ? 'Rolled' : (t.currentWeek === nowWk ? 'This Week' : (ppWeeksBetweenIsoWeeks(nowWk, t.currentWeek) > 0 ? 'Upcoming' : 'Open'))));
      rows.push([
        t.text || '',
        t.owner || 'Unassigned',
        person ? (person.code || '') : '',
        d ? `[${d.code}] ${d.name}` : (t.deptId || ''),
        p ? `[${p.code}] ${p.name}` : (t.projectId || ''),
        t.originWeek || '',
        t.currentWeek || '',
        statusLabel,
        rollN,
        t.blocked ? 'Yes' : 'No',
        t.blockerNote || '',
        t.carryReason || '',
      ].map(csvQuoteField).join(','));
    });
    return '\ufeff' + rows.join('\r\n');
  }

  async function ppHealthExportTasksCsv() {
    const db = typeof getActiveDB === 'function' ? getActiveDB() : null;
    if (!db) return null;
    const ctx = lastHealthWidgetCtx || {};
    const deptIds = Array.isArray(ctx.deptIds) ? ctx.deptIds : (db.departments || []).map(d => d.id);
    const projIds = Array.isArray(ctx.projIds) ? ctx.projIds : (db.projects || []).filter(p => p && !p.archived).map(p => p.id);
    const { nowWk, filteredOpenForCsv } = computeFilteredHealthTaskLists(db, deptIds, projIds);
    const exportList = filteredOpenForCsv;
    if (!exportList.length) {
      if (typeof showToast === 'function') showToast('No matching open tasks to export.', 'warning');
      return null;
    }
    const csv = ppHealthBuildTasksCsv(db, exportList, nowWk);
    const filename = `pulseplan-weekly-tasks-${nowWk}.csv`;
    if (typeof shareOrDownloadFile === 'function' && typeof Blob !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      await shareOrDownloadFile(blob, filename, 'text/csv', 'PulsePlan Weekly Tasks Export');
    }
    return csv;
  }

  // Expose public API cleanly on globalThis
  globalThis.ppWeeksBetweenIsoWeeks = ppWeeksBetweenIsoWeeks;
  globalThis.ppResolveTaskWeekForPeriod = ppResolveTaskWeekForPeriod;
  globalThis.ppNormalizeAllocationTasksCollection = ppNormalizeAllocationTasksCollection;
  globalThis.ppGetEffectiveTaskState = ppGetEffectiveTaskState;
  globalThis.ppAutoRolloverAllocationTasks = ppAutoRolloverAllocationTasks;
  globalThis.ppIsTaskMissedInWeek = ppIsTaskMissedInWeek;
  globalThis.ppIsPastTaskWeek = ppIsPastTaskWeek;
  globalThis.ppGetCellTasks = ppGetCellTasks;
  globalThis.ppMatchesTaskFilter = ppMatchesTaskFilter;
  globalThis.ppComputeWeeklyTaskStats = ppComputeWeeklyTaskStats;
  globalThis.ppComputeOwnerTaskBreakdown = ppComputeOwnerTaskBreakdown;
  globalThis.ppComputeWeeklySayDoTrend = ppComputeWeeklySayDoTrend;
  globalThis.ppRenderInlineCellTasksHtml = ppRenderInlineCellTasksHtml;
  globalThis.ppRenderWeeklyTaskSummaryBar = ppRenderWeeklyTaskSummaryBar;
  globalThis.ppRenderRowTaskSummaryHtml = ppRenderRowTaskSummaryHtml;
  globalThis.ppSetTaskFilter = ppSetTaskFilter;
  globalThis.ppToggleMobileSayDoBar = ppToggleMobileSayDoBar;
  globalThis.ppToggleMobileTaskActions = ppToggleMobileTaskActions;
  globalThis.ppHealthToggleMobTools = ppHealthToggleMobTools;
  globalThis.ppGetDefaultTaskOwner = ppGetDefaultTaskOwner;
  globalThis.ppAddAllocationTask = ppAddAllocationTask;
  globalThis.ppToggleAllocationTask = ppToggleAllocationTask;
  globalThis.ppAdminCheckMissedTask = ppAdminCheckMissedTask;
  globalThis.ppToggleDropAllocationTask = ppToggleDropAllocationTask;
  globalThis.ppUpdateAllocationTaskText = ppUpdateAllocationTaskText;
  globalThis.ppUpdateAllocationTaskMeta = ppUpdateAllocationTaskMeta;
  globalThis.ppDeferAllocationTask = ppDeferAllocationTask;
  globalThis.ppDeleteAllocationTask = ppDeleteAllocationTask;
  globalThis.ppConfirmDeleteAllocationTask = ppConfirmDeleteAllocationTask;
  globalThis.ppBuildWeeklyOpsAlignedTasks = ppBuildWeeklyOpsAlignedTasks;
  globalThis.ppOpenInlineTaskInput = ppOpenInlineTaskInput;
  globalThis.ppRenderAllocModalTasks = ppRenderAllocModalTasks;
  globalThis.ppModalAddTask = ppModalAddTask;
  globalThis.ppFlushPendingModalTask = ppFlushPendingModalTask;
  globalThis.ppModalToggleTask = ppModalToggleTask;
  globalThis.ppModalUpdateTaskText = ppModalUpdateTaskText;
  globalThis.ppModalUpdateTaskMeta = ppModalUpdateTaskMeta;
  globalThis.ppModalToggleTaskBlocked = ppModalToggleTaskBlocked;
  globalThis.ppModalToggleDropTask = ppModalToggleDropTask;
  globalThis.ppModalDeferTask = ppModalDeferTask;
  globalThis.ppModalDeleteTask = ppModalDeleteTask;
  globalThis.ppModalToggleTaskSelectMode = ppModalToggleTaskSelectMode;
  globalThis.ppModalToggleTaskSelect = ppModalToggleTaskSelect;
  globalThis.ppModalSelectAllTasks = ppModalSelectAllTasks;
  globalThis.ppModalBulkDeleteTasks = ppModalBulkDeleteTasks;
  globalThis.ppMoveOrCopyCellTasks = ppMoveOrCopyCellTasks;
  globalThis.ppShiftProjectAllocationTasks = ppShiftProjectAllocationTasks;
  globalThis.ppRenderHealthTasksWidget = ppRenderHealthTasksWidget;
  globalThis.ppRefreshHealthTasksCard = ppRefreshHealthTasksCard;
  globalThis.ppHealthSetTasksView = ppHealthSetTasksView;
  globalThis.ppHealthSetTasksOwner = ppHealthSetTasksOwner;
  globalThis.ppHealthToggleOwnerFilter = ppHealthToggleOwnerFilter;
  globalThis.ppHealthSetTasksStatus = ppHealthSetTasksStatus;
  globalThis.ppHealthSetTasksSearch = ppHealthSetTasksSearch;
  globalThis.ppHealthResetTasksFilters = ppHealthResetTasksFilters;
  globalThis.ppHealthToggleTaskDone = ppHealthToggleTaskDone;
  globalThis.ppHealthClearSessionCheckedTasks = ppHealthClearSessionCheckedTasks;
  globalThis.ppHealthSetTaskOwner = ppHealthSetTaskOwner;
  globalThis.ppHealthToggleTaskBlocked = ppHealthToggleTaskBlocked;
  globalThis.ppHealthDeferTask = ppHealthDeferTask;
  globalThis.ppHealthOpenTaskCell = ppHealthOpenTaskCell;
  globalThis.ppHealthBuildTasksCsv = ppHealthBuildTasksCsv;
  globalThis.ppHealthExportTasksCsv = ppHealthExportTasksCsv;
  globalThis.ppInlineToggleTaskBlocked = ppInlineToggleTaskBlocked;
  globalThis.ppOpenInlineTaskOwnerMenu = ppOpenInlineTaskOwnerMenu;
  globalThis.ppOpenInlineTaskBlockerNote = ppOpenInlineTaskBlockerNote;
  globalThis.ppOpenInlineTaskRollNote = ppOpenInlineTaskRollNote;
  globalThis.ppOpenInlineTaskTextEdit = ppOpenInlineTaskTextEdit;
  globalThis.ppSaveInlineCellNote = ppSaveInlineCellNote;
  globalThis.ppOpenInlineNoteInput = ppOpenInlineNoteInput;
})();

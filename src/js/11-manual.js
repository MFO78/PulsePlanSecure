    /* ============================================================================
     * 13. BUILT-IN SEARCHABLE USER MANUAL & FEATURE REFERENCE
     * ============================================================================ */

    const MANUAL_SECTIONS = [
      {
        id: 'overview',
        title: 'Getting Started & 5-Tab Workspace',
        badge: 'Basics',
        keywords: 'getting started demo live database fte days hours weekly pro rata 5-tab roadmap projects health setup data sync visual guide',
        bodyHtml: `
          <p class="text-slate-600 leading-relaxed">
            <strong>PulsePlanSecure v10.5</strong> is a self-contained, offline-first engineering portfolio, capacity, schedule, and financial command centre.
            All data lives locally in your browser or inside AES-256-GCM encrypted <code class="px-1 py-0.5 rounded bg-slate-100 font-mono">.json</code> files synced via OneDrive, Google Drive Desktop, SharePoint, or a company network folder.
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">5-Tab Workspace Architecture</div>
              <p class="text-slate-600 leading-relaxed">Navigate effortlessly across <strong>Roadmap</strong> (matrix &amp; Weekly Ops), <strong>Projects</strong> (Portfolio, Milestones, PBS &amp; Gantt), <strong>Health</strong> (Command, Capacity, Delivery, Budget &amp; Baselines), <strong>Setup</strong> (Departments, Holidays, People Directory &amp; Units), and <strong>Data &amp; Sync</strong> (Shared File, Vaults, RBAC &amp; Exports) &mdash; or press <code class="px-1 rounded bg-white font-mono">Ctrl+K</code> to jump anywhere.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Weekly Source of Truth (Pro-Rata)</div>
              <p class="text-slate-600 leading-relaxed">Allocations and capacities are stored per <strong>ISO Week</strong> as a continuous <strong>FTE</strong> headcount rate. Switching between <strong>FTE</strong>, <strong>Days</strong>, and <strong>Hours</strong> converts automatically (default <code class="px-1 rounded bg-white font-mono">1.0 FTE = 5d/wk = 40h/wk</code>). Monthly edits pro-rate seamlessly across 4-week and 5-week ISO months.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Comprehensive Demo Sandbox</div>
              <p class="text-slate-600 leading-relaxed">Toggle <strong>Demo: ON</strong> in the header to explore a complete multi-project portfolio (Roadmap, 3 CPM Gantt plans, 4 multi-level PBS trees, milestone dependency chains, blocked/rolled tasks, People Directory &amp; Company Holidays) isolated from your Live DB. Click <strong>Reset</strong> anytime to restore it.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Product Showcase, Visual Quick Guide &amp; Install App</div>
              <p class="text-slate-600 leading-relaxed">Click your initials pill in the header to reopen the 5-step interactive <strong>Product Showcase</strong> (tailored for High-Tech, Mechanical, Software, or Startup teams, finishing in a one-step Launchpad), view the <strong>Visual Quick Guide</strong>, toggle <strong>Dark Mode</strong>, or click <strong>Install App</strong> for offline PWA support.</p>
            </div>
          </div>`,
      },
      {
        id: 'roadmap',
        title: 'Unified Roadmap Matrix & Weekly Ops',
        badge: 'Roadmap',
        keywords: 'roadmap matrix department project weeks months fte color accent fill 3-level glass solid transparent drag drop copy period range comments capacity override bottleneck owner tasks say-do triage weekly ops quick alloc inline note block drop rolled note auto bullets remove task align toggle default department overview past week missed tasks admin only escape dismiss viewport clamped carried-over bottom append',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Clean Meeting-Ready Canvas with Weekly Ops &amp; Facilitate Modes</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Grouping, Timeline &amp; Sorting:</strong> Switch rows between <strong>By Dept</strong> (capacity vs. load), <strong>By Project</strong> (effort across teams with <strong>&#9888; Over</strong> badges), and <strong>Timeline</strong> (Executive Gantt bars with effort intensity &amp; milestone diamonds).</li>
                <li>&bull; <strong>Weekly Ops Mode (<code class="px-1 rounded bg-white font-mono">W</code>) &amp; Facilitator Focus:</strong> Entering Weekly Ops automatically filters to your department by default (restoring your prior department filter on exit; explicit <em>All Departments</em> users stay unfiltered). Work in a streamlined 2-week standup layout with <strong>Say-Do</strong> completion pills, toggleable <strong>Last Week &harr; This Week</strong> task alignment (showing a numerical/alphabetical sort-order notice and <em>Not present</em> / <em>Not scheduled this week</em> placeholders; in Default non-aligned view, newly added allocations and tasks append at the bottom of the cell until refresh), compact <strong>Carry-Over &amp; Blocker Triage</strong> (Done / Keep / Defer / Drop / Unblock), <strong>Copy Weekly Minutes</strong>, and Admin <strong>Facilitator Quick Capture</strong> supporting both <strong>Task</strong> (with <strong>Blocked</strong> toggle) and <strong>Note</strong> capture with People Directory <code class="px-1 rounded bg-white font-mono">[CODE]</code> owners. Exiting Weekly Ops or Facilitate resets the active pillbox cleanly while preserving your displayed weeks/months.</li>
                <li>&bull; <strong>Inline Task Pillboxes, Remove, Click-to-Edit &amp; + Note:</strong> Every task card shows interactive <strong>Owner</strong> (<code class="px-1 rounded bg-white font-mono">[CODE] @Owner</code> / <code class="px-1 rounded bg-white font-mono">+ Owner</code>), <strong>Block / Blocked</strong> (+ clickable inline <em>Blocker note</em>), clickable <em>Rolled note</em> (<code class="px-1 rounded bg-white font-mono">&#8627; Add rolled note...</code>), <strong>Drop / Restore</strong>, and a confirmation-guarded <strong>Remove</strong> pillbox across Roadmap, Weekly Ops, and Facilitate. <strong>Past-week read-only rules:</strong> for non-administrators, <strong>all past weeks are completely read-only</strong> across tasks (add, check/reopen, edit text/owner/block/drop/delete, missed traces, and past-week <strong>Carried-Over &amp; Blocked on Other Projects</strong> checkboxes), notes/comments, manpower allocations (inline edit, steppers, quick allocate, extend, drag/drop, move/delete, bottleneck trim/shift, clear period, CSV/Gantt seed), and capacity overrides&mdash;past columns show a <strong>&#128274; Past</strong> badge and dialogs open read-only; <strong>Administrators</strong> retain full edit access including allocating past-week tasks and checking past <strong>missed</strong> task traces inline, in the Allocation modal, and in Weekly Check-In. Click any task text or note directly to edit inline (only the checkbox marks a task done). Click <strong>+ Note</strong> beside <strong>+ Task</strong> to edit cell notes directly inside any card with live <code class="px-1 rounded bg-white font-mono">- </code> automatic bullet lists while typing.</li>
                <li>&bull; <strong>Time Scale, Standard vs. Overview &amp; Interval Jump:</strong> Switch between <strong>Months</strong> and <strong>Weeks</strong> (1&ndash;6 editable columns, or 12/18/24 Overview). Step with <code class="px-1 rounded bg-white font-mono">&larr;/&rarr;</code> or jump by interval with <code class="px-1 rounded bg-white font-mono">Shift+&larr;/&rarr;</code>.</li>
                <li>&bull; <strong>Row Labels &amp; Size:</strong> Inside <strong>Filters &amp; Display</strong>, toggle <strong>Vertical</strong> (62 px compact spine) vs. <strong>Detailed</strong> (248 px panel with Peak %, Manager/Owner, Budget bars &amp; Milestones), and set <strong>Notes &amp; Tasks</strong> size (<strong>Norm / Large / XL</strong>).</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Fast Inline Editing, Quick Allocate &amp; 3-Level Glass vs. Solid Finish</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Always-Visible + Quick Alloc Pillboxes, Inline Edit &amp; Hover Steppers:</strong> <strong>+ Quick Alloc</strong> (beside <strong>+ Add</strong>) stays visible on both empty and populated cells across standard Roadmap, Weekly Ops, Facilitate, mobile cards, and 7&ndash;24 period Overview views. In narrow columns, it opens as a <strong>viewport-clamped</strong> floating popover (never clipped by table edges) that dismisses cleanly on <code class="px-1 rounded bg-white font-mono">Esc</code>, outside click, or scroll. Use <strong>Copy prev</strong> pills, project/dept dropdowns, preset effort pills, or Admin quick notes&mdash;without opening the Allocate modal. Click any value (including all <code class="px-1 rounded bg-white font-mono">0 FTE</code> non-Admin cards across note-only, tasks-only, and mobile views) to edit effort inline or tap <strong>+</strong> to step, navigate with <strong>Arrow Keys + Enter/F2</strong>, or hover cards for <strong>&minus; / +</strong> stepping, <strong>&rarr;</strong> extend, and <strong>&#9678;</strong> Spotlight.</li>
                <li>&bull; <strong>One-Click Bottleneck Resolver:</strong> Click <strong>Fix</strong> on any overallocated cell to trim (honouring custom over-thresholds, rounding safely down, and preserving zero weeks in uneven months), defer +1 period, or add a temporary contractor buffer (1-click Undoable).</li>
                <li>&bull; <strong>4 Card Colour Schemes (incl. Glass vs. Solid 3-Level):</strong> Choose <strong>Accent</strong>, <strong>Fill</strong>, <strong>By FTE</strong> (6-tier heat scale), or <strong>3-Level</strong> (Green / Yellow / Red demand tiers). Open <strong>&#9881; Tune</strong> to configure thresholds and switch between the modern semi-transparent <strong>Glass</strong> finish and the high-opacity <strong>Solid</strong> finish.</li>
              </ul>
            </div>
          </div>`,
      },
      {
        id: 'projects',
        title: 'Projects Hub: Portfolio, Milestones, PBS & Gantt',
        badge: 'Projects',
        keywords: 'projects portfolio milestones dependencies critical path pbs product breakdown structure swap pareto gantt cpm predecessors fs ss ff sf expand collapse multi-select xml ms project pdf bar labels detach window second screen multi-window side-by-side reference window multi-project',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Projects &rarr; Portfolio &amp; Milestones</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Unified Portfolio Grid &amp; Gantt-Driven MSP Lock:</strong> Manage Committed (FTE), Tentative/Pipeline, and Admin (Non-FTE) projects, search and filter by status/archived, multi-select rows for bulk Delete or Archive, Shift full project timelines (<code class="px-1 rounded bg-white font-mono">&#8644; Shift</code>), clone projects, or launch <strong>PBS</strong>, <strong>Gantt</strong>, and <strong>MSP</strong>. Gantt task count pillboxes guard against lock poisoning and Demo leaks while scanning renamed/case-insensitive files accurately. When a project has local Gantt tasks, <strong>MSP</strong> automatically disables (explaining on hover that the local Gantt is now the driver) and re-enables if all Gantt tasks are removed.</li>
                <li>&bull; <strong>Milestones Search, Filters, Source Badges &amp; Bulk Updates:</strong> Search and filter Milestones by Project, Department, Drift (Slipped/On Plan/Early), Source (<strong>Gantt / MSP / Manual</strong>), and Status; jump directly via <strong>Open Gantt</strong>; multi-select rows for bulk <strong>Status Change</strong>, <strong>Shift Weeks</strong>, or Delete; run one-click <strong>Cascade Dates</strong>; and export <code class="px-1 rounded bg-white font-mono">.ics</code> calendar events.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-1.5">
              <div class="font-bold text-indigo-950">Per-Project Gantt Schedule (CPM, Baselines &amp; Vector PDF)</div>
              <ul class="space-y-1 text-slate-700 leading-relaxed">
                <li>&bull; <strong>WBS Hierarchy, Predecessor Logic &amp; Manual Critical Override:</strong> Build phases and leaf tasks with Expand/Collapse summary folders, multi-select checkboxes for bulk task deletion, <code class="px-1 rounded bg-white font-mono">FS / SS / FF / SF</code> links + lag days, automatic cycle detection naming exact conflicting tasks, live CPM <strong>Critical Path</strong> highlighting, a manual <strong>Crit</strong> checkbox column overriding CPM (rolling up to summaries), and live computed end previews inside Task Details as you adjust duration.</li>
                <li>&bull; <strong>Multi-Window Detachment &amp; Side-by-Side Reference Windows (Second Screen):</strong> Click <strong>Detach</strong> on any <strong>Gantt</strong> or <strong>PBS</strong> dialog to pop it out into its own standalone editable window, or click <strong>Side-by-Side</strong> in the header to open additional read-only reference windows across multiple projects simultaneously. All pop-out windows stay compliant with strict CSP (zero inline scripts), sync only theme/accent classes (ignoring focus-mode styles), keep detached Gantt sync badges live, and close automatically on sign-out or lock.</li>
                <li>&bull; <strong>Company Holidays, Baselines, Master Gantt &amp; Sync:</strong> Sync Company Holidays defined in <strong>Setup</strong> straight into project calendars, capture Schedule Baselines to inspect task/project variance slips, sync Gantt milestones bidirectionally with Roadmap milestones, and open the read-only <strong>Automatic Master Gantt</strong> (built live from all available project Gantts) from Projects, Health, any Gantt header, or <code class="px-1 rounded bg-white font-mono">Ctrl+K</code>.</li>
                <li>&bull; <strong>Independent Link XML (Live Read-Only) &amp; Import MS Project:</strong> Use <strong>Import MS Project</strong> for one-time <code class="px-1 rounded bg-white font-mono">.xml</code> schedule import/export, or click the separate <strong>Link XML</strong> button to connect an external MS Project <code class="px-1 rounded bg-white font-mono">.xml</code> source for automatic updates (live polling in desktop Chrome/Edge; one-click <strong>Reload XML</strong> in other browsers). Linked XML Gantts stay read-only until you click <strong>Unlink XML</strong>. Run <strong>Loading Check</strong> to detect Gantt weeks with <code class="px-1 rounded bg-white font-mono">0 FTE</code> on the Roadmap, export multi-page Vector PDFs showing both the WBS table and chart with task names rendered inside/beside bars, and store encrypted <code class="px-1 rounded bg-white font-mono">gantt_&lt;CODE&gt;.json</code> sidecars in a linked Gantt folder.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-teal-50/60 border border-teal-200 space-y-1.5">
              <div class="font-bold text-teal-950">Product Breakdown Structure (PBS) &amp; SWaP-C Rollups</div>
              <p class="text-slate-700 leading-relaxed">Open <strong>PBS</strong> on any project to manage multi-level deliverable trees with Expand/Restore fullscreen, <strong>Detach</strong> editable pop-out windows, or multi-project <strong>Side-by-Side</strong> read-only reference windows, plus maturity gates, non-double-counting Mass/Power/Unit Cost rollups, lead-time vs. milestone risk warnings, 80/20 Pareto charts, customizable 27-field PDF reports, SVG diagrams, and encrypted <code class="px-1 rounded bg-white font-mono">pbs_&lt;CODE&gt;.json</code> folder sync.</p>
            </div>
          </div>`,
      },
      {
        id: 'presenting',
        title: 'Present Mode, Spotlight & Print Slide',
        badge: 'Presenting',
        keywords: 'present mode projector spotlight fullscreen hide empty print slide pdf actions 1 2 3 4 periods',
        bodyHtml: `
          <p class="text-slate-600 leading-relaxed">
            Because the unified Roadmap is already meeting-ready, presenting to a steering committee takes a single click—no separate mode to reconfigure.
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Present Mode (F)</div>
              <p class="text-slate-600 leading-relaxed">Click <strong>Present</strong> in the roadmap toolbar (or press <code class="px-1 rounded bg-white font-mono">F</code>) to enter distraction-free fullscreen. Editing chrome (Undo/Redo, hover steppers, cell bars, and totals footer) hides automatically while keeping your exact horizon, filters, and card colours. Press <code class="px-1 rounded bg-white font-mono">Esc</code> or <code class="px-1 rounded bg-white font-mono">F</code> to exit.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Project Spotlight (&#9678;)</div>
              <p class="text-slate-600 leading-relaxed">Pick any project from the <strong>Spotlight</strong> dropdown in <strong>Filters &amp; Display</strong>, hover any card and click <strong>&#9678;</strong>, or click a vertical Project row spine. Matching cards highlight with a crisp ring while other items dim—press <code class="px-1 rounded bg-white font-mono">Esc</code> to clear.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Instant Horizon Zoom (1–4)</div>
              <p class="text-slate-600 leading-relaxed">Press <code class="px-1 rounded bg-white font-mono">1</code>, <code class="px-1 rounded bg-white font-mono">2</code>, <code class="px-1 rounded bg-white font-mono">3</code>, or <code class="px-1 rounded bg-white font-mono">4</code> anytime on the Roadmap tab to zoom into 1–4 equal-width columns with full date ranges.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Actions Menu: Print Slide &amp; Vector PDF</div>
              <p class="text-slate-600 leading-relaxed">Open <strong>Actions &#9662;</strong> in the roadmap bar to add a Milestone, save a Snapshot, export a <strong>Print Slide (Light)</strong> (always crisp light mode, zero cropped columns), or generate a multi-page <strong>Export Vector PDF</strong>.</p>
            </div>
          </div>`,
      },
      {
        id: 'powertools',
        title: 'Shift Schedule, What-If, Setup & People Directory',
        badge: 'Setup & Tools',
        keywords: 'shift project slip delay holiday shutdown company holidays people directory department owners tech leads code manager lead optional pbs module capacity range budget archive completed what-if scenario sandbox clone saved views presets csv excel paste import executive command kpi targets',
        bodyHtml: `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">&#8644; Shift Project Schedule (&plusmn;N Wks/Mos)</div>
              <p class="text-slate-600 leading-relaxed">Click <strong>&#8644; Shift</strong> on any project row in <strong>By Project</strong> view or in <strong>Projects &rarr; Portfolio</strong> to move allocations, comments, and milestones together (with optional baseline preservation to track slip, plus full Undo).</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">What-If Scenario Sandbox (Full DB + Gantt &amp; PBS Isolation)</div>
              <p class="text-slate-600 leading-relaxed">Click <strong>What-If</strong> in the top header to clone your real <strong>Live DB</strong>—including active <strong>Gantt</strong> and <strong>PBS</strong> caches—into an isolated in-memory sandbox. Test hiring ramps, schedule slips, or BOM changes safely while reviewing the <strong>Executive Diff Summary</strong> before clicking <strong>Commit to Live</strong> or <strong>Discard</strong>.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Setup &rarr; Departments, Holidays &amp; People Directory</div>
              <p class="text-slate-600 leading-relaxed">Assign separate Department <strong>Manager</strong> and <strong>Lead</strong> dropdowns populated from the People Directory, configure capacity, day rate, grouped <strong>Variable Capacity &amp; Holiday/Shutdown %</strong> spans, and <strong>Company Holidays</strong> (auto-synced into Gantt calendars). Each People Directory entry now includes a <strong>Department</strong> field (with directory filtering, sorting, Team Users badges, and automatic user-department resolution for Weekly Ops) alongside inline <strong>Name + Code</strong> (<code class="px-1 rounded bg-white font-mono">[CODE]</code>) rename propagation across Projects, Departments, and Tasks.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Units, Thresholds, KPI Targets &amp; Optional Workspace Modules</div>
              <p class="text-slate-600 leading-relaxed">Configure working days/hours per week, utilisation thresholds, currency, and Admin-only <strong>Executive Command KPI Targets</strong> (<code class="px-1 rounded bg-white font-mono">Say-Do Target %</code>, <code class="px-1 rounded bg-white font-mono">Max Acceptable Drift</code>, <code class="px-1 rounded bg-white font-mono">Max Peak Load %</code>; read-only for non-Admins) inside full-width settings cards under <strong>Setup &rarr; Units &amp; Modules</strong>, alongside toggles for optional workspace modules (<strong>Per-Project Gantt</strong> and <strong>Product Breakdown Structure (PBS)</strong>). Budgets compare <strong>Labour + External Consultants + PBS Materials</strong> everywhere.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Executive Briefing &amp; Saved Views</div>
              <p class="text-slate-600 leading-relaxed">Use <strong>Actions &#9662; &rarr; Copy Executive Briefing</strong> to copy a status summary for Email/Slack/Teams, and bookmark horizon/filter combinations via <strong>Views</strong>.</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="font-bold text-slate-900">Multi-Mode Excel / CSV Round-Trip</div>
              <p class="text-slate-600 leading-relaxed">Open <strong>Data &amp; Sync &rarr; Import CSV / Excel</strong> to paste <strong>Allocations</strong>, <strong>Variable Capacities</strong>, or <strong>Milestones</strong> with live preview &amp; Undo, or export Matrix CSVs with costs and notes.</p>
            </div>
          </div>`,
      },
      {
        id: 'health',
        title: 'Health Tab: Command, Capacity, Delivery, Budget & Baselines',
        badge: 'Health',
        keywords: 'health kpi chart heatmap executive command center pulse score battle hud fullscreen quadrant drift sparklines baseline targets copy summary keyboard arrows stacked overlap capacity delivery gantt pbs lead time risk budget pareto cost split baselines audit snapshot comparison diff changelog say-do trend owner breakdown open rolled tasks csv export grouped admin restore 7 weeks centered current week now pipeline accent unloaded shard banner period split',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">5 Focused Health Sub-Tabs (Executive Command Center + Independent 7-Week Period Bar)</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Executive Command Center (<code class="px-1 rounded bg-white font-mono">Health &rarr; Command</code>):</strong> Top-down cockpit presenting a composite <strong>Pulse Score (0&ndash;100)</strong> with expandable <strong>Formula</strong> breakdown across 4 weighted pillars (<strong>Execution Momentum</strong>, <strong>Capacity Pressure</strong>, <strong>Delivery &amp; Supply Risk</strong>, and Finance-gated <strong>Financial Trajectory</strong>&mdash;strictly 3 pillars with zero cost/currency leaks for non-Finance users), each with inline <strong>mini-sparklines</strong> and target guides. Includes a <strong>single-line Baseline Selector &amp; Comparison Strip</strong> (<code class="px-1 rounded bg-white font-mono">Drift &Delta;</code>, <code class="px-1 rounded bg-white font-mono">Effort &Delta;</code>, <code class="px-1 rounded bg-white font-mono">Labor &Delta;</code>), <strong>Unified Trajectory &amp; Forecast</strong> with dotted <strong>Base load</strong> overlay, side-by-side <strong>Dual Risk Quadrants &amp; Drift</strong> (Projects &amp; Departments with explicit estimation formulas, filter-invariant drill-down/return, deterministic bubble/label de-overlapping with leader lines &amp; stroke halos, hover focus dimming, clickable <strong>Stacked &times;N</strong> overlap pills, <strong>Arrows</strong> / <strong>Moving</strong> toggles, and <code class="px-1 rounded bg-white font-mono">vs base</code> deltas), ranked <strong>Corrective Actions Radar</strong> with 1-click jumps, <strong>Fullscreen HUD</strong>, per-user preference persistence (<code class="px-1 rounded bg-white font-mono">4W/8W/12W/Qtr</code>, Dept, Baseline, toggles), Admin <strong>Targets</strong> jump button, Finance-redacted <strong>Copy Summary</strong> clipboard brief, live <strong>What-If</strong> delta strip, and <strong>2-Page Vector Brief PDF</strong>.</li>
                <li>&bull; <strong>Health-Only Period Selection:</strong> Health &amp; Audit uses its own period control bar independent of the Roadmap matrix, defaulting to <strong>7 weeks centered on the current week</strong> with <strong>1&ndash;24 period granularity</strong>. Current-week highlights automatically use the active workspace accent colour (Teal or Indigo) across <strong>Organisation Load vs. Variable Capacity</strong>, <strong>Pareto Analysis (80/20 Drivers)</strong>, and the <strong>Department &times; Period Capacity Heatmap</strong>, while <strong>Now</strong> and <strong>Pipeline</strong> use opposite workspace accent colours so they remain clearly distinct.</li>
                <li>&bull; <strong>Capacity &amp; Tasks:</strong> Track Average Utilisation %, Bottleneck Slots, unified crisp HTML/CSS <strong>Organisation Load vs. Variable Capacity</strong> chart (aligned with <strong>Portfolio Master Gantt</strong>, <strong>Open WIP by Owner</strong>, and <strong>8-Week Say-Do Trend</strong>), clickable Heatmap, and the upgraded <strong>Weekly Task Execution Tracker</strong> featuring an <strong>8-Week Say-Do Trend</strong>, <strong>By-Owner</strong> Say-Do/WIP summary, a unified <strong>Open &amp; Rolled Tasks</strong> table (with inline Owner/Block/Rolled Note/Defer/Done actions that stay checked until switching menus), Owner/Status/Search filters, and <strong>CSV export</strong>. Whenever the selected Health range overlaps an unloaded periodic split shard, an amber <strong>Unloaded period data</strong> banner appears above the task tracker with one-click <strong>Open</strong> buttons (even when active tasks are also present).</li>
                <li>&bull; <strong>Delivery &amp; Schedule:</strong> Inspect the aligned HTML/CSS <strong>Portfolio Master Gantt</strong> (with <strong>Open Full Master Gantt</strong> shortcut and Vector PDF embed), live <strong>Gantt Schedule Health Rollup</strong>, <strong>Gantt &harr; Roadmap Loading Check</strong>, and <strong>PBS Procurement Lead-Time Risks</strong> with one-click <strong>&rarr; Gantt</strong> procurement task creation.</li>
                <li>&bull; <strong>Budget &amp; Drivers:</strong> Inspect <strong>Burn &amp; Budget Analysis</strong> (Labour + External Consultants + PBS Materials), multi-period consultant attribution, <strong>Spending Split</strong>, and crisp HTML/CSS interactive <strong>80/20 Pareto</strong> charts aligned with the Health dashboard styling.</li>
                <li>&bull; <strong>Baselines &amp; Audit:</strong> Pin/save full-DB encrypted snapshots (with <strong>Admin-only restore</strong> and Finance-gated values), compare <strong>Baseline (A)</strong> against Live or Snapshot (B), inspect the <strong>Grouped / Flat</strong> Audit &amp; <strong>Change Log</strong> (with expandable before/after field diffs across Roadmap, Tasks, Notes, Gantt, PBS, Setup &amp; External Costs, Finance-gated), and review the <strong>What Changed Since Last Open</strong> digest.</li>
              </ul>
            </div>
          </div>`,
      },
      {
        id: 'sync',
        title: 'Data & Sync: Encrypted Files, Vaults, RBAC & Exports',
        badge: 'Data & Sync',
        keywords: 'data sync shared file google drive conflict guard overwrite reload backup json csv pdf export offline retention rolling prune rbac finance vault pbs folder gantt folder workspace folder periodic split shard merge back granularity portability verify all shards 3-way merge last login remember clear remembered department badge window source default executive command',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Shared Folder Auto-Sync, Workspace Coordination &amp; Periodic Read/Write Split</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; Link a shared <code class="px-1 rounded bg-white font-mono">.json</code> file in OneDrive, Google Drive Desktop, SharePoint, or a network folder from <strong>Data &amp; Sync</strong>. Edits auto-save with AES-256-GCM encryption and teammate changes auto-reload.</li>
                <li>&bull; <strong>Workspace Folder Coordination:</strong> Opening a database or workspace folder automatically defaults <strong>Gantt</strong> (<code class="px-1 rounded bg-white font-mono">gantt_&lt;CODE&gt;.json</code>), <strong>PBS</strong> (<code class="px-1 rounded bg-white font-mono">pbs_&lt;CODE&gt;.json</code>), <strong>Snapshots / Audit</strong> (<code class="px-1 rounded bg-white font-mono">pulseplan-snapshot-v2</code> / <code class="px-1 rounded bg-white font-mono">pulseplan-auditlog-v1</code>), and <strong>Finance Vault</strong> (Split-DEK encrypted rates &amp; budgets) links to that same folder while preserving any explicit separate links.</li>
                <li>&bull; <strong>Main DB Periodic Read/Write Split:</strong> Keep the main encrypted database compact over multi-year use by splitting older tasks and comments into AES-256-GCM encrypted <strong>Annual, Half-Year, or Quarterly</strong> read/write shard files (<code class="px-1 rounded bg-white font-mono">pulseplan-period-shard</code>) via aligned 3-column stacked controls. Uses atomic write-first safeguards, <strong>3-way pre-write conflict merging</strong> on shard flush (preserving teammate additions and local deletions), dirty-shard protection during sync and JSON export, coalesced concurrent auto-loads (with automatic retry cooldown reset on file switch), Demo/What-If sandbox guards, and key rotation alongside master password changes. Click <strong>Verify All Shards</strong> to integrity-check all <code class="px-1 rounded bg-white font-mono">period_*</code>, <code class="px-1 rounded bg-white font-mono">gantt_*</code>, and <code class="px-1 rounded bg-white font-mono">pbs_*</code> files in the linked folder.</li>
                <li>&bull; <strong>Pre-Write Conflict Guard:</strong> Before writing, PulsePlanSecure verifies disk timestamps and surfaces a 3-way auto-merge or Sync Conflict dialog if a teammate saved concurrently.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1.5">
              <div class="font-bold text-amber-950">When &amp; How to Merge Shards Back</div>
              <p class="text-slate-700 leading-relaxed">In normal day-to-day use you <strong>do not</strong> need to merge shards back&mdash;because every shard stays read/write on demand and automatically flushes edits back to its own <code class="px-1 rounded bg-white font-mono">period_*.json</code> file. <strong>Merge Back</strong> is an administrative escape hatch for four situations:</p>
              <ul class="space-y-1 text-slate-700 leading-relaxed">
                <li>&bull; <strong>No lock-in (reversibility):</strong> Undo periodic splitting cleanly and return to a single Main DB file with zero data loss if your database stays small enough not to need separate files.</li>
                <li>&bull; <strong>Changing split granularity:</strong> Consolidate existing shards (for example, <strong>Quarterly</strong> <code class="px-1 rounded bg-white font-mono">2025-Q1&hellip;Q4</code> &harr; <strong>Yearly</strong> <code class="px-1 rounded bg-white font-mono">2025</code>) and delete the old files so the next split creates clean, non-overlapping files at the new granularity.</li>
                <li>&bull; <strong>Single-file portability / handoff:</strong> Fold all historical tasks and comments back into one self-contained <code class="px-1 rounded bg-white font-mono">.json</code> file before emailing a backup, archiving, or moving to a browser without a linked folder.</li>
                <li>&bull; <strong>Eliminating tiny / nearly empty shards:</strong> Remove redundant files that only hold a handful of leftover items after cleanup.</li>
              </ul>
              <p class="text-slate-700 leading-relaxed"><strong>How:</strong> Open <strong>Data &amp; Sync &rarr; Periodic DB Split (Read/Write Shards)</strong>, find the period row, and click <strong>Merge Back</strong>. PulsePlanSecure loads the shard if unloaded, folds its tasks and comments into the Main DB, removes its manifest entry, deletes the stale <code class="px-1 rounded bg-white font-mono">period_&lt;id&gt;.json</code> file from the linked folder (preventing deleted tasks from resurrecting on future splits), logs the action, and saves the Main DB (disabled in Demo / What-If mode).</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Multi-User RBAC, Remembered Sign-In, Vector PDF &amp; Retention Hygiene</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Per-Tab User Access Control &amp; Remembered Last Login:</strong> Provision accounts inside full-width cards under <strong>Data &amp; Sync &rarr; Security &amp; Access Control</strong> with independent checkboxes for <em>Roadmap</em>, <em>Projects</em>, <em>Health</em>, <em>Setup</em>, <em>Data &amp; Sync</em>, <em>Finance Access</em>, and delegated <em>Administrator</em> rights, plus a per-user <strong>Default: Executive Command</strong> landing option (enabled on the <em>Executive / Finance</em> preset and gated by Health access). The browser remembers the <strong>last signed-in user</strong> per file (non-sensitive identifier only, surviving sign-out/lock) and presents that account as the first pre-selected option next time, displaying a non-sensitive <strong>Department badge</strong> on the login preview card plus a <strong>Clear remembered</strong> button to reset the selection back to Administrator.</li>
                <li>&bull; <strong>Vector PDF &amp; Rolling Dump Retention (Data &amp; Sync):</strong> Generate executive PDF decks with Pareto charts and comments appendices using the explicit <strong>Window Source</strong> selector (<strong>Roadmap</strong> vs. <strong>Health</strong>, defaulting to <strong>Health</strong> when opened from the Health tab), and configure <strong>Rolling Dump History &amp; File Retention Caps</strong> (including <em>Max Dump History 5&ndash;100</em> with hover <code class="px-1 rounded bg-white font-mono">?</code> guide) cleanly in <strong>Data &amp; Sync</strong>.</li>
              </ul>
            </div>
          </div>`,
      },
      {
        id: 'mobile',
        title: 'Mobile & Touch Workflow',
        badge: 'Mobile',
        keywords: 'mobile phone tablet touch cards grid swipe accordion bottom sheet share 5-tab',
        bodyHtml: `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <div class="font-bold text-slate-900">Mobile-First Hybrid Layout &amp; 5-Tab Navigation</div>
            <ul class="space-y-1 text-slate-600 leading-relaxed">
              <li>&bull; Below 768 px, PulsePlanSecure switches to a <strong>Period-Focus Card Deck</strong> with swipeable week/month pills (carrying live health dots), expandable accordions, large touch steppers, and a clean 5-tab bottom bar (<strong>Roadmap, Projects, Health, Setup, Data</strong>).</li>
              <li>&bull; Tap <strong>Grid / Cards</strong> in the top header anytime to peek at the compact 2D table, tap <strong>&#8943;</strong> on any card for the Touch Action Sheet, or use <strong>Share / Save JSON</strong> for native iOS/Android sharing.</li>
            </ul>
          </div>`,
      },
      {
        id: 'shortcuts',
        title: 'Command Palette, Undo/Redo & Keyboard Shortcuts',
        badge: 'Shortcuts',
        keywords: 'command palette ctrl k cmd k weekly ops w undo redo ctrl z ctrl y keyboard shortcuts arrow left right escape fullscreen today meeting manual executive command',
        bodyHtml: `
          <p class="text-slate-600 leading-relaxed">
            Press <code class="px-1 rounded bg-slate-100 font-mono">Ctrl+K</code> (or <code class="px-1 rounded bg-slate-100 font-mono">Cmd+K</code>) anywhere to open the <strong>Command Palette</strong> (jump across tabs, Health sub-tabs, projects, departments, and quick actions). PulsePlanSecure also keeps a <strong>30-step Undo / Redo</strong> stack across active edits.
          </p>
          <div class="overflow-x-auto rounded-xl border border-slate-200">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th scope="col" class="px-3 py-2 font-bold">Shortcut</th>
                  <th scope="col" class="px-3 py-2 font-bold">Action</th>
                  <th scope="col" class="px-3 py-2 font-bold">Where</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Ctrl+K / Cmd+K</td><td class="px-3 py-2">Open Command Palette (jump to any tab, sub-tab, or tool)</td><td class="px-3 py-2 text-slate-500">Global</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Ctrl+Z / Cmd+Z</td><td class="px-3 py-2">Undo last roadmap, Gantt, PBS, or setup edit</td><td class="px-3 py-2 text-slate-500">Global</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Ctrl+Y / Cmd+Shift+Z</td><td class="px-3 py-2">Redo last undone edit</td><td class="px-3 py-2 text-slate-500">Global</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">W</td><td class="px-3 py-2">Toggle 2-week Weekly Ops Focus Mode</td><td class="px-3 py-2 text-slate-500">Roadmap Tab</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">&larr; / &rarr; (or Shift+&larr;/&rarr;)</td><td class="px-3 py-2">Step 1 period (or jump by full visible interval)</td><td class="px-3 py-2 text-slate-500">Roadmap Tab</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Arrows / Enter / F2</td><td class="px-3 py-2">Navigate Roadmap cells and start inline FTE editing (or open cell modal)</td><td class="px-3 py-2 text-slate-500">Roadmap Matrix</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Arrows / Enter / Space / Esc</td><td class="px-3 py-2">Cycle quadrant bubbles, inspect selected item, or clear selection before exiting Fullscreen HUD</td><td class="px-3 py-2 text-slate-500">Executive Command Center</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">T / / / A</td><td class="px-3 py-2">Jump to Today / Focus Search / Allocate Manpower</td><td class="px-3 py-2 text-slate-500">Roadmap Tab</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">1 / 2 / 3 / 4</td><td class="px-3 py-2">Show 1, 2, 3, or 4 equal-width weeks/months</td><td class="px-3 py-2 text-slate-500">Roadmap Tab</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">F</td><td class="px-3 py-2">Toggle distraction-free Present (Fullscreen) mode</td><td class="px-3 py-2 text-slate-500">Roadmap Tab</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Esc</td><td class="px-3 py-2">Close menus/modal &rarr; Clear Spotlight &rarr; Exit Present mode</td><td class="px-3 py-2 text-slate-500">Global</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">Alt + Drag</td><td class="px-3 py-2">Copy an allocation card instead of moving it</td><td class="px-3 py-2 text-slate-500">Roadmap Matrix</td></tr>
                <tr><td class="px-3 py-2 font-mono font-bold text-indigo-700">?</td><td class="px-3 py-2">Open this User Manual</td><td class="px-3 py-2 text-slate-500">Global</td></tr>
              </tbody>
            </table>
          </div>`,
      },
    ];

    let _manualActiveSection = 'all';

    function openManualModal(sectionId = 'all') {
      _manualActiveSection = sectionId || 'all';
      showModal(`
        <div class="p-5 space-y-4 text-xs">
          <div class="w-10 h-1.5 rounded-full bg-slate-300 mx-auto sm:hidden" aria-hidden="true"></div>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 id="modalTitle" class="text-base font-extrabold text-slate-900">PulsePlanSecure User Manual</h2>
                <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold uppercase shrink-0">v10.5 &bull; Offline-Ready</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5">Complete guide to the 5-tab workspace, Roadmap, Projects (PBS &amp; Gantt), Health, Setup, and Encrypted Sync.</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" onclick="closeModal(); openWelcomeModal();" class="px-2.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold transition cursor-pointer whitespace-nowrap">Visual Quick Guide</button>
              <button type="button" aria-label="Close manual" onclick="closeModal()" class="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl font-bold leading-none shrink-0">&times;</button>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <label for="manualSearchInput" class="sr-only">Search manual topics</label>
            <input id="manualSearchInput" type="text" placeholder="Search manual (e.g., spotlight, conflict, undo, PDF, pro-rata)..." oninput="renderManualContent()"
              class="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800" />
          </div>

          <div id="manualTopicTabs" class="flex flex-wrap items-center gap-1.5 pb-0.5"></div>

          <div id="manualBodyContent" class="space-y-4 max-h-[56dvh] overflow-y-auto pr-1"></div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
            <span>Tip: Press <code class="px-1 rounded bg-slate-100 font-mono">?</code> anytime to open this guide.</span>
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shrink-0">Close Manual</button>
          </div>
        </div>`, 'max-w-4xl');

      renderManualContent();
    }

    function setManualSection(secId) {
      _manualActiveSection = secId || 'all';
      renderManualContent();
    }

    function renderManualContent() {
      const tabsEl = document.getElementById('manualTopicTabs');
      const bodyEl = document.getElementById('manualBodyContent');
      const q = (document.getElementById('manualSearchInput')?.value || '').trim().toLowerCase();
      if (!tabsEl || !bodyEl) return;

      const tabItems = [{ id: 'all', label: 'All Topics' }, ...MANUAL_SECTIONS.map(s => ({ id: s.id, label: s.badge }))];
      tabsEl.innerHTML = tabItems.map(t => {
        const active = _manualActiveSection === t.id;
        return `
          <button type="button" onclick="setManualSection('${t.id}')"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition ${active ? 'bg-indigo-600 text-white border-indigo-600 font-bold' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">
            ${escapeHtml(t.label)}
          </button>`;
      }).join('');

      const filtered = MANUAL_SECTIONS.filter(sec => {
        if (_manualActiveSection !== 'all' && sec.id !== _manualActiveSection) return false;
        if (!q) return true;
        const haystack = `${sec.title} ${sec.badge} ${sec.keywords} ${sec.bodyHtml.replace(/<[^>]+>/g, ' ')}`.toLowerCase();
        return haystack.includes(q);
      });

      if (filtered.length === 0) {
        bodyEl.innerHTML = `<div class="p-6 text-center text-slate-500 rounded-xl border border-dashed border-slate-300">No manual topics matched &ldquo;${escapeHtml(q)}&rdquo;. <button type="button" onclick="document.getElementById('manualSearchInput').value=''; setManualSection('all');" class="font-bold text-indigo-600 hover:underline ml-1">Show all topics</button></div>`;
        return;
      }

      bodyEl.innerHTML = filtered.map(sec => `
        <section class="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-sm font-extrabold text-slate-900">${escapeHtml(sec.title)}</h4>
            <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">${escapeHtml(sec.badge)}</span>
          </div>
          ${sec.bodyHtml}
        </section>`).join('');
    }

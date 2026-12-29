    /* ============================================================================
     * 15. PULSEPLANSECURE: VISUAL POLISH & CONTENT ENHANCEMENTS
     *     - Header Security Shield Status Badge (desktop/tablet to prevent mobile overlap)
     *     - Interactive Critical Path SVG Diagram
     *     - iCalendar (.ics) Milestone Export
     *     - In-App Changelog ("What's New") & External Costs Guide in User Manual
     * ============================================================================ */

    if (typeof MANUAL_SECTIONS !== 'undefined' && Array.isArray(MANUAL_SECTIONS)) {
      MANUAL_SECTIONS.push({
        id: 'external-costs',
        title: 'External Consultants & PBS Material Costs',
        badge: 'Finance',
        keywords: 'external consultants sow fixed price invoice retainer non-labour budget burn analysis pbs procurement unit cost raw material component qty',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-teal-50/70 border border-teal-200 space-y-1.5">
              <div class="font-bold text-teal-950">Capturing External / Consultant Expenditure (No &euro;/Day Rate)</div>
              <p class="text-slate-700 leading-relaxed">External consultants, labs, and subcontractors are often billed by fixed-price SOW, milestone deliverable, or lump-sum invoice rather than internal FTE &times; &euro;/day. Recording them as a regular department would distort headcount and capacity charts.</p>
              <ol class="list-decimal pl-5 space-y-1 text-slate-700 leading-relaxed">
                <li>Open <strong>Health &rarr; Budget &amp; Drivers</strong> and scroll to <strong>Burn &amp; Budget Analysis</strong>.</li>
                <li>Use the <strong>External / Consultant Costs</strong> form at the bottom of the card to select the <strong>Project</strong>, enter a <strong>Consultant / SOW Description</strong> and <strong>Amount</strong>, and optionally assign a specific <strong>Period</strong> (or leave as <em>Project-wide</em>).</li>
                <li>Click <strong>Add</strong>. The cost is saved in the encrypted database and immediately included in <strong>Total Planned</strong>, <strong>Remaining / Over Budget</strong>, <strong>Spending Split by Department &amp; Non-Labour</strong>, and (when a period is set) <strong>Spending Split by Period</strong>.</li>
                <li>Click <strong>Remove</strong> on any row to delete an entry; all additions and removals are recorded in the Change Log.</li>
              </ol>
            </div>
            <div class="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
              <div class="font-bold text-amber-950">PBS Procurement Component &amp; Raw Material Unit Cost</div>
              <p class="text-slate-700 leading-relaxed">To include hardware, components, or raw materials in project burn and budget tracking, open a project&rsquo;s <strong>PBS</strong> dialog, expand the <strong>Procurement</strong> section on any item, and enter its <strong>Unit Cost</strong>. PulsePlanSecure multiplies <code class="px-1 rounded bg-white font-mono">Unit Cost &times; Qty</code> (defaulting to <code class="px-1 rounded bg-white font-mono">&times; 1</code>) and rolls the total into <strong>Burn &amp; Budget Analysis</strong> under <strong>PBS Materials</strong>. The field is also supported in PBS CSV import/export and conflict diffs.</p>
            </div>
          </div>`,
      });

      MANUAL_SECTIONS.push({
        id: 'whatsnew',
        title: "What's New in PulsePlanSecure v10.5-secure",
        badge: "What's New",
        keywords: 'changelog release notes whats new v10.5 executive command center pulse score battle hud fullscreen risk quadrant drift de-overlap stacked pills focus dimming arrows moving sparklines baseline strip overlay kpi targets copy summary brief pdf default command view carried-over bottom append full-width settings periodic split grid token minifier v10.4 v10.3 v10.2 v10.1 v10.0 v10 v9 v9.2 v9.1 v9.0 secure detach window multi-window side-by-side reference window periodic split shard merge back verify all shards unloaded shard banner 3-way merge workspace folder coordination remove task align toggle default department quick alloc overview viewport clamped escape dismiss 7 weeks centered current week now pipeline accent people department remembered login clear remembered department badge window source pdf past week missed tasks admin only js minifier smoke runner master gantt link xml manual critical computed end bottleneck trim zero-fte focus guard inline pills block drop owner rolled note auto bullets open rolled tasks say-do trend encrypted snapshots audit log grouped changelog admin restore people code manager lead pbs toggle retention tooltip cross-module loading check master portfolio gantt',
        bodyHtml: `
          <div class="space-y-3">
            <div class="p-3 rounded-xl bg-teal-50/75 border border-teal-200 space-y-1.5">
              <div class="font-bold text-teal-950">v10.5-secure Highlights</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Executive Command Center (<code class="px-1 rounded bg-white font-mono">Health &rarr; Command</code>), Battle HUD &amp; Per-User Default View:</strong> Top-down leadership cockpit featuring a composite <strong>Pulse Score (0&ndash;100)</strong> with expandable <strong>Formula</strong> breakdown, 4 weighted pillar cards (<em>Execution Momentum</em>, <em>Capacity Pressure</em>, <em>Delivery &amp; Supply Risk</em>, and Finance-gated <em>Financial Trajectory</em>&mdash;strictly 3 pillars with zero cost/currency leaks for non-Finance users) with inline <strong>mini-sparklines</strong> and target guides, <strong>Unified Trajectory &amp; Forecast</strong> with dotted <strong>Base load</strong> overlay, ranked <strong>Corrective Actions Radar</strong>, live <strong>What-If</strong> delta strip, distraction-free <strong>Fullscreen HUD</strong>, and a per-user <strong>Default: Executive Command</strong> sign-in option (pre-selected on the <em>Executive / Finance</em> preset, gated by Health access).</li>
                <li>&bull; <strong>Dual Risk Quadrants &amp; Drift (Projects &amp; Departments) with De-Overlapping &amp; Focus UX:</strong> Side-by-side Project and Department quadrants with explicit estimation formulas and filter invariance on drill-down/return. Adds deterministic bubble and label de-overlapping (golden-angle nudging, true-coordinate anchor dots, SVG stroke halos, and leader lines), hover/focus dimming of non-active items, clickable <strong>Stacked &times;N</strong> pill lists for identical/near-identical coordinates, per-quadrant <strong>Arrows</strong> and <strong>Moving</strong> toggles, arrow-key cycling (<code class="px-1 rounded bg-white font-mono">Esc</code> clears selection before exiting HUD), and <code class="px-1 rounded bg-white font-mono">vs base</code> deltas in tooltips and inspection bars.</li>
                <li>&bull; <strong>Single-Line Baseline Comparison, Admin KPI Targets, Copy Summary &amp; 2-Page Brief PDF:</strong> Consolidated single-line baseline dropdown alongside date/age, counts, and <code class="px-1 rounded bg-white font-mono">Drift &Delta;</code> / <code class="px-1 rounded bg-white font-mono">Effort &Delta;</code> / <code class="px-1 rounded bg-white font-mono">Labor &Delta;</code> chips; Admin-only <strong>Executive Command KPI Targets</strong> (<code class="px-1 rounded bg-white font-mono">Say-Do Target %</code>, <code class="px-1 rounded bg-white font-mono">Max Acceptable Drift</code>, <code class="px-1 rounded bg-white font-mono">Max Peak Load %</code>) in Setup feeding Pulse Score, sparklines, and radar alerts (plus quick <strong>Targets</strong> jump button); Finance-redacted <strong>Copy Summary</strong> clipboard brief; per-user preference persistence (<code class="px-1 rounded bg-white font-mono">4W/8W/12W/Qtr</code>, Dept, Baseline, toggles); and matching vector <strong>2-Page Brief PDF</strong>.</li>
                <li>&bull; <strong>Layout Polish, Past-Week Carried-Over Lock, Bottom-Append Order &amp; Token-Aware Minifier:</strong> Widened Settings and Security &amp; Access Control cards to full screen width, aligned <strong>Periodic DB Split</strong> controls in a clean 3-column stacked grid, prevented non-Admins from toggling past-week <strong>Carried-Over &amp; Blocked on Other Projects</strong> checkboxes, appended newly added allocations and tasks at the bottom in Default (non-aligned) view until refresh, and upgraded <code class="px-1 rounded bg-white font-mono">scripts/minify-html.mjs</code> with token-aware horizontal whitespace compaction (reclaiming ~200 KB of bundle headroom).</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v10.4-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Multi-Window Detachment &amp; Multi-Project Side-by-Side for Gantt &amp; PBS:</strong> Click <strong>Detach</strong> to pop out editable Gantt and PBS dialogs across multiple monitors simultaneously, or click <strong>Side-by-Side</strong> to open additional read-only reference windows across multiple projects at once (zero inline scripts, strict CSP). Includes focus-safe theme/accent sync, live detached Gantt sync badge updates, safe confirm cancellation, hardened Gantt task count pillboxes, and automatic close on sign-out or lock.</li>
                <li>&bull; <strong>Main DB Periodic Read/Write Split, Merge Back &amp; Workspace Integrity:</strong> Keep the main encrypted database compact by splitting older tasks and comments into AES-256-GCM encrypted Annual, Half-Year, or Quarterly read/write shard files (with atomic write-first safeguards, <strong>3-way pre-write conflict merging</strong>, dirty-shard protection during sync/export, coalesced auto-loads, Demo/What-If sandbox guards, and key rotation). Added <strong>Verify All Shards</strong> (checking <code class="px-1 rounded bg-white font-mono">period_*</code>, <code class="px-1 rounded bg-white font-mono">gantt_*</code>, and <code class="px-1 rounded bg-white font-mono">pbs_*</code> files), an amber <strong>Unloaded period data</strong> banner in Health, and one-click <strong>Merge Back</strong> with stale-file cleanup (for reversibility, changing split granularity cleanly, single-file portability/handoff, or consolidating tiny shards). Opening a database or workspace folder defaults Gantt, PBS, Snapshots/Audit, and Finance Vault links to the same folder while preserving explicit separate links.</li>
                <li>&bull; <strong>Roadmap, Quick Allocate, Weekly Ops &amp; Past-Week Read-Only Lockdown:</strong> <strong>+ Quick Alloc</strong> and <strong>+ Add</strong> stay visible on empty and populated cells across standard Roadmap, Weekly Ops, Facilitate, and 7&ndash;24 period Overview views, opening as <strong>viewport-clamped</strong> fixed popovers in narrow columns (dismissing via <code class="px-1 rounded bg-white font-mono">Esc</code>, outside click, or scroll). Added a confirmation-guarded <strong>Remove</strong> task pillbox across all Roadmap views, a <strong>Last Week &harr; This Week</strong> alignment toggle (with sort-order notice and <em>Not present</em> / <em>Not scheduled this week</em> placeholders), automatic default user-department filtering in Weekly Ops (restored on exit), clean pillbox reset on exit, and complete <strong>read-only past-week lockdown for non-administrators</strong> covering tasks, notes/comments, allocations (inline edit, steppers, quick alloc, drag/drop, move/delete, bottleneck trim/shift, clear period, CSV/Gantt seed), and capacity overrides (showing <strong>&#128274; Past</strong> column badges and read-only modals), while <strong>Administrators</strong> keep full access including past-week task allocation and checking past/missed traces.</li>
                <li>&bull; <strong>Health Independent Period Bar, PDF Window Source, People Departments &amp; Login Ergonomics:</strong> Health &amp; Audit uses its own period bar defaulting to <strong>7 weeks centered on the current week</strong> (1&ndash;24 granularity, independent of Roadmap), highlights the current week with the active workspace accent colour across Organisation Load, Pareto, and Capacity Heatmap, and separates <strong>Now</strong> vs. <strong>Pipeline</strong> with opposite accent colours. PDF Export adds an explicit <strong>Window Source</strong> selector (<strong>Roadmap</strong> vs. <strong>Health</strong>, defaulting to <strong>Health</strong> on the Health tab). Setup &rarr; People Directory adds a <strong>Department</strong> field (with filter, sort, and Team Users badges), and the sign-in dialog remembers the <strong>last signed-in user</strong> as the first pre-selected option with a <strong>Department badge</strong> and <strong>Clear remembered</strong> button.</li>
                <li>&bull; <strong>Offline Build &amp; QA Hardening:</strong> Added an O(N) zero-dependency safe JS minifier in <code class="px-1 rounded bg-white font-mono">scripts/minify-html.mjs</code> with control-flow paren tracking and <code class="px-1 rounded bg-white font-mono">vm.Script</code> pre-write syntax verification, plus a headless Chrome CDP smoke runner (<code class="px-1 rounded bg-white font-mono">scripts/smoke-headless-chrome.mjs</code>) verifying 0 console errors and 0 uncaught exceptions across live tabs.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v10.3-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Gantt Live End Preview, Manual Critical Toggle &amp; Automatic Master Gantt:</strong> Task Details now live-previews computed Start, End, Float, and Critical status as you edit duration; a dedicated <strong>Crit</strong> checkbox column lets you manually override CPM critical flags (persisting and rolling up to summaries); and the new read-only <strong>Automatic Master Gantt</strong> aggregates all available project Gantts with one-click <strong>Open &#8599;</strong> jumps to source schedules.</li>
                <li>&bull; <strong>Independent Link XML Gantt (Live Read-Only):</strong> Clicking <strong>Link XML</strong> now opens its own explanatory popup (completely separate from <strong>Import MS Project</strong>) describing external MS Project <code class="px-1 rounded bg-white font-mono">.xml</code> auto-updates, optional milestone Roadmap sync, and read-only enforcement while linked. Supports live polling in Chrome/Edge, fallback <strong>Reload XML</strong> mode in other browsers, and Sandbox testing, with visible in-dialog notifications and one-click <strong>Unlink XML</strong> to resume editing.</li>
                <li>&bull; <strong>Typing Focus-Loss Guards &amp; Roadmap Workflow Polish:</strong> Background sync, encrypted auto-save badge refreshes, polling, and resize listeners now defer re-renders while you type so fields no longer drop focus unexpectedly. In <strong>Roadmap</strong>, <strong>Weekly Ops</strong>, and <strong>Facilitate</strong>, clicking task text or notes edits inline (only the checkbox marks completion); all <code class="px-1 rounded bg-white font-mono">0 FTE</code> non-Admin cards support quick inline FTE editing &amp; <strong>+</strong> stepping; exiting Weekly Ops / Facilitate preserves your displayed weeks/months; and <strong>Bottleneck Trim</strong> accurately honours custom thresholds and preserves zero weeks in uneven months.</li>
                <li>&bull; <strong>Unified Crisp Health Dashboard Charts:</strong> <strong>Organisation Load vs. Variable Capacity</strong>, <strong>Pareto Analysis (80/20 Drivers)</strong>, and <strong>Portfolio Master Gantt</strong> now use crisp, viewport-consistent HTML/CSS charts aligned in font sizes, gridlines, and bar heights with <strong>Open WIP by Owner</strong> and <strong>8-Week Say-Do Trend</strong> (in both Light and Dark mode).</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v10.2-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Direct Inline Roadmap, Weekly Ops &amp; Facilitate Editing (Minimal Modal Need):</strong> Manage weekly execution straight inside cards via interactive <strong>Owner</strong> (<code class="px-1 rounded bg-white font-mono">[CODE] @Owner</code> / <code class="px-1 rounded bg-white font-mono">+ Owner</code>), <strong>Block / Blocked</strong> (with clickable inline <em>Blocker note</em>), clickable <em>Rolled note</em> (<code class="px-1 rounded bg-white font-mono">&#8627; Add rolled note...</code>), and <strong>Drop / Restore</strong> pills. Use <strong>+ Note</strong> beside <strong>+ Task</strong> for inline notes with live WhatsApp-style <code class="px-1 rounded bg-white font-mono">- </code> bullet lists as you type; use <strong>+ Quick Alloc</strong> beside <strong>+ Add</strong> (Desktop &amp; Mobile) for 1-click <strong>Copy prev</strong> pills, presets, and Admin notes; click <code class="px-1 rounded bg-white font-mono">0 FTE</code> badges to enter effort inline; use the compact <strong>Triage</strong> dialog; and capture blocked tasks or notes right from the Facilitator bar.</li>
                <li>&bull; <strong>Upgraded Weekly Task Execution Tracker (Health &rarr; Capacity &amp; Tasks):</strong> View a single unified <strong>Open &amp; Rolled Tasks</strong> table (newly checked items stay visible &amp; checked until switching menus), a clickable <strong>By-Owner</strong> Say-Do &amp; Open WIP table with People Directory <code class="px-1 rounded bg-white font-mono">[CODE]</code> badges, an <strong>8-Week Closed Say-Do Trend</strong> strip, inline Blocker/Rolled note editing, Owner/Status/Search filters, and one-click <strong>CSV export</strong>.</li>
                <li>&bull; <strong>Full-DB Encrypted Snapshots, Audit Sidecar &amp; Detailed Grouped Change Log:</strong> Save and restore complete workspace backups in separate AES-256-GCM encrypted snapshot files (<code class="px-1 rounded bg-white font-mono">pulseplan-snapshot-v2</code>, <strong>Admin-only restore</strong>), persist a separate encrypted audit sidecar (<code class="px-1 rounded bg-white font-mono">pulseplan-auditlog-v1</code>), enforce <strong>Finance-gated</strong> visibility across snapshots and audit logs, and browse a <strong>Grouped / Flat + Expand All</strong> Change Log capturing detailed field diffs across Roadmap, Tasks, Notes, Gantt, PBS, Setup, and External Costs.</li>
                <li>&bull; <strong>People Codes, Separate Dept Manager &amp; Lead, Optional PBS Module &amp; Retention Polish:</strong> Edit People <strong>Name + Code</strong> inline (auto-propagating renames across Projects, Departments &amp; Tasks), pick Department <strong>Manager</strong> and <strong>Lead</strong> separately, enable/disable <strong>PBS</strong> under Optional Workspace Modules, and manage <strong>Rolling Dump History &amp; File Retention Caps</strong> cleanly in <strong>Data &amp; Sync</strong> with a hover <code class="px-1 rounded bg-white font-mono">?</code> guide on <em>Max Dump History (5&ndash;100)</em>.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v10.1-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Projects Hub Overhaul (Portfolio Checkboxes, Milestones Search/Filters &amp; Gantt-Driven MSP Lock):</strong> Filtering in <strong>Projects &rarr; Portfolio</strong> now preserves bulk-select checkboxes and row action buttons cleanly; <strong>Projects &rarr; Milestones &amp; MSP</strong> adds search plus Project, Department, Drift, Source (<strong>Gantt / MSP / Manual</strong>), and Status filters, source pills, <strong>Open Gantt</strong> jumps, driver edit warnings, and bulk <strong>Status Change / Shift Weeks</strong>; and the Portfolio <strong>MSP</strong> button automatically disables (with an explanatory hover tooltip) whenever a local Gantt has tasks, re-enabling if all Gantt tasks are removed.</li>
                <li>&bull; <strong>Cross-Module Loop Closers (Gantt &harr; Roadmap, Weekly Ops &amp; PBS):</strong> Run <strong>Gantt &harr; Roadmap Loading Check</strong> from any Gantt toolbar, Health, or <code class="px-1 rounded bg-white font-mono">Ctrl+K</code> to spot scheduled Gantt weeks with <code class="px-1 rounded bg-white font-mono">0 FTE</code> and seed capacity in one click; pull active Gantt tasks directly into <strong>Weekly Ops</strong> cell checklists (syncing completion back to Gantt <code class="px-1 rounded bg-white font-mono">% Done</code>); and push long-lead items from <strong>PBS Lead-Time Risks</strong> straight into project Gantt schedules via <strong>&rarr; Gantt</strong>.</li>
                <li>&bull; <strong>Portfolio Master Gantt, Vector PDF Embed &amp; Full What-If Isolation:</strong> <strong>Health &rarr; Delivery</strong> now renders an interactive cross-project <strong>Portfolio Master Gantt</strong> SVG (also embeddable as a landscape Vector PDF page), while <strong>What-If Sandbox</strong> now isolates in-memory <strong>Gantt</strong> and <strong>PBS</strong> caches cleanly until you Commit or Discard.</li>
                <li>&bull; <strong>Productivity, Filters, Sort Preservation &amp; Digest:</strong> Added Roadmap Matrix keyboard arrow navigation + <code class="px-1 rounded bg-white font-mono">Enter/F2</code> inline FTE editing, expanded <code class="px-1 rounded bg-white font-mono">Ctrl+K</code> Command Palette entries for Milestones &amp; Flowcharts, search/category filters on Departments, People Directory, and Change Log, automatic table sort preservation across re-renders, a <strong>What Changed Since Last Open</strong> shared-file digest, universal <code class="px-1 rounded bg-white font-mono">ppHooks</code> lifecycle bus, and tighter CSS minification.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v10.0-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>5-Tab Workspace Reorganisation &amp; Independent Projects RBAC:</strong> Reorganised the workspace into five intuitive pillars &mdash; <strong>Roadmap</strong>, <strong>Projects</strong> (<em>Portfolio</em> &amp; <em>Milestones</em>), <strong>Health</strong> (<em>Capacity &amp; Tasks</em>, <em>Delivery &amp; Schedule</em>, <em>Budget &amp; Drivers</em>, and <em>Baselines &amp; Audit</em>), <strong>Setup</strong> (<em>Departments &amp; Holidays</em>, <em>People Directory</em>, and <em>Units &amp; Modules</em>), and <strong>Data &amp; Sync</strong> &mdash; with matching <code class="px-1 rounded bg-white font-mono">Ctrl+K</code> Command Palette entries and an independent <strong>Projects</strong> tab permission checkbox in RBAC.</li>
                <li>&bull; <strong>Per-Project Gantt Schedule (MS Project&ndash;Inspired) &amp; Chart-Rich Vector PDF:</strong> Open <strong>Gantt</strong> on any project row in <strong>Projects &rarr; Portfolio</strong> to manage WBS hierarchies with working phase expand/collapse, multi-select bulk task deletion, <code class="px-1 rounded bg-white font-mono">FS / SS / FF / SF</code> dependencies with lag, cycle-breaker diagnostics naming the exact conflicting tasks, live CPM critical path highlighting, schedule baselines with variance tracking, automatic Company Holiday sync, MS Project <code class="px-1 rounded bg-white font-mono">.xml</code> round-trip, encrypted <code class="px-1 rounded bg-white font-mono">gantt_&lt;CODE&gt;.json</code> folder sync, and vector PDFs rendering both the full chart (with task names inside/beside bars) and uncropped percentage readouts.</li>
                <li>&bull; <strong>3-Level Glass vs. Solid Finish &amp; Clean Roadmap Task Wrapping:</strong> Tune the 3-level demand colour scheme between frosted-glass transparency and classic high-opacity solid cards in Light or Dark mode, while Roadmap task descriptions wrap cleanly alongside <code class="px-1 rounded bg-white font-mono">@Owner</code> badges.</li>
                <li>&bull; <strong>Interactive Product Showcase Landing Page, Unified Launchpad &amp; Comprehensive Demo:</strong> New visitors start in fullscreen on an industry-tailored 5-step <strong>Product Showcase</strong> (High-Tech, Mechanical, Software, Startup) with live Matrix, Gantt CPM slip, PBS Finance Vault, and 4-role RBAC previews, culminating in a unified Step-5 Launchpad (Display Name + Demo / New Plan / Shared JSON) without back-to-back modals (reopenable anytime alongside the <strong>Visual Quick Guide</strong> from the menu or <code class="px-1 rounded bg-white font-mono">Ctrl+K</code>) and backed by an enriched Demo Sandbox with 3 CPM Gantt schedules, 4 PBS trees, People Directory, Company Holidays, milestone dependencies, and blocked/rolled tasks.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
              <div class="font-bold text-indigo-950">Previous release (v9.2-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Weekly Ops Focus Mode, Facilitator Mode &amp; Streamlined Matrix:</strong> Switch into a distraction-free 2-week <strong>Weekly Ops</strong> view (<code class="px-1 rounded bg-white font-mono">W</code>) with department filtering, Say-Do completion metrics, <strong>Carry-Over Triage</strong> (Done / Keep / Defer / Drop / Unblock with 1-click Undo), <strong>Copy Weekly Minutes</strong>, and Admin <strong>Facilitator Focus Mode</strong>. Removed the redundant <em>+ Update Cell</em> toolbar button in favour of direct cell/card editing, subtly visible empty-cell <strong>+ Add</strong> controls, filtered-empty <strong>+ Add Entry</strong> CTAs, and blank-FTE comment/task saves in simplified Weekly Ops dialogs.</li>
                <li>&bull; <strong>Split-DEK Cryptographic Isolation &amp; Security Hardening:</strong> Cryptographically separated Main DB and Finance Vault DEKs (<code class="px-1 rounded bg-white font-mono">split-dek-v2</code>), enforced Finance Vault stripping across all encrypted JSON exports and silent pre-delete backups (plus omitting raw monetary figures from <code class="px-1 rounded bg-white font-mono">changeLog</code>), made shared-file writes fail-closed on encryption errors, hardened lock-screen imports (blocking unencrypted imports and detaching previously linked handles), and verified destructive database resets cryptographically against the Administrator key slot.</li>
                <li>&bull; <strong>UX Rationalisation, Command Palette &amp; WCAG AA Accessibility:</strong> Added the <code class="px-1 rounded bg-white font-mono">Ctrl+K</code> / <code class="px-1 rounded bg-white font-mono">Cmd+K</code> <strong>Command Palette</strong>, Health sub-tabs (<em>Capacity</em>, <em>Budget &amp; Burn</em>, <em>Evolution</em>), a 4-tile Sync Hub strip, undoable snapshot deletion, WCAG AA Teal accent contrast (<code class="px-1 rounded bg-white font-mono">#0f766e</code>), preserved <code class="px-1 rounded bg-white font-mono">&lt;nav&gt;</code> landmarks, tightened modal focus trapping, and keyboard-visible matrix card steppers.</li>
                <li>&bull; <strong>Data, Sync, PBS, Health, Export &amp; Performance Fixes:</strong> Preserved milestone <code class="px-1 rounded bg-white font-mono">dependsOn</code> dependencies, added conflict-free per-department 3-way merge for check-in timestamps, fixed What-If reload and auto-merge undo resets, fixed PBS <strong>Discard &amp; Load Shared</strong> conflict recovery and zero-child SWaP-C rollups, prevented deleted People Directory entries from resurrecting, reconciled Full Plan department rows in Spending Split and Health sub-tab visibility, respected tentative/milestone filters &amp; default day rates in PDF/CSV exports, preserved mobile move comments, fixed future-week task deferrals, reduced background observer/serialization overhead, and updated the Service Worker for non-blocking cache writes.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v9.1-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>Weekly Task Tracker &amp; Say-Do Metrics:</strong> Track tasks per weekly allocation with automatic rollover of open tasks into the next week, Say-Do completion metrics, and PDF export. Task status now appears in the detailed <strong>Roadmap</strong> row headers and in the <strong>Cell Detail</strong> dialog, and tasks that were missed stay visible as read-only traces across rolled weeks and count in the past-week Say-Do figure.</li>
                <li>&bull; <strong>Pareto Charts for PBS and Health &amp; Evolution:</strong> Rank the 80/20 vital few in the <strong>PBS</strong> dialog across <em>Cost</em>, <em>Mass</em> and <em>Power</em> (grouped by item, subsystem or department, with a Top-N &ldquo;Others&rdquo; bucket) and add them to the PBS PDF report. In <strong>Health &amp; Evolution</strong>, the Pareto analysis of departments and external consultants follows the same project and period scope as the Organisation Load chart, uses consultant colours, refreshes automatically when inputs change, spreads project-wide consultant costs across the project&rsquo;s weeks, and lets you choose which Pareto charts to include in the exported PDF.</li>
                <li>&bull; <strong>Project Cost Calculation:</strong> A project&rsquo;s cost is now <strong>labour + PBS materials + external consultants</strong> everywhere it is compared with the budget: Health &amp; Evolution, Roadmap project rows, the Setup &amp; Data project list and the budget watchlist. <strong>Burn &amp; Budget Analysis</strong> adds a <strong>Cost split</strong> card (Labour / External / PBS) next to <em>Avg Burn / Week</em>, lists PBS materials per project in <em>Spending Split by Department &amp; Non-Labour</em>, shows amounts with up to four significant digits (exact value on hover), supports From/To consultancy periods with inline editing, and colours <em>Spending Split by Period</em> bars as Internal, Consultants and Over budget.</li>
                <li>&bull; <strong>Safer Data Handling:</strong> Deleting a project, department or milestone first downloads a JSON backup of the database (and cancels the delete if the backup fails), and a new <strong>Sync now</strong> button in <strong>Sync &amp; Snapshots</strong> saves your changes to the shared file and checks it for teammate updates.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Previous release (v9.0-secure)</div>
              <ul class="space-y-1.5 text-slate-700 leading-relaxed">
                <li>&bull; <strong>External / Consultant Costs, PBS Procurement Unit Cost &amp; Default 1 FTE:</strong> Track fixed-fee SOWs and external consultant invoices directly inside <strong>Health &amp; Evolution &rarr; Burn &amp; Budget Analysis</strong> (per project, with optional period attribution) without distorting internal FTE capacity. Enter component or raw-material <strong>Unit Cost</strong> in the <strong>PBS &rarr; Procurement</strong> section (automatically multiplied by <em>Qty</em> and supported in CSV import/export) to roll <strong>PBS Materials</strong> into Burn &amp; Budget Analysis. Adding a new Roadmap activity now defaults to <strong>1 FTE</strong> and preserves your FTE value when other modal fields change.</li>
                <li>&bull; <strong>Health &amp; Evolution Project Filter &amp; Burn / Budget Analysis:</strong> Filter <strong>Health &amp; Evolution</strong> by a specific project (synced bidirectionally with the Roadmap view by default) and inspect the new <strong>Burn &amp; Budget Analysis</strong> frame featuring summary KPIs (Budget, Window Burn, Remaining/Over Budget, Average Burn per Period) plus spending breakdowns split by <strong>period</strong> and by <strong>department &amp; non-labour</strong>.</li>
                <li>&bull; <strong>Evolution &amp; Snapshot Comparison Notes Toggle &amp; Variable Capacity Reset Fix:</strong> Toggle <strong>Show Notes / Hide Notes</strong> in <strong>Evolution &amp; Snapshot Comparison</strong> (with a dedicated Hide button and active project/department filtering), and rely on cleaner <strong>Variable Capacity</strong> resets that automatically prune nominal-capacity overrides so the last item never remains stuck.</li>
                <li>&bull; <strong>Multi-User Access Control, Dropdown Sign-In &amp; Delegated Admin Rights:</strong> Provision team accounts with per-tab visibility (<em>Roadmap</em>, <em>Team Health</em>, <em>Setup &amp; Data</em>, <em>Sync &amp; Snapshots</em>), optional <strong>Finance Access</strong>, and delegated <strong>Administrator</strong> privileges. Pick users from a dropdown on the login screen, let team members set personal passwords, and let the Main Administrator rotate the master password or edit, reset, and disable accounts with immediate live revocation and automatic sync to disk.</li>
                <li>&bull; <strong>Full-Hide Sign-Out &amp; Connection-Loss Data Protection:</strong> Signing out clears all workspace data from memory and browser storage behind a full-screen lock gate while remembering your linked file for one-click reconnect. If a linked database connection is lost, local data is cleared automatically until the password is re-entered.</li>
                <li>&bull; <strong>Unified-Key Separate Finance Vault with Auto-Open &amp; Live Sync:</strong> Keep sensitive day rates and project budgets in an independent AES-256-GCM encrypted Finance Vault encrypted with the same session key (no second password needed). The main database stores the Finance Vault path so it reopens automatically, stays synced in real time, and re-encrypts automatically on master password rotation.</li>
                <li>&bull; <strong>Product Breakdown Structure (PBS) — Fullscreen Expand, Custom PDF Field Selector &amp; Hardened Sync:</strong> Open <strong>PBS</strong> on any project row in <strong>Setup &amp; Data &rarr; Projects</strong>, toggle <strong>Expand / Restore</strong> for near-full-screen editing on desktop, and open <strong>PDF Report</strong> to pick the exact Core and Optional fields (with quick presets such as <em>All Populated</em>, <em>Current View</em>, <em>Core Only</em>, <em>Docs</em>, <em>Procurement</em>, and <em>SWaP &amp; Spares</em>) to include in your exported PDF. Separate <code class="px-1 rounded bg-white font-mono">pbs_&lt;CODE&gt;.json</code> files reuse the session passphrase, migrate automatically when project codes are renamed, re-encrypt on password rotation, and support folder auto-sync with conflict merge.</li>
                <li>&bull; <strong>Universal Delete Confirmations:</strong> Every delete and destructive reset action across Roadmap, Team Health, Setup &amp; Data, Sync &amp; Snapshots, Finance Vault, Users, and PBS now requires explicit confirmation before removing data.</li>
                <li>&bull; <strong>Roadmap Auto-Bullet Notes, Accurate Encryption Badges &amp; Mobile Polish:</strong> Type <code class="px-1 rounded bg-white font-mono">- </code> in Roadmap notes for automatic WhatsApp-style bullet lists with clean formatted rendering, rely on accurate <em>Encrypted</em> vs <em>Live</em> header badges, and enjoy a modernized Sync Hub and tighter responsive layouts for mobile screens and permission cards.</li>
              </ul>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="font-bold text-slate-900">Earlier Foundation Highlights (v8.4-secure)</div>
              <ul class="space-y-1 text-slate-600 leading-relaxed">
                <li>&bull; <strong>Transparent AES-256-GCM JSON Encryption:</strong> Linked shared <code class="px-1 rounded bg-white font-mono">.json</code> files, folder backups, and <strong>Share / Save JSON</strong> exports encrypt automatically with PBKDF2-SHA-256 (250k iterations) and configurable inactivity auto-lock.</li>
                <li>&bull; <strong>Supply-Chain &amp; HTML5 Hardening:</strong> Verified SHA-384 Subresource Integrity hashes on CDN scripts, deduplicated single-shell PWA cache, preserved <code class="px-1 rounded bg-white font-mono">&lt;nav&gt;</code> landmark, and automated CI/CD verification.</li>
                <li>&bull; <strong>Planning Intelligence &amp; iCalendar (.ics) Export:</strong> Milestone Dependencies with an interactive Critical Path SVG diagram, Resource Leveling / Auto-Balance suggestions, Executive Diff Summary before What-If commits, and <code class="px-1 rounded bg-white font-mono">.ics</code> calendar exports.</li>
                <li>&bull; <strong>MS Project XML Milestone Import &amp; Monitor:</strong> Link or import Microsoft Project <code class="px-1 rounded bg-white font-mono">.xml</code> files per project in <strong>Setup &amp; Data &rarr; Projects</strong> with milestone selection and optional auto-apply updates in Chrome/Edge.</li>
                <li>&bull; <strong>Owners &amp; Technical Leads Directory + Bulk Actions:</strong> Manage Project Owners and Technical Leads in <strong>Setup &amp; Data</strong> with dropdown pickers and multi-select checkboxes for bulk delete and archive.</li>
              </ul>
            </div>
          </div>`,
      });
    }

    function ppExportMilestonesIcs() {
      const db = typeof ppIntelGetDb === 'function' ? ppIntelGetDb() : (typeof getActiveDB === 'function' ? getActiveDB() : null);
      const msList = (db && Array.isArray(db.milestones)) ? db.milestones.filter(m => m && m.date) : [];
      if (msList.length === 0) {
        if (typeof showToast === 'function') showToast('No dated milestones to export.', 'info');
        return;
      }
      const projMap = new Map((db.projects || []).map(p => [p.id, p]));
      const escIcs = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
      const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//PulsePlanSecure//Roadmap Milestones//EN',
        'CALSCALE:GREGORIAN',
      ];
      msList.forEach(m => {
        const dt = String(m.date).replace(/-/g, '');
        const p = projMap.get(m.projectId);
        const summary = p ? `[${p.code}] ${m.title}` : m.title;
        const desc = `Status: ${m.status || 'Pending'}${m.notes ? ' | ' + m.notes : ''}`;
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${m.id || dt}@pulseplansecure`);
        lines.push(`DTSTAMP:${stamp}`);
        lines.push(`DTSTART;VALUE=DATE:${dt}`);
        lines.push(`SUMMARY:${escIcs(summary)}`);
        lines.push(`DESCRIPTION:${escIcs(desc)}`);
        lines.push('END:VEVENT');
      });
      lines.push('END:VCALENDAR');

      const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pulseplan_milestones_${new Date().toISOString().slice(0, 10)}.ics`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (typeof showToast === 'function') {
        showToast(`Exported ${msList.length} milestone(s) to .ics calendar file.`, 'success');
      }
    }

    function ppRenderCriticalPathSvg() {
      const cpBox = document.getElementById('ppIntelCriticalPathBox');
      if (!cpBox || typeof ppIntelGetDb !== 'function' || typeof ppIntelComputeCriticalPath !== 'function') return;
      const db = ppIntelGetDb();
      const msList = (db && Array.isArray(db.milestones)) ? db.milestones : [];
      if (msList.length === 0) return;
      const { criticalPathIds, conflicts } = ppIntelComputeCriticalPath(db);
      const conflictSet = new Set(conflicts.map(c => `${c.pred.id}->${c.succ.id}`));

      const sorted = msList.slice().sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
      const nodeW = 148;
      const gap = 36;
      const svgW = Math.max(360, sorted.length * (nodeW + gap) + 24);
      const svgH = 92;
      const posMap = new Map();
      sorted.forEach((m, i) => {
        posMap.set(m.id, { x: 12 + i * (nodeW + gap), y: 24 });
      });

      let edgesSvg = '';
      sorted.forEach(m => {
        const to = posMap.get(m.id);
        (Array.isArray(m.dependsOn) ? m.dependsOn : []).forEach(pid => {
          const from = posMap.get(pid);
          if (!from || !to) return;
          const isConf = conflictSet.has(`${pid}->${m.id}`);
          const isCrit = criticalPathIds.includes(pid) && criticalPathIds.includes(m.id);
          const stroke = isConf ? '#e11d48' : (isCrit ? '#4f46e5' : '#94a3b8');
          const x1 = from.x + nodeW;
          const y1 = from.y + 22;
          const x2 = to.x;
          const y2 = to.y + 22;
          const midX = (x1 + x2) / 2;
          edgesSvg += `<path d="M${x1},${y1} C${midX},${y1} ${midX},${y2} ${x2},${y2}" fill="none" stroke="${stroke}" stroke-width="${isCrit || isConf ? 2.2 : 1.5}" />`;
        });
      });

      let nodesSvg = '';
      sorted.forEach(m => {
        const p = posMap.get(m.id);
        const isCrit = criticalPathIds.includes(m.id);
        const fill = isCrit ? '#eef2ff' : '#ffffff';
        const stroke = isCrit ? '#4f46e5' : '#cbd5e1';
        const escFn = typeof escapeHtml === 'function' ? escapeHtml : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])));
        const label = escFn(String(m.title || '').slice(0, 18));
        const dateLbl = escFn(m.date || 'No date');
        nodesSvg += `
          <g transform="translate(${p.x},${p.y})">
            <rect width="${nodeW}" height="44" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="${isCrit ? 2 : 1.2}" />
            <text x="10" y="18" font-size="11" font-weight="700" fill="#0f172a">${label}</text>
            <text x="10" y="34" font-size="10" fill="#64748b">${dateLbl}</text>
          </g>`;
      });

      const oldSvg = document.getElementById('ppCriticalPathSvgWrap');
      if (oldSvg) oldSvg.remove();
      const wrap = document.createElement('div');
      wrap.id = 'ppCriticalPathSvgWrap';
      wrap.className = 'overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2';
      wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Milestone critical path dependency diagram">${edgesSvg}${nodesSvg}</svg>`;
      cpBox.prepend(wrap);
    }

    function ppUpdateHeaderShieldBadge() {
      const badge = document.getElementById('ppHeaderShieldBtn');
      if (!badge) return;
      const active = typeof ppSyncPassphrase === 'string' && ppSyncPassphrase.length >= 8;
      badge.className = active
        ? 'hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold transition cursor-pointer shrink-0'
        : 'hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-semibold hover:bg-slate-200 transition cursor-pointer shrink-0';
      badge.title = active
        ? 'Database Encryption: AES-256-GCM Active (click to manage)'
        : 'Database Encryption: Plaintext (click to enable AES-256-GCM)';
      badge.setAttribute('aria-label', badge.title);
      const lbl = document.getElementById('ppHeaderShieldLabel');
      if (lbl) lbl.textContent = active ? 'Encrypted' : 'Plain';
    }

    function initVisualPolishUI() {
      if (typeof document === 'undefined' || !document.body) return;

      // 1. Header Security Shield Badge next to <h1> (desktop only; mobile uses #mobileHeaderModeChip to avoid crowding)
      const h1 = typeof document.querySelector === 'function' ? document.querySelector('header h1') : null;
      if (h1 && h1.parentElement && !document.getElementById('ppHeaderShieldBtn')) {
        const btn = document.createElement('button');
        btn.id = 'ppHeaderShieldBtn';
        btn.type = 'button';
        btn.innerHTML = `
          <svg class="w-3 h-3 shrink-0" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
          </svg>
          <span id="ppHeaderShieldLabel" class="hidden lg:inline">Plain</span>`;
        btn.addEventListener('click', () => {
          const isNamed = typeof ppIsNamedUser === 'function'
            ? ppIsNamedUser()
            : (typeof ppIsStandardUser === 'function' && ppIsStandardUser());
          if (isNamed) {
            if (typeof openUserSwitcherModal === 'function') openUserSwitcherModal();
            return;
          }
          if (typeof openSyncEncryptionDialog === 'function') openSyncEncryptionDialog();
        });
        h1.parentElement.appendChild(btn);
        ppUpdateHeaderShieldBadge();
      }

      // 2. Hook updateSyncEncryptionBadges and renderAll so the header shield always stays in sync
      if (typeof updateSyncEncryptionBadges === 'function' && !updateSyncEncryptionBadges.__ppShieldWrapped) {
        const origUpdate = updateSyncEncryptionBadges;
        updateSyncEncryptionBadges = function (...args) {
          origUpdate.apply(this, args);
          ppUpdateHeaderShieldBadge();
        };
        updateSyncEncryptionBadges.__ppShieldWrapped = true;
      }
      if (typeof renderAll === 'function' && !renderAll.__ppShieldWrapped) {
        const origRenderAll = renderAll;
        renderAll = function (...args) {
          const res = origRenderAll.apply(this, args);
          ppUpdateHeaderShieldBadge();
          return res;
        };
        renderAll.__ppShieldWrapped = true;
      }

      // 3. Hook renderPlanningIntelligenceDialog so the Critical Path SVG renders automatically
      if (typeof renderPlanningIntelligenceDialog === 'function' && !renderPlanningIntelligenceDialog.__ppSvgWrapped) {
        const origRenderIntel = renderPlanningIntelligenceDialog;
        renderPlanningIntelligenceDialog = function (...args) {
          origRenderIntel.apply(this, args);
          ppRenderCriticalPathSvg();
        };
        renderPlanningIntelligenceDialog.__ppSvgWrapped = true;
      }

      // 4. Wire or inject "Export Milestones (.ics)" button inside the Sync tab
      if (typeof globalThis !== 'undefined') globalThis.ppExportMilestonesIcs = ppExportMilestonesIcs;
      const existingIcsBtn = document.getElementById('ppExportIcsBtn');
      if (existingIcsBtn) {
        if (!existingIcsBtn.__ppIcsWired) {
          existingIcsBtn.__ppIcsWired = true;
          existingIcsBtn.addEventListener('click', ppExportMilestonesIcs);
        }
      } else {
        const encBar = document.getElementById('ppSyncTabEncBar');
        if (encBar) {
          const icsBtn = document.createElement('button');
          icsBtn.id = 'ppExportIcsBtn';
          icsBtn.type = 'button';
          icsBtn.className = 'px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold transition cursor-pointer';
          icsBtn.textContent = 'Export Milestones (.ics)';
          icsBtn.addEventListener('click', ppExportMilestonesIcs);
          encBar.appendChild(icsBtn);
        }
      }
    }

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initVisualPolishUI);
      } else {
        initVisualPolishUI();
      }
    }

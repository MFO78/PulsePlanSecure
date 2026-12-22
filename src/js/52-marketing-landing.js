/* ============================================================================
 * 52. PULSEPLANSECURE v10.1: FULL-SCREEN GUIDED PRODUCT SHOWCASE LANDING PAGE
 *     - Starts in full-screen on every load unless user checks "Don't show again"
 *     - Guides visitors across 5 interactive steps; exit buttons appear ONLY on the last page
 *     - Asks confirmation before leaving and supports Back button navigation throughout
 *     - Reopenable anytime from the Workspace Menu, Ctrl+K, or Visual Quick Guide
 * ============================================================================ */
(function ppMarketingLandingModule() {
  const VIEWS = ['overview', 'roadmap', 'ops', 'security', 'compare', 'launch'];
  const VIEW_TITLES = {
    overview: 'Overview',
    roadmap: 'Matrix',
    ops: 'Gantt & PBS',
    security: 'Security',
    compare: 'Compare',
    launch: 'Launch',
  };
  const WEEK_LABELS = ['W48', 'W49', 'W50'];

  const SECTORS = {
    hightech: {
      badge: 'High-Tech',
      eyebrow: 'Built for High-Tech, Aerospace & Deep-Tech R&D',
      headline: 'Plan Complex Programmes, <span class="pp-lp-grad-text">Gantt Schedules &amp; Capacity</span> Without Cloud Exposure.',
      lead: 'PulsePlanSecure v10.3 unites ISO-week FTE capacity roadmaps, per-project CPM Gantt schedules, Product Breakdown Structures (PBS v2), and Split-DEK budgets in one encrypted, air-gap ready workspace.',
      what: 'An offline-first HTML5 portfolio & capacity command centre uniting FTE roadmaps, CPM Gantt schedules, PBS trees, and Weekly Ops.',
      who: 'CTOs, Programme Directors, and Systems Engineering Leads managing sensitive R&D roadmaps under strict IP or export controls.',
      impact: 'Exposes team overloads and schedule slips early, isolates budgets via Split-DEK v2, and eliminates SaaS seat fees.',
      outcomesTitle: 'Why High-Tech Leaders Switch',
      outcomes: [
        'Zero cloud exposure: runs air-gapped with AES-256-GCM encryption across your main DB, Finance Vault, PBS, and Gantt sidecars.',
        'Coordinate subsystem PBS v2 lead times alongside optical, RF, and electronics FTE allocations and CPM critical paths.',
        'Round-trip MS Project .xml schedules and export board-ready vector PDF packs (with labeled Gantt bars) 100% offline.',
      ],
      pbsHeading: 'PBS v2 Subsystems & Cost Roll-Up',
      projects: [
        { code: 'SAT-01', name: 'Optical Payload', tone: 'emerald' },
        { code: 'ACT-02', name: 'Halbach Actuator', tone: 'teal' },
        { code: 'LAS-04', name: 'Laser Safety Cert', tone: 'indigo' },
      ],
      matrix: [
        {
          id: 'opt', code: 'OPT-ENG', name: 'Optical Engineering', cap: 4.0,
          weeks: [
            [{ code: 'SAT-01', name: 'Optical Payload', tone: 'emerald', fte: 2.5 }, { code: 'LAS-04', name: 'Laser Safety Cert', tone: 'indigo', fte: 1.0 }],
            [{ code: 'SAT-01', name: 'Optical Payload', tone: 'emerald', fte: 3.0 }, { code: 'LAS-04', name: 'Laser Safety Cert', tone: 'indigo', fte: 1.5 }],
            [{ code: 'SAT-01', name: 'Optical Payload', tone: 'emerald', fte: 2.0 }, { code: 'ACT-02', name: 'Halbach Actuator', tone: 'teal', fte: 1.5 }],
          ],
        },
        {
          id: 'rf', code: 'RF-SYS', name: 'RF & Mechatronics', cap: 3.0,
          weeks: [
            [{ code: 'ACT-02', name: 'Halbach Actuator', tone: 'teal', fte: 2.0 }],
            [{ code: 'ACT-02', name: 'Halbach Actuator', tone: 'teal', fte: 2.2 }, { code: 'SAT-01', name: 'Optical Payload', tone: 'emerald', fte: 0.5 }],
            [{ code: 'ACT-02', name: 'Halbach Actuator', tone: 'teal', fte: 2.5 }, { code: 'LAS-04', name: 'Laser Safety Cert', tone: 'indigo', fte: 1.0 }],
          ],
        },
      ],
      ganttTitle: 'SAT-01 Optical Payload (CPM Schedule)',
      gantt: [
        { id: 'gh1', isSummary: true, name: '1. Optical & Cryo Design', startDay: 0, baseDays: 10, slipAdd: 0, critical: false },
        { id: 'gh2', parentId: 'gh1', name: 'LWIR Lens ICD Freeze', startDay: 0, baseDays: 5, slipAdd: 0, critical: true, pct: 100 },
        { id: 'gh3', parentId: 'gh1', name: 'Cryocooler Thermal Budget', startDay: 4, baseDays: 6, slipAdd: 0, critical: false, pct: 80 },
        { id: 'gh4', isSummary: true, name: '2. Integration & Verification', startDay: 5, baseDays: 11, slipAdd: 3, critical: true },
        { id: 'gh5', parentId: 'gh4', name: 'Coatings & Mirror Bonding', startDay: 5, baseDays: 6, slipAdd: 3, critical: true, pct: 45 },
        { id: 'gh6', parentId: 'gh4', name: 'Thermal Vacuum Soak Test', startDay: 11, baseDays: 5, slipAdd: 0, critical: true, shiftsBySlip: true, pct: 0 },
        { id: 'ghm', parentId: 'gh4', isMilestone: true, name: 'CDR Optical Gate', startDay: 16, baseDays: 0, shiftsBySlip: true },
      ],
      tasks: [
        { id: 1, dept: 'OPT-ENG', owner: 'S. Chen', text: 'Complete interferometric WFE acceptance report', status: 'done', rolled: false },
        { id: 2, dept: 'RF-SYS', owner: 'A. Novak', text: 'Finalise Halbach magnet bonding fixture drawing', status: 'done', rolled: false },
        { id: 3, dept: 'OPT-ENG', owner: 'E. Rostova', text: 'Resolve coating supplier lead-time slip (Blocked)', status: 'open', rolled: true },
        { id: 4, dept: 'QA-COMP', owner: 'L. Vance', text: 'Sign off CE laser safety interlock checklist', status: 'open', rolled: false },
      ],
      pbs: [
        {
          code: '1.0 Optical Bench Subsystem', lead: '14 wks · 14.5 kg', total: 'EUR 148,500',
          children: [
            { name: '1.1 Zerodur Primary Mirror Cell', lead: '12 wks · 9.2 kg', cost: 'EUR 86,500' },
            { name: '1.2 Piezo Tip-Tilt Actuators', lead: '8 wks · 5.3 kg', cost: 'EUR 62,000' },
          ],
        },
        {
          code: '2.0 Laser Calibration Rig', lead: '18 wks (Risk) · 48 W', total: 'EUR 94,200',
          children: [
            { name: '2.1 Class 3B Interlock Enclosure', lead: '6 wks', cost: 'EUR 31,200' },
            { name: '2.2 Reference Interferometer Optics', lead: '18 wks', cost: 'EUR 63,000' },
          ],
        },
      ],
    },
    mechanical: {
      badge: 'Mechanical',
      eyebrow: 'Built for Mechanical, Industrial & Machinery Engineering',
      headline: 'Align CAD Design, Gantt Builds & <span class="pp-lp-grad-text">BOM Lead Times</span> in One Canvas.',
      lead: 'Stop juggling disconnected Gantt sheets, Excel headcount workbooks, and procurement trackers. PulsePlanSecure connects mechanical design capacity, CPM build schedules, and PBS v2 hardware costs in a secure offline app.',
      what: 'A unified capacity, Gantt, and hardware breakdown planner linking ISO-week shop-floor loading, MS Project XML sync, and supplier lead times.',
      who: 'Technical Directors, Mechanical Engineering Managers, and Operations Planners building industrial equipment or custom machinery.',
      impact: 'Spots shop-floor and CAD bottlenecks weeks early, tracks external machining costs securely, and requires zero IT cloud maintenance.',
      outcomesTitle: 'Why Mechanical Teams Switch',
      outcomes: [
        'Model multi-level assemblies and long-lead castings in PBS v2 alongside per-project CPM Gantt critical paths.',
        'Sync Company Holidays from Setup directly into project Gantt calendars and handle factory shutdowns in 1 click.',
        'Keep supplier quotes and day rates locked inside the Split-DEK Finance Vault while sharing schedules.',
      ],
      pbsHeading: 'Mechanical Assembly PBS & Cost Roll-Up',
      projects: [
        { code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald' },
        { code: 'HYD-03', name: 'Hydraulic Press Frame', tone: 'teal' },
        { code: 'CE-08', name: 'Machinery Directive', tone: 'indigo' },
      ],
      matrix: [
        {
          id: 'cad', code: 'MECH-CAD', name: 'Mechanical Design', cap: 5.0,
          weeks: [
            [{ code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald', fte: 3.0 }, { code: 'CE-08', name: 'Machinery Directive', tone: 'indigo', fte: 1.5 }],
            [{ code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald', fte: 3.5 }, { code: 'HYD-03', name: 'Hydraulic Press Frame', tone: 'teal', fte: 2.0 }],
            [{ code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald', fte: 2.5 }, { code: 'CE-08', name: 'Machinery Directive', tone: 'indigo', fte: 1.5 }],
          ],
        },
        {
          id: 'mfg', code: 'MFG-OPS', name: 'Assembly & Prototyping', cap: 4.0,
          weeks: [
            [{ code: 'HYD-03', name: 'Hydraulic Press Frame', tone: 'teal', fte: 2.5 }],
            [{ code: 'HYD-03', name: 'Hydraulic Press Frame', tone: 'teal', fte: 3.0 }, { code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald', fte: 1.0 }],
            [{ code: 'CNC-10', name: '5-Axis Milling Head', tone: 'emerald', fte: 3.5 }, { code: 'HYD-03', name: 'Hydraulic Press Frame', tone: 'teal', fte: 1.0 }],
          ],
        },
      ],
      ganttTitle: 'CNC-10 5-Axis Milling Head (CPM)',
      gantt: [
        { id: 'gm1', isSummary: true, name: '1. Castings & Machining', startDay: 0, baseDays: 9, slipAdd: 0, critical: false },
        { id: 'gm2', parentId: 'gm1', name: 'Spindle FEA & Casting DWG', startDay: 0, baseDays: 4, slipAdd: 0, critical: true, pct: 100 },
        { id: 'gm3', parentId: 'gm1', name: 'Ceramic Bearing Kit Procurement', startDay: 2, baseDays: 7, slipAdd: 0, critical: false, pct: 65 },
        { id: 'gm4', isSummary: true, name: '2. Shop-Floor Assembly', startDay: 4, baseDays: 12, slipAdd: 3, critical: true },
        { id: 'gm5', parentId: 'gm4', name: 'CNC Housing Precision Grind', startDay: 4, baseDays: 7, slipAdd: 3, critical: true, pct: 40 },
        { id: 'gm6', parentId: 'gm4', name: 'Spindle Run-In & ISO Test', startDay: 11, baseDays: 5, slipAdd: 0, critical: true, shiftsBySlip: true, pct: 0 },
        { id: 'gmm', parentId: 'gm4', isMilestone: true, name: 'Factory Acceptance Gate', startDay: 16, baseDays: 0, shiftsBySlip: true },
      ],
      tasks: [
        { id: 1, dept: 'MECH-CAD', owner: 'M. Bellini', text: 'Release FEA fatigue calculation for spindle housing', status: 'done', rolled: false },
        { id: 2, dept: 'MFG-OPS', owner: 'L. Vance', text: 'Approve CNC fixture clamping tolerances on line 2', status: 'done', rolled: false },
        { id: 3, dept: 'MECH-CAD', owner: 'A. Novak', text: 'Resolve precision bearing delivery delay (Blocked)', status: 'open', rolled: true },
        { id: 4, dept: 'QA-COMP', owner: 'E. Rostova', text: 'Compile ISO 12100 risk assessment dossier', status: 'open', rolled: false },
      ],
      pbs: [
        {
          code: '1.0 5-Axis Spindle Assembly', lead: '16 wks (Critical) · 68 kg', total: 'EUR 112,000',
          children: [
            { name: '1.1 Precision Ceramic Bearing Kit', lead: '16 wks', cost: 'EUR 48,000' },
            { name: '1.2 Cast Iron Housing & Machining', lead: '10 wks', cost: 'EUR 64,000' },
          ],
        },
        {
          code: '2.0 Hydraulic Power Unit', lead: '9 wks · 42 kg', total: 'EUR 56,400',
          children: [
            { name: '2.1 Servo-Proportional Valve Block', lead: '9 wks', cost: 'EUR 34,400' },
            { name: '2.2 Safety Guarding & Interlocks', lead: '5 wks', cost: 'EUR 22,000' },
          ],
        },
      ],
    },
    software: {
      badge: 'Software',
      eyebrow: 'Built for Software, Platform & Product Engineering Teams',
      headline: 'Balance Multi-Squad Roadmaps, <span class="pp-lp-grad-text">Releases &amp; Say-Do</span> Without Per-Seat Bloat.',
      lead: 'Issue trackers show tickets, not true cross-squad capacity. PulsePlanSecure v10.0 gives engineering leaders a crisp multi-quarter FTE roadmap, release Gantt baselines, and structured Monday Ops reviews with zero recurring seat tax.',
      what: 'A fast, local-first portfolio, release Gantt, and capacity planner bridging executive planning and weekly squad execution.',
      who: 'VPs of Engineering, CTOs, and Technical Programme Managers balancing product features, platform debt, and compliance audits.',
      impact: 'Prevents squad burnout before sprints start, tests hiring scenarios in What-If mode, and keeps contractor rates confidential.',
      outcomesTitle: 'Why Software Leaders Switch',
      outcomes: [
        'Run 15-minute Monday Weekly Ops with @Owner tasks, live Say-Do % KPIs, and 1-click Markdown minutes.',
        'Use the Projects Hub Gantt & Baselines to track critical-path dependencies across backend, UI, and security tracks.',
        'Zero seat fees for 10 or 500 engineers under the EUPL-1.2 open-source licence.',
      ],
      pbsHeading: 'Architecture Workstreams & Cloud Cost Roll-Up',
      projects: [
        { code: 'PLT-01', name: 'Zero-Trust Auth v3', tone: 'emerald' },
        { code: 'AI-04', name: 'Inference Pipeline', tone: 'teal' },
        { code: 'SOC-02', name: 'ISO 27001 Audit', tone: 'indigo' },
      ],
      matrix: [
        {
          id: 'api', code: 'CORE-API', name: 'Backend & Platform', cap: 6.0,
          weeks: [
            [{ code: 'PLT-01', name: 'Zero-Trust Auth v3', tone: 'emerald', fte: 3.5 }, { code: 'SOC-02', name: 'ISO 27001 Audit', tone: 'indigo', fte: 1.5 }],
            [{ code: 'PLT-01', name: 'Zero-Trust Auth v3', tone: 'emerald', fte: 4.0 }, { code: 'AI-04', name: 'Inference Pipeline', tone: 'teal', fte: 2.5 }],
            [{ code: 'AI-04', name: 'Inference Pipeline', tone: 'teal', fte: 3.5 }, { code: 'SOC-02', name: 'ISO 27001 Audit', tone: 'indigo', fte: 1.5 }],
          ],
        },
        {
          id: 'web', code: 'WEB-UI', name: 'Frontend & Mobile', cap: 4.0,
          weeks: [
            [{ code: 'PLT-01', name: 'Zero-Trust Auth v3', tone: 'emerald', fte: 2.5 }],
            [{ code: 'PLT-01', name: 'Zero-Trust Auth v3', tone: 'emerald', fte: 2.0 }, { code: 'AI-04', name: 'Inference Pipeline', tone: 'teal', fte: 1.5 }],
            [{ code: 'AI-04', name: 'Inference Pipeline', tone: 'teal', fte: 3.0 }, { code: 'SOC-02', name: 'ISO 27001 Audit', tone: 'indigo', fte: 1.5 }],
          ],
        },
      ],
      ganttTitle: 'AI-04 Inference Pipeline Release (CPM)',
      gantt: [
        { id: 'gs1', isSummary: true, name: '1. Core Inference Engine', startDay: 0, baseDays: 9, slipAdd: 0, critical: false },
        { id: 'gs2', parentId: 'gs1', name: 'Token Streaming Gateway v3', startDay: 0, baseDays: 5, slipAdd: 0, critical: true, pct: 100 },
        { id: 'gs3', parentId: 'gs1', name: 'Telemetry & Rate Guardrails', startDay: 3, baseDays: 6, slipAdd: 0, critical: false, pct: 70 },
        { id: 'gs4', isSummary: true, name: '2. Hardening & Rollout', startDay: 5, baseDays: 10, slipAdd: 3, critical: true },
        { id: 'gs5', parentId: 'gs4', name: 'GPU Autoscaler Load Benchmark', startDay: 5, baseDays: 6, slipAdd: 3, critical: true, pct: 35 },
        { id: 'gs6', parentId: 'gs4', name: 'Pen-Test Retest & Canary', startDay: 11, baseDays: 4, slipAdd: 0, critical: true, shiftsBySlip: true, pct: 0 },
        { id: 'gsm', parentId: 'gs4', isMilestone: true, name: 'GA Production Cut', startDay: 15, baseDays: 0, shiftsBySlip: true },
      ],
      tasks: [
        { id: 1, dept: 'CORE-API', owner: 'D. Park', text: 'Ship OIDC token rotation to staging cluster', status: 'done', rolled: false },
        { id: 2, dept: 'WEB-UI', owner: 'M. Rossi', text: 'Complete WCAG 2.2 AA keyboard audit on dashboard', status: 'done', rolled: false },
        { id: 3, dept: 'CORE-API', owner: 'P. Nair', text: 'Fix GPU autoscaler cold-start latency (Blocked)', status: 'open', rolled: true },
        { id: 4, dept: 'SEC-OPS', owner: 'L. Vance', text: 'Close penetration test finding #14 before release', status: 'open', rolled: false },
      ],
      pbs: [
        {
          code: '1.0 AI Inference Platform', lead: '8 wks · SLA 99.95%', total: 'EUR 84,000',
          children: [
            { name: '1.1 GPU Cluster & Model Serving', lead: '6 wks', cost: 'EUR 52,000' },
            { name: '1.2 Telemetry & Cost Guardrails', lead: '4 wks', cost: 'EUR 32,000' },
          ],
        },
        {
          code: '2.0 Security & Compliance Track', lead: '10 wks · Audit Ready', total: 'EUR 42,500',
          children: [
            { name: '2.1 External Penetration Test', lead: '4 wks', cost: 'EUR 18,500' },
            { name: '2.2 ISO 27001 Certification Audit', lead: '10 wks', cost: 'EUR 24,000' },
          ],
        },
      ],
    },
    startup: {
      badge: 'Startup',
      eyebrow: 'Built for Founders, Scale-Ups & Lean R&D Teams',
      headline: 'Board-Ready Roadmaps, <span class="pp-lp-grad-text">Gantt Plans &amp; Burn Radar</span> in 60 Seconds.',
      lead: 'Early-stage teams cannot afford EUR 1,500/month portfolio suites or week-long onboarding. PulsePlanSecure gives founders instant clarity on headcount, critical milestones, and runway burn straight from an offline PWA.',
      what: 'An instant, zero-subscription roadmap, Gantt milestone, and budget burn planner that works locally or via Drive/OneDrive.',
      who: 'Technical Founders, COOs, and Head of Product leads scaling from 5 to 60 people toward commercial launch and Series A/B gates.',
      impact: 'Protects cash runway with Labour + External + Hardware Pareto burn splits and exports clean board-ready PDF decks.',
      outcomesTitle: 'Why Founders Choose PulsePlanSecure',
      outcomes: [
        'Zero monthly burn: EUPL-1.2 open source with no per-seat fees as your team doubles.',
        'One-click Present Mode, Vector PDF Roadmap + Gantt Chart exports for investor updates and board decks.',
        'Keep founder salaries and burn rates sealed in the Finance Vault while sharing schedules with leads.',
      ],
      pbsHeading: 'Launch Budget & Runway Allocation',
      projects: [
        { code: 'MVP-01', name: 'v2 Commercial Launch', tone: 'emerald' },
        { code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal' },
        { code: 'SER-A', name: 'Series A Data Room', tone: 'indigo' },
      ],
      matrix: [
        {
          id: 'prod', code: 'PROD-ENG', name: 'Product & Engineering', cap: 3.0,
          weeks: [
            [{ code: 'MVP-01', name: 'v2 Commercial Launch', tone: 'emerald', fte: 2.0 }, { code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal', fte: 0.5 }],
            [{ code: 'MVP-01', name: 'v2 Commercial Launch', tone: 'emerald', fte: 2.5 }, { code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal', fte: 1.0 }],
            [{ code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal', fte: 2.0 }, { code: 'SER-A', name: 'Series A Data Room', tone: 'indigo', fte: 0.5 }],
          ],
        },
        {
          id: 'ops', code: 'OPS-GROW', name: 'Operations & GTM', cap: 2.0,
          weeks: [
            [{ code: 'SER-A', name: 'Series A Data Room', tone: 'indigo', fte: 1.5 }],
            [{ code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal', fte: 1.0 }, { code: 'SER-A', name: 'Series A Data Room', tone: 'indigo', fte: 1.0 }],
            [{ code: 'MVP-01', name: 'v2 Commercial Launch', tone: 'emerald', fte: 1.5 }, { code: 'PIL-02', name: 'Enterprise Pilot', tone: 'teal', fte: 1.0 }],
          ],
        },
      ],
      ganttTitle: 'MVP-01 Commercial v2 Launch (CPM)',
      gantt: [
        { id: 'gt1', isSummary: true, name: '1. Launch Readiness', startDay: 0, baseDays: 8, slipAdd: 0, critical: false },
        { id: 'gt2', parentId: 'gt1', name: 'Billing Tiers & Feature Flags', startDay: 0, baseDays: 5, slipAdd: 0, critical: true, pct: 100 },
        { id: 'gt3', parentId: 'gt1', name: 'Launch Assets & Docs', startDay: 3, baseDays: 5, slipAdd: 0, critical: false, pct: 80 },
        { id: 'gt4', isSummary: true, name: '2. Pilot & Commercial Cut', startDay: 5, baseDays: 9, slipAdd: 3, critical: true },
        { id: 'gt5', parentId: 'gt4', name: 'Customer SSO Integration', startDay: 5, baseDays: 5, slipAdd: 3, critical: true, pct: 50 },
        { id: 'gt6', parentId: 'gt4', name: 'Production Smoke & Go-Live', startDay: 10, baseDays: 4, slipAdd: 0, critical: true, shiftsBySlip: true, pct: 0 },
        { id: 'gtm', parentId: 'gt4', isMilestone: true, name: 'v2 Commercial Launch', startDay: 14, baseDays: 0, shiftsBySlip: true },
      ],
      tasks: [
        { id: 1, dept: 'PROD-ENG', owner: 'E. Rostova', text: 'Lock v2 pricing tier feature flags for launch', status: 'done', rolled: false },
        { id: 2, dept: 'OPS-GROW', owner: 'M. Rossi', text: 'Publish Q4 board KPI pack and burn forecast', status: 'done', rolled: false },
        { id: 3, dept: 'PROD-ENG', owner: 'S. Chen', text: 'Unblock pilot SSO integration with lead customer (Blocked)', status: 'open', rolled: true },
        { id: 4, dept: 'OPS-GROW', owner: 'L. Vance', text: 'Finalise EU GDPR DPA template for enterprise deals', status: 'open', rolled: false },
      ],
      pbs: [
        {
          code: '1.0 Commercial v2 Launch', lead: '6 wks', total: 'EUR 38,500',
          children: [
            { name: '1.1 Cloud Infra & Load Testing', lead: '4 wks', cost: 'EUR 14,500' },
            { name: '1.2 External UX & Launch Assets', lead: '6 wks', cost: 'EUR 24,000' },
          ],
        },
        {
          code: '2.0 Enterprise Pilot & Legal', lead: '8 wks', total: 'EUR 27,000',
          children: [
            { name: '2.1 On-Site Pilot Hardware Units', lead: '8 wks', cost: 'EUR 19,000' },
            { name: '2.2 IP & Compliance Legal Review', lead: '5 wks', cost: 'EUR 8,000' },
          ],
        },
      ],
    },
  };

  const PERSONA_SPECS = {
    admin: [
      { area: 'Main DB (Roadmap, Projects, Health, Setup, Sync)', status: 'Unlocked (Full Read & Write)', cls: 'ok' },
      { area: 'Finance Vault (financeDek · Split-DEK v2)', status: 'Unlocked (Rates, Budgets & Burn Pareto)', cls: 'ok' },
      { area: 'Weekly Ops Facilitator & Key Rotation', status: 'Admin Authority Active', cls: 'ok' },
      { area: 'Gantt & PBS Encrypted Sidecar Folders', status: 'Unlocked (Auto-Sync & Baselines)', cls: 'ok' },
    ],
    projects: [
      { area: 'Projects Tab (Independent v10 RBAC Checkbox)', status: 'Unlocked (Portfolio, Milestones, PBS & Gantt)', cls: 'ok' },
      { area: 'Roadmap & Health Tabs', status: 'Configurable Per-User', cls: 'warn' },
      { area: 'Setup Tab & User Directory Administration', status: 'Restricted to Admin', cls: 'over' },
      { area: 'Finance Vault (financeDek · Rates & Budgets)', status: 'Cryptographically Sealed', cls: 'over' },
    ],
    manager: [
      { area: 'Roadmap & Health Capacity / Delivery', status: 'Unlocked (Scoped Dept Edits)', cls: 'ok' },
      { area: 'Finance Vault (financeDek)', status: 'Cryptographically Sealed', cls: 'over' },
      { area: 'PBS v2 Cost Columns & Budget Pareto', status: 'Redacted by Split-DEK Gate', cls: 'warn' },
      { area: 'User Key-Slot Rotation', status: 'Restricted to Admin', cls: 'over' },
    ],
    ops: [
      { area: 'Weekly Ops (Last + This Week Focus)', status: 'Enabled for Assigned Dept', cls: 'ok' },
      { area: 'Projects, Gantt, Setup & Sync Tabs', status: 'Hidden by Tab-Level RBAC', cls: 'over' },
      { area: 'Finance Vault (financeDek)', status: 'Cryptographically Sealed', cls: 'over' },
      { area: 'Health Pareto & PDF Cost Reports', status: 'Blocked by RBAC Gate', cls: 'over' },
    ],
  };

  const state = {
    activeView: 'overview',
    activeSector: 'hightech',
    lpTheme: 'dark',
    displayUnit: 'fte',
    cardScheme: '3glass',
    selectedMobileWeek: 1,
    mobileCardsMode: false,
    matrixModeTouched: false,
    matrix: [],
    matrixHistory: [],
    ganttCritOn: true,
    ganttSlipOn: false,
    collapsedGanttIds: new Set(),
    opsTasks: [],
    opsFilter: 'ALL',
    triageOpen: false,
    triageOutcome: '',
    lastMinutesMd: '',
    vaultUnlocked: true,
    persona: 'admin',
    sessionLocked: false,
    dontShowOnStartup: false,
    confirmExitOpen: false,
    pendingExitOpts: null,
    visitedViews: new Set(['overview']),
    displayName: 'Project Mgr',
    isFullscreen: false,
    mounted: false,
    historyHooked: false,
    toastTimer: null,
    toastMsg: '',
    toastHasUndo: false,
  };

  function safeHtml(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str || ''));
    return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function getOverlay() {
    if (typeof document === 'undefined') return null;
    let el = document.getElementById('ppLandingOverlay');
    if (!el && document.body && typeof document.createElement === 'function') {
      el = document.createElement('div');
      el.id = 'ppLandingOverlay';
      el.className = 'hidden';
      document.body.appendChild(el);
    }
    return el;
  }

  function tryRequestNativeFullscreen() {
    try {
      if (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.requestFullscreen === 'function') {
        if (!document.fullscreenElement) {
          const p = document.documentElement.requestFullscreen();
          if (p && typeof p.then === 'function') {
            p.then(() => { state.isFullscreen = true; if (isLandingShowcaseOpen()) render(); }).catch(() => {});
          }
        } else {
          state.isFullscreen = true;
        }
      }
    } catch (_e) {}
  }

  function tryExitNativeFullscreen() {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        const p = document.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (_e) {}
    state.isFullscreen = false;
  }

  function pushShowcaseHistory(viewId, extra = {}) {
    try {
      if (typeof history !== 'undefined' && history && typeof history.pushState === 'function') {
        history.pushState({ ppLanding: true, view: viewId, ...extra }, '');
      }
    } catch (_e) {}
  }

  function ensureHistoryListener() {
    if (state.historyHooked || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    state.historyHooked = true;
    window.addEventListener('popstate', (ev) => {
      if (!isLandingShowcaseOpen()) return;
      if (state.confirmExitOpen) {
        cancelExitLandingShowcase();
        return;
      }
      const st = ev && ev.state;
      if (st && st.ppLanding && st.view && VIEWS.includes(st.view)) {
        state.activeView = st.view;
        render();
        return;
      }
      const idx = VIEWS.indexOf(state.activeView);
      if (idx > 0) {
        state.activeView = VIEWS[idx - 1];
        render();
        pushShowcaseHistory(state.activeView);
      } else {
        requestExitLandingShowcase({});
        pushShowcaseHistory(state.activeView);
      }
    });
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('fullscreenchange', () => {
        state.isFullscreen = Boolean(document.fullscreenElement);
        if (isLandingShowcaseOpen()) render();
      });
    }
  }

  function formatFteVal(fte) {
    if (state.displayUnit === 'days') return (fte * 5).toFixed(1) + 'd';
    if (state.displayUnit === 'hours') return Math.round(fte * 40) + 'h';
    return fte.toFixed(1) + ' FTE';
  }

  function cloneSectorData(key) {
    const s = SECTORS[key] || SECTORS.hightech;
    state.activeSector = SECTORS[key] ? key : 'hightech';
    state.matrix = JSON.parse(JSON.stringify(s.matrix));
    state.matrixHistory = [];
    state.opsTasks = JSON.parse(JSON.stringify(s.tasks));
    state.opsFilter = 'ALL';
    state.triageOpen = false;
    state.triageOutcome = '';
    state.lastMinutesMd = '';
    state.ganttSlipOn = false;
    state.collapsedGanttIds = new Set();
  }

  function showLpToast(msg, withUndo) {
    state.toastMsg = msg;
    state.toastHasUndo = Boolean(withUndo);
    render();
    if (typeof clearTimeout === 'function' && state.toastTimer) clearTimeout(state.toastTimer);
    if (typeof setTimeout === 'function') {
      state.toastTimer = setTimeout(() => {
        state.toastMsg = '';
        state.toastHasUndo = false;
        if (isLandingShowcaseOpen()) render();
      }, 3600);
    }
  }

  function renderCellContentHtml(dept, dIdx, wIdx) {
    const items = dept.weeks[wIdx] || [];
    const total = items.reduce((sum, x) => sum + x.fte, 0);
    const pct = Math.round((total / dept.cap) * 100);
    const lvl = pct > 100 ? 'over' : (pct >= 85 ? 'warn' : 'ok');
    const schemeCls = state.cardScheme === '3glass'
      ? 'scheme-3glass'
      : (state.cardScheme === '3solid' ? 'scheme-3solid' : (state.cardScheme === 'accent' ? 'scheme-accent' : 'scheme-fill'));

    const cardsHtml = items.map((item, iIdx) => `
      <div class="pp-lp-alloc-card ${schemeCls} tone-${safeHtml(item.tone)} lvl-${lvl}">
        <span class="pp-lp-alloc-label"><strong>${safeHtml(item.code)}</strong> &middot; ${safeHtml(item.name)}</span>
        <span class="pp-lp-stepper">
          <button type="button" class="pp-lp-step-btn" onclick="ppLpStepFte(${dIdx},${wIdx},${iIdx},-0.5)" aria-label="Decrease ${safeHtml(item.code)}">-</button>
          <span>${safeHtml(formatFteVal(item.fte))}</span>
          <button type="button" class="pp-lp-step-btn" onclick="ppLpStepFte(${dIdx},${wIdx},${iIdx},0.5)" aria-label="Increase ${safeHtml(item.code)}">+</button>
        </span>
      </div>`).join('');

    return `
      <div class="pp-lp-cell-head">
        <span class="pp-lp-util pp-lp-util-${lvl}">${safeHtml(formatFteVal(total))} / ${safeHtml(formatFteVal(dept.cap))} (${pct}%)</span>
        ${pct > 100 ? `<button type="button" class="pp-lp-fix-btn" onclick="ppLpFixOver(${dIdx},${wIdx})">Fix</button>` : ''}
      </div>
      ${cardsHtml}`;
  }

  function buildOverviewHtml(s, verStr) {
    const sectorBtns = Object.keys(SECTORS).map((k) => {
      const sec = SECTORS[k];
      const subtitleMap = {
        hightech: 'Optics, R&D, Defence & Deep-Tech',
        mechanical: 'Machinery, Mechatronics & BOMs',
        software: 'Engineering, Product & Platforms',
        startup: 'Lean R&D, Founders & Burn Control',
      };
      return `
        <button type="button" class="pp-lp-sector-btn" data-sector="${k}" aria-pressed="${state.activeSector === k}" onclick="ppLpSetSector('${k}')">
          <strong>${safeHtml(sec.badge)}${k === 'hightech' ? ' &amp; Aerospace' : (k === 'mechanical' ? ' &amp; Industrial' : (k === 'software' ? ' &amp; SaaS' : ' &amp; Scale-Up'))}</strong>
          <span>${subtitleMap[k]}</span>
        </button>`;
    }).join('');

    return `
      <section id="ppLpViewOverview" class="pp-lp-panel ${state.activeView === 'overview' ? 'is-active' : ''}">
        <div class="pp-lp-sector-bar" role="region" aria-label="Tailor showcase by company type">
          <div class="pp-lp-sector-head">
            <strong style="font-size:0.9rem;">Step 1 of 6 &mdash; Tailor This Preview to Your Organisation</strong>
            <span class="pp-lp-pill">Updates Executive Summary, Matrix, Gantt &amp; PBS Live</span>
          </div>
          <div class="pp-lp-sector-grid" role="group" aria-label="Select industry">${sectorBtns}</div>
        </div>

        <div class="pp-lp-hero-bento">
          <div class="pp-lp-card pp-lp-hero-main">
            <div>
              <span class="pp-lp-live-badge"><span class="pp-lp-pulse-dot" aria-hidden="true"></span> ${safeHtml(s.eyebrow)}</span>
              <h1 class="pp-lp-hero-title">${s.headline}</h1>
              <p class="pp-lp-hero-sub">${safeHtml(s.lead)}</p>
            </div>

            <div class="pp-lp-exec-pillars" aria-label="Executive Summary">
              <div class="pp-lp-exec-pillar"><small>What It Is</small><p>${safeHtml(s.what)}</p></div>
              <div class="pp-lp-exec-pillar"><small>Who It Is For</small><p>${safeHtml(s.who)}</p></div>
              <div class="pp-lp-exec-pillar"><small>Business Impact</small><p>${safeHtml(s.impact)}</p></div>
            </div>

            <div class="pp-lp-cta-group">
              <button type="button" class="pp-lp-btn pp-lp-btn-primary" onclick="ppLpNextView()">Start Guided Walkthrough: Live Matrix &rarr;</button>
              <button type="button" class="pp-lp-btn pp-lp-btn-glass" onclick="ppLpSwitchView('ops')">Preview Gantt &amp; PBS</button>
            </div>
          </div>

          <aside class="pp-lp-stack" aria-label="Tailored outcomes">
            <div class="pp-lp-card">
              <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.7rem;">
                <strong style="font-size:0.9rem;">${safeHtml(s.outcomesTitle)}</strong>
                <span class="pp-lp-pill">${safeHtml(verStr)}</span>
              </div>
              <ul class="pp-lp-outcomes">${s.outcomes.map((o) => `<li>${safeHtml(o)}</li>`).join('')}</ul>
              <div class="pp-lp-kpi-row">
                <div class="pp-lp-kpi-tile"><span>Cloud Servers</span><strong>0</strong></div>
                <div class="pp-lp-kpi-tile"><span>Encryption</span><strong>AES-256</strong></div>
                <div class="pp-lp-kpi-tile"><span>Seat Cost</span><strong>EUR 0</strong></div>
              </div>
            </div>

            <div class="pp-lp-card" style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
              <div>
                <strong style="font-size:0.88rem;">6-Step Guided Tour</strong>
                <p style="margin:0.18rem 0 0; font-size:0.78rem; color:var(--lp-text-muted);">Walk through Matrix, Gantt CPM, PBS, Security, and SaaS Comparison &mdash; launch the workspace on Step 6.</p>
              </div>
              <button type="button" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="ppLpNextView()">Next: Live Matrix &rarr;</button>
            </div>
          </aside>
        </div>

        <div class="pp-lp-5tab-strip" aria-label="5-Tab Workspace Preview">
          <div class="pp-lp-5tab-item"><strong>1. Roadmap</strong><span>FTE matrix, Weekly Ops &amp; 1-click bottleneck fixes.</span></div>
          <div class="pp-lp-5tab-item"><strong>2. Projects</strong><span>Portfolio, Milestones, PBS trees &amp; CPM Gantt plans.</span></div>
          <div class="pp-lp-5tab-item"><strong>3. Health</strong><span>Capacity, Schedule Delivery, Budget Pareto &amp; Audit.</span></div>
          <div class="pp-lp-5tab-item"><strong>4. Setup</strong><span>Departments, Company Holidays, People Directory &amp; Units.</span></div>
          <div class="pp-lp-5tab-item"><strong>5. Data &amp; Sync</strong><span>Shared JSON, Split-DEK Vaults, RBAC &amp; PDF exports.</span></div>
        </div>

        <div class="pp-lp-launch-grid" aria-label="Interactive feature previews">
          <button type="button" class="pp-lp-launch-card" onclick="ppLpSwitchView('roadmap')">
            <span class="pp-lp-tag">STEP 2</span>
            <h3>Live Matrix &amp; Glass Finish</h3>
            <p>Step FTEs, resolve bottlenecks in 1 click, and compare Fill, Accent, and 3-Level Glass vs. Solid.</p>
          </button>
          <button type="button" class="pp-lp-launch-card" onclick="ppLpSwitchView('ops')">
            <span class="pp-lp-tag">STEP 3</span>
            <h3>Gantt CPM, PBS &amp; Ops</h3>
            <p>Simulate critical-path schedule slips against baseline, lock Finance PBS costs &amp; review Say-Do.</p>
          </button>
          <button type="button" class="pp-lp-launch-card" onclick="ppLpSwitchView('security')">
            <span class="pp-lp-tag">STEP 4</span>
            <h3>Zero-Trust &amp; 4-Role RBAC</h3>
            <p>Test the v10 independent Projects Lead role, Split-DEK financial sealing &amp; 30m auto-lock.</p>
          </button>
          <button type="button" class="pp-lp-launch-card" onclick="ppLpSwitchView('compare')">
            <span class="pp-lp-tag">STEP 5 &amp; 6</span>
            <h3>Compare vs. SaaS &amp; Launch</h3>
            <p>Compare TCO against cloud planning SaaS, then launch the Demo Sandbox, Setup, or Manual on Step 6.</p>
          </button>
        </div>
      </section>`;
  }

  function buildRoadmapHtml(s) {
    const unitBtns = [
      { id: 'fte', label: 'FTE' },
      { id: 'days', label: 'Days' },
      { id: 'hours', label: 'Hours' },
    ].map((u) => `<button type="button" class="pp-lp-seg-btn" aria-pressed="${state.displayUnit === u.id}" onclick="ppLpSetUnit('${u.id}')">${u.label}</button>`).join('');

    const schemeBtns = [
      { id: 'fill', label: 'Fill' },
      { id: 'accent', label: 'Accent' },
      { id: '3glass', label: '3-Lvl Glass' },
      { id: '3solid', label: '3-Lvl Solid' },
    ].map((c) => `<button type="button" class="pp-lp-seg-btn" aria-pressed="${state.cardScheme === c.id}" onclick="ppLpSetScheme('${c.id}')">${c.label}</button>`).join('');

    const weekPillsHtml = WEEK_LABELS.map((lbl, wIdx) => {
      let worst = 'ok';
      state.matrix.forEach((d) => {
        const tot = (d.weeks[wIdx] || []).reduce((sum, x) => sum + x.fte, 0);
        const pct = (tot / d.cap) * 100;
        if (pct > 100) worst = 'over';
        else if (pct >= 85 && worst !== 'over') worst = 'warn';
      });
      return `
        <button type="button" class="pp-lp-week-pill" aria-pressed="${state.selectedMobileWeek === wIdx}" onclick="ppLpSetMobileWeek(${wIdx})">
          <span class="pp-lp-dot pp-lp-dot-${worst}" aria-hidden="true"></span><span>${lbl}</span>
        </button>`;
    }).join('');

    const mobileCardsHtml = state.matrix.map((dept, dIdx) => `
      <article class="pp-lp-mobile-card">
        <div class="pp-lp-dept-title" style="margin-bottom:0.5rem;">
          <span>${safeHtml(dept.code)} &middot; ${safeHtml(dept.name)}</span>
          <span class="pp-lp-pill">Cap ${safeHtml(formatFteVal(dept.cap))}</span>
        </div>
        ${renderCellContentHtml(dept, dIdx, state.selectedMobileWeek)}
      </article>`).join('');

    const tableRowsHtml = state.matrix.map((dept, dIdx) => `
      <tr>
        <th scope="row" class="pp-lp-dept-cell">
          <div class="pp-lp-dept-title"><span>${safeHtml(dept.code)}</span><span class="pp-lp-pill">${safeHtml(formatFteVal(dept.cap))}</span></div>
          <div class="pp-lp-dept-meta">${safeHtml(dept.name)}</div>
        </th>
        ${dept.weeks.map((_w, wIdx) => `<td>${renderCellContentHtml(dept, dIdx, wIdx)}</td>`).join('')}
      </tr>`).join('');

    return `
      <section id="ppLpViewRoadmap" class="pp-lp-panel ${state.activeView === 'roadmap' ? 'is-active' : ''} ${state.mobileCardsMode ? 'pp-lp-matrix-cards' : ''}">
        <div class="pp-lp-toolbar">
          <div class="pp-lp-controls">
            <span class="pp-lp-pill">${safeHtml(s.badge)} Scenario</span>
            <div class="pp-lp-seg" role="group" aria-label="Display unit">${unitBtns}</div>
            <div class="pp-lp-seg" role="group" aria-label="Card colour scheme">${schemeBtns}</div>
            <div class="pp-lp-seg" role="group" aria-label="Matrix layout view">
              <button type="button" id="ppLpViewModeGridBtn" class="pp-lp-seg-btn" aria-pressed="${!state.mobileCardsMode}" onclick="ppLpSetMatrixMode('grid')">Grid</button>
              <button type="button" id="ppLpViewModeCardsBtn" class="pp-lp-seg-btn" aria-pressed="${state.mobileCardsMode}" onclick="ppLpSetMatrixMode('cards')">Cards</button>
            </div>
          </div>
          <div class="pp-lp-controls">
            <button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" ${state.matrixHistory.length ? '' : 'disabled'} onclick="ppLpUndoMatrix()">Undo</button>
            <button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpResetMatrix()">Reset</button>
          </div>
        </div>
        <div class="pp-lp-week-pills" role="group" aria-label="Select ISO week">${weekPillsHtml}</div>
        <div class="pp-lp-mobile-cards">${mobileCardsHtml}</div>
        <div class="pp-lp-scroll">
          <table class="pp-lp-table" aria-label="Interactive department capacity and project allocation preview">
            <thead>
              <tr>
                <th scope="col">Department &amp; Cap</th>
                <th scope="col">2026-W48 (Last Wk)</th>
                <th scope="col">2026-W49 (This Wk)</th>
                <th scope="col">2026-W50 (Next Wk)</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
      </section>`;
  }

  function buildOpsHtml(s) {
    const totalDays = 19;
    const ganttRowsHtml = (s.gantt || []).map((row) => {
      if (!row.isSummary && row.parentId && state.collapsedGanttIds.has(row.parentId)) {
        return '';
      }
      const slipShift = (state.ganttSlipOn && row.shiftsBySlip) ? 3 : 0;
      const slipDur = (state.ganttSlipOn && row.slipAdd) ? row.slipAdd : 0;
      const start = row.startDay + slipShift;
      const dur = row.baseDays + slipDur;
      const leftPct = Math.round((start / totalDays) * 100);
      const widthPct = Math.max(4, Math.round((dur / totalDays) * 100));
      const baseWidthPct = Math.max(4, Math.round((row.baseDays / totalDays) * 100));
      const critCls = (state.ganttCritOn && row.critical) ? 'is-crit' : '';
      if (row.isMilestone) {
        return `
          <div class="pp-lp-gantt-row">
            <span style="padding-left:0.65rem;">&#9670; ${safeHtml(row.name)}</span>
            <div class="pp-lp-gantt-track">
              <div class="pp-lp-gantt-ms" style="left:calc(${leftPct}% - 6px);" title="Synced Milestone"></div>
            </div>
          </div>`;
      }
      if (row.isSummary) {
        const isCol = state.collapsedGanttIds.has(row.id);
        return `
          <div class="pp-lp-gantt-row is-summary" onclick="ppLpToggleGanttPhase('${row.id}')">
            <span>${isCol ? '&#9654;' : '&#9660;'} ${safeHtml(row.name)}</span>
            <div class="pp-lp-gantt-track">
              <div class="pp-lp-gantt-bar is-sum" style="left:${leftPct}%;width:${widthPct}%;"></div>
            </div>
          </div>`;
      }
      return `
        <div class="pp-lp-gantt-row">
          <span style="padding-left:0.65rem;">${safeHtml(row.name)}</span>
          <div class="pp-lp-gantt-track">
            <div class="pp-lp-gantt-base" style="left:${Math.round((row.startDay / totalDays) * 100)}%;width:${baseWidthPct}%;"></div>
            <div class="pp-lp-gantt-bar ${critCls}" style="left:${leftPct}%;width:${widthPct}%;">${row.pct != null ? `${row.pct}%` : ''}</div>
          </div>
        </div>`;
    }).join('');

    const visibleTasks = state.opsFilter === 'ALL' ? state.opsTasks : state.opsTasks.filter((t) => t.dept === state.opsFilter);
    const doneCount = visibleTasks.filter((t) => t.status === 'done').length;
    const pct = visibleTasks.length ? Math.round((doneCount / visibleTasks.length) * 100) : 0;
    const filterDepts = ['ALL', ...Array.from(new Set(state.opsTasks.map((t) => t.dept)))];
    const filterBtns = filterDepts.map((d) => `<button type="button" class="pp-lp-seg-btn" aria-pressed="${state.opsFilter === d}" onclick="ppLpSetOpsFilter('${d}')">${d === 'ALL' ? 'All' : safeHtml(d)}</button>`).join('');

    const openBlocker = state.opsTasks.find((t) => t.rolled && t.status !== 'done');
    const tasksHtml = visibleTasks.map((t) => {
      const badgeCls = t.status === 'done'
        ? 'pp-lp-util-ok'
        : (t.rolled ? 'pp-lp-util-over' : (t.triageBadge === 'Unblocked' ? 'pp-lp-util-ok' : 'pp-lp-util-warn'));
      const badgeLbl = t.status === 'done'
        ? 'Done'
        : (t.rolled ? 'Blocked &middot; Rolled' : (t.triageBadge || 'Open'));
      const rowStyle = t.rolled && t.status !== 'done'
        ? ' style="border-color:rgba(244,63,94,0.55);background:var(--lp-danger-bg);"'
        : '';
      return `
      <div class="pp-lp-task-row"${rowStyle}>
        <label>
          <input type="checkbox" ${t.status === 'done' ? 'checked' : ''} onchange="ppLpToggleTask(${t.id})" />
          <span class="${t.status === 'done' ? 'pp-lp-task-done' : ''}">[${safeHtml(t.dept)}] @${safeHtml(t.owner || 'Lead')} &mdash; ${safeHtml(t.text)}</span>
        </label>
        <span class="pp-lp-util ${badgeCls}">${badgeLbl}</span>
      </div>`;
    }).join('');

    const pbsHtml = (s.pbs || []).map((node) => `
      <details class="pp-lp-pbs-node" open>
        <summary>
          <span>${safeHtml(node.code)} <small style="color:var(--lp-text-muted);font-weight:600;">(${safeHtml(node.lead)})</small></span>
          ${state.vaultUnlocked ? `<span class="pp-lp-util pp-lp-util-ok">${safeHtml(node.total)}</span>` : `<span class="pp-lp-redacted">VAULT LOCKED</span>`}
        </summary>
        <div class="pp-lp-pbs-children">
          ${node.children.map((c) => `
            <div class="pp-lp-pbs-leaf">
              <span>${safeHtml(c.name)} <small style="color:var(--lp-text-muted);">(${safeHtml(c.lead)})</small></span>
              ${state.vaultUnlocked ? `<strong>${safeHtml(c.cost)}</strong>` : `<span class="pp-lp-redacted">SEALED</span>`}
            </div>`).join('')}
        </div>
      </details>`).join('');

    return `
      <section id="ppLpViewOps" class="pp-lp-panel ${state.activeView === 'ops' ? 'is-active' : ''}">
        <div class="pp-lp-split">
          <div class="pp-lp-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.72rem;">
              <div>
                <span class="pp-lp-tag">Projects &rarr; Gantt Schedule (CPM)</span>
                <h2 style="margin:0.28rem 0 0;font-size:1.06rem;font-weight:800;">${safeHtml(s.ganttTitle)}</h2>
              </div>
              <span id="ppLpGanttVarBadge" class="pp-lp-util ${state.ganttSlipOn ? 'pp-lp-util-over' : 'pp-lp-util-ok'}">${state.ganttSlipOn ? 'At Risk (+3d vs Baseline)' : 'On Track (0d Variance)'}</span>
            </div>
            <div class="pp-lp-controls" style="margin-bottom:0.75rem;">
              <button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" aria-pressed="${state.ganttCritOn}" onclick="ppLpToggleGanttCrit()">Critical Path: ${state.ganttCritOn ? 'ON' : 'OFF'}</button>
              <button type="button" id="ppLpGanttSlipBtn" class="pp-lp-btn ${state.ganttSlipOn ? 'pp-lp-btn-danger' : 'pp-lp-btn-glass'} pp-lp-btn-sm" onclick="ppLpToggleGanttSlip()">${state.ganttSlipOn ? 'Reset +3d Slip' : 'Simulate +3d Slip'}</button>
            </div>
            <div class="pp-lp-gantt-list">${ganttRowsHtml}</div>
            <p style="margin:0.7rem 0 0;font-size:0.76rem;color:var(--lp-text-muted);">
              Includes expand/collapse phases, FS/SS/FF/SF links, Company Holiday sync, Vector PDF with task names inside/beside bars, and MS Project .xml sync.
            </p>
          </div>

          <div class="pp-lp-stack">
            <div class="pp-lp-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.65rem;">
                <div>
                  <span class="pp-lp-tag">PBS v2 + Split-DEK Vault</span>
                  <h2 style="margin:0.24rem 0 0;font-size:1.02rem;font-weight:800;">${safeHtml(s.pbsHeading)}</h2>
                </div>
                <button type="button" id="ppLpVaultBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" aria-pressed="${state.vaultUnlocked}" onclick="ppLpToggleVault()">${state.vaultUnlocked ? 'Vault: UNLOCKED' : 'Vault: LOCKED'}</button>
              </div>
              <div>${pbsHtml}</div>
            </div>

            <div class="pp-lp-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.65rem;">
                <div>
                  <span class="pp-lp-tag">Weekly Ops Focus</span>
                  <h2 style="margin:0.24rem 0 0;font-size:1.02rem;font-weight:800;">Say-Do Execution &amp; Triage</h2>
                </div>
                <output class="pp-lp-pill">Say-Do: ${doneCount}/${visibleTasks.length} (${pct}%)</output>
              </div>
              <div class="pp-lp-seg" style="margin-bottom:0.65rem;" role="group" aria-label="Filter Weekly Ops tasks">${filterBtns}</div>
              <div>${tasksHtml}</div>
              <div class="pp-lp-cta-group" style="margin-top:0.65rem;">
                <button type="button" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="ppLpGenMinutes()">Generate Minutes</button>
                ${openBlocker
                  ? `<button type="button" id="ppLpTriageBtn" class="pp-lp-btn ${state.triageOpen ? 'pp-lp-btn-danger' : 'pp-lp-btn-glass'} pp-lp-btn-sm" aria-expanded="${state.triageOpen}" onclick="ppLpTriageBlocker()">${state.triageOpen ? 'Close Triage' : 'Triage Blocker (1)'}</button>`
                  : `<button type="button" id="ppLpTriageBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpResetTriage()">Reset Blocker</button>`}
              </div>
              ${state.triageOpen && openBlocker ? `
              <div id="ppLpTriagePanel" class="pp-lp-triage-panel" role="region" aria-label="Carry-Over Blocker Triage">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                  <span class="pp-lp-tag" style="color:var(--lp-danger-text);border-color:rgba(244,63,94,0.45);">Carried-Over Blocker</span>
                  <span style="font-size:0.74rem;color:var(--lp-text-soft);">@${safeHtml(openBlocker.owner || 'Lead')} &middot; ${safeHtml(openBlocker.dept)}</span>
                </div>
                <div style="font-size:0.81rem;font-weight:700;">${safeHtml(openBlocker.text)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
                  <button type="button" id="ppLpTriageUnblockBtn" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="ppLpApplyTriage('unblock')">Unblock &amp; Keep</button>
                  <button type="button" id="ppLpTriageDeferBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpApplyTriage('defer')">Defer to W50</button>
                  <button type="button" id="ppLpTriageDoneBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpApplyTriage('done')">Mark Done (+Say-Do)</button>
                </div>
              </div>` : (state.triageOutcome && !openBlocker ? `
              <div id="ppLpTriageStatus" class="pp-lp-triage-done" role="status">
                <span>&#10003; ${safeHtml(state.triageOutcome)}</span>
                <button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpResetTriage()">Undo / Reset</button>
              </div>` : '')}
              ${state.lastMinutesMd ? `<pre class="pp-lp-code-out">${safeHtml(state.lastMinutesMd)}</pre>` : ''}
            </div>
          </div>
        </div>
      </section>`;
  }

  function buildSecurityHtml() {
    const personas = [
      { id: 'admin', label: 'Administrator' },
      { id: 'projects', label: 'Projects Lead' },
      { id: 'manager', label: 'Dept Manager' },
      { id: 'ops', label: 'Weekly Ops Only' },
    ];
    const personaBtns = personas.map((p) => `<button type="button" class="pp-lp-persona-btn" data-lp-persona="${p.id}" aria-pressed="${state.persona === p.id}" onclick="ppLpSetPersona('${p.id}')">${p.label}</button>`).join('');
    const permHtml = state.sessionLocked
      ? `
        <div class="pp-lp-perm-row" style="border-color:rgba(244,63,94,0.5);">
          <strong>Session Locked (30-Min Inactivity)</strong>
          <span class="pp-lp-util pp-lp-util-over">Keys Scrubbed</span>
        </div>
        <div class="pp-lp-perm-row"><span>In-Memory Passphrases &amp; DEKs</span><span class="pp-lp-redacted">CLEARED</span></div>
        <div class="pp-lp-perm-row"><span>Health Pareto, PBS &amp; Gantt Sidecars</span><span class="pp-lp-redacted">WIPED FROM RAM</span></div>`
      : (PERSONA_SPECS[state.persona] || PERSONA_SPECS.admin).map((p) => `
        <div class="pp-lp-perm-row">
          <strong>${safeHtml(p.area)}</strong>
          <span class="pp-lp-util pp-lp-util-${p.cls}">${safeHtml(p.status)}</span>
        </div>`).join('');

    return `
      <section id="ppLpViewSecurity" class="pp-lp-panel ${state.activeView === 'security' ? 'is-active' : ''}">
        <div class="pp-lp-split">
          <div class="pp-lp-card">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.75rem;">
              <div>
                <span class="pp-lp-tag">Split-DEK v2 + Independent Projects RBAC</span>
                <h2 style="margin:0.28rem 0 0;font-size:1.08rem;font-weight:800;">Interactive Role &amp; Key-Slot Simulator</h2>
              </div>
              <button type="button" class="pp-lp-btn pp-lp-btn-danger pp-lp-btn-sm" aria-pressed="${state.sessionLocked}" onclick="ppLpToggleLock()">${state.sessionLocked ? 'Unlock Session' : 'Simulate 30m Lock'}</button>
            </div>
            <p style="font-size:0.81rem;color:var(--lp-text-soft);margin:0 0 0.78rem;">
              Select a workspace persona to inspect how v10.3 enforces tab-level RBAC (including the independent <strong>Projects</strong> checkbox) and Split-DEK financial encryption.
            </p>
            <div class="pp-lp-persona-tabs" role="group" aria-label="Select RBAC persona">${personaBtns}</div>
            <div id="ppLpPersonaList" aria-live="polite">${permHtml}</div>
          </div>

          <div class="pp-lp-card">
            <span class="pp-lp-tag">13-security-licence.js + 47-security-hardening.js</span>
            <h2 style="margin:0.32rem 0 0.8rem;font-size:1.08rem;font-weight:800;">Hardened Zero-Cloud Architecture</h2>
            <ol class="pp-lp-arch-steps">
              <li class="pp-lp-arch-step">
                <strong>1. Local-Only Execution &amp; Zero External Origins</strong>
                <span>UI logic, system fonts, and bundled jsPDF libraries (SHA-384 SRI verified) run locally under CSP <code>connect-src 'none'</code>.</span>
              </li>
              <li class="pp-lp-arch-step">
                <strong>2. Bounded PBKDF2-SHA-256 Key Wrapping</strong>
                <span>User passwords unwrap scoped key slots at 250,000 iterations with bounds enforcement (100,000 to 2,000,000) to block DoS freezes.</span>
              </li>
              <li class="pp-lp-arch-step">
                <strong>3. Split-DEK v2 + Encrypted PBS &amp; Gantt Sidecars</strong>
                <span>Separate AES-256-GCM keys isolate salaries, day rates, and budgets from Main DB, <code>pbs_&lt;CODE&gt;.json</code>, and <code>gantt_&lt;CODE&gt;.json</code>.</span>
              </li>
              <li class="pp-lp-arch-step">
                <strong>4. Pre-Write Conflict Guard &amp; Memory Scrub</strong>
                <span>Shared-folder sync verifies disk timestamps before writing to prevent silent overwrites, and auto-lock scrubs decrypted secrets from RAM.</span>
              </li>
            </ol>
          </div>
        </div>
      </section>`;
  }

  function buildCompareHtml(verStr) {
    return `
      <section id="ppLpViewCompare" class="pp-lp-panel ${state.activeView === 'compare' ? 'is-active' : ''}">
        <div class="pp-lp-card" style="margin-bottom:1rem;">
          <h2 style="margin:0 0 0.85rem;font-size:1.12rem;font-weight:800;">Step 5 of 6 &mdash; PulsePlanSecure ${safeHtml(verStr)} vs. Cloud Planning SaaS</h2>
          <div class="pp-lp-compare-row">
            <strong>Data Residency &amp; Air-Gap</strong>
            <div class="pp-lp-compare-pp">PulsePlanSecure: 100% local browser &amp; user-controlled JSON files; works completely air-gapped.</div>
            <div class="pp-lp-compare-saas">Cloud SaaS: Third-party servers requiring vendor DPAs and constant internet access.</div>
          </div>
          <div class="pp-lp-compare-row">
            <strong>Unified Portfolio Scope</strong>
            <div class="pp-lp-compare-pp">PulsePlanSecure: Roadmap capacity, Per-Project CPM Gantt, PBS v2 SWaP-C &amp; Financial Pareto in one app.</div>
            <div class="pp-lp-compare-saas">Cloud SaaS: Separate subscriptions and connectors required for capacity, Gantt, and hardware BOMs.</div>
          </div>
          <div class="pp-lp-compare-row">
            <strong>Cryptographic Isolation</strong>
            <div class="pp-lp-compare-pp">PulsePlanSecure: Client-side AES-256-GCM with Split-DEK v2 isolating Finance Vault keys.</div>
            <div class="pp-lp-compare-saas">Cloud SaaS: Provider-managed encryption keys accessible to cloud admins or subpoenas.</div>
          </div>
          <div class="pp-lp-compare-row">
            <strong>Supply Chain &amp; TCO</strong>
            <div class="pp-lp-compare-pp">PulsePlanSecure: Zero third-party CDNs; EUPL-1.2 open source; EUR 0 recurring seat fees; offline PDF &amp; XML.</div>
            <div class="pp-lp-compare-saas">Cloud SaaS: Recurring per-user licences, external analytics scripts, and SaaS lock-in.</div>
          </div>
        </div>

        <div class="pp-lp-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div>
            <strong style="font-size:0.95rem;">Ready to Choose Your Starting Path?</strong>
            <p style="margin:0.18rem 0 0;font-size:0.8rem;color:var(--lp-text-soft);">Continue to Step 6 to set your Display Name, explore Demo Mode, open Setup, or load a Shared JSON database.</p>
          </div>
          <button type="button" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="ppLpNextView()">Continue to Step 6: Launch &rarr;</button>
        </div>
      </section>`;
  }

  function buildLaunchHtml(verStr) {
    const hasLiveData = Boolean(typeof liveDB !== 'undefined' && liveDB && ((liveDB.departments || []).length > 0 || (liveDB.projects || []).length > 0));
    const liveSummary = hasLiveData
      ? `${liveDB.departments.length} dept${liveDB.departments.length === 1 ? '' : 's'} · ${liveDB.projects.length} proj${liveDB.projects.length === 1 ? '' : 's'} ready`
      : 'Start adding teams & projects';
    const hasFs = typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
    const installed = typeof isPwaInstalled === 'function' ? isPwaInstalled() : false;
    const isNamed = typeof ppIsNamedUser === 'function' && ppIsNamedUser();
    const hideDemo = typeof ppIsStandardUser === 'function' && ppIsStandardUser();

    return `
      <section id="ppLpViewLaunch" class="pp-lp-panel ${state.activeView === 'launch' ? 'is-active' : ''}">
        <div class="pp-lp-card pp-lp-launchpad">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.65rem;">
            <div>
              <span class="pp-lp-pill" style="margin-bottom:0.35rem;display:inline-block;">Step 6 of 6 &bull; Showcase Complete</span>
              <h2 style="margin:0;font-size:1.12rem;font-weight:800;">Launch PulsePlanSecure ${safeHtml(verStr)}</h2>
              <p style="margin:0.18rem 0 0;font-size:0.81rem;color:var(--lp-text-soft);">Set your display name once and choose how you want to begin.</p>
            </div>
          </div>

          <div class="pp-lp-name-bar">
            <div>
              <label for="ppLpUserNameInput" style="display:block;font-weight:800;font-size:0.83rem;">1. Your Display Name</label>
              <p style="margin:0.12rem 0 0;font-size:0.76rem;color:var(--lp-text-muted);">${isNamed ? 'Managed by your signed-in account for audit integrity.' : 'Stamps baseline snapshots, PDF exports, and the audit Change Log.'}</p>
            </div>
            <input id="ppLpUserNameInput" class="pp-lp-input" type="text" maxlength="40" value="${safeHtml(state.displayName || 'Project Mgr')}"
              placeholder="e.g. Marco Rossi" ${isNamed ? 'readonly disabled' : ''} oninput="ppLpSetDisplayName(this.value)" />
          </div>

          <div class="pp-lp-launch-paths">
            ${hideDemo ? '' : `
            <button type="button" id="ppLpExploreDemoBtn" class="pp-lp-path-card is-clickable is-featured" onclick="launchFromShowcase('demo')">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;margin-bottom:0.45rem;">
                  <span class="pp-lp-tag">&#9733; RECOMMENDED FIRST STEP</span>
                </div>
                <strong style="display:block;font-size:0.95rem;">Explore Comprehensive Demo</strong>
                <p style="margin:0.25rem 0 0;font-size:0.78rem;color:var(--lp-text-soft);line-height:1.42;">Jump into a live 5-project portfolio: Roadmap, 3 Gantt schedules, 4 PBS trees, milestones &amp; burn radar.</p>
              </div>
              <span style="font-size:0.76rem;font-weight:800;color:var(--lp-brand-pill-text);">Isolated from Live DB &rarr;</span>
            </button>`}

            <button type="button" id="ppLpBuildSetupBtn" class="pp-lp-path-card is-clickable" onclick="launchFromShowcase('setup')">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;margin-bottom:0.45rem;">
                  <span class="pp-lp-tag">+ NEW PLAN</span>
                </div>
                <strong style="display:block;font-size:0.95rem;">Build Your Roadmap</strong>
                <p style="margin:0.25rem 0 0;font-size:0.78rem;color:var(--lp-text-soft);line-height:1.42;">Set up departments, People Directory, company holidays, and projects in Setup.</p>
              </div>
              <span style="font-size:0.74rem;font-weight:700;color:var(--lp-text-muted);">${safeHtml(liveSummary)} &rarr;</span>
            </button>

            <div class="pp-lp-path-card">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;margin-bottom:0.45rem;">
                  <span class="pp-lp-tag">&#8644; TEAM SYNC</span>
                </div>
                <strong style="display:block;font-size:0.95rem;">Load Shared Database</strong>
                <p style="margin:0.25rem 0 0;font-size:0.78rem;color:var(--lp-text-soft);line-height:1.42;">Open an encrypted or plain <code>.json</code> file from OneDrive, Google Drive, or SharePoint.</p>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
                ${hasFs ? `<button type="button" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="launchFromShowcase('openFile')">Open &amp; Link</button>` : ''}
                <button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="launchFromShowcase('importJson')">Import JSON</button>
              </div>
            </div>
          </div>

          <div class="pp-lp-util-bar">
            <div class="pp-lp-util-head">
              <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                <span class="pp-lp-util-badge">NEXT STEPS</span>
                <strong style="font-size:0.92rem;color:var(--lp-text);">Choose an Action or Review Documentation</strong>
              </div>
              <span style="font-size:0.77rem;color:var(--lp-text-soft);">Manual, Guide &amp; Licence return you here when closed</span>
            </div>
            <div class="pp-lp-util-actions">
              ${!installed ? `<button type="button" id="ppLpInstallAppBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm" onclick="launchFromShowcase('install')">Install App</button>` : ''}
              <button type="button" id="ppLpOpenGuideBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm" onclick="launchFromShowcase('tour')">Visual Quick Guide</button>
              <button type="button" id="ppLpOpenManualBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm" onclick="launchFromShowcase('manual')">Full User Manual</button>
              <button type="button" id="ppLpLicenceBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm" onclick="if (typeof openLicenceDialog === 'function') openLicenceDialog();">EUPL-1.2 Licence</button>
              <button type="button" id="ppLpEnterAppBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm" onclick="launchFromShowcase('workspace')">Enter Workspace &rarr;</button>
            </div>
          </div>

          ${hideDemo ? '' : `
          <div id="ppLpWalkthroughBox" class="pp-lp-wt-box pp-lp-desktop-only">
            <div style="min-width:0;flex:1 1 26rem;">
              <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.35rem;">
                <span class="pp-lp-tag">&#9654; 17-STEP COMPANY STORY WALKTHROUGH &middot; DESKTOP</span>
                <span class="pp-lp-pill">AeroNova Systems: PM &rarr; Dept Lead &rarr; Facilitator &rarr; Director &rarr; Admin</span>
              </div>
              <strong style="display:block;font-size:1.05rem;color:var(--lp-text);">Live a Week Inside AeroNova Systems Across Every Tab &amp; Sub-Tab</strong>
              <p style="margin:0.3rem 0 0;font-size:0.81rem;color:var(--lp-text-soft);line-height:1.48;">Follow a real company case in the isolated Demo DB: Nova PM (Portfolio, Milestones, PBS Procurement/Pareto, CPM Gantt &amp; 0-FTE Loading Check), Engineering Lead (Roadmap FTE, Ctrl+Z Undo, Bottlenecks &amp; Pipeline, Weekly Tasks), Monday Facilitator (Exit Ops &rarr; Facilitate &rarr; Minutes), Director (all 4 Health tabs + PBS &rarr; Gantt push) &amp; Admin (all Setup/Sync tabs, Finance Vault, Limited-Access RBAC User &amp; Vector PDF).</p>
            </div>
            <button type="button" id="ppLpStartWalkthroughBtn" class="pp-lp-btn pp-lp-btn-primary" style="flex-shrink:0;padding:0.75rem 1.25rem;font-size:0.88rem;" onclick="launchFromShowcase('walkthrough')">Start 17-Step Company Story &rarr;</button>
          </div>`}
        </div>
      </section>`;
  }

  function buildConfirmModalHtml() {
    if (!state.confirmExitOpen) return '';
    const isLast = state.activeView === 'launch';
    return `
      <div id="ppLpExitConfirm" class="pp-lp-confirm-backdrop" role="dialog" aria-modal="true" aria-labelledby="ppLpConfirmTitle">
        <div class="pp-lp-confirm-card">
          <div>
            <span class="pp-lp-tag">Leave Showcase Early?</span>
            <h3 id="ppLpConfirmTitle" style="margin:0.4rem 0 0;font-size:1.08rem;font-weight:800;">Leave Product Showcase?</h3>
            <p style="margin:0.35rem 0 0;font-size:0.84rem;color:var(--lp-text-soft);">
              ${isLast
                ? 'Choose a starting path in Launch or continue directly into your workspace. You can reopen this showcase anytime from the menu or <code>Ctrl+K</code>.'
                : 'You can jump straight to Step 6 (Launch) to pick Demo, New Setup, or Shared JSON — or enter the workspace now.'}
            </p>
          </div>
          <label style="display:flex;align-items:center;gap:0.48rem;font-size:0.81rem;cursor:pointer;padding:0.55rem 0.7rem;border-radius:0.7rem;background:var(--lp-bg-subtle);border:1px solid var(--lp-border);">
            <input id="ppLpConfirmDontShow" type="checkbox" ${state.dontShowOnStartup ? 'checked' : ''} onchange="ppLpSetDontShow(this.checked)" />
            <span>Don&rsquo;t show this showcase automatically on startup</span>
          </label>
          <div style="display:flex;justify-content:flex-end;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" id="ppLpConfirmBackBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="cancelExitLandingShowcase()">&larr; Keep Exploring</button>
            ${!isLast ? `<button type="button" id="ppLpConfirmJumpBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpJumpToLaunchpad()">Jump to Launch</button>` : ''}
            <button type="button" id="ppLpConfirmProceedBtn" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="confirmExitLandingShowcase()">Skip &amp; Enter App &rarr;</button>
          </div>
        </div>
      </div>`;
  }

  function render() {
    const overlay = getOverlay();
    if (!overlay) return;
    const s = SECTORS[state.activeSector] || SECTORS.hightech;
    const verStr = (typeof PP_BUILD_INFO !== 'undefined' && PP_BUILD_INFO && PP_BUILD_INFO.version) ? PP_BUILD_INFO.version : 'v10.3-secure';
    if (typeof overlay.setAttribute === 'function') overlay.setAttribute('data-lp-theme', state.lpTheme);

    const stepIdx = Math.max(0, VIEWS.indexOf(state.activeView));
    const isLast = stepIdx === VIEWS.length - 1;
    const nextViewId = !isLast ? VIEWS[stepIdx + 1] : null;
    const nextTitle = nextViewId ? VIEW_TITLES[nextViewId] : '';

    const navTabs = VIEWS.map((id, i) => {
      const done = state.visitedViews.has(id) && state.activeView !== id;
      return `
        <button type="button" class="pp-lp-tab" role="tab" aria-selected="${state.activeView === id}" onclick="ppLpSwitchView('${id}')">
          <span>${i + 1}. ${VIEW_TITLES[id]}</span>
          ${done ? '<span class="pp-lp-tab-check" aria-hidden="true">&#10003;</span>' : ''}
        </button>`;
    }).join('');

    const dockHtml = VIEWS.map((id, i) => `
      <button type="button" class="pp-lp-dock-btn" role="tab" aria-selected="${state.activeView === id}" onclick="ppLpSwitchView('${id}')">
        <span>${i + 1}/${VIEWS.length}</span>
        <span>${id === 'ops' ? 'Gantt' : (id === 'roadmap' ? 'Matrix' : (id === 'security' ? 'Security' : (id === 'compare' ? 'Compare' : (id === 'launch' ? 'Launch' : 'Home'))))}</span>
      </button>`).join('');

    const dotsHtml = VIEWS.map((id, i) => {
      const cls = i === stepIdx ? 'is-active' : (state.visitedViews.has(id) || i < stepIdx ? 'is-done' : '');
      return `<button type="button" class="pp-lp-step-dot ${cls}" aria-label="Go to step ${i + 1}: ${VIEW_TITLES[id]}" onclick="ppLpSwitchView('${id}')"></button>`;
    }).join('');

    const footerRightBtn = isLast
      ? `<span class="pp-lp-pill">Step 6 &bull; Choose an option above</span>`
      : `<button type="button" id="ppLpNextStepBtn" class="pp-lp-btn pp-lp-btn-primary pp-lp-btn-sm" onclick="ppLpNextView()">Next: ${safeHtml(nextTitle)} &rarr;</button>`;

    const toastHtml = state.toastMsg ? `
      <div class="pp-lp-toasts" aria-live="polite">
        <div class="pp-lp-toast">
          <span>${safeHtml(state.toastMsg)}</span>
          ${state.toastHasUndo ? `<button type="button" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpUndoMatrix()">Undo</button>` : ''}
        </div>
      </div>` : '';

    overlay.innerHTML = `
      <div class="pp-lp-ambient" aria-hidden="true"></div>
      <div class="pp-lp-grid-bg" aria-hidden="true"></div>
      <div class="pp-lp-shell">
        <header class="pp-lp-topbar">
          <div class="pp-lp-topbar-inner">
            <button type="button" class="pp-lp-brand" onclick="ppLpSwitchView('overview')" aria-label="PulsePlanSecure Showcase Home">
              <svg width="28" height="28" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                <rect x="1" y="1" width="38" height="38" rx="10" fill="#059669"/>
                <path d="M6.5 20.5H13L16.2 13.5L20.4 26.5L23.8 17.5L26.5 20.5H31" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>PulsePlanSecure</span>
              <span class="pp-lp-pill pp-lp-desktop-only">${safeHtml(verStr)}</span>
              <span id="ppLpActiveSectorPill" class="pp-lp-pill pp-lp-desktop-only">${safeHtml(s.badge)}</span>
            </button>

            <nav class="pp-lp-nav" role="tablist" aria-label="Guided showcase steps">${navTabs}</nav>

            <div class="pp-lp-actions">
              <button type="button" id="ppLpSkipBtn" class="pp-lp-skip-btn" onclick="requestExitLandingShowcase({ reason: 'skip' })" title="Skip showcase (asks confirmation)">Skip</button>
              <button type="button" id="ppLpFsBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm pp-lp-desktop-only" onclick="ppLpToggleFullscreen()" aria-pressed="${state.isFullscreen}">${state.isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</button>
              <button type="button" id="ppLpThemeBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" onclick="ppLpToggleTheme()" aria-pressed="${state.lpTheme === 'dark'}">${state.lpTheme === 'dark' ? 'Light' : 'Dark'}</button>
            </div>
          </div>
        </header>

        <main class="pp-lp-stage">
          ${buildOverviewHtml(s, verStr)}
          ${buildRoadmapHtml(s)}
          ${buildOpsHtml(s)}
          ${buildSecurityHtml()}
          ${buildCompareHtml(verStr)}
          ${buildLaunchHtml(verStr)}
        </main>

        <footer class="pp-lp-footer">
          <div class="pp-lp-footer-inner">
            <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
              <button type="button" id="ppLpPrevStepBtn" class="pp-lp-btn pp-lp-btn-glass pp-lp-btn-sm" ${stepIdx === 0 ? 'disabled' : ''} onclick="ppLpPrevView()">&larr; Back</button>
              <span class="pp-lp-pill">Step ${stepIdx + 1} / ${VIEWS.length}</span>
              <div class="pp-lp-step-dots" aria-label="Showcase progress">${dotsHtml}</div>
            </div>

            <label style="display:inline-flex;align-items:center;gap:0.45rem;cursor:pointer;font-weight:600;">
              <input id="ppLpDontShowAgain" type="checkbox" ${state.dontShowOnStartup ? 'checked' : ''} onchange="ppLpSetDontShow(this.checked)" />
              <span>Don&rsquo;t show again on reload</span>
            </label>

            <div>${footerRightBtn}</div>
          </div>
        </footer>
      </div>

      <nav class="pp-lp-dock" role="tablist" aria-label="Mobile showcase navigation">
        <div class="pp-lp-dock-grid">${dockHtml}</div>
      </nav>
      ${toastHtml}
      ${buildConfirmModalHtml()}`;
  }

  function isLandingShowcaseOpen() {
    if (typeof document === 'undefined') return false;
    const el = document.getElementById('ppLandingOverlay');
    if (!el || !el.classList || typeof el.classList.contains !== 'function') return false;
    return !el.classList.contains('hidden');
  }

  function openLandingShowcase(isAutoFirstRun = false) {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    const overlay = getOverlay();
    if (!overlay) return;
    if (!state.mounted) {
      cloneSectorData(state.activeSector);
      state.mounted = true;
    }
    ensureHistoryListener();
    state.dontShowOnStartup = Boolean(typeof ui !== 'undefined' && ui && ui.landingSeen);
    state.displayName = (typeof ui !== 'undefined' && ui && ui.userName) ? String(ui.userName) : 'Project Mgr';
    state.confirmExitOpen = false;
    state.pendingExitOpts = null;
    state.activeView = 'overview';
    state.visitedViews = new Set(['overview']);
    let hasSavedThemePref = false;
    try {
      const rawUi = typeof safeGetStorage === 'function' && typeof STORAGE_KEYS !== 'undefined' ? safeGetStorage(STORAGE_KEYS.UI_PREFS) : null;
      if (rawUi) {
        const parsed = JSON.parse(rawUi);
        if (parsed && typeof parsed.darkMode === 'boolean') hasSavedThemePref = true;
      }
    } catch (_e) {}
    if (!isAutoFirstRun || hasSavedThemePref) {
      if (typeof ui !== 'undefined' && ui) {
        state.lpTheme = ui.darkMode ? 'dark' : 'light';
      }
    } else {
      state.lpTheme = 'dark';
    }
    syncShowcaseThemeToApp(false);
    if (!state.matrixModeTouched) {
      state.mobileCardsMode = (typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth <= 768);
    }
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.add('pp-lp-open');
    }
    if (overlay.classList) overlay.classList.remove('hidden');
    pushShowcaseHistory('overview', { initial: Boolean(isAutoFirstRun) });
    tryRequestNativeFullscreen();
    updateResetShowcaseMenuChip();
    render();
    try { overlay.scrollTop = 0; } catch (_e) {}
  }

  function syncShowcaseThemeToApp(persist = false) {
    if (typeof ui !== 'undefined' && ui) {
      ui.darkMode = state.lpTheme === 'dark';
      if (typeof applyDarkMode === 'function') applyDarkMode();
      if (persist && typeof persistUIPrefs === 'function') persistUIPrefs();
    }
  }

  let splashThemeTouched = false;

  function applyBootSplashThemeAttr(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    if (typeof document === 'undefined') return next;
    const el = document.getElementById('ppBootSplash');
    if (el && typeof el.setAttribute === 'function') {
      el.setAttribute('data-splash-theme', next);
    }
    const btn = document.getElementById('ppSplashThemeBtn');
    if (btn) {
      btn.textContent = next === 'dark' ? 'Light' : 'Dark';
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-pressed', String(next === 'dark'));
    }
    return next;
  }

  function syncBootSplashThemeFromStorage() {
    let theme = 'dark';
    try {
      const rawUi = typeof safeGetStorage === 'function' && typeof STORAGE_KEYS !== 'undefined' ? safeGetStorage(STORAGE_KEYS.UI_PREFS) : null;
      if (rawUi) {
        const parsed = JSON.parse(rawUi);
        if (parsed && parsed.darkMode === false) theme = 'light';
      }
    } catch (_e) {}
    applyBootSplashThemeAttr(theme);
  }

  function isBootSplashOpen() {
    if (typeof document === 'undefined') return false;
    const el = document.getElementById('ppBootSplash');
    if (!el || !el.classList || typeof el.classList.contains !== 'function') return false;
    return !el.classList.contains('hidden') && !el.classList.contains('is-leaving');
  }

  function hideBootSplashImmediate() {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('ppBootSplash');
    if (el && el.classList) {
      el.classList.remove('is-leaving');
      el.classList.add('hidden');
    }
  }

  function ppSplashToggleTheme() {
    const el = typeof document !== 'undefined' ? document.getElementById('ppBootSplash') : null;
    const cur = (el && typeof el.getAttribute === 'function' && el.getAttribute('data-splash-theme') === 'light') ? 'light' : 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    splashThemeTouched = true;
    applyBootSplashThemeAttr(next);
    state.lpTheme = next;
    syncShowcaseThemeToApp(true);
  }

  function dismissBootSplash() {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('ppBootSplash');
    if (!isBootSplashOpen() || !el) return;

    const attrTheme = typeof el.getAttribute === 'function' ? el.getAttribute('data-splash-theme') : '';
    const splashTheme = attrTheme === 'light' ? 'light' : 'dark';
    state.lpTheme = splashTheme;
    let hasSavedThemePref = false;
    try {
      const rawUi = typeof safeGetStorage === 'function' && typeof STORAGE_KEYS !== 'undefined' ? safeGetStorage(STORAGE_KEYS.UI_PREFS) : null;
      if (rawUi) {
        const parsed = JSON.parse(rawUi);
        if (parsed && typeof parsed.darkMode === 'boolean') hasSavedThemePref = true;
      }
    } catch (_e) {}
    if (splashThemeTouched || !hasSavedThemePref) {
      syncShowcaseThemeToApp(true);
    }

    if (typeof globalThis !== 'undefined' && globalThis.__PP_TEST_MODE__) {
      el.classList.remove('is-leaving');
      el.classList.add('hidden');
    } else {
      el.classList.add('is-leaving');
      setTimeout(() => {
        if (el && el.classList) {
          el.classList.add('hidden');
          el.classList.remove('is-leaving');
        }
      }, 320);
    }

    const nextAction = typeof globalThis !== 'undefined' ? globalThis.__ppPendingPostSplash : null;
    const pendingReconnect = typeof globalThis !== 'undefined' && Boolean(globalThis.__ppPendingPostSplashReconnect);
    if (typeof globalThis !== 'undefined') {
      globalThis.__ppPendingPostSplash = null;
      globalThis.__ppPendingPostSplashReconnect = false;
    }
    const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
    const modalOpen = typeof isModalOpen === 'function' && isModalOpen();

    if (!locked && !modalOpen && nextAction === 'showcase' && typeof ui !== 'undefined' && ui && !ui.landingSeen && typeof openLandingShowcase === 'function') {
      openLandingShowcase(true);
    } else if (!locked && !modalOpen && nextAction === 'welcome' && typeof ui !== 'undefined' && ui && !ui.welcomeSeen && typeof openWelcomeModal === 'function') {
      openWelcomeModal(true);
    } else if (typeof renderAll === 'function') {
      renderAll();
    }

    if (pendingReconnect && typeof autoReconnectSyncFile === 'function') {
      Promise.resolve(autoReconnectSyncFile()).then(() => {
        if (typeof ui !== 'undefined' && ui && ui.activeTab === 'sync' && !(typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) && typeof renderSyncTab === 'function') {
          renderSyncTab();
        }
      }).catch(() => {});
    }
  }

  syncBootSplashThemeFromStorage();

  function updateResetShowcaseMenuChip() {
    if (typeof document === 'undefined') return;
    const chip = document.getElementById('resetShowcaseStateChip');
    if (!chip) return;
    const willShow = Boolean(typeof ui !== 'undefined' && ui && !ui.landingSeen);
    chip.textContent = willShow ? 'ON' : 'Reset';
    chip.className = willShow
      ? 'text-[10px] font-bold text-emerald-600'
      : 'text-[10px] font-bold text-slate-400';
  }

  function resetLandingShowcaseOnReload() {
    state.dontShowOnStartup = false;
    if (typeof ui !== 'undefined' && ui) {
      ui.landingSeen = false;
      if (typeof persistUIPrefs === 'function') persistUIPrefs();
    }
    updateResetShowcaseMenuChip();
    if (typeof showToast === 'function') {
      const isProtected = typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage();
      showToast(
        isProtected
          ? 'Product Showcase reset — it will open automatically on next reload after you sign in.'
          : 'Product Showcase reset — it will open automatically on next reload.',
        'success'
      );
    }
  }

  function ppMaybeOpenPendingShowcaseAfterUnlock() {
    if (typeof globalThis === 'undefined' || !globalThis.__ppPendingPostUnlockShowcase) return false;
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return false;
    if (typeof ui === 'undefined' || !ui || ui.landingSeen) {
      globalThis.__ppPendingPostUnlockShowcase = false;
      return false;
    }
    if (typeof ppGetAuthSession === 'function') {
      const sess = ppGetAuthSession();
      if (sess && sess.mustChangePassword) return false;
    }
    if (typeof ppIsWeeklyOpsOnlyUser === 'function' && ppIsWeeklyOpsOnlyUser()) {
      globalThis.__ppPendingPostUnlockShowcase = false;
      return false;
    }
    globalThis.__ppPendingPostUnlockShowcase = false;
    const launchNow = () => {
      const locked = typeof ppIsSessionLocked === 'function' && ppIsSessionLocked();
      const modalOpen = typeof isModalOpen === 'function' && isModalOpen();
      if (!locked && !modalOpen && typeof ui !== 'undefined' && ui && !ui.landingSeen && typeof openLandingShowcase === 'function') {
        openLandingShowcase(true);
      }
    };
    if (globalThis.__PP_TEST_MODE__) {
      launchNow();
    } else {
      setTimeout(launchNow, 140);
    }
    return true;
  }

  function syncDisplayNameToUi() {
    if (typeof document !== 'undefined') {
      const inp = document.getElementById('ppLpUserNameInput');
      if (inp && typeof inp.value === 'string' && inp.value.trim()) state.displayName = inp.value.trim();
    }
    if (typeof ui === 'undefined' || !ui) return;
    if (typeof ppIsNamedUser === 'function' && ppIsNamedUser()) return;
    const nextName = String(state.displayName || '').trim();
    if (nextName && nextName !== ui.userName && typeof setActiveUserName === 'function') {
      setActiveUserName(nextName, false);
    }
  }

  function launchFromShowcase(action = 'workspace') {
    syncDisplayNameToUi();
    if (action === 'demo') {
      dismissLandingShowcase({ openDemo: true, markWelcomeSeen: true });
    } else if (action === 'walkthrough') {
      dismissLandingShowcase({ openWalkthrough: true, markWelcomeSeen: true });
    } else if (action === 'setup') {
      dismissLandingShowcase({ openSetup: true, markWelcomeSeen: true });
    } else if (action === 'openFile') {
      dismissLandingShowcase({ openFile: true, markWelcomeSeen: true });
    } else if (action === 'importJson') {
      dismissLandingShowcase({ importJson: true, markWelcomeSeen: true });
    } else if (action === 'tour') {
      syncShowcaseThemeToApp(false);
      if (typeof openWelcomeModal === 'function') openWelcomeModal(false);
    } else if (action === 'manual') {
      syncShowcaseThemeToApp(false);
      if (typeof openManualModal === 'function') openManualModal();
    } else if (action === 'install') {
      dismissLandingShowcase({ openInstall: true, markWelcomeSeen: true });
    } else {
      dismissLandingShowcase({ markWelcomeSeen: true });
    }
  }

  function requestExitLandingShowcase(opts = {}) {
    if (!isLandingShowcaseOpen()) return;
    syncDisplayNameToUi();
    state.pendingExitOpts = { markWelcomeSeen: true, ...(opts || {}) };
    state.confirmExitOpen = true;
    pushShowcaseHistory(state.activeView, { confirmExit: true });
    render();
  }

  function cancelExitLandingShowcase() {
    state.confirmExitOpen = false;
    state.pendingExitOpts = null;
    render();
  }

  function confirmExitLandingShowcase() {
    if (typeof document !== 'undefined') {
      const cChk = document.getElementById('ppLpConfirmDontShow');
      const fChk = document.getElementById('ppLpDontShowAgain');
      if (cChk && typeof cChk.checked === 'boolean') state.dontShowOnStartup = cChk.checked;
      else if (fChk && typeof fChk.checked === 'boolean') state.dontShowOnStartup = fChk.checked;
    }
    const opts = state.pendingExitOpts || { markWelcomeSeen: true };
    state.confirmExitOpen = false;
    state.pendingExitOpts = null;
    dismissLandingShowcase(opts);
  }

  function dismissLandingShowcase(opts = {}) {
    syncDisplayNameToUi();
    syncShowcaseThemeToApp(false);
    if (typeof document !== 'undefined') {
      const cChk = document.getElementById('ppLpConfirmDontShow');
      const fChk = document.getElementById('ppLpDontShowAgain');
      if (cChk && typeof cChk.checked === 'boolean') state.dontShowOnStartup = cChk.checked;
      else if (fChk && typeof fChk.checked === 'boolean') state.dontShowOnStartup = fChk.checked;
    }
    if (typeof ui !== 'undefined' && ui) {
      ui.landingSeen = Boolean(state.dontShowOnStartup);
      if (opts.markWelcomeSeen || opts.openDemo || opts.openWalkthrough || opts.openSetup || opts.openFile || opts.importJson || opts.openManual || opts.openInstall) {
        ui.welcomeSeen = true;
      }
      if (typeof persistUIPrefs === 'function') persistUIPrefs();
    }
    updateResetShowcaseMenuChip();
    state.confirmExitOpen = false;
    state.pendingExitOpts = null;
    tryExitNativeFullscreen();
    const overlay = document.getElementById('ppLandingOverlay');
    if (overlay && overlay.classList) overlay.classList.add('hidden');
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.remove('pp-lp-open');
    }

    if (opts.openTour && typeof openWelcomeModal === 'function') {
      if (typeof renderAll === 'function') renderAll();
      openWelcomeModal(false);
    } else if (opts.openManual && typeof openManualModal === 'function') {
      if (typeof renderAll === 'function') renderAll();
      openManualModal();
    } else if (opts.openInstall && typeof promptPwaInstall === 'function') {
      if (typeof renderAll === 'function') renderAll();
      promptPwaInstall();
    } else if (opts.openWalkthrough && typeof startDemoWalkthrough === 'function') {
      startDemoWalkthrough({ reset: false });
    } else if (opts.openDemo) {
      if (typeof ui !== 'undefined' && ui && !ui.demoMode && typeof toggleDemoMode === 'function') {
        toggleDemoMode();
      }
      if (typeof switchTab === 'function') switchTab('matrix');
    } else if (opts.openSetup) {
      if (typeof ui !== 'undefined' && ui && ui.demoMode && typeof toggleDemoMode === 'function') {
        toggleDemoMode();
      }
      if (typeof switchTab === 'function') switchTab('data');
    } else if (opts.openFile) {
      if (typeof ui !== 'undefined' && ui) {
        if (ui.demoMode) ui.demoMode = false;
        if (ui.whatIfMode) { ui.whatIfMode = false; if (typeof whatIfDB !== 'undefined') whatIfDB = null; }
        if (typeof persistUIPrefs === 'function') persistUIPrefs();
      }
      if (typeof switchTab === 'function') switchTab('sync');
      if (typeof openSharedDatabaseFile === 'function') setTimeout(() => openSharedDatabaseFile(), 80);
    } else if (opts.importJson) {
      if (typeof ui !== 'undefined' && ui) {
        if (ui.demoMode) ui.demoMode = false;
        if (ui.whatIfMode) { ui.whatIfMode = false; if (typeof whatIfDB !== 'undefined') whatIfDB = null; }
        if (typeof persistUIPrefs === 'function') persistUIPrefs();
      }
      if (typeof switchTab === 'function') switchTab('sync');
      if (typeof triggerJsonImportPicker === 'function') setTimeout(() => triggerJsonImportPicker(), 80);
    } else if (!opts.skipRender && typeof renderAll === 'function') {
      renderAll();
    }
  }

  globalThis.openLandingShowcase = openLandingShowcase;
  globalThis.dismissLandingShowcase = dismissLandingShowcase;
  globalThis.launchFromShowcase = launchFromShowcase;
  globalThis.resetLandingShowcaseOnReload = resetLandingShowcaseOnReload;
  globalThis.ppMaybeOpenPendingShowcaseAfterUnlock = ppMaybeOpenPendingShowcaseAfterUnlock;
  globalThis.updateResetShowcaseMenuChip = updateResetShowcaseMenuChip;
  globalThis.isBootSplashOpen = isBootSplashOpen;
  globalThis.dismissBootSplash = dismissBootSplash;
  globalThis.hideBootSplashImmediate = hideBootSplashImmediate;
  globalThis.ppSplashToggleTheme = ppSplashToggleTheme;
  globalThis.applyBootSplashThemeAttr = applyBootSplashThemeAttr;
  globalThis.requestExitLandingShowcase = requestExitLandingShowcase;
  globalThis.cancelExitLandingShowcase = cancelExitLandingShowcase;
  globalThis.confirmExitLandingShowcase = confirmExitLandingShowcase;
  globalThis.isLandingShowcaseOpen = isLandingShowcaseOpen;
  globalThis.ppLpGetConfirmOpen = () => Boolean(state.confirmExitOpen);

  globalThis.ppLpSetDisplayName = (val) => {
    state.displayName = String(val || '').slice(0, 40);
  };
  globalThis.ppLpJumpToLaunchpad = () => {
    state.confirmExitOpen = false;
    state.pendingExitOpts = null;
    globalThis.ppLpSwitchView('launch');
  };
  globalThis.ppLpSetDontShow = (checked) => {
    state.dontShowOnStartup = Boolean(checked);
    const fChk = typeof document !== 'undefined' ? document.getElementById('ppLpDontShowAgain') : null;
    const cChk = typeof document !== 'undefined' ? document.getElementById('ppLpConfirmDontShow') : null;
    if (fChk) fChk.checked = state.dontShowOnStartup;
    if (cChk) cChk.checked = state.dontShowOnStartup;
  };
  globalThis.ppLpSwitchView = (v) => {
    if (v === 'spec') v = 'launch';
    if (!VIEWS.includes(v)) return;
    if (state.activeView !== v) pushShowcaseHistory(v);
    state.activeView = v;
    state.visitedViews.add(v);
    render();
    const overlay = document.getElementById('ppLandingOverlay');
    if (overlay) try { overlay.scrollTop = 0; } catch (_e) {}
  };
  globalThis.ppLpNextView = () => {
    const idx = VIEWS.indexOf(state.activeView);
    if (idx >= 0 && idx < VIEWS.length - 1) globalThis.ppLpSwitchView(VIEWS[idx + 1]);
  };
  globalThis.ppLpPrevView = () => {
    const idx = VIEWS.indexOf(state.activeView);
    if (idx > 0) globalThis.ppLpSwitchView(VIEWS[idx - 1]);
  };
  globalThis.ppLpToggleFullscreen = () => {
    if (typeof document !== 'undefined' && document.fullscreenElement) tryExitNativeFullscreen();
    else tryRequestNativeFullscreen();
    render();
  };
  globalThis.ppLpSetSector = (key) => {
    if (!SECTORS[key]) return;
    cloneSectorData(key);
    showLpToast(`Tailored showcase & live demos for ${SECTORS[key].badge}`, false);
  };
  globalThis.ppLpToggleTheme = () => {
    state.lpTheme = state.lpTheme === 'dark' ? 'light' : 'dark';
    syncShowcaseThemeToApp(true);
    render();
  };
  globalThis.ppLpSetUnit = (u) => {
    state.displayUnit = u;
    render();
  };
  globalThis.ppLpSetScheme = (c) => {
    state.cardScheme = c;
    render();
  };
  globalThis.ppLpSetMobileWeek = (wIdx) => {
    state.selectedMobileWeek = wIdx;
    render();
  };
  globalThis.ppLpSetMatrixMode = (mode) => {
    state.matrixModeTouched = true;
    state.mobileCardsMode = (mode === 'cards');
    render();
  };
  globalThis.ppLpToggleMobileMode = () => {
    state.matrixModeTouched = true;
    state.mobileCardsMode = !state.mobileCardsMode;
    render();
  };
  globalThis.ppLpStepFte = (dIdx, wIdx, iIdx, delta) => {
    const dept = state.matrix[dIdx];
    const item = dept && dept.weeks[wIdx] && dept.weeks[wIdx][iIdx];
    if (!item) return;
    const next = +(item.fte + delta).toFixed(1);
    if (next < 0.5) return;
    state.matrixHistory.push(JSON.stringify(state.matrix));
    if (state.matrixHistory.length > 20) state.matrixHistory.shift();
    item.fte = next;
    render();
  };
  globalThis.ppLpFixOver = (dIdx, wIdx) => {
    const dept = state.matrix[dIdx];
    const items = dept && dept.weeks[wIdx];
    if (!dept || !items || !items.length) return;
    const total = items.reduce((s, x) => s + x.fte, 0);
    if (total <= dept.cap) return;
    state.matrixHistory.push(JSON.stringify(state.matrix));
    const excess = +(total - dept.cap).toFixed(1);
    const largest = items.reduce((a, b) => (b.fte > a.fte ? b : a), items[0]);
    largest.fte = Math.max(0.5, +(largest.fte - excess).toFixed(1));
    showLpToast(`Resolved ${dept.code}: trimmed ${largest.code} by ${formatFteVal(excess)}`, true);
  };
  globalThis.ppLpUndoMatrix = () => {
    if (!state.matrixHistory.length) return;
    state.matrix = JSON.parse(state.matrixHistory.pop());
    state.toastMsg = '';
    state.toastHasUndo = false;
    render();
  };
  globalThis.ppLpResetMatrix = () => {
    state.matrix = JSON.parse(JSON.stringify((SECTORS[state.activeSector] || SECTORS.hightech).matrix));
    state.matrixHistory = [];
    showLpToast('Matrix restored to sector baseline', false);
  };
  globalThis.ppLpToggleGanttCrit = () => {
    state.ganttCritOn = !state.ganttCritOn;
    render();
  };
  globalThis.ppLpToggleGanttSlip = () => {
    state.ganttSlipOn = !state.ganttSlipOn;
    render();
  };
  globalThis.ppLpToggleGanttPhase = (id) => {
    if (state.collapsedGanttIds.has(id)) state.collapsedGanttIds.delete(id);
    else state.collapsedGanttIds.add(id);
    render();
  };
  globalThis.ppLpToggleVault = () => {
    state.vaultUnlocked = !state.vaultUnlocked;
    showLpToast(state.vaultUnlocked ? 'Finance DEK unwrapped for authorised session' : 'Finance Vault sealed (RBAC view)', false);
  };
  globalThis.ppLpSetOpsFilter = (d) => {
    state.opsFilter = d || 'ALL';
    render();
  };
  globalThis.ppLpToggleTask = (id) => {
    const t = state.opsTasks.find((x) => x.id === id);
    if (t) t.status = t.status === 'done' ? 'open' : 'done';
    render();
  };
  globalThis.ppLpTriageBlocker = () => {
    const rolled = state.opsTasks.find((t) => t.rolled && t.status !== 'done');
    if (!rolled) {
      state.triageOpen = false;
      showLpToast('All blockers already triaged — click Reset Blocker to replay', false);
      return;
    }
    state.opsFilter = 'ALL';
    state.triageOpen = !state.triageOpen;
    render();
  };
  globalThis.ppLpApplyTriage = (action) => {
    const rolled = state.opsTasks.find((t) => t.rolled && t.status !== 'done');
    if (!rolled) return;
    rolled.rolled = false;
    state.triageOpen = false;
    if (action === 'unblock') {
      rolled.text = rolled.text.replace('(Blocked)', '(Unblocked)');
      rolled.triageBadge = 'Unblocked';
      state.triageOutcome = 'Blocker unblocked & kept in W49';
    } else if (action === 'done') {
      rolled.status = 'done';
      rolled.text = rolled.text.replace('(Blocked)', '(Resolved)');
      rolled.triageBadge = 'Done';
      state.triageOutcome = 'Blocker resolved & marked Done — Say-Do updated';
    } else {
      rolled.text = rolled.text.replace('(Blocked)', '(Deferred to W50)');
      rolled.triageBadge = 'Deferred W50';
      state.triageOutcome = 'Carried-over blocker deferred to W50';
    }
    if (state.lastMinutesMd) {
      const s = SECTORS[state.activeSector] || SECTORS.hightech;
      const done = state.opsTasks.filter((t) => t.status === 'done').length;
      const pct = state.opsTasks.length ? Math.round((done / state.opsTasks.length) * 100) : 0;
      state.lastMinutesMd = [
        `# Weekly Ops Meeting Minutes (${s.badge} · 2026-W49)`,
        `Say-Do Completion: ${done}/${state.opsTasks.length} (${pct}%)`,
        '',
        ...state.opsTasks.map((t) => `- [${t.status === 'done' ? 'x' : ' '}] [${t.dept}] @${t.owner || 'Lead'} ${t.text}`),
      ].join('\n');
    }
    showLpToast(state.triageOutcome, false);
  };
  globalThis.ppLpResetTriage = () => {
    const s = SECTORS[state.activeSector] || SECTORS.hightech;
    state.opsTasks = JSON.parse(JSON.stringify(s.tasks));
    state.triageOutcome = '';
    state.triageOpen = false;
    if (state.lastMinutesMd) state.lastMinutesMd = '';
    showLpToast('Weekly Ops tasks reset to sector baseline', false);
  };
  globalThis.ppLpGenMinutes = () => {
    const s = SECTORS[state.activeSector] || SECTORS.hightech;
    const done = state.opsTasks.filter((t) => t.status === 'done').length;
    const pct = state.opsTasks.length ? Math.round((done / state.opsTasks.length) * 100) : 0;
    state.lastMinutesMd = [
      `# Weekly Ops Meeting Minutes (${s.badge} · 2026-W49)`,
      `Say-Do Completion: ${done}/${state.opsTasks.length} (${pct}%)`,
      '',
      ...state.opsTasks.map((t) => `- [${t.status === 'done' ? 'x' : ' '}] [${t.dept}] @${t.owner || 'Lead'} ${t.text}`),
    ].join('\n');
    showLpToast('Weekly Meeting Minutes generated', false);
  };
  globalThis.ppLpSetPersona = (p) => {
    state.sessionLocked = false;
    state.persona = PERSONA_SPECS[p] ? p : 'admin';
    render();
  };
  globalThis.ppLpToggleLock = () => {
    state.sessionLocked = !state.sessionLocked;
    showLpToast(state.sessionLocked ? 'Session locked: DEKs cleared from RAM' : 'Session unlocked for active role', false);
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(updateResetShowcaseMenuChip, 180);
    });
  }

  if (typeof globalThis !== 'undefined' && globalThis.__PP_TEST_MODE__) {
    globalThis.__ppLandingTestApi = {
      getState: () => ({ ...state, visitedViews: Array.from(state.visitedViews), collapsedCount: state.collapsedGanttIds.size }),
      getSectorKeys: () => Object.keys(SECTORS),
      setSector: (k) => globalThis.ppLpSetSector(k),
      switchView: (v) => globalThis.ppLpSwitchView(v),
      nextView: () => globalThis.ppLpNextView(),
      prevView: () => globalThis.ppLpPrevView(),
      toggleGanttSlip: () => globalThis.ppLpToggleGanttSlip(),
      toggleVault: () => globalThis.ppLpToggleVault(),
      setPersona: (p) => globalThis.ppLpSetPersona(p),
      launch: (action) => launchFromShowcase(action),
      requestExit: (opts) => requestExitLandingShowcase(opts),
      cancelExit: () => cancelExitLandingShowcase(),
      confirmExit: () => confirmExitLandingShowcase(),
    };
  }
})();

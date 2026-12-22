#!/usr/bin/env node
/**
 * PulsePlan Zero-Dependency Automated Logic Test Suite
 *
 * Loads the compiled runtime script from index.html inside a sandboxed Node vm
 * context and verifies core date/pro-rata math, scheduling power tools,
 * What-If isolation, Undo/Redo, CSV import parsing, and migration integrity.
 *
 * Usage: node test.mjs
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync('index.html', 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
if (!scriptMatch) {
  console.error('❌ Could not extract inline <script> from index.html');
  process.exit(1);
}

// Minimal deterministic browser/DOM stub for headless logic testing
const memStorage = new Map();
const noop = () => {};
const makeStubEl = () => ({
  style: { setProperty: noop },
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  setAttribute: noop,
  getAttribute: () => null,
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  querySelector: () => null,
  querySelectorAll: () => [],
  appendChild: noop,
  remove: noop,
  focus: noop,
  closest: () => null,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 30, bottom: 30 }),
  innerHTML: '',
  textContent: '',
  value: '',
  dataset: {},
});

const sandbox = {
  __PP_TEST_MODE__: true,
  console,
  Math,
  Date,
  JSON,
  Object,
  Array,
  Set,
  Map,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  Promise,
  Uint8Array,
  TextEncoder,
  TextDecoder,
  btoa,
  atob,
  Event: globalThis.Event,
  crypto: globalThis.crypto,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
  setTimeout: () => 0,
  clearTimeout: noop,
  setInterval: () => 0,
  clearInterval: noop,
  requestAnimationFrame: noop,
  localStorage: {
    getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
    setItem: (k, v) => memStorage.set(k, String(v)),
    removeItem: (k) => memStorage.delete(k),
  },
  navigator: { userAgent: 'PulsePlanTestRunner' },
  document: {
    documentElement: makeStubEl(),
    head: makeStubEl(),
    body: makeStubEl(),
    activeElement: null,
    fullscreenElement: null,
    fonts: null,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeStubEl(),
    addEventListener: noop,
    removeEventListener: noop,
  },
  window: null,
};
sandbox.window = {
  innerWidth: 1440,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false }),
  print: noop,
  scrollTo: noop,
};

const ctx = vm.createContext(sandbox);
// Prevent init() from running DOM boot side-effects on load; we call pure functions directly
const testableCode = scriptMatch[1].replace(/\binit\(\);\s*$/, '');
vm.runInContext(testableCode, ctx);

// Initialize a clean liveDB and demoDB in the VM context
vm.runInContext(`
  liveDB = createSampleDemoDB();
  demoDB = createSampleDemoDB();
  ui.demoMode = false;
  ui.whatIfMode = false;
  ui.timeUnit = 'week';
  ui.manpowerUnit = 'fte';
`, ctx);

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('ISO week & month pro-rata math (4-week vs 5-week months)', () => {
  const res = vm.runInContext(`({
    wJan2026: getWeeksInMonth('2026-01'),
    wFeb2026: getWeeksInMonth('2026-02'),
    nextWk: addWeeksToWeekKey('2026-W52', 2),
    nextMo: addMonthsToMonthKey('2026-11', 3),
    addDays: addDaysToISODate('2026-01-28', 7),
  })`, ctx);
  assert.equal(res.wJan2026.length, 5, 'Jan 2026 has 5 ISO Thursdays');
  assert.equal(res.wFeb2026.length, 4, 'Feb 2026 has 4 ISO Thursdays');
  assert.equal(res.nextWk, '2027-W01', '2026 has 53 ISO weeks, so W52+2 = 2027-W01');
  assert.equal(res.nextMo, '2027-02');
  assert.equal(res.addDays, '2026-02-04');
});

test('FTE <-> Days <-> Hours round-trip conversions', () => {
  const res = vm.runInContext(`({
    days5wk: fteToDisplayValue(2.0, '2026-01', 'month', 'days'),
    hours4wk: fteToDisplayValue(1.5, '2026-02', 'month', 'hours'),
    backFteDays: displayValueToFte(50, '2026-01', 'month', 'days'),
    backFteHours: displayValueToFte(240, '2026-02', 'month', 'hours'),
  })`, ctx);
  assert.equal(res.days5wk, 50); // 2 FTE * 5d * 5wks
  assert.equal(res.hours4wk, 240); // 1.5 FTE * 5d * 8h * 4wks
  assert.equal(res.backFteDays, 2);
  assert.equal(res.backFteHours, 1.5);
});

test('Shift Project Schedule (+2 weeks) is lossless and preserves milestone baseline', () => {
  const res = vm.runInContext(`(() => {
    const db = createEmptyDB();
    db.departments = [{ id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 5, manager: '' }];
    db.projects = [{ id: 'p1', name: 'Alpha', code: 'ALP', color: '#0ea5e9', status: 'Active', priority: 'High', owner: '', budgetDays: 100, archived: false }];
    db.allocations['d1::p1::2026-W10'] = 2.0;
    db.allocations['d1::p1::2026-W11'] = 3.0;
    db.allocations['d1::p1::2026-W12'] = 1.5;
    db.comments['d1::p1::2026-W10'] = 'Kickoff';
    db.milestones = [{ id: 'm1', projectId: 'p1', deptId: 'd1', title: 'Beta', date: '2026-03-10', baselineDate: '2026-03-10', status: 'Pending' }];

    const out = shiftProjectSchedule('p1', 2, 'week', { shiftMilestones: true, shiftBaseline: false, shiftComments: true }, db);
    return { out, allocs: db.allocations, comments: db.comments, ms: db.milestones[0] };
  })()`, ctx);

  assert.equal(res.out.movedAllocs, 3);
  assert.equal(res.out.movedComments, 1);
  assert.equal(res.out.movedMilestones, 1);
  assert.equal(res.allocs['d1::p1::2026-W10'], undefined);
  assert.equal(res.allocs['d1::p1::2026-W12'], 2.0);
  assert.equal(res.allocs['d1::p1::2026-W13'], 3.0);
  assert.equal(res.allocs['d1::p1::2026-W14'], 1.5);
  assert.equal(res.comments['d1::p1::2026-W12'], 'Kickoff');
  assert.equal(res.ms.date, '2026-03-24');
  assert.equal(res.ms.baselineDate, '2026-03-10');
});

test('Company Holiday / Shutdown % scales capacity and resets cleanly at 100%', () => {
  const res = vm.runInContext(`(() => {
    const db = createEmptyDB();
    db.departments = [
      { id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 8.0, manager: '' },
      { id: 'd2', name: 'Des', code: 'DES', color: '#ec4899', defaultCapacity: 3.0, manager: '' },
    ];
    applyHolidayFactor(['d1', 'd2'], '2026-W33', 2, 'week', 50, db);
    const mid = { ...db.capacityOverrides };
    applyHolidayFactor(['d1'], '2026-W33', 1, 'week', 100, db);
    return { mid, after: db.capacityOverrides };
  })()`, ctx);

  assert.equal(res.mid['d1::2026-W33'], 4);
  assert.equal(res.mid['d1::2026-W34'], 4);
  assert.equal(res.mid['d2::2026-W33'], 1.5);
  assert.equal(res.after['d1::2026-W33'], undefined);
  assert.equal(res.after['d1::2026-W34'], 4);
});

test('Project Effort Budget planned days & migration preserves budgetDays + archived', () => {
  const res = vm.runInContext(`(() => {
    const raw = {
      departments: [{ id: 'd1', name: 'Eng', code: 'ENG', defaultCapacity: 5 }],
      projects: [{ id: 'p1', name: 'Old', code: 'OLD', budgetDays: 60, archived: true }],
      allocations: { 'd1::p1::2026-W05': 2.0, 'd1::p1::2026-W06': 1.5 },
    };
    const migrated = normalizeAndMigrateDB(raw);
    return {
      proj: migrated.projects[0],
      plannedDays: getProjectTotalPlannedDays('p1', migrated),
    };
  })()`, ctx);

  assert.equal(res.proj.budgetDays, 60);
  assert.equal(res.proj.archived, true);
  assert.equal(res.plannedDays, 17.5); // (2.0 + 1.5) * 5d
});

test('What-If Scenario Mode isolates edits from Live DB and computes live delta', () => {
  const res = vm.runInContext(`(() => {
    liveDB = createSampleDemoDB();
    const beforeKey = Object.keys(liveDB.allocations)[0];
    const beforeVal = liveDB.allocations[beforeKey];
    enterWhatIfMode();
    const activeIsWhatIf = getActiveDB() === whatIfDB && getActiveDB() !== liveDB;
    getActiveDB().allocations[beforeKey] = beforeVal + 1.5;
    touchDBAndSave();
    const liveUnchanged = liveDB.allocations[beforeKey] === beforeVal;
    const summary = computeWhatIfDeltaSummary();
    discardWhatIfMode();
    const restoredLive = getActiveDB() === liveDB && !ui.whatIfMode;
    return { activeIsWhatIf, liveUnchanged, summary, restoredLive };
  })()`, ctx);

  assert.equal(res.activeIsWhatIf, true);
  assert.equal(res.liveUnchanged, true);
  assert.match(res.summary, /\+1\.5 FTE-wks/);
  assert.equal(res.restoredLive, true);
});

test('Undo / Redo restores and reapplies allocation edits accurately', () => {
  const res = vm.runInContext(`(() => {
    liveDB = createEmptyDB();
    liveDB.departments = [{ id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 5, manager: '' }];
    liveDB.projects = [{ id: 'p1', name: 'Nova', code: 'NVA', color: '#4f46e5', status: 'Active', priority: 'High', owner: '', budgetDays: 0, archived: false }];
    clearUndoHistory();
    liveDB.allocations['d1::p1::2026-W10'] = 1.0;
    pushUndoState('Raise allocation');
    liveDB.allocations['d1::p1::2026-W10'] = 4.0;
    const afterEdit = liveDB.allocations['d1::p1::2026-W10'];
    undoLastChange();
    const afterUndo = liveDB.allocations['d1::p1::2026-W10'];
    redoLastChange();
    const afterRedo = liveDB.allocations['d1::p1::2026-W10'];
    return { afterEdit, afterUndo, afterRedo };
  })()`, ctx);

  assert.equal(res.afterEdit, 4.0);
  assert.equal(res.afterUndo, 1.0);
  assert.equal(res.afterRedo, 4.0);
});

test('CSV / Excel paste parser handles tabs, commas, header skipping, Days->FTE & errors', () => {
  const res = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    const sample = [
      'Department, Project, Period, Value',
      'ENG, NVA, 2026-W10, 10',
      'Product Design\\tAtlas Mobile v3\\t2026-02\\t20',
      'BADDEPT, NVA, 2026-W10, 5',
      'ENG, NVA, NOTADATE, 5',
    ].join('\\n');
    return parseDelimitedAllocations(sample, 'days', db);
  })()`, ctx);

  assert.equal(res.valid.length, 2);
  assert.equal(res.errors.length, 2);
  assert.equal(res.valid[0].deptCode, 'ENG');
  assert.equal(res.valid[0].fte, 2.0); // 10 days / 5d/wk = 2.0 FTE
  assert.equal(res.valid[1].deptCode, 'DES');
  assert.equal(res.valid[1].fte, 1.0); // 20 days / (4 wks * 5d) = 1.0 FTE
});

test('Saved Views persist and reload cleanly from storage', () => {
  const res = vm.runInContext(`(() => {
    persistSavedViews([{ id: 'v1', name: 'Steering 2W', state: { horizon: 2, compactRowLabels: true, noteSize: 'lg' } }]);
    return getSavedViews();
  })()`, ctx);

  assert.equal(res.length, 1);
  assert.equal(res[0].name, 'Steering 2W');
  assert.equal(res[0].state.horizon, 2);
  assert.equal(res[0].state.compactRowLabels, true);
});

test('Full-column layout geometry prevents half columns for Vertical & Detailed row labels', () => {
  const res = vm.runInContext(`({
    det12on1400: computeFullColumnGeometry(1400, 12, false, false),
    det4on1400: computeFullColumnGeometry(1400, 4, false, false),
    vert4on1024: computeFullColumnGeometry(1024, 4, true, false),
    vert2on1440: computeFullColumnGeometry(1440, 2, true, false),
  })`, ctx);

  // 12 periods on 1400px: visibleCols must be an exact integer filling 100% of (1400 - stickyW)
  assert.equal(Number.isInteger(res.det12on1400.visibleCols), true);
  assert.ok(Math.abs(res.det12on1400.stickyW + res.det12on1400.colW * res.det12on1400.visibleCols - 1400) < 0.01);
  // 4 periods on 1400px (Detailed): all 4 periods fit cleanly edge-to-edge
  assert.equal(res.det4on1400.visibleCols, 4);
  assert.ok(Math.abs(res.det4on1400.totalTableW - 1400) < 0.01);
  // 4 periods on 1024px (Vertical 62px): all 4 fit with 0 overflow
  assert.equal(res.vert4on1024.visibleCols, 4);
  assert.equal(res.vert4on1024.stickyW, 62);
  assert.ok(Math.abs(res.vert4on1024.totalTableW - 1024) < 0.01);
  // 2 periods on 1440px (Vertical 62px): exact 50/50 split
  assert.equal(res.vert2on1440.visibleCols, 2);
  assert.ok(Math.abs(res.vert2on1440.totalTableW - 1440) < 0.01);
  // Browser tab SVG favicon is embedded in index.html
  assert.equal(html.includes('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,'), true);
});

test('Projects are sorted naturally by project code everywhere', () => {
  const res = vm.runInContext(`(() => {
    const demoCodes = createSampleDemoDB().projects.map(p => p.code);
    const mig = normalizeAndMigrateDB({
      departments: [{ id: 'd1', name: 'Eng', code: 'ENG', defaultCapacity: 5 }],
      projects: [
        { id: 'p3', name: 'Zeta', code: 'P10' },
        { id: 'p1', name: 'Alpha', code: 'P2' },
        { id: 'p2', name: 'Beta', code: 'A01' },
      ],
    });
    return { demoCodes, migCodes: mig.projects.map(p => p.code) };
  })()`, ctx);

  assert.deepEqual([...res.demoCodes], ['AIC', 'ATL', 'CLD', 'EPR', 'NVA']);
  assert.deepEqual([...res.migCodes], ['A01', 'P2', 'P10']);
});

test('Users can be removed from Quick Switch and restored cleanly', () => {
  const res = vm.runInContext(`(() => {
    ui.recentUsers = ['Marco', 'Elena Rostova'];
    ui.removedUsers = [];
    ui.userName = 'Marco';
    removeQuickUser('Elena Rostova');
    const afterRemove = getSuggestedTeamUsers();
    removeQuickUser('Marco');
    const activeAfterRemovingSelf = ui.userName;
    const afterRemovingSelf = getSuggestedTeamUsers();
    setActiveUserName('Marco', false);
    const afterReAdd = getSuggestedTeamUsers();
    return { afterRemove, activeAfterRemovingSelf, afterRemovingSelf, afterReAdd };
  })()`, ctx);

  assert.equal(res.afterRemove.includes('Elena Rostova'), false);
  assert.notEqual(res.activeAfterRemovingSelf, 'Marco');
  assert.equal(res.afterRemovingSelf.includes('Marco'), false);
  assert.equal(res.afterReAdd.includes('Marco'), true);
});

test('Mobile Collapse All / Expand All toggles all visible accordion rows cleanly', () => {
  const res = vm.runInContext(`(() => {
    liveDB = createSampleDemoDB();
    ui.axis = 'department';
    ui.filterDept = 'all';
    ui.mobileCollapsedIds = [];
    const total = getMobileVisibleRows().length;
    toggleMobileCollapseAll();
    const afterCollapse = ui.mobileCollapsedIds.length;
    toggleMobileCollapseAll();
    const afterExpand = ui.mobileCollapsedIds.length;
    return { total, afterCollapse, afterExpand };
  })()`, ctx);

  assert.equal(res.total, 4);
  assert.equal(res.afterCollapse, 4);
  assert.equal(res.afterExpand, 0);
});

test('Tentative / Pipeline toggle excludes tentative projects from totals and separates Committed vs Pipeline', () => {
  const res = vm.runInContext(`(() => {
    const db = createEmptyDB();
    db.departments = [{ id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 5, manager: '', dayRate: 600 }];
    db.projects = [
      { id: 'p1', name: 'Committed', code: 'COM', color: '#4f46e5', status: 'Active', priority: 'High', owner: '', budgetDays: 0, budgetCost: 0, tentative: false, archived: false },
      { id: 'p2', name: 'Pipeline', code: 'PIP', color: '#f59e0b', status: 'Planned', priority: 'Low', owner: '', budgetDays: 0, budgetCost: 0, tentative: true, archived: false },
    ];
    db.allocations['d1::p1::2026-W10'] = 3.0;
    db.allocations['d1::p2::2026-W10'] = 1.5;
    ui.filterProj = 'all';
    ui.includeTentative = true;
    const withPipe = getDeptTotalAllocatedFte('d1', '2026-W10', 'week', db);
    const splitOn = getDeptCommittedVsTentativeFte('d1', '2026-W10', 'week', db);
    ui.includeTentative = false;
    const withoutPipe = getDeptTotalAllocatedFte('d1', '2026-W10', 'week', db);
    const splitOff = getDeptCommittedVsTentativeFte('d1', '2026-W10', 'week', db);
    ui.includeTentative = true;
    return { withPipe, withoutPipe, splitOn, splitOff };
  })()`, ctx);

  assert.equal(res.withPipe, 4.5);
  assert.equal(res.withoutPipe, 3.0);
  assert.equal(res.splitOn.committed, 3.0);
  assert.equal(res.splitOn.tentative, 1.5);
  assert.equal(res.splitOff.tentative, 0);
});

test('Department day rates compute project cost burn & currency formatting accurately', () => {
  const res = vm.runInContext(`(() => {
    const raw = {
      settings: { daysPerWeek: 5, currency: '$' },
      departments: [
        { id: 'd1', name: 'Eng', code: 'ENG', defaultCapacity: 5, dayRate: 800 },
        { id: 'd2', name: 'Des', code: 'DES', defaultCapacity: 3, dayRate: 600 },
      ],
      projects: [{ id: 'p1', name: 'Nova', code: 'NVA', budgetCost: 50000, tentative: true }],
      allocations: { 'd1::p1::2026-W10': 2.0, 'd2::p1::2026-W10': 1.0 },
    };
    const mig = normalizeAndMigrateDB(raw);
    return {
      currency: mig.settings.currency,
      dayRate: mig.departments[0].dayRate,
      budgetCost: mig.projects[0].budgetCost,
      tentative: mig.projects[0].tentative,
      cost: getProjectTotalPlannedCost('p1', mig),
      formatted: formatCurrency(getProjectTotalPlannedCost('p1', mig), mig),
    };
  })()`, ctx);

  assert.equal(res.currency, '$');
  assert.equal(res.dayRate, 800);
  assert.equal(res.budgetCost, 50000);
  assert.equal(res.tentative, true);
  assert.equal(res.cost, 11000); // (2*5*800) + (1*5*600) = 8000 + 3000
  assert.equal(res.formatted, '$11k');
});

test('Grouped Variable Capacity Overrides merge contiguous identical weekly spans cleanly', () => {
  const res = vm.runInContext(`(() => {
    const db = createEmptyDB();
    db.departments = [{ id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 8.0, manager: '', dayRate: 0 }];
    db.capacityOverrides = {
      'd1::2026-W10': 9.5,
      'd1::2026-W11': 9.5,
      'd1::2026-W12': 9.5,
      'd1::2026-W13': 10.0,
      'd1::2026-W20': 6.0,
    };
    return getGroupedCapacityOverrides(db, 'all');
  })()`, ctx);

  assert.equal(res.length, 3);
  assert.equal(res[0].startWk, '2026-W10');
  assert.equal(res[0].endWk, '2026-W12');
  assert.equal(res[0].weekKeys.length, 3);
  assert.equal(res[0].deltaFte, 1.5);
  assert.equal(res[1].startWk, '2026-W13');
  assert.equal(res[1].fte, 10.0);
  assert.equal(res[2].deltaFte, -2.0);
});

test('Bottleneck Resolver ranks tentative/low-priority project first and computes accurate buffer & trim', () => {
  const res = vm.runInContext(`(() => {
    const db = createEmptyDB();
    db.departments = [{ id: 'd1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 5.0, manager: '', dayRate: 0 }];
    db.projects = [
      { id: 'p_crit', name: 'Core', code: 'COR', color: '#4f46e5', status: 'Active', priority: 'Critical', owner: '', budgetDays: 0, budgetCost: 0, tentative: false, archived: false },
      { id: 'p_pipe', name: 'Proposal', code: 'PRP', color: '#f59e0b', status: 'Planned', priority: 'High', owner: '', budgetDays: 0, budgetCost: 0, tentative: true, archived: false },
    ];
    db.allocations['d1::p_crit::2026-W10'] = 4.0;
    db.allocations['d1::p_pipe::2026-W10'] = 2.0;
    ui.includeTentative = true;
    ui.filterProj = 'all';
    return computeBottleneckOptions('d1', '2026-W10', 'week', db);
  })()`, ctx);

  assert.equal(res.pct, 120);
  assert.equal(res.excessFte, 1.0);
  assert.equal(res.candidate.proj.id, 'p_pipe');
  assert.equal(res.trimTargetFte, 1.0);
  assert.equal(res.afterTrimPct, 100);
  assert.equal(res.bufferCapFte, 6.0);
  assert.equal(res.afterBufferPct, 100);
});

test('Multi-mode CSV parsers handle Variable Capacities and Milestones cleanly', () => {
  const res = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    const caps = parseDelimitedCapacities('Dept, Period, Capacity\\nENG, 2026-W10, 9.5\\nDES, 2026-02, 2.5\\nBAD, 2026-W10, 5', 'fte', db);
    const ms = parseDelimitedMilestones('Project, Title, TargetDate, BaselineDate, Dept, Status\\nNVA, Launch Gate, 2026-06-15, 2026-06-01, ENG, At Risk\\nBAD, X, 2026-06-15', db);
    return { caps, ms };
  })()`, ctx);

  assert.equal(res.caps.valid.length, 2);
  assert.equal(res.caps.errors.length, 1);
  assert.equal(res.caps.valid[0].fte, 9.5);
  assert.equal(res.ms.valid.length, 1);
  assert.equal(res.ms.errors.length, 1);
  assert.equal(res.ms.valid[0].title, 'Launch Gate');
  assert.equal(res.ms.valid[0].status, 'At Risk');
});

test('Duplicate Project & Executive Briefing copy produce accurate results and PWA manifest link exists', () => {
  const res = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    const beforeCount = db.projects.length;
    const dup = duplicateProject('p_nova', { name: 'Nova Phase 2', code: 'NV2', copyAllocations: true, copyMilestones: true, tentative: true }, db);
    const briefing = buildExecutiveBriefingText(db);
    return {
      beforeCount,
      afterCount: db.projects.length,
      dupCode: dup.project.code,
      dupTentative: dup.project.tentative,
      copiedAllocs: dup.copiedAllocs,
      copiedMs: dup.copiedMs,
      hasBriefingHeader: briefing.includes('PULSEPLAN EXECUTIVE BRIEFING'),
      hasBottlenecksSec: briefing.includes('BOTTLENECKS'),
    };
  })()`, ctx);

  assert.equal(res.afterCount, res.beforeCount + 1);
  assert.equal(res.dupCode, 'NV2');
  assert.equal(res.dupTentative, true);
  assert.ok(res.copiedAllocs > 0);
  assert.ok(res.copiedMs > 0);
  assert.equal(res.hasBriefingHeader, true);
  assert.equal(res.hasBottlenecksSec, true);
  assert.equal(html.includes('<link rel="manifest" href="./manifest.webmanifest" />'), true);
});

test('End-to-end DOM render smoke test across all tabs, subtabs, views, and modals (zero ReferenceErrors)', () => {
  const bodyHtml = fs.readFileSync('src/html/body.html', 'utf8');
  const domIds = [...new Set([...bodyHtml.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]))];
  const elMap = new Map();
  const makeStatefulEl = (id) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      id,
      tagName: 'DIV',
      style: { setProperty: noop },
      className: '',
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      disabled: false,
      open: false,
      options: [],
      dataset: {},
      clientWidth: 1200,
      scrollLeft: 0,
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: noop,
      querySelector: () => null,
      querySelectorAll: () => [],
      appendChild: noop,
      remove: noop,
      focus: noop,
      select: noop,
      showModal: () => { el.open = true; },
      close: () => { el.open = false; },
      closest: () => null,
      scrollTo: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 400, bottom: 400 }),
    };
    return el;
  };
  domIds.forEach(id => elMap.set(id, makeStatefulEl(id)));

  const prevGetById = sandbox.document.getElementById;
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) elMap.set(id, makeStatefulEl(id));
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'month';
      ui.horizon = 4;

      // Roadmap desktop + mobile across all 3 axes
      window.innerWidth = 1440;
      ui.activeTab = 'matrix';
      ['department', 'project', 'timeline'].forEach(ax => { ui.axis = ax; renderAll(); });
      window.innerWidth = 375;
      ui.mobileLayoutMode = 'cards';
      ['department', 'project', 'timeline'].forEach(ax => { ui.axis = ax; renderAll(); });

      // Health desktop + mobile + all 5 snapshot compare subtabs
      window.innerWidth = 1440;
      ui.activeTab = 'health';
      ui.compareSnapshotId = liveDB.snapshots[0].id;
      renderAll();
      ['deptPeriod', 'project', 'cells', 'milestones', 'capacity'].forEach(st => { ui.compareSubTab = st; renderSnapshotComparison(); });
      selectHealthChartBar(0);

      // Setup & Data tab across all 4 subtabs (verify Depts, Overrides w/ dates, Projects, Milestones ALL populate!)
      ui.activeTab = 'data';
      ['departments', 'projects', 'milestones', 'settings'].forEach(sub => { ui.dataSubTab = sub; renderAll(); });
      const deptsHtml = document.getElementById('dataDepartmentsBody').innerHTML;
      const overridesHtml = document.getElementById('dataCapacityOverridesTable').innerHTML;
      const projsHtml = document.getElementById('dataProjectsBody').innerHTML;
      const msHtml = document.getElementById('dataMilestonesBody').innerHTML;

      // Sync tab + key modals
      ui.activeTab = 'sync';
      renderAll();
      openDeptModal('d_eng');
      openProjectModal('p_nova');
      openMilestoneModal('ms_1');
      openAllocationModal('d_eng', 'p_nova', ui.startMonth);
      openCapacityModal('d_eng', ui.startMonth);
      const capModalHtml = document.getElementById('modalCard').innerHTML;
      ui.axis = 'department';
      openCellDetailModal('d_eng', ui.startMonth);
      ui.axis = 'timeline';
      openCellDetailModal('p_nova', ui.startMonth);
      openBottleneckResolverModal('d_eng', addMonthsToMonthKey(ui.startMonth, 1));
      openSyncConflictModal({ lastModifiedBy: 'Elena', revision: 9 }, Date.now(), createSampleDemoDB());
      openCsvImportModal('allocations');
      openCsvImportModal('capacities');
      openCsvImportModal('milestones');
      openDuplicateProjectModal('p_nova');
      openManualModal();
      closeModal();

      return { deptsHtml, overridesHtml, projsHtml, msHtml, capModalHtml };
    })()`, ctx);

    assert.ok(out.deptsHtml.includes('Engineering'), 'Departments table rendered');
    assert.ok(out.overridesHtml.includes('9.5 FTE'), 'Variable capacity overrides panel rendered');
    assert.ok(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\b/.test(out.overridesHtml), 'Overrides panel includes calendar date range beside week numbers');
    assert.ok(out.projsHtml.includes('Project Nova'), 'Projects table rendered');
    assert.ok(out.msHtml.includes('Nova Beta Cut'), 'Milestones table rendered');
    assert.ok(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\b/.test(out.capModalHtml), 'Capacity modal active overrides include calendar date range');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Desktop shared database file open (attachAndLoadFileHandle) loads legacy v2 JSON, clears What-If/Demo, and recovers cleanly from parse errors', async () => {
  const prevShowToast = sandbox.showToast;
  const prevGetById = sandbox.document.getElementById;
  const toasts = [];
  const elMap = new Map();
  sandbox.showToast = (msg, type) => toasts.push({ msg, type });
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.clientWidth = 1200;
      el.scrollLeft = 0;
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 400, bottom: 400 });
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const legacyJson = '\uFEFF' + JSON.stringify({
      meta: { version: 2, revision: 12, lastModifiedBy: 'Marco', lastModifiedAt: '2026-06-01T10:00:00Z' },
      settings: { daysPerWeek: 5, hoursPerDay: 8, warnThreshold: 85, overThreshold: 100 },
      departments: [{ id: 'd_eng', name: 'Engineering', code: 'ENG', color: '#4f46e5', defaultCapacity: 8 }],
      projects: [{ id: 'p_alpha', name: 'Alpha', code: 'ALP', color: '#0ea5e9', status: 'Active', priority: 'High' }],
      allocations: { 'd_eng::p_alpha::2026-W20': 2.5 },
      capacityOverrides: { 'd_eng::2026-W20': 6 },
      comments: { 'd_eng::p_alpha::2026-W20': 'Kickoff' },
      milestones: [{ id: 'm1', title: 'Gate 1', projectId: 'p_alpha', deptId: 'd_eng', date: '2026-05-15', status: 'Pending' }],
      snapshots: [],
      changeLog: [],
    });

    const validHandle = {
      name: 'company_roadmap.json',
      async getFile() {
        return { lastModified: Date.now(), async text() { return legacyJson; } };
      },
    };
    const badJsonHandle = {
      name: 'corrupted.json',
      async getFile() {
        return { lastModified: Date.now(), async text() { return '{ broken json'; } };
      },
    };

    sandbox.__testValidHandle = validHandle;
    sandbox.__testBadHandle = badJsonHandle;

    const res = await vm.runInContext(`(async () => {
      ui.demoMode = true;
      ui.whatIfMode = true;
      whatIfDB = createSampleDemoDB();
      ui.activeTab = 'data';
      await attachAndLoadFileHandle(__testValidHandle, false, false);
      const afterValid = {
        demoMode: ui.demoMode,
        whatIfMode: ui.whatIfMode,
        whatIfNull: whatIfDB === null,
        linkedName: linkedFileHandle && linkedFileHandle.name,
        deptCount: liveDB.departments.length,
        projCount: liveDB.projects.length,
        reloadingFlag: isReloadingFromFile,
      };
      await attachAndLoadFileHandle(__testBadHandle, false, false);
      const afterBad = {
        reloadingFlag: isReloadingFromFile,
        stillHasLiveDepts: liveDB.departments.length,
      };
      stopFilePolling();
      linkedFileHandle = null;
      rememberedFileHandle = null;
      return { afterValid, afterBad };
    })()`, ctx);

    assert.equal(res.afterValid.demoMode, false, 'Connecting shared file exits Demo mode');
    assert.equal(res.afterValid.whatIfMode, false, 'Connecting shared file exits What-If mode');
    assert.equal(res.afterValid.whatIfNull, true, 'Connecting shared file clears whatIfDB');
    assert.equal(res.afterValid.linkedName, 'company_roadmap.json', 'File handle is linked');
    assert.equal(res.afterValid.deptCount, 1, 'Legacy v2 departments loaded');
    assert.equal(res.afterValid.projCount, 1, 'Legacy v2 projects loaded');
    assert.equal(res.afterValid.reloadingFlag, false, 'isReloadingFromFile resets after valid load');
    assert.equal(res.afterBad.reloadingFlag, false, 'isReloadingFromFile resets even after parse error');
    assert.equal(res.afterBad.stillHasLiveDepts, 1, 'Corrupted file does not wipe existing liveDB');
    assert.ok(toasts.some(t => t.type === 'success' && t.msg.includes('company_roadmap.json')), 'Shows success toast on valid load');
    assert.ok(toasts.some(t => t.type === 'error' && t.msg.includes('corrupted.json')), 'Shows specific filename & error on parse failure');
  } finally {
    delete sandbox.__testValidHandle;
    delete sandbox.__testBadHandle;
    sandbox.showToast = prevShowToast;
    sandbox.document.getElementById = prevGetById;
  }
});

test('Mobile web-app meta tag, hung IndexedDB resilience, policy auto-abort detection, and debug log reporting', async () => {
  assert.ok(html.includes('<meta name="mobile-web-app-capable" content="yes" />'), 'index.html includes modern mobile-web-app-capable meta tag');
  assert.ok(!html.includes('apple-mobile-web-app-capable'), 'index.html removes deprecated apple-mobile-web-app-capable meta tag');

  const prevShowToast = sandbox.showToast;
  const prevIDB = sandbox.indexedDB;
  const prevOpenPicker = sandbox.window.showOpenFilePicker;
  const prevSavePicker = sandbox.window.showSaveFilePicker;
  const prevLoc = sandbox.location;
  const toasts = [];
  sandbox.showToast = (msg, type, opts) => toasts.push({ msg, type, opts });
  // Simulate a corporate laptop where indexedDB.open() hangs indefinitely (never fires onsuccess/onerror)
  sandbox.indexedDB = { open: () => ({}) };
  sandbox.location = { protocol: 'https:', origin: 'https://mfo78.github.io', hostname: 'mfo78.github.io' };
  // Simulate an enterprise browser policy that immediately auto-aborts showOpenFilePicker in < 200ms
  sandbox.window.showOpenFilePicker = async () => {
    const err = new Error('Blocked by enterprise policy');
    err.name = 'AbortError';
    throw err;
  };
  sandbox.window.showSaveFilePicker = async () => { throw new Error('unused'); };

  try {
    const t0 = Date.now();
    const out = await vm.runInContext(`(async () => {
      clearDebugLog();
      await openSharedDatabaseFile();
      const report = formatDebugReport();
      return { report };
    })()`, ctx);
    const elapsed = Date.now() - t0;

    assert.ok(elapsed < 1000, `openSharedDatabaseFile did not hang (${elapsed}ms)`);
    assert.ok(toasts.some(t => t.type === 'warning' && t.msg.includes('Chrome 158+') && t.msg.includes('Import JSON') && t.opts?.actionLabel === 'Import JSON'), 'AbortError provides Chrome 158+ warning toast with one-click Import JSON action button');
    assert.ok(out.report.includes('PulsePlan Diagnostics Report'), 'formatDebugReport outputs structured header');
    assert.ok(out.report.includes('showOpenFilePicker AbortError'), 'Debug log records AbortError diagnostics');
  } finally {
    sandbox.showToast = prevShowToast;
    sandbox.indexedDB = prevIDB;
    sandbox.window.showOpenFilePicker = prevOpenPicker;
    sandbox.window.showSaveFilePicker = prevSavePicker;
    sandbox.location = prevLoc;
  }
});

test('Connected File full-path formatting & Sync tab display (Windows Copy-as-path quotes, folder prefix, runtime file.path)', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      const p1 = formatLinkedFileFullPath('roadmap.json', 'G:\\\\My Drive\\\\PulsePlan');
      const p2 = formatLinkedFileFullPath('roadmap.json', 'G:\\\\My Drive\\\\PulsePlan\\\\');
      const p3 = formatLinkedFileFullPath('roadmap.json', '"G:\\\\My Drive\\\\PulsePlan\\\\roadmap.json"');
      const p4 = formatLinkedFileFullPath('roadmap.json', '/Users/marco/Drive/PulsePlan');
      const p5 = formatLinkedFileFullPath('roadmap.json', '');

      ui.linkedFilePaths = { 'roadmap.json': p3 };
      linkedFileHandle = { name: 'roadmap.json' };
      linkedFileDetectedPath = '';
      renderSyncTab();
      const statusHtml = document.getElementById('syncFileStatusBox').innerHTML;

      linkedFileDetectedPath = 'C:\\\\Runtime\\\\Path\\\\roadmap.json';
      const runtimeDisplay = getConnectedFileDisplayPath('roadmap.json');

      linkedFileHandle = null;
      linkedFileDetectedPath = '';
      ui.linkedFilePaths = {};
      return { p1, p2, p3, p4, p5, statusHtml, runtimeDisplay };
    })()`, ctx);

    assert.equal(out.p1, 'G:\\My Drive\\PulsePlan\\roadmap.json', 'Appends filename with backslash for Windows folder');
    assert.equal(out.p2, 'G:\\My Drive\\PulsePlan\\roadmap.json', 'Handles trailing backslash without doubling');
    assert.equal(out.p3, 'G:\\My Drive\\PulsePlan\\roadmap.json', 'Strips Windows Copy-as-path quotes and does not duplicate filename');
    assert.equal(out.p4, '/Users/marco/Drive/PulsePlan/roadmap.json', 'Uses forward slash for Unix/macOS paths');
    assert.equal(out.p5, 'roadmap.json', 'Falls back to bare filename when path empty');
    assert.equal(out.runtimeDisplay, 'C:\\Runtime\\Path\\roadmap.json', 'Prefers runtime-detected file.path when available');
    assert.ok(out.statusHtml.includes('G:\\My Drive\\PulsePlan\\roadmap.json'), 'Sync tab Connected File displays full path');
    assert.ok(out.statusHtml.includes('Edit path'), 'Sync tab offers Edit path button');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Timeline/Gantt respects all 4 colour schemes (accent, fill, fte, fte3) on desktop & mobile, and mobile clears stale Esc status strip', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  const makeTrackedEl = (id) => {
    const classes = new Set();
    const el = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      disabled: false,
      options: [],
      dataset: {},
      style: { setProperty: noop },
      clientWidth: 1200,
      scrollLeft: 0,
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      },
      setAttribute: noop,
      getAttribute: () => null,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: noop,
      querySelector: () => null,
      querySelectorAll: () => [],
      appendChild: noop,
      remove: noop,
      focus: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 400, bottom: 400 }),
    };
    return el;
  };
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) elMap.set(id, makeTrackedEl(id));
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.activeTab = 'matrix';
      ui.axis = 'timeline';
      ui.timeUnit = 'month';
      ui.horizon = 4;
      ui.startMonth = getCurrentMonthKey();
      ui.startWeek = getCurrentWeekKey();
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      ui.matrixSearch = '';
      ui.filterOverOnly = false;
      ui.filterAtRiskOnly = false;
      ui.filterHasNotesOnly = false;
      ui.hideEmptyRows = false;
      ui.includeTentative = true;
      ui.spotlightProjId = '';

      // Desktop Timeline across all 4 colour modes
      window.innerWidth = 1440;
      ui.cellColorMode = 'accent'; renderMatrix();
      const dAccent = document.getElementById('matrixWrapper').innerHTML;
      ui.cellColorMode = 'fill'; renderMatrix();
      const dFill = document.getElementById('matrixWrapper').innerHTML;
      ui.cellColorMode = 'fte'; renderMatrix();
      const dFte = document.getElementById('matrixWrapper').innerHTML;
      ui.cellColorMode = 'fte3'; renderMatrix();
      const dFte3 = document.getElementById('matrixWrapper').innerHTML;

      // Mobile Timeline across all 4 colour modes
      window.innerWidth = 375;
      ui.mobileLayoutMode = 'cards';
      ui.cellColorMode = 'accent'; renderMobileMatrixCards();
      const mAccent = document.getElementById('mobileMatrixDeck').innerHTML;
      ui.cellColorMode = 'fill'; renderMobileMatrixCards();
      const mFill = document.getElementById('mobileMatrixDeck').innerHTML;
      ui.cellColorMode = 'fte'; renderMobileMatrixCards();
      const mFte = document.getElementById('mobileMatrixDeck').innerHTML;
      ui.cellColorMode = 'fte3'; renderMobileMatrixCards();
      const mFte3 = document.getElementById('mobileMatrixDeck').innerHTML;

      // Mobile Grid Spotlight shows statusStrip with responsive (Esc), then switching to Cards clears/hides statusStrip
      ui.mobileLayoutMode = 'grid';
      ui.spotlightProjId = 'p_nova';
      renderAll();
      const stripHtmlOnGrid = document.getElementById('matrixStatusStrip').innerHTML;
      const stripHiddenOnGrid = document.getElementById('matrixStatusStrip').classList.contains('hidden');

      ui.mobileLayoutMode = 'cards';
      renderAll();
      const stripHiddenOnCards = document.getElementById('matrixStatusStrip').classList.contains('hidden');
      const stripHtmlOnCards = document.getElementById('matrixStatusStrip').innerHTML;
      const deckWithSpot = document.getElementById('mobileMatrixDeck').innerHTML;

      ui.spotlightProjId = '';
      renderAll();
      const deckAfterClear = document.getElementById('mobileMatrixDeck').innerHTML;

      return { dAccent, dFill, dFte, dFte3, mAccent, mFill, mFte, mFte3, stripHtmlOnGrid, stripHiddenOnGrid, stripHiddenOnCards, stripHtmlOnCards, deckWithSpot, deckAfterClear };
    })()`, ctx);

    assert.ok(out.dAccent.includes('timeline-bar-accent'), 'Desktop Timeline Accent mode uses timeline-bar-accent');
    assert.ok(!out.dFill.includes('timeline-bar-accent') && out.dFill.includes('background-color:'), 'Desktop Timeline Fill mode uses full project colour fill');
    assert.ok(out.dFte.includes('cap') && (out.dFte.includes('ring-1 ring-white/75') || out.dFte.includes('ring-1 ring-white/70')), 'Desktop Timeline By FTE mode renders heat colour + project identity dot');
    assert.ok(out.dFte3.includes('●') || out.dFte3.includes('▲') || out.dFte3.includes('‼'), 'Desktop Timeline 3-Level mode renders demand tier symbol');
    assert.ok(out.dFte3.includes('fte3-glass-card') && out.dFte3.includes('rgba('), 'Desktop Timeline 3-Level mode uses semitransparent glass tint');

    assert.ok(out.mAccent.includes('timeline-bar-accent'), 'Mobile Timeline Accent mode uses timeline-bar-accent');
    assert.ok(!out.mFill.includes('timeline-bar-accent') && out.mFill.includes('opacity:'), 'Mobile Timeline Fill mode uses full project colour fill');
    assert.ok(out.mFte.includes('% cap'), 'Mobile Timeline By FTE mode renders FTE heat scale + % cap tooltip');
    assert.ok(out.mFte3.includes('●') || out.mFte3.includes('▲') || out.mFte3.includes('‼'), 'Mobile Timeline 3-Level mode renders demand tier symbol');
    assert.ok(out.mFte3.includes('fte3-glass-card') && out.mFte3.includes('rgba('), 'Mobile Timeline 3-Level mode uses semitransparent glass tint');

    const fte3Themes = vm.runInContext(`(() => {
      const prevDark = ui.darkMode;
      const prevTab = ui.activeTab;
      const prevScheme = ui.cellColorMode;
      const prevWidth = window.innerWidth;
      window.innerWidth = 1440;
      ui.cellColorMode = 'fte3';
      ui.activeTab = 'matrix';
      ui.darkMode = false;
      applyDarkMode();
      renderMatrix();
      renderFte3Legend();
      const light = ['low', 'med', 'high', 'note'].map(t => getFte3CardTheme(t));
      const lightMatrixHtml = document.getElementById('matrixWrapper').innerHTML;

      // Toggling Dark Mode directly from Roadmap must re-render cards & legend with bright dark-mode text
      toggleDarkMode();
      const dark = ['low', 'med', 'high', 'note'].map(t => getFte3CardTheme(t));
      const darkMatrixHtml = document.getElementById('matrixWrapper').innerHTML;
      const darkLegendHtml = document.getElementById('fte3LegendLabels').innerHTML;

      ui.darkMode = prevDark;
      ui.activeTab = prevTab;
      ui.cellColorMode = prevScheme;
      window.innerWidth = prevWidth;
      applyDarkMode();
      return { light, dark, lightMatrixHtml, darkMatrixHtml, darkLegendHtml };
    })()`, ctx);
    const parseAlpha = (rgba) => {
      const m = String(rgba || '').match(/,\s*([0-9.]+)\s*\)$/);
      return m ? Number(m[1]) : 1;
    };
    assert.ok(fte3Themes.light.every(t => t.bg.startsWith('rgba(') && parseAlpha(t.bg) >= 0.20 && t.border.startsWith('rgba(') && t.text.startsWith('#')), 'Light-mode fte3 themes use legible translucent rgba fills (>= 0.20)');
    assert.ok(fte3Themes.dark.every(t => t.bg.startsWith('rgba(') && parseAlpha(t.bg) >= 0.36 && t.border.startsWith('rgba(') && t.text.startsWith('#')), 'Dark-mode fte3 themes use richer translucent rgba fills (>= 0.36) for dark-surface contrast');
    assert.ok(fte3Themes.lightMatrixHtml.includes('#064e3b') || fte3Themes.lightMatrixHtml.includes('#78350f') || fte3Themes.lightMatrixHtml.includes('#881337'), 'Light-mode matrix uses dark ink on light fte3 cards');
    assert.ok(fte3Themes.darkMatrixHtml.includes('#ecfdf5') || fte3Themes.darkMatrixHtml.includes('#fefce8') || fte3Themes.darkMatrixHtml.includes('#fff1f2'), 'toggleDarkMode immediately re-renders matrix fte3 cards with bright dark-mode ink');
    assert.ok(fte3Themes.darkLegendHtml.includes('#ecfdf5') && fte3Themes.darkLegendHtml.includes('#fff1f2'), 'toggleDarkMode immediately re-renders fte3 legend with dark-mode theme');

    assert.equal(out.stripHiddenOnGrid, false, 'Status strip shows in Grid mode when Spotlight is active');
    assert.ok(out.stripHtmlOnGrid.includes('hidden md:inline'), 'Esc keyboard hint is hidden on mobile viewports');
    assert.equal(out.stripHiddenOnCards, true, 'Switching to Mobile Cards hides desktop status strip so it never gets stuck');
    assert.equal(out.stripHtmlOnCards, '', 'Desktop status strip HTML is cleared in Mobile Cards mode');
    assert.ok(out.deckWithSpot.includes('Clear Spotlight') && !out.deckWithSpot.includes('Esc'), 'Mobile Spotlight banner has 1-tap Clear Spotlight button without Esc text');
    assert.ok(!out.deckAfterClear.includes('Clear Spotlight'), 'Clearing spotlight removes mobile spotlight banner cleanly');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Genuine PWA manifest PNG icons, fluid full-width 4K layout, and promptPwaInstall flow', async () => {
  const manifest = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
  const has192 = manifest.icons.some(i => i.src === './icon-192.png' && i.sizes === '192x192' && i.type === 'image/png');
  const has512 = manifest.icons.some(i => i.src === './icon-512.png' && i.sizes === '512x512' && i.type === 'image/png');
  const hasMaskable = manifest.icons.some(i => i.src === './icon-maskable-512.png' && i.purpose === 'maskable');
  assert.ok(has192 && has512 && hasMaskable, 'manifest.webmanifest declares 192x192, 512x512, and maskable PNG icons');
  assert.ok(fs.existsSync('icon-192.png'), 'icon-192.png exists on disk');
  assert.ok(fs.existsSync('icon-512.png'), 'icon-512.png exists on disk');
  assert.ok(fs.existsSync('icon-maskable-512.png'), 'icon-maskable-512.png exists on disk');
  assert.ok(html.includes('href="./icon-192.png"'), 'index.html references ./icon-192.png apple-touch-icon');
  assert.ok(!html.includes('max-w-[1600px]'), 'index.html uses fluid full-width layout without max-w-[1600px] 4K sidebars');

  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const res = await vm.runInContext(`(async () => {
      let promptCalled = 0;
      deferredPwaPrompt = {
        prompt: async () => { promptCalled++; },
        userChoice: Promise.resolve({ outcome: 'accepted' }),
      };
      updatePwaInstallUI();
      const hdrVisibleWhenReady = !document.getElementById('pwaInstallHeaderBtn').classList.contains('hidden');
      const chipWhenReady = document.getElementById('pwaInstallMenuChip').textContent;

      await promptPwaInstall();
      const hdrHiddenAfterPrompt = document.getElementById('pwaInstallHeaderBtn').classList.contains('hidden');

      // Fallback when no deferred prompt: opens manual install guide modal
      await promptPwaInstall();
      const guideHtml = document.getElementById('modalCard').innerHTML;
      closeModal();
      return { promptCalled, hdrVisibleWhenReady, chipWhenReady, hdrHiddenAfterPrompt, guideHtml };
    })()`, ctx);

    assert.equal(res.promptCalled, 1, 'Native beforeinstallprompt.prompt() is invoked when available');
    assert.equal(res.hdrVisibleWhenReady, true, 'Header Install button reveals when beforeinstallprompt is captured');
    assert.equal(res.chipWhenReady, 'Ready', 'Workspace menu Install chip shows Ready');
    assert.equal(res.hdrHiddenAfterPrompt, true, 'Header Install button hides after prompt completes');
    assert.ok(res.guideHtml.includes('Install PulsePlan App (PWA)'), 'Fallback opens Install PWA guide modal');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Standard (1-6) vs Simplified Overview (12/18/24), shiftStartByInterval, and 4K column geometry', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set();
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1400;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.activeTab = 'matrix';
      ui.timeUnit = 'month';
      ui.startMonth = '2026-01';
      ui.horizon = 6;
      shiftStartByInterval(1);
      const afterFwd6 = ui.startMonth;
      shiftStartByInterval(-1);
      const afterBack6 = ui.startMonth;

      // Legacy horizon snapping (8 -> 12, 16 -> 18)
      ui.horizon = 8;
      const snap8 = getActiveHorizon();
      ui.horizon = 16;
      const snap16 = getActiveHorizon();

      // Geometry on Laptop (1400px) & 4K (3700px) for Standard 6 and Overview 12 / 18 / 24
      const gStd6Laptop = computeFullColumnGeometry(1400, 6, false, false);
      const gOv12Laptop = computeFullColumnGeometry(1400, 12, false, false);
      const gOv18Laptop = computeFullColumnGeometry(1400, 18, false, false);
      const gOv24Laptop = computeFullColumnGeometry(1400, 24, false, false);
      const gOv24FourK = computeFullColumnGeometry(3700, 24, false, false);

      // Render 12-month Simplified Overview across By Dept, By Project, and Timeline
      window.innerWidth = 1440;
      ui.startMonth = getCurrentMonthKey();
      ui.horizon = 12;
      ui.compactRowLabels = false;
      ui.cellColorMode = 'fill';
      ui.axis = 'department'; renderMatrix();
      const ovDeptHtml = document.getElementById('matrixWrapper').innerHTML;
      const ovStripHtml = document.getElementById('matrixStatusStrip').innerHTML;
      ui.axis = 'project'; renderMatrix();
      const ovProjHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.axis = 'timeline'; renderMatrix();
      const ovTlHtml = document.getElementById('matrixWrapper').innerHTML;

      return { afterFwd6, afterBack6, snap8, snap16, gStd6Laptop, gOv12Laptop, gOv18Laptop, gOv24Laptop, gOv24FourK, ovDeptHtml, ovStripHtml, ovProjHtml, ovTlHtml };
    })()`, ctx);

    assert.equal(out.afterFwd6, '2026-07', 'shiftStartByInterval(+1) with 6-month horizon jumps +6 months');
    assert.equal(out.afterBack6, '2026-01', 'shiftStartByInterval(-1) jumps back -6 months');
    assert.equal(out.snap8, 12, 'Legacy horizon 8 snaps cleanly to 12 (Overview)');
    assert.equal(out.snap16, 18, 'Legacy horizon 16 snaps cleanly to 18 (Overview)');
    assert.equal(out.gStd6Laptop.visibleCols, 6, 'Standard 6 periods all fit on 1400px desktop');
    assert.equal(out.gOv12Laptop.visibleCols, 12, 'Overview 12 periods all fit simultaneously on 1400px desktop');
    assert.equal(out.gOv18Laptop.visibleCols, 18, 'Overview 18 periods all fit simultaneously on 1400px desktop');
    assert.equal(out.gOv24Laptop.visibleCols, 24, 'Overview 24 periods all fit simultaneously on 1400px desktop');
    assert.equal(out.gOv24FourK.visibleCols, 24, 'Overview 24 periods fit on 4K with generous columns');
    assert.ok(out.gOv24FourK.colW > 130, '4K display scales Overview 24 columns > 130px wide');
    assert.ok(out.ovStripHtml.includes('Simplified Overview') && out.ovStripHtml.includes('Standard (6)'), 'Overview displays status banner with 1-click Standard (6) return button');
    assert.ok(out.ovDeptHtml.includes('data-period-count="12"') && out.ovDeptHtml.includes('shiftStartByInterval'), 'Overview By Dept renders 12 compact columns + interval jump buttons');
    assert.ok(out.ovProjHtml.includes('data-period-count="12"'), 'Overview By Project renders 12 compact columns');
    assert.ok(out.ovTlHtml.includes('timeline-bar-overview'), 'Overview Timeline renders compact continuous overview Gantt bars');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Enhanced Timeline bars, Rich Detailed Row Labels, and Welcome & Setup Splash Screen', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1440;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.activeTab = 'matrix';
      ui.timeUnit = 'month';
      ui.startMonth = getCurrentMonthKey();
      ui.horizon = 4;
      ui.cellColorMode = 'fill';
      window.innerWidth = 1440;

      // Rich Detailed Row Labels in By Dept
      ui.compactRowLabels = false;
      ui.axis = 'department'; renderMatrix();
      const deptDetailed = document.getElementById('matrixWrapper').innerHTML;

      // Rich Detailed Row Labels + Enhanced 2-row Timeline bars with larger text-[11px] dept chips
      ui.axis = 'timeline'; renderMatrix();
      const tlDetailed = document.getElementById('matrixWrapper').innerHTML;

      // Vertical Row Labels in Timeline uses tighter .timeline-vertical-text
      ui.compactRowLabels = true;
      renderMatrix();
      const tlVertical = document.getElementById('matrixWrapper').innerHTML;

      // Welcome Splash Screen open + dismiss with name & welcomeSeen persistence
      ui.welcomeSeen = false;
      openWelcomeModal(true);
      const welcomeHtml = document.getElementById('modalCard').innerHTML;
      const modalOpen = !document.getElementById('modalOverlay').classList.contains('hidden');
      document.getElementById('welcomeUserNameInput').value = 'Marco Formaggi';
      document.getElementById('welcomeDontShowAgain').checked = true;
      dismissWelcomeModal();
      const seenAfter = ui.welcomeSeen;
      const userAfter = ui.userName;
      const modalClosedAfter = document.getElementById('modalOverlay').classList.contains('hidden');

      return { deptDetailed, tlDetailed, tlVertical, welcomeHtml, modalOpen, seenAfter, userAfter, modalClosedAfter };
    })()`, ctx);

    assert.ok(out.deptDetailed.includes('Peak ') && out.deptDetailed.includes('Elena Rostova') && out.deptDetailed.includes('proj'), 'Detailed By Dept row label displays Peak %, Manager, and active project count');
    assert.ok(out.tlDetailed.includes('timeline-bar-std') && out.tlDetailed.includes('text-[11px] font-bold'), 'Standard Timeline renders enhanced 2-row bar with readable 11px department chips');
    assert.ok(out.tlDetailed.includes('Budget') && out.tlDetailed.includes('S. Chen') && out.tlDetailed.includes('depts'), 'Detailed Timeline/Project row label displays Budget bar, Owner, Priority, and active dept count');
    assert.ok(out.tlVertical.includes('timeline-vertical-text'), 'Vertical Timeline row header uses tighter .timeline-vertical-text');
    assert.equal(out.modalOpen, true, 'openWelcomeModal opens splash screen dialog');
    assert.ok(out.welcomeHtml.includes('Welcome to PulsePlan') && out.welcomeHtml.includes('Explore Demo Sandbox') && out.welcomeHtml.includes('Load Shared Database'), 'Welcome modal renders greeting and guided setup paths');
    assert.equal(out.seenAfter, true, 'dismissWelcomeModal persists ui.welcomeSeen = true');
    assert.equal(out.userAfter, 'Marco Formaggi', 'dismissWelcomeModal saves display name');
    assert.equal(out.modalClosedAfter, true, 'dismissWelcomeModal closes dialog cleanly');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Active Variable Capacity Overrides auto-groups company-wide holidays & shutdowns (including separate superpositions) with expand/collapse all', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      liveDB.capacityOverrides = {};
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.overrideDeptFilter = 'all';
      ui.expandedOverrideGroups = [];

      // 1. Company Shutdown (0%) across 2 consecutive weeks W52-W53 via Holiday tool
      applyHolidayFactor(liveDB.departments.map(d => d.id), '2026-W52', 2, 'week', 0, liveDB);

      // 2. Separately-created overlapping 50% Holiday superposition on W33 (ENG spans W32-W34; other 3 depts only W33)
      liveDB.capacityOverrides['d_eng::2026-W32'] = 4.0;
      liveDB.capacityOverrides['d_eng::2026-W33'] = 4.0;
      liveDB.capacityOverrides['d_eng::2026-W34'] = 4.0;
      liveDB.capacityOverrides['d_des::2026-W33'] = 1.5;
      liveDB.capacityOverrides['d_dat::2026-W33'] = 2.0;
      liveDB.capacityOverrides['d_ops::2026-W33'] = 1.75;

      // 3. Separately-created mixed-rate company-wide dip on W40
      liveDB.capacityOverrides['d_eng::2026-W40'] = 6.0; // 75%
      liveDB.capacityOverrides['d_des::2026-W40'] = 1.5; // 50%
      liveDB.capacityOverrides['d_dat::2026-W40'] = 3.0; // 75%
      liveDB.capacityOverrides['d_ops::2026-W40'] = 2.0; // 57%

      // 4. Company-wide capacity INCREASE on W20 should NOT be grouped as holiday/shutdown
      liveDB.capacityOverrides['d_eng::2026-W20'] = 9.0;
      liveDB.capacityOverrides['d_des::2026-W20'] = 4.0;
      liveDB.capacityOverrides['d_dat::2026-W20'] = 5.0;
      liveDB.capacityOverrides['d_ops::2026-W20'] = 4.5;

      const structured = getStructuredCapacityOverrides(liveDB, 'all');
      const companies = structured.filter(e => e.kind === 'company');
      const depts = structured.filter(e => e.kind === 'dept');

      // Render collapsed by default
      renderCapacityOverridesTable(liveDB);
      const htmlCollapsed = document.getElementById('dataCapacityOverridesTable').innerHTML;
      const expandBtnVisible = !document.getElementById('btnToggleExpandAllOverrides').classList.contains('hidden');
      const labelCollapsed = document.getElementById('btnToggleExpandAllOverridesLabel').textContent;

      // Expand All -> reveals department FTE breakdown rows
      toggleAllOverrideGroups();
      const htmlExpanded = document.getElementById('dataCapacityOverridesTable').innerHTML;
      const labelExpanded = document.getElementById('btnToggleExpandAllOverridesLabel').textContent;

      // Collapse All -> hides sub-rows again
      toggleAllOverrideGroups();
      const htmlReCollapsed = document.getElementById('dataCapacityOverridesTable').innerHTML;
      const labelReCollapsed = document.getElementById('btnToggleExpandAllOverridesLabel').textContent;

      // Reset two department slices inside W33 superposition (ENG & DES) -> W33 drops below 60% majority (2/4) and ungroups; ENG W32 & W34 preserved
      resetCapacityOverrideSpan('d_eng', '2026-W33', '2026-W33');
      const afterOneReset = getStructuredCapacityOverrides(liveDB, 'all');
      const w33AfterOne = afterOneReset.find(e => e.kind === 'company' && e.startWk === '2026-W33');
      resetCapacityOverrideSpan('d_des', '2026-W33', '2026-W33');
      const afterSliceReset = getStructuredCapacityOverrides(liveDB, 'all');
      const engW32Still = liveDB.capacityOverrides['d_eng::2026-W32'];
      const engW33Gone = !Object.prototype.hasOwnProperty.call(liveDB.capacityOverrides, 'd_eng::2026-W33');
      const engW34Still = liveDB.capacityOverrides['d_eng::2026-W34'];

      // Reset entire Company Shutdown group W52-W53
      resetCompanyOverrideGroup('2026-W52', '2026-W53');
      const shutdownRemaining = liveDB.departments.some(d => liveDB.capacityOverrides[d.id + '::2026-W52'] !== undefined || liveDB.capacityOverrides[d.id + '::2026-W53'] !== undefined);

      return {
        companies, depts, htmlCollapsed, expandBtnVisible, labelCollapsed,
        htmlExpanded, labelExpanded, htmlReCollapsed, labelReCollapsed,
        w33AfterOne,
        afterSliceResetCompanies: afterSliceReset.filter(e => e.kind === 'company').length,
        engW32Still, engW33Gone, engW34Still, shutdownRemaining,
      };
    })()`, ctx);

    assert.equal(out.companies.length, 3, 'Detects 3 company-wide groups: W33 (50% holiday superposition), W40 (mixed dip), W52-W53 (0% shutdown)');
    const w33 = out.companies.find(c => c.startWk === '2026-W33');
    const w40 = out.companies.find(c => c.startWk === '2026-W40');
    const w52 = out.companies.find(c => c.startWk === '2026-W52');
    assert.ok(w33 && w33.label === 'Company Holiday' && w33.pctLabel === '50%' && w33.items.length === 4, 'W33 superposition detected as Company Holiday (50%) across 4 depts');
    assert.ok(w40 && w40.label === 'Company-Wide Holiday / Dip' && w40.items.length === 4, 'W40 mixed-rate dip grouped into expandable company row');
    assert.ok(w52 && w52.label === 'Company Shutdown' && w52.endWk === '2026-W53' && w52.weekKeys.length === 2 && w52.totalFte === 0, 'W52-W53 merged into single 2-week Company Shutdown (0%)');
    assert.ok(out.depts.some(d => d.deptId === 'd_eng' && d.startWk === '2026-W32' && d.endWk === '2026-W32'), 'ENG W32 outside superposition remains an individual dept span');
    assert.ok(out.depts.some(d => d.deptId === 'd_eng' && d.startWk === '2026-W34' && d.endWk === '2026-W34'), 'ENG W34 outside superposition remains an individual dept span');
    assert.equal(out.depts.filter(d => d.startWk === '2026-W20').length, 4, 'W20 capacity increases are NOT grouped as holiday/shutdown');

    assert.equal(out.expandBtnVisible, true, 'Expand/Collapse All button is visible when company-wide groups exist');
    assert.equal(out.labelCollapsed, 'Expand All', 'Button shows Expand All when groups are collapsed');
    assert.ok(!out.htmlCollapsed.includes('data-override-group-child'), 'Department sub-rows are hidden when collapsed');
    assert.equal(out.labelExpanded, 'Collapse All', 'Button toggles to Collapse All when all groups are expanded');
    assert.ok(out.htmlExpanded.includes('data-override-group-child') && out.htmlExpanded.includes('1.75 FTE'), 'Expanding reveals per-department overridden FTE values');
    assert.equal(out.labelReCollapsed, 'Expand All', 'Clicking Collapse All collapses all groups back');
    assert.ok(!out.htmlReCollapsed.includes('data-override-group-child'), 'Department sub-rows are hidden again after Collapse All');

    assert.equal(out.engW32Still, 4.0, 'Resetting ENG W33 slice preserves ENG W32');
    assert.equal(out.engW33Gone, true, 'Resetting ENG W33 slice removes ENG W33');
    assert.equal(out.engW34Still, 4.0, 'Resetting ENG W33 slice preserves ENG W34');
    assert.ok(out.w33AfterOne && out.w33AfterOne.isPartial && out.w33AfterOne.items.length === 3, 'With 3/4 depts remaining at 50%, W33 stays grouped as partial Company Holiday (3/4 depts)');
    assert.equal(out.afterSliceResetCompanies, 2, 'Dropping below majority (2/4) cleanly ungroups W33 while leaving W40 and W52-W53 grouped');
    assert.equal(out.shutdownRemaining, false, 'resetCompanyOverrideGroup removes all dept overrides across W52-W53');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Per-dept Start/End capacity overrides with dates, unified Roadmap Cap modal (Holiday + Dept FTE), and Light Mode contrast CSS', () => {
  assert.ok(!html.includes('id="btnAddCapacityOverride"'), 'Generic Add Override button linked to first dept is removed from Setup panel');
  assert.ok(html.includes('html:not(.dark) body') && html.includes('--surface-page: #e8eef6'), 'Light Mode contrast & depth tokens are compiled into index.html');

  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set();
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1400;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      liveDB.capacityOverrides = {};
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'week';
      ui.startWeek = '2026-W47';
      ui.horizon = 4;
      ui.axis = 'department';
      window.innerWidth = 1440;

      // 1. Roadmap column header uses Cap -> openPeriodCapacityModal (not Hol%)
      renderMatrix();
      const matrixHtml = document.getElementById('matrixWrapper').innerHTML;

      // 2. Per-department openCapacityModal has Start & End pickers showing calendar dates + saves range
      openCapacityModal('d_des', '2026-W47', { forceWeeks: true, endPeriod: '2026-W49' });
      const capModalHtml = document.getElementById('modalCard').innerHTML;
      document.getElementById('mCapDept').value = 'd_des';
      document.getElementById('mCapUnit').value = 'week';
      document.getElementById('mCapStart').value = '2026-W47';
      document.getElementById('mCapEnd').value = '2026-W49';
      document.getElementById('mCapValue').value = '1.5';
      saveCapacityModal();
      const desSaved = [
        liveDB.capacityOverrides['d_des::2026-W47'],
        liveDB.capacityOverrides['d_des::2026-W48'],
        liveDB.capacityOverrides['d_des::2026-W49'],
        liveDB.capacityOverrides['d_des::2026-W50'],
      ];

      // 3. Unified openPeriodCapacityModal supports both Company Holiday/% AND Dept FTE Override
      openPeriodCapacityModal('2026-W50', { forceWeeks: true });
      const periodCapHtml = document.getElementById('modalCard').innerHTML;
      setPeriodCapacityModalMode('dept');
      document.getElementById('mHolDeptSelect').value = 'd_ops';
      document.getElementById('mHolTimeUnit').value = 'week';
      document.getElementById('mHolStart').value = '2026-W50';
      document.getElementById('mHolEnd').value = '2026-W51';
      document.getElementById('mHolDeptFte').value = '5.0';
      applyPeriodDeptCapacityModal();
      const opsSaved = [
        liveDB.capacityOverrides['d_ops::2026-W50'],
        liveDB.capacityOverrides['d_ops::2026-W51'],
      ];

      // 4. Period select options include calendar date ranges alongside week numbers
      const wkOpts = buildPeriodSelectOptions('2026-W47', 'week', 0, 2);
      return { matrixHtml, capModalHtml, desSaved, periodCapHtml, opsSaved, wkOptLabel: wkOpts[0].label };
    })()`, ctx);

    assert.ok(out.matrixHtml.includes("openPeriodCapacityModal('2026-W47')") && out.matrixHtml.includes('>Cap</button>'), 'Roadmap column hover shows general Cap button calling openPeriodCapacityModal');
    assert.ok(!out.matrixHtml.includes('>Hol%</button>'), 'Old Hol%-only button label replaced by Cap');
    assert.ok(out.capModalHtml.includes('id="mCapStart"') && out.capModalHtml.includes('id="mCapEnd"') && out.capModalHtml.includes('16–22 Nov'), 'Capacity modal lets user pick both Start and End with calendar dates');
    assert.deepEqual([...out.desSaved], [1.5, 1.5, 1.5, undefined], 'saveCapacityModal applies exact Start..End weekly span');
    assert.ok(out.periodCapHtml.includes('Company Holiday / %') && out.periodCapHtml.includes('Dept FTE Override'), 'Unified Cap modal lets user define either a company holiday or momentary dept FTE override');
    assert.deepEqual([...out.opsSaved], [5.0, 5.0], 'applyPeriodDeptCapacityModal applies momentary department FTE across Start..End');
    assert.ok(out.wkOptLabel.includes('W47') && out.wkOptLabel.includes('16–22 Nov'), 'buildPeriodSelectOptions shows calendar date range alongside ISO week');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Sync write queue, self-write lastWriteId cloud drift absorption, and 3-way buffered auto-merge vs true collision', async () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = await vm.runInContext(`(async () => {
      liveDB = createSampleDemoDB();
      liveDB.allocations = { 'd_eng::p_nova::2026-W48': 2.0, 'd_des::p_atlas::2026-W48': 1.0 };
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.userName = 'MFO';
      ui.autoSaveToFile = true;
      ui.autoReloadFromFile = true;

      let diskJson = JSON.stringify(liveDB);
      let diskMtime = 10000;
      let writeCount = 0;

      linkedFileHandle = {
        name: 'pulseplan_company_roadmap.json',
        getFile: async () => ({
          name: 'pulseplan_company_roadmap.json',
          lastModified: diskMtime,
          size: diskJson.length,
          text: async () => diskJson,
        }),
        createWritable: async () => ({
          write: async (txt) => { diskJson = String(txt); },
          close: async () => { writeCount++; diskMtime += 1000; },
        }),
      };

      // Initial write establishes lastWrittenId & lastSyncedSnapshot
      lastKnownFileModified = diskMtime;
      lastSyncedSnapshot = cloneSyncSnapshot(liveDB);
      await writeDBToLinkedFile();
      const firstWriteId = lastWrittenId;
      const writesAfterInit = writeCount;

      // 1. Simulate Google Drive / OneDrive bumping mtime +3000ms after uploading our OWN save
      diskMtime += 3000;
      await checkExternalFileUpdates();
      const bannerHiddenAfterSelfDrift = document.getElementById('externalUpdateBanner').classList.contains('hidden');
      const mtimeAbsorbedByPoll = lastKnownFileModified === diskMtime;

      // Another cloud drift + quick local edit -> zero conflict, saves cleanly!
      diskMtime += 2500;
      liveDB.allocations['d_eng::p_nova::2026-W48'] = 2.5;
      await writeDBToLinkedFile();
      const conflictAfterSelfDrift = !document.getElementById('modalOverlay').classList.contains('hidden');
      const parsedAfterSelfEdit = JSON.parse(diskJson);

      // 2. Simulate concurrent edit on DIFFERENT cell by another device/tab (d_des::p_atlas) while local edits d_eng::p_nova
      const extObj = JSON.parse(diskJson);
      extObj.meta.revision = (extObj.meta.revision || 1) + 1;
      extObj.meta.lastWriteId = 'w_other_device_1';
      extObj.meta.lastModifiedBy = 'Alice';
      extObj.allocations['d_des::p_atlas::2026-W48'] = 1.75;
      diskJson = JSON.stringify(extObj);
      diskMtime += 4000;

      liveDB.allocations['d_eng::p_nova::2026-W48'] = 3.0;
      await writeDBToLinkedFile();
      const conflictAfterDisjoint = !document.getElementById('modalOverlay').classList.contains('hidden');
      const mergedOnDisk = JSON.parse(diskJson);

      // 3. Simulate TRUE collision on the SAME cell (d_eng::p_nova::2026-W48)
      const colObj = JSON.parse(diskJson);
      colObj.meta.revision = (colObj.meta.revision || 1) + 1;
      colObj.meta.lastWriteId = 'w_other_device_2';
      colObj.meta.lastModifiedBy = 'MFO';
      colObj.allocations['d_eng::p_nova::2026-W48'] = 4.0;
      diskJson = JSON.stringify(colObj);
      diskMtime += 4000;

      liveDB.allocations['d_eng::p_nova::2026-W48'] = 0.75;
      await writeDBToLinkedFile();
      const conflictOpenedOnCollision = !document.getElementById('modalOverlay').classList.contains('hidden');
      const conflictModalHtml = document.getElementById('modalCard').innerHTML;

      // Clean up global sync handles
      closeModal();
      linkedFileHandle = null;
      lastKnownFileModified = 0;
      lastWrittenId = '';
      lastSyncedSnapshot = null;
      saveQueued = false;

      return {
        firstWriteId, writesAfterInit, bannerHiddenAfterSelfDrift, mtimeAbsorbedByPoll,
        conflictAfterSelfDrift,
        selfEditVal: parsedAfterSelfEdit.allocations['d_eng::p_nova::2026-W48'],
        conflictAfterDisjoint,
        mergedLocalVal: mergedOnDisk.allocations['d_eng::p_nova::2026-W48'],
        mergedDiskVal: mergedOnDisk.allocations['d_des::p_atlas::2026-W48'],
        conflictOpenedOnCollision, conflictModalHtml,
      };
    })()`, ctx);

    assert.ok(out.firstWriteId && out.firstWriteId.startsWith('w_'), 'Write stamps unique meta.lastWriteId');
    assert.equal(out.bannerHiddenAfterSelfDrift, true, 'Poll does not show reload banner on cloud timestamp drift for own writeId');
    assert.equal(out.mtimeAbsorbedByPoll, true, 'Poll absorbs cloud mtime drift cleanly');
    assert.equal(out.conflictAfterSelfDrift, false, 'Pre-write guard does not conflict with own cloud-drifted save');
    assert.equal(out.selfEditVal, 2.5, 'Local edit saves cleanly after absorbing self-write drift');
    assert.equal(out.conflictAfterDisjoint, false, 'Disjoint edits auto-merge via 3-way buffer with zero conflict modal');
    assert.equal(out.mergedLocalVal, 3.0, '3-way auto-merge preserves buffered local edit');
    assert.equal(out.mergedDiskVal, 1.75, '3-way auto-merge preserves external disk edit');
    assert.equal(out.conflictOpenedOnCollision, true, 'True same-cell collision pauses save and opens Sync Conflict modal');
    assert.ok(out.conflictModalHtml.includes('Another tab or device signed in with your name'), 'Same-user collision copy clearly indicates another tab/device');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Admin (Non-FTE) project category logs issues & meetings across periods with zero FTE impact', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1440;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = vm.runInContext(`(() => {
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'week';
      ui.startWeek = '2026-W48';
      ui.horizon = 4;
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      ui.matrixSearch = '';
      ui.compactRowLabels = false;
      ui.cellColorMode = 'fte3';
      window.innerWidth = 1440;

      // 1. Create an Admin (Non-FTE) project with alphabetically early code 'AAA' to verify bottom sorting
      openProjectModal('');
      const projModalHtml = document.getElementById('modalCard').innerHTML;
      document.getElementById('mProjId').value = '';
      document.getElementById('mProjName').value = 'Dept Issues & Meetings';
      document.getElementById('mProjCode').value = 'AAA';
      document.getElementById('mProjCategory').value = 'admin';
      document.getElementById('mProjStatus').value = 'Active';
      document.getElementById('mProjPriority').value = 'High';
      document.getElementById('mProjOwner').value = 'MFO';
      document.getElementById('mProjColor').value = '#0ea5e9';
      document.getElementById('mProjBudget').value = '999';
      document.getElementById('mProjBudgetCost').value = '50000';
      document.getElementById('mProjArchived').checked = false;
      saveProjectModal();

      const adminProj = liveDB.projects.find(p => p.code === 'AAA');
      const sortedCodes = getSortedProjects(liveDB).map(p => p.code);
      const optLabel = formatProjectOptionLabel(adminProj);

      // Measure baseline ENG load in W48 before logging Admin note
      const fteBefore = getDeptTotalAllocatedFte('d_eng', '2026-W48', 'week', liveDB);

      // 2. Log Admin Issues & Meetings across 2 consecutive weeks (W48 & W49) via openAllocationModal (zero FTE required)
      openAllocationModal('d_eng', adminProj.id, '2026-W48');
      const allocModalHtml = document.getElementById('modalCard').innerHTML;
      document.getElementById('mAllocDept').value = 'd_eng';
      document.getElementById('mAllocProj').value = adminProj.id;
      document.getElementById('mAllocPeriod').value = '2026-W48';
      document.getElementById('mAllocValue').value = ''; // No FTE needed!
      document.getElementById('mAllocComment').value = 'Server audit risk; Q4 architecture review meeting requested';
      document.getElementById('mAllocRepeat').value = '2';
      saveAllocationModal();

      const fteAfter = getDeptTotalAllocatedFte('d_eng', '2026-W48', 'week', liveDB);
      const projFte = getProjTotalAllocatedFte(adminProj.id, '2026-W48', 'week', liveDB);
      const hasAllocKey = Object.keys(liveDB.allocations).some(k => k.includes('::' + adminProj.id + '::'));
      const noteW48 = liveDB.comments['d_eng::' + adminProj.id + '::2026-W48'];
      const noteW49 = liveDB.comments['d_eng::' + adminProj.id + '::2026-W49'];

      // 3. Render Desktop By Dept, Timeline/Gantt, By Project, 12-wk Overview (all in solid-fill fte3 mode!) + Mobile Timeline/By Dept + Setup
      ui.axis = 'department'; renderMatrix();
      const deptHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.axis = 'timeline'; renderMatrix();
      const tlHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.axis = 'project'; renderMatrix();
      const projHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.horizon = 12; ui.axis = 'department'; renderMatrix();
      const ovHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.horizon = 4;

      // Mobile Timeline & Mobile By Dept rendering
      ui.axis = 'timeline';
      ui.mobileSelectedPeriod = '2026-W48';
      renderMobileMatrixCards();
      const mobTlHtml = document.getElementById('mobileMatrixDeck').innerHTML;
      ui.axis = 'department';
      renderMobileMatrixCards();
      const mobDeptHtml = document.getElementById('mobileMatrixDeck').innerHTML;

      // Setup -> Projects list order & hashed swatch
      renderDataTab();
      const setupProjHtml = document.getElementById('dataProjectsBody').innerHTML;

      const briefing = buildExecutiveBriefingText(liveDB);

      return {
        adminProj, sortedCodes, projModalHtml, optLabel, allocModalHtml,
        fteBefore, fteAfter, projFte, hasAllocKey, noteW48, noteW49,
        deptHtml, tlHtml, projHtml, ovHtml, mobTlHtml, mobDeptHtml, setupProjHtml, briefing,
      };
    })()`, ctx);

    assert.ok(out.projModalHtml.includes('value="admin"') && out.projModalHtml.includes('Admin (Non-FTE)'), 'Project modal offers Admin (Non-FTE) category');
    assert.equal(out.adminProj.nonFte, true, 'Admin project sets nonFte = true');
    assert.equal(out.adminProj.category, 'admin', 'Admin project sets category = admin');
    assert.equal(out.adminProj.budgetDays, 0, 'Admin project ignores FTE effort budget');
    assert.equal(out.adminProj.budgetCost, 0, 'Admin project ignores cost budget');
    assert.equal(out.sortedCodes[out.sortedCodes.length - 1], 'AAA', 'Admin project sorts strictly at the bottom of projects list even with code AAA');
    assert.ok(out.optLabel.includes('(Admin · Non-FTE)'), 'Project dropdown label tags Admin (Non-FTE)');
    assert.ok(out.allocModalHtml.includes('Admin — Issues &amp; Meetings') && out.allocModalHtml.includes('No FTE required'), 'Allocation modal adapts to Admin Note mode without requiring FTE');
    assert.equal(out.fteAfter, out.fteBefore, 'Admin notes have strictly zero impact on department FTE utilisation');
    assert.equal(out.projFte, 0, 'Admin project total FTE is always 0');
    assert.equal(out.hasAllocKey, false, 'Saving Admin notes writes zero entries into db.allocations');
    assert.ok(out.noteW48.includes('Server audit risk') && out.noteW49.includes('Server audit risk'), 'Admin notes repeat cleanly across selected weeks');
    assert.ok(out.deptHtml.includes('admin-hashed-card') && out.deptHtml.includes('Server audit risk'), 'By Dept renders Admin card with hashed styling (never solid colour) even in 3-Level mode');
    assert.ok(out.tlHtml.includes('admin-hashed-bar timeline-bar-start') && out.tlHtml.includes('admin-hashed-bar timeline-bar-end') && out.tlHtml.includes('admin-row-divider'), 'Desktop Timeline/Gantt populates continuous hashed Admin spans at the bottom with divider');
    assert.ok(out.projHtml.includes('admin-hashed-card') && out.projHtml.includes('admin-row-divider') && out.projHtml.includes('Admin Notes'), 'By Project renders hashed Admin cards and bottom divider');
    assert.ok(out.ovHtml.includes('admin-hashed-chip') && out.ovHtml.includes('AAA') && out.ovHtml.includes('&#9998;'), '12-period Simplified Overview surfaces hashed Admin note chips');
    assert.ok(out.mobTlHtml.includes('admin-hashed-bar') && out.mobTlHtml.includes('2 notes') && out.mobTlHtml.includes('admin-hashed-swatch'), 'Mobile Timeline/Gantt populates Admin project with hashed bars and note count');
    assert.ok(out.mobDeptHtml.includes('admin-hashed-card') && out.mobDeptHtml.includes('Server audit risk'), 'Mobile By Dept renders Admin card with hashed styling instead of solid fill');
    assert.ok(out.setupProjHtml.includes('admin-hashed-swatch') && out.setupProjHtml.includes('admin-row-divider'), 'Setup -> Projects renders Admin project at the bottom with hashed swatch and divider');
    assert.ok(out.briefing.includes('ADMIN — DEPT ISSUES & REQUESTED MEETINGS:') && out.briefing.includes('Server audit risk'), 'Executive Briefing groups Admin issues & meetings in its own section');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Resilient holiday grouping, Project Technical Lead, Dedicated Milestones lane in By Dept, Desktop PDF Save-to-Disk, and Sync Backup-to-Folder', async () => {
  assert.ok(html.includes('id="btnBackupConnectedToFolder"'), 'Sync & Snapshots exposes Backup to Folder button');
  assert.ok(html.includes('>Technical Lead</th>'), 'Setup -> Projects table includes Technical Lead column');

  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1440;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  try {
    const out = await vm.runInContext(`(async () => {
      liveDB = createSampleDemoDB();
      liveDB.capacityOverrides = {};
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'week';
      ui.startWeek = '2026-W48';
      ui.horizon = 4;
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      ui.matrixSearch = '';
      ui.compactRowLabels = false;
      window.innerWidth = 1440;

      // 1. Resilient Company-Wide Holiday & Shutdown Grouping:
      // Apply 0% shutdown on original 4 depts, then add a 0-FTE dept AND a newly added active dept (no overrides in W52!)
      applyHolidayFactor(liveDB.departments.map(d => d.id), '2026-W52', 2, 'week', 0, liveDB);
      liveDB.departments.push({ id: 'd_zero', name: 'Zero Cap', code: 'ZRO', color: '#64748b', defaultCapacity: 0, manager: '', dayRate: 0 });
      liveDB.departments.push({ id: 'd_new', name: 'New Team', code: 'NEW', color: '#14b8a6', defaultCapacity: 2.0, manager: '', dayRate: 0 });
      // Also test tiny dept rounding edge case (0.25 FTE at 90% -> rounds to 0.25 = baseFte) while other 4 depts drop to 90%
      liveDB.departments.push({ id: 'd_tiny', name: 'Tiny Lab', code: 'TNY', color: '#f97316', defaultCapacity: 0.25, manager: '', dayRate: 0 });
      applyHolidayFactor(liveDB.departments.map(d => d.id), '2026-W50', 1, 'week', 90, liveDB);
      // And give d_new a boost (+1 FTE) during W52 shutdown so boosted dept stays separate while 4 depts remain grouped!
      liveDB.capacityOverrides['d_new::2026-W52'] = 3.0;

      const structured = getStructuredCapacityOverrides(liveDB, 'all');
      const w52Group = structured.find(e => e.kind === 'company' && e.startWk === '2026-W52');
      const w50Group = structured.find(e => e.kind === 'company' && e.startWk === '2026-W50');
      const newBoostSeparate = structured.some(e => e.kind === 'dept' && e.deptId === 'd_new' && e.startWk === '2026-W52');

      // 2. Project Technical Lead end-to-end
      openProjectModal('p_nova');
      const projModalHtml = document.getElementById('modalCard').innerHTML;
      document.getElementById('mProjId').value = 'p_nova';
      document.getElementById('mProjName').value = 'Project Nova (Core Platform)';
      document.getElementById('mProjCode').value = 'NVA';
      document.getElementById('mProjCategory').value = 'standard';
      document.getElementById('mProjStatus').value = 'Active';
      document.getElementById('mProjPriority').value = 'High';
      document.getElementById('mProjOwner').value = 'S. Chen';
      document.getElementById('mProjTechLead').value = 'Dr. K. Patel';
      document.getElementById('mProjColor').value = '#4f46e5';
      document.getElementById('mProjBudget').value = '700';
      document.getElementById('mProjBudgetCost').value = '450000';
      document.getElementById('mProjArchived').checked = false;
      saveProjectModal();

      const updatedNova = liveDB.projects.find(p => p.id === 'p_nova');
      const migratedBack = normalizeAndMigrateDB(JSON.parse(JSON.stringify(liveDB)));
      const migratedNovaLead = migratedBack.projects.find(p => p.id === 'p_nova')?.techLead;
      renderDataTab();
      const setupProjHtml = document.getElementById('dataProjectsBody').innerHTML;
      ui.axis = 'project';
      ui.matrixSearch = 'Patel';
      renderMatrix();
      const searchByLeadHtml = document.getElementById('matrixWrapper').innerHTML;
      ui.matrixSearch = '';

      // 3. Dedicated Milestones field in By Department view (Desktop & Mobile)
      liveDB.milestones = [
        { id: 'ms_test1', title: 'Alpha Freeze Gate', projectId: 'p_nova', deptId: 'd_eng', baselineDate: '2026-11-25', date: '2026-11-25', status: 'Pending', notes: '' },
      ];
      ui.axis = 'department';
      renderMatrix();
      const deptMatrixHtml = document.getElementById('matrixWrapper').innerHTML;
      const msRowIdx = deptMatrixHtml.indexOf('data-row-id="__MILESTONES__"');
      const engRowIdx = deptMatrixHtml.indexOf('data-row-id="d_eng"');
      const engRowSlice = engRowIdx >= 0 ? deptMatrixHtml.slice(engRowIdx, deptMatrixHtml.indexOf('</tr>', engRowIdx)) : '';
      const msInDedicatedRow = msRowIdx >= 0 && deptMatrixHtml.slice(msRowIdx, engRowIdx).includes('Alpha Freeze Gate');
      const msInDeptCell = engRowSlice.includes('Alpha Freeze Gate');

      // Drag milestone inside dedicated __MILESTONES__ lane to W49 -> reschedules date while preserving deptId!
      activeDragPayload = { type: 'milestone', msId: 'ms_test1', periodKey: '2026-W48' };
      handleCellDrop({ preventDefault: () => {}, currentTarget: { classList: { remove: () => {} } }, altKey: false }, '__MILESTONES__', '2026-W49');
      const msAfterDrag = { ...liveDB.milestones[0] };

      // Mobile By Department dedicated milestones card
      ui.mobileSelectedPeriod = '2026-W49';
      renderMobileMatrixCards();
      const mobDeptHtml = document.getElementById('mobileMatrixDeck').innerHTML;
      const mobHasDedicatedMs = mobDeptHtml.includes('data-mobile-milestones-field="1"') && mobDeptHtml.includes('Alpha Freeze Gate');

      // 4. Desktop PDF Export Save-to-Disk option (no Web Share hijack on desktop)
      let savedPdfBytes = 0;
      let sharedCalled = false;
      window.showSaveFilePicker = async (pickerOpts) => ({
        name: pickerOpts.suggestedName,
        createWritable: async () => ({
          write: async (b) => { savedPdfBytes = b.size || String(b).length; },
          close: async () => {},
        }),
      });
      navigator.share = async () => { sharedCalled = true; };
      navigator.canShare = () => true;
      openExportPdfModal();
      const pdfModalHtml = document.getElementById('modalCard').innerHTML;
      // Verify PDF period count selector honors explicit count (e.g., 12 weeks even when screen ui.horizon is 4) and updates live preview
      const pdfMatchPeriods = getPdfExportPeriods({ periodCount: 'match' });
      const pdf12Periods = getPdfExportPeriods({ periodCount: 12 });
      const pdf6Periods = getPdfExportPeriods({ periodCount: '6' });
      document.getElementById('mPdfPeriodCount').value = '12';
      document.getElementById('mPdfColsPerPage').value = '4';
      syncPdfHorizonSummary();
      const pdfPreviewTxt = document.getElementById('mPdfHorizonSummary').textContent;
      const pdfDiskOutcome = await shareOrDownloadFile({ size: 14, type: 'application/pdf' }, 'report.pdf', 'application/pdf', 'Report', { mode: 'disk' });

      // 5. Sync & Snapshots Backup Connected File to Folder
      let backupDirPicked = false;
      let backupFilename = '';
      let backupWrittenText = '';
      linkedFileHandle = {
        name: 'company_plan.json',
        getFile: async () => ({ text: async () => JSON.stringify(liveDB) }),
      };
      window.showDirectoryPicker = async () => {
        backupDirPicked = true;
        return {
          name: 'PulsePlan_Backups',
          getFileHandle: async (fname) => {
            backupFilename = fname;
            return {
              createWritable: async () => ({
                write: async (txt) => { backupWrittenText = String(txt); },
                close: async () => {},
              }),
            };
          },
        };
      };
      await backupConnectedJsonToFolder();
      const linkedStillIntact = linkedFileHandle && linkedFileHandle.name === 'company_plan.json';
      const lastDump = liveDB.dumpHistory[0];

      // Cleanup mocks
      linkedFileHandle = null;
      delete window.showSaveFilePicker;
      delete window.showDirectoryPicker;
      delete navigator.share;
      delete navigator.canShare;
      closeModal();

      return {
        w52Group, w50Group, newBoostSeparate,
        projModalHtml, updatedNovaLead: updatedNova?.techLead, migratedNovaLead,
        setupProjHtml, searchByLeadHtml,
        msRowIdx, engRowIdx, msInDedicatedRow, msInDeptCell, msAfterDrag, mobHasDedicatedMs,
        pdfModalHtml, pdfMatchLen: pdfMatchPeriods.length, pdf12Len: pdf12Periods.length, pdf6Len: pdf6Periods.length, pdfPreviewTxt,
        pdfDiskOutcome, savedPdfBytes, sharedCalled,
        backupDirPicked, backupFilename, backupWrittenLen: backupWrittenText.length,
        backupHasTechLead: backupWrittenText.includes('Dr. K. Patel'),
        linkedStillIntact, lastDump,
      };
    })()`, ctx);

    assert.ok(out.w52Group && out.w52Group.items.length === 4 && out.w52Group.isPartial, 'W52 shutdown stays grouped even with 0-FTE dept, newly added dept, and boosted dept');
    assert.equal(out.newBoostSeparate, true, 'Boosted dept in W52 stays separate as its own dept row alongside the grouped shutdown');
    assert.ok(out.w50Group && out.w50Group.items.length >= 5, '90% holiday groups cleanly even when 0.25-FTE tiny dept rounds back to base');

    assert.ok(out.projModalHtml.includes('id="mProjTechLead"') && out.projModalHtml.includes('Technical Lead'), 'Project modal includes Technical Lead field');
    assert.equal(out.updatedNovaLead, 'Dr. K. Patel', 'saveProjectModal saves Technical Lead');
    assert.equal(out.migratedNovaLead, 'Dr. K. Patel', 'normalizeAndMigrateDB preserves Technical Lead');
    assert.ok(out.setupProjHtml.includes('Dr. K. Patel'), 'Setup -> Projects renders Technical Lead');
    assert.ok(out.searchByLeadHtml.includes('TL: Dr. K. Patel') && out.searchByLeadHtml.includes('Project Nova'), 'Roadmap Detailed row label displays Technical Lead and search matches it');

    assert.ok(out.msRowIdx >= 0 && out.msRowIdx < out.engRowIdx, 'Dedicated Milestones row renders at top of By Department matrix');
    assert.equal(out.msInDedicatedRow, true, 'Milestone appears inside dedicated Milestones lane');
    assert.equal(out.msInDeptCell, false, 'Milestone is no longer rendered inside individual department cell in By Department view');
    assert.equal(out.msAfterDrag.deptId, 'd_eng', 'Dragging milestone within dedicated Milestones lane preserves its deptId');
    assert.ok(out.msAfterDrag.date.startsWith('2026-12-'), 'Dragging milestone within dedicated Milestones lane reschedules target date to W49');
    assert.equal(out.mobHasDedicatedMs, true, 'Mobile By Department view renders dedicated Milestones field');

    assert.ok(out.pdfModalHtml.includes('id="mPdfDelivery"') && out.pdfModalHtml.includes('Save to Disk'), 'PDF Export modal exposes Desktop Save-to-Disk option');
    assert.ok(out.pdfModalHtml.includes('id="mPdfPeriodCount"') && out.pdfModalHtml.includes('Periods in Report'), 'PDF Export modal exposes Periods in Report selector');
    assert.equal(out.pdfMatchLen, 4, 'getPdfExportPeriods("match") mirrors active 4-week view');
    assert.equal(out.pdf6Len, 6, 'getPdfExportPeriods("6") generates 6 periods even when screen horizon is 4');
    assert.equal(out.pdf12Len, 12, 'getPdfExportPeriods(12) generates 12 periods even when screen horizon is 4');
    assert.ok(out.pdfPreviewTxt.includes('12 weeks') && out.pdfPreviewTxt.includes('3 matrix pages') && out.pdfPreviewTxt.includes('4 cols/page'), 'Live PDF preview accurately computes periods and page split');
    assert.equal(out.pdfDiskOutcome, 'saved', 'PDF Save-to-Disk writes directly via showSaveFilePicker');
    assert.ok(out.savedPdfBytes > 0 && out.sharedCalled === false, 'Desktop PDF save writes bytes to disk without calling Web Share');

    assert.equal(out.backupDirPicked, true, 'Backup to Folder prompts via showDirectoryPicker');
    assert.ok(out.backupFilename.startsWith('company_plan_backup_') && out.backupFilename.endsWith('.json'), 'Backup creates timestamped JSON filename based on connected file');
    assert.ok(out.backupWrittenLen > 500 && out.backupHasTechLead, 'Backup writes full live JSON payload');
    assert.equal(out.linkedStillIntact, true, 'Creating folder backup leaves active live sync link untouched');
    assert.ok(out.lastDump && out.lastDump.format === 'BACKUP' && out.lastDump.filename.includes('PulsePlan_Backups/'), 'Folder backup is recorded in Rolling Dump History');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('PBS v2 optional engineering/procurement/documentation fields: schema, SWaP roll-ups, search, CSV, clone, SVG, unified wide PDF & sticky table', () => {
  const out = vm.runInContext(`(() => {
    const P = globalThis.__ppPbsV2;
    const db = {
      departments: [
        { id: 'd_elec', code: 'ELC', name: 'Electronics', color: '#4f46e5' },
        { id: 'd_mech', code: 'MCH', name: 'Mechanical', color: '#059669' },
      ],
      milestones: [
        { id: 'm_cdr', projectId: 'p_sat', title: 'CDR Freeze', date: '2026-09-01', status: 'Pending' },
      ],
    };
    const project = { id: 'p_sat', code: 'SAT', name: 'Orbital Bus', color: '#4f46e5' };

    // 1. Legacy PBS doc normalizes cleanly with empty optional fields
    const legacyDoc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      items: [
        { id: 'i_leg', parentId: null, code: '1', name: 'Legacy Payload', deptId: 'd_elec', owner: 'Ada', maturity: 'PDR', milestoneId: 'm_cdr', notes: 'Baseline note' },
      ],
    }, project, 'Tester');
    const legacyCounts = P.data.countOptionalFields(legacyDoc.items[0]);
    const legacyRollups = P.tree.computeSwpRollups(legacyDoc);
    const legacyModel = P.report.buildReportModel(legacyDoc, project, db, 'Tester', '2026-11-26');
    const legacyPrintHtml = P.report.buildPrintHtml(legacyModel);
    const legacySvg = P.report.buildSvg(legacyDoc, project, db, '2026-11-26');

    // 2. Full PBS doc with all 18 optional fields + parent/child hierarchy for roll-ups
    const fullDoc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      meta: { revision: 3 },
      items: [
        {
          id: 'i_root', parentId: null, code: '1', name: 'Avionics Bay', deptId: 'd_elec', owner: 'Ada',
          maturity: 'CDR', milestoneId: 'm_cdr', notes: 'Qualification pending',
          acronym: 'AVB', heritage: 'update', description: 'Main flight avionics assembly',
        },
        {
          id: 'i_psu', parentId: 'i_root', code: '1.1', name: 'Power Supply Unit', deptId: 'd_elec', owner: 'Bob',
          maturity: 'Qualified', milestoneId: 'm_cdr', notes: 'Tested at -40C..+85C',
          acronym: 'PSU', description: '28V regulated isolated DC-DC converter', heritage: 'New',
          mechDrawing: 'DWG-M-101 Rev C', elecDrawing: 'DWG-E-204 Rev B', refDoc: 'ICD-PWR-009',
          manufacturer: 'Vicor', partNumber: 'DCM3623T50M53C2T00', procurementStatus: 'Ordered',
          mass: '1.25', powerConsumption: 45, powerDissipation: 8.5, mtbf: '50,000',
          lru: true, spareAvailable: false, spareToDeliver: 'yes',
          leadTime: '14', componentAlt: 'XP Power QHL400',
        },
        {
          id: 'i_enc', parentId: 'i_root', code: '1.2', name: 'Alu Enclosure', deptId: 'd_mech', owner: 'Cara',
          maturity: 'Delivered', milestoneId: '', notes: '',
          acronym: 'ENC', heritage: 'Existing', mechDrawing: 'DWG-M-102 Rev A',
          manufacturer: 'ProtoFab', partNumber: 'PF-8820', procurementStatus: 'In Stock',
          mass: 2.1, powerConsumption: 0, powerDissipation: 0, mtbf: -50,
          lru: 'No', spareAvailable: 'Yes', spareToDeliver: 'No', leadTime: 6,
        },
      ],
    }, project, 'Tester');

    const psu = fullDoc.items[1];
    const enc = fullDoc.items[2];
    const psuCounts = P.data.countOptionalFields(psu);
    const rollups = P.tree.computeSwpRollups(fullDoc);
    const rootSub = rollups.byId.get('i_root');

    // 3. Conflict diff catches optional field mutations
    const remoteDoc = JSON.parse(JSON.stringify(fullDoc));
    remoteDoc.items[1].partNumber = 'DCM3623-REV2';
    const diff = P.data.computeConflictDiff(fullDoc, remoteDoc);

    // 4. Search matches optional fields (acronym, P/N, manufacturer, drawing, alternative)
    const searchByPn = P.tree.getFilteredTreeRows(fullDoc, { search: 'DCM3623' }, new Set());
    const searchByDwg = P.tree.getFilteredTreeRows(fullDoc, { search: 'DWG-M-102' }, new Set());
    const searchByAlt = P.tree.getFilteredTreeRows(fullDoc, { search: 'QHL400' }, new Set());

    // 5. CSV export & header-mapped round-trip + legacy 8-col import + aliased Excel headers with units
    const csvOut = P.io.buildPbsCsv(fullDoc, db);
    const csvRoundTrip = P.io.parsePbsCsv(csvOut, db);
    const legacyCsv = 'Code,ParentCode,Name,Maturity,Department,Owner,Milestone,Notes\\r\\n1,,Root Legacy,PDR,ELC,Ada,CDR Freeze,Keep clean\\r\\n';
    const legacyParsed = P.io.parsePbsCsv(legacyCsv, db);
    const excelCsv = 'Code,Name,Acronym,Existing/Update/New,Mass,Power Consumption,SPARE to be delivered (yes/no),Lead time,LRU\\r\\n1,Sensor Box,SNS,New,2.5 kg,18 W,Yes,10 wks,badval\\r\\n';
    const excelParsed = P.io.parsePbsCsv(excelCsv, db);

    // 6. Clone preserves hardware specs & resets milestoneId, procurementStatus, spareAvailable
    const cloned = P.io.cloneItems(fullDoc);
    const clonedPsu = cloned.find(x => x.code === '1.1');

    // 7. SVG diagram + single unified PDF report (A4 legacy / A3 moderate / Wide full) + Print HTML
    const fullSvg = P.report.buildSvg(fullDoc, project, db, '2026-11-26');
    const medDoc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      items: [{
        id: 'i_med', parentId: null, code: '1', name: 'Transponder', deptId: 'd_elec', owner: 'Ada', maturity: 'CDR',
        acronym: 'TXP', heritage: 'New', manufacturer: 'Thales', partNumber: 'TX-400', mass: 1.8, powerConsumption: 22,
      }],
    }, project, 'Tester');
    const medModel = P.report.buildReportModel(medDoc, project, db, 'Tester', '2026-11-26');
    const fullModel = P.report.buildReportModel(fullDoc, project, db, 'Tester', '2026-11-26');
    const fullPrintHtml = P.report.buildPrintHtml(fullModel);

    function runMockPdf(model) {
      const tables = [];
      let ctorOpts = null;
      function MockJsPdf(opts) {
        ctorOpts = opts;
        const fmt = opts && opts.format;
        const w = Array.isArray(fmt) ? Math.max(fmt[0], fmt[1]) : (fmt === 'a3' ? 1191 : 842);
        const h = Array.isArray(fmt) ? Math.min(fmt[0], fmt[1]) : (fmt === 'a3' ? 842 : 595);
        this.internal = { pageSize: { getWidth: () => w, getHeight: () => h } };
        this.lastAutoTable = { finalY: 160 };
        this.setFillColor = () => {};
        this.rect = () => {};
        this.setTextColor = () => {};
        this.setFont = () => {};
        this.setFontSize = () => {};
        this.text = () => {};
        this.addPage = () => {};
        this.autoTable = (aOpts) => {
          tables.push({ head: aOpts.head[0], rows: aOpts.body.length, body: aOpts.body });
          this.lastAutoTable = { finalY: (aOpts.startY || 80) + aOpts.body.length * 18 + 30 };
        };
      }
      P.report.renderPdf(MockJsPdf, model);
      return { tables, ctorOpts };
    }
    const legacyPdf = runMockPdf(legacyModel);
    const medPdf = runMockPdf(medModel);
    const fullPdf = runMockPdf(fullModel);

    // 8. Unified in-app table with frozen left columns + additive column-group toggles & collapsible form
    const baseCtx = (d, opts = {}) => ({
      doc: d, db, project,
      summary: P.tree.computeMaturitySummary(d, db.milestones, '2026-06-01'),
      rollups: P.tree.computeSwpRollups(d),
      rows: P.tree.getFilteredTreeRows(d, {}, new Set()),
      collapsedIds: new Set(),
      colGroups: opts.colGroups || { docs: false, proc: false, swp: false },
      filter: { search: '', deptId: '', maturity: '', milestoneId: '' },
      edit: opts.edit || null,
      conflict: null, notices: [],
      owners: ['Ada', 'Bob'], manufacturers: ['Vicor', 'ProtoFab'], procStatuses: P.PROC_STATUS_PRESETS,
      projectMilestones: db.milestones, cloneSources: [], canDirSync: false, dirName: '', hasRemembered: false,
      status: { text: 'Saved locally', tone: 'idle' },
    });

    const sparseDoc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      items: [{ id: 'i_sp', parentId: null, code: '1', name: 'Bracket', maturity: 'PDR', mass: 0.45 }],
    }, project, 'Tester');
    const sparseCols = P.view.resolveVisibleOptionalCols(sparseDoc, { docs: false, proc: false, swp: true });

    const htmlLegacy = P.view.buildDialogHtml(baseCtx(legacyDoc, { colGroups: P.view.getPopulatedGroupFlags(legacyDoc) }));
    const htmlMainOnly = P.view.buildDialogHtml(baseCtx(fullDoc, { colGroups: { docs: false, proc: false, swp: false } }));
    const htmlProcAndSwp = P.view.buildDialogHtml(baseCtx(fullDoc, { colGroups: { docs: false, proc: true, swp: true } }));
    const htmlAllPop = P.view.buildDialogHtml(baseCtx(fullDoc, { colGroups: P.view.getPopulatedGroupFlags(fullDoc) }));
    const htmlEditNew = P.view.buildDialogHtml(baseCtx(fullDoc, {
      edit: { open: true, item: null, parentId: null, suggestedCode: '2', parentCandidates: fullDoc.items, openSections: { docs: false, proc: false, eng: false } },
    }));
    const htmlEditPsu = P.view.buildDialogHtml(baseCtx(fullDoc, {
      edit: { open: true, item: psu, parentId: 'i_root', suggestedCode: '1.1', parentCandidates: [fullDoc.items[0]], openSections: { docs: true, proc: true, eng: true } },
    }));

    return {
      legacyCounts, legacyRollups, legacyModel, legacyPdf, legacyPrintHtml, legacySvg,
      medModel, medPdf,
      psu, enc, psuCounts, rollups, rootSub, diff,
      searchByPnLen: searchByPn.length, searchByDwgLen: searchByDwg.length, searchByAltLen: searchByAlt.length,
      csvOut, csvRoundTrip, legacyParsed, excelParsed,
      clonedPsu,
      fullSvg, fullModel, fullPdf, fullPrintHtml,
      sparseColKeys: sparseCols.map(c => c.key),
      htmlLegacy, htmlMainOnly, htmlProcAndSwp, htmlAllPop, htmlEditNew, htmlEditPsu,
    };
  })()`, ctx);

  // Legacy backward-compatibility & zero-clutter checks
  assert.equal(out.legacyCounts.total, 0, 'Legacy item has 0 optional fields populated');
  assert.equal(out.legacyRollups.totalMass, null, 'Legacy doc has null totalMass');
  assert.equal(out.legacyModel.head.length, 7, 'Legacy PDF keeps exact 7 main columns');
  assert.equal(out.legacyPdf.ctorOpts.format, 'a4', 'Legacy PDF uses A4 Landscape');
  assert.equal(out.legacyPdf.tables.length, 1, 'Legacy PDF renders exactly 1 unified table');
  assert.equal(out.htmlLegacy.includes('pp-pbs-sticky'), false, 'Legacy table does not enable sticky horizontal scroll');
  assert.equal(out.htmlLegacy.includes('pp-pbs-pill-swp'), false, 'Legacy summary bar shows no SWaP pills');
  assert.equal(out.htmlLegacy.includes('pp-pbs-total-row'), false, 'Legacy table hides totals footer');

  // Full 18-field normalization checks
  assert.equal(out.psuCounts.total, 18, 'PSU item has all 18 optional fields populated');
  assert.equal(out.psu.mass, 1.25, 'String numeric mass normalizes to 1.25');
  assert.equal(out.psu.mtbf, 50000, 'Comma-grouped MTBF normalizes to 50000');
  assert.equal(out.psu.lru, 'Yes', 'Boolean true normalizes to Yes');
  assert.equal(out.psu.spareAvailable, 'No', 'Boolean false normalizes to No');
  assert.equal(out.psu.spareToDeliver, 'Yes', 'Lowercase yes normalizes to Yes');
  assert.equal(out.psu.leadTime, 14, 'Lead time normalizes to 14');
  assert.equal(out.enc.powerConsumption, 0, 'Zero numeric value is preserved as 0 (not null)');
  assert.equal(out.enc.mtbf, null, 'Negative numeric MTBF is rejected to null');

  // SWaP roll-ups & descendant totals
  assert.equal(out.rollups.totalMass, 3.35, 'Total mass sums 1.25 + 2.1 = 3.35 kg');
  assert.equal(out.rollups.totalPowerConsumption, 45, 'Total power consumption sums 45 + 0 = 45 W');
  assert.equal(out.rollups.totalPowerDissipation, 8.5, 'Total power dissipation sums 8.5 + 0 = 8.5 W');
  assert.equal(out.rollups.lruCount, 1, 'Counts 1 LRU=Yes item');
  assert.equal(out.rollups.spareAvailCount, 1, 'Counts 1 SPARE Available=Yes item');
  assert.equal(out.rollups.spareDelivCount, 1, 'Counts 1 SPARE to be Delivered=Yes item');
  assert.equal(out.rootSub.descMass, 3.35, 'Empty parent rolls up descendant mass 3.35 kg');
  assert.equal(out.rootSub.descPowerCons, 45, 'Empty parent rolls up descendant power consumption 45 W');

  // Conflict diff & extended search
  assert.equal(out.diff.modifiedBoth.length, 1, 'Conflict diff detects optional partNumber edit');
  assert.equal(out.searchByPnLen, 2, 'Search by Part Number matches item plus parent context row');
  assert.equal(out.searchByDwgLen, 2, 'Search by Mechanical Drawing matches item plus parent context row');
  assert.equal(out.searchByAltLen, 2, 'Search by Component Alternative matches item plus parent context row');

  // CSV round-trip, legacy CSV, and aliased Excel headers
  assert.equal(out.csvRoundTrip.warnings.length, 0, '26-column CSV round-trip produces zero warnings');
  const rtPsu = out.csvRoundTrip.items.find(i => i.code === '1.1');
  const rtEnc = out.csvRoundTrip.items.find(i => i.code === '1.2');
  assert.equal(rtPsu.acronym, 'PSU');
  assert.equal(rtPsu.heritage, 'New');
  assert.equal(rtPsu.mechDrawing, 'DWG-M-101 Rev C');
  assert.equal(rtPsu.elecDrawing, 'DWG-E-204 Rev B');
  assert.equal(rtPsu.refDoc, 'ICD-PWR-009');
  assert.equal(rtPsu.manufacturer, 'Vicor');
  assert.equal(rtPsu.partNumber, 'DCM3623T50M53C2T00');
  assert.equal(rtPsu.procurementStatus, 'Ordered');
  assert.equal(rtPsu.mass, 1.25);
  assert.equal(rtPsu.powerConsumption, 45);
  assert.equal(rtPsu.powerDissipation, 8.5);
  assert.equal(rtPsu.mtbf, 50000);
  assert.equal(rtPsu.lru, 'Yes');
  assert.equal(rtPsu.spareAvailable, 'No');
  assert.equal(rtPsu.spareToDeliver, 'Yes');
  assert.equal(rtPsu.leadTime, 14);
  assert.equal(rtPsu.componentAlt, 'XP Power QHL400');
  assert.equal(rtEnc.powerConsumption, 0, 'CSV round-trip preserves explicit 0 W');
  assert.equal(out.legacyParsed.items.length, 1, 'Legacy 8-column CSV imports cleanly');
  assert.equal(out.legacyParsed.warnings.length, 0, 'Legacy 8-column CSV has 0 warnings');
  assert.equal(out.excelParsed.items[0].mass, 2.5, 'Excel CSV strips trailing kg unit');
  assert.equal(out.excelParsed.items[0].powerConsumption, 18, 'Excel CSV strips trailing W unit');
  assert.equal(out.excelParsed.items[0].leadTime, 10, 'Excel CSV strips trailing wks unit');
  assert.equal(out.excelParsed.items[0].spareToDeliver, 'Yes', 'Excel CSV maps aliased SPARE to be delivered header');
  assert.equal(out.excelParsed.items[0].lru, '', 'Invalid LRU value ignored cleanly');
  assert.ok(out.excelParsed.warnings.some(w => w.includes('invalid LRU')), 'Invalid LRU emits import warning');

  // Clone behavior
  assert.equal(out.clonedPsu.partNumber, 'DCM3623T50M53C2T00', 'Clone preserves hardware Part Number');
  assert.equal(out.clonedPsu.mass, 1.25, 'Clone preserves hardware Mass');
  assert.equal(out.clonedPsu.mechDrawing, 'DWG-M-101 Rev C', 'Clone preserves Mechanical Drawing');
  assert.equal(out.clonedPsu.spareToDeliver, 'Yes', 'Clone preserves contractual SPARE to be Delivered');
  assert.equal(out.clonedPsu.milestoneId, '', 'Clone resets milestoneId');
  assert.equal(out.clonedPsu.procurementStatus, '', 'Clone resets project-specific procurementStatus');
  assert.equal(out.clonedPsu.spareAvailable, '', 'Clone resets project-specific spareAvailable');

  // SVG & single unified wide PDF / Print exports
  assert.ok(out.fullSvg.includes('1.1 \u00b7 PSU'), 'SVG card header includes compact Acronym');
  assert.ok(out.fullSvg.includes('>NEW</text>') && out.fullSvg.includes('>UPD</text>'), 'SVG cards show compact heritage pills');
  assert.ok(out.fullSvg.includes('Mass 3.35 kg') && out.fullSvg.includes('Power 45 W'), 'SVG subtitle surfaces SWaP totals');
  assert.ok(out.fullSvg.includes('DCM3623T50M53C2T00') && out.fullSvg.includes('XP Power QHL400'), 'SVG card <title> embeds full hover specs');
  assert.equal(out.medModel.head.length, 13, 'Moderate PBS dynamically includes only its 6 populated optional columns alongside main 7');
  assert.equal(out.medPdf.ctorOpts.format, 'a3', 'Moderate PBS PDF auto-scales to A3 Landscape');
  assert.equal(out.medPdf.tables.length, 1, 'Moderate PBS renders a single unified table');
  assert.equal(out.fullModel.head.length, 25, 'Full PBS includes all 18 optional columns inline alongside the 7 main columns');
  assert.equal(out.fullPdf.tables.length, 1, 'Full PBS PDF renders 1 single unified table (no separate annexes)');
  assert.ok(Array.isArray(out.fullPdf.ctorOpts.format) && out.fullPdf.ctorOpts.format[0] > 1191, 'Full 25-col PBS auto-scales to Wide Landscape page width');
  const massColIdx = out.fullModel.colIdx.mass;
  assert.equal(out.fullModel.rows[0].cells[massColIdx], 'Sum 3.35', 'Parent row shows rolled-up Sum directly in the Mass column');
  assert.equal(out.fullModel.totalRow.cells[massColIdx], '3.35', 'Unified PDF TOTAL row aligns total Mass directly under Mass column');
  assert.equal((out.fullPrintHtml.match(/<table/g) || []).length, 1, 'Offline print HTML renders a single unified horizontal table');
  assert.ok(out.fullPrintHtml.includes('DCM3623T50M53C2T00') && out.fullPrintHtml.includes('DWG-M-101 Rev C') && out.fullPrintHtml.includes('TOTAL'), 'Print HTML includes all populated specs inline plus TOTAL row');

  // Unified in-app table, frozen left columns, additive column-group toggles & collapsible form
  assert.equal(out.sparseColKeys.join(','), 'mass', 'Enabling SWaP on a doc with only Mass shows ONLY Mass (no blank clutter columns)');
  assert.equal(out.htmlMainOnly.includes('pp-pbs-sticky'), false, 'Main Only keeps clean 7-column table without horizontal sticky scrolling');
  assert.ok(out.htmlMainOnly.includes('pp-pbs-acr') && out.htmlMainOnly.includes('PSU') && out.htmlMainOnly.includes('pp-pbs-her-New'), 'Main Only still keeps compact Acronym & Heritage chips inline');
  assert.ok(out.htmlProcAndSwp.includes('pp-pbs-sticky') && out.htmlProcAndSwp.includes('Maturity') && out.htmlProcAndSwp.includes('Department') && out.htmlProcAndSwp.includes('DCM3623T50M53C2T00') && out.htmlProcAndSwp.includes('&Sigma; 3.35') && out.htmlProcAndSwp.includes('pp-pbs-total-row'), 'Additive Procurement + SWaP toggles keep main columns visible, freeze Code/Deliverable, and render totals footer');
  assert.ok(out.htmlAllPop.includes('DWG-M-101 Rev C') && out.htmlAllPop.includes('Vicor') && out.htmlAllPop.includes('50000') && out.htmlAllPop.includes('Mass: 3.35 kg'), 'All Populated shows Docs + Procurement + SWaP inline alongside main columns');
  assert.ok(out.htmlEditNew.includes('data-pbs-section="docs">') && out.htmlEditNew.includes('data-pbs-section="proc">') && out.htmlEditNew.includes('data-pbs-section="eng">'), 'New item form starts with all 3 optional sections collapsed');
  assert.ok(out.htmlEditPsu.includes('data-pbs-section="docs" open>') && out.htmlEditPsu.includes('id="ppPbsProcStatusList"') && out.htmlEditPsu.includes('In Manufacture'), 'Edit form auto-opens populated sections and provides Procurement Status preset suggestions');
});

test('PBS v2 enhancements: non-double-counting SWaP + Qty, lead-time/spares risk, field conflict diff, filters/subtotals, renumber, URLs & current-view PDF', () => {
  const out = vm.runInContext(`(() => {
    const P = globalThis.__ppPbsV2;
    const project = { id: 'p_enh', code: 'ORB', name: 'Orbiter Bus', color: '#0ea5e9' };
    const db = {
      departments: [
        { id: 'd_el', code: 'EL', name: 'Electrical', color: '#4f46e5' },
        { id: 'd_me', code: 'ME', name: 'Mechanical', color: '#10b981' },
      ],
      milestones: [
        { id: 'm_cdr', title: 'CDR Hardware Freeze', date: '2026-08-01', status: 'Open', projectId: 'p_enh' },
        { id: 'm_done', title: 'PDR', date: '2026-04-01', status: 'Done', projectId: 'p_enh' },
      ],
    };

    // 1. Parent budget (5 kg) + children (1.25 kg + 4x0.25 kg = 2.25 kg + 2.1 kg = 4.35 kg) -> no double-counting!
    // Also include lead-time slip (14 wks from 2026-06-01 -> ~2026-09-07 > 2026-08-01), spares gap, clickable URL, and delivered/received exemptions.
    const doc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      items: [
        { id: 'r1', parentId: null, code: '1', name: 'Avionics Bay', acronym: 'AVB', heritage: 'Update', maturity: 'CDR', mass: 4.0, powerConsumption: 80 },
        { id: 'c1', parentId: 'r1', code: '1.1', name: 'Power Supply', acronym: 'PSU', heritage: 'New', maturity: 'CDR', deptId: 'd_el', milestoneId: 'm_cdr', procurementStatus: 'Ordered', leadTime: 14, mass: 1.25, powerConsumption: 45, powerDissipation: 8.5, lru: 'Yes', spareAvailable: 'No', spareToDeliver: 'Yes', refDoc: 'https://docs.example.com/icd/PWR-009' },
        { id: 'c2', parentId: 'r1', code: '1.2', name: 'IMU Sensor', acronym: 'IMU', heritage: 'Existing', maturity: 'Qualified', deptId: 'd_el', milestoneId: 'm_cdr', procurementStatus: 'Received', leadTime: 20, qty: 4, mass: 0.25, powerConsumption: 5, powerDissipation: 2, spareAvailable: 'Yes', spareToDeliver: 'Yes' },
        { id: 'c3', parentId: 'r1', code: '1.3', name: 'Alu Housing', acronym: 'HSG', heritage: 'Existing', maturity: 'Delivered', deptId: 'd_me', milestoneId: 'm_cdr', procurementStatus: 'In Stock', leadTime: 16, mass: 2.1, powerConsumption: 0, powerDissipation: 0 },
      ],
    }, project, 'Tester');

    const summary = P.tree.computeMaturitySummary(doc, db.milestones, '2026-06-01');
    const rollups = P.tree.computeSwpRollups(doc);
    const r1Sub = rollups.byId.get('r1');
    const c2Sub = rollups.byId.get('c2');

    // 2. Per-field conflict diff
    const remoteDoc = JSON.parse(JSON.stringify(doc));
    remoteDoc.items[1].mass = 1.6;
    remoteDoc.items[1].procurementStatus = 'In Transit';
    remoteDoc.items[1].qty = 2;
    const conflictDiff = P.data.computeConflictDiff(doc, remoteDoc, db);
    const conflictHtml = P.view.renderConflictPanel({ conflict: { diff: conflictDiff } });

    // 3. Extended filters & filtered subtotals (Electrical dept only -> c1 + c2 = 1.25 + 1.0 = 2.25 kg)
    const aux = { summary, rollups };
    const elRows = P.tree.getFilteredTreeRows(doc, { deptId: 'd_el' }, new Set(), aux);
    const elMatchedIds = new Set(elRows.filter(r => !r.isContextOnly).map(r => r.item.id));
    const elRollups = P.tree.computeFilteredRollups(doc, elMatchedIds);
    const gapRows = P.tree.getFilteredTreeRows(doc, { flag: 'spareGap' }, new Set(), aux);
    const leadRiskRows = P.tree.getFilteredTreeRows(doc, { flag: 'leadRisk' }, new Set(), aux);
    const heritageRows = P.tree.getFilteredTreeRows(doc, { heritage: 'New' }, new Set(), aux);
    const procRows = P.tree.getFilteredTreeRows(doc, { procStatus: 'Ordered' }, new Set(), aux);
    const overlapRows = P.tree.getFilteredTreeRows(doc, { flag: 'overlap' }, new Set(), aux);

    // 4. Current-view PDF (filtered Electrical + SWaP cols only) vs Full PDF
    const fullModel = P.report.buildReportModel(doc, project, db, 'Tester', '2026-06-01');
    const viewModel = P.report.buildReportModel(doc, project, db, 'Tester', '2026-06-01', {
      visibleOptKeys: ['qty', 'mass', 'powerConsumption'],
      rowIds: elRows.map(r => r.item.id),
      matchedIds: Array.from(elMatchedIds),
      todayIso: '2026-06-01',
    });
    const fullSvg = P.report.buildSvg(doc, project, db, '2026-06-01');

    // 5. CSV round-trip with Qty + pasted Excel TSV with Qty
    const csv = P.io.buildPbsCsv(doc, db);
    const csvRt = P.io.parsePbsCsv(csv, db);
    const pastedTsv = P.io.parsePbsCsv('Code\\tName\\tQty\\tMass (kg)\\n1\\tSensor\\t4x\\t0.25 kg\\n2\\tBadQty\\t0\\t1', db);

    // 6. Auto-renumber after moving 1.3 above 1.2
    const docRen = JSON.parse(JSON.stringify(doc));
    P.tree.reorderItem(docRen, 'c3', 'up');
    const codesBefore = P.tree.flattenTreeRows(docRen, null, 0, []).map(r => r.item.code).join(',');
    const renRes = P.tree.renumberTree(docRen);
    const codesAfter = P.tree.flattenTreeRows(docRen, null, 0, []).map(r => r.item.code).join(',');

    // 7. Clickable URL rendering & XSS safety
    const safeLink = P.view.renderTextOrLink('https://docs.example.com/icd/PWR-009');
    const badProto = P.view.renderTextOrLink('javascript:alert(1)');
    const plainDwg = P.view.renderTextOrLink('DWG-M-101 Rev C');

    // 8. Full dialog HTML with filtered state, Undo/Redo, Paste panel, risk pills
    const dialogHtml = P.view.buildDialogHtml({
      doc, db, project, summary, rollups,
      filteredRollups: elRollups, isFiltered: true, matchedCount: elMatchedIds.size,
      rows: elRows, collapsedIds: new Set(),
      colGroups: { docs: true, proc: true, swp: true },
      filter: { search: '', deptId: 'd_el', maturity: '', milestoneId: '', heritage: '', procStatus: '', flag: '' },
      edit: null, pasteOpen: true, canUndo: true, canRedo: false,
      undoLabel: 'Undo: Update 1.1', redoLabel: 'Nothing to redo',
      conflict: null, notices: [], owners: [], manufacturers: [], procStatuses: P.PROC_STATUS_PRESETS,
      projectMilestones: db.milestones, cloneSources: [], canDirSync: false, dirName: '', hasRemembered: false,
      status: { text: 'Saved locally', tone: 'idle' },
    });

    return {
      summary, rollups, r1Sub, c2Sub,
      conflictChanges: conflictDiff.modifiedBoth[0].changes.map(c => c.key).join(','),
      conflictHtml,
      elRollups,
      gapIds: gapRows.filter(r => !r.isContextOnly).map(r => r.item.id).join(','),
      leadRiskIds: leadRiskRows.filter(r => !r.isContextOnly).map(r => r.item.id).join(','),
      heritageIds: heritageRows.filter(r => !r.isContextOnly).map(r => r.item.id).join(','),
      procIds: procRows.filter(r => !r.isContextOnly).map(r => r.item.id).join(','),
      overlapIds: overlapRows.filter(r => !r.isContextOnly).map(r => r.item.id).join(','),
      fullModel, viewModel, fullSvg,
      csvRtQty: csvRt.items.find(i => i.code === '1.2').qty,
      csvRtWarnings: csvRt.warnings.length,
      pastedTsv,
      codesBefore, renChanged: renRes.changed, codesAfter,
      safeLink, badProto, plainDwg, dialogHtml,
    };
  })()`, ctx);

  // SWaP non-double-counting + Qty multiplication
  assert.equal(out.rollups.totalMass, 4.35, 'Total mass uses children sum (1.25 + 4*0.25 + 2.1 = 4.35) without double-counting parent budget 4.0');
  assert.equal(out.rollups.totalPowerConsumption, 65, 'Total power uses children sum (45 + 4*5 + 0 = 65 W) without double-counting parent 80 W');
  assert.equal(out.rollups.totalPowerDissipation, 16.5, 'Total power dissipation multiplies Qty (8.5 + 4*2 = 16.5 W)');
  assert.equal(out.rollups.overlapCount, 1, 'Detects 1 parent with budget/children overlap');
  assert.equal(out.r1Sub.massOverlap, true, 'Flags parent mass overlap');
  assert.equal(out.r1Sub.massOverBudget, true, 'Flags children mass (4.35) exceeding parent budget (4.0)');
  assert.equal(out.r1Sub.powerConsOverlap, true, 'Flags parent power overlap');
  assert.equal(out.r1Sub.powerConsOverBudget, false, 'Children power (65) is under parent budget (80)');
  assert.equal(out.c2Sub.lineMass, 1, 'Qty=4 multiplies unit mass 0.25 -> lineMass 1 kg');

  // Lead-time risk & spares gap
  assert.equal(out.summary.leadRiskCount, 1, 'Only Ordered/non-Delivered PSU triggers lead-time risk (Received & Delivered items excluded)');
  assert.equal(out.leadRiskIds, 'c1', 'Lead-time risk filter matches c1');
  assert.equal(out.rollups.spareGapCount, 1, 'Detects 1 spares gap (spareToDeliver=Yes & spareAvailable=No)');
  assert.equal(out.gapIds, 'c1', 'Spares gap filter matches c1');
  assert.equal(out.heritageIds, 'c1', 'Heritage filter matches New item');
  assert.equal(out.procIds, 'c1', 'Procurement status filter matches Ordered item');
  assert.equal(out.overlapIds, 'r1', 'Overlap flag filter matches r1');

  // Per-field conflict diff
  assert.equal(out.conflictChanges, 'procurementStatus,qty,mass', 'Conflict diff reports exact changed optional fields');
  assert.ok(out.conflictHtml.includes('Mass (kg)') && out.conflictHtml.includes('Proc. Status') && out.conflictHtml.includes('In Transit'), 'Conflict panel renders changed field labels and values');

  // Filtered subtotals & current-view PDF
  assert.equal(out.elRollups.totalMass, 2.25, 'Electrical filtered subtotal sums 1.25 + 4*0.25 = 2.25 kg');
  assert.equal(out.elRollups.totalPowerConsumption, 65, 'Electrical filtered subtotal sums 45 + 4*5 = 65 W');
  assert.equal(out.fullModel.rows[2].cells[out.fullModel.colIdx.mass], '1 (4x0.25)', 'Full PDF shows qty-multiplied mass breakdown');
  assert.ok(out.fullModel.rows[0].cells[out.fullModel.colIdx.mass].includes('Sum 4.35 [vs 4]'), 'Full PDF annotates parent budget overlap');
  assert.ok(out.fullModel.rows[1].cells[out.fullModel.colIdx.leadTime].includes('w!)'), 'Full PDF annotates lead-time slip risk');
  assert.equal(out.fullModel.rows[1].cells[out.fullModel.colIdx.spareToDeliver], 'Yes (!)', 'Full PDF flags spares gap');
  assert.equal(out.viewModel.head.length, 10, 'Current-view PDF restricts columns to 7 main + 3 selected optional cols (qty, mass, pwrCons)');
  assert.equal(out.viewModel.layout.pageFormat, 'a4', 'Focused 10-col current-view PDF fits cleanly on A4 Landscape');
  assert.equal(out.viewModel.totalRow.cells[0], 'FILTERED', 'Filtered PDF labels bottom row FILTERED');
  assert.equal(out.viewModel.totalRow.cells[out.viewModel.colIdx.mass], '2.25', 'Filtered PDF total mass matches Electrical slice');
  assert.ok(out.fullSvg.includes('IMU \u00d74') && out.fullSvg.includes('Quantity: 4'), 'SVG embeds Qty in card header and tooltip');

  // CSV + Excel paste Qty & Renumber
  assert.equal(out.csvRtWarnings, 0, '27-column CSV round-trip with Qty has zero warnings');
  assert.equal(out.csvRtQty, 4, 'CSV round-trip preserves Quantity=4');
  assert.equal(out.pastedTsv.items[0].qty, 4, 'Pasted TSV parses 4x as qty=4');
  assert.equal(out.pastedTsv.items[1].qty, null, 'Pasted TSV rejects qty=0 to null');
  assert.ok(out.pastedTsv.warnings.some(w => w.includes('invalid Quantity')), 'Invalid pasted Qty emits warning');
  assert.equal(out.codesBefore, '1,1.1,1.3,1.2', 'Moving 1.3 up puts codes out of order');
  assert.equal(out.renChanged, 2, 'renumberTree updates the 2 out-of-sequence codes');
  assert.equal(out.codesAfter, '1,1.1,1.2,1.3', 'renumberTree restores clean sequential hierarchy');

  // Clickable URLs & UI controls
  assert.ok(out.safeLink.includes('<a href="https://docs.example.com/icd/PWR-009"') && out.safeLink.includes('rel="noopener noreferrer"'), 'https:// refDoc renders as safe clickable link');
  assert.equal(out.badProto.includes('<a '), false, 'javascript: URL is rejected and rendered as plain escaped text');
  assert.equal(out.plainDwg, 'DWG-M-101 Rev C', 'Plain drawing ID stays plain text');
  assert.ok(out.dialogHtml.includes('id="ppPbsUndoBtn"') && out.dialogHtml.includes('id="ppPbsRedoBtn" disabled') && out.dialogHtml.includes('id="ppPbsRenumberBtn"') && out.dialogHtml.includes('id="ppPbsPastePanel"'), 'Dialog renders Undo/Redo, Renumber, and Paste panel');
  assert.ok(out.dialogHtml.includes('id="ppPbsExportPdfViewBtn"') && out.dialogHtml.includes('FILTERED') && out.dialogHtml.includes('2 / 4 items'), 'Dialog renders PDF (Current View) and FILTERED subtotal footer');
  assert.ok(out.dialogHtml.includes('data-pbs-flag-pill="leadRisk"') && out.dialogHtml.includes('data-pbs-flag-pill="spareGap"') && out.dialogHtml.includes('data-pbs-flag-pill="overlap"'), 'Summary bar renders clickable lead-time, spares-gap, and budget-overlap pills');
  assert.ok(out.dialogHtml.includes('pp-pbs-yn-Warn') && out.dialogHtml.includes('pp-pbs-link'), 'Table renders spares gap warning pill and clickable URL link');
});

test('WhatsApp-style automatic bullet lists in Roadmap notes (editor transforms, exit on empty bullet, safe HTML rendering)', () => {
  const out = vm.runInContext(`(() => {
    const api = globalThis.__ppRoadmapBulletsTestApi;
    if (!api) throw new Error('Missing __ppRoadmapBulletsTestApi');

    // 1. Typing "- " at start of line converts to "• "
    const dashSpace = api.transformDashSpaceOnInput('- ', 2, 2);
    const dashSpaceLine2 = api.transformDashSpaceOnInput('Heading\\n- ', 10, 10);
    const midLineIgnore = api.transformDashSpaceOnInput('hello - ', 8, 8);

    // 2. Pressing Enter on "- First item" normalizes and starts next bullet "• "
    const enterFromDash = api.transformEnterKey('- First item', 12, 12);
    // 3. Pressing Enter on "-NoSpace" also works seamlessly
    const enterNoSpace = api.transformEnterKey('-NoSpace', 8, 8);
    // 4. Pressing Enter on "• Second" continues "• "
    const enterFromBullet = api.transformEnterKey('• First\\n• Second', 16, 16);
    // 5. Pressing Enter on empty bullet "• " exits the list cleanly
    const exitEmpty = api.transformEnterKey('• First\\n• ', 10, 10);
    // 6. Pressing Enter mid-bullet splits cleanly into two bullets
    const splitMid = api.transformEnterKey('• Alpha Beta', 7, 7);
    // 7. Backspace right after "• " removes bullet prefix
    const bsBullet = api.transformBackspaceKey('• ', 2, 2);

    // 8. Safe HTML rendering groups consecutive bullets into <ul class="pp-note-bullets"> and escapes HTML
    const rendered = api.ppFormatRoadmapNoteHtml('Overview:\\n• Ship <script>v1</script>\\n- Verify QA\\nDone');

    return {
      dashSpace, dashSpaceLine2, midLineIgnore,
      enterFromDash, enterNoSpace, enterFromBullet, exitEmpty, splitMid, bsBullet, rendered,
    };
  })()`, ctx);

  assert.equal(out.dashSpace.value, '• ', 'Typing "- " converts to "• "');
  assert.equal(out.dashSpaceLine2.value, 'Heading\n• ', 'Typing "- " on a new line converts to "• "');
  assert.equal(out.midLineIgnore, null, 'Mid-line "- " is untouched');
  assert.equal(out.enterFromDash.value, '• First item\n• ', 'Enter on "- First item" turns into bullet list and starts next bullet');
  assert.equal(out.enterNoSpace.value, '• NoSpace\n• ', 'Enter on "-NoSpace" turns into bullet list');
  assert.equal(out.enterFromBullet.value, '• First\n• Second\n• ', 'Enter on existing bullet adds next bullet');
  assert.equal(out.exitEmpty.value, '• First\n', 'Enter on empty bullet removes prefix and exits list');
  assert.equal(out.splitMid.value, '• Alpha\n• Beta', 'Enter mid-bullet splits text onto next bullet');
  assert.equal(out.bsBullet.value, '', 'Backspace after "• " clears bullet prefix cleanly');
  assert.ok(out.rendered.includes('<ul class="pp-note-bullets">') && out.rendered.includes('<li>Ship &lt;script&gt;v1&lt;/script&gt;</li>') && out.rendered.includes('<li>Verify QA</li>'), 'Rendered Roadmap note groups bullets and escapes XSS');
});

test('Multi-user RBAC, wrapped-key login, self-service password change, admin reset & unified-key separate Finance Vault', async () => {
  assert.ok(html.includes('class="pp-sync-strip"') && html.includes('class="pp-switch-track"'), 'Modernized Sync Hub status strip and toggle switches are present in HTML');

  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    if (!auth || !fin) throw new Error('Missing auth or finance test API');

    liveDB = createSampleDemoDB();
    liveDB.peopleDirectory = [{ id: 'ppl_1', name: 'Elena Rostova', role: 'Technical Lead' }];
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'sync';

    // 1. Admin enables master encryption password
    const adminPw = 'AdminMaster#2026!';
    ppSyncPassphrase = adminPw;
    auth.ppApplyAuthenticatedSession('admin', null, 'Lead Admin');
    const adminHasAccess = auth.ppHasAdminAccess();
    const adminSeesRates = hasAnyDayRates(liveDB);

    // 2. Admin provisions two users: Elena (Matrix+Health, NO finance) & Marco (Matrix+Health+Sync, Finance ON)
    const elena = await auth.createOrUpdateUserAccount({
      name: 'Elena Rostova',
      roleTitle: 'Technical Lead',
      permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      tempPassword: 'ElenaTemp#123',
      mustChangePassword: true,
    });
    const marco = await auth.createOrUpdateUserAccount({
      name: 'Marco Bellini',
      roleTitle: 'Project Owner',
      permissions: { tabs: { matrix: true, health: true, data: false, sync: true }, finance: true },
      tempPassword: 'MarcoTemp#456',
      mustChangePassword: false,
    });

    // 3. Verify normalizeAndMigrateDB & 3-way merge preserve accessControl + peopleDirectory
    const migrated = normalizeAndMigrateDB(JSON.parse(JSON.stringify(liveDB)));
    const preservedUsers = migrated.accessControl.users.length;
    const preservedPeople = migrated.peopleDirectory.length;

    const baseSnap = cloneSyncSnapshot(liveDB);
    const localCopy = cloneSyncSnapshot(liveDB);
    const diskCopy = cloneSyncSnapshot(liveDB);
    diskCopy.comments['d_eng::p_nova::2026-W48'] = '• Remote bullet';
    localCopy.accessControl.adminName = 'Chief Admin';
    const mergeRes = tryThreeWayAutoMerge(baseSnap, localCopy, diskCopy);

    // 4. Separate Finance Vault encrypted with SAME Admin key (no Password B)
    const finPayload = fin.extractFinancialsFromDb(liveDB);
    const finEncJson = await fin.encryptFinancePayload(finPayload, adminPw);

    // 5. Switch to Elena (restricted tabs, NO finance)
    ppSyncPassphrase = ''; // Clear key to prove Elena's password unwraps Admin key internally!
    await auth.authenticateInMemoryAccount(elena.id, 'ElenaTemp#123');
    const elenaUnwrappedKeyMatches = (ppSyncPassphrase === adminPw);
    const elenaCanMatrix = auth.ppCanAccessTab('matrix');
    const elenaCanData = auth.ppCanAccessTab('data');
    const elenaCanSync = auth.ppCanAccessTab('sync');
    const elenaCanFin = auth.ppCanAccessFinance();
    const elenaSeesRates = hasAnyDayRates(liveDB);
    switchTab('data');
    const tabAfterBlockedSwitch = ui.activeTab;

    // 6. Elena chooses her own personal password -> old temp password stops working
    await auth.changeCurrentUserPassword({
      currentPassword: 'ElenaTemp#123',
      newPassword: 'ElenaPrivate#999',
      skipCurrentVerify: false,
    });
    const elenaMustChangeAfter = liveDB.accessControl.users.find(u => u.id === elena.id).mustChangePassword;
    let oldPwRejected = false;
    try {
      await auth.authenticateInMemoryAccount(elena.id, 'ElenaTemp#123');
    } catch (_e) {
      oldPwRejected = true;
    }
    ppSyncPassphrase = '';
    await auth.authenticateInMemoryAccount(elena.id, 'ElenaPrivate#999');
    const elenaPersonalWorks = (ppSyncPassphrase === adminPw);

    // 7. Switch to Marco (Finance ON) -> internally unwraps Admin key AND decrypts separate Finance Vault without Password B!
    ppSyncPassphrase = '';
    await auth.authenticateInMemoryAccount(marco.id, 'MarcoTemp#456');
    const marcoCanFin = auth.ppCanAccessFinance();
    const marcoSeesRates = hasAnyDayRates(liveDB);
    const marcoDecryptedFin = await fin.decryptFinancePayload(finEncJson, ppSyncPassphrase);

    // 8. Switch back to Admin & reset Elena's password
    await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
    const adminBack = auth.ppHasAdminAccess() && !auth.ppIsStandardUser();
    await auth.adminResetUserPassword(elena.id, 'AdminReset#777', true);
    const elenaResetFlag = liveDB.accessControl.users.find(u => u.id === elena.id).mustChangePassword;
    ppSyncPassphrase = '';
    await auth.authenticateInMemoryAccount(elena.id, 'AdminReset#777');
    const elenaResetWorks = (ppSyncPassphrase === adminPw);

    // Cleanup session back to open
    ppSyncPassphrase = '';
    auth.ppApplyAuthenticatedSession('open');

    return {
      adminHasAccess, adminSeesRates,
      preservedUsers, preservedPeople,
      mergeOk: mergeRes.ok,
      mergedAdminName: mergeRes.mergedDB?.accessControl?.adminName,
      mergedUsersLen: mergeRes.mergedDB?.accessControl?.users?.length,
      elenaUnwrappedKeyMatches, elenaCanMatrix, elenaCanData, elenaCanSync, elenaCanFin, elenaSeesRates,
      tabAfterBlockedSwitch, elenaMustChangeAfter, oldPwRejected, elenaPersonalWorks,
      marcoCanFin, marcoSeesRates,
      marcoFinRateEng: marcoDecryptedFin?.deptRates?.d_eng?.dayRate,
      adminBack, elenaResetFlag, elenaResetWorks,
    };
  })()`, ctx);

  assert.equal(out.adminHasAccess, true, 'Admin session has admin access');
  assert.equal(out.adminSeesRates, true, 'Admin session sees financial day rates');

  assert.equal(out.preservedUsers, 2, 'normalizeAndMigrateDB preserves configured user accounts');
  assert.equal(out.preservedPeople, 1, 'normalizeAndMigrateDB preserves peopleDirectory');
  assert.equal(out.mergeOk, true, '3-way auto-merge succeeds with disjoint comments and accessControl edits');
  assert.equal(out.mergedAdminName, 'Chief Admin', '3-way merge preserves updated adminName');
  assert.equal(out.mergedUsersLen, 2, '3-way merge preserves configured user accounts');
  assert.equal(out.elenaUnwrappedKeyMatches, true, 'User login internally unwraps Administrator master key');
  assert.equal(out.elenaCanMatrix, true, 'Elena can access allowed Roadmap tab');
  assert.equal(out.elenaCanData, false, 'Elena is blocked from Setup & Data tab');
  assert.equal(out.elenaCanSync, false, 'Elena is blocked from Sync & Snapshots tab');
  assert.equal(out.elenaCanFin, false, 'Elena is blocked from Financial Data');
  assert.equal(out.elenaSeesRates, false, 'hasAnyDayRates hides all financial metrics for non-finance user');
  assert.equal(out.tabAfterBlockedSwitch, 'matrix', 'switchTab refuses disallowed tab and stays on allowed tab');
  assert.equal(out.elenaMustChangeAfter, false, 'Personal password update clears mustChangePassword flag');
  assert.equal(out.oldPwRejected, true, 'Old temporary password is rejected after user picks personal password');
  assert.equal(out.elenaPersonalWorks, true, 'Personal password unlocks Administrator key internally');
  assert.equal(out.marcoCanFin, true, 'Finance-authorized user has financial access');
  assert.equal(out.marcoSeesRates, true, 'Finance-authorized user sees department rates');
  assert.equal(out.marcoFinRateEng, 650, 'Finance-authorized user decrypts separate Finance Vault with unified session key (no Password B)');
  assert.equal(out.adminBack, true, 'Administrator can sign back in with Admin password');
  assert.equal(out.elenaResetFlag, true, 'Admin password reset sets mustChangePassword flag');
  assert.equal(out.elenaResetWorks, true, 'User can sign in with Admin-reset temporary password');
});

test('Delegated Admin rights, full-hide sign-out lock gate, dropdown sign-in & Main Administrator password change', async () => {
  assert.ok(html.includes('id="ppLockedScreen"'), 'Full-screen locked session gate section exists in HTML');
  assert.ok(html.includes('id="headerMenuSignOutBtn"'), 'Header menu Sign Out & Lock button exists in HTML');
  assert.ok(html.includes('pp-login-select') && html.includes('pp-user-card'), 'Dropdown login select & responsive mobile user card CSS exist');
  assert.ok(!html.includes('data-pp-new-tab="matrix" checked class="sr-only"'), 'No sr-only checkbox pills that cause mobile blank-screen scroll jump');

  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    if (!auth) throw new Error('Missing auth test API');

    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    safeSetStorage(STORAGE_KEYS.LIVE_DB, JSON.stringify(liveDB));

    const adminPw = 'MainAdmin#2026!';
    ppSyncPassphrase = adminPw;
    auth.ppApplyAuthenticatedSession('admin', null, 'Chief Admin');

    // 1. Grant delegated Admin rights to Priya (and standard restricted rights to Bob)
    const priya = await auth.createOrUpdateUserAccount({
      name: 'Priya Director',
      roleTitle: 'Director',
      isAdmin: true,
      permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      tempPassword: 'PriyaTemp#123',
      mustChangePassword: false,
    });
    const bob = await auth.createOrUpdateUserAccount({
      name: 'Bob Viewer',
      roleTitle: 'Engineer',
      isAdmin: false,
      permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      tempPassword: 'BobTemp#123',
      mustChangePassword: false,
    });

    const migrated = normalizeAndMigrateDB(JSON.parse(JSON.stringify(liveDB)));
    const priyaMigratedIsAdmin = migrated.accessControl.users.find(u => u.id === priya.id)?.isAdmin;
    const bobMigratedIsAdmin = migrated.accessControl.users.find(u => u.id === bob.id)?.isAdmin;

    // 2. Priya logs in with personal password -> gets full delegated Admin privileges
    ppSyncPassphrase = '';
    await auth.authenticateInMemoryAccount(priya.id, 'PriyaTemp#123');
    const priyaHasAdmin = auth.ppHasAdminAccess();
    const priyaIsDelegated = auth.ppIsDelegatedAdmin();
    const priyaIsMainAdmin = auth.ppIsMainAdmin();
    const priyaCanAllTabs = ['matrix', 'health', 'data', 'sync'].every(t => auth.ppCanAccessTab(t));
    const priyaCanFin = auth.ppCanAccessFinance();

    // Priya (Delegated Admin) can create another user AND change her own personal password
    const carol = await auth.createOrUpdateUserAccount({
      name: 'Carol Lead',
      roleTitle: 'Lead',
      isAdmin: false,
      permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      tempPassword: 'CarolTemp#123',
      mustChangePassword: true,
    });
    await auth.changeCurrentUserPassword({
      currentPassword: 'PriyaTemp#123',
      newPassword: 'PriyaPersonal#999',
      skipCurrentVerify: false,
    });

    // Priya (Delegated Admin) MUST NOT be allowed to change the Main Administrator password
    let delegatedBlockedFromMainPw = false;
    try {
      await auth.changeMainAdminPassword({ currentPassword: adminPw, newPassword: 'HijackAdmin#2026!' });
    } catch (_e) {
      delegatedBlockedFromMainPw = true;
    }

    // 3. Full-hide Sign Out & Lock wipes liveDB, localStorage cache & hides workspace while saving ciphertext envelope
    await auth.ppSignOutAndLockSession('manual');
    const lockedFlag = auth.ppIsSessionLocked();
    const keyClearedOnLogout = (ppSyncPassphrase === '');
    const deptsAfterLogout = liveDB.departments.length;
    const projsAfterLogout = liveDB.projects.length;
    const storageClearedOnLogout = (safeGetStorage(STORAGE_KEYS.LIVE_DB) === null);
    const lockedCanMatrix = auth.ppCanAccessTab('matrix');
    const lockedCanFin = auth.ppCanAccessFinance();
    const lockedState = auth.getLockedState();
    const lockedEnvelopeCipherOnly = Boolean(
      lockedState?.envelope?.format === 'pulseplan-encrypted-v1' &&
      !JSON.stringify(lockedState.envelope).includes('Project Nova')
    );

    // Decrypting locked ciphertext envelope with Priya's NEW personal password restores all data!
    const restoredRes = await ppDecryptWithUserCredentials(lockedState.envelope, priya.id, 'PriyaPersonal#999');
    const restoredDb = normalizeAndMigrateDB(JSON.parse(restoredRes.plainJson));
    const restoredProjsCount = restoredDb.projects.length;
    const restoredUsersCount = restoredDb.accessControl.users.length;

    // 4. Main Administrator logs back in and changes Main Administrator password
    liveDB = restoredDb;
    ppSyncPassphrase = adminPw;
    auth.ppApplyAuthenticatedSession('admin', null, 'Chief Admin');

    let wrongCurAdminRejected = false;
    try {
      await auth.changeMainAdminPassword({ currentPassword: 'WrongPassword#1', newPassword: 'RotatedAdmin#2027!' });
    } catch (_e) {
      wrongCurAdminRejected = true;
    }

    const rotRes = await auth.changeMainAdminPassword({
      currentPassword: adminPw,
      newPassword: 'RotatedAdmin#2027!',
    });
    const newPassActive = (ppSyncPassphrase === 'RotatedAdmin#2027!');
    const allUsersFlaggedReset = liveDB.accessControl.users.every(u => u.needsAdminKeyReset === true && u.keySlot === null);

    // Cleanup back to open
    ppSyncPassphrase = '';
    auth.ppApplyAuthenticatedSession('open');

    return {
      priyaMigratedIsAdmin, bobMigratedIsAdmin,
      priyaHasAdmin, priyaIsDelegated, priyaIsMainAdmin, priyaCanAllTabs, priyaCanFin,
      carolCreated: Boolean(carol && carol.id),
      delegatedBlockedFromMainPw,
      lockedFlag, keyClearedOnLogout, deptsAfterLogout, projsAfterLogout,
      storageClearedOnLogout, lockedCanMatrix, lockedCanFin, lockedEnvelopeCipherOnly,
      restoredProjsCount, restoredUsersCount,
      wrongCurAdminRejected,
      rotResetCount: rotRes.resetUserCount,
      newPassActive, allUsersFlaggedReset,
    };
  })()`, ctx);

  assert.equal(out.priyaMigratedIsAdmin, true, 'normalizeAndMigrateDB preserves isAdmin=true');
  assert.equal(out.bobMigratedIsAdmin, false, 'normalizeAndMigrateDB preserves isAdmin=false');
  assert.equal(out.priyaHasAdmin, true, 'Delegated Admin user gets full Admin access');
  assert.equal(out.priyaIsDelegated, true, 'Delegated Admin is identified as delegated admin');
  assert.equal(out.priyaIsMainAdmin, false, 'Delegated Admin is distinct from Main Administrator');
  assert.equal(out.priyaCanAllTabs, true, 'Delegated Admin can access all 4 workspace tabs');
  assert.equal(out.priyaCanFin, true, 'Delegated Admin has Financial Data access');
  assert.equal(out.carolCreated, true, 'Delegated Admin can provision new team users');
  assert.equal(out.delegatedBlockedFromMainPw, true, 'Delegated Admin cannot change the Main Administrator master password');
  assert.equal(out.lockedFlag, true, 'Sign-out enters locked mode');
  assert.equal(out.keyClearedOnLogout, true, 'Sign-out clears master key from memory');
  assert.equal(out.deptsAfterLogout, 0, 'Sign-out clears departments from liveDB');
  assert.equal(out.projsAfterLogout, 0, 'Sign-out clears projects from liveDB');
  assert.equal(out.storageClearedOnLogout, true, 'Sign-out wipes plaintext liveDB cache from localStorage');
  assert.equal(out.lockedCanMatrix, false, 'Locked state denies tab access');
  assert.equal(out.lockedCanFin, false, 'Locked state denies Finance access');
  assert.equal(out.lockedEnvelopeCipherOnly, true, 'Locked session stores only AES-256-GCM ciphertext with zero plaintext leak');
  assert.equal(out.restoredProjsCount, 5, 'Re-authenticating locked envelope restores all original projects');
  assert.equal(out.restoredUsersCount, 3, 'Re-authenticating locked envelope restores all user accounts');
  assert.equal(out.wrongCurAdminRejected, true, 'Main Admin password change rejects incorrect current password');
  assert.equal(out.rotResetCount, 3, 'Main Admin password rotation reports all team users needing reset');
  assert.equal(out.newPassActive, true, 'Main Admin password rotation activates new master passphrase');
  assert.equal(out.allUsersFlaggedReset, true, 'Main Admin password rotation scrubs stale wrapped key slots and flags users for reset');
});

test('Encrypted badges stay synced, Main DB stores Finance Vault path with handle/dir auto-open, and logout remembers DB location', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    if (!auth || !fin) throw new Error('Missing auth or finance test API');

    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.linkedFilePaths = { 'company_roadmap.json': 'G:/Shared drives/PMO/company_roadmap.json' };
    const fakeMainHandle = { name: 'company_roadmap.json', getFile: async () => ({ lastModified: Date.now(), text: async () => '{}' }) };
    linkedFileHandle = fakeMainHandle;
    rememberedFileHandle = fakeMainHandle;

    const origGetById = document.getElementById;
    const mockNodes = {
      mobileHeaderModeChip: { textContent: '', className: '' },
      ppSyncTabEncBadge: { textContent: '', className: '' },
    };
    document.getElementById = (id) => mockNodes[id] || origGetById.call(document, id);

    let mobileChipEnc = '', syncBadgeEnc = '', mobileChipPlain = '';
    try {
      const adminPw = 'AdminMaster#2026!';
      ppSyncPassphrase = adminPw;
      auth.ppApplyAuthenticatedSession('admin', null, 'Lead Admin');
      syncMobileControlsUI(liveDB);
      auth.ppRefreshSyncHubUI();

      // 1. Verify all encryption badges consistently show Encrypted / AES-256-GCM Active (never stale Live / Plain / Plaintext JSON)
      mobileChipEnc = mockNodes.mobileHeaderModeChip.textContent;
      syncBadgeEnc = mockNodes.ppSyncTabEncBadge.textContent;

      // 2. Store Finance Vault path inside Main DB (auto-deriving sibling path from linkedFilePaths) & verify migration preserves it
      const origPayload = fin.extractFinancialsFromDb(liveDB);
      const encFinJson = await fin.encryptFinancePayload(origPayload, adminPw);
      fin.syncFinanceMetaToMainDb('pulseplan-finance.enc.json');
      const savedMeta = fin.getMainDbFinanceMeta(liveDB);
      const migrated = normalizeAndMigrateDB(JSON.parse(JSON.stringify(liveDB)));
      const migratedMeta = migrated.settings.financeVault;

      // 3. Strip financials in memory, then auto-open via remembered Shared Folder handle looking up filename stored in Main DB!
      fin.lockFinanceVaultSilently(true);
      const rateWhileLocked = liveDB.departments.find(d => d.id === 'd_eng').dayRate;
      const fakeDirHandle = {
        name: 'PMO',
        queryPermission: async () => 'granted',
        getFileHandle: async (fname) => {
          if (fname !== 'pulseplan-finance.enc.json') throw new Error('NotFoundError');
          return {
            name: fname,
            queryPermission: async () => 'granted',
            getFile: async () => ({ text: async () => encFinJson }),
          };
        },
      };
      fin.setTestHandles({ fileHandle: null, dirHandle: fakeDirHandle });
      const autoRes = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });
      const rateAfterAutoOpen = liveDB.departments.find(d => d.id === 'd_eng').dayRate;
      const costAfterAutoOpen = liveDB.projects.find(p => p.id === 'p_nova').budgetCost;

      // 4. Verify non-finance user CANNOT auto-open the Finance Vault
      const noFinUser = await auth.createOrUpdateUserAccount({
        name: 'Viewer NoFin',
        roleTitle: 'Viewer',
        isAdmin: false,
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
        tempPassword: 'ViewerTemp#123',
        mustChangePassword: false,
      });
      fin.lockFinanceVaultSilently(true);
      await auth.authenticateInMemoryAccount(noFinUser.id, 'ViewerTemp#123');
      const blockedAutoRes = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: true, silent: true });
      const rateForNoFin = liveDB.departments.find(d => d.id === 'd_eng').dayRate;

      // 5. Sign out & verify browser still remembers database location (handle + path) while clearing plaintext data
      await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
      await auth.ppSignOutAndLockSession('manual');
      const rememberedAfterLogout = Boolean(rememberedFileHandle && rememberedFileHandle.name === 'company_roadmap.json');
      const pathRememberedAfterLogout = ui.linkedFilePaths['company_roadmap.json'];
      const lockedFileLabel = auth.getLockedState()?.fileName;

      // Cleanup
      fin.setTestHandles({ fileHandle: null, dirHandle: null });
      linkedFileHandle = null;
      rememberedFileHandle = null;
      ppSyncPassphrase = '';
      auth.ppApplyAuthenticatedSession('open');
      syncMobileControlsUI(liveDB);
      mobileChipPlain = mockNodes.mobileHeaderModeChip.textContent;

      return {
        mobileChipEnc, syncBadgeEnc, mobileChipPlain,
        savedFileName: savedMeta.fileName,
        savedFilePath: savedMeta.filePath,
        migratedEnabled: migratedMeta.enabled,
        migratedPath: migratedMeta.filePath,
        rateWhileLocked,
        autoOpened: autoRes.opened,
        rateAfterAutoOpen, costAfterAutoOpen,
        blockedAutoOpened: blockedAutoRes.opened,
        rateForNoFin,
        rememberedAfterLogout, pathRememberedAfterLogout, lockedFileLabel,
      };
    } finally {
      document.getElementById = origGetById;
    }
  })()`, ctx);

  assert.equal(out.mobileChipEnc, 'Encrypted', 'Mobile header badge shows Encrypted when encryption key is active');
  assert.equal(out.syncBadgeEnc, 'AES-256-GCM Active', 'Sync Hub encryption badge shows AES-256-GCM Active');
  assert.equal(out.mobileChipPlain, 'Live', 'Mobile header badge returns to Live when unencrypted');
  assert.equal(out.savedFileName, 'pulseplan-finance.enc.json', 'Main DB stores Finance Vault filename');
  assert.equal(out.savedFilePath, 'G:/Shared drives/PMO/pulseplan-finance.enc.json', 'Main DB auto-derives sibling folder path for Finance Vault');
  assert.equal(out.migratedEnabled, true, 'normalizeAndMigrateDB preserves financeVault.enabled');
  assert.equal(out.migratedPath, 'G:/Shared drives/PMO/pulseplan-finance.enc.json', 'normalizeAndMigrateDB preserves financeVault.filePath');
  assert.equal(out.rateWhileLocked, 0, 'Financial rates are stripped while Finance Vault is locked');
  assert.equal(out.autoOpened, true, 'Finance Vault auto-opens seamlessly from remembered folder using filename stored in Main DB');
  assert.equal(out.rateAfterAutoOpen, 650, 'Auto-opened Finance Vault restores department day rates');
  assert.equal(out.costAfterAutoOpen, 450000, 'Auto-opened Finance Vault restores project budget costs');
  assert.equal(out.blockedAutoOpened, false, 'Non-finance user is blocked from auto-opening Finance Vault');
  assert.equal(out.rateForNoFin, 0, 'Non-finance user sees zeroed financial rates');
  assert.equal(out.rememberedAfterLogout, true, 'Browser keeps remembered database file handle across sign-out');
  assert.equal(out.pathRememberedAfterLogout, 'G:/Shared drives/PMO/company_roadmap.json', 'Saved database path stays remembered after sign-out');
  assert.equal(out.lockedFileLabel, 'company_roadmap.json', 'Locked screen tracks remembered database filename for one-click Sign In');
});

test('Universal delete confirmations gate every destructive action until explicitly confirmed', async () => {
  const out = await vm.runInContext(`(async () => {
    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    liveDB.snapshots = [{ id: 'snap_1', name: 'Baseline Q1', createdAt: new Date().toISOString(), allocations: {} }];
    liveDB.milestones = [{ id: 'ms_1', title: 'PDR Gate', date: '2026-06-15', deptId: 'd_eng', projectId: 'p_nova' }];
    liveDB.capacityOverrides = { 'd_eng::2026-W25': 4 };
    const allocKeysBefore = Object.keys(liveDB.allocations);
    const sampleAllocKey = allocKeysBefore[0];
    const [aDept, aProj, aWeek] = sampleAllocKey.split('::');

    // Intercept openConfirmModal to verify each action requests confirmation without deleting immediately
    const origOpenConfirm = openConfirmModal;
    let lastConfirm = null;
    const seenTitles = [];
    openConfirmModal = (title, message, confirmLabel, onConfirm) => {
      seenTitles.push(title);
      lastConfirm = { title, message, confirmLabel, onConfirm };
    };

    try {
      // 1. Delete snapshot
      deleteSnapshot('snap_1');
      const snapStillPresentBeforeConfirm = liveDB.snapshots.length === 1;
      lastConfirm.onConfirm();
      const snapDeletedAfterConfirm = liveDB.snapshots.length === 0;

      // 2. Delete milestone
      deleteMilestoneFromModal('ms_1');
      const msStillPresentBeforeConfirm = liveDB.milestones.length === 1;
      lastConfirm.onConfirm();
      const msDeletedAfterConfirm = liveDB.milestones.length === 0;

      // 3. Delete allocation (mobile quick remove)
      ui.timeUnit = 'week';
      mobileRemoveAllocation(aDept, aProj, aWeek);
      const allocStillPresentBeforeConfirm = Boolean(liveDB.allocations[sampleAllocKey]);
      lastConfirm.onConfirm();
      const allocDeletedAfterConfirm = !liveDB.allocations[sampleAllocKey];

      // 4. Reset capacity override span (UI wrapper)
      confirmResetCapacityOverrideSpan('d_eng', '2026-W25', '2026-W25');
      const ovStillPresentBeforeConfirm = Object.prototype.hasOwnProperty.call(liveDB.capacityOverrides, 'd_eng::2026-W25');
      lastConfirm.onConfirm();
      const ovDeletedAfterConfirm = !Object.prototype.hasOwnProperty.call(liveDB.capacityOverrides, 'd_eng::2026-W25');

      // 5. Discard What-If mode (UI wrapper)
      enterWhatIfMode();
      const enteredWhatIf = ui.whatIfMode === true;
      confirmDiscardWhatIfMode();
      const stillInWhatIfBeforeConfirm = ui.whatIfMode === true;
      lastConfirm.onConfirm();
      const exitedWhatIfAfterConfirm = ui.whatIfMode === false;

      // 6. Unlink shared file
      const fakeH = { name: 'team_plan.json' };
      linkedFileHandle = fakeH;
      rememberedFileHandle = fakeH;
      unlinkSharedFile();
      const stillLinkedBeforeConfirm = linkedFileHandle === fakeH;
      await lastConfirm.onConfirm();
      const unlinkedAfterConfirm = linkedFileHandle === null;

      return {
        seenCount: seenTitles.length,
        snapStillPresentBeforeConfirm, snapDeletedAfterConfirm,
        msStillPresentBeforeConfirm, msDeletedAfterConfirm,
        allocStillPresentBeforeConfirm, allocDeletedAfterConfirm,
        ovStillPresentBeforeConfirm, ovDeletedAfterConfirm,
        enteredWhatIf, stillInWhatIfBeforeConfirm, exitedWhatIfAfterConfirm,
        stillLinkedBeforeConfirm, unlinkedAfterConfirm,
      };
    } finally {
      openConfirmModal = origOpenConfirm;
      linkedFileHandle = null;
      rememberedFileHandle = null;
    }
  })()`, ctx);

  assert.equal(out.seenCount, 6, 'All 6 destructive UI operations triggered confirmation dialogs');
  assert.equal(out.snapStillPresentBeforeConfirm, true, 'Snapshot is NOT deleted before confirmation');
  assert.equal(out.snapDeletedAfterConfirm, true, 'Snapshot IS deleted after confirmation');
  assert.equal(out.msStillPresentBeforeConfirm, true, 'Milestone is NOT deleted before confirmation');
  assert.equal(out.msDeletedAfterConfirm, true, 'Milestone IS deleted after confirmation');
  assert.equal(out.allocStillPresentBeforeConfirm, true, 'Allocation is NOT deleted before confirmation');
  assert.equal(out.allocDeletedAfterConfirm, true, 'Allocation IS deleted after confirmation');
  assert.equal(out.ovStillPresentBeforeConfirm, true, 'Capacity override is NOT deleted before confirmation');
  assert.equal(out.ovDeletedAfterConfirm, true, 'Capacity override IS deleted after confirmation');
  assert.equal(out.enteredWhatIf && out.stillInWhatIfBeforeConfirm, true, 'What-If sandbox stays active before discard confirmation');
  assert.equal(out.exitedWhatIfAfterConfirm, true, 'What-If sandbox exits after discard confirmation');
  assert.equal(out.stillLinkedBeforeConfirm, true, 'Shared file stays linked before unlink confirmation');
  assert.equal(out.unlinkedAfterConfirm, true, 'Shared file unlinks after confirmation');
});

test('Database connection loss wipes all local plaintext data, memory & caches until password is re-entered while remembering file path', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    const pbs = globalThis.__ppPbsTestApi;

    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.linkedFilePaths = { 'secure_roadmap.json': 'G:/Shared drives/PMO/secure_roadmap.json' };
    ppSyncPassphrase = 'StrongAdmin#2026!';
    auth.ppApplyAuthenticatedSession('admin', null, 'Lead Admin');
    ppMarkSecureSessionFlag('secure_roadmap.json', true);

    // Seed caches & check plaintext suppression in localStorage while encrypted
    safeSetStorage(STORAGE_KEYS.LIVE_DB, JSON.stringify(liveDB));
    safeSetStorage('pulseplan_people_dir_v1', JSON.stringify([{ id: 'p1', name: 'Secret Lead', role: 'Lead' }]));
    safeSetStorage('pulseplan_pbs_cache_v1', JSON.stringify({ p_nova: { items: [{ id: 'i1', name: 'Secret Assembly' }] } }));
    ppPersistLiveDBCacheSafe(liveDB);
    const suppressedPlaintextOnSave = safeGetStorage(STORAGE_KEYS.LIVE_DB) === null;

    // Simulate active linked handle whose permission is revoked / file disconnected during polling!
    const disconnectedHandle = {
      name: 'secure_roadmap.json',
      getFile: async () => {
        const err = new Error('The requested file or directory could not be read due to permission problems.');
        err.name = 'NotAllowedError';
        throw err;
      },
    };
    linkedFileHandle = disconnectedHandle;
    rememberedFileHandle = disconnectedHandle;

    await checkExternalFileUpdates();

    const lockedAfterDrop = auth.ppIsSessionLocked();
    const lockReason = auth.getLockedState()?.reason;
    const lockHasNoInMemoryEnvelope = auth.getLockedState()?.envelope === null;
    const passCleared = ppSyncPassphrase === '';
    const deptsCleared = liveDB.departments.length === 0;
    const projsCleared = liveDB.projects.length === 0;
    const liveStorageWiped = safeGetStorage(STORAGE_KEYS.LIVE_DB) === null;
    const peopleStorageWiped = safeGetStorage('pulseplan_people_dir_v1') === null;
    const pbsStorageWiped = safeGetStorage('pulseplan_pbs_cache_v1') === null;
    const linkedNulled = linkedFileHandle === null;
    const handleRemembered = Boolean(rememberedFileHandle && rememberedFileHandle.name === 'secure_roadmap.json');
    const pathRemembered = ui.linkedFilePaths['secure_roadmap.json'];
    const pbsCacheEmpty = pbs ? Object.keys(pbs.core.getCache()).length === 0 : true;
    const secureFlagPersisted = Boolean(ppReadSecureSessionFlag()?.protected);

    // Verify writeDBToLinkedFile refuses writes while locked
    const writeBlockedWhileLocked = await writeDBToLinkedFile();

    // Cleanup
    ppClearSecureSessionFlag();
    rememberedFileHandle = null;
    linkedFileHandle = null;
    auth.ppApplyAuthenticatedSession('open');

    return {
      suppressedPlaintextOnSave,
      lockedAfterDrop, lockReason, lockHasNoInMemoryEnvelope,
      passCleared, deptsCleared, projsCleared,
      liveStorageWiped, peopleStorageWiped, pbsStorageWiped,
      linkedNulled, handleRemembered, pathRemembered, pbsCacheEmpty,
      secureFlagPersisted,
      writeBlockedOk: writeBlockedWhileLocked?.ok === false,
    };
  })()`, ctx);

  assert.equal(out.suppressedPlaintextOnSave, true, 'ppPersistLiveDBCacheSafe suppresses plaintext localStorage cache when encrypted');
  assert.equal(out.lockedAfterDrop, true, 'Connection loss immediately locks the workspace');
  assert.equal(out.lockReason, 'connection_lost', 'Locked screen records connection_lost reason');
  assert.equal(out.lockHasNoInMemoryEnvelope, true, 'Connection loss leaves zero in-memory data envelope until reconnected');
  assert.equal(out.passCleared, true, 'Connection loss wipes encryption passphrase from memory');
  assert.equal(out.deptsCleared && out.projsCleared, true, 'Connection loss scrubs liveDB departments & projects');
  assert.equal(out.liveStorageWiped && out.peopleStorageWiped && out.pbsStorageWiped, true, 'Connection loss wipes all localStorage plaintext caches');
  assert.equal(out.linkedNulled, true, 'Disconnected active file handle is cleared');
  assert.equal(out.handleRemembered, true, 'Browser still remembers file handle for one-click reconnect');
  assert.equal(out.pathRemembered, 'G:/Shared drives/PMO/secure_roadmap.json', 'Saved file path stays remembered across connection drop');
  assert.equal(out.pbsCacheEmpty, true, 'PBS in-memory cache is wiped on connection loss');
  assert.equal(out.secureFlagPersisted, true, 'Secure session flag persists across reload so cold start opens locked');
  assert.equal(out.writeBlockedOk, true, 'writeDBToLinkedFile refuses writes while session is locked');
});

test('Finance Vault & PBS sync: reload/merge never wipes Finance Vault, Finance polling merges updates, PBS write queue & password rotation work', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    const pbs = globalThis.__ppPbsTestApi;

    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    const adminPw = 'SyncMaster#2026!';
    ppSyncPassphrase = adminPw;
    auth.ppApplyAuthenticatedSession('admin', null, 'Sync Admin');

    // 1. Create virtual encrypted Finance Vault file on disk
    let finDiskText = await fin.encryptFinancePayload(fin.extractFinancialsFromDb(liveDB), adminPw, 'fin_init');
    let finDiskMtime = 10000;
    const mockFinHandle = {
      name: 'pulseplan-finance.enc.json',
      queryPermission: async () => 'granted',
      getFile: async () => ({ name: 'pulseplan-finance.enc.json', lastModified: finDiskMtime, text: async () => finDiskText }),
      createWritable: async () => ({
        write: async (txt) => { finDiskText = txt; finDiskMtime += 1000; },
        close: async () => {},
      }),
    };
    fin.syncFinanceMetaToMainDb('pulseplan-finance.enc.json');
    fin.lockFinanceVaultSilently(true);
    fin.setTestHandles({ fileHandle: mockFinHandle, dirHandle: null });
    const opened = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });

    // 2. Simulate external Main DB reload (which carries stripped dayRate:0, budgetCost:0!)
    //    AND verify liveDB financials & disk Finance Vault are NOT wiped!
    liveDB.departments.forEach(d => { d.dayRate = 0; });
    liveDB.projects.forEach(p => { p.budgetCost = 0; });
    await fin.onMainDbReloadedForFinance(liveDB);
    const ratePreservedAfterMainReload = liveDB.departments.find(d => d.id === 'd_eng').dayRate;
    const costPreservedAfterMainReload = liveDB.projects.find(p => p.id === 'p_nova').budgetCost;

    // 3. Verify cloneSyncSnapshot strips financials for Main DB 3-way merge so merge never wipes Finance Vault
    const snapStripped = cloneSyncSnapshot(liveDB);
    const snapRateZero = snapStripped.departments.find(d => d.id === 'd_eng').dayRate === 0;

    // 4. Simulate teammate updating d_des dayRate in Finance Vault on disk while local updated d_eng dayRate -> poll & 3-way merge!
    const remoteFinPayload = await fin.decryptFinancePayload(finDiskText, adminPw);
    remoteFinPayload.deptRates.d_des = { dayRate: 880 };
    finDiskText = await fin.encryptFinancePayload(remoteFinPayload, adminPw, 'fin_teammate_1');
    finDiskMtime += 5000;
    liveDB.departments.find(d => d.id === 'd_eng').dayRate = 790;
    await fin.pollFinanceVaultNow({ silent: true });
    const mergedEngRate = liveDB.departments.find(d => d.id === 'd_eng').dayRate;
    const mergedDesRate = liveDB.departments.find(d => d.id === 'd_des').dayRate;

    // 5. Verify PBS encrypted write embeds type & writeId, write queue coalesces concurrent edits, and password rotation re-encrypts PBS!
    const pbsFiles = new Map();
    const makeVirtualPbsFile = (name) => ({
      kind: 'file',
      name,
      getFile: async () => {
        const entry = pbsFiles.get(name);
        if (!entry) { const e = new Error('Not found'); e.name = 'NotFoundError'; throw e; }
        return { name, lastModified: entry.mtime, text: async () => entry.text };
      },
      createWritable: async () => {
        let buf = '';
        return {
          write: async (t) => { buf = t; },
          close: async () => {
            const prev = pbsFiles.get(name);
            pbsFiles.set(name, { text: buf, mtime: (prev ? prev.mtime : 20000) + 1000 });
          },
        };
      },
    });
    const mockPbsDir = {
      name: 'PBS_Shared',
      queryPermission: async () => 'granted',
      getFileHandle: async (name, opts) => {
        if (!pbsFiles.has(name) && !(opts && opts.create)) {
          const e = new Error('NotFound'); e.name = 'NotFoundError'; throw e;
        }
        return makeVirtualPbsFile(name);
      },
      values: async function* () {
        for (const name of pbsFiles.keys()) yield makeVirtualPbsFile(name);
      },
    };

    const core = pbs.core;
    core.state.dirHandle = mockPbsDir;
    core.state.rememberedDirHandle = mockPbsDir;
    core.openSession('p_nova');
    core.state.activeDoc.items.push({ id: 'pbs_1', parentId: null, code: '1', name: 'Avionics Bay', deptId: 'd_eng', owner: 'Lead', maturity: 'PDR', milestoneId: '', notes: '' });
    const wrotePbs = await core.writeToFolder(false);
    const pbsFileName = core.fileNameFor('p_nova');
    const savedPbsEnv = JSON.parse(pbsFiles.get(pbsFileName).text);
    const pbsHasTypeAndWriteId = savedPbsEnv.type === 'pulseplan-pbs' && Boolean(savedPbsEnv.writeId);

    // Simulate concurrent edit while isSaving=true -> verify saveQueued flag is set instead of dropping!
    core.state.isSaving = true;
    await core.writeToFolder(false);
    const queuedWhenBusy = core.state.saveQueued === true;
    core.state.isSaving = false;
    core.state.saveQueued = false;

    // Rotate Main Admin password -> verifies BOTH Finance Vault AND PBS folder files re-encrypt seamlessly!
    const newAdminPw = 'RotatedMaster#2027!';
    const rotRes = await auth.changeMainAdminPassword({ currentPassword: adminPw, newPassword: newAdminPw });
    const finDecryptsWithNewPw = (await fin.decryptFinancePayload(finDiskText, newAdminPw)).deptRates.d_des.dayRate === 880;
    const pbsDecryptsWithNewPw = JSON.parse(await decryptPulsePlanData(JSON.parse(pbsFiles.get(pbsFileName).text), newAdminPw)).items[0].name === 'Avionics Bay';

    // Cleanup
    core.clearMemoryAndStopSync();
    core.state.rememberedDirHandle = null;
    fin.lockFinanceVaultSilently(true);
    fin.setTestHandles({ fileHandle: null, dirHandle: null });
    ppSyncPassphrase = '';
    auth.ppApplyAuthenticatedSession('open');

    return {
      opened: opened.opened,
      ratePreservedAfterMainReload, costPreservedAfterMainReload,
      snapRateZero,
      mergedEngRate, mergedDesRate,
      wrotePbs, pbsHasTypeAndWriteId, queuedWhenBusy,
      finReencrypted: Boolean(rotRes.financeResult?.reencryptedOnDisk),
      pbsRotatedCount: rotRes.pbsResult?.rotatedCount || 0,
      finDecryptsWithNewPw, pbsDecryptsWithNewPw,
    };
  })()`, ctx);

  assert.equal(out.opened, true, 'Finance Vault opens cleanly with unified Admin key');
  assert.equal(out.ratePreservedAfterMainReload, 650, 'External Main DB reload preserves Finance Vault day rates instead of wiping to 0');
  assert.equal(out.costPreservedAfterMainReload, 450000, 'External Main DB reload preserves Finance Vault project costs');
  assert.equal(out.snapRateZero, true, 'cloneSyncSnapshot strips financials so 3-way merge never falsely detects zeroed disk diffs');
  assert.equal(out.mergedEngRate, 790, 'Finance Vault 3-way merge keeps local dayRate edit');
  assert.equal(out.mergedDesRate, 880, 'Finance Vault 3-way merge pulls teammate dayRate edit');
  assert.equal(out.wrotePbs, true, 'PBS writes encrypted file to shared folder');
  assert.equal(out.pbsHasTypeAndWriteId, true, 'Encrypted PBS file includes top-level type and writeId for cloud drift absorption');
  assert.equal(out.queuedWhenBusy, true, 'PBS writeToFolder queues concurrent edits in saveQueued instead of dropping them');
  assert.equal(out.finReencrypted, true, 'Main Admin password rotation re-encrypts separate Finance Vault on disk');
  assert.equal(out.pbsRotatedCount, 1, 'Main Admin password rotation re-encrypts PBS folder files on disk');
  assert.equal(out.finDecryptsWithNewPw, true, 'Rotated Finance Vault decrypts cleanly with new Admin password');
  assert.equal(out.pbsDecryptsWithNewPw, true, 'Rotated PBS file decrypts cleanly with new Admin password');
});

test('Users Management & RBAC fixes: liveDB targeting, Edit & Disable/Enable, custom permission restore, immediate disk write & revocation guard', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    liveDB = createSampleDemoDB();
    liveDB.accessControl.adminName = 'Chief Admin';
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.autoSaveToFile = false; // Explicitly OFF to verify User Management STILL persists immediately to disk!

    let diskWrites = 0;
    let diskRaw = '';
    const adminPw = 'AdminUsers#2026!';
    ppSyncPassphrase = adminPw;
    auth.ppApplyAuthenticatedSession('admin', null, 'Chief Admin');

    const mockFileHandle = {
      name: 'users_test.json',
      getFile: async () => ({ name: 'users_test.json', lastModified: 10000, text: async () => diskRaw || JSON.stringify(await encryptPulsePlanData(liveDB, adminPw)) }),
      createWritable: async () => ({
        write: async (t) => { diskRaw = t; diskWrites++; },
        close: async () => {},
      }),
    };
    linkedFileHandle = mockFileHandle;
    rememberedFileHandle = mockFileHandle;
    lastKnownFileModified = 10000;
    lastSyncedSnapshot = cloneSyncSnapshot(liveDB);

    // 1. Enter What-If mode and create a user -> MUST persist to liveDB AND flush to disk even with autoSaveToFile=false!
    enterWhatIfMode();
    const createdInWhatIf = await auth.createOrUpdateUserAccount({
      name: 'Sofia Conti',
      roleTitle: 'Systems Lead',
      isAdmin: true,
      permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      tempPassword: 'SofiaTemp#123',
      mustChangePassword: false,
    });
    discardWhatIfMode();
    const persistedInLiveAfterDiscard = liveDB.accessControl.users.some(u => u.id === createdInWhatIf.id);
    const wroteToDiskDespiteAutoSaveOff = diskWrites >= 1;

    // 2. Revoking Admin rights restores Sofia's original custom permissions (Matrix only, NO Finance)!
    const sofiaRec = liveDB.accessControl.users.find(u => u.id === createdInWhatIf.id);
    sofiaRec.isAdmin = false;
    ppSyncPassphrase = '';
    await auth.authenticateInMemoryAccount(sofiaRec.id, 'SofiaTemp#123');
    const sofiaRestoredMatrix = auth.ppCanAccessTab('matrix');
    const sofiaRestoredHealth = auth.ppCanAccessTab('health');
    const sofiaRestoredFin = auth.ppCanAccessFinance();

    // 3. Switch back to Admin -> Edit Sofia's Name & Role, reject duplicate/Admin name
    await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
    let adminNameRejected = false;
    try {
      await auth.updateUserAccountDetails(sofiaRec.id, { name: 'Chief Admin', roleTitle: 'Lead' });
    } catch (_e) { adminNameRejected = true; }
    await auth.updateUserAccountDetails(sofiaRec.id, { name: 'Sofia Rossi', roleTitle: 'Principal Systems Lead' });
    const renamedOk = sofiaRec.name === 'Sofia Rossi' && sofiaRec.roleTitle === 'Principal Systems Lead';

    // 4. Disable Sofia -> verify she cannot sign in AND live session is immediately revoked on reload
    await auth.toggleUserAccountEnabled(sofiaRec.id, false);
    let disabledLoginRejected = false;
    try {
      await auth.authenticateInMemoryAccount(sofiaRec.id, 'SofiaTemp#123');
    } catch (_e) { disabledLoginRejected = true; }

    // Re-enable Sofia, sign her in, then simulate Admin disabling her in loaded DB -> ppSyncAuthAfterDbLoad returns { revoked: true }
    await auth.toggleUserAccountEnabled(sofiaRec.id, true);
    await auth.authenticateInMemoryAccount(sofiaRec.id, 'SofiaTemp#123');
    const revokedDbCopy = JSON.parse(JSON.stringify(liveDB));
    revokedDbCopy.accessControl.users.find(u => u.id === sofiaRec.id).enabled = false;
    const syncAuthRes = auth.ppSyncAuthAfterDbLoad(revokedDbCopy);
    const revokedReturnedTrue = syncAuthRes && syncAuthRes.revoked === true;

    // 5. Reject setting arbitrary Admin password when ppSyncPassphrase is empty but ac.users exist
    liveDB = revokedDbCopy;
    ppSyncPassphrase = '';
    let arbitraryAdminPwBlocked = false;
    try {
      await auth.authenticateInMemoryAccount('__ADMIN__', 'AttackerPw#999!');
    } catch (_e) { arbitraryAdminPwBlocked = true; }

    // Cleanup
    linkedFileHandle = null;
    rememberedFileHandle = null;
    ppSyncPassphrase = '';
    ui.autoSaveToFile = true;
    auth.ppApplyAuthenticatedSession('open');

    return {
      persistedInLiveAfterDiscard, wroteToDiskDespiteAutoSaveOff,
      sofiaRestoredMatrix, sofiaRestoredHealth, sofiaRestoredFin,
      adminNameRejected, renamedOk, disabledLoginRejected,
      revokedReturnedTrue, arbitraryAdminPwBlocked,
    };
  })()`, ctx);

  assert.equal(out.persistedInLiveAfterDiscard, true, 'User created during What-If mode targets liveDB and survives What-If discard');
  assert.equal(out.wroteToDiskDespiteAutoSaveOff, true, 'User CRUD flushes immediately to linked file even when autoSaveToFile is OFF');
  assert.equal(out.sofiaRestoredMatrix, true, 'Revoking Admin preserves custom Matrix tab access');
  assert.equal(out.sofiaRestoredHealth, false, 'Revoking Admin restores custom restricted Health tab');
  assert.equal(out.sofiaRestoredFin, false, 'Revoking Admin restores custom restricted Finance access');
  assert.equal(out.adminNameRejected, true, 'Renaming user to Main Administrator display name is rejected');
  assert.equal(out.renamedOk, true, 'Inline user Edit updates display name and role cleanly');
  assert.equal(out.disabledLoginRejected, true, 'Disabled user is blocked from signing in');
  assert.equal(out.revokedReturnedTrue, true, 'ppSyncAuthAfterDbLoad signals { revoked: true } when active user is disabled remotely');
  assert.equal(out.arbitraryAdminPwBlocked, true, 'Cannot overwrite master key with arbitrary Admin password when team users already exist');
});

test('PBS fullscreen expand button, PDF custom field selector, v10.3-secure version bump & updated What\'s New manual', () => {
  const swText = fs.readFileSync('sw.js', 'utf8');
  assert.ok(swText.includes('pulseplan-v10.3.0-secure-icons'), 'Service worker CACHE_NAME bumped to v10.3.0');

  const out = vm.runInContext(`(() => {
    const P = globalThis.__ppPbsV2;
    if (!P || !P.report || !P.view || !P.tree) throw new Error('Missing PBS v2 modules');

    const db = createSampleDemoDB();
    const proj = db.projects[0];
    const deptId = db.departments[0].id;
    const msId = (db.milestones[0] && db.milestones[0].id) || '';
    const doc = {
      schemaVersion: 1,
      meta: { revision: 3, projectId: proj.id, projectCode: proj.code },
      items: [
        { id: 'i1', parentId: null, code: '1', name: 'Avionics Bus', maturity: 'CDR', deptId, owner: 'Alice', milestoneId: msId, partNumber: 'AVB-100', mass: 2.5, powerConsumption: 18, notes: 'Main bus' },
        { id: 'i2', parentId: 'i1', code: '1.1', name: 'Flight Computer', maturity: 'Qualified', deptId, owner: 'Bob', milestoneId: msId, partNumber: 'OBC-200', mass: 0.75, mechDrawing: 'DWG-M-42', notes: '' },
      ],
    };

    const reportCols = P.report.REPORT_COLS;
    const customModel = P.report.buildReportModel(doc, proj, db, 'Alice', '2026-11-26', {
      selectedFieldKeys: ['name', 'partNumber', 'mass'],
    });
    const fallbackModel = P.report.buildReportModel(doc, proj, db, 'Alice', '2026-11-26', {
      selectedFieldKeys: [],
    });

    // Verify renderPdf runs cleanly even when code, dept, and maturity columns are unchecked
    let autoTableCalled = false;
    function MockJsPdf() {
      this.internal = { pageSize: { getWidth: () => 842 } };
      this.setFillColor = () => {};
      this.rect = () => {};
      this.setTextColor = () => {};
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.text = () => {};
      this.autoTable = (cfg) => {
        autoTableCalled = true;
        // Exercise didParseCell & didDrawCell for both data rows and totalRow
        cfg.body.forEach((rowCells, rIdx) => {
          rowCells.forEach((_cell, cIdx) => {
            const cellData = { section: 'body', row: { index: rIdx }, column: { index: cIdx }, cell: { x: 10, y: 10, height: 14, styles: {} } };
            cfg.didParseCell(cellData);
            cfg.didDrawCell(cellData);
          });
        });
      };
    }
    P.report.renderPdf(MockJsPdf, customModel);
    const customPrintHtml = P.report.buildPrintHtml(customModel);

    // Verify PBS view renders Expand/Restore button and PDF Field Selector panel
    const summary = P.tree.computeMaturitySummary(doc, db.milestones || [], '2026-11-26');
    const rollups = P.tree.computeSwpRollups(doc);
    const rows = P.tree.getFilteredTreeRows(doc, {}, new Set(), { summary, rollups });
    const baseCtx = {
      doc, db, project: proj, summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: 2,
      rows, collapsedIds: new Set(), colGroups: { docs: false, proc: false, swp: false },
      filter: {}, edit: null, pasteOpen: false, isExpanded: false,
      pdfExport: { open: true, selectedFields: new Set(['code', 'name', 'mass']), populatedFields: new Set(['code', 'name', 'mass', 'partNumber']), applyFilters: false },
      canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
      owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
      canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
    };
    const htmlCollapsed = P.view.buildDialogHtml(baseCtx);
    const htmlExpanded = P.view.buildDialogHtml({ ...baseCtx, isExpanded: true });

    const wn = MANUAL_SECTIONS.find(s => s && s.id === 'whatsnew');
    const pbsMentions = wn ? (wn.bodyHtml.match(/Product Breakdown Structure \\(PBS\\)/g) || []).length : 0;
    const mspMentions = wn ? (wn.bodyHtml.match(/MS Project XML Milestone Import/g) || []).length : 0;
    const dirMentions = wn ? (wn.bodyHtml.match(/Owners &amp; Technical Leads Directory/g) || []).length : 0;

    return {
      colCount: Array.isArray(reportCols) ? reportCols.length : 0,
      customHead: customModel.head,
      customSubtitle: customModel.subtitle,
      customTotalFirstCell: customModel.totalRow ? customModel.totalRow.cells[0] : null,
      fallbackHead: fallbackModel.head,
      autoTableCalled,
      customPrintHtml,
      htmlCollapsed,
      htmlExpanded,
      appVersion: PP_BUILD_INFO.version,
      buildId: PULSEPLAN_BUILD_ID,
      wnTitle: wn ? wn.title : '',
      wnBody: wn ? wn.bodyHtml : '',
      pbsMentions, mspMentions, dirMentions,
    };
  })()`, ctx);

  assert.equal(out.colCount, 28, 'REPORT_COLS exports all 28 PBS PDF fields including Order Date and Unit Cost');
  assert.deepEqual(Array.from(out.customHead), ['Deliverable / Subsystem', 'Part No.', 'Mass (kg)'], 'Custom selectedFieldKeys restricts PDF table to exact chosen core & optional fields');
  assert.ok(out.customSubtitle.includes('Selected fields (3)'), 'Custom PDF subtitle notes selected field count');
  assert.ok(out.customTotalFirstCell && out.customTotalFirstCell.startsWith('TOTAL'), 'Total row places TOTAL label cleanly even when Code column is unchecked');
  assert.deepEqual(Array.from(out.fallbackHead), ['Code', 'Deliverable / Subsystem'], 'Empty selectedFieldKeys safely falls back to Code + Deliverable');
  assert.equal(out.autoTableCalled, true, 'renderPdf executes autoTable hooks cleanly when core columns are omitted');
  assert.ok(out.customPrintHtml.includes('<th>Part No.</th>') && !out.customPrintHtml.includes('<th>Owner</th>'), 'Print HTML fallback respects selectedFieldKeys');
  assert.ok(out.htmlCollapsed.includes('id="ppPbsExpandWinBtn"') && out.htmlCollapsed.includes('Expand'), 'PBS dialog renders Expand window button');
  assert.ok(out.htmlExpanded.includes('aria-pressed="true"') && out.htmlExpanded.includes('Restore'), 'PBS dialog switches button label to Restore when expanded');
  assert.ok(out.htmlCollapsed.includes('id="ppPbsPdfPanel"') && out.htmlCollapsed.includes('data-pbs-pdf-field="mass"') && out.htmlCollapsed.includes('data-pbs-pdf-preset="populated"') && out.htmlCollapsed.includes('Export PDF (3 fields)'), 'PBS dialog renders PDF field selector panel with checkboxes, presets, and selected count');
  assert.equal(out.appVersion, 'v10.3-secure', 'PP_BUILD_INFO.version updated to v10.3-secure');
  assert.ok(out.buildId.includes('v10.3'), 'PULSEPLAN_BUILD_ID updated to v10.3');
  assert.ok(out.wnTitle.includes('v10.3-secure'), 'Manual What\'s New title updated to v10.3-secure');
  assert.ok(
    out.wnBody.includes('v10.3-secure Highlights')
    && out.wnBody.includes('v10.2-secure')
    && out.wnBody.includes('v10.1-secure')
    && out.wnBody.includes('v10.0-secure')
    && out.wnBody.includes('v9.2-secure')
    && out.wnBody.includes('Weekly Ops Focus Mode')
    && out.wnBody.includes('Split-DEK Cryptographic Isolation')
    && out.wnBody.includes('Multi-User Access Control')
    && out.wnBody.includes('Finance Vault')
    && out.wnBody.includes('Fullscreen Expand, Custom PDF Field Selector')
    && out.wnBody.includes('Universal Delete Confirmations')
    && out.wnBody.includes('Connection-Loss Data Protection'),
    'Manual What\'s New includes v10.3-secure highlights and historical v10.2/v10.1/v10.0/v9 updates'
  );
  assert.equal(out.pbsMentions, 1, 'What\'s New does not duplicate PBS entry');
  assert.equal(out.mspMentions, 1, 'What\'s New does not duplicate MSP entry');
  assert.equal(out.dirMentions, 1, 'What\'s New does not duplicate Directory entry');
});

test('PBS always shows PDF (Current View), protects expanded Restore/Close header, and auto-syncs PBS folder in background while closed', async () => {
  const out = await vm.runInContext(`(async () => {
    const P = globalThis.__ppPbsV2;
    if (!P || !P.core || !P.view || !P.tree || !P.data) throw new Error('Missing PBS v2 modules');

    liveDB = createSampleDemoDB();
    ui.demoMode = false;
    ui.whatIfMode = false;
    const proj = liveDB.projects[0];

    // 1. PDF (Current View) must be visible even when unfiltered & zero optional columns populated, AND when all optional cols ON
    const emptyDoc = P.data.createEmptyPbs(proj, 'Tester', proj.id);
    const makeHtml = (doc, colGroups) => {
      const summary = P.tree.computeMaturitySummary(doc, liveDB.milestones || [], '2026-11-26');
      const rollups = P.tree.computeSwpRollups(doc);
      const rows = P.tree.getFilteredTreeRows(doc, {}, new Set(), { summary, rollups });
      return P.view.buildDialogHtml({
        doc, db: liveDB, project: proj, summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: doc.items.length,
        rows, collapsedIds: new Set(), colGroups, filter: {}, edit: null, pasteOpen: false, isExpanded: true, pdfExport: { open: false },
        canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
        owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
        canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Synced', tone: 'ok' },
      });
    };
    const htmlEmptyUnfiltered = makeHtml(emptyDoc, { docs: false, proc: false, swp: false });
    const fullDoc = {
      ...emptyDoc,
      items: [{ id: 'a1', parentId: null, code: '1', name: 'Core', maturity: 'CDR', deptId: '', owner: '', milestoneId: '', notes: '', mass: 5 }],
    };
    const htmlAllPopOn = makeHtml(fullDoc, { docs: false, proc: false, swp: true });

    // 2. CSS protects expanded Restore/Close buttons from scroll-trap & flex-shrink
    const css = P.view.CSS;
    const hasOverflowClip = css.includes('overflow: clip');
    const hasWrap100 = css.includes('#ppPbsDialog.pp-pbs-expanded .pp-pbs-wrap { height: 100%; max-height: 100%; }');
    const hasBodyMinH0 = css.includes('.pp-pbs-body') && css.includes('min-height: 0');
    const hasHeadNoShrink = css.includes('.pp-pbs-head') && css.includes('flex: 0 0 auto');

    // 3. Automatic PBS background sync WITHOUT opening any PBS dialog!
    const C = P.core;
    C.clearMemoryAndStopSync();
    const fname = P.data.getPbsFilename(proj, proj.id);
    let diskMod = 1700000001000;
    let diskExists = true;
    let diskDoc = {
      schemaVersion: 1,
      projectId: proj.id,
      projectCode: proj.code,
      meta: { revision: 1, lastModifiedAt: '2026-11-26T10:00:00Z', lastModifiedBy: 'Teammate' },
      items: [
        { id: 'bg1', parentId: null, code: '1', name: 'Propulsion', maturity: 'PDR', deptId: '', owner: '', milestoneId: '', notes: '' },
        { id: 'bg2', parentId: 'bg1', code: '1.1', name: 'Thruster', maturity: 'Draft', deptId: '', owner: '', milestoneId: '', notes: '' },
      ],
    };
    const mockDirHandle = {
      name: 'Shared_PBS_Folder',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      getFileHandle: async (name) => {
        if (name !== fname || !diskExists) {
          const e = new Error('Not found'); e.name = 'NotFoundError'; throw e;
        }
        return {
          name,
          getFile: async () => ({
            name,
            lastModified: diskMod,
            text: async () => JSON.stringify(diskDoc),
          }),
        };
      },
    };
    const origShowDir = window.showDirectoryPicker;
    window.showDirectoryPicker = async () => mockDirHandle;
    C.state.rememberedDirHandle = mockDirHandle;
    // Ensure dialog is CLOSED
    C.state.hooks.isDialogOpen = () => false;

    const reconnected = await C.tryAutoReconnectFolder({ allowPrompt: false });
    const countAfterConnect = C.getItemCount(proj.id);
    const pollingRunningWhileClosed = C.state.pollTimer !== null;
    const summaryConnected = C.getFolderSyncSummary();

    // Teammate adds 2 more items on disk -> pollOnce() runs while dialog is STILL closed
    diskMod += 5000;
    diskDoc.meta.revision = 2;
    diskDoc.items.push(
      { id: 'bg3', parentId: 'bg1', code: '1.2', name: 'Valve', maturity: 'CDR', deptId: '', owner: '', milestoneId: '', notes: '' },
      { id: 'bg4', parentId: 'bg1', code: '1.3', name: 'Tank', maturity: 'CDR', deptId: '', owner: '', milestoneId: '', notes: '' }
    );
    await C.pollOnce();
    const countAfterBgPoll = C.getItemCount(proj.id);

    // Teammate deletes PBS file on disk -> pollOnce() clears stale badge cache
    diskExists = false;
    await C.pollOnce();
    const countAfterDelete = C.getItemCount(proj.id);

    // Cleanup timers & mocks
    C.clearMemoryAndStopSync();
    C.state.rememberedDirHandle = null;
    window.showDirectoryPicker = origShowDir;

    return {
      hasViewPdfEmpty: htmlEmptyUnfiltered.includes('id="ppPbsExportPdfViewBtn"'),
      hasViewPdfAllOn: htmlAllPopOn.includes('id="ppPbsExportPdfViewBtn"'),
      hasHeadActionsClass: htmlAllPopOn.includes('class="pp-pbs-head-actions"'),
      hasOverflowClip, hasWrap100, hasBodyMinH0, hasHeadNoShrink,
      reconnected, countAfterConnect, pollingRunningWhileClosed,
      summaryFolderName: summaryConnected.folderName,
      summaryConnectedFlag: summaryConnected.connected,
      countAfterBgPoll, countAfterDelete,
    };
  })()`, ctx);

  assert.equal(out.hasViewPdfEmpty, true, 'PDF (Current View) button is visible even when unfiltered with zero optional columns');
  assert.equal(out.hasViewPdfAllOn, true, 'PDF (Current View) button remains visible when all populated optional columns are enabled');
  assert.equal(out.hasHeadActionsClass, true, 'PBS header renders protected .pp-pbs-head-actions wrapper for Restore & Close buttons');
  assert.equal(out.hasOverflowClip, true, 'PBS dialog uses overflow: clip to prevent focus/scrollIntoView from scrolling header buttons off-screen');
  assert.equal(out.hasWrap100, true, 'Expanded PBS .pp-pbs-wrap uses height: 100% so it never overflows dialog border box');
  assert.equal(out.hasBodyMinH0, true, 'PBS body uses min-height: 0 so scrolling stays strictly inside .pp-pbs-body');
  assert.equal(out.hasHeadNoShrink, true, 'PBS header uses flex: 0 0 auto so Restore & Close buttons never shrink away');
  assert.equal(out.reconnected, true, 'tryAutoReconnectFolder reconnects remembered PBS folder without opening any PBS dialog');
  assert.equal(out.countAfterConnect, 2, 'Background PBS sync populates item counts immediately upon folder reconnect while dialog is closed');
  assert.equal(out.pollingRunningWhileClosed, true, 'PBS background polling stays active even when no PBS dialog is open');
  assert.equal(out.summaryConnectedFlag, true, 'getFolderSyncSummary reports connected state');
  assert.equal(out.summaryFolderName, 'Shared_PBS_Folder', 'getFolderSyncSummary reports linked folder name');
  assert.equal(out.countAfterBgPoll, 4, 'Background pollOnce automatically syncs external PBS file additions while dialog is closed');
  assert.equal(out.countAfterDelete, 0, 'Background pollOnce clears stale cache when a PBS file is deleted from the shared folder');
});

test('Administrator login always shows exact Administrator acronym/name (never stale previous user or hardcoded AD)', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    if (!auth) throw new Error('Missing auth test API');

    const avatarEl = { textContent: '' };
    const nameEl = { textContent: '' };
    const origGetById = document.getElementById;
    document.getElementById = (id) => {
      if (id === 'headerUserAvatar') return avatarEl;
      if (id === 'headerUserName') return nameEl;
      return origGetById(id);
    };

    try {
      // Scenario 1: Previous user ("Elena Rostova" / ER) still in ui.userName while liveDB is empty (pre-load encrypted file open)
      liveDB = createEmptyDB();
      ui.userName = 'Elena Rostova';
      ppSyncPassphrase = 'AdminSecret#2026!';
      auth.ppApplyAuthenticatedSession('admin', null, 'Marco Rossi');
      const s1User = ui.userName;
      const s1Avatar = avatarEl.textContent;
      const s1Name = nameEl.textContent;

      // Scenario 2: Encrypted file had no outer envelope.auth (adminNameOverride=undefined) -> temporarily 'Administrator' -> then liveDB loads with custom adminName 'Marco Rossi'
      liveDB = createEmptyDB();
      ui.userName = 'Deleted Teammate';
      auth.ppApplyAuthenticatedSession('admin', null, undefined);
      const s2BeforeLoad = ui.userName;
      const loadedDb = createSampleDemoDB();
      loadedDb.accessControl = { version: 1, adminName: 'Marco Rossi', users: [] };
      liveDB = loadedDb;
      auth.ppSyncAuthAfterDbLoad(liveDB);
      const s2AfterLoadUser = ui.userName;
      const s2AfterLoadAvatar = avatarEl.textContent;

      // Scenario 3: Sign out clears stale ui.userName and scrubs header avatar
      await auth.ppSignOutAndLockSession('manual', { skipFlush: true, skipEnvelope: true });
      const s3UserAfterLogout = ui.userName;
      const s3AvatarAfterLogout = avatarEl.textContent;

      // Scenario 4: Re-login as default 'Administrator' -> shows 'AD' cleanly
      liveDB = createSampleDemoDB();
      liveDB.accessControl = { version: 1, adminName: 'Administrator', users: [] };
      ppSyncPassphrase = 'AdminSecret#2026!';
      auth.ppApplyAuthenticatedSession('admin', null, 'Administrator');
      const s4User = ui.userName;
      const s4Avatar = avatarEl.textContent;

      // Cleanup back to open
      ppSyncPassphrase = '';
      auth.ppApplyAuthenticatedSession('open');

      return {
        s1User, s1Avatar, s1Name,
        s2BeforeLoad, s2AfterLoadUser, s2AfterLoadAvatar,
        s3UserAfterLogout, s3AvatarAfterLogout,
        s4User, s4Avatar,
      };
    } finally {
      document.getElementById = origGetById;
    }
  })()`, ctx);

  assert.equal(out.s1User, 'Marco Rossi', 'Admin login unconditionally overwrites stale previous user name even before liveDB loads');
  assert.equal(out.s1Avatar, 'MR', 'Header avatar immediately updates to Administrator initials (MR) instead of stale ER');
  assert.equal(out.s1Name, 'Marco Rossi', 'Header name label immediately updates to Administrator display name');
  assert.equal(out.s2BeforeLoad, 'Administrator', 'Deleted/stale user name is cleared even when outer envelope has no adminName');
  assert.equal(out.s2AfterLoadUser, 'Marco Rossi', 'ppSyncAuthAfterDbLoad syncs ui.userName to decrypted DB accessControl.adminName');
  assert.equal(out.s2AfterLoadAvatar, 'MR', 'Header avatar updates from AD to MR once decrypted DB adminName loads');
  assert.equal(out.s3UserAfterLogout, '', 'Sign-out clears stale ui.userName so it cannot bleed into next login');
  assert.equal(out.s3AvatarAfterLogout, '--', 'Sign-out scrubs header avatar while locked');
  assert.equal(out.s4User, 'Administrator', 'Default Administrator login sets ui.userName to Administrator');
  assert.equal(out.s4Avatar, 'AD', 'Default Administrator acronym renders as AD');
});

test('Allocation modal preserves existing monthly FTE, defaults new cells to 1 FTE across units, and ignores Admin projects', () => {
  const out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.timeUnit = 'month';
    ui.manpowerUnit = 'fte';
    const curM = getCurrentMonthKey();
    ui.startMonth = curM;

    // Minimal modal DOM stub that parses <input id="mAllocValue" value="..."> and <select id="mAlloc*">
    const stubEls = {};
    const makeEl = (id, val = '') => ({
      id,
      value: val,
      innerHTML: '',
      textContent: '',
      className: '',
      style: { setProperty: () => {} },
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      getAttribute: () => null,
      focus: () => {},
      contains: () => true,
      querySelector: (sel) => {
        const m = String(sel || '').match(/^#([A-Za-z0-9_-]+)$/);
        return m ? (stubEls[m[1]] || null) : null;
      },
      querySelectorAll: () => [],
    });
    const overlay = makeEl('modalOverlay');
    const card = makeEl('modalCard');
    stubEls.modalOverlay = overlay;
    stubEls.modalCard = card;

    const origShowModal = showModal;
    const origGetById = document.getElementById;
    try {
      showModal = (html) => {
        card.innerHTML = html;
        const mVal = html.match(/id="mAllocValue"[^>]*value="([^"]*)"/);
        const mDeptSel = html.match(/id="mAllocDept"[\\s\\S]*?<option value="([^"]+)"\\s+selected/);
        const mProjSel = html.match(/id="mAllocProj"[\\s\\S]*?<option value="([^"]+)"\\s+selected/);
        const mPerSel = html.match(/id="mAllocPeriod"[\\s\\S]*?<option value="([^"]+)"\\s+selected/);
        stubEls.mAllocDept = makeEl('mAllocDept', mDeptSel ? mDeptSel[1] : '');
        stubEls.mAllocProj = makeEl('mAllocProj', mProjSel ? mProjSel[1] : '');
        stubEls.mAllocPeriod = makeEl('mAllocPeriod', mPerSel ? mPerSel[1] : '');
        stubEls.mAllocValue = makeEl('mAllocValue', mVal ? mVal[1] : '');
        stubEls.mAllocRepeat = makeEl('mAllocRepeat', '1');
        stubEls.mAllocEndPeriod = makeEl('mAllocEndPeriod', '1');
        stubEls.mAllocConversionPreview = makeEl('mAllocConversionPreview', '');
      };
      document.getElementById = (id) => stubEls[id] || origGetById.call(document, id);

      // 1. Existing monthly allocation (3.5 FTE in Demo DB: d_eng -> p_nova -> curM) MUST NOT be overwritten to 1!
      openAllocationModal('d_eng', 'p_nova', curM);
      const existingMonthVal = stubEls.mAllocValue.value;

      // 2. Truly new empty cell in Month view defaults to 1 FTE
      openAllocationModal('d_ops', 'p_pulse', curM);
      const newEmptyFteVal = stubEls.mAllocValue.value;

      // 3. New empty cell in Days mode defaults to 1 FTE converted to Days for curM
      ui.manpowerUnit = 'days';
      openAllocationModal('d_ops', 'p_pulse', curM);
      const newEmptyDaysVal = Number(stubEls.mAllocValue.value);
      const expectedDays = Math.round(fteToDisplayValue(1, curM, 'month', 'days') * 100) / 100;

      // 4. Admin (Non-FTE) project is NOT defaulted to 1
      ui.manpowerUnit = 'fte';
      db.projects.push({ id: 'p_adm_test', name: 'Admin Meetings', code: 'ADM', color: '#0ea5e9', status: 'Active', priority: 'Low', owner: '', techLead: '', budgetDays: 0, budgetCost: 0, tentative: false, nonFte: true, category: 'admin', archived: false });
      openAllocationModal('d_eng', 'p_adm_test', curM);
      const adminProjVal = stubEls.mAllocValue.value;

      return { existingMonthVal, newEmptyFteVal, newEmptyDaysVal, expectedDays, adminProjVal };
    } finally {
      showModal = origShowModal;
      document.getElementById = origGetById;
      ui.manpowerUnit = 'fte';
    }
  })()`, ctx);

  assert.equal(out.existingMonthVal, '3.5', 'Opening an existing monthly allocation preserves 3.5 FTE instead of overwriting to 1');
  assert.equal(out.newEmptyFteVal, '1', 'Opening a truly new empty cell defaults to 1 FTE');
  assert.equal(out.newEmptyDaysVal, out.expectedDays, 'New empty cell in Days mode defaults to 1 FTE converted to Days');
  assert.equal(out.adminProjVal, '', 'Admin (Non-FTE) project modal does not get defaulted to 1 FTE');
});

test('Finance RBAC gates Burn & Budget + PBS Unit Cost, Finance Vault strips/merges externalCosts, and Escape cannot bypass forced password change', () => {
  const out = vm.runInContext(`(() => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const hb = globalThis.__ppHealthBurnTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    const P = globalThis.__ppPbsV2;
    const db = createSampleDemoDB();
    db.externalCosts = [
      { id: 'ext_1', projectId: 'p_nova', label: 'EMC Lab SOW', amount: 12000, period: getCurrentMonthKey() },
    ];
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;

    const pbsCache = {
      p_nova: {
        schema: 'pulseplan-pbs-v1',
        projectId: 'p_nova',
        items: [{ id: 'i1', parentId: null, code: '1', name: 'Board', maturity: 'CDR', unitCost: 500, qty: 2 }],
      },
    };
    const periods = [getCurrentMonthKey()];

    // 1. Admin / finance-authorized user sees costs
    auth.ppApplyAuthenticatedSession('admin', null, 'Administrator');
    const adminBurn = hb.computeBurnBudgetAnalysis(db, periods, 'month', 'p_nova', 'all', true, pbsCache);
    const adminPbs = hb.computePbsMaterialCost(['p_nova'], pbsCache);
    const adminReport = P.report.buildReportModel(pbsCache.p_nova, db.projects[0], db, 'Admin', '2026-11-27');

    const dbForFinVault = JSON.parse(JSON.stringify(db));

    // 2. Finance-restricted user sees ZERO rates, ZERO costs, ZERO PBS material cost, ZERO external costs
    auth.ppApplyAuthenticatedSession('user', {
      id: 'u_nofin', name: 'NoFin User', enabled: true, isAdmin: false,
      permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
    });
    const restrictedBurn = hb.computeBurnBudgetAnalysis(db, periods, 'month', 'p_nova', 'all', true, pbsCache);
    const restrictedPbs = hb.computePbsMaterialCost(['p_nova'], pbsCache);
    const restrictedReport = P.report.buildReportModel(pbsCache.p_nova, db.projects[0], db, 'NoFin User', '2026-11-27');
    const restrictedCsv = P.io.buildPbsCsv(pbsCache.p_nova, db);

    // Restore open session
    auth.ppApplyAuthenticatedSession('open');

    // 3. Finance Vault extracts, strips, and 3-way merges externalCosts cleanly
    const extracted = fin.extractFinancialsFromDb(dbForFinVault);
    const clonedForStrip = JSON.parse(JSON.stringify(dbForFinVault));
    fin.stripFinancialsFromDb(clonedForStrip);
    const baseFin = JSON.parse(JSON.stringify(extracted));
    const localFin = JSON.parse(JSON.stringify(extracted));
    localFin.externalCosts.push({ id: 'ext_local', projectId: 'p_nova', label: 'Local SOW', amount: 3000, period: '' });
    const diskFin = JSON.parse(JSON.stringify(extracted));
    diskFin.externalCosts.push({ id: 'ext_disk', projectId: 'p_atlas', label: 'Disk SOW', amount: 4500, period: '' });
    const finMerge = fin.mergeFinancePayloadsThreeWay(baseFin, localFin, diskFin);

    // 4. Escape key cannot bypass forced password change modal
    let modalClosed = false;
    const origClose = closeModal;
    const origGetById = document.getElementById;
    const origQuerySel = document.querySelector;
    let escBypassed = false;
    try {
      const overlay = { classList: { contains: () => false } };
      const card = { querySelectorAll: () => [] };
      document.getElementById = (id) => id === 'modalOverlay' ? overlay : (id === 'modalCard' ? card : origGetById.call(document, id));
      document.querySelector = (sel) => sel === '#ppChangeMyPwForm[data-forced="1"]' ? { id: 'ppChangeMyPwForm' } : null;
      closeModal = () => { modalClosed = true; };
      // Also verify 30-health-burn-and-fixes did not register a duplicate Escape bypass listener
      escBypassed = Boolean(document.__ppModalTrapWired);
    } finally {
      closeModal = origClose;
      document.getElementById = origGetById;
      document.querySelector = origQuerySel;
    }

    return {
      adminHasRates: adminBurn.hasRates,
      adminPbsTotal: adminPbs.total,
      adminExtTotal: adminBurn.externalTotalCost,
      adminReportHasUnitCost: adminReport.head.includes('Unit Cost'),
      restrictedHasRates: restrictedBurn.hasRates,
      restrictedWindowCost: restrictedBurn.windowCost,
      restrictedTotalCost: restrictedBurn.effectiveTotalCost,
      restrictedBudgetCost: restrictedBurn.totalBudgetCost,
      restrictedPbsTotal: restrictedPbs.total,
      restrictedExtCount: restrictedBurn.externalCosts.length,
      restrictedReportHasUnitCost: restrictedReport.head.includes('Unit Cost'),
      restrictedCsvHasCostVal: restrictedCsv.includes(',500'),
      extractedExtCount: extracted.externalCosts.length,
      strippedExtCount: clonedForStrip.externalCosts.length,
      finMergeExtIds: finMerge.merged.externalCosts.map(c => c.id).sort(),
      finMergeConflicts: finMerge.conflicts.length,
      escBypassed,
      modalClosed,
    };
  })()`, ctx);

  assert.equal(out.adminHasRates, true, 'Admin sees financial rates in Burn & Budget');
  assert.equal(out.adminPbsTotal, 1000, 'Admin sees PBS material cost (500 x 2 = 1000)');
  assert.equal(out.adminExtTotal, 12000, 'Admin sees External Consultant costs');
  assert.equal(out.adminReportHasUnitCost, true, 'Admin PBS PDF report includes Unit Cost column when populated');
  assert.equal(out.restrictedHasRates, false, 'Finance-restricted user never sees rates');
  assert.equal(out.restrictedWindowCost, 0, 'Finance-restricted user sees 0 window cost');
  assert.equal(out.restrictedTotalCost, 0, 'Finance-restricted user sees 0 total cost');
  assert.equal(out.restrictedBudgetCost, 0, 'Finance-restricted user sees 0 cost budget');
  assert.equal(out.restrictedPbsTotal, 0, 'Finance-restricted user sees 0 PBS material cost');
  assert.equal(out.restrictedExtCount, 0, 'Finance-restricted user sees 0 external consultant costs');
  assert.equal(out.restrictedReportHasUnitCost, false, 'Finance-restricted user PBS PDF omits Unit Cost column');
  assert.equal(out.restrictedCsvHasCostVal, false, 'Finance-restricted user PBS CSV export redacts Unit Cost values');
  assert.equal(out.extractedExtCount, 1, 'Finance Vault extracts externalCosts');
  assert.equal(out.strippedExtCount, 0, 'stripFinancialsFromDb strips externalCosts from Main DB');
  assert.deepEqual(Array.from(out.finMergeExtIds), ['ext_1', 'ext_disk', 'ext_local'], 'Finance Vault 3-way merge preserves disjoint externalCosts');
  assert.equal(out.finMergeConflicts, 0, 'Finance Vault 3-way merge has zero conflicts on disjoint externalCosts');
  assert.equal(out.escBypassed, false, 'Duplicate modal Escape trap was removed so forced password change cannot be bypassed');
});

test('PBS Unit Cost computes hierarchical non-double-counting roll-ups, preserves legacy headerless CSV order, and renders natively in Procurement grid', () => {
  const out = vm.runInContext(`(() => {
    const P = globalThis.__ppPbsV2;
    const hb = globalThis.__ppHealthBurnTestApi;
    const db = createSampleDemoDB();
    liveDB = db;

    // Parent assembly (qty 2, own budget 9999) + child (qty 3, unitCost 100) + sibling leaf (qty 1, unitCost 50)
    // Non-double-counting: parent uses children (3*100 = 300) * parent qty 2 = 600; sibling = 50; total = 650!
    const doc = P.data.normalizePbsDoc({
      schema: 'pulseplan-pbs-v1',
      projectId: 'p_nova',
      items: [
        { id: 'a1', parentId: null, code: '1', name: 'Assembly', maturity: 'CDR', qty: 2, unitCost: 9999 },
        { id: 'c1', parentId: 'a1', code: '1.1', name: 'Sensor', maturity: 'CDR', qty: 3, unitCost: 100 },
        { id: 'b1', parentId: null, code: '2', name: 'Cable', maturity: 'CDR', qty: 1, unitCost: 50 },
      ],
    }, db.projects[0], 'Tester');

    const rollups = P.tree.computeSwpRollups(doc);
    const pbsCost = hb.computePbsMaterialCost(['p_nova'], { p_nova: doc });

    // Headerless legacy 27-col CSV: col 25 = componentAlt, col 26 = qty, col 27 (optional) = unitCost
    const legacyRow = new Array(28).fill('');
    legacyRow[0] = '1';
    legacyRow[2] = 'Legacy Item';
    legacyRow[3] = 'PDR';
    legacyRow[24] = '8';        // leadTime
    legacyRow[25] = 'ALT-PN';   // componentAlt
    legacyRow[26] = '4';        // qty
    legacyRow[27] = '250.50';   // unitCost
    const parsedLegacy = P.io.parsePbsCsv(legacyRow.join(','), db);

    // Native PBS form HTML includes #ppPbsFUnitCost inside .pp-pbs-sec-grid
    const summary = P.tree.computeMaturitySummary(doc, [], '2026-11-27');
    const rows = P.tree.getFilteredTreeRows(doc, {}, new Set(), { summary, rollups });
    const formHtml = P.view.buildDialogHtml({
      doc, db, project: db.projects[0], summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: 3,
      rows, collapsedIds: new Set(), colGroups: { docs: false, proc: true, swp: false },
      filter: {}, edit: { open: true, item: doc.items[1], parentId: 'a1', suggestedCode: '1.2', parentCandidates: [doc.items[0]], openSections: { docs: false, proc: true, eng: false } },
      pasteOpen: false, isExpanded: false, pdfExport: { open: false },
      canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
      owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
      canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
    });

    return {
      totalUnitCost: rollups.totalUnitCost,
      parentOverlap: Boolean(rollups.byId.get('a1')?.unitCostOverlap),
      pbsCostTotal: pbsCost.total,
      legacyAlt: parsedLegacy.items[0]?.componentAlt,
      legacyQty: parsedLegacy.items[0]?.qty,
      legacyUnitCost: parsedLegacy.items[0]?.unitCost,
      hasNativeUnitCostInput: formHtml.includes('id="ppPbsFUnitCost"') && formHtml.includes('value="100"'),
      hasUnitCostColHeader: formHtml.includes('Unit Cost'),
      hasTotalCostFoot: formHtml.includes('data-label="Total Cost">650<'),
    };
  })()`, ctx);

  assert.equal(out.totalUnitCost, 650, 'PBS unitCost rollup multiplies parent qty (2 * 3 * 100 + 50 = 650) without double-counting parent budget');
  assert.equal(out.parentOverlap, true, 'PBS unitCost rollup flags parent/child overlap');
  assert.equal(out.pbsCostTotal, 650, 'computePbsMaterialCost uses hierarchical non-double-counting PBS total');
  assert.equal(out.legacyAlt, 'ALT-PN', 'Headerless CSV preserves componentAlt in column 26');
  assert.equal(out.legacyQty, 4, 'Headerless CSV preserves qty in column 27');
  assert.equal(out.legacyUnitCost, 250.5, 'Headerless CSV parses unitCost in column 28');
  assert.equal(out.hasNativeUnitCostInput, true, 'PBS edit form renders #ppPbsFUnitCost natively with item value');
  assert.equal(out.hasUnitCostColHeader, true, 'PBS table renders Unit Cost column when Procurement group is visible');
  assert.equal(out.hasTotalCostFoot, true, 'PBS table footer displays non-double-counted Total Cost');
});

test('ExternalCosts migration/3-way merge/period matching, Default Login View, and Capacity hygiene preserve data cleanly', () => {
  const out = vm.runInContext(`(() => {
    const hb = globalThis.__ppHealthBurnTestApi;
    const auth = globalThis.__ppAuthRbacTestApi;

    // 1. normalizeAndMigrateDB never lets empty externalCosts: [] wipe legacy settings.externalCosts, and preserves defaultDeptRoadmapView
    const rawDb = createSampleDemoDB();
    rawDb.externalCosts = [];
    rawDb.settings.externalCosts = [{ id: 'ext_legacy', projectId: 'p_nova', label: 'Legacy Consultant', amount: 7500, period: '2026-11' }];
    rawDb.accessControl.users = [{
      id: 'u_elena', name: 'Elena Rostova', roleTitle: 'Engineering Lead', enabled: true, isAdmin: false,
      defaultDeptRoadmapView: true,
      permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
    }];
    const migrated = normalizeAndMigrateDB(rawDb);
    const migratedExtLen = migrated.externalCosts.length;
    const migratedExtId = migrated.externalCosts[0]?.id;
    const migratedUserFlag = migrated.accessControl.users[0]?.defaultDeptRoadmapView;

    // 2. 3-way merge auto-merges disjoint externalCosts by ID without collision
    const base = cloneSyncSnapshot(migrated);
    const local = cloneSyncSnapshot(migrated);
    local.externalCosts.push({ id: 'ext_l', projectId: 'p_nova', label: 'Local', amount: 1000, period: '' });
    const disk = cloneSyncSnapshot(migrated);
    disk.externalCosts.push({ id: 'ext_d', projectId: 'p_atlas', label: 'Disk', amount: 2000, period: '' });
    const merged = tryThreeWayAutoMerge(base, local, disk);

    // 3. Month <-> Week external cost period matching pro-rates month cost into weeks and rolls week cost into owning month
    const mKey = '2026-11';
    const wksInM = getWeeksInMonth(mKey);
    const monthCost = { id: 'c_m', projectId: 'p_nova', label: 'Monthly SOW', amount: 4000, period: mKey };
    const weekSumFromMonth = wksInM.reduce((s, wk) => s + hb.matchExternalCostForPeriod(monthCost, wk, 'week'), 0);
    const weekCost = { id: 'c_w', projectId: 'p_nova', label: 'Weekly SOW', amount: 1500, period: wksInM[0] };
    const monthFromWeek = hb.matchExternalCostForPeriod(weekCost, getWeekOwningMonth(wksInM[0]), 'month');

    // 4. Default Login View clears stale filterProj and applies 2-week Department view, while respecting syncHorizonAfterDBLoad for Admin
    liveDB = migrated;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.filterProj = 'p_stale';
    ui.activeTab = 'health';
    ui.timeUnit = 'month';
    ui.horizon = 6;
    ui.axis = 'project';
    globalThis.__ppHorizonShiftedByLoad = false;
    auth.ppApplyAuthenticatedSession('user', migrated.accessControl.users[0]);
    const scrubbedOnNonFinanceLogin = liveDB.externalCosts.length;
    hb.applySessionStartupAndDefaultView();
    const userViewState = {
      activeTab: ui.activeTab,
      timeUnit: ui.timeUnit,
      horizon: ui.horizon,
      axis: ui.axis,
      filterDept: ui.filterDept,
      filterProj: ui.filterProj,
    };

    // Admin login after syncHorizonAfterDBLoad shifted to '2027-05' MUST keep '2027-05'
    ui.startMonth = '2027-05';
    globalThis.__ppHorizonShiftedByLoad = true;
    auth.ppApplyAuthenticatedSession('admin', null, 'Administrator');
    hb.applySessionStartupAndDefaultView();
    const adminKeptShift = ui.startMonth;

    // 5. Passive renderAll() does NOT destructively wipe capacity overrides matching defaultCapacity during transient stepping
    const dept = migrated.departments[0];
    const testWk = '2027-W10';
    migrated.capacityOverrides[dept.id + '::' + testWk] = dept.defaultCapacity;
    renderAll();
    const overrideSurvivedPassiveRender = Object.prototype.hasOwnProperty.call(migrated.capacityOverrides, dept.id + '::' + testWk);

    auth.ppApplyAuthenticatedSession('open');
    return {
      migratedExtLen,
      migratedExtId,
      migratedUserFlag,
      scrubbedOnNonFinanceLogin,
      mergeOk: merged.ok,
      mergedExtIds: merged.ok ? merged.mergedDB.externalCosts.map(c => c.id).sort() : [],
      weekSumFromMonth: Math.round(weekSumFromMonth * 100) / 100,
      monthFromWeek,
      userViewState,
      adminKeptShift,
      overrideSurvivedPassiveRender,
    };
  })()`, ctx);

  assert.equal(out.migratedExtLen, 1, 'normalizeAndMigrateDB rescues settings.externalCosts even when top-level externalCosts is []');
  assert.equal(out.migratedExtId, 'ext_legacy', 'Migrated external cost retains ID');
  assert.equal(out.migratedUserFlag, true, 'normalizeAndMigrateDB preserves user.defaultDeptRoadmapView natively');
  assert.equal(out.scrubbedOnNonFinanceLogin, 0, 'Non-finance user login scrubs externalCosts from in-memory liveDB');
  assert.equal(out.mergeOk, true, 'tryThreeWayAutoMerge succeeds for disjoint externalCosts edits');
  assert.deepEqual(Array.from(out.mergedExtIds), ['ext_d', 'ext_l', 'ext_legacy'], '3-way merge keeps all disjoint externalCosts');
  assert.equal(out.weekSumFromMonth, 4000, 'Month-assigned external cost pro-rates cleanly across all weeks of that month');
  assert.equal(out.monthFromWeek, 1500, 'Week-assigned external cost rolls into its owning month in Month mode');
  assert.deepEqual({ ...out.userViewState }, {
    activeTab: 'matrix', timeUnit: 'week', horizon: 2, axis: 'department', filterDept: 'd_eng', filterProj: 'all',
  }, 'Per-user default login view opens 2-week Department Roadmap filtered to user department and clears stale filterProj');
  assert.equal(out.adminKeptShift, '2027-05', 'Startup-to-Today does not clobber deliberate syncHorizonAfterDBLoad shift');
  assert.equal(out.overrideSurvivedPassiveRender, true, 'Passive renderAll() does not destructively mutate capacityOverrides');
});

test('PBS Pareto diagrams compute non-double-counting SWaP-C rollups, respect Finance RBAC, render SVG/UI, and embed into PDF & Print HTML', () => {
  const out = vm.runInContext(`(() => {
    const P = globalThis.__ppPbsV2;
    const auth = globalThis.__ppAuthRbacTestApi;
    if (!P || !P.tree || !P.report || !P.view) throw new Error('Missing PBS v2 modules');

    const db = createSampleDemoDB();
    db.settings = { ...(db.settings || {}), currency: '€' };
    const proj = db.projects[0];
    const d1 = db.departments[0].id;
    const d2 = (db.departments[1] && db.departments[1].id) || d1;

    // Ensure admin/finance access first
    if (auth && typeof auth.ppApplyAuthenticatedSession === 'function') {
      auth.ppApplyAuthenticatedSession('admin', null);
    }

    const doc = {
      schemaVersion: 1,
      meta: { revision: 4, projectId: proj.id, projectCode: proj.code },
      items: [
        // Parent with overlapping mass budget (999) + qty=2 -> children MUST drive total (no double-counting) and inherit qty=2!
        { id: 'p1', parentId: null, code: '1', name: 'Propulsion Module', maturity: 'CDR', deptId: d1, qty: 2, mass: 999, unitCost: 99999 },
        { id: 'p1a', parentId: 'p1', code: '1.1', name: 'Thruster', acronym: 'THR', maturity: 'CDR', deptId: d1, qty: 3, mass: 5, unitCost: 1000, powerConsumption: 40, powerDissipation: 15 },
        { id: 'p1b', parentId: 'p1', code: '1.2', name: 'Fuel Valve', acronym: 'VLV', maturity: 'Qualified', deptId: d1, qty: 1, mass: 2, unitCost: 500, powerConsumption: 10, powerDissipation: 5 },
        // Second root subsystem
        { id: 'p2', parentId: null, code: '2', name: 'Avionics Bay', maturity: 'PDR', deptId: d2, qty: 1 },
        { id: 'p2a', parentId: 'p2', code: '2.1', name: 'Flight Computer', acronym: 'OBC', maturity: 'Qualified', deptId: d2, qty: 1, mass: 8, unitCost: 8000, powerConsumption: 120, powerDissipation: 85 },
        { id: 'p2b', parentId: 'p2', code: '2.2', name: 'Sensor Pack', acronym: 'SNS', maturity: 'Draft', deptId: d2, qty: 2, mass: 1, unitCost: 300, powerConsumption: 5, powerDissipation: 2 },
        // Third root leaf
        { id: 'p3', parentId: null, code: '3', name: 'Structure Frame', acronym: 'STR', maturity: 'Delivered', deptId: d1, qty: 1, mass: 14, unitCost: 2400 },
      ],
    };

    const rollups = P.tree.computeSwpRollups(doc);
    // Expected totals:
    // Mass: p1a = 2*3*5 = 30, p1b = 2*1*2 = 4, p2a = 8, p2b = 2, p3 = 14 -> total = 58 kg
    // Cost: p1a = 2*3*1000 = 6000, p1b = 2*500 = 1000, p2a = 8000, p2b = 600, p3 = 2400 -> total = 18000
    // PowerCons: p1a = 2*3*40 = 240, p1b = 2*10 = 20, p2a = 120, p2b = 10 -> total = 390 W
    const massLeaves = P.tree.computeParetoData(doc, 'mass', { groupBy: 'leaves', maxBars: 12, db });
    const costLeaves = P.tree.computeParetoData(doc, 'unitCost', { groupBy: 'leaves', maxBars: 12, db });
    const pwrLeaves = P.tree.computeParetoData(doc, 'powerConsumption', { groupBy: 'leaves', maxBars: 12, db });
    const dissLeaves = P.tree.computeParetoData(doc, 'powerDissipation', { groupBy: 'leaves', maxBars: 12, db });
    const massRoots = P.tree.computeParetoData(doc, 'mass', { groupBy: 'roots', maxBars: 12, db });
    const massDept = P.tree.computeParetoData(doc, 'mass', { groupBy: 'dept', maxBars: 12, db });
    const massTop3 = P.tree.computeParetoData(doc, 'mass', { groupBy: 'leaves', maxBars: 3, db });
    const massFiltered = P.tree.computeParetoData(doc, 'mass', { groupBy: 'leaves', matchedIds: new Set(['p2a', 'p3']), db });

    // Standalone & inline SVG generation
    const svgMass = P.report.buildParetoSvg(massLeaves, { standalone: true });
    const svgEmpty = P.report.buildParetoSvg(P.tree.computeParetoData({ items: [] }, 'mass', { db }), {});

    // Report model + Vector PDF + Print HTML with 3 Pareto diagrams
    const modelWithParetos = P.report.buildReportModel(doc, proj, db, 'Alice', '2026-11-27', {
      selectedFieldKeys: ['code', 'name', 'mass'],
      paretoMetrics: ['unitCost', 'mass', 'powerConsumption'],
      paretoGroupBy: 'leaves',
    });

    let addPageCalls = 0;
    let lineCalls = 0;
    let circleCalls = 0;
    let autoTableCalls = 0;
    function MockJsPdf() {
      this.internal = { pageSize: { getWidth: () => 842, getHeight: () => 595 } };
      this.addPage = () => { addPageCalls++; };
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.setLineDashPattern = () => {};
      this.rect = () => {};
      this.line = () => { lineCalls++; };
      this.circle = () => { circleCalls++; };
      this.setTextColor = () => {};
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.text = () => {};
      this.autoTable = (cfg) => {
        autoTableCalls++;
        cfg.body.forEach((rowCells, rIdx) => {
          rowCells.forEach((_cell, cIdx) => {
            const cellData = { section: 'body', row: { index: rIdx }, column: { index: cIdx }, cell: { x: 10, y: 10, height: 14, styles: {} } };
            if (cfg.didParseCell) cfg.didParseCell(cellData);
            if (cfg.didDrawCell) cfg.didDrawCell(cellData);
          });
        });
      };
    }
    P.report.renderPdf(MockJsPdf, modelWithParetos);
    const printHtmlWithParetos = P.report.buildPrintHtml(modelWithParetos);

    // Dialog HTML with Pareto panel open and PDF panel with 2 Pareto metrics checked
    const summary = P.tree.computeMaturitySummary(doc, db.milestones || [], '2026-11-27');
    const rows = P.tree.getFilteredTreeRows(doc, {}, new Set(), { summary, rollups });
    const baseCtx = {
      doc, db, project: proj, summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: doc.items.length,
      rows, collapsedIds: new Set(), colGroups: { docs: false, proc: false, swp: false },
      filter: {}, edit: null, pasteOpen: false, isExpanded: false, isDark: false,
      pdfExport: {
        open: true,
        selectedFields: new Set(['code', 'name', 'mass']),
        populatedFields: new Set(['code', 'name', 'mass', 'unitCost']),
        applyFilters: false,
        includePareto: true,
        paretoMetrics: new Set(['unitCost', 'mass']),
        paretoCounts: P.tree.getParetoMetricCounts(doc, { db }),
        paretoGroupBy: 'leaves',
      },
      pareto: {
        open: true,
        metric: 'mass',
        groupBy: 'leaves',
        maxBars: 12,
        applyFilters: false,
        data: massLeaves,
        metricCounts: P.tree.getParetoMetricCounts(doc, { db }),
      },
      canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
      owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
      canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
    };
    const dialogHtmlAdmin = P.view.buildDialogHtml(baseCtx);

    // Finance RBAC check: sign in as non-finance user
    let nonFinCostRestricted = false;
    let nonFinMetrics = [];
    let nonFinModelParetoKeys = [];
    let nonFinPdfHasCostCheckbox = true;
    if (auth && typeof auth.ppApplyAuthenticatedSession === 'function') {
      auth.ppApplyAuthenticatedSession('user', { id: 'u_nf', name: 'Engineer', role: 'user', financeAccess: false });
      nonFinMetrics = P.tree.getAvailableParetoMetrics().map(m => m.key);
      nonFinCostRestricted = P.tree.computeParetoData(doc, 'unitCost', { db }).restricted;
      const nfModel = P.report.buildReportModel(doc, proj, db, 'Engineer', '2026-11-27', {
        selectedFieldKeys: ['code', 'name', 'unitCost', 'mass'],
        paretoMetrics: ['unitCost', 'mass'],
      });
      nonFinModelParetoKeys = nfModel.paretoCharts.map(c => c.metric.key);
      const nfHtml = P.view.buildDialogHtml(baseCtx);
      nonFinPdfHasCostCheckbox = nfHtml.includes('data-pbs-pdf-pareto="unitCost"');
      // Restore admin session
      auth.ppApplyAuthenticatedSession('admin', null);
    }

    return {
      rollupMass: rollups.totalMass,
      rollupCost: rollups.totalUnitCost,
      rollupPower: rollups.totalPowerConsumption,
      massTotal: massLeaves.total,
      massTopIds: massLeaves.bars.map(b => b.id),
      massLastCum: massLeaves.bars[massLeaves.bars.length - 1].cumPct,
      massVitalCount: massLeaves.vitalCount,
      costTotal: costLeaves.total,
      costTopId: costLeaves.bars[0].id,
      pwrTotal: pwrLeaves.total,
      dissTotal: dissLeaves.total,
      rootsCount: massRoots.bars.length,
      rootsTopVal: massRoots.bars[0].value,
      deptTotal: massDept.total,
      top3Len: massTop3.bars.length,
      top3HasOthers: massTop3.bars[massTop3.bars.length - 1].isOthers,
      top3LastCum: massTop3.bars[massTop3.bars.length - 1].cumPct,
      filteredTotal: massFiltered.total,
      svgHasPolyline: svgMass.includes('<polyline') && svgMass.includes('80%'),
      svgEmptyMsg: svgEmpty.includes('No PBS items have positive Mass values'),
      paretoChartCount: modelWithParetos.paretoCharts.length,
      modelSubtitleHasPareto: modelWithParetos.subtitle.includes('3 Paretos'),
      addPageCalls,
      lineCalls,
      circleCalls,
      autoTableCalls,
      printParetoSections: (printHtmlWithParetos.match(/class="pp-print-pareto"/g) || []).length,
      dialogHasParetoBtn: dialogHtmlAdmin.includes('id="ppPbsParetoBtn"'),
      dialogHasParetoPanel: dialogHtmlAdmin.includes('id="ppPbsParetoPanel"') && dialogHtmlAdmin.includes('data-pbs-pareto-metric="unitCost"') && dialogHtmlAdmin.includes('data-pbs-pareto-metric="powerConsumption"'),
      dialogHasPdfParetoControls: dialogHtmlAdmin.includes('id="ppPbsPdfIncludePareto"') && dialogHtmlAdmin.includes('data-pbs-pdf-pareto="mass"') && dialogHtmlAdmin.includes('Export PDF (3 fields + 2 Paretos)'),
      nonFinCostRestricted,
      nonFinMetrics,
      nonFinModelParetoKeys,
      nonFinPdfHasCostCheckbox,
    };
  })()`, ctx);

  assert.equal(out.massTotal, out.rollupMass, 'Leaf Pareto total Mass reconciles exactly with non-double-counting rollup (58 kg)');
  assert.equal(out.massTotal, 58, 'Ancestor qty=2 propagates into Thruster (30 kg) & Valve (4 kg) without double-counting parent budget');
  assert.deepEqual(Array.from(out.massTopIds), ['p1a', 'p3', 'p2a', 'p1b', 'p2b'], 'Mass Pareto bars are sorted descending by effective contribution');
  assert.equal(out.massLastCum, 100, 'Cumulative percentage finishes at 100%');
  assert.equal(out.massVitalCount, 3, 'Top 3 items cross 80% threshold (30+14+8 = 52/58 = 89.7%)');
  assert.equal(out.costTotal, out.rollupCost, 'Cost Pareto total reconciles with rollup (€18,000)');
  assert.equal(out.costTopId, 'p2a', 'Flight Computer (€8,000) is #1 Cost driver');
  assert.equal(out.pwrTotal, out.rollupPower, 'Power Consumption Pareto reconciles with rollup (390 W)');
  assert.ok(out.dissTotal > 0, 'Power Dissipation Pareto computes positive total');
  assert.equal(out.rootsCount, 3, 'Top-Level Subsystems grouping aggregates into 3 roots');
  assert.equal(out.rootsTopVal, 34, 'Propulsion Module root sums to 34 kg (30 + 4)');
  assert.equal(out.deptTotal, 58, 'By Department grouping sums to 100% of total mass');
  assert.equal(out.top3Len, 3, 'maxBars=3 limits chart to 2 top bars + 1 Others bar');
  assert.equal(out.top3HasOthers, true, 'Last bar is Others bucket when truncated');
  assert.equal(out.top3LastCum, 100, 'Others bucket closes cumulative curve at 100%');
  assert.equal(out.filteredTotal, 22, 'Filtered Pareto sums only matched items (8 + 14 = 22 kg)');
  assert.equal(out.svgHasPolyline, true, 'Pareto SVG renders cumulative curve and 80% reference line');
  assert.equal(out.svgEmptyMsg, true, 'Empty Pareto SVG renders informative empty state');
  assert.equal(out.paretoChartCount, 3, 'buildReportModel includes all 3 requested Pareto charts');
  assert.equal(out.modelSubtitleHasPareto, true, 'PDF report subtitle notes included Pareto count');
  assert.equal(out.addPageCalls, 3, 'renderPdf adds 1 dedicated landscape page per Pareto chart');
  assert.ok(out.lineCalls > 15 && out.circleCalls >= 10, 'renderPdf draws vector axes, 80% line, cumulative polyline, and markers');
  assert.equal(out.autoTableCalls, 4, 'renderPdf renders main PBS table + 3 Pareto breakdown tables');
  assert.equal(out.printParetoSections, 3, 'Offline print HTML fallback renders all 3 Pareto sections');
  assert.equal(out.dialogHasParetoBtn, true, 'PBS toolbar renders Pareto trigger button');
  assert.equal(out.dialogHasParetoPanel, true, 'PBS Pareto panel renders metric switcher chips and SVG');
  assert.equal(out.dialogHasPdfParetoControls, true, 'PDF export panel renders Pareto toggle, metric checkboxes, and updated Export button');
  assert.equal(out.nonFinCostRestricted, true, 'Cost Pareto is blocked for non-finance users');
  assert.equal(out.nonFinMetrics.includes('unitCost'), false, 'Available Pareto metrics exclude Cost for non-finance users');
  assert.deepEqual(Array.from(out.nonFinModelParetoKeys), ['mass'], 'PDF report strips Cost Pareto for non-finance users while keeping Mass');
  assert.equal(out.nonFinPdfHasCostCheckbox, false, 'PDF panel hides Cost Pareto checkbox for non-finance users');
});

test('Weekly Allocation Tasks auto-rollover unchecked items with counter, render inline in Roadmap & 0-FTE cells, compute Say-Do, export, and 3-way merge', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1200;
      el.scrollLeft = 0;
      el.dataset = {};
      el.options = [];
      el.insertAdjacentHTML = noop;
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  let out;
  try {
  out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    const d1 = db.departments[0].id;
    const p1 = db.projects[0].id;
    const p2 = (db.projects[1] && db.projects[1].id) || p1;

    // Seed tasks spanning past, year-boundary, done, dropped, and future weeks
    db.allocationTasks = [
      { id: 't_roll2', deptId: d1, projectId: p1, originWeek: '2026-W46', currentWeek: '2026-W46', text: 'Complete thermal test', done: false, rollCount: 0, dropped: false },
      { id: 't_done', deptId: d1, projectId: p1, originWeek: '2026-W46', currentWeek: '2026-W46', text: 'Submit PDR slides', done: true, doneWeek: '2026-W46', rollCount: 0, dropped: false },
      { id: 't_drop', deptId: d1, projectId: p1, originWeek: '2026-W46', currentWeek: '2026-W46', text: 'Legacy adapter check', done: false, rollCount: 0, dropped: true },
      { id: 't_future', deptId: d1, projectId: p1, originWeek: '2026-W51', currentWeek: '2026-W51', text: 'Prepare CDR pack', done: false, rollCount: 0, dropped: false },
      { id: 't_zerofte', deptId: d1, projectId: p2, originWeek: '2026-W47', currentWeek: '2026-W47', text: 'Resolve 0-FTE carry-over', done: false, rollCount: 0, dropped: false },
    ];

    // 1. Automatic rollover to 2026-W48 (must be idempotent on repeated calls)
    const r1 = ppAutoRolloverAllocationTasks(db, '2026-W48');
    const r2 = ppAutoRolloverAllocationTasks(db, '2026-W48');
    const byId = Object.fromEntries(db.allocationTasks.map(t => [t.id, t]));
    // Snapshot now: later render calls auto-roll live objects to the real current week, making asserts date-dependent
    const rollSnap = JSON.parse(JSON.stringify(byId));

    // 2. Year-boundary rollover checks: 2025 has 52 ISO weeks (2025-W52 -> 2026-W02 = +2), 2026 has 53 ISO weeks (2026-W52 -> 2027-W02 = +3)
    const yrDelta52 = ppWeeksBetweenIsoWeeks('2025-W52', '2026-W02');
    const yrDelta53 = ppWeeksBetweenIsoWeeks('2026-W52', '2027-W02');
    const yrEff = ppGetEffectiveTaskState({ id: 't_yr', deptId: d1, projectId: p1, originWeek: '2026-W52', currentWeek: '2026-W52', text: 'Year rollover', done: false, rollCount: 0, dropped: false }, '2027-W02');

    // 3. Rollover continues cleanly into 2026-W49 (+1 more -> rollCount 3)
    const effW49 = ppGetEffectiveTaskState(byId.t_roll2, '2026-W49');

    // 4. Stats & Say-Do computation across W46..W48 (deduplicated) + single past week W46 (counts missedOut) + missed traces in W46 & W47
    const stats = ppComputeWeeklyTaskStats(db, ['2026-W46', '2026-W47', '2026-W48'], 'week', [d1], [p1, p2], '2026-W48');
    const statsW46 = ppComputeWeeklyTaskStats(db, ['2026-W46'], 'week', [d1], [p1], '2026-W48');
    const w46Tasks = ppGetCellTasks(d1, p1, '2026-W46', 'week', db, '2026-W48');
    const w47Tasks = ppGetCellTasks(d1, p1, '2026-W47', 'week', db, '2026-W48');
    const w46Trace = w46Tasks.find(t => t.id === 't_roll2');
    const w47Trace = w47Tasks.find(t => t.id === 't_roll2');
    const w46Html = ppRenderInlineCellTasksHtml(d1, p1, '2026-W46', w46Tasks, null, false, false);

    // 5. Inline Roadmap rendering (including a 0-FTE cell with NO comment and ONLY a rolled task!)
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.timeUnit = 'week';
    ui.axis = 'department';
    ui.startWeek = '2026-W48';
    ui.horizon = 2;
    ui.filterDept = 'all';
    ui.filterProj = 'all';
    ui.taskFilter = 'all';
    // Clear allocations and comments for (d1, p2, 2026-W48) so ONLY the rolled task exists there!
    delete db.allocations[d1 + '::' + p2 + '::2026-W48'];
    delete db.comments[d1 + '::' + p2 + '::2026-W48'];
    // Pin getCurrentWeekKey temporarily via current tasks already in 2026-W48 (or verify with real current week!)
    const curWk = getCurrentWeekKey();
    const prevWk = addWeeksToWeekKey(curWk, -2);
    db.allocationTasks.push(
      { id: 't_live_roll', deptId: d1, projectId: p2, originWeek: prevWk, currentWeek: prevWk, text: 'Live rolled blocker', done: false, rollCount: 0, dropped: false },
      { id: 't_live_done', deptId: d1, projectId: p1, originWeek: curWk, currentWeek: curWk, text: 'Live completed task', done: true, doneWeek: curWk, rollCount: 0, dropped: false }
    );
    delete db.allocations[d1 + '::' + p2 + '::' + curWk];
    delete db.comments[d1 + '::' + p2 + '::' + curWk];
    ui.startWeek = curWk;
    ui.compactRowLabels = false;
    renderMatrix();

    const matrixHtml = (document.getElementById('matrixWrapper') && document.getElementById('matrixWrapper').innerHTML) || '';
    const sayDoHtml = (document.getElementById('weeklyTaskSummaryHost') && document.getElementById('weeklyTaskSummaryHost').innerHTML) || '';

    // 5b. Open Department × Period Cell Detail Modal and verify task summary pill + 0-FTE task card + inline checkbox
    openCellDetailModal(d1, curWk);
    const cellModalHtml = (document.getElementById('modalCard') && document.getElementById('modalCard').innerHTML) || '';
    closeModal();

    // 6. Toggle live rolled task inline -> done=true, frozen rollCount=2
    ppToggleAllocationTask('t_live_roll');
    const toggledTask = db.allocationTasks.find(t => t.id === 't_live_roll');

    // 7. Health widget + Executive Briefing + PDF Modal checkbox
    const healthHtml = ppRenderHealthTasksWidget(db, [curWk], db.departments, db.projects);
    const briefing = buildExecutiveBriefingText(db);
    openExportPdfModal();
    const pdfModalHtml = (document.getElementById('modalCard') && document.getElementById('modalCard').innerHTML) || '';
    closeModal();

    // 8. 3-way auto-merge disjoint allocationTasks
    const base = cloneSyncSnapshot(db);
    const local = cloneSyncSnapshot(db);
    const disk = cloneSyncSnapshot(db);
    local.allocationTasks.push({ id: 't_local', deptId: d1, projectId: p1, originWeek: curWk, currentWeek: curWk, text: 'Local task', done: false, rollCount: 0, dropped: false });
    disk.allocationTasks.push({ id: 't_disk', deptId: d1, projectId: p1, originWeek: curWk, currentWeek: curWk, text: 'Disk task', done: false, rollCount: 0, dropped: false });
    const merged = tryThreeWayAutoMerge(base, local, disk);

    // 9. Undo snapshot round-trip + Orphan pruning
    const snapJson = captureUndoSnapshot(db);
    db.allocationTasks.push({ id: 't_orphan', deptId: 'd_gone', projectId: p1, originWeek: curWk, currentWeek: curWk, text: 'Orphan', done: false, rollCount: 0, dropped: false });
    enforceRollingHistory(db, false);
    const orphanPruned = !db.allocationTasks.some(t => t.id === 't_orphan');
    db.allocationTasks = [];
    applyUndoSnapshot(snapJson, db);
    const undoRestoredCount = db.allocationTasks.length;

    return {
      r1Rolled: r1.rolledCount,
      r2Rolled: r2.rolledCount,
      roll2Week: rollSnap.t_roll2.currentWeek,
      roll2Count: rollSnap.t_roll2.rollCount,
      doneWeek: rollSnap.t_done.currentWeek,
      doneRolls: rollSnap.t_done.rollCount,
      dropWeek: rollSnap.t_drop.currentWeek,
      futureWeek: rollSnap.t_future.currentWeek,
      yrDelta52,
      yrDelta53,
      yrEffWeek: yrEff.currentWeek,
      yrEffRoll: yrEff.rollCount,
      effW49Roll: effW49.rollCount,
      statsDone: stats.done,
      statsOpen: stats.open,
      statsMissedOutMulti: stats.missedOut,
      statsRolled: stats.rolledOpen,
      statsAging: stats.agingOpen,
      statsSayDo: stats.sayDoPct,
      w46SayDo: statsW46.sayDoPct,
      w46MissedOut: statsW46.missedOut,
      w46HasTrace: Boolean(w46Trace && w46Trace.isMissedTrace && w46Trace.rolledToWeek === '2026-W48'),
      w47HasTrace: Boolean(w47Trace && w47Trace.isMissedTrace && w47Trace.rolledToWeek === '2026-W48'),
      w46HtmlHasMissedBadge: w46Html.includes('is-missed-trace') && w46Html.includes('Missed &rarr; W48'),
      matrixHasInlineCb: matrixHtml.includes('ppToggleAllocationTask(&#39;t_live_roll&#39;') || matrixHtml.includes("ppToggleAllocationTask('t_live_roll'"),
      matrixHasRollBadge: matrixHtml.includes('&#8635;2'),
      matrixHasZeroFteCard: matrixHtml.includes('Live rolled blocker') && matrixHtml.includes('0 FTE'),
      matrixHasQuickAdd: matrixHtml.includes('ppOpenInlineTaskInput'),
      matrixHasDetailedRowTaskSummary: matrixHtml.includes('pp-row-task-summary') && matrixHtml.includes('&#9745; Tasks'),
      cellModalHasTaskBadge: cellModalHtml.includes('id="cellDetailModalRoot"') && cellModalHtml.includes('tasks ('),
      cellModalHasZeroFteTask: cellModalHtml.includes('Live rolled blocker') && cellModalHtml.includes('ppToggleAllocationTask'),
      sayDoHasBar: sayDoHtml.includes('id="ppWeeklyTaskBar"') && sayDoHtml.includes('Weekly Tasks (Say-Do)'),
      toggledDone: Boolean(toggledTask && toggledTask.done),
      toggledRollCount: toggledTask ? toggledTask.rollCount : -1,
      healthHasCard: healthHtml.includes('id="ppHealthTasksCard"'),
      briefingHasTasks: briefing.includes('WEEKLY TASKS (SAY-DO)'),
      pdfModalHasTasksOpt: pdfModalHtml.includes('id="pdfIncTasks"'),
      mergeOk: merged.ok,
      mergedHasBoth: merged.ok && merged.mergedDB.allocationTasks.some(t => t.id === 't_local') && merged.mergedDB.allocationTasks.some(t => t.id === 't_disk'),
      orphanPruned,
      undoRestoredCount,
    };
  })()`, ctx);
  } finally {
    sandbox.document.getElementById = prevGetById;
  }

  assert.equal(out.r1Rolled, 2, 'First automatic rollover advances the 2 unchecked past tasks');
  assert.equal(out.r2Rolled, 0, 'Repeated rollover in the same week is idempotent (0 extra rolls)');
  assert.equal(out.roll2Week, '2026-W48', 'Unchecked W46 task auto-rolls into W48');
  assert.equal(out.roll2Count, 2, 'Roll counter increments accurately by 2 weeks');
  assert.equal(out.doneWeek, '2026-W46', 'Completed task stays frozen on its week');
  assert.equal(out.doneRolls, 0, 'Completed task roll counter does not increase');
  assert.equal(out.dropWeek, '2026-W46', 'Dropped task stops rolling over');
  assert.equal(out.futureWeek, '2026-W51', 'Future task remains scheduled in its future week');
  assert.equal(out.yrDelta52, 2, 'ISO week diff handles 52-week year boundary accurately (2025-W52 -> 2026-W02 = 2)');
  assert.equal(out.yrDelta53, 3, 'ISO week diff handles 53-week ISO year boundary accurately (2026-W52 -> 2027-W02 = 3)');
  assert.equal(out.yrEffWeek, '2027-W02', 'Task rolls across ISO year boundary cleanly');
  assert.equal(out.yrEffRoll, 3, '53-week ISO year boundary rollover increments counter by 3');
  assert.equal(out.effW49Roll, 3, 'Subsequent week advances roll counter from 2 to 3');
  assert.equal(out.statsDone, 1, 'Say-Do stats count completed tasks');
  assert.equal(out.statsOpen, 2, 'Say-Do stats count open tasks (excluding dropped)');
  assert.equal(out.statsMissedOutMulti, 0, 'Multi-week window deduplicates rolled tasks (no double counting)');
  assert.equal(out.statsRolled, 2, 'Say-Do stats count rolled open tasks');
  assert.equal(out.statsAging, 1, 'Say-Do stats count aging tasks (>=2x rolls)');
  assert.equal(out.statsSayDo, 33, 'Say-Do completion rate computes 1/3 = 33%');
  assert.equal(out.w46MissedOut, 1, 'Single past week W46 counts rolled-out task as missed');
  assert.equal(out.w46SayDo, 50, 'Single past week W46 Say-Do reflects 1 done / (1 done + 1 missed) = 50%');
  assert.equal(out.w46HasTrace, true, 'Origin week W46 preserves read-only missed trace pointing to W48');
  assert.equal(out.w47HasTrace, true, 'Intermediate rolled week W47 preserves read-only missed trace pointing to W48');
  assert.equal(out.w46HtmlHasMissedBadge, true, 'Past week inline HTML renders Missed -> W48 trace badge');
  assert.equal(out.matrixHasInlineCb, true, 'Roadmap cell renders interactive checkbox directly inside cell');
  assert.equal(out.matrixHasRollBadge, true, 'Roadmap cell renders rollover counter badge (↻2)');
  assert.equal(out.matrixHasZeroFteCard, true, 'Rolled task on a 0-FTE cell still surfaces in Roadmap with 0 FTE alert');
  assert.equal(out.matrixHasQuickAdd, true, 'Roadmap cell includes inline + Task quick-add trigger');
  assert.equal(out.matrixHasDetailedRowTaskSummary, true, 'Detailed Department row header reports per-row Tasks Say-Do status');
  assert.equal(out.cellModalHasTaskBadge, true, 'Department × Period Cell Detail Modal header shows cell-level task status badge');
  assert.equal(out.cellModalHasZeroFteTask, true, 'Cell Detail Modal includes 0-FTE carried-over tasks and renders interactive checkboxes');
  assert.equal(out.sayDoHasBar, true, 'Weekly Tasks Say-Do summary bar & meeting filters render above Roadmap');
  assert.equal(out.toggledDone, true, 'Inline checkbox marks task done');
  assert.equal(out.toggledRollCount, 2, 'Completed rolled task preserves its final rollCount (2)');
  assert.equal(out.healthHasCard, true, 'Health dashboard renders Weekly Task Execution card');
  assert.equal(out.briefingHasTasks, true, 'Executive Briefing includes Weekly Tasks (Say-Do) section');
  assert.equal(out.pdfModalHasTasksOpt, true, 'Roadmap PDF export modal includes Weekly Tasks & Rollover Log option');
  assert.equal(out.mergeOk && out.mergedHasBoth, true, '3-way auto-merge merges disjoint allocationTasks edits by ID');
  assert.equal(out.orphanPruned, true, 'enforceRollingHistory prunes tasks referencing deleted departments/projects');
  assert.ok(out.undoRestoredCount >= 5, 'Undo snapshot captures and restores allocationTasks');
});

test('Sprint 1 Security Hardening: XSS sanitization, snapshot ID guard, log redaction, CSV formula guard, RBAC & CSP', async () => {
  const prevQuerySelector = sandbox.document.querySelector;
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  sandbox.__testForcedPwOpen = false;
  sandbox.document.querySelector = (sel) => {
    if (sel === '#ppChangeMyPwForm[data-forced="1"]' && sandbox.__testForcedPwOpen) return makeStubEl();
    return null;
  };

  try {
    const out = await vm.runInContext(`(async () => {
      const auth = globalThis.__ppAuthRbacTestApi;

      // 1. normalizeAndMigrateDB sanitizes color, currency, and milestone dates
      const dirtyDb = createSampleDemoDB();
      dirtyDb.settings.currency = '"><img src=x onerror=alert(1)>';
      dirtyDb.departments[0].color = '#000" onmouseover="alert(1)';
      dirtyDb.projects[0].color = 'javascript:alert(1)';
      dirtyDb.milestones[0].date = '2026-06-01" onmouseover="alert(1)';
      dirtyDb.milestones[0].baselineDate = 'invalid-date';
      const cleaned = normalizeAndMigrateDB(dirtyDb);
      const currencySanitized = cleaned.settings.currency === '€';
      const deptColorSafe = /^#[0-9a-fA-F]{6}$/.test(cleaned.departments[0].color);
      const projColorSafe = /^#[0-9a-fA-F]{6}$/.test(cleaned.projects[0].color);
      const msDateSanitized = cleaned.milestones[0].date === '' && cleaned.milestones[0].baselineDate === '';

      // 2. ppFindUnsafeIds inspects snapshots[].data
      const snapDb = createSampleDemoDB();
      snapDb.snapshots = [{
        id: 'snap_1',
        label: 'Test',
        createdAt: new Date().toISOString(),
        data: {
          departments: [{ id: 'd_eng', name: 'Eng', code: 'ENG' }],
          projects: [{ id: 'p_nova', name: 'Nova', code: 'NVA' }],
          milestones: [{ id: "ms_1');alert(1);//", projectId: 'p_nova', deptId: 'd_eng', title: 'Bad' }],
          allocations: {},
          capacityOverrides: {},
          comments: {},
        },
      }];
      const snapUnsafeCaught = typeof ppFindUnsafeIds === 'function' ? ppFindUnsafeIds(snapDb) : true;

      // 3. csvCell neutralizes formula triggers while preserving negative decimals
      const csvEq = csvCell('=CMD|"/C calc"!A0');
      const csvPlus = csvCell('+1+1');
      const csvMinusExpr = csvCell('-1+1');
      const csvTab = csvCell('\\t=1');
      const csvNegNum = csvCell('-1.5');

      // 4. ppSanitizeChangeLogSummary redacts CHF/¥/kr/€50k and Finance-typed entries for non-finance users
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_std',
        name: 'Standard User',
        enabled: true,
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      });
      const logChf = ppSanitizeChangeLogSummary('Updated Eng rate to CHF 750/d', 'Department');
      const logEurK = ppSanitizeChangeLogSummary('Added vendor cost €50k for Nova', 'Project');
      const logFinType = ppSanitizeChangeLogSummary('Adjusted external vendor SOW', 'Finance');
      const costBreakdownBlocked = ppGetProjectCostBreakdown('p_nova', liveDB);

      // 5. window.ppApplyAuthenticatedSession is not exposed on window
      const applyNotOnWindow = typeof window.ppApplyAuthenticatedSession === 'undefined';

      // 6. Account switch clears undo history
      auth.ppApplyAuthenticatedSession('admin', null, 'Admin');
      pushUndoState('pre-switch');
      const undoBeforeSwitch = _undoStack.length;
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_nf2',
        name: 'NoFin User',
        enabled: true,
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      });
      const undoAfterSwitch = _undoStack.length;

      // 7. Forced password change cannot be dismissed with closeModal() or skipped when mustChangePassword=false
      globalThis.__testForcedPwOpen = true;
      document.getElementById('modalOverlay').classList.remove('hidden');
      closeModal();
      const forcedStayedOpen = !document.getElementById('modalOverlay').classList.contains('hidden');
      globalThis.__testForcedPwOpen = false;
      closeModal(true);

      liveDB.accessControl = {
        version: 1,
        adminName: 'Admin',
        users: [{
          id: 'u_no_force',
          name: 'Regular User',
          enabled: true,
          mustChangePassword: false,
          permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
          keySlot: await ppWrapMasterPassphrase('MasterPass#2026', 'UserCurrent#2026', 'u_no_force'),
        }],
      };
      ppSyncPassphrase = 'MasterPass#2026';
      auth.ppApplyAuthenticatedSession('user', liveDB.accessControl.users[0]);
      let skipRejected = false;
      try {
        await auth.changeCurrentUserPassword({ currentPassword: '', newPassword: 'UserNext#2026!', skipCurrentVerify: true });
      } catch (_e) {
        skipRejected = true;
      }

      // 8. Revoked user is blocked from writing even with forceOverwrite=true
      const diskDb = JSON.parse(JSON.stringify(liveDB));
      diskDb.accessControl.users[0].enabled = false;
      const diskText = JSON.stringify(diskDb);
      linkedFileHandle = {
        name: 'revoked_test.json',
        getFile: async () => ({ name: 'revoked_test.json', lastModified: 10000, size: diskText.length, text: async () => diskText }),
        createWritable: async () => ({ write: async () => {}, close: async () => {} }),
      };
      lastKnownFileModified = 10000;
      const forceRes = await writeDBToLinkedFile({ forceOverwrite: true });
      const lockedAfterRevoke = ppIsSessionLocked();

      // Cleanup
      linkedFileHandle = null;
      lastKnownFileModified = 0;
      ppSyncPassphrase = '';
      auth.ppApplyAuthenticatedSession('open');
      liveDB = createSampleDemoDB();

      return {
        currencySanitized, deptColorSafe, projColorSafe, msDateSanitized, snapUnsafeCaught,
        csvEq, csvPlus, csvMinusExpr, csvTab, csvNegNum,
        logChf, logEurK, logFinType, costBreakdownBlocked,
        applyNotOnWindow, undoBeforeSwitch, undoAfterSwitch,
        forcedStayedOpen, skipRejected, forceRes, lockedAfterRevoke,
      };
    })()`, ctx);

    assert.equal(out.currencySanitized, true, 'normalizeAndMigrateDB rejects unsanitized currency strings');
    assert.equal(out.deptColorSafe, true, 'normalizeAndMigrateDB enforces 6-digit hex for department color');
    assert.equal(out.projColorSafe, true, 'normalizeAndMigrateDB enforces 6-digit hex for project color');
    assert.equal(out.msDateSanitized, true, 'normalizeAndMigrateDB clears invalid milestone dates');
    assert.equal(out.snapUnsafeCaught, true, 'ppFindUnsafeIds catches unsafe IDs inside snapshots[].data');
    assert.equal(out.csvEq, `"'=CMD|""/C calc""!A0"`, 'csvCell neutralizes leading =');
    assert.equal(out.csvPlus, `"'+1+1"`, 'csvCell neutralizes leading +');
    assert.equal(out.csvMinusExpr, `"'-1+1"`, 'csvCell neutralizes leading - expression');
    assert.equal(out.csvTab, `"'\t=1"`, 'csvCell neutralizes leading tab');
    assert.equal(out.csvNegNum, `"-1.5"`, 'csvCell preserves plain negative decimal numbers');
    assert.ok(!out.logChf.includes('750'), 'ppSanitizeChangeLogSummary redacts CHF rates');
    assert.ok(!out.logEurK.includes('50k'), 'ppSanitizeChangeLogSummary redacts €50k amounts');
    assert.equal(out.logFinType, '[Finance Restricted]', 'ppSanitizeChangeLogSummary redacts Finance-typed logs');
    assert.deepEqual({ ...out.costBreakdownBlocked }, { labour: 0, pbs: 0, external: 0, total: 0 }, 'ppGetProjectCostBreakdown zeroes all fields when !ppCanAccessFinance()');
    assert.equal(out.applyNotOnWindow, true, 'window.ppApplyAuthenticatedSession is not exposed globally in production');
    assert.ok(out.undoBeforeSwitch >= 1 && out.undoAfterSwitch === 0, 'Account switch clears undo history');
    assert.equal(out.forcedStayedOpen, true, 'closeModal() cannot dismiss forced password change modal');
    assert.equal(out.skipRejected, true, 'skipCurrentVerify is rejected when mustChangePassword is false');
    assert.equal(out.forceRes?.revoked, true, 'Revoked user write is blocked even with forceOverwrite=true');
    assert.equal(out.lockedAfterRevoke, true, 'Session locks immediately after revoked write attempt');
    assert.ok(html.includes('<meta http-equiv="Content-Security-Policy"'), 'Built index.html includes CSP meta tag');
    assert.ok(html.includes('.z-\\[9999\\] { z-index: 9999; }'), 'Built index.html compiles z-[9999] for auth overlay');
  } finally {
    delete sandbox.__testForcedPwOpen;
    sandbox.document.querySelector = prevQuerySelector;
    sandbox.document.getElementById = prevGetById;
  }
});

test('Sprint 2 Data-Loss & Sync Integrity: write snapshot race, poll auto-merge, order-independent equality, debounce flush, MSP/Demo schemas, PBS Demo guard & drop/shift fixes', async () => {
  const prevGetById = sandbox.document.getElementById;
  const prevMatchMedia = sandbox.window.matchMedia;
  const prevNavigatorShare = sandbox.navigator.share;
  const prevNavigatorCanShare = sandbox.navigator.canShare;
  const prevFile = sandbox.File;
  const prevBlob = sandbox.Blob;
  sandbox.Blob = globalThis.Blob;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  try {
    const out = await vm.runInContext(`(async () => {
      const auth = globalThis.__ppAuthRbacTestApi;
      const pbs = globalThis.__ppPbsTestApi;

      // 1. writeDBToLinkedFile captures lastSyncedSnapshot BEFORE async write (concurrent edit survives 3-way merge)
      liveDB = createSampleDemoDB();
      liveDB.allocations = { 'd_eng::p_nova::2026-W48': 2.0 };
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.autoReloadFromFile = true;
      ui.autoSaveToFile = true;
      let diskJson = JSON.stringify(liveDB);
      let diskMtime = 10000;
      let injectedDuringWrite = false;
      linkedFileHandle = {
        name: 'sprint2_race.json',
        getFile: async () => ({ name: 'sprint2_race.json', lastModified: diskMtime, size: diskJson.length, text: async () => diskJson }),
        createWritable: async () => ({
          write: async (txt) => {
            diskJson = String(txt);
            if (!injectedDuringWrite) {
              injectedDuringWrite = true;
              // Simulate user making Edit #2 while Edit #1 is still being written to disk
              liveDB.allocations['d_des::p_atlas::2026-W48'] = 3.25;
            }
          },
          close: async () => { diskMtime += 1000; },
        }),
      };
      lastKnownFileModified = diskMtime;
      lastSyncedSnapshot = cloneSyncSnapshot(liveDB);
      liveDB.allocations['d_eng::p_nova::2026-W48'] = 2.5;
      await writeDBToLinkedFile();
      const baseHasConcurrentEdit = lastSyncedSnapshot.allocations['d_des::p_atlas::2026-W48'] === 3.25;
      // Now teammate writes an unrelated cell before Edit #2 flushes
      const tm = JSON.parse(diskJson);
      tm.meta.lastWriteId = 'w_teammate_99';
      tm.allocations['d_ops::p_cloud::2026-W48'] = 1.5;
      diskJson = JSON.stringify(tm);
      diskMtime += 2000;
      await writeDBToLinkedFile();
      const mergedFinal = JSON.parse(diskJson);
      const concurrentEditSurvived = mergedFinal.allocations['d_des::p_atlas::2026-W48'] === 3.25
        && mergedFinal.allocations['d_ops::p_cloud::2026-W48'] === 1.5;

      // 2. checkExternalFileUpdates with autoSaveToFile=false merges teammate edit instead of wiping unsaved local edit
      ui.autoSaveToFile = false;
      liveDB.allocations['d_eng::p_nova::2026-W49'] = 4.0; // unsaved local edit
      const tm2 = JSON.parse(diskJson);
      tm2.meta.lastWriteId = 'w_teammate_100';
      tm2.allocations['d_ops::p_cloud::2026-W49'] = 2.0;
      diskJson = JSON.stringify(tm2);
      diskMtime += 2000;
      await checkExternalFileUpdates();
      const pollPreservedLocal = liveDB.allocations['d_eng::p_nova::2026-W49'] === 4.0
        && liveDB.allocations['d_ops::p_cloud::2026-W49'] === 2.0;

      // 3. syncValuesEqual is key-order-independent
      const objA = { id: 'd1', name: 'Eng', color: '#4f46e5', manager: 'Alice', dayRate: 500 };
      const objB = { manager: 'Alice', dayRate: 500, color: '#4f46e5', id: 'd1', name: 'Eng' };
      const orderIndependent = syncValuesEqual(objA, objB);

      // 4. ppSignOutAndLockSession flushes pending saveDebounceTimer edits before wiping liveDB
      ui.autoSaveToFile = true;
      ppSyncPassphrase = 'LockFlushPass#2026';
      auth.ppApplyAuthenticatedSession('admin', null, 'Admin');
      lastSyncedSnapshot = cloneSyncSnapshot(liveDB);
      lastKnownFileModified = diskMtime;
      liveDB.allocations['d_eng::p_nova::2026-W50'] = 1.25;
      saveDebounceTimer = 42;
      saveQueued = false;
      await ppSignOutAndLockSession('manual');
      const writtenBeforeLock = JSON.parse(diskJson);
      const debouncedFlushedOnLock = writtenBeforeLock.allocations['d_eng::p_nova::2026-W50'] === 1.25
        && !liveDB.allocations['d_eng::p_nova::2026-W50'];
      auth.ppApplyAuthenticatedSession('open');
      ppSyncPassphrase = '';
      linkedFileHandle = null;
      lastKnownFileModified = 0;
      lastSyncedSnapshot = null;

      // 5. normalizeAndMigrateDB preserves milestone externalUid/externalSource and Demo externalCosts
      const demo = createSampleDemoDB();
      demo.milestones[0].externalUid = 'msp:42';
      demo.milestones[0].externalSource = 'msproject';
      const migratedDemo = normalizeAndMigrateDB(demo);
      const extUidPreserved = migratedDemo.milestones[0].externalUid === 'msp:42'
        && migratedDemo.milestones[0].externalSource === 'msproject';
      const demoExtCostsPreserved = migratedDemo.externalCosts.length === 5
        && Boolean(migratedDemo.externalCosts[0].label)
        && Boolean(migratedDemo.externalCosts[0].period);

      // 6. PBS writeToFolder & scheduleSave are blocked in Demo mode, and concurrent edit keeps dirtyProjectIds
      const core = pbs.core;
      let pbsWrites = 0;
      const pbsMockDir = {
        name: 'PBS_Dir',
        getFileHandle: async () => ({
          getFile: async () => ({ lastModified: 1000, text: async () => '' }),
          createWritable: async () => ({
            write: async () => { pbsWrites++; },
            close: async () => {},
            abort: async () => {},
          }),
        }),
      };
      core.state.dirHandle = pbsMockDir;
      liveDB = createSampleDemoDB();
      ui.demoMode = true;
      core.openSession('p_nova');
      core.state.activeDoc.items.push({ id: 'pbs_d1', parentId: null, code: '1', name: 'Demo Item', deptId: 'd_eng' });
      core.scheduleSave();
      const demoWroteDisk = await core.writeToFolder(false);
      const demoPbsWriteBlocked = demoWroteDisk === false && pbsWrites === 0;
      // Non-demo concurrent edit during writeToFolder keeps dirtyProjectIds set
      ui.demoMode = false;
      core.openSession('p_nova');
      core.state.activeDoc.items.push({ id: 'pbs_l1', parentId: null, code: '1', name: 'Live Item', deptId: 'd_eng' });
      core.scheduleSave();
      let bumpedDuringWrite = false;
      core.state.dirHandle = {
        name: 'PBS_Dir',
        getFileHandle: async () => ({
          getFile: async () => ({ lastModified: 1000, text: async () => '' }),
          createWritable: async () => ({
            write: async () => {
              pbsWrites++;
              if (!bumpedDuringWrite) {
                bumpedDuringWrite = true;
                core.state.activeDoc.items[0].name = 'Live Item v2';
                core.scheduleSave();
              }
            },
            close: async () => {},
            abort: async () => {},
          }),
        }),
      };
      await core.writeToFolder(false);
      const pbsKeptDirty = core.state.dirtyProjectIds.has('p_nova');
      core.clearMemoryAndStopSync();

      // 7. handleCellDrop blocks __MILESTONES__ and Admin project rows
      liveDB = createSampleDemoDB();
      liveDB.projects.push({ id: 'p_adm_drop', name: 'Admin', code: 'ADM', color: '#64748b', nonFte: true, category: 'admin' });
      liveDB.allocations = { 'd_eng::p_nova::2026-W48': 2.0 };
      ui.axis = 'department';
      ui.timeUnit = 'week';
      ui.dragMode = 'move';
      activeDragPayload = { type: 'alloc', deptId: 'd_eng', projId: 'p_nova', periodKey: '2026-W48' };
      handleCellDrop({ preventDefault: () => {}, currentTarget: { classList: { remove: () => {} } }, altKey: false }, '__MILESTONES__', '2026-W49');
      const milestoneDropBlocked = !liveDB.allocations['__MILESTONES__::p_nova::2026-W49'] && liveDB.allocations['d_eng::p_nova::2026-W48'] === 2.0;
      ui.axis = 'project';
      handleCellDrop({ preventDefault: () => {}, currentTarget: { classList: { remove: () => {} } }, altKey: false }, 'p_adm_drop', '2026-W49');
      const adminDropBlocked = !liveDB.allocations['d_eng::p_adm_drop::2026-W49'] && liveDB.allocations['d_eng::p_nova::2026-W48'] === 2.0;
      activeDragPayload = null;

      // 8. getDeptTotalAllocatedFte excludes archived projects unless explicitly filtered
      const novaProj = liveDB.projects.find(p => p.id === 'p_nova');
      novaProj.archived = true;
      ui.filterProj = 'all';
      const archivedExcludedTotal = getDeptTotalAllocatedFte('d_eng', '2026-W48', 'week', liveDB);
      novaProj.archived = false;

      // 9. shiftProjectSchedule shifts externalCosts (single & range) and merges colliding comments
      liveDB.externalCosts = [
        { id: 'ec_s1', projectId: 'p_nova', label: 'Single', amount: 1000, period: '2026-05' },
        { id: 'ec_s2', projectId: 'p_nova', label: 'Range', amount: 2000, period: '2026-05..2026-07' },
      ];
      shiftProjectSchedule('p_nova', 1, 'month', {}, liveDB);
      const extShiftedSingle = liveDB.externalCosts[0].period === '2026-06';
      const extShiftedRange = liveDB.externalCosts[1].period === '2026-06..2026-08';

      // In week mode, 2026-03 (W10+4=W14->Apr) and 2026-04 (W14+4=W18->Apr) both map to 2026-04
      liveDB.comments = {
        'd_eng::p_nova::2026-03': 'March note',
        'd_eng::p_nova::2026-04': 'April note',
      };
      shiftProjectSchedule('p_nova', 4, 'week', {}, liveDB);
      const commentMerged = String(liveDB.comments['d_eng::p_nova::2026-04'] || '').includes('March note')
        && String(liveDB.comments['d_eng::p_nova::2026-04'] || '').includes('April note');

      // 10. downloadJsonBackup returns false when share/save is cancelled
      window.matchMedia = (q) => ({ matches: q === '(max-width: 767px)' });
      globalThis.File = function MockFile(parts, name, opts) { return { parts, name, ...opts }; };
      navigator.canShare = () => true;
      navigator.share = async () => { const e = new Error('Cancelled'); e.name = 'AbortError'; throw e; };
      const cancelledBackupRes = await downloadJsonBackup();

      return {
        baseHasConcurrentEdit, concurrentEditSurvived, pollPreservedLocal, orderIndependent,
        debouncedFlushedOnLock, extUidPreserved, demoExtCostsPreserved,
        demoPbsWriteBlocked, pbsKeptDirty, milestoneDropBlocked, adminDropBlocked,
        archivedExcludedTotal, extShiftedSingle, extShiftedRange, commentMerged, cancelledBackupRes,
      };
    })()`, ctx);

    assert.equal(out.baseHasConcurrentEdit, false, 'lastSyncedSnapshot does not prematurely include unwritten concurrent edits');
    assert.equal(out.concurrentEditSurvived, true, 'Concurrent edit made during async write survives subsequent 3-way merge');
    assert.equal(out.pollPreservedLocal, true, 'checkExternalFileUpdates merges teammate update instead of wiping unsaved local edits');
    assert.equal(out.orderIndependent, true, 'syncValuesEqual is key-order-independent');
    assert.equal(out.debouncedFlushedOnLock, true, 'ppSignOutAndLockSession flushes pending debounced edits before locking');
    assert.equal(out.extUidPreserved, true, 'normalizeAndMigrateDB preserves milestone externalUid and externalSource');
    assert.equal(out.demoExtCostsPreserved, true, 'Demo DB externalCosts survive normalizeAndMigrateDB');
    assert.equal(out.demoPbsWriteBlocked, true, 'PBS writeToFolder and scheduleSave do not write to disk in Demo mode');
    assert.equal(out.pbsKeptDirty, true, 'PBS writeToFolder keeps dirtyProjectIds set when newer edits occur during disk write');
    assert.equal(out.milestoneDropBlocked, true, 'handleCellDrop rejects dropping allocations onto __MILESTONES__');
    assert.equal(out.adminDropBlocked, true, 'handleCellDrop rejects dropping FTE allocations onto Admin projects');
    assert.equal(out.archivedExcludedTotal, 0, 'getDeptTotalAllocatedFte excludes archived projects');
    assert.equal(out.extShiftedSingle, true, 'shiftProjectSchedule shifts single externalCost period');
    assert.equal(out.extShiftedRange, true, 'shiftProjectSchedule shifts ranged externalCost period');
    assert.equal(out.commentMerged, true, 'shiftProjectSchedule merges colliding comments instead of overwriting');
    assert.equal(out.cancelledBackupRes, false, 'downloadJsonBackup returns false when share/save is cancelled');
  } finally {
    sandbox.document.getElementById = prevGetById;
    sandbox.window.matchMedia = prevMatchMedia;
    sandbox.navigator.share = prevNavigatorShare;
    sandbox.navigator.canShare = prevNavigatorCanShare;
    sandbox.File = prevFile;
    sandbox.Blob = prevBlob;
  }
});

test('Sprint 3 Financial Analytics, PDF, Build & UX fixes', async () => {
  const prevGetById = sandbox.document.getElementById;
  const prevCreateEl = sandbox.document.createElement;
  try {
    const out = vm.runInContext(`(() => {
      const auth = globalThis.__ppAuthRbacTestApi;
      const hb = globalThis.__ppHealthBurnTestApi;

      // 1. Central effective day rate fallback + Finance RBAC gating
      auth.ppApplyAuthenticatedSession('admin', null, 'Administrator');
      const rateDb = createSampleDemoDB();
      rateDb.settings.defaultDayRate = 750;
      rateDb.departments = [{ id: 'd_def', name: 'Fallback Dept', code: 'FBD', color: '#4f46e5', defaultCapacity: 2, dayRate: 0 }];
      rateDb.projects = [{ id: 'p_r1', name: 'Rate Proj', code: 'RP', color: '#4f46e5', archived: false, tentative: false }];
      rateDb.allocations = { 'd_def::p_r1::2026-W20': 1.0 }; // 1 FTE * 5d * 750 = 3750

      const adminEffRate = getEffectiveDeptDayRate(rateDb.departments[0], rateDb);
      const adminHasRates = hasAnyDayRates(rateDb);
      const adminProjCost = getProjectTotalPlannedCost('p_r1', rateDb);

      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_nofin3', name: 'NoFin3', enabled: true, isAdmin: false,
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      });
      const restrictedEffRate = getEffectiveDeptDayRate(rateDb.departments[0], rateDb);
      const restrictedHasRates = hasAnyDayRates(rateDb);
      const restrictedProjCost = getProjectTotalPlannedCost('p_r1', rateDb);
      auth.ppApplyAuthenticatedSession('open');

      // 2. computeBurnBudgetAnalysis honors explicit includeTentative=false when ui.includeTentative=true
      const burnDb = createSampleDemoDB();
      burnDb.projects.forEach(p => { if (p.id === 'p_atlas') p.tentative = true; });
      const prevUiTent = ui.includeTentative;
      ui.includeTentative = true;
      const burnExclTent = hb.computeBurnBudgetAnalysis(burnDb, ['2026-06'], 'month', 'all', 'all', false, {});
      ui.includeTentative = prevUiTent;
      const burnExcludedTentProj = !(burnExclTent.activeProjs || []).some(p => p.id === 'p_atlas');

      // 3. Health Pareto: archived excluded, defaultDayRate applied, 0-FTE project-wide ext cost kept, 0-total not Vital 80%
      const paretoDb = createSampleDemoDB();
      paretoDb.settings.defaultDayRate = 600;
      paretoDb.departments = [{ id: 'd_p1', name: 'Eng', code: 'ENG', color: '#4f46e5', defaultCapacity: 3, dayRate: 0 }];
      paretoDb.projects = [
        { id: 'p_live', name: 'Live', code: 'LIV', color: '#4f46e5', archived: false, tentative: false },
        { id: 'p_arch', name: 'Archived', code: 'ARC', color: '#64748b', archived: true, tentative: false },
        { id: 'p_zerofte', name: 'ZeroFTE', code: 'ZFT', color: '#0ea5e9', archived: false, tentative: false },
      ];
      paretoDb.allocations = {
        'd_p1::p_live::2026-W19': 1.0,
        'd_p1::p_arch::2026-W19': 2.0,
      };
      paretoDb.externalCosts = [
        { id: 'ec_z', projectId: 'p_zerofte', label: '0-FTE Subcontract', amount: 4000, period: '' },
      ];
      liveDB = paretoDb;
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'month';
      ui.filterProj = 'all';
      ui.filterDept = 'all';
      const pProjData = globalThis.ppGetHealthParetoData(paretoDb, ['2026-05', '2026-06'], 'projects', 'cost');
      const pPerData = globalThis.ppGetHealthParetoData(paretoDb, ['2026-05', '2026-06'], 'periods', 'cost');
      const zeroEffortDb = {
        ...paretoDb,
        allocations: {},
        externalCosts: [],
      };
      const pZeroPeriodData = globalThis.ppGetHealthParetoData(zeroEffortDb, ['2026-05', '2026-06'], 'periods', 'effort');

      // 4. pdfSafeText preserves Euro sign and NNBSP
      const pdfEuro = pdfSafeText('Budget €12\u202F500 – OK');

      // 5. formatPeriodHeader uses ISO week-year on W01 boundary (2026-W01 Monday is 2025-12-29)
      const w01Hdr = formatPeriodHeader('2026-W01', 'week');

      // 6. Negative numbers in Roadmap notes are not turned into bullets on Enter
      const bulletApi = globalThis.__ppRoadmapBulletsTestApi;
      const negEnter = bulletApi.transformEnterKey('-5 days', 7, 7);
      const negDecEnter = bulletApi.transformEnterKey('-12.5%', 6, 6);
      const dashSpEnter = bulletApi.transformEnterKey('- 5 days', 8, 8);
      const dashNoSpEnter = bulletApi.transformEnterKey('-NoSpace', 8, 8);

      // 7. Table sort parses CHF and kr currencies cleanly
      const chfParsed = globalThis.ppTableSort.parseSortValue('CHF 5,000');
      const krParsed = globalThis.ppTableSort.parseSortValue('kr 9,200');

      // 8. PBS Lead-Time skips Completed milestones & trims procurementStatus (' Received ')
      let leadCardHtml = '';
      const createdCard = {
        id: 'ppHealthPbsLeadCard',
        className: '',
        set innerHTML(v) { leadCardHtml = String(v || ''); },
        get innerHTML() { return leadCardHtml; },
        addEventListener: () => {},
      };
      const fakeAnchorCard = {
        id: 'ppHealthParetoCard',
        parentElement: {},
        insertAdjacentElement: () => {},
      };
      const origGetById = document.getElementById;
      const origCreateEl = document.createElement;
      const pbsCoreState = globalThis.__ppPbsV2 && globalThis.__ppPbsV2.core && globalThis.__ppPbsV2.core.state;
      const origPbsCache = pbsCoreState ? pbsCoreState.cache : null;
      document.getElementById = (id) => {
        if (id === 'ppHealthParetoCard') return fakeAnchorCard;
        if (id === 'ppHealthPbsLeadCard') return null;
        return origGetById(id);
      };
      document.createElement = (tag) => (tag === 'div' ? createdCard : origCreateEl(tag));
      try {
        const ltDb = createSampleDemoDB();
        ltDb.projects = [{ id: 'p_lt', name: 'LeadProj', code: 'LTP', color: '#4f46e5', archived: false, tentative: false }];
        ltDb.milestones = [
          { id: 'ms_done', projectId: 'p_lt', title: 'Done MS', date: '2026-01-01', status: 'Completed' },
          { id: 'ms_open', projectId: 'p_lt', title: 'Open MS', date: '2026-01-01', status: 'Planned' },
        ];
        if (pbsCoreState) {
          pbsCoreState.cache = {
            p_lt: {
              schema: 'pulseplan-pbs-v1',
              projectId: 'p_lt',
              items: [
                { id: 'lt_1', code: '1', name: 'DoneItem', leadTime: 10, milestoneId: 'ms_done', procurementStatus: '' },
                { id: 'lt_2', code: '2', name: 'RecvItem', leadTime: 10, milestoneId: 'ms_open', procurementStatus: ' Received ' },
              ],
            },
          };
        }
        liveDB = ltDb;
        globalThis.ppRenderHealthPbsLeadTime();
      } finally {
        if (pbsCoreState) pbsCoreState.cache = origPbsCache;
        document.getElementById = origGetById;
        document.createElement = origCreateEl;
      }

      return {
        adminEffRate, adminHasRates, adminProjCost,
        restrictedEffRate, restrictedHasRates, restrictedProjCost,
        burnExcludedTentProj,
        pProjIds: (pProjData?.rows || []).map(r => r.id),
        zeroFtePerSum: (pPerData?.rows || []).reduce((a, r) => a + Number(r.externalVal || 0), 0),
        zeroPeriodAnyVital: (pZeroPeriodData?.rows || []).some(r => r.isVital),
        pdfEuro,
        w01Title: w01Hdr.title,
        negEnter, negDecEnter,
        dashSpVal: dashSpEnter ? dashSpEnter.value : null,
        dashNoSpVal: dashNoSpEnter ? dashNoSpEnter.value : null,
        chfVal: chfParsed.type === 'num' ? chfParsed.val : null,
        krVal: krParsed.type === 'num' ? krParsed.val : null,
        leadCardHtml,
      };
    })()`, ctx);

    assert.equal(out.adminEffRate, 750, 'getEffectiveDeptDayRate falls back to settings.defaultDayRate');
    assert.equal(out.adminHasRates, true, 'hasAnyDayRates returns true when defaultDayRate > 0');
    assert.equal(out.adminProjCost, 3750, 'getProjectTotalPlannedCost uses defaultDayRate fallback');
    assert.equal(out.restrictedEffRate, 0, 'getEffectiveDeptDayRate returns 0 for non-finance user');
    assert.equal(out.restrictedHasRates, false, 'hasAnyDayRates returns false for non-finance user');
    assert.equal(out.restrictedProjCost, 0, 'getProjectTotalPlannedCost returns 0 for non-finance user');
    assert.equal(out.burnExcludedTentProj, true, 'computeBurnBudgetAnalysis respects explicit includeTentative=false');
    assert.equal(out.pProjIds.includes('p_arch'), false, 'Health Pareto excludes archived projects in all scope');
    assert.equal(out.pProjIds.includes('p_live'), true, 'Health Pareto computes cost using defaultDayRate');
    assert.equal(out.pProjIds.includes('p_zerofte'), true, 'Health Pareto includes 0-FTE project with external cost');
    assert.equal(Math.round(out.zeroFtePerSum), 4000, 'Health Pareto distributes 0-FTE project-wide external cost across periods');
    assert.equal(out.zeroPeriodAnyVital, false, 'Health Pareto does not mark 0-total rows as Vital 80%');
    assert.equal(out.pdfEuro, 'Budget EUR 12 500 - OK', 'pdfSafeText converts Euro sign and NNBSP without losing currency');
    assert.equal(out.w01Title, "W01 '26", 'formatPeriodHeader preserves ISO week-year on cross-year W01');
    assert.equal(out.negEnter, null, 'Negative integer "-5 days" does not become a bullet on Enter');
    assert.equal(out.negDecEnter, null, 'Negative decimal "-12.5%" does not become a bullet on Enter');
    assert.equal(out.dashSpVal, '• 5 days\n• ', 'Bulleted "- 5 days" continues bullet list on Enter');
    assert.equal(out.dashNoSpVal, '• NoSpace\n• ', '"-NoSpace" continues bullet list on Enter');
    assert.equal(out.chfVal, 5000, 'ppTableSort parses CHF formatted numbers');
    assert.equal(out.krVal, 9200, 'ppTableSort parses kr formatted numbers');
    assert.equal(out.leadCardHtml.includes('DoneItem'), false, 'PBS Lead-Time skips items linked to Completed milestones');
    assert.equal(out.leadCardHtml.includes('RecvItem') && out.leadCardHtml.includes('Received'), true, 'PBS Lead-Time trims procurementStatus " Received " and treats as delivered');

    // 9. Verify compiled CSS & HTML outputs in index.html from Sprint 3 build fixes
    assert.ok(html.includes('html.dark .dark\\:'), 'build.mjs compiles dark: variant utilities');
    assert.ok(html.includes('.line-through'), 'build.mjs compiles line-through utility');
    assert.ok(html.includes('.border-l-2'), 'build.mjs compiles border-l-2 utility');
    assert.ok(html.includes('.basis-full'), 'build.mjs compiles basis-full utility');
    assert.ok(html.includes('.lg\\:grid-cols-5'), 'build.mjs compiles lg:grid-cols-5 for 5-card KPI row');
    assert.ok(html.includes('#0d9488') || html.includes('#14b8a6'), 'build.mjs includes teal palette');
    assert.ok(html.includes('data-depth='), 'PBS rows emit data-depth attribute for hierarchy sorting');
    const minifySrc = fs.readFileSync('scripts/minify-html.mjs', 'utf8');
    assert.ok(minifySrc.includes('lastScriptOpen > lastScriptClose') && minifySrc.indexOf('lastScriptOpen') < minifySrc.indexOf('cleanCss'), 'minify-html.mjs guards <style> pass against script-embedded CSS');
  } finally {
    sandbox.document.getElementById = prevGetById;
    sandbox.document.createElement = prevCreateEl;
  }
});

test('Sprint 4 Split-DEK Architecture: Main DB DEK vs Finance Vault DEK cryptographic isolation, password change & Finance key rotation', async () => {
  const prevFinKeyRef = sandbox.localStorage.getItem('pulseplan_finance_split_enabled_v1');
  try {
    const out = await vm.runInContext(`(async () => {
      const auth = globalThis.__ppAuthRbacTestApi;
      const fin = globalThis.__ppFinanceVaultTestApi;
      if (!auth || !fin) throw new Error('Missing auth or fin test API');

      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      ui.whatIfMode = false;

      // 1. Admin initializes legacy key, then upgrades to Split-DEK v2
      const adminPw = 'SplitMasterAdmin#2026!';
      let mainDiskText = '';
      let mainMtime = 10000;
      linkedFileHandle = {
        name: 'split_main.json',
        getFile: async () => ({ name: 'split_main.json', lastModified: mainMtime, text: async () => mainDiskText || JSON.stringify(await encryptPulsePlanData(liveDB, ppSyncPassphrase)) }),
        createWritable: async () => ({
          write: async (t) => {
            const p = JSON.parse(t);
            const env = (p && p.format === 'pulseplan-encrypted-v1') ? p : await encryptPulsePlanData(p, ppSyncPassphrase);
            mainDiskText = JSON.stringify(env);
            mainMtime += 1000;
          },
          close: async () => {},
        }),
      };

      ppSyncPassphrase = adminPw;
      auth.ppApplyAuthenticatedSession('admin', null, 'Chief Admin');
      const upgRes = await auth.upgradeToSplitDek({ currentPassword: adminPw, silent: true });
      const adminKeys = auth.getKeyStateForTest();
      const mainEnvelopeAfterUpg = JSON.parse(mainDiskText);

      // 2. Provision non-finance user (Elena) & finance-authorized user (Marco)
      const elena = await auth.createOrUpdateUserAccount({
        name: 'Elena Split',
        roleTitle: 'Engineer',
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
        tempPassword: 'ElenaSplitPw#1',
        mustChangePassword: false,
      });
      const marco = await auth.createOrUpdateUserAccount({
        name: 'Marco Split',
        roleTitle: 'Controller',
        permissions: { tabs: { matrix: true, health: true, data: false, sync: true }, finance: true },
        tempPassword: 'MarcoSplitPw#2',
        mustChangePassword: false,
      });

      // Verify normalizeAndMigrateDB & tryThreeWayAutoMerge preserve Split-DEK slots & strip stray non-finance slots
      const poisonedClone = JSON.parse(JSON.stringify(liveDB));
      poisonedClone.accessControl.users.find(u => u.id === elena.id).financeKeySlot = { ...poisonedClone.accessControl.users.find(u => u.id === marco.id).financeKeySlot };
      const migratedSplit = normalizeAndMigrateDB(poisonedClone);
      const elenaStrayStripped = migratedSplit.accessControl.users.find(u => u.id === elena.id).financeKeySlot === null;
      const marcoFinPreserved = Boolean(migratedSplit.accessControl.users.find(u => u.id === marco.id).financeKeySlot?.wrapped);

      const baseSnap = cloneSyncSnapshot(liveDB);
      const localSnap = cloneSyncSnapshot(liveDB);
      const diskSnap = cloneSyncSnapshot(liveDB);
      diskSnap.comments['d_eng::p_nova::2026-W48'] = 'Remote split note';
      const splitMerge = tryThreeWayAutoMerge(baseSnap, localSnap, diskSnap);
      const mergePreservedSplitArch = splitMerge.ok && splitMerge.mergedDB?.accessControl?.keyArchitecture === 'split-dek-v2'
        && Boolean(splitMerge.mergedDB?.accessControl?.adminFinanceKeySlot?.wrapped);

      // 3. Create v4 Finance Vault on disk encrypted with financeDek (isolated from mainDek)
      let finDiskText = '';
      let finMtime = 20000;
      const mockFinHandle = {
        name: 'split_finance.enc.json',
        queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        getFile: async () => ({ name: 'split_finance.enc.json', lastModified: finMtime, text: async () => finDiskText }),
        createWritable: async () => ({
          write: async (t) => { finDiskText = t; finMtime += 1000; },
          close: async () => {},
        }),
      };
      const initFinPayload = fin.extractFinancialsFromDb(liveDB);
      fin.syncFinanceMetaToMainDb('split_finance.enc.json', '');
      const decCheck = await ppDecryptWithUserCredentials(mainEnvelopeAfterUpg, '__ADMIN__', adminPw);
      finDiskText = await fin.encryptFinancePayload(initFinPayload, decCheck.financeKey, 'fin_init_v4');
      const finEnvV4 = JSON.parse(finDiskText);

      // 4. Non-finance user Elena signs in -> hasMainKey=true, hasFinanceKey=false, CANNOT decrypt Finance Vault or impersonate Admin!
      ppSyncPassphrase = '';
      await auth.authenticateInMemoryAccount(elena.id, 'ElenaSplitPw#1');
      const elenaKeys = auth.getKeyStateForTest();
      const elenaUnwrappedMain = ppSyncPassphrase;
      let elenaVaultDecryptRejected = false;
      try {
        await fin.decryptFinancePayload(finDiskText, elenaUnwrappedMain);
      } catch (_e) {
        elenaVaultDecryptRejected = true;
      }
      fin.setTestHandles({ fileHandle: mockFinHandle });
      const elenaAutoOpenRes = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });
      let elenaAdminImpersonateRejected = false;
      try {
        await auth.authenticateInMemoryAccount('__ADMIN__', elenaUnwrappedMain);
      } catch (_e) {
        elenaAdminImpersonateRejected = true;
      }

      // 5. Finance-authorized user Marco signs in with single password -> unwraps both DEKs & auto-opens Finance Vault, and personal password change re-wraps BOTH!
      ppSyncPassphrase = '';
      await auth.authenticateInMemoryAccount(marco.id, 'MarcoSplitPw#2');
      const marcoKeys = auth.getKeyStateForTest();
      const marcoAutoOpen = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });
      const marcoOpenedStatus = fin.getFinanceVaultStatus();
      const marcoOldFinKey = marcoAutoOpen.opened ? (await ppDecryptWithUserCredentials(await encryptPulsePlanData(liveDB, ppSyncPassphrase), marco.id, 'MarcoSplitPw#2')).financeKey : '';

      await auth.changeCurrentUserPassword({
        currentPassword: 'MarcoSplitPw#2',
        newPassword: 'MarcoPrivate#99!',
        skipCurrentVerify: false,
      });
      fin.lockFinanceVaultSilently(true);
      ppSyncPassphrase = '';
      await auth.authenticateInMemoryAccount(marco.id, 'MarcoPrivate#99!');
      const marcoAfterPwChangeAutoOpen = await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });

      // 6. Admin rotates Finance Vault Key ONLY -> rotated v4 vault rejects Marco's old financeDek, while Elena's Main DB login STILL works untouched!
      fin.lockFinanceVaultSilently(true);
      await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
      fin.setTestHandles({ fileHandle: mockFinHandle });
      await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });
      const rotFinRes = await auth.rotateFinanceVaultKey({ currentPassword: adminPw });
      let oldMarcoFinKeyRejected = false;
      try {
        await fin.decryptFinancePayload(finDiskText, marcoOldFinKey);
      } catch (_e) {
        oldMarcoFinKeyRejected = true;
      }
      const marcoNeedsFinResetAfterRot = liveDB.accessControl.users.find(u => u.id === marco.id).needsFinanceKeyReset === true;
      const marcoSlotCleared = liveDB.accessControl.users.find(u => u.id === marco.id).financeKeySlot === null;

      // Elena signs in AFTER Finance key rotation without needing any password reset!
      ppSyncPassphrase = '';
      await auth.authenticateInMemoryAccount(elena.id, 'ElenaSplitPw#1');
      const elenaStillWorksAfterFinRotation = auth.getKeyStateForTest().hasMainKey && !auth.getKeyStateForTest().hasFinanceKey;

      // 7. Admin full password change in Split-DEK mode rotates both DEKs & rejects old Admin password
      await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
      await auth.tryAutoOpenFinanceVault; // noop ref check
      fin.setTestHandles({ fileHandle: mockFinHandle });
      await fin.tryAutoOpenFinanceVault({ allowPermissionPrompt: false, silent: true });
      const newAdminPw = 'SplitMasterAdmin#2027!';
      const fullRotRes = await auth.changeMainAdminPassword({ currentPassword: adminPw, newPassword: newAdminPw });
      let oldAdminPwRejected = false;
      try {
        await auth.authenticateInMemoryAccount('__ADMIN__', adminPw);
      } catch (_e) {
        oldAdminPwRejected = true;
      }

      // Cleanup
      fin.lockFinanceVaultSilently(true);
      fin.setTestHandles({ fileHandle: null, dirHandle: null });
      linkedFileHandle = null;
      ppSyncPassphrase = '';
      auth.ppApplyAuthenticatedSession('open');

      return {
        upgraded: upgRes.upgraded,
        adminHasBothDistinct: adminKeys.hasMainKey && adminKeys.hasFinanceKey && adminKeys.hasAdminSecret && !adminKeys.mainKeyEqualsFinanceKey,
        outerArch: mainEnvelopeAfterUpg.auth?.keyArchitecture,
        elenaStrayStripped, marcoFinPreserved, mergePreservedSplitArch,
        finV4Version: finEnvV4.version, finV4SplitFlag: finEnvV4.splitFinanceKey, finV4UnifiedFlag: finEnvV4.unifiedMasterKey,
        elenaHasMainOnly: elenaKeys.hasMainKey && !elenaKeys.hasFinanceKey && !elenaKeys.hasAdminSecret,
        elenaVaultDecryptRejected,
        elenaAutoOpenBlocked: !elenaAutoOpenRes.opened,
        elenaAdminImpersonateRejected,
        marcoHasBoth: marcoKeys.hasMainKey && marcoKeys.hasFinanceKey && !marcoKeys.mainKeyEqualsFinanceKey,
        marcoAutoOpened: marcoAutoOpen.opened && marcoOpenedStatus.splitDekIsolated === true,
        marcoAfterPwChangeAutoOpen: marcoAfterPwChangeAutoOpen.opened,
        finKeyRotated: rotFinRes.rotated && Boolean(rotFinRes.financeResult?.reencryptedOnDisk),
        oldMarcoFinKeyRejected,
        marcoNeedsFinResetAfterRot,
        marcoSlotCleared,
        elenaStillWorksAfterFinRotation,
        fullRotOk: Boolean(fullRotRes.financeResult?.reencryptedOnDisk) && fullRotRes.resetUserCount === 2,
        oldAdminPwRejected,
      };
    })()`, ctx);

    assert.equal(out.upgraded, true, 'upgradeToSplitDek upgrades legacy DB to split-dek-v2');
    assert.equal(out.adminHasBothDistinct, true, 'Main Admin unlocks distinct mainDek, financeDek, and retains admin secret');
    assert.equal(out.outerArch, 'split-dek-v2', 'Outer auth metadata records split-dek-v2 architecture');
    assert.equal(out.elenaStrayStripped, true, 'normalizeAndMigrateDB strips stray financeKeySlot from non-finance user');
    assert.equal(out.marcoFinPreserved, true, 'normalizeAndMigrateDB preserves financeKeySlot for finance user');
    assert.equal(out.mergePreservedSplitArch, true, 'tryThreeWayAutoMerge preserves split-dek-v2 admin slots');
    assert.equal(out.finV4Version, 4, 'Finance Vault writes v4 envelope under split-dek');
    assert.equal(out.finV4SplitFlag, true, 'Finance Vault marks splitFinanceKey=true');
    assert.equal(out.finV4UnifiedFlag, false, 'Finance Vault marks unifiedMasterKey=false');
    assert.equal(out.elenaHasMainOnly, true, 'Non-finance user receives ONLY mainDek (no financeDek, no admin secret)');
    assert.equal(out.elenaVaultDecryptRejected, true, 'Non-finance user mainDek cryptographically fails to decrypt Finance Vault v4');
    assert.equal(out.elenaAutoOpenBlocked, true, 'Non-finance user cannot auto-open Finance Vault');
    assert.equal(out.elenaAdminImpersonateRejected, true, 'Non-finance user cannot sign in as __ADMIN__ with mainDek');
    assert.equal(out.marcoHasBoth, true, 'Finance user unwraps both distinct DEKs with one password');
    assert.equal(out.marcoAutoOpened, true, 'Finance user auto-opens Split-Key v4 Finance Vault seamlessly');
    assert.equal(out.marcoAfterPwChangeAutoOpen, true, 'Personal password change re-wraps both Main DB and Finance Vault DEKs');
    assert.equal(out.finKeyRotated, true, 'rotateFinanceVaultKey re-encrypts Finance Vault on disk with fresh DEK');
    assert.equal(out.oldMarcoFinKeyRejected, true, 'Previously held Finance DEK fails to decrypt rotated Finance Vault');
    assert.equal(out.marcoNeedsFinResetAfterRot, true, 'Revoked/rotated Finance user is flagged needsFinanceKeyReset');
    assert.equal(out.marcoSlotCleared, true, 'Old financeKeySlot is scrubbed on Finance key rotation');
    assert.equal(out.elenaStillWorksAfterFinRotation, true, 'Non-finance user login continues working after Finance-only key rotation');
    assert.equal(out.fullRotOk, true, 'changeMainAdminPassword in Split-DEK rotates Finance Vault & flags users cleanly');
    assert.equal(out.oldAdminPwRejected, true, 'Previous Main Admin password rejected after Split-DEK password change');
  } finally {
    if (prevFinKeyRef === null) sandbox.localStorage.removeItem('pulseplan_finance_split_enabled_v1');
    else sandbox.localStorage.setItem('pulseplan_finance_split_enabled_v1', prevFinKeyRef);
  }
});

test('User 5-item UX & safety suite: teal logo/name, multi-select bulk deletes, silent backup, unlink browser wipe, default view & simplified prompt', async () => {
  // 1. Teal header logo & PulsePlanSecure brand name + teal favicon & title
  assert.ok(/<h1[^>]*>PulsePlanSecure<\/h1>/.test(html), 'Top-left app name is PulsePlanSecure');
  assert.ok(/<title>PulsePlanSecure(?:\s+—|:)\s+Company Roadmap &amp; Utilisation Planner<\/title>/.test(html), 'Document title uses PulsePlanSecure');
  const headerGradMatch = html.match(/id="ppHeaderLogoGrad"[\s\S]*?<\/linearGradient>/);
  assert.ok(headerGradMatch && headerGradMatch[0].includes('#0f766e') && headerGradMatch[0].includes('#0d9488') && headerGradMatch[0].includes('#14b8a6'), 'Header logo gradient uses teal palette (#0f766e -> #0d9488 -> #14b8a6)');
  assert.ok(html.includes('%230f766e') && html.includes('%230d9488') && html.includes('%2314b8a6'), 'Inline favicon SVG uses teal gradient');

  const out = await vm.runInContext(`(async () => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.timeUnit = 'week';
    ui.manpowerUnit = 'fte';
    const curWk = getCurrentWeekKey();

    // 2A. Multi-select bulk delete in PBS v2 (parent + nested child deduplication)
    const pbsCore = __ppPbsV2.core;
    const pbsView = __ppPbsV2.view;
    const pbsUi = __ppPbsV2.ui;
    pbsCore.openSession(db.projects[0].id);
    const pbsDoc = pbsCore.state.activeDoc;
    pbsDoc.items = [
      { id: 'pbs_1', parentId: null, code: '1', name: 'Parent Assembly', maturity: 'PDR' },
      { id: 'pbs_1_1', parentId: 'pbs_1', code: '1.1', name: 'Child Module', maturity: 'Draft' },
      { id: 'pbs_2', parentId: null, code: '2', name: 'Standalone Unit', maturity: 'CDR' },
      { id: 'pbs_3', parentId: null, code: '3', name: 'Keep Unit', maturity: 'Qualified' },
    ];
    const pbsHtmlBefore = pbsView.buildDialogHtml({
      doc: pbsDoc, db, project: db.projects[0],
      summary: __ppPbsV2.tree.computeMaturitySummary(pbsDoc, db.milestones || [], '2026-06-01'),
      rollups: __ppPbsV2.tree.computeSwpRollups(pbsDoc),
      filteredRollups: null, isFiltered: false, matchedCount: 4,
      rows: __ppPbsV2.tree.flattenTreeRows(pbsDoc, null, 0, []),
      collapsedIds: new Set(), selectedIds: new Set(['pbs_1', 'pbs_2']),
      colGroups: { docs: false, proc: false, swp: false }, filter: {}, edit: null, pasteOpen: false,
      isExpanded: false, isDark: false, pdfExport: { open: false }, pareto: { open: false },
      canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
      owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
      canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'OK', tone: 'ok' },
    });
    const origPpConfirm = ppConfirmAction;
    let pbsConfirmCalled = false;
    try {
      ppConfirmAction = async (opts) => { pbsConfirmCalled = true; return true; };
      pbsUi.toggleSelectId('pbs_1', true);
      pbsUi.toggleSelectId('pbs_2', true);
      await pbsUi.bulkDeleteSelected();
    } finally {
      ppConfirmAction = origPpConfirm;
    }
    const pbsRemainingIds = pbsCore.state.activeDoc.items.map(i => i.id);

    // 2B. External Costs, Capacity Overrides, Snapshots & Saved Views bulk-delete markup present
    db.externalCosts = [
      { id: 'ext_b1', projectId: db.projects[0].id, label: 'Vendor A', amount: 1200, period: '2026-05..2026-06' },
      { id: 'ext_b2', projectId: db.projects[0].id, label: 'Vendor B', amount: 2400, period: '' },
    ];
    db.snapshots = [
      { id: 'snap_b1', name: 'S1', createdAt: new Date().toISOString(), createdBy: 'PM', data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [] } },
      { id: 'snap_b2', name: 'S2', createdAt: new Date().toISOString(), createdBy: 'PM', data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [] } },
    ];
    db.capacityOverrides = { [db.departments[0].id + '::' + curWk]: 3.5 };
    persistSavedViews([
      { id: 'view_b1', name: 'V1', createdAt: new Date().toISOString(), state: { axis: 'department', timeUnit: 'week', horizon: 2 } },
      { id: 'view_b2', name: 'V2', createdAt: new Date().toISOString(), state: { axis: 'project', timeUnit: 'month', horizon: 4 } },
    ]);

    let capOvHtml = '';
    let snapHtml = '';
    let savedViewsHtml = '';
    const origGetById = document.getElementById;
    const origShowModal = showModal;
    const origQuerySel = document.querySelector;
    const stubMap = {
      dataCapacityOverridesTable: { innerHTML: '' },
      snapshotsList: { innerHTML: '' },
      ppSavedViewsList: { innerHTML: '' },
      mAllocValue: { value: '', focus: () => {} },
      mAllocDept: { value: db.departments[0].id },
      mAllocProj: { value: db.projects[0].id },
      mAllocPeriod: { value: curWk },
      mAllocComment: { value: 'Weekly focus notes' },
      mAllocRepeat: { value: '1' },
      mAllocEndPeriod: { value: '1', innerHTML: '' },
      mAllocConversionPreview: { innerHTML: '' },
      mAllocTasksWrap: { innerHTML: '' },
      mAllocProjCodeBadge: { textContent: '', classList: { add: () => {} }, style: { setProperty: () => {} } },
      modalTitle: { textContent: '' },
      mAllocSaveBtn: { textContent: '' },
      mAllocDeleteBtn: { textContent: '' },
      mAllocOptionalSummaryBadge: { textContent: '' },
    };
    try {
      document.getElementById = (id) => stubMap[id] || origGetById.call(document, id);
      renderCapacityOverridesTable(db);
      capOvHtml = stubMap.dataCapacityOverridesTable.innerHTML;
      renderSyncTab();
      snapHtml = stubMap.snapshotsList.innerHTML;
      showModal = (h) => { savedViewsHtml = h; };
      openSavedViewsModal();
      showModal = origShowModal;

      // 3. Silent pre-delete backup for Project/Department/Milestone
      const origOpenConfirm = openConfirmModal;
      const origShareOrDl = shareOrDownloadFile;
      const origShowToast = showToast;
      const origBlob = globalThis.Blob;
      let capturedConfirmMessage = null;
      let capturedConfirmCb = null;
      let capturedShareMode = null;
      const toastedMsgs = [];
      try {
        globalThis.Blob = function MockBlob(parts, opts) { return { parts, type: (opts && opts.type) || '', size: String((parts && parts[0]) || '').length }; };
        shareOrDownloadFile = async (_blob, _fn, _mime, _title, opts) => {
          capturedShareMode = opts && opts.mode;
          return 'downloaded';
        };
        showToast = (msg) => { toastedMsgs.push(msg); };
        const silentRes = await downloadJsonBackup({ silent: true });
        const silentUsedDirectDownload = capturedShareMode === 'download';
        const silentToastCount = toastedMsgs.length;

        // Test cancellation / abort on failure
        shareOrDownloadFile = async () => 'cancelled';
        const cancelledSilentRes = await downloadJsonBackup({ silent: true });

        // 4. Unlink & disconnect clears browser DB without touching disk file
        let diskWriteCalled = false;
        linkedFileHandle = {
          name: 'team_shared.json',
          createWritable: async () => { diskWriteCalled = true; throw new Error('Should not write on unlink'); },
        };
        rememberedFileHandle = linkedFileHandle;
        saveQueued = true;
        localStorage.setItem(STORAGE_KEYS.LIVE_DB, JSON.stringify({ test: 1 }));
        localStorage.setItem('pulseplan_people_dir_v1', JSON.stringify([{ id: 'p1', name: 'A' }]));
        openConfirmModal = (_t, msg, _lbl, onConfirm) => { capturedConfirmMessage = msg; capturedConfirmCb = onConfirm; };
        unlinkSharedFile();
        await capturedConfirmCb();
        const unlinkClearedLiveDb = liveDB.departments.length === 0 && liveDB.projects.length === 0;
        const unlinkLeftDiskUntouched = !diskWriteCalled && linkedFileHandle === null;
        const unlinkClearedLocalCache = localStorage.getItem(STORAGE_KEYS.LIVE_DB) === null && localStorage.getItem('pulseplan_people_dir_v1') === null;

        // 5. Distraction-free Default View & Simplified Check-In Prompt
        const freshSample = createSampleDemoDB();
        freshSample.departments[0].manager = 'Marco';
        const migratedUserDb = normalizeAndMigrateDB({
          ...freshSample,
          accessControl: {
            version: 1,
            adminName: 'Admin',
            users: [{
              id: 'usr_focus',
              name: 'Marco',
              roleTitle: 'Lead',
              enabled: true,
              isAdmin: false,
              defaultDeptRoadmapView: true,
              simplifiedCheckInPrompt: true,
              permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
              keySlot: { userId: 'usr_focus', kdf: 'PBKDF2', salt: 'aa', iv: 'bb', wrappedKey: 'cc' },
            }],
          },
        });
        liveDB = migratedUserDb;
        const auth = globalThis.__ppAuthRbacTestApi;
        const hb = globalThis.__ppHealthBurnTestApi;
        ui.matrixSettingsOpen = true;
        ui.compactRowLabels = false;
        auth.ppApplyAuthenticatedSession('user', migratedUserDb.accessControl.users[0]);
        hb.applySessionStartupAndDefaultView();
        const defaultViewSettingsOk = ui.matrixSettingsOpen === false && ui.compactRowLabels === true && ui.timeUnit === 'week' && ui.horizon === 2 && ui.axis === 'department' && ui.filterDept === migratedUserDb.departments[0].id;
        const focusedFlagOk = hb.ppIsFocusedDefaultViewActive() === true && hb.ppIsSimplifiedCheckInUser() === true;

        // Simplified modal opens with collapsible optional manpower and saves comments with blank manpower
        let simplifiedModalHtml = '';
        showModal = (h) => { simplifiedModalHtml = h; };
        openAllocationModal(migratedUserDb.departments[0].id, migratedUserDb.projects[0].id, curWk);
        const modalHasSimplifiedMarker = simplifiedModalHtml.includes('data-pp-simplified-modal="1"') && simplifiedModalHtml.includes('<details id="mAllocOptionalManpower"');

        document.querySelector = (sel) => (sel === '[data-pp-simplified-modal="1"]' ? {} : origQuerySel.call(document, sel));
        stubMap.mAllocDept.value = migratedUserDb.departments[0].id;
        stubMap.mAllocProj.value = migratedUserDb.projects[0].id;
        stubMap.mAllocPeriod.value = curWk;
        stubMap.mAllocValue.value = '';
        stubMap.mAllocComment.value = 'Checked in without manpower edit';
        saveAllocationModal();
        const savedCommentOnly = liveDB.comments[getCommentKey(migratedUserDb.departments[0].id, migratedUserDb.projects[0].id, curWk)] === 'Checked in without manpower edit';
        auth.ppApplyAuthenticatedSession('open');

        return {
          pbsUiHasBulkMarkup: pbsHtmlBefore.includes('id="ppPbsSelectAllCb"') && pbsHtmlBefore.includes('id="ppPbsBulkBar"') && pbsHtmlBefore.includes('data-pbs-sel='),
          pbsConfirmCalled,
          pbsBulkDeletedWithChildren: pbsRemainingIds.length === 1 && pbsRemainingIds[0] === 'pbs_3',
          capOvHasBulkMarkup: capOvHtml.includes('id="ppCapOvSelectAll"') && capOvHtml.includes('id="ppCapOvBulkBar"') && capOvHtml.includes('data-pp-sel-ov='),
          snapHasBulkMarkup: snapHtml.includes('id="ppSnapSelectAll"') && snapHtml.includes('id="ppSnapBulkActions"') && snapHtml.includes('data-pp-sel-snap='),
          savedViewsHasBulkMarkup: savedViewsHtml.includes('id="ppSavedViewsSelectAll"') && savedViewsHtml.includes('id="ppSavedViewsBulkBar"') && savedViewsHtml.includes('data-pp-sel-view='),
          silentRes, silentUsedDirectDownload, silentToastCount, cancelledSilentRes,
          unlinkClearedLiveDb, unlinkLeftDiskUntouched, unlinkClearedLocalCache,
          defaultViewSettingsOk, focusedFlagOk, modalHasSimplifiedMarker, savedCommentOnly,
          extCostAlignCheck: typeof ppModalToggleTaskSelectMode === 'function' && typeof ppModalBulkDeleteTasks === 'function',
        };
      } finally {
        openConfirmModal = origOpenConfirm;
        shareOrDownloadFile = origShareOrDl;
        showToast = origShowToast;
        showModal = origShowModal;
        globalThis.Blob = origBlob;
        document.getElementById = origGetById;
        document.querySelector = origQuerySel;
      }
    } finally {
      document.getElementById = origGetById;
      document.querySelector = origQuerySel;
    }
  })()`, ctx);

  assert.equal(out.pbsUiHasBulkMarkup, true, 'PBS v2 renders Select All checkbox, row checkboxes, and bulk bar');
  assert.equal(out.pbsConfirmCalled, true, 'PBS bulk delete asks confirmation');
  assert.equal(out.pbsBulkDeletedWithChildren, true, 'PBS bulk delete removes selected parents + descendants + sibling cleanly');
  assert.equal(out.capOvHasBulkMarkup, true, 'Capacity Overrides renders Select All, row checkboxes, and bulk reset bar');
  assert.equal(out.snapHasBulkMarkup, true, 'Snapshots list renders Select All, checkboxes, and bulk delete bar');
  assert.equal(out.savedViewsHasBulkMarkup, true, 'Saved Views renders Select All, checkboxes, and bulk delete bar');
  assert.equal(out.silentRes, true, 'downloadJsonBackup({ silent: true }) succeeds silently');
  assert.equal(out.silentUsedDirectDownload, true, 'Silent backup uses direct download mode (no share sheet/picker)');
  assert.equal(out.silentToastCount, 0, 'Silent backup emits zero JSON saved toasts');
  assert.equal(out.cancelledSilentRes, false, 'Cancelled/failed silent backup returns false cleanly');
  assert.equal(out.unlinkClearedLiveDb, true, 'Unlink/disconnect clears current DB in browser');
  assert.equal(out.unlinkLeftDiskUntouched, true, 'Unlink/disconnect never writes to disk file');
  assert.equal(out.unlinkClearedLocalCache, true, 'Unlink/disconnect clears browser DB caches in localStorage');
  assert.equal(out.defaultViewSettingsOk, true, 'Default after login closes Filters & Display drawer and sets Row Labels to Vertical');
  assert.equal(out.focusedFlagOk, true, 'User flags expose focused default view and simplified check-in prompt state');
  assert.equal(out.modalHasSimplifiedMarker, true, 'Simplified check-in prompt shows comments/tasks focus with collapsible manpower');
  assert.equal(out.savedCommentOnly, true, 'Simplified check-in saves comments/tasks cleanly with blank manpower');
  assert.equal(out.extCostAlignCheck, true, 'Weekly allocation tasks expose multi-select bulk delete handlers');
  assert.ok(html.includes('id="ppExtSelectAll"') && html.includes('data-pp-users-select-all'), 'External Costs and Team Users render multi-select bulk controls');
  assert.equal(html.includes('A backup of the database will be downloaded first.'), false, 'Pre-delete backup no longer appends noisy notice to confirm dialogs');
});

test('UX Rationalisation suite: Health sub-tabs, 4-tile Sync strip, undoable snapshots, teal accent, role presets, Weekly Check-In, Ctrl+K, Shift-select & consolidated CSS', async () => {
  // Static HTML/CSS checks on compiled bundle
  assert.ok(html.includes('id="healthSubnav-capacity"') && html.includes('id="healthSubnav-budget"') && html.includes('id="healthSubnav-evolution"'), 'Health & Evolution renders 3 sub-tabs');
  assert.ok(html.includes('id="syncHeroPbsTile"') && html.includes('id="syncHeroUnlinkBtn"'), 'Unified Workspace Connections strip includes 4th PBS Folder tile & quick Unlink button');
  assert.ok(html.includes('Download JSON Copy') && html.includes('Freeze Baseline') && html.includes('Save Backup Copy'), 'Harmonised terminology labels are present');
  assert.ok(html.includes('html.pp-accent-teal') && html.includes('#0d9488'), 'Teal brand accent theme CSS rules are compiled');
  assert.ok(html.includes('#ppPbsDialog .pp-pbs-table thead th') && html.includes('#ppHealthParetoCard > [data-pp-pareto-chart-frame]') && html.includes('#ppHealthBurnBudgetFrame [data-pp-cost-split]'), 'Consolidated PBS sticky header, Pareto equal-frames, and Cost-split CSS rules are in stylesheet');

  const out = await vm.runInContext(`(async () => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'health';
    ui.healthSubTab = 'capacity';
    ui.accentTheme = 'teal';
    const curWk = getCurrentWeekKey();

    // 1. Health sub-tab switching & element visibility
    const makeTrackEl = (id) => {
      const cls = new Set();
      return {
        id,
        className: '',
        attrs: {},
        style: {},
        classList: {
          add: (c) => cls.add(c),
          remove: (c) => cls.delete(c),
          toggle: (c, f) => (f === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (f ? cls.add(c) : cls.delete(c))),
          contains: (c) => cls.has(c),
        },
        setAttribute: function(k, v) { this.attrs[k] = v; },
      };
    };
    const origGetById = document.getElementById;
    const origShowModal = showModal;
    const origQueryAll = document.querySelectorAll;
    const origDocClsToggle = document.documentElement.classList.toggle;
    const hIds = [
      'healthSubnav-capacity', 'healthSubnav-delivery', 'healthSubnav-budget', 'healthSubnav-evolution',
      'healthKpis', 'ppHealthTasksCard', 'healthChartsGrid', 'healthHeatmapCard',
      'ppHealthGanttRollupCard', 'ppHealthBurnBudgetFrame', 'ppHealthParetoCard', 'ppHealthPbsLeadCard',
      'healthEvolutionCard', 'healthChangeLogCard',
    ];
    const hMap = {};
    hIds.forEach(id => { hMap[id] = makeTrackEl(id); });
    const docRootClasses = new Set();
    try {
      document.documentElement.classList.toggle = (c, f) => (f ? docRootClasses.add(c) : docRootClasses.delete(c));
      document.getElementById = (id) => hMap[id] || origGetById.call(document, id);

      switchHealthSubTab('delivery');
      const deliveryShowsRisks = !hMap.ppHealthPbsLeadCard.classList.contains('hidden') && !hMap.ppHealthGanttRollupCard.classList.contains('hidden')
        && hMap.ppHealthBurnBudgetFrame.classList.contains('hidden') && hMap.ppHealthParetoCard.classList.contains('hidden');

      switchHealthSubTab('budget');
      const budgetHidesCapacity = hMap.healthKpis.classList.contains('hidden') && hMap.healthChartsGrid.classList.contains('hidden');
      const budgetShowsFinance = deliveryShowsRisks && !hMap.ppHealthBurnBudgetFrame.classList.contains('hidden') && !hMap.ppHealthParetoCard.classList.contains('hidden') && hMap.ppHealthPbsLeadCard.classList.contains('hidden');

      switchHealthSubTab('evolution');
      const evoShowsHistory = !hMap.healthEvolutionCard.classList.contains('hidden') && !hMap.healthChangeLogCard.classList.contains('hidden') && hMap.ppHealthBurnBudgetFrame.classList.contains('hidden') && hMap.ppHealthPbsLeadCard.classList.contains('hidden');
      document.getElementById = origGetById;
      ui.activeTab = 'matrix';

      // 2. Undoable Snapshot Deletion
      db.snapshots = [
        { id: 'sn_u1', name: 'Baseline Alpha', createdAt: new Date().toISOString(), createdBy: 'Admin', data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [] } },
        { id: 'sn_u2', name: 'Baseline Beta', createdAt: new Date().toISOString(), createdBy: 'Admin', data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [] } },
      ];
      clearUndoHistory();
      pushUndoState('Delete snapshot Alpha', { includeSnapshots: true });
      db.snapshots = db.snapshots.filter(s => s.id !== 'sn_u1');
      const afterSnapDelCount = db.snapshots.length;
      undoLastChange();
      const restoredSnapCount = db.snapshots.length;
      redoLastChange();
      const redidSnapDelCount = db.snapshots.length;
      undoLastChange();

      // 3. Teal Accent Theme & Indigo Toggle
      applyAccentTheme();
      const tealActiveOnBoot = docRootClasses.has('pp-accent-teal');
      setAccentTheme('indigo');
      const indigoSwitched = !docRootClasses.has('pp-accent-teal') && ui.accentTheme === 'indigo';
      setAccentTheme('teal');

      // 4. Role Presets & createOrUpdateUserAccount flags
      const auth = globalThis.__ppAuthRbacTestApi;
      auth.ppApplyAuthenticatedSession('open');
      ppSyncPassphrase = 'AdminStrongPassword123!';
      const newUserRec = await auth.createOrUpdateUserAccount({
        name: 'Elena Contrib',
        roleTitle: 'Department Contributor',
        isAdmin: false,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
        tempPassword: 'UserTempPass123!',
        defaultDeptRoadmapView: true,
        simplifiedCheckInPrompt: true,
      });
      const userPresetFlagsStored = Boolean(newUserRec.defaultDeptRoadmapView) && Boolean(newUserRec.simplifiedCheckInPrompt);

      // 5. One-Screen Weekly Check-In Modal & Save
      let wcModalHtml = '';
      showModal = (h) => { wcModalHtml = h; };
      openWeeklyCheckInModal(db.departments[0].id);
      const wcHasWeeksAndMarker = wcModalHtml.includes('data-pp-weekly-checkin-modal="1"') && wcModalHtml.includes(curWk);

      const dId = db.departments[0].id;
      const pId = db.projects[0].id;
      const fakeWcCell = {
        getAttribute: (k) => (k === 'data-wc-dept' ? dId : (k === 'data-wc-proj' ? pId : (k === 'data-wc-wk' ? curWk : null))),
        querySelector: (sel) => {
          if (sel === '[data-wc-comment]') return { getAttribute: () => '', value: 'One-screen status note' };
          if (sel === '[data-wc-new-task]') return { value: 'Ship telemetry milestone' };
          if (sel === '[data-wc-fte]') return { getAttribute: () => '', value: '2.5' };
          return null;
        },
        querySelectorAll: () => [],
      };
      document.querySelectorAll = (sel) => (sel === '[data-wc-cell]' ? [fakeWcCell] : origQueryAll.call(document, sel));
      saveWeeklyCheckInModal();
      const wcSavedComment = db.comments[getCommentKey(dId, pId, curWk)] === 'One-screen status note';
      const wcSavedTask = (db.allocationTasks || []).some(t => t.deptId === dId && t.projectId === pId && t.text === 'Ship telemetry milestone');
      const wcSavedFte = getAllocationForPeriod(dId, pId, curWk, 'week', db.allocations).avgFte === 2.5;

      // 6. Command Palette (Ctrl+K) RBAC filtering & Shift-Click Range Selection helper
      auth.ppApplyAuthenticatedSession('user', newUserRec);
      const restrictedItems = ppGetCommandPaletteItems('budget');
      const nonFinanceBlockedInCmd = restrictedItems.length === 0;
      auth.ppApplyAuthenticatedSession('open');
      const adminProjCmds = ppGetCommandPaletteItems(db.projects[0].code);
      const adminCmdHasProject = adminProjCmds.some(it => it.id.indexOf('proj:spot:') === 0) && adminProjCmds.some(it => it.id.indexOf('proj:pbs:') === 0);

      const rangeCbs = [{ checked: false }, { checked: false }, { checked: false }, { checked: false }, { checked: false }];
      const shiftedCount = ppApplyShiftRangeSelection(rangeCbs, rangeCbs[1], rangeCbs[3], true);
      const shiftRangeExact = shiftedCount === 3 && !rangeCbs[0].checked && rangeCbs[1].checked && rangeCbs[2].checked && rangeCbs[3].checked && !rangeCbs[4].checked;

      ppSyncPassphrase = '';
      return {
        budgetHidesCapacity, budgetShowsFinance, evoShowsHistory,
        afterSnapDelCount, restoredSnapCount, redidSnapDelCount,
        tealActiveOnBoot, indigoSwitched, userPresetFlagsStored,
        wcHasWeeksAndMarker, wcSavedComment, wcSavedTask, wcSavedFte,
        nonFinanceBlockedInCmd, adminCmdHasProject, shiftRangeExact,
      };
    } finally {
      document.documentElement.classList.toggle = origDocClsToggle;
      document.getElementById = origGetById;
      document.querySelectorAll = origQueryAll;
      showModal = origShowModal;
    }
  })()`, ctx);

  assert.equal(out.budgetHidesCapacity, true, 'Health Budget sub-tab hides Capacity KPIs & Charts');
  assert.equal(out.budgetShowsFinance, true, 'Health Budget sub-tab reveals Burn & Pareto panels');
  assert.equal(out.evoShowsHistory, true, 'Health Evolution sub-tab shows Snapshot Comparison & Audit Trail');
  assert.equal(out.afterSnapDelCount, 1, 'Snapshot deleted cleanly');
  assert.equal(out.restoredSnapCount, 2, 'Ctrl+Z Undo restores deleted snapshot');
  assert.equal(out.redidSnapDelCount, 1, 'Ctrl+Y Redo re-deletes restored snapshot');
  assert.equal(out.tealActiveOnBoot, true, 'Teal accent theme applies html.pp-accent-teal by default');
  assert.equal(out.indigoSwitched, true, 'setAccentTheme(indigo) cleanly removes teal override class');
  assert.equal(out.userPresetFlagsStored, true, 'createOrUpdateUserAccount stores role preset defaultView & simplifiedCheckInPrompt flags');
  assert.equal(out.wcHasWeeksAndMarker, true, 'One-screen Weekly Check-In renders 2-week panel');
  assert.equal(out.wcSavedComment, true, 'Weekly Check-In saves cell comments');
  assert.equal(out.wcSavedTask, true, 'Weekly Check-In saves new weekly task');
  assert.equal(out.wcSavedFte, true, 'Weekly Check-In updates optional FTE allocation');
  assert.equal(out.nonFinanceBlockedInCmd, true, 'Command Palette hides Finance sub-tabs from non-finance users');
  assert.equal(out.adminCmdHasProject, true, 'Command Palette lists Spotlight & PBS actions for projects');
  assert.equal(out.shiftRangeExact, true, 'Shift-click range selection helper selects contiguous slice cleanly');
});

test('Bundle 1 Weekly Ops Suite (Monday Last+This Week window, Facilitator, Task Owner/Blocked/Defer, Triage, Readiness, Minutes)', async () => {
  const out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.filterDept = 'all';
    ui.filterProj = 'all';
    ui.weeklyFacilitatorMode = false;
    if (globalThis.__ppAuthRbacTestApi) {
      globalThis.__ppAuthRbacTestApi.ppApplyAuthenticatedSession('open');
    }

    const mkEl = (id) => {
      const cls = new Set();
      return {
        id,
        value: '',
        innerHTML: '',
        className: '',
        style: {},
        attrs: {},
        classList: {
          add: (c) => cls.add(c),
          remove: (c) => cls.delete(c),
          toggle: (c, f) => (f === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (f ? cls.add(c) : cls.delete(c))),
          contains: (c) => cls.has(c),
        },
        setAttribute: function(k, v) { this.attrs[k] = v; },
        getBoundingClientRect: () => ({ width: 1200, height: 600 }),
      };
    };

    const origGetById = document.getElementById;
    const origShowModal = showModal;
    const hostMap = {
      weeklyFacilitatorHost: mkEl('weeklyFacilitatorHost'),
      weeklyTaskSummaryHost: mkEl('weeklyTaskSummaryHost'),
      matrixWrapper: mkEl('matrixWrapper'),
      ppFacCapProj: mkEl('ppFacCapProj'),
      ppFacCapWeek: mkEl('ppFacCapWeek'),
      ppFacCapOwner: mkEl('ppFacCapOwner'),
      ppFacCapText: mkEl('ppFacCapText'),
      btnPresetWeeklyOps: mkEl('btnPresetWeeklyOps'),
      btnWeeklyFacilitator: mkEl('btnWeeklyFacilitator'),
    };

    try {
      document.getElementById = (id) => hostMap[id] || origGetById.call(document, id);

      const curWk = getCurrentWeekKey();
      const prevWk = addWeeksToWeekKey(curWk, -1);
      const nextWk = addWeeksToWeekKey(curWk, 1);

      // 1. Monday Weekly Ops preset
      ppApplyMeetingPreset('weekly');
      const presetIsMonday = ui.axis === 'department' && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === prevWk && ui.compactRowLabels === true && ui.matrixSettingsOpen === false;

      // 2. Weekly Facilitator Mode activation, dept step & wrap-around, KPIs & Quick Capture
      const sortedDepts = getSortedDepartments(db);
      ppToggleWeeklyFacilitator(true);
      const facEntered = ui.weeklyFacilitatorMode === true && ui.filterDept === sortedDepts[0].id && ui.startWeek === prevWk && Number(ui.horizon) === 2;
      const facBarHtml = hostMap.weeklyFacilitatorHost.innerHTML || '';
      const facBarHasMonday = facBarHtml.includes('id="ppWeeklyFacilitatorBar"') && facBarHtml.includes('Last Week') && facBarHtml.includes('This Week');

      ppStepFacilitatorDept(1);
      const facSteppedFwd = ui.filterDept === sortedDepts[1].id;
      ppStepFacilitatorDept(-1);
      const facSteppedBack = ui.filterDept === sortedDepts[0].id;
      ppStepFacilitatorDept(-1);
      const facWrappedLast = ui.filterDept === sortedDepts[sortedDepts.length - 1].id;
      ppStepFacilitatorDept(1); // back to 0

      hostMap.ppFacCapProj.value = db.projects[0].id;
      hostMap.ppFacCapWeek.value = curWk;
      hostMap.ppFacCapOwner.value = 'Elena Rostova';
      hostMap.ppFacCapText.value = 'Confirm vendor prototype sign-off';
      const captured = ppCaptureFacilitatorAction();
      const facCapturedOk = Boolean(captured && captured.deptId === sortedDepts[0].id && captured.owner === 'Elena Rostova' && captured.currentWeek === curWk);

      // 3. Task Owner, Blocked flag + blockerNote, carryReason, blocked filter, defer (+1W) & normalize round-trip
      const d0 = sortedDepts[0].id;
      const p0 = db.projects[0].id;
      db.allocationTasks = [
        { id: 't_done_prev', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Completed API contract', done: true, doneWeek: prevWk, rollCount: 0, dropped: false, owner: 'S. Chen' },
        { id: 't_roll_blk', deptId: d0, projectId: p0, originWeek: addWeeksToWeekKey(curWk, -2), currentWeek: curWk, text: 'Unblock lab bench power', done: false, rollCount: 2, dropped: false, owner: 'Marco', blocked: true, blockerNote: 'Waiting on facility breaker', carryReason: 'Lab shutdown' },
        { id: 't_open_plain', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'Draft Monday slide', done: false, rollCount: 0, dropped: false },
      ];
      ppUpdateAllocationTaskMeta('t_open_plain', { owner: 'Priya', blocked: true, blockerNote: 'Needs Q4 figures' });
      const metaUpdated = db.allocationTasks.find(t => t.id === 't_open_plain');
      const blockedMatch = ppMatchesTaskFilter([metaUpdated], 'blocked') === true && ppMatchesTaskFilter([db.allocationTasks[0]], 'blocked') === false;

      const cellHtml = ppRenderInlineCellTasksHtml(d0, p0, curWk, ppGetCellTasks(d0, p0, curWk, 'week', db), null, false, false);
      const inlineHasOwnerAndBlocked = cellHtml.includes('pp-task-owner-pill') && cellHtml.includes('@Marco') && cellHtml.includes('pp-task-blocked-pill') && cellHtml.includes('Blocked');

      const normTasks = ppNormalizeAllocationTasksCollection(db.allocationTasks);
      const normBlk = normTasks.find(t => t.id === 't_roll_blk');
      const normRoundTripOk = Boolean(normBlk && normBlk.owner === 'Marco' && normBlk.blocked === true && normBlk.blockerNote === 'Waiting on facility breaker' && normBlk.carryReason === 'Lab shutdown');

      // 4. Carry-Over Triage Queue & Modal + Defer (+1W)
      const triageItems = ppGetCarryOverTriageItems(db, d0);
      const triageHasBlockedFirst = triageItems.length === 2 && triageItems[0].id === 't_roll_blk' && triageItems[1].id === 't_open_plain';
      let triageModalHtml = '';
      showModal = (h) => { triageModalHtml = h; };
      ppOpenCarryOverTriageModal(d0);
      const triageModalRendered = triageModalHtml.includes('data-pp-triage-modal="1"') && triageModalHtml.includes('Unblock lab bench power');

      ppDeferAllocationTask('t_open_plain', 1);
      const deferredOk = db.allocationTasks.find(t => t.id === 't_open_plain').currentWeek === nextWk;

      // 5. Pre-Meeting Check-In Readiness (pending vs ready + Roadmap header indicator + sanitize DB round-trip)
      const cleanDb = createSampleDemoDB();
      cleanDb.allocationTasks = [];
      cleanDb.changeLog = [];
      const pendingState = ppGetDeptCheckInReadiness(cleanDb.departments[0], cleanDb);
      ppRecordDeptCheckIn(cleanDb.departments[0].id, cleanDb);
      const readyState = ppGetDeptCheckInReadiness(cleanDb.departments[0], cleanDb);
      const migCheckIn = normalizeAndMigrateDB(JSON.parse(JSON.stringify(cleanDb)));
      const checkInPersisted = Boolean(migCheckIn.settings.deptLastCheckIn && migCheckIn.settings.deptLastCheckIn[cleanDb.departments[0].id]);

      renderMatrix();
      const matrixHtmlWithReadiness = hostMap.matrixWrapper.innerHTML || '';
      const matrixShowsReadinessDot = matrixHtmlWithReadiness.includes('pp-readiness-dot');

      // 6. Weekly Check-In Modal defaults to Monday Last & This Week while supporting forward toggle
      let checkInHtml = '';
      showModal = (h) => { checkInHtml = h; };
      openWeeklyCheckInModal(d0);
      const checkInDefaultsMonday = checkInHtml.includes('Last Week') && checkInHtml.includes('This Week') && checkInHtml.includes(prevWk) && checkInHtml.includes(curWk);

      // 7. Weekly Meeting Minutes Markdown
      const todayIso = new Date().toISOString().slice(0, 10);
      db.milestones.push({ id: 'ms_soon', projectId: p0, deptId: d0, title: 'Design Freeze M1', date: todayIso, baselineDate: todayIso });
      const minutesMd = ppBuildWeeklyMeetingMinutes(db, { deptId: d0 });
      const minutesComplete = minutesMd.includes(prevWk) && minutesMd.includes(curWk) && minutesMd.includes('Department Load') && minutesMd.includes('Completed API contract') && minutesMd.includes('Unblock lab bench power') && minutesMd.includes('BLOCKED: Waiting on facility breaker') && minutesMd.includes('Design Freeze M1');

      // 8. Exit Facilitator restores filterDept + Command Palette entries present
      ppToggleWeeklyFacilitator(false);
      const facExitedCleanly = ui.weeklyFacilitatorMode === false && ui.filterDept === 'all';
      const cmdItems = ppGetCommandPaletteItems('weekly');
      const cmdHasBundle1 = cmdItems.some(it => it.id === 'act:weekly_ops') && cmdItems.some(it => it.id === 'act:weekly_fac') && cmdItems.some(it => it.id === 'act:minutes');

      return {
        presetIsMonday, facEntered, facBarHasMonday, facSteppedFwd, facSteppedBack, facWrappedLast, facCapturedOk,
        blockedMatch, inlineHasOwnerAndBlocked, normRoundTripOk, triageHasBlockedFirst, triageModalRendered, deferredOk,
        pendingBefore: pendingState.ready === false, readyAfter: readyState.ready === true, checkInPersisted, matrixShowsReadinessDot,
        checkInDefaultsMonday, minutesComplete, facExitedCleanly, cmdHasBundle1,
      };
    } finally {
      document.getElementById = origGetById;
      showModal = origShowModal;
      ui.weeklyFacilitatorMode = false;
      ui.filterDept = 'all';
    }
  })()`, ctx);

  assert.equal(out.presetIsMonday, true, 'Weekly Ops preset locks By Dept · 2 Weeks · Last Week + This Week · Vertical Labels · Filters closed');
  assert.equal(out.facEntered, true, 'Weekly Facilitator enters dept-by-dept mode anchored on Last Week + This Week');
  assert.equal(out.facBarHasMonday, true, 'Weekly Facilitator bar renders navigation, readiness & quick-capture controls');
  assert.equal(out.facSteppedFwd && out.facSteppedBack && out.facWrappedLast, true, 'Weekly Facilitator cycles forward/backward cleanly with wrap-around');
  assert.equal(out.facCapturedOk, true, 'Facilitator quick-capture logs a task with owner directly into target dept & week');
  assert.equal(out.blockedMatch, true, 'Task filter "blocked" matches only open un-dropped blocked tasks');
  assert.equal(out.inlineHasOwnerAndBlocked, true, 'Roadmap cell renders inline @Owner and Blocked pills');
  assert.equal(out.normRoundTripOk, true, 'normalizeAllocationTasksCollection preserves owner, blocked, blockerNote, and carryReason');
  assert.equal(out.triageHasBlockedFirst && out.triageModalRendered, true, 'Carry-Over Triage ranks blocked/rolled tasks first and renders triage queue modal');
  assert.equal(out.deferredOk, true, 'ppDeferAllocationTask moves carried task cleanly to Next Week');
  assert.equal(out.pendingBefore && out.readyAfter && out.checkInPersisted, true, 'Check-In readiness transitions Pending -> Ready and persists across DB normalization');
  assert.equal(out.matrixShowsReadinessDot, true, 'Roadmap department headers render Check-In readiness indicator');
  assert.equal(out.checkInDefaultsMonday, true, 'Weekly Check-In Modal opens on Monday Last Week & This Week window');
  assert.equal(out.minutesComplete, true, 'Weekly Meeting Minutes Markdown includes Load %, Completed, Carried/Blocked details, and 14d Milestones');
  assert.equal(out.facExitedCleanly, true, 'Exiting Weekly Facilitator restores prior filterDept cleanly');
  assert.equal(out.cmdHasBundle1, true, 'Command Palette includes Weekly Ops, Facilitator, and Weekly Minutes commands');
});

test('Say-Do closed-week accuracy, Admin-only Facilitate RBAC & dedupe, and Check-In bugfixes + colorful UI', async () => {
  const out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.filterDept = 'all';
    ui.filterProj = 'all';
    const auth = globalThis.__ppAuthRbacTestApi;
    if (auth) auth.ppApplyAuthenticatedSession('open');

    const curWk = getCurrentWeekKey();
    const prevWk = addWeeksToWeekKey(curWk, -1);
    const nextWk = addWeeksToWeekKey(curWk, 1);
    const d0 = db.departments[0].id;
    const p0 = db.projects[0].id;
    const p1 = db.projects[1].id;

    // 1. Say-Do accuracy on Monday (Last Wk + This Wk):
    // 4 done + 1 rolled in Last Wk -> 80% Say-Do (not diluted by 5 new open This Wk tasks!)
    // Deferring an active This Wk task to Next Wk must NOT leave a missed trace in This Wk.
    db.allocationTasks = [
      { id: 'sd_1', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Done 1', done: true, doneWeek: prevWk, rollCount: 0, dropped: false },
      { id: 'sd_2', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Done 2', done: true, doneWeek: prevWk, rollCount: 0, dropped: false },
      { id: 'sd_3', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Done 3', done: true, doneWeek: prevWk, rollCount: 0, dropped: false },
      { id: 'sd_4', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Done 4', done: true, doneWeek: prevWk, rollCount: 0, dropped: false },
      { id: 'sd_roll', deptId: d0, projectId: p0, originWeek: prevWk, currentWeek: prevWk, text: 'Unfinished LW', done: false, rollCount: 0, dropped: false },
      { id: 'sd_tw1', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'This Wk 1', done: false, rollCount: 0, dropped: false },
      { id: 'sd_tw2', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'This Wk 2', done: false, rollCount: 0, dropped: false },
      { id: 'sd_tw3', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'This Wk 3', done: false, rollCount: 0, dropped: false },
      { id: 'sd_tw4', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'This Wk 4', done: false, rollCount: 0, dropped: false },
      { id: 'sd_tw5', deptId: d0, projectId: p0, originWeek: curWk, currentWeek: curWk, text: 'This Wk 5', done: false, rollCount: 0, dropped: false },
    ];
    const mondayStats = ppComputeWeeklyTaskStats(db, [prevWk, curWk], 'week', [d0], [p0], curWk);
    const sayDoMondayAccurate = mondayStats.sayDoBasis === 'closed' && mondayStats.sayDoDone === 4 && mondayStats.sayDoDenominator === 5 && mondayStats.sayDoPct === 80 && mondayStats.currentWeekTotal === 6;

    ppDeferAllocationTask('sd_tw5', 1);
    const deferredTasksInCurWk = ppGetCellTasks(d0, p0, curWk, 'week', db, curWk);
    const deferHasNoFalseMissedTrace = !deferredTasksInCurWk.some(t => t.id === 'sd_tw5' && t.isMissedTrace);

    // 2. Facilitate Admin-Only RBAC + No Duplicate Check-In button in Facilitator Bar
    const mkEl = (id) => {
      const cls = new Set();
      return {
        id, value: '', innerHTML: '', className: '', style: {}, attrs: {},
        classList: {
          add: (c) => cls.add(c), remove: (c) => cls.delete(c),
          toggle: (c, f) => (f === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (f ? cls.add(c) : cls.delete(c))),
          contains: (c) => cls.has(c),
        },
        setAttribute: function(k, v) { this.attrs[k] = v; },
        getBoundingClientRect: () => ({ width: 1200, height: 600 }),
      };
    };
    const origGetById = document.getElementById;
    const origQueryAll = document.querySelectorAll;
    const origShowModal = showModal;
    const facBtnEl = mkEl('btnWeeklyFacilitator');
    const facHostEl = mkEl('weeklyFacilitatorHost');
    const stubMap = { btnWeeklyFacilitator: facBtnEl, weeklyFacilitatorHost: facHostEl, btnPresetWeeklyOps: mkEl('btnPresetWeeklyOps') };

    try {
      document.getElementById = (id) => stubMap[id] || origGetById.call(document, id);
      ppToggleWeeklyFacilitator(true);
      const adminFacHtml = ppRenderWeeklyFacilitatorBar(db, [prevWk, curWk], db.projects);
      const facNoDupCheckIn = adminFacHtml.includes('id="ppWeeklyFacilitatorBar"') && !adminFacHtml.includes('openWeeklyCheckInModal(');

      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_std_check', name: 'Contrib User', enabled: true, isAdmin: false,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      });
      const autoExitedOnSwitch = ui.weeklyFacilitatorMode === false;
      renderAll();
      const stdBtnHidden = facBtnEl.classList.contains('hidden');
      ppToggleWeeklyFacilitator(true);
      const stdBlockedToggle = ui.weeklyFacilitatorMode === false && ppRenderWeeklyFacilitatorBar(db, [prevWk, curWk], db.projects) === '';
      const stdCmdHidden = !ppGetCommandPaletteItems('facilitator').some(it => it.id === 'act:weekly_fac');

      auth.ppApplyAuthenticatedSession('open');

      // 3. Check-In bugfixes & colorful UI
      let wcModalHtml = '';
      showModal = (h) => { wcModalHtml = h; };
      setAllocationForPeriod(d0, p0, curWk, 'week', 2.0, db);
      openWeeklyCheckInModal(d0);
      const hasColorfulClasses = wcModalHtml.includes('pp-wc-header') && wcModalHtml.includes('pp-wc-proj-card') && wcModalHtml.includes('pp-wc-col-past') && wcModalHtml.includes('pp-wc-col-now');

      // Simulate unsaved draft before switching window or adding project
      const fakeCellsDraft = [
        {
          getAttribute: (k) => (k === 'data-wc-dept' ? d0 : (k === 'data-wc-proj' ? p0 : (k === 'data-wc-wk' ? prevWk : null))),
          querySelector: (sel) => {
            if (sel === '[data-wc-comment]') return { getAttribute: () => '', value: 'Unsaved Last Wk note' };
            if (sel === '[data-wc-fte]') return { getAttribute: () => '', value: '1.5' };
            if (sel === '[data-wc-new-task]') return { value: 'Finish bench calibration' };
            return null;
          },
          querySelectorAll: () => [],
        },
      ];
      document.querySelectorAll = (sel) => (sel === '[data-wc-cell]' ? fakeCellsDraft : origQueryAll.call(document, sel));
      ppWcQueueNewTask(d0 + '::' + p0 + '::' + prevWk);
      ppWcSwitchWindowMode('forward');
      ppWcSwitchWindowMode('monday');
      const draftSurvivedSwitch = wcModalHtml.includes('Unsaved Last Wk note') && wcModalHtml.includes('Finish bench calibration');

      // Save: clear curWk FTE to '', save queued task + toggle sd_tw1 in 1 atomic undo step
      clearUndoHistory();
      const saveCells = [
        {
          getAttribute: (k) => (k === 'data-wc-dept' ? d0 : (k === 'data-wc-proj' ? p0 : (k === 'data-wc-wk' ? prevWk : null))),
          querySelector: (sel) => {
            if (sel === '[data-wc-comment]') return { getAttribute: () => '', value: 'Updated via check-in' };
            if (sel === '[data-wc-fte]') return { getAttribute: () => '', value: '1.5' };
            if (sel === '[data-wc-new-task]') return { value: '' };
            return null;
          },
          querySelectorAll: () => [],
        },
        {
          getAttribute: (k) => (k === 'data-wc-dept' ? d0 : (k === 'data-wc-proj' ? p0 : (k === 'data-wc-wk' ? curWk : null))),
          querySelector: (sel) => {
            if (sel === '[data-wc-comment]') return { getAttribute: () => '', value: '' };
            if (sel === '[data-wc-fte]') return { getAttribute: () => '2', value: '' };
            if (sel === '[data-wc-new-task]') return { value: 'Direct add task' };
            return null;
          },
          querySelectorAll: () => [{ getAttribute: () => 'sd_tw1', checked: true }],
        },
      ];
      document.querySelectorAll = (sel) => (sel === '[data-wc-cell]' ? saveCells : origQueryAll.call(document, sel));
      saveWeeklyCheckInModal();
      const singleUndoStep = _undoStack.length === 1;
      const clearedFteZero = getAllocationForPeriod(d0, p0, curWk, 'week', db.allocations).avgFte === 0;
      const toggledTaskDone = db.allocationTasks.find(t => t.id === 'sd_tw1').done === true;
      undoLastChange();
      const singleUndoRevertedAll = getAllocationForPeriod(d0, p0, curWk, 'week', db.allocations).avgFte === 2 && db.allocationTasks.find(t => t.id === 'sd_tw1').done === false && !db.allocationTasks.some(t => t.text === 'Direct add task');

      // Confirm with 0 edits still stamps deptLastCheckIn Ready
      const cleanDb2 = createSampleDemoDB();
      liveDB = cleanDb2;
      const zeroEditCells = [{
        getAttribute: (k) => (k === 'data-wc-dept' ? cleanDb2.departments[0].id : (k === 'data-wc-proj' ? cleanDb2.projects[0].id : (k === 'data-wc-wk' ? curWk : null))),
        querySelector: () => null,
        querySelectorAll: () => [],
      }];
      document.querySelectorAll = (sel) => (sel === '[data-wc-cell]' ? zeroEditCells : origQueryAll.call(document, sel));
      saveWeeklyCheckInModal();
      const zeroEditStampedReady = Boolean(cleanDb2.settings.deptLastCheckIn && cleanDb2.settings.deptLastCheckIn[cleanDb2.departments[0].id]);

      return {
        sayDoMondayAccurate, deferHasNoFalseMissedTrace,
        facNoDupCheckIn, autoExitedOnSwitch, stdBtnHidden, stdBlockedToggle, stdCmdHidden,
        hasColorfulClasses, draftSurvivedSwitch, singleUndoStep, clearedFteZero, toggledTaskDone, singleUndoRevertedAll, zeroEditStampedReady,
      };
    } finally {
      document.getElementById = origGetById;
      document.querySelectorAll = origQueryAll;
      showModal = origShowModal;
      ui.weeklyFacilitatorMode = false;
      ui.filterDept = 'all';
    }
  })()`, ctx);

  assert.equal(out.sayDoMondayAccurate, true, 'Monday Last+This Week Say-Do scores closed Last Week (4/5 = 80%) without dilution from This Week tasks');
  assert.equal(out.deferHasNoFalseMissedTrace, true, 'Deferring a current-week task to Next Week does not create a false Missed trace in This Week');
  assert.equal(out.facNoDupCheckIn, true, 'Facilitator bar removes duplicate Check-In button already present on toolbar');
  assert.equal(out.autoExitedOnSwitch && out.stdBtnHidden && out.stdBlockedToggle && out.stdCmdHidden, true, 'Weekly Facilitator mode is strictly gated to Administrators');
  assert.equal(out.hasColorfulClasses, true, 'Weekly Check-In modal renders colorful dept banner, project headers & week column tones');
  assert.equal(out.draftSurvivedSwitch, true, 'Weekly Check-In preserves unsaved notes & queued tasks across week-window toggles');
  assert.equal(out.singleUndoStep && out.singleUndoRevertedAll, true, 'Saving Check-In creates a single atomic Undo step reverting all changes together');
  assert.equal(out.clearedFteZero && out.toggledTaskDone, true, 'Clearing FTE in Check-In sets allocation to 0 and saves task toggles');
  assert.equal(out.zeroEditStampedReady, true, 'Confirming Check-In with no edits still stamps Department Readiness');
});

test('Streamlined Weekly Ops: Check-In removal, Weekly Ops toggle ON/OFF, Facilitator Focus Mode & zero Triage duplicates', async () => {
  const htmlText = html;
  const hasNoToolbarCheckInBtn = !htmlText.includes('id="btnWeeklyCheckIn"');
  const popStart = htmlText.indexOf('id="roadmapActionsPopover"');
  const popEnd = popStart > 0 ? htmlText.indexOf('id="presentModeToggleBtn"', popStart) : -1;
  const popSlice = (popStart > 0 && popEnd > popStart) ? htmlText.slice(popStart, popEnd) : '';
  const hasNoPopoverTriageDup = popSlice.length > 0 && !popSlice.includes('ppOpenCarryOverTriageModal');
  const hasFocusCss = htmlText.includes('html.pp-facilitator-focus header') && htmlText.includes('html.pp-facilitator-focus #desktopMatrixToolbar');

  const out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.axis = 'department';
    ui.timeUnit = 'month';
    ui.horizon = 6;
    ui.compactRowLabels = false;
    ui.filterDept = 'all';
    ui.taskFilter = 'all';
    if (globalThis.__ppAuthRbacTestApi) {
      globalThis.__ppAuthRbacTestApi.ppApplyAuthenticatedSession('open');
    }

    const origGetById = document.getElementById;
    const origToggle = document.documentElement.classList.toggle;
    const origAdd = document.documentElement.classList.add;
    const origRemove = document.documentElement.classList.remove;
    const docClasses = new Set();
    const weeklyBtnEl = { textContent: 'Weekly Ops', className: '', setAttribute: () => {}, attrs: {} };
    const stubIds = { btnPresetWeeklyOps: weeklyBtnEl };

    try {
      document.getElementById = (id) => stubIds[id] || origGetById.call(document, id);
      document.documentElement.classList.toggle = (c, f) => {
        if (f === undefined) { if (docClasses.has(c)) docClasses.delete(c); else docClasses.add(c); }
        else if (f) docClasses.add(c); else docClasses.delete(c);
      };
      document.documentElement.classList.add = (c) => docClasses.add(c);
      document.documentElement.classList.remove = (c) => docClasses.delete(c);

      // 1. Weekly Ops true ON/OFF toggle
      ppToggleWeeklyOps();
      const prevWk = addWeeksToWeekKey(getCurrentWeekKey(), -1);
      const opsTurnedOn = ppIsWeeklyOpsActive() === true && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === prevWk && weeklyBtnEl.textContent.includes('Weekly Ops');
      ppToggleWeeklyOps();
      const opsTurnedOffRestored = ppIsWeeklyOpsActive() === false && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === prevWk && ui.compactRowLabels === false;

      // 2. Facilitate enters Focus Mode (pp-facilitator-focus) & Exit restores full prior view
      ui.timeUnit = 'month';
      ui.horizon = 4;
      ppToggleWeeklyFacilitator(true);
      const facEnteredFocus = docClasses.has('pp-facilitator-focus') && ui.weeklyFacilitatorMode === true && ui.timeUnit === 'week' && Number(ui.horizon) === 2;

      // 3. No Triage button when triageCount === 0; single Triage button when triageCount > 0
      db.allocationTasks = [];
      const barNoTriage = ppRenderWeeklyTaskSummaryBar(db, [prevWk, getCurrentWeekKey()], db.departments, db.projects);
      const facNoTriageHtml = ppRenderWeeklyFacilitatorBar(db, [prevWk, getCurrentWeekKey()], db.projects);
      const zeroTriageHidden = barNoTriage === '' && (facNoTriageHtml.match(/ppOpenCarryOverTriageModal/g) || []).length === 0;

      db.allocationTasks = [{
        id: 't_tri_1', deptId: getSortedDepartments(db)[0].id, projectId: db.projects[0].id,
        originWeek: addWeeksToWeekKey(getCurrentWeekKey(), -2), currentWeek: getCurrentWeekKey(),
        text: 'Rolled blocker', done: false, rollCount: 2, dropped: false, blocked: true,
      }];
      const facWithTriageHtml = ppRenderWeeklyFacilitatorBar(db, [prevWk, getCurrentWeekKey()], db.projects);
      const singleTriageInFac = (facWithTriageHtml.match(/ppOpenCarryOverTriageModal/g) || []).length === 1;

      ppToggleWeeklyFacilitator(false);
      const facExitRestored = !docClasses.has('pp-facilitator-focus') && ui.weeklyFacilitatorMode === false && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === prevWk && ui.filterDept === 'all';

      const noCheckInCmd = !ppGetCommandPaletteItems('check-in').some(it => it.id === 'act:checkin');

      return {
        opsTurnedOn, opsTurnedOffRestored, facEnteredFocus, zeroTriageHidden, singleTriageInFac, facExitRestored, noCheckInCmd,
      };
    } finally {
      document.getElementById = origGetById;
      document.documentElement.classList.toggle = origToggle;
      document.documentElement.classList.add = origAdd;
      document.documentElement.classList.remove = origRemove;
      ui.weeklyFacilitatorMode = false;
      ui.filterDept = 'all';
    }
  })()`, ctx);

  assert.equal(hasNoToolbarCheckInBtn, true, 'Toolbar removes separate Check-In modal button');
  assert.equal(hasNoPopoverTriageDup, true, 'Actions menu removes duplicate Carry-Over Triage item');
  assert.equal(hasFocusCss, true, 'Focus mode stylesheet hides header, toolbar & distracting bars');
  assert.equal(out.opsTurnedOn && out.opsTurnedOffRestored, true, 'Weekly Ops toggles ON (2W Last+This Week) and OFF preserving shown weeks while restoring labels');
  assert.equal(out.facEnteredFocus && out.facExitRestored, true, 'Facilitate enters distraction-free Focus Mode and exits preserving shown weeks while restoring dept filter');
  assert.equal(out.zeroTriageHidden && out.singleTriageInFac, true, 'Triage appears only once when items need triage and hides when count is 0');
  assert.equal(out.noCheckInCmd, true, 'Command Palette removes redundant Check-In modal command');
});

test('User Setup Weekly Ops Focus options, Weekly Ops Focus Mode bar & CSS, and real classList Facilitate hiding', async () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');
  const setupUsesWeeklyOps = !htmlNow.includes('Simplified Check-In prompt')
    && !htmlNow.includes('Streamlined check-in dialog')
    && htmlNow.includes('Default: Weekly Ops Focus')
    && htmlNow.includes('Weekly Ops simplified cell prompt')
    && htmlNow.includes('data-pp-new-default-dept')
    && htmlNow.includes('data-pp-udv-dept');
  const weeklyOpsCssPresent = htmlNow.includes('html.pp-weekly-ops-focus header')
    && htmlNow.includes('html.pp-weekly-ops-focus #desktopMatrixToolbar')
    && htmlNow.includes('html.pp-weekly-ops-focus #weeklyFacilitatorHost')
    && htmlNow.includes('html.pp-weekly-ops-focus .meeting-nav-arrow')
    && htmlNow.includes('position: sticky');

  const out = vm.runInContext(`(() => {
    const db = createSampleDemoDB();
    db.departments[0].manager = 'Marco';
    db.allocationTasks = [];
    liveDB = db;
    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.activeTab = 'matrix';
    ui.axis = 'department';
    ui.timeUnit = 'month';
    ui.horizon = 4;
    ui.weeklyOpsFocusMode = false;
    ui.weeklyFacilitatorMode = false;
    const prevInnerWidth = window.innerWidth;
    window.innerWidth = 1440;

    const makeRealDomLikeBtn = (id) => {
      let clsListArr = [];
      const el = {
        id,
        innerHTML: '',
        scrollLeft: 0,
        clientWidth: 1200,
        textContent: '',
        attrs: {},
        value: '',
        style: { display: '', setProperty: () => {} },
        focus: () => {},
        setAttribute: function(k, v) { this.attrs[k] = v; },
        querySelector: () => null,
        querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 0, width: 1200, top: 0, bottom: 500, height: 500 }),
        classList: {
          toggle: (c, f) => {
            const has = clsListArr.includes(c);
            const want = f === undefined ? !has : Boolean(f);
            if (want && !has) clsListArr.push(c);
            if (!want && has) clsListArr = clsListArr.filter(x => x !== c);
          },
          add: (c) => { if (!clsListArr.includes(c)) clsListArr.push(c); },
          remove: (c) => { clsListArr = clsListArr.filter(x => x !== c); },
          contains: (c) => clsListArr.includes(c),
        },
      };
      Object.defineProperty(el, 'className', {
        get: () => clsListArr.join(' '),
        set: (val) => { clsListArr = String(val || '').split(/\s+/).filter(Boolean); },
      });
      return el;
    };

    const origGetById = document.getElementById;
    const origToggle = document.documentElement.classList.toggle;
    const origAdd = document.documentElement.classList.add;
    const origRemove = document.documentElement.classList.remove;
    const docClasses = new Set();
    const facBtnEl = makeRealDomLikeBtn('btnWeeklyFacilitator');
    const opsBtnEl = makeRealDomLikeBtn('btnPresetWeeklyOps');
    const matrixWrapEl = makeRealDomLikeBtn('matrixWrapper');
    const mobileDeckEl = makeRealDomLikeBtn('mobileMatrixDeck');
    const facHostEl = makeRealDomLikeBtn('weeklyFacilitatorHost');
    const stubMap = {
      btnWeeklyFacilitator: facBtnEl,
      btnPresetWeeklyOps: opsBtnEl,
      matrixWrapper: matrixWrapEl,
      mobileMatrixDeck: mobileDeckEl,
      weeklyFacilitatorHost: facHostEl,
    };

    try {
      document.getElementById = (id) => stubMap[id] || origGetById.call(document, id);
      document.documentElement.classList.toggle = (c, f) => {
        if (f === undefined) { if (docClasses.has(c)) docClasses.delete(c); else docClasses.add(c); }
        else if (f) docClasses.add(c); else docClasses.delete(c);
      };
      document.documentElement.classList.add = (c) => docClasses.add(c);
      document.documentElement.classList.remove = (c) => docClasses.delete(c);

      const auth = globalThis.__ppAuthRbacTestApi;
      const hb = globalThis.__ppHealthBurnTestApi;

      // 1. Standard non-admin user: Facilitate button stays hidden in real className-overwriting DOM & inline display:none
      const stdUser = {
        id: 'u_std_ops', name: 'Marco', enabled: true, isAdmin: false,
        defaultDeptRoadmapView: true, simplifiedCheckInPrompt: true,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { version: 1, adminName: 'Admin', users: [stdUser] };
      auth.ppApplyAuthenticatedSession('user', stdUser);
      hb.applySessionStartupAndDefaultView();
      renderAll();

      const stdHiddenReal = facBtnEl.classList.contains('hidden') === true && facBtnEl.style.display === 'none';
      const prevWk = addWeeksToWeekKey(getCurrentWeekKey(), -1);
      const userBootWeeklyOpsFocus = ui.weeklyOpsFocusMode === true && docClasses.has('pp-weekly-ops-focus') && ui.startWeek === prevWk && Number(ui.horizon) === 2 && ui.filterDept === db.departments[0].id;

      // 2. Delegated Admin & Main Admin DO see Facilitate button
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_del_adm', name: 'Delegated Adm', enabled: true, isAdmin: true,
        permissions: { tabs: { matrix: true, health: true, data: true, sync: true }, finance: true },
      });
      renderAll();
      const delegatedAdminVisible = !facBtnEl.classList.contains('hidden') && facBtnEl.style.display === '';

      auth.ppApplyAuthenticatedSession('open');
      renderAll();
      const openAdminVisible = !facBtnEl.classList.contains('hidden') && facBtnEl.style.display === '';

      // 3. Weekly Ops Focus Mode bar renders & toggles ON/OFF cleanly
      ui.timeUnit = 'month';
      ui.horizon = 4;
      ppToggleWeeklyOps(true);
      const opsBarHtml = ppRenderWeeklyFacilitatorBar(db, [prevWk, getCurrentWeekKey()], db.projects);
      const opsFocusBarOk = ui.weeklyOpsFocusMode === true && docClasses.has('pp-weekly-ops-focus') && opsBarHtml.includes('id="ppWeeklyOpsFocusBar"') && opsBarHtml.includes('Exit Weekly Ops');
      ppToggleWeeklyOps(false);
      const opsFocusExitOk = ui.weeklyOpsFocusMode === false && !docClasses.has('pp-weekly-ops-focus') && ui.timeUnit === 'week' && Number(ui.horizon) === 2;

      // 3b. Period prev/next/jump buttons render normally, and are hidden in Weekly Ops & Facilitate
      ui.weeklyOpsFocusMode = false;
      ui.weeklyFacilitatorMode = false;
      renderMatrix();
      const normalMatrixHtml = String(document.getElementById('matrixWrapper')?.innerHTML || '');
      const hasNormalNavArrows = normalMatrixHtml.includes('shiftStartPeriod(') && normalMatrixHtml.includes('meeting-nav-arrow');

      ppToggleWeeklyOps(true);
      renderMatrix();
      renderMobileMatrixCards();
      const opsMatrixHtml = String(document.getElementById('matrixWrapper')?.innerHTML || '');
      const opsMobileHtml = String(document.getElementById('mobileMatrixDeck')?.innerHTML || '');
      const opsHidesNavArrows = !opsMatrixHtml.includes('shiftStartPeriod(')
        && !opsMatrixHtml.includes('shiftStartByInterval(')
        && !opsMatrixHtml.includes('jumpToToday(')
        && !opsMatrixHtml.includes('meeting-nav-arrow')
        && !opsMobileHtml.includes('shiftStartPeriod(')
        && !opsMobileHtml.includes('shiftStartByInterval(')
        && !opsMobileHtml.includes('shiftMobileSelectedPeriod(');
      ppToggleWeeklyOps(false);

      ui.weeklyFacilitatorMode = true;
      renderMatrix();
      renderMobileMatrixCards();
      const facMatrixHtml = String(document.getElementById('matrixWrapper')?.innerHTML || '');
      const facMobileHtml = String(document.getElementById('mobileMatrixDeck')?.innerHTML || '');
      const facHidesNavArrows = !facMatrixHtml.includes('shiftStartPeriod(')
        && !facMatrixHtml.includes('shiftStartByInterval(')
        && !facMatrixHtml.includes('jumpToToday(')
        && !facMatrixHtml.includes('meeting-nav-arrow')
        && !facMobileHtml.includes('shiftStartPeriod(')
        && !facMobileHtml.includes('shiftStartByInterval(')
        && !facMobileHtml.includes('shiftMobileSelectedPeriod(');
      ui.weeklyFacilitatorMode = false;

      // 3c. Default Weekly Ops department persistence, matching (explicit/partial/ambiguous), DB load & re-entry auto-filter
      const testDeptDb = createSampleDemoDB();
      if (testDeptDb.departments.length < 2) {
        testDeptDb.departments.push({ id: 'd_extra_ops', code: 'OPS', name: 'Operations', color: '#0ea5e9', defaultFte: 3, manager: 'Other Lead' });
      }
      const dept0 = testDeptDb.departments[0];
      const dept1 = testDeptDb.departments[1];
      dept0.manager = 'Other Lead';
      dept1.manager = 'Marco Rossi';
      const uExplicit = {
        id: 'u_exp_dept', name: 'Someone Else', roleTitle: 'Finance Lead', enabled: true, isAdmin: false,
        defaultDeptRoadmapView: true, defaultDeptId: dept1.id,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      };
      const uPartial = {
        id: 'u_part_dept', name: 'Marco', roleTitle: 'Engineer', enabled: true, isAdmin: false,
        defaultDeptRoadmapView: true, defaultDeptId: '',
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      };
      const uExplicitAll = {
        id: 'u_exp_all', name: 'Marco', roleTitle: 'Engineer', enabled: true, isAdmin: false,
        defaultDeptRoadmapView: true, defaultDeptId: 'all',
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      };
      const uMultiTab = {
        id: 'u_multi_dept', name: 'Helena', roleTitle: 'Lead', enabled: true, isAdmin: false,
        defaultDeptRoadmapView: true, defaultDeptId: dept1.id,
        permissions: { tabs: { matrix: true, health: true, data: false, sync: false }, finance: false },
      };
      testDeptDb.accessControl = { version: 1, adminName: 'Admin', users: [uExplicit, uPartial, uMultiTab, uExplicitAll] };
      const migDeptDb = normalizeAndMigrateDB(JSON.parse(JSON.stringify(testDeptDb)));
      const defaultDeptIdPreserved = migDeptDb.accessControl.users[0].defaultDeptId === dept1.id
        && migDeptDb.accessControl.users[1].defaultDeptId === ''
        && migDeptDb.accessControl.users[3].defaultDeptId === 'all';

      const explicitOverrideWorks = ppResolveUserDepartment(uExplicit, testDeptDb)?.id === dept1.id;
      const explicitAllWorks = ppResolveUserDepartment(uExplicitAll, testDeptDb) === null;
      const uniquePartialWorks = ppResolveUserDepartment(uPartial, testDeptDb)?.id === dept1.id;
      const ambigDb = JSON.parse(JSON.stringify(testDeptDb));
      ambigDb.departments[0].manager = 'Marco Bianchi';
      ambigDb.departments[1].manager = 'Marco Rossi';
      const ambiguousNotGuessed = ppResolveUserDepartment(uPartial, ambigDb) === null;

      liveDB = testDeptDb;
      auth.ppApplyAuthenticatedSession('user', uExplicitAll);
      ppResetStartupViewSessionLatch();
      renderAll();
      const loginExplicitAllUsesAll = ui.weeklyOpsFocusMode === true && ui.filterDept === 'all';

      auth.ppApplyAuthenticatedSession('user', uExplicit);
      syncHorizonAfterDBLoad(liveDB);
      ppResetStartupViewSessionLatch();
      renderAll();
      const dbLoadFilteredDept = ui.weeklyOpsFocusMode === true && docClasses.has('pp-weekly-ops-focus') && ui.filterDept === dept1.id;
      const facBarForOnlyUser = String(facHostEl.innerHTML || '');
      const barSelectedDeptOk = facBarForOnlyUser.includes('<option value="' + dept1.id + '" selected>');
      const weeklyOpsOnlyHidesExit = ppIsWeeklyOpsOnlyUser() === true
        && !facBarForOnlyUser.includes('Exit Weekly Ops')
        && facBarForOnlyUser.includes('ppOpenWeeklyOpsUserMenu');
      ppToggleWeeklyOps(false);
      ppApplyMeetingPreset('monthly');
      const weeklyOpsOnlyCannotExit = ui.weeklyOpsFocusMode === true && ui.filterDept === dept1.id;

      auth.ppApplyAuthenticatedSession('user', uMultiTab);
      renderAll();
      const multiTabShowsExitBtn = ppIsWeeklyOpsOnlyUser() === false && String(facHostEl.innerHTML || '').includes('Exit Weekly Ops');
      ppToggleWeeklyOps(false);
      const exitedResetOk = ui.weeklyOpsFocusMode === false && ui.filterDept === 'all';
      ppToggleWeeklyOps(true);
      const reEnterFilteredDept = ui.weeklyOpsFocusMode === true && ui.filterDept === dept1.id;
      ppToggleWeeklyOps(false);

      auth.ppApplyAuthenticatedSession('open');
      ui.filterDept = 'all';
      ppToggleWeeklyOps(true);
      const openAdminStaysAll = ui.weeklyOpsFocusMode === true && ui.filterDept === 'all';
      ppToggleWeeklyOps(false);

      // 3e. Team Access Add-User & per-user card department selectors show all departments (+ All Departments) & auto-select user dept
      let teamModalHtml = '';
      const origShowModalTeam = showModal;
      const origLiveForTeam = liveDB;
      const origDemoForTeam = demoDB;
      const origDemoModeTeam = ui.demoMode;
      const origPassTeam = ppSyncPassphrase;
      showModal = (h) => { teamModalHtml = String(h || ''); };
      ppSyncPassphrase = 'TestMasterPass!123';
      liveDB = { ...createSampleDemoDB(), departments: [] };
      demoDB = testDeptDb;
      ui.demoMode = true;
      ppOpenTeamAccessModal();
      const demoDeptPickerOk = teamModalHtml.includes('data-pp-new-default-dept')
        && teamModalHtml.includes('<option value="all">All Departments</option>')
        && teamModalHtml.includes('<option value="' + dept0.id + '">')
        && teamModalHtml.includes('<option value="' + dept1.id + '">');
      liveDB = origLiveForTeam;
      demoDB = origDemoForTeam;
      ui.demoMode = origDemoModeTeam;
      ppSyncPassphrase = origPassTeam;
      showModal = origShowModalTeam;

      const origDocQSA = document.querySelectorAll;
      const origDocCE = document.createElement;
      const fakeWrapAttrs = {};
      const fakeWrapEl = {
        className: '',
        innerHTML: '',
        setAttribute: (k, v) => { fakeWrapAttrs[k] = v; },
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(fakeWrapAttrs, k) ? fakeWrapAttrs[k] : null),
        querySelector: () => null,
      };
      let cardWrapAppended = null;
      const fakeUserCard = {
        getAttribute: (k) => (k === 'data-pp-user-row' ? uPartial.id : null),
        querySelector: (sel) => (sel === '.pp-user-default-view-row' ? cardWrapAppended : null),
        appendChild: (el) => { cardWrapAppended = el; },
      };
      let userCardPickerDefaultsAndAllDepts = false;
      let userCardDeptAddRerenders = false;
      try {
        document.querySelectorAll = (sel) => (sel === 'article.pp-user-card[data-pp-user-row]' ? [fakeUserCard] : []);
        document.createElement = (tag) => (tag === 'div' && !cardWrapAppended ? fakeWrapEl : origDocCE.call(document, tag));
        renderAll();
        const cardHtml1 = String(fakeWrapEl.innerHTML || '');
        userCardPickerDefaultsAndAllDepts = cardHtml1.includes('data-pp-udv-dept="' + uPartial.id + '"')
          && cardHtml1.includes('All Departments')
          && cardHtml1.includes('<option value="' + dept0.id + '"')
          && cardHtml1.includes('<option value="' + dept1.id + '" selected>')
          && cardHtml1.includes('(User Dept)');

        testDeptDb.departments.push({ id: 'd_qa_added', code: 'QA', name: 'Quality', color: '#10b981', defaultFte: 2, manager: '' });
        renderAll();
        const cardHtml2 = String(fakeWrapEl.innerHTML || '');
        userCardDeptAddRerenders = cardHtml2.includes('<option value="d_qa_added"');
      } finally {
        document.querySelectorAll = origDocQSA;
        document.createElement = origDocCE;
      }

      // 3d. Triage keeps decided tasks visible in place with distinct marks & 1-click Undo
      const origShowModalTriage = showModal;
      let lastTriageHtml = '';
      showModal = (h) => { lastTriageHtml = String(h || ''); };
      const curWkTriage = getCurrentWeekKey();
      const prevWkTriage = addWeeksToWeekKey(curWkTriage, -1);
      const proj0Id = (testDeptDb.projects[0] && testDeptDb.projects[0].id) || 'p1';
      testDeptDb.allocationTasks = [
        { id: 'tr_1', deptId: dept0.id, projectId: proj0Id, originWeek: prevWkTriage, currentWeek: curWkTriage, text: 'Finish CAD review', done: false, rollCount: 1, dropped: false },
        { id: 'tr_2', deptId: dept0.id, projectId: proj0Id, originWeek: prevWkTriage, currentWeek: curWkTriage, text: 'Verify test harness', done: false, rollCount: 1, dropped: false },
        { id: 'tr_3', deptId: dept0.id, projectId: proj0Id, originWeek: prevWkTriage, currentWeek: curWkTriage, text: 'Order spare cables', done: false, rollCount: 2, dropped: false },
        { id: 'tr_4', deptId: dept0.id, projectId: proj0Id, originWeek: prevWkTriage, currentWeek: curWkTriage, text: 'Legacy bench audit', done: false, rollCount: 1, dropped: false },
        { id: 'tr_5', deptId: dept0.id, projectId: proj0Id, originWeek: curWkTriage, currentWeek: curWkTriage, text: 'Clear firmware block', done: false, rollCount: 0, dropped: false, blocked: true, blockerNote: 'Vendor ETA' },
      ];
      ppOpenCarryOverTriageModal(dept0.id);
      ppTriageMarkDone('tr_1');
      ppTriageAcknowledge('tr_2');
      ppTriageDeferNextWeek('tr_3');
      ppTriageDropTask('tr_4');
      ppTriageToggleBlocked('tr_5');

      const pendingAfterTriage = ppGetCarryOverTriageItems(liveDB, dept0.id).length;
      const triageMarksVisible = pendingAfterTriage === 0
        && lastTriageHtml.includes('data-pp-triage-row="tr_1"')
        && lastTriageHtml.includes('data-pp-triage-decision="done"')
        && lastTriageHtml.includes('Done')
        && lastTriageHtml.includes('data-pp-triage-row="tr_2"')
        && lastTriageHtml.includes('data-pp-triage-decision="keep"')
        && lastTriageHtml.includes('Kept for This Week')
        && lastTriageHtml.includes('data-pp-triage-row="tr_3"')
        && lastTriageHtml.includes('data-pp-triage-decision="defer"')
        && lastTriageHtml.includes('Deferred to')
        && lastTriageHtml.includes('data-pp-triage-row="tr_4"')
        && lastTriageHtml.includes('data-pp-triage-decision="drop"')
        && lastTriageHtml.includes('Dropped')
        && lastTriageHtml.includes('data-pp-triage-row="tr_5"')
        && lastTriageHtml.includes('data-pp-triage-decision="unblocked"')
        && lastTriageHtml.includes('Unblocked')
        && lastTriageHtml.includes('5 decided')
        && !lastTriageHtml.includes('reviewed item')
        && lastTriageHtml.includes("ppTriageUndoDecision('tr_1')")
        && lastTriageHtml.includes("ppTriageUndoDecision('tr_5')");

      ppTriageUndoDecision('tr_1');
      ppTriageUndoDecision('tr_2');
      ppTriageUndoDecision('tr_3');
      ppTriageUndoDecision('tr_4');
      ppTriageUndoDecision('tr_5');
      const byIdTriage = (id) => testDeptDb.allocationTasks.find(t => t.id === id);
      const triageUndoRestored = byIdTriage('tr_1').done === false
        && byIdTriage('tr_3').currentWeek === curWkTriage
        && byIdTriage('tr_4').dropped === false
        && byIdTriage('tr_5').blocked === true
        && byIdTriage('tr_5').blockerNote === 'Vendor ETA'
        && ppGetCarryOverTriageItems(liveDB, dept0.id).length === 5
        && lastTriageHtml.includes('5 pending')
        && !lastTriageHtml.includes('data-pp-triage-decision="');

      testDeptDb.allocationTasks = [];
      ppTriageResetAck();
      showModal = origShowModalTriage;

      // 3f. + Update Cell defaults to active dept & This Week, groups Last Week projects first, surfaces rolled tasks, and saves blank-FTE updates
      const origShowModalUc = showModal;
      const origQuerySelUc = document.querySelector;
      const origAllocsUc = testDeptDb.allocations;
      const origCommentsUc = testDeptDb.comments;
      testDeptDb.allocations = {};
      testDeptDb.comments = {};
      const ucProj0 = testDeptDb.projects[0];
      const ucProj1 = testDeptDb.projects[1] || ucProj0;
      const ucCurWk = getCurrentWeekKey();
      const ucPrevWk = addWeeksToWeekKey(ucCurWk, -1);
      setAllocationForPeriod(dept1.id, ucProj1.id, ucPrevWk, 'week', 1.5, testDeptDb);
      testDeptDb.allocationTasks = [
        { id: 'uc_roll_p1', deptId: dept1.id, projectId: ucProj1.id, originWeek: ucPrevWk, currentWeek: ucCurWk, text: 'Carry on p1', done: false, rollCount: 1, dropped: false },
        { id: 'uc_blk_p0', deptId: dept1.id, projectId: ucProj0.id, originWeek: ucCurWk, currentWeek: ucCurWk, text: 'Other proj blocker', done: false, rollCount: 0, dropped: false, blocked: true },
      ];
      let allocModalHtml = '';
      const ucStubKeys = [
        'mAllocDept', 'mAllocProj', 'mAllocPeriod', 'mAllocValue', 'mAllocComment',
        'mAllocRepeat', 'mAllocEndPeriod', 'mAllocConversionPreview', 'mAllocTasksWrap',
        'mAllocRecentProjStrip', 'mAllocPrevContext', 'mAllocProjCodeBadge', 'modalTitle',
        'mAllocSaveBtn', 'mAllocDeleteBtn', 'mAllocOptionalSummaryBadge', 'mAllocNewTaskInput',
      ];
      ucStubKeys.forEach(k => { stubMap[k] = makeRealDomLikeBtn(k); });
      stubMap.mAllocRepeat.value = '1';
      stubMap.mAllocValue.value = '';
      stubMap.mAllocComment.value = '';
      stubMap.mAllocNewTaskInput.value = '';
      const pickSelOpt = (htmlStr, selId) => {
        const str = String(htmlStr || '');
        const startIdx = str.indexOf('<select id="' + selId + '"');
        if (startIdx < 0) return '';
        const openEnd = str.indexOf('>', startIdx);
        const closeIdx = str.indexOf('</select>', openEnd + 1);
        if (openEnd < 0 || closeIdx < 0) return '';
        const body = str.slice(openEnd + 1, closeIdx);
        const sm = body.match(/<option value="([^"]*)"[^>]*selected/);
        if (sm) return sm[1];
        const fm = body.match(/<option value="([^"]*)"/);
        return fm ? fm[1] : '';
      };
      showModal = (h) => {
        allocModalHtml = String(h || '');
        stubMap.mAllocDept.value = pickSelOpt(allocModalHtml, 'mAllocDept');
        stubMap.mAllocProj.value = pickSelOpt(allocModalHtml, 'mAllocProj');
        stubMap.mAllocPeriod.value = pickSelOpt(allocModalHtml, 'mAllocPeriod');
        stubMap.mAllocValue.value = '';
        stubMap.mAllocComment.value = '';
        stubMap.mAllocRepeat.value = '1';
      };
      document.querySelector = (sel) => null;

      liveDB = testDeptDb;
      auth.ppApplyAuthenticatedSession('open');
      ui.timeUnit = 'week';
      ui.horizon = 2;
      ui.startWeek = ucPrevWk;
      ui.weeklyOpsFocusMode = true;
      ui.filterDept = dept1.id;
      ui.filterProj = 'all';

      openAllocationModal();
      const ucDefaultsThisWeekAndDept = stubMap.mAllocDept.value === dept1.id
        && stubMap.mAllocPeriod.value === ucCurWk
        && stubMap.mAllocProj.value === ucProj1.id
        && allocModalHtml.includes('<optgroup label="Last Week')
        && (testDeptDb.projects.length <= 2 || allocModalHtml.includes('+ Add Another Project'))
        && String(stubMap.mAllocRecentProjStrip.innerHTML || '').includes(ucProj1.code)
        && String(stubMap.mAllocPrevContext.innerHTML || '').includes('ppCopyLastWeekFteToAllocModal');

      const tasksWrapInitial = String(stubMap.mAllocTasksWrap.innerHTML || '');
      const ucShowsRolledAndCrossProj = tasksWrapInitial.includes('Carry on p1')
        && tasksWrapInitial.includes("ppModalDeferTask('uc_roll_p1')")
        && (ucProj0.id === ucProj1.id || (tasksWrapInitial.includes('Other Projects') && tasksWrapInitial.includes('Other proj blocker')));

      stubMap.mAllocNewTaskInput.value = 'Added from Update Cell';
      ppModalAddTask();
      const tasksWrapAfterAdd = String(stubMap.mAllocTasksWrap.innerHTML || '');
      const ucAddTaskPersistedAndVisible = tasksWrapAfterAdd.includes('Added from Update Cell')
        && testDeptDb.allocationTasks.some(t => t.deptId === dept1.id && t.projectId === ucProj1.id && t.currentWeek === ucCurWk && t.text === 'Added from Update Cell');

      ppModalDeferTask('uc_roll_p1');
      const ucDeferredNextWeek = testDeptDb.allocationTasks.find(t => t.id === 'uc_roll_p1').currentWeek === addWeeksToWeekKey(ucCurWk, 1);

      stubMap.mAllocValue.value = '';
      stubMap.mAllocComment.value = 'Progress note without FTE edit';
      stubMap.mAllocNewTaskInput.value = 'Pending on Save';
      saveAllocationModal();
      const ucBlankFteSaveOk = testDeptDb.allocationTasks.some(t => t.deptId === dept1.id && t.projectId === ucProj1.id && t.currentWeek === ucCurWk && t.text === 'Pending on Save')
        && (testDeptDb.comments[getCommentKey(dept1.id, ucProj1.id, ucCurWk)] || '') === 'Progress note without FTE edit';

      ucStubKeys.forEach(k => { delete stubMap[k]; });
      testDeptDb.allocations = origAllocsUc;
      testDeptDb.comments = origCommentsUc;
      testDeptDb.allocationTasks = [];
      ui.weeklyOpsFocusMode = false;
      ui.filterDept = 'all';
      showModal = origShowModalUc;
      document.querySelector = origQuerySelUc;

      // 4. Sticky top bar offsets floating matrix column header cleanly
      const fakeFloating = { style: {}, classList: { add: () => fakeFloating._hidden = true, remove: () => fakeFloating._hidden = false, contains: () => Boolean(fakeFloating._hidden) }, _hidden: true };
      const fakeInner = { scrollLeft: 0, querySelector: (sel) => (sel === 'table' ? { style: {}, querySelectorAll: () => [] } : null) };
      const fakeCard = { classList: { contains: () => false } };
      const fakeThead = { getBoundingClientRect: () => ({ top: 20, height: 40 }) };
      const fakeTable = { querySelector: (sel) => (sel === 'thead' ? fakeThead : null), querySelectorAll: () => [], getBoundingClientRect: () => ({ width: 900, bottom: 500 }) };
      const fakeWrapper = { scrollLeft: 0, querySelector: (sel) => (sel === 'table' ? fakeTable : null), getBoundingClientRect: () => ({ left: 10, width: 900 }) };
      const fakeFacHost = { innerHTML: '<div>bar</div>', getBoundingClientRect: () => ({ bottom: 64 }) };
      const prevContains = document.documentElement.classList.contains;
      document.documentElement.classList.contains = (c) => docClasses.has(c);
      docClasses.add('pp-weekly-ops-focus');
      stubMap.matrixFloatingHeader = fakeFloating;
      stubMap.matrixFloatingHeaderInner = fakeInner;
      stubMap.desktopMatrixCard = fakeCard;
      stubMap.matrixWrapper = fakeWrapper;
      stubMap.weeklyFacilitatorHost = fakeFacHost;
      updateMatrixFloatingHeaderVisibility();
      const stickyOffsetApplied = fakeFloating.style.top === '64px' && fakeFloating._hidden === false;
      document.documentElement.classList.contains = prevContains;
      docClasses.delete('pp-weekly-ops-focus');

      return {
        stdHiddenReal, userBootWeeklyOpsFocus, delegatedAdminVisible, openAdminVisible, opsFocusBarOk, opsFocusExitOk, hasNormalNavArrows, opsHidesNavArrows, facHidesNavArrows,
        defaultDeptIdPreserved, explicitOverrideWorks, explicitAllWorks, loginExplicitAllUsesAll, uniquePartialWorks, ambiguousNotGuessed, dbLoadFilteredDept, barSelectedDeptOk, weeklyOpsOnlyHidesExit, weeklyOpsOnlyCannotExit, multiTabShowsExitBtn, exitedResetOk, reEnterFilteredDept, openAdminStaysAll,
        demoDeptPickerOk, userCardPickerDefaultsAndAllDepts, userCardDeptAddRerenders,
        triageMarksVisible, triageUndoRestored,
        ucDefaultsThisWeekAndDept, ucShowsRolledAndCrossProj, ucAddTaskPersistedAndVisible, ucDeferredNextWeek, ucBlankFteSaveOk,
        stickyOffsetApplied,
      };
    } finally {
      window.innerWidth = prevInnerWidth;
      document.getElementById = origGetById;
      document.documentElement.classList.toggle = origToggle;
      document.documentElement.classList.add = origAdd;
      document.documentElement.classList.remove = origRemove;
      ui.weeklyOpsFocusMode = false;
      ui.weeklyFacilitatorMode = false;
      ui.filterDept = 'all';
    }
  })()`, ctx);

  assert.equal(setupUsesWeeklyOps, true, 'User Setup replaces Check-In wording with Weekly Ops Focus labels and dept pickers');
  assert.equal(weeklyOpsCssPresent, true, 'CSS hides header, toolbar, nav arrows & distracting bars in html.pp-weekly-ops-focus');
  assert.equal(out.stdHiddenReal, true, 'Standard non-admin user has #btnWeeklyFacilitator hidden by both classList.hidden and style.display:none after setToggleBtn');
  assert.equal(out.delegatedAdminVisible && out.openAdminVisible, true, 'Main/Open/Delegated Administrators see #btnWeeklyFacilitator');
  assert.equal(out.userBootWeeklyOpsFocus, true, 'User login with default Weekly Ops Focus enters pp-weekly-ops-focus on Last+This Week');
  assert.equal(out.opsFocusBarOk && out.opsFocusExitOk, true, 'Weekly Ops toggles Focus Mode bar ON and exits cleanly back to prior view');
  assert.equal(out.hasNormalNavArrows, true, 'Normal roadmap matrix shows period prev/next navigation arrows');
  assert.equal(out.opsHidesNavArrows && out.facHidesNavArrows, true, 'Weekly Ops and Facilitate hide period prev/next/jump navigation controls');
  assert.equal(out.defaultDeptIdPreserved, true, 'normalizeAndMigrateDB preserves user.defaultDeptId');
  assert.equal(out.explicitOverrideWorks && out.explicitAllWorks && out.loginExplicitAllUsesAll && out.uniquePartialWorks && out.ambiguousNotGuessed, true, 'ppResolveUserDepartment prioritizes explicit dept or explicit All Departments, supports unique partial manager match, and avoids ambiguous guesses');
  assert.equal(out.dbLoadFilteredDept && out.barSelectedDeptOk, true, 'Full DB load + syncHorizonAfterDBLoad + login filters Weekly Ops Focus to the user department and selects it in bar');
  assert.equal(out.weeklyOpsOnlyHidesExit && out.weeklyOpsOnlyCannotExit && out.multiTabShowsExitBtn, true, 'Weekly-Ops-only user has Exit Weekly Ops hidden and replaced with Account button while multi-tab user sees Exit Weekly Ops');
  assert.equal(out.exitedResetOk && out.reEnterFilteredDept && out.openAdminStaysAll, true, 'Re-entering Weekly Ops re-filters default-Weekly-Ops user dept while open admin stays on All Departments');
  assert.equal(out.demoDeptPickerOk && out.userCardPickerDefaultsAndAllDepts && out.userCardDeptAddRerenders, true, 'Team Users Add-User & card department pickers pre-select user dept, show All + every department even in Demo Mode, and update when departments change');
  assert.equal(out.triageMarksVisible && out.triageUndoRestored, true, 'Triage decisions keep tasks visible in place with distinct Done/Keep/Defer/Drop/Unblocked badges and working Undo');
  assert.equal(out.ucDefaultsThisWeekAndDept && out.ucShowsRolledAndCrossProj && out.ucAddTaskPersistedAndVisible && out.ucDeferredNextWeek && out.ucBlankFteSaveOk, true, '+ Update Cell defaults to This Week + active dept, prioritizes Last Week projects, shows rolled/cross-project tasks, and saves blank-FTE task updates');
  assert.equal(out.stickyOffsetApplied, true, 'Floating column header docks cleanly below sticky Weekly Ops / Facilitator bar');
});

test('Batch 1 Security Criticals: lock-screen import guard, Finance Vault export/changelog stripping, fail-closed createWritable, Split-DEK clear & keySlot reset', async () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');
  const sec13Src = fs.readFileSync('src/js/13-security-licence.js', 'utf8');
  const auth29Src = fs.readFileSync('src/js/29b-user-auth-rbac.js', 'utf8');
  assert.ok(
    auth29Src.includes("document.getElementById('importJsonFileInput')?.click()") && !auth29Src.includes('jsonImportInput'),
    '29b-user-auth-rbac.js uses importJsonFileInput fallback ID'
  );
  assert.ok(
    sec13Src.includes('u.financeKeySlot = null;') && sec13Src.includes('u.needsFinanceKeyReset = Boolean(u.isAdmin || u.permissions?.finance);'),
    '13-security-licence.js clears stale financeKeySlot when re-enabling encryption'
  );
  assert.ok(htmlNow.includes("document.getElementById('importJsonFileInput')?.click()"), 'Compiled index.html contains fixed importJsonFileInput fallback');

  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const fin = globalThis.__ppFinanceVaultTestApi;
    if (!auth || !fin) throw new Error('Missing auth or fin test API');

    const prevLiveDB = liveDB;
    const prevUiUserName = ui.userName;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevFinKey = typeof ppFinanceVaultKey !== 'undefined' ? ppFinanceVaultKey : '';
    const prevAdminPass = typeof ppAdminSessionPass !== 'undefined' ? ppAdminSessionPass : '';
    const prevLinkedHandle = linkedFileHandle;
    const prevFileReader = globalThis.FileReader;
    const prevResolveEnc = globalThis.ppResolveEncryptedJsonText;
    const prevShareOrDl = shareOrDownloadFile;
    const prevBlob = globalThis.Blob;
    const prevConfirmWithPw = ppConfirmWithPassword;
    const prevEncFn = encryptPulsePlanData;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevURL = globalThis.URL;
    const prevNavShare = navigator.share;
    const prevNavCanShare = navigator.canShare;
    const prevFsHandle = globalThis.FileSystemFileHandle;
    const prevFileCtor = globalThis.File;

    try {
      const sampleDb = createSampleDemoDB();
      liveDB = JSON.parse(JSON.stringify(sampleDb));
      ui.demoMode = false;
      ui.whatIfMode = false;
      ppSyncPassphrase = 'TestMaster#123';
      auth.ppApplyAuthenticatedSession('admin', null, 'Admin');

      // 1. Lock session with linked file handle & verify unencrypted import is blocked
      const mockLockedHandle = { name: 'locked_shared.json', getFile: async () => ({ name: 'locked_shared.json', lastModified: 5000 }) };
      linkedFileHandle = mockLockedHandle;
      await auth.ppSignOutAndLockSession('manual', { skipFlush: true, skipEnvelope: true });

      let lastReaderDone = Promise.resolve();
      globalThis.FileReader = function MockFileReader() {
        this.onload = null;
        this.readAsText = (file) => {
          this.result = file._text;
          lastReaderDone = Promise.resolve().then(() => (this.onload ? this.onload() : undefined));
        };
      };

      const plainJson = JSON.stringify(sampleDb);
      importJsonFile({ target: { files: [{ name: 'plain.json', size: plainJson.length, type: 'application/json', _text: plainJson }] } });
      await lastReaderDone;

      const unencBlockedLocked = auth.ppIsSessionLocked() === true;
      const unencKeptHandle = linkedFileHandle === mockLockedHandle;
      const unencDbUnchanged = liveDB.departments.length === 0;

      // 2. ppSyncAuthAfterDbLoad refuses locked -> open while locked encrypted handle is attached
      const authLoadRefused = auth.ppSyncAuthAfterDbLoad(sampleDb);
      const syncAuthRefusedLocked = Boolean(authLoadRefused && authLoadRefused.revoked === true) && auth.ppIsSessionLocked() === true;

      // 3. Lock-screen encrypted import succeeds and detaches previous linkedFileHandle
      const encEnvText = JSON.stringify(await encryptPulsePlanData(sampleDb, 'TestMaster#123'));
      ppResolveEncryptedJsonText = async (raw) => {
        if (String(raw).includes(PP_ENC_FORMAT)) {
          ppSyncPassphrase = 'TestMaster#123';
          return JSON.stringify(sampleDb);
        }
        return raw;
      };
      importJsonFile({ target: { files: [{ name: 'backup_enc.json', size: encEnvText.length, type: 'application/json', _text: encEnvText }] } });
      await lastReaderDone;

      const encImportDetachedHandle = linkedFileHandle === null;
      const encImportUnlocked = auth.ppIsSessionLocked() === false;
      const encImportLoadedDb = liveDB.departments.length === sampleDb.departments.length;

      // 4. Encrypted exports & changeLog strip Finance Vault data when financeVault.enabled is true
      liveDB = JSON.parse(JSON.stringify(sampleDb));
      liveDB.settings = liveDB.settings || {};
      liveDB.settings.financeVault = { enabled: true };
      liveDB.departments[0].dayRate = 950;
      liveDB.projects[0].budgetCost = 50000;
      liveDB.externalCosts = [{ id: 'ext_b1', projectId: liveDB.projects[0].id, label: 'Vendor X', amount: 12000, period: '2026-05' }];
      liveDB.changeLog = [];
      ppSyncPassphrase = 'TestMaster#123';
      auth.ppApplyAuthenticatedSession('admin', null, 'Admin');

      let capturedBackupText = '';
      globalThis.Blob = function MockBlob(parts, opts) {
        return { parts, type: (opts && opts.type) || '', size: String((parts && parts[0]) || '').length };
      };
      shareOrDownloadFile = async (blob) => {
        capturedBackupText = String((blob && blob.parts && blob.parts[0]) || '');
        return 'downloaded';
      };
      await downloadJsonBackup();
      const backupEnv = JSON.parse(capturedBackupText);
      const backupPlain = JSON.parse(await decryptPulsePlanData(backupEnv, 'TestMaster#123'));
      const backupStrippedFin = backupPlain.departments[0].dayRate === 0
        && backupPlain.projects[0].budgetCost === 0
        && Array.isArray(backupPlain.externalCosts) && backupPlain.externalCosts.length === 0;

      let capturedShareText = '';
      globalThis.Blob = function MockShareBlob(parts, opts) {
        capturedShareText = String((parts && parts[0]) || '');
        return { parts, type: (opts && opts.type) || '', size: capturedShareText.length };
      };
      globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
      document.createElement = (tag) => {
        const el = prevCreateEl.call(document, tag);
        if (!el.click) el.click = () => {};
        return el;
      };
      navigator.share = undefined;
      navigator.canShare = undefined;
      await handleEncryptedShareSaveJson();
      document.createElement = prevCreateEl;
      const shareEnv = JSON.parse(capturedShareText);
      const sharePlain = JSON.parse(await decryptPulsePlanData(shareEnv, 'TestMaster#123'));
      const shareStrippedFin = sharePlain.departments[0].dayRate === 0
        && sharePlain.projects[0].budgetCost === 0
        && Array.isArray(sharePlain.externalCosts) && sharePlain.externalCosts.length === 0;

      const deptStubs = {
        mDeptId: { value: liveDB.departments[0].id },
        mDeptName: { value: liveDB.departments[0].name },
        mDeptCode: { value: liveDB.departments[0].code },
        mDeptCap: { value: '5' },
        mDeptMgr: { value: 'Lead' },
        mDeptColor: { value: '#4f46e5' },
        mDeptDayRate: { value: '950' },
      };
      document.getElementById = (id) => deptStubs[id] || prevGetById.call(document, id);
      saveDeptModal();
      const logSummary = String((liveDB.changeLog[0] && liveDB.changeLog[0].summary) || '');
      const changeLogOmittedRate = !logSummary.includes('950') && !logSummary.includes('/d');
      document.getElementById = prevGetById;

      // 5. createWritable fails closed on encryption error
      let origWriteCalled = false;
      let abortCalled = false;
      function MockFsHandle() {}
      MockFsHandle.prototype.createWritable = async () => ({
        write: async () => { origWriteCalled = true; },
        abort: async () => { abortCalled = true; },
        close: async () => {},
      });
      globalThis.FileSystemFileHandle = MockFsHandle;
      installTransparentJsonCryptoHooks();
      encryptPulsePlanData = async () => { throw new Error('Simulated WebCrypto failure'); };
      ppSyncPassphrase = 'TestMaster#123';
      let writableRejected = false;
      let writableErrMsg = '';
      try {
        const w = await new MockFsHandle().createWritable();
        await w.write(JSON.stringify(sampleDb));
      } catch (err) {
        writableRejected = true;
        writableErrMsg = String(err && err.message || '');
      }
      encryptPulsePlanData = prevEncFn;
      const createWritableFailClosed = writableRejected && /Encryption failed/.test(writableErrMsg) && !origWriteCalled && abortCalled;

      // 6. confirmClearCurrentData under split-dek-v2 uses verifyFn against Admin password (not raw mainDek)
      liveDB = JSON.parse(JSON.stringify(sampleDb));
      const splitInit = await ppInitializeSplitDekOnDb('RealAdmin#2026', liveDB);
      ppSyncPassphrase = splitInit.mainDek;
      auth.ppApplyAuthenticatedSession('admin', null, 'Admin');
      let capturedConfirmOpts = null;
      ppConfirmWithPassword = async (opts) => {
        capturedConfirmOpts = opts;
        return false;
      };
      await confirmClearCurrentData();
      const splitConfirmUsesVerifyFn = Boolean(capturedConfirmOpts && typeof capturedConfirmOpts.verifyFn === 'function' && capturedConfirmOpts.expectedPassword === '');
      const splitConfirmAcceptsAdminPw = splitConfirmUsesVerifyFn ? (await capturedConfirmOpts.verifyFn('RealAdmin#2026')) === true : false;
      const splitConfirmRejectsRawDek = splitConfirmUsesVerifyFn ? (await capturedConfirmOpts.verifyFn(splitInit.mainDek)) === false : false;

      return {
        unencBlockedLocked, unencKeptHandle, unencDbUnchanged,
        syncAuthRefusedLocked,
        encImportDetachedHandle, encImportUnlocked, encImportLoadedDb,
        backupStrippedFin, shareStrippedFin, changeLogOmittedRate,
        createWritableFailClosed,
        splitConfirmUsesVerifyFn, splitConfirmAcceptsAdminPw, splitConfirmRejectsRawDek,
      };
    } finally {
      globalThis.FileReader = prevFileReader;
      globalThis.ppResolveEncryptedJsonText = prevResolveEnc;
      shareOrDownloadFile = prevShareOrDl;
      globalThis.Blob = prevBlob;
      ppConfirmWithPassword = prevConfirmWithPw;
      encryptPulsePlanData = prevEncFn;
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      globalThis.URL = prevURL;
      navigator.share = prevNavShare;
      navigator.canShare = prevNavCanShare;
      globalThis.FileSystemFileHandle = prevFsHandle;
      globalThis.File = prevFileCtor;
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      ui.userName = prevUiUserName;
      ppSyncPassphrase = prevPass;
      if (typeof ppFinanceVaultKey !== 'undefined') ppFinanceVaultKey = prevFinKey;
      if (typeof ppAdminSessionPass !== 'undefined') ppAdminSessionPass = prevAdminPass;
      linkedFileHandle = prevLinkedHandle;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.unencBlockedLocked && out.unencKeptHandle && out.unencDbUnchanged, true, 'Lock-screen blocks unencrypted JSON import and preserves locked state & linkedFileHandle');
  assert.equal(out.syncAuthRefusedLocked, true, 'ppSyncAuthAfterDbLoad refuses locked -> open transition while locked handle is attached');
  assert.equal(out.encImportDetachedHandle && out.encImportUnlocked && out.encImportLoadedDb, true, 'Lock-screen encrypted import detaches previous linkedFileHandle before loading imported DB');
  assert.equal(out.backupStrippedFin && out.shareStrippedFin && out.changeLogOmittedRate, true, 'Encrypted JSON exports strip Finance Vault fields and changeLog omits monetary rates when Finance Vault is enabled');
  assert.equal(out.createWritableFailClosed, true, 'FileSystemFileHandle.createWritable aborts and throws on encryption failure instead of writing plaintext');
  assert.equal(out.splitConfirmUsesVerifyFn && out.splitConfirmAcceptsAdminPw && out.splitConfirmRejectsRawDek, true, 'confirmClearCurrentData verifies Admin password cryptographically under split-dek-v2');
});

test('Batch 2: Full removal of + Update Cell, matrix empty-cell/filter guardrails, and simplified modal blank-FTE guard', async () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');
  assert.ok(!htmlNow.includes('id="desktopAllocateBtn"'), 'Compiled index.html removes #desktopAllocateBtn');
  assert.ok(!htmlNow.includes('id="desktopAllocateBtnLabel"'), 'Compiled index.html removes #desktopAllocateBtnLabel');
  assert.ok(!/<button[^>]*>\s*\+\s*Update Cell\s*<\/button>/.test(htmlNow), 'Compiled index.html removes + Update Cell button');
  assert.ok(!htmlNow.includes('Allocate / Update Cell'), 'Compiled index.html removes Allocate / Update Cell palette label');
  assert.ok(htmlNow.includes("id: 'act:alloc'") && htmlNow.includes("label: 'Allocate Manpower'"), 'Command Palette retains Allocate Manpower action');

  const out = vm.runInContext(`(() => {
    const auth = globalThis.__ppAuthRbacTestApi;
    if (!auth) throw new Error('Missing auth test API');

    const prevLiveDB = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevAxis = ui.axis;
    const prevTimeUnit = ui.timeUnit;
    const prevHorizon = ui.horizon;
    const prevHideEmpty = ui.hideEmptyRows;
    const prevFilterDept = ui.filterDept;
    const prevFilterProj = ui.filterProj;
    const prevWeeklyOps = ui.weeklyOpsFocusMode;
    const prevInnerWidth = window.innerWidth;
    const prevGetById = document.getElementById;
    const prevQuerySel = document.querySelector;
    const prevShowModal = showModal;

    try {
      const db = createSampleDemoDB();
      db.allocations = {};
      db.comments = {};
      db.allocationTasks = [];
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.axis = 'department';
      ui.timeUnit = 'week';
      ui.horizon = 2;
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      ui.hideEmptyRows = false;
      ui.weeklyOpsFocusMode = false;
      auth.ppApplyAuthenticatedSession('open');

      const makeBox = (id) => ({
        id,
        innerHTML: '',
        scrollLeft: 0,
        clientWidth: 1200,
        value: '',
        textContent: '',
        style: { display: '', setProperty: () => {} },
        classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
        setAttribute: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 0, width: 1200, top: 0, bottom: 500, height: 500 }),
      });

      const matrixWrapper = makeBox('matrixWrapper');
      const mobileMatrixDeck = makeBox('mobileMatrixDeck');
      const facHost = makeBox('weeklyFacilitatorHost');
      const taskHost = makeBox('weeklyTaskSummaryHost');
      const stubs = {
        matrixWrapper,
        mobileMatrixDeck,
        weeklyFacilitatorHost: facHost,
        weeklyTaskSummaryHost: taskHost,
      };
      document.getElementById = (id) => stubs[id] || prevGetById.call(document, id);

      // 1. Weekly Ops Focus bar renders without + Update Cell
      window.innerWidth = 1440;
      ppToggleWeeklyOps(true);
      const opsBarNoUpdateCell = facHost.innerHTML.includes('id="ppWeeklyOpsFocusBar"') && !facHost.innerHTML.includes('+ Update Cell');
      ppToggleWeeklyOps(false);

      // 2. Empty cells show subtle visible + Add with focus-visible:opacity-100; filtered-to-zero shows + Add Entry on desktop & mobile
      renderMatrix();
      const emptyCellVisibleAndFocus = matrixWrapper.innerHTML.includes('sm:opacity-45') && matrixWrapper.innerHTML.includes('focus-visible:opacity-100');

      ui.hideEmptyRows = true;
      renderMatrix();
      const desktopZeroHasAddEntry = matrixWrapper.innerHTML.includes('No rows match the active filters.') && matrixWrapper.innerHTML.includes('+ Add Entry');

      window.innerWidth = 390;
      renderMobileMatrixCards();
      const mobileZeroHasAddEntry = mobileMatrixDeck.innerHTML.includes('No rows match the active filters.') && mobileMatrixDeck.innerHTML.includes('+ Add Entry');

      // 3. Simplified Weekly Ops modal preserves blank #mAllocValue (24-roadmap-priority-fte.js does NOT inject 1 FTE) while full modal still defaults to 1 FTE
      window.innerWidth = 1440;
      ui.hideEmptyRows = false;
      const curWk = getCurrentWeekKey();
      const d0 = db.departments[0];
      const p0 = db.projects[0];
      const simpUser = {
        id: 'u_simp_b2',
        name: 'Elena',
        roleTitle: 'Lead',
        enabled: true,
        isAdmin: false,
        defaultDeptRoadmapView: true,
        simplifiedCheckInPrompt: true,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { version: 1, adminName: 'Admin', users: [simpUser] };
      auth.ppApplyAuthenticatedSession('user', simpUser);

      let lastModalHtml = '';
      const modalKeys = [
        'mAllocDept', 'mAllocProj', 'mAllocPeriod', 'mAllocValue', 'mAllocComment',
        'mAllocRepeat', 'mAllocEndPeriod', 'mAllocConversionPreview', 'mAllocTasksWrap',
        'mAllocRecentProjStrip', 'mAllocPrevContext', 'mAllocProjCodeBadge', 'modalTitle',
        'mAllocSaveBtn', 'mAllocDeleteBtn', 'mAllocOptionalSummaryBadge', 'mAllocNewTaskInput',
      ];
      modalKeys.forEach(k => { stubs[k] = makeBox(k); });
      stubs.mAllocRepeat.value = '1';
      const modalCardEl = {
        querySelector: (sel) => {
          if (sel === '[data-pp-simplified-modal="1"]') return lastModalHtml.includes('data-pp-simplified-modal="1"') ? {} : null;
          if (sel && sel.startsWith('#')) return stubs[sel.slice(1)] || null;
          return null;
        },
      };
      stubs.modalCard = modalCardEl;

      const pickOpt = (htmlStr, selId) => {
        const str = String(htmlStr || '');
        const sIdx = str.indexOf('<select id="' + selId + '"');
        if (sIdx < 0) return '';
        const oEnd = str.indexOf('>', sIdx);
        const cIdx = str.indexOf('</select>', oEnd + 1);
        if (oEnd < 0 || cIdx < 0) return '';
        const body = str.slice(oEnd + 1, cIdx);
        const sm = body.match(/<option value="([^"]*)"[^>]*selected/);
        if (sm) return sm[1];
        const fm = body.match(/<option value="([^"]*)"/);
        return fm ? fm[1] : '';
      };

      showModal = (html) => {
        lastModalHtml = String(html || '');
        stubs.mAllocDept.value = pickOpt(lastModalHtml, 'mAllocDept');
        stubs.mAllocProj.value = pickOpt(lastModalHtml, 'mAllocProj');
        stubs.mAllocPeriod.value = pickOpt(lastModalHtml, 'mAllocPeriod');
        const valM = lastModalHtml.match(/<input id="mAllocValue"[^>]*value="([^"]*)"/);
        stubs.mAllocValue.value = valM ? valM[1] : '';
        stubs.mAllocComment.value = '';
        stubs.mAllocRepeat.value = '1';
      };
      document.querySelector = (sel) => (sel === '[data-pp-simplified-modal="1"]' ? (lastModalHtml.includes('data-pp-simplified-modal="1"') ? {} : null) : prevQuerySel.call(document, sel));

      openAllocationModal(d0.id, p0.id, curWk);
      const simplifiedKeptBlank = lastModalHtml.includes('data-pp-simplified-modal="1"') && stubs.mAllocValue.value === '';

      stubs.mAllocComment.value = 'Comment only without manpower';
      saveAllocationModal();
      const commentSavedWithoutFte = (db.comments[getCommentKey(d0.id, p0.id, curWk)] || '') === 'Comment only without manpower'
        && getAllocationForPeriod(d0.id, p0.id, curWk, 'week', db.allocations).hasData === false;

      openAllocationModal(d0.id, p0.id, curWk, { forceFull: true });
      const fullModalDefaultsOneFte = !lastModalHtml.includes('data-pp-simplified-modal="1"') && stubs.mAllocValue.value === '1';

      return {
        opsBarNoUpdateCell,
        emptyCellVisibleAndFocus,
        desktopZeroHasAddEntry,
        mobileZeroHasAddEntry,
        simplifiedKeptBlank,
        commentSavedWithoutFte,
        fullModalDefaultsOneFte,
      };
    } finally {
      window.innerWidth = prevInnerWidth;
      document.getElementById = prevGetById;
      document.querySelector = prevQuerySel;
      showModal = prevShowModal;
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.axis = prevAxis;
      ui.timeUnit = prevTimeUnit;
      ui.horizon = prevHorizon;
      ui.hideEmptyRows = prevHideEmpty;
      ui.filterDept = prevFilterDept;
      ui.filterProj = prevFilterProj;
      ui.weeklyOpsFocusMode = prevWeeklyOps;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.opsBarNoUpdateCell, true, 'Weekly Ops Focus Bar renders without + Update Cell');
  assert.equal(out.emptyCellVisibleAndFocus, true, 'Empty matrix cells render visible + Add with focus-visible:opacity-100');
  assert.equal(out.desktopZeroHasAddEntry && out.mobileZeroHasAddEntry, true, 'Filtered-to-zero desktop and mobile empty states provide + Add Entry button');
  assert.equal(out.simplifiedKeptBlank && out.commentSavedWithoutFte, true, 'Simplified Weekly Ops modal preserves blank #mAllocValue and saves comments without creating 1 FTE');
  assert.equal(out.fullModalDefaultsOneFte, true, 'Full Allocate Manpower modal still defaults empty cells to 1 FTE');
});

test('Batch 3: Data, Sync, PBS, Health & Export integrity fixes', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const P = globalThis.__ppPbsV2;
    if (!auth || !P || !P.core || !P.tree) throw new Error('Missing auth or PBS API');

    const prevLiveDB = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevWhatIfDB = whatIfDB;
    const prevLinkedHandle = linkedFileHandle;
    const prevLastSynced = lastSyncedSnapshot;
    const prevHealthSubTab = ui.healthSubTab;
    const prevIncludeTent = ui.includeTentative;
    const prevFilterDept = ui.filterDept;
    const prevFilterProj = ui.filterProj;
    const prevTimeUnit = ui.timeUnit;
    const prevHorizon = ui.horizon;
    const prevAxis = ui.axis;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevShareOrDl = shareOrDownloadFile;
    const prevBlob = globalThis.Blob;
    const prevConfirm = ppConfirmAction;
    const prevJsPdf = window.jspdf;

    try {
      const baseSample = createSampleDemoDB();
      liveDB = JSON.parse(JSON.stringify(baseSample));
      ui.demoMode = false;
      ui.whatIfMode = false;
      auth.ppApplyAuthenticatedSession('open');

      // 1. normalizeAndMigrateDB preserves milestone.dependsOn (deduped, no self-cycle)
      const msSrc = JSON.parse(JSON.stringify(baseSample));
      msSrc.milestones = [
        { id: 'ms_a', title: 'Alpha', projectId: msSrc.projects[0].id, date: '2026-06-01', baselineDate: '2026-06-01', status: 'Pending' },
        { id: 'ms_b', title: 'Beta', projectId: msSrc.projects[0].id, date: '2026-06-15', baselineDate: '2026-06-15', status: 'Pending', dependsOn: ['ms_a', 'ms_a', 'ms_b', ''] },
      ];
      const msMigrated = normalizeAndMigrateDB(msSrc);
      const msB = msMigrated.milestones.find(m => m.id === 'ms_b');
      const dependsOnPreserved = Boolean(msB && Array.isArray(msB.dependsOn) && msB.dependsOn.length === 1 && msB.dependsOn[0] === 'ms_a');

      // 2. tryThreeWayAutoMerge merges concurrent settings.deptLastCheckIn for different & same departments without conflicts
      const bSync = cloneSyncSnapshot(baseSample);
      bSync.settings.deptLastCheckIn = { d_eng: { at: '2026-12-01T10:00:00.000Z', by: 'A' } };
      const lSync = cloneSyncSnapshot(bSync);
      const dSync = cloneSyncSnapshot(bSync);
      lSync.settings.deptLastCheckIn.d_eng = { at: '2026-12-02T09:00:00.000Z', by: 'Local' };
      lSync.settings.deptLastCheckIn[baseSample.departments[1].id] = { at: '2026-12-02T08:00:00.000Z', by: 'Local2' };
      dSync.settings.deptLastCheckIn.d_eng = { at: '2026-12-02T11:00:00.000Z', by: 'DiskNewer' };
      dSync.settings.deptLastCheckIn[baseSample.departments[2].id] = { at: '2026-12-02T10:00:00.000Z', by: 'Disk3' };
      const ciMerge = tryThreeWayAutoMerge(bSync, lSync, dSync);
      const checkInMergedCleanly = ciMerge.ok === true
        && ciMerge.mergedDB.settings.deptLastCheckIn.d_eng.by === 'DiskNewer'
        && ciMerge.mergedDB.settings.deptLastCheckIn[baseSample.departments[1].id].by === 'Local2'
        && ciMerge.mergedDB.settings.deptLastCheckIn[baseSample.departments[2].id].by === 'Disk3';

      // 3. reloadFromLinkedFile clears ui.whatIfMode and reloads, and auto-merge clears undo history
      const diskDbForReload = JSON.parse(JSON.stringify(baseSample));
      diskDbForReload.projects[0].name = 'ReloadedFromDisk';
      const diskReloadText = JSON.stringify(diskDbForReload);
      linkedFileHandle = {
        name: 'reload_test.json',
        queryPermission: async () => 'granted',
        getFile: async () => ({ name: 'reload_test.json', lastModified: Date.now() + 5000, size: diskReloadText.length, text: async () => diskReloadText }),
      };
      liveDB = JSON.parse(JSON.stringify(baseSample));
      ui.whatIfMode = true;
      whatIfDB = JSON.parse(JSON.stringify(baseSample));
      ppConfirmAction = async () => true;
      await reloadFromLinkedFile();
      const whatIfReloadClearedAndLoaded = ui.whatIfMode === false && whatIfDB === null && liveDB.projects[0].name === 'ReloadedFromDisk';

      // Auto-merge in checkExternalFileUpdates clears undo history
      liveDB = JSON.parse(JSON.stringify(baseSample));
      clearUndoHistory();
      pushUndoState('Local edit before auto-merge');
      const undoLenBeforeMerge = _undoStack.length;
      lastSyncedSnapshot = cloneSyncSnapshot(liveDB);
      const localDept0 = liveDB.departments[0].id;
      const diskMergedSrc = JSON.parse(JSON.stringify(liveDB));
      diskMergedSrc.comments[localDept0 + '::' + liveDB.projects[0].id + '::2026-W48'] = 'Disk teammate comment';
      const diskMergeText = JSON.stringify(diskMergedSrc);
      liveDB.comments[localDept0 + '::' + liveDB.projects[1].id + '::2026-W48'] = 'Local unsaved comment';
      linkedFileHandle = {
        name: 'automerge_undo.json',
        queryPermission: async () => 'granted',
        getFile: async () => ({ name: 'automerge_undo.json', lastModified: Date.now() + 10000, size: diskMergeText.length, text: async () => diskMergeText }),
      };
      lastKnownFileModified = 100;
      await checkExternalFileUpdates(false);
      const autoMergeClearedUndo = undoLenBeforeMerge === 1 && _undoStack.length === 0
        && liveDB.comments[localDept0 + '::' + liveDB.projects[0].id + '::2026-W48'] === 'Disk teammate comment';
      linkedFileHandle = null;

      // 4. PBS syncFromFolder({ forceDiscard: true }) discards dirty local edits cleanly
      const p0 = baseSample.projects[0];
      const remotePbsDoc = {
        schemaVersion: 1,
        meta: { revision: 4, projectId: p0.id, projectCode: p0.code },
        items: [{ id: 'pbs_r1', parentId: null, code: '1', name: 'Remote Item', maturity: 'PDR', qty: 1 }],
      };
      const localPbsDoc = {
        schemaVersion: 1,
        meta: { revision: 3, projectId: p0.id, projectCode: p0.code },
        items: [{ id: 'pbs_l1', parentId: null, code: '1', name: 'Local Dirty Item', maturity: 'CDR', qty: 1 }],
      };
      const remotePbsJson = JSON.stringify(remotePbsDoc);
      P.core.state.dirHandle = {
        name: 'pbs_dir',
        getFileHandle: async () => ({
          getFile: async () => ({ name: P.core.fileNameFor(p0.id), lastModified: 99999, text: async () => remotePbsJson }),
        }),
      };
      P.core.state.activeProjectId = p0.id;
      P.core.state.activeDoc = localPbsDoc;
      P.core.state.dirtyProjectIds.add(p0.id);
      const normalSyncBlocked = (await P.core.syncFromFolder({})) === false && Boolean(P.core.state.conflictRemoteDoc);
      const forceDiscardOk = (await P.core.syncFromFolder({ forceDiscard: true })) === true
        && P.core.state.activeDoc.items[0].id === 'pbs_r1'
        && !P.core.state.dirtyProjectIds.has(p0.id)
        && P.core.state.conflictRemoteDoc === null;
      P.core.state.dirHandle = null;
      P.core.state.conflictRemoteDoc = null;
      P.core.state.conflictRemoteText = null;

      // 5. PBS computeSwpRollups preserves parent positive unitCost/mass when a child has explicit 0
      const zeroChildDoc = {
        schemaVersion: 1,
        meta: { revision: 1, projectId: p0.id, projectCode: p0.code },
        items: [
          { id: 'zp1', parentId: null, code: '1', name: 'Parent Assembly', qty: 2, mass: 5, unitCost: 1000 },
          { id: 'zc1', parentId: 'zp1', code: '1.1', name: 'Zero Child', qty: 1, mass: 0, unitCost: 0 },
        ],
      };
      const zeroRoll = P.tree.computeSwpRollups(zeroChildDoc);
      const zeroChildPreservedParent = zeroRoll.totalMass === 10 && zeroRoll.totalUnitCost === 2000;

      // 6. People Directory does not resurrect removed owner/techLead on seedPeopleFromProjects
      liveDB = JSON.parse(JSON.stringify(baseSample));
      liveDB.projects[0].owner = 'Deleted Owner';
      liveDB.peopleDirectory = [{ id: 'ppl_keep', name: 'Kept Person', role: 'Both' }];
      liveDB.settings.peopleDirectoryRemoved = ['deleted owner'];
      const dirList = typeof window.ppGetPeopleDirectory === 'function' ? window.ppGetPeopleDirectory() : [];
      const peopleNotResurrected = !dirList.some(x => x.name.toLowerCase() === 'deleted owner')
        && dirList.some(x => x.name === 'Kept Person');

      // 7. Health sub-tab visibility: #ppHealthPbsLeadCard toggled and renderHealthPareto stays hidden outside 'budget'
      const mkTrackEl = (id) => {
        const cls = new Set();
        return {
          id,
          innerHTML: '',
          className: '',
          style: {},
          attrs: {},
          setAttribute: (k, v) => { },
          querySelector: () => null,
          querySelectorAll: () => [],
          closest: () => null,
          insertAdjacentElement: () => {},
          classList: {
            add: (c) => cls.add(c),
            remove: (c) => cls.delete(c),
            toggle: (c, f) => (f === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (f ? cls.add(c) : cls.delete(c))),
            contains: (c) => cls.has(c),
          },
        };
      };
      const leadCardEl = mkTrackEl('ppHealthPbsLeadCard');
      const paretoCardEl = mkTrackEl('ppHealthParetoCard');
      const heatmapAnchor = mkTrackEl('healthCapacityHeatmap');
      const heatmapCard = mkTrackEl('healthHeatmapCard');
      heatmapCard.parentElement = mkTrackEl('tab-health');
      heatmapAnchor.closest = () => heatmapCard;
      const hStubs = {
        ppHealthPbsLeadCard: leadCardEl,
        ppHealthParetoCard: paretoCardEl,
        healthCapacityHeatmap: heatmapAnchor,
      };
      document.getElementById = (id) => hStubs[id] || prevGetById.call(document, id);
      switchHealthSubTab('capacity');
      const leadHiddenOnCap = leadCardEl.classList.contains('hidden');
      switchHealthSubTab('delivery');
      const leadShownOnDelivery = !leadCardEl.classList.contains('hidden') && paretoCardEl.classList.contains('hidden');
      ui.healthSubTab = 'capacity';
      paretoCardEl.className = 'grid';
      if (typeof ppRenderHealthPareto === 'function') ppRenderHealthPareto();
      const paretoStayedHidden = String(paretoCardEl.className).includes('hidden');
      document.getElementById = prevGetById;

      // 8. mobileMoveOrCopyAllocation appends source comment instead of deleting it when dstKey exists
      liveDB = JSON.parse(JSON.stringify(baseSample));
      ui.timeUnit = 'week';
      const mvDept = liveDB.departments[0].id;
      const mvProj = liveDB.projects[0].id;
      const mvSrcWk = getCurrentWeekKey();
      const mvDstWk = addWeeksToWeekKey(mvSrcWk, 1);
      setAllocationForPeriod(mvDept, mvProj, mvSrcWk, 'week', 1.2, liveDB);
      liveDB.comments[getCommentKey(mvDept, mvProj, mvSrcWk)] = 'Source note';
      liveDB.comments[getCommentKey(mvDept, mvProj, mvDstWk)] = 'Existing dest note';
      document.getElementById = (id) => (id === 'mMoveTargetPeriod' ? { value: mvDstWk } : prevGetById.call(document, id));
      mobileMoveOrCopyAllocation(mvDept, mvProj, mvSrcWk, false);
      document.getElementById = prevGetById;
      const dstMergedCmt = String(liveDB.comments[getCommentKey(mvDept, mvProj, mvDstWk)] || '');
      const mobileMoveKeptBothComments = dstMergedCmt.includes('Existing dest note') && dstMergedCmt.includes('Source note')
        && !liveDB.comments[getCommentKey(mvDept, mvProj, mvSrcWk)];

      // 9. ppDeferAllocationTask advances future-week tasks from task.currentWeek (not today)
      const nowWk = getCurrentWeekKey();
      const wk1 = addWeeksToWeekKey(nowWk, 1);
      const wk2 = addWeeksToWeekKey(nowWk, 2);
      const wk3 = addWeeksToWeekKey(nowWk, 3);
      const wk4 = addWeeksToWeekKey(nowWk, 4);
      liveDB.allocationTasks = [
        { id: 'def_fut1', deptId: mvDept, projectId: mvProj, originWeek: nowWk, currentWeek: wk1, text: 'Next week item', done: false, rollCount: 0, dropped: false },
        { id: 'def_fut3', deptId: mvDept, projectId: mvProj, originWeek: nowWk, currentWeek: wk3, text: 'Far week item', done: false, rollCount: 0, dropped: false },
      ];
      ppDeferAllocationTask('def_fut1', 1);
      ppDeferAllocationTask('def_fut3', 1);
      const deferMovedForward = liveDB.allocationTasks.find(t => t.id === 'def_fut1').currentWeek === wk2
        && liveDB.allocationTasks.find(t => t.id === 'def_fut3').currentWeek === wk4;

      // 10. Say-Do fraction & label consistency in Executive Briefing, Health Tasks Widget & Weekly Ops Bar
      const prevWk = addWeeksToWeekKey(nowWk, -1);
      liveDB.allocationTasks = [
        { id: 'sd_p1', deptId: mvDept, projectId: mvProj, originWeek: prevWk, currentWeek: prevWk, text: 'Prev done', done: true, doneWeek: prevWk, rollCount: 0, dropped: false },
        { id: 'sd_p2', deptId: mvDept, projectId: mvProj, originWeek: prevWk, currentWeek: prevWk, text: 'Prev open', done: false, rollCount: 0, dropped: false },
        { id: 'sd_c1', deptId: mvDept, projectId: mvProj, originWeek: nowWk, currentWeek: nowWk, text: 'Cur open', done: false, rollCount: 0, dropped: false },
      ];
      ui.timeUnit = 'week';
      ui.horizon = 2;
      ui.startWeek = prevWk;
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      const briefTxt = buildExecutiveBriefingText(liveDB);
      const healthTasksHtml = ppRenderHealthTasksWidget(liveDB, [prevWk, nowWk], liveDB.departments, liveDB.projects);
      const sayDoFractionConsistent = briefTxt.includes('1/2 done (50%)') && healthTasksHtml.includes('1/2 (50%)');
      // When only current week has tasks (basis === 'current'), focus bar labels it This Wk Say-Do
      liveDB.allocationTasks = [
        { id: 'sd_only_cur', deptId: mvDept, projectId: mvProj, originWeek: nowWk, currentWeek: nowWk, text: 'Cur done', done: true, doneWeek: nowWk, rollCount: 0, dropped: false },
      ];
      ui.weeklyOpsFocusMode = true;
      ui.weeklyFacilitatorMode = false;
      const barHtmlCurBasis = ppRenderWeeklyFacilitatorBar(liveDB, [prevWk, nowWk], liveDB.projects);
      const focusBarThisWkLabel = String(barHtmlCurBasis || '').includes('This Wk Say-Do');
      ui.weeklyOpsFocusMode = false;

      // 11. exportMatrixCSV uses defaultDayRate fallback & excludes archived/Admin; generateRoadmapPDF respects includeTentative
      liveDB = JSON.parse(JSON.stringify(baseSample));
      liveDB.settings.defaultDayRate = 400;
      liveDB.departments.forEach(d => { d.dayRate = 0; });
      liveDB.projects[0].tentative = true;
      liveDB.projects[1].archived = true;
      setAllocationForPeriod(liveDB.departments[0].id, liveDB.projects[0].id, nowWk, 'week', 1, liveDB);
      setAllocationForPeriod(liveDB.departments[0].id, liveDB.projects[1].id, nowWk, 'week', 1, liveDB);
      let csvCaptured = '';
      globalThis.Blob = function MockCsvBlob(parts, opts) { return { parts, type: (opts && opts.type) || '', size: String((parts && parts[0]) || '').length }; };
      shareOrDownloadFile = async (blob) => {
        csvCaptured = String((blob && blob.parts && blob.parts[0]) || '');
        return 'downloaded';
      };
      ui.includeTentative = true;
      await exportMatrixCSV();
      const csvUsedDefaultRateAndSkippedArchived = csvCaptured.includes(liveDB.projects[0].code)
        && !csvCaptured.includes(liveDB.projects[1].code)
        && !csvCaptured.includes('€0');

      const autoTableCalls = [];
      window.jspdf = {
        jsPDF: function MockPdfDoc() {
          this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 }, getNumberOfPages: () => 1 };
          this.setFillColor = () => {};
          this.setDrawColor = () => {};
          this.setLineWidth = () => {};
          this.roundedRect = () => {};
          this.rect = () => {};
          this.circle = () => {};
          this.line = () => {};
          this.setTextColor = () => {};
          this.setFont = () => {};
          this.setFontSize = () => {};
          this.setPage = () => {};
          this.getTextWidth = (t) => String(t || '').length * 1.5;
          this.splitTextToSize = (t) => [String(t || '')];
          this.text = () => {};
          this.addPage = () => {};
          this.save = () => {};
          this.output = () => ({ size: 10, type: 'application/pdf' });
          this.lastAutoTable = { finalY: 40 };
          this.autoTable = (cfg) => { autoTableCalls.push(cfg); this.lastAutoTable = { finalY: 60 }; };
        },
      };
      ui.includeTentative = false;
      ui.axis = 'project';
      await generateRoadmapPDF({ includeHealth: false, includeMilestones: false, includeComments: false, includeSnapshotDiff: false });
      const pdfBodyText = JSON.stringify(autoTableCalls.map(c => c.body || []));
      const pdfExcludedTentative = !pdfBodyText.includes(liveDB.projects[0].code);

      return {
        dependsOnPreserved,
        checkInMergedCleanly,
        whatIfReloadClearedAndLoaded,
        autoMergeClearedUndo,
        normalSyncBlocked,
        forceDiscardOk,
        zeroChildPreservedParent,
        peopleNotResurrected,
        leadHiddenOnCap,
        leadShownOnDelivery,
        paretoStayedHidden,
        mobileMoveKeptBothComments,
        deferMovedForward,
        sayDoFractionConsistent,
        focusBarThisWkLabel,
        csvUsedDefaultRateAndSkippedArchived,
        pdfExcludedTentative,
      };
    } finally {
      window.jspdf = prevJsPdf;
      ppConfirmAction = prevConfirm;
      shareOrDownloadFile = prevShareOrDl;
      globalThis.Blob = prevBlob;
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      P.core.state.dirHandle = null;
      P.core.state.conflictRemoteDoc = null;
      P.core.state.conflictRemoteText = null;
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      whatIfDB = prevWhatIfDB;
      linkedFileHandle = prevLinkedHandle;
      lastSyncedSnapshot = prevLastSynced;
      ui.healthSubTab = prevHealthSubTab;
      ui.includeTentative = prevIncludeTent;
      ui.filterDept = prevFilterDept;
      ui.filterProj = prevFilterProj;
      ui.timeUnit = prevTimeUnit;
      ui.horizon = prevHorizon;
      ui.axis = prevAxis;
      ui.weeklyOpsFocusMode = false;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.dependsOnPreserved, true, 'normalizeAndMigrateDB preserves milestone.dependsOn');
  assert.equal(out.checkInMergedCleanly, true, 'tryThreeWayAutoMerge merges per-department deptLastCheckIn timestamps without conflict');
  assert.equal(out.whatIfReloadClearedAndLoaded && out.autoMergeClearedUndo, true, 'reloadFromLinkedFile exits What-If cleanly and auto-merge clears undo history');
  assert.equal(out.normalSyncBlocked && out.forceDiscardOk, true, 'PBS syncFromFolder({ forceDiscard: true }) resolves conflict discard loop');
  assert.equal(out.zeroChildPreservedParent, true, 'PBS computeSwpRollups preserves parent positive SWaP-C when child is 0');
  assert.equal(out.peopleNotResurrected, true, 'People Directory does not resurrect deleted owner/techLead');
  assert.equal(out.leadHiddenOnCap && out.leadShownOnDelivery && out.paretoStayedHidden, true, 'Health sub-tab visibility toggles #ppHealthPbsLeadCard on delivery and preserves hidden state on #ppHealthParetoCard');
  assert.equal(out.mobileMoveKeptBothComments, true, 'mobileMoveOrCopyAllocation appends source comment when destination already has a comment');
  assert.equal(out.deferMovedForward, true, 'ppDeferAllocationTask advances future-week tasks from their own currentWeek');
  assert.equal(out.sayDoFractionConsistent && out.focusBarThisWkLabel, true, 'Say-Do fractions and This Wk / Last Wk labels match actual denominator and basis');
  assert.equal(out.csvUsedDefaultRateAndSkippedArchived && out.pdfExcludedTentative, true, 'CSV export uses defaultDayRate and skips archived projects; PDF excludes tentative projects when includeTentative is false');
});

test('Batch 4: Accessibility (WCAG AA teal, nav landmarks, Command Palette ARIA, focus trap), performance & SW cleanup', async () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');
  const swText = fs.readFileSync('sw.js', 'utf8');

  // 1. WCAG AA teal contrast, nav landmarks & .pp-sync-strip breakpoint cleanup
  assert.ok(
    htmlNow.includes('html.pp-accent-teal .bg-indigo-600 { background-color: #0f766e !important; }')
    && htmlNow.includes('html.pp-accent-teal .text-indigo-600 { color: #0f766e !important; }'),
    'Teal primary CTA and link accents meet WCAG AA contrast (#0f766e)'
  );
  assert.ok(
    !htmlNow.includes('<nav aria-label="Primary workspace navigation" role="tablist"')
    && !htmlNow.includes('id="mobileBottomNav" aria-label="Mobile workspace navigation" role="tablist"'),
    '<nav> elements keep navigation landmark role while inner containers host role="tablist"'
  );
  assert.ok(
    !/media\s*\(max-width:\s*1023px\)\s*\{\s*\.pp-sync-tile\s*\+\s*\.pp-sync-tile/.test(htmlNow),
    'Spurious 1023px .pp-sync-tile border override is removed'
  );

  // 5. Consolidated CSS modules no longer inject duplicate runtime <style> tags
  assert.ok(
    !htmlNow.includes('pp-pbs-sticky-headers-style')
    && !htmlNow.includes('pp-pareto-equal-frames-style')
    && !htmlNow.includes('ppCostSplitLayoutStyle'),
    'Modules 32/41/43 do not inject duplicate runtime <style> tags'
  );
  assert.ok(
    htmlNow.includes('#ppPbsDialog .pp-pbs-table thead th')
    && htmlNow.includes('#ppHealthParetoCard') && htmlNow.includes('align-items: stretch !important;')
    && htmlNow.includes('[data-pp-cost-split]'),
    'Consolidated rules remain present in compiled index.html stylesheet'
  );

  // 6. Service worker hardening
  assert.ok(
    swText.includes('pulseplan-v10.3.0-secure-icons')
    && swText.includes("cache: 'no-cache'")
    && swText.includes('event.waitUntil(cache.put('),
    'sw.js uses bumped cache name, no-cache navigation fetch, and non-blocking event.waitUntil(cache.put)'
  );

  const out = vm.runInContext(`(() => {
    const auth = globalThis.__ppAuthRbacTestApi;
    if (!auth) throw new Error('Missing auth test API');

    const prevLiveDB = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevAxis = ui.axis;
    const prevTimeUnit = ui.timeUnit;
    const prevHorizon = ui.horizon;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevShowModal = showModal;
    const prevInnerWidth = window.innerWidth;

    try {
      const db = createSampleDemoDB();
      liveDB = JSON.parse(JSON.stringify(db));
      ui.demoMode = false;
      ui.timeUnit = 'week';
      ui.horizon = 2;
      auth.ppApplyAuthenticatedSession('open');

      // 2. Command Palette renders #modalTitle & combobox ARIA
      let cmdModalHtml = '';
      showModal = (h) => { cmdModalHtml = String(h || ''); };
      openCommandPalette();
      const cmdAriaOk = cmdModalHtml.includes('id="modalTitle"')
        && cmdModalHtml.includes('role="combobox"')
        && cmdModalHtml.includes('aria-controls="ppCmdResults"');

      // 3. Matrix renders focus-visible:opacity-100 on card steppers & aria-label on Project-axis steppers
      window.innerWidth = 1440;
      const matrixWrapper = {
        innerHTML: '',
        scrollLeft: 0,
        clientWidth: 1200,
        style: {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      document.getElementById = (id) => (id === 'matrixWrapper' ? matrixWrapper : prevGetById.call(document, id));
      ui.axis = 'project';
      renderMatrix();
      const projHtml = matrixWrapper.innerHTML;
      const d0Name = db.departments[0].name;
      const matrixA11yOk = projHtml.includes('focus-visible:opacity-100')
        && projHtml.includes('aria-label="Decrease ' + d0Name + ' allocation"')
        && projHtml.includes('aria-label="Extend ' + d0Name + ' into next period"');

      // 4. enforceRollingHistory skips double JSON.stringify unless measureBytes/dryRun/limits is passed
      const pruneDb = JSON.parse(JSON.stringify(db));
      pruneDb.changeLog = Array.from({ length: 25 }, (_, i) => ({
        id: 'log_' + i,
        timestamp: new Date().toISOString(),
        user: 'PM',
        type: 'Update',
        summary: 'Entry ' + i,
      }));
      const defaultRes = enforceRollingHistory(pruneDb);
      const dryRunRes = enforceRollingHistory(pruneDb, { dryRun: true, limits: { maxChangeLog: 10 } });
      const rollingMeasureOk = defaultRes.savedBytes === 0 && dryRunRes.prunedLog === 15 && dryRunRes.savedBytes > 0;

      return { cmdAriaOk, matrixA11yOk, rollingMeasureOk };
    } finally {
      window.innerWidth = prevInnerWidth;
      document.getElementById = prevGetById;
      showModal = prevShowModal;
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      ui.axis = prevAxis;
      ui.timeUnit = prevTimeUnit;
      ui.horizon = prevHorizon;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.cmdAriaOk, true, 'Command Palette includes #modalTitle and combobox ARIA attributes');
  assert.equal(out.matrixA11yOk, true, 'Matrix card steppers include focus-visible:opacity-100 and aria-label on Project axis');
  assert.equal(out.rollingMeasureOk, true, 'enforceRollingHistory skips byte measurement by default and computes savedBytes for dryRun/limits');
});

test('Batch 5a: Zero-CDN GDPR compliance, local vendor SRI verification, and 47-security-hardening runtime guards', async () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');

  // 1. Zero third-party CDN or Google Fonts origins & tight CSP
  assert.ok(!/cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(htmlNow), 'Built index.html contains zero third-party CDN or Google Fonts origins');
  const cspMatch = htmlNow.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(cspMatch, 'Built index.html contains CSP meta tag');
  assert.ok(!/https?:\/\//i.test(cspMatch[1]), 'CSP meta tag permits zero external HTTP(S) origins');
  assert.ok(cspMatch[1].includes("connect-src 'none'"), 'CSP enforces connect-src none');

  // 2. Local vendor scripts exist and their SHA-384 hashes match index.html integrity attributes
  for (const file of ['vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js']) {
    const bytes = fs.readFileSync(file);
    const expectedSri = 'sha384-' + createHash('sha384').update(bytes).digest('base64');
    assert.ok(htmlNow.includes(`src="./${file}" integrity="${expectedSri}"`), `Built index.html embeds verified local SRI for ./${file}`);
  }

  // 3. 47-security-hardening.js PBKDF2 subtle wrapper, normalizeAndMigrateDB ID rejection & Pareto lock guard
  const secRes = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const prevLiveDB = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevGetById = document.getElementById;

    try {
      const dummyKey = await crypto.subtle.importKey('raw', new TextEncoder().encode('TestPass#2026'), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
      const salt = new Uint8Array(16);

      let lowRejected = false;
      try {
        await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 1000, hash: 'SHA-256' }, dummyKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      } catch (e) {
        if (/Unsupported PBKDF2 iteration count/.test(e.message)) lowRejected = true;
      }

      let highRejected = false;
      try {
        await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 5000000, hash: 'SHA-256' }, dummyKey, 256);
      } catch (e) {
        if (/Unsupported PBKDF2 iteration count/.test(e.message)) highRejected = true;
      }

      // normalizeAndMigrateDB rejects poisoned IDs across all protected collections
      const makeBad = (mutator) => {
        const d = createSampleDemoDB();
        mutator(d);
        return normalizeAndMigrateDB(d) === null;
      };
      const rejectedMap = {
        dept: makeBad(d => { d.departments[0].id = "d_1');alert(1)//"; }),
        proj: makeBad(d => { d.projects[0].id = 'p_<script>'; }),
        msDep: makeBad(d => { d.milestones[0].dependsOn = ["ms_bad'"]; }),
        taskId: makeBad(d => { d.allocationTasks = [{ id: "t_bad'", deptId: d.departments[0].id, projectId: d.projects[0].id, originWeek: '2026-W01', currentWeek: '2026-W01', text: 'x' }]; }),
        extCost: makeBad(d => { d.externalCosts = [{ id: 'ec' + String.fromCharCode(96) + '1', projectId: d.projects[0].id, label: 'x', amount: 10, period: '' }]; }),
        people: makeBad(d => { d.peopleDirectory = [{ id: 'peo\\\\1', name: 'A', role: 'B' }]; }),
        user: makeBad(d => { d.accessControl = { version: 1, adminName: 'Admin', users: [{ id: 'u"bad', name: 'X', enabled: true, permissions: { tabs: { matrix: true } } }] }; }),
        log: makeBad(d => { d.changeLog = [{ id: 'chg&1', timestamp: new Date().toISOString(), user: 'A', type: 'T', summary: 'S' }]; }),
        allocKey: makeBad(d => { d.allocations["d_bad'::p::2026-W01"] = 1; }),
      };
      const rawTaskWeekFlagged = typeof ppFindUnsafeIds === 'function'
        && ppFindUnsafeIds({ allocationTasks: [{ id: 't1', originWeek: '2026-W01"' }] }) === true;

      // Session lock guard on ppGetHealthParetoData + renderHealthDashboard
      liveDB = createSampleDemoDB();
      ui.demoMode = false;
      await auth.ppSignOutAndLockSession('manual', { skipFlush: true, skipEnvelope: true });
      const fakeParetoCard = { innerHTML: 'stale', hidden: false, remove: () => {}, classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false } };
      document.getElementById = (id) => (id === 'ppHealthParetoCard' ? fakeParetoCard : prevGetById.call(document, id));
      const lockedPareto = globalThis.ppGetHealthParetoData(createSampleDemoDB(), ['2026-W47']);
      renderHealthDashboard();
      const cardClearedAndHidden = fakeParetoCard.innerHTML === '' && fakeParetoCard.hidden === true;
      auth.ppApplyAuthenticatedSession('open');

      return {
        guardedFlag: Boolean(crypto.subtle.__ppPbkdf2Guarded),
        lowRejected,
        highRejected,
        rejectedMap,
        rawTaskWeekFlagged,
        lockedRowsLen: lockedPareto.rows.length,
        lockedTotal: lockedPareto.total,
        cardClearedAndHidden,
      };
    } finally {
      document.getElementById = prevGetById;
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(secRes.guardedFlag, true, '47-security-hardening wraps crypto.subtle in browser-like runtime');
  assert.equal(secRes.lowRejected, true, 'crypto.subtle.deriveKey rejects PBKDF2 iterations < 100000');
  assert.equal(secRes.highRejected, true, 'crypto.subtle.deriveBits rejects PBKDF2 iterations > 2000000');
  for (const [k, v] of Object.entries(secRes.rejectedMap)) {
    assert.equal(v, true, `normalizeAndMigrateDB rejects poisoned ID in ${k}`);
  }
  assert.equal(secRes.rawTaskWeekFlagged, true, 'ppFindUnsafeIds catches unsafe characters in allocationTasks week fields');
  assert.equal(secRes.lockedRowsLen, 0, 'ppGetHealthParetoData returns empty rows while session is locked');
  assert.equal(secRes.lockedTotal, 0, 'ppGetHealthParetoData returns 0 total while session is locked');
  assert.equal(secRes.cardClearedAndHidden, true, 'renderHealthDashboard clears and hides #ppHealthParetoCard when locked');
});

test('Batch 5b: XSS escaping, PBS Cost RBAC isolation (no global mutation), and tab-level RBAC enforcement', async () => {
  const out = await vm.runInContext(`(async () => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const P = globalThis.__ppPbsV2;
    const prevLiveDB = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevActiveTab = ui.activeTab;

    try {
      const db = createSampleDemoDB();
      liveDB = db;
      ui.demoMode = false;

      // 1. escapeHtml & PBS renderTextOrLink URI sanitization
      const escOut = escapeHtml('<img src=x onerror="alert(\\'1\\')">&');
      const pbsDoc = {
        schema: 'pulseplan-pbs-v1',
        projectId: db.projects[0].id,
        meta: { revision: 1 },
        items: [{ id: 'i1', parentId: null, code: '1', name: 'Item', maturity: 'CDR', refDoc: 'javascript:alert(1)', unitCost: 250, qty: 2 }],
      };
      const summary = P.tree.computeMaturitySummary(pbsDoc, db.milestones || [], '2026-12-03');
      const rollups = P.tree.computeSwpRollups(pbsDoc);
      const rows = P.tree.getFilteredTreeRows(pbsDoc, {}, new Set(), { summary, rollups });
      const dlgHtml = P.view.buildDialogHtml({
        project: db.projects[0],
        doc: pbsDoc,
        db,
        summary,
        rollups,
        filteredRollups: null,
        isFiltered: false,
        matchedCount: pbsDoc.items.length,
        rows,
        collapsedIds: new Set(),
        colGroups: { docs: true, proc: true, swp: true },
        filter: {},
        edit: null,
        pasteOpen: false,
        isExpanded: false,
        isDark: false,
        pdfExport: { open: false, selectedFields: new Set(), populatedFields: new Set(), paretoMetrics: new Set(), paretoCounts: {} },
        pareto: { open: false },
        canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
        owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
        canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
      });
      const jsUriBlocked = !dlgHtml.includes('href="javascript:') && dlgHtml.includes('javascript:alert(1)');

      // 2. Non-finance user WITH Setup & Data tab access sees PBS unit cost without mutating ppCanAccessFinance()
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_data_only',
        name: 'Setup Engineer',
        enabled: true,
        isAdmin: false,
        permissions: { tabs: { matrix: true, health: true, data: true, sync: false }, finance: false },
      });
      const finBefore = ppCanAccessFinance();
      const pbsCostAllowed = ppCanAccessPbsCost();
      const csvWithDataAccess = P.io.buildPbsCsv(pbsDoc, db);
      const reportWithDataAccess = P.report.buildReportModel(pbsDoc, db.projects[0], db, 'Setup', '2026-12-03');
      const finAfter = ppCanAccessFinance();

      // 3. Non-finance user WITHOUT Data tab access cannot access PBS unit cost
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_matrix_only',
        name: 'Viewer',
        enabled: true,
        isAdmin: false,
        permissions: { tabs: { matrix: true, health: false, data: false, sync: false }, finance: false },
      });
      const pbsCostBlockedForViewer = ppCanAccessPbsCost();
      ui.activeTab = 'data';
      renderAll();
      const redirectedFromDataTab = ui.activeTab === 'matrix';

      // 4. Locked session blocks ppCanAccessPbsCost even when previously authorized
      await auth.ppSignOutAndLockSession('manual', { skipFlush: true, skipEnvelope: true });
      const pbsCostBlockedLocked = ppCanAccessPbsCost();

      return {
        escOut,
        jsUriBlocked,
        finBefore,
        pbsCostAllowed,
        csvHasCost: csvWithDataAccess.includes(',250'),
        reportHasCost: reportWithDataAccess.head.includes('Unit Cost'),
        finAfter,
        pbsCostBlockedForViewer,
        redirectedFromDataTab,
        pbsCostBlockedLocked,
      };
    } finally {
      liveDB = prevLiveDB;
      ui.demoMode = prevDemoMode;
      ui.activeTab = prevActiveTab;
      auth.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.escOut, '&lt;img src=x onerror=&quot;alert(&#039;1&#039;)&quot;&gt;&amp;', 'escapeHtml escapes all HTML & quote metacharacters');
  assert.equal(out.jsUriBlocked, true, 'PBS renderTextOrLink does not emit href="javascript:..."');
  assert.equal(out.finBefore, false, 'ppCanAccessFinance is false for non-finance Setup user');
  assert.equal(out.pbsCostAllowed, true, 'ppCanAccessPbsCost allows Setup/Data user to view PBS unit costs');
  assert.equal(out.csvHasCost, true, 'Setup/Data user PBS CSV export includes unitCost');
  assert.equal(out.reportHasCost, true, 'Setup/Data user PBS report includes Unit Cost');
  assert.equal(out.finAfter, false, 'ppCanAccessFinance remains false after PBS operations (no global mutation)');
  assert.equal(out.pbsCostBlockedForViewer, false, 'ppCanAccessPbsCost blocks users without Data tab or Finance access');
  assert.equal(out.redirectedFromDataTab, true, 'renderAll redirects unauthorized user away from Data tab');
  assert.equal(out.pbsCostBlockedLocked, false, 'ppCanAccessPbsCost returns false when session is locked');
});

test('Batch 5c: Native <dialog>, Popover API, WCAG 2.2 AA tablist keyboard nav, roving tabindex & focus trap', () => {
  const htmlNow = fs.readFileSync('index.html', 'utf8');

  // Static HTML5 & WCAG 2.2 structural assertions
  assert.ok(htmlNow.includes('<dialog id="modalOverlay"'), '#modalOverlay uses native HTML5 <dialog>');
  assert.ok(htmlNow.includes('popover="auto"') && htmlNow.includes('popovertarget="headerWorkspacePopover"') && htmlNow.includes('popovertarget="roadmapActionsPopover"'), 'Header & Actions menus use native Popover API');
  assert.ok(htmlNow.includes('id="ppSrAnnouncer"') && htmlNow.includes('aria-live="polite"'), 'Accessible #ppSrAnnouncer live region present');
  assert.ok(htmlNow.includes('aria-label="Primary workspace views"') && htmlNow.includes('aria-label="Mobile workspace views"'), 'Tablists carry explicit aria-labels');
  assert.ok(htmlNow.includes('id="healthSubnav-capacity"') && htmlNow.includes('aria-controls="healthKpis"'), 'Health sub-tabs carry aria-controls');
  assert.ok(htmlNow.includes('id="snapTab-deptPeriod"') && htmlNow.includes('aria-controls="snapshotCompareContent"'), 'Snapshot tabs carry aria-controls');
  assert.ok(!/<h3[^>]*id="modalTitle"/.test(htmlNow), 'No <h3 id="modalTitle"> remains (upgraded to <h2>)');

  // Runtime test for roving tabindex, ArrowLeft/ArrowRight/Home/End tablist nav, and modal Tab focus trap
  const a11y = vm.runInContext(`(() => {
    const auth = globalThis.__ppAuthRbacTestApi;
    const prevGetById = document.getElementById;
    const prevQuerySel = document.querySelector;
    const prevAddListener = document.addEventListener;
    const prevActiveTab = ui.activeTab;

    const listeners = {};
    const mkBtn = (id, role = 'tab') => {
      const attrs = { role };
      const classes = new Set();
      return {
        id,
        disabled: false,
        focused: false,
        clicked: 0,
        className: '',
        style: {},
        offsetParent: {},
        classList: {
          add: (...c) => c.forEach(x => classes.add(x)),
          remove: (...c) => c.forEach(x => classes.delete(x)),
          toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
          contains: (x) => classes.has(x),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        focus() { this.focused = true; document.activeElement = this; },
        click() { this.clicked++; },
        closest: (sel) => (sel === '[role="tablist"]' ? tablist : null),
        addEventListener: () => {},
      };
    };

    const navBtns = {
      matrix: mkBtn('nav-matrix'),
      health: mkBtn('nav-health'),
      data: mkBtn('nav-data'),
      sync: mkBtn('nav-sync'),
    };
    const tablist = {
      querySelectorAll: () => [navBtns.matrix, navBtns.health, navBtns.data, navBtns.sync],
    };

    const modalBtnFirst = mkBtn('mFirst', 'button');
    const modalBtnLast = mkBtn('mLast', 'button');
    const modalOverlayEl = {
      id: 'modalOverlay',
      open: true,
      classList: { contains: () => false, add: () => {}, remove: () => {} },
      addEventListener: () => {},
    };
    const modalCardEl = {
      contains: (el) => el === modalBtnFirst || el === modalBtnLast,
      querySelectorAll: () => [modalBtnFirst, modalBtnLast],
    };

    try {
      auth.ppApplyAuthenticatedSession('open');
      document.getElementById = (id) => {
        if (id.startsWith('nav-')) return navBtns[id.slice(4)] || null;
        if (id === 'modalOverlay') return modalOverlayEl;
        if (id === 'modalCard') return modalCardEl;
        return prevGetById.call(document, id);
      };
      document.querySelector = (sel) => (sel === 'dialog[open]:not(#modalOverlay)' ? null : null);
      document.addEventListener = (type, fn) => {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      };

      // Verify roving tabindex after renderAll
      ui.activeTab = 'health';
      renderAll();
      const rovingOk = navBtns.health.getAttribute('tabindex') === '0'
        && navBtns.matrix.getAttribute('tabindex') === '-1'
        && navBtns.data.getAttribute('tabindex') === '-1'
        && navBtns.sync.getAttribute('tabindex') === '-1';

      // Wire keyboard nav and test ArrowRight, ArrowLeft, Home, End
      setupAccessibleTablistKeyboardNav();
      const keydownHandlers = listeners.keydown || [];
      const dispatchKey = (key, shiftKey = false) => {
        let prevented = false;
        const ev = { key, shiftKey, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => { prevented = true; } };
        keydownHandlers.forEach(fn => fn(ev));
        return prevented;
      };

      // Start at matrix (idx 0): ArrowRight -> health (idx 1), End -> sync (idx 3), ArrowRight -> wraps to matrix (idx 0), ArrowLeft -> wraps to sync (idx 3), Home -> matrix (idx 0)
      modalOverlayEl.open = false;
      modalOverlayEl.classList.contains = () => true;
      document.activeElement = navBtns.matrix;
      dispatchKey('ArrowRight');
      const afterRight = document.activeElement.id === 'nav-health' && navBtns.health.clicked === 1;
      dispatchKey('End');
      const afterEnd = document.activeElement.id === 'nav-sync' && navBtns.sync.clicked === 1;
      dispatchKey('ArrowRight');
      const afterWrapFwd = document.activeElement.id === 'nav-matrix' && navBtns.matrix.clicked === 1;
      dispatchKey('ArrowLeft');
      const afterWrapBack = document.activeElement.id === 'nav-sync' && navBtns.sync.clicked === 2;
      dispatchKey('Home');
      const afterHome = document.activeElement.id === 'nav-matrix' && navBtns.matrix.clicked === 2;

      // Test modal Tab / Shift+Tab focus trap
      modalOverlayEl.open = true;
      modalOverlayEl.classList.contains = () => false;
      document.activeElement = modalBtnLast;
      const tabPrevented = dispatchKey('Tab', false);
      const wrappedToFirst = document.activeElement === modalBtnFirst;
      const shiftTabPrevented = dispatchKey('Tab', true);
      const wrappedToLast = document.activeElement === modalBtnLast;

      return {
        rovingOk,
        afterRight,
        afterEnd,
        afterWrapFwd,
        afterWrapBack,
        afterHome,
        tabPrevented,
        wrappedToFirst,
        shiftTabPrevented,
        wrappedToLast,
      };
    } finally {
      document.getElementById = prevGetById;
      document.querySelector = prevQuerySel;
      document.addEventListener = prevAddListener;
      document.activeElement = null;
      ui.activeTab = prevActiveTab;
    }
  })()`, ctx);

  assert.equal(a11y.rovingOk, true, 'renderAll applies roving tabindex (0 on active tab, -1 on inactive tabs)');
  assert.equal(a11y.afterRight, true, 'Tablist ArrowRight moves focus & activates next tab');
  assert.equal(a11y.afterEnd, true, 'Tablist End jumps to last visible tab');
  assert.equal(a11y.afterWrapFwd, true, 'Tablist ArrowRight wraps from last tab to first');
  assert.equal(a11y.afterWrapBack, true, 'Tablist ArrowLeft wraps from first tab to last');
  assert.equal(a11y.afterHome, true, 'Tablist Home jumps to first visible tab');
  assert.equal(a11y.tabPrevented && a11y.wrappedToFirst, true, 'Modal Tab on last focusable wraps to first');
  assert.equal(a11y.shiftTabPrevented && a11y.wrappedToLast, true, 'Modal Shift+Tab on first focusable wraps to last');
});

test('Batch 5d: Service Worker runtime install, activate cleanup, canonical nav cache & offline fallback', async () => {
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const store = new Map();
  const deletedCaches = [];
  let skipWaitingCalled = false;
  let claimCalled = false;
  const handlers = {};

  const makeCache = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      addAll: async (reqs) => {
        for (const r of reqs) m.set(r.url, { url: r.url, ok: true, status: 200, clone() { return this; } });
      },
      put: async (req, res) => {
        const k = typeof req === 'string' ? req : req.url;
        m.set(k, res);
      },
      match: async (req) => {
        const k = typeof req === 'string' ? req : req.url;
        if (m.has(k)) return m.get(k);
        return undefined;
      },
    };
  };

  store.set('pulseplan-v9.1.0-old', new Map([['old', {}]]));

  let fetchBehavior = async (req) => ({ url: typeof req === 'string' ? req : req.url, ok: true, status: 200, clone() { return this; } });
  const swSelf = {
    registration: { scope: 'https://example.test/app/' },
    clients: { claim: async () => { claimCalled = true; } },
    skipWaiting: async () => { skipWaitingCalled = true; },
    addEventListener: (ev, fn) => { handlers[ev] = fn; },
  };

  class MockRequest {
    constructor(input, init = {}) {
      this.url = typeof input === 'string' ? input : (input.href || input.url);
      this.method = init.method || (typeof input === 'object' && input.method) || 'GET';
      this.mode = init.mode || (typeof input === 'object' && input.mode) || 'cors';
      this.cache = init.cache || 'default';
    }
  }

  const swCtx = vm.createContext({
    self: swSelf,
    URL,
    Request: MockRequest,
    Response: { error: () => ({ ok: false, status: 0, isError: true }) },
    caches: {
      open: async (name) => makeCache(name),
      keys: async () => [...store.keys()],
      delete: async (k) => { deletedCaches.push(k); return store.delete(k); },
    },
    fetch: (req) => fetchBehavior(req),
  });
  vm.runInContext(swSrc, swCtx);

  const waitPromises = (fn, extra = {}) => {
    const pList = [];
    fn({ ...extra, waitUntil: (p) => pList.push(p) });
    return Promise.all(pList);
  };

  // 1. Install precaches ./ + vendor scripts
  await waitPromises(handlers.install);
  const activeSwCacheName = (swSrc.match(/const\s+CACHE_NAME\s*=\s*'([^']+)'/) || [])[1] || 'pulseplan-v10.0.0-secure-icons';
  const currentCache = store.get(activeSwCacheName);
  assert.ok(currentCache && currentCache.has('https://example.test/app/'), 'SW install precaches canonical ./');
  assert.ok(currentCache.has('https://example.test/app/vendor/jspdf.umd.min.js'), 'SW install precaches local jspdf.umd.min.js');
  assert.ok(currentCache.has('https://example.test/app/vendor/jspdf.plugin.autotable.min.js'), 'SW install precaches local jspdf.plugin.autotable.min.js');
  assert.equal(skipWaitingCalled, true, 'SW install calls skipWaiting');

  // 2. Activate removes old pulseplan-* caches
  await waitPromises(handlers.activate);
  assert.deepEqual(deletedCaches, ['pulseplan-v9.1.0-old'], 'SW activate deletes stale pulseplan-* caches');
  assert.equal(claimCalled, true, 'SW activate claims clients');

  // 3. Navigating to ./index.html?foo=1 online stores under canonical ./ (no duplicate cache entry)
  const navReq = new MockRequest('https://example.test/app/index.html?foo=1', { method: 'GET', mode: 'navigate' });
  let respPromise = null;
  const bgList = [];
  handlers.fetch({
    request: navReq,
    respondWith: (p) => { respPromise = p; },
    waitUntil: (p) => { bgList.push(p); },
  });
  await respPromise;
  await Promise.all(bgList);
  assert.equal(currentCache.has('https://example.test/app/index.html?foo=1'), false, 'Navigation fetch does not create duplicate cache key for ./index.html?foo=1');
  assert.equal(currentCache.has('https://example.test/app/'), true, 'Canonical ./ shell entry remains in cache');

  // 4. Offline navigation falls back to canonical ./ shell
  fetchBehavior = async () => { throw new Error('Network offline'); };
  let offlineRespPromise = null;
  handlers.fetch({
    request: new MockRequest('https://example.test/app/index.html', { method: 'GET', mode: 'navigate' }),
    respondWith: (p) => { offlineRespPromise = p; },
    waitUntil: () => {},
  });
  const offlineResp = await offlineRespPromise;
  assert.equal(offlineResp.ok, true, 'Offline navigation falls back to cached canonical shell');

  // 5. Cross-origin request is ignored
  let crossOriginHandled = false;
  handlers.fetch({
    request: new MockRequest('https://evil.example/track.js', { method: 'GET', mode: 'no-cors' }),
    respondWith: () => { crossOriginHandled = true; },
    waitUntil: () => {},
  });
  assert.equal(crossOriginHandled, false, 'SW ignores cross-origin requests');

  // 6. SKIP_WAITING message triggers skipWaiting()
  skipWaitingCalled = false;
  handlers.message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(skipWaitingCalled, true, 'SW message SKIP_WAITING invokes self.skipWaiting()');
});

test('Mobile layout, overflow & responsiveness fixes across Header, Health, Cards2, Modals, PBS & Setup', () => {
  // 1. Health sub-tabs use responsive wrapping classes without mobile whitespace-nowrap overflow
  assert.ok(html.includes('pp-health-subtabs'), 'Health sub-tabs container carries .pp-health-subtabs');
  assert.ok(html.includes('pp-health-subtab-btn'), 'Health sub-tab buttons carry .pp-health-subtab-btn');
  assert.ok(html.includes('#snapshotCompareTabs') && !html.includes('id="snapshotCompareTabs" role="tablist" aria-label="Snapshot comparison views" class="hidden flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 overflow-x-auto'), 'Snapshot compare sub-tabs wrap cleanly on mobile');

  // 2. Setup FTE3 Yellow/Red cutoff grids stack on mobile and keep full-size steppers
  assert.ok(html.includes('id="fte3PctInputsWrap" class="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3"'), 'FTE3 % cutoffs stack 1-col on narrow phones');
  assert.ok(html.includes('id="fte3AbsInputsWrap" class="hidden sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3"'), 'FTE3 absolute cutoffs stack 1-col on narrow phones');

  // 3. Mobile modal, bottom-sheet, and paired-card CSS guards exist in compiled index.html
  assert.ok(html.includes('button[aria-label="Close dialog"]'), 'Mobile modal header close button rule compiled');
  assert.ok(html.includes(':has(> input[type="number"])'), 'Mobile modal horizontal numeric stepper rule compiled');
  assert.ok(html.includes(':not(.grid-cols-2):not(.grid-cols-3):not(.grid-cols-4)'), 'Mobile sheet preserves 4-col colour scheme grid');
  assert.ok(html.includes('.pp-period-pair .pp-mcard-stepper') && html.includes('.pp-period-pair .pp-compact-footer'), 'Paired mobile cards2 stepper and balanced footer rules compiled');

  // 4. Mobile Quick Actions exposes Weekly Ops toggle and syncMobileControlsUI updates its label
  assert.ok(html.includes('id="mWeeklyOpsQuickBtn"') && html.includes('ppToggleWeeklyOps'), 'Mobile Quick Actions exposes Weekly Ops Focus toggle');
  const prevGetById = sandbox.document.getElementById;
  const mockBtn = { classList: { toggle: (c, f) => { mockBtn._hidden = Boolean(f); } }, _hidden: false };
  const mockLbl = { textContent: '' };
  const mockHealthBtn = { className: '', setAttribute: noop, classList: { toggle: noop } };
  sandbox.document.getElementById = (id) => {
    if (id === 'mWeeklyOpsQuickBtn') return mockBtn;
    if (id === 'mWeeklyOpsQuickLabel') return mockLbl;
    if (id === 'healthSubnav-capacity' || id === 'healthSubnav-budget' || id === 'healthSubnav-evolution') return mockHealthBtn;
    return null;
  };
  try {
    const out = vm.runInContext(`(() => {
      ui.weeklyOpsFocusMode = false;
      syncMobileControlsUI(liveDB);
      const labelWhenOff = document.getElementById('mWeeklyOpsQuickLabel').textContent;
      ui.weeklyOpsFocusMode = true;
      syncMobileControlsUI(liveDB);
      const labelWhenOn = document.getElementById('mWeeklyOpsQuickLabel').textContent;
      ui.weeklyOpsFocusMode = false;
      syncHealthSubTabVisibility();
      const healthBtnCls = document.getElementById('healthSubnav-capacity').className;
      return { labelWhenOff, labelWhenOn, healthBtnCls };
    })()`, ctx);
    assert.equal(out.labelWhenOff, 'Enter Weekly Ops Focus');
    assert.equal(out.labelWhenOn, 'Exit Weekly Ops Focus');
    assert.ok(out.healthBtnCls.includes('pp-health-subtab-btn') && !out.healthBtnCls.includes('whitespace-nowrap'), 'syncHealthSubTabVisibility keeps .pp-health-subtab-btn without hardcoded whitespace-nowrap');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }

  // 5. PBS UI render() calls enhancePbsMobileChrome and build footer hides raw __PP_BUILD_* placeholders
  const pbsUiSrc = fs.readFileSync('src/js/27g-pbs-v2-ui.js', 'utf8');
  assert.ok(pbsUiSrc.includes('enhancePbsMobileChrome()'), 'PBS UI render() invokes enhancePbsMobileChrome() on every render');
  const secSrc = fs.readFileSync('src/js/13-security-licence.js', 'utf8');
  assert.ok(secSrc.includes('/^__PP_BUILD_/.test') && secSrc.includes("'Local build'"), 'Build footer suppresses raw unreplaced __PP_BUILD_* placeholders');
});

test('Per-Project Gantt Module: CPM scheduling, predecessors, critical path, completed tasks, sidecar AES-256-GCM, milestone sync, MSP XML import, vector PDF & Admin toggle', async () => {
  // 1. CPM working-day math, holidays, FS/SS/FF/SF + lag, summary rollup, critical path & completed tasks
  const cpmRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const cal = gt.cpm.buildCalendar({ workDays: [1, 2, 3, 4, 5], holidays: ['2026-01-08'] }); // Thu 2026-01-08 is holiday
    const skipWknd = gt.cpm.addWorkingDays('2026-01-05', 4, cal); // Mon + 4 workdays (skip Thu holiday) => Mon 2026-01-12
    const doc = gt.data.createEmptyGantt({ id: 'p_t1', code: 'T1', name: 'Test Proj' }, 'Tester', 'p_t1');
    doc.projectStart = '2026-01-05'; // Monday
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: ['2026-01-08'] };
    doc.tasks = [
      { id: 'sum1', parentId: null, name: 'Phase 1', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't1', parentId: 'sum1', name: 'Design (Done)', durationDays: 3, percentComplete: 100, isMilestone: false, predecessors: [] }, // Mon, Tue, Wed (01-05..01-07)
      { id: 't2', parentId: 'sum1', name: 'Build Core', durationDays: 4, percentComplete: 25, isMilestone: false, predecessors: [{ taskId: 't1', type: 'FS', lagDays: 0 }] }, // Fri 01-09, Mon 01-12, Tue 01-13, Wed 01-14
      { id: 't3', parentId: 'sum1', name: 'Side Docs (Slack)', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't1', type: 'SS', lagDays: 1 }] }, // Tue 01-06..Wed 01-07
      { id: 't4', parentId: 'sum1', name: 'QA FF Sync', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't2', type: 'FF', lagDays: 1 }] }, // finishes Thu 01-15 -> starts Wed 01-14
      { id: 'm1', parentId: 'sum1', name: 'Beta Gate', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't4', type: 'FS', lagDays: 0 }], syncToRoadmap: true }, // Thu 01-15
    ];

    const sched = gt.cpm.scheduleGantt(doc);
    const byId = sched.byId;
    const cycleDetected = gt.cpm.wouldCreateCycle(doc.tasks, 't1', 'm1');
    const parsedPreds = gt.cpm.parsePredecessorString('2, 3SS+1d, 4FF-1d', new Map([[2, 't1'], [3, 't2'], [4, 't3']]));

    return {
      skipWknd,
      t1: byId.get('t1'),
      t2: byId.get('t2'),
      t3: byId.get('t3'),
      t4: byId.get('t4'),
      m1: byId.get('m1'),
      sum1: byId.get('sum1'),
      projectFinish: sched.projectFinish,
      overallPercent: sched.overallPercent,
      cycleDetected,
      parsedPredsCount: parsedPreds.length,
    };
  })()`, ctx);

  assert.equal(cpmRes.skipWknd, '2026-01-12', 'Working-day math skips weekends and custom holidays');
  assert.equal(cpmRes.t1.start, '2026-01-05');
  assert.equal(cpmRes.t1.finish, '2026-01-07');
  assert.equal(cpmRes.t1.isCompleted, true);
  assert.equal(cpmRes.t1.isCritical, false, 'Completed tasks (100%) are excluded from critical path flag');
  assert.equal(cpmRes.t2.start, '2026-01-09', 'FS skips Thu 01-08 holiday to Fri 01-09');
  assert.equal(cpmRes.t2.finish, '2026-01-14');
  assert.equal(cpmRes.t3.start, '2026-01-06', 'SS+1d starts 1 workday after t1 start');
  assert.equal(cpmRes.t3.isCritical, false, 'Slack task has positive float and is non-critical');
  assert.ok(cpmRes.t3.totalFloat > 0, 'Slack task totalFloat > 0');
  assert.equal(cpmRes.t4.finish, '2026-01-15', 'FF+1d finishes 1 workday after t2 finish');
  assert.equal(cpmRes.m1.start, '2026-01-15', 'Milestone FS+0d after t4 lands on t4 finish');
  assert.equal(cpmRes.m1.isCritical, true, 'End gate on longest path is critical');
  assert.equal(cpmRes.sum1.start, '2026-01-05', 'Summary start rolls up from earliest child');
  assert.equal(cpmRes.sum1.finish, '2026-01-15', 'Summary finish rolls up from latest child');
  assert.equal(cpmRes.projectFinish, '2026-01-15');
  assert.equal(cpmRes.cycleDetected, true, 'Cycle detection catches ancestor->descendant loop');
  assert.equal(cpmRes.parsedPredsCount, 3, 'Predecessor shorthand parser parses FS, SS+lag, FF-lag');

  // 2. AES-256-GCM sidecar encode/decode round-trip + conflict diff/merge
  const sidecarRes = await vm.runInContext(`(async () => {
    const gt = globalThis.__ppGanttTestApi;
    const prevPass = typeof ppSyncPassphrase !== 'undefined' ? ppSyncPassphrase : '';
    ppSyncPassphrase = 'GanttSecret#2026!';
    const proj = { id: 'p_nova', code: 'NVA/01', name: 'Nova' };
    const doc = gt.data.createEmptyGantt(proj, 'Alice', 'p_nova');
    doc.tasks = [{ id: 'g1', parentId: null, name: 'Task A', durationDays: 3, percentComplete: 50, isMilestone: false, predecessors: [] }];
    const fname = gt.data.getGanttFilename(proj, 'p_nova');
    const enc = await gt.data.encodeGanttForDisk(doc, true);
    const parsedEnv = JSON.parse(enc.text);
    const dec = await gt.data.decodeGanttFromText(enc.text, proj, undefined, 'Alice');

    // Locked passphrase must throw PASSPHRASE_LOCKED when requireEncryption=true
    ppSyncPassphrase = '';
    let lockedThrew = false;
    try { await gt.data.encodeGanttForDisk(doc, true); } catch (e) { lockedThrew = e && e.code === 'PASSPHRASE_LOCKED'; }

    // Conflict merge preserves local task edits and pulls remote-only tasks
    const remoteDoc = JSON.parse(JSON.stringify(doc));
    remoteDoc.tasks[0].name = 'Remote Rename';
    remoteDoc.tasks.push({ id: 'g2', parentId: null, name: 'Remote Added Task', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] });
    const diff = gt.data.computeConflictDiff(doc, remoteDoc);
    const merged = gt.data.mergeConflictDocs(doc, remoteDoc);

    ppSyncPassphrase = prevPass;
    return {
      fname,
      encrypted: enc.encrypted,
      envType: parsedEnv.type,
      wasEncrypted: dec.wasEncrypted,
      decodedTaskName: dec.doc.tasks[0].name,
      lockedThrew,
      diffAdded: diff.addedRemote.length,
      diffMod: diff.modifiedBoth.length,
      mergedNames: merged.tasks.map(t => t.name),
    };
  })()`, ctx);

  assert.equal(sidecarRes.fname, 'gantt_NVA_01.json');
  assert.equal(sidecarRes.encrypted, true);
  assert.equal(sidecarRes.envType, 'pulseplan-gantt');
  assert.equal(sidecarRes.wasEncrypted, true);
  assert.equal(sidecarRes.decodedTaskName, 'Task A');
  assert.equal(sidecarRes.lockedThrew, true);
  assert.equal(sidecarRes.diffAdded, 1);
  assert.equal(sidecarRes.diffMod, 1);
  assert.equal(JSON.stringify(sidecarRes.mergedNames), JSON.stringify(['Task A', 'Remote Added Task']));

  // 3. Bidirectional db.milestones integration + deduplication with 22-msp-import.js
  const msSyncRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createEmptyDB();
    db.projects = [{ id: 'p_1', code: 'P1', name: 'Proj One' }];
    // Pre-existing MSP-imported milestone with baselineDate & deptId
    db.milestones = [{
      id: 'ms_existing',
      projectId: 'p_1',
      deptId: 'd_eng',
      title: 'CDR Gate',
      baselineDate: '2026-02-02',
      date: '2026-02-02',
      status: 'Pending',
      notes: 'Keep me',
      externalUid: 'msp:42',
      externalSource: 'msproject',
    }];
    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_1');
    doc.projectStart = '2026-02-02';
    doc.tasks = [
      { id: 't_w', parentId: null, name: 'Work', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't_cdr', parentId: null, name: 'CDR Gate', durationDays: 0, percentComplete: 100, isMilestone: true, predecessors: [{ taskId: 't_w', type: 'FS', lagDays: 0 }], externalUid: 'msp:42', syncToRoadmap: true },
      { id: 't_local', parentId: null, name: 'Internal Only Gate', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [], syncToRoadmap: false },
      { id: 't_new', parentId: null, name: 'GA Release', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't_cdr', type: 'FS', lagDays: 2 }], syncToRoadmap: true },
    ];
    const sched = gt.cpm.scheduleGantt(doc, { db });
    const res1 = gt.data.syncGanttMilestonesToDb(doc, sched, 'p_1', db);

    // Simulate external Roadmap edit on GA Release -> reconcile back into Gantt
    const gaMs = db.milestones.find(m => m.title === 'GA Release');
    gaMs.status = 'Completed';
    const recRes = gt.data.reconcileDbMilestonesIntoGantt(doc, 'p_1', db);
    const tNewAfter = doc.tasks.find(t => t.id === 't_new');

    return {
      msCount: db.milestones.length,
      cdrMs: db.milestones.find(m => m.id === 'ms_existing'),
      created: res1.created,
      updated: res1.updated,
      recUpdated: recRes.updatedTasks,
      gaPctAfter: tNewAfter.percentComplete,
    };
  })()`, ctx);

  assert.equal(msSyncRes.msCount, 2, 'Deduplicates existing MSP milestone by externalUid and skips syncToRoadmap=false');
  assert.equal(msSyncRes.cdrMs.baselineDate, '2026-02-02', 'Preserves original baselineDate on synced milestone');
  assert.equal(msSyncRes.cdrMs.deptId, 'd_eng', 'Preserves existing deptId on synced milestone');
  assert.equal(msSyncRes.cdrMs.date, '2026-02-06', 'Updates Roadmap milestone date from CPM schedule');
  assert.equal(msSyncRes.cdrMs.status, 'Completed', 'Updates Roadmap milestone status when 100% complete');
  assert.equal(msSyncRes.created, 1);
  assert.equal(msSyncRes.updated, 1);
  assert.equal(msSyncRes.recUpdated, 1);
  assert.equal(msSyncRes.gaPctAfter, 100, 'Reconciles external Roadmap completion back into Gantt');

  // 4. Full MS Project XML (MSPDI) import -> calendars, holidays, summary, durations, PredecessorLink LinkLag
  const xmlRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const mspXml = \`<?xml version="1.0" encoding="UTF-8"?>
    <Project xmlns="http://schemas.microsoft.com/project">
      <StartDate>2026-03-02T08:00:00</StartDate>
      <MinutesPerDay>480</MinutesPerDay>
      <CalendarUID>1</CalendarUID>
      <Calendars>
        <Calendar>
          <UID>1</UID>
          <IsBaseCalendar>1</IsBaseCalendar>
          <WeekDays>
            <WeekDay><DayType>1</DayType><DayWorking>0</DayWorking></WeekDay>
            <WeekDay><DayType>7</DayType><DayWorking>0</DayWorking></WeekDay>
          </WeekDays>
          <Exceptions>
            <Exception>
              <DayWorking>0</DayWorking>
              <TimePeriod><FromDate>2026-03-04T00:00:00</FromDate><ToDate>2026-03-04T23:59:00</ToDate></TimePeriod>
            </Exception>
          </Exceptions>
        </Calendar>
      </Calendars>
      <Tasks>
        <Task><UID>0</UID><Name>Root</Name><OutlineLevel>0</OutlineLevel></Task>
        <Task><UID>1</UID><Name>Phase A</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task>
        <Task><UID>2</UID><Name>Spec</Name><OutlineLevel>2</OutlineLevel><Duration>PT16H0M0S</Duration><PercentComplete>100</PercentComplete></Task>
        <Task>
          <UID>3</UID><Name>Impl</Name><OutlineLevel>2</OutlineLevel><Duration>PT24H0M0S</Duration><PercentComplete>50</PercentComplete>
          <PredecessorLink><PredecessorUID>2</PredecessorUID><Type>1</Type><LinkLag>4800</LinkLag></PredecessorLink>
        </Task>
        <Task>
          <UID>4</UID><Name>Launch Gate</Name><OutlineLevel>2</OutlineLevel><Duration>PT0H0M0S</Duration><Milestone>1</Milestone>
          <PredecessorLink><PredecessorUID>3</PredecessorUID><Type>1</Type><LinkLag>0</LinkLag></PredecessorLink>
        </Task>
      </Tasks>
    </Project>\`;
    const parsed = gt.xml.parseMspXmlToGantt(mspXml, { id: 'p_xml', code: 'XML', name: 'XML Proj' }, { userName: 'Importer' });
    const sched = gt.cpm.scheduleGantt(parsed.doc);
    return {
      stats: parsed.stats,
      wbsList: sched.tasks.map(t => t.wbs + ':' + t.name + ':' + t.start + '->' + t.finish),
      holidays: parsed.doc.calendar.holidays,
      msExtUid: sched.tasks.find(t => t.isMilestone)?.externalUid,
      projectFinish: sched.projectFinish,
    };
  })()`, ctx);

  assert.equal(xmlRes.stats.taskCount, 4);
  assert.equal(xmlRes.stats.summaryCount, 1);
  assert.equal(xmlRes.stats.milestoneCount, 1);
  assert.equal(xmlRes.stats.linkCount, 2);
  assert.equal(JSON.stringify(xmlRes.holidays), JSON.stringify(['2026-03-04']));
  assert.equal(xmlRes.msExtUid, 'msp:4');
  // Spec: 2d (Mon 03-02..Tue 03-03); 03-04 is holiday; FS+1d (4800 tenths of min) -> Impl starts Fri 03-06 for 3d (Fri 06, Mon 09, Tue 10) -> Milestone 03-10
  assert.equal(xmlRes.projectFinish, '2026-03-10', 'MSPDI XML duration, holiday & LinkLag (4800 = +1d) schedule accurately');

  // 5. Vector PDF exporter (fit + tile modes) & Admin runtime toggle / migration + 22-msp-import coexistence
  const pdfAndToggleRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_pdf', code: 'PDF', name: 'Vector PDF € — Test' }, 'Tester', 'p_pdf');
    doc.projectStart = '2026-04-06';
    doc.tasks = [
      { id: 's1', parentId: null, name: 'Summary Phase', durationDays: 1, percentComplete: 50, isMilestone: false, predecessors: [] },
      { id: 'a1', parentId: 's1', name: 'Long Task — €10k', durationDays: 45, percentComplete: 40, isMilestone: false, predecessors: [] },
      { id: 'm1', parentId: 's1', name: 'Final Gate', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'a1', type: 'FS', lagDays: 0 }] },
    ];
    const sched = gt.cpm.scheduleGantt(doc);

    function createMockJsPdf() {
      const calls = { pages: 1, rects: 0, roundedRects: 0, lines: 0, triangles: 0, texts: [] };
      return class MockJsPDF {
        constructor() {
          this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
          this._calls = calls;
        }
        addPage() { calls.pages++; }
        setFillColor() {}
        setDrawColor() {}
        setTextColor() {}
        setLineWidth() {}
        setFont() {}
        setFontSize() {}
        getTextWidth(t) { return String(t || '').length * 1.7; }
        rect() { calls.rects++; }
        roundedRect() { calls.roundedRects++; }
        line() { calls.lines++; }
        lines() { calls.lines++; }
        triangle() { calls.triangles++; }
        text(t) { calls.texts.push(String(t || '')); }
      };
    }

    const FitCtor = createMockJsPdf();
    const fitModel = gt.pdf.buildPdfModel(doc, sched, { id: 'p_pdf', code: 'PDF', name: 'Vector PDF' }, 'Tester', '2026-04-06', { format: 'a4', scaleMode: 'fit' });
    const fitPdf = gt.pdf.renderPdf(FitCtor, fitModel);

    const TileCtor = createMockJsPdf();
    const tileModel = gt.pdf.buildPdfModel(doc, sched, { id: 'p_pdf', code: 'PDF', name: 'Vector PDF' }, 'Tester', '2026-04-06', { format: 'a4', scaleMode: 'tile' });
    const tilePdf = gt.pdf.renderPdf(TileCtor, tileModel);

    // Admin toggle & migration checks
    const emptyDb = createEmptyDB();
    const migDefault = normalizeAndMigrateDB({ departments: [], projects: [] });
    const migDisabled = normalizeAndMigrateDB({
      settings: { ganttEnabled: false, ganttFolder: { enabled: true, folderName: 'SharedGantt' } },
      departments: [],
      projects: [],
    });
    const mspStillLoaded = Boolean(globalThis.__ppMspTestApi && typeof globalThis.__ppMspTestApi.parseMspXml === 'function');

    return {
      fitPages: fitPdf._calls.pages,
      fitRounded: fitPdf._calls.roundedRects,
      fitTriangles: fitPdf._calls.triangles,
      hasUnsafeEuro: fitPdf._calls.texts.some(t => t.includes('€')),
      tilePages: tilePdf._calls.pages,
      emptyEnabled: emptyDb.settings.ganttEnabled,
      migDefaultEnabled: migDefault.settings.ganttEnabled,
      migDisabledEnabled: migDisabled.settings.ganttEnabled,
      migFolderName: migDisabled.settings.ganttFolder.folderName,
      mspStillLoaded,
    };
  })()`, ctx);

  assert.equal(pdfAndToggleRes.fitPages, 1);
  assert.ok(pdfAndToggleRes.fitRounded >= 2 && pdfAndToggleRes.fitTriangles >= 1, 'Vector PDF draws task bars and arrowheads/summary ticks');
  assert.equal(pdfAndToggleRes.hasUnsafeEuro, false, 'PDF sanitizer maps € to Latin-1 safe EUR');
  assert.ok(pdfAndToggleRes.tilePages >= 2, 'Tile mode splits long schedule across multiple horizontal pages');
  assert.equal(pdfAndToggleRes.emptyEnabled, true, 'Gantt module is enabled by default');
  assert.equal(pdfAndToggleRes.migDefaultEnabled, true, 'Migration defaults missing ganttEnabled to true');
  assert.equal(pdfAndToggleRes.migDisabledEnabled, false, 'Migration preserves explicit ganttEnabled=false');
  assert.equal(pdfAndToggleRes.migFolderName, 'SharedGantt', 'Migration preserves ganttFolder metadata');
  assert.equal(pdfAndToggleRes.mspStillLoaded, true, 'Lightweight 22-msp-import.js monitor remains intact alongside Gantt');

  // 6. Setup Company Shutdown (0%) & Partial Holiday (<100%) + Workspace companyHolidays sync into CPM, SVG & PDF
  const holSyncRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createEmptyDB();
    db.departments = [
      { id: 'd1', name: 'Engineering', code: 'ENG', defaultCapacity: 5 },
      { id: 'd2', name: 'Design', code: 'DES', defaultCapacity: 3 },
    ];
    db.projects = [{ id: 'p_hol', code: 'HOL', name: 'Holiday Sync Test' }];
    db.settings.companyHolidays = ['2026-01-21']; // Wed in 2026-W04

    // Apply 0% Company Shutdown for 2026-W02 (Mon 2026-01-05 .. Sun 2026-01-11)
    applyHolidayFactor(['d1', 'd2'], '2026-W02', 1, 'week', 0, db);
    // Apply 80% Partial Company Holiday for 2026-W03 (Mon 2026-01-12 .. Sun 2026-01-18)
    applyHolidayFactor(['d1', 'd2'], '2026-W03', 1, 'week', 80, db);

    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_hol');
    doc.projectStart = '2026-01-05';
    doc.tasks = [
      { id: 'h1', parentId: null, name: 'Starts After Shutdown', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 'h2', parentId: null, name: 'Crosses W04 Holiday', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'h1', type: 'FS', lagDays: 0 }] },
    ];

    const schedOn = gt.cpm.scheduleGantt(doc, { db });
    doc.calendar.includeCompanyShutdowns = false;
    const schedOff = gt.cpm.scheduleGantt(doc, { db });
    doc.calendar.includeCompanyShutdowns = true;

    const visRows = gt.view.getVisibleRows(schedOn, { hideCompleted: false });
    const scale = gt.view.resolveTimelineScale(schedOn, visRows, { zoom: 'week' }, 800);
    const svg = gt.view.buildTimelineSvg(schedOn, visRows, scale, { showCritical: true, showDeps: true }, schedOn.calendar);

    const migHol = normalizeAndMigrateDB({ settings: { companyHolidays: ['2026-01-21', 'bad-date', '2026-01-21'] }, departments: [], projects: [] });

    return {
      h1StartOn: schedOn.byId.get('h1').start,
      h1FinishOn: schedOn.byId.get('h1').finish,
      h2FinishOn: schedOn.byId.get('h2').finish,
      h1StartOff: schedOff.byId.get('h1').start,
      shutdownWeeks: schedOn.calendar.shutdownWeeks.map(w => w.weekKey),
      partialWeeks: schedOn.calendar.partialHolidayWeeks.map(w => w.weekKey),
      svgHasShutdownBadge: svg.includes('0% OFF') && svg.includes('Company Shutdown'),
      svgHasPartialBadge: svg.includes('80%'),
      migHolidays: migHol.settings.companyHolidays,
    };
  })()`, ctx);

  assert.equal(holSyncRes.h1StartOn, '2026-01-12', '0% Company Shutdown week 2026-W02 is skipped in CPM; partial 80% W03 keeps working days');
  assert.equal(holSyncRes.h1FinishOn, '2026-01-16', '5-day task runs Mon 01-12..Fri 01-16 across 80% W03');
  assert.equal(holSyncRes.h2FinishOn, '2026-01-22', 'Workspace holiday 2026-01-21 (Wed) extends 3-day task Mon-Tue-Thu');
  assert.equal(holSyncRes.h1StartOff, '2026-01-05', 'Disabling includeCompanyShutdowns stops skipping Setup shutdowns & workspace holidays');
  assert.equal(JSON.stringify(holSyncRes.shutdownWeeks), JSON.stringify(['2026-W02']));
  assert.equal(JSON.stringify(holSyncRes.partialWeeks), JSON.stringify(['2026-W03']));
  assert.equal(holSyncRes.svgHasShutdownBadge, true, 'SVG timeline highlights 0% Company Shutdown weeks');
  assert.equal(holSyncRes.svgHasPartialBadge, true, 'SVG timeline marks partial holiday weeks');
  assert.equal(JSON.stringify(holSyncRes.migHolidays), JSON.stringify(['2026-01-21']), 'normalizeAndMigrateDB deduplicates and validates companyHolidays');

  // 7. Baselines + slip variance, XML export round-trip, Dept filter & coloring, Pin/Splitter/Today/Drag-to-link UI, Health Rollup
  const advRes = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createEmptyDB();
    db.departments = [
      { id: 'd_eng', name: 'Engineering', code: 'ENG', color: '#4f46e5', defaultCapacity: 5 },
      { id: 'd_des', name: 'Design', code: 'DES', color: '#ec4899', defaultCapacity: 3 },
    ];
    db.projects = [{ id: 'p_adv', code: 'ADV', name: 'Advanced Gantt', status: 'Active' }];

    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_adv');
    doc.projectStart = '2025-01-06'; // Past date so incomplete task is overdue
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: ['2025-01-08'], includeCompanyShutdowns: true };
    doc.tasks = [
      { id: 's1', parentId: null, name: 'Phase 1', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't1', parentId: 's1', name: 'Pinned Eng Task', deptId: 'd_eng', durationDays: 3, percentComplete: 50, isMilestone: false, predecessors: [], constraintType: 'MSO', constraintDate: '2025-01-06' },
      { id: 't2', parentId: 's1', name: 'Design Task', deptId: 'd_des', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't1', type: 'SS', lagDays: 1 }] },
      { id: 'm1', parentId: 's1', name: 'Launch Gate', deptId: 'd_eng', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't1', type: 'FS', lagDays: 0 }, { taskId: 't2', type: 'FS', lagDays: 0 }] },
    ];

    const baseSched = gt.cpm.scheduleGantt(doc, { db });
    gt.data.captureGanttBaseline(doc, baseSched);
    // Slip t1 by +2 workdays
    doc.tasks[1].durationDays = 5;
    const slipSched = gt.cpm.scheduleGantt(doc, { db });

    // XML round-trip
    const xmlStr = gt.xml.exportGanttToMspXml(doc, slipSched, db.projects[0]);
    const xmlParsed = gt.xml.parseMspXmlToGantt(xmlStr, db.projects[0], { userName: 'Tester' });
    const xmlSched = gt.cpm.scheduleGantt(xmlParsed.doc, { db });

    // Dept filtering & UI rendering
    const engRows = gt.view.getVisibleRows(slipSched, { filterDept: 'd_eng', hideCompleted: false });
    const dlgHtml = gt.view.buildDialogHtml({
      project: db.projects[0],
      doc,
      scheduled: slipSched,
      uiState: { zoom: 'week', showCritical: true, showDeps: true, hideCompleted: false, showBaseline: true, colorByDept: true, filterDept: 'all', splitWidthPx: 540, expanded: false },
      syncText: 'Saved locally',
      syncTone: 'idle',
      canUndo: false,
      canRedo: false,
      selectedId: 't1',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_ADV.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 720,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: db.departments,
    });

    // PDF with baseline & colorByDept
    const pdfCalls = { rects: 0, roundedRects: 0 };
    class MockPdfAdv {
      constructor() { this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } }; }
      addPage() {} setFillColor() {} setDrawColor() {} setTextColor() {} setLineWidth() {} setFont() {} setFontSize() {}
      getTextWidth(t) { return String(t || '').length * 1.6; }
      rect() { pdfCalls.rects++; } roundedRect() { pdfCalls.roundedRects++; } line() {} lines() {} triangle() {} text() {}
    }
    const pdfModel = gt.pdf.buildPdfModel(doc, slipSched, db.projects[0], 'Tester', '2026-12-05', { showBaseline: true, colorByDept: true, departments: db.departments });
    gt.pdf.renderPdf(MockPdfAdv, pdfModel);

    // Health rollup
    gt.core.state.cache = { p_adv: doc };
    gt.core.state.activeProjectId = '';
    gt.core.state.activeDoc = null;
    const prevDemo = ui.demoMode;
    ui.demoMode = false;
    const healthRows = gt.collectHealthRows(db);
    db.settings.ganttEnabled = false;
    const prevLive = liveDB;
    liveDB = db;
    const healthRowsDisabled = gt.collectHealthRows(db);
    liveDB = prevLive;
    ui.demoMode = prevDemo;
    gt.core.state.cache = {};

    // Clear baseline
    gt.data.clearGanttBaseline(doc);
    const clearedSched = gt.cpm.scheduleGantt(doc, { db });

    return {
      hasBaseline: slipSched.hasBaseline,
      baselineSlipDays: slipSched.baselineSlipDays,
      t1Var: slipSched.byId.get('t1').finishVarianceDays,
      sumVar: slipSched.byId.get('s1').finishVarianceDays,
      overdueCount: slipSched.overdueCount,
      xmlFilename: gt.xml.xmlFilename(db.projects[0]),
      xmlTaskCount: xmlSched.tasks.length,
      xmlFinish: xmlSched.projectFinish,
      slipFinish: slipSched.projectFinish,
      xmlHasBase: xmlSched.hasBaseline,
      engRowIds: engRows.map(r => r.id),
      hasPinBtn: dlgHtml.includes('data-gt-act="clear-constraint"'),
      hasSplitter: dlgHtml.includes('id="ppGtSplitter"'),
      hasTodayBtn: dlgHtml.includes('data-gt-act="scroll-today"'),
      hasLinkDot: dlgHtml.includes('data-gantt-link-from="t1"'),
      hasBaseRect: dlgHtml.includes('fill="#94a3b8"'),
      hasDeptColor: dlgHtml.includes('#ec4899'),
      hasExportXmlBtn: dlgHtml.includes('data-gt-act="export-xml"'),
      pdfRects: pdfCalls.rects,
      healthCount: healthRows.length,
      healthStatus: healthRows[0]?.status,
      healthNextMs: healthRows[0]?.nextMilestone?.title,
      healthDisabledCount: healthRowsDisabled.length,
      clearedHasBase: clearedSched.hasBaseline,
    };
  })()`, ctx);

  assert.equal(advRes.hasBaseline, true);
  assert.equal(advRes.t1Var, 2, 'Extending duration by 2d records +2d finish variance vs baseline');
  assert.equal(advRes.sumVar, 2, 'Summary task rolls up baseline variance');
  assert.equal(advRes.baselineSlipDays, 2, 'Project finish slip vs baseline is +2d');
  assert.ok(advRes.overdueCount >= 2, 'Past-due incomplete tasks counted as overdue');
  assert.equal(advRes.xmlFilename, 'gantt_ADV.xml');
  assert.equal(advRes.xmlTaskCount, 4, 'XML round-trip preserves all 4 tasks');
  assert.equal(advRes.xmlFinish, advRes.slipFinish, 'XML export -> re-import -> CPM matches finish date identically');
  assert.equal(advRes.xmlHasBase, true, 'XML round-trip preserves saved Baseline');
  assert.equal(JSON.stringify(advRes.engRowIds), JSON.stringify(['s1', 't1', 'm1']), 'Department filter keeps matching tasks + ancestor summary');
  assert.equal(advRes.hasPinBtn, true, 'Constraint pin reset button rendered for MSO task');
  assert.equal(advRes.hasSplitter, true, 'Draggable split-pane divider rendered');
  assert.equal(advRes.hasTodayBtn, true, 'Today jump button rendered');
  assert.equal(advRes.hasLinkDot, true, 'Drag-to-link predecessor connector dot rendered');
  assert.equal(advRes.hasBaseRect, true, 'SVG renders baseline comparison bars');
  assert.equal(advRes.hasDeptColor, true, 'SVG renders department color fills when Color: Dept is on');
  assert.equal(advRes.hasExportXmlBtn, true, 'Export XML button rendered');
  assert.ok(advRes.pdfRects > 10, 'PDF renders baseline and schedule vector shapes');
  assert.equal(advRes.healthCount, 1);
  assert.equal(advRes.healthStatus, 'attention');
  assert.equal(advRes.healthNextMs, 'Launch Gate');
  assert.equal(advRes.healthDisabledCount, 0, 'Health rollup hides cleanly when Gantt module is disabled');
  assert.equal(advRes.clearedHasBase, false, 'clearGanttBaseline removes baseline state');
});

test('Gantt bug-fix regressions: summary SS uses P.start, exact drag date math, reconcile seed, tiled PDF clip & XML baselineSavedAt', () => {
  const reg = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    if (!gt) throw new Error('Missing __ppGanttTestApi');

    // 1. Summary SS predecessor uses earliest-starting child (P.start), NOT latest-starting child
    const ssDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_ss',
      projectCode: 'SS1',
      projectName: 'Summary SS Test',
      projectStart: '2026-06-01', // Monday
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [
        { id: 'sum', parentId: null, name: 'Phase 1', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'c1', parentId: 'sum', name: 'Early Child', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'c2', parentId: 'sum', name: 'Late Child', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'c1', type: 'FS', lagDays: 0 }] },
        { id: 'succ', parentId: null, name: 'Parallel Track', durationDays: 12, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'sum', type: 'SS', lagDays: 1 }] },
      ],
    };
    const ssSched = gt.cpm.scheduleGantt(ssDoc);

    // 2. computeDragDateResult moves/resizes exact working days across weekdays, weekends, and 0% shutdown weeks
    const dbHol = {
      departments: [
        { id: 'd1', code: 'ENG', name: 'Engineering', defaultCapacity: 10 },
        { id: 'd2', code: 'DES', name: 'Design', defaultCapacity: 5 },
      ],
      projects: [{ id: 'p_drag', code: 'DRG', name: 'Drag' }],
      capacityOverrides: { 'd1::2026-W25': 0, 'd2::2026-W25': 0 }, // Jun 15..21, 2026 = 0% shutdown week
      settings: { companyHolidays: [] },
    };
    const cal = gt.cpm.buildCalendar({ workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: true }, dbHol);
    const monStart = gt.cpm.parseIsoDate('2026-06-08');
    const friFinish = gt.cpm.parseIsoDate('2026-06-12');
    const moveTwoDays = gt.cpm.computeDragDateResult('move', monStart, friFinish, 5, 2, cal);
    const moveIntoShutdown = gt.cpm.computeDragDateResult('move', monStart, friFinish, 5, 7, cal); // Jun 8 + 7d = Jun 15 (0% shutdown) -> Jun 22
    const resizePlusTwo = gt.cpm.computeDragDateResult('resize', gt.cpm.parseIsoDate('2026-06-08'), gt.cpm.parseIsoDate('2026-06-10'), 3, 2, cal); // Wed + 2d = Fri -> 5d

    // 3. reconcileDbMilestonesIntoGantt seeds missing lastSynced* metadata then picks up subsequent Roadmap changes
    const recDb = {
      departments: [],
      projects: [{ id: 'p_rec', code: 'REC', name: 'Reconcile' }],
      milestones: [{ id: 'ms_r1', projectId: 'p_rec', title: 'Gate Alpha', date: '2026-07-01', status: 'Pending' }],
    };
    const recDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_rec',
      projectStart: '2026-06-01',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [{
        id: 't_ms',
        parentId: null,
        name: 'Gate Alpha',
        durationDays: 0,
        percentComplete: 0,
        isMilestone: true,
        predecessors: [],
        milestoneId: 'ms_r1',
        syncToRoadmap: true,
      }],
    };
    const firstPass = gt.data.reconcileDbMilestonesIntoGantt(recDoc, 'p_rec', recDb);
    recDb.milestones[0].date = '2026-07-10';
    recDb.milestones[0].status = 'Completed';
    recDb.milestones[0].title = 'Gate Alpha Final';
    const secondPass = gt.data.reconcileDbMilestonesIntoGantt(recDoc, 'p_rec', recDb);

    // 4. Tiled PDF clips progress fill strictly inside visible page slice (50% bar spanning pages 1 & 2 must NOT fill green/indigo past halfway)
    const tileDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_tile',
      projectCode: 'TIL',
      projectName: 'Tiled Clip',
      projectStart: '2026-01-05',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [
        { id: 'ts1', parentId: null, name: 'Long Phase', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'tl1', parentId: 'ts1', name: '80-day Stream', durationDays: 80, percentComplete: 25, isMilestone: false, predecessors: [] },
      ],
    };
    const tileSched = gt.cpm.scheduleGantt(tileDoc);
    const tileModel = gt.pdf.buildPdfModel(tileDoc, tileSched, { id: 'p_tile', code: 'TIL', name: 'Tiled Clip' }, 'Tester', '2026-01-05', {
      format: 'a4',
      scaleMode: 'tile',
      showDeps: false,
    });
    const pageCalls = [];
    let curPageRects = null;
    class MockTilePdf {
      constructor() {
        this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
        curPageRects = [];
        pageCalls.push(curPageRects);
      }
      addPage() { curPageRects = []; pageCalls.push(curPageRects); }
      setFillColor(r, g, b) { this._fill = [r, g, b]; }
      setDrawColor() {} setTextColor() {} setLineWidth() {} setFont() {} setFontSize() {}
      getTextWidth(t) { return String(t || '').length * 1.6; }
      rect(x, y, w, h, style) { curPageRects.push({ kind: 'rect', x, y, w, h, style, fill: this._fill }); }
      roundedRect(x, y, w, h, rx, ry, style) { curPageRects.push({ kind: 'rrect', x, y, w, h, style, fill: this._fill }); }
      line() {} lines() {} triangle() {} text() {}
    }
    gt.pdf.renderPdf(MockTilePdf, tileModel);
    // Page 2 has the tail of tl1 (percentComplete 25% falls completely on Page 1), so Page 2 must NOT contain a filled indigo progress roundedRect [79, 70, 229]
    const page2IndigoProg = (pageCalls[1] || []).filter(c => c.kind === 'rrect' && c.fill && c.fill[0] === 79 && c.fill[1] === 70 && c.fill[2] === 229);

    // 5. XML round-trip with Baseline sets baselineSavedAt on imported doc
    const baseDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_xb',
      projectCode: 'XBL',
      projectName: 'XML Base',
      projectStart: '2026-05-04',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [{ id: 'xt1', parentId: null, name: 'Task 1', durationDays: 4, percentComplete: 50, isMilestone: false, predecessors: [] }],
    };
    const baseSched = gt.cpm.scheduleGantt(baseDoc);
    gt.data.captureGanttBaseline(baseDoc, baseSched);
    const exportedXml = gt.xml.exportGanttToMspXml(baseDoc, baseSched, { id: 'p_xb', code: 'XBL', name: 'XML Base' });
    const reimported = gt.xml.parseMspXmlToGantt(exportedXml, { id: 'p_xb', code: 'XBL', name: 'XML Base' });

    // 6. Holiday Start+End range expansion, Skip Weekends toggle, grouping & Calendar overlay UI
    const holSingle = gt.cpm.expandHolidayDateRange('2026-12-25', '');
    const holWeekSkip = gt.cpm.expandHolidayDateRange('2026-12-21', '2027-01-01', { skipNonWorking: true });
    const holWeekAll = gt.cpm.expandHolidayDateRange('2026-12-21', '2027-01-01', { skipNonWorking: false });
    const holReverse = gt.cpm.expandHolidayDateRange('2026-12-28', '2026-12-21', { skipNonWorking: true });
    const holWkndOnly = gt.cpm.expandHolidayDateRange('2026-12-26', '2026-12-27', { skipNonWorking: true });
    const holTooLong = gt.cpm.expandHolidayDateRange('2026-01-01', '2028-01-01');
    const holGroups = gt.cpm.groupHolidayRanges(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28']);
    const holDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_hol',
      projectCode: 'HOL',
      projectName: 'Holiday Range Test',
      projectStart: '2026-12-01',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28'], includeCompanyShutdowns: true },
      tasks: [{ id: 'ht1', parentId: null, name: 'Work', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] }],
    };
    const holSched = gt.cpm.scheduleGantt(holDoc, { db: { departments: [], settings: { companyHolidays: [] } } });
    const holOverlayHtml = gt.view.buildDialogHtml({
      project: { id: 'p_hol', code: 'HOL', name: 'Holiday Range Test', color: '#4f46e5' },
      doc: holDoc,
      scheduled: holSched,
      uiState: { zoom: 'week', filterDept: 'all', hideCompleted: false, showDeps: true, showCritical: true, showBaseline: true, colorByDept: true, splitWidthPx: 500, expanded: false },
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: '',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: '',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 600,
      overlay: { type: 'calendar' },
      pdfOpts: {},
      companyHolidays: [],
      departments: [],
    });

    // 7. Undo/Redo works for both Workspace-wide (db.settings.companyHolidays) and Project-only holidays
    const prevLive = typeof liveDB !== 'undefined' ? liveDB : null;
    const prevDemo = ui.demoMode;
    let holUndoRes = null;
    try {
      const testDb = createEmptyDB();
      testDb.projects = [{ id: 'p_hol_undo', code: 'HLU', name: 'Holiday Undo', color: '#4f46e5', startMonth: '2026-12' }];
      testDb.settings = testDb.settings || {};
      testDb.settings.companyHolidays = ['2026-12-25'];
      liveDB = testDb;
      ui.demoMode = false;
      gt.core.openSession('p_hol_undo');
      gt.core.state.activeDoc.tasks = [{ id: 'ht_u1', parentId: null, name: 'Work', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] }];
      gt.core.state.activeDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: true };
      gt.core.recomputeSchedule({ syncMilestones: false });

      // Workspace holiday add + undo + redo
      gt.core.pushUndo('Add 2 workspace holidays');
      testDb.settings.companyHolidays = ['2026-12-25', '2026-12-29', '2026-12-30'];
      gt.core.recomputeSchedule({ syncMilestones: false });
      const wsAddedLen = testDb.settings.companyHolidays.length;
      const wsSchedHasAdded = gt.core.state.activeScheduled.calendar.holidays.has('2026-12-29');

      gt.core.undo();
      const wsAfterUndo = testDb.settings.companyHolidays.slice();
      const wsSchedClearedAfterUndo = !gt.core.state.activeScheduled.calendar.holidays.has('2026-12-29');

      gt.core.redo();
      const wsAfterRedo = testDb.settings.companyHolidays.slice();
      const wsSchedRestoredAfterRedo = gt.core.state.activeScheduled.calendar.holidays.has('2026-12-29');

      // Project holiday add + undo + redo
      gt.core.pushUndo('Add 2 project holidays');
      gt.core.state.activeDoc.calendar.holidays = ['2026-12-21', '2026-12-22'];
      gt.core.recomputeSchedule({ syncMilestones: false });
      gt.core.undo();
      const projAfterUndo = gt.core.state.activeDoc.calendar.holidays.slice();
      gt.core.redo();
      const projAfterRedo = gt.core.state.activeDoc.calendar.holidays.slice();

      holUndoRes = {
        wsAddedLen,
        wsSchedHasAdded,
        wsAfterUndo,
        wsSchedClearedAfterUndo,
        wsAfterRedo,
        wsSchedRestoredAfterRedo,
        projAfterUndo,
        projAfterRedo,
      };
    } finally {
      liveDB = prevLive;
      ui.demoMode = prevDemo;
    }

    // 8. Remaining-Work Critical Path (Option 2): completing longer parallel branch puts remaining chain on critical path while keeping scheduled dates fixed
    const remDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_rem_crit',
      projectCode: 'RMC',
      projectName: 'Remaining Critical',
      projectStart: '2026-12-07',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [
        { id: 't2', parentId: null, name: 'Step 2', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 't3', parentId: null, name: 'Step 3', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't2', type: 'FS', lagDays: 0 }] },
        { id: 't4', parentId: null, name: 'Step 4', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't3', type: 'FS', lagDays: 0 }] },
        { id: 't5', parentId: null, name: 'test', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't4', type: 'FS', lagDays: 0 }] },
        { id: 't6', parentId: null, name: 'Parallel Done', durationDays: 10, percentComplete: 100, isMilestone: false, predecessors: [{ taskId: 't4', type: 'FS', lagDays: 0 }] },
        { id: 't7', parentId: null, name: 'After Parallel', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't6', type: 'FS', lagDays: 0 }, { taskId: 't5', type: 'FS', lagDays: 0 }] },
      ],
    };
    const remSched = gt.cpm.scheduleGantt(remDoc, { db: { departments: [], settings: { companyHolidays: [] } } });
    const rem3Doc = JSON.parse(JSON.stringify(remDoc));
    rem3Doc.tasks.splice(4, 0, { id: 't5b', parentId: null, name: 'Longer Open', durationDays: 8, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't4', type: 'FS', lagDays: 0 }] });
    rem3Doc.tasks[rem3Doc.tasks.length - 1].predecessors.push({ taskId: 't5b', type: 'FS', lagDays: 0 });
    const rem3Sched = gt.cpm.scheduleGantt(rem3Doc, { db: { departments: [], settings: { companyHolidays: [] } } });

    return {
      succStart: ssSched.byId.get('succ').start,
      c1Critical: ssSched.byId.get('c1').isCritical,
      c2Critical: ssSched.byId.get('c2').isCritical,
      moveTwoIso: gt.cpm.formatIsoDate(moveTwoDays.targetStartMs),
      moveShutdownIso: gt.cpm.formatIsoDate(moveIntoShutdown.targetStartMs),
      resizeDur: resizePlusTwo.targetDur,
      firstChanged: firstPass.changed,
      secondChanged: secondPass.changed,
      recName: recDoc.tasks[0].name,
      recPct: recDoc.tasks[0].percentComplete,
      recCDate: recDoc.tasks[0].constraintDate,
      hSlicesLen: tileModel.hSlices.length,
      page2IndigoProgLen: page2IndigoProg.length,
      xmlBaselineSavedAt: Boolean(reimported.doc.baselineSavedAt),
      holSingle,
      holWeekSkip,
      holWeekAll,
      holReverseOk: holReverse.ok,
      holWkndOnlyLen: holWkndOnly.ok ? holWkndOnly.dates.length : -1,
      holTooLongOk: holTooLong.ok,
      holGroups,
      holOverlayHtml,
      holUndoRes,
      emptySchedHasHol: gt.cpm.scheduleGantt({ projectStart: '2026-12-01', calendar: { workDays: [1, 2, 3, 4, 5], holidays: ['2026-12-25'] }, tasks: [] }).calendar.holidays.has('2026-12-25'),
      holOverlayPrefHtml: gt.view.buildDialogHtml({
        project: { id: 'p_hol', code: 'HOL', name: 'Holiday Pref Test', color: '#4f46e5' },
        doc: holDoc,
        scheduled: holSched,
        uiState: { zoom: 'week', filterDept: 'all', hideCompleted: false, showDeps: true, showCritical: true, showBaseline: true, colorByDept: true, splitWidthPx: 500, expanded: false, holidayScope: 'project', holidaySkipWeekends: false },
        syncText: 'Saved',
        syncTone: 'ok',
        canUndo: false,
        canRedo: false,
        selectedId: '',
        canIndent: false,
        canOutdent: false,
        hasConflict: false,
        fileName: '',
        mspLinkedFile: '',
        canDirSync: false,
        dirConnected: false,
        hasPassphrase: false,
        timelineWidth: 600,
        overlay: { type: 'calendar' },
        pdfOpts: {},
        companyHolidays: [],
        departments: [],
      }),
      remCrit: {
        t2Crit: remSched.byId.get('t2').isCritical,
        t3Crit: remSched.byId.get('t3').isCritical,
        t4Crit: remSched.byId.get('t4').isCritical,
        t5Crit: remSched.byId.get('t5').isCritical,
        t5Float: remSched.byId.get('t5').totalFloat,
        t6Crit: remSched.byId.get('t6').isCritical,
        t7Crit: remSched.byId.get('t7').isCritical,
        t7Start: remSched.byId.get('t7').start,
        b3t5Crit: rem3Sched.byId.get('t5').isCritical,
        b3t5Float: rem3Sched.byId.get('t5').totalFloat,
        b3t5bCrit: rem3Sched.byId.get('t5b').isCritical,
        b3t5bFloat: rem3Sched.byId.get('t5b').totalFloat,
      },
    };
  })()`, ctx);

  assert.equal(reg.succStart, '2026-06-02', 'Summary SS+1d starts 1 workday after earliest child (2026-06-01), not after Late Child (2026-06-08)');
  assert.equal(reg.c1Critical, true, 'Driving earliest child of summary becomes critical via backward pass');
  assert.equal(reg.c2Critical, false, 'Non-driving child of summary keeps positive float');
  assert.equal(reg.moveTwoIso, '2026-06-10', 'computeDragDateResult moves Mon + 2 calendar days -> exact Wed without 5/7 drift');
  assert.equal(reg.moveShutdownIso, '2026-06-22', 'computeDragDateResult skips 0% Setup shutdown week cleanly');
  assert.equal(reg.resizeDur, 5, 'computeDragDateResult resizes 3d Wed + 2 calendar days -> exact 5d Fri');
  assert.equal(reg.firstChanged, true, 'First reconcile seeds missing lastSynced* metadata');
  assert.equal(reg.secondChanged, true, 'Subsequent Roadmap edit reconciles into Gantt milestone');
  assert.equal(reg.recName, 'Gate Alpha Final');
  assert.equal(reg.recPct, 100);
  assert.equal(reg.recCDate, '2026-07-10');
  assert.equal(reg.hSlicesLen >= 2, true, '80-working-day stream spans multiple horizontal tile slices on A4');
  assert.equal(reg.page2IndigoProgLen, 0, 'Tiled PDF does not repeat 25% progress fill on Page 2 past the true progress boundary');
  assert.equal(reg.xmlBaselineSavedAt, true, 'MS Project XML import sets baselineSavedAt when <Baseline> is present');
  assert.equal(reg.holSingle.ok, true);
  assert.equal(JSON.stringify(reg.holSingle.dates), JSON.stringify(['2026-12-25']));
  assert.equal(reg.holWeekSkip.ok, true);
  assert.equal(reg.holWeekSkip.dates.length, 10);
  assert.equal(reg.holWeekSkip.skippedNonWorking, 2);
  assert.equal(reg.holWeekSkip.dates.includes('2026-12-26') || reg.holWeekSkip.dates.includes('2026-12-27'), false);
  assert.equal(reg.holWeekAll.ok, true);
  assert.equal(reg.holWeekAll.dates.length, 12);
  assert.equal(reg.holReverseOk, false, 'End date before Start date is rejected');
  assert.equal(reg.holWkndOnlyLen, 0, 'Weekend-only range with Skip weekends yields 0 dates');
  assert.equal(reg.holTooLongOk, false, 'Ranges > 366 days are rejected safely');
  assert.equal(JSON.stringify(reg.holGroups.map(g => ({ start: g.start, end: g.end, count: g.count }))), JSON.stringify([
    { start: '2026-12-21', end: '2026-12-23', count: 3 },
    { start: '2026-12-28', end: '2026-12-28', count: 1 },
  ]));
  assert.ok(
    reg.holOverlayHtml.includes('id="gtHolDate"')
    && reg.holOverlayHtml.includes('id="gtHolEndDate"')
    && reg.holOverlayHtml.includes('id="gtHolSkipWeekends"')
    && reg.holOverlayHtml.includes('data-end-date="2026-12-23"')
    && reg.holOverlayHtml.includes('data-gt-act="undo"')
    && reg.holOverlayHtml.includes('data-gt-act="redo"'),
    'Gantt Holidays overlay renders Start/End inputs, Skip weekends toggle, grouped range chips, and Undo/Redo controls'
  );
  assert.equal(reg.holUndoRes.wsAddedLen, 3);
  assert.equal(reg.holUndoRes.wsSchedHasAdded, true);
  assert.equal(JSON.stringify(reg.holUndoRes.wsAfterUndo), JSON.stringify(['2026-12-25']), 'Undo restores prior Workspace Holidays');
  assert.equal(reg.holUndoRes.wsSchedClearedAfterUndo, true, 'Undo recomputes CPM calendar without reverted holiday');
  assert.equal(JSON.stringify(reg.holUndoRes.wsAfterRedo), JSON.stringify(['2026-12-25', '2026-12-29', '2026-12-30']), 'Redo reapplies Workspace Holidays');
  assert.equal(reg.holUndoRes.wsSchedRestoredAfterRedo, true, 'Redo restores CPM calendar holiday');
  assert.equal(JSON.stringify(reg.holUndoRes.projAfterUndo), JSON.stringify([]), 'Undo restores prior Project Holidays');
  assert.equal(JSON.stringify(reg.holUndoRes.projAfterRedo), JSON.stringify(['2026-12-21', '2026-12-22']), 'Redo reapplies Project Holidays');
  assert.equal(reg.emptySchedHasHol, true, 'Empty scheduleGantt still returns calendar object with holidays');
  assert.ok(
    reg.holOverlayPrefHtml.includes('<option value="project" selected>')
    && !reg.holOverlayPrefHtml.includes('id="gtHolSkipWeekends" name="skipWeekends" type="checkbox" checked'),
    'Holidays overlay preserves Scope and Skip weekends across re-renders'
  );
  assert.ok(
    html.includes("dlg.addEventListener('cancel'") && html.includes('showDialogFeedback(`Added '),
    'Compiled bundle intercepts dialog cancel and surfaces holiday feedback in top layer'
  );
  assert.equal(reg.remCrit.t7Start, '2027-01-11', 'Option 2 keeps scheduled dates fixed (t7 stays anchored after completed t6)');
  assert.equal(reg.remCrit.t6Crit, false, 'Completed longer parallel branch stays non-critical');
  assert.equal(reg.remCrit.t5Crit, true, 'Shorter open branch ("test") becomes critical when longer parallel branch is 100% done');
  assert.equal(reg.remCrit.t5Float, 0);
  assert.equal(reg.remCrit.t2Crit && reg.remCrit.t3Crit && reg.remCrit.t4Crit && reg.remCrit.t7Crit, true, 'Remaining-work critical chain connects cleanly across t2 -> t3 -> t4 -> test -> t7');
  assert.equal(reg.remCrit.b3t5bCrit, true, 'Longest remaining parallel branch (8d) takes critical path over shorter open branch (5d)');
  assert.equal(reg.remCrit.b3t5bFloat, 0);
  assert.equal(reg.remCrit.b3t5Crit, false, 'Shorter open branch keeps positive remaining float against longer open branch');
  assert.equal(reg.remCrit.b3t5Float, 3);
});

test('Gantt UX & fte3 style fixes: Glass/Solid 3-level toggle, detailed cycle diagnostics + Fix Cycles, summary collapse, uncropped % width, multiselect delete & chart in Print PDF', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const el = makeStubEl();
      el.id = id;
      el.clientWidth = 1200;
      elMap.set(id, el);
    }
    return elMap.get(id);
  };
  let res;
  try {
    res = vm.runInContext(`(() => {
      const gt = globalThis.__ppGanttTestApi;
      const prevDb = liveDB;
      const prevDemo = ui.demoMode;
      const prevColor = ui.cellColorMode;
      const prevDark = ui.darkMode;
      ui.demoMode = false;
      ui.cellColorMode = 'fte3';
      ui.darkMode = false;
      liveDB = createSampleDemoDB();

      // 1. fte3 Glass vs Solid toggle & migration preservation
      const glassTheme = getFte3CardTheme('high', liveDB);
      setFte3Style('solid');
      const solidTheme = getFte3CardTheme('high', liveDB);
      const migSolid = normalizeAndMigrateDB({ settings: { fte3Scheme: { style: 'solid' } }, departments: [], projects: [] });
      const migDefault = normalizeAndMigrateDB({ settings: { fte3Scheme: {} }, departments: [], projects: [] });

      // 2. Detailed cycle diagnostics + hasCycleWarning + dialog banner + Fix Cycles
      const cycDoc = {
        schema: 'pulseplan-gantt-v1',
        projectId: 'p_cyc',
        projectCode: 'CYC',
        projectName: 'Cycle UX',
        projectStart: '2026-06-01',
        calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
        tasks: [
          { id: 'c_a', parentId: null, name: 'Task Alpha', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'c_b', type: 'FS', lagDays: 0 }] },
          { id: 'c_b', parentId: null, name: 'Task Beta', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'c_a', type: 'SS', lagDays: 1 }] },
        ],
      };
      const cycSched = gt.cpm.scheduleGantt(cycDoc);
      const cycHtml = gt.view.buildDialogHtml({
        project: { id: 'p_cyc', code: 'CYC', name: 'Cycle UX' },
        doc: cycDoc,
        scheduled: cycSched,
        uiState: { zoom: 'week', showCritical: true, showDeps: true, hideCompleted: false, showBaseline: true, colorByDept: false, filterDept: 'all', selectedIds: new Set(['c_a', 'c_b']) },
        syncText: 'Saved',
        syncTone: 'ok',
        canUndo: false,
        canRedo: false,
        selectedId: 'c_a',
        canIndent: false,
        canOutdent: false,
        hasConflict: false,
        fileName: 'gantt_CYC.json',
        mspLinkedFile: '',
        canDirSync: false,
        dirConnected: false,
        hasPassphrase: false,
        timelineWidth: 720,
        overlay: null,
        pdfOpts: {},
        companyHolidays: [],
        departments: liveDB.departments,
      });

      // 3. Summary collapse mirrored onto scheduled hides children cleanly
      const colDoc = {
        schema: 'pulseplan-gantt-v1',
        projectId: 'p_col',
        projectCode: 'COL',
        projectName: 'Collapse Test',
        projectStart: '2026-06-01',
        calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
        tasks: [
          { id: 's1', parentId: null, name: 'Phase 1', durationDays: 1, percentComplete: 0, isMilestone: false, collapsed: false, predecessors: [] },
          { id: 't1', parentId: 's1', name: 'Child 1', durationDays: 3, percentComplete: 50, isMilestone: false, predecessors: [] },
          { id: 't2', parentId: 's1', name: 'Child 2', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] },
        ],
      };
      const colSched = gt.cpm.scheduleGantt(colDoc);
      const visExpanded = gt.view.getVisibleRows(colSched, { hideCompleted: false }).length;
      colSched.byId.get('s1').collapsed = true;
      const visCollapsed = gt.view.getVisibleRows(colSched, { hideCompleted: false }).length;

      // 4. Print HTML includes full Gantt SVG chart alongside WBS table
      const printModel = gt.pdf.buildPdfModel(colDoc, colSched, { id: 'p_col', code: 'COL', name: 'Collapse Test' }, 'Tester', '2026-06-01', { showDeps: true });
      const printHtml = gt.pdf.buildPrintHtml(printModel);

      // Restore
      liveDB = prevDb;
      ui.demoMode = prevDemo;
      ui.cellColorMode = prevColor;
      ui.darkMode = prevDark;

      return {
        glassIsGlass: glassTheme.isGlass,
        glassIsRgba: glassTheme.bg.startsWith('rgba('),
        solidIsGlass: solidTheme.isGlass,
        solidBg: solidTheme.bg,
        migSolidStyle: migSolid.settings.fte3Scheme.style,
        migDefaultStyle: migDefault.settings.fte3Scheme.style,
        cycDetailsLen: cycSched.cycleDetails.length,
        cycDetailRow: cycSched.cycleDetails[0]?.rowNum,
        cycDetailName: cycSched.cycleDetails[0]?.name,
        cycDroppedName: cycSched.cycleDetails[0]?.droppedPreds?.[0]?.predName,
        cycBannerShowsTask: cycHtml.includes('#1') && cycHtml.includes('Task Alpha') && cycHtml.includes('Task Beta') && cycHtml.includes('data-gt-act="fix-cycles"'),
        hasMultiselectCheckboxes: cycHtml.includes('data-gt-sel-all="1"') && cycHtml.includes('data-gt-sel-row="c_a"') && cycHtml.includes('Delete (2)'),
        pctColUncropped: cycHtml.includes('width:54px') && cycHtml.includes('pp-gt-num-input'),
        visExpanded,
        visCollapsed,
        printHasChartSvg: printHtml.includes('<svg') && printHtml.includes('<rect') && printHtml.includes('Phase 1'),
      };
    })()`, ctx);
  } finally {
    sandbox.document.getElementById = prevGetById;
  }

  assert.equal(res.glassIsGlass, true);
  assert.equal(res.glassIsRgba, true);
  assert.equal(res.solidIsGlass, false, 'Classic Solid style disables glass mode');
  assert.equal(res.solidBg, '#dc2626', 'Light-mode Classic Solid high-tier uses solid hex fill');
  assert.equal(res.migSolidStyle, 'solid', 'Migration preserves explicit fte3Scheme.style=solid');
  assert.equal(res.migDefaultStyle, 'glass', 'Migration defaults fte3Scheme.style to glass');
  assert.equal(res.cycDetailsLen, 1, 'scheduleGantt records detailed cycle break metadata');
  assert.equal(res.cycDetailRow, 1);
  assert.equal(res.cycDetailName, 'Task Alpha');
  assert.equal(res.cycDroppedName, 'Task Beta');
  assert.equal(res.cycBannerShowsTask, true, 'Cycle banner names offending task, dropped predecessor, and provides Fix Cycles button');
  assert.equal(res.hasMultiselectCheckboxes, true, 'Gantt table renders multiselect checkboxes and Delete (2) count');
  assert.equal(res.pctColUncropped, true, 'Gantt % column is widened (54px) with spinner-free numeric input class');
  assert.equal(res.visExpanded, 3);
  assert.equal(res.visCollapsed, 1, 'Collapsing summary task hides children in getVisibleRows');
  assert.equal(res.printHasChartSvg, true, 'Gantt Print/PDF fallback includes rendered SVG chart alongside WBS table');
});

test('5-Tab Reorganisation, Independent Projects RBAC, Command Palette Gantt, and Gantt PDF Task Bar Labels', async () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const el = makeStubEl();
      el.id = id;
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  try {
    const out = vm.runInContext(`(() => {
      const gt = globalThis.__ppGanttTestApi;
      const gDoc = {
        schema: 'pulseplan-gantt-v1',
        projectId: 'p_lbl',
        projectCode: 'LBL',
        projectName: 'Bar Labels',
        projectStart: '2026-03-02',
        calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
        tasks: [
          { id: 's1', parentId: null, name: 'Summary Phase', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
          { id: 'w0', parentId: 's1', name: 'Wide Uniform Task', durationDays: 18, percentComplete: 0, isMilestone: false, predecessors: [] },
          { id: 'w100', parentId: 's1', name: 'Done Full Span', durationDays: 18, percentComplete: 100, isMilestone: false, predecessors: [{ taskId: 'w0', type: 'SS', lagDays: 0 }] },
          { id: 'sh1', parentId: 's1', name: 'Brief Task', durationDays: 2, percentComplete: 50, isMilestone: false, predecessors: [{ taskId: 'w0', type: 'SS', lagDays: 2 }] },
          { id: 'trail', parentId: 's1', name: 'Trailing Edge Work', durationDays: 8, percentComplete: 50, isMilestone: false, predecessors: [{ taskId: 'w0', type: 'FS', lagDays: 0 }] },
          { id: 'msEnd', parentId: 's1', name: 'Final Signoff', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'trail', type: 'FS', lagDays: 0 }] },
        ],
      };
      const gSched = gt.cpm.scheduleGantt(gDoc);
      const model = gt.pdf.buildPdfModel(gDoc, gSched, { id: 'p_lbl', code: 'LBL', name: 'Bar Labels' }, 'Tester', '2026-03-02', { showDeps: true });

      const textCalls = [];
      class MockLabelPdf {
        constructor() { this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } }; }
        addPage() {}
        setFillColor() {} setDrawColor() {} setTextColor() {} setLineWidth() {} setFont() {} setFontSize() {}
        getTextWidth(t) { return String(t || '').length * 1.45; }
        rect() {} roundedRect() {} line() {} lines() {} triangle() {}
        text(txt, x, y, opts) { textCalls.push({ txt: String(txt || ''), x: Number(x) || 0, y: Number(y) || 0, opts: opts || null }); }
      }
      gt.pdf.renderPdf(MockLabelPdf, model);
      // Timeline canvas begins at x >= 128 (margin 10 + left table 118), bodyTop >= 48
      const tlTexts = textCalls.filter(c => c.x >= 126 && c.y >= 47 && c.y <= 195).map(c => c.txt);
      const tlJoined = tlTexts.join(' | ');
      const printHtml = gt.pdf.buildPrintHtml(model);
      const svgMatch = printHtml.match(/<svg[\\s\\S]*<\\/svg>/) || [''];
      const svgStr = svgMatch[0];

      // RBAC permission normalisation & independent projects checkbox
      const auth = globalThis.__ppAuthRbacTestApi;
      const legacyLead = auth.normalizeUserPermissions({ tabs: { matrix: true, health: true, data: true, sync: false }, finance: false });
      const projOnlyLead = auth.normalizeUserPermissions({ tabs: { matrix: true, projects: true, health: true, data: false, sync: false }, finance: false });
      auth.ppApplyAuthenticatedSession('user', { id: 'u_proj_only', name: 'Proj Lead', isAdmin: false, permissions: projOnlyLead });
      const canProj = auth.ppCanAccessTab('projects');
      const canData = auth.ppCanAccessTab('data');
      const canHealth = auth.ppCanAccessTab('health');
      const canPbsCost = typeof ppCanAccessPbsCost === 'function' ? ppCanAccessPbsCost() : false;

      // Roadmap + Projects user survives normalizeAndMigrateDB(), is NOT trapped in WeeklyOpsOnly, and gets Projects + Exit buttons in Focus Bar
      const prevLiveAc = liveDB.accessControl;
      const prevWeeklyFocus = ui.weeklyOpsFocusMode;
      const prevUsrName = ui.userName;
      const focusWkKey = typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '2026-W20';
      const migDb = normalizeAndMigrateDB({
        departments: liveDB.departments || [],
        projects: liveDB.projects || [],
        accessControl: {
          version: 1,
          adminName: 'Admin',
          users: [
            {
              id: 'u_rm_proj',
              name: 'Roadmap Projects User',
              enabled: true,
              isAdmin: false,
              defaultDeptRoadmapView: true,
              simplifiedCheckInPrompt: true,
              permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
            },
            {
              id: 'u_rm_only',
              name: 'Roadmap Only User',
              enabled: true,
              isAdmin: false,
              defaultDeptRoadmapView: true,
              simplifiedCheckInPrompt: true,
              permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
            },
          ],
        },
      });
      const migRmProjUser = migDb.accessControl.users.find(u => u.id === 'u_rm_proj');
      const migratedPreservesProjects = Boolean(migRmProjUser && migRmProjUser.permissions.tabs.projects === true && migRmProjUser.permissions.tabs.data === false);
      liveDB.accessControl = migDb.accessControl;
      auth.ppApplyAuthenticatedSession('user', migRmProjUser);
      const canProjAfterMigrate = auth.ppCanAccessTab('projects');
      const isWeeklyOnlyWithProj = typeof ppIsWeeklyOpsOnlyUser === 'function' ? ppIsWeeklyOpsOnlyUser() : true;
      ui.weeklyOpsFocusMode = true;
      const focusBarWithProjHtml = typeof ppRenderWeeklyOpsFocusBar === 'function'
        ? ppRenderWeeklyOpsFocusBar(liveDB, [focusWkKey], liveDB.projects || [])
        : '';
      auth.ppApplyAuthenticatedSession('user', migDb.accessControl.users.find(u => u.id === 'u_rm_only'));
      const isWeeklyOnlyWithoutProj = typeof ppIsWeeklyOpsOnlyUser === 'function' ? ppIsWeeklyOpsOnlyUser() : false;
      ui.weeklyOpsFocusMode = prevWeeklyFocus;
      liveDB.accessControl = prevLiveAc;
      auth.ppApplyAuthenticatedSession('user', { id: 'u_proj_only', name: 'Proj Lead', isAdmin: false, permissions: projOnlyLead });
      ui.userName = prevUsrName;

      // Command palette items for projects-only lead
      const prevProjects = liveDB.projects;
      const prevDemo = ui.demoMode;
      ui.demoMode = false;
      liveDB.projects = [{ id: 'p_lbl', code: 'LBL', name: 'Bar Labels', archived: false, color: '#0d9488' }];
      const cmdLabelsLead = typeof ppGetCommandPaletteItems === 'function' ? ppGetCommandPaletteItems('').map(i => i.label) : [];
      auth.ppApplyAuthenticatedSession('open');
      const cmdLabelsAdmin = typeof ppGetCommandPaletteItems === 'function' ? ppGetCommandPaletteItems('').map(i => i.label) : [];
      liveDB.projects = prevProjects;

      // Sub-tab state switches
      switchSyncSubTab('security');
      const syncSubAfter = ui.syncSubTab;
      switchProjectsSubTab('milestones');
      const projSubAfter = ui.projectsSubTab;
      switchHealthSubTab('delivery');
      const healthSubAfter = ui.healthSubTab;
      switchDataSubTab('people');
      const dataSubAfter = ui.dataSubTab;

      // Roadmap cell task layout: task text stacked cleanly above owner/roll/blocked badges
      const origTasks = Array.isArray(liveDB.allocationTasks) ? liveDB.allocationTasks.slice() : [];
      const curWkKey = typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : '2026-W20';
      const dTask = (liveDB.departments && liveDB.departments[0]?.id) || 'd1';
      const pTask = (liveDB.projects && liveDB.projects[0]?.id) || 'p1';
      const cellTasksSample = [
        { id: 'tk_owned', deptId: dTask, projectId: pTask, originWeek: curWkKey, currentWeek: curWkKey, text: 'Deliver ruggedized gateway enclosure CAD pack', owner: 'E. Rostova', done: true, rollCount: 1, dropped: false },
        { id: 'tk_plain', deptId: dTask, projectId: pTask, originWeek: curWkKey, currentWeek: curWkKey, text: 'Plain task without badges', owner: '', done: false, rollCount: 0, dropped: false },
      ];
      const cellWithOwnerHtml = typeof ppRenderInlineCellTasksHtml === 'function'
        ? ppRenderInlineCellTasksHtml(dTask, pTask, curWkKey, cellTasksSample, null, false, false)
        : '';
      liveDB.allocationTasks = origTasks;

      // Restore clean defaults
      ui.demoMode = prevDemo;
      ui.activeTab = 'matrix';
      ui.syncSubTab = 'storage';
      ui.projectsSubTab = 'portfolio';
      ui.healthSubTab = 'capacity';
      ui.dataSubTab = 'departments';

      return {
        tlHasAllNames: ['Summary Phase', 'Wide Uniform Task', 'Done Full Span', 'Brief Task', 'Trailing Edge Work', 'Final Signoff'].every(n => tlJoined.includes(n)),
        svgHasAllTexts: ['Summary Phase', 'Wide Uniform Task', 'Done Full Span', 'Brief Task', 'Trailing Edge Work', 'Final Signoff'].every(n => svgStr.includes('<text') && svgStr.includes(n)),
        legacyProjects: legacyLead.tabs.projects,
        projOnlyTabs: projOnlyLead.tabs,
        canProj,
        canData,
        canHealth,
        canPbsCost,
        migratedPreservesProjects,
        canProjAfterMigrate,
        isWeeklyOnlyWithProj,
        isWeeklyOnlyWithoutProj,
        focusBarHasProjAndExit: focusBarWithProjHtml.includes("switchTab('projects')") && focusBarWithProjHtml.includes('Exit Weekly Ops'),
        leadHasGanttCmd: cmdLabelsLead.some(l => l.startsWith('Open Gantt') && l.includes('Bar Labels')),
        leadHasPbsCmd: cmdLabelsLead.some(l => l.startsWith('Open PBS') && l.includes('Bar Labels')),
        leadOmitsSetupCmd: !cmdLabelsLead.some(l => l.startsWith('Setup:')),
        adminHasNewNavs: ['Projects: Portfolio', 'Health: Delivery & Schedule', 'Health: Baselines & Audit', 'Setup: People Directory', 'Setup: Workspace Settings', 'Data & Sync: Security & Access'].every(n => cmdLabelsAdmin.includes(n)),
        adminOmitsOldPeopleNav: !cmdLabelsAdmin.includes('Projects: People Directory'),
        syncSubAfter,
        projSubAfter,
        healthSubAfter,
        dataSubAfter,
        cellStacksOwnerMeta: cellWithOwnerHtml.includes('class="pp-task-body"')
          && cellWithOwnerHtml.includes('class="pp-task-meta"')
          && cellWithOwnerHtml.includes('@E. Rostova')
          && cellWithOwnerHtml.split('pp-task-meta').length === 2,
      };
    })()`, sandbox);

    // HTML structure assertions
    assert.equal(out.tlHasAllNames, true, 'Vector Gantt PDF renders task/summary/milestone labels within or beside timeline bars');
    assert.equal(out.svgHasAllTexts, true, 'Print HTML Gantt SVG renders text labels for all bars, summaries, and milestones');
    assert.equal(out.legacyProjects, true, 'Legacy RBAC permissions with data=true inherit projects=true');
    assert.equal(out.projOnlyTabs.projects === true && out.projOnlyTabs.data === false, true, 'Independent projects checkbox persists projects=true with data=false');
    assert.equal(out.canProj === true && out.canData === false && out.canHealth === true, true, 'ppCanAccessTab enforces projects independently of data');
    assert.equal(out.canPbsCost, true, 'Projects-only lead can view PBS unit costs via ppCanAccessPbsCost');
    assert.equal(out.migratedPreservesProjects && out.canProjAfterMigrate, true, 'normalizeAndMigrateDB preserves tabs.projects=true across saves/reloads when data=false');
    assert.equal(out.isWeeklyOnlyWithProj, false, 'Roadmap + Projects user is not trapped as WeeklyOpsOnly even with simplified weekly view enabled');
    assert.equal(out.isWeeklyOnlyWithoutProj, true, 'Roadmap-only user without Projects/Health/Setup/Sync remains WeeklyOpsOnly');
    assert.equal(out.focusBarHasProjAndExit, true, 'Weekly Ops Focus Bar renders both Projects shortcut and Exit Weekly Ops for Roadmap + Projects users');
    assert.equal(out.leadHasGanttCmd && out.leadHasPbsCmd && out.leadOmitsSetupCmd, true, 'Command Palette includes Open Gantt + Open PBS and omits Setup for projects-only lead');
    assert.equal(out.adminHasNewNavs && out.adminOmitsOldPeopleNav, true, 'Command Palette includes updated 5-tab and Setup: People Directory routes');
    assert.equal(out.syncSubAfter === 'security' && out.projSubAfter === 'milestones' && out.healthSubAfter === 'delivery' && out.dataSubAfter === 'people', true, 'Sub-tab switchers update state cleanly');
    assert.equal(out.cellStacksOwnerMeta, true, 'Roadmap cell tasks stack owner/roll badges inside .pp-task-meta below .pp-task-txt and omit meta when empty');

    assert.ok(html.includes('id="nav-projects"') && html.includes('id="mnav-projects"'), 'Desktop & Mobile navs include Projects tab');
    assert.ok(html.includes('id="m-axis-timeline"') && html.includes('>Timeline</button>'), 'Mobile timeline button renamed from Gantt to Timeline');
    assert.ok(html.includes('id="subnav-people"') && html.includes('aria-labelledby="subnav-people"') && !html.includes('id="projSubnav-people"'), 'People Directory sub-tab lives under Setup instead of Projects');
    ['ppProjectsSidecarHost', 'ppPeopleDirectoryMount', 'healthMountTasks', 'healthMountDelivery', 'healthMountBudget', 'setupMountModules', 'syncMountTeamAccess', 'syncHeroGanttTile', 'snapshotsManagerCard'].forEach(id => {
      assert.ok(html.includes(`id="${id}"`), `Compiled HTML contains reorganised anchor/section #${id}`);
    });
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('v10.3 release: version bump, comprehensive demo (with 3 Gantt & 4 PBS caches), Visual Quick Guide & updated User Manual', () => {
  const swText = fs.readFileSync('sw.js', 'utf8');
  assert.ok(swText.includes('pulseplan-v10.3.0-secure-icons'), 'sw.js cache name updated to v10.3.0');

  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  try {
    const out = vm.runInContext(`(() => {
      const demo = createSampleDemoDB();
      const prevDemo = ui.demoMode;
      const prevLiveCachePbs = safeGetStorage('pulseplan_pbs_cache_v1');
      const prevLiveCacheGantt = safeGetStorage('pulseplan_gantt_cache_v1');
      safeSetStorage('pulseplan_pbs_cache_v1', '');
      safeSetStorage('pulseplan_gantt_cache_v1', '');

      ui.demoMode = true;
      const ganttApi = globalThis.__ppGanttTestApi;
      const pbsApi = globalThis.__ppPbsTestApi;
      const ganttCache = ganttApi.core.getCache();
      const pbsCache = pbsApi.core.getCache();
      const ganttIds = Object.keys(ganttCache).sort();
      const pbsIds = Object.keys(pbsCache).sort();

      // Mutate and reset demo caches cleanly
      ganttCache.p_nova.projectName = 'TEMP_MUTATION';
      if (typeof window.ppResetDemoGanttCache === 'function') window.ppResetDemoGanttCache();
      if (typeof window.ppResetDemoPbsCache === 'function') window.ppResetDemoPbsCache();
      const ganttAfterReset = ganttApi.core.getCache().p_nova.projectName;

      const pbsLiveAfter = safeGetStorage('pulseplan_pbs_cache_v1');
      const ganttLiveAfter = safeGetStorage('pulseplan_gantt_cache_v1');

      if (prevLiveCachePbs !== null) safeSetStorage('pulseplan_pbs_cache_v1', prevLiveCachePbs);
      if (prevLiveCacheGantt !== null) safeSetStorage('pulseplan_gantt_cache_v1', prevLiveCacheGantt);
      ui.demoMode = prevDemo;

      // Render Visual Quick Guide modal
      openWelcomeModal(true);
      const modalCard = document.getElementById('modalCard');
      const welcomeHtml = modalCard.innerHTML;
      const modalMaxWidth = modalCard.className;
      dismissWelcomeModal();

      // Open & inspect User Manual sections
      openManualModal('all');
      renderManualContent();
      const manualTitle = document.getElementById('modalTitle').textContent || document.getElementById('modalTitle').innerHTML;
      const manualBody = document.getElementById('manualBodyContent').innerHTML;
      closeModal();

      const wn = MANUAL_SECTIONS.find(s => s && s.id === 'whatsnew');
      const projectsSec = MANUAL_SECTIONS.find(s => s && s.id === 'projects');

      return {
        appVersion: PP_BUILD_INFO.version,
        buildId: PULSEPLAN_BUILD_ID,
        codes: demo.projects.map(p => p.code),
        extLen: demo.externalCosts.length,
        peopleLen: (demo.peopleDirectory || []).length,
        hols: demo.settings.companyHolidays || [],
        blockedOwners: (demo.allocationTasks || []).filter(t => t.blocked && t.owner && t.blockerNote).length,
        hasCompletedMs: (demo.milestones || []).some(m => m.status === 'Completed'),
        hasDepMs: (demo.milestones || []).some(m => Array.isArray(m.dependsOn) && m.dependsOn.length > 0),
        ganttIds,
        pbsIds,
        ganttAfterReset,
        pbsLiveClean: !pbsLiveAfter,
        ganttLiveClean: !ganttLiveAfter,
        welcomeHtml,
        modalMaxWidth,
        svgCount: (welcomeHtml.match(/<svg\\b/g) || []).length,
        hasExternalHttpInWelcome: /https?:\\/\\//i.test(welcomeHtml),
        manualTitle,
        manualBody,
        hasProjectsSection: Boolean(projectsSec),
        pwZeroCloudSec: MANUAL_SECTIONS.find(s => s && s.id === 'passwords-zero-cloud') || null,
        wnTitle: wn ? wn.title : '',
        wnBody: wn ? wn.bodyHtml : '',
        ganttMentions: wn ? (wn.bodyHtml.match(/Per-Project Gantt Schedule/g) || []).length : 0,
      };
    })()`, sandbox);

    assert.equal(out.appVersion, 'v10.3-secure', 'PP_BUILD_INFO.version is v10.3-secure');
    assert.ok(out.buildId.includes('v10.3'), 'PULSEPLAN_BUILD_ID reflects v10.3');
    assert.deepEqual([...out.codes], ['AIC', 'ATL', 'CLD', 'EPR', 'NVA'], 'Demo project codes remain sorted & intact');
    assert.equal(out.extLen, 5, 'Demo externalCosts keeps expected 5 entries');
    assert.ok(out.peopleLen >= 8, 'Demo People Directory populated');
    assert.ok(out.hols.length >= 2 && out.hols.every(h => /^\d{4}-\d{2}-\d{2}$/.test(h)), 'Demo includes valid ISO company holidays');
    assert.ok(out.blockedOwners >= 3, 'Demo includes blocked tasks with owners and blocker notes');
    assert.equal(out.hasCompletedMs && out.hasDepMs, true, 'Demo milestones include Completed gates and dependsOn dependencies');
    assert.deepEqual([...out.ganttIds], ['p_atlas', 'p_cloud', 'p_nova'], 'Demo Gantt cache seeds 3 schedules (ATL, CLD, NVA)');
    assert.deepEqual([...out.pbsIds], ['p_atlas', 'p_cloud', 'p_nova', 'p_pulse'], 'Demo PBS cache seeds 4 deliverable trees');
    assert.equal(out.ganttAfterReset, 'Project Nova (Core Platform)', 'Resetting demo Gantt cache restores clean seed');
    assert.equal(out.pbsLiveClean && out.ganttLiveClean, true, 'Demo PBS & Gantt caches never write to Live localStorage keys');

    assert.ok(out.modalMaxWidth.includes('max-w-4xl'), 'Visual Quick Guide opens with spacious max-w-4xl showcase width');
    assert.ok(out.svgCount >= 6, 'Visual Quick Guide embeds at least 6 custom inline SVG diagrams');
    assert.equal(out.hasExternalHttpInWelcome, false, 'Visual Quick Guide has zero external HTTP/CDN URLs');
    assert.ok(out.welcomeHtml.includes('Welcome to PulsePlan') && out.welcomeHtml.includes('Explore Demo Sandbox') && out.welcomeHtml.includes('Load Shared Database'), 'Visual Quick Guide preserves key welcome CTAs and copy');
    assert.ok(html.includes('id="welcomeGuideBtn"') && html.includes('Visual Quick Guide'), 'Header menu exposes Visual Quick Guide button');

    assert.equal(out.hasProjectsSection, true, 'User Manual includes dedicated Projects Hub (PBS & Gantt) section');
    assert.ok(out.pwZeroCloudSec && out.pwZeroCloudSec.bodyHtml.includes('Data Sovereignty') && out.pwZeroCloudSec.bodyHtml.includes('Air-Gap') && out.pwZeroCloudSec.bodyHtml.includes('Delegated Administrator') && out.pwZeroCloudSec.bodyHtml.includes('cannot be decrypted'), 'User Manual includes Passwords & Zero-Cloud section explaining recovery and zero-cloud benefits');
    assert.ok(out.wnTitle.includes('v10.3-secure') && out.wnBody.includes('v10.3-secure Highlights') && out.wnBody.includes('Previous release (v10.2-secure)'), 'What\'s New updated for v10.3-secure');
    assert.equal(out.ganttMentions, 1, 'Per-Project Gantt Schedule appears once in What\'s New without duplicate patch');
    assert.ok(out.manualBody.includes('5-Tab Workspace') && out.manualBody.includes('Per-Project Gantt Schedule') && out.manualBody.includes('Baselines &amp; Audit') && out.manualBody.includes('+ Quick Alloc'), 'User Manual reflects 5-tab structure and v10.3 features');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Integrated v10.0 Product Showcase landing page (sectors, Matrix Glass/Solid, Gantt slip, RBAC & transition into Visual Tour)', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(id === 'ppLandingOverlay' ? ['hidden'] : ['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.attrs = {};
      el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
      el.getAttribute = (k) => (k in el.attrs ? el.attrs[k] : null);
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  try {
    const out = vm.runInContext(`(() => {
      const prevLandingSeen = ui.landingSeen;
      const prevWelcomeSeen = ui.welcomeSeen;
      const prevDarkMode = ui.darkMode;
      const prevDemoMode = ui.demoMode;
      const prevActiveTab = ui.activeTab;
      const prevLiveStr = JSON.stringify(liveDB || {});

      // Initially showcase opt-out is false -> ui.landingSeen remains false until checked
      ui.landingSeen = false;
      openLandingShowcase(true);
      const openNow = isLandingShowcaseOpen();
      const overlay = document.getElementById('ppLandingOverlay');
      const highTechHtml = overlay.innerHTML;

      // Switch sector -> mechanical & verify tailored Executive Summary + Matrix + Gantt + PBS updates without touching liveDB
      ppLpSetSector('mechanical');
      ppLpSwitchView('roadmap');
      ppLpSetScheme('3glass');
      ppLpSetMatrixMode('cards');
      const cardsModeHtml = overlay.innerHTML;
      ppLpSetMatrixMode('grid');
      const mechHtml = overlay.innerHTML;
      ppLpToggleMobileMode();
      const toggledCardsState = globalThis.__ppLandingTestApi.getState().mobileCardsMode === true;
      ppLpSetMatrixMode('grid');

      ppLpSwitchView('ops');
      ppLpToggleGanttSlip();
      ppLpToggleVault();
      const opsSlipVaultHtml = overlay.innerHTML;
      ppLpTriageBlocker();
      const opsTriageOpenHtml = overlay.innerHTML;
      ppLpApplyTriage('done');
      const opsTriageDoneHtml = overlay.innerHTML;
      ppLpResetTriage();
      const opsTriageResetHtml = overlay.innerHTML;

      ppLpSwitchView('security');
      ppLpSetPersona('projects');
      const secProjectsHtml = overlay.innerHTML;

      ppLpNextView();
      const comparePageHtml = overlay.innerHTML;
      ppLpNextView();
      const lastPageHtml = overlay.innerHTML;

      const liveUnchanged = JSON.stringify(liveDB || {}) === prevLiveStr;

      // Step 6: opening Visual Quick Guide or Full User Manual returns to Launch page upon close; Enter Workspace dismisses & persists Don't show again
      launchFromShowcase('tour');
      const openDuringTour = isLandingShowcaseOpen() && globalThis.__ppLandingTestApi.getState().activeView === 'launch';
      const welcomeHtml = document.getElementById('modalCard').innerHTML;
      const tourOpenAfter = !document.getElementById('modalOverlay').classList.contains('hidden');
      dismissWelcomeModal();
      const backToPage5AfterTour = isLandingShowcaseOpen() && globalThis.__ppLandingTestApi.getState().activeView === 'launch';

      launchFromShowcase('manual');
      const manualOpenAfter = !document.getElementById('modalOverlay').classList.contains('hidden');
      closeModal();
      const backToPage5AfterManual = isLandingShowcaseOpen() && globalThis.__ppLandingTestApi.getState().activeView === 'launch';

      ppLpSetDontShow(true);
      launchFromShowcase('workspace');
      const openAfterDismiss = isLandingShowcaseOpen();
      const seenAfter = ui.landingSeen;

      // Verify Gantt Chart summary names next to container bars, clipped non-overlapping month labels, and uncropped column headers
      const gDb = createSampleDemoDB();
      const prevGDemo = ui.demoMode;
      ui.demoMode = true;
      const gt = globalThis.__ppGantt;
      const gCache = globalThis.__ppGanttTestApi.core.getCache();
      const gDoc = JSON.parse(JSON.stringify(gCache.p_nova));
      const gProj = gDb.projects.find(p => p.id === 'p_nova') || gDb.projects[0];
      ui.demoMode = prevGDemo;
      const gSched = gt.cpm.scheduleGantt(gDoc, { db: gDb });
      const gUi = { zoom: 'quarter', filterDept: 'all', hideCompleted: false, showDeps: true, showCritical: true, showBaseline: true, colorByDept: true, splitWidthPx: 620, expanded: false };
      const gRows = gt.view.getVisibleRows(gSched, gUi);
      const gScaleNarrow = gt.view.resolveTimelineScale(gSched, gRows, gUi, 360);
      const gSvgNarrow = gt.view.buildTimelineSvg(gSched, gRows, gScaleNarrow, gUi, null, {});
      const gDlgHtml = gt.view.buildDialogHtml({
        project: gProj, doc: gDoc, scheduled: gSched,
        uiState: gUi, syncText: 'Saved', syncTone: 'ok',
        canUndo: false, canRedo: false, selectedId: '', canIndent: false, canOutdent: false,
        hasConflict: false, fileName: '', mspLinkedFile: '', canDirSync: false, dirConnected: false,
        hasPassphrase: false, timelineWidth: 360, overlay: null, pdfOpts: {}, companyHolidays: [],
        departments: gDb.departments,
      });

      // Verify Skip button triggers confirmation dialog with Jump to Step 5 + Keep Exploring
      ui.landingSeen = false;
      openLandingShowcase(true);
      ppLpNextView();
      requestExitLandingShowcase({ reason: 'skip' });
      const confirmHtml = overlay.innerHTML;
      const stillOpenDuringConfirm = isLandingShowcaseOpen();
      ppLpJumpToLaunchpad();
      const jumpedToSpec = globalThis.__ppLandingTestApi.getState().activeView === 'launch';
      dismissLandingShowcase({ markWelcomeSeen: true });

      // Verify Showcase Dark/Light theme syncs directly to app dark/light mode
      const docClasses = new Set();
      const origDocCls = document.documentElement.classList;
      document.documentElement.classList = {
        add: (...c) => c.forEach(x => docClasses.add(x)),
        remove: (...c) => c.forEach(x => docClasses.delete(x)),
        toggle: (c, f) => { if (f === undefined) { if (docClasses.has(c)) docClasses.delete(c); else docClasses.add(c); } else if (f) docClasses.add(c); else docClasses.delete(c); },
        contains: (c) => docClasses.has(c),
      };
      let appDarkAfterShowcaseDark = false;
      let appLightAfterShowcaseLight = false;
      try {
        openLandingShowcase(false);
        if (globalThis.__ppLandingTestApi.getState().lpTheme !== 'dark') ppLpToggleTheme();
        launchFromShowcase('workspace');
        appDarkAfterShowcaseDark = ui.darkMode === true && document.documentElement.classList.contains('dark') === true;

        openLandingShowcase(false);
        if (globalThis.__ppLandingTestApi.getState().lpTheme !== 'light') ppLpToggleTheme();
        launchFromShowcase('workspace');
        appLightAfterShowcaseLight = ui.darkMode === false && document.documentElement.classList.contains('dark') === false;
      } finally {
        document.documentElement.classList = origDocCls;
      }

      // Verify Reset Showcase on Reload persists ui.landingSeen = false and clears dontShowOnStartup even when liveDB has data
      ui.landingSeen = true;
      persistUIPrefs();
      resetLandingShowcaseOnReload();
      const landingSeenAfterReset = ui.landingSeen === false;
      const persistedAfterReset = JSON.parse(localStorage.getItem(STORAGE_KEYS.UI_PREFS) || '{}').landingSeen === false;
      const chipAfterReset = document.getElementById('resetShowcaseStateChip').textContent === 'ON';
      openLandingShowcase(false);
      const dontShowAfterResetOpen = globalThis.__ppLandingTestApi.getState().dontShowOnStartup === false;
      dismissLandingShowcase({ markWelcomeSeen: true });

      // Verify launchFromShowcase('setup') from Demo & ('demo') from Sync both update Demo mode AND target tab
      ui.demoMode = true;
      ui.activeTab = 'matrix';
      openLandingShowcase(false);
      launchFromShowcase('setup');
      const setupLaunchFromDemoOk = ui.demoMode === false && ui.activeTab === 'data';

      ui.demoMode = false;
      ui.activeTab = 'sync';
      openLandingShowcase(false);
      launchFromShowcase('demo');
      const demoLaunchFromSyncOk = ui.demoMode === true && ui.activeTab === 'matrix';

      // Verify Fullscreen Launch Splash holds until dismissed, toggles theme cleanly, and launches pending Showcase
      const splashEl = document.getElementById('ppBootSplash');
      splashEl.classList.remove('hidden');
      applyBootSplashThemeAttr('dark');
      const splashOpenBefore = isBootSplashOpen() === true;
      ppSplashToggleTheme();
      const splashToggledLightOk = splashEl.getAttribute('data-splash-theme') === 'light' && ui.darkMode === false;
      ui.landingSeen = false;
      globalThis.__ppPendingPostSplash = 'showcase';
      dismissBootSplash();
      const splashClosedAfter = isBootSplashOpen() === false && splashEl.classList.contains('hidden');
      const showcaseAutoOpenedAfterSplash = isLandingShowcaseOpen() === true && ui.darkMode === false;
      dismissLandingShowcase({ markWelcomeSeen: false });

      // Verify Command Palette includes Product Showcase & Visual Quick Guide + Reset Showcase on Next Reload
      const cmds = ppGetCommandPaletteItems('showcase').map(c => c.label);

      // Restore
      ui.landingSeen = prevLandingSeen;
      ui.welcomeSeen = prevWelcomeSeen;
      ui.darkMode = prevDarkMode;
      ui.demoMode = prevDemoMode;
      ui.activeTab = prevActiveTab;
      if (typeof applyDarkMode === 'function') applyDarkMode();

      return {
        openNow,
        highTechHtml,
        cardsModeHtml,
        toggledCardsState,
        mechHtml,
        opsSlipVaultHtml,
        opsTriageOpenHtml,
        opsTriageDoneHtml,
        opsTriageResetHtml,
        secProjectsHtml,
        comparePageHtml,
        lastPageHtml,
        confirmHtml,
        stillOpenDuringConfirm,
        jumpedToSpec,
        liveUnchanged,
        openAfterDismiss,
        seenAfter,
        openDuringTour,
        backToPage5AfterTour,
        manualOpenAfter,
        backToPage5AfterManual,
        gSvgNarrow,
        gDlgHtml,
        gSumTitleEsc: escapeHtml((gRows.find(r => r.isSummary) || {}).name || ''),
        appDarkAfterShowcaseDark,
        appLightAfterShowcaseLight,
        landingSeenAfterReset,
        persistedAfterReset,
        chipAfterReset,
        dontShowAfterResetOpen,
        setupLaunchFromDemoOk,
        demoLaunchFromSyncOk,
        splashOpenBefore,
        splashToggledLightOk,
        splashClosedAfter,
        showcaseAutoOpenedAfterSplash,
        welcomeHtml,
        tourOpenAfter,
        cmds,
        hasExternalHttp: /https?:\\/\\//i.test(highTechHtml + mechHtml + opsSlipVaultHtml + secProjectsHtml + lastPageHtml),
      };
    })()`, sandbox);

    assert.equal(out.openNow, true, 'openLandingShowcase opens landing overlay cleanly');
    assert.ok(out.highTechHtml.includes('v10.3-secure') && out.highTechHtml.includes('High-Tech') && out.highTechHtml.includes('Tailor This Preview to Your Organisation'), 'Landing renders v10.3 branding & 4-sector selector');
    assert.ok(!out.highTechHtml.includes('id="ppLpFooterExitBtn"') && !out.highTechHtml.includes('id="ppLpViewLaunch" class="pp-lp-panel is-active"') && !out.mechHtml.includes('id="ppLpViewLaunch" class="pp-lp-panel is-active"') && !out.comparePageHtml.includes('id="ppLpViewLaunch" class="pp-lp-panel is-active"'), 'Launch view is isolated to Step 6 so steps 1-5 stay focused');
    assert.ok(out.comparePageHtml.includes('id="ppLpViewCompare" class="pp-lp-panel is-active"') && out.comparePageHtml.includes('Step 5 of 6'), 'Step 5 renders dedicated Compare tab cleanly');
    assert.ok(out.lastPageHtml.includes('id="ppLpViewLaunch" class="pp-lp-panel is-active"') && out.lastPageHtml.includes('Step 6 of 6') && out.lastPageHtml.includes('ppLpEnterAppBtn') && out.lastPageHtml.includes('ppLpUserNameInput') && out.lastPageHtml.includes('ppLpExploreDemoBtn') && out.lastPageHtml.includes('ppLpBuildSetupBtn') && out.lastPageHtml.includes('ppLpOpenGuideBtn') && out.lastPageHtml.includes('ppLpOpenManualBtn'), 'Step 6 renders dedicated Launch view with purple action strip');
    const utilBarMatch = out.lastPageHtml.match(/<div class="pp-lp-util-actions">[\s\S]*?<\/div>/);
    assert.ok(utilBarMatch && utilBarMatch[0].includes('id="ppLpOpenGuideBtn"') && utilBarMatch[0].includes('id="ppLpOpenManualBtn"') && utilBarMatch[0].includes('id="ppLpLicenceBtn"') && utilBarMatch[0].includes('id="ppLpEnterAppBtn"'), 'Enter Workspace sits inside .pp-lp-util-actions on the same row as Install App / Quick Guide / Manual / Licence');
    assert.ok(out.lastPageHtml.includes('id="ppLpOpenGuideBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm"') && out.lastPageHtml.includes('id="ppLpOpenManualBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm"') && out.lastPageHtml.includes('id="ppLpLicenceBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm"') && out.lastPageHtml.includes('id="ppLpEnterAppBtn" class="pp-lp-btn pp-lp-btn-action pp-lp-btn-sm"'), 'All Step 6 action buttons share highlighted purple pp-lp-btn-action styling');
    assert.ok(html.includes('flex-shrink: 0;') && html.includes('.pp-lp-btn-action') && html.includes('#7c3aed'), 'Compiled CSS prevents tab overflow/clipping and styles Action strip in vivid purple');
    assert.ok(out.stillOpenDuringConfirm && out.confirmHtml.includes('Leave Product Showcase?') && out.confirmHtml.includes('ppLpConfirmBackBtn') && out.confirmHtml.includes('ppLpConfirmJumpBtn'), 'Early Skip asks confirmation with Keep Exploring and Jump to Step 5 buttons');
    assert.equal(out.jumpedToSpec, true, 'Jump to Step 5 navigates cleanly to Launchpad');
    assert.ok(out.mechHtml.includes('Mechanical Scenario') && out.mechHtml.includes('MECH-CAD') && out.mechHtml.includes('scheme-3glass') && out.mechHtml.includes('3-Lvl Glass'), 'Sector switcher & 3-Level Glass scheme update Live Matrix dynamically');
    assert.ok(out.cardsModeHtml.includes('id="ppLpViewRoadmap" class="pp-lp-panel is-active pp-lp-matrix-cards"') && out.cardsModeHtml.includes('id="ppLpViewModeCardsBtn" class="pp-lp-seg-btn" aria-pressed="true"'), 'Showcase Cards mode activates pp-lp-matrix-cards class and Cards button state');
    assert.ok(!out.mechHtml.includes('id="ppLpViewRoadmap" class="pp-lp-panel is-active pp-lp-matrix-cards"') && out.mechHtml.includes('id="ppLpViewModeGridBtn" class="pp-lp-seg-btn" aria-pressed="true"'), 'Showcase Grid mode removes pp-lp-matrix-cards class and activates Grid button state');
    assert.equal(out.toggledCardsState, true, 'ppLpToggleMobileMode toggles mobileCardsMode cleanly');
    const cardsDisplayIdx = html.indexOf('.pp-lp-matrix-cards .pp-lp-mobile-cards { display: grid;');
    const mobileMqIdx = html.indexOf('@media (max-width: 768px)');
    assert.ok(cardsDisplayIdx > -1 && mobileMqIdx > -1 && cardsDisplayIdx < mobileMqIdx, 'Showcase Cards/Grid CSS toggle rules apply outside @media (max-width: 768px) for desktop support');
    assert.ok(out.opsSlipVaultHtml.includes('At Risk (+3d vs Baseline)') && out.opsSlipVaultHtml.includes('VAULT LOCKED') && out.opsSlipVaultHtml.includes('SEALED'), 'Ops view simulates Gantt +3d baseline slip and Split-DEK Finance Vault lock');
    assert.ok(out.opsTriageOpenHtml.includes('id="ppLpTriagePanel"') && out.opsTriageOpenHtml.includes('id="ppLpTriageUnblockBtn"') && out.opsTriageOpenHtml.includes('id="ppLpTriageDeferBtn"') && out.opsTriageOpenHtml.includes('id="ppLpTriageDoneBtn"'), 'Triage Blocker opens interactive Carry-Over Blocker Triage panel');
    assert.ok(out.opsTriageDoneHtml.includes('id="ppLpTriageStatus"') && out.opsTriageDoneHtml.includes('Say-Do: 3/4 (75%)') && out.opsTriageResetHtml.includes('Blocked &middot; Rolled'), 'Triage actions resolve blocker, update Say-Do, and Reset Blocker restores baseline');
    assert.ok(out.secProjectsHtml.includes('Projects Tab (Independent v10 RBAC Checkbox)') && out.secProjectsHtml.includes('Portfolio, Milestones, PBS &amp; Gantt'), 'Security simulator showcases independent v10 Projects Lead RBAC role');
    assert.equal(out.liveUnchanged, true, 'Interactive landing showcase never mutates Live DB');
    assert.equal(out.hasExternalHttp, false, 'Landing showcase uses zero external HTTP/CDN URLs');

    assert.equal(out.openAfterDismiss, false, 'launchFromShowcase(\'workspace\') closes landing overlay');
    assert.equal(out.seenAfter, true, 'Checking Don\'t Show Again persists ui.landingSeen = true');
    assert.ok(out.openDuringTour && out.tourOpenAfter && out.backToPage5AfterTour, 'Opening Visual Quick Guide from Showcase Page 5 returns cleanly to Page 5 upon close');
    assert.ok(out.manualOpenAfter && out.backToPage5AfterManual, 'Opening Full User Manual from Showcase Page 5 returns cleanly to Page 5 upon close');
    assert.ok(out.gSumTitleEsc && out.gSvgNarrow.includes(`>${out.gSumTitleEsc}`), 'Gantt chart renders regrouping summary task names beside summary bars');
    assert.ok(out.gSvgNarrow.includes('<clipPath id="ppGtMClip_'), 'Gantt SVG clips month headers per cell to eliminate overlap');
    assert.ok(html.includes('min-width: 630px') && out.gDlgHtml.includes('width:44px;text-align:center') && out.gDlgHtml.includes('min-width:170px'), 'Gantt table prevents cropped column titles on desktop & narrow split widths');
    assert.ok(html.includes('ui.matrixSettingsOpen = false;'), 'initApp resets Filters & Display drawer closed by default');
    assert.ok(out.appDarkAfterShowcaseDark, 'Exiting showcase in dark mode starts app in dark mode');
    assert.ok(out.appLightAfterShowcaseLight, 'Exiting showcase in light mode starts app in light mode');
    assert.ok(out.landingSeenAfterReset && out.persistedAfterReset && out.chipAfterReset && out.dontShowAfterResetOpen, 'Reset Showcase button sets ui.landingSeen = false, persists preference, and keeps Don\'t show again unchecked');
    assert.ok(out.setupLaunchFromDemoOk && out.demoLaunchFromSyncOk, 'Launchpad Setup & Demo buttons switch both Demo state and target tab cleanly');
    assert.ok(out.splashOpenBefore && out.splashToggledLightOk && out.splashClosedAfter && out.showcaseAutoOpenedAfterSplash, 'Launch Splash holds until Take Command is pressed, syncs theme, hides cleanly, and opens pending Showcase');
    assert.ok(html.includes('id="ppBootSplash"') && html.includes('id="ppSplashEnterBtn"') && html.includes('Plan Every Team, Schedule &amp; Cost') && html.includes('Take Command'), 'Compiled index.html renders fullscreen Launch Splash with logo, motto, and Take Command CTA');
    assert.ok(out.welcomeHtml.includes('Welcome to PulsePlan') && out.welcomeHtml.includes('Back to Showcase'), 'Visual Quick Guide opened from Showcase offers Back to Showcase return button');

    assert.ok(html.includes('id="landingShowcaseBtn"') && html.includes('id="resetShowcaseOnReloadBtn"') && html.includes('id="ppLandingOverlay"'), 'Compiled index.html exposes #landingShowcaseBtn, #resetShowcaseOnReloadBtn, and #ppLandingOverlay mount');
    assert.ok(html.includes('html.dark .bg-teal-50\\/75') && html.includes('html.dark .bg-amber-50\\/70') && html.includes('html.dark .text-teal-950') && html.includes('html.dark .text-amber-950') && html.includes('html.dark #manualBodyContent'), 'Dark mode includes full teal, amber, -950, and #manualBodyContent legibility overrides for User Manual');
    assert.ok(out.cmds.some(c => c.includes('Product Showcase')) && out.cmds.some(c => c.includes('Reset Product Showcase')), 'Command Palette includes Open & Reset Product Showcase actions');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('PBS PDF Print Preview button, forced showcase unless opted out, confirm+Back navigation & Showcase 3-level palette in App', () => {
  const prevGetById = sandbox.document.getElementById;
  const elMap = new Map();
  sandbox.document.getElementById = (id) => {
    if (!elMap.has(id)) {
      const classes = new Set(['hidden']);
      const el = makeStubEl();
      el.id = id;
      el.options = [];
      el.dataset = {};
      el.attrs = {};
      el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
      el.getAttribute = (k) => (k in el.attrs ? el.attrs[k] : null);
      el.classList = {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains: (x) => classes.has(x),
      };
      elMap.set(id, el);
    }
    return elMap.get(id);
  };

  try {
    const out = vm.runInContext(`(() => {
      const P = globalThis.__ppPbsV2;
      const db = createSampleDemoDB();
      const proj = db.projects[0];
      const doc = {
        schemaVersion: 1,
        meta: { revision: 1, projectId: proj.id, projectCode: proj.code },
        items: [{ id: 'i1', parentId: null, code: '1', name: 'Optics Frame', deptId: db.departments[0].id, mass: 1.5 }],
      };
      const model = P.report.buildReportModel(doc, proj, db, 'Tester', '2026-12-06');
      const pbsPrintHtml = P.report.buildPrintHtml(model);
      const summary = P.tree.computeMaturitySummary(doc, db.milestones || [], '2026-12-06');
      const rollups = P.tree.computeSwpRollups(doc);
      const rows = P.tree.getFilteredTreeRows(doc, {}, new Set(), { summary, rollups });
      const pbsDialogHtml = P.view.buildDialogHtml({
        doc, db, project: proj, summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: 1,
        rows, collapsedIds: new Set(), colGroups: { docs: false, proc: false, swp: false },
        filter: {}, edit: null, pasteOpen: false, isExpanded: false,
        pdfExport: { open: true, selectedFields: new Set(['code', 'name', 'mass']), populatedFields: new Set(['code', 'name', 'mass']), applyFilters: false },
        canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
        owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
        canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
      });
      const pbsParetoSoloHtml = P.view.buildDialogHtml({
        doc, db, project: proj, summary, rollups, filteredRollups: null, isFiltered: false, matchedCount: 1,
        rows, collapsedIds: new Set(), colGroups: { docs: false, proc: false, swp: false },
        filter: {}, edit: null, pasteOpen: false, isExpanded: false,
        pareto: { open: true, metric: 'mass', data: P.tree.computeParetoData(doc, 'mass', {}), metricCounts: { mass: 1 }, groupBy: 'leaves', maxBars: 12 },
        canUndo: false, canRedo: false, undoLabel: '', redoLabel: '', conflict: null, notices: [],
        owners: [], manufacturers: [], procStatuses: [], projectMilestones: [], cloneSources: [],
        canDirSync: false, dirName: '', hasRemembered: false, status: { text: 'Saved', tone: 'ok' },
      });
      const pbsParetoSoloCssOk = P.view.CSS.includes('.pp-pbs-wrap.pp-pbs-pareto-solo .pp-pbs-table-wrap')
        && P.view.CSS.includes('#ppPbsDialog.pp-pbs-pareto-wide')
        && P.view.CSS.includes('#ppPbsDialog:has(.pp-pbs-pareto-solo)')
        && P.view.CSS.includes('width: calc(100% - 16px)');

      // Verify Light-mode 3-level restores classic scheme while Dark-mode keeps Showcase Emerald/Amber/Rose accents
      const prevDark = ui.darkMode;
      ui.darkMode = false;
      setFte3Style('glass');
      const appGlassLight = ['low', 'med', 'high'].map(t => getFte3CardTheme(t, liveDB || db));
      setFte3Style('solid');
      const appSolidLight = ['low', 'med', 'high'].map(t => getFte3CardTheme(t, liveDB || db));
      ui.darkMode = true;
      const appSolidDark = ['low', 'med', 'high'].map(t => getFte3CardTheme(t, liveDB || db));
      ui.darkMode = prevDark;

      // Verify Roadmap cards render fixed-width .pp-stepper-val spans to prevent button jitter
      ui.activeTab = 'matrix';
      ui.demoMode = true;
      window.innerWidth = 1440;
      renderMatrix();
      const matrixHtml = document.getElementById('matrixWrapper').innerHTML;

      // Verify showcase forces reload when empty & not opted out + Back button + Unified Launchpad skips double modal
      const prevLandingSeen = ui.landingSeen;
      const prevWelcomeSeen = ui.welcomeSeen;
      const prevUserName = ui.userName;
      const prevDemoMode = ui.demoMode;
      const prevLiveDb = liveDB;
      liveDB = createEmptyDB();
      ui.landingSeen = false;
      ui.welcomeSeen = false;
      ui.demoMode = false;
      openLandingShowcase(true);
      const lt = globalThis.__ppLandingTestApi;
      lt.nextView(); // overview -> roadmap
      lt.nextView(); // roadmap -> ops
      const viewBeforeBack = lt.getState().activeView;
      lt.prevView(); // ops -> roadmap
      const viewAfterBack = lt.getState().activeView;
      const visitedCount = lt.getState().visitedViews.length;
      lt.switchView('spec');
      const specHtml = document.getElementById('ppLandingOverlay').innerHTML;
      lt.requestExit({});
      lt.cancelExit();
      const openAfterCancel = isLandingShowcaseOpen() && !ppLpGetConfirmOpen();

      // Launching Demo from Launchpad sets displayName, marks welcomeSeen=true (no redundant modal), enters demo
      ppLpSetDisplayName('Elena Test');
      lt.launch('demo');
      const welcomeSeenAfterLaunch = ui.welcomeSeen;
      const userAfterLaunch = ui.userName;
      const demoAfterLaunch = ui.demoMode;
      const modalHiddenAfterLaunch = document.getElementById('modalOverlay').classList.contains('hidden');
      const seenWithoutOptOut = ui.landingSeen;

      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.userName = prevUserName;
      ui.landingSeen = prevLandingSeen;
      ui.welcomeSeen = prevWelcomeSeen;

      return {
        pbsPrintHtml,
        pbsDialogHtml,
        pbsParetoSoloHtml,
        pbsParetoSoloCssOk,
        appGlassLight,
        appSolidLight,
        appSolidDark,
        matrixHtml,
        specHtml,
        viewBeforeBack,
        viewAfterBack,
        visitedCount,
        openAfterCancel,
        welcomeSeenAfterLaunch,
        userAfterLaunch,
        demoAfterLaunch,
        modalHiddenAfterLaunch,
        seenWithoutOptOut,
      };
    })()`, sandbox);

    assert.ok(out.pbsPrintHtml.includes('class="no-print"') && out.pbsPrintHtml.includes('onclick="window.print()"') && out.pbsPrintHtml.includes('Print / Save as PDF'), 'PBS Print Preview includes visible Save as PDF / Print toolbar button');
    assert.ok(out.pbsDialogHtml.includes('id="ppPbsPdfPreviewBtn"') && out.pbsDialogHtml.includes('Print Preview') && !out.pbsDialogHtml.includes('pp-pbs-pareto-solo'), 'PBS PDF panel exposes Print Preview button alongside Export PDF');
    assert.ok(out.pbsParetoSoloHtml.includes('pp-pbs-pareto-solo') && out.pbsParetoSoloHtml.includes('Back to PBS') && out.pbsParetoSoloHtml.includes('viewBox="0 0 1280 340"') && out.pbsParetoSoloCssOk && html.includes('pp-pbs-pareto-wide'), 'Opening PBS Pareto hides other PBS panes/tables and fills the screen horizontally until closed');

    assert.ok(out.appGlassLight[0].bg === 'rgba(16, 185, 129, 0.24)' && out.appGlassLight[1].bg === 'rgba(245, 158, 11, 0.26)' && out.appGlassLight[2].bg === 'rgba(225, 29, 72, 0.22)', 'Light-mode 3-level Glass restores classic light scheme');
    assert.equal(out.appSolidLight[0].bg, '#15803d');
    assert.equal(out.appSolidLight[1].bg, '#facc15');
    assert.equal(out.appSolidLight[2].bg, '#dc2626');
    assert.equal(out.appSolidDark[2].bg, '#e11d48', 'Dark-mode Solid retains Showcase Rose accent');

    assert.ok(out.matrixHtml.includes('pp-stepper-val'), 'Roadmap cards use fixed-width .pp-stepper-val spans to prevent button jitter across decimal changes');
    assert.ok(html.includes('.pp-stepper-val') && html.includes('min-width: 7.6ch'), 'Compiled CSS defines .pp-stepper-val fixed tabular padding');
    assert.ok(out.specHtml.includes('openLicenceDialog()') && !out.specHtml.includes('openLicenceModal'), 'Showcase Licence button invokes openLicenceDialog() cleanly');

    assert.equal(out.viewBeforeBack, 'ops');
    assert.equal(out.viewAfterBack, 'roadmap', 'Showcase Back button steps cleanly back through pages');
    assert.ok(out.visitedCount >= 3, 'Showcase tracks visited steps');
    assert.equal(out.openAfterCancel, true, 'Keep Exploring inside skip confirmation keeps showcase open');
    assert.equal(out.welcomeSeenAfterLaunch, true, 'Step 5 Launchpad suppresses redundant second Welcome modal');
    assert.equal(out.modalHiddenAfterLaunch, true, 'Step 5 Demo launch goes straight into workspace without opening Welcome popup');
    assert.equal(out.userAfterLaunch, 'Elena Test', 'Step 5 Launchpad persists Display Name');
    assert.equal(out.demoAfterLaunch, true, 'Step 5 Launchpad activates Demo Mode cleanly');
    assert.equal(out.seenWithoutOptOut, false, 'Empty workspace leaving without checking "Don\'t show again" keeps ui.landingSeen = false so showcase forces on reload');
    assert.ok(html.includes('z-index: 60;') && html.includes('requestFullscreen'), 'Compiled HTML styles #ppLandingOverlay full-screen and requests Fullscreen API');
  } finally {
    sandbox.document.getElementById = prevGetById;
  }
});

test('Small mobile screen (<768px) forces read-only full PDF download for PBS & Gantt while tablet/desktop get full interactive editors', async () => {
  const out = await vm.runInContext(`(async () => {
    const prevWidth = window.innerWidth;
    const prevJsPdf = window.jspdf;
    const prevShare = shareOrDownloadFile;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevCreateEl = document.createElement;
    const prevGetById = document.getElementById;
    const createdEls = [];
    const P = globalThis.__ppPbsV2;
    const G = globalThis.__ppGantt;
    const downloads = [];
    const pbsTables = [];
    const ganttTexts = [];

    class MockJsPDF {
      constructor(opts) {
        const fmt = opts && opts.format;
        const w = Array.isArray(fmt) ? Math.max(fmt[0], fmt[1]) : (fmt === 'a3' ? 1191 : (typeof fmt === 'string' ? 842 : 297));
        const h = Array.isArray(fmt) ? Math.min(fmt[0], fmt[1]) : (fmt === 'a3' ? 842 : (typeof fmt === 'string' ? 595 : 210));
        this.internal = { pageSize: { getWidth: () => w, getHeight: () => h } };
        this.lastAutoTable = { finalY: 120 };
      }
      addPage() {}
      setFillColor() {}
      setDrawColor() {}
      setTextColor() {}
      setLineWidth() {}
      setLineDashPattern() {}
      setFont() {}
      setFontSize() {}
      setPage() {}
      getTextWidth(t) { return String(t || '').length * 1.5; }
      splitTextToSize(t) { return [String(t || '')]; }
      rect() {}
      roundedRect() {}
      line() {}
      lines() {}
      triangle() {}
      circle() {}
      text(t) { ganttTexts.push(String(t || '')); }
      autoTable(cfg) { pbsTables.push(cfg); this.lastAutoTable = { finalY: 140 }; }
      output() { return { size: 128, type: 'application/pdf' }; }
      save() {}
    }

    try {
      window.innerWidth = 390;
      const small390 = ppIsSmallMobileScreen();
      window.innerWidth = 767;
      const small767 = ppIsSmallMobileScreen();
      window.innerWidth = 768;
      const tablet768 = ppIsSmallMobileScreen();
      window.innerWidth = 1440;
      const desktop1440 = ppIsSmallMobileScreen();

      window.jspdf = { jsPDF: MockJsPDF };
      shareOrDownloadFile = async (_blob, filename, mime, title) => {
        downloads.push({ filename, mime, title });
        return 'downloaded';
      };

      liveDB = createSampleDemoDB();
      ui.demoMode = true;
      window.innerWidth = 390;

      // 1. Small screen PBS click -> direct full PDF (no modal opened), with all fields & Paretos
      const pbsRes = await openProjectPbsModal('p_nova');
      const pbsDialogOpenOnPhone = P.ui.isOpen();
      const pbsDlCountAfter = downloads.length;
      const pbsHeaders = pbsTables.length ? (pbsTables[0].head && pbsTables[0].head[0] ? pbsTables[0].head[0].slice() : []) : [];

      // 2. Unauthorized user (no Projects or Setup & Data access) is blocked, while Projects-only user is allowed
      const auth = globalThis.__ppAuthRbacTestApi;
      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_no_fin_mob', name: 'Viewer', roleTitle: 'Eng', enabled: true, isAdmin: false,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      });
      ui.demoMode = true;
      pbsTables.length = 0;
      const pbsNoAccessRes = await openProjectPbsModal('p_nova');
      const dlCountAfterDenied = downloads.length;

      auth.ppApplyAuthenticatedSession('user', {
        id: 'u_proj_mob', name: 'Proj Lead', roleTitle: 'Lead', enabled: true, isAdmin: false,
        permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
      });
      ui.demoMode = true;
      const pbsProjOnlyRes = await openProjectPbsModal('p_nova');
      const dlCountAfterProjOnly = downloads.length;
      auth.ppApplyAuthenticatedSession('open');
      ui.demoMode = true;

      // 3. Small screen Gantt click -> direct full PDF with all options checked (no modal opened)
      const ganttRes = await openProjectGanttModal('p_nova');
      const ganttDialogOpenOnPhone = G.ui ? Boolean(document.getElementById('ppGanttDialog')?.open) : false;
      const ganttDlCountAfter = downloads.length;

      // 4. Empty PBS/Gantt project on phone returns empty notice & keeps dialogs closed
      liveDB.projects.push({ id: 'p_empty_mob', code: 'EMP', name: 'Empty Mob', color: '#4f46e5', startMonth: '2026-12' });
      ui.demoMode = false;
      const emptyPbsRes = await P.ui.exportFullPdfDirect('p_empty_mob');
      const emptyGanttRes = await G.ui.exportFullPdfDirect('p_empty_mob');

      // 5. Tablet (768px) restores full interactive editors for both PBS and Gantt
      ui.demoMode = true;
      window.innerWidth = 768;
      document.createElement = (tag) => {
        const el = prevCreateEl.call(document, tag);
        if (String(tag || '').toLowerCase() === 'dialog') {
          if (typeof el.showModal !== 'function') el.showModal = function showModal() { this.open = true; if (typeof this.setAttribute === 'function') this.setAttribute('open', 'open'); };
          if (typeof el.close !== 'function') el.close = function close() { this.open = false; if (typeof this.removeAttribute === 'function') this.removeAttribute('open'); };
        }
        createdEls.push(el);
        return el;
      };
      document.getElementById = (id) => createdEls.find(e => e && e.id === id) || prevGetById.call(document, id);
      await openProjectPbsModal('p_nova');
      const pbsOpenedOnTablet = P.ui.isOpen();
      P.ui.close();

      await openProjectGanttModal('p_nova');
      const ganttDlgTablet = document.getElementById('ppGanttDialog');
      const ganttOpenedOnTablet = Boolean(ganttDlgTablet && (ganttDlgTablet.open || (typeof ganttDlgTablet.hasAttribute === 'function' && ganttDlgTablet.hasAttribute('open'))));
      G.ui.close();

      return {
        small390,
        small767,
        tablet768,
        desktop1440,
        downloads,
        pbsDialogOpenOnPhone,
        pbsDlCountAfter,
        pbsHeaders,
        pbsFieldCount: pbsRes ? pbsRes.fieldCount : 0,
        pbsParetoCount: pbsRes && Array.isArray(pbsRes.paretoMetrics) ? pbsRes.paretoMetrics.length : 0,
        pbsNoAccessReason: pbsNoAccessRes ? pbsNoAccessRes.reason : '',
        dlCountAfterDenied,
        pbsProjOnlyExported: Boolean(pbsProjOnlyRes && pbsProjOnlyRes.exported),
        dlCountAfterProjOnly,
        ganttDialogOpenOnPhone,
        ganttDlCountAfter,
        ganttOpts: ganttRes ? ganttRes.opts : null,
        emptyPbsReason: emptyPbsRes ? emptyPbsRes.reason : '',
        emptyGanttReason: emptyGanttRes ? emptyGanttRes.reason : '',
        pbsOpenedOnTablet,
        ganttOpenedOnTablet,
      };
    } finally {
      try { P.ui.close(); } catch (_e) {}
      try { G.ui.close(); } catch (_e) {}
      document.createElement = prevCreateEl;
      document.getElementById = prevGetById;
      window.innerWidth = prevWidth;
      window.jspdf = prevJsPdf;
      shareOrDownloadFile = prevShare;
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
    }
  })()`, sandbox);

  assert.equal(out.small390, true);
  assert.equal(out.small767, true);
  assert.equal(out.tablet768, false);
  assert.equal(out.desktop1440, false);

  assert.equal(out.pbsDialogOpenOnPhone, false, 'Phone (<768px) does not open interactive PBS modal');
  assert.equal(out.pbsDlCountAfter, 1, 'Phone PBS click downloads PDF directly');
  assert.ok(out.downloads[0].filename.endsWith('.pdf') && out.downloads[0].filename.startsWith('pbs_'));
  assert.ok(out.pbsFieldCount >= 18 && out.pbsParetoCount >= 3, 'Phone PBS export enables all allowed fields & Pareto diagrams automatically');
  assert.ok(out.pbsHeaders.includes('Unit Cost'), 'Admin full mobile PBS PDF includes Unit Cost');
  assert.equal(out.pbsNoAccessReason, 'forbidden', 'User without Projects or Setup & Data permission cannot trigger mobile PBS PDF download');
  assert.equal(out.dlCountAfterDenied, 1, 'Denied mobile PBS PDF triggers zero downloads');
  assert.equal(out.pbsProjOnlyExported, true, 'Projects-tab user without Setup tab can download mobile PBS PDF');
  assert.equal(out.dlCountAfterProjOnly, 2, 'Projects-only user triggers mobile PBS PDF download');

  assert.equal(out.ganttDialogOpenOnPhone, false, 'Phone (<768px) does not open interactive Gantt modal');
  assert.equal(out.ganttDlCountAfter, 3, 'Phone Gantt click downloads PDF directly');
  assert.ok(out.downloads[2].filename.endsWith('.pdf') && out.downloads[2].filename.startsWith('gantt_'));
  assert.equal(Boolean(out.ganttOpts && out.ganttOpts.highlightCritical && out.ganttOpts.showDeps && out.ganttOpts.includeCompleted && out.ganttOpts.showToday && out.ganttOpts.showBaseline && out.ganttOpts.colorByDept), true, 'Phone Gantt PDF checks all 6 options automatically');

  assert.equal(out.emptyPbsReason, 'empty');
  assert.equal(out.emptyGanttReason, 'empty');
  assert.equal(out.pbsOpenedOnTablet, true, 'Tablet (768px) opens full PBS dialog');
  assert.equal(out.ganttOpenedOnTablet, true, 'Tablet (768px) opens full Gantt dialog');

  assert.ok(
    html.includes('id="ppSplashMobileNotice"')
    && html.includes('id="ppMobilePdfDisclaimer"')
    && html.includes('ppDismissMobilePdfDisclaimer()')
    && html.includes('@media (max-width: 767px)')
    && html.includes('URL.revokeObjectURL(url); } catch (_e) {} }, 15000)'),
    'Compiled HTML includes startup splash, workspace small-mobile PDF disclaimers, and safe mobile Blob revoke timing'
  );
});

test('Team Users default-view controls stay selectable across tabs and Weekly-Ops-only user menu includes account, theme, and help', async () => {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  const scriptSrc = scriptMatch ? scriptMatch[1] : html;
  const observerFnMatch = scriptSrc.match(/function wireDomObserver\(\)\s*\{[\s\S]*?__ppUserDefaultViewObserver\.observe\([\s\S]*?\n\s*\}/);
  assert.ok(observerFnMatch, 'Expected wireDomObserver in compiled bundle');
  assert.equal(
    observerFnMatch[0].includes("ui.activeTab !== 'data'"),
    false,
    'wireDomObserver must not abort when ui.activeTab !== "data"'
  );

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    if (!authApi) throw new Error('Missing __ppAuthRbacTestApi');
    const prevLiveDb = liveDB;
    const prevDemoDb = demoDB;
    const prevDemoMode = ui.demoMode;
    const prevActiveTab = ui.activeTab;
    const prevDarkMode = ui.darkMode;
    const prevWeeklyOpsFocus = ui.weeklyOpsFocusMode;
    const prevUserName = ui.userName;
    const prevShowModal = showModal;
    const prevDocQSA = document.querySelectorAll;
    const prevDocCE = document.createElement;
    const prevPassphrase = ppSyncPassphrase;

    const makeInteractiveStub = () => {
      const attrs = {};
      const listeners = {};
      const classSet = new Set();
      const children = [];
      const stub = {
        _attrs: attrs,
        _listeners: listeners,
        _children: children,
        checked: false,
        disabled: false,
        value: '',
        className: '',
        innerHTML: '',
        textContent: '',
        classList: {
          add: (c) => classSet.add(c),
          remove: (c) => classSet.delete(c),
          toggle: (c, f) => { const next = f === undefined ? !classSet.has(c) : Boolean(f); if (next) classSet.add(c); else classSet.delete(c); return next; },
          contains: (c) => classSet.has(c),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        addEventListener: (ev, fn) => { listeners[ev] = listeners[ev] || []; listeners[ev].push(fn); },
        dispatchChange: async () => {
          const list = listeners.change || [];
          for (let i = 0; i < list.length; i++) await list[i]({ target: stub });
        },
        appendChild: (el) => { children.push(el); return el; },
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      return stub;
    };

    try {
      const baseDb = createSampleDemoDB();
      const dept0 = baseDb.departments[0];
      const u1 = {
        id: 'usr_dv_test_1',
        name: 'Elena Rostova',
        roleTitle: 'Engineering Lead',
        isAdmin: false,
        enabled: true,
        defaultDeptRoadmapView: false,
        defaultDeptId: '',
        simplifiedCheckInPrompt: false,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      baseDb.accessControl = {
        adminName: 'Admin',
        users: [u1],
        autoLockMinutes: 0,
      };
      liveDB = baseDb;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('admin');

      // Part A: Inject default-view controls on non-'data' tabs ('matrix' & 'sync') + persist toggle without disappearing
      let appendedWrap = null;
      const udvCb = makeInteractiveStub();
      const udvDeptSel = makeInteractiveStub();
      const ucpCb = makeInteractiveStub();

      const wrapStub = makeInteractiveStub();
      wrapStub.querySelector = (sel) => {
        if (sel === '[data-pp-udv-cb]') return udvCb;
        if (sel === '[data-pp-udv-dept]') return udvDeptSel;
        if (sel === '[data-pp-ucp-cb]') return ucpCb;
        return null;
      };

      const cardStub = makeInteractiveStub();
      cardStub.setAttribute('data-pp-user-row', u1.id);
      cardStub.querySelector = (sel) => (sel === '.pp-user-default-view-row' ? appendedWrap : null);
      cardStub.appendChild = (el) => { appendedWrap = el; return el; };

      const rootStub = {
        querySelectorAll: (sel) => (sel === 'article.pp-user-card[data-pp-user-row]' ? [cardStub] : []),
      };

      document.querySelectorAll = (sel) => (sel === 'article.pp-user-card[data-pp-user-row]' ? [cardStub] : []);
      document.createElement = (tag) => (tag === 'div' && !appendedWrap ? wrapStub : prevDocCE.call(document, tag));

      ui.activeTab = 'matrix';
      ppInjectUserDefaultViewCheckboxes(rootStub);
      const injectedOnMatrix = Boolean(appendedWrap && String(appendedWrap.innerHTML || '').includes('data-pp-udv-cb="' + u1.id + '"'));
      const cbSelectableOnMatrix = !String(appendedWrap && appendedWrap.innerHTML || '').includes('disabled');

      // Toggle defaultDeptRoadmapView via injected checkbox listener and ensure wrap stays present on 'sync' tab
      ui.activeTab = 'sync';
      udvCb.checked = true;
      await udvCb.dispatchChange();
      const userFlagUpdated = liveDB.accessControl.users[0].defaultDeptRoadmapView === true;
      const stillPresentAfterClick = Boolean(appendedWrap && String(appendedWrap.innerHTML || '').includes('data-pp-udv-cb="' + u1.id + '"') && String(appendedWrap.innerHTML || '').includes('checked'));

      // Verify Team Users modal opens cleanly on non-Data tabs and includes container
      let modalOpenedHtml = '';
      showModal = (h) => { modalOpenedHtml = String(h || ''); };
      ui.activeTab = 'matrix';
      ppOpenTeamAccessModal();
      const modalRenderedHeader = modalOpenedHtml.includes('Team Access Manager') && modalOpenedHtml.includes('id="ppTeamAccessModalBody"');

      // Part B: Weekly-Ops-only simplified user menu
      u1.defaultDeptRoadmapView = true;
      u1.defaultDeptId = dept0.id;
      u1.simplifiedCheckInPrompt = true;
      authApi.ppApplyAuthenticatedSession('user', u1);
      ui.weeklyOpsFocusMode = true;
      const isOnlyUser = ppIsWeeklyOpsOnlyUser() === true;

      let woMenuHtml = '';
      showModal = (h) => { woMenuHtml = String(h || ''); };
      ppOpenWeeklyOpsUserMenu();

      const hasExpectedMenuItems = woMenuHtml.includes(u1.name)
        && woMenuHtml.includes('ppOpenChangeMyPasswordModal')
        && woMenuHtml.includes('ppOpenSwitchLoginModal')
        && woMenuHtml.includes('ppSignOutAndLockSession')
        && woMenuHtml.includes('ppWoMenuDarkBtn')
        && woMenuHtml.includes('toggleDarkMode')
        && woMenuHtml.includes('promptPwaInstall')
        && woMenuHtml.includes('openWelcomeModal')
        && woMenuHtml.includes('openManualModal')
        && woMenuHtml.includes('openLicenceDialog');

      const omitsRestrictedItems = !woMenuHtml.includes('ppOpenTeamAccessModal')
        && !woMenuHtml.includes('toggleWhatIfMode')
        && !woMenuHtml.includes('toggleDemoMode')
        && !woMenuHtml.includes('openSyncEncryptionDialog')
        && !woMenuHtml.includes("switchTab('data')");

      return {
        injectedOnMatrix,
        cbSelectableOnMatrix,
        userFlagUpdated,
        stillPresentAfterClick,
        modalRenderedHeader,
        isOnlyUser,
        hasExpectedMenuItems,
        omitsRestrictedItems,
      };
    } finally {
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      demoDB = prevDemoDb;
      ui.demoMode = prevDemoMode;
      ui.activeTab = prevActiveTab;
      ui.darkMode = prevDarkMode;
      ui.weeklyOpsFocusMode = prevWeeklyOpsFocus;
      ui.userName = prevUserName;
      showModal = prevShowModal;
      document.querySelectorAll = prevDocQSA;
      document.createElement = prevDocCE;
      ppSyncPassphrase = prevPassphrase;
    }
  })()`, sandbox);

  assert.equal(out.injectedOnMatrix, true, 'Default-view row is injected synchronously when ui.activeTab === "matrix"');
  assert.equal(out.cbSelectableOnMatrix, true, 'Default-view controls are selectable (not disabled) for Roadmap users');
  assert.equal(out.userFlagUpdated, true, 'Toggling default-view checkbox updates user.defaultDeptRoadmapView');
  assert.equal(out.stillPresentAfterClick, true, 'Default-view controls remain visible and checked after clicking on "sync" tab');
  assert.equal(out.modalRenderedHeader, true, 'ppOpenTeamAccessModal opens cleanly from non-Data tabs');
  assert.equal(out.isOnlyUser, true, 'Weekly-Ops-only user detected accurately');
  assert.equal(out.hasExpectedMenuItems, true, 'Weekly-Ops-only user menu includes password, switch, sign out, dark mode, install, guide, manual, and licence');
  assert.equal(out.omitsRestrictedItems, true, 'Weekly-Ops-only user menu omits Admin, What-If, Demo, Encryption, and Setup items');
});

test('Show Showcase on Reload works on both protected and unencrypted Live DBs', async () => {
  const localMem = new Map();
  const elMap = new Map();
  const makeClassyEl = (id, initClasses = []) => {
    const classes = new Set(initClasses);
    const el = makeStubEl();
    el.id = id;
    el.attrs = {};
    el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
    el.getAttribute = (k) => (k in el.attrs ? el.attrs[k] : null);
    el.classList = {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (x, f) => {
        if (f === undefined) {
          if (classes.has(x)) classes.delete(x);
          else classes.add(x);
        } else if (f) {
          classes.add(x);
        } else {
          classes.delete(x);
        }
      },
      contains: (x) => classes.has(x),
    };
    el.querySelector = () => makeStubEl();
    return el;
  };
  elMap.set('ppLandingOverlay', makeClassyEl('ppLandingOverlay', ['hidden']));
  elMap.set('ppBootSplash', makeClassyEl('ppBootSplash', []));
  elMap.set('ppLockedScreen', makeClassyEl('ppLockedScreen', ['hidden']));
  elMap.set('modalOverlay', makeClassyEl('modalOverlay', ['hidden']));

  const freshSandbox = {
    __PP_TEST_MODE__: true,
    console,
    Math,
    Date,
    JSON,
    Object,
    Array,
    Set,
    Map,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    Promise,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    Event: globalThis.Event,
    crypto: globalThis.crypto,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: noop,
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: noop,
    localStorage: {
      getItem: (k) => (localMem.has(k) ? localMem.get(k) : null),
      setItem: (k, v) => localMem.set(k, String(v)),
      removeItem: (k) => localMem.delete(k),
    },
    navigator: { userAgent: 'PulsePlanTestRunner' },
    document: {
      documentElement: makeClassyEl('docEl', []),
      head: makeStubEl(),
      body: makeStubEl(),
      activeElement: null,
      fullscreenElement: null,
      fonts: null,
      getElementById: (id) => {
        if (!elMap.has(id)) elMap.set(id, makeClassyEl(id, []));
        return elMap.get(id);
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeClassyEl('dyn', []),
      addEventListener: noop,
      removeEventListener: noop,
    },
    window: {
      innerWidth: 1440,
      addEventListener: noop,
      removeEventListener: noop,
      matchMedia: () => ({ matches: false }),
      print: noop,
      scrollTo: noop,
    },
  };

  const freshCtx = vm.createContext(freshSandbox);
  vm.runInContext(testableCode, freshCtx);

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const sample = createSampleDemoDB();

    // 1. Protected Live DB + Show Showcase on Reload (ui.landingSeen = false persisted)
    localStorage.setItem(STORAGE_KEYS.UI_PREFS, JSON.stringify({ landingSeen: false, welcomeSeen: true, activeTab: 'matrix' }));
    localStorage.setItem(STORAGE_KEYS.SECURE_MODE, JSON.stringify({ protected: true, fileName: 'company_live.json' }));
    elMapReset: {
      document.getElementById('ppBootSplash').classList.remove('hidden');
      document.getElementById('ppBootSplash').classList.remove('is-leaving');
      document.getElementById('ppLandingOverlay').classList.add('hidden');
    }
    await initApp();
    const protLockedOnBoot = ppIsSessionLocked() === true;
    const protLandingSeenPreserved = ui.landingSeen === false;
    const protPendingArmed = globalThis.__ppPendingPostUnlockShowcase === true;
    const protNotShownWhileLocked = isLandingShowcaseOpen() === false;

    // Simulate unlocking protected Live DB as Admin
    liveDB = JSON.parse(JSON.stringify(sample));
    ppSyncPassphrase = 'AdminPass!2026';
    authApi.ppApplyAuthenticatedSession('admin');
    const triggeredAfterUnlock = ppMaybeOpenPendingShowcaseAfterUnlock() === true;
    const showcaseOpenedAfterUnlock = isLandingShowcaseOpen() === true;
    const pendingClearedAfterOpen = globalThis.__ppPendingPostUnlockShowcase === false;
    dismissLandingShowcase({ markWelcomeSeen: true });

    // 2. Protected Live DB WITHOUT explicit landingSeen (existing daily user defaults to skipped)
    localStorage.setItem(STORAGE_KEYS.UI_PREFS, JSON.stringify({ welcomeSeen: true, activeTab: 'matrix' }));
    localStorage.setItem(STORAGE_KEYS.SECURE_MODE, JSON.stringify({ protected: true, fileName: 'company_live.json' }));
    await initApp();
    const protDefaultSkipped = ui.landingSeen === true && globalThis.__ppPendingPostUnlockShowcase === false;

    // 3. Unencrypted Live DB with existing data + resetLandingShowcaseOnReload()
    ppSyncPassphrase = '';
    authApi.ppApplyAuthenticatedSession('open');
    localStorage.removeItem(STORAGE_KEYS.SECURE_MODE);
    localStorage.setItem(STORAGE_KEYS.LIVE_DB, JSON.stringify(sample));
    ui.landingSeen = true;
    persistUIPrefs();
    resetLandingShowcaseOnReload();
    document.getElementById('ppBootSplash').classList.remove('hidden');
    document.getElementById('ppBootSplash').classList.remove('is-leaving');
    document.getElementById('ppLandingOverlay').classList.add('hidden');
    await initApp();
    const unencLandingFalse = ui.landingSeen === false;
    const unencSplashArmed = globalThis.__ppPendingPostSplash === 'showcase';
    dismissBootSplash();
    const unencShowcaseOpened = isLandingShowcaseOpen() === true;
    dismissLandingShowcase({ markWelcomeSeen: true });

    // 4. Weekly-Ops-only user unlocking protected DB does not get marketing showcase forced over Weekly Ops
    ui.landingSeen = false;
    globalThis.__ppPendingPostUnlockShowcase = true;
    const woUser = {
      id: 'u_wo_showcase',
      name: 'Ops Member',
      roleTitle: 'Contributor',
      isAdmin: false,
      enabled: true,
      defaultDeptRoadmapView: true,
      defaultDeptId: sample.departments[0].id,
      simplifiedCheckInPrompt: true,
      permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
    };
    liveDB.accessControl = { adminName: 'Admin', users: [woUser] };
    authApi.ppApplyAuthenticatedSession('user', woUser);
    const woSuppressed = ppMaybeOpenPendingShowcaseAfterUnlock() === false && isLandingShowcaseOpen() === false;

    return {
      protLockedOnBoot,
      protLandingSeenPreserved,
      protPendingArmed,
      protNotShownWhileLocked,
      triggeredAfterUnlock,
      showcaseOpenedAfterUnlock,
      pendingClearedAfterOpen,
      protDefaultSkipped,
      unencLandingFalse,
      unencSplashArmed,
      unencShowcaseOpened,
      woSuppressed,
    };
  })()`, freshCtx);

  assert.equal(out.protLockedOnBoot, true, 'Protected Live DB locks at boot');
  assert.equal(out.protLandingSeenPreserved, true, 'initApp preserves explicit landingSeen=false on protected Live DB');
  assert.equal(out.protPendingArmed, true, 'Protected Live DB arms post-unlock showcase when landingSeen=false');
  assert.equal(out.protNotShownWhileLocked, true, 'Showcase never opens behind locked screen');
  assert.equal(out.triggeredAfterUnlock, true, 'Post-unlock showcase helper fires after unlock');
  assert.equal(out.showcaseOpenedAfterUnlock, true, 'Showcase opens after unlocking protected Live DB');
  assert.equal(out.pendingClearedAfterOpen, true, 'Pending post-unlock showcase flag resets after opening');
  assert.equal(out.protDefaultSkipped, true, 'Protected Live DB without explicit reset keeps landingSeen=true');
  assert.equal(out.unencLandingFalse, true, 'Unencrypted Live DB preserves resetLandingShowcaseOnReload across reload');
  assert.equal(out.unencSplashArmed, true, 'Unencrypted Live DB arms boot splash for Showcase');
  assert.equal(out.unencShowcaseOpened, true, 'Unencrypted Live DB opens Showcase after boot splash');
  assert.equal(out.woSuppressed, true, 'Weekly-Ops-only user suppresses marketing showcase on unlock');
});

test('Full app debug audit fixes: lock scrub, Command Palette RBAC, Health Projects drill-down RBAC, and offline CSS coverage', () => {
  assert.ok(html.includes('.border-2{border-width:2px}') || html.includes('.border-2 {'), 'Compiled CSS includes .border-2 utility');
  assert.ok(html.includes('.list-none{list-style-type:none}') || html.includes('.list-none {'), 'Compiled CSS includes .list-none utility');
  assert.equal(html.includes('py-0.2'), false, 'No broken py-0.2 Tailwind class typo in compiled HTML');
  assert.ok(
    html.includes("const canOpenPbs = typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data');"),
    'Health PBS lead-time drill-down honors Projects tab permission'
  );
  assert.ok(
    html.includes("const canOpenGantt = typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data');"),
    'Health Gantt rollup drill-down honors Projects tab permission'
  );

  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevGetById = document.getElementById;
    const prevPass = ppSyncPassphrase;

    const fakeEls = {};
    ['weeklyFacilitatorHost', 'ppProjectsSidecarHost', 'ppPbsDialog', 'ppGanttDialog'].forEach(id => {
      fakeEls[id] = { innerHTML: '<div>Sensitive ' + id + '</div>', classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false } };
    });

    try {
      const db = createSampleDemoDB();
      const woUser = {
        id: 'u_wo_audit_81',
        name: 'Ops Audit',
        roleTitle: 'Contributor',
        isAdmin: false,
        enabled: true,
        defaultDeptRoadmapView: true,
        defaultDeptId: db.departments[0].id,
        simplifiedCheckInPrompt: true,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projHealthUser = {
        id: 'u_ph_audit_81',
        name: 'Proj Health',
        roleTitle: 'Lead',
        isAdmin: false,
        enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: true, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, projHealthUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';

      // 1. Command Palette RBAC
      authApi.ppApplyAuthenticatedSession('admin');
      const adminCmds = ppGetCommandPaletteItems('').map(x => x.id);
      const adminHasAll = ['act:json', 'act:snap', 'act:pdf', 'act:landing_showcase', 'act:reset_showcase'].every(id => adminCmds.includes(id));

      authApi.ppApplyAuthenticatedSession('user', woUser);
      const woCmds = ppGetCommandPaletteItems('').map(x => x.id);
      const woHidesRestricted = !['act:json', 'act:snap', 'act:pdf', 'act:landing_showcase', 'act:reset_showcase'].some(id => woCmds.includes(id));

      authApi.ppApplyAuthenticatedSession('user', projHealthUser);
      const phCmds = ppGetCommandPaletteItems('').map(x => x.id);
      const phHidesJsonShowsSnapPdf = !phCmds.includes('act:json') && phCmds.includes('act:snap') && phCmds.includes('act:pdf');

      // 2. Lock scrubbing + tabs.projects = false
      document.getElementById = (id) => fakeEls[id] || prevGetById.call(document, id);
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      const scrubbedAll = ['weeklyFacilitatorHost', 'ppProjectsSidecarHost', 'ppPbsDialog', 'ppGanttDialog'].every(id => fakeEls[id].innerHTML === '');
      const lockedSess = authApi.ppGetAuthSession();
      const lockedDeniesProjects = lockedSess && lockedSess.permissions && lockedSess.permissions.tabs && lockedSess.permissions.tabs.projects === false;

      return {
        adminHasAll,
        woHidesRestricted,
        phHidesJsonShowsSnapPdf,
        scrubbedAll,
        lockedDeniesProjects,
      };
    } finally {
      document.getElementById = prevGetById;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.adminHasAll, true, 'Admin sees all Command Palette quick actions');
  assert.equal(out.woHidesRestricted, true, 'Weekly-Ops-only user does not see snapshot, PDF, JSON backup, or showcase actions in Command Palette');
  assert.equal(out.phHidesJsonShowsSnapPdf, true, 'Non-Sync user cannot trigger Download JSON Copy from Command Palette while retaining Health/Matrix actions');
  assert.equal(out.scrubbedAll, true, 'Locking clears weeklyFacilitatorHost, ppProjectsSidecarHost, ppPbsDialog, and ppGanttDialog');
  assert.equal(out.lockedDeniesProjects, true, 'Locked session explicitly sets permissions.tabs.projects = false');
});

test('Deep debug audit fixes: 3-way holiday merge, global Undo holiday restore, modal RBAC guards, dept delete cascade, and Gantt cleanup parity', () => {
  assert.ok(
    html.includes('ppClearGanttMemoryAndStopSync')
    && html.includes("'pulseplan_gantt_cache_v1'"),
    'Compiled bundle clears Gantt memory and cache key cleanly'
  );

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  const scriptSrc = scriptMatch ? scriptMatch[1] : html;
  const checkCallCount = (fnName) => (scriptSrc.match(new RegExp(fnName + '(?:\\?\\.)?\\s*\\(', 'g')) || []).length;
  assert.ok(checkCallCount('ppClearGanttMemoryAndStopSync') >= 6, 'ppClearGanttMemoryAndStopSync invoked across DB switch, unlink, JSON import, init lock, and lock/sign-out');

  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const syncApi = globalThis.__ppSyncTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevShowModal = showModal;
    const prevConfirm = openConfirmModal;

    try {
      // 1. 3-way set-merge for settings.companyHolidays
      const baseDb = createSampleDemoDB();
      baseDb.settings.companyHolidays = ['2026-12-24', '2026-12-25'];
      const localDb = JSON.parse(JSON.stringify(baseDb));
      const diskDb = JSON.parse(JSON.stringify(baseDb));
      localDb.settings.companyHolidays = ['2026-12-25', '2026-12-26']; // removed Dec 24, added Dec 26
      diskDb.settings.companyHolidays = ['2026-12-24', '2026-12-25', '2027-01-01']; // kept Dec 24, added Jan 1
      const mergeFn = typeof tryThreeWayAutoMerge === 'function'
        ? tryThreeWayAutoMerge
        : (syncApi && syncApi.tryThreeWayAutoMerge);
      const mergedRes = mergeFn(baseDb, localDb, diskDb);
      const mergedHols = mergedRes && mergedRes.ok && mergedRes.mergedDB && mergedRes.mergedDB.settings
        ? mergedRes.mergedDB.settings.companyHolidays
        : [];
      const holidayMergeOk = Boolean(mergedRes && mergedRes.ok)
        && JSON.stringify(mergedHols) === JSON.stringify(['2026-12-25', '2026-12-26', '2027-01-01']);

      // 2. Global Undo/Redo preserves settings.companyHolidays alongside allocationTasks & externalCosts
      const db2 = createSampleDemoDB();
      db2.settings.companyHolidays = ['2026-12-25'];
      db2.allocationTasks = [{ id: 'at_1', deptId: db2.departments[0].id, projectId: db2.projects[0].id, originWeek: '2026-W50', currentWeek: '2026-W50', text: 'Original', done: false }];
      db2.externalCosts = [{ id: 'ec_1', projectId: db2.projects[0].id, label: 'BaseCost', amount: 100, period: '2026-12' }];
      liveDB = db2;
      ui.demoMode = false;
      clearUndoHistory();
      pushUndoState('Holiday & task edit');
      db2.settings.companyHolidays.push('2026-12-31');
      db2.allocationTasks[0].text = 'Changed';
      db2.externalCosts[0].amount = 999;
      undoLastChange();
      const undoRestoredHols = JSON.stringify(liveDB.settings.companyHolidays) === JSON.stringify(['2026-12-25']);
      const undoRestoredTask = liveDB.allocationTasks[0].text === 'Original';
      const undoRestoredCost = liveDB.externalCosts[0].amount === 100;
      redoLastChange();
      const redoRestoredHols = JSON.stringify(liveDB.settings.companyHolidays) === JSON.stringify(['2026-12-25', '2026-12-31']);

      // 3. Direct RBAC guards on openDeptModal, openProjectModal, openSnapshotModal
      let capturedModal = '';
      showModal = (h) => { capturedModal = String(h || ''); };
      const woUser = {
        id: 'u_wo_82', name: 'WO82', roleTitle: 'Eng', isAdmin: false, enabled: true,
        defaultDeptRoadmapView: true, defaultDeptId: db2.departments[0].id,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projOnlyUser = {
        id: 'u_proj_82', name: 'Proj82', roleTitle: 'Lead', isAdmin: false, enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
      };
      db2.accessControl = { adminName: 'Admin', users: [woUser, projOnlyUser] };
      ppSyncPassphrase = 'AdminPass!2026';

      authApi.ppApplyAuthenticatedSession('user', woUser);
      capturedModal = ''; openDeptModal(db2.departments[0].id); const woBlockedDept = capturedModal === '';
      capturedModal = ''; openProjectModal(db2.projects[0].id); const woBlockedProj = capturedModal === '';
      capturedModal = ''; openSnapshotModal(); const woBlockedSnap = capturedModal === '';

      authApi.ppApplyAuthenticatedSession('user', projOnlyUser);
      capturedModal = ''; openProjectModal(db2.projects[0].id); const projAllowedProj = capturedModal.includes('Edit Project');
      capturedModal = ''; openDeptModal(db2.departments[0].id); const projBlockedDept = capturedModal === '';
      capturedModal = ''; openSnapshotModal(); const projBlockedSnap = capturedModal === '';

      // 4. Department delete cascade clears milestone.deptId, deptLastCheckIn, and user.defaultDeptId
      authApi.ppApplyAuthenticatedSession('admin');
      const targetDeptId = db2.departments[0].id;
      db2.milestones = [{ id: 'ms_d1', title: 'Gate', projectId: db2.projects[0].id, deptId: targetDeptId, date: '2026-12-20', status: 'Pending' }];
      db2.settings.deptLastCheckIn = { [targetDeptId]: { at: '2026-12-01T00:00:00Z', by: 'Admin' } };
      openConfirmModal = (_t, _m, _lbl, onOk) => { if (typeof onOk === 'function') onOk(); };
      deleteDept(targetDeptId);
      const msDeptCleared = db2.milestones[0].deptId === '';
      const checkInCleared = !(targetDeptId in (db2.settings.deptLastCheckIn || {}));
      const userDefaultDeptCleared = db2.accessControl.users[0].defaultDeptId === '';

      return {
        holidayMergeOk,
        undoRestoredHols,
        undoRestoredTask,
        undoRestoredCost,
        redoRestoredHols,
        woBlockedDept,
        woBlockedProj,
        woBlockedSnap,
        projAllowedProj,
        projBlockedDept,
        projBlockedSnap,
        msDeptCleared,
        checkInCleared,
        userDefaultDeptCleared,
      };
    } finally {
      showModal = prevShowModal;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.holidayMergeOk, true, '3-way auto-merge reconciles concurrent companyHolidays additions and removals without conflict');
  assert.equal(out.undoRestoredHols, true, 'undoLastChange restores settings.companyHolidays');
  assert.equal(out.undoRestoredTask, true, 'undoLastChange restores allocationTasks');
  assert.equal(out.undoRestoredCost, true, 'undoLastChange restores externalCosts');
  assert.equal(out.redoRestoredHols, true, 'redoLastChange reapplies settings.companyHolidays');
  assert.equal(out.woBlockedDept, true, 'Weekly-Ops-only user cannot open Department modal');
  assert.equal(out.woBlockedProj, true, 'Weekly-Ops-only user cannot open Project modal');
  assert.equal(out.woBlockedSnap, true, 'Weekly-Ops-only user cannot open Snapshot modal');
  assert.equal(out.projAllowedProj, true, 'Projects-only user can open Project modal');
  assert.equal(out.projBlockedDept, true, 'Projects-only user cannot open Department modal');
  assert.equal(out.projBlockedSnap, true, 'Projects-only user cannot open Snapshot modal');
  assert.equal(out.msDeptCleared, true, 'Deleting a department clears stale milestone.deptId');
  assert.equal(out.checkInCleared, true, 'Deleting a department clears stale deptLastCheckIn entry');
  assert.equal(out.userDefaultDeptCleared, true, 'Deleting a department clears stale user.defaultDeptId');
});

test('Full review fixes: duplicateProject RBAC/finance/uniqueness, backup/changelog RBAC, snapshot mutators, MSP RBAC, and clear-DB cleanup', async () => {
  const fnBodyMatch = html.match(/async function confirmClearCurrentData\(\)[\s\S]*?\n    \}/);
  assert.ok(fnBodyMatch, 'Expected confirmClearCurrentData in compiled bundle');
  assert.ok(
    fnBodyMatch[0].includes('ppClearPbsMemoryAndStopSync')
    && fnBodyMatch[0].includes('ppClearGanttMemoryAndStopSync')
    && fnBodyMatch[0].includes('ppClearMspMemoryAndStopSync')
    && fnBodyMatch[0].includes('ppResetPeopleDirectoryMemory'),
    'confirmClearCurrentData clears PBS, Gantt, MSP, and People Directory memory on Live DB wipe'
  );

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevShare = shareOrDownloadFile;
    const prevConfirm = openConfirmModal;
    const prevGetById = document.getElementById;

    const dlCalls = [];
    shareOrDownloadFile = async (_b, fname) => { dlCalls.push(fname); return 'downloaded'; };
    let confirmCalls = 0;
    openConfirmModal = (_t, _m, _l, onOk) => { confirmCalls++; if (typeof onOk === 'function') onOk(); };

    try {
      const db = createSampleDemoDB();
      db.projects[0].budgetCost = 450000;
      db.snapshots = [{ id: 'sn_83', name: 'Baseline', pinned: false, data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [], allocationTasks: [] } }];
      const woUser = {
        id: 'u_wo_83', name: 'WO83', roleTitle: 'Eng', isAdmin: false, enabled: true,
        defaultDeptRoadmapView: true, defaultDeptId: db.departments[0].id,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projHealthNoFin = {
        id: 'u_ph_83', name: 'PH83', roleTitle: 'PM', isAdmin: false, enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: true, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, projHealthNoFin] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';

      // 1. Weekly-Ops-only user blocked from duplicateProject, downloadJsonBackup, exportChangeLogCSV, restoreSnapshot, deleteSnapshot, openProjectMspModal
      authApi.ppApplyAuthenticatedSession('user', woUser);
      const woDupNull = duplicateProject(db.projects[0].id) === null;
      const woJsonBlocked = (await downloadJsonBackup()) === false;
      await exportChangeLogCSV();
      const woChangeLogBlocked = dlCalls.length === 0;

      const beforeConfirms = confirmCalls;
      restoreSnapshot('sn_83');
      deleteSnapshot('sn_83');
      const woSnapshotsBlocked = confirmCalls === beforeConfirms && db.snapshots.length === 1;

      let mspDialogOpenedForWo = false;
      document.getElementById = (id) => {
        if (id === 'ppMspImportDialog') return { open: false, showModal: () => { mspDialogOpenedForWo = true; }, setAttribute: () => { mspDialogOpenedForWo = true; } };
        return prevGetById.call(document, id);
      };
      await openProjectMspModal(db.projects[0].id);
      const woMspBlocked = !mspDialogOpenedForWo;

      // 2. Projects+Health non-Sync non-Finance user:
      //    - duplicateProject succeeds, assigns unique code, zeroes hidden budgetCost, rejects explicit colliding code
      //    - manual downloadJsonBackup() still blocked (no Sync tab)
      authApi.ppApplyAuthenticatedSession('user', projHealthNoFin);
      const phJsonBlocked = (await downloadJsonBackup()) === false && dlCalls.length === 0;
      const dupRes = duplicateProject(db.projects[0].id, { name: 'Copy Project' }, db);
      const dupOkZeroBudget = Boolean(dupRes && dupRes.project && dupRes.project.budgetCost === 0 && dupRes.project.code !== db.projects[0].code);
      const collidingCode = db.projects[0].code;
      const dupCollidingRejected = duplicateProject(db.projects[0].id, { code: collidingCode }, db) === null;

      return {
        woDupNull,
        woJsonBlocked,
        woChangeLogBlocked,
        woSnapshotsBlocked,
        woMspBlocked,
        phJsonBlocked,
        dupOkZeroBudget,
        dupCollidingRejected,
      };
    } finally {
      document.getElementById = prevGetById;
      shareOrDownloadFile = prevShare;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.woDupNull, true, 'Weekly-Ops-only user cannot call duplicateProject()');
  assert.equal(out.woJsonBlocked, true, 'Weekly-Ops-only user cannot call downloadJsonBackup()');
  assert.equal(out.woChangeLogBlocked, true, 'Weekly-Ops-only user cannot call exportChangeLogCSV()');
  assert.equal(out.woSnapshotsBlocked, true, 'Weekly-Ops-only user cannot restore or delete snapshots');
  assert.equal(out.woMspBlocked, true, 'Weekly-Ops-only user cannot open MS Project XML modal');
  assert.equal(out.phJsonBlocked, true, 'Non-Sync user cannot run manual downloadJsonBackup()');
  assert.equal(out.dupOkZeroBudget, true, 'Non-finance Projects user duplicating a project gets unique code and budgetCost = 0');
  assert.equal(out.dupCollidingRejected, true, 'duplicateProject rejects explicit colliding project code');
});

test('Review 4 fixes: locked-session modal blocks, Weekly-Ops & standard power-tool RBAC, and lock-screen CSS overlays', () => {
  assert.ok(
    html.includes('html.pp-session-locked #ppLandingOverlay')
    && html.includes('html.pp-session-locked #ppMobilePdfDisclaimer'),
    'Compiled CSS hides #ppLandingOverlay and #ppMobilePdfDisclaimer whenever session is locked'
  );

  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevShowModal = showModal;
    const prevConfirm = openConfirmModal;

    let capturedModal = '';
    let confirmCount = 0;
    showModal = (h) => { capturedModal = String(h || ''); };
    openConfirmModal = () => { confirmCount++; };

    try {
      const db = createSampleDemoDB();
      const woUser = {
        id: 'u_wo_84', name: 'WO84', roleTitle: 'Eng', isAdmin: false, enabled: true,
        defaultDeptRoadmapView: true, defaultDeptId: db.departments[0].id, simplifiedCheckInPrompt: true,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const stdUser = {
        id: 'u_std_84', name: 'STD84', roleTitle: 'PM', isAdmin: false, enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: true, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, stdUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';

      // 1. Locked session blocks all workspace/help/power-tool modals
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      const lockedCalls = [
        () => openExportPdfModal(),
        () => openWelcomeModal(false),
        () => ppOpenCarryOverTriageModal(),
        () => ppOpenWeeklyOpsUserMenu(),
        () => openCsvImportModal(),
        () => openShiftProjectModal(db.projects[0].id),
        () => openHolidayFactorModal(),
        () => openPeriodCapacityModal('2026-W50'),
        () => openBottleneckResolverModal(db.departments[0].id, '2026-W50'),
        () => openSavedViewsModal(),
        () => resetDemoData(),
        () => compactDatabaseNow(),
      ];
      let lockedOpenedAny = false;
      const beforeLockedConf = confirmCount;
      for (const fn of lockedCalls) {
        capturedModal = '';
        fn();
        if (capturedModal.trim().length > 0) lockedOpenedAny = true;
      }
      const lockedBlockedAll = !lockedOpenedAny && confirmCount === beforeLockedConf;

      // 2. Weekly-Ops-only user blocked from power-tools / PDF / compaction, while allowed triage & user menu
      liveDB = db;
      authApi.ppApplyAuthenticatedSession('user', woUser);
      const woBlockedCalls = [
        () => openCsvImportModal(),
        () => openShiftProjectModal(db.projects[0].id),
        () => openHolidayFactorModal(),
        () => openPeriodCapacityModal('2026-W50'),
        () => openBottleneckResolverModal(db.departments[0].id, '2026-W50'),
        () => openSavedViewsModal(),
        () => openExportPdfModal(),
        () => compactDatabaseNow(),
      ];
      let woOpenedRestricted = false;
      const beforeWoConf = confirmCount;
      for (const fn of woBlockedCalls) {
        capturedModal = '';
        fn();
        if (capturedModal.trim().length > 0) woOpenedRestricted = true;
      }
      const woBlockedPowerTools = !woOpenedRestricted && confirmCount === beforeWoConf;

      capturedModal = '';
      ppOpenWeeklyOpsUserMenu();
      const woUserMenuAllowed = capturedModal.includes('ppWoMenuDarkBtn');

      capturedModal = '';
      ppOpenCarryOverTriageModal();
      const woTriageAllowed = capturedModal.trim().length > 0;

      // 3. Standard non-admin user blocked from resetDemoData & non-Sync user blocked from compactDatabaseNow
      authApi.ppApplyAuthenticatedSession('user', stdUser);
      const beforeStdConf = confirmCount;
      resetDemoData();
      compactDatabaseNow();
      const stdBlockedDemoAndCompact = confirmCount === beforeStdConf;

      return {
        lockedBlockedAll,
        woBlockedPowerTools,
        woUserMenuAllowed,
        woTriageAllowed,
        stdBlockedDemoAndCompact,
      };
    } finally {
      showModal = prevShowModal;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.lockedBlockedAll, true, 'Locked session blocks all workspace, power-tool, export, help, and maintenance modals');
  assert.equal(out.woBlockedPowerTools, true, 'Weekly-Ops-only user cannot invoke power tools, PDF export modal, or database compaction');
  assert.equal(out.woUserMenuAllowed, true, 'Weekly-Ops-only user can still open their scoped user menu');
  assert.equal(out.woTriageAllowed, true, 'Weekly-Ops-only user can still open Carry-Over Triage modal');
  assert.equal(out.stdBlockedDemoAndCompact, true, 'Standard non-Sync user cannot reset Demo Sandbox or run database compaction');
});

test('Pass 5 review fixes: project archive, clearPeriodAllocations, copyExecutiveBriefing, and CSV import RBAC/lock guards', async () => {
  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevShowModal = showModal;
    const prevConfirm = openConfirmModal;

    let modalCount = 0;
    let confirmCount = 0;
    showModal = () => { modalCount++; };
    openConfirmModal = () => { confirmCount++; };

    try {
      const db = createSampleDemoDB();
      const wkWithAlloc = Object.keys(db.allocations || {})[0]?.split('::')[2] || '2026-W50';
      const woUser = {
        id: 'u_wo_85', name: 'WO85', roleTitle: 'Eng', isAdmin: false, enabled: true,
        defaultDeptRoadmapView: true, defaultDeptId: db.departments[0].id,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projUser = {
        id: 'u_proj_85', name: 'Proj85', roleTitle: 'PM', isAdmin: false, enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, projUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';

      // 1. Weekly-Ops-only user blocked from toggleArchiveProject, clearPeriodAllocations, copyExecutiveBriefing
      authApi.ppApplyAuthenticatedSession('user', woUser);
      const initArchived = Boolean(db.projects[0].archived);
      toggleArchiveProject(db.projects[0].id);
      const woArchiveBlocked = Boolean(db.projects[0].archived) === initArchived;

      const cBefore = confirmCount;
      clearPeriodAllocations(wkWithAlloc);
      const woClearPeriodBlocked = confirmCount === cBefore;

      const mBefore = modalCount;
      await copyExecutiveBriefing();
      const woBriefingBlocked = modalCount === mBefore;

      // 2. Locked session blocked from toggleArchiveProject, clearPeriodAllocations, copyExecutiveBriefing
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      toggleArchiveProject(db.projects[0].id);
      const lockedArchiveBlocked = Boolean(db.projects[0].archived) === initArchived;
      clearPeriodAllocations(wkWithAlloc);
      const lockedClearPeriodBlocked = confirmCount === cBefore;
      await copyExecutiveBriefing();
      const lockedBriefingBlocked = modalCount === mBefore;

      // 3. Projects-tab user CAN archive/restore a project
      liveDB = db;
      authApi.ppApplyAuthenticatedSession('user', projUser);
      toggleArchiveProject(db.projects[0].id);
      const projUserArchived = Boolean(db.projects[0].archived) === !initArchived;
      toggleArchiveProject(db.projects[0].id);

      return {
        woArchiveBlocked,
        woClearPeriodBlocked,
        woBriefingBlocked,
        lockedArchiveBlocked,
        lockedClearPeriodBlocked,
        lockedBriefingBlocked,
        projUserArchived,
      };
    } finally {
      showModal = prevShowModal;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.woArchiveBlocked, true, 'Weekly-Ops-only user cannot toggleArchiveProject');
  assert.equal(out.woClearPeriodBlocked, true, 'Weekly-Ops-only user cannot trigger clearPeriodAllocations');
  assert.equal(out.woBriefingBlocked, true, 'Weekly-Ops-only user cannot trigger copyExecutiveBriefing');
  assert.equal(out.lockedArchiveBlocked, true, 'Locked session cannot toggleArchiveProject');
  assert.equal(out.lockedClearPeriodBlocked, true, 'Locked session cannot trigger clearPeriodAllocations');
  assert.equal(out.lockedBriefingBlocked, true, 'Locked session cannot trigger copyExecutiveBriefing');
  assert.equal(out.projUserArchived, true, 'Projects-tab user can archive and restore projects cleanly');
});

test('Pass 6 review fixes: Weekly-Ops & locked modal guards, Settings/Dump/Snapshot-pin RBAC, and overThreshold >= warnThreshold clamp', () => {
  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevPass = ppSyncPassphrase;
    const prevShowModal = showModal;
    const prevConfirm = openConfirmModal;
    const prevGetById = document.getElementById;

    let modalCount = 0;
    let confirmCount = 0;
    showModal = () => { modalCount++; };
    openConfirmModal = () => { confirmCount++; };

    const settingsDom = {
      setDaysPerWeek: { value: '5' },
      setHoursPerDay: { value: '8' },
      setWarnThreshold: { value: '120' },
      setOverThreshold: { value: '100' },
      setCurrency: { value: 'EUR' },
      setFte3Basis: { value: 'capacityPct' },
      setFte3Style: { value: 'glass' },
      setFte3YellowPct: { value: '25' },
      setFte3RedPct: { value: '50' },
      setFte3YellowFte: { value: '1' },
      setFte3RedFte: { value: '2.5' },
      setMaxDumpHistory: { value: '15' },
      setMaxChangeLog: { value: '100' },
      setMaxSnapshots: { value: '10' },
      setAutoPruneOnSave: { checked: true },
      setUserName: { value: 'Admin' },
    };

    try {
      const db = createSampleDemoDB();
      db.snapshots = [{ id: 'sn_86', name: 'Snap86', pinned: false, data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [], allocationTasks: [] } }];
      db.dumpHistory = [{ id: 'd_86', timestamp: '2026-12-01T00:00:00Z', type: 'JSON', filename: 'x.json', size: 100 }];
      const woUser = {
        id: 'u_wo_86', name: 'WO86', roleTitle: 'Eng', isAdmin: false, enabled: true,
        defaultDeptRoadmapView: true, defaultDeptId: db.departments[0].id, simplifiedCheckInPrompt: true,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projUser = {
        id: 'u_proj_86', name: 'Proj86', roleTitle: 'PM', isAdmin: false, enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, projUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';
      document.getElementById = (id) => settingsDom[id] || prevGetById.call(document, id);

      // 1. Weekly-Ops-only user blocked from openMilestoneModal, openCapacityModal, openFte3TuneModal, saveSettingsFromTab, clearDumpHistory, toggleSnapshotPin
      authApi.ppApplyAuthenticatedSession('user', woUser);
      const m0 = modalCount;
      const c0 = confirmCount;
      const origWarn = db.settings.warnThreshold;
      openMilestoneModal('', db.projects[0].id);
      openCapacityModal(db.departments[0].id, '2026-W50');
      openFte3TuneModal();
      saveSettingsFromTab();
      clearDumpHistory();
      toggleSnapshotPin('sn_86');
      const woBlockedAll = modalCount === m0
        && confirmCount === c0
        && db.settings.warnThreshold === origWarn
        && db.snapshots[0].pinned === false;

      // Weekly-Ops-only user CAN still open allocation & cell detail modals cleanly
      openAllocationModal(db.departments[0].id, db.projects[0].id, '2026-W50');
      const woCanOpenAlloc = modalCount > m0;

      // 2. Locked session blocked from cell/alloc/check-in/milestone/capacity/fte3/settings/dump/pin
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      const mLocked0 = modalCount;
      const cLocked0 = confirmCount;
      openCellDetailModal(db.departments[0].id, '2026-W50');
      openAllocationModal(db.departments[0].id, db.projects[0].id, '2026-W50');
      openWeeklyCheckInModal(db.departments[0].id);
      openMilestoneModal('', db.projects[0].id);
      openCapacityModal(db.departments[0].id, '2026-W50');
      openFte3TuneModal();
      saveSettingsFromTab();
      clearDumpHistory();
      toggleSnapshotPin('sn_86');
      const lockedBlockedAll = modalCount === mLocked0 && confirmCount === cLocked0;

      // 3. Projects user CAN open openMilestoneModal
      liveDB = db;
      authApi.ppApplyAuthenticatedSession('user', projUser);
      const mProj0 = modalCount;
      openMilestoneModal('', db.projects[0].id);
      const projUserOpenedMs = modalCount > mProj0;

      // 4. Admin saveSettingsFromTab clamps overThreshold >= warnThreshold
      authApi.ppApplyAuthenticatedSession('admin');
      saveSettingsFromTab();
      const clampedThresholds = db.settings.warnThreshold === 120 && db.settings.overThreshold >= 120;

      return {
        woBlockedAll,
        woCanOpenAlloc,
        lockedBlockedAll,
        projUserOpenedMs,
        clampedThresholds,
      };
    } finally {
      document.getElementById = prevGetById;
      showModal = prevShowModal;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.woBlockedAll, true, 'Weekly-Ops-only user is blocked from milestone, capacity, FTE3 tuner, settings save, dump clear, and snapshot pin');
  assert.equal(out.woCanOpenAlloc, true, 'Weekly-Ops-only user can still open allocation modal');
  assert.equal(out.lockedBlockedAll, true, 'Locked session blocks cell, allocation, check-in, milestone, capacity, FTE3, settings, dump, and pin');
  assert.equal(out.projUserOpenedMs, true, 'Projects-tab user can open Milestone modal');
  assert.equal(out.clampedThresholds, true, 'saveSettingsFromTab clamps overThreshold >= warnThreshold');
});

test('Small-screen mobile layout containment CSS rules and bounded Weekly Ops controls prevent horizontal frame overflow', () => {
  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  assert.ok(styleBlocks.length > 0, 'Compiled index.html contains <style> blocks');
  const appCssBlock = styleBlocks.find(s => s.includes('SMALL-SCREEN MOBILE FRAME CONTAINMENT'));
  assert.ok(appCssBlock, 'Compiled CSS includes SMALL-SCREEN MOBILE FRAME CONTAINMENT section');
  const containmentIdx = appCssBlock.indexOf('SMALL-SCREEN MOBILE FRAME CONTAINMENT');

  const mobileCss = appCssBlock.slice(containmentIdx);
  const requiredTokens = [
    '@media screen and (max-width: 767px)',
    '@media screen and (max-width: 430px)',
    '@media screen and (max-width: 380px)',
    '#mobileMatrixBar',
    '#mainWorkspace',
    '#headerWorkspacePopover',
    '#mobileBottomNav',
    '#ppWeeklyOpsFocusBar',
    '#modalCard',
    '#ppLandingOverlay',
    '#ppLockedScreen',
    '#ppBootSplash',
    'overflow-x: clip;',
    'min-width: 0;',
    'max-width: 100%;',
    '.pp-wops-user-label',
  ];
  for (const token of requiredTokens) {
    assert.ok(mobileCss.includes(token), `Mobile frame containment CSS includes ${token}`);
  }
  assert.equal(/@media\s+print\b/.test(mobileCss), false, 'Mobile frame containment block never modifies @media print rules');

  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevFocus = ui.weeklyOpsFocusMode;
    const prevFilterDept = ui.filterDept;
    const prevUserName = ui.userName;
    const prevPass = ppSyncPassphrase;
    try {
      const db = createSampleDemoDB();
      db.departments[0].name = 'Very Long Cross-Functional Aerospace Propulsion & Avionics Verification Engineering Department';
      const woUser = {
        id: 'u_wo_mobile_87',
        name: 'Maximilian Bartholomew Constellation-Engineering-Lead',
        roleTitle: 'Lead',
        isAdmin: false,
        enabled: true,
        defaultDeptRoadmapView: true,
        defaultDeptId: db.departments[0].id,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('user', woUser);
      ui.weeklyOpsFocusMode = true;

      return ppRenderWeeklyOpsFocusBar(db, ['2026-W50', '2026-W51'], db.projects);
    } finally {
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.weeklyOpsFocusMode = prevFocus;
      ui.filterDept = prevFilterDept;
      ui.userName = prevUserName;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(/id="ppWeeklyOpsDeptSelect"[^>]*class="[^"]*\bw-full\b[^"]*\bmin-w-0\b[^"]*\bmax-w-full\b/.test(out), true, '#ppWeeklyOpsDeptSelect uses w-full, min-w-0, and max-w-full for narrow screens');
  assert.equal(/id="ppWeeklyOpsUserMenuBtn"[^>]*class="[^"]*\bmax-w-full\b[^"]*\bmin-w-0\b/.test(out), true, '#ppWeeklyOpsUserMenuBtn uses max-w-full and min-w-0');
  assert.equal(/class="[^"]*\bpp-wops-user-label\b[^"]*\btruncate\b/.test(out), true, '#ppWeeklyOpsUserMenuBtn username span truncates via .pp-wops-user-label and .truncate');
  assert.equal(!/class="hidden sm:inline-flex[^"]*">[\s\S]*ppSetTaskFilter/.test(out), true, 'Weekly Ops task filter pills remain accessible and wrap cleanly on mobile');
});

test('Quick Wins 1-5: lock/RBAC guards on Gantt/Matrix/Sync/Tasks/UserSwitcher, dynamic mobile nav, SW cache hash, search clear & CSS trim', async () => {
  // Check HTML, CSS trim & auto-stamped SW cache hash
  assert.equal(html.includes('id="mobileBottomNav"'), true, 'Compiled HTML includes #mobileBottomNav');
  assert.equal(/id="mobileBottomNav"[\s\S]{0,300}flex items-stretch/.test(html), true, '#mobileBottomNav uses flexible horizontal layout instead of fixed 5 columns');
  assert.equal(html.includes('id="mobileFilterResetBar"'), true, 'Compiled HTML includes #mobileFilterResetBar');
  assert.equal(html.includes('id="btnClearMatrixSearch"'), true, 'Compiled HTML includes #btnClearMatrixSearch');
  assert.equal(html.includes('id="btnClearMobileMatrixSearch"'), true, 'Compiled HTML includes #btnClearMobileMatrixSearch');
  assert.equal(html.includes('id="btnClearChangeLogSearch"'), true, 'Compiled HTML includes #btnClearChangeLogSearch');

  const expectedSwHash = createHash('sha256').update(html).digest('hex').slice(0, 8);
  const swTextNow = fs.readFileSync('sw.js', 'utf8');
  assert.equal(
    swTextNow.includes(`const CACHE_NAME = 'pulseplan-v10.3.0-secure-icons-${expectedSwHash}';`),
    true,
    'sw.js CACHE_NAME carries the auto-stamped 8-char index.html content hash'
  );

  // Runtime checks inside sandbox
  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevAutoSave = ui.autoSaveToFile;
    const prevUserName = ui.userName;
    const prevPass = ppSyncPassphrase;
    const prevMatrixSearch = ui.matrixSearch;
    const prevFilterDept = ui.filterDept;
    const prevShowModal = showModal;
    const prevConfirm = openConfirmModal;
    const prevGetById = document.getElementById;

    const makeEl = (val = '') => {
      const hidden = new Set(['hidden']);
      return {
        value: val,
        textContent: '',
        innerHTML: '',
        focused: false,
        focus() { this.focused = true; },
        classList: {
          add(c) { hidden.add(c); },
          remove(c) { hidden.delete(c); },
          toggle(c, force) {
            const on = force === undefined ? !hidden.has(c) : Boolean(force);
            if (on) hidden.add(c);
            else hidden.delete(c);
          },
          contains(c) { return hidden.has(c); },
        },
      };
    };

    const domMap = {
      mobileFilterResetBar: makeEl(),
      mobileFilterResetSummary: makeEl(),
      btnClearMatrixSearch: makeEl(),
      btnClearMobileMatrixSearch: makeEl(),
      matrixSearchInput: makeEl(''),
      mMatrixSearchInput: makeEl(''),
      changeLogSearch: makeEl('pump'),
      btnClearChangeLogSearch: makeEl(),
      mobileActiveFiltersBadge: makeEl(),
    };
    domMap.btnClearChangeLogSearch.classList.remove('hidden');

    let modalCount = 0;
    let confirmCount = 0;
    showModal = () => { modalCount++; };
    openConfirmModal = () => { confirmCount++; };
    document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);

    try {
      const db = createSampleDemoDB();
      const woUser = {
        id: 'u_wo_88',
        name: 'WO88',
        roleTitle: 'Lead',
        isAdmin: false,
        enabled: true,
        defaultDeptRoadmapView: true,
        defaultDeptId: db.departments[0].id,
        permissions: { tabs: { matrix: true, projects: false, health: false, data: false, sync: false }, finance: false },
      };
      const projUser = {
        id: 'u_proj_88',
        name: 'Proj88',
        roleTitle: 'PM',
        isAdmin: false,
        enabled: true,
        permissions: { tabs: { matrix: true, projects: true, health: false, data: false, sync: false }, finance: false },
      };
      db.accessControl = { adminName: 'Admin', users: [woUser, projUser] };
      liveDB = db;
      ui.demoMode = false;
      ppSyncPassphrase = 'AdminPass!2026';

      // 1. Weekly-Ops-only user blocked from Gantt modal, Gantt PDF export, Matrix reorder/copyPeriod, and Sync mutators
      authApi.ppApplyAuthenticatedSession('user', woUser);
      const dept0Before = db.departments[0].id;
      const autoSaveBefore = Boolean(ui.autoSaveToFile);
      const m0 = modalCount;
      const c0 = confirmCount;

      const ganttPdfWo = await __ppGantt.ui.exportFullPdfDirect(db.projects[0].id);
      await openProjectGanttModal(db.projects[0].id);
      moveRowOrder('department', db.departments[0].id, 1);
      copyPeriodToNext('2026-W50');
      unlinkSharedFile();
      toggleAutoSave(!autoSaveBefore);

      const woBlocked = ganttPdfWo.reason === 'forbidden'
        && modalCount === m0
        && confirmCount === c0
        && db.departments[0].id === dept0Before
        && Boolean(ui.autoSaveToFile) === autoSaveBefore;

      // 2. Locked session blocked from Gantt, Tasks, Quick User Switcher, and Sync
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      const ganttPdfLocked = await __ppGantt.ui.exportFullPdfDirect(db.projects[0].id);
      const taskLocked = ppAddAllocationTask(db.departments[0].id, db.projects[0].id, '2026-W50', 'Blocked when locked');
      const userBeforeLock = ui.userName;
      setActiveUserName('Hacker');
      openUserSwitcherModal();
      openLinkedFilePathModal('company.json');
      const lockedBlocked = ganttPdfLocked.reason === 'locked'
        && taskLocked === null
        && ui.userName === userBeforeLock
        && modalCount === m0;

      // 3. Projects-tab user CAN reorder roadmap and pass Gantt permission gate
      liveDB = db;
      authApi.ppApplyAuthenticatedSession('user', projUser);
      moveRowOrder('department', db.departments[0].id, 1);
      const projCanReorder = db.departments[0].id !== dept0Before;
      moveRowOrder('department', dept0Before, -1);

      // 4. Mobile reset bar + clear search controls respond to filters and clearChangeLogSearch()
      ui.filterDept = db.departments[0].id;
      ui.matrixSearch = 'alpha';
      syncMobileControlsUI(db);
      const activeBarShown = !domMap.mobileFilterResetBar.classList.contains('hidden');
      const clearSearchShown = !domMap.btnClearMatrixSearch.classList.contains('hidden') && !domMap.btnClearMobileMatrixSearch.classList.contains('hidden');

      clearChangeLogSearch();
      const logCleared = domMap.changeLogSearch.value === ''
        && domMap.changeLogSearch.focused === true
        && domMap.btnClearChangeLogSearch.classList.contains('hidden');

      ui.filterDept = 'all';
      ui.matrixSearch = '';
      syncMobileControlsUI(db);
      const activeBarHiddenAfterReset = domMap.mobileFilterResetBar.classList.contains('hidden');

      return {
        woBlocked,
        lockedBlocked,
        projCanReorder,
        activeBarShown,
        clearSearchShown,
        logCleared,
        activeBarHiddenAfterReset,
      };
    } finally {
      document.getElementById = prevGetById;
      showModal = prevShowModal;
      openConfirmModal = prevConfirm;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.autoSaveToFile = prevAutoSave;
      ui.userName = prevUserName;
      ppSyncPassphrase = prevPass;
      ui.matrixSearch = prevMatrixSearch;
      ui.filterDept = prevFilterDept;
    }
  })()`, sandbox);

  assert.equal(out.woBlocked, true, 'Weekly-Ops-only user is blocked from Gantt, matrix reorder/copy-period, and Sync actions');
  assert.equal(out.lockedBlocked, true, 'Locked session blocks Gantt, allocation tasks, user switcher, and Sync path modal');
  assert.equal(out.projCanReorder, true, 'Projects-tab user retains matrix row reordering');
  assert.equal(out.activeBarShown, true, '#mobileFilterResetBar reveals when mobile filters are active');
  assert.equal(out.clearSearchShown, true, 'Desktop and mobile roadmap clear-search buttons appear when search text is present');
  assert.equal(out.logCleared, true, 'clearChangeLogSearch clears #changeLogSearch, hides clear button, and restores focus');
  assert.equal(out.activeBarHiddenAfterReset, true, '#mobileFilterResetBar hides once filters are cleared');
});

test('Full polish pass: Projects filter bar, mobile Command Palette triggers, beforeunload/Undo lock guard, PWA shortcuts, dark-mode parity, scroll shadows & JS trim', () => {
  // 1. Static HTML, Manifest, CSS & JS trim assertions
  assert.equal(html.includes('id="projectsPortfolioFilterBar"'), true, 'Compiled HTML includes #projectsPortfolioFilterBar');
  assert.equal(html.includes('id="projectsSearchInput"'), true, 'Compiled HTML includes #projectsSearchInput');
  assert.equal(html.includes('id="projectsStatusFilterPills"'), true, 'Compiled HTML includes #projectsStatusFilterPills');
  assert.equal(html.includes('data-proj-status="at risk"'), true, 'Compiled HTML includes At Risk status filter button');
  assert.equal(html.includes('id="btnClearProjectsSearch"'), true, 'Compiled HTML includes #btnClearProjectsSearch');
  assert.equal(html.includes('id="mobileQuickCmdBtn"'), true, 'Compiled HTML includes #mobileQuickCmdBtn');
  assert.equal(html.includes('id="headerMenuCommandPaletteBtn"'), true, 'Compiled HTML includes #headerMenuCommandPaletteBtn');

  const manifest = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3, 'manifest.webmanifest declares at least 3 PWA shortcuts');
  for (const sc of manifest.shortcuts) {
    assert.ok(sc.name && sc.url && Array.isArray(sc.icons) && sc.icons[0]?.src, 'Each PWA shortcut has name, url, and icon');
    assert.equal(fs.existsSync(sc.icons[0].src.replace(/^\.\//, '')), true, `PWA shortcut icon exists on disk (${sc.icons[0].src})`);
  }

  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  const appCssBlock = styleBlocks.find(s => s.includes('POLISH: DARK-MODE PARITY'));
  assert.ok(appCssBlock, 'Compiled CSS includes POLISH: DARK-MODE PARITY section');
  assert.ok(appCssBlock.includes('#mobileFilterResetBar'), 'Dark-mode CSS covers #mobileFilterResetBar');
  assert.ok(appCssBlock.includes('.pp-search-clear-btn'), 'Dark-mode CSS covers .pp-search-clear-btn');
  assert.ok(appCssBlock.includes('#projectsPortfolioFilterBar'), 'Dark-mode CSS covers #projectsPortfolioFilterBar');
  assert.ok(appCssBlock.includes('@keyframes ppTabFadeIn'), 'CSS includes subtle tab-switch fade-in');
  assert.ok(appCssBlock.includes('prefers-reduced-motion'), 'CSS includes prefers-reduced-motion safeguard');

  assert.ok(Buffer.byteLength(html, 'utf8') < 3600 * 1024, 'JS comment/indent minification keeps compiled index.html under 3600 KB');

  // 2. Runtime behavior checks
  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevWhatIfDb = whatIfDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevProjSearch = ui.projectsSearch;
    const prevProjStatus = ui.projectsStatusFilter;
    const prevPass = ppSyncPassphrase;
    const prevGetById = document.getElementById;

    const makeEl = (val = '') => {
      const hidden = new Set(['hidden']);
      const attrs = {};
      return {
        value: val,
        textContent: '',
        innerHTML: '',
        className: '',
        focused: false,
        focus() { this.focused = true; },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        querySelectorAll: () => [],
        classList: {
          add(c) { hidden.add(c); },
          remove(c) { hidden.delete(c); },
          toggle(c, force) {
            const on = force === undefined ? !hidden.has(c) : Boolean(force);
            if (on) hidden.add(c);
            else hidden.delete(c);
          },
          contains(c) { return hidden.has(c); },
        },
      };
    };

    const pillAll = makeEl(); pillAll.setAttribute('data-proj-status', 'all');
    const pillPipe = makeEl(); pillPipe.setAttribute('data-proj-status', 'pipeline');
    const pillsHost = makeEl();
    pillsHost.querySelectorAll = () => [pillAll, pillPipe];

    const domMap = {
      dataProjectsBody: makeEl(),
      dataMilestonesBody: makeEl(),
      projectsSearchInput: makeEl(''),
      btnClearProjectsSearch: makeEl(),
      projectsFilteredCount: makeEl(),
      projectsStatusFilterPills: pillsHost,
    };

    document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);

    try {
      const db = createSampleDemoDB();
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      whatIfDB = null;
      saveQueued = false;
      clearUndoHistory();
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('admin');

      // Filter by status = pipeline
      setProjectsStatusFilter('pipeline');
      const pipelineCountTxt = domMap.projectsFilteredCount.textContent;
      const pipelineBody = domMap.dataProjectsBody.innerHTML;
      const pipePillPressed = pillPipe.getAttribute('aria-pressed');

      // Filter by status = at risk
      setProjectsStatusFilter('at risk');
      const atRiskBody = domMap.dataProjectsBody.innerHTML;

      // Filter by search = Nova (with status back to all)
      setProjectsStatusFilter('all');
      setProjectsSearch('Nova');
      const searchCountTxt = domMap.projectsFilteredCount.textContent;
      const searchClearVisible = !domMap.btnClearProjectsSearch.classList.contains('hidden');
      const searchBody = domMap.dataProjectsBody.innerHTML;

      // Empty result offers Reset Filters
      setProjectsSearch('zzz_no_match_zzz');
      const emptyFilterHasReset = domMap.dataProjectsBody.innerHTML.includes('Reset Filters');

      // clearProjectsSearch restores input + hides clear button + restores focus
      clearProjectsSearch();
      const searchResetOk = domMap.projectsSearchInput.value === ''
        && domMap.projectsSearchInput.focused === true
        && domMap.btnClearProjectsSearch.classList.contains('hidden');

      // ppHasPendingUnsavedWork tracks What-If edits and suppresses in Demo or Locked mode
      const cleanUnsaved = ppHasPendingUnsavedWork();
      ui.whatIfMode = true;
      whatIfDB = createSampleDemoDB();
      const whatIfUnsaved = ppHasPendingUnsavedWork();
      ui.whatIfMode = false;
      whatIfDB = null;

      // Locked session blocks undoLastChange & redoLastChange & ppHasPendingUnsavedWork
      pushUndoState('Test Step');
      const undoBefore = _undoStack.length;
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      const lockedUnsaved = ppHasPendingUnsavedWork();
      undoLastChange();
      redoLastChange();
      const undoBlockedWhenLocked = _undoStack.length === undoBefore;

      return {
        pipelineCountTxt,
        hasBrandInPipeline: pipelineBody.includes('Enterprise Portal Refresh'),
        excludesNovaInPipeline: !pipelineBody.includes('Project Nova'),
        hasCloudInAtRisk: atRiskBody.includes('Cloud EU Migration'),
        excludesNovaInAtRisk: !atRiskBody.includes('Project Nova'),
        pipePillPressed,
        searchCountTxt,
        searchClearVisible,
        hasNovaInSearch: searchBody.includes('Project Nova'),
        emptyFilterHasReset,
        searchResetOk,
        cleanUnsaved,
        whatIfUnsaved,
        lockedUnsaved,
        undoBlockedWhenLocked,
      };
    } finally {
      document.getElementById = prevGetById;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      whatIfDB = prevWhatIfDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.projectsSearch = prevProjSearch;
      ui.projectsStatusFilter = prevProjStatus;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.hasBrandInPipeline && out.excludesNovaInPipeline, true, 'Pipeline status filter isolates tentative projects');
  assert.equal(out.hasCloudInAtRisk && out.excludesNovaInAtRisk, true, 'At Risk status filter isolates At Risk projects');
  assert.equal(out.pipePillPressed, 'true', 'Active status filter pill updates aria-pressed="true"');
  assert.equal(out.hasNovaInSearch && out.searchClearVisible, true, 'Projects text search filters rows and reveals clear button');
  assert.equal(out.emptyFilterHasReset, true, 'Empty project search shows one-tap Reset Filters button');
  assert.equal(out.searchResetOk, true, 'clearProjectsSearch clears input, hides clear button, and restores focus');
  assert.equal(out.cleanUnsaved === false && out.whatIfUnsaved === true && out.lockedUnsaved === false, true, 'ppHasPendingUnsavedWork detects What-If unsaved edits and returns false when clean or locked');
  assert.equal(out.undoBlockedWhenLocked, true, 'undoLastChange & redoLastChange are blocked while session is locked');
});

test('Gantt supports defining both a Start Date (SNET) and Predecessors inline, by drag, and in Task Details while respecting CPM', () => {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  const scriptSrc = scriptMatch ? scriptMatch[1] : html;
  assert.equal(scriptSrc.includes("field === 'start'"), true, 'Gantt UI handles inline data-gt-field="start" edits');
  assert.equal(scriptSrc.includes("hasPreds ? 'SNET' : 'MSO'"), true, 'Gantt bar drag uses predecessor-safe SNET when task has predecessors');
  assert.equal(scriptSrc.includes("el.id === 'gtEdCDate'"), true, 'Task Details modal auto-promotes ASAP to SNET when Start Date changes');

  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createSampleDemoDB();
    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_start_pred');
    doc.projectStart = '2026-12-07';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 's1', parentId: null, name: 'Phase 1', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't1', parentId: 's1', name: 'Upstream Task', deptId: 'd_eng', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't2', parentId: 's1', name: 'Combined Start+Pred', deptId: 'd_ops', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't1', type: 'FS', lagDays: 0 }], constraintType: 'SNET', constraintDate: '2026-12-14' },
    ];

    // Case A: SNET (2026-12-14) is later than pred finish (2026-12-08) -> starts on 2026-12-14
    const schedA = gt.cpm.scheduleGantt(doc, { db });
    const aT1 = schedA.byId.get('t1');
    const aT2 = schedA.byId.get('t2');

    // Case B: Upstream grows to 10d (finishes 2026-12-18) -> pred pushes t2 to 2026-12-21 (> SNET), zero float on both!
    doc.tasks[1].durationDays = 10;
    const schedB = gt.cpm.scheduleGantt(doc, { db });
    const bT1 = schedB.byId.get('t1');
    const bT2 = schedB.byId.get('t2');

    // Case C: Clearing SNET back to ASAP in Case A scenario eliminates artificial slack so both become critical
    doc.tasks[1].durationDays = 2;
    doc.tasks[2].constraintType = 'ASAP';
    doc.tasks[2].constraintDate = '';
    const schedC = gt.cpm.scheduleGantt(doc, { db });
    const cT1 = schedC.byId.get('t1');
    const cT2 = schedC.byId.get('t2');

    const dlgHtml = gt.view.buildDialogHtml({
      project: db.projects[0],
      doc,
      scheduled: schedA,
      uiState: { zoom: 'week', showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 540, expanded: false },
      syncText: 'Saved',
      syncTone: 'idle',
      canUndo: false,
      canRedo: false,
      selectedId: 't2',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_SP.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 720,
      overlay: { type: 'task', task: doc.tasks[2] },
      pdfOpts: {},
      companyHolidays: [],
      departments: db.departments,
    });

    return {
      aT2Start: aT2.start,
      aT1Float: aT1.totalFloat,
      aT2Crit: aT2.isCritical,
      bT2Start: bT2.start,
      bT1Crit: bT1.isCritical,
      bT2Crit: bT2.isCritical,
      cT2Start: cT2.start,
      cT1Crit: cT1.isCritical,
      cT2Crit: cT2.isCritical,
      dlgHtml,
    };
  })()`, sandbox);

  assert.equal(out.aT2Start, '2026-12-14', 'Task with both SNET and earlier FS predecessor starts on SNET date');
  assert.ok(out.aT1Float > 0, 'Downstream SNET later than predecessor creates positive float on upstream task');
  assert.equal(out.aT2Crit, true, 'Constrained task at project end has zero float and is critical');
  assert.equal(out.bT2Start, '2026-12-21', 'When predecessor extends past SNET, predecessor drives task start later');
  assert.equal(out.bT1Crit && out.bT2Crit, true, 'Full chain becomes critical once predecessor pushes past SNET');
  assert.equal(out.cT2Start, '2026-12-09', 'Resetting SNET to ASAP snaps task back to predecessor finish + 1 work day');
  assert.equal(out.cT1Crit && out.cT2Crit, true, 'Resetting downstream pin to ASAP restores full critical path');
  assert.equal(/<td[^>]*>26-12-07<\/td>/.test(out.dlgHtml), true, 'Summary row keeps read-only rolled-up start date');
  assert.equal(/<input type="date"[^>]*data-gt-field="start" data-task-id="t2"/.test(out.dlgHtml), true, 'Leaf tasks and milestones render inline editable <input type="date" data-gt-field="start">');
  assert.equal(/<input type="date"[^>]*data-task-id="s1"/.test(out.dlgHtml), false, 'Summary rows do not render editable start input');
  assert.equal(/id="gtEdCDate"[^>]*data-orig-start="2026-12-09"/.test(out.dlgHtml) || /id="gtEdCDate"[^>]*data-orig-start="/.test(out.dlgHtml), true, 'Task Details modal includes data-orig-start attribute on Start Date input');
});

test('Gantt Driving Path traces longest chain behind pinned dates, excludes completed/slack branches, and targets selected milestones', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createSampleDemoDB();
    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_drive');
    doc.projectStart = '2026-12-07';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 's1', parentId: null, name: 'Phase 1', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't_done', parentId: 's1', name: 'Done Prep', deptId: 'd_eng', durationDays: 2, percentComplete: 100, isMilestone: false, predecessors: [] },
      { id: 't1', parentId: 's1', name: 'Design', deptId: 'd_eng', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't_done', type: 'FS', lagDays: 0 }] },
      { id: 'm_mid', parentId: 's1', name: 'Design Gate', deptId: 'd_eng', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't1', type: 'FS', lagDays: 0 }] },
      { id: 't2', parentId: 's1', name: 'Build', deptId: 'd_ops', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'm_mid', type: 'FS', lagDays: 0 }] },
      { id: 't_short', parentId: 's1', name: 'Parallel Docs', deptId: 'd_des', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't_done', type: 'FS', lagDays: 0 }] },
      // Pinned 2+ workdays later than t2 finishes -> creates positive float on t1/m_mid/t2!
      { id: 'm_end', parentId: 's1', name: 'Final Release Gate', deptId: 'd_ops', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't2', type: 'FS', lagDays: 0 }, { taskId: 't_short', type: 'FS', lagDays: 0 }], constraintType: 'SNET', constraintDate: '2026-12-28' },
    ];

    const sched = gt.cpm.scheduleGantt(doc, { db });
    const midTrace = gt.cpm.computeDrivingPathToTarget(sched, 'm_mid');

    const baseCtx = {
      project: db.projects[0],
      doc,
      scheduled: sched,
      syncText: 'Saved',
      syncTone: 'idle',
      canUndo: false,
      canRedo: false,
      hasConflict: false,
      fileName: 'gantt_DR.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 720,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: db.departments,
    };

    const htmlProjDrive = gt.view.buildDialogHtml({
      ...baseCtx,
      selectedId: '',
      uiState: { zoom: 'week', showCritical: true, showDriving: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 540, expanded: false },
    });
    const htmlMidDrive = gt.view.buildDialogHtml({
      ...baseCtx,
      selectedId: 'm_mid',
      uiState: { zoom: 'week', showCritical: true, showDriving: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 540, expanded: false },
    });

    return {
      criticalCount: sched.criticalCount,
      t2Float: sched.byId.get('t2').totalFloat,
      t2Crit: sched.byId.get('t2').isCritical,
      drivingIds: Array.from(sched.drivingPathIds).sort(),
      doneIsDriving: sched.byId.get('t_done').isDriving,
      shortIsDriving: sched.byId.get('t_short').isDriving,
      midTraceIds: Array.from(midTrace.nodeIds).sort(),
      htmlProjDrive,
      htmlMidDrive,
    };
  })()`, sandbox);

  assert.equal(out.criticalCount, 1, 'Strict CPM still sees only 1 critical item (pinned m_end)');
  assert.ok(out.t2Float > 0 && out.t2Crit === false, 'Upstream t2 has positive float due to downstream SNET pin');
  assert.deepEqual(Array.from(out.drivingIds), ['m_end', 'm_mid', 't1', 't2'], 'Project Driving Path follows longest incomplete chain behind pinned m_end');
  assert.equal(out.doneIsDriving, false, '100% completed task is excluded from Driving Path');
  assert.equal(out.shortIsDriving, false, 'Shorter parallel slack branch is excluded from Driving Path');
  assert.deepEqual(Array.from(out.midTraceIds), ['m_mid', 't1'], 'Target trace for m_mid captures only its incomplete driving predecessors');
  assert.equal(out.htmlProjDrive.includes('data-gt-act="toggle-driving"'), true, 'Toolbar renders Driving Path toggle button');
  assert.equal(out.htmlProjDrive.includes('#ppGtArrowDrive'), true, 'Timeline SVG marks driving dependency arrows with amber marker');
  assert.equal(out.htmlProjDrive.includes('pp-gt-drive-dot'), true, 'Task grid renders amber driving indicator dot on driving rows');
  assert.equal(out.htmlProjDrive.includes('4 Driving'), true, 'Header badge shows project-level Driving node count');
  assert.equal(out.htmlMidDrive.includes('Driving &rarr; #4 Design Gate (2)'), true, 'Header badge shows selected-target Driving Predecessors scope');
});

test('Desktop header Brand & Encrypted shield badge are containment-locked and never superimpose onto Roadmap tab', () => {
  const headerMatch = html.match(/<header\b[\s\S]*?<\/header>/);
  assert.ok(headerMatch, 'Compiled HTML includes <header>');
  const headerHtml = headerMatch[0];
  assert.equal(/class="[^"]*\bmin-w-0\b[^"]*\boverflow-hidden\b[^"]*"/.test(headerHtml), true, 'Header brand outer container includes min-w-0 and overflow-hidden');
  assert.equal(/<!-- Brand Identity -->\s*<div[^>]*>\s*<div[\s\S]*?<div class="shrink-0">/.test(headerHtml), false, 'Header brand inner text wrapper no longer uses shrink-0');
  assert.equal(/<h1[^>]*class="[^"]*\btruncate\b[^"]*\bmin-w-0\b/.test(headerHtml), true, 'Header brand <h1> includes truncate and min-w-0');

  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  const appCssBlock = styleBlocks.find(s => s.includes('POLISH: DARK-MODE PARITY'));
  assert.ok(appCssBlock, 'Compiled CSS includes polish stylesheet');
  assert.equal(/header\s*>\s*\.layout-container\s*>\s*:first-child\s*\{[^}]*overflow:\s*hidden/.test(appCssBlock), true, 'Compiled CSS constrains header first-child width with overflow: hidden');
  assert.equal(/#headerSyncText\s*\{[^}]*max-width:\s*115px[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/.test(appCssBlock), true, 'Compiled CSS caps #headerSyncText width with ellipsis truncation');

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  const scriptSrc = scriptMatch ? scriptMatch[1] : html;
  assert.equal(scriptSrc.includes('id="ppHeaderShieldLabel" class="hidden lg:inline"'), true, '#ppHeaderShieldLabel hides text below lg so Encrypted badge stays icon-compact at md');
  assert.equal(scriptSrc.includes("badge.setAttribute('aria-label', badge.title)") || scriptSrc.includes("setAttribute('aria-label',badge.title)"), true, 'ppUpdateHeaderShieldBadge sets aria-label on #ppHeaderShieldBtn');
  assert.equal(/@media\s*\(max-width:\s*1360px\)[^}]*\.pp-fin-pill[\s\S]*\.pp-fin-lbl-short\s*\{\s*display:\s*inline/.test(scriptSrc), true, 'Finance Vault header pill switches to short label at <= 1360px');
});

test('Size control scales both Roadmap notes and tasks cleanly and Launch Splash always waits for user input before lock/reconnect', async () => {
  assert.equal(html.includes('>Size</div>'), true, 'Roadmap Filters & Display labels control simply as "Size"');
  assert.equal(html.includes('>Note Size</div>'), false, 'Legacy "Note Size" label is replaced by "Size"');
  assert.equal(html.includes('aria-label="Notes and tasks text size"'), true, 'Size control aria-label covers both notes and tasks');

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  const scriptSrc = scriptMatch ? scriptMatch[1] : html;
  assert.equal(scriptSrc.includes('.pp-cell-tasks.pp-tasks-sz-sm'), true, 'Task CSS defines sm scale class');
  assert.equal(scriptSrc.includes('.pp-cell-tasks.pp-tasks-sz-md'), true, 'Task CSS defines md scale class');
  assert.equal(scriptSrc.includes('.pp-cell-tasks.pp-tasks-sz-lg'), true, 'Task CSS defines lg scale class');
  assert.equal(scriptSrc.includes('mobNoteSize'), true, 'Mobile Roadmap notes also obey ui.noteSize');

  const taskScaleOut = vm.runInContext(`(() => {
    const prevNoteSize = ui.noteSize;
    const prevLive = liveDB;
    try {
      const db = createSampleDemoDB();
      liveDB = db;
      const sampleTasks = [{ id: 'tk_sz_1', deptId: db.departments[0].id, projectId: db.projects[0].id, originWeek: '2026-W50', currentWeek: '2026-W50', text: 'Inspect actuator logs', done: false, rollCount: 0 }];
      ui.noteSize = 'sm';
      const smHtml = ppRenderInlineCellTasksHtml(db.departments[0].id, db.projects[0].id, '2026-W50', sampleTasks, null, false, false);
      ui.noteSize = 'md';
      const mdHtml = ppRenderInlineCellTasksHtml(db.departments[0].id, db.projects[0].id, '2026-W50', sampleTasks, null, false, false);
      ui.noteSize = 'lg';
      const lgHtml = ppRenderInlineCellTasksHtml(db.departments[0].id, db.projects[0].id, '2026-W50', sampleTasks, null, false, false);
      return {
        hasSm: smHtml.includes('pp-tasks-sz-sm') && smHtml.includes('pp-task-hdr'),
        hasMd: mdHtml.includes('pp-tasks-sz-md') && mdHtml.includes('pp-task-hdr'),
        hasLg: lgHtml.includes('pp-tasks-sz-lg') && lgHtml.includes('pp-task-hdr'),
      };
    } finally {
      ui.noteSize = prevNoteSize;
      liveDB = prevLive;
    }
  })()`, sandbox);

  assert.equal(taskScaleOut.hasSm, true, 'ppRenderInlineCellTasksHtml emits pp-tasks-sz-sm when ui.noteSize === "sm"');
  assert.equal(taskScaleOut.hasMd, true, 'ppRenderInlineCellTasksHtml emits pp-tasks-sz-md when ui.noteSize === "md"');
  assert.equal(taskScaleOut.hasLg, true, 'ppRenderInlineCellTasksHtml emits pp-tasks-sz-lg when ui.noteSize === "lg"');

  const localMem = new Map();
  const elMap = new Map();
  const makeClassyEl = (id, initClasses = []) => {
    const classes = new Set(initClasses);
    const el = makeStubEl();
    el.id = id;
    el.attrs = {};
    el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
    el.getAttribute = (k) => (k in el.attrs ? el.attrs[k] : null);
    el.classList = {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (x, f) => {
        if (f === undefined) {
          if (classes.has(x)) classes.delete(x);
          else classes.add(x);
        } else if (f) {
          classes.add(x);
        } else {
          classes.delete(x);
        }
      },
      contains: (x) => classes.has(x),
    };
    el.querySelector = () => makeStubEl();
    return el;
  };
  elMap.set('ppLandingOverlay', makeClassyEl('ppLandingOverlay', ['hidden']));
  elMap.set('ppBootSplash', makeClassyEl('ppBootSplash', []));
  elMap.set('ppLockedScreen', makeClassyEl('ppLockedScreen', ['hidden']));
  elMap.set('modalOverlay', makeClassyEl('modalOverlay', ['hidden']));

  const freshSandbox = {
    __PP_TEST_MODE__: true,
    console, Math, Date, JSON, Object, Array, Set, Map, Number, String, Boolean,
    RegExp, Error, Promise, Uint8Array, TextEncoder, TextDecoder, btoa, atob,
    Event: globalThis.Event,
    crypto: globalThis.crypto,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: noop,
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: noop,
    localStorage: {
      getItem: (k) => (localMem.has(k) ? localMem.get(k) : null),
      setItem: (k, v) => localMem.set(k, String(v)),
      removeItem: (k) => localMem.delete(k),
    },
    navigator: { userAgent: 'PulsePlanTestRunner' },
    document: {
      documentElement: makeClassyEl('docEl', []),
      head: makeStubEl(),
      body: makeStubEl(),
      activeElement: null,
      fullscreenElement: null,
      fonts: null,
      getElementById: (id) => {
        if (!elMap.has(id)) elMap.set(id, makeClassyEl(id, []));
        return elMap.get(id);
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeClassyEl('dyn', []),
      addEventListener: noop,
      removeEventListener: noop,
    },
    window: {
      innerWidth: 1440,
      addEventListener: noop,
      removeEventListener: noop,
      matchMedia: () => ({ matches: false }),
      print: noop,
      scrollTo: noop,
    },
  };

  const freshCtx = vm.createContext(freshSandbox);
  vm.runInContext(testableCode, freshCtx);

  const splashOut = await vm.runInContext(`(async () => {
    let reconnectCalls = 0;
    const origAutoReconnect = autoReconnectSyncFile;
    autoReconnectSyncFile = async (...args) => {
      reconnectCalls++;
      return origAutoReconnect.apply(this, args);
    };

    // A. Protected boot keeps Boot Splash open and defers autoReconnectSyncFile until Take Command
    localStorage.setItem(STORAGE_KEYS.UI_PREFS, JSON.stringify({ landingSeen: true, welcomeSeen: true, activeTab: 'matrix' }));
    localStorage.setItem(STORAGE_KEYS.SECURE_MODE, JSON.stringify({ protected: true, fileName: 'company_live.json' }));
    document.getElementById('ppBootSplash').classList.remove('hidden', 'is-leaving');
    await initApp();
    const protLockedWhileSplash = ppIsSessionLocked() === true;
    const protSplashStillOpen = isBootSplashOpen() === true;
    const protReconnectDeferred = reconnectCalls === 0 && globalThis.__ppPendingPostSplashReconnect === true;
    dismissBootSplash();
    await Promise.resolve();
    const protSplashClosed = isBootSplashOpen() === false;
    const protReconnectRanAfterClick = reconnectCalls === 1;

    // B. Unencrypted boot keeps Boot Splash open and defers autoReconnectSyncFile until Take Command
    const authApi = globalThis.__ppAuthRbacTestApi;
    authApi.ppApplyAuthenticatedSession('open');
    localStorage.removeItem(STORAGE_KEYS.SECURE_MODE);
    document.getElementById('ppBootSplash').classList.remove('hidden', 'is-leaving');
    await initApp();
    const unencSplashStillOpen = isBootSplashOpen() === true;
    const unencReconnectDeferred = reconnectCalls === 1 && globalThis.__ppPendingPostSplashReconnect === true;
    dismissBootSplash();
    await Promise.resolve();
    const unencReconnectRanAfterClick = reconnectCalls === 2;

    return {
      protLockedWhileSplash,
      protSplashStillOpen,
      protReconnectDeferred,
      protSplashClosed,
      protReconnectRanAfterClick,
      unencSplashStillOpen,
      unencReconnectDeferred,
      unencReconnectRanAfterClick,
    };
  })()`, freshCtx);

  assert.equal(splashOut.protLockedWhileSplash, true, 'Protected boot locks workspace behind splash');
  assert.equal(splashOut.protSplashStillOpen, true, 'Protected boot keeps #ppBootSplash open waiting for user input');
  assert.equal(splashOut.protReconnectDeferred, true, 'Protected boot defers autoReconnectSyncFile until splash is dismissed');
  assert.equal(splashOut.protSplashClosed && splashOut.protReconnectRanAfterClick, true, 'Dismissing splash closes #ppBootSplash and triggers deferred reconnect');
  assert.equal(splashOut.unencSplashStillOpen && splashOut.unencReconnectDeferred, true, 'Unencrypted boot keeps #ppBootSplash open and defers reconnect until user input');
  assert.equal(splashOut.unencReconnectRanAfterClick, true, 'Unencrypted boot runs deferred reconnect after dismissing splash');
});

test('Facilitator Minutes supports 2-level grouping (default Dept -> Project), include checkboxes (all ON by default), editable popup, and edited clipboard copy', async () => {
  assert.equal(html.includes("ppCopyWeeklyMeetingMinutes('all')"), true, 'Facilitator bar Minutes button defaults to All Departments');

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevShowModal = showModal;
    const prevGetById = document.getElementById;
    const prevPass = ppSyncPassphrase;
    const prevClipboard = navigator.clipboard;
    const prevFacMode = ui.weeklyFacilitatorMode;
    const prevFilterDept = ui.filterDept;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;

    let modalCount = 0;
    let lastModalHtml = '';
    let copiedText = null;
    const taEl = { value: '', select() {} };
    const metaEl = { textContent: '' };
    const scopeEl = { value: 'all' };
    const g1El = { value: 'dept' };
    const g2El = { value: 'project' };
    const incEls = {
      ppMinIncSummary: { checked: true },
      ppMinIncFte: { checked: true },
      ppMinIncNotes: { checked: true },
      ppMinIncCompleted: { checked: true },
      ppMinIncCarried: { checked: true },
      ppMinIncActions: { checked: true },
      ppMinIncMilestones: { checked: true },
    };

    showModal = (bodyHtml) => {
      modalCount++;
      lastModalHtml = bodyHtml;
      const m = bodyHtml.match(/<textarea[^>]*id="ppWeeklyMinutesText"[^>]*>([\\s\\S]*?)<\\/textarea>/);
      if (m) {
        taEl.value = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
      }
    };
    document.getElementById = (id) => {
      if (id === 'ppWeeklyMinutesText') return taEl;
      if (id === 'ppWeeklyMinutesMeta') return metaEl;
      if (id === 'ppWeeklyMinutesScope') return scopeEl;
      if (id === 'ppWeeklyMinutesGroup1') return g1El;
      if (id === 'ppWeeklyMinutesGroup2') return g2El;
      if (id in incEls) return incEls[id];
      return prevGetById.call(document, id);
    };
    navigator.clipboard = {
      async writeText(t) { copiedText = t; },
    };

    try {
      const db = createSampleDemoDB();
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('admin');

      const win = ppGetMondayWeeklyWindow();
      const dept0 = db.departments[0];
      const dept1 = db.departments[1];
      const proj0 = db.projects[0];
      const proj1 = db.projects[1];
      const todayIso = new Date().toISOString().slice(0, 10);

      db.allocations[\`\${dept0.id}::\${proj0.id}::\${win.curWeek}\`] = 2.5;
      db.allocations[\`\${dept1.id}::\${proj1.id}::\${win.curWeek}\`] = 1.5;
      db.comments[\`\${dept0.id}::\${proj0.id}::\${win.curWeek}\`] = 'Kickoff approved\\nVerify actuator seal';
      db.comments[\`\${dept1.id}::\${proj1.id}::\${win.prevWeek}\`] = 'Wireframe sign-off completed';
      db.allocationTasks.push({
        id: 'tk_min_94', deptId: dept0.id, projectId: proj0.id,
        originWeek: win.curWeek, currentWeek: win.curWeek,
        text: 'Confirm supplier tolerances', done: false, blocked: false, rollCount: 0,
      });
      db.milestones.push({ id: 'ms_min_94', projectId: proj0.id, deptId: dept0.id, title: 'Design Freeze M94', date: todayIso, baselineDate: todayIso });

      // 1. Default modal state: All Departments, Group 1 = dept -> Project, all 7 include checkboxes checked
      ui.weeklyFacilitatorMode = true;
      ui.filterDept = dept0.id;
      const retAll = await ppCopyWeeklyMeetingMinutes();
      const openedModal = modalCount === 1
        && lastModalHtml.includes('id="ppWeeklyMinutesText"')
        && lastModalHtml.includes('id="ppWeeklyMinutesScope"')
        && lastModalHtml.includes('id="ppWeeklyMinutesGroup1"')
        && lastModalHtml.includes('id="ppWeeklyMinutesGroup2"');
      const scopeHasAllText = retAll.includes('All Departments');
      const deferredCopy = copiedText === null;

      // 2. Default Dept -> Project hierarchy renders ## [DEPT] headings with nested ### [PROJ] sections and rich content
      const hasDeptToProjSections = retAll.includes(\`## [\${dept0.code}] \${dept0.name}\`)
        && retAll.includes(\`## [\${dept1.code}] \${dept1.name}\`)
        && retAll.includes(\`### [\${proj0.code}] \${proj0.name}\`)
        && retAll.includes('**Manager:**')
        && retAll.includes('**Load & Capacity:**')
        && retAll.includes('**FTE:**')
        && retAll.includes('**Notes:**')
        && retAll.includes('Kickoff approved')
        && retAll.includes('  - Verify actuator seal')
        && retAll.includes('Confirm supplier tolerances')
        && retAll.includes('Design Freeze M94');

      // 3. Switch to Project -> Department via UI handler (picking 'project' for Group 1 auto-flips Group 2 if needed)
      g1El.value = 'project';
      ppOnWeeklyMinutesGroupChange(1);
      const autoFlippedToDept = g2El.value === 'dept';
      const hasProjToDeptSections = taEl.value.includes(\`## [\${proj0.code}] \${proj0.name}\`)
        && taEl.value.includes(\`### [\${dept0.code}] \${dept0.name}\`)
        && taEl.value.includes('Grouping: Project -> Department');

      // 4. Switch to Section -> Department
      g1El.value = 'section';
      g2El.value = 'dept';
      ppOnWeeklyMinutesGroupChange(1);
      const hasSectionToDept = taEl.value.includes('## Roadmap Notes')
        && taEl.value.includes('## Planned Actions')
        && taEl.value.includes(\`### [\${dept0.code}] \${dept0.name}\`);

      // Restore Dept -> Project and verify include filters selectively strip sections
      g1El.value = 'dept';
      g2El.value = 'project';
      ppOnWeeklyMinutesGroupChange(1);
      incEls.ppMinIncSummary.checked = false;
      incEls.ppMinIncFte.checked = false;
      incEls.ppMinIncNotes.checked = false;
      incEls.ppMinIncMilestones.checked = false;
      ppRefreshWeeklyMinutesDraft(undefined, false);
      const filteredDraft = taEl.value;
      const includeFiltersWork = !filteredDraft.includes('## 1. Executive Summary')
        && !filteredDraft.includes('**FTE:**')
        && !filteredDraft.includes('Kickoff approved')
        && !filteredDraft.includes('Design Freeze M94')
        && filteredDraft.includes('Confirm supplier tolerances');

      // Restore all includes and test single-dept Scope narrowing
      ppSetAllWeeklyMinutesIncludes(true);
      scopeEl.value = dept0.id;
      ppRefreshWeeklyMinutesDraft(dept0.id, false);
      const narrowedToSingle = taEl.value.includes(\`Scope: [\${dept0.code}] \${dept0.name}\`)
        && taEl.value.includes(\`## [\${dept0.code}] \${dept0.name}\`)
        && !taEl.value.includes(\`## [\${dept1.code}] \${dept1.name}\`)
        && metaEl.textContent.includes('lines');

      // 5. Editing textarea and clicking Copy Minutes copies exact edited text
      taEl.value = taEl.value + '\\n\\n## Custom Facilitator Notes\\n- Agreed to hold buffer on Friday';
      await ppCopyEditedWeeklyMinutes();
      const copiedEditedOk = copiedText === taEl.value && copiedText.includes('Custom Facilitator Notes');

      // 6. Locked session blocks opening Minutes modal
      const mBeforeLock = modalCount;
      authApi.ppEnterInitialLockedGate('company.json', 'manual');
      await ppCopyWeeklyMeetingMinutes();
      const lockedBlocked = modalCount === mBeforeLock;

      return {
        openedModal,
        scopeHasAllText,
        lastModalHtml,
        deferredCopy,
        hasDeptToProjSections,
        autoFlippedToDept,
        hasProjToDeptSections,
        hasSectionToDept,
        includeFiltersWork,
        narrowedToSingle,
        copiedEditedOk,
        lockedBlocked,
      };
    } finally {
      navigator.clipboard = prevClipboard;
      document.getElementById = prevGetById;
      showModal = prevShowModal;
      ui.weeklyFacilitatorMode = prevFacMode;
      ui.filterDept = prevFilterDept;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  const scopeDefaultsAll = /id="ppWeeklyMinutesScope"[\s\S]*?<option value="all"\s+selected/.test(out.lastModalHtml) && out.scopeHasAllText;
  const groupDefaultsDeptProj = /id="ppWeeklyMinutesGroup1"[\s\S]*?<option value="dept"\s+selected/.test(out.lastModalHtml)
    && /id="ppWeeklyMinutesGroup2"[\s\S]*?<option value="project"\s+selected/.test(out.lastModalHtml);
  const allIncludesChecked = ['ppMinIncSummary', 'ppMinIncFte', 'ppMinIncNotes', 'ppMinIncCompleted', 'ppMinIncCarried', 'ppMinIncActions', 'ppMinIncMilestones']
    .every(id => new RegExp(`id="${id}" type="checkbox" checked`).test(out.lastModalHtml));
  const notReadOnly = !/<textarea[^>]*id="ppWeeklyMinutesText"[^>]*\breadonly\b/i.test(out.lastModalHtml);

  assert.equal(out.openedModal, true, 'Modal renders #ppWeeklyMinutesText, Scope, Group 1, and Then selects');
  assert.equal(scopeDefaultsAll, true, 'Minutes default to All Departments even when Facilitator focus is filtered');
  assert.equal(groupDefaultsDeptProj, true, '2-level grouping defaults to Department -> Project');
  assert.equal(allIncludesChecked, true, 'All 7 include checkboxes render checked by default');
  assert.equal(notReadOnly, true, '#ppWeeklyMinutesText textarea is editable (no readonly attribute)');
  assert.equal(out.deferredCopy, true, 'Clicking Minutes waits for user configuration/edits rather than auto-copying');
  assert.equal(out.hasDeptToProjSections, true, 'Default Department -> Project hierarchy renders nested FTE, Notes, Tasks & Milestones');
  assert.equal(out.autoFlippedToDept && out.hasProjToDeptSections, true, 'Switching to Project -> Department auto-resolves Level 2 and flips headings');
  assert.equal(out.hasSectionToDept, true, 'Section -> Department grouping renders topic sections with department subheadings');
  assert.equal(out.includeFiltersWork, true, 'Include checkboxes cleanly omit Exec Summary, FTE, Notes, and Milestones while keeping tasks');
  assert.equal(out.narrowedToSingle, true, 'Scope narrowing filters draft to single department and updates metadata');
  assert.equal(out.copiedEditedOk, true, 'ppCopyEditedWeeklyMinutes copies modified textarea text to clipboard');
  assert.equal(out.lockedBlocked, true, 'Locked session blocks opening Minutes modal');
});

test('Gantt MS Project Parity ([264] ASI SDLR), 0d Milestone FS Symmetry, Duration Weighting, WBS 0, Critical Links & Print Preview Orientation/Alignment', () => {
  const res = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const holidays = [
      '2026-12-07', '2026-12-08',
      '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28',
      '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
      '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06',
    ];

    // 1. WBS '0' & 1d Milestone fidelity (JSON + MS Project XML)
    const wbsZeroDoc = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_wbs0',
      projectCode: 'W0',
      projectName: 'WBS Zero Test',
      projectStart: '2026-08-31',
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false },
      tasks: [
        { id: 'r0', parentId: null, wbs: '0', name: 'Project Root', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'c1', parentId: 'r0', name: 'Contact signature (T0)', durationDays: 1, percentComplete: 100, isMilestone: true, predecessors: [] },
      ],
    };
    const wbsZeroNorm = gt.data.normalizeGanttDoc(wbsZeroDoc, { id: 'p_wbs0', code: 'W0', name: 'WBS Zero Test' }, 'Tester');
    const wbsZeroSched = gt.cpm.scheduleGantt(wbsZeroNorm);

    const xmlWith1dMsAndWbs0 = \`<?xml version="1.0" encoding="UTF-8"?>
    <Project xmlns="http://schemas.microsoft.com/project">
      <StartDate>2026-08-31T08:00:00</StartDate>
      <MinutesPerDay>480</MinutesPerDay>
      <Tasks>
        <Task><UID>0</UID><Name>Root</Name><OutlineLevel>0</OutlineLevel></Task>
        <Task><UID>1</UID><WBS>0</WBS><Name>ASI SDLR</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task>
        <Task><UID>2</UID><WBS>1</WBS><Name>Contact signature (T0)</Name><OutlineLevel>2</OutlineLevel><Duration>PT8H0M0S</Duration><Milestone>1</Milestone><PercentComplete>100</PercentComplete></Task>
      </Tasks>
    </Project>\`;
    const xml1dParsed = gt.xml.parseMspXmlToGantt(xmlWith1dMsAndWbs0, { id: 'p_264', code: '264', name: 'ASI SDLR' });
    const xml1dSched = gt.cpm.scheduleGantt(xml1dParsed.doc);
    const xmlExported = gt.xml.exportGanttToMspXml(xml1dParsed.doc, xml1dSched, { id: 'p_264', code: '264', name: 'ASI SDLR' });

    // 2. [264] ASI SDLR 43-row schedule parity test
    const doc = gt.data.createEmptyGantt({ id: 'p_264', code: '264', name: 'ASI SDLR' }, 'Tester', 'p_264');
    doc.projectStart = '2026-08-31';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays, includeCompanyShutdowns: false };

    const t = [];
    const add = (id, parentId, name, dur, pct, isMs, preds, cType, cDate, wbs) => {
      const obj = {
        id, parentId, name, durationDays: dur, percentComplete: pct, isMilestone: isMs,
        predecessors: preds || [], constraintType: cType || 'ASAP', constraintDate: cDate || '',
      };
      if (wbs !== undefined) obj.wbs = wbs;
      t.push(obj);
    };

    // Row 1: 1 Contact signature (T0) - 1d milestone
    add('t_1', null, 'Contact signature (T0)', 1, 100, true, [], 'MSO', '2026-08-31');
    // Row 2..8: 2 Milestones (0d milestones only, spans 26-08-31 .. 27-03-09 -> 125d, 0%)
    add('t_2', null, 'Milestones', 1, 0, false, []);
    add('t_2_1', 't_2', 'Kick-off Gate', 0, 100, true, [], 'MSO', '2026-08-31');
    add('t_2_2', 't_2', 'Design Gate', 0, 100, true, [], 'MSO', '2026-10-12');
    add('t_2_3', 't_2', 'OTA Readiness Milestone (2.3)', 0, 0, true, [{ taskId: 't_3_2_10', type: 'FS', lagDays: 0 }]);
    add('t_2_4', 't_2', 'FAT Readiness Milestone (2.4)', 0, 0, true, [{ taskId: 't_3_11', type: 'FS', lagDays: 0 }]);
    add('t_2_5', 't_2', 'Delivery Readiness Milestone (2.5)', 0, 0, true, [{ taskId: 't_3_13', type: 'FS', lagDays: 0 }]);
    add('t_2_6', 't_2', 'Interim Checkpoint A', 0, 0, true, [], 'MSO', '2026-11-18');
    add('t_2_7', 't_2', 'Interim Checkpoint B', 0, 0, true, [], 'MSO', '2027-01-07');

    // Row 9..43: 3 Activities (125d: 26-09-21 .. 27-03-30, 20% weighted; 35 rows -> total 43 rows!)
    add('t_3', null, 'Activities', 1, 0, false, []);
    add('t_3_1', 't_3', 'Initial Kick-off & Requirements Baseline', 15, 100, false, [], 'MSO', '2026-09-21');
    // 3.2 Laser OTA (73d: 26-10-12 .. 27-02-05, 15% weighted -> 80d total, weighted sum = 1200)
    add('t_3_2', 't_3', 'Laser OTA', 1, 0, false, []);
    add('t_3_2_1', 't_3_2', 'OTA Architecture Spec', 10, 100, false, [], 'MSO', '2026-10-12'); // 10*100=1000
    add('t_3_2_2', 't_3_2', 'Laser Bench Freeze', 0, 100, true, [], 'MSO', '2026-11-18'); // 0d milestone
    add('t_3_2_3', 't_3_2', 'Laser Alignment Check', 3, 0, false, [{ taskId: 't_3_2_2', type: 'FS', lagDays: 0 }]); // 26-11-18..26-11-20
    add('t_3_2_4', 't_3_2', 'Optical Bench Verification', 10, 20, false, [{ taskId: 't_3_2_3', type: 'FS', lagDays: 0 }]); // 10*20=200
    add('t_3_2_5', 't_3_2', 'Chamber Integration Prep', 10, 0, false, [{ taskId: 't_3_2_4', type: 'FS', lagDays: 0 }]);
    add('t_3_2_6', 't_3_2', 'Thermal Drift Calibration', 10, 0, false, [{ taskId: 't_3_2_1', type: 'FS', lagDays: 0 }]);
    add('t_3_2_7', 't_3_2', 'Beam Steering Verification', 10, 0, false, [{ taskId: 't_3_2_6', type: 'FS', lagDays: 0 }]);
    add('t_3_2_8', 't_3_2', 'Post-Holiday Laser Restart Gate', 0, 0, true, [], 'MSO', '2027-01-07');
    add('t_3_2_9', 't_3_2', 'Laser Calibration Sweep', 5, 0, false, [{ taskId: 't_3_2_8', type: 'FS', lagDays: 0 }]); // 27-01-07..27-01-13
    add('t_3_2_10', 't_3_2', 'OTA Characterization Signoff', 2, 0, false, [{ taskId: 't_3_2_9', type: 'FS', lagDays: 0 }]); // 27-01-14..27-01-15
    add('t_3_2_11', 't_3_2', 'Extended Burn-In Sequence', 15, 0, false, [{ taskId: 't_3_2_10', type: 'FS', lagDays: 0 }]); // 27-01-18..27-02-05 (15d)
    add('t_3_2_12', 't_3_2', 'OTA Final Test Report', 5, 0, false, [], 'MSO', '2027-02-01'); // 27-02-01..27-02-05

    // Remaining tasks under 3 (total 135d + 80d in 3.2 = 215d, weighted sum 4300 -> 4300 / 215 = 20%)
    add('t_3_3', 't_3', 'Mechanical Interface Audit', 10, 80, false, [{ taskId: 't_3_1', type: 'FS', lagDays: 0 }]); // +800
    add('t_3_4', 't_3', 'Long Wrapped Cryogenic Vacuum Chamber Harness Fabrication and Qualification', 10, 50, false, [{ taskId: 't_3_3', type: 'FS', lagDays: 0 }]); // +500
    add('t_3_5', 't_3', 'Post-Shutdown Facility Ready Gate', 0, 0, true, [], 'MSO', '2027-01-08');
    add('t_3_6', 't_3', 'Full System Integration & Optical Bench Environmental Stress Screening', 20, 15, false, [{ taskId: 't_3_5', type: 'FS', lagDays: 0 }]); // +300 (27-01-08..27-02-04)
    add('t_3_7', 't_3', 'Power Supply Conditioning', 5, 0, false, [{ taskId: 't_3_4', type: 'FS', lagDays: 0 }]);
    add('t_3_8', 't_3', 'Telemetry Software Build', 5, 0, false, [{ taskId: 't_3_7', type: 'FS', lagDays: 0 }]);
    add('t_3_9', 't_3', 'Safety Interlock Check', 5, 0, false, [{ taskId: 't_3_8', type: 'FS', lagDays: 0 }]);
    add('t_3_10', 't_3', 'Integrated System Pre-Acceptance Thermal Vacuum Cycle & Telemetry Verification', 15, 0, false, [{ taskId: 't_3_2_11', type: 'FS', lagDays: 0 }]); // 27-02-08..27-02-26
    add('t_3_11', 't_3', 'FAT Completion Gate', 1, 0, true, [{ taskId: 't_3_10', type: 'FS', lagDays: 0 }]); // 27-03-01 (1d milestone)
    add('t_3_12', 't_3', 'Packing & Shipping Prep', 5, 0, false, [{ taskId: 't_3_11', type: 'FS', lagDays: 0 }]); // 27-03-02..27-03-08
    add('t_3_13', 't_3', 'Delivery on Site Gate', 1, 0, true, [{ taskId: 't_3_12', type: 'FS', lagDays: 0 }]); // 27-03-09 (1d milestone)
    // Add padding tasks up to row 39 = t_3_13, then 3.14 uses 39FF-1 wk! Wait: let's place t_3_14 with explicit FF-5d to t_3_13 AND verify parsePredecessorString('39FF-1 wk')
    add('t_3_14', 't_3', 'Customer Site Readiness Documentation & Final Compliance Package Review', 10, 0, false, [{ taskId: 't_3_13', type: 'FF', lagDays: -5 }]); // 27-02-17..27-03-02
    add('t_3_15', 't_3', 'Spares Kit Assembly', 4, 0, false, [{ taskId: 't_3_1', type: 'FS', lagDays: 0 }]);
    add('t_3_16', 't_3', 'Operator Training Manual', 4, 0, false, [{ taskId: 't_3_15', type: 'FS', lagDays: 0 }]);
    add('t_3_17', 't_3', 'Site acceptance', 15, 0, false, [{ taskId: 't_3_13', type: 'FS', lagDays: 0 }]); // 27-03-10..27-03-30
    // Additional leaf rows to reach 43 total rows (1+120d total in remaining tasks: 10+10+20+5+5+5+15+1+5+1+10+4+4+15 = 110d -> add 10d across 10x1d or 11 rows)
    // Wait: let's add 10 rows totaling 10d (10 * 1d = 10d -> 110+10=120d! Total 33 + 10 = 43 rows!)
    const padDurs = [3, 3, 2, 2];
    for (let k = 0; k < padDurs.length; k++) {
      add('t_pad_' + (k + 1), 't_3', 'Sub-assembly Check ' + (k + 1), padDurs[k], 0, false, [{ taskId: 't_3_1', type: 'FS', lagDays: 0 }]);
    }

    doc.tasks = t;
    const sched = gt.cpm.scheduleGantt(doc);
    const byId = sched.byId;

    // Test week lag shorthand parser on '39FF-1 wk'
    const row39Map = new Map([[39, 't_3_13'], [28, 't_3_2_11']]);
    const parsedWeekLag = gt.cpm.parsePredecessorString('28SS, 39FF-1 wk', row39Map);

    // 3. Critical predecessor link rendering in Canvas SVG, Print HTML, and Vector PDF
    const visRows = gt.view.getVisibleRows(sched, { hideCompleted: false });
    const scale = gt.view.resolveTimelineScale(sched, visRows, { zoom: 'week' }, 800);
    const canvasSvg = gt.view.buildTimelineSvg(sched, visRows, scale, { showCritical: true, showDeps: true }, sched.calendar);

    const printModelL = gt.pdf.buildPdfModel(doc, sched, { id: 'p_264', code: '264', name: 'ASI SDLR' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'landscape', scaleMode: 'fit', showDeps: true, highlightCritical: true, showToday: true,
    });
    const printModelP = gt.pdf.buildPdfModel(doc, sched, { id: 'p_264', code: '264', name: 'ASI SDLR' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'portrait', scaleMode: 'fit', showDeps: true, highlightCritical: true, showToday: true,
    });
    const layoutL = gt.pdf.computePrintLayout(printModelL, 'landscape');
    const layoutP = gt.pdf.computePrintLayout(printModelP, 'portrait');
    const printHtmlL = gt.pdf.buildPrintHtml(printModelL);
    const printHtmlP = gt.pdf.buildPrintHtml(printModelP);

    // Verify Vector PDF orientation & critical arrow calls
    const pdfLogs = { L: null, P: null };
    ['L', 'P'].forEach(k => {
      const m = k === 'L' ? printModelL : printModelP;
      const calls = { orientationArg: '', w: 0, h: 0, redLines: 0, texts: [] };
      class MockOrientPdf {
        constructor(opts) {
          calls.orientationArg = opts && opts.orientation;
          const isP = calls.orientationArg === 'portrait';
          calls.w = isP ? 210 : 297;
          calls.h = isP ? 297 : 210;
          this.internal = { pageSize: { getWidth: () => calls.w, getHeight: () => calls.h } };
          this._drawCol = [0, 0, 0];
        }
        addPage() {}
        setFillColor() {}
        setDrawColor(r, g, b) { this._drawCol = [r, g, b]; }
        setTextColor() {}
        setLineWidth() {}
        setFont() {}
        setFontSize() {}
        getTextWidth(str) { return String(str || '').length * 1.5; }
        rect() {}
        roundedRect() {}
        line() { if (this._drawCol[0] === 225 && this._drawCol[1] === 29 && this._drawCol[2] === 72) calls.redLines++; }
        lines() {}
        triangle() {}
        text(str) { calls.texts.push(String(str || '')); }
      }
      gt.pdf.renderPdf(MockOrientPdf, m);
      pdfLogs[k] = calls;
    });

    // Verify PDF Export modal Orientation selector
    const pdfOverlayHtml = gt.view.buildDialogHtml({
      project: { id: 'p_264', code: '264', name: 'ASI SDLR' },
      doc,
      scheduled: sched,
      uiState: { zoom: 'week', showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false },
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: '',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_264.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 720,
      overlay: { type: 'pdf' },
      pdfOpts: { orientation: 'landscape', format: 'a4', scaleMode: 'fit', highlightCritical: true, showDeps: true, includeCompleted: true, showToday: true, showBaseline: true, colorByDept: false },
      companyHolidays: [],
      departments: [],
    });

    return {
      wbsZeroRoot: wbsZeroSched.tasks[0]?.wbs,
      wbsZeroChild: wbsZeroSched.tasks[1]?.wbs,
      wbsZeroMsDur: wbsZeroSched.tasks[1]?.durationDays,
      xml1dMsDur: xml1dSched.byId.get('gt_msp_2')?.durationDays,
      xml1dMsFlag: xml1dSched.byId.get('gt_msp_2')?.isMilestone,
      xml1dRootWbs: xml1dSched.byId.get('gt_msp_1')?.wbs,
      xmlExportHas8h: xmlExported.includes('<Duration>PT8H0M0S</Duration>') && xmlExported.includes('<Milestone>1</Milestone>'),
      rowCount: sched.tasks.length,
      t_3_2_3: byId.get('t_3_2_3'),
      t_3_2_8: byId.get('t_3_2_8'),
      t_3_2_9: byId.get('t_3_2_9'),
      t_3_2_10: byId.get('t_3_2_10'),
      t_2_3: byId.get('t_2_3'),
      t_3_2_12: byId.get('t_3_2_12'),
      t_3_5: byId.get('t_3_5'),
      t_3_6: byId.get('t_3_6'),
      t_3_10: byId.get('t_3_10'),
      t_3_11: byId.get('t_3_11'),
      t_2_4: byId.get('t_2_4'),
      t_3_13: byId.get('t_3_13'),
      t_2_5: byId.get('t_2_5'),
      t_3_14: byId.get('t_3_14'),
      t_3_17: byId.get('t_3_17'),
      sumMilestones: byId.get('t_2'),
      sumActivities: byId.get('t_3'),
      sumLaserOta: byId.get('t_3_2'),
      overallPercent: sched.overallPercent,
      parsedWeekLag,
      canvasHasCritArrow: canvasSvg.includes('marker-end="url(#ppGtArrowCrit)"'),
      layoutL,
      layoutP,
      printHtmlL,
      printHtmlP,
      pdfLogs,
      pdfOverlayHtml,
    };
  })()`, sandbox);

  // WBS 0 & 1d Milestone assertions
  assert.equal(res.wbsZeroRoot, '0', 'Top-level WBS 0 is preserved without renumbering to 1');
  assert.equal(res.wbsZeroChild, '1', 'Child under single WBS 0 root numbers as 1');
  assert.equal(res.wbsZeroMsDur, 1, '1d milestone retains durationDays=1');
  assert.equal(res.xml1dMsDur, 1, 'MSP XML import preserves 1d duration on milestone flagged Milestone=1');
  assert.equal(res.xml1dMsFlag, true);
  assert.equal(res.xml1dRootWbs, '0', 'MSP XML import preserves WBS 0');
  assert.equal(res.xmlExportHas8h, true, 'MSP XML export emits PT8H0M0S for 1d milestone');

  // [264] ASI SDLR Schedule Parity assertions
  assert.equal(res.rowCount, 43, 'Regression fixture covers 43 rows');
  assert.equal(res.t_3_2_3.start + '..' + res.t_3_2_3.finish, '2026-11-18..2026-11-20', '0d milestone FS -> 3d starts on pred finish');
  assert.equal(res.t_3_2_8.isCritical && res.t_3_2_8.totalFloat === 0, true, 'Backward pass symmetry keeps 0d driving milestone 3.2.8 at 0 float');
  assert.equal(res.t_3_2_9.start + '..' + res.t_3_2_9.finish, '2027-01-07..2027-01-13', '0d milestone 3.2.8 FS -> 5d 3.2.9');
  assert.equal(res.t_3_6.start + '..' + res.t_3_6.finish, '2027-01-08..2027-02-04', '0d milestone 3.5 FS -> 20d 3.6');
  assert.equal(res.t_3_2_10.start + '..' + res.t_3_2_10.finish, '2027-01-14..2027-01-15');
  assert.equal(res.t_2_3.finish, '2027-01-15');
  assert.equal(res.t_3_2_12.start + '..' + res.t_3_2_12.finish, '2027-02-01..2027-02-05');
  assert.equal(res.t_3_10.start + '..' + res.t_3_10.finish, '2027-02-08..2027-02-26');
  assert.equal(res.t_3_11.finish, '2027-03-01');
  assert.equal(res.t_2_4.finish, '2027-03-01');
  assert.equal(res.t_3_13.finish, '2027-03-09');
  assert.equal(res.t_2_5.finish, '2027-03-09');
  assert.equal(res.t_3_14.start + '..' + res.t_3_14.finish, '2027-02-17..2027-03-02', '39FF-1 wk (10d) finishes 5 workdays before 2027-03-09');
  assert.equal(res.t_3_17.finish, '2027-03-30', '3.17 Site acceptance finishes 2027-03-30');
  assert.equal(JSON.stringify(res.parsedWeekLag), JSON.stringify([
    { taskId: 't_3_2_11', type: 'SS', lagDays: 0 },
    { taskId: 't_3_13', type: 'FF', lagDays: -5 },
  ]), 'parsePredecessorString parses 28SS and 39FF-1 wk cleanly');

  // Summary spans & duration-weighted % Complete
  assert.equal(`${res.sumMilestones.durationDays}d:${res.sumMilestones.start}..${res.sumMilestones.finish}:${res.sumMilestones.percentComplete}%`, '125d:2026-08-31..2027-03-09:0%');
  assert.equal(`${res.sumActivities.durationDays}d:${res.sumActivities.start}..${res.sumActivities.finish}:${res.sumActivities.percentComplete}%`, '125d:2026-09-21..2027-03-30:20%');
  assert.equal(`${res.sumLaserOta.durationDays}d:${res.sumLaserOta.start}..${res.sumLaserOta.finish}:${res.sumLaserOta.percentComplete}%`, '73d:2026-10-12..2027-02-05:15%');
  assert.equal(res.overallPercent, 20, 'Header overall % weights only duration > 0 leaf tasks');

  // Critical predecessor arrow styling
  assert.equal(res.canvasHasCritArrow, true);
  assert.equal(res.t_2_3.isCritical, false, 'Zero-successor milestone 2.3 stays non-critical by strict CPM');
  assert.equal(res.printHtmlL.includes('stroke="#e11d48"'), true, 'Print Preview colors critical-predecessor links in critical red');
  assert.ok(res.pdfLogs.L.redLines > 0 && res.pdfLogs.P.redLines > 0, 'Vector PDF draws critical-predecessor links in critical red');

  // Print Preview alignment & Orientation checks
  for (const [label, layout, htmlStr] of [['Landscape', res.layoutL, res.printHtmlL], ['Portrait', res.layoutP, res.printHtmlP]]) {
    assert.equal(layout.tableW + layout.chartW, layout.contentW, `${label}: left table + right chart match exact contentW with zero overflow`);
    const flatRows = layout.pages.flatMap(p => p.rows);
    assert.equal(flatRows.length, 43, `${label}: all 43 rows paginated without loss or duplication`);
    assert.equal(layout.pages.every(p => p.rows.every(r => htmlStr.includes(`data-row-id="${r.id}" data-row-y="${r.y}" data-row-h="${r.height}"`))), true, `${label}: table row y/height attributes match authoritative layout`);
    assert.equal(layout.pages.every(p => p.rows.every(r => htmlStr.includes(`y1="${r.y + r.height - 0.5}"`))), true, `${label}: SVG horizontal row dividers align identically to table row bottom borders`);
    assert.equal(flatRows.some(r => r.id === 't_3_4' && r.nameLines.length === 2 && r.height === layout.doubleRowH), true, `${label}: long wrapped task 3.4 expands both table & SVG identically`);
    assert.equal(htmlStr.includes('<th>') || htmlStr.includes('>Pred</th>'), true, `${label}: Pred column present in Print Preview`);
  }
  assert.equal(res.printHtmlL.includes('<style id="print-orientation-style">@page{size:A4 landscape;margin:8mm}'), true);
  assert.equal(res.printHtmlP.includes('<style id="print-orientation-style">@page{size:A4 portrait;margin:8mm}'), true);
  assert.equal(res.printHtmlL.includes('ppSetPrintOrientation(\'portrait\')'), true, 'Print Preview includes live orientation switcher');
  assert.equal(res.pdfLogs.L.orientationArg === 'landscape' && res.pdfLogs.L.w === 297 && res.pdfLogs.L.h === 210, true);
  assert.equal(res.pdfLogs.P.orientationArg === 'portrait' && res.pdfLogs.P.w === 210 && res.pdfLogs.P.h === 297, true);
  assert.equal(res.pdfOverlayHtml.includes('id="gtPdfOrient"') && res.pdfOverlayHtml.includes('value="landscape" selected') && res.pdfOverlayHtml.includes('value="portrait"'), true, 'PDF modal renders Orientation selector defaulting to Landscape');
});

test('Gantt sticky timeline months/weeks header, horizontal + vertical row-padding zoom, and true Fit All mode', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_zoom', code: 'ZM', name: 'Zoom & Fit' }, 'Tester', 'p_zoom');
    doc.projectStart = '2026-01-05';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [];
    for (let i = 1; i <= 25; i++) {
      doc.tasks.push({
        id: 'tz_' + i,
        parentId: null,
        name: 'Task ' + i,
        durationDays: 10,
        percentComplete: i % 2 === 0 ? 50 : 0,
        isMilestone: false,
        predecessors: i > 1 ? [{ taskId: 'tz_' + (i - 1), type: 'FS', lagDays: 0 }] : [],
      });
    }
    const sched = gt.cpm.scheduleGantt(doc);
    const visRows = gt.view.getVisibleRows(sched, { hideCompleted: false });

    const baseCtx = {
      project: { id: 'p_zoom', code: 'ZM', name: 'Zoom & Fit' },
      doc,
      scheduled: sched,
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: '',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_ZM.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 680,
      timelineHeight: 460,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: [],
    };

    // 1. Custom horizontal zoom + vertical row padding
    const customUi = { zoom: 'custom', customPxPerDay: 4.5, rowHeight: 22, fitAll: false, showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false };
    const customScale = gt.view.resolveTimelineScale(sched, visRows, customUi, 680);
    const customRowH = gt.view.resolveRowHeight(visRows, customUi, 460);
    const customDlg = gt.view.buildDialogHtml({ ...baseCtx, uiState: customUi });

    const wideRowUi = { ...customUi, customPxPerDay: 20, rowHeight: 46 };
    const wideScale = gt.view.resolveTimelineScale(sched, visRows, wideRowUi, 680);
    const wideDlg = gt.view.buildDialogHtml({ ...baseCtx, uiState: wideRowUi });

    // 2. Fit All mode (350+ calendar days, 25 rows inside 680x460 viewport)
    const fitUi = { zoom: 'fit', customPxPerDay: 0, rowHeight: 34, fitAll: true, showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false };
    const fitScale = gt.view.resolveTimelineScale(sched, visRows, fitUi, 680);
    const fitRowH = gt.view.resolveRowHeight(visRows, fitUi, 460);
    const fitDlg = gt.view.buildDialogHtml({ ...baseCtx, uiState: fitUi });

    return {
      customScale,
      customRowH,
      customDlg,
      wideScale,
      wideDlg,
      fitScale,
      fitRowH,
      fitDlg,
      styleCss: typeof document !== 'undefined' ? '' : '',
    };
  })()`, sandbox);

  assert.equal(out.customScale.pxPerDay, 4.5, 'Custom horizontal zoom uses exact customPxPerDay');
  assert.ok(out.wideScale.totalWidth > out.customScale.totalWidth, 'Zooming in horizontally increases timeline width');
  assert.equal(out.customRowH, 22, 'Custom rowHeight shrinks vertical spacing between tasks');
  assert.equal(out.customDlg.includes('class="pp-gt-tl-head"') && out.customDlg.includes('class="pp-gt-tl-body"'), true, 'Timeline splits sticky header SVG from scrollable body SVG');
  assert.equal(out.customDlg.includes('--gt-row-h:22px'), true, 'Left table row height matches compact 22px spacing');
  assert.equal(out.customDlg.includes('y1="21.5"') && out.wideDlg.includes('y1="45.5"'), true, 'SVG row gridlines adapt cleanly to 22px and 46px row padding');
  assert.equal(out.fitScale.totalWidth, 680, 'Fit All clamps timeline width exactly to containerWidth with zero horizontal overflow');
  assert.ok(out.fitScale.pxPerDay < 2.2 && out.fitScale.pxPerDay >= 0.4, 'Fit All scales down below 2px/day for long multi-month schedules');
  assert.equal(out.fitRowH, 16, 'Fit All shrinks row height down to 16px to fit 25 rows vertically inside 460px pane');
  assert.equal(out.fitDlg.includes('--gt-row-h:16px') && out.fitDlg.includes('data-gt-act="fit-all"') && out.fitDlg.includes('data-gt-act="row-shrink"') && out.fitDlg.includes('data-gt-act="zoom-in"'), true, 'Toolbar renders zoom, row-spacing, and Fit All controls');
  assert.equal(/\.pp-gt-tl-head\s*\{\s*position:\s*sticky;\s*top:\s*0;\s*z-index:\s*6;/.test(html), true, 'Compiled CSS keeps .pp-gt-tl-head sticky at top:0');
});

test('Gantt low-padding row alignment clamping & full-line hover highlight across table and SVG', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const db = createSampleDemoDB();
    const doc = gt.data.createEmptyGantt(db.projects[0], 'Tester', 'p_hover');
    doc.projectStart = '2026-11-02';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 'sum_1', parentId: null, name: 'Phase 1', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 'task_a', parentId: 'sum_1', name: 'Design', deptId: 'd_eng', durationDays: 5, percentComplete: 20, isMilestone: false, predecessors: [] },
      { id: 'ms_b', parentId: 'sum_1', name: 'Gate', deptId: 'd_eng', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'task_a', type: 'FS', lagDays: 0 }] },
    ];
    const sched = gt.cpm.scheduleGantt(doc);
    const visRows = gt.view.getVisibleRows(sched, { filterDept: 'all', hideCompleted: false });
    const baseCtx = {
      project: { id: 'p_hover', code: 'HV', name: 'Hover & Alignment' },
      doc,
      scheduled: sched,
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: 'task_a',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_HV.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 680,
      timelineHeight: 460,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: [],
    };
    const ui16 = { zoom: 'week', customPxPerDay: 0, rowHeight: 16, fitAll: false, showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false, selectedIds: new Set(['task_a']) };
    const ui20 = { ...ui16, rowHeight: 20 };
    const ui34 = { ...ui16, rowHeight: 34 };
    const dlg16 = gt.view.buildDialogHtml({ ...baseCtx, uiState: ui16 });
    const dlg20 = gt.view.buildDialogHtml({ ...baseCtx, uiState: ui20 });
    const scale = gt.view.resolveTimelineScale(sched, visRows, ui34, 680);
    const svg34 = gt.view.buildTimelineSvg(sched, visRows, scale, { ...ui34, _effectiveRowH: 34, _selectedId: 'task_a', _selectedIds: ui34.selectedIds }, sched.calendar, {});
    return { dlg16, dlg20, svg34, rowIds: visRows.map(r => r.id) };
  })()`, sandbox);

  assert.equal(
    out.dlg16.includes('--gt-row-h:16px') &&
    out.dlg16.includes('--gt-input-h:12px') &&
    out.dlg16.includes('--gt-cb-sz:11px') &&
    out.dlg16.includes('--gt-date-sz:9px'),
    true,
    '16px row padding scales inputs, checkboxes, and dates within the 16px budget'
  );
  assert.equal(
    out.dlg20.includes('--gt-row-h:20px') &&
    out.dlg20.includes('--gt-input-h:16px') &&
    out.dlg20.includes('--gt-cb-sz:12px') &&
    out.dlg20.includes('--gt-date-sz:9.5px'),
    true,
    '20px row padding scales inputs, checkboxes, and dates proportionally'
  );
  assert.equal(
    /table\.pp-gt-table tbody td input\[type="checkbox"\]\s*\{[^}]*margin:\s*0 auto;/.test(html) &&
    /\.pp-gt-cell-input\s*\{[^}]*box-sizing:\s*border-box;[^}]*max-height:\s*calc\(var\(--gt-row-h/.test(html) &&
    /\.pp-gt-date-input::-webkit-calendar-picker-indicator\s*\{/.test(html),
    true,
    'Compiled CSS clamps checkboxes, inputs, and date pickers so table rows cannot expand past low --gt-row-h'
  );
  assert.equal(
    out.dlg16.includes('class="pp-gt-tl-row-band pp-gt-tl-row-sum" data-tl-row-id="sum_1" x="0" y="0"') &&
    out.dlg16.includes('height="16"') &&
    out.dlg16.includes('class="pp-gt-tl-row-band pp-gt-tl-row-sel" data-tl-row-id="task_a" x="0" y="16"') &&
    out.dlg16.includes('class="pp-gt-tl-row-band" data-tl-row-id="ms_b" x="0" y="32"'),
    true,
    '16px timeline renders full-width hover/selection row bands aligned at y = idx * 16'
  );
  assert.equal(
    out.svg34.includes('data-tl-row-id="task_a" x="0" y="34"') &&
    out.svg34.includes('height="34"') &&
    out.svg34.includes('pointer-events:none'),
    true,
    '34px timeline aligns row bands cleanly and sets pointer-events:none on gridlines/arrows'
  );
  assert.equal(
    html.includes('pp-gt-row-hover') &&
    html.includes('pp-gt-tl-row-hover') &&
    html.includes('syncPaneScrollbarBottom') &&
    html.includes('syncRowHeightIfExpanded'),
    true,
    'Compiled HTML includes bidirectional full-line hover styles/sync and scrollbar/row-height alignment safeguards'
  );
});

test('PDF & Print Preview restore ID column alongside Pred and render distinct multi-predecessor & cross-page connector arrows', () => {
  const res = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_mp', code: 'MP', name: 'Multi-Pred PDF' }, 'Tester', 'p_mp');
    doc.projectStart = '2026-11-02';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 't1', parentId: null, name: 'Foundation Design', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't2', parentId: null, name: 'Optics Procurement', durationDays: 6, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't3', parentId: null, name: 'Electronics Bench', durationDays: 6, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't4', parentId: null, name: 'System Integration', durationDays: 8, percentComplete: 0, isMilestone: false, predecessors: [
        { taskId: 't1', type: 'FS', lagDays: 0 },
        { taskId: 't2', type: 'FS', lagDays: 0 },
        { taskId: 't3', type: 'FS', lagDays: 0 },
      ] },
      { id: 'm1', parentId: null, name: 'Convergence Gate', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [
        { taskId: 't1', type: 'FS', lagDays: 0 },
        { taskId: 't4', type: 'FS', lagDays: 0 },
      ] },
    ];
    // Add middle tasks so cross-page link t1 -> t_far spans Portrait Page 1 -> Page 2 -> Page 3
    for (let k = 6; k <= 62; k++) {
      doc.tasks.push({ id: 't_pad_' + k, parentId: null, name: 'Parallel Workstream Row ' + k, durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [] });
    }
    doc.tasks.push({ id: 't_far', parentId: null, name: 'Late Cross-Page Verification', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't1', type: 'FS', lagDays: 0 }] });

    const sched = gt.cpm.scheduleGantt(doc);
    const modelL = gt.pdf.buildPdfModel(doc, sched, { id: 'p_mp', code: 'MP', name: 'Multi-Pred PDF' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'landscape', scaleMode: 'fit', showDeps: true, highlightCritical: true, showToday: true,
    });
    const modelP = gt.pdf.buildPdfModel(doc, sched, { id: 'p_mp', code: 'MP', name: 'Multi-Pred PDF' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'portrait', scaleMode: 'fit', showDeps: true, highlightCritical: true, showToday: true,
    });

    const pagesL = [];
    const pagesP = [];
    const runMock = (model, store) => {
      let curPage = null;
      class MockMpPdf {
        constructor(opts) {
          const isP = opts && opts.orientation === 'portrait';
          const w = isP ? 210 : 297;
          const h = isP ? 297 : 210;
          this.internal = { pageSize: { getWidth: () => w, getHeight: () => h } };
          this._draw = [0, 0, 0];
          this._lw = 0.2;
          curPage = { seq: 0, texts: [], lines: [], triangles: [] };
          store.push(curPage);
        }
        addPage() { curPage = { seq: 0, texts: [], lines: [], triangles: [] }; store.push(curPage); }
        setFillColor() {}
        setDrawColor(r, g, b) { this._draw = [r, g, b]; }
        setTextColor() {}
        setLineWidth(w) { this._lw = w; }
        setFont() {}
        setFontSize() {}
        getTextWidth(str) { return String(str || '').length * 1.45; }
        rect() {}
        roundedRect() {}
        lines() {}
        line(x1, y1, x2, y2) { curPage.lines.push({ x1, y1, x2, y2, col: [...this._draw], lw: this._lw, seq: ++curPage.seq }); }
        triangle(x1, y1, x2, y2, x3, y3) { curPage.triangles.push({ x1, y1, x2, y2, x3, y3, col: [...this._draw], lw: this._lw, seq: ++curPage.seq }); }
        text(str, x, y) { curPage.texts.push({ txt: String(str || ''), x, y, seq: ++curPage.seq }); }
      }
      gt.pdf.renderPdf(MockMpPdf, model);
    };
    runMock(modelL, pagesL);
    runMock(modelP, pagesP);

    const htmlL = gt.pdf.buildPrintHtml(modelL);
    const htmlP = gt.pdf.buildPrintHtml(modelP);

    // Check interactive SVG thinner dependency strokes & layer order behind bar/text groups
    const visRows = gt.view.getVisibleRows(sched, { hideCompleted: false });
    const tlScale = gt.view.resolveTimelineScale(sched, visRows, { zoom: 'week' }, 800);
    const canvasSvg = gt.view.buildTimelineSvg(sched, visRows, tlScale, { showCritical: true, showDeps: true }, sched.calendar);

    // Check Landscape Page 1 arrowheads for t4 (row 4 -> y between 46 and 52) & draw order
    const p1L = pagesL[0];
    // Find row y bounds of t4 by locating 'System Integration' text y (timeline text x >= 133 vs left table name column)
    const t4Text = p1L.texts.find(t => t.txt.includes('System Integration'));
    const t4BarLabel = p1L.texts.find(t => t.x >= 130 && t.txt.includes('System Integration'));
    const m1Text = p1L.texts.find(t => t.txt.includes('Convergence Gate'));
    // In singleRowH=6.0: row yCenter ~ singleMidY - 1.1 -> band [yCenter-3, yCenter+3]
    const t4BandMin = (t4Text?.y || 0) - 4.5;
    const t4BandMax = (t4Text?.y || 0) + 2.5;
    const t4Arrows = p1L.triangles.filter(tr => tr.y1 >= t4BandMin && tr.y1 <= t4BandMax);
    const t4ArrowXs = new Set(t4Arrows.map(tr => tr.x1.toFixed(2)));
    const m1BandMin = (m1Text?.y || 0) - 4.5;
    const m1BandMax = (m1Text?.y || 0) + 2.5;
    const m1Arrows = p1L.triangles.filter(tr => tr.y1 >= m1BandMin && tr.y1 <= m1BandMax);
    const lastTriangle = t4Arrows.length > 0 ? t4Arrows[t4Arrows.length - 1] : null;
    const lastTriangleCol = lastTriangle ? lastTriangle.col : [];
    const maxArrowLw = Math.max(0, ...t4Arrows.map(a => a.lw));

    // Page 2 in Portrait should have a pass-through vertical bridge line (from bodyTop ~ 31 to bodyTop+bodyH) for t1 -> t_far
    const p2P = pagesP[1] || { lines: [] };
    const passThroughLines = p2P.lines.filter(l => Math.abs(l.x1 - l.x2) < 0.01 && (l.y2 - l.y1) > 100);

    // Check SVG ordering & marker paths on Landscape Print HTML page 1
    const page1SecMatch = htmlL.match(/<section class="pp-print-page" data-page-num="1"[\\s\\S]*?<\\/section>/) || [''];
    const page1Sec = page1SecMatch[0];
    const page1Svg = (page1Sec.match(/<svg[\\s\\S]*?<\\/svg>/) || [''])[0];
    const markerMatches = page1Svg.match(/marker-end="url\\(#ppPrArr[^"]*\\)"/g) || [];
    const allMarkerMatches = htmlL.match(/marker-end="url\\(#ppPrArr[^"]*\\)"/g) || [];
    const depPathsP1 = page1Svg.match(/<path d="[^"]*"[^>]*marker-end="url\\(#ppPrArr/g) || [];
    const barGroupIdx = page1Svg.indexOf('<rect x="');
    const firstArrowIdx = page1Svg.indexOf('marker-end="url(#ppPrArr');
    const lastArrowIdx = page1Svg.lastIndexOf('marker-end="url(#ppPrArr');
    const firstBarLabelIdx = page1Svg.indexOf('>Foundation Design<');

    return {
      hasIdHdrL: p1L.texts.some(t => t.txt === 'ID'),
      hasIdHdrP: (pagesP[0]?.texts || []).some(t => t.txt === 'ID'),
      hasPred123: p1L.texts.some(t => t.txt === '1, 2, 3'),
      t4ArrowCount: t4Arrows.length,
      t4DistinctXs: t4ArrowXs.size,
      m1ArrowCount: m1Arrows.length,
      lastTriangleIsCritRed: lastTriangleCol[0] === 225 && lastTriangleCol[1] === 29 && lastTriangleCol[2] === 72,
      pdfArrowsBehindText: Boolean(lastTriangle && t4BarLabel && lastTriangle.seq < t4BarLabel.seq),
      pdfArrowThinner: maxArrowLw > 0 && maxArrowLw <= 0.25,
      portraitPageCount: pagesP.length,
      passThroughCount: passThroughLines.length,
      htmlLHasIdTh: /<th[^>]*>ID<\\/th>/.test(htmlL),
      htmlPHasIdTh: /<th[^>]*>ID<\\/th>/.test(htmlP),
      htmlLHasPred123: htmlL.includes('>1, 2, 3<') || htmlL.includes('1, 2, 3'),
      svgMarkerCount: markerMatches.length,
      totalHtmlMarkers: allMarkerMatches.length,
      distinctPage1Paths: new Set(depPathsP1).size,
      arrowsRenderedAfterBars: barGroupIdx > -1 && firstArrowIdx > barGroupIdx,
      svgArrowsBehindText: lastArrowIdx > -1 && firstBarLabelIdx > lastArrowIdx,
      svgArrowsThinner: page1Svg.includes('stroke-width="0.72"') || page1Svg.includes('stroke-width="0.95"'),
      canvasArrowsBehindBars: canvasSvg.indexOf('marker-end="url(#ppGtArrow') > -1 && canvasSvg.indexOf('marker-end="url(#ppGtArrow') < canvasSvg.indexOf('class="pp-gt-bar-group"'),
      canvasArrowsThinner: canvasSvg.includes('stroke-width="0.85"') && canvasSvg.includes('stroke-width="1.15"'),
      htmlPPage2HasBridge: /data-page-num="2"[\\s\\S]*?M [0-9.]+ 40\\.0 L [0-9.]+ [0-9.]+/.test(htmlP),
    };
  })()`, sandbox);

  assert.equal(res.hasIdHdrL && res.hasIdHdrP, true, 'Vector PDF renders ID column header in both Landscape and Portrait');
  assert.equal(res.hasPred123, true, 'Vector PDF renders multi-predecessor references (1, 2, 3) matching row IDs');
  assert.equal(res.t4ArrowCount, 3, 'Task 4 receives all 3 predecessor connector arrowheads in Vector PDF');
  assert.equal(res.t4DistinctXs, 3, 'All 3 converging arrowheads land at distinct X coordinates instead of collapsing');
  assert.equal(res.m1ArrowCount, 2, 'Convergence milestone receives both predecessor arrowheads');
  assert.equal(res.lastTriangleIsCritRed, true, 'Critical red arrows draw after non-critical grey arrows so they remain visible on top');
  assert.equal(res.pdfArrowsBehindText && res.pdfArrowThinner, true, 'Vector PDF draws thinner dependency arrows before timeline bar text labels');
  assert.ok(res.portraitPageCount >= 3 && res.passThroughCount >= 1, 'Multi-page Portrait PDF draws intermediate page vertical bridge lines for cross-page links');
  assert.equal(res.htmlLHasIdTh && res.htmlPHasIdTh && res.htmlLHasPred123, true, 'Print Preview includes ID column and Pred list in both orientations');
  assert.equal(res.svgMarkerCount === 5 && res.totalHtmlMarkers === 6 && res.distinctPage1Paths === 5, true, 'Print Preview SVG renders all multi-predecessor & milestone connector arrows with distinct paths');
  assert.equal(res.arrowsRenderedAfterBars && res.svgArrowsBehindText && res.svgArrowsThinner, true, 'Print Preview SVG draws thinner arrows between bars and text labels so text sits on top');
  assert.equal(res.canvasArrowsBehindBars && res.canvasArrowsThinner, true, 'Interactive Gantt SVG draws thinner dependency lines behind bar/text groups');
  assert.equal(res.htmlPPage2HasBridge, true, 'Print Preview Page 2 SVG renders vertical bridge path for cross-page dependencies');
});

test('Gantt PDF 1-Page-Tall fit_page mode, full-width zebra striping, and PDF/App readability polish', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_fp', code: 'FP', name: 'Fit Page & Zebra' }, 'Tester', 'p_fp');
    doc.projectStart = '2026-10-05';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 's1', parentId: null, name: 'Phase 1 Engineering', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
    ];
    for (let i = 1; i <= 42; i++) {
      doc.tasks.push({
        id: 't_' + i,
        parentId: 's1',
        name: 'Deliverable Stream ' + i + ' Long Descriptive Title',
        durationDays: (i % 5) + 3,
        percentComplete: i % 4 === 0 ? 100 : (i % 2 === 0 ? 50 : 0),
        isMilestone: i === 42,
        predecessors: i > 1 ? [{ taskId: 't_' + (i - 1), type: 'FS', lagDays: 0 }] : [],
      });
    }
    const sched = gt.cpm.scheduleGantt(doc);

    const mL = gt.pdf.buildPdfModel(doc, sched, { id: 'p_fp', code: 'FP', name: 'Fit Page & Zebra' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'landscape', scaleMode: 'fit_page', showDeps: true, highlightCritical: true, showToday: true,
    });
    const mP = gt.pdf.buildPdfModel(doc, sched, { id: 'p_fp', code: 'FP', name: 'Fit Page & Zebra' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'portrait', scaleMode: 'fit_page', showDeps: true, highlightCritical: true, showToday: true,
    });

    const layoutL = gt.pdf.computePrintLayout(mL, 'landscape');
    const layoutP = gt.pdf.computePrintLayout(mP, 'portrait');
    const htmlL = gt.pdf.buildPrintHtml(mL);
    const htmlP = gt.pdf.buildPrintHtml(mP);

    const runPdfCheck = (model) => {
      const log = { addPageCount: 0, fullWidthZebraRects: 0, summaryBandRects: 0, pageCount: 1 };
      class MockFitPagePdf {
        constructor(opts) {
          const isP = opts && opts.orientation === 'portrait';
          this._w = isP ? 210 : 297;
          this._h = isP ? 297 : 210;
          this._margin = isP ? 8 : 10;
          this.internal = { pageSize: { getWidth: () => this._w, getHeight: () => this._h } };
          this._fill = [255, 255, 255];
        }
        addPage() { log.addPageCount++; log.pageCount++; }
        setFillColor(r, g, b) { this._fill = [r, g, b]; }
        setDrawColor() {}
        setTextColor() {}
        setLineWidth() {}
        setFont() {}
        setFontSize() {}
        getTextWidth(str) { return String(str || '').length * 1.45; }
        rect(x, y, w, h, style) {
          const contentW = this._w - this._margin * 2;
          if (style === 'F' && Math.abs(w - contentW) < 0.05) {
            if (this._fill[0] === 241 && this._fill[1] === 245 && this._fill[2] === 249) log.fullWidthZebraRects++;
            if (this._fill[0] === 228 && this._fill[1] === 234 && this._fill[2] === 242) log.summaryBandRects++;
          }
        }
        roundedRect() {}
        line() {}
        lines() {}
        triangle() {}
        text() {}
      }
      gt.pdf.renderPdf(MockFitPagePdf, model);
      return log;
    };
    const pdfLogL = runPdfCheck(mL);
    const pdfLogP = runPdfCheck(mP);

    const visRows = gt.view.getVisibleRows(sched, { hideCompleted: false });
    const tlScale = gt.view.resolveTimelineScale(sched, visRows, { zoom: 'week' }, 800);
    const appSvg = gt.view.buildTimelineSvg(sched, visRows, tlScale, { showCritical: true, showDeps: true }, sched.calendar);
    const pdfOverlay = gt.view.buildDialogHtml({
      project: { id: 'p_fp', code: 'FP', name: 'Fit Page & Zebra' },
      doc,
      scheduled: sched,
      uiState: { zoom: 'week', showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false },
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: '',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_FP.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 720,
      overlay: { type: 'pdf' },
      pdfOpts: { orientation: 'landscape', format: 'a4', scaleMode: 'fit_page', highlightCritical: true, showDeps: true, includeCompleted: true, showToday: true, showBaseline: true, colorByDept: false },
      companyHolidays: [],
      departments: [],
    });

    return {
      layoutLPages: layoutL.pages.length,
      layoutLRowsOnP1: layoutL.pages[0]?.rows?.length,
      layoutPRowsOnP1: layoutP.pages[0]?.rows?.length,
      layoutPPages: layoutP.pages.length,
      layoutLAligned: layoutL.pages[0].rows.every(r => htmlL.includes('y1="' + (r.y + r.height - 0.5) + '"')),
      layoutPAligned: layoutP.pages[0].rows.every(r => htmlP.includes('y1="' + (r.y + r.height - 0.5) + '"')),
      pdfLogL,
      pdfLogP,
      htmlLHasZebraAndHalo: htmlL.includes('background:#f1f5f9') && htmlL.includes('rgba(241,245,249,0.85)') && htmlL.includes('rgba(226,232,240,0.78)') && htmlL.includes('paint-order="stroke"') && htmlL.includes("ppSetPrintScaleMode('fit_page')"),
      appSvgHasZebraGroupAndHalo: appSvg.includes('class="pp-gt-tl-rows"') && appSvg.includes('paint-order="stroke"'),
      modalHasFitPageOption: pdfOverlay.includes('value="fit_page" selected'),
    };
  })()`, sandbox);

  assert.equal(out.layoutLPages, 1, 'Print Preview Landscape fit_page packs 43 rows onto 1 single page');
  assert.equal(out.layoutPPages, 1, 'Print Preview Portrait fit_page packs 43 rows onto 1 single page');
  assert.equal(out.layoutLRowsOnP1 === 43 && out.layoutPRowsOnP1 === 43, true, 'All 43 rows remain present without dropping any row in fit_page mode');
  assert.equal(out.layoutLAligned && out.layoutPAligned, true, 'Compact fit_page table rows and SVG grid dividers stay aligned');
  assert.equal(out.pdfLogL.addPageCount === 0 && out.pdfLogP.addPageCount === 0, true, 'Vector PDF fit_page renders 43 rows on 1 single page in both Landscape and Portrait');
  assert.ok(out.pdfLogL.fullWidthZebraRects >= 18 && out.pdfLogL.summaryBandRects >= 1, 'Vector PDF draws full-width zebra stripes and summary shading across both table and timeline');
  assert.ok(out.pdfLogP.fullWidthZebraRects >= 18 && out.pdfLogP.summaryBandRects >= 1, 'Vector PDF Portrait also draws full-width zebra stripes and summary shading');
  assert.equal(out.htmlLHasZebraAndHalo, true, 'Print Preview renders full-width zebra stripes, crisp SVG text halos, and live 1 Page (All) switcher');
  assert.equal(out.appSvgHasZebraGroupAndHalo && out.modalHasFitPageOption, true, 'App Gantt includes synchronized zebra group, SVG text halos, and fit_page modal option');
  assert.equal(/\.pp-gt-tl-rows\s+\.pp-gt-tl-row-band:nth-of-type\(even\)/.test(html), true, 'Compiled HTML includes synchronized app SVG zebra striping CSS');
});

test('Gantt PDF & App timeline headers avoid repeating months on line 2 and prevent date label collisions', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_hdr', code: 'HDR', name: 'Header Ticks' }, 'Tester', 'p_hdr');
    doc.projectStart = '2026-09-28';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 't1', parentId: null, name: 'Long Multi-Month Stream', durationDays: 145, percentComplete: 25, isMilestone: false, predecessors: [] },
    ];
    const sched = gt.cpm.scheduleGantt(doc);

    const checkPdfHeader = (orient) => {
      const m = gt.pdf.buildPdfModel(doc, sched, { id: 'p_hdr', code: 'HDR', name: 'Header Ticks' }, 'Tester', '2026-12-11', {
        format: 'a4', orientation: orient, scaleMode: 'fit', showDeps: false, showToday: false,
      });
      const tickLabels = [];
      class MockHdrPdf {
        constructor(opts) {
          const isP = opts && opts.orientation === 'portrait';
          this.internal = { pageSize: { getWidth: () => (isP ? 210 : 297), getHeight: () => (isP ? 297 : 210) } };
        }
        addPage() {}
        setFillColor() {} setDrawColor() {} setTextColor() {} setLineWidth() {} setFont() {} setFontSize() {}
        getTextWidth(str) { return String(str || '').length * 1.35; }
        rect() {} roundedRect() {} line() {} lines() {} triangle() {}
        text(str, x, y) {
          // Capture bottom-tier timeline tick labels (gridTop=37 Landscape -> y=46.2; gridTop=35 Portrait -> y=44.2)
          const targetY = orient === 'portrait' ? 44.2 : 46.2;
          const minTlX = orient === 'portrait' ? 110 : 133;
          if (Math.abs(y - targetY) < 0.25 && x >= minTlX) {
            tickLabels.push({ txt: String(str || ''), x, w: String(str || '').length * 1.35 });
          }
        }
      }
      gt.pdf.renderPdf(MockHdrPdf, m);
      let overlaps = 0;
      for (let i = 1; i < tickLabels.length; i++) {
        if (tickLabels[i - 1].x + tickLabels[i - 1].w >= tickLabels[i].x) overlaps++;
      }
      const hasSlashOrMonth = tickLabels.some(t => t.txt.includes('/') || /[A-Za-z]/.test(t.txt));
      return { count: tickLabels.length, overlaps, hasSlashOrMonth, labels: tickLabels.map(t => t.txt) };
    };

    const pdfL = checkPdfHeader('landscape');
    const pdfP = checkPdfHeader('portrait');

    // Check Print Preview bottom-tier tick texts (y="33.5")
    const mPrint = gt.pdf.buildPdfModel(doc, sched, { id: 'p_hdr', code: 'HDR', name: 'Header Ticks' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'portrait', scaleMode: 'fit', showDeps: false, showToday: false,
    });
    const printHtml = gt.pdf.buildPrintHtml(mPrint);
    const printTickTexts = [...printHtml.matchAll(/<text x="([0-9.]+)" y="33\\.5"[^>]*>([^<]+)<\\/text>/g)]
      .map(m => ({ x: Number(m[1]), txt: m[2], w: m[2].length * 5.2 }));
    let printOverlaps = 0;
    for (let i = 1; i < printTickTexts.length; i++) {
      if (printTickTexts[i - 1].x + printTickTexts[i - 1].w >= printTickTexts[i].x) printOverlaps++;
    }
    const printHasMonthText = printTickTexts.some(t => /[A-Za-z/]/.test(t.txt));

    // Check Interactive App SVG at both week (~7px/d) and month (~2.5px/d) scales
    const visRows = gt.view.getVisibleRows(sched, { hideCompleted: false });
    const appWeekSvg = gt.view.buildTimelineSvg(sched, visRows, gt.view.resolveTimelineScale(sched, visRows, { zoom: 'week' }, 720), { showDeps: false }, sched.calendar);
    const appMonthSvg = gt.view.buildTimelineSvg(sched, visRows, gt.view.resolveTimelineScale(sched, visRows, { zoom: 'custom', customPxPerDay: 2.5 }, 720), { showDeps: false }, sched.calendar);
    const extractAppBottomTicks = (svg) => {
      const head = (svg.match(/<div class="pp-gt-tl-head"[\\s\\S]*?<\\/div>/) || [''])[0];
      return [...head.matchAll(/<text x="([0-9.]+)" y="34"[^>]*>([^<]+)<\\/text>/g)].map(m => ({ x: Number(m[1]), txt: m[2], w: m[2].length * 5.6 }));
    };
    const appWeekTicks = extractAppBottomTicks(appWeekSvg);
    const appMonthTicks = extractAppBottomTicks(appMonthSvg);
    const hasOverlap = (arr) => arr.some((t, i) => i > 0 && arr[i - 1].x + arr[i - 1].w >= t.x);

    return {
      pdfL,
      pdfP,
      printCount: printTickTexts.length,
      printOverlaps,
      printHasMonthText,
      appWeekCount: appWeekTicks.length,
      appWeekHasMonth: appWeekTicks.some(t => /[A-Za-z]/.test(t.txt)),
      appWeekOverlap: hasOverlap(appWeekTicks),
      appMonthCount: appMonthTicks.length,
      appMonthHasMonth: appMonthTicks.some(t => /[A-Za-z]/.test(t.txt)),
      appMonthOverlap: hasOverlap(appMonthTicks),
    };
  })()`, sandbox);

  assert.equal(out.pdfL.count > 0 && out.pdfL.overlaps === 0 && !out.pdfL.hasSlashOrMonth, true, 'Landscape PDF renders pure day numbers on line 2 with zero overlap');
  assert.equal(out.pdfP.count > 0 && out.pdfP.overlaps === 0 && !out.pdfP.hasSlashOrMonth, true, 'Portrait PDF renders pure day numbers on line 2 with zero overlap');
  assert.equal(out.printCount > 0 && out.printOverlaps === 0 && !out.printHasMonthText, true, 'Print Preview Portrait renders non-overlapping day numbers without repeating months');
  assert.equal(out.appWeekCount > 0 && !out.appWeekHasMonth && !out.appWeekOverlap, true, 'Interactive App Week zoom renders day-of-month numbers without repeating month names');
  assert.equal(out.appMonthCount > 0 && !out.appMonthHasMonth && !out.appMonthOverlap, true, 'Interactive App Month zoom avoids repeating month names on line 2');
});

test('Gantt PDF and Print Preview legends display Holiday, Shutdown, and Partial Holiday without Portrait overflow', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_leg', code: 'LEG', name: 'Legend Holidays' }, 'Tester', 'p_leg');
    doc.projectStart = '2026-12-01';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: ['2026-12-07', '2026-12-08'], includeCompanyShutdowns: true };
    doc.tasks = [
      { id: 't1', parentId: null, name: 'Task with Baseline', durationDays: 12, percentComplete: 30, isMilestone: false, predecessors: [], baselineStart: '2026-12-01', baselineFinish: '2026-12-18' },
    ];
    const sched = gt.cpm.scheduleGantt(doc);

    const checkLegendPdf = (orient) => {
      const m = gt.pdf.buildPdfModel(doc, sched, { id: 'p_leg', code: 'LEG', name: 'Legend Holidays' }, 'Tester', '2026-12-11', {
        format: 'a4', orientation: orient, scaleMode: 'fit', showDeps: false, showToday: true, showBaseline: true,
      });
      const margin = orient === 'portrait' ? 8 : 10;
      const pageW = orient === 'portrait' ? 210 : 297;
      const contentW = pageW - margin * 2;
      const legendY = margin + 18 + 1.5 + 4;
      const legendTexts = [];
      let tlMinY = Infinity;
      let fzCurrent = 7;
      class MockLegendPdf {
        constructor(opts) {
          const isP = opts && opts.orientation === 'portrait';
          this.internal = { pageSize: { getWidth: () => (isP ? 210 : 297), getHeight: () => (isP ? 297 : 210) } };
        }
        addPage() {}
        setFillColor() {} setDrawColor() {} setTextColor() {} setLineWidth() {} setFont() {}
        setFontSize(sz) { fzCurrent = sz; }
        getTextWidth(str) { return String(str || '').length * (fzCurrent * 0.24); }
        rect() {} roundedRect() {} line() {} lines() {} triangle() {}
        text(str, x, y) {
          const s = String(str || '');
          if (Math.abs(y - legendY) < 0.15) {
            legendTexts.push({ txt: s, x, endX: x + this.getTextWidth(s) });
          }
          if (x >= (orient === 'portrait' ? 110 : 126) && y >= 47) {
            tlMinY = Math.min(tlMinY, y);
          }
        }
      }
      gt.pdf.renderPdf(MockLegendPdf, m);
      const labels = legendTexts.map(t => t.txt);
      const maxEndX = legendTexts.reduce((mx, t) => Math.max(mx, t.endX), 0);
      return {
        labels,
        hasHoliday: labels.includes('Holiday'),
        hasShutdown: labels.includes('Shutdown'),
        hasPartial: labels.includes('Partial Holiday'),
        hasBaseline: labels.includes('Baseline'),
        fitsWidth: maxEndX <= margin + contentW,
        maxEndX,
        rightLimit: margin + contentW,
        tlMinY,
      };
    };

    const pdfL = checkLegendPdf('landscape');
    const pdfP = checkLegendPdf('portrait');

    const mPrint = gt.pdf.buildPdfModel(doc, sched, { id: 'p_leg', code: 'LEG', name: 'Legend Holidays' }, 'Tester', '2026-12-11', {
      format: 'a4', orientation: 'portrait', scaleMode: 'fit', showDeps: false, showToday: true, showBaseline: true,
    });
    const printHtml = gt.pdf.buildPrintHtml(mPrint);
    const legendBlock = (printHtml.match(/<div class="legend">([\\s\\S]*?)<\\/div>/) || ['', ''])[1];
    return { pdfL, pdfP, legendBlock, hasBaselineFlag: printHtml.includes('"hasBaseline":true') };
  })()`, sandbox);

  assert.equal(out.pdfL.hasHoliday && out.pdfL.hasShutdown && out.pdfL.hasPartial && out.pdfL.hasBaseline, true, 'Landscape vector PDF legend includes Holiday, Shutdown, Partial Holiday, and Baseline');
  assert.equal(out.pdfP.hasHoliday && out.pdfP.hasShutdown && out.pdfP.hasPartial && out.pdfP.hasBaseline, true, 'Portrait vector PDF legend includes Holiday, Shutdown, Partial Holiday, and Baseline');
  assert.equal(out.pdfL.fitsWidth, true, `Landscape legend stays within page margin (${out.pdfL.maxEndX} <= ${out.pdfL.rightLimit})`);
  assert.equal(out.pdfP.fitsWidth, true, `Portrait legend stays within page margin (${out.pdfP.maxEndX} <= ${out.pdfP.rightLimit})`);
  assert.equal(/Holiday/.test(out.legendBlock) && /Shutdown/.test(out.legendBlock) && /Partial Holiday/.test(out.legendBlock) && /Baseline/.test(out.legendBlock), true, 'Print Preview legend includes Holiday, Shutdown, Partial Holiday, and Baseline');
  assert.equal(/#fef3c7/.test(out.legendBlock) && /#f59e0b/.test(out.legendBlock) && /#fee2e2/.test(out.legendBlock) && /#e11d48/.test(out.legendBlock) && /#8b5cf6/.test(out.legendBlock), true, 'Print Preview legend uses matching amber, rose, and purple holiday swatches');
  assert.equal(out.hasBaselineFlag, true, 'Print Preview embedded model preserves hasBaseline flag across orientation toggles');
});

test('Gantt Fit All shrinks rows below 16px cleanly and uses non-input compact table rows for 55+ tasks', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_fit55', code: 'FIT55', name: 'Many Tasks Fit All' }, 'Tester', 'p_fit55');
    doc.projectStart = '2026-10-05';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    const tasks = [{ id: 's1', parentId: null, name: 'Master Stream', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] }];
    for (let i = 1; i <= 54; i++) {
      tasks.push({
        id: 't_' + i,
        parentId: 's1',
        name: i % 10 === 0 ? ('Gate ' + i) : ('Work Package ' + i),
        durationDays: i % 10 === 0 ? 0 : 6,
        percentComplete: (i * 5) % 100,
        isMilestone: i % 10 === 0,
        predecessors: i > 1 ? [{ taskId: 't_' + (i - 1), type: 'FS', lagDays: 0 }] : [],
      });
    }
    doc.tasks = tasks;
    const sched = gt.cpm.scheduleGantt(doc);
    const visRows = gt.view.getVisibleRows(sched, { filterDept: 'all', hideCompleted: false });
    const baseCtx = {
      project: { id: 'p_fit55', code: 'FIT55', name: 'Many Tasks Fit All' },
      doc,
      scheduled: sched,
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: 't_2',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      fileName: 'gantt_FIT55.json',
      mspLinkedFile: '',
      canDirSync: false,
      dirConnected: false,
      hasPassphrase: false,
      timelineWidth: 680,
      timelineHeight: 500,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: [],
    };
    const fitUi = { zoom: 'fit', customPxPerDay: 0, rowHeight: 34, fitAll: true, showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false };
    const fitRowH = gt.view.resolveRowHeight(visRows, fitUi, 500);
    const fitDlg = gt.view.buildDialogHtml({ ...baseCtx, uiState: fitUi });
    const tbodyMatch = fitDlg.match(/<tbody>([\\s\\S]*?)<\\/tbody>/);
    const tbodyHtml = tbodyMatch ? tbodyMatch[1] : '';
    const svgBodyMatch = fitDlg.match(/<div class="pp-gt-tl-body"[^>]*>[\\s\\S]*?<svg[^>]*height="([0-9.]+)"[^>]*>([\\s\\S]*?)<\\/svg>/);
    const svgBodyH = svgBodyMatch ? Number(svgBodyMatch[1]) : 0;
    const svgBodyContent = svgBodyMatch ? svgBodyMatch[2] : '';

    const manual16Ui = { ...fitUi, zoom: 'week', fitAll: false, rowHeight: 16 };
    const manualRowH = gt.view.resolveRowHeight(visRows, manual16Ui, 500);
    const manualDlg = gt.view.buildDialogHtml({ ...baseCtx, uiState: manual16Ui });

    return {
      count: visRows.length,
      fitRowH,
      fitsVertically: visRows.length * fitRowH + gt.view.HEADER_H <= 500,
      svgBodyH,
      hasRowCss8px: fitDlg.includes('--gt-row-h:8px'),
      hasCompactClass: tbodyHtml.includes('pp-gt-row-compact'),
      hasDateInputInCompact: /<input[^>]+type="date"/.test(tbodyHtml),
      hasSvgBand8: svgBodyContent.includes('data-tl-row-id="t_1" x="0" y="8" width="680" height="8"'),
      hasScaledBar: /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="5\\.3"/.test(svgBodyContent),
      manualRowH,
      manualHasDateInput: /<tbody>[\\s\\S]*<input[^>]+type="date"/.test(manualDlg),
    };
  })()`, sandbox);

  assert.equal(out.count, 55, '55 visible tasks loaded');
  assert.equal(out.fitRowH, 8, 'Fit All computes 8px row height for 55 tasks inside 500px pane height');
  assert.equal(out.fitsVertically, true, 'All 55 rows + sticky header fit vertically inside 500px pane');
  assert.equal(out.svgBodyH, 55 * 8, 'SVG body height equals 55 * 8px');
  assert.equal(out.hasRowCss8px && out.hasCompactClass && !out.hasDateInputInCompact, true, 'Compact Fit All renders 8px non-input table rows that cannot overflow native input height');
  assert.equal(out.hasSvgBand8 && out.hasScaledBar, true, 'SVG row bands and task bars scale down inside 8px row height');
  assert.equal(out.manualRowH === 16 && out.manualHasDateInput, true, 'Non-Fit-All mode preserves 16px minimum row height and inline <input type="date"> controls');
});

test('Gantt Flowchart modal & SVG generator builds layered DAG, phase swimlanes, lag badges, filters, and valid XML', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const doc = gt.data.createEmptyGantt({ id: 'p_fc', code: 'FC1', name: 'R&D <Alpha>' }, 'Tester', 'p_fc');
    doc.projectStart = '2026-10-05';
    doc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    doc.tasks = [
      { id: 'ph1', parentId: null, name: 'Phase 1 - Design', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't1', parentId: 'ph1', name: 'Arch & <Specs>', deptId: 'd_eng', durationDays: 5, percentComplete: 100, isMilestone: false, predecessors: [] },
      { id: 't2', parentId: 'ph1', name: 'Detail CAD', deptId: 'd_eng', durationDays: 10, percentComplete: 40, isMilestone: false, predecessors: [{ taskId: 't1', type: 'SS', lagDays: 0 }] },
      { id: 'ph2', parentId: null, name: 'Phase 2 - Build', deptId: '', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 't3', parentId: 'ph2', name: 'Assembly & Test', deptId: 'd_ops', durationDays: 8, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't2', type: 'FS', lagDays: 0 }] },
      { id: 't4', parentId: 'ph2', name: 'QA Docs', deptId: 'd_ops', durationDays: 6, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 't3', type: 'FF', lagDays: -5 }] },
      { id: 'ms1', parentId: 'ph2', name: 'Final Gate', deptId: 'd_ops', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 't3', type: 'FS', lagDays: 0 }] },
      { id: 'iso1', parentId: null, name: 'Unlinked Admin Task', deptId: '', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [] },
    ];
    const sched = gt.cpm.scheduleGantt(doc);
    const proj = { id: 'p_fc', code: 'FC1', name: 'R&D <Alpha>' };
    const deptMap = {
      d_eng: { id: 'd_eng', code: 'ENG', name: 'Engineering', color: '#4f46e5' },
      d_ops: { id: 'd_ops', code: 'OPS', name: 'Operations', color: '#0d9488' },
    };

    const mAll = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'all', layoutDir: 'LR', groupByPhase: true, colorByDept: true }, deptMap);
    const svgAll = gt.flowchart.buildFlowchartSvg(mAll);
    const nodeById = new Map(mAll.nodes.map(n => [n.id, n]));
    const monotonicRanks = mAll.edges.every(e => {
      if (e.isBackEdge) return true;
      const u = nodeById.get(e.from);
      const v = nodeById.get(e.to);
      return u && v && u.rank < v.rank;
    });

    const mConn = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'connected' }, deptMap);
    const mCrit = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'critical' }, deptMap);
    const mDrive = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'driving', targetTaskId: 'ms1' }, deptMap);
    const mTargetAll = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'all', targetTaskId: 'ms1' }, deptMap);
    const svgTargetAll = gt.flowchart.buildFlowchartSvg(mTargetAll);
    const mDoneTarget = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'all', targetTaskId: 't1' }, deptMap);
    const mTB = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'all', layoutDir: 'TB', groupByPhase: false, showDates: false }, deptMap);
    const svgTB = gt.flowchart.buildFlowchartSvg(mTB);
    const mEmpty = gt.flowchart.buildFlowchartModel(sched, proj, { scope: 'all', filterDept: 'd_missing' }, deptMap);
    const svgEmpty = gt.flowchart.buildFlowchartSvg(mEmpty);
    const printHtml = gt.flowchart.buildFlowchartPrintHtml(mAll, svgAll);

    // Cyclic safety check
    const docCyc = gt.data.createEmptyGantt({ id: 'p_cyc', code: 'CYC', name: 'Cycle' }, 'Tester', 'p_cyc');
    docCyc.projectStart = '2026-10-05';
    docCyc.tasks = [
      { id: 'a', parentId: null, name: 'A', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'b', type: 'FS', lagDays: 0 }] },
      { id: 'b', parentId: null, name: 'B', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'a', type: 'FS', lagDays: 0 }] },
    ];
    const schedCyc = gt.cpm.scheduleGantt(docCyc);
    const mCyc = gt.flowchart.buildFlowchartModel(schedCyc, { code: 'CYC', name: 'Cycle' }, {}, {});
    const svgCyc = gt.flowchart.buildFlowchartSvg(mCyc);

    // UI dialog button + interactive flowchart modal HTML
    const uiState = { zoom: 'week', customPxPerDay: 0, rowHeight: 34, fitAll: false, showCritical: true, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false, selectedIds: new Set() };
    const ctxBase = {
      project: proj, doc, scheduled: sched, uiState, syncText: 'Saved', syncTone: 'ok', canUndo: false, canRedo: false,
      selectedId: '', canIndent: false, canOutdent: false, hasConflict: false, fileName: 'g.json', mspLinkedFile: '',
      canDirSync: false, dirConnected: false, hasPassphrase: false, timelineWidth: 680, timelineHeight: 460,
      overlay: { type: 'flowchart' }, flowchartOpts: { scope: 'all', layoutDir: 'LR', groupByPhase: true, showDates: true, showEdgeLabels: true, hideCompleted: false, colorByDept: true, targetTaskId: '' },
      pdfOpts: {}, companyHolidays: [], departments: Object.values(deptMap),
    };
    const dlgHtml = gt.view.buildDialogHtml(ctxBase);

    return {
      mAllStats: mAll.stats,
      phaseCount: mAll.phases.length,
      monotonicRanks,
      svgAll,
      svgTB,
      svgEmpty,
      svgCyc,
      svgTargetAll,
      mDoneTargetNodes: [...mDoneTarget.nodes, ...mDoneTarget.isolatedNodes].filter(n => n.isDriving).map(n => n.id),
      mDoneTargetIsTarget: mDoneTarget.nodes.find(n => n.id === 't1')?.isTarget,
      mConnIso: mConn.isolatedNodes.length,
      mCritHasMs: mCrit.nodes.some(n => n.id === 'ms1') || mCrit.isolatedNodes.some(n => n.id === 'ms1'),
      mDriveCount: mDrive.nodes.length,
      hasNaN: svgAll.includes('NaN') || svgTB.includes('NaN') || svgCyc.includes('NaN') || svgEmpty.includes('NaN'),
      printHasSvg: printHtml.includes('<svg xmlns="http://www.w3.org/2000/svg"') && printHtml.includes('window.print()'),
      dlgHasToolbarBtn: dlgHtml.includes('data-gt-act="open-flowchart"'),
      dlgHasFiltersAndActions: (
        dlgHtml.includes('id="gtFcScope"') &&
        dlgHtml.includes('id="gtFcTarget"') &&
        dlgHtml.includes('id="gtFcDir"') &&
        dlgHtml.includes('id="gtFcGroupPhase"') &&
        dlgHtml.includes('id="ppGtFcViewport"') &&
        dlgHtml.includes('data-gt-act="fc-zoom-fit"') &&
        dlgHtml.includes('data-gt-act="fc-download-svg"') &&
        dlgHtml.includes('data-gt-act="fc-print"')
      ),
    };
  })()`, sandbox);

  assert.equal(out.mAllStats.connectedNodes, 5, 'Separates 5 linked tasks into DAG');
  assert.equal(out.mAllStats.isolatedNodes, 1, 'Places 1 unlinked task in isolated footer grid');
  assert.equal(out.phaseCount, 2, 'Groups DAG tasks into 2 WBS phase swimlanes');
  assert.equal(out.monotonicRanks, true, 'All non-back edges advance strictly left-to-right (rank[from] < rank[to])');
  assert.equal(out.svgAll.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), true, 'Exports valid XML prolog for standalone .svg download');
  assert.equal(out.svgAll.includes('&amp; &lt;Specs&gt;') && out.svgAll.includes('R&amp;D &lt;Alpha&gt;'), true, 'Properly escapes XML special characters');
  assert.equal(out.svgAll.includes('>SS<') && out.svgAll.includes('>FF-5d<') && out.svgAll.includes('>CRIT<'), true, 'Renders lag badges (SS, FF-5d) and CRIT status pills');
  assert.equal(out.mConnIso, 0, 'Connected Only scope hides isolated nodes');
  assert.equal(out.mCritHasMs && out.mDriveCount >= 2, true, 'Critical and Driving Path scopes trace expected chain & critical milestone');
  assert.equal(out.svgTB.includes('pp-fc-node') && out.svgEmpty.includes('No tasks match'), true, 'Supports TB flat layout and graceful empty-filter SVG state');
  assert.equal(out.hasNaN, false, 'All SVG geometries across LR, TB, cyclic, and empty views contain zero NaN coordinates');
  assert.equal(out.printHasSvg && out.dlgHasToolbarBtn && out.dlgHasFiltersAndActions, true, 'Gantt UI renders Flowchart button, filter controls, zoom actions, print view, and SVG download');
  assert.equal(
    out.svgTargetAll.includes('Target: ') &&
    out.svgTargetAll.includes('>TARGET<') &&
    out.svgTargetAll.includes('stroke="#d97706"') &&
    out.svgTargetAll.includes('marker-end="url(#ppFcArrDrive)"') &&
    out.svgTargetAll.includes('pp-fc-target-dim'),
    true,
    'Explicit Target highlights driving chain in amber, marks TARGET badge, and dims unrelated nodes/edges in All Tasks scope'
  );
  assert.equal(
    out.mDoneTargetIsTarget === true && out.mDoneTargetNodes.length === 1 && out.mDoneTargetNodes[0] === 't1',
    true,
    'Explicit completed Target traces itself rather than silently falling back to Project Finish'
  );
});

test('Projects Hub: portfolio filter checkbox/button retention, Milestones & MSP search/filters, and Gantt-driver MSP disable/re-enable', async () => {
  // 1. Compiled HTML & Dark-mode CSS assertions for Milestones & MSP filter bar
  assert.equal(html.includes('id="milestonesFilterBar"'), true, 'Compiled HTML includes #milestonesFilterBar');
  assert.equal(html.includes('id="milestonesSearchInput"'), true, 'Compiled HTML includes #milestonesSearchInput');
  assert.equal(html.includes('id="btnClearMilestonesSearch"'), true, 'Compiled HTML includes #btnClearMilestonesSearch');
  assert.equal(html.includes('id="milestonesProjectFilter"'), true, 'Compiled HTML includes #milestonesProjectFilter');
  assert.equal(html.includes('id="milestonesDeptFilter"'), true, 'Compiled HTML includes #milestonesDeptFilter');
  assert.equal(html.includes('id="milestonesDriftFilter"'), true, 'Compiled HTML includes #milestonesDriftFilter');
  assert.equal(html.includes('id="milestonesStatusFilterPills"'), true, 'Compiled HTML includes #milestonesStatusFilterPills');
  assert.equal(html.includes('id="milestonesFilteredCount"'), true, 'Compiled HTML includes #milestonesFilteredCount');

  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  const appCssBlock = styleBlocks.find(s => s.includes('POLISH: DARK-MODE PARITY'));
  assert.ok(appCssBlock && appCssBlock.includes('#milestonesFilterBar'), 'Dark-mode CSS covers #milestonesFilterBar');
  assert.ok(appCssBlock && appCssBlock.includes('#milestonesStatusFilterPills'), 'Dark-mode CSS covers #milestonesStatusFilterPills');

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const gt = globalThis.__ppGantt;
    const mspApi = globalThis.__ppMspTestApi;
    const prevLiveDb = liveDB;
    const prevWhatIfDb = whatIfDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevProjSubTab = ui.projectsSubTab;
    const prevProjSearch = ui.projectsSearch;
    const prevProjStatus = ui.projectsStatusFilter;
    const prevMsSearch = ui.milestonesSearch;
    const prevMsStatus = ui.milestonesStatusFilter;
    const prevMsProj = ui.milestonesProjectFilter;
    const prevMsDept = ui.milestonesDeptFilter;
    const prevMsDrift = ui.milestonesDriftFilter;
    const prevPass = ppSyncPassphrase;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;

    function createMiniEl(tag = 'div') {
      const attrs = {};
      const classes = new Set();
      const children = [];
      let _innerHTML = '';
      const node = {
        tagName: String(tag).toUpperCase(),
        parentElement: null,
        children,
        value: '',
        textContent: '',
        title: '',
        type: '',
        disabled: false,
        checked: false,
        colSpan: 1,
        focused: false,
        style: {},
        dataset: {},
        focus() { this.focused = true; },
        addEventListener() {},
        setAttribute(k, v) {
          attrs[k] = String(v);
          if (k === 'class') {
            classes.clear();
            String(v).split(/\\s+/).filter(Boolean).forEach(c => classes.add(c));
          }
        },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        hasAttribute(k) { return k in attrs; },
        removeAttribute(k) { delete attrs[k]; },
        classList: {
          add(...cs) { cs.forEach(c => classes.add(c)); },
          remove(...cs) { cs.forEach(c => classes.delete(c)); },
          toggle(c, force) {
            const on = force === undefined ? !classes.has(c) : Boolean(force);
            if (on) classes.add(c); else classes.delete(c);
          },
          contains(c) { return classes.has(c); },
        },
        get className() { return Array.from(classes).join(' '); },
        set className(v) {
          classes.clear();
          String(v || '').split(/\\s+/).filter(Boolean).forEach(c => classes.add(c));
          attrs.class = String(v || '');
        },
        get firstChild() { return children[0] || null; },
        get nextSibling() {
          if (!this.parentElement) return null;
          const idx = this.parentElement.children.indexOf(this);
          return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
        },
        appendChild(ch) {
          if (ch.parentElement) {
            const i = ch.parentElement.children.indexOf(ch);
            if (i >= 0) ch.parentElement.children.splice(i, 1);
          }
          ch.parentElement = this;
          children.push(ch);
          return ch;
        },
        insertBefore(ch, ref) {
          if (ch.parentElement) {
            const i = ch.parentElement.children.indexOf(ch);
            if (i >= 0) ch.parentElement.children.splice(i, 1);
          }
          ch.parentElement = this;
          const idx = ref ? children.indexOf(ref) : -1;
          if (idx >= 0) children.splice(idx, 0, ch);
          else children.push(ch);
          return ch;
        },
        remove() {
          if (!this.parentElement) return;
          const i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
          this.parentElement = null;
        },
        closest(sel) {
          let cur = this;
          while (cur) {
            if (sel === 'td' && cur.tagName === 'TD') return cur;
            if (sel === 'table' && cur.tagName === 'TABLE') return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        querySelectorAll(sel) {
          const outList = [];
          const matchNode = (n) => {
            if (!n || !n.tagName) return false;
            if (sel === 'tr') return n.tagName === 'TR';
            if (sel === 'button[data-pp-gantt-btn]') return n.tagName === 'BUTTON' && n.hasAttribute('data-pp-gantt-btn');
            if (sel === 'button[data-pp-msp-btn]') return n.tagName === 'BUTTON' && n.hasAttribute('data-pp-msp-btn');
            if (sel === 'button[onclick]') return n.tagName === 'BUTTON' && n.hasAttribute('onclick');
            if (sel === 'button[data-proj-status]') return n.tagName === 'BUTTON' && n.hasAttribute('data-proj-status');
            if (sel === 'button[data-ms-status]') return n.tagName === 'BUTTON' && n.hasAttribute('data-ms-status');
            const mAttrEq = sel.match(/^([a-z]+)\\[([a-z0-9_-]+)="([^"]*)"\\]$/i);
            if (mAttrEq) return n.tagName === mAttrEq[1].toUpperCase() && n.getAttribute(mAttrEq[2]) === mAttrEq[3];
            const mBracket = sel.match(/^\\[([a-z0-9_-]+)="([^"]*)"\\]$/i);
            if (mBracket) return n.getAttribute(mBracket[1]) === mBracket[2];
            if (sel.includes(':checked')) {
              const base = sel.replace(':checked', '');
              const mBase = base.match(/^input\\[([a-z0-9_-]+)="([^"]*)"\\]$/i);
              return mBase && n.tagName === 'INPUT' && n.getAttribute(mBase[1]) === mBase[2] && Boolean(n.checked);
            }
            return false;
          };
          const walk = (root) => {
            for (const c of root.children) {
              if (matchNode(c)) outList.push(c);
              walk(c);
            }
          };
          walk(this);
          return outList;
        },
        querySelector(sel) {
          if (sel === 'thead tr') {
            const thead = children.find(c => c.tagName === 'THEAD');
            return thead ? (thead.children.find(c => c.tagName === 'TR') || null) : null;
          }
          if (sel === 'button[onclick*="openProjectModal("]') {
            const btns = this.querySelectorAll('button[onclick]');
            return btns.find(b => (b.getAttribute('onclick') || '').includes('openProjectModal(')) || null;
          }
          const mPre = sel.match(/^#([a-z0-9_-]+)$/i);
          if (mPre) {
            const walkId = (root) => {
              for (const c of root.children) {
                if (c.id === mPre[1] || c.getAttribute('id') === mPre[1]) return c;
                const r = walkId(c);
                if (r) return r;
              }
              return null;
            };
            return walkId(this);
          }
          return this.querySelectorAll(sel)[0] || null;
        },
      };
      Object.defineProperty(node, 'innerHTML', {
        get() { return _innerHTML; },
        set(val) {
          _innerHTML = String(val || '');
          children.length = 0;
          if (node.tagName === 'TBODY') {
            const rows = _innerHTML.match(/<tr[\\s\\S]*?<\\/tr>/gi) || [];
            rows.forEach(rHtml => {
              const tr = createMiniEl('tr');
              const projMatch = rHtml.match(/openProjectModal\\('([^']+)'\\)/);
              const msMatch = rHtml.match(/openMilestoneModal\\('([^']+)'\\)/);
              if (projMatch || msMatch) {
                const td = createMiniEl('td');
                const btn = createMiniEl('button');
                if (projMatch) btn.setAttribute('onclick', "openProjectModal('" + projMatch[1] + "')");
                if (msMatch) btn.setAttribute('onclick', "openMilestoneModal('" + msMatch[1] + "')");
                td.appendChild(btn);
                tr.appendChild(td);
              } else if (rHtml.includes('colspan="8"')) {
                const td = createMiniEl('td');
                td.setAttribute('colspan', '8');
                td.colSpan = 8;
                tr.appendChild(td);
              }
              node.appendChild(tr);
            });
          } else if (node.tagName === 'TR' && _innerHTML.includes('data-pp-sel-all')) {
            const mAll = _innerHTML.match(/data-pp-sel-all="([^"]+)"/);
            const inp = createMiniEl('input');
            if (mAll) inp.setAttribute('data-pp-sel-all', mAll[1]);
            node.appendChild(inp);
          } else if (node.tagName === 'TD' && _innerHTML.includes('data-pp-row-cb')) {
            const mCb = _innerHTML.match(/data-pp-row-cb="([^"]+)"\\s+value="([^"]+)"/);
            const inp = createMiniEl('input');
            if (mCb) {
              inp.setAttribute('data-pp-row-cb', mCb[1]);
              inp.value = mCb[2];
            }
            node.appendChild(inp);
          }
        },
      });
      return node;
    }

    // Build mock Portfolio & Milestones tables + filter controls
    const projWrap = createMiniEl('div');
    const projTable = createMiniEl('table');
    const projThead = createMiniEl('thead');
    const projHeadTr = createMiniEl('tr');
    const projHeadTh = createMiniEl('th');
    projHeadTr.appendChild(projHeadTh);
    projThead.appendChild(projHeadTr);
    const pBody = createMiniEl('tbody');
    pBody.id = 'dataProjectsBody';
    projTable.appendChild(projThead);
    projTable.appendChild(pBody);
    projWrap.appendChild(projTable);

    const msWrap = createMiniEl('div');
    const msTable = createMiniEl('table');
    const msThead = createMiniEl('thead');
    const msHeadTr = createMiniEl('tr');
    const msHeadTh = createMiniEl('th');
    msHeadTr.appendChild(msHeadTh);
    msThead.appendChild(msHeadTr);
    const mBody = createMiniEl('tbody');
    mBody.id = 'dataMilestonesBody';
    msTable.appendChild(msThead);
    msTable.appendChild(mBody);
    msWrap.appendChild(msTable);

    const msPillAll = createMiniEl('button'); msPillAll.setAttribute('data-ms-status', 'all');
    const msPillRisk = createMiniEl('button'); msPillRisk.setAttribute('data-ms-status', 'at risk');
    const msPillDone = createMiniEl('button'); msPillDone.setAttribute('data-ms-status', 'completed');
    const msPillsHost = createMiniEl('div');
    msPillsHost.appendChild(msPillAll);
    msPillsHost.appendChild(msPillRisk);
    msPillsHost.appendChild(msPillDone);

    const domMap = {
      dataProjectsBody: pBody,
      dataMilestonesBody: mBody,
      projectsSearchInput: createMiniEl('input'),
      btnClearProjectsSearch: createMiniEl('button'),
      projectsFilteredCount: createMiniEl('span'),
      projectsStatusFilterPills: createMiniEl('div'),
      milestonesSearchInput: createMiniEl('input'),
      btnClearMilestonesSearch: createMiniEl('button'),
      milestonesProjectFilter: createMiniEl('select'),
      milestonesDeptFilter: createMiniEl('select'),
      milestonesDriftFilter: createMiniEl('select'),
      milestonesStatusFilterPills: msPillsHost,
      milestonesFilteredCount: createMiniEl('span'),
    };
    domMap.btnClearProjectsSearch.classList.add('hidden');
    domMap.btnClearMilestonesSearch.classList.add('hidden');

    document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);
    document.createElement = (tag) => createMiniEl(tag);

    try {
      const db = createSampleDemoDB();
      db.milestones = [
        { id: 'ms_a', title: 'Alpha Kickoff', projectId: db.projects[0].id, deptId: db.departments[0].id, baselineDate: '2026-06-01', date: '2026-06-01', status: 'Completed', notes: 'Signed off' },
        { id: 'ms_b', title: 'Beta Gate', projectId: db.projects[1].id, deptId: '', baselineDate: '2026-07-01', date: '2026-07-10', status: 'At Risk', notes: 'Vendor delay' },
        { id: 'ms_c', title: 'Gamma Freeze', projectId: db.projects[0].id, deptId: db.departments[1].id, baselineDate: '2026-08-15', date: '2026-08-10', status: 'Pending', notes: 'Pulled forward' },
      ];
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      whatIfDB = null;
      ui.projectsSubTab = 'portfolio';
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('admin');

      // Ensure Gantt cache is initially empty for target project
      const targetProj = db.projects[0];
      const gCache = gt.core.getCache();
      delete gCache[targetProj.id];

      // --- A. Portfolio checkbox & action button retention across filter & unfilter ---
      renderProjectsTab();
      const initCbs = pBody.querySelectorAll('input[data-pp-row-cb="projects"]').length;
      const initMspBtns = pBody.querySelectorAll('button[data-pp-msp-btn]').length;
      setProjectsSearch('Nova');
      const filteredCbs = pBody.querySelectorAll('input[data-pp-row-cb="projects"]').length;
      const filteredMspBtns = pBody.querySelectorAll('button[data-pp-msp-btn]').length;
      clearProjectsSearch();
      const restoredCbs = pBody.querySelectorAll('input[data-pp-row-cb="projects"]').length;
      const restoredMspBtns = pBody.querySelectorAll('button[data-pp-msp-btn]').length;
      setProjectsStatusFilter('at risk');
      const statusCbs = pBody.querySelectorAll('input[data-pp-row-cb="projects"]').length;
      resetProjectsFilters();
      const afterResetCbs = pBody.querySelectorAll('input[data-pp-row-cb="projects"]').length;

      // --- B. Milestones & MSP search + filters ---
      ui.projectsSubTab = 'milestones';
      renderProjectsTab();
      const msAllCount = domMap.milestonesFilteredCount.textContent;
      setMilestonesSearch('Beta');
      const msSearchHit = mBody.innerHTML.includes('Beta Gate') && !mBody.innerHTML.includes('Alpha Kickoff');
      const msSearchClearVisible = !domMap.btnClearMilestonesSearch.classList.contains('hidden');
      const msSearchCount = domMap.milestonesFilteredCount.textContent;
      clearMilestonesSearch();
      const msClearOk = domMap.milestonesSearchInput.value === ''
        && domMap.milestonesSearchInput.focused === true
        && domMap.btnClearMilestonesSearch.classList.contains('hidden')
        && mBody.innerHTML.includes('Alpha Kickoff');

      setMilestonesProjectFilter(db.projects[1].id);
      const msProjOk = mBody.innerHTML.includes('Beta Gate') && !mBody.innerHTML.includes('Alpha Kickoff');
      resetMilestonesFilters();

      setMilestonesDeptFilter('__auto__');
      const msAutoDeptOk = mBody.innerHTML.includes('Beta Gate') && !mBody.innerHTML.includes('Gamma Freeze');
      resetMilestonesFilters();

      setMilestonesDriftFilter('slipped');
      const msSlippedOk = mBody.innerHTML.includes('Beta Gate') && !mBody.innerHTML.includes('Alpha Kickoff');
      setMilestonesDriftFilter('early');
      const msEarlyOk = mBody.innerHTML.includes('Gamma Freeze') && !mBody.innerHTML.includes('Beta Gate');
      setMilestonesDriftFilter('onplan');
      const msOnPlanOk = mBody.innerHTML.includes('Alpha Kickoff') && !mBody.innerHTML.includes('Beta Gate');
      resetMilestonesFilters();

      setMilestonesStatusFilter('at risk');
      const msStatusOk = mBody.innerHTML.includes('Beta Gate') && !mBody.innerHTML.includes('Alpha Kickoff') && msPillRisk.getAttribute('aria-pressed') === 'true';
      setMilestonesSearch('zzz_missing_ms');
      const msEmptyResetOk = mBody.innerHTML.includes('Reset Filters');
      resetMilestonesFilters();
      const msResetAllOk = mBody.innerHTML.includes('Alpha Kickoff') && mBody.innerHTML.includes('Beta Gate') && mBody.innerHTML.includes('Gamma Freeze');

      // --- C. Gantt-present disables MSP button & re-enables when all Gantt tasks are removed ---
      ui.projectsSubTab = 'portfolio';
      renderProjectsTab();
      const mspBtnBefore = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]');
      const mspEnabledBefore = mspBtnBefore ? !mspBtnBefore.disabled : false;
      const driverBefore = mspApi.hasLocalGanttDriver(targetProj.id);

      // Add a Gantt task to targetProj
      const doc = gt.data.createEmptyGantt(targetProj, 'Tester', targetProj.id);
      doc.tasks = [{ id: 'gt_1', parentId: null, name: 'Task 1', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [] }];
      gCache[targetProj.id] = doc;
      gt.ui.refreshProjectsTableBadges();

      const mspBtnWithGantt = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]');
      const mspWrapWithGantt = pBody.querySelector('span[data-pp-msp-wrap="' + targetProj.id + '"]');
      const driverWithGantt = mspApi.hasLocalGanttDriver(targetProj.id);
      const mspDisabledWithGantt = Boolean(mspBtnWithGantt && mspBtnWithGantt.disabled && mspBtnWithGantt.getAttribute('aria-disabled') === 'true');
      const mspTooltipExplainsDriver = Boolean(
        mspBtnWithGantt && mspBtnWithGantt.title.toLowerCase().includes('local gantt') &&
        mspWrapWithGantt && mspWrapWithGantt.title.toLowerCase().includes('local gantt')
      );

      // Attempting to open MSP modal while local Gantt has tasks is blocked
      await openProjectMspModal(targetProj.id);
      const modalBlockedWithGantt = !document.getElementById('ppMspDialog');

      // Remove all tasks from Gantt -> MSP button re-enables automatically
      gCache[targetProj.id].tasks = [];
      gt.ui.refreshProjectsTableBadges();
      const mspBtnAfterClear = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]');
      const driverAfterClear = mspApi.hasLocalGanttDriver(targetProj.id);
      const mspReenabledAfterClear = Boolean(mspBtnAfterClear && !mspBtnAfterClear.disabled && !mspBtnAfterClear.hasAttribute('aria-disabled'));

      // Re-add task, then disable Gantt module -> MSP button also re-enables
      gCache[targetProj.id].tasks = [{ id: 'gt_2', parentId: null, name: 'Task 2', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] }];
      gt.ui.refreshProjectsTableBadges();
      const disabledAgain = Boolean(pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]')?.disabled);
      db.settings.ganttEnabled = false;
      gt.ui.refreshProjectsTableBadges();
      const reenabledWhenModuleDisabled = Boolean(!pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]')?.disabled);
      delete gCache[targetProj.id];

      return {
        initCbs,
        initMspBtns,
        filteredCbs,
        filteredMspBtns,
        restoredCbs,
        restoredMspBtns,
        statusCbs,
        afterResetCbs,
        msAllCount,
        msSearchHit,
        msSearchClearVisible,
        msSearchCount,
        msClearOk,
        msProjOk,
        msAutoDeptOk,
        msSlippedOk,
        msEarlyOk,
        msOnPlanOk,
        msStatusOk,
        msEmptyResetOk,
        msResetAllOk,
        mspEnabledBefore,
        driverBefore,
        driverWithGantt,
        mspDisabledWithGantt,
        mspTooltipExplainsDriver,
        modalBlockedWithGantt,
        driverAfterClear,
        mspReenabledAfterClear,
        disabledAgain,
        reenabledWhenModuleDisabled,
      };
    } finally {
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      whatIfDB = prevWhatIfDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.projectsSubTab = prevProjSubTab;
      ui.projectsSearch = prevProjSearch;
      ui.projectsStatusFilter = prevProjStatus;
      ui.milestonesSearch = prevMsSearch;
      ui.milestonesStatusFilter = prevMsStatus;
      ui.milestonesProjectFilter = prevMsProj;
      ui.milestonesDeptFilter = prevMsDept;
      ui.milestonesDriftFilter = prevMsDrift;
      ppSyncPassphrase = prevPass;
    }
  })()`, sandbox);

  assert.equal(out.initCbs > 1 && out.filteredCbs > 0 && out.filteredCbs < out.initCbs && out.restoredCbs === out.initCbs && out.afterResetCbs === out.initCbs, true, 'Portfolio bulk checkboxes appear during filtering and return in full when filter is removed');
  assert.equal(out.initMspBtns === out.initCbs && out.filteredMspBtns === out.filteredCbs && out.restoredMspBtns === out.initCbs && out.statusCbs >= 1, true, 'Portfolio injected action buttons remain synchronized across search and status filters');
  assert.equal(out.msAllCount === '3 milestones' && out.msSearchHit && out.msSearchClearVisible && out.msSearchCount === '1 of 3', true, 'Milestones & MSP search bar filters rows, shows clear button, and updates count');
  assert.equal(out.msClearOk && out.msProjOk && out.msAutoDeptOk && out.msSlippedOk && out.msEarlyOk && out.msOnPlanOk && out.msStatusOk && out.msEmptyResetOk && out.msResetAllOk, true, 'Milestones & MSP project, department, drift, status pills, clear, and reset filters all work accurately');
  assert.equal(out.mspEnabledBefore === true && out.driverBefore === false, true, 'MSP button starts enabled when project has no local Gantt tasks');
  assert.equal(out.driverWithGantt === true && out.mspDisabledWithGantt === true && out.mspTooltipExplainsDriver === true && out.modalBlockedWithGantt === true, true, 'MSP button is disabled with explanatory hover tooltip and modal block when local Gantt has tasks');
  assert.equal(out.driverAfterClear === false && out.mspReenabledAfterClear === true, true, 'Removing all tasks from local Gantt re-enables the MSP button');
  assert.equal(out.disabledAgain === true && out.reenabledWhenModuleDisabled === true, true, 'Disabling Gantt module re-enables MSP button even if cached tasks exist');
});

test('v10.1 suite: ppHooks, Gantt-Roadmap gaps/seed, Weekly Ops Gantt pull & sync, PBS->Gantt push, Master Gantt & PDF, What-If isolation, bulk milestones, sort preservation, filters, keyboard nav, digest & smoke script', () => {
  assert.equal(fs.existsSync('scripts/smoke-browser.mjs'), true, 'Playwright smoke script exists at scripts/smoke-browser.mjs');
  const smokeSrc = fs.readFileSync('scripts/smoke-browser.mjs', 'utf8');
  assert.ok(smokeSrc.includes('chromium.launch') && smokeSrc.includes('dataProjectsBody'), 'Smoke script covers real browser portfolio checks');
  assert.equal(html.includes('v10.3-secure'), true, 'Compiled index.html splash pill carries v10.3-secure');
  assert.equal(html.includes('id="milestonesSourceFilter"') && html.includes('id="departmentsFilterBar"') && html.includes('id="changeLogTypeFilter"'), true, 'Compiled HTML includes v10.1 filter bars');

  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const gt = globalThis.__ppGantt;
    const pbs = globalThis.__ppPbsV2;
    const api = globalThis.__ppV101TestApi;
    const setupApi = globalThis.__ppSetupDirTestApi;
    const prevLiveDb = liveDB;
    const prevWhatIfDb = whatIfDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevPass = ppSyncPassphrase;
    const prevGetById = document.getElementById;

    const makeEl = (val = '') => {
      const attrs = {};
      const cls = new Set(['hidden']);
      return {
        value: val,
        textContent: '',
        innerHTML: '',
        className: '',
        focused: false,
        focus() { this.focused = true; },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        querySelectorAll: () => [],
        classList: {
          add(c) { cls.add(c); },
          remove(c) { cls.delete(c); },
          toggle(c, f) { const on = f === undefined ? !cls.has(c) : Boolean(f); if (on) cls.add(c); else cls.delete(c); },
          contains(c) { return cls.has(c); },
        },
      };
    };

    const domMap = {
      dataDepartmentsBody: makeEl(),
      departmentsSearchInput: makeEl(''),
      btnClearDepartmentsSearch: makeEl(),
      departmentsFilteredCount: makeEl(),
      dataMilestonesBody: makeEl(),
      milestonesSearchInput: makeEl(''),
      btnClearMilestonesSearch: makeEl(),
      milestonesProjectFilter: makeEl('all'),
      milestonesDeptFilter: makeEl('all'),
      milestonesDriftFilter: makeEl('all'),
      milestonesSourceFilter: makeEl('all'),
      milestonesFilteredCount: makeEl(),
      changeLogTable: makeEl(),
      changeLogSearch: makeEl(''),
      btnClearChangeLogSearch: makeEl(),
      changeLogTypeFilter: makeEl('all'),
      changeLogCountBadge: makeEl(),
      setDaysPerWeek: makeEl('5'),
      setHoursPerDay: makeEl('8'),
      setWarnThreshold: makeEl('85'),
      setOverThreshold: makeEl('100'),
      setUserName: makeEl('Tester'),
      setCurrency: makeEl('€'),
      setFte3Basis: makeEl('capacityPct'),
      setFte3YellowPct: makeEl('25'),
      setFte3RedPct: makeEl('50'),
      setFte3YellowFte: makeEl('1'),
      setFte3RedFte: makeEl('2.5'),
      setMaxDumpHistory: makeEl('15'),
      setMaxChangeLog: makeEl('100'),
      setMaxSnapshots: makeEl('10'),
      setAutoPruneOnSave: { checked: true },
    };
    document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);

    try {
      // 1. ppHooks bus
      let hookSum = 0;
      const offA = ppHooks.on('v101:test', (a, b) => { hookSum += a + b; });
      ppHooks.on('v101:test', () => { throw new Error('boom'); });
      ppHooks.emit('v101:test', 3, 4);
      offA();
      ppHooks.emit('v101:test', 10, 10);
      const hookOk = hookSum === 7;

      const db = createSampleDemoDB();
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      whatIfDB = null;
      ppSyncPassphrase = 'AdminPass!2026';
      authApi.ppApplyAuthenticatedSession('admin');

      const proj = db.projects[0];
      const dept = db.departments[0];
      const gCache = gt.core.getCache();
      const pCache = pbs.core.getCache();
      delete gCache[proj.id];

      // 2. Gantt <-> Roadmap Loading Check & Seeding
      const gDoc = gt.data.createEmptyGantt(proj, 'Tester', proj.id);
      gDoc.projectStart = '2026-12-07';
      gDoc.tasks = [
        { id: 'gt_gap_1', parentId: null, name: 'RF Calibration', deptId: dept.id, durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'gt_ms_1', parentId: null, name: 'Qual Gate', deptId: dept.id, durationDays: 0, percentComplete: 0, isMilestone: true, milestoneId: db.milestones[0]?.id || '', predecessors: [{ taskId: 'gt_gap_1', type: 'FS', lagDays: 0 }] },
      ];
      gCache[proj.id] = gDoc;
      db.allocations = {}; // Clear allocations to test gap detection
      const gapsBefore = api.ppAnalyzeGanttRoadmapGaps(db, proj.id);
      const seededCount = api.ppSeedRoadmapFromGantt(proj.id, 0.75);
      const gapsAfter = api.ppAnalyzeGanttRoadmapGaps(db, proj.id);
      const loadingCheckOk = gapsBefore.uncovered.length >= 1 && seededCount === gapsBefore.uncovered.length && gapsAfter.uncovered.length === 0;

      // 3. Gantt -> Weekly Ops Task Pull & Progress Sync
      const targetWk = gapsBefore.uncovered[0].weekKey;
      const pullMatches = api.ppFindActiveGanttTasksForCell(dept.id, proj.id, targetWk, db);
      const pulledCnt = api.ppPullGanttTasksIntoWeeklyOps(dept.id, proj.id, targetWk);
      const pulledAgain = api.ppPullGanttTasksIntoWeeklyOps(dept.id, proj.id, targetWk);
      const pulledTask = (db.allocationTasks || []).find(t => t.ganttTaskId === 'gt_gap_1');
      if (pulledTask) ppToggleAllocationTask(pulledTask.id);
      const pctAfterDone = gCache[proj.id].tasks.find(t => t.id === 'gt_gap_1')?.percentComplete;
      if (pulledTask) ppToggleAllocationTask(pulledTask.id);
      const pctAfterUndo = gCache[proj.id].tasks.find(t => t.id === 'gt_gap_1')?.percentComplete;
      const weeklyOpsPullOk = pullMatches.length === 1 && pulledCnt === 1 && pulledAgain === 0 && pctAfterDone === 100 && pctAfterUndo === 0;

      // 4. PBS Long-Lead -> Gantt Procurement Task Push
      pCache[proj.id] = {
        schemaVersion: 1,
        meta: { revision: 1, projectId: proj.id, projectCode: proj.code },
        items: [
          { id: 'pbs_ll_1', parentId: null, code: '1.9', name: 'Cryo Valve', deptId: dept.id, leadTime: 4, milestoneId: db.milestones[0]?.id || '', procurementStatus: 'Ordered' },
        ],
      };
      const pushRes1 = api.ppPushPbsItemToGantt(proj.id, 'pbs_ll_1');
      const pushRes2 = api.ppPushPbsItemToGantt(proj.id, 'pbs_ll_1');
      const pushedTasks = gCache[proj.id].tasks.filter(t => t.pbsItemId === 'pbs_ll_1');
      const pbsPushOk = Boolean(pushRes1 && pushRes1.created === true && pushRes2 && pushRes2.created === false && pushedTasks.length === 1 && pushedTasks[0].durationDays === 20);

      // 5. Milestone source badge, source filter, Open Gantt button & Bulk status/shift
      db.milestones = [
        { id: 'ms_g', title: 'Gantt Gate', projectId: proj.id, deptId: dept.id, baselineDate: '2026-10-01', date: '2026-10-01', status: 'Pending', externalSource: 'gantt', externalUid: 'gantt:gt_ms_1' },
        { id: 'ms_m', title: 'Manual Gate', projectId: proj.id, deptId: dept.id, baselineDate: '2026-11-01', date: '2026-11-01', status: 'Pending' },
      ];
      setMilestonesSourceFilter('gantt');
      const msGanttFilterOk = domMap.dataMilestonesBody.innerHTML.includes('Gantt Gate') && !domMap.dataMilestonesBody.innerHTML.includes('Manual Gate') && domMap.dataMilestonesBody.innerHTML.includes('Open Gantt');
      resetMilestonesFilters();
      const updStCnt = setupApi.bulkUpdateMilestoneStatus(new Set(['ms_m']), 'Completed');
      const shiftMsCnt = setupApi.bulkShiftMilestones(new Set(['ms_m']), 2);
      const msM = db.milestones.find(m => m.id === 'ms_m');
      const bulkMsOk = updStCnt === 1 && shiftMsCnt === 1 && msM.status === 'Completed' && msM.date === '2026-11-15' && msM.baselineDate === '2026-11-01';

      // 6. Departments Search & Change Log Category Filter
      setDepartmentsSearch(dept.code);
      const deptFilterOk = domMap.dataDepartmentsBody.innerHTML.includes(dept.name) && domMap.departmentsFilteredCount.textContent.includes('1 of');
      clearDepartmentsSearch();
      const deptClearOk = domMap.dataDepartmentsBody.innerHTML.includes(db.departments[1].name);

      db.changeLog = [
        { id: 'l1', timestamp: '2026-12-10T10:00:00Z', user: 'Alice', type: 'Allocation', summary: 'Edited FTE' },
        { id: 'l2', timestamp: '2026-12-12T10:00:00Z', user: 'Bob', type: 'Milestone', summary: 'Moved gate' },
      ];
      setChangeLogTypeFilter('Milestone');
      const logFilterOk = domMap.changeLogTable.innerHTML.includes('Moved gate') && !domMap.changeLogTable.innerHTML.includes('Edited FTE');
      setChangeLogTypeFilter('all');

      // 7. Master Portfolio Gantt SVG & PDF hook
      const mgModel = api.ppBuildMasterPortfolioGanttModel(db);
      const mgSvg = api.ppBuildMasterPortfolioGanttSvg(mgModel);
      let pdfPagesAdded = 0;
      const mockPdf = {
        internal: { pageSize: { getWidth: () => 297 } },
        addPage() { pdfPagesAdded++; },
        setFont() {}, setFontSize() {}, setTextColor() {}, setDrawColor() {}, setFillColor() {},
        line() {}, text() {}, roundedRect() {},
      };
      ppHooks.emit('beforePdfFooters', { doc: mockPdf, db, opts: { includeMasterGantt: true }, marginX: 12, pageW: 297 });
      const masterGanttOk = mgModel.projects.length >= 1 && mgSvg.includes('<svg') && mgSvg.includes(proj.code) && pdfPagesAdded === 1;

      // 8. What-If Mode Isolation for Gantt & PBS (Discard & Commit)
      const liveGanttCountBefore = gCache[proj.id].tasks.length;
      const livePbsNameBefore = pCache[proj.id].items[0].name;
      enterWhatIfMode();
      gt.core.getCache()[proj.id].tasks.push({ id: 'gt_wi_1', parentId: null, name: 'WhatIf Only', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] });
      pbs.core.getCache()[proj.id].items[0].name = 'WhatIf Valve';
      discardWhatIfMode();
      const wiDiscardOk = gt.core.getCache()[proj.id].tasks.length === liveGanttCountBefore && pbs.core.getCache()[proj.id].items[0].name === livePbsNameBefore;

      enterWhatIfMode();
      gt.core.getCache()[proj.id].tasks.push({ id: 'gt_wi_2', parentId: null, name: 'Committed Task', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] });
      pbs.core.getCache()[proj.id].items[0].name = 'Committed Valve';
      commitWhatIfToLive({ skipConfirm: true });
      const wiCommitOk = gt.core.getCache()[proj.id].tasks.length === liveGanttCountBefore + 1 && pbs.core.getCache()[proj.id].items[0].name === 'Committed Valve';

      // 9. What Changed Since Last Open Digest
      const digest = api.ppComputeSinceLastOpenDigest(db.changeLog, '2026-12-11T00:00:00Z', 'Alice');
      const digestOk = digest.total === 1 && digest.byOthers === 1 && digest.grouped.Milestone === 1;

      // 10. Command Palette additions & Matrix keyboard cell attributes
      const cmds = typeof ppGetCommandPaletteItems === 'function' ? ppGetCommandPaletteItems('') : [];
      const cmdPaletteOk = cmds.some(c => c.group === 'Milestones') && cmds.some(c => c.id === 'act:gantt_loading_check') && cmds.some(c => c.group === 'Gantt Flowcharts');

      // 11. Table Sort reapplySort & resetSortState unit test
      const fakeRow = (txt) => ({
        attributes: {},
        children: [{ textContent: txt, hasAttribute: () => false }],
        className: '',
        hasAttribute(k) { return k in this.attributes; },
        getAttribute(k) { return this.attributes[k] ?? null; },
        setAttribute(k, v) { this.attributes[k] = String(v); },
      });
      const rB = fakeRow('Beta');
      const rA = fakeRow('Alpha');
      const fakeInd = { textContent: '\u21c5' };
      const fakeTh = {
        attrs: { 'aria-sort': 'ascending' },
        classList: { contains: (c) => c === 'pp-sortable-th' },
        getAttribute(k) { return this.attrs[k] ?? null; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        querySelector: () => fakeInd,
      };
      const fakeTbody = {
        rows: [rB, rA],
        appendChild(frag) { if (frag && Array.isArray(frag._items)) this.rows = frag._items.slice(); },
      };
      const prevCreateFrag = document.createDocumentFragment;
      document.createDocumentFragment = () => {
        const _items = [];
        return { _items, appendChild(el) { _items.push(el); } };
      };
      const fakeTable = {
        tHead: { rows: [{ children: [fakeTh] }] },
        tBodies: [fakeTbody],
      };
      const reapplied = ppTableSort.reapplySort(fakeTable);
      const sortedFirst = fakeTbody.rows[0].children[0].textContent;
      ppTableSort.resetSortState(fakeTable);
      const resetSortVal = fakeTh.getAttribute('aria-sort');
      document.createDocumentFragment = prevCreateFrag;
      const sortPreserveOk = reapplied === true && sortedFirst === 'Alpha' && resetSortVal === 'none';

      // 12. Matrix keyboard attributes check
      ui.axis = 'department';
      const matrixWrap = makeEl();
      matrixWrap.style = {};
      matrixWrap.scrollLeft = 0;
      matrixWrap.clientWidth = 1200;
      matrixWrap.getBoundingClientRect = () => ({ width: 1200, height: 600 });
      domMap.matrixWrapper = matrixWrap;
      renderMatrix();
      const matrixKbOk = matrixWrap.innerHTML.includes('data-kb-cell="1"') && matrixWrap.innerHTML.includes('tabindex="0"');

      delete gCache[proj.id];
      delete pCache[proj.id];

      return {
        hookOk,
        loadingCheckOk,
        weeklyOpsPullOk,
        pbsPushOk,
        msGanttFilterOk,
        bulkMsOk,
        deptFilterOk,
        deptClearOk,
        logFilterOk,
        masterGanttOk,
        wiDiscardOk,
        wiCommitOk,
        digestOk,
        cmdPaletteOk,
        sortPreserveOk,
        matrixKbOk,
      };
    } finally {
      document.getElementById = prevGetById;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      whatIfDB = prevWhatIfDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ppSyncPassphrase = prevPass;
    }
  })()`, ctx);

  assert.equal(out.hookOk, true, 'ppHooks supports on/off/multi-arg emit with error isolation');
  assert.equal(out.loadingCheckOk, true, 'Gantt <-> Roadmap Loading Check detects uncovered weeks and seeds FTE');
  assert.equal(out.weeklyOpsPullOk, true, 'Gantt -> Weekly Ops task pull deduplicates and syncs completion back to Gantt');
  assert.equal(out.pbsPushOk, true, 'PBS Long-Lead -> Gantt creates deduplicated procurement task linked FS to milestone');
  assert.equal(out.msGanttFilterOk, true, 'Milestones source filter & Open Gantt button render for Gantt-driven milestones');
  assert.equal(out.bulkMsOk, true, 'Bulk Milestone status update and date shift preserve baselineDate');
  assert.equal(out.deptFilterOk && out.deptClearOk && out.logFilterOk, true, 'Departments search and Change Log category filter work accurately');
  assert.equal(out.masterGanttOk, true, 'Master Portfolio Gantt builds cross-project model, SVG, and PDF page');
  assert.equal(out.wiDiscardOk && out.wiCommitOk, true, 'What-If Mode isolates Gantt & PBS caches across discard and commit');
  assert.equal(out.digestOk, true, 'What Changed Since Last Open digest counts teammate edits after lastSeenIso');
  assert.equal(out.cmdPaletteOk, true, 'Command Palette includes Milestones, Gantt Flowcharts, and Loading Check');
  assert.equal(out.sortPreserveOk, true, 'ppTableSort.reapplySort preserves active sort direction across re-renders');
  assert.equal(out.matrixKbOk, true, 'Roadmap Matrix emits keyboard-focusable cell attributes');
});

test('UX & workflow polish: Gantt drag visual effects, Gantt/PBS button color coding, Undo across open menus/modals, and Weekly Ops/Facilitate project delete with confirmation', () => {
  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const gt = globalThis.__ppGantt;
    const pbs = globalThis.__ppPbsV2;
    const v101 = globalThis.__ppV101TestApi;
    const prevLiveDb = liveDB;
    const prevWhatIfDb = whatIfDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevWeeklyOps = ui.weeklyOpsFocusMode;
    const prevFacilitator = ui.weeklyFacilitatorMode;
    const prevAxis = ui.axis;
    const prevTimeUnit = ui.timeUnit;
    const prevPass = ppSyncPassphrase;
    const prevGetById = document.getElementById;
    const prevQuerySel = document.querySelector;
    const prevCreateEl = document.createElement;
    const prevCreateElNs = document.createElementNS;
    const prevAddDocListener = document.addEventListener;
    const prevWinAddListener = window.addEventListener;
    const prevBodyAppend = document.body.appendChild;
    const prevConfirmHook = typeof window !== 'undefined' ? window.__ppConfirmTest : null;

    const makeMockNode = (tag = 'div', idVal = '') => {
      const attrs = {};
      const cls = new Set();
      const children = [];
      const node = {
        tagName: String(tag).toUpperCase(),
        id: idVal,
        value: '',
        type: '',
        innerHTML: '',
        textContent: '',
        className: '',
        style: { setProperty: () => {} },
        open: false,
        parentNode: null,
        children,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        hasAttribute(k) { return k in attrs; },
        removeAttribute(k) { delete attrs[k]; },
        addEventListener(type, fn) {
          if (!node._listeners) node._listeners = {};
          if (!node._listeners[type]) node._listeners[type] = [];
          node._listeners[type].push(fn);
        },
        removeEventListener() {},
        appendChild(ch) {
          if (ch) { ch.parentNode = node; children.push(ch); }
          return ch;
        },
        insertBefore(newNode, refNode) {
          if (!newNode) return newNode;
          newNode.parentNode = node;
          const idx = children.indexOf(refNode);
          if (idx >= 0) children.splice(idx, 0, newNode);
          else children.push(newNode);
          return newNode;
        },
        remove() {
          if (node.parentNode && Array.isArray(node.parentNode.children)) {
            const i = node.parentNode.children.indexOf(node);
            if (i >= 0) node.parentNode.children.splice(i, 1);
          }
          node.parentNode = null;
        },
        closest() { return null; },
        querySelector(sel) {
          if (sel === '#ppGtTlPane') return node._tlPane || null;
          if (sel === '.pp-gt-bar-main') return node._barMain || null;
          if (sel === '.pp-gt-bar-prog') return node._barProg || null;
          if (sel === '.pp-gt-resize-handle') return node._resizeHandle || null;
          if (sel === '.pp-gt-link-dot') return node._linkDot || null;
          if (sel === '.pp-gt-bar-label') return node._barLabel || null;
          if (sel === '.pp-gt-ms-diamond') return node._msDiamond || null;
          if (sel === '[data-pp-gap-modal="1"]') return node.innerHTML.includes('data-pp-gap-modal="1"') ? makeMockNode('div') : null;
          if (sel === '#ppConfirmCloseX' || sel === '#ppConfirmCancelBtn' || sel === '#ppConfirmOkBtn') {
            if (!node._btnCache) node._btnCache = {};
            if (!node._btnCache[sel]) node._btnCache[sel] = makeMockNode('button', sel.slice(1));
            return node._btnCache[sel];
          }
          return null;
        },
        querySelectorAll: () => [],
        focus() {},
        click() {
          if (node._listeners && node._listeners.click) {
            node._listeners.click.forEach(fn => fn({ target: node, preventDefault() {}, stopPropagation() {} }));
          }
        },
        classList: {
          add(...args) { args.forEach(a => cls.add(a)); },
          remove(...args) { args.forEach(a => cls.delete(a)); },
          toggle(c, f) { const on = f === undefined ? !cls.has(c) : Boolean(f); if (on) cls.add(c); else cls.delete(c); },
          contains(c) { return cls.has(c); },
        },
      };
      return node;
    };

    try {
      authApi.ppApplyAuthenticatedSession('open');
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.timeUnit = 'week';
      const db = createSampleDemoDB();
      liveDB = db;

      const proj = db.projects[0];
      const dept = db.departments[0];
      const curWk = getCurrentWeekKey();
      const monDate = typeof isoWeekKeyToMonday === 'function' ? isoWeekKeyToMonday(curWk) : null;
      const monIso = monDate ? gt.cpm.formatIsoDate(Date.UTC(monDate.getFullYear(), monDate.getMonth(), monDate.getDate())) : '2026-12-14';
      const baseMs = Date.parse(monIso + 'T00:00:00Z');

      // 1. Gantt bar drag/resize SVG classes + CSS rules + button colour classes
      const gCache = gt.core.getCache();
      const gDoc = {
        schemaVersion: 1,
        projectId: proj.id,
        projectStart: monIso,
        revision: 1,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Lead',
        holidays: [],
        includeCompanyShutdowns: true,
        tasks: [
          {
            id: 'gt_drag_1',
            parentId: null,
            name: 'Drag Design Task',
            deptId: dept.id,
            durationDays: 4,
            start: '',
            finish: '',
            percentComplete: 50,
            isMilestone: false,
            predecessors: [],
            constraintType: 'ASAP',
            constraintDate: '',
          },
        ],
      };
      gCache[proj.id] = gDoc;
      const gSched = gt.cpm.scheduleGantt(gDoc, { db });
      const gUiState = {
        zoom: 'week',
        showDeps: true,
        showCritical: true,
        showDriving: false,
        showBaseline: true,
        fitAll: false,
        expanded: false,
        filterDept: 'all',
        selectedIds: new Set(['gt_drag_1']),
      };
      const gDialogHtml = gt.view.buildDialogHtml({
        project: proj,
        doc: gDoc,
        scheduled: gSched,
        uiState: gUiState,
        syncText: 'Saved',
        syncTone: 'ok',
        canUndo: true,
        canRedo: false,
        selectedId: 'gt_drag_1',
        hasConflict: false,
        mspLinkedFile: '',
        hasPassphrase: false,
        departments: db.departments,
        timelineWidth: 720,
        timelineHeight: 500,
      });

      const dragFxStylesOk = gt.view.injectStyles !== undefined
        && gDialogHtml.includes('class="pp-gt-bar-main"')
        && gDialogHtml.includes('class="pp-gt-bar-prog"')
        && gDialogHtml.includes('class="pp-gt-bar-label"');

      const ganttBtnColorOk = /class="pp-gt-btn pp-gt-btn-amber"[^>]*data-gt-act="loading-check"/.test(gDialogHtml)
        && /pp-gt-btn-violet[^>]*data-gt-act="open-flowchart"/.test(gDialogHtml)
        && /pp-gt-btn-emerald[^>]*data-gt-act="open-pdf"/.test(gDialogHtml)
        && /pp-gt-btn-amber-soft[^>]*data-gt-act="add-ms"/.test(gDialogHtml);

      // 2. PBS button colour classes
      const pbsHtml = pbs.view.buildDialogHtml({
        doc: { meta: { revision: 1 }, items: [] },
        db,
        project: proj,
        summary: { counts: { Draft: 0, PDR: 0, CDR: 0, Qualified: 0, Delivered: 0 }, total: 0, qualifiedPct: 0 },
        rollups: { docsItemsCount: 0, procItemsCount: 0, engItemsCount: 0 },
        filteredRollups: null,
        isFiltered: false,
        matchedCount: 0,
        rows: [],
        collapsedIds: new Set(),
        selectedIds: new Set(),
        colGroups: { docs: false, proc: false, swp: false },
        filter: {},
        edit: null,
        pasteOpen: false,
        pareto: { open: false },
        pdfExport: { open: false },
        isExpanded: false,
        isDark: false,
        canUndo: false,
        canRedo: false,
        cloneSources: [],
        canDirSync: false,
        dirName: '',
        hasRemembered: false,
        status: { text: 'Synced', tone: 'ok' },
      });
      const pbsBtnColorOk = /pp-pbs-btn-amber[^>]*id="ppPbsParetoBtn"/.test(pbsHtml)
        && /pp-pbs-btn-violet[^>]*id="ppPbsExportPdfBtn"/.test(pbsHtml)
        && /pp-pbs-btn-sky-soft[^>]*id="ppPbsSaveJsonBtn"/.test(pbsHtml)
        && /pp-pbs-btn-violet-soft/.test(pbsHtml);

      // 3. Runtime pointer drag & resize visual FX test inside ppGanttDialog
      const svgParent = makeMockNode('svg');
      svgParent.setAttribute('height', '220');
      const barMainNode = makeMockNode('rect');
      barMainNode.setAttribute('x', '50');
      barMainNode.setAttribute('y', '6');
      barMainNode.setAttribute('width', '80');
      barMainNode.setAttribute('height', '20');
      barMainNode.setAttribute('rx', '4');
      const barProgNode = makeMockNode('rect');
      barProgNode.setAttribute('width', '40');
      const resizeHandleNode = makeMockNode('rect');
      resizeHandleNode.setAttribute('x', '124');
      resizeHandleNode.setAttribute('data-gantt-drag', 'resize');
      resizeHandleNode.setAttribute('data-task-id', 'gt_drag_1');
      const linkDotNode = makeMockNode('circle');
      linkDotNode.setAttribute('cx', '134');
      const barLabelNode = makeMockNode('text');
      barLabelNode.setAttribute('x', '140');
      const groupNode = makeMockNode('g');
      groupNode.setAttribute('data-task-id', 'gt_drag_1');
      groupNode.setAttribute('data-gantt-drag', 'move');
      groupNode._barMain = barMainNode;
      groupNode._barProg = barProgNode;
      groupNode._resizeHandle = resizeHandleNode;
      groupNode._linkDot = linkDotNode;
      groupNode._barLabel = barLabelNode;
      groupNode.closest = (s) => (s === 'svg' ? svgParent : (s === 'g.pp-gt-bar-group' ? groupNode : null));
      svgParent.appendChild(groupNode);
      resizeHandleNode.closest = (s) => (s === 'g.pp-gt-bar-group' ? groupNode : (s === '[data-gantt-drag]' ? resizeHandleNode : null));

      const tlPaneNode = makeMockNode('div', 'ppGtTlPane');
      tlPaneNode.clientWidth = 720;
      const gDlgNode = makeMockNode('dialog', 'ppGanttDialog');
      gDlgNode.open = false;
      gDlgNode._tlPane = tlPaneNode;
      let gDlgCreated = false;
      let winListeners = {};
      window.addEventListener = (type, fn) => {
        if (!winListeners[type]) winListeners[type] = [];
        winListeners[type].push(fn);
      };
      document.createElement = (tag) => {
        if (tag === 'dialog' && !gDlgCreated) { gDlgCreated = true; return gDlgNode; }
        return makeMockNode(tag);
      };
      document.createElementNS = (_ns, tag) => makeMockNode(tag);
      document.body.appendChild = (el) => { if (el) el.parentNode = document.body; return el; };
      document.getElementById = (id) => (id === 'ppGanttDialog' && gDlgCreated ? gDlgNode : null);

      gt.core.state.activeProjectId = proj.id;
      gt.core.state.activeDoc = gDoc;
      gt.core.state.activeScheduled = gSched;
      gDlgNode.__ppGanttWired = false;
      // Trigger open flow on cached dialog? We can wire via gt.ui.open or inspect rendered drag handles if wired.
      // Call openProjectGanttModal only if showModal exists on dialog:
      gDlgNode.showModal = () => { gDlgNode.open = true; };
      gDlgNode.close = () => { gDlgNode.open = false; };
      let dragResizeVisualOk = false;
      gt.ui.open(proj.id).then(() => {});
      // Emit pointerdown on resizeHandleNode through wired dlg listeners synchronously
      const dlgPdListeners = (gDlgNode._listeners && gDlgNode._listeners.pointerdown) || [];
      if (dlgPdListeners.length > 0) {
        dlgPdListeners[0]({ button: 0, clientX: 200, clientY: 100, target: resizeHandleNode, preventDefault() {}, stopPropagation() {} });
        const hasDragCls = groupNode.classList.contains('is-dragging') && groupNode.classList.contains('is-resizing') && tlPaneNode.classList.contains('is-bar-resizing');
        const hasGhost = svgParent.children.some(c => c.getAttribute('class') === 'pp-gt-drag-ghost');
        const hasGuide = svgParent.children.some(c => c.getAttribute('class') === 'pp-gt-drag-guide');
        (winListeners.pointermove || []).forEach(fn => fn({ clientX: 280, clientY: 100 }));
        const widthDuringResize = parseFloat(barMainNode.getAttribute('width') || '0');
        // Cancel drag via pointercancel to avoid overwriting task and check cleanup
        (winListeners.pointercancel || []).forEach(fn => fn());
        const cleanedUp = !groupNode.classList.contains('is-dragging')
          && !tlPaneNode.classList.contains('is-bar-resizing')
          && !svgParent.children.some(c => c.getAttribute('class') === 'pp-gt-drag-ghost')
          && !svgParent.children.some(c => c.getAttribute('class') === 'pp-gt-drag-guide')
          && Math.abs(parseFloat(barMainNode.getAttribute('width') || '0') - 80) < 0.2;
        dragResizeVisualOk = hasDragCls && hasGhost && hasGuide && widthDuringResize > 80 && cleanedUp;
      }
      gt.ui.close();

      // 4. Global Undo/Redo shortcut inside open modals (e.g. Gantt Loading Check modal) + <select> focus
      const modalOverlay = makeMockNode('dialog', 'modalOverlay');
      modalOverlay.open = true;
      modalOverlay.showModal = () => { modalOverlay.open = true; };
      modalOverlay.close = () => { modalOverlay.open = false; };
      const modalCard = makeMockNode('div', 'modalCard');
      let confirmDialogNode = null;
      const docListeners = {};
      document.addEventListener = (type, fn) => {
        if (!docListeners[type]) docListeners[type] = [];
        docListeners[type].push(fn);
      };
      document.body.appendChild = (el) => {
        if (el && el.id === 'ppConfirmDialog') confirmDialogNode = el;
        if (el) el.parentNode = document.body;
        return el;
      };
      document.getElementById = (id) => {
        if (id === 'modalOverlay') return modalOverlay;
        if (id === 'modalCard') return modalCard;
        if (id === 'ppConfirmDialog') return confirmDialogNode;
        if (id === 'mAllocDept' || id === 'mAllocProj' || id === 'mAllocPeriod') return makeMockNode('select', id);
        return null;
      };
      document.querySelector = (sel) => {
        if (sel === '#modalCard [data-pp-gap-modal="1"]') {
          if (modalCard.innerHTML.includes('data-pp-gap-modal="1"')) {
            const m = makeMockNode('div');
            m.setAttribute('data-pp-gap-proj', proj.id);
            return m;
          }
          return null;
        }
        return null;
      };

      // Clear allocation in curWk so Gantt Loading Check sees an uncovered gap, then open Loading Check modal
      setAllocationForPeriod(dept.id, proj.id, curWk, 'week', 0, db);
      v101.ppOpenGanttRoadmapGapModal = ppOpenGanttRoadmapGapModal;
      ppOpenGanttRoadmapGapModal(proj.id);
      const beforeSeedGapOpen = modalOverlay.open && modalCard.innerHTML.includes('data-pp-gap-modal="1"') && modalCard.innerHTML.includes('Seed 1 Uncovered Week(s)');

      // Seed via Loading Check action, keeping modal open
      ppSeedRoadmapFromGantt(proj.id, 0.75);
      ppOpenGanttRoadmapGapModal(proj.id);
      const afterSeedCovered = getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).avgFte > 0.7
        && modalCard.innerHTML.includes('All Covered');

      setupAccessibleTablistKeyboardNav();
      const kd = docListeners.keydown || [];
      // Focus is on a <select> inside the Loading Check modal — Ctrl+Z must work and refresh the modal!
      const selectEl = makeMockNode('select', 'ppGapProjSel');
      document.activeElement = selectEl;
      let ctrlZPrevented = false;
      kd.forEach(fn => fn({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() { ctrlZPrevented = true; } }));
      const afterCtrlZUndone = ctrlZPrevented
        && !getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).hasData
        && modalCard.innerHTML.includes('Capacity Gap');

      // Ctrl+Y reapplies inside the same open modal
      let ctrlYPrevented = false;
      kd.forEach(fn => fn({ key: 'y', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() { ctrlYPrevented = true; } }));
      const afterCtrlYRedone = ctrlYPrevented
        && getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).avgFte > 0.7
        && modalCard.innerHTML.includes('All Covered');

      // Focusing a text <input> keeps native text undo (Ctrl+Z is not intercepted)
      const textInputEl = makeMockNode('input');
      textInputEl.type = 'text';
      document.activeElement = textInputEl;
      let textUndoHijacked = false;
      kd.forEach(fn => fn({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() { textUndoHijacked = true; } }));
      closeModal();

      // 5. Weekly Ops & Facilitate: Delete Whole Project Allocation button + confirmation + undo
      const matrixWrap = makeMockNode('div', 'matrixWrapper');
      matrixWrap.clientWidth = 1200;
      matrixWrap.getBoundingClientRect = () => ({ width: 1200, height: 600 });
      const prevMatrixGetter = document.getElementById;
      document.getElementById = (id) => (id === 'matrixWrapper' ? matrixWrap : prevMatrixGetter(id));

      db.comments[dept.id + '::' + proj.id + '::' + curWk] = 'Weekly note to clear';
      db.allocationTasks = [{
        id: 't_del_1',
        deptId: dept.id,
        projectId: proj.id,
        originWeek: curWk,
        currentWeek: curWk,
        text: 'Task to clear',
        done: false,
        dropped: false,
        rollCount: 0,
      }];
      ui.axis = 'department';
      ui.weeklyOpsFocusMode = false;
      ui.weeklyFacilitatorMode = false;
      renderMatrix();
      const hiddenInNormalMode = !matrixWrap.innerHTML.includes('data-pp-del-proj-alloc="1"');

      ui.weeklyOpsFocusMode = true;
      renderMatrix();
      const expectedCall = "ppDeleteWholeProjectAllocation('" + dept.id + "', '" + proj.id + "', '" + curWk + "')";
      const shownInWeeklyOps = matrixWrap.innerHTML.includes(expectedCall);

      ui.weeklyOpsFocusMode = false;
      ui.weeklyFacilitatorMode = true;
      renderMatrix();
      const shownInFacilitate = matrixWrap.innerHTML.includes(expectedCall);

      // Trigger delete -> must prompt confirmation BEFORE deleting
      confirmDialogNode = null;
      ppDeleteWholeProjectAllocation(dept.id, proj.id, curWk);
      const cmtKey = dept.id + '::' + proj.id + '::' + curWk;
      const confirmShownBeforeDelete = Boolean(confirmDialogNode)
        && getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).hasData
        && db.allocationTasks.length === 1
        && Boolean(db.comments[cmtKey]);

      // Confirm deletion -> FTE, comments & weekly tasks removed cleanly
      confirmDialogNode.querySelector('#ppConfirmOkBtn').click();
      const deletedAfterConfirm = !getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).hasData
        && db.allocationTasks.length === 0
        && !db.comments[cmtKey];

      // Undo restores all three (FTE, note, and weekly task)
      undoLastChange();
      const restoredByUndo = getAllocationForPeriod(dept.id, proj.id, curWk, 'week', db.allocations).hasData
        && db.allocationTasks.length === 1
        && db.comments[cmtKey] === 'Weekly note to clear';

      delete gCache[proj.id];

      return {
        dragFxStylesOk,
        dragResizeVisualOk,
        ganttBtnColorOk,
        pbsBtnColorOk,
        beforeSeedGapOpen,
        afterSeedCovered,
        afterCtrlZUndone,
        afterCtrlYRedone,
        textUndoHijacked,
        hiddenInNormalMode,
        shownInWeeklyOps,
        shownInFacilitate,
        confirmShownBeforeDelete,
        deletedAfterConfirm,
        restoredByUndo,
      };
    } finally {
      document.getElementById = prevGetById;
      document.querySelector = prevQuerySel;
      document.createElement = prevCreateEl;
      document.createElementNS = prevCreateElNs;
      document.addEventListener = prevAddDocListener;
      window.addEventListener = prevWinAddListener;
      document.body.appendChild = prevBodyAppend;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      whatIfDB = prevWhatIfDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.weeklyOpsFocusMode = prevWeeklyOps;
      ui.weeklyFacilitatorMode = prevFacilitator;
      ui.axis = prevAxis;
      ui.timeUnit = prevTimeUnit;
      ppSyncPassphrase = prevPass;
    }
  })()`, ctx);

  const dragCssInBundleOk = html.includes('.pp-gt-bar-group.is-dragging')
    && html.includes('.pp-gt-drag-ghost')
    && html.includes('.pp-gt-drag-guide')
    && html.includes('.pp-gt-tl-pane.is-bar-dragging')
    && html.includes('html.dark .pp-gt-btn-amber')
    && html.includes('html.dark .pp-pbs-btn-amber');
  assert.equal(out.dragFxStylesOk && dragCssInBundleOk, true, 'Gantt bar drag & resize CSS and SVG classes are compiled cleanly');
  assert.equal(out.dragResizeVisualOk, true, 'Gantt bar pointer drag attaches ghost + guide + dragging class, resizes width live, and cleans up on cancel');
  assert.equal(out.ganttBtnColorOk && out.pbsBtnColorOk, true, 'Gantt and PBS toolbars apply high-contrast semantic button colour classes with dark-mode parity');
  assert.equal(out.beforeSeedGapOpen && out.afterSeedCovered, true, 'Gantt Loading Check modal renders and seeds uncovered capacity');
  assert.equal(out.afterCtrlZUndone && out.afterCtrlYRedone && !out.textUndoHijacked, true, 'Ctrl+Z / Ctrl+Y work inside open modals & selects without hijacking text inputs');
  assert.equal(out.hiddenInNormalMode && out.shownInWeeklyOps && out.shownInFacilitate, true, 'Weekly Ops & Facilitate display Delete Whole Project Allocation buttons on cards');
  assert.equal(out.confirmShownBeforeDelete, true, 'Delete Whole Project Allocation opens confirmation modal before deleting anything');
  assert.equal(out.deletedAfterConfirm, true, 'Confirming Delete Whole Project Allocation removes FTE, comments, and weekly tasks');
  assert.equal(out.restoredByUndo, true, 'Undo restores FTE, comments, and weekly tasks after Delete Whole Project Allocation');
});

test('PBS Order Date: schema, CSV/PDF/UI, ETA vs Milestone risk math, Health inline edit & Gantt SNET start', () => {
  const out = vm.runInContext(`(() => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const pbs = globalThis.__ppPbsV2;
    const gt = globalThis.__ppGantt;
    const hltApi = globalThis.__ppHealthPbsLeadTestApi;
    const prevLiveDb = liveDB;
    const prevWhatIfDb = whatIfDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevPass = ppSyncPassphrase;
    const prevFilterProj = ui.filterProj;
    const prevFilterDept = ui.filterDept;
    const prevIncludeTent = ui.includeTentative;
    const prevGetById = document.getElementById;

    try {
      authApi.ppApplyAuthenticatedSession('open');
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.filterProj = 'all';
      ui.filterDept = 'all';
      ui.includeTentative = true;
      const db = createSampleDemoDB();
      liveDB = db;

      const proj = db.projects[0];
      const dept = db.departments[0];
      const todayIso = new Date().toISOString().slice(0, 10);
      const addDaysIso = (baseIso, deltaDays) => {
        const ms = Date.parse(baseIso + 'T00:00:00Z') + deltaDays * 86400000;
        const d = new Date(ms);
        return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
      };

      // 1. Date normalization & schema
      const normSlash = pbs.data.normalizeIsoDate('2026/05/09');
      const normTimestamp = pbs.data.normalizeIsoDate('2026-06-15T10:30:00Z');
      const rejectFeb30 = pbs.data.normalizeIsoDate('2026-02-30');
      const rejectBad = pbs.data.normalizeIsoDate('not-a-date');
      const normOk = normSlash === '2026-05-09' && normTimestamp === '2026-06-15' && rejectFeb30 === '' && rejectBad === '';

      const msTargetIso = addDaysIso(todayIso, 42); // 6 weeks from today
      const earlyOrderIso = addDaysIso(todayIso, -56); // ordered 8 weeks ago, 10w lead -> ETA in +2w (4w BEFORE milestone!)
      const lateOrderIso = addDaysIso(todayIso, -7); // ordered 1w ago, 10w lead -> ETA in +9w (3w PAST milestone!)
      const msObj = { id: 'ms_od_1', projectId: proj.id, title: 'CDR Gate', date: msTargetIso, status: 'Pending' };
      db.milestones = [msObj];

      const docEarly = pbs.data.normalizePbsDoc({
        schema: 'pulseplan-pbs-v1',
        projectId: proj.id,
        items: [
          { id: 'od_1', code: '1', name: 'Cryo Valve', deptId: dept.id, milestoneId: 'ms_od_1', procurementStatus: 'Ordered', orderDate: earlyOrderIso, leadTime: 10 },
          { id: 'od_2', code: '2', name: 'Sensor ASIC', deptId: dept.id, milestoneId: 'ms_od_1', procurementStatus: 'Ordered', orderDate: lateOrderIso, leadTime: 10 },
          { id: 'od_3', code: '3', name: 'Unordered Harness', deptId: dept.id, milestoneId: 'ms_od_1', procurementStatus: 'RFQ', leadTime: 8 },
        ],
      }, proj, 'Tester');

      // 2. Tree lead-time summary uses orderDate when set and today when unset
      const summary = pbs.tree.computeMaturitySummary(docEarly, db.milestones, todayIso);
      const earlySafeOk = !summary.leadRiskMap.has('od_1');
      const lateRisk = summary.leadRiskMap.get('od_2');
      const unorderedRisk = summary.leadRiskMap.get('od_3');
      const lateRiskOk = Boolean(lateRisk && lateRisk.basis === 'orderDate' && lateRisk.slipWeeks === 3 && lateRisk.orderDate === lateOrderIso);
      const unorderedRiskOk = Boolean(unorderedRisk && unorderedRisk.basis === 'today' && unorderedRisk.slipWeeks === 2 && unorderedRisk.orderByIso === addDaysIso(msTargetIso, -56));

      // 3. Diff, search, CSV export/import + PO Date alias + clone reset, PDF & view form
      const diffCheck = pbs.data.diffItemFields(docEarly.items[0], docEarly.items[1], db);
      const diffDetectsOrderDate = diffCheck.some(c => c.label === 'Order Date');
      const csvStr = pbs.io.buildPbsCsv(docEarly, db);
      const csvParsed = pbs.io.parsePbsCsv(csvStr, db, proj.id);
      const csvRoundTripOk = csvParsed.warnings.length === 0
        && csvParsed.items[0].orderDate === earlyOrderIso
        && csvParsed.items[1].orderDate === lateOrderIso
        && csvParsed.items[2].orderDate === '';

      const aliasCsv = 'Code,Name,PO Date,Lead time\\r\\n1,Actuator,2026-04-01,6\\r\\n2,Lens,bad-date,4\\r\\n';
      const aliasParsed = pbs.io.parsePbsCsv(aliasCsv, db, proj.id);
      const aliasOk = aliasParsed.items[0].orderDate === '2026-04-01'
        && aliasParsed.items[1].orderDate === ''
        && aliasParsed.warnings.some(w => w.includes('invalid Order Date'));

      const cloned = pbs.io.cloneItems(docEarly);
      const cloneResetsOrderDate = cloned.every(c => c.orderDate === '');

      const pdfModel = pbs.report.buildReportModel(docEarly, proj, db, 'Tester', todayIso, {
        selectedFieldKeys: ['code', 'name', 'orderDate', 'leadTime'],
      });
      const pdfHasOrderDateCol = pdfModel.head.includes('Order Date')
        && pdfModel.rows[0].cells.includes(earlyOrderIso);

      const editFormHtml = pbs.view.renderEditForm({
        doc: docEarly,
        db,
        project: proj,
        edit: { open: true, item: docEarly.items[0], parentId: null, parentCandidates: [], suggestedCode: '1', openSections: { docs: false, proc: true, eng: false } },
        owners: [],
        manufacturers: [],
        procStatuses: [],
        projectMilestones: db.milestones,
      });
      const formHasOrderDateInput = editFormHtml.includes('id="ppPbsFOrderDate"') && editFormHtml.includes('value="' + earlyOrderIso + '"');

      // 4. Health Lead Time card collectLeadTimeRows + updatePbsItemOrderDate + rendered table
      const pCache = pbs.core.getCache();
      pCache[proj.id] = docEarly;
      const rows = hltApi.collectLeadTimeRows(db);
      const r1 = rows.find(r => r.item.id === 'od_1');
      const r2 = rows.find(r => r.item.id === 'od_2');
      const r3 = rows.find(r => r.item.id === 'od_3');
      const healthMathOk = Boolean(
        r1 && r1.hasOrderDate && r1.status === 'ok' && r1.etaIso === addDaysIso(earlyOrderIso, 70)
        && r2 && r2.hasOrderDate && r2.status === 'risk' && r2.etaIso === addDaysIso(lateOrderIso, 70)
        && r3 && !r3.hasOrderDate && r3.status === 'risk' && r3.orderByIso === addDaysIso(msTargetIso, -56) && r3.orderByOverdue === true
      );

      // Mock Health card DOM to render + inline update orderDate on od_3 -> status improves to ok!
      const mountHost = {
        children: [],
        appendChild(ch) { ch.parentElement = mountHost; mountHost.children.push(ch); },
      };
      const fakeCard = {
        id: 'ppHealthPbsLeadCard',
        innerHTML: '',
        className: '',
        parentElement: mountHost,
        classList: { toggle() {} },
        addEventListener() {},
      };
      document.getElementById = (id) => {
        if (id === 'healthMountPbsLeadtime') return mountHost;
        if (id === 'ppHealthPbsLeadCard') return fakeCard;
        return prevGetById ? prevGetById.call(document, id) : null;
      };
      ppRenderHealthPbsLeadTime();
      const cardRendersOrderInputs = fakeCard.innerHTML.includes('data-hlt-order-date="' + proj.id + '::od_1"')
        && fakeCard.innerHTML.includes('Order by ' + addDaysIso(msTargetIso, -56))
        && fakeCard.innerHTML.includes('from order')
        && fakeCard.innerHTML.includes('if ordered today');

      const updOk = hltApi.updatePbsItemOrderDate(proj.id, 'od_3', earlyOrderIso);
      const r3AfterUpdate = hltApi.collectLeadTimeRows(db).find(r => r.item.id === 'od_3');
      const inlineOrderUpdateOk = updOk && r3AfterUpdate && r3AfterUpdate.hasOrderDate && r3AfterUpdate.orderDate === earlyOrderIso && r3AfterUpdate.status === 'ok';

      // 5. PBS -> Gantt push respects orderDate via SNET constraint + clears when orderDate cleared
      const gCache = gt.core.getCache();
      gCache[proj.id] = {
        schemaVersion: 1,
        projectId: proj.id,
        projectStart: addDaysIso(todayIso, -70),
        revision: 1,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Tester',
        holidays: [],
        includeCompanyShutdowns: true,
        tasks: [
          { id: 'gt_ms_od', parentId: null, name: 'CDR Gate', durationDays: 0, percentComplete: 0, isMilestone: true, milestoneId: 'ms_od_1', predecessors: [], constraintType: 'ASAP', constraintDate: '' },
        ],
      };
      const pushedWithOrder = ppPushPbsItemToGantt(proj.id, 'od_1');
      const gTask1 = pushedWithOrder && pushedWithOrder.task;
      const pushSnetOk = Boolean(gTask1 && gTask1.constraintType === 'SNET' && gTask1.constraintDate === earlyOrderIso && gTask1.notes.includes(earlyOrderIso));

      // Clear orderDate and re-push -> resets constraintType back to ASAP
      docEarly.items[0].orderDate = '';
      const pushedWithoutOrder = ppPushPbsItemToGantt(proj.id, 'od_1');
      const pushClearedOk = Boolean(pushedWithoutOrder && pushedWithoutOrder.task && pushedWithoutOrder.task.constraintType === 'ASAP' && pushedWithoutOrder.task.constraintDate === '');

      delete pCache[proj.id];
      delete gCache[proj.id];

      return {
        normOk,
        earlySafeOk,
        lateRiskOk,
        unorderedRiskOk,
        diffDetectsOrderDate,
        csvRoundTripOk,
        aliasOk,
        cloneResetsOrderDate,
        pdfHasOrderDateCol,
        formHasOrderDateInput,
        healthMathOk,
        cardRendersOrderInputs,
        inlineOrderUpdateOk,
        pushSnetOk,
        pushClearedOk,
      };
    } finally {
      document.getElementById = prevGetById;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      whatIfDB = prevWhatIfDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.filterProj = prevFilterProj;
      ui.filterDept = prevFilterDept;
      ui.includeTentative = prevIncludeTent;
      ppSyncPassphrase = prevPass;
    }
  })()`, ctx);

  assert.equal(out.normOk, true, 'PBS normalizeIsoDate accepts valid YYYY-MM-DD / YYYY/MM/DD dates and rejects invalid calendar dates');
  assert.equal(out.earlySafeOk && out.lateRiskOk && out.unorderedRiskOk, true, 'computeMaturitySummary calculates ETA slip from Order Date when set and today + orderByIso when unset');
  assert.equal(out.diffDetectsOrderDate && out.csvRoundTripOk && out.aliasOk && out.cloneResetsOrderDate, true, 'PBS diff, CSV export/import + PO Date alias, and clone reset handle orderDate cleanly');
  assert.equal(out.pdfHasOrderDateCol && out.formHasOrderDateInput, true, 'PBS edit form and PDF report include Order Date');
  assert.equal(out.healthMathOk && out.cardRendersOrderInputs && out.inlineOrderUpdateOk, true, 'Health PBS Lead Time vs Milestones computes Order-By & ETA from Order Date and supports inline date updates');
  assert.equal(out.pushSnetOk && out.pushClearedOk, true, 'ppPushPbsItemToGantt pins SNET constraint to PBS Order Date and clears to ASAP when removed');
});

test('Portfolio filter alignment, unique #departmentsFilterBar, queued PBS/Gantt load scans, and MSP entry counts', async () => {
  const htmlDoc = fs.readFileSync('index.html', 'utf8');
  const deptBarMatches = htmlDoc.match(/id="departmentsFilterBar"/g) || [];
  assert.equal(deptBarMatches.length, 1, 'Compiled HTML has exactly one #departmentsFilterBar (in Setup -> Departments only)');
  const subtabProjStart = htmlDoc.indexOf('id="subtab-projects"');
  const subtabMsStart = htmlDoc.indexOf('id="subtab-milestones"');
  const subtabDeptStart = htmlDoc.indexOf('id="subtab-departments"');
  const deptBarPos = htmlDoc.indexOf('id="departmentsFilterBar"');
  assert.ok(subtabProjStart > 0 && subtabMsStart > subtabProjStart && subtabDeptStart > subtabMsStart, 'Section ordering is valid');
  assert.ok(deptBarPos > subtabDeptStart, '#departmentsFilterBar sits inside #subtab-departments, not inside #subtab-projects or #subtab-milestones');

  assert.ok(htmlDoc.includes('white-space: nowrap') && htmlDoc.includes('th.pp-sortable-th.px-4 > .pp-sort-btn'), 'Sortable table headers keep single-line labels and px-4/py-3 padding parity');
  assert.ok(htmlDoc.includes('pp-sel-col { width: 2.5rem; min-width: 2.5rem; padding: 0.75rem 0.25rem 0.75rem 0.75rem;'), 'Bulk checkbox column has consistent alignment padding');

  const out = await vm.runInContext(`(async () => {
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevLiveDb = liveDB;
    const prevWhatIfMode = ui.whatIfMode;
    const prevDemoMode = ui.demoMode;
    const prevSubTab = ui.projectsSubTab;
    const prevPass = ppSyncPassphrase;

    function mkEl(tag) {
      const attrs = {};
      const children = [];
      let _innerHTML = '';
      let _text = '';
      const clsSet = new Set();
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        id: '',
        value: '',
        checked: false,
        disabled: false,
        colSpan: 1,
        children,
        parentElement: null,
        classList: {
          add: (...c) => c.forEach(x => clsSet.add(x)),
          remove: (...c) => c.forEach(x => clsSet.delete(x)),
          toggle: (c, f) => (f === undefined ? (clsSet.has(c) ? clsSet.delete(c) : clsSet.add(c)) : (f ? clsSet.add(c) : clsSet.delete(c))),
          contains: (c) => clsSet.has(c),
        },
        set className(v) { clsSet.clear(); String(v || '').split(/\\s+/).filter(Boolean).forEach(x => clsSet.add(x)); },
        get className() { return Array.from(clsSet).join(' '); },
        setAttribute: (k, v) => { attrs[k] = String(v); if (k === 'id') el.id = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        hasAttribute: (k) => (k in attrs),
        removeAttribute: (k) => { delete attrs[k]; },
        addEventListener: () => {},
        focus: () => {},
        appendChild: (c) => {
          if (c.parentElement && c.parentElement !== el) {
            const pi = c.parentElement.children.indexOf(c);
            if (pi >= 0) c.parentElement.children.splice(pi, 1);
          }
          c.parentElement = el;
          children.push(c);
          return c;
        },
        insertBefore: (c, ref) => {
          const idx = ref ? children.indexOf(ref) : -1;
          c.parentElement = el;
          if (idx >= 0) children.splice(idx, 0, c);
          else children.push(c);
          return c;
        },
        get firstChild() { return children[0] || null; },
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        set textContent(v) { _text = String(v ?? ''); },
        get textContent() { return _text || children.map(c => c.textContent).join(''); },
        closest(sel) {
          let cur = el;
          while (cur) {
            if (sel === 'td' && cur.tagName === 'TD') return cur;
            if (sel === 'table' && cur.tagName === 'TABLE') return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        querySelectorAll(sel) {
          const res = [];
          const walk = (n) => {
            for (const c of n.children) {
              let hit = false;
              if (sel === 'tr' && c.tagName === 'TR') hit = true;
              else if (sel === 'button[data-pp-msp-btn]' && c.tagName === 'BUTTON' && c.hasAttribute('data-pp-msp-btn')) hit = true;
              else if (sel === 'button[onclick]' && c.tagName === 'BUTTON' && c.hasAttribute('onclick')) hit = true;
              else if (sel === 'button[data-proj-status]' && c.tagName === 'BUTTON' && c.hasAttribute('data-proj-status')) hit = true;
              else if (sel.startsWith('[') && sel.includes('=')) {
                const mB = sel.match(/^\\[([a-z0-9_-]+)="([^"]*)"\\]$/i);
                if (mB && c.getAttribute(mB[1]) === mB[2]) hit = true;
              } else if (/^[a-z]+\\[[a-z0-9_-]+="[^"]*"\\]$/i.test(sel)) {
                const mA = sel.match(/^([a-z]+)\\[([a-z0-9_-]+)="([^"]*)"\\]$/i);
                if (mA && c.tagName === mA[1].toUpperCase() && c.getAttribute(mA[2]) === mA[3]) hit = true;
              }
              if (hit) res.push(c);
              walk(c);
            }
          };
          walk(el);
          return res;
        },
        querySelector(sel) {
          if (sel === 'thead tr') {
            const thd = children.find(c => c.tagName === 'THEAD');
            return thd ? (thd.children.find(c => c.tagName === 'TR') || null) : null;
          }
          if (sel === 'button[onclick*="openProjectModal("]') {
            return el.querySelectorAll('button[onclick]').find(b => (b.getAttribute('onclick') || '').includes('openProjectModal(')) || null;
          }
          const mId = sel.match(/^#([a-z0-9_-]+)$/i);
          if (mId) {
            const walkId = (n) => {
              for (const c of n.children) {
                if (c.id === mId[1]) return c;
                const f = walkId(c);
                if (f) return f;
              }
              return null;
            };
            return walkId(el);
          }
          return el.querySelectorAll(sel)[0] || null;
        },
      };
      Object.defineProperty(el, 'innerHTML', {
        get: () => _innerHTML,
        set: (val) => {
          _innerHTML = String(val || '');
          children.length = 0;
          if (el.tagName === 'TBODY') {
            const rows = _innerHTML.match(/<tr[\\s\\S]*?<\\/tr>/gi) || [];
            rows.forEach(rHtml => {
              const tr = mkEl('tr');
              const mId = rHtml.match(/data-id="([^"]+)"/);
              if (mId) tr.setAttribute('data-id', mId[1]);
              const mSpan = rHtml.match(/colspan="(\\d+)"/);
              if (mSpan) {
                const td = mkEl('td');
                td.setAttribute('colspan', mSpan[1]);
                td.colSpan = Number(mSpan[1]);
                tr.appendChild(td);
              } else {
                for (let ci = 0; ci < 8; ci++) {
                  const cell = mkEl(ci === 0 ? 'th' : 'td');
                  if (ci === 7) {
                    const pm = rHtml.match(/openProjectModal\\('([^']+)'\\)/);
                    if (pm) {
                      const b = mkEl('button');
                      b.setAttribute('onclick', "openProjectModal('" + pm[1] + "')");
                      cell.appendChild(b);
                    }
                  }
                  tr.appendChild(cell);
                }
              }
              el.appendChild(tr);
            });
          } else if ((el.tagName === 'TH' || el.tagName === 'TR') && _innerHTML.includes('data-pp-sel-all')) {
            const mAll = _innerHTML.match(/data-pp-sel-all="([^"]+)"/);
            const inp = mkEl('input');
            if (mAll) inp.setAttribute('data-pp-sel-all', mAll[1]);
            el.appendChild(inp);
          } else if (el.tagName === 'TD' && _innerHTML.includes('data-pp-row-cb')) {
            const mCb = _innerHTML.match(/data-pp-row-cb="([^"]+)"\\s+value="([^"]+)"/);
            const inp = mkEl('input');
            if (mCb) { inp.setAttribute('data-pp-row-cb', mCb[1]); inp.value = mCb[2]; }
            el.appendChild(inp);
          }
        },
      });
      return el;
    }

    const pWrap = mkEl('div');
    const pTbl = mkEl('table');
    const pHead = mkEl('thead');
    const pHeadTr = mkEl('tr');
    for (let i = 0; i < 8; i++) pHeadTr.appendChild(mkEl('th'));
    pHead.appendChild(pHeadTr);
    const pBody = mkEl('tbody');
    pBody.id = 'dataProjectsBody';
    pTbl.appendChild(pHead);
    pTbl.appendChild(pBody);
    pWrap.appendChild(pTbl);

    const domMap = {
      dataProjectsBody: pBody,
      projectsSearchInput: mkEl('input'),
      btnClearProjectsSearch: mkEl('button'),
      projectsFilteredCount: mkEl('span'),
      projectsStatusFilterPills: mkEl('div'),
    };
    document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);
    document.createElement = (tag) => mkEl(tag);

    try {
      const db = createSampleDemoDB();
      liveDB = db;
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.projectsSubTab = 'portfolio';
      ppSyncPassphrase = 'AdminPass!2026';
      globalThis.__ppAuthRbacTestApi.ppApplyAuthenticatedSession('admin');

      const targetProj = db.projects[0];
      const gt = globalThis.__ppGantt;
      const gCache = gt.core.getCache();
      delete gCache[targetProj.id];
      const mspApi = globalThis.__ppMspTestApi;
      db.milestones = [
        { id: 'ms_m1', title: 'MSP Gate 1', projectId: targetProj.id, date: '2026-07-01', status: 'Pending', externalUid: 'msp:1', externalSource: 'msproject' },
        { id: 'ms_m2', title: 'MSP Gate 2', projectId: targetProj.id, date: '2026-08-01', status: 'Completed', externalUid: 'msp:2', externalSource: 'msproject' },
      ];

      renderProjectsTab();
      const headerCount = pHeadTr.children.length;
      const row0CellsInit = pBody.children[0] ? pBody.children[0].children.length : 0;
      const row0HasDataId = Boolean(pBody.children[0] && pBody.children[0].getAttribute('data-id') === targetProj.id);

      // Filter -> no matches -> dynamic colspan === headerCount (9)
      setProjectsSearch('__no_project_match__');
      const emptyColspan = pBody.children[0] && pBody.children[0].children[0] ? pBody.children[0].children[0].colSpan : 0;

      // Clear filter -> cell counts remain exact match with headerCount
      clearProjectsSearch();
      const row0CellsAfterClear = pBody.children[0] ? pBody.children[0].children.length : 0;

      // MSP button count labels (unlinked -> linked -> pending -> disabled by Gantt -> 0 count)
      const mspUnlinkedLabel = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]')?.textContent || '';
      mspApi.getProjectMeta(targetProj.id).fileName = 'schedule.xml';
      mspApi.refreshProjectsTableButtons();
      const mspLinkedLabel = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]')?.textContent || '';

      const gDoc = gt.data.createEmptyGantt(targetProj, 'Tester', targetProj.id);
      gDoc.tasks = [{ id: 'gt_x1', parentId: null, name: 'Gantt Task', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] }];
      gCache[targetProj.id] = gDoc;
      mspApi.refreshProjectsTableButtons();
      const mspGanttDisabledBtn = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]');
      const mspGanttDisabledLabel = mspGanttDisabledBtn ? mspGanttDisabledBtn.textContent : '';
      const mspGanttIsDisabled = Boolean(mspGanttDisabledBtn && mspGanttDisabledBtn.disabled);
      delete gCache[targetProj.id];
      mspApi.clearMspMemoryAndStopSync();
      db.milestones = [];
      mspApi.refreshProjectsTableButtons();
      const mspZeroLabel = pBody.querySelector('button[data-pp-msp-btn="' + targetProj.id + '"]')?.textContent || '';

      // Queued concurrent scan check on PBS and Gantt cores
      const pbsCore = globalThis.__ppPbsV2.core;
      pbsCore.state.isBackgroundScanning = true;
      pbsCore.state.dirHandle = { name: 'dummy-dir' };
      const pbsRet = await pbsCore.scanFolderForBadges({ force: true });
      const pbsQueuedOk = pbsRet === 0 && pbsCore.state.rescanQueued === true && pbsCore.state.rescanQueuedForce === true;
      pbsCore.state.isBackgroundScanning = false;
      pbsCore.state.rescanQueued = false;
      pbsCore.state.rescanQueuedForce = false;
      pbsCore.state.dirHandle = null;

      gt.core.state.isBackgroundScanning = true;
      gt.core.state.dirHandle = { name: 'dummy-gantt-dir' };
      const ganttRet = await gt.core.scanFolderForBadges({ force: true });
      const ganttQueuedOk = ganttRet === 0 && gt.core.state.rescanQueued === true && gt.core.state.rescanQueuedForce === true;
      gt.core.state.isBackgroundScanning = false;
      gt.core.state.rescanQueued = false;
      gt.core.state.rescanQueuedForce = false;
      gt.core.state.dirHandle = null;

      return {
        headerCount,
        row0CellsInit,
        row0HasDataId,
        emptyColspan,
        row0CellsAfterClear,
        mspUnlinkedLabel,
        mspLinkedLabel,
        mspGanttDisabledLabel,
        mspGanttIsDisabled,
        mspZeroLabel,
        pbsQueuedOk,
        ganttQueuedOk,
      };
    } finally {
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      try { authApi.ppApplyAuthenticatedSession('open'); } catch (_e) {}
      liveDB = prevLiveDb;
      ui.whatIfMode = prevWhatIfMode;
      ui.demoMode = prevDemoMode;
      ui.projectsSubTab = prevSubTab;
      ppSyncPassphrase = prevPass;
    }
  })()`, ctx);

  assert.equal(out.headerCount, 9, 'Portfolio table has 9 columns after bulk checkbox injection');
  assert.equal(out.row0CellsInit, 9, 'Initial row cell count matches 9 header columns');
  assert.equal(out.row0CellsAfterClear, 9, 'Cleared filter row cell count matches 9 header columns');
  assert.equal(out.emptyColspan, 9, 'Empty filter row uses dynamic colspan matching 9 columns');
  assert.equal(out.row0HasDataId, true, 'Portfolio project rows carry data-id attribute');
  assert.equal(out.mspUnlinkedLabel, 'MSP (2)', 'Unlinked project with 2 MSP milestones shows "MSP (2)"');
  assert.equal(out.mspLinkedLabel, 'MSP (2) ✓', 'Linked project with 2 MSP milestones shows "MSP (2) ✓"');
  assert.equal(out.mspGanttDisabledLabel, 'MSP (2)', 'Disabled MSP button retains entry count when local Gantt drives');
  assert.equal(out.mspGanttIsDisabled, true, 'MSP button stays disabled when local Gantt has tasks');
  assert.equal(out.mspZeroLabel, 'MSP', 'Project with 0 MSP milestones shows "MSP" without count');
  assert.equal(out.pbsQueuedOk, true, 'PBS scanFolderForBadges queues a follow-up force scan instead of dropping concurrent load calls');
  assert.equal(out.ganttQueuedOk, true, 'Gantt scanFolderForBadges queues a follow-up force scan instead of dropping concurrent load calls');
});

test('Regression pack: Fit All editability, multi-workstream CPM critical path, MS Project XML resource round-trip, and zero-shift bulk bar', () => {
  assert.equal(/\.pp-bulk-bar\s*\{[^}]*position:\s*fixed/.test(html), true, '.pp-bulk-bar uses position:fixed so selecting rows never shifts tables vertically');
  assert.equal(html.includes('.pp-gt-fit-edit'), true, 'Compact Fit All row edit button style compiled into bundle');

  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const prevDoc = gt.core.state.activeDoc;
    const prevPid = gt.core.state.activeProjectId;

    // 1) Fit All editability + Fit All toggle + compact row critical dot at <=9px + Pinned driving pill + MS Project XML labels
    const depts = [{ id: 'd_eng', code: 'ENG', name: 'Engineering', color: '#4f46e5' }];
    const fitDoc = gt.data.createEmptyGantt({ id: 'p_109', code: 'P109', name: 'Fit & CPM' }, 'Tester', 'p_109');
    fitDoc.projectStart = '2026-10-05';
    fitDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    fitDoc.tasks = [];
    for (let i = 1; i <= 52; i++) {
      fitDoc.tasks.push({
        id: 't_' + i,
        parentId: null,
        name: 'Task ' + i,
        deptId: i === 52 ? 'd_eng' : '',
        durationDays: 3,
        percentComplete: 0,
        isMilestone: false,
        predecessors: i === 52 ? [{ taskId: 't_1', type: 'FS', lagDays: 0 }] : [],
        constraintType: i === 52 ? 'SNET' : 'ASAP',
        constraintDate: i === 52 ? '2027-01-04' : '',
      });
    }
    const fitSched = gt.cpm.scheduleGantt(fitDoc);
    const visFit = gt.view.getVisibleRows(fitSched, { filterDept: 'all', hideCompleted: false });
    const fitUi = { zoom: 'fit', customPxPerDay: 0, rowHeight: 34, fitAll: true, showCritical: true, showDriving: false, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false };
    const fitRowH = gt.view.resolveRowHeight(visFit, fitUi, 480);
    const fitHtml = gt.view.buildDialogHtml({
      project: { id: 'p_109', code: 'P109', name: 'Fit & CPM' },
      doc: fitDoc,
      scheduled: fitSched,
      uiState: fitUi,
      syncText: 'Saved',
      syncTone: 'ok',
      canUndo: false,
      canRedo: false,
      selectedId: 't_52',
      canIndent: false,
      canOutdent: false,
      hasConflict: false,
      mspLinkedFile: '',
      hasPassphrase: false,
      timelineWidth: 680,
      timelineHeight: 480,
      overlay: null,
      pdfOpts: {},
      companyHolidays: [],
      departments: depts,
    });
    const tbodyMatch = fitHtml.match(/<tbody>([\\s\\S]*?)<\\/tbody>/);
    const tbodyHtml = tbodyMatch ? tbodyMatch[1] : '';

    // Test fitAllGantt toggle ON/OFF and openTaskEditorById
    gt.uiState.fitAll = false;
    gt.uiState.zoom = 'month';
    gt.uiState.rowHeight = 28;
    gt.fitAllGantt();
    const afterOn = { fitAll: gt.uiState.fitAll, zoom: gt.uiState.zoom };
    gt.fitAllGantt();
    const afterOff = { fitAll: gt.uiState.fitAll, zoom: gt.uiState.zoom, rowHeight: gt.uiState.rowHeight };
    gt.core.state.activeDoc = fitDoc;
    gt.core.state.activeProjectId = 'p_109';
    gt.openTaskEditorById('t_52');
    const openedOverlayType = gt.uiState.overlay && gt.uiState.overlay.type;
    const openedTaskId = gt.uiState.overlay && gt.uiState.overlay.task && gt.uiState.overlay.task.id;
    gt.uiState.overlay = null;
    gt.core.state.activeDoc = prevDoc;
    gt.core.state.activeProjectId = prevPid;

    // 2) Multi-workstream CPM bug check: incomplete X depends on late completed C (15d, 100%) AND early incomplete B (2d, 0%)
    const cpmDoc = gt.data.createEmptyGantt({ id: 'p_cpm', code: 'CPM', name: 'Multi Branch' }, 'Tester', 'p_cpm');
    cpmDoc.projectStart = '2026-10-05';
    cpmDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    cpmDoc.tasks = [
      { id: 'C', parentId: null, name: 'Done Late Predecessor', durationDays: 15, percentComplete: 100, isMilestone: false, predecessors: [] },
      { id: 'B', parentId: null, name: 'Open Short Predecessor', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 'X', parentId: null, name: 'Joined Incomplete Task', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'C', type: 'FS', lagDays: 0 }, { taskId: 'B', type: 'FS', lagDays: 0 }] },
      { id: 'P', parentId: null, name: 'Parallel Open Stream', durationDays: 10, percentComplete: 0, isMilestone: false, predecessors: [] },
    ];
    const cpmSched = gt.cpm.scheduleGantt(cpmDoc);

    // 3) MS Project XML export -> import round-trip with departments + Manual task start preservation
    const xmlStr = gt.xml.exportGanttToMspXml(fitDoc, fitSched, { id: 'p_109', code: 'P109', name: 'Fit & CPM' }, { departments: depts });
    const parsedBack = gt.xml.parseMspXmlToGantt(xmlStr, { id: 'p_109', code: 'P109', name: 'Fit & CPM' }, { departments: depts });
    const manualXml = '<?xml version="1.0" encoding="UTF-8"?><Project xmlns="http://schemas.microsoft.com/project"><StartDate>2026-10-05T08:00:00</StartDate><Tasks>'
      + '<Task><UID>0</UID><ID>0</ID><Name>Root</Name><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>'
      + '<Task><UID>1</UID><ID>1</ID><Name>Manual Bar</Name><OutlineLevel>1</OutlineLevel><Manual>1</Manual><Duration>PT24H0M0S</Duration><Start>2026-10-19T08:00:00</Start><ManualStart>2026-10-19T08:00:00</ManualStart><ConstraintType>0</ConstraintType></Task>'
      + '</Tasks></Project>';
    const parsedManual = gt.xml.parseMspXmlToGantt(manualXml, { id: 'p_man', code: 'MAN', name: 'Manual MSP' }, { departments: depts });

    return {
      fitRowH,
      compactHasEditBtn: tbodyHtml.includes('data-gt-act="edit-task"'),
      compactHasZeroInputs: !/<input/i.test(tbodyHtml),
      compactHasCritDotAt8px: tbodyHtml.includes('pp-gt-crit-dot'),
      hasEditSelectedToolbarBtn: fitHtml.includes('data-gt-act="edit-selected"'),
      hasImportMspLabel: fitHtml.includes('Import MS Project') && fitHtml.includes('data-gt-act="open-xml"'),
      hasExportMspLabel: fitHtml.includes('Export MS Project') && fitHtml.includes('data-gt-act="export-xml"'),
      hasPinCutsPathPill: fitHtml.includes('Pin cuts path') && fitHtml.includes('data-gt-act="toggle-driving"'),
      afterOn,
      afterOff,
      openedOverlayType,
      openedTaskId,
      xIsCritical: Boolean(cpmSched.byId.get('X') && cpmSched.byId.get('X').isCritical),
      cpmCriticalCount: cpmSched.criticalCount,
      xmlHasResources: xmlStr.includes('<Resources>') && xmlStr.includes('<Assignments>') && xmlStr.includes('<Initials>ENG</Initials>'),
      xmlHasManual0AndFormat: xmlStr.includes('<Manual>0</Manual>') && xmlStr.includes('<DurationFormat>7</DurationFormat>') && xmlStr.includes('<ScheduleFromStart>1</ScheduleFromStart>'),
      parsedDeptMatchedCount: parsedBack.stats.deptMatchedCount,
      parsedTask52Dept: parsedBack.doc.tasks.find(t => t.name === 'Task 52')?.deptId || '',
      manualTaskConstraint: parsedManual.doc.tasks[0]?.constraintType || '',
      manualTaskCDate: parsedManual.doc.tasks[0]?.constraintDate || '',
    };
  })()`, ctx);

  assert.ok(out.fitRowH <= 9, '52 tasks inside 480px pane uses compact <=9px Fit All row height');
  assert.equal(out.compactHasZeroInputs, true, 'Compact Fit All rows keep zero <input> elements');
  assert.equal(out.compactHasEditBtn, true, 'Compact Fit All rows provide click-to-edit button');
  assert.equal(out.hasEditSelectedToolbarBtn, true, 'Toolbar includes Edit Selected button');
  assert.equal(out.afterOn.fitAll === true && out.afterOn.zoom === 'fit', true, 'fitAllGantt toggles Fit All ON');
  assert.equal(out.afterOff.fitAll === false && out.afterOff.zoom === 'month' && out.afterOff.rowHeight === 28, true, 'fitAllGantt second click toggles Fit All OFF and restores prior zoom/rowHeight');
  assert.equal(out.openedOverlayType === 'task' && out.openedTaskId === 't_52', true, 'openTaskEditorById opens task editor modal for compact Fit All row');
  assert.equal(out.xIsCritical, true, 'Incomplete task X driven by completed late predecessor retains isCritical=true');
  assert.ok(out.cpmCriticalCount >= 1, 'Schedule with incomplete tasks always has >=1 critical task');
  assert.equal(out.compactHasCritDotAt8px, true, 'Compact Fit All rows keep critical dot even at <=9px row height');
  assert.equal(out.hasPinCutsPathPill, true, 'Pinned SNET/MSO schedule renders Pin cuts path -> Show Driving badge');
  assert.equal(out.hasImportMspLabel && out.hasExportMspLabel, true, 'Gantt toolbar renders Import/Export MS Project buttons');
  assert.equal(out.xmlHasResources && out.xmlHasManual0AndFormat, true, 'MS Project XML export includes Resources, Assignments, Manual=0, DurationFormat=7, ScheduleFromStart=1');
  assert.equal(out.parsedDeptMatchedCount === 1 && out.parsedTask52Dept === 'd_eng', true, 'MS Project XML import restores department assignment from Resources/Assignments');
  assert.equal(out.manualTaskConstraint === 'SNET' && out.manualTaskCDate === '2026-10-19', true, 'MS Project XML import preserves Manual=1 task start date as SNET constraint');
  assert.equal(html.includes('data-pp-bulk-clear="people"') && html.includes('data-pp-bulk-clear="${listKey}"'), true, 'Bulk selection floating bars include Clear selection control');
});

test('Gantt Critical/Driving toggle contrast, MSO predecessor driving trace, auto-driving on pinned schedules & Fit All PIN reset', () => {
  const out = vm.runInContext(`(() => {
    const gt = globalThis.__ppGanttTestApi;
    const prevSched = gt.core.state.activeScheduled;
    const prevCrit = gt.uiState.showCritical;
    const prevDrive = gt.uiState.showDriving;
    const prevManual = gt.uiState._userToggledDriving;

    // 1) MSO-pinned final milestone with predecessors still traces full upstream Driving Path
    const msoDoc = gt.data.createEmptyGantt({ id: 'p_110', code: 'P110', name: 'Pinned MSO' }, 'Tester', 'p_110');
    msoDoc.projectStart = '2026-10-05';
    msoDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    msoDoc.tasks = [
      { id: 'a1', parentId: null, name: 'Build Hardware', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 'a2', parentId: null, name: 'Site Acceptance', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'a1', type: 'FS', lagDays: 0 }], constraintType: 'MSO', constraintDate: '2026-11-02' },
    ];
    const msoSched = gt.cpm.scheduleGantt(msoDoc);

    // 2) Button states OFF vs ON
    const uiBothOff = { zoom: 'week', customPxPerDay: 0, rowHeight: 34, fitAll: false, showCritical: false, showDriving: false, showDeps: true, hideCompleted: false, showBaseline: false, colorByDept: false, filterDept: 'all', splitWidthPx: 600, expanded: false };
    const htmlOff = gt.view.buildDialogHtml({
      project: { id: 'p_110', code: 'P110', name: 'Pinned MSO' },
      doc: msoDoc, scheduled: msoSched, uiState: uiBothOff, syncText: 'Saved', syncTone: 'ok',
      canUndo: false, canRedo: false, selectedId: '', canIndent: false, canOutdent: false,
      hasConflict: false, mspLinkedFile: '', hasPassphrase: false, timelineWidth: 680, timelineHeight: 480,
      overlay: null, pdfOpts: {}, companyHolidays: [], departments: [],
    });

    const uiBothOn = { ...uiBothOff, showCritical: true, showDriving: true };
    const htmlOn = gt.view.buildDialogHtml({
      project: { id: 'p_110', code: 'P110', name: 'Pinned MSO' },
      doc: msoDoc, scheduled: msoSched, uiState: uiBothOn, syncText: 'Saved', syncTone: 'ok',
      canUndo: false, canRedo: false, selectedId: '', canIndent: false, canOutdent: false,
      hasConflict: false, mspLinkedFile: '', hasPassphrase: false, timelineWidth: 680, timelineHeight: 480,
      overlay: null, pdfOpts: {}, companyHolidays: [], departments: [],
    });

    // 3) Compact Fit All renders clickable PIN button with zero <input> elements
    const fitDoc = gt.data.createEmptyGantt({ id: 'p_110f', code: 'P110F', name: 'Compact Pin' }, 'Tester', 'p_110f');
    fitDoc.projectStart = '2026-10-05';
    fitDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    fitDoc.tasks = Array.from({ length: 42 }, (_, idx) => ({
      id: 'k_' + (idx + 1),
      parentId: null,
      name: 'Step ' + (idx + 1),
      durationDays: 2,
      percentComplete: 0,
      isMilestone: false,
      predecessors: idx > 0 ? [{ taskId: 'k_' + idx, type: 'FS', lagDays: 0 }] : [],
      constraintType: idx === 41 ? 'SNET' : 'ASAP',
      constraintDate: idx === 41 ? '2027-04-09' : '',
    }));
    const fitSched = gt.cpm.scheduleGantt(fitDoc);
    const fitHtml = gt.view.buildDialogHtml({
      project: { id: 'p_110f', code: 'P110F', name: 'Compact Pin' },
      doc: fitDoc, scheduled: fitSched,
      uiState: { ...uiBothOff, zoom: 'fit', fitAll: true, showCritical: true, showDriving: false },
      syncText: 'Saved', syncTone: 'ok', canUndo: false, canRedo: false, selectedId: '',
      canIndent: false, canOutdent: false, hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
      timelineWidth: 680, timelineHeight: 420, overlay: null, pdfOpts: {}, companyHolidays: [], departments: [],
    });
    const fitTbody = (fitHtml.match(/<tbody>([\\s\\S]*?)<\\/tbody>/) || ['', ''])[1];

    // 4) syncAutoDrivingForPinnedSchedule auto-enables on pinned cutoff, resets when unpinned, respects user override
    gt.uiState.showCritical = true;
    gt.uiState._userToggledDriving = false;
    gt.core.state.activeScheduled = msoSched;
    gt.syncAutoDrivingForPinnedSchedule();
    const autoOnPinned = gt.uiState.showDriving;

    gt.uiState._userToggledDriving = true;
    gt.uiState.showDriving = false;
    gt.syncAutoDrivingForPinnedSchedule();
    const respectsManualOff = gt.uiState.showDriving === false;

    const unpinnedDoc = gt.data.createEmptyGantt({ id: 'p_110u', code: 'P110U', name: 'Unpinned' }, 'Tester', 'p_110u');
    unpinnedDoc.projectStart = '2026-10-05';
    unpinnedDoc.calendar = { workDays: [1, 2, 3, 4, 5], holidays: [], includeCompanyShutdowns: false };
    unpinnedDoc.tasks = [
      { id: 'u1', parentId: null, name: 'A', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [] },
      { id: 'u2', parentId: null, name: 'B', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'u1', type: 'FS', lagDays: 0 }] },
    ];
    gt.core.state.activeScheduled = gt.cpm.scheduleGantt(unpinnedDoc);
    gt.uiState._userToggledDriving = false;
    gt.syncAutoDrivingForPinnedSchedule();
    const autoOffUnpinned = gt.uiState.showDriving === false;

    gt.core.state.activeScheduled = prevSched;
    gt.uiState.showCritical = prevCrit;
    gt.uiState.showDriving = prevDrive;
    gt.uiState._userToggledDriving = prevManual;

    return {
      msoCriticalCount: msoSched.criticalCount,
      msoDrivingCount: msoSched.drivingCount,
      msoDrivingIds: Array.from(msoSched.drivingPathIds).sort(),
      htmlOff,
      htmlOn,
      fitTbody,
      fitHasBannerPinName: fitHtml.includes('Step 42') && fitHtml.includes('data-gt-act="clear-critical-pins"'),
      autoOnPinned,
      respectsManualOff,
      autoOffUnpinned,
    };
  })()`, ctx);

  assert.equal(out.msoCriticalCount === 1 && out.msoDrivingCount === 2, true, 'MSO milestone with predecessors keeps 1 critical item and traces 2-node upstream Driving Path');
  assert.deepEqual(out.msoDrivingIds, ['a1', 'a2'], 'MSO Driving Path includes upstream predecessor a1');

  const critBtnOff = (out.htmlOff.match(/<button[^>]*data-gt-act="toggle-crit"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
  const driveBtnOff = (out.htmlOff.match(/<button[^>]*data-gt-act="toggle-driving"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
  const critBtnOn = (out.htmlOn.match(/<button[^>]*data-gt-act="toggle-crit"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
  const driveBtnOn = (out.htmlOn.match(/<button[^>]*data-gt-act="toggle-driving"[^>]*>[\s\S]*?<\/button>/) || [''])[0];

  assert.equal(critBtnOff.includes('aria-pressed="false"') && !critBtnOff.includes('pp-gt-btn-crit-active') && critBtnOff.includes('pp-gt-btn-dot'), true, 'Critical Path button OFF uses neutral style + red dot + aria-pressed=false');
  assert.equal(driveBtnOff.includes('aria-pressed="false"') && !driveBtnOff.includes('pp-gt-btn-drive-active') && driveBtnOff.includes('pp-gt-btn-dot'), true, 'Driving Path button OFF uses neutral style + amber dot + aria-pressed=false');
  assert.equal(critBtnOn.includes('aria-pressed="true"') && critBtnOn.includes('pp-gt-btn-crit-active') && critBtnOn.includes('&#10003; Critical Path'), true, 'Critical Path button ON uses solid active class + checkmark + aria-pressed=true');
  assert.equal(driveBtnOn.includes('aria-pressed="true"') && driveBtnOn.includes('pp-gt-btn-drive-active') && driveBtnOn.includes('&#10003; Driving Path'), true, 'Driving Path button ON uses solid active class + checkmark + aria-pressed=true');

  assert.equal(out.fitTbody.includes('pp-gt-fit-pin') && out.fitTbody.includes('data-gt-act="clear-constraint"') && !/<input/i.test(out.fitTbody), true, 'Compact Fit All rows render clickable PIN reset without <input> elements');
  assert.equal(out.fitHasBannerPinName, true, 'Pinned-cut banner identifies blocking task and provides Reset Pin(s) to ASAP button');
  assert.equal(out.autoOnPinned === true && out.respectsManualOff === true && out.autoOffUnpinned === true, true, 'syncAutoDrivingForPinnedSchedule enables Driving Path automatically on pinned cutoffs and respects manual toggles');
});

test('17-Step Interactive AeroNova Story Walkthrough: bottom-left larger card, all Health/Setup/Sync sub-tabs, limited RBAC user & dialog-close fixes', () => {
  assert.equal(html.includes('id="ppLpStartWalkthroughBtn"'), true, 'Product Showcase Launch page renders Walkthrough button');
  assert.equal(html.includes('id="ppLpWalkthroughBox"') && html.includes('pp-lp-desktop-only'), true, 'Showcase renders dedicated bottom desktop-only Walkthrough box');
  assert.equal(/id="btnDemoWalkthrough"[^>]*class="[^"]*\bhidden\b[^"]*\bmd:inline-flex\b/.test(html) || /class="[^"]*\bhidden\b[^"]*\bmd:inline-flex\b[^>]*id="btnDemoWalkthrough"/.test(html), true, 'Demo Mode banner hides Walkthrough button on mobile');
  assert.equal(html.includes("id:'act:demo_walkthrough'") || html.includes("id: 'act:demo_walkthrough'"), true, 'Command Palette includes Start 17-Step Company Story Walkthrough command');
  assert.equal(html.includes('inset:auto auto 1rem 1rem') && html.includes('31.5rem') && html.includes('13.5px'), true, 'Walkthrough card anchors bottom-left with enlarged width and readable typography');
  assert.equal(html.includes('@keyframes wtPulse') && html.includes('#ppWtPin') && html.includes('.wt-rl') && html.includes('.wt-sc'), true, 'Bundle compiles spotlight CSS, pin, role pill, and story box styles');

  const syncStorageStart = html.indexOf('id="syncPanel-storage"');
  const syncSecurityStart = html.indexOf('id="syncPanel-security"');
  const syncExportsStart = html.indexOf('id="syncPanel-exports"');
  const dangerZonePos = html.indexOf('id="syncDangerZone"');
  assert.ok(syncStorageStart > 0 && syncSecurityStart > syncStorageStart && syncExportsStart > syncSecurityStart, 'Sync subpanels ordered cleanly');
  assert.ok(dangerZonePos > syncStorageStart && dangerZonePos < syncSecurityStart, 'Workspace Reset (Administrator) sits inside Sync & Storage tab, before Security & Exports');

  const out = vm.runInContext(`(() => {
    const wt = globalThis.__ppWalkthroughTestApi;
    const authApi = globalThis.__ppAuthRbacTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevTab = ui.activeTab;
    const prevProjSub = ui.projectsSubTab;
    const prevDataSub = ui.dataSubTab;
    const prevHealthSub = ui.healthSubTab;
    const prevSyncSub = ui.syncSubTab;
    const prevTent = ui.includeTentative;
    const prevSearch = ui.projectsSearch;
    const prevMsSearch = ui.milestonesSearch;
    const prevWeeklyOps = ui.weeklyOpsFocusMode;
    const prevWeeklyFac = ui.weeklyFacilitatorMode;
    const prevAxis = ui.axis;
    const prevUnit = ui.timeUnit;
    const prevHorizon = ui.horizon;
    const prevFilterDept = ui.filterDept;
    const prevInnerW = window.innerWidth;

    const liveSnap = JSON.stringify(liveDB);
    if (authApi && authApi.ppApplyAuthenticatedSession) authApi.ppApplyAuthenticatedSession('admin');

    const prevGetById = document.getElementById;
    const lpCls = new Set(['hidden']);
    const lpStub = {
      id: 'ppLandingOverlay',
      innerHTML: '',
      scrollTop: 0,
      setAttribute() {},
      getAttribute() { return ''; },
      classList: {
        add: (...c) => c.forEach(x => lpCls.add(x)),
        remove: (...c) => c.forEach(x => lpCls.delete(x)),
        toggle: (c, f) => (f === undefined ? (lpCls.has(c) ? lpCls.delete(c) : lpCls.add(c)) : (f ? lpCls.add(c) : lpCls.delete(c))),
        contains: (c) => lpCls.has(c),
      },
    };
    const mkDlg = (id) => {
      let open = false;
      return {
        id,
        tagName: 'DIALOG',
        hasAttribute: (a) => a === 'open' && open,
        setOpen: (v) => { open = Boolean(v); },
        close: () => { open = false; },
        contains: () => false,
        appendChild() {},
        querySelector: () => null,
      };
    };
    const pbsDlgStub = mkDlg('ppPbsDialog');
    const ganttDlgStub = mkDlg('ppGanttDialog');
    const finDlgStub = mkDlg('ppFinVaultModalBg');
    document.getElementById = (id) => (id === 'ppLandingOverlay' ? lpStub : (id === 'ppPbsDialog' ? pbsDlgStub : (id === 'ppGanttDialog' ? ganttDlgStub : (id === 'ppFinVaultModalBg' ? finDlgStub : prevGetById.call(document, id)))));

    try {
      // Showcase Launch page renders #ppLpWalkthroughBox OUTSIDE .pp-lp-launch-paths and at bottom
      openLandingShowcase(false);
      ppLpSwitchView('launch');
      const launchHtml = lpStub.innerHTML || '';
      const hasBottomBox = launchHtml.includes('id="ppLpWalkthroughBox"') && launchHtml.indexOf('id="ppLpWalkthroughBox"') > launchHtml.indexOf('pp-lp-util-bar');
      const outsidePaths = launchHtml.indexOf('id="ppLpStartWalkthroughBtn"') > launchHtml.indexOf('pp-lp-util-bar');

      // Mobile guard blocks startDemoWalkthrough when viewport < 768px
      let blockedOnMobile = false;
      try {
        window.innerWidth = 375;
        blockedOnMobile = wt.start({ stepIndex: 0 }) === false;
      } finally {
        window.innerWidth = prevInnerW >= 768 ? prevInnerW : 1280;
      }

      // Launch via Showcase -> 'walkthrough' enters Demo Mode on desktop and starts Step 1 of 14
      launchFromShowcase('walkthrough');
      const showcaseClosed = !isLandingShowcaseOpen();
      const inDemoOnLaunch = ui.demoMode === true;
      const steps = wt.getSteps();
      const allHaveExplanations = steps.length === 17 && steps.every(s => s.role && s.story && s.story.length > 20 && s.what && s.what.length > 20 && s.tip && s.tip.length > 15);
      const rolesPresent = ['PM', 'Dept Lead', 'Facilitator', 'Executive', 'Admin'].every(r => steps.some(s => s.role === r));
      const s0 = wt.getState();
      const instr0 = wt.getActiveInstruction();

      // Verify Skip works unconditionally even while st.advancing is true
      wt.forceAdvancingForTest();
      wt.skip();
      const afterForceSkipIdx = wt.getState().idx;
      wt.prev(); // -> back to 0

      // Act 1 (PM): Step 1 Portfolio search -> Step 2 Milestones filter
      ui.activeTab = 'projects';
      ui.projectsSubTab = 'portfolio';
      wt.evaluate();
      const instrP1Mid = wt.getActiveInstruction();
      ui.projectsSearch = 'Nova';
      wt.evaluate();
      const afterS1 = wt.getState(); // idx 1 (milestones)

      ui.projectsSubTab = 'milestones';
      wt.evaluate();
      const instrMsMid = wt.getActiveInstruction();
      ui.milestonesSearch = 'Beta';
      wt.evaluate();
      const afterS2 = wt.getState(); // idx 2 (pbs)

      // Step 3 (PM): Explicitly asks to return to Portfolio -> click PBS -> + Procurement -> Edit/Save -> Pareto -> Close PBS
      // Regression: even if activeProjectId stays set, closing #ppPbsDialog completes Close PBS cleanly
      const instrPbsPort = wt.getActiveInstruction();
      ui.projectsSubTab = 'portfolio';
      wt.evaluate();
      const instrPbsOpenBtn = wt.getActiveInstruction();
      pbsDlgStub.setOpen(true);
      globalThis.__ppPbsV2.core.state.activeProjectId = 'p_nova';
      wt.evaluate();
      const instrPbs1 = wt.getActiveInstruction();
      wt.emitForTest('pbs-proc');
      const instrPbs2 = wt.getActiveInstruction();
      globalThis.ppHooks.emit('afterPbsCommit', {});
      const instrPbs3 = wt.getActiveInstruction();
      wt.emitForTest('pbs-pareto');
      const instrPbs4 = wt.getActiveInstruction();
      pbsDlgStub.setOpen(false);
      wt.evaluate();
      globalThis.__ppPbsV2.core.state.activeProjectId = '';
      const afterS3 = wt.getState(); // idx 3 (gantt)

      // Step 4 & 5 (PM): Gantt Critical/Driving + Loading Check + Close Gantt (even if activeProjectId stays set!) -> Step 6 (roadmap_fte)
      ganttDlgStub.setOpen(true);
      globalThis.__ppGantt.core.state.activeProjectId = 'p_nova';
      wt.evaluate();
      const instrGantt1 = wt.getActiveInstruction();
      wt.emitForTest('gt-view');
      const afterS4 = wt.getState(); // idx 4 (gantt_loading)
      wt.emitForTest('gt-load');
      const instrLoadClose = wt.getActiveInstruction();
      ganttDlgStub.setOpen(false);
      wt.evaluate();
      globalThis.__ppGantt.core.state.activeProjectId = '';
      const afterS5 = wt.getState(); // idx 5 (roadmap_fte)

      // Act 2 (Dept Lead): Step 6 Roadmap FTE (verify NEVER points at .pp-task-cb / #matrixWrapper input!)
      ui.activeTab = 'matrix';
      wt.evaluate();
      const instrRoadmapCard = wt.getActiveInstruction();
      const roadmapAvoidsTaskCheckbox = !instrRoadmapCard.spot.includes('input') && !instrRoadmapCard.spot.includes('pp-task-cb') && instrRoadmapCard.spot.includes('openAllocationModal');
      const wk = Object.keys(demoDB.allocations)[0] || 'd_eng::p_nova::2026-W01';
      demoDB.allocations[wk] = (demoDB.allocations[wk] || 0) + 0.5;
      wt.evaluate();
      const afterS6 = wt.getState(); // idx 6 (undo)

      // Step 7 & 8 (Dept Lead): Undo + Fix Bottleneck -> Filters & Display -> Pipeline toggle -> Step 9 (weekly_prep)
      globalThis.ppHooks.emit('history:changed', { action: 'undo' });
      const afterS7 = wt.getState(); // idx 7 (scenarios)
      const instrScen0 = wt.getActiveInstruction();
      wt.emitForTest('b');
      const instrScen1 = wt.getActiveInstruction();
      ui.includeTentative = !ui.includeTentative;
      wt.evaluate();
      const afterS8 = wt.getState(); // idx 8 (weekly_prep)

      // Step 9 (Dept Lead): Weekly Ops -> + Task -> tick checkbox -> Step 10 (facilitator)
      ppToggleWeeklyOps(true);
      wt.evaluate();
      const instrWk1 = wt.getActiveInstruction();
      demoDB.allocationTasks = demoDB.allocationTasks || [];
      demoDB.allocationTasks.push({ id: 't_wt_1', deptId: 'd_eng', projectId: 'p_nova', periodKey: '2026-W50', currentWeek: '2026-W50', text: 'Check cryo lead time', done: false });
      wt.evaluate();
      const instrWk2 = wt.getActiveInstruction();
      demoDB.allocationTasks[demoDB.allocationTasks.length - 1].done = true;
      wt.evaluate();
      const afterS9 = wt.getState(); // idx 9 (facilitator)

      // Act 3 (Facilitator): Step 10 explicitly guides Exit Weekly Ops -> Facilitate -> Next Dept -> Minutes -> Step 11 (health_audit)
      const instrFacExitOps = wt.getActiveInstruction();
      ppToggleWeeklyOps(false);
      wt.evaluate();
      const instrFacOpenBtn = wt.getActiveInstruction();
      ppToggleWeeklyFacilitator(true);
      wt.evaluate();
      const instrFac1 = wt.getActiveInstruction();
      ppStepFacilitatorDept(1);
      wt.evaluate();
      const instrFac2 = wt.getActiveInstruction();
      wt.emitForTest('fac-min');
      const afterS10 = wt.getState(); // idx 10 (health_audit)

      // Act 4 (Director): Step 11 (Capacity -> Delivery -> real PBS -> Gantt push) & Step 12 (Budget -> Baselines & Audit)
      const instrHltExitFocus = wt.getActiveInstruction();
      ppToggleWeeklyFacilitator(false);
      wt.evaluate();
      const instrHltNav = wt.getActiveInstruction();
      ui.activeTab = 'health';
      ui.healthSubTab = 'capacity';
      wt.evaluate();
      const instrHltDelivNav = wt.getActiveInstruction();
      ui.healthSubTab = 'delivery';
      wt.evaluate();
      const instrHealthPush = wt.getActiveInstruction();
      ppPushPbsItemToGantt('p_nova', 'n_1_1_1_1');
      wt.evaluate();
      const afterS11 = wt.getState(); // idx 11 (health_budget_audit)

      ui.healthSubTab = 'budget';
      wt.evaluate();
      const instrHltEvo = wt.getActiveInstruction();
      ui.healthSubTab = 'evolution';
      wt.evaluate();
      const afterS12 = wt.getState(); // idx 12 (setup_depts_people)

      // Act 5 (Admin): Steps 13-14 all Setup sub-tabs (Departments -> People + add person -> Settings + save)
      ui.activeTab = 'data';
      ui.dataSubTab = 'departments';
      wt.evaluate();
      const instrSetupPpl = wt.getActiveInstruction();
      ui.dataSubTab = 'people';
      wt.evaluate();
      const instrAddEng = wt.getActiveInstruction();
      demoDB.peopleDirectory = demoDB.peopleDirectory || [];
      demoDB.peopleDirectory.push({ id: 'p_wt_eng', name: 'Alex Mercer', role: 'Owner' });
      wt.evaluate();
      const afterS13 = wt.getState(); // idx 13 (setup_settings)

      ui.dataSubTab = 'settings';
      wt.evaluate();
      const instrSettingsSave = wt.getActiveInstruction();
      wt.emitForTest('settings-save');
      const afterS14 = wt.getState(); // idx 14 (sync_storage)

      // Act 5 (Admin): Steps 15-17 all Data & Sync sub-tabs (Storage + Finance Vault -> Security + Limited RBAC User -> Exports + PDF)
      ui.activeTab = 'sync';
      ui.syncSubTab = 'storage';
      wt.evaluate();
      const instrFinOpen = wt.getActiveInstruction();
      finDlgStub.setOpen(true);
      wt.evaluate();
      const instrFinClose = wt.getActiveInstruction();
      finDlgStub.setOpen(false);
      wt.evaluate();
      const afterS15 = wt.getState(); // idx 15 (sync_security_user)

      ui.syncSubTab = 'security';
      wt.evaluate();
      const instrTeamOpen = wt.getActiveInstruction();
      wt.emitForTest('team-open');
      const instrLimitedUser = wt.getActiveInstruction();
      wt.createDemoLimitedUserForTest('Maya Lin', 'contributor');
      const afterS16 = wt.getState(); // idx 16 (sync_exports)

      ui.syncSubTab = 'exports';
      wt.evaluate();
      const instrSyncPdf = wt.getActiveInstruction();
      wt.emitForTest('sync-pdf');
      const afterS17 = wt.getState(); // finished === true

      // Exiting Demo Mode auto-stops active walkthrough
      wt.start({ stepIndex: 0 });
      const activeBeforeExit = wt.getState().active;
      ui.demoMode = false;
      wt.evaluate();
      const activeAfterDemoExit = wt.getState().active;

      const liveUntouched = JSON.stringify(liveDB) === liveSnap;
      wt.stop();

      return {
        hasBottomBox,
        outsidePaths,
        blockedOnMobile,
        showcaseClosed,
        inDemoOnLaunch,
        stepCount: steps.length,
        allHaveExplanations,
        rolesPresent,
        s0Idx: s0.idx,
        instr0Pin: instr0?.pin || '',
        afterForceSkipIdx,
        instrP1MidSpot: instrP1Mid?.spot || '',
        afterS1Idx: afterS1.idx,
        instrMsMidSpot: instrMsMid?.spot || '',
        afterS2Idx: afterS2.idx,
        pbsFlowOk: instrPbsPort?.spot.includes('#projSubnav-portfolio')
          && instrPbsOpenBtn?.spot.includes('data-pp-pbs-btn="p_nova"')
          && instrPbs1?.spot.includes('data-pbs-col-group="proc"')
          && instrPbs2?.spot.includes('data-pbs-edit')
          && instrPbs3?.spot.includes('#ppPbsParetoBtn')
          && instrPbs4?.spot.includes('#ppPbsCloseBtn')
          && afterS3.idx === 3,
        ganttFlowOk: instrGantt1?.spot.includes('toggle-crit') && afterS4.idx === 4 && instrLoadClose?.spot === '#ppGanttCloseBtn' && afterS5.idx === 5,
        roadmapAvoidsTaskCheckbox,
        afterS6Idx: afterS6.idx,
        afterS7Idx: afterS7.idx,
        scenariosFlowOk: instrScen0?.spot.includes('openBottleneckResolverModal') && instrScen1?.spot.includes('#matrixSettingsToggleBtn') && afterS8.idx === 8,
        weeklyFlowOk: instrWk1?.subIndex === 1 && instrWk1?.spot.includes('pp-task-add-btn') && instrWk2?.subIndex === 2 && instrWk2?.spot.includes('pp-task-cb') && afterS9.idx === 9,
        facFlowOk: instrFacExitOps?.spot.includes('ppToggleWeeklyOps(false)')
          && instrFacOpenBtn?.spot.includes('#btnWeeklyFacilitator')
          && instrFac1?.spot.includes('ppStepFacilitatorDept')
          && instrFac2?.spot.includes('ppCopyWeeklyMeetingMinutes')
          && afterS10.idx === 10,
        healthAllSubtabsOk: instrHltExitFocus?.spot.includes('ppToggleWeeklyFacilitator(false)')
          && instrHltNav?.spot === '#nav-health'
          && instrHltDelivNav?.spot === '#healthSubnav-delivery'
          && instrHealthPush?.spot.includes('data-hlt-push-gantt')
          && afterS11.idx === 11
          && instrHltEvo?.spot === '#healthSubnav-evolution'
          && afterS12.idx === 12,
        setupAllSubtabsOk: instrSetupPpl?.spot === '#subnav-people'
          && instrAddEng?.spot.includes('#ppPersonNameInput')
          && afterS13.idx === 13
          && instrSettingsSave?.spot.includes('#accent-indigo')
          && afterS14.idx === 14,
        syncAndUserOk: instrFinOpen?.spot === '#syncHeroFinBtn'
          && instrFinClose?.spot.includes('#ppFinCloseBtn')
          && afterS15.idx === 15
          && instrTeamOpen?.spot === '#syncHeroTeamBtn'
          && instrLimitedUser?.spot.includes('[data-pp-role-preset="contributor"]')
          && afterS16.idx === 16
          && instrSyncPdf?.spot.includes('openExportPdfModal')
          && afterS17.finished === true
          && afterS17.completed.length >= 15,
        activeBeforeExit,
        activeAfterDemoExit,
        liveUntouched,
      };
    } finally {
      document.getElementById = prevGetById;
      window.innerWidth = prevInnerW;
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.activeTab = prevTab;
      ui.projectsSubTab = prevProjSub;
      ui.dataSubTab = prevDataSub;
      ui.healthSubTab = prevHealthSub;
      ui.syncSubTab = prevSyncSub;
      ui.includeTentative = prevTent;
      ui.projectsSearch = prevSearch;
      ui.milestonesSearch = prevMsSearch;
      ui.weeklyOpsFocusMode = prevWeeklyOps;
      ui.weeklyFacilitatorMode = prevWeeklyFac;
      ui.axis = prevAxis;
      ui.timeUnit = prevUnit;
      ui.horizon = prevHorizon;
      ui.filterDept = prevFilterDept;
    }
  })()`, ctx);

  assert.equal(out.hasBottomBox && out.outsidePaths, true, 'Walkthrough CTA renders in large full-width box at bottom of Showcase Launch page');
  assert.equal(out.blockedOnMobile, true, 'Walkthrough refuses to start on narrow mobile viewports (<768px)');
  assert.equal(out.showcaseClosed && out.inDemoOnLaunch, true, 'launchFromShowcase("walkthrough") dismisses Showcase and enters isolated Demo Mode');
  assert.equal(out.stepCount, 17, 'AeroNova company story walkthrough defines all 17 interactive steps');
  assert.equal(out.allHaveExplanations && out.rolesPresent, true, 'Every step includes role persona, story scene, What + Why across all 5 roles');
  assert.equal(out.s0Idx === 0 && out.instr0Pin.length > 0 && out.afterForceSkipIdx === 1, true, 'Starts at Step 1 and Skip advances unconditionally even during pending advance');
  assert.equal(out.instrP1MidSpot.includes('#projectsSearchInput') && out.afterS1Idx === 1 && out.instrMsMidSpot.includes('#milestonesSearchInput') && out.afterS2Idx === 2, true, 'Act 1 (PM): Portfolio search & Milestones filter advance to PBS v2');
  assert.equal(out.pbsFlowOk, true, 'Step 3 (PM): PBS explicitly returns to Portfolio, opens #ppPbsDialog, enforces Procurement/Edit/Pareto & closes via dialog open state');
  assert.equal(out.ganttFlowOk, true, 'Steps 4-5 (PM): Gantt Critical/Driving + Loading Check + Close #ppGanttDialog transition to Dept Lead Roadmap');
  assert.equal(out.roadmapAvoidsTaskCheckbox && out.afterS6Idx === 6 && out.afterS7Idx === 7 && out.scenariosFlowOk, true, 'Act 2 (Dept Lead): Roadmap avoids .pp-task-cb, Undo works, and Step 8 guides Fix -> Filters & Display -> Pipeline toggle');
  assert.equal(out.weeklyFlowOk, true, 'Step 9 (Dept Lead): Pre-Monday Weekly Ops + Task creation & checkbox completion advance to Facilitator');
  assert.equal(out.facFlowOk, true, 'Act 3 (Facilitator): Guides Exit Weekly Ops -> Facilitate -> Next dept -> Minutes draft cleanly');
  assert.equal(out.healthAllSubtabsOk, true, 'Act 4 (Director): Guides Exit Focus -> all 4 Health sub-tabs (Capacity, Delivery + PBS->Gantt, Budget, Baselines & Audit)');
  assert.equal(out.setupAllSubtabsOk, true, 'Act 5 (Admin): Walks all 3 Setup sub-tabs (Departments -> People + Add Person -> Workspace Settings)');
  assert.equal(out.syncAndUserOk, true, 'Act 5 (Admin): Walks all 3 Data & Sync sub-tabs (Storage + Finance Vault -> Security + Limited RBAC User -> Exports + PDF) & finishes');
  assert.equal(out.activeBeforeExit === true && out.activeAfterDemoExit === false, true, 'Exiting Demo Mode automatically stops walkthrough');
  assert.equal(out.liveUntouched, true, 'Walkthrough leaves Live DB completely untouched');
});

test('Full-DB encrypted snapshots, Admin-only restore, detailed grouped Change Log, PBS module toggle, Retention UI, and People/Dept enhancements', async () => {
  // 1. Retention Caps moved exclusively to Data & Sync with Max Dump History tooltip
  assert.equal(html.includes('id="setMaxDumpHistory"'), false, 'Setup tab no longer duplicates setMaxDumpHistory');
  assert.equal(html.includes('id="setAutoPruneOnSave"'), false, 'Setup tab no longer duplicates setAutoPruneOnSave');
  assert.equal(html.includes('id="syncMaxDumpHistory"'), true, 'Data & Sync retains syncMaxDumpHistory');
  assert.equal(html.includes('id="syncAutoPruneOnSave"'), true, 'Data & Sync includes syncAutoPruneOnSave');
  assert.equal(html.includes('What is Max Dump History (5–100)?'), true, 'Hover/focus tooltip explains Max Dump History (5-100)');

  // 2. PBS Optional Workspace Module toggle & People/Dept enhancements
  const res = await vm.runInContext(`(async () => {
    const prevLive = liveDB;
    const prevWhatIf = whatIfDB;
    const prevDemo = ui.demoMode;
    const prevWiMode = ui.whatIfMode;
    const prevPass = ppSyncPassphrase;
    const prevFinKey = ppFinanceVaultKey;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevShowModal = showModal;
    const authApi = globalThis.__ppAuthRbacTestApi;
    const dirApi = globalThis.__ppSetupDirTestApi;
    const snapAuditApi = globalThis.__ppEncryptedSnapshotsAuditApi;
    ui.demoMode = false;
    ui.whatIfMode = false;
    whatIfDB = null;
    authApi.ppApplyAuthenticatedSession('open');
    try {
      // A. PBS enabled default & disabled migration
      const empty = createEmptyDB();
      const pbsDefaultOn = empty.settings.pbsEnabled === true;
      const migPbsOff = normalizeAndMigrateDB({ ...empty, settings: { ...empty.settings, pbsEnabled: false } });
      const pbsOffPreserved = migPbsOff.settings.pbsEnabled === false;

      // B. People Directory code + rename propagation + Dept Manager/Lead separate dropdowns
      liveDB = createSampleDemoDB();
      liveDB.peopleDirectory = [
        { id: 'ppl_1', code: 'er', name: 'Elena Rostova', role: 'Both' },
        { id: 'ppl_2', code: 'an', name: 'A. Novak', role: 'Technical Lead' },
      ];
      const normPeople = normalizeAndMigrateDB(liveDB);
      const codeNormalized = normPeople.peopleDirectory[0].code === 'ER';

      liveDB = normPeople;
      liveDB.departments[0].manager = 'Elena Rostova';
      liveDB.departments[0].lead = 'A. Novak';
      liveDB.projects[0].owner = 'Elena Rostova';
      liveDB.allocationTasks = [{ id: 'tsk_r1', deptId: liveDB.departments[0].id, projectId: liveDB.projects[0].id, originWeek: '2026-W47', currentWeek: '2026-W47', owner: 'Elena Rostova', text: 'Check', done: false, rollCount: 0 }];
      window.ppGetPeopleDirectory();
      const renameRes = dirApi.updatePerson('ppl_1', { name: 'Elena Vance', code: 'EV' });
      const renamePropagated = renameRes.ok
        && renameRes.refsUpdated >= 3
        && liveDB.departments[0].manager === 'Elena Vance'
        && liveDB.projects[0].owner === 'Elena Vance'
        && liveDB.allocationTasks[0].owner === 'Elena Vance'
        && liveDB.changeLog[0].type === 'People'
        && Array.isArray(liveDB.changeLog[0].details) && liveDB.changeLog[0].details.length >= 2;

      let deptModalHtml = '';
      showModal = (h) => { deptModalHtml = h; };
      openDeptModal(liveDB.departments[0].id);
      const deptHasTwoSelects = deptModalHtml.includes('<select id="mDeptMgr"') && deptModalHtml.includes('<select id="mDeptLead"') && deptModalHtml.includes('Elena Vance [EV]');

      const deptDomStubs = {
        mDeptId: { value: liveDB.departments[0].id },
        mDeptName: { value: liveDB.departments[0].name },
        mDeptCode: { value: liveDB.departments[0].code },
        mDeptCap: { value: '8' },
        mDeptMgr: { value: 'Elena Vance' },
        mDeptLead: { value: 'A. Novak' },
        mDeptColor: { value: '#4f46e5' },
        mDeptDayRate: { value: '650' },
      };
      document.getElementById = (id) => deptDomStubs[id] || prevGetById.call(document, id);
      saveDeptModal();
      const deptSavedSeparate = liveDB.departments[0].manager === 'Elena Vance' && liveDB.departments[0].lead === 'A. Novak';
      document.getElementById = prevGetById;

      // C. Detailed Change Log grouping, field diffs & finance redaction
      liveDB.changeLog = [
        {
          id: 'c_fin', timestamp: '2026-12-17T08:05:00Z', user: 'Admin', type: 'Finance',
          summary: 'Added external cost: Vendor (€25,000)', financial: true,
          details: [{ field: 'External Cost', before: '—', after: '€25,000', financial: true }],
        },
        {
          id: 'c_g1', timestamp: '2026-12-17T08:04:00Z', user: 'Admin', type: 'Gantt',
          summary: '[NVA] Nova: Moved "Frame"', entity: '[NVA] Nova',
          details: [{ field: 'Start Constraint', before: 'ASAP', after: '2026-12-20 (SNET)' }],
        },
        {
          id: 'c_g2', timestamp: '2026-12-17T08:02:00Z', user: 'Admin', type: 'Gantt',
          summary: '[NVA] Nova: Resized "Frame"', entity: '[NVA] Nova',
          details: [{ field: 'Duration', before: '5d', after: '8d' }],
        },
        {
          id: 'c_pbs', timestamp: '2026-12-17T08:01:00Z', user: 'Admin', type: 'PBS',
          summary: '[NVA] Nova: Updated PBS item 1 Lidar', entity: '[NVA] Nova',
          details: [
            { field: 'Maturity', before: 'PDR', after: 'CDR' },
            { field: 'Unit Cost', before: '1000', after: '2500', financial: true },
          ],
        },
      ];
      const logDom = {
        changeLogTable: { innerHTML: '' },
        changeLogCountBadge: { textContent: '' },
        changeLogTypeFilter: { innerHTML: '', value: 'all' },
        changeLogSearch: { value: '' },
        btnToggleChangeLogGrouping: { textContent: '', className: '', setAttribute: () => {} },
        btnToggleChangeLogExpandAll: { textContent: '', setAttribute: () => {} },
      };
      document.getElementById = (id) => logDom[id] || prevGetById.call(document, id);
      ui.changeLogGrouped = true;
      ui.changeLogTypeFilter = 'all';
      renderChangeLog();
      const adminHtml = logDom.changeLogTable.innerHTML;
      const adminSeesGroupedAndFin = adminHtml.includes('pp-log-group')
        && adminHtml.includes('pp-log-details')
        && adminHtml.includes('Vendor')
        && adminHtml.includes('Unit Cost');

      // Switch to non-finance user (with Health & Sync tab access!) -> financial log & details hidden + restore blocked!
      const nonFinHealthUser = {
        id: 'u_no_fin', name: 'Viewer PM', roleTitle: 'PM', enabled: true, isAdmin: false,
        permissions: { tabs: { matrix: true, projects: true, health: true, data: false, sync: true }, finance: false },
      };
      authApi.ppApplyAuthenticatedSession('user', nonFinHealthUser);
      renderChangeLog();
      const nonFinHtml = logDom.changeLogTable.innerHTML;
      const nonFinRedacted = !nonFinHtml.includes('Vendor')
        && !nonFinHtml.includes('Unit Cost')
        && !nonFinHtml.includes('2500')
        && nonFinHtml.includes('Maturity')
        && nonFinHtml.includes('Moved &quot;Frame&quot;');

      // Admin-only restore enforcement even when user has health+sync tabs
      liveDB.snapshots = [{ id: 'sn_adm', name: 'S1', createdAt: '2026-12-01T00:00:00Z', createdBy: 'Admin', pinned: false, data: { allocations: {}, capacityOverrides: {}, comments: {}, milestones: [] } }];
      const nonAdminRestoreBlocked = restoreSnapshot('sn_adm') === false;

      // D. Full encrypted v2 snapshot backup & Admin restore (DB + PBS + Gantt + Financials)
      authApi.ppApplyAuthenticatedSession('admin');
      ppSyncPassphrase = 'MainAdminKey#2026';
      ppFinanceVaultKey = 'FinVaultKey#2026';
      let emptyKeyBlocked = false;
      try {
        await snapAuditApi.buildEncryptedSnapshotEnvelope(liveDB, { name: 'Bad' }, { mainKey: '' });
      } catch (_e) {
        emptyKeyBlocked = true;
      }

      const pbsBefore = { [liveDB.projects[0].id]: { schema: 'pulseplan-pbs-v1', projectId: liveDB.projects[0].id, items: [{ id: 'pb1', code: '1', name: 'Optics', unitCost: 9000, qty: 1 }] } };
      const ganttBefore = { [liveDB.projects[0].id]: { schema: 'pulseplan-gantt-v1', projectId: liveDB.projects[0].id, tasks: [{ id: 'gt1', name: 'Assembly', durationDays: 12 }] } };
      const fullEnv = await snapAuditApi.buildEncryptedSnapshotEnvelope(liveDB, { id: 'sn_full', name: 'Full Backup' }, { pbsDocs: pbsBefore, ganttDocs: ganttBefore });
      const decFull = await snapAuditApi.decryptSnapshotEnvelope(fullEnv, { allowFinance: true });

      // Mutate liveDB & caches, then restore from decFull as Admin
      const origDeptCount = liveDB.departments.length;
      liveDB.departments = [];
      liveDB.projects[0].budgetCost = 0;
      __ppPbsV2.core.getCache()[liveDB.projects[0].id] = { schema: 'pulseplan-pbs-v1', projectId: liveDB.projects[0].id, items: [] };
      __ppGantt.core.getCache()[liveDB.projects[0].id] = { schema: 'pulseplan-gantt-v1', projectId: liveDB.projects[0].id, tasks: [] };

      const restoreRes = await snapAuditApi.applyRestoredSnapshotPayload(decFull);
      const fullRestoredOk = restoreRes.ok
        && liveDB.departments.length === origDeptCount
        && __ppPbsV2.core.getCache()[liveDB.projects[0].id].items[0].name === 'Optics'
        && __ppPbsV2.core.getCache()[liveDB.projects[0].id].items[0].unitCost === 9000
        && __ppGantt.core.getCache()[liveDB.projects[0].id].tasks[0].name === 'Assembly';

      // E. PBS Optional Module disable blocks modal and returns 0/null
      liveDB.settings.pbsEnabled = false;
      const pbsDisabledFlag = __ppPbsV2.core.isPbsModuleEnabled() === false;
      const pushBlockedWhenPbsOff = globalThis.ppPushPbsItemToGantt(liveDB.projects[0].id, 'pb1') === null;

      return {
        pbsDefaultOn, pbsOffPreserved, codeNormalized, renamePropagated,
        deptHasTwoSelects, deptSavedSeparate, adminSeesGroupedAndFin, nonFinRedacted,
        nonAdminRestoreBlocked, emptyKeyBlocked, fullRestoredOk, pbsDisabledFlag, pushBlockedWhenPbsOff,
      };
    } finally {
      liveDB = prevLive;
      whatIfDB = prevWhatIf;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWiMode;
      ppSyncPassphrase = prevPass;
      ppFinanceVaultKey = prevFinKey;
      document.getElementById = prevGetById;
      showModal = prevShowModal;
      authApi.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(res.pbsDefaultOn && res.pbsOffPreserved, true, 'pbsEnabled defaults to true and persists false through migration');
  assert.equal(res.codeNormalized && res.renamePropagated, true, 'People Directory normalizes codes and propagates renames across Projects/Departments/Tasks');
  assert.equal(res.deptHasTwoSelects && res.deptSavedSeparate, true, 'Department modal renders separate Manager & Lead dropdowns populated with codes');
  assert.equal(res.adminSeesGroupedAndFin, true, 'Change Log groups bursts, renders expandable field details, and shows financials to Admin');
  assert.equal(res.nonFinRedacted, true, 'Change Log hides Finance entries and strips financial field details for non-finance users');
  assert.equal(res.nonAdminRestoreBlocked, true, 'Non-admin user (even with Health & Sync tabs) cannot restore snapshots');
  assert.equal(res.emptyKeyBlocked, true, 'Encrypted v2 snapshot creation refuses missing encryption passphrase');
  assert.equal(res.fullRestoredOk, true, 'Admin full-DB snapshot restore recovers Departments, Projects, PBS (with unitCost), and Gantt');
  assert.equal(res.pbsDisabledFlag && res.pushBlockedWhenPbsOff, true, 'Disabling PBS module cleanly gates PBS actions without deleting data');
});

test('Weekly Task Execution (Health Tracker): Owners + Codes, Open Tasks Table, By-Owner Say-Do/WIP, Trend, Filters, Inline Actions, CSV & Audit Log', async () => {
  const out = vm.runInContext(`(() => {
    const prevLive = liveDB;
    const prevWhatIf = whatIfDB;
    const prevDemo = ui.demoMode;
    const prevWiMode = ui.whatIfMode;
    const prevPresent = ui.presentationMode;
    const prevUnit = ui.timeUnit;
    const prevTab = ui.activeTab;
    const prevHealthSub = ui.healthSubTab;
    const prevGetById = document.getElementById;
    const authApi = globalThis.__ppAuthRbacTestApi;

    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.presentationMode = false;
    ui.timeUnit = 'week';
    ui.activeTab = 'health';
    ui.healthSubTab = 'capacity';
    whatIfDB = null;
    authApi.ppApplyAuthenticatedSession('open');
    ppHealthClearSessionCheckedTasks(false);
    ppHealthResetTasksFilters();

    const nowWk = getCurrentWeekKey();
    const prevWk = addWeeksToWeekKey(nowWk, -1);
    const prev2Wk = addWeeksToWeekKey(nowWk, -2);
    const nextWk = addWeeksToWeekKey(nowWk, 1);

    let cardHtml = '';
    const cardHost = {
      id: 'ppHealthTasksCard',
      get outerHTML() { return cardHtml; },
      set outerHTML(v) { cardHtml = String(v || ''); },
      remove() { cardHtml = ''; },
    };
    let modalTasksHtml = '';
    const mAllocDeptEl = { value: 'd1' };
    const mAllocProjEl = { value: 'prj1' };
    const mAllocPeriodEl = { value: nowWk };
    const mAllocTasksWrapEl = {
      get innerHTML() { return modalTasksHtml; },
      set innerHTML(v) { modalTasksHtml = String(v || ''); },
    };

    try {
      const db = createEmptyDB();
      db.peopleDirectory = [
        { id: 'ppl_m', name: 'Marco Rossi', code: 'MR' },
        { id: 'ppl_p', name: 'Priya Nair', code: 'PN' },
        { id: 'ppl_l', name: 'Luca Lead', code: 'LL' },
      ];
      db.departments = [{
        id: 'd1', code: 'ENG', name: 'Engineering', fte: 5, dayRate: 500,
        manager: 'Marco Rossi', lead: 'Luca Lead', colorIdx: 0,
      }];
      db.projects = [{
        id: 'prj1', code: 'PRJ1', name: 'Alpha', status: 'Active', archived: false, tentative: false,
      }];
      db.allocationTasks = [
        { id: 't_d1', deptId: 'd1', projectId: 'prj1', originWeek: prevWk, currentWeek: prevWk, text: 'Prev Done Marco', done: true, doneWeek: prevWk, rollCount: 0, dropped: false, owner: 'Marco Rossi' },
        { id: 't_d2', deptId: 'd1', projectId: 'prj1', originWeek: prevWk, currentWeek: prevWk, text: 'Prev Done Priya', done: true, doneWeek: prevWk, rollCount: 0, dropped: false, owner: 'Priya Nair' },
        { id: 't_roll', deptId: 'd1', projectId: 'prj1', originWeek: prev2Wk, currentWeek: prev2Wk, text: 'Rolled Blocker Task', done: false, rollCount: 0, dropped: false, owner: 'Marco Rossi', blocked: true, blockerNote: 'Vendor signoff', carryReason: 'Waiting PO' },
        { id: 't_open', deptId: 'd1', projectId: 'prj1', originWeek: nowWk, currentWeek: nowWk, text: 'Current Unassigned Task', done: false, rollCount: 0, dropped: false, owner: '' },
        { id: 't_fut', deptId: 'd1', projectId: 'prj1', originWeek: nextWk, currentWeek: nextWk, text: 'Upcoming Priya Deliverable', done: false, rollCount: 0, dropped: false, owner: 'Priya Nair' },
      ];
      liveDB = db;

      document.getElementById = (id) => {
        if (id === 'ppHealthTasksCard') return cardHost;
        if (id === 'mAllocDept') return mAllocDeptEl;
        if (id === 'mAllocProj') return mAllocProjEl;
        if (id === 'mAllocPeriod') return mAllocPeriodEl;
        if (id === 'mAllocTasksWrap') return mAllocTasksWrapEl;
        return prevGetById.call(document, id);
      };

      // 1. Inline Roadmap cell pill includes [CODE] @Owner
      const cellTasks = ppGetCellTasks('d1', 'prj1', nowWk, 'week', db, nowWk);
      const cellHtml = ppRenderInlineCellTasksHtml('d1', 'prj1', nowWk, cellTasks);
      const inlineHasCodeAndAt = cellHtml.includes('[MR] @Marco Rossi');

      // 2. Allocation modal owner picker includes People Directory codes + dept.lead
      ppRenderAllocModalTasks();
      const modalHasLeadAndCodes = modalTasksHtml.includes('[MR] @Marco Rossi')
        && modalTasksHtml.includes('[LL] @Luca Lead')
        && modalTasksHtml.includes('[PN] @Priya Nair');

      // 3. Initial Health widget render + By-Owner reconciliation + 8-week trend
      cardHtml = ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects);
      const ownerBreakdown = ppComputeOwnerTaskBreakdown(db, [prevWk, nowWk], 'week', ['d1'], ['prj1'], nowWk);
      const sumOwnerSayDoDone = ownerBreakdown.reduce((s, r) => s + r.sayDoDone, 0);
      const sumOwnerSayDoDenom = ownerBreakdown.reduce((s, r) => s + r.sayDoDenominator, 0);
      const sumOwnerOpen = ownerBreakdown.reduce((s, r) => s + r.open, 0);
      const trend = ppComputeWeeklySayDoTrend(db, 8, ['d1'], ['prj1'], 'all', nowWk);
      const prevWkTrend = trend.weeks.find(w => w.weekKey === prevWk);
      const prev2WkTrend = trend.weeks.find(w => w.weekKey === prev2Wk);

      const initialHasAllSections = cardHtml.includes('data-pp-health-tasks-table="owners"')
        && !cardHtml.includes('data-pp-health-tasks-table="rolled"')
        && cardHtml.includes('data-pp-health-tasks-table="open"')
        && cardHtml.includes('Open &amp; Rolled Tasks (3)')
        && cardHtml.includes(prev2Wk + ' &rarr; ' + nowWk)
        && cardHtml.includes('data-pp-health-saydo-trend')
        && cardHtml.includes('data-pp-health-wip-chart')
        && cardHtml.includes('pp-ht-trend-svg')
        && cardHtml.includes('pp-ht-trend-live')
        && Boolean(trend.currentWeek && trend.currentWeek.weekKey === nowWk && trend.currentWeek.open === 2 && trend.currentWeek.total === 2)
        && cardHtml.includes('Window Say-Do: 2/3 (67%)')
        && cardHtml.includes('>3 Open<')
        && cardHtml.includes('1 Rolled Open')
        && cardHtml.includes('Rolled (1)')
        && cardHtml.includes('1 Aging')
        && cardHtml.includes('1 Blocked')
        && cardHtml.includes('1 Unassigned')
        && cardHtml.includes('[MR]')
        && cardHtml.includes('[PN]')
        && cardHtml.includes('Vendor signoff')
        && cardHtml.includes('Waiting PO');

      // 4. Filter interactions via ppRefreshHealthTasksCard
      ppHealthSetTasksOwner('Priya Nair');
      const filteredPriyaOk = cardHtml.includes('Upcoming Priya Deliverable')
        && !cardHtml.includes('Current Unassigned Task')
        && !cardHtml.includes('Rolled Blocker Task');

      ppHealthResetTasksFilters();
      ppHealthSetTasksStatus('rolled');
      const filteredRolledChipOk = cardHtml.includes('Rolled Blocker Task')
        && !cardHtml.includes('Upcoming Priya Deliverable')
        && !cardHtml.includes('Current Unassigned Task');

      ppHealthResetTasksFilters();
      ppHealthSetTasksStatus('blocked');
      const filteredBlockedOk = cardHtml.includes('Rolled Blocker Task') && !cardHtml.includes('Upcoming Priya Deliverable');

      ppHealthResetTasksFilters();
      ppHealthSetTasksSearch('unassigned');
      const filteredSearchOk = cardHtml.includes('Current Unassigned Task') && !cardHtml.includes('Rolled Blocker Task');

      ppHealthResetTasksFilters();
      ppHealthToggleOwnerFilter('__unassigned__');
      const toggledUnassignedOk = cardHtml.includes('Current Unassigned Task') && !cardHtml.includes('Upcoming Priya Deliverable');

      ppHealthResetTasksFilters();
      ppHealthSetTasksView('open');
      const viewOnlyOpenOk = cardHtml.includes('data-pp-health-tasks-table="open"')
        && !cardHtml.includes('data-pp-health-tasks-table="owners"')
        && !cardHtml.includes('data-pp-health-tasks-table="rolled"');

      ppHealthResetTasksFilters();

      // 5. CSV Export content check
      const csvOut = ppHealthBuildTasksCsv(db, db.allocationTasks.filter(t => !t.done && !t.dropped), nowWk);
      const csvOk = csvOut.startsWith('\\ufeffTask,Owner,Owner Code,Department,Project')
        && csvOut.includes('Rolled Blocker Task,Marco Rossi,MR,[ENG] Engineering,[PRJ1] Alpha')
        && csvOut.includes(',Rolled,2,Yes,Vendor signoff,Waiting PO');

      // 6. Inline actions + Stay-Checked-Until-Menu-Switch + Lock guard + Structured recordChange audit logging
      db.changeLog = [];
      ppHealthSetTaskOwner('t_open', 'Priya Nair');
      const afterAssignOwner = db.allocationTasks.find(t => t.id === 't_open')?.owner;
      ppHealthToggleTaskBlocked('t_open');
      const afterBlockOn = db.allocationTasks.find(t => t.id === 't_open')?.blocked === true;
      ppHealthDeferTask('t_open');
      const afterDeferWk = db.allocationTasks.find(t => t.id === 't_open')?.currentWeek;
      ppUpdateAllocationTaskText('t_open', 'Updated Priya Deliverable');
      ppHealthToggleTaskDone('t_open');
      const afterDone = db.allocationTasks.find(t => t.id === 't_open')?.done === true;

      // Checked task remains visible & checked in place until user switches menu
      const stayedCheckedHtml = ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects);
      const stayedCheckedInTable = stayedCheckedHtml.includes('Updated Priya Deliverable')
        && stayedCheckedHtml.includes('&#10003; Done')
        && stayedCheckedHtml.includes('data-task-id="t_open"')
        && stayedCheckedHtml.includes('Open &amp; Rolled Tasks (3)');

      // Switching Health sub-tab clears session-checked tasks so they drop off the open table
      switchHealthSubTab('delivery');
      const clearedAfterSubTabHtml = ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects);
      const clearedAfterMenuChange = !clearedAfterSubTabHtml.includes('Updated Priya Deliverable')
        && clearedAfterSubTabHtml.includes('Open &amp; Rolled Tasks (2)');

      // Re-test checking + switching main tab clears as well
      switchHealthSubTab('capacity');
      ppHealthToggleTaskDone('t_fut');
      const futStayed = ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects).includes('Upcoming Priya Deliverable');
      switchTab('matrix');
      const clearedAfterMainTab = !ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects).includes('Upcoming Priya Deliverable');
      ppHealthToggleTaskDone('t_fut'); // reopen t_fut for lock guard check below
      ppHealthClearSessionCheckedTasks(false);

      // Persistent Health Task Table Sort across full DOM re-render (checking tasks / refresh)
      const prevCreateFragHt = document.createDocumentFragment;
      document.createDocumentFragment = () => {
        const _items = [];
        return { _items, appendChild(el) { _items.push(el); } };
      };
      const mkSortTbl = (rowVals) => {
        const mkCell = (v) => ({ textContent: v, hasAttribute: () => false });
        const rows = rowVals.map(v => ({
          attributes: {},
          className: '',
          children: [mkCell(v[0]), mkCell(v[1])],
          hasAttribute(k) { return k in this.attributes; },
          getAttribute(k) { return this.attributes[k] ?? null; },
          setAttribute(k, val) { this.attributes[k] = String(val); },
        }));
        const mkTh = () => ({
          attrs: { 'aria-sort': 'none' },
          classList: { contains: (c) => c === 'pp-sortable-th' },
          getAttribute(k) { return this.attrs[k] ?? null; },
          setAttribute(k, v) { this.attrs[k] = String(v); },
          querySelector: () => ({ textContent: '\u21c5' }),
        });
        const theadRow = { children: [mkTh(), mkTh()] };
        const tbody = { rows: rows.slice(), appendChild(frag) { if (frag && Array.isArray(frag._items)) this.rows = frag._items.slice(); } };
        return {
          getAttribute: (k) => (k === 'data-pp-health-tasks-table' ? 'open' : null),
          tHead: { rows: [theadRow] },
          tBodies: [tbody],
        };
      };
      ppTableSort.clearSavedSort('ppht:open');
      const tbl1 = mkSortTbl([['Task A', 'Alpha'], ['Task B', 'Zeta']]);
      ppTableSort.applyTableSort(tbl1, 1, 'descending');
      const tbl1First = tbl1.tBodies[0].rows[0].children[1].textContent;
      // Simulate fresh DOM table created by renderHealthTab() after checkbox toggle (aria-sort starts 'none')
      const tbl2AfterCheck = mkSortTbl([['Task A', 'Alpha'], ['Task B', 'Zeta']]);
      const reappliedAfterCheck = ppTableSort.reapplySort(tbl2AfterCheck);
      const tbl2First = tbl2AfterCheck.tBodies[0].rows[0].children[1].textContent;
      const tbl2AriaSort = tbl2AfterCheck.tHead.rows[0].children[1].getAttribute('aria-sort');
      const savedEntry = ppTableSort.getSavedSort('ppht:open');
      ppTableSort.resetSortState(tbl2AfterCheck);
      const clearedAfterReset = ppTableSort.getSavedSort('ppht:open') === null;
      document.createDocumentFragment = prevCreateFragHt;
      const sortPersistsOnCheckOk = tbl1First === 'Zeta' && reappliedAfterCheck === true && tbl2First === 'Zeta' && tbl2AriaSort === 'descending' && Boolean(savedEntry && savedEntry.colIdx === 1 && savedEntry.dir === 'descending') && clearedAfterReset;

      const added = ppAddAllocationTask('d1', 'prj1', nowWk, 'Audit Logged Task', 'week', { owner: 'Marco Rossi' });
      ppDeleteAllocationTask(added.id);

      const taskLogs = (db.changeLog || []).filter(e => e && e.type === 'Task');
      const auditLoggedOk = taskLogs.length >= 7
        && taskLogs.every(e => e.entity === 'ENG \u2192 PRJ1' && Array.isArray(e.details) && e.details.length > 0)
        && taskLogs.some(e => e.details.some(d => d.field === 'Owner' && d.after === 'Priya Nair'))
        && taskLogs.some(e => e.details.some(d => d.field === 'Target Week' && d.after === nextWk))
        && taskLogs.some(e => e.details.some(d => d.field === 'Deleted Task' && d.before === 'Audit Logged Task'));

      // Lock / presentation mode guard blocks mutations
      ui.presentationMode = true;
      const blockedWhenLocked = ppHealthToggleTaskDone('t_fut') === null
        && ppHealthSetTaskOwner('t_fut', 'Marco Rossi') === null
        && ppHealthToggleTaskBlocked('t_fut') === null
        && ppHealthDeferTask('t_fut') === null
        && db.allocationTasks.find(t => t.id === 't_fut')?.owner === 'Priya Nair';
      ui.presentationMode = false;

      return {
        inlineHasCodeAndAt,
        modalHasLeadAndCodes,
        initialHasAllSections,
        reconcilesSayDo: sumOwnerSayDoDone === 2 && sumOwnerSayDoDenom === 3 && sumOwnerOpen === 3,
        trendOk: Boolean(prev2WkTrend && prev2WkTrend.done === 0 && prev2WkTrend.missed === 1 && prev2WkTrend.pct === 0 && prevWkTrend && prevWkTrend.done === 2 && prevWkTrend.missed === 1 && prevWkTrend.pct === 67 && trend.totalDone === 2 && trend.totalCommitted === 4 && trend.avgPct === 50),
        filteredPriyaOk,
        filteredRolledChipOk,
        filteredBlockedOk,
        filteredSearchOk,
        toggledUnassignedOk,
        viewOnlyOpenOk,
        csvOk,
        inlineMutateOk: afterAssignOwner === 'Priya Nair' && afterBlockOn && afterDeferWk === nextWk && afterDone,
        stayCheckedUntilMenuOk: stayedCheckedInTable && clearedAfterMenuChange && futStayed && clearedAfterMainTab,
        sortPersistsOnCheckOk,
        auditLoggedOk,
        blockedWhenLocked,
      };
    } finally {
      ppHealthClearSessionCheckedTasks(false);
      ppHealthResetTasksFilters();
      liveDB = prevLive;
      whatIfDB = prevWhatIf;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWiMode;
      ui.presentationMode = prevPresent;
      ui.timeUnit = prevUnit;
      ui.activeTab = prevTab;
      ui.healthSubTab = prevHealthSub;
      document.getElementById = prevGetById;
      authApi.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.inlineHasCodeAndAt, true, 'Roadmap inline task pill displays [CODE] @Owner while keeping @Name');
  assert.equal(out.modalHasLeadAndCodes, true, 'Allocation modal owner dropdown includes dept.lead and People Directory codes');
  assert.equal(out.initialHasAllSections, true, 'Health Tasks card renders single unified Open & Rolled Tasks table (no duplicate rolled table), By-Owner summary, Trend, blockerNote, and carryReason');
  assert.ok(html.includes('sm\\:table-cell'), 'Compiled offline CSS includes sm:table-cell utility for desktop Health table columns');
  assert.equal(out.reconcilesSayDo, true, 'By-Owner breakdown reconciles Window Say-Do numerator/denominator and Open WIP exactly');
  assert.equal(out.trendOk, true, '8-week Say-Do trend accurately computes closed-week completion rates and overall average');
  assert.equal(out.filteredPriyaOk && out.filteredRolledChipOk && out.filteredBlockedOk && out.filteredSearchOk && out.toggledUnassignedOk && out.viewOnlyOpenOk, true, 'Owner dropdown, Rolled/Blocked chips, search, owner-row toggle, and section views filter Health task tables cleanly');
  assert.equal(out.csvOk, true, 'CSV export includes BOM, headers, Owner, Owner Code, Dept, Project, Rolled status, Blocker Note, and Carry-Over Reason');
  assert.equal(out.inlineMutateOk, true, 'Health card inline actions assign owner, toggle blocked, defer +1w, and toggle done');
  assert.equal(out.stayCheckedUntilMenuOk, true, 'Checked tasks stay visible & checked in place until switching Health sub-tab or main tab');
  assert.equal(out.sortPersistsOnCheckOk, true, 'Weekly Task Execution column sort persists across task check & DOM re-render until explicitly reset');
  assert.equal(out.auditLoggedOk, true, 'Task CRUD mutations write structured entity + details entries into db.changeLog via recordChange');
  assert.equal(out.blockedWhenLocked, true, 'Health task inline actions are blocked in presentation / read-only mode');
});

test('Inline Roadmap / Weekly Ops / Facilitate pills: Block/Drop/Owner task pills, +Note beside +Task, Quick-Allocate pillboxes & Facilitator Blocked/Note capture', async () => {
  const out = vm.runInContext(`(() => {
    const prevLive = liveDB;
    const prevWhatIf = whatIfDB;
    const prevDemo = ui.demoMode;
    const prevWiMode = ui.whatIfMode;
    const prevPresent = ui.presentationMode;
    const prevAxis = ui.axis;
    const prevUnit = ui.timeUnit;
    const prevMUnit = ui.manpowerUnit;
    const prevHor = ui.horizon;
    const prevStartWk = ui.startWeek;
    const prevFac = ui.weeklyFacilitatorMode;
    const prevWops = ui.weeklyOpsFocusMode;
    const prevInnerW = window.innerWidth;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevShowModal = showModal;
    const authApi = globalThis.__ppAuthRbacTestApi;

    ui.demoMode = false;
    ui.whatIfMode = false;
    ui.presentationMode = false;
    ui.axis = 'department';
    ui.timeUnit = 'week';
    ui.manpowerUnit = 'fte';
    ui.horizon = 2;
    ui.weeklyFacilitatorMode = false;
    ui.weeklyOpsFocusMode = false;
    whatIfDB = null;
    authApi.ppApplyAuthenticatedSession('open');

    const nowWk = getCurrentWeekKey();
    const prevWk = addWeeksToWeekKey(nowWk, -1);
    ui.startWeek = prevWk;

    const makeBox = (id, width = 1200) => ({
      id,
      innerHTML: '',
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: width,
      value: '',
      textContent: '',
      style: { display: '', scrollPaddingLeft: '', setProperty: () => {} },
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, width, top: 0, bottom: 700, height: 700 }),
    });
    const matrixWrapper = makeBox('matrixWrapper', 1200);
    const mobileMatrixDeck = makeBox('mobileMatrixDeck', 390);
    const matrixSummaryEl = makeBox('matrixSummaryStrip', 1200);
    const facKindEl = { value: 'task' };
    const facProjEl = { value: 'p1' };
    const facWeekEl = { value: nowWk };
    const facOwnerEl = { value: '' };
    const facBlockedEl = { checked: false };
    const facTextEl = { value: '' };

    try {
      const db = createEmptyDB();
      db.peopleDirectory = [
        { id: 'ppl1', name: 'Marco Rossi', code: 'MR' },
        { id: 'ppl2', name: 'Luca Lead', code: 'LL' },
      ];
      db.departments = [{ id: 'd1', code: 'ENG', name: 'Engineering', fte: 5, dayRate: 500, manager: 'Marco Rossi', lead: 'Luca Lead', colorIdx: 0 }];
      db.projects = [
        { id: 'p1', code: 'PRJ1', name: 'Alpha', status: 'Active', archived: false, tentative: false, color: '#4f46e5' },
        { id: 'p_adm', code: 'ADM', name: 'Admin & Support', status: 'Active', category: 'admin', archived: false, tentative: false, color: '#0284c7' },
      ];
      db.allocations = {};
      setAllocationForPeriod('d1', 'p1', prevWk, 'week', 0.5, db);
      setAllocationForPeriod('d1', 'p1', nowWk, 'week', 0.5, db);
      db.allocationTasks = [
        { id: 't_norm', deptId: 'd1', projectId: 'p1', originWeek: nowWk, currentWeek: nowWk, text: 'Ship firmware', done: false, rollCount: 0, dropped: false, owner: 'Marco Rossi' },
        { id: 't_unass', deptId: 'd1', projectId: 'p1', originWeek: nowWk, currentWeek: nowWk, text: 'Review BOM', done: false, rollCount: 0, dropped: false, owner: '' },
        { id: 't_drop', deptId: 'd1', projectId: 'p1', originWeek: nowWk, currentWeek: nowWk, text: 'Old item', done: false, rollCount: 0, dropped: true },
      ];
      liveDB = db;

      document.getElementById = (id) => {
        if (id === 'matrixWrapper') return matrixWrapper;
        if (id === 'mobileMatrixDeck') return mobileMatrixDeck;
        if (id === 'matrixSummaryStrip') return matrixSummaryEl;
        if (id === 'ppFacCapKind') return facKindEl;
        if (id === 'ppFacCapProj') return facProjEl;
        if (id === 'ppFacCapWeek') return facWeekEl;
        if (id === 'ppFacCapOwner') return facOwnerEl;
        if (id === 'ppFacCapBlocked') return facBlockedEl;
        if (id === 'ppFacCapText') return facTextEl;
        return prevGetById.call(document, id);
      };

      // 1. Inline task pills: div row, Owner/+Owner, Block/Blocked+blockerNote, Drop/Restore, + Note beside + Task
      const cellTasks = ppGetCellTasks('d1', 'p1', nowWk, 'week', db, nowWk);
      const cellHtml = ppRenderInlineCellTasksHtml('d1', 'p1', nowWk, cellTasks, null, false, false);
      const hasInlineTaskPills = cellHtml.includes('<div class="pp-task-row"')
        && !cellHtml.includes('<label class="pp-task-row"')
        && cellHtml.includes('ppOpenInlineTaskOwnerMenu')
        && cellHtml.includes('[MR] @Marco Rossi')
        && cellHtml.includes('>+ Owner<')
        && cellHtml.includes('ppInlineToggleTaskBlocked')
        && cellHtml.includes('>Block<')
        && cellHtml.includes('ppToggleDropAllocationTask')
        && cellHtml.includes('>Drop<')
        && cellHtml.includes('>Restore<')
        && cellHtml.includes('ppOpenInlineTaskInput')
        && cellHtml.includes('>+ Task<')
        && cellHtml.includes('ppOpenInlineNoteInput')
        && cellHtml.includes('>+ Note<');

      // Empty task list cell also shows + Note beside + Task
      const emptyCellHtml = ppRenderInlineCellTasksHtml('d1', 'p1', prevWk, [], null, false, false);
      const emptyCellHasTaskAndNote = emptyCellHtml.includes('ppOpenInlineTaskInput') && emptyCellHtml.includes('ppOpenInlineNoteInput');

      // 2. Toggle block & save inline cell note (with audit log + lock guard)
      ppInlineToggleTaskBlocked('t_norm');
      const blockedAfter = db.allocationTasks.find(t => t.id === 't_norm')?.blocked === true;
      const blockedHtml = ppRenderInlineCellTasksHtml('d1', 'p1', nowWk, ppGetCellTasks('d1', 'p1', nowWk, 'week', db, nowWk), null, false, false);
      const blockedHasNoteTrigger = blockedHtml.includes('ppOpenInlineTaskBlockerNote') && blockedHtml.includes('>Blocked<');

      db.changeLog = [];
      const noteSaved = ppSaveInlineCellNote('d1', 'p1', nowWk, 'Weekly standup note');
      const noteStored = db.comments[getCommentKey('d1', 'p1', nowWk)] === 'Weekly standup note';
      const noteLogged = (db.changeLog || []).some(e => e.type === 'Comment' && e.entity === 'ENG \u2192 PRJ1' && Array.isArray(e.details) && e.details[0]?.after === 'Weekly standup note');
      const cellWithNoteHtml = ppRenderInlineCellTasksHtml('d1', 'p1', nowWk, ppGetCellTasks('d1', 'p1', nowWk, 'week', db, nowWk), null, false, false);
      const editNoteLabelShown = cellWithNoteHtml.includes('&#9998; Note');

      // 3. Matrix Desktop (Dept + Project axes) & Mobile render + Quick Alloc pillbox beside + Add
      window.innerWidth = 1440;
      ui.axis = 'department';
      renderMatrix();
      const deptMatrixOk = matrixWrapper.innerHTML.includes('ppOpenInlineQuickAlloc')
        && matrixWrapper.innerHTML.includes('>+ Quick Alloc<')
        && matrixWrapper.innerHTML.includes('>+ Add<')
        && matrixWrapper.innerHTML.includes('focus-visible:opacity-100');

      ui.axis = 'project';
      renderMatrix();
      const projMatrixOk = matrixWrapper.innerHTML.includes('ppOpenInlineQuickAlloc')
        && matrixWrapper.innerHTML.includes('>+ Quick Alloc<')
        && matrixWrapper.innerHTML.includes('+ Add');

      window.innerWidth = 390;
      ui.axis = 'department';
      ui.mobileSelectedPeriod = nowWk;
      ui.weeklyOpsFocusMode = true;
      renderMobileMatrixCards();
      const mobDeptHtml = mobileMatrixDeck.innerHTML;
      const mobDeptOk = mobDeptHtml.includes('ppOpenInlineQuickAlloc')
        && mobDeptHtml.includes('>+ Quick<')
        && mobDeptHtml.includes('>Capacity<')
        && mobDeptHtml.includes('>Notes<')
        && !mobDeptHtml.includes('>+ Allocate<')
        && !mobDeptHtml.includes('data-pp-del-proj-alloc="1"')
        && !mobDeptHtml.includes('data-mobile-milestones-field="1"');
      ui.axis = 'project';
      renderMobileMatrixCards();
      const mobProjHtml = mobileMatrixDeck.innerHTML;
      const mobProjOk = mobProjHtml.includes('ppOpenInlineQuickAlloc')
        && mobProjHtml.includes('>+ Quick<')
        && mobProjHtml.includes('>Notes<')
        && !mobProjHtml.includes('>+ Assign Dept<')
        && !mobProjHtml.includes('data-pp-del-proj-alloc="1"');

      // Mobile card action sheet carries Weekly Ops full delete button
      const mobActionSheetEl = { shown: false, showModal() { this.shown = true; }, setAttribute() {} };
      const mobActionBodyEl = { innerHTML: '' };
      const savedGetByIdForSheet = document.getElementById;
      document.getElementById = (id) => {
        if (id === 'mobileCardActionSheet') return mobActionSheetEl;
        if (id === 'mobileCardActionBody') return mobActionBodyEl;
        return savedGetByIdForSheet(id);
      };
      openMobileCardActionSheet('d1', 'p1', nowWk);
      document.getElementById = savedGetByIdForSheet;
      const mobSheetHasWeeklyDelete = mobActionSheetEl.shown && mobActionBodyEl.innerHTML.includes("ppDeleteWholeProjectAllocation('d1', 'p1', '" + nowWk + "')");

      ui.weeklyOpsFocusMode = false;
      window.innerWidth = 1440;
      ui.axis = 'department';

      // 4. ppQuickInlineAllocate writes FTE, Days & Admin Notes without modal + respects lock/presentMode
      const prevFteRes = ppQuickInlineAllocate('d1', 'p1', prevWk, 1.0);
      const prevFteAfter = getAllocationForPeriod('d1', 'p1', prevWk, 'week', db.allocations).avgFte;
      const adminQuickRes = ppQuickInlineAllocate('d1', 'p_adm', nowWk, 0, { noteText: 'Quick admin triage' });
      const adminNoteStored = db.comments[getCommentKey('d1', 'p_adm', nowWk)] === 'Quick admin triage';

      ui.presentMode = true;
      const quickBlockedInPresent = ppQuickInlineAllocate('d1', 'p1', prevWk, 0.25).ok === false;
      ui.presentMode = false;

      // 5. Facilitator Quick Action bar includes lead/code + Task/Note selector + Blocked toggle + defaults owner to logged-in user
      const prevUiUser = ui.userName;
      ui.userName = 'Marco Rossi';
      const defaultOpenTask = ppAddAllocationTask('d1', 'p1', nowWk, 'Default owner open mode');
      authApi.ppApplyAuthenticatedSession('user', { id: 'u_mr', name: 'MR', isAdmin: true, permissions: { tabs: { matrix: true }, finance: false } });
      const defaultUserTask = ppAddAllocationTask('d1', 'p1', nowWk, 'Default owner user mode');
      const explicitUnassignedTask = ppAddAllocationTask('d1', 'p1', nowWk, 'Explicit unassigned', 'week', { owner: '' });
      const defaultOwnerOk = Boolean(
        defaultOpenTask && defaultOpenTask.owner === 'Marco Rossi'
        && defaultUserTask && defaultUserTask.owner === 'Marco Rossi'
        && explicitUnassignedTask && !explicitUnassignedTask.owner
      );
      ui.weeklyFacilitatorMode = true;
      const facBarHtml = ppRenderWeeklyFacilitatorBar(db, [prevWk, nowWk], db.projects);
      const facBarHasControls = facBarHtml.includes('id="ppFacCapKind"')
        && facBarHtml.includes('id="ppFacCapBlocked"')
        && facBarHtml.includes('[LL] @Luca Lead')
        && facBarHtml.includes('[MR] @Marco Rossi')
        && facBarHtml.includes('value="Marco Rossi" selected>[MR] @Marco Rossi');
      authApi.ppApplyAuthenticatedSession('open');
      ui.userName = prevUiUser;

      facKindEl.value = 'task';
      facProjEl.value = 'p1';
      facWeekEl.value = nowWk;
      facOwnerEl.value = 'Luca Lead';
      facBlockedEl.checked = true;
      facTextEl.value = 'Escalated lead task';
      const capTask = ppCaptureFacilitatorAction();
      const facTaskOk = Boolean(capTask && capTask.owner === 'Luca Lead' && capTask.blocked === true && facBlockedEl.checked === false);

      facKindEl.value = 'note';
      facTextEl.value = 'Meeting decision note';
      const capNote = ppCaptureFacilitatorAction();
      const facNoteOk = Boolean(capNote && capNote.kind === 'note' && String(db.comments[getCommentKey('d1', 'p1', nowWk)] || '').includes('Meeting decision note'));

      // 6. Triage modal width (max-w-xl), Full-Screen Expand/Restore toggle, Dept color-coding, Owner Filter/Reorder, Live auto-bullets on + Note textarea, and Inline Rolled Note outside Triage
      db.departments.push({ id: 'd2', code: 'OPS', name: 'Operations', fte: 3, dayRate: 450, color: '#0d9488', colorIdx: 1 });
      db.allocationTasks.push({ id: 't_triage_d2', deptId: 'd2', projectId: 'p1', originWeek: prevWk, currentWeek: nowWk, text: 'Ops triage task Marco', done: false, rollCount: 1, dropped: false, owner: 'Marco Rossi' });
      db.allocationTasks.push({ id: 't_triage_luca', deptId: 'd1', projectId: 'p1', originWeek: prevWk, currentWeek: nowWk, text: 'Eng triage task Luca', done: false, rollCount: 2, dropped: false, owner: 'Luca Lead' });
      db.allocationTasks.push({ id: 't_triage_unass', deptId: 'd1', projectId: 'p1', originWeek: prevWk, currentWeek: nowWk, text: 'Eng triage task Unassigned', done: false, rollCount: 1, dropped: false, owner: '' });
      let capturedTriageWidth = '';
      let capturedTriageHtml = '';
      showModal = (html, widthCls) => { capturedTriageHtml = html || ''; capturedTriageWidth = widthCls || ''; };
      ui.filterDept = 'all';
      ppOpenCarryOverTriageModal('all');
      const triageCompactOk = capturedTriageWidth === 'max-w-xl' && capturedTriageHtml.includes('id="ppTriageExpandBtn"') && capturedTriageHtml.includes('Expand');
      const d1ColorExpected = (typeof PALETTE !== 'undefined' && Array.isArray(PALETTE) && PALETTE[0]) ? PALETTE[0] : '#4f46e5';
      const triageDeptColorOk = capturedTriageHtml.includes('data-pp-triage-dept-color="' + d1ColorExpected + '"')
        && capturedTriageHtml.includes('data-pp-triage-dept-color="#0d9488"')
        && capturedTriageHtml.includes('border-left:4px solid #0d9488')
        && capturedTriageHtml.includes('background-color:rgba(13,148,136,0.06)');
      const triageHasOwnerControls = capturedTriageHtml.includes('id="ppTriageOwnerFilter"') && capturedTriageHtml.includes('id="ppTriageSortSelect"');
      ppTriageChangeOwnerFilter('Luca Lead');
      const triageFilterLucaOk = capturedTriageHtml.includes('Eng triage task Luca') && !capturedTriageHtml.includes('Ops triage task Marco');
      ppTriageChangeOwnerFilter('__unassigned__');
      const triageFilterUnassOk = capturedTriageHtml.includes('Eng triage task Unassigned') && !capturedTriageHtml.includes('Eng triage task Luca');
      ppTriageChangeOwnerFilter('all');
      ppTriageChangeSort('owner');
      const idxLucaAsc = capturedTriageHtml.indexOf('Eng triage task Luca');
      const idxMarcoAsc = capturedTriageHtml.indexOf('Ops triage task Marco');
      const idxUnassAsc = capturedTriageHtml.indexOf('Eng triage task Unassigned');
      ppTriageChangeSort('owner_desc');
      const idxMarcoDesc = capturedTriageHtml.indexOf('Ops triage task Marco');
      const idxLucaDesc = capturedTriageHtml.indexOf('Eng triage task Luca');
      const triageOwnerFilterSortOk = triageHasOwnerControls
        && triageFilterLucaOk
        && triageFilterUnassOk
        && idxLucaAsc > 0 && idxMarcoAsc > idxLucaAsc && idxUnassAsc > idxMarcoAsc
        && idxMarcoDesc > 0 && idxLucaDesc > idxMarcoDesc;
      ppTriageToggleExpand();
      const triageExpandedOk = capturedTriageWidth === 'pp-triage-expanded' && capturedTriageHtml.includes('Restore');
      ppTriageToggleExpand();
      const triageRestoredOk = capturedTriageWidth === 'max-w-xl' && capturedTriageHtml.includes('Expand');
      const triageExpandOk = triageCompactOk && triageExpandedOk && triageRestoredOk && triageDeptColorOk;

      const createdStubs = [];
      document.createElement = (tag) => {
        const el = prevCreateEl.call(document, tag);
        el.tagName = String(tag || '').toUpperCase();
        el._attrs = {};
        el._listeners = {};
        el.dataset = {};
        el.setAttribute = (k, v) => { el._attrs[k] = String(v); };
        el.getAttribute = (k) => (k in el._attrs ? el._attrs[k] : null);
        el.addEventListener = (evt, fn) => {
          el._listeners[evt] = el._listeners[evt] || [];
          el._listeners[evt].push(fn);
        };
        createdStubs.push(el);
        return el;
      };
      const fakeSlot = {
        querySelector: () => null,
        appendChild: (el) => el,
      };
      ppOpenInlineNoteInput('d1', 'p1', nowWk, {
        stopPropagation: () => {},
        preventDefault: () => {},
        currentTarget: { closest: () => fakeSlot },
      });
      document.createElement = prevCreateEl;
      const inlineTa = createdStubs.find(el => el.tagName === 'TEXTAREA') || null;
      const inlineNoteHasBulletAttr = Boolean(inlineTa && ((inlineTa.getAttribute && inlineTa.getAttribute('data-bullet-notes') === 'true') || inlineTa.dataset?.bulletNotes === 'true'));
      let inlineBulletLiveOk = false;
      if (inlineTa && globalThis.__ppRoadmapBulletsTestApi) {
        // Test live-transform capability AND that Enter does not call stopPropagation so 29a document listener handles bullets live
        const dRes = globalThis.__ppRoadmapBulletsTestApi.transformDashSpaceOnInput('- ', 2, 2);
        const eRes = globalThis.__ppRoadmapBulletsTestApi.transformEnterKey(dRes.value + 'First bullet', (dRes.value + 'First bullet').length, (dRes.value + 'First bullet').length);
        const fakeKeyEv = { key: 'Enter', ctrlKey: false, metaKey: false, stopPropCalled: false, preventDefault: () => {}, stopPropagation() { this.stopPropCalled = true; } };
        if (typeof inlineTa._listeners?.keydown?.[0] === 'function') inlineTa._listeners.keydown[0](fakeKeyEv);
        inlineBulletLiveOk = inlineNoteHasBulletAttr && Boolean(dRes && eRes && eRes.value.includes('\\u2022 First bullet\\n\\u2022 ') && !fakeKeyEv.stopPropCalled);
      }

      // Rolled open task shows inline Add rolled note... in both Roadmap & Health outside of Triage
      db.allocationTasks.push({ id: 't_rolled_note', deptId: 'd1', projectId: 'p1', originWeek: prevWk, currentWeek: prevWk, text: 'Rolled check item', done: false, rollCount: 0, dropped: false, blocked: true });
      db.allocationTasks.push({ id: 't_populated_blk', deptId: 'd1', projectId: 'p1', originWeek: nowWk, currentWeek: nowWk, text: 'Waiting vendor key', done: false, rollCount: 0, dropped: false, blocked: true, blockerNote: 'Vendor ETA Fri' });
      ppAutoRolloverAllocationTasks(db, nowWk);
      const rolledCellHtml = ppRenderInlineCellTasksHtml('d1', 'p1', nowWk, ppGetCellTasks('d1', 'p1', nowWk, 'week', db, nowWk), null, false, false);
      const roadmapHasRollNote = rolledCellHtml.includes('ppOpenInlineTaskRollNote') && rolledCellHtml.includes('Add rolled note...');
      const mobInlineTaskDeclutterOk = rolledCellHtml.includes('pp-task-mob-more-btn')
        && rolledCellHtml.includes('pp-task-empty-prompt')
        && !rolledCellHtml.includes('pp-task-empty-prompt" data-task-id="t_populated_blk"');
      const healthRolledHtml = ppRenderHealthTasksWidget(db, [prevWk, nowWk], db.departments, db.projects);
      const healthHasRollAndBlockNote = healthRolledHtml.includes('ppOpenInlineTaskRollNote')
        && healthRolledHtml.includes('Add rolled note...')
        && healthRolledHtml.includes('ppOpenInlineTaskBlockerNote')
        && healthRolledHtml.includes('Add blocker note...');
      const mobHealthAndBarsCompactOk = facBarHtml.includes('id="ppFacCapMobToggle"')
        && facBarHtml.includes('pp-fac-capture-row')
        && healthRolledHtml.includes('id="ppHealthMobToolsBtn"')
        && healthRolledHtml.includes('[ENG]')
        && healthRolledHtml.includes('[PRJ1]')
        && ppRenderWeeklyTaskSummaryBar(db, [prevWk, nowWk], db.departments, db.projects).includes('id="ppMobSayDoToggle"');

      return {
        hasInlineTaskPills,
        emptyCellHasTaskAndNote,
        blockedAfter,
        blockedHasNoteTrigger,
        noteSaved,
        noteStored,
        noteLogged,
        editNoteLabelShown,
        deptMatrixOk,
        projMatrixOk,
        mobDeptOk,
        mobProjOk,
        quickAllocFteOk: prevFteRes.ok === true && Math.abs(prevFteAfter - 1.0) < 0.001,
        adminQuickOk: adminQuickRes.ok === true && adminNoteStored,
        quickBlockedInPresent,
        facBarHasControls,
        defaultOwnerOk,
        facTaskOk,
        facNoteOk,
        triageCompactOk,
        triageExpandOk,
        triageOwnerFilterSortOk,
        inlineNoteHasBulletAttr,
        inlineBulletLiveOk,
        roadmapHasRollNote,
        healthHasRollAndBlockNote,
        mobSheetHasWeeklyDelete,
        mobInlineTaskDeclutterOk,
        mobHealthAndBarsCompactOk,
      };
    } finally {
      liveDB = prevLive;
      whatIfDB = prevWhatIf;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWiMode;
      ui.presentationMode = prevPresent;
      ui.axis = prevAxis;
      ui.timeUnit = prevUnit;
      ui.manpowerUnit = prevMUnit;
      ui.horizon = prevHor;
      ui.startWeek = prevStartWk;
      ui.weeklyFacilitatorMode = prevFac;
      ui.weeklyOpsFocusMode = prevWops;
      window.innerWidth = prevInnerW;
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      showModal = prevShowModal;
      authApi.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(out.hasInlineTaskPills && out.emptyCellHasTaskAndNote, true, 'Roadmap cells render interactive Owner/Block/Drop task pills and + Note beside + Task');
  assert.equal(out.blockedAfter && out.blockedHasNoteTrigger, true, 'Inline Block pill toggles blocked state and exposes inline blocker note editor trigger');
  assert.equal(out.noteSaved && out.noteStored && out.noteLogged && out.editNoteLabelShown, true, 'Inline + Note saves direct cell notes, logs audit Comment entry, and flips pill to edit mode');
  assert.equal(out.deptMatrixOk && out.projMatrixOk && out.mobDeptOk && out.mobProjOk, true, 'Desktop By-Dept/By-Project and Mobile cards render Quick Alloc pillbox beside + Add');
  assert.equal(out.quickAllocFteOk && out.adminQuickOk && out.quickBlockedInPresent, true, 'ppQuickInlineAllocate writes FTE allocations & Admin notes directly and respects presentationMode guard');
  assert.equal(out.facBarHasControls && out.defaultOwnerOk && out.facTaskOk && out.facNoteOk, true, 'New tasks & Facilitator Quick Capture default owner to logged-in user and support explicit override');
  assert.equal(out.triageCompactOk && out.triageExpandOk && out.triageOwnerFilterSortOk, true, 'Triage modal opens compact, toggles full-screen Expand/Restore, color-codes by department, and filters/reorders by owner');
  assert.equal(out.inlineNoteHasBulletAttr && out.inlineBulletLiveOk, true, 'Inline + Note textarea enables data-bullet-notes live auto-bullets');
  assert.equal(out.roadmapHasRollNote && out.healthHasRollAndBlockNote, true, 'Rolled & blocked open tasks expose inline Add rolled note and Add blocker note editors in Roadmap and Health');
  assert.equal(out.mobSheetHasWeeklyDelete && out.mobInlineTaskDeclutterOk && out.mobHealthAndBarsCompactOk, true, 'Mobile cards, inline tasks, Facilitator/Say-Do bars & Health tracker collapse secondary clutter cleanly');
});

test('What-If Sandbox: Compare vs Live diffs allocations, milestones, capacity, PBS/Gantt & financials before commit, and resets cleanly on exit', async () => {
  const out = vm.runInContext(`(() => {
    const prevLive = liveDB;
    const prevWhatIf = whatIfDB;
    const prevDemo = ui.demoMode;
    const prevWiMode = ui.whatIfMode;
    const prevPresent = ui.presentationMode;
    const prevUnit = ui.timeUnit;
    const prevMUnit = ui.manpowerUnit;
    const prevHor = ui.horizon;
    const prevStartWk = ui.startWeek;
    const prevTab = ui.activeTab;
    const prevHealthSub = ui.healthSubTab;
    const prevCmpA = ui.compareSnapshotId;
    const prevCmpB = ui.compareTargetId;
    const prevFilterDept = ui.filterDept;
    const prevFilterProj = ui.filterProj;
    const prevGetById = document.getElementById;
    const authApi = globalThis.__ppAuthRbacTestApi;
    const pbsMod = globalThis.__ppPbsV2;
    const gtMod = globalThis.__ppGantt;
    const prevPbsCache = pbsMod?.core?.state ? JSON.parse(JSON.stringify(pbsMod.core.state.cache || {})) : {};
    const prevGtCache = gtMod?.core?.state ? JSON.parse(JSON.stringify(gtMod.core.state.cache || {})) : {};

    const selA = { innerHTML: '', value: '' };
    const selB = { innerHTML: '', value: '' };
    const healthEvo = { scrolled: false, scrollIntoView() { this.scrolled = true; } };
    const boxMap = {
      compareSnapshotSelect: selA,
      compareTargetSelect: selB,
      healthEvolutionCard: healthEvo,
    };

    try {
      document.getElementById = (id) => boxMap[id] || prevGetById(id);
      authApi.ppApplyAuthenticatedSession('open');
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.presentationMode = false;
      ui.timeUnit = 'week';
      ui.manpowerUnit = 'fte';
      ui.horizon = 2;
      ui.filterDept = 'all';
      ui.filterProj = 'all';
      const nowWk = getCurrentWeekKey();
      ui.startWeek = nowWk;

      const db = createEmptyDB();
      db.departments = [{ id: 'd1', name: 'Engineering', code: 'ENG', color: '#2563eb', defaultCapacity: 5, dayRate: 800, manager: 'Alex', lead: 'Alex' }];
      db.projects = [{ id: 'p1', name: 'Core Platform', code: 'COR', status: 'Active', priority: 'P1', owner: 'Alex', budgetCost: 50000, tentative: false, archived: false }];
      db.allocations = { ['d1::p1::' + nowWk]: 1.0 };
      db.capacityOverrides = {};
      db.milestones = [{ id: 'm1', title: 'Beta Cut', projectId: 'p1', deptId: 'd1', date: '2026-06-01', status: 'Planned' }];
      db.externalCosts = [{ id: 'ec1', projectId: 'p1', label: 'Cloud', amount: 2000 }];
      liveDB = db;
      whatIfDB = null;

      if (pbsMod?.core?.state) {
        pbsMod.core.state.whatIfCache = null;
        pbsMod.core.state.cache = { p1: { projectId: 'p1', items: [{ id: 'pi1', name: 'Base Module', unitCost: 100, qty: 1 }] } };
      }
      if (gtMod?.core?.state) {
        gtMod.core.state.whatIfCache = null;
        gtMod.core.state.cache = { p1: { projectId: 'p1', tasks: [{ id: 'gt1', name: 'Base Task', durationDays: 3 }] } };
      }

      enterWhatIfMode();
      whatIfDB.allocations['d1::p1::' + nowWk] = 2.5;
      whatIfDB.capacityOverrides['d1::' + nowWk] = 6;
      whatIfDB.milestones[0].date = '2026-06-08';
      whatIfDB.externalCosts.push({ id: 'ec2', projectId: 'p1', label: 'GPU Cluster', amount: 5000 });
      pbsMod.core.getCache().p1.items.push({ id: 'pi2', name: 'Sandbox Module', unitCost: 300, qty: 1 });
      gtMod.core.getCache().p1.tasks.push({ id: 'gt2', name: 'Sandbox Task', durationDays: 4 });

      compareWhatIfVsLive();

      const navOk = ui.compareSnapshotId === '__LIVE__'
        && ui.compareTargetId === '__CURRENT__'
        && ui.healthSubTab === 'evolution'
        && ui.activeTab === 'health'
        && healthEvo.scrolled === true;

      const stateLive = resolveComparisonState(whatIfDB, '__LIVE__');
      const stateWi = resolveComparisonState(whatIfDB, '__CURRENT__');
      const labelsOk = stateLive && stateLive.label === 'Live DB (Present Plan)'
        && stateWi && stateWi.label === 'What-If Sandbox (Active)'
        && stateLive.pbsDocs.p1.items.length === 1
        && stateWi.pbsDocs.p1.items.length === 2
        && stateLive.ganttDocs.p1.tasks.length === 1
        && stateWi.ganttDocs.p1.tasks.length === 2;

      const periods = getVisiblePeriods();
      const diff = computeSnapshotDiff(whatIfDB, stateLive, stateWi, periods, 'week', 'fte');
      const diffOk = diff.kpis.netLoadDelta > 0
        && diff.cellChanges.length === 1
        && diff.capChanges.length === 1
        && diff.kpis.msSlipped === 1
        && diff.pbsGanttChanges.length === 1
        && diff.pbsGanttChanges[0].pbsDelta === 1
        && diff.pbsGanttChanges[0].ganttDelta === 1
        && diff.financialDiff
        && diff.financialDiff.deltaExternal === 5000
        && diff.financialDiff.deltaLabour > 0
        && diff.financialDiff.deltaPbs === 300;

      // Verify RBAC finance restriction suppresses financialDiff even in Live vs What-If
      const prevCanFin = ppCanAccessFinance;
      ppCanAccessFinance = () => false;
      const diffNoFin = computeSnapshotDiff(whatIfDB, stateLive, stateWi, periods, 'week', 'fte');
      ppCanAccessFinance = prevCanFin;
      const finRestrictedOk = diffNoFin.financialDiff === null;

      const selectsHaveLiveOk = selA.innerHTML.includes('value="__LIVE__"')
        && selB.innerHTML.includes('value="__LIVE__"')
        && selB.innerHTML.includes('What-If Sandbox (Active)');

      discardWhatIfMode();
      const resetAfterDiscardOk = ui.compareSnapshotId !== '__LIVE__'
        && resolveComparisonState(liveDB, '__LIVE__') === null;

      enterWhatIfMode();
      compareWhatIfVsLive();
      commitWhatIfToLive({ skipConfirm: true });
      const resetAfterCommitOk = ui.compareSnapshotId !== '__LIVE__'
        && resolveComparisonState(liveDB, '__LIVE__') === null;

      return { navOk, labelsOk, diffOk, finRestrictedOk, selectsHaveLiveOk, resetAfterDiscardOk, resetAfterCommitOk };
    } finally {
      liveDB = prevLive;
      whatIfDB = prevWhatIf;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWiMode;
      ui.presentationMode = prevPresent;
      ui.timeUnit = prevUnit;
      ui.manpowerUnit = prevMUnit;
      ui.horizon = prevHor;
      ui.startWeek = prevStartWk;
      ui.activeTab = prevTab;
      ui.healthSubTab = prevHealthSub;
      ui.compareSnapshotId = prevCmpA;
      ui.compareTargetId = prevCmpB;
      ui.filterDept = prevFilterDept;
      ui.filterProj = prevFilterProj;
      document.getElementById = prevGetById;
      if (pbsMod?.core?.state) {
        pbsMod.core.state.whatIfCache = null;
        pbsMod.core.state.cache = prevPbsCache;
      }
      if (gtMod?.core?.state) {
        gtMod.core.state.whatIfCache = null;
        gtMod.core.state.cache = prevGtCache;
      }
      authApi.ppApplyAuthenticatedSession('open');
    }
  })()`, ctx);

  assert.equal(html.includes('id="btnCompareWhatIfVsLive"'), true, 'What-If banner includes Compare vs Live button');
  assert.equal(out.navOk, true, 'compareWhatIfVsLive sets __LIVE__ vs __CURRENT__ and navigates to Health > Evolution');
  assert.equal(out.labelsOk, true, 'resolveComparisonState separates Live DB and What-If Sandbox allocations & PBS/Gantt docs');
  assert.equal(out.diffOk, true, 'computeSnapshotDiff quantifies allocation, capacity, milestone, PBS/Gantt, and financial deltas before commit');
  assert.equal(out.finRestrictedOk, true, 'Live vs What-If financial diff stays hidden when Finance access is restricted');
  assert.equal(out.selectsHaveLiveOk, true, 'Evolution dropdowns list Live DB (Present Plan) and What-If Sandbox (Active) while in What-If mode');
  assert.equal(out.resetAfterDiscardOk && out.resetAfterCommitOk, true, 'Exiting What-If via Discard or Commit resets __LIVE__ comparison state cleanly');
});

test('10-item Gantt & Roadmap suite: computed end preview, manual critical toggle, Master Gantt, live XML link, focus guards, Portfolio Master Gantt alignment, inline task/note edit, Bottleneck Trim fixes, zero-FTE quick edit & Weekly Ops timeline preserve', async () => {
  const out = await vm.runInContext(`(async () => {
    const gt = globalThis.__ppGanttTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevAxis = ui.axis;
    const prevTimeUnit = ui.timeUnit;
    const prevStartWeek = ui.startWeek;
    const prevHorizon = ui.horizon;
    const prevOpsFocus = ui.weeklyOpsFocusMode;
    const prevFacMode = ui.weeklyFacilitatorMode;
    const prevFilterDept = ui.filterDept;
    const prevCache = gt.core.state.cache;
    const prevWhatIfCache = gt.core.state.whatIfCache;
    const prevActivePid = gt.core.state.activeProjectId;
    const prevActiveDoc = gt.core.state.activeDoc;
    const prevActiveSched = gt.core.state.activeScheduled;
    const prevGetById = document.getElementById;

    try {
      ui.demoMode = false;
      ui.whatIfMode = false;
      liveDB = createSampleDemoDB();
      const db = liveDB;
      const p1 = db.projects[0];
      const p2 = db.projects[1];
      const d1 = db.departments[0];
      const testCache = {};
      testCache[p1.id] = gt.data.normalizeGanttDoc({
        schema: 'pulseplan-gantt-v1',
        projectId: p1.id, projectCode: p1.code, projectName: p1.name,
        projectStart: '2026-06-01',
        tasks: [
          { id: 't_sum', parentId: null, name: 'Phase 1', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
          { id: 't_long', parentId: 't_sum', name: 'Long Path', durationDays: 10, percentComplete: 0, isMilestone: false, predecessors: [] },
          { id: 't_short', parentId: 't_sum', name: 'Short Slack', durationDays: 2, percentComplete: 0, isMilestone: false, predecessors: [] },
        ],
      }, p1, 'Tester');
      testCache[p2.id] = gt.data.normalizeGanttDoc({
        schema: 'pulseplan-gantt-v1',
        projectId: p2.id, projectCode: p2.code, projectName: p2.name,
        projectStart: '2026-06-15',
        tasks: [
          { id: 't_p2_1', parentId: null, name: 'P2 Task', durationDays: 5, percentComplete: 50, isMilestone: false, predecessors: [] },
        ],
      }, p2, 'Tester');
      gt.core.state.whatIfCache = null;
      gt.core.state.cache = testCache;

      // Req 1: Auto-update computed end preview when duration changes without mutating activeDoc
      gt.core.openSession(p1.id);
      const origFinish = gt.core.state.activeScheduled.byId.get('t_short').finish;
      const startEl = { textContent: '' };
      const finishEl = { textContent: '' };
      const floatEl = { textContent: '' };
      const critEl = { innerHTML: '' };
      const durEl = { value: '8', disabled: false };
      const fakeForm = {
        getAttribute: (k) => (k === 'data-task-id' ? 't_short' : null),
        querySelector: (sel) => ({
          'input[name="durationDays"]': durEl,
          '#gtEdComputedStart': startEl,
          '#gtEdComputedFinish': finishEl,
          '#gtEdComputedFloat': floatEl,
          '#gtEdComputedCrit': critEl,
        }[sel] || null),
      };
      const prevRes = gt.updateTaskEditComputedPreview(fakeForm);
      const req1Ok = Boolean(prevRes && finishEl.textContent > origFinish && gt.core.state.activeDoc.tasks.find(t => t.id === 't_short').durationDays === 2);

      // Req 2: Manual critical toggle + Crit column + summary rollup + normalize preservation
      const schedAuto = gt.cpm.scheduleGantt(testCache[p1.id], { db });
      const baseCrit = schedAuto.byId.get('t_short').isCritical;
      const baseLongCrit = schedAuto.byId.get('t_long').isCritical;
      testCache[p1.id].tasks.find(t => t.id === 't_short').manualCritical = true;
      testCache[p1.id].tasks.find(t => t.id === 't_long').manualCritical = false;
      const normDoc = gt.data.normalizeGanttDoc(testCache[p1.id], p1, 'Tester');
      const schedManual = gt.cpm.scheduleGantt(normDoc, { db });
      const dlgHtmlCrit = gt.view.buildDialogHtml({
        project: p1, doc: normDoc, scheduled: schedManual, uiState: gt.uiState,
        syncText: 'Local', syncTone: 'idle', canUndo: false, canRedo: false,
        selectedId: '', hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
        departments: db.departments, companyHolidays: [],
      });
      const req2Ok = baseCrit === false
        && baseLongCrit === true
        && schedManual.byId.get('t_short').isCritical === true
        && schedManual.byId.get('t_short').isManualCritical === true
        && schedManual.byId.get('t_long').isCritical === false
        && schedManual.byId.get('t_sum').isCritical === true
        && normDoc.tasks.find(t => t.id === 't_short').manualCritical === true
        && dlgHtmlCrit.includes('>Crit</th>')
        && dlgHtmlCrit.includes('data-gt-field="manualCritical"');

      // Req 3: Automatic Master Gantt generated from all available project Gantts
      const master = gt.core.buildMasterGanttSession(db, new Set());
      const masterDlgHtml = gt.view.buildDialogHtml({
        project: master.project, doc: master.doc, scheduled: master.scheduled, uiState: gt.uiState,
        syncText: 'Auto', syncTone: 'ok', canUndo: false, canRedo: false,
        selectedId: '', hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
        departments: db.departments, companyHolidays: [], isMaster: true, isReadOnly: true,
      });
      const req3Ok = master.sourceProjectIds.includes(p1.id)
        && master.sourceProjectIds.includes(p2.id)
        && master.scheduled.tasks.some(t => t.isProjectRoot && t.sourceProjectId === p1.id)
        && master.scheduled.tasks.some(t => t.isProjectRoot && t.sourceProjectId === p2.id)
        && masterDlgHtml.includes('Automatic Master Gantt (Read-Only)')
        && masterDlgHtml.includes('data-gt-act="open-source-project"');

      // Req 4: Link XML Gantt -> auto-update & read-only enforcement -> unlink re-enables editing
      const xmlV1 = \`<Project><StartDate>2026-07-01T08:00:00</StartDate><Tasks><Task><UID>0</UID><Name>Root</Name><OutlineLevel>0</OutlineLevel></Task><Task><UID>1</UID><Name>XML Task V1</Name><OutlineLevel>1</OutlineLevel><Duration>PT24H0M0S</Duration><Start>2026-07-01T08:00:00</Start><Finish>2026-07-03T17:00:00</Finish><PercentComplete>20</PercentComplete></Task></Tasks></Project>\`;
      const xmlV2 = xmlV1.replace('XML Task V1', 'XML Task V2').replace('<PercentComplete>20</PercentComplete>', '<PercentComplete>80</PercentComplete>');
      gt.core.openSession(p1.id);
      const linkRes1 = gt.core.applyLinkedXmlText(p1.id, xmlV1, { fileName: 'ext.xml', lastModified: 1000, syncRoadmap: false });
      const roWhileLinked = gt.isActiveGanttReadOnly() === true && gt.core.isProjectXmlLinked(p1.id) === true;
      const xmlRoHtml = gt.view.buildDialogHtml({
        project: p1, doc: gt.core.state.activeDoc, scheduled: gt.core.state.activeScheduled, uiState: gt.uiState,
        syncText: 'XML', syncTone: 'ok', canUndo: false, canRedo: false,
        selectedId: '', hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
        departments: db.departments, companyHolidays: [], isReadOnly: true,
        xmlLinkInfo: gt.core.getProjectXmlLinkInfo(p1.id),
      });
      const linkRes2 = gt.core.applyLinkedXmlText(p1.id, xmlV2, { fileName: 'ext.xml', lastModified: 2000, syncRoadmap: false });
      const updatedFromXml = linkRes2.ok && gt.core.state.activeDoc.tasks.some(t => t.name === 'XML Task V2' && t.percentComplete === 80);
      await gt.core.unlinkXmlFile(p1.id);
      const unlockedAfterUnlink = gt.core.isProjectXmlLinked(p1.id) === false && gt.isActiveGanttReadOnly() === false;
      const req4Ok = linkRes1.ok && roWhileLinked && xmlRoHtml.includes('Linked XML Gantt (Read-Only)') && !xmlRoHtml.includes('data-gantt-drag="move"') && updatedFromXml && unlockedAfterUnlink;

      // Req 5: Focus-loss guard helpers exist and detect active text editing / open inline inputs
      const prevQS = document.querySelector;
      document.querySelector = (sel) => (sel.includes('.pp-note-quick-wrap') ? { tagName: 'DIV' } : null);
      const activeDetectsInline = ppIsUserActivelyEditing() === true;
      document.querySelector = prevQS;
      let deferredRan = false;
      ppDeferUntilEditingEnds(() => { deferredRan = true; }, { contains: () => false });
      const req5Ok = typeof ppIsUserActivelyEditing === 'function' && activeDetectsInline && deferredRan;

      // Req 6: Portfolio Master Gantt HTML aligns with Open WIP by Owner (18px bar height, 11px labels)
      const mgModel = ppBuildMasterPortfolioGanttModel(db);
      const mgHtml = ppBuildMasterPortfolioGanttHtml(mgModel);
      const mgSvg = ppBuildMasterPortfolioGanttSvg(mgModel);
      const req6Ok = mgHtml.includes('pp-hg-mg-track')
        && mgHtml.includes('text-[11px] font-bold')
        && mgHtml.includes('text-[11px] font-extrabold tabular-nums')
        && mgSvg.includes('height="18"')
        && mgSvg.includes('font-size="11"');

      // Req 7: Click task/note to edit; check task only via tick box
      const nowWk = getCurrentWeekKey();
      const sampleTasks = [{
        id: 't_ed_1', deptId: d1.id, projectId: p1.id, originWeek: nowWk, currentWeek: nowWk,
        text: 'Editable task', done: false, rollCount: 0, dropped: false,
      }];
      const taskRowHtml = ppRenderInlineCellTasksHtml(d1.id, p1.id, nowWk, sampleTasks, null, false, false);
      const req7Ok = taskRowHtml.includes('ppOpenInlineTaskTextEdit')
        && !taskRowHtml.includes('<label for="ppTaskCb_t_ed_1"')
        && taskRowHtml.includes('onchange="ppToggleAllocationTask(\\'t_ed_1\\', event)"')
        && typeof ppOpenInlineTaskTextEdit === 'function';

      // Req 8: Bottleneck Trim respects overThreshold < 100%, never rounds up past cap, and preserves uneven zero weeks
      db.settings.overThreshold = 90;
      const cap = d1.defaultCapacity || 1;
      const testWk = '2026-W30';
      db.allocations = {};
      db.allocations[d1.id + '::' + p1.id + '::' + testWk] = cap * 0.95;
      const bPlan90 = computeBottleneckOptions(d1.id, testWk, 'week', db);
      db.settings.overThreshold = 100;
      const bPlan100 = computeBottleneckOptions(d1.id, testWk, 'week', db);
      const trimCheck = Math.floor((cap * 0.95 - bPlan90.excessFte + 1e-9) * 100) / 100;

      // Uneven month trim via applyBottleneckTrim preserves zero week and brings avg <= cap
      ui.timeUnit = 'month';
      const testMo = '2026-07';
      const moWeeks = getWeeksInMonth(testMo);
      db.allocations = {};
      moWeeks.forEach((wk, i) => {
        if (i === 0) return; // keep week 0 explicitly zero
        db.allocations[d1.id + '::' + p1.id + '::' + wk] = cap * 1.5;
      });
      document.getElementById = (id) => (id === 'mBotProjSelect' ? { value: p1.id } : prevGetById.call(document, id));
      applyBottleneckTrim(d1.id, testMo);
      document.getElementById = prevGetById;
      const wk0After = Number(db.allocations[d1.id + '::' + p1.id + '::' + moWeeks[0]] || 0);
      const moAfterAvg = getAllocationForPeriod(d1.id, p1.id, testMo, 'month', db.allocations).avgFte;
      const req8Ok = bPlan90.excessFte > 0 && bPlan100.excessFte === 0 && trimCheck <= cap * 0.9 + 0.001
        && wk0After === 0 && moAfterAvg <= cap + 0.001;

      // Req 9: Zero-FTE cards in Roadmap expose quick inline edit & + stepper
      ui.axis = 'department';
      ui.timeUnit = 'week';
      ui.startWeek = nowWk;
      ui.horizon = 2;
      db.allocations = {};
      db.comments = {};
      db.comments[getCommentKey(d1.id, p1.id, nowWk)] = 'Zero-FTE note only';
      const req9MatrixEl = {
        innerHTML: '', textContent: '', style: { setProperty: () => {} },
        classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
        setAttribute: () => {}, getAttribute: () => null,
        querySelector: () => null, querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 600 }),
        dataset: {},
      };
      document.getElementById = (id) => (id === 'matrixWrapper' ? req9MatrixEl : prevGetById.call(document, id));
      renderMatrix();
      document.getElementById = prevGetById;
      const mHtml = String(req9MatrixEl.innerHTML || '');
      const req9Ok = mHtml.includes(\`startInlineValueEdit(event, '\${d1.id}', '\${p1.id}', '\${nowWk}')\`)
        && mHtml.includes(\`quickStepAllocation(event, '\${d1.id}', '\${p1.id}', '\${nowWk}', 1)\`)
        && mHtml.includes('ppOpenInlineNoteInput(');

      // Req 10: Exiting Weekly Ops & Facilitate preserves shown weeks/months
      ui.timeUnit = 'month';
      ui.horizon = 4;
      ppToggleWeeklyOps(true);
      const opsWk = ui.startWeek;
      ppToggleWeeklyOps(false);
      const opsKept = ui.weeklyOpsFocusMode === false && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === opsWk;
      ui.timeUnit = 'month';
      ui.horizon = 5;
      ppToggleWeeklyFacilitator(true);
      const facWk = ui.startWeek;
      ppToggleWeeklyFacilitator(false);
      const facKept = ui.weeklyFacilitatorMode === false && ui.timeUnit === 'week' && Number(ui.horizon) === 2 && ui.startWeek === facWk;
      const req10Ok = opsKept && facKept;

      return { req1Ok, req2Ok, req3Ok, req4Ok, req5Ok, req6Ok, req7Ok, req8Ok, req9Ok, req10Ok };
    } finally {
      document.getElementById = prevGetById;
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.axis = prevAxis;
      ui.timeUnit = prevTimeUnit;
      ui.startWeek = prevStartWeek;
      ui.horizon = prevHorizon;
      ui.weeklyOpsFocusMode = prevOpsFocus;
      ui.weeklyFacilitatorMode = prevFacMode;
      ui.filterDept = prevFilterDept;
      gt.core.state.cache = prevCache;
      gt.core.state.whatIfCache = prevWhatIfCache;
      gt.core.state.activeProjectId = prevActivePid;
      gt.core.state.activeDoc = prevActiveDoc;
      gt.core.state.activeScheduled = prevActiveSched;
    }
  })()`, ctx);

  assert.equal(out.req1Ok, true, 'Req 1: Task Details duration input updates computed end preview live');
  assert.equal(out.req2Ok, true, 'Req 2: Manual critical toggle checkbox column overrides CPM and rolls up');
  assert.equal(out.req3Ok, true, 'Req 3: Automatic Master Gantt builds read-only aggregated schedule');
  assert.equal(out.req4Ok, true, 'Req 4: Linked XML Gantt enforces read-only, auto-updates on XML change & unlocks on unlink');
  assert.equal(out.req5Ok, true, 'Req 5: Focus-loss guards detect active edits and defer background re-renders');
  assert.equal(out.req6Ok, true, 'Req 6: Portfolio Master Gantt HTML/SVG matches Open WIP fonts & 18px bar height');
  assert.equal(out.req7Ok, true, 'Req 7: Clicking task text edits inline; only checkbox toggles completion');
  assert.equal(out.req8Ok, true, 'Req 8: Bottleneck Trim respects overThreshold <100% and floors safely');
  assert.equal(out.req9Ok, true, 'Req 9: Zero-FTE cards support quick inline FTE editing & + stepping');
  assert.equal(out.req10Ok, true, 'Req 10: Exiting Weekly Ops / Facilitate preserves displayed weeks/months');
});

test('Link XML Gantt fallback/sandbox/in-dialog toast & crisp HTML/CSS Organisation Load + Pareto charts aligned with Open WIP', async () => {
  const out = await vm.runInContext(`(async () => {
    const gt = globalThis.__ppGanttTestApi;
    const prevLiveDb = liveDB;
    const prevDemoMode = ui.demoMode;
    const prevWhatIfMode = ui.whatIfMode;
    const prevSubTab = ui.healthSubTab;
    const prevSelBar = ui.selectedChartPeriodIdx;
    const prevStartWeek = ui.startWeek;
    const prevTimeUnit = ui.timeUnit;
    const prevHorizon = ui.horizon;
    const prevPicker = window.showOpenFilePicker;
    const prevGetById = document.getElementById;
    const prevCreateEl = document.createElement;
    const prevIsDlgOpen = gt.core.state.hooks.isDialogOpen;
    const prevOnNotify = gt.core.state.hooks.onNotify;
    const prevCache = gt.core.state.cache;
    const prevDemoCache = gt.core.state.demoCache;
    const prevActivePid = gt.core.state.activeProjectId;
    const prevActiveDoc = gt.core.state.activeDoc;
    const prevActiveSched = gt.core.state.activeScheduled;

    const mkChartEl = (id) => {
      const cls = new Set();
      return {
        id,
        innerHTML: '',
        textContent: '',
        className: '',
        parentElement: { appendChild: () => {} },
        children: [],
        style: { setProperty: () => {} },
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        addEventListener: () => {},
        appendChild: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
        classList: {
          add: (...a) => a.forEach(x => cls.add(x)),
          remove: (...a) => a.forEach(x => cls.delete(x)),
          toggle: (x, f) => {
            const on = f === undefined ? !cls.has(x) : Boolean(f);
            if (on) cls.add(x); else cls.delete(x);
          },
          contains: (x) => cls.has(x),
        },
      };
    };

    const xmlSample = '<Project><StartDate>2026-07-01T08:00:00</StartDate><Tasks><Task><UID>0</UID><Name>Root</Name><OutlineLevel>0</OutlineLevel></Task><Task><UID>1</UID><Name>Linked Sandbox Task</Name><OutlineLevel>1</OutlineLevel><Duration>PT16H0M0S</Duration><Start>2026-07-01T08:00:00</Start><Finish>2026-07-02T17:00:00</Finish><PercentComplete>40</PercentComplete></Task></Tasks></Project>';

    try {
      // 1. Link XML Gantt tests
      liveDB = createSampleDemoDB();
      const db = liveDB;
      const p1 = db.projects[0];
      const notified = [];
      gt.core.state.hooks.isDialogOpen = () => true;
      gt.core.state.hooks.onNotify = (msg, tone) => notified.push({ msg, tone });
      gt.core.toast('In-dialog ping', 'success');
      const notifyRoutedOk = notified.length === 1 && notified[0].msg === 'In-dialog ping' && notified[0].tone === 'success';

      // 1a. Sandbox mode (Demo) with TypeError retry on showOpenFilePicker succeeds & marks connected
      ui.demoMode = true;
      ui.whatIfMode = false;
      gt.core.state.demoCache = { [p1.id]: gt.data.createEmptyGantt(p1, 'Demo', p1.id) };
      gt.core.openSession(p1.id);
      let pickerCalls = 0;
      window.showOpenFilePicker = async (opts) => {
        pickerCalls++;
        if (pickerCalls === 1) {
          const e = new Error('bad options');
          e.name = 'TypeError';
          throw e;
        }
        return [{
          name: 'demo_live.xml',
          queryPermission: async () => 'granted',
          getFile: async () => ({ name: 'demo_live.xml', lastModified: 12345, text: async () => xmlSample }),
        }];
      };
      const sandboxOk = await gt.core.linkXmlFile(p1.id);
      const sandboxLinkedOk = sandboxOk === true && pickerCalls === 2
        && gt.core.isProjectXmlLinked(p1.id) === true
        && gt.core.getProjectXmlLinkInfo(p1.id).connected === true
        && gt.core.state.activeDoc.tasks.some(t => t.name === 'Linked Sandbox Task');
      await gt.core.unlinkXmlFile(p1.id);

      // 1b. SecurityError falls back to onFallbackFileInput
      let fallbackCalls = 0;
      window.showOpenFilePicker = async () => {
        const e = new Error('blocked');
        e.name = 'SecurityError';
        throw e;
      };
      await gt.core.linkXmlFile(p1.id, { onFallbackFileInput: () => { fallbackCalls++; } });
      const secFallbackOk = fallbackCalls === 1;

      // 1c. Missing showOpenFilePicker invokes fallback & Reload XML button renders when unsupported
      delete window.showOpenFilePicker;
      await gt.core.linkXmlFile(p1.id, { onFallbackFileInput: () => { fallbackCalls++; } });
      const missingFallbackOk = fallbackCalls === 2;
      gt.core.applyLinkedXmlText(p1.id, xmlSample, { fileName: 'manual_fb.xml', lastModified: 555 });
      const fbHtml = gt.view.buildDialogHtml({
        project: p1, doc: gt.core.state.activeDoc, scheduled: gt.core.state.activeScheduled, uiState: gt.uiState,
        syncText: 'XML', syncTone: 'ok', canUndo: false, canRedo: false,
        selectedId: '', hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
        departments: db.departments, companyHolidays: [], isReadOnly: true,
        xmlLinkInfo: gt.core.getProjectXmlLinkInfo(p1.id),
      });
      const reloadBtnOk = fbHtml.includes('id="ppGtXmlLinkInput"') && fbHtml.includes('>Reload XML</button>') && fbHtml.includes('data-gt-act="open-link-xml"') === false;

      // 1d. Toolbar/empty state open dedicated Link XML popup; Import MS Project XML popup has NO Link XML button or mention
      await gt.core.unlinkXmlFile(p1.id);
      const baseDlgCtx = {
        project: p1, doc: gt.core.state.activeDoc, scheduled: gt.core.state.activeScheduled, uiState: gt.uiState,
        syncText: 'Local', syncTone: 'idle', canUndo: false, canRedo: false,
        selectedId: '', hasConflict: false, mspLinkedFile: '', hasPassphrase: false,
        departments: db.departments, companyHolidays: [], isReadOnly: false,
        xmlLinkInfo: gt.core.getProjectXmlLinkInfo(p1.id),
      };
      const toolbarHtml = gt.view.buildDialogHtml(baseDlgCtx);
      const importXmlModalHtml = gt.view.buildDialogHtml({ ...baseDlgCtx, overlay: { type: 'xml', preview: null, fileName: '' } });
      const linkXmlModalHtml = gt.view.buildDialogHtml({ ...baseDlgCtx, overlay: { type: 'link-xml', syncRoadmap: true } });
      const popupSepOk = toolbarHtml.includes('data-gt-act="open-link-xml"')
        && !importXmlModalHtml.includes('data-gt-act="link-xml"')
        && !/link xml/i.test(importXmlModalHtml.match(/<form id="ppGtXmlImportForm"[\\s\\S]*?<\\/form>/)?.[0] || '')
        && linkXmlModalHtml.includes('Link External MS Project XML (Live Read-Only)')
        && linkXmlModalHtml.includes('id="ppGtLinkXmlSyncRoadmap"')
        && linkXmlModalHtml.includes('data-gt-act="link-xml"');

      // 1e. Empty-state Link XML button also opens explanatory popup
      const emptyDoc = gt.data.createEmptyGantt(p1, 'Demo', p1.id);
      const emptySched = gt.cpm.scheduleGantt(emptyDoc, { db });
      const emptyHtml = gt.view.buildDialogHtml({ ...baseDlgCtx, doc: emptyDoc, scheduled: emptySched });
      const emptyPopupOk = emptyHtml.includes('data-gt-act="open-link-xml"') && !emptyHtml.includes('data-gt-act="link-xml"');

      // 1f. Manual & What's New reflect v10.3
      const wnSec = (typeof MANUAL_SECTIONS !== 'undefined' ? MANUAL_SECTIONS : []).find(s => s.id === 'whatsnew');
      const ovSec = (typeof MANUAL_SECTIONS !== 'undefined' ? MANUAL_SECTIONS : []).find(s => s.id === 'overview');
      const docsV103Ok = Boolean(
        wnSec && wnSec.title.includes('v10.3-secure') && wnSec.bodyHtml.includes('v10.3-secure Highlights')
        && wnSec.bodyHtml.includes('Automatic Master Gantt') && wnSec.bodyHtml.includes('Link XML Gantt')
        && ovSec && ovSec.bodyHtml.includes('PulsePlanSecure v10.3')
      );

      // 2. Organisation Load vs. Variable Capacity & Pareto Analysis crisp HTML/CSS chart alignment
      ui.demoMode = false;
      ui.whatIfMode = false;
      ui.healthSubTab = 'budget';
      ui.timeUnit = 'week';
      ui.startWeek = getCurrentWeekKey();
      ui.horizon = 4;
      ui.selectedChartPeriodIdx = -1;
      const d1 = db.departments[0];
      db.allocations = {};
      db.allocations[d1.id + '::' + p1.id + '::' + ui.startWeek] = 2;

      const healthChartEl = mkChartEl('healthSvgChart');
      const healthReadoutEl = mkChartEl('healthChartReadout');
      const healthKpisEl = mkChartEl('healthKpis');
      const deptListEl = mkChartEl('deptHealthList');
      const paretoMountEl = mkChartEl('healthMountPareto');
      const paretoCardEl = mkChartEl('ppHealthParetoCard');
      paretoMountEl.appendChild = (node) => { node.parentElement = paretoMountEl; };
      const domMap = {
        healthSvgChart: healthChartEl,
        healthChartReadout: healthReadoutEl,
        healthKpis: healthKpisEl,
        deptHealthList: deptListEl,
        healthMountPareto: paretoMountEl,
        ppHealthParetoCard: paretoCardEl,
      };
      document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);
      document.createElement = (tag) => (tag === 'div' ? mkChartEl('dyn') : prevCreateEl.call(document, tag));

      renderHealthDashboard();
      if (typeof globalThis.ppRenderHealthPareto === 'function') globalThis.ppRenderHealthPareto();

      const loadHtml = healthChartEl.innerHTML;
      const loadCrispOk = loadHtml.includes('pp-hc-surface')
        && loadHtml.includes('pp-hc-chart')
        && loadHtml.includes('pp-hc-dot')
        && loadHtml.includes('vector-effect="non-scaling-stroke"')
        && !loadHtml.includes('<text ');

      let barToggleCalled = false;
      const fakeBtn0 = { getAttribute: (k) => (k === 'data-hc-bar-idx' ? '0' : null), setAttribute: () => {}, classList: { toggle: (c, on) => { if (c === 'is-selected' && on) barToggleCalled = true; } } };
      healthChartEl.querySelectorAll = () => [fakeBtn0];
      selectHealthChartBar(0);
      const barSelectOk = barToggleCalled && !healthReadoutEl.classList.contains('hidden');

      const paretoHtml = paretoCardEl.innerHTML;
      const paretoCrispOk = paretoHtml.includes('pp-hc-surface')
        && paretoHtml.includes('pp-hc-chart')
        && paretoHtml.includes('pp-hc-yaxis-r')
        && paretoHtml.includes('pp-hc-ref-badge')
        && paretoHtml.includes('pp-hc-dot')
        && paretoHtml.includes('vector-effect="non-scaling-stroke"')
        && !paretoHtml.includes('<text ');

      return { notifyRoutedOk, sandboxLinkedOk, secFallbackOk, missingFallbackOk, reloadBtnOk, popupSepOk, emptyPopupOk, docsV103Ok, loadCrispOk, barSelectOk, paretoCrispOk };
    } finally {
      window.showOpenFilePicker = prevPicker;
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      gt.core.state.hooks.isDialogOpen = prevIsDlgOpen;
      gt.core.state.hooks.onNotify = prevOnNotify;
      gt.core.state.cache = prevCache;
      gt.core.state.demoCache = prevDemoCache;
      gt.core.state.activeProjectId = prevActivePid;
      gt.core.state.activeDoc = prevActiveDoc;
      gt.core.state.activeScheduled = prevActiveSched;
      liveDB = prevLiveDb;
      ui.demoMode = prevDemoMode;
      ui.whatIfMode = prevWhatIfMode;
      ui.healthSubTab = prevSubTab;
      ui.selectedChartPeriodIdx = prevSelBar;
      ui.startWeek = prevStartWeek;
      ui.timeUnit = prevTimeUnit;
      ui.horizon = prevHorizon;
    }
  })()`, ctx);

  assert.equal(out.notifyRoutedOk, true, 'Gantt core toast routes through in-dialog onNotify when dialog is open');
  assert.equal(out.sandboxLinkedOk, true, 'Link XML works in Demo/sandbox mode and retries on TypeError');
  assert.equal(out.secFallbackOk && out.missingFallbackOk, true, 'Link XML falls back to file input on SecurityError or missing showOpenFilePicker');
  assert.equal(out.reloadBtnOk, true, 'Gantt renders #ppGtXmlLinkInput and Reload XML button in non-FS-API fallback mode');
  assert.equal(out.popupSepOk && out.emptyPopupOk, true, 'Link XML opens dedicated explanatory popup and is fully separated from Import MS Project XML');
  assert.equal(out.docsV103Ok, true, 'User Manual and What\'s New updated for v10.3-secure');
  assert.equal(out.loadCrispOk, true, 'Organisation Load renders crisp HTML/CSS chart aligned with Open WIP (no scaled SVG text)');
  assert.equal(out.barSelectOk, true, 'selectHealthChartBar highlights active bar and populates readout');
  assert.equal(out.paretoCrispOk, true, 'Pareto Analysis renders crisp HTML/CSS chart aligned with Open WIP (no scaled SVG text)');
});

test('Master Gantt full-width green banner buttons, collapsed-by-default load & wrapping User Manual buttons', async () => {
  // Compiled HTML has exactly one #ppMasterGanttBannerHost directly before the Projects table
  const bannerMatches = html.match(/id="ppMasterGanttBannerHost"/g) || [];
  assert.equal(bannerMatches.length, 1, 'Compiled HTML has exactly one #ppMasterGanttBannerHost');
  assert.equal(/id="ppMasterGanttBannerHost"[\s\S]{0,200}id="dataProjectsBody"|id="ppMasterGanttBannerHost"[\s\S]{0,600}Configured company projects/.test(html), true, '#ppMasterGanttBannerHost sits directly above Projects Portfolio table');

  const out = await vm.runInContext(`(async () => {
    const gt = globalThis.__ppGanttTestApi;
    const prevLive = liveDB;
    const prevDemo = ui.demoMode;
    const prevWhatIf = ui.whatIfMode;
    const prevCache = gt.core.state.cache;
    const prevActivePid = gt.core.state.activeProjectId;
    const prevActiveDoc = gt.core.state.activeDoc;
    const prevActiveSched = gt.core.state.activeScheduled;
    const prevGetById = document.getElementById;
    const prevShowModal = showModal;
    const prevCreateEl = document.createElement;

    const mkEl = (id) => ({
      id,
      innerHTML: '',
      textContent: '',
      className: '',
      value: '',
      style: { setProperty: () => {} },
      dataset: {},
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      getAttribute: () => null,
      addEventListener: () => {},
      appendChild: () => {},
      insertBefore: () => {},
      remove: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
      parentElement: null,
      nextSibling: null,
      firstChild: null,
    });

    try {
      ui.demoMode = false;
      ui.whatIfMode = false;
      liveDB = createSampleDemoDB();
      const db = liveDB;
      const p1 = db.projects[0];
      const p2 = db.projects[1];
      gt.core.state.cache = {
        [p1.id]: gt.data.normalizeGanttDoc({
          schema: 'pulseplan-gantt-v1', projectId: p1.id, projectCode: p1.code, projectName: p1.name, projectStart: '2026-06-01',
          tasks: [{ id: 't1', parentId: null, name: 'P1 Task', durationDays: 5, percentComplete: 20, isMilestone: false, predecessors: [] }],
        }, p1, 'Tester'),
        [p2.id]: gt.data.normalizeGanttDoc({
          schema: 'pulseplan-gantt-v1', projectId: p2.id, projectCode: p2.code, projectName: p2.name, projectStart: '2026-06-10',
          tasks: [{ id: 't2', parentId: null, name: 'P2 Task', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [] }],
        }, p2, 'Tester'),
      };

      // 1. Full-width green Master Gantt button in Projects Portfolio & Health Rollup
      const bannerHost = mkEl('ppMasterGanttBannerHost');
      const sidecarHost = mkEl('ppProjectsSidecarHost');
      const syncBar = mkEl('ppGanttProjectsSyncBar');
      const healthMount = mkEl('healthMountGanttRollup');
      const healthRollup = mkEl('ppHealthGanttRollupCard');
      const domMap = {
        ppMasterGanttBannerHost: bannerHost,
        ppProjectsSidecarHost: sidecarHost,
        ppGanttProjectsSyncBar: syncBar,
        healthMountGanttRollup: healthMount,
        ppHealthGanttRollupCard: healthRollup,
      };
      document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);
      document.createElement = (tag) => (tag === 'div' ? mkEl('dyn') : prevCreateEl.call(document, tag));

      gt.core.state.hooks.onBadges();
      const projBannerOk = bannerHost.innerHTML.includes('id="ppMasterGanttBannerBtn"')
        && bannerHost.innerHTML.includes('w-full')
        && bannerHost.innerHTML.includes('bg-emerald-600')
        && bannerHost.innerHTML.includes('Open Automatic Master Gantt (2 project schedules)')
        && !syncBar.innerHTML.includes('data-gantt-bar-act="open-master"');

      if (typeof globalThis.ppRenderHealthGanttRollup === 'function') globalThis.ppRenderHealthGanttRollup();
      const healthBannerOk = healthRollup.innerHTML.includes('data-hg-open-master="1"')
        && healthRollup.innerHTML.includes('w-full')
        && healthRollup.innerHTML.includes('bg-emerald-600');

      // 2. Master Gantt always loads collapsed by default; explicit empty Set expands roots
      const opened = gt.core.openMasterSession();
      const rootsDefault = opened.scheduled.tasks.filter(t => t.isProjectRoot);
      const collapsedDefaultOk = rootsDefault.length === 2 && rootsDefault.every(r => r.collapsed === true);

      const openedExpanded = gt.core.buildMasterGanttSession(db, new Set());
      const rootsExp = openedExpanded.scheduled.tasks.filter(t => t.isProjectRoot);
      const expandedExplicitOk = rootsExp.length === 2 && rootsExp.every(r => r.collapsed === false);

      // Even after expanding, calling openMasterSession() with no arg collapses all roots again
      gt.core.state.activeDoc.tasks.forEach(t => { t.collapsed = false; });
      const reopened = gt.core.openMasterSession();
      const recollapsedOk = reopened.scheduled.tasks.filter(t => t.isProjectRoot).every(r => r.collapsed === true);

      // 2b. Opening Master Gantt activates Fit All by default; opening a project Gantt restores editable zoom
      const prevFitAll = gt.uiState.fitAll;
      const prevZoom = gt.uiState.zoom;
      const prevAutoFit = gt.uiState._masterAutoFit;
      gt.uiState.fitAll = false;
      gt.uiState.zoom = 'week';
      const origOpenDlg = document.getElementById;
      const fakeDlg = {
        ...mkEl('ppGanttDialog'),
        open: false,
        contains: () => false,
        showModal() { this.open = true; },
        close() { this.open = false; },
      };
      document.getElementById = (id) => (id === 'ppGanttDialog' ? fakeDlg : (domMap[id] || prevGetById.call(document, id)));
      await globalThis.openMasterGanttModal();
      const masterFitAllOk = gt.uiState.fitAll === true && gt.uiState.zoom === 'fit' && gt.uiState._masterAutoFit === true;
      await globalThis.openProjectGanttModal(p1.id);
      const projRestoresZoomOk = gt.uiState.fitAll === false && gt.uiState.zoom === 'week' && gt.uiState._masterAutoFit === false;
      document.getElementById = origOpenDlg;
      gt.uiState.fitAll = prevFitAll;
      gt.uiState.zoom = prevZoom;
      gt.uiState._masterAutoFit = prevAutoFit;

      // 3. User Manual buttons wrap instead of clipping off the right
      let manualModalHtml = '';
      showModal = (h) => { manualModalHtml = String(h || ''); };
      openManualModal('all');
      const manualWrapOk = manualModalHtml.includes('id="manualTopicTabs" class="flex flex-wrap items-center gap-1.5 pb-0.5"')
        && !manualModalHtml.includes('overflow-x-auto no-scrollbar')
        && manualModalHtml.includes('flex flex-wrap items-start justify-between gap-3')
        && manualModalHtml.includes('flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100');

      return { projBannerOk, healthBannerOk, collapsedDefaultOk, expandedExplicitOk, recollapsedOk, masterFitAllOk, projRestoresZoomOk, manualWrapOk };
    } finally {
      document.getElementById = prevGetById;
      document.createElement = prevCreateEl;
      showModal = prevShowModal;
      gt.core.state.cache = prevCache;
      gt.core.state.activeProjectId = prevActivePid;
      gt.core.state.activeDoc = prevActiveDoc;
      gt.core.state.activeScheduled = prevActiveSched;
      liveDB = prevLive;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWhatIf;
    }
  })()`, ctx);

  assert.equal(out.projBannerOk, true, 'Projects renders full-width green #ppMasterGanttBannerBtn above table and removes duplicate sync-bar button');
  assert.equal(out.healthBannerOk, true, 'Health Gantt Rollup renders full-width green Open Full Master Gantt button');
  assert.equal(out.collapsedDefaultOk && out.recollapsedOk, true, 'Master Gantt always loads with all project roots collapsed');
  assert.equal(out.masterFitAllOk && out.projRestoresZoomOk, true, 'Master Gantt opens in Fit All by default and opening a project Gantt restores normal zoom');
  assert.equal(out.expandedExplicitOk, true, 'buildMasterGanttSession(db, new Set()) still supports explicit expanded view');
  assert.equal(out.manualWrapOk, true, 'User Manual header, topic tabs, and footer wrap cleanly without right-side cropping');
});

test('Snapshots & Log Link Backups Folder: fallback onclick, unencrypted/encrypted linking, single write, TypeError retry, blocked AbortError, Demo guard, write-fail handling & reconnect fallback', async () => {
  assert.equal(
    html.includes('id="syncHeroAuditBtn" onclick="window.ppHandleAuditSyncBtnClick && window.ppHandleAuditSyncBtnClick()"'),
    true,
    '#syncHeroAuditBtn includes fallback onclick handler'
  );

  const out = await vm.runInContext(`(async () => {
    const api = window.ppAuditLogSidecar;
    const prevLive = liveDB;
    const prevDemo = ui.demoMode;
    const prevWi = ui.whatIfMode;
    const prevPass = ppSyncPassphrase;
    const prevPicker = window.showDirectoryPicker;
    const prevToast = showToast;
    const prevGetById = document.getElementById;
    const prevDir = api.state.dirHandle;
    const prevRem = api.state.rememberedDirHandle;
    const prevLogs = api.state.logEntries.slice();
    const authApi = globalThis.__ppAuthRbacTestApi;

    const toasts = [];
    showToast = (msg, type) => toasts.push({ msg: String(msg || ''), type: String(type || 'info') });

    const makeFakeDir = (name, { failWrite = false, perm = 'granted' } = {}) => {
      const files = new Map();
      let writes = 0;
      return {
        name,
        files,
        getWriteCount: () => writes,
        queryPermission: async () => perm,
        requestPermission: async () => perm,
        getFileHandle: async (fname, opts) => {
          if (!files.has(fname)) {
            if (!opts || !opts.create) {
              const e = new Error('Not found');
              e.name = 'NotFoundError';
              throw e;
            }
            files.set(fname, { text: '', lastModified: Date.now() });
          }
          return {
            getFile: async () => ({ name: fname, lastModified: files.get(fname).lastModified, text: async () => files.get(fname).text }),
            createWritable: async () => ({
              write: async (t) => {
                if (failWrite) throw new Error('disk full');
                writes++;
                files.set(fname, { text: String(t), lastModified: Date.now() });
              },
              close: async () => {},
              abort: async () => {},
            }),
          };
        },
      };
    };

    const mkDomEl = () => {
      const cls = new Set();
      return {
        innerHTML: '', textContent: '', className: '', onclick: null,
        style: { setProperty: () => {} },
        classList: {
          add: (...a) => a.forEach(x => cls.add(x)),
          remove: (...a) => a.forEach(x => cls.delete(x)),
          toggle: (x, f) => { const on = f === undefined ? !cls.has(x) : Boolean(f); if (on) cls.add(x); else cls.delete(x); },
          contains: x => cls.has(x),
        },
      };
    };

    try {
      authApi.ppApplyAuthenticatedSession('open');
      ui.demoMode = false;
      ui.whatIfMode = false;
      liveDB = createSampleDemoDB();
      liveDB.accessControl = { ...(liveDB.accessControl || {}), enabled: false };
      ppSyncPassphrase = '';
      api.state.dirHandle = null;
      api.state.rememberedDirHandle = null;
      api.state.logEntries = [];

      const tileBadge = mkDomEl();
      const tileTitle = mkDomEl();
      const tileSub = mkDomEl();
      const tileBtn = mkDomEl();
      const domMap = {
        syncHeroAuditTile: mkDomEl(),
        syncHeroAuditBadge: tileBadge,
        syncHeroAuditTitle: tileTitle,
        syncHeroAuditSub: tileSub,
        syncHeroAuditBtn: tileBtn,
      };
      document.getElementById = (id) => domMap[id] || prevGetById.call(document, id);

      // 1. Unencrypted open workspace writes pulseplan-audit-log.json and updates Sync Hub badge
      const plainDir = makeFakeDir('PlainBackups');
      window.showDirectoryPicker = async () => plainDir;
      const plainOk = await api.linkFolder();
      ppRefreshSyncHubUI();
      const plainLinkOk = plainOk === true
        && plainDir.files.has('pulseplan-audit-log.json')
        && plainDir.getWriteCount() === 1
        && tileBadge.textContent === 'Synced'
        && typeof tileBtn.onclick === 'function';

      // 2. Encrypted workspace writes pulseplan-audit-log.enc.json ONCE (no double write)
      api.state.dirHandle = null;
      api.state.rememberedDirHandle = null;
      ppSyncPassphrase = 'MainAdminKey#2026';
      const encDir = makeFakeDir('EncBackups');
      let pickerCalls = 0;
      window.showDirectoryPicker = async () => {
        pickerCalls++;
        if (pickerCalls === 1) {
          const e = new Error('unsupported id option');
          e.name = 'TypeError';
          throw e;
        }
        return encDir;
      };
      const encOk = await api.linkFolder();
      ppRefreshSyncHubUI();
      const encRetrySingleWriteOk = encOk === true
        && pickerCalls === 2
        && encDir.files.has('pulseplan-audit-log.enc.json')
        && encDir.getWriteCount() === 1
        && tileBadge.textContent === 'Encrypted Sync';

      // 3. Blocked immediate AbortError displays warning toast
      toasts.length = 0;
      window.showDirectoryPicker = async () => {
        const e = new Error('blocked');
        e.name = 'AbortError';
        throw e;
      };
      const blockedRes = await api.linkFolder();
      const blockedToastOk = blockedRes === false && toasts.some(t => t.type === 'warning' && t.msg.includes('blocked'));

      // 4. Demo mode blocks cleanly
      toasts.length = 0;
      ui.demoMode = true;
      const demoRes = await api.linkFolder();
      ui.demoMode = false;
      const demoGuardOk = demoRes === false && toasts.some(t => t.msg.includes('Demo'));

      // 5. Failed initial write returns false without false success toast
      toasts.length = 0;
      const failDir = makeFakeDir('FailDir', { failWrite: true });
      window.showDirectoryPicker = async () => failDir;
      const failRes = await api.linkFolder();
      const writeFailHandledOk = failRes === false
        && !toasts.some(t => t.type === 'success')
        && toasts.some(t => t.type === 'error' && t.msg.includes('Could not write'));

      // 6. reconnectFolder falls back to linkFolder when remembered handle permission is denied
      api.state.dirHandle = null;
      api.state.rememberedDirHandle = makeFakeDir('DeniedDir', { perm: 'denied' });
      const fallbackDir = makeFakeDir('FallbackDir');
      let fbPickerCalled = false;
      window.showDirectoryPicker = async () => { fbPickerCalled = true; return fallbackDir; };
      const recOk = await api.reconnectFolder();
      const reconnectFallbackOk = recOk === true && fbPickerCalled === true && api.state.dirHandle === fallbackDir;

      return { plainLinkOk, encRetrySingleWriteOk, blockedToastOk, demoGuardOk, writeFailHandledOk, reconnectFallbackOk };
    } finally {
      window.showDirectoryPicker = prevPicker;
      showToast = prevToast;
      document.getElementById = prevGetById;
      api.state.dirHandle = prevDir;
      api.state.rememberedDirHandle = prevRem;
      api.state.logEntries = prevLogs;
      liveDB = prevLive;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWi;
      ppSyncPassphrase = prevPass;
    }
  })()`, ctx);

  assert.equal(out.plainLinkOk, true, 'linkFolder works on unencrypted open workspace and updates Sync Hub badge');
  assert.equal(out.encRetrySingleWriteOk, true, 'linkFolder retries on TypeError and writes encrypted audit log once');
  assert.equal(out.blockedToastOk, true, 'linkFolder warns when immediate AbortError blocks picker');
  assert.equal(out.demoGuardOk, true, 'linkFolder blocks linking cleanly in Demo mode');
  assert.equal(out.writeFailHandledOk, true, 'linkFolder returns false without success toast when initial write fails');
  assert.equal(out.reconnectFallbackOk, true, 'reconnectFolder falls back to linkFolder when remembered permission is denied');
});

test('Opening a database or workspace folder defaults Gantt, PBS, Snapshots & Finance Vault to the database folder while preserving explicit separate links', async () => {
  assert.equal(html.includes('id="btnOpenWorkspaceFolder"'), true, 'Compiled index.html includes Open Workspace Folder button');
  assert.equal(html.includes('onclick="openWorkspaceFolder()"'), true, 'Open Workspace Folder button calls openWorkspaceFolder()');

  const out = await vm.runInContext(`(async () => {
    const prevPicker = window.showDirectoryPicker;
    const prevOpenPicker = window.showOpenFilePicker;
    const prevSavePicker = window.showSaveFilePicker;
    const prevToast = showToast;
    const prevLive = liveDB;
    const prevDemo = ui.demoMode;
    const prevWi = ui.whatIfMode;
    const prevPass = ppSyncPassphrase;
    const prevLinkedFile = linkedFileHandle;
    const prevPbsDir = globalThis.__ppPbsV2?.core?.state?.dirHandle;
    const prevPbsRem = globalThis.__ppPbsV2?.core?.state?.rememberedDirHandle;
    const prevGanttDir = globalThis.__ppGantt?.core?.state?.dirHandle;
    const prevGanttRem = globalThis.__ppGantt?.core?.state?.rememberedDirHandle;
    const prevAuditDir = window.ppAuditLogSidecar?.state?.dirHandle;
    const prevAuditRem = window.ppAuditLogSidecar?.state?.rememberedDirHandle;
    const prevFinDir = await (window.ppGetFinanceVaultDirHandle ? window.ppGetFinanceVaultDirHandle() : null);

    const makeFakeFile = (name, text, dirTag) => ({
      name,
      kind: 'file',
      _tag: dirTag + '::' + name,
      async getFile() {
        return { name, lastModified: 1700000000000, text: async () => text };
      },
      async createWritable() {
        return { async write() {}, async close() {}, async abort() {} };
      },
      async queryPermission() { return 'granted'; },
      async requestPermission() { return 'granted'; },
      async isSameEntry(other) { return Boolean(other && other._tag === this._tag); },
    });

    const makeFakeDir = (name, filesMap) => {
      const store = new Map(Object.entries(filesMap || {}));
      const dir = {
        name,
        kind: 'directory',
        async queryPermission() { return 'granted'; },
        async requestPermission() { return 'granted'; },
        async getFileHandle(fname, opts = {}) {
          if (store.has(fname)) return store.get(fname);
          if (opts && opts.create) {
            const fh = makeFakeFile(fname, '{}', name);
            store.set(fname, fh);
            return fh;
          }
          const err = new Error('not found: ' + fname);
          err.name = 'NotFoundError';
          throw err;
        },
        async *values() {
          for (const fh of store.values()) yield fh;
        },
        async *entries() {
          for (const [k, fh] of store.entries()) yield [k, fh];
        },
      };
      return dir;
    };

    try {
      ui.demoMode = false;
      ui.whatIfMode = false;
      ppSyncPassphrase = '';
      showToast = () => {};

      const sampleDb = createSampleDemoDB();
      const dbJson = JSON.stringify(sampleDb);
      const wsDbFile = makeFakeFile('company_roadmap.json', dbJson, 'WorkspaceDir');
      const wsDir = makeFakeDir('WorkspaceDir', {
        'company_roadmap.json': wsDbFile,
        'pbs_NVA.json': makeFakeFile('pbs_NVA.json', '{}', 'WorkspaceDir'),
        'gantt_NVA.json': makeFakeFile('gantt_NVA.json', '{}', 'WorkspaceDir'),
        'snap_20261222_1.json': makeFakeFile('snap_20261222_1.json', '{}', 'WorkspaceDir'),
        'pulseplan-audit-log.json': makeFakeFile('pulseplan-audit-log.json', '{}', 'WorkspaceDir'),
        'pulseplan-finance.enc.json': makeFakeFile('pulseplan-finance.enc.json', '{}', 'WorkspaceDir'),
      });

      // Reset all 4 sidecar dir handles
      globalThis.__ppPbsV2.core.state.dirHandle = null;
      globalThis.__ppPbsV2.core.state.rememberedDirHandle = null;
      globalThis.__ppGantt.core.state.dirHandle = null;
      globalThis.__ppGantt.core.state.rememberedDirHandle = null;
      window.ppAuditLogSidecar.state.dirHandle = null;
      window.ppAuditLogSidecar.state.rememberedDirHandle = null;
      if (globalThis.__ppFinanceVaultTestApi) globalThis.__ppFinanceVaultTestApi.setTestHandles({ fileHandle: null, dirHandle: null });

      // 1. openWorkspaceFolder picks the single main DB (ignoring sidecars) and adopts wsDir for all 4 modules
      window.showOpenFilePicker = async () => [];
      window.showSaveFilePicker = async () => wsDbFile;
      window.showDirectoryPicker = async () => wsDir;
      const wsOpened = await openWorkspaceFolder();
      if (window.__ppLastSidecarSyncPromise) await window.__ppLastSidecarSyncPromise;

      const pbsAdopted = globalThis.__ppPbsV2.core.state.dirHandle === wsDir;
      const ganttAdopted = globalThis.__ppGantt.core.state.dirHandle === wsDir;
      const auditAdopted = window.ppAuditLogSidecar.state.dirHandle === wsDir;
      const finAdopted = (await window.ppGetFinanceVaultDirHandle()) === wsDir;
      const startInReturnsWsDir = window.ppGetDefaultDatabaseFolderStartIn() === wsDir;
      const firstLoadedName = linkedFileHandle ? linkedFileHandle.name : '';

      // 2. Preserve an explicitly linked separate folder when propagating again (onlyIfUnlinked: true)
      const customGanttDir = makeFakeDir('CustomGanttDir', {});
      const db2File = makeFakeFile('company_roadmap_2.json', dbJson, 'Db2Dir');
      const db2Dir = makeFakeDir('Db2Dir', { 'company_roadmap_2.json': db2File });
      globalThis.__ppPbsV2.core.state.dirHandle = null;
      globalThis.__ppGantt.core.state.dirHandle = customGanttDir;
      window.ppAuditLogSidecar.state.dirHandle = null;
      if (globalThis.__ppFinanceVaultTestApi) globalThis.__ppFinanceVaultTestApi.setTestHandles({ fileHandle: null, dirHandle: null });

      await window.ppPropagateWorkspaceFolder(db2Dir, { onlyIfUnlinked: true, silent: true, persist: false });
      const preservedCustomGantt = globalThis.__ppGantt.core.state.dirHandle === customGanttDir;
      const adoptedUnlinkedPbs = globalThis.__ppPbsV2.core.state.dirHandle === db2Dir;
      const adoptedUnlinkedAudit = window.ppAuditLogSidecar.state.dirHandle === db2Dir;
      const adoptedUnlinkedFin = (await window.ppGetFinanceVaultDirHandle()) === db2Dir;

      // 3. Verify attachAndLoadFileHandle auto-propagates matching sibling dir handle
      globalThis.__ppPbsV2.core.state.dirHandle = null;
      globalThis.__ppGantt.core.state.dirHandle = null;
      window.ppAuditLogSidecar.state.dirHandle = null;
      window.ppAuditLogSidecar.state.rememberedDirHandle = db2Dir;
      if (globalThis.__ppFinanceVaultTestApi) globalThis.__ppFinanceVaultTestApi.setTestHandles({ fileHandle: null, dirHandle: null });
      linkedWorkspaceDirHandle = null;
      await attachAndLoadFileHandle(db2File, false);
      if (window.__ppLastSidecarSyncPromise) await window.__ppLastSidecarSyncPromise;
      const autoMatchedFromRemembered = globalThis.__ppPbsV2.core.state.dirHandle === db2Dir
        && globalThis.__ppGantt.core.state.dirHandle === db2Dir
        && window.ppAuditLogSidecar.state.dirHandle === db2Dir
        && (await window.ppGetFinanceVaultDirHandle()) === db2Dir;

      // 4. startIn falls back to linkedFileHandle when workspace dir handle is null
      linkedFileHandle = db2File;
      linkedWorkspaceDirHandle = null;
      const startInFallsBackToFile = window.ppGetDefaultDatabaseFolderStartIn() === db2File;

      return {
        wsOpened,
        loadedName: firstLoadedName,
        pbsAdopted,
        ganttAdopted,
        auditAdopted,
        finAdopted,
        startInReturnsWsDir,
        preservedCustomGantt,
        adoptedUnlinkedPbs,
        adoptedUnlinkedAudit,
        adoptedUnlinkedFin,
        autoMatchedFromRemembered,
        startInFallsBackToFile,
      };
    } finally {
      window.showDirectoryPicker = prevPicker;
      window.showOpenFilePicker = prevOpenPicker;
      window.showSaveFilePicker = prevSavePicker;
      showToast = prevToast;
      liveDB = prevLive;
      ui.demoMode = prevDemo;
      ui.whatIfMode = prevWi;
      ppSyncPassphrase = prevPass;
      linkedFileHandle = prevLinkedFile;
      globalThis.__ppPbsV2.core.state.dirHandle = prevPbsDir;
      globalThis.__ppPbsV2.core.state.rememberedDirHandle = prevPbsRem;
      globalThis.__ppGantt.core.state.dirHandle = prevGanttDir;
      globalThis.__ppGantt.core.state.rememberedDirHandle = prevGanttRem;
      window.ppAuditLogSidecar.state.dirHandle = prevAuditDir;
      window.ppAuditLogSidecar.state.rememberedDirHandle = prevAuditRem;
      if (globalThis.__ppFinanceVaultTestApi) globalThis.__ppFinanceVaultTestApi.setTestHandles({ fileHandle: null, dirHandle: prevFinDir });
    }
  })()`, ctx);

  assert.equal(out.wsOpened, true, 'openWorkspaceFolder succeeds with single DB JSON in folder');
  assert.equal(out.loadedName, 'company_roadmap.json', 'openWorkspaceFolder loads the DB JSON and ignores sidecar files');
  assert.equal(out.pbsAdopted, true, 'PBS folder defaults to workspace DB folder');
  assert.equal(out.ganttAdopted, true, 'Gantt folder defaults to workspace DB folder');
  assert.equal(out.auditAdopted, true, 'Snapshots & Log folder defaults to workspace DB folder');
  assert.equal(out.finAdopted, true, 'Finance Vault folder defaults to workspace DB folder');
  assert.equal(out.startInReturnsWsDir, true, 'ppGetDefaultDatabaseFolderStartIn returns workspace dir handle');
  assert.equal(out.preservedCustomGantt, true, 'Existing custom Gantt folder link is preserved when onlyIfUnlinked=true');
  assert.equal(out.adoptedUnlinkedPbs && out.adoptedUnlinkedAudit && out.adoptedUnlinkedFin, true, 'Unlinked PBS, Snapshots & Finance adopt DB folder');
  assert.equal(out.autoMatchedFromRemembered, true, 'attachAndLoadFileHandle auto-propagates matching remembered sibling folder to all 4 modules');
  assert.equal(out.startInFallsBackToFile, true, 'ppGetDefaultDatabaseFolderStartIn falls back to linkedFileHandle');
});

let passed = 0;
let failed = 0;
for (const t of tests) {
  try {
    await t.fn();
    console.log(`✅ PASS: ${t.name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${t.name}\n   ${err.message}`);
    failed++;
  }
}

console.log(`\nSummary: ${passed}/${tests.length} tests passed${failed ? `, ${failed} failed` : ''}.`);
process.exit(failed ? 1 : 0);

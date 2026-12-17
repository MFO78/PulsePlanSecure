/* Gantt Module 5/7: Sidecar core (session state, encrypted shared-folder sync with conflict guard
 * & write queue, cache, Undo/Redo, ChangeLog, Demo dataset, and db.milestones synchronization). */
(function ppGanttCoreModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const IDB_NAME = 'pulseplan_gantt_handles_v1';
  const IDB_STORE = 'handles';
  const IDB_DIR_KEY = 'gantt_dir_handle';
  const MSP_META_KEY = 'pulseplan_msp_meta_v1';
  const POLL_MS = 15000;
  const SAVE_DEBOUNCE_MS = 650;
  const IO_TIMEOUT_MS = 10000;
  const MAX_UNDO = 30;

  const S = {
    dirHandle: null,
    rememberedDirHandle: null,
    activeProjectId: '',
    activeDoc: null,
    activeScheduled: null,
    activeFileModified: 0,
    activeWasEncrypted: false,
    lastWrittenId: '',
    saveTimer: null,
    pollTimer: null,
    isSaving: false,
    saveQueued: false,
    isFlushingForLock: false,
    dirtyProjectIds: new Set(),
    editVersions: new Map(),
    folderFileMtimes: new Map(),
    isBackgroundScanning: false,
    rescanQueued: false,
    rescanQueuedForce: false,
    lastBackgroundPollAt: 0,
    conflictRemoteText: null,
    conflictRemoteDoc: null,
    conflictRemoteModified: 0,
    cache: null,
    demoCache: null,
    whatIfCache: null,
    undoStack: [],
    redoStack: [],
    syncStatusText: 'Saved locally in browser',
    syncStatusTone: 'idle',
    hooks: {
      rerender() {},
      onBadges() {},
      onStatus() {},
      isDialogOpen() { return false; },
    },
  };

  const D = () => G.data;
  const C = () => G.cpm;
  const supportsDirSync = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
  const getSessionPassphrase = () => ((typeof ppSyncPassphrase === 'string' && ppSyncPassphrase) ? ppSyncPassphrase : '');
  const isSessionLocked = () => (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked());
  const encFormat = () => ((typeof PP_ENC_FORMAT === 'string' && PP_ENC_FORMAT) ? PP_ENC_FORMAT : 'pulseplan-encrypted-v1');

  function getDb() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return { departments: [], projects: [], milestones: [], changeLog: [], settings: {} };
  }
  function getLiveDbRef() {
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return getDb();
  }
  const isDemoMode = () => Boolean(typeof ui !== 'undefined' && ui && ui.demoMode);
  const isWhatIfMode = () => Boolean(typeof ui !== 'undefined' && ui && ui.whatIfMode);
  const isSandboxMode = () => isDemoMode() || isWhatIfMode();
  const getUserName = () => ((typeof ui !== 'undefined' && ui && ui.userName) ? ui.userName : 'Project Mgr');
  const toast = (msg, type) => { if (typeof showToast === 'function') showToast(msg, type || 'info'); };
  const getProject = (id) => (getDb().projects || []).find(p => p.id === id) || null;

  function isGanttModuleEnabled() {
    const db = getLiveDbRef();
    return !(db && db.settings && db.settings.ganttEnabled === false);
  }

  function hasActiveMspLink(projectId) {
    try {
      const raw = typeof safeGetStorage === 'function' ? safeGetStorage(MSP_META_KEY) : localStorage.getItem(MSP_META_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      const entry = parsed && parsed[projectId];
      return entry && entry.fileName ? String(entry.fileName) : '';
    } catch (_e) {
      return '';
    }
  }

  function buildDemoGanttCache() {
    const today = C().getTodayIsoUtc();
    const cal = C().buildCalendar({ workDays: [1, 2, 3, 4, 5], holidays: [] });
    const pStart = C().formatIsoDate(C().snapToNextWorkDay(C().parseIsoDate(today) - 14 * C().DAY_MS, cal));

    const novaRaw = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_nova',
      projectCode: 'NVA',
      projectName: 'Project Nova (Core Platform)',
      projectStart: pStart,
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [] },
      tasks: [
        { id: 'gn_1', parentId: null, name: '1. System Architecture & Freeze', deptId: 'd_eng', durationDays: 1, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'gn_1a', parentId: 'gn_1', name: 'Optical Sensor ICD Rev C', deptId: 'd_eng', durationDays: 4, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'gn_1b', parentId: 'gn_1', name: 'Avionics Power & Thermal Budget', deptId: 'd_eng', durationDays: 5, percentComplete: 100, isMilestone: false, predecessors: [{ taskId: 'gn_1a', type: 'SS', lagDays: 1 }] },
        { id: 'gn_1m', parentId: 'gn_1', name: 'PDR Architecture Sign-Off', deptId: 'd_eng', durationDays: 0, percentComplete: 100, isMilestone: true, predecessors: [{ taskId: 'gn_1b', type: 'FS', lagDays: 0 }], syncToRoadmap: false },

        { id: 'gn_2', parentId: null, name: '2. Core Platform Implementation', deptId: 'd_eng', durationDays: 1, percentComplete: 45, isMilestone: false, predecessors: [] },
        { id: 'gn_2a', parentId: 'gn_2', name: 'LWIR Camera & Cryocooler Integration', deptId: 'd_eng', durationDays: 8, percentComplete: 60, isMilestone: false, predecessors: [{ taskId: 'gn_1m', type: 'FS', lagDays: 0 }] },
        { id: 'gn_2b', parentId: 'gn_2', name: 'Telemetry Bus & Edge AI Inference', deptId: 'd_dat', durationDays: 8, percentComplete: 75, isMilestone: false, predecessors: [{ taskId: 'gn_1m', type: 'FS', lagDays: 0 }] },
        { id: 'gn_2c', parentId: 'gn_2', name: 'Dark-Mode Operator Console UI', deptId: 'd_des', durationDays: 5, percentComplete: 30, isMilestone: false, predecessors: [{ taskId: 'gn_2b', type: 'SS', lagDays: 2 }] },
        { id: 'gn_2d', parentId: 'gn_2', name: 'Thermal Soak & EMC Pre-Compliance', deptId: 'd_ops', durationDays: 6, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'gn_2a', type: 'FS', lagDays: 0 }, { taskId: 'gn_2b', type: 'FS', lagDays: 0 }] },
        { id: 'gn_2m', parentId: 'gn_2', name: 'Nova Beta Cut', deptId: 'd_eng', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'gn_2d', type: 'FS', lagDays: 0 }], milestoneId: 'ms_1', syncToRoadmap: true, lastSyncedTitle: 'Nova Beta Cut', lastSyncedStatus: 'Pending' },

        { id: 'gn_3', parentId: null, name: '3. Field Qualification & Handover', deptId: 'd_ops', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'gn_3a', parentId: 'gn_3', name: 'Environmental & Vibration Testing', deptId: 'd_ops', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'gn_2m', type: 'FS', lagDays: 1 }] },
        { id: 'gn_3b', parentId: 'gn_3', name: 'Flight-Ready Release Package', deptId: 'd_ops', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'gn_3a', type: 'FS', lagDays: 0 }] },
        { id: 'gn_3m', parentId: 'gn_3', name: 'Nova Qualification Gate', deptId: 'd_ops', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'gn_3b', type: 'FS', lagDays: 0 }], syncToRoadmap: false },
      ],
    };

    const novaDoc = D().normalizeGanttDoc(novaRaw, { id: 'p_nova', code: 'NVA', name: 'Project Nova (Core Platform)' }, 'Demo');
    const baseNovaSched = C().scheduleGantt(novaDoc);
    D().captureGanttBaseline(novaDoc, baseNovaSched);
    const slipNovaTask = novaDoc.tasks.find(t => t.id === 'gn_2a');
    if (slipNovaTask) slipNovaTask.durationDays = 10; // Simulate +2d minor critical-path slip vs baseline

    // 2. Cloud EU Migration (At Risk +5d critical slip vs baseline)
    const cloudStart = C().formatIsoDate(C().snapToNextWorkDay(C().parseIsoDate(today) - 7 * C().DAY_MS, cal));
    const cloudRaw = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_cloud',
      projectCode: 'CLD',
      projectName: 'Cloud EU Migration',
      projectStart: cloudStart,
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [] },
      tasks: [
        { id: 'gc_1', parentId: null, name: '1. Sovereign Cluster Provisioning', deptId: 'd_ops', durationDays: 1, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'gc_1a', parentId: 'gc_1', name: 'Frankfurt Rack & Dual-Feed UPS Commission', deptId: 'd_ops', durationDays: 5, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'gc_1b', parentId: 'gc_1', name: 'FIPS 140-3 HSM & mTLS Fabric Setup', deptId: 'd_eng', durationDays: 6, percentComplete: 100, isMilestone: false, predecessors: [{ taskId: 'gc_1a', type: 'SS', lagDays: 2 }] },
        { id: 'gc_2', parentId: null, name: '2. Compliance & Failover Dry-Run', deptId: 'd_ops', durationDays: 1, percentComplete: 45, isMilestone: false, predecessors: [] },
        { id: 'gc_2a', parentId: 'gc_2', name: 'NVMe Synchronous Mirroring Benchmark', deptId: 'd_eng', durationDays: 6, percentComplete: 80, isMilestone: false, predecessors: [{ taskId: 'gc_1b', type: 'FS', lagDays: 0 }] },
        { id: 'gc_2b', parentId: 'gc_2', name: 'EU Legal DPA Addendum & Counsel Sign-Off', deptId: 'd_ops', durationDays: 7, percentComplete: 25, isMilestone: false, predecessors: [{ taskId: 'gc_1b', type: 'FS', lagDays: 0 }] },
        { id: 'gc_2c', parentId: 'gc_2', name: 'Multi-AZ Failover & Disaster Recovery Drill', deptId: 'd_ops', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'gc_2a', type: 'FS', lagDays: 0 }, { taskId: 'gc_2b', type: 'FS', lagDays: 0 }] },
        { id: 'gc_3', parentId: null, name: '3. Production Cutover', deptId: 'd_ops', durationDays: 1, percentComplete: 0, isMilestone: false, predecessors: [] },
        { id: 'gc_3a', parentId: 'gc_3', name: 'Production Traffic Canary & Telemetry Audit', deptId: 'd_eng', durationDays: 4, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'gc_2c', type: 'FS', lagDays: 0 }] },
        { id: 'gc_3m', parentId: 'gc_3', name: 'EU Data Center Cutover', deptId: 'd_ops', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'gc_3a', type: 'FS', lagDays: 0 }], milestoneId: 'ms_2', syncToRoadmap: true, lastSyncedTitle: 'EU Data Center Cutover', lastSyncedStatus: 'At Risk' },
      ],
    };
    const cloudDoc = D().normalizeGanttDoc(cloudRaw, { id: 'p_cloud', code: 'CLD', name: 'Cloud EU Migration' }, 'Demo');
    const baseCloudSched = C().scheduleGantt(cloudDoc);
    D().captureGanttBaseline(cloudDoc, baseCloudSched);
    const slipCloudTask = cloudDoc.tasks.find(t => t.id === 'gc_2b');
    if (slipCloudTask) slipCloudTask.durationDays = 12; // Simulate +5d legal slip putting project At Risk

    // 3. Atlas Mobile v3 (On Track 0d variance vs baseline)
    const atlasStart = C().formatIsoDate(C().snapToNextWorkDay(C().parseIsoDate(today) - 5 * C().DAY_MS, cal));
    const atlasRaw = {
      schema: 'pulseplan-gantt-v1',
      projectId: 'p_atlas',
      projectCode: 'ATL',
      projectName: 'Atlas Mobile v3',
      projectStart: atlasStart,
      calendar: { workDays: [1, 2, 3, 4, 5], holidays: [] },
      tasks: [
        { id: 'ga_1', parentId: null, name: '1. Field Hardware & Firmware', deptId: 'd_eng', durationDays: 1, percentComplete: 75, isMilestone: false, predecessors: [] },
        { id: 'ga_1a', parentId: 'ga_1', name: 'IP67 Gateway CNC Housing & Thermal Vent', deptId: 'd_des', durationDays: 6, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'ga_1b', parentId: 'ga_1', name: 'Offline Sync Queue & BLE Sleep Recovery FW', deptId: 'd_eng', durationDays: 8, percentComplete: 85, isMilestone: false, predecessors: [{ taskId: 'ga_1a', type: 'SS', lagDays: 1 }] },
        { id: 'ga_1c', parentId: 'ga_1', name: 'Sunlight-Readable Tablet UI Kit Sign-Off', deptId: 'd_des', durationDays: 5, percentComplete: 100, isMilestone: false, predecessors: [] },
        { id: 'ga_2', parentId: null, name: '2. Pilot & App Store Release', deptId: 'd_des', durationDays: 1, percentComplete: 15, isMilestone: false, predecessors: [] },
        { id: 'ga_2a', parentId: 'ga_2', name: 'Field Kit End-to-End 5G Regression Test', deptId: 'd_ops', durationDays: 6, percentComplete: 30, isMilestone: false, predecessors: [{ taskId: 'ga_1b', type: 'FS', lagDays: 0 }, { taskId: 'ga_1c', type: 'FS', lagDays: 0 }] },
        { id: 'ga_2b', parentId: 'ga_2', name: 'iOS TestFlight & Android Play Closed Beta', deptId: 'd_eng', durationDays: 5, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'ga_2a', type: 'SS', lagDays: 2 }] },
        { id: 'ga_2c', parentId: 'ga_2', name: 'Store Compliance & Carrier Bundle Prep', deptId: 'd_des', durationDays: 3, percentComplete: 0, isMilestone: false, predecessors: [{ taskId: 'ga_2b', type: 'FF', lagDays: 0 }] },
        { id: 'ga_2m', parentId: 'ga_2', name: 'Atlas App Store Launch', deptId: 'd_des', durationDays: 0, percentComplete: 0, isMilestone: true, predecessors: [{ taskId: 'ga_2b', type: 'FS', lagDays: 0 }], milestoneId: 'ms_3', syncToRoadmap: true, lastSyncedTitle: 'Atlas App Store Launch', lastSyncedStatus: 'Pending' },
      ],
    };
    const atlasDoc = D().normalizeGanttDoc(atlasRaw, { id: 'p_atlas', code: 'ATL', name: 'Atlas Mobile v3' }, 'Demo');
    const baseAtlasSched = C().scheduleGantt(atlasDoc);
    D().captureGanttBaseline(atlasDoc, baseAtlasSched);

    return { p_nova: novaDoc, p_cloud: cloudDoc, p_atlas: atlasDoc };
  }

  function getCache() {
    if (isDemoMode()) {
      if (!S.demoCache) S.demoCache = buildDemoGanttCache();
      return S.demoCache;
    }
    if (isWhatIfMode()) {
      if (!S.whatIfCache) {
        if (!S.cache) S.cache = D().loadCache();
        S.whatIfCache = JSON.parse(JSON.stringify(S.cache || {}));
      }
      return S.whatIfCache;
    }
    if (!S.cache) S.cache = D().loadCache();
    return S.cache;
  }

  function persistCache() {
    if (isSandboxMode() || isSessionLocked()) return;
    D().saveCache(getCache());
  }

  function discardWhatIfCache() {
    S.whatIfCache = null;
    if (S.activeProjectId) {
      S.activeProjectId = '';
      S.activeDoc = null;
      S.activeScheduled = null;
    }
    S.hooks.onBadges();
  }

  function commitWhatIfCache() {
    if (!S.whatIfCache) return false;
    S.cache = JSON.parse(JSON.stringify(S.whatIfCache));
    S.whatIfCache = null;
    if (!isDemoMode() && !isSessionLocked()) {
      D().saveCache(S.cache);
    }
    S.hooks.onBadges();
    return true;
  }

  function fileNameFor(pid) {
    return D().getGanttFilename(getProject(pid || S.activeProjectId), pid || S.activeProjectId);
  }

  function withTimeout(promise, ms, msg) {
    if (typeof withTimeout === 'function' && promise && typeof window !== 'undefined' && typeof globalThis.withTimeout === 'function' && globalThis.withTimeout !== withTimeout) {
      return globalThis.withTimeout(promise, ms, msg);
    }
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(msg || 'Gantt folder operation timed out')), ms); }),
    ]).finally(() => clearTimeout(timer));
  }

  function isGanttConnectionError(err) {
    if (!err) return false;
    if (typeof isConnectionLostError === 'function' && isConnectionLostError(err)) return true;
    const name = String(err.name || '');
    const msg = String(err.message || '').toLowerCase();
    return ['NotFoundError', 'NotReadableError', 'NotAllowedError', 'SecurityError', 'InvalidStateError', 'NoModificationAllowedError', 'TimeoutError'].includes(name)
      || msg.includes('permission') || msg.includes('timed out') || msg.includes('disconnected');
  }

  async function readRawFileText(file) {
    if (typeof ppReadRawFileText === 'function') return ppReadRawFileText(file);
    return file.text();
  }

  function extractWriteId(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        if (parsed.writeId) return String(parsed.writeId);
        if (parsed.meta && parsed.meta.lastWriteId) return String(parsed.meta.lastWriteId);
      }
    } catch (_e) {}
    return '';
  }

  function setSyncStatus(text, tone) {
    S.syncStatusText = text;
    S.syncStatusTone = tone || 'idle';
    S.hooks.onStatus(S.syncStatusText, S.syncStatusTone);
  }

  function syncGanttMetaToMainDb(dirHandle) {
    const db = getLiveDbRef();
    if (!db || typeof db !== 'object' || !dirHandle) return;
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    db.settings.ganttFolder = {
      enabled: true,
      folderName: String(dirHandle.name || '').trim(),
      folderPath: String(dirHandle.name || '').trim(),
      linkedAt: new Date().toISOString(),
    };
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
  }

  function logChange(summary, meta = null) {
    const db = getDb();
    if (!db || !Array.isArray(db.changeLog)) return;
    const proj = getProject(S.activeProjectId);
    const label = proj ? `[${proj.code || proj.id}] ${proj.name}` : S.activeProjectId;
    if (typeof recordChange === 'function') {
      const m = (meta && typeof meta === 'object') ? { ...meta } : {};
      if (!m.entity) m.entity = label;
      recordChange('Gantt', `${label}: ${summary}`, m);
      return;
    }
    const entry = {
      id: typeof uid === 'function' ? uid('log') : D().makeId('log'),
      timestamp: new Date().toISOString(),
      user: getUserName(),
      type: 'Gantt',
      summary: `${label}: ${summary}`,
      entity: label,
    };
    if (meta && typeof meta === 'object') {
      if (meta.financial) entry.financial = true;
      if (Array.isArray(meta.details) && meta.details.length > 0) entry.details = meta.details;
    }
    db.changeLog.unshift(entry);
    if (db.changeLog.length > 300) db.changeLog.length = 300;
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
  }

  /* ---------- IndexedDB Handle Persistence ---------- */
  function openHandleDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveRememberedDirHandle(handle) {
    let db = null;
    try {
      db = await withTimeout(openHandleDb(), 5000, 'Gantt IDB open timed out');
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(handle, IDB_DIR_KEY);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (_e) {
    } finally {
      try { if (db) db.close(); } catch (_e) {}
    }
  }

  async function loadRememberedDirHandle() {
    let db = null;
    try {
      db = await withTimeout(openHandleDb(), 5000, 'Gantt IDB open timed out');
      if (!db) return null;
      return await new Promise((resolve) => {
        const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_DIR_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_e) {
      return null;
    } finally {
      try { if (db) db.close(); } catch (_e) {}
    }
  }

  async function ensureDirPermission(handle, promptUser) {
    if (!handle || typeof handle.queryPermission !== 'function') return Boolean(handle);
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    if (promptUser && typeof handle.requestPermission === 'function') {
      try {
        return (await handle.requestPermission(opts)) === 'granted';
      } catch (err) {
        if (err && err.name === 'SecurityError') return false;
        throw err;
      }
    }
    return false;
  }

  /* ---------- Scheduling & Undo/Redo ---------- */
  function recomputeSchedule(opts = {}) {
    if (!S.activeDoc) {
      S.activeScheduled = null;
      return null;
    }
    const db = getDb();
    S.activeScheduled = C().scheduleGantt(S.activeDoc, { db });
    // Keep cached task start/finish synchronized with computed schedule
    S.activeDoc.tasks.forEach(t => {
      const st = S.activeScheduled.byId.get(t.id);
      if (st) {
        t.start = st.start;
        t.finish = st.finish;
      }
    });
    if (opts.syncMilestones && S.activeProjectId) {
      const syncRes = D().syncGanttMilestonesToDb(S.activeDoc, S.activeScheduled, S.activeProjectId, db);
      if (syncRes.changed) {
        if (typeof touchDBAndSave === 'function') touchDBAndSave();
        if (typeof renderAll === 'function') renderAll();
      }
    }
    return S.activeScheduled;
  }

  function clearUndo() {
    S.undoStack = [];
    S.redoStack = [];
  }

  function captureCompanyHolidays() {
    const db = getDb();
    const list = db && db.settings && Array.isArray(db.settings.companyHolidays)
      ? db.settings.companyHolidays
      : [];
    return JSON.stringify(list);
  }

  function restoreCompanyHolidays(holJson) {
    if (typeof holJson !== 'string') return;
    const db = getDb();
    if (!db) return;
    const curList = db.settings && Array.isArray(db.settings.companyHolidays)
      ? db.settings.companyHolidays
      : [];
    if (JSON.stringify(curList) === holJson) return;
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    db.settings.companyHolidays = JSON.parse(holJson);
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
  }

  function pushUndo(label) {
    if (!S.activeDoc) return;
    S.undoStack.push({
      label: label || 'Edit schedule',
      snapshot: JSON.stringify(S.activeDoc),
      companyHolidays: captureCompanyHolidays(),
    });
    if (S.undoStack.length > MAX_UNDO) S.undoStack.shift();
    S.redoStack = [];
  }

  function undo() {
    if (S.undoStack.length === 0 || !S.activeDoc) return false;
    const item = S.undoStack.pop();
    S.redoStack.push({
      label: item.label,
      snapshot: JSON.stringify(S.activeDoc),
      companyHolidays: captureCompanyHolidays(),
    });
    S.activeDoc = JSON.parse(item.snapshot);
    restoreCompanyHolidays(item.companyHolidays);
    recomputeSchedule({ syncMilestones: true });
    scheduleSave();
    logChange(`Undo: ${item.label || 'Edit schedule'}`);
    S.hooks.rerender();
    return true;
  }

  function redo() {
    if (S.redoStack.length === 0 || !S.activeDoc) return false;
    const item = S.redoStack.pop();
    S.undoStack.push({
      label: item.label,
      snapshot: JSON.stringify(S.activeDoc),
      companyHolidays: captureCompanyHolidays(),
    });
    S.activeDoc = JSON.parse(item.snapshot);
    restoreCompanyHolidays(item.companyHolidays);
    recomputeSchedule({ syncMilestones: true });
    scheduleSave();
    logChange(`Redo: ${item.label || 'Edit schedule'}`);
    S.hooks.rerender();
    return true;
  }

  function flushPendingTimerNow() {
    if (!S.saveTimer) return;
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    if (!isDemoMode() && !isSessionLocked() && S.dirHandle && S.activeProjectId && S.activeDoc && !S.conflictRemoteText) {
      writeToFolder(false).catch(() => {});
    }
  }

  /* ---------- Session ---------- */
  function openSession(projectId) {
    const project = getProject(projectId);
    if (!project) return null;
    flushPendingTimerNow();
    S.activeProjectId = projectId;
    S.activeFileModified = 0;
    S.lastWrittenId = '';
    S.saveQueued = false;
    S.activeWasEncrypted = Boolean(getSessionPassphrase());
    S.conflictRemoteText = null;
    S.conflictRemoteDoc = null;
    S.conflictRemoteModified = 0;
    clearUndo();

    const cached = getCache()[projectId];
    S.activeDoc = (cached && D().normalizeGanttDoc(cached, project, getUserName()))
      || D().createEmptyGantt(project, getUserName(), projectId);

    const recRes = D().reconcileDbMilestonesIntoGantt(S.activeDoc, projectId, getDb());
    recomputeSchedule({ syncMilestones: false });
    if (recRes && recRes.changed && !isSandboxMode() && !isSessionLocked()) {
      getCache()[projectId] = S.activeDoc;
      persistCache();
    }

    if (isDemoMode()) {
      setSyncStatus('Demo Gantt (in-memory)', 'idle');
    } else if (isWhatIfMode()) {
      setSyncStatus('What-If Sandbox (in-memory)', 'idle');
    } else {
      setSyncStatus(S.dirHandle ? `Synced (${fileNameFor()})` : 'Saved locally in browser', S.dirHandle ? 'ok' : 'idle');
    }
    return S.activeDoc;
  }

  async function initFolder(opts = {}) {
    if (!isGanttModuleEnabled() || isSandboxMode()) {
      S.hooks.onBadges();
      return;
    }
    const allowPrompt = Boolean(opts && opts.allowPrompt);
    if (!S.dirHandle && supportsDirSync()) {
      if (!S.rememberedDirHandle) S.rememberedDirHandle = await loadRememberedDirHandle();
      if (S.rememberedDirHandle && await ensureDirPermission(S.rememberedDirHandle, allowPrompt)) {
        S.dirHandle = S.rememberedDirHandle;
      }
    }
    if (S.dirHandle) {
      await syncFromFolder({ silentMissing: true, silentErrors: true });
      await scanFolderForBadges({ force: false });
      startPolling();
    } else {
      S.hooks.onBadges();
    }
  }

  async function tryAutoReconnectFolder(opts = {}) {
    if (!isGanttModuleEnabled() || isSandboxMode() || isSessionLocked()) return false;
    const allowPrompt = Boolean(opts && opts.allowPrompt);
    if (!S.dirHandle && supportsDirSync()) {
      if (!S.rememberedDirHandle) S.rememberedDirHandle = await loadRememberedDirHandle();
      if (S.rememberedDirHandle && await ensureDirPermission(S.rememberedDirHandle, allowPrompt)) {
        S.dirHandle = S.rememberedDirHandle;
      }
    }
    if (S.dirHandle) {
      await scanFolderForBadges({ force: Boolean(opts && opts.force) });
      startPolling();
      S.hooks.onBadges();
      return true;
    }
    S.hooks.onBadges();
    return false;
  }

  async function scanFolderForBadges(opts = {}) {
    if (!isGanttModuleEnabled() || isSandboxMode() || !S.dirHandle || isSessionLocked()) return 0;
    if (S.isBackgroundScanning) {
      S.rescanQueued = true;
      if (opts && opts.force) S.rescanQueuedForce = true;
      return 0;
    }
    S.isBackgroundScanning = true;
    S.lastBackgroundPollAt = Date.now();
    const force = Boolean(opts && opts.force);
    const skipActive = Boolean(opts && opts.skipActive);
    const projects = getDb().projects || [];
    const cache = getCache();
    let updated = 0;
    try {
      for (const p of projects) {
        if (!p || !p.id || isSessionLocked() || !S.dirHandle) break;
        if (S.dirtyProjectIds.has(p.id)) continue;
        if (skipActive && p.id === S.activeProjectId) continue;
        if (p.id === S.activeProjectId && S.hooks.isDialogOpen() && (S.isSaving || S.saveTimer || S.saveQueued || S.conflictRemoteText)) continue;
        try {
          const fname = D().getGanttFilename(p, p.id);
          const fh = await withTimeout(S.dirHandle.getFileHandle(fname, { create: false }), IO_TIMEOUT_MS);
          const file = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
          const fileMod = Number(file.lastModified || 0);
          const knownMod = S.folderFileMtimes.get(p.id);
          if (!force && cache[p.id] && knownMod && fileMod > 0 && Math.abs(fileMod - knownMod) <= 500) continue;
          const raw = await readRawFileText(file);
          const { doc } = await D().decodeGanttFromText(raw, p, undefined, getUserName(), { silentPrompt: true });
          if (!isSessionLocked()) {
            cache[p.id] = doc;
            S.folderFileMtimes.set(p.id, fileMod);
            if (p.id === S.activeProjectId && !S.hooks.isDialogOpen()) {
              S.activeDoc = doc;
              S.activeFileModified = fileMod;
              recomputeSchedule({ syncMilestones: false });
            }
            updated++;
          }
        } catch (err) {
          if (err && err.name === 'NotFoundError') {
            if (S.folderFileMtimes.has(p.id)) {
              S.folderFileMtimes.delete(p.id);
              if (cache[p.id]) { delete cache[p.id]; updated++; }
            }
          } else if (isGanttConnectionError(err)) {
            handleFolderDisconnected(err, { silent: !S.hooks.isDialogOpen() });
            break;
          }
        }
      }
      if (updated > 0 && !isSessionLocked()) {
        persistCache();
        S.hooks.onBadges();
      }
      return updated;
    } finally {
      S.isBackgroundScanning = false;
      if (S.rescanQueued && isGanttModuleEnabled() && !isSessionLocked() && S.dirHandle && !isSandboxMode()) {
        const queuedForce = S.rescanQueuedForce;
        S.rescanQueued = false;
        S.rescanQueuedForce = false;
        setTimeout(() => {
          scanFolderForBadges({ force: queuedForce }).then(() => S.hooks.onBadges()).catch(() => {});
        }, 0);
      } else {
        S.rescanQueued = false;
        S.rescanQueuedForce = false;
      }
    }
  }

  function replaceDoc(doc, wasEncrypted, opts = {}) {
    S.activeDoc = doc;
    S.activeWasEncrypted = Boolean(wasEncrypted) || Boolean(getSessionPassphrase());
    S.conflictRemoteText = null;
    S.conflictRemoteDoc = null;
    recomputeSchedule({ syncMilestones: opts.syncMilestones !== false });
    getCache()[S.activeProjectId] = S.activeDoc;
    persistCache();
    S.hooks.onBadges();
  }

  function handleFolderDisconnected(err, opts = {}) {
    stopPolling();
    if (S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; }
    S.saveQueued = false;
    const lostHandle = S.dirHandle;
    S.dirHandle = null;
    const isPerm = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    if (isPerm && lostHandle) S.rememberedDirHandle = lostHandle;
    setSyncStatus('Gantt folder disconnected — reconnect to sync', 'error');
    if (!opts.silent) {
      toast('Gantt shared folder connection lost. Reconnect the Gantt folder to resume syncing.', 'warning');
    }
    S.hooks.rerender();
    S.hooks.onBadges();
  }

  async function getFileHandleForName(fname, create) {
    if (!S.dirHandle || !fname) return null;
    try {
      return await withTimeout(S.dirHandle.getFileHandle(fname, { create: Boolean(create) }), IO_TIMEOUT_MS);
    } catch (err) {
      if (!create && err && err.name === 'NotFoundError') return null;
      throw err;
    }
  }

  async function getFileHandle(create) {
    if (!S.dirHandle || !S.activeProjectId) return null;
    return getFileHandleForName(fileNameFor(), create);
  }

  async function afterFolderConnected() {
    toast(`Linked Gantt folder: ${S.dirHandle.name}`, 'success');
    syncGanttMetaToMainDb(S.dirHandle);
    S.folderFileMtimes.clear();
    if (S.activeProjectId && S.hooks.isDialogOpen()) {
      const localTasks = (S.activeDoc && Array.isArray(S.activeDoc.tasks)) ? S.activeDoc.tasks : [];
      const hadLocalDirty = S.dirtyProjectIds.has(S.activeProjectId) || localTasks.length > 0;
      const existingFh = await getFileHandle(false).catch(() => null);
      if (existingFh && hadLocalDirty && localTasks.length > 0) {
        try {
          const file = await withTimeout(existingFh.getFile(), IO_TIMEOUT_MS);
          const remoteText = await readRawFileText(file);
          const { doc: remoteDoc } = await D().decodeGanttFromText(remoteText, getProject(S.activeProjectId), undefined, getUserName(), { silentPrompt: true });
          const diff = D().computeConflictDiff(S.activeDoc, remoteDoc);
          const differs = diff.addedRemote.length > 0 || diff.modifiedBoth.length > 0 || diff.onlyLocal.length > 0;
          if (differs) {
            S.conflictRemoteText = remoteText;
            S.conflictRemoteDoc = remoteDoc;
            S.conflictRemoteModified = file.lastModified || Date.now();
            setSyncStatus('Folder file differs from local tasks — choose merge, load, or overwrite', 'warn');
            S.hooks.rerender();
            startPolling();
            await scanFolderForBadges({ force: true, skipActive: true });
            S.hooks.onBadges();
            return;
          }
        } catch (_e) {}
      }
      const loaded = await syncFromFolder({ silentMissing: true });
      if (!loaded && S.activeDoc && S.activeDoc.tasks.length > 0) await writeToFolder(false);
      S.hooks.rerender();
    }
    await scanFolderForBadges({ force: true, skipActive: Boolean(S.activeProjectId && S.hooks.isDialogOpen()) });
    startPolling();
    S.hooks.onBadges();
  }

  async function linkFolder() {
    if (isDemoMode()) { toast('Folder linking is disabled in Demo mode.', 'info'); return; }
    if (isWhatIfMode()) { toast('Folder linking is disabled in What-If Sandbox.', 'info'); return; }
    if (!supportsDirSync()) { toast('Direct folder auto-sync requires desktop Chrome or Edge. Use Save / Load JSON in other browsers.', 'info'); return; }
    try {
      const handle = await window.showDirectoryPicker({ id: 'pulseplan-gantt-folder', mode: 'readwrite' });
      if (!(await ensureDirPermission(handle, true))) { toast('Folder permission was not granted.', 'warning'); return; }
      S.dirHandle = handle;
      S.rememberedDirHandle = handle;
      await saveRememberedDirHandle(handle);
      await afterFolderConnected();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      toast((err && err.message) || 'Could not link Gantt folder.', 'error');
    }
  }

  async function reconnectFolder() {
    if (!S.rememberedDirHandle) return linkFolder();
    try {
      if (!(await ensureDirPermission(S.rememberedDirHandle, true))) { toast('Folder permission not granted.', 'warning'); return; }
      S.dirHandle = S.rememberedDirHandle;
      await afterFolderConnected();
    } catch (_e) { await linkFolder(); }
  }

  async function syncFromFolder(opts = {}) {
    if (!isGanttModuleEnabled() || isSandboxMode() || !S.dirHandle || !S.activeProjectId || isSessionLocked()) return false;
    const targetProjectId = S.activeProjectId;
    const targetFileName = fileNameFor(targetProjectId);
    const project = getProject(targetProjectId);
    try {
      const fh = await getFileHandleForName(targetFileName, false);
      if (!fh) {
        if (S.activeProjectId === targetProjectId) S.activeFileModified = 0;
        if (!opts.silentMissing) toast(`No existing ${targetFileName} in folder yet. First edit will create it.`, 'info');
        return false;
      }
      const file = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
      const rawText = await readRawFileText(file);
      const { doc, wasEncrypted } = await D().decodeGanttFromText(rawText, project, undefined, getUserName(), {
        silentPrompt: Boolean(opts.silentErrors),
      });
      if (isSessionLocked() || S.activeProjectId !== targetProjectId) return false;
      if (!opts.forceDiscard && S.dirtyProjectIds.has(targetProjectId) && S.activeDoc) {
        const diff = D().computeConflictDiff(S.activeDoc, doc);
        const differs = diff.addedRemote.length > 0 || diff.modifiedBoth.length > 0 || diff.onlyLocal.length > 0;
        if (differs) {
          S.conflictRemoteText = rawText;
          S.conflictRemoteDoc = doc;
          S.conflictRemoteModified = Number(file.lastModified || Date.now());
          setSyncStatus('Conflict detected — local edits preserved', 'warn');
          S.hooks.rerender();
          return false;
        }
      }
      S.activeDoc = doc;
      D().reconcileDbMilestonesIntoGantt(S.activeDoc, targetProjectId, getDb());
      recomputeSchedule({ syncMilestones: false });
      const loadedMod = Number(file.lastModified || 0);
      S.activeFileModified = loadedMod;
      S.folderFileMtimes.set(targetProjectId, loadedMod);
      S.lastWrittenId = extractWriteId(rawText) || (doc.meta && doc.meta.lastWriteId) || '';
      S.activeWasEncrypted = wasEncrypted || Boolean(getSessionPassphrase());
      S.dirtyProjectIds.delete(targetProjectId);
      getCache()[targetProjectId] = S.activeDoc;
      persistCache();
      S.conflictRemoteText = null;
      S.conflictRemoteDoc = null;
      S.conflictRemoteModified = 0;
      setSyncStatus(`${S.activeWasEncrypted ? 'Encrypted & synced' : 'Synced'} (${targetFileName})`, 'ok');
      S.hooks.onBadges();
      return true;
    } catch (err) {
      if (isGanttConnectionError(err) && err.name !== 'NotFoundError') {
        handleFolderDisconnected(err);
      } else {
        setSyncStatus((err && err.message) || 'Sync read failed', 'error');
        if (!opts.silentErrors) toast((err && err.message) || 'Could not read Gantt file from folder.', 'error');
      }
      return false;
    }
  }

  async function writeToFolder(forceOverwrite) {
    if (isSandboxMode()) return false;
    if (isSessionLocked() && !S.isFlushingForLock) return false;
    if (!S.dirHandle || !S.activeProjectId || !S.activeDoc) return false;
    if (S.isSaving) { S.saveQueued = true; return false; }
    S.isSaving = true;
    S.saveQueued = false;

    const targetProjectId = S.activeProjectId;
    const targetFileName = fileNameFor(targetProjectId);
    const project = getProject(targetProjectId);
    const writeVer = S.editVersions.get(targetProjectId) || 0;
    const docClone = JSON.parse(JSON.stringify(S.activeDoc));
    const requireEnc = S.activeWasEncrypted || Boolean(getSessionPassphrase());
    const knownModified = S.activeFileModified;
    const knownWriteId = S.lastWrittenId || (docClone.meta && docClone.meta.lastWriteId) || '';
    let writable = null;

    try {
      if (!forceOverwrite) {
        const existingFh = await getFileHandleForName(targetFileName, false);
        if (existingFh) {
          const existing = await withTimeout(existingFh.getFile(), IO_TIMEOUT_MS);
          const existingMod = Number(existing.lastModified || 0);
          const remoteChanged = (knownModified > 0 && existingMod > knownModified + 500);
          const newlyCreatedRemote = (knownModified === 0);
          if (remoteChanged || newlyCreatedRemote) {
            const remoteText = await readRawFileText(existing);
            if (remoteText && remoteText.trim().length > 2) {
              const diskWriteId = extractWriteId(remoteText);
              const sameWrite = Boolean(diskWriteId && knownWriteId && diskWriteId === knownWriteId);
              if (!sameWrite) {
                if (S.activeProjectId === targetProjectId) {
                  S.conflictRemoteText = remoteText;
                  S.conflictRemoteModified = existingMod || Date.now();
                  S.conflictRemoteDoc = null;
                  try {
                    S.conflictRemoteDoc = (await D().decodeGanttFromText(remoteText, project, undefined, getUserName(), { silentPrompt: true })).doc;
                  } catch (_e) {}
                  setSyncStatus('Conflict detected — auto-save paused', 'warn');
                  S.hooks.rerender();
                }
                return false;
              }
            }
          }
        }
      }

      const fh = await getFileHandleForName(targetFileName, true);
      if (!fh) return false;

      docClone.meta = docClone.meta || {};
      docClone.meta.revision = (Number(docClone.meta.revision) || 0) + 1;
      docClone.meta.lastModifiedAt = new Date().toISOString();
      docClone.meta.lastModifiedBy = getUserName();
      const writeId = D().makeId('gw');
      docClone.meta.lastWriteId = writeId;

      const { text, encrypted } = await D().encodeGanttForDisk(docClone, requireEnc);
      writable = await withTimeout(fh.createWritable(), IO_TIMEOUT_MS);
      await withTimeout(writable.write(text), IO_TIMEOUT_MS);
      await withTimeout(writable.close(), IO_TIMEOUT_MS);
      writable = null;

      let postModified = Date.now();
      try {
        const postFile = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
        if (postFile && postFile.lastModified) postModified = Number(postFile.lastModified);
      } catch (_e) {}

      const latestVer = S.editVersions.get(targetProjectId) || 0;
      const hasNewerEdits = latestVer !== writeVer || Boolean(S.saveTimer) || Boolean(S.saveQueued);
      if (!hasNewerEdits) {
        getCache()[targetProjectId] = docClone;
        persistCache();
        S.dirtyProjectIds.delete(targetProjectId);
      } else {
        S.dirtyProjectIds.add(targetProjectId);
        S.saveQueued = true;
      }
      S.folderFileMtimes.set(targetProjectId, postModified);

      if (S.activeProjectId === targetProjectId) {
        if (S.activeDoc && !hasNewerEdits) S.activeDoc.meta = { ...docClone.meta };
        S.activeFileModified = postModified;
        S.lastWrittenId = writeId;
        if (encrypted) S.activeWasEncrypted = true;
        S.conflictRemoteText = null;
        S.conflictRemoteDoc = null;
        S.conflictRemoteModified = 0;
        setSyncStatus(`${encrypted ? 'Encrypted & synced' : 'Synced'} (${targetFileName})`, 'ok');
      }
      S.hooks.onBadges();
      return true;
    } catch (err) {
      if (writable && typeof writable.abort === 'function') {
        try { await writable.abort(); } catch (_a) {}
      }
      if (err && err.code === 'PASSPHRASE_LOCKED') {
        setSyncStatus('Passphrase locked — unlock to save encrypted Gantt', 'warn');
        toast(err.message, 'warning');
        if (!isSessionLocked() && typeof openSyncEncryptionDialog === 'function') {
          openSyncEncryptionDialog('Unlock your session passphrase to resume encrypted Gantt auto-save.');
        }
      } else if (isGanttConnectionError(err)) {
        handleFolderDisconnected(err);
      } else {
        setSyncStatus((err && err.message) || 'Auto-save failed', 'error');
        toast((err && err.message) || 'Failed to save Gantt file.', 'error');
      }
      return false;
    } finally {
      S.isSaving = false;
      if (S.saveQueued && S.dirHandle && S.activeProjectId && (!isSessionLocked() || S.isFlushingForLock)) {
        S.saveQueued = false;
        setTimeout(() => { writeToFolder(false); }, 150);
      }
    }
  }

  function scheduleSave() {
    if (!S.activeProjectId || !S.activeDoc || isSessionLocked()) return;
    if (isDemoMode()) {
      getCache()[S.activeProjectId] = S.activeDoc;
      S.hooks.onBadges();
      setSyncStatus('Demo Gantt (in-memory)', 'idle');
      return;
    }
    if (isWhatIfMode()) {
      getCache()[S.activeProjectId] = S.activeDoc;
      S.hooks.onBadges();
      setSyncStatus('What-If Sandbox (in-memory)', 'idle');
      return;
    }
    const nextVer = (S.editVersions.get(S.activeProjectId) || 0) + 1;
    S.editVersions.set(S.activeProjectId, nextVer);
    S.dirtyProjectIds.add(S.activeProjectId);
    getCache()[S.activeProjectId] = S.activeDoc;
    persistCache();
    S.hooks.onBadges();
    if (!S.dirHandle) {
      setSyncStatus('Saved locally in browser', 'idle');
      return;
    }
    setSyncStatus('Saving...', 'idle');
    if (S.saveTimer) clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(() => {
      S.saveTimer = null;
      writeToFolder(false);
    }, SAVE_DEBOUNCE_MS);
  }

  async function pollOnce() {
    if (!isGanttModuleEnabled() || isSandboxMode() || !S.dirHandle || isSessionLocked()) return;
    const dialogOpen = Boolean(S.hooks.isDialogOpen() && S.activeProjectId);
    if (!dialogOpen) {
      await scanFolderForBadges({ force: false });
      return;
    }
    if (S.isSaving || S.saveTimer || S.saveQueued || S.conflictRemoteText) return;
    try {
      const fh = await getFileHandle(false);
      if (fh) {
        const file = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
        const fileMod = Number(file.lastModified || 0);
        const changed = (S.activeFileModified > 0 && fileMod > S.activeFileModified + 500)
          || (S.activeFileModified === 0 && fileMod > 0);
        if (changed) {
          const rawText = await readRawFileText(file);
          const diskWriteId = extractWriteId(rawText);
          if (diskWriteId && S.lastWrittenId && diskWriteId === S.lastWrittenId) {
            S.activeFileModified = Math.max(S.activeFileModified, fileMod);
            S.folderFileMtimes.set(S.activeProjectId, S.activeFileModified);
          } else if (S.dirtyProjectIds.has(S.activeProjectId)) {
            S.conflictRemoteText = rawText;
            S.conflictRemoteModified = fileMod;
            S.conflictRemoteDoc = null;
            try {
              S.conflictRemoteDoc = (await D().decodeGanttFromText(rawText, getProject(S.activeProjectId), undefined, getUserName(), { silentPrompt: true })).doc;
            } catch (_e) {}
            setSyncStatus('Conflict detected — auto-save paused', 'warn');
            S.hooks.rerender();
            return;
          } else if (await syncFromFolder({ silentMissing: true, silentErrors: true })) {
            toast('Gantt schedule updated from shared folder.', 'info');
            S.hooks.rerender();
          }
        }
      }
      await scanFolderForBadges({ force: false, skipActive: true });
    } catch (err) {
      if (isGanttConnectionError(err) && err.name !== 'NotFoundError') {
        handleFolderDisconnected(err);
      }
    }
  }

  async function pollFolderBackground(opts = {}) {
    if (!isGanttModuleEnabled() || isSessionLocked()) return false;
    const force = Boolean(opts && opts.force);
    const allowPrompt = Boolean(opts && opts.allowPrompt);
    const minIntervalMs = Number(opts && opts.minIntervalMs) || 0;
    if (!force && minIntervalMs > 0 && (Date.now() - S.lastBackgroundPollAt) < minIntervalMs && S.dirHandle) {
      return true;
    }
    if (!S.dirHandle) {
      return tryAutoReconnectFolder({ allowPrompt, force });
    }
    if (!S.pollTimer) startPolling();
    if (force) {
      if (S.hooks.isDialogOpen() && S.activeProjectId) await pollOnce();
      const updated = await scanFolderForBadges({ force: true, skipActive: Boolean(S.hooks.isDialogOpen() && S.activeProjectId) });
      S.hooks.onBadges();
      if (opts && opts.notify) {
        toast(updated > 0 ? `Synced ${updated} Gantt file${updated === 1 ? '' : 's'} from "${S.dirHandle.name}".` : `All Gantt files in "${S.dirHandle.name}" are up to date.`, 'success');
      }
      return true;
    }
    await pollOnce();
    S.hooks.onBadges();
    return true;
  }

  function startPolling() {
    stopPolling();
    if (isGanttModuleEnabled() && S.dirHandle && !isSessionLocked()) {
      S.pollTimer = setInterval(pollOnce, POLL_MS);
    }
  }
  function stopPolling() {
    if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
  }

  async function flushBeforeLock() {
    if (isSandboxMode()) return;
    const waitStart = Date.now();
    while (S.isSaving && Date.now() - waitStart < 4500) {
      await new Promise(r => setTimeout(r, 60));
    }
    if (S.saveTimer) {
      clearTimeout(S.saveTimer);
      S.saveTimer = null;
      if (S.dirHandle && S.activeProjectId && S.activeDoc && !S.conflictRemoteText) {
        S.isFlushingForLock = true;
        try { await writeToFolder(false); } finally { S.isFlushingForLock = false; }
      }
    } else if ((S.saveQueued || S.syncStatusText === 'Saving...' || S.dirtyProjectIds.has(S.activeProjectId)) && S.dirHandle && S.activeProjectId && S.activeDoc && !S.conflictRemoteText) {
      S.saveQueued = false;
      S.isFlushingForLock = true;
      try { await writeToFolder(false); } finally { S.isFlushingForLock = false; }
    }
  }

  function clearMemoryAndStopSync() {
    stopPolling();
    if (S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; }
    S.saveQueued = false;
    S.isFlushingForLock = false;
    S.dirHandle = null;
    S.activeProjectId = '';
    S.activeDoc = null;
    S.activeScheduled = null;
    S.activeFileModified = 0;
    S.lastWrittenId = '';
    S.conflictRemoteText = null;
    S.conflictRemoteDoc = null;
    S.conflictRemoteModified = 0;
    S.cache = {};
    S.demoCache = null;
    S.whatIfCache = null;
    clearUndo();
    S.dirtyProjectIds.clear();
    S.editVersions.clear();
    S.rescanQueued = false;
    S.rescanQueuedForce = false;
    S.folderFileMtimes.clear();
    S.lastBackgroundPollAt = 0;
    try {
      const k = D().CACHE_KEY;
      if (typeof safeRemoveStorage === 'function') safeRemoveStorage(k);
      else if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
    } catch (_e) {}
  }

  async function reencryptAllGanttFilesInFolder(oldPass, newPass) {
    const mainMeta = getLiveDbRef()?.settings?.ganttFolder || {};
    if (!oldPass || !newPass || typeof decryptPulsePlanData !== 'function' || typeof encryptPulsePlanData !== 'function') {
      return { attempted: false, rotatedCount: 0, failedFiles: [], needsAttention: Boolean(mainMeta.enabled) };
    }
    const wasPolling = Boolean(S.pollTimer);
    stopPolling();
    if (S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; }
    const waitStart = Date.now();
    while (S.isSaving && Date.now() - waitStart < 5000) {
      await new Promise(r => setTimeout(r, 60));
    }
    let dir = S.dirHandle;
    if (!dir && supportsDirSync()) {
      const rem = S.rememberedDirHandle || await loadRememberedDirHandle();
      if (rem && await ensureDirPermission(rem, true)) {
        dir = rem;
        S.dirHandle = rem;
      }
    }
    if (!dir || typeof dir.values !== 'function') {
      if (wasPolling) startPolling();
      return { attempted: false, rotatedCount: 0, failedFiles: [], needsAttention: Boolean(mainMeta.enabled) };
    }
    let rotatedCount = 0;
    const failedFiles = [];
    const fmt = encFormat();
    const projs = getLiveDbRef()?.projects || [];
    try {
      for await (const entry of dir.values()) {
        if (!entry || entry.kind !== 'file' || !/^gantt_.*\.json$/i.test(entry.name)) continue;
        let writable = null;
        try {
          const file = await withTimeout(entry.getFile(), IO_TIMEOUT_MS);
          const rawText = await readRawFileText(file);
          let parsed = null;
          try { parsed = JSON.parse(rawText); } catch (_e) { continue; }
          if (!parsed || parsed.format !== fmt) continue;
          const plain = await decryptPulsePlanData(parsed, oldPass);
          const plainObj = typeof plain === 'string' ? JSON.parse(plain) : plain;
          const newEnv = await encryptPulsePlanData(plainObj, newPass);
          const outEnv = { ...newEnv, type: 'pulseplan-gantt' };
          if (parsed.writeId) outEnv.writeId = parsed.writeId;
          writable = await withTimeout(entry.createWritable(), IO_TIMEOUT_MS);
          await withTimeout(writable.write(JSON.stringify(outEnv, null, 2)), IO_TIMEOUT_MS);
          await withTimeout(writable.close(), IO_TIMEOUT_MS);
          writable = null;
          let postMod = Date.now();
          try {
            const pf = await withTimeout(entry.getFile(), IO_TIMEOUT_MS);
            if (pf && pf.lastModified) postMod = Number(pf.lastModified);
          } catch (_mErr) {}
          const matchedProj = projs.find(p => p && fileNameFor(p.id) === entry.name);
          if (matchedProj) {
            S.folderFileMtimes.set(matchedProj.id, postMod);
            if (S.activeProjectId === matchedProj.id) S.activeFileModified = postMod;
          }
          rotatedCount++;
        } catch (_fileErr) {
          if (writable && typeof writable.abort === 'function') {
            try { await writable.abort(); } catch (_a) {}
          }
          failedFiles.push(entry.name);
        }
      }
    } catch (_iterErr) {
      return { attempted: true, rotatedCount, failedFiles: [...failedFiles, '(folder read error)'], needsAttention: true };
    } finally {
      if (wasPolling && S.dirHandle) startPolling();
    }
    return { attempted: true, rotatedCount, failedFiles, needsAttention: failedFiles.length > 0 };
  }

  async function onProjectCodeRenamed(projectId, prevCode, nextCode) {
    if (!projectId || !prevCode || !nextCode || prevCode === nextCode) return;
    const cache = getCache();
    const prevName = D().getGanttFilename({ id: projectId, code: prevCode }, projectId);
    const nextName = D().getGanttFilename({ id: projectId, code: nextCode }, projectId);
    if (prevName === nextName) return;

    let docToCarry = cache[projectId] || null;
    if (S.dirHandle && !isDemoMode()) {
      let w = null;
      try {
        const oldFh = await getFileHandleForName(prevName, false);
        const newFhCheck = await getFileHandleForName(nextName, false);
        if (oldFh && !newFhCheck) {
          const file = await withTimeout(oldFh.getFile(), IO_TIMEOUT_MS);
          const rawText = await readRawFileText(file);
          const proj = getProject(projectId);
          const { doc, wasEncrypted } = await D().decodeGanttFromText(rawText, proj, undefined, getUserName(), { silentPrompt: true });
          doc.projectCode = nextCode;
          docToCarry = doc;
          const newFh = await getFileHandleForName(nextName, true);
          const { text } = await D().encodeGanttForDisk(doc, wasEncrypted || Boolean(getSessionPassphrase()));
          w = await withTimeout(newFh.createWritable(), IO_TIMEOUT_MS);
          await withTimeout(w.write(text), IO_TIMEOUT_MS);
          await withTimeout(w.close(), IO_TIMEOUT_MS);
          w = null;
        }
      } catch (_e) {
        if (w && typeof w.abort === 'function') {
          try { await w.abort(); } catch (_a) {}
        }
      }
    }
    if (docToCarry) {
      docToCarry.projectCode = nextCode;
      cache[projectId] = docToCarry;
      if (S.activeProjectId === projectId && S.activeDoc) S.activeDoc.projectCode = nextCode;
      persistCache();
      S.hooks.onBadges();
    }
  }

  function getFolderSyncSummary() {
    const dbMeta = getLiveDbRef()?.settings?.ganttFolder || null;
    return {
      supported: supportsDirSync(),
      connected: Boolean(S.dirHandle),
      folderName: S.dirHandle ? String(S.dirHandle.name || '') : '',
      rememberedName: (!S.dirHandle && S.rememberedDirHandle) ? String(S.rememberedDirHandle.name || '') : '',
      dbFolderName: (dbMeta && dbMeta.enabled && dbMeta.folderName) ? String(dbMeta.folderName) : '',
    };
  }

  function getTaskCount(projectId) {
    const doc = getCache()[projectId];
    return doc && Array.isArray(doc.tasks) ? doc.tasks.length : 0;
  }

  function downloadText(filename, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 10000);
  }

  G.core = {
    state: S,
    getDb,
    getLiveDbRef,
    getProject,
    getUserName,
    toast,
    getCache,
    persistCache,
    supportsDirSync,
    getSessionPassphrase,
    isGanttModuleEnabled,
    hasActiveMspLink,
    isWhatIfMode,
    discardWhatIfCache,
    commitWhatIfCache,
    setSyncStatus,
    logChange,
    recomputeSchedule,
    pushUndo,
    undo,
    redo,
    canUndo: () => S.undoStack.length > 0,
    canRedo: () => S.redoStack.length > 0,
    openSession,
    initFolder,
    tryAutoReconnectFolder,
    scanFolderForBadges,
    pollFolderBackground,
    getFolderSyncSummary,
    replaceDoc,
    linkFolder,
    reconnectFolder,
    syncFromFolder,
    writeToFolder,
    scheduleSave,
    pollOnce,
    startPolling,
    stopPolling,
    flushPendingTimerNow,
    flushBeforeLock,
    clearMemoryAndStopSync,
    reencryptAllGanttFilesInFolder,
    onProjectCodeRenamed,
    getTaskCount,
    downloadText,
    fileNameFor,
  };
})();

/* ============================================================================
 * 56. MAIN DATABASE PERIODIC READ/WRITE SPLIT
 *
 * Splits older whole periods of ALL allocation tasks (open & closed) and
 * comments into transparent read/write shard files (`period_<YYYY>.json`,
 * `period_<YYYY>-H1.json`, or `period_<YYYY>-Q1.json`). Compact numeric
 * `allocations` & `capacityOverrides` stay in the Main DB so all-time project
 * budgets, utilisation, and Pareto analytics remain exact without loading
 * older shard files.
 *
 * Loaded shards are merged directly into `liveDB.allocationTasks` and
 * `liveDB.comments` as normal editable records (zero read-only restrictions),
 * flushed back to their shard files on save when dirty, and stripped from the
 * Main DB disk payload only when safely flushed.
 * ============================================================================ */

(function () {
  'use strict';

  const SHARD_TYPE = 'pulseplan-period-shard';
  const SHARD_SCHEMA_VERSION = 1;
  const DEFAULT_POLICY = {
    enabled: true,
    granularity: 'year', // 'year' | 'half' | 'quarter'
    maxDbSizeKb: 1024,
    keepRecentWeeks: 12,
  };
  const ALLOWED_GRANULARITIES = new Set(['year', 'half', 'quarter']);
  const MIN_KEEP_RECENT_WEEKS = 9;
  const HYSTERESIS_RATIO = 0.75;
  const IO_TIMEOUT_MS = 15000;
  const SHARD_ID_RE = /^(\d{4})(?:-(H[12]|Q[1-4]))?$/;

  // In-memory registry of shards currently merged (read/write) into liveDB.
  // Maps shardId -> { id, filename, granularity, lastSavedCanonical, lastPayload, lastModified, encrypted, fileHandle }
  const loadedShards = new Map();
  const inFlightLoads = new Set();
  const inFlightLoadPromises = new Map();
  const failedAutoLoads = new Map(); // shardId -> timestampMs
  const AUTO_LOAD_RETRY_COOLDOWN_MS = 30000;
  let isSplitting = false;
  let hasWarnedNoFolder = false;
  let lastAutoSplitAt = 0;

  function safeEncFormat() {
    return typeof PP_ENC_FORMAT !== 'undefined' ? PP_ENC_FORMAT : 'pulseplan-encrypted-v1';
  }

  function safeEscape(s) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(s ?? ''));
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeFormatBytes(bytes) {
    if (typeof formatBytes === 'function') return formatBytes(bytes);
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function safeToast(msg, type = 'info') {
    if (typeof showToast === 'function') showToast(msg, type);
  }

  function withIoTimeout(promise, label) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label || 'Period split I/O'} timed out`)), IO_TIMEOUT_MS);
      Promise.resolve(promise).then(
        (v) => { clearTimeout(timer); resolve(v); },
        (e) => { clearTimeout(timer); reject(e); }
      );
    });
  }

  function getWorkspaceDirHandle(override) {
    if (override) return override;
    if (typeof window !== 'undefined' && typeof window.ppGetWorkspaceDirHandleForPeriodSplit === 'function') {
      return window.ppGetWorkspaceDirHandleForPeriodSplit();
    }
    if (typeof window !== 'undefined' && typeof window.ppGetWorkspaceDirHandleForArchive === 'function') {
      return window.ppGetWorkspaceDirHandleForArchive();
    }
    return null;
  }

  function isPassphraseActive() {
    return Boolean(typeof ppSyncPassphrase === 'string' && ppSyncPassphrase.length >= 8);
  }

  function isSandboxOrLocked() {
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return true;
    if (typeof ui !== 'undefined' && ui && (ui.demoMode || ui.whatIfMode)) return true;
    return false;
  }

  function getDb(dbOverride) {
    if (dbOverride && typeof dbOverride === 'object') return dbOverride;
    if (typeof getActiveDB === 'function') return getActiveDB();
    return null;
  }

  function getPolicy(db, opts = {}) {
    const raw = (db && db.settings && db.settings.periodSplit && typeof db.settings.periodSplit === 'object')
      ? db.settings.periodSplit
      : {};
    const enabled = opts.enabled !== undefined ? Boolean(opts.enabled) : (raw.enabled !== false);
    const rawGran = opts.granularity !== undefined ? opts.granularity : raw.granularity;
    const granularity = ALLOWED_GRANULARITIES.has(rawGran) ? rawGran : DEFAULT_POLICY.granularity;
    const rawMaxKb = opts.maxDbSizeKb !== undefined ? opts.maxDbSizeKb : (raw.maxDbSizeKb ?? DEFAULT_POLICY.maxDbSizeKb);
    const maxDbSizeKb = Math.max(64, Math.min(51200, parseInt(rawMaxKb, 10) || DEFAULT_POLICY.maxDbSizeKb));
    const rawKeep = opts.keepRecentWeeks !== undefined ? opts.keepRecentWeeks : (raw.keepRecentWeeks ?? DEFAULT_POLICY.keepRecentWeeks);
    const keepRecentWeeks = Math.max(MIN_KEEP_RECENT_WEEKS, Math.min(260, parseInt(rawKeep, 10) || DEFAULT_POLICY.keepRecentWeeks));
    return { enabled, granularity, maxDbSizeKb, keepRecentWeeks };
  }

  function getManifestShards(db) {
    const raw = db && db.settings && db.settings.periodSplit && db.settings.periodSplit.shards;
    return Array.isArray(raw) ? raw.filter(s => s && typeof s === 'object' && SHARD_ID_RE.test(String(s.id || ''))) : [];
  }

  /* ==========================================================================
   * PERIOD / SHARD BOUNDS MATH (Pure)
   * ========================================================================== */

  function isWeekKey(pk) {
    return /^\d{4}-W\d{2}$/.test(String(pk || ''));
  }

  function isMonthKey(pk) {
    return /^\d{4}-\d{2}$/.test(String(pk || ''));
  }

  function parseCommentKey(key) {
    const parts = String(key || '').split('::');
    if (parts.length < 3) return null;
    const periodKey = parts[parts.length - 1];
    const projId = parts[parts.length - 2];
    const deptId = parts.slice(0, parts.length - 2).join('::');
    return { deptId, projId, periodKey };
  }

  function taskEffectiveWeek(t) {
    return String((t && (t.currentWeek || t.originWeek)) || '');
  }

  function getShardBounds(shardId) {
    const id = String(shardId || '').trim();
    const m = id.match(SHARD_ID_RE);
    if (!m) return null;
    const year = m[1];
    const sub = m[2] || '';
    if (!sub) {
      return { id: year, granularity: 'year', minWeek: `${year}-W01`, maxWeek: `${year}-W53`, minMonth: `${year}-01`, maxMonth: `${year}-12` };
    }
    if (sub === 'H1') {
      return { id, granularity: 'half', minWeek: `${year}-W01`, maxWeek: `${year}-W26`, minMonth: `${year}-01`, maxMonth: `${year}-06` };
    }
    if (sub === 'H2') {
      return { id, granularity: 'half', minWeek: `${year}-W27`, maxWeek: `${year}-W53`, minMonth: `${year}-07`, maxMonth: `${year}-12` };
    }
    if (sub === 'Q1') {
      return { id, granularity: 'quarter', minWeek: `${year}-W01`, maxWeek: `${year}-W13`, minMonth: `${year}-01`, maxMonth: `${year}-03` };
    }
    if (sub === 'Q2') {
      return { id, granularity: 'quarter', minWeek: `${year}-W14`, maxWeek: `${year}-W26`, minMonth: `${year}-04`, maxMonth: `${year}-06` };
    }
    if (sub === 'Q3') {
      return { id, granularity: 'quarter', minWeek: `${year}-W27`, maxWeek: `${year}-W39`, minMonth: `${year}-07`, maxMonth: `${year}-09` };
    }
    if (sub === 'Q4') {
      return { id, granularity: 'quarter', minWeek: `${year}-W40`, maxWeek: `${year}-W53`, minMonth: `${year}-10`, maxMonth: `${year}-12` };
    }
    return null;
  }

  function getShardIdForPeriodKey(pk, granularity = 'year') {
    const s = String(pk || '').trim();
    const g = ALLOWED_GRANULARITIES.has(granularity) ? granularity : 'year';
    if (isWeekKey(s)) {
      const yr = s.slice(0, 4);
      const wk = parseInt(s.slice(6, 8), 10);
      if (g === 'year') return yr;
      if (g === 'half') return wk <= 26 ? `${yr}-H1` : `${yr}-H2`;
      if (wk <= 13) return `${yr}-Q1`;
      if (wk <= 26) return `${yr}-Q2`;
      if (wk <= 39) return `${yr}-Q3`;
      return `${yr}-Q4`;
    }
    if (isMonthKey(s)) {
      const yr = s.slice(0, 4);
      const mo = parseInt(s.slice(5, 7), 10);
      if (g === 'year') return yr;
      if (g === 'half') return mo <= 6 ? `${yr}-H1` : `${yr}-H2`;
      if (mo <= 3) return `${yr}-Q1`;
      if (mo <= 6) return `${yr}-Q2`;
      if (mo <= 9) return `${yr}-Q3`;
      return `${yr}-Q4`;
    }
    return null;
  }

  function periodKeyMatchesShard(pk, shard) {
    const s = typeof shard === 'string' ? shard : (shard && shard.id);
    const bounds = getShardBounds(s);
    if (!bounds) return false;
    const p = String(pk || '').trim();
    if (isWeekKey(p)) return p >= bounds.minWeek && p <= bounds.maxWeek;
    if (isMonthKey(p)) return p >= bounds.minMonth && p <= bounds.maxMonth;
    return false;
  }

  function findOwningShard(pk, db) {
    const shards = getManifestShards(db);
    for (let i = 0; i < shards.length; i++) {
      if (periodKeyMatchesShard(pk, shards[i])) return shards[i];
    }
    return null;
  }

  function shardFilenameFor(id, manifestEntry = null) {
    if (manifestEntry && manifestEntry.filename) return String(manifestEntry.filename).trim();
    return `period_${id}.json`;
  }

  /* ==========================================================================
   * CANONICAL EXTRACTION, STRIPPING & MERGING
   * ========================================================================== */

  function stripTransientTaskFlags(t) {
    const clone = { ...t };
    delete clone.isMissedTrace;
    return clone;
  }

  function canonicalShardContent(tasks, comments) {
    const sortedTasks = (Array.isArray(tasks) ? tasks : [])
      .filter(t => t && typeof t === 'object')
      .map(stripTransientTaskFlags)
      .sort((a, b) =>
        taskEffectiveWeek(a).localeCompare(taskEffectiveWeek(b))
        || String(a.id || '').localeCompare(String(b.id || ''))
        || String(a.text || '').localeCompare(String(b.text || ''))
      );
    const sortedComments = {};
    if (comments && typeof comments === 'object') {
      Object.keys(comments).sort().forEach(k => {
        const val = comments[k];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          sortedComments[k] = String(val);
        }
      });
    }
    return JSON.stringify({ tasks: sortedTasks, comments: sortedComments });
  }

  function extractShardDataFromDb(db, shard) {
    const shardId = typeof shard === 'string' ? shard : (shard && shard.id);
    const bounds = getShardBounds(shardId);
    const tasks = [];
    const comments = {};
    if (!db || !bounds) {
      return {
        type: SHARD_TYPE,
        schemaVersion: SHARD_SCHEMA_VERSION,
        shardId: shardId || '',
        granularity: bounds ? bounds.granularity : 'year',
        minWeek: '',
        maxWeek: '',
        updatedAt: new Date().toISOString(),
        tasks,
        comments,
      };
    }

    const srcTasks = Array.isArray(db.allocationTasks) ? db.allocationTasks : [];
    for (let i = 0; i < srcTasks.length; i++) {
      const t = srcTasks[i];
      if (!t || typeof t !== 'object') continue;
      if (periodKeyMatchesShard(taskEffectiveWeek(t), bounds.id)) {
        tasks.push(stripTransientTaskFlags(t));
      }
    }

    if (db.comments && typeof db.comments === 'object') {
      const keys = Object.keys(db.comments);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const val = db.comments[k];
        if (val === undefined || val === null || String(val).trim() === '') continue;
        const parsed = parseCommentKey(k);
        if (parsed && periodKeyMatchesShard(parsed.periodKey, bounds.id)) {
          comments[k] = String(val);
        }
      }
    }

    return buildShardPayload(bounds.id, bounds.granularity, tasks, comments);
  }

  function buildShardPayload(shardId, granularity, tasks, comments) {
    const bounds = getShardBounds(shardId);
    const normTasks = (Array.isArray(tasks) ? tasks : [])
      .filter(t => t && typeof t === 'object')
      .map(stripTransientTaskFlags)
      .sort((a, b) =>
        taskEffectiveWeek(a).localeCompare(taskEffectiveWeek(b))
        || String(a.id || '').localeCompare(String(b.id || ''))
      );
    const normComments = {};
    if (comments && typeof comments === 'object') {
      Object.keys(comments).sort().forEach(k => {
        const val = comments[k];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          normComments[k] = String(val);
        }
      });
    }

    let minWeek = '';
    let maxWeek = '';
    const consider = (wk) => {
      if (!isWeekKey(wk)) return;
      if (!minWeek || wk < minWeek) minWeek = wk;
      if (!maxWeek || wk > maxWeek) maxWeek = wk;
    };
    normTasks.forEach(t => consider(taskEffectiveWeek(t)));
    Object.keys(normComments).forEach(k => {
      const p = parseCommentKey(k);
      if (!p) return;
      if (isWeekKey(p.periodKey)) consider(p.periodKey);
      else if (isMonthKey(p.periodKey) && typeof getWeeksInMonth === 'function') {
        const wks = getWeeksInMonth(p.periodKey);
        if (wks && wks.length) { consider(wks[0]); consider(wks[wks.length - 1]); }
      }
    });

    return {
      type: SHARD_TYPE,
      schemaVersion: SHARD_SCHEMA_VERSION,
      shardId,
      granularity: ALLOWED_GRANULARITIES.has(granularity) ? granularity : (bounds ? bounds.granularity : 'year'),
      minWeek: minWeek || (bounds ? bounds.minWeek : ''),
      maxWeek: maxWeek || (bounds ? bounds.maxWeek : ''),
      updatedAt: new Date().toISOString(),
      tasks: normTasks,
      comments: normComments,
    };
  }

  function mergeShardPayloads(shardId, granularity, existingDoc, incomingTasks, incomingComments) {
    const tasksByKey = new Map();
    const putTask = (t) => {
      if (!t || typeof t !== 'object') return;
      const k = t.id
        ? `id:${t.id}`
        : `txt:${t.deptId}::${t.projectId}::${taskEffectiveWeek(t)}::${String(t.text || '').trim().toLowerCase()}`;
      tasksByKey.set(k, stripTransientTaskFlags(t));
    };
    if (existingDoc && Array.isArray(existingDoc.tasks)) existingDoc.tasks.forEach(putTask);
    if (Array.isArray(incomingTasks)) incomingTasks.forEach(putTask);

    const comments = {};
    const putComments = (src) => {
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach(k => {
        if (src[k] !== undefined && src[k] !== null && String(src[k]).trim() !== '') {
          comments[k] = String(src[k]);
        }
      });
    };
    putComments(existingDoc && existingDoc.comments);
    putComments(incomingComments);

    return buildShardPayload(shardId, granularity, [...tasksByKey.values()], comments);
  }

  function isShardDirty(db, shardId, entry) {
    if (!db || !entry) return false;
    const payload = extractShardDataFromDb(db, shardId);
    const canonical = canonicalShardContent(payload.tasks, payload.comments);
    return canonical !== entry.lastSavedCanonical;
  }

  function getActiveStrippableShardIds(skipShardIds = null, db = null) {
    if (loadedShards.size === 0) return [];
    const skip = skipShardIds instanceof Set
      ? skipShardIds
      : (Array.isArray(skipShardIds) ? new Set(skipShardIds) : null);
    const out = [];
    loadedShards.forEach((entry, id) => {
      if (skip && skip.has(id)) return;
      if (db && isShardDirty(db, id, entry)) return;
      out.push(id);
    });
    return out;
  }

  /**
   * Returns a clone of `db` with tasks & comments belonging to cleanly-flushed
   * currently-loaded shards stripped out so Main DB stays compact.
   * Never mutates `db`. Unloaded shards, dirty shards, and failed-flush shards are NEVER stripped.
   */
  function ppStripLoadedShardsForMainSync(db, skipShardIds = null) {
    if (!db || typeof db !== 'object') return db;
    const stripIds = getActiveStrippableShardIds(skipShardIds, db);
    if (stripIds.length === 0) return db;

    const matchesAny = (pk) => {
      for (let i = 0; i < stripIds.length; i++) {
        if (periodKeyMatchesShard(pk, stripIds[i])) return true;
      }
      return false;
    };

    const srcTasks = Array.isArray(db.allocationTasks) ? db.allocationTasks : [];
    const hasTaskToStrip = srcTasks.some(t => t && matchesAny(taskEffectiveWeek(t)));
    const srcComments = (db.comments && typeof db.comments === 'object') ? db.comments : {};
    const cKeys = Object.keys(srcComments);
    const hasCommentToStrip = cKeys.some(k => {
      const p = parseCommentKey(k);
      return p && matchesAny(p.periodKey);
    });
    if (!hasTaskToStrip && !hasCommentToStrip) return db;

    const clone = JSON.parse(JSON.stringify(db));
    if (hasTaskToStrip && Array.isArray(clone.allocationTasks)) {
      clone.allocationTasks = clone.allocationTasks.filter(t => !t || !matchesAny(taskEffectiveWeek(t)));
    }
    if (hasCommentToStrip && clone.comments && typeof clone.comments === 'object') {
      Object.keys(clone.comments).forEach(k => {
        const p = parseCommentKey(k);
        if (p && matchesAny(p.periodKey)) delete clone.comments[k];
      });
    }
    return clone;
  }

  /**
   * Re-merges cached payloads of currently-loaded shards back into `db` after
   * a Main DB silent reload or 3-way merge (preferring any newer record already in `db`).
   */
  function ppReapplyLoadedPeriodShardsAfterMainReload(db) {
    if (!db || typeof db !== 'object' || loadedShards.size === 0) return db;
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    if (!db.comments || typeof db.comments !== 'object') db.comments = {};
    const existingTaskIds = new Set(db.allocationTasks.filter(t => t && t.id).map(t => t.id));
    loadedShards.forEach(entry => {
      const p = entry && entry.lastPayload;
      if (!p) return;
      (Array.isArray(p.tasks) ? p.tasks : []).forEach(t => {
        if (!t || typeof t !== 'object') return;
        if (t.id && existingTaskIds.has(t.id)) return;
        db.allocationTasks.push(stripTransientTaskFlags(t));
        if (t.id) existingTaskIds.add(t.id);
      });
      if (p.comments && typeof p.comments === 'object') {
        Object.keys(p.comments).forEach(k => {
          if (!Object.prototype.hasOwnProperty.call(db.comments, k)) {
            db.comments[k] = String(p.comments[k]);
          }
        });
      }
    });
    return db;
  }

  /* ==========================================================================
   * I/O & ENCRYPTION HELPERS
   * ========================================================================== */

  async function decodeShardText(rawText, passOverride) {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Period split file is not a valid JSON object.');
    }
    const fmt = safeEncFormat();
    if (parsed.format === fmt) {
      const pass = passOverride !== undefined ? passOverride : (typeof ppSyncPassphrase === 'string' ? ppSyncPassphrase : '');
      if (!pass || typeof decryptPulsePlanData !== 'function') {
        throw new Error('Workspace encryption key is required to read this encrypted period file.');
      }
      const plainStr = await decryptPulsePlanData(parsed, pass);
      const plainObj = typeof plainStr === 'string' ? JSON.parse(plainStr) : plainStr;
      return { doc: plainObj, encrypted: true };
    }
    if (parsed.type !== SHARD_TYPE && !Array.isArray(parsed.tasks)) {
      throw new Error('File is not a recognized PulsePlan period split file.');
    }
    return { doc: parsed, encrypted: false };
  }

  async function serializeShard(payload) {
    const encryptActive = isPassphraseActive() && typeof encryptPulsePlanData === 'function';
    let outObj = payload;
    if (encryptActive) {
      const env = await encryptPulsePlanData(payload, ppSyncPassphrase);
      outObj = { ...env, type: SHARD_TYPE, shardId: payload.shardId };
    }
    return { text: JSON.stringify(outObj, null, 2), encrypted: encryptActive };
  }

  async function writeTextToHandle(fh, text, label) {
    let writable = null;
    try {
      writable = await withIoTimeout(fh.createWritable(), `Writable ${label}`);
      await withIoTimeout(writable.write(text), `Write ${label}`);
      await withIoTimeout(writable.close(), `Close ${label}`);
      writable = null;
      let lastModified = Date.now();
      try {
        const pf = await withIoTimeout(fh.getFile(), `Stat ${label}`);
        if (pf && pf.lastModified) lastModified = Number(pf.lastModified);
      } catch (_e) {}
      return { ok: true, lastModified };
    } catch (err) {
      if (writable && typeof writable.abort === 'function') {
        try { await writable.abort(); } catch (_a) {}
      }
      throw err;
    }
  }

  async function readExistingShardFromDir(dirHandle, filename) {
    if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') return null;
    try {
      const fh = await withIoTimeout(dirHandle.getFileHandle(filename, { create: false }), `Open ${filename}`);
      const file = await withIoTimeout(fh.getFile(), `Stat ${filename}`);
      const text = await withIoTimeout(file.text(), `Read ${filename}`);
      if (!text || !text.trim()) return null;
      const decoded = await decodeShardText(text);
      return { doc: decoded.doc, encrypted: decoded.encrypted, lastModified: Number(file.lastModified || 0), fh };
    } catch (err) {
      if (err && (err.name === 'NotFoundError' || /not found/i.test(String(err.message || '')))) {
        return null;
      }
      throw err;
    }
  }

  function triggerDownloadBlob(filename, jsonText) {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
    try {
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) {} }, 1000);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function upsertShardManifest(db, entry) {
    if (!db.settings) db.settings = {};
    if (!db.settings.periodSplit || typeof db.settings.periodSplit !== 'object') {
      db.settings.periodSplit = { ...DEFAULT_POLICY, shards: [] };
    }
    const list = getManifestShards(db);
    const byId = new Map(list.map(s => [s.id, s]));
    byId.set(entry.id, entry);
    db.settings.periodSplit.shards = [...byId.values()].sort((a, b) =>
      String(a.minWeek || a.id).localeCompare(String(b.minWeek || b.id)) || a.id.localeCompare(b.id)
    );
  }

  /* ==========================================================================
   * FLUSH DIRTY LOADED SHARDS ON SAVE
   * ========================================================================== */

  function shardTaskMergeKey(t) {
    return t.id
      ? `id:${t.id}`
      : `txt:${t.deptId}::${t.projectId}::${taskEffectiveWeek(t)}::${String(t.text || '').trim().toLowerCase()}`;
  }

  function threeWayMergeShardPayloads(shardId, granularity, baseDoc, localDoc, remoteDoc) {
    const taskCanon = (t) => t ? JSON.stringify(stripTransientTaskFlags(t)) : '';
    const mapTasks = (doc) => {
      const m = new Map();
      (doc && Array.isArray(doc.tasks) ? doc.tasks : []).forEach(t => {
        if (!t || typeof t !== 'object') return;
        m.set(shardTaskMergeKey(t), stripTransientTaskFlags(t));
      });
      return m;
    };
    const bTasks = mapTasks(baseDoc);
    const lTasks = mapTasks(localDoc);
    const rTasks = mapTasks(remoteDoc);
    const allTaskKeys = new Set([...bTasks.keys(), ...lTasks.keys(), ...rTasks.keys()]);
    const mergedTasks = [];
    allTaskKeys.forEach(k => {
      const b = bTasks.get(k);
      const l = lTasks.get(k);
      const r = rTasks.get(k);
      const bs = taskCanon(b), ls = taskCanon(l), rs = taskCanon(r);
      if (ls === rs) { if (l) mergedTasks.push(l); return; }
      if (ls === bs) { if (r) mergedTasks.push(r); return; } // unchanged locally -> take remote (incl. delete)
      if (rs === bs) { if (l) mergedTasks.push(l); return; } // unchanged remotely -> take local (incl. delete)
      if (l && r) {
        const lt = String(l.updatedAt || l.createdAt || '');
        const rt = String(r.updatedAt || r.createdAt || '');
        mergedTasks.push(rt > lt ? r : l);
      } else if (l) {
        mergedTasks.push(l);
      } else if (r) {
        mergedTasks.push(r);
      }
    });

    const normC = (doc) => {
      const out = {};
      if (doc && doc.comments && typeof doc.comments === 'object') {
        Object.keys(doc.comments).forEach(k => {
          const v = doc.comments[k];
          if (v !== undefined && v !== null && String(v).trim() !== '') out[k] = String(v);
        });
      }
      return out;
    };
    const bc = normC(baseDoc);
    const lc = normC(localDoc);
    const rc = normC(remoteDoc);
    const allCKeys = new Set([...Object.keys(bc), ...Object.keys(lc), ...Object.keys(rc)]);
    const mergedComments = {};
    allCKeys.forEach(k => {
      const bv = bc[k], lv = lc[k], rv = rc[k];
      if (lv === rv) { if (lv !== undefined) mergedComments[k] = lv; return; }
      if (lv === bv) { if (rv !== undefined) mergedComments[k] = rv; return; }
      if (rv === bv) { if (lv !== undefined) mergedComments[k] = lv; return; }
      if (lv !== undefined) mergedComments[k] = lv;
      else if (rv !== undefined) mergedComments[k] = rv;
    });

    return buildShardPayload(shardId, granularity, mergedTasks, mergedComments);
  }

  function applyMergedShardPayloadToDb(db, shardId, mergedPayload) {
    if (!db || !mergedPayload) return;
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    if (!db.comments || typeof db.comments !== 'object') db.comments = {};
    db.allocationTasks = db.allocationTasks.filter(t => !t || !periodKeyMatchesShard(taskEffectiveWeek(t), shardId));
    (mergedPayload.tasks || []).forEach(t => db.allocationTasks.push(stripTransientTaskFlags(t)));
    Object.keys(db.comments).forEach(k => {
      const p = parseCommentKey(k);
      if (p && periodKeyMatchesShard(p.periodKey, shardId)) delete db.comments[k];
    });
    Object.keys(mergedPayload.comments || {}).forEach(k => {
      db.comments[k] = String(mergedPayload.comments[k]);
    });
  }

  async function ppFlushDirtyPeriodShards(dbOverride = null, dirHandleOverride = null) {
    const failedShardIds = [];
    const flushedIds = [];
    const mergedShardIds = [];
    if (loadedShards.size === 0 || isSandboxOrLocked()) {
      return { ok: true, flushedIds, failedShardIds, mergedShardIds };
    }
    const db = getDb(dbOverride);
    if (!db) return { ok: true, flushedIds, failedShardIds, mergedShardIds };

    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    const manifestById = new Map(getManifestShards(db).map(s => [s.id, s]));

    for (const [shardId, entry] of loadedShards.entries()) {
      const manifest = manifestById.get(shardId);
      let payload = extractShardDataFromDb(db, shardId);
      let canonical = canonicalShardContent(payload.tasks, payload.comments);
      if (canonical === entry.lastSavedCanonical) continue;

      const filename = shardFilenameFor(shardId, manifest || entry);
      try {
        let targetHandle = entry.fileHandle || null;
        if (!targetHandle && dirHandle && typeof dirHandle.getFileHandle === 'function') {
          targetHandle = await withIoTimeout(dirHandle.getFileHandle(filename, { create: true }), `Create ${filename}`);
        }
        if (!targetHandle || typeof targetHandle.createWritable !== 'function') {
          failedShardIds.push(shardId);
          continue;
        }
        // Pre-write conflict check: if remote file changed since last load/write, 3-way merge before writing
        if (entry.lastModified > 0 && typeof targetHandle.getFile === 'function') {
          try {
            const remoteFile = await withIoTimeout(targetHandle.getFile(), `Stat ${filename}`);
            const remoteMtime = Number((remoteFile && remoteFile.lastModified) || 0);
            if (remoteMtime > entry.lastModified) {
              const remoteText = await withIoTimeout(remoteFile.text(), `Read remote ${filename}`);
              if (remoteText && remoteText.trim()) {
                const remoteDecoded = await decodeShardText(remoteText);
                const merged = threeWayMergeShardPayloads(
                  shardId,
                  payload.granularity,
                  entry.lastPayload || { tasks: [], comments: {} },
                  payload,
                  remoteDecoded.doc
                );
                applyMergedShardPayloadToDb(db, shardId, merged);
                payload = merged;
                canonical = canonicalShardContent(merged.tasks, merged.comments);
                mergedShardIds.push(shardId);
              }
            }
          } catch (mergeErr) {
            console.warn(`Pre-write conflict merge failed for period shard ${filename}:`, mergeErr);
            failedShardIds.push(shardId);
            continue;
          }
        }
        const { text, encrypted } = await serializeShard(payload);
        const wr = await writeTextToHandle(targetHandle, text, filename);
        entry.lastSavedCanonical = canonical;
        entry.lastPayload = payload;
        entry.lastModified = wr.lastModified;
        entry.encrypted = encrypted;
        if (!entry.fileHandle && targetHandle) entry.fileHandle = targetHandle;
        upsertShardManifest(db, {
          id: shardId,
          filename,
          granularity: payload.granularity,
          minWeek: payload.minWeek,
          maxWeek: payload.maxWeek,
          taskCount: payload.tasks.length,
          commentCount: Object.keys(payload.comments).length,
          sizeBytes: text.length,
          updatedAt: payload.updatedAt,
          encrypted,
        });
        flushedIds.push(shardId);
      } catch (err) {
        console.warn(`Failed to flush period shard ${filename}:`, err);
        failedShardIds.push(shardId);
      }
    }

    return { ok: failedShardIds.length === 0, flushedIds, failedShardIds, mergedShardIds };
  }

  /* ==========================================================================
   * PURE SPLIT PLANNER & ATOMIC SPLIT RUNNER
   * ========================================================================== */

  function estimateMainCoreBytes(db) {
    const stripped = ppStripLoadedShardsForMainSync(db);
    if (typeof computePayloadMetrics === 'function') return computePayloadMetrics(stripped);
    const snapsBytes = JSON.stringify(stripped.snapshots || []).length;
    const logBytes = JSON.stringify(stripped.changeLog || []).length;
    const dumpBytes = JSON.stringify(stripped.dumpHistory || []).length;
    const tasksBytes = JSON.stringify(stripped.allocationTasks || []).length;
    const commentsBytes = JSON.stringify(stripped.comments || {}).length;
    const allocsBytes = JSON.stringify(stripped.allocations || {}).length;
    const totalBytes = JSON.stringify(stripped || {}).length;
    const coreBytes = Math.max(0, totalBytes - snapsBytes - logBytes - dumpBytes);
    const otherCoreBytes = Math.max(0, coreBytes - tasksBytes - commentsBytes - allocsBytes);
    return { totalBytes, coreBytes, snapsBytes, logBytes, dumpBytes, tasksBytes, commentsBytes, allocsBytes, otherCoreBytes };
  }

  /**
   * Pure planner: selects whole periods strictly older than `keepRecentWeeks`
   * (>= 9 weeks) containing ALL tasks (open AND closed) and comments.
   * Allocations & capacityOverrides always remain in the Main DB.
   */
  function planPeriodSplit(db, opts = {}) {
    const mode = opts.mode === 'manual' ? 'manual' : 'auto';
    const policy = getPolicy(db, opts);
    const refWeek = String(opts.referenceWeekKey || (typeof getCurrentWeekKey === 'function' ? getCurrentWeekKey() : ''));
    const cutoffWeek = (typeof addWeeksToWeekKey === 'function' && isWeekKey(refWeek))
      ? addWeeksToWeekKey(refWeek, -policy.keepRecentWeeks)
      : '';
    const metrics = estimateMainCoreBytes(db || {});
    const thresholdBytes = policy.maxDbSizeKb * 1024;
    const targetBytes = Math.floor(thresholdBytes * HYSTERESIS_RATIO);

    const empty = {
      triggered: false,
      reason: 'none',
      mode,
      policy,
      cutoffWeek,
      coreBytes: metrics.coreBytes,
      thresholdBytes,
      targetBytes,
      estimatedBytesReclaimed: 0,
      taskIds: [],
      commentKeys: [],
      taskCount: 0,
      commentCount: 0,
      byShard: {},
    };

    if (!db || !cutoffWeek) return { ...empty, reason: 'invalid-db-or-week' };
    if (mode === 'auto') {
      if (!policy.enabled) return { ...empty, reason: 'disabled' };
      if (metrics.coreBytes < thresholdBytes) return { ...empty, reason: 'below-threshold' };
    }

    const stripped = ppStripLoadedShardsForMainSync(db);
    const manifestShards = getManifestShards(db);
    const buckets = new Map();
    const getBucket = (pk) => {
      const existing = findOwningShard(pk, { settings: { periodSplit: { shards: manifestShards } } });
      // Prefer existing registered shard covering this period, otherwise compute by policy granularity
      const shardId = existing ? existing.id : getShardIdForPeriodKey(pk, policy.granularity);
      if (!shardId) return null;
      const bounds = getShardBounds(shardId);
      if (!bounds || bounds.maxWeek >= cutoffWeek) return null; // Whole period must be strictly older than cutoff
      if (!buckets.has(shardId)) {
        buckets.set(shardId, {
          id: shardId,
          filename: shardFilenameFor(shardId, existing),
          granularity: existing ? existing.granularity : bounds.granularity,
          minWeek: bounds.minWeek,
          maxWeek: bounds.maxWeek,
          tasks: [],
          comments: {},
          estBytes: 0,
        });
      }
      return buckets.get(shardId);
    };

    // ALL tasks (open, closed, dropped, blocked, rolled-over)
    const tasksArr = Array.isArray(stripped.allocationTasks) ? stripped.allocationTasks : [];
    for (let i = 0; i < tasksArr.length; i++) {
      const t = tasksArr[i];
      if (!t || typeof t !== 'object') continue;
      const wk = taskEffectiveWeek(t);
      if (!isWeekKey(wk)) continue;
      const b = getBucket(wk);
      if (!b) continue;
      b.tasks.push(stripTransientTaskFlags(t));
      b.estBytes += JSON.stringify(t).length + 1;
    }

    if (stripped.comments && typeof stripped.comments === 'object') {
      Object.keys(stripped.comments).forEach(k => {
        const val = stripped.comments[k];
        if (val === undefined || val === null || String(val).trim() === '') return;
        const p = parseCommentKey(k);
        if (!p) return;
        const b = getBucket(p.periodKey);
        if (!b) return;
        b.comments[k] = String(val);
        b.estBytes += JSON.stringify(k).length + JSON.stringify(String(val)).length + 2;
      });
    }

    const sorted = [...buckets.values()].sort((a, b) =>
      a.minWeek.localeCompare(b.minWeek) || a.id.localeCompare(b.id)
    );
    if (sorted.length === 0) return { ...empty, reason: 'no-eligible-periods' };

    const byShard = {};
    const taskIds = [];
    const commentKeys = [];
    let reclaimed = 0;
    let remaining = metrics.coreBytes;

    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i];
      if (mode === 'auto' && remaining <= targetBytes) break;
      byShard[b.id] = b;
      b.tasks.forEach(t => { if (t.id) taskIds.push(t.id); });
      Object.keys(b.comments).forEach(k => commentKeys.push(k));
      reclaimed += b.estBytes;
      remaining = Math.max(0, remaining - b.estBytes);
    }

    if (taskIds.length === 0 && commentKeys.length === 0) {
      return { ...empty, reason: 'no-eligible-periods' };
    }

    return {
      triggered: true,
      reason: mode === 'auto' ? 'threshold-exceeded' : 'manual',
      mode,
      policy,
      cutoffWeek,
      coreBytes: metrics.coreBytes,
      thresholdBytes,
      targetBytes,
      estimatedBytesReclaimed: reclaimed,
      taskIds,
      commentKeys,
      taskCount: taskIds.length,
      commentCount: commentKeys.length,
      byShard,
    };
  }

  /**
   * Executes a periodic split atomically:
   * 1) Read & merge any existing `period_<id>.json` for each target shard.
   * 2) Encrypt (if active) and write EVERY shard file FIRST.
   * 3) Only after ALL writes succeed, remove split tasks/comments from Main DB
   *    (or mark loaded if already active) and update the manifest.
   */
  async function runPeriodSplit({
    mode = 'manual',
    allowDownloadFallback = false,
    dbOverride = null,
    dirHandleOverride = null,
    policyOverride = {},
  } = {}) {
    if (isSplitting) return { ok: false, reason: 'busy' };
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) {
      return { ok: false, reason: 'locked' };
    }
    if (!dbOverride && isSandboxOrLocked()) {
      safeToast('Periodic DB split is disabled in Demo / What-If mode.', 'warning');
      return { ok: false, reason: 'sandbox-or-locked' };
    }
    const db = getDb(dbOverride);
    if (!db) return { ok: false, reason: 'no-db' };

    const plan = planPeriodSplit(db, { mode, ...policyOverride });
    if (!plan.triggered) return { ok: false, reason: plan.reason, plan };

    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    const hasDir = Boolean(dirHandle && typeof dirHandle.getFileHandle === 'function');
    if (!hasDir) {
      if (mode === 'auto' && !allowDownloadFallback) {
        if (!hasWarnedNoFolder) {
          hasWarnedNoFolder = true;
          safeToast('Main DB exceeded period split threshold. Link a workspace folder (or use Split Now in Sync) to split older periods.', 'warning');
        }
        return { ok: false, reason: 'no-folder', plan };
      }
      if (!allowDownloadFallback) return { ok: false, reason: 'no-folder', plan };
    }

    isSplitting = true;
    try {
      const shardIds = Object.keys(plan.byShard).sort((a, b) =>
        plan.byShard[a].minWeek.localeCompare(plan.byShard[b].minWeek) || a.localeCompare(b)
      );
      const registeredManifestIds = new Set(getManifestShards(db).map(s => s.id));
      const prepared = [];

      // Phase 1: read & merge existing shard files ONLY when still registered in manifest (prevents resurrecting tasks after merge-back)
      for (const id of shardIds) {
        const bucket = plan.byShard[id];
        let existingDoc = null;
        if (hasDir && registeredManifestIds.has(id)) {
          try {
            const ex = await readExistingShardFromDir(dirHandle, bucket.filename);
            if (ex) existingDoc = ex.doc;
          } catch (readErr) {
            return { ok: false, reason: 'read-existing-failed', filename: bucket.filename, error: String(readErr?.message || readErr) };
          }
        }
        const merged = mergeShardPayloads(id, bucket.granularity, existingDoc, bucket.tasks, bucket.comments);
        const { text, encrypted } = await serializeShard(merged);
        prepared.push({
          id,
          filename: bucket.filename,
          merged,
          text,
          canonical: canonicalShardContent(merged.tasks, merged.comments),
          manifest: {
            id,
            filename: bucket.filename,
            granularity: merged.granularity,
            minWeek: merged.minWeek,
            maxWeek: merged.maxWeek,
            taskCount: merged.tasks.length,
            commentCount: Object.keys(merged.comments).length,
            sizeBytes: text.length,
            updatedAt: merged.updatedAt,
            encrypted,
          },
          lastModified: Date.now(),
          fh: null,
        });
      }

      // Phase 2: write EVERY shard file FIRST
      if (hasDir) {
        for (const item of prepared) {
          try {
            const fh = await withIoTimeout(dirHandle.getFileHandle(item.filename, { create: true }), `Create ${item.filename}`);
            const wr = await writeTextToHandle(fh, item.text, item.filename);
            item.lastModified = wr.lastModified;
            item.fh = fh;
          } catch (writeErr) {
            return { ok: false, reason: 'write-failed', filename: item.filename, error: String(writeErr?.message || writeErr) };
          }
        }
      } else {
        for (const item of prepared) {
          triggerDownloadBlob(item.filename, item.text);
        }
      }

      // Phase 3: ALL writes succeeded -> update Main DB & manifest
      const unloadedTaskIdsToRemove = new Set();
      const unloadedCommentKeysToRemove = [];
      prepared.forEach(item => {
        upsertShardManifest(db, item.manifest);
        if (loadedShards.has(item.id)) {
          // Already loaded R/W -> keep live records in memory and mark synced
          const entry = loadedShards.get(item.id);
          entry.lastSavedCanonical = item.canonical;
          entry.lastPayload = item.merged;
          entry.lastModified = item.lastModified;
          entry.encrypted = item.manifest.encrypted;
          if (item.fh) entry.fileHandle = item.fh;
        } else {
          const b = plan.byShard[item.id];
          b.tasks.forEach(t => { if (t.id) unloadedTaskIdsToRemove.add(t.id); });
          Object.keys(b.comments).forEach(k => unloadedCommentKeysToRemove.push(k));
        }
      });

      if (unloadedTaskIdsToRemove.size > 0 && Array.isArray(db.allocationTasks)) {
        db.allocationTasks = db.allocationTasks.filter(t => !t || !unloadedTaskIdsToRemove.has(t.id));
      }
      if (unloadedCommentKeysToRemove.length > 0 && db.comments && typeof db.comments === 'object') {
        unloadedCommentKeysToRemove.forEach(k => { delete db.comments[k]; });
      }

      const files = prepared.map(p => p.filename);
      const summary = `Split ${plan.taskCount} task(s) & ${plan.commentCount} comment(s) into ${files.join(', ')}`;
      if (!dbOverride) {
        if (typeof recordChange === 'function') recordChange('Split', summary, { shards: shardIds, taskCount: plan.taskCount, commentCount: plan.commentCount });
        if (typeof recordDumpEvent === 'function') {
          const totalBytes = prepared.reduce((s, p) => s + p.manifest.sizeBytes, 0);
          recordDumpEvent('SPLIT', files.join(', '), totalBytes, summary);
        }
        if (typeof touchDBAndSave === 'function') touchDBAndSave();
        if (typeof ui !== 'undefined' && ui.activeTab === 'sync' && typeof renderSyncTab === 'function') renderSyncTab();
        else ppRenderPeriodSplitCard();
        safeToast(summary, 'success');
      }
      lastAutoSplitAt = Date.now();
      return {
        ok: true,
        mode,
        shards: shardIds,
        files,
        splitTasks: plan.taskCount,
        splitComments: plan.commentCount,
        bytesReclaimed: plan.estimatedBytesReclaimed,
        encrypted: prepared.some(p => p.manifest.encrypted),
      };
    } finally {
      isSplitting = false;
    }
  }

  async function ppMaybeAutoSplitMainDb() {
    if (isSplitting || isSandboxOrLocked()) return { ok: false, reason: 'skipped' };
    if (Date.now() - lastAutoSplitAt < 5000) return { ok: false, reason: 'cooldown' };
    return runPeriodSplit({ mode: 'auto', allowDownloadFallback: false });
  }

  /* ==========================================================================
   * LOAD, AUTO-LOAD, UNLOAD & MERGE BACK (FULL READ/WRITE)
   * ========================================================================== */

  function refreshViews() {
    if (typeof renderAll === 'function') renderAll();
    else {
      if (typeof renderMatrix === 'function') renderMatrix();
      ppRenderPeriodSplitCard();
    }
  }

  function mergeLoadedShardIntoDb(db, shardId, diskDoc) {
    if (!Array.isArray(db.allocationTasks)) db.allocationTasks = [];
    if (!db.comments || typeof db.comments !== 'object') db.comments = {};
    const existingTaskIds = new Set(db.allocationTasks.filter(t => t && t.id).map(t => t.id));
    (Array.isArray(diskDoc.tasks) ? diskDoc.tasks : []).forEach(t => {
      if (!t || typeof t !== 'object') return;
      if (t.id && existingTaskIds.has(t.id)) return; // Preserve any newer stray live record already in DB
      db.allocationTasks.push(stripTransientTaskFlags(t));
      if (t.id) existingTaskIds.add(t.id);
    });
    if (diskDoc.comments && typeof diskDoc.comments === 'object') {
      Object.keys(diskDoc.comments).forEach(k => {
        if (!Object.prototype.hasOwnProperty.call(db.comments, k)) {
          db.comments[k] = String(diskDoc.comments[k]);
        }
      });
    }
    // Check if DB had stray records that should be written into this shard on next save
    const mergedNow = extractShardDataFromDb(db, shardId);
    const diskCanonical = canonicalShardContent(diskDoc.tasks, diskDoc.comments);
    return { diskCanonical, mergedPayload: mergedNow };
  }

  function isAutoLoadInCooldown(id) {
    const ts = failedAutoLoads.get(id);
    if (!ts) return false;
    if (Date.now() - ts >= AUTO_LOAD_RETRY_COOLDOWN_MS) {
      failedAutoLoads.delete(id);
      return false;
    }
    return true;
  }

  function ppResetPeriodSplitAutoLoadRetries() {
    failedAutoLoads.clear();
  }

  async function loadPeriodShard(shardId, dirHandleOverride = null, dbOverride = null, { silent = false } = {}) {
    const id = String(shardId || '').trim();
    const bounds = getShardBounds(id);
    if (!bounds) return { ok: false, reason: 'invalid-shard-id' };
    if (!dbOverride && isSandboxOrLocked()) {
      if (!silent) safeToast('Periodic DB split is disabled in Demo / What-If mode.', 'warning');
      return { ok: false, reason: 'sandbox-or-locked' };
    }
    const db = getDb(dbOverride);
    if (!db) return { ok: false, reason: 'no-db' };
    if (loadedShards.has(id)) return { ok: true, id, alreadyLoaded: true };
    if (inFlightLoadPromises.has(id)) return inFlightLoadPromises.get(id);

    const manifest = getManifestShards(db).find(s => s.id === id);
    const filename = shardFilenameFor(id, manifest);
    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
      if (!silent) safeToast(`No linked workspace folder. Use "Open Period File…" to load ${filename}.`, 'warning');
      return { ok: false, reason: 'no-folder' };
    }

    inFlightLoads.add(id);
    const promise = (async () => {
      try {
        const existing = await readExistingShardFromDir(dirHandle, filename);
        if (!existing) {
          if (!silent) safeToast(`Period file ${filename} not found in workspace folder.`, 'error');
          return { ok: false, reason: 'not-found' };
        }
        const { diskCanonical, mergedPayload } = mergeLoadedShardIntoDb(db, id, existing.doc);
        loadedShards.set(id, {
          id,
          filename,
          granularity: existing.doc.granularity || bounds.granularity,
          lastSavedCanonical: diskCanonical,
          lastPayload: mergedPayload,
          lastModified: existing.lastModified,
          encrypted: existing.encrypted,
          fileHandle: existing.fh || null,
        });
        failedAutoLoads.delete(id);
        if (!silent) {
          safeToast(`Loaded ${filename} (read/write).`, 'success');
          refreshViews();
        }
        return { ok: true, id, filename, encrypted: existing.encrypted, taskCount: (existing.doc.tasks || []).length };
      } catch (err) {
        failedAutoLoads.set(id, Date.now());
        if (!silent) safeToast(`Failed to load ${filename}: ${err?.message || err}`, 'error');
        return { ok: false, reason: 'read-failed', error: String(err?.message || err) };
      } finally {
        inFlightLoads.delete(id);
        inFlightLoadPromises.delete(id);
      }
    })();
    inFlightLoadPromises.set(id, promise);
    return promise;
  }

  function ppEnsurePeriodShardsForPeriods(periods, _timeUnit = 'week', dirHandleOverride = null) {
    if (isSandboxOrLocked() || !Array.isArray(periods) || periods.length === 0) return Promise.resolve([]);
    const db = getDb();
    if (!db) return Promise.resolve([]);
    const shards = getManifestShards(db);
    if (shards.length === 0) return Promise.resolve([]);
    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') return Promise.resolve([]);

    const needed = [];
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i];
      if (loadedShards.has(s.id) || inFlightLoads.has(s.id) || isAutoLoadInCooldown(s.id)) continue;
      if (periods.some(pk => periodKeyMatchesShard(pk, s))) needed.push(s.id);
    }
    if (needed.length === 0) return Promise.resolve([]);

    return Promise.all(needed.map(id => loadPeriodShard(id, dirHandle, db, { silent: true })))
      .then(results => {
        if (results.some(r => r && r.ok && !r.alreadyLoaded)) {
          refreshViews();
        }
        return results;
      })
      .catch(() => []);
  }

  async function importPeriodShardFile(dbOverride = null) {
    if (!dbOverride && isSandboxOrLocked()) {
      safeToast('Periodic DB split is disabled in Demo / What-If mode.', 'warning');
      return { ok: false, reason: 'sandbox-or-locked' };
    }
    const db = getDb(dbOverride);
    if (!db) return { ok: false, reason: 'no-db' };

    const applyFile = async (file, fh = null) => {
      const text = await file.text();
      const decoded = await decodeShardText(text);
      const doc = decoded.doc;
      const inferredId = (doc.shardId && SHARD_ID_RE.test(String(doc.shardId)))
        ? String(doc.shardId)
        : ((String(file.name).match(/period_(\d{4}(?:-(?:H[12]|Q[1-4]))?)/i) || [])[1] || '');
      const bounds = getShardBounds(inferredId);
      if (!bounds) throw new Error('Could not determine period identifier from file.');

      const { diskCanonical, mergedPayload } = mergeLoadedShardIntoDb(db, bounds.id, doc);
      const filename = file.name || `period_${bounds.id}.json`;
      loadedShards.set(bounds.id, {
        id: bounds.id,
        filename,
        granularity: doc.granularity || bounds.granularity,
        lastSavedCanonical: diskCanonical,
        lastPayload: mergedPayload,
        lastModified: Number(file.lastModified || 0),
        encrypted: decoded.encrypted,
        fileHandle: fh || null,
      });
      upsertShardManifest(db, {
        id: bounds.id,
        filename,
        granularity: doc.granularity || bounds.granularity,
        minWeek: mergedPayload.minWeek,
        maxWeek: mergedPayload.maxWeek,
        taskCount: mergedPayload.tasks.length,
        commentCount: Object.keys(mergedPayload.comments).length,
        sizeBytes: text.length,
        updatedAt: mergedPayload.updatedAt,
        encrypted: decoded.encrypted,
      });
      failedAutoLoads.delete(bounds.id);
      safeToast(`Opened ${filename} (read/write).`, 'success');
      refreshViews();
      return { ok: true, id: bounds.id, filename, taskCount: (doc.tasks || []).length };
    };

    if (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
      try {
        const [fh] = await window.showOpenFilePicker({
          types: [{ description: 'PulsePlan Period Split JSON', accept: { 'application/json': ['.json'] } }],
        });
        const file = await fh.getFile();
        return await applyFile(file, fh);
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: false, reason: 'cancelled' };
        safeToast(`Could not open period file: ${err?.message || err}`, 'error');
        return { ok: false, reason: 'open-failed', error: String(err?.message || err) };
      }
    }

    if (typeof document === 'undefined') return { ok: false, reason: 'no-dom' };
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) { resolve({ ok: false, reason: 'cancelled' }); return; }
        try {
          resolve(await applyFile(file, null));
        } catch (err) {
          safeToast(`Could not open period file: ${err?.message || err}`, 'error');
          resolve({ ok: false, reason: 'open-failed', error: String(err?.message || err) });
        }
      };
      input.click();
    });
  }

  async function unloadPeriodShard(shardId, dbOverride = null, dirHandleOverride = null) {
    if (!dbOverride && isSandboxOrLocked()) {
      safeToast('Periodic DB split is disabled in Demo / What-If mode.', 'warning');
      return { ok: false, reason: 'sandbox-or-locked' };
    }
    const id = String(shardId || '').trim();
    const entry = loadedShards.get(id);
    if (!entry) return { ok: false, reason: 'not-loaded' };
    const db = getDb(dbOverride);
    if (!db) return { ok: false, reason: 'no-db' };

    // Ensure dirty edits are flushed before removing records from memory
    const payload = extractShardDataFromDb(db, id);
    const canonical = canonicalShardContent(payload.tasks, payload.comments);
    if (canonical !== entry.lastSavedCanonical) {
      const flushRes = await ppFlushDirtyPeriodShards(db, dirHandleOverride);
      if (flushRes.failedShardIds.includes(id)) {
        safeToast(`Cannot unload ${entry.filename}: unsaved edits could not be written to disk.`, 'error');
        return { ok: false, reason: 'flush-failed' };
      }
    }

    if (Array.isArray(db.allocationTasks)) {
      db.allocationTasks = db.allocationTasks.filter(t => !t || !periodKeyMatchesShard(taskEffectiveWeek(t), id));
    }
    if (db.comments && typeof db.comments === 'object') {
      Object.keys(db.comments).forEach(k => {
        const p = parseCommentKey(k);
        if (p && periodKeyMatchesShard(p.periodKey, id)) delete db.comments[k];
      });
    }
    loadedShards.delete(id);
    if (!dbOverride) {
      safeToast(`Unloaded ${entry.filename} from memory (file stays on disk).`, 'info');
      refreshViews();
    }
    return { ok: true, id };
  }

  async function mergePeriodShardBackToMain(shardId, dirHandleOverride = null, dbOverride = null) {
    if (!dbOverride && isSandboxOrLocked()) {
      safeToast('Periodic DB split is disabled in Demo / What-If mode.', 'warning');
      return { ok: false, reason: 'sandbox-or-locked' };
    }
    const id = String(shardId || '').trim();
    const db = getDb(dbOverride);
    if (!db) return { ok: false, reason: 'no-db' };
    const manifestEntry = getManifestShards(db).find(s => s.id === id);
    const loadedEntry = loadedShards.get(id);
    const filename = shardFilenameFor(id, manifestEntry || loadedEntry);

    if (!loadedShards.has(id)) {
      const loaded = await loadPeriodShard(id, dirHandleOverride, db, { silent: true });
      if (!loaded.ok) return loaded;
    }
    if (db.settings && db.settings.periodSplit && Array.isArray(db.settings.periodSplit.shards)) {
      db.settings.periodSplit.shards = db.settings.periodSplit.shards.filter(s => s && s.id !== id);
    }
    loadedShards.delete(id);
    failedAutoLoads.delete(id);

    // Clean up stale shard file on disk so a future split cannot resurrect deleted tasks
    let fileRemoved = false;
    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    if (dirHandle && typeof dirHandle.removeEntry === 'function' && filename) {
      try {
        await withIoTimeout(dirHandle.removeEntry(filename), `Remove ${filename}`);
        fileRemoved = true;
      } catch (_rmErr) {}
    }

    if (!dbOverride) {
      if (typeof recordChange === 'function') recordChange('Split', `Merged period shard ${id} back into Main DB${fileRemoved ? ` (removed ${filename})` : ''}`, { shardId: id });
      if (typeof touchDBAndSave === 'function') touchDBAndSave();
      safeToast(`Merged period ${id} back into Main DB${fileRemoved ? ' and removed old shard file.' : '.'}`, 'success');
      refreshViews();
    }
    return { ok: true, id, filename, fileRemoved };
  }

  function ppClearPeriodSplitMemory() {
    loadedShards.clear();
    inFlightLoads.clear();
    inFlightLoadPromises.clear();
    failedAutoLoads.clear();
    hasWarnedNoFolder = false;
  }

  /* ==========================================================================
   * VERIFY ALL WORKSPACE SHARDS (period_*, gantt_*, pbs_*)
   * ========================================================================== */

  async function verifyAllWorkspaceShards(dirHandleOverride = null) {
    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    if (!dirHandle || typeof dirHandle.values !== 'function') {
      return { ok: false, reason: 'no-folder', total: 0, verified: 0, plainCount: 0, failed: [] };
    }
    const fmt = safeEncFormat();
    const pass = typeof ppSyncPassphrase === 'string' ? ppSyncPassphrase : '';
    let total = 0;
    let verified = 0;
    let plainCount = 0;
    const failed = [];
    const shardNameRe = /^(?:period_\d{4}(?:-(?:H[12]|Q[1-4]))?|gantt_[A-Za-z0-9_-]+|pbs_[A-Za-z0-9_-]+)\.json$/i;
    try {
      for await (const entry of dirHandle.values()) {
        if (!entry || entry.kind !== 'file' || !shardNameRe.test(String(entry.name || ''))) continue;
        total++;
        try {
          const file = await withIoTimeout(entry.getFile(), `Stat ${entry.name}`);
          const rawText = await withIoTimeout(file.text(), `Read ${entry.name}`);
          const parsed = JSON.parse(rawText);
          if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON object');
          if (parsed.format === fmt) {
            if (!pass || typeof decryptPulsePlanData !== 'function') {
              throw new Error('Passphrase required to verify encrypted shard');
            }
            const plainStr = await decryptPulsePlanData(parsed, pass);
            if (typeof plainStr === 'string') JSON.parse(plainStr);
            verified++;
          } else {
            plainCount++;
            verified++;
          }
        } catch (err) {
          failed.push({ filename: entry.name, error: String(err?.message || err) });
        }
      }
    } catch (iterErr) {
      return { ok: false, reason: 'scan-failed', total, verified, plainCount, failed: [...failed, { filename: '(folder)', error: String(iterErr?.message || iterErr) }] };
    }
    return { ok: failed.length === 0, total, verified, plainCount, failed };
  }

  /* ==========================================================================
   * RE-ENCRYPTION ON MASTER KEY ROTATION / SPLIT-DEK UPGRADE
   * ========================================================================== */

  async function reencryptAllPeriodShardFilesInFolder(oldKey, newKey, dirHandleOverride = null) {
    if (!oldKey || !newKey || typeof decryptPulsePlanData !== 'function' || typeof encryptPulsePlanData !== 'function') {
      return { attempted: false, rotatedCount: 0, failedFiles: [] };
    }
    const dirHandle = getWorkspaceDirHandle(dirHandleOverride);
    if (!dirHandle || typeof dirHandle.values !== 'function') {
      return { attempted: false, rotatedCount: 0, failedFiles: [] };
    }
    const fmt = safeEncFormat();
    let rotatedCount = 0;
    const failedFiles = [];
    try {
      for await (const entry of dirHandle.values()) {
        if (!entry || entry.kind !== 'file' || !/^period_\d{4}(?:-(?:H[12]|Q[1-4]))?\.json$/i.test(entry.name)) continue;
        try {
          const file = await withIoTimeout(entry.getFile(), `Stat ${entry.name}`);
          const rawText = await withIoTimeout(file.text(), `Read ${entry.name}`);
          let parsed = null;
          try { parsed = JSON.parse(rawText); } catch (_e) { continue; }
          if (!parsed || parsed.format !== fmt) continue;
          const plainStr = await decryptPulsePlanData(parsed, oldKey);
          const plainObj = typeof plainStr === 'string' ? JSON.parse(plainStr) : plainStr;
          const nextEnv = await encryptPulsePlanData(plainObj, newKey);
          const outEnv = { ...nextEnv, type: SHARD_TYPE, shardId: parsed.shardId || plainObj.shardId };
          await writeTextToHandle(entry, JSON.stringify(outEnv, null, 2), entry.name);
          rotatedCount++;
        } catch (_err) {
          failedFiles.push(entry.name);
        }
      }
    } catch (_iterErr) {
      return { attempted: true, rotatedCount, failedFiles: [...failedFiles, '(folder-scan)'] };
    }
    return { attempted: true, rotatedCount, failedFiles };
  }

  /* ==========================================================================
   * SYNC TAB CARD & MATRIX STATUS BANNER
   * ========================================================================== */

  function ppGetMatrixPeriodSplitBannerHtml(periods, _timeUnit = 'week') {
    const loadedIds = [...loadedShards.keys()].sort();
    const db = getDb();
    const shards = getManifestShards(db);
    const missingForView = (Array.isArray(periods) && periods.length > 0)
      ? shards.filter(s => !loadedShards.has(s.id) && periods.some(pk => periodKeyMatchesShard(pk, s)))
      : [];

    if (loadedIds.length === 0 && missingForView.length === 0) return '';

    const parts = [];
    if (loadedIds.length > 0) {
      bindBannerClicksOnce();
      const pills = loadedIds.map(id =>
        `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200 text-[10px] font-bold">
          ${safeEscape(id)}
          <button type="button" data-pp-ps-unload="${safeEscape(id)}" class="ml-0.5 text-indigo-700 hover:text-rose-700 font-extrabold" aria-label="Unload period ${safeEscape(id)}" title="Save &amp; unload ${safeEscape(id)}">&times;</button>
        </span>`
      ).join(' ');
      parts.push(`<span class="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-900">Loaded period files (R/W): ${pills}</span>`);
    }
    if (missingForView.length > 0) {
      bindBannerClicksOnce();
      const links = missingForView.map(s =>
        `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
          ${safeEscape(s.id)} (${safeEscape(s.filename)})
          <button type="button" data-pp-ps-openfile="${safeEscape(s.id)}" class="underline hover:text-amber-700">Open</button>
        </span>`
      ).join(' ');
      parts.push(`<span class="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-amber-800">Unloaded period data: ${links}</span>`);
    }
    return `<div class="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">${parts.join(' &middot; ')}</div>`;
  }

  let bannerClicksBound = false;
  function bindBannerClicksOnce() {
    if (bannerClicksBound || typeof document === 'undefined' || !document.addEventListener) return;
    bannerClicksBound = true;
    document.addEventListener('click', (e) => {
      const unloadBtn = e.target && e.target.closest ? e.target.closest('[data-pp-ps-unload]') : null;
      if (unloadBtn) {
        const id = unloadBtn.getAttribute('data-pp-ps-unload');
        if (id) unloadPeriodShard(id);
        return;
      }
      const openBtn = e.target && e.target.closest ? e.target.closest('[data-pp-ps-openfile]') : null;
      if (openBtn) {
        const id = openBtn.getAttribute('data-pp-ps-openfile');
        const dir = getWorkspaceDirHandle();
        if (dir && id) loadPeriodShard(id, dir);
        else importPeriodShardFile();
      }
    });
  }

  function ppRenderPeriodSplitCard() {
    if (typeof document === 'undefined') return;
    const mount = document.getElementById('ppPeriodSplitMount');
    if (!mount) return;
    const db = getDb();
    if (!db) { mount.innerHTML = ''; return; }
    const sandboxDisabled = isSandboxOrLocked();
    const disAttr = sandboxDisabled ? 'disabled' : '';
    const policy = getPolicy(db);
    const metrics = estimateMainCoreBytes(db);
    const plan = planPeriodSplit(db, { mode: 'manual' });
    const coreDenom = Math.max(1, metrics.coreBytes);
    const pct = (b) => Math.round((Math.max(0, b || 0) / coreDenom) * 100);
    const thresholdBytes = policy.maxDbSizeKb * 1024;
    const loadPct = Math.min(100, Math.round((metrics.coreBytes / Math.max(1, thresholdBytes)) * 100));
    const shards = getManifestShards(db);

    const rowsHtml = shards.length === 0
      ? `<p class="text-[11px] text-slate-400 py-2">No split period files yet. Older whole periods (all tasks &amp; comments, full read/write) move to <code>period_&lt;period&gt;.json</code> automatically once Main Core DB exceeds ${policy.maxDbSizeKb} KB (or via Split Now).</p>`
      : `<div class="overflow-x-auto border border-slate-200 rounded-lg">
          <table class="w-full text-left text-[11px]">
            <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th class="px-2.5 py-1.5">Period</th>
                <th class="px-2.5 py-1.5">File</th>
                <th class="px-2.5 py-1.5 text-right">Tasks</th>
                <th class="px-2.5 py-1.5 text-right">Comments</th>
                <th class="px-2.5 py-1.5 text-right">Size</th>
                <th class="px-2.5 py-1.5">Status</th>
                <th class="px-2.5 py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${shards.map(s => {
                const isLoaded = loadedShards.has(s.id);
                const liveSlice = isLoaded ? extractShardDataFromDb(db, s.id) : null;
                const tCount = liveSlice ? liveSlice.tasks.length : (s.taskCount || 0);
                const cCount = liveSlice ? Object.keys(liveSlice.comments).length : (s.commentCount || 0);
                const sz = s.sizeBytes ? safeFormatBytes(s.sizeBytes) : '—';
                return `<tr class="${isLoaded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/60'}">
                  <td class="px-2.5 py-1.5 font-bold text-slate-800 whitespace-nowrap">${safeEscape(s.id)}</td>
                  <td class="px-2.5 py-1.5 font-mono text-slate-700">${safeEscape(s.filename)}${s.encrypted ? ' <span title="AES-256-GCM Encrypted">&#128274;</span>' : ''}</td>
                  <td class="px-2.5 py-1.5 text-right tabular-nums">${tCount}</td>
                  <td class="px-2.5 py-1.5 text-right tabular-nums">${cCount}</td>
                  <td class="px-2.5 py-1.5 text-right tabular-nums">${sz}</td>
                  <td class="px-2.5 py-1.5 whitespace-nowrap">${isLoaded
                    ? '<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-extrabold uppercase">Loaded &middot; R/W</span>'
                    : '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold uppercase">On Disk</span>'}</td>
                  <td class="px-2.5 py-1.5 text-right whitespace-nowrap space-x-1">
                    ${isLoaded
                      ? `<button type="button" ${disAttr} data-ps-unload="${safeEscape(s.id)}" class="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-50">Unload</button>`
                      : `<button type="button" ${disAttr} data-ps-load="${safeEscape(s.id)}" class="px-2 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100 disabled:opacity-50">Load</button>`}
                    <button type="button" ${disAttr} data-ps-merge="${safeEscape(s.id)}" class="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-amber-50 hover:border-amber-300 disabled:opacity-50">Merge Back</button>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;

    mount.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-700">Periodic DB Split (Read/Write Shards)</h4>
            <p class="text-[11px] text-slate-500">Splits older whole periods (all open &amp; closed tasks + comments) into editable <code>period_*.json</code> files. Numeric FTE allocations stay in Main DB so budgets remain exact.</p>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${loadPct >= 100 ? 'bg-rose-100 text-rose-800' : loadPct >= 80 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">
            ${safeFormatBytes(metrics.coreBytes)} / ${policy.maxDbSizeKb} KB (${loadPct}%)
          </span>
        </div>

        ${sandboxDisabled ? '<div class="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900">Periodic DB Split controls are disabled in Demo / What-If mode (applies to Live DB only).</div>' : ''}

        <div class="space-y-1">
          <div class="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 border border-slate-200 flex" aria-label="Main DB composition">
            <div style="width:${pct(metrics.tasksBytes)}%" class="bg-indigo-500" title="Tasks: ${safeFormatBytes(metrics.tasksBytes)}"></div>
            <div style="width:${pct(metrics.commentsBytes)}%" class="bg-teal-500" title="Comments: ${safeFormatBytes(metrics.commentsBytes)}"></div>
            <div style="width:${pct(metrics.allocsBytes)}%" class="bg-amber-400" title="Allocations: ${safeFormatBytes(metrics.allocsBytes)}"></div>
            <div style="width:${Math.max(0, 100 - pct(metrics.tasksBytes) - pct(metrics.commentsBytes) - pct(metrics.allocsBytes))}%" class="bg-slate-300" title="Other core: ${safeFormatBytes(metrics.otherCoreBytes)}"></div>
          </div>
          <div class="flex flex-wrap gap-3 text-[10px] text-slate-600 tabular-nums">
            <span><span class="inline-block w-2 h-2 rounded-sm bg-indigo-500 mr-1"></span>Tasks ${safeFormatBytes(metrics.tasksBytes)} (${pct(metrics.tasksBytes)}%)</span>
            <span><span class="inline-block w-2 h-2 rounded-sm bg-teal-500 mr-1"></span>Comments ${safeFormatBytes(metrics.commentsBytes)} (${pct(metrics.commentsBytes)}%)</span>
            <span><span class="inline-block w-2 h-2 rounded-sm bg-amber-400 mr-1"></span>Allocs ${safeFormatBytes(metrics.allocsBytes)} (${pct(metrics.allocsBytes)}%)</span>
            <span><span class="inline-block w-2 h-2 rounded-sm bg-slate-300 mr-1"></span>Other ${safeFormatBytes(metrics.otherCoreBytes)} (${pct(metrics.otherCoreBytes)}%)</span>
            <span class="ml-auto font-semibold text-slate-700">Eligible now (&lt; ${safeEscape(plan.cutoffWeek || '—')}): ${plan.taskCount} tasks, ${plan.commentCount} comments</span>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label for="ppPsGranularity" class="block font-semibold text-slate-700 mb-1">Granularity</label>
              <select id="ppPsGranularity" ${disAttr} class="w-full px-2.5 py-2 md:py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800">
                <option value="year" ${policy.granularity === 'year' ? 'selected' : ''}>Yearly</option>
                <option value="half" ${policy.granularity === 'half' ? 'selected' : ''}>Half-Year</option>
                <option value="quarter" ${policy.granularity === 'quarter' ? 'selected' : ''}>Quarterly</option>
              </select>
            </div>
            <div>
              <label for="ppPsMaxKb" class="block font-semibold text-slate-700 mb-1">Max DB (KB)</label>
              <input id="ppPsMaxKb" ${disAttr} type="number" inputmode="numeric" min="64" max="51200" step="64" value="${policy.maxDbSizeKb}" class="w-full px-2.5 py-2 md:py-1.5 rounded-lg border border-slate-200 bg-white font-bold text-slate-800 tabular-nums" />
            </div>
            <div>
              <label for="ppPsKeepWeeks" class="block font-semibold text-slate-700 mb-1">Keep Recent Weeks (&ge;9)</label>
              <input id="ppPsKeepWeeks" ${disAttr} type="number" inputmode="numeric" min="9" max="260" step="1" value="${policy.keepRecentWeeks}" class="w-full px-2.5 py-2 md:py-1.5 rounded-lg border border-slate-200 bg-white font-bold text-slate-800 tabular-nums" />
            </div>
          </div>
          <label class="inline-flex items-center gap-2 pt-0.5 cursor-pointer font-semibold text-slate-700">
            <input id="ppPsEnabled" type="checkbox" ${disAttr} ${policy.enabled ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600" />
            <span>Auto-split enabled</span>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="ppPsSplitNowBtn" ${disAttr} class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50">Split Now</button>
          <button type="button" id="ppPsOpenFileBtn" ${disAttr} class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition disabled:opacity-50">Open Period File&hellip;</button>
          <button type="button" id="ppPsVerifyAllBtn" ${disAttr} class="px-3 py-1.5 rounded-lg bg-white border border-teal-300 text-teal-800 text-xs font-semibold hover:bg-teal-50 transition disabled:opacity-50">Verify All Shards</button>
          <span id="ppPsVerifyResult" class="text-[11px] font-semibold text-slate-600"></span>
        </div>

        ${rowsHtml}
      </div>
    `;

    const persistPolicy = () => {
      if (isSandboxOrLocked()) return;
      const targetDb = getDb();
      if (!targetDb) return;
      if (!targetDb.settings) targetDb.settings = {};
      const next = getPolicy(targetDb, {
        enabled: Boolean(mount.querySelector('#ppPsEnabled')?.checked),
        granularity: mount.querySelector('#ppPsGranularity')?.value,
        maxDbSizeKb: mount.querySelector('#ppPsMaxKb')?.value,
        keepRecentWeeks: mount.querySelector('#ppPsKeepWeeks')?.value,
      });
      targetDb.settings.periodSplit = {
        ...(targetDb.settings.periodSplit || {}),
        ...next,
        shards: getManifestShards(targetDb),
      };
      if (typeof touchDBAndSave === 'function') touchDBAndSave();
      ppRenderPeriodSplitCard();
    };

    ['#ppPsEnabled', '#ppPsGranularity', '#ppPsMaxKb', '#ppPsKeepWeeks'].forEach(sel => {
      mount.querySelector(sel)?.addEventListener('change', persistPolicy);
    });
    mount.querySelector('#ppPsSplitNowBtn')?.addEventListener('click', async () => {
      const res = await runPeriodSplit({ mode: 'manual', allowDownloadFallback: true });
      if (!res.ok) {
        if (res.reason === 'no-eligible-periods') safeToast('No complete periods older than the retention window to split.', 'info');
        else if (res.reason !== 'busy' && res.reason !== 'sandbox-or-locked') safeToast(`Period split skipped/failed: ${res.error || res.reason}`, 'warning');
      }
    });
    mount.querySelector('#ppPsOpenFileBtn')?.addEventListener('click', () => { importPeriodShardFile(); });
    mount.querySelector('#ppPsVerifyAllBtn')?.addEventListener('click', async () => {
      const outEl = mount.querySelector('#ppPsVerifyResult');
      if (outEl) outEl.textContent = 'Verifying…';
      const res = await verifyAllWorkspaceShards();
      if (!outEl) return;
      if (res.reason === 'no-folder') {
        outEl.textContent = 'Link a workspace folder first.';
        outEl.className = 'text-[11px] font-semibold text-amber-700';
      } else if (res.ok) {
        outEl.textContent = `Verified ${res.verified}/${res.total} shard file(s)${res.plainCount ? ` (${res.plainCount} unencrypted)` : ''}.`;
        outEl.className = 'text-[11px] font-semibold text-emerald-700';
      } else {
        outEl.textContent = `${res.failed.length} of ${res.total} shard(s) failed: ${res.failed.map(f => f.filename).join(', ')}`;
        outEl.className = 'text-[11px] font-semibold text-rose-700';
      }
    });
    mount.querySelectorAll('[data-ps-load]').forEach(btn => {
      btn.addEventListener('click', () => loadPeriodShard(btn.getAttribute('data-ps-load')));
    });
    mount.querySelectorAll('[data-ps-unload]').forEach(btn => {
      btn.addEventListener('click', () => unloadPeriodShard(btn.getAttribute('data-ps-unload')));
    });
    mount.querySelectorAll('[data-ps-merge]').forEach(btn => {
      btn.addEventListener('click', () => mergePeriodShardBackToMain(btn.getAttribute('data-ps-merge')));
    });
  }

  const ppPeriodSplit = {
    SHARD_TYPE,
    SHARD_SCHEMA_VERSION,
    DEFAULT_POLICY,
    MIN_KEEP_RECENT_WEEKS,
    HYSTERESIS_RATIO,
    AUTO_LOAD_RETRY_COOLDOWN_MS,
    getShardBounds,
    getShardIdForPeriodKey,
    periodKeyMatchesShard,
    findOwningShard,
    extractShardDataFromDb,
    planPeriodSplit,
    runPeriodSplit,
    loadPeriodShard,
    importPeriodShardFile,
    unloadPeriodShard,
    mergePeriodShardBackToMain,
    verifyAllWorkspaceShards,
    resetAutoLoadRetries: ppResetPeriodSplitAutoLoadRetries,
    flushDirtyShards: ppFlushDirtyPeriodShards,
    stripLoadedShards: ppStripLoadedShardsForMainSync,
    reapplyLoadedShards: ppReapplyLoadedPeriodShardsAfterMainReload,
    ensureForPeriods: ppEnsurePeriodShardsForPeriods,
    reencryptAllPeriodShardFilesInFolder,
    getLoadedShardIds: () => [...loadedShards.keys()].sort(),
    isShardLoaded: (id) => loadedShards.has(String(id || '')),
  };

  globalThis.ppPeriodSplit = ppPeriodSplit;
  globalThis.ppMaybeAutoSplitMainDb = ppMaybeAutoSplitMainDb;
  globalThis.ppFlushDirtyPeriodShards = ppFlushDirtyPeriodShards;
  globalThis.ppStripLoadedShardsForMainSync = ppStripLoadedShardsForMainSync;
  globalThis.ppReapplyLoadedPeriodShardsAfterMainReload = ppReapplyLoadedPeriodShardsAfterMainReload;
  globalThis.ppEnsurePeriodShardsForPeriods = ppEnsurePeriodShardsForPeriods;
  globalThis.ppResetPeriodSplitAutoLoadRetries = ppResetPeriodSplitAutoLoadRetries;
  globalThis.ppRenderPeriodSplitCard = ppRenderPeriodSplitCard;
  globalThis.ppGetMatrixPeriodSplitBannerHtml = ppGetMatrixPeriodSplitBannerHtml;
  globalThis.ppClearPeriodSplitMemory = ppClearPeriodSplitMemory;
  globalThis.ppReencryptAllPeriodShardFilesInFolder = reencryptAllPeriodShardFilesInFolder;

  if (typeof window !== 'undefined' && window !== globalThis) {
    window.ppPeriodSplit = ppPeriodSplit;
    window.ppMaybeAutoSplitMainDb = ppMaybeAutoSplitMainDb;
    window.ppFlushDirtyPeriodShards = ppFlushDirtyPeriodShards;
    window.ppStripLoadedShardsForMainSync = ppStripLoadedShardsForMainSync;
    window.ppReapplyLoadedPeriodShardsAfterMainReload = ppReapplyLoadedPeriodShardsAfterMainReload;
    window.ppEnsurePeriodShardsForPeriods = ppEnsurePeriodShardsForPeriods;
    window.ppResetPeriodSplitAutoLoadRetries = ppResetPeriodSplitAutoLoadRetries;
    window.ppRenderPeriodSplitCard = ppRenderPeriodSplitCard;
    window.ppGetMatrixPeriodSplitBannerHtml = ppGetMatrixPeriodSplitBannerHtml;
    window.ppClearPeriodSplitMemory = ppClearPeriodSplitMemory;
    window.ppReencryptAllPeriodShardFilesInFolder = reencryptAllPeriodShardFilesInFolder;
  }
})();

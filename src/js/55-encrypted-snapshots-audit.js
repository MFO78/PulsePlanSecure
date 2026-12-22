/* Encrypted Full-DB Snapshots (v2) & Separate Encrypted Audit Log (v1) Sidecars.
 * - Stores each snapshot as a separate encrypted file (snap_<stamp>_<id>.enc.json) in a linked shared folder (or encrypted download)
 *   keeping only lightweight manifests in db.snapshots so the main DB stays lean.
 * - Stores full detailed modification logs in a separate encrypted file (pulseplan-audit-log.enc.json) with two-layer Split-DEK
 *   cryptographic isolation: non-finance users only decrypt mainCipher; finance-enabled users also decrypt financeCipher.
 * - Enforces Administrator-only snapshot restore and strict mandatory AES-256-GCM encryption in Live mode.
 */
(function ppEncryptedSnapshotsAuditModule() {
  const G = (globalThis.__ppAuditSnaps = globalThis.__ppAuditSnaps || {});

  const SNAP_FORMAT = 'pulseplan-snapshot-v2';
  const PLAIN_SNAP_FORMAT = 'pulseplan-snapshot-plain-v1';
  const LOG_FORMAT = 'pulseplan-auditlog-v1';
  const PLAIN_LOG_FORMAT = 'pulseplan-auditlog-plain-v1';
  const AUDIT_LOG_FILENAME = 'pulseplan-audit-log.enc.json';
  const PLAIN_LOG_FILENAME = 'pulseplan-audit-log.json';
  const IDB_NAME = 'pulseplan_audit_snaps_handles_v1';
  const IDB_STORE = 'handles';
  const IDB_DIR_KEY = 'audit_snaps_dir_handle';
  const PBKDF2_ITERS = 250000;
  const IO_TIMEOUT_MS = 10000;
  const POLL_MS = 20000;
  const SAVE_DEBOUNCE_MS = 700;
  const FIN_TEXT_RE = /(€|\$|£|¥|\bCHF\b|\bkr\b|day\s*rate|dayrate|budget\s*cost|budgetcost|cost\s*budget|external\s*cost|unit\s*cost|\/d\b|\bcost\b|\brate\b|\bfinance\b)/i;

  const S = {
    dirHandle: null,
    rememberedDirHandle: null,
    snapMemoryCache: new Map(),      // snapId -> { manifest, db, pbsDocs, ganttDocs, financials, hasFinanceDecrypted }
    snapEnvelopeCache: new Map(),    // snapId -> encrypted envelope JSON object (session-only)
    logEntries: [],                  // Merged visible log entries in session memory
    preservedFinanceCipher: null,    // Untouched financeCipher preserved when non-finance user saves audit log
    logFileModified: 0,
    lastLogWriteId: '',
    logDirty: false,
    isSavingLog: false,
    logSaveTimer: null,
    pollTimer: null,
    lastError: '',
  };

  /* ---------- Environment & Key Helpers ---------- */
  function getDb() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return { departments: [], projects: [], allocations: {}, snapshots: [], changeLog: [], settings: {} };
  }
  function getLiveDbRef() {
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return getDb();
  }
  function isDemoMode() { return Boolean(typeof ui !== 'undefined' && ui && ui.demoMode); }
  function isWhatIfMode() { return Boolean(typeof ui !== 'undefined' && ui && ui.whatIfMode); }
  function isSandboxMode() { return isDemoMode() || isWhatIfMode(); }
  function isSessionLocked() { return typeof ppIsSessionLocked === 'function' && ppIsSessionLocked(); }
  function isAdmin() { return typeof ppHasAdminAccess !== 'function' || ppHasAdminAccess(); }
  function canAccessFinance() { return typeof ppCanAccessFinance !== 'function' || ppCanAccessFinance(); }
  function getUserName() { return (typeof ui !== 'undefined' && ui && ui.userName) ? ui.userName : 'Project Mgr'; }
  function supportsDirSync() { return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'; }
  function toast(msg, type, opts) { if (typeof showToast === 'function') showToast(msg, type || 'info', opts); }

  function getMainKey() {
    if (isSessionLocked()) return '';
    return (typeof ppSyncPassphrase === 'string' && ppSyncPassphrase.length >= 8) ? ppSyncPassphrase : '';
  }

  function isPlaintextWorkspaceAllowed() {
    return Boolean(!isSessionLocked() && !getMainKey() && !(getLiveDbRef()?.accessControl?.enabled));
  }

  function isSplitDekActive(db = getLiveDbRef()) {
    return Boolean(
      (typeof ppFinanceVaultKey === 'string' && ppFinanceVaultKey.length >= 8)
      || (typeof ppIsSplitDekMetadata === 'function' && ppIsSplitDekMetadata(db && db.accessControl))
    );
  }

  function getFinanceKey(db = getLiveDbRef()) {
    if (!canAccessFinance() || isSessionLocked()) return '';
    if (typeof ppFinanceVaultKey === 'string' && ppFinanceVaultKey.length >= 8) {
      return ppFinanceVaultKey;
    }
    if (isSplitDekActive(db)) return '';
    return getMainKey();
  }

  function withTimeout(promise, ms = IO_TIMEOUT_MS, label = 'Audit/Snapshot file operation timed out') {
    let timer = null;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const e = new Error(label);
          e.name = 'TimeoutError';
          reject(e);
        }, ms);
      }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
  }

  function isConnError(err) {
    if (!err) return false;
    const name = String(err.name || '');
    const msg = String(err.message || '').toLowerCase();
    return ['NotFoundError', 'NotReadableError', 'NotAllowedError', 'SecurityError', 'InvalidStateError', 'NoModificationAllowedError', 'TimeoutError'].includes(name)
      || msg.includes('permission') || msg.includes('not found') || msg.includes('timed out') || msg.includes('disconnected');
  }

  /* ---------- Web Crypto Layer (PBKDF2-SHA256 + AES-256-GCM) ---------- */
  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function fromBase64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function deriveAesKey(passphrase, saltBytes, iterations = PBKDF2_ITERS) {
    if (typeof ppDeriveAesKey === 'function') {
      return ppDeriveAesKey(passphrase, saltBytes, iterations);
    }
    const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: Number(iterations) || PBKDF2_ITERS, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptLayer(obj, passphrase) {
    if (!passphrase || passphrase.length < 8) {
      throw new Error('Encryption passphrase (8+ characters) is required.');
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERS);
    const plainBytes = new TextEncoder().encode(JSON.stringify(obj));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
    return {
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERS,
      cipher: 'AES-256-GCM',
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(cipherBuf)),
    };
  }

  async function decryptLayer(layer, passphrase) {
    if (!layer || !layer.salt || !layer.iv || !layer.ciphertext) {
      throw new Error('Malformed encrypted cipher block.');
    }
    if (!passphrase || passphrase.length < 8) {
      throw new Error('Encryption passphrase required to decrypt.');
    }
    const salt = fromBase64(layer.salt);
    const iv = fromBase64(layer.iv);
    const ciphertext = fromBase64(layer.ciphertext);
    if (salt.length !== 16 || iv.length !== 12) {
      throw new Error('Invalid cipher salt or IV length.');
    }
    const key = await deriveAesKey(passphrase, salt, layer.iterations || PBKDF2_ITERS);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  /* ---------- Log Classification & Financial Splitting ---------- */
  function isFinancialEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.financial === true) return true;
    const t = String(entry.type || '').trim().toLowerCase();
    if (t === 'finance') return true;
    const s = String(entry.summary || '').trim();
    if (/^(Added|Updated|Removed)\s+(?:\d+\s+)?external\s+cost/i.test(s)) return true;
    if (/finance\s+vault/i.test(s)) return true;
    return false;
  }

  function sanitizeSummaryText(summary, type = '') {
    if (typeof ppSanitizeChangeLogSummary === 'function') {
      // Force non-finance sanitization for mainCipher storage
      const txt = String(summary || '');
      if (String(type || '').trim().toLowerCase() === 'finance') return '[Finance Restricted]';
      if (/(€|\$|£|¥|\bCHF\b|\bkr\b|day\s*rate|dayrate|budget\s*cost|budgetcost|cost\s*budget|external\s*cost|unit\s*cost|\/d\b|\bcost\b|\brate\b)/i.test(txt)) {
        const redacted = txt.replace(/,?\s*(?:(?:€|\$|£|¥|\bCHF\b|\bkr\b)\s*[\d,.]+(?:\s*[kMB])?(?:\/d)?|[\d,.]+(?:\s*[kMB])?\s*(?:€|\$|£|¥|\bCHF\b|\bkr\b)(?:\/d)?)/gi, ' [Finance Restricted]');
        return redacted !== txt ? redacted : '[Finance Restricted]';
      }
      return txt;
    }
    return String(summary || '');
  }

  function isFinancialDetail(detail) {
    if (!detail || typeof detail !== 'object') return false;
    if (detail.financial === true) return true;
    return FIN_TEXT_RE.test(`${detail.field || ''} ${detail.before || ''} ${detail.after || ''}`);
  }

  function splitAuditLogEntries(entries) {
    const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
    const mainEntries = [];
    const finEntries = [];
    const detailPatches = {};

    list.forEach(raw => {
      const e = JSON.parse(JSON.stringify(raw));
      if (isFinancialEntry(e)) {
        finEntries.push(e);
        return;
      }
      const finDetails = [];
      const nonFinDetails = [];
      if (Array.isArray(e.details)) {
        e.details.forEach(d => {
          if (isFinancialDetail(d)) finDetails.push(d);
          else nonFinDetails.push(d);
        });
      }
      if (finDetails.length > 0 && e.id) {
        detailPatches[e.id] = finDetails;
      }
      const cleanEntry = {
        id: String(e.id || ''),
        timestamp: String(e.timestamp || ''),
        user: String(e.user || 'Project Mgr'),
        type: String(e.type || 'Update'),
        summary: sanitizeSummaryText(e.summary, e.type),
        ...(e.entity ? { entity: String(e.entity) } : {}),
        ...(nonFinDetails.length > 0 ? { details: nonFinDetails } : {}),
      };
      mainEntries.push(cleanEntry);
    });

    return { mainEntries, finEntries, detailPatches };
  }

  function mergeSplitAuditLog(mainEntries, finPayload) {
    const map = new Map();
    const patches = (finPayload && finPayload.detailPatches && typeof finPayload.detailPatches === 'object')
      ? finPayload.detailPatches
      : {};
    (Array.isArray(mainEntries) ? mainEntries : []).forEach(raw => {
      if (!raw || !raw.id) return;
      const e = JSON.parse(JSON.stringify(raw));
      const extra = Array.isArray(patches[e.id]) ? patches[e.id] : [];
      if (extra.length > 0) {
        e.details = [...(Array.isArray(e.details) ? e.details : []), ...extra];
      }
      map.set(e.id, e);
    });
    if (finPayload && Array.isArray(finPayload.entries)) {
      finPayload.entries.forEach(raw => {
        if (!raw || !raw.id) return;
        map.set(raw.id, JSON.parse(JSON.stringify(raw)));
      });
    }
    return [...map.values()].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  }

  function mergeLogListsById(listA, listB, limit = 500) {
    const seen = new Map();
    [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])].forEach(item => {
      if (!item || !item.id) return;
      const prev = seen.get(item.id);
      if (!prev) {
        seen.set(item.id, item);
      } else {
        const prevDet = Array.isArray(prev.details) ? prev.details.length : 0;
        const curDet = Array.isArray(item.details) ? item.details.length : 0;
        if (curDet > prevDet) seen.set(item.id, item);
      }
    });
    return [...seen.values()]
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
      .slice(0, limit);
  }

  /* ---------- Full-DB + PBS + Gantt Snapshot Envelope Builder / Decryptor ---------- */
  function collectPbsDocsMap(db) {
    const out = {};
    const P = globalThis.__ppPbsV2;
    const cache = (P && P.core && typeof P.core.getCache === 'function')
      ? P.core.getCache()
      : (P && P.data && typeof P.data.loadCache === 'function' ? P.data.loadCache() : {});
    if (cache && typeof cache === 'object') {
      Object.keys(cache).forEach(pid => {
        if (cache[pid] && Array.isArray(cache[pid].items)) {
          out[pid] = JSON.parse(JSON.stringify(cache[pid]));
        }
      });
    }
    if (P && P.core && P.core.state && P.core.state.activeProjectId && P.core.state.activeDoc) {
      out[P.core.state.activeProjectId] = JSON.parse(JSON.stringify(P.core.state.activeDoc));
    }
    // Keep only docs for existing projects if known
    const validIds = new Set((db?.projects || []).map(p => p && p.id).filter(Boolean));
    Object.keys(out).forEach(pid => {
      if (validIds.size > 0 && !validIds.has(pid)) delete out[pid];
    });
    return out;
  }

  function collectGanttDocsMap(db) {
    const out = {};
    const GMod = globalThis.__ppGantt;
    const cache = (GMod && GMod.core && typeof GMod.core.getCache === 'function')
      ? GMod.core.getCache()
      : (GMod && GMod.data && typeof GMod.data.loadCache === 'function' ? GMod.data.loadCache() : {});
    if (cache && typeof cache === 'object') {
      Object.keys(cache).forEach(pid => {
        if (cache[pid] && Array.isArray(cache[pid].tasks)) {
          out[pid] = JSON.parse(JSON.stringify(cache[pid]));
        }
      });
    }
    if (GMod && GMod.core && GMod.core.state && GMod.core.state.activeProjectId && GMod.core.state.activeDoc) {
      out[GMod.core.state.activeProjectId] = JSON.parse(JSON.stringify(GMod.core.state.activeDoc));
    }
    const validIds = new Set((db?.projects || []).map(p => p && p.id).filter(Boolean));
    Object.keys(out).forEach(pid => {
      if (validIds.size > 0 && !validIds.has(pid)) delete out[pid];
    });
    return out;
  }

  function extractAndStripFinancials(dbClone, pbsDocs) {
    const deptRates = {};
    (dbClone.departments || []).forEach(d => {
      if (d && d.id && Number(d.dayRate) > 0) deptRates[d.id] = { dayRate: Number(d.dayRate) };
      if (d) d.dayRate = 0;
    });
    const projectCosts = {};
    (dbClone.projects || []).forEach(p => {
      if (p && p.id && Number(p.budgetCost) > 0) projectCosts[p.id] = { budgetCost: Number(p.budgetCost) };
      if (p) p.budgetCost = 0;
    });
    const externalCosts = Array.isArray(dbClone.externalCosts) ? JSON.parse(JSON.stringify(dbClone.externalCosts)) : [];
    dbClone.externalCosts = [];
    if (dbClone.settings && 'externalCosts' in dbClone.settings) delete dbClone.settings.externalCosts;

    const pbsUnitCosts = {};
    Object.keys(pbsDocs || {}).forEach(pid => {
      const doc = pbsDocs[pid];
      if (!doc || !Array.isArray(doc.items)) return;
      doc.items.forEach(it => {
        if (!it || !it.id) return;
        const uc = Number(it.unitCost);
        if (it.unitCost !== null && it.unitCost !== undefined && it.unitCost !== '' && Number.isFinite(uc)) {
          if (!pbsUnitCosts[pid]) pbsUnitCosts[pid] = {};
          pbsUnitCosts[pid][it.id] = uc;
          it.unitCost = null;
        }
      });
    });

    const splitLog = splitAuditLogEntries(dbClone.changeLog || []);
    dbClone.changeLog = splitLog.mainEntries;

    const hasFinData = Object.keys(deptRates).length > 0
      || Object.keys(projectCosts).length > 0
      || externalCosts.length > 0
      || Object.keys(pbsUnitCosts).length > 0
      || splitLog.finEntries.length > 0
      || Object.keys(splitLog.detailPatches).length > 0;

    return {
      hasFinData,
      financePayload: {
        deptRates,
        projectCosts,
        externalCosts,
        pbsUnitCosts,
        currency: dbClone.settings?.currency || '€',
        financialChangeLog: {
          entries: splitLog.finEntries,
          detailPatches: splitLog.detailPatches,
        },
      },
    };
  }

  function applyFinancialsToSnapshotData(dbClone, pbsDocs, finPayload) {
    if (!finPayload || typeof finPayload !== 'object') return;
    const deptRates = finPayload.deptRates || {};
    (dbClone.departments || []).forEach(d => {
      if (d && d.id && deptRates[d.id] && Number(deptRates[d.id].dayRate) > 0) {
        d.dayRate = Number(deptRates[d.id].dayRate);
      }
    });
    const projectCosts = finPayload.projectCosts || {};
    (dbClone.projects || []).forEach(p => {
      if (p && p.id && projectCosts[p.id] && Number(projectCosts[p.id].budgetCost) > 0) {
        p.budgetCost = Number(projectCosts[p.id].budgetCost);
      }
    });
    if (Array.isArray(finPayload.externalCosts)) {
      dbClone.externalCosts = JSON.parse(JSON.stringify(finPayload.externalCosts));
    }
    const pbsUnitCosts = finPayload.pbsUnitCosts || {};
    Object.keys(pbsDocs || {}).forEach(pid => {
      const doc = pbsDocs[pid];
      const costMap = pbsUnitCosts[pid];
      if (!doc || !Array.isArray(doc.items) || !costMap) return;
      doc.items.forEach(it => {
        if (it && it.id && it.id in costMap) {
          it.unitCost = costMap[it.id];
        }
      });
    });
    if (finPayload.financialChangeLog) {
      dbClone.changeLog = mergeSplitAuditLog(dbClone.changeLog || [], finPayload.financialChangeLog);
    }
  }

  function makeSnapFilename(id, createdAt) {
    const d = createdAt ? new Date(createdAt) : new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}-${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}`;
    const safeId = String(id || 'snap').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `snap_${stamp}_${safeId}.enc.json`;
  }

  async function buildEncryptedSnapshotEnvelope(db, meta = {}, opts = {}) {
    const mainKey = opts.mainKey !== undefined ? opts.mainKey : getMainKey();
    if (!mainKey || mainKey.length < 8) {
      throw new Error('Workspace encryption passphrase (8+ characters) is required to create encrypted snapshot files.');
    }
    const includeFin = opts.includeFinance !== undefined ? Boolean(opts.includeFinance) : canAccessFinance();
    const finKey = includeFin ? (opts.financeKey !== undefined ? opts.financeKey : getFinanceKey(db)) : '';

    const dbClone = JSON.parse(JSON.stringify(db || {}));
    dbClone.snapshots = []; // Never nest snapshots recursively inside a snapshot backup
    // If separate audit log has richer entries in memory, include them in the backup
    if (S.logEntries.length > 0) {
      dbClone.changeLog = mergeLogListsById(S.logEntries, dbClone.changeLog || [], 500);
    }
    const pbsDocs = opts.pbsDocs ? JSON.parse(JSON.stringify(opts.pbsDocs)) : collectPbsDocsMap(db);
    const ganttDocs = opts.ganttDocs ? JSON.parse(JSON.stringify(opts.ganttDocs)) : collectGanttDocsMap(db);

    const { hasFinData, financePayload } = extractAndStripFinancials(dbClone, pbsDocs);
    const mainPayload = { db: dbClone, pbsDocs, ganttDocs };
    const mainCipher = await encryptLayer(mainPayload, mainKey);
    const financeCipher = (includeFin && finKey && finKey.length >= 8 && hasFinData)
      ? await encryptLayer(financePayload, finKey)
      : null;

    const snapId = String(meta.id || (typeof uid === 'function' ? uid('snap') : `snap_${Date.now().toString(36)}`));
    const createdAt = String(meta.createdAt || new Date().toISOString());
    const createdBy = String(meta.createdBy || getUserName());
    const envelope = {
      format: SNAP_FORMAT,
      version: 2,
      id: snapId,
      name: String(meta.name || `Snapshot ${createdAt.slice(0, 10)}`),
      notes: String(meta.notes || ''),
      pinned: Boolean(meta.pinned),
      createdAt,
      createdBy,
      hasFinanceLayer: Boolean(financeCipher),
      splitFinanceKey: Boolean(financeCipher && finKey !== mainKey),
      summary: {
        departments: (dbClone.departments || []).length,
        projects: (dbClone.projects || []).length,
        pbsTrees: Object.keys(pbsDocs).length,
        ganttSchedules: Object.keys(ganttDocs).length,
      },
      mainCipher,
      ...(financeCipher ? { financeCipher } : {}),
    };
    return envelope;
  }

  async function decryptSnapshotEnvelope(envelope, opts = {}) {
    if (!envelope || envelope.format !== SNAP_FORMAT || !envelope.mainCipher) {
      throw new Error('Invalid or unsupported encrypted snapshot file (expected pulseplan-snapshot-v2).');
    }
    const mainKey = opts.mainKey !== undefined ? opts.mainKey : getMainKey();
    if (!mainKey || mainKey.length < 8) {
      throw new Error('Unlock workspace encryption passphrase first to decrypt this snapshot.');
    }
    const mainPlain = await decryptLayer(envelope.mainCipher, mainKey);
    const dbClone = JSON.parse(JSON.stringify(mainPlain.db || {}));
    const pbsDocs = JSON.parse(JSON.stringify(mainPlain.pbsDocs || {}));
    const ganttDocs = JSON.parse(JSON.stringify(mainPlain.ganttDocs || {}));

    const allowFin = opts.allowFinance !== undefined ? Boolean(opts.allowFinance) : canAccessFinance();
    let financials = null;
    let hasFinanceDecrypted = false;
    if (allowFin && envelope.financeCipher) {
      const finKey = opts.financeKey !== undefined
        ? opts.financeKey
        : (envelope.splitFinanceKey ? (typeof ppFinanceVaultKey === 'string' ? ppFinanceVaultKey : '') : getFinanceKey());
      if (finKey && finKey.length >= 8) {
        try {
          financials = await decryptLayer(envelope.financeCipher, finKey);
          applyFinancialsToSnapshotData(dbClone, pbsDocs, financials);
          hasFinanceDecrypted = true;
        } catch (_e) {
          hasFinanceDecrypted = false;
        }
      }
    }

    return {
      manifest: {
        id: envelope.id,
        name: envelope.name,
        notes: envelope.notes || '',
        pinned: Boolean(envelope.pinned),
        createdAt: envelope.createdAt,
        createdBy: envelope.createdBy || 'PM',
        externalFile: true,
        hasFinanceLayer: Boolean(envelope.hasFinanceLayer),
        summary: envelope.summary || {
          departments: (dbClone.departments || []).length,
          projects: (dbClone.projects || []).length,
          pbsTrees: Object.keys(pbsDocs).length,
          ganttSchedules: Object.keys(ganttDocs).length,
        },
      },
      db: dbClone,
      pbsDocs,
      ganttDocs,
      financials,
      hasFinanceDecrypted,
    };
  }

  /* ---------- Audit Log Envelope Builder / Decryptor ---------- */
  async function buildEncryptedAuditLogEnvelope(entries, opts = {}) {
    const mainKey = opts.mainKey !== undefined ? opts.mainKey : getMainKey();
    if (!mainKey || mainKey.length < 8) {
      throw new Error('Workspace encryption passphrase (8+ characters) is required to write encrypted audit log.');
    }
    const includeFin = opts.includeFinance !== undefined ? Boolean(opts.includeFinance) : canAccessFinance();
    const finKey = includeFin ? (opts.financeKey !== undefined ? opts.financeKey : getFinanceKey()) : '';
    const split = splitAuditLogEntries(entries);
    const mainCipher = await encryptLayer({ entries: split.mainEntries }, mainKey);

    let financeCipher = null;
    if (includeFin && finKey && finKey.length >= 8) {
      if (split.finEntries.length > 0 || Object.keys(split.detailPatches).length > 0) {
        financeCipher = await encryptLayer({ entries: split.finEntries, detailPatches: split.detailPatches }, finKey);
      }
    } else if (opts.preservedFinanceCipher) {
      financeCipher = opts.preservedFinanceCipher;
    } else if (S.preservedFinanceCipher) {
      financeCipher = S.preservedFinanceCipher;
    }

    return {
      format: LOG_FORMAT,
      version: 1,
      updatedAt: new Date().toISOString(),
      updatedBy: getUserName(),
      writeId: String(opts.writeId || `logw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
      splitFinanceKey: Boolean(financeCipher && ((finKey && finKey !== mainKey) || isSplitDekActive())),
      entryCount: split.mainEntries.length + (includeFin ? split.finEntries.length : 0),
      mainCipher,
      ...(financeCipher ? { financeCipher } : {}),
    };
  }

  async function decryptAuditLogEnvelope(envelope, opts = {}) {
    if (!envelope || envelope.format !== LOG_FORMAT || !envelope.mainCipher) {
      throw new Error('Invalid or unsupported encrypted audit log file.');
    }
    const mainKey = opts.mainKey !== undefined ? opts.mainKey : getMainKey();
    if (!mainKey || mainKey.length < 8) {
      throw new Error('Workspace encryption passphrase required to decrypt audit log.');
    }
    const mainObj = await decryptLayer(envelope.mainCipher, mainKey);
    const mainEntries = Array.isArray(mainObj?.entries) ? mainObj.entries : [];

    const allowFin = opts.allowFinance !== undefined ? Boolean(opts.allowFinance) : canAccessFinance();
    let finPayload = null;
    let preservedFinanceCipher = null;
    if (envelope.financeCipher) {
      if (allowFin) {
        const finKey = opts.financeKey !== undefined
          ? opts.financeKey
          : (envelope.splitFinanceKey ? (typeof ppFinanceVaultKey === 'string' ? ppFinanceVaultKey : '') : getFinanceKey());
        if (finKey && finKey.length >= 8) {
          try {
            finPayload = await decryptLayer(envelope.financeCipher, finKey);
          } catch (_e) {
            preservedFinanceCipher = envelope.financeCipher;
          }
        } else {
          preservedFinanceCipher = envelope.financeCipher;
        }
      } else {
        preservedFinanceCipher = envelope.financeCipher;
      }
    }

    return {
      entries: mergeSplitAuditLog(mainEntries, finPayload),
      preservedFinanceCipher,
    };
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
      db = await withTimeout(openHandleDb(), 5000, 'Audit IDB open timed out');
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
      db = await withTimeout(openHandleDb(), 5000, 'Audit IDB open timed out');
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_DIR_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_e) {
      return null;
    } finally {
      try { if (db) db.close(); } catch (_e) {}
    }
  }
  async function ensureDirPermission(handle, allowPrompt) {
    if (!handle || typeof handle.queryPermission !== 'function') return false;
    try {
      if ((await withTimeout(handle.queryPermission({ mode: 'readwrite' }), 5000)) === 'granted') return true;
      if (allowPrompt && typeof handle.requestPermission === 'function') {
        try {
          if ((await withTimeout(handle.requestPermission({ mode: 'readwrite' }), 15000)) === 'granted') return true;
        } catch (err) {
          if (err && err.name === 'SecurityError') return false;
          throw err;
        }
      }
    } catch (_e) {}
    return false;
  }

  function syncFolderMetaToMainDb(dirHandle) {
    const db = getLiveDbRef();
    if (!db || typeof db !== 'object' || !dirHandle) return;
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    db.settings.auditSnapshotsFolder = {
      enabled: true,
      folderName: String(dirHandle.name || '').trim(),
      folderPath: String(dirHandle.name || '').trim(),
      linkedAt: new Date().toISOString(),
    };
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
  }

  /* ---------- Folder I/O for Audit Log & Snapshot Files ---------- */
  async function readJsonFromFolder(dir, filename) {
    const fh = await withTimeout(dir.getFileHandle(filename, { create: false }), IO_TIMEOUT_MS);
    const file = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
    const text = typeof ppReadRawFileText === 'function' ? await ppReadRawFileText(file) : await file.text();
    return { parsed: JSON.parse(text), rawText: text, lastModified: Number(file.lastModified || 0) };
  }

  async function writeJsonToFolder(dir, filename, obj) {
    const fh = await withTimeout(dir.getFileHandle(filename, { create: true }), IO_TIMEOUT_MS);
    let writable = null;
    try {
      const text = JSON.stringify(obj, null, 2);
      writable = await withTimeout(fh.createWritable(), IO_TIMEOUT_MS);
      await withTimeout(writable.write(text), IO_TIMEOUT_MS);
      await withTimeout(writable.close(), IO_TIMEOUT_MS);
      writable = null;
      let mod = Date.now();
      try {
        const pf = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
        if (pf && pf.lastModified) mod = Number(pf.lastModified);
      } catch (_e) {}
      return { bytes: text.length, lastModified: mod };
    } catch (err) {
      if (writable && typeof writable.abort === 'function') {
        try { await writable.abort(); } catch (_a) {}
      }
      throw err;
    }
  }

  async function syncAuditLogFromFolder({ silent = false, skipInitialWrite = false } = {}) {
    if (isSandboxMode() || isSessionLocked() || !S.dirHandle) return false;
    const mainKey = getMainKey();
    const usePlain = !mainKey && isPlaintextWorkspaceAllowed();
    if (!mainKey && !usePlain) return false;
    const targetFile = usePlain ? PLAIN_LOG_FILENAME : AUDIT_LOG_FILENAME;
    try {
      const res = await readJsonFromFolder(S.dirHandle, targetFile);
      if (res.parsed && res.parsed.writeId && S.lastLogWriteId && res.parsed.writeId === S.lastLogWriteId) {
        S.logFileModified = Math.max(S.logFileModified, res.lastModified);
        return false;
      }
      let remoteEntries = [];
      let preservedFin = null;
      if (usePlain) {
        if (res.parsed && res.parsed.format === PLAIN_LOG_FORMAT && Array.isArray(res.parsed.entries)) {
          remoteEntries = res.parsed.entries;
        } else if (res.parsed && res.parsed.format === LOG_FORMAT) {
          return false;
        }
      } else {
        const dec = await decryptAuditLogEnvelope(res.parsed);
        remoteEntries = dec.entries;
        preservedFin = dec.preservedFinanceCipher || null;
      }
      S.preservedFinanceCipher = preservedFin;
      const db = getDb();
      const maxLog = (typeof getRetentionSettings === 'function' ? getRetentionSettings(db).maxChangeLog : 100) || 100;
      const merged = mergeLogListsById(remoteEntries, mergeLogListsById(S.logEntries, db.changeLog || [], maxLog), maxLog);
      S.logEntries = merged;
      db.changeLog = merged.slice();
      S.logFileModified = res.lastModified;
      if (typeof renderChangeLog === 'function' && typeof ui !== 'undefined' && ui.activeTab === 'health') {
        renderChangeLog();
      }
      return true;
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        if (!skipInitialWrite) {
          // First time linking folder: push any existing main DB changeLog entries into the audit log file
          const db = getDb();
          if (Array.isArray(db.changeLog) && db.changeLog.length > 0) {
            S.logEntries = mergeLogListsById(S.logEntries, db.changeLog, 500);
            await writeAuditLogToFolder();
          }
        }
        return false;
      }
      if (isConnError(err)) {
        handleDisconnected(err, { silent });
      }
      return false;
    }
  }

  async function writeAuditLogToFolder() {
    if (isSandboxMode() || isSessionLocked() || !S.dirHandle) return false;
    const mainKey = getMainKey();
    const usePlain = !mainKey && isPlaintextWorkspaceAllowed();
    if (!mainKey && !usePlain) return false;
    const targetFile = usePlain ? PLAIN_LOG_FILENAME : AUDIT_LOG_FILENAME;
    if (S.isSavingLog) { S.logDirty = true; return false; }
    S.isSavingLog = true;
    try {
      const db = getDb();
      const maxLog = (typeof getRetentionSettings === 'function' ? getRetentionSettings(db).maxChangeLog : 100) || 100;
      // Merge with any remote entries first if file exists and is newer
      try {
        const fh = await withTimeout(S.dirHandle.getFileHandle(targetFile, { create: false }), IO_TIMEOUT_MS);
        const f = await withTimeout(fh.getFile(), IO_TIMEOUT_MS);
        const fMod = Number(f.lastModified || 0);
        if (fMod > S.logFileModified + 500) {
          const text = typeof ppReadRawFileText === 'function' ? await ppReadRawFileText(f) : await f.text();
          const parsed = JSON.parse(text);
          if (!parsed.writeId || parsed.writeId !== S.lastLogWriteId) {
            if (usePlain && parsed && parsed.format === PLAIN_LOG_FORMAT && Array.isArray(parsed.entries)) {
              S.logEntries = mergeLogListsById(S.logEntries, parsed.entries, maxLog);
            } else if (!usePlain) {
              const dec = await decryptAuditLogEnvelope(parsed);
              S.preservedFinanceCipher = dec.preservedFinanceCipher || S.preservedFinanceCipher;
              S.logEntries = mergeLogListsById(S.logEntries, dec.entries, maxLog);
            }
          }
        }
      } catch (_e) {}

      const merged = mergeLogListsById(S.logEntries, db.changeLog || [], maxLog);
      S.logEntries = merged;
      const writeId = `logw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const payload = usePlain
        ? {
            format: PLAIN_LOG_FORMAT,
            version: 1,
            updatedAt: new Date().toISOString(),
            updatedBy: getUserName(),
            writeId,
            entryCount: merged.length,
            entries: merged,
          }
        : await buildEncryptedAuditLogEnvelope(merged, { writeId });
      const wr = await writeJsonToFolder(S.dirHandle, targetFile, payload);
      S.lastLogWriteId = writeId;
      S.logFileModified = wr.lastModified;
      S.logDirty = false;
      S.lastError = '';
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return true;
    } catch (err) {
      S.lastError = err?.message || 'Audit log write failed';
      if (isConnError(err)) handleDisconnected(err);
      return false;
    } finally {
      S.isSavingLog = false;
      if (S.logDirty && S.dirHandle && !isSessionLocked()) {
        S.logDirty = false;
        scheduleAuditLogSave();
      }
    }
  }

  function scheduleAuditLogSave() {
    if (isSandboxMode() || isSessionLocked() || !S.dirHandle || (!getMainKey() && !isPlaintextWorkspaceAllowed())) return;
    S.logDirty = true;
    if (S.logSaveTimer) clearTimeout(S.logSaveTimer);
    S.logSaveTimer = setTimeout(() => {
      S.logSaveTimer = null;
      writeAuditLogToFolder().catch(() => {});
    }, SAVE_DEBOUNCE_MS);
  }

  function onChangeRecorded(entry) {
    if (!entry || isSessionLocked()) return;
    if (!isSandboxMode()) {
      const db = getDb();
      const maxLog = (typeof getRetentionSettings === 'function' ? getRetentionSettings(db).maxChangeLog : 100) || 100;
      S.logEntries = mergeLogListsById([entry], S.logEntries, maxLog);
      if (S.dirHandle && (getMainKey() || isPlaintextWorkspaceAllowed())) {
        scheduleAuditLogSave();
      }
    }
  }

  function getMergedChangeLog(db = getDb()) {
    const dbLogs = Array.isArray(db?.changeLog) ? db.changeLog : [];
    if (isSandboxMode() || S.logEntries.length === 0) return dbLogs;
    const maxLog = (typeof getRetentionSettings === 'function' ? getRetentionSettings(db).maxChangeLog : 100) || 100;
    return mergeLogListsById(S.logEntries, dbLogs, maxLog);
  }

  function isAuditLogFileActive() {
    return Boolean(!isSandboxMode() && S.dirHandle && (getMainKey() || isPlaintextWorkspaceAllowed()));
  }

  function getTrimmedCloneForMainDb(db) {
    if (!db || typeof db !== 'object' || !isAuditLogFileActive()) return db;
    // Keep encrypted audit log in pulseplan-audit-log.enc.json; strip full changeLog from main DB payload
    db.changeLog = [];
    return db;
  }

  /* ---------- Folder Link / Reconnect / Poll / Lock / Re-encrypt ---------- */
  function startPolling() {
    stopPolling();
    if (S.dirHandle && !isSessionLocked() && !isSandboxMode()) {
      S.pollTimer = setInterval(() => {
        syncAuditLogFromFolder({ silent: true }).catch(() => {});
      }, POLL_MS);
    }
  }
  function stopPolling() {
    if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
  }

  function handleDisconnected(err, opts = {}) {
    stopPolling();
    if (S.logSaveTimer) { clearTimeout(S.logSaveTimer); S.logSaveTimer = null; }
    const lost = S.dirHandle;
    S.dirHandle = null;
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') && lost) {
      S.rememberedDirHandle = lost;
    }
    if (!opts.silent) {
      toast('Snapshots & Audit Log folder disconnected — reconnect in Data & Sync.', 'warning');
    }
    if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
    if (typeof renderChangeLog === 'function' && typeof ui !== 'undefined' && ui.activeTab === 'health') renderChangeLog();
  }

  async function linkFolder() {
    if (isDemoMode()) { toast('Folder linking is disabled in Demo mode.', 'info'); return false; }
    if (isWhatIfMode()) { toast('Folder linking is disabled in What-If Sandbox.', 'info'); return false; }
    if (!supportsDirSync()) {
      toast('Shared folder sync requires a modern desktop browser (Chrome / Edge).', 'warning');
      return false;
    }
    if (!getMainKey() && !isPlaintextWorkspaceAllowed()) {
      toast('Enable workspace encryption first (Data & Sync -> Security & Access) before linking the Encrypted Snapshots & Audit Log folder.', 'warning');
      if (typeof openSyncEncryptionDialog === 'function') {
        openSyncEncryptionDialog('Set an Administrator encryption passphrase to encrypt separate Snapshot and Audit Log files.');
      }
      return false;
    }
    const t0 = Date.now();
    let handle = null;
    try {
      const startIn = (typeof window !== 'undefined' && typeof window.ppGetDefaultDatabaseFolderStartIn === 'function')
        ? window.ppGetDefaultDatabaseFolderStartIn()
        : null;
      const pickerOpts = { id: 'pulseplan-audit-folder', mode: 'readwrite' };
      if (startIn) pickerOpts.startIn = startIn;
      handle = await window.showDirectoryPicker(pickerOpts);
    } catch (err) {
      if (err && err.name === 'TypeError') {
        try {
          handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        } catch (err2) {
          if (err2 && err2.name === 'TypeError') {
            try {
              handle = await window.showDirectoryPicker();
            } catch (err3) {
              if (err3 && err3.name === 'AbortError') {
                if ((Date.now() - t0) < 200) {
                  toast('Folder picker was blocked by browser policy or file:// restrictions. Use desktop Chrome or Edge over https:// or localhost.', 'warning');
                }
                return false;
              }
              toast(`Could not link folder: ${err3?.message || 'Error'}`, 'error');
              return false;
            }
          } else if (err2 && err2.name === 'AbortError') {
            if ((Date.now() - t0) < 200) {
              toast('Folder picker was blocked by browser policy or file:// restrictions. Use desktop Chrome or Edge over https:// or localhost.', 'warning');
            }
            return false;
          } else {
            toast(`Could not link folder: ${err2?.message || 'Error'}`, 'error');
            return false;
          }
        }
      } else if (err && err.name === 'AbortError') {
        if ((Date.now() - t0) < 200) {
          toast('Folder picker was blocked by browser policy or file:// restrictions. Use desktop Chrome or Edge over https:// or localhost.', 'warning');
        }
        return false;
      } else {
        toast(`Could not link folder: ${err?.message || 'Error'}`, 'error');
        return false;
      }
    }
    if (!handle) return false;
    try {
      if (!(await ensureDirPermission(handle, true))) {
        toast('Folder permission was not granted.', 'warning');
        return false;
      }
      S.dirHandle = handle;
      S.rememberedDirHandle = handle;
      await saveRememberedDirHandle(handle);
      syncFolderMetaToMainDb(handle);
      await syncAuditLogFromFolder({ silent: true, skipInitialWrite: true });
      const wrote = S.dirHandle ? await writeAuditLogToFolder() : false;
      if (!S.dirHandle || !wrote) {
        toast(`Could not write to "${handle.name}": ${S.lastError || 'permission or I/O error'}`, 'error');
        if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
        return false;
      }
      startPolling();
      toast(`Linked Snapshots & Audit folder: ${handle.name}${getMainKey() ? ' (AES-256-GCM)' : ''}`, 'success');
      if (typeof window !== 'undefined' && typeof window.ppMaybeAdoptSiblingFoldersForDb === 'function') {
        await window.ppMaybeAdoptSiblingFoldersForDb(handle);
      }
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      if (typeof renderAll === 'function') renderAll();
      return true;
    } catch (err) {
      toast(`Could not link folder: ${err?.message || 'Error'}`, 'error');
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return false;
    }
  }

  async function adoptFolderHandle(dirHandle, opts = {}) {
    if (!dirHandle || isSandboxMode() || isSessionLocked()) return false;
    if (opts.onlyIfUnlinked !== false && S.dirHandle) return false;
    if (!getMainKey() && !isPlaintextWorkspaceAllowed()) {
      S.rememberedDirHandle = dirHandle;
      await saveRememberedDirHandle(dirHandle);
      return false;
    }
    S.dirHandle = dirHandle;
    S.rememberedDirHandle = dirHandle;
    await saveRememberedDirHandle(dirHandle);
    if (!getLiveDbRef()?.settings?.auditSnapshotsFolder?.folderName) {
      syncFolderMetaToMainDb(dirHandle);
    }
    await syncAuditLogFromFolder({ silent: true, skipInitialWrite: true });
    if (S.dirHandle) await writeAuditLogToFolder();
    startPolling();
    if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
    return Boolean(S.dirHandle);
  }

  async function reconnectFolder() {
    if (!supportsDirSync()) return false;
    if (!S.rememberedDirHandle) S.rememberedDirHandle = await loadRememberedDirHandle();
    if (!S.rememberedDirHandle) return linkFolder();
    try {
      const ok = await ensureDirPermission(S.rememberedDirHandle, true);
      if (!ok) {
        return linkFolder();
      }
      S.dirHandle = S.rememberedDirHandle;
      syncFolderMetaToMainDb(S.dirHandle);
      await syncAuditLogFromFolder({ silent: false });
      startPolling();
      toast(`Reconnected folder: ${S.dirHandle.name}`, 'success');
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return true;
    } catch (_e) {
      return linkFolder();
    }
  }

  async function tryAutoReconnectFolder(opts = {}) {
    if (isSandboxMode() || isSessionLocked() || !supportsDirSync()) return false;
    if (!S.dirHandle) {
      if (!S.rememberedDirHandle) S.rememberedDirHandle = await loadRememberedDirHandle();
      if (S.rememberedDirHandle && await ensureDirPermission(S.rememberedDirHandle, Boolean(opts && opts.allowPrompt))) {
        S.dirHandle = S.rememberedDirHandle;
      }
    }
    if (S.dirHandle) {
      await syncAuditLogFromFolder({ silent: true });
      startPolling();
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
      return true;
    }
    if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
    return false;
  }

  async function flushBeforeLock() {
    if (isSandboxMode()) return;
    if (S.logSaveTimer) {
      clearTimeout(S.logSaveTimer);
      S.logSaveTimer = null;
      if (S.dirHandle && getMainKey()) {
        await writeAuditLogToFolder().catch(() => {});
      }
    } else if (S.logDirty && S.dirHandle && getMainKey()) {
      await writeAuditLogToFolder().catch(() => {});
    }
  }

  function clearMemoryAndStopSync() {
    stopPolling();
    if (S.logSaveTimer) { clearTimeout(S.logSaveTimer); S.logSaveTimer = null; }
    S.dirHandle = null;
    S.snapMemoryCache.clear();
    S.snapEnvelopeCache.clear();
    S.logEntries = [];
    S.preservedFinanceCipher = null;
    S.logFileModified = 0;
    S.lastLogWriteId = '';
    S.logDirty = false;
    S.lastError = '';
  }

  async function reencryptAllFilesInFolder(oldMainKey, newMainKey, oldFinKey = '', newFinKey = '') {
    const dbMeta = getLiveDbRef()?.settings?.auditSnapshotsFolder || {};
    if (!oldMainKey || !newMainKey) {
      return { attempted: false, rotatedCount: 0, failedFiles: [], needsAttention: Boolean(dbMeta.enabled) };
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
      return { attempted: false, rotatedCount: 0, failedFiles: [], needsAttention: Boolean(dbMeta.enabled) };
    }
    const wasPolling = Boolean(S.pollTimer);
    stopPolling();
    let rotatedCount = 0;
    const failedFiles = [];
    try {
      for await (const entry of dir.values()) {
        if (!entry || entry.kind !== 'file' || !/\.json$/i.test(entry.name)) continue;
        try {
          const file = await withTimeout(entry.getFile(), IO_TIMEOUT_MS);
          const raw = typeof ppReadRawFileText === 'function' ? await ppReadRawFileText(file) : await file.text();
          let parsed = null;
          try { parsed = JSON.parse(raw); } catch (_e) { continue; }
          if (!parsed || (parsed.format !== SNAP_FORMAT && parsed.format !== LOG_FORMAT)) continue;

          const mainPlain = await decryptLayer(parsed.mainCipher, oldMainKey);
          const newMainCipher = await encryptLayer(mainPlain, newMainKey);
          let newFinanceCipher = parsed.financeCipher || null;
          let newSplitFin = Boolean(parsed.splitFinanceKey);
          if (parsed.financeCipher) {
            const decFinKey = oldFinKey || (!parsed.splitFinanceKey ? oldMainKey : '');
            const encFinKey = newFinKey || (!parsed.splitFinanceKey ? newMainKey : '');
            if (decFinKey && encFinKey) {
              const finPlain = await decryptLayer(parsed.financeCipher, decFinKey);
              newFinanceCipher = await encryptLayer(finPlain, encFinKey);
              newSplitFin = encFinKey !== newMainKey;
            }
          }
          const outEnv = {
            ...parsed,
            splitFinanceKey: newSplitFin,
            mainCipher: newMainCipher,
            ...(newFinanceCipher ? { financeCipher: newFinanceCipher } : {}),
          };
          await writeJsonToFolder(dir, entry.name, outEnv);
          rotatedCount++;
        } catch (_err) {
          failedFiles.push(entry.name);
        }
      }
    } finally {
      if (wasPolling && S.dirHandle) startPolling();
    }
    return { attempted: true, rotatedCount, failedFiles, needsAttention: failedFiles.length > 0 };
  }

  /* ---------- Snapshot Save / Load / Restore Workflows ---------- */
  async function saveSnapshotAsEncryptedFile({ name, notes = '', pinned = false } = {}) {
    if (isSessionLocked()) return { ok: false, reason: 'locked' };
    const db = getDb();
    const mainKey = getMainKey();
    const allowPlain = !isSandboxMode() && !mainKey && isPlaintextWorkspaceAllowed() && Boolean(S.dirHandle);
    if (!isSandboxMode() && !mainKey && !allowPlain) {
      toast('Enable workspace encryption first (Data & Sync -> Security & Access) to save encrypted snapshot files.', 'warning');
      if (typeof openSyncEncryptionDialog === 'function') {
        openSyncEncryptionDialog('Snapshots must be encrypted with AES-256-GCM. Set or unlock your workspace passphrase first.');
      }
      return { ok: false, reason: 'no-key' };
    }

    if (allowPlain) {
      const snapId = typeof uid === 'function' ? uid('snap') : `snap_${Date.now().toString(36)}`;
      const createdAt = new Date().toISOString();
      const dbClone = JSON.parse(JSON.stringify(db || {}));
      dbClone.snapshots = [];
      const pbsDocs = collectPbsDocsMap(db);
      const ganttDocs = collectGanttDocsMap(db);
      const fname = makeSnapFilename(snapId, createdAt).replace(/\.enc\.json$/, '.json');
      const summary = {
        departments: (dbClone.departments || []).length,
        projects: (dbClone.projects || []).length,
        pbsTrees: Object.keys(pbsDocs).length,
        ganttSchedules: Object.keys(ganttDocs).length,
      };
      const env = {
        format: PLAIN_SNAP_FORMAT,
        version: 1,
        id: snapId,
        name,
        notes,
        pinned: Boolean(pinned),
        createdAt,
        createdBy: getUserName(),
        hasFinanceLayer: false,
        summary,
        db: dbClone,
        pbsDocs,
        ganttDocs,
      };
      const jsonText = JSON.stringify(env, null, 2);
      await writeJsonToFolder(S.dirHandle, fname, env);
      const manifest = {
        id: snapId, name, notes, pinned: Boolean(pinned), createdAt, createdBy: env.createdBy,
        externalFile: true, fileName: fname, sizeBytes: jsonText.length, hasFinanceLayer: false, summary,
      };
      S.snapMemoryCache.set(snapId, { manifest, db: dbClone, pbsDocs, ganttDocs, financials: null, hasFinanceDecrypted: true });
      db.snapshots.unshift(manifest);
      if (typeof recordDumpEvent === 'function') {
        recordDumpEvent('JSON', fname, jsonText.length, `Snapshot (${summary.projects} projs, ${summary.pbsTrees} PBS, ${summary.ganttSchedules} Gantt)`);
      }
      return { ok: true, id: snapId, manifest, fileName: fname, savedToFolder: true };
    }

    // In Demo / What-If / headless tests without key, store full snapshot payload in session memory
    if (!mainKey) {
      const snapId = typeof uid === 'function' ? uid('snap') : `snap_${Date.now().toString(36)}`;
      const dbClone = JSON.parse(JSON.stringify(db || {}));
      dbClone.snapshots = [];
      const pbsDocs = collectPbsDocsMap(db);
      const ganttDocs = collectGanttDocsMap(db);
      const createdAt = new Date().toISOString();
      const manifest = {
        id: snapId, name, notes, pinned: Boolean(pinned), createdAt, createdBy: getUserName(),
        externalFile: false,
        hasFinanceLayer: false,
        summary: {
          departments: (dbClone.departments || []).length,
          projects: (dbClone.projects || []).length,
          pbsTrees: Object.keys(pbsDocs).length,
          ganttSchedules: Object.keys(ganttDocs).length,
        },
        data: {
          allocations: dbClone.allocations || {},
          capacityOverrides: dbClone.capacityOverrides || {},
          comments: dbClone.comments || {},
          milestones: dbClone.milestones || [],
          allocationTasks: dbClone.allocationTasks || [],
        },
      };
      S.snapMemoryCache.set(snapId, { manifest, db: dbClone, pbsDocs, ganttDocs, financials: null, hasFinanceDecrypted: false });
      db.snapshots.unshift(manifest);
      return { ok: true, id: snapId, manifest, mode: 'memory' };
    }

    const snapId = typeof uid === 'function' ? uid('snap') : `snap_${Date.now().toString(36)}`;
    const createdAt = new Date().toISOString();
    const env = await buildEncryptedSnapshotEnvelope(db, { id: snapId, name, notes, pinned, createdAt, createdBy: getUserName() });
    const fname = makeSnapFilename(snapId, createdAt);
    const jsonText = JSON.stringify(env, null, 2);

    let savedToFolder = false;
    if (S.dirHandle && !isSandboxMode()) {
      try {
        await writeJsonToFolder(S.dirHandle, fname, env);
        savedToFolder = true;
      } catch (err) {
        toast(`Could not write snapshot to linked folder (${err?.message || 'error'}); downloading encrypted file instead.`, 'warning');
      }
    }
    if (!savedToFolder) {
      if (typeof shareOrDownloadFile === 'function') {
        const outcome = await shareOrDownloadFile(new Blob([jsonText], { type: 'application/json' }), fname, 'application/json', `PulsePlan Encrypted Snapshot — ${name}`, { mode: 'download' });
        if (outcome === 'cancelled') return { ok: false, reason: 'cancelled' };
      }
    }

    const decrypted = await decryptSnapshotEnvelope(env);
    S.snapEnvelopeCache.set(snapId, env);
    S.snapMemoryCache.set(snapId, decrypted);

    const manifest = {
      id: snapId,
      name,
      notes,
      pinned: Boolean(pinned),
      createdAt,
      createdBy: env.createdBy,
      externalFile: true,
      fileName: fname,
      sizeBytes: jsonText.length,
      hasFinanceLayer: env.hasFinanceLayer,
      summary: env.summary,
    };
    db.snapshots.unshift(manifest);
    if (typeof recordDumpEvent === 'function') {
      recordDumpEvent('JSON', fname, jsonText.length, `Encrypted Snapshot v2 (${env.summary.projects} projs, ${env.summary.pbsTrees} PBS, ${env.summary.ganttSchedules} Gantt)`);
    }
    return { ok: true, id: snapId, manifest, fileName: fname, savedToFolder };
  }

  async function loadExternalSnapshotPayload(snapId) {
    if (!snapId || snapId === '__CURRENT__') return null;
    if (S.snapMemoryCache.has(snapId)) return S.snapMemoryCache.get(snapId);
    const mainKey = getMainKey();
    const allowPlain = !mainKey && isPlaintextWorkspaceAllowed();
    if (!mainKey && !allowPlain) return null;

    if (mainKey && S.snapEnvelopeCache.has(snapId)) {
      const dec = await decryptSnapshotEnvelope(S.snapEnvelopeCache.get(snapId));
      S.snapMemoryCache.set(snapId, dec);
      return dec;
    }

    const db = getDb();
    const manifest = (db.snapshots || []).find(s => s && s.id === snapId);
    if (manifest && manifest.fileName && S.dirHandle) {
      try {
        const res = await readJsonFromFolder(S.dirHandle, manifest.fileName);
        if (mainKey && res.parsed && res.parsed.format === SNAP_FORMAT) {
          S.snapEnvelopeCache.set(snapId, res.parsed);
          const dec = await decryptSnapshotEnvelope(res.parsed);
          S.snapMemoryCache.set(snapId, dec);
          return dec;
        }
        if (allowPlain && res.parsed && res.parsed.format === PLAIN_SNAP_FORMAT) {
          const dec = {
            manifest: { ...manifest, externalFile: true },
            db: res.parsed.db || {},
            pbsDocs: res.parsed.pbsDocs || {},
            ganttDocs: res.parsed.ganttDocs || {},
            financials: null,
            hasFinanceDecrypted: true,
          };
          S.snapMemoryCache.set(snapId, dec);
          return dec;
        }
      } catch (_e) {}
    }
    return null;
  }

  async function pickSnapshotFileFromDisk() {
    if (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
      try {
        const [fh] = await window.showOpenFilePicker({
          multiple: false,
          types: [{ description: 'PulsePlan Encrypted Snapshot', accept: { 'application/json': ['.json'] } }],
        });
        if (!fh) return null;
        const f = await fh.getFile();
        const text = typeof ppReadRawFileText === 'function' ? await ppReadRawFileText(f) : await f.text();
        return { text, name: f.name };
      } catch (err) {
        if (err && err.name === 'AbortError') return null;
      }
    }
    return await new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json';
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return resolve(null);
        resolve({ text: await f.text(), name: f.name });
      };
      inp.click();
    });
  }

  async function applyRestoredSnapshotPayload(decrypted, opts = {}) {
    if (!isAdmin()) {
      toast('Only Administrators can restore snapshots.', 'warning');
      return { ok: false, reason: 'forbidden' };
    }
    if (!decrypted || !decrypted.db) {
      toast('Snapshot backup data could not be decrypted.', 'error');
      return { ok: false, reason: 'invalid' };
    }

    const db = getDb();
    const label = decrypted.manifest?.name || 'Snapshot';
    if (typeof pushUndoState === 'function') pushUndoState(`Restore full snapshot "${label}"`);

    const srcRaw = JSON.parse(JSON.stringify(decrypted.db));
    const normalized = (typeof normalizeAndMigrateDB === 'function')
      ? normalizeAndMigrateDB(srcRaw)
      : srcRaw;
    if (!normalized) {
      toast('Snapshot payload failed validation.', 'error');
      return { ok: false, reason: 'validation-failed' };
    }

    // Preserve current active accessControl (to avoid self-lockout), snapshots manifest list, and folder-link settings
    const preservedAuth = db.accessControl ? JSON.parse(JSON.stringify(db.accessControl)) : null;
    const preservedSnapshots = Array.isArray(db.snapshots) ? db.snapshots : [];
    const preservedLinks = {
      financeVault: db.settings?.financeVault ? { ...db.settings.financeVault } : undefined,
      pbsFolder: db.settings?.pbsFolder ? { ...db.settings.pbsFolder } : undefined,
      ganttFolder: db.settings?.ganttFolder ? { ...db.settings.ganttFolder } : undefined,
      auditSnapshotsFolder: db.settings?.auditSnapshotsFolder ? { ...db.settings.auditSnapshotsFolder } : undefined,
    };

    db.settings = {
      ...normalized.settings,
      ...(preservedLinks.financeVault ? { financeVault: preservedLinks.financeVault } : {}),
      ...(preservedLinks.pbsFolder ? { pbsFolder: preservedLinks.pbsFolder } : {}),
      ...(preservedLinks.ganttFolder ? { ganttFolder: preservedLinks.ganttFolder } : {}),
      ...(preservedLinks.auditSnapshotsFolder ? { auditSnapshotsFolder: preservedLinks.auditSnapshotsFolder } : {}),
    };
    db.departments = normalized.departments || [];
    db.projects = normalized.projects || [];
    db.allocations = normalized.allocations || {};
    db.capacityOverrides = normalized.capacityOverrides || {};
    db.comments = normalized.comments || {};
    db.milestones = normalized.milestones || [];
    db.allocationTasks = normalized.allocationTasks || [];
    db.peopleDirectory = normalized.peopleDirectory || [];
    db.dumpHistory = normalized.dumpHistory || [];
    db.snapshots = preservedSnapshots;

    if (canAccessFinance()) {
      if (decrypted.hasFinanceDecrypted || !decrypted.manifest?.hasFinanceLayer) {
        db.externalCosts = normalized.externalCosts || [];
      }
    }
    if (preservedAuth && !opts.restoreAccessControl) {
      db.accessControl = preservedAuth;
    } else if (normalized.accessControl) {
      db.accessControl = normalized.accessControl;
    }

    // Restore PBS documents
    const pbsDocs = decrypted.pbsDocs || {};
    const P = globalThis.__ppPbsV2;
    let pbsRestored = 0;
    if (P && P.core) {
      const pCache = typeof P.core.getCache === 'function' ? P.core.getCache() : (P.core.state?.cache || {});
      Object.keys(pCache).forEach(k => delete pCache[k]);
      Object.keys(pbsDocs).forEach(pid => {
        pCache[pid] = JSON.parse(JSON.stringify(pbsDocs[pid]));
        pbsRestored++;
      });
      if (typeof P.data?.saveCache === 'function' && !isSandboxMode()) {
        P.data.saveCache(pCache);
      }
      if (P.core.state?.activeProjectId) {
        P.core.state.activeDoc = pCache[P.core.state.activeProjectId] || null;
      }
      if (P.core.state?.dirHandle && !isSandboxMode() && typeof P.core.writeToFolder === 'function') {
        for (const pid of Object.keys(pCache)) {
          try {
            P.core.state.activeProjectId = pid;
            P.core.state.activeDoc = pCache[pid];
            await P.core.writeToFolder(true);
          } catch (_e) {}
        }
        P.core.state.activeProjectId = '';
        P.core.state.activeDoc = null;
      }
    }

    // Restore Gantt documents
    const ganttDocs = decrypted.ganttDocs || {};
    const GMod = globalThis.__ppGantt;
    let ganttRestored = 0;
    if (GMod && GMod.core) {
      const gCache = typeof GMod.core.getCache === 'function' ? GMod.core.getCache() : (GMod.core.state?.cache || {});
      Object.keys(gCache).forEach(k => delete gCache[k]);
      Object.keys(ganttDocs).forEach(pid => {
        gCache[pid] = JSON.parse(JSON.stringify(ganttDocs[pid]));
        ganttRestored++;
      });
      if (typeof GMod.core.persistCache === 'function') {
        GMod.core.persistCache();
      }
      if (GMod.core.state?.activeProjectId) {
        GMod.core.state.activeDoc = gCache[GMod.core.state.activeProjectId] || null;
      }
      if (GMod.core.state?.dirHandle && !isSandboxMode() && typeof GMod.core.writeToFolder === 'function') {
        for (const pid of Object.keys(gCache)) {
          try {
            GMod.core.state.activeProjectId = pid;
            GMod.core.state.activeDoc = gCache[pid];
            await GMod.core.writeToFolder(true);
          } catch (_e) {}
        }
        GMod.core.state.activeProjectId = '';
        GMod.core.state.activeDoc = null;
      }
    }

    if (typeof recordChange === 'function') {
      recordChange('Snapshot', `Restored full database backup from snapshot "${label}"`, {
        entity: label,
        details: [
          { field: 'Departments', before: 'Replaced', after: String(db.departments.length) },
          { field: 'Projects', before: 'Replaced', after: String(db.projects.length) },
          { field: 'PBS Trees', before: 'Replaced', after: String(pbsRestored) },
          { field: 'Gantt Schedules', before: 'Replaced', after: String(ganttRestored) },
        ],
      });
    }
    if (typeof window !== 'undefined' && typeof window.ppOnMainDbSavedForFinance === 'function' && db.settings?.financeVault?.enabled) {
      try { window.ppOnMainDbSavedForFinance(db); } catch (_e) {}
    }
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
    toast(`Restored full backup "${label}" (${db.projects.length} projects, ${pbsRestored} PBS, ${ganttRestored} Gantt).`, 'success', { undoable: true });
    return { ok: true, pbsRestored, ganttRestored };
  }

  async function restoreFullSnapshotById(snapId) {
    if (!isAdmin()) {
      toast('Only Administrators can restore snapshots.', 'warning');
      return false;
    }
    const db = getDb();
    const snap = (db.snapshots || []).find(s => s && s.id === snapId);
    if (!snap) return false;

    let decrypted = await loadExternalSnapshotPayload(snapId);
    if (!decrypted) {
      // Prompt user to select the encrypted snapshot file from disk
      const picked = await pickSnapshotFileFromDisk();
      if (!picked) return false;
      try {
        const env = JSON.parse(picked.text);
        decrypted = await decryptSnapshotEnvelope(env);
        S.snapEnvelopeCache.set(snapId, env);
        S.snapMemoryCache.set(snapId, decrypted);
      } catch (err) {
        toast(`Could not decrypt "${picked.name}": ${err?.message || 'Error'}`, 'error');
        return false;
      }
    }

    const sInfo = decrypted.manifest?.summary || snap.summary || {};
    const msg = `Restore full workspace backup from "${snap.name}"? This replaces Departments (${sInfo.departments ?? decrypted.db.departments?.length ?? 0}), Projects (${sInfo.projects ?? decrypted.db.projects?.length ?? 0}), Allocations, Capacities, Milestones, People Directory, Settings, PBS trees (${sInfo.pbsTrees ?? Object.keys(decrypted.pbsDocs || {}).length}), and Gantt schedules (${sInfo.ganttSchedules ?? Object.keys(decrypted.ganttDocs || {}).length}).`;
    const runRestore = () => applyRestoredSnapshotPayload(decrypted);
    if (typeof openConfirmModal === 'function') {
      openConfirmModal('Restore Full Snapshot Backup (Admin)', msg, 'Restore Full Backup', runRestore, { tone: 'primary' });
      return true;
    }
    return await runRestore();
  }

  async function restoreFromSnapshotFile() {
    if (!isAdmin()) {
      toast('Only Administrators can restore snapshots.', 'warning');
      return false;
    }
    if (!getMainKey()) {
      toast('Unlock workspace encryption passphrase first to decrypt snapshot files.', 'warning');
      return false;
    }
    const picked = await pickSnapshotFileFromDisk();
    if (!picked) return false;
    let decrypted;
    try {
      const env = JSON.parse(picked.text);
      decrypted = await decryptSnapshotEnvelope(env);
    } catch (err) {
      toast(`Could not decrypt "${picked.name}": ${err?.message || 'Invalid snapshot file'}`, 'error');
      return false;
    }
    const label = decrypted.manifest?.name || picked.name;
    const sInfo = decrypted.manifest?.summary || {};
    const msg = `Restore full workspace backup from "${label}" (${picked.name})? Includes ${sInfo.projects ?? 0} projects, ${sInfo.pbsTrees ?? 0} PBS trees, and ${sInfo.ganttSchedules ?? 0} Gantt schedules.`;
    if (typeof openConfirmModal === 'function') {
      openConfirmModal('Restore Encrypted Snapshot File (Admin)', msg, 'Restore Full Backup', () => applyRestoredSnapshotPayload(decrypted), { tone: 'primary' });
      return true;
    }
    return await applyRestoredSnapshotPayload(decrypted);
  }

  function getFolderSyncSummary() {
    const dbMeta = getLiveDbRef()?.settings?.auditSnapshotsFolder || null;
    return {
      supported: supportsDirSync(),
      connected: Boolean(S.dirHandle),
      folderName: S.dirHandle ? String(S.dirHandle.name || '') : '',
      rememberedName: (!S.dirHandle && S.rememberedDirHandle) ? String(S.rememberedDirHandle.name || '') : '',
      dbFolderName: (dbMeta && dbMeta.enabled && dbMeta.folderName) ? String(dbMeta.folderName) : '',
      lastError: S.lastError,
      logCount: S.logEntries.length,
    };
  }

  function getCachedSnapshotPayload(snapId) {
    return S.snapMemoryCache.get(snapId) || null;
  }

  /* ---------- Public API & Lifecycle Hooks ---------- */
  const publicApi = {
    state: S,
    SNAP_FORMAT,
    LOG_FORMAT,
    AUDIT_LOG_FILENAME,
    isAuditLogFileActive,
    getFolderSyncSummary,
    getCachedSnapshotPayload,
    loadExternalSnapshotPayload,
    saveSnapshotAsEncryptedFile,
    restoreFullSnapshotById,
    restoreFromSnapshotFile,
    onChangeRecorded,
    getMergedChangeLog,
    getTrimmedCloneForMainDb,
    linkFolder,
    reconnectFolder,
    adoptFolderHandle,
    tryAutoReconnectFolder,
    syncAuditLogFromFolder,
    writeAuditLogToFolder,
    flushBeforeLock,
    clearMemoryAndStopSync,
    reencryptAllFilesInFolder,
  };

  if (typeof window !== 'undefined') {
    window.ppAuditLogSidecar = publicApi;
    window.ppFlushAuditSnapshotsBeforeLock = () => flushBeforeLock();
    window.ppClearAuditSnapshotsMemoryAndStopSync = () => clearMemoryAndStopSync();
    window.ppTryAutoReconnectAuditSnapshotsFolder = (opts) => tryAutoReconnectFolder(opts);
    window.ppReencryptAllAuditSnapshotFilesInFolder = (oldM, newM, oldF, newF) => reencryptAllFilesInFolder(oldM, newM, oldF, newF);
    window.ppRestoreSnapshotFromFile = () => restoreFromSnapshotFile();
    window.ppLinkAuditSnapshotsFolder = () => linkFolder();
    window.ppAdoptAuditSnapshotsFolderHandle = (dirHandle, opts) => adoptFolderHandle(dirHandle, opts);
    window.ppHandleAuditSyncBtnClick = async () => {
      if (!S.dirHandle && S.rememberedDirHandle) await reconnectFolder();
      else await linkFolder();
      if (typeof ppRefreshSyncHubUI === 'function') ppRefreshSyncHubUI();
    };
  }
  if (typeof ppRefreshSyncHubUI === 'function') {
    try { ppRefreshSyncHubUI(); } catch (_e) {}
  }

  globalThis.__ppEncryptedSnapshotsAuditApi = {
    buildEncryptedSnapshotEnvelope,
    decryptSnapshotEnvelope,
    buildEncryptedAuditLogEnvelope,
    decryptAuditLogEnvelope,
    applyRestoredSnapshotPayload,
    splitAuditLogEntries,
    mergeSplitAuditLog,
    state: S,
  };
})();

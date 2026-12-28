/* Gantt Module 2/7: Data layer (schema normalization, browser cache, AES-256-GCM sidecar codec,
 * task-level conflict diff & merge, and bidirectional db.milestones synchronization).
 * Zero DOM dependencies — registers functions on globalThis.__ppGantt.data. */
(function ppGanttDataModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const GANTT_SCHEMA = 'pulseplan-gantt-v1';
  const CACHE_KEY = 'pulseplan_gantt_cache_v1';
  const CONSTRAINT_TYPES = ['ASAP', 'SNET', 'MSO'];
  const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function makeId(prefix) {
    return `${prefix || 'gt'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function sanitizeFilenamePart(raw) {
    const clean = String(raw || 'project').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return (clean || 'project').slice(0, 40);
  }

  function getGanttFilename(project, fallbackId) {
    return `gantt_${sanitizeFilenamePart(project ? (project.code || project.id) : fallbackId)}.json`;
  }

  function todayIso() {
    if (G.cpm && typeof G.cpm.getTodayIsoUtc === 'function') return G.cpm.getTodayIsoUtc();
    return new Date().toISOString().slice(0, 10);
  }

  function normalizePredecessors(rawPreds) {
    if (!Array.isArray(rawPreds)) return [];
    const out = [];
    const seen = new Set();
    rawPreds.forEach(p => {
      if (!p || !p.taskId) return;
      const taskId = String(p.taskId).trim();
      if (!taskId) return;
      const rawType = String(p.type || 'FS').toUpperCase();
      const type = LINK_TYPES.includes(rawType) ? rawType : 'FS';
      const lagDays = Math.trunc(Number(p.lagDays) || 0);
      const key = `${taskId}::${type}::${lagDays}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ taskId, type, lagDays });
    });
    return out;
  }

  function createEmptyGantt(project, userName, fallbackProjectId) {
    return {
      schema: GANTT_SCHEMA,
      projectId: project ? project.id : (fallbackProjectId || ''),
      projectCode: project ? (project.code || '') : '',
      projectName: project ? (project.name || 'Project') : 'Project',
      projectStart: todayIso(),
      baselineSavedAt: '',
      calendar: {
        workDays: [1, 2, 3, 4, 5],
        holidays: [],
        includeCompanyShutdowns: true,
      },
      meta: {
        revision: 1,
        lastModifiedAt: new Date().toISOString(),
        lastModifiedBy: userName || 'Project Mgr',
        lastWriteId: '',
      },
      tasks: [],
    };
  }

  function normalizeGanttDoc(raw, project, userName) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.schema !== GANTT_SCHEMA && !Array.isArray(raw.tasks)) return null;
    const base = createEmptyGantt(project, userName);
    const meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
    const rawCal = raw.calendar && typeof raw.calendar === 'object' ? raw.calendar : {};
    const workDays = Array.isArray(rawCal.workDays)
      ? [...new Set(rawCal.workDays.map(n => Number(n)).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
      : [1, 2, 3, 4, 5];
    const holidays = Array.isArray(rawCal.holidays)
      ? [...new Set(rawCal.holidays.map(h => String(h || '').trim()).filter(h => ISO_DATE_RE.test(h)))].sort()
      : [];

    const tasks = Array.isArray(raw.tasks) ? raw.tasks.filter(Boolean).map(t => {
      const isMilestone = Boolean(t.isMilestone);
      const durRaw = Number(t.durationDays);
      const durationDays = isMilestone
        ? (Number.isFinite(durRaw) && durRaw >= 0 ? Math.round(durRaw) : 0)
        : (Number.isFinite(durRaw) && durRaw >= 1 ? Math.round(durRaw) : 1);
      const pctRaw = Number(t.percentComplete);
      const percentComplete = Number.isFinite(pctRaw) ? Math.max(0, Math.min(100, Math.round(pctRaw))) : 0;
      const cType = CONSTRAINT_TYPES.includes(String(t.constraintType || '').toUpperCase())
        ? String(t.constraintType).toUpperCase()
        : 'ASAP';
      const cDate = ISO_DATE_RE.test(String(t.constraintDate || '').trim()) ? String(t.constraintDate).trim() : '';
      const start = ISO_DATE_RE.test(String(t.start || '').trim()) ? String(t.start).trim() : '';
      const finish = ISO_DATE_RE.test(String(t.finish || '').trim()) ? String(t.finish).trim() : '';
      const baselineStart = ISO_DATE_RE.test(String(t.baselineStart || '').trim()) ? String(t.baselineStart).trim() : '';
      const baselineFinish = ISO_DATE_RE.test(String(t.baselineFinish || '').trim()) ? String(t.baselineFinish).trim() : '';
      const rawWbs = t.wbs !== undefined && t.wbs !== null ? String(t.wbs).trim().slice(0, 40) : '';

      const rec = {
        id: String(t.id || makeId('gt')),
        parentId: t.parentId ? String(t.parentId) : null,
        name: String(t.name || 'Untitled Task').trim().slice(0, 180) || 'Untitled Task',
        deptId: String(t.deptId || '').trim(),
        durationDays,
        start,
        finish,
        baselineStart,
        baselineFinish,
        percentComplete,
        isMilestone,
        predecessors: normalizePredecessors(t.predecessors),
        constraintType: cType,
        constraintDate: cDate,
        notes: String(t.notes || '').trim().slice(0, 1000),
        collapsed: Boolean(t.collapsed),
        milestoneId: String(t.milestoneId || '').trim(),
        syncToRoadmap: t.syncToRoadmap !== undefined ? Boolean(t.syncToRoadmap) : true,
        externalUid: String(t.externalUid || '').trim().slice(0, 120),
        externalSource: String(t.externalSource || '').trim().slice(0, 40),
      };
      if (rawWbs !== '') rec.wbs = rawWbs;
      if (typeof t.manualCritical === 'boolean') rec.manualCritical = t.manualCritical;
      if (t.lastSyncedDate && ISO_DATE_RE.test(String(t.lastSyncedDate).trim())) {
        rec.lastSyncedDate = String(t.lastSyncedDate).trim();
      }
      if (t.lastSyncedTitle) rec.lastSyncedTitle = String(t.lastSyncedTitle).trim();
      if (t.lastSyncedStatus) rec.lastSyncedStatus = String(t.lastSyncedStatus).trim();
      return rec;
    }) : [];

    // Repair orphan parents, self-parenting, parent cycles, and invalid predecessors
    const validIds = new Set(tasks.map(t => t.id));
    const byId = new Map(tasks.map(t => [t.id, t]));
    tasks.forEach(t => {
      if (t.parentId && (!validIds.has(t.parentId) || t.parentId === t.id)) t.parentId = null;
      t.predecessors = t.predecessors.filter(p => validIds.has(p.taskId) && p.taskId !== t.id);
    });
    tasks.forEach(t => {
      const seen = new Set([t.id]);
      let cur = t;
      while (cur && cur.parentId) {
        if (seen.has(cur.parentId)) {
          cur.parentId = null;
          break;
        }
        seen.add(cur.parentId);
        cur = byId.get(cur.parentId);
      }
    });

    const pStart = ISO_DATE_RE.test(String(raw.projectStart || '').trim())
      ? String(raw.projectStart).trim()
      : base.projectStart;

    const docOut = {
      schema: GANTT_SCHEMA,
      projectId: project ? project.id : String(raw.projectId || base.projectId),
      projectCode: project ? (project.code || '') : String(raw.projectCode || ''),
      projectName: project ? (project.name || '') : String(raw.projectName || 'Project'),
      projectStart: pStart,
      baselineSavedAt: String(raw.baselineSavedAt || '').trim(),
      calendar: {
        workDays: workDays.length ? workDays : [1, 2, 3, 4, 5],
        holidays,
        includeCompanyShutdowns: rawCal.includeCompanyShutdowns !== undefined ? Boolean(rawCal.includeCompanyShutdowns) : true,
      },
      meta: {
        revision: Number(meta.revision) || 1,
        lastModifiedAt: meta.lastModifiedAt || new Date().toISOString(),
        lastModifiedBy: meta.lastModifiedBy || userName || 'Project Mgr',
        lastWriteId: String(meta.lastWriteId || ''),
      },
      tasks,
    };
    if (raw.xmlLink && typeof raw.xmlLink === 'object' && raw.xmlLink.enabled) {
      docOut.xmlLink = {
        enabled: true,
        fileName: String(raw.xmlLink.fileName || '').trim().slice(0, 180),
        lastModified: Number(raw.xmlLink.lastModified) || 0,
        lastSyncedAt: String(raw.xmlLink.lastSyncedAt || '').trim().slice(0, 40),
        syncRoadmap: raw.xmlLink.syncRoadmap !== false,
      };
    }
    return docOut;
  }

  /* ---------- Browser Cache (all projects' Gantt docs) ---------- */
  function shouldSuppressGanttStorage() {
    if (typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage()) return true;
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return true;
    return false;
  }

  function loadCache() {
    if (shouldSuppressGanttStorage()) return {};
    try {
      const raw = typeof safeGetStorage === 'function' ? safeGetStorage(CACHE_KEY) : localStorage.getItem(CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function saveCache(cache) {
    try {
      if (shouldSuppressGanttStorage()) {
        if (typeof safeRemoveStorage === 'function') safeRemoveStorage(CACHE_KEY);
        else if (typeof localStorage !== 'undefined') localStorage.removeItem(CACHE_KEY);
        return;
      }
      const raw = JSON.stringify(cache || {});
      if (typeof safeSetStorage === 'function') safeSetStorage(CACHE_KEY, raw);
      else localStorage.setItem(CACHE_KEY, raw);
    } catch (_e) {}
  }

  /* ---------- AES-256-GCM Codec (mirrors PBS v2) ---------- */
  function defaultEnv() {
    return {
      getPassphrase: () => (typeof ppSyncPassphrase === 'string' && ppSyncPassphrase) ? ppSyncPassphrase : '',
      setPassphrase: (p) => { if (typeof ppSyncPassphrase !== 'undefined') ppSyncPassphrase = p; },
      encrypt: (doc, pass) => (typeof encryptPulsePlanData === 'function' ? encryptPulsePlanData(doc, pass) : null),
      decrypt: (env, pass) => (typeof decryptPulsePlanData === 'function' ? decryptPulsePlanData(env, pass) : null),
      promptPassphrase: () => (typeof promptForDecryptionPassphrase === 'function' ? promptForDecryptionPassphrase() : ''),
      format: (typeof PP_ENC_FORMAT === 'string' && PP_ENC_FORMAT) ? PP_ENC_FORMAT : 'pulseplan-encrypted-v1',
      touch: () => {
        if (typeof resetPassphraseAutoLock === 'function') resetPassphraseAutoLock();
        if (typeof updateSyncEncryptionBadges === 'function') updateSyncEncryptionBadges();
      },
    };
  }

  async function encodeGanttForDisk(doc, requireEncryption, env) {
    const e = env || defaultEnv();
    const pass = e.getPassphrase();
    if (pass && e.encrypt) {
      const envelope = await e.encrypt(doc, pass);
      if (envelope) {
        const outEnv = { ...envelope, type: 'pulseplan-gantt' };
        if (doc && doc.meta && doc.meta.lastWriteId) outEnv.writeId = String(doc.meta.lastWriteId);
        if (e.touch) e.touch();
        return { text: JSON.stringify(outEnv, null, 2), encrypted: true };
      }
    }
    if (requireEncryption) {
      const err = new Error('Encryption passphrase is locked. Unlock your session passphrase before saving this encrypted Gantt schedule.');
      err.code = 'PASSPHRASE_LOCKED';
      throw err;
    }
    return { text: JSON.stringify(doc, null, 2), encrypted: false };
  }

  async function decodeGanttFromText(rawText, project, env, userName, opts = {}) {
    const e = env || defaultEnv();
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_err) {
      throw new Error('Selected file is not valid JSON.');
    }
    let wasEncrypted = false;
    if (parsed && parsed.format === e.format) {
      wasEncrypted = true;
      let pass = e.getPassphrase();
      if (!pass && !opts.silentPrompt && e.promptPassphrase) pass = await e.promptPassphrase();
      if (!pass) throw new Error('Decryption cancelled: passphrase required.');
      const plain = await e.decrypt(parsed, pass);
      if (plain == null) throw new Error('Encryption engine unavailable in this environment.');
      e.setPassphrase(pass);
      if (e.touch) e.touch();
      parsed = typeof plain === 'string' ? JSON.parse(plain) : plain;
    }
    const doc = normalizeGanttDoc(parsed, project, userName);
    if (!doc) throw new Error('This JSON file does not contain a valid PulsePlan Gantt schedule.');
    return { doc, wasEncrypted };
  }

  /* ---------- Task-Level Conflict Diff & Merge ---------- */
  function taskSignature(t) {
    return JSON.stringify([
      t.parentId || null,
      t.name || '',
      t.deptId || '',
      Number(t.durationDays) || 0,
      Number(t.percentComplete) || 0,
      Boolean(t.isMilestone),
      t.predecessors || [],
      t.constraintType || 'ASAP',
      t.constraintDate || '',
      t.baselineStart || '',
      t.baselineFinish || '',
      t.notes || '',
      t.milestoneId || '',
      t.syncToRoadmap !== false,
      typeof t.manualCritical === 'boolean' ? (t.manualCritical ? 'true' : 'false') : 'auto',
    ]);
  }

  function diffTaskFields(localTask, remoteTask) {
    const out = [];
    const fields = [
      ['name', 'Task Name'],
      ['deptId', 'Department'],
      ['durationDays', 'Duration (d)'],
      ['percentComplete', '% Complete'],
      ['isMilestone', 'Milestone'],
      ['constraintType', 'Constraint'],
      ['constraintDate', 'Constraint Date'],
      ['baselineStart', 'Baseline Start'],
      ['baselineFinish', 'Baseline Finish'],
      ['manualCritical', 'Critical Override'],
      ['notes', 'Notes'],
    ];
    fields.forEach(([key, label]) => {
      const lv = localTask ? (localTask[key] ?? '') : '';
      const rv = remoteTask ? (remoteTask[key] ?? '') : '';
      if (String(lv) !== String(rv)) {
        out.push({ key, label, localVal: String(lv || '—'), remoteVal: String(rv || '—') });
      }
    });
    const lp = JSON.stringify((localTask && localTask.predecessors) || []);
    const rp = JSON.stringify((remoteTask && remoteTask.predecessors) || []);
    if (lp !== rp) {
      out.push({ key: 'predecessors', label: 'Predecessors', localVal: `${(localTask?.predecessors || []).length} link(s)`, remoteVal: `${(remoteTask?.predecessors || []).length} link(s)` });
    }
    return out;
  }

  function computeConflictDiff(localDoc, remoteDoc) {
    const localTasks = (localDoc && Array.isArray(localDoc.tasks)) ? localDoc.tasks : [];
    const remoteTasks = (remoteDoc && Array.isArray(remoteDoc.tasks)) ? remoteDoc.tasks : [];
    const localMap = new Map(localTasks.map(t => [t.id, t]));
    const remoteMap = new Map(remoteTasks.map(t => [t.id, t]));
    const addedRemote = [];
    const modifiedBoth = [];
    const onlyLocal = [];
    remoteTasks.forEach(r => {
      const l = localMap.get(r.id);
      if (!l) addedRemote.push(r);
      else if (taskSignature(l) !== taskSignature(r)) modifiedBoth.push({ local: l, remote: r, changes: diffTaskFields(l, r) });
    });
    localTasks.forEach(l => { if (!remoteMap.has(l.id)) onlyLocal.push(l); });
    return { addedRemote, modifiedBoth, onlyLocal };
  }

  function mergeConflictDocs(localDoc, remoteDoc) {
    const diff = computeConflictDiff(localDoc, remoteDoc);
    const merged = (localDoc.tasks || []).map(t => ({ ...t, predecessors: (t.predecessors || []).map(p => ({ ...p })) }));
    const ids = new Set(merged.map(t => t.id));
    diff.addedRemote.forEach(r => {
      if (!ids.has(r.id)) {
        merged.push({ ...r, predecessors: (r.predecessors || []).map(p => ({ ...p })) });
        ids.add(r.id);
      }
    });
    merged.forEach(t => {
      if (t.parentId && !ids.has(t.parentId)) t.parentId = null;
      t.predecessors = (t.predecessors || []).filter(p => ids.has(p.taskId) && p.taskId !== t.id);
    });
    return {
      ...localDoc,
      meta: {
        ...localDoc.meta,
        revision: Math.max(Number(localDoc.meta && localDoc.meta.revision) || 1, Number(remoteDoc.meta && remoteDoc.meta.revision) || 1),
      },
      tasks: merged,
    };
  }

  /* ---------- Bidirectional db.milestones Sync Engine ---------- */
  function syncGanttMilestonesToDb(doc, scheduled, projectId, db, _opts = {}) {
    if (!doc || !db || !projectId) return { created: 0, updated: 0, changed: false };
    if (!Array.isArray(db.milestones)) db.milestones = [];

    const existing = db.milestones.filter(m => m && m.projectId === projectId);
    const byId = new Map(existing.map(m => [String(m.id), m]));
    const byExtUid = new Map();
    const byTitle = new Map();
    existing.forEach(m => {
      if (m.externalUid) byExtUid.set(String(m.externalUid), m);
      const nt = String(m.title || '').trim().toLowerCase();
      if (nt && !byTitle.has(nt)) byTitle.set(nt, m);
    });

    const schedById = (scheduled && scheduled.byId) ? scheduled.byId : new Map();
    let created = 0;
    let updated = 0;
    let docLinkedChanged = false;

    (doc.tasks || []).forEach(t => {
      if (!t || !t.isMilestone || t.syncToRoadmap === false) return;
      const st = schedById.get(t.id);
      const targetDate = (st && st.finish) || t.finish || t.start || doc.projectStart || todayIso();
      if (!ISO_DATE_RE.test(targetDate)) return;
      const targetTitle = String(t.name || 'Milestone').trim() || 'Milestone';
      const isDone = Number(t.percentComplete) >= 100;

      let match = (t.milestoneId && byId.get(String(t.milestoneId))) || null;
      if (!match && t.externalUid) {
        match = byExtUid.get(String(t.externalUid)) || null;
      }
      if (!match) {
        match = byTitle.get(targetTitle.toLowerCase()) || null;
      }

      if (match) {
        let rowChanged = false;
        const curStatus = String(match.status || 'Pending');
        const targetStatus = isDone ? 'Completed' : (curStatus === 'Completed' ? 'Pending' : curStatus);
        if (String(match.title || '').trim() !== targetTitle) {
          match.title = targetTitle;
          rowChanged = true;
        }
        if (String(match.date || '').trim() !== targetDate) {
          match.date = targetDate;
          if (!match.baselineDate) match.baselineDate = targetDate;
          rowChanged = true;
        }
        if (curStatus !== targetStatus) {
          match.status = targetStatus;
          rowChanged = true;
        }
        if (t.externalUid && !match.externalUid) {
          match.externalUid = t.externalUid;
          byExtUid.set(String(t.externalUid), match);
          rowChanged = true;
        }
        if (t.milestoneId !== match.id) {
          t.milestoneId = match.id;
          docLinkedChanged = true;
        }
        t.lastSyncedDate = targetDate;
        t.lastSyncedTitle = match.title;
        t.lastSyncedStatus = match.status;
        if (rowChanged) updated++;
      } else {
        const newId = makeId('ms');
        const targetStatus = isDone ? 'Completed' : 'Pending';
        const newMs = {
          id: newId,
          projectId,
          deptId: '',
          title: targetTitle,
          baselineDate: targetDate,
          date: targetDate,
          status: targetStatus,
          notes: String(t.notes || '').trim(),
        };
        if (t.externalUid) newMs.externalUid = t.externalUid;
        newMs.externalSource = t.externalSource || 'gantt';
        db.milestones.push(newMs);
        byId.set(newId, newMs);
        if (newMs.externalUid) byExtUid.set(newMs.externalUid, newMs);
        byTitle.set(targetTitle.toLowerCase(), newMs);
        t.milestoneId = newId;
        t.lastSyncedDate = targetDate;
        t.lastSyncedTitle = targetTitle;
        t.lastSyncedStatus = targetStatus;
        docLinkedChanged = true;
        created++;
      }
    });

    return {
      created,
      updated,
      docLinkedChanged,
      changed: (created + updated) > 0,
    };
  }

  function reconcileDbMilestonesIntoGantt(doc, projectId, db) {
    if (!doc || !db || !projectId || !Array.isArray(db.milestones)) return { updatedTasks: 0, changed: false };
    const existing = db.milestones.filter(m => m && m.projectId === projectId);
    const byId = new Map(existing.map(m => [String(m.id), m]));
    const byExtUid = new Map();
    existing.forEach(m => { if (m.externalUid) byExtUid.set(String(m.externalUid), m); });

    let updatedTasks = 0;
    (doc.tasks || []).forEach(t => {
      if (!t || !t.isMilestone || t.syncToRoadmap === false) return;
      let match = (t.milestoneId && byId.get(String(t.milestoneId))) || null;
      if (!match && t.externalUid) match = byExtUid.get(String(t.externalUid)) || null;
      if (!match) return;

      let touched = false;
      if (t.milestoneId !== match.id) {
        t.milestoneId = match.id;
        touched = true;
      }
      if (!t.lastSyncedTitle && match.title) {
        t.lastSyncedTitle = String(match.title).trim();
        touched = true;
      } else if (match.title && t.lastSyncedTitle && match.title !== t.lastSyncedTitle && match.title !== t.name) {
        t.name = match.title;
        t.lastSyncedTitle = match.title;
        touched = true;
      }
      const dbStatus = String(match.status || 'Pending');
      if (!t.lastSyncedStatus) {
        t.lastSyncedStatus = dbStatus;
        touched = true;
      } else if (dbStatus !== t.lastSyncedStatus) {
        if (dbStatus === 'Completed' && Number(t.percentComplete) < 100) {
          t.percentComplete = 100;
          touched = true;
        } else if (dbStatus === 'Pending' && Number(t.percentComplete) >= 100) {
          t.percentComplete = 0;
          touched = true;
        }
        t.lastSyncedStatus = dbStatus;
      }
      if (!t.lastSyncedDate && match.date && ISO_DATE_RE.test(match.date)) {
        t.lastSyncedDate = match.date;
        touched = true;
      } else if (match.date && ISO_DATE_RE.test(match.date) && t.lastSyncedDate && match.date !== t.lastSyncedDate) {
        const hasPreds = Array.isArray(t.predecessors) && t.predecessors.length > 0;
        if (!hasPreds) {
          t.constraintType = 'MSO';
          t.constraintDate = match.date;
          touched = true;
        } else if (match.date > t.lastSyncedDate) {
          t.constraintType = 'SNET';
          t.constraintDate = match.date;
          touched = true;
        }
        t.lastSyncedDate = match.date;
      }
      if (touched) updatedTasks++;
    });

    return { updatedTasks, changed: updatedTasks > 0 };
  }

  function importDbMilestonesIntoGantt(doc, projectId, db) {
    if (!doc || !db || !projectId || !Array.isArray(db.milestones)) return { addedCount: 0 };
    const existingLinks = new Set();
    const existingExt = new Set();
    (doc.tasks || []).forEach(t => {
      if (t.milestoneId) existingLinks.add(String(t.milestoneId));
      if (t.externalUid) existingExt.add(String(t.externalUid));
    });

    const projectMs = db.milestones.filter(m => m && m.projectId === projectId);
    let addedCount = 0;
    projectMs.forEach(m => {
      if (existingLinks.has(String(m.id))) return;
      if (m.externalUid && existingExt.has(String(m.externalUid))) return;
      const dt = ISO_DATE_RE.test(String(m.date || '')) ? m.date : (doc.projectStart || todayIso());
      const done = String(m.status || 'Pending') === 'Completed';
      doc.tasks.push({
        id: makeId('gt'),
        parentId: null,
        name: String(m.title || 'Milestone').trim(),
        durationDays: 0,
        start: dt,
        finish: dt,
        percentComplete: done ? 100 : 0,
        isMilestone: true,
        predecessors: [],
        constraintType: 'MSO',
        constraintDate: dt,
        notes: String(m.notes || '').trim(),
        collapsed: false,
        milestoneId: String(m.id),
        syncToRoadmap: true,
        externalUid: String(m.externalUid || ''),
        externalSource: String(m.externalSource || 'roadmap'),
        lastSyncedDate: dt,
        lastSyncedTitle: String(m.title || 'Milestone').trim(),
        lastSyncedStatus: done ? 'Completed' : 'Pending',
      });
      addedCount++;
    });
    return { addedCount };
  }

  function captureGanttBaseline(doc, scheduled) {
    if (!doc || !Array.isArray(doc.tasks)) return false;
    const byId = scheduled && scheduled.byId ? scheduled.byId : new Map();
    doc.tasks.forEach(t => {
      const st = byId.get(t.id);
      if (st && st.start && st.finish) {
        t.baselineStart = st.start;
        t.baselineFinish = st.finish;
      } else if (t.start && t.finish) {
        t.baselineStart = t.start;
        t.baselineFinish = t.finish;
      }
    });
    doc.baselineSavedAt = new Date().toISOString();
    return true;
  }

  function clearGanttBaseline(doc) {
    if (!doc || !Array.isArray(doc.tasks)) return false;
    doc.tasks.forEach(t => {
      t.baselineStart = '';
      t.baselineFinish = '';
    });
    doc.baselineSavedAt = '';
    return true;
  }

  G.data = {
    GANTT_SCHEMA,
    CACHE_KEY,
    CONSTRAINT_TYPES,
    LINK_TYPES,
    makeId,
    sanitizeFilenamePart,
    getGanttFilename,
    normalizePredecessors,
    createEmptyGantt,
    normalizeGanttDoc,
    loadCache,
    saveCache,
    shouldSuppressGanttStorage,
    encodeGanttForDisk,
    decodeGanttFromText,
    taskSignature,
    diffTaskFields,
    computeConflictDiff,
    mergeConflictDocs,
    syncGanttMilestonesToDb,
    reconcileDbMilestonesIntoGantt,
    importDbMilestonesIntoGantt,
    captureGanttBaseline,
    clearGanttBaseline,
  };
})();

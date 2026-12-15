/* Gantt Module 3/7: Microsoft Project XML (MSPDI) full schedule importer.
 * Parses tasks, WBS outline hierarchy, durations, calendars/holidays, constraints,
 * predecessor links (FS/SS/FF/SF + LinkLag), % complete, and milestones.
 * Works with browser DOMParser and includes a pure-JS XML fallback for headless tests. */
(function ppGanttXmlModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})/;
  const MSP_LINK_TYPE = { '0': 'FF', '1': 'FS', '2': 'SF', '3': 'SS' };

  /* ---------- Lightweight pure-JS XML fallback when DOMParser is absent ---------- */
  function decodeXmlEntities(s) {
    return String(s || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&amp;/g, '&');
  }

  function parseXmlFallback(xmlStr) {
    const clean = String(xmlStr || '')
      .replace(/^\uFEFF/, '')
      .replace(/<\?[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    const root = { localName: '__root__', children: [], text: '' };
    const stack = [root];
    const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<\s*(\/?)\s*([A-Za-z_][\w:.-]*)([^>]*?)(\/?)\s*>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(clean)) !== null) {
      if (m[1] !== undefined) {
        stack[stack.length - 1].text += m[1];
      } else if (m[6] !== undefined) {
        stack[stack.length - 1].text += decodeXmlEntities(m[6]);
      } else {
        const isClose = m[2] === '/';
        const rawTag = m[3];
        const localName = rawTag.replace(/^.*:/, '');
        const selfClose = m[5] === '/';
        if (isClose) {
          for (let i = stack.length - 1; i >= 1; i--) {
            if (stack[i].localName === localName) {
              stack.length = i;
              break;
            }
          }
        } else {
          const node = { localName, children: [], text: '' };
          stack[stack.length - 1].children.push(node);
          if (!selfClose) stack.push(node);
        }
      }
    }
    if (root.children.length === 0) throw new Error('Selected file is not valid MS Project XML.');
    return {
      isFallback: true,
      root: root.children[0],
    };
  }

  function parseXmlTree(xmlText) {
    const src = String(xmlText || '').trim();
    if (!src || !src.includes('<')) throw new Error('Selected file is not valid MS Project XML.');
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(src, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length > 0) {
        throw new Error('Selected file is not valid MS Project XML.');
      }
      return { isFallback: false, doc, root: doc.documentElement };
    }
    return parseXmlFallback(src);
  }

  function childElements(el, tagName) {
    if (!el) return [];
    const out = [];
    if (Array.isArray(el.children)) {
      for (let i = 0; i < el.children.length; i++) {
        const c = el.children[i];
        if (!tagName || c.localName === tagName) out.push(c);
      }
      return out;
    }
    if (el.childNodes) {
      for (let i = 0; i < el.childNodes.length; i++) {
        const n = el.childNodes[i];
        if (n.nodeType === 1) {
          const local = (n.localName || n.nodeName || '').replace(/^.*:/, '');
          if (!tagName || local === tagName) out.push(n);
        }
      }
    }
    return out;
  }

  function firstChild(el, tagName) {
    const list = childElements(el, tagName);
    return list.length > 0 ? list[0] : null;
  }

  function childText(el, tagName) {
    const child = firstChild(el, tagName);
    if (!child) return '';
    return String(child.text !== undefined ? child.text : (child.textContent || '')).trim();
  }

  function normalizeDate(raw) {
    const m = String(raw || '').trim().match(ISO_DATE_RE);
    return m ? m[1] : '';
  }

  function parseIsoDurationToWorkingDays(rawDur, minutesPerDay) {
    const s = String(rawDur || '').trim();
    if (!s) return null;
    const m = s.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
    if (!m) return null;
    const years = Number(m[1] || 0);
    const months = Number(m[2] || 0);
    const weeks = Number(m[3] || 0);
    const days = Number(m[4] || 0);
    const hours = Number(m[5] || 0);
    const mins = Number(m[6] || 0);
    const secs = Number(m[7] || 0);
    const mpd = Math.max(60, Number(minutesPerDay) || 480);
    const totalMinutes = (((years * 240 + months * 20 + weeks * 5 + days) * mpd) + hours * 60 + mins + secs / 60);
    if (totalMinutes <= 0) return 0;
    return Math.max(1, Math.round(totalMinutes / mpd));
  }

  function enumerateDateSpan(fromIso, toIso) {
    const out = [];
    if (!G.cpm || !fromIso) return out;
    const s = G.cpm.parseIsoDate(fromIso);
    const f = G.cpm.parseIsoDate(toIso || fromIso);
    if (!Number.isFinite(s)) return out;
    const end = Number.isFinite(f) && f >= s ? f : s;
    for (let cur = s, g = 0; cur <= end && g < 400; cur += G.cpm.DAY_MS, g++) {
      out.push(G.cpm.formatIsoDate(cur));
    }
    return out;
  }

  function extractCalendar(root, targetCalUid) {
    const calsNode = firstChild(root, 'Calendars');
    const calNodes = childElements(calsNode, 'Calendar');
    let calEl = calNodes.find(c => targetCalUid && childText(c, 'UID') === targetCalUid)
      || calNodes.find(c => childText(c, 'IsBaseCalendar') === '1')
      || calNodes[0]
      || null;
    if (!calEl) return { workDays: [1, 2, 3, 4, 5], holidays: [] };

    const workDaySet = new Set([1, 2, 3, 4, 5]);
    const holidays = new Set();

    const weekDaysNode = firstChild(calEl, 'WeekDays');
    const weekDayNodes = childElements(weekDaysNode, 'WeekDay');
    if (weekDayNodes.length > 0) {
      weekDayNodes.forEach(wd => {
        const dayType = Number(childText(wd, 'DayType'));
        const working = childText(wd, 'DayWorking');
        if (dayType >= 1 && dayType <= 7) {
          const jsDay = dayType - 1; // MSP: 1=Sun..7=Sat -> JS: 0=Sun..6=Sat
          if (working === '1') workDaySet.add(jsDay);
          else if (working === '0') workDaySet.delete(jsDay);
        } else if (dayType === 0 && working === '0') {
          const tp = firstChild(wd, 'TimePeriod');
          const fromIso = normalizeDate(childText(tp, 'FromDate'));
          const toIso = normalizeDate(childText(tp, 'ToDate')) || fromIso;
          enumerateDateSpan(fromIso, toIso).forEach(d => holidays.add(d));
        }
      });
    }

    const exceptionsNode = firstChild(calEl, 'Exceptions');
    childElements(exceptionsNode, 'Exception').forEach(ex => {
      const working = childText(ex, 'DayWorking');
      if (working === '0' || working === '') {
        const tp = firstChild(ex, 'TimePeriod');
        const fromIso = normalizeDate(childText(tp, 'FromDate'));
        const toIso = normalizeDate(childText(tp, 'ToDate')) || fromIso;
        enumerateDateSpan(fromIso, toIso).forEach(d => holidays.add(d));
      }
    });

    const workDays = [...workDaySet].sort((a, b) => a - b);
    return {
      workDays: workDays.length > 0 ? workDays : [1, 2, 3, 4, 5],
      holidays: [...holidays].sort(),
    };
  }

  function parseMspXmlToGantt(xmlText, project, opts = {}) {
    const parsedTree = parseXmlTree(xmlText);
    const root = parsedTree.root;
    const projectNode = (root.localName === 'Project' || (root.nodeName || '').replace(/^.*:/, '') === 'Project')
      ? root
      : (firstChild(root, 'Project') || root);

    const minutesPerDay = Math.max(60, Number(childText(projectNode, 'MinutesPerDay')) || 480);
    const projectStartRaw = normalizeDate(childText(projectNode, 'StartDate'));
    const calUid = childText(projectNode, 'CalendarUID');
    const calendar = extractCalendar(projectNode, calUid);

    const departments = Array.isArray(opts.departments) ? opts.departments : [];
    const deptByKey = new Map();
    departments.forEach(d => {
      if (!d || !d.id) return;
      if (d.code) deptByKey.set(String(d.code).trim().toLowerCase(), d.id);
      if (d.name) deptByKey.set(String(d.name).trim().toLowerCase(), d.id);
    });

    const resourcesNode = firstChild(projectNode, 'Resources');
    const resByUid = new Map();
    childElements(resourcesNode, 'Resource').forEach(rn => {
      const rUid = childText(rn, 'UID');
      if (!rUid || rUid === '0') return;
      resByUid.set(rUid, {
        name: childText(rn, 'Name'),
        initials: childText(rn, 'Initials'),
      });
    });

    const assignsNode = firstChild(projectNode, 'Assignments');
    const taskUidToDeptId = new Map();
    childElements(assignsNode, 'Assignment').forEach(an => {
      const tUid = childText(an, 'TaskUID');
      const rUid = childText(an, 'ResourceUID');
      if (!tUid || !rUid || taskUidToDeptId.has(tUid)) return;
      const res = resByUid.get(rUid);
      if (!res) return;
      const matchId = deptByKey.get(String(res.initials || '').trim().toLowerCase())
        || deptByKey.get(String(res.name || '').trim().toLowerCase())
        || '';
      if (matchId) taskUidToDeptId.set(tUid, matchId);
    });

    const tasksNode = firstChild(projectNode, 'Tasks');
    const taskNodes = childElements(tasksNode, 'Task');

    const uidToTaskId = new Map();
    const rawItems = [];
    const outlineStack = []; // stack of { level, id }
    let earliestTaskStart = '';

    taskNodes.forEach((node, idx) => {
      const uid = childText(node, 'UID');
      if (!uid || uid === '0') return;
      if (childText(node, 'IsNull') === '1') return;
      const name = childText(node, 'Name') || `Task ${idx + 1}`;
      const level = Math.max(1, parseInt(childText(node, 'OutlineLevel'), 10) || 1);

      while (outlineStack.length > 0 && outlineStack[outlineStack.length - 1].level >= level) {
        outlineStack.pop();
      }
      const parentId = outlineStack.length > 0 ? outlineStack[outlineStack.length - 1].id : null;
      const id = `gt_msp_${uid}`;
      uidToTaskId.set(uid, id);
      outlineStack.push({ level, id });

      const manualStart = normalizeDate(childText(node, 'ManualStart'));
      const start = normalizeDate(childText(node, 'Start')) || manualStart;
      const finish = normalizeDate(childText(node, 'Finish'));
      if (start && (!earliestTaskStart || start < earliestTaskStart)) earliestTaskStart = start;

      const isSummaryXml = childText(node, 'Summary') === '1';
      const durFromIso = parseIsoDurationToWorkingDays(childText(node, 'Duration'), minutesPerDay);
      const isMsXml = childText(node, 'Milestone') === '1';
      let durationDays = durFromIso;
      if (durationDays === null) {
        if (isMsXml) durationDays = 0;
        else if (start && finish && G.cpm) durationDays = Math.max(1, G.cpm.workingDaysBetween(start, finish, calendar));
        else durationDays = 1;
      }
      const isMilestone = Boolean(!isSummaryXml && (isMsXml || durationDays === 0));
      const rawWbs = childText(node, 'WBS') || childText(node, 'OutlineNumber') || '';

      const pctRaw = Number(childText(node, 'PercentComplete') || '0');
      const percentComplete = Number.isFinite(pctRaw) ? Math.max(0, Math.min(100, Math.round(pctRaw))) : 0;

      const mspCType = childText(node, 'ConstraintType');
      const cDate = normalizeDate(childText(node, 'ConstraintDate'));
      const isManualXml = childText(node, 'Manual') === '1';
      const predNodes = childElements(node, 'PredecessorLink');
      let constraintType = 'ASAP';
      let constraintDate = '';
      if (mspCType === '2' && (cDate || start)) {
        constraintType = 'MSO';
        constraintDate = cDate || start;
      } else if (mspCType === '4' && (cDate || start)) {
        constraintType = 'SNET';
        constraintDate = cDate || start;
      } else if ((mspCType === '3' || mspCType === '5' || mspCType === '6' || mspCType === '7') && cDate) {
        constraintType = 'SNET';
        constraintDate = cDate;
      } else if (isManualXml && predNodes.length === 0 && !isSummaryXml && start && (!projectStartRaw || start > projectStartRaw)) {
        constraintType = 'SNET';
        constraintDate = start;
      }
      const rawPreds = predNodes.map(pn => ({
        predecessorUid: childText(pn, 'PredecessorUID'),
        type: MSP_LINK_TYPE[childText(pn, 'Type')] || 'FS',
        rawLag: Number(childText(pn, 'LinkLag') || '0'),
      }));

      const baseNodes = childElements(node, 'Baseline');
      const baseNode = baseNodes.find(b => childText(b, 'Number') === '0') || baseNodes[0] || null;
      const baselineStart = baseNode ? normalizeDate(childText(baseNode, 'Start')) : '';
      const baselineFinish = baseNode ? normalizeDate(childText(baseNode, 'Finish')) : '';
      const deptId = isSummaryXml ? '' : (taskUidToDeptId.get(uid) || '');

      rawItems.push({
        id,
        uid,
        parentId,
        wbs: rawWbs,
        name,
        deptId,
        durationDays,
        start,
        finish,
        baselineStart,
        baselineFinish,
        percentComplete,
        isMilestone,
        constraintType,
        constraintDate,
        notes: childText(node, 'Notes'),
        rawPreds,
      });
    });

    // Resolve predecessor UIDs to internal task IDs and convert tenths-of-minute LinkLag to working days
    const tenthsPerDay = 10 * minutesPerDay;
    let linkCount = 0;
    let milestoneCount = 0;
    let deptMatchedCount = 0;
    const parentIds = new Set(rawItems.map(r => r.parentId).filter(Boolean));
    let summaryCount = 0;

    const tasks = rawItems.map(r => {
      const isSummary = parentIds.has(r.id);
      if (isSummary) summaryCount++;
      if (!isSummary && r.isMilestone) milestoneCount++;
      if (!isSummary && r.deptId) deptMatchedCount++;
      const predecessors = [];
      r.rawPreds.forEach(rp => {
        const targetId = uidToTaskId.get(rp.predecessorUid);
        if (!targetId || targetId === r.id) return;
        const lagDays = Math.round((Number(rp.rawLag) || 0) / tenthsPerDay);
        predecessors.push({ taskId: targetId, type: rp.type, lagDays });
        linkCount++;
      });
      const taskObj = {
        id: r.id,
        parentId: r.parentId,
        name: r.name,
        deptId: isSummary ? '' : (r.deptId || ''),
        durationDays: isSummary ? Math.max(1, r.durationDays || 1) : r.durationDays,
        start: r.start,
        finish: r.finish,
        baselineStart: r.baselineStart || '',
        baselineFinish: r.baselineFinish || '',
        percentComplete: r.percentComplete,
        isMilestone: isSummary ? false : r.isMilestone,
        predecessors,
        constraintType: r.constraintType,
        constraintDate: r.constraintDate,
        notes: r.notes,
        collapsed: false,
        milestoneId: '',
        syncToRoadmap: opts.syncMilestonesToRoadmap !== false,
        externalUid: `msp:${r.uid}`,
        externalSource: 'msproject',
      };
      if (!r.parentId && r.wbs !== '') taskObj.wbs = r.wbs;
      return taskObj;
    });

    const projectStart = projectStartRaw || earliestTaskStart || (G.cpm ? G.cpm.getTodayIsoUtc() : new Date().toISOString().slice(0, 10));
    const hasImportedBaseline = tasks.some(t => Boolean(t.baselineStart && t.baselineFinish));
    const rawDoc = {
      schema: G.data ? G.data.GANTT_SCHEMA : 'pulseplan-gantt-v1',
      projectId: project ? project.id : '',
      projectCode: project ? (project.code || '') : '',
      projectName: project ? (project.name || 'Project') : 'Project',
      projectStart,
      baselineSavedAt: hasImportedBaseline ? new Date().toISOString() : '',
      calendar,
      meta: {
        revision: 1,
        lastModifiedAt: new Date().toISOString(),
        lastModifiedBy: opts.userName || 'MS Project XML',
        lastWriteId: '',
      },
      tasks,
    };

    const doc = G.data && typeof G.data.normalizeGanttDoc === 'function'
      ? G.data.normalizeGanttDoc(rawDoc, project, opts.userName)
      : rawDoc;

    return {
      doc,
      stats: {
        taskCount: doc.tasks.length,
        summaryCount,
        milestoneCount,
        linkCount,
        holidayCount: calendar.holidays.length,
        deptMatchedCount,
        projectStart,
      },
    };
  }

  function xmlEsc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function xmlFilename(project, fallbackId) {
    const part = (G.data && typeof G.data.sanitizeFilenamePart === 'function')
      ? G.data.sanitizeFilenamePart(project ? (project.code || project.id) : fallbackId)
      : 'project';
    return `gantt_${part}.xml`;
  }

  function exportGanttToMspXml(doc, scheduled, project, opts = {}) {
    const sched = scheduled || (G.cpm ? G.cpm.scheduleGantt(doc, opts) : { tasks: [], projectStart: doc?.projectStart || '', projectFinish: doc?.projectStart || '' });
    const tasks = Array.isArray(sched.tasks) ? sched.tasks : [];
    const cal = sched.calendar || (doc && doc.calendar) || { workDays: [1, 2, 3, 4, 5], holidays: new Set() };
    const workDaySet = cal.workDaySet instanceof Set ? cal.workDaySet : new Set(Array.isArray(cal.workDays) ? cal.workDays : [1, 2, 3, 4, 5]);
    const holSet = cal.holidays instanceof Set ? cal.holidays : new Set(Array.isArray(cal.holidays) ? cal.holidays : []);

    const pTitle = project ? `${project.code ? `[${project.code}] ` : ''}${project.name || 'Project'}` : (doc?.projectName || 'PulsePlan Gantt');
    const pStart = sched.projectStart || (doc && doc.projectStart) || new Date().toISOString().slice(0, 10);
    const pFinish = sched.projectFinish || pStart;

    const uidMap = new Map();
    tasks.forEach((t, idx) => uidMap.set(t.id, idx + 1));
    const docById = new Map((doc && Array.isArray(doc.tasks) ? doc.tasks : []).map(t => [t.id, t]));
    const deptsById = new Map();
    (Array.isArray(opts.departments) ? opts.departments : []).forEach(d => {
      if (d && d.id) deptsById.set(d.id, d);
    });
    const resUidByDeptId = new Map();
    const usedResources = [];
    const assignRows = [];
    tasks.forEach(t => {
      if (!t || t.isSummary || !t.deptId) return;
      if (!resUidByDeptId.has(t.deptId)) {
        const dObj = deptsById.get(t.deptId);
        const rUid = usedResources.length + 1;
        resUidByDeptId.set(t.deptId, rUid);
        usedResources.push({
          uid: rUid,
          name: (dObj && dObj.name) || t.deptId,
          code: (dObj && dObj.code) || t.deptId,
        });
      }
      assignRows.push({
        uid: assignRows.length + 1,
        taskUid: uidMap.get(t.id),
        resourceUid: resUidByDeptId.get(t.deptId),
      });
    });
    const resourcesXml = usedResources.length > 0
      ? `\n  <Resources>\n${usedResources.map(r => `    <Resource><UID>${r.uid}</UID><ID>${r.uid}</ID><Name>${xmlEsc(r.name)}</Name><Initials>${xmlEsc(r.code)}</Initials><Type>1</Type></Resource>`).join('\n')}\n  </Resources>`
      : '';
    const assignmentsXml = assignRows.length > 0
      ? `\n  <Assignments>\n${assignRows.map(a => `    <Assignment><UID>${a.uid}</UID><TaskUID>${a.taskUid}</TaskUID><ResourceUID>${a.resourceUid}</ResourceUID><Units>1</Units></Assignment>`).join('\n')}\n  </Assignments>`
      : '';

    const weekDayXml = [1, 2, 3, 4, 5, 6, 7].map(dayType => {
      const jsDay = dayType - 1;
      const working = workDaySet.has(jsDay) ? '1' : '0';
      return `        <WeekDay><DayType>${dayType}</DayType><DayWorking>${working}</DayWorking></WeekDay>`;
    }).join('\n');

    const exceptionsXml = [...holSet].sort().map((iso, i) => (
      `        <Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>${iso}T00:00:00</FromDate><ToDate>${iso}T23:59:00</ToDate></TimePeriod><Occurrences>1</Occurrences><Name>Non-Working Day ${i + 1}</Name><Type>1</Type><DayWorking>0</DayWorking></Exception>`
    )).join('\n');

    const MSP_TYPE_CODE = { FF: '0', FS: '1', SF: '2', SS: '3' };
    const MSP_CTYPE_CODE = { ASAP: '0', MSO: '2', SNET: '4' };

    const tasksXml = [
      `    <Task>
      <UID>0</UID>
      <ID>0</ID>
      <Name>${xmlEsc(pTitle)}</Name>
      <Type>1</Type>
      <IsNull>0</IsNull>
      <OutlineLevel>0</OutlineLevel>
      <Start>${pStart}T08:00:00</Start>
      <Finish>${pFinish}T17:00:00</Finish>
      <Summary>1</Summary>
      <PercentComplete>${Math.round(Number(sched.overallPercent) || 0)}</PercentComplete>
    </Task>`,
      ...tasks.map(t => {
        const tUid = uidMap.get(t.id);
        const durDays = Number.isFinite(Number(t.durationDays)) ? Math.max(0, Math.round(Number(t.durationDays))) : (t.isMilestone ? 0 : 1);
        const durH = (t.isSummary ? Math.max(1, durDays) : durDays) * 8;
        const cType = MSP_CTYPE_CODE[t.constraintType] || '0';
        const cDateXml = (cType !== '0' && t.constraintDate)
          ? `\n      <ConstraintDate>${t.constraintDate}T08:00:00</ConstraintDate>`
          : '';
        const rawTask = docById.get(t.id);
        const bStart = t.baselineStart || (rawTask && rawTask.baselineStart) || '';
        const bFinish = t.baselineFinish || (rawTask && rawTask.baselineFinish) || '';
        const baseXml = (bStart && bFinish)
          ? `\n      <Baseline><Number>0</Number><Start>${bStart}T08:00:00</Start><Finish>${bFinish}T17:00:00</Finish></Baseline>`
          : '';
        const predsXml = (t.predecessors || []).map(pr => {
          const pUid = uidMap.get(pr.taskId);
          if (!pUid) return '';
          const pType = MSP_TYPE_CODE[pr.type] || '1';
          const lag = Math.trunc((Number(pr.lagDays) || 0) * 4800);
          return `\n      <PredecessorLink><PredecessorUID>${pUid}</PredecessorUID><Type>${pType}</Type><CrossProject>0</CrossProject><LinkLag>${lag}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`;
        }).join('');
        const notesXml = t.notes ? `\n      <Notes>${xmlEsc(t.notes)}</Notes>` : '';
        const pct = Math.max(0, Math.min(100, Math.round(Number(t.percentComplete) || 0)));
        const remH = t.isSummary ? 0 : Math.max(0, Math.round(durH * (100 - pct) / 100));
        const actualStartXml = (!t.isSummary && pct > 0) ? `\n      <ActualStart>${t.start || pStart}T08:00:00</ActualStart>` : '';

        return `    <Task>
      <UID>${tUid}</UID>
      <ID>${tUid}</ID>
      <Name>${xmlEsc(t.name)}</Name>
      <IsNull>0</IsNull>
      <Manual>0</Manual>
      <WBS>${xmlEsc(t.wbs || String(tUid))}</WBS>
      <OutlineNumber>${xmlEsc(t.wbs || String(tUid))}</OutlineNumber>
      <OutlineLevel>${(Number(t.depth) || 0) + 1}</OutlineLevel>
      <Duration>PT${durH}H0M0S</Duration>
      <DurationFormat>7</DurationFormat>
      <RemainingDuration>PT${remH}H0M0S</RemainingDuration>
      <Start>${t.start || pStart}T08:00:00</Start>
      <Finish>${t.finish || pFinish}T17:00:00</Finish>
      <Milestone>${t.isMilestone ? '1' : '0'}</Milestone>
      <Summary>${t.isSummary ? '1' : '0'}</Summary>
      <Critical>${t.isCritical ? '1' : '0'}</Critical>
      <PercentComplete>${pct}</PercentComplete>${actualStartXml}
      <ConstraintType>${cType}</ConstraintType>${cDateXml}${notesXml}${baseXml}${predsXml}
    </Task>`;
      }),
    ].join('\n');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <SaveVersion>14</SaveVersion>
  <Name>${xmlEsc(pTitle)}</Name>
  <ScheduleFromStart>1</ScheduleFromStart>
  <StartDate>${pStart}T08:00:00</StartDate>
  <FinishDate>${pFinish}T17:00:00</FinishDate>
  <CalendarUID>1</CalendarUID>
  <MinutesPerDay>480</MinutesPerDay>
  <MinutesPerWeek>2400</MinutesPerWeek>
  <DaysPerMonth>20</DaysPerMonth>
  <Calendars>
    <Calendar>
      <UID>1</UID>
      <Name>Standard</Name>
      <IsBaseCalendar>1</IsBaseCalendar>
      <WeekDays>
${weekDayXml}
      </WeekDays>${exceptionsXml ? `\n      <Exceptions>\n${exceptionsXml}\n      </Exceptions>` : ''}
    </Calendar>
  </Calendars>
  <Tasks>
${tasksXml}
  </Tasks>${resourcesXml}${assignmentsXml}
</Project>
`;
  }

  G.xml = {
    parseMspXmlToGantt,
    parseIsoDurationToWorkingDays,
    exportGanttToMspXml,
    xmlFilename,
  };
})();

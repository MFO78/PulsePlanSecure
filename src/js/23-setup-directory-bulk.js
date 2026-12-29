/* Isolated Setup & Data enhancements: Project Owners & Technical Leads Directory + Dropdowns + Multi-Select Bulk Actions. */
(function ppSetupDirectoryBulkModule() {
  if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;

  const PEOPLE_KEY = 'pulseplan_people_dir_v1';
  const ROLES = ['Both', 'Project Owner', 'Technical Lead'];
  let peopleList = loadPeople();
  let editingPersonId = '';

  function normalizeCode(raw) {
    return String(raw || '').trim().toUpperCase().slice(0, 12);
  }

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getDb() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return { departments: [], projects: [], milestones: [], holidays: [] };
  }

  function toast(msg, type, opts) {
    if (typeof showToast === 'function') showToast(msg, type || 'info', opts);
  }

  function isNonLiveMode() {
    return Boolean(typeof ui !== 'undefined' && ui && (ui.demoMode || ui.whatIfMode));
  }

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function persistAppChanges() {
    if (typeof touchDBAndSave === 'function') touchDBAndSave();
    if (typeof renderAll === 'function') renderAll();
  }

  function getDeptsList() {
    const db = getDb();
    if (typeof getSortedDepartments === 'function') return getSortedDepartments(db) || [];
    return Array.isArray(db && db.departments) ? db.departments.slice() : [];
  }

  function normalizeDeptId(rawDeptId, depts) {
    const clean = String(rawDeptId || '').trim();
    if (!clean) return '';
    const list = Array.isArray(depts) ? depts : getDeptsList();
    return list.some(d => d && d.id === clean) ? clean : '';
  }

  function formatDeptLabel(deptId, depts) {
    if (!deptId) return '—';
    const list = Array.isArray(depts) ? depts : getDeptsList();
    const d = list.find(x => x && x.id === deptId);
    if (!d) return '—';
    return d.code ? `[${d.code}] ${d.name}` : d.name;
  }

  function loadPeople() {
    if (typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage()) {
      return [];
    }
    try {
      const raw = typeof safeGetStorage === 'function' ? safeGetStorage(PEOPLE_KEY) : localStorage.getItem(PEOPLE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter(p => p && p.name).map(p => ({
            id: p.id || makeId('ppl'),
            code: normalizeCode(p.code),
            name: String(p.name).trim(),
            role: ROLES.includes(p.role) ? p.role : 'Both',
            deptId: String(p.deptId || '').trim(),
          }))
        : [];
    } catch (_e) {
      return [];
    }
  }

  function savePeople(persistToDb = true) {
    try {
      const suppressPlain = typeof ppShouldSuppressPlaintextStorage === 'function' && ppShouldSuppressPlaintextStorage();
      if (suppressPlain) {
        try { localStorage.removeItem(PEOPLE_KEY); } catch (_e) {}
      } else if (!isNonLiveMode()) {
        const raw = JSON.stringify(peopleList);
        if (typeof safeSetStorage === 'function') safeSetStorage(PEOPLE_KEY, raw);
        else localStorage.setItem(PEOPLE_KEY, raw);
      }
      const db = getDb();
      if (db && typeof db === 'object') db.peopleDirectory = peopleList.slice();
      if (persistToDb && typeof touchDBAndSave === 'function') touchDBAndSave();
      if (persistToDb && typeof window !== 'undefined' && typeof window.ppRefreshTeamAccessSetupCard === 'function') {
        window.ppRefreshTeamAccessSetupCard();
      }
    } catch (_e) {}
  }

  function markPeopleRemoved(names) {
    const db = getDb();
    if (!db || typeof db !== 'object') return;
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    const cur = new Set(Array.isArray(db.settings.peopleDirectoryRemoved)
      ? db.settings.peopleDirectoryRemoved.map(s => String(s || '').trim().toLowerCase()).filter(Boolean)
      : []);
    (names || []).forEach(n => {
      const k = String(n || '').trim().toLowerCase();
      if (k) cur.add(k);
    });
    if (cur.size > 0) db.settings.peopleDirectoryRemoved = [...cur];
  }

  function unmarkPersonRemoved(name) {
    const db = getDb();
    if (!db || !db.settings || !Array.isArray(db.settings.peopleDirectoryRemoved)) return;
    const key = String(name || '').trim().toLowerCase();
    if (!key) return;
    const next = db.settings.peopleDirectoryRemoved.filter(s => String(s || '').trim().toLowerCase() !== key);
    if (next.length > 0) db.settings.peopleDirectoryRemoved = next;
    else delete db.settings.peopleDirectoryRemoved;
  }

  function seedPeopleFromProjects() {
    const db = getDb();
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return;
    const depts = getDeptsList();
    let nextList = [];
    if (db && Array.isArray(db.peopleDirectory) && db.peopleDirectory.length > 0) {
      nextList = db.peopleDirectory
        .filter(dp => dp && String(dp.name || '').trim())
        .map(dp => ({
          id: dp.id || makeId('ppl'),
          code: normalizeCode(dp.code),
          name: String(dp.name).trim(),
          role: ROLES.includes(dp.role) ? dp.role : 'Both',
          deptId: depts.length ? normalizeDeptId(dp.deptId, depts) : String(dp.deptId || '').trim(),
        }));
    } else if (!isNonLiveMode()) {
      nextList = loadPeople();
    }
    const prevSerialized = JSON.stringify(peopleList);
    peopleList = nextList;
    const existingNames = new Map(peopleList.map(p => [p.name.trim().toLowerCase(), p]));
    const suppressed = new Set(((db && db.settings && db.settings.peopleDirectoryRemoved) || []).map(s => String(s || '').trim().toLowerCase()));
    let addedFromProjs = false;
    const ensurePerson = (rawName, defaultRole, defaultDeptId = '') => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!existingNames.has(key) && !suppressed.has(key)) {
        const rec = { id: makeId('ppl'), code: '', name: clean, role: defaultRole, deptId: defaultDeptId ? normalizeDeptId(defaultDeptId, depts) : '' };
        peopleList.push(rec);
        existingNames.set(key, rec);
        addedFromProjs = true;
      } else if (existingNames.has(key)) {
        const rec = existingNames.get(key);
        if (defaultRole && rec.role !== 'Both' && rec.role !== defaultRole) {
          rec.role = 'Both';
          addedFromProjs = true;
        }
        if (defaultDeptId && !rec.deptId) {
          rec.deptId = normalizeDeptId(defaultDeptId, depts);
          if (rec.deptId) addedFromProjs = true;
        }
      }
    };
    (db.projects || []).forEach(p => {
      const owner = String(p.owner || p.projectOwner || '').trim();
      const lead = String(p.techLead || p.technicalLead || p.lead || '').trim();
      if (owner && lead && owner.toLowerCase() === lead.toLowerCase()) {
        ensurePerson(owner, 'Both');
      } else {
        if (owner) ensurePerson(owner, 'Project Owner');
        if (lead) ensurePerson(lead, 'Technical Lead');
      }
    });
    (db.departments || []).forEach(d => {
      const mgr = String(d.manager || '').trim();
      const dLead = String(d.lead || '').trim();
      if (mgr && dLead && mgr.toLowerCase() === dLead.toLowerCase()) {
        ensurePerson(mgr, 'Both', d.id);
      } else {
        if (mgr) ensurePerson(mgr, 'Project Owner', d.id);
        if (dLead) ensurePerson(dLead, 'Technical Lead', d.id);
      }
    });
    if (addedFromProjs || JSON.stringify(peopleList) !== prevSerialized) savePeople(false);
  }

  function propagatePersonRename(db, oldName, newName) {
    if (!db || !oldName || !newName || oldName === newName) return 0;
    const oldLow = oldName.trim().toLowerCase();
    let refs = 0;
    (db.projects || []).forEach(p => {
      if (!p) return;
      if (String(p.owner || '').trim().toLowerCase() === oldLow) { p.owner = newName; refs++; }
      if (String(p.techLead || '').trim().toLowerCase() === oldLow) { p.techLead = newName; refs++; }
    });
    (db.departments || []).forEach(d => {
      if (!d) return;
      if (String(d.manager || '').trim().toLowerCase() === oldLow) { d.manager = newName; refs++; }
      if (String(d.lead || '').trim().toLowerCase() === oldLow) { d.lead = newName; refs++; }
    });
    (db.allocationTasks || []).forEach(t => {
      if (!t) return;
      if (String(t.owner || '').trim().toLowerCase() === oldLow) { t.owner = newName; refs++; }
    });
    return refs;
  }

  function updatePersonEntry(id, patch = {}) {
    const target = peopleList.find(p => p.id === id);
    if (!target) return { ok: false, reason: 'not-found' };
    const depts = getDeptsList();
    const nextName = patch.name !== undefined ? String(patch.name || '').trim() : target.name;
    const nextCode = patch.code !== undefined ? normalizeCode(patch.code) : normalizeCode(target.code);
    const nextRole = patch.role !== undefined && ROLES.includes(patch.role) ? patch.role : target.role;
    const nextDeptId = patch.deptId !== undefined ? normalizeDeptId(patch.deptId, depts) : normalizeDeptId(target.deptId, depts);
    if (!nextName) {
      toast('Person name is required.', 'warning');
      return { ok: false, reason: 'empty-name' };
    }
    if (peopleList.some(p => p.id !== id && String(p.name || '').trim().toLowerCase() === nextName.toLowerCase())) {
      toast(`${nextName} is already in the directory.`, 'warning');
      return { ok: false, reason: 'duplicate-name' };
    }
    if (nextCode && peopleList.some(p => p.id !== id && normalizeCode(p.code) === nextCode)) {
      toast(`Code "${nextCode}" is already assigned to another person.`, 'warning');
      return { ok: false, reason: 'duplicate-code' };
    }

    const oldName = target.name;
    const oldCode = normalizeCode(target.code);
    const oldRole = target.role;
    const oldDeptId = String(target.deptId || '').trim();
    const details = [];
    if (oldName !== nextName) details.push({ field: 'Name', before: oldName, after: nextName });
    if (oldCode !== nextCode) details.push({ field: 'Code', before: oldCode || '—', after: nextCode || '—' });
    if (oldRole !== nextRole) details.push({ field: 'Role', before: oldRole, after: nextRole });
    if (oldDeptId !== nextDeptId) details.push({ field: 'Department', before: formatDeptLabel(oldDeptId, depts), after: formatDeptLabel(nextDeptId, depts) });
    if (!details.length) return { ok: true, changed: false, refsUpdated: 0 };

    target.name = nextName;
    target.code = nextCode;
    target.role = nextRole;
    target.deptId = nextDeptId;
    unmarkPersonRemoved(nextName);

    const db = getDb();
    let refsUpdated = 0;
    if (oldName !== nextName) {
      refsUpdated = propagatePersonRename(db, oldName, nextName);
      if (refsUpdated > 0) {
        details.push({ field: 'Updated References', before: `${refsUpdated} link(s)`, after: nextName });
      }
    }
    savePeople(false);
    if (typeof recordChange === 'function') {
      recordChange(
        'People',
        oldName !== nextName
          ? `Renamed person "${oldName}" -> "${nextName}"${nextCode ? ` [${nextCode}]` : ''}${refsUpdated ? ` (${refsUpdated} ref${refsUpdated === 1 ? '' : 's'} updated)` : ''}`
          : `Updated person "${nextName}"${nextCode ? ` [${nextCode}]` : ''}`,
        { entity: nextName, details }
      );
    } else {
      persistAppChanges();
    }
    if (typeof renderAll === 'function') renderAll();
    else renderPeopleDirectorySection();
    return { ok: true, changed: true, refsUpdated, person: { ...target } };
  }

  if (typeof window !== 'undefined') {
    window.ppUpdatePersonInDirectory = updatePersonEntry;
  }

  if (typeof window !== 'undefined') {
    window.ppGetPeopleDirectory = function () {
      seedPeopleFromProjects();
      return peopleList.slice();
    };
    window.ppResetPeopleDirectoryMemory = function () {
      peopleList = [];
      try { localStorage.removeItem(PEOPLE_KEY); } catch (_e) {}
    };
  }

  /* ---------- Styles ---------- */
  function injectStyles() {
    if (document.getElementById('ppSetupEnhStyles')) return;
    const style = document.createElement('style');
    style.id = 'ppSetupEnhStyles';
    style.textContent = `
      .pp-bulk-bar { display: none; position: fixed; left: 50%; bottom: 1.25rem; transform: translateX(-50%); z-index: 48; max-width: min(94vw, 56rem); align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .6rem; padding: .5rem .85rem; margin: 0; border-radius: .85rem; border: 1px solid #a5b4fc; background: rgba(238,242,255,.97); backdrop-filter: blur(8px); color: #312e81; font-size: 12px; font-weight: 600; box-shadow: 0 12px 30px rgba(15,23,42,.22); }
      .pp-bulk-bar.pp-bulk-active { display: flex; }
      .pp-bulk-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
      .pp-bulk-btn { padding: .28rem .6rem; border-radius: .5rem; border: 1px solid #cbd5e1; background: #ffffff; color: #334155; font-size: 11px; font-weight: 700; cursor: pointer; }
      .pp-bulk-btn:hover { background: #f1f5f9; }
      .pp-bulk-btn-danger { border-color: #fecdd3; background: #fff1f2; color: #be123c; }
      .pp-bulk-btn-danger:hover { background: #ffe4e6; }
      .pp-bulk-btn-amber { border-color: #fcd34d; background: #fffbeb; color: #92400e; }
      .pp-bulk-btn-amber:hover { background: #fef3c7; }
      .pp-sel-col { width: 2.5rem; min-width: 2.5rem; padding: 0.75rem 0.25rem 0.75rem 0.75rem; text-align: center; vertical-align: middle; }
      .pp-sel-cb { width: 14px; height: 14px; cursor: pointer; accent-color: #4f46e5; }
      .pp-people-card { margin-top: 1.25rem; border: 1px solid var(--border-subtle, #e2e8f0); border-radius: 1rem; background: var(--surface-card, #ffffff); padding: 1rem; }
      .pp-people-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; margin-bottom: .75rem; }
      .pp-people-head h3 { margin: 0; font-size: 14px; font-weight: 800; color: var(--text-heading, #0f172a); }
      .pp-people-form { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
      .pp-people-input, .pp-people-select { padding: .35rem .6rem; border-radius: .6rem; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--surface-subtle, #f8fafc); color: var(--text-primary, #0f172a); font-size: 12px; }
      .pp-people-btn { padding: .36rem .7rem; border-radius: .6rem; border: 1px solid #4f46e5; background: #4f46e5; color: #ffffff; font-size: 11.5px; font-weight: 700; cursor: pointer; }
      .pp-people-btn:hover { background: #4338ca; }
      .pp-people-table { width: 100%; border-collapse: collapse; font-size: 12px; }
      .pp-people-table th, .pp-people-table td { padding: .45rem .6rem; border-bottom: 1px solid var(--border-subtle, #e2e8f0); text-align: left; }
      .pp-people-table th { font-size: 10.5px; text-transform: uppercase; letter-spacing: .03em; color: var(--text-muted, #64748b); }
      @media (max-width: 767px) {
        .pp-people-card { padding: .8rem; }
        .pp-people-table { font-size: 11px; }
        .pp-people-table th, .pp-people-table td { padding: .4rem .3rem; }
        .pp-people-table .pp-people-select { max-width: 115px; font-size: 11px; padding: .28rem .35rem; }
        .pp-people-table .pp-bulk-btn { padding: .25rem .45rem; font-size: 10.5px; }
        .pp-people-form { width: 100%; }
        .pp-people-form .pp-people-input { flex: 1 1 140px; min-width: 0; }
      }
      html.dark .pp-bulk-bar, body.dark .pp-bulk-bar { background: rgba(30,27,75,.95); border-color: rgba(129,140,248,.55); color: #e0e7ff; box-shadow: 0 14px 32px rgba(0,0,0,.5); }
    `;
    document.head.appendChild(style);
  }

  /* ---------- People Directory Table in Setup -> People Directory ---------- */
  function renderPeopleDirectorySection() {
    const mountHost = document.getElementById('ppPeopleDirectoryMount');
    const dataTab = document.getElementById('tab-data') || document.getElementById('dataDepartmentsBody')?.closest('section');
    const projTab = document.getElementById('tab-projects');
    const targetParent = mountHost || dataTab || projTab;
    if (!targetParent) return;
    injectStyles();
    seedPeopleFromProjects();

    let card = document.getElementById('ppPeopleDirectoryCard');
    if (!card) {
      card = document.createElement('section');
      card.id = 'ppPeopleDirectoryCard';
      card.className = 'pp-people-card';
      card.setAttribute('aria-label', 'Project Owners and Technical Leads Directory');
      targetParent.appendChild(card);
    } else if (mountHost && card.parentElement !== mountHost) {
      mountHost.appendChild(card);
    }

    const depts = getDeptsList();
    const buildDeptOptionsHtml = (selectedId = '', emptyLabel = '— Select dept —') => `<option value="">${esc(emptyLabel)}</option>` + depts.map(d => {
      const lbl = d.code ? `[${d.code}] ${d.name}` : d.name;
      return `<option value="${esc(d.id)}" ${selectedId === d.id ? 'selected' : ''}>${esc(lbl)}</option>`;
    }).join('');
    const buildDeptFilterOptionsHtml = (selectedFilter = 'all') => [
      `<option value="all" ${selectedFilter === 'all' ? 'selected' : ''}>All Departments</option>`,
      `<option value="__none__" ${selectedFilter === '__none__' ? 'selected' : ''}>Unassigned</option>`,
      ...depts.map(d => {
        const lbl = d.code ? `[${d.code}] ${d.name}` : d.name;
        return `<option value="${esc(d.id)}" ${selectedFilter === d.id ? 'selected' : ''}>${esc(lbl)}</option>`;
      }),
    ].join('');
    const deptById = new Map(depts.map(d => [d.id, d]));

    const searchQ = (typeof ui !== 'undefined' && ui ? String(ui.peopleSearch || '') : '').trim().toLowerCase();
    const roleFilter = (typeof ui !== 'undefined' && ui && ui.peopleRoleFilter) ? String(ui.peopleRoleFilter) : 'all';
    let deptFilter = (typeof ui !== 'undefined' && ui && ui.peopleDeptFilter) ? String(ui.peopleDeptFilter) : 'all';
    if (deptFilter !== 'all' && deptFilter !== '__none__' && !deptById.has(deptFilter)) {
      deptFilter = 'all';
      if (typeof ui !== 'undefined' && ui) ui.peopleDeptFilter = 'all';
    }
    const hasAnyFilter = Boolean(searchQ || roleFilter !== 'all' || deptFilter !== 'all');
    const filteredPeople = peopleList.filter(p => {
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (deptFilter === '__none__' && p.deptId) return false;
      if (deptFilter !== 'all' && deptFilter !== '__none__' && p.deptId !== deptFilter) return false;
      const dObj = p.deptId ? deptById.get(p.deptId) : null;
      const dText = dObj ? `${dObj.code || ''} ${dObj.name || ''}` : '';
      if (searchQ && !`${p.code || ''} ${p.name || ''} ${p.role || ''} ${dText}`.toLowerCase().includes(searchQ)) return false;
      return true;
    });

    const rowsHtml = filteredPeople.length
      ? filteredPeople.map(p => {
          const isEditing = editingPersonId === p.id;
          const dObj = p.deptId ? deptById.get(p.deptId) : null;
          const deptSortVal = dObj ? formatDeptLabel(p.deptId, depts) : '';
          return isEditing
            ? `
        <tr data-pp-row-id="${esc(p.id)}" class="bg-indigo-50/40">
          <td class="pp-sel-col"><input type="checkbox" class="pp-sel-cb" data-pp-row-cb="people" value="${esc(p.id)}" aria-label="Select ${esc(p.name)}" /></td>
          <td><input type="text" maxlength="12" data-pp-edit-code="${esc(p.id)}" value="${esc(p.code || '')}" placeholder="CODE" aria-label="Code for ${esc(p.name)}" class="pp-people-input font-mono uppercase font-bold" style="width:86px" /></td>
          <td><input type="text" data-pp-edit-name="${esc(p.id)}" value="${esc(p.name)}" placeholder="Full name..." aria-label="Name for ${esc(p.name)}" class="pp-people-input font-semibold" style="min-width:150px;width:100%" /></td>
          <td data-sort-value="${esc(p.role)}">
            <select class="pp-people-select" data-pp-role-person="${esc(p.id)}" aria-label="Role for ${esc(p.name)}">
              ${ROLES.map(r => `<option value="${esc(r)}" ${p.role === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select>
          </td>
          <td data-sort-value="${esc(deptSortVal)}">
            <select class="pp-people-select" data-pp-dept-person="${esc(p.id)}" aria-label="Department for ${esc(p.name)}">
              ${buildDeptOptionsHtml(p.deptId || '', '— Select dept —')}
            </select>
          </td>
          <td style="text-align:right;white-space:nowrap">
            <button type="button" class="pp-people-btn" data-pp-save-person="${esc(p.id)}">Save</button>
            <button type="button" class="pp-bulk-btn" data-pp-cancel-person="${esc(p.id)}">Cancel</button>
          </td>
        </tr>`
            : `
        <tr data-pp-row-id="${esc(p.id)}">
          <td class="pp-sel-col"><input type="checkbox" class="pp-sel-cb" data-pp-row-cb="people" value="${esc(p.id)}" aria-label="Select ${esc(p.name)}" /></td>
          <td class="font-mono font-bold text-slate-600">${p.code ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px]">${esc(p.code)}</span>` : '<span class="text-slate-400">&mdash;</span>'}</td>
          <td><strong>${esc(p.name)}</strong></td>
          <td data-sort-value="${esc(p.role)}">
            <select class="pp-people-select" data-pp-role-person="${esc(p.id)}" aria-label="Role for ${esc(p.name)}">
              ${ROLES.map(r => `<option value="${esc(r)}" ${p.role === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select>
          </td>
          <td data-sort-value="${esc(deptSortVal)}">
            <select class="pp-people-select" data-pp-dept-person="${esc(p.id)}" aria-label="Department for ${esc(p.name)}">
              ${buildDeptOptionsHtml(p.deptId || '', '— Select dept —')}
            </select>
          </td>
          <td style="text-align:right;white-space:nowrap">
            <button type="button" class="pp-bulk-btn" data-pp-edit-person="${esc(p.id)}">Edit</button>
            <button type="button" class="pp-bulk-btn pp-bulk-btn-danger" data-pp-del-person="${esc(p.id)}">Delete</button>
          </td>
        </tr>`;
        }).join('')
      : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted,#64748b);padding:1rem">${peopleList.length ? 'No matching people in directory.' : 'No Project Owners or Technical Leads added yet.'}</td></tr>`;

    const existingBody = card.querySelector('#ppPeopleDirectoryBody');
    if (existingBody && card.querySelector('#peopleFilterBar') && card.querySelector('#ppPersonDeptSelect') && card.querySelector('#peopleDeptFilterSelect')) {
      existingBody.innerHTML = rowsHtml;
      const addDeptSel = card.querySelector('#ppPersonDeptSelect');
      if (addDeptSel) {
        const prevVal = addDeptSel.value || '';
        addDeptSel.innerHTML = buildDeptOptionsHtml(prevVal, 'Department (optional)');
        if (prevVal && depts.some(d => d.id === prevVal)) addDeptSel.value = prevVal;
      }
      const deptFilterSel = card.querySelector('#peopleDeptFilterSelect');
      if (deptFilterSel) {
        deptFilterSel.innerHTML = buildDeptFilterOptionsHtml(deptFilter);
        deptFilterSel.value = deptFilter;
      }
      const countEl = card.querySelector('#peopleFilteredCount');
      if (countEl) {
        countEl.textContent = hasAnyFilter
          ? `${filteredPeople.length} of ${peopleList.length}`
          : `${filteredPeople.length} ${filteredPeople.length === 1 ? 'person' : 'people'}`;
      }
      const clrBtn = card.querySelector('#btnClearPeopleSearch');
      if (clrBtn) clrBtn.classList.toggle('hidden', !searchQ);
      card.querySelectorAll('#peopleRoleFilterPills button[data-ppl-role]').forEach(b => {
        const on = b.getAttribute('data-ppl-role') === roleFilter;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.className = on
          ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white transition'
          : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition';
      });
    } else {
      card.innerHTML = `
      <div class="pp-people-head">
        <div>
          <h3>Project Owners &amp; Technical Leads Directory</h3>
          <div style="font-size:11px;color:var(--text-muted,#64748b)">Choose <strong>Both</strong> when the same person can act as Project Owner and Technical Lead.</div>
        </div>
        <form id="ppAddPersonForm" class="pp-people-form">
          <input type="text" id="ppPersonCodeInput" maxlength="12" class="pp-people-input font-mono uppercase font-bold" placeholder="Code (e.g. ER)" style="width:105px" aria-label="Person code" />
          <input type="text" id="ppPersonNameInput" class="pp-people-input" placeholder="Full name..." required />
          <select id="ppPersonRoleSelect" class="pp-people-select" aria-label="Role">
            ${ROLES.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}
          </select>
          <select id="ppPersonDeptSelect" class="pp-people-select" aria-label="Department">
            ${buildDeptOptionsHtml('', 'Department (optional)')}
          </select>
          <button type="submit" class="pp-people-btn">+ Add Person</button>
        </form>
      </div>
      <div id="peopleFilterBar" class="flex flex-wrap items-center justify-between gap-2 mb-2.5 text-xs">
        <div class="relative flex-1 min-w-0 sm:max-w-xs">
          <label for="peopleSearchInput" class="sr-only">Search people directory</label>
          <input id="peopleSearchInput" type="text" value="${esc(typeof ui !== 'undefined' && ui ? (ui.peopleSearch || '') : '')}" placeholder="Search name, code, role or dept..."
            class="w-full px-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800" />
          <button id="btnClearPeopleSearch" type="button" aria-label="Clear people search"
            class="${searchQ ? '' : 'hidden '}pp-search-clear-btn w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200 flex items-center justify-center text-xs font-bold leading-none">&times;</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          <div id="peopleRoleFilterPills" role="group" aria-label="Filter people by role" class="inline-flex flex-wrap items-center gap-1">
            ${['all', ...ROLES].map(r => {
              const on = roleFilter === r;
              return `<button type="button" data-ppl-role="${esc(r)}" aria-pressed="${on ? 'true' : 'false'}" class="${on ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white transition' : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition'}">${r === 'all' ? 'All' : esc(r)}</button>`;
            }).join('')}
          </div>
          <label for="peopleDeptFilterSelect" class="sr-only">Filter people by department</label>
          <select id="peopleDeptFilterSelect" class="pp-people-select" aria-label="Filter people by department">
            ${buildDeptFilterOptionsHtml(deptFilter)}
          </select>
          <span id="peopleFilteredCount" class="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">${hasAnyFilter ? `${filteredPeople.length} of ${peopleList.length}` : `${filteredPeople.length} ${filteredPeople.length === 1 ? 'person' : 'people'}`}</span>
        </div>
      </div>
      <div id="ppBulkBar-people" class="pp-bulk-bar">
        <span data-pp-bulk-count="people">0 selected</span>
        <div class="pp-bulk-actions">
          <button type="button" class="pp-bulk-btn pp-bulk-btn-danger" data-pp-bulk-del="people">Delete Selected</button>
          <button type="button" class="pp-bulk-btn" data-pp-bulk-clear="people" title="Clear selection">Clear</button>
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="pp-people-table">
          <thead>
            <tr>
              <th class="pp-sel-col"><input type="checkbox" class="pp-sel-cb" data-pp-sel-all="people" aria-label="Select all people" /></th>
              <th>Code</th>
              <th>Name</th>
              <th>Role</th>
              <th>Department</th>
              <th style="text-align:right">Actions</th>
            </tr>
          </thead>
          <tbody id="ppPeopleDirectoryBody">${rowsHtml}</tbody>
        </table>
      </div>`;

      card.querySelector('#peopleSearchInput')?.addEventListener('input', (ev) => {
        if (typeof ui !== 'undefined' && ui) ui.peopleSearch = String(ev.target.value || '');
        renderPeopleDirectorySection();
      });
      card.querySelector('#peopleSearchInput')?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && ev.target.value) {
          ev.stopPropagation();
          ev.target.value = '';
          if (typeof ui !== 'undefined' && ui) ui.peopleSearch = '';
          renderPeopleDirectorySection();
        }
      });
      card.querySelector('#btnClearPeopleSearch')?.addEventListener('click', () => {
        const inp = card.querySelector('#peopleSearchInput');
        if (inp) { inp.value = ''; if (typeof inp.focus === 'function') inp.focus(); }
        if (typeof ui !== 'undefined' && ui) ui.peopleSearch = '';
        renderPeopleDirectorySection();
      });
      card.querySelector('#peopleRoleFilterPills')?.addEventListener('click', (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest('button[data-ppl-role]') : null;
        if (!btn) return;
        if (typeof ui !== 'undefined' && ui) ui.peopleRoleFilter = btn.getAttribute('data-ppl-role') || 'all';
        renderPeopleDirectorySection();
      });
      card.querySelector('#peopleDeptFilterSelect')?.addEventListener('change', (ev) => {
        if (typeof ui !== 'undefined' && ui) ui.peopleDeptFilter = String(ev.target.value || 'all');
        renderPeopleDirectorySection();
      });
      card.querySelector('#ppAddPersonForm')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const codeInput = card.querySelector('#ppPersonCodeInput');
        const nameInput = card.querySelector('#ppPersonNameInput');
        const roleSelect = card.querySelector('#ppPersonRoleSelect');
        const deptSelect = card.querySelector('#ppPersonDeptSelect');
        const code = normalizeCode(codeInput?.value || '');
        const name = (nameInput?.value || '').trim();
        const role = ROLES.includes(roleSelect?.value) ? roleSelect.value : 'Both';
        const curDepts = getDeptsList();
        const deptId = normalizeDeptId(deptSelect?.value || '', curDepts);
        if (!name) return;
        if (peopleList.some(p => p.name.toLowerCase() === name.toLowerCase())) {
          toast(`${name} is already in the directory.`, 'info');
          return;
        }
        if (code && peopleList.some(p => normalizeCode(p.code) === code)) {
          toast(`Code "${code}" is already assigned to another person.`, 'warning');
          return;
        }
        peopleList.push({ id: makeId('ppl'), code, name, role, deptId });
        unmarkPersonRemoved(name);
        savePeople(false);
        const deptLbl = formatDeptLabel(deptId, curDepts);
        if (typeof recordChange === 'function') {
          recordChange('People', `Added person "${name}"${code ? ` [${code}]` : ''} (${role}${deptId ? ` · ${deptLbl}` : ''})`, {
            entity: name,
            details: [
              ...(code ? [{ field: 'Code', before: '—', after: code }] : []),
              { field: 'Name', before: '—', after: name },
              { field: 'Role', before: '—', after: role },
              ...(deptId ? [{ field: 'Department', before: '—', after: deptLbl }] : []),
            ],
          });
        } else {
          persistAppChanges();
        }
        if (codeInput) codeInput.value = '';
        if (nameInput) nameInput.value = '';
        if (deptSelect) deptSelect.value = '';
        renderPeopleDirectorySection();
        toast(`Added ${name}${code ? ` [${code}]` : ''} (${role}).`, 'success');
      });
    }

    card.querySelectorAll('[data-pp-edit-person]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingPersonId = btn.getAttribute('data-pp-edit-person') || '';
        renderPeopleDirectorySection();
        const inp = card.querySelector(`[data-pp-edit-name="${editingPersonId}"]`);
        if (inp && typeof inp.focus === 'function') inp.focus();
      });
    });

    card.querySelectorAll('[data-pp-cancel-person]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingPersonId = '';
        renderPeopleDirectorySection();
      });
    });

    const commitInlineEdit = (id) => {
      const codeInp = card.querySelector(`[data-pp-edit-code="${id}"]`);
      const nameInp = card.querySelector(`[data-pp-edit-name="${id}"]`);
      const deptSel = card.querySelector(`[data-pp-dept-person="${id}"]`);
      const res = updatePersonEntry(id, {
        code: codeInp ? codeInp.value : undefined,
        name: nameInp ? nameInp.value : undefined,
        deptId: deptSel ? deptSel.value : undefined,
      });
      if (res.ok) {
        editingPersonId = '';
        renderPeopleDirectorySection();
        if (res.changed) {
          toast(`Saved "${res.person.name}"${res.refsUpdated ? ` (updated ${res.refsUpdated} reference${res.refsUpdated === 1 ? '' : 's'})` : ''}.`, 'success');
        }
      }
    };

    card.querySelectorAll('[data-pp-save-person]').forEach(btn => {
      btn.addEventListener('click', () => commitInlineEdit(btn.getAttribute('data-pp-save-person')));
    });

    card.querySelectorAll('[data-pp-edit-name], [data-pp-edit-code]').forEach(inp => {
      inp.addEventListener('keydown', (ev) => {
        const id = inp.getAttribute('data-pp-edit-name') || inp.getAttribute('data-pp-edit-code');
        if (ev.key === 'Enter') { ev.preventDefault(); commitInlineEdit(id); }
        else if (ev.key === 'Escape') { ev.preventDefault(); editingPersonId = ''; renderPeopleDirectorySection(); }
      });
    });

    card.querySelectorAll('[data-pp-role-person]').forEach(sel => {
      sel.addEventListener('change', () => {
        const id = sel.getAttribute('data-pp-role-person');
        const res = updatePersonEntry(id, { role: sel.value });
        if (res.ok && res.changed) {
          toast(`Updated ${res.person.name} to ${res.person.role}.`, 'info');
        }
      });
    });

    card.querySelectorAll('[data-pp-dept-person]').forEach(sel => {
      sel.addEventListener('change', () => {
        const id = sel.getAttribute('data-pp-dept-person');
        const res = updatePersonEntry(id, { deptId: sel.value });
        if (res.ok && res.changed) {
          toast(`Updated ${res.person.name} department to ${formatDeptLabel(res.person.deptId)}.`, 'info');
        }
      });
    });

    card.querySelectorAll('[data-pp-del-person]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-pp-del-person');
        const target = peopleList.find(p => p.id === id);
        if (!target) return;
        const ok = typeof ppConfirmAction === 'function'
          ? await ppConfirmAction({
              title: 'Delete Person from Directory',
              message: `Remove "${target.name}" (${target.role}) from the Project Owners & Technical Leads directory?`,
              confirmLabel: 'Delete Person',
            })
          : true;
        if (!ok) return;
        if (editingPersonId === id) editingPersonId = '';
        peopleList = peopleList.filter(p => p.id !== id);
        markPeopleRemoved([target.name]);
        savePeople(false);
        if (typeof recordChange === 'function') {
          recordChange('People', `Deleted person "${target.name}"${target.code ? ` [${target.code}]` : ''}`, {
            entity: target.name,
            details: [{ field: 'Name', before: target.name, after: 'Removed' }],
          });
        }
        renderPeopleDirectorySection();
        toast(`Deleted ${target.name} from directory.`, 'info');
      });
    });

    wireBulkEventsForList(card, 'people', (ids) => {
      const deletedNames = peopleList.filter(p => ids.has(p.id)).map(p => p.name);
      if (ids.has(editingPersonId)) editingPersonId = '';
      peopleList = peopleList.filter(p => !ids.has(p.id));
      markPeopleRemoved(deletedNames);
      savePeople(false);
      if (typeof recordChange === 'function') {
        recordChange('People', `Bulk deleted ${ids.size} person(s) from directory`, {
          details: deletedNames.map(n => ({ field: 'Removed', before: n, after: '—' })),
        });
      }
      renderPeopleDirectorySection();
      toast(`Deleted ${ids.size} person(s).`, 'success');
    });
  }

  /* ---------- Replace Project Owner & Technical Lead Inputs with Native Dropdowns ---------- */
  function findInputByLabelText(labelText) {
    const target = labelText.toLowerCase();
    const labels = Array.from(document.querySelectorAll('label'));
    for (let i = 0; i < labels.length; i++) {
      const lbl = labels[i];
      if (String(lbl.textContent || '').trim().toLowerCase() === target) {
        const forId = lbl.getAttribute('for');
        if (forId) {
          const el = document.getElementById(forId);
          if (el && el.tagName === 'INPUT') return el;
        }
        const siblingInput = lbl.parentElement ? lbl.parentElement.querySelector('input') : null;
        if (siblingInput) return siblingInput;
      }
    }
    return null;
  }

  function convertInputToDirectoryDropdown(inputEl, roleFilter, selectId) {
    if (!inputEl || !inputEl.parentElement) return;
    seedPeopleFromProjects();
    let sel = inputEl.parentElement.querySelector(`select[data-pp-dir-for="${selectId}"]`);
    if (!sel) {
      sel = document.createElement('select');
      sel.setAttribute('data-pp-dir-for', selectId);
      sel.className = inputEl.className || 'w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm';
      sel.setAttribute('aria-label', roleFilter);
      sel.addEventListener('change', () => {
        inputEl.value = sel.value;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      });
      inputEl.style.display = 'none';
      inputEl.parentElement.insertBefore(sel, inputEl.nextSibling);
    }
    const currentVal = String(inputEl.value || '').trim();
    const matching = peopleList.filter(p => p.role === 'Both' || p.role === roleFilter);
    const hasCurrent = currentVal && !matching.some(p => p.name === currentVal);
    sel.innerHTML = [
      `<option value="">Optional — Select ${esc(roleFilter)}</option>`,
      ...matching.map(p => {
        const label = p.code ? `${p.name} [${p.code}]` : p.name;
        return `<option value="${esc(p.name)}" ${p.name === currentVal ? 'selected' : ''}>${esc(label)}</option>`;
      }),
      hasCurrent ? `<option value="${esc(currentVal)}" selected>${esc(currentVal)}</option>` : '',
    ].join('');
  }

  function enhanceProjectModalFields() {
    const ownerInput = findInputByLabelText('Project Owner');
    const leadInput = findInputByLabelText('Technical Lead');
    if (ownerInput) convertInputToDirectoryDropdown(ownerInput, 'Project Owner', 'owner');
    if (leadInput) convertInputToDirectoryDropdown(leadInput, 'Technical Lead', 'techLead');
  }

  if (typeof openProjectModal === 'function') {
    const nativeOpenProjectModal = openProjectModal;
    openProjectModal = function (...args) {
      const res = nativeOpenProjectModal.apply(this, args);
      enhanceProjectModalFields();
      setTimeout(enhanceProjectModalFields, 0);
      return res;
    };
  }

  /* ---------- Multi-Select Checkboxes & Bulk Actions for ALL Setup & Data Tables ---------- */
  function extractRowId(tr, listKey) {
    const patterns = {
      projects: /openProjectModal\(\s*['"]([^'"]+)['"]\s*\)/,
      departments: /openDeptModal\(\s*['"]([^'"]+)['"]\s*\)|deleteDept\(\s*['"]([^'"]+)['"]\s*\)/,
      milestones: /openMilestoneModal\(\s*['"]([^'"]+)['"]\s*\)|deleteMilestone(?:FromModal)?\(\s*['"]([^'"]+)['"]\s*\)/,
      holidays: /deleteHoliday\(\s*['"]([^'"]+)['"]\s*\)|openHolidayModal\(\s*['"]([^'"]+)['"]\s*\)/,
    };
    const re = patterns[listKey];
    if (re) {
      const btns = tr.querySelectorAll('button[onclick]');
      for (let i = 0; i < btns.length; i++) {
        const m = (btns[i].getAttribute('onclick') || '').match(re);
        if (m) return m[1] || m[2] || '';
      }
    }
    return tr.getAttribute('data-id') || '';
  }

  function bulkUpdateMilestoneStatus(ids, nextStatus) {
    const db = getDb();
    const idSet = ids instanceof Set ? ids : new Set(Array.isArray(ids) ? ids.map(String) : []);
    const valid = ['Pending', 'In Progress', 'At Risk', 'Completed'];
    const st = valid.includes(nextStatus) ? nextStatus : 'Pending';
    if (!idSet.size || !Array.isArray(db.milestones)) return 0;
    if (typeof pushUndoState === 'function') pushUndoState(`Bulk status "${st}" (${idSet.size} milestones)`);
    let count = 0;
    db.milestones.forEach(m => {
      if (m && idSet.has(String(m.id))) { m.status = st; count++; }
    });
    if (count > 0) {
      if (typeof recordChange === 'function') recordChange('Milestone', `Bulk set ${count} milestone(s) to ${st}`);
      else persistAppChanges();
      if (typeof renderAll === 'function') renderAll();
      toast(`Updated ${count} milestone(s) to ${st}.`, 'success', { undoable: true });
    }
    return count;
  }

  function bulkShiftMilestones(ids, deltaWeeks) {
    const db = getDb();
    const idSet = ids instanceof Set ? ids : new Set(Array.isArray(ids) ? ids.map(String) : []);
    const wks = Math.trunc(Number(deltaWeeks) || 0);
    if (!idSet.size || !wks || !Array.isArray(db.milestones)) return 0;
    const shiftFn = typeof addDaysToISODate === 'function'
      ? addDaysToISODate
      : (iso, days) => {
          const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (!m) return iso;
          const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
          return d.toISOString().slice(0, 10);
        };
    if (typeof pushUndoState === 'function') pushUndoState(`Bulk shift ${idSet.size} milestone(s) by ${wks > 0 ? '+' : ''}${wks}w`);
    let count = 0;
    db.milestones.forEach(m => {
      if (m && idSet.has(String(m.id)) && m.date) {
        if (!m.baselineDate) m.baselineDate = m.date;
        m.date = shiftFn(m.date, wks * 7);
        count++;
      }
    });
    if (count > 0) {
      if (typeof recordChange === 'function') recordChange('Milestone', `Bulk shifted ${count} milestone(s) by ${wks > 0 ? '+' : ''}${wks}w`);
      else persistAppChanges();
      if (typeof renderAll === 'function') renderAll();
      toast(`Shifted ${count} milestone(s) by ${wks > 0 ? '+' : ''}${wks}w (baseline preserved).`, 'success', { undoable: true });
    }
    return count;
  }

  function wireBulkEventsForList(container, listKey, onDelete, onArchive, onUnarchive) {
    const bar = container.querySelector(`#ppBulkBar-${listKey}`);
    const countEl = container.querySelector(`[data-pp-bulk-count="${listKey}"]`);
    const selAll = container.querySelector(`[data-pp-sel-all="${listKey}"]`);
    const getChecked = () => new Set(Array.from(container.querySelectorAll(`input[data-pp-row-cb="${listKey}"]:checked`)).map(cb => cb.value));

    function updateBar() {
      const ids = getChecked();
      if (countEl) countEl.textContent = `${ids.size} selected`;
      if (bar) bar.classList.toggle('pp-bulk-active', ids.size > 0);
      const allCbs = container.querySelectorAll(`input[data-pp-row-cb="${listKey}"]`);
      if (selAll) selAll.checked = allCbs.length > 0 && ids.size === allCbs.length;
    }

    if (selAll && !selAll.__ppWired) {
      selAll.__ppWired = true;
      selAll.addEventListener('change', () => {
        container.querySelectorAll(`input[data-pp-row-cb="${listKey}"]`).forEach(cb => { cb.checked = selAll.checked; });
        updateBar();
      });
    }

    container.querySelectorAll(`input[data-pp-row-cb="${listKey}"]`).forEach(cb => {
      if (cb.__ppWired) return;
      cb.__ppWired = true;
      cb.addEventListener('change', updateBar);
    });

    const clearBtn = container.querySelector(`[data-pp-bulk-clear="${listKey}"]`);
    if (clearBtn && !clearBtn.__ppWired) {
      clearBtn.__ppWired = true;
      clearBtn.addEventListener('click', () => {
        container.querySelectorAll(`input[data-pp-row-cb="${listKey}"]`).forEach(cb => { cb.checked = false; });
        if (selAll) selAll.checked = false;
        updateBar();
      });
    }

    const delBtn = container.querySelector(`[data-pp-bulk-del="${listKey}"]`);
    if (delBtn && !delBtn.__ppWired) {
      delBtn.__ppWired = true;
      delBtn.addEventListener('click', async () => {
        const ids = getChecked();
        if (!ids.size) return;
        const ok = typeof ppConfirmAction === 'function'
          ? await ppConfirmAction({
              title: `Delete ${ids.size} Selected ${listKey}`,
              message: `Permanently delete ${ids.size} selected item${ids.size === 1 ? '' : 's'} from ${listKey}${listKey === 'projects' || listKey === 'departments' ? ' along with their linked allocations, notes, and overrides' : ''}?`,
              confirmLabel: `Delete ${ids.size} Item${ids.size === 1 ? '' : 's'}`,
            })
          : (typeof window !== 'undefined' && typeof window.confirm === 'function'
              ? window.confirm(`Delete ${ids.size} selected item(s)?`)
              : true);
        if (!ok) return;
        onDelete(ids);
      });
    }

    const archBtn = container.querySelector(`[data-pp-bulk-archive="${listKey}"]`);
    if (archBtn && onArchive && !archBtn.__ppWired) {
      archBtn.__ppWired = true;
      archBtn.addEventListener('click', () => {
        const ids = getChecked();
        if (ids.size) onArchive(ids);
      });
    }

    const unarchBtn = container.querySelector(`[data-pp-bulk-unarchive="${listKey}"]`);
    if (unarchBtn && onUnarchive && !unarchBtn.__ppWired) {
      unarchBtn.__ppWired = true;
      unarchBtn.addEventListener('click', () => {
        const ids = getChecked();
        if (ids.size) onUnarchive(ids);
      });
    }

    if (listKey === 'milestones') {
      const stBtn = container.querySelector('[data-pp-bulk-ms-apply-status]');
      if (stBtn && !stBtn.__ppWired) {
        stBtn.__ppWired = true;
        stBtn.addEventListener('click', () => {
          const ids = getChecked();
          const sel = container.querySelector('[data-pp-bulk-ms-status]');
          if (ids.size && sel) bulkUpdateMilestoneStatus(ids, sel.value);
        });
      }
      const shBtn = container.querySelector('[data-pp-bulk-ms-shift]');
      if (shBtn && !shBtn.__ppWired) {
        shBtn.__ppWired = true;
        shBtn.addEventListener('click', () => {
          const ids = getChecked();
          const inp = container.querySelector('[data-pp-bulk-ms-shift-wks]');
          const wks = inp ? parseInt(inp.value, 10) : 0;
          if (ids.size && wks) bulkShiftMilestones(ids, wks);
        });
      }
    }

    updateBar();
  }

  function enhanceDataTable(tbodyId, listKey, dbCollectionKey, allowArchive) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody || typeof tbody.closest !== 'function') return;
    const table = tbody.closest('table');
    if (!table || !table.parentElement) return;
    injectStyles();

    const wrapper = table.parentElement;
    if (!document.getElementById(`ppBulkBar-${listKey}`)) {
      const bar = document.createElement('div');
      bar.id = `ppBulkBar-${listKey}`;
      bar.className = 'pp-bulk-bar';
      const msBulkControls = listKey === 'milestones'
        ? `<select class="pp-people-select" data-pp-bulk-ms-status aria-label="Bulk milestone status">
             <option value="Pending">Pending</option>
             <option value="In Progress">In Progress</option>
             <option value="At Risk">At Risk</option>
             <option value="Completed">Completed</option>
           </select>
           <button type="button" class="pp-bulk-btn" data-pp-bulk-ms-apply-status>Set Status</button>
           <input type="number" class="pp-people-input" data-pp-bulk-ms-shift-wks value="1" min="-52" max="52" style="width:3.6rem;padding:.2rem .35rem" aria-label="Weeks to shift selected milestones" />
           <button type="button" class="pp-bulk-btn pp-bulk-btn-amber" data-pp-bulk-ms-shift>Shift wks</button>`
        : '';
      bar.innerHTML = `
        <span data-pp-bulk-count="${listKey}">0 selected</span>
        <div class="pp-bulk-actions">
          ${allowArchive ? `<button type="button" class="pp-bulk-btn pp-bulk-btn-amber" data-pp-bulk-archive="${listKey}">Archive Selected</button>` : ''}
          ${allowArchive ? `<button type="button" class="pp-bulk-btn" data-pp-bulk-unarchive="${listKey}">Unarchive Selected</button>` : ''}
          ${msBulkControls}
          <button type="button" class="pp-bulk-btn pp-bulk-btn-danger" data-pp-bulk-del="${listKey}">Delete Selected</button>
          <button type="button" class="pp-bulk-btn" data-pp-bulk-clear="${listKey}" title="Clear selection">Clear</button>
        </div>`;
      wrapper.insertBefore(bar, table);
    }

    const theadRow = table.querySelector('thead tr');
    if (theadRow && !theadRow.querySelector(`[data-pp-sel-all="${listKey}"]`)) {
      const th = document.createElement('th');
      th.className = 'pp-sel-col';
      th.innerHTML = `<input type="checkbox" class="pp-sel-cb" data-pp-sel-all="${listKey}" aria-label="Select all ${listKey}" />`;
      theadRow.insertBefore(th, theadRow.firstChild);
    }

    tbody.querySelectorAll('tr').forEach(tr => {
      if (tr.querySelector(`[data-pp-row-cb="${listKey}"]`)) return;
      const rowId = extractRowId(tr, listKey);
      if (!rowId) {
        if (tr.children.length === 1 && tr.children[0].hasAttribute && tr.children[0].hasAttribute('colspan') && theadRow) {
          tr.children[0].colSpan = theadRow.children.length;
        }
        return;
      }
      const td = document.createElement('td');
      td.className = 'pp-sel-col';
      td.innerHTML = `<input type="checkbox" class="pp-sel-cb" data-pp-row-cb="${listKey}" value="${esc(rowId)}" aria-label="Select row" />`;
      tr.insertBefore(td, tr.firstChild);
    });

    wireBulkEventsForList(
      wrapper,
      listKey,
      (ids) => {
        const db = getDb();
        if (!Array.isArray(db[dbCollectionKey])) return;
        if (typeof pushUndoState === 'function') pushUndoState(`Bulk delete ${ids.size} ${listKey}`);
        db[dbCollectionKey] = db[dbCollectionKey].filter(item => !ids.has(String(item.id)));
        if (dbCollectionKey === 'projects') {
          if (db.allocations && typeof db.allocations === 'object') {
            Object.keys(db.allocations).forEach(k => { if (ids.has(String(k.split('::')[1]))) delete db.allocations[k]; });
          }
          if (db.comments && typeof db.comments === 'object') {
            Object.keys(db.comments).forEach(k => { if (ids.has(String(k.split('::')[1]))) delete db.comments[k]; });
          }
          if (Array.isArray(db.milestones)) {
            db.milestones = db.milestones.filter(m => !ids.has(String(m.projectId)));
          }
          if (Array.isArray(db.allocationTasks)) {
            db.allocationTasks = db.allocationTasks.filter(t => t && !ids.has(String(t.projectId)));
          }
          if (Array.isArray(db.externalCosts)) {
            db.externalCosts = db.externalCosts.filter(c => c && !ids.has(String(c.projectId)));
          }
          if (db.settings && Array.isArray(db.settings.externalCosts)) {
            db.settings.externalCosts = db.settings.externalCosts.filter(c => c && !ids.has(String(c.projectId)));
          }
          if (typeof ui !== 'undefined' && ids.has(String(ui.filterProj))) ui.filterProj = 'all';
          if (typeof ui !== 'undefined' && ids.has(String(ui.spotlightProjId))) ui.spotlightProjId = '';
        } else if (dbCollectionKey === 'departments') {
          if (db.allocations && typeof db.allocations === 'object') {
            Object.keys(db.allocations).forEach(k => { if (ids.has(String(k.split('::')[0]))) delete db.allocations[k]; });
          }
          if (db.comments && typeof db.comments === 'object') {
            Object.keys(db.comments).forEach(k => { if (ids.has(String(k.split('::')[0]))) delete db.comments[k]; });
          }
          if (db.capacityOverrides && typeof db.capacityOverrides === 'object') {
            Object.keys(db.capacityOverrides).forEach(k => { if (ids.has(String(k.split('::')[0]))) delete db.capacityOverrides[k]; });
          }
          if (Array.isArray(db.allocationTasks)) {
            db.allocationTasks = db.allocationTasks.filter(t => t && !ids.has(String(t.deptId)));
          }
          if (Array.isArray(db.milestones)) {
            db.milestones.forEach(m => { if (m && ids.has(String(m.deptId))) m.deptId = ''; });
          }
          if (db.settings && db.settings.deptLastCheckIn) {
            ids.forEach(delId => { if (delId in db.settings.deptLastCheckIn) delete db.settings.deptLastCheckIn[delId]; });
          }
          if (db.accessControl && Array.isArray(db.accessControl.users)) {
            db.accessControl.users.forEach(u => { if (u && ids.has(String(u.defaultDeptId))) u.defaultDeptId = ''; });
          }
          if (typeof ui !== 'undefined' && ids.has(String(ui.filterDept))) ui.filterDept = 'all';
        }
        if (typeof recordChange === 'function') recordChange('Setup', `Bulk deleted ${ids.size} ${listKey} item(s)`);
        else persistAppChanges();
        if (typeof renderAll === 'function') renderAll();
        toast(`Deleted ${ids.size} ${listKey} item(s).`, 'success', { undoable: true });
      },
      allowArchive ? (ids) => {
        const db = getDb();
        if (typeof pushUndoState === 'function') pushUndoState(`Bulk archive ${ids.size} project(s)`);
        (db.projects || []).forEach(p => { if (ids.has(String(p.id))) p.archived = true; });
        if (typeof recordChange === 'function') recordChange('Project', `Archived ${ids.size} project(s)`);
        else persistAppChanges();
        if (typeof renderAll === 'function') renderAll();
        toast(`Archived ${ids.size} project(s).`, 'success', { undoable: true });
      } : null,
      allowArchive ? (ids) => {
        const db = getDb();
        if (typeof pushUndoState === 'function') pushUndoState(`Bulk unarchive ${ids.size} project(s)`);
        (db.projects || []).forEach(p => { if (ids.has(String(p.id))) p.archived = false; });
        if (typeof recordChange === 'function') recordChange('Project', `Unarchived ${ids.size} project(s)`);
        else persistAppChanges();
        if (typeof renderAll === 'function') renderAll();
        toast(`Unarchived ${ids.size} project(s).`, 'success', { undoable: true });
      } : null
    );
  }

  function enhanceAllSetupDataLists() {
    enhanceDataTable('dataProjectsBody', 'projects', 'projects', true);
    enhanceDataTable('dataDeptsBody', 'departments', 'departments', false);
    enhanceDataTable('dataDepartmentsBody', 'departments', 'departments', false);
    enhanceDataTable('dataMilestonesBody', 'milestones', 'milestones', false);
    enhanceDataTable('dataHolidaysBody', 'holidays', 'holidays', false);
    renderPeopleDirectorySection();
  }

  if (globalThis.ppHooks && typeof globalThis.ppHooks.on === 'function') {
    globalThis.ppHooks.on('data:rendered', enhanceAllSetupDataLists);
    globalThis.ppHooks.on('projects:rendered', () => {
      enhanceDataTable('dataProjectsBody', 'projects', 'projects', true);
      enhanceDataTable('dataMilestonesBody', 'milestones', 'milestones', false);
    });
  } else {
    if (typeof renderDataTab === 'function') {
      const nativeRenderDataTab = renderDataTab;
      renderDataTab = function (...args) {
        const res = nativeRenderDataTab.apply(this, args);
        enhanceAllSetupDataLists();
        return res;
      };
    }
    if (typeof renderProjectsTab === 'function') {
      const nativeRenderProjectsTab = renderProjectsTab;
      renderProjectsTab = function (...args) {
        const res = nativeRenderProjectsTab.apply(this, args);
        enhanceDataTable('dataProjectsBody', 'projects', 'projects', true);
        enhanceDataTable('dataMilestonesBody', 'milestones', 'milestones', false);
        return res;
      };
    }
  }

  if (typeof MANUAL_SECTIONS !== 'undefined' && Array.isArray(MANUAL_SECTIONS)) {
    const wn = MANUAL_SECTIONS.find(s => s && s.id === 'whatsnew');
    if (wn && typeof wn.bodyHtml === 'string' && !wn.bodyHtml.includes('Owners &amp; Technical Leads Directory')) {
      wn.keywords = `${wn.keywords || ''} project owners technical leads directory dropdown bulk delete archive select`;
      wn.bodyHtml = wn.bodyHtml.replace(
        '</ul>',
        `<li>&bull; <strong>Owners &amp; Technical Leads Directory + Bulk Actions:</strong> Manage a dedicated list of Project Owners and Technical Leads in <strong>Setup</strong> with dropdown pickers in the Projects modal, plus multi-select checkboxes on <strong>Projects &amp; Setup</strong> lists to bulk-delete items or bulk-archive projects.</li></ul>`
      );
    }
  }

  if (typeof globalThis !== 'undefined') {
    globalThis.__ppSetupDirTestApi = {
      getPeople: () => peopleList.slice(),
      addPerson(name, role, code = '', deptId = '') { peopleList.push({ id: makeId('ppl'), code: normalizeCode(code), name, role: role || 'Both', deptId: normalizeDeptId(deptId) }); savePeople(false); },
      updatePerson: updatePersonEntry,
      enhanceProjectModalFields,
      bulkUpdateMilestoneStatus,
      bulkShiftMilestones,
      renderPeopleDirectorySection,
    };
  }
})();

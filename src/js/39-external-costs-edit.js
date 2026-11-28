/* External / Consultant Costs inline editing & project-attributed Spending Split enhancement.
 * Enhances #ppHealthBurnBudgetFrame rendered by 30-health-burn-and-fixes.js:
 * 1. Adds inline Edit (Save/Cancel) controls for every External / Consultant Cost row
 *    (observes #ppHealthBurnBudgetFrame mutations so Edit buttons persist across all re-renders).
 * 2. Replaces the generic "External Consultants (N, project-wide)" row in
 *    "Spending Split by Department & Non-Labour" with individual consultant rows
 *    referencing the specific project they are hired for.
 * Safe in Node.js test environments (guards document/head). */
(function ppExternalCostsEditModule() {
  if (typeof document === 'undefined' || !document.head) return;

  let _enhancing = false;

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtMoney(val, db) {
    if (typeof formatCurrency === 'function') return formatCurrency(val, db);
    const sym = (db && db.settings && (db.settings.currency || db.settings.currencySymbol)) || '€';
    return `${sym}${Math.round(Number(val) || 0).toLocaleString('en-GB')}`;
  }

  function getDbSafe() {
    if (typeof getActiveDB === 'function') return getActiveDB();
    if (typeof liveDB !== 'undefined' && liveDB) return liveDB;
    return null;
  }

  function getActiveExternalCosts(db) {
    if (!db) return [];
    const list = Array.isArray(db.externalCosts) ? db.externalCosts : [];
    const filterProj = (typeof ui !== 'undefined' && ui && ui.filterProj) ? ui.filterProj : 'all';
    const activeProjIds = new Set((db.projects || []).filter((p) => {
      if (!p) return false;
      if (typeof isNonFteProject === 'function' && isNonFteProject(p)) return false;
      if (p.nonFte || p.category === 'admin') return false;
      if (filterProj !== 'all') return p.id === filterProj;
      if (p.archived) return false;
      if (typeof isProjectIncludedInPlan === 'function') return isProjectIncludedInPlan(p);
      return true;
    }).map((p) => p.id));
    return list.filter((c) => c && activeProjIds.has(c.projectId));
  }

  function enhanceSpendingSplitTable(frame, db, extCosts) {
    if (!frame || !extCosts.length) return;
    const projMap = new Map((db.projects || []).map((p) => [p.id, p]));
    const rows = Array.from(frame.querySelectorAll('tbody tr'));
    const targetRow = rows.find((tr) => /External Consultants\s*\(/i.test(tr.textContent || ''));
    if (!targetRow || !targetRow.parentElement) return;

    const extTotal = extCosts.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const cells = targetRow.querySelectorAll('td');
    const colCount = cells.length || 3;

    let grandTotal = 0;
    if (cells.length >= 2) {
      const pctMatch = String(targetRow.textContent || '').match(/(\d+(?:\.\d+)?)%/);
      if (pctMatch && Number(pctMatch[1]) > 0 && extTotal > 0) {
        grandTotal = extTotal / (Number(pctMatch[1]) / 100);
      }
    }

    const sorted = extCosts.slice().sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
    const frag = document.createDocumentFragment();
    sorted.forEach((c) => {
      const amt = Number(c.amount) || 0;
      const proj = projMap.get(c.projectId);
      const projCode = proj ? (proj.code || proj.name || c.projectId) : c.projectId;
      const projName = proj ? (proj.name || projCode) : c.projectId;
      const shareStr = grandTotal > 0 ? `${Math.round((amt / grandTotal) * 100)}%` : '—';
      const periodBadge = c.period ? `<span class="text-[10px] text-slate-400 ml-1">(${esc(c.period)})</span>` : '';

      const tr = document.createElement('tr');
      tr.className = 'border-b border-slate-100';
      tr.setAttribute('data-pp-ext-split-row', c.id);
      if (colCount >= 4) {
        tr.innerHTML = `
          <td class="px-3 py-1.5 text-slate-700 font-medium">
            <span class="inline-flex items-center gap-1.5 flex-wrap">
              <span class="w-2.5 h-2.5 rounded-full shrink-0 bg-sky-500" aria-hidden="true"></span>
              <span>${esc(c.label || 'External Consultant')}</span>
              <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-mono text-[10px] font-bold" title="${esc(projName)}">${esc(projCode)}</span>
              <span class="text-[10px] text-slate-400 truncate max-w-[140px]" title="${esc(projName)}">${esc(projName)}</span>${periodBadge}
            </span>
          </td>
          <td class="px-3 py-1.5 text-right text-slate-400 tabular-nums">—</td>
          <td class="px-3 py-1.5 text-right font-bold text-slate-800 tabular-nums whitespace-nowrap">${esc(fmtMoney(amt, db))}</td>
          <td class="px-3 py-1.5 text-right text-slate-500 tabular-nums whitespace-nowrap">${esc(shareStr)}</td>`;
      } else {
        tr.innerHTML = `
          <td class="px-3 py-1.5 text-slate-700 font-medium">
            <span class="inline-flex items-center gap-1.5 flex-wrap">
              <span class="w-2.5 h-2.5 rounded-full shrink-0 bg-sky-500" aria-hidden="true"></span>
              <span>${esc(c.label || 'External Consultant')}</span>
              <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-mono text-[10px] font-bold" title="${esc(projName)}">${esc(projCode)}</span>
              <span class="text-[10px] text-slate-400 truncate max-w-[140px]" title="${esc(projName)}">${esc(projName)}</span>${periodBadge}
            </span>
          </td>
          <td class="px-3 py-1.5 text-right font-bold text-slate-800 tabular-nums whitespace-nowrap">${esc(fmtMoney(amt, db))}</td>
          <td class="px-3 py-1.5 text-right text-slate-500 tabular-nums whitespace-nowrap">${esc(shareStr)}</td>`;
      }
      frag.appendChild(tr);
    });

    targetRow.parentElement.replaceChild(frag, targetRow);
  }

  function resolveEntryForRow(tr, extCosts, idx) {
    // 1. Match by any data-* attribute on buttons inside the row
    const btns = Array.from(tr.querySelectorAll('button'));
    for (const btn of btns) {
      for (const attr of Array.from(btn.attributes || [])) {
        if (attr.name.startsWith('data-') && attr.value) {
          const hit = extCosts.find((c) => c && c.id === attr.value);
          if (hit) return hit;
        }
      }
    }
    // 2. Fallback to row index
    return extCosts[idx] || null;
  }

  function enhanceExternalCostsTable(frame, db, extCosts) {
    if (!frame || !extCosts.length) return;
    const tables = Array.from(frame.querySelectorAll('table'));
    // Find the External / Consultant Costs table (its container has "External / Consultant Costs" header)
    const extTable = tables.find((tbl) => {
      const box = tbl.closest('div.rounded-xl, div.border') || tbl.parentElement;
      return box && /External\s*\/\s*Consultant\s*Costs/i.test(box.textContent || '');
    });
    if (!extTable) return;
    const tbody = extTable.querySelector('tbody');
    if (!tbody) return;

    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.forEach((tr, idx) => {
      if (tr.querySelector('[data-pp-edit-save]')) return; // currently in edit mode
      if (tr.querySelector('td[colspan]')) return; // empty state row
      const entry = resolveEntryForRow(tr, extCosts, idx);
      if (!entry) return;
      const actionCell = tr.lastElementChild;
      if (!actionCell || actionCell.querySelector('[data-pp-ext-edit]')) return;

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.setAttribute('data-pp-ext-edit', entry.id);
      editBtn.className = 'text-[11px] font-bold text-indigo-600 hover:text-indigo-800 mr-2 cursor-pointer';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('aria-label', `Edit external cost ${entry.label || ''}`);
      actionCell.insertBefore(editBtn, actionCell.firstChild);

      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openInlineEditRow(tr, entry, db);
      });
    });
  }

  function openInlineEditRow(tr, entry, db) {
    const projs = (db.projects || []).filter((p) => p && !p.archived && !p.nonFte && p.category !== 'admin');
    const projOptions = projs.map((p) => {
      const sel = p.id === entry.projectId ? 'selected' : '';
      return `<option value="${esc(p.id)}" ${sel}>${esc(p.code ? `${p.code} — ${p.name}` : p.name)}</option>`;
    }).join('');

    _enhancing = true;
    try {
      tr.innerHTML = `
        <td class="px-2 py-1.5">
          <select data-pp-edit-proj class="w-full text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white">${projOptions}</select>
        </td>
        <td class="px-2 py-1.5">
          <input type="text" data-pp-edit-label value="${esc(entry.label || '')}" placeholder="Consultant / description" class="w-full text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white" />
        </td>
        <td class="px-2 py-1.5">
          <input type="text" data-pp-edit-period value="${esc(entry.period || '')}" placeholder="YYYY-MM or YYYY-Www" class="w-full text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white font-mono" />
        </td>
        <td class="px-2 py-1.5">
          <input type="number" data-pp-edit-amount value="${esc(entry.amount ?? 0)}" min="0" step="any" class="w-24 text-right text-[11px] rounded border border-slate-300 px-1.5 py-1 bg-white tabular-nums" />
        </td>
        <td class="px-2 py-1.5 text-right whitespace-nowrap">
          <button type="button" data-pp-edit-save class="px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 mr-1 cursor-pointer">Save</button>
          <button type="button" data-pp-edit-cancel class="px-2 py-0.5 rounded border border-slate-300 text-slate-600 text-[11px] font-bold hover:bg-slate-100 cursor-pointer">Cancel</button>
        </td>`;
    } finally {
      _enhancing = false;
    }

    const saveBtn = tr.querySelector('[data-pp-edit-save]');
    const cancelBtn = tr.querySelector('[data-pp-edit-cancel]');

    saveBtn?.addEventListener('click', () => {
      const freshDb = getDbSafe();
      if (!freshDb || !Array.isArray(freshDb.externalCosts)) return;
      const rec = freshDb.externalCosts.find((x) => x && x.id === entry.id);
      if (!rec) return;

      const newProjId = tr.querySelector('[data-pp-edit-proj]')?.value || rec.projectId;
      const newLabel = String(tr.querySelector('[data-pp-edit-label]')?.value || '').trim();
      const newPeriod = String(tr.querySelector('[data-pp-edit-period]')?.value || '').trim();
      const newAmount = Number(tr.querySelector('[data-pp-edit-amount]')?.value);

      if (!newLabel || !Number.isFinite(newAmount) || newAmount < 0) {
        if (typeof showToast === 'function') showToast('Please enter a valid description and non-negative amount.', 'error');
        return;
      }

      rec.projectId = newProjId;
      rec.label = newLabel;
      rec.period = newPeriod;
      rec.amount = Math.round(newAmount * 100) / 100;

      if (typeof recordChange === 'function') {
        recordChange('Finance', `Updated external cost: ${rec.label} (${fmtMoney(rec.amount, freshDb)})`);
      } else if (typeof touchDBAndSave === 'function') {
        touchDBAndSave();
      }
      if (typeof showToast === 'function') showToast(`Updated external cost "${rec.label}"`, 'success');
      if (typeof renderAll === 'function') renderAll();
      else if (typeof renderHealthDashboard === 'function') renderHealthDashboard();
    });

    cancelBtn?.addEventListener('click', () => {
      if (typeof renderHealthDashboard === 'function') renderHealthDashboard();
    });
  }

  function enhanceExternalCostsUI() {
    if (_enhancing) return;
    const frame = document.getElementById('ppHealthBurnBudgetFrame');
    if (!frame) return;
    const db = getDbSafe();
    if (!db) return;
    _enhancing = true;
    try {
      const extCosts = getActiveExternalCosts(db);
      enhanceSpendingSplitTable(frame, db, extCosts);
      enhanceExternalCostsTable(frame, db, extCosts);
    } finally {
      _enhancing = false;
    }
  }

  // Observe #tab-health so any re-render of #ppHealthBurnBudgetFrame gets enhanced automatically
  function wireObserver() {
    if (typeof MutationObserver === 'undefined' || document.__ppExtEditObs) return;
    const target = document.getElementById('tab-health') || document.body;
    if (!target) return;
    document.__ppExtEditObs = new MutationObserver(() => {
      if (!_enhancing && document.getElementById('ppHealthBurnBudgetFrame')) {
        enhanceExternalCostsUI();
      }
    });
    document.__ppExtEditObs.observe(target, { childList: true, subtree: true });
  }

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try {
        wireObserver();
        enhanceExternalCostsUI();
      } catch (_e) {}
      return res;
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireObserver);
  } else {
    wireObserver();
  }

  globalThis.ppEnhanceExternalCostsUI = enhanceExternalCostsUI;
})();

/* Cross-project PBS Lead Time vs. Milestones risk card for Health & Evolution.
 * Evaluates all PBS items with a leadTime (wks) and linked Milestone date across visible projects.
 * Highlights projected ETA slips, supports At Risk / All filter, and links directly to each project's PBS.
 * Safe in Node.js test environments (guards document/head). */
(function ppHealthPbsLeadTimeModule() {
  if (typeof document === 'undefined' || !document.head) return;

  const STYLE_ID = 'pp-health-pbs-lead-style';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #ppHealthPbsLeadCard .pp-hlt-chip {
        display: inline-flex;
        align-items: center;
        padding: .24rem .6rem;
        border-radius: 9999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #475569;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      #ppHealthPbsLeadCard .pp-hlt-chip.is-active { background: #eef2ff; border-color: #6366f1; color: #3730a3; }
      #ppHealthPbsLeadCard .pp-hlt-badge-risk { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 800; background: #ffe4e6; color: #9f1239; }
      #ppHealthPbsLeadCard .pp-hlt-badge-tight { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 700; background: #fef3c7; color: #92400e; }
      #ppHealthPbsLeadCard .pp-hlt-badge-ok { display: inline-block; padding: .1rem .45rem; border-radius: 9999px; font-size: 10px; font-weight: 700; background: #dcfce7; color: #166534; }
      html.dark #ppHealthPbsLeadCard .pp-hlt-chip, body.dark #ppHealthPbsLeadCard .pp-hlt-chip { background: #0f172a; border-color: #475569; color: #cbd5e1; }
      html.dark #ppHealthPbsLeadCard .pp-hlt-chip.is-active, body.dark #ppHealthPbsLeadCard .pp-hlt-chip.is-active { background: rgba(79, 70, 229, .3); border-color: #818cf8; color: #c7d2fe; }
      html.dark #ppHealthPbsLeadCard .pp-hlt-badge-risk, body.dark #ppHealthPbsLeadCard .pp-hlt-badge-risk { background: rgba(190, 18, 60, .28); color: #fda4af; }
      html.dark #ppHealthPbsLeadCard .pp-hlt-badge-tight, body.dark #ppHealthPbsLeadCard .pp-hlt-badge-tight { background: rgba(180, 83, 9, .28); color: #fde68a; }
      html.dark #ppHealthPbsLeadCard .pp-hlt-badge-ok, body.dark #ppHealthPbsLeadCard .pp-hlt-badge-ok { background: rgba(5, 150, 105, .28); color: #6ee7b7; }
    `;
    document.head.appendChild(style);
  }

  const state = {
    filter: 'all', // 'all' | 'risk'
  };

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(str);
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseIsoUtc(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatIsoUtc(ms) {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getPbsDocForProject(projId) {
    const P = globalThis.__ppPbsV2;
    const C = P && P.core;
    if (!C) return null;
    if (C.state && C.state.activeProjectId === projId && C.state.activeDoc) return C.state.activeDoc;
    if (typeof C.getCache === 'function') {
      const cache = C.getCache();
      if (cache && cache[projId]) return cache[projId];
    }
    if (C.state && C.state.cache && C.state.cache[projId]) return C.state.cache[projId];
    return null;
  }

  function collectLeadTimeRows(db) {
    const msById = new Map((db.milestones || []).map((m) => [m.id, m]));
    const visibleProjs = (db.projects || []).filter((p) => {
      if (!p || p.archived) return false;
      if (ui && ui.filterProj !== 'all' && p.id !== ui.filterProj) return false;
      /* Same tentative rule as the other Health cards: hidden unless Include Tentative is on or the project is selected. */
      if (p.tentative && ui && !ui.includeTentative && ui.filterProj !== p.id) return false;
      return true;
    });

    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const rows = [];
    /* A locked session must not surface PBS data held in memory. */
    if (typeof ppIsSessionLocked === 'function' && ppIsSessionLocked()) return rows;

    visibleProjs.forEach((proj) => {
      const doc = getPbsDocForProject(proj.id);
      if (!doc || !Array.isArray(doc.items)) return;
      doc.items.forEach((it) => {
        if (!it || typeof it.leadTime !== 'number' || !Number.isFinite(it.leadTime) || it.leadTime <= 0) return;
        if (ui && ui.filterDept !== 'all' && it.deptId !== ui.filterDept) return;
        const ms = it.milestoneId ? msById.get(it.milestoneId) : null;
        if (!ms || !ms.date || (ms.projectId && ms.projectId !== proj.id)) return;
        if (/^(completed|done)$/i.test(String(ms.status || '').trim())) return;
        const msMs = parseIsoUtc(ms.date);
        if (msMs === null) return;

        const etaMs = todayMs + Math.ceil(it.leadTime * 7) * 86400000;
        const deltaWeeks = Math.round(((etaMs - msMs) / (7 * 86400000)) * 10) / 10;
        const delivered = it.maturity === 'Delivered' || /^(received|in stock|delivered)$/i.test(String(it.procurementStatus || '').trim());
        let status = 'ok';
        if (!delivered && deltaWeeks > 0) status = 'risk';
        else if (!delivered && deltaWeeks > -2) status = 'tight';

        rows.push({
          proj,
          item: it,
          ms,
          etaIso: formatIsoUtc(etaMs),
          deltaWeeks,
          delivered,
          status,
        });
      });
    });

    const statusRank = (r) => (r.delivered ? 3 : r.status === 'risk' ? 0 : r.status === 'tight' ? 1 : 2);
    rows.sort((a, b) => (statusRank(a) - statusRank(b)) || (b.deltaWeeks - a.deltaWeeks));
    return rows;
  }

  function renderHealthPbsLeadTime() {
    if (typeof getActiveDB !== 'function') return;
    const mountHost = document.getElementById('healthMountPbsLeadtime');
    const anchor = document.getElementById('ppHealthParetoCard') || document.getElementById('healthCapacityHeatmap');
    const anchorCard = anchor ? (anchor.id === 'ppHealthParetoCard' ? anchor : (anchor.closest('div.bg-white, section') || anchor.parentElement)) : null;
    if (!mountHost && (!anchorCard || !anchorCard.parentElement)) return;

    let card = document.getElementById('ppHealthPbsLeadCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'ppHealthPbsLeadCard';
      card.className = 'bg-white rounded-2xl border border-slate-200 p-4 md:p-5 shadow-xs space-y-3';
      if (mountHost) mountHost.appendChild(card);
      else anchorCard.insertAdjacentElement('afterend', card);
    } else if (mountHost && card.parentElement !== mountHost) {
      mountHost.appendChild(card);
    }
    if (card.classList) {
      const hideCard = typeof ui !== 'undefined' && ui && ui.healthSubTab && ui.healthSubTab !== 'delivery';
      card.classList.toggle('hidden', Boolean(hideCard));
    }

    const db = getActiveDB();
    const allRows = collectLeadTimeRows(db);
    const riskRows = allRows.filter((r) => r.status === 'risk');
    const shownRows = state.filter === 'risk' ? riskRows : allRows;
    const worstSlip = riskRows.length ? riskRows[0].deltaWeeks : 0;

    const filterChips = [
      ['all', `All Linked (${allRows.length})`],
      ['risk', `At Risk (${riskRows.length})`],
    ].map(([k, lbl]) => `<button type="button" class="pp-hlt-chip ${state.filter === k ? 'is-active' : ''}" data-hlt-filter="${k}">${lbl}</button>`).join('');

    const kpisHtml = allRows.length ? `
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">At-Risk Deliverables</div>
          <div class="text-base font-extrabold ${riskRows.length > 0 ? 'text-rose-600' : 'text-emerald-600'} tabular-nums mt-0.5">${riskRows.length} / ${allRows.length}</div>
          <div class="text-[11px] text-slate-500">Projected ETA past milestone</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Worst Lead Slip</div>
          <div class="text-base font-extrabold ${worstSlip > 0 ? 'text-rose-600' : 'text-slate-900'} tabular-nums mt-0.5">${worstSlip > 0 ? `+${worstSlip} wks` : 'None'}</div>
          <div class="text-[11px] text-slate-500">${riskRows.length ? esc(riskRows[0].item.name) : 'All linked items on track'}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tracked PBS Items</div>
          <div class="text-base font-extrabold text-indigo-600 tabular-nums mt-0.5">${allRows.length}</div>
          <div class="text-[11px] text-slate-500">With both lead time &amp; milestone</div>
        </div>
      </div>` : '';

    const canOpenPbs = typeof ppCanAccessTab !== 'function' || ppCanAccessTab('projects') || ppCanAccessTab('data');
    const trHtml = shownRows.map((r) => {
      const badgeCls = r.status === 'risk' ? 'pp-hlt-badge-risk' : r.status === 'tight' ? 'pp-hlt-badge-tight' : 'pp-hlt-badge-ok';
      const slipLabel = r.delivered
        ? 'Received'
        : r.deltaWeeks > 0
          ? `+${r.deltaWeeks}w slip`
          : `${Math.abs(r.deltaWeeks)}w buffer`;
      const projLabel = esc(r.proj.code || r.proj.name);
      const projCell = canOpenPbs
        ? `<button type="button" class="font-bold text-indigo-600 hover:underline text-left" data-hlt-open-pbs="${esc(r.proj.id)}">${projLabel}</button>`
        : `<span class="font-bold text-slate-700">${projLabel}</span>`;
      return `
        <tr class="border-b border-slate-100">
          <td class="px-3 py-1.5 whitespace-nowrap">
            ${projCell}
          </td>
          <td class="px-3 py-1.5 font-semibold text-slate-800"><span class="font-mono text-[10px] text-slate-400 mr-1">${esc(r.item.code)}</span>${esc(r.item.name)}</td>
          <td class="px-3 py-1.5 text-slate-700">${esc(r.ms.title)}</td>
          <td class="px-3 py-1.5 text-center tabular-nums whitespace-nowrap">${esc(r.ms.date)}</td>
          <td class="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">${r.item.leadTime} wks</td>
          <td class="px-3 py-1.5 text-center tabular-nums whitespace-nowrap">${esc(r.etaIso)}</td>
          <td class="px-3 py-1.5 text-center whitespace-nowrap" data-sort-value="${r.delivered ? -999999 : r.deltaWeeks}"><span class="${badgeCls}">${esc(slipLabel)}</span></td>
          <td class="px-3 py-1.5 text-slate-500 whitespace-nowrap">${esc(r.item.procurementStatus || r.item.maturity || '-')}</td>
        </tr>`;
    }).join('');

    const bodyHtml = shownRows.length ? `
      ${kpisHtml}
      <div class="overflow-x-auto rounded-xl border border-slate-200">
        <table class="w-full text-xs text-left">
          <caption class="sr-only">PBS item lead time versus linked milestone target dates</caption>
          <thead class="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th scope="col" class="px-3 py-2">Project</th>
              <th scope="col" class="px-3 py-2">PBS Item</th>
              <th scope="col" class="px-3 py-2">Milestone</th>
              <th scope="col" class="px-3 py-2 text-center">Target Date</th>
              <th scope="col" class="px-3 py-2 text-right">Lead (wks)</th>
              <th scope="col" class="px-3 py-2 text-center">Projected ETA</th>
              <th scope="col" class="px-3 py-2 text-center">Margin / Slip</th>
              <th scope="col" class="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>${trHtml}</tbody>
        </table>
      </div>` : `${kpisHtml}<p class="text-xs text-slate-400 py-4 text-center">${allRows.length ? 'No at-risk PBS items in the current scope.' : 'No PBS items with both a Lead Time and a linked Milestone found in the active scope.'}</p>`;

    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">PBS Lead Time vs. Milestones</h3>
          <p class="text-[11px] text-slate-500">Compare projected procurement ETAs against target milestone dates across projects.</p>
        </div>
        <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Lead time risk filter">${filterChips}</div>
      </div>
      ${bodyHtml}
    `;

    if (!card.__ppWired) {
      card.__ppWired = true;
      card.addEventListener('click', (e) => {
        const fBtn = e.target && e.target.closest ? e.target.closest('button[data-hlt-filter]') : null;
        if (fBtn) {
          state.filter = fBtn.getAttribute('data-hlt-filter');
          renderHealthPbsLeadTime();
          return;
        }
        const pBtn = e.target && e.target.closest ? e.target.closest('button[data-hlt-open-pbs]') : null;
        if (pBtn && typeof openProjectPbsModal === 'function') {
          if (typeof ppCanAccessTab === 'function' && !(ppCanAccessTab('projects') || ppCanAccessTab('data'))) return;
          openProjectPbsModal(pBtn.getAttribute('data-hlt-open-pbs'));
        }
      });
    }
    if (typeof syncHealthSubTabVisibility === 'function') syncHealthSubTabVisibility();
  }

  if (typeof renderHealthDashboard === 'function') {
    const nativeRenderHealth = renderHealthDashboard;
    renderHealthDashboard = function (...args) {
      const res = nativeRenderHealth.apply(this, args);
      try { renderHealthPbsLeadTime(); } catch (_e) {}
      return res;
    };
  }

  if (typeof ppHooks !== 'undefined' && typeof ppHooks.on === 'function') {
    ppHooks.on('afterPbsCommit', () => {
      if (typeof ui !== 'undefined' && ui && ui.activeTab === 'health') {
        try { renderHealthPbsLeadTime(); } catch (_e) {}
      }
    });
  }

  globalThis.ppRenderHealthPbsLeadTime = renderHealthPbsLeadTime;
})();

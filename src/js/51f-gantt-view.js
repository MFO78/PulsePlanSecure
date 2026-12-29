/* Gantt Module 6/7: Pure HTML/SVG view builder & stylesheet for the per-project Gantt dialog
 * (split-pane WBS table + synchronized SVG timeline, dependency arrows, critical path, overlays). */
(function ppGanttViewModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});
  const DAY_MS = 86400000;
  const ROW_H = 34;
  const HEADER_H = 42;
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return `rgba(${parseInt(clean.slice(0, 2), 16)},${parseInt(clean.slice(2, 4), 16)},${parseInt(clean.slice(4, 6), 16)},${alpha})`;
    }
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      const r = parseInt(clean[0] + clean[0], 16);
      const g = parseInt(clean[1] + clean[1], 16);
      const b = parseInt(clean[2] + clean[2], 16);
      return `rgba(${r},${g},${b},${alpha})`;
    }
    return `rgba(79,70,229,${alpha})`;
  }

  function injectStyles() {
    if (typeof document === 'undefined' || !document.head || document.getElementById('ppGanttStyles')) return;
    const style = document.createElement('style');
    style.id = 'ppGanttStyles';
    style.textContent = `
      dialog#ppGanttDialog { width: min(98vw, 92rem); height: min(92dvh, 58rem); max-width: 98vw; max-height: 94dvh; padding: 0; border: 1px solid var(--border-subtle, #cbd5e1); border-radius: 1.15rem; background: var(--surface-card, #ffffff); color: var(--text-primary, #0f172a); box-shadow: 0 25px 50px -12px rgba(15,23,42,.42); overflow: hidden; font-family: 'Inter', system-ui, -apple-system, sans-serif; }
      dialog#ppGanttDialog:focus { outline: none; }
      dialog#ppGanttDialog.pp-gt-expanded { width: 99vw; height: 97dvh; max-width: 99vw; max-height: 97dvh; border-radius: .75rem; }
      dialog#ppGanttDialog::backdrop { background: rgba(15,23,42,.58); backdrop-filter: blur(3px); }
      .pp-gt-shell { display: flex; flex-direction: column; height: 100%; font-size: 12px; position: relative; }
      .pp-gt-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; padding: .7rem 1rem; border-bottom: 1px solid var(--border-subtle, #e2e8f0); background: var(--surface-card, #ffffff); flex-shrink: 0; }
      .pp-gt-title-row { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; min-width: 0; }
      .pp-gt-title { margin: 0; font-size: 14.5px; font-weight: 800; color: var(--text-heading, #0f172a); }
      .pp-gt-badge { display: inline-flex; align-items: center; gap: .25rem; padding: .18rem .52rem; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: #f1f5f9; color: #334155; border: 1px solid #e2e8f0; }
      .pp-gt-badge-crit { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
      .pp-gt-badge-ok { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
      .pp-gt-badge-warn { background: #fffbeb; color: #b45309; border-color: #fde68a; }
      .pp-gt-badge-info { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
      .pp-gt-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .45rem; padding: .5rem 1rem; background: var(--surface-subtle, #f8fafc); border-bottom: 1px solid var(--border-subtle, #e2e8f0); flex-shrink: 0; }
      .pp-gt-group { display: flex; flex-wrap: wrap; align-items: center; gap: .32rem; }
      .pp-gt-btn { display: inline-flex; align-items: center; gap: .28rem; padding: .34rem .62rem; border-radius: .6rem; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--surface-card, #ffffff); color: var(--text-secondary, #334155); font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 120ms, border-color 120ms, box-shadow 120ms; }
      .pp-gt-btn:hover:not(:disabled) { background: var(--surface-hover, #f1f5f9); }
      .pp-gt-btn:disabled { opacity: .45; cursor: not-allowed; }
      .pp-gt-btn-xs { padding: .2rem .45rem; font-size: 10.5px; border-radius: .45rem; }
      .pp-gt-btn-primary { background: #0d9488; border-color: #0d9488; color: #ffffff; font-weight: 700; }
      .pp-gt-btn-primary:hover:not(:disabled) { background: #0f766e; border-color: #0f766e; }
      .pp-gt-btn-indigo { background: #4f46e5; border-color: #4f46e5; color: #ffffff; font-weight: 700; }
      .pp-gt-btn-indigo:hover:not(:disabled) { background: #4338ca; border-color: #4338ca; }
      .pp-gt-btn-amber { background: #d97706; border-color: #b45309; color: #ffffff; font-weight: 800; box-shadow: 0 1px 3px rgba(217,119,6,.32); }
      .pp-gt-btn-amber:hover:not(:disabled) { background: #b45309; border-color: #92400e; }
      .pp-gt-btn-violet { background: #7c3aed; border-color: #6d28d9; color: #ffffff; font-weight: 700; }
      .pp-gt-btn-violet:hover:not(:disabled) { background: #6d28d9; border-color: #5b21b6; }
      .pp-gt-btn-emerald { background: #059669; border-color: #047857; color: #ffffff; font-weight: 700; }
      .pp-gt-btn-emerald:hover:not(:disabled) { background: #047857; border-color: #065f46; }
      .pp-gt-btn-teal-soft { background: #f0fdfa; border-color: #5eead4; color: #0f766e; font-weight: 700; }
      .pp-gt-btn-teal-soft:hover:not(:disabled) { background: #ccfbf1; }
      .pp-gt-btn-amber-soft { background: #fffbeb; border-color: #fcd34d; color: #92400e; font-weight: 700; }
      .pp-gt-btn-amber-soft:hover:not(:disabled) { background: #fef3c7; }
      .pp-gt-btn-violet-soft { background: #f5f3ff; border-color: #c4b5fd; color: #5b21b6; font-weight: 700; }
      .pp-gt-btn-violet-soft:hover:not(:disabled) { background: #ede9fe; }
      .pp-gt-btn-emerald-soft { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; font-weight: 700; }
      .pp-gt-btn-emerald-soft:hover:not(:disabled) { background: #d1fae5; }
      .pp-gt-btn-sky-soft { background: #f0f9ff; border-color: #7dd3fc; color: #0369a1; font-weight: 700; }
      .pp-gt-btn-sky-soft:hover:not(:disabled) { background: #e0f2fe; }
      .pp-gt-btn-active { background: #e0e7ff; border-color: #818cf8; color: #3730a3; }
      .pp-gt-btn-crit-active { background: #e11d48; border-color: #be123c; color: #ffffff; font-weight: 800; box-shadow: 0 1px 4px rgba(225,29,72,.38); }
      .pp-gt-btn-crit-active:hover:not(:disabled) { background: #be123c; border-color: #9f1239; }
      .pp-gt-btn-drive-active { background: #d97706; border-color: #b45309; color: #ffffff; font-weight: 800; box-shadow: 0 1px 4px rgba(217,119,6,.38); }
      .pp-gt-btn-drive-active:hover:not(:disabled) { background: #b45309; border-color: #92400e; }
      .pp-gt-btn-dot { width: 7px; height: 7px; border-radius: 999px; display: inline-block; flex-shrink: 0; }
      .pp-gt-btn-danger { background: #fff1f2; color: #be123c; border-color: #fda4af; font-weight: 700; }
      .pp-gt-btn-danger:hover:not(:disabled) { background: #ffe4e6; }
      .pp-gt-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .48rem 1rem; font-size: 11px; border-bottom: 1px solid #fde68a; background: #fffbeb; color: #92400e; flex-shrink: 0; }
      .pp-gt-banner-info { border-bottom-color: #bae6fd; background: #f0f9ff; color: #0369a1; }
      .pp-gt-banner-crit { border-bottom-color: #fecdd3; background: #fff1f2; color: #9f1239; }
      .pp-gt-cycle-chip { display: inline-flex; align-items: center; gap: .25rem; padding: .14rem .45rem; border-radius: .4rem; border: 1px solid #fda4af; background: #ffffff; color: #9f1239; font-size: 10.5px; font-weight: 700; cursor: pointer; }
      .pp-gt-cycle-chip:hover { background: #ffe4e6; }
      .pp-gt-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: var(--gt-split-w, 620px) 6px 1fr; overflow: hidden; background: var(--surface-card, #ffffff); }
      .pp-gt-grid-pane { overflow: auto; position: relative; min-width: 0; }
      .pp-gt-splitter { cursor: col-resize; background: var(--border-subtle, #cbd5e1); transition: background-color 120ms; position: relative; }
      .pp-gt-splitter:hover, .pp-gt-splitter.is-dragging { background: #0d9488; }
      .pp-gt-tl-pane { overflow: auto; position: relative; background: var(--surface-card, #ffffff); user-select: none; min-width: 0; }
      table.pp-gt-table { width: 100%; min-width: 630px; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: var(--gt-font-sz, 11.5px); font-variant-numeric: tabular-nums; }
      table.pp-gt-table thead th { position: sticky; top: 0; z-index: 6; box-sizing: border-box; height: ${HEADER_H}px; padding: 0 6px; background: var(--surface-subtle, #e2e8f0); border-bottom: 1.5px solid var(--border-subtle, #94a3b8); border-right: 1px solid var(--border-subtle, #cbd5e1); font-size: 10.5px; font-weight: 700; color: #1e293b; text-align: left; white-space: nowrap; overflow: visible; box-shadow: 0 1px 2px rgba(15,23,42,.06); }
      table.pp-gt-table tbody tr { height: var(--gt-row-h, ${ROW_H}px); max-height: var(--gt-row-h, ${ROW_H}px); transition: background-color 80ms; }
      table.pp-gt-table tbody tr:nth-child(even) { background: rgba(241,245,249,.68); }
      table.pp-gt-table tbody tr.pp-gt-row-sum { background: rgba(226,232,240,.78); font-weight: 700; }
      table.pp-gt-table tbody tr.pp-gt-row-cycle { background: rgba(244,63,94,.08); }
      table.pp-gt-table tbody tr.pp-gt-row-sel { background: rgba(13,148,136,.14); }
      table.pp-gt-table tbody tr:hover,
      table.pp-gt-table tbody tr.pp-gt-row-hover { background: rgba(99,102,241,.11); }
      table.pp-gt-table tbody tr.pp-gt-row-sel:hover,
      table.pp-gt-table tbody tr.pp-gt-row-sel.pp-gt-row-hover { background: rgba(13,148,136,.20); }
      table.pp-gt-table tbody tr.pp-gt-row-done td { color: #64748b; }
      table.pp-gt-table td { box-sizing: border-box; height: var(--gt-row-h, ${ROW_H}px); max-height: var(--gt-row-h, ${ROW_H}px); padding: 0 4px; line-height: 1; border-bottom: 1px solid var(--border-subtle, #e2e8f0); border-right: 1px solid var(--border-subtle, #f1f5f9); vertical-align: middle; overflow: hidden; }
      table.pp-gt-table tbody td input[type="checkbox"] { display: block; margin: 0 auto; width: var(--gt-cb-sz, 13px); height: var(--gt-cb-sz, 13px); }
      .pp-gt-cell-input { box-sizing: border-box; display: block; margin: 0; width: 100%; height: var(--gt-input-h, 24px); max-height: calc(var(--gt-row-h, ${ROW_H}px) - 2px); min-height: 0; line-height: 1; padding: 0 3px; border: 1px solid transparent; border-radius: .35rem; background: transparent; color: inherit; font: inherit; min-width: 0; }
      .pp-gt-cell-input:hover { border-color: #cbd5e1; background: rgba(255,255,255,.7); }
      .pp-gt-cell-input:focus { outline: none; border-color: #0d9488; background: #ffffff; box-shadow: 0 0 0 2px rgba(13,148,136,.18); }
      .pp-gt-num-input { padding: 0 3px; text-align: right; font-variant-numeric: tabular-nums; appearance: textfield; -moz-appearance: textfield; }
      .pp-gt-date-input { font-size: var(--gt-date-sz, 10.5px); padding: 0 2px; text-align: center; font-variant-numeric: tabular-nums; }
      .pp-gt-date-input::-webkit-datetime-edit { padding: 0; line-height: 1; }
      .pp-gt-date-input::-webkit-calendar-picker-indicator { width: var(--gt-cb-sz, 13px); height: var(--gt-cb-sz, 13px); padding: 0; margin: 0; cursor: pointer; }
      .pp-gt-num-input::-webkit-inner-spin-button, .pp-gt-num-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
      .pp-gt-name-wrap { display: flex; align-items: center; gap: 3px; min-width: 0; height: calc(var(--gt-row-h, ${ROW_H}px) - 1px); max-height: calc(var(--gt-row-h, ${ROW_H}px) - 1px); overflow: hidden; line-height: 1; }
      tr.pp-gt-row-compact td { padding-top: 0; padding-bottom: 0; line-height: 1; font-size: var(--gt-fit-font-sz, 9px); cursor: pointer; }
      .pp-gt-fit-cell { display: flex; align-items: center; gap: 2px; min-width: 0; width: 100%; height: calc(var(--gt-row-h, ${ROW_H}px) - 1px); max-height: calc(var(--gt-row-h, ${ROW_H}px) - 1px); overflow: hidden; line-height: 1; }
      .pp-gt-fit-cell-c { justify-content: center; }
      .pp-gt-fit-cell-r { justify-content: flex-end; }
      .pp-gt-fit-txt { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .pp-gt-fit-edit { display: inline-flex; align-items: center; justify-content: center; width: max(12px, var(--gt-caret-sz, 14px)); height: max(8px, calc(var(--gt-row-h, 16px) - 3px)); padding: 0; border: 0; border-radius: 3px; background: transparent; color: #475569; font-size: var(--gt-fit-font-sz, 8.5px); line-height: 1; cursor: pointer; flex-shrink: 0; opacity: .72; }
      .pp-gt-fit-edit:hover, tr.pp-gt-row-sel .pp-gt-fit-edit { opacity: 1; background: rgba(13,148,136,.16); color: #0f766e; }
      .pp-gt-fit-chk { display: inline-flex; align-items: center; justify-content: center; width: var(--gt-fit-box-sz, 10px); height: var(--gt-fit-box-sz, 10px); border: 1px solid #94a3b8; border-radius: 2px; background: #ffffff; cursor: pointer; flex-shrink: 0; }
      .pp-gt-fit-chk.is-on { background: #0d9488; border-color: #0d9488; }
      .pp-gt-fit-done { display: inline-flex; align-items: center; justify-content: center; width: var(--gt-fit-box-sz, 10px); height: var(--gt-fit-box-sz, 10px); border: 1px solid #94a3b8; border-radius: 999px; background: transparent; cursor: pointer; flex-shrink: 0; }
      .pp-gt-fit-done.is-on { background: #059669; border-color: #059669; }
      .pp-gt-fit-done.is-dis { opacity: .35; cursor: default; }
      .pp-gt-crit-cb { accent-color: #e11d48; cursor: pointer; }
      .pp-gt-crit-cb.is-manual { outline: 1.5px solid #e11d48; outline-offset: 1px; border-radius: 2px; }
      .pp-gt-fit-crit { display: inline-flex; align-items: center; justify-content: center; width: var(--gt-fit-box-sz, 10px); height: var(--gt-fit-box-sz, 10px); border: 1px solid #94a3b8; border-radius: 3px; background: transparent; cursor: pointer; flex-shrink: 0; }
      .pp-gt-fit-crit.is-on { background: #e11d48; border-color: #e11d48; }
      .pp-gt-fit-crit.is-dis { opacity: .35; cursor: default; }
      .pp-gt-bar-ro { cursor: pointer; }
      .pp-gt-fit-caret { width: var(--gt-caret-sz, 12px); height: var(--gt-fit-box-sz, 10px); padding: 0; display: inline-flex; align-items: center; justify-content: center; border: 0; background: transparent; cursor: pointer; color: #475569; flex-shrink: 0; font-size: var(--gt-caret-font, 9px); line-height: 1; }
      html.dark .pp-gt-fit-chk, body.dark .pp-gt-fit-chk { background: #0f172a; border-color: #64748b; }
      html.dark .pp-gt-fit-done, body.dark .pp-gt-fit-done { border-color: #64748b; }
      html.dark .pp-gt-fit-caret, body.dark .pp-gt-fit-caret, html.dark .pp-gt-fit-edit, body.dark .pp-gt-fit-edit { color: #cbd5e1; }
      html.dark .pp-gt-fit-edit:hover, html.dark tr.pp-gt-row-sel .pp-gt-fit-edit, body.dark .pp-gt-fit-edit:hover, body.dark tr.pp-gt-row-sel .pp-gt-fit-edit { background: rgba(45,212,191,.22); color: #5eead4; }
      .pp-gt-caret { width: var(--gt-caret-sz, 20px); height: var(--gt-caret-sz, 20px); padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: .35rem; border: 0; background: transparent; cursor: pointer; color: #475569; flex-shrink: 0; font-size: var(--gt-caret-font, 11px); line-height: 1; }
      .pp-gt-caret:hover { background: #e2e8f0; color: #0f172a; }
      .pp-gt-zoom-group { display: inline-flex; align-items: center; gap: 2px; padding: 1px; border-radius: .5rem; border: 1px solid var(--border-subtle, #cbd5e1); background: var(--surface-card, #ffffff); }
      .pp-gt-zoom-group .pp-gt-btn { border: 0; border-radius: .38rem; }
      .pp-gt-zoom-val { font-size: 10px; font-weight: 700; color: #64748b; padding: 0 4px; font-variant-numeric: tabular-nums; min-width: 32px; text-align: center; }
      .pp-gt-toast { position: absolute; right: 1rem; bottom: 1rem; z-index: 45; max-width: 24rem; padding: .5rem .8rem; border-radius: .65rem; background: #0f172a; color: #f8fafc; border: 1px solid #334155; font-size: 11.5px; font-weight: 700; box-shadow: 0 12px 28px rgba(15,23,42,.38); pointer-events: none; }
      .pp-gt-toast-warn { background: #78350f; border-color: #f59e0b; color: #fef3c7; }
      .pp-gt-toast-ok { background: #064e3b; border-color: #10b981; color: #ecfdf5; }
      .pp-gt-toast-err { background: #881337; border-color: #fb7185; color: #fff1f2; }
      .pp-gt-crit-dot { width: min(6px, max(4px, calc(var(--gt-row-h, ${ROW_H}px) - 3px))); height: min(6px, max(4px, calc(var(--gt-row-h, ${ROW_H}px) - 3px))); border-radius: 999px; background: #e11d48; flex-shrink: 0; }
      .pp-gt-drive-dot { width: min(6px, max(4px, calc(var(--gt-row-h, ${ROW_H}px) - 3px))); height: min(6px, max(4px, calc(var(--gt-row-h, ${ROW_H}px) - 3px))); border-radius: 999px; background: #d97706; flex-shrink: 0; }
      .pp-gt-ms-icon { color: #d97706; font-size: min(11px, calc(var(--gt-row-h, ${ROW_H}px) - 5px)); line-height: 1; flex-shrink: 0; }
      .pp-gt-pin-btn { display: inline-flex; align-items: center; padding: 0 3px; height: min(15px, calc(var(--gt-row-h, ${ROW_H}px) - 3px)); line-height: 1; border-radius: 3px; border: 1px solid #fcd34d; background: #fef3c7; color: #92400e; font-size: 8.5px; font-weight: 800; cursor: pointer; flex-shrink: 0; }
      .pp-gt-pin-btn:hover { background: #fde68a; }
      .pp-gt-fit-pin { display: inline-flex; align-items: center; padding: 0 2px; height: max(8px, calc(var(--gt-row-h, 16px) - 3px)); line-height: 1; border-radius: 2px; border: 1px solid #f59e0b; background: #fef3c7; color: #92400e; font-size: var(--gt-fit-font-sz, 7.5px); font-weight: 800; cursor: pointer; flex-shrink: 0; }
      .pp-gt-fit-pin:hover { background: #fde68a; }
      .pp-gt-dept-chip { display: inline-flex; align-items: center; padding: 0 4px; height: min(15px, calc(var(--gt-row-h, ${ROW_H}px) - 3px)); line-height: 1; border-radius: 999px; font-size: 8.5px; font-weight: 800; color: #ffffff; flex-shrink: 0; }
      .pp-gt-tl-inner { position: relative; min-height: 100%; }
      .pp-gt-tl-head { position: sticky; top: 0; z-index: 6; height: ${HEADER_H}px; background: var(--surface-subtle, #e2e8f0); overflow: hidden; box-shadow: 0 1px 2px rgba(15,23,42,.06); }
      .pp-gt-tl-body { position: relative; }
      .pp-gt-tl-row-band { fill: transparent; transition: fill 80ms; }
      .pp-gt-tl-rows .pp-gt-tl-row-band:nth-of-type(even) { fill: rgba(241,245,249,.68); }
      .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sum { fill: rgba(226,232,240,.65); }
      .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel { fill: rgba(13,148,136,.14); }
      .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-hover { fill: rgba(99,102,241,.11); }
      .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel.pp-gt-tl-row-hover { fill: rgba(13,148,136,.20); }
      .pp-gt-bar-group { cursor: grab; }
      .pp-gt-bar-group:active { cursor: grabbing; }
      .pp-gt-bar-group.is-dragging { cursor: grabbing !important; filter: drop-shadow(0 5px 10px rgba(15,23,42,.34)); }
      .pp-gt-bar-group.is-dragging .pp-gt-bar-main,
      .pp-gt-bar-group.is-dragging .pp-gt-ms-diamond { stroke: #0d9488 !important; stroke-width: 2.2 !important; }
      .pp-gt-bar-group.is-resizing .pp-gt-resize-handle { fill: #0d9488; opacity: .9; }
      .pp-gt-drag-ghost { fill: rgba(148,163,184,.18); stroke: #64748b; stroke-width: 1.4; stroke-dasharray: 4 3; pointer-events: none; }
      .pp-gt-drag-guide { stroke: #0d9488; stroke-width: 1.4; stroke-dasharray: 4 3; pointer-events: none; }
      .pp-gt-drag-guide-sub { stroke: #0d9488; stroke-width: 1; stroke-dasharray: 3 3; opacity: .5; pointer-events: none; }
      .pp-gt-tl-pane.is-bar-dragging { cursor: grabbing; }
      .pp-gt-tl-pane.is-bar-resizing { cursor: ew-resize; }
      .pp-gt-link-dot { opacity: 0; cursor: crosshair; transition: opacity 120ms; }
      .pp-gt-bar-group:hover .pp-gt-link-dot, .pp-gt-link-dot:hover { opacity: 1; }
      .pp-gt-resize-handle { cursor: ew-resize; fill: transparent; }
      .pp-gt-resize-handle:hover { fill: rgba(15,23,42,.28); }
      .pp-gt-overlay { position: absolute; inset: 0; z-index: 30; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; padding: 1rem; }
      .pp-gt-modal-card { width: min(96vw, 38rem); max-height: 85vh; overflow-y: auto; border-radius: 1rem; background: var(--surface-card, #ffffff); border: 1px solid var(--border-subtle, #cbd5e1); box-shadow: 0 20px 40px rgba(15,23,42,.35); padding: 1rem 1.15rem; display: flex; flex-direction: column; gap: .75rem; }
      .pp-gt-fc-card { width: min(96vw, 88rem); height: min(90dvh, 56rem); max-height: 90dvh; border-radius: 1rem; background: var(--surface-card, #ffffff); border: 1px solid var(--border-subtle, #cbd5e1); box-shadow: 0 24px 48px rgba(15,23,42,.42); display: flex; flex-direction: column; overflow: hidden; }
      .pp-gt-fc-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .55rem; padding: .7rem 1rem; border-bottom: 1px solid var(--border-subtle, #e2e8f0); background: var(--surface-card, #ffffff); flex-shrink: 0; }
      .pp-gt-fc-filters { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; padding: .48rem 1rem; background: var(--surface-subtle, #f8fafc); border-bottom: 1px solid var(--border-subtle, #e2e8f0); font-size: 11px; flex-shrink: 0; }
      .pp-gt-fc-filters label { display: inline-flex; align-items: center; gap: .3rem; font-weight: 600; color: #334155; white-space: nowrap; cursor: pointer; }
      .pp-gt-fc-filters select { padding: .22rem .42rem; border: 1px solid #cbd5e1; border-radius: .42rem; font-size: 11px; background: var(--surface-card, #ffffff); color: inherit; max-width: 14rem; }
      .pp-gt-fc-viewport { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; background: #e2e8f0; cursor: grab; user-select: none; }
      .pp-gt-fc-viewport.is-panning { cursor: grabbing; }
      .pp-gt-fc-canvas { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; box-shadow: 0 12px 32px rgba(15,23,42,.18); border-radius: 6px; overflow: hidden; background: #f8fafc; }
      .pp-gt-fc-canvas svg { display: block; }
      .pp-gt-fc-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .38rem 1rem; border-top: 1px solid var(--border-subtle, #e2e8f0); background: var(--surface-subtle, #f8fafc); font-size: 10.5px; color: #64748b; flex-shrink: 0; }
      .pp-gt-field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; }
      .pp-gt-field label { display: block; font-size: 10.5px; font-weight: 700; color: #475569; margin-bottom: .2rem; }
      .pp-gt-field input, .pp-gt-field select, .pp-gt-field textarea { width: 100%; padding: .38rem .5rem; border: 1px solid #cbd5e1; border-radius: .5rem; font-size: 12px; background: var(--surface-card, #ffffff); color: inherit; }
      .pp-gt-drag-tip { position: fixed; z-index: 60; pointer-events: none; padding: .28rem .55rem; border-radius: .45rem; border-left: 3px solid #14b8a6; background: #0f172a; color: #ffffff; font-size: 11px; font-weight: 700; box-shadow: 0 8px 20px rgba(15,23,42,.35); white-space: nowrap; }
      .pp-gt-trigger { padding: .25rem .5rem; border-radius: .5rem; border: 1px solid #99f6e4; background: #f0fdfa; color: #0f766e; font-size: 11px; font-weight: 700; cursor: pointer; margin-right: .25rem; }
      .pp-gt-trigger:hover { background: #ccfbf1; }
      .pp-gt-syncbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .55rem .9rem; border-bottom: 1px solid var(--border-subtle, #e2e8f0); background: var(--surface-subtle, #f8fafc); font-size: 11.5px; }
      .pp-gt-syncbar-dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; flex-shrink: 0; }
      @media (max-width: 900px) {
        .pp-gt-split { grid-template-columns: 1fr; grid-template-rows: 48% 52%; }
        .pp-gt-splitter { display: none; }
        .pp-gt-grid-pane { border-right: 0; border-bottom: 2px solid var(--border-subtle, #cbd5e1); }
      }
      html.dark dialog#ppGanttDialog, body.dark dialog#ppGanttDialog,
      html.dark .pp-gt-modal-card, body.dark .pp-gt-modal-card,
      html.dark .pp-gt-fc-card, body.dark .pp-gt-fc-card,
      html.dark .pp-gt-fc-head, body.dark .pp-gt-fc-head { background: #0f172a; color: #e2e8f0; border-color: #334155; }
      html.dark .pp-gt-fc-filters, body.dark .pp-gt-fc-filters,
      html.dark .pp-gt-fc-footer, body.dark .pp-gt-fc-footer { background: #1e293b; color: #cbd5e1; border-color: #334155; }
      html.dark .pp-gt-fc-filters label, body.dark .pp-gt-fc-filters label { color: #cbd5e1; }
      html.dark .pp-gt-fc-filters select, body.dark .pp-gt-fc-filters select { background: #0f172a; color: #e2e8f0; border-color: #475569; }
      html.dark .pp-gt-fc-viewport, body.dark .pp-gt-fc-viewport { background: #020617; }
      html.dark .pp-gt-header, body.dark .pp-gt-header,
      html.dark .pp-gt-split, body.dark .pp-gt-split,
      html.dark .pp-gt-tl-pane, body.dark .pp-gt-tl-pane { background: #0f172a; border-color: #334155; }
      html.dark .pp-gt-toolbar, body.dark .pp-gt-toolbar,
      html.dark .pp-gt-tl-head, body.dark .pp-gt-tl-head,
      html.dark table.pp-gt-table thead th, body.dark table.pp-gt-table thead th,
      html.dark .pp-gt-syncbar, body.dark .pp-gt-syncbar { background: #1e293b; color: #cbd5e1; border-color: #334155; }
      html.dark .pp-gt-btn, body.dark .pp-gt-btn { background: #1e293b; color: #e2e8f0; border-color: #475569; }
      html.dark .pp-gt-zoom-group, body.dark .pp-gt-zoom-group { background: #1e293b; border-color: #475569; }
      html.dark .pp-gt-zoom-val, body.dark .pp-gt-zoom-val { color: #94a3b8; }
      html.dark .pp-gt-btn:hover:not(:disabled), body.dark .pp-gt-btn:hover:not(:disabled) { background: #334155; }
      html.dark .pp-gt-btn-primary, body.dark .pp-gt-btn-primary { background: #0d9488; border-color: #14b8a6; color: #ffffff; }
      html.dark .pp-gt-btn-primary:hover:not(:disabled), body.dark .pp-gt-btn-primary:hover:not(:disabled) { background: #0f766e; }
      html.dark .pp-gt-btn-indigo, body.dark .pp-gt-btn-indigo { background: #4f46e5; border-color: #6366f1; color: #ffffff; }
      html.dark .pp-gt-btn-indigo:hover:not(:disabled), body.dark .pp-gt-btn-indigo:hover:not(:disabled) { background: #4338ca; }
      html.dark .pp-gt-btn-amber, body.dark .pp-gt-btn-amber { background: #d97706; border-color: #f59e0b; color: #ffffff; box-shadow: 0 1px 4px rgba(245,158,11,.35); }
      html.dark .pp-gt-btn-amber:hover:not(:disabled), body.dark .pp-gt-btn-amber:hover:not(:disabled) { background: #b45309; }
      html.dark .pp-gt-btn-violet, body.dark .pp-gt-btn-violet { background: #7c3aed; border-color: #8b5cf6; color: #ffffff; }
      html.dark .pp-gt-btn-violet:hover:not(:disabled), body.dark .pp-gt-btn-violet:hover:not(:disabled) { background: #6d28d9; }
      html.dark .pp-gt-btn-emerald, body.dark .pp-gt-btn-emerald { background: #059669; border-color: #10b981; color: #ffffff; }
      html.dark .pp-gt-btn-emerald:hover:not(:disabled), body.dark .pp-gt-btn-emerald:hover:not(:disabled) { background: #047857; }
      html.dark .pp-gt-btn-teal-soft, body.dark .pp-gt-btn-teal-soft { background: rgba(20,184,166,.2); border-color: rgba(45,212,191,.48); color: #5eead4; }
      html.dark .pp-gt-btn-teal-soft:hover:not(:disabled), body.dark .pp-gt-btn-teal-soft:hover:not(:disabled) { background: rgba(20,184,166,.32); }
      html.dark .pp-gt-btn-amber-soft, body.dark .pp-gt-btn-amber-soft { background: rgba(217,119,6,.22); border-color: rgba(251,191,36,.48); color: #fde68a; }
      html.dark .pp-gt-btn-amber-soft:hover:not(:disabled), body.dark .pp-gt-btn-amber-soft:hover:not(:disabled) { background: rgba(217,119,6,.34); }
      html.dark .pp-gt-btn-violet-soft, body.dark .pp-gt-btn-violet-soft { background: rgba(124,58,237,.24); border-color: rgba(167,139,250,.48); color: #ddd6fe; }
      html.dark .pp-gt-btn-violet-soft:hover:not(:disabled), body.dark .pp-gt-btn-violet-soft:hover:not(:disabled) { background: rgba(124,58,237,.36); }
      html.dark .pp-gt-btn-emerald-soft, body.dark .pp-gt-btn-emerald-soft { background: rgba(16,185,129,.22); border-color: rgba(52,211,153,.45); color: #a7f3d0; }
      html.dark .pp-gt-btn-emerald-soft:hover:not(:disabled), body.dark .pp-gt-btn-emerald-soft:hover:not(:disabled) { background: rgba(16,185,129,.34); }
      html.dark .pp-gt-btn-sky-soft, body.dark .pp-gt-btn-sky-soft { background: rgba(14,165,233,.20); border-color: rgba(56,189,248,.45); color: #bae6fd; }
      html.dark .pp-gt-btn-sky-soft:hover:not(:disabled), body.dark .pp-gt-btn-sky-soft:hover:not(:disabled) { background: rgba(14,165,233,.32); }
      html.dark .pp-gt-btn-active, body.dark .pp-gt-btn-active { background: rgba(79,70,229,.35); border-color: #818cf8; color: #e0e7ff; }
      html.dark .pp-gt-btn-crit-active, body.dark .pp-gt-btn-crit-active { background: #e11d48; border-color: #fb7185; color: #ffffff; box-shadow: 0 1px 4px rgba(244,63,94,.42); }
      html.dark .pp-gt-btn-crit-active:hover:not(:disabled), body.dark .pp-gt-btn-crit-active:hover:not(:disabled) { background: #be123c; }
      html.dark .pp-gt-btn-drive-active, body.dark .pp-gt-btn-drive-active { background: #d97706; border-color: #fbbf24; color: #ffffff; box-shadow: 0 1px 4px rgba(245,158,11,.42); }
      html.dark .pp-gt-btn-drive-active:hover:not(:disabled), body.dark .pp-gt-btn-drive-active:hover:not(:disabled) { background: #b45309; }
      html.dark .pp-gt-btn-danger, body.dark .pp-gt-btn-danger { background: rgba(190,18,60,.22); color: #fda4af; border-color: rgba(244,63,94,.45); }
      html.dark .pp-gt-btn-danger:hover:not(:disabled), body.dark .pp-gt-btn-danger:hover:not(:disabled) { background: rgba(225,29,72,.32); }
      html.dark .pp-gt-drag-ghost, body.dark .pp-gt-drag-ghost { fill: rgba(148,163,184,.16); stroke: #94a3b8; }
      html.dark .pp-gt-drag-guide, body.dark .pp-gt-drag-guide,
      html.dark .pp-gt-drag-guide-sub, body.dark .pp-gt-drag-guide-sub { stroke: #2dd4bf; }
      html.dark .pp-gt-bar-group.is-dragging .pp-gt-bar-main, body.dark .pp-gt-bar-group.is-dragging .pp-gt-bar-main,
      html.dark .pp-gt-bar-group.is-dragging .pp-gt-ms-diamond, body.dark .pp-gt-bar-group.is-dragging .pp-gt-ms-diamond { stroke: #2dd4bf !important; }
      html.dark .pp-gt-badge, body.dark .pp-gt-badge { background: #1e293b; color: #cbd5e1; border-color: #334155; }
      html.dark .pp-gt-badge-crit, body.dark .pp-gt-badge-crit { background: rgba(225,29,72,.24); color: #fecdd3; border-color: rgba(251,113,133,.45); }
      html.dark .pp-gt-badge-ok, body.dark .pp-gt-badge-ok { background: rgba(16,185,129,.22); color: #a7f3d0; border-color: rgba(52,211,153,.42); }
      html.dark .pp-gt-badge-warn, body.dark .pp-gt-badge-warn { background: rgba(217,119,6,.24); color: #fde68a; border-color: rgba(251,191,36,.42); }
      html.dark .pp-gt-badge-info, body.dark .pp-gt-badge-info { background: rgba(79,70,229,.26); color: #c7d2fe; border-color: rgba(129,140,248,.45); }
      html.dark .pp-gt-banner, body.dark .pp-gt-banner { background: rgba(217,119,6,.18); color: #fde68a; border-color: rgba(251,191,36,.35); }
      html.dark .pp-gt-banner-info, body.dark .pp-gt-banner-info { background: rgba(14,165,233,.18); color: #bae6fd; border-color: rgba(56,189,248,.35); }
      html.dark .pp-gt-banner-crit, body.dark .pp-gt-banner-crit { background: rgba(225,29,72,.20); color: #fecdd3; border-color: rgba(251,113,133,.38); }
      html.dark .pp-gt-cycle-chip, body.dark .pp-gt-cycle-chip { background: rgba(15,23,42,.75); color: #fecdd3; border-color: rgba(251,113,133,.5); }
      html.dark .pp-gt-pin-btn, body.dark .pp-gt-pin-btn,
      html.dark .pp-gt-fit-pin, body.dark .pp-gt-fit-pin { background: rgba(217,119,6,.28); color: #fde68a; border-color: rgba(251,191,36,.45); }
      html.dark table.pp-gt-table tbody tr, body.dark table.pp-gt-table tbody tr { border-color: #1e293b; }
      html.dark table.pp-gt-table tbody tr:nth-child(even), body.dark table.pp-gt-table tbody tr:nth-child(even) { background: rgba(30,41,59,.42); }
      html.dark table.pp-gt-table tbody tr.pp-gt-row-sum, body.dark table.pp-gt-table tbody tr.pp-gt-row-sum { background: rgba(51,65,85,.56); }
      html.dark table.pp-gt-table tbody tr.pp-gt-row-cycle, body.dark table.pp-gt-table tbody tr.pp-gt-row-cycle { background: rgba(244,63,94,.16); }
      html.dark table.pp-gt-table tbody tr.pp-gt-row-sel, body.dark table.pp-gt-table tbody tr.pp-gt-row-sel { background: rgba(20,184,166,.20); }
      html.dark table.pp-gt-table tbody tr:hover, body.dark table.pp-gt-table tbody tr:hover,
      html.dark table.pp-gt-table tbody tr.pp-gt-row-hover, body.dark table.pp-gt-table tbody tr.pp-gt-row-hover { background: rgba(129,140,248,.18); }
      html.dark table.pp-gt-table tbody tr.pp-gt-row-sel:hover, body.dark table.pp-gt-table tbody tr.pp-gt-row-sel:hover,
      html.dark table.pp-gt-table tbody tr.pp-gt-row-sel.pp-gt-row-hover, body.dark table.pp-gt-table tbody tr.pp-gt-row-sel.pp-gt-row-hover { background: rgba(20,184,166,.28); }
      html.dark table.pp-gt-table tbody tr.pp-gt-row-done td, body.dark table.pp-gt-table tbody tr.pp-gt-row-done td { color: #94a3b8; }
      html.dark table.pp-gt-table td, body.dark table.pp-gt-table td { border-color: #1e293b; }
      html.dark .pp-gt-tl-rows .pp-gt-tl-row-band:nth-of-type(even), body.dark .pp-gt-tl-rows .pp-gt-tl-row-band:nth-of-type(even) { fill: rgba(30,41,59,.42); }
      html.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sum, body.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sum { fill: rgba(51,65,85,.42); }
      html.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel, body.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel { fill: rgba(20,184,166,.20); }
      html.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-hover, body.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-hover { fill: rgba(129,140,248,.18); }
      html.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel.pp-gt-tl-row-hover, body.dark .pp-gt-tl-rows rect.pp-gt-tl-row-band.pp-gt-tl-row-sel.pp-gt-tl-row-hover { fill: rgba(20,184,166,.28); }
      html.dark .pp-gt-caret, body.dark .pp-gt-caret { color: #cbd5e1; }
      html.dark .pp-gt-caret:hover, body.dark .pp-gt-caret:hover { background: #334155; color: #f8fafc; }
      html.dark .pp-gt-cell-input:hover, body.dark .pp-gt-cell-input:hover { background: rgba(30,41,59,.75); border-color: #475569; }
      html.dark .pp-gt-cell-input:focus, body.dark .pp-gt-cell-input:focus { background: #1e293b; color: #f8fafc; }
      html.dark .pp-gt-date-input, body.dark .pp-gt-date-input { color-scheme: dark; }
      html.dark .pp-gt-field input, html.dark .pp-gt-field select, html.dark .pp-gt-field textarea,
      body.dark .pp-gt-field input, body.dark .pp-gt-field select, body.dark .pp-gt-field textarea { background: #1e293b; border-color: #475569; color: #f1f5f9; }
      html.dark .pp-gt-field label, body.dark .pp-gt-field label { color: #cbd5e1; }
      html.dark .pp-gt-trigger, body.dark .pp-gt-trigger { background: rgba(20,184,166,.18); border-color: rgba(45,212,191,.4); color: #5eead4; }
    `;
    document.head.appendChild(style);
  }

  function getVisibleRows(scheduled, uiState) {
    const tasks = (scheduled && Array.isArray(scheduled.tasks)) ? scheduled.tasks : [];
    const byId = scheduled && scheduled.byId ? scheduled.byId : new Map();
    const collapsedAncestors = new Set();
    const filterDept = uiState && uiState.filterDept ? uiState.filterDept : 'all';

    let deptKeepIds = null;
    if (filterDept !== 'all') {
      deptKeepIds = new Set();
      tasks.forEach(t => {
        if (t.isSummary) return;
        const match = filterDept === '__none__' ? !t.deptId : t.deptId === filterDept;
        if (match) {
          deptKeepIds.add(t.id);
          let pid = t.parentId;
          while (pid) {
            deptKeepIds.add(pid);
            const p = byId.get(pid);
            pid = p ? p.parentId : null;
          }
        }
      });
    }

    const out = [];
    tasks.forEach(t => {
      let curPid = t.parentId;
      let hiddenByCollapse = false;
      while (curPid) {
        if (collapsedAncestors.has(curPid)) { hiddenByCollapse = true; break; }
        const p = byId.get(curPid);
        if (p && p.collapsed) { collapsedAncestors.add(curPid); hiddenByCollapse = true; break; }
        curPid = p ? p.parentId : null;
      }
      if (t.collapsed) collapsedAncestors.add(t.id);
      if (hiddenByCollapse) return;
      if (uiState.hideCompleted && !t.isSummary && t.isCompleted) return;
      if (deptKeepIds && !deptKeepIds.has(t.id)) return;
      out.push(t);
    });
    return out;
  }

  function resolveRowHeight(visibleRows, uiState, containerHeight) {
    if (uiState && uiState.fitAll) {
      const availH = Math.max(120, (Number(containerHeight) || 520) - HEADER_H - 6);
      const count = Array.isArray(visibleRows) ? visibleRows.length : 0;
      return count > 0 ? Math.max(4, Math.min(ROW_H, Math.floor(availH / count))) : ROW_H;
    }
    const raw = Number(uiState && uiState.rowHeight);
    return Number.isFinite(raw) ? Math.max(16, Math.min(52, Math.round(raw))) : ROW_H;
  }

  function resolveTimelineScale(scheduled, visibleRows, uiState, containerWidth) {
    const C = G.cpm;
    let minMs = C.parseIsoDate(scheduled?.projectStart);
    let maxMs = C.parseIsoDate(scheduled?.projectFinish);
    visibleRows.forEach(r => {
      if (Number.isFinite(r.startMs) && (!Number.isFinite(minMs) || r.startMs < minMs)) minMs = r.startMs;
      if (Number.isFinite(r.finishMs) && (!Number.isFinite(maxMs) || r.finishMs > maxMs)) maxMs = r.finishMs;
    });
    const todayMs = C.parseIsoDate(C.getTodayIsoUtc());
    if (!Number.isFinite(minMs)) minMs = todayMs;
    if (!Number.isFinite(maxMs) || maxMs < minMs) maxMs = minMs + 21 * DAY_MS;

    const isFit = Boolean(uiState && (uiState.zoom === 'fit' || uiState.fitAll));
    const spanStartMs = minMs - (isFit ? 1 : 3) * DAY_MS;
    const spanEndMs = maxMs + (isFit ? 2 : 10) * DAY_MS;
    const totalCalDays = Math.max(7, Math.round((spanEndMs - spanStartMs) / DAY_MS) + 1);

    let pxPerDay = 14;
    if (uiState && uiState.zoom === 'custom' && Number(uiState.customPxPerDay) > 0) {
      pxPerDay = Math.max(0.4, Math.min(56, Number(uiState.customPxPerDay)));
    } else if (uiState && uiState.zoom === 'day') pxPerDay = 28;
    else if (uiState && uiState.zoom === 'week') pxPerDay = 14;
    else if (uiState && uiState.zoom === 'month') pxPerDay = 6.2;
    else if (uiState && uiState.zoom === 'quarter') pxPerDay = 2.6;
    else if (isFit) {
      const avail = Math.max(240, (containerWidth || 680) - 8);
      pxPerDay = Math.max(0.4, Math.min(34, avail / totalCalDays));
    }

    const totalWidth = isFit
      ? Math.max(240, Math.floor(containerWidth || 680))
      : Math.max(containerWidth || 640, Math.ceil(totalCalDays * pxPerDay) + 140);
    return { spanStartMs, spanEndMs, totalCalDays, pxPerDay, totalWidth, todayMs };
  }

  function resolveActiveDrivingTrace(scheduled, uiState, selectedId) {
    if (!uiState || !uiState.showDriving || !scheduled) {
      return { nodeIds: new Set(), edgeKeys: new Set(), targetLabel: '' };
    }
    const selTrace = selectedId && G.cpm && G.cpm.computeDrivingPathToTarget
      ? G.cpm.computeDrivingPathToTarget(scheduled, selectedId)
      : null;
    if (selTrace && selTrace.nodeIds.size > 1) {
      return { nodeIds: selTrace.nodeIds, edgeKeys: selTrace.edgeKeys, targetLabel: selTrace.targetLabel };
    }
    return {
      nodeIds: scheduled.drivingPathIds instanceof Set ? scheduled.drivingPathIds : new Set(),
      edgeKeys: scheduled.drivingEdgeKeys instanceof Set ? scheduled.drivingEdgeKeys : new Set(),
      targetLabel: '',
    };
  }

  function buildTimelineSvg(scheduled, visibleRows, scale, uiState, cal, deptMap = {}, driveTrace = null) {
    const activeDrive = driveTrace || resolveActiveDrivingTrace(scheduled, uiState, uiState?.selectedId);
    const drivingIds = activeDrive.nodeIds;
    const drivingEdges = activeDrive.edgeKeys;
    const drivingTargetLabel = activeDrive.targetLabel;
    const { spanStartMs, spanEndMs, pxPerDay, totalWidth, todayMs } = scale;
    const minRowH = (uiState && uiState.fitAll) ? 4 : 16;
    const rowH = Math.max(minRowH, Math.min(52, Math.round(Number(uiState && (uiState._effectiveRowH || uiState.rowHeight)) || ROW_H)));
    const minBodyRows = (uiState && uiState.fitAll) ? 1 : 6;
    const bodyH = Math.max(rowH * minBodyRows, visibleRows.length * rowH);
    const msToX = (ms) => ((ms - spanStartMs) / DAY_MS) * pxPerDay;
    const dark = Boolean(typeof ui !== 'undefined' && ui && ui.darkMode);

    const gridCol = dark ? '#1e293b' : '#e2e8f0';
    const monthGuideCol = dark ? '#334155' : '#cbd5e1';
    const hdrBorder = dark ? '#334155' : '#94a3b8';
    const weekendBg = dark ? 'rgba(30,41,59,0.55)' : 'rgba(203,213,225,0.26)';
    const hdrBg = dark ? '#1e293b' : '#e2e8f0';
    const hdrText = dark ? '#f1f5f9' : '#0f172a';
    const subText = dark ? '#cbd5e1' : '#334155';
    const lblText = dark ? '#f1f5f9' : '#0f172a';
    const lblHalo = `paint-order="stroke" stroke="${dark ? 'rgba(15,23,42,0.86)' : 'rgba(255,255,255,0.86)'}" stroke-width="${rowH <= 10 ? 1.3 : 2.4}" stroke-linejoin="round"`;

    const bgRects = [];
    const gridLines = [];
    const hdrParts = [];

    // Sticky Header SVG content (height = HEADER_H)
    hdrParts.push(`<rect x="0" y="0" width="${totalWidth}" height="${HEADER_H}" fill="${hdrBg}" />`);
    hdrParts.push(`<line x1="0" y1="20" x2="${totalWidth}" y2="20" stroke="${hdrBorder}" stroke-width="1" />`);
    hdrParts.push(`<line x1="0" y1="${HEADER_H - 0.5}" x2="${totalWidth}" y2="${HEADER_H - 0.5}" stroke="${hdrBorder}" stroke-width="1" />`);

    // Top tier: Months (clipped per cell & width-adaptive to guarantee zero overlap)
    const monthClipDefs = [];
    let monthClipIdx = 0;
    let mCur = Date.UTC(new Date(spanStartMs).getUTCFullYear(), new Date(spanStartMs).getUTCMonth(), 1);
    while (mCur <= spanEndMs) {
      const dt = new Date(mCur);
      const nextM = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1);
      const x0 = Math.max(0, msToX(mCur));
      const x1 = Math.min(totalWidth, msToX(nextM));
      const cellW = x1 - x0;
      if (cellW >= 4) {
        hdrParts.push(`<line x1="${x0.toFixed(1)}" y1="0" x2="${x0.toFixed(1)}" y2="20" stroke="${hdrBorder}" stroke-width="1" />`);
        if (x0 > 2 && x0 < totalWidth - 2) {
          gridLines.push(`<line x1="${x0.toFixed(1)}" y1="0" x2="${x0.toFixed(1)}" y2="${bodyH}" stroke="${monthGuideCol}" stroke-width="0.95" />`);
        }
        let mLabel = '';
        if (cellW >= 64) mLabel = `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
        else if (cellW >= 44) mLabel = `${MONTHS_SHORT[dt.getUTCMonth()]} '${String(dt.getUTCFullYear()).slice(2)}`;
        else if (cellW >= 24) mLabel = MONTHS_SHORT[dt.getUTCMonth()];
        if (mLabel) {
          const clipId = `ppGtMClip_${monthClipIdx++}`;
          monthClipDefs.push(`<clipPath id="${clipId}"><rect x="${x0.toFixed(1)}" y="0" width="${Math.max(0, cellW - 2).toFixed(1)}" height="20" /></clipPath>`);
          hdrParts.push(`<text x="${(x0 + 5).toFixed(1)}" y="14" font-size="10.5" font-weight="700" fill="${hdrText}" clip-path="url(#${clipId})">${mLabel}</text>`);
        }
      }
      mCur = nextM;
    }

    // Bottom tier ticks + Weekend / Shutdown / Holiday shading
    const step = pxPerDay >= 20 ? 'day' : (pxPerDay >= 5 ? 'week' : (pxPerDay >= 1.2 ? 'month' : 'quarter'));
    let prevWasShutdown = false;
    let prevPartialWeek = '';
    let lastTickLabelEndX = -10;
    for (let dMs = spanStartMs; dMs <= spanEndMs; dMs += DAY_MS) {
      const dt = new Date(dMs);
      const dow = dt.getUTCDay();
      const x = msToX(dMs);
      const iso = G.cpm.formatIsoDate(dMs);
      const isShutdown = Boolean(cal && cal.includeCompanyShutdowns && cal.shutdownDates && cal.shutdownDates.has(iso));
      const isHol = Boolean(cal && cal.holidays && cal.holidays.has(iso));
      const partialInfo = cal && cal.partialHolidayDates ? cal.partialHolidayDates.get(iso) : null;
      const isWork = cal && cal.workDaySet ? cal.workDaySet.has(dow) : (dow !== 0 && dow !== 6);
      const colW = Math.max(1, pxPerDay).toFixed(1);

      if (isShutdown && pxPerDay >= 1.2) {
        bgRects.push(`<rect x="${x.toFixed(1)}" y="0" width="${colW}" height="${bodyH}" fill="rgba(244,63,94,0.14)"><title>${esc(iso)}: Company Shutdown (0% capacity)</title></rect>`);
        if (!prevWasShutdown && pxPerDay >= 4.5) {
          hdrParts.push(`<rect x="${(x + 1).toFixed(1)}" y="21" width="${Math.min(44, Math.max(24, pxPerDay * 5 - 2)).toFixed(1)}" height="14" rx="3" fill="#e11d48"><title>Setup Company Shutdown week (0% capacity — skipped in CPM)</title></rect><text x="${(x + 4).toFixed(1)}" y="31" font-size="8" font-weight="700" fill="#ffffff">0% OFF</text>`);
        }
      } else if (isHol && pxPerDay >= 1.2) {
        bgRects.push(`<rect x="${x.toFixed(1)}" y="0" width="${colW}" height="${bodyH}" fill="rgba(251,191,36,0.24)"><title>${esc(iso)}: Public / Project Holiday</title></rect>`);
      } else if (partialInfo && pxPerDay >= 1.2) {
        bgRects.push(`<rect x="${x.toFixed(1)}" y="0" width="${colW}" height="${bodyH}" fill="rgba(139,92,246,0.06)"><title>${esc(iso)}: ${esc(partialInfo.label)} (${esc(partialInfo.pctLabel)}) — working days preserved</title></rect>`);
        hdrParts.push(`<rect x="${x.toFixed(1)}" y="${HEADER_H - 3}" width="${colW}" height="3" fill="#8b5cf6" />`);
      } else if (pxPerDay >= 4.5 && !isWork) {
        bgRects.push(`<rect x="${x.toFixed(1)}" y="0" width="${colW}" height="${bodyH}" fill="${weekendBg}" />`);
      }
      prevWasShutdown = isShutdown;
      prevPartialWeek = partialInfo ? partialInfo.weekKey : '';
      if (step === 'day') {
        hdrParts.push(`<line x1="${x.toFixed(1)}" y1="20" x2="${x.toFixed(1)}" y2="${HEADER_H}" stroke="${gridCol}" stroke-width="0.7" />`);
        gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${bodyH}" stroke="${gridCol}" stroke-width="0.7" />`);
        const lbl = String(dt.getUTCDate());
        const cxLbl = x + pxPerDay / 2;
        const lblW = lbl.length * 5.6 + 2;
        if (cxLbl - lblW / 2 >= lastTickLabelEndX + 2 && cxLbl + lblW / 2 <= totalWidth - 1) {
          hdrParts.push(`<text x="${cxLbl.toFixed(1)}" y="34" text-anchor="middle" font-size="9.5" fill="${subText}">${lbl}</text>`);
          lastTickLabelEndX = cxLbl + lblW / 2;
        }
      } else if (step === 'week' && dow === 1) {
        hdrParts.push(`<line x1="${x.toFixed(1)}" y1="20" x2="${x.toFixed(1)}" y2="${HEADER_H}" stroke="${gridCol}" stroke-width="0.85" />`);
        gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${bodyH}" stroke="${gridCol}" stroke-width="0.85" />`);
        const lbl = String(dt.getUTCDate());
        const lblX = x + 3;
        const lblW = lbl.length * 5.6 + 2;
        if (lblX >= 2 && lblX >= lastTickLabelEndX + 5 && lblX + lblW <= totalWidth - 2) {
          hdrParts.push(`<text x="${lblX.toFixed(1)}" y="34" font-size="9.5" fill="${subText}">${lbl}</text>`);
          lastTickLabelEndX = lblX + lblW;
        }
      } else if (step === 'month' && dow === 1) {
        hdrParts.push(`<line x1="${x.toFixed(1)}" y1="20" x2="${x.toFixed(1)}" y2="${HEADER_H}" stroke="${gridCol}" stroke-width="0.8" />`);
        gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${bodyH}" stroke="${gridCol}" stroke-width="0.8" />`);
        const lbl = String(dt.getUTCDate());
        const lblX = x + 2.5;
        const lblW = lbl.length * 5.6 + 2;
        if (lblX >= 2 && lblX >= lastTickLabelEndX + 7 && lblX + lblW <= totalWidth - 2) {
          hdrParts.push(`<text x="${lblX.toFixed(1)}" y="34" font-size="9" fill="${subText}">${lbl}</text>`);
          lastTickLabelEndX = lblX + lblW;
        }
      } else if (step === 'quarter' && dt.getUTCDate() === 1 && dt.getUTCMonth() % 3 === 0) {
        hdrParts.push(`<line x1="${x.toFixed(1)}" y1="20" x2="${x.toFixed(1)}" y2="${HEADER_H}" stroke="${gridCol}" stroke-width="0.9" />`);
        gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${bodyH}" stroke="${gridCol}" stroke-width="0.9" />`);
        const lbl = `Q${Math.floor(dt.getUTCMonth() / 3) + 1} '${String(dt.getUTCFullYear()).slice(2)}`;
        const lblX = x + 3;
        const lblW = lbl.length * 5.2 + 2;
        if (lblX >= 2 && lblX >= lastTickLabelEndX + 4 && lblX + lblW <= totalWidth - 2) {
          hdrParts.push(`<text x="${lblX.toFixed(1)}" y="34" font-size="9" fill="${subText}">${lbl}</text>`);
          lastTickLabelEndX = lblX + lblW;
        }
      }
    }

    // Horizontal row bands & stripes (body SVG coordinates start at y = 0 right under sticky header)
    const selectedId = uiState && uiState._selectedId ? uiState._selectedId : '';
    const selectedIds = (uiState && uiState._selectedIds instanceof Set) ? uiState._selectedIds : new Set(selectedId ? [selectedId] : []);
    const rowY = new Map();
    const rowLines = [];
    visibleRows.forEach((r, idx) => {
      const y = idx * rowH;
      const isSel = r.id === selectedId || selectedIds.has(r.id);
      const bandCls = ['pp-gt-tl-row-band', r.isSummary ? 'pp-gt-tl-row-sum' : '', isSel ? 'pp-gt-tl-row-sel' : ''].filter(Boolean).join(' ');
      rowY.set(r.id, y + rowH / 2);
      rowLines.push(`<rect class="${bandCls}" data-tl-row-id="${esc(r.id)}" x="0" y="${y}" width="${totalWidth}" height="${rowH}" pointer-events="all" />`);
      rowLines.push(`<line x1="0" y1="${y + rowH - 0.5}" x2="${totalWidth}" y2="${y + rowH - 0.5}" stroke="${gridCol}" stroke-width="1" style="pointer-events:none" />`);
    });

    // Dependency Arrows
    const msR = rowH < 16
      ? Math.max(1.8, Math.min(4.2, Number((rowH * 0.34).toFixed(1))))
      : Math.max(4.5, Math.min(8, Math.round(rowH * 0.24)));
    const depPaths = [];
    if (uiState.showDeps) {
      const visById = new Map(visibleRows.map(r => [r.id, r]));
      const tipOff = Math.min(3, rowH * 0.32);
      visibleRows.forEach(succ => {
        const sy = rowY.get(succ.id);
        if (!Number.isFinite(sy)) return;
        (succ.predecessors || []).forEach(pr => {
          const pred = visById.get(pr.taskId);
          if (!pred) return;
          const py = rowY.get(pred.id);
          if (!Number.isFinite(py)) return;
          const pX = (pr.type === 'SS' || pr.type === 'SF')
            ? msToX(pred.startMs)
            : msToX(pred.isMilestone ? pred.finishMs + DAY_MS * 0.5 : pred.finishMs + DAY_MS);
          const sX = (pr.type === 'FF' || pr.type === 'SF')
            ? msToX(succ.isMilestone ? succ.finishMs + DAY_MS * 0.5 : succ.finishMs + DAY_MS)
            : msToX(succ.isMilestone ? succ.startMs + DAY_MS * 0.5 : succ.startMs);
          const isCritEdge = uiState.showCritical && Boolean(pred.isCritical);
          const isDriveEdge = uiState.showDriving && drivingEdges.has(`${pred.id}->${succ.id}`);
          const col = isCritEdge ? '#e11d48' : (isDriveEdge ? '#d97706' : '#64748b');
          const markerId = isCritEdge ? 'ppGtArrowCrit' : (isDriveEdge ? 'ppGtArrowDrive' : 'ppGtArrow');
          const dir = pr.type === 'SS' || pr.type === 'SF' ? -8 : 8;
          const midX = pX + dir;
          const elbowY = py < sy ? sy - rowH * 0.44 : sy + rowH * 0.44;
          const targetEdgeX = succ.isMilestone ? sX - (msR + 1) : sX;
          const d = `M ${pX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${py.toFixed(1)} L ${midX.toFixed(1)} ${elbowY.toFixed(1)} L ${targetEdgeX.toFixed(1)} ${elbowY.toFixed(1)} L ${targetEdgeX.toFixed(1)} ${(py < sy ? sy - tipOff : sy + tipOff).toFixed(1)}`;
          const edgeW = isCritEdge ? '1.15' : (isDriveEdge ? '1.2' : '0.85');
          const dashAttr = (!isCritEdge && isDriveEdge) ? ' stroke-dasharray="5 2"' : '';
          depPaths.push(`<path d="${d}" fill="none" stroke="${col}" stroke-width="${edgeW}"${dashAttr} marker-end="url(#${markerId})" opacity="0.82" />`);
        });
      });
    }

    // Bars & Milestones
    const lblFont = rowH <= 7 ? 5.8 : (rowH <= 9 ? 6.5 : (rowH <= 12 ? 7.2 : (rowH <= 15 ? 7.8 : (rowH <= 20 ? 8.5 : (rowH <= 26 ? 9.5 : 10.5)))));
    const lblDy = rowH <= 7 ? 1.8 : (rowH <= 10 ? 2.1 : (rowH <= 15 ? 2.4 : (rowH <= 20 ? 2.8 : 3.5)));
    const barRx = rowH < 10 ? 1 : (rowH < 16 ? 2 : 4);
    const pwRx = rowH < 10 ? 1 : (rowH < 16 ? 2 : 3.5);
    const bars = [];
    visibleRows.forEach((r, idx) => {
      const y = idx * rowH;
      const cy = y + rowH / 2;
      const x0 = msToX(r.startMs);
      const x1 = msToX(r.finishMs + DAY_MS);
      const bw = Math.max(5, x1 - x0);
      const isCrit = uiState.showCritical && r.isCritical;
      const isDrive = uiState.showDriving && !r.isCompleted && drivingIds.has(r.id);
      const isDone = r.isCompleted;
      const showBase = uiState.showBaseline !== false;
      const slipStr = (showBase && typeof r.finishVarianceDays === 'number' && r.finishVarianceDays !== 0)
        ? ` (${r.finishVarianceDays > 0 ? '+' : ''}${r.finishVarianceDays}d vs base)`
        : '';
      const driveTipStr = isDrive ? ` | Driving Path${drivingTargetLabel ? ` -> ${drivingTargetLabel}` : ''}` : '';
      const durLabel = r.isMilestone ? (r.durationDays > 0 ? `${r.durationDays}d Milestone` : 'Milestone') : `${r.durationDays}d`;
      const tip = `${r.wbs} ${r.name} | ${r.start} -> ${r.finish} (${durLabel}) | ${r.percentComplete}% | Float: ${r.totalFloat}d${slipStr}${driveTipStr}`;

      // Baseline underlay bar or diamond
      let baselineSvg = '';
      if (showBase && Number.isFinite(r.baselineStartMs) && Number.isFinite(r.baselineFinishMs)) {
        if (r.isMilestone) {
          const bCx = msToX(r.baselineStartMs + DAY_MS * 0.5);
          const bCy = rowH < 14 ? y + rowH - 1.8 : y + rowH - 4.5;
          const bR = rowH < 14 ? Math.max(1.4, msR * 0.5) : Math.max(2.5, Math.min(4, msR * 0.55));
          const bPts = `${bCx.toFixed(1)},${(bCy - bR).toFixed(1)} ${(bCx + bR).toFixed(1)},${bCy.toFixed(1)} ${bCx.toFixed(1)},${(bCy + bR).toFixed(1)} ${(bCx - bR).toFixed(1)},${bCy.toFixed(1)}`;
          baselineSvg = `<polygon points="${bPts}" fill="#e2e8f0" stroke="#64748b" stroke-width="1" />`;
        } else {
          const bx0 = msToX(r.baselineStartMs);
          const bx1 = msToX(r.baselineFinishMs + DAY_MS);
          const bbw = Math.max(4, bx1 - bx0);
          const bY = rowH < 14 ? y + rowH - 2 : y + rowH - 4.5;
          const bH = rowH < 14 ? 1.6 : 3;
          baselineSvg = `<rect x="${bx0.toFixed(1)}" y="${bY.toFixed(1)}" width="${bbw.toFixed(1)}" height="${bH}" rx="${bH < 2 ? 0.8 : 1.5}" fill="#94a3b8" opacity="0.75" />`;
        }
      }

      const slipBadge = (showBase && typeof r.finishVarianceDays === 'number' && r.finishVarianceDays !== 0)
        ? ` <tspan fill="${r.finishVarianceDays > 0 ? '#e11d48' : '#059669'}" font-weight="700">${r.finishVarianceDays > 0 ? `+${r.finishVarianceDays}d` : `${r.finishVarianceDays}d`}</tspan>`
        : '';

      if (r.isMilestone) {
        const cx = msToX(r.startMs + DAY_MS * 0.5);
        const fill = isDone ? '#059669' : (isCrit ? '#e11d48' : (isDrive ? '#f59e0b' : '#d97706'));
        const stroke = isDone ? '#047857' : (isCrit ? '#9f1239' : (isDrive ? '#b45309' : '#92400e'));
        const strokeW = (isDrive && !isCrit && !isDone) ? '1.9' : (rowH < 12 ? '1.0' : '1.4');
        const pts = `${cx.toFixed(1)},${(cy - msR).toFixed(1)} ${(cx + msR).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + msR).toFixed(1)} ${(cx - msR).toFixed(1)},${cy.toFixed(1)}`;
        const rightRoom = totalWidth - (cx + msR + 8);
        const leftRoom = cx - msR - 8;
        const flipLeft = rightRoom < 70 && leftRoom > rightRoom;
        const lblX = flipLeft ? (cx - msR - 6) : (cx + msR + 7);
        const anchorAttr = flipLeft ? ' text-anchor="end"' : '';
        const isRoTl = Boolean(uiState && uiState._isReadOnly);
        bars.push(`
          <g class="${isRoTl ? 'pp-gt-bar-ro' : 'pp-gt-bar-group'}" ${isRoTl ? '' : 'data-gantt-drag="move" '}data-task-id="${esc(r.id)}">
            <title>${esc(tip)}</title>
            ${baselineSvg}
            <polygon class="pp-gt-ms-diamond" points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />
            ${r.syncToRoadmap !== false && rowH >= 10 ? `<circle cx="${(cx + msR + 1).toFixed(1)}" cy="${(cy - msR + 1).toFixed(1)}" r="2.4" fill="#0d9488" />` : ''}
            ${isRoTl ? '' : `<circle class="pp-gt-link-dot" data-gantt-link-from="${esc(r.id)}" cx="${(cx + msR + 2).toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="#0d9488" stroke="#ffffff" stroke-width="1.2" />`}
            <text x="${lblX.toFixed(1)}" y="${(cy + lblDy).toFixed(1)}" font-size="${lblFont}" font-weight="700" fill="${lblText}" ${lblHalo}${anchorAttr}>${esc(r.name)}${slipBadge}</text>
          </g>`);
      } else if (r.isSummary) {
        const pw = Math.max(0, bw * (r.percentComplete / 100));
        const sumFill = dark ? '#64748b' : '#334155';
        const sumBarH = rowH < 16
          ? Math.max(2, Math.min(4, Number((rowH * 0.32).toFixed(1))))
          : Math.max(4, Math.min(7, Math.round(rowH * 0.21)));
        const sumTop = Number((cy - sumBarH / 2 - (rowH < 16 ? 0.3 : 1)).toFixed(1));
        const sumTick = rowH < 16
          ? Math.max(1.2, Math.min(2.6, Number((rowH * 0.20).toFixed(1))))
          : Math.max(3, Math.min(6, Math.round(rowH * 0.16)));
        const rightRoom = totalWidth - (x0 + bw + 8);
        const leftRoom = x0 - 8;
        const flipLeft = rightRoom < 70 && leftRoom > rightRoom;
        const lblX = flipLeft ? (x0 - 8) : (x0 + bw + 8);
        const anchorAttr = flipLeft ? ' text-anchor="end"' : '';
        bars.push(`
          <g data-task-id="${esc(r.id)}">
            <title>${esc(tip)}</title>
            ${baselineSvg}
            <rect x="${x0.toFixed(1)}" y="${sumTop}" width="${bw.toFixed(1)}" height="${sumBarH}" rx="${rowH < 12 ? 1 : 2}" fill="${sumFill}" />
            <polygon points="${x0.toFixed(1)},${(sumTop + sumBarH).toFixed(1)} ${(x0 + sumTick).toFixed(1)},${(sumTop + sumBarH).toFixed(1)} ${x0.toFixed(1)},${(sumTop + sumBarH + sumTick).toFixed(1)}" fill="${sumFill}" />
            <polygon points="${(x0 + bw).toFixed(1)},${(sumTop + sumBarH).toFixed(1)} ${(x0 + bw - sumTick).toFixed(1)},${(sumTop + sumBarH).toFixed(1)} ${(x0 + bw).toFixed(1)},${(sumTop + sumBarH + sumTick).toFixed(1)}" fill="${sumFill}" />
            ${pw > 0 ? `<rect x="${x0.toFixed(1)}" y="${(sumTop + (sumBarH <= 3 ? 0.6 : 1.5)).toFixed(1)}" width="${pw.toFixed(1)}" height="${Math.max(1, sumBarH - (sumBarH <= 3 ? 1.2 : 3)).toFixed(1)}" rx="1" fill="#10b981" />` : ''}
            <text x="${lblX.toFixed(1)}" y="${(cy + lblDy).toFixed(1)}" font-size="${lblFont}" font-weight="700" fill="${lblText}" ${lblHalo}${anchorAttr}>${esc(r.name)}${r.percentComplete > 0 ? ` (${r.percentComplete}%)` : ''}${slipBadge}</text>
          </g>`);
      } else {
        const deptObj = uiState.colorByDept && r.deptId ? deptMap[r.deptId] : null;
        let bgCol = isDone ? '#a7f3d0' : (isCrit ? '#fda4af' : (isDrive ? '#fef3c7' : '#c7d2fe'));
        let fgCol = isDone ? '#059669' : (isCrit ? '#e11d48' : (isDrive ? '#d97706' : '#4f46e5'));
        let brCol = isDone ? '#047857' : (isCrit ? '#e11d48' : (isDrive ? '#d97706' : '#4338ca'));
        let brW = isCrit ? (rowH < 12 ? '1.4' : '1.7') : ((isDrive && !isCrit && !isDone) ? '2' : (rowH < 12 ? '0.8' : '1.1'));
        if (deptObj && deptObj.color && !isDone) {
          bgCol = hexToRgba(deptObj.color, 0.22);
          fgCol = deptObj.color;
          brCol = isCrit ? '#e11d48' : (isDrive ? '#d97706' : deptObj.color);
          if (isCrit) brW = rowH < 12 ? '1.6' : '2.4';
          else if (isDrive) brW = '2';
        }
        const barDash = (isDrive && !isCrit && !isDone && r.totalFloat > 0) ? ' stroke-dasharray="5 2"' : '';
        const pw = Math.max(0, bw * (r.percentComplete / 100));
        const hasTaskBase = showBase && Number.isFinite(r.baselineStartMs);
        const barH = rowH < 16
          ? Math.max(2.6, Math.min(9, Number((rowH * 0.66).toFixed(1))))
          : Math.max(8, Math.min(20, Math.round(rowH * (hasTaskBase ? 0.50 : 0.58))));
        const barTop = rowH < 16
          ? Number((cy - barH / 2).toFixed(1))
          : Math.round(cy - barH / 2) - (hasTaskBase ? 1 : 0);
        const rightRoom = totalWidth - (x0 + bw + 10);
        const leftRoom = x0 - 8;
        const flipLeft = rightRoom < 70 && leftRoom > rightRoom;
        const lblX = flipLeft ? (x0 - 8) : (x0 + bw + 10);
        const anchorAttr = flipLeft ? ' text-anchor="end"' : '';
        const isRoTl = Boolean(uiState && uiState._isReadOnly);
        bars.push(`
          <g class="${isRoTl ? 'pp-gt-bar-ro' : 'pp-gt-bar-group'}" ${isRoTl ? '' : 'data-gantt-drag="move" '}data-task-id="${esc(r.id)}">
            <title>${esc(tip)}</title>
            ${baselineSvg}
            <rect x="${x0.toFixed(1)}" y="${barTop}" width="${bw.toFixed(1)}" height="${barH}" rx="${barRx}" class="pp-gt-bar-main" fill="${bgCol}" stroke="${brCol}" stroke-width="${brW}"${barDash} />
            ${pw > 0 ? `<rect x="${x0.toFixed(1)}" y="${barTop}" width="${Math.max(4, pw).toFixed(1)}" height="${barH}" rx="${pwRx}" class="pp-gt-bar-prog" fill="${fgCol}" />` : ''}
            ${isRoTl ? '' : `<rect class="pp-gt-resize-handle" data-gantt-drag="resize" data-task-id="${esc(r.id)}" x="${(x0 + bw - 6).toFixed(1)}" y="${barTop}" width="7" height="${barH}" rx="2" />`}
            ${isRoTl ? '' : `<circle class="pp-gt-link-dot" data-gantt-link-from="${esc(r.id)}" cx="${(x0 + bw + 4).toFixed(1)}" cy="${(barTop + barH / 2).toFixed(1)}" r="4" fill="#0d9488" stroke="#ffffff" stroke-width="1.2" />`}
            <text class="pp-gt-bar-label" x="${lblX.toFixed(1)}" y="${(cy + lblDy).toFixed(1)}" font-size="${lblFont}" font-weight="600" fill="${subText}" ${lblHalo}${anchorAttr}>${esc(r.name)}${r.percentComplete > 0 ? ` (${r.percentComplete}%)` : ''}${slipBadge}</text>
          </g>`);
      }
    });

    // Today Marker (split across sticky header badge + full-height body line)
    let todayHdrSvg = '';
    let todayBodySvg = '';
    if (todayMs >= spanStartMs && todayMs <= spanEndMs) {
      const tx = msToX(todayMs + DAY_MS * 0.5);
      todayHdrSvg = `
        <line x1="${tx.toFixed(1)}" y1="20" x2="${tx.toFixed(1)}" y2="${HEADER_H}" stroke="#0ea5e9" stroke-width="1.6" stroke-dasharray="4 3" />
        <rect x="${(tx - 17).toFixed(1)}" y="21" width="34" height="14" rx="4" fill="#0ea5e9" />
        <text x="${tx.toFixed(1)}" y="31" text-anchor="middle" font-size="8.5" font-weight="700" fill="#ffffff">TODAY</text>`;
      todayBodySvg = `<line x1="${tx.toFixed(1)}" y1="0" x2="${tx.toFixed(1)}" y2="${bodyH}" stroke="#0ea5e9" stroke-width="1.6" stroke-dasharray="4 3" style="pointer-events:none" />`;
    }

    const headerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${HEADER_H}" style="display:block">
      <defs>${monthClipDefs.join('')}</defs>
      ${hdrParts.join('')}
      ${todayHdrSvg}
    </svg>`;

    const bodySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${bodyH}" style="display:block">
      <defs>
        <marker id="ppGtArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.8" markerHeight="4.8" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
        </marker>
        <marker id="ppGtArrowCrit" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
        </marker>
        <marker id="ppGtArrowDrive" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
        </marker>
      </defs>
      <g style="pointer-events:none">${bgRects.join('')}</g>
      <g class="pp-gt-tl-rows">${rowLines.join('')}</g>
      <g style="pointer-events:none">${gridLines.join('')}</g>
      <g style="pointer-events:none">${depPaths.join('')}</g>
      ${bars.join('')}
      <line id="ppGtLinkPreview" x1="0" y1="0" x2="0" y2="0" stroke="#0d9488" stroke-width="2" stroke-dasharray="4 3" style="display:none;pointer-events:none" />
      ${todayBodySvg}
    </svg>`;

    return `<div class="pp-gt-tl-head" style="width:${totalWidth}px">${headerSvg}</div><div class="pp-gt-tl-body" style="width:${totalWidth}px">${bodySvg}</div>`;
  }

  function buildOverlayHtml(ctx) {
    const ov = ctx.overlay;
    if (!ov) return '';

    if (ov.type === 'task' && ov.task) {
      const t = ov.task;
      const st = ctx.scheduled.byId.get(t.id) || t;
      const predStr = st.predecessorText || '';
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <form id="ppGtTaskEditForm" class="pp-gt-modal-card" data-task-id="${esc(t.id)}">
            <div style="display:flex;align-items:center;justify-content:space-between">
              <h3 style="margin:0;font-size:14px;font-weight:800">Task Details &mdash; ${esc(st.wbs)}</h3>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay">&times;</button>
            </div>
            <div class="pp-gt-field">
              <label for="gtEdName">Task / Milestone Name</label>
              <input id="gtEdName" name="name" type="text" value="${esc(t.name)}" required />
            </div>
            <div class="pp-gt-field-grid">
              <div class="pp-gt-field">
                <label for="gtEdDur">Duration (working days)</label>
                <input id="gtEdDur" name="durationDays" type="number" min="0" max="1000" value="${Number.isFinite(Number(t.durationDays)) ? t.durationDays : (t.isMilestone ? 0 : 1)}" ${st.isSummary ? 'disabled' : ''} />
              </div>
              <div class="pp-gt-field">
                <label for="gtEdPct">% Complete (0&ndash;100)</label>
                <input id="gtEdPct" name="percentComplete" type="number" min="0" max="100" value="${t.percentComplete}" ${st.isSummary ? 'disabled' : ''} />
              </div>
              <div class="pp-gt-field">
                <label for="gtEdConstraint">Schedule Constraint</label>
                <select id="gtEdConstraint" name="constraintType" ${st.isSummary ? 'disabled' : ''}>
                  <option value="ASAP" ${t.constraintType === 'ASAP' ? 'selected' : ''}>As Soon As Possible (ASAP)</option>
                  <option value="SNET" ${t.constraintType === 'SNET' ? 'selected' : ''}>Start No Earlier Than (SNET)</option>
                  <option value="MSO" ${t.constraintType === 'MSO' ? 'selected' : ''}>Must Start On (MSO)</option>
                </select>
              </div>
              <div class="pp-gt-field">
                <label for="gtEdCDate">Start Date (Constraint Date)</label>
                <input id="gtEdCDate" name="constraintDate" type="date" data-orig-start="${esc(st.start || '')}" value="${esc(t.constraintDate || st.start || '')}" ${st.isSummary ? 'disabled' : ''} />
              </div>
              <div style="grid-column:1 / -1;font-size:10px;color:#64748b;margin-top:-.2rem">SNET works with predecessors (starts on whichever is later); MSO fixes the date ignoring predecessors.</div>
              <div class="pp-gt-field">
                <label for="gtEdDept">Owning Department</label>
                <select id="gtEdDept" name="deptId">
                  <option value="">Unassigned</option>
                  ${(ctx.departments || []).map(d => `<option value="${esc(d.id)}" ${t.deptId === d.id ? 'selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('')}
                </select>
              </div>
              <div class="pp-gt-field">
                <label>Baseline</label>
                <div style="padding:.38rem .5rem;border:1px solid #e2e8f0;border-radius:.5rem;font-size:11.5px;color:#64748b">
                  ${st.baselineFinish ? `${esc(st.baselineStart)} &rarr; ${esc(st.baselineFinish)} (${typeof st.finishVarianceDays === 'number' ? `${st.finishVarianceDays > 0 ? '+' : ''}${st.finishVarianceDays}d` : '0d'})` : 'No baseline set'}
                </div>
              </div>
            </div>
            <div class="pp-gt-field">
              <label for="gtEdPreds">Predecessors (e.g. <code>2</code>, <code>3FS+2d</code>, <code>4SS-1d</code>)</label>
              <input id="gtEdPreds" name="preds" type="text" value="${esc(predStr)}" placeholder="Comma-separated row # + FS/SS/FF/SF + lag" />
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:1rem;padding:.25rem 0">
              <label style="display:inline-flex;align-items:center;gap:.35rem;font-weight:600;cursor:pointer">
                <input type="checkbox" name="isMilestone" ${t.isMilestone ? 'checked' : ''} ${st.isSummary ? 'disabled' : ''} /> Milestone (diamond)
              </label>
              <label style="display:inline-flex;align-items:center;gap:.35rem;font-weight:600;cursor:pointer;color:#be123c" title="Override automatic CPM critical-path status for this task">
                <input type="checkbox" name="manualCritical" ${st.isCritical ? 'checked' : ''} ${st.isSummary || st.isCompleted ? 'disabled' : ''} style="accent-color:#e11d48" /> Critical Task${st.isManualCritical ? ' (manual)' : ''}
              </label>
              <label style="display:inline-flex;align-items:center;gap:.35rem;font-weight:600;cursor:pointer">
                <input type="checkbox" name="syncToRoadmap" ${t.syncToRoadmap !== false ? 'checked' : ''} /> Sync Milestone to Project Roadmap
              </label>
            </div>
            <div class="pp-gt-field">
              <label for="gtEdNotes">Notes</label>
              <textarea id="gtEdNotes" name="notes" rows="2">${esc(t.notes || '')}</textarea>
            </div>
            <div id="gtEdComputedRow" style="font-size:11px;color:#64748b">
              Computed: <strong id="gtEdComputedStart">${esc(st.start)}</strong> &rarr; <strong id="gtEdComputedFinish">${esc(st.finish)}</strong> &middot; Total Float: <strong id="gtEdComputedFloat">${st.totalFloat}d</strong><span id="gtEdComputedCrit">${st.isCritical ? ' &middot; <strong style="color:#e11d48">Critical Path</strong>' : ''}</span>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:.45rem">
              <button type="button" class="pp-gt-btn" data-gt-act="close-overlay">Cancel</button>
              <button type="submit" class="pp-gt-btn pp-gt-btn-primary">Save Task</button>
            </div>
          </form>
        </div>`;
    }

    if (ov.type === 'xml') {
      const p = ov.preview;
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <form id="ppGtXmlImportForm" class="pp-gt-modal-card">
            <div style="display:flex;align-items:center;justify-content:space-between">
              <h3 style="margin:0;font-size:14px;font-weight:800">Import Microsoft Project XML (.xml)</h3>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay">&times;</button>
            </div>
            <p style="margin:0;font-size:11.5px;color:#64748b">
              Export from Microsoft Project via <strong>File &rarr; Save As &rarr; XML Format (.xml)</strong>. Imports WBS hierarchy, durations, working-day calendars/holidays, predecessors (FS/SS/FF/SF + lag), constraints, resource/department assignments, baselines, % complete, and milestones. Use <strong>Export MS Project</strong> in the toolbar to save back to Microsoft Project.
            </p>
            <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">
              <button type="button" class="pp-gt-btn pp-gt-btn-indigo" data-gt-act="pick-xml">Choose MS Project XML File</button>
              <span style="font-size:11.5px;font-weight:600">${p ? esc(ov.fileName) : 'No file selected'}</span>
            </div>
            ${p ? `
              <div style="padding:.65rem .75rem;border-radius:.7rem;border:1px solid #cbd5e1;background:rgba(99,102,241,.05);font-size:11.5px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.35rem">
                <div><strong>${p.stats.taskCount}</strong> total tasks (${p.stats.summaryCount} summaries)</div>
                <div><strong>${p.stats.milestoneCount}</strong> milestones</div>
                <div><strong>${p.stats.linkCount}</strong> dependency links</div>
                <div>Start: <strong>${esc(p.stats.projectStart)}</strong> (${p.stats.holidayCount} holidays${p.stats.deptMatchedCount ? `, ${p.stats.deptMatchedCount} depts` : ''})</div>
              </div>
              <div style="display:flex;flex-direction:column;gap:.4rem">
                <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600">
                  <input type="radio" name="xmlMode" value="replace" checked /> Replace current project Gantt schedule
                </label>
                <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600">
                  <input type="radio" name="xmlMode" value="append" /> Append as new phase to current schedule
                </label>
                <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600;margin-top:.2rem">
                  <input type="checkbox" name="syncRoadmap" checked /> Sync imported milestones to Project Roadmap (<code>db.milestones</code>)
                </label>
              </div>` : ''}
            <div style="display:flex;justify-content:flex-end;gap:.45rem">
              <button type="button" class="pp-gt-btn" data-gt-act="close-overlay">Cancel</button>
              ${p ? `<button type="submit" class="pp-gt-btn pp-gt-btn-primary">Import Schedule</button>` : ''}
            </div>
          </form>
        </div>`;
    }

    if (ov.type === 'link-xml') {
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <form id="ppGtLinkXmlForm" class="pp-gt-modal-card">
            <div style="display:flex;align-items:center;justify-content:space-between">
              <h3 style="margin:0;font-size:14px;font-weight:800">Link External MS Project XML (Live Read-Only)</h3>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay">&times;</button>
            </div>
            <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.5">
              Connect this project&rsquo;s Gantt directly to an external Microsoft Project <code class="font-mono">.xml</code> file exported via <strong>File &rarr; Save As &rarr; XML Format (.xml)</strong>.
            </p>
            <ul style="margin:0;padding-left:1.1rem;font-size:11.5px;color:#475569;line-height:1.55;display:flex;flex-direction:column;gap:.25rem">
              <li><strong>Automatic updates:</strong> When the external XML file changes on disk, this Gantt automatically refreshes (live file monitoring in desktop Chrome/Edge; one-click <strong>Reload XML</strong> in other browsers).</li>
              <li><strong>Read-only while linked:</strong> Direct edits to this Gantt are disabled while linked because modifications are driven externally by the XML file. Click <strong>Unlink XML</strong> in the banner anytime to make the schedule editable again.</li>
            </ul>
            <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600;font-size:11.5px">
              <input type="checkbox" id="ppGtLinkXmlSyncRoadmap" ${ov.syncRoadmap !== false ? 'checked' : ''} /> Sync linked milestones to Project Roadmap (<code>db.milestones</code>)
            </label>
            <div style="display:flex;justify-content:flex-end;gap:.45rem">
              <button type="button" class="pp-gt-btn" data-gt-act="close-overlay">Cancel</button>
              <button type="button" class="pp-gt-btn pp-gt-btn-primary" data-gt-act="link-xml">Choose XML File to Link</button>
            </div>
          </form>
        </div>`;
    }

    if (ov.type === 'pdf') {
      const po = ctx.pdfOpts || {};
      const orient = po.orientation === 'portrait' ? 'portrait' : 'landscape';
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <form id="ppGtPdfForm" class="pp-gt-modal-card">
            <div style="display:flex;align-items:center;justify-content:space-between">
              <h3 style="margin:0;font-size:14px;font-weight:800">Export Gantt Vector PDF</h3>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay">&times;</button>
            </div>
            <div class="pp-gt-field-grid">
              <div class="pp-gt-field">
                <label for="gtPdfOrient">Orientation</label>
                <select id="gtPdfOrient" name="orientation">
                  <option value="landscape" ${orient === 'landscape' ? 'selected' : ''}>Landscape</option>
                  <option value="portrait" ${orient === 'portrait' ? 'selected' : ''}>Portrait</option>
                </select>
              </div>
              <div class="pp-gt-field">
                <label for="gtPdfFmt">Page Size (${orient === 'portrait' ? 'Portrait' : 'Landscape'})</label>
                <select id="gtPdfFmt" name="format">
                  <option value="a4" ${po.format === 'a4' ? 'selected' : ''}>A4 ${orient === 'portrait' ? 'Portrait (210 &times; 297 mm)' : 'Landscape (297 &times; 210 mm)'}</option>
                  <option value="a3" ${po.format === 'a3' ? 'selected' : ''}>A3 ${orient === 'portrait' ? 'Portrait (297 &times; 420 mm)' : 'Landscape (420 &times; 297 mm)'}</option>
                </select>
              </div>
              <div class="pp-gt-field" style="grid-column:1 / -1">
                <label for="gtPdfScale">Timeline Pagination</label>
                <select id="gtPdfScale" name="scaleMode">
                  <option value="fit" ${po.scaleMode === 'fit' ? 'selected' : ''}>Fit Timeline to 1 Page Wide (multi-page tall)</option>
                  <option value="fit_page" ${po.scaleMode === 'fit_page' ? 'selected' : ''}>Fit Entire Chart to 1 Single Page (1 Wide &times; 1 Tall)</option>
                  <option value="tile" ${po.scaleMode === 'tile' ? 'selected' : ''}>Multi-Page Tiled (repeats task columns)</option>
                </select>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:.35rem">
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="highlightCritical" ${po.highlightCritical ? 'checked' : ''} /> Highlight Critical Path in red</label>
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="showDeps" ${po.showDeps ? 'checked' : ''} /> Draw dependency arrows</label>
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="includeCompleted" ${po.includeCompleted ? 'checked' : ''} /> Include completed tasks (100%)</label>
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="showToday" ${po.showToday ? 'checked' : ''} /> Show Today vertical marker</label>
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="showBaseline" ${po.showBaseline !== false ? 'checked' : ''} /> Show Baseline comparison bars</label>
              <label style="display:inline-flex;align-items:center;gap:.4rem;font-weight:600"><input type="checkbox" name="colorByDept" ${po.colorByDept ? 'checked' : ''} /> Color bars by Department</label>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:.45rem">
              <button type="button" class="pp-gt-btn" data-gt-act="close-overlay">Cancel</button>
              <button type="button" class="pp-gt-btn" data-gt-act="print-pdf" title="Open printable chart + WBS table view">Print Preview</button>
              <button type="submit" class="pp-gt-btn pp-gt-btn-primary">Save Vector PDF</button>
            </div>
          </form>
        </div>`;
    }

    if (ov.type === 'calendar') {
      const cal = (ctx.scheduled && ctx.scheduled.calendar) || {};
      const syncOn = ctx.doc && ctx.doc.calendar ? ctx.doc.calendar.includeCompanyShutdowns !== false : true;
      const shutdownWeeks = Array.isArray(cal.shutdownWeeks) ? cal.shutdownWeeks : [];
      const partialWeeks = Array.isArray(cal.partialHolidayWeeks) ? cal.partialHolidayWeeks : [];
      const coHols = Array.isArray(ctx.companyHolidays) ? ctx.companyHolidays : [];
      const projHols = (ctx.doc && ctx.doc.calendar && Array.isArray(ctx.doc.calendar.holidays)) ? ctx.doc.calendar.holidays : [];
      const groupFn = G.cpm && typeof G.cpm.groupHolidayRanges === 'function'
        ? G.cpm.groupHolidayRanges
        : (arr => arr.map(d => ({ start: d, end: d, count: 1 })));
      const coRanges = groupFn(coHols);
      const projRanges = groupFn(projHols);
      const renderHolidayChip = (r, scope, badgeCls) => r.count > 1
        ? `<span class="pp-gt-badge${badgeCls ? ' ' + badgeCls : ''}">${esc(r.start)}&ndash;${esc(r.end)} (${r.count}d) <button type="button" data-gt-act="remove-holiday" data-scope="${scope}" data-date="${esc(r.start)}" data-end-date="${esc(r.end)}" style="border:0;background:transparent;cursor:pointer;font-weight:800;color:inherit;padding:0 2px" aria-label="Remove ${esc(r.start)} to ${esc(r.end)}">&times;</button></span>`
        : `<span class="pp-gt-badge${badgeCls ? ' ' + badgeCls : ''}">${esc(r.start)} <button type="button" data-gt-act="remove-holiday" data-scope="${scope}" data-date="${esc(r.start)}" style="border:0;background:transparent;cursor:pointer;font-weight:800;color:inherit;padding:0 2px" aria-label="Remove ${esc(r.start)}">&times;</button></span>`;
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <div class="pp-gt-modal-card">
            <div style="display:flex;align-items:center;justify-content:space-between">
              <h3 style="margin:0;font-size:14px;font-weight:800">Schedule Calendar, Shutdowns &amp; Holidays</h3>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay">&times;</button>
            </div>

            <label style="display:flex;align-items:flex-start;gap:.45rem;padding:.55rem .65rem;border-radius:.65rem;border:1px solid #cbd5e1;font-weight:600;cursor:pointer">
              <input id="ppGtSyncShutdownsCb" type="checkbox" data-gt-act="toggle-company-shutdowns" ${syncOn ? 'checked' : ''} style="margin-top:2px" />
              <span>Sync <strong>0% Company Shutdown weeks</strong> from Setup &amp; <strong>Workspace Holidays</strong> into CPM working days</span>
            </label>

            <div style="display:flex;flex-direction:column;gap:.45rem;font-size:11.5px">
              <div style="font-weight:700;color:#475569">Detected from Setup &rarr; Departments (Holiday / Shutdown)</div>
              ${shutdownWeeks.length === 0 && partialWeeks.length === 0
                ? `<div style="color:#64748b">No company-wide shutdown or holiday overrides detected in Setup.</div>`
                : `<div style="display:flex;flex-wrap:wrap;gap:.35rem">
                    ${shutdownWeeks.map(w => `<span class="pp-gt-badge pp-gt-badge-crit">${esc(w.weekKey)} (${esc(w.startIso)}&ndash;${esc(w.endIso)}) &middot; 0% Shutdown</span>`).join('')}
                    ${partialWeeks.map(w => `<span class="pp-gt-badge pp-gt-badge-info" title="Partial weekly capacity dip — exact weekday is unknown so working days stay active; add specific single dates below">${esc(w.weekKey)} (${esc(w.pctLabel)}) &middot; Partial Dip</span>`).join('')}
                  </div>`}
            </div>

            <form id="ppGtHolidayForm" style="display:flex;flex-direction:column;gap:.5rem;padding-top:.45rem;border-top:1px solid #e2e8f0">
              <div class="pp-gt-field-grid">
                <div class="pp-gt-field">
                  <label for="gtHolDate">Start Date</label>
                  <input id="gtHolDate" name="date" type="date" required />
                </div>
                <div class="pp-gt-field">
                  <label for="gtHolEndDate">End Date (optional)</label>
                  <input id="gtHolEndDate" name="endDate" type="date" title="Leave blank for a single day, or pick an end date to add an inclusive range" />
                </div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:flex-end">
                ${(() => {
                  const holScope = (ctx.uiState && ctx.uiState.holidayScope === 'project') ? 'project' : 'workspace';
                  const holSkipWknd = !(ctx.uiState && ctx.uiState.holidaySkipWeekends === false);
                  return `<div class="pp-gt-field" style="flex:1 1 11rem">
                  <label for="gtHolScope">Scope</label>
                  <select id="gtHolScope" name="scope">
                    <option value="workspace"${holScope === 'workspace' ? ' selected' : ''}>Workspace-wide (all projects)</option>
                    <option value="project"${holScope === 'project' ? ' selected' : ''}>This Project only</option>
                  </select>
                </div>
                <label style="display:inline-flex;align-items:center;gap:.35rem;height:31px;font-size:11.5px;font-weight:600;cursor:pointer;user-select:none" title="Skip non-working weekend days when adding a multi-day range">
                  <input id="gtHolSkipWeekends" name="skipWeekends" type="checkbox"${holSkipWknd ? ' checked' : ''} />
                  <span>Skip weekends</span>
                </label>`;
                })()}
                <button type="submit" class="pp-gt-btn pp-gt-btn-primary" style="height:31px">+ Add Holiday(s)</button>
              </div>
            </form>

            <div style="display:flex;flex-direction:column;gap:.45rem;font-size:11.5px">
              <div style="font-weight:700;color:#475569">Workspace Holidays (${coHols.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:.35rem">
                ${coRanges.length === 0
                  ? `<span style="color:#64748b">None</span>`
                  : coRanges.map(r => renderHolidayChip(r, 'workspace', 'pp-gt-badge-warn')).join('')}
              </div>
              <div style="font-weight:700;color:#475569;margin-top:.2rem">Project-Only Holidays (${projHols.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:.35rem">
                ${projRanges.length === 0
                  ? `<span style="color:#64748b">None</span>`
                  : projRanges.map(r => renderHolidayChip(r, 'project', '')).join('')}
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem">
              <div style="display:flex;gap:.35rem">
                <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="undo" ${ctx.canUndo ? '' : 'disabled'} title="Undo (Ctrl+Z)">&larr; Undo</button>
                <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="redo" ${ctx.canRedo ? '' : 'disabled'} title="Redo (Ctrl+Y)">Redo &rarr;</button>
              </div>
              <button type="button" class="pp-gt-btn" data-gt-act="close-overlay">Done</button>
            </div>
          </div>
        </div>`;
    }

    if (ov.type === 'flowchart' && G.flowchart) {
      const departments = Array.isArray(ctx.departments) ? ctx.departments : [];
      const deptMap = {};
      departments.forEach(d => { if (d && d.id) deptMap[d.id] = d; });
      const fcOpts = {
        ...(ctx.flowchartOpts || {}),
        filterDept: (ctx.uiState && ctx.uiState.filterDept) || 'all',
      };
      const fcModel = G.flowchart.buildFlowchartModel(ctx.scheduled, ctx.project, fcOpts, deptMap);
      const fcSvg = G.flowchart.buildFlowchartSvg(fcModel);
      const leafChoices = (ctx.scheduled && Array.isArray(ctx.scheduled.tasks) ? ctx.scheduled.tasks : []).filter(t => !t.isSummary);
      const st = fcModel.stats;
      return `
        <div class="pp-gt-overlay" data-gt-overlay-bg="1">
          <div class="pp-gt-fc-card" role="dialog" aria-label="Gantt Dependency Flowchart Preview">
            <div class="pp-gt-fc-head">
              <div class="pp-gt-title-row">
                <h3 style="margin:0;font-size:14px;font-weight:800">Dependency Flowchart &mdash; [${esc(ctx.project.code)}] ${esc(ctx.project.name)}</h3>
                <span class="pp-gt-badge pp-gt-badge-info">${st.totalNodes} nodes &middot; ${st.edges} links</span>
                ${st.criticalCount > 0 ? `<span class="pp-gt-badge pp-gt-badge-crit">${st.criticalCount} Critical</span>` : ''}
                ${st.isolatedNodes > 0 && fcModel.opts.scope === 'all' ? `<span class="pp-gt-badge">${st.isolatedNodes} Independent</span>` : ''}
              </div>
              <div class="pp-gt-group">
                <div class="pp-gt-zoom-group" role="group" aria-label="Flowchart zoom">
                  <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-zoom-out" title="Zoom out">&minus;</button>
                  <span id="ppGtFcZoomLbl" class="pp-gt-zoom-val">Fit</span>
                  <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-zoom-in" title="Zoom in">+</button>
                  <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-zoom-100" title="Actual size (100%)">100%</button>
                  <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-zoom-fit" title="Fit diagram to window">Fit</button>
                </div>
                <button type="button" id="ppGtFcClearFocusBtn" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-clear-focus" style="display:none" title="Show all nodes cleanly">Clear Trace</button>
                <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="fc-print" title="Open printable diagram view">Print</button>
                <button type="button" class="pp-gt-btn pp-gt-btn-primary" data-gt-act="fc-download-svg" title="Download standalone vector SVG file">Download .SVG</button>
                <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="close-overlay" aria-label="Close flowchart preview">&times;</button>
              </div>
            </div>

            <div id="ppGtFcFilters" class="pp-gt-fc-filters">
              <label>Scope
                <select id="gtFcScope">
                  <option value="all" ${fcModel.opts.scope === 'all' ? 'selected' : ''}>All Tasks</option>
                  <option value="connected" ${fcModel.opts.scope === 'connected' ? 'selected' : ''}>Connected Only</option>
                  <option value="critical" ${fcModel.opts.scope === 'critical' ? 'selected' : ''}>Critical Path</option>
                  <option value="driving" ${fcModel.opts.scope === 'driving' ? 'selected' : ''}>Driving Path</option>
                </select>
              </label>
              <label title="Highlight the driving chain into a specific milestone or task (filters to only that chain in Driving Path scope)">Target
                <select id="gtFcTarget">
                  <option value="" ${!fcModel.opts.targetTaskId ? 'selected' : ''}>Project Finish</option>
                  ${leafChoices.map(t => `<option value="${esc(t.id)}" ${fcModel.opts.targetTaskId === t.id ? 'selected' : ''}>#${t.rowNum} ${t.isMilestone ? '◆ ' : ''}${esc(t.wbs ? `${t.wbs} ` : '')}${esc(t.name)}</option>`).join('')}
                </select>
              </label>
              <label>Layout
                <select id="gtFcDir">
                  <option value="LR" ${fcModel.opts.layoutDir === 'LR' ? 'selected' : ''}>Left &rarr; Right</option>
                  <option value="TB" ${fcModel.opts.layoutDir === 'TB' ? 'selected' : ''}>Top &rarr; Bottom</option>
                </select>
              </label>
              <label><input type="checkbox" id="gtFcGroupPhase" ${fcModel.opts.groupByPhase ? 'checked' : ''} /> Phase Swimlanes</label>
              <label><input type="checkbox" id="gtFcShowDates" ${fcModel.opts.showDates ? 'checked' : ''} /> Dates &amp; Float</label>
              <label><input type="checkbox" id="gtFcShowLags" ${fcModel.opts.showEdgeLabels ? 'checked' : ''} /> Link Lags</label>
              <label><input type="checkbox" id="gtFcHideDone" ${fcModel.opts.hideCompleted ? 'checked' : ''} /> Hide Done</label>
              ${departments.length > 0 ? `<label><input type="checkbox" id="gtFcColorDept" ${fcModel.opts.colorByDept ? 'checked' : ''} /> Color: Dept</label>` : ''}
            </div>

            <div id="ppGtFcViewport" class="pp-gt-fc-viewport">
              <div id="ppGtFcCanvas" class="pp-gt-fc-canvas" style="width:${fcModel.width}px;height:${fcModel.height}px">
                ${fcSvg}
              </div>
            </div>

            <div class="pp-gt-fc-footer">
              <span><strong>Tips:</strong> Drag background to pan &middot; Scroll wheel to zoom &middot; Click any card to trace upstream/downstream chain &middot; Double-click a card to edit task</span>
              <span>${fcModel.width} &times; ${fcModel.height}px SVG</span>
            </div>
          </div>
        </div>`;
    }

    return '';
  }

  function buildDialogHtml(ctx) {
    const { project, doc, scheduled, uiState, syncText, syncTone, canUndo, canRedo, selectedId, hasConflict, mspLinkedFile, hasPassphrase } = ctx;
    const selectedIds = uiState.selectedIds instanceof Set ? uiState.selectedIds : new Set(selectedId ? [selectedId] : []);
    const selCount = selectedIds.size || (selectedId ? 1 : 0);
    const departments = Array.isArray(ctx.departments) ? ctx.departments : [];
    const deptMap = {};
    departments.forEach(d => { if (d && d.id) deptMap[d.id] = d; });
    const visibleRows = getVisibleRows(scheduled, uiState);
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every(r => selectedIds.has(r.id));
    const hasSummaries = (scheduled.tasks || []).some(t => t.isSummary);
    const scale = resolveTimelineScale(scheduled, visibleRows, uiState, ctx.timelineWidth || 720);
    const effectiveRowH = resolveRowHeight(visibleRows, uiState, ctx.timelineHeight || 520);
    const isCompactFit = Boolean(uiState && uiState.fitAll && effectiveRowH <= 18);
    const isMaster = Boolean(ctx.isMaster);
    const xmlLink = ctx.xmlLinkInfo || { enabled: false };
    const isReadOnly = Boolean(ctx.isReadOnly || isMaster || xmlLink.enabled);
    const driveTrace = resolveActiveDrivingTrace(scheduled, uiState, selectedId);
    const drivingIds = driveTrace.nodeIds;
    const drivingTargetLabel = driveTrace.targetLabel;
    const svgHtml = buildTimelineSvg(scheduled, visibleRows, scale, { ...uiState, _effectiveRowH: effectiveRowH, _selectedId: selectedId, _selectedIds: selectedIds, _isReadOnly: isReadOnly }, scheduled.calendar, deptMap, driveTrace);

    const statusBadgeCls = syncTone === 'ok' ? 'pp-gt-badge pp-gt-badge-ok'
      : (syncTone === 'warn' ? 'pp-gt-badge pp-gt-badge-warn'
        : (syncTone === 'error' ? 'pp-gt-badge pp-gt-badge-crit' : 'pp-gt-badge'));
    const calInfo = (scheduled && scheduled.calendar) || {};
    const calBadgeCount = (calInfo.shutdownWeeks?.length || 0) + (calInfo.companyHolidayDates?.size || 0) + (calInfo.projectHolidays?.size || 0) + (calInfo.partialHolidayWeeks?.length || 0);

    const rowsHtml = visibleRows.length === 0
      ? `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:2rem">
          <div style="margin-bottom:.65rem;font-weight:700">${isMaster ? 'No project Gantt schedules available yet' : 'No tasks visible yet'}</div>
          ${isMaster
            ? `<div style="font-size:11.5px;color:#64748b">Open any project in <strong>Projects &rarr; Portfolio</strong> and create or link a Gantt schedule to populate the automatic Master Gantt.</div>`
            : (isReadOnly ? '' : `<div style="display:flex;justify-content:center;gap:.45rem;flex-wrap:wrap">
            <button type="button" class="pp-gt-btn pp-gt-btn-primary" data-gt-act="add-task">+ Add First Task</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-indigo" data-gt-act="open-xml">Import MS Project XML</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-teal-soft" data-gt-act="open-link-xml">Link XML (Live Read-Only)</button>
            <button type="button" class="pp-gt-btn" data-gt-act="pull-ms">Pull Roadmap Milestones</button>
          </div>`)}
        </td></tr>`
      : visibleRows.map(r => {
          const isSel = r.id === selectedId || selectedIds.has(r.id);
          const isChecked = selectedIds.has(r.id);
          const cls = [
            isCompactFit ? 'pp-gt-row-compact' : '',
            isSel ? 'pp-gt-row-sel' : '',
            r.hasCycleWarning ? 'pp-gt-row-cycle' : '',
            r.isSummary ? 'pp-gt-row-sum' : '',
            r.isCompleted ? 'pp-gt-row-done' : '',
          ].filter(Boolean).join(' ');
          const pad = Math.min(isCompactFit ? 32 : 54, (r.depth || 0) * (isCompactFit ? 8 : 14));
          const critLocked = r.isSummary || r.isCompleted || isReadOnly;
          const critTip = r.isSummary
            ? 'Critical status rolled up from subtasks'
            : (r.isCompleted
                ? 'Completed task'
                : (isReadOnly
                    ? (r.isCritical ? 'Critical task' : 'Not critical')
                    : (r.isManualCritical
                        ? `Manually marked ${r.isCritical ? 'Critical' : 'Not Critical'} (auto CPM: ${r.autoCritical ? 'Critical' : 'Not Critical'}) — click to toggle`
                        : `Auto CPM: ${r.isCritical ? 'Critical' : 'Not Critical'} (float ${r.totalFloat}d) — click to toggle manually`)));
          if (isCompactFit) {
            const rowTip = `#${r.rowNum} ${r.name} | ${r.durationDays}d | ${r.start} -> ${r.finish} | ${r.percentComplete}%${r.predecessorText ? ` | Pred: ${r.predecessorText}` : ''}${isReadOnly ? (isMaster ? ' (Double-click to open source project Gantt)' : ' (Read-only)') : ' (Click Edit or double-click row to modify task & dates)'}`;
            const showExtra = effectiveRowH > 9;
            return `
            <tr class="${cls}" data-task-id="${esc(r.id)}" title="${esc(rowTip)}">
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-c"><span class="pp-gt-fit-chk ${isChecked ? 'is-on' : ''}" ${isReadOnly ? 'style="opacity:.35;cursor:default"' : `data-gt-sel-row="${esc(r.id)}"`} role="checkbox" aria-checked="${isChecked ? 'true' : 'false'}" title="Select row ${r.rowNum}"></span></div></td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-c" style="color:#64748b;font-weight:700">${r.rowNum}</div></td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-c"><span class="pp-gt-fit-done ${r.isCompleted ? 'is-on' : ''} ${r.isSummary || isReadOnly ? 'is-dis' : ''}" ${r.isSummary || isReadOnly ? '' : `data-gt-act="toggle-done" data-task-id="${esc(r.id)}"`} title="${r.isSummary ? 'Summary' : (r.isCompleted ? 'Completed' : 'Mark 100% completed')}"></span></div></td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-c"><span class="pp-gt-fit-crit ${r.isCritical ? 'is-on' : ''} ${critLocked ? 'is-dis' : ''}" ${critLocked ? '' : `data-gt-act="toggle-critical" data-task-id="${esc(r.id)}"`} title="${esc(critTip)}"></span></div></td>
              <td>
                <div class="pp-gt-fit-cell" style="padding-left:${pad}px">
                  ${r.isSummary
                    ? `<button type="button" class="pp-gt-fit-caret" data-gt-act="toggle-collapse" data-task-id="${esc(r.id)}" aria-expanded="${!r.collapsed}" title="${r.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}">${r.collapsed ? '&#9656;' : '&#9662;'}</button>`
                    : `<span style="width:var(--gt-caret-sz,12px);flex-shrink:0;text-align:center;line-height:1">${r.isMilestone ? `<span class="pp-gt-ms-icon" title="Milestone">&#9670;</span>` : ''}</span>`}
                  ${r.isProjectRoot && r.projectColor ? `<span style="width:6px;height:6px;border-radius:999px;background:${esc(r.projectColor)};flex-shrink:0"></span>` : ''}
                  ${uiState.showCritical && r.isCritical ? `<span class="pp-gt-crit-dot" title="Critical Path"></span>` : ''}
                  ${uiState.showDriving && !r.isCompleted && drivingIds.has(r.id) && !(uiState.showCritical && r.isCritical) ? `<span class="pp-gt-drive-dot" title="On Driving Path"></span>` : ''}
                  ${!isReadOnly && !r.isSummary && (r.constraintType === 'MSO' || r.constraintType === 'SNET') ? `<button type="button" class="pp-gt-fit-pin" data-gt-act="clear-constraint" data-task-id="${esc(r.id)}" title="Pinned (${esc(r.constraintType)} ${esc(r.constraintDate)}) — click to reset to ASAP">PIN</button>` : ''}
                  ${showExtra && !r.isSummary && r.deptId && deptMap[r.deptId] ? `<span class="pp-gt-dept-chip" style="background:${esc(deptMap[r.deptId].color || '#4f46e5')}">${esc(deptMap[r.deptId].code)}</span>` : ''}
                  <span class="pp-gt-fit-txt" style="${r.isSummary ? 'font-weight:800' : ''}">${esc(r.name)}</span>
                  ${r.isProjectRoot && r.sourceProjectId ? `<button type="button" class="pp-gt-fit-edit" data-gt-act="open-source-project" data-source-project-id="${esc(r.sourceProjectId)}" title="Open source project Gantt">&#8599;</button>` : (isReadOnly ? '' : `<button type="button" class="pp-gt-fit-edit" data-gt-act="edit-task" data-task-id="${esc(r.id)}" title="Edit task, duration, dates &amp; predecessors">&#9998;</button>`)}
                </div>
              </td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-r">${r.durationDays}d</div></td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-c" style="color:#475569">${esc(String(r.start || '').slice(2))}</div></td>
              <td><div class="pp-gt-fit-cell">${esc(r.predecessorText || '-')}</div></td>
              <td><div class="pp-gt-fit-cell pp-gt-fit-cell-r">${r.percentComplete}%</div></td>
            </tr>`;
          }
          return `
            <tr class="${cls}" data-task-id="${esc(r.id)}">
              <td style="text-align:center">
                <input type="checkbox" data-gt-sel-row="${esc(r.id)}" ${isChecked ? 'checked' : ''} ${isReadOnly ? 'disabled' : ''} aria-label="Select row ${r.rowNum}" title="Select row for bulk delete (Shift+click for range)" />
              </td>
              <td style="text-align:center;color:#64748b;font-weight:700">${r.rowNum}</td>
              <td style="text-align:center">
                <input type="checkbox" data-gt-field="done" data-task-id="${esc(r.id)}" ${r.isCompleted ? 'checked' : ''} ${r.isSummary || isReadOnly ? 'disabled' : ''} title="Mark 100% completed" />
              </td>
              <td style="text-align:center">
                <input type="checkbox" class="pp-gt-crit-cb ${r.isManualCritical ? 'is-manual' : ''}" data-gt-field="manualCritical" data-task-id="${esc(r.id)}" ${r.isCritical ? 'checked' : ''} ${critLocked ? 'disabled' : ''} aria-label="Critical task: ${esc(r.name)}" title="${esc(critTip)}" />
              </td>
              <td>
                <div class="pp-gt-name-wrap" style="padding-left:${pad}px">
                  ${r.isSummary
                    ? `<button type="button" class="pp-gt-caret" data-gt-act="toggle-collapse" data-task-id="${esc(r.id)}" aria-expanded="${!r.collapsed}" title="${r.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}">${r.collapsed ? '&#9656;' : '&#9662;'}</button>`
                    : `<span style="width:var(--gt-caret-sz,20px);flex-shrink:0;text-align:center;line-height:1">${r.isMilestone ? `<span class="pp-gt-ms-icon" title="Milestone">&#9670;</span>` : ''}</span>`}
                  ${r.isProjectRoot && r.projectColor ? `<span style="width:8px;height:8px;border-radius:999px;background:${esc(r.projectColor)};flex-shrink:0" title="Project"></span>` : ''}
                  ${uiState.showCritical && r.isCritical ? `<span class="pp-gt-crit-dot" title="Critical Path"></span>` : ''}
                  ${uiState.showDriving && !r.isCompleted && drivingIds.has(r.id) && !(uiState.showCritical && r.isCritical) ? `<span class="pp-gt-drive-dot" title="On Driving Path${drivingTargetLabel ? ` to ${esc(drivingTargetLabel)}` : ''}"></span>` : ''}
                  ${r.hasCycleWarning ? `<span class="pp-gt-badge pp-gt-badge-crit" style="padding:0 4px;font-size:9px" title="Cyclic predecessor detected — click to inspect">&#9888;</span>` : ''}
                  ${!isReadOnly && !r.isSummary && (r.constraintType === 'MSO' || r.constraintType === 'SNET') ? `<button type="button" class="pp-gt-pin-btn" data-gt-act="clear-constraint" data-task-id="${esc(r.id)}" title="Pinned (${esc(r.constraintType)} ${esc(r.constraintDate)}) — click to reset to ASAP">PIN</button>` : ''}
                  ${r.isProjectRoot && r.xmlLinked ? `<span class="pp-gt-badge pp-gt-badge-info" style="padding:0 4px;font-size:9px">XML</span>` : ''}
                  ${!r.isSummary && r.deptId && deptMap[r.deptId] ? `<span class="pp-gt-dept-chip" style="background:${esc(deptMap[r.deptId].color || '#4f46e5')}" title="${esc(deptMap[r.deptId].name)}">${esc(deptMap[r.deptId].code)}</span>` : ''}
                  ${isReadOnly
                    ? `<span class="pp-gt-fit-txt" style="padding:0 3px;${r.isSummary ? 'font-weight:800' : ''}" title="${esc(r.name)}">${esc(r.name)}</span>`
                    : `<input type="text" class="pp-gt-cell-input" data-gt-field="name" data-task-id="${esc(r.id)}" value="${esc(r.name)}" style="${r.isSummary ? 'font-weight:800' : ''}" />`}
                  ${!isReadOnly && r.isMilestone ? `<button type="button" class="pp-gt-caret" data-gt-act="toggle-roadmap" data-task-id="${esc(r.id)}" title="${r.syncToRoadmap !== false ? 'Synced to Project Roadmap (click to unlink)' : 'Local only (click to sync to Roadmap)'}" style="color:${r.syncToRoadmap !== false ? '#0d9488' : '#94a3b8'}">${r.syncToRoadmap !== false ? '&#9733;' : '&#9734;'}</button>` : ''}
                  ${r.isProjectRoot && r.sourceProjectId
                    ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" style="padding:0 5px;height:18px;font-size:9.5px" data-gt-act="open-source-project" data-source-project-id="${esc(r.sourceProjectId)}" title="Open editable Gantt for this project">Open &#8599;</button>`
                    : (isReadOnly ? '' : `<button type="button" class="pp-gt-caret" data-gt-act="edit-task" data-task-id="${esc(r.id)}" title="Edit task details, constraints & notes">&#9998;</button>`)}
                </div>
              </td>
              <td>
                ${isReadOnly
                  ? `<div style="text-align:right;padding:0 3px;color:#475569">${r.durationDays}d</div>`
                  : `<input type="number" min="0" max="999" class="pp-gt-cell-input pp-gt-num-input" data-gt-field="durationDays" data-task-id="${esc(r.id)}" value="${r.durationDays}" ${r.isSummary ? 'disabled' : ''} />`}
              </td>
              ${r.isSummary || isReadOnly
                ? `<td style="font-size:10.5px;white-space:nowrap;color:#64748b;text-align:center">${esc(String(r.start || '').slice(2))}</td>`
                : `<td><input type="date" class="pp-gt-cell-input pp-gt-date-input" data-gt-field="start" data-task-id="${esc(r.id)}" value="${esc(r.start || '')}" aria-label="Start date for ${esc(r.name)}" title="${r.constraintType === 'SNET' || r.constraintType === 'MSO' ? `Pinned (${esc(r.constraintType)} ${esc(r.constraintDate)}) — edit date or clear to reset to ASAP` : 'Edit start date (sets SNET so predecessors are still respected)'}" /></td>`}
              <td>
                ${isReadOnly
                  ? `<div style="padding:0 3px;color:#475569;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.predecessorText || '-')}</div>`
                  : `<input type="text" class="pp-gt-cell-input" data-gt-field="preds" data-task-id="${esc(r.id)}" value="${esc(r.predecessorText)}" placeholder="-" title="Predecessors e.g. 2, 3FS+2d, 4SS" />`}
              </td>
              <td>
                ${isReadOnly
                  ? `<div style="text-align:right;padding:0 3px;color:#475569">${r.percentComplete}%</div>`
                  : `<input type="number" min="0" max="100" class="pp-gt-cell-input pp-gt-num-input" data-gt-field="percentComplete" data-task-id="${esc(r.id)}" value="${r.percentComplete}" ${r.isSummary ? 'disabled' : ''} aria-label="Percent complete for ${esc(r.name)}" />`}
              </td>
            </tr>`;
        }).join('');

    const cycleDetails = Array.isArray(scheduled.cycleDetails) ? scheduled.cycleDetails : [];
    const cycleBannerHtml = (cycleDetails.length > 0 || (scheduled.cycleWarnings && scheduled.cycleWarnings.length > 0)) ? `
      <div class="pp-gt-banner pp-gt-banner-crit">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:.35rem;flex:1 1 auto;min-width:0">
          <strong>Dependency cycle broken automatically:</strong>
          ${cycleDetails.length > 0
            ? cycleDetails.map(cd => {
                const linksDesc = (cd.droppedPreds || []).map(dp => `#${dp.predRowNum || '?'} ${dp.predName} (${dp.type}${dp.lagDays ? (dp.lagDays > 0 ? `+${dp.lagDays}d` : `${dp.lagDays}d`) : ''})`).join(', ');
                return `<button type="button" class="pp-gt-cycle-chip" data-gt-act="edit-task" data-task-id="${esc(cd.taskId)}" title="Click to edit predecessor links on row #${cd.rowNum}">#${cd.rowNum} (${esc(cd.wbs)}) ${esc(cd.name)}${linksDesc ? ` &larr; ${esc(linksDesc)}` : ''}</button>`;
              }).join('')
            : `<span>Check predecessor links on ${scheduled.cycleWarnings.length} task(s).</span>`}
        </div>
        ${cycleDetails.length > 0 ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-danger" data-gt-act="fix-cycles" title="Remove the offending circular link(s)">Fix Cycles</button>` : ''}
      </div>` : '';

    const pinnedCritRows = (scheduled.tasks || []).filter(r => !r.isSummary && r.isCritical && (r.constraintType === 'SNET' || r.constraintType === 'MSO'));
    const pinCutBannerHtml = (uiState.showCritical && scheduled.drivingCount > scheduled.criticalCount && pinnedCritRows.length > 0) ? `
      <div class="pp-gt-banner">
        <span><strong>Pinned date limits Critical Path:</strong> ${pinnedCritRows.slice(0, 2).map(r => `#${r.rowNum} ${esc(r.name)} (${esc(r.constraintType)} ${esc(r.constraintDate)})`).join(', ')}${pinnedCritRows.length > 2 ? ` +${pinnedCritRows.length - 2} more` : ''} gives upstream tasks positive float, leaving ${scheduled.criticalCount} zero-float item(s) while ${scheduled.drivingCount} task(s) form the Driving Path.</span>
        <div class="pp-gt-group">
          ${!uiState.showDriving
            ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-amber" data-gt-act="toggle-driving">Show Driving Path (${scheduled.drivingCount})</button>`
            : `<span class="pp-gt-badge pp-gt-badge-warn">Showing Driving Path (${scheduled.drivingCount})</span>`}
          <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="clear-critical-pins" title="Reset pinned constraint(s) to ASAP so the full Critical Path turns red">Reset Pin${pinnedCritRows.length > 1 ? 's' : ''} to ASAP</button>
        </div>
      </div>` : '';

    return `
      <div class="pp-gt-shell">
        <header class="pp-gt-header">
          <div class="pp-gt-title-row">
            <h2 id="ppGanttTitle" class="pp-gt-title">${isMaster ? `Master Gantt &mdash; All Available Projects (${scheduled.sourceProjectCount || 0})` : `Gantt Schedule &mdash; [${esc(project.code)}] ${esc(project.name)}`}</h2>
            ${xmlLink.enabled ? `<span class="pp-gt-badge pp-gt-badge-info" title="Modifications are driven externally by XML">XML Linked &middot; Read-Only</span>` : ''}
            ${isMaster ? `<span class="pp-gt-badge pp-gt-badge-info">Auto-Generated &middot; Read-Only</span>` : ''}
            <span class="pp-gt-badge pp-gt-badge-info" title="Calculated start to finish">${esc(scheduled.projectStart)} &rarr; ${esc(scheduled.projectFinish)} (${scheduled.totalWorkingDays}d)</span>
            <span class="pp-gt-badge pp-gt-badge-ok">${scheduled.overallPercent}% Done</span>
            ${scheduled.criticalCount > 0 ? `<span class="pp-gt-badge pp-gt-badge-crit" title="${(scheduled.byId ? Array.from(scheduled.byId.values()) : []).some(r => !r.isSummary && (r.constraintType === 'SNET' || r.constraintType === 'MSO') && r.isCritical) ? 'Tasks with 0d total float. A pinned (SNET/MSO) date later than predecessors adds slack to upstream tasks — click PIN to reset to ASAP.' : 'Tasks on the zero-float critical path'}">${scheduled.criticalCount} Critical</span>` : ''}
            ${uiState.showCritical && !uiState.showDriving && scheduled.drivingCount > scheduled.criticalCount ? `<button type="button" class="pp-gt-badge pp-gt-badge-warn" data-gt-act="toggle-driving" style="cursor:pointer" title="A pinned Start Date (SNET/MSO) gave upstream tasks positive float. Click to also highlight the full Driving Path (${scheduled.drivingCount} tasks).">Pin cuts path &middot; Show Driving (${scheduled.drivingCount})</button>` : ''}
            ${uiState.showDriving && drivingIds.size > 0 ? `<span class="pp-gt-badge pp-gt-badge-warn" title="Longest driving predecessor chain${drivingTargetLabel ? ` into ${esc(drivingTargetLabel)}` : ' to project finish'}">${drivingTargetLabel ? `Driving &rarr; ${esc(drivingTargetLabel)} (${drivingIds.size})` : `${drivingIds.size} Driving`}</span>` : ''}
            ${scheduled.hasBaseline && typeof scheduled.baselineSlipDays === 'number' && scheduled.baselineSlipDays !== 0
              ? `<span class="pp-gt-badge ${scheduled.baselineSlipDays > 0 ? 'pp-gt-badge-crit' : 'pp-gt-badge-ok'}" title="Project finish variance vs baseline">${scheduled.baselineSlipDays > 0 ? `+${scheduled.baselineSlipDays}d slip` : `${scheduled.baselineSlipDays}d ahead`}</span>`
              : ''}
            <span class="pp-gt-badge">${scheduled.milestoneCount} Milestones</span>
          </div>
          <div class="pp-gt-group">
            <span id="ppGanttSyncBadge" class="${statusBadgeCls}">${esc(syncText)}</span>
            ${!isMaster ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-teal-soft" data-gt-act="open-master" title="Open Automatic Master Gantt generated from all available project Gantts">Master Gantt</button>` : `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="refresh-master" title="Refresh Master Gantt from all project Gantts">Refresh</button>`}
            ${ctx.isDetached ? '' : `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="toggle-expand" title="Expand / Restore">${uiState.expanded ? 'Restore' : 'Expand'}</button>`}
            <button type="button" id="ppGanttDetachBtn" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="toggle-detach" aria-pressed="${ctx.isDetached ? 'true' : 'false'}" title="${ctx.isDetached ? 'Dock Gantt back into main window' : 'Detach Gantt to a separate window (for a second screen)'}">${ctx.isDetached ? '\u21b5 Dock' : '\u29c9 Detach'}</button>
            <button type="button" id="ppGanttSideBySideBtn" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="popout-copy" title="Open an independent side-by-side reference window for this project (supports multiple projects simultaneously)">\u25a7 Side-by-Side</button>
            <button type="button" id="ppGanttCloseBtn" class="pp-gt-btn pp-gt-btn-xs" aria-label="Close Gantt dialog">&times;</button>
          </div>
        </header>

        <div class="pp-gt-toolbar">
          <div class="pp-gt-group">
            ${!isReadOnly ? `
            <button type="button" class="pp-gt-btn pp-gt-btn-primary" data-gt-act="add-task">+ Task</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-amber-soft" data-gt-act="add-ms">+ Milestone</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-teal-soft" data-gt-act="add-sub" ${selectedId ? '' : 'disabled'}>+ Subtask</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="edit-selected" ${selectedId ? '' : 'disabled'} title="Edit selected task details, dates &amp; predecessors (Enter / Double-click)">&#9998; Edit</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="indent" ${ctx.canIndent ? '' : 'disabled'} title="Indent (make child)">&rarr;</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="outdent" ${ctx.canOutdent ? '' : 'disabled'} title="Outdent (promote)">&larr;</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="move-up" ${selectedId ? '' : 'disabled'} title="Move up">&uarr;</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="move-down" ${selectedId ? '' : 'disabled'} title="Move down">&darr;</button>
            ${hasSummaries ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="expand-all" title="Expand all summary phases">Expand All</button><button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="collapse-all" title="Collapse all summary phases">Collapse All</button>` : ''}
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-danger" data-gt-act="del-task" ${selCount > 0 ? '' : 'disabled'} title="Delete selected task(s) and subtasks (Del)">${selCount > 1 ? `Delete (${selCount})` : 'Delete'}</button>
            ${selCount > 1 ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="clear-selection" title="Clear multi-row selection">Clear (${selCount})</button>` : ''}
            <span style="width:1px;height:18px;background:#cbd5e1;margin:0 2px"></span>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="undo" ${canUndo ? '' : 'disabled'} title="Undo (Ctrl+Z)">Undo</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="redo" ${canRedo ? '' : 'disabled'} title="Redo (Ctrl+Y)">Redo</button>
            ` : `
            ${hasSummaries ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="expand-all" title="Expand all summary phases">Expand All</button><button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="collapse-all" title="Collapse all summary phases">Collapse All</button>` : ''}
            `}
          </div>

          <div class="pp-gt-group">
            ${!isReadOnly ? `<label style="font-size:10.5px;font-weight:700;color:#64748b">Start
              <input type="date" id="ppGtProjStart" value="${esc(doc.projectStart)}" style="margin-left:3px;padding:2px 4px;border:1px solid #cbd5e1;border-radius:.4rem;font-size:11px;background:inherit;color:inherit" />
            </label>` : ''}
            <div class="pp-gt-zoom-group" role="group" aria-label="Timeline horizontal zoom">
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="zoom-out" title="Zoom out timeline (Ctrl + scroll down)">&minus;</button>
              <select id="ppGtZoomSel" class="pp-gt-btn pp-gt-btn-xs" aria-label="Timeline zoom">
                <option value="day" ${uiState.zoom === 'day' ? 'selected' : ''}>Day</option>
                <option value="week" ${uiState.zoom === 'week' ? 'selected' : ''}>Week</option>
                <option value="month" ${uiState.zoom === 'month' ? 'selected' : ''}>Month</option>
                <option value="quarter" ${uiState.zoom === 'quarter' ? 'selected' : ''}>Quarter</option>
                <option value="fit" ${uiState.zoom === 'fit' ? 'selected' : ''}>Fit Width</option>
                ${uiState.zoom === 'custom' ? `<option value="custom" selected>${scale.pxPerDay.toFixed(1)}px/d</option>` : ''}
              </select>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="zoom-in" title="Zoom in timeline (Ctrl + scroll up)">+</button>
            </div>
            <div class="pp-gt-zoom-group" role="group" aria-label="Task row spacing">
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="row-shrink" ${effectiveRowH <= 16 ? 'disabled' : ''} title="Tighten vertical spacing between tasks">Rows &minus;</button>
              <span id="ppGtRowHBadge" class="pp-gt-zoom-val" title="Row height / vertical task padding">${effectiveRowH}px</span>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="row-grow" ${effectiveRowH >= 52 ? 'disabled' : ''} title="Increase vertical spacing between tasks">+</button>
            </div>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.fitAll ? 'pp-gt-btn-active' : ''}" data-gt-act="fit-all" aria-pressed="${uiState.fitAll ? 'true' : 'false'}" title="${uiState.fitAll ? 'Exit Fit All and restore inline editing' : 'Fit entire timeline width and all visible rows into view'}">Fit All</button>
            <select id="ppGtDeptFilter" class="pp-gt-btn pp-gt-btn-xs" aria-label="Filter by department">
              <option value="all" ${!uiState.filterDept || uiState.filterDept === 'all' ? 'selected' : ''}>All Depts</option>
              <option value="__none__" ${uiState.filterDept === '__none__' ? 'selected' : ''}>Unassigned</option>
              ${departments.map(d => `<option value="${esc(d.id)}" ${uiState.filterDept === d.id ? 'selected' : ''}>[${esc(d.code)}] ${esc(d.name)}</option>`).join('')}
            </select>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="scroll-today" title="Scroll timeline to Today">Today</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.showCritical ? 'pp-gt-btn-crit-active' : ''}" data-gt-act="toggle-crit" aria-pressed="${uiState.showCritical ? 'true' : 'false'}" title="${uiState.showCritical ? 'Critical Path highlighting is ON — click to hide' : 'Critical Path highlighting is OFF — click to show'}">${uiState.showCritical ? '&#10003; Critical Path' : '<span class="pp-gt-btn-dot" style="background:#e11d48"></span> Critical Path'}</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.showDriving ? 'pp-gt-btn-drive-active' : ''}" data-gt-act="toggle-driving" aria-pressed="${uiState.showDriving ? 'true' : 'false'}" title="${uiState.showDriving ? 'Driving Path highlighting is ON — click to hide (select any row to trace its driving predecessors)' : 'Driving Path highlighting is OFF — click to highlight longest driving predecessor chain behind pinned dates'}">${uiState.showDriving ? '&#10003; Driving Path' : '<span class="pp-gt-btn-dot" style="background:#d97706"></span> Driving Path'}</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.colorByDept ? 'pp-gt-btn-active' : ''}" data-gt-act="toggle-color-dept" title="Color task bars by owning department">Color: Dept</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.showDeps ? 'pp-gt-btn-active' : ''}" data-gt-act="toggle-deps">Deps</button>
            ${scheduled.hasBaseline ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.showBaseline !== false ? 'pp-gt-btn-active' : ''}" data-gt-act="toggle-baseline">Baseline</button>` : ''}
            ${!isReadOnly ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="set-baseline" title="Save current start/finish dates as Baseline">${scheduled.hasBaseline ? 'Update Baseline' : 'Set Baseline'}</button>
            ${scheduled.hasBaseline ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="clear-baseline" title="Clear saved baseline">Clear Base</button>` : ''}` : ''}
            <button type="button" class="pp-gt-btn pp-gt-btn-xs ${uiState.hideCompleted ? 'pp-gt-btn-active' : ''}" data-gt-act="toggle-hide-done">Hide Done</button>
            ${!isReadOnly ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-violet-soft" data-gt-act="open-calendar" title="Manage Setup shutdown sync &amp; public holidays">Holidays${calBadgeCount > 0 ? ` (${calBadgeCount})` : ''}</button>` : ''}
            <span style="width:1px;height:18px;background:#cbd5e1;margin:0 2px"></span>
            ${!isReadOnly ? `<button type="button" class="pp-gt-btn pp-gt-btn-indigo" data-gt-act="open-xml" title="Import Microsoft Project XML (.xml) — WBS, durations, dependencies, calendars, baselines &amp; departments">Import MS Project</button>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-teal-soft" data-gt-act="open-link-xml" title="Link an external MS Project XML file for live read-only auto-updates">Link XML</button>` : ''}
            ${!isMaster ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="export-xml" title="Export Microsoft Project XML (.xml) compatible with MS Project Desktop">Export MS Project</button>` : ''}
            ${!isReadOnly ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="pull-ms" title="Import existing Roadmap milestones for this project into Gantt">Pull Milestones</button>` : ''}
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-violet" data-gt-act="open-flowchart" title="Generate interactive SVG dependency flowchart / PERT network diagram">Flowchart</button>
            ${!isMaster ? `<button type="button" class="pp-gt-btn pp-gt-btn-amber" data-gt-act="loading-check" title="Compare Gantt schedule weeks against Roadmap FTE allocations">Loading Check</button>` : ''}
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-emerald" data-gt-act="open-pdf">PDF</button>
            ${!isMaster ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="export-json">JSON &darr;</button>` : ''}
            ${!isReadOnly ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-sky-soft" data-gt-act="import-json">JSON &uarr;</button>` : ''}
            <input type="file" id="ppGtJsonFileInput" accept=".json,application/json" hidden />
            <input type="file" id="ppGtXmlFileInput" accept=".xml,application/xml,text/xml" hidden />
            <input type="file" id="ppGtXmlLinkInput" accept=".xml,application/xml,text/xml" hidden />
            ${ctx.canDirSync ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs ${ctx.dirConnected ? 'pp-gt-btn-emerald-soft' : 'pp-gt-btn-sky-soft'}" data-gt-act="link-folder">${ctx.dirConnected ? 'Folder &#10003;' : 'Link Folder'}</button>` : ''}
            ${typeof openSyncEncryptionDialog === 'function' ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs ${hasPassphrase ? 'pp-gt-btn-emerald-soft' : 'pp-gt-btn-amber-soft'}" data-gt-act="passphrase">${hasPassphrase ? 'AES On' : 'Set Passphrase'}</button>` : ''}
          </div>
        </div>

        ${isMaster ? `
          <div class="pp-gt-banner pp-gt-banner-info">
            <span><strong>Automatic Master Gantt (Read-Only):</strong> Generated live from <strong>${scheduled.sourceProjectCount || 0}</strong> available project Gantt(s). Double-click any project or task row (or click <strong>Open &#8599;</strong>) to edit its source schedule.</span>
            <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gt-act="refresh-master">Refresh</button>
          </div>` : ''}

        ${xmlLink.enabled ? `
          <div class="pp-gt-banner ${xmlLink.connected ? 'pp-gt-banner-info' : ''}">
            <span><strong>Linked XML Gantt (Read-Only):</strong> Driven externally by <code>${esc(xmlLink.fileName || 'source.xml')}</code>${xmlLink.connected ? ' &mdash; auto-updates when the source XML file changes.' : (xmlLink.supported ? ' &mdash; file monitor paused (reconnect to resume auto-updates).' : ' &mdash; live auto-polling requires desktop Chrome or Edge; click <strong>Reload XML</strong> to refresh updates.')}${xmlLink.lastSyncedAt ? ` Last synced ${esc(String(xmlLink.lastSyncedAt).replace('T', ' ').slice(0, 16))}.` : ''}</span>
            <div class="pp-gt-group">
              ${xmlLink.connected
                ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gt-act="sync-xml-now">Sync XML Now</button>
                   <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="link-xml">Change XML</button>`
                : (xmlLink.supported && xmlLink.remembered
                  ? `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gt-act="reconnect-xml">Reconnect XML</button>
                     <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="link-xml">Change XML</button>`
                  : `<button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gt-act="link-xml">Reload XML</button>`)}
              <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-danger" data-gt-act="unlink-xml" title="Unlink XML source and make this Gantt editable again">Unlink XML</button>
            </div>
          </div>` : ''}

        ${hasConflict ? `
          <div class="pp-gt-banner">
            <span><strong>Folder conflict:</strong> The shared file <code>${esc(ctx.fileName)}</code> changed on disk while you had local edits.</span>
            <div class="pp-gt-group">
              <button type="button" class="pp-gt-btn pp-gt-btn-xs pp-gt-btn-primary" data-gt-act="conflict-merge">Smart Merge</button>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="conflict-keep">Keep Mine</button>
              <button type="button" class="pp-gt-btn pp-gt-btn-xs" data-gt-act="conflict-remote">Load Disk</button>
            </div>
          </div>` : ''}

        ${ctx.isWhatIfMode ? `
          <div class="pp-gt-banner pp-gt-banner-info">
            <span><strong>What-If Sandbox Active:</strong> Gantt changes stay isolated in memory and will only update Live storage if you <strong>Commit to Live</strong>.</span>
          </div>` : ''}

        ${mspLinkedFile ? `
          <div class="pp-gt-banner pp-gt-banner-info">
            <span>Project also monitors <code>${esc(mspLinkedFile)}</code> via the lightweight <strong>MSP</strong> milestone importer. Both share <code>msp:&lt;UID&gt;</code> keys so Roadmap milestones will not duplicate.</span>
          </div>` : ''}

        ${cycleBannerHtml}
        ${pinCutBannerHtml}

        <div class="pp-gt-split" style="--gt-split-w:${Math.round(uiState.splitWidthPx || 620)}px;--gt-row-h:${effectiveRowH}px;--gt-input-h:${Math.max(12, Math.min(26, effectiveRowH - 4))}px;--gt-caret-sz:${Math.max(8, Math.min(20, effectiveRowH - 4))}px;--gt-caret-font:${effectiveRowH <= 10 ? 7 : (effectiveRowH <= 20 ? 10 : 12)}px;--gt-cb-sz:${effectiveRowH <= 18 ? 11 : (effectiveRowH <= 22 ? 12 : 13)}px;--gt-fit-box-sz:${Math.max(4, Math.min(11, effectiveRowH - 3))}px;--gt-font-sz:${effectiveRowH <= 18 ? 9.5 : (effectiveRowH <= 22 ? 10 : (effectiveRowH <= 26 ? 10.5 : 11.5))}px;--gt-fit-font-sz:${effectiveRowH <= 6 ? 5.5 : (effectiveRowH <= 9 ? 6.8 : (effectiveRowH <= 12 ? 8 : (effectiveRowH <= 15 ? 8.8 : 9.5)))}px;--gt-date-sz:${effectiveRowH <= 18 ? 9 : (effectiveRowH <= 22 ? 9.5 : 10.5)}px">
          <div id="ppGtGridPane" class="pp-gt-grid-pane">
            <table class="pp-gt-table">
              <thead>
                <tr>
                  <th style="width:28px;text-align:center"><input type="checkbox" id="ppGtSelAll" data-gt-sel-all="1" ${allVisibleSelected ? 'checked' : ''} ${isReadOnly ? 'disabled' : ''} aria-label="Select all rows" title="Select / deselect all visible rows" /></th>
                  <th style="width:34px;text-align:center">#</th>
                  <th style="width:44px;text-align:center" title="Mark task 100% completed">Done</th>
                  <th style="width:42px;text-align:center" title="Critical task (auto CPM or manual toggle)">Crit</th>
                  <th style="width:auto;min-width:170px">Task / Milestone</th>
                  <th style="width:54px;text-align:right" title="Duration in working days">Dur</th>
                  <th style="width:108px;text-align:center" title="Start date — edit to set a Start No Earlier Than (SNET) date alongside predecessors, or clear to reset to ASAP">Start</th>
                  <th style="width:78px" title="Predecessors (e.g. 2, 3FS+2d, 4SS)">Pred</th>
                  <th style="width:54px;text-align:right" title="Percent Complete (0-100%)">%</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          <div id="ppGtSplitter" class="pp-gt-splitter" title="Drag to resize left table / timeline"></div>
          <div id="ppGtTlPane" class="pp-gt-tl-pane">
            <div class="pp-gt-tl-inner" style="width:${scale.totalWidth}px">
              ${svgHtml}
            </div>
          </div>
        </div>
        ${buildOverlayHtml(ctx)}
      </div>`;
  }

  G.view = {
    ROW_H,
    HEADER_H,
    esc,
    injectStyles,
    getVisibleRows,
    resolveRowHeight,
    resolveTimelineScale,
    buildTimelineSvg,
    buildDialogHtml,
  };
})();

/* Gantt Flowchart Module: Generates interactive & downloadable vector SVG PERT / dependency network diagrams
 * from scheduled Gantt tasks and predecessors (Sugiyama-style layered DAG, WBS phase swimlanes, LR/TB, lag badges). */
(function ppGanttFlowchartModule() {
  const G = (globalThis.__ppGantt = globalThis.__ppGantt || {});

  function escXml(str) {
    return String(str ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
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

  function wrapLines(text, maxChars, maxLines) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return ['Untitled'];
    const lines = [];
    let cur = '';
    const trunc = (s) => (s.length > maxChars ? `${s.slice(0, Math.max(1, maxChars - 3)).trim()}...` : s);
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const next = cur ? `${cur} ${w}` : w;
      if (next.length <= maxChars) {
        cur = next;
      } else {
        if (cur) lines.push(cur);
        else lines.push(trunc(w));
        cur = cur ? w : '';
        if (lines.length >= maxLines) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(trunc(cur));
    if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
      lines[maxLines - 1] = trunc(lines[maxLines - 1].replace(/\.*$/, '') + '...');
    }
    return lines.slice(0, maxLines);
  }

  function fmtLagBadge(type, lagDays) {
    const t = String(type || 'FS').toUpperCase();
    const lag = Math.round(Number(lagDays) || 0);
    if (t === 'FS' && lag === 0) return '';
    const lagStr = lag === 0 ? '' : (lag > 0 ? `+${lag}d` : `${lag}d`);
    return `${t}${lagStr}`;
  }

  function shortIso(iso) {
    const s = String(iso || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(2) : s;
  }

  function buildFlowchartModel(scheduled, project = {}, rawOpts = {}, deptMap = {}) {
    const opts = {
      scope: ['all', 'connected', 'critical', 'driving'].includes(rawOpts.scope) ? rawOpts.scope : 'all',
      layoutDir: rawOpts.layoutDir === 'TB' ? 'TB' : 'LR',
      groupByPhase: rawOpts.groupByPhase !== false,
      showDates: rawOpts.showDates !== false,
      showEdgeLabels: rawOpts.showEdgeLabels !== false,
      hideCompleted: Boolean(rawOpts.hideCompleted),
      filterDept: rawOpts.filterDept ? String(rawOpts.filterDept) : 'all',
      colorByDept: Boolean(rawOpts.colorByDept),
      targetTaskId: rawOpts.targetTaskId ? String(rawOpts.targetTaskId) : '',
    };

    const allTasks = Array.isArray(scheduled && scheduled.tasks) ? scheduled.tasks : [];
    const byId = new Map(allTasks.map(t => [t.id, t]));

    // Collect descendant leaves for any summary row (so summary predecessors map to their latest-finishing leaf)
    const leafDescendantsBySum = new Map();
    const collectLeaves = (sumId) => {
      if (leafDescendantsBySum.has(sumId)) return leafDescendantsBySum.get(sumId);
      const out = [];
      allTasks.forEach(t => {
        if (t.isSummary) return;
        let p = t.parentId;
        const guard = new Set();
        while (p && !guard.has(p)) {
          if (p === sumId) { out.push(t); break; }
          guard.add(p);
          p = byId.get(p) ? byId.get(p).parentId : null;
        }
      });
      leafDescendantsBySum.set(sumId, out);
      return out;
    };

    // Track cycle edges already dropped by CPM so they don't re-introduce loops
    const droppedCycleKeys = new Set();
    if (Array.isArray(scheduled && scheduled.cycleDetails)) {
      scheduled.cycleDetails.forEach(cd => {
        (cd.droppedPreds || []).forEach(dp => {
          droppedCycleKeys.add(`${dp.predId}->${cd.taskId}`);
        });
      });
    }

    // Determine active driving path (supports explicit targetTaskId even if completed or overlapping critical path)
    const hasExplicitTarget = Boolean(opts.targetTaskId && byId.has(opts.targetTaskId));
    let drivingNodeIds = scheduled && scheduled.drivingPathIds instanceof Set ? scheduled.drivingPathIds : new Set();
    let drivingEdgeKeys = scheduled && scheduled.drivingEdgeKeys instanceof Set ? scheduled.drivingEdgeKeys : new Set();
    let drivingTargetLabel = '';
    if (hasExplicitTarget) {
      const targetTask = byId.get(opts.targetTaskId);
      drivingTargetLabel = `#${targetTask.rowNum || ''} ${targetTask.wbs ? `${targetTask.wbs} ` : ''}${targetTask.name || ''}`.trim();
      const targetTrace = (G.cpm && typeof G.cpm.computeDrivingPathToTarget === 'function')
        ? G.cpm.computeDrivingPathToTarget(scheduled, opts.targetTaskId)
        : null;
      if (targetTrace && targetTrace.nodeIds && targetTrace.nodeIds.size > 0) {
        drivingNodeIds = targetTrace.nodeIds;
        drivingEdgeKeys = targetTrace.edgeKeys || new Set();
        if (targetTrace.targetLabel) drivingTargetLabel = targetTrace.targetLabel;
      } else {
        // Fallback upstream predecessor trace (e.g. when target task/milestone is 100% completed)
        drivingNodeIds = new Set([opts.targetTaskId]);
        drivingEdgeKeys = new Set();
        const q = [opts.targetTaskId];
        while (q.length > 0) {
          const curId = q.shift();
          const curTask = byId.get(curId);
          if (!curTask) continue;
          (curTask.predecessors || []).forEach(pr => {
            if (!pr || !pr.taskId || droppedCycleKeys.has(`${pr.taskId}->${curId}`)) return;
            const rawPred = byId.get(pr.taskId);
            if (!rawPred) return;
            const predLeaves = rawPred.isSummary ? collectLeaves(rawPred.id) : [rawPred];
            predLeaves.forEach(p => {
              if (!p || p.id === curId) return;
              drivingEdgeKeys.add(`${p.id}->${curId}`);
              if (!drivingNodeIds.has(p.id)) {
                drivingNodeIds.add(p.id);
                q.push(p.id);
              }
            });
          });
        }
      }
    }

    // Map each task to its top-level WBS phase (summary root ancestor)
    const getTopPhase = (task) => {
      if (!task) return { id: '__root__', name: 'General Tasks', wbs: '', pct: 0, order: 0 };
      let cur = task;
      const seen = new Set([cur.id]);
      while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
        cur = byId.get(cur.parentId);
        seen.add(cur.id);
      }
      if (cur.id !== task.id && cur.isSummary) {
        return {
          id: cur.id,
          name: cur.name || 'Phase',
          wbs: cur.wbs || '',
          pct: Math.round(Number(cur.percentComplete) || 0),
          order: cur.rowNum || 0,
        };
      }
      return {
        id: '__general__',
        name: 'Top-Level Tasks',
        wbs: '',
        pct: Math.round(Number(scheduled && scheduled.overallPercent) || 0),
        order: 999999,
      };
    };

    // Step 1: Leaf tasks + base filters (hideCompleted, dept)
    const leafPool = allTasks.filter(t => {
      if (t.isSummary) return false;
      if (opts.hideCompleted && t.isCompleted) return false;
      if (opts.filterDept && opts.filterDept !== 'all') {
        if (opts.filterDept === '__none__' ? Boolean(t.deptId) : t.deptId !== opts.filterDept) return false;
      }
      return true;
    });
    const poolIds = new Set(leafPool.map(t => t.id));

    // Build candidate edges among pooled leaf tasks
    const rawEdges = [];
    const edgeSeen = new Set();
    leafPool.forEach(succ => {
      (succ.predecessors || []).forEach(pr => {
        if (!pr || !pr.taskId || droppedCycleKeys.has(`${pr.taskId}->${succ.id}`)) return;
        const rawPred = byId.get(pr.taskId);
        if (!rawPred) return;
        let predLeaves = [];
        if (!rawPred.isSummary) {
          if (poolIds.has(rawPred.id)) predLeaves = [rawPred];
        } else {
          const desc = collectLeaves(rawPred.id).filter(x => poolIds.has(x.id));
          if (desc.length > 0) {
            const maxFinish = desc.reduce((m, x) => Math.max(m, Number.isFinite(x.finishMs) ? x.finishMs : -Infinity), -Infinity);
            predLeaves = desc.filter(x => !Number.isFinite(maxFinish) || x.finishMs === maxFinish);
            if (predLeaves.length === 0) predLeaves = [desc[desc.length - 1]];
          }
        }
        predLeaves.forEach(pred => {
          if (pred.id === succ.id) return;
          const type = String(pr.type || 'FS').toUpperCase();
          const lagDays = Math.round(Number(pr.lagDays) || 0);
          const key = `${pred.id}->${succ.id}:${type}:${lagDays}`;
          if (edgeSeen.has(key)) return;
          edgeSeen.add(key);
          const pairKey = `${pred.id}->${succ.id}`;
          rawEdges.push({
            id: key,
            from: pred.id,
            to: succ.id,
            type,
            lagDays,
            lagLabel: fmtLagBadge(type, lagDays),
            isCriticalEdge: Boolean(pred.isCritical),
            isDrivingEdge: drivingEdgeKeys.has(pairKey),
            isBackEdge: false,
          });
        });
      });
    });

    // Step 2: Apply scope filter
    let keptIds = new Set(poolIds);
    if (opts.scope === 'connected') {
      const conn = new Set();
      rawEdges.forEach(e => { conn.add(e.from); conn.add(e.to); });
      keptIds = conn;
    } else if (opts.scope === 'critical') {
      const crit = new Set(leafPool.filter(t => t.isCritical).map(t => t.id));
      // Also keep zero-successor critical-exposure milestones fed by a critical predecessor
      rawEdges.forEach(e => {
        if (e.isCriticalEdge) {
          const succ = byId.get(e.to);
          if (succ && succ.isMilestone) crit.add(succ.id);
        }
      });
      keptIds = crit;
    } else if (opts.scope === 'driving') {
      keptIds = new Set(leafPool.filter(t => drivingNodeIds.has(t.id)).map(t => t.id));
    }

    const filteredNodes = leafPool.filter(t => keptIds.has(t.id));
    const filteredIds = new Set(filteredNodes.map(t => t.id));
    const filteredEdges = rawEdges.filter(e => filteredIds.has(e.from) && filteredIds.has(e.to));

    // Separate connected DAG nodes from unlinked isolated nodes (in 'all' scope)
    const adjOut = new Map();
    const adjIn = new Map();
    filteredNodes.forEach(n => { adjOut.set(n.id, []); adjIn.set(n.id, []); });
    filteredEdges.forEach(e => {
      adjOut.get(e.from).push(e);
      adjIn.get(e.to).push(e);
    });

    const dagTasks = [];
    const isoTasks = [];
    filteredNodes.forEach(t => {
      const hasLinks = (adjOut.get(t.id).length > 0) || (adjIn.get(t.id).length > 0);
      if (hasLinks || opts.scope !== 'all') dagTasks.push(t);
      else isoTasks.push(t);
    });

    // Build internal node objects with phase info
    const makeNodeObj = (t) => {
      const ph = getTopPhase(t);
      const deptObj = opts.colorByDept && t.deptId ? (deptMap[t.deptId] || null) : null;
      return {
        id: t.id,
        rowNum: t.rowNum || 0,
        wbs: String(t.wbs || ''),
        name: String(t.name || 'Untitled'),
        durationDays: Math.max(0, Math.round(Number(t.durationDays) || 0)),
        percentComplete: Math.max(0, Math.min(100, Math.round(Number(t.percentComplete) || 0))),
        isMilestone: Boolean(t.isMilestone),
        isCritical: Boolean(t.isCritical),
        isCompleted: Boolean(t.isCompleted),
        isDriving: drivingNodeIds.has(t.id),
        isTarget: hasExplicitTarget && t.id === opts.targetTaskId,
        totalFloat: Number.isFinite(Number(t.totalFloat)) ? Math.round(Number(t.totalFloat)) : 0,
        start: String(t.start || ''),
        finish: String(t.finish || ''),
        deptCode: deptObj ? String(deptObj.code || '') : '',
        deptColor: deptObj ? String(deptObj.color || '#4f46e5') : '',
        phaseId: ph.id,
        phaseName: ph.name,
        phaseWbs: ph.wbs,
        phasePct: ph.pct,
        phaseOrder: ph.order,
        rank: 0,
        orderInRank: 0,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
      };
    };

    const nodes = dagTasks.map(makeNodeObj);
    const isolatedNodes = isoTasks.map(makeNodeObj);
    const nodeById = new Map(nodes.map(n => [n.id, n]));

    // Step 3: DFS cycle guard so DAG layout is guaranteed loop-free
    const color = new Map(); // 0=unvisited, 1=visiting, 2=done
    const forwardOut = new Map();
    const forwardIn = new Map();
    nodes.forEach(n => { forwardOut.set(n.id, []); forwardIn.set(n.id, []); });
    const dfsVisit = (uId) => {
      color.set(uId, 1);
      const edgesFromU = adjOut.get(uId) || [];
      for (let i = 0; i < edgesFromU.length; i++) {
        const e = edgesFromU[i];
        if (!nodeById.has(e.to)) continue;
        const c = color.get(e.to) || 0;
        if (c === 1) {
          e.isBackEdge = true;
        } else {
          forwardOut.get(uId).push(e);
          forwardIn.get(e.to).push(e);
          if (c === 0) dfsVisit(e.to);
        }
      }
      color.set(uId, 2);
    };
    nodes.forEach(n => { if (!color.get(n.id)) dfsVisit(n.id); });

    // Step 4: Longest-path topological rank assignment + right-pull pass for source feeders
    const inDeg = new Map();
    const queue = [];
    nodes.forEach(n => {
      const deg = (forwardIn.get(n.id) || []).length;
      inDeg.set(n.id, deg);
      if (deg === 0) queue.push(n.id);
    });
    const topo = [];
    let qHead = 0;
    while (qHead < queue.length) {
      const uId = queue[qHead++];
      topo.push(uId);
      const uNode = nodeById.get(uId);
      (forwardOut.get(uId) || []).forEach(e => {
        const vNode = nodeById.get(e.to);
        if (vNode && vNode.rank < uNode.rank + 1) vNode.rank = uNode.rank + 1;
        const nextDeg = (inDeg.get(e.to) || 0) - 1;
        inDeg.set(e.to, nextDeg);
        if (nextDeg === 0) queue.push(e.to);
      });
    }
    // Right-pull standalone feeder sources directly next to their earliest successor
    nodes.forEach(n => {
      const outs = forwardOut.get(n.id) || [];
      const ins = forwardIn.get(n.id) || [];
      if (ins.length === 0 && outs.length > 0) {
        let minSuccRank = Infinity;
        outs.forEach(e => {
          const v = nodeById.get(e.to);
          if (v && v.rank < minSuccRank) minSuccRank = v.rank;
        });
        if (Number.isFinite(minSuccRank) && minSuccRank > 1) {
          n.rank = minSuccRank - 1;
        }
      }
    });
    let minRank = Infinity;
    let maxRank = 0;
    nodes.forEach(n => {
      if (n.rank < minRank) minRank = n.rank;
      if (n.rank > maxRank) maxRank = n.rank;
    });
    if (nodes.length > 0 && Number.isFinite(minRank) && minRank > 0) {
      nodes.forEach(n => { n.rank -= minRank; });
      maxRank -= minRank;
    }

    // Step 5: Barycenter crossing minimization across ranks
    const rankBuckets = Array.from({ length: Math.max(1, maxRank + 1) }, () => []);
    nodes.forEach(n => { rankBuckets[n.rank].push(n); });
    rankBuckets.forEach(bucket => {
      bucket.sort((a, b) => a.rowNum - b.rowNum);
      bucket.forEach((n, idx) => { n.orderInRank = idx; });
    });
    for (let sweep = 0; sweep < 4; sweep++) {
      const forward = sweep % 2 === 0;
      const startR = forward ? 1 : maxRank - 1;
      const endR = forward ? maxRank + 1 : -1;
      const stepR = forward ? 1 : -1;
      for (let r = startR; r !== endR; r += stepR) {
        const bucket = rankBuckets[r];
        if (!bucket || bucket.length <= 1) continue;
        bucket.sort((a, b) => {
          const nbEdgesA = forward ? (forwardIn.get(a.id) || []) : (forwardOut.get(a.id) || []);
          const nbEdgesB = forward ? (forwardIn.get(b.id) || []) : (forwardOut.get(b.id) || []);
          const avgOrder = (node, es) => {
            if (!es || es.length === 0) return node.orderInRank;
            let sum = 0;
            let cnt = 0;
            es.forEach(e => {
              const nb = nodeById.get(forward ? e.from : e.to);
              if (nb) { sum += nb.orderInRank; cnt++; }
            });
            return cnt > 0 ? sum / cnt : node.orderInRank;
          };
          const oa = avgOrder(a, nbEdgesA);
          const ob = avgOrder(b, nbEdgesB);
          if (Math.abs(oa - ob) > 0.01) return oa - ob;
          return a.rowNum - b.rowNum;
        });
        bucket.forEach((n, idx) => { n.orderInRank = idx; });
      }
    }

    // Step 6: Geometry & Coordinate Placement
    const isLR = opts.layoutDir === 'LR';
    const nodeW = isLR ? 196 : 192;
    const nodeH = opts.showDates ? (isLR ? 68 : 66) : 48;
    const gapX = isLR ? 64 : 26;
    const gapY = isLR ? 20 : 56;
    const padX = 24;
    const topBannerH = 92; // header bar + legend strip
    const contentTop = topBannerH + 16;

    nodes.forEach(n => { n.w = nodeW; n.h = nodeH; });
    isolatedNodes.forEach(n => { n.w = nodeW; n.h = nodeH; });

    const phases = [];
    let dagEndX = padX + nodeW;
    let dagEndY = contentTop;

    if (nodes.length > 0) {
      if (opts.groupByPhase) {
        // Group nodes by WBS phase preserving phase order
        const phaseMap = new Map();
        nodes.forEach(n => {
          if (!phaseMap.has(n.phaseId)) {
            phaseMap.set(n.phaseId, {
              id: n.phaseId,
              name: n.phaseName,
              wbs: n.phaseWbs,
              pct: n.phasePct,
              order: n.phaseOrder,
              nodes: [],
              x: 0, y: 0, w: 0, h: 0,
            });
          }
          phaseMap.get(n.phaseId).nodes.push(n);
        });
        const sortedPhases = Array.from(phaseMap.values()).sort((a, b) => a.order - b.order);

        if (isLR) {
          const laneHeaderW = 166;
          const lanePadY = 16;
          const laneGapY = 14;
          const rankBaseX = padX + laneHeaderW + 18;
          const laneWidth = laneHeaderW + 18 + (maxRank + 1) * nodeW + maxRank * gapX + 20;
          let curY = contentTop;
          sortedPhases.forEach((ph, phIdx) => {
            const perRank = Array.from({ length: maxRank + 1 }, () => []);
            ph.nodes.forEach(n => perRank[n.rank].push(n));
            let maxRows = 1;
            perRank.forEach(b => {
              b.sort((a, b2) => a.orderInRank - b2.orderInRank || a.rowNum - b2.rowNum);
              if (b.length > maxRows) maxRows = b.length;
            });
            const laneH = Math.max(nodeH + lanePadY * 2, lanePadY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * gapY);
            ph.x = padX;
            ph.y = curY;
            ph.w = laneWidth;
            ph.h = laneH;
            ph.alt = phIdx % 2 === 1;
            ph.headerW = laneHeaderW;
            perRank.forEach((b, rIdx) => {
              const colX = rankBaseX + rIdx * (nodeW + gapX);
              const stackH = b.length * nodeH + Math.max(0, b.length - 1) * gapY;
              const startY = curY + (laneH - stackH) / 2;
              b.forEach((n, i) => {
                n.x = Math.round(colX);
                n.y = Math.round(startY + i * (nodeH + gapY));
              });
            });
            phases.push(ph);
            curY += laneH + laneGapY;
          });
          dagEndX = padX + laneWidth;
          dagEndY = curY - laneGapY;
        } else {
          // TB + phase swimlanes (vertical columns per phase, shared rank Y)
          const laneHdrH = 34;
          const lanePadX = 16;
          const laneGapX = 16;
          const rankBaseY = contentTop + laneHdrH + 14;
          const laneHeight = laneHdrH + 14 + (maxRank + 1) * nodeH + maxRank * gapY + 18;
          let curX = padX;
          sortedPhases.forEach((ph, phIdx) => {
            const perRank = Array.from({ length: maxRank + 1 }, () => []);
            ph.nodes.forEach(n => perRank[n.rank].push(n));
            let maxCols = 1;
            perRank.forEach(b => {
              b.sort((a, b2) => a.orderInRank - b2.orderInRank || a.rowNum - b2.rowNum);
              if (b.length > maxCols) maxCols = b.length;
            });
            const laneW = Math.max(nodeW + lanePadX * 2, lanePadX * 2 + maxCols * nodeW + Math.max(0, maxCols - 1) * gapX);
            ph.x = curX;
            ph.y = contentTop;
            ph.w = laneW;
            ph.h = laneHeight;
            ph.alt = phIdx % 2 === 1;
            ph.headerH = laneHdrH;
            perRank.forEach((b, rIdx) => {
              const rowY = rankBaseY + rIdx * (nodeH + gapY);
              const stackW = b.length * nodeW + Math.max(0, b.length - 1) * gapX;
              const startX = curX + (laneW - stackW) / 2;
              b.forEach((n, i) => {
                n.x = Math.round(startX + i * (nodeW + gapX));
                n.y = Math.round(rowY);
              });
            });
            phases.push(ph);
            curX += laneW + laneGapX;
          });
          dagEndX = curX - laneGapX;
          dagEndY = contentTop + laneHeight;
        }
      } else if (isLR) {
        const maxBucketLen = rankBuckets.reduce((m, b) => Math.max(m, b.length), 1);
        const totalSpanH = maxBucketLen * nodeH + Math.max(0, maxBucketLen - 1) * gapY;
        rankBuckets.forEach((b, rIdx) => {
          const colX = padX + rIdx * (nodeW + gapX);
          const stackH = b.length * nodeH + Math.max(0, b.length - 1) * gapY;
          const startY = contentTop + (totalSpanH - stackH) / 2;
          b.forEach((n, i) => {
            n.x = Math.round(colX);
            n.y = Math.round(startY + i * (nodeH + gapY));
          });
        });
        dagEndX = padX + (maxRank + 1) * nodeW + maxRank * gapX;
        dagEndY = contentTop + totalSpanH;
      } else {
        const maxBucketLen = rankBuckets.reduce((m, b) => Math.max(m, b.length), 1);
        const totalSpanW = maxBucketLen * nodeW + Math.max(0, maxBucketLen - 1) * gapX;
        rankBuckets.forEach((b, rIdx) => {
          const rowY = contentTop + rIdx * (nodeH + gapY);
          const stackW = b.length * nodeW + Math.max(0, b.length - 1) * gapX;
          const startX = padX + (totalSpanW - stackW) / 2;
          b.forEach((n, i) => {
            n.x = Math.round(startX + i * (nodeW + gapX));
            n.y = Math.round(rowY);
          });
        });
        dagEndX = padX + totalSpanW;
        dagEndY = contentTop + (maxRank + 1) * nodeH + maxRank * gapY;
      }
    }

    // Step 7: Isolated (unlinked) tasks compact footer grid
    let isoBox = null;
    if (isolatedNodes.length > 0) {
      const isoStartY = nodes.length > 0 ? dagEndY + 28 : contentTop;
      const availW = Math.max(660, dagEndX - padX);
      const cols = Math.max(1, Math.min(isolatedNodes.length, Math.floor((availW - 24 + 16) / (nodeW + 16))));
      const rows = Math.ceil(isolatedNodes.length / cols);
      const boxW = Math.max(availW, cols * nodeW + Math.max(0, cols - 1) * 16 + 32);
      const boxH = 38 + rows * nodeH + Math.max(0, rows - 1) * 14 + 16;
      isolatedNodes.sort((a, b) => a.rowNum - b.rowNum);
      isolatedNodes.forEach((n, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        n.x = Math.round(padX + 16 + c * (nodeW + 16));
        n.y = Math.round(isoStartY + 38 + r * (nodeH + 14));
      });
      isoBox = {
        x: padX,
        y: Math.round(isoStartY),
        w: Math.round(boxW),
        h: Math.round(boxH),
        count: isolatedNodes.length,
      };
      dagEndX = Math.max(dagEndX, padX + boxW);
      dagEndY = isoStartY + boxH;
    }

    // Step 8: Route dependency edges with staggered ports & smooth multi-rank arcs
    const outGroups = new Map();
    const inGroups = new Map();
    filteredEdges.forEach(e => {
      if (!nodeById.has(e.from) || !nodeById.has(e.to)) return;
      if (!outGroups.has(e.from)) outGroups.set(e.from, []);
      if (!inGroups.has(e.to)) inGroups.set(e.to, []);
      outGroups.get(e.from).push(e);
      inGroups.get(e.to).push(e);
    });
    outGroups.forEach(list => list.sort((a, b) => {
      const na = nodeById.get(a.to);
      const nb = nodeById.get(b.to);
      return isLR ? (na.y - nb.y) : (na.x - nb.x);
    }));
    inGroups.forEach(list => list.sort((a, b) => {
      const na = nodeById.get(a.from);
      const nb = nodeById.get(b.from);
      return isLR ? (na.y - nb.y) : (na.x - nb.x);
    }));

    const outSlot = new Map();
    const inSlot = new Map();
    outGroups.forEach(list => list.forEach((e, idx) => outSlot.set(e.id, { idx, len: list.length })));
    inGroups.forEach(list => list.forEach((e, idx) => inSlot.set(e.id, { idx, len: list.length })));

    const routedEdges = [];
    let maxRightOverflow = 0;
    let maxBottomOverflow = 0;
    filteredEdges.forEach((e, edgeIdx) => {
      const u = nodeById.get(e.from);
      const v = nodeById.get(e.to);
      if (!u || !v) return;
      const os = outSlot.get(e.id) || { idx: 0, len: 1 };
      const is = inSlot.get(e.id) || { idx: 0, len: 1 };
      const spreadFrac = (slot) => (slot.len <= 1 ? 0 : (slot.idx - (slot.len - 1) / 2) / Math.max(1, slot.len));

      let x1, y1, x2, y2, pathD, lblX, lblY;
      if (isLR) {
        const dy1 = spreadFrac(os) * (nodeH * 0.56);
        const dy2 = spreadFrac(is) * (nodeH * 0.56);
        x1 = u.x + u.w;
        y1 = u.y + u.h / 2 + dy1;
        x2 = v.x;
        y2 = v.y + v.h / 2 + dy2;
        const rankDiff = v.rank - u.rank;
        if (e.isBackEdge || x2 <= x1 + 8) {
          const arcDir = (edgeIdx % 2 === 0 ? -1 : 1);
          const bypassY = arcDir < 0
            ? Math.min(u.y, v.y) - 22 - (edgeIdx % 3) * 8
            : Math.max(u.y + u.h, v.y + v.h) + 22 + (edgeIdx % 3) * 8;
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + 36).toFixed(1)} ${bypassY.toFixed(1)}, ${(x2 - 36).toFixed(1)} ${bypassY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = (x1 + x2) / 2;
          lblY = bypassY + (arcDir < 0 ? 4 : -4);
        } else if (rankDiff > 1) {
          const sameLaneClose = Math.abs(y1 - y2) < nodeH * 0.65;
          const arcOffset = sameLaneClose ? ((edgeIdx % 2 === 0 ? -1 : 1) * (nodeH * 0.62 + (rankDiff - 1) * 8)) : 0;
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2 + arcOffset;
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = midX;
          lblY = (y1 + 2 * midY + y2) / 4;
        } else {
          const dx = Math.max(24, (x2 - x1) * 0.48);
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = (x1 + x2) / 2;
          lblY = (y1 + y2) / 2;
        }
      } else {
        const dx1 = spreadFrac(os) * (nodeW * 0.56);
        const dx2 = spreadFrac(is) * (nodeW * 0.56);
        x1 = u.x + u.w / 2 + dx1;
        y1 = u.y + u.h;
        x2 = v.x + v.w / 2 + dx2;
        y2 = v.y;
        const rankDiff = v.rank - u.rank;
        if (e.isBackEdge || y2 <= y1 + 8) {
          const arcDir = (edgeIdx % 2 === 0 ? -1 : 1);
          const bypassX = arcDir < 0
            ? Math.min(u.x, v.x) - 24 - (edgeIdx % 3) * 8
            : Math.max(u.x + u.w, v.x + v.w) + 24 + (edgeIdx % 3) * 8;
          maxRightOverflow = Math.max(maxRightOverflow, bypassX + 20);
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${bypassX.toFixed(1)} ${(y1 + 32).toFixed(1)}, ${bypassX.toFixed(1)} ${(y2 - 32).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = bypassX;
          lblY = (y1 + y2) / 2;
        } else if (rankDiff > 1) {
          const sameColClose = Math.abs(x1 - x2) < nodeW * 0.55;
          const arcOffset = sameColClose ? ((edgeIdx % 2 === 0 ? -1 : 1) * (nodeW * 0.58 + (rankDiff - 1) * 8)) : 0;
          const midX = (x1 + x2) / 2 + arcOffset;
          const midY = (y1 + y2) / 2;
          maxRightOverflow = Math.max(maxRightOverflow, midX + 30);
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = (x1 + 2 * midX + x2) / 4;
          lblY = midY;
        } else {
          const dy = Math.max(22, (y2 - y1) * 0.48);
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          lblX = (x1 + x2) / 2;
          lblY = (y1 + y2) / 2;
        }
      }
      maxBottomOverflow = Math.max(maxBottomOverflow, lblY + 24);
      routedEdges.push({ ...e, pathD, lblX, lblY });
    });

    const totalNodeCount = nodes.length + isolatedNodes.length;
    const width = totalNodeCount === 0
      ? 860
      : Math.max(880, Math.round(Math.max(dagEndX, maxRightOverflow) + padX));
    const height = totalNodeCount === 0
      ? 360
      : Math.max(360, Math.round(Math.max(dagEndY, maxBottomOverflow) + 28));

    const critNodeCount = [...nodes, ...isolatedNodes].filter(n => n.isCritical).length;
    const msCount = [...nodes, ...isolatedNodes].filter(n => n.isMilestone).length;

    return {
      width,
      height,
      topBannerH,
      padX,
      nodes,
      isolatedNodes,
      edges: routedEdges,
      phases,
      isoBox,
      opts,
      hasExplicitTarget,
      targetTaskId: hasExplicitTarget ? opts.targetTaskId : '',
      drivingTargetLabel,
      project: {
        code: String(project && project.code ? project.code : 'PRJ'),
        name: String(project && project.name ? project.name : 'Gantt Schedule'),
        start: String(scheduled && scheduled.projectStart ? scheduled.projectStart : ''),
        finish: String(scheduled && scheduled.projectFinish ? scheduled.projectFinish : ''),
        totalWorkingDays: Number(scheduled && scheduled.totalWorkingDays) || 0,
        overallPercent: Math.round(Number(scheduled && scheduled.overallPercent) || 0),
      },
      stats: {
        totalNodes: totalNodeCount,
        connectedNodes: nodes.length,
        isolatedNodes: isolatedNodes.length,
        edges: routedEdges.length,
        criticalCount: critNodeCount,
        milestoneCount: msCount,
      },
    };
  }

  function renderNodeCard(n, opts, model) {
    const isCrit = n.isCritical;
    const isDone = n.isCompleted;
    const targetMode = Boolean(model && model.hasExplicitTarget);
    const inTargetChain = targetMode && (n.isDriving || n.isTarget);
    const isDrive = inTargetChain || (!isCrit && !isDone && n.isDriving);
    const isMs = n.isMilestone;
    const targetDimCls = (targetMode && opts.scope !== 'driving' && !inTargetChain) ? ' pp-fc-target-dim' : '';

    let fill = '#ffffff';
    let stroke = '#cbd5e1';
    let strokeW = '1.3';
    let hdrFill = '#f8fafc';
    let accent = '#4f46e5';

    if (isDone) {
      fill = '#ecfdf5';
      stroke = '#10b981';
      hdrFill = '#d1fae5';
      accent = '#059669';
    } else if (isCrit) {
      fill = '#fff1f2';
      stroke = '#e11d48';
      strokeW = '2';
      hdrFill = '#ffe4e6';
      accent = '#e11d48';
    } else if (isDrive) {
      fill = '#fffbeb';
      stroke = '#f59e0b';
      strokeW = '1.8';
      hdrFill = '#fef3c7';
      accent = '#d97706';
    } else if (isMs) {
      fill = '#fffbeb';
      stroke = '#d97706';
      strokeW = '1.6';
      hdrFill = '#fef3c7';
      accent = '#b45309';
    }

    if (opts.colorByDept && n.deptColor && !isDone && !isCrit) {
      hdrFill = hexToRgba(n.deptColor, 0.16);
      accent = n.deptColor;
      if (!isDrive) stroke = n.deptColor;
    }

    const headerBandH = 17;
    const lines = wrapLines(n.name, 26, 2);
    const tip = `#${n.rowNum} ${n.wbs} ${n.name} | ${n.durationDays}d | ${n.start} -> ${n.finish} | ${n.percentComplete}% | Float: ${n.totalFloat}d`;
    const metaRight = isCrit
      ? 'CRIT'
      : (isDone ? 'DONE' : (n.totalFloat > 0 ? `+${n.totalFloat}d` : '0d'));
    const metaFill = isCrit ? '#ffe4e6' : (isDone ? '#d1fae5' : '#f1f5f9');
    const metaTxt = isCrit ? '#be123c' : (isDone ? '#047857' : '#475569');
    const progW = Math.max(0, Math.round((n.w - 2) * (n.percentComplete / 100)));

    // Header row inside card
    const msDiamond = isMs
      ? `<polygon points="${n.x + 11},${n.y + 4.5} ${n.x + 15},${n.y + 8.5} ${n.x + 11},${n.y + 12.5} ${n.x + 7},${n.y + 8.5}" fill="#d97706" stroke="#78350f" stroke-width="0.9"/>`
      : '';
    const leftIdX = isMs ? n.x + 19 : n.x + 7;
    const targetBadge = n.isTarget
      ? `<rect x="${n.x + n.w - 80}" y="${n.y + 3}" width="40" height="11" rx="3.5" fill="#0d9488"/><text x="${n.x + n.w - 60}" y="${n.y + 11}" font-size="7.8" font-weight="800" fill="#ffffff" text-anchor="middle">TARGET</text>`
      : '';
    const deptBadge = opts.colorByDept && n.deptCode
      ? `<text x="${n.x + n.w - (n.isTarget ? 84 : 42)}" y="${n.y + 11.5}" font-size="8.5" font-weight="800" fill="${escXml(accent)}" text-anchor="end">${escXml(n.deptCode)}</text>`
      : '';

    const titleY0 = n.y + (lines.length === 1 ? (opts.showDates ? 33 : 35) : (opts.showDates ? 28.5 : 30));
    const titleSvg = lines.map((ln, idx) =>
      `<text x="${n.x + 8}" y="${(titleY0 + idx * 12).toFixed(1)}" font-size="10.5" font-weight="700" fill="#0f172a">${escXml(ln)}</text>`
    ).join('');

    const footerSvg = opts.showDates
      ? `<text x="${n.x + 8}" y="${n.y + n.h - 7.5}" font-size="9" font-weight="600" fill="#475569">${escXml(isMs ? shortIso(n.start) : `${shortIso(n.start)} → ${shortIso(n.finish)}`)}</text>` +
        `<text x="${n.x + n.w - 8}" y="${n.y + n.h - 7.5}" font-size="9" font-weight="700" fill="${escXml(accent)}" text-anchor="end">${isMs && n.durationDays === 0 ? 'Milestone' : `${n.durationDays}d`} · ${n.percentComplete}%</text>`
      : '';

    const rx = isMs ? 11 : 7;
    const dashAttr = (!isCrit && !isDone && n.isDriving) ? ' stroke-dasharray="5 2"' : '';
    const targetRing = inTargetChain
      ? `<rect class="pp-fc-target-ring" x="${n.x - 3}" y="${n.y - 3}" width="${n.w + 6}" height="${n.h + 6}" rx="${rx + 2}" fill="none" stroke="${n.isTarget ? '#0d9488' : '#f59e0b'}" stroke-width="2.4"${n.isTarget ? '' : ' stroke-dasharray="6 2"'}/>`
      : '';

    return `<g class="pp-fc-node${targetDimCls}" data-fc-node="1" data-task-id="${escXml(n.id)}">
      <title>${escXml(tip)}</title>
      ${targetRing}
      <rect class="pp-fc-card-bg" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${dashAttr}/>
      <path d="M ${n.x + rx} ${n.y} L ${n.x + n.w - rx} ${n.y} Q ${n.x + n.w} ${n.y} ${n.x + n.w} ${n.y + rx} L ${n.x + n.w} ${n.y + headerBandH} L ${n.x} ${n.y + headerBandH} L ${n.x} ${n.y + rx} Q ${n.x} ${n.y} ${n.x + rx} ${n.y} Z" fill="${hdrFill}"/>
      <line x1="${n.x}" y1="${n.y + headerBandH}" x2="${n.x + n.w}" y2="${n.y + headerBandH}" stroke="${stroke}" stroke-width="0.7" opacity="0.6"/>
      ${msDiamond}
      <text x="${leftIdX}" y="${n.y + 11.8}" font-size="9.5" font-weight="800" fill="#334155">#${n.rowNum}${n.wbs ? ` · ${escXml(n.wbs)}` : ''}</text>
      ${deptBadge}
      ${targetBadge}
      <rect x="${n.x + n.w - 37}" y="${n.y + 3}" width="32" height="11" rx="3.5" fill="${metaFill}"/>
      <text x="${n.x + n.w - 21}" y="${n.y + 11}" font-size="8.2" font-weight="800" fill="${metaTxt}" text-anchor="middle">${escXml(metaRight)}</text>
      ${titleSvg}
      ${footerSvg}
      ${progW > 0 ? `<rect x="${n.x + 1}" y="${n.y + n.h - 3}" width="${progW}" height="2.4" rx="1.2" fill="${isCrit ? '#e11d48' : (isDone ? '#059669' : '#10b981')}"/>` : ''}
    </g>`;
  }

  function buildFlowchartSvg(model) {
    if (!model) return '';
    const W = model.width;
    const H = model.height;
    const p = model.project;
    const s = model.stats;
    const opts = model.opts;

    const scopeNames = {
      all: 'All Tasks',
      connected: 'Connected Only',
      critical: 'Critical Path',
      driving: model.drivingTargetLabel ? `Driving → ${model.drivingTargetLabel}` : 'Driving Path',
    };

    const parts = [];
    parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="pp-fc-svg" data-fc-width="${W}" data-fc-height="${H}">`);
    parts.push(`<style>
      .pp-fc-svg text { font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; }
      .pp-fc-node { cursor: pointer; transition: opacity 120ms ease; }
      .pp-fc-node:hover .pp-fc-card-bg { stroke-width: 2.3; filter: drop-shadow(0 3px 6px rgba(15,23,42,.18)); }
      .pp-fc-edge { transition: opacity 120ms ease; }
      .pp-fc-svg .pp-fc-target-dim { opacity: 0.28; }
      .pp-fc-svg .is-dim { opacity: 0.16; }
      .pp-fc-svg .is-focus { opacity: 1 !important; }
      .pp-fc-svg .pp-fc-node.is-focus .pp-fc-card-bg { stroke: #0d9488 !important; stroke-width: 2.8 !important; filter: drop-shadow(0 4px 10px rgba(13,148,136,.32)); }
      .pp-fc-svg .pp-fc-edge.is-focus path { stroke-width: 2.5 !important; }
    </style>`);
    parts.push(`<defs>
      <marker id="ppFcArr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#64748b"/>
      </marker>
      <marker id="ppFcArrCrit" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#e11d48"/>
      </marker>
      <marker id="ppFcArrDrive" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#d97706"/>
      </marker>
    </defs>`);

    // Background canvas
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#f8fafc"/>`);

    // Top Header Banner (54px) + Legend Strip (30px)
    parts.push(`<rect x="0" y="0" width="${W}" height="54" fill="#0f172a"/>`);
    parts.push(`<rect x="0" y="51" width="${W}" height="3" fill="#0d9488"/>`);
    parts.push(`<text x="20" y="24" font-size="16" font-weight="800" fill="#ffffff">${escXml(`[${p.code}] ${p.name} — Dependency Flowchart`)}</text>`);
    const targetSubtitle = model.hasExplicitTarget && model.drivingTargetLabel && opts.scope !== 'driving'
      ? ` · Target: ${model.drivingTargetLabel}`
      : '';
    const metaSubtitle = `${scopeNames[opts.scope] || 'All Tasks'}${targetSubtitle} · ${opts.layoutDir} · ${s.totalNodes} nodes · ${s.edges} links · ${s.criticalCount} critical · ${p.start} → ${p.finish} (${p.totalWorkingDays}d · ${p.overallPercent}%)`;
    parts.push(`<text x="20" y="42" font-size="11" font-weight="600" fill="#cbd5e1">${escXml(metaSubtitle)}</text>`);

    // Legend strip
    parts.push(`<rect x="0" y="54" width="${W}" height="30" fill="#f1f5f9"/>`);
    parts.push(`<line x1="0" y1="84" x2="${W}" y2="84" stroke="#cbd5e1" stroke-width="1"/>`);
    const legendItems = [
      { kind: 'box', fill: '#ffffff', stroke: '#cbd5e1', label: 'Task' },
      { kind: 'box', fill: '#fff1f2', stroke: '#e11d48', label: 'Critical Path' },
      { kind: 'box', fill: '#fffbeb', stroke: '#f59e0b', dash: true, label: 'Driving Path' },
      { kind: 'box', fill: '#ecfdf5', stroke: '#10b981', label: 'Completed' },
      { kind: 'diamond', fill: '#d97706', stroke: '#78350f', label: 'Milestone' },
      { kind: 'line', stroke: '#e11d48', label: 'Critical Link' },
      { kind: 'line', stroke: '#64748b', label: 'Dependency / +Lag' },
    ];
    let lx = 20;
    const ly = 69;
    legendItems.forEach(it => {
      if (it.kind === 'box') {
        parts.push(`<rect x="${lx}" y="${ly - 6}" width="16" height="12" rx="3" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.5"${it.dash ? ' stroke-dasharray="3 2"' : ''}/>`);
        parts.push(`<text x="${lx + 21}" y="${ly + 3.5}" font-size="10.5" font-weight="700" fill="#334155">${escXml(it.label)}</text>`);
        lx += 21 + it.label.length * 6.2 + 16;
      } else if (it.kind === 'diamond') {
        parts.push(`<polygon points="${lx + 7},${ly - 6} ${lx + 13},${ly} ${lx + 7},${ly + 6} ${lx + 1},${ly}" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.2"/>`);
        parts.push(`<text x="${lx + 19}" y="${ly + 3.5}" font-size="10.5" font-weight="700" fill="#334155">${escXml(it.label)}</text>`);
        lx += 19 + it.label.length * 6.2 + 16;
      } else {
        parts.push(`<line x1="${lx}" y1="${ly}" x2="${lx + 18}" y2="${ly}" stroke="${it.stroke}" stroke-width="2"/>`);
        parts.push(`<text x="${lx + 23}" y="${ly + 3.5}" font-size="10.5" font-weight="700" fill="#334155">${escXml(it.label)}</text>`);
        lx += 23 + it.label.length * 6.2 + 16;
      }
    });

    if (s.totalNodes === 0) {
      parts.push(`<rect x="160" y="140" width="${W - 320}" height="120" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="6 4"/>`);
      parts.push(`<text x="${W / 2}" y="192" font-size="14" font-weight="800" fill="#334155" text-anchor="middle">No tasks match the current Flowchart filter</text>`);
      parts.push(`<text x="${W / 2}" y="216" font-size="11.5" fill="#64748b" text-anchor="middle">Try switching Scope to "All Tasks" or clearing Department / Hide Done filters.</text>`);
      parts.push(`</svg>`);
      return parts.join('\n');
    }

    // Phase swimlane backgrounds
    model.phases.forEach(ph => {
      const bg = ph.alt ? '#f1f5f9' : '#ffffff';
      const titleLines = wrapLines(ph.wbs ? `${ph.wbs} · ${ph.name}` : ph.name, 20, 2);
      parts.push(`<g class="pp-fc-phase">`);
      parts.push(`<rect x="${ph.x}" y="${ph.y}" width="${ph.w}" height="${ph.h}" rx="10" fill="${bg}" stroke="#cbd5e1" stroke-width="1.2"/>`);
      if (opts.layoutDir === 'LR') {
        parts.push(`<rect x="${ph.x}" y="${ph.y}" width="${ph.headerW}" height="${ph.h}" rx="10" fill="#e2e8f0" opacity="0.72"/>`);
        parts.push(`<line x1="${ph.x + ph.headerW}" y1="${ph.y}" x2="${ph.x + ph.headerW}" y2="${ph.y + ph.h}" stroke="#cbd5e1" stroke-width="1"/>`);
        const midY = ph.y + ph.h / 2 - (titleLines.length > 1 ? 8 : 2);
        titleLines.forEach((ln, idx) => {
          parts.push(`<text x="${ph.x + 12}" y="${(midY + idx * 14).toFixed(1)}" font-size="11.5" font-weight="800" fill="#0f172a">${escXml(ln)}</text>`);
        });
        parts.push(`<text x="${ph.x + 12}" y="${(midY + titleLines.length * 14 + 4).toFixed(1)}" font-size="10" font-weight="700" fill="#475569">${ph.nodes.length} items · ${ph.pct}%</text>`);
      } else {
        parts.push(`<rect x="${ph.x}" y="${ph.y}" width="${ph.w}" height="${ph.headerH}" rx="10" fill="#e2e8f0" opacity="0.8"/>`);
        parts.push(`<line x1="${ph.x}" y1="${ph.y + ph.headerH}" x2="${ph.x + ph.w}" y2="${ph.y + ph.headerH}" stroke="#cbd5e1" stroke-width="1"/>`);
        parts.push(`<text x="${ph.x + 12}" y="${ph.y + 21}" font-size="11.5" font-weight="800" fill="#0f172a">${escXml(ph.wbs ? `${ph.wbs} · ${ph.name}` : ph.name)} (${ph.pct}%)</text>`);
      }
      parts.push(`</g>`);
    });

    // Isolated tasks footer box
    if (model.isoBox) {
      const ib = model.isoBox;
      parts.push(`<g class="pp-fc-iso-box">`);
      parts.push(`<rect x="${ib.x}" y="${ib.y}" width="${ib.w}" height="${ib.h}" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="6 4"/>`);
      parts.push(`<text x="${ib.x + 16}" y="${ib.y + 23}" font-size="11.5" font-weight="800" fill="#475569">Independent Tasks (${ib.count}) — no predecessor or successor links</text>`);
      parts.push(`</g>`);
    }

    // Dependency Edges (behind node cards!)
    parts.push(`<g class="pp-fc-edges">`);
    model.edges.forEach(e => {
      const targetMode = Boolean(model.hasExplicitTarget);
      const isCrit = e.isCriticalEdge;
      const isTargetEdge = targetMode && e.isDrivingEdge;
      const isDrive = isTargetEdge || (!isCrit && e.isDrivingEdge);
      const targetDimCls = (targetMode && opts.scope !== 'driving' && !e.isDrivingEdge) ? ' pp-fc-target-dim' : '';
      const stroke = isTargetEdge ? '#d97706' : (isCrit ? '#e11d48' : (isDrive ? '#d97706' : '#64748b'));
      const sw = isTargetEdge ? '2.3' : (isCrit ? '1.8' : (isDrive ? '1.8' : '1.35'));
      const marker = isTargetEdge ? 'ppFcArrDrive' : (isCrit ? 'ppFcArrCrit' : (isDrive ? 'ppFcArrDrive' : 'ppFcArr'));
      const dash = e.isBackEdge ? ' stroke-dasharray="4 3"' : (isDrive ? ' stroke-dasharray="6 3"' : '');
      parts.push(`<g class="pp-fc-edge${targetDimCls}" data-fc-from="${escXml(e.from)}" data-fc-to="${escXml(e.to)}">`);
      parts.push(`<path d="${e.pathD}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash} marker-end="url(#${marker})" opacity="0.88"/>`);
      if (opts.showEdgeLabels && e.lagLabel) {
        const pillW = Math.max(24, e.lagLabel.length * 6.2 + 8);
        parts.push(`<rect x="${(e.lblX - pillW / 2).toFixed(1)}" y="${(e.lblY - 7.5).toFixed(1)}" width="${pillW.toFixed(1)}" height="15" rx="4" fill="#ffffff" stroke="${stroke}" stroke-width="0.9"/>`);
        parts.push(`<text x="${e.lblX.toFixed(1)}" y="${(e.lblY + 3).toFixed(1)}" font-size="8.8" font-weight="800" fill="${stroke}" text-anchor="middle">${escXml(e.lagLabel)}</text>`);
      }
      parts.push(`</g>`);
    });
    parts.push(`</g>`);

    // Task & Milestone Cards
    parts.push(`<g class="pp-fc-nodes">`);
    model.nodes.forEach(n => parts.push(renderNodeCard(n, opts, model)));
    model.isolatedNodes.forEach(n => parts.push(renderNodeCard(n, opts, model)));
    parts.push(`</g>`);

    parts.push(`</svg>`);
    return parts.join('\n');
  }

  function buildFlowchartPrintHtml(model, svgStr) {
    const p = (model && model.project) || { code: 'PRJ', name: 'Gantt Flowchart' };
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Flowchart - ${escXml(p.code)}</title>
      <style>
        @page{size:landscape;margin:10mm}
        *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:12px;background:#e2e8f0;color:#0f172a}
        .bar{display:flex;justify-content:space-between;align-items:center;padding:8px 14px;margin:0 auto 12px;max-width:1280px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;font-size:12px}
        .btn{padding:6px 12px;border:0;border-radius:6px;background:#0d9488;color:#fff;font-weight:700;cursor:pointer}
        .sheet{background:#fff;padding:6px;box-shadow:0 4px 16px rgba(15,23,42,.12);max-width:100%;overflow:auto}
        .sheet svg{display:block;max-width:100%;height:auto}
        @media print{.bar{display:none!important}body{padding:0;background:#fff}.sheet{box-shadow:none;padding:0;overflow:visible}}
      </style></head><body>
      <div class="bar">
        <strong>[${escXml(p.code)}] ${escXml(p.name)} &mdash; Dependency Flowchart</strong>
        <button type="button" class="btn" onclick="window.print()">Print / Save PDF</button>
      </div>
      <div class="sheet">${svgStr}</div>
      </body></html>`;
  }

  G.flowchart = {
    buildFlowchartModel,
    buildFlowchartSvg,
    buildFlowchartPrintHtml,
  };
})();

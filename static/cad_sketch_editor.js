/**
 * MiaCAD Fusion-Style 2D Sketch Editor (v2.8 — Experiencia completa estilo Autodesk Fusion 360)
 *
 * - Creación en 2 CLICS (Click 1 = inicio/centro, Click 2 = tamaño) + input instantáneo de medidas (mm) al dar el 2° clic
 * - El sólido 3D PERMANECE VISIBLE debajo del plano del boceto + herramienta Proyectar Aristas (P) en morado Fusion
 * - Fit Point Spline (curva suave por puntos de ajuste) + Arco 3 Puntos + Ranura + Polígono
 * - Cota 1-Clic (D) al tocar cualquier arista/círculo + Empalme 2D (Fillet) + Recortar (T) + Desfase (O) + Simetría sobre línea (M)
 * - Motor completo de 9 restricciones Fusion 360 + auto-unión punto-punto y punto-sobre-línea
 * - Deshacer (Ctrl+Z) y Rehacer (Ctrl+Y / Ctrl+Shift+Z) + atajos oficiales + iconos vectoriales SVG
 */

import { cadIcon } from "./cad_icons.js?v=17";
import {
  addArc,
  addCircle,
  addConstrainedRect,
  addConstraint,
  addLine,
  addPoint,
  addRegularPolygon,
  addSlot,
  addSpline,
  cloneGraph,
  compileGraphToEntities,
  createEmptySketchGraph,
  deleteArc,
  deleteCircle,
  deleteLine,
  deleteSlot,
  deleteSpline,
  ensureGraphArrays,
  entitiesToSketchGraph,
  extractClosedProfiles,
  filletTwoLines,
  filletVertex,
  findSketchSnap,
  getCircle,
  getLine,
  getPt,
  mirrorGeometry,
  offsetGeometry,
  sampleArcPoints,
  sampleSplinePoints,
  solveSketchGraph,
  trimLineAtCursor,
} from "./cad_sketch_solver.js?v=17";

const CONSTRAINT_META = {
  coincident: { ico: "✕", es: "Coincidente", en: "Coincident" },
  point_on_line: { ico: "✕", es: "Sobre Línea", en: "On Line" },
  point_on_circle: { ico: "✕", es: "Sobre Círculo", en: "On Circle" },
  horizontal: { ico: "—", es: "Horizontal", en: "Horizontal" },
  vertical: { ico: "|", es: "Vertical", en: "Vertical" },
  perpendicular: { ico: "⊥", es: "Perpendicular", en: "Perpendicular" },
  parallel: { ico: "∥", es: "Paralela", en: "Parallel" },
  equal: { ico: "=", es: "Igual", en: "Equal" },
  midpoint: { ico: "△", es: "Punto Medio", en: "Midpoint" },
  concentric: { ico: "◎", es: "Concéntrico", en: "Concentric" },
  tangent: { ico: "⏀", es: "Tangente", en: "Tangent" },
  fix: { ico: "🔒", es: "Fijo", en: "Fixed" },
  length: { ico: "📏", es: "Longitud", en: "Length" },
  distance: { ico: "↔", es: "Distancia", en: "Distance" },
  diameter: { ico: "Ø", es: "Diámetro", en: "Diameter" },
  angle: { ico: "∠", es: "Ángulo", en: "Angle" },
};

export function createFusionSketchEditor({ getLang, onFinish, onCancel }) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);

  const sk = {
    feature: null,
    plane: "XY",
    backdrop3D: null, // { bodies: [{ id, name, color, isOnFace, polys, circles, edges }] }
    graph: createEmptySketchGraph(),
    profiles: [],
    undoStack: [],
    redoStack: [],

    // Herramientas:
    // select | line | rect | circle | arc | spline | slot | polygon | dim | project |
    // trim | fillet | offset | mirror |
    // c_hv | c_coincident | c_perp | c_parallel | c_equal | c_midpoint | c_concentric | c_tangent | c_fix
    tool: "select",
    sel: null,
    pickFirst: null,

    // Paleta de Boceto Fusion 360
    constructionMode: false,
    autoConstraints: true,
    snapToGrid: true,
    snapMm: 2.5,
    showConstraints: true,
    showDimensions: true,
    showProfiles: true,
    show3DBackdrop: true,
    filletRadius: 5,
    offsetMm: 3,
    polySides: 6,

    // Cámara 2D
    zoom: 4.5,
    panX: 0,
    panY: 0,

    // Estado de dibujo 2-CLICS y cadenas
    lineAnchorId: null,
    lineAnchorPt: null,
    placeStartSnap: null,   // Click 1 para Rect, Circle, Slot, Polygon!
    placeDownScreen: null,  // Para soportar tanto 2-clics como arrastre táctil
    arcStepPts: [],
    splineDraftIds: [],
    hoverSnap: null,
    hoverHit: null,
    hoverProjTarget: null,  // { kind: "edge"|"circle", bodyIdx, itemIdx, data }
    dragging: null,
    inlinePopup: null,      // { title, fields: [{ key, label, value, unit, min, max, step }], onApply(vals) }
  };

  let container = null;
  let canvas = null;
  let ctx = null;
  let keyHandler = null;
  let dimHitBoxes = [];
  let constraintHitBoxes = [];

  function pushUndo() {
    sk.undoStack.push(cloneGraph(sk.graph));
    if (sk.undoStack.length > 50) sk.undoStack.shift();
    sk.redoStack.length = 0;
  }

  function doUndo() {
    if (sk.lineAnchorPt || sk.placeStartSnap || sk.splineDraftIds.length) {
      sk.lineAnchorId = null;
      sk.lineAnchorPt = null;
      sk.placeStartSnap = null;
      sk.splineDraftIds = [];
      sk.arcStepPts = [];
      updateStatusBar();
      drawCanvas();
      return;
    }
    if (!sk.undoStack.length) return;
    sk.redoStack.push(cloneGraph(sk.graph));
    sk.graph = sk.undoStack.pop();
    sk.sel = null;
    sk.pickFirst = null;
    closeInlinePopup();
    recompute();
    renderSidePanel();
    drawCanvas();
  }

  function doRedo() {
    if (!sk.redoStack.length) return;
    sk.undoStack.push(cloneGraph(sk.graph));
    sk.graph = sk.redoStack.pop();
    sk.sel = null;
    sk.pickFirst = null;
    closeInlinePopup();
    recompute();
    renderSidePanel();
    drawCanvas();
  }

  function recompute(pinnedIds = []) {
    ensureGraphArrays(sk.graph);
    solveSketchGraph(sk.graph, pinnedIds, 55);
    sk.profiles = extractClosedProfiles(sk.graph);
  }

  function screenToMm(px, py) {
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return { u: (px - cx) / sk.zoom, v: (cy - py) / sk.zoom };
  }

  function mmToScreen(u, v) {
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return { x: cx + u * sk.zoom, y: cy - v * sk.zoom };
  }

  function fitView() {
    if (!canvas) return;
    sk.panX = 0;
    sk.panY = 0;
    let maxR = 44;
    for (const p of sk.graph.points) {
      maxR = Math.max(maxR, Math.abs(p.x) + 14, Math.abs(p.y) + 14);
    }
    for (const c of sk.graph.circles) {
      const pc = getPt(sk.graph, c.center);
      if (pc) maxR = Math.max(maxR, Math.abs(pc.x) + c.r + 14, Math.abs(pc.y) + c.r + 14);
    }
    if (sk.backdrop3D?.bodies) {
      for (const b of sk.backdrop3D.bodies) {
        for (const poly of b.polys || []) {
          for (const pt of poly) maxR = Math.max(maxR, Math.abs(pt[0]) + 14, Math.abs(pt[1]) + 14);
        }
        for (const c of b.circles || []) {
          maxR = Math.max(maxR, Math.abs(c.cx) + c.r + 14, Math.abs(c.cy) + c.r + 14);
        }
      }
    }
    const minSide = Math.min(canvas.width || 680, canvas.height || 480);
    sk.zoom = Math.max(1.5, Math.min(8.5, (minSide * 0.42) / maxR));
    drawCanvas();
  }

  // =========================================================================
  // SNAP INTELIGENTE + DETECCIÓN DE ARISTAS DEL SÓLIDO 3D PARA PROJECT (P)
  // =========================================================================
  function hitTest3DProjection(rawU, rawV) {
    if (!sk.show3DBackdrop || !sk.backdrop3D?.bodies?.length) return null;
    const tol = Math.max(1.4, 10 / Math.max(1, sk.zoom));
    let best = null;
    let bestD = tol;
    sk.backdrop3D.bodies.forEach((b, bIdx) => {
      (b.circles || []).forEach((c, cIdx) => {
        const d = Math.abs(Math.hypot(rawU - c.cx, rawV - c.cy) - c.r);
        if (d < bestD) {
          bestD = d;
          best = { kind: "circle", bodyIdx: bIdx, itemIdx: cIdx, data: c, bodyName: b.name };
        }
      });
      (b.edges || []).forEach((e, eIdx) => {
        const [ax, ay, bx, by] = e;
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy + 1e-9;
        const t = Math.max(0, Math.min(1, ((rawU - ax) * vx + (rawV - ay) * vy) / l2));
        const d = Math.hypot(rawU - (ax + vx * t), rawV - (ay + vy * t));
        if (d < bestD) {
          bestD = d;
          best = { kind: "edge", bodyIdx: bIdx, itemIdx: eIdx, data: e, bodyName: b.name };
        }
      });
    });
    return best;
  }

  function projectSingleTarget(target) {
    if (!target) return false;
    pushUndo();
    if (target.kind === "circle") {
      const c = target.data;
      const pc = addPoint(sk.graph, c.cx, c.cy, true);
      pc.projected = true;
      const cir = addCircle(sk.graph, pc.id, c.r, false, "auto");
      cir.projected = true;
      addConstraint(sk.graph, { type: "diameter", circle: cir.id, value: Math.round(c.r * 20) / 10 });
    } else if (target.kind === "edge") {
      const [ax, ay, bx, by] = target.data;
      const p1 = addPoint(sk.graph, ax, ay, true);
      const p2 = addPoint(sk.graph, bx, by, true);
      p1.projected = true;
      p2.projected = true;
      const l = addLine(sk.graph, p1.id, p2.id, false);
      if (l) l.projected = true;
    }
    recompute();
    renderSidePanel();
    drawCanvas();
    return true;
  }

  function projectAllFaceBodyEdges() {
    if (!sk.backdrop3D?.bodies?.length) return false;
    const targets = sk.backdrop3D.bodies.filter((b) => b.isOnFace);
    const list = targets.length ? targets : [sk.backdrop3D.bodies[0]];
    pushUndo();
    for (const b of list) {
      for (const c of b.circles || []) {
        const pc = addPoint(sk.graph, c.cx, c.cy, true);
        pc.projected = true;
        const cir = addCircle(sk.graph, pc.id, c.r, false, "auto");
        cir.projected = true;
      }
      for (const e of b.edges || []) {
        const [ax, ay, bx, by] = e;
        if (Math.hypot(bx - ax, by - ay) < 0.3) continue;
        // Reutilizar puntos existentes muy cercanos para cerrar perfiles proyectados!
        const findOrMake = (x, y) => {
          const ex = sk.graph.points.find((p) => Math.hypot(p.x - x, p.y - y) < 0.25);
          if (ex) return ex;
          const np = addPoint(sk.graph, x, y, true);
          np.projected = true;
          return np;
        };
        const p1 = findOrMake(ax, ay);
        const p2 = findOrMake(bx, by);
        const l = addLine(sk.graph, p1.id, p2.id, false);
        if (l) l.projected = true;
      }
    }
    recompute();
    renderSidePanel();
    drawCanvas();
    return true;
  }

  function hitTestGeometry(rawU, rawV, prefer = "any") {
    const tol = Math.max(1.2, 10 / Math.max(1, sk.zoom));
    if (prefer !== "line" && prefer !== "circle") {
      let bestP = null, bestD = tol * 1.05;
      for (const p of sk.graph.points) {
        const d = Math.hypot(p.x - rawU, p.y - rawV);
        if (d < bestD) { bestD = d; bestP = p; }
      }
      if (bestP) return { kind: "point", id: bestP.id, dist: bestD };
    }
    if (prefer !== "point" && prefer !== "circle") {
      let bestL = null, bestD = tol;
      for (const l of sk.graph.lines) {
        const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
        if (!a || !b) continue;
        const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy + 1e-9;
        const t = Math.max(0, Math.min(1, ((rawU - a.x) * vx + (rawV - a.y) * vy) / l2));
        const d = Math.hypot(rawU - (a.x + vx * t), rawV - (a.y + vy * t));
        if (d < bestD) { bestD = d; bestL = l; }
      }
      if (bestL) return { kind: "line", id: bestL.id, dist: bestD };
    }
    if (prefer !== "point" && prefer !== "line") {
      let bestC = null, bestD = tol;
      for (const c of sk.graph.circles) {
        const pc = getPt(sk.graph, c.center);
        if (!pc) continue;
        const d = Math.abs(Math.hypot(rawU - pc.x, rawV - pc.y) - c.r);
        if (d < bestD) { bestD = d; bestC = c; }
      }
      if (bestC) return { kind: "circle", id: bestC.id, dist: bestD };
    }
    if (prefer === "any") {
      for (const sp of sk.graph.splines || []) {
        const pts = sampleSplinePoints(sk.graph, sp, 8);
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy + 1e-9;
          const t = Math.max(0, Math.min(1, ((rawU - ax) * vx + (rawV - ay) * vy) / l2));
          if (Math.hypot(rawU - (ax + vx * t), rawV - (ay + vy * t)) < tol) {
            return { kind: "spline", id: sp.id };
          }
        }
      }
      for (const arc of sk.graph.arcs) {
        const pts = sampleArcPoints(sk.graph, arc, 12);
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy + 1e-9;
          const t = Math.max(0, Math.min(1, ((rawU - ax) * vx + (rawV - ay) * vy) / l2));
          if (Math.hypot(rawU - (ax + vx * t), rawV - (ay + vy * t)) < tol) {
            return { kind: "arc", id: arc.id };
          }
        }
      }
      for (const s of sk.graph.slots) {
        const a = getPt(sk.graph, s.p1), b = getPt(sk.graph, s.p2);
        if (!a || !b) continue;
        const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy + 1e-9;
        const t = Math.max(0, Math.min(1, ((rawU - a.x) * vx + (rawV - a.y) * vy) / l2));
        const dCenter = Math.hypot(rawU - (a.x + vx * t), rawV - (a.y + vy * t));
        if (Math.abs(dCenter - s.r) < tol || dCenter < tol) return { kind: "slot", id: s.id };
      }
    }
    return null;
  }

  function hitTestBoxList(list, px, py) {
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1) return b;
    }
    return null;
  }

  // =========================================================================
  // POPOVER INLINE DE MEDIDAS (ESTILO FUSION 360: 1 O 2 CAMPOS CON TAB + ENTER)
  // =========================================================================
  function openInlinePopup(cfg) {
    sk.inlinePopup = cfg;
    renderInlinePopup();
  }

  function closeInlinePopup() {
    sk.inlinePopup = null;
    renderInlinePopup();
  }

  function renderInlinePopup() {
    if (!container) return;
    const pop = container.querySelector("#sk-dim-popup");
    if (!pop) return;
    if (!sk.inlinePopup) {
      pop.classList.add("hidden");
      return;
    }
    const { title, fields, onApply } = sk.inlinePopup;
    pop.classList.remove("hidden");
    pop.innerHTML = `
      <span class="sk-dim-pop-lbl">${title}</span>
      ${fields
        .map(
          (f, i) => `<label class="sk-dim-pop-f">
            <span>${f.label}</span>
            <input type="number" id="sk-pop-f-${i}" data-pop-key="${f.key}"
              step="${f.step ?? 0.5}" min="${f.min ?? -200}" max="${f.max ?? 400}"
              value="${Math.round((Number(f.value) || 0) * 100) / 100}" />
            <small>${f.unit || "mm"}</small>
          </label>`
        )
        .join("")}
      <button type="button" id="sk-dim-pop-ok">✓</button>
      <button type="button" id="sk-dim-pop-x">✕</button>
    `;
    const inputs = Array.from(pop.querySelectorAll("input"));
    const apply = () => {
      const vals = {};
      inputs.forEach((inp) => { vals[inp.dataset.popKey] = Number(inp.value); });
      if (onApply) onApply(vals);
      closeInlinePopup();
    };
    pop.querySelector("#sk-dim-pop-ok").addEventListener("click", apply);
    pop.querySelector("#sk-dim-pop-x").addEventListener("click", closeInlinePopup);
    inputs.forEach((inp, idx) => {
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); apply(); }
        else if (e.key === "Escape") { e.preventDefault(); closeInlinePopup(); }
        else if (e.key === "Tab" && inputs.length > 1) {
          e.preventDefault();
          const next = inputs[(idx + 1) % inputs.length];
          next.focus(); next.select();
        }
      });
    });
    if (inputs[0]) setTimeout(() => { inputs[0].focus(); inputs[0].select(); }, 10);
  }

  // =========================================================================
  // DIBUJO DEL LIENZO CAD 2D CON SÓLIDO 3D VISIBLE DE FONDO + PROYECCIONES
  // =========================================================================
  function drawPill(x, y, text, strokeCol = "#1d4ed8", fillCol = "rgba(255,255,255,0.95)", hitMeta = null) {
    ctx.save();
    ctx.font = "bold 11px ui-monospace, Consolas, sans-serif";
    const tw = ctx.measureText(text).width;
    const w = tw + 12, h = 19;
    const x0 = x - w * 0.5, y0 = y - h * 0.5;
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x0, y0, w, h, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = strokeCol;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
    if (hitMeta) {
      dimHitBoxes.push({ x0, y0, x1: x0 + w, y1: y0 + h, cx: x, cy: y, ...hitMeta });
    }
  }

  function drawConstraintGlyph(x, y, glyph, k, isSel) {
    const s = 17;
    const x0 = x - s * 0.5, y0 = y - s * 0.5;
    ctx.save();
    ctx.fillStyle = isSel ? "#fef3c7" : "rgba(255,255,255,0.95)";
    ctx.strokeStyle = isSel ? "#d97706" : "#2563eb";
    ctx.lineWidth = isSel ? 2 : 1.25;
    ctx.beginPath();
    ctx.roundRect(x0, y0, s, s, 4);
    ctx.fill();
    ctx.stroke();
    ctx.font = "bold 11px sans-serif";
    ctx.fillStyle = isSel ? "#b45309" : "#1d4ed8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, x, y + 0.5);
    ctx.restore();
    constraintHitBoxes.push({ x0, y0, x1: x0 + s, y1: y0 + s, constraintId: k.id });
  }

  function drawCanvas() {
    if (!canvas || !ctx) return;
    dimHitBoxes = [];
    constraintHitBoxes = [];
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#f8fbff";
    ctx.fillRect(0, 0, W, H);

    // 1) Rejilla milimétrica Fusion 360
    const tl = screenToMm(0, 0);
    const br = screenToMm(W, H);
    const stepMinor = sk.zoom >= 3.5 ? 5 : 10;
    const uStart = Math.floor(tl.u / stepMinor) * stepMinor;
    const uEnd = Math.ceil(br.u / stepMinor) * stepMinor;
    const vStart = Math.floor(br.v / stepMinor) * stepMinor;
    const vEnd = Math.ceil(tl.v / stepMinor) * stepMinor;

    for (let u = uStart; u <= uEnd; u += stepMinor) {
      const p = mmToScreen(u, 0);
      ctx.strokeStyle = u % 20 === 0 ? "#dbe7f5" : "#eef4fb";
      ctx.lineWidth = u % 20 === 0 ? 1.15 : 0.8;
      ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, H); ctx.stroke();
    }
    for (let v = vStart; v <= vEnd; v += stepMinor) {
      const p = mmToScreen(0, v);
      ctx.strokeStyle = v % 20 === 0 ? "#dbe7f5" : "#eef4fb";
      ctx.lineWidth = v % 20 === 0 ? 1.15 : 0.8;
      ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, p.y); ctx.stroke();
    }

    // 2) SÓLIDOS 3D DE FONDO (¡El sólido 3D NUNCA desaparece al bocetar encima de una cara!)
    if (sk.show3DBackdrop && sk.backdrop3D?.bodies?.length) {
      for (let bIdx = 0; bIdx < sk.backdrop3D.bodies.length; bIdx++) {
        const b = sk.backdrop3D.bodies[bIdx];
        ctx.save();
        // Relleno sutil del sólido existente debajo del plano
        for (const poly of b.polys || []) {
          if (poly.length < 3) continue;
          ctx.beginPath();
          poly.forEach((pt, idx) => {
            const sp = mmToScreen(pt[0], pt[1]);
            if (idx === 0) ctx.moveTo(sp.x, sp.y); else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.fillStyle = b.isOnFace ? "rgba(100, 116, 139, 0.22)" : "rgba(148, 163, 184, 0.12)";
          ctx.fill();
        }
        // Aristas proyectables del sólido 3D
        (b.edges || []).forEach((e, eIdx) => {
          const isProjHov = sk.tool === "project" && sk.hoverProjTarget?.kind === "edge" && sk.hoverProjTarget.bodyIdx === bIdx && sk.hoverProjTarget.itemIdx === eIdx;
          const s1 = mmToScreen(e[0], e[1]), s2 = mmToScreen(e[2], e[3]);
          ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y);
          ctx.strokeStyle = isProjHov ? "#9333ea" : b.isOnFace ? "#475569" : "#94a3b8";
          ctx.lineWidth = isProjHov ? 3.6 : b.isOnFace ? 1.7 : 1.1;
          ctx.stroke();
        });
        // Contornos circulares proyectables del sólido 3D (ej. cilindros, jefes, barrenos!)
        (b.circles || []).forEach((c, cIdx) => {
          const isProjHov = sk.tool === "project" && sk.hoverProjTarget?.kind === "circle" && sk.hoverProjTarget.bodyIdx === bIdx && sk.hoverProjTarget.itemIdx === cIdx;
          const sc = mmToScreen(c.cx, c.cy);
          ctx.beginPath(); ctx.arc(sc.x, sc.y, c.r * sk.zoom, 0, Math.PI * 2);
          ctx.strokeStyle = isProjHov ? "#9333ea" : b.isOnFace ? "#475569" : "#94a3b8";
          ctx.lineWidth = isProjHov ? 3.6 : b.isOnFace ? 1.7 : 1.1;
          ctx.stroke();
        });
        ctx.restore();
      }
    }

    // 3) Ejes de Origen
    const origin = mmToScreen(0, 0);
    ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(W, origin.y); ctx.stroke();

    const isRev = String(sk.feature?.mode_3d || "").toLowerCase() === "revolve";
    ctx.save();
    ctx.strokeStyle = isRev ? "#2563eb" : "#22c55e";
    ctx.lineWidth = isRev ? 2.4 : 1.2;
    if (isRev) ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, H); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#475569"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(origin.x, origin.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (isRev) drawPill(origin.x + 68, 18, L("Eje Revolución (U=0)", "Revolve Axis (U=0)"), "#2563eb");

    // 4) Perfiles cerrados detectados automáticamente (Azul Translúcido Fusion)
    if (sk.showProfiles) {
      const orderedProfs = [
        ...sk.profiles.filter((p) => p.role !== "hole"),
        ...sk.profiles.filter((p) => p.role === "hole"),
      ];
      for (const prof of orderedProfs) {
        const pts = prof.points || [];
        if (pts.length < 3) continue;
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const sp = mmToScreen(p[0], p[1]);
          if (idx === 0) ctx.moveTo(sp.x, sp.y); else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.fillStyle = prof.role === "hole" ? "rgba(255,255,255,0.9)" : "rgba(59, 130, 246, 0.21)";
        ctx.fill();
        ctx.restore();
      }
    }

    const isHighlighted = (kind, id) =>
      (sk.sel && sk.sel.kind === kind && sk.sel.id === id) ||
      (sk.pickFirst && sk.pickFirst.kind === kind && sk.pickFirst.id === id);

    // 5) Líneas (Proyectadas = Morado Fusion #9333ea, Construcción = Naranja punteado, Normal = Azul Fusion)
    for (const l of sk.graph.lines) {
      const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
      if (!a || !b) continue;
      const sa = mmToScreen(a.x, a.y), sb = mmToScreen(b.x, b.y);
      const sel = isHighlighted("line", l.id);
      const isTrimHover = sk.tool === "trim" && sk.hoverHit?.kind === "line" && sk.hoverHit.id === l.id;
      const isDimHover = sk.tool === "dim" && sk.hoverHit?.kind === "line" && sk.hoverHit.id === l.id;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y);
      if (l.construction) ctx.setLineDash([7, 4]);
      ctx.strokeStyle = isTrimHover ? "#ef4444" : sel ? "#f59e0b" : isDimHover ? "#0ea5e9" : l.projected ? "#9333ea" : l.construction ? "#f97316" : "#1d4ed8";
      ctx.lineWidth = isTrimHover || sel || isDimHover ? 3.4 : l.projected ? 2.6 : 2.2;
      ctx.stroke();
      ctx.restore();
      if (isDimHover) {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        drawPill(0.5 * (sa.x + sb.x), 0.5 * (sa.y + sb.y) - 14, `${len.toFixed(1)} mm`, "#0284c7");
      }
    }

    // 6) Arcos
    for (const arc of sk.graph.arcs) {
      const pts = sampleArcPoints(sk.graph, arc, 16);
      if (pts.length < 2) continue;
      const sel = isHighlighted("arc", arc.id);
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, idx) => { const sp = mmToScreen(p[0], p[1]); if (idx === 0) ctx.moveTo(sp.x, sp.y); else ctx.lineTo(sp.x, sp.y); });
      if (arc.construction) ctx.setLineDash([7, 4]);
      ctx.strokeStyle = sel ? "#f59e0b" : arc.construction ? "#f97316" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.4 : 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 7) Fit Point Splines (Curvas suaves estilo Fusion 360!)
    for (const sp of sk.graph.splines || []) {
      const pts = sampleSplinePoints(sk.graph, sp, 10);
      if (pts.length < 2) continue;
      const sel = isHighlighted("spline", sp.id);
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, idx) => { const sc = mmToScreen(p[0], p[1]); if (idx === 0) ctx.moveTo(sc.x, sc.y); else ctx.lineTo(sc.x, sc.y); });
      if (sp.construction) ctx.setLineDash([7, 4]);
      ctx.strokeStyle = sel ? "#f59e0b" : sp.construction ? "#f97316" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.4 : 2.3;
      ctx.stroke();
      ctx.restore();
    }

    // 8) Círculos
    for (const c of sk.graph.circles) {
      const pc = getPt(sk.graph, c.center);
      if (!pc) continue;
      const sc = mmToScreen(pc.x, pc.y);
      const sel = isHighlighted("circle", c.id);
      const isDimHover = sk.tool === "dim" && sk.hoverHit?.kind === "circle" && sk.hoverHit.id === c.id;
      const prof = sk.profiles.find((p) => p.id === c.id);
      const isHole = prof?.role === "hole";
      ctx.save();
      ctx.beginPath(); ctx.arc(sc.x, sc.y, c.r * sk.zoom, 0, Math.PI * 2);
      if (c.construction) ctx.setLineDash([7, 4]);
      else if (isHole && !c.projected) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : isDimHover ? "#0ea5e9" : c.projected ? "#9333ea" : c.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel || isDimHover ? 3.4 : c.projected ? 2.6 : 2.2;
      ctx.stroke();
      ctx.restore();
      if (isDimHover) drawPill(sc.x, sc.y - c.r * sk.zoom - 14, `Ø ${(c.r * 2).toFixed(1)} mm`, "#0284c7");
    }

    // 9) Ranuras
    for (const s of sk.graph.slots) {
      const a = getPt(sk.graph, s.p1), b = getPt(sk.graph, s.p2);
      if (!a || !b) continue;
      const cx = 0.5 * (a.x + b.x), cy = 0.5 * (a.y + b.y);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const sc = mmToScreen(cx, cy);
      const sel = isHighlighted("slot", s.id);
      const prof = sk.profiles.find((p) => p.id === s.id);
      const isHole = prof?.role === "hole";
      ctx.save();
      ctx.translate(sc.x, sc.y); ctx.rotate(-ang);
      const hl = len * 0.5 * sk.zoom, rad = s.r * sk.zoom;
      ctx.beginPath();
      ctx.arc(-hl, 0, rad, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(hl, 0, rad, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.closePath();
      if (s.construction) ctx.setLineDash([7, 4]); else if (isHole) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : s.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.2 : 2.1;
      ctx.stroke();
      ctx.restore();
    }

    // 10) Puntos / Vértices
    for (const p of sk.graph.points) {
      const sp = mmToScreen(p.x, p.y);
      const sel = isHighlighted("point", p.id);
      const hov = sk.hoverHit?.kind === "point" && sk.hoverHit.id === p.id;
      ctx.save();
      const pr = p.projected ? (sel || hov ? 4.5 : 2.1) : (sel || hov ? 5.2 : 3.6);
      ctx.beginPath(); ctx.arc(sp.x, sp.y, pr, 0, Math.PI * 2);
      ctx.fillStyle = p.projected ? "#a855f7" : p.fixed ? "#16a34a" : sel ? "#f59e0b" : "#ffffff";
      ctx.strokeStyle = p.projected ? "#6b21a8" : p.fixed ? "#14532d" : sel ? "#b45309" : "#1d4ed8";
      ctx.lineWidth = sel || hov ? 2.4 : p.projected ? 1.2 : 1.7;
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // 11) Glifos de Restricciones
    if (sk.showConstraints) {
      const lineGlyphCount = new Map();
      const bump = (lid) => { const n = lineGlyphCount.get(lid) || 0; lineGlyphCount.set(lid, n + 1); return n * 19; };
      for (const k of sk.graph.constraints) {
        const meta = CONSTRAINT_META[k.type];
        if (!meta || k.type === "length" || k.type === "diameter" || k.type === "distance" || k.type === "angle") continue;
        const isSel = sk.sel?.kind === "constraint" && sk.sel.id === k.id;
        let gx = null, gy = null;
        if (k.type === "fix") {
          const p = getPt(sk.graph, k.p);
          if (p) { const sp = mmToScreen(p.x, p.y); gx = sp.x + 12; gy = sp.y - 12; }
        } else if (k.type === "coincident") {
          const p = getPt(sk.graph, k.a);
          if (p) { const sp = mmToScreen(p.x, p.y); gx = sp.x + 11; gy = sp.y + 11; }
        } else if (k.type === "point_on_line" || k.type === "midpoint" || k.type === "point_on_circle") {
          const p = getPt(sk.graph, k.p);
          if (p) { const sp = mmToScreen(p.x, p.y); gx = sp.x + 12; gy = sp.y - 12; }
        } else if (k.type === "horizontal" || k.type === "vertical") {
          const l = k.line ? getLine(sk.graph, k.line) : null;
          const a = l ? getPt(sk.graph, l.p1) : getPt(sk.graph, k.p1);
          const b = l ? getPt(sk.graph, l.p2) : getPt(sk.graph, k.p2);
          if (a && b) {
            const sm = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y));
            const off = l ? bump(l.id) : 0;
            gx = sm.x + (k.type === "vertical" ? 13 : off - 10);
            gy = sm.y + (k.type === "horizontal" ? -13 : off - 10);
          }
        } else if (k.type === "perpendicular" || k.type === "parallel" || (k.type === "equal" && k.kind === "line")) {
          const l = getLine(sk.graph, k.l1 || k.a);
          if (l) {
            const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
            if (a && b) { const sm = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y)); gx = sm.x + 14 + bump(l.id); gy = sm.y + 13; }
          }
        } else if (k.type === "concentric" || (k.type === "equal" && k.kind === "circle")) {
          const c = getCircle(sk.graph, k.c1 || k.a);
          const pc = c ? getPt(sk.graph, c.center) : null;
          if (pc) { const sp = mmToScreen(pc.x, pc.y); gx = sp.x + 13; gy = sp.y + 13; }
        } else if (k.type === "tangent") {
          const c = getCircle(sk.graph, k.circle);
          const pc = c ? getPt(sk.graph, c.center) : null;
          if (pc) { const sp = mmToScreen(pc.x, pc.y); gx = sp.x + c.r * sk.zoom * 0.72; gy = sp.y - c.r * sk.zoom * 0.72; }
        }
        if (gx !== null && gy !== null) drawConstraintGlyph(gx, gy, meta.ico, k, isSel);
      }
    }

    // 12) Cotas clicables en mm
    if (sk.showDimensions) {
      for (const k of sk.graph.constraints) {
        const isSel = sk.sel?.kind === "constraint" && sk.sel.id === k.id;
        const col = isSel ? "#d97706" : "#1d4ed8";
        if (k.type === "length") {
          const l = getLine(sk.graph, k.line);
          if (!l) continue;
          const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
          if (!a || !b) continue;
          const vx = b.x - a.x, vy = b.y - a.y, len = Math.hypot(vx, vy) || 1;
          const nx = -vy / len, ny = vx / len;
          const sp = mmToScreen(0.5 * (a.x + b.x) + nx * (14 / sk.zoom), 0.5 * (a.y + b.y) + ny * (14 / sk.zoom));
          drawPill(sp.x, sp.y, `${Number(k.value).toFixed(1)} mm`, col, isSel ? "#fef3c7" : "#ffffff", { constraintId: k.id, label: L("Longitud", "Length"), value: k.value, unit: "mm" });
        } else if (k.type === "distance") {
          const a = getPt(sk.graph, k.p1), b = getPt(sk.graph, k.p2);
          if (!a || !b) continue;
          const sp = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y) + 12 / sk.zoom);
          drawPill(sp.x, sp.y, `↔ ${Number(k.value).toFixed(1)} mm`, col, isSel ? "#fef3c7" : "#ffffff", { constraintId: k.id, label: L("Distancia", "Distance"), value: k.value, unit: "mm" });
        } else if (k.type === "diameter") {
          const c = getCircle(sk.graph, k.circle);
          const pc = c ? getPt(sk.graph, c.center) : null;
          if (!c || !pc) continue;
          const sp = mmToScreen(pc.x, pc.y + c.r + 12 / sk.zoom);
          drawPill(sp.x, sp.y, `Ø ${Number(k.value).toFixed(1)}`, col, isSel ? "#fef3c7" : "#ffffff", { constraintId: k.id, label: L("Diámetro Ø", "Diameter Ø"), value: k.value, unit: "mm" });
        }
      }
    }

    // 13) Previsualización 2-CLICS en vivo (Line, Spline, Rect, Circle, Slot, Polygon, Arc)
    if (sk.tool === "line" && sk.lineAnchorPt && sk.hoverSnap) {
      const sa = mmToScreen(sk.lineAnchorPt.x, sk.lineAnchorPt.y);
      const sb = mmToScreen(sk.hoverSnap.x, sk.hoverSnap.y);
      ctx.save();
      ctx.strokeStyle = sk.constructionMode ? "#f97316" : "#0ea5e9";
      ctx.lineWidth = 2.4; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
      ctx.restore();
      const dist = Math.hypot(sk.hoverSnap.x - sk.lineAnchorPt.x, sk.hoverSnap.y - sk.lineAnchorPt.y);
      if (dist >= 0.5) drawPill(0.5 * (sa.x + sb.x), 0.5 * (sa.y + sb.y) - 14, `${dist.toFixed(1)} mm`, "#0284c7");
    }

    if (sk.tool === "spline" && sk.splineDraftIds.length > 0 && sk.hoverSnap) {
      const tmpPts = sk.splineDraftIds.map((id) => getPt(sk.graph, id)).filter(Boolean);
      const fakeGraph = {
        points: [...tmpPts, { id: "_hov", x: sk.hoverSnap.x, y: sk.hoverSnap.y }],
      };
      const fakeSp = { pts: [...tmpPts.map((p) => p.id), "_hov"], closed: false };
      const curve = sampleSplinePoints(fakeGraph, fakeSp, 8);
      if (curve.length >= 2) {
        ctx.save();
        ctx.strokeStyle = "#16a34a"; ctx.lineWidth = 2.4; ctx.setLineDash([6, 3]);
        ctx.beginPath();
        curve.forEach((p, i) => { const s = mmToScreen(p[0], p[1]); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); });
        ctx.stroke();
        ctx.restore();
      }
      // Punto 0 destacado en verde para cerrar spline fácilmente
      if (tmpPts.length >= 3) {
        const s0 = mmToScreen(tmpPts[0].x, tmpPts[0].y);
        ctx.save(); ctx.strokeStyle = "#16a34a"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(s0.x, s0.y, 7.5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    }

    if (sk.placeStartSnap && sk.hoverSnap) {
      const a = sk.placeStartSnap, b = sk.hoverSnap;
      const sa = mmToScreen(a.x, a.y), sb = mmToScreen(b.x, b.y);
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.fillStyle = "rgba(59, 130, 246, 0.14)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 3]);
      if (sk.tool === "rect") {
        ctx.beginPath();
        ctx.rect(Math.min(sa.x, sb.x), Math.min(sa.y, sb.y), Math.abs(sb.x - sa.x), Math.abs(sb.y - sa.y));
        ctx.fill(); ctx.stroke(); ctx.restore();
        drawPill(0.5 * (sa.x + sb.x), Math.min(sa.y, sb.y) - 14, `${Math.abs(b.x - a.x).toFixed(1)} × ${Math.abs(b.y - a.y).toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "circle") {
        const rMm = Math.hypot(b.x - a.x, b.y - a.y);
        ctx.beginPath(); ctx.arc(sa.x, sa.y, rMm * sk.zoom, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke(); ctx.restore();
        drawPill(sa.x, sa.y - rMm * sk.zoom - 14, `Ø ${(rMm * 2).toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "slot") {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const sc = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y));
        ctx.translate(sc.x, sc.y); ctx.rotate(-ang);
        ctx.beginPath();
        ctx.arc(-len * 0.5 * sk.zoom, 0, 3 * sk.zoom, Math.PI * 0.5, Math.PI * 1.5);
        ctx.arc(len * 0.5 * sk.zoom, 0, 3 * sk.zoom, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
        drawPill(sc.x, sc.y - 18, `L ${len.toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "polygon") {
        const ap = Math.max(2, Math.hypot(b.x - a.x, b.y - a.y));
        const n = sk.polySides || 6;
        const rad = (ap / Math.cos(Math.PI / n)) * sk.zoom;
        ctx.beginPath();
        for (let k = 0; k < n; k++) {
          const th = (k + 0.5) * ((Math.PI * 2) / n);
          const px = sa.x + rad * Math.cos(th), py = sa.y - rad * Math.sin(th);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
        drawPill(sa.x, sa.y - rad - 14, `${n}L Ø ${(ap * 2).toFixed(1)}`, "#2563eb");
      } else {
        ctx.restore();
      }
    }

    // 14) Indicador visual de Snap Fusion 360
    if (sk.hoverSnap && sk.tool !== "project") {
      const sp = mmToScreen(sk.hoverSnap.x, sk.hoverSnap.y);
      ctx.save();
      if (sk.hoverSnap.type === "coincident" || sk.hoverSnap.type === "origin") {
        ctx.strokeStyle = "#2563eb"; ctx.fillStyle = "rgba(37, 99, 235, 0.2)"; ctx.lineWidth = 2.2;
        ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12); ctx.fillRect(sp.x - 6, sp.y - 6, 12, 12);
      } else if (sk.hoverSnap.type === "midpoint") {
        ctx.strokeStyle = "#16a34a"; ctx.fillStyle = "rgba(22, 163, 74, 0.22)"; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(sp.x, sp.y - 7); ctx.lineTo(sp.x + 7, sp.y + 6); ctx.lineTo(sp.x - 7, sp.y + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (sk.hoverSnap.type === "point_on_line" || sk.hoverSnap.type === "point_on_circle") {
        ctx.strokeStyle = "#0891b2"; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(sp.x - 6, sp.y - 6); ctx.lineTo(sp.x + 6, sp.y + 6); ctx.moveTo(sp.x + 6, sp.y - 6); ctx.lineTo(sp.x - 6, sp.y + 6); ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(79, 70, 229, 0.85)";
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  // =========================================================================
  // COMITIR FORMA DE 2 CLICS + ABRIR INPUT INSTANTÁNEO DE MEDIDAS (FUSION 360)
  // =========================================================================
  function commitTwoClickShape(a, b) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 1.0) return;
    pushUndo();

    if (sk.tool === "rect") {
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      const wVal = Math.max(2, Math.round((x1 - x0) * 10) / 10);
      const hVal = Math.max(2, Math.round((y1 - y0) * 10) / 10);
      const r = addConstrainedRect(sk.graph, x0, y0, x0 + wVal, y0 + hVal, sk.constructionMode);
      const kW = addConstraint(sk.graph, { type: "length", line: r.lines[0].id, value: wVal });
      const kH = addConstraint(sk.graph, { type: "length", line: r.lines[1].id, value: hVal });
      sk.sel = { kind: "line", id: r.lines[0].id };
      recompute(); renderSidePanel(); drawCanvas();
      openInlinePopup({
        title: L("▭ Rectángulo (Tab para cambiar)", "▭ Rectangle (Tab to switch)"),
        fields: [
          { key: "w", label: "W", value: wVal, min: 1, max: 300 },
          { key: "h", label: "H", value: hVal, min: 1, max: 300 },
        ],
        onApply: (vals) => {
          pushUndo();
          kW.value = Math.max(1, vals.w || wVal);
          kH.value = Math.max(1, vals.h || hVal);
          recompute([r.points[0].id]);
          renderSidePanel(); drawCanvas();
        },
      });
    } else if (sk.tool === "circle") {
      const pc = commitSnapPoint(a);
      const dVal = Math.max(2, Math.round(dist * 20) / 10);
      const cir = addCircle(sk.graph, pc.id, dVal * 0.5, sk.constructionMode, "auto");
      const kD = addConstraint(sk.graph, { type: "diameter", circle: cir.id, value: dVal });
      sk.sel = { kind: "circle", id: cir.id };
      recompute(); renderSidePanel(); drawCanvas();
      openInlinePopup({
        title: L("⭕ Círculo", "⭕ Circle"),
        fields: [{ key: "d", label: "Ø", value: dVal, min: 1, max: 300 }],
        onApply: (vals) => {
          pushUndo();
          const nd = Math.max(1, vals.d || dVal);
          kD.value = nd;
          cir.r = nd * 0.5;
          recompute(); renderSidePanel(); drawCanvas();
        },
      });
    } else if (sk.tool === "slot") {
      const p1 = commitSnapPoint(a), p2 = commitSnapPoint(b);
      const lVal = Math.max(2, Math.round(dist * 10) / 10);
      const s = addSlot(sk.graph, p1.id, p2.id, 3, sk.constructionMode, "auto");
      const kL = addConstraint(sk.graph, { type: "distance", p1: p1.id, p2: p2.id, value: lVal });
      sk.sel = { kind: "slot", id: s.id };
      recompute(); renderSidePanel(); drawCanvas();
      openInlinePopup({
        title: L("💊 Ranura (Slot)", "💊 Slot"),
        fields: [
          { key: "len", label: "L", value: lVal, min: 2, max: 250 },
          { key: "w", label: "W", value: 6, min: 1, max: 80 },
        ],
        onApply: (vals) => {
          pushUndo();
          kL.value = Math.max(2, vals.len || lVal);
          s.r = Math.max(0.5, (vals.w || 6) * 0.5);
          recompute([p1.id]); renderSidePanel(); drawCanvas();
        },
      });
    } else if (sk.tool === "polygon") {
      const dVal = Math.max(4, Math.round(dist * 20) / 10);
      const res = addRegularPolygon(sk.graph, a.x, a.y, dVal * 0.5, sk.polySides, 0, sk.constructionMode);
      sk.sel = { kind: "line", id: res.lines[0].id };
      recompute(); renderSidePanel(); drawCanvas();
      openInlinePopup({
        title: L("⬡ Polígono", "⬡ Polygon"),
        fields: [
          { key: "d", label: "Ø", value: dVal, min: 3, max: 260 },
          { key: "sides", label: L("Lados", "Sides"), value: sk.polySides, min: 3, max: 12, step: 1, unit: "" },
        ],
        onApply: (vals) => {
          const ns = Math.max(3, Math.min(12, Math.round(vals.sides || sk.polySides)));
          const nd = Math.max(3, vals.d || dVal);
          sk.polySides = ns;
          // Reemplazar con medida exacta
          doUndo();
          pushUndo();
          addRegularPolygon(sk.graph, a.x, a.y, nd * 0.5, ns, 0, sk.constructionMode);
          recompute(); renderSidePanel(); drawCanvas();
        },
      });
    }
  }

  function finishSplineDraft(closed = false) {
    if (sk.splineDraftIds.length >= 2) {
      addSpline(sk.graph, sk.splineDraftIds, closed && sk.splineDraftIds.length >= 3, sk.constructionMode);
      recompute();
      renderSidePanel();
    }
    sk.splineDraftIds = [];
    updateStatusBar();
    drawCanvas();
  }

  function commitSnapPoint(snap) {
    if (snap.type === "coincident" && snap.ptId) return getPt(sk.graph, snap.ptId);
    const p = addPoint(sk.graph, snap.x, snap.y);
    if (sk.autoConstraints) {
      if (snap.type === "point_on_line" && snap.lineId) addConstraint(sk.graph, { type: "point_on_line", p: p.id, line: snap.lineId });
      else if (snap.type === "midpoint" && snap.lineId) addConstraint(sk.graph, { type: "midpoint", p: p.id, line: snap.lineId });
      else if (snap.type === "point_on_circle" && snap.circleId) addConstraint(sk.graph, { type: "point_on_circle", p: p.id, circle: snap.circleId });
    }
    return p;
  }

  // =========================================================================
  // MENSAJES GUÍA INTERACTIVOS + CLICK-TO-CONSTRAIN / MODIFY
  // =========================================================================
  function getStatusPrompt() {
    const t = sk.tool;
    if (t === "select") return L("Selec (V): Arrastra puntos/líneas · Clic en cualquier cota (mm) para cambiar medida · Ctrl+Z / Ctrl+Y", "Select (V): Drag points/lines · Click any mm dimension pill to edit · Ctrl+Z / Ctrl+Y");
    if (t === "line") return sk.lineAnchorPt ? L("Línea (L): Clic siguiente punto (se une automáticamente a puntos ✕ o líneas ✕) · Esc o clic derecho para soltar", "Line (L): Click next point (auto-snaps to points ✕ & lines ✕) · Esc/Right-click to stop") : L("Línea (L): Clic 1 para iniciar · Toca puntos o cualquier línea para unir automáticamente", "Line (L): Click 1 to start · Touch points or lines to auto-join");
    if (t === "rect") return sk.placeStartSnap ? L("Rectángulo (R): Clic 2 para fijar tamaño y escribir W × H exactos", "Rectangle (R): Click 2 to set size & type exact W × H") : L("Rectángulo (R): Clic 1 para esquina inicial · Clic 2 para tamaño + medidas exactas", "Rectangle (R): Click 1 for start corner · Click 2 for size + exact dims");
    if (t === "circle") return sk.placeStartSnap ? L("Círculo (C): Clic 2 para fijar diámetro y escribir Ø exacto", "Circle (C): Click 2 to set diameter & type exact Ø") : L("Círculo (C): Clic 1 para centro · Clic 2 para diámetro + medida exacta", "Circle (C): Click 1 for center · Click 2 for diameter + exact input");
    if (t === "spline") return sk.splineDraftIds.length ? L(`Fit Point Spline: ${sk.splineDraftIds.length} punto(s) · Clic en punto inicial verde para cerrar, o Enter / clic derecho para terminar`, `Fit Point Spline: ${sk.splineDraftIds.length} pt(s) · Click green start dot to close, or Enter / right-click to finish`) : L("Fit Point Spline: Haz clic para colocar puntos suaves de la curva · Enter / clic derecho para terminar", "Fit Point Spline: Click fit points to trace smooth curve · Enter / right-click to finish");
    if (t === "arc") return L(`Arco 3 Puntos (A): Paso ${sk.arcStepPts.length + 1}/3`, `3-Pt Arc (A): Step ${sk.arcStepPts.length + 1}/3`);
    if (t === "slot") return sk.placeStartSnap ? L("Ranura (S): Clic 2 para extremo y escribir L × W", "Slot (S): Click 2 for end & type L × W") : L("Ranura (S): Clic 1 inicio · Clic 2 fin + medidas", "Slot (S): Click 1 start · Click 2 end + dims");
    if (t === "polygon") return sk.placeStartSnap ? L("Polígono: Clic 2 para tamaño y escribir Ø y lados", "Polygon: Click 2 for size & type Ø and sides") : L("Polígono: Clic 1 centro · Clic 2 tamaño", "Polygon: Click 1 center · Click 2 size");
    if (t === "dim") return sk.pickFirst ? L("Cota (D): Selecciona el 2° punto para acotar distancia", "Dim (D): Select 2nd point for distance") : L("Cota (D): Toca CUALQUIER ARISTA (línea) o CÍRCULO para poner su medida exacta en mm", "Dim (D): Click ANY EDGE (line) or CIRCLE to lock its exact mm dimension");
    if (t === "project") return L("Proyectar Aristas (P): Haz clic sobre cualquier arista o círculo del sólido 3D debajo (morado) para proyectarlo al boceto", "Project Edges (P): Click any edge or circle of the underlying 3D solid (purple) to project it onto your sketch");
    if (t === "trim") return L("Recortar (T): Haz clic sobre el tramo rojo que quieres recortar", "Trim (T): Click the red segment to trim");
    if (t === "fillet") return sk.pickFirst ? L("Empalme 2D: Clic en la 2ª línea de la esquina", "2D Fillet: Click the 2nd corner line") : L(`Empalme 2D (R=${sk.filletRadius} mm): Clic en un vértice de esquina o en 2 líneas`, `2D Fillet (R=${sk.filletRadius} mm): Click a corner vertex or 2 lines`);
    if (t === "offset") return L("Desfase (O): Haz clic en un círculo o perfil cerrado para desfasarlo en mm", "Offset (O): Click a circle or closed profile to offset in mm");
    if (t === "mirror") return sk.pickFirst ? L("Simetría (M): Ahora clic en la LÍNEA DE ESPEJO (o usa el botón Eje U/V en la paleta)", "Mirror (M): Now click the MIRROR LINE (or U/V Axis button in palette)") : L("Simetría (M): Paso 1/2 — Clic en la línea, círculo, ranura o spline a reflejar", "Mirror (M): Step 1/2 — Click the line, circle, slot, or spline to mirror");
    if (t === "c_hv") return L("H/V: Clic en una LÍNEA (o 2 puntos) para alinear Horizontal o Vertical", "H/V: Click a LINE (or 2 points) to snap H/V");
    if (t === "c_coincident") return sk.pickFirst ? L("Coincidente (2/2): Clic en otro PUNTO o en una LÍNEA/CÍRCULO para unirlos", "Coincident (2/2): Click another POINT or a LINE/CIRCLE to join") : L("Coincidente (1/2): Clic en un PUNTO (o línea) para unir", "Coincident (1/2): Click a POINT (or line) to join");
    if (t === "c_perp") return sk.pickFirst ? L("Perpendicular (2/2): Clic en la 2ª LÍNEA", "Perpendicular (2/2): Click 2nd LINE") : L("Perpendicular (1/2): Clic en la 1ª LÍNEA", "Perpendicular (1/2): Click 1st LINE");
    if (t === "c_parallel") return sk.pickFirst ? L("Paralela (2/2): Clic en la 2ª LÍNEA", "Parallel (2/2): Click 2nd LINE") : L("Paralela (1/2): Clic en la 1ª LÍNEA", "Parallel (1/2): Click 1st LINE");
    if (t === "c_equal") return sk.pickFirst ? L("Igual (2/2): Clic en la 2ª LÍNEA o 2° CÍRCULO", "Equal (2/2): Click 2nd LINE or 2nd CIRCLE") : L("Igual (1/2): Clic en la 1ª LÍNEA o CÍRCULO", "Equal (1/2): Click 1st LINE or CIRCLE");
    if (t === "c_midpoint") return sk.pickFirst ? L("Punto Medio (2/2): Clic en la LÍNEA (o PUNTO)", "Midpoint (2/2): Click the LINE (or POINT)") : L("Punto Medio (1/2): Clic en un PUNTO y luego una LÍNEA", "Midpoint (1/2): Click a POINT then a LINE");
    if (t === "c_concentric") return sk.pickFirst ? L("Concéntrico (2/2): Clic en el 2° CÍRCULO", "Concentric (2/2): Click 2nd CIRCLE") : L("Concéntrico (1/2): Clic en el 1° CÍRCULO", "Concentric (1/2): Click 1st CIRCLE");
    if (t === "c_tangent") return sk.pickFirst ? L("Tangente (2/2): Clic en el CÍRCULO o LÍNEA complementario", "Tangent (2/2): Click matching CIRCLE or LINE") : L("Tangente (1/2): Clic en una LÍNEA y luego un CÍRCULO", "Tangent (1/2): Click a LINE then a CIRCLE");
    if (t === "c_fix") return L("Fijar: Clic en cualquier PUNTO para bloquear/desbloquear en verde", "Fix: Click any POINT to lock/unlock in green");
    return "";
  }

  function updateStatusBar() {
    if (!container) return;
    const sb = container.querySelector("#sk-status-bar");
    if (sb) sb.textContent = getStatusPrompt();
    const badge = container.querySelector("#sk-prof-badge");
    if (badge) {
      const solidN = sk.profiles.filter((p) => p.role !== "hole").length;
      const holeN = sk.profiles.filter((p) => p.role === "hole").length;
      badge.textContent = L(
        `${solidN} perfil(es) · ${holeN} hueco(s) · ${sk.graph.constraints.length} restric.`,
        `${solidN} profile(s) · ${holeN} hole(s) · ${sk.graph.constraints.length} constr.`
      );
    }
    const btnDoneSp = container.querySelector("#btn-sk-finish-spline");
    if (btnDoneSp) btnDoneSp.classList.toggle("hidden", !(sk.tool === "spline" && sk.splineDraftIds.length >= 2));
    const btnProjAll = container.querySelector("#btn-sk-proj-all");
    if (btnProjAll) btnProjAll.classList.toggle("hidden", !(sk.tool === "project" && sk.backdrop3D?.bodies?.length));
  }

  function handleActionClick(raw) {
    const t = sk.tool;
    if (t === "project") {
      const target = hitTest3DProjection(raw.u, raw.v);
      if (target) projectSingleTarget(target);
      return;
    }
    if (t === "trim") {
      const hit = hitTestGeometry(raw.u, raw.v, "line");
      if (hit) { pushUndo(); trimLineAtCursor(sk.graph, hit.id, raw.u, raw.v); recompute(); renderSidePanel(); drawCanvas(); }
      return;
    }
    if (t === "offset") {
      const hit = hitTestGeometry(raw.u, raw.v, "any") || (sk.graph.lines[0] ? { kind: "line", id: sk.graph.lines[0].id } : null);
      if (!hit) return;
      openInlinePopup({
        title: L("Desfase (Offset mm)", "Offset (mm)"),
        fields: [{ key: "d", label: "±", value: sk.offsetMm, min: -40, max: 40, step: 0.5 }],
        onApply: (vals) => {
          const d = Number(vals.d) || 0;
          if (Math.abs(d) < 0.1) return;
          sk.offsetMm = d;
          pushUndo();
          if (offsetGeometry(sk.graph, hit, d)) { recompute(); renderSidePanel(); drawCanvas(); }
          else sk.undoStack.pop();
        },
      });
      return;
    }
    if (t === "fillet") {
      const hitPt = hitTestGeometry(raw.u, raw.v, "point");
      if (hitPt) {
        openInlinePopup({
          title: L("Empalme 2D (Fillet)", "2D Fillet"),
          fields: [{ key: "r", label: "R", value: sk.filletRadius, min: 0.5, max: 40, step: 0.5 }],
          onApply: (vals) => {
            const rv = Math.max(0.5, Number(vals.r) || sk.filletRadius);
            sk.filletRadius = rv;
            pushUndo();
            if (filletVertex(sk.graph, hitPt.id, rv)) { recompute(); renderSidePanel(); drawCanvas(); }
            else sk.undoStack.pop();
          },
        });
        return;
      }
      const hitL = hitTestGeometry(raw.u, raw.v, "line");
      if (hitL) {
        if (!sk.pickFirst) { sk.pickFirst = hitL; updateStatusBar(); drawCanvas(); }
        else if (sk.pickFirst.kind === "line" && sk.pickFirst.id !== hitL.id) {
          const l1Id = sk.pickFirst.id, l2Id = hitL.id;
          sk.pickFirst = null;
          openInlinePopup({
            title: L("Empalme 2D (Fillet)", "2D Fillet"),
            fields: [{ key: "r", label: "R", value: sk.filletRadius, min: 0.5, max: 40, step: 0.5 }],
            onApply: (vals) => {
              const rv = Math.max(0.5, Number(vals.r) || sk.filletRadius);
              sk.filletRadius = rv;
              pushUndo();
              if (filletTwoLines(sk.graph, l1Id, l2Id, rv)) { recompute(); renderSidePanel(); drawCanvas(); }
              else sk.undoStack.pop();
            },
          });
        }
      }
      return;
    }
    if (t === "mirror") {
      const hit = hitTestGeometry(raw.u, raw.v, "any");
      if (!hit) return;
      if (!sk.pickFirst) {
        if (hit.kind === "point") return;
        sk.pickFirst = hit;
        updateStatusBar(); drawCanvas();
      } else if (hit.kind === "line" && hit.id !== sk.pickFirst.id) {
        pushUndo();
        if (mirrorGeometry(sk.graph, sk.pickFirst, hit.id)) { recompute(); renderSidePanel(); }
        else sk.undoStack.pop();
        sk.pickFirst = null;
        updateStatusBar(); drawCanvas();
      }
      return;
    }
    if (t === "dim") {
      // ¡Cota en 1 solo clic al tocar cualquier arista (línea) o círculo!
      const hit = hitTestGeometry(raw.u, raw.v, "any");
      if (!hit) return;
      if (!sk.pickFirst) {
        if (hit.kind === "line") {
          const l = getLine(sk.graph, hit.id);
          const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
          const curLen = Math.max(0.5, Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10);
          pushUndo();
          const k = addConstraint(sk.graph, { type: "length", line: l.id, value: curLen });
          recompute(); renderSidePanel(); drawCanvas();
          openInlinePopup({
            title: L("Cota de Arista", "Edge Length"),
            fields: [{ key: "v", label: "L", value: k.value, min: 0.5, max: 400 }],
            onApply: (vals) => {
              pushUndo(); k.value = Math.max(0.5, vals.v || curLen); recompute(); renderSidePanel(); drawCanvas();
            },
          });
          return;
        }
        if (hit.kind === "circle") {
          const c = getCircle(sk.graph, hit.id);
          const curD = Math.max(1, Math.round(c.r * 20) / 10);
          pushUndo();
          const k = addConstraint(sk.graph, { type: "diameter", circle: c.id, value: curD });
          recompute(); renderSidePanel(); drawCanvas();
          openInlinePopup({
            title: L("Cota Diámetro", "Diameter"),
            fields: [{ key: "v", label: "Ø", value: k.value, min: 1, max: 400 }],
            onApply: (vals) => {
              pushUndo(); k.value = Math.max(1, vals.v || curD); c.r = k.value * 0.5; recompute(); renderSidePanel(); drawCanvas();
            },
          });
          return;
        }
        if (hit.kind === "point") { sk.pickFirst = hit; updateStatusBar(); drawCanvas(); }
      } else if (sk.pickFirst.kind === "point" && hit.kind === "point" && hit.id !== sk.pickFirst.id) {
        const a = getPt(sk.graph, sk.pickFirst.id), b = getPt(sk.graph, hit.id);
        const curD = Math.max(0.5, Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10);
        pushUndo();
        const k = addConstraint(sk.graph, { type: "distance", p1: a.id, p2: b.id, value: curD });
        sk.pickFirst = null;
        recompute(); renderSidePanel(); drawCanvas();
        openInlinePopup({
          title: L("Distancia", "Distance"),
          fields: [{ key: "v", label: "↔", value: k.value, min: 0.5, max: 400 }],
          onApply: (vals) => {
            pushUndo(); k.value = Math.max(0.5, vals.v || curD); recompute(); renderSidePanel(); drawCanvas();
          },
        });
      }
      return;
    }

    // Restricciones (c_*)
    if (t === "c_fix") {
      const hit = hitTestGeometry(raw.u, raw.v, "point");
      if (!hit) return;
      pushUndo();
      const ex = sk.graph.constraints.find((k) => k.type === "fix" && k.p === hit.id);
      if (ex) sk.graph.constraints = sk.graph.constraints.filter((k) => k.id !== ex.id);
      else { const pt = getPt(sk.graph, hit.id); addConstraint(sk.graph, { type: "fix", p: hit.id, x: pt.x, y: pt.y }); }
      recompute(); renderSidePanel(); drawCanvas();
      return;
    }
    if (t === "c_hv") {
      const hit = hitTestGeometry(raw.u, raw.v, "any");
      if (!hit) return;
      if (hit.kind === "line") {
        const l = getLine(sk.graph, hit.id);
        const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
        if (!a || !b) return;
        pushUndo();
        addConstraint(sk.graph, { type: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "horizontal" : "vertical", line: l.id });
        sk.pickFirst = null; recompute(); renderSidePanel(); drawCanvas();
      } else if (hit.kind === "point") {
        if (!sk.pickFirst) sk.pickFirst = hit;
        else if (sk.pickFirst.kind === "point" && sk.pickFirst.id !== hit.id) {
          const a = getPt(sk.graph, sk.pickFirst.id), b = getPt(sk.graph, hit.id);
          pushUndo();
          addConstraint(sk.graph, { type: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "horizontal" : "vertical", p1: a.id, p2: b.id });
          sk.pickFirst = null; recompute(); renderSidePanel();
        }
        drawCanvas();
      }
      return;
    }

    const hit = hitTestGeometry(raw.u, raw.v, "any");
    if (!hit) return;
    if (!sk.pickFirst) { sk.pickFirst = hit; updateStatusBar(); drawCanvas(); return; }
    const a = sk.pickFirst, b = hit;
    if (a.kind === b.kind && a.id === b.id) return;
    let added = false;
    pushUndo();
    if (t === "c_coincident") {
      if (a.kind === "point" && b.kind === "point") { addConstraint(sk.graph, { type: "coincident", a: a.id, b: b.id }); added = true; }
      else if (a.kind === "point" && b.kind === "line") { addConstraint(sk.graph, { type: "point_on_line", p: a.id, line: b.id }); added = true; }
      else if (a.kind === "line" && b.kind === "point") { addConstraint(sk.graph, { type: "point_on_line", p: b.id, line: a.id }); added = true; }
      else if (a.kind === "point" && b.kind === "circle") { addConstraint(sk.graph, { type: "point_on_circle", p: a.id, circle: b.id }); added = true; }
      else if (a.kind === "circle" && b.kind === "point") { addConstraint(sk.graph, { type: "point_on_circle", p: b.id, circle: a.id }); added = true; }
    } else if (t === "c_perp" && a.kind === "line" && b.kind === "line") { addConstraint(sk.graph, { type: "perpendicular", l1: a.id, l2: b.id }); added = true; }
    else if (t === "c_parallel" && a.kind === "line" && b.kind === "line") { addConstraint(sk.graph, { type: "parallel", l1: a.id, l2: b.id }); added = true; }
    else if (t === "c_equal") {
      if (a.kind === "line" && b.kind === "line") { addConstraint(sk.graph, { type: "equal", kind: "line", a: a.id, b: b.id }); added = true; }
      else if (a.kind === "circle" && b.kind === "circle") { addConstraint(sk.graph, { type: "equal", kind: "circle", a: a.id, b: b.id }); added = true; }
    } else if (t === "c_midpoint") {
      if (a.kind === "point" && b.kind === "line") { addConstraint(sk.graph, { type: "midpoint", p: a.id, line: b.id }); added = true; }
      else if (a.kind === "line" && b.kind === "point") { addConstraint(sk.graph, { type: "midpoint", p: b.id, line: a.id }); added = true; }
    } else if (t === "c_concentric" && a.kind === "circle" && b.kind === "circle") { addConstraint(sk.graph, { type: "concentric", c1: a.id, c2: b.id }); added = true; }
    else if (t === "c_tangent") {
      if (a.kind === "line" && b.kind === "circle") { addConstraint(sk.graph, { type: "tangent", line: a.id, circle: b.id }); added = true; }
      else if (a.kind === "circle" && b.kind === "line") { addConstraint(sk.graph, { type: "tangent", line: b.id, circle: a.id }); added = true; }
    }
    if (!added) sk.undoStack.pop();
    sk.pickFirst = null;
    recompute(); updateStatusBar(); renderSidePanel(); drawCanvas();
  }

  // =========================================================================
  // PANEL LATERAL: SKETCH PALETTE + SELECCIÓN + RESTRICCIONES
  // =========================================================================
  function renderSidePanel() {
    if (!container) return;
    updateStatusBar();
    const propEl = container.querySelector("#sk-sel-props");
    const conEl = container.querySelector("#sk-con-list");
    if (!propEl || !conEl) return;

    if (!sk.sel) {
      propEl.innerHTML = `<div class="empty-mini" style="padding:8px">${L("Clic en un punto, línea, círculo, spline o cota en el plano.", "Click any point, line, circle, spline, or dimension.")}</div>`;
    } else if (sk.sel.kind === "point") {
      const p = getPt(sk.graph, sk.sel.id);
      if (p) {
        propEl.innerHTML = `
          <div class="sk-prop-head"><strong>● ${L("Punto", "Point")}</strong>
            <button type="button" id="sk-btn-toggle-fix" class="st-tool-chip">${p.fixed ? L("Soltar", "Unfix") : L("Fijar", "Fix")}</button>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>U (mm)</span><input type="number" step="0.5" value="${Math.round(p.x * 100) / 100}" id="sk-p-x" /></label>
            <label class="cad-num-field"><span>V (mm)</span><input type="number" step="0.5" value="${Math.round(p.y * 100) / 100}" id="sk-p-y" /></label>
          </div>`;
        propEl.querySelector("#sk-p-x").addEventListener("change", (e) => { pushUndo(); p.x = Number(e.target.value) || 0; recompute([p.id]); drawCanvas(); });
        propEl.querySelector("#sk-p-y").addEventListener("change", (e) => { pushUndo(); p.y = Number(e.target.value) || 0; recompute([p.id]); drawCanvas(); });
        propEl.querySelector("#sk-btn-toggle-fix").addEventListener("click", () => {
          pushUndo();
          const ex = sk.graph.constraints.find((k) => k.type === "fix" && k.p === p.id);
          if (ex) sk.graph.constraints = sk.graph.constraints.filter((k) => k.id !== ex.id);
          else addConstraint(sk.graph, { type: "fix", p: p.id, x: p.x, y: p.y });
          recompute(); renderSidePanel(); drawCanvas();
        });
      }
    } else if (sk.sel.kind === "line") {
      const l = getLine(sk.graph, sk.sel.id);
      const a = l ? getPt(sk.graph, l.p1) : null, b = l ? getPt(sk.graph, l.p2) : null;
      if (l && a && b) {
        const len = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 100) / 100;
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>${l.projected ? L("Arista Proyectada", "Projected Edge") : L("Línea", "Line")}</strong>
            <div style="display:flex;gap:4px">
              <button type="button" id="sk-btn-const" class="st-tool-chip">${l.construction ? "Normal" : "Constr."}</button>
              <button type="button" id="sk-btn-mir-u" class="st-tool-chip" title="Mirror U">🪞U</button>
              <button type="button" id="sk-btn-del" class="st-tool-chip">${cadIcon("trash", 14)}</button>
            </div>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>${L("Longitud (mm)", "Length (mm)")}</span><input type="number" step="0.5" min="0.5" value="${len}" id="sk-l-len" /></label>
          </div>`;
        propEl.querySelector("#sk-l-len").addEventListener("change", (e) => {
          pushUndo(); addConstraint(sk.graph, { type: "length", line: l.id, value: Math.max(0.5, Number(e.target.value) || len) });
          recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-const").addEventListener("click", () => { pushUndo(); l.construction = !l.construction; recompute(); renderSidePanel(); drawCanvas(); });
        propEl.querySelector("#sk-btn-mir-u").addEventListener("click", () => { pushUndo(); mirrorGeometry(sk.graph, sk.sel, "U"); recompute(); renderSidePanel(); drawCanvas(); });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => { pushUndo(); deleteLine(sk.graph, l.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
      }
    } else if (sk.sel.kind === "circle") {
      const c = getCircle(sk.graph, sk.sel.id);
      const pc = c ? getPt(sk.graph, c.center) : null;
      if (c && pc) {
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>${c.projected ? L("Círculo Proyectado", "Projected Circle") : L("Círculo", "Circle")}</strong>
            <div style="display:flex;gap:4px">
              <button type="button" id="sk-btn-role" class="st-tool-chip">${c.role === "hole" ? "Hueco" : c.role === "add" ? "Sólido" : "Auto"}</button>
              <button type="button" id="sk-btn-mir-u" class="st-tool-chip">🪞U</button>
              <button type="button" id="sk-btn-del" class="st-tool-chip">${cadIcon("trash", 14)}</button>
            </div>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>Ø (mm)</span><input type="number" step="0.5" min="1" value="${Math.round(c.r * 200) / 100}" id="sk-c-diam" /></label>
            <label class="cad-num-field"><span>U</span><input type="number" step="0.5" value="${Math.round(pc.x * 100) / 100}" id="sk-c-x" /></label>
            <label class="cad-num-field"><span>V</span><input type="number" step="0.5" value="${Math.round(pc.y * 100) / 100}" id="sk-c-y" /></label>
          </div>`;
        propEl.querySelector("#sk-c-diam").addEventListener("change", (e) => {
          const d = Math.max(1, Number(e.target.value) || 10);
          pushUndo(); c.r = d * 0.5; addConstraint(sk.graph, { type: "diameter", circle: c.id, value: d }); recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-c-x").addEventListener("change", (e) => { pushUndo(); pc.x = Number(e.target.value) || 0; recompute([pc.id]); drawCanvas(); });
        propEl.querySelector("#sk-c-y").addEventListener("change", (e) => { pushUndo(); pc.y = Number(e.target.value) || 0; recompute([pc.id]); drawCanvas(); });
        propEl.querySelector("#sk-btn-role").addEventListener("click", () => { pushUndo(); c.role = c.role === "auto" ? "hole" : c.role === "hole" ? "add" : "auto"; recompute(); renderSidePanel(); drawCanvas(); });
        propEl.querySelector("#sk-btn-mir-u").addEventListener("click", () => { pushUndo(); mirrorGeometry(sk.graph, sk.sel, "U"); recompute(); renderSidePanel(); drawCanvas(); });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => { pushUndo(); deleteCircle(sk.graph, c.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
      }
    } else if (sk.sel.kind === "spline") {
      const sp = (sk.graph.splines || []).find((x) => x.id === sk.sel.id);
      if (sp) {
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>Fit Point Spline (${(sp.pts || []).length} pts)</strong>
            <div style="display:flex;gap:4px">
              <button type="button" id="sk-sp-close" class="st-tool-chip">${sp.closed ? L("Abrir", "Open") : L("Cerrar", "Close")}</button>
              <button type="button" id="sk-btn-del" class="st-tool-chip">${cadIcon("trash", 14)}</button>
            </div>
          </div>`;
        propEl.querySelector("#sk-sp-close").addEventListener("click", () => { pushUndo(); sp.closed = !sp.closed; recompute(); renderSidePanel(); drawCanvas(); });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => { pushUndo(); deleteSpline(sk.graph, sp.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
      }
    } else if (sk.sel.kind === "slot") {
      const s = sk.graph.slots.find((x) => x.id === sk.sel.id);
      if (s) {
        propEl.innerHTML = `
          <div class="sk-prop-head"><strong>${L("Ranura", "Slot")}</strong>
            <button type="button" id="sk-btn-del" class="st-tool-chip">${cadIcon("trash", 14)}</button>
          </div>
          <div class="cad-num-grid"><label class="cad-num-field"><span>${L("Ancho (mm)", "Width")}</span><input type="number" step="0.2" min="1" value="${Math.round(s.r * 200) / 100}" id="sk-s-w" /></label></div>`;
        propEl.querySelector("#sk-s-w").addEventListener("change", (e) => { pushUndo(); s.r = Math.max(0.5, (Number(e.target.value) || 5) * 0.5); recompute(); drawCanvas(); });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => { pushUndo(); deleteSlot(sk.graph, s.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
      }
    } else if (sk.sel.kind === "arc") {
      propEl.innerHTML = `<div class="sk-prop-head"><strong>${L("Arco", "Arc")}</strong><button type="button" id="sk-btn-del" class="st-tool-chip">${cadIcon("trash", 14)}</button></div>`;
      propEl.querySelector("#sk-btn-del").addEventListener("click", () => { pushUndo(); deleteArc(sk.graph, sk.sel.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
    } else if (sk.sel.kind === "constraint") {
      const k = sk.graph.constraints.find((c) => c.id === sk.sel.id);
      if (k) {
        const meta = CONSTRAINT_META[k.type] || { ico: "🔗", es: k.type, en: k.type };
        propEl.innerHTML = `
          <div class="sk-prop-head"><strong>${meta.ico} ${isEs() ? meta.es : meta.en}</strong>
            <button type="button" id="sk-btn-del-k" class="st-tool-chip">${cadIcon("trash", 14)}</button>
          </div>
          ${k.value !== undefined ? `<div class="cad-num-grid"><label class="cad-num-field"><span>${L("Valor", "Value")}</span><input type="number" step="0.5" value="${k.value}" id="sk-k-val" /></label></div>` : ""}`;
        propEl.querySelector("#sk-btn-del-k").addEventListener("click", () => { pushUndo(); sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== k.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
        const kv = propEl.querySelector("#sk-k-val");
        if (kv) kv.addEventListener("change", (e) => { pushUndo(); k.value = Math.max(0.5, Number(e.target.value) || k.value); recompute(); drawCanvas(); });
      }
    }

    if (!sk.graph.constraints.length) {
      conEl.innerHTML = `<div class="empty-mini" style="padding:6px">${L("Sin restricciones aún.", "No constraints yet.")}</div>`;
    } else {
      conEl.innerHTML = sk.graph.constraints
        .map((k, idx) => {
          const meta = CONSTRAINT_META[k.type] || { ico: "🔗", es: k.type, en: k.type };
          const active = sk.sel?.kind === "constraint" && sk.sel.id === k.id ? "active" : "";
          const extra = k.value !== undefined ? ` (${Number(k.value).toFixed(1)}${k.type === "angle" ? "°" : " mm"})` : "";
          return `
            <div class="cad-tree-row ${active}" data-sk-k="${k.id}">
              <span class="cad-tree-num">${idx + 1}</span>
              <span class="f360-con-ico">${meta.ico}</span>
              <span class="cad-tree-name">${isEs() ? meta.es : meta.en}${extra}</span>
              <div class="cad-tree-acts"><button type="button" data-sk-kdel="${k.id}">${cadIcon("trash", 13)}</button></div>
            </div>`;
        })
        .join("");
      conEl.querySelectorAll("[data-sk-k]").forEach((row) => {
        row.addEventListener("click", (e) => { if (e.target.closest("button")) return; sk.sel = { kind: "constraint", id: row.dataset.skK }; renderSidePanel(); drawCanvas(); });
      });
      conEl.querySelectorAll("[data-sk-kdel]").forEach((btn) => {
        btn.addEventListener("click", () => { pushUndo(); sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== btn.dataset.skKdel); if (sk.sel?.id === btn.dataset.skKdel) sk.sel = null; recompute(); renderSidePanel(); drawCanvas(); });
      });
    }
  }

  // =========================================================================
  // MONTAR EDITOR DE BOCETO 2D ESTILO FUSION 360
  // =========================================================================
  function open(hostEl, feature, backdrop3D = null) {
    unmount();
    container = hostEl;
    sk.feature = feature;
    sk.plane = feature.plane || "XY";
    sk.backdrop3D = backdrop3D;
    sk.graph = feature.sketch_graph ? cloneGraph(feature.sketch_graph) : entitiesToSketchGraph(feature.entities || []);
    ensureGraphArrays(sk.graph);
    sk.undoStack = [];
    sk.redoStack = [];
    sk.sel = null;
    sk.pickFirst = null;
    sk.lineAnchorId = null;
    sk.lineAnchorPt = null;
    sk.placeStartSnap = null;
    sk.arcStepPts = [];
    sk.splineDraftIds = [];
    sk.inlinePopup = null;
    sk.tool = sk.graph.lines.length || sk.graph.circles.length ? "select" : "line";
    recompute();

    const createTools = [
      { id: "select", ico: "select", es: "Selec (V)", en: "Select (V)" },
      { id: "line", ico: "line", es: "Línea (L)", en: "Line (L)" },
      { id: "rect", ico: "rect", es: "Rect (R)", en: "Rect (R)" },
      { id: "circle", ico: "circle", es: "Círculo (C)", en: "Circle (C)" },
      { id: "spline", ico: "spline", es: "Spline", en: "Spline" },
      { id: "arc", ico: "arc", es: "Arco (A)", en: "Arc (A)" },
      { id: "slot", ico: "slot", es: "Ranura", en: "Slot" },
      { id: "polygon", ico: "polygon", es: "Políg.", en: "Poly" },
      { id: "dim", ico: "dim", es: "Cota (D)", en: "Dim (D)" },
      { id: "project", ico: "project", es: "Proyect (P)", en: "Project (P)" },
    ];
    const modifyTools = [
      { id: "trim", ico: "trim", es: "Recort (T)", en: "Trim (T)" },
      { id: "fillet", ico: "fillet_2d", es: "Fillet", en: "Fillet" },
      { id: "offset", ico: "offset", es: "Offset (O)", en: "Offset (O)" },
      { id: "mirror", ico: "mirror_3d", es: "Mirror (M)", en: "Mirror (M)" },
    ];
    const constraintTools = [
      { id: "c_hv", ico: "c_hv", es: "H / V", en: "H / V" },
      { id: "c_coincident", ico: "c_coincident", es: "Coinc.", en: "Coinc." },
      { id: "c_perp", ico: "c_perp", es: "Perp.", en: "Perp." },
      { id: "c_parallel", ico: "c_parallel", es: "Paral.", en: "Paral." },
      { id: "c_equal", ico: "c_equal", es: "Igual", en: "Equal" },
      { id: "c_midpoint", ico: "c_midpoint", es: "Medio", en: "Midpt" },
      { id: "c_concentric", ico: "c_concentric", es: "Conc.", en: "Conc." },
      { id: "c_tangent", ico: "c_tangent", es: "Tang.", en: "Tang." },
      { id: "c_fix", ico: "c_fix", es: "Fijar", en: "Fix" },
    ];

    const renderBtn = (tl) => `
      <button type="button" class="f360-tool-btn ${sk.tool === tl.id ? "active" : ""}" data-sktool="${tl.id}">
        <span class="f360-ico">${cadIcon(tl.ico, 19)}</span>
        <small>${isEs() ? tl.es : tl.en}</small>
      </button>`;

    container.innerHTML = `
      <div class="f360-shell">
        <div class="f360-topbar">
          <div class="f360-tabs">
            <span class="f360-tab active">${cadIcon("create_sketch", 15)} ${L("BOCETO (SKETCH)", "SKETCH")}</span>
            <span class="f360-plane-pill">${L("Plano", "Plane")}:
              <select id="sk-plane-sel">
                <option value="XY" ${sk.plane === "XY" ? "selected" : ""}>XY (${L("Planta", "Top")})</option>
                <option value="XZ" ${sk.plane === "XZ" ? "selected" : ""}>XZ (${L("Frente", "Front")})</option>
                <option value="YZ" ${sk.plane === "YZ" ? "selected" : ""}>YZ (${L("Perfil", "Right")})</option>
              </select>
            </span>
            <span id="sk-prof-badge" class="f360-prof-pill"></span>
          </div>
          <div class="f360-top-actions">
            <button type="button" id="btn-sk-undo" class="f360-mini-btn" title="${L("Deshacer (Ctrl+Z)", "Undo (Ctrl+Z)")}">${cadIcon("undo", 15)}</button>
            <button type="button" id="btn-sk-redo" class="f360-mini-btn" title="${L("Rehacer (Ctrl+Y)", "Redo (Ctrl+Y)")}">${cadIcon("redo", 15)}</button>
            <button type="button" id="btn-sk-fit" class="f360-mini-btn" title="${L("Encuadrar vista", "Fit View")}">${cadIcon("fit", 15)}</button>
            <button type="button" id="btn-sk-cancel" class="f360-cancel-btn">${L("Cancelar", "Cancel")}</button>
            <button type="button" id="btn-sk-finish" class="f360-finish-btn">${cadIcon("check", 15)} ${L("Terminar Boceto", "Finish Sketch")}</button>
          </div>
        </div>

        <div class="f360-ribbon">
          <div class="f360-group">
            <div class="f360-group-btns">${createTools.map(renderBtn).join("")}</div>
            <div class="f360-group-lbl">${L("CREAR", "CREATE")}</div>
          </div>
          <div class="f360-group">
            <div class="f360-group-btns">
              ${modifyTools.map(renderBtn).join("")}
              <button type="button" id="btn-sk-constr-btn" class="f360-tool-btn ${sk.constructionMode ? "active-orange" : ""}">
                <span class="f360-ico">${cadIcon("construction", 19)}</span><small>Constr (X)</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("MODIFICAR", "MODIFY")}</div>
          </div>
          <div class="f360-group f360-group-con">
            <div class="f360-group-btns">${constraintTools.map(renderBtn).join("")}</div>
            <div class="f360-group-lbl">${L("RESTRICCIONES", "CONSTRAINTS")}</div>
          </div>
        </div>

        <div class="f360-status-row">
          <div id="sk-status-bar" class="f360-status-bar"></div>
          <button type="button" id="btn-sk-finish-spline" class="f360-mini-btn hidden" style="background:#16a34a;border-color:#15803d">✓ ${L("Terminar Spline", "Finish Spline")}</button>
          <button type="button" id="btn-sk-proj-all" class="f360-mini-btn hidden" style="background:#9333ea;border-color:#7e22ce">${L("Proyectar Contorno Completo", "Project Whole Contour")}</button>
        </div>

        <div class="cad-workspace">
          <div class="cad-viewport-col">
            <div class="sk-canvas-wrap">
              <canvas id="fusion-sketch-canvas" width="760" height="520"></canvas>
              <div id="sk-dim-popup" class="sk-dim-popup hidden"></div>
              <div id="sk-coord-pill" class="sk-coord-pill">U: 0.0 mm · V: 0.0 mm</div>
            </div>
            <div class="cad-legend">
              <span>🟦 ${L("Perfil Cerrado", "Closed Profile")}</span>
              <span>🟣 ${L("Morado = Arista Proyectada 3D", "Purple = Projected 3D Edge")}</span>
              <span>🔍 ${L("Rueda=Zoom · Clic Der=Pan/Soltar · Ctrl+Z/Y", "Scroll=Zoom · Right-click=Pan/Stop · Ctrl+Z/Y")}</span>
            </div>
          </div>

          <div class="cad-sidebar-col">
            <div class="f360-palette-card">
              <div class="f360-palette-title">${L("Paleta de Boceto (Sketch Palette)", "Sketch Palette")}</div>
              <div class="f360-palette-checks">
                <label><input type="checkbox" id="pal-show-3d" ${sk.show3DBackdrop ? "checked" : ""} /> ${L("Ver Sólido 3D", "Show 3D Solid")}</label>
                <label><input type="checkbox" id="pal-auto-con" ${sk.autoConstraints ? "checked" : ""} /> ${L("Auto-Restric.", "Auto-Constr.")}</label>
                <label><input type="checkbox" id="pal-snap-grid" ${sk.snapToGrid ? "checked" : ""} /> ${L("Rejilla Snap", "Grid Snap")}</label>
                <label><input type="checkbox" id="pal-show-con" ${sk.showConstraints ? "checked" : ""} /> ${L("Restricciones", "Constraints")}</label>
                <label><input type="checkbox" id="pal-show-dim" ${sk.showDimensions ? "checked" : ""} /> ${L("Ver Cotas", "Dimensions")}</label>
                <label><input type="checkbox" id="pal-show-prof" ${sk.showProfiles ? "checked" : ""} /> ${L("Ver Perfiles", "Profiles")}</label>
              </div>
              <div class="f360-palette-nums">
                <label><span>Snap</span>
                  <select id="pal-snap-mm">
                    <option value="1" ${sk.snapMm === 1 ? "selected" : ""}>1 mm</option>
                    <option value="2.5" ${sk.snapMm === 2.5 ? "selected" : ""}>2.5 mm</option>
                    <option value="5" ${sk.snapMm === 5 ? "selected" : ""}>5 mm</option>
                  </select>
                </label>
                <label><span>Fillet R</span><input id="pal-fillet-r" type="number" step="0.5" min="1" max="30" value="${sk.filletRadius}" /></label>
                <label><span>Offset</span><input id="pal-offset-mm" type="number" step="0.5" min="-20" max="20" value="${sk.offsetMm}" /></label>
              </div>
            </div>

            <div id="sk-sel-props" class="cad-inspector"></div>

            <div class="cad-tree-header"><strong>${L("Restricciones y Cotas", "Constraints & Dims")}</strong></div>
            <div id="sk-con-list" class="cad-feature-tree"></div>
          </div>
        </div>
      </div>
    `;

    canvas = container.querySelector("#fusion-sketch-canvas");
    ctx = canvas.getContext("2d");
    const coordPill = container.querySelector("#sk-coord-pill");

    function setTool(newTool) {
      if (sk.tool === "spline" && sk.splineDraftIds.length >= 2) finishSplineDraft(false);
      sk.tool = newTool;
      sk.pickFirst = null;
      sk.lineAnchorId = null;
      sk.lineAnchorPt = null;
      sk.placeStartSnap = null;
      sk.arcStepPts = [];
      sk.splineDraftIds = [];
      container.querySelectorAll("[data-sktool]").forEach((b) =>
        b.classList.toggle("active", b.dataset.sktool === sk.tool)
      );
      canvas.style.cursor = sk.tool === "select" ? "default" : "crosshair";
      updateStatusBar();
      drawCanvas();
    }

    container.querySelectorAll("[data-sktool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.sktool)));
    container.querySelector("#sk-plane-sel").addEventListener("change", (e) => { sk.plane = e.target.value; });
    container.querySelector("#btn-sk-undo").addEventListener("click", doUndo);
    container.querySelector("#btn-sk-redo").addEventListener("click", doRedo);
    container.querySelector("#btn-sk-fit").addEventListener("click", fitView);
    container.querySelector("#btn-sk-finish-spline").addEventListener("click", () => finishSplineDraft(false));
    container.querySelector("#btn-sk-proj-all").addEventListener("click", projectAllFaceBodyEdges);

    const btnConstr = container.querySelector("#btn-sk-constr-btn");
    const toggleConstruction = () => {
      if (sk.sel && (sk.sel.kind === "line" || sk.sel.kind === "circle" || sk.sel.kind === "spline")) {
        pushUndo();
        const obj = sk.sel.kind === "line" ? getLine(sk.graph, sk.sel.id) : sk.sel.kind === "circle" ? getCircle(sk.graph, sk.sel.id) : sk.graph.splines.find((x) => x.id === sk.sel.id);
        if (obj) obj.construction = !obj.construction;
        recompute(); renderSidePanel(); drawCanvas();
      } else {
        sk.constructionMode = !sk.constructionMode;
        btnConstr.classList.toggle("active-orange", sk.constructionMode);
      }
    };
    btnConstr.addEventListener("click", toggleConstruction);

    container.querySelector("#pal-show-3d").addEventListener("change", (e) => { sk.show3DBackdrop = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-auto-con").addEventListener("change", (e) => { sk.autoConstraints = e.target.checked; });
    container.querySelector("#pal-snap-grid").addEventListener("change", (e) => { sk.snapToGrid = e.target.checked; });
    container.querySelector("#pal-show-con").addEventListener("change", (e) => { sk.showConstraints = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-show-dim").addEventListener("change", (e) => { sk.showDimensions = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-show-prof").addEventListener("change", (e) => { sk.showProfiles = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-snap-mm").addEventListener("change", (e) => { sk.snapMm = Number(e.target.value) || 2.5; });
    container.querySelector("#pal-fillet-r").addEventListener("change", (e) => { sk.filletRadius = Math.max(0.5, Number(e.target.value) || 5); updateStatusBar(); });
    container.querySelector("#pal-offset-mm").addEventListener("change", (e) => { sk.offsetMm = Number(e.target.value) || 3; });

    container.querySelector("#btn-sk-cancel").addEventListener("click", () => { unmount(); if (onCancel) onCancel(); });
    container.querySelector("#btn-sk-finish").addEventListener("click", () => {
      if (sk.tool === "spline" && sk.splineDraftIds.length >= 2) finishSplineDraft(false);
      recompute();
      const entities = compileGraphToEntities(sk.graph);
      const savedGraph = cloneGraph(sk.graph);
      const plane = sk.plane || "XY";
      unmount();
      if (onFinish) onFinish(entities, plane, savedGraph);
    });

    // =====================================================================
    // INTERACCIÓN DE PUNTERO (2-CLICS FUSION + AUTO-UNIÓN + PROJECT 3D)
    // =====================================================================
    let isPanning = false;
    let panStart = null;

    function evtToCanvasXY(ev) {
      const rect = canvas.getBoundingClientRect();
      return {
        px: ((ev.clientX - rect.left) / rect.width) * canvas.width,
        py: ((ev.clientY - rect.top) / rect.height) * canvas.height,
      };
    }

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      sk.zoom = Math.max(1.2, Math.min(20, sk.zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
      drawCanvas();
    }, { passive: false });

    canvas.addEventListener("pointerdown", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (ev.button === 2 || ev.button === 1) {
        if (sk.tool === "line" && sk.lineAnchorPt) { sk.lineAnchorId = null; sk.lineAnchorPt = null; updateStatusBar(); drawCanvas(); return; }
        if (sk.tool === "spline" && sk.splineDraftIds.length >= 2) { finishSplineDraft(false); return; }
        if (sk.placeStartSnap) { sk.placeStartSnap = null; updateStatusBar(); drawCanvas(); return; }
        isPanning = true;
        panStart = { x: ev.clientX - sk.panX, y: ev.clientY - sk.panY };
        return;
      }

      const raw = screenToMm(px, py);

      // 1) Editar cota o seleccionar glifo de restricción con 1 clic
      if (sk.tool === "select" || sk.tool === "dim") {
        const hitDim = hitTestBoxList(dimHitBoxes, px, py);
        if (hitDim) {
          sk.sel = { kind: "constraint", id: hitDim.constraintId };
          openInlinePopup({
            title: hitDim.label,
            fields: [{ key: "v", label: hitDim.unit === "°" ? "∠" : "mm", value: hitDim.value, min: 0.5, max: 400, unit: hitDim.unit }],
            onApply: (vals) => {
              const k = sk.graph.constraints.find((c) => c.id === hitDim.constraintId);
              if (k && vals.v > 0.1) { pushUndo(); k.value = Math.round(vals.v * 100) / 100; recompute(); renderSidePanel(); drawCanvas(); }
            },
          });
          renderSidePanel(); drawCanvas();
          return;
        }
        const hitCon = hitTestBoxList(constraintHitBoxes, px, py);
        if (hitCon) { sk.sel = { kind: "constraint", id: hitCon.constraintId }; renderSidePanel(); drawCanvas(); return; }
      }

      // 2) Restricciones, Dim, Project, Trim, Fillet, Offset, Mirror
      if (sk.tool.startsWith("c_") || ["dim", "project", "trim", "fillet", "offset", "mirror"].includes(sk.tool)) {
        handleActionClick(raw);
        return;
      }

      const snap = findSketchSnap(sk.graph, raw.u, raw.v, sk.zoom, {
        snapToGrid: sk.snapToGrid,
        snapMm: sk.snapMm,
        anchorPt: sk.lineAnchorPt,
        excludePts: sk.lineAnchorId ? [sk.lineAnchorId] : [],
      });

      // 3) LÍNEA (L)
      if (sk.tool === "line") {
        if (!sk.lineAnchorPt) {
          pushUndo();
          const p0 = commitSnapPoint(snap);
          sk.lineAnchorId = p0.id; sk.lineAnchorPt = p0;
          recompute(); updateStatusBar(); renderSidePanel(); drawCanvas();
        } else {
          if (Math.hypot(snap.x - sk.lineAnchorPt.x, snap.y - sk.lineAnchorPt.y) < 0.3) return;
          pushUndo();
          const snappedEx = snap.type === "coincident" || snap.type === "point_on_line" || snap.type === "midpoint";
          const p1 = commitSnapPoint(snap);
          const nl = addLine(sk.graph, sk.lineAnchorId, p1.id, sk.constructionMode);
          if (nl && sk.autoConstraints && snap.inferHV) addConstraint(sk.graph, { type: snap.inferHV, line: nl.id });
          if (snappedEx && snap.type !== "point_on_line") { sk.lineAnchorId = null; sk.lineAnchorPt = null; }
          else { sk.lineAnchorId = p1.id; sk.lineAnchorPt = p1; }
          recompute(); updateStatusBar(); renderSidePanel(); drawCanvas();
        }
        return;
      }

      // 4) FIT POINT SPLINE
      if (sk.tool === "spline") {
        if (sk.splineDraftIds.length >= 3) {
          const p0 = getPt(sk.graph, sk.splineDraftIds[0]);
          if (p0 && Math.hypot(snap.x - p0.x, snap.y - p0.y) < Math.max(2, 10 / sk.zoom)) {
            finishSplineDraft(true);
            return;
          }
        }
        if (sk.splineDraftIds.length === 0) pushUndo();
        const pt = commitSnapPoint(snap);
        sk.splineDraftIds.push(pt.id);
        updateStatusBar(); drawCanvas();
        return;
      }

      // 5) ARCO 3 PUNTOS (A)
      if (sk.tool === "arc") {
        sk.arcStepPts.push({ x: snap.x, y: snap.y, snap });
        if (sk.arcStepPts.length === 3) {
          const [s0, s1, s2] = sk.arcStepPts;
          const ax = s0.x, ay = s0.y, bx = s1.x, by = s1.y, cx = s2.x, cy = s2.y;
          const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
          if (Math.abs(D) > 1e-4) {
            const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
            const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
            pushUndo();
            const pA = commitSnapPoint(s0.snap), pB = commitSnapPoint(s1.snap), pC = addPoint(sk.graph, ux, uy);
            const a0 = Math.atan2(pA.y - uy, pA.x - ux), a1 = Math.atan2(pB.y - uy, pB.x - ux), am = Math.atan2(cy - uy, cx - ux);
            const norm = (v) => ((v % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            addArc(sk.graph, pC.id, pA.id, pB.id, norm(am - a0) < norm(a1 - a0), sk.constructionMode);
            recompute(); renderSidePanel();
          }
          sk.arcStepPts = [];
        }
        updateStatusBar(); drawCanvas();
        return;
      }

      // 6) SELECCIONAR / MOVER (V)
      if (sk.tool === "select") {
        const hit = hitTestGeometry(raw.u, raw.v, "any");
        if (hit) {
          sk.sel = hit;
          pushUndo();
          if (hit.kind === "point") {
            const p = getPt(sk.graph, hit.id);
            sk.dragging = { kind: "point", id: hit.id, startRaw: raw, orig: [[p.id, p.x, p.y]] };
          } else if (hit.kind === "line") {
            const l = getLine(sk.graph, hit.id);
            const p1 = getPt(sk.graph, l.p1), p2 = getPt(sk.graph, l.p2);
            sk.dragging = { kind: "line", id: hit.id, startRaw: raw, orig: [[p1.id, p1.x, p1.y], [p2.id, p2.x, p2.y]] };
          } else if (hit.kind === "circle") {
            const c = getCircle(sk.graph, hit.id);
            const pc = getPt(sk.graph, c.center);
            sk.dragging = { kind: "circle", id: hit.id, startRaw: raw, orig: [[pc.id, pc.x, pc.y]] };
          } else if (hit.kind === "slot") {
            const s = sk.graph.slots.find((x) => x.id === hit.id);
            const p1 = getPt(sk.graph, s.p1), p2 = getPt(sk.graph, s.p2);
            sk.dragging = { kind: "slot", id: hit.id, startRaw: raw, orig: [[p1.id, p1.x, p1.y], [p2.id, p2.x, p2.y]] };
          } else if (hit.kind === "spline") {
            const sp = (sk.graph.splines || []).find((x) => x.id === hit.id);
            sk.dragging = { kind: "spline", id: hit.id, startRaw: raw, orig: (sp?.pts || []).map((id) => { const p = getPt(sk.graph, id); return [id, p.x, p.y]; }) };
          }
          renderSidePanel(); drawCanvas();
        } else {
          sk.sel = null; renderSidePanel(); drawCanvas();
        }
        return;
      }

      // 7) CREACIÓN EN 2 CLICS (ESTILO FUSION 360) PARA RECT, CIRCLE, SLOT, POLYGON!
      if (["rect", "circle", "slot", "polygon"].includes(sk.tool)) {
        if (!sk.placeStartSnap) {
          // CLICK 1: Fijar inicio / centro
          sk.placeStartSnap = snap;
          sk.placeDownScreen = { x: ev.clientX, y: ev.clientY };
          updateStatusBar();
          drawCanvas();
        } else {
          // CLICK 2: Fijar tamaño y abrir INPUT INMEDIATO DE MEDIDAS!
          const start = sk.placeStartSnap;
          sk.placeStartSnap = null;
          sk.placeDownScreen = null;
          commitTwoClickShape(start, snap);
          updateStatusBar();
        }
      }
    });

    canvas.addEventListener("pointermove", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (isPanning && panStart) {
        sk.panX = ev.clientX - panStart.x; sk.panY = ev.clientY - panStart.y;
        drawCanvas(); return;
      }
      const raw = screenToMm(px, py);
      const snap = findSketchSnap(sk.graph, raw.u, raw.v, sk.zoom, {
        snapToGrid: sk.snapToGrid,
        snapMm: sk.snapMm,
        anchorPt: sk.lineAnchorPt,
        excludePts: sk.dragging ? sk.dragging.orig.map((o) => o[0]) : sk.lineAnchorId ? [sk.lineAnchorId] : [],
      });
      sk.hoverSnap = snap;
      sk.hoverHit = hitTestGeometry(raw.u, raw.v, "any");
      sk.hoverProjTarget = sk.tool === "project" ? hitTest3DProjection(raw.u, raw.v) : null;
      coordPill.textContent = `U: ${snap.x.toFixed(1)} mm · V: ${snap.y.toFixed(1)} mm${snap.glyph ? " · " + snap.glyph : ""}`;

      if (sk.dragging) {
        const du = raw.u - sk.dragging.startRaw.u, dv = raw.v - sk.dragging.startRaw.v;
        const pinned = [];
        for (const [pid, ox, oy] of sk.dragging.orig) {
          const p = getPt(sk.graph, pid);
          if (!p || p.fixed) continue;
          if (sk.dragging.kind === "point" && (snap.type === "coincident" || snap.type === "point_on_line" || snap.type === "midpoint")) {
            p.x = snap.x; p.y = snap.y;
          } else { p.x = ox + du; p.y = oy + dv; }
          pinned.push(pid);
        }
        recompute(pinned); drawCanvas(); return;
      }
      drawCanvas();
    });

    canvas.addEventListener("pointerup", (ev) => {
      isPanning = false;
      if (sk.dragging) {
        if (sk.dragging.kind === "point" && sk.autoConstraints && sk.hoverSnap) {
          const pid = sk.dragging.id;
          if (sk.hoverSnap.type === "coincident" && sk.hoverSnap.ptId && sk.hoverSnap.ptId !== pid) addConstraint(sk.graph, { type: "coincident", a: pid, b: sk.hoverSnap.ptId });
          else if (sk.hoverSnap.type === "point_on_line" && sk.hoverSnap.lineId) addConstraint(sk.graph, { type: "point_on_line", p: pid, line: sk.hoverSnap.lineId });
          else if (sk.hoverSnap.type === "midpoint" && sk.hoverSnap.lineId) addConstraint(sk.graph, { type: "midpoint", p: pid, line: sk.hoverSnap.lineId });
        }
        sk.dragging = null;
        recompute(); renderSidePanel(); drawCanvas();
        return;
      }
      // Soporte híbrido táctil/arrastre: si el usuario arrastró > 18px y soltó, completa el 2° punto!
      if (sk.placeStartSnap && sk.placeDownScreen && sk.hoverSnap) {
        if (Math.hypot(ev.clientX - sk.placeDownScreen.x, ev.clientY - sk.placeDownScreen.y) > 18) {
          const start = sk.placeStartSnap;
          sk.placeStartSnap = null;
          sk.placeDownScreen = null;
          commitTwoClickShape(start, sk.hoverSnap);
          updateStatusBar();
        }
      }
    });
    canvas.addEventListener("pointerleave", () => { isPanning = false; });

    // Atajos oficiales de Fusion 360 + Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z
    keyHandler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        doRedo();
        return;
      }
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) return;
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "l") setTool("line");
      else if (k === "r") setTool("rect");
      else if (k === "c") setTool("circle");
      else if (k === "a") setTool("arc");
      else if (k === "d") setTool("dim");
      else if (k === "p") setTool("project");
      else if (k === "t") setTool("trim");
      else if (k === "o") setTool("offset");
      else if (k === "m") setTool("mirror");
      else if (k === "x") toggleConstruction();
      else if (k === "enter" && sk.tool === "spline" && sk.splineDraftIds.length >= 2) finishSplineDraft(false);
      else if (k === "escape") {
        sk.lineAnchorId = null; sk.lineAnchorPt = null;
        sk.placeStartSnap = null; sk.pickFirst = null; sk.arcStepPts = []; sk.splineDraftIds = [];
        closeInlinePopup();
        setTool("select");
      } else if ((k === "delete" || k === "backspace") && sk.sel) {
        pushUndo();
        if (sk.sel.kind === "line") deleteLine(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "circle") deleteCircle(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "arc") deleteArc(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "slot") deleteSlot(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "spline") deleteSpline(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "constraint") sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== sk.sel.id);
        sk.sel = null;
        recompute(); renderSidePanel(); drawCanvas();
      }
    };
    window.addEventListener("keydown", keyHandler);

    fitView();
    renderSidePanel();
    updateStatusBar();
  }

  function unmount() {
    if (keyHandler) {
      window.removeEventListener("keydown", keyHandler);
      keyHandler = null;
    }
    container = null;
    canvas = null;
    ctx = null;
  }

  return { open, unmount };
}

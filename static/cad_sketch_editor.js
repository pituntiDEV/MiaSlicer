/**
 * MiaCAD Fusion-Style 2D Sketch Editor (Modo Boceto estilo Autodesk Fusion 360)
 *
 * - Cinta superior agrupada exactamente como Fusion 360:
 *     CREAR (Línea L, Rectángulo R, Círculo C, Arco A, Ranura S, Polígono P, Cota D)
 *     MODIFICAR (Recortar T, Empalme 2D, Desfase O, Simetría, Construcción X)
 *     RESTRICCIONES (H/V, Coincidente punto-punto y punto-línea, Perpendicular, Paralela,
 *                    Igual, Punto Medio, Concéntrico, Tangente, Fijar)
 *     TERMINAR BOCETO -> 3D
 * - Auto-Snap inteligente: al tocar un punto, punto medio o CUALQUIER punto de una línea,
 *   se une automáticamente con restricción Coincidente / Punto Medio / Sobre Línea.
 * - Detección en vivo de perfiles cerrados sombreados en azul translúcido estilo Fusion 360.
 * - Paleta de Boceto lateral + edición directa de cotas en mm sin ventanas emergentes.
 */

import {
  addArc,
  addCircle,
  addConstrainedRect,
  addConstraint,
  addLine,
  addPoint,
  addRegularPolygon,
  addSlot,
  cloneGraph,
  compileGraphToEntities,
  createEmptySketchGraph,
  deleteArc,
  deleteCircle,
  deleteLine,
  deleteSlot,
  entitiesToSketchGraph,
  extractClosedProfiles,
  filletVertex,
  findSketchSnap,
  getCircle,
  getLine,
  getPt,
  mirrorGeometry,
  offsetGeometry,
  sampleArcPoints,
  solveSketchGraph,
  trimLineAtCursor,
} from "./cad_sketch_solver.js?v=16";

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
    graph: createEmptySketchGraph(),
    profiles: [],
    undoStack: [],

    // Herramienta activa:
    // select | line | rect | circle | arc | slot | polygon | dim | trim | fillet |
    // c_hv | c_coincident | c_perp | c_parallel | c_equal | c_midpoint | c_concentric | c_tangent | c_fix
    tool: "select",
    // Selección actual: { kind: "point"|"line"|"circle"|"arc"|"slot"|"constraint", id }
    sel: null,
    // Paso intermedio para herramientas de 2 selecciones (restricciones / cota 2 puntos)
    pickFirst: null,

    // Paleta de Boceto estilo Fusion 360
    constructionMode: false,
    autoConstraints: true,
    snapToGrid: true,
    snapMm: 2.5,
    showConstraints: true,
    showDimensions: true,
    showProfiles: true,
    filletRadius: 5,
    offsetMm: 3,
    polySides: 6,

    // Cámara 2D
    zoom: 4.5,
    panX: 0,
    panY: 0,

    // Estado de dibujo interactivo
    lineAnchorId: null,
    lineAnchorPt: null,
    dragStartSnap: null,
    dragCurSnap: null,
    arcStepPts: [],
    hoverSnap: null,
    hoverHit: null,
    dragging: null, // { kind, id, startRaw, origPositions }
    dimPopup: null, // { constraintId, xPx, yPx, label, value, unit }
  };

  let container = null;
  let canvas = null;
  let ctx = null;
  let keyHandler = null;
  let dimHitBoxes = [];
  let constraintHitBoxes = [];

  function pushUndo() {
    sk.undoStack.push(cloneGraph(sk.graph));
    if (sk.undoStack.length > 40) sk.undoStack.shift();
  }

  function recompute(pinnedIds = []) {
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
    let maxR = 42;
    for (const p of sk.graph.points) {
      maxR = Math.max(maxR, Math.abs(p.x) + 14, Math.abs(p.y) + 14);
    }
    for (const c of sk.graph.circles) {
      const pc = getPt(sk.graph, c.center);
      if (pc) maxR = Math.max(maxR, Math.abs(pc.x) + c.r + 14, Math.abs(pc.y) + c.r + 14);
    }
    const minSide = Math.min(canvas.width || 620, canvas.height || 440);
    sk.zoom = Math.max(1.5, Math.min(8.5, (minSide * 0.42) / maxR));
    drawCanvas();
  }

  // =========================================================================
  // DETECCIÓN DE CLICS (HIT-TEST) EN PUNTOS, LÍNEAS, CÍRCULOS, COTAS Y GLIFOS
  // =========================================================================
  function hitTestGeometry(rawU, rawV, prefer = "any") {
    const tol = Math.max(1.2, 10 / Math.max(1, sk.zoom));

    // 1) Puntos (prioridad máxima excepto si buscamos líneas/círculos)
    if (prefer !== "line" && prefer !== "circle") {
      let bestP = null, bestD = tol * 1.05;
      for (const p of sk.graph.points) {
        const d = Math.hypot(p.x - rawU, p.y - rawV);
        if (d < bestD) { bestD = d; bestP = p; }
      }
      if (bestP) return { kind: "point", id: bestP.id, dist: bestD };
    }

    // 2) Líneas
    if (prefer !== "point" && prefer !== "circle") {
      let bestL = null, bestD = tol;
      for (const l of sk.graph.lines) {
        const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
        if (!a || !b) continue;
        const vx = b.x - a.x, vy = b.y - a.y;
        const l2 = vx * vx + vy * vy + 1e-9;
        const t = Math.max(0, Math.min(1, ((rawU - a.x) * vx + (rawV - a.y) * vy) / l2));
        const d = Math.hypot(rawU - (a.x + vx * t), rawV - (a.y + vy * t));
        if (d < bestD) { bestD = d; bestL = l; }
      }
      if (bestL) return { kind: "line", id: bestL.id, dist: bestD };
    }

    // 3) Círculos (borde)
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

    // 4) Arcos
    if (prefer === "any") {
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
      // 5) Ranuras (Slots)
      for (const s of sk.graph.slots) {
        const a = getPt(sk.graph, s.p1), b = getPt(sk.graph, s.p2);
        if (!a || !b) continue;
        const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy + 1e-9;
        const t = Math.max(0, Math.min(1, ((rawU - a.x) * vx + (rawV - a.y) * vy) / l2));
        const dCenter = Math.hypot(rawU - (a.x + vx * t), rawV - (a.y + vy * t));
        if (Math.abs(dCenter - s.r) < tol || dCenter < tol) {
          return { kind: "slot", id: s.id };
        }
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
  // DIBUJO DEL LIENZO CAD 2D ESTILO FUSION 360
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

    // 1) Rejilla milimétrica estilo Fusion 360 (menor cada 5 mm, mayor cada 20 mm)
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

    // 2) Ejes de Origen (X Rojo, Y Verde, o Eje Revolución azul punteado)
    const origin = mmToScreen(0, 0);
    ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(W, origin.y); ctx.stroke();

    const isRev = String(sk.feature?.mode_3d || "").toLowerCase() === "revolve";
    ctx.save();
    ctx.strokeStyle = isRev ? "#2563eb" : "#22c55e";
    ctx.lineWidth = isRev ? 2.4 : 1.3;
    if (isRev) ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, H); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#475569"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(origin.x, origin.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (isRev) {
      drawPill(origin.x + 68, 18, L("Eje Revolución (U=0)", "Revolve Axis (U=0)"), "#2563eb");
    }

    // 3) Perfiles cerrados detectados automáticamente (Azul Translúcido Fusion 360 / Hueco Blanco)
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
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.fillStyle = prof.role === "hole" ? "rgba(255,255,255,0.92)" : "rgba(59, 130, 246, 0.19)";
        ctx.fill();
        ctx.restore();
      }
    }

    const isHighlighted = (kind, id) =>
      (sk.sel && sk.sel.kind === kind && sk.sel.id === id) ||
      (sk.pickFirst && sk.pickFirst.kind === kind && sk.pickFirst.id === id);

    // 4) Líneas
    for (const l of sk.graph.lines) {
      const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
      if (!a || !b) continue;
      const sa = mmToScreen(a.x, a.y), sb = mmToScreen(b.x, b.y);
      const sel = isHighlighted("line", l.id);
      const isTrimHover = sk.tool === "trim" && sk.hoverHit?.kind === "line" && sk.hoverHit.id === l.id;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      if (l.construction) ctx.setLineDash([7, 4]);
      ctx.strokeStyle = isTrimHover ? "#ef4444" : sel ? "#f59e0b" : l.construction ? "#f97316" : "#1d4ed8";
      ctx.lineWidth = isTrimHover || sel ? 3.4 : 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 5) Arcos
    for (const arc of sk.graph.arcs) {
      const pts = sampleArcPoints(sk.graph, arc, 16);
      if (pts.length < 2) continue;
      const sel = isHighlighted("arc", arc.id);
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const sp = mmToScreen(p[0], p[1]);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (arc.construction) ctx.setLineDash([7, 4]);
      ctx.strokeStyle = sel ? "#f59e0b" : arc.construction ? "#f97316" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.4 : 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 6) Círculos
    for (const c of sk.graph.circles) {
      const pc = getPt(sk.graph, c.center);
      if (!pc) continue;
      const sc = mmToScreen(pc.x, pc.y);
      const sel = isHighlighted("circle", c.id);
      const prof = sk.profiles.find((p) => p.id === c.id);
      const isHole = prof?.role === "hole";
      ctx.save();
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, c.r * sk.zoom, 0, Math.PI * 2);
      if (c.construction) ctx.setLineDash([7, 4]);
      else if (isHole) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : c.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.4 : 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 7) Ranuras (Slots)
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
      ctx.translate(sc.x, sc.y);
      ctx.rotate(-ang);
      const hl = len * 0.5 * sk.zoom;
      const rad = s.r * sk.zoom;
      ctx.beginPath();
      ctx.arc(-hl, 0, rad, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(hl, 0, rad, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.closePath();
      if (s.construction) ctx.setLineDash([7, 4]);
      else if (isHole) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : s.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.2 : 2.1;
      ctx.stroke();
      ctx.restore();
    }

    // 8) Puntos / Vértices (Blanco relleno con borde azul; Verde si Fijo; Naranja si seleccionado)
    for (const p of sk.graph.points) {
      const sp = mmToScreen(p.x, p.y);
      const sel = isHighlighted("point", p.id);
      const hov = sk.hoverHit?.kind === "point" && sk.hoverHit.id === p.id;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sel || hov ? 5.2 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = p.fixed ? "#16a34a" : sel ? "#f59e0b" : "#ffffff";
      ctx.strokeStyle = p.fixed ? "#14532d" : sel ? "#b45309" : "#1d4ed8";
      ctx.lineWidth = sel || hov ? 2.4 : 1.7;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 9) Glifos de Restricciones sobre el lienzo (EXACTO estilo Fusion 360!)
    if (sk.showConstraints) {
      const lineGlyphCount = new Map();
      const bumpLineOff = (lid) => {
        const n = lineGlyphCount.get(lid) || 0;
        lineGlyphCount.set(lid, n + 1);
        return n * 19;
      };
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
            const off = l ? bumpLineOff(l.id) : 0;
            gx = sm.x + (k.type === "vertical" ? 13 : off - 10);
            gy = sm.y + (k.type === "horizontal" ? -13 : off - 10);
          }
        } else if (k.type === "perpendicular" || k.type === "parallel" || (k.type === "equal" && k.kind === "line")) {
          const l = getLine(sk.graph, k.l1 || k.a);
          if (l) {
            const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
            if (a && b) {
              const sm = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y));
              const off = bumpLineOff(l.id);
              gx = sm.x + 14 + off; gy = sm.y + 13;
            }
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

    // 10) Cotas clicables en mm (Length, Diameter, Distance, Angle)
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
          drawPill(sp.x, sp.y, `${Number(k.value).toFixed(1)} mm`, col, isSel ? "#fef3c7" : "#ffffff", {
            constraintId: k.id, label: L("Longitud (mm)", "Length (mm)"), value: k.value, unit: "mm",
          });
        } else if (k.type === "distance") {
          const a = getPt(sk.graph, k.p1), b = getPt(sk.graph, k.p2);
          if (!a || !b) continue;
          const sp = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y) + 12 / sk.zoom);
          drawPill(sp.x, sp.y, `↔ ${Number(k.value).toFixed(1)} mm`, col, isSel ? "#fef3c7" : "#ffffff", {
            constraintId: k.id, label: L("Distancia (mm)", "Distance (mm)"), value: k.value, unit: "mm",
          });
        } else if (k.type === "diameter") {
          const c = getCircle(sk.graph, k.circle);
          const pc = c ? getPt(sk.graph, c.center) : null;
          if (!c || !pc) continue;
          const sp = mmToScreen(pc.x, pc.y + c.r + 12 / sk.zoom);
          drawPill(sp.x, sp.y, `Ø ${Number(k.value).toFixed(1)}`, col, isSel ? "#fef3c7" : "#ffffff", {
            constraintId: k.id, label: L("Diámetro Ø (mm)", "Diameter Ø (mm)"), value: k.value, unit: "mm",
          });
        } else if (k.type === "angle") {
          const l1 = getLine(sk.graph, k.l1);
          const a = l1 ? getPt(sk.graph, l1.p1) : null;
          if (!a) continue;
          const sp = mmToScreen(a.x, a.y + 16 / sk.zoom);
          drawPill(sp.x, sp.y, `${Number(k.value).toFixed(1)}°`, col, isSel ? "#fef3c7" : "#ffffff", {
            constraintId: k.id, label: L("Ángulo (°)", "Angle (°)"), value: k.value, unit: "°",
          });
        }
      }
    }

    // 11) Previsualización en vivo de herramientas de dibujo
    if (sk.tool === "line" && sk.lineAnchorPt && sk.hoverSnap) {
      const sa = mmToScreen(sk.lineAnchorPt.x, sk.lineAnchorPt.y);
      const sb = mmToScreen(sk.hoverSnap.x, sk.hoverSnap.y);
      ctx.save();
      ctx.strokeStyle = sk.constructionMode ? "#f97316" : "#0ea5e9";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
      ctx.restore();
      const dist = Math.hypot(sk.hoverSnap.x - sk.lineAnchorPt.x, sk.hoverSnap.y - sk.lineAnchorPt.y);
      if (dist >= 0.5) {
        const ang = (Math.atan2(sk.hoverSnap.y - sk.lineAnchorPt.y, sk.hoverSnap.x - sk.lineAnchorPt.x) * 180) / Math.PI;
        drawPill(0.5 * (sa.x + sb.x), 0.5 * (sa.y + sb.y) - 14, `${dist.toFixed(1)} mm · ${Math.round(ang)}°`, "#0284c7");
      }
      if (sk.hoverSnap.inferHV) {
        drawPill(sb.x + 22, sb.y - 16, sk.hoverSnap.inferHV === "horizontal" ? "—" : "|", "#0284c7");
      }
    }

    if (sk.dragStartSnap && sk.dragCurSnap) {
      const a = sk.dragStartSnap, b = sk.dragCurSnap;
      const sa = mmToScreen(a.x, a.y), sb = mmToScreen(b.x, b.y);
      ctx.save();
      ctx.strokeStyle = "#f59e0b";
      ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 3]);
      if (sk.tool === "rect") {
        ctx.beginPath();
        ctx.rect(Math.min(sa.x, sb.x), Math.min(sa.y, sb.y), Math.abs(sb.x - sa.x), Math.abs(sb.y - sa.y));
        ctx.fill(); ctx.stroke();
        ctx.restore();
        drawPill(0.5 * (sa.x + sb.x), Math.min(sa.y, sb.y) - 13, `${Math.abs(b.x - a.x).toFixed(1)} × ${Math.abs(b.y - a.y).toFixed(1)} mm`, "#d97706");
      } else if (sk.tool === "circle") {
        const rMm = Math.hypot(b.x - a.x, b.y - a.y);
        ctx.beginPath(); ctx.arc(sa.x, sa.y, rMm * sk.zoom, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.restore();
        drawPill(sa.x, sa.y - rMm * sk.zoom - 13, `Ø ${(rMm * 2).toFixed(1)} mm`, "#d97706");
      } else if (sk.tool === "slot") {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const sc = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y));
        ctx.translate(sc.x, sc.y); ctx.rotate(-ang);
        ctx.beginPath();
        ctx.arc(-len * 0.5 * sk.zoom, 0, 3 * sk.zoom, Math.PI * 0.5, Math.PI * 1.5);
        ctx.arc(len * 0.5 * sk.zoom, 0, 3 * sk.zoom, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
        drawPill(sc.x, sc.y - 18, `L ${len.toFixed(1)} mm`, "#d97706");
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
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
        drawPill(sa.x, sa.y - rad - 13, `${n}L Ø ${(ap * 2).toFixed(1)}`, "#d97706");
      } else {
        ctx.restore();
      }
    }

    // 3-Point Arc preview
    if (sk.tool === "arc" && sk.arcStepPts.length > 0 && sk.hoverSnap) {
      const p0 = mmToScreen(sk.arcStepPts[0].x, sk.arcStepPts[0].y);
      const pCur = mmToScreen(sk.hoverSnap.x, sk.hoverSnap.y);
      ctx.save();
      ctx.strokeStyle = "#0ea5e9"; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y);
      if (sk.arcStepPts.length === 2) {
        const p1 = mmToScreen(sk.arcStepPts[1].x, sk.arcStepPts[1].y);
        ctx.lineTo(p1.x, p1.y);
      }
      ctx.lineTo(pCur.x, pCur.y);
      ctx.stroke();
      ctx.restore();
    }

    // 12) Indicador visual de Snap Fusion 360 (Cuadro azul Coincidente / Triángulo Punto Medio / X Sobre Línea)
    if (sk.hoverSnap) {
      const sp = mmToScreen(sk.hoverSnap.x, sk.hoverSnap.y);
      ctx.save();
      if (sk.hoverSnap.type === "coincident" || sk.hoverSnap.type === "origin") {
        ctx.strokeStyle = "#2563eb"; ctx.fillStyle = "rgba(37, 99, 235, 0.2)"; ctx.lineWidth = 2.2;
        ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12);
        ctx.fillRect(sp.x - 6, sp.y - 6, 12, 12);
      } else if (sk.hoverSnap.type === "midpoint") {
        ctx.strokeStyle = "#16a34a"; ctx.fillStyle = "rgba(22, 163, 74, 0.22)"; ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 7); ctx.lineTo(sp.x + 7, sp.y + 6); ctx.lineTo(sp.x - 7, sp.y + 6);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (sk.hoverSnap.type === "point_on_line" || sk.hoverSnap.type === "point_on_circle") {
        ctx.strokeStyle = "#0891b2"; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(sp.x - 6, sp.y - 6); ctx.lineTo(sp.x + 6, sp.y + 6);
        ctx.moveTo(sp.x + 6, sp.y - 6); ctx.lineTo(sp.x - 6, sp.y + 6);
        ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(79, 70, 229, 0.85)";
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // 13) Guía en lienzo vacío
    if (!sk.graph.lines.length && !sk.graph.circles.length && !sk.graph.slots.length && !sk.dragStartSnap && !sk.lineAnchorPt) {
      drawPill(
        W * 0.5,
        H * 0.5 + 34,
        L("✏️ Elige Línea (L), Rectángulo (R) o Círculo (C) · Los puntos se unen solos al tocar líneas", "✏️ Pick Line (L), Rect (R), or Circle (C) · Points auto-join when touching lines"),
        "#2563eb"
      );
    }
  }

  // =========================================================================
  // APLICACIÓN INTERACTIVA DE RESTRICCIONES Y COTAS (CLICK-TO-CONSTRAIN)
  // =========================================================================
  function getStatusPrompt() {
    const t = sk.tool;
    if (t === "select") return L("🖱️ Arrastra puntos o líneas · Clic en una cota (mm) para cambiar medida exacta", "🖱️ Drag points or lines · Click any dimension pill (mm) to edit exact size");
    if (t === "line") {
      return sk.lineAnchorPt
        ? L("╱ Línea (L): Haz clic en el siguiente punto (se une solo al tocar puntos ✕ o líneas ✕) · Esc o clic derecho para soltar", "╱ Line (L): Click next point (auto-snaps to points ✕ & lines ✕) · Esc or right-click to finish chain")
        : L("╱ Línea (L): Haz clic para iniciar línea (toca puntos o cualquier línea para unir automáticamente)", "╱ Line (L): Click start point (touch points or any line to auto-join)");
    }
    if (t === "rect") return L("▭ Rectángulo 2 Puntos (R): Arrastra de esquina a esquina (crea 4 líneas con restricciones H/V)", "▭ 2-Pt Rectangle (R): Drag corner to corner (creates 4 H/V constrained lines)");
    if (t === "circle") return L("⭕ Círculo (C): Arrastra desde el centro hacia afuera", "⭕ Circle (C): Drag from center outward");
    if (t === "arc") return L(`〰️ Arco 3 Puntos (A): Paso ${sk.arcStepPts.length + 1}/3 — ${sk.arcStepPts.length === 0 ? "Inicio" : sk.arcStepPts.length === 1 ? "Fin" : "Curvatura"}`, `〰️ 3-Pt Arc (A): Step ${sk.arcStepPts.length + 1}/3`);
    if (t === "slot") return L("💊 Ranura (S): Arrastra de centro a centro", "💊 Slot (S): Drag center to center");
    if (t === "polygon") return L(`⬡ Polígono ${sk.polySides} lados (P): Arrastra desde el centro`, `⬡ ${sk.polySides}-sided Polygon (P): Drag from center`);
    if (t === "dim") {
      return sk.pickFirst
        ? L("📏 Cota (D): Selecciona el 2° punto o 2ª línea (o clic de nuevo para cota simple)", "📏 Dim (D): Select 2nd point or 2nd line")
        : L("📏 Cota (D): Clic en una LÍNEA (longitud), CÍRCULO (diámetro) o 2 PUNTOS (distancia)", "📏 Dim (D): Click a LINE (length), CIRCLE (diameter), or 2 POINTS (distance)");
    }
    if (t === "trim") return L("✂️ Recortar (T): Haz clic sobre el tramo de línea que quieres cortar", "✂️ Trim (T): Click the line segment to trim");
    if (t === "fillet") return L(`◿ Empalme 2D (R=${sk.filletRadius} mm): Haz clic en una esquina donde se unen 2 líneas`, `◿ 2D Fillet (R=${sk.filletRadius} mm): Click a corner vertex where 2 lines meet`);
    if (t === "c_hv") return L("⏚ Horizontal / Vertical: Clic en una LÍNEA (o 2 puntos) para alinear H/V", "⏚ Horizontal / Vertical: Click a LINE (or 2 points) to snap H/V");
    if (t === "c_coincident") {
      return sk.pickFirst
        ? L("✕ Coincidente (2/2): Ahora clic en otro PUNTO o en una LÍNEA/CÍRCULO para unirlos", "✕ Coincident (2/2): Now click another POINT or a LINE/CIRCLE to join them")
        : L("✕ Coincidente (1/2): Haz clic en un PUNTO (o una línea) para unir", "✕ Coincidente (1/2): Click a POINT (or a line) to join");
    }
    if (t === "c_perp") return sk.pickFirst ? L("⊥ Perpendicular (2/2): Clic en la 2ª LÍNEA", "⊥ Perpendicular (2/2): Click 2nd LINE") : L("⊥ Perpendicular (1/2): Clic en la 1ª LÍNEA", "⊥ Perpendicular (1/2): Click 1st LINE");
    if (t === "c_parallel") return sk.pickFirst ? L("∥ Paralela (2/2): Clic en la 2ª LÍNEA", "∥ Paralela (2/2): Click 2nd LINE") : L("∥ Paralela (1/2): Clic en la 1ª LÍNEA", "∥ Paralela (1/2): Click 1st LINE");
    if (t === "c_equal") return sk.pickFirst ? L("＝ Igual (2/2): Clic en la 2ª LÍNEA o 2° CÍRCULO", "＝ Equal (2/2): Click 2nd LINE or 2nd CIRCLE") : L("＝ Igual (1/2): Clic en la 1ª LÍNEA o CÍRCULO", "＝ Equal (1/2): Click 1st LINE or CIRCLE");
    if (t === "c_midpoint") return sk.pickFirst ? L("△ Punto Medio (2/2): Clic en la LÍNEA (o el PUNTO)", "△ Midpoint (2/2): Click the LINE (or POINT)") : L("△ Punto Medio (1/2): Clic en un PUNTO y luego una LÍNEA", "△ Midpoint (1/2): Click a POINT then a LINE");
    if (t === "c_concentric") return sk.pickFirst ? L("◎ Concéntrico (2/2): Clic en el 2° CÍRCULO", "◎ Concentric (2/2): Click 2nd CIRCLE") : L("◎ Concéntrico (1/2): Clic en el 1° CÍRCULO", "◎ Concentric (1/2): Click 1st CIRCLE");
    if (t === "c_tangent") return sk.pickFirst ? L("⏀ Tangente (2/2): Clic en el CÍRCULO o LÍNEA complementario", "⏀ Tangent (2/2): Click matching CIRCLE or LINE") : L("⏀ Tangente (1/2): Clic en una LÍNEA y luego un CÍRCULO", "⏀ Tangent (1/2): Click a LINE then a CIRCLE");
    if (t === "c_fix") return L("🔒 Fijar / Soltar: Clic en cualquier PUNTO para bloquear su posición en verde", "🔒 Fix / Unfix: Click any POINT to lock/unlock it in green");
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
        `🟦 ${solidN} perfil(es) · ⬜ ${holeN} hueco(s) · 🔗 ${sk.graph.constraints.length} restric.`,
        `🟦 ${solidN} profile(s) · ⬜ ${holeN} hole(s) · 🔗 ${sk.graph.constraints.length} constr.`
      );
    }
  }

  function openInlineDimEditor(constraintId, xPx, yPx, label, curValue, unit = "mm") {
    sk.dimPopup = { constraintId, xPx, yPx, label, value: Number(curValue) || 10, unit };
    renderDimPopup();
  }

  function closeInlineDimEditor() {
    sk.dimPopup = null;
    renderDimPopup();
  }

  function renderDimPopup() {
    if (!container) return;
    const pop = container.querySelector("#sk-dim-popup");
    if (!pop) return;
    if (!sk.dimPopup) {
      pop.classList.add("hidden");
      return;
    }
    const { constraintId, label, value, unit } = sk.dimPopup;
    pop.classList.remove("hidden");
    pop.innerHTML = `
      <span class="sk-dim-pop-lbl">${label}</span>
      <input id="sk-dim-pop-in" type="number" step="0.5" min="0.5" max="400" value="${Math.round(value * 100) / 100}" />
      <span>${unit}</span>
      <button type="button" id="sk-dim-pop-ok">✓</button>
      <button type="button" id="sk-dim-pop-x">✕</button>
    `;
    const inp = pop.querySelector("#sk-dim-pop-in");
    const apply = () => {
      const v = Number(inp.value);
      if (v > 0.1) {
        const k = sk.graph.constraints.find((c) => c.id === constraintId);
        if (k) {
          pushUndo();
          k.value = Math.round(v * 100) / 100;
          recompute();
          drawCanvas();
          renderSidePanel();
        }
      }
      closeInlineDimEditor();
    };
    pop.querySelector("#sk-dim-pop-ok").addEventListener("click", apply);
    pop.querySelector("#sk-dim-pop-x").addEventListener("click", closeInlineDimEditor);
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); apply(); }
      if (e.key === "Escape") { e.preventDefault(); closeInlineDimEditor(); }
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 10);
  }

  function handleConstraintOrDimClick(raw) {
    const t = sk.tool;

    // 1-clic tools: H/V (line), Fix (point), Dim (line/circle), Trim (line), Fillet (point)
    if (t === "c_fix") {
      const hit = hitTestGeometry(raw.u, raw.v, "point");
      if (!hit) return;
      pushUndo();
      const existing = sk.graph.constraints.find((k) => k.type === "fix" && k.p === hit.id);
      if (existing) {
        sk.graph.constraints = sk.graph.constraints.filter((k) => k.id !== existing.id);
      } else {
        const pt = getPt(sk.graph, hit.id);
        addConstraint(sk.graph, { type: "fix", p: hit.id, x: pt.x, y: pt.y });
      }
      recompute();
      renderSidePanel();
      drawCanvas();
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
        const isHoriz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
        addConstraint(sk.graph, { type: isHoriz ? "horizontal" : "vertical", line: l.id });
        sk.pickFirst = null;
        recompute(); renderSidePanel(); drawCanvas();
      } else if (hit.kind === "point") {
        if (!sk.pickFirst || sk.pickFirst.kind !== "point") {
          sk.pickFirst = hit;
        } else if (sk.pickFirst.id !== hit.id) {
          const a = getPt(sk.graph, sk.pickFirst.id), b = getPt(sk.graph, hit.id);
          pushUndo();
          const isHoriz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
          addConstraint(sk.graph, { type: isHoriz ? "horizontal" : "vertical", p1: a.id, p2: b.id });
          sk.pickFirst = null;
          recompute(); renderSidePanel();
        }
        drawCanvas();
      }
      return;
    }

    if (t === "trim") {
      const hit = hitTestGeometry(raw.u, raw.v, "line");
      if (hit) {
        pushUndo();
        trimLineAtCursor(sk.graph, hit.id, raw.u, raw.v);
        recompute(); renderSidePanel(); drawCanvas();
      }
      return;
    }

    if (t === "fillet") {
      const hit = hitTestGeometry(raw.u, raw.v, "point");
      if (hit) {
        pushUndo();
        if (filletVertex(sk.graph, hit.id, sk.filletRadius)) {
          recompute(); renderSidePanel(); drawCanvas();
        }
      }
      return;
    }

    if (t === "dim") {
      const hit = hitTestGeometry(raw.u, raw.v, "any");
      if (!hit) return;
      if (!sk.pickFirst) {
        if (hit.kind === "line") {
          const l = getLine(sk.graph, hit.id);
          const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
          const curLen = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10;
          pushUndo();
          const k = addConstraint(sk.graph, { type: "length", line: l.id, value: Math.max(1, curLen) });
          recompute(); renderSidePanel(); drawCanvas();
          openInlineDimEditor(k.id, 0, 0, L("Longitud (mm)", "Length (mm)"), k.value, "mm");
          return;
        }
        if (hit.kind === "circle") {
          const c = getCircle(sk.graph, hit.id);
          pushUndo();
          const k = addConstraint(sk.graph, { type: "diameter", circle: c.id, value: Math.round(c.r * 20) / 10 });
          recompute(); renderSidePanel(); drawCanvas();
          openInlineDimEditor(k.id, 0, 0, L("Diámetro Ø (mm)", "Diameter Ø (mm)"), k.value, "mm");
          return;
        }
        if (hit.kind === "point") {
          sk.pickFirst = hit;
          updateStatusBar(); drawCanvas();
        }
      } else if (sk.pickFirst.kind === "point" && hit.kind === "point" && hit.id !== sk.pickFirst.id) {
        const a = getPt(sk.graph, sk.pickFirst.id), b = getPt(sk.graph, hit.id);
        const curD = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 10) / 10;
        pushUndo();
        const k = addConstraint(sk.graph, { type: "distance", p1: a.id, p2: b.id, value: Math.max(1, curD) });
        sk.pickFirst = null;
        recompute(); renderSidePanel(); drawCanvas();
        openInlineDimEditor(k.id, 0, 0, L("Distancia (mm)", "Distance (mm)"), k.value, "mm");
      }
      return;
    }

    // 2-click constraint tools!
    const hit = hitTestGeometry(raw.u, raw.v, "any");
    if (!hit) return;
    if (!sk.pickFirst) {
      sk.pickFirst = hit;
      updateStatusBar();
      drawCanvas();
      return;
    }
    const a = sk.pickFirst;
    const b = hit;
    if (a.kind === b.kind && a.id === b.id) return;

    let added = false;
    pushUndo();
    if (t === "c_coincident") {
      if (a.kind === "point" && b.kind === "point") {
        addConstraint(sk.graph, { type: "coincident", a: a.id, b: b.id }); added = true;
      } else if (a.kind === "point" && b.kind === "line") {
        addConstraint(sk.graph, { type: "point_on_line", p: a.id, line: b.id }); added = true;
      } else if (a.kind === "line" && b.kind === "point") {
        addConstraint(sk.graph, { type: "point_on_line", p: b.id, line: a.id }); added = true;
      } else if (a.kind === "point" && b.kind === "circle") {
        addConstraint(sk.graph, { type: "point_on_circle", p: a.id, circle: b.id }); added = true;
      } else if (a.kind === "circle" && b.kind === "point") {
        addConstraint(sk.graph, { type: "point_on_circle", p: b.id, circle: a.id }); added = true;
      }
    } else if (t === "c_perp" && a.kind === "line" && b.kind === "line") {
      addConstraint(sk.graph, { type: "perpendicular", l1: a.id, l2: b.id }); added = true;
    } else if (t === "c_parallel" && a.kind === "line" && b.kind === "line") {
      addConstraint(sk.graph, { type: "parallel", l1: a.id, l2: b.id }); added = true;
    } else if (t === "c_equal") {
      if (a.kind === "line" && b.kind === "line") {
        addConstraint(sk.graph, { type: "equal", kind: "line", a: a.id, b: b.id }); added = true;
      } else if (a.kind === "circle" && b.kind === "circle") {
        addConstraint(sk.graph, { type: "equal", kind: "circle", a: a.id, b: b.id }); added = true;
      }
    } else if (t === "c_midpoint") {
      if (a.kind === "point" && b.kind === "line") {
        addConstraint(sk.graph, { type: "midpoint", p: a.id, line: b.id }); added = true;
      } else if (a.kind === "line" && b.kind === "point") {
        addConstraint(sk.graph, { type: "midpoint", p: b.id, line: a.id }); added = true;
      }
    } else if (t === "c_concentric" && a.kind === "circle" && b.kind === "circle") {
      addConstraint(sk.graph, { type: "concentric", c1: a.id, c2: b.id }); added = true;
    } else if (t === "c_tangent") {
      if (a.kind === "line" && b.kind === "circle") {
        addConstraint(sk.graph, { type: "tangent", line: a.id, circle: b.id }); added = true;
      } else if (a.kind === "circle" && b.kind === "line") {
        addConstraint(sk.graph, { type: "tangent", line: b.id, circle: a.id }); added = true;
      }
    }

    if (!added) sk.undoStack.pop();
    sk.pickFirst = null;
    recompute();
    updateStatusBar();
    renderSidePanel();
    drawCanvas();
  }

  // =========================================================================
  // PANEL LATERAL: SKETCH PALETTE + PROPIEDADES + LISTA DE RESTRICCIONES
  // =========================================================================
  function renderSidePanel() {
    if (!container) return;
    updateStatusBar();
    const propEl = container.querySelector("#sk-sel-props");
    const conEl = container.querySelector("#sk-con-list");
    if (!propEl || !conEl) return;

    // 1) Inspector de selección actual
    if (!sk.sel) {
      propEl.innerHTML = `<div class="empty-mini" style="padding:8px">${L("Selecciona un punto, línea, círculo o restricción en el plano.", "Click any point, line, circle, or constraint on the canvas.")}</div>`;
    } else if (sk.sel.kind === "point") {
      const p = getPt(sk.graph, sk.sel.id);
      if (p) {
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>● ${L("Punto / Vértice", "Point / Vertex")}</strong>
            <button type="button" id="sk-btn-toggle-fix" class="st-tool-chip">${p.fixed ? "🔓 " + L("Soltar", "Unfix") : "🔒 " + L("Fijar", "Fix")}</button>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>U (mm)</span><input type="number" step="0.5" value="${Math.round(p.x * 100) / 100}" id="sk-p-x" /></label>
            <label class="cad-num-field"><span>V (mm)</span><input type="number" step="0.5" value="${Math.round(p.y * 100) / 100}" id="sk-p-y" /></label>
          </div>`;
        propEl.querySelector("#sk-p-x").addEventListener("change", (e) => {
          pushUndo(); p.x = Number(e.target.value) || 0;
          const fk = sk.graph.constraints.find((k) => k.type === "fix" && k.p === p.id);
          if (fk) fk.x = p.x;
          recompute([p.id]); drawCanvas();
        });
        propEl.querySelector("#sk-p-y").addEventListener("change", (e) => {
          pushUndo(); p.y = Number(e.target.value) || 0;
          const fk = sk.graph.constraints.find((k) => k.type === "fix" && k.p === p.id);
          if (fk) fk.y = p.y;
          recompute([p.id]); drawCanvas();
        });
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
      const a = l ? getPt(sk.graph, l.p1) : null;
      const b = l ? getPt(sk.graph, l.p2) : null;
      if (l && a && b) {
        const len = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 100) / 100;
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>╱ ${L("Línea", "Line")}</strong>
            <div style="display:flex;gap:4px">
              <button type="button" id="sk-btn-const" class="st-tool-chip">${l.construction ? "🟦 " + L("Normal", "Normal") : "⤭ " + L("Constr.", "Constr.")}</button>
              <button type="button" id="sk-btn-del" class="st-tool-chip">🗑️</button>
            </div>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>${L("Longitud (mm)", "Length (mm)")}</span><input type="number" step="0.5" min="0.5" value="${len}" id="sk-l-len" /></label>
          </div>`;
        propEl.querySelector("#sk-l-len").addEventListener("change", (e) => {
          const val = Math.max(0.5, Number(e.target.value) || len);
          pushUndo();
          addConstraint(sk.graph, { type: "length", line: l.id, value: val });
          recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-const").addEventListener("click", () => {
          pushUndo(); l.construction = !l.construction; recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => {
          pushUndo(); deleteLine(sk.graph, l.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas();
        });
      }
    } else if (sk.sel.kind === "circle") {
      const c = getCircle(sk.graph, sk.sel.id);
      const pc = c ? getPt(sk.graph, c.center) : null;
      if (c && pc) {
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>⭕ ${L("Círculo", "Circle")}</strong>
            <div style="display:flex;gap:4px">
              <button type="button" id="sk-btn-role" class="st-tool-chip">${c.role === "hole" ? "⬜ Hueco" : c.role === "add" ? "🟦 Sólido" : "✨ Auto"}</button>
              <button type="button" id="sk-btn-const" class="st-tool-chip">⤭</button>
              <button type="button" id="sk-btn-del" class="st-tool-chip">🗑️</button>
            </div>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>Ø (mm)</span><input type="number" step="0.5" min="1" value="${Math.round(c.r * 200) / 100}" id="sk-c-diam" /></label>
            <label class="cad-num-field"><span>U</span><input type="number" step="0.5" value="${Math.round(pc.x * 100) / 100}" id="sk-c-x" /></label>
            <label class="cad-num-field"><span>V</span><input type="number" step="0.5" value="${Math.round(pc.y * 100) / 100}" id="sk-c-y" /></label>
          </div>`;
        propEl.querySelector("#sk-c-diam").addEventListener("change", (e) => {
          const d = Math.max(1, Number(e.target.value) || 10);
          pushUndo(); c.r = d * 0.5; addConstraint(sk.graph, { type: "diameter", circle: c.id, value: d });
          recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-c-x").addEventListener("change", (e) => { pushUndo(); pc.x = Number(e.target.value) || 0; recompute([pc.id]); drawCanvas(); });
        propEl.querySelector("#sk-c-y").addEventListener("change", (e) => { pushUndo(); pc.y = Number(e.target.value) || 0; recompute([pc.id]); drawCanvas(); });
        propEl.querySelector("#sk-btn-role").addEventListener("click", () => {
          pushUndo(); c.role = c.role === "auto" ? "hole" : c.role === "hole" ? "add" : "auto";
          recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-const").addEventListener("click", () => {
          pushUndo(); c.construction = !c.construction; recompute(); renderSidePanel(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => {
          pushUndo(); deleteCircle(sk.graph, c.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas();
        });
      }
    } else if (sk.sel.kind === "slot") {
      const s = sk.graph.slots.find((x) => x.id === sk.sel.id);
      if (s) {
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>💊 ${L("Ranura", "Slot")}</strong>
            <button type="button" id="sk-btn-del" class="st-tool-chip">🗑️</button>
          </div>
          <div class="cad-num-grid">
            <label class="cad-num-field"><span>${L("Ancho (mm)", "Width (mm)")}</span><input type="number" step="0.2" min="1" value="${Math.round(s.r * 200) / 100}" id="sk-s-w" /></label>
          </div>`;
        propEl.querySelector("#sk-s-w").addEventListener("change", (e) => {
          pushUndo(); s.r = Math.max(0.5, (Number(e.target.value) || 5) * 0.5); recompute(); drawCanvas();
        });
        propEl.querySelector("#sk-btn-del").addEventListener("click", () => {
          pushUndo(); deleteSlot(sk.graph, s.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas();
        });
      }
    } else if (sk.sel.kind === "arc") {
      propEl.innerHTML = `
        <div class="sk-prop-head">
          <strong>〰️ ${L("Arco", "Arc")}</strong>
          <button type="button" id="sk-btn-del" class="st-tool-chip">🗑️</button>
        </div>`;
      propEl.querySelector("#sk-btn-del").addEventListener("click", () => {
        pushUndo(); deleteArc(sk.graph, sk.sel.id); sk.sel = null; recompute(); renderSidePanel(); drawCanvas();
      });
    } else if (sk.sel.kind === "constraint") {
      const k = sk.graph.constraints.find((c) => c.id === sk.sel.id);
      if (k) {
        const meta = CONSTRAINT_META[k.type] || { ico: "🔗", es: k.type, en: k.type };
        propEl.innerHTML = `
          <div class="sk-prop-head">
            <strong>${meta.ico} ${isEs() ? meta.es : meta.en}</strong>
            <button type="button" id="sk-btn-del-k" class="st-tool-chip">🗑️ ${L("Quitar", "Delete")}</button>
          </div>
          ${k.value !== undefined ? `<div class="cad-num-grid"><label class="cad-num-field"><span>${L("Valor", "Value")}</span><input type="number" step="0.5" value="${k.value}" id="sk-k-val" /></label></div>` : ""}`;
        propEl.querySelector("#sk-btn-del-k").addEventListener("click", () => {
          pushUndo(); sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== k.id);
          sk.sel = null; recompute(); renderSidePanel(); drawCanvas();
        });
        const kv = propEl.querySelector("#sk-k-val");
        if (kv) {
          kv.addEventListener("change", (e) => {
            pushUndo(); k.value = Math.max(0.5, Number(e.target.value) || k.value);
            recompute(); drawCanvas();
          });
        }
      }
    }

    // 2) Lista de Restricciones activas
    if (!sk.graph.constraints.length) {
      conEl.innerHTML = `<div class="empty-mini" style="padding:6px">${L("Sin restricciones aún. Usa la barra RESTRICCIONES arriba.", "No constraints yet. Use the CONSTRAINTS toolbar above.")}</div>`;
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
              <div class="cad-tree-acts">
                <button type="button" data-sk-kdel="${k.id}" title="${L("Eliminar restricción", "Delete constraint")}">🗑️</button>
              </div>
            </div>`;
        })
        .join("");

      conEl.querySelectorAll("[data-sk-k]").forEach((row) => {
        row.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          sk.sel = { kind: "constraint", id: row.dataset.skK };
          renderSidePanel(); drawCanvas();
        });
      });
      conEl.querySelectorAll("[data-sk-kdel]").forEach((btn) => {
        btn.addEventListener("click", () => {
          pushUndo();
          sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== btn.dataset.skKdel);
          if (sk.sel?.id === btn.dataset.skKdel) sk.sel = null;
          recompute(); renderSidePanel(); drawCanvas();
        });
      });
    }
  }

  // =========================================================================
  // MONTAR EL EDITOR DE BOCETO 2D ESTILO AUTODESK FUSION 360
  // =========================================================================
  function open(hostEl, feature) {
    unmount();
    container = hostEl;
    sk.feature = feature;
    sk.plane = feature.plane || "XY";
    sk.graph = feature.sketch_graph
      ? cloneGraph(feature.sketch_graph)
      : entitiesToSketchGraph(feature.entities || []);
    sk.undoStack = [];
    sk.sel = null;
    sk.pickFirst = null;
    sk.lineAnchorId = null;
    sk.lineAnchorPt = null;
    sk.dragStartSnap = null;
    sk.dragCurSnap = null;
    sk.arcStepPts = [];
    sk.dimPopup = null;
    sk.tool = sk.graph.lines.length || sk.graph.circles.length ? "select" : "line";
    recompute();

    const createTools = [
      { id: "select", ico: "🖱️", es: "Selec (V)", en: "Select (V)" },
      { id: "line", ico: "╱", es: "Línea (L)", en: "Line (L)" },
      { id: "rect", ico: "▭", es: "Rect (R)", en: "Rect (R)" },
      { id: "circle", ico: "⭕", es: "Círculo (C)", en: "Circle (C)" },
      { id: "arc", ico: "〰️", es: "Arco (A)", en: "Arc (A)" },
      { id: "slot", ico: "💊", es: "Ranura (S)", en: "Slot (S)" },
      { id: "polygon", ico: "⬡", es: "Políg. (P)", en: "Poly (P)" },
      { id: "dim", ico: "📏", es: "Cota (D)", en: "Dim (D)" },
    ];
    const modifyTools = [
      { id: "trim", ico: "✂️", es: "Recortar (T)", en: "Trim (T)" },
      { id: "fillet", ico: "◿", es: "Empalme", en: "Fillet" },
    ];
    const constraintTools = [
      { id: "c_hv", ico: "⏚", es: "H / V", en: "H / V" },
      { id: "c_coincident", ico: "✕", es: "Coincid.", en: "Coincid." },
      { id: "c_perp", ico: "⊥", es: "Perpend.", en: "Perp." },
      { id: "c_parallel", ico: "∥", es: "Paralela", en: "Parallel" },
      { id: "c_equal", ico: "＝", es: "Igual", en: "Equal" },
      { id: "c_midpoint", ico: "△", es: "P. Medio", en: "Midpoint" },
      { id: "c_concentric", ico: "◎", es: "Concént.", en: "Concent." },
      { id: "c_tangent", ico: "⏀", es: "Tangente", en: "Tangent" },
      { id: "c_fix", ico: "🔒", es: "Fijar", en: "Fix" },
    ];

    const renderBtn = (tl) => `
      <button type="button" class="f360-tool-btn ${sk.tool === tl.id ? "active" : ""}" data-sktool="${tl.id}">
        <span class="f360-ico">${tl.ico}</span>
        <small>${isEs() ? tl.es : tl.en}</small>
      </button>`;

    container.innerHTML = `
      <div class="f360-shell">
        <!-- CINTA SUPERIOR ESTILO AUTODESK FUSION 360 (PESTAÑA BOCETO) -->
        <div class="f360-topbar">
          <div class="f360-tabs">
            <span class="f360-tab active">✏️ ${L("BOCETO (SKETCH)", "SKETCH")}</span>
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
            <button type="button" id="btn-sk-undo" class="f360-mini-btn" title="${L("Deshacer", "Undo")}">↩️</button>
            <button type="button" id="btn-sk-fit" class="f360-mini-btn" title="${L("Encuadrar", "Fit View")}">🎯</button>
            <button type="button" id="btn-sk-cancel" class="f360-cancel-btn">${L("Cancelar", "Cancel")}</button>
            <button type="button" id="btn-sk-finish" class="f360-finish-btn">✅ ${L("Terminar Boceto", "Finish Sketch")}</button>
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
              <button type="button" id="btn-sk-offset" class="f360-tool-btn"><span class="f360-ico">⫴</span><small>${L("Desfase (O)", "Offset (O)")}</small></button>
              <button type="button" id="btn-sk-mirror" class="f360-tool-btn"><span class="f360-ico">🪞</span><small>${L("Simetría", "Mirror")}</small></button>
              <button type="button" id="btn-sk-constr-btn" class="f360-tool-btn ${sk.constructionMode ? "active-orange" : ""}"><span class="f360-ico">⤭</span><small>${L("Constr. (X)", "Constr. (X)")}</small></button>
            </div>
            <div class="f360-group-lbl">${L("MODIFICAR", "MODIFY")}</div>
          </div>
          <div class="f360-group f360-group-con">
            <div class="f360-group-btns">${constraintTools.map(renderBtn).join("")}</div>
            <div class="f360-group-lbl">${L("RESTRICCIONES", "CONSTRAINTS")}</div>
          </div>
        </div>

        <div id="sk-status-bar" class="f360-status-bar"></div>

        <!-- ÁREA PRINCIPAL: LIENZO 2D + PALETA DE BOCETO FUSION 360 -->
        <div class="cad-workspace">
          <div class="cad-viewport-col">
            <div class="sk-canvas-wrap">
              <canvas id="fusion-sketch-canvas" width="640" height="450"></canvas>
              <div id="sk-dim-popup" class="sk-dim-popup hidden"></div>
              <div id="sk-coord-pill" class="sk-coord-pill">U: 0.0 mm · V: 0.0 mm</div>
            </div>
            <div class="cad-legend">
              <span>🟦 ${L("Perfil Cerrado (Auto)", "Closed Profile (Auto)")}</span>
              <span>✕ ${L("Auto-Unión Punto/Línea", "Auto-Snap Point/Line")}</span>
              <span>🔍 ${L("Rueda=Zoom · Clic Der=Pan/Soltar", "Scroll=Zoom · Right-click=Pan/Release")}</span>
            </div>
          </div>

          <div class="cad-sidebar-col">
            <!-- PALETA DE BOCETO (SKETCH PALETTE) -->
            <div class="f360-palette-card">
              <div class="f360-palette-title">🎨 ${L("Paleta de Boceto", "Sketch Palette")}</div>
              <div class="f360-palette-checks">
                <label><input type="checkbox" id="pal-auto-con" ${sk.autoConstraints ? "checked" : ""} /> ${L("Auto-Restricciones", "Auto-Constraints")}</label>
                <label><input type="checkbox" id="pal-snap-grid" ${sk.snapToGrid ? "checked" : ""} /> ${L("Ajustar Rejilla", "Grid Snap")}</label>
                <label><input type="checkbox" id="pal-show-con" ${sk.showConstraints ? "checked" : ""} /> ${L("Ver Restricciones", "Show Constraints")}</label>
                <label><input type="checkbox" id="pal-show-dim" ${sk.showDimensions ? "checked" : ""} /> ${L("Ver Cotas", "Show Dimensions")}</label>
                <label><input type="checkbox" id="pal-show-prof" ${sk.showProfiles ? "checked" : ""} /> ${L("Ver Perfiles", "Show Profiles")}</label>
                <label class="f360-snap-sel">
                  <span>Snap:</span>
                  <select id="pal-snap-mm">
                    <option value="1" ${sk.snapMm === 1 ? "selected" : ""}>1 mm</option>
                    <option value="2.5" ${sk.snapMm === 2.5 ? "selected" : ""}>2.5 mm</option>
                    <option value="5" ${sk.snapMm === 5 ? "selected" : ""}>5 mm</option>
                    <option value="10" ${sk.snapMm === 10 ? "selected" : ""}>10 mm</option>
                  </select>
                </label>
              </div>
              <div class="f360-palette-nums">
                <label><span>${L("Empalme R", "Fillet R")}</span><input id="pal-fillet-r" type="number" step="0.5" min="1" max="30" value="${sk.filletRadius}" /></label>
                <label><span>${L("Desfase mm", "Offset mm")}</span><input id="pal-offset-mm" type="number" step="0.5" min="-20" max="20" value="${sk.offsetMm}" /></label>
                <label><span>${L("Lados Políg.", "Poly Sides")}</span><input id="pal-poly-sides" type="number" step="1" min="3" max="12" value="${sk.polySides}" /></label>
              </div>
            </div>

            <div id="sk-sel-props" class="cad-inspector"></div>

            <div class="cad-tree-header">
              <strong>🔗 ${L("Restricciones y Cotas", "Constraints & Dims")}</strong>
            </div>
            <div id="sk-con-list" class="cad-feature-tree"></div>
          </div>
        </div>
      </div>
    `;

    canvas = container.querySelector("#fusion-sketch-canvas");
    ctx = canvas.getContext("2d");
    const coordPill = container.querySelector("#sk-coord-pill");

    function setTool(newTool) {
      sk.tool = newTool;
      sk.pickFirst = null;
      sk.lineAnchorId = null;
      sk.lineAnchorPt = null;
      sk.dragStartSnap = null;
      sk.dragCurSnap = null;
      sk.arcStepPts = [];
      container.querySelectorAll("[data-sktool]").forEach((b) =>
        b.classList.toggle("active", b.dataset.sktool === sk.tool)
      );
      canvas.style.cursor = sk.tool === "select" ? "default" : "crosshair";
      updateStatusBar();
      drawCanvas();
    }

    container.querySelectorAll("[data-sktool]").forEach((b) => {
      b.addEventListener("click", () => setTool(b.dataset.sktool));
    });
    container.querySelector("#sk-plane-sel").addEventListener("change", (e) => {
      sk.plane = e.target.value;
    });
    container.querySelector("#btn-sk-undo").addEventListener("click", () => {
      if (sk.lineAnchorPt) {
        sk.lineAnchorId = null; sk.lineAnchorPt = null; drawCanvas(); return;
      }
      if (sk.undoStack.length) {
        sk.graph = sk.undoStack.pop();
        sk.sel = null; sk.pickFirst = null;
        recompute(); renderSidePanel(); drawCanvas();
      }
    });
    container.querySelector("#btn-sk-fit").addEventListener("click", fitView);

    const btnConstr = container.querySelector("#btn-sk-constr-btn");
    const toggleConstruction = () => {
      if (sk.sel && (sk.sel.kind === "line" || sk.sel.kind === "circle")) {
        pushUndo();
        const obj = sk.sel.kind === "line" ? getLine(sk.graph, sk.sel.id) : getCircle(sk.graph, sk.sel.id);
        if (obj) obj.construction = !obj.construction;
        recompute(); renderSidePanel(); drawCanvas();
      } else {
        sk.constructionMode = !sk.constructionMode;
        btnConstr.classList.toggle("active-orange", sk.constructionMode);
      }
    };
    btnConstr.addEventListener("click", toggleConstruction);

    container.querySelector("#btn-sk-offset").addEventListener("click", () => {
      pushUndo();
      const target = sk.sel || (sk.graph.lines[0] ? { kind: "line", id: sk.graph.lines[0].id } : sk.graph.circles[0] ? { kind: "circle", id: sk.graph.circles[0].id } : null);
      if (offsetGeometry(sk.graph, target, sk.offsetMm)) {
        recompute(); renderSidePanel(); drawCanvas();
      } else {
        sk.undoStack.pop();
      }
    });

    container.querySelector("#btn-sk-mirror").addEventListener("click", () => {
      if (!sk.sel) return;
      pushUndo();
      if (mirrorGeometry(sk.graph, sk.sel, "U")) {
        recompute(); renderSidePanel(); drawCanvas();
      } else {
        sk.undoStack.pop();
      }
    });

    // Sketch Palette bindings
    container.querySelector("#pal-auto-con").addEventListener("change", (e) => { sk.autoConstraints = e.target.checked; });
    container.querySelector("#pal-snap-grid").addEventListener("change", (e) => { sk.snapToGrid = e.target.checked; });
    container.querySelector("#pal-show-con").addEventListener("change", (e) => { sk.showConstraints = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-show-dim").addEventListener("change", (e) => { sk.showDimensions = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-show-prof").addEventListener("change", (e) => { sk.showProfiles = e.target.checked; drawCanvas(); });
    container.querySelector("#pal-snap-mm").addEventListener("change", (e) => { sk.snapMm = Number(e.target.value) || 2.5; });
    container.querySelector("#pal-fillet-r").addEventListener("change", (e) => { sk.filletRadius = Math.max(0.5, Number(e.target.value) || 5); updateStatusBar(); });
    container.querySelector("#pal-offset-mm").addEventListener("change", (e) => { sk.offsetMm = Number(e.target.value) || 3; });
    container.querySelector("#pal-poly-sides").addEventListener("change", (e) => { sk.polySides = Math.max(3, Math.min(12, Number(e.target.value) || 6)); updateStatusBar(); });

    container.querySelector("#btn-sk-cancel").addEventListener("click", () => {
      unmount();
      if (onCancel) onCancel();
    });
    container.querySelector("#btn-sk-finish").addEventListener("click", () => {
      recompute();
      const entities = compileGraphToEntities(sk.graph);
      const savedGraph = cloneGraph(sk.graph);
      const plane = sk.plane || "XY";
      unmount();
      if (onFinish) onFinish(entities, plane, savedGraph);
    });

    // =====================================================================
    // INTERACCIÓN DE PUNTERO (MOUSE / TOUCH) CON AUTO-UNIÓN PUNTO Y LÍNEA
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

    function commitSnapPoint(snap) {
      // Si el snap cayó sobre un punto existente -> ¡reutilizar ese mismo vértice para unión exacta!
      if (snap.type === "coincident" && snap.ptId) {
        return getPt(sk.graph, snap.ptId);
      }
      const p = addPoint(sk.graph, snap.x, snap.y);
      if (sk.autoConstraints) {
        if (snap.type === "point_on_line" && snap.lineId) {
          addConstraint(sk.graph, { type: "point_on_line", p: p.id, line: snap.lineId });
        } else if (snap.type === "midpoint" && snap.lineId) {
          addConstraint(sk.graph, { type: "midpoint", p: p.id, line: snap.lineId });
        } else if (snap.type === "point_on_circle" && snap.circleId) {
          addConstraint(sk.graph, { type: "point_on_circle", p: p.id, circle: snap.circleId });
        }
      }
      return p;
    }

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      sk.zoom = Math.max(1.2, Math.min(20, sk.zoom * factor));
      drawCanvas();
    }, { passive: false });

    canvas.addEventListener("pointerdown", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (ev.button === 2 || ev.button === 1) {
        // Clic derecho: si estamos dibujando cadena de líneas, suelta la cadena; si no, hace Pan!
        if (sk.tool === "line" && sk.lineAnchorPt) {
          sk.lineAnchorId = null;
          sk.lineAnchorPt = null;
          updateStatusBar();
          drawCanvas();
          return;
        }
        isPanning = true;
        panStart = { x: ev.clientX - sk.panX, y: ev.clientY - sk.panY };
        return;
      }

      const raw = screenToMm(px, py);

      // 1) Clic en una cota mm para editarla al instante (en modo Select o Dim)
      if (sk.tool === "select" || sk.tool === "dim") {
        const hitDim = hitTestBoxList(dimHitBoxes, px, py);
        if (hitDim) {
          sk.sel = { kind: "constraint", id: hitDim.constraintId };
          openInlineDimEditor(hitDim.constraintId, hitDim.cx, hitDim.cy, hitDim.label, hitDim.value, hitDim.unit);
          renderSidePanel(); drawCanvas();
          return;
        }
        const hitCon = hitTestBoxList(constraintHitBoxes, px, py);
        if (hitCon) {
          sk.sel = { kind: "constraint", id: hitCon.constraintId };
          renderSidePanel(); drawCanvas();
          return;
        }
      }

      // 2) Herramientas de Restricción / Cota / Trim / Fillet
      if (sk.tool.startsWith("c_") || sk.tool === "dim" || sk.tool === "trim" || sk.tool === "fillet") {
        handleConstraintOrDimClick(raw);
        return;
      }

      const snap = findSketchSnap(sk.graph, raw.u, raw.v, sk.zoom, {
        snapToGrid: sk.snapToGrid,
        snapMm: sk.snapMm,
        anchorPt: sk.lineAnchorPt,
        excludePts: sk.lineAnchorId ? [sk.lineAnchorId] : [],
      });

      // 3) Herramienta LÍNEA (L) con auto-unión a puntos, puntos medios y líneas!
      if (sk.tool === "line") {
        if (!sk.lineAnchorPt) {
          pushUndo();
          const p0 = commitSnapPoint(snap);
          sk.lineAnchorId = p0.id;
          sk.lineAnchorPt = p0;
          recompute();
          updateStatusBar();
          renderSidePanel();
          drawCanvas();
        } else {
          if (Math.hypot(snap.x - sk.lineAnchorPt.x, snap.y - sk.lineAnchorPt.y) < 0.3) return;
          pushUndo();
          const snappedToExisting = snap.type === "coincident" || snap.type === "point_on_line" || snap.type === "midpoint";
          const p1 = commitSnapPoint(snap);
          const newLine = addLine(sk.graph, sk.lineAnchorId, p1.id, sk.constructionMode);
          if (newLine && sk.autoConstraints && snap.inferHV) {
            addConstraint(sk.graph, { type: snap.inferHV, line: newLine.id });
          }
          // Si tocó un punto existente que cierra un bucle o tocó otra línea -> continuar o soltar inteligentemente
          if (snappedToExisting && snap.type !== "point_on_line") {
            sk.lineAnchorId = null;
            sk.lineAnchorPt = null;
          } else {
            sk.lineAnchorId = p1.id;
            sk.lineAnchorPt = p1;
          }
          recompute();
          updateStatusBar();
          renderSidePanel();
          drawCanvas();
        }
        return;
      }

      // 4) Herramienta ARCO 3 PUNTOS (A)
      if (sk.tool === "arc") {
        sk.arcStepPts.push({ x: snap.x, y: snap.y, snap });
        if (sk.arcStepPts.length === 3) {
          const [s0, s1, s2] = sk.arcStepPts;
          // Calcular circuncentro de 3 puntos (inicio, fin, paso)
          const ax = s0.x, ay = s0.y, bx = s1.x, by = s1.y, cx = s2.x, cy = s2.y;
          const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
          if (Math.abs(D) > 1e-4) {
            const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
            const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
            pushUndo();
            const pA = commitSnapPoint(s0.snap);
            const pB = commitSnapPoint(s1.snap);
            const pC = addPoint(sk.graph, ux, uy);
            // Determinar sentido CCW comprobando si s2 cae en el arco CCW de pA -> pB
            const a0 = Math.atan2(pA.y - uy, pA.x - ux);
            const a1 = Math.atan2(pB.y - uy, pB.x - ux);
            const am = Math.atan2(cy - uy, cx - ux);
            const norm = (v) => ((v % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const ccw = norm(am - a0) < norm(a1 - a0);
            addArc(sk.graph, pC.id, pA.id, pB.id, ccw, sk.constructionMode);
            recompute(); renderSidePanel();
          }
          sk.arcStepPts = [];
        }
        updateStatusBar(); drawCanvas();
        return;
      }

      // 5) Herramienta SELECCIONAR / MOVER (V) con resolución de restricciones en vivo!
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
          }
          renderSidePanel(); drawCanvas();
        } else {
          sk.sel = null;
          renderSidePanel(); drawCanvas();
        }
        return;
      }

      // 6) Herramientas de arrastre: Rect, Circle, Slot, Polygon
      sk.dragStartSnap = snap;
      sk.dragCurSnap = snap;
      drawCanvas();
    });

    canvas.addEventListener("pointermove", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (isPanning && panStart) {
        sk.panX = ev.clientX - panStart.x;
        sk.panY = ev.clientY - panStart.y;
        drawCanvas();
        return;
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

      const snapTag = snap.glyph ? ` · ${snap.glyph}` : "";
      coordPill.textContent = `U: ${snap.x.toFixed(1)} mm · V: ${snap.y.toFixed(1)} mm${snapTag}`;

      if (sk.dragging) {
        const du = raw.u - sk.dragging.startRaw.u;
        const dv = raw.v - sk.dragging.startRaw.v;
        const pinned = [];
        for (const [pid, ox, oy] of sk.dragging.orig) {
          const p = getPt(sk.graph, pid);
          if (!p || p.fixed) continue;
          if (sk.dragging.kind === "point" && (snap.type === "coincident" || snap.type === "point_on_line" || snap.type === "midpoint")) {
            p.x = snap.x; p.y = snap.y;
          } else {
            p.x = ox + du; p.y = oy + dv;
          }
          pinned.push(pid);
        }
        recompute(pinned);
        drawCanvas();
        return;
      }

      if (sk.dragStartSnap) {
        sk.dragCurSnap = snap;
      }
      drawCanvas();
    });

    const endPointer = () => {
      isPanning = false;
      if (sk.dragging) {
        // Si arrastramos un punto justo encima de otro punto o línea -> ¡Auto-unir con Coincidente!
        if (sk.dragging.kind === "point" && sk.autoConstraints && sk.hoverSnap) {
          const pid = sk.dragging.id;
          if (sk.hoverSnap.type === "coincident" && sk.hoverSnap.ptId && sk.hoverSnap.ptId !== pid) {
            addConstraint(sk.graph, { type: "coincident", a: pid, b: sk.hoverSnap.ptId });
          } else if (sk.hoverSnap.type === "point_on_line" && sk.hoverSnap.lineId) {
            addConstraint(sk.graph, { type: "point_on_line", p: pid, line: sk.hoverSnap.lineId });
          } else if (sk.hoverSnap.type === "midpoint" && sk.hoverSnap.lineId) {
            addConstraint(sk.graph, { type: "midpoint", p: pid, line: sk.hoverSnap.lineId });
          }
        }
        sk.dragging = null;
        recompute();
        renderSidePanel();
        drawCanvas();
      }

      if (sk.dragStartSnap && sk.dragCurSnap) {
        const a = sk.dragStartSnap, b = sk.dragCurSnap;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist >= 1.5) {
          pushUndo();
          if (sk.tool === "rect") {
            const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
            const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
            if (x1 - x0 >= 1 && y1 - y0 >= 1) {
              const r = addConstrainedRect(sk.graph, x0, y0, x1, y1, sk.constructionMode);
              sk.sel = { kind: "line", id: r.lines[0].id };
            }
          } else if (sk.tool === "circle") {
            const pc = commitSnapPoint(a);
            const cir = addCircle(sk.graph, pc.id, dist, sk.constructionMode, "auto");
            sk.sel = { kind: "circle", id: cir.id };
          } else if (sk.tool === "slot") {
            const p1 = commitSnapPoint(a), p2 = commitSnapPoint(b);
            const s = addSlot(sk.graph, p1.id, p2.id, 3, sk.constructionMode, "auto");
            sk.sel = { kind: "slot", id: s.id };
          } else if (sk.tool === "polygon") {
            const res = addRegularPolygon(sk.graph, a.x, a.y, dist, sk.polySides, 0, sk.constructionMode);
            sk.sel = { kind: "line", id: res.lines[0].id };
          }
          recompute();
          renderSidePanel();
        }
        sk.dragStartSnap = null;
        sk.dragCurSnap = null;
        drawCanvas();
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointerleave", () => { isPanning = false; });

    // Atajos oficiales de Autodesk Fusion 360 (V, L, R, C, A, S, P, D, T, X, Del, Esc)
    keyHandler = (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) return;
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "l") setTool("line");
      else if (k === "r") setTool("rect");
      else if (k === "c") setTool("circle");
      else if (k === "a") setTool("arc");
      else if (k === "s") setTool("slot");
      else if (k === "p") setTool("polygon");
      else if (k === "d") setTool("dim");
      else if (k === "t") setTool("trim");
      else if (k === "x") toggleConstruction();
      else if (k === "o") container.querySelector("#btn-sk-offset")?.click();
      else if (k === "escape") {
        sk.lineAnchorId = null; sk.lineAnchorPt = null;
        sk.pickFirst = null; sk.dragStartSnap = null; sk.arcStepPts = [];
        closeInlineDimEditor();
        setTool("select");
      } else if ((k === "delete" || k === "backspace") && sk.sel) {
        pushUndo();
        if (sk.sel.kind === "line") deleteLine(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "circle") deleteCircle(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "arc") deleteArc(sk.graph, sk.sel.id);
        else if (sk.sel.kind === "slot") deleteSlot(sk.graph, sk.sel.id);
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

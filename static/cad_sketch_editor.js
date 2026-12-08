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

import * as THREE from "./vendor/three.module.min.js";
import { cadIcon } from "./cad_icons.js?v=22";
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
} from "./cad_sketch_solver.js?v=22";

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
    multiSel: [],
    pickFirst: null,
    orbitMode: false,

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

  // Motor Three.js 3D integrado dentro de Boceto (¡Sólido 3D real visible + Órbita 3D libre como Fusion 360!)
  let sk3d = null;
  const _ray3 = new THREE.Raycaster();
  const _v3Tmp = new THREE.Vector3();
  const _hit3Tmp = new THREE.Vector3();

  function buildSketchPlaneFrame(plane, originCad) {
    const sx = Number(originCad?.x) || 0;
    const sy = Number(originCad?.y) || 0;
    const sz = Number(originCad?.z) || 0;
    const origin = new THREE.Vector3(sx, sz, -sy);
    let axisU, axisV, axisN;
    const pl = String(plane || "XY").toUpperCase();
    if (pl === "XZ") {
      axisU = new THREE.Vector3(1, 0, 0);
      axisV = new THREE.Vector3(0, 1, 0);
      axisN = new THREE.Vector3(0, 0, 1);
    } else if (pl === "YZ") {
      axisU = new THREE.Vector3(0, 0, -1);
      axisV = new THREE.Vector3(0, 1, 0);
      axisN = new THREE.Vector3(1, 0, 0);
    } else {
      axisU = new THREE.Vector3(1, 0, 0);
      axisV = new THREE.Vector3(0, 0, -1);
      axisN = new THREE.Vector3(0, 1, 0);
    }
    const plane3D = new THREE.Plane().setFromNormalAndCoplanarPoint(axisN, origin);
    return { plane: pl, origin, axisU, axisV, axisN, plane3D };
  }

  function sketchToWorld3(u, v) {
    if (!sk3d) return new THREE.Vector3(u, 0, -v);
    return sk3d.frame.origin
      .clone()
      .addScaledVector(sk3d.frame.axisU, u)
      .addScaledVector(sk3d.frame.axisV, v);
  }

  function world3ToSketchUV(pt3) {
    if (!sk3d) return { u: pt3.x, v: -pt3.z };
    const d = _v3Tmp.copy(pt3).sub(sk3d.frame.origin);
    return { u: d.dot(sk3d.frame.axisU), v: d.dot(sk3d.frame.axisV) };
  }

  function rebuildSketch3DGrid() {
    if (!sk3d || !sk3d.gridGroup) return;
    while (sk3d.gridGroup.children.length) {
      const ch = sk3d.gridGroup.children[0];
      sk3d.gridGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
    const { origin, axisU, axisV, axisN } = sk3d.frame;
    const basis = new THREE.Matrix4().makeBasis(axisU, axisN, axisV.clone().negate());
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);

    // Rejilla milimétrica 3D translúcida pegada al plano del boceto
    const grid = new THREE.GridHelper(160, 32, 0x94b8e6, 0xd8e5f7);
    grid.position.copy(origin).addScaledVector(axisN, 0.06);
    grid.quaternion.copy(q);
    if (Array.isArray(grid.material)) {
      grid.material.forEach((m) => { m.transparent = true; m.opacity = 0.30; m.depthWrite = false; });
    } else if (grid.material) {
      grid.material.transparent = true; grid.material.opacity = 0.30; grid.material.depthWrite = false;
    }
    sk3d.gridGroup.add(grid);

    // Marco sutil del plano del boceto
    const plGeom = new THREE.PlaneGeometry(160, 160);
    const plMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false });
    const plMesh = new THREE.Mesh(plGeom, plMat);
    plMesh.position.copy(origin).addScaledVector(axisN, 0.04);
    const plBasis = new THREE.Matrix4().makeBasis(axisU, axisV, axisN);
    plMesh.quaternion.setFromRotationMatrix(plBasis);
    sk3d.gridGroup.add(plMesh);
  }

  function update3DCameraAndRender() {
    if (!sk3d || !canvas) return;
    const { camera, renderer, scene, target, theta, phi, radius } = sk3d;
    const sinP = Math.sin(phi), cosP = Math.cos(phi);
    camera.position.set(
      target.x + radius * sinP * Math.sin(theta),
      target.y + radius * cosP,
      target.z + radius * sinP * Math.cos(theta)
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    // Calcular zoom efectivo (px/mm en el origen del boceto) para snaps y tolerancias exactas
    const p0 = mmToScreen(0, 0);
    const pU = mmToScreen(10, 0);
    const pV = mmToScreen(0, 10);
    const pxPerMm = Math.max(0.8, 0.5 * (Math.hypot(pU.x - p0.x, pU.y - p0.y) + Math.hypot(pV.x - p0.x, pV.y - p0.y)) / 10);
    sk.zoom = pxPerMm;

    if (sk3d.bodiesGroup) sk3d.bodiesGroup.visible = !!sk.show3DBackdrop;
    renderer.render(scene, camera);
    drawCanvas();
  }

  function setSketchCameraPreset(mode = "lookat", distOverride = null) {
    if (!sk3d) return;
    const pl = sk3d.frame.plane;
    sk3d.target.copy(sk3d.frame.origin);
    if (distOverride !== null) sk3d.radius = distOverride;
    if (mode === "iso") {
      sk3d.theta = 0.72; sk3d.phi = 0.94;
    } else if (mode === "top" || (mode === "lookat" && pl === "XY")) {
      sk3d.theta = 0.0; sk3d.phi = 0.0025;
    } else if (mode === "front" || (mode === "lookat" && pl === "XZ")) {
      sk3d.theta = 0.0; sk3d.phi = Math.PI * 0.5;
    } else if (mode === "right" || (mode === "lookat" && pl === "YZ")) {
      sk3d.theta = Math.PI * 0.5; sk3d.phi = Math.PI * 0.5;
    }
    update3DCameraAndRender();
  }

  function disposeSketch3D() {
    if (!sk3d) return;
    if (sk3d.resizeObs) { sk3d.resizeObs.disconnect(); sk3d.resizeObs = null; }
    if (sk3d.renderer) { sk3d.renderer.dispose(); sk3d.renderer = null; }
    sk3d = null;
  }

  function initSketch3D(canvas3dEl, wrapEl) {
    disposeSketch3D();
    const w = Math.max(300, wrapEl.clientWidth || 760);
    const h = Math.max(240, wrapEl.clientHeight || 520);
    canvas.width = w;
    canvas.height = h;

    wrapEl.dataset.env = sk.backdrop3D?.environment || "photobooth";
    const scene = new THREE.Scene();
    scene.background = null;
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 2500);
    const renderer = new THREE.WebGLRenderer({ canvas: canvas3dEl, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x64748b, 1.05));
    const dl1 = new THREE.DirectionalLight(0xfffdf8, 1.10); dl1.position.set(130, 210, 145); scene.add(dl1);
    const dl2 = new THREE.DirectionalLight(0xe0f2fe, 0.56); dl2.position.set(-140, 95, -90); scene.add(dl2);
    const dl3 = new THREE.DirectionalLight(0xffffff, 0.44); dl3.position.set(-40, 140, -170); scene.add(dl3);

    const bodiesGroup = new THREE.Group();
    scene.add(bodiesGroup);
    const gridGroup = new THREE.Group();
    scene.add(gridGroup);

    // Montar los SÓLIDOS 3D REALES (con iluminación, color y aristas) desde el espacio de modelado!
    if (sk.backdrop3D?.meshes3D?.length) {
      for (const m of sk.backdrop3D.meshes3D) {
        bodiesGroup.add(m);
      }
    }

    const originCad = sk.backdrop3D?.originCad || {
      x: Number(sk.feature?.x) || 0,
      y: Number(sk.feature?.y) || 0,
      z: Number(sk.feature?.z) || 0,
    };
    const frame = buildSketchPlaneFrame(sk.plane, originCad);

    sk3d = {
      scene, camera, renderer, bodiesGroup, gridGroup, frame,
      target: frame.origin.clone(),
      theta: 0.0,
      phi: frame.plane === "XY" ? 0.0025 : Math.PI * 0.5,
      radius: 135,
      resizeObs: null,
    };
    rebuildSketch3DGrid();

    sk3d.resizeObs = new ResizeObserver(() => {
      if (!sk3d || !canvas) return;
      const nw = wrapEl.clientWidth, nh = wrapEl.clientHeight;
      if (nw > 40 && nh > 40) {
        canvas.width = nw;
        canvas.height = nh;
        sk3d.camera.aspect = nw / nh;
        sk3d.camera.updateProjectionMatrix();
        sk3d.renderer.setSize(nw, nh, false);
        update3DCameraAndRender();
      }
    });
    sk3d.resizeObs.observe(wrapEl);
  }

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
    sk.multiSel = [];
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
    sk.multiSel = [];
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
    if (sk3d && canvas) {
      const ndcX = (px / Math.max(1, canvas.width)) * 2 - 1;
      const ndcY = -(py / Math.max(1, canvas.height)) * 2 + 1;
      _ray3.setFromCamera(new THREE.Vector2(ndcX, ndcY), sk3d.camera);
      if (_ray3.ray.intersectPlane(sk3d.frame.plane3D, _hit3Tmp)) {
        return world3ToSketchUV(_hit3Tmp);
      }
    }
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return { u: (px - cx) / sk.zoom, v: (cy - py) / sk.zoom };
  }

  function mmToScreen(u, v) {
    if (sk3d && canvas) {
      const p3 = sketchToWorld3(u, v).project(sk3d.camera);
      return {
        x: (p3.x * 0.5 + 0.5) * canvas.width,
        y: (-p3.y * 0.5 + 0.5) * canvas.height,
        behind: p3.z > 1.0,
      };
    }
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return { x: cx + u * sk.zoom, y: cy - v * sk.zoom, behind: false };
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
    if (sk3d) {
      const fovRad = THREE.MathUtils.degToRad(sk3d.camera.fov);
      const dist = Math.max(75, Math.min(340, (maxR * 2.25) / Math.tan(fovRad * 0.5)));
      setSketchCameraPreset("lookat", dist);
      return;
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

  function sampleCircle2D(cx, cy, r, segs = 48) {
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return pts;
  }

  function sampleSlot2D(a, b, r, arcSegs = 12) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const ang = Math.atan2(dy, dx);
    const pts = [];
    for (let i = 0; i <= arcSegs; i++) {
      const th = ang - Math.PI * 0.5 + (i / arcSegs) * Math.PI;
      pts.push([b.x + Math.cos(th) * r, b.y + Math.sin(th) * r]);
    }
    for (let i = 0; i <= arcSegs; i++) {
      const th = ang + Math.PI * 0.5 + (i / arcSegs) * Math.PI;
      pts.push([a.x + Math.cos(th) * r, a.y + Math.sin(th) * r]);
    }
    return pts;
  }

  function traceLoop2D(pts, close = true) {
    if (!pts || pts.length < 2) return false;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const sp = mmToScreen(pts[i][0], pts[i][1]);
      if (i === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    }
    if (close) ctx.closePath();
    return true;
  }

  function drawCanvas() {
    if (!canvas || !ctx) return;
    dimHitBoxes = [];
    constraintHitBoxes = [];
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!sk3d) {
      ctx.fillStyle = "#f8fbff";
      ctx.fillRect(0, 0, W, H);
    }

    // 1) Rejilla 2D solo si no hay visor 3D (con sk3d la rejilla es 3D real sobre el plano del cuerpo!)
    if (!sk3d) {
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
    }

    // 2) Resaltado proyectable de aristas del sólido 3D (cuando la herramienta Proyectar (P) está activa!)
    if (sk.show3DBackdrop && sk.backdrop3D?.bodies?.length) {
      for (let bIdx = 0; bIdx < sk.backdrop3D.bodies.length; bIdx++) {
        const b = sk.backdrop3D.bodies[bIdx];
        ctx.save();
        if (!sk3d) {
          for (const poly of b.polys || []) {
            if (poly.length < 3) continue;
            traceLoop2D(poly, true);
            ctx.fillStyle = b.isOnFace ? "rgba(100, 116, 139, 0.22)" : "rgba(148, 163, 184, 0.12)";
            ctx.fill();
          }
        }
        // Aristas proyectables del sólido 3D (en modo 3D se resaltan al usar Proyectar P!)
        if (sk.tool === "project" || !sk3d) {
          (b.edges || []).forEach((e, eIdx) => {
            const isProjHov = sk.tool === "project" && sk.hoverProjTarget?.kind === "edge" && sk.hoverProjTarget.bodyIdx === bIdx && sk.hoverProjTarget.itemIdx === eIdx;
            const s1 = mmToScreen(e[0], e[1]), s2 = mmToScreen(e[2], e[3]);
            ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y);
            ctx.strokeStyle = isProjHov ? "#9333ea" : sk.tool === "project" ? "rgba(147, 51, 234, 0.35)" : b.isOnFace ? "#475569" : "#94a3b8";
            ctx.lineWidth = isProjHov ? 4.0 : sk.tool === "project" ? 1.6 : b.isOnFace ? 1.7 : 1.1;
            ctx.stroke();
          });
          (b.circles || []).forEach((c, cIdx) => {
            const isProjHov = sk.tool === "project" && sk.hoverProjTarget?.kind === "circle" && sk.hoverProjTarget.bodyIdx === bIdx && sk.hoverProjTarget.itemIdx === cIdx;
            traceLoop2D(sampleCircle2D(c.cx, c.cy, c.r, 48), true);
            ctx.strokeStyle = isProjHov ? "#9333ea" : sk.tool === "project" ? "rgba(147, 51, 234, 0.35)" : b.isOnFace ? "#475569" : "#94a3b8";
            ctx.lineWidth = isProjHov ? 4.0 : sk.tool === "project" ? 1.6 : b.isOnFace ? 1.7 : 1.1;
            ctx.stroke();
          });
        }
        ctx.restore();
      }
    }

    // 3) Ejes de Origen proyectados en 3D sobre el plano del boceto
    const origin = mmToScreen(0, 0);
    const uNeg = mmToScreen(-80, 0), uPos = mmToScreen(80, 0);
    const vNeg = mmToScreen(0, -80), vPos = mmToScreen(0, 80);
    ctx.strokeStyle = "rgba(239, 68, 68, 0.75)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(uNeg.x, uNeg.y); ctx.lineTo(uPos.x, uPos.y); ctx.stroke();

    const isRev = String(sk.feature?.mode_3d || "").toLowerCase() === "revolve";
    ctx.save();
    ctx.strokeStyle = isRev ? "#2563eb" : "rgba(34, 197, 94, 0.78)";
    ctx.lineWidth = isRev ? 2.4 : 1.4;
    if (isRev) ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(vNeg.x, vNeg.y); ctx.lineTo(vPos.x, vPos.y); ctx.stroke();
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
        traceLoop2D(pts, true);
        ctx.fillStyle = prof.role === "hole" ? "rgba(255,255,255,0.45)" : "rgba(59, 130, 246, 0.24)";
        ctx.fill();
        ctx.restore();
      }
    }

    const isHighlighted = (kind, id) =>
      (sk.sel && sk.sel.kind === kind && sk.sel.id === id) ||
      (sk.multiSel || []).some((m) => m.kind === kind && m.id === id) ||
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

    // 8) Círculos (proyectados en perspectiva 3D real!)
    for (const c of sk.graph.circles) {
      const pc = getPt(sk.graph, c.center);
      if (!pc) continue;
      const sel = isHighlighted("circle", c.id);
      const isDimHover = sk.tool === "dim" && sk.hoverHit?.kind === "circle" && sk.hoverHit.id === c.id;
      const prof = sk.profiles.find((p) => p.id === c.id);
      const isHole = prof?.role === "hole";
      ctx.save();
      traceLoop2D(sampleCircle2D(pc.x, pc.y, c.r, 48), true);
      if (c.construction) ctx.setLineDash([7, 4]);
      else if (isHole && !c.projected) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : isDimHover ? "#0ea5e9" : c.projected ? "#9333ea" : c.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel || isDimHover ? 3.4 : c.projected ? 2.6 : 2.3;
      ctx.stroke();
      ctx.restore();
      if (isDimHover) {
        const sTop = mmToScreen(pc.x, pc.y + c.r);
        drawPill(sTop.x, sTop.y - 14, `Ø ${(c.r * 2).toFixed(1)} mm`, "#0284c7");
      }
    }

    // 9) Ranuras (proyectadas en perspectiva 3D real!)
    for (const s of sk.graph.slots) {
      const a = getPt(sk.graph, s.p1), b = getPt(sk.graph, s.p2);
      if (!a || !b) continue;
      const sel = isHighlighted("slot", s.id);
      const prof = sk.profiles.find((p) => p.id === s.id);
      const isHole = prof?.role === "hole";
      ctx.save();
      traceLoop2D(sampleSlot2D(a, b, s.r, 12), true);
      if (s.construction) ctx.setLineDash([7, 4]); else if (isHole) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = sel ? "#f59e0b" : s.construction ? "#f97316" : isHole ? "#e11d48" : "#1d4ed8";
      ctx.lineWidth = sel ? 3.2 : 2.2;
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
      const sMid = mmToScreen(0.5 * (a.x + b.x), 0.5 * (a.y + b.y));
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 3]);
      if (sk.tool === "rect") {
        traceLoop2D([[a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y]], true);
        ctx.fill(); ctx.stroke(); ctx.restore();
        const sTop = mmToScreen(0.5 * (a.x + b.x), Math.max(a.y, b.y));
        drawPill(sTop.x, sTop.y - 14, `${Math.abs(b.x - a.x).toFixed(1)} × ${Math.abs(b.y - a.y).toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "circle") {
        const rMm = Math.hypot(b.x - a.x, b.y - a.y);
        traceLoop2D(sampleCircle2D(a.x, a.y, rMm, 44), true);
        ctx.fill(); ctx.stroke(); ctx.restore();
        const sTop = mmToScreen(a.x, a.y + rMm);
        drawPill(sTop.x, sTop.y - 14, `Ø ${(rMm * 2).toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "slot") {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        traceLoop2D(sampleSlot2D(a, b, 3, 10), true);
        ctx.fill(); ctx.stroke(); ctx.restore();
        drawPill(sMid.x, sMid.y - 18, `L ${len.toFixed(1)} mm`, "#2563eb");
      } else if (sk.tool === "polygon") {
        const ap = Math.max(2, Math.hypot(b.x - a.x, b.y - a.y));
        const n = sk.polySides || 6;
        const rad = ap / Math.cos(Math.PI / n);
        const pts = [];
        for (let k = 0; k < n; k++) {
          const th = (k + 0.5) * ((Math.PI * 2) / n);
          pts.push([a.x + rad * Math.cos(th), a.y + rad * Math.sin(th)]);
        }
        traceLoop2D(pts, true);
        ctx.fill(); ctx.stroke(); ctx.restore();
        const sTop = mmToScreen(a.x, a.y + rad);
        drawPill(sTop.x, sTop.y - 14, `${n}L Ø ${(ap * 2).toFixed(1)}`, "#2563eb");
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
    if (t === "select") return L("Selec (V): Arrastra fondo o clic der. = Orbitar 3D · Ctrl+Clic = Selección múltiple · Esc = Solo Seleccionar", "Select (V): Drag background or right-drag = 3D Orbit · Ctrl+Click = Multi-select · Esc = Select only");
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
      // Si ya hay múltiples entidades seleccionadas con Ctrl+Clic y el usuario toca una línea de espejo, reflejar TODAS!
      if (!sk.pickFirst && sk.multiSel.length > 1 && hit.kind === "line") {
        const targets = sk.multiSel.filter((m) => !(m.kind === "line" && m.id === hit.id) && m.kind !== "point");
        if (targets.length) {
          pushUndo();
          let anyOk = false;
          for (const it of targets) { if (mirrorGeometry(sk.graph, it, hit.id)) anyOk = true; }
          if (anyOk) { recompute(); renderSidePanel(); }
          else sk.undoStack.pop();
          drawCanvas();
          return;
        }
      }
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

    if (sk.multiSel.length > 1) {
      const cnt = sk.multiSel.length;
      propEl.innerHTML = `
        <div class="sk-prop-head">
          <strong>✅ ${cnt} ${L("elementos seleccionados (Ctrl+Clic)", "items selected (Ctrl+Click)")}</strong>
          <button type="button" id="sk-ms-clear" class="st-tool-chip">✕</button>
        </div>
        <div class="cad-quick-row" style="grid-template-columns:repeat(3,1fr);margin-top:6px">
          <button type="button" id="sk-ms-const">Constr. (X)</button>
          <button type="button" id="sk-ms-equal">${L("Igual (=)", "Equal (=)")}</button>
          <button type="button" id="sk-ms-del" style="color:#e11d48">${L("Borrar", "Delete")}</button>
        </div>`;
      propEl.querySelector("#sk-ms-clear").addEventListener("click", () => { sk.multiSel = []; sk.sel = null; renderSidePanel(); drawCanvas(); });
      propEl.querySelector("#sk-ms-const").addEventListener("click", () => {
        pushUndo();
        for (const it of sk.multiSel) {
          const obj = it.kind === "line" ? getLine(sk.graph, it.id) : it.kind === "circle" ? getCircle(sk.graph, it.id) : it.kind === "spline" ? (sk.graph.splines || []).find((x) => x.id === it.id) : null;
          if (obj) obj.construction = !obj.construction;
        }
        recompute(); renderSidePanel(); drawCanvas();
      });
      propEl.querySelector("#sk-ms-equal").addEventListener("click", () => {
        const lines = sk.multiSel.filter((x) => x.kind === "line");
        const circs = sk.multiSel.filter((x) => x.kind === "circle");
        if (lines.length >= 2) {
          pushUndo();
          for (let i = 1; i < lines.length; i++) addConstraint(sk.graph, { type: "equal", kind: "line", a: lines[0].id, b: lines[i].id });
          recompute(); renderSidePanel(); drawCanvas();
        } else if (circs.length >= 2) {
          pushUndo();
          for (let i = 1; i < circs.length; i++) addConstraint(sk.graph, { type: "equal", kind: "circle", a: circs[0].id, b: circs[i].id });
          recompute(); renderSidePanel(); drawCanvas();
        }
      });
      propEl.querySelector("#sk-ms-del").addEventListener("click", () => {
        pushUndo();
        for (const it of sk.multiSel) {
          if (it.kind === "line") deleteLine(sk.graph, it.id);
          else if (it.kind === "circle") deleteCircle(sk.graph, it.id);
          else if (it.kind === "arc") deleteArc(sk.graph, it.id);
          else if (it.kind === "slot") deleteSlot(sk.graph, it.id);
          else if (it.kind === "spline") deleteSpline(sk.graph, it.id);
          else if (it.kind === "constraint") sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== it.id);
        }
        sk.multiSel = []; sk.sel = null;
        recompute(); renderSidePanel(); drawCanvas();
      });
    } else if (!sk.sel) {
      propEl.innerHTML = `<div class="empty-mini" style="padding:8px">${L("Clic en un elemento (Ctrl+Clic = múltiple) · Arrastra fondo o clic derecho para orbitar 3D.", "Click any item (Ctrl+Click = multi) · Drag background or right-drag to orbit 3D.")}</div>`;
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
    sk.multiSel = [];
    sk.pickFirst = null;
    sk.orbitMode = false;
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
            <div id="sk-canvas-wrap" class="sk-canvas-wrap sk-3d-wrap">
              <canvas id="fusion-sketch-3d-canvas" class="sk-3d-canvas"></canvas>
              <canvas id="fusion-sketch-canvas" class="sk-2d-overlay" width="760" height="520"></canvas>
              <div class="cad-cam-bar sk-cam-bar">
                <button type="button" data-sk-cam="lookat" title="${L("Alinear perpendicular al plano del boceto", "Look perpendicular at sketch plane")}">👁️ ${L("Plano", "Look At")}</button>
                <button type="button" data-sk-cam="iso">Iso</button>
                <button type="button" data-sk-cam="top">${L("Sup.", "Top")}</button>
                <button type="button" data-sk-cam="front">${L("Frente", "Front")}</button>
                <button type="button" data-sk-cam="right">${L("Der.", "Right")}</button>
                <button type="button" id="btn-sk-orbit-toggle" title="${L("Activar/desactivar órbita 3D con clic izquierdo", "Toggle left-drag 3D orbit")}">🔄 ${L("Orbitar", "Orbit")}</button>
              </div>
              <div id="sk-dim-popup" class="sk-dim-popup hidden"></div>
              <div id="sk-coord-pill" class="sk-coord-pill">U: 0.0 mm · V: 0.0 mm</div>
            </div>
            <div class="cad-legend">
              <span>🔄 ${L("Arrastra clic der. (o fondo en Selec) = Orbitar 3D · Rueda = Zoom · Ctrl+Clic = Múltiple · Esc = Solo Seleccionar", "Right-drag (or Select bg drag) = 3D Orbit · Scroll = Zoom · Ctrl+Click = Multi · Esc = Select only")}</span>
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
    const canvas3d = container.querySelector("#fusion-sketch-3d-canvas");
    const wrapEl = container.querySelector("#sk-canvas-wrap");
    const coordPill = container.querySelector("#sk-coord-pill");
    const btnOrbit = container.querySelector("#btn-sk-orbit-toggle");

    initSketch3D(canvas3d, wrapEl);

    function setOrbitMode(on) {
      sk.orbitMode = !!on;
      btnOrbit?.classList.toggle("active", sk.orbitMode);
      canvas.style.cursor = sk.orbitMode ? "grab" : sk.tool === "select" ? "default" : "crosshair";
    }

    container.querySelectorAll("[data-sk-cam]").forEach((b) =>
      b.addEventListener("click", () => setSketchCameraPreset(b.dataset.skCam))
    );
    btnOrbit?.addEventListener("click", () => setOrbitMode(!sk.orbitMode));

    function tryApplyConstraintToMultiSel(conTool) {
      const ms = sk.multiSel || [];
      if (ms.length < 1) return false;
      if (conTool === "c_hv") {
        const lines = ms.filter((x) => x.kind === "line");
        if (!lines.length) return false;
        pushUndo();
        for (const it of lines) {
          const l = getLine(sk.graph, it.id);
          if (!l) continue;
          const a = getPt(sk.graph, l.p1), b = getPt(sk.graph, l.p2);
          if (a && b) addConstraint(sk.graph, { type: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "horizontal" : "vertical", line: l.id });
        }
        recompute(); renderSidePanel(); drawCanvas();
        return true;
      }
      if (conTool === "c_fix") {
        const pts = ms.filter((x) => x.kind === "point");
        if (!pts.length) return false;
        pushUndo();
        for (const it of pts) {
          const p = getPt(sk.graph, it.id);
          if (p) addConstraint(sk.graph, { type: "fix", p: p.id, x: p.x, y: p.y });
        }
        recompute(); renderSidePanel(); drawCanvas();
        return true;
      }
      if (ms.length >= 2) {
        const [a, b] = ms;
        if (conTool === "c_parallel" && a.kind === "line" && b.kind === "line") {
          pushUndo(); addConstraint(sk.graph, { type: "parallel", l1: a.id, l2: b.id }); recompute(); renderSidePanel(); drawCanvas(); return true;
        }
        if (conTool === "c_perp" && a.kind === "line" && b.kind === "line") {
          pushUndo(); addConstraint(sk.graph, { type: "perpendicular", l1: a.id, l2: b.id }); recompute(); renderSidePanel(); drawCanvas(); return true;
        }
        if (conTool === "c_equal" && a.kind === b.kind && (a.kind === "line" || a.kind === "circle")) {
          pushUndo(); addConstraint(sk.graph, { type: "equal", kind: a.kind, a: a.id, b: b.id }); recompute(); renderSidePanel(); drawCanvas(); return true;
        }
        if (conTool === "c_concentric" && a.kind === "circle" && b.kind === "circle") {
          pushUndo(); addConstraint(sk.graph, { type: "concentric", c1: a.id, c2: b.id }); recompute(); renderSidePanel(); drawCanvas(); return true;
        }
        if (conTool === "c_coincident" && a.kind === "point" && b.kind === "point") {
          pushUndo(); addConstraint(sk.graph, { type: "coincident", a: a.id, b: b.id }); recompute(); renderSidePanel(); drawCanvas(); return true;
        }
      }
      return false;
    }

    function setTool(newTool) {
      if (sk.tool === "spline" && sk.splineDraftIds.length >= 2) finishSplineDraft(false);
      if (newTool.startsWith("c_") && tryApplyConstraintToMultiSel(newTool)) return;
      sk.orbitMode = false;
      btnOrbit?.classList.remove("active");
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
    container.querySelector("#sk-plane-sel").addEventListener("change", (e) => {
      sk.plane = e.target.value;
      if (sk3d) {
        const originCad = sk.backdrop3D?.originCad || { x: Number(sk.feature?.x) || 0, y: Number(sk.feature?.y) || 0, z: Number(sk.feature?.z) || 0 };
        sk3d.frame = buildSketchPlaneFrame(sk.plane, originCad);
        rebuildSketch3DGrid();
        setSketchCameraPreset("lookat");
      }
    });
    container.querySelector("#btn-sk-undo").addEventListener("click", doUndo);
    container.querySelector("#btn-sk-redo").addEventListener("click", doRedo);
    container.querySelector("#btn-sk-fit").addEventListener("click", fitView);
    container.querySelector("#btn-sk-finish-spline").addEventListener("click", () => finishSplineDraft(false));
    container.querySelector("#btn-sk-proj-all").addEventListener("click", projectAllFaceBodyEdges);

    const btnConstr = container.querySelector("#btn-sk-constr-btn");
    const toggleConstruction = () => {
      const targets = sk.multiSel.length ? sk.multiSel : sk.sel ? [sk.sel] : [];
      const valid = targets.filter((t) => t.kind === "line" || t.kind === "circle" || t.kind === "spline");
      if (valid.length) {
        pushUndo();
        for (const it of valid) {
          const obj = it.kind === "line" ? getLine(sk.graph, it.id) : it.kind === "circle" ? getCircle(sk.graph, it.id) : (sk.graph.splines || []).find((x) => x.id === it.id);
          if (obj) obj.construction = !obj.construction;
        }
        recompute(); renderSidePanel(); drawCanvas();
      } else {
        sk.constructionMode = !sk.constructionMode;
        btnConstr.classList.toggle("active-orange", sk.constructionMode);
      }
    };
    btnConstr.addEventListener("click", toggleConstruction);

    container.querySelector("#pal-show-3d").addEventListener("change", (e) => { sk.show3DBackdrop = e.target.checked; update3DCameraAndRender(); });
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
    // INTERACCIÓN DE PUNTERO: ÓRBITA 3D LIBRE + 2-CLICS FUSION + CTRL MÚLTIPLE
    // =====================================================================
    let camDrag = null; // { mode: "orbit"|"pan", startX, startY, lastX, lastY, moved, button, wasEmptySelect }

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
      if (sk3d) {
        const factor = e.deltaY < 0 ? 0.88 : 1.13;
        sk3d.radius = Math.max(22, Math.min(520, sk3d.radius * factor));
        update3DCameraAndRender();
      } else {
        sk.zoom = Math.max(1.2, Math.min(20, sk.zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
        drawCanvas();
      }
    }, { passive: false });

    canvas.addEventListener("pointerdown", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      // Botón derecho = Orbitar 3D (o soltar cadena si es clic corto sin arrastrar); Botón medio / Shift+Der = Pan 3D
      if (ev.button === 2 || ev.button === 1) {
        const mode = ev.button === 1 || ev.shiftKey ? "pan" : "orbit";
        camDrag = { mode, startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY, moved: false, button: ev.button, wasEmptySelect: false };
        return;
      }

      // Modo botón "🔄 Orbitar" explícito -> clic izquierdo siempre orbita 3D!
      if (sk.orbitMode) {
        camDrag = { mode: ev.shiftKey ? "pan" : "orbit", startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY, moved: false, button: 0, wasEmptySelect: false };
        return;
      }

      const raw = screenToMm(px, py);

      // 1) Editar cota o seleccionar glifo de restricción con 1 clic
      if (sk.tool === "select" || sk.tool === "dim") {
        const hitDim = hitTestBoxList(dimHitBoxes, px, py);
        if (hitDim) {
          sk.sel = { kind: "constraint", id: hitDim.constraintId };
          sk.multiSel = [sk.sel];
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
        if (hitCon) { sk.sel = { kind: "constraint", id: hitCon.constraintId }; sk.multiSel = [sk.sel]; renderSidePanel(); drawCanvas(); return; }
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

      // 6) SELECCIONAR / MOVER (V) + CTRL+CLIC MÚLTIPLE + ARRASTRAR FONDO PARA ORBITAR 3D!
      if (sk.tool === "select") {
        const hit = hitTestGeometry(raw.u, raw.v, "any");
        if (hit) {
          if (ev.ctrlKey || ev.metaKey) {
            // Ctrl+Clic: agregar o quitar de la selección múltiple!
            const idx = sk.multiSel.findIndex((m) => m.kind === hit.kind && m.id === hit.id);
            if (idx >= 0) sk.multiSel.splice(idx, 1);
            else sk.multiSel.push(hit);
            sk.sel = sk.multiSel[sk.multiSel.length - 1] || null;
            renderSidePanel(); drawCanvas();
            return;
          }
          sk.sel = hit;
          sk.multiSel = [hit];
          if (hit.kind === "point") {
            const p = getPt(sk.graph, hit.id);
            sk.dragging = { kind: "point", id: hit.id, startRaw: raw, orig: [[p.id, p.x, p.y]], moved: false };
          } else if (hit.kind === "line") {
            const l = getLine(sk.graph, hit.id);
            const p1 = getPt(sk.graph, l.p1), p2 = getPt(sk.graph, l.p2);
            sk.dragging = { kind: "line", id: hit.id, startRaw: raw, orig: [[p1.id, p1.x, p1.y], [p2.id, p2.x, p2.y]], moved: false };
          } else if (hit.kind === "circle") {
            const c = getCircle(sk.graph, hit.id);
            const pc = getPt(sk.graph, c.center);
            sk.dragging = { kind: "circle", id: hit.id, startRaw: raw, orig: [[pc.id, pc.x, pc.y]], moved: false };
          } else if (hit.kind === "slot") {
            const s = sk.graph.slots.find((x) => x.id === hit.id);
            const p1 = getPt(sk.graph, s.p1), p2 = getPt(sk.graph, s.p2);
            sk.dragging = { kind: "slot", id: hit.id, startRaw: raw, orig: [[p1.id, p1.x, p1.y], [p2.id, p2.x, p2.y]], moved: false };
          } else if (hit.kind === "spline") {
            const sp = (sk.graph.splines || []).find((x) => x.id === hit.id);
            sk.dragging = { kind: "spline", id: hit.id, startRaw: raw, orig: (sp?.pts || []).map((id) => { const p = getPt(sk.graph, id); return [id, p.x, p.y]; }), moved: false };
          }
          renderSidePanel(); drawCanvas();
        } else {
          // Clic/arrastre en espacio vacío con Selec (V) -> ¡Orbitar 3D igual que en modo modelado!
          camDrag = { mode: ev.shiftKey ? "pan" : "orbit", startX: ev.clientX, startY: ev.clientY, lastX: ev.clientX, lastY: ev.clientY, moved: false, button: 0, wasEmptySelect: !ev.ctrlKey && !ev.metaKey };
        }
        return;
      }

      // 7) CREACIÓN EN 2 CLICS (ESTILO FUSION 360) PARA RECT, CIRCLE, SLOT, POLYGON!
      if (["rect", "circle", "slot", "polygon"].includes(sk.tool)) {
        if (!sk.placeStartSnap) {
          sk.placeStartSnap = snap;
          sk.placeDownScreen = { x: ev.clientX, y: ev.clientY };
          updateStatusBar();
          drawCanvas();
        } else {
          const start = sk.placeStartSnap;
          sk.placeStartSnap = null;
          sk.placeDownScreen = null;
          commitTwoClickShape(start, snap);
          updateStatusBar();
        }
      }
    });

    canvas.addEventListener("pointermove", (ev) => {
      if (camDrag) {
        const dx = ev.clientX - camDrag.lastX;
        const dy = ev.clientY - camDrag.lastY;
        if (!camDrag.moved && Math.hypot(ev.clientX - camDrag.startX, ev.clientY - camDrag.startY) >= 4) {
          camDrag.moved = true;
        }
        camDrag.lastX = ev.clientX;
        camDrag.lastY = ev.clientY;
        if (camDrag.moved && sk3d) {
          if (camDrag.mode === "orbit") {
            sk3d.theta -= dx * 0.0085;
            sk3d.phi = Math.max(0.002, Math.min(Math.PI - 0.02, sk3d.phi - dy * 0.0085));
          } else {
            // Pan 3D perpendicular a la vista de cámara
            const panScale = sk3d.radius * 0.0014;
            const forward = new THREE.Vector3().subVectors(sk3d.target, sk3d.camera.position).normalize();
            const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
            if (right.lengthSq() < 0.01) right.set(1, 0, 0);
            const up = new THREE.Vector3().crossVectors(right, forward).normalize();
            sk3d.target.addScaledVector(right, -dx * panScale).addScaledVector(up, dy * panScale);
          }
          update3DCameraAndRender();
        }
        return;
      }

      const { px, py } = evtToCanvasXY(ev);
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
        if (!sk.dragging.moved) {
          if (Math.hypot(du, dv) < 0.25) return;
          sk.dragging.moved = true;
          pushUndo();
        }
        const pinned = [];
        for (const [pid, ox, oy] of sk.dragging.orig) {
          const p = getPt(sk.graph, pid);
          if (!p || p.fixed || p.projected) continue;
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
      if (camDrag) {
        const cd = camDrag;
        camDrag = null;
        if (!cd.moved) {
          if (cd.button === 2) {
            if (sk.tool === "line" && sk.lineAnchorPt) { sk.lineAnchorId = null; sk.lineAnchorPt = null; updateStatusBar(); drawCanvas(); return; }
            if (sk.tool === "spline" && sk.splineDraftIds.length >= 2) { finishSplineDraft(false); return; }
            if (sk.placeStartSnap) { sk.placeStartSnap = null; updateStatusBar(); drawCanvas(); return; }
          } else if (cd.wasEmptySelect) {
            sk.sel = null; sk.multiSel = []; renderSidePanel(); drawCanvas();
          }
        }
        return;
      }
      if (sk.dragging) {
        const wasMoved = sk.dragging.moved;
        if (wasMoved && sk.dragging.kind === "point" && sk.autoConstraints && sk.hoverSnap) {
          const pid = sk.dragging.id;
          if (sk.hoverSnap.type === "coincident" && sk.hoverSnap.ptId && sk.hoverSnap.ptId !== pid) addConstraint(sk.graph, { type: "coincident", a: pid, b: sk.hoverSnap.ptId });
          else if (sk.hoverSnap.type === "point_on_line" && sk.hoverSnap.lineId) addConstraint(sk.graph, { type: "point_on_line", p: pid, line: sk.hoverSnap.lineId });
          else if (sk.hoverSnap.type === "midpoint" && sk.hoverSnap.lineId) addConstraint(sk.graph, { type: "midpoint", p: pid, line: sk.hoverSnap.lineId });
        }
        sk.dragging = null;
        if (wasMoved) { recompute(); renderSidePanel(); drawCanvas(); }
        return;
      }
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
    canvas.addEventListener("pointerleave", () => { camDrag = null; });

    // Atajos oficiales de Fusion 360 + Esc siempre deja SOLO Seleccionar + Ctrl+Z / Ctrl+Y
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
      if (e.key === "Escape") {
        e.preventDefault();
        const hadActiveTool = sk.tool !== "select" || sk.orbitMode || sk.lineAnchorPt || sk.placeStartSnap || sk.splineDraftIds.length || sk.inlinePopup;
        sk.lineAnchorId = null; sk.lineAnchorPt = null;
        sk.placeStartSnap = null; sk.pickFirst = null; sk.arcStepPts = []; sk.splineDraftIds = [];
        closeInlinePopup();
        setOrbitMode(false);
        if (hadActiveTool) {
          setTool("select");
        } else {
          sk.sel = null; sk.multiSel = [];
          renderSidePanel(); drawCanvas();
        }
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
      else if ((k === "delete" || k === "backspace") && (sk.multiSel.length || sk.sel)) {
        const list = sk.multiSel.length ? sk.multiSel : [sk.sel];
        pushUndo();
        for (const it of list) {
          if (it.kind === "line") deleteLine(sk.graph, it.id);
          else if (it.kind === "circle") deleteCircle(sk.graph, it.id);
          else if (it.kind === "arc") deleteArc(sk.graph, it.id);
          else if (it.kind === "slot") deleteSlot(sk.graph, it.id);
          else if (it.kind === "spline") deleteSpline(sk.graph, it.id);
          else if (it.kind === "constraint") sk.graph.constraints = sk.graph.constraints.filter((c) => c.id !== it.id);
        }
        sk.sel = null; sk.multiSel = [];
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
    disposeSketch3D();
    container = null;
    canvas = null;
    ctx = null;
  }

  return { open, unmount };
}

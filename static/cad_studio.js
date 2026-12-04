/**
 * MiaCAD 3D v2.8 — Diseñador CAD Paramétrico Fullscreen estilo Autodesk Fusion 360
 *
 * - Pantalla completa alternable en 1 clic con la pantalla infantil de Mia (`🧸 Volver a Mia`)
 * - Cinta agrupada Fusion 360 con iconos vectoriales SVG: CREAR | MODIFICAR | CONSTRUIR | INSPECCIONAR
 * - Selección interactiva de planos de origen (XY/XZ/YZ), planos de construcción o CARAS 3D para bocetar
 * - El sólido 3D permanece visible al crear un boceto sobre una cara + Proyectar Aristas (P)
 * - Extrusión fiel a la forma exacta de cualquier cara (redonda, anillo, ranurada, spline, polígono)
 * - Flecha 3D interactiva arrastrable para extruir (+ Unir / - Cortar) + Extensión (Distancia / Hasta Objeto / Todo)
 * - Inspección Fusion 360: Medir 3D (I) y Análisis de Sección con plano de corte en vivo
 * - Navegador lateral contraíble (◀/▶) con carpetas desplegables y ocultar/mostrar cuerpos y bocetos
 * - Línea de Tiempo inferior con reproducción paso a paso, Rollback y edición separada de Boceto / Extrusión
 * - Deshacer / Rehacer global (Ctrl+Z / Ctrl+Y) y atajos oficiales de Fusion 360 (E, H, F, I, Q, M)
 */

import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { cadIcon } from "./cad_icons.js?v=19";
import { createFusionSketchEditor } from "./cad_sketch_editor.js?v=19";

const METRIC_BORES = {
  M2: 4.2, M2_5: 5.0, "M2.5": 5.0, M3: 6.0, M4: 7.6, M5: 9.2, M6: 10.8, M8: 13.8,
};

function uid(pref = "f") {
  return `${pref}_${Math.random().toString(36).slice(2, 8)}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function parseBinaryStlBuffer(buffer) {
  const dv = new DataView(buffer);
  const triCount = dv.getUint32(80, true);
  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  let off = 84;
  for (let i = 0; i < triCount; i++) {
    const nx = dv.getFloat32(off, true);
    const ny = dv.getFloat32(off + 4, true);
    const nz = dv.getFloat32(off + 8, true);
    off += 12;
    const base = i * 9;
    for (let v = 0; v < 3; v++) {
      const vx = dv.getFloat32(off, true);
      const vy = dv.getFloat32(off + 4, true);
      const vz = dv.getFloat32(off + 8, true);
      off += 12;
      positions[base + v * 3] = vx;
      positions[base + v * 3 + 1] = vz;
      positions[base + v * 3 + 2] = -vy;
      normals[base + v * 3] = nx;
      normals[base + v * 3 + 1] = nz;
      normals[base + v * 3 + 2] = -ny;
    }
    off += 2;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.computeVertexNormals();
  return geom;
}

// =========================================================================
// UTILIDADES 2D -> 3D PARA BOCETOS Y CONTORNOS DE CARAS
// =========================================================================
function sketchEntitiesBounds2D(entities, offsetMm = 0) {
  let adds = (entities || []).filter((e) => String(e.role || "add").toLowerCase() !== "hole");
  if (!adds.length) adds = entities || [];
  if (!adds.length) return { umin: -20, umax: 20, vmin: -15, vmax: 15 };
  let umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9;
  for (const e of adds) {
    const k = String(e.kind || "rect").toLowerCase();
    const cx = Number(e.cx) || 0, cy = Number(e.cy) || 0;
    if (k === "rect") {
      const hw = (Number(e.w) || 30) * 0.5, hh = (Number(e.h) || 20) * 0.5;
      if (Math.abs(Number(e.angle) || 0) > 0.01) {
        const rad = Math.hypot(hw, hh);
        umin = Math.min(umin, cx - rad); umax = Math.max(umax, cx + rad);
        vmin = Math.min(vmin, cy - rad); vmax = Math.max(vmax, cy + rad);
      } else {
        umin = Math.min(umin, cx - hw); umax = Math.max(umax, cx + hw);
        vmin = Math.min(vmin, cy - hh); vmax = Math.max(vmax, cy + hh);
      }
    } else if (k === "circle") {
      const r = (Number(e.diam) || 16) * 0.5;
      umin = Math.min(umin, cx - r); umax = Math.max(umax, cx + r);
      vmin = Math.min(vmin, cy - r); vmax = Math.max(vmax, cy + r);
    } else if (k === "slot") {
      const r = (Number(e.len) || 20) * 0.5 + (Number(e.w) || 8) * 0.5;
      umin = Math.min(umin, cx - r); umax = Math.max(umax, cx + r);
      vmin = Math.min(vmin, cy - r); vmax = Math.max(vmax, cy + r);
    } else if (k === "polygon") {
      const sides = Math.max(3, Number(e.sides) || 6);
      const r = ((Number(e.diam) || 20) * 0.5) / Math.max(0.2, Math.cos(Math.PI / sides));
      umin = Math.min(umin, cx - r); umax = Math.max(umax, cx + r);
      vmin = Math.min(vmin, cy - r); vmax = Math.max(vmax, cy + r);
    } else if (k === "polyline") {
      for (const p of e.points || []) {
        if (p.length >= 2) {
          umin = Math.min(umin, Number(p[0]) || 0); umax = Math.max(umax, Number(p[0]) || 0);
          vmin = Math.min(vmin, Number(p[1]) || 0); vmax = Math.max(vmax, Number(p[1]) || 0);
        }
      }
    }
  }
  if (umin > umax) return { umin: -20, umax: 20, vmin: -15, vmax: 15 };
  const pad = Math.max(0, Number(offsetMm) || 0);
  return { umin: umin - pad, umax: umax + pad, vmin: vmin - pad, vmax: vmax + pad };
}

function sample2DEntityPoints(ent, offsetMm = 0) {
  const k = String(ent.kind || "rect").toLowerCase();
  if (k === "polyline") {
    return (ent.points || []).filter((p) => p.length >= 2).map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
  }
  const cx = Number(ent.cx) || 0, cy = Number(ent.cy) || 0;
  const ang = ((Number(ent.angle) || 0) * Math.PI) / 180;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const rot = (lu, lv) => [cx + lu * ca - lv * sa, cy + lu * sa + lv * ca];
  const pts = [];
  if (k === "rect") {
    const hw = Math.max(0.5, (Number(ent.w) || 30) * 0.5 + offsetMm);
    const hh = Math.max(0.5, (Number(ent.h) || 20) * 0.5 + offsetMm);
    const r = Math.max(0, Math.min((Number(ent.fillet) || 0) + (offsetMm > 0 ? offsetMm : 0), hw - 0.1, hh - 0.1));
    if (r < 0.2) {
      pts.push(rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh));
    } else {
      const segs = 6;
      for (const [ccx, ccy, a0, a1] of [
        [hw - r, -hh + r, -Math.PI / 2, 0],
        [hw - r, hh - r, 0, Math.PI / 2],
        [-hw + r, hh - r, Math.PI / 2, Math.PI],
        [-hw + r, -hh + r, Math.PI, Math.PI * 1.5],
      ]) {
        for (let i = 0; i <= segs; i++) {
          const a = a0 + ((a1 - a0) * i) / segs;
          pts.push(rot(ccx + r * Math.cos(a), ccy + r * Math.sin(a)));
        }
      }
    }
  } else if (k === "circle") {
    const rad = Math.max(0.5, (Number(ent.diam) || 16) * 0.5 + offsetMm);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      pts.push(rot(rad * Math.cos(a), rad * Math.sin(a)));
    }
  } else if (k === "slot") {
    const hl = Math.max(0, (Number(ent.len) || 20) * 0.5);
    const rad = Math.max(0.5, (Number(ent.w) || 8) * 0.5 + offsetMm);
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 10;
      pts.push(rot(hl + rad * Math.cos(a), rad * Math.sin(a)));
    }
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / 10;
      pts.push(rot(-hl + rad * Math.cos(a), rad * Math.sin(a)));
    }
  } else if (k === "polygon") {
    const sides = Math.max(3, Math.min(12, Number(ent.sides) || 6));
    const ap = Math.max(0.5, (Number(ent.diam) || 20) * 0.5 + offsetMm);
    const rad = ap / Math.cos(Math.PI / sides);
    for (let i = 0; i < sides; i++) {
      const a = (i + 0.5) * ((Math.PI * 2) / sides);
      pts.push(rot(rad * Math.cos(a), rad * Math.sin(a)));
    }
  }
  return pts;
}

function signedPolyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

function buildPathFromPts(pts, uc, vc, wantCW = false, isShape = false) {
  if (!pts || pts.length < 3) return null;
  const ordered = pts.slice();
  const area = signedPolyArea(ordered);
  if (wantCW && area > 0) ordered.reverse();
  if (!wantCW && area < 0) ordered.reverse();
  const target = isShape ? new THREE.Shape() : new THREE.Path();
  ordered.forEach((p, idx) => {
    const x = p[0] - uc, y = p[1] - vc;
    if (idx === 0) target.moveTo(x, y); else target.lineTo(x, y);
  });
  target.closePath();
  return target;
}

function mergeSimpleGeometries(geoms) {
  const clean = geoms.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  if (!clean.length) return new THREE.BoxGeometry(20, 10, 20);
  if (clean.length === 1) return clean[0];
  let totalVerts = 0;
  for (const g of clean) totalVerts += g.attributes.position.count;
  const pos = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of clean) {
    const arr = g.attributes.position.array;
    pos.set(arr, offset);
    offset += arr.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  merged.computeVertexNormals();
  return merged;
}

/**
 * Extrae los lazos de frontera exactos (polígonos cerrados) de una cara plana 3D (para Extruir Cara fiel a su forma!)
 */
function extractPlanarFaceBoundaryLoops(cadTris, plane, centerCad) {
  const project = (p) => {
    if (plane === "XY") return [p[0] - centerCad.x, p[1] - centerCad.y];
    if (plane === "XZ") return [p[0] - centerCad.x, p[2] - centerCad.z];
    return [p[1] - centerCad.y, p[2] - centerCad.z];
  };
  const qKey = (p) => `${Math.round(p[0] * 10)}_${Math.round(p[1] * 10)}`;
  const edgeCounts = new Map();
  const edgePts = new Map();
  for (const tri of cadTris) {
    const p2 = tri.map(project);
    for (let i = 0; i < 3; i++) {
      const a = p2[i], b = p2[(i + 1) % 3];
      const ka = qKey(a), kb = qKey(b);
      if (ka === kb) continue;
      const uKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      edgeCounts.set(uKey, (edgeCounts.get(uKey) || 0) + 1);
      if (!edgePts.has(uKey)) edgePts.set(uKey, [a, b, ka, kb]);
    }
  }
  // Aristas frontera = aparecen exactamente 1 vez
  const adj = new Map();
  const ptCoords = new Map();
  for (const [uKey, cnt] of edgeCounts.entries()) {
    if (cnt !== 1) continue;
    const [a, b, ka, kb] = edgePts.get(uKey);
    ptCoords.set(ka, a); ptCoords.set(kb, b);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka).push(kb);
    adj.get(kb).push(ka);
  }
  const visitedEdges = new Set();
  const loops = [];
  for (const [startK, nbrs] of adj.entries()) {
    for (const firstN of nbrs) {
      const ek = startK < firstN ? `${startK}|${firstN}` : `${firstN}|${startK}`;
      if (visitedEdges.has(ek)) continue;
      const chain = [ptCoords.get(startK)];
      let prev = startK, cur = firstN, guard = 0;
      visitedEdges.add(ek);
      while (cur !== startK && guard++ < 500) {
        chain.push(ptCoords.get(cur));
        const cand = (adj.get(cur) || []).find((n) => {
          if (n === prev) return false;
          const k2 = cur < n ? `${cur}|${n}` : `${n}|${cur}`;
          return !visitedEdges.has(k2);
        });
        if (!cand) break;
        const k2 = cur < cand ? `${cur}|${cand}` : `${cand}|${cur}`;
        visitedEdges.add(k2);
        prev = cur; cur = cand;
      }
      if (chain.length >= 3) {
        const area = Math.abs(signedPolyArea(chain));
        if (area > 1.0) loops.push({ points: chain.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]), area });
      }
    }
  }
  loops.sort((a, b) => b.area - a.area);
  return loops;
}

export function createCadStudio({
  apiJson,
  getLang,
  getPrinterId,
  getSpoolColors,
  setBusy,
  showToast,
  onExitToMia,
  onOpenProLab,
  onSendToMiaSlicer,
}) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);
  const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

  const st = {
    projectName: "Placa_Boceto_3D",
    quality: "normal",
    templates: {},
    projects: [],
    features: [],
    constructionPlanes: [], // [{ id, name, basePlane: "XY"|"XZ"|"YZ", offset: 15, visible: true }]
    selectedId: null,
    selectedFace: null,
    selectedFaces: [],
    selectedEdges: [],
    selectedProfile: null,
    rollbackIndex: null,
    viewMode: "design",
    csgStats: null,
    initialized: false,
    editingSketchId: null,
    editingSketchIsNew: false,

    // Modos interactivos Fusion 360
    pickingSketchPlane: false,
    inspectMode: null, // null | "measure"
    measurePts: [],    // [{ cad: {x,y,z}, three: THREE.Vector3 }]
    measureResult: null,
    section: { enabled: false, axis: "Y", pos: 0 },

    // Navegador lateral contraíble y carpetas plegables
    browserCollapsed: false,
    showOrigin: true,
    foldersOpen: { origin: true, construct: true, bodies: true, sketches: true },
    showShortcuts: false,

    // Diálogo flotante de operación en vivo estilo Fusion 360 (Extruir, Fillet, Shell, Barreno, etc.)
    opDialog: null,

    // Historial global 3D (Ctrl+Z / Ctrl+Y)
    undo3D: [],
    redo3D: [],
  };

  let playTimer = null;
  let key3DHandler = null;

  function snapshot3D() {
    return deepClone({
      features: st.features,
      constructionPlanes: st.constructionPlanes,
      selectedId: st.selectedId,
      rollbackIndex: st.rollbackIndex,
    });
  }

  function pushUndo3D() {
    st.undo3D.push(snapshot3D());
    if (st.undo3D.length > 45) st.undo3D.shift();
    st.redo3D.length = 0;
  }

  function doUndo3D() {
    if (st.opDialog) { cancelOpDialog(); return; }
    if (!st.undo3D.length) {
      showToast(L("Nada que deshacer", "Nothing to undo"), 1400);
      return;
    }
    st.redo3D.push(snapshot3D());
    const snap = st.undo3D.pop();
    st.features = snap.features;
    st.constructionPlanes = snap.constructionPlanes || [];
    st.selectedId = snap.selectedId;
    st.rollbackIndex = snap.rollbackIndex ?? null;
    st.selectedFace = null;
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedProfile = null;
    clearFaceHighlight();
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(L("↩ Deshecho (Ctrl+Z)", "↩ Undone (Ctrl+Z)"), 1400);
  }

  function doRedo3D() {
    if (st.opDialog) cancelOpDialog(true);
    if (!st.redo3D.length) {
      showToast(L("Nada que rehacer", "Nothing to redo"), 1400);
      return;
    }
    st.undo3D.push(snapshot3D());
    const snap = st.redo3D.pop();
    st.features = snap.features;
    st.constructionPlanes = snap.constructionPlanes || [];
    st.selectedId = snap.selectedId;
    st.rollbackIndex = snap.rollbackIndex ?? null;
    st.selectedFace = null;
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedProfile = null;
    clearFaceHighlight();
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(L("↪ Rehecho (Ctrl+Y)", "↪ Redone (Ctrl+Y)"), 1400);
  }

  function stopTimelinePlay() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
  }

  function getRollbackPos() {
    if (st.rollbackIndex === null || st.rollbackIndex === undefined) return st.features.length;
    return Math.max(0, Math.min(st.features.length, st.rollbackIndex));
  }

  function getActiveTimelineFeatures() {
    return st.features.slice(0, getRollbackPos());
  }

  function insertFeatureAtTimeline(feat, recordUndo = true) {
    if (recordUndo) pushUndo3D();
    const pos = getRollbackPos();
    st.features.splice(pos, 0, feat);
    if (st.rollbackIndex !== null) st.rollbackIndex = pos + 1;
    st.selectedId = feat.id;
    st.selectedFace = null;
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedProfile = null;
    st.pickingSketchPlane = false;
    st.viewMode = "design";
    st.csgStats = null;
  }

  function featureHeight(f) {
    if (f.type === "sphere") return Number(f.diam) || 20;
    if (f.type === "sketch_feature") {
      const mode = String(f.mode_3d || "extrude").toLowerCase();
      const plane = String(f.plane || "XY").toUpperCase();
      const b = sketchEntitiesBounds2D(f.entities || [], Number(f.offset_mm) || 0);
      const spanV = Math.max(2, b.vmax - b.vmin);
      if (mode === "revolve") return spanV;
      const extH = Math.max(1, Number(f.h) || 12);
      if (plane === "XZ" || plane === "YZ") {
        let hOut = spanV;
        if (mode === "loft") hOut *= Math.max(1, Number(f.top_scale) || 1);
        else if (mode === "extrude" && (Number(f.taper_deg) || 0) > 0.1) {
          hOut += extH * Math.tan((Math.min(35, Number(f.taper_deg)) * Math.PI) / 180) * 2;
        }
        return hOut;
      }
      return extH;
    }
    return Number(f.h) || 12;
  }

  function featureBoundsCad(f) {
    const cx = Number(f.x) || 0, cy = Number(f.y) || 0, z0 = Number(f.z) || 0;
    const h = featureHeight(f);
    let w = 24, d = 24;
    if (f.type === "box" || f.type === "wedge" || f.type === "text") {
      w = Number(f.w) || 24; d = Number(f.d) || 24;
    } else if (f.type === "cylinder" || f.type === "sphere") {
      w = d = Number(f.diam) || 20;
    } else if (f.type === "tube") {
      w = d = Number(f.outer_diam) || 26;
    } else if (f.type === "cone") {
      w = d = Math.max(Number(f.bottom_diam) || 24, Number(f.top_diam) || 10);
    } else if (f.type === "sketch_feature") {
      const b = sketchEntitiesBounds2D(f.entities || [], Number(f.offset_mm) || 0);
      const plane = String(f.plane || "XY").toUpperCase();
      if (String(f.mode_3d || "").toLowerCase() === "revolve") {
        const rm = Math.max(Math.abs(b.umin), Math.abs(b.umax), 4);
        w = d = rm * 2;
      } else if (plane === "XZ") {
        w = b.umax - b.umin; d = Math.max(1, Number(f.h) || 12);
      } else if (plane === "YZ") {
        w = Math.max(1, Number(f.h) || 12); d = b.umax - b.umin;
      } else {
        w = b.umax - b.umin; d = b.vmax - b.vmin;
      }
    }
    return { minX: cx - w * 0.5, maxX: cx + w * 0.5, minY: cy - d * 0.5, maxY: cy + d * 0.5, minZ: z0, maxZ: z0 + h };
  }

  function getGlobalBoundsCad(excludeId = null) {
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const f of getActiveTimelineFeatures()) {
      if (f.id === excludeId || f.visible === false) continue;
      if (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only") continue;
      const b = featureBoundsCad(f);
      minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX);
      minY = Math.min(minY, b.minY); maxY = Math.max(maxY, b.maxY);
      minZ = Math.min(minZ, b.minZ); maxZ = Math.max(maxZ, b.maxZ);
    }
    if (minX > maxX) return { minX: -30, maxX: 30, minY: -30, maxY: 30, minZ: 0, maxZ: 24 };
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  /**
   * Calcula la proyección ortográfica 2D de TODOS los cuerpos 3D sobre el plano de un boceto
   * para que el sólido 3D NUNCA desaparezca al bocetar encima de una cara y se puedan PROYECTAR aristas (P)!
   */
  function buildBackdrop3DForSketch(sketchFeat) {
    const plane = String(sketchFeat.plane || "XY").toUpperCase();
    const sx = Number(sketchFeat.x) || 0, sy = Number(sketchFeat.y) || 0, sz = Number(sketchFeat.z) || 0;
    const bodies = [];
    for (const f of getActiveTimelineFeatures()) {
      if (f.id === sketchFeat.id || f.visible === false) continue;
      if (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only") continue;
      const b = featureBoundsCad(f);
      let isOnFace = false;
      if (plane === "XY") isOnFace = Math.abs(b.maxZ - sz) < 1.8 || Math.abs(b.minZ - sz) < 1.8 || (sz >= b.minZ && sz <= b.maxZ);
      else if (plane === "XZ") isOnFace = Math.abs(b.maxY - sy) < 1.8 || Math.abs(b.minY - sy) < 1.8;
      else isOnFace = Math.abs(b.maxX - sx) < 1.8 || Math.abs(b.minX - sx) < 1.8;

      const polys = [], circles = [], edges = [];
      const addPolyWithEdges = (pts) => {
        if (!pts || pts.length < 3) return;
        polys.push(pts);
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], n = pts[(i + 1) % pts.length];
          if (Math.hypot(n[0] - a[0], n[1] - a[1]) > 0.25) edges.push([a[0], a[1], n[0], n[1]]);
        }
      };

      if (plane === "XY") {
        const ox = (Number(f.x) || 0) - sx, oy = (Number(f.y) || 0) - sy;
        if (f.type === "cylinder" || f.type === "sphere") {
          const r = (Number(f.diam) || 20) * 0.5;
          circles.push({ cx: ox, cy: oy, r });
          polys.push(sample2DEntityPoints({ kind: "circle", cx: ox, cy: oy, diam: r * 2 }));
        } else if (f.type === "tube") {
          const ro = (Number(f.outer_diam) || 26) * 0.5, ri = (Number(f.inner_diam) || 16) * 0.5;
          circles.push({ cx: ox, cy: oy, r: ro }, { cx: ox, cy: oy, r: ri });
          polys.push(sample2DEntityPoints({ kind: "circle", cx: ox, cy: oy, diam: ro * 2 }));
        } else if (f.type === "sketch_feature" && String(f.plane || "XY").toUpperCase() === "XY") {
          const sb = sketchEntitiesBounds2D(f.entities || [], 0);
          const uc = 0.5 * (sb.umin + sb.umax), vc = 0.5 * (sb.vmin + sb.vmax);
          for (const e of f.entities || []) {
            if (e.kind === "circle") {
              const cx = (Number(e.cx) || 0) - uc + ox, cy = (Number(e.cy) || 0) - vc + oy;
              const r = (Number(e.diam) || 16) * 0.5;
              circles.push({ cx, cy, r });
              if (e.role !== "hole") polys.push(sample2DEntityPoints({ kind: "circle", cx, cy, diam: r * 2 }));
            } else {
              const pts = sample2DEntityPoints(e, 0).map((p) => [p[0] - uc + ox, p[1] - vc + oy]);
              if (e.role !== "hole") addPolyWithEdges(pts);
              else {
                for (let i = 0; i < pts.length; i++) {
                  const a = pts[i], n = pts[(i + 1) % pts.length];
                  edges.push([a[0], a[1], n[0], n[1]]);
                }
              }
            }
          }
        } else {
          const hw = (b.maxX - b.minX) * 0.5, hh = (b.maxY - b.minY) * 0.5;
          const ccx = 0.5 * (b.minX + b.maxX) - sx, ccy = 0.5 * (b.minY + b.maxY) - sy;
          addPolyWithEdges([[ccx - hw, ccy - hh], [ccx + hw, ccy - hh], [ccx + hw, ccy + hh], [ccx - hw, ccy + hh]]);
        }
      } else if (plane === "XZ") {
        const u0 = b.minX - sx, u1 = b.maxX - sx, v0 = b.minZ - sz, v1 = b.maxZ - sz;
        addPolyWithEdges([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      } else {
        const u0 = b.minY - sy, u1 = b.maxY - sy, v0 = b.minZ - sz, v1 = b.maxZ - sz;
        addPolyWithEdges([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      }
      bodies.push({ id: f.id, name: f.name || f.type, isOnFace, polys, circles, edges });
    }

    // Construir mallas Three.js 3D REALES de todos los cuerpos visibles para que el sólido 3D se vea y se pueda ORBITAR en Boceto!
    const meshes3D = [];
    const spools = getSpoolColors() || ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const fallbackCols = ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    for (const f of getActiveTimelineFeatures()) {
      if (f.visible === false) continue;
      if (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only") continue;
      const isEditingSelf = f.id === sketchFeat.id;
      const geom = createThreeGeometryForFeature(f);
      const op = f.op || "join";
      const spIdx = Math.max(0, Math.min(3, (Number(f.spool) || 1) - 1));
      const baseCol = spools[spIdx] || fallbackCols[spIdx];
      let mat;
      if (op === "cut") {
        mat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.28, roughness: 0.4, depthWrite: false });
      } else if (isEditingSelf) {
        mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(baseCol), transparent: true, opacity: 0.34, roughness: 0.4, metalness: 0.05 });
      } else {
        mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(baseCol), roughness: 0.38, metalness: 0.06 });
      }
      const mesh = new THREE.Mesh(geom, mat);
      const h = featureHeight(f);
      mesh.position.set(Number(f.x) || 0, (Number(f.z) || 0) + h * 0.5, -(Number(f.y) || 0));
      const rx = THREE.MathUtils.degToRad(Number(f.rx) || 0), ry = THREE.MathUtils.degToRad(Number(f.ry) || 0), rz = THREE.MathUtils.degToRad(Number(f.rz) || 0);
      mesh.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rz))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), ry))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx));
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom, 24), new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.42 })));
      mesh.userData = { featureId: f.id, name: f.name || f.type };
      meshes3D.push(mesh);
    }

    return {
      bodies,
      meshes3D,
      originCad: { x: sx, y: sy, z: sz },
    };
  }

  function extractProfileEntitiesFromSketch(sketchFeat, profileIdx = -1) {
    const ents = sketchFeat.entities || [];
    const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
    const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
    if (!adds.length) return { entities: [], dU: 0, dV: 0 };
    if (profileIdx < 0 || profileIdx >= adds.length) return { entities: deepClone(ents), dU: 0, dV: 0 };
    const chosen = adds[profileIdx];
    const chosenPts = sample2DEntityPoints(chosen, 0);
    const xs = chosenPts.map((p) => p[0]), ys = chosenPts.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const out = [deepClone(chosen)];
    for (const hEnt of holes) {
      const hPts = sample2DEntityPoints(hEnt, 0);
      if (hPts.length < 3) continue;
      const hcx = hPts.reduce((s, p) => s + p[0], 0) / hPts.length;
      const hcy = hPts.reduce((s, p) => s + p[1], 0) / hPts.length;
      if (hcx >= bx0 && hcx <= bx1 && hcy >= by0 && hcy <= by1) out.push(deepClone(hEnt));
    }
    const skB = sketchEntitiesBounds2D(ents, 0), prB = sketchEntitiesBounds2D(out, 0);
    return {
      entities: out,
      dU: 0.5 * (prB.umin + prB.umax) - 0.5 * (skB.umin + skB.umax),
      dV: 0.5 * (prB.vmin + prB.vmax) - 0.5 * (skB.vmin + skB.vmax),
    };
  }

  // Editor de Bocetos 2D estilo Fusion 360
  const sketchEditor = createFusionSketchEditor({
    getLang,
    onFinish: (updatedEntities, updatedPlane, savedSketchGraph) => {
      const f = st.features.find((x) => x.id === st.editingSketchId);
      const wasNew = st.editingSketchIsNew;
      if (f) {
        f.entities = updatedEntities.length
          ? updatedEntities
          : [{ id: uid("e"), kind: "rect", role: "add", cx: 0, cy: 0, w: 40, h: 28, fillet: 4, angle: 0 }];
        if (savedSketchGraph) f.sketch_graph = savedSketchGraph;
        f.plane = updatedPlane || f.plane || "XY";
        if (wasNew) {
          f.mode_3d = "sketch_only";
          f.name = f.name.replace(/\s*→.*$/, "");
          st.selectedProfile = { featureId: f.id, profileIdx: 0 };
        }
        for (const child of st.features) {
          if (child.source_sketch_id === f.id) {
            const pIdx = Number.isInteger(child.profile_idx) ? child.profile_idx : -1;
            const res = extractProfileEntitiesFromSketch(f, pIdx);
            if (res.entities.length) { child.entities = res.entities; child.plane = f.plane; }
          }
        }
        st.selectedId = f.id;
      }
      st.editingSketchId = null;
      st.editingSketchIsNew = false;
      st.selectedFace = null;
      st.viewMode = "design";
      st.csgStats = null;
      renderCadWorkspace();
      showToast(
        wasNew
          ? L("✅ Boceto terminado (sin extruir) · Haz clic en un perfil azul y elige Extruir (E), Revolución, Carcasa o Loft", "✅ Sketch finished · Click a blue profile and choose Extrude (E), Revolve, Shell, or Loft")
          : L("✅ Boceto 2D actualizado", "✅ 2D Sketch updated"),
        3400
      );
    },
    onCancel: () => {
      if (st.editingSketchIsNew && st.editingSketchId) {
        const f = st.features.find((x) => x.id === st.editingSketchId);
        if (f && (!f.entities || !f.entities.length)) {
          st.features = st.features.filter((x) => x.id !== st.editingSketchId);
          st.selectedId = st.features[0]?.id || null;
        }
      }
      st.editingSketchId = null;
      st.editingSketchIsNew = false;
      renderCadWorkspace();
    },
  });

  function openSketchEditorFor(feat, isNew = false) {
    if (!hostEl || !feat) return;
    if (st.opDialog) cancelOpDialog(true);
    stopTimelinePlay();
    unbind3DKeys();
    const backdrop = buildBackdrop3DForSketch(feat);
    st.editingSketchId = feat.id;
    st.editingSketchIsNew = isNew;
    st.selectedFace = null;
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedProfile = null;
    st.pickingSketchPlane = false;
    disposeViewport();
    sketchEditor.open(hostEl, feat, backdrop);
  }

  // =========================================================================
  // THREE.JS VIEWPORT + FLECHA 3D DE EXTRUSIÓN + PLANOS DE CONSTRUCCIÓN + SECCIÓN
  // =========================================================================
  let hostEl = null;
  let scene = null;
  let camera = null;
  let renderer = null;
  let controls = null;
  let animId = null;
  let resizeObs = null;
  let designGroup = null;
  let originPlanesGroup = null;
  let constructPlanesGroup = null;
  let extrudeArrowGroup = null;
  let measureGroup = null;
  let selectionHighlightGroup = null;
  let csgMesh = null;
  let sectionPlane = null;
  const pickMeshes = [];
  const planePickMeshes = [];
  const arrowPickMeshes = [];

  function clearFaceHighlight() {
    clearGroup(selectionHighlightGroup);
  }

  function clearAll3DSelection() {
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedFace = null;
    st.selectedProfile = null;
    clearFaceHighlight();
  }

  function rebuildSelectionHighlights() {
    clearGroup(selectionHighlightGroup);
    if (!selectionHighlightGroup) return;
    // 1) Resaltar TODAS las caras seleccionadas (azul Fusion + contorno cian)
    for (const face of st.selectedFaces || []) {
      if (!face.hlVerts || face.hlVerts.length < 9) continue;
      const hlGeom = new THREE.BufferGeometry();
      hlGeom.setAttribute("position", new THREE.Float32BufferAttribute(face.hlVerts, 3));
      hlGeom.computeVertexNormals();
      selectionHighlightGroup.add(
        new THREE.Mesh(hlGeom, new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }))
      );
      selectionHighlightGroup.add(
        new THREE.LineSegments(new THREE.EdgesGeometry(hlGeom, 20), new THREE.LineBasicMaterial({ color: 0x38bdf8 }))
      );
    }
    // 2) Resaltar TODAS las aristas seleccionadas (tubo brillante cian/ámbar visible en WebGL Windows!)
    const upY = new THREE.Vector3(0, 1, 0);
    for (const ed of st.selectedEdges || []) {
      const a = ed.aWorld, b = ed.bWorld;
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      if (len < 0.05) continue;
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, len, 8),
        new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
      );
      cyl.position.copy(a).add(b).multiplyScalar(0.5);
      cyl.quaternion.setFromUnitVectors(upY, dir.clone().divideScalar(len));
      selectionHighlightGroup.add(cyl);
      for (const pt of [a, b]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
        dot.position.copy(pt);
        selectionHighlightGroup.add(dot);
      }
    }
  }

  function clearGroup(grp) {
    if (!grp) return;
    while (grp.children.length) {
      const ch = grp.children.pop();
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material.dispose(); }
      });
    }
  }

  function unbind3DKeys() {
    if (key3DHandler) { window.removeEventListener("keydown", key3DHandler); key3DHandler = null; }
  }

  function disposeViewport() {
    stopTimelinePlay();
    unbind3DKeys();
    clearFaceHighlight();
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (renderer) { renderer.dispose(); renderer = null; }
    controls = null; scene = null; camera = null;
    designGroup = null; originPlanesGroup = null; constructPlanesGroup = null;
    extrudeArrowGroup = null; measureGroup = null; selectionHighlightGroup = null; csgMesh = null;
  }

  async function ensureTemplatesLoaded() {
    if (st.initialized) return;
    try {
      const data = await apiJson("/api/cad/templates");
      st.templates = data.templates || {};
      st.projects = data.projects || [];
      if (!st.features.length) {
        const defTpl = st.templates.sketch_flange || st.templates.l_bracket;
        if (defTpl) {
          st.features = deepClone(defTpl.features);
          st.selectedId = st.features[0]?.id || null;
          st.projectName = L("Placa_Boceto_3D", "Sketch_Plate_3D");
        }
      }
      st.initialized = true;
    } catch (err) {
      showToast("⚠️ CAD: " + err.message, 4000);
    }
  }

  function makeDefaultFeature(type) {
    const base = {
      id: uid(), type, op: type === "screw_hole" ? "cut" : "join",
      x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, spool: 1, smooth: 0, visible: true,
    };
    const count = st.features.length + 1;
    if (type === "box") return { ...base, name: L(`Caja ${count}`, `Box ${count}`), w: 30, d: 24, h: 12, fillet: 2 };
    if (type === "cylinder") return { ...base, name: L(`Cilindro ${count}`, `Cylinder ${count}`), diam: 18, h: 16, sides: 0 };
    if (type === "tube") return { ...base, name: L(`Tubo ${count}`, `Tube ${count}`), outer_diam: 28, inner_diam: 18, h: 16 };
    if (type === "cone") return { ...base, name: L(`Cono ${count}`, `Cone ${count}`), bottom_diam: 24, top_diam: 10, h: 18 };
    if (type === "sphere") return { ...base, name: L(`Esfera ${count}`, `Sphere ${count}`), diam: 20 };
    if (type === "wedge") return { ...base, name: L(`Cuña ${count}`, `Wedge ${count}`), w: 8, d: 24, h: 24 };
    if (type === "screw_hole") return { ...base, name: L(`Barreno M4 #${count}`, `M4 Hole #${count}`), metric: "M4", head_type: "countersink", h: 18, z: -3 };
    if (type === "text") return { ...base, name: L(`Texto ${count}`, `Text ${count}`), text: "PRO", w: 36, d: 12, h: 1.8, z: 6, spool: 2 };
    if (type === "sketch_feature") {
      return {
        ...base, name: L(`Boceto ${count}`, `Sketch ${count}`),
        plane: "XY", mode_3d: "sketch_only", extent_type: "distance", symmetric: false,
        h: 10, taper_deg: 0, chamfer_mm: 0, offset_mm: 0, revolve_deg: 360, wall_mm: 2.6, floor_mm: 2.4, top_scale: 0.65, entities: [],
      };
    }
    return base;
  }

  function createThreeGeometryForFeature(f) {
    const h = Math.max(0.5, featureHeight(f));
    if (f.type === "box") {
      const w = Math.max(1, Number(f.w) || 30), d = Math.max(1, Number(f.d) || 30);
      const r = Math.max(0, Math.min(Number(f.fillet) || 0, w * 0.45, d * 0.45));
      if (r > 0.2) {
        const hw = w * 0.5, hd = d * 0.5, sh = new THREE.Shape();
        sh.moveTo(-hw + r, -hd); sh.lineTo(hw - r, -hd); sh.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
        sh.lineTo(hw, hd - r); sh.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
        sh.lineTo(-hw + r, hd); sh.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
        sh.lineTo(-hw, -hd + r); sh.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
        const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 10 });
        g.translate(0, 0, -h * 0.5); g.rotateX(-Math.PI / 2); return g;
      }
      return new THREE.BoxGeometry(w, h, d);
    }
    if (f.type === "cylinder") {
      const r = Math.max(0.5, (Number(f.diam) || 20) * 0.5);
      const sides = Number(f.sides) >= 3 ? Number(f.sides) : 32;
      const rad = Number(f.sides) >= 3 ? r / Math.cos(Math.PI / sides) : r;
      return new THREE.CylinderGeometry(rad, rad, h, sides);
    }
    if (f.type === "tube") {
      const ro = Math.max(1, (Number(f.outer_diam) || 26) * 0.5);
      const ri = Math.max(0.2, Math.min(ro - 0.3, (Number(f.inner_diam) || 16) * 0.5));
      const sh = new THREE.Shape(); sh.absarc(0, 0, ro, 0, Math.PI * 2, false);
      const hole = new THREE.Path(); hole.absarc(0, 0, ri, 0, Math.PI * 2, true); sh.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 28 });
      g.translate(0, 0, -h * 0.5); g.rotateX(-Math.PI / 2); return g;
    }
    if (f.type === "cone") return new THREE.CylinderGeometry(Math.max(0.1, (Number(f.top_diam) || 10) * 0.5), Math.max(0.1, (Number(f.bottom_diam) || 24) * 0.5), h, 32);
    if (f.type === "sphere") return new THREE.SphereGeometry(Math.max(1, (Number(f.diam) || 20) * 0.5), 24, 18);
    if (f.type === "wedge") {
      const w = Math.max(1, Number(f.w) || 10), d = Math.max(1, Number(f.d) || 24);
      const sh = new THREE.Shape(); sh.moveTo(-d * 0.5, -h * 0.5); sh.lineTo(d * 0.5, -h * 0.5); sh.lineTo(-d * 0.5, h * 0.5); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
      g.translate(0, 0, -w * 0.5); g.rotateY(Math.PI / 2); return g;
    }
    if (f.type === "screw_hole") {
      const dHead = METRIC_BORES[f.metric] || 7.6;
      const r = (f.head_type === "through" ? dHead * 0.58 : dHead) * 0.5;
      return new THREE.CylinderGeometry(r, r * 0.65, h, 20);
    }
    if (f.type === "text") return new THREE.BoxGeometry(Math.max(8, Number(f.w) || 36), h, Math.max(5, Number(f.d) || 12));
    if (f.type === "sketch_feature") {
      const ents = f.entities || [];
      const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
      const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
      if (!adds.length) return new THREE.BoxGeometry(20, 10, 20);
      const mode = String(f.mode_3d || "extrude").toLowerCase();
      const plane = String(f.plane || "XY").toUpperCase();
      const offsetMm = Number(f.offset_mm) || 0;
      const b = sketchEntitiesBounds2D(ents, offsetMm);
      const uc = 0.5 * (b.umin + b.umax), vc = 0.5 * (b.vmin + b.vmax);

      if (mode === "revolve") {
        const revDeg = Math.max(15, Math.min(360, Number(f.revolve_deg) || 360));
        const geoms = [];
        for (const aEnt of adds) {
          const pts = sample2DEntityPoints(aEnt, offsetMm);
          if (pts.length < 3) continue;
          const v2 = pts.map((p) => new THREE.Vector2(Math.max(0.05, p[0]), p[1] - vc));
          v2.push(v2[0].clone());
          const g = new THREE.LatheGeometry(v2, revDeg < 359 ? 28 : 36, 0, (revDeg * Math.PI) / 180);
          g.rotateY(-Math.PI / 2); geoms.push(g);
        }
        return mergeSimpleGeometries(geoms);
      }

      const extH = Math.max(0.8, Number(f.h) || 12);
      const chamfer = mode === "extrude" ? Math.max(0, Math.min(extH * 0.35, Number(f.chamfer_mm) || 0)) : 0;
      const taperDeg = mode === "extrude" ? Math.max(-35, Math.min(35, Number(f.taper_deg) || 0)) : 0;
      const topScale = mode === "loft" ? Math.max(0.2, Math.min(2.2, Number(f.top_scale) || 0.65)) : 1.0;

      const geoms = [];
      for (const aEnt of adds) {
        const aPts = sample2DEntityPoints(aEnt, offsetMm);
        const shape = buildPathFromPts(aPts, uc, vc, false, true);
        if (!shape) continue;
        const xs = aPts.map((p) => p[0]), ys = aPts.map((p) => p[1]);
        const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
        for (const hEnt of holes) {
          const hPts = sample2DEntityPoints(hEnt, 0);
          if (hPts.length < 3) continue;
          const hcx = hPts.reduce((s, p) => s + p[0], 0) / hPts.length;
          const hcy = hPts.reduce((s, p) => s + p[1], 0) / hPts.length;
          if (hcx >= bx0 && hcx <= bx1 && hcy >= by0 && hcy <= by1) {
            const hp = buildPathFromPts(hPts, uc, vc, true, false);
            if (hp) shape.holes.push(hp);
          }
        }
        const orient = (g) => { if (plane === "XY") g.rotateX(-Math.PI / 2); else if (plane === "YZ") g.rotateY(Math.PI / 2); return g; };
        if (mode === "shell") {
          const wall = Math.max(1.0, Math.min(15.0, Number(f.wall_mm) || 2.6));
          const floorT = Math.max(0.8, Math.min(extH - 0.8, Number(f.floor_mm) || 2.4));
          const gFloor = new THREE.ExtrudeGeometry(shape, { depth: floorT, bevelEnabled: false, curveSegments: 14 });
          gFloor.translate(0, 0, -extH * 0.5); geoms.push(orient(gFloor));
          const wallShape = buildPathFromPts(aPts, uc, vc, false, true);
          const canInset = (aEnt.kind === "rect" && (Number(aEnt.w) || 20) > wall * 2.5 && (Number(aEnt.h) || 20) > wall * 2.5)
            || ((aEnt.kind === "circle" || aEnt.kind === "polygon") && (Number(aEnt.diam) || 16) > wall * 2.5);
          if (wallShape && canInset && shape.holes.length === 0) {
            const inHole = buildPathFromPts(sample2DEntityPoints(aEnt, offsetMm - wall), uc, vc, true, false);
            if (inHole) wallShape.holes.push(inHole);
          } else if (wallShape) { for (const hp of shape.holes) wallShape.holes.push(hp); }
          const gWall = new THREE.ExtrudeGeometry(wallShape || shape, { depth: Math.max(0.5, extH - floorT), bevelEnabled: false, curveSegments: 14 });
          gWall.translate(0, 0, -extH * 0.5 + floorT); geoms.push(orient(gWall));
        } else {
          const useBev = chamfer > 0.15 && mode === "extrude";
          const depthUse = useBev ? Math.max(0.4, extH - chamfer * 2) : extH;
          const g = new THREE.ExtrudeGeometry(shape, { depth: depthUse, bevelEnabled: useBev, bevelThickness: chamfer, bevelSize: chamfer, bevelSegments: 1, curveSegments: 14 });
          g.translate(0, 0, -depthUse * 0.5);
          if (mode === "loft" && Math.abs(topScale - 1.0) > 0.01) {
            const pos = g.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const frac = Math.max(0, Math.min(1, (pos.getZ(i) + extH * 0.5) / extH));
              const sc = 1.0 + (topScale - 1.0) * frac;
              pos.setXY(i, pos.getX(i) * sc, pos.getY(i) * sc);
            }
            pos.needsUpdate = true; g.computeVertexNormals();
          } else if (mode === "extrude" && Math.abs(taperDeg) > 0.5) {
            const pos = g.attributes.position, tanT = Math.tan((taperDeg * Math.PI) / 180);
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i), y = pos.getY(i), dist = Math.hypot(x, y);
              const frac = Math.max(0, Math.min(1, (pos.getZ(i) + extH * 0.5) / extH));
              if (dist > 0.2) { const sc = Math.max(0.15, (dist + frac * extH * tanT) / dist); pos.setXY(i, x * sc, y * sc); }
            }
            pos.needsUpdate = true; g.computeVertexNormals();
          }
          geoms.push(orient(g));
        }
      }
      return mergeSimpleGeometries(geoms);
    }
    return new THREE.BoxGeometry(20, 10, 20);
  }

  // =========================================================================
  // APLICAR EXTENT TYPE FUSION 360 (DISTANCIA / HASTA OBJETO / TODO / SIMÉTRICO)
  // =========================================================================
  function applyExtrudeExtent(f) {
    if (!f || f.type !== "sketch_feature") return;
    const ext = String(f.extent_type || "distance");
    const plane = String(f.plane || "XY").toUpperCase();
    if (ext === "all") {
      const gb = getGlobalBoundsCad(f.id);
      if (plane === "XY") {
        f.h = Math.max(4, r1((gb.maxZ - gb.minZ) + 4));
        f.z = r1(gb.minZ - 2);
      } else if (plane === "XZ") {
        f.h = Math.max(4, r1((gb.maxY - gb.minY) + 4));
        f.y = r1(0.5 * (gb.minY + gb.maxY));
      } else {
        f.h = Math.max(4, r1((gb.maxX - gb.minX) + 4));
        f.x = r1(0.5 * (gb.minX + gb.maxX));
      }
    } else if (ext === "to_object" && f.extent_target_id) {
      const target = st.features.find((x) => x.id === f.extent_target_id);
      if (target) {
        const tb = featureBoundsCad(target);
        if (plane === "XY") {
          const z0 = Number(f.z) || 0;
          const dist = Math.abs(tb.maxZ - z0) > 0.5 ? tb.maxZ - z0 : tb.minZ - z0;
          if (dist >= 0.8) f.h = r1(dist);
          else { f.z = r1(tb.minZ); f.h = Math.max(2, r1(Math.abs(z0 - tb.minZ))); }
        } else if (plane === "XZ") {
          f.h = Math.max(2, r1(Math.abs(tb.maxY - (Number(f.y) || 0)) || 12));
        } else {
          f.h = Math.max(2, r1(Math.abs(tb.maxX - (Number(f.x) || 0)) || 12));
        }
      }
    }
  }

  // =========================================================================
  // FLECHA 3D INTERACTIVA DE EXTRUSIÓN (GIZMO ARRASTRABLE ESTILO FUSION 360)
  // =========================================================================
  function rebuildExtrudeArrowGizmo() {
    clearGroup(extrudeArrowGroup);
    arrowPickMeshes.length = 0;
    if (!extrudeArrowGroup || st.viewMode !== "design") return;
    const f = st.features.find((x) => x.id === st.selectedId);
    if (!f || f.visible === false) return;
    if (!getActiveTimelineFeatures().some((x) => x.id === f.id)) return;
    const isExtrudable =
      (f.type === "sketch_feature" && ["extrude", "shell", "loft"].includes(String(f.mode_3d || "extrude").toLowerCase())) ||
      ["box", "cylinder", "tube", "cone"].includes(f.type);
    if (!isExtrudable) return;

    const plane = f.type === "sketch_feature" ? String(f.plane || "XY").toUpperCase() : "XY";
    const b = featureBoundsCad(f);
    const isCut = f.op === "cut";
    const col = isCut ? 0xe11d48 : 0x2563eb;

    // Origen y dirección de la flecha en espacio Three.js Y-up
    let anchorThree, dirThree;
    if (plane === "XZ") {
      anchorThree = new THREE.Vector3(0.5 * (b.minX + b.maxX), 0.5 * (b.minZ + b.maxZ), -b.maxY);
      dirThree = new THREE.Vector3(0, 0, -1);
    } else if (plane === "YZ") {
      anchorThree = new THREE.Vector3(b.maxX, 0.5 * (b.minZ + b.maxZ), -0.5 * (b.minY + b.maxY));
      dirThree = new THREE.Vector3(1, 0, 0);
    } else {
      anchorThree = new THREE.Vector3(0.5 * (b.minX + b.maxX), b.maxZ, -0.5 * (b.minY + b.maxY));
      dirThree = new THREE.Vector3(0, 1, 0);
    }

    const holder = new THREE.Group();
    holder.position.copy(anchorThree);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirThree);
    holder.quaternion.copy(quat);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 16, 12),
      new THREE.MeshBasicMaterial({ color: col })
    );
    shaft.position.y = 8;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(3.4, 8.5, 16),
      new THREE.MeshBasicMaterial({ color: col })
    );
    tip.position.y = 19;
    // Zona táctil amplia invisible para arrastrar con facilidad
    const grab = new THREE.Mesh(
      new THREE.CylinderGeometry(5.5, 5.5, 26, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    grab.position.y = 13;
    grab.userData = { pickKind: "extrude_arrow", featureId: f.id, plane, anchorThree, dirThree };
    tip.userData = grab.userData;
    shaft.userData = grab.userData;

    holder.add(shaft, tip, grab);
    extrudeArrowGroup.add(holder);
    arrowPickMeshes.push(grab, tip, shaft);
  }

  // =========================================================================
  // PLANOS DE ORIGEN (PICKER AL CREAR BOCETO) Y PLANOS DE CONSTRUCCIÓN
  // =========================================================================
  function rebuildOriginAndConstructPlanes() {
    clearGroup(originPlanesGroup);
    clearGroup(constructPlanesGroup);
    planePickMeshes.length = 0;

    // 1) Planos de Origen XY, XZ, YZ (visibles cuando st.pickingSketchPlane o st.showOrigin)
    if (originPlanesGroup && (st.pickingSketchPlane || st.showOrigin)) {
      const sz = st.pickingSketchPlane ? 52 : 24;
      const op = st.pickingSketchPlane ? 0.34 : 0.10;
      const defs = [
        { plane: "XY", rot: [-Math.PI / 2, 0, 0], pos: [sz * 0.5, 0.08, -sz * 0.5], col: 0xf97316 },
        { plane: "XZ", rot: [0, 0, 0], pos: [sz * 0.5, sz * 0.5, 0], col: 0x3b82f6 },
        { plane: "YZ", rot: [0, Math.PI / 2, 0], pos: [0, sz * 0.5, -sz * 0.5], col: 0x16a34a },
      ];
      for (const d of defs) {
        const g = new THREE.PlaneGeometry(sz, sz);
        const m = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({ color: d.col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })
        );
        m.rotation.set(...d.rot);
        m.position.set(...d.pos);
        const ed = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: d.col }));
        m.add(ed);
        m.userData = { pickKind: "origin_plane", plane: d.plane, offset: 0 };
        originPlanesGroup.add(m);
        if (st.pickingSketchPlane) planePickMeshes.push(m);
      }
    }

    // 2) Planos de Construcción creados por el usuario (Offset Plane / Midplane)
    if (constructPlanesGroup) {
      for (const cp of st.constructionPlanes) {
        if (cp.visible === false) continue;
        const g = new THREE.PlaneGeometry(76, 76);
        const m = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: st.pickingSketchPlane ? 0.38 : 0.18, side: THREE.DoubleSide, depthWrite: false })
        );
        if (cp.basePlane === "XZ") { m.position.set(0, 20, -(Number(cp.offset) || 0)); }
        else if (cp.basePlane === "YZ") { m.rotation.y = Math.PI / 2; m.position.set(Number(cp.offset) || 0, 20, 0); }
        else { m.rotation.x = -Math.PI / 2; m.position.set(0, Number(cp.offset) || 0, 0); }
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xea580c })));
        m.userData = { pickKind: "construct_plane", plane: cp.basePlane, offset: Number(cp.offset) || 0, planeId: cp.id, name: cp.name };
        constructPlanesGroup.add(m);
        planePickMeshes.push(m);
      }
    }
  }

  function updateSectionClipping() {
    if (!renderer) return;
    if (!st.section.enabled) {
      renderer.localClippingEnabled = false;
      sectionPlane = null;
      if (designGroup) designGroup.traverse((o) => { if (o.material) o.material.clippingPlanes = []; });
      if (csgMesh && csgMesh.material) csgMesh.material.clippingPlanes = [];
      return;
    }
    renderer.localClippingEnabled = true;
    const p = Number(st.section.pos) || 0;
    // Convertir plano CAD -> Three.js Y-up: X->X, Y->-Z, Z->Y
    if (st.section.axis === "X") sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), p);
    else if (st.section.axis === "Z") sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), p);
    else sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -p);

    if (designGroup) designGroup.traverse((o) => { if (o.material) o.material.clippingPlanes = [sectionPlane]; });
    if (csgMesh && csgMesh.material) csgMesh.material.clippingPlanes = [sectionPlane];
  }

  function rebuildMeasureOverlay() {
    clearGroup(measureGroup);
    if (!measureGroup || !st.measurePts.length) return;
    for (const mp of st.measurePts) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(1.8, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      );
      dot.position.copy(mp.three);
      measureGroup.add(dot);
    }
    if (st.measurePts.length >= 2) {
      const g = new THREE.BufferGeometry().setFromPoints([st.measurePts[0].three, st.measurePts[1].three]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x0ea5e9 }));
      measureGroup.add(line);
    }
  }

  // =========================================================================
  // DIÁLOGO FLOTANTE DE OPERACIÓN EN VIVO ESTILO FUSION 360
  // (Cada acción permite definir cuánto modificar con vista previa 3D en vivo)
  // =========================================================================
  function openOpDialog(cfg) {
    if (st.opDialog) cancelOpDialog(true);
    st.opDialog = cfg;
    st.pickingSketchPlane = false;
    st.inspectMode = null;
    st.viewMode = "design";
    if (cfg.onApply) cfg.onApply(cfg.params);
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    renderOpDialog(true);
  }

  function commitOpDialog(silent = false) {
    const d = st.opDialog;
    if (!d) return;
    if (d.preSnap) {
      st.undo3D.push(d.preSnap);
      if (st.undo3D.length > 45) st.undo3D.shift();
      st.redo3D.length = 0;
    }
    const msg = d.getDoneMsg ? d.getDoneMsg(d.params) : L("✅ Operación aplicada", "✅ Operation applied");
    st.opDialog = null;
    const el = hostEl?.querySelector("#f360-op-dialog");
    if (el) { el.classList.add("hidden"); el.innerHTML = ""; }
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    if (!silent && msg) showToast(msg, 2600);
  }

  function cancelOpDialog(silent = false) {
    const d = st.opDialog;
    if (!d) return;
    if (d.preSnap) {
      st.features = d.preSnap.features;
      st.constructionPlanes = d.preSnap.constructionPlanes || [];
      st.selectedId = d.preSnap.selectedId;
      st.rollbackIndex = d.preSnap.rollbackIndex ?? null;
    }
    st.opDialog = null;
    st.selectedFace = null;
    st.selectedProfile = null;
    clearFaceHighlight();
    const el = hostEl?.querySelector("#f360-op-dialog");
    if (el) { el.classList.add("hidden"); el.innerHTML = ""; }
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    if (!silent) showToast(L("✕ Operación cancelada", "✕ Operation cancelled"), 1500);
  }

  function syncOpDialogFromArrow(feat) {
    const d = st.opDialog;
    if (!d || d.kind !== "extrude" || d.targetId !== feat.id) return;
    d.params.dist = Number(feat.h) || 10;
    d.params.op = feat.op || "join";
    const el = hostEl?.querySelector("#f360-op-dialog");
    if (!el) return;
    const inp = el.querySelector('[data-op-field="dist"]');
    const rng = el.querySelector('[data-op-range="dist"]');
    if (inp && document.activeElement !== inp) inp.value = r1(d.params.dist);
    if (rng) rng.value = Math.max(Number(rng.min) || 0, Math.min(Number(rng.max) || 150, d.params.dist));
    el.querySelectorAll('[data-op-pill="op"]').forEach((b) => {
      b.classList.toggle("active", b.dataset.opVal === d.params.op);
    });
  }

  function renderOpDialog(autoFocus = false) {
    const el = hostEl?.querySelector("#f360-op-dialog");
    if (!el) return;
    const d = st.opDialog;
    if (!d) { el.classList.add("hidden"); el.innerHTML = ""; return; }

    const fields = d.getFields(d.params);
    el.classList.remove("hidden");
    el.innerHTML = `
      <div class="f360-opd-head">
        <span class="f360-opd-title">${cadIcon(d.icon || "extrude", 17)} ${d.title}</span>
        <button type="button" id="btn-op-x" class="f360-opd-x" title="${L("Cancelar (Esc)", "Cancel (Esc)")}">✕</button>
      </div>
      ${d.subtitle ? `<div class="f360-opd-sub">${d.subtitle}</div>` : ""}
      <div class="f360-opd-body">
        ${fields
          .map((f) => {
            if (f.type === "info") {
              return `<div class="f360-opd-info">${f.text}</div>`;
            }
            if (f.type === "pills") {
              const curV = String(d.params[f.key] ?? "");
              return `<div class="f360-opd-row">
                <label class="f360-opd-lbl">${f.label}</label>
                <div class="f360-opd-pills">
                  ${f.options
                    .map(
                      (o) => `<button type="button" class="f360-opd-pill ${curV === String(o.value) ? "active" : ""} ${o.cls || ""}" data-op-pill="${f.key}" data-op-val="${o.value}" data-op-rerender="${f.rerender ? "1" : ""}">${o.label}</button>`
                    )
                    .join("")}
                </div>
              </div>`;
            }
            if (f.type === "select") {
              const curV = String(d.params[f.key] ?? "");
              return `<div class="f360-opd-row">
                <label class="f360-opd-lbl">${f.label}</label>
                <select class="f360-opd-sel" data-op-field="${f.key}" data-op-kind="select" data-op-rerender="${f.rerender ? "1" : ""}">
                  ${f.options.map((o) => `<option value="${o.value}" ${curV === String(o.value) ? "selected" : ""}>${o.label}</option>`).join("")}
                </select>
              </div>`;
            }
            if (f.type === "text") {
              return `<div class="f360-opd-row">
                <label class="f360-opd-lbl">${f.label}</label>
                <input type="text" class="f360-opd-inp" maxlength="${f.maxLength || 18}" value="${d.params[f.key] ?? ""}" data-op-field="${f.key}" data-op-kind="text" />
              </div>`;
            }
            // number + optional slider
            const val = Number(d.params[f.key] ?? 0);
            const mn = f.min ?? -200, mx = f.max ?? 250, stp = f.step ?? 1;
            const sMin = f.sMin ?? mn, sMax = f.sMax ?? Math.min(mx, 120);
            return `<div class="f360-opd-row">
              <div class="f360-opd-num-top">
                <label class="f360-opd-lbl">${f.label}</label>
                <div class="f360-opd-num-wrap">
                  <input type="number" class="f360-opd-num" value="${val}" min="${mn}" max="${mx}" step="${stp}" data-op-field="${f.key}" data-op-kind="number" />
                  ${f.unit ? `<span class="f360-opd-unit">${f.unit}</span>` : ""}
                </div>
              </div>
              ${
                f.slider !== false
                  ? `<input type="range" class="f360-opd-range" min="${sMin}" max="${sMax}" step="${stp}" value="${Math.max(sMin, Math.min(sMax, val))}" data-op-range="${f.key}" />`
                  : ""
              }
            </div>`;
          })
          .join("")}
      </div>
      <div class="f360-opd-foot">
        <button type="button" id="btn-op-cancel" class="f360-opd-btn-cancel">${L("Cancelar", "Cancel")}</button>
        <button type="button" id="btn-op-ok" class="f360-opd-btn-ok">✓ ${d.confirmLabel || L("Aceptar", "OK")}</button>
      </div>
    `;

    const applyLive = () => {
      if (d.onApply) d.onApply(d.params);
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
    };

    el.querySelector("#btn-op-x").addEventListener("click", () => cancelOpDialog());
    el.querySelector("#btn-op-cancel").addEventListener("click", () => cancelOpDialog());
    el.querySelector("#btn-op-ok").addEventListener("click", () => commitOpDialog());

    el.querySelectorAll("[data-op-field]").forEach((inp) => {
      const k = inp.dataset.opField;
      const kind = inp.dataset.opKind;
      const rerender = inp.dataset.opRerender === "1";
      const onVal = () => {
        if (kind === "number") {
          const v = Number(inp.value);
          if (!Number.isFinite(v)) return;
          d.params[k] = v;
          const rng = el.querySelector(`[data-op-range="${k}"]`);
          if (rng) rng.value = Math.max(Number(rng.min), Math.min(Number(rng.max), v));
        } else {
          d.params[k] = inp.value;
        }
        applyLive();
        if (rerender) renderOpDialog(false);
      };
      inp.addEventListener(kind === "select" ? "change" : "input", onVal);
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); commitOpDialog(); }
        else if (ev.key === "Escape") { ev.preventDefault(); cancelOpDialog(); }
      });
    });

    el.querySelectorAll("[data-op-range]").forEach((rng) => {
      const k = rng.dataset.opRange;
      rng.addEventListener("input", () => {
        const v = Number(rng.value);
        d.params[k] = v;
        const num = el.querySelector(`[data-op-field="${k}"]`);
        if (num) num.value = v;
        applyLive();
      });
    });

    el.querySelectorAll("[data-op-pill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.opPill;
        d.params[k] = btn.dataset.opVal;
        applyLive();
        if (btn.dataset.opRerender === "1") {
          renderOpDialog(false);
        } else {
          el.querySelectorAll(`[data-op-pill="${k}"]`).forEach((b2) => b2.classList.toggle("active", b2 === btn));
        }
      });
    });

    if (autoFocus) {
      const firstNum = el.querySelector('input[type="number"], input[type="text"]');
      if (firstNum) { firstNum.focus(); firstNum.select(); }
    }
  }

  // ---- 1) Diálogo EXTRUIR (Distancia / Hasta Objeto / Todo + Dirección + Taper + Chaflán + Sync Flecha 3D) ----
  function openExtrudeDialog(feat, preSnap, faceCtx = null) {
    const plane = feat.type === "sketch_feature" ? String(feat.plane || "XY").toUpperCase() : "XY";
    const basePos = { x: Number(feat.x) || 0, y: Number(feat.y) || 0, z: Number(feat.z) || 0 };
    const initDist = Math.max(0.5, Number(feat.h) || 10);
    const otherBodies = () =>
      st.features.filter(
        (x) => x.id !== feat.id && !(x.type === "sketch_feature" && String(x.mode_3d || "").toLowerCase() === "sketch_only")
      );
    openOpDialog({
      kind: "extrude",
      icon: feat.op === "cut" ? "cut_tile" : "extrude",
      title: L("EXTRUIR (EXTRUDE)", "EXTRUDE"),
      subtitle: feat.name || L("Extrusión 3D", "3D Extrude"),
      preSnap,
      targetId: feat.id,
      params: {
        op: feat.op || "join",
        extent_type: feat.extent_type || "distance",
        extent_target_id: feat.extent_target_id || (otherBodies()[0]?.id || ""),
        dist: initDist,
        dir: feat.symmetric ? "sym" : "normal",
        taper_deg: Number(feat.taper_deg) || 0,
        chamfer_mm: Number(feat.chamfer_mm) || 0,
      },
      getFields: (p) => {
        const list = [
          {
            type: "pills", key: "op", label: L("Operación", "Operation"),
            options: [
              { value: "join", label: `➕ ${L("Unir", "Join")}` },
              { value: "cut", label: `➖ ${L("Cortar", "Cut")}`, cls: "is-cut" },
              { value: "intersect", label: `✖️ ${L("Inter.", "Int.")}` },
            ],
          },
          {
            type: "select", key: "extent_type", label: L("Tipo de Extensión", "Extent Type"), rerender: true,
            options: [
              { value: "distance", label: L("Distancia (mm)", "Distance (mm)") },
              { value: "to_object", label: L("Hasta Objeto", "To Object") },
              { value: "all", label: L("Todo (Pasante)", "All (Through)") },
            ],
          },
        ];
        if (p.extent_type === "to_object") {
          list.push({
            type: "select", key: "extent_target_id", label: L("Objeto Destino", "Target Body"),
            options: [
              { value: "", label: L("Elegir cuerpo...", "Pick body...") },
              ...otherBodies().map((o) => ({ value: o.id, label: o.name || o.type })),
            ],
          });
        } else if (p.extent_type === "all") {
          list.push({ type: "info", text: `↕️ ${L("Pasante completo calculado:", "Auto through distance:")} ${r1(feat.h)} mm` });
        } else {
          list.push({
            type: "number", key: "dist", label: L("Distancia", "Distance"), unit: "mm",
            min: 0.5, max: 220, sMin: 1, sMax: 80, step: 0.5, slider: true,
          });
          list.push({
            type: "pills", key: "dir", label: L("Dirección", "Direction"),
            options: [
              { value: "normal", label: `⬆ ${L("Normal", "1 Side")}` },
              { value: "flip", label: `⬇ ${L("Invertir", "Flip")}` },
              { value: "sym", label: `⇳ ${L("Simétrico", "Symm.")}` },
            ],
          });
        }
        if (feat.type === "sketch_feature") {
          list.push({ type: "number", key: "taper_deg", label: L("Ángulo Taper", "Taper Angle"), unit: "°", min: -35, max: 35, sMin: -25, sMax: 25, step: 1, slider: true });
          list.push({ type: "number", key: "chamfer_mm", label: L("Chaflán / Bisel", "Chamfer"), unit: "mm", min: 0, max: 12, sMin: 0, sMax: 6, step: 0.2, slider: false });
        }
        return list;
      },
      onApply: (p) => {
        feat.op = p.op || "join";
        feat.extent_type = p.extent_type || "distance";
        feat.extent_target_id = p.extent_target_id || "";
        feat.symmetric = p.dir === "sym";
        if (feat.type === "sketch_feature") {
          feat.mode_3d = "extrude";
          feat.taper_deg = Number(p.taper_deg) || 0;
          feat.chamfer_mm = Math.max(0, Number(p.chamfer_mm) || 0);
        }
        if (p.extent_type === "distance") {
          const dist = Math.max(0.5, r1(p.dist || 10));
          feat.h = dist;
          const flipSign = p.dir === "flip" ? -1 : 1;
          if (faceCtx) {
            const cutSign = p.op === "cut" ? -1 : 1;
            if (plane === "XY") {
              const dirZ = cutSign * flipSign * (faceCtx.normalCad.z >= 0 ? 1 : -1);
              feat.z = p.dir === "sym" ? r1(faceCtx.centerCad.z - dist * 0.5) : dirZ > 0 ? r1(faceCtx.centerCad.z - 0.15) : r1(faceCtx.centerCad.z - dist + 0.15);
            } else if (plane === "XZ") {
              const dirY = cutSign * flipSign * (faceCtx.normalCad.y >= 0 ? 1 : -1);
              feat.y = p.dir === "sym" ? r1(faceCtx.centerCad.y) : r1(faceCtx.centerCad.y + dirY * (dist * 0.5 - 0.15));
            } else {
              const dirX = cutSign * flipSign * (faceCtx.normalCad.x >= 0 ? 1 : -1);
              feat.x = p.dir === "sym" ? r1(faceCtx.centerCad.x) : r1(faceCtx.centerCad.x + dirX * (dist * 0.5 - 0.15));
            }
          } else {
            if (plane === "XY") {
              const cutSign = p.op === "cut" ? -1 : 1;
              const dirZ = cutSign * flipSign;
              feat.z = p.dir === "sym" ? r1(basePos.z - dist * 0.5) : dirZ > 0 ? basePos.z : r1(basePos.z - dist);
            } else if (plane === "XZ") {
              feat.y = p.dir === "sym" ? basePos.y : r1(basePos.y + (flipSign < 0 ? -dist * 0.5 : 0));
            } else {
              feat.x = p.dir === "sym" ? basePos.x : r1(basePos.x + (flipSign < 0 ? -dist * 0.5 : 0));
            }
          }
        } else {
          applyExtrudeExtent(feat);
        }
      },
      getDoneMsg: (p) => L(`✅ Extrusión aplicada (${r1(feat.h)} mm · ${p.op === "cut" ? "Cortar" : p.op === "intersect" ? "Inter." : "Unir"})`, `✅ Extrude applied (${r1(feat.h)} mm)`),
    });
  }

  // ---- 2) Diálogo EMPALME / FILLET (F) (con radio exacto en mm y vista previa 3D en vivo!) ----
  function openFilletDialog(feat, preSnap) {
    if (!feat) return;
    const hasRectEnts = feat.type === "sketch_feature" && (feat.entities || []).some((e) => e.kind === "rect");
    const initCornerR = hasRectEnts ? Number((feat.entities || []).find((e) => e.kind === "rect")?.fillet || 0) : 0;
    const initPrimary = feat.type === "box"
      ? (Number(feat.fillet) > 0 ? Number(feat.fillet) : 3)
      : feat.type === "sketch_feature"
      ? (Number(feat.chamfer_mm) > 0 ? Number(feat.chamfer_mm) : 1.2)
      : (Number(feat.smooth) > 0 ? Number(feat.smooth) : 1.5);
    openOpDialog({
      kind: "fillet",
      icon: "fillet_3d",
      title: L("EMPALME / FILLET (F)", "FILLET / CHAMFER (F)"),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: {
        radius: initPrimary,
        corner_r: initCornerR,
        smooth: Number(feat.smooth) || 0,
      },
      getFields: () => {
        if (feat.type === "box") {
          return [
            { type: "number", key: "radius", label: L("Radio Fillet Esquinas", "Corner Fillet Radius"), unit: "mm", min: 0, max: 40, sMin: 0, sMax: 20, step: 0.5, slider: true },
            { type: "number", key: "smooth", label: L("Suavizado 3D (CSG)", "3D CSG Fillet Blend"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true },
          ];
        }
        if (feat.type === "sketch_feature") {
          const out = [
            { type: "number", key: "radius", label: L("Fillet / Chaflán Bordes", "Edge Bevel / Fillet"), unit: "mm", min: 0, max: 12, sMin: 0, sMax: 6, step: 0.2, slider: true },
          ];
          if (hasRectEnts) {
            out.push({ type: "number", key: "corner_r", label: L("Radio Esquinas Perfil", "Profile Corner Radius"), unit: "mm", min: 0, max: 25, sMin: 0, sMax: 18, step: 0.5, slider: true });
          }
          out.push({ type: "number", key: "smooth", label: L("Suavizado 3D (CSG)", "3D CSG Blend"), unit: "mm", min: 0, max: 6, sMin: 0, sMax: 5, step: 0.5, slider: true });
          return out;
        }
        return [
          { type: "number", key: "radius", label: L("Radio Fillet / Suavizado", "Fillet / Blend Radius"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true },
        ];
      },
      onApply: (p) => {
        const rv = Math.max(0, Number(p.radius) || 0);
        if (feat.type === "box") {
          feat.fillet = rv;
          feat.smooth = Math.max(0, Number(p.smooth) || 0);
        } else if (feat.type === "sketch_feature") {
          feat.chamfer_mm = rv;
          feat.smooth = Math.max(0, Number(p.smooth) || 0);
          if (hasRectEnts) {
            for (const e of feat.entities || []) {
              if (e.kind === "rect") e.fillet = Math.max(0, Number(p.corner_r) || 0);
            }
          }
        } else {
          feat.smooth = rv;
        }
      },
      getDoneMsg: (p) => L(`✅ Empalme (Fillet) aplicado: ${r1(p.radius)} mm`, `✅ Fillet applied: ${r1(p.radius)} mm`),
    });
  }

  // ---- 2B) Diálogo FILLET MÚLTIPLE (para múltiples caras/aristas seleccionadas con Ctrl+Clic!) ----
  function openMultiFilletDialog(featureIds, preSnap) {
    const uniq = Array.from(new Set(featureIds)).map((id) => st.features.find((x) => x.id === id)).filter(Boolean);
    if (!uniq.length) return;
    if (uniq.length === 1) { openFilletDialog(uniq[0], preSnap); return; }
    const initR = 1.5;
    openOpDialog({
      kind: "fillet",
      icon: "fillet_3d",
      title: L(`EMPALME / FILLET (${uniq.length} cuerpos)`, `FILLET (${uniq.length} bodies)`),
      subtitle: uniq.map((f) => f.name || f.type).join(" + ").slice(0, 48),
      preSnap,
      targetId: uniq[0].id,
      params: { radius: initR, smooth: 0 },
      getFields: () => [
        { type: "number", key: "radius", label: L("Radio Fillet / Chaflán", "Fillet / Bevel Radius"), unit: "mm", min: 0, max: 16, sMin: 0, sMax: 10, step: 0.2, slider: true },
        { type: "number", key: "smooth", label: L("Suavizado 3D (CSG)", "3D CSG Blend"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true },
      ],
      onApply: (p) => {
        const rv = Math.max(0, Number(p.radius) || 0);
        const sm = Math.max(0, Number(p.smooth) || 0);
        for (const f of uniq) {
          if (f.type === "box") { f.fillet = rv; f.smooth = sm; }
          else if (f.type === "sketch_feature") { f.chamfer_mm = rv; f.smooth = sm; }
          else { f.smooth = Math.max(rv, sm); }
        }
      },
      getDoneMsg: (p) => L(`✅ Fillet aplicado a ${uniq.length} cuerpos (${r1(p.radius)} mm)`, `✅ Fillet applied to ${uniq.length} bodies (${r1(p.radius)} mm)`),
    });
  }

  // ---- 3) Diálogo VACIADO / SHELL (Grosor pared + piso + altura en mm) ----
  function openShellDialog(feat, preSnap, boxCtx = null) {
    openOpDialog({
      kind: "shell",
      icon: "shell",
      title: L("VACIADO / CARCASA (SHELL)", "SHELL"),
      subtitle: feat.name || L("Carcasa hueca", "Hollow shell"),
      preSnap,
      targetId: feat.id,
      params: {
        wall_mm: Number(feat.wall_mm) || 2.6,
        floor_mm: Number(feat.floor_mm) || 2.4,
        h: Number(feat.h) || 20,
      },
      getFields: () => {
        const out = [
          { type: "number", key: "wall_mm", label: L("Grosor de Pared", "Wall Thickness"), unit: "mm", min: 0.8, max: 15, sMin: 1, sMax: 10, step: 0.2, slider: true },
          { type: "number", key: "floor_mm", label: L("Grosor de Piso", "Floor Thickness"), unit: "mm", min: 0.8, max: 25, sMin: 1, sMax: 12, step: 0.2, slider: true },
        ];
        if (!boxCtx) {
          out.push({ type: "number", key: "h", label: L("Altura Total", "Total Height"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 80, step: 1, slider: true });
        }
        return out;
      },
      onApply: (p) => {
        const wall = Math.max(0.8, Number(p.wall_mm) || 2.6);
        const floor = Math.max(0.8, Number(p.floor_mm) || 2.4);
        if (boxCtx) {
          feat.w = Math.max(2, r1((Number(boxCtx.w) || 20) - wall * 2));
          feat.d = Math.max(2, r1((Number(boxCtx.d) || 20) - wall * 2));
          feat.h = Math.max(2, Number(boxCtx.h) || 12);
          feat.fillet = Math.max(0, r1((Number(boxCtx.fillet) || 0) - wall * 0.4));
          feat.z = r1((Number(boxCtx.z) || 0) + floor);
        } else {
          feat.mode_3d = "shell";
          feat.wall_mm = wall;
          feat.floor_mm = floor;
          feat.h = Math.max(2, Number(p.h) || 20);
        }
      },
      getDoneMsg: (p) => L(`✅ Vaciado (Shell) aplicado: pared ${r1(p.wall_mm)} mm · piso ${r1(p.floor_mm)} mm`, `✅ Shell applied: wall ${r1(p.wall_mm)} mm`),
    });
  }

  // ---- 4) Diálogo REVOLUCIÓN (Ángulo° + Offset + Operación) ----
  function openRevolveDialog(feat, preSnap) {
    openOpDialog({
      kind: "revolve",
      icon: "revolve",
      title: L("REVOLUCIÓN (REVOLVE)", "REVOLVE"),
      subtitle: feat.name || "Revolve",
      preSnap,
      targetId: feat.id,
      params: {
        op: feat.op || "join",
        revolve_deg: Number(feat.revolve_deg) || 360,
        offset_mm: Number(feat.offset_mm) || 0,
      },
      getFields: () => [
        {
          type: "pills", key: "op", label: L("Operación", "Operation"),
          options: [
            { value: "join", label: `➕ ${L("Unir", "Join")}` },
            { value: "cut", label: `➖ ${L("Cortar", "Cut")}`, cls: "is-cut" },
          ],
        },
        { type: "number", key: "revolve_deg", label: L("Ángulo de Giro", "Revolve Angle"), unit: "°", min: 15, max: 360, sMin: 15, sMax: 360, step: 5, slider: true },
        { type: "number", key: "offset_mm", label: L("Desfase Perfil", "Profile Offset"), unit: "mm", min: -10, max: 20, sMin: -6, sMax: 12, step: 0.5, slider: true },
      ],
      onApply: (p) => {
        feat.mode_3d = "revolve";
        feat.op = p.op || "join";
        feat.revolve_deg = Math.max(15, Math.min(360, Number(p.revolve_deg) || 360));
        feat.offset_mm = Number(p.offset_mm) || 0;
      },
      getDoneMsg: (p) => L(`✅ Revolución aplicada (${p.revolve_deg}°)`, `✅ Revolve applied (${p.revolve_deg}°)`),
    });
  }

  // ---- 5) Diálogo LOFT (Altura + Escala Tapa + Offset) ----
  function openLoftDialog(feat, preSnap) {
    openOpDialog({
      kind: "loft",
      icon: "loft",
      title: L("TRANSICIÓN (LOFT)", "LOFT"),
      subtitle: feat.name || "Loft",
      preSnap,
      targetId: feat.id,
      params: {
        op: feat.op || "join",
        h: Number(feat.h) || 24,
        top_scale: Number(feat.top_scale) || 0.65,
        offset_mm: Number(feat.offset_mm) || 0,
      },
      getFields: () => [
        {
          type: "pills", key: "op", label: L("Operación", "Operation"),
          options: [
            { value: "join", label: `➕ ${L("Unir", "Join")}` },
            { value: "cut", label: `➖ ${L("Cortar", "Cut")}`, cls: "is-cut" },
          ],
        },
        { type: "number", key: "h", label: L("Altura", "Height"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 90, step: 1, slider: true },
        { type: "number", key: "top_scale", label: L("Escala Tapa", "Top Scale"), unit: "×", min: 0.2, max: 2.2, sMin: 0.2, sMax: 2.0, step: 0.05, slider: true },
        { type: "number", key: "offset_mm", label: L("Desfase Base", "Base Offset"), unit: "mm", min: -10, max: 20, sMin: -6, sMax: 12, step: 0.5, slider: false },
      ],
      onApply: (p) => {
        feat.mode_3d = "loft";
        feat.op = p.op || "join";
        feat.h = Math.max(2, Number(p.h) || 24);
        feat.top_scale = Math.max(0.2, Math.min(2.2, Number(p.top_scale) || 0.65));
        feat.offset_mm = Number(p.offset_mm) || 0;
      },
      getDoneMsg: (p) => L(`✅ Loft aplicado (H=${r1(p.h)} mm · Tapa ×${p.top_scale})`, `✅ Loft applied (H=${r1(p.h)} mm)`),
    });
  }

  // ---- 6) Diálogo BARRENO / TORNILLO (H) ----
  function openHoleDialog(feat, preSnap, faceCtx = null) {
    openOpDialog({
      kind: "hole",
      icon: "hole",
      title: L("BARRENO / TORNILLO (H)", "HOLE (H)"),
      subtitle: faceCtx ? faceCtx.label : (feat.name || L("Barreno Métrico", "Metric Hole")),
      preSnap,
      targetId: feat.id,
      params: {
        metric: feat.metric || "M4",
        head_type: feat.head_type || "through",
        h: Number(feat.h) || 16,
        x: r1(feat.x || 0),
        y: r1(feat.y || 0),
      },
      getFields: () => [
        {
          type: "select", key: "metric", label: L("Métrica Tornillo", "Metric Screw"),
          options: ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8"].map((m) => ({ value: m, label: m })),
        },
        {
          type: "select", key: "head_type", label: L("Tipo de Cabeza", "Head Type"),
          options: [
            { value: "through", label: L("Pasante", "Through") },
            { value: "countersink", label: L("Avellanado", "Countersink") },
            { value: "counterbore", label: L("Caja Cilíndrica", "Counterbore") },
            { value: "hex_nut", label: L("Tuerca Hex", "Hex Nut") },
          ],
        },
        { type: "number", key: "h", label: L("Profundidad", "Depth"), unit: "mm", min: 2, max: 180, sMin: 2, sMax: 60, step: 1, slider: true },
        { type: "number", key: "x", label: "Pos X", unit: "mm", min: -120, max: 120, step: 1, slider: false },
        { type: "number", key: "y", label: "Pos Y", unit: "mm", min: -120, max: 120, step: 1, slider: false },
      ],
      onApply: (p) => {
        feat.metric = p.metric || "M4";
        feat.head_type = p.head_type || "through";
        feat.h = Math.max(2, Number(p.h) || 16);
        feat.x = Number(p.x) || 0;
        feat.y = Number(p.y) || 0;
        feat.name = L(`Barreno ${feat.metric}`, `${feat.metric} Hole`);
        if (faceCtx && faceCtx.plane === "XY") {
          feat.z = faceCtx.normalCad.z >= 0 ? r1(faceCtx.centerCad.z - feat.h + 2) : r1(faceCtx.centerCad.z - 2);
        }
      },
      getDoneMsg: (p) => L(`✅ Barreno ${p.metric} aplicado (${r1(p.h)} mm)`, `✅ ${p.metric} Hole applied (${r1(p.h)} mm)`),
    });
  }

  // ---- 7) Diálogo PLANO DE CONSTRUCCIÓN (Plano de Desfase / Plano Medio) ----
  function openConstructPlaneDialog(cp, preSnap, isMid = false) {
    openOpDialog({
      kind: isMid ? "midplane" : "offset_plane",
      icon: isMid ? "midplane" : "offset_plane",
      title: isMid ? L("PLANO MEDIO", "MIDPLANE") : L("PLANO DE DESFASE", "OFFSET PLANE"),
      subtitle: L("Clic en el plano naranja después para bocetar", "Click the orange plane afterwards to sketch"),
      preSnap,
      targetPlaneId: cp.id,
      params: {
        basePlane: cp.basePlane || "XY",
        offset: r1(cp.offset || 0),
      },
      getFields: () => [
        {
          type: "pills", key: "basePlane", label: L("Plano Base", "Base Plane"),
          options: [
            { value: "XY", label: "XY" },
            { value: "XZ", label: "XZ" },
            { value: "YZ", label: "YZ" },
          ],
        },
        { type: "number", key: "offset", label: L("Distancia / Desfase", "Offset Distance"), unit: "mm", min: -150, max: 180, sMin: -60, sMax: 80, step: 1, slider: true },
      ],
      onApply: (p) => {
        cp.basePlane = p.basePlane || "XY";
        cp.offset = r1(p.offset || 0);
        const sign = cp.offset >= 0 ? `+${cp.offset}` : `${cp.offset}`;
        cp.name = isMid
          ? L(`Plano Medio ${cp.basePlane} (${cp.offset}mm)`, `Midplane ${cp.basePlane} (${cp.offset}mm)`)
          : L(`Plano ${cp.basePlane} ${sign}mm`, `${cp.basePlane} Plane ${sign}mm`);
        st.foldersOpen.construct = true;
      },
      getDoneMsg: (p) => L(`✅ ${cp.name} creado`, `✅ ${cp.name} created`),
    });
  }

  // ---- 8) Diálogo COMBINAR (Unir / Cortar / Intersección + Fillet de unión) ----
  function openCombineDialog(feat, preSnap) {
    openOpDialog({
      kind: "combine",
      icon: "combine",
      title: L("COMBINAR (COMBINE)", "COMBINE"),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: {
        op: feat.op || "join",
        smooth: Number(feat.smooth) || 0,
      },
      getFields: () => [
        {
          type: "pills", key: "op", label: L("Operación Booleana", "Boolean Operation"),
          options: [
            { value: "join", label: `➕ ${L("Unir", "Join")}` },
            { value: "cut", label: `➖ ${L("Cortar", "Cut")}`, cls: "is-cut" },
            { value: "intersect", label: `✖️ ${L("Inter.", "Int.")}` },
          ],
        },
        { type: "number", key: "smooth", label: L("Suavizado de Unión", "Blend / Smooth"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true },
      ],
      onApply: (p) => {
        feat.op = p.op || "join";
        feat.smooth = Math.max(0, Number(p.smooth) || 0);
      },
      getDoneMsg: (p) => L(`✅ Combinar aplicado (${p.op})`, `✅ Combine applied (${p.op})`),
    });
  }

  // ---- 9) Diálogo PATRÓN 3D (Circular o Cuadrícula con vista previa en vivo!) ----
  function openPatternDialog(srcFeat, preSnap) {
    const baseFeatures = deepClone(st.features);
    openOpDialog({
      kind: "pattern",
      icon: "pattern_circ",
      title: L("PATRÓN 3D (PATTERN)", "3D PATTERN"),
      subtitle: srcFeat.name || srcFeat.type,
      preSnap,
      targetId: srcFeat.id,
      params: {
        mode: "circular",
        count: 4,
        total_deg: 360,
        radius_off: 0,
        cols: 2,
        rows: 2,
        step_x: 24,
        step_y: 24,
      },
      getFields: (p) => {
        const out = [
          {
            type: "pills", key: "mode", label: L("Tipo de Patrón", "Pattern Type"), rerender: true,
            options: [
              { value: "circular", label: `🔁 ${L("Circular", "Circular")}` },
              { value: "rect", label: `▦ ${L("Cuadrícula", "Rectangular")}` },
            ],
          },
        ];
        if (p.mode === "circular") {
          out.push({ type: "number", key: "count", label: L("Cantidad Copias", "Count"), unit: "×", min: 2, max: 12, sMin: 2, sMax: 12, step: 1, slider: true });
          out.push({ type: "number", key: "total_deg", label: L("Ángulo Total", "Total Angle"), unit: "°", min: 30, max: 360, sMin: 45, sMax: 360, step: 15, slider: true });
          out.push({ type: "number", key: "radius_off", label: L("Radio Extra", "Extra Radius"), unit: "mm", min: 0, max: 80, sMin: 0, sMax: 50, step: 1, slider: true });
        } else {
          out.push({ type: "number", key: "cols", label: L("Columnas X", "X Columns"), unit: "×", min: 1, max: 6, sMin: 1, sMax: 6, step: 1, slider: true });
          out.push({ type: "number", key: "rows", label: L("Filas Y", "Y Rows"), unit: "×", min: 1, max: 6, sMin: 1, sMax: 6, step: 1, slider: true });
          out.push({ type: "number", key: "step_x", label: L("Paso X", "X Spacing"), unit: "mm", min: 4, max: 120, sMin: 6, sMax: 60, step: 1, slider: true });
          out.push({ type: "number", key: "step_y", label: L("Paso Y", "Y Spacing"), unit: "mm", min: 4, max: 120, sMin: 6, sMax: 60, step: 1, slider: true });
        }
        return out;
      },
      onApply: (p) => {
        st.features = deepClone(baseFeatures);
        const orig = st.features.find((x) => x.id === srcFeat.id);
        if (!orig) return;
        if (p.mode === "circular") {
          const n = Math.max(2, Math.min(12, Math.round(Number(p.count) || 4)));
          const tot = Math.max(30, Math.min(360, Number(p.total_deg) || 360));
          const rOff = Number(p.radius_off) || 0;
          const x0 = (Number(orig.x) || 0) + rOff, y0 = Number(orig.y) || 0;
          const stepDeg = tot >= 359 ? 360 / n : tot / Math.max(1, n - 1);
          for (let k = 1; k < n; k++) {
            const deg = stepDeg * k, rad = (deg * Math.PI) / 180;
            const cp = deepClone(orig);
            cp.id = uid(); cp.name = `${orig.name || orig.type} (${k + 1}/${n})`;
            cp.x = r1(x0 * Math.cos(rad) - y0 * Math.sin(rad));
            cp.y = r1(x0 * Math.sin(rad) + y0 * Math.cos(rad));
            cp.rz = r1(((Number(orig.rz) || 0) + deg) % 360);
            st.features.push(cp);
          }
        } else {
          const cols = Math.max(1, Math.min(6, Math.round(Number(p.cols) || 2)));
          const rows = Math.max(1, Math.min(6, Math.round(Number(p.rows) || 2)));
          const sx = Math.max(2, Number(p.step_x) || 24), sy = Math.max(2, Number(p.step_y) || 24);
          let idx = 1;
          for (let ix = 0; ix < cols; ix++) {
            for (let iy = 0; iy < rows; iy++) {
              if (ix === 0 && iy === 0) continue;
              idx++;
              const cp = deepClone(orig);
              cp.id = uid(); cp.name = `${orig.name || orig.type} [G${idx}]`;
              cp.x = r1((Number(orig.x) || 0) + ix * sx);
              cp.y = r1((Number(orig.y) || 0) + iy * sy);
              st.features.push(cp);
            }
          }
        }
      },
      getDoneMsg: (p) => p.mode === "circular"
        ? L(`✅ Patrón Circular ×${Math.round(p.count)} creado`, `✅ ${Math.round(p.count)}× Circular Pattern created`)
        : L(`✅ Patrón ${Math.round(p.cols)}×${Math.round(p.rows)} creado`, `✅ ${Math.round(p.cols)}×${Math.round(p.rows)} Pattern created`),
    });
  }

  // ---- 10) Diálogo SIMETRÍA 3D (MIRROR) ----
  function openMirrorDialog(srcFeat, preSnap) {
    const mirrorCopy = deepClone(srcFeat);
    mirrorCopy.id = uid();
    mirrorCopy.name = `${srcFeat.name || srcFeat.type} (Mirror)`;
    insertFeatureAtTimeline(mirrorCopy, false);
    openOpDialog({
      kind: "mirror",
      icon: "mirror_3d",
      title: L("SIMETRÍA 3D (MIRROR)", "3D MIRROR"),
      subtitle: srcFeat.name || srcFeat.type,
      preSnap,
      targetId: mirrorCopy.id,
      params: { axis: "X", plane_pos: 0 },
      getFields: () => [
        {
          type: "pills", key: "axis", label: L("Plano Espejo", "Mirror Axis"),
          options: [
            { value: "X", label: L("Espejo X (YZ)", "Mirror X") },
            { value: "Y", label: L("Espejo Y (XZ)", "Mirror Y") },
            { value: "Z", label: L("Espejo Z (XY)", "Mirror Z") },
          ],
        },
        { type: "number", key: "plane_pos", label: L("Posición Plano", "Plane Offset"), unit: "mm", min: -100, max: 100, sMin: -50, sMax: 50, step: 1, slider: true },
      ],
      onApply: (p) => {
        const pos = Number(p.plane_pos) || 0;
        mirrorCopy.x = Number(srcFeat.x) || 0;
        mirrorCopy.y = Number(srcFeat.y) || 0;
        mirrorCopy.z = Number(srcFeat.z) || 0;
        if (p.axis === "X") { mirrorCopy.x = r1(2 * pos - mirrorCopy.x); mirrorCopy.name = `${srcFeat.name || srcFeat.type} (MirX)`; }
        else if (p.axis === "Y") { mirrorCopy.y = r1(2 * pos - mirrorCopy.y); mirrorCopy.name = `${srcFeat.name || srcFeat.type} (MirY)`; }
        else { mirrorCopy.z = r1(2 * pos - mirrorCopy.z); mirrorCopy.name = `${srcFeat.name || srcFeat.type} (MirZ)`; }
      },
      getDoneMsg: (p) => L(`✅ Simetría 3D (${p.axis}) aplicada`, `✅ 3D Mirror (${p.axis}) applied`),
    });
  }

  // ---- 11) Diálogo TEXTO 3D ----
  function openTextDialog(feat, preSnap) {
    openOpDialog({
      kind: "text",
      icon: "primitives",
      title: L("TEXTO 3D", "3D TEXT"),
      subtitle: L("Relieve o grabado exacto en mm", "Exact emboss or engrave in mm"),
      preSnap,
      targetId: feat.id,
      params: {
        text: feat.text || "PRO",
        op: feat.op || "join",
        w: Number(feat.w) || 36,
        d: Number(feat.d) || 12,
        h: Number(feat.h) || 1.8,
      },
      getFields: () => [
        { type: "text", key: "text", label: L("Texto", "Text"), maxLength: 16 },
        {
          type: "pills", key: "op", label: L("Modo", "Mode"),
          options: [
            { value: "join", label: `➕ ${L("Relieve", "Emboss")}` },
            { value: "cut", label: `➖ ${L("Grabado", "Engrave")}`, cls: "is-cut" },
          ],
        },
        { type: "number", key: "w", label: L("Ancho", "Width"), unit: "mm", min: 8, max: 180, sMin: 10, sMax: 90, step: 1, slider: true },
        { type: "number", key: "d", label: L("Alto Letra", "Font Height"), unit: "mm", min: 5, max: 60, sMin: 6, sMax: 30, step: 1, slider: true },
        { type: "number", key: "h", label: L("Relieve / Prof.", "Depth"), unit: "mm", min: 0.6, max: 15, sMin: 0.6, sMax: 6, step: 0.2, slider: true },
      ],
      onApply: (p) => {
        feat.text = String(p.text || "PRO").slice(0, 16);
        feat.op = p.op || "join";
        feat.w = Math.max(8, Number(p.w) || 36);
        feat.d = Math.max(5, Number(p.d) || 12);
        feat.h = Math.max(0.6, Number(p.h) || 1.8);
      },
      getDoneMsg: (p) => L(`✅ Texto "${p.text}" aplicado (${r1(p.h)} mm)`, `✅ Text "${p.text}" applied`),
    });
  }

  // ---- 12) Diálogo PRIMITIVA 3D (Caja, Cilindro, Tubo, Cono, Esfera, Cuña) ----
  function openPrimitiveDialog(feat, preSnap) {
    const titles = {
      box: L("CAJA (BOX)", "BOX"),
      cylinder: L("CILINDRO (CYLINDER)", "CYLINDER"),
      tube: L("TUBO / ANILLO (TUBE)", "TUBE"),
      cone: L("CONO (CONE)", "CONE"),
      sphere: L("ESFERA (SPHERE)", "SPHERE"),
      wedge: L("CUÑA (WEDGE)", "WEDGE"),
    };
    openOpDialog({
      kind: "primitive",
      icon: "primitives",
      title: titles[feat.type] || feat.type.toUpperCase(),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: {
        op: feat.op || "join",
        w: Number(feat.w) || 30,
        d: Number(feat.d) || 24,
        h: Number(feat.h) || 14,
        fillet: Number(feat.fillet) || 0,
        diam: Number(feat.diam) || 24,
        sides: Number(feat.sides) || 0,
        outer_diam: Number(feat.outer_diam) || 26,
        inner_diam: Number(feat.inner_diam) || 16,
        bottom_diam: Number(feat.bottom_diam) || 24,
        top_diam: Number(feat.top_diam) || 8,
      },
      getFields: () => {
        const out = [
          {
            type: "pills", key: "op", label: L("Operación", "Operation"),
            options: [
              { value: "join", label: `➕ ${L("Unir", "Join")}` },
              { value: "cut", label: `➖ ${L("Cortar", "Cut")}`, cls: "is-cut" },
            ],
          },
        ];
        if (feat.type === "box") {
          out.push({ type: "number", key: "w", label: L("Ancho W", "Width W"), unit: "mm", min: 2, max: 240, sMin: 4, sMax: 100, step: 1, slider: true });
          out.push({ type: "number", key: "d", label: L("Fondo D", "Depth D"), unit: "mm", min: 2, max: 240, sMin: 4, sMax: 100, step: 1, slider: true });
          out.push({ type: "number", key: "h", label: L("Alto H", "Height H"), unit: "mm", min: 1, max: 220, sMin: 2, sMax: 80, step: 1, slider: true });
          out.push({ type: "number", key: "fillet", label: L("Redondeo R", "Fillet R"), unit: "mm", min: 0, max: 40, sMin: 0, sMax: 15, step: 0.5, slider: true });
        } else if (feat.type === "cylinder") {
          out.push({ type: "number", key: "diam", label: L("Diámetro Ø", "Diameter Ø"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 90, step: 0.5, slider: true });
          out.push({ type: "number", key: "h", label: L("Alto H", "Height H"), unit: "mm", min: 1, max: 220, sMin: 2, sMax: 80, step: 1, slider: true });
          out.push({
            type: "select", key: "sides", label: L("Forma", "Shape"),
            options: [
              { value: "0", label: L("Redondo", "Round") },
              { value: "6", label: L("Hexágono (6)", "Hexagon (6)") },
              { value: "8", label: L("Octágono (8)", "Octagon (8)") },
              { value: "3", label: L("Triángulo (3)", "Triangle (3)") },
            ],
          });
        } else if (feat.type === "tube") {
          out.push({ type: "number", key: "outer_diam", label: L("Ø Exterior", "Outer Ø"), unit: "mm", min: 4, max: 220, sMin: 6, sMax: 90, step: 0.5, slider: true });
          out.push({ type: "number", key: "inner_diam", label: L("Ø Interior", "Inner Ø"), unit: "mm", min: 1, max: 210, sMin: 2, sMax: 80, step: 0.5, slider: true });
          out.push({ type: "number", key: "h", label: L("Alto H", "Height H"), unit: "mm", min: 1, max: 220, sMin: 2, sMax: 80, step: 1, slider: true });
        } else if (feat.type === "cone") {
          out.push({ type: "number", key: "bottom_diam", label: L("Ø Base", "Base Ø"), unit: "mm", min: 1, max: 220, sMin: 4, sMax: 90, step: 0.5, slider: true });
          out.push({ type: "number", key: "top_diam", label: L("Ø Punta", "Top Ø"), unit: "mm", min: 0.5, max: 220, sMin: 1, sMax: 80, step: 0.5, slider: true });
          out.push({ type: "number", key: "h", label: L("Alto H", "Height H"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 80, step: 1, slider: true });
        } else if (feat.type === "sphere") {
          out.push({ type: "number", key: "diam", label: L("Diámetro Ø", "Diameter Ø"), unit: "mm", min: 3, max: 200, sMin: 6, sMax: 80, step: 1, slider: true });
        } else {
          out.push({ type: "number", key: "w", label: L("Ancho W", "Width W"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 90, step: 1, slider: true });
          out.push({ type: "number", key: "d", label: L("Fondo D", "Depth D"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 90, step: 1, slider: true });
          out.push({ type: "number", key: "h", label: L("Alto H", "Height H"), unit: "mm", min: 2, max: 220, sMin: 4, sMax: 80, step: 1, slider: true });
        }
        return out;
      },
      onApply: (p) => {
        feat.op = p.op || "join";
        if (feat.type === "box") { feat.w = Math.max(1, Number(p.w) || 30); feat.d = Math.max(1, Number(p.d) || 24); feat.h = Math.max(1, Number(p.h) || 14); feat.fillet = Math.max(0, Number(p.fillet) || 0); }
        else if (feat.type === "cylinder") { feat.diam = Math.max(1, Number(p.diam) || 24); feat.h = Math.max(1, Number(p.h) || 14); feat.sides = Number(p.sides) || 0; }
        else if (feat.type === "tube") { feat.outer_diam = Math.max(2, Number(p.outer_diam) || 26); feat.inner_diam = Math.max(0.5, Math.min(feat.outer_diam - 1, Number(p.inner_diam) || 16)); feat.h = Math.max(1, Number(p.h) || 14); }
        else if (feat.type === "cone") { feat.bottom_diam = Math.max(1, Number(p.bottom_diam) || 24); feat.top_diam = Math.max(0.5, Number(p.top_diam) || 8); feat.h = Math.max(1, Number(p.h) || 14); }
        else if (feat.type === "sphere") { feat.diam = Math.max(2, Number(p.diam) || 24); }
        else { feat.w = Math.max(1, Number(p.w) || 30); feat.d = Math.max(1, Number(p.d) || 24); feat.h = Math.max(1, Number(p.h) || 14); }
      },
      getDoneMsg: () => L(`✅ ${feat.name || feat.type} creado`, `✅ ${feat.name || feat.type} created`),
    });
  }

  function openEditDialogForFeature(feat) {
    if (!feat) return;
    const preSnap = snapshot3D();
    st.selectedId = feat.id;
    if (feat.type === "sketch_feature") {
      const m = String(feat.mode_3d || "extrude").toLowerCase();
      if (m === "sketch_only") { openSketchEditorFor(feat, false); return; }
      if (m === "revolve") { openRevolveDialog(feat, preSnap); return; }
      if (m === "shell") { openShellDialog(feat, preSnap); return; }
      if (m === "loft") { openLoftDialog(feat, preSnap); return; }
      openExtrudeDialog(feat, preSnap, null);
      return;
    }
    if (feat.type === "screw_hole") { openHoleDialog(feat, preSnap, null); return; }
    if (feat.type === "text") { openTextDialog(feat, preSnap); return; }
    openPrimitiveDialog(feat, preSnap);
  }

  // =========================================================================
  // ACCIONES FUSION 360 SOBRE PERFILES DE BOCETO Y CARAS 3D (¡FORMA EXACTA!)
  // =========================================================================
  function createOperationFromSketchProfile(sketchFeat, mode3d, opType = "join", profileIdx = -1) {
    if (!sketchFeat) return;
    const preSnap = snapshot3D();
    const plane = String(sketchFeat.plane || "XY").toUpperCase();
    const res = extractProfileEntitiesFromSketch(sketchFeat, profileIdx);
    if (!res.entities.length) {
      showToast(L("⚠️ Este boceto no tiene perfiles cerrados.", "⚠️ Sketch has no closed profiles."), 2800);
      return;
    }
    let dx = 0, dy = 0, dz = 0;
    if (plane === "XY") { dx = res.dU; dy = res.dV; }
    else if (plane === "XZ") { dx = res.dU; dz = res.dV; }
    else if (plane === "YZ") { dy = res.dU; dz = res.dV; }

    const modeLabels = {
      extrude: opType === "cut" ? L("Corte Extruido", "Extrude Cut") : L("Extrusión", "Extrude"),
      revolve: L("Revolución", "Revolve"),
      shell: L("Vaciado (Shell)", "Shell"),
      loft: L("Transición (Loft)", "Loft"),
    };
    const count = st.features.length + 1;
    const newOp = {
      id: uid(), type: "sketch_feature", source_sketch_id: sketchFeat.id, profile_idx: profileIdx,
      name: `${modeLabels[mode3d] || "Extrusión"} ${count}`,
      op: opType, plane, mode_3d: mode3d, extent_type: "distance", symmetric: false,
      h: mode3d === "shell" || mode3d === "loft" ? 20 : 10,
      taper_deg: 0, chamfer_mm: 0, offset_mm: 0, revolve_deg: 360, wall_mm: 2.6, floor_mm: 2.4, top_scale: 0.65,
      x: r1((Number(sketchFeat.x) || 0) + dx),
      y: r1((Number(sketchFeat.y) || 0) + dy),
      z: r1((Number(sketchFeat.z) || 0) + dz - (opType === "cut" && plane === "XY" ? 8 : 0)),
      rx: Number(sketchFeat.rx) || 0, ry: Number(sketchFeat.ry) || 0, rz: Number(sketchFeat.rz) || 0,
      spool: Number(sketchFeat.spool) || 1, smooth: 0, visible: true, entities: res.entities,
    };
    insertFeatureAtTimeline(newOp, false);
    if (mode3d === "revolve") openRevolveDialog(newOp, preSnap);
    else if (mode3d === "shell") openShellDialog(newOp, preSnap);
    else if (mode3d === "loft") openLoftDialog(newOp, preSnap);
    else openExtrudeDialog(newOp, preSnap, null);
  }

  function sketchOnPlaneOrOffset(plane = "XY", offset = 0, label = null) {
    const nf = makeDefaultFeature("sketch_feature");
    nf.plane = plane;
    nf.mode_3d = "sketch_only";
    if (plane === "XY") nf.z = r1(offset);
    else if (plane === "XZ") nf.y = r1(offset);
    else nf.x = r1(offset);
    if (label) nf.name = L(`Boceto en ${label}`, `Sketch on ${label}`);
    insertFeatureAtTimeline(nf);
    openSketchEditorFor(nf, true);
  }

  function sketchOnSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const nf = makeDefaultFeature("sketch_feature");
    nf.plane = face.plane;
    nf.mode_3d = "sketch_only";
    nf.x = r1(face.centerCad.x);
    nf.y = r1(face.centerCad.y);
    nf.z = face.plane === "XY" ? r1(face.centerCad.z) : r1(face.boundsCad.minZ);
    nf.name = L(`Boceto en ${face.label}`, `Sketch on ${face.label}`);
    insertFeatureAtTimeline(nf);
    openSketchEditorFor(nf, true);
  }

  /**
   * ¡EXTRUIR CARA SIGUIENDO LA FORMA EXACTA DE LA CARA (redonda -> redonda, anillo -> anillo, ranurada -> ranurada)!
   */
  function extrudeSelectedFace(isCut = false) {
    const face = st.selectedFace;
    if (!face) return;
    const preSnap = snapshot3D();
    const faceSnap = deepClone(face);
    const parent = st.features.find((x) => x.id === face.featureId);
    const dist = 10;
    const count = st.features.length + 1;
    const op = isCut ? "cut" : "join";
    const base = {
      id: uid(), op, rx: 0, ry: 0, rz: 0, spool: parent ? parent.spool || 1 : 1, smooth: 0, visible: true,
    };
    let nf = null;

    // 1) Si la cara pertenece a un sketch_feature en el mismo plano (ej. anillo circular, placa redondeada con ranuras!)
    //    -> ¡Clonar las entidades exactas del boceto! Así una cara redonda extruye REDONDA!
    if (parent && parent.type === "sketch_feature" && String(parent.plane || "XY").toUpperCase() === face.plane && (parent.entities || []).length) {
      const entsCopy = deepClone(parent.entities);
      const plane = face.plane;
      let fx = Number(parent.x) || 0, fy = Number(parent.y) || 0, fz = Number(parent.z) || 0;
      if (plane === "XY") {
        const dirZ = (isCut ? -1 : 1) * (face.normalCad.z >= 0 ? 1 : -1);
        fz = dirZ > 0 ? r1(face.centerCad.z - 0.15) : r1(face.centerCad.z - dist + 0.15);
      } else if (plane === "XZ") {
        const dirY = (isCut ? -1 : 1) * (face.normalCad.y >= 0 ? 1 : -1);
        fy = r1(face.centerCad.y + dirY * (dist * 0.5 - 0.15));
      } else {
        const dirX = (isCut ? -1 : 1) * (face.normalCad.x >= 0 ? 1 : -1);
        fx = r1(face.centerCad.x + dirX * (dist * 0.5 - 0.15));
      }
      nf = {
        ...base, type: "sketch_feature", plane, mode_3d: "extrude", extent_type: "distance",
        name: isCut ? L(`Corte Cara ${count}`, `Cut Face ${count}`) : L(`Extrusión Cara ${count}`, `Extrude Face ${count}`),
        h: dist, taper_deg: 0, chamfer_mm: 0, offset_mm: isCut ? -1.5 : 0,
        x: fx, y: fy, z: fz, entities: entsCopy,
      };
    } else if (parent && (parent.type === "cylinder" || parent.type === "tube" || parent.type === "cone") && face.plane === "XY") {
      // 2) Cilindro / Tubo / Cono -> extruir redondo o tubo exacto!
      const dirZ = (isCut ? -1 : 1) * (face.normalCad.z >= 0 ? 1 : -1);
      const zPos = dirZ > 0 ? r1(face.centerCad.z - 0.15) : r1(face.centerCad.z - dist + 0.15);
      if (parent.type === "tube" && !isCut) {
        nf = { ...base, type: "tube", name: L(`Extrusión Tubo ${count}`, `Extrude Tube ${count}`), outer_diam: Number(parent.outer_diam) || r1(face.spanCad.x), inner_diam: Number(parent.inner_diam) || r1(face.spanCad.x * 0.6), h: dist, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: zPos };
      } else {
        const diam = Math.max(4, r1(face.spanCad.x * (isCut ? 0.65 : 1.0)));
        nf = { ...base, type: "cylinder", name: isCut ? L(`Corte Circular ${count}`, `Round Cut ${count}`) : L(`Extrusión Circular ${count}`, `Round Extrude ${count}`), diam, h: dist, sides: parent.sides || 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: zPos };
      }
    } else if (face.boundaryLoops && face.boundaryLoops.length > 0 && !isCut) {
      // 3) Frontera exacta de la cara clicada (polígono exacto + huecos exactos!)
      const ents = face.boundaryLoops.map((lp, idx) => ({
        id: uid("e"), kind: "polyline", role: idx === 0 ? "add" : "hole", points: lp.points,
      }));
      let fx = r1(face.centerCad.x), fy = r1(face.centerCad.y), fz = r1(face.boundsCad.minZ);
      if (face.plane === "XY") {
        const dirZ = face.normalCad.z >= 0 ? 1 : -1;
        fz = dirZ > 0 ? r1(face.centerCad.z - 0.15) : r1(face.centerCad.z - dist + 0.15);
      } else if (face.plane === "XZ") {
        const dirY = face.normalCad.y >= 0 ? 1 : -1;
        fy = r1(face.centerCad.y + dirY * (dist * 0.5 - 0.15));
      } else {
        const dirX = face.normalCad.x >= 0 ? 1 : -1;
        fx = r1(face.centerCad.x + dirX * (dist * 0.5 - 0.15));
      }
      nf = {
        ...base, type: "sketch_feature", plane: face.plane, mode_3d: "extrude", extent_type: "distance",
        name: L(`Extrusión Cara ${count}`, `Extrude Face ${count}`),
        h: dist, taper_deg: 0, chamfer_mm: 0, offset_mm: 0, x: fx, y: fy, z: fz, entities: ents,
      };
    } else {
      // Respaldo para corte rectangular en cara plana
      const scale = isCut ? 0.62 : 0.98;
      if (face.plane === "XY") {
        const w = Math.max(4, r1(face.spanCad.x * scale)), d = Math.max(4, r1(face.spanCad.y * scale));
        const dirZ = (isCut ? -1 : 1) * (face.normalCad.z >= 0 ? 1 : -1);
        nf = { ...base, type: "box", name: L(`Corte Cara ${count}`, `Face Cut ${count}`), w, d, h: dist, fillet: 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: dirZ > 0 ? r1(face.centerCad.z - 0.15) : r1(face.centerCad.z - dist + 0.15) };
      } else if (face.plane === "XZ") {
        const w = Math.max(4, r1(face.spanCad.x * scale)), h = Math.max(4, r1(face.spanCad.z * scale));
        const dirY = (isCut ? -1 : 1) * (face.normalCad.y >= 0 ? 1 : -1);
        nf = { ...base, type: "box", name: L(`Corte Frontal ${count}`, `Front Cut ${count}`), w, d: dist, h, fillet: 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y + dirY * (dist * 0.5 - 0.15)), z: r1(face.centerCad.z - h * 0.5) };
      } else {
        const d = Math.max(4, r1(face.spanCad.y * scale)), h = Math.max(4, r1(face.spanCad.z * scale));
        const dirX = (isCut ? -1 : 1) * (face.normalCad.x >= 0 ? 1 : -1);
        nf = { ...base, type: "box", name: L(`Corte Lateral ${count}`, `Side Cut ${count}`), w: dist, d, h, fillet: 0, x: r1(face.centerCad.x + dirX * (dist * 0.5 - 0.15)), y: r1(face.centerCad.y), z: r1(face.centerCad.z - h * 0.5) };
      }
    }

    insertFeatureAtTimeline(nf, false);
    openExtrudeDialog(nf, preSnap, faceSnap);
  }

  function holeOnSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const preSnap = snapshot3D();
    const faceSnap = deepClone(face);
    const h = 16, nf = makeDefaultFeature("screw_hole");
    nf.h = h; nf.x = r1(face.clickCad.x); nf.y = r1(face.clickCad.y);
    if (face.plane === "XY") {
      nf.rx = face.normalCad.z >= 0 ? 0 : 180; nf.ry = 0;
      nf.z = face.normalCad.z >= 0 ? r1(face.centerCad.z - h + 2) : r1(face.centerCad.z - 2);
    } else if (face.plane === "XZ") {
      nf.rx = face.normalCad.y >= 0 ? -90 : 90; nf.ry = 0; nf.y = r1(face.centerCad.y); nf.z = r1(face.clickCad.z - h * 0.5);
    } else {
      nf.rx = 0; nf.ry = face.normalCad.x >= 0 ? 90 : -90; nf.x = r1(face.centerCad.x); nf.z = r1(face.clickCad.z - h * 0.5);
    }
    insertFeatureAtTimeline(nf, false);
    openHoleDialog(nf, preSnap, faceSnap);
  }

  function shellSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const parent = st.features.find((x) => x.id === face.featureId);
    if (!parent) return;
    const preSnap = snapshot3D();
    if (parent.type === "sketch_feature") {
      parent.mode_3d = "shell"; parent.wall_mm = parent.wall_mm || 2.6; parent.floor_mm = parent.floor_mm || 2.4;
      st.selectedId = parent.id; st.selectedFace = null; clearFaceHighlight();
      openShellDialog(parent, preSnap, null);
      return;
    }
    if (parent.type === "box") {
      const wall = 2.6;
      const nf = {
        id: uid(), type: "box", op: "cut", name: L(`Vaciado ${parent.name}`, `Shell ${parent.name}`),
        w: Math.max(2, r1((Number(parent.w) || 20) - wall * 2)), d: Math.max(2, r1((Number(parent.d) || 20) - wall * 2)),
        h: Math.max(2, Number(parent.h) || 12), fillet: Math.max(0, (Number(parent.fillet) || 0) - 1),
        x: Number(parent.x) || 0, y: Number(parent.y) || 0, z: r1((Number(parent.z) || 0) + 2.4),
        rx: Number(parent.rx) || 0, ry: Number(parent.ry) || 0, rz: Number(parent.rz) || 0, spool: 1, visible: true,
      };
      insertFeatureAtTimeline(nf, false);
      openShellDialog(nf, preSnap, deepClone(parent));
    }
  }

  function textOnSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const preSnap = snapshot3D();
    const nf = makeDefaultFeature("text");
    nf.w = Math.max(12, Math.min(80, r1(face.plane === "YZ" ? face.spanCad.y * 0.75 : face.spanCad.x * 0.75)));
    nf.d = Math.max(7, Math.min(26, r1(nf.w * 0.3)));
    nf.h = 1.6; nf.x = r1(face.centerCad.x); nf.y = r1(face.centerCad.y);
    if (face.plane === "XY") nf.z = r1(face.centerCad.z - 0.2);
    else if (face.plane === "XZ") { nf.rx = 90; nf.y = r1(face.centerCad.y + (face.normalCad.y >= 0 ? 0.6 : -0.6)); nf.z = r1(face.centerCad.z - nf.h * 0.5); }
    else { nf.ry = 90; nf.x = r1(face.centerCad.x + (face.normalCad.x >= 0 ? 0.6 : -0.6)); nf.z = r1(face.centerCad.z - nf.h * 0.5); }
    insertFeatureAtTimeline(nf, false);
    openTextDialog(nf, preSnap);
  }

  /**
   * Detecta si el clic aterrizó cerca (<= 7.5px) de una ARISTA 3D afilada del sólido clicado!
   */
  function tryDetectSharpEdgeAtClick(hit, clientX, clientY, canvasEl) {
    const mesh = hit.object;
    if (!mesh || !mesh.geometry || !camera || !canvasEl) return null;
    mesh.updateWorldMatrix(true, false);
    if (!mesh.userData._edgePos) {
      const eg = new THREE.EdgesGeometry(mesh.geometry, 24);
      mesh.userData._edgePos = eg.attributes.position.array.slice();
      eg.dispose();
    }
    const arr = mesh.userData._edgePos;
    if (!arr || arr.length < 6) return null;

    const rect = canvasEl.getBoundingClientRect();
    const cx = clientX - rect.left, cy = clientY - rect.top;
    const va = new THREE.Vector3(), vb = new THREE.Vector3();
    const pa = new THREE.Vector3(), pb = new THREE.Vector3();
    const ab = new THREE.Vector3(), ap = new THREE.Vector3(), closest3 = new THREE.Vector3();

    let best = null;
    let bestPx = 7.5;
    for (let i = 0; i < arr.length; i += 6) {
      va.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(mesh.matrixWorld);
      vb.set(arr[i + 3], arr[i + 4], arr[i + 5]).applyMatrix4(mesh.matrixWorld);
      // Asegurar que la arista esté cerca del punto 3D clicado (evitar aristas del lado oculto!)
      ab.subVectors(vb, va);
      const l2 = ab.lengthSq();
      if (l2 < 0.04) continue;
      ap.subVectors(hit.point, va);
      const t3 = Math.max(0, Math.min(1, ap.dot(ab) / l2));
      closest3.copy(va).addScaledVector(ab, t3);
      if (closest3.distanceTo(hit.point) > 5.5) continue;

      pa.copy(va).project(camera);
      pb.copy(vb).project(camera);
      if (pa.z > 1 || pb.z > 1) continue;
      const ax = (pa.x * 0.5 + 0.5) * rect.width, ay = (-pa.y * 0.5 + 0.5) * rect.height;
      const bx = (pb.x * 0.5 + 0.5) * rect.width, by = (-pb.y * 0.5 + 0.5) * rect.height;
      const vx = bx - ax, vy = by - ay, sl2 = vx * vx + vy * vy + 1e-9;
      const ts = Math.max(0, Math.min(1, ((cx - ax) * vx + (cy - ay) * vy) / sl2));
      const dPx = Math.hypot(cx - (ax + vx * ts), cy - (ay + vy * ts));
      if (dPx < bestPx) {
        bestPx = dPx;
        const aW = va.clone(), bW = vb.clone();
        const aCad = { x: r1(aW.x), y: r1(-aW.z), z: r1(aW.y) };
        const bCad = { x: r1(bW.x), y: r1(-bW.z), z: r1(bW.y) };
        const midCad = { x: r1(0.5 * (aCad.x + bCad.x)), y: r1(0.5 * (aCad.y + bCad.y)), z: r1(0.5 * (aCad.z + bCad.z)) };
        const k1 = `${aCad.x}_${aCad.y}_${aCad.z}`, k2 = `${bCad.x}_${bCad.y}_${bCad.z}`;
        const key = `${mesh.userData.featureId}|E|${k1 < k2 ? k1 + "|" + k2 : k2 + "|" + k1}`;
        best = { key, featureId: mesh.userData.featureId, aWorld: aW, bWorld: bW, aCad, bCad, midCad, lengthMm: Math.round(aW.distanceTo(bW) * 10) / 10 };
      }
    }
    return best;
  }

  function selectEdgeFromCandidate(edge, additive = false) {
    if (!edge) return;
    if (!additive) {
      st.selectedFaces = [];
      st.selectedEdges = [edge];
    } else {
      const idx = st.selectedEdges.findIndex((e) => e.key === edge.key);
      if (idx >= 0) st.selectedEdges.splice(idx, 1);
      else st.selectedEdges.push(edge);
    }
    st.selectedFace = st.selectedFaces[st.selectedFaces.length - 1] || null;
    st.selectedId = edge.featureId;
    st.selectedProfile = null;
    rebuildSelectionHighlights();
  }

  function selectPlanarFaceFromHit(hit, additive = false) {
    const mesh = hit.object, fid = mesh.userData.featureId;
    if (!hit.face || !mesh.geometry) return;
    mesh.updateWorldMatrix(true, false);

    const nWorld = hit.face.normal.clone().transformDirection(mesh.matrixWorld).normalize();
    const dWorld = nWorld.dot(hit.point);
    const geom = mesh.geometry, pos = geom.attributes.position, idxAttr = geom.index;
    const triCount = idxAttr ? idxAttr.count / 3 : pos.count / 3;

    const hlVerts = [], cadTris = [];
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), tn = new THREE.Vector3(), tc = new THREE.Vector3();
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9, faceArea = 0;

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      va.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vb.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vc.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
      e1.subVectors(vb, va); e2.subVectors(vc, va);
      tn.crossVectors(e1, e2);
      const area2 = tn.length();
      if (area2 < 1e-6) continue;
      tn.divideScalar(area2);
      if (tn.dot(nWorld) < 0.95) continue;
      tc.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
      if (Math.abs(tc.dot(nWorld) - dWorld) > 0.4) continue;
      faceArea += area2 * 0.5;
      cadTris.push([[va.x, -va.z, va.y], [vb.x, -vb.z, vb.y], [vc.x, -vc.z, vc.y]]);
      for (const v of [va, vb, vc]) {
        hlVerts.push(v.x + nWorld.x * 0.1, v.y + nWorld.y * 0.1, v.z + nWorld.z * 0.1);
        const cx = v.x, cy = -v.z, cz = v.y;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
      }
    }

    const nCad = { x: nWorld.x, y: -nWorld.z, z: nWorld.y };
    const clickCad = { x: hit.point.x, y: -hit.point.z, z: hit.point.y };
    if (minX > maxX) { minX = clickCad.x - 10; maxX = clickCad.x + 10; minY = clickCad.y - 10; maxY = clickCad.y + 10; minZ = clickCad.z - 5; maxZ = clickCad.z + 5; }
    let plane = "XY", label = L("Cara Superior (+Z)", "Top Face (+Z)");
    if (Math.abs(nCad.z) >= 0.85) { plane = "XY"; label = nCad.z >= 0 ? L("Cara Superior (+Z)", "Top Face (+Z)") : L("Cara Inferior (-Z)", "Bottom Face (-Z)"); }
    else if (Math.abs(nCad.y) >= 0.85) { plane = "XZ"; label = nCad.y >= 0 ? L("Cara Trasera (+Y)", "Back Face (+Y)") : L("Cara Frontal (-Y)", "Front Face (-Y)"); }
    else if (Math.abs(nCad.x) >= 0.85) { plane = "YZ"; label = nCad.x >= 0 ? L("Cara Derecha (+X)", "Right Face (+X)") : L("Cara Izquierda (-X)", "Left Face (-X)"); }
    else { plane = "XY"; label = L("Cara Inclinada", "Angled Face"); }

    const centerCad = { x: 0.5 * (minX + maxX), y: 0.5 * (minY + maxY), z: 0.5 * (minZ + maxZ) };
    const boundaryLoops = extractPlanarFaceBoundaryLoops(cadTris, plane, centerCad);
    const key = `${fid}|F|${plane}|${r1(centerCad.x)}_${r1(centerCad.y)}_${r1(centerCad.z)}`;
    const faceObj = {
      key, featureId: fid, label, plane, normalCad: nCad, clickCad, centerCad, hlVerts,
      spanCad: { x: maxX - minX, y: maxY - minY, z: maxZ - minZ },
      boundsCad: { minX, maxX, minY, maxY, minZ, maxZ },
      areaMm2: Math.round(faceArea * 10) / 10,
      boundaryLoops,
    };

    if (!additive) {
      st.selectedEdges = [];
      st.selectedFaces = [faceObj];
    } else {
      const idx = st.selectedFaces.findIndex((f) => f.key === key);
      if (idx >= 0) st.selectedFaces.splice(idx, 1);
      else st.selectedFaces.push(faceObj);
    }
    st.selectedId = fid;
    st.selectedProfile = null;
    st.selectedFace = st.selectedFaces[st.selectedFaces.length - 1] || null;
    rebuildSelectionHighlights();
  }

  function updateSelectionBanner() {
    if (!hostEl) return;
    const bar = hostEl.querySelector("#f360-sel-actions");
    if (!bar) return;

    // Si hay un diálogo de operación abierto (Extruir, Fillet, etc.), ocultar barra inferior para no encimar
    if (st.opDialog) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      return;
    }

    // 1) Modo Selector de Plano/Cara para Nuevo Boceto (estilo Fusion 360!)
    if (st.pickingSketchPlane) {
      bar.classList.remove("hidden");
      bar.innerHTML = `
        <span class="f360-sel-tag">🎯 ${L("Selecciona un plano de origen o haz clic en CUALQUIER CARA 3D:", "Click an origin plane or ANY 3D FACE to start Sketch:")}</span>
        <button type="button" data-pick-pl="XY">XY (${L("Planta", "Top")})</button>
        <button type="button" data-pick-pl="XZ">XZ (${L("Frente", "Front")})</button>
        <button type="button" data-pick-pl="YZ">YZ (${L("Perfil", "Right")})</button>
        <button type="button" data-pick-pl="cancel" class="f360-sel-x">✕</button>
      `;
      bar.querySelectorAll("[data-pick-pl]").forEach((b) => {
        b.addEventListener("click", () => {
          const pl = b.dataset.pickPl;
          st.pickingSketchPlane = false;
          if (pl === "cancel") { rebuildOriginAndConstructPlanes(); updateSelectionBanner(); return; }
          sketchOnPlaneOrOffset(pl, 0, pl);
        });
      });
      return;
    }

    // 2) Modo Inspección: Medir (I)
    if (st.inspectMode === "measure") {
      bar.classList.remove("hidden");
      let info = L("📏 Medir (I): Clic en 1 cara (área/medidas) o en 2 puntos/caras (distancia 3D)", "📏 Measure (I): Click 1 face (area/size) or 2 points/faces (3D distance)");
      if (st.measureResult) info = st.measureResult;
      bar.innerHTML = `
        <span class="f360-sel-tag">${info}</span>
        <button type="button" id="btn-meas-clear">${L("Reiniciar", "Reset")}</button>
        <button type="button" id="btn-meas-exit" class="f360-sel-x">✕</button>
      `;
      bar.querySelector("#btn-meas-clear").addEventListener("click", () => {
        st.measurePts = []; st.measureResult = null; rebuildMeasureOverlay(); updateSelectionBanner();
      });
      bar.querySelector("#btn-meas-exit").addEventListener("click", () => {
        st.inspectMode = null; st.measurePts = []; st.measureResult = null; rebuildMeasureOverlay(); updateSelectionBanner();
      });
      return;
    }

    // 3) Perfil plano de Boceto 2D seleccionado (sin extruir)
    if (st.selectedProfile) {
      const f = st.features.find((x) => x.id === st.selectedProfile.featureId);
      if (f) {
        bar.classList.remove("hidden");
        bar.innerHTML = `
          <span class="f360-sel-tag">🟦 ${L("Perfil", "Profile")} #${st.selectedProfile.profileIdx + 1} (${f.name})</span>
          <button type="button" data-prof-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir (E)", "Extrude (E)")}</button>
          <button type="button" data-prof-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")}</button>
          <button type="button" data-prof-act="revolve">${cadIcon("revolve", 14)} ${L("Revolución", "Revolve")}</button>
          <button type="button" data-prof-act="shell">${cadIcon("shell", 14)} ${L("Carcasa", "Shell")}</button>
          <button type="button" data-prof-act="loft">${cadIcon("loft", 14)} ${L("Loft", "Loft")}</button>
          <button type="button" data-prof-act="edit">${cadIcon("create_sketch", 14)} ${L("Editar Boceto", "Edit Sketch")}</button>
          <button type="button" data-prof-act="clear" class="f360-sel-x">✕</button>
        `;
        bar.querySelectorAll("[data-prof-act]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const act = btn.dataset.profAct;
            if (act === "clear") { st.selectedProfile = null; updateSelectionBanner(); rebuildLive3DPrimitives(); return; }
            if (act === "edit") { openSketchEditorFor(f, false); return; }
            if (act === "cut") createOperationFromSketchProfile(f, "extrude", "cut", st.selectedProfile.profileIdx);
            else createOperationFromSketchProfile(f, act, "join", st.selectedProfile.profileIdx);
          });
        });
        return;
      }
    }

    // 4) Selección de Caras 3D y/o Aristas 3D (¡Soporte completo de selección múltiple con Ctrl+Clic!)
    const nFaces = (st.selectedFaces || []).length;
    const nEdges = (st.selectedEdges || []).length;
    if (nFaces > 0 || nEdges > 0) {
      bar.classList.remove("hidden");
      if (nFaces === 1 && nEdges === 0) {
        const face = st.selectedFaces[0];
        bar.innerHTML = `
          <span class="f360-sel-tag">🎯 ${face.label} (${r1(face.spanCad.x)}×${r1(face.plane === "XY" ? face.spanCad.y : face.spanCad.z)} mm · ${face.areaMm2} mm²)</span>
          <button type="button" data-face-act="sketch">${cadIcon("create_sketch", 14)} ${L("Boceto en Cara", "Sketch on Face")}</button>
          <button type="button" data-face-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir Cara (E)", "Extrude Face (E)")}</button>
          <button type="button" data-face-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")}</button>
          <button type="button" data-face-act="fillet">${cadIcon("fillet_3d", 14)} ${L("Fillet (F)", "Fillet (F)")}</button>
          <button type="button" data-face-act="hole">${cadIcon("hole", 14)} ${L("Barreno (H)", "Hole (H)")}</button>
          <button type="button" data-face-act="shell">${cadIcon("shell", 14)} ${L("Vaciado", "Shell")}</button>
          <button type="button" data-face-act="text">🔤 ${L("Texto", "Text")}</button>
          <button type="button" data-face-act="clear" class="f360-sel-x">✕</button>
        `;
      } else {
        const parts = [];
        if (nFaces > 0) {
          const totA = Math.round(st.selectedFaces.reduce((s, f) => s + (f.areaMm2 || 0), 0) * 10) / 10;
          parts.push(L(`${nFaces} Cara(s) (${totA} mm²)`, `${nFaces} Face(s) (${totA} mm²)`));
        }
        if (nEdges > 0) {
          const totL = Math.round(st.selectedEdges.reduce((s, e) => s + (e.lengthMm || 0), 0) * 10) / 10;
          parts.push(L(`${nEdges} Arista(s) (L=${totL} mm)`, `${nEdges} Edge(s) (L=${totL} mm)`));
        }
        bar.innerHTML = `
          <span class="f360-sel-tag">✅ ${parts.join(" + ")}</span>
          ${nFaces > 0 ? `<button type="button" data-face-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir (E)", "Extrude (E)")}</button>` : ""}
          ${nFaces > 0 ? `<button type="button" data-face-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")}</button>` : ""}
          <button type="button" data-face-act="fillet">${cadIcon("fillet_3d", 14)} ${L("Fillet (F)", "Fillet (F)")}</button>
          <button type="button" data-face-act="clear" class="f360-sel-x">✕</button>
        `;
      }
      bar.querySelectorAll("[data-face-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.dataset.faceAct;
          if (act === "clear") { clearAll3DSelection(); updateSelectionBanner(); return; }
          if (act === "sketch") sketchOnSelectedFace();
          else if (act === "extrude") extrudeSelectedFace(false);
          else if (act === "cut") extrudeSelectedFace(true);
          else if (act === "fillet") {
            const fids = [...st.selectedFaces.map((x) => x.featureId), ...st.selectedEdges.map((x) => x.featureId)];
            clearAll3DSelection();
            openMultiFilletDialog(fids, snapshot3D());
          }
          else if (act === "hole") holeOnSelectedFace();
          else if (act === "shell") shellSelectedFace();
          else if (act === "text") textOnSelectedFace();
        });
      });
      return;
    }

    bar.classList.add("hidden");
    bar.innerHTML = "";
  }

  function rebuildLive3DPrimitives() {
    if (!scene || !designGroup) return;
    clearGroup(designGroup);
    pickMeshes.length = 0;

    const spools = getSpoolColors() || ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const fallbackCols = ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const activeFeatures = getActiveTimelineFeatures();

    for (const f of activeFeatures) {
      if (f.visible === false) continue;

      // Boceto 2D plano sin extruir (`sketch_only`)
      if (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only") {
        const ents = f.entities || [];
        const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
        const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
        const b = sketchEntitiesBounds2D(ents, 0);
        const uc = 0.5 * (b.umin + b.umax), vc = 0.5 * (b.vmin + b.vmax), spanV = Math.max(2, b.vmax - b.vmin);
        const plane = String(f.plane || "XY").toUpperCase();

        adds.forEach((aEnt, pIdx) => {
          const aPts = sample2DEntityPoints(aEnt, 0);
          const shape = buildPathFromPts(aPts, uc, vc, false, true);
          if (!shape) return;
          const xs = aPts.map((p) => p[0]), ys = aPts.map((p) => p[1]);
          const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
          for (const hEnt of holes) {
            const hPts = sample2DEntityPoints(hEnt, 0);
            if (hPts.length < 3) continue;
            const hcx = hPts.reduce((s, p) => s + p[0], 0) / hPts.length;
            const hcy = hPts.reduce((s, p) => s + p[1], 0) / hPts.length;
            if (hcx >= bx0 && hcx <= bx1 && hcy >= by0 && hcy <= by1) {
              const hp = buildPathFromPts(hPts, uc, vc, true, false);
              if (hp) shape.holes.push(hp);
            }
          }
          const g = new THREE.ShapeGeometry(shape, 16);
          if (plane === "XY") g.rotateX(-Math.PI / 2);
          else if (plane === "YZ") g.rotateY(Math.PI / 2);
          const isProfSel = st.selectedProfile && st.selectedProfile.featureId === f.id && st.selectedProfile.profileIdx === pIdx;
          const mat = new THREE.MeshBasicMaterial({ color: isProfSel ? 0x2563eb : 0x3b82f6, transparent: true, opacity: isProfSel ? 0.58 : 0.28, side: THREE.DoubleSide, depthWrite: false });
          const pMesh = new THREE.Mesh(g, mat);
          pMesh.position.set(Number(f.x) || 0, plane === "XY" ? (Number(f.z) || 0) + 0.16 : (Number(f.z) || 0) + spanV * 0.5, -(Number(f.y) || 0));
          pMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 10), new THREE.LineBasicMaterial({ color: isProfSel ? 0xf59e0b : 0x1d4ed8 })));
          pMesh.userData = { featureId: f.id, pickKind: "sketch_profile", profileIdx: pIdx };
          designGroup.add(pMesh);
          pickMeshes.push(pMesh);
        });
        continue;
      }

      const geom = createThreeGeometryForFeature(f);
      const isSelected = f.id === st.selectedId;
      const op = f.op || "join";
      const spIdx = Math.max(0, Math.min(3, (Number(f.spool) || 1) - 1));
      const baseCol = spools[spIdx] || fallbackCols[spIdx];

      let mat;
      if (op === "cut") {
        mat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, transparent: true, opacity: isSelected ? 0.58 : 0.36, roughness: 0.4, depthWrite: false });
      } else if (op === "intersect") {
        mat = new THREE.MeshStandardMaterial({ color: 0x00c2ff, transparent: true, opacity: isSelected ? 0.55 : 0.32, roughness: 0.4, depthWrite: false });
      } else {
        mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(baseCol), roughness: 0.38, metalness: 0.06, emissive: isSelected ? new THREE.Color(0x4f46e5) : new THREE.Color(0x000000), emissiveIntensity: isSelected ? 0.16 : 0.0 });
      }

      const mesh = new THREE.Mesh(geom, mat);
      const h = featureHeight(f);
      mesh.position.set(Number(f.x) || 0, (Number(f.z) || 0) + h * 0.5, -(Number(f.y) || 0));
      const rx = THREE.MathUtils.degToRad(Number(f.rx) || 0), ry = THREE.MathUtils.degToRad(Number(f.ry) || 0), rz = THREE.MathUtils.degToRad(Number(f.rz) || 0);
      mesh.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rz))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), ry))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx));

      if (isSelected || op !== "join") {
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom, 24), new THREE.LineBasicMaterial({ color: isSelected ? 0xffb703 : op === "cut" ? 0xe03131 : 0x0ea5e9 })));
      }
      mesh.userData = { featureId: f.id, pickKind: "solid" };
      designGroup.add(mesh);
      pickMeshes.push(mesh);
    }

    if (!st.selectedFaces.length && !st.selectedEdges.length) clearFaceHighlight();
    else rebuildSelectionHighlights();
    rebuildOriginAndConstructPlanes();
    rebuildExtrudeArrowGizmo();
    updateSectionClipping();
    designGroup.visible = st.viewMode === "design";
    if (csgMesh) csgMesh.visible = st.viewMode === "csg";
  }

  function initCadViewport(canvasEl, wrapEl) {
    disposeViewport();
    const w = wrapEl.clientWidth || 500, h = wrapEl.clientHeight || 360;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf2f6fc);
    camera = new THREE.PerspectiveCamera(38, w / h, 0.5, 2000);
    camera.position.set(95, 78, 105);

    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.target.set(0, 12, 0);

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcad6ec, 1.0));
    const dl1 = new THREE.DirectionalLight(0xffffff, 0.95); dl1.position.set(120, 200, 140); scene.add(dl1);
    const dl2 = new THREE.DirectionalLight(0xeef4ff, 0.45); dl2.position.set(-120, 80, -100); scene.add(dl2);

    scene.add(new THREE.GridHelper(160, 16, 0x8b9dc3, 0xd8e2f0));
    const axes = new THREE.AxesHelper(35); axes.position.set(-80, 0.2, 80); scene.add(axes);

    designGroup = new THREE.Group(); scene.add(designGroup);
    originPlanesGroup = new THREE.Group(); scene.add(originPlanesGroup);
    constructPlanesGroup = new THREE.Group(); scene.add(constructPlanesGroup);
    extrudeArrowGroup = new THREE.Group(); scene.add(extrudeArrowGroup);
    measureGroup = new THREE.Group(); scene.add(measureGroup);
    selectionHighlightGroup = new THREE.Group(); scene.add(selectionHighlightGroup);

    // Raycasting para: 1) Arrastre de Flecha 3D de Extrusión, 2) Selección de Planos, 3) Medir (I), 4) Caras 3D y Perfiles!
    const ray = new THREE.Raycaster();
    let downPt = null;
    let arrowDrag = null;
    const dragPill = hostEl.querySelector("#f360-arrow-pill");

    const ndcFromEvt = (e) => {
      const rect = canvasEl.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    };

    canvasEl.addEventListener("pointerdown", (e) => {
      downPt = { x: e.clientX, y: e.clientY };
      if (st.viewMode !== "design" || e.button !== 0) return;

      // Prioridad 1: Agarrar la FLECHA 3D de Extrusión!
      ray.setFromCamera(ndcFromEvt(e), camera);
      const arrowHits = ray.intersectObjects(arrowPickMeshes, false);
      if (arrowHits.length) {
        const ud = arrowHits[0].object.userData;
        const feat = st.features.find((x) => x.id === ud.featureId);
        if (feat) {
          controls.enabled = false;
          // Proyectar eje 3D de la flecha a pantalla para que arrastrar siempre coincida con la vista!
          const p0 = ud.anchorThree.clone().project(camera);
          const p1 = ud.anchorThree.clone().add(ud.dirThree.clone().multiplyScalar(20)).project(camera);
          const rect = canvasEl.getBoundingClientRect();
          const sx = (p1.x - p0.x) * rect.width * 0.5;
          const sy = -(p1.y - p0.y) * rect.height * 0.5;
          const slen = Math.hypot(sx, sy) || 40;
          arrowDrag = {
            feat, plane: ud.plane, startX: e.clientX, startY: e.clientY,
            ux: sx / slen, uy: sy / slen, pxPerMm: slen / 20,
            origH: Number(feat.h) || 10, origZ: Number(feat.z) || 0, origOp: feat.op || "join",
            moved: false,
          };
          return;
        }
      }
    });

    canvasEl.addEventListener("pointermove", (e) => {
      if (!arrowDrag) return;
      const dx = e.clientX - arrowDrag.startX, dy = e.clientY - arrowDrag.startY;
      if (!arrowDrag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        arrowDrag.moved = true;
        if (!st.opDialog) pushUndo3D();
      }
      const deltaMm = Math.round(((dx * arrowDrag.ux + dy * arrowDrag.uy) / Math.max(0.8, arrowDrag.pxPerMm)) * 2) / 2;
      const f = arrowDrag.feat;
      const rawSigned = arrowDrag.origH + deltaMm;
      if (rawSigned >= 1) {
        f.h = r1(rawSigned);
        f.z = arrowDrag.origZ;
        f.op = arrowDrag.origOp === "cut" ? "cut" : "join";
      } else {
        // Arrastrar hacia el lado opuesto -> se vuelve CORTE rojo automáticamente (como Fusion 360!)
        const cutD = Math.max(1, r1(Math.abs(rawSigned) + 1));
        f.h = cutD;
        f.op = "cut";
        if (arrowDrag.plane === "XY") f.z = r1(arrowDrag.origZ - cutD);
      }
      if (dragPill) {
        dragPill.textContent = f.op === "cut"
          ? `⬇️ ${L("Cortar", "Cut")}: -${f.h} mm`
          : `⬆️ ${L("Extruir", "Extrude")}: +${f.h} mm`;
        dragPill.classList.remove("hidden");
        dragPill.classList.toggle("is-cut", f.op === "cut");
      }
      syncOpDialogFromArrow(f);
      rebuildLive3DPrimitives();
    });

    canvasEl.addEventListener("pointerup", (e) => {
      if (arrowDrag) {
        const wasMoved = arrowDrag.moved;
        controls.enabled = true;
        arrowDrag = null;
        if (dragPill) dragPill.classList.add("hidden");
        if (wasMoved) {
          renderFeatureTreeAndInspector();
          rebuildLive3DPrimitives();
          return;
        }
      }
      if (!downPt || st.viewMode !== "design") return;
      if (Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 5) return;

      ray.setFromCamera(ndcFromEvt(e), camera);

      // Modo Selector de Plano/Cara para Nuevo Boceto
      if (st.pickingSketchPlane) {
        const fHits = ray.intersectObjects(pickMeshes.filter((m) => m.userData.pickKind === "solid"), false);
        if (fHits.length) {
          selectPlanarFaceFromHit(fHits[0]);
          st.pickingSketchPlane = false;
          sketchOnSelectedFace();
          return;
        }
        const pHits = ray.intersectObjects(planePickMeshes, false);
        if (pHits.length) {
          const ud = pHits[0].object.userData;
          st.pickingSketchPlane = false;
          sketchOnPlaneOrOffset(ud.plane, ud.offset || 0, ud.name || ud.plane);
          return;
        }
        return;
      }

      // Modo Inspección: Medir (I)
      if (st.inspectMode === "measure") {
        const hits = ray.intersectObjects(pickMeshes, false);
        if (hits.length) {
          const h = hits[0];
          const cadPt = { x: r1(h.point.x), y: r1(-h.point.z), z: r1(h.point.y) };
          if (st.measurePts.length >= 2) st.measurePts = [];
          st.measurePts.push({ cad: cadPt, three: h.point.clone() });
          if (st.measurePts.length === 1) {
            selectPlanarFaceFromHit(h);
            const f = st.selectedFace;
            st.measureResult = f
              ? `📏 P1 (${cadPt.x}, ${cadPt.y}, ${cadPt.z}) · ${f.label}: ${r1(f.spanCad.x)}×${r1(f.plane === "XY" ? f.spanCad.y : f.spanCad.z)} mm · ${f.areaMm2} mm² · ${L("Clic 2° punto para distancia", "Click 2nd point for distance")}`
              : `📏 P1 (${cadPt.x}, ${cadPt.y}, ${cadPt.z}) · ${L("Clic 2° punto", "Click 2nd point")}`;
          } else {
            const a = st.measurePts[0].cad, b = st.measurePts[1].cad;
            const d3 = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
            st.measureResult = `📏 ${L("Distancia 3D", "3D Dist")}: ${d3.toFixed(2)} mm · ΔX=${Math.abs(b.x - a.x).toFixed(1)} · ΔY=${Math.abs(b.y - a.y).toFixed(1)} · ΔZ=${Math.abs(b.z - a.z).toFixed(1)} mm`;
          }
          rebuildMeasureOverlay();
          updateSelectionBanner();
        }
        return;
      }

      // Selección de Caras 3D, Aristas 3D (con Ctrl+Clic múltiple!) y Planos de Construcción
      const cpHits = ray.intersectObjects(planePickMeshes.filter((m) => m.userData.pickKind === "construct_plane"), false);
      const hits = ray.intersectObjects(pickMeshes, false);
      const additive = !!(e.ctrlKey || e.metaKey);
      if (hits.length && hits[0].object.userData.featureId) {
        const hit = hits[0];
        if (hit.object.userData.pickKind === "sketch_profile") {
          clearAll3DSelection();
          st.selectedId = hit.object.userData.featureId;
          st.selectedProfile = { featureId: hit.object.userData.featureId, profileIdx: hit.object.userData.profileIdx };
        } else {
          // Detectar si el clic tocó una ARISTA afilada (<= 7.5 px) o una CARA plana!
          const edgeHit = tryDetectSharpEdgeAtClick(hit, e.clientX, e.clientY, canvasEl);
          if (edgeHit) selectEdgeFromCandidate(edgeHit, additive);
          else selectPlanarFaceFromHit(hit, additive);
        }
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
      } else if (cpHits.length) {
        const ud = cpHits[0].object.userData;
        sketchOnPlaneOrOffset(ud.plane, ud.offset, ud.name);
      } else if (!additive) {
        clearAll3DSelection();
        updateSelectionBanner(); rebuildLive3DPrimitives();
      }
    });

    resizeObs = new ResizeObserver(() => {
      if (!renderer || !camera) return;
      const nw = wrapEl.clientWidth, nh = wrapEl.clientHeight;
      if (nw > 0 && nh > 0) { camera.aspect = nw / nh; camera.updateProjectionMatrix(); renderer.setSize(nw, nh, false); }
    });
    resizeObs.observe(wrapEl);

    function loop() {
      animId = requestAnimationFrame(loop);
      if (controls) controls.update();
      if (renderer && scene && camera) renderer.render(scene, camera);
    }
    loop();
    rebuildLive3DPrimitives();
  }

  function setCadCameraView(mode) {
    if (!camera || !controls) return;
    controls.target.set(0, 12, 0);
    if (mode === "top") camera.position.set(0, 145, 0.1);
    else if (mode === "front") camera.position.set(0, 22, 140);
    else if (mode === "right") camera.position.set(140, 22, 0);
    else camera.position.set(95, 78, 105);
    controls.update();
  }

  // =========================================================================
  // RENDERIZADO DEL ESPACIO DE TRABAJO FULLSCREEN AUTODESK FUSION 360
  // =========================================================================
  async function mount(containerEl) {
    hostEl = containerEl;
    hostEl.innerHTML = `<div class="empty-mini">⏳ ${L("Cargando MiaCAD 3D...", "Loading MiaCAD 3D...")}</div>`;
    await ensureTemplatesLoaded();
    renderCadWorkspace();
  }

  function renderCadWorkspace() {
    if (!hostEl) return;
    const tplOpts = Object.entries(st.templates)
      .map(([k, v]) => `<option value="${k}">${v.icon || "📐"} ${isEs() ? v.name_es : v.name_en}</option>`).join("");
    const projOpts = st.projects
      .map((p) => `<option value="${p.id}">📂 ${p.name} (${p.feature_count})</option>`).join("");

    hostEl.innerHTML = `
      <div class="f360-shell">
        <!-- BARRA SUPERIOR FUSION 360: VOLVER A MIA | SÓLIDO / BOCETO | UNDO/REDO | PLANTILLAS | ATAJOS -->
        <div class="f360-topbar">
          <div class="f360-tabs">
            ${onExitToMia ? `<button type="button" id="btn-cad-back-mia" class="f360-mia-switch">🧸 ${L("Volver a Mia", "Back to Mia")}</button>` : ""}
            ${onOpenProLab ? `<button type="button" id="btn-cad-open-pro" class="f360-mini-btn">🔬 ${L("Avanzado", "Pro Lab")}</button>` : ""}
            <button type="button" class="f360-tab active" id="f360-tab-solid">${cadIcon("primitives", 15)} ${L("SÓLIDO", "SOLID")}</button>
            <button type="button" class="f360-tab" id="f360-tab-sketch">${cadIcon("create_sketch", 15)} ${L("BOCETO", "SKETCH")}</button>
            <input id="cad-proj-name" class="f360-doc-name" type="text" maxlength="32" value="${st.projectName}" placeholder="${L("Nombre de pieza", "Part name")}" />
          </div>
          <div class="f360-top-actions">
            <button type="button" id="btn-cad-undo3d" class="f360-mini-btn" title="${L("Deshacer (Ctrl+Z)", "Undo (Ctrl+Z)")}">${cadIcon("undo", 15)}</button>
            <button type="button" id="btn-cad-redo3d" class="f360-mini-btn" title="${L("Rehacer (Ctrl+Y)", "Redo (Ctrl+Y)")}">${cadIcon("redo", 15)}</button>
            <select id="cad-tpl-select" class="f360-sel"><option value="">✨ ${L("Plantillas...", "Templates...")}</option>${tplOpts}</select>
            <select id="cad-proj-select" class="f360-sel"><option value="">📂 ${L("Mis CAD", "My CAD")} (${st.projects.length})</option>${projOpts}</select>
            <button type="button" id="btn-cad-save-proj" class="f360-mini-btn">${cadIcon("save", 15)} ${L("Guardar", "Save")}</button>
            <button type="button" id="btn-cad-keys" class="f360-mini-btn" title="${L("Atajos de teclado Fusion 360", "Fusion 360 Keyboard Shortcuts")}">${cadIcon("keyboard", 15)}</button>
          </div>
        </div>

        <!-- CINTA AGRUPADA AUTODESK FUSION 360 (CREAR | MODIFICAR | CONSTRUIR | INSPECCIONAR) -->
        <div class="f360-ribbon">
          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn active" id="btn-f360-select3d" data-f360-act="select" title="${L("Seleccionar Caras y Aristas (V / Esc) · Ctrl+Clic = Múltiple", "Select Faces & Edges (V / Esc) · Ctrl+Click = Multi")}">
                <span class="f360-ico">${cadIcon("select", 20)}</span><small>${L("Selec (V)", "Select (V)")}</small>
              </button>
              <button type="button" class="f360-tool-btn f360-tool-primary" data-f360-act="create_sketch">
                <span class="f360-ico">${cadIcon("create_sketch", 20)}</span><small>${L("Boceto", "Sketch")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="extrude">
                <span class="f360-ico">${cadIcon("extrude", 20)}</span><small>${L("Extruir (E)", "Extrude (E)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="revolve">
                <span class="f360-ico">${cadIcon("revolve", 20)}</span><small>${L("Revol.", "Revolve")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="loft">
                <span class="f360-ico">${cadIcon("loft", 20)}</span><small>Loft</small>
              </button>
              <button type="button" class="f360-tool-btn" data-add-prim="screw_hole">
                <span class="f360-ico">${cadIcon("hole", 20)}</span><small>${L("Barreno (H)", "Hole (H)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" id="btn-f360-prim-menu">
                <span class="f360-ico">${cadIcon("primitives", 20)}</span><small>${L("Primit. ▾", "Prim. ▾")}</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("CREAR", "CREATE")}</div>
          </div>

          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn" data-f360-act="shell">
                <span class="f360-ico">${cadIcon("shell", 20)}</span><small>${L("Vaciado", "Shell")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="fillet">
                <span class="f360-ico">${cadIcon("fillet_3d", 20)}</span><small>${L("Fillet (F)", "Fillet (F)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="combine">
                <span class="f360-ico">${cadIcon("combine", 20)}</span><small>${L("Combinar", "Combine")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="pat_circ">
                <span class="f360-ico">${cadIcon("pattern_circ", 20)}</span><small>${L("Patrón", "Pattern")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="mirror_x">
                <span class="f360-ico">${cadIcon("mirror_3d", 20)}</span><small>${L("Simetría", "Mirror")}</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("MODIFICAR", "MODIFY")}</div>
          </div>

          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn" data-f360-act="offset_plane">
                <span class="f360-ico">${cadIcon("offset_plane", 20)}</span><small>${L("Pl. Desfase", "Offset Pl.")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="midplane">
                <span class="f360-ico">${cadIcon("midplane", 20)}</span><small>${L("Pl. Medio", "Midplane")}</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("CONSTRUIR", "CONSTRUCT")}</div>
          </div>

          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn ${st.inspectMode === "measure" ? "active" : ""}" data-f360-act="measure">
                <span class="f360-ico">${cadIcon("measure", 20)}</span><small>${L("Medir (I)", "Measure (I)")}</small>
              </button>
              <button type="button" class="f360-tool-btn ${st.section.enabled ? "active" : ""}" data-f360-act="section">
                <span class="f360-ico">${cadIcon("section", 20)}</span><small>${L("Sección", "Section")}</small>
              </button>
              <button type="button" class="f360-tool-btn" id="btn-cad-preview-csg">
                <span class="f360-ico">${cadIcon("csg", 20)}</span><small>${L("Sólido CSG", "CSG Solid")}</small>
              </button>
              <select id="cad-quality" class="f360-qual-sel">
                <option value="draft" ${st.quality === "draft" ? "selected" : ""}>⚡ ${L("Borr.", "Draft")}</option>
                <option value="normal" ${st.quality === "normal" ? "selected" : ""}>⭐ ${L("Norm.", "Norm.")}</option>
                <option value="fine" ${st.quality === "fine" ? "selected" : ""}>💎 ${L("Alta", "Fine")}</option>
              </select>
            </div>
            <div class="f360-group-lbl">${L("INSPECCIONAR", "INSPECT")}</div>
          </div>
        </div>

        <!-- Sub-menús contextuales desplegables -->
        <div id="f360-prim-pop" class="f360-prim-drawer hidden">
          <span class="f360-prim-drawer-lbl">${L("Primitivas 3D:", "3D Primitives:")}</span>
          <button type="button" data-add-prim="box">🧊 ${L("Caja", "Box")}</button>
          <button type="button" data-add-prim="cylinder">🛢️ ${L("Cilindro", "Cylinder")}</button>
          <button type="button" data-add-prim="tube">⭕ ${L("Tubo", "Tube")}</button>
          <button type="button" data-add-prim="cone">🔺 ${L("Cono", "Cone")}</button>
          <button type="button" data-add-prim="sphere">⚪ ${L("Esfera", "Sphere")}</button>
          <button type="button" data-add-prim="wedge">📐 ${L("Cuña", "Wedge")}</button>
          <button type="button" data-add-prim="text">🔤 ${L("Texto 3D", "3D Text")}</button>
        </div>

        <div id="f360-section-bar" class="f360-prim-drawer ${st.section.enabled ? "" : "hidden"}">
          <span class="f360-prim-drawer-lbl">🔪 ${L("Análisis de Sección (Plano de Corte):", "Section Analysis (Clipping Plane):")}</span>
          <select id="f360-sec-axis" class="f360-qual-sel">
            <option value="X" ${st.section.axis === "X" ? "selected" : ""}>Eje X</option>
            <option value="Y" ${st.section.axis === "Y" ? "selected" : ""}>Eje Y</option>
            <option value="Z" ${st.section.axis === "Z" ? "selected" : ""}>Eje Z</option>
          </select>
          <input id="f360-sec-pos" type="range" min="-60" max="60" step="0.5" value="${st.section.pos}" style="flex:1;min-width:140px" />
          <strong id="f360-sec-val">${st.section.pos} mm</strong>
          <button type="button" id="btn-sec-close">✕</button>
        </div>

        <div id="f360-keys-drawer" class="f360-prim-drawer ${st.showShortcuts ? "" : "hidden"}">
          <span class="f360-prim-drawer-lbl">⌨️ ${L("Atajos Fusion 360:", "Fusion 360 Shortcuts:")}</span>
          <span><b>E</b>=Extruir · <b>Q</b>=Extruir Cara · <b>H</b>=Barreno · <b>F</b>=Fillet · <b>I</b>=Medir · <b>Ctrl+Z</b>=Deshacer · <b>Ctrl+Y</b>=Rehacer · ${L("En Boceto:", "In Sketch:")} <b>L</b>=Línea · <b>R</b>=Rect · <b>C</b>=Círculo · <b>D</b>=Cota · <b>P</b>=Proyectar · <b>T</b>=Recortar · <b>O</b>=Offset · <b>M</b>=Mirror · <b>X</b>=Constr.</span>
        </div>

        <!-- ESPACIO DE TRABAJO 3 ZONAS CON NAVEGADOR CONTRAÍBLE -->
        <div class="f360-workspace ${st.browserCollapsed ? "browser-collapsed" : ""}">
          <aside id="f360-browser" class="f360-browser ${st.browserCollapsed ? "collapsed" : ""}"></aside>

          <div class="cad-viewport-col">
            <div id="cad-stage-wrap" class="cad-stage-wrap">
              <canvas id="cad-canvas"></canvas>
              <div class="cad-cam-bar">
                <button type="button" data-cad-cam="iso">Iso</button>
                <button type="button" data-cad-cam="top">${L("Sup.", "Top")}</button>
                <button type="button" data-cad-cam="front">${L("Frente", "Front")}</button>
                <button type="button" data-cad-cam="right">${L("Der.", "Right")}</button>
              </div>
              <div class="cad-mode-bar">
                <button type="button" id="btn-cad-mode-design" class="${st.viewMode === "design" ? "active" : ""}">🎨 ${L("Diseño Vivo", "Live Edit")}</button>
                <button type="button" id="btn-cad-mode-csg" class="${st.viewMode === "csg" ? "active" : ""}">⚙️ ${L("Sólido CSG", "CSG Solid")}</button>
              </div>
              <div id="f360-arrow-pill" class="f360-arrow-pill hidden"></div>
              <div id="f360-op-dialog" class="f360-op-dialog hidden"></div>
              <div id="f360-sel-actions" class="f360-sel-actions hidden"></div>
              <div id="cad-stats-pill" class="cad-stats-pill ${st.csgStats ? "" : "hidden"}"></div>
            </div>
            <div class="cad-legend">
              <span>🎯 ${L("Arrastra la flecha 3D · Clic = Cara o Arista · Ctrl+Clic = Selección múltiple · Esc = Solo Seleccionar", "Drag 3D arrow · Click = Face or Edge · Ctrl+Click = Multi-select · Esc = Select only")}</span>
            </div>
          </div>

          <div class="cad-sidebar-col">
            <div id="cad-inspector" class="cad-inspector"></div>
          </div>
        </div>

        <!-- LÍNEA DE TIEMPO PARAMÉTRICA INFERIOR FUSION 360 -->
        <div class="f360-timeline-bar">
          <div class="f360-tl-controls">
            <button type="button" id="btn-tl-start" title="${L("Inicio", "Start")}">⏮️</button>
            <button type="button" id="btn-tl-prev" title="${L("Paso atrás", "Step back")}">◀️</button>
            <button type="button" id="btn-tl-play" title="${L("Reproducir historial", "Play history")}">▶️</button>
            <button type="button" id="btn-tl-next" title="${L("Paso adelante", "Step forward")}">⏩</button>
            <button type="button" id="btn-tl-end" title="${L("Final", "End")}">⏭️</button>
            <span id="cad-feat-count" class="f360-tl-counter">${st.features.length}/${st.features.length}</span>
          </div>
          <div id="cad-feature-tree" class="f360-timeline-strip"></div>
          <div class="f360-tl-right">
            <button type="button" id="btn-tl-move-l" class="f360-tl-mini" title="${L("Mover antes", "Move earlier")}">◀</button>
            <button type="button" id="btn-tl-move-r" class="f360-tl-mini" title="${L("Mover después", "Move later")}">▶</button>
            <button type="button" id="btn-cad-export" class="btn-giant-go f360-print-btn">🚀 ${L("Enviar a MiaSlicer", "Send to MiaSlicer")}</button>
          </div>
        </div>
      </div>
    `;

    // Bind eventos principales
    hostEl.querySelector("#btn-cad-back-mia")?.addEventListener("click", () => { if (onExitToMia) onExitToMia(); });
    hostEl.querySelector("#btn-cad-open-pro")?.addEventListener("click", () => { if (onOpenProLab) onOpenProLab(); });
    hostEl.querySelector("#btn-cad-undo3d")?.addEventListener("click", doUndo3D);
    hostEl.querySelector("#btn-cad-redo3d")?.addEventListener("click", doRedo3D);
    hostEl.querySelector("#btn-cad-keys")?.addEventListener("click", () => {
      st.showShortcuts = !st.showShortcuts;
      hostEl.querySelector("#f360-keys-drawer")?.classList.toggle("hidden", !st.showShortcuts);
    });
    hostEl.querySelector("#cad-proj-name").addEventListener("input", (e) => (st.projectName = e.target.value));
    hostEl.querySelector("#cad-quality").addEventListener("change", (e) => (st.quality = e.target.value));

    const startSketchFlow = () => {
      if (st.selectedFace) { sketchOnSelectedFace(); return; }
      st.pickingSketchPlane = !st.pickingSketchPlane;
      st.inspectMode = null;
      hostEl.querySelector("#btn-f360-select3d")?.classList.toggle("active", !st.pickingSketchPlane && !st.inspectMode);
      rebuildOriginAndConstructPlanes();
      updateSelectionBanner();
    };

    hostEl.querySelector("#f360-tab-sketch").addEventListener("click", () => {
      if (st.selectedFace) { sketchOnSelectedFace(); return; }
      const cur = st.features.find((x) => x.id === st.selectedId);
      if (cur && cur.type === "sketch_feature" && String(cur.mode_3d || "").toLowerCase() === "sketch_only") {
        openSketchEditorFor(cur, false);
      } else {
        startSketchFlow();
      }
    });

    // Sección (Clipping Plane) bindings
    const secAxis = hostEl.querySelector("#f360-sec-axis");
    const secPos = hostEl.querySelector("#f360-sec-pos");
    const secVal = hostEl.querySelector("#f360-sec-val");
    secAxis.addEventListener("change", (e) => { st.section.axis = e.target.value; updateSectionClipping(); });
    secPos.addEventListener("input", (e) => {
      st.section.pos = Number(e.target.value) || 0;
      secVal.textContent = `${st.section.pos} mm`;
      updateSectionClipping();
    });
    hostEl.querySelector("#btn-sec-close").addEventListener("click", () => {
      st.section.enabled = false;
      hostEl.querySelector("#f360-section-bar")?.classList.add("hidden");
      hostEl.querySelector('[data-f360-act="section"]')?.classList.remove("active");
      updateSectionClipping();
    });

    // Timeline playback + rollback
    const setRollback = (pos) => {
      const clamped = Math.max(0, Math.min(st.features.length, pos));
      st.rollbackIndex = clamped >= st.features.length ? null : clamped;
      st.selectedFace = null; st.selectedProfile = null; clearFaceHighlight();
      st.viewMode = "design"; updateModeButtons();
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
    };
    hostEl.querySelector("#btn-tl-start").addEventListener("click", () => { stopTimelinePlay(); setRollback(0); });
    hostEl.querySelector("#btn-tl-prev").addEventListener("click", () => { stopTimelinePlay(); setRollback(getRollbackPos() - 1); });
    hostEl.querySelector("#btn-tl-next").addEventListener("click", () => { stopTimelinePlay(); setRollback(getRollbackPos() + 1); });
    hostEl.querySelector("#btn-tl-end").addEventListener("click", () => { stopTimelinePlay(); setRollback(st.features.length); });
    hostEl.querySelector("#btn-tl-play").addEventListener("click", () => {
      if (playTimer) { stopTimelinePlay(); hostEl.querySelector("#btn-tl-play").textContent = "▶️"; return; }
      if (!st.features.length) return;
      let step = getRollbackPos() >= st.features.length ? 0 : getRollbackPos();
      setRollback(step);
      hostEl.querySelector("#btn-tl-play").textContent = "⏸️";
      playTimer = setInterval(() => {
        step += 1; setRollback(step);
        if (step >= st.features.length) { stopTimelinePlay(); const b2 = hostEl?.querySelector("#btn-tl-play"); if (b2) b2.textContent = "▶️"; }
      }, 750);
    });
    const reorderSelected = (dir) => {
      const idx = st.features.findIndex((x) => x.id === st.selectedId);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= st.features.length) return;
      pushUndo3D();
      const [item] = st.features.splice(idx, 1);
      st.features.splice(next, 0, item);
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    };
    hostEl.querySelector("#btn-tl-move-l").addEventListener("click", () => reorderSelected(-1));
    hostEl.querySelector("#btn-tl-move-r").addEventListener("click", () => reorderSelected(1));

    const primPop = hostEl.querySelector("#f360-prim-pop");
    hostEl.querySelector("#btn-f360-prim-menu").addEventListener("click", (e) => { e.stopPropagation(); primPop.classList.toggle("hidden"); });
    hostEl.addEventListener("click", () => primPop && primPop.classList.add("hidden"));

    const activateSelect3D = (clearSel = false) => {
      if (st.opDialog) cancelOpDialog(true);
      st.pickingSketchPlane = false;
      st.inspectMode = null;
      primPop?.classList.add("hidden");
      hostEl.querySelector('[data-f360-act="measure"]')?.classList.remove("active");
      hostEl.querySelector("#btn-f360-select3d")?.classList.add("active");
      if (clearSel) clearAll3DSelection();
      rebuildOriginAndConstructPlanes();
      rebuildMeasureOverlay();
      updateSelectionBanner();
      rebuildLive3DPrimitives();
    };

    // Acciones Ribbon Fusion 360 (CREATE | MODIFY | CONSTRUCT | INSPECT) — TODAS con diálogo para elegir cuánto modificar!
    const runRibbonAction = (act) => {
      if (act === "select") { activateSelect3D(false); return; }
      if (st.opDialog) cancelOpDialog(true);
      const cur = st.features.find((x) => x.id === st.selectedId);
      if (act === "create_sketch") { startSketchFlow(); return; }
      if (act === "extrude" || act === "revolve" || act === "shell" || act === "loft") {
        if (st.selectedProfile) {
          const skF = st.features.find((x) => x.id === st.selectedProfile.featureId);
          if (skF) { createOperationFromSketchProfile(skF, act, "join", st.selectedProfile.profileIdx); return; }
        }
        if (cur && cur.type === "sketch_feature" && String(cur.mode_3d || "").toLowerCase() === "sketch_only") {
          createOperationFromSketchProfile(cur, act, "join", -1); return;
        }
        if (st.selectedFace) {
          if (act === "extrude") { extrudeSelectedFace(false); return; }
          if (act === "shell") { shellSelectedFace(); return; }
        }
        if (cur && cur.type === "sketch_feature") {
          const preSnap = snapshot3D();
          cur.mode_3d = act; st.viewMode = "design"; updateModeButtons();
          if (act === "revolve") openRevolveDialog(cur, preSnap);
          else if (act === "shell") openShellDialog(cur, preSnap, null);
          else if (act === "loft") openLoftDialog(cur, preSnap);
          else openExtrudeDialog(cur, preSnap, null);
        } else if (cur && act === "extrude" && ["box", "cylinder", "tube", "cone"].includes(cur.type)) {
          openExtrudeDialog(cur, snapshot3D(), null);
        } else if (cur && act === "shell" && cur.type === "box") {
          const preSnap = snapshot3D();
          const wall = 2.6;
          const nf = {
            id: uid(), type: "box", op: "cut", name: L(`Vaciado ${cur.name}`, `Shell ${cur.name}`),
            w: Math.max(2, r1((Number(cur.w) || 20) - wall * 2)), d: Math.max(2, r1((Number(cur.d) || 20) - wall * 2)),
            h: Math.max(2, Number(cur.h) || 12), fillet: Math.max(0, (Number(cur.fillet) || 0) - 1),
            x: Number(cur.x) || 0, y: Number(cur.y) || 0, z: r1((Number(cur.z) || 0) + 2.4),
            rx: Number(cur.rx) || 0, ry: Number(cur.ry) || 0, rz: Number(cur.rz) || 0, spool: 1, visible: true,
          };
          insertFeatureAtTimeline(nf, false);
          openShellDialog(nf, preSnap, deepClone(cur));
        } else {
          showToast(L("💡 Selecciona una cara 3D, cuerpo o Boceto 2D primero", "💡 Select a 3D face, body, or 2D Sketch first"), 2800);
        }
        return;
      }
      if (act === "fillet") {
        const fids = [...(st.selectedFaces || []).map((x) => x.featureId), ...(st.selectedEdges || []).map((x) => x.featureId)];
        if (fids.length > 0) { clearAll3DSelection(); openMultiFilletDialog(fids, snapshot3D()); return; }
        if (!cur) { showToast(L("💡 Selecciona un cuerpo, cara o arista para aplicar Fillet", "💡 Select a body, face, or edge to apply Fillet"), 2400); return; }
        openFilletDialog(cur, snapshot3D());
        return;
      }
      if (act === "combine") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para Combinar", "💡 Select a body to Combine"), 2400); return; }
        openCombineDialog(cur, snapshot3D());
        return;
      }
      if (act === "pat_circ") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para crear un Patrón", "💡 Select a body to create a Pattern"), 2400); return; }
        openPatternDialog(cur, snapshot3D());
        return;
      }
      if (act === "mirror_x") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para Simetría", "💡 Select a body to Mirror"), 2400); return; }
        openMirrorDialog(cur, snapshot3D());
        return;
      }
      if (act === "offset_plane") {
        const preSnap = snapshot3D();
        const basePl = st.selectedFace ? st.selectedFace.plane : "XY";
        const baseOff = st.selectedFace
          ? (basePl === "XY" ? st.selectedFace.centerCad.z + 12 : basePl === "XZ" ? st.selectedFace.centerCad.y + 12 : st.selectedFace.centerCad.x + 12)
          : (getGlobalBoundsCad().maxZ + 10);
        const cp = { id: uid("pl"), name: L(`Plano ${basePl} +${r1(baseOff)}mm`, `${basePl} Plane +${r1(baseOff)}mm`), basePlane: basePl, offset: r1(baseOff), visible: true };
        st.constructionPlanes.push(cp);
        st.foldersOpen.construct = true;
        openConstructPlaneDialog(cp, preSnap, false);
        return;
      }
      if (act === "midplane") {
        const preSnap = snapshot3D();
        const gb = getGlobalBoundsCad();
        const midZ = r1(0.5 * (gb.minZ + gb.maxZ));
        const cp = { id: uid("pl"), name: L(`Plano Medio XY (${midZ}mm)`, `Midplane XY (${midZ}mm)`), basePlane: "XY", offset: midZ, visible: true };
        st.constructionPlanes.push(cp);
        st.foldersOpen.construct = true;
        openConstructPlaneDialog(cp, preSnap, true);
        return;
      }
      if (act === "measure") {
        st.inspectMode = st.inspectMode === "measure" ? null : "measure";
        st.pickingSketchPlane = false;
        st.measurePts = []; st.measureResult = null;
        hostEl.querySelector('[data-f360-act="measure"]')?.classList.toggle("active", st.inspectMode === "measure");
        hostEl.querySelector("#btn-f360-select3d")?.classList.toggle("active", !st.pickingSketchPlane && !st.inspectMode);
        rebuildMeasureOverlay(); updateSelectionBanner();
        return;
      }
      if (act === "section") {
        st.section.enabled = !st.section.enabled;
        hostEl.querySelector("#f360-section-bar")?.classList.toggle("hidden", !st.section.enabled);
        hostEl.querySelector('[data-f360-act="section"]')?.classList.toggle("active", st.section.enabled);
        updateSectionClipping();
        return;
      }
    };

    hostEl.querySelectorAll("[data-f360-act]").forEach((btn) => btn.addEventListener("click", () => runRibbonAction(btn.dataset.f360Act)));

    hostEl.querySelector("#cad-tpl-select").addEventListener("change", (e) => {
      const k = e.target.value;
      if (!k || !st.templates[k]) return;
      pushUndo3D();
      st.features = deepClone(st.templates[k].features);
      st.selectedId = st.features[0]?.id || null;
      st.projectName = (isEs() ? st.templates[k].name_es : st.templates[k].name_en)
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
      st.viewMode = "design"; st.csgStats = null; st.rollbackIndex = null;
      st.selectedFace = null; st.selectedProfile = null; clearFaceHighlight();
      hostEl.querySelector("#cad-proj-name").value = st.projectName;
      e.target.value = "";
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateModeButtons(); updateSelectionBanner();
    });

    hostEl.querySelector("#cad-proj-select").addEventListener("change", async (e) => {
      const pid = e.target.value;
      if (!pid) return;
      try {
        const res = await apiJson("/api/cad/projects/load", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: pid }) });
        pushUndo3D();
        st.projectName = res.project.name || pid;
        st.features = deepClone(res.project.features || []);
        st.selectedId = st.features[0]?.id || null;
        st.viewMode = "design"; st.rollbackIndex = null; st.selectedFace = null; st.selectedProfile = null; clearFaceHighlight();
        hostEl.querySelector("#cad-proj-name").value = st.projectName;
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateModeButtons(); updateSelectionBanner();
        showToast(L(`📂 Diseño "${st.projectName}" cargado`, `📂 Loaded "${st.projectName}"`), 2400);
      } catch (err) { showToast("⚠️ " + err.message, 3500); }
      e.target.value = "";
    });

    hostEl.querySelector("#btn-cad-save-proj").addEventListener("click", async () => {
      try {
        const res = await apiJson("/api/cad/projects/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: st.projectName, features: st.features }) });
        st.projects = res.projects || st.projects;
        const sel = hostEl.querySelector("#cad-proj-select");
        if (sel) sel.innerHTML = `<option value="">📂 ${L("Mis CAD", "My CAD")} (${st.projects.length})</option>` + st.projects.map((p) => `<option value="${p.id}">📂 ${p.name} (${p.feature_count})</option>`).join("");
        showToast(L(`💾 Proyecto "${st.projectName}" guardado`, `💾 Saved "${st.projectName}"`), 2600);
      } catch (err) { showToast("⚠️ " + err.message, 3500); }
    });

    hostEl.querySelectorAll("[data-add-prim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        primPop?.classList.add("hidden");
        if (st.opDialog) cancelOpDialog(true);
        const ptype = btn.dataset.addPrim;
        if (ptype === "screw_hole" && st.selectedFace) { holeOnSelectedFace(); return; }
        if (ptype === "text" && st.selectedFace) { textOnSelectedFace(); return; }
        const preSnap = snapshot3D();
        const nf = makeDefaultFeature(ptype);
        if (ptype === "sketch_feature") { insertFeatureAtTimeline(nf, true); openSketchEditorFor(nf, true); return; }
        insertFeatureAtTimeline(nf, false);
        updateModeButtons();
        if (ptype === "screw_hole") openHoleDialog(nf, preSnap, null);
        else if (ptype === "text") openTextDialog(nf, preSnap);
        else openPrimitiveDialog(nf, preSnap);
      });
    });

    hostEl.querySelectorAll("[data-cad-cam]").forEach((btn) => btn.addEventListener("click", () => setCadCameraView(btn.dataset.cadCam)));
    hostEl.querySelector("#btn-cad-mode-design").addEventListener("click", () => { st.viewMode = "design"; updateModeButtons(); rebuildLive3DPrimitives(); });
    hostEl.querySelector("#btn-cad-mode-csg").addEventListener("click", () => { if (csgMesh) { st.viewMode = "csg"; updateModeButtons(); rebuildLive3DPrimitives(); } else computeCsgPreview(); });
    hostEl.querySelector("#btn-cad-preview-csg").addEventListener("click", computeCsgPreview);
    hostEl.querySelector("#btn-cad-export").addEventListener("click", exportToMiaSlicer);

    initCadViewport(hostEl.querySelector("#cad-canvas"), hostEl.querySelector("#cad-stage-wrap"));
    renderFeatureTreeAndInspector();
    updateSelectionBanner();

    // Atajos de teclado oficiales Fusion 360 en modo 3D + Ctrl+Z / Ctrl+Y
    unbind3DKeys();
    key3DHandler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        if (e.shiftKey) doRedo3D(); else doUndo3D();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        doRedo3D();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (st.opDialog) { cancelOpDialog(); hostEl.querySelector("#btn-f360-select3d")?.classList.add("active"); return; }
        const hadTool = st.pickingSketchPlane || !!st.inspectMode || (primPop && !primPop.classList.contains("hidden"));
        if (hadTool) {
          activateSelect3D(false);
          showToast(L("🖱️ Solo Seleccionar activo (Caras/Aristas · Ctrl+Clic múltiple)", "🖱️ Select tool active (Faces/Edges · Ctrl+Click multi)"), 1600);
        } else {
          activateSelect3D(true);
        }
        return;
      }
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) return;
      const k = e.key.toLowerCase();
      if (k === "v") activateSelect3D(false);
      else if (k === "e" || k === "q") runRibbonAction("extrude");
      else if (k === "h") { if (st.selectedFace) holeOnSelectedFace(); else hostEl.querySelector('[data-add-prim="screw_hole"]')?.click(); }
      else if (k === "f") runRibbonAction("fillet");
      else if (k === "i") runRibbonAction("measure");
      else if (k === "m") hostEl.querySelector('[data-cf="x"]')?.focus();
      else if ((k === "delete" || k === "backspace") && st.selectedId) {
        pushUndo3D();
        st.features = st.features.filter((x) => x.id !== st.selectedId);
        st.selectedId = st.features[0]?.id || null;
        clearAll3DSelection();
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
      }
    };
    window.addEventListener("keydown", key3DHandler);
  }

  function updateModeButtons() {
    if (!hostEl) return;
    hostEl.querySelector("#btn-cad-mode-design")?.classList.toggle("active", st.viewMode === "design");
    hostEl.querySelector("#btn-cad-mode-csg")?.classList.toggle("active", st.viewMode === "csg");
    const sp = hostEl.querySelector("#cad-stats-pill");
    if (sp && st.csgStats) {
      const [sx, sy, sz] = st.csgStats.exact_size_mm || [0, 0, 0];
      const estG = (Number(st.csgStats.volume_cm3 || 0) * 1.24).toFixed(1);
      sp.textContent = `📏 ${sx}×${sy}×${sz} mm · ${st.csgStats.volume_cm3} cm³ (~${estG}g)`;
      sp.classList.remove("hidden");
    }
  }

  function getFeatureSvgIcon(f) {
    if (f.type === "sketch_feature") {
      const m = String(f.mode_3d || "extrude").toLowerCase();
      if (m === "sketch_only") return cadIcon("sketch_tile", 16);
      if (m === "revolve") return cadIcon("revolve", 16);
      if (m === "shell") return cadIcon("shell", 16);
      if (m === "loft") return cadIcon("loft", 16);
      return f.op === "cut" ? cadIcon("cut_tile", 16) : cadIcon("extrude", 16);
    }
    if (f.type === "screw_hole") return cadIcon("hole", 16);
    return f.op === "cut" ? cadIcon("cut_tile", 16) : cadIcon("primitives", 16);
  }

  function renderFeatureTreeAndInspector() {
    if (!hostEl) return;
    const browserEl = hostEl.querySelector("#f360-browser");
    const treeEl = hostEl.querySelector("#cad-feature-tree");
    const inspEl = hostEl.querySelector("#cad-inspector");
    const cntEl = hostEl.querySelector("#cad-feat-count");
    const rbPos = getRollbackPos();
    if (cntEl) cntEl.textContent = `${rbPos}/${st.features.length}`;

    // 1) NAVEGADOR LATERAL CONTRAÍBLE ESTILO FUSION 360 (con carpetas desplegables + ojos ocultar/mostrar!)
    if (browserEl) {
      if (st.browserCollapsed) {
        browserEl.innerHTML = `<button type="button" id="btn-br-toggle" class="f360-br-expand-btn" title="${L("Abrir Navegador", "Expand Browser")}">▶</button>`;
        browserEl.querySelector("#btn-br-toggle").addEventListener("click", () => {
          st.browserCollapsed = false;
          hostEl.querySelector(".f360-workspace")?.classList.remove("browser-collapsed");
          browserEl.classList.remove("collapsed");
          renderFeatureTreeAndInspector();
        });
      } else {
        const bodies = st.features.filter((f) => !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only"));
        const sketches = st.features.filter((f) => f.type === "sketch_feature");
        const allBodiesVis = bodies.some((b) => b.visible !== false);
        const allSketchesVis = sketches.some((s) => s.visible !== false);

        browserEl.innerHTML = `
          <div class="f360-br-title">
            <span>${L("NAVEGADOR", "BROWSER")}</span>
            <button type="button" id="btn-br-toggle" class="f360-br-collapse-btn" title="${L("Contraer Navegador", "Collapse Browser")}">◀</button>
          </div>
          <div class="f360-br-units">📐 ${L("Unidades: mm", "Units: mm")}</div>

          <!-- Origen -->
          <div class="f360-br-sec">
            <div class="f360-br-hdr">
              <button type="button" class="f360-br-fold" data-br-fold="origin">${st.foldersOpen.origin ? "▾" : "▸"} 🧭 ${L("Origen", "Origin")}</button>
              <button type="button" id="btn-br-vis-origin" class="f360-eye-btn">${cadIcon(st.showOrigin ? "eye_open" : "eye_off", 14)}</button>
            </div>
            ${
              st.foldersOpen.origin
                ? `<div class="f360-origin-row">
                    <button type="button" data-br-plane="XY">XY</button>
                    <button type="button" data-br-plane="XZ">XZ</button>
                    <button type="button" data-br-plane="YZ">YZ</button>
                  </div>`
                : ""
            }
          </div>

          <!-- Construcción -->
          <div class="f360-br-sec">
            <div class="f360-br-hdr">
              <button type="button" class="f360-br-fold" data-br-fold="construct">${st.foldersOpen.construct ? "▾" : "▸"} ${cadIcon("offset_plane", 14)} ${L("Construcción", "Construction")} (${st.constructionPlanes.length})</button>
            </div>
            ${
              st.foldersOpen.construct
                ? `<div class="f360-br-list">
                    ${
                      st.constructionPlanes.length
                        ? st.constructionPlanes
                            .map(
                              (cp) => `<div class="f360-br-item ${cp.visible === false ? "is-hidden" : ""}" data-br-cp="${cp.id}">
                                <span class="f360-br-name">${cp.name}</span>
                                <button type="button" data-br-cp-vis="${cp.id}" class="f360-eye-btn">${cadIcon(cp.visible === false ? "eye_off" : "eye_open", 13)}</button>
                                <button type="button" data-br-cp-del="${cp.id}" class="f360-eye-btn">${cadIcon("trash", 12)}</button>
                              </div>`
                            )
                            .join("")
                        : `<div class="f360-br-empty">${L("Sin planos extra", "No extra planes")}</div>`
                    }
                  </div>`
                : ""
            }
          </div>

          <!-- Cuerpos (con ojo maestro + ojo por cuerpo!) -->
          <div class="f360-br-sec">
            <div class="f360-br-hdr">
              <button type="button" class="f360-br-fold" data-br-fold="bodies">${st.foldersOpen.bodies ? "▾" : "▸"} ${cadIcon("primitives", 14)} ${L("Cuerpos", "Bodies")} (${bodies.length})</button>
              <button type="button" id="btn-br-vis-bodies" class="f360-eye-btn" title="${L("Ocultar/Mostrar todos los cuerpos", "Toggle all bodies")}">${cadIcon(allBodiesVis ? "eye_open" : "eye_off", 14)}</button>
            </div>
            ${
              st.foldersOpen.bodies
                ? `<div class="f360-br-list">
                    ${bodies
                      .map(
                        (f) => `<div class="f360-br-item ${f.id === st.selectedId ? "active" : ""} ${f.visible === false ? "is-hidden" : ""}" data-br-sel="${f.id}">
                          ${getFeatureSvgIcon(f)}
                          <span class="f360-br-name">${f.name || f.type}</span>
                          <button type="button" data-br-vis="${f.id}" class="f360-eye-btn">${cadIcon(f.visible === false ? "eye_off" : "eye_open", 13)}</button>
                        </div>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>

          <!-- Bocetos (con ojo maestro + editar directo!) -->
          <div class="f360-br-sec">
            <div class="f360-br-hdr">
              <button type="button" class="f360-br-fold" data-br-fold="sketches">${st.foldersOpen.sketches ? "▾" : "▸"} ${cadIcon("sketch_tile", 14)} ${L("Bocetos", "Sketches")} (${sketches.length})</button>
              <button type="button" id="btn-br-vis-sketches" class="f360-eye-btn" title="${L("Ocultar/Mostrar bocetos", "Toggle all sketches")}">${cadIcon(allSketchesVis ? "eye_open" : "eye_off", 14)}</button>
            </div>
            ${
              st.foldersOpen.sketches
                ? `<div class="f360-br-list">
                    ${
                      sketches.length
                        ? sketches
                            .map(
                              (s) => `<div class="f360-br-item ${s.id === st.selectedId ? "active" : ""} ${s.visible === false ? "is-hidden" : ""}" data-br-sel="${s.id}">
                                ${cadIcon("sketch_tile", 14)}
                                <span class="f360-br-name">${s.name} (${s.plane || "XY"})</span>
                                <button type="button" data-br-vis="${s.id}" class="f360-eye-btn">${cadIcon(s.visible === false ? "eye_off" : "eye_open", 13)}</button>
                                <button type="button" data-br-edit="${s.id}" class="f360-eye-btn" title="${L("Editar Boceto", "Edit Sketch")}">✏️</button>
                              </div>`
                            )
                            .join("")
                        : `<div class="f360-br-empty">${L("Sin bocetos", "No sketches")}</div>`
                    }
                  </div>`
                : ""
            }
          </div>
        `;

        browserEl.querySelector("#btn-br-toggle").addEventListener("click", () => {
          st.browserCollapsed = true;
          hostEl.querySelector(".f360-workspace")?.classList.add("browser-collapsed");
          browserEl.classList.add("collapsed");
          renderFeatureTreeAndInspector();
        });
        browserEl.querySelectorAll("[data-br-fold]").forEach((b) => b.addEventListener("click", () => {
          const k = b.dataset.brFold;
          st.foldersOpen[k] = !st.foldersOpen[k];
          renderFeatureTreeAndInspector();
        }));
        browserEl.querySelector("#btn-br-vis-origin").addEventListener("click", () => {
          st.showOrigin = !st.showOrigin;
          rebuildOriginAndConstructPlanes(); renderFeatureTreeAndInspector();
        });
        browserEl.querySelector("#btn-br-vis-bodies").addEventListener("click", () => {
          pushUndo3D();
          const next = !allBodiesVis;
          bodies.forEach((b) => (b.visible = next));
          renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
        });
        browserEl.querySelector("#btn-br-vis-sketches").addEventListener("click", () => {
          pushUndo3D();
          const next = !allSketchesVis;
          sketches.forEach((s) => (s.visible = next));
          renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
        });
        browserEl.querySelectorAll("[data-br-plane]").forEach((b) => b.addEventListener("click", () => sketchOnPlaneOrOffset(b.dataset.brPlane, 0, b.dataset.brPlane)));
        browserEl.querySelectorAll("[data-br-cp]").forEach((row) => row.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          const cp = st.constructionPlanes.find((x) => x.id === row.dataset.brCp);
          if (cp) sketchOnPlaneOrOffset(cp.basePlane, cp.offset, cp.name);
        }));
        browserEl.querySelectorAll("[data-br-cp-vis]").forEach((b) => b.addEventListener("click", () => {
          const cp = st.constructionPlanes.find((x) => x.id === b.dataset.brCpVis);
          if (cp) { cp.visible = cp.visible === false ? true : false; rebuildOriginAndConstructPlanes(); renderFeatureTreeAndInspector(); }
        }));
        browserEl.querySelectorAll("[data-br-cp-del]").forEach((b) => b.addEventListener("click", () => {
          pushUndo3D();
          st.constructionPlanes = st.constructionPlanes.filter((x) => x.id !== b.dataset.brCpDel);
          rebuildOriginAndConstructPlanes(); renderFeatureTreeAndInspector();
        }));
        browserEl.querySelectorAll("[data-br-sel]").forEach((row) => row.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          st.selectedId = row.dataset.brSel; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
        }));
        browserEl.querySelectorAll("[data-br-vis]").forEach((b) => b.addEventListener("click", () => {
          const f = st.features.find((x) => x.id === b.dataset.brVis);
          if (f) { pushUndo3D(); f.visible = f.visible === false ? true : false; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); }
        }));
        browserEl.querySelectorAll("[data-br-edit]").forEach((b) => b.addEventListener("click", () => {
          const f = st.features.find((x) => x.id === b.dataset.brEdit);
          if (f) openSketchEditorFor(f, false);
        }));
      }
    }

    // 2) LÍNEA DE TIEMPO PARAMÉTRICA INFERIOR (Boceto vs Extrusión diferenciados + Rollback!)
    const tlPieces = [];
    const rbMarkerHtml = `<span class="f360-rollback-bar" title="${L("Marcador de historial (Rollback)", "History Rollback Bar")}"></span>`;
    if (rbPos === 0) tlPieces.push(rbMarkerHtml);

    st.features.forEach((f, idx) => {
      const sel = f.id === st.selectedId ? "active" : "";
      const hid = f.visible === false ? "is-hidden" : "";
      const rolled = idx >= rbPos ? "is-rolled-back" : "";
      const isSkOnly = f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only";
      const opCls = isSkOnly ? "op-sketch" : `op-${f.op || "join"}`;
      const kindTag = isSkOnly ? L("Boceto", "Sketch") : f.type === "sketch_feature" ? (f.mode_3d === "revolve" ? L("Revol.", "Rev.") : f.mode_3d === "shell" ? L("Shell", "Shell") : f.mode_3d === "loft" ? "Loft" : L("Extruir", "Extrude")) : "";
      tlPieces.push(`
        <div class="cad-tree-row f360-tl-tile ${sel} ${hid} ${rolled} ${opCls}" data-tree-sel="${f.id}" title="${f.name || f.type} (${isSkOnly ? L("Doble clic = Editar Boceto", "Double-click = Edit Sketch") : L("Clic = Modificar Operación", "Click = Edit Feature")})">
          <span class="cad-tree-num">${idx + 1}</span>
          <span class="cad-tree-ico">${getFeatureSvgIcon(f)}</span>
          <span class="cad-tree-name">${f.name || f.type}</span>
          ${kindTag ? `<span class="f360-tl-badge">${kindTag}</span>` : ""}
          <div class="cad-tree-acts">
            <button type="button" data-tree-roll="${idx + 1}" title="${L("Rollback aquí", "Roll here")}">📍</button>
            ${f.type === "sketch_feature" ? `<button type="button" data-tree-edit-sk="${f.id}" title="${L("Editar Boceto 2D", "Edit 2D Sketch")}">✏️</button>` : ""}
            <button type="button" data-tree-vis="${f.id}" title="Toggle">${cadIcon(f.visible === false ? "eye_off" : "eye_open", 13)}</button>
            <button type="button" data-tree-dup="${f.id}" title="Duplicate">${cadIcon("copy", 13)}</button>
            <button type="button" data-tree-del="${f.id}" title="Delete">${cadIcon("trash", 13)}</button>
          </div>
        </div>
      `);
      if (idx + 1 === rbPos) tlPieces.push(rbMarkerHtml);
    });
    treeEl.innerHTML = tlPieces.join("");

    treeEl.querySelectorAll("[data-tree-roll]").forEach((b) => b.addEventListener("click", () => {
      const pos = Number(b.dataset.treeRoll);
      st.rollbackIndex = pos >= st.features.length ? null : pos;
      st.selectedFace = null; st.selectedProfile = null; clearFaceHighlight();
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
    }));
    treeEl.querySelectorAll("[data-tree-sel]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        st.selectedId = row.dataset.treeSel; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
      });
      row.addEventListener("dblclick", (e) => {
        if (e.target.closest("button")) return;
        const f = st.features.find((x) => x.id === row.dataset.treeSel);
        if (!f) return;
        openEditDialogForFeature(f);
      });
    });
    treeEl.querySelectorAll("[data-tree-edit-sk]").forEach((b) => b.addEventListener("click", () => {
      const f = st.features.find((x) => x.id === b.dataset.treeEditSk);
      if (f) {
        const src = f.source_sketch_id ? st.features.find((x) => x.id === f.source_sketch_id) : f;
        openSketchEditorFor(src || f, false);
      }
    }));
    treeEl.querySelectorAll("[data-tree-vis]").forEach((b) => b.addEventListener("click", () => {
      const f = st.features.find((x) => x.id === b.dataset.treeVis);
      if (f) { pushUndo3D(); f.visible = f.visible === false ? true : false; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); }
    }));
    treeEl.querySelectorAll("[data-tree-dup]").forEach((b) => b.addEventListener("click", () => {
      const f = st.features.find((x) => x.id === b.dataset.treeDup);
      if (f) { const cp = deepClone(f); cp.id = uid(); cp.name = (f.name || f.type) + " (2)"; cp.x = (Number(cp.x) || 0) + 10; insertFeatureAtTimeline(cp); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); }
    }));
    treeEl.querySelectorAll("[data-tree-del]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D();
      st.features = st.features.filter((x) => x.id !== b.dataset.treeDel);
      if (st.selectedId === b.dataset.treeDel) st.selectedId = st.features[0]?.id || null;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));

    // 3) INSPECTOR / DIÁLOGO CONTEXTUAL DE OPERACIÓN (DERECHA)
    const cur = st.features.find((x) => x.id === st.selectedId);
    if (!cur) {
      inspEl.innerHTML = `<div class="empty-mini">${L("Selecciona una operación o crea un Boceto arriba.", "Select a feature or create a Sketch above.")}</div>`;
      return;
    }

    const numField = (key, label, val, step = 1, min = -200, max = 250) => `
      <label class="cad-num-field">
        <span>${label}</span>
        <input type="number" step="${step}" min="${min}" max="${max}" value="${val ?? 0}" data-cf="${key}" />
      </label>`;

    let dimsHtml = "";
    if (cur.type === "box") {
      dimsHtml = `<div class="cad-num-grid">${numField("w", L("Ancho W", "Width W"), cur.w, 1, 1, 250)}${numField("d", L("Fondo D", "Depth D"), cur.d, 1, 1, 250)}${numField("h", L("Alto H", "Height H"), cur.h, 1, 1, 240)}${numField("fillet", L("Redondeo R", "Fillet R"), cur.fillet || 0, 0.5, 0, 40)}</div>`;
    } else if (cur.type === "cylinder") {
      dimsHtml = `<div class="cad-num-grid">${numField("diam", L("Diámetro Ø", "Diameter Ø"), cur.diam, 0.5, 1, 240)}${numField("h", L("Alto H", "Height H"), cur.h, 1, 1, 240)}<label class="cad-num-field"><span>${L("Forma", "Shape")}</span><select data-cf="sides"><option value="0" ${!(Number(cur.sides) >= 3) ? "selected" : ""}>${L("Redondo", "Round")}</option><option value="6" ${Number(cur.sides) === 6 ? "selected" : ""}>Hexágono (6)</option><option value="8" ${Number(cur.sides) === 8 ? "selected" : ""}>Octágono (8)</option><option value="3" ${Number(cur.sides) === 3 ? "selected" : ""}>Triángulo (3)</option></select></label></div>`;
    } else if (cur.type === "tube") {
      dimsHtml = `<div class="cad-num-grid">${numField("outer_diam", L("Ø Ext.", "Outer Ø"), cur.outer_diam, 0.5, 2, 240)}${numField("inner_diam", L("Ø Int.", "Inner Ø"), cur.inner_diam, 0.5, 0.5, 230)}${numField("h", L("Alto H", "Height H"), cur.h, 1, 1, 240)}</div>`;
    } else if (cur.type === "cone") {
      dimsHtml = `<div class="cad-num-grid">${numField("bottom_diam", L("Ø Base", "Bot. Ø"), cur.bottom_diam, 0.5, 0.5, 240)}${numField("top_diam", L("Ø Punta", "Top Ø"), cur.top_diam, 0.5, 0.5, 240)}${numField("h", L("Alto H", "Height H"), cur.h, 1, 1, 240)}</div>`;
    } else if (cur.type === "sphere") {
      dimsHtml = `<div class="cad-num-grid">${numField("diam", L("Diámetro Ø", "Diameter Ø"), cur.diam, 1, 2, 200)}</div>`;
    } else if (cur.type === "wedge") {
      dimsHtml = `<div class="cad-num-grid">${numField("w", "W", cur.w, 1, 1, 240)}${numField("d", "D", cur.d, 1, 1, 240)}${numField("h", "H", cur.h, 1, 1, 240)}</div>`;
    } else if (cur.type === "screw_hole") {
      dimsHtml = `<div class="cad-num-grid"><label class="cad-num-field"><span>${L("Tornillo", "Bolt")}</span><select data-cf="metric">${["M2", "M2.5", "M3", "M4", "M5", "M6", "M8"].map((m) => `<option value="${m}" ${cur.metric === m ? "selected" : ""}>${m}</option>`).join("")}</select></label><label class="cad-num-field"><span>${L("Cabeza", "Head")}</span><select data-cf="head_type"><option value="through" ${cur.head_type === "through" ? "selected" : ""}>${L("Pasante", "Through")}</option><option value="countersink" ${cur.head_type === "countersink" ? "selected" : ""}>${L("Avellanado", "Countersink")}</option><option value="counterbore" ${cur.head_type === "counterbore" ? "selected" : ""}>${L("Caja Cil.", "Counterbore")}</option><option value="hex_nut" ${cur.head_type === "hex_nut" ? "selected" : ""}>${L("Tuerca Hex", "Hex Nut")}</option></select></label>${numField("h", L("Largo H", "Length H"), cur.h, 1, 2, 180)}</div>`;
    } else if (cur.type === "text") {
      dimsHtml = `<div class="st-field" style="margin-bottom:6px"><input type="text" class="st-input" maxlength="16" value="${cur.text || "PRO"}" data-cf-str="text" /></div><div class="cad-num-grid">${numField("w", "W", cur.w, 2, 10, 180)}${numField("d", "D", cur.d, 1, 6, 80)}${numField("h", "H", cur.h, 0.4, 0.8, 20)}</div>`;
    } else if (cur.type === "sketch_feature") {
      const m3d = String(cur.mode_3d || "extrude").toLowerCase();
      const entCount = (cur.entities || []).length;
      const solidProfs = (cur.entities || []).filter((e) => String(e.role || "add").toLowerCase() !== "hole").length;
      const plane = String(cur.plane || "XY").toUpperCase();
      const extType = String(cur.extent_type || "distance");
      const otherTargets = st.features.filter((x) => x.id !== cur.id && !(x.type === "sketch_feature" && String(x.mode_3d || "").toLowerCase() === "sketch_only"));

      const modeFields =
        m3d === "sketch_only"
          ? `<div class="sk-mode-hint">🟦 ${L(`Boceto plano (${solidProfs} perfil) · Selecciona un perfil azul en 3D o elige qué operación crear:`, `Flat sketch (${solidProfs} profile) · Click a blue profile in 3D or pick an operation:`)}</div>`
          : m3d === "revolve"
          ? `<div class="cad-num-grid">${numField("revolve_deg", L("Ángulo Rev°", "Angle°"), cur.revolve_deg ?? 360, 15, 15, 360)}${numField("offset_mm", "Offset 2D", cur.offset_mm || 0, 0.5, -10, 20)}</div>`
          : m3d === "shell"
          ? `<div class="cad-num-grid">${numField("h", L("Alto H", "Height H"), cur.h ?? 22, 1, 2, 220)}${numField("wall_mm", L("Pared", "Wall"), cur.wall_mm ?? 2.6, 0.2, 1, 15)}${numField("floor_mm", L("Piso", "Floor"), cur.floor_mm ?? 2.4, 0.2, 0.8, 25)}${numField("offset_mm", "Offset", cur.offset_mm || 0, 0.5, -10, 20)}</div>`
          : m3d === "loft"
          ? `<div class="cad-num-grid">${numField("h", L("Alto H", "Height H"), cur.h ?? 24, 1, 2, 220)}${numField("top_scale", L("Escala Tapa", "Top Scale"), cur.top_scale ?? 0.65, 0.05, 0.2, 2.2)}${numField("offset_mm", "Offset", cur.offset_mm || 0, 0.5, -10, 20)}</div>`
          : `
            <!-- Opciones Fusion 360 de EXTENSIÓN (Distancia / Hasta Objeto / Todo + Invertir + Simétrico) -->
            <div class="cad-num-grid">
              <label class="cad-num-field">
                <span>${L("Tipo Extensión", "Extent Type")}</span>
                <select data-cf="extent_type" id="cad-extent-sel">
                  <option value="distance" ${extType === "distance" ? "selected" : ""}>${L("Distancia", "Distance")}</option>
                  <option value="to_object" ${extType === "to_object" ? "selected" : ""}>${L("Hasta Objeto", "To Object")}</option>
                  <option value="all" ${extType === "all" ? "selected" : ""}>${L("Todo", "All")}</option>
                </select>
              </label>
              ${
                extType === "to_object"
                  ? `<label class="cad-num-field">
                       <span>${L("Objeto Destino", "Target Body")}</span>
                       <select data-cf="extent_target_id" id="cad-extent-target">
                         <option value="">${L("Elegir cuerpo...", "Pick body...")}</option>
                         ${otherTargets.map((o) => `<option value="${o.id}" ${cur.extent_target_id === o.id ? "selected" : ""}>${o.name || o.type}</option>`).join("")}
                       </select>
                     </label>`
                  : numField("h", L("Distancia H", "Distance H"), cur.h ?? 10, 1, 1, 220)
              }
            </div>
            <div class="cad-quick-row" style="grid-template-columns:1fr 1fr">
              <button type="button" id="btn-ext-flip">⇄ ${L("Invertir Dirección", "Flip Direction")}</button>
              <button type="button" id="btn-ext-sym" class="${cur.symmetric ? "active" : ""}">⇳ ${L("Simétrico", "Symmetric")}</button>
            </div>
            <div class="cad-num-grid">
              ${numField("taper_deg", L("Taper°", "Taper°"), cur.taper_deg || 0, 1, -35, 35)}
              ${numField("chamfer_mm", L("Chaflán 45°", "Chamfer"), cur.chamfer_mm || 0, 0.2, 0, 12)}
              ${numField("offset_mm", "Offset 2D", cur.offset_mm || 0, 0.5, -10, 20)}
            </div>`;

      dimsHtml = `
        <div class="cad-sketch-converter">
          <div class="cad-sk-conv-head">
            <div>
              <strong>${m3d === "sketch_only" ? L("Boceto 2D (Sin extruir)", "2D Sketch (Un-extruded)") : L("Operación 3D (Fusion)", "3D Operation (Fusion)")}</strong>
              <small>${entCount} ${L("trazos", "entities")} · ${L("Plano", "Plane")} ${plane}</small>
            </div>
            <button type="button" id="btn-cad-edit-sketch" class="btn-confirm-go cad-edit-sk-btn">
              ✏️ ${L("Editar Boceto", "Edit Sketch")}
            </button>
          </div>
          <div class="cad-mode3d-pills">
            <button type="button" class="${m3d === "extrude" ? "active" : ""}" data-set-mode3d="extrude">${cadIcon("extrude", 14)} ${L("Extruir", "Extrude")}</button>
            <button type="button" class="${m3d === "revolve" ? "active" : ""}" data-set-mode3d="revolve">${cadIcon("revolve", 14)} ${L("Revolución", "Revolve")}</button>
            <button type="button" class="${m3d === "shell" ? "active" : ""}" data-set-mode3d="shell">${cadIcon("shell", 14)} ${L("Carcasa", "Shell")}</button>
            <button type="button" class="${m3d === "loft" ? "active" : ""}" data-set-mode3d="loft">${cadIcon("loft", 14)} Loft</button>
          </div>
          ${modeFields}
          ${
            m3d !== "revolve"
              ? `<div class="cad-num-grid" style="margin-top:4px"><label class="cad-num-field"><span>${L("Plano", "Plane")}</span><select data-cf="plane"><option value="XY" ${plane === "XY" ? "selected" : ""}>XY (${L("Planta", "Top")})</option><option value="XZ" ${plane === "XZ" ? "selected" : ""}>XZ (${L("Frente", "Front")})</option><option value="YZ" ${plane === "YZ" ? "selected" : ""}>YZ (${L("Perfil", "Right")})</option></select></label></div>`
              : ""
          }
        </div>`;
    }

    const spools = getSpoolColors() || ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    inspEl.innerHTML = `
      <div class="cad-insp-head">
        <input type="text" class="cad-insp-name" value="${cur.name || cur.type}" data-cf-str="name" />
        <div class="cad-op-pills">
          <button type="button" class="${(cur.op || "join") === "join" ? "active op-join" : ""}" data-set-op="join">➕ ${L("Unir", "Join")}</button>
          <button type="button" class="${cur.op === "cut" ? "active op-cut" : ""}" data-set-op="cut">➖ ${L("Cortar", "Cut")}</button>
          <button type="button" class="${cur.op === "intersect" ? "active op-intersect" : ""}" data-set-op="intersect">✖️ ${L("Inter.", "Int.")}</button>
        </div>
      </div>

      ${dimsHtml}

      <div class="cad-sec-lbl">${L("📍 Posición (mm)", "📍 Position (mm)")}</div>
      <div class="cad-num-grid">${numField("x", "X", cur.x, 1)}${numField("y", "Y", cur.y, 1)}${numField("z", "Z", cur.z, 1)}</div>
      <div class="cad-quick-row">
        <button type="button" id="btn-cad-center">🎯 ${L("Centrar", "Center")}</button>
        <button type="button" id="btn-cad-ground">⬇️ Z=0</button>
        <button type="button" id="btn-cad-mirror-x">🪞 X</button>
        <button type="button" id="btn-cad-mirror-y">🪞 Y</button>
      </div>

      <div class="cad-sec-lbl">${L("🔄 Rotación (°)", "🔄 Rotation (°)")}</div>
      <div class="cad-num-grid">${numField("rx", "RX°", cur.rx || 0, 15, -360, 360)}${numField("ry", "RY°", cur.ry || 0, 15, -360, 360)}${numField("rz", "RZ°", cur.rz || 0, 15, -360, 360)}</div>
      <div class="cad-quick-row">
        <button type="button" data-rot-step="rx">+90° X</button>
        <button type="button" data-rot-step="ry">+90° Y</button>
        <button type="button" data-rot-step="rz">+90° Z</button>
        <button type="button" id="btn-cad-rot-zero">0°</button>
      </div>

      <div class="cad-sec-lbl">${L("🔁 Patrones Fusion", "🔁 Fusion Patterns")}</div>
      <div class="cad-pattern-row">
        <input id="cad-pat-n" type="number" min="2" max="12" value="4" />
        <button type="button" id="btn-cad-pat-circ">🔁 ${L("Circular", "Circular")}</button>
        <input id="cad-pat-step" type="number" min="4" max="120" value="20" />
        <button type="button" id="btn-cad-pat-rect">▦ Grid 2×2</button>
      </div>

      ${
        (cur.op || "join") === "join"
          ? `<div class="cad-spool-bar">
              <span>🎨 U1:</span>
              ${[1, 2, 3, 4].map((sp) => `<button type="button" class="mc-mini-spool ${(cur.spool || 1) === sp ? "active" : ""}" style="--sp:${spools[sp - 1]}" data-set-spool="${sp}">${sp}</button>`).join("")}
              <label class="cad-smooth-lbl"><span>${L("Fillet:", "Blend:")}</span><input type="number" step="0.5" min="0" max="5" value="${cur.smooth || 0}" data-cf="smooth" style="width:48px" /></label>
            </div>`
          : ""
      }
    `;

    // Bind Inspector controls
    const STR_SELECTS = new Set(["metric", "head_type", "plane", "mode_3d", "extent_type", "extent_target_id"]);
    inspEl.querySelectorAll("[data-cf]").forEach((inp) => {
      const handler = (ev) => {
        const k = inp.dataset.cf;
        if (ev.type === "change") pushUndo3D();
        cur[k] = inp.tagName === "SELECT" && STR_SELECTS.has(k) ? inp.value : Number(inp.value);
        if (k === "extent_type" || k === "extent_target_id") {
          applyExtrudeExtent(cur);
          renderFeatureTreeAndInspector();
        }
        st.viewMode = "design";
        updateModeButtons();
        rebuildLive3DPrimitives();
      };
      inp.addEventListener("input", handler);
      inp.addEventListener("change", handler);
    });

    inspEl.querySelector("#btn-ext-flip")?.addEventListener("click", () => {
      pushUndo3D();
      const h = Number(cur.h) || 10;
      const pl = String(cur.plane || "XY").toUpperCase();
      cur.op = cur.op === "cut" ? "join" : "cut";
      if (pl === "XY") cur.z = r1((Number(cur.z) || 0) + (cur.op === "cut" ? -h : h));
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-ext-sym")?.addEventListener("click", () => {
      pushUndo3D();
      cur.symmetric = !cur.symmetric;
      const h = Number(cur.h) || 10;
      if (cur.symmetric) { cur.h = r1(h * 2); cur.z = r1((Number(cur.z) || 0) - h); }
      else { cur.h = Math.max(2, r1(h * 0.5)); cur.z = r1((Number(cur.z) || 0) + cur.h); }
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });

    inspEl.querySelector("#btn-cad-edit-sketch")?.addEventListener("click", () => {
      const src = cur.source_sketch_id ? st.features.find((x) => x.id === cur.source_sketch_id) : cur;
      openSketchEditorFor(src || cur, false);
    });
    inspEl.querySelectorAll("[data-set-mode3d]").forEach((b) => b.addEventListener("click", () => {
      const nextMode = b.dataset.setMode3d;
      if (String(cur.mode_3d || "").toLowerCase() === "sketch_only") {
        const pIdx = st.selectedProfile && st.selectedProfile.featureId === cur.id ? st.selectedProfile.profileIdx : -1;
        createOperationFromSketchProfile(cur, nextMode, "join", pIdx);
        return;
      }
      pushUndo3D();
      cur.mode_3d = nextMode; st.viewMode = "design";
      updateModeButtons(); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelectorAll("[data-cf-str]").forEach((inp) => inp.addEventListener("input", () => {
      cur[inp.dataset.cfStr] = inp.value;
      const rowName = treeEl.querySelector(`[data-tree-sel="${cur.id}"] .cad-tree-name`);
      if (rowName && inp.dataset.cfStr === "name") rowName.textContent = inp.value || cur.type;
    }));
    inspEl.querySelectorAll("[data-set-op]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D(); cur.op = b.dataset.setOp; st.viewMode = "design";
      updateModeButtons(); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelectorAll("[data-set-spool]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D(); cur.spool = Number(b.dataset.setSpool); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelector("#btn-cad-center").addEventListener("click", () => { pushUndo3D(); cur.x = 0; cur.y = 0; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); });
    inspEl.querySelector("#btn-cad-ground").addEventListener("click", () => { pushUndo3D(); cur.z = 0; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); });
    inspEl.querySelector("#btn-cad-mirror-x").addEventListener("click", () => {
      const cp = deepClone(cur); cp.id = uid(); cp.name = (cur.name || cur.type) + " (MirX)"; cp.x = -(Number(cur.x) || 0);
      insertFeatureAtTimeline(cp); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-cad-mirror-y").addEventListener("click", () => {
      const cp = deepClone(cur); cp.id = uid(); cp.name = (cur.name || cur.type) + " (MirY)"; cp.y = -(Number(cur.y) || 0);
      insertFeatureAtTimeline(cp); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelectorAll("[data-rot-step]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D(); cur[b.dataset.rotStep] = ((Number(cur[b.dataset.rotStep]) || 0) + 90) % 360; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelector("#btn-cad-rot-zero").addEventListener("click", () => { pushUndo3D(); cur.rx = 0; cur.ry = 0; cur.rz = 0; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); });
    inspEl.querySelector("#btn-cad-pat-circ").addEventListener("click", () => {
      pushUndo3D();
      const n = Math.max(2, Math.min(12, Number(inspEl.querySelector("#cad-pat-n")?.value) || 4));
      const x0 = Number(cur.x) || 0, y0 = Number(cur.y) || 0;
      for (let k = 1; k < n; k++) {
        const deg = (360 / n) * k, rad = (deg * Math.PI) / 180, cp = deepClone(cur);
        cp.id = uid(); cp.name = `${cur.name || cur.type} (${k + 1}/${n})`;
        cp.x = r1(x0 * Math.cos(rad) - y0 * Math.sin(rad));
        cp.y = r1(x0 * Math.sin(rad) + y0 * Math.cos(rad));
        cp.rz = r1(((Number(cur.rz) || 0) + deg) % 360);
        st.features.push(cp);
      }
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
      showToast(L(`🔁 Matriz Circular ×${n} creada`, `🔁 ${n}× Circular Pattern created`), 2200);
    });
    inspEl.querySelector("#btn-cad-pat-rect").addEventListener("click", () => {
      pushUndo3D();
      const step = Math.max(4, Math.min(120, Number(inspEl.querySelector("#cad-pat-step")?.value) || 20));
      [[step, 0], [0, step], [step, step]].forEach(([dx, dy], idx) => {
        const cp = deepClone(cur); cp.id = uid(); cp.name = `${cur.name || cur.type} [G${idx + 2}]`;
        cp.x = r1((Number(cur.x) || 0) + dx); cp.y = r1((Number(cur.y) || 0) + dy); st.features.push(cp);
      });
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
      showToast(L(`▦ Matriz 2×2 (${step} mm) creada`, `▦ 2×2 Grid (${step} mm) created`), 2200);
    });
  }

  // =========================================================================
  // CÁLCULO CSG REAL Y EXPORTACIÓN A MIASLICER
  // =========================================================================
  async function computeCsgPreview() {
    const btn = hostEl && hostEl.querySelector("#btn-cad-preview-csg");
    if (btn) btn.disabled = true;
    showToast(L("⚙️ Calculando sólido booleano exacto...", "⚙️ Computing exact CSG solid..."), 2200);
    try {
      const res = await apiJson("/api/cad/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: st.projectName, features: getActiveTimelineFeatures(), quality: st.quality === "fine" ? "normal" : "draft", spool_colors: getSpoolColors() }),
      });
      const resp = await fetch(res.preview_url, { cache: "no-store" });
      const geom = parseBinaryStlBuffer(await resp.arrayBuffer());
      if (csgMesh) { scene.remove(csgMesh); csgMesh.geometry.dispose(); csgMesh.material.dispose(); }
      csgMesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x5c7cfa, roughness: 0.34, metalness: 0.08 }));
      scene.add(csgMesh);
      st.csgStats = res; st.viewMode = "csg";
      updateModeButtons(); rebuildLive3DPrimitives();
      showToast(L("✅ ¡Sólido CSG calculado con medidas exactas!", "✅ Exact CSG solid computed!"), 2600);
    } catch (err) { showToast("⚠️ " + err.message, 4500); }
    finally { if (btn) btn.disabled = false; }
  }

  async function exportToMiaSlicer() {
    setBusy(true, L("📐 Construyendo pieza CAD 3D...", "📐 Building exact 3D CAD solid..."), L("Aplicando booleanos, cortes y medidas exactas en mm...", "Computing exact mm solid..."));
    try {
      const summary = await apiJson("/api/cad/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: st.projectName, features: getActiveTimelineFeatures(), quality: st.quality, printer_id: getPrinterId(), spool_colors: getSpoolColors(), lang: getLang() }),
      });
      disposeViewport();
      await onSendToMiaSlicer(summary);
      showToast(L(`📐 ¡Pieza CAD "${st.projectName}" lista para imprimir!`, `📐 CAD part "${st.projectName}" ready to print!`), 4000);
    } catch (err) { showToast("⚠️ " + err.message, 5000); }
    finally { setBusy(false); }
  }

  return {
    mount,
    unmount: () => {
      sketchEditor.unmount();
      disposeViewport();
    },
  };
}

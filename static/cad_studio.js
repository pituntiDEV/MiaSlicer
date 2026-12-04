/**
 * MiaCAD 3D — Diseñador CAD Paramétrico a Medida (estilo Fusion 360 / Tinkercad Pro)
 * Integrado dentro de la pestaña "📐 Diseño CAD 3D" de MiaSlicer Avanzado.
 *
 * - Visor 3D interactivo en vivo (Three.js + OrbitControls + rejilla en mm + ejes XYZ + vistas Iso/Top/Front/Right)
 * - Vista instantánea 60fps de sólidos (Join) y cortes translúcidos en rojo (Cut) + cálculo real CSG
 * - Árbol paramétrico de operaciones (Timeline) con Duplicar, Espejo X/Y, Reordenar, Ocultar y Eliminar
 * - Editor de Boceto 2D interactivo en milímetros (click en rejilla para extruir perfiles a medida)
 * - Plantillas de ingeniería (Escuadra M4, Caja Electrónica, Gancho, Buje/Abrazadera, Calibrador M3-M6)
 * - Guardado y carga de proyectos paramétricos editables (.json)
 */

import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { createFusionSketchEditor } from "./cad_sketch_editor.js?v=16";

const PRIMITIVE_BTNS = [
  { type: "sketch_feature", ico: "✏️", en: "+New Sketch", es: "+Crear Boceto", cta: true },
  { type: "box", ico: "🧊", en: "+Box", es: "+Caja" },
  { type: "cylinder", ico: "🛢️", en: "+Cylinder", es: "+Cilindro" },
  { type: "tube", ico: "⭕", en: "+Tube", es: "+Tubo" },
  { type: "cone", ico: "🔺", en: "+Cone", es: "+Cono" },
  { type: "sphere", ico: "⚪", en: "+Sphere", es: "+Esfera" },
  { type: "wedge", ico: "📐", en: "+Wedge", es: "+Cuña" },
  { type: "screw_hole", ico: "🔩", en: "+Screw M2-M8", es: "+Barreno" },
  { type: "text", ico: "🔤", en: "+Text 3D", es: "+Texto" },
];

const METRIC_BORES = {
  M2: 4.2, M2_5: 5.0, "M2.5": 5.0, M3: 6.0, M4: 7.6, M5: 9.2, M6: 10.8, M8: 13.8,
};

function uid() {
  return "f_" + Math.random().toString(36).slice(2, 8);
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
      // Convertir CAD Z-up (x, y, z) -> Three.js Y-up (x, z, -y)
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
// UTILIDADES 2D -> 3D PARA BOCETOS FUSION 360 EN THREE.JS (60 FPS)
// =========================================================================
function sketchEntitiesBounds2D(entities, offsetMm = 0) {
  let adds = (entities || []).filter((e) => String(e.role || "add").toLowerCase() !== "hole");
  if (!adds.length) adds = entities || [];
  if (!adds.length) return { umin: -20, umax: 20, vmin: -15, vmax: 15 };
  let umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9;
  for (const e of adds) {
    const k = String(e.kind || "rect").toLowerCase();
    const cx = Number(e.cx) || 0;
    const cy = Number(e.cy) || 0;
    if (k === "rect") {
      const hw = (Number(e.w) || 30) * 0.5;
      const hh = (Number(e.h) || 20) * 0.5;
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
  const cx = Number(ent.cx) || 0;
  const cy = Number(ent.cy) || 0;
  const ang = ((Number(ent.angle) || 0) * Math.PI) / 180;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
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
      const corners = [
        [hw - r, -hh + r, -Math.PI / 2, 0],
        [hw - r, hh - r, 0, Math.PI / 2],
        [-hw + r, hh - r, Math.PI / 2, Math.PI],
        [-hw + r, -hh + r, Math.PI, Math.PI * 1.5],
      ];
      for (const [ccx, ccy, a0, a1] of corners) {
        for (let i = 0; i <= segs; i++) {
          const a = a0 + ((a1 - a0) * i) / segs;
          pts.push(rot(ccx + r * Math.cos(a), ccy + r * Math.sin(a)));
        }
      }
    }
  } else if (k === "circle") {
    const rad = Math.max(0.5, (Number(ent.diam) || 16) * 0.5 + offsetMm);
    const segs = 28;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(rot(rad * Math.cos(a), rad * Math.sin(a)));
    }
  } else if (k === "slot") {
    const hl = Math.max(0, (Number(ent.len) || 20) * 0.5);
    const rad = Math.max(0.5, (Number(ent.w) || 8) * 0.5 + offsetMm);
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / segs;
      pts.push(rot(hl + rad * Math.cos(a), rad * Math.sin(a)));
    }
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / segs;
      pts.push(rot(-hl + rad * Math.cos(a), rad * Math.sin(a)));
    }
  } else if (k === "polygon") {
    const sides = Math.max(3, Math.min(12, Number(ent.sides) || 6));
    const apothem = Math.max(0.5, (Number(ent.diam) || 20) * 0.5 + offsetMm);
    const rad = apothem / Math.cos(Math.PI / sides);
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
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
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
    const x = p[0] - uc;
    const y = p[1] - vc;
    if (idx === 0) target.moveTo(x, y);
    else target.lineTo(x, y);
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
    selectedId: null,
    selectedFace: null,    // { featureId, label, plane, normalCad, centerCad, clickCad, spanCad, boundsCad }
    selectedProfile: null, // { featureId, profileIdx }
    rollbackIndex: null,   // null = final de línea de tiempo; 0..N = paso activo
    viewMode: "design",    // "design" (60fps live primitives) | "csg" (exact boolean mesh)
    csgStats: null,
    initialized: false,
    editingSketchId: null,
    editingSketchIsNew: false,
  };

  let playTimer = null;

  function stopTimelinePlay() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
  }

  function getRollbackPos() {
    if (st.rollbackIndex === null || st.rollbackIndex === undefined) return st.features.length;
    return Math.max(0, Math.min(st.features.length, st.rollbackIndex));
  }

  function getActiveTimelineFeatures() {
    return st.features.slice(0, getRollbackPos());
  }

  function insertFeatureAtTimeline(feat) {
    const pos = getRollbackPos();
    st.features.splice(pos, 0, feat);
    if (st.rollbackIndex !== null) st.rollbackIndex = pos + 1;
    st.selectedId = feat.id;
    st.selectedFace = null;
    st.selectedProfile = null;
    st.viewMode = "design";
    st.csgStats = null;
  }

  function extractProfileEntitiesFromSketch(sketchFeat, profileIdx = -1) {
    const ents = sketchFeat.entities || [];
    const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
    const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
    if (!adds.length) return { entities: [], dU: 0, dV: 0 };
    if (profileIdx < 0 || profileIdx >= adds.length) {
      return { entities: deepClone(ents), dU: 0, dV: 0 };
    }
    const chosen = adds[profileIdx];
    const chosenPts = sample2DEntityPoints(chosen, 0);
    const xs = chosenPts.map((p) => p[0]);
    const ys = chosenPts.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs);
    const by0 = Math.min(...ys), by1 = Math.max(...ys);

    const out = [deepClone(chosen)];
    for (const hEnt of holes) {
      const hPts = sample2DEntityPoints(hEnt, 0);
      if (hPts.length < 3) continue;
      const hcx = hPts.reduce((s, p) => s + p[0], 0) / hPts.length;
      const hcy = hPts.reduce((s, p) => s + p[1], 0) / hPts.length;
      if (hcx >= bx0 && hcx <= bx1 && hcy >= by0 && hcy <= by1) {
        out.push(deepClone(hEnt));
      }
    }
    const skB = sketchEntitiesBounds2D(ents, 0);
    const prB = sketchEntitiesBounds2D(out, 0);
    const dU = 0.5 * (prB.umin + prB.umax) - 0.5 * (skB.umin + skB.umax);
    const dV = 0.5 * (prB.vmin + prB.vmax) - 0.5 * (skB.vmin + skB.vmax);
    return { entities: out, dU, dV };
  }

  // Editor de Bocetos 2D estilo Fusion 360:
  // Al terminar un boceto NUEVO NO extruye automáticamente — queda plano sobre su plano 3D
  // para que el usuario seleccione el perfil azul y elija Extruir / Revolución / Carcasa / Loft / Cortar!
  const sketchEditor = createFusionSketchEditor({
    getLang,
    onFinish: (updatedEntities, updatedPlane, savedSketchGraph) => {
      const f = st.features.find((x) => x.id === st.editingSketchId);
      const wasNew = st.editingSketchIsNew;
      if (f) {
        f.entities = updatedEntities.length
          ? updatedEntities
          : [{ id: uid(), kind: "rect", role: "add", cx: 0, cy: 0, w: 40, h: 28, fillet: 4, angle: 0 }];
        if (savedSketchGraph) f.sketch_graph = savedSketchGraph;
        f.plane = updatedPlane || f.plane || "XY";
        if (wasNew) {
          // Modo Fusion 360: terminar boceto NO extruye — deja los perfiles azules seleccionables!
          f.mode_3d = "sketch_only";
          f.name = f.name.replace(/\s*→.*$/, "");
          st.selectedProfile = { featureId: f.id, profileIdx: 0 };
        }
        // Sincronizar operaciones 3D derivadas de este boceto (paramétrico asociativo!)
        for (const child of st.features) {
          if (child.source_sketch_id === f.id) {
            const pIdx = Number.isInteger(child.profile_idx) ? child.profile_idx : -1;
            const res = extractProfileEntitiesFromSketch(f, pIdx);
            if (res.entities.length) {
              child.entities = res.entities;
              child.plane = f.plane;
            }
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
          ? L("✅ Boceto terminado (sin extruir) · Haz clic en un perfil azul y elige Extruir, Revolución, Carcasa o Loft", "✅ Sketch finished · Click a blue profile and choose Extrude, Revolve, Shell, or Loft")
          : L("✅ Boceto 2D actualizado", "✅ 2D Sketch updated"),
        3600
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
    stopTimelinePlay();
    st.editingSketchId = feat.id;
    st.editingSketchIsNew = isNew;
    st.selectedFace = null;
    st.selectedProfile = null;
    disposeViewport();
    sketchEditor.open(hostEl, feat);
  }

  // Three.js mini-viewport dedicado a MiaCAD
  let hostEl = null;
  let scene = null;
  let camera = null;
  let renderer = null;
  let controls = null;
  let animId = null;
  let resizeObs = null;
  let designGroup = null;
  let csgMesh = null;
  let faceHighlightMesh = null;
  let faceHighlightEdges = null;
  const pickMeshes = [];

  function clearFaceHighlight() {
    if (faceHighlightMesh && scene) {
      scene.remove(faceHighlightMesh);
      faceHighlightMesh.geometry.dispose();
      faceHighlightMesh.material.dispose();
      faceHighlightMesh = null;
    }
    if (faceHighlightEdges && scene) {
      scene.remove(faceHighlightEdges);
      faceHighlightEdges.geometry.dispose();
      faceHighlightEdges.material.dispose();
      faceHighlightEdges = null;
    }
  }

  function disposeViewport() {
    stopTimelinePlay();
    clearFaceHighlight();
    if (animId) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    if (resizeObs) {
      resizeObs.disconnect();
      resizeObs = null;
    }
    if (renderer) {
      renderer.dispose();
      renderer = null;
    }
    controls = null;
    scene = null;
    camera = null;
    designGroup = null;
    csgMesh = null;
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
      id: uid(),
      type,
      op: type === "screw_hole" ? "cut" : "join",
      x: 0,
      y: 0,
      z: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      spool: 1,
      smooth: 0,
      visible: true,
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
        ...base,
        name: L(`Boceto ${count}`, `Sketch ${count}`),
        plane: "XY",
        mode_3d: "sketch_only",
        h: 10,
        taper_deg: 0,
        chamfer_mm: 0,
        offset_mm: 0,
        revolve_deg: 360,
        wall_mm: 2.6,
        floor_mm: 2.4,
        top_scale: 0.65,
        entities: [],
      };
    }
    if (type === "sketch") {
      return {
        ...base,
        name: L(`Boceto 2D ${count}`, `2D Sketch ${count}`),
        h: 10,
        points: [[0, 0], [36, 0], [36, 12], [12, 12], [12, 32], [0, 32]],
      };
    }
    return base;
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

  // =========================================================================
  // CONSTRUCCIÓN DE VISTA PREVIA 3D EN VIVO (60 FPS EN THREE.JS)
  // =========================================================================
  function createThreeGeometryForFeature(f) {
    const h = Math.max(0.5, featureHeight(f));
    if (f.type === "box") {
      const w = Math.max(1, Number(f.w) || 30);
      const d = Math.max(1, Number(f.d) || 30);
      const r = Math.max(0, Math.min(Number(f.fillet) || 0, w * 0.45, d * 0.45));
      if (r > 0.2) {
        const hw = w * 0.5;
        const hd = d * 0.5;
        const sh = new THREE.Shape();
        sh.moveTo(-hw + r, -hd);
        sh.lineTo(hw - r, -hd);
        sh.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
        sh.lineTo(hw, hd - r);
        sh.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
        sh.lineTo(-hw + r, hd);
        sh.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
        sh.lineTo(-hw, -hd + r);
        sh.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
        const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 10 });
        // Extrude va en +Z -> centrar en Z y rotar a Y-up
        g.translate(0, 0, -h * 0.5);
        g.rotateX(-Math.PI / 2);
        return g;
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
      const sh = new THREE.Shape();
      sh.absarc(0, 0, ro, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, ri, 0, Math.PI * 2, true);
      sh.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 28 });
      g.translate(0, 0, -h * 0.5);
      g.rotateX(-Math.PI / 2);
      return g;
    }
    if (f.type === "cone") {
      const rb = Math.max(0.1, (Number(f.bottom_diam) || 24) * 0.5);
      const rt = Math.max(0.1, (Number(f.top_diam) || 10) * 0.5);
      return new THREE.CylinderGeometry(rt, rb, h, 32);
    }
    if (f.type === "sphere") {
      return new THREE.SphereGeometry(Math.max(1, (Number(f.diam) || 20) * 0.5), 24, 18);
    }
    if (f.type === "wedge") {
      const w = Math.max(1, Number(f.w) || 10);
      const d = Math.max(1, Number(f.d) || 24);
      // Triángulo en plano (Y_cad, Z_cad): (-d/2, -h/2) -> (+d/2, -h/2) -> (-d/2, +h/2)
      const sh = new THREE.Shape();
      sh.moveTo(-d * 0.5, -h * 0.5);
      sh.lineTo(d * 0.5, -h * 0.5);
      sh.lineTo(-d * 0.5, h * 0.5);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
      g.translate(0, 0, -w * 0.5);
      // Mapear (x_2d=Y_cad, y_2d=Z_cad, z_ext=X_cad) -> Three.js (x=X_cad, y=Z_cad, z=-Y_cad)
      g.rotateY(Math.PI / 2);
      return g;
    }
    if (f.type === "screw_hole") {
      const dHead = METRIC_BORES[f.metric] || 7.6;
      const r = (f.head_type === "through" ? dHead * 0.58 : dHead) * 0.5;
      return new THREE.CylinderGeometry(r, r * 0.65, h, 20);
    }
    if (f.type === "text") {
      return new THREE.BoxGeometry(Math.max(8, Number(f.w) || 36), h, Math.max(5, Number(f.d) || 12));
    }
    if (f.type === "sketch_feature") {
      const ents = f.entities || [];
      const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
      const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
      if (!adds.length) return new THREE.BoxGeometry(20, 10, 20);

      const mode = String(f.mode_3d || "extrude").toLowerCase();
      const plane = String(f.plane || "XY").toUpperCase();
      const offsetMm = Number(f.offset_mm) || 0;
      const b = sketchEntitiesBounds2D(ents, offsetMm);
      const uc = 0.5 * (b.umin + b.umax);
      const vc = 0.5 * (b.vmin + b.vmax);

      // --- REVOLVE (LatheGeometry alrededor del eje vertical Y_three = Z_cad) ---
      if (mode === "revolve") {
        const revDeg = Math.max(15, Math.min(360, Number(f.revolve_deg) || 360));
        const revRad = (revDeg * Math.PI) / 180;
        const geoms = [];
        for (const aEnt of adds) {
          const pts = sample2DEntityPoints(aEnt, offsetMm);
          if (pts.length < 3) continue;
          const v2 = pts.map((p) => new THREE.Vector2(Math.max(0.05, p[0]), p[1] - vc));
          v2.push(v2[0].clone());
          const g = new THREE.LatheGeometry(v2, revDeg < 359 ? 28 : 36, 0, revRad);
          g.rotateY(-Math.PI / 2);
          geoms.push(g);
        }
        return mergeSimpleGeometries(geoms);
      }

      // --- EXTRUDE / SHELL / LOFT sobre plano XY, XZ o YZ ---
      const extH = Math.max(0.8, Number(f.h) || 12);
      const chamfer = mode === "extrude" ? Math.max(0, Math.min(extH * 0.35, Number(f.chamfer_mm) || 0)) : 0;
      const taperDeg = mode === "extrude" ? Math.max(-35, Math.min(35, Number(f.taper_deg) || 0)) : 0;
      const topScale = mode === "loft" ? Math.max(0.2, Math.min(2.2, Number(f.top_scale) || 0.65)) : 1.0;

      const geoms = [];
      for (const aEnt of adds) {
        const aPts = sample2DEntityPoints(aEnt, offsetMm);
        const shape = buildPathFromPts(aPts, uc, vc, false, true);
        if (!shape) continue;

        // Adjuntar huecos cuyo centro caiga dentro del bounding box de este perfil
        const xs = aPts.map((p) => p[0]);
        const ys = aPts.map((p) => p[1]);
        const bx0 = Math.min(...xs), bx1 = Math.max(...xs);
        const by0 = Math.min(...ys), by1 = Math.max(...ys);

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

        const orientToPlane = (g) => {
          if (plane === "XY") g.rotateX(-Math.PI / 2);
          else if (plane === "YZ") g.rotateY(Math.PI / 2);
          return g;
        };

        if (mode === "shell") {
          const wall = Math.max(1.0, Math.min(15.0, Number(f.wall_mm) || 2.6));
          const floorT = Math.max(0.8, Math.min(extH - 0.8, Number(f.floor_mm) || 2.4));
          const wallH = Math.max(0.5, extH - floorT);

          // Piso sólido
          const gFloor = new THREE.ExtrudeGeometry(shape, { depth: floorT, bevelEnabled: false, curveSegments: 14 });
          gFloor.translate(0, 0, -extH * 0.5);
          geoms.push(orientToPlane(gFloor));

          // Pared hueca (si el perfil permite inset limpio)
          const wallShape = buildPathFromPts(aPts, uc, vc, false, true);
          const canInset = (aEnt.kind === "rect" && (Number(aEnt.w) || 20) > wall * 2.5 && (Number(aEnt.h) || 20) > wall * 2.5)
            || ((aEnt.kind === "circle" || aEnt.kind === "polygon") && (Number(aEnt.diam) || 16) > wall * 2.5);
          if (wallShape && canInset && shape.holes.length === 0) {
            const innerPts = sample2DEntityPoints(aEnt, offsetMm - wall);
            const inHole = buildPathFromPts(innerPts, uc, vc, true, false);
            if (inHole) wallShape.holes.push(inHole);
          } else if (wallShape) {
            for (const hp of shape.holes) wallShape.holes.push(hp);
          }
          const gWall = new THREE.ExtrudeGeometry(wallShape || shape, { depth: wallH, bevelEnabled: false, curveSegments: 14 });
          gWall.translate(0, 0, -extH * 0.5 + floorT);
          geoms.push(orientToPlane(gWall));
        } else {
          const useBev = chamfer > 0.15 && Math.abs(taperDeg) < 0.5 && mode === "extrude";
          const depthUse = useBev ? Math.max(0.4, extH - chamfer * 2) : extH;
          const g = new THREE.ExtrudeGeometry(shape, {
            depth: depthUse,
            bevelEnabled: useBev,
            bevelThickness: chamfer,
            bevelSize: chamfer,
            bevelSegments: 1,
            curveSegments: 14,
          });
          g.translate(0, 0, -depthUse * 0.5);

          // Aplicar Taper o Loft progresivo sobre los vértices de ExtrudeGeometry
          if (mode === "loft" && Math.abs(topScale - 1.0) > 0.01) {
            const pos = g.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const z = pos.getZ(i);
              const frac = Math.max(0, Math.min(1, (z + extH * 0.5) / extH));
              const sc = 1.0 + (topScale - 1.0) * frac;
              pos.setXY(i, pos.getX(i) * sc, pos.getY(i) * sc);
            }
            pos.needsUpdate = true;
            g.computeVertexNormals();
          } else if (mode === "extrude" && Math.abs(taperDeg) > 0.5) {
            const pos = g.attributes.position;
            const tanT = Math.tan((taperDeg * Math.PI) / 180);
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i);
              const y = pos.getY(i);
              const z = pos.getZ(i);
              const frac = Math.max(0, Math.min(1, (z + extH * 0.5) / extH));
              const dist = Math.hypot(x, y);
              if (dist > 0.2) {
                const shift = frac * extH * tanT;
                const sc = Math.max(0.15, (dist + shift) / dist);
                pos.setXY(i, x * sc, y * sc);
              }
            }
            pos.needsUpdate = true;
            g.computeVertexNormals();
          }

          geoms.push(orientToPlane(g));
        }
      }
      return mergeSimpleGeometries(geoms);
    }
    if (f.type === "sketch") {
      const pts = Array.isArray(f.points) && f.points.length >= 3 ? f.points : [[0, 0], [30, 0], [30, 20], [0, 20]];
      const xs = pts.map((p) => Number(p[0]) || 0);
      const ys = pts.map((p) => Number(p[1]) || 0);
      const cx = 0.5 * (Math.min(...xs) + Math.max(...xs));
      const cy = 0.5 * (Math.min(...ys) + Math.max(...ys));
      const sh = new THREE.Shape();
      pts.forEach((p, idx) => {
        const px = (Number(p[0]) || 0) - cx;
        const py = (Number(p[1]) || 0) - cy;
        if (idx === 0) sh.moveTo(px, py);
        else sh.lineTo(px, py);
      });
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
      g.translate(0, 0, -h * 0.5);
      g.rotateX(-Math.PI / 2);
      return g;
    }
    return new THREE.BoxGeometry(20, 10, 20);
  }

  // =========================================================================
  // ACCIONES FUSION 360 SOBRE PERFILES DE BOCETO Y CARAS 3D SELECCIONADAS
  // =========================================================================
  function createOperationFromSketchProfile(sketchFeat, mode3d, opType = "join", profileIdx = -1) {
    if (!sketchFeat) return;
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
      extrude: opType === "cut" ? L("Corte Extruido", "Extrude Cut") : L("Extruir", "Extrude"),
      revolve: L("Revolución", "Revolve"),
      shell: L("Vaciado (Shell)", "Shell"),
      loft: L("Transición (Loft)", "Loft"),
    };
    const count = st.features.length + 1;
    const newOp = {
      id: uid(),
      type: "sketch_feature",
      source_sketch_id: sketchFeat.id,
      profile_idx: profileIdx,
      name: `${modeLabels[mode3d] || "Extruir"} ${count}`,
      op: opType,
      plane,
      mode_3d: mode3d,
      h: mode3d === "shell" || mode3d === "loft" ? 20 : 10,
      taper_deg: 0,
      chamfer_mm: 0,
      offset_mm: 0,
      revolve_deg: 360,
      wall_mm: 2.6,
      floor_mm: 2.4,
      top_scale: 0.65,
      x: r1((Number(sketchFeat.x) || 0) + dx),
      y: r1((Number(sketchFeat.y) || 0) + dy),
      z: r1((Number(sketchFeat.z) || 0) + dz - (opType === "cut" && plane === "XY" ? 8 : 0)),
      rx: Number(sketchFeat.rx) || 0,
      ry: Number(sketchFeat.ry) || 0,
      rz: Number(sketchFeat.rz) || 0,
      spool: Number(sketchFeat.spool) || 1,
      smooth: 0,
      visible: true,
      entities: res.entities,
    };
    insertFeatureAtTimeline(newOp);
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(`✅ ${newOp.name} ${L("creado en la Línea de Tiempo", "added to Timeline")}`, 2400);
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

  function extrudeSelectedFace(isCut = false) {
    const face = st.selectedFace;
    if (!face) return;
    const parent = st.features.find((x) => x.id === face.featureId);
    const dist = 8;
    const count = st.features.length + 1;
    const op = isCut ? "cut" : "join";
    const scale = isCut ? 0.62 : 0.98;
    const base = {
      id: uid(),
      op,
      rx: 0, ry: 0, rz: 0,
      spool: parent ? parent.spool || 1 : 1,
      smooth: 0,
      visible: true,
    };
    let nf;
    if (face.plane === "XY") {
      const w = Math.max(4, r1(face.spanCad.x * scale));
      const d = Math.max(4, r1(face.spanCad.y * scale));
      const dirZ = (isCut ? -1 : 1) * (face.normalCad.z >= 0 ? 1 : -1);
      const zPos = dirZ > 0 ? r1(face.centerCad.z - 0.15) : r1(face.centerCad.z - dist + 0.15);
      if (parent && (parent.type === "cylinder" || parent.type === "tube") && !isCut) {
        nf = { ...base, type: "cylinder", name: L(`Extruir Cara ${count}`, `Extrude Face ${count}`), diam: Math.max(4, r1(face.spanCad.x)), h: dist, sides: parent.sides || 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: zPos };
      } else {
        nf = { ...base, type: "box", name: isCut ? L(`Corte en Cara ${count}`, `Face Cut ${count}`) : L(`Extruir Cara ${count}`, `Extrude Face ${count}`), w, d, h: dist, fillet: Math.min(2, w * 0.15, d * 0.15), x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: zPos };
      }
    } else if (face.plane === "XZ") {
      const w = Math.max(4, r1(face.spanCad.x * scale));
      const h = Math.max(4, r1(face.spanCad.z * scale));
      const dirY = (isCut ? -1 : 1) * (face.normalCad.y >= 0 ? 1 : -1);
      const yPos = r1(face.centerCad.y + dirY * (dist * 0.5 - 0.15));
      const zPos = r1(face.centerCad.z - h * 0.5);
      nf = { ...base, type: "box", name: isCut ? L(`Corte Frontal ${count}`, `Front Cut ${count}`) : L(`Extruir Cara ${count}`, `Extrude Face ${count}`), w, d: dist, h, fillet: 0, x: r1(face.centerCad.x), y: yPos, z: zPos };
    } else {
      const d = Math.max(4, r1(face.spanCad.y * scale));
      const h = Math.max(4, r1(face.spanCad.z * scale));
      const dirX = (isCut ? -1 : 1) * (face.normalCad.x >= 0 ? 1 : -1);
      const xPos = r1(face.centerCad.x + dirX * (dist * 0.5 - 0.15));
      const zPos = r1(face.centerCad.z - h * 0.5);
      nf = { ...base, type: "box", name: isCut ? L(`Corte Lateral ${count}`, `Side Cut ${count}`) : L(`Extruir Cara ${count}`, `Extrude Face ${count}`), w: dist, d, h, fillet: 0, x: xPos, y: r1(face.centerCad.y), z: zPos };
    }
    insertFeatureAtTimeline(nf);
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(`✅ ${nf.name} ${L("agregado (ajusta mm a la derecha)", "added (tweak mm on the right)")}`, 2500);
  }

  function holeOnSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const h = 16;
    const nf = makeDefaultFeature("screw_hole");
    nf.h = h;
    nf.x = r1(face.clickCad.x);
    nf.y = r1(face.clickCad.y);
    if (face.plane === "XY") {
      nf.rx = face.normalCad.z >= 0 ? 0 : 180;
      nf.ry = 0;
      nf.z = face.normalCad.z >= 0 ? r1(face.centerCad.z - h + 2) : r1(face.centerCad.z - 2);
    } else if (face.plane === "XZ") {
      nf.rx = face.normalCad.y >= 0 ? -90 : 90;
      nf.ry = 0;
      nf.y = r1(face.centerCad.y);
      nf.z = r1(face.clickCad.z - h * 0.5);
    } else {
      nf.rx = 0;
      nf.ry = face.normalCad.x >= 0 ? 90 : -90;
      nf.x = r1(face.centerCad.x);
      nf.z = r1(face.clickCad.z - h * 0.5);
    }
    insertFeatureAtTimeline(nf);
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(L("🔩 Barreno M4 colocado perpendicular a la cara", "🔩 M4 Bolt Hole placed perpendicular to face"), 2600);
  }

  function shellSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const parent = st.features.find((x) => x.id === face.featureId);
    if (!parent) return;
    if (parent.type === "sketch_feature") {
      parent.mode_3d = "shell";
      parent.wall_mm = parent.wall_mm || 2.6;
      parent.floor_mm = parent.floor_mm || 2.4;
      st.selectedFace = null;
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      updateSelectionBanner();
      showToast(L("📦 Carcasa hueca (Shell) aplicada al sólido", "📦 Hollow Shell applied to body"), 2400);
      return;
    }
    if (parent.type === "box") {
      const wall = 2.6;
      const nf = {
        id: uid(),
        type: "box",
        op: "cut",
        name: L(`Vaciado ${parent.name}`, `Shell ${parent.name}`),
        w: Math.max(2, r1((Number(parent.w) || 20) - wall * 2)),
        d: Math.max(2, r1((Number(parent.d) || 20) - wall * 2)),
        h: Math.max(2, Number(parent.h) || 12),
        fillet: Math.max(0, (Number(parent.fillet) || 0) - 1),
        x: Number(parent.x) || 0,
        y: Number(parent.y) || 0,
        z: r1((Number(parent.z) || 0) + 2.4),
        rx: Number(parent.rx) || 0,
        ry: Number(parent.ry) || 0,
        rz: Number(parent.rz) || 0,
        spool: 1,
        visible: true,
      };
      insertFeatureAtTimeline(nf);
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      updateSelectionBanner();
      showToast(L("📦 Cavidad de vaciado (Shell 2.6 mm) creada", "📦 Shell cavity (2.6 mm wall) created"), 2500);
    }
  }

  function textOnSelectedFace() {
    const face = st.selectedFace;
    if (!face) return;
    const nf = makeDefaultFeature("text");
    nf.w = Math.max(12, Math.min(80, r1(face.plane === "YZ" ? face.spanCad.y * 0.75 : face.spanCad.x * 0.75)));
    nf.d = Math.max(7, Math.min(26, r1(nf.w * 0.3)));
    nf.h = 1.6;
    nf.x = r1(face.centerCad.x);
    nf.y = r1(face.centerCad.y);
    if (face.plane === "XY") {
      nf.z = r1(face.centerCad.z - 0.2);
    } else if (face.plane === "XZ") {
      nf.rx = 90;
      nf.y = r1(face.centerCad.y + (face.normalCad.y >= 0 ? 0.6 : -0.6));
      nf.z = r1(face.centerCad.z - nf.h * 0.5);
    } else {
      nf.ry = 90;
      nf.x = r1(face.centerCad.x + (face.normalCad.x >= 0 ? 0.6 : -0.6));
      nf.z = r1(face.centerCad.z - nf.h * 0.5);
    }
    insertFeatureAtTimeline(nf);
    renderFeatureTreeAndInspector();
    rebuildLive3DPrimitives();
    updateSelectionBanner();
    showToast(L("🔤 Texto 3D colocado sobre la cara seleccionada", "🔤 3D Text placed on selected face"), 2400);
  }

  function selectPlanarFaceFromHit(hit) {
    clearFaceHighlight();
    const mesh = hit.object;
    const fid = mesh.userData.featureId;
    if (!hit.face || !mesh.geometry) return;
    mesh.updateWorldMatrix(true, false);

    const nWorld = hit.face.normal.clone().transformDirection(mesh.matrixWorld).normalize();
    const dWorld = nWorld.dot(hit.point);
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    const idxAttr = geom.index;
    const triCount = idxAttr ? idxAttr.count / 3 : pos.count / 3;

    const hlVerts = [];
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), tn = new THREE.Vector3(), tc = new THREE.Vector3();
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      va.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vb.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vc.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
      e1.subVectors(vb, va);
      e2.subVectors(vc, va);
      tn.crossVectors(e1, e2).normalize();
      if (tn.dot(nWorld) < 0.95) continue;
      tc.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
      if (Math.abs(tc.dot(nWorld) - dWorld) > 0.4) continue;

      for (const v of [va, vb, vc]) {
        hlVerts.push(v.x + nWorld.x * 0.1, v.y + nWorld.y * 0.1, v.z + nWorld.z * 0.1);
        // Convertir Three.js Y-up -> CAD Z-up (cx = x, cy = -z, cz = y)
        const cx = v.x, cy = -v.z, cz = v.y;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
      }
    }

    if (hlVerts.length >= 9 && scene) {
      const hlGeom = new THREE.BufferGeometry();
      hlGeom.setAttribute("position", new THREE.Float32BufferAttribute(hlVerts, 3));
      hlGeom.computeVertexNormals();
      faceHighlightMesh = new THREE.Mesh(
        hlGeom,
        new THREE.MeshBasicMaterial({
          color: 0x2563eb,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      scene.add(faceHighlightMesh);
      const edg = new THREE.EdgesGeometry(hlGeom, 20);
      faceHighlightEdges = new THREE.LineSegments(edg, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
      scene.add(faceHighlightEdges);
    }

    const nCad = { x: nWorld.x, y: -nWorld.z, z: nWorld.y };
    const clickCad = { x: hit.point.x, y: -hit.point.z, z: hit.point.y };
    if (minX > maxX) {
      minX = clickCad.x - 10; maxX = clickCad.x + 10;
      minY = clickCad.y - 10; maxY = clickCad.y + 10;
      minZ = clickCad.z - 5; maxZ = clickCad.z + 5;
    }
    let plane = "XY", label = L("Cara Superior (+Z)", "Top Face (+Z)");
    if (Math.abs(nCad.z) >= 0.85) {
      plane = "XY";
      label = nCad.z >= 0 ? L("Cara Superior (+Z)", "Top Face (+Z)") : L("Cara Inferior (-Z)", "Bottom Face (-Z)");
    } else if (Math.abs(nCad.y) >= 0.85) {
      plane = "XZ";
      label = nCad.y >= 0 ? L("Cara Trasera (+Y)", "Back Face (+Y)") : L("Cara Frontal (-Y)", "Front Face (-Y)");
    } else if (Math.abs(nCad.x) >= 0.85) {
      plane = "YZ";
      label = nCad.x >= 0 ? L("Cara Derecha (+X)", "Right Face (+X)") : L("Cara Izquierda (-X)", "Left Face (-X)");
    } else {
      plane = "XY";
      label = L("Cara Inclinada", "Angled Face");
    }

    st.selectedId = fid;
    st.selectedProfile = null;
    st.selectedFace = {
      featureId: fid,
      label,
      plane,
      normalCad: nCad,
      clickCad,
      centerCad: { x: 0.5 * (minX + maxX), y: 0.5 * (minY + maxY), z: 0.5 * (minZ + maxZ) },
      spanCad: { x: maxX - minX, y: maxY - minY, z: maxZ - minZ },
      boundsCad: { minX, maxX, minY, maxY, minZ, maxZ },
    };
  }

  function updateSelectionBanner() {
    if (!hostEl) return;
    const bar = hostEl.querySelector("#f360-sel-actions");
    if (!bar) return;

    if (st.selectedProfile) {
      const f = st.features.find((x) => x.id === st.selectedProfile.featureId);
      if (f) {
        bar.classList.remove("hidden");
        bar.innerHTML = `
          <span class="f360-sel-tag">🟦 ${L("Perfil", "Profile")} #${st.selectedProfile.profileIdx + 1} (${f.name})</span>
          <button type="button" data-prof-act="extrude">⬆️ ${L("Extruir", "Extrude")}</button>
          <button type="button" data-prof-act="cut">➖ ${L("Cortar", "Cut")}</button>
          <button type="button" data-prof-act="revolve">🔄 ${L("Revolución", "Revolve")}</button>
          <button type="button" data-prof-act="shell">📦 ${L("Carcasa", "Shell")}</button>
          <button type="button" data-prof-act="loft">🔀 ${L("Loft", "Loft")}</button>
          <button type="button" data-prof-act="edit">✏️ ${L("Editar Boceto", "Edit Sketch")}</button>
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

    if (st.selectedFace) {
      const face = st.selectedFace;
      bar.classList.remove("hidden");
      bar.innerHTML = `
        <span class="f360-sel-tag">🎯 ${face.label} (${face.plane})</span>
        <button type="button" data-face-act="sketch">✏️ ${L("Boceto en Cara", "Sketch on Face")}</button>
        <button type="button" data-face-act="extrude">⬆️ ${L("Extruir Cara", "Extrude Face")}</button>
        <button type="button" data-face-act="cut">➖ ${L("Cortar", "Cut")}</button>
        <button type="button" data-face-act="hole">🔩 ${L("Barreno", "Hole")}</button>
        <button type="button" data-face-act="shell">📦 ${L("Vaciado", "Shell")}</button>
        <button type="button" data-face-act="text">🔤 ${L("Texto", "Text")}</button>
        <button type="button" data-face-act="clear" class="f360-sel-x">✕</button>
      `;
      bar.querySelectorAll("[data-face-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.dataset.faceAct;
          if (act === "clear") { st.selectedFace = null; clearFaceHighlight(); updateSelectionBanner(); return; }
          if (act === "sketch") sketchOnSelectedFace();
          else if (act === "extrude") extrudeSelectedFace(false);
          else if (act === "cut") extrudeSelectedFace(true);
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
    while (designGroup.children.length) {
      const ch = designGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
    pickMeshes.length = 0;

    const spools = getSpoolColors() || ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const fallbackCols = ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const activeFeatures = getActiveTimelineFeatures();

    for (const f of activeFeatures) {
      if (f.visible === false) continue;

      // CASO ESPECIAL FUSION 360: Boceto 2D plano SIN extruir (`sketch_only`)
      // Renderiza cada perfil cerrado como una cara azul translúcida clicable sobre su plano XY/XZ/YZ!
      if (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only") {
        const ents = f.entities || [];
        const adds = ents.filter((e) => String(e.role || "add").toLowerCase() !== "hole");
        const holes = ents.filter((e) => String(e.role || "add").toLowerCase() === "hole");
        const b = sketchEntitiesBounds2D(ents, 0);
        const uc = 0.5 * (b.umin + b.umax);
        const vc = 0.5 * (b.vmin + b.vmax);
        const spanV = Math.max(2, b.vmax - b.vmin);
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
          const isFeatSel = f.id === st.selectedId;
          const mat = new THREE.MeshBasicMaterial({
            color: isProfSel ? 0x2563eb : 0x3b82f6,
            transparent: true,
            opacity: isProfSel ? 0.58 : isFeatSel ? 0.34 : 0.24,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const pMesh = new THREE.Mesh(g, mat);
          const cx = Number(f.x) || 0;
          const cy = Number(f.y) || 0;
          const cz = plane === "XY" ? (Number(f.z) || 0) + 0.14 : (Number(f.z) || 0) + spanV * 0.5;
          pMesh.position.set(cx, cz, -cy);

          const edges = new THREE.EdgesGeometry(g, 10);
          const edgeLine = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({ color: isProfSel ? 0xf59e0b : 0x1d4ed8 })
          );
          pMesh.add(edgeLine);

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
        mat = new THREE.MeshStandardMaterial({
          color: 0xff3b5c,
          transparent: true,
          opacity: isSelected ? 0.58 : 0.36,
          roughness: 0.4,
          depthWrite: false,
        });
      } else if (op === "intersect") {
        mat = new THREE.MeshStandardMaterial({
          color: 0x00c2ff,
          transparent: true,
          opacity: isSelected ? 0.55 : 0.32,
          roughness: 0.4,
          depthWrite: false,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(baseCol),
          roughness: 0.38,
          metalness: 0.06,
          emissive: isSelected ? new THREE.Color(0x4f46e5) : new THREE.Color(0x000000),
          emissiveIntensity: isSelected ? 0.18 : 0.0,
        });
      }

      const mesh = new THREE.Mesh(geom, mat);
      const h = featureHeight(f);
      const cx = Number(f.x) || 0;
      const cy = Number(f.y) || 0;
      const cz = (Number(f.z) || 0) + h * 0.5;
      mesh.position.set(cx, cz, -cy);

      const rx = THREE.MathUtils.degToRad(Number(f.rx) || 0);
      const ry = THREE.MathUtils.degToRad(Number(f.ry) || 0);
      const rz = THREE.MathUtils.degToRad(Number(f.rz) || 0);
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx);
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), ry);
      const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rz);
      mesh.quaternion.copy(qz).multiply(qy).multiply(qx);

      if (isSelected || op !== "join") {
        const edges = new THREE.EdgesGeometry(geom, 24);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({
            color: isSelected ? 0xffb703 : op === "cut" ? 0xe03131 : 0x0ea5e9,
          })
        );
        mesh.add(line);
      }

      mesh.userData = { featureId: f.id, pickKind: "solid" };
      designGroup.add(mesh);
      pickMeshes.push(mesh);
    }

    if (!st.selectedFace) clearFaceHighlight();
    designGroup.visible = st.viewMode === "design";
    if (csgMesh) csgMesh.visible = st.viewMode === "csg";
  }

  function initCadViewport(canvasEl, wrapEl) {
    disposeViewport();
    const w = wrapEl.clientWidth || 440;
    const h = wrapEl.clientHeight || 320;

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
    const dl1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dl1.position.set(120, 200, 140);
    scene.add(dl1);
    const dl2 = new THREE.DirectionalLight(0xeef4ff, 0.45);
    dl2.position.set(-120, 80, -100);
    scene.add(dl2);

    // Rejilla de ingeniería en mm (160x160 mm, cuadros de 10 mm)
    const grid = new THREE.GridHelper(160, 16, 0x8b9dc3, 0xd8e2f0);
    scene.add(grid);
    const axes = new THREE.AxesHelper(35);
    axes.position.set(-80, 0.2, 80);
    scene.add(axes);

    designGroup = new THREE.Group();
    scene.add(designGroup);

    // Selección directa de CARAS 3D y PERFILES DE BOCETO 2D sobre el visor (estilo Fusion 360!)
    const ray = new THREE.Raycaster();
    let downPt = null;
    canvasEl.addEventListener("pointerdown", (e) => {
      downPt = { x: e.clientX, y: e.clientY };
    });
    canvasEl.addEventListener("pointerup", (e) => {
      if (!downPt || st.viewMode !== "design") return;
      if (Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 5) return;
      const rect = canvasEl.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(pickMeshes, false);
      if (hits.length && hits[0].object.userData.featureId) {
        const hit = hits[0];
        if (hit.object.userData.pickKind === "sketch_profile") {
          clearFaceHighlight();
          st.selectedFace = null;
          st.selectedId = hit.object.userData.featureId;
          st.selectedProfile = {
            featureId: hit.object.userData.featureId,
            profileIdx: hit.object.userData.profileIdx,
          };
        } else {
          selectPlanarFaceFromHit(hit);
        }
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateSelectionBanner();
      } else {
        st.selectedFace = null;
        st.selectedProfile = null;
        clearFaceHighlight();
        updateSelectionBanner();
        rebuildLive3DPrimitives();
      }
    });

    resizeObs = new ResizeObserver(() => {
      if (!renderer || !camera) return;
      const nw = wrapEl.clientWidth;
      const nh = wrapEl.clientHeight;
      if (nw > 0 && nh > 0) {
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh, false);
      }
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
  // RENDERIZADO DEL ESTUDIO CAD COMPLETO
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
      .map(
        ([k, v]) =>
          `<option value="${k}">${v.icon || "📐"} ${isEs() ? v.name_es : v.name_en}</option>`
      )
      .join("");

    const projOpts = st.projects
      .map((p) => `<option value="${p.id}">📂 ${p.name} (${p.feature_count})</option>`)
      .join("");

    hostEl.innerHTML = `
      <div class="f360-shell">
        <!-- BARRA SUPERIOR DE PESTAÑAS Y ALTERNADOR MIA <-> FUSION CAD (PANTALLA COMPLETA) -->
        <div class="f360-topbar">
          <div class="f360-tabs">
            ${
              onExitToMia
                ? `<button type="button" id="btn-cad-back-mia" class="f360-mia-switch" title="${L("Volver a la pantalla de Mia", "Return to Mia's screen")}">🧸 ${L("Volver a Mia", "Back to Mia")}</button>`
                : ""
            }
            ${
              onOpenProLab
                ? `<button type="button" id="btn-cad-open-pro" class="f360-mini-btn" title="${L("Abrir Ingeniería 3D / Slicer Pro / Cámara", "Open 3D Engineering / Slicer Pro / Cam")}">🔬 ${L("Avanzado", "Pro Lab")}</button>`
                : ""
            }
            <button type="button" class="f360-tab active" id="f360-tab-solid">🧊 ${L("SÓLIDO", "SOLID")}</button>
            <button type="button" class="f360-tab" id="f360-tab-sketch">✏️ ${L("BOCETO", "SKETCH")}</button>
            <input id="cad-proj-name" class="f360-doc-name" type="text" maxlength="32" value="${st.projectName}" placeholder="${L("Nombre de pieza", "Part name")}" />
          </div>
          <div class="f360-top-actions">
            <select id="cad-tpl-select" class="f360-sel">
              <option value="">✨ ${L("Plantillas...", "Templates...")}</option>
              ${tplOpts}
            </select>
            <select id="cad-proj-select" class="f360-sel">
              <option value="">📂 ${L("Mis CAD", "My CAD")} (${st.projects.length})</option>
              ${projOpts}
            </select>
            <button type="button" id="btn-cad-save-proj" class="f360-mini-btn">💾 ${L("Guardar", "Save")}</button>
          </div>
        </div>

        <!-- CINTA DE HERRAMIENTAS AGRUPADAS ESTILO FUSION 360 (CREAR | MODIFICAR | PATRÓN | INSPECCIONAR) -->
        <div class="f360-ribbon">
          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn f360-tool-primary" data-f360-act="create_sketch">
                <span class="f360-ico">✏️</span><small>${L("Crear Boceto", "Create Sketch")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="extrude">
                <span class="f360-ico">⬆️</span><small>${L("Extruir (E)", "Extrude (E)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="revolve">
                <span class="f360-ico">🔄</span><small>${L("Revolución", "Revolve")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="loft">
                <span class="f360-ico">🔀</span><small>${L("Loft", "Loft")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-add-prim="screw_hole">
                <span class="f360-ico">🔩</span><small>${L("Barreno (H)", "Hole (H)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" id="btn-f360-prim-menu">
                <span class="f360-ico">🧊</span><small>${L("Primitivas ▾", "Primitives ▾")}</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("CREAR", "CREATE")}</div>
          </div>

          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn" data-f360-act="shell">
                <span class="f360-ico">📦</span><small>${L("Vaciado / Shell", "Shell")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="fillet">
                <span class="f360-ico">◿</span><small>${L("Empalme / Chaf.", "Fillet / Chamf.")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="combine">
                <span class="f360-ico">🔗</span><small>${L("Combinar", "Combine")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="pat_circ">
                <span class="f360-ico">🔁</span><small>${L("Patrón Circ.", "Circ. Pattern")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="mirror_x">
                <span class="f360-ico">🪞</span><small>${L("Simetría", "Mirror")}</small>
              </button>
            </div>
            <div class="f360-group-lbl">${L("MODIFICAR", "MODIFY")}</div>
          </div>

          <div class="f360-group">
            <div class="f360-group-btns">
              <button type="button" class="f360-tool-btn" id="btn-cad-preview-csg">
                <span class="f360-ico">⚙️</span><small>${L("Sólido CSG", "Compute CSG")}</small>
              </button>
              <select id="cad-quality" class="f360-qual-sel" title="${L("Precisión de malla", "Mesh precision")}">
                <option value="draft" ${st.quality === "draft" ? "selected" : ""}>⚡ ${L("Borrador", "Draft")}</option>
                <option value="normal" ${st.quality === "normal" ? "selected" : ""}>⭐ ${L("Normal", "Normal")}</option>
                <option value="fine" ${st.quality === "fine" ? "selected" : ""}>💎 ${L("Alta", "Fine")}</option>
              </select>
            </div>
            <div class="f360-group-lbl">${L("INSPECCIONAR", "INSPECT")}</div>
          </div>
        </div>

        <!-- Sub-menú desplegable de Primitivas (nunca se recorta en móvil ni escritorio) -->
        <div id="f360-prim-pop" class="f360-prim-drawer hidden">
          <span class="f360-prim-drawer-lbl">🧊 ${L("Primitivas 3D:", "3D Primitives:")}</span>
          <button type="button" data-add-prim="box">🧊 ${L("Caja", "Box")}</button>
          <button type="button" data-add-prim="cylinder">🛢️ ${L("Cilindro", "Cylinder")}</button>
          <button type="button" data-add-prim="tube">⭕ ${L("Tubo", "Tube")}</button>
          <button type="button" data-add-prim="cone">🔺 ${L("Cono", "Cone")}</button>
          <button type="button" data-add-prim="sphere">⚪ ${L("Esfera", "Sphere")}</button>
          <button type="button" data-add-prim="wedge">📐 ${L("Cuña", "Wedge")}</button>
          <button type="button" data-add-prim="text">🔤 ${L("Texto 3D", "3D Text")}</button>
        </div>

        <!-- ESPACIO DE TRABAJO 3 ZONAS FUSION 360: NAVEGADOR | VISOR 3D + VIEWCUBE | DIALOGO OPERACIÓN -->
        <div class="f360-workspace">
          <!-- NAVEGADOR IZQUIERDO (BROWSER) -->
          <aside id="f360-browser" class="f360-browser"></aside>

          <!-- VISOR 3D CENTRAL -->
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
              <div id="f360-sel-actions" class="f360-sel-actions hidden"></div>
              <div id="cad-stats-pill" class="cad-stats-pill ${st.csgStats ? "" : "hidden"}"></div>
            </div>
            <div class="cad-legend">
              <span>🎯 ${L("Clic en cualquier CARA 3D o PERFIL AZUL para Extruir / Cortar / Barreno / Boceto", "Click any 3D FACE or BLUE PROFILE to Extrude / Cut / Hole / Sketch")}</span>
              <span>🔴 ${L("Rojo = Corte", "Red = Cut")}</span>
            </div>
          </div>

          <!-- INSPECTOR / DIÁLOGO DE OPERACIÓN DERECHO -->
          <div class="cad-sidebar-col">
            <div id="cad-inspector" class="cad-inspector"></div>
          </div>
        </div>

        <!-- LÍNEA DE TIEMPO PARAMÉTRICA INFERIOR ESTILO FUSION 360 (PLAYBACK + ROLLBACK + PASOS) -->
        <div class="f360-timeline-bar">
          <div class="f360-tl-controls">
            <button type="button" id="btn-tl-start" title="${L("Ir al inicio", "Go to start")}">⏮️</button>
            <button type="button" id="btn-tl-prev" title="${L("Paso anterior", "Step back")}">◀️</button>
            <button type="button" id="btn-tl-play" title="${L("Reproducir historial paso a paso", "Play history step-by-step")}">▶️</button>
            <button type="button" id="btn-tl-next" title="${L("Paso siguiente", "Step forward")}">⏩</button>
            <button type="button" id="btn-tl-end" title="${L("Ir al final", "Go to end")}">⏭️</button>
            <span id="cad-feat-count" class="f360-tl-counter">${st.features.length}/${st.features.length}</span>
          </div>
          <div id="cad-feature-tree" class="f360-timeline-strip"></div>
          <div class="f360-tl-right">
            <button type="button" id="btn-tl-move-l" class="f360-tl-mini" title="${L("Mover operación a la izquierda", "Move feature earlier")}">◀</button>
            <button type="button" id="btn-tl-move-r" class="f360-tl-mini" title="${L("Mover operación a la derecha", "Move feature later")}">▶</button>
            <button type="button" id="btn-cad-export" class="btn-giant-go f360-print-btn">
              🚀 ${L("Enviar a MiaSlicer", "Send to MiaSlicer")}
            </button>
          </div>
        </div>
      </div>
    `;

    // Bind eventos principales
    hostEl.querySelector("#btn-cad-back-mia")?.addEventListener("click", () => {
      if (onExitToMia) onExitToMia();
    });
    hostEl.querySelector("#btn-cad-open-pro")?.addEventListener("click", () => {
      if (onOpenProLab) onOpenProLab();
    });
    hostEl.querySelector("#cad-proj-name").addEventListener("input", (e) => (st.projectName = e.target.value));
    hostEl.querySelector("#cad-quality").addEventListener("change", (e) => (st.quality = e.target.value));

    const openOrCreateSketch = (plane = "XY") => {
      if (st.selectedFace) {
        sketchOnSelectedFace();
        return;
      }
      const nf = makeDefaultFeature("sketch_feature");
      nf.plane = plane;
      nf.mode_3d = "sketch_only";
      insertFeatureAtTimeline(nf);
      openSketchEditorFor(nf, true);
    };

    hostEl.querySelector("#f360-tab-sketch").addEventListener("click", () => {
      if (st.selectedFace) {
        sketchOnSelectedFace();
        return;
      }
      const cur = st.features.find((x) => x.id === st.selectedId);
      if (cur && cur.type === "sketch_feature") openSketchEditorFor(cur, false);
      else openOrCreateSketch("XY");
    });

    // Controles de reproducción y Rollback de la Línea de Tiempo Fusion 360
    const setRollback = (pos) => {
      const clamped = Math.max(0, Math.min(st.features.length, pos));
      st.rollbackIndex = clamped >= st.features.length ? null : clamped;
      st.selectedFace = null;
      st.selectedProfile = null;
      clearFaceHighlight();
      st.viewMode = "design";
      updateModeButtons();
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      updateSelectionBanner();
    };
    hostEl.querySelector("#btn-tl-start").addEventListener("click", () => { stopTimelinePlay(); setRollback(0); });
    hostEl.querySelector("#btn-tl-prev").addEventListener("click", () => { stopTimelinePlay(); setRollback(getRollbackPos() - 1); });
    hostEl.querySelector("#btn-tl-next").addEventListener("click", () => { stopTimelinePlay(); setRollback(getRollbackPos() + 1); });
    hostEl.querySelector("#btn-tl-end").addEventListener("click", () => { stopTimelinePlay(); setRollback(st.features.length); });
    hostEl.querySelector("#btn-tl-play").addEventListener("click", () => {
      if (playTimer) {
        stopTimelinePlay();
        const pb = hostEl.querySelector("#btn-tl-play");
        if (pb) pb.textContent = "▶️";
        return;
      }
      if (!st.features.length) return;
      let step = getRollbackPos() >= st.features.length ? 0 : getRollbackPos();
      setRollback(step);
      const pb = hostEl.querySelector("#btn-tl-play");
      if (pb) pb.textContent = "⏸️";
      playTimer = setInterval(() => {
        step += 1;
        setRollback(step);
        if (step >= st.features.length) {
          stopTimelinePlay();
          const b2 = hostEl?.querySelector("#btn-tl-play");
          if (b2) b2.textContent = "▶️";
        }
      }, 750);
    });
    const reorderSelected = (dir) => {
      const idx = st.features.findIndex((x) => x.id === st.selectedId);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= st.features.length) return;
      const [item] = st.features.splice(idx, 1);
      st.features.splice(next, 0, item);
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
    };
    hostEl.querySelector("#btn-tl-move-l").addEventListener("click", () => reorderSelected(-1));
    hostEl.querySelector("#btn-tl-move-r").addEventListener("click", () => reorderSelected(1));

    // Menú desplegable de Primitivas (CREATE ▾)
    const primPop = hostEl.querySelector("#f360-prim-pop");
    hostEl.querySelector("#btn-f360-prim-menu").addEventListener("click", (e) => {
      e.stopPropagation();
      primPop.classList.toggle("hidden");
    });
    hostEl.addEventListener("click", () => primPop && primPop.classList.add("hidden"));

    // Acciones del Ribbon estilo Fusion 360 (sensibles a Cara 3D o Perfil 2D seleccionado!)
    hostEl.querySelectorAll("[data-f360-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.f360Act;
        const cur = st.features.find((x) => x.id === st.selectedId);
        if (act === "create_sketch") {
          openOrCreateSketch("XY");
          return;
        }
        if (act === "extrude" || act === "revolve" || act === "shell" || act === "loft") {
          // 1) Si hay un perfil plano de boceto seleccionado -> crear nueva operación 3D en la Línea de Tiempo!
          if (st.selectedProfile) {
            const skF = st.features.find((x) => x.id === st.selectedProfile.featureId);
            if (skF) {
              createOperationFromSketchProfile(skF, act, "join", st.selectedProfile.profileIdx);
              return;
            }
          }
          // 2) Si hay un boceto sin extruir (`sketch_only`) seleccionado -> crear nueva operación 3D!
          if (cur && cur.type === "sketch_feature" && String(cur.mode_3d || "").toLowerCase() === "sketch_only") {
            createOperationFromSketchProfile(cur, act, "join", -1);
            return;
          }
          // 3) Si hay una CARA 3D seleccionada -> Extruir Cara o Vaciado desde Cara!
          if (st.selectedFace) {
            if (act === "extrude") { extrudeSelectedFace(false); return; }
            if (act === "shell") { shellSelectedFace(); return; }
          }
          // 4) Si es una operación de boceto existente -> cambiar su modo 3D
          if (cur && cur.type === "sketch_feature") {
            cur.mode_3d = act;
            st.viewMode = "design";
            updateModeButtons();
            renderFeatureTreeAndInspector();
            rebuildLive3DPrimitives();
          } else {
            showToast(L("💡 Primero selecciona una cara 3D o crea un Boceto 2D para aplicar esta operación.", "💡 First click a 3D face or create a 2D Sketch to apply this operation."), 3200);
          }
          return;
        }
        if (act === "fillet") {
          if (cur) {
            if (cur.type === "sketch_feature") cur.chamfer_mm = (Number(cur.chamfer_mm) || 0) > 0 ? 0 : 1.0;
            else if (cur.type === "box") cur.fillet = (Number(cur.fillet) || 0) > 0 ? 0 : 3;
            else cur.smooth = (Number(cur.smooth) || 0) > 0 ? 0 : 1.2;
            renderFeatureTreeAndInspector();
            rebuildLive3DPrimitives();
          }
          return;
        }
        if (act === "combine" && cur) {
          const ops = ["join", "cut", "intersect"];
          cur.op = ops[(ops.indexOf(cur.op || "join") + 1) % ops.length];
          renderFeatureTreeAndInspector();
          rebuildLive3DPrimitives();
          return;
        }
        if (act === "pat_circ") {
          hostEl.querySelector("#btn-cad-pat-circ")?.click();
          return;
        }
        if (act === "mirror_x") {
          hostEl.querySelector("#btn-cad-mirror-x")?.click();
          return;
        }
      });
    });

    hostEl.querySelector("#cad-tpl-select").addEventListener("change", (e) => {
      const k = e.target.value;
      if (!k || !st.templates[k]) return;
      st.features = deepClone(st.templates[k].features);
      st.selectedId = st.features[0]?.id || null;
      st.projectName = (isEs() ? st.templates[k].name_es : st.templates[k].name_en)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^A-Za-z0-9 _-]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 24);
      st.viewMode = "design";
      st.csgStats = null;
      st.rollbackIndex = null;
      st.selectedFace = null;
      st.selectedProfile = null;
      clearFaceHighlight();
      hostEl.querySelector("#cad-proj-name").value = st.projectName;
      e.target.value = "";
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      updateModeButtons();
      updateSelectionBanner();
    });

    hostEl.querySelector("#cad-proj-select").addEventListener("change", async (e) => {
      const pid = e.target.value;
      if (!pid) return;
      try {
        const res = await apiJson("/api/cad/projects/load", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: pid }),
        });
        const doc = res.project;
        st.projectName = doc.name || pid;
        st.features = deepClone(doc.features || []);
        st.selectedId = st.features[0]?.id || null;
        st.viewMode = "design";
        st.rollbackIndex = null;
        st.selectedFace = null;
        st.selectedProfile = null;
        clearFaceHighlight();
        hostEl.querySelector("#cad-proj-name").value = st.projectName;
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateModeButtons();
        updateSelectionBanner();
        showToast(L(`📂 Diseño "${st.projectName}" cargado`, `📂 Loaded "${st.projectName}"`), 2400);
      } catch (err) {
        showToast("⚠️ " + err.message, 3500);
      }
      e.target.value = "";
    });

    hostEl.querySelector("#btn-cad-save-proj").addEventListener("click", async () => {
      try {
        const res = await apiJson("/api/cad/projects/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: st.projectName, features: st.features }),
        });
        st.projects = res.projects || st.projects;
        const sel = hostEl.querySelector("#cad-proj-select");
        if (sel) {
          sel.innerHTML = `<option value="">📂 ${L("Mis CAD", "My CAD")} (${st.projects.length})</option>` +
            st.projects.map((p) => `<option value="${p.id}">📂 ${p.name} (${p.feature_count})</option>`).join("");
        }
        showToast(L(`💾 Proyecto "${st.projectName}" guardado`, `💾 Saved project "${st.projectName}"`), 2600);
      } catch (err) {
        showToast("⚠️ " + err.message, 3500);
      }
    });

    hostEl.querySelectorAll("[data-add-prim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        primPop?.classList.add("hidden");
        const ptype = btn.dataset.addPrim;
        if (ptype === "screw_hole" && st.selectedFace) {
          holeOnSelectedFace();
          return;
        }
        if (ptype === "text" && st.selectedFace) {
          textOnSelectedFace();
          return;
        }
        const nf = makeDefaultFeature(ptype);
        insertFeatureAtTimeline(nf);
        if (ptype === "sketch_feature") {
          openSketchEditorFor(nf, true);
          return;
        }
        updateModeButtons();
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateSelectionBanner();
      });
    });

    hostEl.querySelectorAll("[data-cad-cam]").forEach((btn) => {
      btn.addEventListener("click", () => setCadCameraView(btn.dataset.cadCam));
    });

    hostEl.querySelector("#btn-cad-mode-design").addEventListener("click", () => {
      st.viewMode = "design";
      updateModeButtons();
      rebuildLive3DPrimitives();
    });
    hostEl.querySelector("#btn-cad-mode-csg").addEventListener("click", () => {
      if (csgMesh) {
        st.viewMode = "csg";
        updateModeButtons();
        rebuildLive3DPrimitives();
      } else {
        computeCsgPreview();
      }
    });

    hostEl.querySelector("#btn-cad-preview-csg").addEventListener("click", computeCsgPreview);
    hostEl.querySelector("#btn-cad-export").addEventListener("click", exportToMiaSlicer);

    initCadViewport(hostEl.querySelector("#cad-canvas"), hostEl.querySelector("#cad-stage-wrap"));
    renderFeatureTreeAndInspector();
    updateSelectionBanner();
  }

  function updateModeButtons() {
    if (!hostEl) return;
    const bd = hostEl.querySelector("#btn-cad-mode-design");
    const bc = hostEl.querySelector("#btn-cad-mode-csg");
    if (bd) bd.classList.toggle("active", st.viewMode === "design");
    if (bc) bc.classList.toggle("active", st.viewMode === "csg");
    const sp = hostEl.querySelector("#cad-stats-pill");
    if (sp && st.csgStats) {
      const [sx, sy, sz] = st.csgStats.exact_size_mm || [0, 0, 0];
      const estG = (Number(st.csgStats.volume_cm3 || 0) * 1.24).toFixed(1);
      sp.textContent = `📏 ${sx}×${sy}×${sz} mm · ${st.csgStats.volume_cm3} cm³ (~${estG}g)`;
      sp.classList.remove("hidden");
    }
  }

  function renderFeatureTreeAndInspector() {
    if (!hostEl) return;
    const browserEl = hostEl.querySelector("#f360-browser");
    const treeEl = hostEl.querySelector("#cad-feature-tree");
    const inspEl = hostEl.querySelector("#cad-inspector");
    const cntEl = hostEl.querySelector("#cad-feat-count");
    const rbPos = getRollbackPos();
    if (cntEl) cntEl.textContent = `${rbPos}/${st.features.length}`;

    const icoMap = { ...Object.fromEntries(PRIMITIVE_BTNS.map((b) => [b.type, b.ico])), sketch: "📋" };
    const getFeatIcon = (f) => {
      if (f.type === "sketch_feature") {
        const m = String(f.mode_3d || "extrude").toLowerCase();
        if (m === "sketch_only") return "✏️";
        if (m === "revolve") return "🔄";
        if (m === "shell") return "📦";
        if (m === "loft") return "🔀";
        return f.op === "cut" ? "➖" : "⬆️";
      }
      return icoMap[f.type] || "🧊";
    };
    const opBadge = { join: "➕", cut: "➖", intersect: "✖️" };

    // 1) Navegador estilo Fusion 360 (Origen XY/XZ/YZ + Cuerpos + Bocetos)
    if (browserEl) {
      const sketches = st.features.filter((f) => f.type === "sketch_feature");
      browserEl.innerHTML = `
        <div class="f360-br-title">🗂️ ${L("NAVEGADOR", "BROWSER")}</div>
        <div class="f360-br-sec">
          <div class="f360-br-hdr">📐 ${L("Unidades: mm", "Units: mm")}</div>
        </div>
        <div class="f360-br-sec">
          <div class="f360-br-hdr">🧭 ${L("Origen (Clic = Boceto)", "Origin (Click = Sketch)")}</div>
          <div class="f360-origin-row">
            <button type="button" data-br-plane="XY">XY</button>
            <button type="button" data-br-plane="XZ">XZ</button>
            <button type="button" data-br-plane="YZ">YZ</button>
          </div>
        </div>
        <div class="f360-br-sec">
          <div class="f360-br-hdr">🧊 ${L("Cuerpos", "Bodies")} (${st.features.length})</div>
          <div class="f360-br-list">
            ${st.features
              .map(
                (f) => `<div class="f360-br-item ${f.id === st.selectedId ? "active" : ""} ${f.visible === false ? "is-hidden" : ""}" data-br-sel="${f.id}">
                  <span>${icoMap[f.type] || "🧊"}</span>
                  <span class="f360-br-name">${f.name || f.type}</span>
                  <button type="button" data-br-vis="${f.id}" title="Toggle">${f.visible === false ? "🙈" : "👁️"}</button>
                </div>`
              )
              .join("")}
          </div>
        </div>
        <div class="f360-br-sec">
          <div class="f360-br-hdr">✏️ ${L("Bocetos", "Sketches")} (${sketches.length})</div>
          <div class="f360-br-list">
            ${
              sketches.length
                ? sketches
                    .map(
                      (s) => `<div class="f360-br-item ${s.id === st.selectedId ? "active" : ""}" data-br-sel="${s.id}">
                        <span>✏️</span>
                        <span class="f360-br-name">${s.name} (${s.plane || "XY"})</span>
                        <button type="button" data-br-edit="${s.id}" title="${L("Editar Boceto", "Edit Sketch")}">✏️</button>
                      </div>`
                    )
                    .join("")
                : `<div class="f360-br-empty">${L("Sin bocetos", "No sketches")}</div>`
            }
          </div>
        </div>
      `;

      browserEl.querySelectorAll("[data-br-plane]").forEach((b) => {
        b.addEventListener("click", () => {
          const nf = makeDefaultFeature("sketch_feature");
          nf.plane = b.dataset.brPlane;
          nf.mode_3d = "sketch_only";
          insertFeatureAtTimeline(nf);
          openSketchEditorFor(nf, true);
        });
      });
      browserEl.querySelectorAll("[data-br-sel]").forEach((row) => {
        row.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          st.selectedId = row.dataset.brSel;
          renderFeatureTreeAndInspector();
          rebuildLive3DPrimitives();
        });
      });
      browserEl.querySelectorAll("[data-br-vis]").forEach((b) => {
        b.addEventListener("click", () => {
          const f = st.features.find((x) => x.id === b.dataset.brVis);
          if (f) { f.visible = f.visible === false ? true : false; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); }
        });
      });
      browserEl.querySelectorAll("[data-br-edit]").forEach((b) => {
        b.addEventListener("click", () => {
          const f = st.features.find((x) => x.id === b.dataset.brEdit);
          if (f) openSketchEditorFor(f, false);
        });
      });
    }

    // 2) Línea de tiempo horizontal inferior estilo Fusion 360 con Rollback Marker interactivo!
    const tlPieces = [];
    const rbMarkerHtml = `<span class="f360-rollback-bar" title="${L("Marcador de historial (Rollback)", "History Rollback Bar")}"></span>`;
    if (rbPos === 0) tlPieces.push(rbMarkerHtml);

    st.features.forEach((f, idx) => {
      const sel = f.id === st.selectedId ? "active" : "";
      const hid = f.visible === false ? "is-hidden" : "";
      const rolled = idx >= rbPos ? "is-rolled-back" : "";
      const isSkOnly = f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only";
      const opCls = isSkOnly ? "op-sketch" : `op-${f.op || "join"}`;
      tlPieces.push(`
        <div class="cad-tree-row f360-tl-tile ${sel} ${hid} ${rolled} ${opCls}" data-tree-sel="${f.id}" title="${f.name || f.type} (${L("Doble clic para editar", "Double-click to edit")})">
          <span class="cad-tree-num">${idx + 1}</span>
          <span class="cad-tree-ico">${getFeatIcon(f)}</span>
          <span class="cad-tree-name">${f.name || f.type}</span>
          <div class="cad-tree-acts">
            <button type="button" data-tree-roll="${idx + 1}" title="${L("Retroceder historial hasta aquí", "Roll history to here")}">📍</button>
            ${f.type === "sketch_feature" ? `<button type="button" data-tree-edit-sk="${f.id}" title="${L("Editar Boceto 2D", "Edit 2D Sketch")}">✏️</button>` : ""}
            <button type="button" data-tree-vis="${f.id}" title="Toggle">${f.visible === false ? "🙈" : "👁️"}</button>
            <button type="button" data-tree-dup="${f.id}" title="Duplicate">📋</button>
            <button type="button" data-tree-del="${f.id}" title="Delete">🗑️</button>
          </div>
        </div>
      `);
      if (idx + 1 === rbPos) tlPieces.push(rbMarkerHtml);
    });
    treeEl.innerHTML = tlPieces.join("");

    treeEl.querySelectorAll("[data-tree-roll]").forEach((b) => {
      b.addEventListener("click", () => {
        const pos = Number(b.dataset.treeRoll);
        st.rollbackIndex = pos >= st.features.length ? null : pos;
        st.selectedFace = null;
        st.selectedProfile = null;
        clearFaceHighlight();
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateSelectionBanner();
      });
    });

    treeEl.querySelectorAll("[data-tree-sel]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        st.selectedId = row.dataset.treeSel;
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
      });
      row.addEventListener("dblclick", (e) => {
        if (e.target.closest("button")) return;
        const f = st.features.find((x) => x.id === row.dataset.treeSel);
        if (f && f.type === "sketch_feature") openSketchEditorFor(f, false);
      });
    });
    treeEl.querySelectorAll("[data-tree-edit-sk]").forEach((b) => {
      b.addEventListener("click", () => {
        const f = st.features.find((x) => x.id === b.dataset.treeEditSk);
        if (f) openSketchEditorFor(f, false);
      });
    });
    treeEl.querySelectorAll("[data-tree-vis]").forEach((b) => {
      b.addEventListener("click", () => {
        const f = st.features.find((x) => x.id === b.dataset.treeVis);
        if (f) { f.visible = f.visible === false ? true : false; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); }
      });
    });
    treeEl.querySelectorAll("[data-tree-dup]").forEach((b) => {
      b.addEventListener("click", () => {
        const f = st.features.find((x) => x.id === b.dataset.treeDup);
        if (f) {
          const cp = deepClone(f);
          cp.id = uid();
          cp.name = (f.name || f.type) + " (2)";
          cp.x = (Number(cp.x) || 0) + 10;
          st.features.push(cp);
          st.selectedId = cp.id;
          renderFeatureTreeAndInspector();
          rebuildLive3DPrimitives();
        }
      });
    });
    treeEl.querySelectorAll("[data-tree-del]").forEach((b) => {
      b.addEventListener("click", () => {
        st.features = st.features.filter((x) => x.id !== b.dataset.treeDel);
        if (st.selectedId === b.dataset.treeDel) st.selectedId = st.features[0]?.id || null;
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
      });
    });

    const cur = st.features.find((x) => x.id === st.selectedId);
    if (!cur) {
      inspEl.innerHTML = `<div class="empty-mini">${L("Selecciona o agrega una figura arriba.", "Select or add a feature above.")}</div>`;
      return;
    }

    const numField = (key, label, val, step = 1, min = -200, max = 250) => `
      <label class="cad-num-field">
        <span>${label}</span>
        <input type="number" step="${step}" min="${min}" max="${max}" value="${val ?? 0}" data-cf="${key}" />
      </label>
    `;

    let dimsHtml = "";
    if (cur.type === "box") {
      dimsHtml = `
        <div class="cad-num-grid">
          ${numField("w", L("Ancho W (mm)", "Width W"), cur.w, 1, 1, 250)}
          ${numField("d", L("Fondo D (mm)", "Depth D"), cur.d, 1, 1, 250)}
          ${numField("h", L("Alto H (mm)", "Height H"), cur.h, 1, 1, 240)}
          ${numField("fillet", L("Redondeo R", "Fillet R"), cur.fillet || 0, 0.5, 0, 40)}
        </div>`;
    } else if (cur.type === "cylinder") {
      dimsHtml = `
        <div class="cad-num-grid">
          ${numField("diam", L("Diámetro Ø", "Diameter Ø"), cur.diam, 0.5, 1, 240)}
          ${numField("h", L("Alto H (mm)", "Height H"), cur.h, 1, 1, 240)}
          <label class="cad-num-field">
            <span>${L("Forma", "Shape")}</span>
            <select data-cf="sides">
              <option value="0" ${!(Number(cur.sides) >= 3) ? "selected" : ""}>⭕ ${L("Redondo", "Round")}</option>
              <option value="6" ${Number(cur.sides) === 6 ? "selected" : ""}>⬡ ${L("Hexágono (6)", "Hexagon (6)")}</option>
              <option value="8" ${Number(cur.sides) === 8 ? "selected" : ""}>🛑 ${L("Octágono (8)", "Octagon (8)")}</option>
              <option value="3" ${Number(cur.sides) === 3 ? "selected" : ""}>🔺 ${L("Triángulo (3)", "Triangle (3)")}</option>
            </select>
          </label>
        </div>`;
    } else if (cur.type === "tube") {
      dimsHtml = `
        <div class="cad-num-grid">
          ${numField("outer_diam", L("Ø Exterior", "Outer Ø"), cur.outer_diam, 0.5, 2, 240)}
          ${numField("inner_diam", L("Ø Interior", "Inner Ø"), cur.inner_diam, 0.5, 0.5, 230)}
          ${numField("h", L("Alto H (mm)", "Height H"), cur.h, 1, 1, 240)}
        </div>`;
    } else if (cur.type === "cone") {
      dimsHtml = `
        <div class="cad-num-grid">
          ${numField("bottom_diam", L("Ø Base", "Bottom Ø"), cur.bottom_diam, 0.5, 0.5, 240)}
          ${numField("top_diam", L("Ø Punta", "Top Ø"), cur.top_diam, 0.5, 0.5, 240)}
          ${numField("h", L("Alto H (mm)", "Height H"), cur.h, 1, 1, 240)}
        </div>`;
    } else if (cur.type === "sphere") {
      dimsHtml = `<div class="cad-num-grid">${numField("diam", L("Diámetro Ø", "Diameter Ø"), cur.diam, 1, 2, 200)}</div>`;
    } else if (cur.type === "wedge") {
      dimsHtml = `
        <div class="cad-num-grid">
          ${numField("w", L("Ancho W", "Width W"), cur.w, 1, 1, 240)}
          ${numField("d", L("Fondo D", "Depth D"), cur.d, 1, 1, 240)}
          ${numField("h", L("Alto H", "Height H"), cur.h, 1, 1, 240)}
        </div>`;
    } else if (cur.type === "screw_hole") {
      dimsHtml = `
        <div class="cad-num-grid">
          <label class="cad-num-field">
            <span>${L("Tornillo", "Metric Bolt")}</span>
            <select data-cf="metric">
              ${["M2", "M2.5", "M3", "M4", "M5", "M6", "M8"].map((m) => `<option value="${m}" ${cur.metric === m ? "selected" : ""}>${m}</option>`).join("")}
            </select>
          </label>
          <label class="cad-num-field">
            <span>${L("Tipo Cabeza", "Head Style")}</span>
            <select data-cf="head_type">
              <option value="through" ${cur.head_type === "through" ? "selected" : ""}>${L("Pasante", "Through")}</option>
              <option value="countersink" ${cur.head_type === "countersink" ? "selected" : ""}>${L("Avellanado 90°", "Countersink")}</option>
              <option value="counterbore" ${cur.head_type === "counterbore" ? "selected" : ""}>${L("Caja Cilíndrica", "Counterbore")}</option>
              <option value="hex_nut" ${cur.head_type === "hex_nut" ? "selected" : ""}>${L("Tuerca Hex", "Hex Nut Trap")}</option>
            </select>
          </label>
          ${numField("h", L("Largo H (mm)", "Length H"), cur.h, 1, 2, 180)}
        </div>`;
    } else if (cur.type === "text") {
      dimsHtml = `
        <div class="st-field" style="margin-bottom:6px">
          <input type="text" class="st-input" maxlength="16" value="${cur.text || "PRO"}" data-cf-str="text" />
        </div>
        <div class="cad-num-grid">
          ${numField("w", L("Ancho W", "Width W"), cur.w, 2, 10, 180)}
          ${numField("d", L("Alto Letra D", "Text D"), cur.d, 1, 6, 80)}
          ${numField("h", L("Relieve H", "Depth H"), cur.h, 0.4, 0.8, 20)}
        </div>`;
    } else if (cur.type === "sketch_feature") {
      const m3d = String(cur.mode_3d || "extrude").toLowerCase();
      const entCount = (cur.entities || []).length;
      const solidProfs = (cur.entities || []).filter((e) => String(e.role || "add").toLowerCase() !== "hole").length;
      const plane = String(cur.plane || "XY").toUpperCase();
      const modeFields =
        m3d === "sketch_only"
          ? `<div class="sk-mode-hint">🟦 ${L(`Boceto plano listo (${solidProfs} perfil(es)) · Haz clic en un perfil azul en el visor 3D o elige abajo qué operación 3D crear:`, `Flat 2D sketch ready (${solidProfs} profile(s)) · Click a blue profile in 3D or choose a 3D operation below:`)}</div>`
          : m3d === "revolve"
          ? `<div class="cad-num-grid">
               ${numField("revolve_deg", L("Ángulo Rev (°)", "Revolve Angle (°)"), cur.revolve_deg ?? 360, 15, 15, 360)}
               ${numField("offset_mm", L("Offset 2D (mm)", "2D Offset (mm)"), cur.offset_mm || 0, 0.5, -10, 20)}
             </div>
             <div class="sk-mode-hint">💡 ${L("Gira el perfil 2D alrededor del eje vertical azul (U = 0).", "Revolves the 2D profile around the vertical blue axis (U = 0).")}</div>`
          : m3d === "shell"
          ? `<div class="cad-num-grid">
               ${numField("h", L("Alto H (mm)", "Height H"), cur.h ?? 22, 1, 2, 220)}
               ${numField("wall_mm", L("Pared (mm)", "Wall (mm)"), cur.wall_mm ?? 2.6, 0.2, 1, 15)}
               ${numField("floor_mm", L("Piso (mm)", "Floor (mm)"), cur.floor_mm ?? 2.4, 0.2, 0.8, 25)}
               ${numField("offset_mm", L("Offset 2D", "2D Offset"), cur.offset_mm || 0, 0.5, -10, 20)}
             </div>`
          : m3d === "loft"
          ? `<div class="cad-num-grid">
               ${numField("h", L("Alto H (mm)", "Height H"), cur.h ?? 24, 1, 2, 220)}
               ${numField("top_scale", L("Escala Tapa", "Top Scale"), cur.top_scale ?? 0.65, 0.05, 0.2, 2.2)}
               ${numField("offset_mm", L("Offset 2D", "2D Offset"), cur.offset_mm || 0, 0.5, -10, 20)}
             </div>`
          : `<div class="cad-num-grid">
               ${numField("h", L("Extrusión H", "Extrude H"), cur.h ?? 10, 1, 1, 220)}
               ${numField("taper_deg", L("Ángulo Taper°", "Taper Angle°"), cur.taper_deg || 0, 1, -35, 35)}
               ${numField("chamfer_mm", L("Chaflán 45°", "45° Chamfer"), cur.chamfer_mm || 0, 0.2, 0, 12)}
               ${numField("offset_mm", L("Offset 2D", "2D Offset"), cur.offset_mm || 0, 0.5, -10, 20)}
             </div>`;

      dimsHtml = `
        <div class="cad-sketch-converter">
          <div class="cad-sk-conv-head">
            <div>
              <strong>✏️ ${m3d === "sketch_only" ? L("Boceto 2D (Sin extruir)", "2D Sketch (Un-extruded)") : L("Operación desde Boceto 2D", "2D Sketch Operation")}</strong>
              <small>${entCount} ${L("trazos", "entities")} · ${L("Plano", "Plane")} ${plane}</small>
            </div>
            <button type="button" id="btn-cad-edit-sketch" class="btn-confirm-go cad-edit-sk-btn">
              ✏️ ${L("Editar Boceto 2D", "Edit 2D Sketch")}
            </button>
          </div>

          <div class="cad-sec-lbl">${m3d === "sketch_only" ? L("🚀 Crear Operación 3D desde este Boceto:", "🚀 Create 3D Operation from Sketch:") : L("🔄 Operación 3D:", "🔄 3D Operation:")}</div>
          <div class="cad-mode3d-pills">
            <button type="button" class="${m3d === "extrude" ? "active" : ""}" data-set-mode3d="extrude">⬆️ ${L("Extruir", "Extrude")}</button>
            <button type="button" class="${m3d === "revolve" ? "active" : ""}" data-set-mode3d="revolve">🔄 ${L("Revolución", "Revolve")}</button>
            <button type="button" class="${m3d === "shell" ? "active" : ""}" data-set-mode3d="shell">📦 ${L("Carcasa", "Shell")}</button>
            <button type="button" class="${m3d === "loft" ? "active" : ""}" data-set-mode3d="loft">🔀 ${L("Loft", "Loft")}</button>
          </div>

          ${modeFields}

          ${
            m3d !== "revolve"
              ? `<div class="cad-num-grid" style="margin-top:6px">
                   <label class="cad-num-field">
                     <span>${L("Plano de Boceto", "Sketch Plane")}</span>
                     <select data-cf="plane">
                       <option value="XY" ${plane === "XY" ? "selected" : ""}>XY (${L("Planta / Top", "Top")})</option>
                       <option value="XZ" ${plane === "XZ" ? "selected" : ""}>XZ (${L("Frente / Front", "Front")})</option>
                       <option value="YZ" ${plane === "YZ" ? "selected" : ""}>YZ (${L("Perfil / Right", "Right")})</option>
                     </select>
                   </label>
                 </div>`
              : ""
          }
        </div>`;
    } else if (cur.type === "sketch") {
      dimsHtml = `
        <div class="cad-sketch-box">
          <div class="cad-sketch-head">
            <span>📋 ${L("Toca la rejilla (paso 5 mm) para dibujar tu perfil 2D:", "Tap grid (5mm snap) to plot your 2D profile:")}</span>
            <div style="display:flex;gap:4px">
              <button type="button" id="btn-sk-undo" class="st-tool-chip">↩️</button>
              <button type="button" id="btn-sk-clear" class="st-tool-chip">🧹</button>
            </div>
          </div>
          <canvas id="cad-sketch-canvas" width="220" height="220" class="cad-sketch-canvas"></canvas>
          <div class="cad-num-grid" style="margin-top:6px">
            ${numField("h", L("Extrusión H (mm)", "Extrude H (mm)"), cur.h, 1, 1, 200)}
          </div>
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
      <div class="cad-num-grid">
        ${numField("x", "X", cur.x, 1)}
        ${numField("y", "Y", cur.y, 1)}
        ${numField("z", "Z", cur.z, 1)}
      </div>
      <div class="cad-quick-row">
        <button type="button" id="btn-cad-center">🎯 ${L("Centrar XY", "Center XY")}</button>
        <button type="button" id="btn-cad-ground">⬇️ Z=0</button>
        <button type="button" id="btn-cad-mirror-x">🪞 ${L("Espejo X", "Mirror X")}</button>
        <button type="button" id="btn-cad-mirror-y">🪞 ${L("Espejo Y", "Mirror Y")}</button>
      </div>

      <div class="cad-sec-lbl">${L("🔄 Rotación (°)", "🔄 Rotation (°)")}</div>
      <div class="cad-num-grid">
        ${numField("rx", "RX°", cur.rx || 0, 15, -360, 360)}
        ${numField("ry", "RY°", cur.ry || 0, 15, -360, 360)}
        ${numField("rz", "RZ°", cur.rz || 0, 15, -360, 360)}
      </div>
      <div class="cad-quick-row">
        <button type="button" data-rot-step="rx">+90° X</button>
        <button type="button" data-rot-step="ry">+90° Y</button>
        <button type="button" data-rot-step="rz">+90° Z</button>
        <button type="button" id="btn-cad-rot-zero">0°</button>
      </div>

      <div class="cad-sec-lbl">${L("🔁 Matrices Fusion (Repetir Pieza/Barreno)", "🔁 Fusion Patterns (Repeat Feature)")}</div>
      <div class="cad-pattern-row">
        <input id="cad-pat-n" type="number" min="2" max="12" value="4" title="${L("Cantidad", "Count")}" />
        <button type="button" id="btn-cad-pat-circ">🔁 ${L("Circular", "Circular")}</button>
        <input id="cad-pat-step" type="number" min="4" max="120" value="20" title="${L("Paso mm", "Step mm")}" />
        <button type="button" id="btn-cad-pat-rect">▦ ${L("Grid 2×2", "2×2 Grid")}</button>
      </div>

      ${
        (cur.op || "join") === "join"
          ? `<div class="cad-spool-bar">
              <span>🎨 ${L("Color U1:", "U1 Spool:")}</span>
              ${[1, 2, 3, 4]
                .map(
                  (sp) =>
                    `<button type="button" class="mc-mini-spool ${(cur.spool || 1) === sp ? "active" : ""}" style="--sp:${spools[sp - 1]}" data-set-spool="${sp}">${sp}</button>`
                )
                .join("")}
              <label class="cad-smooth-lbl">
                <span>${L("Unión suave:", "Fillet blend:")}</span>
                <input type="number" step="0.5" min="0" max="5" value="${cur.smooth || 0}" data-cf="smooth" style="width:52px" />
              </label>
            </div>`
          : ""
      }
    `;

    // Bind Inspector controls
    const STR_SELECTS = new Set(["metric", "head_type", "plane", "mode_3d"]);
    inspEl.querySelectorAll("[data-cf]").forEach((inp) => {
      const handler = () => {
        const k = inp.dataset.cf;
        cur[k] = inp.tagName === "SELECT" && STR_SELECTS.has(k) ? inp.value : Number(inp.value);
        st.viewMode = "design";
        updateModeButtons();
        rebuildLive3DPrimitives();
      };
      inp.addEventListener("input", handler);
      inp.addEventListener("change", handler);
    });

    const btnEditSk = inspEl.querySelector("#btn-cad-edit-sketch");
    if (btnEditSk) {
      btnEditSk.addEventListener("click", () => openSketchEditorFor(cur, false));
    }
    inspEl.querySelectorAll("[data-set-mode3d]").forEach((b) => {
      b.addEventListener("click", () => {
        const nextMode = b.dataset.setMode3d;
        // Si es un boceto plano sin extruir (`sketch_only`), crea una NUEVA operación 3D en la Línea de Tiempo!
        if (String(cur.mode_3d || "").toLowerCase() === "sketch_only") {
          const pIdx = st.selectedProfile && st.selectedProfile.featureId === cur.id ? st.selectedProfile.profileIdx : -1;
          createOperationFromSketchProfile(cur, nextMode, "join", pIdx);
          return;
        }
        cur.mode_3d = nextMode;
        st.viewMode = "design";
        updateModeButtons();
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
      });
    });
    inspEl.querySelectorAll("[data-cf-str]").forEach((inp) => {
      inp.addEventListener("input", () => {
        cur[inp.dataset.cfStr] = inp.value;
        const rowName = treeEl.querySelector(`[data-tree-sel="${cur.id}"] .cad-tree-name`);
        if (rowName && inp.dataset.cfStr === "name") rowName.textContent = inp.value || cur.type;
      });
    });
    inspEl.querySelectorAll("[data-set-op]").forEach((b) => {
      b.addEventListener("click", () => {
        cur.op = b.dataset.setOp;
        st.viewMode = "design";
        updateModeButtons();
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
      });
    });
    inspEl.querySelectorAll("[data-set-spool]").forEach((b) => {
      b.addEventListener("click", () => {
        cur.spool = Number(b.dataset.setSpool);
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
      });
    });
    inspEl.querySelector("#btn-cad-center").addEventListener("click", () => {
      cur.x = 0; cur.y = 0;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-cad-ground").addEventListener("click", () => {
      cur.z = 0;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-cad-mirror-x").addEventListener("click", () => {
      const cp = deepClone(cur);
      cp.id = uid();
      cp.name = (cur.name || cur.type) + " (MirX)";
      cp.x = -(Number(cur.x) || 0);
      st.features.push(cp);
      st.selectedId = cp.id;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-cad-mirror-y").addEventListener("click", () => {
      const cp = deepClone(cur);
      cp.id = uid();
      cp.name = (cur.name || cur.type) + " (MirY)";
      cp.y = -(Number(cur.y) || 0);
      st.features.push(cp);
      st.selectedId = cp.id;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelectorAll("[data-rot-step]").forEach((b) => {
      b.addEventListener("click", () => {
        const ax = b.dataset.rotStep;
        cur[ax] = ((Number(cur[ax]) || 0) + 90) % 360;
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
      });
    });
    inspEl.querySelector("#btn-cad-rot-zero").addEventListener("click", () => {
      cur.rx = 0; cur.ry = 0; cur.rz = 0;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });

    // Matrices Fusion 360: Circular (alrededor del origen 0,0) y Rectangular (2x2 con paso mm)
    inspEl.querySelector("#btn-cad-pat-circ").addEventListener("click", () => {
      const n = Math.max(2, Math.min(12, Number(inspEl.querySelector("#cad-pat-n")?.value) || 4));
      const x0 = Number(cur.x) || 0;
      const y0 = Number(cur.y) || 0;
      for (let k = 1; k < n; k++) {
        const deg = (360 / n) * k;
        const rad = (deg * Math.PI) / 180;
        const cp = deepClone(cur);
        cp.id = uid();
        cp.name = `${cur.name || cur.type} (${k + 1}/${n})`;
        cp.x = Math.round((x0 * Math.cos(rad) - y0 * Math.sin(rad)) * 10) / 10;
        cp.y = Math.round((x0 * Math.sin(rad) + y0 * Math.cos(rad)) * 10) / 10;
        cp.rz = Math.round((((Number(cur.rz) || 0) + deg) % 360) * 10) / 10;
        st.features.push(cp);
      }
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      showToast(L(`🔁 Matriz Circular ×${n} creada`, `🔁 Created ${n}× Circular Pattern`), 2400);
    });
    inspEl.querySelector("#btn-cad-pat-rect").addEventListener("click", () => {
      const step = Math.max(4, Math.min(120, Number(inspEl.querySelector("#cad-pat-step")?.value) || 20));
      const offsets = [[step, 0], [0, step], [step, step]];
      offsets.forEach(([dx, dy], idx) => {
        const cp = deepClone(cur);
        cp.id = uid();
        cp.name = `${cur.name || cur.type} [G${idx + 2}]`;
        cp.x = Math.round(((Number(cur.x) || 0) + dx) * 10) / 10;
        cp.y = Math.round(((Number(cur.y) || 0) + dy) * 10) / 10;
        st.features.push(cp);
      });
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      showToast(L(`▦ Matriz Grid 2×2 (paso ${step} mm) creada`, `▦ Created 2×2 Grid Pattern (${step} mm step)`), 2400);
    });

    // Editor interactivo de Boceto 2D en mm
    if (cur.type === "sketch") {
      bindSketchPad(cur, inspEl);
    }
  }

  function bindSketchPad(cur, inspEl) {
    const cv = inspEl.querySelector("#cad-sketch-canvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const W = cv.width;
    const H = cv.height;
    const rangeMm = 80; // 0..80 mm

    function drawSketch() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      // Rejilla cada 5 mm
      ctx.strokeStyle = "#ece9f7";
      ctx.lineWidth = 1;
      for (let mm = 0; mm <= rangeMm; mm += 5) {
        const p = (mm / rangeMm) * W;
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(W, p); ctx.stroke();
      }
      const pts = cur.points || [];
      if (pts.length >= 2) {
        ctx.fillStyle = "rgba(132, 94, 247, 0.22)";
        ctx.strokeStyle = "#6340cf";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const sx = (p[0] / rangeMm) * W;
          const sy = H - (p[1] / rangeMm) * H;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        if (pts.length >= 3) ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      pts.forEach((p, idx) => {
        const sx = (p[0] / rangeMm) * W;
        const sy = H - (p[1] / rangeMm) * H;
        ctx.fillStyle = idx === 0 ? "#ff5d8f" : "#4f46e5";
        ctx.beginPath();
        ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    cv.addEventListener("pointerdown", (e) => {
      const rect = cv.getBoundingClientRect();
      const ux = (e.clientX - rect.left) / rect.width;
      const uy = 1 - (e.clientY - rect.top) / rect.height;
      const mmX = Math.max(0, Math.min(rangeMm, Math.round((ux * rangeMm) / 5) * 5));
      const mmY = Math.max(0, Math.min(rangeMm, Math.round((uy * rangeMm) / 5) * 5));
      if (!Array.isArray(cur.points)) cur.points = [];
      cur.points.push([mmX, mmY]);
      drawSketch();
      rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-sk-undo").addEventListener("click", () => {
      if (cur.points && cur.points.length) cur.points.pop();
      drawSketch();
      rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-sk-clear").addEventListener("click", () => {
      cur.points = [];
      drawSketch();
      rebuildLive3DPrimitives();
    });
    drawSketch();
  }

  // =========================================================================
  // CÁLCULO CSG REAL Y EXPORTACIÓN A MIASLICER
  // =========================================================================
  async function computeCsgPreview() {
    const btn = hostEl && hostEl.querySelector("#btn-cad-preview-csg");
    if (btn) btn.disabled = true;
    showToast(L("⚙️ Calculando operaciones booleanas 3D...", "⚙️ Computing exact 3D booleans..."), 2400);
    try {
      const res = await apiJson("/api/cad/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: st.projectName,
          features: getActiveTimelineFeatures(),
          quality: st.quality === "fine" ? "normal" : "draft",
          spool_colors: getSpoolColors(),
        }),
      });
      const resp = await fetch(res.preview_url, { cache: "no-store" });
      const buf = await resp.arrayBuffer();
      const geom = parseBinaryStlBuffer(buf);

      if (csgMesh) {
        scene.remove(csgMesh);
        csgMesh.geometry.dispose();
        csgMesh.material.dispose();
      }
      csgMesh = new THREE.Mesh(
        geom,
        new THREE.MeshStandardMaterial({
          color: 0x5c7cfa,
          roughness: 0.34,
          metalness: 0.08,
        })
      );
      scene.add(csgMesh);
      st.csgStats = res;
      st.viewMode = "csg";
      updateModeButtons();
      rebuildLive3DPrimitives();
      showToast(L("✅ ¡Sólido CSG calculado con medidas exactas!", "✅ Exact CSG solid computed!"), 2800);
    } catch (err) {
      showToast("⚠️ " + err.message, 4500);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function exportToMiaSlicer() {
    setBusy(
      true,
      L("📐 Construyendo pieza CAD 3D...", "📐 Building exact 3D CAD solid..."),
      L("Aplicando cortes booleanos, barrenos y medidas exactas en mm...", "Computing boolean cuts, metric holes & exact mm solid...")
    );
    try {
      const summary = await apiJson("/api/cad/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: st.projectName,
          features: getActiveTimelineFeatures(),
          quality: st.quality,
          printer_id: getPrinterId(),
          spool_colors: getSpoolColors(),
          lang: getLang(),
        }),
      });
      disposeViewport();
      await onSendToMiaSlicer(summary);
      showToast(
        L(`📐 ¡Pieza CAD "${st.projectName}" lista para imprimir!`, `📐 CAD part "${st.projectName}" ready to print!`),
        4000
      );
    } catch (err) {
      showToast("⚠️ " + err.message, 5000);
    } finally {
      setBusy(false);
    }
  }

  return {
    mount,
    unmount: () => {
      sketchEditor.unmount();
      disposeViewport();
    },
  };
}

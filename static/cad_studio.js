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
import { cadIcon } from "./cad_icons.js?v=22";
import { createFusionSketchEditor } from "./cad_sketch_editor.js?v=22";
import { CsgSolid, buildCleanCadEdgesGeometry } from "./cad_csg.js?v=28";

const METRIC_SPECS_JS = {
  M2:   { bore: 2.35, head_d: 4.2,  head_h: 2.2, nut_af: 4.35,  nut_h: 1.8 },
  M2_5: { bore: 2.85, head_d: 5.0,  head_h: 2.6, nut_af: 5.35,  nut_h: 2.2 },
  "M2.5": { bore: 2.85, head_d: 5.0, head_h: 2.6, nut_af: 5.35, nut_h: 2.2 },
  M3:   { bore: 3.35, head_d: 6.0,  head_h: 3.2, nut_af: 5.85,  nut_h: 2.6 },
  M4:   { bore: 4.40, head_d: 7.6,  head_h: 4.2, nut_af: 7.35,  nut_h: 3.4 },
  M5:   { bore: 5.45, head_d: 9.2,  head_h: 5.2, nut_af: 8.35,  nut_h: 4.2 },
  M6:   { bore: 6.50, head_d: 10.8, head_h: 6.2, nut_af: 10.40, nut_h: 5.2 },
  M8:   { bore: 8.55, head_d: 13.8, head_h: 8.2, nut_af: 13.45, nut_h: 6.8 },
};

// Apariencias Físicas de Estudio estilo Autodesk Fusion 360 (Atajo: A)
const F360_APPEARANCES = {
  steel:         { es: "Acero Satinado (Fusion)", en: "Satin Steel (Fusion)", hex: "#b2bac4", metalness: 0.46, roughness: 0.30, edgeHex: 0x1e293b },
  aluminum_blue: { es: "Aluminio Anodizado Azul", en: "Blue Anodized Alum.",  hex: "#3b82c4", metalness: 0.48, roughness: 0.28, edgeHex: 0x0f172a },
  brass:         { es: "Latón / Bronce Pulido",   en: "Polished Brass",       hex: "#d4a843", metalness: 0.62, roughness: 0.24, edgeHex: 0x292524 },
  titanium:      { es: "Titanio Oscuro",          en: "Dark Titanium",        hex: "#58616e", metalness: 0.56, roughness: 0.32, edgeHex: 0x0f172a },
  copper:        { es: "Cobre Maquinado",         en: "Machined Copper",      hex: "#c97653", metalness: 0.58, roughness: 0.26, edgeHex: 0x1c1917 },
  abs_white:     { es: "Plástico ABS Blanco",     en: "Matte White ABS",      hex: "#eaedf2", metalness: 0.05, roughness: 0.46, edgeHex: 0x334155 },
  carbon:        { es: "Carbono / Negro Mate",    en: "Matte Carbon",         hex: "#2f3640", metalness: 0.22, roughness: 0.40, edgeHex: 0x94a3b8 },
  acrylic:       { es: "Acrílico Translúcido",    en: "Clear Acrylic",        hex: "#7dd3fc", metalness: 0.12, roughness: 0.12, opacity: 0.46, edgeHex: 0x0284c7 },
  spool:         { es: "Colores Carretes U1",     en: "Printer Spool Colors", hex: null,      metalness: 0.14, roughness: 0.35, edgeHex: 0x1e293b },
};

// Entornos de Iluminación de Estudio estilo Autodesk Fusion 360
const F360_ENVIRONMENTS = {
  photobooth:    { es: "Photo Booth (Gris Fusion)", en: "Photo Booth (Fusion Gray)", dark: false },
  tranquil_blue: { es: "Azul Tranquilo (Clásico)",  en: "Tranquil Blue (Classic)",   dark: false },
  dark_sky:      { es: "Cielo Oscuro (Dark CAD)",   en: "Dark Sky (Dark CAD)",       dark: true },
  infinity_pool: { es: "Blanco Infinito",           en: "Infinity Pool (White)",     dark: false },
};

function uid(pref = "f") {
  return `${pref}_${Math.random().toString(36).slice(2, 8)}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Desplaza hacia adentro (inset > 0) cualquier polígono 2D cerrado manteniendo aristas paralelas
 * y evitando picos en esquinas agudas (para Vaciado / Shell exacto sobre polígonos y polilíneas).
 */
function insetPolygonPoints(pts, insetMm) {
  if (!pts || pts.length < 3 || insetMm <= 0.05) return null;
  const clean = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.05) clean.push(a);
  }
  if (clean.length < 3) return null;
  const ccw = signedPolyArea(clean) >= 0 ? clean : clean.slice().reverse();
  const n = ccw.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n];
    const cur = ccw[i];
    const next = ccw[(i + 1) % n];
    const e1x = cur[0] - prev[0], e1y = cur[1] - prev[1];
    const e2x = next[0] - cur[0], e2y = next[1] - cur[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    // Normal interior para polígono CCW: (-ey, ex) / len
    const n1x = -e1y / l1, n1y = e1x / l1;
    const n2x = -e2y / l2, n2y = e2x / l2;
    let bx = n1x + n2x, by = n1y + n2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-4) {
      out.push([cur[0] + n1x * insetMm, cur[1] + n1y * insetMm]);
    } else {
      bx /= bl; by /= bl;
      const denom = Math.max(0.45, bx * n1x + by * n1y);
      const dist = Math.min(insetMm * 2.0, insetMm / denom);
      out.push([cur[0] + bx * dist, cur[1] + by * dist]);
    }
  }
  return signedPolyArea(out) > 1.0 ? out : null;
}

/**
 * Limita el chaflán/empalme 3D para que ExtrudeGeometry con bevelOffset negativo
 * jamás invierta esquinas agudas ni genere picos distorsionados en polígonos.
 */
function computeSafeBevelForPoly(pts, requestedBev, extH) {
  if (!pts || pts.length < 3 || requestedBev <= 0.12) return 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
  }
  const minSpan = Math.min(maxX - minX, maxY - minY);
  const maxAllowed = Math.min(extH * 0.36, minSpan * 0.22);
  if (maxAllowed < 0.2) return 0;
  return Math.max(0, Math.min(requestedBev, maxAllowed));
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
 * Extrae los lazos de frontera exactos (polígonos cerrados) de una cara plana 3D
 * (maneja correctamente uniones en T generadas por cortes booleanos CSG).
 */
function extractPlanarFaceBoundaryLoops(cadTris, plane, centerCad) {
  const project = (p) => {
    if (plane === "XY") return [p[0] - centerCad.x, p[1] - centerCad.y];
    if (plane === "XZ") return [p[0] - centerCad.x, p[2] - centerCad.z];
    return [p[1] - centerCad.y, p[2] - centerCad.z];
  };
  const qKey = (p) => `${Math.round(p[0] * 50)}_${Math.round(p[1] * 50)}`;

  // 1) Normalizar todos los triángulos proyectados a CCW 2D y recolectar vértices únicos
  const vertCoords = new Map();
  const normTris = [];
  for (const tri of cadTris) {
    const p2 = tri.map(project);
    const area2 =
      (p2[1][0] - p2[0][0]) * (p2[2][1] - p2[0][1]) -
      (p2[1][1] - p2[0][1]) * (p2[2][0] - p2[0][0]);
    if (Math.abs(area2) < 1e-4) continue;
    const ordered = area2 > 0 ? p2 : [p2[0], p2[2], p2[1]];
    const keys = ordered.map((pt) => {
      const k = qKey(pt);
      if (!vertCoords.has(k)) vertCoords.set(k, pt);
      return k;
    });
    if (keys[0] === keys[1] || keys[1] === keys[2] || keys[2] === keys[0]) continue;
    normTris.push(keys);
  }
  if (!normTris.length) return [];

  const allVerts = [];
  for (const [k, pt] of vertCoords.entries()) allVerts.push({ k, x: pt[0], y: pt[1] });

  // 2) Dividir aristas en cualquier vértice colineal (resuelve T-junctions de CSG) y cancelar medias-aristas opuestas
  const dirCounts = new Map();
  const addHalfEdge = (ka, kb) => {
    if (ka === kb) return;
    const rev = `${kb}>${ka}`;
    const rc = dirCounts.get(rev) || 0;
    if (rc > 0) {
      if (rc === 1) dirCounts.delete(rev);
      else dirCounts.set(rev, rc - 1);
    } else {
      const fwd = `${ka}>${kb}`;
      dirCounts.set(fwd, (dirCounts.get(fwd) || 0) + 1);
    }
  };

  for (const keys of normTris) {
    for (let i = 0; i < 3; i++) {
      const ka = keys[i], kb = keys[(i + 1) % 3];
      const a = vertCoords.get(ka), b = vertCoords.get(kb);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-8) continue;
      const len = Math.sqrt(len2);
      const minX = Math.min(a[0], b[0]) - 0.05, maxX = Math.max(a[0], b[0]) + 0.05;
      const minY = Math.min(a[1], b[1]) - 0.05, maxY = Math.max(a[1], b[1]) + 0.05;
      const splits = [];
      for (let vi = 0; vi < allVerts.length; vi++) {
        const v = allVerts[vi];
        if (v.k === ka || v.k === kb) continue;
        if (v.x < minX || v.x > maxX || v.y < minY || v.y > maxY) continue;
        const vx = v.x - a[0], vy = v.y - a[1];
        const t = (vx * dx + vy * dy) / len2;
        if (t <= 1e-4 || t >= 1 - 1e-4) continue;
        const perp = Math.abs(vx * dy - vy * dx) / len;
        if (perp < 0.04) splits.push({ k: v.k, t });
      }
      if (!splits.length) {
        addHalfEdge(ka, kb);
      } else {
        splits.sort((u, v) => u.t - v.t);
        let prevK = ka;
        for (let si = 0; si < splits.length; si++) {
          addHalfEdge(prevK, splits[si].k);
          prevK = splits[si].k;
        }
        addHalfEdge(prevK, kb);
      }
    }
  }

  // 3) Encadenar medias-aristas frontera dirigidas en lazos cerrados limpios
  const outAdj = new Map();
  for (const [edgeKey, cnt] of dirCounts.entries()) {
    if (cnt <= 0) continue;
    const sep = edgeKey.indexOf(">");
    const ka = edgeKey.slice(0, sep), kb = edgeKey.slice(sep + 1);
    if (!outAdj.has(ka)) outAdj.set(ka, []);
    for (let c = 0; c < cnt; c++) outAdj.get(ka).push({ to: kb, used: false });
  }

  const loops = [];
  for (const [startK, list] of outAdj.entries()) {
    for (const firstEdge of list) {
      if (firstEdge.used) continue;
      firstEdge.used = true;
      const chain = [vertCoords.get(startK)];
      let cur = firstEdge.to, guard = 0;
      while (cur !== startK && guard++ < 800) {
        chain.push(vertCoords.get(cur));
        const nextList = outAdj.get(cur) || [];
        const nextEdge = nextList.find((e) => !e.used);
        if (!nextEdge) break;
        nextEdge.used = true;
        cur = nextEdge.to;
      }
      if (cur === startK && chain.length >= 3) {
        // Simplificar vértices colineales consecutivos
        const simp = [];
        const n = chain.length;
        for (let i = 0; i < n; i++) {
          const p0 = chain[(i - 1 + n) % n], p1 = chain[i], p2 = chain[(i + 1) % n];
          const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1];
          const e2x = p2[0] - p1[0], e2y = p2[1] - p1[1];
          const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y);
          if (l1 < 1e-4 || l2 < 1e-4) continue;
          const cross = Math.abs(e1x * e2y - e1y * e2x) / (l1 * l2);
          const dot = (e1x * e2x + e1y * e2y) / (l1 * l2);
          if (cross < 1e-3 && dot > 0) continue;
          simp.push(p1);
        }
        const finalPts = simp.length >= 3 ? simp : chain;
        const area = Math.abs(signedPolyArea(finalPts));
        if (area > 1.0) {
          loops.push({
            points: finalPts.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
            area,
          });
        }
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
  onSwitchToSolidCraft,
  onSendToMiaSlicer,
}) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);
  const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

  const st = {
    projectName: "",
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
    selectedProfiles: [],
    multiSelectMode: false,
    rollbackIndex: null,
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

    // Configuración de Visualización Fusion 360 (Estilos Visuales, Rayos X, Apariencia, Entorno, Cámara)
    visualStyle: "shaded_edges", // "shaded_edges" | "shaded" | "xray" | "shaded_hidden" | "wireframe"
    appearance: "steel",         // clave de F360_APPEARANCES ("steel" por defecto como Fusion 360!)
    environment: "photobooth",   // "photobooth" | "tranquil_blue" | "dark_sky" | "infinity_pool"
    showGrid: true,
    cameraOrtho: false,
    openDockPop: null,           // null | "appear" | "env"

    // Diálogo flotante de operación en vivo estilo Fusion 360 (Extruir, Fillet, Shell, Barreno, etc.)
    opDialog: null,

    // Historial global 3D (Ctrl+Z / Ctrl+Y)
    undo3D: [],
    redo3D: [],
  };

  let playTimer = null;
  let key3DHandler = null;
  let isArrowDragging = false;
  let hoveredArrowTag = null;
  let arrowVisualMap = new Map();
  let csgCache = null;            // { sig, solid, groups, stats }
  let baseEditCsgCache = null;    // { sig, groups } para edición 60 FPS sin recalcular el sólido base
  let intersectBaseCache = null;  // { sig, solid } caché ligero solo para detección de intersección con cuerpos previos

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

  function getGroupFeaturesFor(feat) {
    if (!feat) return [];
    if (feat.group_id) {
      const grp = st.features.filter((x) => x.group_id === feat.group_id);
      if (grp.length) return grp;
    }
    return [feat];
  }

  /**
   * Agrupa características consecutivas con el mismo `group_id` en UN SOLO registro de la Línea de Tiempo
   * (ej. Extruir o Cortar 3 caras a la vez aparece como 1 solo icono limpio `×3` estilo Fusion 360!).
   */
  function buildTimelineEntries(list = st.features) {
    const entries = [];
    let i = 0;
    while (i < list.length) {
      const f = list[i];
      const gid = f.group_id || null;
      const startIdx = i;
      const feats = [f];
      i++;
      if (gid) {
        while (i < list.length && list[i].group_id === gid) {
          feats.push(list[i]);
          i++;
        }
      }
      entries.push({
        key: gid || f.id,
        groupId: gid,
        features: feats,
        lead: feats[0],
        startIdx,
        endIdx: i,
      });
    }
    return entries;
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
    st.selectedProfiles = [];
    st.multiSelectMode = false;
    st.pickingSketchPlane = false;
    st.csgStats = null;
  }

  function featureHeight(f) {
    if (f.type === "sphere") return Number(f.diam) || 20;
    if (f.type === "torus") return Math.max(2, Number(f.tube_diam) || 8);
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
    } else if (f.type === "torus") {
      w = d = Number(f.major_diam) || 32;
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

    // Construir mallas Three.js 3D REALES (con cortes booleanos exactos ya tallados!) para el modo Boceto!
    const meshes3D = [];
    const activeAll = getActiveTimelineFeatures();
    const otherSolids = activeAll.filter(
      (f) => f.id !== sketchFeat.id && f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
    );
    if (otherSolids.length) {
      const evaluated = evaluateExactSolidGroups(otherSolids, false);
      for (const grp of evaluated.groups) {
        const mesh = buildFusionStyledSolidMesh(grp.geometry.clone(), grp.representativeFeat, {
          isSelected: false,
          op: "join",
        });
        mesh.userData = { featureId: grp.representativeFeat?.id || null };
        meshes3D.push(mesh);
      }
    }
    const selfSolid = activeAll.find(
      (f) => f.id === sketchFeat.id && f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
    );
    if (selfSolid) {
      const geom = createThreeGeometryForFeature(selfSolid);
      const mesh = buildFusionStyledSolidMesh(geom, selfSolid, {
        isSelected: false,
        op: selfSolid.op || "join",
        forceTranslucent: true,
      });
      mesh.applyMatrix4(computeFeatureWorldMatrix(selfSolid));
      mesh.userData = { featureId: selfSolid.id, name: selfSolid.name || selfSolid.type };
      meshes3D.push(mesh);
    }

    return {
      bodies,
      meshes3D,
      environment: st.environment,
      visualStyle: st.visualStyle,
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
    st.selectedProfiles = [];
    st.multiSelectMode = false;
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
  let gridAxesGroup = null;
  let originPlanesGroup = null;
  let constructPlanesGroup = null;
  let extrudeArrowGroup = null;
  let cutOutlineGroup = null;
  let measureGroup = null;
  let selectionHighlightGroup = null;
  let hoverFaceGroup = null;
  let solidGroup = null;
  let sectionPlane = null;
  const pickMeshes = [];
  const planePickMeshes = [];
  const arrowPickMeshes = [];

  function resolveBodyAppearance(feat = null) {
    const spools = getSpoolColors() || ["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"];
    const key = (feat && feat.appearance && F360_APPEARANCES[feat.appearance]) ? feat.appearance : (st.appearance || "steel");
    const spec = F360_APPEARANCES[key] || F360_APPEARANCES.steel;
    if (key === "spool" || !spec.hex) {
      const spIdx = Math.max(0, Math.min(3, (Number(feat?.spool) || 1) - 1));
      return { ...spec, hex: spools[spIdx] || "#4EA8DE" };
    }
    return spec;
  }

  /**
   * Construye o actualiza una malla sólida con el Material Físico y Estilo Visual oficial de Fusion 360:
   * - shaded_edges: Sombreado metálico de estudio + aristas CAD oscuras nítidas
   * - shaded: Solo sombreado suave sin líneas de arista
   * - xray: Modo Rayos X translúcido con aristas exteriores + aristas internas/ocultas visibles a través del sólido!
   * - shaded_hidden: Sólido opaco + aristas ocultas interiores tenues visibles!
   * - wireframe: Estructura alámbrica completa (conservando clic en caras y aristas!)
   */
  function applyFusionVisualStyleToMesh(mesh, feat = null, opts = {}) {
    if (!mesh || !mesh.geometry) return mesh;
    const { isSelected = false, op = "join", forceTranslucent = false, edgeGeometry = null, cutGhostBase = false } = opts;
    const getCleanEdges = (angle = 22) =>
      edgeGeometry ? edgeGeometry.clone() : buildCleanCadEdgesGeometry(THREE, mesh.geometry, angle);
    const vs = st.visualStyle || "shaded_edges";
    const isDark = !!F360_ENVIRONMENTS[st.environment]?.dark;
    const spec = resolveBodyAppearance(feat);

    // Limpiar aristas hijas previas
    while (mesh.children.length) {
      const ch = mesh.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
    if (mesh.material) mesh.material.dispose();

    if (op === "cut") {
      mesh.material = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: isSelected ? 0.44 : 0.34,
        roughness: 0.28,
        metalness: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      mesh.renderOrder = 3;
      // Capa interna Rayos X del corte: permite ver EXACTAMENTE hasta dónde penetra dentro del sólido!
      const xrayFill = new THREE.Mesh(
        mesh.geometry.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xff2d55,
          transparent: true,
          opacity: 0.20,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      xrayFill.renderOrder = 4;
      mesh.add(xrayFill);
      const cutEdges = getCleanEdges(22);
      const frontCutLines = new THREE.LineSegments(
        cutEdges,
        new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.96, depthTest: true })
      );
      frontCutLines.renderOrder = 5;
      mesh.add(frontCutLines);
      // Contorno interno visible a través del sólido para ver el fondo/límite exacto del corte
      const xrayCutLines = new THREE.LineSegments(
        cutEdges.clone(),
        new THREE.LineBasicMaterial({ color: 0xff2d55, transparent: true, opacity: 0.72, depthTest: false })
      );
      xrayCutLines.renderOrder = 6;
      mesh.add(xrayCutLines);
      return mesh;
    }

    if (op === "intersect") {
      mesh.material = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: isSelected ? 0.52 : 0.36,
        roughness: 0.30,
        metalness: 0.12,
        depthWrite: false,
      });
      mesh.add(
        new THREE.LineSegments(
          getCleanEdges(22),
          new THREE.LineBasicMaterial({ color: 0xd97706 })
        )
      );
      return mesh;
    }

    const baseColor = new THREE.Color(spec.hex);
    if (vs === "wireframe") {
      // Superficie casi invisible pero raycasteable para seguir seleccionando caras/aristas en Alámbrico!
      mesh.material = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.02,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const wfEdges = new THREE.LineSegments(
        getCleanEdges(20),
        new THREE.LineBasicMaterial({
          color: isSelected ? 0x0696d7 : isDark ? 0xe2e8f0 : 0x0f172a,
          transparent: true,
          opacity: 0.88,
          depthTest: false,
        })
      );
      wfEdges.renderOrder = 2;
      mesh.add(wfEdges);
      return mesh;
    }

    if (vs === "xray" || forceTranslucent) {
      mesh.material = new THREE.MeshPhysicalMaterial
        ? new THREE.MeshStandardMaterial({
            color: baseColor,
            metalness: Math.min(0.32, spec.metalness),
            roughness: 0.24,
            transparent: true,
            opacity: vs === "xray" ? 0.35 : 0.38,
            depthWrite: false,
            side: THREE.DoubleSide,
            emissive: isSelected ? new THREE.Color(0x0696d7) : new THREE.Color(0x000000),
            emissiveIntensity: isSelected ? 0.14 : 0.0,
          })
        : new THREE.MeshStandardMaterial({
            color: baseColor,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
      const edgeGeom = getCleanEdges(22);
      // Aristas frontales nítidas
      mesh.add(
        new THREE.LineSegments(
          edgeGeom,
          new THREE.LineBasicMaterial({
            color: isSelected ? 0x0696d7 : isDark ? 0xbae6fd : 0x0f172a,
            transparent: true,
            opacity: 0.88,
            depthTest: true,
          })
        )
      );
      // Aristas internas/traseras Rayos X visibles a través del cuerpo!
      const innerEdges = new THREE.LineSegments(
        edgeGeom.clone(),
        new THREE.LineBasicMaterial({
          color: isDark ? 0x38bdf8 : 0x0284c7,
          transparent: true,
          opacity: 0.36,
          depthTest: false,
        })
      );
      innerEdges.renderOrder = 2;
      mesh.add(innerEdges);
      return mesh;
    }

    // Sólido opaco o acrílico (shaded_edges, shaded, shaded_hidden)
    // Durante un corte activo (cutGhostBase), hacer la pieza base semitransparente para ver claramente hasta dónde llega el corte!
    const isTranslucentMat = cutGhostBase || (spec.opacity ?? 1.0) < 0.99;
    const matOpacity = cutGhostBase ? Math.min(spec.opacity ?? 1.0, 0.58) : (spec.opacity ?? 1.0);
    mesh.material = new THREE.MeshStandardMaterial({
      color: baseColor,
      metalness: cutGhostBase ? Math.min(0.28, spec.metalness) : spec.metalness,
      roughness: spec.roughness,
      transparent: isTranslucentMat,
      opacity: matOpacity,
      depthWrite: cutGhostBase ? true : !isTranslucentMat,
      emissive: isSelected ? new THREE.Color(0x0696d7) : new THREE.Color(0x000000),
      emissiveIntensity: isSelected ? 0.13 : 0.0,
    });

    if (vs === "shaded_edges" || vs === "shaded_hidden" || isSelected || cutGhostBase) {
      const edgeGeom = getCleanEdges(22);
      mesh.add(
        new THREE.LineSegments(
          edgeGeom,
          new THREE.LineBasicMaterial({
            color: isSelected ? 0x0696d7 : isDark ? 0xcbd5e1 : spec.edgeHex,
            transparent: true,
            opacity: isSelected ? 0.96 : 0.84,
            depthTest: true,
          })
        )
      );
      if (vs === "shaded_hidden" || cutGhostBase) {
        const hiddenLines = new THREE.LineSegments(
          edgeGeom.clone(),
          new THREE.LineBasicMaterial({
            color: isDark ? 0x38bdf8 : 0x475569,
            transparent: true,
            opacity: cutGhostBase ? 0.25 : 0.28,
            depthTest: false,
          })
        );
        hiddenLines.renderOrder = 2;
        mesh.add(hiddenLines);
      }
    }
    return mesh;
  }

  function buildFusionStyledSolidMesh(geom, feat = null, opts = {}) {
    const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
    return applyFusionVisualStyleToMesh(mesh, feat, opts);
  }

  function rebuildFusionGroundGrid() {
    clearGroup(gridAxesGroup);
    if (!gridAxesGroup || !st.showGrid) return;
    const isDark = !!F360_ENVIRONMENTS[st.environment]?.dark;
    // Sub-rejilla fina cada 2 mm (200x200 mm = 100 divisiones)
    const minorGrid = new THREE.GridHelper(200, 100, isDark ? 0x2a3647 : 0xd5dce6, isDark ? 0x222c3a : 0xdfe5ee);
    minorGrid.position.y = -0.04;
    if (Array.isArray(minorGrid.material)) {
      minorGrid.material.forEach((m) => { m.transparent = true; m.opacity = isDark ? 0.45 : 0.55; });
    }
    gridAxesGroup.add(minorGrid);

    // Rejilla principal cada 10 mm (200x200 mm = 20 divisiones) estilo Fusion 360
    const majorGrid = new THREE.GridHelper(200, 20, isDark ? 0x4b5e78 : 0x9aa5b6, isDark ? 0x38475c : 0xb2bccb);
    majorGrid.position.y = -0.01;
    if (Array.isArray(majorGrid.material)) {
      majorGrid.material.forEach((m) => { m.transparent = true; m.opacity = isDark ? 0.65 : 0.72; });
    }
    gridAxesGroup.add(majorGrid);

    // Ejes centrales de referencia estilo Fusion 360: Rojo = X, Verde = Y (-Z Three), Azul = Z (+Y Three)
    const mkLine = (p1, p2, colHex, op = 0.85) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...p1), new THREE.Vector3(...p2)]);
      return new THREE.Line(g, new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: op }));
    };
    gridAxesGroup.add(mkLine([-100, 0.03, 0], [100, 0.03, 0], 0xe03131, 0.85)); // Eje X Rojo
    gridAxesGroup.add(mkLine([0, 0.03, -100], [0, 0.03, 100], 0x2f9e44, 0.85));  // Eje Y Verde
    if (st.showOrigin) {
      gridAxesGroup.add(mkLine([0, 0, 0], [0, 48, 0], 0x1971c2, 0.80));          // Eje Z Azul
    }
  }

  function applyViewportEnvironment() {
    const wrap = hostEl?.querySelector("#cad-stage-wrap");
    if (wrap) {
      wrap.dataset.env = st.environment || "photobooth";
    }
    rebuildFusionGroundGrid();
  }

  function clearFaceHighlight() {
    clearGroup(selectionHighlightGroup);
  }

  function clearAll3DSelection() {
    st.selectedFaces = [];
    st.selectedEdges = [];
    st.selectedFace = null;
    st.selectedProfile = null;
    st.selectedProfiles = [];
    st.multiSelectMode = false;
    clearFaceHighlight();
  }

  function renderHoverFacePreview(hlVerts = null, colorHex = 0x10b981) {
    clearGroup(hoverFaceGroup);
    if (!hoverFaceGroup || !hlVerts || hlVerts.length < 9) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(hlVerts, 3));
    g.computeVertexNormals();
    const fill = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
    );
    fill.renderOrder = 7;
    const lines = new THREE.LineSegments(
      buildCleanCadEdgesGeometry(THREE, g, 20),
      new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95, depthTest: false })
    );
    lines.renderOrder = 8;
    hoverFaceGroup.add(fill, lines);
  }

  function rebuildSelectionHighlights() {
    clearGroup(selectionHighlightGroup);
    if (!selectionHighlightGroup) return;
    // 0) Si hay una cara destino fijada en "Hasta Objeto" durante Extrusión/Corte, resaltarla en verde esmeralda!
    if (st.opDialog && st.opDialog.kind === "extrude" && st.extentTargetHighlight && st.extentTargetHighlight.length >= 9) {
      const tg = new THREE.BufferGeometry();
      tg.setAttribute("position", new THREE.Float32BufferAttribute(st.extentTargetHighlight, 3));
      tg.computeVertexNormals();
      const tFill = new THREE.Mesh(
        tg,
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
      );
      tFill.renderOrder = 6;
      const tLines = new THREE.LineSegments(
        buildCleanCadEdgesGeometry(THREE, tg, 20),
        new THREE.LineBasicMaterial({ color: 0x059669, transparent: true, opacity: 0.96, depthTest: false })
      );
      tLines.renderOrder = 7;
      selectionHighlightGroup.add(tFill, tLines);
    }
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
        new THREE.LineSegments(buildCleanCadEdgesGeometry(THREE, hlGeom, 20), new THREE.LineBasicMaterial({ color: 0x38bdf8 }))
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
    designGroup = null; gridAxesGroup = null; originPlanesGroup = null; constructPlanesGroup = null;
    extrudeArrowGroup = null; cutOutlineGroup = null; measureGroup = null; selectionHighlightGroup = null; hoverFaceGroup = null; solidGroup = null;
    hoveredArrowTag = null; arrowVisualMap.clear(); intersectBaseCache = null;
  }

  async function ensureTemplatesLoaded() {
    if (st.initialized) return;
    try {
      const data = await apiJson("/api/cad/templates");
      st.templates = data.templates || {};
      st.projects = data.projects || [];
      if (!st.projectName) {
        st.projectName = L("Nueva_Pieza_3D", "New_Part_3D");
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
    if (type === "torus") return { ...base, name: L(`Toroide ${count}`, `Torus ${count}`), major_diam: 32, tube_diam: 8 };
    if (type === "cone") return { ...base, name: L(`Cono ${count}`, `Cone ${count}`), bottom_diam: 24, top_diam: 10, h: 18 };
    if (type === "sphere") return { ...base, name: L(`Esfera ${count}`, `Sphere ${count}`), diam: 20 };
    if (type === "wedge") return { ...base, name: L(`Cuña ${count}`, `Wedge ${count}`), w: 8, d: 24, h: 24 };
    if (type === "screw_hole") return { ...base, name: L(`Barreno M4 #${count}`, `M4 Hole #${count}`), metric: "M4", head_type: "countersink", h: 18, z: -3 };
    if (type === "text") return { ...base, name: L(`Texto ${count}`, `Text ${count}`), text: "PRO", w: 36, d: 12, h: 1.8, z: 6, spool: 2 };
    if (type === "sketch_feature") {
      return {
        ...base, name: L(`Boceto ${count}`, `Sketch ${count}`),
        plane: "XY", mode_3d: "sketch_only", extent_type: "distance", ext_dir: "normal", sym_mode: "half", symmetric: false,
        h: 10, base_dist: 10, dist2: 5, taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0, revolve_deg: 360, wall_mm: 2.6, floor_mm: 2.4, top_scale: 0.65, entities: [],
      };
    }
    return base;
  }

  function makeRoundedRectShape(w, d, r) {
    const hw = w * 0.5, hd = d * 0.5;
    const rc = Math.max(0, Math.min(r, hw - 0.1, hd - 0.1));
    const sh = new THREE.Shape();
    if (rc < 0.15) {
      sh.moveTo(-hw, -hd); sh.lineTo(hw, -hd); sh.lineTo(hw, hd); sh.lineTo(-hw, hd); sh.closePath();
      return sh;
    }
    sh.moveTo(-hw + rc, -hd); sh.lineTo(hw - rc, -hd); sh.absarc(hw - rc, -hd + rc, rc, -Math.PI / 2, 0, false);
    sh.lineTo(hw, hd - rc); sh.absarc(hw - rc, hd - rc, rc, 0, Math.PI / 2, false);
    sh.lineTo(-hw + rc, hd); sh.absarc(-hw + rc, hd - rc, rc, Math.PI / 2, Math.PI, false);
    sh.lineTo(-hw, -hd + rc); sh.absarc(-hw + rc, -hd + rc, rc, Math.PI, Math.PI * 1.5, false);
    return sh;
  }

  function createThreeGeometryForFeature(f) {
    const h = Math.max(0.5, featureHeight(f));
    const edgeFil = Math.max(0, Math.min(h * 0.42, Number(f.edge_fillet_mm) || 0));
    const edgeChm = Math.max(0, Math.min(h * 0.42, Number(f.chamfer_mm) || 0));
    const shellWall = Math.max(0, Number(f.shell_wall_mm) || 0);
    const shellFloor = Math.max(0.8, Number(f.shell_floor_mm) || shellWall || 2.4);

    if (f.type === "box") {
      const w = Math.max(1, Number(f.w) || 30), d = Math.max(1, Number(f.d) || 30);
      const r = Math.max(0, Math.min(Number(f.fillet) || 0, w * 0.45, d * 0.45));
      if (shellWall > 0.4 && w > shellWall * 2.4 && d > shellWall * 2.4 && h > shellFloor + 0.6) {
        const outerG = r > 0.2
          ? (() => {
              const g = new THREE.ExtrudeGeometry(makeRoundedRectShape(w, d, r), { depth: h, bevelEnabled: false, curveSegments: 8 });
              g.translate(0, 0, -h * 0.5); g.rotateX(-Math.PI / 2); return g;
            })()
          : new THREE.BoxGeometry(w, h, d);
        const iw = w - shellWall * 2, id = d - shellWall * 2, ir = Math.max(0, r - shellWall);
        const cavH = Math.max(0.6, h - shellFloor + 0.6);
        const cavG = ir > 0.2
          ? (() => {
              const g = new THREE.ExtrudeGeometry(makeRoundedRectShape(iw, id, ir), { depth: cavH, bevelEnabled: false, curveSegments: 8 });
              g.translate(0, 0, -cavH * 0.5); g.rotateX(-Math.PI / 2); return g;
            })()
          : new THREE.BoxGeometry(iw, cavH, id);
        cavG.translate(0, -h * 0.5 + shellFloor + cavH * 0.5, 0);
        const sOut = CsgSolid.fromBufferGeometry(outerG, {});
        const sCav = CsgSolid.fromBufferGeometry(cavG, {});
        outerG.dispose(); cavG.dispose();
        const res = sOut.subtract(sCav).toMaterialGroups(THREE);
        if (res.length) return res[0].geometry;
      }
      const bev = Math.min(w * 0.22, d * 0.22, h * 0.36, edgeFil > 0.15 ? edgeFil : edgeChm > 0.15 ? edgeChm : 0);
      if (r > 0.2 || bev > 0.15) {
        const sh = makeRoundedRectShape(Math.max(1, w - bev * 2), Math.max(1, d - bev * 2), Math.max(0, r - bev));
        const depthUse = bev > 0.15 ? Math.max(0.4, h - bev * 2) : h;
        const g = new THREE.ExtrudeGeometry(sh, {
          depth: depthUse, bevelEnabled: bev > 0.15, bevelThickness: bev, bevelSize: bev,
          bevelSegments: edgeFil > 0.15 ? 3 : 1, curveSegments: 8,
        });
        g.translate(0, 0, -depthUse * 0.5); g.rotateX(-Math.PI / 2); return g;
      }
      return new THREE.BoxGeometry(w, h, d);
    }
    if (f.type === "cylinder") {
      const r = Math.max(0.5, (Number(f.diam) || 20) * 0.5);
      const sides = Number(f.sides) >= 3 ? Number(f.sides) : 28;
      const rad = Number(f.sides) >= 3 ? r / Math.cos(Math.PI / sides) : r;
      if (shellWall > 0.4 && rad > shellWall * 1.3 && h > shellFloor + 0.6) {
        const ri = Math.max(0.3, rad - shellWall);
        const fl = Math.min(h - 0.5, shellFloor);
        const prof = [
          new THREE.Vector2(0, -h * 0.5),
          new THREE.Vector2(rad, -h * 0.5),
          new THREE.Vector2(rad, h * 0.5),
          new THREE.Vector2(ri, h * 0.5),
          new THREE.Vector2(ri, -h * 0.5 + fl),
          new THREE.Vector2(0, -h * 0.5 + fl),
        ];
        return new THREE.LatheGeometry(prof, sides);
      }
      const bev = Math.min(rad * 0.40, h * 0.38, edgeFil > 0.15 ? edgeFil : edgeChm);
      if (bev > 0.15) {
        const prof = [new THREE.Vector2(0, -h * 0.5)];
        if (edgeFil > 0.15) {
          for (let i = 0; i <= 4; i++) {
            const a = -Math.PI / 2 + (Math.PI / 2) * (i / 4);
            prof.push(new THREE.Vector2(rad - bev + bev * Math.cos(a), -h * 0.5 + bev + bev * Math.sin(a)));
          }
          for (let i = 0; i <= 4; i++) {
            const a = (Math.PI / 2) * (i / 4);
            prof.push(new THREE.Vector2(rad - bev + bev * Math.cos(a), h * 0.5 - bev + bev * Math.sin(a)));
          }
        } else {
          prof.push(
            new THREE.Vector2(rad - bev, -h * 0.5),
            new THREE.Vector2(rad, -h * 0.5 + bev),
            new THREE.Vector2(rad, h * 0.5 - bev),
            new THREE.Vector2(rad - bev, h * 0.5)
          );
        }
        prof.push(new THREE.Vector2(0, h * 0.5));
        return new THREE.LatheGeometry(prof, sides);
      }
      return new THREE.CylinderGeometry(rad, rad, h, sides);
    }
    if (f.type === "tube") {
      const ro = Math.max(1, (Number(f.outer_diam) || 26) * 0.5);
      const ri = Math.max(0.2, Math.min(ro - 0.3, (Number(f.inner_diam) || 16) * 0.5));
      const bev = Math.min((ro - ri) * 0.35, h * 0.38, edgeFil > 0.15 ? edgeFil : edgeChm);
      const sh = new THREE.Shape(); sh.absarc(0, 0, Math.max(ri + 0.3, ro - bev), 0, Math.PI * 2, false);
      const hole = new THREE.Path(); hole.absarc(0, 0, ri + bev, 0, Math.PI * 2, true); sh.holes.push(hole);
      const depthUse = bev > 0.15 ? Math.max(0.4, h - bev * 2) : h;
      const g = new THREE.ExtrudeGeometry(sh, {
        depth: depthUse, bevelEnabled: bev > 0.15, bevelThickness: bev, bevelSize: bev,
        bevelSegments: edgeFil > 0.15 ? 3 : 1, curveSegments: 24,
      });
      g.translate(0, 0, -depthUse * 0.5); g.rotateX(-Math.PI / 2); return g;
    }
    if (f.type === "torus") {
      const tubeR = Math.max(0.8, (Number(f.tube_diam) || 8) * 0.5);
      const majR = Math.max(tubeR + 0.5, (Number(f.major_diam) || 32) * 0.5 - tubeR);
      const g = new THREE.TorusGeometry(majR, tubeR, 14, 28);
      g.rotateX(Math.PI / 2);
      return g;
    }
    if (f.type === "cone") {
      const rt = Math.max(0.1, (Number(f.top_diam) || 10) * 0.5);
      const rb = Math.max(0.1, (Number(f.bottom_diam) || 24) * 0.5);
      if (shellWall > 0.4 && Math.max(rt, rb) > shellWall * 1.4 && h > shellFloor + 0.6) {
        const fl = Math.min(h - 0.5, shellFloor);
        const prof = [
          new THREE.Vector2(0, -h * 0.5),
          new THREE.Vector2(rb, -h * 0.5),
          new THREE.Vector2(rt, h * 0.5),
          new THREE.Vector2(Math.max(0.05, rt - shellWall), h * 0.5),
          new THREE.Vector2(Math.max(0.05, rb - shellWall), -h * 0.5 + fl),
          new THREE.Vector2(0, -h * 0.5 + fl),
        ];
        return new THREE.LatheGeometry(prof, 28);
      }
      return new THREE.CylinderGeometry(rt, rb, h, 28);
    }
    if (f.type === "sphere") {
      const r = Math.max(1, (Number(f.diam) || 20) * 0.5);
      if (shellWall > 0.4 && r > shellWall * 1.3) {
        const ri = Math.max(0.4, r - shellWall);
        const prof = [];
        for (let i = 0; i <= 12; i++) {
          const a = -Math.PI / 2 + (Math.PI * 0.78) * (i / 12);
          prof.push(new THREE.Vector2(i === 0 ? 0 : Math.max(0.02, r * Math.cos(a)), r * Math.sin(a)));
        }
        for (let i = 12; i >= 0; i--) {
          const a = -Math.PI / 2 + (Math.PI * 0.78) * (i / 12);
          prof.push(new THREE.Vector2(i === 0 ? 0 : Math.max(0.02, ri * Math.cos(a)), ri * Math.sin(a)));
        }
        return new THREE.LatheGeometry(prof, 24);
      }
      return new THREE.SphereGeometry(r, 20, 14);
    }
    if (f.type === "wedge") {
      const w = Math.max(1, Number(f.w) || 10), d = Math.max(1, Number(f.d) || 24);
      const sh = new THREE.Shape(); sh.moveTo(-d * 0.5, -h * 0.5); sh.lineTo(d * 0.5, -h * 0.5); sh.lineTo(-d * 0.5, h * 0.5); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
      g.translate(0, 0, -w * 0.5); g.rotateY(Math.PI / 2); return g;
    }
    if (f.type === "screw_hole") {
      // Geometría métrica exacta estilo Fusion 360 (Pasante / Caja Cilíndrica / Avellanado 90° / Tuerca Hex)!
      const spec = METRIC_SPECS_JS[f.metric] || METRIC_SPECS_JS.M4;
      const rb = spec.bore * 0.5;
      const rh = spec.head_d * 0.5;
      const hh = h * 0.5;
      const ht = String(f.head_type || "through");
      if (ht === "counterbore") {
        const ch = Math.min(spec.head_h, h * 0.65);
        const prof = [
          new THREE.Vector2(0, -hh),
          new THREE.Vector2(rb, -hh),
          new THREE.Vector2(rb, hh - ch),
          new THREE.Vector2(rh, hh - ch),
          new THREE.Vector2(rh, hh + 0.4),
          new THREE.Vector2(0, hh + 0.4),
        ];
        return new THREE.LatheGeometry(prof, 22);
      }
      if (ht === "countersink") {
        const csH = Math.min(h * 0.65, Math.max(1.2, (spec.head_d - spec.bore) * 0.55));
        const prof = [
          new THREE.Vector2(0, -hh),
          new THREE.Vector2(rb, -hh),
          new THREE.Vector2(rb, hh - csH),
          new THREE.Vector2(rh + 0.2, hh + 0.3),
          new THREE.Vector2(0, hh + 0.3),
        ];
        return new THREE.LatheGeometry(prof, 22);
      }
      if (ht === "hex_nut") {
        const nh = Math.min(spec.nut_h, h * 0.65);
        const nutRad = (spec.nut_af * 0.5) / Math.cos(Math.PI / 6);
        const boreG = new THREE.CylinderGeometry(rb, rb, h, 20);
        const nutG = new THREE.CylinderGeometry(nutRad, nutRad, nh + 0.4, 6);
        nutG.translate(0, -hh + nh * 0.5 - 0.1, 0);
        const u = CsgSolid.fromBufferGeometry(boreG, {}).union(CsgSolid.fromBufferGeometry(nutG, {})).toMaterialGroups(THREE);
        boreG.dispose(); nutG.dispose();
        if (u.length) return u[0].geometry;
      }
      return new THREE.CylinderGeometry(rb, rb, h, 22);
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
        const flipU = b.umax <= 0.2 && b.umin < -0.5;
        const geoms = [];
        for (const aEnt of adds) {
          const pts = sample2DEntityPoints(aEnt, offsetMm);
          if (pts.length < 3) continue;
          const v2 = pts.map((p) => new THREE.Vector2(Math.max(0.05, flipU ? -p[0] : p[0]), p[1] - vc));
          v2.push(v2[0].clone());
          const g = new THREE.LatheGeometry(v2, revDeg < 359 ? 24 : 30, 0, (revDeg * Math.PI) / 180);
          g.rotateY(-Math.PI / 2); geoms.push(g);
        }
        return mergeSimpleGeometries(geoms);
      }

      const extH = Math.max(0.8, Number(f.h) || 12);
      const skFillet = mode === "extrude" ? Math.max(0, Math.min(extH * 0.40, Number(f.edge_fillet_mm) || 0)) : 0;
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
        const entCx = 0.5 * (bx0 + bx1) - uc, entCy = 0.5 * (by0 + by1) - vc;
        const entRadius = Math.max(2, 0.5 * Math.min(bx1 - bx0, by1 - by0));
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
          const gOuter = new THREE.ExtrudeGeometry(shape, { depth: extH, bevelEnabled: false, curveSegments: 10 });
          gOuter.translate(0, 0, -extH * 0.5);
          // Desfase interior exacto para CUALQUIER forma (rect, círculo, polígono, polilínea, spline!)
          const inPts = (aEnt.kind === "rect" || aEnt.kind === "circle" || aEnt.kind === "polygon")
            ? sample2DEntityPoints(aEnt, offsetMm - wall)
            : insetPolygonPoints(aPts, wall);
          const inShape = inPts && inPts.length >= 3 && shape.holes.length === 0 ? buildPathFromPts(inPts, uc, vc, false, true) : null;
          if (inShape) {
            const cavH = Math.max(0.5, extH - floorT + 0.5);
            const gCav = new THREE.ExtrudeGeometry(inShape, { depth: cavH, bevelEnabled: false, curveSegments: 10 });
            gCav.translate(0, 0, -extH * 0.5 + floorT);
            const sSh = CsgSolid.fromBufferGeometry(orient(gOuter), {}).subtract(CsgSolid.fromBufferGeometry(orient(gCav), {})).toMaterialGroups(THREE);
            gOuter.dispose(); gCav.dispose();
            if (sSh.length) { geoms.push(sSh[0].geometry); continue; }
          }
          geoms.push(orient(gOuter));
        } else {
          const rawBev = skFillet > 0.15 ? skFillet : chamfer > 0.15 ? chamfer : 0;
          // bevelOffset negativo mantiene las dimensiones exactas del polígono sin inflarlo ni crear picos en esquinas!
          const bevAmt = mode === "extrude" ? computeSafeBevelForPoly(aPts, rawBev, extH) : 0;
          const useBev = bevAmt > 0.12 && shape.holes.length === 0;
          const depthUse = useBev ? Math.max(0.4, extH - bevAmt * 2) : extH;
          const g = new THREE.ExtrudeGeometry(shape, {
            depth: depthUse,
            bevelEnabled: useBev,
            bevelThickness: bevAmt,
            bevelSize: bevAmt,
            bevelOffset: -bevAmt,
            bevelSegments: skFillet > 0.15 ? 3 : 1,
            curveSegments: 10,
          });
          g.translate(0, 0, -depthUse * 0.5);
          if (mode === "loft" && Math.abs(topScale - 1.0) > 0.01) {
            const pos = g.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const frac = Math.max(0, Math.min(1, (pos.getZ(i) + extH * 0.5) / extH));
              const sc = 1.0 + (topScale - 1.0) * frac;
              pos.setXY(i, entCx + (pos.getX(i) - entCx) * sc, entCy + (pos.getY(i) - entCy) * sc);
            }
            pos.needsUpdate = true; g.computeVertexNormals();
          } else if (mode === "extrude" && Math.abs(taperDeg) > 0.5) {
            // Escalado proporcional uniforme respecto al centro del perfil: preserva aristas rectas y polígonos sin distorsión!
            const pos = g.attributes.position;
            const deltaTop = extH * Math.tan((taperDeg * Math.PI) / 180);
            const topRatio = Math.max(0.25, Math.min(2.2, (entRadius + deltaTop) / entRadius));
            for (let i = 0; i < pos.count; i++) {
              const frac = Math.max(0, Math.min(1, (pos.getZ(i) + extH * 0.5) / extH));
              const sc = 1.0 + (topRatio - 1.0) * frac;
              pos.setXY(i, entCx + (pos.getX(i) - entCx) * sc, entCy + (pos.getY(i) - entCy) * sc);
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
  // ANCLAJE EXACTO DE EXTRUSIÓN FUSION 360:
  // 1 LADO (NORMAL) / INVERTIR / 2 LADOS / SIMÉTRICO + AUTO-DIRECCIÓN CORTAR
  // =========================================================================
  function ensureExtrudeAnchor(f, faceCtx = null) {
    if (!f) return;
    const plane = f.type === "sketch_feature" ? String(f.plane || "XY").toUpperCase() : "XY";
    const curH = Math.max(0.5, Number(f.h) || 10);
    if (faceCtx) {
      f.anchor_x = r1(faceCtx.centerCad.x);
      f.anchor_y = r1(faceCtx.centerCad.y);
      f.anchor_z = r1(faceCtx.plane === "XY" ? faceCtx.centerCad.z : faceCtx.boundsCad.minZ);
      f.face_normal_sign = faceCtx.plane === "XY"
        ? (faceCtx.normalCad.z >= 0 ? 1 : -1)
        : faceCtx.plane === "XZ"
        ? (faceCtx.normalCad.y >= 0 ? 1 : -1)
        : (faceCtx.normalCad.x >= 0 ? 1 : -1);
    } else if (f.anchor_z === undefined || f.anchor_x === undefined || f.anchor_y === undefined) {
      const src = f.source_sketch_id ? st.features.find((x) => x.id === f.source_sketch_id) : null;
      if (src) {
        f.anchor_x = plane === "YZ" ? r1(Number(src.x) || 0) : r1(Number(f.x) || 0);
        f.anchor_y = plane === "XZ" ? r1(Number(src.y) || 0) : r1(Number(f.y) || 0);
        f.anchor_z = plane === "XY" ? r1(Number(src.z) || 0) : r1(Number(f.z) || 0);
      } else {
        f.anchor_x = plane === "YZ"
          ? (f.symmetric ? r1(Number(f.x) || 0) : r1((Number(f.x) || 0) - curH * 0.5))
          : r1(Number(f.x) || 0);
        f.anchor_y = plane === "XZ"
          ? (f.symmetric ? r1(Number(f.y) || 0) : r1((Number(f.y) || 0) - curH * 0.5))
          : r1(Number(f.y) || 0);
        f.anchor_z = plane === "XY"
          ? (f.symmetric ? r1((Number(f.z) || 0) + curH * 0.5) : r1(Number(f.z) || 0))
          : r1(Number(f.z) || 0);
      }
    }
    if (!f.ext_dir) f.ext_dir = f.symmetric ? "sym" : "normal";
    if (!f.sym_mode) f.sym_mode = "half";
    if (f.base_dist === undefined || !Number.isFinite(Number(f.base_dist))) {
      f.base_dist = f.ext_dir === "sym" && f.sym_mode === "half" ? Math.max(1, r1(curH * 0.5)) : curH;
    }
    if (f.dist2 === undefined || !Number.isFinite(Number(f.dist2))) {
      f.dist2 = Math.max(1, r1(f.base_dist * 0.5));
    }
  }

  function resolveNaturalExtrudeSign(f, op = "join", faceCtx = null) {
    const plane = f.type === "sketch_feature" ? String(f.plane || "XY").toUpperCase() : "XY";
    const faceSign = faceCtx
      ? (plane === "XY" ? (faceCtx.normalCad.z >= 0 ? 1 : -1) : plane === "XZ" ? (faceCtx.normalCad.y >= 0 ? 1 : -1) : (faceCtx.normalCad.x >= 0 ? 1 : -1))
      : (f.face_normal_sign || 0);
    if (faceSign !== 0) {
      return op === "cut" ? -faceSign : faceSign;
    }
    if (op !== "cut") return 1;
    // Smart Cut Auto-Direction estilo Fusion 360: apuntar HACIA ADENTRO de los sólidos existentes!
    let minC = 1e9, maxC = -1e9;
    for (const o of getActiveTimelineFeatures()) {
      if (o.id === f.id || o.visible === false || (o.op || "join") !== "join") continue;
      if (o.type === "sketch_feature" && String(o.mode_3d || "").toLowerCase() === "sketch_only") continue;
      const ob = featureBoundsCad(o);
      if (plane === "XY") { minC = Math.min(minC, ob.minZ); maxC = Math.max(maxC, ob.maxZ); }
      else if (plane === "XZ") { minC = Math.min(minC, ob.minY); maxC = Math.max(maxC, ob.maxY); }
      else { minC = Math.min(minC, ob.minX); maxC = Math.max(maxC, ob.maxX); }
    }
    if (minC <= maxC) {
      const anchor = plane === "XY" ? (Number(f.anchor_z) || 0) : plane === "XZ" ? (Number(f.anchor_y) || 0) : (Number(f.anchor_x) || 0);
      const mid = 0.5 * (minC + maxC);
      if (Math.abs(mid - anchor) > 0.25) return mid >= anchor ? 1 : -1;
    }
    return -1;
  }

  function getFeatureWorldExtrudeSign(f, faceCtx = null) {
    if (!f) return 1;
    const op = f.op || "join";
    const nat = resolveNaturalExtrudeSign(f, op, faceCtx);
    const dir = f.ext_dir || (f.symmetric ? "sym" : "normal");
    return dir === "flip" ? -nat : nat;
  }

  function setFeatureDirForWorldSign(f, worldSign, faceCtx = null) {
    if (!f) return;
    const op = f.op || "join";
    const nat = resolveNaturalExtrudeSign(f, op, faceCtx);
    const s = worldSign >= 0 ? 1 : -1;
    f.ext_dir = s === nat ? "normal" : "flip";
    f.symmetric = false;
  }

  function getPriorSolidsForFeature(f, excludeIds = null) {
    const active = getActiveTimelineFeatures();
    const excl = excludeIds instanceof Set ? new Set(excludeIds) : new Set(excludeIds ? [excludeIds] : []);
    if (f && f.id) excl.add(f.id);
    const idx = f ? active.findIndex((x) => x.id === f.id) : -1;
    const slice = idx >= 0 ? active.slice(0, idx) : active;
    return slice.filter(
      (o) =>
        !excl.has(o.id) &&
        o.visible !== false &&
        !(o.type === "sketch_feature" && String(o.mode_3d || "").toLowerCase() === "sketch_only")
    );
  }

  function evaluatePriorSolidCached(priorSolids) {
    if (!priorSolids || !priorSolids.length) return null;
    if (!priorSolids.some((o) => (o.op || "join") === "join")) return null;
    const sig = computeSolidGeomSig(priorSolids);
    if (intersectBaseCache && intersectBaseCache.sig === sig) {
      return intersectBaseCache.solid;
    }
    if (baseEditCsgCache && baseEditCsgCache.sig === sig && baseEditCsgCache.solid) {
      intersectBaseCache = { sig, solid: baseEditCsgCache.solid };
      return baseEditCsgCache.solid;
    }
    let accSolid = null;
    for (const o of priorSolids) {
      const op = o.op || "join";
      const geom = createThreeGeometryForFeature(o);
      const mat = computeFeatureWorldMatrix(o);
      const featSolid = CsgSolid.fromBufferGeometry(geom, { featureId: o.id }, mat);
      geom.dispose();
      if (!featSolid.polygons.length) continue;
      if (op === "join") accSolid = accSolid ? accSolid.union(featSolid) : featSolid;
      else if (op === "cut") { if (accSolid) accSolid = accSolid.subtract(featSolid); }
      else if (op === "intersect") { if (accSolid) accSolid = accSolid.intersect(featSolid); }
    }
    intersectBaseCache = { sig, solid: accSolid };
    return accSolid;
  }

  /**
   * Construye una copia sonda de `f` retirando el solape sintético de 0.15–0.35 mm en la cara de anclaje,
   * para que extruir hacia afuera desde una cara jamás dispare un falso positivo de intersección.
   */
  function buildCleanIntersectionProbe(f, faceCtx = null) {
    const probe = deepClone(f);
    const isExtrudeSketch = probe.type === "sketch_feature" && String(probe.mode_3d || "extrude").toLowerCase() === "extrude";
    const isAnchoredPrim = ["box", "cylinder", "tube", "cone"].includes(probe.type) && probe.anchor_z !== undefined;
    if (!isExtrudeSketch && !isAnchoredPrim) return probe;

    const plane = probe.type === "sketch_feature" ? String(probe.plane || "XY").toUpperCase() : "XY";
    const extType = String(probe.extent_type || "distance");
    const dir = probe.ext_dir || (probe.symmetric ? "sym" : "normal");

    if (extType === "distance" && (dir === "normal" || dir === "flip")) {
      ensureExtrudeAnchor(probe, faceCtx);
      const dist = Math.max(0.5, Number(probe.base_dist ?? probe.h) || 10);
      const worldSign = getFeatureWorldExtrudeSign(probe, faceCtx);
      const eps = Math.min(0.42, dist * 0.28);
      const wMin = worldSign >= 0 ? eps : -dist;
      const wMax = worldSign >= 0 ? dist : -eps;
      probe.h = Math.max(0.25, wMax - wMin);
      if (plane === "XY") probe.z = (Number(probe.anchor_z) || 0) + wMin;
      else if (plane === "XZ") probe.y = (Number(probe.anchor_y) || 0) + 0.5 * (wMin + wMax);
      else probe.x = (Number(probe.anchor_x) || 0) + 0.5 * (wMin + wMax);
    } else if (extType === "to_object" && probe.extent_face_ref) {
      ensureExtrudeAnchor(probe, faceCtx);
      const anchorCoord =
        plane === "XY" ? (Number(probe.anchor_z ?? probe.z) || 0)
        : plane === "XZ" ? (Number(probe.anchor_y ?? probe.y) || 0)
        : (Number(probe.anchor_x ?? probe.x) || 0);
      const targetCoord = Number(probe.extent_face_ref.coord);
      if (Number.isFinite(targetCoord)) {
        const delta = targetCoord - anchorCoord;
        const absD = Math.abs(delta);
        if (absD > 0.2) {
          const sign = delta >= 0 ? 1 : -1;
          const eps = Math.min(0.42, absD * 0.28);
          const a = anchorCoord + sign * eps;
          const b = targetCoord - sign * Math.min(0.25, absD * 0.15);
          const wMin = Math.min(a, b), wMax = Math.max(a, b);
          probe.h = Math.max(0.2, wMax - wMin);
          if (plane === "XY") probe.z = wMin;
          else if (plane === "XZ") probe.y = 0.5 * (wMin + wMax);
          else probe.x = 0.5 * (wMin + wMax);
        }
      }
    }
    return probe;
  }

  /**
   * Comprueba matemáticamente (CSG exacto) si la extrusión/cuerpo `f` traspasa algún sólido previo visible.
   */
  function doesFeatureIntersectExistingBodies(f, excludeIds = null, faceCtx = null) {
    if (!f) return false;
    const priorSolids = getPriorSolidsForFeature(f, excludeIds);
    if (!priorSolids.length) return false;
    const baseSolid = evaluatePriorSolidCached(priorSolids);
    if (!baseSolid || !baseSolid.polygons.length) return false;

    const probe = buildCleanIntersectionProbe(f, faceCtx);
    const geom = createThreeGeometryForFeature(probe);
    const mat = computeFeatureWorldMatrix(probe);
    const probeSolid = CsgSolid.fromBufferGeometry(geom, { featureId: probe.id }, mat);
    geom.dispose();
    if (!probeSolid.polygons.length) return false;
    return baseSolid.hasVolumetricOverlap(probeSolid, 0.04);
  }

  /**
   * Resuelve la operación final (Unir / Cortar / Inter.) respetando:
   *  1) Por defecto (`auto`): adelante = Extruir, atrás = Cortar SOLO si traspasa un cuerpo.
   *  2) Si el usuario eligió explícitamente en el menú derecho (`manual`): obedece su selección en cualquier dirección.
   *  3) Regla estricta: jamás permite Cortar si no traspasa un cuerpo -> pasa automáticamente a Extruir.
   */
  function resolveExtrudeOpForDirection(f, {
    opMode = null,
    manualOp = null,
    worldSign = null,
    forwardSign = null,
    excludeIds = null,
    faceCtx = null,
    allowFlipForCut = false,
  } = {}) {
    const mode = opMode || f.op_mode || "auto";
    const desiredOp = manualOp || f.manual_op || f.op || "join";
    const fwdSign = forwardSign !== null ? forwardSign : resolveNaturalExtrudeSign(f, "join", faceCtx);
    const curSign = worldSign !== null ? worldSign : getFeatureWorldExtrudeSign(f, faceCtx);
    const dir = f.ext_dir || (f.symmetric ? "sym" : "normal");
    const isOneSided = dir === "normal" || dir === "flip";

    const testInWorldSign = (s) => {
      if (isOneSided && (f.extent_type || "distance") === "distance") {
        f.op = "join";
        setFeatureDirForWorldSign(f, s, faceCtx);
        applyExtrudeSpanFromAnchor(f, faceCtx);
      }
      return doesFeatureIntersectExistingBodies(f, excludeIds, faceCtx);
    };

    let finalOp = desiredOp;
    let finalSign = curSign;
    let blockedCut = false;

    if (mode === "manual") {
      if (desiredOp === "join") {
        finalOp = "join";
      } else if (desiredOp === "cut") {
        if (testInWorldSign(curSign)) {
          finalOp = "cut";
        } else if (allowFlipForCut && isOneSided && (f.extent_type || "distance") === "distance" && testInWorldSign(-curSign)) {
          finalOp = "cut";
          finalSign = -curSign;
        } else {
          finalOp = "join";
          blockedCut = true;
        }
      } else {
        finalOp = desiredOp;
      }
    } else {
      // Modo automático por defecto
      if (isOneSided && (f.extent_type || "distance") === "distance") {
        if (curSign === fwdSign) {
          finalOp = "join";
        } else {
          finalOp = testInWorldSign(curSign) ? "cut" : "join";
        }
      } else if (desiredOp === "cut") {
        if (!doesFeatureIntersectExistingBodies(f, excludeIds, faceCtx)) {
          finalOp = "join";
          blockedCut = true;
        }
      }
    }

    f.op = finalOp;
    if (isOneSided && (f.extent_type || "distance") === "distance") {
      setFeatureDirForWorldSign(f, finalSign, faceCtx);
      applyExtrudeSpanFromAnchor(f, faceCtx);
    } else if ((f.extent_type || "distance") !== "distance") {
      applyExtrudeExtent(f);
    } else {
      applyExtrudeSpanFromAnchor(f, faceCtx);
    }
    return { op: finalOp, worldSign: finalSign, blockedCut };
  }

  function applyExtrudeSpanFromAnchor(f, faceCtx = null) {
    if (!f) return;
    ensureExtrudeAnchor(f, faceCtx);
    const plane = f.type === "sketch_feature" ? String(f.plane || "XY").toUpperCase() : "XY";
    const dist = Math.max(0.5, Number(f.base_dist ?? f.h) || 10);
    const dir = f.ext_dir || (f.symmetric ? "sym" : "normal");
    f.ext_dir = dir;
    f.symmetric = dir === "sym";
    const op = f.op || "join";
    const natSign = resolveNaturalExtrudeSign(f, op, faceCtx);
    const overlap = op === "cut" ? 0.35 : (faceCtx || f.face_normal_sign ? 0.15 : 0);

    let wMin = 0, wMax = dist;
    if (dir === "sym") {
      const half = (f.sym_mode || "half") === "whole" ? Math.max(0.4, dist * 0.5) : dist;
      wMin = -half;
      wMax = half;
    } else if (dir === "two_sides") {
      const d2 = Math.max(0, Number(f.dist2 ?? dist * 0.5));
      if (natSign >= 0) { wMin = -d2; wMax = dist; }
      else { wMin = -dist; wMax = d2; }
    } else {
      const s = dir === "flip" ? -natSign : natSign;
      if (s >= 0) { wMin = -overlap; wMax = dist; }
      else { wMin = -dist; wMax = overlap; }
    }

    const totalH = Math.max(0.5, r1(wMax - wMin));
    f.h = totalH;
    if (plane === "XY") {
      f.z = r1((Number(f.anchor_z) || 0) + wMin);
    } else if (plane === "XZ") {
      f.y = r1((Number(f.anchor_y) || 0) + 0.5 * (wMin + wMax));
    } else {
      f.x = r1((Number(f.anchor_x) || 0) + 0.5 * (wMin + wMax));
    }
  }

  // =========================================================================
  // APLICAR EXTENT TYPE FUSION 360 (DISTANCIA / HASTA OBJETO / TODO / SIMÉTRICO)
  // =========================================================================
  function applyExtrudeExtent(f) {
    if (!f) return;
    const ext = String(f.extent_type || "distance");
    const plane = f.type === "sketch_feature" ? String(f.plane || "XY").toUpperCase() : "XY";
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
    } else if (ext === "to_object" && (f.extent_face_ref || f.extent_target_id)) {
      ensureExtrudeAnchor(f);
      const ref = f.extent_face_ref || null;
      let targetCoord = null;
      let faceNormalSign = ref ? Number(ref.faceNormalSign) || 0 : 0;

      if (ref) {
        if (ref.parentId && (ref.side === "max" || ref.side === "min")) {
          const tBody = st.features.find((x) => x.id === ref.parentId);
          if (tBody) {
            const tb = featureBoundsCad(tBody);
            targetCoord =
              plane === "XY" ? (ref.side === "max" ? tb.maxZ : tb.minZ)
              : plane === "XZ" ? (ref.side === "max" ? tb.maxY : tb.minY)
              : (ref.side === "max" ? tb.maxX : tb.minX);
            ref.coord = r1(targetCoord);
          }
        }
        if (targetCoord === null && Number.isFinite(Number(ref.coord))) {
          targetCoord = Number(ref.coord);
        }
      }

      if (targetCoord === null && f.extent_target_id) {
        const target = st.features.find((x) => x.id === f.extent_target_id);
        if (target) {
          const tb = featureBoundsCad(target);
          if (plane === "XY") {
            const z0 = Number(f.anchor_z ?? f.z) || 0;
            const dTop = Math.abs(tb.maxZ - z0), dBot = Math.abs(tb.minZ - z0);
            targetCoord = dTop >= dBot ? tb.maxZ : tb.minZ;
            faceNormalSign = dTop >= dBot ? 1 : -1;
          } else if (plane === "XZ") {
            const y0 = Number(f.anchor_y ?? f.y) || 0;
            const dMax = Math.abs(tb.maxY - y0), dMin = Math.abs(tb.minY - y0);
            targetCoord = dMax >= dMin ? tb.maxY : tb.minY;
            faceNormalSign = dMax >= dMin ? 1 : -1;
          } else {
            const x0 = Number(f.anchor_x ?? f.x) || 0;
            const dMax = Math.abs(tb.maxX - x0), dMin = Math.abs(tb.minX - x0);
            targetCoord = dMax >= dMin ? tb.maxX : tb.minX;
            faceNormalSign = dMax >= dMin ? 1 : -1;
          }
        }
      }

      if (targetCoord !== null) {
        const anchorCoord =
          plane === "XY" ? (Number(f.anchor_z ?? f.z) || 0)
          : plane === "XZ" ? (Number(f.anchor_y ?? f.y) || 0)
          : (Number(f.anchor_x ?? f.x) || 0);
        const delta = targetCoord - anchorCoord;
        const travelSign = delta >= 0 ? 1 : -1;
        const distExact = Math.max(0.5, r1(Math.abs(delta)));
        const isCut = (f.op || "join") === "cut";
        const entryOverlap = isCut ? 0.35 : (f.face_normal_sign ? 0.15 : 0);
        // Si es corte y atraviesa una pared exterior (normal paralela al avance), añadir +0.35 mm para abrir limpiamente;
        // si choca con un escalón/piso interior (normal opuesta al avance), frenar EXACTO al ras (0.0 mm)!
        const exitOverlap = isCut && faceNormalSign * travelSign > 0.5 ? 0.35 : 0;
        const aEnd = anchorCoord - travelSign * entryOverlap;
        const bEnd = targetCoord + travelSign * exitOverlap;
        const wMin = Math.min(aEnd, bEnd);
        const wMax = Math.max(aEnd, bEnd);

        f.base_dist = distExact;
        f.h = Math.max(0.5, r1(wMax - wMin));
        const natSign = resolveNaturalExtrudeSign(f, f.op || "join");
        f.ext_dir = travelSign === natSign ? "normal" : "flip";
        f.symmetric = false;

        if (plane === "XY") {
          f.z = r1(wMin);
        } else if (plane === "XZ") {
          f.y = r1(0.5 * (wMin + wMax));
        } else {
          f.x = r1(0.5 * (wMin + wMax));
        }
      }
    } else if (ext === "distance") {
      applyExtrudeSpanFromAnchor(f);
    }
  }

  // =========================================================================
  // FLECHA 3D INTERACTIVA DE EXTRUSIÓN (ELEVADA SOBRE LA CARA + GUÍA FINA + SIEMPRE VISIBLE)
  // =========================================================================
  function setArrowHoverState(tag) {
    if (hoveredArrowTag === tag) return;
    hoveredArrowTag = tag;
    for (const [k, vis] of arrowVisualMap.entries()) {
      const active = k === tag;
      if (vis.headGroup) {
        const s = active ? 1.13 : 1.0;
        vis.headGroup.scale.set(s, s, s);
      }
      if (vis.shaftMat) vis.shaftMat.color.setHex(active ? vis.hoverColor : vis.baseColor);
      if (vis.tipMat) vis.tipMat.color.setHex(active ? vis.hoverColor : vis.baseColor);
    }
  }

  function rebuildExtrudeArrowGizmo() {
    clearGroup(extrudeArrowGroup);
    arrowPickMeshes.length = 0;
    arrowVisualMap.clear();
    if (!extrudeArrowGroup) return;
    extrudeArrowGroup.renderOrder = 999;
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
    const colHover = isCut ? 0xfb7185 : 0x38bdf8;
    const colSecondary = isCut ? 0xfb7185 : 0x0ea5e9;
    const colSecHover = isCut ? 0xfda4af : 0x7dd3fc;

    const dirMode = f.ext_dir || (f.symmetric ? "sym" : "normal");
    const isDual = dirMode === "sym" || dirMode === "two_sides";
    const natSign = resolveNaturalExtrudeSign(f, f.op || "join", null);
    const activeSign = dirMode === "flip" ? -natSign : natSign;
    const FLOAT_OFFSET = 15; // Flotando ~15 mm por encima de la cara para seleccionarla sin estorbar!

    const buildOneArrow = (anchorThree, dirThree, arrowCol, hoverCol, sideTag = "primary") => {
      const holder = new THREE.Group();
      holder.position.copy(anchorThree);
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirThree);
      holder.renderOrder = 999;

      const makeTopMat = (opts) => new THREE.MeshBasicMaterial({
        ...opts,
        depthTest: false,
        depthWrite: false,
      });

      // 1) Punto sutil sobre la cara + línea guía fina discontinua hasta la flecha elevada
      const anchorDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 10, 10),
        makeTopMat({ color: arrowCol, transparent: true, opacity: 0.8 })
      );
      anchorDot.renderOrder = 998;
      holder.add(anchorDot);

      for (const dy of [2.3, 5.8, 9.3, 12.7]) {
        const dash = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 2.2, 8),
          makeTopMat({ color: arrowCol, transparent: true, opacity: 0.72 })
        );
        dash.position.y = dy;
        dash.renderOrder = 998;
        holder.add(dash);
      }

      // 2) Flecha elevada flotando a +15 mm sobre la cara (siempre visible encima de sólidos!)
      const isHover = hoveredArrowTag === sideTag;
      const headGroup = new THREE.Group();
      headGroup.position.y = FLOAT_OFFSET;
      if (isHover) headGroup.scale.set(1.13, 1.13, 1.13);
      headGroup.renderOrder = 999;

      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(2.15, 2.15, 0.95, 14),
        makeTopMat({ color: 0xffffff, transparent: true, opacity: 0.95 })
      );
      collar.position.y = 0;
      collar.renderOrder = 999;

      const shaftMat = makeTopMat({ color: isHover ? hoverCol : arrowCol });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 14, 14), shaftMat);
      shaft.position.y = 7.2;
      shaft.renderOrder = 999;

      const tipMat = makeTopMat({ color: isHover ? hoverCol : arrowCol });
      const tip = new THREE.Mesh(new THREE.ConeGeometry(4.0, 9.5, 18), tipMat);
      tip.position.y = 18.6;
      tip.renderOrder = 999;

      // Zona invisible generosa SOLO alrededor de la flecha elevada (libre de la cara!)
      const grab = new THREE.Mesh(
        new THREE.CylinderGeometry(7.2, 7.2, 30, 12),
        makeTopMat({ transparent: true, opacity: 0.0 })
      );
      grab.position.y = 12.5;
      grab.renderOrder = 999;

      const handleCenterThree = anchorThree.clone().addScaledVector(dirThree, FLOAT_OFFSET + 11);
      const ud = { pickKind: "extrude_arrow", featureId: f.id, plane, anchorThree, handleCenterThree, dirThree, sideTag };
      grab.userData = ud;
      tip.userData = ud;
      shaft.userData = ud;
      collar.userData = ud;

      headGroup.add(collar, shaft, tip, grab);
      holder.add(headGroup);
      extrudeArrowGroup.add(holder);
      arrowPickMeshes.push(grab, tip, shaft, collar);
      arrowVisualMap.set(sideTag, { headGroup, shaftMat, tipMat, baseColor: arrowCol, hoverColor: hoverCol });
    };

    if (plane === "XZ") {
      const posAnchor = new THREE.Vector3(0.5 * (b.minX + b.maxX), 0.5 * (b.minZ + b.maxZ), -b.maxY);
      const negAnchor = new THREE.Vector3(0.5 * (b.minX + b.maxX), 0.5 * (b.minZ + b.maxZ), -b.minY);
      const posDir = new THREE.Vector3(0, 0, -1); // +Y CAD = -Z Three
      const negDir = new THREE.Vector3(0, 0, 1);  // -Y CAD = +Z Three
      if (isDual) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
        buildOneArrow(negAnchor, negDir, colSecondary, colSecHover, "secondary");
      } else if (activeSign >= 0) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
      } else {
        buildOneArrow(negAnchor, negDir, col, colHover, "primary");
      }
    } else if (plane === "YZ") {
      const posAnchor = new THREE.Vector3(b.maxX, 0.5 * (b.minZ + b.maxZ), -0.5 * (b.minY + b.maxY));
      const negAnchor = new THREE.Vector3(b.minX, 0.5 * (b.minZ + b.maxZ), -0.5 * (b.minY + b.maxY));
      const posDir = new THREE.Vector3(1, 0, 0);
      const negDir = new THREE.Vector3(-1, 0, 0);
      if (isDual) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
        buildOneArrow(negAnchor, negDir, colSecondary, colSecHover, "secondary");
      } else if (activeSign >= 0) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
      } else {
        buildOneArrow(negAnchor, negDir, col, colHover, "primary");
      }
    } else {
      const posAnchor = new THREE.Vector3(0.5 * (b.minX + b.maxX), b.maxZ, -0.5 * (b.minY + b.maxY));
      const negAnchor = new THREE.Vector3(0.5 * (b.minX + b.maxX), b.minZ, -0.5 * (b.minY + b.maxY));
      const posDir = new THREE.Vector3(0, 1, 0);
      const negDir = new THREE.Vector3(0, -1, 0);
      if (isDual) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
        buildOneArrow(negAnchor, negDir, colSecondary, colSecHover, "secondary");
      } else if (activeSign >= 0) {
        buildOneArrow(posAnchor, posDir, col, colHover, "primary");
      } else {
        buildOneArrow(negAnchor, negDir, col, colHover, "primary");
      }
    }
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
      if (solidGroup) solidGroup.traverse((o) => { if (o.material) o.material.clippingPlanes = []; });
      return;
    }
    renderer.localClippingEnabled = true;
    const p = Number(st.section.pos) || 0;
    // Convertir plano CAD -> Three.js Y-up: X->X, Y->-Z, Z->Y
    if (st.section.axis === "X") sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), p);
    else if (st.section.axis === "Z") sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), p);
    else sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -p);

    if (designGroup) designGroup.traverse((o) => { if (o.material) o.material.clippingPlanes = [sectionPlane]; });
    if (solidGroup) solidGroup.traverse((o) => { if (o.material) o.material.clippingPlanes = [sectionPlane]; });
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
    st.extentTargetHighlight = null;
    clearGroup(hoverFaceGroup);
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
    st.extentTargetHighlight = null;
    clearGroup(hoverFaceGroup);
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
    const prevExt = d.params.extent_type;
    d.params.extent_type = feat.extent_type || "distance";
    d.params.dist = Number(feat.base_dist ?? feat.h) || 10;
    d.params.op = feat.op || "join";
    d.params.dir = feat.ext_dir || (feat.symmetric ? "sym" : "normal");
    if (prevExt !== d.params.extent_type) {
      renderOpDialog(false);
      return;
    }
    const el = hostEl?.querySelector("#f360-op-dialog");
    if (!el) return;
    const inp = el.querySelector('[data-op-field="dist"]');
    const rng = el.querySelector('[data-op-range="dist"]');
    if (inp && document.activeElement !== inp) inp.value = r1(d.params.dist);
    if (rng) rng.value = Math.max(Number(rng.min) || 0, Math.min(Number(rng.max) || 150, d.params.dist));
    el.querySelectorAll('[data-op-pill="op"]').forEach((b) => {
      b.classList.toggle("active", b.dataset.opVal === d.params.op);
    });
    el.querySelectorAll('[data-op-pill="dir"]').forEach((b) => {
      b.classList.toggle("active", b.dataset.opVal === d.params.dir);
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
      el.querySelectorAll("[data-op-pill]").forEach((b2) => {
        b2.classList.toggle("active", b2.dataset.opVal === String(d.params[b2.dataset.opPill] ?? ""));
      });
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
        const prevVal = d.params[k];
        d.params[k] = btn.dataset.opVal;
        if (d.onPillClick) d.onPillClick(k, btn.dataset.opVal, prevVal, d.params);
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

  // ---- 1) Diálogo EXTRUIR FUSION 360 (1 o Múltiples Caras/Perfiles · 1 Lado / Invertir / 2 Lados / Simétrico + Auto-Cortar + Flecha 3D) ----
  function openExtrudeDialog(featOrList, preSnap, faceCtxOrList = null) {
    const feats = Array.isArray(featOrList) ? featOrList.filter(Boolean) : featOrList ? [featOrList] : [];
    if (!feats.length) return;
    const feat = feats[0];
    const isMulti = feats.length > 1;
    const faceCtxs = Array.isArray(faceCtxOrList) ? faceCtxOrList : feats.map(() => faceCtxOrList);
    feats.forEach((f, idx) => ensureExtrudeAnchor(f, faceCtxs[idx] || null));
    const targetIdSet = new Set(feats.map((f) => f.id));
    const initDist = Math.max(0.5, Number(feat.base_dist ?? feat.h) || 10);
    const otherBodies = () =>
      st.features.filter(
        (x) => !targetIdSet.has(x.id) && !(x.type === "sketch_feature" && String(x.mode_3d || "").toLowerCase() === "sketch_only")
      );
    openOpDialog({
      kind: "extrude",
      icon: feat.op === "cut" ? "cut_tile" : "extrude",
      title: isMulti ? L(`EXTRUIR (${feats.length} caras)`, `EXTRUDE (${feats.length} faces)`) : L("EXTRUIR (EXTRUDE)", "EXTRUDE"),
      subtitle: isMulti ? feats.map((f) => f.name || f.type).slice(0, 3).join(" + ") : (feat.name || L("Extrusión 3D", "3D Extrude")),
      preSnap,
      targetId: feat.id,
      targetIds: feats.map((f) => f.id),
      params: {
        op: feat.op || "join",
        op_mode: feat.op_mode || "auto",
        manual_op: feat.manual_op || feat.op || "join",
        extent_type: feat.extent_type || "distance",
        extent_target_id: feat.extent_target_id || (otherBodies()[0]?.id || ""),
        dist: initDist,
        dist2: Math.max(0.5, Number(feat.dist2 ?? initDist * 0.5)),
        dir: feat.ext_dir || (feat.symmetric ? "sym" : "normal"),
        sym_mode: feat.sym_mode || "half",
        taper_deg: Number(feat.taper_deg) || 0,
        edge_fillet_mm: Number(feat.edge_fillet_mm) || 0,
        chamfer_mm: Number(feat.chamfer_mm) || 0,
      },
      onPillClick: (k, newVal, _prevVal, p) => {
        if (k !== "op") return;
        p.op_mode = "manual";
        p.manual_op = newVal;
        let anyBlockedCut = false;
        feats.forEach((f, idx) => {
          const fCtx = faceCtxs[idx] || null;
          const prevWorldSign = getFeatureWorldExtrudeSign(f, fCtx);
          f.op_mode = "manual";
          f.manual_op = newVal;
          const dir = f.ext_dir || (f.symmetric ? "sym" : "normal");
          const isOneSided = dir === "normal" || dir === "flip";
          if (newVal === "join") {
            f.op = "join";
            if (isOneSided && (f.extent_type || "distance") === "distance") {
              setFeatureDirForWorldSign(f, prevWorldSign, fCtx);
            }
          } else if (newVal === "cut") {
            const res = resolveExtrudeOpForDirection(f, {
              opMode: "manual",
              manualOp: "cut",
              worldSign: prevWorldSign,
              excludeIds: targetIdSet,
              faceCtx: fCtx,
              allowFlipForCut: true,
            });
            if (res.blockedCut) {
              f.manual_op = "join";
              anyBlockedCut = true;
            }
          } else {
            f.op = newVal;
            if (isOneSided && (f.extent_type || "distance") === "distance") {
              setFeatureDirForWorldSign(f, prevWorldSign, fCtx);
            }
          }
        });
        if (anyBlockedCut) {
          p.op = "join";
          p.manual_op = "join";
          showToast(L("ℹ️ No traspasa ningún cuerpo: cambiado automáticamente a Extruir", "ℹ️ No body intersected: automatically set to Extrude"), 2600);
        } else {
          p.op = feats[0].op || newVal;
        }
        p.dir = feats[0].ext_dir || p.dir;
      },
      getFields: (p) => {
        const list = [
          {
            type: "pills", key: "op",
            label: p.op_mode === "manual" ? L("Operación (Fijada)", "Operation (Locked)") : L("Operación (Auto)", "Operation (Auto)"),
            rerender: true,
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
          const ref = feat.extent_face_ref;
          const axName = (feat.type === "sketch_feature" ? String(feat.plane || "XY").toUpperCase() : "XY") === "XY"
            ? "Z" : String(feat.plane || "XY").toUpperCase() === "XZ" ? "Y" : "X";
          list.push({
            type: "info",
            text: ref
              ? `🎯 ${L("Hasta:", "To:")} ${ref.label || L("Superficie 3D", "3D Surface")} (${axName}=${r1(ref.coord)} mm · ${r1(feat.base_dist ?? feat.h)} mm)`
              : `🎯 ${L("Haz clic en cualquier cara o plano 3D para fijar hasta dónde llega", "Click any 3D face or plane to snap extent")}`,
          });
          list.push({
            type: "select", key: "extent_target_id", label: L("O elegir cuerpo", "Or pick body"),
            options: [
              { value: "", label: L("Clic en cara 3D o elegir...", "Click 3D face or pick...") },
              ...otherBodies().map((o) => ({ value: o.id, label: o.name || o.type })),
            ],
          });
        } else if (p.extent_type === "all") {
          list.push({ type: "info", text: `↕️ ${L("Pasante completo calculado:", "Auto through distance:")} ${r1(feat.h)} mm` });
        } else {
          list.push({
            type: "info",
            text: `🎯 ${L("Tip Fusion 360: Haz clic en cualquier cara 3D para ajustar hasta esa superficie", "Fusion 360 Tip: Click any 3D face to snap up to that surface")}`,
          });
          list.push({
            type: "pills", key: "dir", label: L("Dirección", "Direction"), rerender: true,
            options: [
              { value: "normal", label: `⬆ ${L("1 Lado", "1 Side")}` },
              { value: "flip", label: `⬇ ${L("Invertir", "Flip")}` },
              { value: "two_sides", label: `↕ ${L("2 Lados", "2 Sides")}` },
              { value: "sym", label: `⇳ ${L("Simétrico", "Symm.")}` },
            ],
          });
          const distLbl = p.dir === "sym"
            ? (p.sym_mode === "whole" ? L("Longitud Total", "Whole Length") : L("Distancia por Lado", "Half Length"))
            : p.dir === "two_sides"
            ? L("Distancia Lado 1", "Side 1 Distance")
            : L("Distancia", "Distance");
          list.push({
            type: "number", key: "dist", label: distLbl, unit: "mm",
            min: 0.5, max: 220, sMin: 1, sMax: 80, step: 0.5, slider: true,
          });
          if (p.dir === "two_sides") {
            list.push({
              type: "number", key: "dist2", label: L("Distancia Lado 2", "Side 2 Distance"), unit: "mm",
              min: 0, max: 220, sMin: 0, sMax: 80, step: 0.5, slider: true,
            });
          } else if (p.dir === "sym") {
            list.push({
              type: "pills", key: "sym_mode", label: L("Medida Simétrica", "Measurement"), rerender: true,
              options: [
                { value: "half", label: `⇳ ${L("Media Long. (×2)", "Half (×2)")}` },
                { value: "whole", label: `↔ ${L("Long. Total", "Whole")}` },
              ],
            });
            list.push({
              type: "info",
              text: `⇳ ${L("Total simétrico:", "Total symmetric:")} ${r1(feat.h)} mm (±${r1(feat.h * 0.5)} mm)`,
            });
          }
        }
        if (feats.some((f) => f.type === "sketch_feature")) {
          list.push({ type: "number", key: "taper_deg", label: L("Ángulo Taper", "Taper Angle"), unit: "°", min: -35, max: 35, sMin: -25, sMax: 25, step: 1, slider: true });
          list.push({ type: "number", key: "chamfer_mm", label: L("Chaflán 45°", "Chamfer"), unit: "mm", min: 0, max: 12, sMin: 0, sMax: 6, step: 0.2, slider: false });
        }
        return list;
      },
      onApply: (p) => {
        const prevTargetId = feat.extent_target_id || "";
        let anyBlockedCut = false;
        feats.forEach((f, idx) => {
          const fCtx = faceCtxs[idx] || null;
          f.op = p.op || "join";
          f.op_mode = p.op_mode || f.op_mode || "auto";
          f.manual_op = p.manual_op || f.manual_op || f.op;
          f.extent_type = p.extent_type || "distance";
          f.extent_target_id = p.extent_target_id || "";
          if (f.extent_type !== "to_object") {
            f.extent_face_ref = null;
            if (idx === 0) st.extentTargetHighlight = null;
          } else if (f.extent_target_id !== prevTargetId && f.extent_face_ref && f.extent_face_ref.parentId !== f.extent_target_id) {
            f.extent_face_ref = null;
            if (idx === 0) st.extentTargetHighlight = null;
          }
          f.ext_dir = p.dir || "normal";
          f.sym_mode = p.sym_mode || "half";
          f.symmetric = f.ext_dir === "sym";
          f.base_dist = Math.max(0.5, r1(p.dist || 10));
          f.dist2 = Math.max(0, r1(p.dist2 ?? 5));
          if (f.type === "sketch_feature") {
            f.mode_3d = "extrude";
            f.taper_deg = Number(p.taper_deg) || 0;
            f.edge_fillet_mm = Math.max(0, Number(p.edge_fillet_mm) || 0);
            f.chamfer_mm = Math.max(0, Number(p.chamfer_mm) || 0);
          }
          if (p.extent_type === "distance") {
            applyExtrudeSpanFromAnchor(f, fCtx);
          } else {
            applyExtrudeExtent(f);
          }
          const res = resolveExtrudeOpForDirection(f, {
            opMode: f.op_mode,
            manualOp: f.manual_op,
            worldSign: getFeatureWorldExtrudeSign(f, fCtx),
            excludeIds: targetIdSet,
            faceCtx: fCtx,
            allowFlipForCut: false,
          });
          if (res.blockedCut) anyBlockedCut = true;
        });
        p.op = feats[0].op || "join";
        p.dir = feats[0].ext_dir || p.dir;
        if (anyBlockedCut) {
          showToast(L("ℹ️ No traspasa ningún cuerpo: cambiado automáticamente a Extruir", "ℹ️ No body intersected: automatically set to Extrude"), 2600);
        }
      },
      getDoneMsg: (p) => isMulti
        ? L(
            `✅ ${p.op === "cut" ? "Corte" : p.op === "intersect" ? "Intersección" : "Extrusión"} aplicada en ${feats.length} caras (${r1(feat.base_dist ?? feat.h)} mm)`,
            `✅ Extrude applied to ${feats.length} faces (${r1(feat.base_dist ?? feat.h)} mm)`
          )
        : L(
            `✅ ${p.op === "cut" ? "Corte Extruido" : p.op === "intersect" ? "Intersección" : "Extrusión"} aplicada (${r1(feat.h)} mm)`,
            `✅ Extrude applied (${r1(feat.h)} mm)`
          ),
    });
  }

  // ---- 2) Diálogo EMPALME CURVO REAL / FILLET (F) ----
  function openFilletDialog(feat, preSnap) {
    if (!feat) return;
    const hasRectEnts = feat.type === "sketch_feature" && (feat.entities || []).some((e) => e.kind === "rect");
    const initCornerR = feat.type === "box"
      ? (Number(feat.fillet) || 2)
      : hasRectEnts
      ? Number((feat.entities || []).find((e) => e.kind === "rect")?.fillet || 0)
      : 0;
    const initEdgeR = Number(feat.edge_fillet_mm) > 0 ? Number(feat.edge_fillet_mm) : 1.8;
    openOpDialog({
      kind: "fillet",
      icon: "fillet_3d",
      title: L("EMPALME REDONDEADO / FILLET (F)", "ROUNDED FILLET (F)"),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: {
        radius: initEdgeR,
        corner_r: initCornerR,
        smooth: Number(feat.smooth) || 0,
      },
      getFields: () => {
        const out = [
          { type: "number", key: "radius", label: L("Radio Bordes 3D (Curvo)", "3D Edge Fillet Radius"), unit: "mm", min: 0, max: 16, sMin: 0, sMax: 8, step: 0.2, slider: true },
        ];
        if (feat.type === "box" || hasRectEnts) {
          out.push({ type: "number", key: "corner_r", label: L("Radio Esquinas Verticales", "Vertical Corner Radius"), unit: "mm", min: 0, max: 35, sMin: 0, sMax: 20, step: 0.5, slider: true });
        }
        out.push({ type: "number", key: "smooth", label: L("Fusión Suave entre Cuerpos", "CSG Body Blend"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true });
        return out;
      },
      onApply: (p) => {
        const rv = Math.max(0, Number(p.radius) || 0);
        const cr = Math.max(0, Number(p.corner_r) || 0);
        feat.edge_fillet_mm = rv;
        if (rv > 0.05) feat.chamfer_mm = 0;
        feat.smooth = Math.max(0, Number(p.smooth) || 0);
        if (feat.type === "box") {
          feat.fillet = cr;
        } else if (hasRectEnts) {
          for (const e of feat.entities || []) {
            if (e.kind === "rect") e.fillet = cr;
          }
        }
      },
      getDoneMsg: (p) => L(`✅ Empalme (Fillet) curvo aplicado: R=${r1(p.radius)} mm`, `✅ Rounded Fillet applied: R=${r1(p.radius)} mm`),
    });
  }

  // ---- 2B) Diálogo FILLET MÚLTIPLE (Ctrl+Clic en múltiples caras/aristas) ----
  function openMultiFilletDialog(featureIds, preSnap) {
    const uniq = Array.from(new Set(featureIds)).map((id) => st.features.find((x) => x.id === id)).filter(Boolean);
    if (!uniq.length) return;
    if (uniq.length === 1) { openFilletDialog(uniq[0], preSnap); return; }
    openOpDialog({
      kind: "fillet",
      icon: "fillet_3d",
      title: L(`EMPALME / FILLET (${uniq.length} cuerpos)`, `FILLET (${uniq.length} bodies)`),
      subtitle: uniq.map((f) => f.name || f.type).join(" + ").slice(0, 48),
      preSnap,
      targetId: uniq[0].id,
      targetIds: uniq.map((f) => f.id),
      params: { radius: 1.8, smooth: 0 },
      getFields: () => [
        { type: "number", key: "radius", label: L("Radio Fillet 3D", "3D Fillet Radius"), unit: "mm", min: 0, max: 16, sMin: 0, sMax: 8, step: 0.2, slider: true },
        { type: "number", key: "smooth", label: L("Fusión Suave (CSG)", "3D CSG Blend"), unit: "mm", min: 0, max: 8, sMin: 0, sMax: 6, step: 0.5, slider: true },
      ],
      onApply: (p) => {
        const rv = Math.max(0, Number(p.radius) || 0);
        const sm = Math.max(0, Number(p.smooth) || 0);
        for (const f of uniq) {
          f.edge_fillet_mm = rv;
          if (rv > 0.05) f.chamfer_mm = 0;
          f.smooth = sm;
        }
      },
      getDoneMsg: (p) => L(`✅ Fillet aplicado a ${uniq.length} cuerpos (R=${r1(p.radius)} mm)`, `✅ Fillet applied to ${uniq.length} bodies`),
    });
  }

  // ---- 2C) Diálogo CHAFLÁN 45° (CHAMFER — bisel recto distinto del Fillet curvo!) ----
  function openChamferDialog(feat, preSnap) {
    if (!feat) return;
    const initChm = Number(feat.chamfer_mm) > 0 ? Number(feat.chamfer_mm) : 1.6;
    openOpDialog({
      kind: "chamfer",
      icon: "chamfer",
      title: L("CHAFLÁN 45° (CHAMFER)", "45° CHAMFER"),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: { dist: initChm },
      getFields: () => [
        { type: "number", key: "dist", label: L("Distancia Chaflán 45°", "45° Chamfer Distance"), unit: "mm", min: 0, max: 16, sMin: 0, sMax: 8, step: 0.2, slider: true },
      ],
      onApply: (p) => {
        const dv = Math.max(0, Number(p.dist) || 0);
        feat.chamfer_mm = dv;
        if (dv > 0.05) feat.edge_fillet_mm = 0;
      },
      getDoneMsg: (p) => L(`✅ Chaflán 45° aplicado: ${r1(p.dist)} mm`, `✅ 45° Chamfer applied: ${r1(p.dist)} mm`),
    });
  }

  function openMultiChamferDialog(featureIds, preSnap) {
    const uniq = Array.from(new Set(featureIds)).map((id) => st.features.find((x) => x.id === id)).filter(Boolean);
    if (!uniq.length) return;
    if (uniq.length === 1) { openChamferDialog(uniq[0], preSnap); return; }
    openOpDialog({
      kind: "chamfer",
      icon: "chamfer",
      title: L(`CHAFLÁN 45° (${uniq.length} cuerpos)`, `CHAMFER (${uniq.length} bodies)`),
      subtitle: uniq.map((f) => f.name || f.type).join(" + ").slice(0, 48),
      preSnap,
      targetId: uniq[0].id,
      targetIds: uniq.map((f) => f.id),
      params: { dist: 1.6 },
      getFields: () => [
        { type: "number", key: "dist", label: L("Distancia Chaflán 45°", "45° Chamfer Distance"), unit: "mm", min: 0, max: 16, sMin: 0, sMax: 8, step: 0.2, slider: true },
      ],
      onApply: (p) => {
        const dv = Math.max(0, Number(p.dist) || 0);
        for (const f of uniq) {
          f.chamfer_mm = dv;
          if (dv > 0.05) f.edge_fillet_mm = 0;
        }
      },
      getDoneMsg: (p) => L(`✅ Chaflán aplicado a ${uniq.length} cuerpos (${r1(p.dist)} mm)`, `✅ Chamfer applied`),
    });
  }

  // ---- 3) Diálogo UNIVERSAL VACIADO / SHELL (1 o múltiples cuerpos!) ----
  function openShellDialog(featOrList, preSnap) {
    const feats = Array.isArray(featOrList) ? featOrList.filter(Boolean) : featOrList ? [featOrList] : [];
    if (!feats.length) return;
    const feat = feats[0];
    const isMulti = feats.length > 1;
    const isSketch = feat.type === "sketch_feature";
    openOpDialog({
      kind: "shell",
      icon: "shell",
      title: isMulti ? L(`VACIADO / SHELL (${feats.length} cuerpos)`, `SHELL (${feats.length} bodies)`) : L("VACIADO / CARCASA (SHELL)", "SHELL"),
      subtitle: isMulti ? feats.map((f) => f.name || f.type).join(" + ").slice(0, 48) : (feat.name || L("Carcasa hueca", "Hollow shell")),
      preSnap,
      targetId: feat.id,
      targetIds: feats.map((f) => f.id),
      params: {
        wall_mm: Number(isSketch ? feat.wall_mm : feat.shell_wall_mm) || 2.4,
        floor_mm: Number(isSketch ? feat.floor_mm : feat.shell_floor_mm) || 2.2,
        h: Number(feat.h || feat.diam) || 20,
      },
      getFields: () => {
        const out = [
          { type: "number", key: "wall_mm", label: L("Grosor de Pared", "Wall Thickness"), unit: "mm", min: 0.8, max: 15, sMin: 1, sMax: 10, step: 0.2, slider: true },
          { type: "number", key: "floor_mm", label: L("Grosor de Piso", "Floor Thickness"), unit: "mm", min: 0.8, max: 25, sMin: 1, sMax: 12, step: 0.2, slider: true },
        ];
        if (!isMulti && feat.type !== "sphere" && feat.type !== "torus") {
          out.push({ type: "number", key: "h", label: L("Altura Total", "Total Height"), unit: "mm", min: 3, max: 220, sMin: 4, sMax: 80, step: 1, slider: true });
        }
        return out;
      },
      onApply: (p) => {
        const wall = Math.max(0.8, Number(p.wall_mm) || 2.4);
        const floor = Math.max(0.8, Number(p.floor_mm) || 2.2);
        for (const f of feats) {
          if (f.type === "sketch_feature") {
            f.mode_3d = "shell";
            f.wall_mm = wall;
            f.floor_mm = floor;
            if (!isMulti) f.h = Math.max(3, Number(p.h) || 20);
          } else {
            f.shell_wall_mm = wall;
            f.shell_floor_mm = floor;
            if (!isMulti && f.type !== "sphere" && f.type !== "torus") {
              f.h = Math.max(3, Number(p.h) || Number(f.h) || 16);
            }
          }
        }
      },
      getDoneMsg: (p) => isMulti
        ? L(`✅ Vaciado aplicado a ${feats.length} cuerpos (pared ${r1(p.wall_mm)} mm)`, `✅ Shell applied to ${feats.length} bodies`)
        : L(`✅ Vaciado (Shell) aplicado: pared ${r1(p.wall_mm)} mm · piso ${r1(p.floor_mm)} mm`, `✅ Shell applied: wall ${r1(p.wall_mm)} mm`),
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

  // ---- 6) Diálogo BARRENO / TORNILLO (H) (1 o múltiples caras!) ----
  function openHoleDialog(featOrList, preSnap, faceCtxOrList = null) {
    const feats = Array.isArray(featOrList) ? featOrList.filter(Boolean) : featOrList ? [featOrList] : [];
    if (!feats.length) return;
    const feat = feats[0];
    const isMulti = feats.length > 1;
    const faceCtxs = Array.isArray(faceCtxOrList) ? faceCtxOrList : feats.map(() => faceCtxOrList);
    openOpDialog({
      kind: "hole",
      icon: "hole",
      title: isMulti ? L(`BARRENOS (${feats.length} caras)`, `HOLES (${feats.length} faces)`) : L("BARRENO / TORNILLO (H)", "HOLE (H)"),
      subtitle: isMulti ? L(`${feats.length} barrenos métricos simultáneos`, `${feats.length} metric holes`) : (faceCtxs[0] ? faceCtxs[0].label : (feat.name || L("Barreno Métrico", "Metric Hole"))),
      preSnap,
      targetId: feat.id,
      targetIds: feats.map((f) => f.id),
      params: {
        metric: feat.metric || "M4",
        head_type: feat.head_type || "through",
        h: Number(feat.h) || 16,
        x: r1(feat.x || 0),
        y: r1(feat.y || 0),
      },
      getFields: () => {
        const fields = [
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
        ];
        if (!isMulti) {
          fields.push(
            { type: "number", key: "x", label: "Pos X", unit: "mm", min: -120, max: 120, step: 1, slider: false },
            { type: "number", key: "y", label: "Pos Y", unit: "mm", min: -120, max: 120, step: 1, slider: false }
          );
        }
        return fields;
      },
      onApply: (p) => {
        feats.forEach((f, idx) => {
          const fc = faceCtxs[idx] || null;
          f.metric = p.metric || "M4";
          f.head_type = p.head_type || "through";
          f.h = Math.max(2, Number(p.h) || 16);
          if (!isMulti) {
            f.x = Number(p.x) || 0;
            f.y = Number(p.y) || 0;
          }
          f.name = isMulti ? L(`Barreno ${f.metric} #${idx + 1}`, `${f.metric} Hole #${idx + 1}`) : L(`Barreno ${f.metric}`, `${f.metric} Hole`);
          if (fc && fc.plane === "XY") {
            f.z = fc.normalCad.z >= 0 ? r1(fc.centerCad.z - f.h + 2) : r1(fc.centerCad.z - 2);
          } else if (fc && (fc.plane === "XZ" || fc.plane === "YZ")) {
            f.z = r1(fc.clickCad.z - f.h * 0.5);
          }
        });
      },
      getDoneMsg: (p) => isMulti
        ? L(`✅ ${feats.length} barrenos ${p.metric} aplicados (${r1(p.h)} mm)`, `✅ ${feats.length} ${p.metric} Holes applied`)
        : L(`✅ Barreno ${p.metric} aplicado (${r1(p.h)} mm)`, `✅ ${p.metric} Hole applied (${r1(p.h)} mm)`),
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
      getDoneMsg: () => L(`✅ ${cp.name} creado`, `✅ ${cp.name} created`),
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

  // ---- 8B) Diálogo MOVER / COPIAR (M) estilo Fusion 360 ----
  function openMoveCopyDialog(srcFeat, preSnap) {
    if (!srcFeat) return;
    const baseFeatures = deepClone(st.features);
    const copyId = uid();
    openOpDialog({
      kind: "move_copy",
      icon: "move",
      title: L("MOVER / COPIAR (M)", "MOVE / COPY (M)"),
      subtitle: srcFeat.name || srcFeat.type,
      preSnap,
      targetId: srcFeat.id,
      params: { mode: "move", dx: 0, dy: 0, dz: 0, drx: 0, dry: 0, drz: 0 },
      getFields: () => [
        {
          type: "pills", key: "mode", label: L("Modo", "Mode"),
          options: [
            { value: "move", label: `↔ ${L("Mover", "Move")}` },
            { value: "copy", label: `📋 ${L("Crear Copia", "Create Copy")}` },
          ],
        },
        { type: "number", key: "dx", label: "ΔX", unit: "mm", min: -200, max: 200, sMin: -60, sMax: 60, step: 1, slider: true },
        { type: "number", key: "dy", label: "ΔY", unit: "mm", min: -200, max: 200, sMin: -60, sMax: 60, step: 1, slider: true },
        { type: "number", key: "dz", label: "ΔZ", unit: "mm", min: -200, max: 200, sMin: -60, sMax: 60, step: 1, slider: true },
        { type: "number", key: "drz", label: L("Giro Z°", "Rotate Z°"), unit: "°", min: -180, max: 180, sMin: -180, sMax: 180, step: 5, slider: true },
      ],
      onApply: (p) => {
        st.features = deepClone(baseFeatures);
        const orig = st.features.find((x) => x.id === srcFeat.id);
        if (!orig) return;
        const target = p.mode === "copy" ? { ...deepClone(orig), id: copyId, name: `${orig.name || orig.type} (Copia)` } : orig;
        target.x = r1((Number(orig.x) || 0) + (Number(p.dx) || 0));
        target.y = r1((Number(orig.y) || 0) + (Number(p.dy) || 0));
        target.z = r1((Number(orig.z) || 0) + (Number(p.dz) || 0));
        if (target.anchor_x !== undefined) target.anchor_x = r1((Number(orig.anchor_x) || 0) + (Number(p.dx) || 0));
        if (target.anchor_y !== undefined) target.anchor_y = r1((Number(orig.anchor_y) || 0) + (Number(p.dy) || 0));
        if (target.anchor_z !== undefined) target.anchor_z = r1((Number(orig.anchor_z) || 0) + (Number(p.dz) || 0));
        target.rz = r1(((Number(orig.rz) || 0) + (Number(p.drz) || 0)) % 360);
    if (p.mode === "copy") {
      target.face_attach = null;
      st.features.push(target);
      st.selectedId = copyId;
    } else {
      if (target.face_attach) {
        const fp = String(target.face_attach.plane || "XY").toUpperCase();
        const movedNorm = (fp === "XY" && Math.abs(Number(p.dz) || 0) > 0.01) || (fp === "XZ" && Math.abs(Number(p.dy) || 0) > 0.01) || (fp === "YZ" && Math.abs(Number(p.dx) || 0) > 0.01);
        if (movedNorm) target.face_attach = null;
      }
      st.selectedId = orig.id;
    }
      },
      getDoneMsg: (p) => p.mode === "copy"
        ? L(`✅ Copia creada en (${p.dx}, ${p.dy}, ${p.dz}) mm`, `✅ Copy created`)
        : L(`✅ Cuerpo movido (${p.dx}, ${p.dy}, ${p.dz}) mm`, `✅ Body moved`),
    });
  }

  // ---- 8C) Diálogo ESCALAR CUERPO (SCALE) ----
  function openScaleDialog(feat, preSnap) {
    if (!feat) return;
    const orig = deepClone(feat);
    openOpDialog({
      kind: "scale",
      icon: "scale",
      title: L("ESCALAR CUERPO (SCALE)", "SCALE BODY"),
      subtitle: feat.name || feat.type,
      preSnap,
      targetId: feat.id,
      params: { factor: 1.25 },
      getFields: () => [
        { type: "number", key: "factor", label: L("Factor de Escala", "Scale Factor"), unit: "×", min: 0.2, max: 4.0, sMin: 0.25, sMax: 3.0, step: 0.05, slider: true },
      ],
      onApply: (p) => {
        const k = Math.max(0.2, Math.min(4.0, Number(p.factor) || 1.0));
        for (const prop of ["w", "d", "h", "fillet", "diam", "outer_diam", "inner_diam", "bottom_diam", "top_diam", "major_diam", "tube_diam", "base_dist", "dist2", "wall_mm", "floor_mm", "shell_wall_mm", "shell_floor_mm"]) {
          if (orig[prop] !== undefined) feat[prop] = r1(Number(orig[prop]) * k);
        }
        if (orig.type === "sketch_feature" && Array.isArray(orig.entities)) {
          feat.entities = deepClone(orig.entities).map((e) => {
            const ne = { ...e };
            for (const ep of ["cx", "cy", "w", "h", "diam", "len", "fillet"]) {
              if (ne[ep] !== undefined) ne[ep] = r1(Number(ne[ep]) * k);
            }
            if (Array.isArray(ne.points)) {
              ne.points = ne.points.map((pt) => [r1(pt[0] * k), r1(pt[1] * k)]);
            }
            return ne;
          });
        }
      },
      getDoneMsg: (p) => L(`✅ Escala ×${p.factor} aplicada`, `✅ Scale ×${p.factor} applied`),
    });
  }

  // ---- 8D) Diálogo DIVIDIR CUERPO (SPLIT BODY) ----
  function openSplitBodyDialog(srcFeat, preSnap) {
    const baseFeatures = deepClone(st.features);
    const splitId = uid();
    const gb = srcFeat ? featureBoundsCad(srcFeat) : getGlobalBoundsCad();
    const spanX = Math.max(40, (gb.maxX - gb.minX) + 30);
    const spanY = Math.max(40, (gb.maxY - gb.minY) + 30);
    const spanZ = Math.max(30, (gb.maxZ - gb.minZ) + 20);
    const cx = r1(0.5 * (gb.minX + gb.maxX)), cy = r1(0.5 * (gb.minY + gb.maxY));
    openOpDialog({
      kind: "split_body",
      icon: "split_body",
      title: L("DIVIDIR CUERPO (SPLIT BODY)", "SPLIT BODY"),
      subtitle: srcFeat ? (srcFeat.name || srcFeat.type) : L("Corte por plano", "Split by plane"),
      preSnap,
      targetId: splitId,
      params: { plane: "YZ", offset: 0, gap_mm: 0.8 },
      getFields: () => [
        {
          type: "pills", key: "plane", label: L("Plano Divisor", "Splitting Plane"),
          options: [
            { value: "YZ", label: L("Plano X (YZ)", "X Plane (YZ)") },
            { value: "XZ", label: L("Plano Y (XZ)", "Y Plane (XZ)") },
            { value: "XY", label: L("Plano Z (XY)", "Z Plane (XY)") },
          ],
        },
        { type: "number", key: "offset", label: L("Posición Plano", "Plane Position"), unit: "mm", min: -120, max: 120, sMin: -50, sMax: 50, step: 0.5, slider: true },
        { type: "number", key: "gap_mm", label: L("Holgura de Corte", "Split Gap"), unit: "mm", min: 0.4, max: 8, sMin: 0.4, sMax: 4, step: 0.2, slider: true },
      ],
      onApply: (p) => {
        st.features = deepClone(baseFeatures);
        const gap = Math.max(0.4, Number(p.gap_mm) || 0.8);
        const off = Number(p.offset) || 0;
        let cutter;
        if (p.plane === "YZ") {
          cutter = { id: splitId, type: "box", op: "cut", name: L(`División X=${r1(off)}mm`, `Split X=${r1(off)}mm`), w: gap, d: spanY, h: spanZ, fillet: 0, x: r1(off), y: cy, z: r1(gb.minZ - 5), rx: 0, ry: 0, rz: 0, spool: 1, visible: true };
        } else if (p.plane === "XZ") {
          cutter = { id: splitId, type: "box", op: "cut", name: L(`División Y=${r1(off)}mm`, `Split Y=${r1(off)}mm`), w: spanX, d: gap, h: spanZ, fillet: 0, x: cx, y: r1(off), z: r1(gb.minZ - 5), rx: 0, ry: 0, rz: 0, spool: 1, visible: true };
        } else {
          const zCut = off === 0 ? r1(0.5 * (gb.minZ + gb.maxZ)) : r1(off);
          cutter = { id: splitId, type: "box", op: "cut", name: L(`División Z=${zCut}mm`, `Split Z=${zCut}mm`), w: spanX, d: spanY, h: gap, fillet: 0, x: cx, y: cy, z: r1(zCut - gap * 0.5), rx: 0, ry: 0, rz: 0, spool: 1, visible: true };
        }
        st.features.push(cutter);
        st.selectedId = splitId;
      },
      getDoneMsg: (p) => L(`✅ Cuerpo dividido en plano ${p.plane} (${r1(p.offset)} mm)`, `✅ Body split on ${p.plane} plane`),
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
  function openTextDialog(featOrList, preSnap) {
    const feats = Array.isArray(featOrList) ? featOrList.filter(Boolean) : featOrList ? [featOrList] : [];
    if (!feats.length) return;
    const feat = feats[0];
    const isMulti = feats.length > 1;
    openOpDialog({
      kind: "text",
      icon: "primitives",
      title: isMulti ? L(`TEXTO 3D (${feats.length} caras)`, `3D TEXT (${feats.length} faces)`) : L("TEXTO 3D", "3D TEXT"),
      subtitle: L("Relieve o grabado exacto en mm", "Exact emboss or engrave in mm"),
      preSnap,
      targetId: feat.id,
      targetIds: feats.map((f) => f.id),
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
        for (const f of feats) {
          f.text = String(p.text || "PRO").slice(0, 16);
          f.op = p.op || "join";
          f.w = Math.max(8, Number(p.w) || 36);
          f.d = Math.max(5, Number(p.d) || 12);
          f.h = Math.max(0.6, Number(p.h) || 1.8);
        }
      },
      getDoneMsg: (p) => isMulti
        ? L(`✅ Texto "${p.text}" aplicado en ${feats.length} caras`, `✅ Text "${p.text}" applied to ${feats.length} faces`)
        : L(`✅ Texto "${p.text}" aplicado (${r1(p.h)} mm)`, `✅ Text "${p.text}" applied`),
    });
  }

  // ---- 12) Diálogo PRIMITIVA 3D (Caja, Cilindro, Tubo, Toroide, Cono, Esfera, Cuña) ----
  function openPrimitiveDialog(feat, preSnap) {
    const titles = {
      box: L("CAJA (BOX)", "BOX"),
      cylinder: L("CILINDRO (CYLINDER)", "CYLINDER"),
      tube: L("TUBO / ANILLO (TUBE)", "TUBE"),
      torus: L("TOROIDE / DONA (TORUS)", "TORUS"),
      cone: L("CONO (CONE)", "CONE"),
      sphere: L("ESFERA (SPHERE)", "SPHERE"),
      wedge: L("CUÑA (WEDGE)", "WEDGE"),
    };
    openOpDialog({
      kind: "primitive",
      icon: feat.type === "torus" ? "torus" : "primitives",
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
        major_diam: Number(feat.major_diam) || 32,
        tube_diam: Number(feat.tube_diam) || 8,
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
        } else if (feat.type === "torus") {
          out.push({ type: "number", key: "major_diam", label: L("Ø Exterior Total", "Outer Ø"), unit: "mm", min: 8, max: 220, sMin: 12, sMax: 100, step: 1, slider: true });
          out.push({ type: "number", key: "tube_diam", label: L("Ø Sección Aro", "Tube Ø"), unit: "mm", min: 2, max: 80, sMin: 2, sMax: 36, step: 0.5, slider: true });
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
        else if (feat.type === "torus") { feat.major_diam = Math.max(6, Number(p.major_diam) || 32); feat.tube_diam = Math.max(1.5, Math.min(feat.major_diam * 0.48, Number(p.tube_diam) || 8)); }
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
    const grp = getGroupFeaturesFor(feat);
    const isMulti = grp.length > 1;
    st.selectedId = grp[0].id;
    if (feat.type === "sketch_feature") {
      const m = String(feat.mode_3d || "extrude").toLowerCase();
      if (m === "sketch_only") { openSketchEditorFor(feat, false); return; }
      if (m === "revolve") { openRevolveDialog(feat, preSnap); return; }
      if (m === "shell") { openShellDialog(isMulti ? grp : feat, preSnap); return; }
      if (m === "loft") { openLoftDialog(feat, preSnap); return; }
      openExtrudeDialog(isMulti ? grp : feat, preSnap, null);
      return;
    }
    if (feat.type === "screw_hole") { openHoleDialog(isMulti ? grp : feat, preSnap, null); return; }
    if (feat.type === "text") { openTextDialog(isMulti ? grp : feat, preSnap); return; }
    if (Number(feat.shell_wall_mm) > 0) { openShellDialog(isMulti ? grp : feat, preSnap); return; }
    if (isMulti && ["box", "cylinder", "tube", "cone"].includes(feat.type)) {
      openExtrudeDialog(grp, preSnap, null);
      return;
    }
    openPrimitiveDialog(feat, preSnap);
  }

  // =========================================================================
  // ANCLAJE PARAMÉTRICO A CARAS 3D ESTILO FUSION 360:
  // Al modificar la extrusión/altura de un cuerpo padre, todos los bocetos,
  // extrusiones, cortes, barrenos y textos apoyados en sus caras se desplazan
  // automáticamente pegados a esa cara (incluso en cadena!).
  // =========================================================================
  function makeFaceAttach(face) {
    if (!face || !face.featureId) return null;
    const plane = String(face.plane || "XY").toUpperCase();
    let sign = 1;
    if (plane === "XY") sign = face.normalCad.z >= 0 ? 1 : -1;
    else if (plane === "XZ") sign = face.normalCad.y >= 0 ? 1 : -1;
    else sign = face.normalCad.x >= 0 ? 1 : -1;
    return { parentId: face.featureId, plane, sign };
  }

  function syncParametricFaceAttachments() {
    if (!st.features || !st.features.length) return;
    const byId = new Map(st.features.map((x) => [x.id, x]));
    for (const f of st.features) {
      let attach = f.face_attach || null;
      if (!attach && f.source_sketch_id) {
        const src = byId.get(f.source_sketch_id);
        if (src && src.face_attach) attach = src.face_attach;
      }
      if (!attach || !attach.parentId || attach.parentId === f.id) continue;
      const parent = byId.get(attach.parentId);
      if (!parent) continue;

      const pb = featureBoundsCad(parent);
      const plane = String(attach.plane || "XY").toUpperCase();
      const sign = Number(attach.sign) >= 0 ? 1 : -1;
      const targetCoord =
        plane === "XY" ? (sign > 0 ? pb.maxZ : pb.minZ)
        : plane === "XZ" ? (sign > 0 ? pb.maxY : pb.minY)
        : (sign > 0 ? pb.maxX : pb.minX);
      const targetR = r1(targetCoord);

      const isSketchOnly =
        f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only";
      if (isSketchOnly) {
        if (plane === "XY") { if (Math.abs((Number(f.z) || 0) - targetR) > 0.01) f.z = targetR; }
        else if (plane === "XZ") { if (Math.abs((Number(f.y) || 0) - targetR) > 0.01) f.y = targetR; }
        else { if (Math.abs((Number(f.x) || 0) - targetR) > 0.01) f.x = targetR; }
        continue;
      }

      if (f.type === "screw_hole") {
        const hh = Number(f.h) || 16;
        if (plane === "XY") {
          const nz = sign >= 0 ? r1(targetCoord - hh + 2) : r1(targetCoord - 2);
          if (Math.abs((Number(f.z) || 0) - nz) > 0.01) f.z = nz;
        } else if (plane === "XZ") {
          if (Math.abs((Number(f.y) || 0) - targetR) > 0.01) f.y = targetR;
        } else {
          if (Math.abs((Number(f.x) || 0) - targetR) > 0.01) f.x = targetR;
        }
        continue;
      }

      if (f.type === "text") {
        if (plane === "XY") {
          const nz = sign >= 0 ? r1(targetCoord - 0.2) : r1(targetCoord - (Number(f.h) || 1.6) + 0.2);
          if (Math.abs((Number(f.z) || 0) - nz) > 0.01) f.z = nz;
        } else if (plane === "XZ") {
          const ny = r1(targetCoord + (sign >= 0 ? 0.6 : -0.6));
          if (Math.abs((Number(f.y) || 0) - ny) > 0.01) f.y = ny;
        } else {
          const nx = r1(targetCoord + (sign >= 0 ? 0.6 : -0.6));
          if (Math.abs((Number(f.x) || 0) - nx) > 0.01) f.x = nx;
        }
        continue;
      }

      const mode = f.type === "sketch_feature" ? String(f.mode_3d || "extrude").toLowerCase() : "extrude";
      if (mode === "extrude") {
        ensureExtrudeAnchor(f);
        const curAnchor = plane === "XY" ? Number(f.anchor_z) : plane === "XZ" ? Number(f.anchor_y) : Number(f.anchor_x);
        if (Math.abs((curAnchor || 0) - targetR) > 0.01) {
          if (plane === "XY") f.anchor_z = targetR;
          else if (plane === "XZ") f.anchor_y = targetR;
          else f.anchor_x = targetR;
          f.face_normal_sign = sign;
          if ((f.extent_type || "distance") === "distance") {
            applyExtrudeSpanFromAnchor(f);
          } else {
            applyExtrudeExtent(f);
          }
        }
      } else {
        if (plane === "XY") { if (Math.abs((Number(f.z) || 0) - targetR) > 0.01) f.z = targetR; }
        else if (plane === "XZ") { if (Math.abs((Number(f.y) || 0) - targetR) > 0.01) f.y = targetR; }
        else { if (Math.abs((Number(f.x) || 0) - targetR) > 0.01) f.x = targetR; }
      }
    }
    // También re-sincronizar operaciones con "Hasta Objeto" ancladas a una cara paramétrica
    for (const f of st.features) {
      if (f.extent_type === "to_object" && f.extent_face_ref && f.extent_face_ref.parentId) {
        applyExtrudeExtent(f);
      }
    }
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
    const ax = r1((Number(sketchFeat.x) || 0) + dx);
    const ay = r1((Number(sketchFeat.y) || 0) + dy);
    const az = r1((Number(sketchFeat.z) || 0) + dz);
    const initDist = mode3d === "shell" || mode3d === "loft" ? 20 : 10;
    const inheritedAttach = sketchFeat.face_attach ? { ...sketchFeat.face_attach } : null;
    const newOp = {
      id: uid(), type: "sketch_feature", source_sketch_id: sketchFeat.id, profile_idx: profileIdx,
      face_attach: inheritedAttach,
      face_normal_sign: inheritedAttach ? inheritedAttach.sign : (sketchFeat.face_normal_sign || 0),
      name: `${modeLabels[mode3d] || "Extrusión"} ${count}`,
      op: opType, op_mode: "auto", manual_op: opType, plane, mode_3d: mode3d, extent_type: "distance", ext_dir: "normal", sym_mode: "half", symmetric: false,
      h: initDist, base_dist: initDist, dist2: r1(initDist * 0.5),
      anchor_x: ax, anchor_y: ay, anchor_z: az,
      taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0, revolve_deg: 360, wall_mm: 2.6, floor_mm: 2.4, top_scale: 0.65,
      x: ax, y: ay, z: az,
      rx: Number(sketchFeat.rx) || 0, ry: Number(sketchFeat.ry) || 0, rz: Number(sketchFeat.rz) || 0,
      spool: Number(sketchFeat.spool) || 1, smooth: 0, visible: true, entities: res.entities,
    };
    insertFeatureAtTimeline(newOp, false);
    if (mode3d === "extrude") applyExtrudeSpanFromAnchor(newOp, null);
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
    nf.face_attach = makeFaceAttach(face);
    nf.face_normal_sign = nf.face_attach ? nf.face_attach.sign : 0;
    nf.x = r1(face.centerCad.x);
    nf.y = r1(face.centerCad.y);
    nf.z = face.plane === "XY" ? r1(face.centerCad.z) : r1(face.boundsCad.minZ);
    nf.name = L(`Boceto en ${face.label}`, `Sketch on ${face.label}`);
    insertFeatureAtTimeline(nf);
    openSketchEditorFor(nf, true);
  }

  /**
   * Ejecuta Extruir / Cortar / Carcasa / Loft / Revolución sobre 1 o MÚLTIPLES perfiles de Boceto 2D seleccionados.
   */
  function createOperationFromSelectedProfiles(mode3d, opType = "join") {
    const profs = (st.selectedProfiles && st.selectedProfiles.length)
      ? st.selectedProfiles.slice()
      : (st.selectedProfile ? [st.selectedProfile] : []);
    if (!profs.length) return;
    if (profs.length === 1) {
      const sk = st.features.find((x) => x.id === profs[0].featureId);
      if (sk) createOperationFromSketchProfile(sk, mode3d, opType, profs[0].profileIdx);
      return;
    }
    const preSnap = snapshot3D();
    const created = [];
    const gid = uid("grp");
    const stepNum = buildTimelineEntries().length + 1;
    const modeLabels = {
      extrude: opType === "cut" ? L("Corte", "Cut") : L("Extrusión", "Extrude"),
      revolve: L("Revolución", "Revolve"),
      shell: L("Carcasa", "Shell"),
      loft: L("Loft", "Loft"),
    };
    const grpLabel = `${modeLabels[mode3d] || L("Extrusión", "Extrude")} ${stepNum}`;
    profs.forEach((pr, idx) => {
      const sketchFeat = st.features.find((x) => x.id === pr.featureId);
      if (!sketchFeat) return;
      const plane = String(sketchFeat.plane || "XY").toUpperCase();
      const res = extractProfileEntitiesFromSketch(sketchFeat, pr.profileIdx);
      if (!res.entities.length) return;
      let dx = 0, dy = 0, dz = 0;
      if (plane === "XY") { dx = res.dU; dy = res.dV; }
      else if (plane === "XZ") { dx = res.dU; dz = res.dV; }
      else if (plane === "YZ") { dy = res.dU; dz = res.dV; }
      const ax = r1((Number(sketchFeat.x) || 0) + dx);
      const ay = r1((Number(sketchFeat.y) || 0) + dy);
      const az = r1((Number(sketchFeat.z) || 0) + dz);
      const initDist = mode3d === "shell" || mode3d === "loft" ? 20 : 10;
      const inheritedAttach = sketchFeat.face_attach ? { ...sketchFeat.face_attach } : null;
      const newOp = {
        id: uid(), group_id: gid, group_label: grpLabel,
        type: "sketch_feature", source_sketch_id: sketchFeat.id, profile_idx: pr.profileIdx,
        face_attach: inheritedAttach,
        face_normal_sign: inheritedAttach ? inheritedAttach.sign : (sketchFeat.face_normal_sign || 0),
        name: `${grpLabel} (${idx + 1}/${profs.length})`,
        op: opType, op_mode: "auto", manual_op: opType, plane, mode_3d: mode3d, extent_type: "distance", ext_dir: "normal", sym_mode: "half", symmetric: false,
        h: initDist, base_dist: initDist, dist2: r1(initDist * 0.5),
        anchor_x: ax, anchor_y: ay, anchor_z: az,
        taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0, revolve_deg: 360, wall_mm: 2.6, floor_mm: 2.4, top_scale: 0.65,
        x: ax, y: ay, z: az,
        rx: Number(sketchFeat.rx) || 0, ry: Number(sketchFeat.ry) || 0, rz: Number(sketchFeat.rz) || 0,
        spool: Number(sketchFeat.spool) || 1, smooth: 0, visible: true, entities: res.entities,
      };
      insertFeatureAtTimeline(newOp, false);
      if (mode3d === "extrude") applyExtrudeSpanFromAnchor(newOp, null);
      created.push(newOp);
    });
    if (!created.length) return;
    st.selectedId = created[0].id;
    if (mode3d === "shell") openShellDialog(created, preSnap);
    else if (mode3d === "revolve") openRevolveDialog(created[0], preSnap);
    else if (mode3d === "loft") openLoftDialog(created[0], preSnap);
    else openExtrudeDialog(created, preSnap, null);
  }

  /**
   * Construye la característica 3D exacta para una cara seleccionada (usado para 1 o múltiples caras!).
   */
  function buildFeatureForSelectedFace(face, isCut, dist, count) {
    const parent = st.features.find((x) => x.id === face.featureId);
    const op = isCut ? "cut" : "join";
    const faceAttach = makeFaceAttach(face);
    const base = {
      id: uid(), op, op_mode: "auto", manual_op: op, rx: 0, ry: 0, rz: 0, spool: parent ? parent.spool || 1 : 1, smooth: 0, visible: true,
      ext_dir: "normal", sym_mode: "half", symmetric: false, base_dist: dist, dist2: 5,
      face_attach: faceAttach,
      face_normal_sign: faceAttach ? faceAttach.sign : 0,
    };

    // 1) Si viene de la malla booleana CSG tallada y tiene lazos de frontera exactos (incluye agujeros previos!)
    if (face.fromCsg && face.boundaryLoops && face.boundaryLoops.length > 0) {
      const scaleLoop = isCut ? 0.68 : 1.0;
      const ents = (isCut ? [face.boundaryLoops[0]] : face.boundaryLoops).map((lp, idx) => ({
        id: uid("e"),
        kind: "polyline",
        role: idx === 0 ? "add" : "hole",
        points: lp.points.map((pt) => [r1(pt[0] * scaleLoop), r1(pt[1] * scaleLoop)]),
      }));
      const eb = sketchEntitiesBounds2D(ents, 0);
      const loopSpanV = Math.max(2, eb.vmax - eb.vmin);
      return {
        ...base, type: "sketch_feature", plane: face.plane, mode_3d: "extrude", extent_type: "distance",
        name: isCut ? L(`Corte Cara ${count}`, `Cut Face ${count}`) : L(`Extrusión Cara ${count}`, `Extrude Face ${count}`),
        h: dist, taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0,
        x: r1(face.centerCad.x), y: r1(face.centerCad.y),
        z: r1(face.plane === "XY" ? face.centerCad.z : face.centerCad.z - loopSpanV * 0.5),
        entities: ents,
      };
    }
    if (parent && parent.type === "sketch_feature" && String(parent.plane || "XY").toUpperCase() === face.plane && (parent.entities || []).length) {
      // 2) Boceto 3D en el mismo plano -> clonar entidades exactas!
      return {
        ...base, type: "sketch_feature", plane: face.plane, mode_3d: "extrude", extent_type: "distance",
        name: isCut ? L(`Corte Cara ${count}`, `Cut Face ${count}`) : L(`Extrusión Cara ${count}`, `Extrude Face ${count}`),
        h: dist, taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: isCut ? -2.0 : 0,
        x: Number(parent.x) || 0, y: Number(parent.y) || 0, z: Number(parent.z) || 0,
        entities: deepClone(parent.entities),
      };
    }
    if (parent && (parent.type === "cylinder" || parent.type === "tube" || parent.type === "cone") && face.plane === "XY") {
      // 3) Cilindro / Tubo / Cono -> extruir o cortar redondo exacto!
      if (parent.type === "tube" && !isCut) {
        return { ...base, type: "tube", name: L(`Extrusión Tubo ${count}`, `Extrude Tube ${count}`), outer_diam: Number(parent.outer_diam) || r1(face.spanCad.x), inner_diam: Number(parent.inner_diam) || r1(face.spanCad.x * 0.6), h: dist, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: r1(face.centerCad.z) };
      }
      const diam = Math.max(4, r1(face.spanCad.x * (isCut ? 0.68 : 1.0)));
      return { ...base, type: "cylinder", name: isCut ? L(`Corte Circular ${count}`, `Round Cut ${count}`) : L(`Extrusión Circular ${count}`, `Round Extrude ${count}`), diam, h: dist, sides: parent.sides || 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: r1(face.centerCad.z) };
    }
    if (face.boundaryLoops && face.boundaryLoops.length > 0) {
      // 4) Frontera poligonal exacta de la cara clicada (tanto Unir como Cortar!)
      const scaleLoop = isCut ? 0.68 : 1.0;
      const ents = (isCut ? [face.boundaryLoops[0]] : face.boundaryLoops).map((lp, idx) => ({
        id: uid("e"), kind: "polyline", role: idx === 0 ? "add" : "hole",
        points: lp.points.map((pt) => [r1(pt[0] * scaleLoop), r1(pt[1] * scaleLoop)]),
      }));
      const eb = sketchEntitiesBounds2D(ents, 0);
      const loopSpanV = Math.max(2, eb.vmax - eb.vmin);
      return {
        ...base, type: "sketch_feature", plane: face.plane, mode_3d: "extrude", extent_type: "distance",
        name: isCut ? L(`Corte Cara ${count}`, `Cut Face ${count}`) : L(`Extrusión Cara ${count}`, `Extrude Face ${count}`),
        h: dist, taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0,
        x: r1(face.centerCad.x), y: r1(face.centerCad.y),
        z: r1(face.plane === "XY" ? face.centerCad.z : face.centerCad.z - loopSpanV * 0.5),
        entities: ents,
      };
    }
    const scale = isCut ? 0.65 : 0.98;
    if (face.plane === "XY") {
      return { ...base, type: "box", name: L(`Corte Cara ${count}`, `Face Cut ${count}`), w: Math.max(4, r1(face.spanCad.x * scale)), d: Math.max(4, r1(face.spanCad.y * scale)), h: dist, fillet: 0, x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: r1(face.centerCad.z) };
    }
    const uSpan = face.plane === "XZ" ? Math.max(4, r1(face.spanCad.x * scale)) : Math.max(4, r1(face.spanCad.y * scale));
    const vSpan = Math.max(4, r1(face.spanCad.z * scale));
    return {
      ...base, type: "sketch_feature", plane: face.plane, mode_3d: "extrude", extent_type: "distance",
      name: isCut ? L(`Corte Lateral ${count}`, `Side Cut ${count}`) : L(`Extrusión Lateral ${count}`, `Side Extrude ${count}`),
      h: dist, taper_deg: 0, edge_fillet_mm: 0, chamfer_mm: 0, offset_mm: 0,
      x: r1(face.centerCad.x), y: r1(face.centerCad.y), z: r1(face.centerCad.z - vSpan * 0.5),
      entities: [{ id: uid("e"), kind: "rect", role: "add", cx: 0, cy: 0, w: uSpan, h: vSpan, fillet: 0, angle: 0 }],
    };
  }

  /**
   * ¡EXTRUIR O CORTAR 1 O MÚLTIPLES CARAS SIMULTÁNEAMENTE SIGUIENDO LA FORMA EXACTA DE CADA CARA!
   */
  function extrudeSelectedFace(isCut = false) {
    const faces = (st.selectedFaces && st.selectedFaces.length)
      ? st.selectedFaces.slice()
      : (st.selectedFace ? [st.selectedFace] : []);
    if (!faces.length) return;
    const preSnap = snapshot3D();
    const faceSnaps = faces.map((fc) => deepClone(fc));
    const dist = 10;
    const stepNum = buildTimelineEntries().length + 1;
    const gid = faceSnaps.length > 1 ? uid("grp") : null;
    const grpLabel = isCut ? L(`Corte ${stepNum}`, `Cut ${stepNum}`) : L(`Extrusión ${stepNum}`, `Extrude ${stepNum}`);
    const created = [];
    faceSnaps.forEach((faceSnap, idx) => {
      const nf = buildFeatureForSelectedFace(faceSnap, isCut, dist, stepNum);
      if (gid) {
        nf.group_id = gid;
        nf.group_label = grpLabel;
        nf.name = `${grpLabel} (${idx + 1}/${faceSnaps.length})`;
      }
      insertFeatureAtTimeline(nf, false);
      ensureExtrudeAnchor(nf, faceSnap);
      applyExtrudeSpanFromAnchor(nf, faceSnap);
      created.push(nf);
    });
    if (!created.length) return;
    st.selectedId = created[0].id;
    openExtrudeDialog(created.length === 1 ? created[0] : created, preSnap, created.length === 1 ? faceSnaps[0] : faceSnaps);
  }

  function holeOnSelectedFace() {
    const faces = (st.selectedFaces && st.selectedFaces.length)
      ? st.selectedFaces.slice()
      : (st.selectedFace ? [st.selectedFace] : []);
    if (!faces.length) return;
    const preSnap = snapshot3D();
    const faceSnaps = faces.map((fc) => deepClone(fc));
    const h = 16;
    const stepNum = buildTimelineEntries().length + 1;
    const gid = faceSnaps.length > 1 ? uid("grp") : null;
    const grpLabel = L(`Barreno ${stepNum}`, `Hole ${stepNum}`);
    const created = [];
    faceSnaps.forEach((face, idx) => {
      const nf = makeDefaultFeature("screw_hole");
      if (gid) {
        nf.group_id = gid;
        nf.group_label = grpLabel;
        nf.name = `${grpLabel} (${idx + 1}/${faceSnaps.length})`;
      }
      nf.face_attach = makeFaceAttach(face);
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
      created.push(nf);
    });
    if (!created.length) return;
    st.selectedId = created[0].id;
    openHoleDialog(created.length === 1 ? created[0] : created, preSnap, created.length === 1 ? faceSnaps[0] : faceSnaps);
  }

  function shellSelectedFace() {
    const faces = (st.selectedFaces && st.selectedFaces.length)
      ? st.selectedFaces.slice()
      : (st.selectedFace ? [st.selectedFace] : []);
    if (!faces.length) return;
    const uniqParents = Array.from(new Set(faces.map((fc) => fc.featureId).filter(Boolean)))
      .map((id) => st.features.find((x) => x.id === id))
      .filter((x) => x && x.type !== "screw_hole" && x.type !== "text");
    if (!uniqParents.length) {
      const fb = st.features.find((x) => (x.op || "join") === "join" && x.visible !== false);
      if (fb) uniqParents.push(fb);
    }
    if (!uniqParents.length) return;
    const preSnap = snapshot3D();
    st.selectedId = uniqParents[0].id;
    clearAll3DSelection();
    openShellDialog(uniqParents.length === 1 ? uniqParents[0] : uniqParents, preSnap);
  }

  function textOnSelectedFace() {
    const faces = (st.selectedFaces && st.selectedFaces.length)
      ? st.selectedFaces.slice()
      : (st.selectedFace ? [st.selectedFace] : []);
    if (!faces.length) return;
    const preSnap = snapshot3D();
    const faceSnaps = faces.map((fc) => deepClone(fc));
    const stepNum = buildTimelineEntries().length + 1;
    const gid = faceSnaps.length > 1 ? uid("grp") : null;
    const grpLabel = L(`Texto ${stepNum}`, `Text ${stepNum}`);
    const created = [];
    faceSnaps.forEach((face, idx) => {
      const nf = makeDefaultFeature("text");
      if (gid) {
        nf.group_id = gid;
        nf.group_label = grpLabel;
        nf.name = `${grpLabel} (${idx + 1}/${faceSnaps.length})`;
      }
      nf.face_attach = makeFaceAttach(face);
      nf.w = Math.max(12, Math.min(80, r1(face.plane === "YZ" ? face.spanCad.y * 0.75 : face.spanCad.x * 0.75)));
      nf.d = Math.max(7, Math.min(26, r1(nf.w * 0.3)));
      nf.h = 1.6; nf.x = r1(face.centerCad.x); nf.y = r1(face.centerCad.y);
      if (face.plane === "XY") nf.z = r1(face.centerCad.z - 0.2);
      else if (face.plane === "XZ") { nf.rx = 90; nf.y = r1(face.centerCad.y + (face.normalCad.y >= 0 ? 0.6 : -0.6)); nf.z = r1(face.centerCad.z - nf.h * 0.5); }
      else { nf.ry = 90; nf.x = r1(face.centerCad.x + (face.normalCad.x >= 0 ? 0.6 : -0.6)); nf.z = r1(face.centerCad.z - nf.h * 0.5); }
      insertFeatureAtTimeline(nf, false);
      created.push(nf);
    });
    if (!created.length) return;
    st.selectedId = created[0].id;
    openTextDialog(created.length === 1 ? created[0] : created, preSnap);
  }

  function resolveFeatureIdAtCadPoint(cadPt) {
    const active = getActiveTimelineFeatures().filter(
      (f) => f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
    );
    const joins = active.filter((f) => (f.op || "join") === "join");
    const pool = joins.length ? joins : active;
    let bestId = pool[0]?.id || st.selectedId || st.features[0]?.id || null;
    let bestScore = 1e9;
    for (const f of pool) {
      const b = featureBoundsCad(f);
      const dx = cadPt.x < b.minX ? b.minX - cadPt.x : cadPt.x > b.maxX ? cadPt.x - b.maxX : 0;
      const dy = cadPt.y < b.minY ? b.minY - cadPt.y : cadPt.y > b.maxY ? cadPt.y - b.maxY : 0;
      const dz = cadPt.z < b.minZ ? b.minZ - cadPt.z : cadPt.z > b.maxZ ? cadPt.z - b.maxZ : 0;
      const distOut = Math.hypot(dx, dy, dz);
      const volDiag = Math.hypot(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ) * 0.001;
      const score = distOut + volDiag;
      if (score < bestScore) {
        bestScore = score;
        bestId = f.id;
      }
    }
    return bestId;
  }

  /**
   * Detecta si el clic aterrizó cerca (<= 7.5px) de una ARISTA 3D afilada del sólido clicado!
   */
  function tryDetectSharpEdgeAtClick(hit, clientX, clientY, canvasEl) {
    const mesh = hit.object;
    if (!mesh || !mesh.geometry || !camera || !canvasEl) return null;
    mesh.updateWorldMatrix(true, false);
    if (!mesh.userData._edgePos) {
      const eg = buildCleanCadEdgesGeometry(THREE, mesh.geometry, 24);
      mesh.userData._edgePos = eg.attributes.position.array.slice();
      eg.dispose();
    }
    const arr = mesh.userData._edgePos;
    if (!arr || arr.length < 6) return null;

    const clickCad = { x: hit.point.x, y: -hit.point.z, z: hit.point.y };
    const resolvedFid =
      (mesh.userData.triFeatureIds && hit.faceIndex != null && mesh.userData.triFeatureIds[hit.faceIndex]) ||
      (mesh.userData.isCsgSolid ? resolveFeatureIdAtCadPoint(clickCad) : mesh.userData.featureId);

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
        const key = `${resolvedFid}|E|${k1 < k2 ? k1 + "|" + k2 : k2 + "|" + k1}`;
        best = { key, featureId: resolvedFid, aWorld: aW, bWorld: bW, aCad, bCad, midCad, lengthMm: Math.round(aW.distanceTo(bW) * 10) / 10 };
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
    if (edge.featureId) st.selectedId = edge.featureId;
    st.selectedProfile = null;
    rebuildSelectionHighlights();
  }

  function selectPlanarFaceFromHit(hit, additive = false) {
    const mesh = hit.object;
    if (!hit.face || !mesh.geometry) return;
    const clickCad = { x: hit.point.x, y: -hit.point.z, z: hit.point.y };
    const fid =
      (mesh.userData.triFeatureIds && hit.faceIndex != null && mesh.userData.triFeatureIds[hit.faceIndex]) ||
      (mesh.userData.isCsgSolid ? resolveFeatureIdAtCadPoint(clickCad) : mesh.userData.featureId);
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
      if (mesh.userData.triFeatureIds && fid && mesh.userData.triFeatureIds[t] && mesh.userData.triFeatureIds[t] !== fid) continue;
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
      if (Math.abs(tc.dot(nWorld) - dWorld) > 0.45) continue;
      faceArea += area2 * 0.5;
      cadTris.push([[va.x, -va.z, va.y], [vb.x, -vb.z, vb.y], [vc.x, -vc.z, vc.y]]);
      for (const v of [va, vb, vc]) {
        hlVerts.push(v.x + nWorld.x * 0.12, v.y + nWorld.y * 0.12, v.z + nWorld.z * 0.12);
        const cx = v.x, cy = -v.z, cz = v.y;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
      }
    }

    const nCad = { x: nWorld.x, y: -nWorld.z, z: nWorld.y };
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
      key, featureId: fid, fromCsg: !!mesh.userData.isCsgSolid, label, plane, normalCad: nCad, clickCad, centerCad, hlVerts,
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
    if (fid) st.selectedId = fid;
    st.selectedProfile = null;
    st.selectedProfiles = [];
    st.selectedFace = st.selectedFaces[st.selectedFaces.length - 1] || null;
    rebuildSelectionHighlights();
  }

  function updateSelectionBanner() {
    if (!hostEl) return;
    const bar = hostEl.querySelector("#f360-sel-actions");
    if (!bar) return;

    if (st.opDialog) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      return;
    }

    // 1) Modo Selector de Plano/Cara para Nuevo Boceto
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

    // 3) Perfil(es) plano(s) de Boceto 2D seleccionado(s) (1 o múltiples con Ctrl/Shift/Multi!)
    const selProfs = (st.selectedProfiles && st.selectedProfiles.length)
      ? st.selectedProfiles
      : (st.selectedProfile ? [st.selectedProfile] : []);
    if (selProfs.length > 0) {
      const f = st.features.find((x) => x.id === selProfs[0].featureId);
      if (f) {
        bar.classList.remove("hidden");
        const multiBtn = `<button type="button" data-prof-act="toggle_multi" class="${st.multiSelectMode ? "is-multi-on" : ""}" title="${L("Activa para sumar varios perfiles con clic normal (o usa Ctrl/Shift+Clic)", "Toggle to click-add multiple profiles (or Ctrl/Shift+Click)")}">${st.multiSelectMode ? "✅" : "➕"} ${L("Multi", "Multi")}</button>`;
        const tag = selProfs.length > 1
          ? `🟦 ${L(`${selProfs.length} Perfiles`, `${selProfs.length} Profiles`)}`
          : `🟦 ${L("Perfil", "Profile")} #${selProfs[0].profileIdx + 1} (${f.name})`;
        bar.innerHTML = `
          <span class="f360-sel-tag">${tag}</span>
          ${multiBtn}
          <button type="button" data-prof-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir (E)", "Extrude (E)")}</button>
          <button type="button" data-prof-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")}</button>
          <button type="button" data-prof-act="revolve">${cadIcon("revolve", 14)} ${L("Revolución", "Revolve")}</button>
          <button type="button" data-prof-act="shell">${cadIcon("shell", 14)} ${L("Carcasa", "Shell")}</button>
          <button type="button" data-prof-act="loft">${cadIcon("loft", 14)} ${L("Loft", "Loft")}</button>
          ${selProfs.length === 1 ? `<button type="button" data-prof-act="edit">${cadIcon("create_sketch", 14)} ${L("Editar Boceto", "Edit Sketch")}</button>` : ""}
          <button type="button" data-prof-act="clear" class="f360-sel-x">✕</button>
        `;
        bar.querySelectorAll("[data-prof-act]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const act = btn.dataset.profAct;
            if (act === "clear") { clearAll3DSelection(); updateSelectionBanner(); rebuildLive3DPrimitives(); return; }
            if (act === "toggle_multi") {
              st.multiSelectMode = !st.multiSelectMode;
              updateSelectionBanner();
              if (st.multiSelectMode) showToast(L("➕ Modo Multi-Selección activo: haz clic en más perfiles/caras para sumarlos", "➕ Multi-Select ON: click more profiles/faces to add"), 2200);
              return;
            }
            if (act === "edit") { openSketchEditorFor(f, false); return; }
            if (act === "cut") createOperationFromSelectedProfiles("extrude", "cut");
            else createOperationFromSelectedProfiles(act, "join");
          });
        });
        return;
      }
    }

    // 4) Selección de Caras 3D y/o Aristas 3D (1 o múltiples con Ctrl/Shift+Clic o botón Multi-Cara!)
    const nFaces = (st.selectedFaces || []).length;
    const nEdges = (st.selectedEdges || []).length;
    if (nFaces > 0 || nEdges > 0) {
      bar.classList.remove("hidden");
      const multiBtn = `<button type="button" data-face-act="toggle_multi" class="${st.multiSelectMode ? "is-multi-on" : ""}" title="${L("Activa para elegir varias caras con clic normal (o usa Ctrl / Shift + Clic)", "Toggle to click-add multiple faces (or use Ctrl / Shift + Click)")}">${st.multiSelectMode ? "✅" : "➕"} ${L("Multi-Cara", "Multi-Face")}</button>`;
      if (nFaces === 1 && nEdges === 0) {
        const face = st.selectedFaces[0];
        bar.innerHTML = `
          <span class="f360-sel-tag">🎯 ${face.label} (${r1(face.spanCad.x)}×${r1(face.plane === "XY" ? face.spanCad.y : face.spanCad.z)} mm · ${face.areaMm2} mm²)</span>
          ${multiBtn}
          <button type="button" data-face-act="sketch">${cadIcon("create_sketch", 14)} ${L("Boceto en Cara", "Sketch on Face")}</button>
          <button type="button" data-face-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir (E)", "Extrude (E)")}</button>
          <button type="button" data-face-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")}</button>
          <button type="button" data-face-act="fillet">${cadIcon("fillet_3d", 14)} ${L("Fillet (F)", "Fillet (F)")}</button>
          <button type="button" data-face-act="chamfer">${cadIcon("chamfer", 14)} ${L("Chaflán", "Chamfer")}</button>
          <button type="button" data-face-act="hole">${cadIcon("hole", 14)} ${L("Barreno (H)", "Hole (H)")}</button>
          <button type="button" data-face-act="shell">${cadIcon("shell", 14)} ${L("Vaciado", "Shell")}</button>
          <button type="button" data-face-act="text">🔤 ${L("Texto", "Text")}</button>
          <button type="button" data-face-act="clear" class="f360-sel-x">✕</button>
        `;
      } else {
        const parts = [];
        if (nFaces > 0) {
          const totA = Math.round(st.selectedFaces.reduce((s, f) => s + (f.areaMm2 || 0), 0) * 10) / 10;
          parts.push(L(`${nFaces} Caras (${totA} mm²)`, `${nFaces} Faces (${totA} mm²)`));
        }
        if (nEdges > 0) {
          const totL = Math.round(st.selectedEdges.reduce((s, e) => s + (e.lengthMm || 0), 0) * 10) / 10;
          parts.push(L(`${nEdges} Aristas (L=${totL} mm)`, `${nEdges} Edges (L=${totL} mm)`));
        }
        bar.innerHTML = `
          <span class="f360-sel-tag">✅ ${parts.join(" + ")}</span>
          ${multiBtn}
          ${nFaces > 0 ? `<button type="button" data-face-act="extrude">${cadIcon("extrude", 14)} ${L("Extruir", "Extrude")} (${nFaces})</button>` : ""}
          ${nFaces > 0 ? `<button type="button" data-face-act="cut">${cadIcon("cut_tile", 14)} ${L("Cortar", "Cut")} (${nFaces})</button>` : ""}
          <button type="button" data-face-act="fillet">${cadIcon("fillet_3d", 14)} ${L("Fillet (F)", "Fillet (F)")}</button>
          <button type="button" data-face-act="chamfer">${cadIcon("chamfer", 14)} ${L("Chaflán", "Chamfer")}</button>
          ${nFaces > 0 ? `<button type="button" data-face-act="hole">${cadIcon("hole", 14)} ${L("Barreno", "Hole")} (${nFaces})</button>` : ""}
          ${nFaces > 0 ? `<button type="button" data-face-act="shell">${cadIcon("shell", 14)} ${L("Vaciado", "Shell")}</button>` : ""}
          ${nFaces > 0 ? `<button type="button" data-face-act="text">🔤 ${L("Texto", "Text")} (${nFaces})</button>` : ""}
          <button type="button" data-face-act="clear" class="f360-sel-x">✕</button>
        `;
      }
      bar.querySelectorAll("[data-face-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.dataset.faceAct;
          if (act === "clear") { clearAll3DSelection(); updateSelectionBanner(); return; }
          if (act === "toggle_multi") {
            st.multiSelectMode = !st.multiSelectMode;
            updateSelectionBanner();
            if (st.multiSelectMode) showToast(L("➕ Multi-Cara activo: haz clic en más caras para sumarlas (o usa Ctrl / Shift + Clic)", "➕ Multi-Face ON: click more faces to add (or Ctrl / Shift + Click)"), 2400);
            return;
          }
          if (act === "sketch") sketchOnSelectedFace();
          else if (act === "extrude") extrudeSelectedFace(false);
          else if (act === "cut") extrudeSelectedFace(true);
          else if (act === "fillet") {
            const fids = [...st.selectedFaces.map((x) => x.featureId), ...st.selectedEdges.map((x) => x.featureId)];
            clearAll3DSelection();
            openMultiFilletDialog(fids, snapshot3D());
          }
          else if (act === "chamfer") {
            const fids = [...st.selectedFaces.map((x) => x.featureId), ...st.selectedEdges.map((x) => x.featureId)];
            clearAll3DSelection();
            openMultiChamferDialog(fids, snapshot3D());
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

  // =========================================================================
  // TALLADO BOOLEANO CSG EN VIVO ESTILO FUSION 360:
  // Cuando hay Cortes / Barrenos / Intersecciones / Shell confirmados, el sólido
  // se talla físicamente en el visor 3D manteniendo selección de Caras/Aristas!
  // =========================================================================
  function computeFeatureWorldMatrix(f) {
    const h = featureHeight(f);
    const pos = new THREE.Vector3(Number(f.x) || 0, (Number(f.z) || 0) + h * 0.5, -(Number(f.y) || 0));
    const rx = THREE.MathUtils.degToRad(Number(f.rx) || 0);
    const ry = THREE.MathUtils.degToRad(Number(f.ry) || 0);
    const rz = THREE.MathUtils.degToRad(Number(f.rz) || 0);
    const q = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), rz)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), ry))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx));
    return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1));
  }

  function computeSolidGeomSig(activeFeatures) {
    const solids = (activeFeatures || []).filter(
      (f) => f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
    );
    return JSON.stringify(solids.map((f) => ({ ...f, name: undefined })));
  }

  /**
   * Motor Sólido Unificado estilo Autodesk Fusion 360:
   * Evalúa TODAS las operaciones booleanas (Unir / Cortar / Intersecar / Barrenos / Vaciado)
   * mediante CSG poligonal exacto en memoria (~10-40ms), preservando caras 100% planas,
   * polígonos sin distorsión, aristas nítidas y ID exacto por triángulo.
   */
  function evaluateExactSolidGroups(solidFeats, usePrimaryCache = true) {
    const sig = computeSolidGeomSig(solidFeats);
    const cache = usePrimaryCache ? csgCache : baseEditCsgCache;
    if (cache && cache.sig === sig) {
      return cache;
    }

    let accSolid = null;
    for (const f of solidFeats) {
      if (f.visible === false) continue;
      const op = f.op || "join";
      const geom = createThreeGeometryForFeature(f);
      const mat = computeFeatureWorldMatrix(f);
      const featSolid = CsgSolid.fromBufferGeometry(
        geom,
        { featureId: f.id, spool: f.spool || 1, appearance: f.appearance || "", feat: f },
        mat
      );
      geom.dispose();
      if (!featSolid.polygons.length) continue;

      if (op === "join") {
        accSolid = accSolid ? accSolid.union(featSolid) : featSolid;
      } else if (op === "cut") {
        if (accSolid) accSolid = accSolid.subtract(featSolid);
      } else if (op === "intersect") {
        if (accSolid) accSolid = accSolid.intersect(featSolid);
      }
    }

    // Liberar geometrías de caché anterior antes de reemplazar
    if (cache && cache.groups) {
      for (const g of cache.groups) {
        if (g.geometry) g.geometry.dispose();
        if (g.edgeGeometry) g.edgeGeometry.dispose();
      }
    }

    const groups = accSolid ? accSolid.toMaterialGroups(THREE) : [];
    const stats = accSolid ? accSolid.computeMetrics() : null;
    const entry = { sig, solid: accSolid, groups, stats };
    if (usePrimaryCache) csgCache = entry;
    else baseEditCsgCache = entry;
    return entry;
  }

  function rebuildLive3DPrimitives() {
    if (!scene || !designGroup || !solidGroup) return;
    syncParametricFaceAttachments();
    clearGroup(designGroup);
    clearGroup(solidGroup);
    clearGroup(cutOutlineGroup);
    pickMeshes.length = 0;

    const activeFeatures = getActiveTimelineFeatures();

    // 1) Renderizar perfiles planos de Bocetos 2D (`sketch_only`) siempre visibles y clicables
    for (const f of activeFeatures) {
      if (f.visible === false) continue;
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
          const isProfSel =
            (st.selectedProfiles && st.selectedProfiles.some((pr) => pr.featureId === f.id && pr.profileIdx === pIdx)) ||
            (st.selectedProfile && st.selectedProfile.featureId === f.id && st.selectedProfile.profileIdx === pIdx);
          const mat = new THREE.MeshBasicMaterial({ color: isProfSel ? 0x0696d7 : 0x38bdf8, transparent: true, opacity: isProfSel ? 0.52 : 0.24, side: THREE.DoubleSide, depthWrite: false });
          const pMesh = new THREE.Mesh(g, mat);
          pMesh.position.set(Number(f.x) || 0, plane === "XY" ? (Number(f.z) || 0) + 0.16 : (Number(f.z) || 0) + spanV * 0.5, -(Number(f.y) || 0));
          pMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 10), new THREE.LineBasicMaterial({ color: isProfSel ? 0x0284c7 : 0x0369a1 })));
          pMesh.userData = { featureId: f.id, pickKind: "sketch_profile", profileIdx: pIdx };
          designGroup.add(pMesh);
          pickMeshes.push(pMesh);
        });
      }
    }

    // 2) Renderizar Sólidos 3D Unificados (Fusion 360: sin separación artificial entre Diseño Vivo y Sólido CSG!)
    const solidFeats = activeFeatures.filter(
      (f) => f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
    );
    const isInteractiveEdit = Boolean(st.opDialog || isArrowDragging);
    const liveEditId = st.opDialog?.targetId || (isArrowDragging ? st.selectedId : null);
    const liveEditIdSet = new Set(
      isInteractiveEdit
        ? (st.opDialog?.targetIds?.length ? st.opDialog.targetIds : liveEditId ? [liveEditId] : [])
        : []
    );
    const liveEditFeats = liveEditIdSet.size ? solidFeats.filter((f) => liveEditIdSet.has(f.id)) : [];

    if (liveEditFeats.length) {
      // Durante edición/arrastre en vivo (60 FPS): soporta 1 o MÚLTIPLES caras/cuerpos simultáneos!
      // Si hay cualquier operación de Corte o Barreno activa, el cuerpo base se vuelve semitransparente (Rayos X)!
      const isLiveCut = liveEditFeats.some((f) => (f.op || "join") === "cut" || f.type === "screw_hole");
      const baseSolids = solidFeats.filter((f) => !liveEditIdSet.has(f.id));
      if (baseSolids.length) {
        const baseEval = evaluateExactSolidGroups(baseSolids, false);
        for (const grp of baseEval.groups) {
          const mesh = buildFusionStyledSolidMesh(grp.geometry.clone(), grp.representativeFeat, {
            isSelected: false,
            op: "join",
            edgeGeometry: grp.edgeGeometry,
            cutGhostBase: isLiveCut,
          });
          mesh.userData = {
            isCsgSolid: true,
            pickKind: "solid",
            featureId: grp.representativeFeat?.id || null,
            triFeatureIds: grp.triFeatureIds,
            _edgePos: grp.edgeGeometry?.attributes?.position?.array || null,
          };
          solidGroup.add(mesh);
          pickMeshes.push(mesh);
        }
      }
      for (const ef of liveEditFeats) {
        const editGeom = createThreeGeometryForFeature(ef);
        const editOp = ef.type === "screw_hole" ? "cut" : (ef.op || "join");
        const editMesh = buildFusionStyledSolidMesh(editGeom, ef, { isSelected: true, op: editOp });
        editMesh.applyMatrix4(computeFeatureWorldMatrix(ef));
        editMesh.userData = { featureId: ef.id, pickKind: "solid" };
        designGroup.add(editMesh);
        pickMeshes.push(editMesh);
      }
    } else if (solidFeats.length) {
      // Vista normal unificada Fusion 360: sólido booleano poligonal 100% exacto con caras planas y aristas nítidas!
      const evalRes = evaluateExactSolidGroups(solidFeats, true);
      st.csgStats = evalRes.stats;
      for (const grp of evalRes.groups) {
        const mesh = buildFusionStyledSolidMesh(grp.geometry.clone(), grp.representativeFeat, { isSelected: false, op: "join", edgeGeometry: grp.edgeGeometry });
        mesh.userData = {
          isCsgSolid: true,
          pickKind: "solid",
          featureId: grp.representativeFeat?.id || st.selectedId,
          triFeatureIds: grp.triFeatureIds,
          _edgePos: grp.edgeGeometry?.attributes?.position?.array || null,
        };
        solidGroup.add(mesh);
        pickMeshes.push(mesh);
      }

      // Si el usuario seleccionó un corte/barreno en la línea de tiempo, mostrar su contorno guía rojo sutil
      const selFeat = solidFeats.find((f) => f.id === st.selectedId);
      if (selFeat && ((selFeat.op || "join") === "cut" || selFeat.type === "screw_hole") && cutOutlineGroup) {
        const cg = createThreeGeometryForFeature(selFeat);
        const wire = new THREE.LineSegments(
          buildCleanCadEdgesGeometry(THREE, cg, 24),
          new THREE.LineBasicMaterial({ color: 0xe11d48, transparent: true, opacity: 0.72 })
        );
        wire.applyMatrix4(computeFeatureWorldMatrix(selFeat));
        cg.dispose();
        cutOutlineGroup.add(wire);
      }
    } else {
      st.csgStats = null;
    }

    updateModeButtons();
    if (!st.selectedFaces.length && !st.selectedEdges.length && !st.extentTargetHighlight) clearFaceHighlight();
    else rebuildSelectionHighlights();
    rebuildOriginAndConstructPlanes();
    rebuildExtrudeArrowGizmo();
    updateSectionClipping();
  }

  function initCadViewport(canvasEl, wrapEl) {
    disposeViewport();
    const w = wrapEl.clientWidth || 500, h = wrapEl.clientHeight || 360;

    scene = new THREE.Scene();
    scene.background = null; // Gradiente de estudio Fusion 360 vía CSS en #cad-stage-wrap!

    const aspect = w / Math.max(1, h);
    if (st.cameraOrtho) {
      const halfH = 62;
      camera = new THREE.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, -1200, 3000);
    } else {
      camera = new THREE.PerspectiveCamera(36, aspect, 0.5, 2500);
    }
    camera.position.set(95, 78, 105);

    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.target.set(0, 10, 0);

    // Iluminación de Estudio 3-Puntos estilo Autodesk Fusion 360 (Photo Booth PBR)
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x64748b, 1.05));
    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.12);
    keyLight.position.set(130, 210, 145);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.58);
    fillLight.position.set(-140, 95, -90);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.46);
    rimLight.position.set(-40, 140, -170);
    scene.add(rimLight);

    gridAxesGroup = new THREE.Group(); scene.add(gridAxesGroup);
    solidGroup = new THREE.Group(); scene.add(solidGroup);
    designGroup = new THREE.Group(); scene.add(designGroup);
    originPlanesGroup = new THREE.Group(); scene.add(originPlanesGroup);
    constructPlanesGroup = new THREE.Group(); scene.add(constructPlanesGroup);
    extrudeArrowGroup = new THREE.Group(); scene.add(extrudeArrowGroup);
    cutOutlineGroup = new THREE.Group(); scene.add(cutOutlineGroup);
    measureGroup = new THREE.Group(); scene.add(measureGroup);
    selectionHighlightGroup = new THREE.Group(); scene.add(selectionHighlightGroup);
    hoverFaceGroup = new THREE.Group(); scene.add(hoverFaceGroup);

    applyViewportEnvironment();

    // Raycasting para: 1) Arrastre de Flecha 3D de Extrusión, 2) Selección de Planos, 3) Medir (I), 4) Caras 3D y Aristas (también en CSG!)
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
      if (e.button !== 0) return;

      // Prioridad 1: Agarrar la FLECHA 3D de Extrusión!
      ray.setFromCamera(ndcFromEvt(e), camera);
      const arrowHits = ray.intersectObjects(arrowPickMeshes, false);
      if (arrowHits.length) {
        const ud = arrowHits[0].object.userData;
        const feat = st.features.find((x) => x.id === ud.featureId);
        if (feat) {
          ensureExtrudeAnchor(feat);
          controls.enabled = false;
          canvasEl.style.cursor = "grabbing";
          const projBase = ud.handleCenterThree || ud.anchorThree;
          const p0 = projBase.clone().project(camera);
          const p1 = projBase.clone().add(ud.dirThree.clone().multiplyScalar(20)).project(camera);
          const rect = canvasEl.getBoundingClientRect();
          const sx = (p1.x - p0.x) * rect.width * 0.5;
          const sy = -(p1.y - p0.y) * rect.height * 0.5;
          const slen = Math.hypot(sx, sy) || 40;
          const origDir = feat.ext_dir || (feat.symmetric ? "sym" : "normal");
          const origOp = feat.op || "join";
          const origWorldSign = getFeatureWorldExtrudeSign(feat, null);
          const forwardSign = resolveNaturalExtrudeSign(feat, "join", null);
          arrowDrag = {
            feat, plane: ud.plane, sideTag: ud.sideTag || "primary",
            startX: e.clientX, startY: e.clientY,
            ux: sx / slen, uy: sy / slen, pxPerMm: slen / 20,
            origDist: Number(feat.base_dist ?? feat.h) || 10,
            origDist2: Number(feat.dist2 ?? 5),
            origDir,
            origOp,
            opMode: feat.op_mode || "auto",
            manualOp: feat.manual_op || origOp,
            origWorldSign,
            forwardSign,
            moved: false,
          };
          return;
        }
      }
    });

    // Helper ligero para extraer la cara plana 3D bajo el cursor (usado en Fusion 360 "Hasta Cara" durante Extruir/Cortar!)
    const inspectTargetSurfaceHit = (hit) => {
      const mesh = hit?.object;
      if (!mesh || !hit.face || !mesh.geometry) return null;
      mesh.updateWorldMatrix(true, false);
      const clickCad = { x: hit.point.x, y: -hit.point.z, z: hit.point.y };
      const fid =
        (mesh.userData.triFeatureIds && hit.faceIndex != null && mesh.userData.triFeatureIds[hit.faceIndex]) ||
        (mesh.userData.isCsgSolid ? resolveFeatureIdAtCadPoint(clickCad) : mesh.userData.featureId);
      const nWorld = hit.face.normal.clone().transformDirection(mesh.matrixWorld).normalize();
      const dWorld = nWorld.dot(hit.point);
      const geom = mesh.geometry, pos = geom.attributes.position, idxAttr = geom.index;
      const triCount = idxAttr ? idxAttr.count / 3 : pos.count / 3;
      const hlVerts = [];
      const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
      const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), tn = new THREE.Vector3(), tc = new THREE.Vector3();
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
        if (Math.abs(tc.dot(nWorld) - dWorld) > 0.45) continue;
        for (const v of [va, vb, vc]) {
          hlVerts.push(v.x + nWorld.x * 0.14, v.y + nWorld.y * 0.14, v.z + nWorld.z * 0.14);
        }
      }
      const nCad = { x: nWorld.x, y: -nWorld.z, z: nWorld.y };
      let fPlane = "XY", label = L("Cara Superior (+Z)", "Top Face (+Z)");
      if (Math.abs(nCad.z) >= 0.85) { fPlane = "XY"; label = nCad.z >= 0 ? L("Cara Superior (+Z)", "Top Face (+Z)") : L("Cara Inferior (-Z)", "Bottom Face (-Z)"); }
      else if (Math.abs(nCad.y) >= 0.85) { fPlane = "XZ"; label = nCad.y >= 0 ? L("Cara Trasera (+Y)", "Back Face (+Y)") : L("Cara Frontal (-Y)", "Front Face (-Y)"); }
      else if (Math.abs(nCad.x) >= 0.85) { fPlane = "YZ"; label = nCad.x >= 0 ? L("Cara Derecha (+X)", "Right Face (+X)") : L("Cara Izquierda (-X)", "Left Face (-X)"); }
      else { label = L("Superficie 3D", "3D Surface"); }
      return { featureId: fid, clickCad, nCad, plane: fPlane, label, hlVerts };
    };

    const snapActiveExtrudeToSurface = (feat, targetInfo) => {
      if (!feat || !targetInfo) return false;
      ensureExtrudeAnchor(feat);
      const plane = feat.type === "sketch_feature" ? String(feat.plane || "XY").toUpperCase() : "XY";
      const targetCoord =
        plane === "XY" ? r1(targetInfo.coord !== undefined ? targetInfo.coord : targetInfo.clickCad.z)
        : plane === "XZ" ? r1(targetInfo.coord !== undefined ? targetInfo.coord : targetInfo.clickCad.y)
        : r1(targetInfo.coord !== undefined ? targetInfo.coord : targetInfo.clickCad.x);
      const anchorCoord =
        plane === "XY" ? (Number(feat.anchor_z ?? feat.z) || 0)
        : plane === "XZ" ? (Number(feat.anchor_y ?? feat.y) || 0)
        : (Number(feat.anchor_x ?? feat.x) || 0);
      if (Math.abs(targetCoord - anchorCoord) < 0.15) {
        showToast(L("⚠️ Esa cara está al mismo nivel que el inicio del boceto.", "⚠️ That surface is on the same plane as the sketch start."), 2200);
        return true;
      }

      // Detectar si coincide con una cara paramétrica (min/max) del cuerpo destino para mantenerlo paramétrico!
      let side = null;
      if (targetInfo.featureId) {
        const tBody = st.features.find((x) => x.id === targetInfo.featureId);
        if (tBody) {
          const tb = featureBoundsCad(tBody);
          const mx = plane === "XY" ? tb.maxZ : plane === "XZ" ? tb.maxY : tb.maxX;
          const mn = plane === "XY" ? tb.minZ : plane === "XZ" ? tb.minY : tb.minX;
          if (Math.abs(targetCoord - mx) <= 0.25) side = "max";
          else if (Math.abs(targetCoord - mn) <= 0.25) side = "min";
        }
      }
      const faceNormalSign = targetInfo.nCad
        ? (plane === "XY" ? (Math.abs(targetInfo.nCad.z) > 0.5 ? Math.sign(targetInfo.nCad.z) : 0)
          : plane === "XZ" ? (Math.abs(targetInfo.nCad.y) > 0.5 ? Math.sign(targetInfo.nCad.y) : 0)
          : (Math.abs(targetInfo.nCad.x) > 0.5 ? Math.sign(targetInfo.nCad.x) : 0))
        : 0;

      feat.extent_type = "to_object";
      feat.extent_target_id = targetInfo.featureId || "";
      feat.extent_face_ref = {
        parentId: targetInfo.featureId || "",
        plane,
        side,
        coord: targetCoord,
        faceNormalSign,
        label: targetInfo.label || L("Superficie 3D", "3D Surface"),
      };
      applyExtrudeExtent(feat);
      const snapExcl = new Set(st.opDialog?.targetIds?.length ? st.opDialog.targetIds : [feat.id]);
      const snapTravelSign = targetCoord - anchorCoord >= 0 ? 1 : -1;
      const snapFwdSign = resolveNaturalExtrudeSign(feat, "join");
      const snapMode = feat.op_mode || "auto";
      const snapDesired = feat.manual_op || feat.op || "join";
      const snapHitsBody = doesFeatureIntersectExistingBodies(feat, snapExcl);
      if (snapMode === "manual") {
        if (snapDesired === "join") feat.op = "join";
        else if (snapDesired === "cut") feat.op = snapHitsBody ? "cut" : "join";
      } else {
        feat.op = snapTravelSign !== snapFwdSign && snapHitsBody ? "cut" : "join";
      }
      applyExtrudeExtent(feat);
      // Si el diálogo Extruir tiene múltiples caras seleccionadas, sincronizar TODAS al mismo plano/superficie destino!
      if (st.opDialog && st.opDialog.kind === "extrude" && st.opDialog.targetIds && st.opDialog.targetIds.length > 1) {
        for (const tid of st.opDialog.targetIds) {
          if (tid === feat.id) continue;
          const sib = st.features.find((x) => x.id === tid);
          if (!sib) continue;
          const sibPlane = sib.type === "sketch_feature" ? String(sib.plane || "XY").toUpperCase() : "XY";
          sib.op = feat.op;
          if (sibPlane === plane) {
            sib.extent_type = "to_object";
            sib.extent_target_id = feat.extent_target_id;
            sib.extent_face_ref = { ...feat.extent_face_ref };
            applyExtrudeExtent(sib);
          } else {
            sib.base_dist = feat.base_dist;
            applyExtrudeSpanFromAnchor(sib);
          }
        }
      }
      st.extentTargetHighlight = targetInfo.hlVerts || null;
      clearGroup(hoverFaceGroup);

      if (st.opDialog && st.opDialog.kind === "extrude" && st.opDialog.targetId === feat.id) {
        st.opDialog.params.extent_type = "to_object";
        st.opDialog.params.extent_target_id = feat.extent_target_id;
        st.opDialog.params.dist = Number(feat.base_dist ?? feat.h) || 10;
        st.opDialog.params.op = feat.op || "join";
        st.opDialog.params.dir = feat.ext_dir || "normal";
        renderOpDialog(false);
      }
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      const axLbl = plane === "XY" ? "Z" : plane === "XZ" ? "Y" : "X";
      showToast(`🎯 ${L("Ajustado hasta", "Snapped to")} ${feat.extent_face_ref.label} (${axLbl}=${targetCoord} mm · ${r1(feat.base_dist)} mm)`, 2400);
      return true;
    };

    canvasEl.addEventListener("pointerleave", () => {
      if (hoverFaceGroup && hoverFaceGroup.children.length) clearGroup(hoverFaceGroup);
      setArrowHoverState(null);
      if (!arrowDrag) canvasEl.style.cursor = "";
    });

    canvasEl.addEventListener("pointermove", (e) => {
      if (!arrowDrag) {
        // Prioridad 1 de hover: resaltar la flecha 3D elevada para agarrarla cómodamente!
        if (!controls?.active && e.buttons === 0 && arrowPickMeshes.length) {
          ray.setFromCamera(ndcFromEvt(e), camera);
          const aHits = ray.intersectObjects(arrowPickMeshes, false);
          if (aHits.length) {
            setArrowHoverState(aHits[0].object.userData.sideTag || "primary");
            if (hoverFaceGroup && hoverFaceGroup.children.length) clearGroup(hoverFaceGroup);
            canvasEl.style.cursor = "grab";
            return;
          }
          setArrowHoverState(null);
        }
        // Hover en vivo Fusion 360: al estar en diálogo Extruir/Cortar, resaltar cualquier cara 3D clicable!
        if (st.opDialog && st.opDialog.kind === "extrude" && !controls?.active && e.buttons === 0) {
          ray.setFromCamera(ndcFromEvt(e), camera);
          const baseTargets = pickMeshes.filter((m) => m.userData.isCsgSolid);
          const sHits = ray.intersectObjects(baseTargets, false);
          if (sHits.length) {
            const info = inspectTargetSurfaceHit(sHits[0]);
            if (info && info.hlVerts.length >= 9) {
              renderHoverFacePreview(info.hlVerts, 0x10b981);
              canvasEl.style.cursor = "crosshair";
              return;
            }
          }
          clearGroup(hoverFaceGroup);
          canvasEl.style.cursor = "";
        } else if (hoverFaceGroup && hoverFaceGroup.children.length) {
          clearGroup(hoverFaceGroup);
          canvasEl.style.cursor = "";
        } else {
          canvasEl.style.cursor = "";
        }
        return;
      }
      const dx = e.clientX - arrowDrag.startX, dy = e.clientY - arrowDrag.startY;
      if (!arrowDrag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        arrowDrag.moved = true;
        isArrowDragging = true;
        if (!st.opDialog) pushUndo3D();
      }
      const deltaMm = Math.round(((dx * arrowDrag.ux + dy * arrowDrag.uy) / Math.max(0.8, arrowDrag.pxPerMm)) * 2) / 2;
      const f = arrowDrag.feat;
      f.extent_type = "distance";
      f.extent_face_ref = null;
      st.extentTargetHighlight = null;
      const dragExcl = new Set(st.opDialog?.targetIds?.length ? st.opDialog.targetIds : [f.id]);

      if (arrowDrag.origDir === "sym") {
        const mult = (f.sym_mode || "half") === "whole" ? 2 : 1;
        f.base_dist = Math.max(0.5, r1(arrowDrag.origDist + deltaMm * mult));
        f.ext_dir = "sym";
        applyExtrudeSpanFromAnchor(f);
        if (f.op === "cut" && !doesFeatureIntersectExistingBodies(f, dragExcl)) {
          f.op = "join";
          applyExtrudeSpanFromAnchor(f);
        }
      } else if (arrowDrag.origDir === "two_sides") {
        if (arrowDrag.sideTag === "secondary") {
          f.dist2 = Math.max(0, r1(arrowDrag.origDist2 + deltaMm));
        } else {
          f.base_dist = Math.max(0.5, r1(arrowDrag.origDist + deltaMm));
        }
        f.ext_dir = "two_sides";
        applyExtrudeSpanFromAnchor(f);
        if (f.op === "cut" && !doesFeatureIntersectExistingBodies(f, dragExcl)) {
          f.op = "join";
          applyExtrudeSpanFromAnchor(f);
        }
      } else {
        const rawSigned = arrowDrag.origDist + deltaMm;
        const dist = rawSigned >= 0.5 ? r1(rawSigned) : Math.max(0.5, r1(Math.abs(rawSigned)));
        const targetWorldSign = rawSigned >= 0.5 ? arrowDrag.origWorldSign : -arrowDrag.origWorldSign;
        f.base_dist = dist;
        resolveExtrudeOpForDirection(f, {
          opMode: arrowDrag.opMode,
          manualOp: arrowDrag.manualOp,
          worldSign: targetWorldSign,
          forwardSign: arrowDrag.forwardSign,
          excludeIds: dragExcl,
          allowFlipForCut: false,
        });
      }

      if (dragPill) {
        dragPill.textContent = f.op === "cut"
          ? `⬇️ ${L("Cortar", "Cut")}: -${r1(f.h)} mm`
          : f.ext_dir === "sym"
          ? `⇳ ${L("Simétrico", "Symm.")}: ${r1(f.h)} mm`
          : `⬆️ ${L("Extruir", "Extrude")}: +${r1(f.h)} mm`;
        dragPill.classList.remove("hidden");
        dragPill.classList.toggle("is-cut", f.op === "cut");
      }
      // Si el diálogo Extruir edita múltiples caras simultáneamente, sincronizar las demás caras con la flecha 3D!
      if (st.opDialog && st.opDialog.kind === "extrude" && st.opDialog.targetIds && st.opDialog.targetIds.length > 1) {
        for (const tid of st.opDialog.targetIds) {
          if (tid === f.id) continue;
          const sib = st.features.find((x) => x.id === tid);
          if (!sib) continue;
          sib.extent_type = "distance";
          sib.extent_face_ref = null;
          sib.op = f.op;
          sib.ext_dir = f.ext_dir;
          sib.symmetric = f.symmetric;
          sib.base_dist = f.base_dist;
          sib.dist2 = f.dist2;
          applyExtrudeSpanFromAnchor(sib);
        }
      }
      syncOpDialogFromArrow(f);
      rebuildLive3DPrimitives();
    });

    canvasEl.addEventListener("pointerup", (e) => {
      if (arrowDrag) {
        const wasMoved = arrowDrag.moved;
        controls.enabled = true;
        arrowDrag = null;
        isArrowDragging = false;
        canvasEl.style.cursor = "";
        if (dragPill) dragPill.classList.add("hidden");
        if (wasMoved) {
          renderFeatureTreeAndInspector();
          rebuildLive3DPrimitives();
          return;
        }
      }
      if (!downPt) return;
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

      // Modo Fusion 360: si el diálogo EXTRUIR / CORTAR está abierto, clic en CUALQUIER cara o plano 3D ajusta hasta esa superficie!
      if (st.opDialog && st.opDialog.kind === "extrude") {
        const activeFeat = st.features.find((x) => x.id === st.opDialog.targetId);
        if (activeFeat) {
          const baseTargets = pickMeshes.filter((m) => m.userData.isCsgSolid);
          const sHits = ray.intersectObjects(baseTargets, false);
          if (sHits.length) {
            const info = inspectTargetSurfaceHit(sHits[0]);
            if (info && snapActiveExtrudeToSurface(activeFeat, info)) return;
          }
          const extPlane = activeFeat.type === "sketch_feature" ? String(activeFeat.plane || "XY").toUpperCase() : "XY";
          const pHits = ray.intersectObjects(planePickMeshes, false).filter((h) => String(h.object.userData.plane || "").toUpperCase() === extPlane);
          if (pHits.length) {
            const ud = pHits[0].object.userData;
            if (snapActiveExtrudeToSurface(activeFeat, { featureId: "", coord: Number(ud.offset) || 0, label: ud.name || ud.plane, hlVerts: null })) return;
          }
        }
        return;
      }

      // Selección de Caras 3D, Aristas 3D y Perfiles 2D (Ctrl / Shift + Clic o modo Multi-Cara!)
      const cpHits = ray.intersectObjects(planePickMeshes.filter((m) => m.userData.pickKind === "construct_plane"), false);
      const hits = ray.intersectObjects(pickMeshes, false);
      const additive = !!(e.ctrlKey || e.metaKey || e.shiftKey || st.multiSelectMode);
      if (hits.length && (hits[0].object.userData.featureId || hits[0].object.userData.isCsgSolid)) {
        const hit = hits[0];
        if (hit.object.userData.pickKind === "sketch_profile") {
          const pItem = { featureId: hit.object.userData.featureId, profileIdx: hit.object.userData.profileIdx };
          if (!additive) {
            clearAll3DSelection();
            st.selectedProfiles = [pItem];
          } else {
            st.selectedFaces = [];
            st.selectedEdges = [];
            st.selectedFace = null;
            clearFaceHighlight();
            const exIdx = (st.selectedProfiles || []).findIndex((p) => p.featureId === pItem.featureId && p.profileIdx === pItem.profileIdx);
            if (exIdx >= 0) st.selectedProfiles.splice(exIdx, 1);
            else st.selectedProfiles.push(pItem);
          }
          st.selectedProfile = st.selectedProfiles[st.selectedProfiles.length - 1] || null;
          st.selectedId = pItem.featureId;
        } else {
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
      if (nw > 0 && nh > 0) {
        const asp = nw / nh;
        if (camera.isOrthographicCamera) {
          const halfH = camera.top;
          camera.left = -halfH * asp;
          camera.right = halfH * asp;
        } else {
          camera.aspect = asp;
        }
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

  function fitCameraToScene() {
    if (!camera || !controls) return;
    const gb = getGlobalBoundsCad();
    const cx = 0.5 * (gb.minX + gb.maxX);
    const cy = 0.5 * (gb.minZ + gb.maxZ);
    const cz = -0.5 * (gb.minY + gb.maxY);
    const span = Math.max(26, Math.hypot(gb.maxX - gb.minX, gb.maxY - gb.minY, gb.maxZ - gb.minZ));
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1) dir.set(1, 0.8, 1.1);
    dir.normalize();
    controls.target.set(cx, cy, cz);
    camera.position.copy(controls.target).addScaledVector(dir, span * 2.15);
    if (camera.isOrthographicCamera) {
      const wrap = hostEl?.querySelector("#cad-stage-wrap");
      const asp = (wrap?.clientWidth || 600) / Math.max(1, wrap?.clientHeight || 400);
      const halfH = Math.max(18, span * 0.78);
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.left = -halfH * asp;
      camera.right = halfH * asp;
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    }
    controls.update();
  }

  function toggleCameraProjection(forceVal = null) {
    if (!camera || !controls || !renderer) return;
    const nextOrtho = forceVal !== null ? !!forceVal : !st.cameraOrtho;
    if (nextOrtho === !!camera.isOrthographicCamera) return;
    st.cameraOrtho = nextOrtho;
    const wrap = hostEl?.querySelector("#cad-stage-wrap");
    const w = wrap?.clientWidth || 600, h = wrap?.clientHeight || 400;
    const asp = w / Math.max(1, h);
    const pos = camera.position.clone();
    const tgt = controls.target.clone();
    const dist = Math.max(20, pos.distanceTo(tgt));

    let nextCam;
    if (nextOrtho) {
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(36 * 0.5));
      nextCam = new THREE.OrthographicCamera(-halfH * asp, halfH * asp, halfH, -halfH, -1200, 3000);
    } else {
      nextCam = new THREE.PerspectiveCamera(36, asp, 0.5, 2500);
    }
    nextCam.position.copy(pos);
    nextCam.up.copy(camera.up);
    nextCam.lookAt(tgt);
    camera = nextCam;
    controls.object = camera;
    controls.target.copy(tgt);
    controls.update();
    refreshDisplayDockUI();
  }

  function setCadCameraView(mode) {
    if (!camera || !controls) return;
    if (mode === "fit") { fitCameraToScene(); return; }
    const gb = getGlobalBoundsCad();
    const cx = 0.5 * (gb.minX + gb.maxX), cy = 0.5 * (gb.minZ + gb.maxZ), cz = -0.5 * (gb.minY + gb.maxY);
    const d = Math.max(135, Math.hypot(gb.maxX - gb.minX, gb.maxY - gb.minY, gb.maxZ - gb.minZ) * 2.1);
    controls.target.set(cx, cy, cz);
    camera.up.set(0, 1, 0);
    if (mode === "top") camera.position.set(cx, cy + d, cz + 0.08);
    else if (mode === "bottom") camera.position.set(cx, cy - d, cz - 0.08);
    else if (mode === "front") camera.position.set(cx, cy + 4, cz + d);
    else if (mode === "back") camera.position.set(cx, cy + 4, cz - d);
    else if (mode === "right") camera.position.set(cx + d, cy + 4, cz);
    else if (mode === "left") camera.position.set(cx - d, cy + 4, cz);
    else if (mode === "iso_nw") camera.position.set(cx - d * 0.65, cy + d * 0.55, cz + d * 0.65);
    else if (mode === "iso_ne") camera.position.set(cx + d * 0.65, cy + d * 0.55, cz - d * 0.65);
    else camera.position.set(cx + d * 0.65, cy + d * 0.55, cz + d * 0.72);
    controls.update();
  }

  function refreshDisplayDockUI() {
    if (!hostEl) return;
    hostEl.querySelectorAll("[data-vs-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.vsMode === st.visualStyle);
    });
    hostEl.querySelector("#btn-f360-grid")?.classList.toggle("active", !!st.showGrid);
    hostEl.querySelector("#btn-f360-ortho")?.classList.toggle("active", !!st.cameraOrtho);
    const vcProj = hostEl.querySelector("#btn-vc-proj");
    if (vcProj) vcProj.textContent = st.cameraOrtho ? L("Orto", "Ortho") : L("Persp", "Persp");
    const appSw = hostEl.querySelector("#f360-dock-app-dot");
    if (appSw) {
      const sp = F360_APPEARANCES[st.appearance] || F360_APPEARANCES.steel;
      appSw.style.background = sp.hex || "conic-gradient(#4EA8DE, #FF5D8F, #2EC4B6, #FFB703)";
    }
    hostEl.querySelectorAll("[data-app-pick]").forEach((b) => {
      b.classList.toggle("active", b.dataset.appPick === st.appearance);
    });
    hostEl.querySelectorAll("[data-env-pick]").forEach((b) => {
      b.classList.toggle("active", b.dataset.envPick === st.environment);
    });
    hostEl.querySelector("#f360-appear-pop")?.classList.toggle("hidden", st.openDockPop !== "appear");
    hostEl.querySelector("#f360-env-pop")?.classList.toggle("hidden", st.openDockPop !== "env");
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
            ${onSwitchToSolidCraft ? `<button type="button" id="btn-cad-switch-solidcraft" class="f360-sc-switch" title="${L("Cambiar al motor CAD B-Rep SolidCraft", "Switch to SolidCraft B-Rep CAD engine")}">⚡ SolidCraft B-Rep</button>` : ""}
            <button type="button" class="f360-tab active" id="f360-tab-solid">${cadIcon("primitives", 15)} ${L("SÓLIDO", "SOLID")}</button>
            <button type="button" class="f360-tab" id="f360-tab-sketch">${cadIcon("create_sketch", 15)} ${L("BOCETO", "SKETCH")}</button>
            <input id="cad-proj-name" class="f360-doc-name" type="text" maxlength="32" value="${st.projectName}" placeholder="${L("Nombre de pieza", "Part name")}" />
          </div>
          <div class="f360-top-actions">
            <button type="button" id="btn-cad-undo3d" class="f360-mini-btn" title="${L("Deshacer (Ctrl+Z)", "Undo (Ctrl+Z)")}">${cadIcon("undo", 15)}</button>
            <button type="button" id="btn-cad-redo3d" class="f360-mini-btn" title="${L("Rehacer (Ctrl+Y)", "Redo (Ctrl+Y)")}">${cadIcon("redo", 15)}</button>
            <select id="cad-tpl-select" class="f360-sel"><option value="">✨ ${L("Plantillas...", "Templates...")}</option><option value="__empty__">📄 ${L("Nuevo / Escena Vacía", "New / Empty Scene")}</option>${tplOpts}</select>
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
              <button type="button" class="f360-tool-btn" data-f360-act="fillet">
                <span class="f360-ico">${cadIcon("fillet_3d", 20)}</span><small>${L("Fillet (F)", "Fillet (F)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="chamfer">
                <span class="f360-ico">${cadIcon("chamfer", 20)}</span><small>${L("Chaflán", "Chamfer")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="shell">
                <span class="f360-ico">${cadIcon("shell", 20)}</span><small>${L("Vaciado", "Shell")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="combine">
                <span class="f360-ico">${cadIcon("combine", 20)}</span><small>${L("Combinar", "Combine")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="split_body">
                <span class="f360-ico">${cadIcon("split_body", 20)}</span><small>${L("Dividir", "Split")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="move">
                <span class="f360-ico">${cadIcon("move", 20)}</span><small>${L("Mover (M)", "Move (M)")}</small>
              </button>
              <button type="button" class="f360-tool-btn" data-f360-act="scale">
                <span class="f360-ico">${cadIcon("scale", 20)}</span><small>${L("Escalar", "Scale")}</small>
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
          <button type="button" data-add-prim="torus">🍩 ${L("Toroide", "Torus")}</button>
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
          <span><b>E/Q</b>=Extruir · <b>H</b>=Barreno · <b>F</b>=Fillet · <b>M</b>=Mover · <b>A</b>=Apariencia · <b>X</b>=Rayos X · <b>I</b>=Medir · <b>F6</b>=Encuadrar · <b>Ctrl+4..8</b>=Vistas · <b>Ctrl+Z/Y</b>=Undo/Redo</span>
        </div>

        <!-- ESPACIO DE TRABAJO 3 ZONAS CON NAVEGADOR CONTRAÍBLE -->
        <div class="f360-workspace ${st.browserCollapsed ? "browser-collapsed" : ""}">
          <aside id="f360-browser" class="f360-browser ${st.browserCollapsed ? "collapsed" : ""}"></aside>

          <div class="cad-viewport-col">
            <div id="cad-stage-wrap" class="cad-stage-wrap" data-env="${st.environment}">
              <canvas id="cad-canvas"></canvas>

              <!-- Esquina Superior Izquierda: Métricas exactas del sólido (mm / cm³) -->
              <div id="cad-stats-pill" class="cad-stats-pill ${st.csgStats ? "" : "hidden"}"></div>

              <!-- Esquina Superior Derecha: AUTODESK FUSION 360 VIEWCUBE INTERACTIVO -->
              <div id="f360-viewcube" class="f360-viewcube" title="${L("ViewCube Fusion 360: Clic en caras o esquinas para orientar vista", "Fusion 360 ViewCube: Click faces or corners to orient")}">
                <div class="f360-vc-toprow">
                  <button type="button" class="f360-vc-home" data-cad-cam="iso" title="${L("Vista Inicio Isométrica", "Home Isometric View")}">${cadIcon("home_view", 13)}</button>
                  <button type="button" id="btn-vc-proj" class="f360-vc-proj" title="${L("Alternar Cámara Ortográfica / Perspectiva", "Toggle Orthographic / Perspective")}">${st.cameraOrtho ? L("Orto", "Ortho") : L("Persp", "Persp")}</button>
                </div>
                <div class="f360-vc-grid">
                  <button type="button" class="vc-corner" data-cad-cam="iso_nw" title="Iso NO">↖</button>
                  <button type="button" class="vc-face" data-cad-cam="top">${L("SUP", "TOP")}</button>
                  <button type="button" class="vc-corner" data-cad-cam="iso" title="Iso NE">↗</button>
                  <button type="button" class="vc-side" data-cad-cam="left">${L("IZQ", "L")}</button>
                  <button type="button" class="vc-face vc-front" data-cad-cam="front">${L("FRENTE", "FRONT")}</button>
                  <button type="button" class="vc-side" data-cad-cam="right">${L("DER", "R")}</button>
                  <button type="button" class="vc-side" data-cad-cam="back">${L("ATR", "BK")}</button>
                  <button type="button" class="vc-face" data-cad-cam="bottom">${L("INF", "BOT")}</button>
                  <button type="button" class="vc-corner" data-cad-cam="fit" title="${L("Encuadrar todo (F6)", "Fit all (F6)")}">⊡</button>
                </div>
              </div>

              <div id="f360-arrow-pill" class="f360-arrow-pill hidden"></div>
              <div id="f360-op-dialog" class="f360-op-dialog hidden"></div>
              <div id="f360-sel-actions" class="f360-sel-actions hidden"></div>

              <!-- Popover de Apariencia / Materiales Fusion 360 (Atajo: A) -->
              <div id="f360-appear-pop" class="f360-dock-pop hidden">
                <div class="f360-dock-pop-title">🎨 ${L("Apariencia Física Fusion 360 (A)", "Fusion 360 Appearance (A)")}</div>
                <div class="f360-swatch-grid">
                  ${Object.entries(F360_APPEARANCES)
                    .map(
                      ([k, sp]) => `<button type="button" class="f360-swatch-btn ${st.appearance === k ? "active" : ""}" data-app-pick="${k}">
                        <span class="f360-swatch-dot" style="background:${sp.hex || "conic-gradient(#4EA8DE,#FF5D8F,#2EC4B6,#FFB703)"}"></span>
                        <span>${isEs() ? sp.es : sp.en}</span>
                      </button>`
                    )
                    .join("")}
                </div>
              </div>

              <!-- Popover de Entornos de Estudio Fusion 360 -->
              <div id="f360-env-pop" class="f360-dock-pop hidden">
                <div class="f360-dock-pop-title">💡 ${L("Entorno de Estudio Fusion 360", "Fusion 360 Studio Environment")}</div>
                <div class="f360-env-list">
                  ${Object.entries(F360_ENVIRONMENTS)
                    .map(
                      ([k, ev]) => `<button type="button" class="f360-swatch-btn ${st.environment === k ? "active" : ""}" data-env-pick="${k}">
                        <span>${ev.dark ? "🌙" : "☀️"} ${isEs() ? ev.es : ev.en}</span>
                      </button>`
                    )
                    .join("")}
                </div>
              </div>

              <!-- BARRA FLOTANTE INFERIOR DE VISUALIZACIÓN Y ESTILOS FUSION 360 (Sólido, Sombreado, Rayos X, Ocultas, Alámbrico, Apariencia, Entorno, Rejilla, Orto) -->
              <div id="f360-display-dock" class="f360-display-dock">
                <button type="button" class="f360-dock-btn" data-cad-cam="fit" title="${L("Encuadrar todo (F6)", "Fit View (F6)")}">
                  ${cadIcon("fit", 15)} <span>${L("Encuadrar", "Fit")}</span>
                </button>
                <span class="f360-dock-sep"></span>
                <button type="button" class="f360-dock-btn ${st.visualStyle === "shaded_edges" ? "active" : ""}" data-vs-mode="shaded_edges" title="${L("Sombreado con Aristas Visibles (Ctrl+6)", "Shaded with Visible Edges (Ctrl+6)")}">
                  ${cadIcon("vs_shaded_edges", 15)} <span>${L("Sólido", "Shaded+Edges")}</span>
                </button>
                <button type="button" class="f360-dock-btn ${st.visualStyle === "shaded" ? "active" : ""}" data-vs-mode="shaded" title="${L("Solo Sombreado Suave (Ctrl+4)", "Shaded Only (Ctrl+4)")}">
                  ${cadIcon("vs_shaded", 15)} <span>${L("Suave", "Shaded")}</span>
                </button>
                <button type="button" class="f360-dock-btn ${st.visualStyle === "xray" ? "active" : ""}" data-vs-mode="xray" title="${L("Rayos X / X-Ray Translúcido con Aristas Internas (X / Ctrl+8)", "X-Ray Mode with Internal Edges (X / Ctrl+8)")}">
                  ${cadIcon("vs_xray", 15)} <span>${L("Rayos X", "X-Ray")}</span>
                </button>
                <button type="button" class="f360-dock-btn ${st.visualStyle === "shaded_hidden" ? "active" : ""}" data-vs-mode="shaded_hidden" title="${L("Sombreado con Aristas Ocultas (Ctrl+5)", "Shaded with Hidden Edges (Ctrl+5)")}">
                  ${cadIcon("vs_hidden", 15)} <span>${L("Ocultas", "Hidden")}</span>
                </button>
                <button type="button" class="f360-dock-btn ${st.visualStyle === "wireframe" ? "active" : ""}" data-vs-mode="wireframe" title="${L("Estructura Alámbrica (Ctrl+7)", "Wireframe (Ctrl+7)")}">
                  ${cadIcon("vs_wireframe", 15)} <span>${L("Alámbrico", "Wireframe")}</span>
                </button>
                <span class="f360-dock-sep"></span>
                <button type="button" id="btn-f360-appear" class="f360-dock-btn" title="${L("Apariencia / Color de Sólidos (A)", "Solid Appearance / Material (A)")}">
                  <span id="f360-dock-app-dot" class="f360-swatch-dot" style="background:${F360_APPEARANCES[st.appearance]?.hex || "#b2bac4"}"></span>
                  <span>${L("Apariencia", "Appear.")}</span>
                </button>
                <button type="button" id="btn-f360-env" class="f360-dock-btn" title="${L("Entorno e Iluminación Fusion 360", "Fusion 360 Studio Environment")}">
                  ${cadIcon("environment", 15)} <span>${L("Entorno", "Env.")}</span>
                </button>
                <button type="button" id="btn-f360-grid" class="f360-dock-btn ${st.showGrid ? "active" : ""}" title="${L("Mostrar/Ocultar Rejilla CAD", "Toggle CAD Grid")}">
                  ${cadIcon("grid_cad", 15)}
                </button>
                <button type="button" id="btn-f360-ortho" class="f360-dock-btn ${st.cameraOrtho ? "active" : ""}" title="${L("Cámara Ortográfica / Perspectiva", "Orthographic / Perspective")}">
                  ${cadIcon("ortho_cam", 15)}
                </button>
              </div>
            </div>
            <div class="cad-legend">
              <span>🎯 ${L("Estilos Fusion 360: Sólido · Suave · Rayos X (X) · Ocultas · Alámbrico · Apariencia (A) · Clic = Cara/Arista · Ctrl+Clic = Múltiple", "Fusion 360 Styles: Solid · Shaded · X-Ray (X) · Hidden · Wireframe · Appearance (A) · Click = Face/Edge · Ctrl+Click = Multi")}</span>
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
            <div class="f360-tl-sel-acts">
              <button type="button" id="btn-tl-edit" class="f360-tl-mini" title="${L("Editar operación seleccionada (Doble clic)", "Edit selected feature (Double-click)")}">✏️</button>
              <button type="button" id="btn-tl-vis" class="f360-tl-mini" title="${L("Ocultar / Mostrar selección", "Hide / Show selected")}">${cadIcon("eye_open", 13)}</button>
              <button type="button" id="btn-tl-dup" class="f360-tl-mini" title="${L("Duplicar selección", "Duplicate selected")}">${cadIcon("copy", 13)}</button>
              <button type="button" id="btn-tl-move-l" class="f360-tl-mini" title="${L("Mover antes", "Move earlier")}">◀</button>
              <button type="button" id="btn-tl-move-r" class="f360-tl-mini" title="${L("Mover después", "Move later")}">▶</button>
            </div>
            <button type="button" id="btn-cad-export" class="btn-giant-go f360-print-btn">🚀 ${L("Enviar a MiaSlicer", "Send to MiaSlicer")}</button>
          </div>
        </div>
      </div>
    `;

    // Bind eventos principales
    hostEl.querySelector("#btn-cad-back-mia")?.addEventListener("click", () => { if (onExitToMia) onExitToMia(); });
    hostEl.querySelector("#btn-cad-open-pro")?.addEventListener("click", () => { if (onOpenProLab) onOpenProLab(); });
    hostEl.querySelector("#btn-cad-switch-solidcraft")?.addEventListener("click", () => { if (onSwitchToSolidCraft) onSwitchToSolidCraft(); });
    hostEl.querySelector("#btn-cad-undo3d")?.addEventListener("click", doUndo3D);
    hostEl.querySelector("#btn-cad-redo3d")?.addEventListener("click", doRedo3D);
    hostEl.querySelector("#btn-cad-keys")?.addEventListener("click", () => {
      st.showShortcuts = !st.showShortcuts;
      hostEl.querySelector("#f360-keys-drawer")?.classList.toggle("hidden", !st.showShortcuts);
    });
    hostEl.querySelector("#cad-proj-name").addEventListener("input", (e) => (st.projectName = e.target.value));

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

    // Timeline playback + rollback (por registro agrupado estilo Fusion 360!)
    const setRollback = (pos) => {
      const clamped = Math.max(0, Math.min(st.features.length, pos));
      st.rollbackIndex = clamped >= st.features.length ? null : clamped;
      st.selectedFace = null; st.selectedProfile = null; st.selectedProfiles = []; clearFaceHighlight();
      updateModeButtons();
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
    };
    const stepRollbackByEntry = (delta) => {
      const entries = buildTimelineEntries();
      const rb = getRollbackPos();
      let curStep = entries.filter((e) => e.endIdx <= rb).length;
      const nextStep = Math.max(0, Math.min(entries.length, curStep + delta));
      const nextPos = nextStep === 0 ? 0 : entries[nextStep - 1].endIdx;
      setRollback(nextPos);
    };
    hostEl.querySelector("#btn-tl-start").addEventListener("click", () => { stopTimelinePlay(); setRollback(0); });
    hostEl.querySelector("#btn-tl-prev").addEventListener("click", () => { stopTimelinePlay(); stepRollbackByEntry(-1); });
    hostEl.querySelector("#btn-tl-next").addEventListener("click", () => { stopTimelinePlay(); stepRollbackByEntry(1); });
    hostEl.querySelector("#btn-tl-end").addEventListener("click", () => { stopTimelinePlay(); setRollback(st.features.length); });
    hostEl.querySelector("#btn-tl-play").addEventListener("click", () => {
      if (playTimer) { stopTimelinePlay(); hostEl.querySelector("#btn-tl-play").textContent = "▶️"; return; }
      const entries = buildTimelineEntries();
      if (!entries.length) return;
      let stepIdx = getRollbackPos() >= st.features.length ? 0 : entries.filter((e) => e.endIdx <= getRollbackPos()).length;
      setRollback(stepIdx === 0 ? 0 : entries[stepIdx - 1].endIdx);
      hostEl.querySelector("#btn-tl-play").textContent = "⏸️";
      playTimer = setInterval(() => {
        const curEntries = buildTimelineEntries();
        stepIdx += 1;
        const pos = stepIdx >= curEntries.length ? st.features.length : curEntries[stepIdx - 1].endIdx;
        setRollback(pos);
        if (stepIdx >= curEntries.length) { stopTimelinePlay(); const b2 = hostEl?.querySelector("#btn-tl-play"); if (b2) b2.textContent = "▶️"; }
      }, 750);
    });
    const getSelectedEntry = () => {
      const entries = buildTimelineEntries();
      return entries.find((e) => e.features.some((f) => f.id === st.selectedId)) || null;
    };
    const reorderSelected = (dir) => {
      const entries = buildTimelineEntries();
      const eIdx = entries.findIndex((e) => e.features.some((f) => f.id === st.selectedId));
      const nextIdx = eIdx + dir;
      if (eIdx < 0 || nextIdx < 0 || nextIdx >= entries.length) return;
      pushUndo3D();
      const [moved] = entries.splice(eIdx, 1);
      entries.splice(nextIdx, 0, moved);
      st.features = entries.flatMap((e) => e.features);
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    };
    hostEl.querySelector("#btn-tl-move-l").addEventListener("click", () => reorderSelected(-1));
    hostEl.querySelector("#btn-tl-move-r").addEventListener("click", () => reorderSelected(1));
    hostEl.querySelector("#btn-tl-edit").addEventListener("click", () => {
      const entry = getSelectedEntry();
      if (entry) openEditDialogForFeature(entry.lead);
    });
    hostEl.querySelector("#btn-tl-vis").addEventListener("click", () => {
      const entry = getSelectedEntry();
      if (!entry) return;
      pushUndo3D();
      const nextVis = entry.lead.visible === false ? true : false;
      for (const f of entry.features) f.visible = nextVis;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    hostEl.querySelector("#btn-tl-dup").addEventListener("click", () => {
      const entry = getSelectedEntry();
      if (!entry) return;
      pushUndo3D();
      const newGid = entry.features.length > 1 ? uid("grp") : null;
      const copies = entry.features.map((f) => {
        const cp = deepClone(f);
        cp.id = uid();
        if (newGid) { cp.group_id = newGid; cp.group_label = `${f.group_label || f.name || f.type} (2)`; }
        cp.name = (f.name || f.type) + " (2)";
        cp.x = r1((Number(cp.x) || 0) + 10);
        if (cp.anchor_x !== undefined) cp.anchor_x = r1((Number(cp.anchor_x) || 0) + 10);
        return cp;
      });
      for (const cp of copies) insertFeatureAtTimeline(cp, false);
      st.selectedId = copies[0].id;
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });

    // Arrastre interactivo estilo Fusion 360 en la Línea de Tiempo:
    // 1) Arrastrar la barra naranja/azul de Rollback izquierda/derecha para viajar en vivo por el historial
    // 2) Arrastrar cualquier icono/operación izquierda/derecha para reordenar pasos
    // 3) Rueda del ratón para desplazar horizontalmente la línea de tiempo
    const tlStripEl = hostEl.querySelector("#cad-feature-tree");
    if (tlStripEl) {
      tlStripEl.addEventListener("wheel", (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && tlStripEl.scrollWidth > tlStripEl.clientWidth) {
          e.preventDefault();
          tlStripEl.scrollLeft += e.deltaY;
        }
      }, { passive: false });

      let tlDragJustFinished = false;
      tlStripEl.addEventListener("click", (e) => {
        if (tlDragJustFinished) {
          e.stopPropagation();
          e.preventDefault();
          tlDragJustFinished = false;
        }
      }, true);

      tlStripEl.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;

        // Caso A: Agarrar la barra vertical de Rollback para moverla adelante/atrás en tiempo real!
        const rbHit = e.target.closest(".f360-rollback-bar");
        if (rbHit) {
          e.preventDefault();
          stopTimelinePlay();
          const playBtn = hostEl?.querySelector("#btn-tl-play");
          if (playBtn) playBtn.textContent = "▶️";
          tlStripEl.classList.add("is-scrubbing");
          document.body.style.cursor = "ew-resize";

          const scrubToX = (clientX) => {
            const stripRect = tlStripEl.getBoundingClientRect();
            if (clientX < stripRect.left + 26) tlStripEl.scrollLeft -= 14;
            else if (clientX > stripRect.right - 26) tlStripEl.scrollLeft += 14;

            const entries = buildTimelineEntries();
            const tiles = Array.from(tlStripEl.querySelectorAll(".f360-tl-tile"));
            let step = 0;
            for (let i = 0; i < tiles.length; i++) {
              const r = tiles[i].getBoundingClientRect();
              if (clientX >= r.left + r.width * 0.5) step = i + 1;
              else break;
            }
            const clampedStep = Math.max(0, Math.min(entries.length, step));
            const targetPos = clampedStep === 0 ? 0 : entries[clampedStep - 1].endIdx;
            if (targetPos !== getRollbackPos()) {
              setRollback(targetPos);
            }
          };

          const onMove = (ev) => { scrubToX(ev.clientX); };
          const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            tlStripEl.classList.remove("is-scrubbing");
            document.body.style.cursor = "";
            tlDragJustFinished = true;
            setTimeout(() => { tlDragJustFinished = false; }, 40);
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onUp);
          return;
        }

        // Caso B: Arrastrar una ficha de operación izquierda/derecha para reordenarla en el historial!
        if (e.target.closest("[data-tree-del]")) return;
        const tileHit = e.target.closest(".f360-tl-tile");
        if (tileHit) {
          const startX = e.clientX;
          const startId = tileHit.dataset.treeSel;
          let dragging = false;
          let dropIdx = -1;

          const clearDropMarks = () => {
            tlStripEl.querySelectorAll(".f360-tl-tile").forEach((el) => {
              el.classList.remove("is-dragging", "is-drop-before", "is-drop-after");
            });
          };

          const onMove = (ev) => {
            if (!dragging) {
              if (Math.abs(ev.clientX - startX) < 8) return;
              dragging = true;
              document.body.style.cursor = "grabbing";
              tileHit.classList.add("is-dragging");
            }
            const stripRect = tlStripEl.getBoundingClientRect();
            if (ev.clientX < stripRect.left + 26) tlStripEl.scrollLeft -= 12;
            else if (ev.clientX > stripRect.right - 26) tlStripEl.scrollLeft += 12;

            const tiles = Array.from(tlStripEl.querySelectorAll(".f360-tl-tile"));
            clearDropMarks();
            tileHit.classList.add("is-dragging");
            dropIdx = tiles.length;
            for (let i = 0; i < tiles.length; i++) {
              const r = tiles[i].getBoundingClientRect();
              if (ev.clientX < r.left + r.width * 0.5) {
                dropIdx = i;
                tiles[i].classList.add("is-drop-before");
                break;
              }
            }
            if (dropIdx === tiles.length && tiles.length) {
              tiles[tiles.length - 1].classList.add("is-drop-after");
            }
          };

          const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            document.body.style.cursor = "";
            clearDropMarks();
            if (!dragging) return;
            tlDragJustFinished = true;
            setTimeout(() => { tlDragJustFinished = false; }, 40);

            const entries = buildTimelineEntries();
            const fromIdx = entries.findIndex((ent) => ent.features.some((x) => x.id === startId));
            if (fromIdx < 0 || dropIdx < 0) return;
            let toIdx = dropIdx > fromIdx ? dropIdx - 1 : dropIdx;
            toIdx = Math.max(0, Math.min(entries.length - 1, toIdx));
            if (toIdx === fromIdx) return;
            pushUndo3D();
            const [moved] = entries.splice(fromIdx, 1);
            entries.splice(toIdx, 0, moved);
            st.features = entries.flatMap((ent) => ent.features);
            st.selectedId = moved.lead.id;
            renderFeatureTreeAndInspector();
            rebuildLive3DPrimitives();
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onUp);
        }
      });
    }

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
        if ((st.selectedProfiles && st.selectedProfiles.length) || st.selectedProfile) {
          createOperationFromSelectedProfiles(act, "join"); return;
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
          cur.mode_3d = act; updateModeButtons();
          if (act === "revolve") openRevolveDialog(cur, preSnap);
          else if (act === "shell") openShellDialog(cur, preSnap);
          else if (act === "loft") openLoftDialog(cur, preSnap);
          else openExtrudeDialog(cur, preSnap, null);
        } else if (cur && act === "extrude" && ["box", "cylinder", "tube", "cone"].includes(cur.type)) {
          openExtrudeDialog(cur, snapshot3D(), null);
        } else if (cur && act === "shell" && cur.type !== "screw_hole" && cur.type !== "text") {
          openShellDialog(cur, snapshot3D());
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
      if (act === "chamfer") {
        const fids = [...(st.selectedFaces || []).map((x) => x.featureId), ...(st.selectedEdges || []).map((x) => x.featureId)];
        if (fids.length > 0) { clearAll3DSelection(); openMultiChamferDialog(fids, snapshot3D()); return; }
        if (!cur) { showToast(L("💡 Selecciona un cuerpo, cara o arista para aplicar Chaflán", "💡 Select a body, face, or edge to apply Chamfer"), 2400); return; }
        openChamferDialog(cur, snapshot3D());
        return;
      }
      if (act === "combine") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para Combinar", "💡 Select a body to Combine"), 2400); return; }
        openCombineDialog(cur, snapshot3D());
        return;
      }
      if (act === "move") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para Mover / Copiar", "💡 Select a body to Move / Copy"), 2400); return; }
        openMoveCopyDialog(cur, snapshot3D());
        return;
      }
      if (act === "scale") {
        if (!cur) { showToast(L("💡 Selecciona un cuerpo para Escalar", "💡 Select a body to Scale"), 2400); return; }
        openScaleDialog(cur, snapshot3D());
        return;
      }
      if (act === "split_body") {
        if (!st.features.length) { showToast(L("💡 Crea un cuerpo primero para Dividir", "💡 Create a body first to Split"), 2400); return; }
        openSplitBodyDialog(cur || st.features[0], snapshot3D());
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
      if (!k) return;
      if (k === "__empty__") {
        if (st.opDialog) cancelOpDialog(true);
        pushUndo3D();
        st.features = [];
        st.constructionPlanes = [];
        st.selectedId = null;
        st.projectName = L("Nueva_Pieza_3D", "New_Part_3D");
        st.csgStats = null;
        st.rollbackIndex = null;
        clearAll3DSelection();
        hostEl.querySelector("#cad-proj-name").value = st.projectName;
        e.target.value = "";
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateModeButtons(); updateSelectionBanner();
        showToast(L("📄 Escena CAD vacía lista para diseñar", "📄 Empty CAD workspace ready"), 2000);
        return;
      }
      if (!st.templates[k]) return;
      if (st.opDialog) cancelOpDialog(true);
      pushUndo3D();
      st.features = deepClone(st.templates[k].features);
      st.selectedId = st.features[0]?.id || null;
      st.projectName = (isEs() ? st.templates[k].name_es : st.templates[k].name_en)
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
      st.csgStats = null; st.rollbackIndex = null;
      clearAll3DSelection();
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
        st.rollbackIndex = null; st.selectedFace = null; st.selectedProfile = null; clearFaceHighlight();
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
    hostEl.querySelector("#btn-vc-proj")?.addEventListener("click", () => toggleCameraProjection());
    hostEl.querySelectorAll("[data-vs-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        st.visualStyle = btn.dataset.vsMode;
        st.openDockPop = null;
        refreshDisplayDockUI();
        rebuildLive3DPrimitives();
      });
    });
    hostEl.querySelector("#btn-f360-appear")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      st.openDockPop = st.openDockPop === "appear" ? null : "appear";
      refreshDisplayDockUI();
    });
    hostEl.querySelector("#btn-f360-env")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      st.openDockPop = st.openDockPop === "env" ? null : "env";
      refreshDisplayDockUI();
    });
    hostEl.querySelectorAll("[data-app-pick]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        st.appearance = btn.dataset.appPick;
        st.openDockPop = null;
        refreshDisplayDockUI();
        rebuildLive3DPrimitives();
      });
    });
    hostEl.querySelectorAll("[data-env-pick]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        st.environment = btn.dataset.envPick;
        st.openDockPop = null;
        applyViewportEnvironment();
        refreshDisplayDockUI();
        rebuildLive3DPrimitives();
      });
    });
    hostEl.querySelector("#btn-f360-grid")?.addEventListener("click", () => {
      st.showGrid = !st.showGrid;
      rebuildFusionGroundGrid();
      refreshDisplayDockUI();
    });
    hostEl.querySelector("#btn-f360-ortho")?.addEventListener("click", () => toggleCameraProjection());
    hostEl.addEventListener("click", (ev) => {
      if (st.openDockPop && !ev.target.closest(".f360-dock-pop") && !ev.target.closest("#btn-f360-appear") && !ev.target.closest("#btn-f360-env")) {
        st.openDockPop = null;
        refreshDisplayDockUI();
      }
    });
    hostEl.querySelector("#btn-cad-export").addEventListener("click", exportToMiaSlicer);

    initCadViewport(hostEl.querySelector("#cad-canvas"), hostEl.querySelector("#cad-stage-wrap"));
    renderFeatureTreeAndInspector();
    updateSelectionBanner();
    refreshDisplayDockUI();

    // Atajos de teclado oficiales Fusion 360 en modo 3D + Vistas Ctrl+4..8 + X-Ray + Apariencia (A)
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
      if ((e.ctrlKey || e.metaKey) && ["4", "5", "6", "7", "8"].includes(e.key)) {
        e.preventDefault();
        const map = { "4": "shaded", "5": "shaded_hidden", "6": "shaded_edges", "7": "wireframe", "8": "xray" };
        st.visualStyle = map[e.key];
        refreshDisplayDockUI();
        rebuildLive3DPrimitives();
        return;
      }
      if (e.key === "F6") {
        e.preventDefault();
        fitCameraToScene();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (st.openDockPop) { st.openDockPop = null; refreshDisplayDockUI(); return; }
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
      else if (k === "m") runRibbonAction("move");
      else if (k === "a") { st.openDockPop = st.openDockPop === "appear" ? null : "appear"; refreshDisplayDockUI(); }
      else if (k === "x") {
        st.visualStyle = st.visualStyle === "xray" ? "shaded_edges" : "xray";
        refreshDisplayDockUI();
        rebuildLive3DPrimitives();
        showToast(st.visualStyle === "xray" ? L("🩻 Modo Rayos X (X-Ray) activado", "🩻 X-Ray mode enabled") : L("🧊 Sombreado con Aristas activado", "🧊 Shaded with Edges enabled"), 1500);
      }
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
    const sp = hostEl.querySelector("#cad-stats-pill");
    if (!sp) return;
    if (st.csgStats && st.csgStats.volume_cm3 > 0) {
      const [sx, sy, sz] = st.csgStats.exact_size_mm || [0, 0, 0];
      const estG = (Number(st.csgStats.volume_cm3 || 0) * 1.24).toFixed(1);
      sp.textContent = `📏 ${sx}×${sy}×${sz} mm · ${st.csgStats.volume_cm3} cm³ (~${estG}g)`;
      sp.classList.remove("hidden");
    } else {
      sp.classList.add("hidden");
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
    if (f.type === "torus") return cadIcon("torus", 16);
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
                    ${
                      bodies.length
                        ? bodies
                            .map(
                              (f) => `<div class="f360-br-item ${f.id === st.selectedId ? "active" : ""} ${f.visible === false ? "is-hidden" : ""}" data-br-sel="${f.id}">
                                ${getFeatureSvgIcon(f)}
                                <span class="f360-br-name">${f.name || f.type}</span>
                                <button type="button" data-br-vis="${f.id}" class="f360-eye-btn">${cadIcon(f.visible === false ? "eye_off" : "eye_open", 13)}</button>
                              </div>`
                            )
                            .join("")
                        : `<div class="f360-br-empty">${L("Sin cuerpos", "No bodies")}</div>`
                    }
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
          if (!bodies.length) return;
          pushUndo3D();
          const next = !allBodiesVis;
          bodies.forEach((b) => (b.visible = next));
          renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
        });
        browserEl.querySelector("#btn-br-vis-sketches").addEventListener("click", () => {
          if (!sketches.length) return;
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

    // 2) LÍNEA DE TIEMPO PARAMÉTRICA INFERIOR LIMPIA ESTILO FUSION 360 (Iconos compactos + 1 registro por grupo multi-cara!)
    const tlEntries = buildTimelineEntries();
    const activeEntriesCount = tlEntries.filter((e) => e.endIdx <= rbPos).length;
    if (cntEl) cntEl.textContent = `${activeEntriesCount}/${tlEntries.length}`;

    const tlPieces = [];
    const rbMarkerHtml = `<span class="f360-rollback-bar" title="${L("Arrastra ◀ ▶ para mover la barra del tiempo atrás o adelante (estilo Fusion 360)", "Drag ◀ ▶ to scrub timeline backward/forward (Fusion 360 style)")}"><span class="f360-rb-knob"></span><span class="f360-rb-line"></span></span>`;
    let rbPlaced = false;
    if (rbPos <= 0) {
      tlPieces.push(rbMarkerHtml);
      rbPlaced = true;
    }

    const shortTlLabel = (entry) => {
      const f = entry.lead;
      const raw = (entry.features.length > 1 && f.group_label) ? f.group_label : (f.name || f.type);
      return String(raw)
        .replace(/^Sketch\s+\d+\s*->\s*/i, "")
        .replace(/^Boceto en Cara\s*/i, L("Boc. ", "Sk. "))
        .replace(/^Extrusión Cara\s*/i, L("Extr. ", "Ext. "))
        .replace(/^Corte Cara\s*/i, L("Corte ", "Cut "))
        .replace(/^Extrusión Lateral\s*/i, L("Extr. ", "Ext. "))
        .replace(/^Corte Lateral\s*/i, L("Corte ", "Cut "))
        .trim();
    };

    tlEntries.forEach((entry, eIdx) => {
      const f = entry.lead;
      const isMulti = entry.features.length > 1;
      const sel = entry.features.some((x) => x.id === st.selectedId) ? "active" : "";
      const hid = entry.features.every((x) => x.visible === false) ? "is-hidden" : "";
      const rolled = entry.startIdx >= rbPos ? "is-rolled-back" : "";
      const isSkOnly = f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only";
      const opCls = isSkOnly ? "op-sketch" : `op-${f.op || "join"}`;
      const fullName = isMulti ? `${f.group_label || f.name || f.type} (${entry.features.length} ${L("caras", "faces")})` : (f.name || f.type);
      const shortName = shortTlLabel(entry);
      const tip = `${eIdx + 1}. ${fullName} · ${isSkOnly ? L("Doble clic = Editar Boceto", "Double-click = Edit Sketch") : L("Doble clic = Editar · Clic der. = Rollback aquí", "Double-click = Edit · Right-click = Rollback here")}`;
      tlPieces.push(`
        <div class="f360-tl-tile ${sel} ${hid} ${rolled} ${opCls}" data-tree-sel="${f.id}" data-tree-roll="${entry.endIdx}" title="${tip}">
          <div class="f360-tl-top">
            <span class="f360-tl-ico">${getFeatureSvgIcon(f)}</span>
            ${isMulti ? `<span class="f360-tl-mult">×${entry.features.length}</span>` : ""}
            <button type="button" class="f360-tl-del-btn" data-tree-del="${f.id}" title="${L("Eliminar este paso", "Delete this step")}">${cadIcon("trash", 12)}</button>
          </div>
          <span class="f360-tl-lbl">${shortName}</span>
          ${hid ? `<span class="f360-tl-hid-dot" title="${L("Oculto", "Hidden")}"></span>` : ""}
        </div>
      `);
      if (!rbPlaced && entry.startIdx < rbPos && rbPos <= entry.endIdx) {
        tlPieces.push(rbMarkerHtml);
        rbPlaced = true;
      }
    });
    if (!rbPlaced) tlPieces.push(rbMarkerHtml);
    treeEl.innerHTML = tlPieces.join("");

    // Actualizar icono ojo del botón de visibilidad en la barra derecha
    const selEntryNow = tlEntries.find((e) => e.features.some((x) => x.id === st.selectedId));
    const visBtn = hostEl.querySelector("#btn-tl-vis");
    if (visBtn && selEntryNow) {
      visBtn.innerHTML = cadIcon(selEntryNow.lead.visible === false ? "eye_off" : "eye_open", 13);
    }

    treeEl.querySelectorAll("[data-tree-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        const targetId = btn.dataset.treeDel;
        const entries = buildTimelineEntries();
        const entry = entries.find((ent) => ent.features.some((x) => x.id === targetId));
        if (!entry) return;
        if (st.opDialog) cancelOpDialog(true);
        pushUndo3D();
        const rmIds = new Set(entry.features.map((f) => f.id));
        const prevRb = st.rollbackIndex;
        st.features = st.features.filter((x) => !rmIds.has(x.id));
        if (prevRb !== null && prevRb !== undefined) {
          const removedBefore = entry.features.filter((_, idx) => entry.startIdx + idx < prevRb).length;
          const nextRb = Math.max(0, prevRb - removedBefore);
          st.rollbackIndex = nextRb >= st.features.length ? null : nextRb;
        }
        if (rmIds.has(st.selectedId)) {
          st.selectedId = st.features[0]?.id || null;
          clearAll3DSelection();
        } else if (
          (st.selectedFaces || []).some((x) => rmIds.has(x.featureId)) ||
          (st.selectedEdges || []).some((x) => rmIds.has(x.featureId)) ||
          (st.selectedProfiles || []).some((x) => rmIds.has(x.featureId))
        ) {
          clearAll3DSelection();
        }
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateModeButtons();
        updateSelectionBanner();
      });
    });

    treeEl.querySelectorAll("[data-tree-sel]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("[data-tree-del]")) return;
        st.selectedId = row.dataset.treeSel; renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
      });
      row.addEventListener("dblclick", (e) => {
        if (e.target.closest("[data-tree-del]")) return;
        const f = st.features.find((x) => x.id === row.dataset.treeSel);
        if (!f) return;
        openEditDialogForFeature(f);
      });
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const pos = Number(row.dataset.treeRoll);
        if (!Number.isFinite(pos)) return;
        st.rollbackIndex = pos >= st.features.length ? null : pos;
        st.selectedFace = null; st.selectedProfile = null; st.selectedProfiles = []; clearFaceHighlight();
        renderFeatureTreeAndInspector(); rebuildLive3DPrimitives(); updateSelectionBanner();
        showToast(L("📍 Rollback movido a este paso", "📍 Rollback moved here"), 1400);
      });
    });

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
    } else if (cur.type === "torus") {
      dimsHtml = `<div class="cad-num-grid">${numField("major_diam", L("Ø Exterior", "Outer Ø"), cur.major_diam, 1, 8, 240)}${numField("tube_diam", L("Ø Aro", "Tube Ø"), cur.tube_diam, 0.5, 2, 90)}</div>`;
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
              <button type="button" id="btn-ext-flip" class="${cur.ext_dir === "flip" ? "active" : ""}">⇄ ${L("Invertir Dirección", "Flip Direction")}</button>
              <button type="button" id="btn-ext-sym" class="${cur.ext_dir === "sym" || cur.symmetric ? "active" : ""}">⇳ ${L("Simétrico", "Symmetric")}</button>
            </div>
            <div class="cad-num-grid">
              ${numField("taper_deg", L("Taper°", "Taper°"), cur.taper_deg || 0, 1, -35, 35)}
              ${numField("edge_fillet_mm", L("Fillet 3D", "Fillet 3D"), cur.edge_fillet_mm || 0, 0.2, 0, 14)}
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
          ? `<div class="cad-sec-lbl">${L("🎨 Apariencia y Material (A)", "🎨 Appearance & Material (A)")}</div>
             <div class="cad-num-grid" style="margin-bottom:6px">
               <label class="cad-num-field">
                 <span>${L("Material Cuerpo", "Body Material")}</span>
                 <select data-cf="appearance">
                   <option value="" ${!cur.appearance ? "selected" : ""}>${L("Global Fusion", "Global Fusion")}</option>
                   ${Object.entries(F360_APPEARANCES)
                     .map(([k, sp]) => `<option value="${k}" ${cur.appearance === k ? "selected" : ""}>${isEs() ? sp.es : sp.en}</option>`)
                     .join("")}
                 </select>
               </label>
               ${numField("smooth", L("Unión Suave", "Blend mm"), cur.smooth || 0, 0.5, 0, 6)}
             </div>
             <div class="cad-spool-bar">
               <span>🖨️ U1:</span>
               ${[1, 2, 3, 4].map((sp) => `<button type="button" class="mc-mini-spool ${(cur.spool || 1) === sp ? "active" : ""}" style="--sp:${spools[sp - 1]}" data-set-spool="${sp}">${sp}</button>`).join("")}
             </div>`
          : ""
      }
    `;

    // Bind Inspector controls (propaga automáticamente a todo el grupo multi-cara si existe `group_id`!)
    const STR_SELECTS = new Set(["metric", "head_type", "plane", "mode_3d", "extent_type", "extent_target_id", "appearance"]);
    const GROUP_SYNC_KEYS = new Set(["h", "taper_deg", "edge_fillet_mm", "chamfer_mm", "offset_mm", "metric", "head_type", "wall_mm", "floor_mm", "shell_wall_mm", "shell_floor_mm", "smooth", "appearance", "extent_type", "extent_target_id", "w", "d", "diam"]);
    inspEl.querySelectorAll("[data-cf]").forEach((inp) => {
      const handler = (ev) => {
        const k = inp.dataset.cf;
        if (ev.type === "change") pushUndo3D();
        const val = inp.tagName === "SELECT" && STR_SELECTS.has(k) ? inp.value : Number(inp.value);
        const targets = cur.group_id && GROUP_SYNC_KEYS.has(k) ? getGroupFeaturesFor(cur) : [cur];
        for (const t of targets) {
          t[k] = val;
          if (t.face_attach && (k === "x" || k === "y" || k === "z")) {
            const fp = String(t.face_attach.plane || "XY").toUpperCase();
            if ((fp === "XY" && k === "z") || (fp === "XZ" && k === "y") || (fp === "YZ" && k === "x")) {
              t.face_attach = null;
            }
          }
          if (k === "h" && t.type === "sketch_feature" && String(t.mode_3d || "extrude").toLowerCase() === "extrude" && (t.extent_type || "distance") === "distance") {
            ensureExtrudeAnchor(t);
            t.base_dist = (t.ext_dir === "sym" && (t.sym_mode || "half") === "half")
              ? Math.max(0.5, r1(Number(t.h) * 0.5))
              : Math.max(0.5, r1(Number(t.h)));
            applyExtrudeSpanFromAnchor(t);
            resolveExtrudeOpForDirection(t, {
              opMode: t.op_mode || "auto",
              manualOp: t.manual_op || t.op || "join",
              worldSign: getFeatureWorldExtrudeSign(t),
              excludeIds: new Set(targets.map((x) => x.id)),
              allowFlipForCut: false,
            });
          } else if (k === "extent_type" || k === "extent_target_id" || k === "plane") {
            applyExtrudeExtent(t);
          }
        }
        if (k === "extent_type" || k === "extent_target_id" || k === "plane") {
          renderFeatureTreeAndInspector();
        }
        updateModeButtons();
        rebuildLive3DPrimitives();
      };
      inp.addEventListener("input", handler);
      inp.addEventListener("change", handler);
    });

    inspEl.querySelector("#btn-ext-flip")?.addEventListener("click", () => {
      pushUndo3D();
      const grp = getGroupFeaturesFor(cur);
      const grpSet = new Set(grp.map((x) => x.id));
      const nextDir = cur.ext_dir === "flip" ? "normal" : "flip";
      for (const t of grp) {
        ensureExtrudeAnchor(t);
        t.ext_dir = nextDir;
        t.symmetric = false;
        applyExtrudeSpanFromAnchor(t);
        resolveExtrudeOpForDirection(t, {
          opMode: t.op_mode || "auto",
          manualOp: t.manual_op || t.op || "join",
          worldSign: getFeatureWorldExtrudeSign(t),
          excludeIds: grpSet,
          allowFlipForCut: false,
        });
      }
      if (st.opDialog && st.opDialog.kind === "extrude" && (st.opDialog.targetId === cur.id || (st.opDialog.targetIds || []).includes(cur.id))) {
        st.opDialog.params.op = cur.op || "join";
        st.opDialog.params.dir = cur.ext_dir || "normal";
        renderOpDialog(false);
      }
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    });
    inspEl.querySelector("#btn-ext-sym")?.addEventListener("click", () => {
      pushUndo3D();
      const grp = getGroupFeaturesFor(cur);
      const grpSet = new Set(grp.map((x) => x.id));
      const nextDir = (cur.ext_dir === "sym" || cur.symmetric) ? "normal" : "sym";
      for (const t of grp) {
        ensureExtrudeAnchor(t);
        t.ext_dir = nextDir;
        t.symmetric = nextDir === "sym";
        applyExtrudeSpanFromAnchor(t);
        if (t.op === "cut" && !doesFeatureIntersectExistingBodies(t, grpSet)) {
          t.op = "join";
          applyExtrudeSpanFromAnchor(t);
        }
      }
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
      cur.mode_3d = nextMode;
      updateModeButtons(); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelectorAll("[data-cf-str]").forEach((inp) => inp.addEventListener("input", () => {
      cur[inp.dataset.cfStr] = inp.value;
      const rowName = treeEl.querySelector(`[data-tree-sel="${cur.id}"] .cad-tree-name`);
      if (rowName && inp.dataset.cfStr === "name") rowName.textContent = inp.value || cur.type;
    }));
    inspEl.querySelectorAll("[data-set-op]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D();
      const nextOp = b.dataset.setOp;
      const grp = getGroupFeaturesFor(cur);
      const grpSet = new Set(grp.map((x) => x.id));
      let anyBlockedCut = false;
      for (const t of grp) {
        const isExtrudeLike =
          (t.type === "sketch_feature" && String(t.mode_3d || "extrude").toLowerCase() === "extrude") ||
          (["box", "cylinder", "tube", "cone"].includes(t.type) && t.anchor_z !== undefined);
        const prevWorldSign = isExtrudeLike ? getFeatureWorldExtrudeSign(t) : 1;
        t.op_mode = "manual";
        t.manual_op = nextOp;
        if (nextOp === "join") {
          t.op = "join";
          if (isExtrudeLike && (t.extent_type || "distance") === "distance") {
            ensureExtrudeAnchor(t);
            const dMode = t.ext_dir || (t.symmetric ? "sym" : "normal");
            if (dMode === "normal" || dMode === "flip") setFeatureDirForWorldSign(t, prevWorldSign);
            applyExtrudeSpanFromAnchor(t);
          }
        } else if (nextOp === "cut") {
          if (isExtrudeLike) {
            ensureExtrudeAnchor(t);
            const res = resolveExtrudeOpForDirection(t, {
              opMode: "manual",
              manualOp: "cut",
              worldSign: prevWorldSign,
              excludeIds: grpSet,
              allowFlipForCut: true,
            });
            if (res.blockedCut) {
              t.manual_op = "join";
              anyBlockedCut = true;
            }
          } else {
            if (doesFeatureIntersectExistingBodies(t, grpSet)) {
              t.op = "cut";
            } else {
              t.op = "join";
              t.manual_op = "join";
              anyBlockedCut = true;
            }
          }
        } else {
          t.op = nextOp;
          if (isExtrudeLike && (t.extent_type || "distance") === "distance") {
            ensureExtrudeAnchor(t);
            const dMode = t.ext_dir || (t.symmetric ? "sym" : "normal");
            if (dMode === "normal" || dMode === "flip") setFeatureDirForWorldSign(t, prevWorldSign);
            applyExtrudeSpanFromAnchor(t);
          }
        }
      }
      if (anyBlockedCut) {
        showToast(L("ℹ️ No traspasa ningún cuerpo: cambiado automáticamente a Extruir", "ℹ️ No body intersected: automatically set to Extrude"), 2600);
      }
      if (st.opDialog && st.opDialog.kind === "extrude" && (st.opDialog.targetId === cur.id || (st.opDialog.targetIds || []).includes(cur.id))) {
        st.opDialog.params.op = cur.op || "join";
        st.opDialog.params.op_mode = "manual";
        st.opDialog.params.manual_op = cur.manual_op || cur.op || "join";
        st.opDialog.params.dir = cur.ext_dir || st.opDialog.params.dir;
        renderOpDialog(false);
      }
      updateModeButtons(); renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
    }));
    inspEl.querySelectorAll("[data-set-spool]").forEach((b) => b.addEventListener("click", () => {
      pushUndo3D();
      for (const t of getGroupFeaturesFor(cur)) {
        t.spool = Number(b.dataset.setSpool);
        t.appearance = "spool";
      }
      renderFeatureTreeAndInspector(); rebuildLive3DPrimitives();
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
  // EXPORTACIÓN DE ALTA PRECISIÓN A MIASLICER (.3mf)
  // =========================================================================
  async function exportToMiaSlicer() {
    setBusy(true, L("📐 Construyendo pieza CAD 3D...", "📐 Building exact 3D CAD solid..."), L("Generando malla poligonal exacta en mm...", "Generating exact polygonal mm mesh..."));
    try {
      syncParametricFaceAttachments();
      const activeFeats = getActiveTimelineFeatures();
      const solidFeats = activeFeats.filter(
        (f) => f.visible !== false && !(f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "sketch_only")
      );
      // Usar la malla poligonal CSG 100% exacta salvo cuando haya texto 3D, suavizado SDF (smooth) o revolución parcial abierta
      const needsSdfFallback = solidFeats.some(
        (f) =>
          f.type === "text" ||
          (Number(f.smooth) || 0) > 0.05 ||
          (f.type === "sketch_feature" && String(f.mode_3d || "").toLowerCase() === "revolve" && (Number(f.revolve_deg) || 360) < 359)
      );
      let exactMesh = null;
      if (!needsSdfFallback && solidFeats.length > 0) {
        const evalRes = evaluateExactSolidGroups(solidFeats, true);
        if (evalRes && evalRes.solid && evalRes.solid.polygons.length > 0) {
          exactMesh = evalRes.solid.toCadMeshExport();
        }
      }
      const summary = await apiJson("/api/cad/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: st.projectName,
          features: activeFeats,
          exact_mesh: exactMesh,
          quality: "fine",
          printer_id: getPrinterId(),
          spool_colors: getSpoolColors(),
          lang: getLang(),
        }),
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

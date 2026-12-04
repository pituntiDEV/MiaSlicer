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

const PRIMITIVE_BTNS = [
  { type: "box", ico: "🧊", en: "+Box", es: "+Caja" },
  { type: "cylinder", ico: "🛢️", en: "+Cylinder", es: "+Cilindro" },
  { type: "tube", ico: "⭕", en: "+Tube", es: "+Tubo" },
  { type: "cone", ico: "🔺", en: "+Cone", es: "+Cono" },
  { type: "sphere", ico: "⚪", en: "+Sphere", es: "+Esfera" },
  { type: "wedge", ico: "📐", en: "+Wedge", es: "+Cuña" },
  { type: "screw_hole", ico: "🔩", en: "+Screw M2-M8", es: "+Barreno" },
  { type: "text", ico: "✏️", en: "+Text 3D", es: "+Texto" },
  { type: "sketch", ico: "📋", en: "+2D Sketch", es: "+Boceto 2D" },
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

export function createCadStudio({
  apiJson,
  getLang,
  getPrinterId,
  getSpoolColors,
  setBusy,
  showToast,
  onSendToMiaSlicer,
}) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);

  const st = {
    projectName: "Escuadra_M4",
    quality: "normal",
    templates: {},
    projects: [],
    features: [],
    selectedId: null,
    viewMode: "design", // "design" (60fps live primitives) | "csg" (exact boolean mesh)
    csgStats: null,
    initialized: false,
  };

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
  const pickMeshes = [];

  function disposeViewport() {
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
      if (!st.features.length && st.templates.l_bracket) {
        st.features = deepClone(st.templates.l_bracket.features);
        st.selectedId = st.features[0]?.id || null;
        st.projectName = L("Escuadra_M4", "L_Bracket_M4");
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

    for (const f of st.features) {
      if (f.visible === false) continue;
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
          emissiveIntensity: isSelected ? 0.25 : 0.0,
        });
      }

      const mesh = new THREE.Mesh(geom, mat);
      const h = featureHeight(f);
      const cx = Number(f.x) || 0;
      const cy = Number(f.y) || 0;
      const cz = (Number(f.z) || 0) + h * 0.5;
      // CAD Z-up (cx, cy, cz) -> Three.js Y-up (cx, cz, -cy)
      mesh.position.set(cx, cz, -cy);

      // Rotación CAD Euler XYZ (grados) mapeada a espacio Three.js Y-up:
      // M_cad_to_three: X->X, Y->-Z, Z->Y => rx->rx, ry->-rz, rz->ry
      const rx = THREE.MathUtils.degToRad(Number(f.rx) || 0);
      const ry = THREE.MathUtils.degToRad(Number(f.ry) || 0);
      const rz = THREE.MathUtils.degToRad(Number(f.rz) || 0);
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx);
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), ry);
      const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rz);
      mesh.quaternion.copy(qz).multiply(qy).multiply(qx);

      // Borde nítido estilo Fusion 360 (seleccionado o corte)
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

      mesh.userData.featureId = f.id;
      designGroup.add(mesh);
      pickMeshes.push(mesh);
    }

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

    // Selección por clic directo sobre el 3D (estilo Fusion / Tinkercad)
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
        st.selectedId = hits[0].object.userData.featureId;
        renderFeatureTreeAndInspector();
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
      <div class="cad-shell">
        <!-- Barra superior de Proyecto y Plantillas -->
        <div class="cad-top-bar">
          <input id="cad-proj-name" class="st-input cad-name-in" type="text" maxlength="32" value="${st.projectName}" placeholder="${L("Nombre de pieza", "Part name")}" />
          <select id="cad-tpl-select" class="cfg-select cad-sel">
            <option value="">✨ ${L("Cargar plantilla...", "Load template...")}</option>
            ${tplOpts}
          </select>
          <select id="cad-proj-select" class="cfg-select cad-sel">
            <option value="">📂 ${L("Mis diseños", "My saved CAD")} (${st.projects.length})</option>
            ${projOpts}
          </select>
          <button type="button" id="btn-cad-save-proj" class="btn-soft-action cad-mini-btn">💾 ${L("Guardar", "Save")}</button>
        </div>

        <!-- Barra de Primitivas (estilo Create de Fusion 360) -->
        <div class="cad-ribbon">
          ${PRIMITIVE_BTNS.map(
            (b) => `<button type="button" class="cad-prim-btn" data-add-prim="${b.type}">
              <span>${b.ico}</span><small>${isEs() ? b.es : b.en}</small>
            </button>`
          ).join("")}
        </div>

        <!-- Área Principal: Visor 3D + Árbol Paramétrico e Inspector -->
        <div class="cad-workspace">
          <div class="cad-viewport-col">
            <div id="cad-stage-wrap" class="cad-stage-wrap">
              <canvas id="cad-canvas"></canvas>
              <div class="cad-cam-bar">
                <button type="button" data-cad-cam="iso">Iso</button>
                <button type="button" data-cad-cam="top">${L("Arriba", "Top")}</button>
                <button type="button" data-cad-cam="front">${L("Frente", "Front")}</button>
                <button type="button" data-cad-cam="right">${L("Lado", "Right")}</button>
              </div>
              <div class="cad-mode-bar">
                <button type="button" id="btn-cad-mode-design" class="${st.viewMode === "design" ? "active" : ""}">🎨 ${L("Diseño Vivo", "Live Edit")}</button>
                <button type="button" id="btn-cad-mode-csg" class="${st.viewMode === "csg" ? "active" : ""}">⚙️ ${L("Sólido CSG", "CSG Solid")}</button>
              </div>
              <div id="cad-stats-pill" class="cad-stats-pill ${st.csgStats ? "" : "hidden"}"></div>
            </div>
            <div class="cad-legend">
              <span>🟢 ${L("Sólido (Unir)", "Solid (Join)")}</span>
              <span>🔴 ${L("Rojo = Corte (Hueco)", "Red = Cut (Hole)")}</span>
              <span>🔵 ${L("Azul = Intersección", "Blue = Intersect")}</span>
            </div>
          </div>

          <div class="cad-sidebar-col">
            <div class="cad-tree-header">
              <strong>🌳 ${L("Árbol de Operaciones (Timeline)", "Feature Timeline")}</strong>
              <span id="cad-feat-count" class="pill-value">${st.features.length}</span>
            </div>
            <div id="cad-feature-tree" class="cad-feature-tree"></div>
            <div id="cad-inspector" class="cad-inspector"></div>
          </div>
        </div>

        <!-- Barra inferior de Compilación CSG y Envío a Impresora -->
        <div class="cad-bottom-bar">
          <select id="cad-quality" class="cfg-select" style="width:auto">
            <option value="draft" ${st.quality === "draft" ? "selected" : ""}>⚡ ${L("Borrador rápido", "Fast Draft")}</option>
            <option value="normal" ${st.quality === "normal" ? "selected" : ""}>⭐ ${L("Precisión Normal", "Normal Precision")}</option>
            <option value="fine" ${st.quality === "fine" ? "selected" : ""}>💎 ${L("Alta Precisión", "Fine Precision")}</option>
          </select>
          <button type="button" id="btn-cad-preview-csg" class="btn-soft-action">
            ⚙️ ${L("Calcular Sólido Real (CSG)", "Compute Real CSG Solid")}
          </button>
          <button type="button" id="btn-cad-export" class="btn-giant-go">
            🚀 ${L("Enviar Pieza a MiaSlicer para Imprimir", "Send Part to MiaSlicer to Print")}
          </button>
        </div>
      </div>
    `;

    // Bind eventos principales
    hostEl.querySelector("#cad-proj-name").addEventListener("input", (e) => (st.projectName = e.target.value));
    hostEl.querySelector("#cad-quality").addEventListener("change", (e) => (st.quality = e.target.value));

    hostEl.querySelector("#cad-tpl-select").addEventListener("change", (e) => {
      const k = e.target.value;
      if (!k || !st.templates[k]) return;
      st.features = deepClone(st.templates[k].features);
      st.selectedId = st.features[0]?.id || null;
      st.projectName = (isEs() ? st.templates[k].name_es : st.templates[k].name_en).replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 24);
      st.viewMode = "design";
      st.csgStats = null;
      hostEl.querySelector("#cad-proj-name").value = st.projectName;
      e.target.value = "";
      renderFeatureTreeAndInspector();
      rebuildLive3DPrimitives();
      updateModeButtons();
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
        hostEl.querySelector("#cad-proj-name").value = st.projectName;
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
        updateModeButtons();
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
          sel.innerHTML = `<option value="">📂 ${L("Mis diseños", "My saved CAD")} (${st.projects.length})</option>` +
            st.projects.map((p) => `<option value="${p.id}">📂 ${p.name} (${p.feature_count})</option>`).join("");
        }
        showToast(L(`💾 Proyecto "${st.projectName}" guardado`, `💾 Saved project "${st.projectName}"`), 2600);
      } catch (err) {
        showToast("⚠️ " + err.message, 3500);
      }
    });

    hostEl.querySelectorAll("[data-add-prim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nf = makeDefaultFeature(btn.dataset.addPrim);
        st.features.push(nf);
        st.selectedId = nf.id;
        st.viewMode = "design";
        updateModeButtons();
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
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
    const treeEl = hostEl.querySelector("#cad-feature-tree");
    const inspEl = hostEl.querySelector("#cad-inspector");
    const cntEl = hostEl.querySelector("#cad-feat-count");
    if (cntEl) cntEl.textContent = String(st.features.length);

    const icoMap = Object.fromEntries(PRIMITIVE_BTNS.map((b) => [b.type, b.ico]));
    const opBadge = { join: "➕", cut: "➖", intersect: "✖️" };

    treeEl.innerHTML = st.features
      .map((f, idx) => {
        const sel = f.id === st.selectedId ? "active" : "";
        const hid = f.visible === false ? "is-hidden" : "";
        const opCls = `op-${f.op || "join"}`;
        return `
          <div class="cad-tree-row ${sel} ${hid} ${opCls}" data-tree-sel="${f.id}">
            <span class="cad-tree-num">${idx + 1}</span>
            <span class="cad-tree-op">${opBadge[f.op || "join"] || "➕"}</span>
            <span class="cad-tree-ico">${icoMap[f.type] || "🧊"}</span>
            <span class="cad-tree-name">${f.name || f.type}</span>
            <div class="cad-tree-acts">
              <button type="button" data-tree-vis="${f.id}" title="Toggle">${f.visible === false ? "🙈" : "👁️"}</button>
              <button type="button" data-tree-dup="${f.id}" title="Duplicate">📋</button>
              <button type="button" data-tree-del="${f.id}" title="Delete">🗑️</button>
            </div>
          </div>
        `;
      })
      .join("");

    treeEl.querySelectorAll("[data-tree-sel]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        st.selectedId = row.dataset.treeSel;
        renderFeatureTreeAndInspector();
        rebuildLive3DPrimitives();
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
    inspEl.querySelectorAll("[data-cf]").forEach((inp) => {
      const handler = () => {
        const k = inp.dataset.cf;
        cur[k] = inp.tagName === "SELECT" && (k === "metric" || k === "head_type") ? inp.value : Number(inp.value);
        st.viewMode = "design";
        updateModeButtons();
        rebuildLive3DPrimitives();
      };
      inp.addEventListener("input", handler);
      inp.addEventListener("change", handler);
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
          features: st.features,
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
          features: st.features,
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
    unmount: disposeViewport,
  };
}

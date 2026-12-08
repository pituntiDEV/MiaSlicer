import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import {
  tr,
  formatDuration,
  formatGrams,
  formatAge,
  formatFolderLabel,
} from "./i18n.js";
import { createStudioController } from "./studio.js";
import { createProLabController } from "./pro.js?v=37";

// =========================================================================
// Estado Global de MiaSlicer (Bilingüe EN/ES + Multicolor U1 + Monitor Vivo)
// =========================================================================
const state = {
  lang: "en",
  config: null,
  beds: {
    polaroid: { bed_mm: [120, 120, 120], safe_mm: [106, 106, 115] },
    snapmaker_u1: { bed_mm: [270, 270, 270], safe_mm: [248, 248, 260] },
  },
  printersStatus: {},
  usbDrives: [],
  recentFiles: [],
  loadedModel: null,
  pieceId: "piece_1",
  printerId: "polaroid",
  scalePct: 100,
  maxSafeScalePct: 200,
  rotZDeg: 0,
  flipStep: 0,
  copies: 1,
  singleTriCount: 0,
  prevSingleTriCount: 0,
  supports: "none",
  strength: "normal",
  previewColor: "#ff6b9d",
  lastSlice: null,
  kcShape: "pill",
  toyBoxData: null,

  // Multicolor & Estudio de Pintura 3D (Snapmaker U1)
  u1Spools: ["#E72F1D", "#8C9099", "#FFFFFF", "#E65100"],
  u1SpoolsUserEdited: false,
  slotToSpool: { 1: 1, 2: 2, 3: 3, 4: 4 },
  origTriSlots: null, // Uint8Array(T) con slots originales del .3mf
  triSlots: null, // Uint8Array(T) con carrete U1 (1..4) asignado por triángulo
  triCentroids: null, // Float32Array(T*3) en espacio Three.js
  triNormals: null, // Float32Array(T*3) en espacio Three.js
  triAdjacency: null, // Array<number[]> construido bajo demanda para cubeta
  userHasCustomPaint: false,
  paintMode: false,
  paintTool: "brush", // "move" | "brush" | "bucket"
  brushRadiusMm: 2.5,
  activeCrayon: 1, // 1..4
  isPointerPainting: false,
  lastBrushHit: null,
  lastPaintClient: null,

  // Monitor en Vivo + Biblioteca de Reimpresión
  liveTabPrinter: "polaroid",
  liveModalOpen: false,
  lastLiveThumbUrl: "",
  savedFilesByPrinter: { polaroid: [], snapmaker_u1: [] },
  pendingReprintFile: null,
};

const t = (key, vars = null) => tr(state.lang, key, vars);

// =========================================================================
// Elementos DOM
// =========================================================================
const $ = (id) => document.getElementById(id);

const els = {
  dropOverlay: $("drop-overlay"),
  statusPill: $("printer-status-pill"),
  statusText: $("printer-status-text"),
  panelLink: $("printer-panel-link"),
  langEn: $("lang-en"),
  langEs: $("lang-es"),
  btnLatest: $("btn-latest-download"),
  latestHint: $("latest-file-hint"),
  fileInput: $("file-input"),
  btnBrowse: $("btn-browse-file"),
  btnRefreshRecent: $("btn-refresh-recent"),
  piecesSection: $("pieces-section"),
  piecesList: $("pieces-list"),
  recentList: $("recent-list"),
  stageWrap: $("stage-wrap"),
  canvas: $("viewport-3d"),
  emptyStage: $("empty-stage"),
  emptyBody: $("empty-body"),
  busyOverlay: $("busy-overlay"),
  busyTitle: $("busy-title"),
  busySub: $("busy-sub"),
  modelBadge: $("model-badge"),
  mwThumb: $("makerworld-thumb"),
  modelName: $("model-name"),
  modelDimsCm: $("model-dims-cm"),
  clampBanner: $("clamp-banner"),
  mcBanner: $("mc-banner"),
  mcBannerText: $("mc-banner-text"),
  btnSwitchU1Mc: $("btn-switch-u1-mc"),
  paintToolbar: $("paint-toolbar"),
  brushSizes: $("brush-sizes"),
  brushPreviewDot: $("brush-preview-dot"),
  brushSizeSlider: $("brush-size-slider"),
  brushSizeVal: $("brush-size-val"),
  btnBrushDec: $("btn-brush-dec"),
  btnBrushInc: $("btn-brush-inc"),
  paintCrayons: $("paint-crayons"),
  paintHint: $("paint-hint"),
  btnPaintToggle: $("btn-paint-toggle"),
  btnPaintReset: $("btn-paint-reset"),
  btnPaintDone: $("btn-paint-done"),
  stageTools: $("stage-tools"),
  colorSwatches: $("color-swatches"),
  btnRotZ: $("btn-rot-z"),
  btnFlip: $("btn-flip"),
  btnResetCam: $("btn-reset-cam"),
  u1ColorsBlock: $("u1-colors-block"),
  u1SpoolsRow: $("u1-spools-row"),
  u1MapSection: $("u1-map-section"),
  u1MapList: $("u1-map-list"),
  u1ColorHint: $("u1-color-hint"),
  scaleReadout: $("scale-readout"),
  scaleSlider: $("scale-slider"),
  copiesReadout: $("copies-readout"),
  btnSlice: $("btn-slice"),
  resultCard: $("result-card"),
  resultFilename: $("result-filename"),
  resTime: $("res-time"),
  resEta: $("res-eta"),
  resGrams: $("res-grams"),
  resLayers: $("res-layers"),
  resSpoolBreakdown: $("res-spool-breakdown"),
  longPrintBanner: $("long-print-banner"),
  btnSendWifi: $("btn-send-wifi"),
  usbButtons: $("usb-buttons"),
  btnOpenFolder: $("btn-open-folder"),
  sendFeedback: $("send-feedback"),
  safetyModal: $("safety-modal"),
  safetyDesc: $("safety-desc"),
  safetyLongBanner: $("safety-long-banner"),
  btnConfirmStart: $("btn-confirm-start"),
  btnConfirmQueue: $("btn-confirm-queue"),
  btnConfirmCancel: $("btn-confirm-cancel"),
  parentModal: $("parent-modal"),
  btnParentSettings: $("btn-parent-settings"),
  btnCloseParent: $("btn-close-parent"),
  cfgPolaroidUrl: $("cfg-polaroid-url"),
  cfgPolaroidKey: $("cfg-polaroid-key"),
  cfgU1Url: $("cfg-u1-url"),
  cfgU1Key: $("cfg-u1-key"),
  cfgFolders: $("cfg-folders"),
  cfgWarnHours: $("cfg-warn-hours"),
  cfgMaterial: $("cfg-material"),
  cfgCustomTemps: $("cfg-custom-temps"),
  cfgU1Bed: $("cfg-u1-bed"),
  cfgU1Nozzle: $("cfg-u1-nozzle"),
  cfgPolBed: $("cfg-pol-bed"),
  cfgPolNozzle: $("cfg-pol-nozzle"),
  cfgAllowLan: $("cfg-allow-lan"),
  btnDiscoverWifi: $("btn-discover-wifi"),
  btnOpenOrca: $("btn-open-orca"),
  btnSaveConfig: $("btn-save-config"),
  btnToyBox: $("btn-toy-box"),
  toyboxCountBadge: $("toybox-count-badge"),
  btnTabletQr: $("btn-tablet-qr"),
  btnProLab: $("btn-pro-lab"),
  btnSoundToggle: $("btn-sound-toggle"),
  qrModal: $("qr-modal"),
  btnCloseQr: $("btn-close-qr"),
  qrSvgBox: $("qr-svg-box"),
  qrUrlText: $("qr-url-text"),
  btnCopyQrUrl: $("btn-copy-qr-url"),
  confettiCanvas: $("confetti-canvas"),
  btnOpenKeychain: $("btn-open-keychain"),
  toyboxModal: $("toybox-modal"),
  btnCloseToybox: $("btn-close-toybox"),
  toyboxBadgesGrid: $("toybox-badges-grid"),
  toyboxItemsGrid: $("toybox-items-grid"),
  btnLiveMonitor: $("btn-live-monitor"),
  liveBtnBadge: $("live-btn-badge"),
  liveModal: $("live-modal"),
  btnCloseLive: $("btn-close-live"),
  liveTabPolaroid: $("live-tab-polaroid"),
  liveTabSnapmaker: $("live-tab-snapmaker"),
  liveTabBadgePolaroid: $("live-tab-badge-polaroid"),
  liveTabBadgeSnapmaker: $("live-tab-badge-snapmaker"),
  liveActiveView: $("live-active-view"),
  liveIdleView: $("live-idle-view"),
  liveThumbImg: $("live-thumb-img"),
  liveThumbFallback: $("live-thumb-fallback"),
  livePhase: $("live-phase"),
  liveFileName: $("live-file-name"),
  liveProgressFill: $("live-progress-fill"),
  livePercentBig: $("live-percent-big"),
  liveTimeLeft: $("live-time-left"),
  liveEta: $("live-eta"),
  liveLayers: $("live-layers"),
  liveNozzle: $("live-nozzle"),
  liveBed: $("live-bed"),
  btnJobPause: $("btn-job-pause"),
  btnJobResume: $("btn-job-resume"),
  btnJobStop: $("btn-job-stop"),
  stopConfirmBox: $("stop-confirm-box"),
  btnStopConfirmYes: $("btn-stop-confirm-yes"),
  btnStopConfirmNo: $("btn-stop-confirm-no"),
  liveIdleEmoji: $("live-idle-emoji"),
  liveIdleTitle: $("live-idle-title"),
  liveIdleSub: $("live-idle-sub"),
  liveIdleTemps: $("live-idle-temps"),
  liveIdleNozzle: $("live-idle-nozzle"),
  liveIdleBed: $("live-idle-bed"),
  liveSavedList: $("live-saved-list"),
  reprintConfirmBox: $("reprint-confirm-box"),
  reprintConfirmText: $("reprint-confirm-text"),
  btnReprintYes: $("btn-reprint-yes"),
  btnReprintNo: $("btn-reprint-no"),
  liveWebLink: $("live-web-link"),
  btnLiveRefresh: $("btn-live-refresh"),
  toast: $("toast"),
};

// =========================================================================
// Toast y Overlay de Espera
// =========================================================================
let toastTimer = null;
function showToast(msg, duration = 3200) {
  els.toast.textContent = msg;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), duration);
}

function setBusy(visible, title = "", sub = "") {
  if (title) els.busyTitle.textContent = title;
  if (sub) els.busySub.textContent = sub;
  els.busyOverlay.classList.toggle("hidden", !visible);
}

// =========================================================================
// Utilidades de Color RGB / Emparejamiento Automático MakerWorld -> U1
// =========================================================================
function hexToRgb01(hex) {
  const s = (hex || "#FF6B9D").replace("#", "").trim();
  const full = s.length === 6 ? s : "FF6B9D";
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [isNaN(r) ? 1 : r, isNaN(g) ? 0.4 : g, isNaN(b) ? 0.6 : b];
}

function rgbDistSq(hexA, hexB) {
  const a = hexToRgb01(hexA);
  const b = hexToRgb01(hexB);
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
}

function autoMatchMakerWorldSlots(usedSlots, paletteHex) {
  const mapping = {};
  const taken = new Set();
  for (const slot of usedSlots) {
    const origHex = paletteHex[slot - 1] || state.u1Spools[(slot - 1) % 4];
    let bestSpool = ((slot - 1) % 4) + 1;
    let bestScore = Infinity;
    for (let sp = 1; sp <= 4; sp++) {
      let score = rgbDistSq(origHex, state.u1Spools[sp - 1]);
      // Penalización leve si ya se usó ese carrete para preservar distinción entre 4 colores
      if (taken.has(sp) && usedSlots.length <= 4) score += 0.08;
      if (score < bestScore) {
        bestScore = score;
        bestSpool = sp;
      }
    }
    mapping[slot] = bestSpool;
    taken.add(bestSpool);
  }
  state.slotToSpool = mapping;
}

function encodeTriSlotsRLE() {
  if (!state.triSlots || !state.triSlots.length) return null;
  const arr = state.triSlots;
  const rle = [];
  let cur = arr[0] || 1;
  let count = 1;
  for (let i = 1; i < arr.length; i++) {
    const v = arr[i] || 1;
    if (v === cur) {
      count++;
    } else {
      rle.push([cur, count]);
      cur = v;
      count = 1;
    }
  }
  rle.push([cur, count]);
  return rle;
}

// =========================================================================
// Cambio de Idioma en Vivo (EN por defecto / ES)
// =========================================================================
async function setLanguage(lang, persist = true) {
  const next = lang === "es" ? "es" : "en";
  state.lang = next;
  document.documentElement.lang = next;
  document.title = t("pageTitle");

  els.langEn.classList.toggle("active", next === "en");
  els.langEs.classList.toggle("active", next === "es");

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = t(key);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.placeholder = t(key);
  });

  if (els.emptyBody) {
    els.emptyBody.innerHTML = t("emptyBodyHtml");
  }

  updateBedFrontLabel();
  updateCopiesReadout();
  renderRecentList();
  renderMulticolorUI();
  updatePaintHint();

  if (state.loadedModel) {
    const [cx, cy, cz] = state.loadedModel.transform.size_cm;
    els.modelDimsCm.textContent = `📏 ${cx} × ${cy} cm · ${t("heightWord")}: ${cz} cm`;
    renderPiecesSelector(state.loadedModel.pieces || []);
  }

  if (state.lastSlice) {
    renderResultCard(state.lastSlice);
  }

  updateStatusPill();
  updateSoundButton();
  renderLiveMonitor();
  renderSavedFilesList();
  if (studioCtrl) {
    studioCtrl.refreshLanguage();
  }
  if (proCtrl) {
    proCtrl.refreshLanguage();
  }
  if (!els.toyboxModal.classList.contains("hidden")) {
    refreshToyBox(true);
  }

  if (persist) {
    try {
      localStorage.setItem("miaslicer_lang", next);
    } catch {}
    try {
      await apiJson("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: next }),
      });
      if (state.config) state.config.language = next;
    } catch {}
    refreshPrintersStatus();
  }
}

// =========================================================================
// Motor 3D Offline con Three.js + OrbitControls + Raycaster Pintura 3D
// =========================================================================
let scene, camera, renderer, controls;
let bedGroup = null;
let bedLabelMesh = null;
let modelMesh = null;
let modelMaterial = null;
let brushCursorGroup = null;
let brushRingScaler = null;
let brushFillMesh = null;
const BRUSH_Z_AXIS = new THREE.Vector3(0, 0, 1);
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4f8ff);

  const w = els.stageWrap.clientWidth || 640;
  const h = els.stageWrap.clientHeight || 540;

  camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 2500);
  camera.position.set(140, 125, 165);

  renderer = new THREE.WebGLRenderer({
    canvas: els.canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 12;
  controls.maxDistance = 900;

  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8e2f5, 0.95);
  scene.add(hemi);

  const dir1 = new THREE.DirectionalLight(0xffffff, 1.05);
  dir1.position.set(160, 260, 180);
  dir1.castShadow = true;
  dir1.shadow.mapSize.set(1024, 1024);
  dir1.shadow.camera.near = 20;
  dir1.shadow.camera.far = 900;
  dir1.shadow.camera.left = -220;
  dir1.shadow.camera.right = 220;
  dir1.shadow.camera.top = 220;
  dir1.shadow.camera.bottom = -220;
  scene.add(dir1);

  const dir2 = new THREE.DirectionalLight(0xffeef6, 0.45);
  dir2.position.set(-140, 120, -140);
  scene.add(dir2);

  // Material con vertexColors para mostrar modelos multicolor de MakerWorld y pintura 3D de Mia
  modelMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.05,
  });

  // Cursor 3D visible del pincel (disco translúcido + doble aro alto contraste + punto central)
  brushCursorGroup = new THREE.Group();
  brushCursorGroup.visible = false;
  brushRingScaler = new THREE.Group();

  brushFillMesh = new THREE.Mesh(
    new THREE.CircleGeometry(1, 44),
    new THREE.MeshBasicMaterial({
      color: 0xe72f1d,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  brushFillMesh.renderOrder = 997;
  brushRingScaler.add(brushFillMesh);

  const brushInnerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 0.94, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  brushInnerRing.renderOrder = 998;
  brushRingScaler.add(brushInnerRing);

  const brushOuterRing = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1.06, 48),
    new THREE.MeshBasicMaterial({
      color: 0x262344,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  brushOuterRing.renderOrder = 999;
  brushRingScaler.add(brushOuterRing);

  brushCursorGroup.add(brushRingScaler);

  const brushCenterDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.14, 20),
    new THREE.MeshBasicMaterial({
      color: 0x262344,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  brushCenterDot.renderOrder = 1000;
  brushCursorGroup.add(brushCenterDot);
  scene.add(brushCursorGroup);

  buildBedVisual(state.printerId);

  const resizeObs = new ResizeObserver(() => {
    const nw = els.stageWrap.clientWidth;
    const nh = els.stageWrap.clientHeight;
    if (nw > 0 && nh > 0) {
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
    }
  });
  resizeObs.observe(els.stageWrap);

  // Eventos de ratón para Pincel 3D y Cubeta Mágica sobre el canvas
  els.canvas.addEventListener("pointerdown", onCanvasPointerDown);
  els.canvas.addEventListener("pointermove", onCanvasPointerMove);
  els.canvas.addEventListener("pointerleave", () => {
    if (brushCursorGroup) brushCursorGroup.visible = false;
    state.lastPaintClient = null;
  });
  window.addEventListener("pointerup", () => {
    state.isPointerPainting = false;
    state.lastPaintClient = null;
  });

  function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();
}

function makeFrontLabelTexture(text, accentColor) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = accentColor;
  ctx.font = "bold 40px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function updateBedFrontLabel() {
  if (!bedLabelMesh) return;
  const isPolaroid = state.printerId === "polaroid";
  const accentCss = isPolaroid ? "#d98200" : "#158a7e";
  const lblText = isPolaroid ? t("bedFrontPolaroid") : t("bedFrontSnapmaker");
  if (bedLabelMesh.material.map) bedLabelMesh.material.map.dispose();
  bedLabelMesh.material.map = makeFrontLabelTexture(lblText, accentCss);
  bedLabelMesh.material.needsUpdate = true;
}

function buildBedVisual(printerId) {
  if (bedGroup) scene.remove(bedGroup);
  bedGroup = new THREE.Group();

  const info = state.beds[printerId] || state.beds.polaroid;
  const [bw, bd, bh] = info.bed_mm;
  const isPolaroid = printerId === "polaroid";
  const accentHex = isPolaroid ? 0xffb703 : 0x2ec4b6;
  const accentCss = isPolaroid ? "#d98200" : "#158a7e";

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bw, 3.2, bd),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02 })
  );
  plate.position.set(0, -1.65, 0);
  plate.receiveShadow = true;
  bedGroup.add(plate);

  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(bw + 5, 2.8, bd + 5),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45 })
  );
  rim.position.set(0, -2.0, 0);
  bedGroup.add(rim);

  const grid = new THREE.GridHelper(bw, Math.round(bw / 10), accentHex, 0xdce4f2);
  grid.position.set(0, 0.05, 0);
  bedGroup.add(grid);

  const cage = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(bw, bh, bd)),
    new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.25 })
  );
  cage.position.set(0, bh * 0.5, 0);
  bedGroup.add(cage);

  const lblText = isPolaroid ? t("bedFrontPolaroid") : t("bedFrontSnapmaker");
  bedLabelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(bw * 0.85, bw * 0.16),
    new THREE.MeshBasicMaterial({
      map: makeFrontLabelTexture(lblText, accentCss),
      transparent: true,
      depthWrite: false,
    })
  );
  bedLabelMesh.rotation.x = -Math.PI / 2;
  bedLabelMesh.position.set(0, 0.12, bd * 0.5 + bw * 0.11);
  bedGroup.add(bedLabelMesh);

  scene.add(bedGroup);
  frameCamera();
}

function frameCamera() {
  const info = state.beds[state.printerId] || state.beds.polaroid;
  const [bw] = info.bed_mm;
  let targetY = bw * 0.18;
  let dist = bw * 1.45;

  if (modelMesh) {
    const box = new THREE.Box3().setFromObject(modelMesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    targetY = Math.max(center.y, size.y * 0.45);
    dist = Math.max(bw * 1.15, Math.max(size.x, size.y, size.z) * 2.15);
  }

  controls.target.set(0, targetY, 0);
  camera.position.set(dist * 0.72, dist * 0.62 + targetY * 0.4, dist * 0.86);
  controls.update();
}

function parseBinaryStlToGeometry(arrayBuffer, preserveCustomPaint = false) {
  const view = new DataView(arrayBuffer);
  const triCount = view.getUint32(80, true);
  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const colors = new Float32Array(triCount * 9);
  const origSlots = new Uint8Array(triCount);
  const centroids = new Float32Array(triCount * 3);
  const triNorms = new Float32Array(triCount * 3);

  let offset = 84;
  let ptr = 0;
  let cptr = 0;
  for (let i = 0; i < triCount; i++) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    offset += 12;

    const tnx = nx;
    const tny = nz;
    const tnz = -ny;
    triNorms[cptr] = tnx;
    triNorms[cptr + 1] = tny;
    triNorms[cptr + 2] = tnz;

    let sx = 0, sy = 0, sz = 0;
    for (let v = 0; v < 3; v++) {
      const vx = view.getFloat32(offset, true);
      const vy = view.getFloat32(offset + 4, true);
      const vz = view.getFloat32(offset + 8, true);
      offset += 12;

      const tx = vx;
      const ty = vz;
      const tz = -vy;

      positions[ptr] = tx;
      positions[ptr + 1] = ty;
      positions[ptr + 2] = tz;

      normals[ptr] = tnx;
      normals[ptr + 1] = tny;
      normals[ptr + 2] = tnz;

      sx += tx;
      sy += ty;
      sz += tz;
      ptr += 3;
    }

    centroids[cptr] = sx / 3;
    centroids[cptr + 1] = sy / 3;
    centroids[cptr + 2] = sz / 3;
    cptr += 3;

    const slot = view.getUint16(offset, true) || 1;
    origSlots[i] = Math.max(1, Math.min(16, slot));
    offset += 2;
  }

  state.origTriSlots = origSlots;
  state.triCentroids = centroids;
  state.triNormals = triNorms;
  state.triAdjacency = null;

  const newSingle = state.singleTriCount || triCount;
  if (preserveCustomPaint && state.userHasCustomPaint && state.triSlots) {
    if (state.triSlots.length === triCount) {
      // Mismo conteo exacto: conservar pintura intacta
    } else if (
      state.prevSingleTriCount > 0 &&
      state.prevSingleTriCount === newSingle &&
      triCount === newSingle * state.copies &&
      state.triSlots.length >= newSingle
    ) {
      const tiled = new Uint8Array(triCount);
      const baseSlice = state.triSlots.subarray(0, newSingle);
      for (let c = 0; c < state.copies; c++) {
        tiled.set(baseSlice, c * newSingle);
      }
      state.triSlots = tiled;
    } else {
      state.triSlots = new Uint8Array(triCount);
      state.userHasCustomPaint = false;
      applySlotMapToTriSlots(false);
    }
  } else {
    state.triSlots = new Uint8Array(triCount);
    state.userHasCustomPaint = false;
    applySlotMapToTriSlots(false);
  }
  state.prevSingleTriCount = newSingle;

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.computeBoundingBox();
  return geom;
}

function applySlotMapToTriSlots(shouldRecolor = true) {
  if (!state.origTriSlots || !state.triSlots) return;
  const orig = state.origTriSlots;
  const dst = state.triSlots;
  const map = state.slotToSpool || {};
  for (let i = 0; i < orig.length; i++) {
    dst[i] = map[orig[i]] || ((orig[i] - 1) % 4) + 1;
  }
  if (shouldRecolor) recolorGeometryFromSlots();
}

function recolorGeometryFromSlots() {
  if (!modelMesh || !state.triSlots) return;
  const colAttr = modelMesh.geometry.getAttribute("color");
  if (!colAttr) return;
  const arr = colAttr.array;
  const triCount = state.triSlots.length;

  const isU1 = state.printerId === "snapmaker_u1";
  const isMcModel = Boolean(state.loadedModel && state.loadedModel.is_multicolor);
  const palette = (state.loadedModel && state.loadedModel.palette_hex) || [];

  // Precalcular tabla RGB para los colores posibles
  const lut = [];
  if (isU1) {
    for (let sp = 0; sp < 4; sp++) lut[sp + 1] = hexToRgb01(state.u1Spools[sp]);
  } else if (isMcModel && !state.userHasCustomPaint) {
    for (let sl = 1; sl <= 16; sl++) {
      lut[sl] = hexToRgb01(palette[sl - 1] || state.u1Spools[(sl - 1) % 4]);
    }
  } else {
    lut[1] = hexToRgb01(state.previewColor);
  }

  const slots = isU1 ? state.triSlots : state.origTriSlots;
  let ptr = 0;
  for (let i = 0; i < triCount; i++) {
    const rgb = isU1
      ? lut[slots[i]] || lut[1]
      : isMcModel && !state.userHasCustomPaint
      ? lut[slots[i]] || lut[1]
      : lut[1];
    const r = rgb[0], g = rgb[1], b = rgb[2];
    arr[ptr] = r; arr[ptr + 1] = g; arr[ptr + 2] = b;
    arr[ptr + 3] = r; arr[ptr + 4] = g; arr[ptr + 5] = b;
    arr[ptr + 6] = r; arr[ptr + 7] = g; arr[ptr + 8] = b;
    ptr += 9;
  }
  colAttr.needsUpdate = true;
}

// =========================================================================
// Herramientas de Pintura 3D (Pincel Mágico + Cubeta Inteligente)
// =========================================================================
function scrollToMobilePanel(panelId) {
  if (window.innerWidth > 768) return;
  const target = document.getElementById(panelId);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function setPaintMode(enabled) {
  if (enabled && !state.loadedModel) return;
  if (enabled && state.printerId !== "snapmaker_u1") {
    state.printerId = "snapmaker_u1";
    syncPrinterButtons();
    buildBedVisual("snapmaker_u1");
    showToast(t("toastSwitchedU1Paint"), 3800);
    state.scalePct = 100;
    setActiveSizePill("normal");
    applyTransformUpdate(true);
  }
  state.paintMode = enabled;
  els.paintToolbar.classList.toggle("hidden", !enabled);
  els.stageTools.classList.toggle("hidden", enabled || !state.loadedModel);
  if (!enabled && brushCursorGroup) {
    brushCursorGroup.visible = false;
    state.lastBrushHit = null;
  }
  syncOrbitForPaint();
  renderPaintCrayons();
  syncBrushSizeUI(false);
  updatePaintHint();
  recolorGeometryFromSlots();
  if (enabled) scrollToMobilePanel("panel-stage");
}

function syncOrbitForPaint() {
  if (!controls) return;
  if (state.paintMode && (state.paintTool === "brush" || state.paintTool === "bucket")) {
    controls.mouseButtons.LEFT = null;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    if (controls.touches) {
      controls.touches.ONE = null;
      controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    }
    els.canvas.style.cursor = "crosshair";
  } else {
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
    controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    if (controls.touches) {
      controls.touches.ONE = THREE.TOUCH.ROTATE;
      controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    }
    els.canvas.style.cursor = "grab";
  }
  if (brushCursorGroup && (!state.paintMode || state.paintTool !== "brush")) {
    brushCursorGroup.visible = false;
  }
}

function updatePaintHint() {
  if (!els.paintHint) return;
  els.brushSizes.classList.toggle("hidden", state.paintTool !== "brush");
  if (state.paintTool === "bucket") {
    els.paintHint.textContent = t("paintHintBucket");
  } else {
    els.paintHint.textContent = t("paintHintBrush");
  }
}

function updateBrushCursorFromHit(hit) {
  if (!brushCursorGroup || !brushRingScaler || !hit) return;
  const r = Math.max(0.25, Number(state.brushRadiusMm) || 2.5);
  const n = new THREE.Vector3(0, 1, 0);
  if (hit.faceIndex != null && state.triNormals) {
    const ni = hit.faceIndex * 3;
    n.set(state.triNormals[ni], state.triNormals[ni + 1], state.triNormals[ni + 2]);
  } else if (hit.face && hit.face.normal) {
    n.copy(hit.face.normal);
  }
  if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
  n.normalize();

  brushCursorGroup.position.copy(hit.point).addScaledVector(n, 0.06);
  brushCursorGroup.quaternion.setFromUnitVectors(BRUSH_Z_AXIS, n);
  brushRingScaler.scale.set(r, r, 1);
  if (brushFillMesh) {
    brushFillMesh.material.color.set(state.u1Spools[state.activeCrayon - 1] || "#E72F1D");
  }
  brushCursorGroup.visible = true;
}

function syncBrushSizeUI(showOnModelIfIdle = false) {
  const r = Math.max(0.4, Math.min(16.0, Math.round((Number(state.brushRadiusMm) || 2.5) * 10) / 10));
  state.brushRadiusMm = r;
  const activeHex = state.u1Spools[state.activeCrayon - 1] || "#E72F1D";

  if (els.brushSizeSlider) els.brushSizeSlider.value = String(r);
  if (els.brushSizeVal) els.brushSizeVal.textContent = `${r.toFixed(1)} mm`;
  if (els.brushPreviewDot) {
    const px = Math.round(4 + ((r - 0.4) / (16.0 - 0.4)) * 18);
    els.brushPreviewDot.style.width = `${px}px`;
    els.brushPreviewDot.style.height = `${px}px`;
    els.brushPreviewDot.style.background = activeHex;
  }
  if (brushRingScaler) {
    brushRingScaler.scale.set(r, r, 1);
  }
  if (brushFillMesh) {
    brushFillMesh.material.color.set(activeHex);
  }

  if (showOnModelIfIdle && state.paintMode && state.paintTool === "brush" && modelMesh) {
    if (state.lastBrushHit) {
      updateBrushCursorFromHit(state.lastBrushHit);
    } else {
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hits = raycaster.intersectObject(modelMesh, false);
      if (hits.length) {
        state.lastBrushHit = hits[0];
        updateBrushCursorFromHit(hits[0]);
      }
    }
  }
}

function raycastAtClient(clientX, clientY) {
  if (!modelMesh) return null;
  const rect = els.canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObject(modelMesh, false);
  return hits.length ? hits[0] : null;
}

function raycastModel(evt) {
  return raycastAtClient(evt.clientX, evt.clientY);
}

function onCanvasPointerDown(evt) {
  if (!state.paintMode || !modelMesh) return;
  if (evt.isPrimary === false) {
    state.isPointerPainting = false;
    state.lastPaintClient = null;
    return;
  }
  if (evt.button !== 0 || state.paintTool === "move") return;
  const hit = raycastModel(evt);
  if (!hit) return;

  if (state.paintTool === "brush") {
    state.isPointerPainting = true;
    state.lastBrushHit = hit;
    state.lastPaintClient = { x: evt.clientX, y: evt.clientY };
    updateBrushCursorFromHit(hit);
    paintBrushAt(hit);
  } else if (state.paintTool === "bucket") {
    paintBucketAt(hit.faceIndex);
  }
}

function onCanvasPointerMove(evt) {
  if (!state.paintMode || state.paintTool !== "brush" || !modelMesh) return;
  if (evt.isPrimary === false) return;

  if (state.isPointerPainting && state.lastPaintClient) {
    const dx = evt.clientX - state.lastPaintClient.x;
    const dy = evt.clientY - state.lastPaintClient.y;
    const distPx = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(10, Math.ceil(distPx / 4)));
    let latestHit = null;
    for (let s = 1; s <= steps; s++) {
      const tStep = s / steps;
      const cx = state.lastPaintClient.x + dx * tStep;
      const cy = state.lastPaintClient.y + dy * tStep;
      const h = raycastAtClient(cx, cy);
      if (h) {
        paintBrushAt(h);
        latestHit = h;
      }
    }
    state.lastPaintClient = { x: evt.clientX, y: evt.clientY };
    if (latestHit) {
      state.lastBrushHit = latestHit;
      updateBrushCursorFromHit(latestHit);
    } else if (brushCursorGroup) {
      brushCursorGroup.visible = false;
    }
    return;
  }

  // Vista previa en vivo del pincel 3D al pasar el cursor sobre el juguete
  const hit = raycastModel(evt);
  if (hit) {
    state.lastBrushHit = hit;
    updateBrushCursorFromHit(hit);
  } else if (brushCursorGroup) {
    brushCursorGroup.visible = false;
  }
}

function paintBrushAt(hit) {
  if (!modelMesh || !state.triCentroids || !state.triSlots || !hit) return;
  const point = hit.point;
  const px = point.x, py = point.y, pz = point.z;
  const r2 = state.brushRadiusMm * state.brushRadiusMm;
  const cent = state.triCentroids;
  const norms = state.triNormals;
  const slots = state.triSlots;
  const crayon = state.activeCrayon;
  const rgb = hexToRgb01(state.u1Spools[crayon - 1]);
  const colAttr = modelMesh.geometry.getAttribute("color");
  const arr = colAttr.array;

  let hnx = 0, hny = 1, hnz = 0;
  let hasNormal = false;
  if (hit.faceIndex != null && norms && hit.faceIndex * 3 + 2 < norms.length) {
    const ni = hit.faceIndex * 3;
    hnx = norms[ni]; hny = norms[ni + 1]; hnz = norms[ni + 2];
    hasNormal = true;
  } else if (hit.face && hit.face.normal) {
    hnx = hit.face.normal.x; hny = hit.face.normal.y; hnz = hit.face.normal.z;
    hasNormal = true;
  }

  let changed = false;

  // Siempre pintar el triángulo exacto bajo la punta del pincel (crucial para partes muy pequeñas)
  if (hit.faceIndex != null && hit.faceIndex >= 0 && hit.faceIndex < slots.length) {
    const fi = hit.faceIndex;
    if (slots[fi] !== crayon) {
      slots[fi] = crayon;
      const p = fi * 9;
      arr[p] = rgb[0]; arr[p + 1] = rgb[1]; arr[p + 2] = rgb[2];
      arr[p + 3] = rgb[0]; arr[p + 4] = rgb[1]; arr[p + 5] = rgb[2];
      arr[p + 6] = rgb[0]; arr[p + 7] = rgb[1]; arr[p + 8] = rgb[2];
      changed = true;
    }
  }

  // Pintar triángulos cercanos orientados hacia la misma cara (evita traspasar piezas delgadas al reverso)
  const n = slots.length;
  for (let i = 0; i < n; i++) {
    const ci = i * 3;
    const dx = cent[ci] - px;
    const dy = cent[ci + 1] - py;
    const dz = cent[ci + 2] - pz;
    if (dx * dx + dy * dy + dz * dz <= r2) {
      if (hasNormal && norms) {
        const dot = norms[ci] * hnx + norms[ci + 1] * hny + norms[ci + 2] * hnz;
        if (dot < 0.05) continue;
      }
      if (slots[i] !== crayon) {
        slots[i] = crayon;
        const p = i * 9;
        arr[p] = rgb[0]; arr[p + 1] = rgb[1]; arr[p + 2] = rgb[2];
        arr[p + 3] = rgb[0]; arr[p + 4] = rgb[1]; arr[p + 5] = rgb[2];
        arr[p + 6] = rgb[0]; arr[p + 7] = rgb[1]; arr[p + 8] = rgb[2];
        changed = true;
      }
    }
  }
  if (changed) {
    state.userHasCustomPaint = true;
    colAttr.needsUpdate = true;
    els.resultCard.classList.add("hidden");
  }
}

function buildTriangleAdjacency() {
  if (state.triAdjacency || !modelMesh) return;
  const pos = modelMesh.geometry.getAttribute("position").array;
  const n = state.triSlots.length;
  const vertToTris = new Map();

  for (let i = 0; i < n; i++) {
    const base = i * 9;
    for (let v = 0; v < 3; v++) {
      const p = base + v * 3;
      const key = `${Math.round(pos[p] * 50)},${Math.round(pos[p + 1] * 50)},${Math.round(pos[p + 2] * 50)}`;
      let list = vertToTris.get(key);
      if (!list) {
        list = [];
        vertToTris.set(key, list);
      }
      list.push(i);
    }
  }

  const adj = new Array(n);
  for (let i = 0; i < n; i++) adj[i] = [];
  for (const list of vertToTris.values()) {
    if (list.length > 24) continue; // Evitar vértices estrella degenerados
    for (let a = 0; a < list.length; a++) {
      const ta = list[a];
      for (let b = a + 1; b < list.length; b++) {
        const tb = list[b];
        adj[ta].push(tb);
        adj[tb].push(ta);
      }
    }
  }
  state.triAdjacency = adj;
}

function paintBucketAt(startFace) {
  if (!modelMesh || !state.triSlots || startFace == null) return;
  const slots = state.triSlots;
  const targetSlot = slots[startFace];
  const newCrayon = state.activeCrayon;
  if (targetSlot === newCrayon) return;

  buildTriangleAdjacency();
  const adj = state.triAdjacency;
  const norms = state.triNormals;
  const n = slots.length;

  function runFill(minDot) {
    const visited = new Uint8Array(n);
    const filled = [];
    const queue = [startFace];
    visited[startFace] = 1;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      filled.push(cur);
      const cn = cur * 3;
      const nx = norms[cn], ny = norms[cn + 1], nz = norms[cn + 2];
      const neigh = adj[cur];
      for (let k = 0; k < neigh.length; k++) {
        const nb = neigh[k];
        if (visited[nb] || slots[nb] !== targetSlot) continue;
        if (minDot > -1) {
          const nn = nb * 3;
          const dot = nx * norms[nn] + ny * norms[nn + 1] + nz * norms[nn + 2];
          if (dot < minDot) continue;
        }
        visited[nb] = 1;
        queue.push(nb);
      }
    }
    return filled;
  }

  // Primero rellenar región suave (ángulo < ~44°); si es muy diminuta, rellenar toda la pieza conectada
  let filled = runFill(0.72);
  if (filled.length < 14) {
    filled = runFill(-2);
  }

  const rgb = hexToRgb01(state.u1Spools[newCrayon - 1]);
  const colAttr = modelMesh.geometry.getAttribute("color");
  const arr = colAttr.array;
  for (let i = 0; i < filled.length; i++) {
    const ti = filled[i];
    slots[ti] = newCrayon;
    const p = ti * 9;
    arr[p] = rgb[0]; arr[p + 1] = rgb[1]; arr[p + 2] = rgb[2];
    arr[p + 3] = rgb[0]; arr[p + 4] = rgb[1]; arr[p + 5] = rgb[2];
    arr[p + 6] = rgb[0]; arr[p + 7] = rgb[1]; arr[p + 8] = rgb[2];
  }
  state.userHasCustomPaint = true;
  colAttr.needsUpdate = true;
  els.resultCard.classList.add("hidden");
}

function fillWholeToyWithSpool(spoolIdx) {
  if (!state.triSlots) return;
  state.triSlots.fill(spoolIdx);
  state.userHasCustomPaint = true;
  recolorGeometryFromSlots();
  els.resultCard.classList.add("hidden");
}

async function loadPreviewStl(previewUrl, preserveCustomPaint = false) {
  const resp = await fetch(previewUrl, { cache: "no-store" });
  if (!resp.ok) throw new Error("Could not load 3D preview.");
  const buf = await resp.arrayBuffer();
  const geom = parseBinaryStlToGeometry(buf, preserveCustomPaint);

  if (modelMesh) {
    scene.remove(modelMesh);
    modelMesh.geometry.dispose();
  }

  modelMesh = new THREE.Mesh(geom, modelMaterial);
  modelMesh.castShadow = true;
  modelMesh.receiveShadow = true;
  scene.add(modelMesh);
  state.lastBrushHit = null;
  if (brushCursorGroup) brushCursorGroup.visible = false;

  recolorGeometryFromSlots();

  els.emptyStage.classList.add("hidden");
  els.stageTools.classList.toggle("hidden", state.paintMode);
  els.modelBadge.classList.remove("hidden");
  els.btnSlice.disabled = false;
  frameCamera();
}

function captureThumbnailDataUrl() {
  const wasBrushVisible = brushCursorGroup ? brushCursorGroup.visible : false;
  try {
    if (brushCursorGroup) brushCursorGroup.visible = false;
    renderer.render(scene, camera);
    const src = renderer.domElement;
    const size = 300;
    const tmp = document.createElement("canvas");
    tmp.width = size;
    tmp.height = size;
    const ctx = tmp.getContext("2d");
    const minSide = Math.min(src.width, src.height);
    const sx = (src.width - minSide) / 2;
    const sy = (src.height - minSide) / 2;
    ctx.drawImage(src, sx, sy, minSide, minSide, 0, 0, size, size);
    return tmp.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    if (brushCursorGroup) brushCursorGroup.visible = wasBrushVisible;
  }
}

// =========================================================================
// Renderizado de Panel de 4 Carretes Snapmaker U1 y Mapeo MakerWorld
// =========================================================================
function renderPaintCrayons() {
  els.paintCrayons.innerHTML = "";
  for (let i = 1; i <= 4; i++) {
    const btn = document.createElement("button");
    btn.className = "crayon-btn" + (state.activeCrayon === i ? " active" : "");
    btn.style.setProperty("--cr", state.u1Spools[i - 1]);
    btn.textContent = String(i);
    btn.addEventListener("click", () => {
      state.activeCrayon = i;
      renderPaintCrayons();
      renderU1SpoolsPanel();
      syncBrushSizeUI(false);
    });
    els.paintCrayons.appendChild(btn);
  }
  syncBrushSizeUI(false);
}

function renderU1SpoolsPanel() {
  els.u1SpoolsRow.innerHTML = "";
  for (let i = 1; i <= 4; i++) {
    const col = state.u1Spools[i - 1];
    const chip = document.createElement("div");
    chip.className = "spool-chip" + (state.activeCrayon === i ? " active" : "");
    chip.innerHTML = `
      <div class="spool-dot-wrap" style="background:${col}">
        <input type="color" value="${col}" title="Spool ${i}" />
      </div>
      <small>#${i}</small>
    `;
    const colorIn = chip.querySelector('input[type="color"]');
    colorIn.addEventListener("input", (e) => {
      e.stopPropagation();
      state.u1Spools[i - 1] = e.target.value.toUpperCase();
      state.u1SpoolsUserEdited = true;
      chip.querySelector(".spool-dot-wrap").style.background = state.u1Spools[i - 1];
      renderPaintCrayons();
      renderMulticolorUI();
      recolorGeometryFromSlots();
    });
    colorIn.addEventListener("change", () => {
      apiJson("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ u1_custom_spools: state.u1Spools }),
      }).catch(() => {});
    });
    chip.addEventListener("click", (e) => {
      if (e.target === colorIn) return;
      state.activeCrayon = i;
      renderU1SpoolsPanel();
      renderPaintCrayons();
      // Si el modelo es de un solo color y no está en modo pincel, pintar toda la pieza con ese carrete
      if (state.loadedModel && !state.loadedModel.is_multicolor && !state.paintMode) {
        fillWholeToyWithSpool(i);
      }
    });
    els.u1SpoolsRow.appendChild(chip);
  }
}

function renderMulticolorUI() {
  const isU1 = state.printerId === "snapmaker_u1";
  const model = state.loadedModel;
  const isMc = Boolean(model && model.is_multicolor);

  els.u1ColorsBlock.classList.toggle("hidden", !isU1);
  if (isU1) {
    renderU1SpoolsPanel();
    renderPaintCrayons();
  }

  if (isMc) {
    const used = (model.transform && model.transform.used_slots) || [1, 2];
    els.mcBannerText.textContent = t("mcBannerTemplate", { count: used.length });
    els.mcBanner.classList.remove("hidden");
    els.btnSwitchU1Mc.classList.toggle("hidden", isU1);
  } else {
    els.mcBanner.classList.add("hidden");
  }

  if (isU1 && isMc) {
    els.u1MapSection.classList.remove("hidden");
    els.u1MapList.innerHTML = "";
    const used = (model.transform && model.transform.used_slots) || [];
    const palette = model.palette_hex || [];
    for (const slot of used) {
      const origHex = palette[slot - 1] || state.u1Spools[(slot - 1) % 4];
      const mapped = state.slotToSpool[slot] || ((slot - 1) % 4) + 1;
      const row = document.createElement("div");
      row.className = "mc-map-row";
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="mc-orig-swatch" style="background:${origHex}"></span>
          <span>#${slot} →</span>
        </div>
        <div class="mc-map-choices"></div>
      `;
      const box = row.querySelector(".mc-map-choices");
      for (let sp = 1; sp <= 4; sp++) {
        const b = document.createElement("button");
        b.className = "mc-mini-spool" + (mapped === sp ? " active" : "");
        b.style.setProperty("--sp", state.u1Spools[sp - 1]);
        b.textContent = String(sp);
        b.addEventListener("click", () => {
          state.slotToSpool[slot] = sp;
          state.userHasCustomPaint = false;
          applySlotMapToTriSlots(true);
          renderMulticolorUI();
          els.resultCard.classList.add("hidden");
        });
        box.appendChild(b);
      }
      els.u1MapList.appendChild(row);
    }
  } else {
    els.u1MapSection.classList.add("hidden");
  }
}

// =========================================================================
// Comunicación con el Backend
// =========================================================================
async function apiJson(url, options = {}) {
  const resp = await fetch(url, options);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Server error (${resp.status})`);
  }
  return data;
}

async function refreshConfig() {
  const data = await apiJson("/api/config");
  state.config = data.config;
  state.beds = data.beds || state.beds;
  state.usbDrives = data.usb_drives || [];
  state.printerId = data.config.default_printer || "polaroid";
  if (Array.isArray(data.config.u1_custom_spools) && data.config.u1_custom_spools.length === 4) {
    state.u1Spools = [...data.config.u1_custom_spools];
  }
  if (data.config.polaroid_spool_color) {
    state.previewColor = data.config.polaroid_spool_color;
  }
  const savedLang = data.config.language || "en";
  await setLanguage(savedLang, false);
  syncPrinterButtons();
  buildBedVisual(state.printerId);
  renderMulticolorUI();
}

async function refreshRecentFiles() {
  try {
    const data = await apiJson(`/api/recent-files?lang=${state.lang}`);
    state.recentFiles = data.files || [];
    renderRecentList();
  } catch {
    els.recentList.innerHTML = `<div class="empty-mini">${t("recentError")}</div>`;
  }
}

function renderRecentList() {
  if (!state.recentFiles.length) {
    els.latestHint.textContent = t("btnLatestEmpty");
    els.recentList.innerHTML = `<div class="empty-mini">${t("recentEmptyHtml")}</div>`;
    return;
  }

  const newest = state.recentFiles[0];
  const newestAge = newest.mtime ? formatAge(newest.mtime, state.lang) : newest.age_text;
  els.latestHint.textContent = `${newest.display_name} (${newestAge})`;

  els.recentList.innerHTML = "";
  for (const item of state.recentFiles) {
    const btn = document.createElement("button");
    btn.className = "recent-item";
    if (state.loadedModel && state.loadedModel.source_path === item.path) {
      btn.classList.add("active");
    }
    const thumbHtml = item.thumb_url
      ? `<img src="${item.thumb_url}" alt="" loading="lazy" />`
      : item.ext === ".3mf"
      ? "🧩"
      : "🧊";
    const folderTxt = formatFolderLabel(item, state.lang);
    const ageTxt = item.mtime ? formatAge(item.mtime, state.lang) : item.age_text;
    btn.innerHTML = `
      <div class="recent-thumb">${thumbHtml}</div>
      <div class="recent-meta">
        <strong title="${item.filename}">${item.display_name}</strong>
        <small>${folderTxt} · ${ageTxt}</small>
      </div>
    `;
    btn.addEventListener("click", () => loadModelByPath(item.path));
    els.recentList.appendChild(btn);
  }
}

const _wasPrintingByPrinter = { polaroid: false, snapmaker_u1: false };
async function refreshPrintersStatus() {
  try {
    const data = await apiJson(`/api/printers/status?lang=${state.lang}`);
    const nextPrinters = data.printers || {};
    for (const pid of ["polaroid", "snapmaker_u1"]) {
      const info = nextPrinters[pid];
      const isNowActive = Boolean(info && info.live && info.live.active);
      if (_wasPrintingByPrinter[pid] && info && info.online && !isNowActive) {
        const stLow = String(info.state || "").toLowerCase();
        if (stLow !== "cancelled" && stLow !== "cancelling") {
          playChime("fanfare");
          launchConfetti(110);
          const pName = pid === "snapmaker_u1" ? "Snapmaker U1" : "Polaroid";
          const doneMsg =
            state.lang === "es"
              ? `🎉 ¡Tu ${pName} terminó de imprimir!`
              : `🎉 Your ${pName} finished printing!`;
          showToast(doneMsg, 6000);
          try {
            if ("Notification" in window && Notification.permission === "granted") {
              new Notification("MiaSlicer", { body: doneMsg });
            }
          } catch {}
          apiJson("/api/pro/alerts/notify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ printer_id: pid, message: doneMsg }),
          }).catch(() => {});
        }
      }
      _wasPrintingByPrinter[pid] = isNowActive;
    }
    state.printersStatus = nextPrinters;
    state.usbDrives = data.usb_drives || [];

    // Sincronizar automáticamente los 4 colores reales cargados en la Snapmaker U1
    const u1 = state.printersStatus.snapmaker_u1;
    if (u1 && u1.online && Array.isArray(u1.spools) && u1.spools.length === 4 && !state.u1SpoolsUserEdited) {
      const liveCols = u1.spools.map((s) => s.color);
      const changed = liveCols.some((c, idx) => c !== state.u1Spools[idx]);
      if (changed) {
        state.u1Spools = liveCols;
        renderMulticolorUI();
        recolorGeometryFromSlots();
      }
    }

    updateStatusPill();
    renderLiveMonitor();
    renderUsbButtons();
  } catch {
    // Silencioso en polling
  }
}

async function refreshSavedPrinterFiles(printerId) {
  try {
    const data = await apiJson(`/api/printers/files?printer_id=${encodeURIComponent(printerId)}`);
    state.savedFilesByPrinter[printerId] = data.files || [];
    renderSavedFilesList();
  } catch {
    renderSavedFilesList();
  }
}

function renderSavedFilesList() {
  const pid = state.liveTabPrinter;
  const files = state.savedFilesByPrinter[pid] || [];
  els.liveSavedList.innerHTML = "";
  if (!files.length) {
    els.liveSavedList.innerHTML = `<div class="empty-mini" style="padding:10px">${t("savedFilesEmpty")}</div>`;
    return;
  }
  for (const f of files) {
    const row = document.createElement("div");
    row.className = "saved-file-row";
    const thumbHtml = f.thumb_url
      ? `<img src="${f.thumb_url}" alt="" loading="lazy" />`
      : "🧸";
    const metaParts = [f.est, f.grams ? `${f.grams}g` : "", f.layers ? `${f.layers} ${t("layersWord")}` : ""].filter(Boolean);
    row.innerHTML = `
      <div class="saved-file-left">
        <div class="saved-file-thumb">${thumbHtml}</div>
        <div class="saved-file-meta">
          <strong title="${f.filename}">${f.display_name}</strong>
          <small>${metaParts.join(" · ") || f.filename}</small>
        </div>
      </div>
      <button class="btn-reprint-mini">${t("btnReprint")}</button>
    `;
    row.querySelector(".btn-reprint-mini").addEventListener("click", () => {
      state.pendingReprintFile = f;
      els.reprintConfirmText.innerHTML = t("reprintConfirmDesc", { name: f.display_name });
      els.reprintConfirmBox.classList.remove("hidden");
    });
    els.liveSavedList.appendChild(row);
  }
}

function formatTempPair(actual, target) {
  const a = Math.round(Number(actual) || 0);
  const tg = Math.round(Number(target) || 0);
  return tg > 0 ? `${a}°C / ${tg}°C` : `${a}°C`;
}

function updateTabBadge(el, st) {
  el.classList.remove("online", "printing", "offline");
  if (!st || !st.online) {
    el.classList.add("offline");
    el.textContent = t("liveOfflineTag");
    return;
  }
  const live = st.live || {};
  if (live.active) {
    el.classList.add("printing");
    el.textContent = live.is_paused ? t("livePausedTag") : `${Math.round(live.percent || 0)}%`;
  } else {
    el.classList.add("online");
    el.textContent = t("liveReadyTag");
  }
}

function renderLiveMonitor() {
  const pol = state.printersStatus.polaroid;
  const u1 = state.printersStatus.snapmaker_u1;

  const activeSelected =
    (state.printersStatus[state.printerId] &&
      state.printersStatus[state.printerId].live &&
      state.printersStatus[state.printerId].live.active &&
      state.printersStatus[state.printerId]) ||
    (pol && pol.live && pol.live.active && pol) ||
    (u1 && u1.live && u1.live.active && u1) ||
    null;

  if (activeSelected) {
    els.btnLiveMonitor.classList.add("printing");
    els.liveBtnBadge.classList.remove("hidden");
    els.liveBtnBadge.textContent = activeSelected.live.is_paused
      ? t("livePausedTag")
      : `${Math.round(activeSelected.live.percent || 0)}%`;
  } else {
    els.btnLiveMonitor.classList.remove("printing");
    els.liveBtnBadge.classList.add("hidden");
  }

  updateTabBadge(els.liveTabBadgePolaroid, pol);
  updateTabBadge(els.liveTabBadgeSnapmaker, u1);

  els.liveTabPolaroid.classList.toggle("active", state.liveTabPrinter === "polaroid");
  els.liveTabSnapmaker.classList.toggle("active", state.liveTabPrinter === "snapmaker_u1");

  const st = state.printersStatus[state.liveTabPrinter];
  const live = (st && st.live) || {};

  if (st && st.online && st.panel_url) {
    els.liveWebLink.href = st.panel_url;
    els.liveWebLink.classList.remove("hidden");
  } else {
    els.liveWebLink.classList.add("hidden");
  }

  if (st && st.online && live.active) {
    els.liveActiveView.classList.remove("hidden");
    els.liveIdleView.classList.add("hidden");

    els.livePhase.textContent = live.phase_label || st.friendly_status || "";
    els.liveFileName.textContent = live.file || live.raw_file || "Toy";
    const pct = Math.max(0, Math.min(100, Number(live.percent) || 0));
    els.liveProgressFill.style.width = `${pct.toFixed(1)}%`;
    els.livePercentBig.textContent = `${Math.round(pct)}%`;

    if (live.thumb_url) {
      if (state.lastLiveThumbUrl !== live.thumb_url) {
        state.lastLiveThumbUrl = live.thumb_url;
        els.liveThumbImg.src = live.thumb_url;
      }
      els.liveThumbImg.classList.remove("hidden");
      els.liveThumbFallback.classList.add("hidden");
    } else {
      state.lastLiveThumbUrl = "";
      els.liveThumbImg.classList.add("hidden");
      els.liveThumbFallback.classList.remove("hidden");
    }

    els.liveTimeLeft.textContent =
      live.remaining_sec > 0
        ? formatDuration(live.remaining_sec, state.lang)
        : t("liveCalculating");
    els.liveEta.textContent = live.eta_clock
      ? `${t("finishesAround")} ${live.eta_clock}`
      : "";

    els.liveLayers.textContent =
      live.total_layers > 0
        ? `${live.layer || 0} / ${live.total_layers}`
        : t("liveNoLayersYet");

    els.liveNozzle.textContent = formatTempPair(live.nozzle_actual, live.nozzle_target);
    els.liveBed.textContent = formatTempPair(live.bed_actual, live.bed_target);

    // Resaltar velocidad activa (70 / 100 / 120)
    const curSpd = Number(live.speed_factor || 100);
    document.querySelectorAll(".spd-btn").forEach((b) => {
      const targetSpd = Number(b.dataset.speed);
      b.classList.toggle("active", Math.abs(curSpd - targetSpd) <= 10);
    });

    els.btnJobPause.classList.toggle("hidden", Boolean(live.is_paused));
    els.btnJobResume.classList.toggle("hidden", !live.is_paused);
  } else {
    els.liveActiveView.classList.add("hidden");
    els.liveIdleView.classList.remove("hidden");
    els.stopConfirmBox.classList.add("hidden");
    state.lastLiveThumbUrl = "";

    if (st && st.online) {
      els.liveIdleEmoji.textContent = "✨";
      els.liveIdleTitle.textContent = st.friendly_status || t("liveIdleTitle");
      els.liveIdleSub.textContent = t("liveIdleSub");
      els.liveIdleTemps.classList.remove("hidden");
      els.liveIdleNozzle.textContent = `🔥 ${formatTempPair(live.nozzle_actual, live.nozzle_target)}`;
      els.liveIdleBed.textContent = `🛏️ ${formatTempPair(live.bed_actual, live.bed_target)}`;
    } else {
      els.liveIdleEmoji.textContent = "😴";
      els.liveIdleTitle.textContent = t("liveOfflineTitle");
      els.liveIdleSub.textContent = (st && st.friendly_status) || t("liveOfflineSub");
      els.liveIdleTemps.classList.add("hidden");
    }
  }
}

function openLiveMonitor(preferredPrinter = null) {
  if (preferredPrinter) {
    state.liveTabPrinter = preferredPrinter;
  } else {
    const cur = state.printersStatus[state.printerId];
    const pol = state.printersStatus.polaroid;
    const u1 = state.printersStatus.snapmaker_u1;
    if (cur && cur.live && cur.live.active) {
      state.liveTabPrinter = state.printerId;
    } else if (pol && pol.live && pol.live.active) {
      state.liveTabPrinter = "polaroid";
    } else if (u1 && u1.live && u1.live.active) {
      state.liveTabPrinter = "snapmaker_u1";
    } else {
      state.liveTabPrinter = state.printerId;
    }
  }
  state.liveModalOpen = true;
  els.stopConfirmBox.classList.add("hidden");
  els.reprintConfirmBox.classList.add("hidden");
  els.liveModal.classList.remove("hidden");
  renderLiveMonitor();
  refreshPrintersStatus();
  refreshSavedPrinterFiles(state.liveTabPrinter);
}

function closeLiveMonitor() {
  state.liveModalOpen = false;
  els.stopConfirmBox.classList.add("hidden");
  els.reprintConfirmBox.classList.add("hidden");
  els.liveModal.classList.add("hidden");
}

async function sendPrinterControl(action, value = null) {
  const pid = state.liveTabPrinter;
  els.btnJobPause.disabled = true;
  els.btnJobResume.disabled = true;
  els.btnJobStop.disabled = true;
  els.btnStopConfirmYes.disabled = true;
  try {
    const res = await apiJson("/api/printers/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        printer_id: pid,
        action,
        value,
        lang: state.lang,
      }),
    });
    if (res.printer) {
      state.printersStatus[pid] = res.printer;
    }
    els.stopConfirmBox.classList.add("hidden");
    updateStatusPill();
    renderLiveMonitor();
    showToast(res.message || "OK", 3500);
    setTimeout(refreshPrintersStatus, 1500);
  } catch (err) {
    showToast(t("toastOopsPrefix") + err.message, 4500);
  } finally {
    els.btnJobPause.disabled = false;
    els.btnJobResume.disabled = false;
    els.btnJobStop.disabled = false;
    els.btnStopConfirmYes.disabled = false;
  }
}

function updateStatusPill() {
  const st = state.printersStatus[state.printerId];
  els.statusPill.classList.remove("online", "printing", "offline");
  els.panelLink.classList.add("hidden");

  if (!st) {
    els.statusPill.classList.add("offline");
    els.statusText.textContent = t("statusChecking");
    return;
  }

  els.statusText.textContent = st.friendly_status || t("statusDisconnected");
  if (st.online && (st.state === "Printing" || st.state === "printing")) {
    els.statusPill.classList.add("printing");
  } else if (st.online) {
    els.statusPill.classList.add("online");
  } else {
    els.statusPill.classList.add("offline");
  }

  if (st.online && st.panel_url) {
    els.panelLink.href = st.panel_url;
    els.panelLink.classList.remove("hidden");
  }
}

function syncCopiesButtons() {
  document.querySelectorAll("[data-copies]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.copies) === state.copies);
  });
  updateCopiesReadout();
}

function updateCopiesReadout() {
  if (!els.copiesReadout) return;
  els.copiesReadout.textContent =
    state.copies > 1
      ? t("copiesHintMulti", { n: state.copies })
      : t("copiesHintSingle");
}

function getLongPrintMessage(res) {
  if (!res) return "";
  const warnHours =
    state.config && state.config.long_print_warn_hours !== undefined
      ? Number(state.config.long_print_warn_hours)
      : 3.0;
  const estSec = Number(res.estimated_seconds) || 0;
  if (warnHours > 0 && estSec > warnHours * 3600) {
    return t("longPrintNotice", { time: formatDuration(estSec, state.lang) });
  }
  return "";
}

function updateToyBoxCountBadge(unlocked, total = 6) {
  if (!els.toyboxCountBadge) return;
  els.toyboxCountBadge.textContent = `${Number(unlocked) || 0}/${Number(total) || 6}`;
}

async function refreshToyBox(renderModal = false) {
  try {
    const data = await apiJson(`/api/toy-box?lang=${state.lang}`);
    state.toyBoxData = data;
    updateToyBoxCountBadge(data.unlocked_count, data.total_badges);
    if (renderModal) renderToyBoxModal();
  } catch {
    // Silencioso al arrancar
  }
}

function renderToyBoxModal() {
  const data = state.toyBoxData;
  if (!data) return;

  els.toyboxBadgesGrid.innerHTML = "";
  for (const b of data.badges || []) {
    const card = document.createElement("div");
    card.className = "tb-badge-card" + (b.unlocked ? " unlocked" : "");
    card.innerHTML = `
      <div class="tb-badge-ico">${b.unlocked ? b.icon : "🔒"}</div>
      <div class="tb-badge-info">
        <strong>${b.title}</strong>
        <small>${b.desc}</small>
      </div>
    `;
    els.toyboxBadgesGrid.appendChild(card);
  }

  els.toyboxItemsGrid.innerHTML = "";
  const items = data.items || [];
  if (!items.length) {
    els.toyboxItemsGrid.innerHTML = `<div class="empty-mini" style="grid-column:1/-1;padding:24px">${t("tbEmptyHtml")}</div>`;
    return;
  }

  for (const it of items) {
    const card = document.createElement("div");
    card.className = "tb-item-card";
    const kindIconMap = {
      keychain: "🏷️", doodle: "🎨", pixel: "👾", cutter: "🍪", bookmark: "📚",
      sign: "🚪", pencil: "✏️", ruler: "📐", stamp: "🖋️", beads: "📿", medal: "🏅", charm: "👟",
      puzzle: "🧩", fidget: "🌀", caketopper: "🎂", tictactoe: "🎮", lithophane: "📸",
      trinketbox: "🏺", photoframe: "🖼️", phonestand: "📱", pettag: "🐾", hair_glasses: "🎀",
    };
    const kindIco = kindIconMap[it.creator_kind] || (it.is_keychain ? "🏷️" : "");

    const thumbHtml = it.thumb_url
      ? `<img src="${it.thumb_url}" alt="" loading="lazy" />`
      : `<span style="font-size:44px">${kindIco || "🧸"}</span>`;

    const tags = [];
    tags.push(it.printer_id === "snapmaker_u1" ? "🔵 U1" : "🟡 Polaroid");
    if (it.copies > 1) tags.push(`×${it.copies}`);
    if (it.is_multicolor) tags.push("🎨");
    if (kindIco) tags.push(kindIco);

    const statusTag = it.printed ? t("tbPrintedTag") : t("tbReadyTag");
    card.innerHTML = `
      <div class="tb-item-thumb">
        ${thumbHtml}
        <div class="tb-item-tags">
          ${tags.map((tg) => `<span class="tb-tag">${tg}</span>`).join("")}
        </div>
      </div>
      <div class="tb-item-body">
        <strong title="${it.name}">${it.name}</strong>
        <small>${it.friendly_time} · ${statusTag}</small>
        <small>${it.created_date || ""}</small>
        <div class="tb-item-actions">
          <button class="tb-btn-load" ${it.source_exists ? "" : "disabled"}>${t("tbOpen3dBtn")}</button>
          <button class="tb-btn-del" title="${t("tbDeleteTitle")}">🗑️</button>
        </div>
      </div>
    `;

    const btnLoad = card.querySelector(".tb-btn-load");
    if (it.source_exists) {
      btnLoad.addEventListener("click", () => {
        els.toyboxModal.classList.add("hidden");
        loadModelByPath(it.source_path);
      });
    }
    card.querySelector(".tb-btn-del").addEventListener("click", async () => {
      try {
        const next = await apiJson("/api/toy-box/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: it.id, lang: state.lang }),
        });
        state.toyBoxData = next;
        updateToyBoxCountBadge(next.unlocked_count, next.total_badges);
        renderToyBoxModal();
        showToast(t("toastToyDeleted"), 2000);
      } catch (err) {
        showToast(t("toastOopsPrefix") + err.message, 3500);
      }
    });
    els.toyboxItemsGrid.appendChild(card);
  }
}

let studioCtrl = null;
let proCtrl = null;

// =========================================================================
// Sonidos Amigables (Web Audio API) & Confeti Animado
// =========================================================================
let soundEnabled = true;
try {
  if (localStorage.getItem("miaslicer_sound") === "0") soundEnabled = false;
} catch {}

let _audioCtx = null;
function playChime(kind = "magic") {
  if (!soundEnabled) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!_audioCtx) _audioCtx = new AC();
    if (_audioCtx.state === "suspended") _audioCtx.resume();
    const now = _audioCtx.currentTime;
    const seqs = {
      magic:   [523.25, 659.25, 783.99, 1046.5],
      ready:   [587.33, 739.99, 880.0, 1174.66],
      badge:   [523.25, 659.25, 783.99, 1046.5, 1318.5],
      fanfare: [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5],
    };
    const notes = seqs[kind] || seqs.magic;
    notes.forEach((freq, idx) => {
      const osc = _audioCtx.createOscillator();
      const gain = _audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.085 + 0.24);
      osc.connect(gain);
      gain.connect(_audioCtx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.26);
    });
  } catch {}
}

let _confettiRaf = 0;
function launchConfetti(count = 72) {
  const canvas = els.confettiCanvas;
  if (!canvas) return;
  cancelAnimationFrame(_confettiRaf);
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  canvas.classList.remove("hidden");
  const ctx = canvas.getContext("2d");
  const colors = ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7", "#4EA8DE", "#52B788", "#FF8FA3"];
  const parts = Array.from({ length: count }, () => ({
    x: canvas.width * (0.2 + Math.random() * 0.6),
    y: canvas.height * 0.25 + (Math.random() - 0.5) * 60,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 11 - 4,
    size: 6 + Math.random() * 7,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.28,
    col: colors[Math.floor(Math.random() * colors.length)],
    life: 1.0,
  }));

  function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = 0;
    for (const p of parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.36;
      p.vx *= 0.99;
      p.rot += p.vrot;
      p.life -= 0.013;
      if (p.life > 0 && p.y < canvas.height + 30) {
        alive++;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.col;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        ctx.restore();
      }
    }
    if (alive > 0) {
      _confettiRaf = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.classList.add("hidden");
    }
  }
  _confettiRaf = requestAnimationFrame(frame);
}

function updateSoundButton() {
  if (!els.btnSoundToggle) return;
  els.btnSoundToggle.textContent = soundEnabled ? "🔊" : "🔇";
  els.btnSoundToggle.title = t(soundEnabled ? "soundOnTitle" : "soundOffTitle");
}

function applyModelSummary(summary, isNewModel = false) {
  state.loadedModel = summary;
  state.pieceId = summary.piece_id || "piece_1";
  const trData = summary.transform;
  state.scalePct = Math.round(trData.applied_scale_pct);
  state.maxSafeScalePct = Math.max(30, Math.floor(trData.max_safe_scale_pct));
  state.rotZDeg = trData.rot_z_deg || 0;
  state.flipStep = trData.flip_step || 0;
  state.copies = trData.copies || 1;
  state.singleTriCount = trData.single_triangle_count || trData.triangle_count || 0;

  if (isNewModel) {
    state.userHasCustomPaint = false;
    state.prevSingleTriCount = 0;
    if (summary.is_multicolor) {
      autoMatchMakerWorldSlots(trData.used_slots || [1, 2], summary.palette_hex || []);
    } else {
      state.slotToSpool = { 1: state.activeCrayon || 1 };
    }
  }
  syncCopiesButtons();

  els.modelName.textContent = summary.display_name;
  const [cx, cy, cz] = trData.size_cm;
  els.modelDimsCm.textContent = `📏 ${cx} × ${cy} cm · ${t("heightWord")}: ${cz} cm`;

  if (summary.has_thumbnail && summary.thumbnail_url) {
    els.mwThumb.src = summary.thumbnail_url;
    els.mwThumb.classList.remove("hidden");
  } else {
    els.mwThumb.classList.add("hidden");
  }

  els.clampBanner.classList.toggle("hidden", !trData.clamped_to_bed);

  els.scaleSlider.min = String(Math.min(30, state.maxSafeScalePct));
  els.scaleSlider.max = String(Math.max(state.maxSafeScalePct, state.scalePct));
  els.scaleSlider.value = String(state.scalePct);
  els.scaleReadout.textContent = `${state.scalePct}%`;

  els.resultCard.classList.add("hidden");
  els.sendFeedback.classList.add("hidden");

  renderPiecesSelector(summary.pieces || []);
  renderMulticolorUI();
  renderRecentList();
}

function renderPiecesSelector(pieces) {
  if (pieces.length <= 1) {
    els.piecesSection.classList.add("hidden");
    return;
  }
  els.piecesSection.classList.remove("hidden");
  els.piecesList.innerHTML = "";
  const individualCount = pieces.filter((x) => x.piece_id !== "all").length;
  for (const p of pieces) {
    const btn = document.createElement("button");
    btn.className = "piece-btn" + (p.piece_id === state.pieceId ? " active" : "");
    const label =
      p.piece_id === "all"
        ? t("allTogetherTemplate", { count: individualCount })
        : p.name;
    const dims = p.size_cm ? `${p.size_cm[0]}×${p.size_cm[1]} cm` : t("packWord");
    btn.innerHTML = `<span>🧩 ${label}</span><small>${dims}</small>`;
    btn.addEventListener("click", () => {
      state.pieceId = p.piece_id;
      state.scalePct = 100;
      state.rotZDeg = 0;
      state.flipStep = 0;
      state.userHasCustomPaint = false;
      applyTransformUpdate(false);
    });
    els.piecesList.appendChild(btn);
  }
}

async function loadModelByPath(filePath) {
  setBusy(true, t("busyOpeningTitle"), t("busyOpeningSub"));
  try {
    const summary = await apiJson("/api/load-path", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: filePath,
        printer_id: state.printerId,
        lang: state.lang,
      }),
    });
    applyModelSummary(summary, true);
    await loadPreviewStl(summary.preview_url, false);
    showToast(t("toastLoaded", { name: summary.display_name }));
    scrollToMobilePanel("panel-stage");
  } catch (err) {
    showToast(t("toastOopsPrefix") + err.message, 4500);
  } finally {
    setBusy(false);
  }
}

async function uploadModelFile(file) {
  setBusy(true, t("busyUploadingTitle"), t("busyUploadingSub", { file: file.name }));
  try {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("printer_id", state.printerId);
    fd.append("lang", state.lang);
    const summary = await apiJson("/api/upload", {
      method: "POST",
      body: fd,
    });
    applyModelSummary(summary, true);
    await loadPreviewStl(summary.preview_url, false);
    showToast(t("toastUploaded", { name: summary.display_name }));
    scrollToMobilePanel("panel-stage");
  } catch (err) {
    showToast(t("toastOopsPrefix") + err.message, 4500);
  } finally {
    setBusy(false);
  }
}

let transformDebounce = null;
async function applyTransformUpdate(preservePaint = true) {
  if (!state.loadedModel) return;
  setBusy(true, t("busyAdjustingTitle"), t("busyAdjustingSub"));
  try {
    const summary = await apiJson("/api/transform", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        piece_id: state.pieceId,
        printer_id: state.printerId,
        scale_pct: state.scalePct,
        rot_z_deg: state.rotZDeg,
        flip_step: state.flipStep,
        copies: state.copies,
        lang: state.lang,
      }),
    });
    applyModelSummary(summary, !preservePaint);
    await loadPreviewStl(summary.preview_url, preservePaint && state.userHasCustomPaint);
  } catch (err) {
    showToast(t("toastTransformErrPrefix") + err.message, 4000);
  } finally {
    setBusy(false);
  }
}

function syncPrinterButtons() {
  document.querySelectorAll("[data-printer]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.printer === state.printerId);
  });
  updateStatusPill();
  renderMulticolorUI();
}

function setActiveSizePill(mode) {
  document.querySelectorAll("[data-size]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.size === mode);
  });
}

function renderUsbButtons() {
  els.usbButtons.innerHTML = "";
  if (!state.lastSlice || !state.usbDrives.length) return;
  for (const drv of state.usbDrives) {
    const btn = document.createElement("button");
    btn.className = "btn-usb-save";
    btn.textContent = `${t("btnSaveUsbPrefix")} ${drv.label}`;
    btn.addEventListener("click", async () => {
      try {
        const res = await apiJson("/api/save-usb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gcode_path: state.lastSlice.gcode_path,
            drive_root: drv.root,
            lang: state.lang,
          }),
        });
        showSendFeedback(res.message, false);
        showToast(res.message);
      } catch (err) {
        showSendFeedback(err.message, true);
      }
    });
    els.usbButtons.appendChild(btn);
  }
}

function renderResultCard(res) {
  els.resultFilename.textContent = res.gcode_filename;
  els.resTime.textContent = formatDuration(res.estimated_seconds, state.lang);
  els.resEta.textContent = res.eta_clock ? `${t("finishesAround")} ${res.eta_clock}` : "";
  els.resGrams.textContent = formatGrams(res.filament_g, state.lang);
  els.resLayers.textContent = res.total_layers
    ? `${res.total_layers} ${t("layersWord")}`
    : "";

  // Desglose por color cuando es multicolor en Snapmaker U1
  const perSpool = res.filament_per_spool_g || [];
  const usedPairs = perSpool
    .map((g, idx) => ({ spool: idx + 1, g: Number(g) || 0, color: state.u1Spools[idx] || "#999" }))
    .filter((x) => x.g > 0);

  if (res.printer_id === "snapmaker_u1" && usedPairs.length >= 2) {
    els.resSpoolBreakdown.innerHTML = usedPairs
      .map(
        (x) =>
          `<span class="res-spool-pill"><span class="res-spool-dot" style="background:${x.color}"></span>#${x.spool}: ${x.g.toFixed(1)}g</span>`
      )
      .join("");
    els.resSpoolBreakdown.classList.remove("hidden");
  } else {
    els.resSpoolBreakdown.classList.add("hidden");
  }

  const longMsg = getLongPrintMessage(res);
  if (longMsg) {
    els.longPrintBanner.textContent = longMsg;
    els.longPrintBanner.classList.remove("hidden");
  } else {
    els.longPrintBanner.classList.add("hidden");
  }

  const pCfg = (state.config && state.config[state.printerId]) || {};
  const hasWifiUrl = Boolean(pCfg.url && pCfg.url.trim());
  els.btnSendWifi.classList.toggle("hidden", !hasWifiUrl);
  els.btnSendWifi.textContent =
    state.printerId === "snapmaker_u1"
      ? t("btnSendWifiSnapmaker")
      : t("btnSendWifiPolaroid");
  renderUsbButtons();
}

function showSendFeedback(msg, isError) {
  els.sendFeedback.textContent = msg;
  els.sendFeedback.classList.toggle("error", Boolean(isError));
  els.sendFeedback.classList.remove("hidden");
}

async function runSlice() {
  if (!state.loadedModel) return;
  if (state.paintMode) setPaintMode(false);
  const thumbB64 = captureThumbnailDataUrl();
  const pname = state.printerId === "snapmaker_u1" ? "Snapmaker U1" : "Polaroid PlaySmart";
  setBusy(true, t("busySlicingTitle"), t("busySlicingSub", { printer: pname }));
  try {
    const body = {
      piece_id: state.pieceId,
      printer_id: state.printerId,
      scale_pct: state.scalePct,
      rot_z_deg: state.rotZDeg,
      flip_step: state.flipStep,
      copies: state.copies,
      supports: state.supports,
      strength: state.strength,
      thumbnail_b64: thumbB64,
      user_painted: Boolean(state.userHasCustomPaint),
      lang: state.lang,
    };
    if (state.printerId === "snapmaker_u1") {
      body.spool_colors = state.u1Spools;
      body.slot_to_spool = state.slotToSpool;
      body.painted_slots_rle = encodeTriSlotsRLE();
    }
    if (proCtrl) {
      const pCfg = proCtrl.getActivePauseConfig();
      if (pCfg && pCfg.pause_heights_mm && pCfg.pause_heights_mm.length) {
        body.pause_heights_mm = pCfg.pause_heights_mm;
        body.pause_mode = pCfg.pause_mode;
      }
    }

    const res = await apiJson("/api/slice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    state.lastSlice = res;
    state.usbDrives = res.usb_drives || state.usbDrives;

    renderResultCard(res);
    els.sendFeedback.classList.add("hidden");
    els.resultCard.classList.remove("hidden");
    els.resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });

    if (res.toy_box_update) {
      updateToyBoxCountBadge(
        res.toy_box_update.unlocked_count,
        res.toy_box_update.total_badges
      );
      const newly = res.toy_box_update.newly_unlocked || [];
      if (newly.length > 0) {
        const b = newly[0];
        playChime("badge");
        launchConfetti(96);
        showToast(t("toastNewBadge", { icon: b.icon, title: b.title }), 4800);
      } else {
        playChime("ready");
        launchConfetti(56);
        showToast(t("toastSliced"));
      }
    } else {
      playChime("ready");
      launchConfetti(56);
      showToast(t("toastSliced"));
    }
  } catch (err) {
    showToast(t("toastSliceErrPrefix") + err.message, 5500);
  } finally {
    setBusy(false);
  }
}

async function sendWifiNow(startPrint) {
  if (!state.lastSlice) return;
  els.safetyModal.classList.add("hidden");
  setBusy(
    true,
    t("busySendingTitle"),
    startPrint ? t("busySendingStartSub") : t("busySendingQueueSub")
  );
  try {
    const res = await apiJson("/api/send-wifi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        printer_id: state.printerId,
        gcode_path: state.lastSlice.gcode_path,
        start_print: startPrint,
        lang: state.lang,
      }),
    });
    showSendFeedback(res.message, false);
    showToast(res.message, 4500);
    await refreshPrintersStatus();
    if (startPrint) {
      openLiveMonitor(state.printerId);
    }
  } catch (err) {
    showSendFeedback(err.message, true);
    showToast(t("toastOopsPrefix") + err.message, 5000);
  } finally {
    setBusy(false);
  }
}

// =========================================================================
// Eventos de la Interfaz
// =========================================================================
function bindEvents() {
  els.langEn.addEventListener("click", () => setLanguage("en", true));
  els.langEs.addEventListener("click", () => setLanguage("es", true));

  // Monitor en Vivo
  els.statusPill.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    openLiveMonitor(state.printerId);
  });
  els.btnLiveMonitor.addEventListener("click", () => openLiveMonitor());
  els.btnCloseLive.addEventListener("click", closeLiveMonitor);
  els.liveModal.addEventListener("click", (e) => {
    if (e.target === els.liveModal) closeLiveMonitor();
  });

  [els.liveTabPolaroid, els.liveTabSnapmaker].forEach((tab) => {
    tab.addEventListener("click", () => {
      state.liveTabPrinter = tab.dataset.livePrinter;
      els.stopConfirmBox.classList.add("hidden");
      els.reprintConfirmBox.classList.add("hidden");
      state.lastLiveThumbUrl = "";
      renderLiveMonitor();
      renderSavedFilesList();
      refreshSavedPrinterFiles(state.liveTabPrinter);
    });
  });

  // Velocidades en vivo (70 / 100 / 120%)
  document.querySelectorAll(".spd-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pct = Number(btn.dataset.speed);
      sendPrinterControl("speed", pct);
    });
  });

  // Pausar / Reanudar / Detener
  els.btnJobPause.addEventListener("click", () => sendPrinterControl("pause"));
  els.btnJobResume.addEventListener("click", () => sendPrinterControl("resume"));
  els.btnJobStop.addEventListener("click", () => els.stopConfirmBox.classList.remove("hidden"));
  els.btnStopConfirmNo.addEventListener("click", () => els.stopConfirmBox.classList.add("hidden"));
  els.btnStopConfirmYes.addEventListener("click", () => sendPrinterControl("cancel"));

  // Confirmar reimpresión en 1 clic
  els.btnReprintNo.addEventListener("click", () => {
    state.pendingReprintFile = null;
    els.reprintConfirmBox.classList.add("hidden");
  });
  els.btnReprintYes.addEventListener("click", async () => {
    const f = state.pendingReprintFile;
    if (!f) return;
    els.reprintConfirmBox.classList.add("hidden");
    try {
      const res = await apiJson("/api/printers/reprint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          printer_id: state.liveTabPrinter,
          filename: f.filename,
          lang: state.lang,
        }),
      });
      showToast(res.message, 4000);
      setTimeout(refreshPrintersStatus, 1200);
    } catch (err) {
      showToast(t("toastOopsPrefix") + err.message, 4500);
    }
  });

  els.btnLiveRefresh.addEventListener("click", async () => {
    await Promise.all([refreshPrintersStatus(), refreshSavedPrinterFiles(state.liveTabPrinter)]);
    showToast(t("toastRefreshed"), 1800);
  });
  els.liveThumbImg.addEventListener("error", () => {
    els.liveThumbImg.classList.add("hidden");
    els.liveThumbFallback.classList.remove("hidden");
  });

  // Estudio de Pintura 3D
  els.btnPaintToggle.addEventListener("click", () => setPaintMode(true));
  els.btnPaintDone.addEventListener("click", () => setPaintMode(false));
  els.btnSwitchU1Mc.addEventListener("click", () => {
    state.printerId = "snapmaker_u1";
    syncPrinterButtons();
    buildBedVisual("snapmaker_u1");
    state.scalePct = 100;
    setActiveSizePill("normal");
    applyTransformUpdate(true);
  });

  document.querySelectorAll("[data-pt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.paintTool = btn.dataset.pt;
      document.querySelectorAll("[data-pt]").forEach((b) =>
        b.classList.toggle("active", b.dataset.pt === state.paintTool)
      );
      syncOrbitForPaint();
      updatePaintHint();
    });
  });

  if (els.brushSizeSlider) {
    els.brushSizeSlider.addEventListener("input", () => {
      state.brushRadiusMm = Number(els.brushSizeSlider.value) || 2.5;
      syncBrushSizeUI(true);
    });
  }
  if (els.btnBrushDec) {
    els.btnBrushDec.addEventListener("click", () => {
      const step = state.brushRadiusMm <= 2.0 ? 0.2 : 0.6;
      state.brushRadiusMm = Math.max(0.4, state.brushRadiusMm - step);
      syncBrushSizeUI(true);
    });
  }
  if (els.btnBrushInc) {
    els.btnBrushInc.addEventListener("click", () => {
      const step = state.brushRadiusMm < 2.0 ? 0.2 : 0.6;
      state.brushRadiusMm = Math.min(16.0, state.brushRadiusMm + step);
      syncBrushSizeUI(true);
    });
  }

  els.btnPaintReset.addEventListener("click", () => {
    state.userHasCustomPaint = false;
    if (state.loadedModel && state.loadedModel.is_multicolor) {
      autoMatchMakerWorldSlots(
        (state.loadedModel.transform && state.loadedModel.transform.used_slots) || [1, 2],
        state.loadedModel.palette_hex || []
      );
      applySlotMapToTriSlots(true);
    } else {
      state.slotToSpool = { 1: state.activeCrayon || 1 };
      applySlotMapToTriSlots(true);
    }
    renderMulticolorUI();
    showToast(t("toastPaintReset"), 2200);
  });

  // Carga de archivos
  els.btnLatest.addEventListener("click", async () => {
    await refreshRecentFiles();
    if (!state.recentFiles.length) {
      showToast(t("toastNoDownloads"));
      return;
    }
    loadModelByPath(state.recentFiles[0].path);
  });

  els.btnBrowse.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files && els.fileInput.files[0]) {
      uploadModelFile(els.fileInput.files[0]);
      els.fileInput.value = "";
    }
  });

  els.btnRefreshRecent.addEventListener("click", async () => {
    await refreshRecentFiles();
    showToast(t("toastRefreshed"));
  });

  // Drag & drop global
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    els.dropOverlay.classList.remove("hidden");
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.classList.add("hidden");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.add("hidden");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) uploadModelFile(file);
  });

  // Swatches de color de vista previa (para Polaroid 1 color)
  els.colorSwatches.querySelectorAll(".swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      els.colorSwatches.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      state.previewColor = sw.dataset.color;
      recolorGeometryFromSlots();
      if (state.printerId === "polaroid") {
        apiJson("/api/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ polaroid_spool_color: state.previewColor }),
        }).catch(() => {});
      }
    });
  });

  // Botones del visor 3D
  els.btnRotZ.addEventListener("click", () => {
    state.rotZDeg = (state.rotZDeg + 90) % 360;
    applyTransformUpdate(true);
  });
  els.btnFlip.addEventListener("click", () => {
    state.flipStep = (state.flipStep + 1) % 6;
    applyTransformUpdate(true);
  });
  els.btnResetCam.addEventListener("click", () => frameCamera());

  // Impresora
  document.querySelectorAll("[data-printer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.printer;
      if (next === state.printerId) return;
      if (next !== "snapmaker_u1" && state.paintMode) setPaintMode(false);
      state.printerId = next;
      syncPrinterButtons();
      buildBedVisual(state.printerId);
      if (state.loadedModel) {
        state.scalePct = 100;
        setActiveSizePill("normal");
        applyTransformUpdate(true);
      }
    });
  });

  // Tamaño rápido
  document.querySelectorAll("[data-size]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.size;
      setActiveSizePill(mode);
      if (mode === "small") {
        state.scalePct = Math.min(70, state.maxSafeScalePct);
      } else if (mode === "normal") {
        state.scalePct = Math.min(100, state.maxSafeScalePct);
      } else if (mode === "big") {
        state.scalePct = Math.min(135, state.maxSafeScalePct);
      }
      els.scaleSlider.value = String(state.scalePct);
      els.scaleReadout.textContent = `${state.scalePct}%`;
      applyTransformUpdate(true);
    });
  });

  els.scaleSlider.addEventListener("input", () => {
    state.scalePct = Number(els.scaleSlider.value);
    els.scaleReadout.textContent = `${state.scalePct}%`;
    setActiveSizePill("");
    clearTimeout(transformDebounce);
    transformDebounce = setTimeout(() => applyTransformUpdate(true), 260);
  });

  // Multiplicador de Juguetes (×1, ×2, ×3, ×4)
  document.querySelectorAll("[data-copies]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextCopies = Math.max(1, Math.min(4, Number(btn.dataset.copies) || 1));
      if (nextCopies === state.copies) return;
      state.copies = nextCopies;
      syncCopiesButtons();
      if (state.loadedModel) {
        applyTransformUpdate(true);
      }
    });
  });

  // Taller Mágico 3D (22 Creadores: Llaveros Pro, Dibujo 3D, Pixel Art, Puzzle, Fidget, etc.)
  studioCtrl = createStudioController({
    apiJson,
    t,
    getLang: () => state.lang,
    getPrinterId: () => state.printerId,
    getSpoolColors: () => state.u1Spools,
    setBusy,
    showToast,
    onModelCreated: async (summary) => {
      applyModelSummary(summary, true);
      await loadPreviewStl(summary.preview_url, false);
      playChime("magic");
      launchConfetti(52);
      scrollToMobilePanel("panel-stage");
    },
  });
  els.btnOpenKeychain.addEventListener("click", () => studioCtrl.open());
  document.querySelectorAll("[data-open-studio]").forEach((btn) => {
    btn.addEventListener("click", () => studioCtrl.open(btn.dataset.openStudio));
  });

  // Sección Avanzada (Pro Lab — separada de la pantalla infantil de Mia)
  proCtrl = createProLabController({
    apiJson,
    getLang: () => state.lang,
    getPrinterId: () => state.printerId,
    getSpoolColors: () => state.u1Spools,
    getRecentFiles: () => state.recentFiles,
    getLoadedModel: () => state.loadedModel,
    setBusy,
    showToast,
    onModelLoaded: async (summary, switchPrinterId = null) => {
      if (switchPrinterId && switchPrinterId !== state.printerId) {
        state.printerId = switchPrinterId;
        syncPrinterButtons();
        buildBedVisual(state.printerId);
      }
      applyModelSummary(summary, true);
      await loadPreviewStl(summary.preview_url, false);
      playChime("magic");
      launchConfetti(52);
      scrollToMobilePanel("panel-stage");
    },
    onSliceWithPauses: () => runSlice(),
    onPauseConfigChanged: (cfg) => {
      if (els.btnProLab) {
        const hasP = Boolean(cfg && cfg.pause_heights_mm && cfg.pause_heights_mm.length);
        els.btnProLab.classList.toggle("has-pause", hasP);
      }
    },
  });
  const btnCadFs = document.getElementById("btn-cad-fullscreen");
  if (btnCadFs) {
    btnCadFs.addEventListener("click", () => proCtrl.openCadFullscreen());
  }
  if (els.btnProLab) {
    els.btnProLab.addEventListener("click", () => proCtrl.open());
  }

  // Botón de Sonidos (🔊/🔇)
  updateSoundButton();
  if (els.btnSoundToggle) {
    els.btnSoundToggle.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      try { localStorage.setItem("miaslicer_sound", soundEnabled ? "1" : "0"); } catch {}
      updateSoundButton();
      if (soundEnabled) playChime("magic");
    });
  }

  // Modal Código QR para Tablet / Celular en Wi-Fi
  if (els.btnTabletQr && els.qrModal) {
    els.btnTabletQr.addEventListener("click", async () => {
      els.qrModal.classList.remove("hidden");
      els.qrSvgBox.innerHTML = '<span style="font-size:28px">⏳</span>';
      try {
        const info = await apiJson("/api/lan-qr");
        els.qrSvgBox.innerHTML = info.qr_svg || "";
        els.qrUrlText.textContent = info.url || "";
      } catch (err) {
        els.qrSvgBox.textContent = err.message;
      }
    });
    els.btnCloseQr.addEventListener("click", () => els.qrModal.classList.add("hidden"));
    els.qrModal.addEventListener("click", (e) => {
      if (e.target === els.qrModal) els.qrModal.classList.add("hidden");
    });
    els.btnCopyQrUrl.addEventListener("click", async () => {
      const txt = els.qrUrlText.textContent || "";
      try {
        await navigator.clipboard.writeText(txt);
        showToast(t("qrCopiedToast"), 2200);
      } catch {
        showToast(txt, 3000);
      }
    });
  }

  // Mi Caja de Juguetes & Medallas
  els.btnToyBox.addEventListener("click", async () => {
    els.toyboxModal.classList.remove("hidden");
    await refreshToyBox(true);
  });
  els.btnCloseToybox.addEventListener("click", () =>
    els.toyboxModal.classList.add("hidden")
  );
  els.toyboxModal.addEventListener("click", (e) => {
    if (e.target === els.toyboxModal) els.toyboxModal.classList.add("hidden");
  });

  document.querySelectorAll("[data-supports]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.supports = btn.dataset.supports;
      document.querySelectorAll("[data-supports]").forEach((b) =>
        b.classList.toggle("active", b.dataset.supports === state.supports)
      );
      els.resultCard.classList.add("hidden");
    });
  });

  document.querySelectorAll("[data-strength]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.strength = btn.dataset.strength;
      document.querySelectorAll("[data-strength]").forEach((b) =>
        b.classList.toggle("active", b.dataset.strength === state.strength)
      );
      els.resultCard.classList.add("hidden");
    });
  });

  els.btnSlice.addEventListener("click", runSlice);

  els.btnSendWifi.addEventListener("click", () => {
    const pname = state.printerId === "snapmaker_u1" ? "Snapmaker U1" : "Polaroid PlaySmart";
    els.safetyDesc.innerHTML = t("safetyDescTemplate", { printer: pname });
    const longMsg = getLongPrintMessage(state.lastSlice);
    if (longMsg) {
      els.safetyLongBanner.textContent = longMsg;
      els.safetyLongBanner.classList.remove("hidden");
    } else {
      els.safetyLongBanner.classList.add("hidden");
    }
    els.safetyModal.classList.remove("hidden");
  });

  els.btnConfirmStart.addEventListener("click", () => sendWifiNow(true));
  els.btnConfirmQueue.addEventListener("click", () => sendWifiNow(false));
  els.btnConfirmCancel.addEventListener("click", () => els.safetyModal.classList.add("hidden"));

  els.btnOpenFolder.addEventListener("click", async () => {
    try {
      await apiJson("/api/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gcode_path: state.lastSlice ? state.lastSlice.gcode_path : "" }),
      });
    } catch (err) {
      showToast(err.message);
    }
  });

  // Modal Ajustes de Papá
  function syncCustomTempsVisibility() {
    if (!els.cfgMaterial || !els.cfgCustomTemps) return;
    els.cfgCustomTemps.classList.toggle("hidden", els.cfgMaterial.value !== "custom");
  }
  if (els.cfgMaterial) {
    els.cfgMaterial.addEventListener("change", syncCustomTempsVisibility);
  }

  els.btnParentSettings.addEventListener("click", () => {
    if (state.config) {
      els.cfgPolaroidUrl.value = (state.config.polaroid && state.config.polaroid.url) || "";
      els.cfgPolaroidKey.value = (state.config.polaroid && state.config.polaroid.api_key) || "";
      els.cfgU1Url.value = (state.config.snapmaker_u1 && state.config.snapmaker_u1.url) || "";
      els.cfgU1Key.value = (state.config.snapmaker_u1 && state.config.snapmaker_u1.api_key) || "";
      els.cfgFolders.value = (state.config.watch_folders || []).join("\n");
      els.cfgWarnHours.value = String(
        state.config.long_print_warn_hours !== undefined
          ? state.config.long_print_warn_hours
          : 3
      );
      if (els.cfgMaterial) els.cfgMaterial.value = state.config.material_preset || "pla";
      if (els.cfgU1Bed) els.cfgU1Bed.value = String(state.config.u1_bed_temp ?? 60);
      if (els.cfgU1Nozzle) els.cfgU1Nozzle.value = String(state.config.u1_nozzle_temp ?? 215);
      if (els.cfgPolBed) els.cfgPolBed.value = String(state.config.polaroid_bed_temp ?? 55);
      if (els.cfgPolNozzle) els.cfgPolNozzle.value = String(state.config.polaroid_nozzle_temp ?? 200);
      if (els.cfgAllowLan) els.cfgAllowLan.checked = state.config.allow_lan !== false;
      syncCustomTempsVisibility();
    }
    els.parentModal.classList.remove("hidden");
  });

  els.btnCloseParent.addEventListener("click", () => els.parentModal.classList.add("hidden"));

  els.btnSaveConfig.addEventListener("click", async () => {
    try {
      const payload = {
        language: state.lang,
        default_printer: state.printerId,
        long_print_warn_hours: Math.max(0, Number(els.cfgWarnHours.value) || 0),
        material_preset: els.cfgMaterial ? els.cfgMaterial.value : "pla",
        u1_bed_temp: els.cfgU1Bed ? Number(els.cfgU1Bed.value) || 60 : 60,
        u1_nozzle_temp: els.cfgU1Nozzle ? Number(els.cfgU1Nozzle.value) || 215 : 215,
        polaroid_bed_temp: els.cfgPolBed ? Number(els.cfgPolBed.value) || 55 : 55,
        polaroid_nozzle_temp: els.cfgPolNozzle ? Number(els.cfgPolNozzle.value) || 200 : 200,
        allow_lan: els.cfgAllowLan ? Boolean(els.cfgAllowLan.checked) : true,
        polaroid: {
          url: els.cfgPolaroidUrl.value.trim(),
          api_key: els.cfgPolaroidKey.value.trim(),
        },
        snapmaker_u1: {
          url: els.cfgU1Url.value.trim(),
          api_key: els.cfgU1Key.value.trim(),
        },
        watch_folders: els.cfgFolders.value
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await apiJson("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.config = res.config;
      if (state.lastSlice) renderResultCard(state.lastSlice);
      els.parentModal.classList.add("hidden");
      showToast(t("toastConfigSaved"));
      await Promise.all([refreshPrintersStatus(), refreshRecentFiles()]);
    } catch (err) {
      showToast(t("toastSaveErrPrefix") + err.message);
    }
  });

  els.btnDiscoverWifi.addEventListener("click", async () => {
    showToast(t("toastDiscovering"), 5000);
    els.btnDiscoverWifi.disabled = true;
    try {
      const res = await apiJson("/api/printers/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang: state.lang }),
      });
      state.config = res.config;
      state.printersStatus = res.printers || state.printersStatus;
      els.cfgPolaroidUrl.value = (res.config.polaroid && res.config.polaroid.url) || "";
      els.cfgU1Url.value = (res.config.snapmaker_u1 && res.config.snapmaker_u1.url) || "";
      updateStatusPill();
      renderLiveMonitor();
      const foundCount = Object.keys(res.discovered || {}).length;
      showToast(foundCount > 0 ? t("toastDiscovered") : t("toastDiscoverNone"), 4000);
    } catch (err) {
      showToast(t("toastOopsPrefix") + err.message);
    } finally {
      els.btnDiscoverWifi.disabled = false;
    }
  });

  els.btnOpenOrca.addEventListener("click", async () => {
    try {
      await apiJson("/api/open-orca", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model_path: state.loadedModel ? state.loadedModel.source_path : "",
        }),
      });
      els.parentModal.classList.add("hidden");
      showToast(t("toastOpeningOrca"));
    } catch (err) {
      showToast(err.message);
    }
  });
  // Barra rápida inferior para celulares (<= 768px)
  const mobTabBtns = Array.from(document.querySelectorAll("[data-mob-target]"));
  if (mobTabBtns.length) {
    const setActiveMobTab = (targetId) => {
      mobTabBtns.forEach((b) =>
        b.classList.toggle("active", b.dataset.mobTarget === targetId)
      );
    };
    mobTabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.mobTarget;
        setActiveMobTab(tid);
        const el = document.getElementById(tid);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    if ("IntersectionObserver" in window) {
      const ratios = new Map();
      const obs = new IntersectionObserver(
        (entries) => {
          if (window.innerWidth > 768) return;
          for (const e of entries) {
            if (e.target && e.target.id) {
              ratios.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
            }
          }
          let bestId = null;
          let bestRatio = 0;
          for (const id of ["panel-pick", "panel-stage", "panel-print"]) {
            const r = ratios.get(id) || 0;
            if (r > bestRatio) {
              bestRatio = r;
              bestId = id;
            }
          }
          if (bestId) setActiveMobTab(bestId);
        },
        { threshold: [0, 0.2, 0.4, 0.6, 0.8] }
      );
      ["panel-pick", "panel-stage", "panel-print"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) obs.observe(el);
      });
    }
  }
}

// =========================================================================
// Arranque
// =========================================================================
async function statusPollLoop() {
  const delay = state.liveModalOpen ? 3000 : 8000;
  setTimeout(async () => {
    await refreshPrintersStatus();
    statusPollLoop();
  }, delay);
}

async function boot() {
  initThree();
  bindEvents();
  await refreshConfig();
  await Promise.all([refreshRecentFiles(), refreshPrintersStatus(), refreshToyBox(false)]);
  statusPollLoop();
}

boot();

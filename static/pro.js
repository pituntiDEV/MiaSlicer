/**
 * MiaSlicer Pro / Avanzado (sección separada para no saturar la pantalla infantil de Mia):
 *  - Tab 1: Ingeniería 3D (7 creadores avanzados: ColorForge 4C, Flexi 3D, Engranajes/Bóveda,
 *           Lámpara 360°/Proyector Sombras, QR 3D/Onda de Voz con micrófono real, Rosca/Estuche, Gridfinity)
 *  - Tab 2: Slicer Pro (Auto-Orientación + Voladizos, Cortador 3D con Pines, Plato Multi-Objeto, Pausa por Capa M600/M25)
 *  - Tab 3: Taller y Cámara (Inventario de Carretes + Costo Real, Cámara en Vivo, Alertas Telegram/Web)
 */

import { createCadStudio } from "./cad_studio.js?v=37";
import { createSolidCraftStudio } from "./solidcraft_studio.js?v=37";

const PRO_MAKERS = [
  { id: "colorforge", ico: "🎨", en: "ColorForge 4C", es: "ColorForge 4C" },
  { id: "flexi", ico: "🐍", en: "Flexi 3D", es: "Flexi 3D" },
  { id: "gears_vault", ico: "⚙️", en: "Gears & Vault", es: "Engranajes/Bóveda" },
  { id: "lamp_shadow", ico: "💡", en: "Lamp 360° / Shadow", es: "Lámpara / Sombras" },
  { id: "qr_soundwave", ico: "📶", en: "3D QR & Voice", es: "QR 3D y Voz" },
  { id: "threaded_box", ico: "🔩", en: "Screw Jar / Case", es: "Frasco / Estuche" },
  { id: "gridfinity", ico: "📦", en: "Gridfinity Bin", es: "Organizador" },
];

export function createProLabController({
  apiJson,
  getLang,
  getPrinterId,
  getSpoolColors,
  getRecentFiles,
  getLoadedModel,
  setBusy,
  showToast,
  onModelLoaded,
  onSliceWithPauses,
  onPauseConfigChanged,
}) {
  const modal = document.getElementById("pro-modal");
  const btnClose = document.getElementById("btn-close-pro");
  const bodyEl = document.getElementById("pro-modal-body");
  const cadFullscreenRoot = document.getElementById("cad-fullscreen-root");
  const mainTabs = Array.from(document.querySelectorAll("[data-pro-section]"));

  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);

  // Estado persistente durante la sesión
  const ps = {
    section: "engineering", // "cad" (abre pantalla completa) | "engineering" | "slicer" | "workshop"
    maker: "colorforge",

    // 1. ColorForge
    cfTitle: "SUNSET",
    cfStyle: "frame",
    cfSize: 95,
    cfAutoSort: true,
    cfColors: ["#1E2238", "#7B2CBF", "#FF5D8F", "#FFFFFF"],
    cfImgUrl: null,

    // 2. Flexi
    fxShape: "dino",
    fxText: "MIA",
    fxSegs: 5,
    fxBase: "#2EC4B6",
    fxAcc: "#FF5D8F",
    fxTxt: "#FFFFFF",

    // 3. Gears / Vault
    gvMode: "planetary",
    gvCode: "MIA",
    gvCenter: "M",
    gvColors: ["#845EF7", "#FF5D8F", "#2EC4B6", "#FFB703"],

    // 4. Lamp 360 / Shadow
    lsMode: "cylinder_lamp",
    lsTitle: "MIA",
    lsHeight: 76,
    lsDiam: 62,
    lsBase: "#FFFFFF",
    lsAcc: "#845EF7",
    lsImgUrl: null,

    // 5. QR & Soundwave
    qsMode: "qr_wifi",
    qsSsid: "Casa_WiFi",
    qsPass: "",
    qsSec: "WPA",
    qsUrl: "https://github.com/pituntiDEV/MiaSlicer",
    qsTitle: "WI-FI",
    qsMount: "stand",
    qsColors: ["#FFFFFF", "#1E2238", "#845EF7", "#FF5D8F"],
    qsAmps: null,
    qsRecording: false,

    // 6. Threaded Jar / Slide Case
    tbMode: "screw_jar",
    tbDiam: 46,
    tbHeight: 44,
    tbLabel: "MIA",
    tbColors: ["#2EC4B6", "#FF5D8F", "#FFFFFF"],

    // 7. Gridfinity
    gfCols: 2,
    gfRows: 1,
    gfHeight: 42,
    gfDivX: 2,
    gfDivY: 1,
    gfLabel: "LAPICES",
    gfColors: ["#4EA8DE", "#FFFFFF", "#FF5D8F"],

    // Slicer Pro
    orientResult: null,
    splitAxis: "z",
    splitRatio: 50,
    splitPegs: true,
    splitPegDiam: 5.0,
    splitClearance: 0.35,
    splitOutput: "both_side_by_side",
    plateSelected: {}, // path -> { selected, scale_pct, copies }
    platePrinter: "snapmaker_u1",
    plateGap: 6,
    pauseEnabled: false,
    pauseMode: "color_change",
    pauseZ1: 2.8,
    pauseZ2: "",

    // Workshop Pro
    workshop: null,
    editSpoolId: null,
    camPrinter: "snapmaker_u1",
    camAuto: false,
  };

  let camTimer = null;
  let cadEngineMode = (() => {
    try {
      const saved = localStorage.getItem("miaslicer_cad_engine");
      return saved === "classic" ? "classic" : "solidcraft";
    } catch {
      return "solidcraft";
    }
  })();

  let scHostEl = null;
  let classicHostEl = null;

  function ensureCadHosts() {
    if (!cadFullscreenRoot) return;
    if (!scHostEl || scHostEl.parentElement !== cadFullscreenRoot) {
      scHostEl = cadFullscreenRoot.querySelector("#sc-fullscreen-host");
      if (!scHostEl) {
        scHostEl = document.createElement("div");
        scHostEl.id = "sc-fullscreen-host";
        scHostEl.className = "cad-engine-host hidden";
        cadFullscreenRoot.appendChild(scHostEl);
      }
    }
    if (!classicHostEl || classicHostEl.parentElement !== cadFullscreenRoot) {
      classicHostEl = cadFullscreenRoot.querySelector("#classic-cad-host");
      if (!classicHostEl) {
        classicHostEl = document.createElement("div");
        classicHostEl.id = "classic-cad-host";
        classicHostEl.className = "cad-engine-host hidden";
        cadFullscreenRoot.appendChild(classicHostEl);
      }
    }
  }

  function setCadEngineMode(mode) {
    cadEngineMode = mode === "classic" ? "classic" : "solidcraft";
    try {
      localStorage.setItem("miaslicer_cad_engine", cadEngineMode);
    } catch {
      // ignore storage failure
    }
  }

  const solidCraftStudio = createSolidCraftStudio({
    apiJson,
    getLang,
    getPrinterId,
    getSpoolColors,
    setBusy,
    showToast,
    onExitToMia: () => closeCadFullscreen(),
    onOpenProLab: () => {
      closeCadFullscreen();
      open("engineering");
    },
    onSwitchToClassic: () => {
      setCadEngineMode("classic");
      openCadFullscreen("classic");
    },
    onSendToMiaSlicer: async (summary) => {
      closeCadFullscreen();
      close();
      await onModelLoaded(summary);
    },
  });

  const cadStudio = createCadStudio({
    apiJson,
    getLang,
    getPrinterId,
    getSpoolColors,
    setBusy,
    showToast,
    onExitToMia: () => closeCadFullscreen(),
    onOpenProLab: () => {
      closeCadFullscreen();
      open("engineering");
    },
    onSwitchToSolidCraft: () => {
      setCadEngineMode("solidcraft");
      openCadFullscreen("solidcraft");
    },
    onSendToMiaSlicer: async (summary) => {
      closeCadFullscreen();
      close();
      await onModelLoaded(summary);
    },
  });

  function openCadFullscreen(engineOverride = null) {
    close();
    if (!cadFullscreenRoot) return;
    if (engineOverride === "solidcraft" || engineOverride === "classic") {
      setCadEngineMode(engineOverride);
    }
    ensureCadHosts();
    cadFullscreenRoot.classList.remove("hidden");
    document.body.classList.add("cad-fs-active");

    if (cadEngineMode === "classic") {
      solidCraftStudio.hide();
      scHostEl.classList.add("hidden");
      classicHostEl.classList.remove("hidden");
      cadStudio.mount(classicHostEl);
    } else {
      cadStudio.unmount();
      classicHostEl.classList.add("hidden");
      classicHostEl.innerHTML = "";
      scHostEl.classList.remove("hidden");
      solidCraftStudio.mount(scHostEl);
    }
  }

  function closeCadFullscreen() {
    cadStudio.unmount();
    solidCraftStudio.hide();
    if (classicHostEl) {
      classicHostEl.classList.add("hidden");
      classicHostEl.innerHTML = "";
    }
    if (scHostEl) {
      scHostEl.classList.add("hidden");
    }
    if (cadFullscreenRoot) {
      cadFullscreenRoot.classList.add("hidden");
    }
    document.body.classList.remove("cad-fs-active");
  }

  function stopCamTimer() {
    if (camTimer) {
      clearInterval(camTimer);
      camTimer = null;
    }
  }

  function getActivePauseConfig() {
    if (!ps.pauseEnabled) return { pause_heights_mm: [], pause_mode: ps.pauseMode };
    const zs = [];
    const z1 = parseFloat(ps.pauseZ1);
    const z2 = parseFloat(ps.pauseZ2);
    if (!Number.isNaN(z1) && z1 >= 0.4) zs.push(z1);
    if (!Number.isNaN(z2) && z2 >= 0.4) zs.push(z2);
    return { pause_heights_mm: zs, pause_mode: ps.pauseMode };
  }

  function notifyPauseChange() {
    if (onPauseConfigChanged) onPauseConfigChanged(getActivePauseConfig());
  }

  function syncSectionTabs() {
    mainTabs.forEach((btn) => {
      const sec = btn.dataset.proSection;
      btn.classList.toggle("active", sec === ps.section);
      if (sec === "cad") btn.textContent = L("📐 Diseño CAD 3D", "📐 CAD 3D Studio");
      if (sec === "engineering") btn.textContent = L("🛠️ Ingeniería 3D", "🛠️ 3D Engineering");
      if (sec === "slicer") btn.textContent = L("🧠 Slicer Pro", "🧠 Slicer Pro");
      if (sec === "workshop") btn.textContent = L("📊 Taller y Cámara", "📊 Workshop & Cam");
    });
    const titleEl = document.getElementById("pro-modal-title");
    if (titleEl) {
      titleEl.textContent = L("🔬 MiaSlicer Avanzado (Modo Pro)", "🔬 MiaSlicer Advanced (Pro Lab)");
    }
  }

  // =========================================================================
  // RENDERIZADO PRINCIPAL
  // =========================================================================
  function render() {
    stopCamTimer();
    cadStudio.unmount();
    syncSectionTabs();
    bodyEl.innerHTML = "";
    bodyEl.scrollTop = 0;

    if (ps.section === "cad") {
      openCadFullscreen();
      return;
    } else if (ps.section === "engineering") {
      renderEngineeringTab();
    } else if (ps.section === "slicer") {
      renderSlicerProTab();
    } else {
      renderWorkshopTab();
    }
  }

  // =========================================================================
  // TAB 1: INGENIERÍA 3D (7 Creadores Avanzados)
  // =========================================================================
  function colorRowHtml(list) {
    return `<div class="st-colors-row">${list
      .map(
        (c) => `<label class="st-color-pill">
          <input type="color" id="${c.id}" value="${c.val}" />
          <span>${c.label}</span>
        </label>`
      )
      .join("")}</div>`;
  }

  function renderEngineeringTab() {
    const navHtml = PRO_MAKERS.map(
      (m) => `<button type="button" class="pro-sub-pill ${ps.maker === m.id ? "active" : ""}" data-pmaker="${m.id}">
        <span>${m.ico}</span><strong>${isEs() ? m.es : m.en}</strong>
      </button>`
    ).join("");

    bodyEl.innerHTML = `
      <div class="pro-sub-nav">${navHtml}</div>
      <div id="pro-maker-form" class="pro-maker-form"></div>
      <div class="pro-action-bar">
        <button type="button" id="btn-pro-sync-u1" class="btn-sync-u1">
          ${L("🎨 Usar colores de mi U1", "🎨 Use my U1 spool colors")}
        </button>
        <button type="button" id="btn-pro-generate" class="btn-giant-go">
          ${L("✨ Generar en 3D y Cargar", "✨ Generate in 3D & Load")}
        </button>
      </div>
    `;

    bodyEl.querySelectorAll("[data-pmaker]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ps.maker = btn.dataset.pmaker;
        renderEngineeringTab();
      });
    });

    bodyEl.querySelector("#btn-pro-sync-u1").addEventListener("click", () => {
      const sp = getSpoolColors() || ["#E72F1D", "#8C9099", "#FFFFFF", "#E65100"];
      ps.cfColors = [...sp];
      ps.gvColors = [...sp];
      ps.qsColors = [sp[2] || "#FFFFFF", sp[0] || "#1E2238", sp[1] || "#845EF7", sp[3] || "#FF5D8F"];
      ps.fxBase = sp[0]; ps.fxAcc = sp[1]; ps.fxTxt = sp[2];
      ps.tbColors = [sp[0], sp[1], sp[2]];
      ps.gfColors = [sp[0], sp[2], sp[1]];
      renderMakerForm();
      showToast(L("🎨 Colores sincronizados con tu Snapmaker U1", "🎨 Synced with your Snapmaker U1 spools"), 2200);
    });

    bodyEl.querySelector("#btn-pro-generate").addEventListener("click", submitAdvancedMaker);
    renderMakerForm();
  }

  function readImageAsDataUrl(file, cb) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => cb(reader.result);
    reader.readAsDataURL(file);
  }

  function renderMakerForm() {
    const form = bodyEl.querySelector("#pro-maker-form");
    if (!form) return;
    const mk = ps.maker;

    if (mk === "colorforge") {
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "🎨 <strong>Mini ColorForge (4 Colores):</strong> Convierte cualquier foto en un cuadro en relieve de 12 capas translúcidas ordenadas de oscuro a claro para tu Snapmaker U1.",
            "🎨 <strong>Mini ColorForge (4 Colors):</strong> Turns any photo into a 12-layer translucent painted relief ordered dark-to-light for your Snapmaker U1."
          )}
        </div>
        <div class="st-upload-box">
          <label class="st-label">${L("📷 Sube tu foto o ilustración (o déjalo vacío para probar el paisaje de muestra)", "📷 Upload a photo/art (or leave empty to try the built-in sunset art)")}</label>
          <input id="pf-cf-file" type="file" accept="image/png,image/jpeg,image/webp" />
          ${ps.cfImgUrl ? `<img src="${ps.cfImgUrl}" class="st-upload-preview" alt="ColorForge" />` : ""}
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${L("✏️ Nombre del cuadro", "✏️ Artwork title")}</label>
            <input id="pf-cf-title" class="st-input" type="text" maxlength="14" value="${ps.cfTitle}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("📏 Tamaño:", "📏 Size:")} <strong id="pf-cf-sz-v">${ps.cfSize} mm</strong></label>
            <input id="pf-cf-sz" type="range" min="65" max="150" step="5" value="${ps.cfSize}" />
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${L("🖼️ Formato", "🖼️ Style")}</label>
          <div class="st-grid-3">
            <button type="button" class="st-card ${ps.cfStyle === "frame" ? "active" : ""}" data-cfst="frame"><span>🖼️</span><strong>${L("Cuadro", "Frame")}</strong></button>
            <button type="button" class="st-card ${ps.cfStyle === "stand" ? "active" : ""}" data-cfst="stand"><span>📐</span><strong>${L("Con Base", "Desk Stand")}</strong></button>
            <button type="button" class="st-card ${ps.cfStyle === "coaster" ? "active" : ""}" data-cfst="coaster"><span>⭕</span><strong>${L("Redondo", "Round")}</strong></button>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${L("🎨 4 Filamentos (de base oscura a brillos claros)", "🎨 4 Filaments (dark base to bright highlights)")}</label>
          ${colorRowHtml([
            { id: "pf-cf-c0", val: ps.cfColors[0], label: L("1. Sombras", "1. Shadows") },
            { id: "pf-cf-c1", val: ps.cfColors[1], label: L("2. Medio Osc.", "2. Mid-Dark") },
            { id: "pf-cf-c2", val: ps.cfColors[2], label: L("3. Medio Claro", "3. Mid-Light") },
            { id: "pf-cf-c3", val: ps.cfColors[3], label: L("4. Brillos", "4. Highlights") },
          ])}
        </div>
        <label class="st-check-row">
          <input id="pf-cf-sort" type="checkbox" ${ps.cfAutoSort ? "checked" : ""} />
          <span>${L("✨ Ordenar colores automáticamente de oscuro a claro", "✨ Auto-sort colors from darkest to brightest")}</span>
        </label>
      `;
      form.querySelector("#pf-cf-file").addEventListener("change", (e) => {
        readImageAsDataUrl(e.target.files[0], (u) => { ps.cfImgUrl = u; renderMakerForm(); });
      });
      form.querySelector("#pf-cf-title").addEventListener("input", (e) => (ps.cfTitle = e.target.value));
      form.querySelector("#pf-cf-sz").addEventListener("input", (e) => {
        ps.cfSize = Number(e.target.value);
        form.querySelector("#pf-cf-sz-v").textContent = `${ps.cfSize} mm`;
      });
      form.querySelectorAll("[data-cfst]").forEach((b) =>
        b.addEventListener("click", () => { ps.cfStyle = b.dataset.cfst; renderMakerForm(); })
      );
      [0, 1, 2, 3].forEach((i) => {
        form.querySelector(`#pf-cf-c${i}`).addEventListener("input", (e) => (ps.cfColors[i] = e.target.value));
      });
      form.querySelector("#pf-cf-sort").addEventListener("change", (e) => (ps.cfAutoSort = e.target.checked));
      return;
    }

    if (mk === "flexi") {
      const shapes = [
        { id: "dino", ico: "🦕", es: "Dino", en: "Dino" },
        { id: "cat", ico: "🐱", es: "Gatito", en: "Cat" },
        { id: "snake", ico: "🐍", es: "Serpiente", en: "Snake" },
        { id: "heart", ico: "💖", es: "Corazón", en: "Heart" },
        { id: "star", ico: "⭐", es: "Estrella", en: "Star" },
        { id: "name", ico: "🏷️", es: "Nombre", en: "Name Bar" },
      ];
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "🐍 <strong>Flexi Print-in-Place:</strong> Bisagras cautivas 3D con puente superior y lengüeta interior. ¡Imprime 100% plano sin soportes y sale articulado!",
            "🐍 <strong>Print-in-Place Flexi:</strong> Real captive 3D bridge-and-tongue hinges. Prints 100% flat with zero supports and flexes right off the bed!"
          )}
        </div>
        <div class="st-field">
          <label class="st-label">${L("🎨 Elige figura flexi", "🎨 Choose flexi shape")}</label>
          <div class="st-grid-3">
            ${shapes.map((s) => `<button type="button" class="st-card ${ps.fxShape === s.id ? "active" : ""}" data-fxsh="${s.id}"><span>${s.ico}</span><strong>${isEs() ? s.es : s.en}</strong></button>`).join("")}
          </div>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${L("✏️ Texto o nombre encima", "✏️ Embossed name/text")}</label>
            <input id="pf-fx-txt" class="st-input" type="text" maxlength="8" value="${ps.fxText}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("🔗 Eslabones articulados:", "🔗 Articulated segments:")} <strong id="pf-fx-sv">${ps.fxSegs}</strong></label>
            <input id="pf-fx-segs" type="range" min="3" max="7" step="1" value="${ps.fxSegs}" />
          </div>
        </div>
        ${colorRowHtml([
          { id: "pf-fx-c1", val: ps.fxBase, label: L("Color A", "Color A") },
          { id: "pf-fx-c2", val: ps.fxAcc, label: L("Color B (rayas)", "Color B (stripes)") },
          { id: "pf-fx-c3", val: ps.fxTxt, label: L("Letras/Ojos", "Text/Eyes") },
        ])}
      `;
      form.querySelectorAll("[data-fxsh]").forEach((b) =>
        b.addEventListener("click", () => { ps.fxShape = b.dataset.fxsh; renderMakerForm(); })
      );
      form.querySelector("#pf-fx-txt").addEventListener("input", (e) => (ps.fxText = e.target.value));
      form.querySelector("#pf-fx-segs").addEventListener("input", (e) => {
        ps.fxSegs = Number(e.target.value);
        form.querySelector("#pf-fx-sv").textContent = String(ps.fxSegs);
      });
      form.querySelector("#pf-fx-c1").addEventListener("input", (e) => (ps.fxBase = e.target.value));
      form.querySelector("#pf-fx-c2").addEventListener("input", (e) => (ps.fxAcc = e.target.value));
      form.querySelector("#pf-fx-c3").addEventListener("input", (e) => (ps.fxTxt = e.target.value));
      return;
    }

    if (mk === "gears_vault") {
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "⚙️ <strong>Mecánica Real Print-in-Place:</strong> Engranajes planetarios con dientes doble-helicoidales en V (no se salen!) o Bóveda secreta Cryptex con clave de 3 caracteres.",
            "⚙️ <strong>Real Print-in-Place Mechanics:</strong> Herringbone planetary gear fidget (captive gears!) or 3-ring Secret Combination Cryptex Vault."
          )}
        </div>
        <div class="st-grid-2">
          <button type="button" class="st-card ${ps.gvMode === "planetary" ? "active" : ""}" data-gvm="planetary">
            <span>⚙️</span><strong>${L("Engranajes Planetarios", "Planetary Gear Fidget")}</strong>
          </button>
          <button type="button" class="st-card ${ps.gvMode === "vault" ? "active" : ""}" data-gvm="vault">
            <span>🔐</span><strong>${L("Caja Fuerte con Clave", "3-Ring Secret Vault")}</strong>
          </button>
        </div>
        ${
          ps.gvMode === "vault"
            ? `<div class="st-field">
                <label class="st-label">${L("🔑 Clave secreta (3 letras A-H o 3 números 0-7, ej. MIA o 725)", "🔑 Secret code (3 letters or digits, e.g. MIA or 725)")}</label>
                <input id="pf-gv-code" class="st-input st-input-big" type="text" maxlength="3" value="${ps.gvCode}" />
              </div>`
            : `<div class="st-field">
                <label class="st-label">${L("✏️ Inicial en el engranaje central", "✏️ Initial on center sun gear")}</label>
                <input id="pf-gv-ctr" class="st-input st-input-big" type="text" maxlength="2" value="${ps.gvCenter}" />
              </div>`
        }
        ${colorRowHtml([
          { id: "pf-gv-c0", val: ps.gvColors[0], label: ps.gvMode === "vault" ? L("Tubo/Base", "Tube/Base") : L("Anillo Ext.", "Outer Ring") },
          { id: "pf-gv-c1", val: ps.gvColors[1], label: ps.gvMode === "vault" ? L("Anillo 1", "Ring 1") : L("Sol Central", "Sun Gear") },
          { id: "pf-gv-c2", val: ps.gvColors[2], label: ps.gvMode === "vault" ? L("Anillo 2", "Ring 2") : L("3 Planetas", "3 Planets") },
          { id: "pf-gv-c3", val: ps.gvColors[3], label: ps.gvMode === "vault" ? L("Anillo 3", "Ring 3") : L("Inicial", "Initial") },
        ])}
      `;
      form.querySelectorAll("[data-gvm]").forEach((b) =>
        b.addEventListener("click", () => { ps.gvMode = b.dataset.gvm; renderMakerForm(); })
      );
      const codeEl = form.querySelector("#pf-gv-code");
      if (codeEl) codeEl.addEventListener("input", (e) => (ps.gvCode = e.target.value));
      const ctrEl = form.querySelector("#pf-gv-ctr");
      if (ctrEl) ctrEl.addEventListener("input", (e) => (ps.gvCenter = e.target.value));
      [0, 1, 2, 3].forEach((i) => {
        form.querySelector(`#pf-gv-c${i}`).addEventListener("input", (e) => (ps.gvColors[i] = e.target.value));
      });
      return;
    }

    if (mk === "lamp_shadow") {
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "💡 <strong>Lámpara Litofanía 360° o Proyector de Sombras:</strong> Cilindro real con foto para velita LED (imprime en PLA blanco), o tubo proyector para linterna del celular con 3 discos.",
            "💡 <strong>360° Lithophane Lamp or Shadow Projector:</strong> Curved photo cylinder for LED tealight (best in white PLA), or phone-flashlight shadow projector with 3 discs."
          )}
        </div>
        <div class="st-grid-2">
          <button type="button" class="st-card ${ps.lsMode === "cylinder_lamp" ? "active" : ""}" data-lsm="cylinder_lamp">
            <span>🕯️</span><strong>${L("Lámpara 360° (Velita LED)", "360° Litho Lamp")}</strong>
          </button>
          <button type="button" class="st-card ${ps.lsMode === "shadow_projector" ? "active" : ""}" data-lsm="shadow_projector">
            <span>🔦</span><strong>${L("Proyector de Sombras", "Shadow Projector")}</strong>
          </button>
        </div>
        <div class="st-field">
          <label class="st-label">${L("✏️ Nombre / Texto", "✏️ Name / Text")}</label>
          <input id="pf-ls-title" class="st-input" type="text" maxlength="10" value="${ps.lsTitle}" />
        </div>
        ${
          ps.lsMode === "cylinder_lamp"
            ? `<div class="st-upload-box">
                <label class="st-label">${L("📷 Foto para envolver 360° (vacío = estrellas + nombre)", "📷 Photo to wrap 360° (empty = starry name pattern)")}</label>
                <input id="pf-ls-file" type="file" accept="image/png,image/jpeg,image/webp" />
                ${ps.lsImgUrl ? `<img src="${ps.lsImgUrl}" class="st-upload-preview" alt="Lamp" />` : ""}
              </div>
              <div class="st-grid-2">
                <div class="st-field">
                  <label class="st-label">${L("📏 Altura:", "📏 Height:")} <strong id="pf-ls-hv">${ps.lsHeight} mm</strong></label>
                  <input id="pf-ls-h" type="range" min="58" max="110" step="2" value="${ps.lsHeight}" />
                </div>
                <div class="st-field">
                  <label class="st-label">${L("⭕ Diámetro:", "⭕ Diameter:")} <strong id="pf-ls-dv">${ps.lsDiam} mm</strong></label>
                  <input id="pf-ls-d" type="range" min="48" max="82" step="2" value="${ps.lsDiam}" />
                </div>
              </div>`
            : colorRowHtml([
                { id: "pf-ls-c1", val: ps.lsBase === "#FFFFFF" ? "#1E2238" : ps.lsBase, label: L("Tubo/Discos (oscuro)", "Tube/Discs (dark)") },
                { id: "pf-ls-c2", val: ps.lsAcc, label: L("Aro Acento", "Accent Ring") },
              ])
        }
      `;
      form.querySelectorAll("[data-lsm]").forEach((b) =>
        b.addEventListener("click", () => {
          ps.lsMode = b.dataset.lsm;
          if (ps.lsMode === "shadow_projector" && ps.lsBase === "#FFFFFF") ps.lsBase = "#1E2238";
          if (ps.lsMode === "cylinder_lamp") ps.lsBase = "#FFFFFF";
          renderMakerForm();
        })
      );
      form.querySelector("#pf-ls-title").addEventListener("input", (e) => (ps.lsTitle = e.target.value));
      const fEl = form.querySelector("#pf-ls-file");
      if (fEl) fEl.addEventListener("change", (e) => readImageAsDataUrl(e.target.files[0], (u) => { ps.lsImgUrl = u; renderMakerForm(); }));
      const hEl = form.querySelector("#pf-ls-h");
      if (hEl) hEl.addEventListener("input", (e) => { ps.lsHeight = Number(e.target.value); form.querySelector("#pf-ls-hv").textContent = `${ps.lsHeight} mm`; });
      const dEl = form.querySelector("#pf-ls-d");
      if (dEl) dEl.addEventListener("input", (e) => { ps.lsDiam = Number(e.target.value); form.querySelector("#pf-ls-dv").textContent = `${ps.lsDiam} mm`; });
      const c1 = form.querySelector("#pf-ls-c1");
      if (c1) c1.addEventListener("input", (e) => (ps.lsBase = e.target.value));
      const c2 = form.querySelector("#pf-ls-c2");
      if (c2) c2.addEventListener("input", (e) => (ps.lsAcc = e.target.value));
      return;
    }

    if (mk === "qr_soundwave") {
      const waveBars = (ps.qsAmps || [0.25, 0.55, 0.85, 0.6, 0.95, 0.45, 0.78, 0.9, 0.5, 0.35, 0.7, 0.88, 0.4, 0.65, 0.3, 0.2]);
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "📶 <strong>Placa QR 3D Escaneable o Llavero de Onda de Voz:</strong> Imprime el QR del Wi-Fi de casa en 2-4 colores, o graba 3 segundos de tu voz real con el micrófono.",
            "📶 <strong>Scannable 3D QR Plaque or Voice Soundwave:</strong> Print your home Wi-Fi QR in 2-4 colors, or record 3 seconds of your real voice via microphone!"
          )}
        </div>
        <div class="st-grid-3">
          <button type="button" class="st-card ${ps.qsMode === "qr_wifi" ? "active" : ""}" data-qsm="qr_wifi"><span>📶</span><strong>${L("QR Wi-Fi", "Wi-Fi QR")}</strong></button>
          <button type="button" class="st-card ${ps.qsMode === "qr_url" ? "active" : ""}" data-qsm="qr_url"><span>🔗</span><strong>${L("QR Enlace", "Link QR")}</strong></button>
          <button type="button" class="st-card ${ps.qsMode === "soundwave" ? "active" : ""}" data-qsm="soundwave"><span>🎙️</span><strong>${L("Onda de Voz", "Voice Wave")}</strong></button>
        </div>
        ${
          ps.qsMode === "qr_wifi"
            ? `<div class="st-grid-2">
                <div class="st-field">
                  <label class="st-label">${L("📶 Nombre de red Wi-Fi (SSID)", "📶 Wi-Fi Name (SSID)")}</label>
                  <input id="pf-qs-ssid" class="st-input" type="text" maxlength="32" value="${ps.qsSsid}" />
                </div>
                <div class="st-field">
                  <label class="st-label">${L("🔑 Contraseña Wi-Fi", "🔑 Wi-Fi Password")}</label>
                  <input id="pf-qs-pass" class="st-input" type="text" maxlength="48" value="${ps.qsPass}" placeholder="••••••••" />
                </div>
              </div>
              <div class="st-field">
                <label class="st-label">${L("✏️ Título arriba de la placa", "✏️ Plaque Title")}</label>
                <input id="pf-qs-title" class="st-input" type="text" maxlength="14" value="${ps.qsTitle}" />
              </div>`
            : ps.qsMode === "qr_url"
            ? `<div class="st-field">
                <label class="st-label">${L("🔗 URL / Link (Spotify, web, etc.)", "🔗 URL / Link (Spotify, website, etc.)")}</label>
                <input id="pf-qs-url" class="st-input" type="text" maxlength="100" value="${ps.qsUrl}" />
              </div>
              <div class="st-field">
                <label class="st-label">${L("✏️ Título arriba", "✏️ Plaque Title")}</label>
                <input id="pf-qs-title" class="st-input" type="text" maxlength="14" value="${ps.qsTitle}" />
              </div>`
            : `<div class="st-field">
                <label class="st-label">${L("✏️ Frase grabada (ej. TE QUIERO PAPÁ)", "✏️ Caption (e.g. I LOVE YOU DAD)")}</label>
                <input id="pf-qs-title" class="st-input" type="text" maxlength="18" value="${ps.qsTitle === "WI-FI" ? "TE QUIERO" : ps.qsTitle}" />
              </div>
              <div class="pro-voice-box">
                <button type="button" id="btn-pro-rec-voice" class="btn-pro-rec ${ps.qsRecording ? "recording" : ""}">
                  ${ps.qsRecording ? L("🔴 Grabando 3 segundos...", "🔴 Recording 3 seconds...") : L("🎙️ Grabar 3 segundos de voz real", "🎙️ Record 3-Second Real Voice")}
                </button>
                <div class="pro-wave-preview">
                  ${waveBars.map((v) => `<span style="height:${Math.max(14, Math.round(v * 100))}%"></span>`).join("")}
                </div>
                <small>${ps.qsAmps ? L("✅ ¡Onda real capturada! Lista para imprimir en 3D.", "✅ Real voice wave captured! Ready to print in 3D.") : L("💡 Si no usas micrófono, generará una onda bonita a partir de tu frase.", "💡 Without mic, a smooth wave is generated from your caption.")}</small>
              </div>`
        }
        <div class="st-field">
          <label class="st-label">${L("📍 Formato", "📍 Mount style")}</label>
          <div class="st-grid-3">
            <button type="button" class="st-card ${ps.qsMount === "stand" ? "active" : ""}" data-qsmt="stand"><span>📐</span><strong>${L("Base Mesa", "Desk Stand")}</strong></button>
            <button type="button" class="st-card ${ps.qsMount === "magnet" ? "active" : ""}" data-qsmt="magnet"><span>🧲</span><strong>${L("Imán Refri", "Magnet")}</strong></button>
            <button type="button" class="st-card ${ps.qsMount === "keychain" ? "active" : ""}" data-qsmt="keychain"><span>🏷️</span><strong>${L("Llavero", "Keychain")}</strong></button>
          </div>
        </div>
        ${colorRowHtml([
          { id: "pf-qs-c0", val: ps.qsColors[0], label: L("Base Clara", "Light Base") },
          { id: "pf-qs-c1", val: ps.qsColors[1], label: ps.qsMode === "soundwave" ? L("Onda 3D", "3D Wave") : L("QR Oscuro", "Dark QR") },
          { id: "pf-qs-c2", val: ps.qsColors[2], label: L("Marco", "Rim") },
          { id: "pf-qs-c3", val: ps.qsColors[3], label: L("Texto", "Text") },
        ])}
      `;
      form.querySelectorAll("[data-qsm]").forEach((b) =>
        b.addEventListener("click", () => {
          ps.qsMode = b.dataset.qsm;
          if (ps.qsMode === "soundwave" && ps.qsTitle === "WI-FI") ps.qsTitle = L("TE QUIERO", "I LOVE YOU");
          if (ps.qsMode === "qr_wifi" && ps.qsTitle !== "WI-FI") ps.qsTitle = "WI-FI";
          if (ps.qsMode === "soundwave") ps.qsMount = "keychain";
          renderMakerForm();
        })
      );
      form.querySelectorAll("[data-qsmt]").forEach((b) =>
        b.addEventListener("click", () => { ps.qsMount = b.dataset.qsmt; renderMakerForm(); })
      );
      const sEl = form.querySelector("#pf-qs-ssid");
      if (sEl) sEl.addEventListener("input", (e) => (ps.qsSsid = e.target.value));
      const pEl = form.querySelector("#pf-qs-pass");
      if (pEl) pEl.addEventListener("input", (e) => (ps.qsPass = e.target.value));
      const uEl = form.querySelector("#pf-qs-url");
      if (uEl) uEl.addEventListener("input", (e) => (ps.qsUrl = e.target.value));
      const tEl = form.querySelector("#pf-qs-title");
      if (tEl) tEl.addEventListener("input", (e) => (ps.qsTitle = e.target.value));
      [0, 1, 2, 3].forEach((i) => {
        form.querySelector(`#pf-qs-c${i}`).addEventListener("input", (e) => (ps.qsColors[i] = e.target.value));
      });
      const recBtn = form.querySelector("#btn-pro-rec-voice");
      if (recBtn) recBtn.addEventListener("click", recordVoice3Seconds);
      return;
    }

    if (mk === "threaded_box") {
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "🔩 <strong>Frasco con Rosca Real o Estuche Deslizante:</strong> Rosca helicoidal 3D funcional con tapa estriada, o estuche con rieles cola de milano sin soportes.",
            "🔩 <strong>Helical Screw-Top Jar or Dovetail Slide Case:</strong> Real 3D helical threads with knurled lid, or dovetail sliding-lid case (zero supports)."
          )}
        </div>
        <div class="st-grid-2">
          <button type="button" class="st-card ${ps.tbMode === "screw_jar" ? "active" : ""}" data-tbm="screw_jar"><span>🫙</span><strong>${L("Frasco con Rosca", "Screw-Top Jar")}</strong></button>
          <button type="button" class="st-card ${ps.tbMode === "slide_case" ? "active" : ""}" data-tbm="slide_case"><span>📦</span><strong>${L("Estuche Deslizante", "Slide-Lid Case")}</strong></button>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${L("📏 Diámetro / Ancho:", "📏 Diameter / Width:")} <strong id="pf-tb-dv">${ps.tbDiam} mm</strong></label>
            <input id="pf-tb-d" type="range" min="34" max="66" step="2" value="${ps.tbDiam}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("📐 Altura:", "📐 Height:")} <strong id="pf-tb-hv">${ps.tbHeight} mm</strong></label>
            <input id="pf-tb-h" type="range" min="26" max="76" step="2" value="${ps.tbHeight}" />
          </div>
        </div>
        ${
          ps.tbMode === "slide_case"
            ? `<div class="st-field">
                <label class="st-label">${L("✏️ Etiqueta en la tapa", "✏️ Lid label")}</label>
                <input id="pf-tb-lbl" class="st-input" type="text" maxlength="12" value="${ps.tbLabel}" />
              </div>`
            : ""
        }
        ${colorRowHtml([
          { id: "pf-tb-c0", val: ps.tbColors[0], label: L("Cuerpo", "Body") },
          { id: "pf-tb-c1", val: ps.tbColors[1], label: L("Tapa", "Lid") },
          ...(ps.tbMode === "slide_case" ? [{ id: "pf-tb-c2", val: ps.tbColors[2], label: L("Letras", "Text") }] : []),
        ])}
      `;
      form.querySelectorAll("[data-tbm]").forEach((b) =>
        b.addEventListener("click", () => { ps.tbMode = b.dataset.tbm; renderMakerForm(); })
      );
      form.querySelector("#pf-tb-d").addEventListener("input", (e) => { ps.tbDiam = Number(e.target.value); form.querySelector("#pf-tb-dv").textContent = `${ps.tbDiam} mm`; });
      form.querySelector("#pf-tb-h").addEventListener("input", (e) => { ps.tbHeight = Number(e.target.value); form.querySelector("#pf-tb-hv").textContent = `${ps.tbHeight} mm`; });
      const lEl = form.querySelector("#pf-tb-lbl");
      if (lEl) lEl.addEventListener("input", (e) => (ps.tbLabel = e.target.value));
      form.querySelector("#pf-tb-c0").addEventListener("input", (e) => (ps.tbColors[0] = e.target.value));
      form.querySelector("#pf-tb-c1").addEventListener("input", (e) => (ps.tbColors[1] = e.target.value));
      const c2 = form.querySelector("#pf-tb-c2");
      if (c2) c2.addEventListener("input", (e) => (ps.tbColors[2] = e.target.value));
      return;
    }

    if (mk === "gridfinity") {
      form.innerHTML = `
        <div class="pro-desc-banner">
          ${L(
            "📦 <strong>Organizador Modular estilo Gridfinity (42×42 mm):</strong> Base apilable, divisiones internas personalizables y pestaña de etiqueta multicolor al frente.",
            "📦 <strong>Gridfinity-Style Modular Organizer (42×42 mm):</strong> Stackable grid base, custom internal dividers, and raised multicolor front label tab."
          )}
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${L("↔️ Unidades X (42mm c/u):", "↔️ Columns (42mm ea):")} <strong id="pf-gf-cv">${ps.gfCols}</strong></label>
            <input id="pf-gf-c" type="range" min="1" max="4" step="1" value="${ps.gfCols}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("↕️ Unidades Y:", "↕️ Rows:")} <strong id="pf-gf-rv">${ps.gfRows}</strong></label>
            <input id="pf-gf-r" type="range" min="1" max="3" step="1" value="${ps.gfRows}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("📐 Altura:", "📐 Height:")} <strong id="pf-gf-hv">${ps.gfHeight} mm</strong></label>
            <input id="pf-gf-h" type="range" min="21" max="77" step="7" value="${ps.gfHeight}" />
          </div>
          <div class="st-field">
            <label class="st-label">${L("🧩 Compartimentos X × Y:", "🧩 Compartments X × Y:")} <strong id="pf-gf-dv">${ps.gfDivX}×${ps.gfDivY}</strong></label>
            <div style="display:flex;gap:6px">
              <input id="pf-gf-dx" type="range" min="1" max="4" step="1" value="${ps.gfDivX}" style="flex:1" />
              <input id="pf-gf-dy" type="range" min="1" max="3" step="1" value="${ps.gfDivY}" style="flex:1" />
            </div>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${L("🏷️ Etiqueta frontal (ej. LAPICES, TORNILLOS, USB)", "🏷️ Front Label (e.g. PENCILS, SCREWS, USB)")}</label>
          <input id="pf-gf-lbl" class="st-input" type="text" maxlength="14" value="${ps.gfLabel}" />
        </div>
        ${colorRowHtml([
          { id: "pf-gf-c0", val: ps.gfColors[0], label: L("Caja", "Bin") },
          { id: "pf-gf-c1", val: ps.gfColors[1], label: L("Pestaña Etiqueta", "Label Tab") },
          { id: "pf-gf-c2", val: ps.gfColors[2], label: L("Letras", "Letters") },
        ])}
      `;
      form.querySelector("#pf-gf-c").addEventListener("input", (e) => { ps.gfCols = Number(e.target.value); form.querySelector("#pf-gf-cv").textContent = String(ps.gfCols); });
      form.querySelector("#pf-gf-r").addEventListener("input", (e) => { ps.gfRows = Number(e.target.value); form.querySelector("#pf-gf-rv").textContent = String(ps.gfRows); });
      form.querySelector("#pf-gf-h").addEventListener("input", (e) => { ps.gfHeight = Number(e.target.value); form.querySelector("#pf-gf-hv").textContent = `${ps.gfHeight} mm`; });
      form.querySelector("#pf-gf-dx").addEventListener("input", (e) => { ps.gfDivX = Number(e.target.value); form.querySelector("#pf-gf-dv").textContent = `${ps.gfDivX}×${ps.gfDivY}`; });
      form.querySelector("#pf-gf-dy").addEventListener("input", (e) => { ps.gfDivY = Number(e.target.value); form.querySelector("#pf-gf-dv").textContent = `${ps.gfDivX}×${ps.gfDivY}`; });
      form.querySelector("#pf-gf-lbl").addEventListener("input", (e) => (ps.gfLabel = e.target.value));
      [0, 1, 2].forEach((i) => form.querySelector(`#pf-gf-c${i}`).addEventListener("input", (e) => (ps.gfColors[i] = e.target.value)));
    }
  }

  async function recordVoice3Seconds() {
    if (ps.qsRecording) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast(L("⚠️ El navegador requiere localhost/HTTPS para usar el micrófono. Se usará onda automática.", "⚠️ Browser needs localhost/HTTPS for mic. Automatic wave will be used."), 4200);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ps.qsRecording = true;
      renderMakerForm();
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const samples = [];
      const iv = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = Math.abs(buf[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        samples.push(peak);
      }, 95);
      setTimeout(() => {
        clearInterval(iv);
        stream.getTracks().forEach((tr) => tr.stop());
        ctx.close().catch(() => {});
        const maxP = Math.max(0.08, ...samples);
        ps.qsAmps = samples.slice(0, 32).map((v) => Math.max(0.12, Math.min(1.0, v / maxP)));
        ps.qsRecording = false;
        renderMakerForm();
        showToast(L("🎙️ ¡Voz grabada! Ahora pulsa Generar en 3D.", "🎙️ Voice recorded! Click Generate in 3D."), 3000);
      }, 3000);
    } catch (err) {
      ps.qsRecording = false;
      renderMakerForm();
      showToast(L("⚠️ No se pudo abrir el micrófono: ", "⚠️ Could not access mic: ") + err.message, 4000);
    }
  }

  async function submitAdvancedMaker() {
    const mk = ps.maker;
    const base = { kind: mk, printer_id: getPrinterId(), lang: getLang() };
    let payload = base;
    if (mk === "colorforge") {
      payload = { ...base, image_b64: ps.cfImgUrl, title: ps.cfTitle, style: ps.cfStyle, size_mm: ps.cfSize, colors: ps.cfColors, auto_sort: ps.cfAutoSort };
    } else if (mk === "flexi") {
      payload = { ...base, shape: ps.fxShape, text: ps.fxText, segments: ps.fxSegs, base_color: ps.fxBase, accent_color: ps.fxAcc, text_color: ps.fxTxt };
    } else if (mk === "gears_vault") {
      payload = { ...base, mode: ps.gvMode, code: ps.gvCode, center_text: ps.gvCenter, colors: ps.gvColors };
    } else if (mk === "lamp_shadow") {
      payload = { ...base, mode: ps.lsMode, image_b64: ps.lsImgUrl, title: ps.lsTitle, height_mm: ps.lsHeight, diameter_mm: ps.lsDiam, base_color: ps.lsBase, accent_color: ps.lsAcc };
    } else if (mk === "qr_soundwave") {
      payload = { ...base, mode: ps.qsMode, wifi_ssid: ps.qsSsid, wifi_pass: ps.qsPass, wifi_sec: ps.qsSec, qr_url: ps.qsUrl, title: ps.qsTitle, mount: ps.qsMount, amplitudes: ps.qsAmps, colors: ps.qsColors };
    } else if (mk === "threaded_box") {
      payload = { ...base, mode: ps.tbMode, diameter_mm: ps.tbDiam, height_mm: ps.tbHeight, label: ps.tbLabel, colors: ps.tbColors };
    } else if (mk === "gridfinity") {
      payload = { ...base, cols: ps.gfCols, rows: ps.gfRows, height_mm: ps.gfHeight, dividers_x: ps.gfDivX, dividers_y: ps.gfDivY, label: ps.gfLabel, colors: ps.gfColors };
    }

    modal.classList.add("hidden");
    setBusy(true, L("⚙️ Generando ingeniería 3D...", "⚙️ Building 3D engineering model..."), L("Creando malla cerrada multicolor...", "Building watertight multicolor mesh..."));
    try {
      const summary = await apiJson("/api/pro/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await onModelLoaded(summary);
      showToast(L(`✨ ¡Listo! ${summary.display_name} cargado en 3D`, `✨ Ready! ${summary.display_name} loaded in 3D`), 3600);
    } catch (err) {
      modal.classList.remove("hidden");
      showToast("⚠️ " + err.message, 4500);
    } finally {
      setBusy(false);
    }
  }

  // =========================================================================
  // TAB 2: SLICER PRO (Auto-Orient, Split & Join, Smart Plate, Layer Pause)
  // =========================================================================
  function renderSlicerProTab() {
    const loaded = getLoadedModel();
    const recent = getRecentFiles() || [];
    const loadedName = loaded ? loaded.display_name : L("Ningún modelo cargado aún", "No model loaded yet");
    const loadedH = loaded && loaded.transform && loaded.transform.size_cm ? (loaded.transform.size_cm[2] * 10).toFixed(1) : "--";

    const orientHtml = ps.orientResult
      ? (() => {
          const r = ps.orientResult;
          const cur = r.current;
          const best = r.best;
          return `
            <div class="pro-orient-box">
              <div class="pro-orient-stat">
                <span>${L("Voladizos actuales:", "Current overhangs:")}</span>
                <strong style="color:${cur.needs_supports ? "#d9480f" : "#12b886"}">${cur.overhang_pct}% (${cur.overhang_mm2} mm²)</strong>
              </div>
              <div class="pro-orient-stat">
                <span>${L("Contacto con cama:", "Bed contact area:")}</span>
                <strong>${cur.contact_mm2} mm²</strong>
              </div>
              <div class="pro-orient-stat">
                <span>${L("Soportes recomendados:", "Recommended supports:")}</span>
                <strong>${r.recommended_supports === "tree" ? L("🌳 Sí (Árbol)", "🌳 Yes (Tree)") : L("🚫 No necesita", "🚫 None needed")}</strong>
              </div>
              ${
                r.already_optimal
                  ? `<div class="pro-ok-pill">${L("✅ ¡Ya está en la mejor orientación posible!", "✅ Already in the optimal orientation!")}</div>`
                  : `<div class="pro-rec-box">
                      <div>${L("✨ Mejor cara:", "✨ Best face:")} <strong>${isEs() ? best.label_es : best.label_en}</strong> (${best.overhang_pct}% ${L("voladizos", "overhangs")}${r.overhang_reduction_pct > 0 ? `, -${r.overhang_reduction_pct}%` : ""})</div>
                      <button type="button" id="btn-pro-apply-orient" class="btn-confirm-go" style="margin-top:8px;width:100%">
                        ${L("✨ Acomodar en la mejor cara ahora", "✨ Apply Best Orientation Now")}
                      </button>
                    </div>`
              }
            </div>
          `;
        })()
      : "";

    const plateRows = recent.slice(0, 12).map((item) => {
      const sel = ps.plateSelected[item.path] || { selected: false, scale_pct: 100, copies: 1 };
      return `
        <div class="pro-plate-item ${sel.selected ? "active" : ""}">
          <label class="pro-plate-chk">
            <input type="checkbox" data-pl-chk="${encodeURIComponent(item.path)}" ${sel.selected ? "checked" : ""} />
            <span title="${item.filename}">${item.display_name}</span>
          </label>
          <div class="pro-plate-mini">
            <input type="number" min="30" max="180" step="10" value="${sel.scale_pct}" data-pl-sc="${encodeURIComponent(item.path)}" title="Scale %" />%
            ×<input type="number" min="1" max="4" step="1" value="${sel.copies}" data-pl-cp="${encodeURIComponent(item.path)}" title="Copies" />
          </div>
        </div>
      `;
    }).join("");

    const estLayer1 = !Number.isNaN(parseFloat(ps.pauseZ1)) ? Math.max(1, Math.round(parseFloat(ps.pauseZ1) / 0.2)) : "--";

    bodyEl.innerHTML = `
      <div class="pro-cards-stack">
        <!-- 1. AUTO-ORIENT & OVERHANG SCANNER -->
        <section class="pro-card">
          <h3>🧠 ${L("Auto-Orientación + Escáner de Voladizos", "Smart Auto-Orient + Overhang Scanner")}</h3>
          <p class="pro-card-sub">${L("Modelo activo:", "Active model:")} <strong>${loadedName}</strong> (${L("Altura", "Height")}: ${loadedH} mm)</p>
          <button type="button" id="btn-pro-analyze" class="btn-soft-action" ${loaded ? "" : "disabled"} style="width:100%">
            🔍 ${L("Analizar 6 caras y voladizos", "Scan 6 faces & overhangs")}
          </button>
          ${orientHtml}
        </section>

        <!-- 2. 3D SPLIT & JOIN WITH PEGS -->
        <section class="pro-card">
          <h3>✂️ ${L("Cortador 3D con Pines de Encaje (Split & Join)", "3D Splitter with Alignment Pegs")}</h3>
          <p class="pro-card-sub">${L("Divide piezas grandes en 2 mitades cerradas con pines y huecos calibrados.", "Split tall/large models into 2 watertight halves with pegs & sockets.")}</p>
          <div class="st-grid-3" style="margin-bottom:8px">
            <button type="button" class="st-card ${ps.splitAxis === "z" ? "active" : ""}" data-spax="z"><span>↕️</span><strong>${L("Horizontal (Z)", "Horizontal (Z)")}</strong></button>
            <button type="button" class="st-card ${ps.splitAxis === "x" ? "active" : ""}" data-spax="x"><span>↔️</span><strong>${L("Vertical (X)", "Vertical (X)")}</strong></button>
            <button type="button" class="st-card ${ps.splitAxis === "y" ? "active" : ""}" data-spax="y"><span>↗️</span><strong>${L("Vertical (Y)", "Vertical (Y)")}</strong></button>
          </div>
          <div class="st-field">
            <label class="st-label">${L("📍 Posición del corte:", "📍 Cut position:")} <strong id="pro-sp-rv">${ps.splitRatio}%</strong></label>
            <input id="pro-sp-ratio" type="range" min="20" max="80" step="2" value="${ps.splitRatio}" />
          </div>
          <label class="st-check-row" style="margin:8px 0">
            <input id="pro-sp-pegs" type="checkbox" ${ps.splitPegs ? "checked" : ""} />
            <span>${L("📌 Agregar pines y huecos de encaje automáticos (5 mm)", "📌 Add automatic alignment pegs & sockets (5 mm)")}</span>
          </label>
          <div class="st-grid-3" style="margin-bottom:8px">
            <button type="button" class="st-card ${ps.splitOutput === "both_side_by_side" ? "active" : ""}" data-spout="both_side_by_side"><span>🧩</span><strong>${L("Ambas A+B", "Both A+B")}</strong></button>
            <button type="button" class="st-card ${ps.splitOutput === "part_a" ? "active" : ""}" data-spout="part_a"><span>🅰️</span><strong>${L("Solo Parte A", "Part A Only")}</strong></button>
            <button type="button" class="st-card ${ps.splitOutput === "part_b" ? "active" : ""}" data-spout="part_b"><span>🅱️</span><strong>${L("Solo Parte B", "Part B Only")}</strong></button>
          </div>
          <button type="button" id="btn-pro-split" class="btn-confirm-go" ${loaded ? "" : "disabled"} style="width:100%">
            ✂️ ${L("Dividir modelo y cargar en 3D", "Split model & load in 3D")}
          </button>
        </section>

        <!-- 3. MULTI-OBJECT SMART PLATE -->
        <section class="pro-card">
          <h3>🧱 ${L("Plato Inteligente Multi-Objeto (Auto-Packing)", "Multi-Object Smart Plate (Auto-Packing)")}</h3>
          <p class="pro-card-sub">${L("Selecciona 2 o más modelos recientes para acomodarlos juntos en una sola impresión y ahorrar purga.", "Pick 2+ recent models to auto-pack onto one bed and save multicolor purge.")}</p>
          <div class="st-grid-2" style="margin-bottom:8px">
            <button type="button" class="st-card ${ps.platePrinter === "snapmaker_u1" ? "active" : ""}" data-plpr="snapmaker_u1"><span>🔵</span><strong>Snapmaker U1 (27 cm)</strong></button>
            <button type="button" class="st-card ${ps.platePrinter === "polaroid" ? "active" : ""}" data-plpr="polaroid"><span>🟡</span><strong>Polaroid (12 cm)</strong></button>
          </div>
          <div class="pro-plate-list">${plateRows || `<div class="empty-mini">${L("No hay archivos recientes todavía.", "No recent files found yet.")}</div>`}</div>
          <button type="button" id="btn-pro-plate" class="btn-confirm-go" style="width:100%;margin-top:8px">
            🧱 ${L("Empaquetar seleccionados en 1 cama", "Auto-pack selected onto 1 bed")}
          </button>
        </section>

        <!-- 4. LAYER PAUSE (M600 / M25 / PAUSE) -->
        <section class="pro-card">
          <h3>⏸️ ${L("Pausa por Capa (Bicolor en Polaroid / Imanes Ocultos)", "Layer Pause (2-Color Polaroid / Embedded Magnets)")}</h3>
          <p class="pro-card-sub">${L("Inyecta M600 / M25 / PAUSE en el G-code exacto para cambiar filamento a mano o meter imanes dentro de la pieza.", "Injects M600 / M25 / PAUSE into the G-code to swap filament mid-print or drop magnets inside.")}</p>
          <label class="st-check-row" style="margin-bottom:8px">
            <input id="pro-ps-en" type="checkbox" ${ps.pauseEnabled ? "checked" : ""} />
            <span>${L("✅ Activar pausa automática al laminar", "✅ Enable automatic layer pause when slicing")}</span>
          </label>
          <div class="st-grid-2" style="margin-bottom:8px">
            <button type="button" class="st-card ${ps.pauseMode === "color_change" ? "active" : ""}" data-psmd="color_change"><span>🎨</span><strong>${L("Cambio de Color (M600)", "Color Change (M600)")}</strong></button>
            <button type="button" class="st-card ${ps.pauseMode === "magnet_pause" ? "active" : ""}" data-psmd="magnet_pause"><span>🧲</span><strong>${L("Meter Imán (M25/Park)", "Insert Magnet (M25)")}</strong></button>
          </div>
          <div class="st-grid-2">
            <div class="st-field">
              <label class="st-label">${L("Altura pausa 1 (mm)", "Pause 1 height (mm)")} · <small>~L${estLayer1}</small></label>
              <input id="pro-ps-z1" class="st-input" type="number" min="0.4" max="240" step="0.2" value="${ps.pauseZ1}" />
            </div>
            <div class="st-field">
              <label class="st-label">${L("Altura pausa 2 (opcional)", "Pause 2 height (optional)")}</label>
              <input id="pro-ps-z2" class="st-input" type="number" min="0.4" max="240" step="0.2" value="${ps.pauseZ2}" placeholder="--" />
            </div>
          </div>
          <button type="button" id="btn-pro-slice-pause" class="btn-giant-go" ${loaded ? "" : "disabled"} style="margin-top:10px">
            🚀 ${L("Laminar ahora con pausa inyectada", "Slice now with injected pause")}
          </button>
        </section>
      </div>
    `;

    // Eventos Slicer Pro
    const btnAn = bodyEl.querySelector("#btn-pro-analyze");
    if (btnAn) {
      btnAn.addEventListener("click", async () => {
        btnAn.disabled = true;
        try {
          ps.orientResult = await apiJson("/api/pro/analyze-orientation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lang: getLang() }),
          });
          renderSlicerProTab();
        } catch (err) {
          showToast("⚠️ " + err.message, 4000);
          btnAn.disabled = false;
        }
      });
    }

    const btnAp = bodyEl.querySelector("#btn-pro-apply-orient");
    if (btnAp && ps.orientResult) {
      btnAp.addEventListener("click", async () => {
        modal.classList.add("hidden");
        setBusy(true, L("🧠 Acomodando mejor cara...", "🧠 Applying optimal orientation..."), L("Rotando y apoyando sobre la cama...", "Rotating and grounding on bed..."));
        try {
          const summary = await apiJson("/api/pro/apply-orientation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orientation_id: ps.orientResult.best.id,
              printer_id: getPrinterId(),
              lang: getLang(),
            }),
          });
          ps.orientResult = null;
          await onModelLoaded(summary);
          showToast(L("✅ ¡Modelo reorientado para mejor impresión!", "✅ Model reoriented for optimal print!"), 3500);
        } catch (err) {
          modal.classList.remove("hidden");
          showToast("⚠️ " + err.message, 4000);
        } finally {
          setBusy(false);
        }
      });
    }

    bodyEl.querySelectorAll("[data-spax]").forEach((b) =>
      b.addEventListener("click", () => { ps.splitAxis = b.dataset.spax; renderSlicerProTab(); })
    );
    bodyEl.querySelectorAll("[data-spout]").forEach((b) =>
      b.addEventListener("click", () => { ps.splitOutput = b.dataset.spout; renderSlicerProTab(); })
    );
    bodyEl.querySelector("#pro-sp-ratio").addEventListener("input", (e) => {
      ps.splitRatio = Number(e.target.value);
      bodyEl.querySelector("#pro-sp-rv").textContent = `${ps.splitRatio}%`;
    });
    bodyEl.querySelector("#pro-sp-pegs").addEventListener("change", (e) => (ps.splitPegs = e.target.checked));

    const btnSp = bodyEl.querySelector("#btn-pro-split");
    if (btnSp) {
      btnSp.addEventListener("click", async () => {
        modal.classList.add("hidden");
        setBusy(true, L("✂️ Cortando modelo 3D...", "✂️ Splitting 3D model..."), L("Sellando tapas y generando pines de encaje...", "Capping cut faces & alignment pegs..."));
        try {
          const summary = await apiJson("/api/pro/split-model", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              axis: ps.splitAxis,
              ratio: ps.splitRatio / 100.0,
              add_pegs: ps.splitPegs,
              peg_diam_mm: ps.splitPegDiam,
              clearance_mm: ps.splitClearance,
              output_mode: ps.splitOutput,
              printer_id: getPrinterId(),
              lang: getLang(),
            }),
          });
          await onModelLoaded(summary);
          showToast(
            L(`✂️ ¡Dividido con ${summary.pegs_added || 0} pines de encaje!`, `✂️ Split complete with ${summary.pegs_added || 0} alignment pegs!`),
            3800
          );
        } catch (err) {
          modal.classList.remove("hidden");
          showToast("⚠️ " + err.message, 4500);
        } finally {
          setBusy(false);
        }
      });
    }

    bodyEl.querySelectorAll("[data-plpr]").forEach((b) =>
      b.addEventListener("click", () => { ps.platePrinter = b.dataset.plpr; renderSlicerProTab(); })
    );
    bodyEl.querySelectorAll("[data-pl-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const path = decodeURIComponent(chk.dataset.plChk);
        ps.plateSelected[path] = { ...(ps.plateSelected[path] || { scale_pct: 100, copies: 1 }), selected: chk.checked };
        chk.closest(".pro-plate-item").classList.toggle("active", chk.checked);
      });
    });
    bodyEl.querySelectorAll("[data-pl-sc]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const path = decodeURIComponent(inp.dataset.plSc);
        ps.plateSelected[path] = { ...(ps.plateSelected[path] || { selected: true, copies: 1 }), scale_pct: Number(inp.value) || 100 };
      });
    });
    bodyEl.querySelectorAll("[data-pl-cp]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const path = decodeURIComponent(inp.dataset.plCp);
        ps.plateSelected[path] = { ...(ps.plateSelected[path] || { selected: true, scale_pct: 100 }), copies: Number(inp.value) || 1 };
      });
    });

    bodyEl.querySelector("#btn-pro-plate").addEventListener("click", async () => {
      const items = Object.entries(ps.plateSelected)
        .filter(([, v]) => v && v.selected)
        .map(([path, v]) => ({ path, scale_pct: v.scale_pct || 100, copies: v.copies || 1 }));
      if (items.length < 1) {
        showToast(L("Marca al menos 1 o 2 modelos de la lista.", "Check at least 1 or 2 models first."), 3000);
        return;
      }
      modal.classList.add("hidden");
      setBusy(true, L("🧱 Armando Plato Inteligente...", "🧱 Packing Smart Plate..."), L("Acomodando modelos y unificando colores...", "Auto-packing models & colors..."));
      try {
        const summary = await apiJson("/api/pro/smart-plate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items, printer_id: ps.platePrinter, gap_mm: ps.plateGap, lang: getLang() }),
        });
        await onModelLoaded(summary, ps.platePrinter);
        const sk = (summary.skipped || []).length;
        showToast(
          L(`🧱 ¡${summary.placed_count} modelos acomodados en 1 cama!${sk ? ` (${sk} no cupieron)` : ""}`, `🧱 ${summary.placed_count} items auto-packed onto 1 bed!${sk ? ` (${sk} didn't fit)` : ""}`),
          4000
        );
      } catch (err) {
        modal.classList.remove("hidden");
        showToast("⚠️ " + err.message, 4500);
      } finally {
        setBusy(false);
      }
    });

    bodyEl.querySelector("#pro-ps-en").addEventListener("change", (e) => {
      ps.pauseEnabled = e.target.checked;
      notifyPauseChange();
    });
    bodyEl.querySelectorAll("[data-psmd]").forEach((b) =>
      b.addEventListener("click", () => {
        ps.pauseMode = b.dataset.psmd;
        notifyPauseChange();
        renderSlicerProTab();
      })
    );
    bodyEl.querySelector("#pro-ps-z1").addEventListener("input", (e) => { ps.pauseZ1 = e.target.value; notifyPauseChange(); });
    bodyEl.querySelector("#pro-ps-z2").addEventListener("input", (e) => { ps.pauseZ2 = e.target.value; notifyPauseChange(); });
    const btnSlP = bodyEl.querySelector("#btn-pro-slice-pause");
    if (btnSlP) {
      btnSlP.addEventListener("click", () => {
        ps.pauseEnabled = true;
        notifyPauseChange();
        modal.classList.add("hidden");
        if (onSliceWithPauses) onSliceWithPauses(getActivePauseConfig());
      });
    }
  }

  // =========================================================================
  // TAB 3: TALLER Y CÁMARA (Spool Tracker + Costo + Cámara + Telegram)
  // =========================================================================
  async function loadWorkshopData() {
    try {
      ps.workshop = await apiJson(`/api/pro/workshop?lang=${getLang()}`);
    } catch (err) {
      showToast("⚠️ " + err.message, 3500);
    }
  }

  async function renderWorkshopTab() {
    bodyEl.innerHTML = `<div class="empty-mini">⏳ ${L("Cargando taller avanzado...", "Loading Pro Workshop...")}</div>`;
    await loadWorkshopData();
    const ws = ps.workshop || { currency: "USD", spools: [], history: [], cameras: {}, alerts: {} };
    const slotLabels = {
      u1_1: "🔵 U1 #1",
      u1_2: "🔵 U1 #2",
      u1_3: "🔵 U1 #3",
      u1_4: "🔵 U1 #4",
      polaroid: "🟡 Polaroid",
      shelf: L("📦 Estante", "📦 Shelf"),
    };

    const editing = ps.editSpoolId ? ws.spools.find((x) => x.id === ps.editSpoolId) : null;

    const costBanner = ws.last_slice_cost
      ? `<div class="pro-cost-banner">
          <div>💰 ${L("Costo estimado del último corte", "Estimated cost of last slice")} (<strong>${ws.last_slice_name || ""}</strong>): <strong>${ws.last_slice_cost.cost_label}</strong></div>
          ${(ws.last_slice_cost.warnings || []).map((w) => `<div class="pro-warn-line">${w}</div>`).join("")}
        </div>`
      : "";

    const spoolsHtml = (ws.spools || []).map((sp) => {
      const pct = Math.max(0, Math.min(100, Math.round(((sp.remaining_g || 0) / Math.max(1, sp.total_g || 1000)) * 100)));
      const lowCls = pct <= 18 ? "low" : "";
      return `
        <div class="pro-spool-row">
          <span class="pro-spool-dot" style="background:${sp.color_hex}"></span>
          <div class="pro-spool-info">
            <div class="pro-spool-top">
              <strong>${sp.name}</strong>
              <span class="pro-slot-tag">${slotLabels[sp.assigned_slot] || sp.assigned_slot}</span>
            </div>
            <div class="pro-spool-bar"><div class="pro-spool-fill ${lowCls}" style="width:${pct}%;background:${sp.color_hex}"></div></div>
            <small>${sp.material} · <strong>${sp.remaining_g}g</strong> / ${sp.total_g}g (${pct}%) · ${sp.price_per_kg} ${ws.currency}/kg</small>
          </div>
          <div class="pro-spool-btns">
            <button type="button" class="tb-btn-del" data-sp-edit="${sp.id}" title="Edit">✏️</button>
            <button type="button" class="tb-btn-del" data-sp-del="${sp.id}" title="Delete">🗑️</button>
          </div>
        </div>
      `;
    }).join("");

    const histHtml = (ws.history || []).slice().reverse().slice(0, 8).map(
      (h) => `<div class="pro-hist-row"><span>${h.date} · <strong>${h.job_name}</strong></span><span>${h.grams}g · ${h.cost} ${h.currency}</span></div>`
    ).join("");

    bodyEl.innerHTML = `
      <div class="pro-cards-stack">
        <!-- 1. SPOOL INVENTORY & COST -->
        <section class="pro-card">
          <div class="pro-card-head">
            <h3>📦 ${L("Inventario de Carretes y Costos", "Filament Spool Inventory & Cost")}</h3>
            <select id="pro-currency" class="cfg-select" style="width:auto;padding:4px 8px">
              <option value="USD" ${ws.currency === "USD" ? "selected" : ""}>USD ($)</option>
              <option value="MXN" ${ws.currency === "MXN" ? "selected" : ""}>MXN ($)</option>
              <option value="EUR" ${ws.currency === "EUR" ? "selected" : ""}>EUR (€)</option>
            </select>
          </div>
          ${costBanner}
          <div class="pro-spools-list">${spoolsHtml}</div>

          <div class="pro-spool-form">
            <div class="st-label">${editing ? L("✏️ Editando carrete:", "✏️ Editing spool:") + " " + editing.name : L("➕ Agregar o actualizar carrete", "➕ Add new spool")}</div>
            <div class="st-grid-2">
              <input id="sp-name" class="st-input" type="text" placeholder="${L("Nombre (ej. PLA Azul)", "Name (e.g. Blue PLA)")}" value="${editing ? editing.name : ""}" />
              <select id="sp-slot" class="cfg-select">
                ${Object.entries(slotLabels).map(([k, v]) => `<option value="${k}" ${(editing ? editing.assigned_slot : "shelf") === k ? "selected" : ""}>${v}</option>`).join("")}
              </select>
              <input id="sp-rem" class="st-input" type="number" min="0" max="5000" step="10" placeholder="${L("Gramos restantes", "Remaining g")}" value="${editing ? editing.remaining_g : 1000}" />
              <input id="sp-price" class="st-input" type="number" min="0" max="5000" step="1" placeholder="${L("Precio por kg", "Price per kg")}" value="${editing ? editing.price_per_kg : 22}" />
            </div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap">
              <label class="st-color-pill"><input id="sp-col" type="color" value="${editing ? editing.color_hex : "#FF5D8F"}" /><span>Color</span></label>
              <select id="sp-mat" class="cfg-select" style="width:auto">
                <option value="PLA" ${(editing ? editing.material : "PLA") === "PLA" ? "selected" : ""}>PLA</option>
                <option value="PLA Silk" ${(editing ? editing.material : "") === "PLA Silk" ? "selected" : ""}>PLA Silk</option>
                <option value="PETG" ${(editing ? editing.material : "") === "PETG" ? "selected" : ""}>PETG</option>
              </select>
              <button type="button" id="btn-sp-save" class="btn-confirm-go" style="padding:8px 14px;font-size:13px">💾 ${L("Guardar carrete", "Save spool")}</button>
              ${editing ? `<button type="button" id="btn-sp-cancel" class="btn-soft-action" style="flex:0">${L("Cancelar", "Cancel")}</button>` : ""}
            </div>
          </div>
          ${histHtml ? `<div class="pro-hist-box"><div class="st-label" style="margin-bottom:4px">🧾 ${L("Últimas impresiones descontadas", "Recent tracked prints")}</div>${histHtml}</div>` : ""}
        </section>

        <!-- 2. LIVE CAMERA -->
        <section class="pro-card">
          <h3>📹 ${L("Cámara en Vivo de tus Impresoras", "Live Printer Camera")}</h3>
          <div class="st-grid-2" style="margin-bottom:8px">
            <button type="button" class="st-card ${ps.camPrinter === "snapmaker_u1" ? "active" : ""}" data-campr="snapmaker_u1"><span>🔵</span><strong>Snapmaker U1</strong></button>
            <button type="button" class="st-card ${ps.camPrinter === "polaroid" ? "active" : ""}" data-campr="polaroid"><span>🟡</span><strong>Polaroid PlaySmart</strong></button>
          </div>
          <div class="pro-cam-stage">
            <img id="pro-cam-img" class="hidden" alt="Live Printer Camera" />
            <div id="pro-cam-msg" class="pro-cam-msg">📷 ${L("Pulsa Actualizar para cargar la cámara (auto-detecta Moonraker / OctoPrint).", "Click Refresh to fetch camera snapshot (auto-detects Moonraker / OctoPrint).")}</div>
          </div>
          <div style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap">
            <button type="button" id="btn-cam-refresh" class="btn-soft-action">🔄 ${L("Capturar foto ahora", "Refresh snapshot")}</button>
            <button type="button" id="btn-cam-auto" class="btn-soft-action">${ps.camAuto ? L("⏸️ Pausar en vivo", "⏸️ Stop auto-refresh") : L("▶️ En vivo (cada 2.5s)", "▶️ Live (every 2.5s)")}</button>
          </div>
          <div class="st-grid-2">
            <div class="st-field">
              <label class="st-label">🔵 ${L("URL Snapshot U1 (opcional)", "U1 Snapshot URL (optional)")}</label>
              <input id="cam-u1-url" class="st-input" type="text" value="${(ws.cameras && ws.cameras.snapmaker_u1_url) || ""}" placeholder="http://192.168.1.119/webcam/?action=snapshot" />
            </div>
            <div class="st-field">
              <label class="st-label">🟡 ${L("URL Snapshot Polaroid (opcional)", "Polaroid Snapshot URL (optional)")}</label>
              <input id="cam-pol-url" class="st-input" type="text" value="${(ws.cameras && ws.cameras.polaroid_url) || ""}" placeholder="http://192.168.1.44:8080/?action=snapshot" />
            </div>
          </div>
        </section>

        <!-- 3. TELEGRAM & PHONE ALERTS -->
        <section class="pro-card">
          <h3>📲 ${L("Alertas al Celular (Telegram + Notificación Web)", "Phone Alerts (Telegram + Web Notifications)")}</h3>
          <p class="pro-card-sub">${L("Recibe un mensaje (¡y foto de la cámara!) en tu celular cuando una impresión termine.", "Get a message (plus live camera photo!) on your phone the moment a print finishes.")}</p>
          <label class="st-check-row" style="margin-bottom:8px">
            <input id="al-browser" type="checkbox" ${ws.alerts && ws.alerts.browser_notify !== false ? "checked" : ""} />
            <span>🔔 ${L("Notificaciones del navegador al terminar impresión", "Browser notifications when a print finishes")}</span>
          </label>
          <label class="st-check-row" style="margin-bottom:8px">
            <input id="al-tg-en" type="checkbox" ${ws.alerts && ws.alerts.telegram_enabled ? "checked" : ""} />
            <span>✈️ ${L("Activar alertas por Bot de Telegram", "Enable Telegram Bot alerts")}</span>
          </label>
          <div class="st-grid-2">
            <div class="st-field">
              <label class="st-label">Telegram Bot Token (@BotFather)</label>
              <input id="al-tg-tok" class="st-input" type="password" value="${(ws.alerts && ws.alerts.telegram_bot_token) || ""}" placeholder="123456:ABC-DEF..." />
            </div>
            <div class="st-field">
              <label class="st-label">Telegram Chat ID</label>
              <input id="al-tg-chat" class="st-input" type="text" value="${(ws.alerts && ws.alerts.telegram_chat_id) || ""}" placeholder="987654321" />
            </div>
          </div>
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
            <button type="button" id="btn-pro-save-ws" class="btn-confirm-go" style="flex:1">💾 ${L("Guardar cámara y alertas", "Save camera & alerts")}</button>
            <button type="button" id="btn-pro-test-tg" class="btn-soft-action" style="flex:1">🧪 ${L("Enviar prueba a Telegram", "Send Telegram test")}</button>
          </div>
        </section>
      </div>
    `;

    // Eventos Carretes
    bodyEl.querySelector("#pro-currency").addEventListener("change", async (e) => {
      await apiJson("/api/pro/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency: e.target.value }),
      });
      renderWorkshopTab();
    });

    bodyEl.querySelectorAll("[data-sp-edit]").forEach((b) =>
      b.addEventListener("click", () => { ps.editSpoolId = b.dataset.spEdit; renderWorkshopTab(); })
    );
    bodyEl.querySelectorAll("[data-sp-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        await apiJson("/api/pro/spools/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: b.dataset.spDel }),
        });
        if (ps.editSpoolId === b.dataset.spDel) ps.editSpoolId = null;
        renderWorkshopTab();
      })
    );
    const btnCancelSp = bodyEl.querySelector("#btn-sp-cancel");
    if (btnCancelSp) btnCancelSp.addEventListener("click", () => { ps.editSpoolId = null; renderWorkshopTab(); });

    bodyEl.querySelector("#btn-sp-save").addEventListener("click", async () => {
      const remVal = parseFloat(bodyEl.querySelector("#sp-rem").value) || 0;
      const totVal = editing ? Math.max(editing.total_g || 1000, remVal) : Math.max(1000, remVal);
      await apiJson("/api/pro/spools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: ps.editSpoolId || "",
          name: bodyEl.querySelector("#sp-name").value.trim() || "PLA Spool",
          assigned_slot: bodyEl.querySelector("#sp-slot").value,
          remaining_g: remVal,
          total_g: totVal,
          price_per_kg: parseFloat(bodyEl.querySelector("#sp-price").value) || 22,
          color_hex: bodyEl.querySelector("#sp-col").value,
          material: bodyEl.querySelector("#sp-mat").value,
        }),
      });
      ps.editSpoolId = null;
      showToast(L("💾 Carrete guardado", "💾 Spool saved"), 2200);
      renderWorkshopTab();
    });

    // Eventos Cámara
    const camImg = bodyEl.querySelector("#pro-cam-img");
    const camMsg = bodyEl.querySelector("#pro-cam-msg");
    async function refreshCameraFrame() {
      const url = `/api/pro/camera/snapshot?printer_id=${encodeURIComponent(ps.camPrinter)}&t=${Date.now()}`;
      try {
        const resp = await fetch(url);
        if (!resp.ok) {
          const j = await resp.json().catch(() => ({}));
          camImg.classList.add("hidden");
          camMsg.classList.remove("hidden");
          camMsg.textContent = "📷 " + (j.error || L("No se detectó cámara en esta impresora.", "No webcam detected on this printer."));
          return;
        }
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        camImg.onload = () => URL.revokeObjectURL(objUrl);
        camImg.src = objUrl;
        camImg.classList.remove("hidden");
        camMsg.classList.add("hidden");
      } catch {
        camImg.classList.add("hidden");
        camMsg.classList.remove("hidden");
        camMsg.textContent = L("⚠️ Error conectando con la cámara.", "⚠️ Error connecting to camera.");
      }
    }

    bodyEl.querySelectorAll("[data-campr]").forEach((b) =>
      b.addEventListener("click", () => { ps.camPrinter = b.dataset.campr; renderWorkshopTab(); })
    );
    bodyEl.querySelector("#btn-cam-refresh").addEventListener("click", refreshCameraFrame);
    bodyEl.querySelector("#btn-cam-auto").addEventListener("click", () => {
      ps.camAuto = !ps.camAuto;
      stopCamTimer();
      if (ps.camAuto) {
        refreshCameraFrame();
        camTimer = setInterval(refreshCameraFrame, 2500);
      }
      const btn = bodyEl.querySelector("#btn-cam-auto");
      if (btn) btn.textContent = ps.camAuto ? L("⏸️ Pausar en vivo", "⏸️ Stop auto-refresh") : L("▶️ En vivo (cada 2.5s)", "▶️ Live (every 2.5s)");
    });
    if (ps.camAuto) {
      refreshCameraFrame();
      camTimer = setInterval(refreshCameraFrame, 2500);
    }

    // Eventos Guardar Cámara & Alertas + Test Telegram
    bodyEl.querySelector("#btn-pro-save-ws").addEventListener("click", async () => {
      const brEn = bodyEl.querySelector("#al-browser").checked;
      if (brEn && "Notification" in window && Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch {}
      }
      await apiJson("/api/pro/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cameras: {
            snapmaker_u1_url: bodyEl.querySelector("#cam-u1-url").value.trim(),
            polaroid_url: bodyEl.querySelector("#cam-pol-url").value.trim(),
          },
          alerts: {
            browser_notify: brEn,
            telegram_enabled: bodyEl.querySelector("#al-tg-en").checked,
            telegram_bot_token: bodyEl.querySelector("#al-tg-tok").value.trim(),
            telegram_chat_id: bodyEl.querySelector("#al-tg-chat").value.trim(),
          },
        }),
      });
      showToast(L("💾 Ajustes de cámara y alertas guardados", "💾 Camera & alert settings saved"), 2600);
    });

    bodyEl.querySelector("#btn-pro-test-tg").addEventListener("click", async () => {
      try {
        await apiJson("/api/pro/alerts/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            printer_id: ps.camPrinter,
            telegram_bot_token: bodyEl.querySelector("#al-tg-tok").value.trim(),
            telegram_chat_id: bodyEl.querySelector("#al-tg-chat").value.trim(),
            lang: getLang(),
          }),
        });
        showToast(L("✅ ¡Mensaje de prueba enviado a Telegram!", "✅ Test message sent to Telegram!"), 3500);
      } catch (err) {
        showToast("⚠️ Telegram: " + err.message, 4500);
      }
    });
  }

  // Eventos globales del modal
  mainTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.proSection === "cad") {
        openCadFullscreen();
        return;
      }
      ps.section = btn.dataset.proSection;
      render();
    });
  });

  function open(section = null) {
    if (section === "cad") {
      openCadFullscreen();
      return;
    }
    if (section) ps.section = section;
    if (ps.section === "cad") ps.section = "engineering";
    modal.classList.remove("hidden");
    render();
  }

  function close() {
    stopCamTimer();
    modal.classList.add("hidden");
  }

  btnClose.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });

  return {
    open,
    close,
    openCadFullscreen,
    closeCadFullscreen,
    getActivePauseConfig,
    refreshLanguage: () => {
      if (!modal.classList.contains("hidden")) render();
      if (cadFullscreenRoot && !cadFullscreenRoot.classList.contains("hidden")) {
        if (cadEngineMode === "classic" && classicHostEl) {
          cadStudio.mount(classicHostEl);
        } else {
          solidCraftStudio.refreshLanguage();
        }
      } else if (solidCraftStudio.isMounted()) {
        solidCraftStudio.refreshLanguage();
      }
    },
  };
}

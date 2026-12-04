/**
 * Magic 3D Creator Studio ("Taller Mágico 3D") — 12 Interactive 3D Makers for MiaSlicer.
 *
 * Modular ES frontend handling:
 *  1. Keychain Pro (10 shapes, mini icons, up to 4 colors)
 *  2. Magic Doodle -> 3D (HTML5 4-color drawing pad, undo, brush sizes, starter templates)
 *  3. Pixel Art 3D (12x12 / 16x16 interactive 4-color grid + 6 kawaii templates)
 *  4. Cookie & Play-Doh Cutters (8 shapes + custom draw silhouette + optional inner stamp)
 *  5. Custom Bookmarks (with optional inner page-clip)
 *  6. Door Signs & Desk Stand-Up Nameplates
 *  7. Pencil Toppers (1-piece flex clip)
 *  8. School Ruler & Tracing Stencils (10 cm / 15 cm)
 *  9. 3D Stamps (Text + Icon or Image Upload PNG/JPG, auto-mirror + snap handle)
 * 10. Friendship Bracelet Letter Beads
 * 11. Award Medals & 4-Color Coasters
 * 12. Shoe Charms / Crocs Jibbitz (charm + zero-support snap stud)
 */

const TABS = [
  { id: "keychain",    ico: "🏷️", titleKey: "stTabKeychain", subKey: "stTabKeychainSub" },
  { id: "doodle",      ico: "🎨", titleKey: "stTabDoodle",   subKey: "stTabDoodleSub" },
  { id: "pixel",       ico: "👾", titleKey: "stTabPixel",    subKey: "stTabPixelSub" },
  { id: "puzzle",      ico: "🧩", titleKey: "stTabPuzzle",   subKey: "stTabPuzzleSub" },
  { id: "fidget",      ico: "🌀", titleKey: "stTabFidget",   subKey: "stTabFidgetSub" },
  { id: "cutter",      ico: "🍪", titleKey: "stTabCutter",   subKey: "stTabCutterSub" },
  { id: "caketopper",  ico: "🎂", titleKey: "stTabCake",     subKey: "stTabCakeSub" },
  { id: "tictactoe",   ico: "🎮", titleKey: "stTabTtt",      subKey: "stTabTttSub" },
  { id: "bookmark",    ico: "📚", titleKey: "stTabBookmark", subKey: "stTabBookmarkSub" },
  { id: "sign",        ico: "🚪", titleKey: "stTabSign",     subKey: "stTabSignSub" },
  { id: "trinketbox",  ico: "🏺", titleKey: "stTabBox",      subKey: "stTabBoxSub" },
  { id: "photoframe",  ico: "🖼️", titleKey: "stTabFrame",    subKey: "stTabFrameSub" },
  { id: "lithophane",  ico: "📸", titleKey: "stTabLitho",    subKey: "stTabLithoSub" },
  { id: "phonestand",  ico: "📱", titleKey: "stTabStand",    subKey: "stTabStandSub" },
  { id: "pencil",      ico: "✏️", titleKey: "stTabPencil",   subKey: "stTabPencilSub" },
  { id: "ruler",       ico: "📐", titleKey: "stTabRuler",    subKey: "stTabRulerSub" },
  { id: "stamp",       ico: "🖋️", titleKey: "stTabStamp",    subKey: "stTabStampSub" },
  { id: "beads",       ico: "📿", titleKey: "stTabBeads",    subKey: "stTabBeadsSub" },
  { id: "medal",       ico: "🏅", titleKey: "stTabMedal",    subKey: "stTabMedalSub" },
  { id: "charm",       ico: "👟", titleKey: "stTabCharm",    subKey: "stTabCharmSub" },
  { id: "pettag",      ico: "🐾", titleKey: "stTabPet",      subKey: "stTabPetSub" },
  { id: "hair_glasses",ico: "🎀", titleKey: "stTabHair",     subKey: "stTabHairSub" },
];

const SHAPE_LABELS = {
  en: {
    pill: "Tag", heart: "Heart", star: "Star", cloud: "Cloud", butterfly: "Butterfly",
    cat: "Cat", crown: "Crown", paw: "Paw", rainbow: "Rainbow", bolt: "Bolt",
    flower: "Flower", dino: "Dino", unicorn: "Unicorn", circle: "Circle",
    scallop: "Scallop", hexagon: "Hexagon", cube: "Cube", rect: "Rect", custom: "Draw!",
    bone: "Bone", fish: "Fish", bow: "Bow", round: "Round",
  },
  es: {
    pill: "Etiqueta", heart: "Corazón", star: "Estrella", cloud: "Nube", butterfly: "Mariposa",
    cat: "Gatito", crown: "Corona", paw: "Huella", rainbow: "Arcoíris", bolt: "Rayo",
    flower: "Flor", dino: "Dino", unicorn: "Unicornio", circle: "Círculo",
    scallop: "Ondeada", hexagon: "Hexágono", cube: "Cubo", rect: "Rectángulo", custom: "¡Dibujar!",
    bone: "Huesito", fish: "Pez", bow: "Moño", round: "Redondo",
  },
};

const SHAPE_ICONS = {
  pill: "🏷️", heart: "💖", star: "⭐", cloud: "☁️", butterfly: "🦋",
  cat: "🐱", crown: "👑", paw: "🐾", rainbow: "🌈", bolt: "⚡",
  flower: "🌸", dino: "🦕", unicorn: "🦄", circle: "⚪",
  scallop: "🌼", hexagon: "⬡", cube: "🧊", rect: "▭", custom: "✏️",
  bone: "🦴", fish: "🐟", bow: "🎀", round: "⭕",
};

const MINI_ICONS = [
  { id: "none", ico: "🚫", en: "None", es: "Sin" },
  { id: "heart", ico: "💖", en: "Heart", es: "Corazón" },
  { id: "star", ico: "⭐", en: "Star", es: "Estrella" },
  { id: "crown", ico: "👑", en: "Crown", es: "Corona" },
  { id: "paw", ico: "🐾", en: "Paw", es: "Huella" },
  { id: "flower", ico: "🌸", en: "Flower", es: "Flor" },
  { id: "butterfly", ico: "🦋", en: "Butterfly", es: "Mariposa" },
  { id: "music", ico: "🎵", en: "Music", es: "Música" },
  { id: "sparkle", ico: "✨", en: "Sparkle", es: "Brillo" },
  { id: "lightning", ico: "⚡", en: "Bolt", es: "Rayo" },
];

// 12x12 adorable multicolor pixel art templates (values 0=empty, 1..4=crayons)
const PIXEL_TEMPLATES_12 = {
  heart: [
    "000000000000",
    "001110011100",
    "011111111110",
    "011331111110",
    "011311111110",
    "011111111110",
    "001111111100",
    "000111111000",
    "000011110000",
    "000001100000",
    "000000000000",
    "000000000000",
  ],
  cat: [
    "000000000000",
    "022000000220",
    "021200002120",
    "021222222120",
    "022222222220",
    "022322223220",
    "222221122222",
    "022222222220",
    "222212212222",
    "002222222200",
    "000222222000",
    "000000000000",
  ],
  unicorn: [
    "000004000000",
    "000044000000",
    "000334310000",
    "003333311000",
    "033323331400",
    "333333334400",
    "331333332200",
    "033333332400",
    "000033331400",
    "000033331200",
    "000033330000",
    "000000000000",
  ],
  sword: [
    "000000000222",
    "000000002322",
    "000000023220",
    "000000232200",
    "000002322000",
    "004023220000",
    "004432200000",
    "000444000000",
    "001144400000",
    "011100400000",
    "411000000000",
    "440000000000",
  ],
  rainbow: [
    "000000000000",
    "000111111000",
    "001111111100",
    "011444444110",
    "014422224410",
    "014220022410",
    "334200002433",
    "333300003333",
    "333300003333",
    "033000000330",
    "000000000000",
    "000000000000",
  ],
  star: [
    "000004400000",
    "000004400000",
    "000044440000",
    "444444444444",
    "044444444440",
    "004414414400",
    "000444444000",
    "000443344000",
    "004444444400",
    "004440044400",
    "044000000440",
    "000000000000",
  ],
};

function expandTemplate(rows12, targetSize) {
  const out = Array.from({ length: targetSize }, () => Array(targetSize).fill(0));
  if (targetSize === 12) {
    for (let r = 0; r < 12; r++) {
      for (let c = 0; c < 12; c++) out[r][c] = Number(rows12[r][c]) || 0;
    }
    return out;
  }
  const pad = Math.floor((targetSize - 12) / 2);
  for (let r = 0; r < 12; r++) {
    for (let c = 0; c < 12; c++) {
      out[r + pad][c + pad] = Number(rows12[r][c]) || 0;
    }
  }
  return out;
}

export function createStudioController(ctx) {
  const {
    apiJson,
    t,
    getLang,
    getPrinterId,
    getSpoolColors,
    onModelCreated,
    setBusy,
    showToast,
  } = ctx;

  const modal = document.getElementById("studio-modal");
  const navEl = document.getElementById("studio-nav");
  const panelEl = document.getElementById("studio-panel");
  const btnClose = document.getElementById("btn-close-studio");
  const btnSyncU1 = document.getElementById("btn-studio-sync-u1");
  const btnSurprise = document.getElementById("btn-studio-surprise");
  const btnCreate = document.getElementById("btn-studio-create");

  let pixelIsPainting = false;
  window.addEventListener("pointerup", () => {
    pixelIsPainting = false;
  });

  const st = {
    activeTab: "keychain",
    // 1. Keychain Pro
    kcText: "MIA",
    kcShape: "pill",
    kcIcon: "none",
    kcRing: true,
    kcBase: "#FF5D8F",
    kcTextCol: "#FFFFFF",
    kcRim: "#FFB703",
    kcIconCol: "#2EC4B6",
    // 2. Doodle
    doodleTitle: "My Drawing",
    doodleStyle: "keychain",
    doodleSize: 68,
    doodleBase: "#FFFFFF",
    doodlePalette: ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7"],
    doodleCrayonIdx: 0,
    doodleBrushPx: 14,
    doodleEraser: false,
    doodleDataUrl: null,
    doodleUndo: [],
    // 3. Pixel Art
    pixelTitle: "Pixel Art",
    pixelSize: 12,
    pixelGrid: expandTemplate(PIXEL_TEMPLATES_12.heart, 12),
    pixelPalette: ["#E72F1D", "#2EC4B6", "#FFFFFF", "#FFB703"],
    pixelCrayon: 1,
    pixelStyle: "keychain",
    pixelStepped: true,
    // 4. Cookie Cutter
    cutterShape: "heart",
    cutterSize: 70,
    cutterStamp: true,
    cutterStampText: "",
    cutterHex: "#FF5D8F",
    stampHex: "#2EC4B6",
    cutterDrawUrl: null,
    // 5. Bookmark
    bmText: "MIA",
    bmTop: "heart",
    bmClip: true,
    bmBase: "#9B72F2",
    bmTextCol: "#FFFFFF",
    bmAccent: "#FFB703",
    // 6. Door & Desk Sign
    signMode: "door",
    signLine1: "MIA'S ROOM",
    signLine2: "",
    signIcon: "star",
    signHoles: true,
    signBase: "#FF5D8F",
    signTextCol: "#FFFFFF",
    signRim: "#FFB703",
    signIconCol: "#2EC4B6",
    // 7. Pencil Topper
    pencilText: "M",
    pencilShape: "heart",
    pencilBase: "#FF5D8F",
    pencilTextCol: "#FFFFFF",
    pencilRim: "#FFB703",
    // 8. School Ruler
    rulerName: "MIA",
    rulerLen: 10,
    rulerTheme: "stars",
    rulerBase: "#4EA8DE",
    rulerTextCol: "#FFFFFF",
    rulerAccent: "#FFB703",
    // 9. 3D Stamp
    stampMode: "text",
    stampText: "MIA",
    stampIcon: "star",
    stampFrame: "circle",
    stampImgUrl: null,
    stampMirror: true,
    stampHandle: true,
    stampBase: "#845EF7",
    stampRelief: "#FFB703",
    // 10. Bracelet Beads
    beadsText: "MIA",
    beadsShape: "cube",
    beadsSize: 12,
    beadsBase: "#FF5D8F",
    beadsTextCol: "#FFFFFF",
    // 11. Medals & Coasters
    medalMode: "medal",
    medalTitle: "#1",
    medalSub: "BEST FRIEND",
    medalShape: "scallop",
    medalIcon: "trophy",
    medalBase: "#FFB703",
    medalTextCol: "#FFFFFF",
    medalRim: "#FF5D8F",
    medalAccent: "#2EC4B6",
    // 12. Shoe Charms
    charmText: "M",
    charmShape: "heart",
    charmIcon: "none",
    charmBase: "#2EC4B6",
    charmTextCol: "#FFFFFF",
    charmRim: "#FF5D8F",
    // 13. 3D Puzzle
    puzText: "MIA",
    puzPieces: 4,
    puzShape: "rect",
    puzIcon: "star",
    puzBase: "#FF5D8F",
    puzTextCol: "#FFFFFF",
    puzRim: "#FFB703",
    puzIconCol: "#2EC4B6",
    // 14. Gyro Fidget
    fidShape: "heart",
    fidRings: 4,
    fidText: "M",
    fidColors: ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7"],
    // 15. Cake Toppers
    cakeMode: "cake",
    cakeLine1: "HAPPY BDAY",
    cakeLine2: "MIA",
    cakeIcon: "crown",
    cakeBase: "#FF5D8F",
    cakeTextCol: "#FFFFFF",
    cakeRim: "#FFB703",
    cakeIconCol: "#2EC4B6",
    // 16. Tic-Tac-Toe
    tttP1: "heart",
    tttP2: "star",
    tttBoard: "#FFFFFF",
    tttGrid: "#845EF7",
    tttP1Col: "#FF5D8F",
    tttP2Col: "#2EC4B6",
    // 17. Lithophane
    lithoTitle: "Magic Photo",
    lithoStyle: "desk",
    lithoImgUrl: null,
    lithoFrame: "#FFFFFF",
    lithoBorder: "#FFFFFF",
    // 18. Treasure Box
    boxText: "MIA",
    boxShape: "heart",
    boxIcon: "crown",
    boxSize: 64,
    boxCol: "#9B72F2",
    boxLidCol: "#FF5D8F",
    boxTextCol: "#FFFFFF",
    boxAccentCol: "#FFB703",
    // 19. Photo Frame
    frameText: "MIA",
    frameFormat: "instax",
    frameMount: "desk",
    frameIcon: "heart",
    frameBase: "#FF5D8F",
    frameTextCol: "#FFFFFF",
    frameRim: "#FFB703",
    frameIconCol: "#2EC4B6",
    // 20. Phone Stand
    standText: "MIA",
    standTop: "cat",
    standIcon: "heart",
    standBase: "#845EF7",
    standTextCol: "#FFFFFF",
    standAccent: "#FF5D8F",
    // 21. Pet Tag
    petName: "LUNA",
    petPhone: "",
    petShape: "bone",
    petBase: "#2EC4B6",
    petTextCol: "#FFFFFF",
    petRim: "#FFB703",
    // 22. Hair & Glasses
    hairMode: "hairclip",
    hairText: "MIA",
    hairShape: "bow",
    hairBase: "#FF5D8F",
    hairAccent: "#FFFFFF",
    hairRim: "#FFB703",
  };

  function shapeLabel(id) {
    const lang = getLang();
    return (SHAPE_LABELS[lang] || SHAPE_LABELS.en)[id] || id;
  }

  function iconLabel(item) {
    return getLang() === "es" ? item.es : item.en;
  }

  function syncColorsFromU1() {
    const spools = getSpoolColors();
    if (!Array.isArray(spools) || spools.length < 4) return;
    const [c1, c2, c3, c4] = spools;
    st.doodlePalette = [c1, c2, c3, c4];
    st.pixelPalette = [c1, c2, c3, c4];
    st.kcBase = c1; st.kcTextCol = c3; st.kcRim = c4; st.kcIconCol = c2;
    st.bmBase = c1; st.bmTextCol = c3; st.bmAccent = c4;
    st.signBase = c1; st.signTextCol = c3; st.signRim = c4; st.signIconCol = c2;
    st.pencilBase = c1; st.pencilTextCol = c3; st.pencilRim = c4;
    st.rulerBase = c2; st.rulerTextCol = c3; st.rulerAccent = c4;
    st.stampBase = c1; st.stampRelief = c4;
    st.beadsBase = c1; st.beadsTextCol = c3;
    st.medalBase = c4; st.medalTextCol = c3; st.medalRim = c1; st.medalAccent = c2;
    st.charmBase = c2; st.charmTextCol = c3; st.charmRim = c1;
    st.cutterHex = c1; st.stampHex = c4;
    st.puzBase = c1; st.puzTextCol = c3; st.puzRim = c4; st.puzIconCol = c2;
    st.fidColors = [c1, c2, c4, c3];
    st.cakeBase = c1; st.cakeTextCol = c3; st.cakeRim = c4; st.cakeIconCol = c2;
    st.tttBoard = c3; st.tttGrid = c2; st.tttP1Col = c1; st.tttP2Col = c4;
    st.boxCol = c2; st.boxLidCol = c1; st.boxTextCol = c3; st.boxAccentCol = c4;
    st.frameBase = c1; st.frameTextCol = c3; st.frameRim = c4; st.frameIconCol = c2;
    st.standBase = c2; st.standTextCol = c3; st.standAccent = c1;
    st.petBase = c2; st.petTextCol = c3; st.petRim = c4;
    st.hairBase = c1; st.hairAccent = c3; st.hairRim = c4;
    renderActivePanel();
    showToast(getLang() === "es" ? "🎨 ¡Colores sincronizados con tu Snapmaker U1!" : "🎨 Synced colors with your Snapmaker U1 spools!", 2200);
  }

  function pickRand(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function surpriseMe() {
    const funPalette = ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7", "#4EA8DE", "#52B788", "#FF7F50", "#F72585"];
    const funTabs = TABS.map((x) => x.id).filter((id) => id !== "lithophane");
    st.activeTab = pickRand(funTabs);

    const c1 = pickRand(funPalette);
    const c2 = "#FFFFFF";
    const c3 = pickRand(funPalette.filter((x) => x !== c1));
    const c4 = pickRand(funPalette.filter((x) => x !== c1 && x !== c3));

    st.kcShape = pickRand(["pill","heart","star","cloud","butterfly","cat","crown","paw","rainbow","bolt"]);
    st.kcIcon = pickRand(["heart","star","crown","paw","flower","butterfly","sparkle","none"]);
    st.kcBase = c1; st.kcTextCol = c2; st.kcRim = c3; st.kcIconCol = c4;

    st.puzShape = pickRand(["rect","heart","circle"]);
    st.puzPieces = pickRand([4, 6, 9]);
    st.puzIcon = pickRand(["star","heart","crown","butterfly","flower","rainbow"]);
    st.puzBase = c1; st.puzTextCol = c2; st.puzRim = c3; st.puzIconCol = c4;

    st.fidShape = pickRand(["circle","heart","star","flower","hexagon"]);
    st.fidRings = pickRand([3, 4]);
    st.fidColors = [c1, c3, c4, c2];

    st.cutterShape = pickRand(["heart","star","flower","butterfly","dino","unicorn","paw","cat"]);
    st.cutterHex = c1; st.stampHex = c3;

    st.cakeMode = pickRand(["cake","cupcake"]);
    st.cakeIcon = pickRand(["crown","star","heart","butterfly","rainbow"]);
    st.cakeBase = c1; st.cakeTextCol = c2; st.cakeRim = c3; st.cakeIconCol = c4;

    st.tttP1 = pickRand(["heart","cat","crown","flower"]);
    st.tttP2 = pickRand(["star","paw","butterfly","bolt"]);
    st.tttP1Col = c1; st.tttP2Col = c3; st.tttGrid = c4;

    st.bmTop = pickRand(["heart","star","cat","butterfly","crown","cloud","rainbow","paw"]);
    st.bmBase = c1; st.bmTextCol = c2; st.bmAccent = c3;

    st.boxShape = pickRand(["heart","circle","rect","star","flower"]);
    st.boxIcon = pickRand(["crown","star","heart","butterfly","flower"]);
    st.boxCol = c4; st.boxLidCol = c1; st.boxTextCol = c2; st.boxAccentCol = c3;

    st.frameFormat = pickRand(["instax","square"]);
    st.frameIcon = pickRand(["heart","star","flower","butterfly","paw","crown"]);
    st.frameBase = c1; st.frameTextCol = c2; st.frameRim = c3; st.frameIconCol = c4;

    st.standTop = pickRand(["cat","heart","crown","cloud","round"]);
    st.standIcon = pickRand(["heart","star","crown","paw","butterfly"]);
    st.standBase = c1; st.standTextCol = c2; st.standAccent = c3;

    st.petShape = pickRand(["bone","paw","heart","fish","circle"]);
    st.petBase = c1; st.petTextCol = c2; st.petRim = c3;

    st.hairMode = pickRand(["hairclip","glasses"]);
    st.hairShape = st.hairMode === "glasses" ? pickRand(["heart","star","cat"]) : pickRand(["bow","heart","star","butterfly","crown","flower","cat"]);
    st.hairBase = c1; st.hairAccent = c2; st.hairRim = c3;

    const tplKey = pickRand(["heart","cat","unicorn","sword","rainbow","star"]);
    st.pixelGrid = expandTemplate(PIXEL_TEMPLATES_12[tplKey], st.pixelSize);
    st.pixelTitle = tplKey.charAt(0).toUpperCase() + tplKey.slice(1);
    st.pixelStyle = pickRand(["keychain","magnet","coaster","stand"]);

    renderNav();
    renderActivePanel();
    panelEl.scrollTop = 0;
    const activeBtn = navEl.querySelector(".studio-nav-btn.active");
    if (activeBtn) activeBtn.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    showToast(t("toastSurprise"), 2600);
  }

  function renderNav() {
    navEl.innerHTML = "";
    for (const tab of TABS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "studio-nav-btn" + (tab.id === st.activeTab ? " active" : "");
      btn.innerHTML = `
        <span class="studio-nav-ico">${tab.ico}</span>
        <div>
          <strong>${t(tab.titleKey)}</strong>
          <small>${t(tab.subKey)}</small>
        </div>
      `;
      btn.addEventListener("click", () => {
        st.activeTab = tab.id;
        renderNav();
        renderActivePanel();
        panelEl.scrollTop = 0;
        const activeBtn = navEl.querySelector(".studio-nav-btn.active");
        if (activeBtn) activeBtn.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
      });
      navEl.appendChild(btn);
    }
  }

  function bindCardGroup(container, attr, currentVal, onChange) {
    container.querySelectorAll(`[data-${attr}]`).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset[attr] === String(currentVal));
      btn.addEventListener("click", () => {
        onChange(btn.dataset[attr]);
        container.querySelectorAll(`[data-${attr}]`).forEach((b) =>
          b.classList.toggle("active", b.dataset[attr] === String(btn.dataset[attr]))
        );
      });
    });
  }

  function renderShapeCards(shapes, attr, activeVal, gridClass = "st-grid-5") {
    return `<div class="${gridClass}">
      ${shapes
        .map(
          (sh) => `<button type="button" class="st-card ${sh === activeVal ? "active" : ""}" data-${attr}="${sh}">
            <span>${SHAPE_ICONS[sh] || "✨"}</span>
            <strong>${shapeLabel(sh)}</strong>
          </button>`
        )
        .join("")}
    </div>`;
  }

  function renderIconCards(icons, attr, activeVal, gridClass = "st-grid-5") {
    return `<div class="${gridClass}">
      ${icons
        .map(
          (ic) => `<button type="button" class="st-card ${ic.id === activeVal ? "active" : ""}" data-${attr}="${ic.id}">
            <span>${ic.ico}</span>
            <strong>${iconLabel(ic)}</strong>
          </button>`
        )
        .join("")}
    </div>`;
  }

  function renderColorInputs(items) {
    return `<div class="st-colors-row">
      ${items
        .map(
          (it) => `<label class="st-color-pill">
            <input type="color" id="${it.id}" value="${it.val}" />
            <span>${it.label}</span>
          </label>`
        )
        .join("")}
    </div>`;
  }

  // ---- Interactive Doodle Canvas Helper ----
  function setupDrawingCanvas(canvas, { getColor, getSize, isEraser, initialDataUrl, onSnapshot }) {
    const c2d = canvas.getContext("2d");
    c2d.lineCap = "round";
    c2d.lineJoin = "round";

    if (initialDataUrl) {
      const im = new Image();
      im.onload = () => c2d.drawImage(im, 0, 0, canvas.width, canvas.height);
      im.src = initialDataUrl;
    }

    let drawing = false;
    let lastPt = null;

    function getPt(ev) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
        y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
      };
    }

    function strokeSegment(a, b) {
      c2d.save();
      c2d.globalCompositeOperation = isEraser() ? "destination-out" : "source-over";
      c2d.strokeStyle = getColor();
      c2d.fillStyle = getColor();
      c2d.lineWidth = getSize();
      c2d.beginPath();
      c2d.moveTo(a.x, a.y);
      c2d.lineTo(b.x, b.y);
      c2d.stroke();
      c2d.restore();
    }

    canvas.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      canvas.setPointerCapture(ev.pointerId);
      if (onSnapshot) onSnapshot("before", canvas.toDataURL("image/png"));
      drawing = true;
      lastPt = getPt(ev);
      strokeSegment(lastPt, { x: lastPt.x + 0.1, y: lastPt.y + 0.1 });
    });

    canvas.addEventListener("pointermove", (ev) => {
      if (!drawing) return;
      ev.preventDefault();
      const pt = getPt(ev);
      strokeSegment(lastPt, pt);
      lastPt = pt;
    });

    const endDraw = () => {
      if (!drawing) return;
      drawing = false;
      lastPt = null;
      if (onSnapshot) onSnapshot("after", canvas.toDataURL("image/png"));
    };
    canvas.addEventListener("pointerup", endDraw);
    canvas.addEventListener("pointercancel", endDraw);
    return c2d;
  }

  function drawDoodleStarter(canvas, kind) {
    const c2d = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    c2d.clearRect(0, 0, W, H);
    c2d.lineCap = "round";
    c2d.lineJoin = "round";
    const [c1, c2, c3, c4] = st.doodlePalette;

    if (kind === "smiley") {
      c2d.strokeStyle = c3; c2d.lineWidth = 18;
      c2d.beginPath(); c2d.arc(W * 0.5, H * 0.5, W * 0.34, 0, Math.PI * 2); c2d.stroke();
      c2d.fillStyle = c4;
      c2d.beginPath(); c2d.arc(W * 0.38, H * 0.42, 16, 0, Math.PI * 2); c2d.fill();
      c2d.beginPath(); c2d.arc(W * 0.62, H * 0.42, 16, 0, Math.PI * 2); c2d.fill();
      c2d.strokeStyle = c1; c2d.lineWidth = 16;
      c2d.beginPath(); c2d.arc(W * 0.5, H * 0.52, W * 0.18, 0.15 * Math.PI, 0.85 * Math.PI); c2d.stroke();
    } else if (kind === "heart") {
      c2d.fillStyle = c1;
      c2d.beginPath();
      c2d.moveTo(W * 0.5, H * 0.78);
      c2d.bezierCurveTo(W * 0.14, H * 0.54, W * 0.16, H * 0.22, W * 0.36, H * 0.24);
      c2d.bezierCurveTo(W * 0.46, H * 0.25, W * 0.5, H * 0.34, W * 0.5, H * 0.38);
      c2d.bezierCurveTo(W * 0.5, H * 0.34, W * 0.54, H * 0.25, W * 0.64, H * 0.24);
      c2d.bezierCurveTo(W * 0.84, H * 0.22, W * 0.86, H * 0.54, W * 0.5, H * 0.78);
      c2d.fill();
      c2d.strokeStyle = c3; c2d.lineWidth = 14;
      c2d.beginPath(); c2d.arc(W * 0.35, H * 0.38, 22, Math.PI, 1.55 * Math.PI); c2d.stroke();
    } else if (kind === "butterfly") {
      c2d.fillStyle = c1;
      c2d.beginPath(); c2d.ellipse(W * 0.30, H * 0.38, 66, 74, -0.3, 0, Math.PI * 2); c2d.fill();
      c2d.beginPath(); c2d.ellipse(W * 0.70, H * 0.38, 66, 74, 0.3, 0, Math.PI * 2); c2d.fill();
      c2d.fillStyle = c2;
      c2d.beginPath(); c2d.ellipse(W * 0.34, H * 0.66, 52, 56, 0.25, 0, Math.PI * 2); c2d.fill();
      c2d.beginPath(); c2d.ellipse(W * 0.66, H * 0.66, 52, 56, -0.25, 0, Math.PI * 2); c2d.fill();
      c2d.fillStyle = c3;
      c2d.beginPath(); c2d.arc(W * 0.30, H * 0.38, 22, 0, Math.PI * 2); c2d.fill();
      c2d.beginPath(); c2d.arc(W * 0.70, H * 0.38, 22, 0, Math.PI * 2); c2d.fill();
      c2d.strokeStyle = c4; c2d.lineWidth = 24;
      c2d.beginPath(); c2d.moveTo(W * 0.5, H * 0.24); c2d.lineTo(W * 0.5, H * 0.78); c2d.stroke();
    } else if (kind === "rainbow") {
      const radii = [124, 96, 68];
      const cols = [c1, c3, c2];
      radii.forEach((r, i) => {
        c2d.strokeStyle = cols[i]; c2d.lineWidth = 24;
        c2d.beginPath(); c2d.arc(W * 0.5, H * 0.66, r, Math.PI, 0); c2d.stroke();
      });
      c2d.fillStyle = c4;
      c2d.beginPath(); c2d.arc(W * 0.22, H * 0.68, 32, 0, Math.PI * 2); c2d.fill();
      c2d.beginPath(); c2d.arc(W * 0.78, H * 0.68, 32, 0, Math.PI * 2); c2d.fill();
    }
    st.doodleDataUrl = canvas.toDataURL("image/png");
  }

  // ---- Render Active Tool Panel ----
  function renderActivePanel() {
    panelEl.innerHTML = "";
    const lang = getLang();
    const tab = st.activeTab;

    // 1. KEYCHAIN PRO
    if (tab === "keychain") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-kc-text" class="st-input st-input-big" type="text" maxlength="12" value="${st.kcText}" placeholder="MIA" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("kcShapeLabel")}</label>
          ${renderShapeCards(["pill","heart","star","cloud","butterfly","cat","crown","paw","rainbow","bolt"], "kcshape", st.kcShape, "st-grid-5")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stIconLabel")}</label>
          ${renderIconCards(MINI_ICONS, "kcicon", st.kcIcon, "st-grid-5")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stColors4Label")}</label>
          ${renderColorInputs([
            { id: "st-kc-c1", val: st.kcBase, label: t("stColorBase") },
            { id: "st-kc-c2", val: st.kcTextCol, label: t("stColorLetters") },
            { id: "st-kc-c3", val: st.kcRim, label: t("stColorRim") },
            { id: "st-kc-c4", val: st.kcIconCol, label: t("stColorIcon") },
          ])}
        </div>
        <label class="st-check-row">
          <input id="st-kc-ring" type="checkbox" ${st.kcRing ? "checked" : ""} />
          <span>${t("kcRingLabel")}</span>
        </label>
      `;
      const inp = panelEl.querySelector("#st-kc-text");
      inp.addEventListener("input", () => (st.kcText = inp.value));
      bindCardGroup(panelEl, "kcshape", st.kcShape, (v) => (st.kcShape = v));
      bindCardGroup(panelEl, "kcicon", st.kcIcon, (v) => (st.kcIcon = v));
      panelEl.querySelector("#st-kc-c1").addEventListener("input", (e) => (st.kcBase = e.target.value));
      panelEl.querySelector("#st-kc-c2").addEventListener("input", (e) => (st.kcTextCol = e.target.value));
      panelEl.querySelector("#st-kc-c3").addEventListener("input", (e) => (st.kcRim = e.target.value));
      panelEl.querySelector("#st-kc-c4").addEventListener("input", (e) => (st.kcIconCol = e.target.value));
      panelEl.querySelector("#st-kc-ring").addEventListener("change", (e) => (st.kcRing = e.target.checked));
      return;
    }

    // 2. MAGIC DOODLE -> 3D
    if (tab === "doodle") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stDoodleTitleLabel")}</label>
          <input id="st-dd-title" class="st-input" type="text" maxlength="18" value="${st.doodleTitle}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stDoodleDrawHint")}</label>
          <div class="st-canvas-toolbar">
            ${st.doodlePalette
              .map(
                (hex, i) => `<button type="button" class="st-crayon-btn ${!st.doodleEraser && st.doodleCrayonIdx === i ? "active" : ""}" data-dcrayon="${i}" style="background:${hex}" title="Color ${i + 1}"></button>`
              )
              .join("")}
            <button type="button" id="st-dd-eraser" class="st-tool-chip ${st.doodleEraser ? "active" : ""}">${t("stEraser")}</button>
            <button type="button" class="st-tool-chip ${st.doodleBrushPx === 8 ? "active" : ""}" data-dbrush="8">${t("stBrushThin")}</button>
            <button type="button" class="st-tool-chip ${st.doodleBrushPx === 14 ? "active" : ""}" data-dbrush="14">${t("stBrushMed")}</button>
            <button type="button" class="st-tool-chip ${st.doodleBrushPx === 24 ? "active" : ""}" data-dbrush="24">${t("stBrushThick")}</button>
            <button type="button" id="st-dd-undo" class="st-tool-chip">${t("stUndo")}</button>
            <button type="button" id="st-dd-clear" class="st-tool-chip">${t("stClear")}</button>
          </div>
          <div class="st-canvas-toolbar" style="justify-content:space-between">
            <span style="font-size:11.5px;font-weight:800;color:var(--muted)">${t("stStarterLabel")}</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="st-tool-chip" data-dstarter="smiley">😊</button>
              <button type="button" class="st-tool-chip" data-dstarter="heart">💖</button>
              <button type="button" class="st-tool-chip" data-dstarter="butterfly">🦋</button>
              <button type="button" class="st-tool-chip" data-dstarter="rainbow">🌈</button>
            </div>
          </div>
          <div class="st-doodle-wrap">
            <canvas id="st-doodle-canvas" class="st-doodle-canvas" width="360" height="360"></canvas>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stStyleLabel")}</label>
          <div class="st-grid-4">
            <button type="button" class="st-card ${st.doodleStyle === "keychain" ? "active" : ""}" data-dstyle="keychain"><span>🏷️</span><strong>${t("stStyleKeychain").replace("🏷️ ","")}</strong></button>
            <button type="button" class="st-card ${st.doodleStyle === "magnet" ? "active" : ""}" data-dstyle="magnet"><span>🧲</span><strong>${t("stStyleMagnet").replace("🧲 ","")}</strong></button>
            <button type="button" class="st-card ${st.doodleStyle === "flat" ? "active" : ""}" data-dstyle="flat"><span>⭐</span><strong>${t("stStyleFlat").replace("⭐ ","")}</strong></button>
            <button type="button" class="st-card ${st.doodleStyle === "stand" ? "active" : ""}" data-dstyle="stand"><span>🖼️</span><strong>${t("stStyleStand").replace("🖼️ ","")}</strong></button>
          </div>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stColorBase")}</label>
            ${renderColorInputs([{ id: "st-dd-base", val: st.doodleBase, label: t("stColorBase") }])}
          </div>
          <div class="st-field">
            <label class="st-label">${t("stSizeLabel")}: <span id="st-dd-sz-lbl">${st.doodleSize} mm</span></label>
            <input id="st-dd-sz" type="range" min="45" max="95" step="5" value="${st.doodleSize}" />
          </div>
        </div>
      `;
      panelEl.querySelector("#st-dd-title").addEventListener("input", (e) => (st.doodleTitle = e.target.value));
      const canvas = panelEl.querySelector("#st-doodle-canvas");
      const c2d = setupDrawingCanvas(canvas, {
        getColor: () => st.doodlePalette[st.doodleCrayonIdx] || "#FF5D8F",
        getSize: () => st.doodleBrushPx,
        isEraser: () => st.doodleEraser,
        initialDataUrl: st.doodleDataUrl,
        onSnapshot: (phase, url) => {
          if (phase === "before") {
            st.doodleUndo.push(url);
            if (st.doodleUndo.length > 20) st.doodleUndo.shift();
          } else {
            st.doodleDataUrl = url;
          }
        },
      });
      if (!st.doodleDataUrl) {
        drawDoodleStarter(canvas, "heart");
      }
      panelEl.querySelectorAll("[data-dcrayon]").forEach((btn) => {
        btn.addEventListener("click", () => {
          st.doodleEraser = false;
          st.doodleCrayonIdx = Number(btn.dataset.dcrayon);
          panelEl.querySelectorAll("[data-dcrayon]").forEach((b) =>
            b.classList.toggle("active", Number(b.dataset.dcrayon) === st.doodleCrayonIdx)
          );
          panelEl.querySelector("#st-dd-eraser").classList.remove("active");
        });
      });
      panelEl.querySelector("#st-dd-eraser").addEventListener("click", (e) => {
        st.doodleEraser = !st.doodleEraser;
        e.currentTarget.classList.toggle("active", st.doodleEraser);
        panelEl.querySelectorAll("[data-dcrayon]").forEach((b) =>
          b.classList.toggle("active", !st.doodleEraser && Number(b.dataset.dcrayon) === st.doodleCrayonIdx)
        );
      });
      panelEl.querySelectorAll("[data-dbrush]").forEach((btn) => {
        btn.addEventListener("click", () => {
          st.doodleBrushPx = Number(btn.dataset.dbrush);
          panelEl.querySelectorAll("[data-dbrush]").forEach((b) =>
            b.classList.toggle("active", Number(b.dataset.dbrush) === st.doodleBrushPx)
          );
        });
      });
      panelEl.querySelector("#st-dd-undo").addEventListener("click", () => {
        const prev = st.doodleUndo.pop();
        if (!prev) return;
        const im = new Image();
        im.onload = () => {
          c2d.clearRect(0, 0, canvas.width, canvas.height);
          c2d.drawImage(im, 0, 0, canvas.width, canvas.height);
          st.doodleDataUrl = canvas.toDataURL("image/png");
        };
        im.src = prev;
      });
      panelEl.querySelector("#st-dd-clear").addEventListener("click", () => {
        st.doodleUndo.push(canvas.toDataURL("image/png"));
        c2d.clearRect(0, 0, canvas.width, canvas.height);
        st.doodleDataUrl = canvas.toDataURL("image/png");
      });
      panelEl.querySelectorAll("[data-dstarter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          st.doodleUndo.push(canvas.toDataURL("image/png"));
          drawDoodleStarter(canvas, btn.dataset.dstarter);
        });
      });
      bindCardGroup(panelEl, "dstyle", st.doodleStyle, (v) => (st.doodleStyle = v));
      panelEl.querySelector("#st-dd-base").addEventListener("input", (e) => (st.doodleBase = e.target.value));
      panelEl.querySelector("#st-dd-sz").addEventListener("input", (e) => {
        st.doodleSize = Number(e.target.value);
        panelEl.querySelector("#st-dd-sz-lbl").textContent = `${st.doodleSize} mm`;
      });
      return;
    }

    // 3. PIXEL ART 3D
    if (tab === "pixel") {
      panelEl.innerHTML = `
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stDoodleTitleLabel")}</label>
            <input id="st-px-title" class="st-input" type="text" maxlength="18" value="${st.pixelTitle}" />
          </div>
          <div class="st-field">
            <label class="st-label">${t("stPixelGridLabel")}</label>
            <div class="st-grid-2">
              <button type="button" class="st-tool-chip ${st.pixelSize === 12 ? "active" : ""}" data-pxsz="12">12 × 12</button>
              <button type="button" class="st-tool-chip ${st.pixelSize === 16 ? "active" : ""}" data-pxsz="16">16 × 16</button>
            </div>
          </div>
        </div>
        <div class="st-canvas-toolbar">
          ${st.pixelPalette
            .map(
              (hex, i) => `<button type="button" class="st-crayon-btn ${st.pixelCrayon === i + 1 ? "active" : ""}" data-pxcol="${i + 1}" style="background:${hex}" title="Color ${i + 1}"></button>`
            )
            .join("")}
          <button type="button" class="st-tool-chip ${st.pixelCrayon === 0 ? "active" : ""}" data-pxcol="0">${t("stEraser")}</button>
          <button type="button" id="st-px-clear" class="st-tool-chip">${t("stClear")}</button>
        </div>
        <div class="st-canvas-toolbar" style="justify-content:space-between">
          <span style="font-size:11.5px;font-weight:800;color:var(--muted)">${t("stPixelTemplates")}</span>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button type="button" class="st-tool-chip" data-pxtpl="heart">💖</button>
            <button type="button" class="st-tool-chip" data-pxtpl="cat">🐱</button>
            <button type="button" class="st-tool-chip" data-pxtpl="unicorn">🦄</button>
            <button type="button" class="st-tool-chip" data-pxtpl="sword">⚔️</button>
            <button type="button" class="st-tool-chip" data-pxtpl="rainbow">🌈</button>
            <button type="button" class="st-tool-chip" data-pxtpl="star">⭐</button>
          </div>
        </div>
        <div id="st-pixel-board" class="st-pixel-board"></div>
        <div style="text-align:center;font-size:11px;color:var(--muted);font-weight:700">${t("stPixelHint")}</div>
        <div class="st-field">
          <label class="st-label">${t("stStyleLabel")}</label>
          <div class="st-grid-4">
            <button type="button" class="st-card ${st.pixelStyle === "keychain" ? "active" : ""}" data-pxstyle="keychain"><span>🏷️</span><strong>${t("stStyleKeychain").replace("🏷️ ","")}</strong></button>
            <button type="button" class="st-card ${st.pixelStyle === "magnet" ? "active" : ""}" data-pxstyle="magnet"><span>🧲</span><strong>${t("stStyleMagnet").replace("🧲 ","")}</strong></button>
            <button type="button" class="st-card ${st.pixelStyle === "coaster" ? "active" : ""}" data-pxstyle="coaster"><span>☕</span><strong>${t("stStyleCoaster").replace("☕ ","")}</strong></button>
            <button type="button" class="st-card ${st.pixelStyle === "stand" ? "active" : ""}" data-pxstyle="stand"><span>🖼️</span><strong>${t("stStyleStand").replace("🖼️ ","")}</strong></button>
          </div>
        </div>
        <label class="st-check-row">
          <input id="st-px-stepped" type="checkbox" ${st.pixelStepped ? "checked" : ""} />
          <span>${t("stPixelStepped")}</span>
        </label>
      `;

      const board = panelEl.querySelector("#st-pixel-board");
      let paintVal = st.pixelCrayon;

      function paintCell(cell, r, c, val) {
        st.pixelGrid[r][c] = val;
        cell.style.backgroundColor = val > 0 ? st.pixelPalette[val - 1] : "#ffffff";
      }

      function buildBoard() {
        const N = st.pixelSize;
        board.style.gridTemplateColumns = `repeat(${N}, 1fr)`;
        board.innerHTML = "";
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) {
            const cell = document.createElement("div");
            cell.className = "st-pixel-cell";
            cell.dataset.r = String(r);
            cell.dataset.c = String(c);
            const v = st.pixelGrid[r][c] || 0;
            cell.style.backgroundColor = v > 0 ? st.pixelPalette[v - 1] : "#ffffff";
            cell.addEventListener("pointerdown", (ev) => {
              ev.preventDefault();
              pixelIsPainting = true;
              paintVal = ev.button === 2 ? 0 : st.pixelCrayon;
              paintCell(cell, r, c, paintVal);
            });
            cell.addEventListener("pointerenter", () => {
              if (pixelIsPainting) paintCell(cell, r, c, paintVal);
            });
            cell.addEventListener("contextmenu", (ev) => ev.preventDefault());
            board.appendChild(cell);
          }
        }
      }
      board.addEventListener("pointermove", (ev) => {
        if (!pixelIsPainting) return;
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        if (hit && hit.classList && hit.classList.contains("st-pixel-cell")) {
          const rr = Number(hit.dataset.r);
          const cc = Number(hit.dataset.c);
          if (!Number.isNaN(rr) && !Number.isNaN(cc)) {
            paintCell(hit, rr, cc, paintVal);
          }
        }
      });
      buildBoard();

      panelEl.querySelector("#st-px-title").addEventListener("input", (e) => (st.pixelTitle = e.target.value));
      panelEl.querySelectorAll("[data-pxcol]").forEach((btn) => {
        btn.addEventListener("click", () => {
          st.pixelCrayon = Number(btn.dataset.pxcol);
          panelEl.querySelectorAll("[data-pxcol]").forEach((b) =>
            b.classList.toggle("active", Number(b.dataset.pxcol) === st.pixelCrayon)
          );
        });
      });
      panelEl.querySelectorAll("[data-pxsz]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const next = Number(btn.dataset.pxsz);
          if (next === st.pixelSize) return;
          st.pixelSize = next;
          st.pixelGrid = Array.from({ length: next }, () => Array(next).fill(0));
          renderActivePanel();
        });
      });
      panelEl.querySelector("#st-px-clear").addEventListener("click", () => {
        st.pixelGrid = Array.from({ length: st.pixelSize }, () => Array(st.pixelSize).fill(0));
        buildBoard();
      });
      panelEl.querySelectorAll("[data-pxtpl]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tpl = PIXEL_TEMPLATES_12[btn.dataset.pxtpl];
          if (!tpl) return;
          st.pixelGrid = expandTemplate(tpl, st.pixelSize);
          st.pixelTitle = btn.dataset.pxtpl.charAt(0).toUpperCase() + btn.dataset.pxtpl.slice(1);
          panelEl.querySelector("#st-px-title").value = st.pixelTitle;
          buildBoard();
        });
      });
      bindCardGroup(panelEl, "pxstyle", st.pixelStyle, (v) => (st.pixelStyle = v));
      panelEl.querySelector("#st-px-stepped").addEventListener("change", (e) => (st.pixelStepped = e.target.checked));
      return;
    }

    // 4. COOKIE & PLAY-DOH CUTTER
    if (tab === "cutter") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stCutterShapeLabel")}</label>
          ${renderShapeCards(["heart","star","flower","butterfly","dino","unicorn","paw","cat","custom"], "cutshape", st.cutterShape, "st-grid-5")}
        </div>
        <div id="st-cut-draw-box" class="st-field ${st.cutterShape === "custom" ? "" : "hidden"}">
          <div class="st-canvas-toolbar" style="justify-content:space-between">
            <span style="font-size:11.5px;font-weight:800">${t("stCutterDrawHint")}</span>
            <button type="button" id="st-cut-clear" class="st-tool-chip">${t("stClear")}</button>
          </div>
          <div class="st-doodle-wrap">
            <canvas id="st-cut-canvas" class="st-doodle-canvas" width="320" height="320"></canvas>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stSizeLabel")}: <span id="st-cut-sz-lbl">${st.cutterSize} mm</span></label>
          <input id="st-cut-sz" type="range" min="50" max="90" step="5" value="${st.cutterSize}" />
        </div>
        <label class="st-check-row">
          <input id="st-cut-stamp" type="checkbox" ${st.cutterStamp ? "checked" : ""} />
          <span>${t("stCutterStampCheck")}</span>
        </label>
        <div id="st-cut-stxt-wrap" class="st-field ${st.cutterStamp ? "" : "hidden"}">
          <input id="st-cut-stxt" class="st-input" type="text" maxlength="10" value="${st.cutterStampText}" placeholder="${t("stCutterStampText")}" />
        </div>
        ${renderColorInputs([
          { id: "st-cut-c1", val: st.cutterHex, label: t("stColorCutter") },
          { id: "st-cut-c2", val: st.stampHex, label: t("stColorStamp") },
        ])}
      `;
      const drawBox = panelEl.querySelector("#st-cut-draw-box");
      const cutCanvas = panelEl.querySelector("#st-cut-canvas");
      const c2d = setupDrawingCanvas(cutCanvas, {
        getColor: () => "#FF5D8F",
        getSize: () => 14,
        isEraser: () => false,
        initialDataUrl: st.cutterDrawUrl,
        onSnapshot: (ph, url) => { if (ph === "after") st.cutterDrawUrl = url; },
      });
      panelEl.querySelector("#st-cut-clear").addEventListener("click", () => {
        c2d.clearRect(0, 0, cutCanvas.width, cutCanvas.height);
        st.cutterDrawUrl = null;
      });
      bindCardGroup(panelEl, "cutshape", st.cutterShape, (v) => {
        st.cutterShape = v;
        drawBox.classList.toggle("hidden", v !== "custom");
      });
      panelEl.querySelector("#st-cut-sz").addEventListener("input", (e) => {
        st.cutterSize = Number(e.target.value);
        panelEl.querySelector("#st-cut-sz-lbl").textContent = `${st.cutterSize} mm`;
      });
      panelEl.querySelector("#st-cut-stamp").addEventListener("change", (e) => {
        st.cutterStamp = e.target.checked;
        panelEl.querySelector("#st-cut-stxt-wrap").classList.toggle("hidden", !st.cutterStamp);
      });
      panelEl.querySelector("#st-cut-stxt").addEventListener("input", (e) => (st.cutterStampText = e.target.value));
      panelEl.querySelector("#st-cut-c1").addEventListener("input", (e) => (st.cutterHex = e.target.value));
      panelEl.querySelector("#st-cut-c2").addEventListener("input", (e) => (st.stampHex = e.target.value));
      return;
    }

    // 5. BOOKMARK
    if (tab === "bookmark") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stBookmarkText")}</label>
          <input id="st-bm-text" class="st-input st-input-big" type="text" maxlength="16" value="${st.bmText}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stBookmarkTop")}</label>
          ${renderShapeCards(["heart","star","cat","butterfly","crown","cloud","rainbow","paw"], "bmtop", st.bmTop, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-bm-c1", val: st.bmBase, label: t("stColorBase") },
          { id: "st-bm-c2", val: st.bmTextCol, label: t("stColorLetters") },
          { id: "st-bm-c3", val: st.bmAccent, label: t("stColorAccent") },
        ])}
        <label class="st-check-row">
          <input id="st-bm-clip" type="checkbox" ${st.bmClip ? "checked" : ""} />
          <span>${t("stBookmarkClip")}</span>
        </label>
      `;
      panelEl.querySelector("#st-bm-text").addEventListener("input", (e) => (st.bmText = e.target.value));
      bindCardGroup(panelEl, "bmtop", st.bmTop, (v) => (st.bmTop = v));
      panelEl.querySelector("#st-bm-c1").addEventListener("input", (e) => (st.bmBase = e.target.value));
      panelEl.querySelector("#st-bm-c2").addEventListener("input", (e) => (st.bmTextCol = e.target.value));
      panelEl.querySelector("#st-bm-c3").addEventListener("input", (e) => (st.bmAccent = e.target.value));
      panelEl.querySelector("#st-bm-clip").addEventListener("change", (e) => (st.bmClip = e.target.checked));
      return;
    }

    // 6. DOOR & DESK SIGN
    if (tab === "sign") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stSignModeLabel")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.signMode === "door" ? "active" : ""}" data-smode="door"><span>🚪</span><strong>${t("stSignDoor").replace("🚪 ","")}</strong></button>
            <button type="button" class="st-card ${st.signMode === "desk" ? "active" : ""}" data-smode="desk"><span>🖥️</span><strong>${t("stSignDesk").replace("🖥️ ","")}</strong></button>
          </div>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stSignLine1")}</label>
            <input id="st-sg-l1" class="st-input" type="text" maxlength="16" value="${st.signLine1}" />
          </div>
          <div class="st-field">
            <label class="st-label">${t("stSignLine2")}</label>
            <input id="st-sg-l2" class="st-input" type="text" maxlength="16" value="${st.signLine2}" placeholder="${lang === "es" ? "ej. ¡BIENVENIDOS!" : "e.g. KEEP OUT!"}" />
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stSignSideIcons")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 7), "sgicon", st.signIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-sg-c1", val: st.signBase, label: t("stColorBase") },
          { id: "st-sg-c2", val: st.signTextCol, label: t("stColorLetters") },
          { id: "st-sg-c3", val: st.signRim, label: t("stColorRim") },
          { id: "st-sg-c4", val: st.signIconCol, label: t("stColorIcon") },
        ])}
        <label id="st-sg-holes-row" class="st-check-row ${st.signMode === "door" ? "" : "hidden"}">
          <input id="st-sg-holes" type="checkbox" ${st.signHoles ? "checked" : ""} />
          <span>${t("stSignHoles")}</span>
        </label>
      `;
      bindCardGroup(panelEl, "smode", st.signMode, (v) => {
        st.signMode = v;
        panelEl.querySelector("#st-sg-holes-row").classList.toggle("hidden", v !== "door");
      });
      panelEl.querySelector("#st-sg-l1").addEventListener("input", (e) => (st.signLine1 = e.target.value));
      panelEl.querySelector("#st-sg-l2").addEventListener("input", (e) => (st.signLine2 = e.target.value));
      bindCardGroup(panelEl, "sgicon", st.signIcon, (v) => (st.signIcon = v));
      panelEl.querySelector("#st-sg-c1").addEventListener("input", (e) => (st.signBase = e.target.value));
      panelEl.querySelector("#st-sg-c2").addEventListener("input", (e) => (st.signTextCol = e.target.value));
      panelEl.querySelector("#st-sg-c3").addEventListener("input", (e) => (st.signRim = e.target.value));
      panelEl.querySelector("#st-sg-c4").addEventListener("input", (e) => (st.signIconCol = e.target.value));
      panelEl.querySelector("#st-sg-holes").addEventListener("change", (e) => (st.signHoles = e.target.checked));
      return;
    }

    // 7. PENCIL TOPPER
    if (tab === "pencil") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stPencilText")}</label>
          <input id="st-pn-text" class="st-input st-input-big" type="text" maxlength="6" value="${st.pencilText}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stPencilShape")}</label>
          ${renderShapeCards(["heart","star","crown","cat","butterfly","paw","cloud","circle"], "pnshape", st.pencilShape, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-pn-c1", val: st.pencilBase, label: t("stColorBase") },
          { id: "st-pn-c2", val: st.pencilTextCol, label: t("stColorLetters") },
          { id: "st-pn-c3", val: st.pencilRim, label: t("stColorRim") },
        ])}
        <div class="st-tip">${t("stPencilNote")}</div>
      `;
      panelEl.querySelector("#st-pn-text").addEventListener("input", (e) => (st.pencilText = e.target.value));
      bindCardGroup(panelEl, "pnshape", st.pencilShape, (v) => (st.pencilShape = v));
      panelEl.querySelector("#st-pn-c1").addEventListener("input", (e) => (st.pencilBase = e.target.value));
      panelEl.querySelector("#st-pn-c2").addEventListener("input", (e) => (st.pencilTextCol = e.target.value));
      panelEl.querySelector("#st-pn-c3").addEventListener("input", (e) => (st.pencilRim = e.target.value));
      return;
    }

    // 8. SCHOOL RULER & STENCIL
    if (tab === "ruler") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stRulerName")}</label>
          <input id="st-rl-name" class="st-input st-input-big" type="text" maxlength="14" value="${st.rulerName}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stRulerLen")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.rulerLen === 10 ? "active" : ""}" data-rllen="10"><span>🟡</span><strong>${t("stRuler10").replace("🟡 ","")}</strong></button>
            <button type="button" class="st-card ${st.rulerLen === 15 ? "active" : ""}" data-rllen="15"><span>🔵</span><strong>${t("stRuler15").replace("🔵 ","")}</strong></button>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stRulerTheme")}</label>
          <div class="st-grid-3">
            <button type="button" class="st-card ${st.rulerTheme === "stars" ? "active" : ""}" data-rltheme="stars"><span>⭐</span><strong>${t("stThemeStars").replace("⭐ ","")}</strong></button>
            <button type="button" class="st-card ${st.rulerTheme === "nature" ? "active" : ""}" data-rltheme="nature"><span>🦋</span><strong>${t("stThemeNature").replace("🦋 ","")}</strong></button>
            <button type="button" class="st-card ${st.rulerTheme === "magic" ? "active" : ""}" data-rltheme="magic"><span>🌈</span><strong>${t("stThemeMagic").replace("🌈 ","")}</strong></button>
          </div>
        </div>
        ${renderColorInputs([
          { id: "st-rl-c1", val: st.rulerBase, label: t("stColorBase") },
          { id: "st-rl-c2", val: st.rulerTextCol, label: t("stColorLetters") },
          { id: "st-rl-c3", val: st.rulerAccent, label: t("stColorAccent") },
        ])}
      `;
      panelEl.querySelector("#st-rl-name").addEventListener("input", (e) => (st.rulerName = e.target.value));
      bindCardGroup(panelEl, "rllen", st.rulerLen, (v) => (st.rulerLen = Number(v)));
      bindCardGroup(panelEl, "rltheme", st.rulerTheme, (v) => (st.rulerTheme = v));
      panelEl.querySelector("#st-rl-c1").addEventListener("input", (e) => (st.rulerBase = e.target.value));
      panelEl.querySelector("#st-rl-c2").addEventListener("input", (e) => (st.rulerTextCol = e.target.value));
      panelEl.querySelector("#st-rl-c3").addEventListener("input", (e) => (st.rulerAccent = e.target.value));
      return;
    }

    // 9. 3D STAMP
    if (tab === "stamp") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stStampMode")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.stampMode === "text" ? "active" : ""}" data-stpmode="text"><span>✏️</span><strong>${t("stStampTextMode").replace("✏️ ","")}</strong></button>
            <button type="button" class="st-card ${st.stampMode === "image" ? "active" : ""}" data-stpmode="image"><span>📷</span><strong>${t("stStampImgMode").replace("📷 ","")}</strong></button>
          </div>
        </div>
        <div id="st-stp-text-sec" class="${st.stampMode === "text" ? "" : "hidden"}">
          <div class="st-field" style="margin-bottom:10px">
            <label class="st-label">${t("kcNameLabel")}</label>
            <input id="st-stp-text" class="st-input st-input-big" type="text" maxlength="10" value="${st.stampText}" />
          </div>
          <div class="st-field">
            <label class="st-label">${t("stIconLabel")}</label>
            ${renderIconCards(MINI_ICONS.slice(0, 8), "stpicon", st.stampIcon, "st-grid-4")}
          </div>
        </div>
        <div id="st-stp-img-sec" class="${st.stampMode === "image" ? "" : "hidden"}">
          <div class="st-upload-box">
            <label style="font-size:12.5px;font-weight:800">${t("stStampUploadLabel")}</label>
            <input id="st-stp-file" type="file" accept="image/png,image/jpeg,image/webp" />
            ${st.stampImgUrl ? `<img id="st-stp-prev" class="st-upload-preview" src="${st.stampImgUrl}" alt="Stamp preview" />` : `<img id="st-stp-prev" class="st-upload-preview hidden" alt="" />`}
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stStampFrame")}</label>
          ${renderShapeCards(["circle","rect","heart","star"], "stpframe", st.stampFrame, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-stp-c1", val: st.stampBase, label: t("stColorBase") },
          { id: "st-stp-c2", val: st.stampRelief, label: t("stColorRelief") },
        ])}
        <label class="st-check-row">
          <input id="st-stp-mirror" type="checkbox" ${st.stampMirror ? "checked" : ""} />
          <span>${t("stStampMirror")}</span>
        </label>
        <label class="st-check-row">
          <input id="st-stp-handle" type="checkbox" ${st.stampHandle ? "checked" : ""} />
          <span>${t("stStampHandle")}</span>
        </label>
      `;
      bindCardGroup(panelEl, "stpmode", st.stampMode, (v) => {
        st.stampMode = v;
        panelEl.querySelector("#st-stp-text-sec").classList.toggle("hidden", v !== "text");
        panelEl.querySelector("#st-stp-img-sec").classList.toggle("hidden", v !== "image");
      });
      panelEl.querySelector("#st-stp-text").addEventListener("input", (e) => (st.stampText = e.target.value));
      bindCardGroup(panelEl, "stpicon", st.stampIcon, (v) => (st.stampIcon = v));
      bindCardGroup(panelEl, "stpframe", st.stampFrame, (v) => (st.stampFrame = v));
      panelEl.querySelector("#st-stp-file").addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          st.stampImgUrl = String(reader.result || "");
          const prev = panelEl.querySelector("#st-stp-prev");
          prev.src = st.stampImgUrl;
          prev.classList.remove("hidden");
        };
        reader.readAsDataURL(f);
      });
      panelEl.querySelector("#st-stp-c1").addEventListener("input", (e) => (st.stampBase = e.target.value));
      panelEl.querySelector("#st-stp-c2").addEventListener("input", (e) => (st.stampRelief = e.target.value));
      panelEl.querySelector("#st-stp-mirror").addEventListener("change", (e) => (st.stampMirror = e.target.checked));
      panelEl.querySelector("#st-stp-handle").addEventListener("change", (e) => (st.stampHandle = e.target.checked));
      return;
    }

    // 10. BRACELET BEADS
    if (tab === "beads") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stBeadsText")}</label>
          <input id="st-bd-text" class="st-input st-input-big" type="text" maxlength="10" value="${st.beadsText}" />
          <div style="display:flex;gap:6px;justify-content:center">
            <button type="button" class="st-tool-chip" id="st-bd-add-heart">+ ♥</button>
            <button type="button" class="st-tool-chip" id="st-bd-add-star">+ ★</button>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stBeadsShape")}</label>
          ${renderShapeCards(["cube","heart","circle","star"], "bdshape", st.beadsShape, "st-grid-4")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stBeadsSize")}: <span id="st-bd-sz-lbl">${st.beadsSize} mm</span></label>
          <input id="st-bd-sz" type="range" min="11" max="15" step="1" value="${st.beadsSize}" />
        </div>
        ${renderColorInputs([
          { id: "st-bd-c1", val: st.beadsBase, label: t("stColorBase") },
          { id: "st-bd-c2", val: st.beadsTextCol, label: t("stColorLetters") },
        ])}
        <div class="st-tip">${t("stBeadsNote")}</div>
      `;
      const bInp = panelEl.querySelector("#st-bd-text");
      bInp.addEventListener("input", () => (st.beadsText = bInp.value));
      panelEl.querySelector("#st-bd-add-heart").addEventListener("click", () => {
        if (bInp.value.length < 10) { bInp.value += "♥"; st.beadsText = bInp.value; }
      });
      panelEl.querySelector("#st-bd-add-star").addEventListener("click", () => {
        if (bInp.value.length < 10) { bInp.value += "★"; st.beadsText = bInp.value; }
      });
      bindCardGroup(panelEl, "bdshape", st.beadsShape, (v) => (st.beadsShape = v));
      panelEl.querySelector("#st-bd-sz").addEventListener("input", (e) => {
        st.beadsSize = Number(e.target.value);
        panelEl.querySelector("#st-bd-sz-lbl").textContent = `${st.beadsSize} mm`;
      });
      panelEl.querySelector("#st-bd-c1").addEventListener("input", (e) => (st.beadsBase = e.target.value));
      panelEl.querySelector("#st-bd-c2").addEventListener("input", (e) => (st.beadsTextCol = e.target.value));
      return;
    }

    // 11. MEDALS & COASTERS
    if (tab === "medal") {
      const medalIcons = [
        { id: "trophy", ico: "🏆", en: "Trophy", es: "Trofeo" },
        { id: "star", ico: "⭐", en: "Star", es: "Estrella" },
        { id: "heart", ico: "💖", en: "Heart", es: "Corazón" },
        { id: "crown", ico: "👑", en: "Crown", es: "Corona" },
        { id: "paw", ico: "🐾", en: "Paw", es: "Huella" },
        { id: "flower", ico: "🌸", en: "Flower", es: "Flor" },
        { id: "rainbow", ico: "🌈", en: "Rainbow", es: "Arcoíris" },
        { id: "none", ico: "🚫", en: "Text only", es: "Solo texto" },
      ];
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stMedalMode")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.medalMode === "medal" ? "active" : ""}" data-mdmode="medal"><span>🏅</span><strong>${t("stMedalAward").replace("🏅 ","")}</strong></button>
            <button type="button" class="st-card ${st.medalMode === "coaster" ? "active" : ""}" data-mdmode="coaster"><span>🌈</span><strong>${t("stMedalCoaster").replace("🌈 ","")}</strong></button>
          </div>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stMedalTitle")}</label>
            <input id="st-md-title" class="st-input" type="text" maxlength="10" value="${st.medalTitle}" />
          </div>
          <div id="st-md-sub-wrap" class="st-field ${st.medalMode === "medal" ? "" : "hidden"}">
            <label class="st-label">${t("stMedalSub")}</label>
            <input id="st-md-sub" class="st-input" type="text" maxlength="14" value="${st.medalSub}" />
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stMedalShape")}</label>
          ${renderShapeCards(["scallop","circle","star","flower","hexagon"], "mdshape", st.medalShape, "st-grid-5")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stMedalIcon")}</label>
          ${renderIconCards(medalIcons, "mdicon", st.medalIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-md-c1", val: st.medalBase, label: t("stColorBase") },
          { id: "st-md-c2", val: st.medalTextCol, label: t("stColorLetters") },
          { id: "st-md-c3", val: st.medalRim, label: t("stColorRim") },
          { id: "st-md-c4", val: st.medalAccent, label: t("stColorAccent") },
        ])}
      `;
      bindCardGroup(panelEl, "mdmode", st.medalMode, (v) => {
        st.medalMode = v;
        if (v === "coaster" && st.medalIcon === "trophy") st.medalIcon = "rainbow";
        if (v === "medal" && st.medalIcon === "rainbow") st.medalIcon = "trophy";
        renderActivePanel();
      });
      panelEl.querySelector("#st-md-title").addEventListener("input", (e) => (st.medalTitle = e.target.value));
      panelEl.querySelector("#st-md-sub").addEventListener("input", (e) => (st.medalSub = e.target.value));
      bindCardGroup(panelEl, "mdshape", st.medalShape, (v) => (st.medalShape = v));
      bindCardGroup(panelEl, "mdicon", st.medalIcon, (v) => (st.medalIcon = v));
      panelEl.querySelector("#st-md-c1").addEventListener("input", (e) => (st.medalBase = e.target.value));
      panelEl.querySelector("#st-md-c2").addEventListener("input", (e) => (st.medalTextCol = e.target.value));
      panelEl.querySelector("#st-md-c3").addEventListener("input", (e) => (st.medalRim = e.target.value));
      panelEl.querySelector("#st-md-c4").addEventListener("input", (e) => (st.medalAccent = e.target.value));
      return;
    }

    // 12. SHOE CHARMS (CROCS JIBBITZ)
    if (tab === "charm") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stCharmText")}</label>
          <input id="st-ch-text" class="st-input st-input-big" type="text" maxlength="5" value="${st.charmText}" placeholder="M" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stCharmShape")}</label>
          ${renderShapeCards(["circle","heart","star","cloud","cat","butterfly","flower","rainbow"], "chshape", st.charmShape, "st-grid-4")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stCharmIcon")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 8), "chicon", st.charmIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-ch-c1", val: st.charmBase, label: t("stColorBase") },
          { id: "st-ch-c2", val: st.charmTextCol, label: t("stColorLetters") },
          { id: "st-ch-c3", val: st.charmRim, label: t("stColorRim") },
        ])}
        <div class="st-tip">${t("stCharmNote")}</div>
      `;
      panelEl.querySelector("#st-ch-text").addEventListener("input", (e) => (st.charmText = e.target.value));
      bindCardGroup(panelEl, "chshape", st.charmShape, (v) => (st.charmShape = v));
      bindCardGroup(panelEl, "chicon", st.charmIcon, (v) => (st.charmIcon = v));
      panelEl.querySelector("#st-ch-c1").addEventListener("input", (e) => (st.charmBase = e.target.value));
      panelEl.querySelector("#st-ch-c2").addEventListener("input", (e) => (st.charmTextCol = e.target.value));
      panelEl.querySelector("#st-ch-c3").addEventListener("input", (e) => (st.charmRim = e.target.value));
      return;
    }

    // 13. 3D PUZZLE
    if (tab === "puzzle") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-pz-text" class="st-input st-input-big" type="text" maxlength="12" value="${st.puzText}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stPuzzlePieces")}</label>
          <div class="st-grid-3">
            <button type="button" class="st-card ${st.puzPieces === 4 ? "active" : ""}" data-pzcnt="4"><span>🧩</span><strong>4 (2×2)</strong></button>
            <button type="button" class="st-card ${st.puzPieces === 6 ? "active" : ""}" data-pzcnt="6"><span>🧩</span><strong>6 (3×2)</strong></button>
            <button type="button" class="st-card ${st.puzPieces === 9 ? "active" : ""}" data-pzcnt="9"><span>🧩</span><strong>9 (3×3)</strong></button>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stPuzzleShape")}</label>
          ${renderShapeCards(["rect","heart","circle"], "pzshape", st.puzShape, "st-grid-3")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stIconLabel")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 7).concat([{ id: "rainbow", ico: "🌈", en: "Rainbow", es: "Arcoíris" }]), "pzicon", st.puzIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-pz-c1", val: st.puzBase, label: t("stColorBase") },
          { id: "st-pz-c2", val: st.puzTextCol, label: t("stColorLetters") },
          { id: "st-pz-c3", val: st.puzRim, label: t("stColorRim") },
          { id: "st-pz-c4", val: st.puzIconCol, label: t("stColorIcon") },
        ])}
      `;
      panelEl.querySelector("#st-pz-text").addEventListener("input", (e) => (st.puzText = e.target.value));
      bindCardGroup(panelEl, "pzcnt", st.puzPieces, (v) => (st.puzPieces = Number(v)));
      bindCardGroup(panelEl, "pzshape", st.puzShape, (v) => (st.puzShape = v));
      bindCardGroup(panelEl, "pzicon", st.puzIcon, (v) => (st.puzIcon = v));
      panelEl.querySelector("#st-pz-c1").addEventListener("input", (e) => (st.puzBase = e.target.value));
      panelEl.querySelector("#st-pz-c2").addEventListener("input", (e) => (st.puzTextCol = e.target.value));
      panelEl.querySelector("#st-pz-c3").addEventListener("input", (e) => (st.puzRim = e.target.value));
      panelEl.querySelector("#st-pz-c4").addEventListener("input", (e) => (st.puzIconCol = e.target.value));
      return;
    }

    // 14. GYRO FIDGET
    if (tab === "fidget") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcShapeLabel")}</label>
          ${renderShapeCards(["circle","heart","star","flower","hexagon"], "fdshape", st.fidShape, "st-grid-5")}
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stFidgetRings")}</label>
            <div class="st-grid-2">
              <button type="button" class="st-card ${st.fidRings === 3 ? "active" : ""}" data-fdrings="3"><span>🌀</span><strong>3</strong></button>
              <button type="button" class="st-card ${st.fidRings === 4 ? "active" : ""}" data-fdrings="4"><span>🌀</span><strong>4</strong></button>
            </div>
          </div>
          <div class="st-field">
            <label class="st-label">${t("stFidgetCenter")}</label>
            <input id="st-fd-txt" class="st-input st-input-big" type="text" maxlength="3" value="${st.fidText}" placeholder="M" />
          </div>
        </div>
        ${renderColorInputs([
          { id: "st-fd-c1", val: st.fidColors[0], label: "Ring 1" },
          { id: "st-fd-c2", val: st.fidColors[1], label: "Ring 2" },
          { id: "st-fd-c3", val: st.fidColors[2], label: "Ring 3" },
          { id: "st-fd-c4", val: st.fidColors[3], label: "Ring 4" },
        ])}
        <div class="st-tip">${t("stFidgetNote")}</div>
      `;
      bindCardGroup(panelEl, "fdshape", st.fidShape, (v) => (st.fidShape = v));
      bindCardGroup(panelEl, "fdrings", st.fidRings, (v) => (st.fidRings = Number(v)));
      panelEl.querySelector("#st-fd-txt").addEventListener("input", (e) => (st.fidText = e.target.value));
      [0, 1, 2, 3].forEach((i) => {
        panelEl.querySelector(`#st-fd-c${i + 1}`).addEventListener("input", (e) => (st.fidColors[i] = e.target.value));
      });
      return;
    }

    // 15. CAKE & CUPCAKE TOPPERS
    if (tab === "caketopper") {
      const cakeIcons = [
        { id: "crown", ico: "👑", en: "Crown", es: "Corona" },
        { id: "star", ico: "⭐", en: "Star", es: "Estrella" },
        { id: "heart", ico: "💖", en: "Heart", es: "Corazón" },
        { id: "butterfly", ico: "🦋", en: "Butterfly", es: "Mariposa" },
        { id: "rainbow", ico: "🌈", en: "Rainbow", es: "Arcoíris" },
        { id: "none", ico: "🚫", en: "None", es: "Sin" },
      ];
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stCakeMode")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.cakeMode === "cake" ? "active" : ""}" data-ckmode="cake"><span>🎂</span><strong>${t("stCakeBig").replace("🎂 ","")}</strong></button>
            <button type="button" class="st-card ${st.cakeMode === "cupcake" ? "active" : ""}" data-ckmode="cupcake"><span>🧁</span><strong>${t("stCakeCup").replace("🧁 ","")}</strong></button>
          </div>
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stSignLine1")}</label>
            <input id="st-ck-l1" class="st-input" type="text" maxlength="14" value="${st.cakeLine1}" />
          </div>
          <div class="st-field">
            <label class="st-label">${t("stSignLine2")}</label>
            <input id="st-ck-l2" class="st-input" type="text" maxlength="12" value="${st.cakeLine2}" />
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stCakeTopIcon")}</label>
          ${renderIconCards(cakeIcons, "ckicon", st.cakeIcon, "st-grid-3")}
        </div>
        ${renderColorInputs([
          { id: "st-ck-c1", val: st.cakeBase, label: t("stColorBase") },
          { id: "st-ck-c2", val: st.cakeTextCol, label: t("stColorLetters") },
          { id: "st-ck-c3", val: st.cakeRim, label: t("stColorRim") },
          { id: "st-ck-c4", val: st.cakeIconCol, label: t("stColorIcon") },
        ])}
      `;
      bindCardGroup(panelEl, "ckmode", st.cakeMode, (v) => (st.cakeMode = v));
      panelEl.querySelector("#st-ck-l1").addEventListener("input", (e) => (st.cakeLine1 = e.target.value));
      panelEl.querySelector("#st-ck-l2").addEventListener("input", (e) => (st.cakeLine2 = e.target.value));
      bindCardGroup(panelEl, "ckicon", st.cakeIcon, (v) => (st.cakeIcon = v));
      panelEl.querySelector("#st-ck-c1").addEventListener("input", (e) => (st.cakeBase = e.target.value));
      panelEl.querySelector("#st-ck-c2").addEventListener("input", (e) => (st.cakeTextCol = e.target.value));
      panelEl.querySelector("#st-ck-c3").addEventListener("input", (e) => (st.cakeRim = e.target.value));
      panelEl.querySelector("#st-ck-c4").addEventListener("input", (e) => (st.cakeIconCol = e.target.value));
      return;
    }

    // 16. TIC-TAC-TOE GAME
    if (tab === "tictactoe") {
      const tttChoices = [
        { id: "heart", ico: "💖", en: "Heart", es: "Corazón" },
        { id: "star", ico: "⭐", en: "Star", es: "Estrella" },
        { id: "cat", ico: "🐱", en: "Cat", es: "Gatito" },
        { id: "paw", ico: "🐾", en: "Paw", es: "Huella" },
        { id: "crown", ico: "👑", en: "Crown", es: "Corona" },
        { id: "flower", ico: "🌸", en: "Flower", es: "Flor" },
        { id: "X", ico: "❌", en: "X", es: "X" },
        { id: "O", ico: "⭕", en: "O", es: "O" },
      ];
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stTttP1")}</label>
          ${renderIconCards(tttChoices, "tttp1", st.tttP1, "st-grid-4")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stTttP2")}</label>
          ${renderIconCards(tttChoices, "tttp2", st.tttP2, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-tt-c1", val: st.tttBoard, label: t("stTttBoardCol") },
          { id: "st-tt-c2", val: st.tttGrid, label: t("stTttGridCol") },
          { id: "st-tt-c3", val: st.tttP1Col, label: t("stTttP1Col") },
          { id: "st-tt-c4", val: st.tttP2Col, label: t("stTttP2Col") },
        ])}
      `;
      bindCardGroup(panelEl, "tttp1", st.tttP1, (v) => (st.tttP1 = v));
      bindCardGroup(panelEl, "tttp2", st.tttP2, (v) => (st.tttP2 = v));
      panelEl.querySelector("#st-tt-c1").addEventListener("input", (e) => (st.tttBoard = e.target.value));
      panelEl.querySelector("#st-tt-c2").addEventListener("input", (e) => (st.tttGrid = e.target.value));
      panelEl.querySelector("#st-tt-c3").addEventListener("input", (e) => (st.tttP1Col = e.target.value));
      panelEl.querySelector("#st-tt-c4").addEventListener("input", (e) => (st.tttP2Col = e.target.value));
      return;
    }

    // 17. MAGIC PHOTO LITHOPHANE
    if (tab === "lithophane") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stDoodleTitleLabel")}</label>
          <input id="st-lt-title" class="st-input" type="text" maxlength="16" value="${st.lithoTitle}" />
        </div>
        <div class="st-upload-box">
          <label style="font-size:12.5px;font-weight:800">${t("stLithoUpload")}</label>
          <input id="st-lt-file" type="file" accept="image/png,image/jpeg,image/webp" />
          ${st.lithoImgUrl ? `<img id="st-lt-prev" class="st-upload-preview" src="${st.lithoImgUrl}" alt="Photo" />` : `<img id="st-lt-prev" class="st-upload-preview hidden" alt="" />`}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stLithoStyle")}</label>
          <div class="st-grid-3">
            <button type="button" class="st-card ${st.lithoStyle === "keychain" ? "active" : ""}" data-ltstyle="keychain"><span>🏷️</span><strong>${t("stLithoKeychain").replace("🏷️ ","")}</strong></button>
            <button type="button" class="st-card ${st.lithoStyle === "suncatcher" ? "active" : ""}" data-ltstyle="suncatcher"><span>🪟</span><strong>${t("stLithoSun").replace("🪟 ","")}</strong></button>
            <button type="button" class="st-card ${st.lithoStyle === "desk" ? "active" : ""}" data-ltstyle="desk"><span>🖼️</span><strong>${t("stLithoDesk").replace("🖼️ ","")}</strong></button>
          </div>
        </div>
        ${renderColorInputs([
          { id: "st-lt-c1", val: st.lithoFrame, label: "Photo (White)" },
          { id: "st-lt-c2", val: st.lithoBorder, label: t("stColorRim") },
        ])}
        <div class="st-tip">${t("stLithoNote")}</div>
      `;
      panelEl.querySelector("#st-lt-title").addEventListener("input", (e) => (st.lithoTitle = e.target.value));
      panelEl.querySelector("#st-lt-file").addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          st.lithoImgUrl = String(reader.result || "");
          const prev = panelEl.querySelector("#st-lt-prev");
          prev.src = st.lithoImgUrl;
          prev.classList.remove("hidden");
        };
        reader.readAsDataURL(f);
      });
      bindCardGroup(panelEl, "ltstyle", st.lithoStyle, (v) => (st.lithoStyle = v));
      panelEl.querySelector("#st-lt-c1").addEventListener("input", (e) => (st.lithoFrame = e.target.value));
      panelEl.querySelector("#st-lt-c2").addEventListener("input", (e) => (st.lithoBorder = e.target.value));
      return;
    }

    // 18. TREASURE BOX + LID
    if (tab === "trinketbox") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-bx-text" class="st-input st-input-big" type="text" maxlength="10" value="${st.boxText}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stBoxShape")}</label>
          ${renderShapeCards(["heart","circle","rect","star","flower"], "bxshape", st.boxShape, "st-grid-5")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stIconLabel")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 7), "bxicon", st.boxIcon, "st-grid-4")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stSizeLabel")}: <span id="st-bx-sz-lbl">${st.boxSize} mm</span></label>
          <input id="st-bx-sz" type="range" min="54" max="76" step="2" value="${st.boxSize}" />
        </div>
        ${renderColorInputs([
          { id: "st-bx-c1", val: st.boxCol, label: t("stBoxCol") },
          { id: "st-bx-c2", val: st.boxLidCol, label: t("stLidCol") },
          { id: "st-bx-c3", val: st.boxTextCol, label: t("stColorLetters") },
          { id: "st-bx-c4", val: st.boxAccentCol, label: t("stColorAccent") },
        ])}
        <div class="st-tip">${t("stBoxNote")}</div>
      `;
      panelEl.querySelector("#st-bx-text").addEventListener("input", (e) => (st.boxText = e.target.value));
      bindCardGroup(panelEl, "bxshape", st.boxShape, (v) => (st.boxShape = v));
      bindCardGroup(panelEl, "bxicon", st.boxIcon, (v) => (st.boxIcon = v));
      panelEl.querySelector("#st-bx-sz").addEventListener("input", (e) => {
        st.boxSize = Number(e.target.value);
        panelEl.querySelector("#st-bx-sz-lbl").textContent = `${st.boxSize} mm`;
      });
      panelEl.querySelector("#st-bx-c1").addEventListener("input", (e) => (st.boxCol = e.target.value));
      panelEl.querySelector("#st-bx-c2").addEventListener("input", (e) => (st.boxLidCol = e.target.value));
      panelEl.querySelector("#st-bx-c3").addEventListener("input", (e) => (st.boxTextCol = e.target.value));
      panelEl.querySelector("#st-bx-c4").addEventListener("input", (e) => (st.boxAccentCol = e.target.value));
      return;
    }

    // 19. PHOTO FRAME
    if (tab === "photoframe") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-fr-text" class="st-input st-input-big" type="text" maxlength="14" value="${st.frameText}" />
        </div>
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stFrameFormat")}</label>
            <div class="st-grid-2">
              <button type="button" class="st-card ${st.frameFormat === "instax" ? "active" : ""}" data-frfmt="instax"><span>📷</span><strong>Instax</strong></button>
              <button type="button" class="st-card ${st.frameFormat === "square" ? "active" : ""}" data-frfmt="square"><span>⬜</span><strong>62×62</strong></button>
            </div>
          </div>
          <div class="st-field">
            <label class="st-label">${t("stFrameMount")}</label>
            <div class="st-grid-2">
              <button type="button" class="st-card ${st.frameMount === "desk" ? "active" : ""}" data-frmnt="desk"><span>🖼️</span><strong>${t("stFrameDesk").replace("🖼️ ","")}</strong></button>
              <button type="button" class="st-card ${st.frameMount === "magnet" ? "active" : ""}" data-frmnt="magnet"><span>🧲</span><strong>${t("stFrameMag").replace("🧲 ","")}</strong></button>
            </div>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stIconLabel")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 7), "fricon", st.frameIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-fr-c1", val: st.frameBase, label: t("stColorBase") },
          { id: "st-fr-c2", val: st.frameTextCol, label: t("stColorLetters") },
          { id: "st-fr-c3", val: st.frameRim, label: t("stColorRim") },
          { id: "st-fr-c4", val: st.frameIconCol, label: t("stColorIcon") },
        ])}
      `;
      panelEl.querySelector("#st-fr-text").addEventListener("input", (e) => (st.frameText = e.target.value));
      bindCardGroup(panelEl, "frfmt", st.frameFormat, (v) => (st.frameFormat = v));
      bindCardGroup(panelEl, "frmnt", st.frameMount, (v) => (st.frameMount = v));
      bindCardGroup(panelEl, "fricon", st.frameIcon, (v) => (st.frameIcon = v));
      panelEl.querySelector("#st-fr-c1").addEventListener("input", (e) => (st.frameBase = e.target.value));
      panelEl.querySelector("#st-fr-c2").addEventListener("input", (e) => (st.frameTextCol = e.target.value));
      panelEl.querySelector("#st-fr-c3").addEventListener("input", (e) => (st.frameRim = e.target.value));
      panelEl.querySelector("#st-fr-c4").addEventListener("input", (e) => (st.frameIconCol = e.target.value));
      return;
    }

    // 20. PHONE STAND
    if (tab === "phonestand") {
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-ps-text" class="st-input st-input-big" type="text" maxlength="12" value="${st.standText}" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("stStandTop")}</label>
          ${renderShapeCards(["cat","heart","crown","cloud","round"], "pstop", st.standTop, "st-grid-5")}
        </div>
        <div class="st-field">
          <label class="st-label">${t("stIconLabel")}</label>
          ${renderIconCards(MINI_ICONS.slice(0, 7), "psicon", st.standIcon, "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-ps-c1", val: st.standBase, label: t("stColorBase") },
          { id: "st-ps-c2", val: st.standTextCol, label: t("stColorLetters") },
          { id: "st-ps-c3", val: st.standAccent, label: t("stColorAccent") },
        ])}
        <div class="st-tip">${t("stStandNote")}</div>
      `;
      panelEl.querySelector("#st-ps-text").addEventListener("input", (e) => (st.standText = e.target.value));
      bindCardGroup(panelEl, "pstop", st.standTop, (v) => (st.standTop = v));
      bindCardGroup(panelEl, "psicon", st.standIcon, (v) => (st.standIcon = v));
      panelEl.querySelector("#st-ps-c1").addEventListener("input", (e) => (st.standBase = e.target.value));
      panelEl.querySelector("#st-ps-c2").addEventListener("input", (e) => (st.standTextCol = e.target.value));
      panelEl.querySelector("#st-ps-c3").addEventListener("input", (e) => (st.standAccent = e.target.value));
      return;
    }

    // 21. PET ID TAG
    if (tab === "pettag") {
      panelEl.innerHTML = `
        <div class="st-grid-2">
          <div class="st-field">
            <label class="st-label">${t("stPetName")}</label>
            <input id="st-pt-name" class="st-input" type="text" maxlength="12" value="${st.petName}" placeholder="LUNA" />
          </div>
          <div class="st-field">
            <label class="st-label">${t("stPetPhone")}</label>
            <input id="st-pt-phone" class="st-input" type="text" maxlength="15" value="${st.petPhone}" placeholder="555-1234" />
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("stPetShape")}</label>
          ${renderShapeCards(["bone","paw","heart","fish","circle"], "ptshape", st.petShape, "st-grid-5")}
        </div>
        ${renderColorInputs([
          { id: "st-pt-c1", val: st.petBase, label: t("stColorBase") },
          { id: "st-pt-c2", val: st.petTextCol, label: t("stColorLetters") },
          { id: "st-pt-c3", val: st.petRim, label: t("stColorRim") },
        ])}
      `;
      panelEl.querySelector("#st-pt-name").addEventListener("input", (e) => (st.petName = e.target.value));
      panelEl.querySelector("#st-pt-phone").addEventListener("input", (e) => (st.petPhone = e.target.value));
      bindCardGroup(panelEl, "ptshape", st.petShape, (v) => (st.petShape = v));
      panelEl.querySelector("#st-pt-c1").addEventListener("input", (e) => (st.petBase = e.target.value));
      panelEl.querySelector("#st-pt-c2").addEventListener("input", (e) => (st.petTextCol = e.target.value));
      panelEl.querySelector("#st-pt-c3").addEventListener("input", (e) => (st.petRim = e.target.value));
      return;
    }

    // 22. HAIR CLIPS & PARTY GLASSES
    if (tab === "hair_glasses") {
      const shapes = st.hairMode === "glasses" ? ["heart","star","cat"] : ["bow","heart","star","butterfly","crown","flower","cat"];
      if (!shapes.includes(st.hairShape)) st.hairShape = shapes[0];
      panelEl.innerHTML = `
        <div class="st-field">
          <label class="st-label">${t("stHairMode")}</label>
          <div class="st-grid-2">
            <button type="button" class="st-card ${st.hairMode === "hairclip" ? "active" : ""}" data-hrmode="hairclip"><span>🎀</span><strong>${t("stHairClipMode").replace("🎀 ","")}</strong></button>
            <button type="button" class="st-card ${st.hairMode === "glasses" ? "active" : ""}" data-hrmode="glasses"><span>🕶️</span><strong>${t("stGlassesMode").replace("🕶️ ","")}</strong></button>
          </div>
        </div>
        <div class="st-field">
          <label class="st-label">${t("kcNameLabel")}</label>
          <input id="st-hr-text" class="st-input st-input-big" type="text" maxlength="8" value="${st.hairText}" placeholder="MIA" />
        </div>
        <div class="st-field">
          <label class="st-label">${t("kcShapeLabel")}</label>
          ${renderShapeCards(shapes, "hrshape", st.hairShape, shapes.length <= 3 ? "st-grid-3" : "st-grid-4")}
        </div>
        ${renderColorInputs([
          { id: "st-hr-c1", val: st.hairBase, label: t("stColorBase") },
          { id: "st-hr-c2", val: st.hairAccent, label: t("stColorLetters") },
          { id: "st-hr-c3", val: st.hairRim, label: t("stColorRim") },
        ])}
        <div class="st-tip">${t("stHairNote")}</div>
      `;
      bindCardGroup(panelEl, "hrmode", st.hairMode, (v) => {
        st.hairMode = v;
        renderActivePanel();
      });
      panelEl.querySelector("#st-hr-text").addEventListener("input", (e) => (st.hairText = e.target.value));
      bindCardGroup(panelEl, "hrshape", st.hairShape, (v) => (st.hairShape = v));
      panelEl.querySelector("#st-hr-c1").addEventListener("input", (e) => (st.hairBase = e.target.value));
      panelEl.querySelector("#st-hr-c2").addEventListener("input", (e) => (st.hairAccent = e.target.value));
      panelEl.querySelector("#st-hr-c3").addEventListener("input", (e) => (st.hairRim = e.target.value));
    }
  }

  function buildPayload() {
    const base = {
      kind: st.activeTab,
      printer_id: getPrinterId(),
      copies: 1,
      lang: getLang(),
    };
    switch (st.activeTab) {
      case "keychain":
        return { ...base, text: st.kcText, shape: st.kcShape, icon: st.kcIcon, include_ring: st.kcRing, base_hex: st.kcBase, text_hex: st.kcTextCol, rim_hex: st.kcRim, icon_hex: st.kcIconCol };
      case "doodle":
        return { ...base, image_b64: st.doodleDataUrl || "", title: st.doodleTitle, style: st.doodleStyle, size_mm: st.doodleSize, base_hex: st.doodleBase, palette_hex: st.doodlePalette };
      case "pixel":
        return { ...base, grid: st.pixelGrid, title: st.pixelTitle, palette_hex: st.pixelPalette, style: st.pixelStyle, stepped_relief: st.pixelStepped };
      case "cutter":
        return { ...base, shape: st.cutterShape, size_mm: st.cutterSize, include_stamp: st.cutterStamp, stamp_text: st.cutterStampText, custom_image_b64: st.cutterDrawUrl, cutter_hex: st.cutterHex, stamp_hex: st.stampHex };
      case "bookmark":
        return { ...base, text: st.bmText, top_shape: st.bmTop, include_clip: st.bmClip, base_hex: st.bmBase, text_hex: st.bmTextCol, accent_hex: st.bmAccent };
      case "sign":
        return { ...base, line1: st.signLine1, line2: st.signLine2, mode: st.signMode, side_icon: st.signIcon, hanging_holes: st.signHoles, base_hex: st.signBase, text_hex: st.signTextCol, rim_hex: st.signRim, icon_hex: st.signIconCol };
      case "pencil":
        return { ...base, text: st.pencilText, shape: st.pencilShape, base_hex: st.pencilBase, text_hex: st.pencilTextCol, rim_hex: st.pencilRim };
      case "ruler":
        return { ...base, name: st.rulerName, length_cm: st.rulerLen, stencil_theme: st.rulerTheme, base_hex: st.rulerBase, text_hex: st.rulerTextCol, accent_hex: st.rulerAccent };
      case "stamp":
        return { ...base, mode: st.stampMode, text: st.stampText, icon: st.stampIcon, frame: st.stampFrame, image_b64: st.stampImgUrl, mirror: st.stampMirror, include_handle: st.stampHandle, base_hex: st.stampBase, relief_hex: st.stampRelief };
      case "beads":
        return { ...base, text: st.beadsText, shape: st.beadsShape, bead_mm: st.beadsSize, base_hex: st.beadsBase, text_hex: st.beadsTextCol };
      case "medal":
        return { ...base, mode: st.medalMode, title: st.medalTitle, subtitle: st.medalSub, shape: st.medalShape, icon: st.medalIcon, base_hex: st.medalBase, text_hex: st.medalTextCol, rim_hex: st.medalRim, accent_hex: st.medalAccent };
      case "charm":
        return { ...base, text: st.charmText, shape: st.charmShape, icon: st.charmIcon, base_hex: st.charmBase, text_hex: st.charmTextCol, rim_hex: st.charmRim };
      case "puzzle":
        return { ...base, text: st.puzText, pieces_count: st.puzPieces, shape: st.puzShape, icon: st.puzIcon, base_hex: st.puzBase, text_hex: st.puzTextCol, rim_hex: st.puzRim, icon_hex: st.puzIconCol };
      case "fidget":
        return { ...base, shape: st.fidShape, rings: st.fidRings, center_text: st.fidText, colors: st.fidColors };
      case "caketopper":
        return { ...base, mode: st.cakeMode, line1: st.cakeLine1, line2: st.cakeLine2, top_icon: st.cakeIcon, base_hex: st.cakeBase, text_hex: st.cakeTextCol, rim_hex: st.cakeRim, icon_hex: st.cakeIconCol };
      case "tictactoe":
        return { ...base, p1_symbol: st.tttP1, p2_symbol: st.tttP2, board_hex: st.tttBoard, grid_hex: st.tttGrid, p1_hex: st.tttP1Col, p2_hex: st.tttP2Col };
      case "lithophane":
        return { ...base, image_b64: st.lithoImgUrl || "", title: st.lithoTitle, style: st.lithoStyle, frame_hex: st.lithoFrame, border_hex: st.lithoBorder };
      case "trinketbox":
        return { ...base, text: st.boxText, shape: st.boxShape, icon: st.boxIcon, size_mm: st.boxSize, box_hex: st.boxCol, lid_hex: st.boxLidCol, text_hex: st.boxTextCol, accent_hex: st.boxAccentCol };
      case "photoframe":
        return { ...base, text: st.frameText, photo_format: st.frameFormat, mount: st.frameMount, corner_icon: st.frameIcon, base_hex: st.frameBase, text_hex: st.frameTextCol, rim_hex: st.frameRim, icon_hex: st.frameIconCol };
      case "phonestand":
        return { ...base, text: st.standText, top_style: st.standTop, icon: st.standIcon, base_hex: st.standBase, text_hex: st.standTextCol, accent_hex: st.standAccent };
      case "pettag":
        return { ...base, pet_name: st.petName, phone: st.petPhone, shape: st.petShape, base_hex: st.petBase, text_hex: st.petTextCol, rim_hex: st.petRim };
      case "hair_glasses":
        return { ...base, mode: st.hairMode, text: st.hairText, shape: st.hairShape, base_hex: st.hairBase, accent_hex: st.hairAccent, rim_hex: st.hairRim };
      default:
        return base;
    }
  }

  async function submitStudio() {
    const payload = buildPayload();
    modal.classList.add("hidden");
    setBusy(true, t("studioBusyTitle"), t("studioBusySub"));
    try {
      const summary = await apiJson("/api/create-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await onModelCreated(summary);
      showToast(t("studioCreatedToast", { name: summary.display_name }), 3800);
    } catch (err) {
      showToast(t("toastOopsPrefix") + err.message, 4500);
      modal.classList.remove("hidden");
    } finally {
      setBusy(false);
    }
  }

  function open(tabId = null) {
    if (tabId && TABS.some((x) => x.id === tabId)) {
      st.activeTab = tabId;
    }
    // Auto-select 10cm ruler for Polaroid or 15cm for Snapmaker U1 on first open
    if (st.activeTab === "ruler") {
      st.rulerLen = getPrinterId() === "snapmaker_u1" ? 15 : 10;
    }
    renderNav();
    renderActivePanel();
    panelEl.scrollTop = 0;
    modal.classList.remove("hidden");
    requestAnimationFrame(() => {
      const activeBtn = navEl.querySelector(".studio-nav-btn.active");
      if (activeBtn) activeBtn.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    });
  }

  function close() {
    modal.classList.add("hidden");
  }

  function refreshLanguage() {
    if (!modal.classList.contains("hidden")) {
      renderNav();
      renderActivePanel();
    }
  }

  btnClose.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  btnSyncU1.addEventListener("click", syncColorsFromU1);
  if (btnSurprise) btnSurprise.addEventListener("click", surpriseMe);
  btnCreate.addEventListener("click", submitStudio);

  return { open, close, refreshLanguage };
}

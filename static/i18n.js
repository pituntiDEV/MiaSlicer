/**
 * Diccionario bilingüe completo de MiaSlicer (Inglés por defecto + Español).
 */

export const I18N = {
  en: {
    pageTitle: "MiaSlicer — My 3D Toy Workshop",
    brandSub: "My magical 3D toy workshop",
    statusChecking: "Checking printer...",
    statusDisconnected: "Offline",
    panelBtn: "📺 Panel",
    dadBtn: "Dad",
    dadBtnTitle: "Dad's Settings",
    dropTitle: "Drop your 3D toy right here!",
    dropSub: "Works with MakerWorld (.3mf) and .stl files",

    step1Title: "Pick your toy",
    btnLatestTitle: "Grab my latest download",
    btnLatestHintDefault: "Checks Downloads & Mia's Folder",
    btnLatestEmpty: "No downloads found yet",
    btnBrowse: "📂 Browse file",
    btnRefreshTitle: "Refresh download list",
    piecesHeader: "🧩 This file has multiple pieces:",
    recentHeader: "🧸 Your recent toys",
    recentLoading: "Looking for toys in Downloads...",
    recentError: "Couldn't load downloads list",
    recentEmptyHtml:
      'No <strong>.3mf</strong> or <strong>.stl</strong> files yet.<br/>Download a toy on MakerWorld or drop it here!',

    emptyTitle: "Hi Mia!",
    emptyBodyHtml:
      'Download a toy from <strong>MakerWorld</strong> and click<br /><strong>"✨ Grab my latest download"</strong> or drag it right here.',
    clampBanner: "✨ We resized it automatically so it fits perfectly on this printer!",
    swatchesTitle: "Pick a fun preview color",
    btnRotate: "🔄 Turn",
    btnRotateTitle: "Turn 90 degrees",
    btnFlip: "🛏️ Flip",
    btnFlipTitle: "Lay flat or switch side",
    btnCenter: "🎯 Center",
    btnCenterTitle: "Center camera view",

    step2Title: "Make it yours!",
    labelPrinter: "🖨️ Which printer?",
    polaroidSub: "12 cm · Wi-Fi",
    snapmakerSub: "27 cm · Big",
    labelSize: "📏 Toy size",
    sizeSmall: "Small",
    sizeNormal: "Normal",
    sizeBig: "Big",
    labelSupports: "🌳 Helper branches (Supports)",
    supNoneTitle: "No branches",
    supNoneSub: "Flexi & flat toys",
    supTreeTitle: "Tree branches",
    supTreeSub: "Arms in the air",
    labelStrength: "💪 How strong?",
    strFast: "Fast",
    strNormal: "Pretty",
    strStrong: "Strong",
    btnSlice: "🚀 Prepare My Toy!",

    resultTitle: "Your toy is ready!",
    statTime: "⏱️ Time",
    statPlastic: "🧵 Plastic",
    btnOpenFolder: "📂 Open ready file",
    btnSendWifiPolaroid: "📡 Send by Wi-Fi to Polaroid",
    btnSendWifiSnapmaker: "📡 Send by Wi-Fi to Snapmaker U1",
    btnSaveUsbPrefix: "💾 Save directly to",

    safetyTitle: "Quick Captain Check!",
    safetyDescTemplate:
      "Before starting on your <strong>{printer}</strong>:<br />Is the printer bed <strong>clean and empty</strong> (no old toys left on it)?",
    safetyConfirmStart: "✅ Yes, it's empty! Start printing",
    safetyConfirmQueue: "📥 Just send to queue (don't heat yet)",
    safetyCancel: "Cancel",

    parentTitle: "⚙️ Dad's Settings",
    cfgPolaroidUrlLabel: "Polaroid PlaySmart — Wi-Fi URL (Raspberry Pi Bridge)",
    cfgPolaroidKeyLabel: "Polaroid PlaySmart — API Key",
    cfgU1UrlLabel: "Snapmaker U1 — Wi-Fi URL (Moonraker / OctoPrint, optional)",
    cfgU1UrlPlaceholder: "e.g. http://192.168.1.50:7125 (leave empty for USB)",
    cfgU1KeyLabel: "Snapmaker U1 — API Key (optional)",
    cfgFoldersLabel: "Folders to watch for toys (one per line)",
    btnOpenOrca: "🎨 Open in full OrcaSlicer",
    btnOpenOrcaTitle: "Opens current toy in full OrcaSlicer (e.g. for 4-color painting)",
    btnDiscoverWifi: "🔍 Auto-find Wi-Fi",
    btnSaveConfig: "💾 Save & test",
    statusPillTitle: "Click to open Live Printer Monitor",
    toastDiscovering: "🔍 Searching for printers on Wi-Fi...",
    toastDiscovered: "✨ Found printers on Wi-Fi!",
    toastDiscoverNone: "No printers answered on Wi-Fi right now.",

    btnLiveMonitor: "📺 Live Print",
    btnLiveMonitorTitle: "Watch live print progress, pause, or stop",
    liveModalTitle: "📺 Live Printer Monitor",
    liveIdleTitle: "Printer is ready!",
    liveIdleSub: "Pick a toy and press Prepare My Toy to start printing ✨",
    liveOfflineTitle: "Printer is sleeping",
    liveOfflineSub: "Turn on the printer or check Wi-Fi in ⚙️ Dad",
    liveTimeLeft: "⏱️ Time left",
    liveLayers: "🥞 Layers",
    liveNozzle: "🔥 Nozzle",
    liveBed: "🛏️ Bed",
    btnPausePrint: "⏸️ Pause Print",
    btnResumePrint: "▶️ Resume Print",
    btnStopPrint: "🛑 Stop Print",
    stopConfirmPrompt: "⚠️ Are you sure you want to stop this toy? Once stopped, it cannot continue!",
    btnStopYes: "🛑 Yes, stop print",
    btnStopNo: "Keep printing",
    btnOpenWebPanel: "🌐 Open full printer panel",
    btnLiveRefresh: "🔄 Refresh now",
    liveReadyTag: "Ready",
    livePausedTag: "Paused",
    liveOfflineTag: "Offline",
    liveNoLayersYet: "Starting...",
    liveCalculating: "Calculating...",

    btnPaintMode: "🎨 Paint",
    btnPaintModeTitle: "Color your toy in 3D for Snapmaker U1",
    btnPaintDone: "✅ Done",
    toolMove: "👁️ Move",
    toolBrush: "🖍️ Brush",
    toolBucket: "🪣 Bucket",
    btnResetPaint: "↩️ Reset",
    brushSizeTitle: "Slide to make the brush tiny or big",
    paintHintBrush: "Drag to paint! Scroll to zoom in on tiny parts · Right-click to spin.",
    paintHintBucket: "Click any part of the toy to fill it with color!",
    mcBannerTemplate: "🎨 Multicolor toy detected ({count} colors)!",
    mcSwitchU1Btn: "🔵 Use Snapmaker U1 for 4 colors!",
    labelU1Colors: "🎨 Snapmaker U1 Colors (4 Spools)",
    u1ColorsLiveNote: "Live colors from your Snapmaker U1",
    u1MapTitle: "Match toy colors → your 4 spools:",
    u1ColorWholeHint: "Pick a spool color or click 🎨 Paint to draw!",
    toastSwitchedU1Paint: "Switched to Snapmaker U1 so you can paint in 4 colors! 🎨",
    toastPaintReset: "Original colors restored ✨",
    liveSpeedLabel: "🏎️ Speed:",
    speedQuiet: "🐢 Quiet 70%",
    speedNormal: "⭐ Normal 100%",
    speedFast: "⚡ Fast 120%",
    savedFilesTitle: "🧸 Saved toys on this printer (1-click reprint)",
    savedFilesEmpty: "No saved toys found on this printer yet.",
    btnReprint: "▶️ Print",
    reprintConfirmTitle: "Re-print this toy?",
    reprintConfirmDesc: 'Is the bed clean & empty to print <strong>{name}</strong>?',
    btnReprintConfirm: "✅ Yes, print again!",

    bedFrontPolaroid: "▲ FRONT · Polaroid (12 cm)",
    bedFrontSnapmaker: "▲ FRONT · Snapmaker U1 (27 cm)",
    heightWord: "Height",
    packWord: "Pack",
    allTogetherTemplate: "All together ({count} pieces)",
    finishesAround: "Finishes around",
    layersWord: "layers",

    busyOpeningTitle: "Opening your toy...",
    busyOpeningSub: "Placing it nicely on the 3D bed ✨",
    busyUploadingTitle: "Uploading your toy...",
    busyUploadingSub: "Reading {file} ✨",
    busyAdjustingTitle: "Adjusting size...",
    busyAdjustingSub: "Fitting it onto the 3D bed 📏",
    busySlicingTitle: "✂️ Preparing your toy...",
    busySlicingSub: "Slicing magic layers for {printer}...",
    busySendingTitle: "📡 Sending over Wi-Fi...",
    busySendingStartSub: "Uploading file and starting printer...",
    busySendingQueueSub: "Saving into the printer queue...",

    toastLoaded: 'Awesome! Loaded "{name}"',
    toastUploaded: 'Yay! Now you can see "{name}" in 3D',
    toastNoDownloads: "No downloads found yet. Grab a cool toy on MakerWorld!",
    toastRefreshed: "Downloads list refreshed ✨",
    toastSliced: "🎉 Your toy is ready to print!",
    toastConfigSaved: "⚙️ Settings saved. Checking printers...",
    toastOpeningOrca: "Opening full OrcaSlicer...",
    toastOopsPrefix: "Oops: ",
    toastSliceErrPrefix: "Couldn't prepare toy: ",
    toastTransformErrPrefix: "Couldn't resize: ",
    toastSaveErrPrefix: "Save error: ",

    btnToyBox: "🏆 Toy Box",
    btnToyBoxTitle: "Open My Toy Box album & unlockable stickers",
    btnKeychainTitle: "Magic 3D Creator Studio",
    btnKeychainSub: "Keychains · Draw · Pixel · Cutters · +8!",
    quickKeychain: "Keychain",
    quickDoodle: "Draw 3D",
    quickPixel: "Pixel 3D",
    quickCutter: "Cutter",
    studioModalTitle: "✨ Magic 3D Creator Studio",
    studioBusyTitle: "🪄 Sculpting your 3D creation...",
    studioBusySub: "Building solid multicolor 3D layers ✨",
    studioCreatedToast: 'Yay! Your 3D "{name}" is ready on the bed! ✨',
    studioCreateBtn: "✨ Create in 3D!",
    studioSyncU1Btn: "🎨 Use my Snapmaker U1 spool colors",
    labelCopies: "✨ How many?",
    copiesHintSingle: "1 toy",
    copiesHintMulti: "{n} copies on bed",
    cfgWarnHoursLabel: "⏰ Friendly long-print heads-up after (hours, 0 = off)",
    longPrintNotice: "⏰ Big toy heads-up! This takes {time} — let Dad know you're starting a long print!",
    kcModalTitle: "🏷️ 3D Name Keychain Maker",
    kcNameLabel: "✏️ Name or word (up to 12 letters)",
    kcNamePlaceholder: "e.g. MIA",
    kcShapeLabel: "🎨 Pick a fun shape",
    kcShapePill: "Tag",
    kcShapeHeart: "Heart",
    kcShapeStar: "Star",
    kcShapeCloud: "Cloud",
    kcColorsLabel: "🌈 2-Color Magic (Base & Letters)",
    kcBaseColor: "Base",
    kcTextColor: "Letters",
    kcRingLabel: "🔗 Include keyring hole (for backpack or keys)",
    btnKcCreate: "✨ Create 3D Keychain!",
    busyKeychainTitle: "🏷️ Building your 3D keychain...",
    busyKeychainSub: "Sculpting smooth 2-color letters ✨",
    toastKeychainCreated: 'Yay! Your 3D keychain "{name}" is ready! ✨',
    tbModalTitle: "🏆 My Toy Box & Stickers",
    tbBadgesHeader: "🏅 My Unlocked Stickers",
    tbItemsHeader: "🧸 My Created Toys",
    tbEmptyHtml:
      "Your Toy Box is waiting for your first creation! ✨<br/>Prepare any 3D toy or Magic Studio creation to collect it here.",
    tbOpen3dBtn: "🔄 Open in 3D",
    tbPrintedTag: "✅ Printed",
    tbReadyTag: "✨ Ready",
    tbDeleteTitle: "Remove from Toy Box",
    toastNewBadge: "🏅 New Sticker Unlocked: {icon} {title}!",
    toastToyDeleted: "Removed from Toy Box",

    // Magic 3D Creator Studio tabs & controls
    stTabKeychain: "Keychain Pro",
    stTabKeychainSub: "10 shapes · 4 colors",
    stTabDoodle: "Draw to 3D",
    stTabDoodleSub: "Freehand 4-color pad",
    stTabPixel: "Pixel Art 3D",
    stTabPixelSub: "Minecraft / kawaii grid",
    stTabCutter: "Cookie Cutters",
    stTabCutterSub: "Play-Doh & cookies",
    stTabBookmark: "Bookmarks",
    stTabBookmarkSub: "Fast 12-min print",
    stTabSign: "Door & Desk Sign",
    stTabSignSub: "Room sign or stand",
    stTabPencil: "Pencil Toppers",
    stTabPencilSub: "Clips onto pencils",
    stTabRuler: "Ruler & Stencil",
    stTabRulerSub: "10–15 cm + tracing",
    stTabStamp: "3D Stamps",
    stTabStampSub: "Text or image stamp",
    stTabBeads: "Bracelet Beads",
    stTabBeadsSub: "Name beads pack",
    stTabMedal: "Medals & Coasters",
    stTabMedalSub: "Awards & 4-color",
    stTabCharm: "Shoe Charms",
    stTabCharmSub: "Snap-in Crocs charms",

    stIconLabel: "✨ Cute mini icon (optional)",
    stColors4Label: "🌈 Multicolor Magic (up to 4 colors!)",
    stColorBase: "Base",
    stColorLetters: "Letters",
    stColorRim: "Border",
    stColorIcon: "Icon",
    stColorAccent: "Accent",
    stColorCutter: "Cutter",
    stColorStamp: "Stamp",
    stColorRelief: "Stamp Art",

    stDoodleTitleLabel: "✏️ Name your drawing",
    stDoodleDrawHint: "Draw below with your mouse or finger! Pick any of the 4 crayons:",
    stBrushThin: "Thin",
    stBrushMed: "Medium",
    stBrushThick: "Thick",
    stEraser: "🧽 Eraser",
    stUndo: "↩️ Undo",
    stClear: "🗑️ Clear",
    stStarterLabel: "✨ Quick starter:",
    stStyleLabel: "🎁 Turn it into:",
    stStyleKeychain: "🏷️ Keychain",
    stStyleMagnet: "🧲 Magnet",
    stStyleFlat: "⭐ Flat Badge",
    stStyleStand: "🖼️ Desk Stand",
    stStyleCoaster: "☕ Coaster",
    stSizeLabel: "📏 Size",

    stPixelGridLabel: "📐 Grid size:",
    stPixelTemplates: "✨ Templates:",
    stPixelStepped: "🧱 3D stepped height per color (extra pop!)",
    stPixelHint: "Click or drag to paint blocks! Right-click erases.",

    stCutterShapeLabel: "🍪 Pick a cutter shape (or draw your own!)",
    stCutterDrawHint: "Draw a closed outline below (heart, ghost, cloud...):",
    stCutterStampCheck: "😊 Include matching inner stamp (marks face or word!)",
    stCutterStampText: "Optional word on stamp (leave empty for cute smiley face)",

    stBookmarkText: "✏️ Name or favorite word (up to 16 letters)",
    stBookmarkTop: "🎨 Cute top ornament",
    stBookmarkClip: "📎 Cut inner page-hugger clip (grips the book page)",

    stSignModeLabel: "🚪 Sign style",
    stSignDoor: "🚪 Door Sign",
    stSignDesk: "🖥️ Desk Stand-Up",
    stSignLine1: "✏️ Main text (Line 1)",
    stSignLine2: "✏️ Second line (optional)",
    stSignSideIcons: "✨ Side decorations",
    stSignHoles: "🎀 Add 2 ribbon holes at top for hanging",

    stPencilText: "✏️ Initial or short name (1–6 letters)",
    stPencilShape: "🎨 Topper shape",
    stPencilNote: "💡 Prints in 1 piece with a built-in flex clip that hugs standard wooden pencils — zero supports!",

    stRulerName: "✏️ Name on ruler",
    stRulerLen: "📏 Length",
    stRuler10: "🟡 10 cm (Fits Polaroid & U1)",
    stRuler15: "🔵 15 cm (Snapmaker U1)",
    stRulerTheme: "✏️ Tracing stencil cutouts",
    stThemeStars: "⭐ Stars & Hearts",
    stThemeNature: "🦋 Nature & Pets",
    stThemeMagic: "🌈 Magic Sky",

    stStampMode: "🖼️ Stamp type",
    stStampTextMode: "✏️ Text + Icon",
    stStampImgMode: "📷 Upload Drawing/Image",
    stStampFrame: "🎨 Stamp shape",
    stStampUploadLabel: "📂 Pick a black & white drawing or logo (PNG / JPG)",
    stStampMirror: "🪞 Auto-mirror design (so it stamps the right way!)",
    stStampHandle: "🖐️ Include snap-in ergonomic handle (zero supports)",

    stBeadsText: "✏️ Letters for your bracelet (up to 10, e.g. MIA or BFF)",
    stBeadsShape: "💎 Bead shape",
    stBeadsSize: "📏 Bead size",
    stBeadsNote: "🧵 Each bead has a 3.4 mm horizontal string tunnel — prints flat with zero supports!",

    stMedalMode: "🏆 Choose type",
    stMedalAward: "🏅 Award Medal",
    stMedalCoaster: "🌈 4-Color Coaster",
    stMedalTitle: "✏️ Big title (e.g. #1, SUPER, MIA)",
    stMedalSub: "✏️ Subtitle (optional, e.g. BEST FRIEND)",
    stMedalShape: "🎨 Shape",
    stMedalIcon: "✨ Center design",

    stCharmText: "✏️ Initial or short text (leave empty for icon only)",
    stCharmShape: "👟 Charm shape",
    stCharmIcon: "✨ Or pick a cute icon",
    stCharmNote: "👟 Generates the multicolor charm + zero-support Crocs button stud side-by-side (snap or dot of glue!).",
  },

  es: {
    pageTitle: "MiaSlicer — Mi Taller 3D",
    brandSub: "Mi taller mágico de impresión 3D",
    statusChecking: "Revisando impresora...",
    statusDisconnected: "Desconectada",
    panelBtn: "📺 Panel",
    dadBtn: "Papá",
    dadBtnTitle: "Ajustes de Papá",
    dropTitle: "¡Suelta aquí tu juguete 3D!",
    dropSub: "Funciona con archivos de MakerWorld (.3mf) y .stl",

    step1Title: "Elige tu juguete",
    btnLatestTitle: "Traer mi última descarga",
    btnLatestHintDefault: "Busca en Descargas y carpeta Mia",
    btnLatestEmpty: "Aún no hay archivos en Descargas",
    btnBrowse: "📂 Buscar archivo",
    btnRefreshTitle: "Actualizar lista de descargas",
    piecesHeader: "🧩 Este archivo tiene varias piezas:",
    recentHeader: "🧸 Tus archivos recientes",
    recentLoading: "Buscando juguetes en Descargas...",
    recentError: "No se pudieron listar descargas",
    recentEmptyHtml:
      'Todavía no veo archivos <strong>.3mf</strong> o <strong>.stl</strong>.<br/>Descarga un juguete de MakerWorld o arrástralo aquí.',

    emptyTitle: "¡Hola Mia!",
    emptyBodyHtml:
      'Descarga un juguete en <strong>MakerWorld</strong> y presiona<br /><strong>"✨ Traer mi última descarga"</strong> o arrástralo aquí.',
    clampBanner: "✨ ¡Ajustamos el tamaño automáticamente para que quepa perfecto en esta impresora!",
    swatchesTitle: "Elige un color de vista previa",
    btnRotate: "🔄 Girar",
    btnRotateTitle: "Girar 90 grados",
    btnFlip: "🛏️ Voltear",
    btnFlipTitle: "Acostar o cambiar de cara",
    btnCenter: "🎯 Centrar",
    btnCenterTitle: "Centrar vista",

    step2Title: "¿Cómo lo quieres?",
    labelPrinter: "🖨️ ¿En qué impresora?",
    polaroidSub: "12 cm · Wi-Fi",
    snapmakerSub: "27 cm · Grande",
    labelSize: "📏 Tamaño",
    sizeSmall: "Pequeño",
    sizeNormal: "Normal",
    sizeBig: "Grande",
    labelSupports: "🌳 Ramitas de ayuda (Soportes)",
    supNoneTitle: "Sin ramitas",
    supNoneSub: "Flexis y planos",
    supTreeTitle: "Con ramitas",
    supTreeSub: "Brazos al aire",
    labelStrength: "💪 ¿Qué tan fuerte?",
    strFast: "Rápido",
    strNormal: "Bonito",
    strStrong: "Fuerte",
    btnSlice: "🚀 ¡Preparar mi Juguete!",

    resultTitle: "¡Tu juguete está listo!",
    statTime: "⏱️ Tiempo",
    statPlastic: "🧵 Plástico",
    btnOpenFolder: "📂 Ver archivo listo",
    btnSendWifiPolaroid: "📡 Enviar por Wi-Fi a Polaroid",
    btnSendWifiSnapmaker: "📡 Enviar por Wi-Fi a Snapmaker U1",
    btnSaveUsbPrefix: "💾 Guardar directo en",

    safetyTitle: "¡Revisión rápida de capitana!",
    safetyDescTemplate:
      "Antes de empezar en tu <strong>{printer}</strong>:<br />¿La camita de la impresora está <strong>limpia y vacía</strong> (sin otros juguetes encima)?",
    safetyConfirmStart: "✅ ¡Sí, está vacía! Empezar a imprimir",
    safetyConfirmQueue: "📥 Solo enviar a la cola (sin calentar)",
    safetyCancel: "Cancelar",

    parentTitle: "⚙️ Ajustes de Papá",
    cfgPolaroidUrlLabel: "Polaroid PlaySmart — URL Wi-Fi (Raspberry Pi Bridge)",
    cfgPolaroidKeyLabel: "Polaroid PlaySmart — API Key",
    cfgU1UrlLabel: "Snapmaker U1 — URL Wi-Fi (Moonraker / OctoPrint, opcional)",
    cfgU1UrlPlaceholder: "Ej. http://192.168.1.50:7125 (vacío = usar USB)",
    cfgU1KeyLabel: "Snapmaker U1 — API Key (opcional)",
    cfgFoldersLabel: "Carpetas donde buscar juguetes (una por línea)",
    btnOpenOrca: "🎨 Abrir en OrcaSlicer completo",
    btnOpenOrcaTitle: "Abre el archivo actual en OrcaSlicer completo (ej. para pintar 4 colores)",
    btnDiscoverWifi: "🔍 Buscar en Wi-Fi",
    btnSaveConfig: "💾 Guardar y probar",
    statusPillTitle: "Haz clic para abrir el Monitor en Vivo",
    toastDiscovering: "🔍 Buscando impresoras en tu red Wi-Fi...",
    toastDiscovered: "✨ ¡Impresoras encontradas en Wi-Fi!",
    toastDiscoverNone: "Ninguna impresora respondió en Wi-Fi ahora mismo.",

    btnLiveMonitor: "📺 Ver Impresión",
    btnLiveMonitorTitle: "Ver progreso en vivo, pausar o detener la impresión",
    liveModalTitle: "📺 Monitor en Vivo",
    liveIdleTitle: "¡La impresora está lista!",
    liveIdleSub: "Elige un juguete y presiona Preparar mi Juguete para empezar ✨",
    liveOfflineTitle: "La impresora está dormida",
    liveOfflineSub: "Enciende la impresora o revisa el Wi-Fi en ⚙️ Papá",
    liveTimeLeft: "⏱️ Tiempo restante",
    liveLayers: "🥞 Capitas",
    liveNozzle: "🔥 Boquilla",
    liveBed: "🛏️ Camita",
    btnPausePrint: "⏸️ Pausar",
    btnResumePrint: "▶️ Continuar",
    btnStopPrint: "🛑 Detener",
    stopConfirmPrompt: "⚠️ ¿Segura que quieres detener este juguete? ¡Si lo detienes ya no podrá seguir!",
    btnStopYes: "🛑 Sí, detener impresión",
    btnStopNo: "Seguir imprimiendo",
    btnOpenWebPanel: "🌐 Abrir panel completo",
    btnLiveRefresh: "🔄 Actualizar ahora",
    liveReadyTag: "Lista",
    livePausedTag: "Pausa",
    liveOfflineTag: "Apagada",
    liveNoLayersYet: "Empezando...",
    liveCalculating: "Calculando...",

    btnPaintMode: "🎨 Pintar",
    btnPaintModeTitle: "Colorea tu juguete en 3D para la Snapmaker U1",
    btnPaintDone: "✅ Listo",
    toolMove: "👁️ Mover",
    toolBrush: "🖍️ Pincel",
    toolBucket: "🪣 Cubeta",
    btnResetPaint: "↩️ Borrar",
    brushSizeTitle: "Desliza para hacer el pincel muy finito o grande",
    paintHintBrush: "¡Arrastra para pintar! Usa la rueda para acercar partes pequeñas · Clic derecho gira.",
    paintHintBucket: "¡Haz clic en cualquier parte del juguete para rellenarla de color!",
    mcBannerTemplate: "🎨 ¡Juguete multicolor detectado ({count} colores)!",
    mcSwitchU1Btn: "🔵 ¡Usar Snapmaker U1 para 4 colores!",
    labelU1Colors: "🎨 Colores de la Snapmaker U1 (4 Carretes)",
    u1ColorsLiveNote: "Colores reales cargados en tu Snapmaker U1",
    u1MapTitle: "Colores del archivo → tus 4 carretes:",
    u1ColorWholeHint: "Elige un carrete o pulsa 🎨 Pintar para dibujar!",
    toastSwitchedU1Paint: "¡Cambiamos a Snapmaker U1 para que puedas pintar en 4 colores! 🎨",
    toastPaintReset: "Colores originales restaurados ✨",
    liveSpeedLabel: "🏎️ Velocidad:",
    speedQuiet: "🐢 Silencio 70%",
    speedNormal: "⭐ Normal 100%",
    speedFast: "⚡ Rápido 120%",
    savedFilesTitle: "🧸 Juguetes guardados en la impresora (Reimprimir en 1 clic)",
    savedFilesEmpty: "Aún no hay juguetes guardados en esta impresora.",
    btnReprint: "▶️ Imprimir",
    reprintConfirmTitle: "¿Volver a imprimir este juguete?",
    reprintConfirmDesc: '¿La camita está limpia y vacía para imprimir <strong>{name}</strong>?',
    btnReprintConfirm: "✅ ¡Sí, imprimir de nuevo!",

    bedFrontPolaroid: "▲ FRENTE · Polaroid (12 cm)",
    bedFrontSnapmaker: "▲ FRENTE · Snapmaker U1 (27 cm)",
    heightWord: "Alto",
    packWord: "Pack",
    allTogetherTemplate: "Todas juntas ({count} piezas)",
    finishesAround: "Termina aprox.",
    layersWord: "capitas",

    busyOpeningTitle: "Abriendo tu juguete...",
    busyOpeningSub: "Acomodándolo en la camita 3D ✨",
    busyUploadingTitle: "Subiendo tu juguete...",
    busyUploadingSub: "Leyendo {file} ✨",
    busyAdjustingTitle: "Acomodando tamaño...",
    busyAdjustingSub: "Ajustando en la camita 3D 📏",
    busySlicingTitle: "✂️ Preparando tu juguete...",
    busySlicingSub: "Calculando las capitas mágicas para {printer}...",
    busySendingTitle: "📡 Enviando por Wi-Fi...",
    busySendingStartSub: "Mandando archivo y encendiendo impresora...",
    busySendingQueueSub: "Guardando en la cola de la impresora...",

    toastLoaded: '¡Listo! Cargamos "{name}"',
    toastUploaded: '¡Genial! Ya puedes ver "{name}" en 3D',
    toastNoDownloads: "No encontré descargas todavía. ¡Descarga una figura en MakerWorld!",
    toastRefreshed: "Lista de descargas actualizada ✨",
    toastSliced: "🎉 ¡Tu juguete quedó listo para imprimir!",
    toastConfigSaved: "⚙️ Ajustes guardados. Revisando impresoras...",
    toastOpeningOrca: "Abriendo OrcaSlicer completo...",
    toastOopsPrefix: "Ups: ",
    toastSliceErrPrefix: "No se pudo preparar: ",
    toastTransformErrPrefix: "Error ajustando: ",
    toastSaveErrPrefix: "Error guardando: ",

    btnToyBox: "🏆 Mis Juguetes",
    btnToyBoxTitle: "Abrir mi álbum de juguetes y medallas",
    btnKeychainTitle: "Taller Mágico 3D",
    btnKeychainSub: "Llaveros · Dibuja · Pixel · Cortadores · ¡+8!",
    quickKeychain: "Llavero",
    quickDoodle: "Dibujar",
    quickPixel: "Pixel 3D",
    quickCutter: "Cortador",
    studioModalTitle: "✨ Taller Mágico 3D",
    studioBusyTitle: "🪄 Esculpiendo tu creación 3D...",
    studioBusySub: "Construyendo capitas multicolor sólidas ✨",
    studioCreatedToast: '¡Genial! Tu creación 3D "{name}" está lista ✨',
    studioCreateBtn: "✨ ¡Crear en 3D!",
    studioSyncU1Btn: "🎨 Usar colores de mi Snapmaker U1",
    labelCopies: "✨ ¿Cuántos?",
    copiesHintSingle: "1 juguete",
    copiesHintMulti: "{n} copias en la cama",
    cfgWarnHoursLabel: "⏰ Aviso amigable de impresión larga después de (horas, 0 = desactivar)",
    longPrintNotice: "⏰ ¡Juguete grandote! Tarda {time} — avísale a papá que vas a empezar una impresión larga.",
    kcModalTitle: "🏷️ Creador de Llaveros 3D",
    kcNameLabel: "✏️ Nombre o palabra (máx. 12 letras)",
    kcNamePlaceholder: "ej. MIA",
    kcShapeLabel: "🎨 Elige una forma bonita",
    kcShapePill: "Etiqueta",
    kcShapeHeart: "Corazón",
    kcShapeStar: "Estrella",
    kcShapeCloud: "Nube",
    kcColorsLabel: "🌈 Magia en 2 Colores (Base y Letras)",
    kcBaseColor: "Base",
    kcTextColor: "Letras",
    kcRingLabel: "🔗 Incluir aro con agujero (para mochila o llaves)",
    btnKcCreate: "✨ ¡Crear mi Llavero 3D!",
    busyKeychainTitle: "🏷️ Creando tu llavero 3D...",
    busyKeychainSub: "Esculpiendo letras en 2 colores ✨",
    toastKeychainCreated: '¡Genial! Tu llavero 3D "{name}" está listo ✨',
    tbModalTitle: "🏆 Mi Caja de Juguetes y Medallas",
    tbBadgesHeader: "🏅 Mis Medallas Desbloqueadas",
    tbItemsHeader: "🧸 Mis Juguetes Creados",
    tbEmptyHtml:
      "¡Tu Caja de Juguetes espera tu primera creación! ✨<br/>Prepara cualquier juguete 3D o creación del Taller Mágico para guardarla aquí.",
    tbOpen3dBtn: "🔄 Abrir en 3D",
    tbPrintedTag: "✅ Impreso",
    tbReadyTag: "✨ Listo",
    tbDeleteTitle: "Quitar de la Caja de Juguetes",
    toastNewBadge: "🏅 ¡Nueva Medalla Desbloqueada: {icon} {title}!",
    toastToyDeleted: "Quitado de tu Caja de Juguetes",

    // Taller Mágico 3D (pestañas y controles)
    stTabKeychain: "Llaveros Pro",
    stTabKeychainSub: "10 formas · 4 colores",
    stTabDoodle: "Dibuja en 3D",
    stTabDoodleSub: "Pizarrón 4 colores",
    stTabPixel: "Pixel Art 3D",
    stTabPixelSub: "Cuadrícula kawaii",
    stTabCutter: "Cortadores",
    stTabCutterSub: "Galletas y Play-Doh",
    stTabBookmark: "Separadores",
    stTabBookmarkSub: "Imprime en 12 min",
    stTabSign: "Letreros 3D",
    stTabSignSub: "Puerta o escritorio",
    stTabPencil: "Para Lápices",
    stTabPencilSub: "Clip para lápiz",
    stTabRuler: "Regla y Calco",
    stTabRulerSub: "10–15 cm + figuras",
    stTabStamp: "Sellos 3D",
    stTabStampSub: "Texto o imagen",
    stTabBeads: "Pulseras",
    stTabBeadsSub: "Cuentas con letras",
    stTabMedal: "Medallas y Bases",
    stTabMedalSub: "Premios y portavasos",
    stTabCharm: "Dijes Crocs",
    stTabCharmSub: "Encajables sin soporte",

    stIconLabel: "✨ Ícono bonito (opcional)",
    stColors4Label: "🌈 Magia Multicolor (¡hasta 4 colores!)",
    stColorBase: "Base",
    stColorLetters: "Letras",
    stColorRim: "Borde",
    stColorIcon: "Ícono",
    stColorAccent: "Detalle",
    stColorCutter: "Cortador",
    stColorStamp: "Sellito",
    stColorRelief: "Relieve",

    stDoodleTitleLabel: "✏️ Ponle nombre a tu dibujo",
    stDoodleDrawHint: "¡Dibuja aquí con el mouse o dedo! Elige cualquiera de los 4 crayones:",
    stBrushThin: "Fino",
    stBrushMed: "Medio",
    stBrushThick: "Grueso",
    stEraser: "🧽 Borrador",
    stUndo: "↩️ Deshacer",
    stClear: "🗑️ Limpiar",
    stStarterLabel: "✨ Dibujo guía:",
    stStyleLabel: "🎁 Conviértelo en:",
    stStyleKeychain: "🏷️ Llavero",
    stStyleMagnet: "🧲 Imán",
    stStyleFlat: "⭐ Plaquita",
    stStyleStand: "🖼️ Con Base",
    stStyleCoaster: "☕ Portavasos",
    stSizeLabel: "📏 Tamaño",

    stPixelGridLabel: "📐 Cuadrícula:",
    stPixelTemplates: "✨ Plantillas:",
    stPixelStepped: "🧱 Relieve 3D escalonado por color (¡efecto LEGO!)",
    stPixelHint: "¡Haz clic o arrastra para pintar cuadritos! Clic derecho borra.",

    stCutterShapeLabel: "🍪 Elige forma del cortador (¡o dibuja la tuya!)",
    stCutterDrawHint: "Dibuja una silueta cerrada aquí abajo (corazón, fantasma, nube...):",
    stCutterStampCheck: "😊 Incluir sellito interior (marca carita o texto en la masa)",
    stCutterStampText: "Palabra opcional en el sello (déjalo vacío para carita feliz)",

    stBookmarkText: "✏️ Nombre o frase favorita (máx. 16 letras)",
    stBookmarkTop: "🎨 Adorno en la punta",
    stBookmarkClip: "📎 Cortar clip interior (abraza la hoja del libro)",

    stSignModeLabel: "🚪 Tipo de letrero",
    stSignDoor: "🚪 Para Puerta",
    stSignDesk: "🖥️ De Escritorio (con base)",
    stSignLine1: "✏️ Texto principal (Línea 1)",
    stSignLine2: "✏️ Segunda línea (opcional)",
    stSignSideIcons: "✨ Decoración a los lados",
    stSignHoles: "🎀 Agregar 2 hoyitos arriba para colgar con listón",

    stPencilText: "✏️ Inicial o nombre corto (1–6 letras)",
    stPencilShape: "🎨 Forma del adorno",
    stPencilNote: "💡 Se imprime en 1 sola pieza con clip flexible que abraza lápices escolares — ¡cero soportes!",

    stRulerName: "✏️ Nombre en la regla",
    stRulerLen: "📏 Largo",
    stRuler10: "🟡 10 cm (Cabe en Polaroid y U1)",
    stRuler15: "🔵 15 cm (Snapmaker U1)",
    stRulerTheme: "✏️ Figuritas caladas para calcar",
    stThemeStars: "⭐ Estrellas y Corazones",
    stThemeNature: "🦋 Naturaleza y Mascotas",
    stThemeMagic: "🌈 Cielo Mágico",

    stStampMode: "🖼️ Tipo de sello",
    stStampTextMode: "✏️ Texto + Ícono",
    stStampImgMode: "📷 Subir Dibujo / Imagen",
    stStampFrame: "🎨 Forma del sello",
    stStampUploadLabel: "📂 Elige un dibujo o logo en blanco y negro (PNG / JPG)",
    stStampMirror: "🪞 Espejar automáticamente (¡para que al sellar se lea al derecho!)",
    stStampHandle: "🖐️ Incluir mango ergonómico encajable (cero soportes)",

    stBeadsText: "✏️ Letras para tu pulsera (máx. 10, ej. MIA o BFF)",
    stBeadsShape: "💎 Forma de las cuentas",
    stBeadsSize: "📏 Tamaño de cada cuenta",
    stBeadsNote: "🧵 Cada cuenta lleva túnel horizontal de 3.4 mm para hilo elástico — ¡imprime plano sin soportes!",

    stMedalMode: "🏆 Elige tipo",
    stMedalAward: "🏅 Medalla de Premio",
    stMedalCoaster: "🌈 Portavasos 4 Colores",
    stMedalTitle: "✏️ Título grande (ej. #1, SUPER, MIA)",
    stMedalSub: "✏️ Subtítulo (opcional, ej. MEJOR AMIGA)",
    stMedalShape: "🎨 Forma",
    stMedalIcon: "✨ Diseño central",

    stCharmText: "✏️ Inicial o texto corto (vacío = solo ícono)",
    stCharmShape: "👟 Forma del dije",
    stCharmIcon: "✨ O elige un ícono bonito",
    stCharmNote: "👟 Genera el dije multicolor + botón de Crocs lado a lado sin soportes (¡encaja o pega con una gotita!).",
  },
};

export function tr(lang, key, vars = null) {
  const dict = I18N[lang] || I18N.en;
  let text = dict[key] !== undefined ? dict[key] : I18N.en[key] || key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function formatDuration(seconds, lang = "en") {
  const s = Number(seconds) || 0;
  if (lang === "es") {
    if (s <= 0) return "unos minutos";
    const minsTotal = Math.max(1, Math.round(s / 60));
    const hours = Math.floor(minsTotal / 60);
    const mins = minsTotal % 60;
    if (hours === 0) return mins === 1 ? "1 minuto" : `${mins} minutos`;
    const hTxt = hours === 1 ? "1 hora" : `${hours} horas`;
    if (mins === 0) return hTxt;
    const mTxt = mins === 1 ? "1 minuto" : `${mins} minutos`;
    return `${hTxt} y ${mTxt}`;
  }
  if (s <= 0) return "a few minutes";
  const minsTotal = Math.max(1, Math.round(s / 60));
  const hours = Math.floor(minsTotal / 60);
  const mins = minsTotal % 60;
  if (hours === 0) return mins === 1 ? "1 minute" : `${mins} minutes`;
  const hTxt = hours === 1 ? "1 hour" : `${hours} hours`;
  if (mins === 0) return hTxt;
  const mTxt = mins === 1 ? "1 minute" : `${mins} minutes`;
  return `${hTxt} and ${mTxt}`;
}

export function formatGrams(grams, lang = "en") {
  const g = Number(grams) || 0;
  const gRound = Math.round(g * 10) / 10;
  if (lang === "es") {
    if (g <= 0) return "muy poquito plástico";
    if (gRound < 10) return `poquito plástico (${gRound} g)`;
    if (gRound < 35) return `plástico mediano (${gRound} g)`;
    return `bastante plástico (${gRound} g)`;
  }
  if (g <= 0) return "tiny bit of plastic";
  if (gRound < 10) return `a little plastic (${gRound} g)`;
  if (gRound < 35) return `medium plastic (${gRound} g)`;
  return `lots of plastic (${gRound} g)`;
}

export function formatAge(mtimeSec, lang = "en") {
  const delta = Math.max(0, Date.now() / 1000 - Number(mtimeSec || 0));
  if (lang === "es") {
    if (delta < 90) return "Justo ahora";
    if (delta < 3600) return `Hace ${Math.floor(delta / 60)} min`;
    if (delta < 86400) {
      const h = Math.floor(delta / 3600);
      return h === 1 ? "Hace 1 hora" : `Hace ${h} horas`;
    }
    if (delta < 172800) return "Ayer";
    const dt = new Date(mtimeSec * 1000);
    return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}`;
  }
  if (delta < 90) return "Just now";
  if (delta < 3600) return `${Math.floor(delta / 60)} min ago`;
  if (delta < 86400) {
    const h = Math.floor(delta / 3600);
    return h === 1 ? "1 hr ago" : `${h} hrs ago`;
  }
  if (delta < 172800) return "Yesterday";
  const dt = new Date(mtimeSec * 1000);
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatFolderLabel(item, lang = "en") {
  if (item.folder_kind === "downloads") {
    return lang === "es" ? "Descargas" : "Downloads";
  }
  if (item.folder_kind === "mia") {
    return lang === "es" ? "Carpeta Mia" : "Mia's Folder";
  }
  return item.folder_label || (lang === "es" ? "Carpeta" : "Folder");
}

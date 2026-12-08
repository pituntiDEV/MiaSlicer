/**
 * SolidCraft B-Rep CAD Studio Bridge for MiaSlicer
 *
 * Hosts the official open-source SolidCraft WebAssembly CAD application
 * (served locally from /solidcraft/) inside MiaSlicer's fullscreen CAD workspace:
 *  - Keeps the SolidCraft iframe alive across switches to Mia's main screen (0 ms reopen)
 *  - Saves & opens editable SolidCraft parametric designs in workspace/solidcraft_projects/
 *    via window.solidcraft (`document.export` / `document.import` / `document.saved`)
 *  - 1-click "Send to MiaSlicer" 3D export (3-tier cascade: OPFS 3MF -> Download Blob 3MF -> model.mesh)
 *  - Syncs ES / EN language and lets the user toggle Compact (?embed=editor) vs Full SolidCraft
 *  - Offers a 1-click switch to MiaCAD Classic at any time
 */

export function createSolidCraftStudio({
  apiJson,
  getLang,
  getPrinterId,
  getSpoolColors,
  setBusy,
  showToast,
  onExitToMia,
  onOpenProLab,
  onSwitchToClassic,
  onSendToMiaSlicer,
}) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);

  const st = {
    hostEl: null,
    shellEl: null,
    iframe: null,
    mounted: false,
    visible: false,
    apiReady: false,
    embedCompact: false, // false = Full SolidCraft (/solidcraft/, unlimited 3MF export + prefs + STEP), true = ?embed=editor
    projectName: "MiPiezaCAD",
    currentProjectId: null,
    projects: [],
    statusInfo: null,
    exportQuality: "fine",
    projectsMenuOpen: false,
    installPollTimer: null,
    readyPollTimer: null,
    lastLangApplied: null,
    sending: false,
  };

  function getApi() {
    try {
      return st.iframe?.contentWindow?.solidcraft || null;
    } catch {
      return null;
    }
  }

  function formatDateShort(tsSec) {
    if (!tsSec) return "";
    try {
      const d = new Date(tsSec * 1000);
      return d.toLocaleDateString(isEs() ? "es-MX" : "en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatusPill(text, tone = "loading") {
    const pill = st.shellEl?.querySelector("#sc-status-pill");
    if (!pill) return;
    pill.textContent = text;
    pill.dataset.tone = tone;
  }

  function setLoadingOverlay(visible, message = "") {
    const ov = st.shellEl?.querySelector("#sc-iframe-loading");
    if (!ov) return;
    ov.classList.toggle("hidden", !visible);
    const msgEl = ov.querySelector(".sc-loading-text");
    if (msgEl && message) msgEl.textContent = message;
  }

  function updateToolbarTexts() {
    if (!st.shellEl) return;
    const setTxt = (sel, txt) => {
      const el = st.shellEl.querySelector(sel);
      if (el) el.textContent = txt;
    };
    setTxt("#sc-btn-back-mia", `🧸 ${L("Volver a Mia", "Back to Mia")}`);
    setTxt("#sc-btn-open-pro", `🔬 ${L("Pro", "Pro")}`);
    setTxt("#sc-btn-switch-classic", `📐 ${L("Clásico", "Classic")}`);
    setTxt("#sc-btn-new", `📄 ${L("Nuevo", "New")}`);
    setTxt("#sc-btn-projects", `📂 ${L("Proyectos", "Projects")}`);
    setTxt("#sc-btn-save", `💾 ${L("Guardar", "Save")}`);
    setTxt(
      "#sc-btn-embed-mode",
      st.embedCompact
        ? `⛶ ${L("Completo", "Full")}`
        : `◱ ${L("Embed", "Embed")}`
    );
    setTxt("#sc-btn-send-slicer", `🚀 ${L("Enviar a MiaSlicer", "Send to MiaSlicer")}`);
    const nameInput = st.shellEl.querySelector("#sc-proj-name");
    if (nameInput) {
      nameInput.placeholder = L("Nombre de pieza", "Part name");
    }
    const qSel = st.shellEl.querySelector("#sc-export-quality");
    if (qSel && qSel.options.length === 3) {
      qSel.options[0].textContent = L("Estándar", "Standard");
      qSel.options[1].textContent = L("Fina (3D)", "Fine (3D)");
      qSel.options[2].textContent = L("Ultra", "Finest");
    }
  }

  async function syncLanguageToSolidCraft() {
    const api = getApi();
    if (!api) return;
    const targetLang = isEs() ? "es" : "en";
    if (st.lastLangApplied === targetLang) return;
    try {
      await api.request("ui.prefs", { language: targetLang });
      st.lastLangApplied = targetLang;
    } catch {
      // Non-fatal if SolidCraft version expects a different pref key
    }
  }

  function stopTimers() {
    if (st.readyPollTimer) {
      clearInterval(st.readyPollTimer);
      st.readyPollTimer = null;
    }
    if (st.installPollTimer) {
      clearInterval(st.installPollTimer);
      st.installPollTimer = null;
    }
  }

  function buildIframeUrl() {
    return st.embedCompact ? "/solidcraft/?embed=editor" : "/solidcraft/";
  }

  function waitForSolidCraftApi(onReady) {
    if (st.readyPollTimer) {
      clearInterval(st.readyPollTimer);
      st.readyPollTimer = null;
    }
    const startedAt = Date.now();
    let bootstrapping = false;

    st.readyPollTimer = setInterval(async () => {
      if (!st.iframe || !st.iframe.isConnected) {
        clearInterval(st.readyPollTimer);
        st.readyPollTimer = null;
        return;
      }
      const api = getApi();
      if (!api) {
        const secs = Math.round((Date.now() - startedAt) / 1000);
        if (secs > 3) {
          setStatusPill(
            L(`⏳ Cargando SolidCraft WASM (${secs}s)...`, `⏳ Loading SolidCraft WASM (${secs}s)...`),
            "loading"
          );
        }
        return;
      }
      if (bootstrapping) return;
      bootstrapping = true;

      try {
        // Verify engine is answering requests
        const doc = await api.inspect();
        clearInterval(st.readyPollTimer);
        st.readyPollTimer = null;
        st.apiReady = true;

        // Close SolidCraft's start page in Full mode so user goes straight to the 3D CAD canvas
        if (!st.embedCompact) {
          try {
            await api.request("ui.home", { open: false });
          } catch {
            // ignore
          }
        }

        // Sync MiaSlicer language (ES / EN)
        st.lastLangApplied = null;
        await syncLanguageToSolidCraft();

        const verShort = (st.statusInfo?.version || "0.58.0").split("-")[0];
        setStatusPill(`● v${verShort}`, "ready");
        setLoadingOverlay(false);

        if (doc?.name && doc.name !== "Untitled" && !st.currentProjectId) {
          st.projectName = doc.name;
          const inp = st.shellEl?.querySelector("#sc-proj-name");
          if (inp) inp.value = st.projectName;
        }
        if (typeof onReady === "function") {
          await onReady(api);
        }
      } catch {
        bootstrapping = false;
      }
    }, 250);
  }

  function loadIframe(onReady = null) {
    const wrap = st.shellEl?.querySelector("#sc-viewport-wrap");
    if (!wrap) return;
    st.apiReady = false;
    st.lastLangApplied = null;

    setStatusPill(L("⏳ Iniciando SolidCraft B-Rep...", "⏳ Starting SolidCraft B-Rep..."), "loading");
    setLoadingOverlay(
      true,
      L(
        "Cargando motor CAD B-Rep SolidCraft (WebAssembly)...",
        "Loading SolidCraft B-Rep CAD engine (WebAssembly)..."
      )
    );

    if (st.iframe) {
      st.iframe.remove();
      st.iframe = null;
    }

    const iframe = document.createElement("iframe");
    iframe.id = "solidcraft-iframe";
    iframe.className = "sc-iframe";
    iframe.src = buildIframeUrl();
    iframe.title = "SolidCraft 3D CAD";
    iframe.allow = "clipboard-read; clipboard-write";
    wrap.appendChild(iframe);
    st.iframe = iframe;

    waitForSolidCraftApi(onReady);
  }

  // =========================================================================
  // Local Project Persistence (workspace/solidcraft_projects/)
  // =========================================================================

  async function refreshProjectsList() {
    try {
      const res = await apiJson("/api/solidcraft/projects");
      st.projects = res.projects || [];
    } catch {
      st.projects = [];
    }
    renderProjectsPopover();
  }

  function renderProjectsPopover() {
    const pop = st.shellEl?.querySelector("#sc-projects-popover");
    if (!pop) return;
    pop.classList.toggle("hidden", !st.projectsMenuOpen);
    if (!st.projectsMenuOpen) return;

    const listHtml = st.projects.length
      ? st.projects
          .map(
            (p) => `
          <div class="sc-proj-row ${st.currentProjectId === p.id ? "active" : ""}">
            <button type="button" class="sc-proj-open-btn" data-sc-open="${escapeHtml(p.id)}">
              <span class="sc-proj-title">${escapeHtml(p.name)}</span>
              <span class="sc-proj-meta">${p.feature_count || 0} ${L("ops", "ops")} · ${p.size_kb} KB · ${escapeHtml(formatDateShort(p.updated_at))}</span>
            </button>
            <button type="button" class="sc-proj-del-btn" data-sc-del="${escapeHtml(p.id)}" title="${L("Eliminar", "Delete")}">🗑️</button>
          </div>`
          )
          .join("")
      : `<div class="sc-proj-empty">${L(
          "Todavía no hay diseños SolidCraft guardados aquí. Usa 💾 Guardar para guardar tu pieza paramétrica.",
          "No saved SolidCraft designs yet. Click 💾 Save to keep your parametric design here."
        )}</div>`;

    pop.innerHTML = `
      <div class="sc-pop-head">
        <strong>📂 ${L("Proyectos SolidCraft (Locales)", "SolidCraft Projects (Local)")}</strong>
        <button type="button" class="sc-pop-close" id="sc-pop-close">✕</button>
      </div>
      <div class="sc-pop-list">${listHtml}</div>
      <div class="sc-pop-foot">
        <button type="button" class="sc-pop-sample" id="sc-btn-load-sample">✨ ${L("Cargar caja de ejemplo rápida", "Insert quick sample box")}</button>
      </div>
    `;

    pop.querySelector("#sc-pop-close")?.addEventListener("click", () => {
      st.projectsMenuOpen = false;
      renderProjectsPopover();
    });

    pop.querySelectorAll("[data-sc-open]").forEach((btn) => {
      btn.addEventListener("click", () => openSavedProject(btn.dataset.scOpen));
    });

    pop.querySelectorAll("[data-sc-del]").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        await deleteSavedProject(btn.dataset.scDel);
      });
    });

    pop.querySelector("#sc-btn-load-sample")?.addEventListener("click", async () => {
      st.projectsMenuOpen = false;
      renderProjectsPopover();
      await insertQuickSample();
    });
  }

  async function insertQuickSample() {
    const api = getApi();
    if (!api) {
      showToast(L("Espera a que termine de cargar SolidCraft.", "Wait for SolidCraft to finish loading."));
      return;
    }
    try {
      await api.execute("solid.box", {
        length: 60,
        width: 40,
        height: 20,
        body_name: "CajaBase",
      });
      await api.execute("view.fit");
      showToast(L("✨ Caja paramétrica 60×40×20 mm creada en SolidCraft", "✨ Created 60×40×20 mm parametric box"));
    } catch (err) {
      showToast(`⚠️ ${err?.message || err}`);
    }
  }

  async function handleNewDesign() {
    const api = getApi();
    if (!api) return;
    try {
      await api.execute("file.new");
      if (!st.embedCompact) {
        try {
          await api.request("ui.home", { open: false });
        } catch {
          // ignore
        }
      }
      st.currentProjectId = null;
      st.projectName = isEs() ? "MiPiezaCAD" : "MyCADPart";
      const inp = st.shellEl?.querySelector("#sc-proj-name");
      if (inp) inp.value = st.projectName;
      showToast(L("📄 Nuevo diseño vacío listo", "📄 New empty design ready"));
    } catch (err) {
      showToast(`⚠️ ${err?.message || err}`);
    }
  }

  async function handleSaveProject() {
    const api = getApi();
    if (!api) {
      showToast(L("Espera a que termine de cargar SolidCraft.", "Wait for SolidCraft to finish loading."));
      return;
    }
    const nameInput = st.shellEl?.querySelector("#sc-proj-name");
    const name = (nameInput?.value || st.projectName || "SolidCraftPart").trim();
    st.projectName = name;

    try {
      const exported = await api.request("document.export");
      if (!exported || !exported.text) {
        throw new Error(L("No se pudo leer el diseño actual.", "Could not read current design."));
      }
      let bodyCount = 0;
      let featureCount = 0;
      try {
        const info = await api.inspect();
        bodyCount = Array.isArray(info?.bodies) ? info.bodies.length : 0;
        featureCount = Array.isArray(info?.features) ? info.features.length : 0;
      } catch {
        // optional metadata
      }

      const res = await apiJson("/api/solidcraft/projects/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          text: exported.text,
          body_count: bodyCount,
          feature_count: featureCount,
        }),
      });
      st.currentProjectId = res.project?.id || null;
      st.projects = res.projects || [];
      if (exported.revision !== undefined) {
        try {
          await api.request("document.saved", { revision: exported.revision });
        } catch {
          // ignore if modified concurrently
        }
      }
      renderProjectsPopover();
      showToast(L(`💾 Proyecto "${name}" guardado localmente`, `💾 Saved project "${name}" locally`));
    } catch (err) {
      showToast(`⚠️ ${L("Error al guardar:", "Save failed:")} ${err?.message || err}`);
    }
  }

  async function openSavedProject(projId) {
    const api = getApi();
    if (!api) return;
    st.projectsMenuOpen = false;
    renderProjectsPopover();
    try {
      const res = await apiJson("/api/solidcraft/projects/load", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: projId }),
      });
      const proj = res.project;
      if (!proj?.text) throw new Error("Proyecto vacío.");
      await api.request("document.import", { text: proj.text, name: proj.name });
      try {
        await api.execute("view.fit");
      } catch {
        // ignore
      }
      st.currentProjectId = proj.id;
      st.projectName = proj.name;
      const inp = st.shellEl?.querySelector("#sc-proj-name");
      if (inp) inp.value = proj.name;
      showToast(L(`📂 Abierto "${proj.name}"`, `📂 Opened "${proj.name}"`));
    } catch (err) {
      showToast(`⚠️ ${L("Error al abrir proyecto:", "Failed to open project:")} ${err?.message || err}`);
    }
  }

  async function deleteSavedProject(projId) {
    try {
      const res = await apiJson("/api/solidcraft/projects/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: projId }),
      });
      st.projects = res.projects || [];
      if (st.currentProjectId === projId) st.currentProjectId = null;
      renderProjectsPopover();
      showToast(L("🗑️ Proyecto eliminado", "🗑️ Project deleted"));
    } catch (err) {
      showToast(`⚠️ ${err?.message || err}`);
    }
  }

  // =========================================================================
  // 1-Click Send to MiaSlicer (3-Tier Watertight B-Rep Export Cascade)
  // =========================================================================

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function tryExportViaOpfs(api, filename, quality) {
    if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    try {
      await root.removeEntry(filename);
    } catch {
      // didn't exist
    }

    await api.execute("file.export_3mf", {
      path: `/opfs/${filename}`,
      quality,
      objects: "body",
      lay_on_print_faces: false,
    });

    // Wait for SolidCraft's async OPFS writer to flush and settle
    let lastSize = -1;
    let stableTicks = 0;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      try {
        const handle = await root.getFileHandle(filename);
        const file = await handle.getFile();
        if (file.size > 64) {
          if (file.size === lastSize) {
            stableTicks += 1;
            if (stableTicks >= 2) {
              const buf = await file.arrayBuffer();
              try {
                await root.removeEntry(filename);
              } catch {
                // ignore cleanup error
              }
              return new Blob([buf], { type: "model/3mf" });
            }
          } else {
            lastSize = file.size;
            stableTicks = 0;
          }
        }
      } catch {
        // file not created yet
      }
      await sleep(90);
    }

    try {
      await root.removeEntry(filename);
    } catch {
      // ignore
    }
    return null;
  }

  async function tryExportViaDownloadCapture(api, filename, quality) {
    const win = st.iframe?.contentWindow;
    if (!win || !win.URL || !win.HTMLAnchorElement) return null;

    const origCreateObjectURL = win.URL.createObjectURL.bind(win.URL);
    const origAnchorClick = win.HTMLAnchorElement.prototype.click;
    const blobByUrl = new Map();
    let capturedBlob = null;
    let resolveCapture = null;
    const capturePromise = new Promise((resolve) => {
      resolveCapture = resolve;
    });

    win.URL.createObjectURL = function (obj) {
      const url = origCreateObjectURL(obj);
      if (obj instanceof win.Blob || obj instanceof Blob) {
        blobByUrl.set(url, obj);
      }
      return url;
    };

    win.HTMLAnchorElement.prototype.click = function () {
      const dl = String(this.download || "");
      const href = String(this.href || "");
      if (dl === filename && blobByUrl.has(href)) {
        capturedBlob = blobByUrl.get(href);
        if (resolveCapture) resolveCapture(capturedBlob);
        return; // suppress browser save dialog
      }
      return origAnchorClick.apply(this, arguments);
    };

    try {
      await api.execute("file.export_3mf", {
        path: `/downloads/${filename}`,
        quality,
        objects: "body",
        lay_on_print_faces: false,
      });

      const blob = await Promise.race([capturePromise, sleep(4000).then(() => capturedBlob)]);
      if (blob && blob.size > 64) {
        return blob;
      }
      return null;
    } finally {
      win.URL.createObjectURL = origCreateObjectURL;
      win.HTMLAnchorElement.prototype.click = origAnchorClick;
    }
  }

  function extractBodyNamesFromInspect(info) {
    const names = [];
    const seen = new Set();
    const pushName = (raw) => {
      const n = typeof raw === "string" ? raw : raw?.name || raw?.body;
      if (n && !seen.has(n)) {
        seen.add(n);
        names.push(n);
      }
    };
    if (Array.isArray(info?.bodies)) {
      for (const b of info.bodies) {
        if (b && b.visible === false) continue;
        pushName(b);
      }
    }
    if (!names.length && Array.isArray(info?.solid_bodies)) {
      for (const b of info.solid_bodies) pushName(b);
    }
    return names;
  }

  async function tryExportViaModelMesh(api, bodyNames) {
    const tolerances =
      st.exportQuality === "finest"
        ? [0.03, 0.06, 0.12, 0.25, 0.5]
        : st.exportQuality === "standard"
        ? [0.08, 0.15, 0.3, 0.6]
        : [0.05, 0.1, 0.2, 0.4, 0.8];

    const out = [];
    for (const bodyName of bodyNames) {
      let fetched = null;
      for (const tol of tolerances) {
        try {
          const res = await api.execute("model.mesh", { body: bodyName, tolerance: tol });
          if (res && Array.isArray(res.positions) && Array.isArray(res.triangles) && res.triangles.length > 0) {
            fetched = res;
            break;
          }
        } catch (err) {
          const msg = String(err?.message || err || "");
          if (msg.includes("transfer budget") || msg.includes("too many")) {
            continue;
          }
          break;
        }
      }
      if (fetched) {
        out.push({
          name: bodyName,
          positions: fetched.positions,
          triangles: fetched.triangles,
        });
      }
    }
    return out;
  }

  async function handleSendToMiaSlicer() {
    if (st.sending) return;
    const api = getApi();
    if (!api) {
      showToast(L("Espera a que termine de cargar SolidCraft.", "Wait for SolidCraft to finish loading."));
      return;
    }

    const nameInput = st.shellEl?.querySelector("#sc-proj-name");
    const projectName = (nameInput?.value || st.projectName || "SolidCraftPart").trim();
    st.projectName = projectName;
    const quality = st.shellEl?.querySelector("#sc-export-quality")?.value || st.exportQuality || "fine";
    st.exportQuality = quality;

    st.sending = true;
    const sendBtn = st.shellEl?.querySelector("#sc-btn-send-slicer");
    if (sendBtn) sendBtn.disabled = true;

    try {
      if (setBusy) setBusy(true, L("Exportando sólido B-Rep desde SolidCraft...", "Exporting B-Rep solid from SolidCraft..."));

      const info = await api.inspect();
      const bodyNames = extractBodyNamesFromInspect(info);
      if (!bodyNames.length) {
        throw new Error(
          L(
            "No hay ningún sólido 3D en SolidCraft todavía. Crea una pieza (ej. Boceto + Extruir o Caja) y vuelve a intentarlo.",
            "There is no 3D solid in SolidCraft yet. Create a solid (e.g. Sketch + Extrude or Box) first."
          )
        );
      }

      const tempFile = `__miaslicer_export_${Date.now()}.3mf`;
      let exportedBlob = null;

      // Tier 1 & 2 (unlimited-triangle exact 3MF — available in Full mode)
      if (!st.embedCompact) {
        try {
          exportedBlob = await tryExportViaOpfs(api, tempFile, quality);
        } catch {
          exportedBlob = null;
        }
        if (!exportedBlob) {
          try {
            exportedBlob = await tryExportViaDownloadCapture(api, tempFile, quality);
          } catch {
            exportedBlob = null;
          }
        }
      }

      let summary = null;
      if (exportedBlob && exportedBlob.size > 64) {
        const fd = new FormData();
        fd.append("file", exportedBlob, `${projectName}.3mf`);
        fd.append("name", projectName);
        fd.append("printer_id", getPrinterId());
        fd.append("lang", getLang());
        const resp = await fetch("/api/solidcraft/send-to-slicer", {
          method: "POST",
          body: fd,
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        summary = data;
      } else {
        // Tier 3 (in-memory model.mesh JSON — works in ?embed=editor and restricted contexts)
        const meshBodies = await tryExportViaModelMesh(api, bodyNames);
        if (!meshBodies.length) {
          throw new Error(
            st.embedCompact
              ? L(
                  "Esta pieza es muy compleja para el límite de malla de Modo Embed. Pulsa 'Modo Completo' arriba y vuelve a enviarla sin límite de triángulos.",
                  "This part exceeds Embed Mode's mesh budget. Click 'Full Mode' above and send again with unlimited triangles."
                )
              : L(
                  "No se pudo extraer la malla 3D de SolidCraft.",
                  "Could not extract the 3D mesh from SolidCraft."
                )
          );
        }
        summary = await apiJson("/api/solidcraft/send-to-slicer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: projectName,
            mesh_bodies: meshBodies,
            printer_id: getPrinterId(),
            lang: getLang(),
            spool_colors: getSpoolColors ? getSpoolColors() : undefined,
          }),
        });
      }

      showToast(L(`🚀 "${projectName}" listo en MiaSlicer para imprimir`, `🚀 "${projectName}" loaded in MiaSlicer`));
      if (onSendToMiaSlicer) {
        await onSendToMiaSlicer(summary);
      }
    } catch (err) {
      showToast(`⚠️ ${err?.message || err}`);
    } finally {
      st.sending = false;
      if (sendBtn) sendBtn.disabled = false;
      if (setBusy) setBusy(false);
    }
  }

  async function toggleEmbedCompactMode() {
    const api = getApi();
    let savedDoc = null;
    if (api) {
      try {
        savedDoc = await api.request("document.export");
      } catch {
        savedDoc = null;
      }
    }
    st.embedCompact = !st.embedCompact;
    updateToolbarTexts();
    loadIframe(async (newApi) => {
      if (savedDoc?.text) {
        try {
          await newApi.request("document.import", {
            text: savedDoc.text,
            name: st.projectName || savedDoc.name || "SolidCraftPart",
          });
          await newApi.execute("view.fit");
        } catch {
          // ignore
        }
      }
    });
  }

  // =========================================================================
  // Installer UI (if workspace/solidcraft_web/ is missing on another PC)
  // =========================================================================

  function renderInstallerView() {
    if (!st.shellEl) return;
    const wrap = st.shellEl.querySelector("#sc-viewport-wrap");
    if (!wrap) return;
    const info = st.statusInfo || {};
    const installing = !!info.installing;
    const pct = Math.max(0, Math.min(100, Number(info.progress) || 0));
    const stageMap = {
      starting: L("Preparando descarga...", "Preparing download..."),
      downloading: L("Descargando SolidCraft WebAssembly oficial (~98 MB)...", "Downloading official SolidCraft WebAssembly (~98 MB)..."),
      extracting: L("Extrayendo archivos locales...", "Extracting local files..."),
      finalizing: L("Finalizando instalación...", "Finalizing installation..."),
    };
    const stageText = stageMap[info.stage] || (info.error ? `⚠️ ${info.error}` : "");

    wrap.innerHTML = `
      <div class="sc-install-card">
        <div class="sc-install-icon">⚡</div>
        <h2>${L("Instalar SolidCraft B-Rep CAD (Local)", "Install SolidCraft B-Rep CAD (Local)")}</h2>
        <p>${L(
          "SolidCraft es un motor CAD paramétrico B-Rep de código abierto (MIT/Apache-2.0) que corre 100% offline en tu navegador con empalmes reales, vaciado 3D, bocetos con restricciones Levenberg-Marquardt y exportación 3MF/STL/STEP.",
          "SolidCraft is an open-source parametric B-Rep CAD engine (MIT/Apache-2.0) running 100% offline in your browser with real fillets, 3D shell, Levenberg-Marquardt sketch constraints, and 3MF/STL/STEP export."
        )}</p>
        ${
          installing
            ? `
          <div class="sc-install-progress-wrap">
            <div class="sc-install-bar"><div class="sc-install-fill" style="width:${pct}%"></div></div>
            <div class="sc-install-stage">${escapeHtml(stageText)} (${pct.toFixed(0)}%)</div>
          </div>`
            : `
          ${info.error ? `<div class="sc-install-err">${escapeHtml(info.error)}</div>` : ""}
          <div class="sc-install-actions">
            <button type="button" id="sc-btn-do-install" class="sc-send-btn">
              ⬇️ ${L(`Descargar e Instalar SolidCraft v${info.target_version || "0.58.0"}`, `Download & Install SolidCraft v${info.target_version || "0.58.0"}`)}
            </button>
            ${
              onSwitchToClassic
                ? `<button type="button" id="sc-btn-install-classic" class="sc-top-btn">📐 ${L("Usar MiaCAD Clásico", "Use Classic MiaCAD")}</button>`
                : ""
            }
          </div>`
        }
      </div>
    `;

    wrap.querySelector("#sc-btn-do-install")?.addEventListener("click", () => startInstall(false));
    wrap.querySelector("#sc-btn-install-classic")?.addEventListener("click", () => {
      if (onSwitchToClassic) onSwitchToClassic();
    });
  }

  function syncUpdateButton() {
    const btn = st.shellEl?.querySelector("#sc-btn-update");
    if (!btn) return;
    const avail = Boolean(st.statusInfo?.update_available && !st.statusInfo?.installing);
    btn.classList.toggle("hidden", !avail);
    if (avail) {
      const target = st.statusInfo?.target_version || "";
      btn.textContent = `⬆️ v${target}`;
      btn.title = L(
        `Actualizar SolidCraft Web a v${target} (conserva tus proyectos)`,
        `Update SolidCraft Web to v${target} (keeps your projects)`
      );
    }
  }

  async function startInstall(force = false, preserveDoc = null) {
    try {
      st.statusInfo = await apiJson("/api/solidcraft/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: Boolean(force) }),
      });
      syncUpdateButton();
      renderInstallerView();
      pollInstallProgress(preserveDoc);
    } catch (err) {
      showToast(`⚠️ ${err?.message || err}`);
    }
  }

  async function handleUpdateSolidCraft() {
    const api = getApi();
    let savedDoc = null;
    if (api) {
      try {
        savedDoc = await api.request("document.export");
      } catch {
        savedDoc = null;
      }
    }
    await startInstall(true, savedDoc);
  }

  function pollInstallProgress(restoreDoc = null) {
    if (st.installPollTimer) clearInterval(st.installPollTimer);
    st.installPollTimer = setInterval(async () => {
      try {
        const info = await apiJson("/api/solidcraft/status");
        st.statusInfo = info;
        syncUpdateButton();
        if (info.installed && !info.installing) {
          clearInterval(st.installPollTimer);
          st.installPollTimer = null;
          st.projects = info.projects || [];
          const wrap = st.shellEl?.querySelector("#sc-viewport-wrap");
          if (wrap) {
            wrap.innerHTML = `<div id="sc-iframe-loading" class="sc-iframe-loading"><div class="sc-spinner"></div><div class="sc-loading-text"></div></div>`;
          }
          loadIframe(async (newApi) => {
            if (restoreDoc?.text) {
              try {
                await newApi.request("document.import", {
                  text: restoreDoc.text,
                  name: st.projectName || restoreDoc.name || "SolidCraftPart",
                });
                await newApi.execute("view.fit");
              } catch {
                // ignore
              }
            }
          });
          return;
        }
        renderInstallerView();
        if (!info.installing) {
          clearInterval(st.installPollTimer);
          st.installPollTimer = null;
        }
      } catch {
        // retry
      }
    }, 900);
  }

  // =========================================================================
  // Mount / Show / Hide (keeps iframe warm so Mia <-> SolidCraft is 0 ms)
  // =========================================================================

  function buildShellDom() {
    const shell = document.createElement("div");
    shell.className = "sc-host-shell";
    shell.innerHTML = `
      <div class="sc-topbar">
        <div class="sc-top-left">
          ${onExitToMia ? `<button type="button" id="sc-btn-back-mia" class="sc-mia-btn">🧸 ${L("Volver a Mia", "Back to Mia")}</button>` : ""}
          ${onOpenProLab ? `<button type="button" id="sc-btn-open-pro" class="sc-top-btn">🔬 ${L("Avanzado", "Pro Lab")}</button>` : ""}
          <div class="sc-engine-switch" role="group" aria-label="CAD Engine">
            <span class="sc-engine-pill active">⚡ SolidCraft B-Rep</span>
            ${onSwitchToClassic ? `<button type="button" id="sc-btn-switch-classic" class="sc-engine-pill">📐 ${L("MiaCAD Clásico", "Classic MiaCAD")}</button>` : ""}
          </div>
          <input id="sc-proj-name" class="sc-proj-input" type="text" maxlength="48" value="${escapeHtml(st.projectName)}" placeholder="${L("Nombre de pieza", "Part name")}" />
          <button type="button" id="sc-btn-new" class="sc-top-btn">📄 ${L("Nuevo", "New")}</button>
          <div class="sc-proj-wrap">
            <button type="button" id="sc-btn-projects" class="sc-top-btn">📂 ${L("Proyectos", "Projects")}</button>
            <div id="sc-projects-popover" class="sc-projects-popover hidden"></div>
          </div>
          <button type="button" id="sc-btn-save" class="sc-top-btn sc-save-btn">💾 ${L("Guardar", "Save")}</button>
        </div>
        <div class="sc-top-right">
          <span id="sc-status-pill" class="sc-status-pill" data-tone="loading">⏳ SolidCraft...</span>
          <button type="button" id="sc-btn-update" class="sc-top-btn sc-update-btn hidden">⬆️ Update</button>
          <button type="button" id="sc-btn-embed-mode" class="sc-top-btn" title="${L("Alternar barra de SolidCraft (Modo Completo permite exportar STEP/STL/3MF ilimitado y Preferencias)", "Toggle SolidCraft chrome (Full Mode unlocks unlimited 3MF/STEP export & Preferences)")}">◱ ${L("Modo Embed", "Embed Mode")}</button>
          <select id="sc-export-quality" class="sc-quality-select" title="${L("Calidad de malla al enviar a MiaSlicer", "Mesh quality when sending to MiaSlicer")}">
            <option value="standard">${L("Estándar", "Standard")}</option>
            <option value="fine" selected>${L("Fina (3D)", "Fine (3D)")}</option>
            <option value="finest">${L("Ultra", "Finest")}</option>
          </select>
          <button type="button" id="sc-btn-send-slicer" class="sc-send-btn">🚀 ${L("Enviar a MiaSlicer", "Send to MiaSlicer")}</button>
        </div>
      </div>
      <div id="sc-viewport-wrap" class="sc-viewport-wrap">
        <div id="sc-iframe-loading" class="sc-iframe-loading">
          <div class="sc-spinner"></div>
          <div class="sc-loading-text">${L("Cargando motor CAD B-Rep SolidCraft (WebAssembly)...", "Loading SolidCraft B-Rep CAD engine (WebAssembly)...")}</div>
        </div>
      </div>
    `;

    shell.querySelector("#sc-btn-back-mia")?.addEventListener("click", () => {
      if (onExitToMia) onExitToMia();
    });
    shell.querySelector("#sc-btn-open-pro")?.addEventListener("click", () => {
      if (onOpenProLab) onOpenProLab();
    });
    shell.querySelector("#sc-btn-switch-classic")?.addEventListener("click", () => {
      if (onSwitchToClassic) onSwitchToClassic();
    });
    shell.querySelector("#sc-proj-name")?.addEventListener("input", (e) => {
      st.projectName = e.target.value;
    });
    shell.querySelector("#sc-btn-new")?.addEventListener("click", handleNewDesign);
    shell.querySelector("#sc-btn-save")?.addEventListener("click", handleSaveProject);
    shell.querySelector("#sc-btn-projects")?.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      st.projectsMenuOpen = !st.projectsMenuOpen;
      if (st.projectsMenuOpen) {
        await refreshProjectsList();
      } else {
        renderProjectsPopover();
      }
    });
    shell.querySelector("#sc-btn-update")?.addEventListener("click", handleUpdateSolidCraft);
    shell.querySelector("#sc-btn-embed-mode")?.addEventListener("click", toggleEmbedCompactMode);
    shell.querySelector("#sc-export-quality")?.addEventListener("change", (e) => {
      st.exportQuality = e.target.value;
    });
    shell.querySelector("#sc-btn-send-slicer")?.addEventListener("click", handleSendToMiaSlicer);

    // Close projects popover if user clicks outside
    shell.addEventListener("click", (ev) => {
      if (!st.projectsMenuOpen) return;
      const wrap = shell.querySelector(".sc-proj-wrap");
      if (wrap && !wrap.contains(ev.target)) {
        st.projectsMenuOpen = false;
        renderProjectsPopover();
      }
    });

    return shell;
  }

  async function mount(hostEl) {
    if (!hostEl) return;
    st.hostEl = hostEl;
    st.visible = true;

    // Fast path: SolidCraft shell & iframe already warm in DOM!
    if (st.shellEl && st.shellEl.parentElement === hostEl) {
      st.shellEl.classList.remove("hidden");
      updateToolbarTexts();
      await syncLanguageToSolidCraft();
      return;
    }

    st.shellEl = buildShellDom();
    hostEl.appendChild(st.shellEl);
    st.mounted = true;
    updateToolbarTexts();

    try {
      const info = await apiJson("/api/solidcraft/status");
      st.statusInfo = info;
      st.projects = info.projects || [];
      syncUpdateButton();
      if (info.installed && !info.installing) {
        loadIframe();
      } else {
        setStatusPill(L("⬇️ Instalación requerida", "⬇️ Setup needed"), "warn");
        renderInstallerView();
        if (info.installing) pollInstallProgress();
      }
    } catch (err) {
      setStatusPill("⚠️ Error", "warn");
      showToast(`⚠️ ${err?.message || err}`);
    }
  }

  function hide() {
    st.visible = false;
    st.projectsMenuOpen = false;
    renderProjectsPopover();
    if (st.shellEl) {
      st.shellEl.classList.add("hidden");
    }
  }

  function destroy() {
    stopTimers();
    st.visible = false;
    st.mounted = false;
    st.apiReady = false;
    if (st.shellEl) {
      st.shellEl.remove();
      st.shellEl = null;
    }
    st.iframe = null;
  }

  async function refreshLanguage() {
    updateToolbarTexts();
    if (st.projectsMenuOpen) renderProjectsPopover();
    await syncLanguageToSolidCraft();
  }

  return {
    mount,
    hide,
    destroy,
    refreshLanguage,
    isMounted: () => st.mounted,
  };
}

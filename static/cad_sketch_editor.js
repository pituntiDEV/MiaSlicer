/**
 * MiaCAD 2D Sketch Editor — Editor de Bocetos 2D estilo Autodesk Fusion 360:
 *  - Planos de boceto: XY (Planta), XZ (Frente), YZ (Perfil)
 *  - Herramientas: Seleccionar/Mover (V), Línea/Polilínea cerrada (L), Rectángulo (R),
 *    Círculo (C), Ranura/Slot (S), Polígono (P)
 *  - Perfil Sólido (azul Fusion) vs Hueco/Corte (blanco rayado) dentro del mismo boceto
 *  - Cotas automáticas en milímetros sobre el plano + edición exacta en mm + Snap a rejilla (1/2.5/5/10 mm)
 *  - Zoom/Pan + Ortho 0°/45°/90° + Espejo U/V + Duplicar + Deshacer + Botón "✅ Terminar Boceto -> 3D"
 */

function eid() {
  return "e_" + Math.random().toString(36).slice(2, 8);
}

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

export function createFusionSketchEditor({ getLang, onFinish, onCancel }) {
  const isEs = () => getLang() === "es";
  const L = (es, en) => (isEs() ? es : en);

  const sk = {
    feature: null,
    plane: "XY",
    entities: [],
    selectedId: null,
    tool: "select", // "select" | "rect" | "circle" | "slot" | "polygon" | "polyline"
    drawRole: "add", // "add" | "hole"
    snapMm: 2.5,
    ortho: false,
    zoom: 4.0, // pixels per mm
    panX: 0,
    panY: 0,
    undoStack: [],
    // Estado temporal de dibujo interactivo
    dragStartMm: null,
    dragCurMm: null,
    polyDraft: [],
    hoverMm: null,
    draggingEntity: null,
    draggingVertexIdx: -1,
  };

  let container = null;
  let canvas = null;
  let ctx = null;
  let keyHandler = null;

  function pushUndo() {
    sk.undoStack.push(deepClone(sk.entities));
    if (sk.undoStack.length > 35) sk.undoStack.shift();
  }

  function snapVal(v) {
    const s = sk.snapMm || 1;
    return Math.round(v / s) * s;
  }

  function screenToMm(px, py) {
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return {
      u: (px - cx) / sk.zoom,
      v: (cy - py) / sk.zoom,
    };
  }

  function mmToScreen(u, v) {
    const cx = canvas.width * 0.5 + sk.panX;
    const cy = canvas.height * 0.5 + sk.panY;
    return {
      x: cx + u * sk.zoom,
      y: cy - v * sk.zoom,
    };
  }

  function applyOrtho(start, cur) {
    if (!sk.ortho || !start) return cur;
    const du = cur.u - start.u;
    const dv = cur.v - start.v;
    const ang = Math.atan2(dv, du);
    const snapAng = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    const dist = Math.hypot(du, dv);
    return {
      u: snapVal(start.u + dist * Math.cos(snapAng)),
      v: snapVal(start.v + dist * Math.sin(snapAng)),
    };
  }

  function fitView() {
    if (!canvas) return;
    sk.panX = 0;
    sk.panY = 0;
    // Calcular extensión de entidades para encuadrar bonito
    let maxR = 45;
    for (const e of sk.entities) {
      if (e.kind === "polyline") {
        for (const p of e.points || []) {
          maxR = Math.max(maxR, Math.abs(p[0]) + 12, Math.abs(p[1]) + 12);
        }
      } else {
        const r = Math.max(Number(e.w) || 0, Number(e.h) || 0, Number(e.diam) || 0, Number(e.len) || 0) * 0.5;
        maxR = Math.max(maxR, Math.abs(Number(e.cx) || 0) + r + 12, Math.abs(Number(e.cy) || 0) + r + 12);
      }
    }
    const minSide = Math.min(canvas.width || 460, canvas.height || 360);
    sk.zoom = Math.max(1.5, Math.min(8.0, (minSide * 0.42) / maxR));
    drawCanvas();
  }

  // =========================================================================
  // DIBUJO DEL LIENZO CAD 2D CON COTAS EN MM ESTILO FUSION 360
  // =========================================================================
  function drawEntityPath(e) {
    ctx.save();
    if (e.kind === "polyline") {
      const pts = e.points || [];
      if (pts.length >= 2) {
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const sp = mmToScreen(p[0], p[1]);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (pts.length >= 3) ctx.closePath();
      }
    } else {
      const c = mmToScreen(Number(e.cx) || 0, Number(e.cy) || 0);
      ctx.translate(c.x, c.y);
      ctx.rotate(-((Number(e.angle) || 0) * Math.PI) / 180);
      if (e.kind === "rect") {
        const w = (Number(e.w) || 20) * sk.zoom;
        const h = (Number(e.h) || 20) * sk.zoom;
        const r = Math.max(0, Math.min((Number(e.fillet) || 0) * sk.zoom, w * 0.48, h * 0.48));
        ctx.beginPath();
        ctx.roundRect(-w * 0.5, -h * 0.5, w, h, r);
      } else if (e.kind === "circle") {
        const rad = Math.max(1, (Number(e.diam) || 12) * 0.5 * sk.zoom);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
      } else if (e.kind === "slot") {
        const hl = Math.max(0, (Number(e.len) || 16) * 0.5 * sk.zoom);
        const rad = Math.max(1, (Number(e.w) || 6) * 0.5 * sk.zoom);
        ctx.beginPath();
        ctx.arc(-hl, 0, rad, Math.PI * 0.5, Math.PI * 1.5);
        ctx.arc(hl, 0, rad, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.closePath();
      } else if (e.kind === "polygon") {
        const sides = Math.max(3, Math.min(12, Number(e.sides) || 6));
        const apothem = Math.max(1, (Number(e.diam) || 18) * 0.5 * sk.zoom);
        const rad = apothem / Math.cos(Math.PI / sides);
        ctx.beginPath();
        for (let k = 0; k < sides; k++) {
          const a = (k + 0.5) * ((Math.PI * 2) / sides);
          const px = rad * Math.cos(a);
          const py = rad * Math.sin(a);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
    }
  }

  function drawDimPill(x, y, text, color = "#1d4ed8") {
    ctx.save();
    ctx.font = "bold 11px ui-monospace, Consolas, sans-serif";
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x - tw * 0.5 - 5, y - 9, tw + 10, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawCanvas() {
    if (!canvas || !ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#fafcff";
    ctx.fillRect(0, 0, W, H);

    // 1) Rejilla milimétrica adaptativa
    const origin = mmToScreen(0, 0);
    const minorStepMm = sk.zoom >= 5 ? 2.5 : sk.zoom >= 2.5 ? 5 : 10;
    const majorStepMm = minorStepMm * 4;
    const uLeft = Math.floor(screenToMm(0, 0).u / minorStepMm) * minorStepMm;
    const uRight = Math.ceil(screenToMm(W, 0).u / minorStepMm) * minorStepMm;
    const vBot = Math.floor(screenToMm(0, H).v / minorStepMm) * minorStepMm;
    const vTop = Math.ceil(screenToMm(0, 0).v / minorStepMm) * minorStepMm;

    for (let u = uLeft; u <= uRight; u += minorStepMm) {
      const sx = origin.x + u * sk.zoom;
      const isMajor = Math.abs(u % majorStepMm) < 1e-3;
      ctx.strokeStyle = isMajor ? "#d6e2f5" : "#eef3fb";
      ctx.lineWidth = isMajor ? 1.2 : 0.8;
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
    }
    for (let v = vBot; v <= vTop; v += minorStepMm) {
      const sy = origin.y - v * sk.zoom;
      const isMajor = Math.abs(v % majorStepMm) < 1e-3;
      ctx.strokeStyle = isMajor ? "#d6e2f5" : "#eef3fb";
      ctx.lineWidth = isMajor ? 1.2 : 0.8;
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
    }

    // 2) Ejes de origen (Rojo U, Verde V) + eje de revolución azul punteado si mode_3d === 'revolve'
    ctx.strokeStyle = "rgba(239, 68, 68, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(W, origin.y); ctx.stroke();

    const isRev = sk.feature && sk.feature.mode_3d === "revolve";
    ctx.save();
    ctx.strokeStyle = isRev ? "#2563eb" : "rgba(34, 197, 94, 0.55)";
    ctx.lineWidth = isRev ? 2.4 : 1.6;
    if (isRev) ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, H); ctx.stroke();
    ctx.restore();

    // Punto de origen (0,0)
    ctx.fillStyle = "#4f46e5";
    ctx.beginPath(); ctx.arc(origin.x, origin.y, 4, 0, Math.PI * 2); ctx.fill();
    if (isRev) {
      drawDimPill(origin.x + 56, 18, L("Eje Revolución (U=0)", "Revolve Axis (U=0)"), "#2563eb");
    }

    // 3) Dibujar primero perfiles sólidos (azul Fusion 360), luego huecos (blanco rayado rojo)
    const ordered = [
      ...sk.entities.filter((e) => e.role !== "hole"),
      ...sk.entities.filter((e) => e.role === "hole"),
    ];

    for (const e of ordered) {
      const isSel = e.id === sk.selectedId;
      const isHole = e.role === "hole";
      drawEntityPath(e);
      if (isHole) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
        ctx.fill();
        ctx.strokeStyle = isSel ? "#f59e0b" : "#e11d48";
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
      } else {
        ctx.fillStyle = isSel ? "rgba(99, 102, 241, 0.28)" : "rgba(59, 130, 246, 0.20)";
        ctx.fill();
        ctx.strokeStyle = isSel ? "#f59e0b" : "#2563eb";
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.stroke();
      }
      ctx.restore();

      // Vértices y cotas automáticas en mm
      if (e.kind === "polyline") {
        const pts = e.points || [];
        pts.forEach((p, idx) => {
          const sp = mmToScreen(p[0], p[1]);
          ctx.fillStyle = isSel ? "#f59e0b" : "#2563eb";
          ctx.beginPath(); ctx.arc(sp.x, sp.y, isSel ? 5 : 3.2, 0, Math.PI * 2); ctx.fill();
          if (isSel && pts.length >= 2) {
            const np = pts[(idx + 1) % pts.length];
            const dist = Math.hypot(np[0] - p[0], np[1] - p[1]);
            if (dist >= 2) {
              const mid = mmToScreen(0.5 * (p[0] + np[0]), 0.5 * (p[1] + np[1]));
              drawDimPill(mid.x, mid.y, `${dist.toFixed(1)}`, isHole ? "#e11d48" : "#1d4ed8");
            }
          }
        });
      } else {
        const c = mmToScreen(Number(e.cx) || 0, Number(e.cy) || 0);
        ctx.fillStyle = isSel ? "#f59e0b" : isHole ? "#e11d48" : "#2563eb";
        ctx.beginPath(); ctx.arc(c.x, c.y, isSel ? 4.5 : 3, 0, Math.PI * 2); ctx.fill();
        const col = isHole ? "#e11d48" : "#1d4ed8";
        if (e.kind === "rect") {
          const w = Number(e.w) || 20;
          const h = Number(e.h) || 20;
          const topPt = mmToScreen(Number(e.cx) || 0, (Number(e.cy) || 0) + h * 0.5);
          const rightPt = mmToScreen((Number(e.cx) || 0) + w * 0.5, Number(e.cy) || 0);
          drawDimPill(topPt.x, topPt.y - 12, `${w} mm`, col);
          if (isSel || sk.entities.length <= 4) drawDimPill(rightPt.x + 24, rightPt.y, `${h} mm`, col);
        } else if (e.kind === "circle") {
          drawDimPill(c.x, c.y - (Number(e.diam) * 0.5 * sk.zoom) - 12, `Ø ${Number(e.diam)}`, col);
        } else if (e.kind === "slot") {
          drawDimPill(c.x, c.y - (Number(e.w) * 0.5 * sk.zoom) - 12, `${Number(e.len)}×${Number(e.w)}`, col);
        } else if (e.kind === "polygon") {
          drawDimPill(c.x, c.y - (Number(e.diam) * 0.5 * sk.zoom) - 12, `${e.sides}L Ø${Number(e.diam)}`, col);
        }
      }
    }

    // 4) Previsualización en vivo de la figura que se está dibujando ahora
    if (sk.tool === "polyline" && sk.polyDraft.length > 0) {
      ctx.save();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      sk.polyDraft.forEach((p, idx) => {
        const sp = mmToScreen(p[0], p[1]);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (sk.hoverMm) {
        const hp = mmToScreen(sk.hoverMm.u, sk.hoverMm.v);
        ctx.lineTo(hp.x, hp.y);
      }
      ctx.stroke();
      // Punto verde de cierre sobre el primer vértice
      const p0 = mmToScreen(sk.polyDraft[0][0], sk.polyDraft[0][1]);
      ctx.fillStyle = "#10b981";
      ctx.beginPath(); ctx.arc(p0.x, p0.y, 6, 0, Math.PI * 2); ctx.fill();
      if (sk.hoverMm) {
        const last = sk.polyDraft[sk.polyDraft.length - 1];
        const segLen = Math.hypot(sk.hoverMm.u - last[0], sk.hoverMm.v - last[1]);
        const mid = mmToScreen(0.5 * (last[0] + sk.hoverMm.u), 0.5 * (last[1] + sk.hoverMm.v));
        drawDimPill(mid.x, mid.y - 10, `${segLen.toFixed(1)} mm`, "#d97706");
      }
      ctx.restore();
    } else if (sk.dragStartMm && sk.dragCurMm && sk.tool !== "select") {
      const preview = buildEntityFromDrag(sk.tool, sk.dragStartMm, sk.dragCurMm);
      if (preview) {
        drawEntityPath(preview);
        ctx.fillStyle = sk.drawRole === "hole" ? "rgba(225,29,72,0.16)" : "rgba(245,158,11,0.22)";
        ctx.fill();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.restore();
        const mid = mmToScreen(0.5 * (sk.dragStartMm.u + sk.dragCurMm.u), 0.5 * (sk.dragStartMm.v + sk.dragCurMm.v));
        if (preview.kind === "rect") drawDimPill(mid.x, mid.y, `${preview.w} × ${preview.h} mm`, "#d97706");
        if (preview.kind === "circle") drawDimPill(mid.x, mid.y - 16, `Ø ${preview.diam} mm`, "#d97706");
        if (preview.kind === "slot") drawDimPill(mid.x, mid.y - 16, `L ${preview.len} × ${preview.w} mm`, "#d97706");
        if (preview.kind === "polygon") drawDimPill(mid.x, mid.y - 16, `6L Ø ${preview.diam} mm`, "#d97706");
      }
    }

    // 5) Mensaje guía si el boceto está vacío
    if (sk.entities.length === 0 && sk.polyDraft.length === 0 && !sk.dragStartMm) {
      drawDimPill(
        W * 0.5,
        H * 0.5 + 32,
        L("✏️ Arrastra en la rejilla para dibujar · R=Rect · C=Círculo · L=Línea · S=Ranura", "✏️ Drag on grid to draw · R=Rect · C=Circle · L=Line · S=Slot"),
        "#4f46e5"
      );
    }

    // 6) Indicador de cursor con snap en mm
    if (sk.hoverMm) {
      const sp = mmToScreen(sk.hoverMm.u, sk.hoverMm.v);
      ctx.fillStyle = "rgba(79,70,229,0.85)";
      ctx.beginPath(); ctx.arc(sp.x, sp.y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function buildEntityFromDrag(tool, a, b) {
    if (tool === "rect") {
      const w = Math.max(2, Math.abs(b.u - a.u));
      const h = Math.max(2, Math.abs(b.v - a.v));
      return {
        id: eid(),
        kind: "rect",
        role: sk.drawRole,
        cx: Math.round((a.u + b.u) * 5) / 10,
        cy: Math.round((a.v + b.v) * 5) / 10,
        w: Math.round(w * 10) / 10,
        h: Math.round(h * 10) / 10,
        fillet: 0,
        angle: 0,
      };
    }
    if (tool === "circle") {
      const r = Math.max(1.5, Math.hypot(b.u - a.u, b.v - a.v));
      return {
        id: eid(),
        kind: "circle",
        role: sk.drawRole,
        cx: a.u,
        cy: a.v,
        diam: Math.round(r * 20) / 10,
        angle: 0,
      };
    }
    if (tool === "slot") {
      const len = Math.max(4, Math.hypot(b.u - a.u, b.v - a.v));
      const ang = Math.round((Math.atan2(b.v - a.v, b.u - a.u) * 180) / Math.PI);
      return {
        id: eid(),
        kind: "slot",
        role: sk.drawRole,
        cx: Math.round((a.u + b.u) * 5) / 10,
        cy: Math.round((a.v + b.v) * 5) / 10,
        len: Math.round(len * 10) / 10,
        w: 6,
        angle: ang,
      };
    }
    if (tool === "polygon") {
      const r = Math.max(2, Math.hypot(b.u - a.u, b.v - a.v));
      return {
        id: eid(),
        kind: "polygon",
        role: sk.drawRole,
        cx: a.u,
        cy: a.v,
        diam: Math.round(r * 20) / 10,
        sides: 6,
        angle: 0,
      };
    }
    return null;
  }

  function hitTestEntity(ptMm) {
    // Primero comprobar vértices de polilínea seleccionada
    const sel = sk.entities.find((x) => x.id === sk.selectedId);
    if (sel && sel.kind === "polyline") {
      for (let i = 0; i < (sel.points || []).length; i++) {
        const p = sel.points[i];
        if (Math.hypot(ptMm.u - p[0], ptMm.v - p[1]) <= Math.max(3, 10 / sk.zoom)) {
          return { entity: sel, vertexIdx: i };
        }
      }
    }
    // Probar entidades de arriba hacia abajo (huecos primero para seleccionarlos fácilmente!)
    const list = [
      ...sk.entities.filter((e) => e.role === "hole").reverse(),
      ...sk.entities.filter((e) => e.role !== "hole").reverse(),
    ];
    for (const e of list) {
      if (e.kind === "polyline") {
        const pts = e.points || [];
        for (let i = 0; i < pts.length; i++) {
          if (Math.hypot(ptMm.u - pts[i][0], ptMm.v - pts[i][1]) <= Math.max(3.5, 11 / sk.zoom)) {
            return { entity: e, vertexIdx: i };
          }
        }
        // Punto dentro del bbox de la polilínea
        if (pts.length >= 3) {
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          if (ptMm.u >= Math.min(...xs) && ptMm.u <= Math.max(...xs) && ptMm.v >= Math.min(...ys) && ptMm.v <= Math.max(...ys)) {
            return { entity: e, vertexIdx: -1 };
          }
        }
      } else {
        const du = ptMm.u - (Number(e.cx) || 0);
        const dv = ptMm.v - (Number(e.cy) || 0);
        if (e.kind === "circle" || e.kind === "polygon") {
          if (Math.hypot(du, dv) <= (Number(e.diam) || 14) * 0.55 + 2) return { entity: e, vertexIdx: -1 };
        } else if (e.kind === "rect") {
          if (Math.abs(du) <= (Number(e.w) || 20) * 0.5 + 2 && Math.abs(dv) <= (Number(e.h) || 20) * 0.5 + 2) {
            return { entity: e, vertexIdx: -1 };
          }
        } else if (e.kind === "slot") {
          if (Math.hypot(du, dv) <= (Number(e.len) || 16) * 0.5 + (Number(e.w) || 6) * 0.5 + 2) {
            return { entity: e, vertexIdx: -1 };
          }
        }
      }
    }
    return null;
  }

  function finishPolylineDraft() {
    if (sk.polyDraft.length >= 3) {
      pushUndo();
      const ent = { id: eid(), kind: "polyline", role: sk.drawRole, points: deepClone(sk.polyDraft) };
      sk.entities.push(ent);
      sk.selectedId = ent.id;
    }
    sk.polyDraft = [];
    renderInspector();
    drawCanvas();
  }

  // =========================================================================
  // INSPECTOR DE ENTIDADES DEL BOCETO (COTAS EXACTAS EN MM)
  // =========================================================================
  function renderInspector() {
    if (!container) return;
    const listEl = container.querySelector("#sk-ent-list");
    const inspEl = container.querySelector("#sk-ent-insp");
    const kindIcons = { rect: "▭", circle: "⭕", slot: "💊", polygon: "⬡", polyline: "📏" };

    listEl.innerHTML = sk.entities
      .map((e, idx) => {
        const active = e.id === sk.selectedId ? "active" : "";
        const roleCls = e.role === "hole" ? "op-cut" : "op-join";
        const lbl =
          e.kind === "rect"
            ? `${e.w}×${e.h} mm`
            : e.kind === "circle"
            ? `Ø ${e.diam} mm`
            : e.kind === "slot"
            ? `Slot ${e.len}×${e.w}`
            : e.kind === "polygon"
            ? `${e.sides}L Ø${e.diam}`
            : `${L("Polilínea", "Polyline")} (${(e.points || []).length} pts)`;
        return `
          <div class="cad-tree-row ${active} ${roleCls}" data-ske="${e.id}">
            <span class="cad-tree-num">${idx + 1}</span>
            <span>${e.role === "hole" ? "⬜" : "🟦"} ${kindIcons[e.kind] || "📐"}</span>
            <span class="cad-tree-name">${lbl}</span>
            <div class="cad-tree-acts">
              <button type="button" data-ske-dup="${e.id}" title="Duplicate">📋</button>
              <button type="button" data-ske-del="${e.id}" title="Delete">🗑️</button>
            </div>
          </div>
        `;
      })
      .join("") || `<div class="empty-mini">${L("Dibuja un perfil con las herramientas de arriba.", "Draw a profile using the tools above.")}</div>`;

    listEl.querySelectorAll("[data-ske]").forEach((row) => {
      row.addEventListener("click", (ev) => {
        if (ev.target.closest("button")) return;
        sk.selectedId = row.dataset.ske;
        renderInspector();
        drawCanvas();
      });
    });
    listEl.querySelectorAll("[data-ske-dup]").forEach((b) => {
      b.addEventListener("click", () => {
        const src = sk.entities.find((x) => x.id === b.dataset.skeDup);
        if (!src) return;
        pushUndo();
        const cp = deepClone(src);
        cp.id = eid();
        if (cp.kind === "polyline") cp.points = cp.points.map((p) => [p[0] + 10, p[1]]);
        else cp.cx = (Number(cp.cx) || 0) + 12;
        sk.entities.push(cp);
        sk.selectedId = cp.id;
        renderInspector();
        drawCanvas();
      });
    });
    listEl.querySelectorAll("[data-ske-del]").forEach((b) => {
      b.addEventListener("click", () => {
        pushUndo();
        sk.entities = sk.entities.filter((x) => x.id !== b.dataset.skeDel);
        if (sk.selectedId === b.dataset.skeDel) sk.selectedId = sk.entities[0]?.id || null;
        renderInspector();
        drawCanvas();
      });
    });

    const cur = sk.entities.find((x) => x.id === sk.selectedId);
    if (!cur) {
      inspEl.innerHTML = `<div class="empty-mini">${L("Haz clic en cualquier trazo para editar sus cotas exactas en mm.", "Click any sketch shape to edit its exact mm dimensions.")}</div>`;
      return;
    }

    const nf = (k, lbl, val, step = 1, min = -200, max = 250) => `
      <label class="cad-num-field">
        <span>${lbl}</span>
        <input type="number" step="${step}" min="${min}" max="${max}" value="${val ?? 0}" data-skf="${k}" />
      </label>`;

    let fields = "";
    if (cur.kind === "rect") {
      fields = `<div class="cad-num-grid">${nf("cx", "Centro U", cur.cx, 1)}${nf("cy", "Centro V", cur.cy, 1)}${nf("w", L("Ancho W", "Width W"), cur.w, 1, 1)}${nf("h", L("Alto H", "Height H"), cur.h, 1, 1)}${nf("fillet", L("Redondeo R", "Fillet R"), cur.fillet || 0, 0.5, 0, 50)}${nf("angle", "Ángulo °", cur.angle || 0, 15, -360, 360)}</div>`;
    } else if (cur.kind === "circle") {
      fields = `<div class="cad-num-grid">${nf("cx", "Centro U", cur.cx, 1)}${nf("cy", "Centro V", cur.cy, 1)}${nf("diam", "Diámetro Ø", cur.diam, 0.5, 1)}</div>`;
    } else if (cur.kind === "slot") {
      fields = `<div class="cad-num-grid">${nf("cx", "Centro U", cur.cx, 1)}${nf("cy", "Centro V", cur.cy, 1)}${nf("len", L("Largo L", "Length L"), cur.len, 1, 2)}${nf("w", L("Ancho W", "Width W"), cur.w, 0.5, 1)}${nf("angle", "Ángulo °", cur.angle || 0, 15, -360, 360)}</div>`;
    } else if (cur.kind === "polygon") {
      fields = `<div class="cad-num-grid">${nf("cx", "Centro U", cur.cx, 1)}${nf("cy", "Centro V", cur.cy, 1)}${nf("diam", "Ø entre caras", cur.diam, 0.5, 2)}${nf("sides", L("Lados", "Sides"), cur.sides || 6, 1, 3, 12)}${nf("angle", "Ángulo °", cur.angle || 0, 15, -360, 360)}</div>`;
    } else if (cur.kind === "polyline") {
      const ptRows = (cur.points || [])
        .map(
          (p, i) => `<div class="sk-pt-row">
            <span>P${i + 1}</span>
            <input type="number" step="0.5" value="${p[0]}" data-sk-pu="${i}" />
            <input type="number" step="0.5" value="${p[1]}" data-sk-pv="${i}" />
            <button type="button" data-sk-pdel="${i}" title="Remove">✕</button>
          </div>`
        )
        .join("");
      fields = `<div class="sk-pts-list">${ptRows}</div>`;
    }

    inspEl.innerHTML = `
      <div class="cad-insp-head">
        <strong>📐 ${L("Cotas del trazo (mm)", "Sketch Dimensions (mm)")}</strong>
        <div class="cad-op-pills">
          <button type="button" class="${cur.role !== "hole" ? "active op-join" : ""}" data-sk-role="add">🟦 ${L("Perfil", "Solid")}</button>
          <button type="button" class="${cur.role === "hole" ? "active op-cut" : ""}" data-sk-role="hole">⬜ ${L("Hueco", "Hole")}</button>
        </div>
      </div>
      ${fields}
      <div class="cad-quick-row" style="margin-top:6px">
        <button type="button" id="btn-sk-mir-u">🪞 ${L("Espejo U", "Mirror U")}</button>
        <button type="button" id="btn-sk-mir-v">🪞 ${L("Espejo V", "Mirror V")}</button>
        <button type="button" id="btn-sk-off-in">➖ ${L("Offset -2", "Offset -2")}</button>
        <button type="button" id="btn-sk-off-out">➕ ${L("Offset +2", "Offset +2")}</button>
      </div>
    `;

    inspEl.querySelectorAll("[data-skf]").forEach((inp) => {
      inp.addEventListener("input", () => {
        cur[inp.dataset.skf] = Number(inp.value);
        drawCanvas();
      });
    });
    inspEl.querySelectorAll("[data-sk-role]").forEach((b) => {
      b.addEventListener("click", () => {
        pushUndo();
        cur.role = b.dataset.skRole;
        renderInspector();
        drawCanvas();
      });
    });
    inspEl.querySelectorAll("[data-sk-pu]").forEach((inp) => {
      inp.addEventListener("input", () => {
        cur.points[Number(inp.dataset.skPu)][0] = Number(inp.value);
        drawCanvas();
      });
    });
    inspEl.querySelectorAll("[data-sk-pv]").forEach((inp) => {
      inp.addEventListener("input", () => {
        cur.points[Number(inp.dataset.skPv)][1] = Number(inp.value);
        drawCanvas();
      });
    });
    inspEl.querySelectorAll("[data-sk-pdel]").forEach((b) => {
      b.addEventListener("click", () => {
        if ((cur.points || []).length <= 3) return;
        pushUndo();
        cur.points.splice(Number(b.dataset.skPdel), 1);
        renderInspector();
        drawCanvas();
      });
    });

    inspEl.querySelector("#btn-sk-mir-u").addEventListener("click", () => {
      pushUndo();
      const cp = deepClone(cur);
      cp.id = eid();
      if (cp.kind === "polyline") cp.points = cp.points.map((p) => [-p[0], p[1]]);
      else cp.cx = -(Number(cp.cx) || 0);
      sk.entities.push(cp);
      sk.selectedId = cp.id;
      renderInspector(); drawCanvas();
    });
    inspEl.querySelector("#btn-sk-mir-v").addEventListener("click", () => {
      pushUndo();
      const cp = deepClone(cur);
      cp.id = eid();
      if (cp.kind === "polyline") cp.points = cp.points.map((p) => [p[0], -p[1]]);
      else cp.cy = -(Number(cp.cy) || 0);
      sk.entities.push(cp);
      sk.selectedId = cp.id;
      renderInspector(); drawCanvas();
    });

    const doOffset = (delta) => {
      if (cur.kind === "polyline") return;
      pushUndo();
      const cp = deepClone(cur);
      cp.id = eid();
      if (delta < 0) cp.role = "hole";
      if (cp.kind === "rect") {
        cp.w = Math.max(2, (Number(cp.w) || 20) + delta * 2);
        cp.h = Math.max(2, (Number(cp.h) || 20) + delta * 2);
        cp.fillet = Math.max(0, (Number(cp.fillet) || 0) + delta);
      } else if (cp.kind === "circle" || cp.kind === "polygon") {
        cp.diam = Math.max(2, (Number(cp.diam) || 14) + delta * 2);
      } else if (cp.kind === "slot") {
        cp.w = Math.max(2, (Number(cp.w) || 6) + delta * 2);
      }
      sk.entities.push(cp);
      sk.selectedId = cp.id;
      renderInspector(); drawCanvas();
    };
    inspEl.querySelector("#btn-sk-off-in").addEventListener("click", () => doOffset(-2.5));
    inspEl.querySelector("#btn-sk-off-out").addEventListener("click", () => doOffset(2.5));
  }

  // =========================================================================
  // MONTAR EL EDITOR DE BOCETO 2D EN EL CONTENEDOR
  // =========================================================================
  function open(hostEl, feature) {
    unmount();
    container = hostEl;
    sk.feature = feature;
    sk.plane = feature.plane || "XY";
    sk.entities = deepClone(feature.entities || []);
    sk.selectedId = sk.entities[0]?.id || null;
    sk.tool = sk.entities.length ? "select" : "rect";
    sk.drawRole = "add";
    sk.undoStack = [];
    sk.polyDraft = [];

    const tools = [
      { id: "select", ico: "🖱️", es: "Mover (V)", en: "Select (V)" },
      { id: "polyline", ico: "📏", es: "Línea (L)", en: "Line (L)" },
      { id: "rect", ico: "▭", es: "Rect (R)", en: "Rect (R)" },
      { id: "circle", ico: "⭕", es: "Círculo (C)", en: "Circle (C)" },
      { id: "slot", ico: "💊", es: "Ranura (S)", en: "Slot (S)" },
      { id: "polygon", ico: "⬡", es: "Polígono (P)", en: "Polygon (P)" },
    ];

    container.innerHTML = `
      <div class="sk-editor-shell">
        <div class="sk-header-bar">
          <div class="sk-header-left">
            <span class="sk-badge">✏️ ${L("MODO BOCETO 2D (FUSION)", "2D SKETCH MODE (FUSION)")}</span>
            <select id="sk-plane-sel" class="cfg-select" style="width:auto;padding:5px 8px">
              <option value="XY" ${(feature.plane || "XY") === "XY" ? "selected" : ""}>XY (${L("Planta / Top", "Top")})</option>
              <option value="XZ" ${feature.plane === "XZ" ? "selected" : ""}>XZ (${L("Frente / Front", "Front")})</option>
              <option value="YZ" ${feature.plane === "YZ" ? "selected" : ""}>YZ (${L("Perfil / Right", "Right")})</option>
            </select>
            <select id="sk-snap-sel" class="cfg-select" style="width:auto;padding:5px 8px">
              <option value="1" ${sk.snapMm === 1 ? "selected" : ""}>Snap 1 mm</option>
              <option value="2.5" ${sk.snapMm === 2.5 ? "selected" : ""}>Snap 2.5 mm</option>
              <option value="5" ${sk.snapMm === 5 ? "selected" : ""}>Snap 5 mm</option>
              <option value="10" ${sk.snapMm === 10 ? "selected" : ""}>Snap 10 mm</option>
            </select>
          </div>
          <div class="sk-header-right">
            <button type="button" id="btn-sk-cancel" class="btn-soft-action" style="flex:0;padding:7px 12px">${L("Cancelar", "Cancel")}</button>
            <button type="button" id="btn-sk-finish" class="btn-confirm-go" style="padding:8px 14px;font-size:13px">✅ ${L("Terminar Boceto → 3D", "Finish Sketch → 3D")}</button>
          </div>
        </div>

        <div class="sk-tools-bar">
          ${tools
            .map(
              (tl) => `<button type="button" class="cad-prim-btn ${sk.tool === tl.id ? "active-tool" : ""}" data-sktool="${tl.id}">
                <span>${tl.ico}</span><small>${isEs() ? tl.es : tl.en}</small>
              </button>`
            )
            .join("")}
          <span class="sk-sep"></span>
          <button type="button" id="btn-sk-role-toggle" class="cad-prim-btn">🟦 ${L("Dibujar: Perfil", "Draw: Solid")}</button>
          <button type="button" id="btn-sk-ortho" class="cad-prim-btn">📐 Ortho</button>
          <button type="button" id="btn-sk-undo-all" class="cad-prim-btn">↩️ ${L("Deshacer", "Undo")}</button>
          <button type="button" id="btn-sk-fit" class="cad-prim-btn">🎯 ${L("Encuadrar", "Fit")}</button>
          <button type="button" id="btn-sk-close-poly" class="cad-prim-btn hidden" style="background:#d3f9d8;border-color:#2ec4b6">✅ ${L("Cerrar Línea", "Close Loop")}</button>
        </div>

        <div class="cad-workspace">
          <div class="cad-viewport-col">
            <div class="sk-canvas-wrap">
              <canvas id="fusion-sketch-canvas" width="600" height="440"></canvas>
              <div id="sk-coord-pill" class="sk-coord-pill">U: 0.0 mm · V: 0.0 mm</div>
            </div>
            <div class="cad-legend">
              <span>🟦 ${L("Azul = Perfil Sólido", "Blue = Solid Profile")}</span>
              <span>⬜ ${L("Blanco/Rojo = Hueco", "White/Red = Cutout Hole")}</span>
              <span>🔍 ${L("Rueda = Zoom · Clic derecho = Mover plano", "Scroll = Zoom · Right-drag = Pan")}</span>
            </div>
          </div>

          <div class="cad-sidebar-col">
            <div class="cad-tree-header">
              <strong>✏️ ${L("Trazos del Boceto", "Sketch Entities")}</strong>
            </div>
            <div id="sk-ent-list" class="cad-feature-tree"></div>
            <div id="sk-ent-insp" class="cad-inspector"></div>
          </div>
        </div>
      </div>
    `;

    canvas = container.querySelector("#fusion-sketch-canvas");
    ctx = canvas.getContext("2d");
    const coordPill = container.querySelector("#sk-coord-pill");
    const btnClosePoly = container.querySelector("#btn-sk-close-poly");

    function updateToolBtns() {
      container.querySelectorAll("[data-sktool]").forEach((b) =>
        b.classList.toggle("active-tool", b.dataset.sktool === sk.tool)
      );
      btnClosePoly.classList.toggle("hidden", !(sk.tool === "polyline" && sk.polyDraft.length >= 3));
      canvas.style.cursor = sk.tool === "select" ? "default" : "crosshair";
    }

    container.querySelector("#sk-plane-sel").addEventListener("change", (e) => {
      sk.plane = e.target.value;
    });
    container.querySelector("#sk-snap-sel").addEventListener("change", (e) => {
      sk.snapMm = Number(e.target.value) || 2.5;
    });
    container.querySelectorAll("[data-sktool]").forEach((b) => {
      b.addEventListener("click", () => {
        if (sk.tool === "polyline" && sk.polyDraft.length >= 3) finishPolylineDraft();
        sk.polyDraft = [];
        sk.tool = b.dataset.sktool;
        updateToolBtns();
        drawCanvas();
      });
    });

    const btnRole = container.querySelector("#btn-sk-role-toggle");
    btnRole.addEventListener("click", () => {
      sk.drawRole = sk.drawRole === "add" ? "hole" : "add";
      btnRole.textContent = sk.drawRole === "add" ? `🟦 ${L("Dibujar: Perfil", "Draw: Solid")}` : `⬜ ${L("Dibujar: Hueco", "Draw: Hole")}`;
      btnRole.classList.toggle("active-hole", sk.drawRole === "hole");
    });

    const btnOrtho = container.querySelector("#btn-sk-ortho");
    btnOrtho.addEventListener("click", () => {
      sk.ortho = !sk.ortho;
      btnOrtho.classList.toggle("active-tool", sk.ortho);
    });

    container.querySelector("#btn-sk-undo-all").addEventListener("click", () => {
      if (sk.polyDraft.length) {
        sk.polyDraft.pop();
        updateToolBtns();
        drawCanvas();
        return;
      }
      if (sk.undoStack.length) {
        sk.entities = sk.undoStack.pop();
        sk.selectedId = sk.entities[0]?.id || null;
        renderInspector();
        drawCanvas();
      }
    });
    container.querySelector("#btn-sk-fit").addEventListener("click", fitView);
    btnClosePoly.addEventListener("click", () => { finishPolylineDraft(); updateToolBtns(); });

    container.querySelector("#btn-sk-cancel").addEventListener("click", () => {
      unmount();
      if (onCancel) onCancel();
    });
    container.querySelector("#btn-sk-finish").addEventListener("click", () => {
      if (sk.polyDraft.length >= 3) finishPolylineDraft();
      const updated = deepClone(sk.entities);
      const plane = sk.plane || "XY";
      unmount();
      if (onFinish) onFinish(updated, plane);
    });

    // Interacción puntero (mouse + touch) en el lienzo 2D
    let isPanning = false;
    let panStart = null;
    let dragOffset = null;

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
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      sk.zoom = Math.max(1.2, Math.min(18, sk.zoom * factor));
      drawCanvas();
    }, { passive: false });

    canvas.addEventListener("pointerdown", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (ev.button === 2 || ev.button === 1) {
        isPanning = true;
        panStart = { x: ev.clientX - sk.panX, y: ev.clientY - sk.panY };
        return;
      }
      const raw = screenToMm(px, py);
      let pt = { u: snapVal(raw.u), v: snapVal(raw.v) };

      if (sk.tool === "polyline") {
        if (sk.polyDraft.length >= 1) {
          const prev = sk.polyDraft[sk.polyDraft.length - 1];
          pt = applyOrtho({ u: prev[0], v: prev[1] }, pt);
        }
        // Si toca cerca del primer punto y hay >= 3 puntos, cierra la figura automáticamente!
        if (sk.polyDraft.length >= 3) {
          const p0 = sk.polyDraft[0];
          if (Math.hypot(pt.u - p0[0], pt.v - p0[1]) <= Math.max(sk.snapMm, 5 / sk.zoom)) {
            finishPolylineDraft();
            updateToolBtns();
            return;
          }
        }
        sk.polyDraft.push([pt.u, pt.v]);
        updateToolBtns();
        drawCanvas();
        return;
      }

      if (sk.tool === "select") {
        const hit = hitTestEntity(raw);
        if (hit) {
          sk.selectedId = hit.entity.id;
          sk.draggingEntity = hit.entity;
          sk.draggingVertexIdx = hit.vertexIdx;
          pushUndo();
          if (hit.entity.kind === "polyline" && hit.vertexIdx === -1) {
            dragOffset = { u: raw.u, v: raw.v, origPts: deepClone(hit.entity.points) };
          } else {
            dragOffset = { u: raw.u - (Number(hit.entity.cx) || 0), v: raw.v - (Number(hit.entity.cy) || 0) };
          }
          renderInspector();
          drawCanvas();
        }
        return;
      }

      // Herramientas de arrastre: rect, circle, slot, polygon
      sk.dragStartMm = pt;
      sk.dragCurMm = pt;
      drawCanvas();
    });

    canvas.addEventListener("pointermove", (ev) => {
      const { px, py } = evtToCanvasXY(ev);
      if (isPanning && panStart) {
        sk.panX = ev.clientX - panStart.x;
        sk.panY = ev.clientY - panStart.y;
        drawCanvas();
        return;
      }
      const raw = screenToMm(px, py);
      let pt = { u: snapVal(raw.u), v: snapVal(raw.v) };
      if (sk.tool === "polyline" && sk.polyDraft.length) {
        const prev = sk.polyDraft[sk.polyDraft.length - 1];
        pt = applyOrtho({ u: prev[0], v: prev[1] }, pt);
      }
      sk.hoverMm = pt;
      coordPill.textContent = `U: ${pt.u.toFixed(1)} mm · V: ${pt.v.toFixed(1)} mm`;

      if (sk.draggingEntity) {
        const e = sk.draggingEntity;
        if (e.kind === "polyline") {
          if (sk.draggingVertexIdx >= 0) {
            e.points[sk.draggingVertexIdx] = [pt.u, pt.v];
          } else if (dragOffset && dragOffset.origPts) {
            const du = snapVal(raw.u - dragOffset.u);
            const dv = snapVal(raw.v - dragOffset.v);
            e.points = dragOffset.origPts.map((p) => [p[0] + du, p[1] + dv]);
          }
        } else {
          e.cx = snapVal(raw.u - (dragOffset ? dragOffset.u : 0));
          e.cy = snapVal(raw.v - (dragOffset ? dragOffset.v : 0));
        }
        drawCanvas();
        return;
      }

      if (sk.dragStartMm) {
        sk.dragCurMm = pt;
        drawCanvas();
        return;
      }
      drawCanvas();
    });

    const endDrag = () => {
      isPanning = false;
      if (sk.draggingEntity) {
        sk.draggingEntity = null;
        sk.draggingVertexIdx = -1;
        renderInspector();
      }
      if (sk.dragStartMm && sk.dragCurMm && sk.tool !== "select" && sk.tool !== "polyline") {
        const created = buildEntityFromDrag(sk.tool, sk.dragStartMm, sk.dragCurMm);
        if (created) {
          pushUndo();
          sk.entities.push(created);
          sk.selectedId = created.id;
          renderInspector();
        }
      }
      sk.dragStartMm = null;
      sk.dragCurMm = null;
      drawCanvas();
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointerleave", () => { isPanning = false; });

    // Atajos de teclado estilo Fusion 360 (V, L, R, C, S, P, Enter, Esc)
    keyHandler = (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA")) return;
      const k = e.key.toLowerCase();
      if (k === "v") { sk.tool = "select"; updateToolBtns(); }
      else if (k === "l") { sk.tool = "polyline"; updateToolBtns(); }
      else if (k === "r") { sk.tool = "rect"; updateToolBtns(); }
      else if (k === "c") { sk.tool = "circle"; updateToolBtns(); }
      else if (k === "s") { sk.tool = "slot"; updateToolBtns(); }
      else if (k === "p") { sk.tool = "polygon"; updateToolBtns(); }
      else if (k === "enter" && sk.tool === "polyline" && sk.polyDraft.length >= 3) { finishPolylineDraft(); updateToolBtns(); }
      else if (k === "escape") { sk.polyDraft = []; sk.dragStartMm = null; updateToolBtns(); drawCanvas(); }
    };
    window.addEventListener("keydown", keyHandler);

    fitView();
    renderInspector();
    updateToolBtns();
  }

  function unmount() {
    if (keyHandler) {
      window.removeEventListener("keydown", keyHandler);
      keyHandler = null;
    }
    container = null;
    canvas = null;
    ctx = null;
  }

  return { open, unmount };
}

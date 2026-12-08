/**
 * MiaCAD Fusion-Style 2D Geometric Constraint Solver & Planar Profile Engine
 *
 * - Grafo paramétrico 2D: puntos, líneas, arcos, círculos, ranuras y 15 tipos de restricciones
 * - Solver iterativo XPBD/Gauss-Seidel (< 1 ms a 60fps durante arrastre)
 * - Auto-Snap estilo Fusion 360: Origen, Coincidente (punto-punto), Punto Medio, Sobre Línea (punto-línea),
 *   Sobre Círculo, guías Horizontal/Vertical y Rejilla
 * - Detección automática de perfiles cerrados (caras planas mínimas con corte automático en uniones T y cruces)
 * - Compilación automática a entidades 3D para core/cad_engine.py (Extrude, Revolve, Shell, Loft)
 */

let _seq = 1;
export function gid(prefix = "g") {
  _seq += 1;
  return `${prefix}_${Date.now().toString(36).slice(-4)}_${_seq.toString(36)}`;
}

export function createEmptySketchGraph() {
  return {
    points: [],
    lines: [],
    circles: [],
    arcs: [],
    slots: [],
    splines: [],
    constraints: [],
  };
}

export function ensureGraphArrays(g) {
  const out = g || createEmptySketchGraph();
  if (!Array.isArray(out.points)) out.points = [];
  if (!Array.isArray(out.lines)) out.lines = [];
  if (!Array.isArray(out.circles)) out.circles = [];
  if (!Array.isArray(out.arcs)) out.arcs = [];
  if (!Array.isArray(out.slots)) out.slots = [];
  if (!Array.isArray(out.splines)) out.splines = [];
  if (!Array.isArray(out.constraints)) out.constraints = [];
  return out;
}

export function cloneGraph(g) {
  return ensureGraphArrays(JSON.parse(JSON.stringify(g || createEmptySketchGraph())));
}

export function getPt(graph, id) {
  return graph.points.find((p) => p.id === id) || null;
}

export function getLine(graph, id) {
  return graph.lines.find((l) => l.id === id) || null;
}

export function getCircle(graph, id) {
  return graph.circles.find((c) => c.id === id) || null;
}

export function addPoint(graph, x, y, fixed = false) {
  const p = { id: gid("p"), x: Number(x) || 0, y: Number(y) || 0, fixed: !!fixed };
  graph.points.push(p);
  return p;
}

export function addLine(graph, p1Id, p2Id, construction = false) {
  if (!p1Id || !p2Id || p1Id === p2Id) return null;
  const existing = graph.lines.find(
    (l) => (l.p1 === p1Id && l.p2 === p2Id) || (l.p1 === p2Id && l.p2 === p1Id)
  );
  if (existing) return existing;
  const l = { id: gid("l"), p1: p1Id, p2: p2Id, construction: !!construction };
  graph.lines.push(l);
  return l;
}

export function addCircle(graph, centerId, r, construction = false, role = "auto") {
  const c = {
    id: gid("c"),
    center: centerId,
    r: Math.max(0.5, Number(r) || 8),
    construction: !!construction,
    role,
  };
  graph.circles.push(c);
  return c;
}

export function addArc(graph, centerId, p1Id, p2Id, ccw = true, construction = false) {
  const a = {
    id: gid("a"),
    center: centerId,
    p1: p1Id,
    p2: p2Id,
    ccw: ccw !== false,
    construction: !!construction,
  };
  graph.arcs.push(a);
  return a;
}

export function addSlot(graph, p1Id, p2Id, r, construction = false, role = "auto") {
  const s = {
    id: gid("s"),
    p1: p1Id,
    p2: p2Id,
    r: Math.max(0.5, Number(r) || 3),
    construction: !!construction,
    role,
  };
  graph.slots.push(s);
  return s;
}

/**
 * Curva Spline por Puntos de Ajuste (Fit Point Spline — estilo Fusion 360)
 */
export function addSpline(graph, ptIds, closed = false, construction = false) {
  ensureGraphArrays(graph);
  if (!Array.isArray(ptIds) || ptIds.length < 2) return null;
  const sp = {
    id: gid("sp"),
    pts: ptIds.slice(),
    closed: !!closed,
    construction: !!construction,
  };
  graph.splines.push(sp);
  return sp;
}

export function deleteSpline(graph, splineId) {
  ensureGraphArrays(graph);
  graph.splines = graph.splines.filter((s) => s.id !== splineId);
  pruneOrphanPoints(graph);
}

/**
 * Evalúa una Fit Point Spline con interpolación Catmull-Rom centrípeta (pasa exactamente por cada punto)
 */
export function sampleSplinePoints(graph, spline, segsPerSpan = 10) {
  const raw = (spline.pts || []).map((id) => getPt(graph, id)).filter(Boolean);
  const n = raw.length;
  if (n < 2) return [];
  if (n === 2) return [[raw[0].x, raw[0].y], [raw[1].x, raw[1].y]];

  const closed = !!spline.closed && n >= 3;
  const out = [];
  const evalCR = (p0, p1, p2, p3, t) => {
    const t2 = t * t;
    const t3 = t2 * t;
    const x =
      0.5 *
      ((2 * p1.x) +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
    const y =
      0.5 *
      ((2 * p1.y) +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
    return [x, y];
  };

  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = closed ? raw[(i - 1 + n) % n] : raw[Math.max(0, i - 1)];
    const p1 = raw[i];
    const p2 = closed ? raw[(i + 1) % n] : raw[i + 1];
    const p3 = closed ? raw[(i + 2) % n] : raw[Math.min(n - 1, i + 2)];
    for (let s = 0; s < segsPerSpan; s++) {
      out.push(evalCR(p0, p1, p2, p3, s / segsPerSpan));
    }
  }
  if (closed) out.push([raw[0].x, raw[0].y]);
  else out.push([raw[n - 1].x, raw[n - 1].y]);
  return out;
}

export function addConstraint(graph, spec) {
  const c = { id: gid("k"), ...spec };
  // Evitar duplicados exactos
  const dup = graph.constraints.find((k) => {
    if (k.type !== c.type) return false;
    if (c.type === "coincident") return (k.a === c.a && k.b === c.b) || (k.a === c.b && k.b === c.a);
    if (c.type === "point_on_line" || c.type === "midpoint") return k.p === c.p && k.line === c.line;
    if (c.type === "point_on_circle") return k.p === c.p && k.circle === c.circle;
    if (c.type === "horizontal" || c.type === "vertical") {
      if (c.line) return k.line === c.line;
      return (k.p1 === c.p1 && k.p2 === c.p2) || (k.p1 === c.p2 && k.p2 === c.p1);
    }
    if (c.type === "perpendicular" || c.type === "parallel") {
      return (k.l1 === c.l1 && k.l2 === c.l2) || (k.l1 === c.l2 && k.l2 === c.l1);
    }
    if (c.type === "equal") return k.kind === c.kind && ((k.a === c.a && k.b === c.b) || (k.a === c.b && k.b === c.a));
    if (c.type === "concentric") return (k.c1 === c.c1 && k.c2 === c.c2) || (k.c1 === c.c2 && k.c2 === c.c1);
    if (c.type === "tangent") return k.line === c.line && k.circle === c.circle;
    if (c.type === "fix") return k.p === c.p;
    if (c.type === "length") return k.line === c.line;
    if (c.type === "diameter") return k.circle === c.circle;
    if (c.type === "distance") return (k.p1 === c.p1 && k.p2 === c.p2) || (k.p1 === c.p2 && k.p2 === c.p1);
    if (c.type === "angle") return (k.l1 === c.l1 && k.l2 === c.l2) || (k.l1 === c.l2 && k.l2 === c.l1);
    return false;
  });
  if (dup) {
    if (c.value !== undefined) dup.value = c.value;
    if (c.x !== undefined) { dup.x = c.x; dup.y = c.y; }
    return dup;
  }
  graph.constraints.push(c);
  return c;
}

/**
 * Crea un rectángulo de 2 puntos usando 4 líneas reales + restricciones H/V automáticas (como Fusion 360)
 */
export function addConstrainedRect(graph, x0, y0, x1, y1, construction = false) {
  const p1 = addPoint(graph, x0, y0);
  const p2 = addPoint(graph, x1, y0);
  const p3 = addPoint(graph, x1, y1);
  const p4 = addPoint(graph, x0, y1);
  const l1 = addLine(graph, p1.id, p2.id, construction);
  const l2 = addLine(graph, p2.id, p3.id, construction);
  const l3 = addLine(graph, p3.id, p4.id, construction);
  const l4 = addLine(graph, p4.id, p1.id, construction);
  addConstraint(graph, { type: "horizontal", line: l1.id });
  addConstraint(graph, { type: "vertical", line: l2.id });
  addConstraint(graph, { type: "horizontal", line: l3.id });
  addConstraint(graph, { type: "vertical", line: l4.id });
  return { points: [p1, p2, p3, p4], lines: [l1, l2, l3, l4] };
}

/**
 * Crea un polígono regular de N lados con líneas reales + restricciones de igualdad
 */
export function addRegularPolygon(graph, cx, cy, apothem, sides = 6, angleDeg = 0, construction = false) {
  const n = Math.max(3, Math.min(12, Number(sides) || 6));
  const rad = Math.max(1, Number(apothem) || 10) / Math.cos(Math.PI / n);
  const a0 = ((Number(angleDeg) || 0) * Math.PI) / 180;
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = a0 + (k + 0.5) * ((Math.PI * 2) / n);
    pts.push(addPoint(graph, cx + rad * Math.cos(a), cy + rad * Math.sin(a)));
  }
  const lines = [];
  for (let k = 0; k < n; k++) {
    lines.push(addLine(graph, pts[k].id, pts[(k + 1) % n].id, construction));
  }
  for (let k = 1; k < n; k++) {
    addConstraint(graph, { type: "equal", kind: "line", a: lines[0].id, b: lines[k].id });
  }
  return { points: pts, lines };
}

// =========================================================================
// SOLVER ITERATIVO DE RESTRICCIONES GEOMÉTRICAS 2D (ESTILO FUSION 360)
// =========================================================================
function wrapAnglePi(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function rotateSegment(pa, pb, dTheta, wa, wb) {
  if (Math.abs(dTheta) < 1e-7) return;
  if (wa === 0 && wb === 0) return;
  const c = Math.cos(dTheta);
  const s = Math.sin(dTheta);
  if (wa === 0) {
    // Pivotar sobre pa
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    pb.x = pa.x + dx * c - dy * s;
    pb.y = pa.y + dx * s + dy * c;
  } else if (wb === 0) {
    // Pivotar sobre pb
    const dx = pa.x - pb.x, dy = pa.y - pb.y;
    pa.x = pb.x + dx * c - dy * s;
    pa.y = pb.y + dx * s + dy * c;
  } else {
    const mx = 0.5 * (pa.x + pb.x), my = 0.5 * (pa.y + pb.y);
    const dax = pa.x - mx, day = pa.y - my;
    const dbx = pb.x - mx, dby = pb.y - my;
    pa.x = mx + dax * c - day * s;
    pa.y = my + dax * s + day * c;
    pb.x = mx + dbx * c - dby * s;
    pb.y = my + dbx * s + dby * c;
  }
}

export function solveSketchGraph(graph, pinnedIds = [], iterations = 55) {
  if (!graph || !graph.points) return;
  const ptMap = new Map(graph.points.map((p) => [p.id, p]));
  const lineMap = new Map(graph.lines.map((l) => [l.id, l]));
  const cirMap = new Map(graph.circles.map((c) => [c.id, c]));
  const pinned = new Set(pinnedIds || []);

  // Sincronizar banderas fixed desde restricciones "fix"
  const fixConstraints = new Map();
  for (const k of graph.constraints || []) {
    if (k.type === "fix" && ptMap.has(k.p)) {
      fixConstraints.set(k.p, k);
      const p = ptMap.get(k.p);
      p.fixed = true;
      if (k.x === undefined) { k.x = p.x; k.y = p.y; }
    }
  }
  for (const p of graph.points) {
    if (p.fixed && !p.projected && !fixConstraints.has(p.id)) p.fixed = false;
  }

  // Longitudes/diámetros bloqueados por cotas explícitas (para Equal)
  const lockedLen = new Map();
  const lockedDiam = new Map();
  for (const k of graph.constraints || []) {
    if (k.type === "length") lockedLen.set(k.line, Math.max(0.5, Number(k.value) || 10));
    if (k.type === "diameter") lockedDiam.set(k.circle, Math.max(0.5, Number(k.value) || 10));
  }

  const invW = (p) => (!p || p.fixed || p.projected || pinned.has(p.id) ? 0 : 1);

  const projectDist = (pa, pb, targetLen) => {
    const wa = invW(pa), wb = invW(pb), ws = wa + wb;
    if (ws <= 0) return;
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const d = Math.hypot(dx, dy);
    const ux = d > 1e-6 ? dx / d : 1;
    const uy = d > 1e-6 ? dy / d : 0;
    const err = d - targetLen;
    pa.x += err * (wa / ws) * ux;
    pa.y += err * (wa / ws) * uy;
    pb.x -= err * (wb / ws) * ux;
    pb.y -= err * (wb / ws) * uy;
  };

  for (let it = 0; it < iterations; it++) {
    // Mantener validez geométrica de arcos: dist(center, p1) == dist(center, p2)
    for (const arc of graph.arcs || []) {
      const pc = ptMap.get(arc.center), p1 = ptMap.get(arc.p1), p2 = ptMap.get(arc.p2);
      if (!pc || !p1 || !p2) continue;
      const r1 = Math.hypot(p1.x - pc.x, p1.y - pc.y);
      const r2 = Math.hypot(p2.x - pc.x, p2.y - pc.y);
      const rAvg = Math.max(0.5, 0.5 * (r1 + r2));
      projectDist(pc, p1, rAvg);
      projectDist(pc, p2, rAvg);
    }

    for (const k of graph.constraints || []) {
      if (k.type === "fix") {
        const p = ptMap.get(k.p);
        if (p) { p.x = k.x; p.y = k.y; }
      } else if (k.type === "coincident") {
        const pa = ptMap.get(k.a), pb = ptMap.get(k.b);
        if (!pa || !pb) continue;
        const wa = invW(pa), wb = invW(pb), ws = wa + wb;
        if (ws > 0) {
          const dx = pb.x - pa.x, dy = pb.y - pa.y;
          pa.x += dx * (wa / ws); pa.y += dy * (wa / ws);
          pb.x -= dx * (wb / ws); pb.y -= dy * (wb / ws);
        }
      } else if (k.type === "point_on_line") {
        const pp = ptMap.get(k.p);
        const l = lineMap.get(k.line);
        if (!pp || !l) continue;
        const pa = ptMap.get(l.p1), pb = ptMap.get(l.p2);
        if (!pa || !pb) continue;
        const vx = pb.x - pa.x, vy = pb.y - pa.y;
        const l2 = vx * vx + vy * vy;
        if (l2 > 1e-8) {
          const len = Math.sqrt(l2);
          const nx = -vy / len, ny = vx / len;
          const dist = (pp.x - pa.x) * nx + (pp.y - pa.y) * ny;
          const t = Math.max(0, Math.min(1, ((pp.x - pa.x) * vx + (pp.y - pa.y) * vy) / l2));
          const wp = invW(pp), wa = invW(pa), wb = invW(pb);
          const cA = 1 - t, cB = t;
          const denom = wp + wa * cA * cA + wb * cB * cB;
          if (denom > 1e-9) {
            const lam = dist / denom;
            pp.x -= lam * wp * nx; pp.y -= lam * wp * ny;
            pa.x += lam * wa * cA * nx; pa.y += lam * wa * cA * ny;
            pb.x += lam * wb * cB * nx; pb.y += lam * wb * cB * ny;
          }
        }
      } else if (k.type === "point_on_circle") {
        const pp = ptMap.get(k.p), cir = cirMap.get(k.circle);
        if (!pp || !cir) continue;
        const pc = ptMap.get(cir.center);
        if (!pc) continue;
        projectDist(pc, pp, cir.r);
      } else if (k.type === "horizontal") {
        const l = k.line ? lineMap.get(k.line) : null;
        const pa = l ? ptMap.get(l.p1) : ptMap.get(k.p1);
        const pb = l ? ptMap.get(l.p2) : ptMap.get(k.p2);
        if (!pa || !pb) continue;
        const wa = invW(pa), wb = invW(pb), ws = wa + wb;
        if (ws > 0) {
          const dy = pb.y - pa.y;
          pa.y += dy * (wa / ws);
          pb.y -= dy * (wb / ws);
        }
      } else if (k.type === "vertical") {
        const l = k.line ? lineMap.get(k.line) : null;
        const pa = l ? ptMap.get(l.p1) : ptMap.get(k.p1);
        const pb = l ? ptMap.get(l.p2) : ptMap.get(k.p2);
        if (!pa || !pb) continue;
        const wa = invW(pa), wb = invW(pb), ws = wa + wb;
        if (ws > 0) {
          const dx = pb.x - pa.x;
          pa.x += dx * (wa / ws);
          pb.x -= dx * (wb / ws);
        }
      } else if (k.type === "midpoint") {
        const pp = ptMap.get(k.p), l = lineMap.get(k.line);
        if (!pp || !l) continue;
        const pa = ptMap.get(l.p1), pb = ptMap.get(l.p2);
        if (!pa || !pb) continue;
        const ex = pp.x - 0.5 * (pa.x + pb.x);
        const ey = pp.y - 0.5 * (pa.y + pb.y);
        const wp = invW(pp), wa = invW(pa), wb = invW(pb);
        const denom = wp + 0.25 * (wa + wb);
        if (denom > 1e-9) {
          pp.x -= ex * (wp / denom); pp.y -= ey * (wp / denom);
          pa.x += ex * ((0.5 * wa) / denom); pa.y += ey * ((0.5 * wa) / denom);
          pb.x += ex * ((0.5 * wb) / denom); pb.y += ey * ((0.5 * wb) / denom);
        }
      } else if (k.type === "concentric") {
        const c1 = cirMap.get(k.c1), c2 = cirMap.get(k.c2);
        if (!c1 || !c2) continue;
        const pa = ptMap.get(c1.center), pb = ptMap.get(c2.center);
        if (!pa || !pb) continue;
        const wa = invW(pa), wb = invW(pb), ws = wa + wb;
        if (ws > 0) {
          const dx = pb.x - pa.x, dy = pb.y - pa.y;
          pa.x += dx * (wa / ws); pa.y += dy * (wa / ws);
          pb.x -= dx * (wb / ws); pb.y -= dy * (wb / ws);
        }
      } else if (k.type === "length") {
        const l = lineMap.get(k.line);
        if (!l) continue;
        const pa = ptMap.get(l.p1), pb = ptMap.get(l.p2);
        if (pa && pb) projectDist(pa, pb, Math.max(0.5, Number(k.value) || 10));
      } else if (k.type === "distance") {
        const pa = ptMap.get(k.p1), pb = ptMap.get(k.p2);
        if (pa && pb) projectDist(pa, pb, Math.max(0.1, Number(k.value) || 10));
      } else if (k.type === "diameter") {
        const cir = cirMap.get(k.circle);
        if (cir) cir.r = Math.max(0.5, (Number(k.value) || 10) * 0.5);
      } else if (k.type === "equal") {
        if (k.kind === "circle") {
          const c1 = cirMap.get(k.a), c2 = cirMap.get(k.b);
          if (!c1 || !c2) continue;
          const d1 = lockedDiam.get(c1.id), d2 = lockedDiam.get(c2.id);
          const targetR = d1 ? d1 * 0.5 : d2 ? d2 * 0.5 : 0.5 * (c1.r + c2.r);
          c1.r = targetR;
          c2.r = targetR;
        } else {
          const l1 = lineMap.get(k.a), l2 = lineMap.get(k.b);
          if (!l1 || !l2) continue;
          const a1 = ptMap.get(l1.p1), b1 = ptMap.get(l1.p2);
          const a2 = ptMap.get(l2.p1), b2 = ptMap.get(l2.p2);
          if (!a1 || !b1 || !a2 || !b2) continue;
          const len1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
          const len2 = Math.hypot(b2.x - a2.x, b2.y - a2.y);
          const target = lockedLen.get(l1.id) ?? lockedLen.get(l2.id) ?? 0.5 * (len1 + len2);
          projectDist(a1, b1, target);
          projectDist(a2, b2, target);
        }
      } else if (k.type === "parallel" || k.type === "perpendicular" || k.type === "angle") {
        const l1 = lineMap.get(k.l1), l2 = lineMap.get(k.l2);
        if (!l1 || !l2) continue;
        const a1 = ptMap.get(l1.p1), b1 = ptMap.get(l1.p2);
        const a2 = ptMap.get(l2.p1), b2 = ptMap.get(l2.p2);
        if (!a1 || !b1 || !a2 || !b2) continue;
        const ang1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
        const ang2 = Math.atan2(b2.y - a2.y, b2.x - a2.x);
        let diff = 0;
        if (k.type === "parallel") {
          diff = wrapAnglePi(ang2 - ang1);
          if (diff > Math.PI * 0.5) diff -= Math.PI;
          if (diff < -Math.PI * 0.5) diff += Math.PI;
        } else if (k.type === "perpendicular") {
          const dPlus = wrapAnglePi(ang2 - (ang1 + Math.PI * 0.5));
          const dMinus = wrapAnglePi(ang2 - (ang1 - Math.PI * 0.5));
          diff = Math.abs(dPlus) < Math.abs(dMinus) ? dPlus : dMinus;
        } else {
          const targetRad = ((Number(k.value) || 45) * Math.PI) / 180;
          const dPlus = wrapAnglePi(ang2 - (ang1 + targetRad));
          const dMinus = wrapAnglePi(ang2 - (ang1 - targetRad));
          diff = Math.abs(dPlus) < Math.abs(dMinus) ? dPlus : dMinus;
        }
        const w1a = invW(a1), w1b = invW(b1), w2a = invW(a2), w2b = invW(b2);
        const m1 = w1a + w1b > 0 ? 1 : 0;
        const m2 = w2a + w2b > 0 ? 1 : 0;
        if (m1 + m2 > 0) {
          const step = 0.65 * diff;
          if (m1 && m2) {
            rotateSegment(a1, b1, step * 0.5, w1a, w1b);
            rotateSegment(a2, b2, -step * 0.5, w2a, w2b);
          } else if (m1) {
            rotateSegment(a1, b1, step, w1a, w1b);
          } else {
            rotateSegment(a2, b2, -step, w2a, w2b);
          }
        }
      } else if (k.type === "tangent") {
        const l = lineMap.get(k.line), cir = cirMap.get(k.circle);
        if (!l || !cir) continue;
        const pa = ptMap.get(l.p1), pb = ptMap.get(l.p2), pc = ptMap.get(cir.center);
        if (!pa || !pb || !pc) continue;
        const vx = pb.x - pa.x, vy = pb.y - pa.y;
        const l2 = vx * vx + vy * vy;
        if (l2 > 1e-8) {
          const len = Math.sqrt(l2);
          const nx = -vy / len, ny = vx / len;
          const sd = (pc.x - pa.x) * nx + (pc.y - pa.y) * ny;
          const target = (sd >= 0 ? 1 : -1) * cir.r;
          const err = sd - target;
          const t = Math.max(0, Math.min(1, ((pc.x - pa.x) * vx + (pc.y - pa.y) * vy) / l2));
          const wc = invW(pc), wa = invW(pa), wb = invW(pb);
          const cA = 1 - t, cB = t;
          const denom = wc + wa * cA * cA + wb * cB * cB;
          if (denom > 1e-9) {
            const lam = err / denom;
            pc.x -= lam * wc * nx; pc.y -= lam * wc * ny;
            pa.x += lam * wa * cA * nx; pa.y += lam * wa * cA * ny;
            pb.x += lam * wb * cB * nx; pb.y += lam * wb * cB * ny;
          }
        }
      }
    }
  }
}

// =========================================================================
// MOTOR DE AUTO-SNAP ESTILO FUSION 360 (PUNTO-PUNTO, PUNTO MEDIO, SOBRE LÍNEA)
// =========================================================================
export function findSketchSnap(graph, rawU, rawV, zoom, opts = {}) {
  const tolMm = Math.max(1.0, (opts.snapPx || 12) / Math.max(1, zoom));
  const excludePts = new Set(opts.excludePts || []);
  const ptMap = new Map(graph.points.map((p) => [p.id, p]));

  // 1) Punto existente (Coincidente punto-punto)
  let bestPt = null;
  let bestPtD = tolMm;
  for (const p of graph.points) {
    if (excludePts.has(p.id)) continue;
    const d = Math.hypot(p.x - rawU, p.y - rawV);
    if (d < bestPtD) {
      bestPtD = d;
      bestPt = p;
    }
  }
  if (bestPt) {
    return { type: "coincident", x: bestPt.x, y: bestPt.y, ptId: bestPt.id, glyph: "✕" };
  }

  // 2) Origen (0, 0)
  if (Math.hypot(rawU, rawV) < tolMm) {
    return { type: "origin", x: 0, y: 0, glyph: "◎" };
  }

  // 3) Punto medio de línea (△ Midpoint)
  let bestMid = null;
  let bestMidD = tolMm * 0.9;
  for (const l of graph.lines) {
    const a = ptMap.get(l.p1), b = ptMap.get(l.p2);
    if (!a || !b) continue;
    const mx = 0.5 * (a.x + b.x), my = 0.5 * (a.y + b.y);
    const d = Math.hypot(mx - rawU, my - rawV);
    if (d < bestMidD) {
      bestMidD = d;
      bestMid = { type: "midpoint", x: mx, y: my, lineId: l.id, glyph: "△" };
    }
  }
  if (bestMid) return bestMid;

  // 4) Punto sobre línea (✕ Point-on-Line — ¡Une una línea al tocar cualquier línea existente!)
  let bestOnLine = null;
  let bestLineD = tolMm * 0.85;
  for (const l of graph.lines) {
    const a = ptMap.get(l.p1), b = ptMap.get(l.p2);
    if (!a || !b) continue;
    if (excludePts.has(l.p1) && excludePts.has(l.p2)) continue;
    const vx = b.x - a.x, vy = b.y - a.y;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-6) continue;
    const t = ((rawU - a.x) * vx + (rawV - a.y) * vy) / l2;
    if (t <= 0.02 || t >= 0.98) continue;
    const px = a.x + vx * t, py = a.y + vy * t;
    const d = Math.hypot(px - rawU, py - rawV);
    if (d < bestLineD) {
      bestLineD = d;
      bestOnLine = { type: "point_on_line", x: px, y: py, lineId: l.id, t, glyph: "✕" };
    }
  }
  if (bestOnLine) return bestOnLine;

  // 5) Borde de círculo (Point-on-Circle)
  for (const cir of graph.circles) {
    const c = ptMap.get(cir.center);
    if (!c) continue;
    const dCenter = Math.hypot(rawU - c.x, rawV - c.y);
    if (dCenter > 1e-4 && Math.abs(dCenter - cir.r) < tolMm * 0.75) {
      const ang = Math.atan2(rawV - c.y, rawU - c.x);
      return {
        type: "point_on_circle",
        x: c.x + cir.r * Math.cos(ang),
        y: c.y + cir.r * Math.sin(ang),
        circleId: cir.id,
        glyph: "✕",
      };
    }
  }

  // 6) Alineación automática Horizontal / Vertical desde punto ancla + Snap a rejilla
  let x = rawU;
  let y = rawV;
  let inferHV = null;
  const hvTol = Math.max(0.8, 7 / Math.max(1, zoom));
  if (opts.anchorPt) {
    if (Math.abs(rawV - opts.anchorPt.y) < hvTol && Math.abs(rawU - opts.anchorPt.x) > 1.0) {
      y = opts.anchorPt.y;
      inferHV = "horizontal";
    } else if (Math.abs(rawU - opts.anchorPt.x) < hvTol && Math.abs(rawV - opts.anchorPt.y) > 1.0) {
      x = opts.anchorPt.x;
      inferHV = "vertical";
    }
  }
  if (opts.snapToGrid && opts.snapMm > 0) {
    const s = opts.snapMm;
    if (inferHV !== "vertical") x = Math.round(x / s) * s;
    if (inferHV !== "horizontal") y = Math.round(y / s) * s;
  } else {
    x = Math.round(x * 20) / 20;
    y = Math.round(y * 20) / 20;
  }
  return { type: inferHV ? `infer_${inferHV}` : "grid", x, y, inferHV };
}

// =========================================================================
// HERRAMIENTAS MODIFY 2D: TRIM (RECORTAR), FILLET (EMPALME 2D), OFFSET, MIRROR
// =========================================================================
function segmentIntersectionParams(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay;
  const sx = dx - cx, sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = cx - ax, qpy = cy - ay;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t > 1e-4 && t < 1 - 1e-4 && u > -1e-4 && u < 1 + 1e-4) {
    return { t, u, x: ax + t * rx, y: ay + t * ry };
  }
  return null;
}

export function trimLineAtCursor(graph, lineId, clickU, clickV) {
  const line = getLine(graph, lineId);
  if (!line) return false;
  const ptMap = new Map(graph.points.map((p) => [p.id, p]));
  const pa = ptMap.get(line.p1), pb = ptMap.get(line.p2);
  if (!pa || !pb) return false;

  const vx = pb.x - pa.x, vy = pb.y - pa.y;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) {
    deleteLine(graph, lineId);
    return true;
  }
  const clickT = Math.max(0, Math.min(1, ((clickU - pa.x) * vx + (clickV - pa.y) * vy) / l2));

  // Encontrar todos los cortes sobre esta línea (cruces + puntos tocando la línea)
  const cuts = [{ t: 0, ptId: pa.id }, { t: 1, ptId: pb.id }];
  for (const p of graph.points) {
    if (p.id === pa.id || p.id === pb.id) continue;
    const t = ((p.x - pa.x) * vx + (p.y - pa.y) * vy) / l2;
    if (t > 0.01 && t < 0.99) {
      const d = Math.hypot(p.x - (pa.x + vx * t), p.y - (pa.y + vy * t));
      if (d < 0.25) cuts.push({ t, ptId: p.id });
    }
  }
  for (const other of graph.lines) {
    if (other.id === line.id) continue;
    const oc = ptMap.get(other.p1), od = ptMap.get(other.p2);
    if (!oc || !od) continue;
    const hit = segmentIntersectionParams(pa.x, pa.y, pb.x, pb.y, oc.x, oc.y, od.x, od.y);
    if (hit && hit.t > 0.01 && hit.t < 0.99) {
      cuts.push({ t: hit.t, x: hit.x, y: hit.y });
    }
  }
  cuts.sort((a, b) => a.t - b.t);
  // Deduplicar cortes cercanos
  const uniq = [cuts[0]];
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i].t - uniq[uniq.length - 1].t > 0.01) uniq.push(cuts[i]);
  }
  if (uniq.length <= 2) {
    // Sin intersecciones internas -> borra la línea completa
    deleteLine(graph, lineId);
    return true;
  }
  // Identificar qué sub-tramo fue tocado y eliminar solo ese tramo
  let killIdx = 0;
  for (let i = 0; i < uniq.length - 1; i++) {
    if (clickT >= uniq[i].t && clickT <= uniq[i + 1].t) {
      killIdx = i;
      break;
    }
  }
  const isConst = !!line.construction;
  deleteLine(graph, lineId);
  for (let i = 0; i < uniq.length - 1; i++) {
    if (i === killIdx) continue;
    const sA = uniq[i], sB = uniq[i + 1];
    const idA = sA.ptId || addPoint(graph, sA.x, sA.y).id;
    const idB = sB.ptId || addPoint(graph, sB.x, sB.y).id;
    addLine(graph, idA, idB, isConst);
  }
  return true;
}

export function filletVertex(graph, vertexId, radiusMm = 5) {
  const pv = getPt(graph, vertexId);
  if (!pv) return false;
  // Buscar las 2 líneas conectadas a este vértice (o a un punto coincidente)
  const clusterIds = new Set([vertexId]);
  for (const k of graph.constraints) {
    if (k.type === "coincident") {
      if (k.a === vertexId) clusterIds.add(k.b);
      if (k.b === vertexId) clusterIds.add(k.a);
    }
  }
  const inc = graph.lines.filter((l) => clusterIds.has(l.p1) || clusterIds.has(l.p2));
  if (inc.length !== 2) return false;

  const l1 = inc[0], l2 = inc[1];
  const o1Id = clusterIds.has(l1.p1) ? l1.p2 : l1.p1;
  const o2Id = clusterIds.has(l2.p1) ? l2.p2 : l2.p1;
  const o1 = getPt(graph, o1Id), o2 = getPt(graph, o2Id);
  if (!o1 || !o2) return false;

  const v1x = o1.x - pv.x, v1y = o1.y - pv.y;
  const v2x = o2.x - pv.x, v2y = o2.y - pv.y;
  const len1 = Math.hypot(v1x, v1y), len2 = Math.hypot(v2x, v2y);
  if (len1 < 1 || len2 < 1) return false;
  const u1x = v1x / len1, u1y = v1y / len1;
  const u2x = v2x / len2, u2y = v2y / len2;
  const dot = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1y * u2y));
  const ang = Math.acos(dot);
  const halfAng = ang * 0.5;
  if (halfAng < 0.05 || halfAng > Math.PI * 0.48) return false;

  const maxTrim = Math.min(len1, len2) * 0.45;
  const r = Math.min(Math.max(0.8, Number(radiusMm) || 5), maxTrim * Math.tan(halfAng));
  const trimD = r / Math.tan(halfAng);

  const t1 = addPoint(graph, pv.x + u1x * trimD, pv.y + u1y * trimD);
  const t2 = addPoint(graph, pv.x + u2x * trimD, pv.y + u2y * trimD);

  // Centro del arco de empalme
  const bx = u1x + u2x, by = u1y + u2y;
  const blen = Math.hypot(bx, by);
  if (blen < 1e-6) return false;
  const distC = r / Math.sin(halfAng);
  const pc = addPoint(graph, pv.x + (bx / blen) * distC, pv.y + (by / blen) * distC);

  if (clusterIds.has(l1.p1)) l1.p1 = t1.id; else l1.p2 = t1.id;
  if (clusterIds.has(l2.p1)) l2.p1 = t2.id; else l2.p2 = t2.id;

  // Determinar sentido CCW del arco corto de t1 -> t2 alrededor de pc
  const cross = (t1.x - pc.x) * (t2.y - pc.y) - (t1.y - pc.y) * (t2.x - pc.x);
  addArc(graph, pc.id, t1.id, t2.id, cross > 0, !!l1.construction);
  pruneOrphanPoints(graph);
  return true;
}

export function deleteLine(graph, lineId) {
  graph.lines = graph.lines.filter((l) => l.id !== lineId);
  graph.constraints = graph.constraints.filter(
    (k) => k.line !== lineId && k.l1 !== lineId && k.l2 !== lineId && !(k.type === "equal" && k.kind === "line" && (k.a === lineId || k.b === lineId))
  );
  pruneOrphanPoints(graph);
}

export function deleteCircle(graph, circleId) {
  graph.circles = graph.circles.filter((c) => c.id !== circleId);
  graph.constraints = graph.constraints.filter(
    (k) => k.circle !== circleId && k.c1 !== circleId && k.c2 !== circleId && !(k.type === "equal" && k.kind === "circle" && (k.a === circleId || k.b === circleId))
  );
  pruneOrphanPoints(graph);
}

export function deleteArc(graph, arcId) {
  graph.arcs = graph.arcs.filter((a) => a.id !== arcId);
  pruneOrphanPoints(graph);
}

export function deleteSlot(graph, slotId) {
  graph.slots = graph.slots.filter((s) => s.id !== slotId);
  pruneOrphanPoints(graph);
}

export function pruneOrphanPoints(graph) {
  ensureGraphArrays(graph);
  const used = new Set();
  for (const l of graph.lines) { used.add(l.p1); used.add(l.p2); }
  for (const c of graph.circles) { used.add(c.center); }
  for (const a of graph.arcs) { used.add(a.center); used.add(a.p1); used.add(a.p2); }
  for (const s of graph.slots) { used.add(s.p1); used.add(s.p2); }
  for (const sp of graph.splines) { for (const pid of sp.pts || []) used.add(pid); }
  graph.points = graph.points.filter((p) => used.has(p.id));
  graph.constraints = graph.constraints.filter((k) => {
    if (k.a && (k.type === "coincident") && (!used.has(k.a) || !used.has(k.b))) return false;
    if (k.p && !used.has(k.p)) return false;
    if (k.p1 && !used.has(k.p1)) return false;
    if (k.p2 && !used.has(k.p2)) return false;
    return true;
  });
}

// =========================================================================
// EXTRACTOR DE PERFILES CERRADOS (DETECCIÓN DE CARAS PLANAS EN VIVO)
// =========================================================================
export function sampleArcPoints(graph, arc, segs = 10) {
  const pc = getPt(graph, arc.center), p1 = getPt(graph, arc.p1), p2 = getPt(graph, arc.p2);
  if (!pc || !p1 || !p2) return [];
  const r = Math.max(0.2, 0.5 * (Math.hypot(p1.x - pc.x, p1.y - pc.y) + Math.hypot(p2.x - pc.x, p2.y - pc.y)));
  let a1 = Math.atan2(p1.y - pc.y, p1.x - pc.x);
  let a2 = Math.atan2(p2.y - pc.y, p2.x - pc.x);
  let sweep = arc.ccw !== false ? a2 - a1 : a1 - a2;
  while (sweep <= 1e-4) sweep += Math.PI * 2;
  while (sweep > Math.PI * 2 + 1e-4) sweep -= Math.PI * 2;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = arc.ccw !== false ? a1 + sweep * t : a1 - sweep * t;
    pts.push([pc.x + r * Math.cos(ang), pc.y + r * Math.sin(ang)]);
  }
  pts[0] = [p1.x, p1.y];
  pts[pts.length - 1] = [p2.x, p2.y];
  return pts;
}

function polySignedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function simplifyCollinear(pts) {
  if (pts.length <= 3) return pts;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const ax = cur[0] - prev[0], ay = cur[1] - prev[1];
    const bx = next[0] - cur[0], by = next[1] - cur[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-4 || lb < 1e-4) continue;
    const cross = Math.abs(ax * by - ay * bx) / (la * lb);
    const dot = (ax * bx + ay * by) / (la * lb);
    if (cross < 1e-3 && dot > 0) continue;
    out.push(cur);
  }
  return out.length >= 3 ? out : pts;
}

/**
 * Extrae TODOS los perfiles cerrados formados por líneas/arcos conectados (incluyendo uniones T y cruces)
 * más círculos y ranuras, clasificando automáticamente perfil exterior ("add") vs hueco interior ("hole").
 */
export function extractClosedProfiles(graph) {
  const ptMap = new Map((graph.points || []).map((p) => [p.id, p]));
  const rawSegs = [];

  for (const l of graph.lines || []) {
    if (l.construction) continue;
    const a = ptMap.get(l.p1), b = ptMap.get(l.p2);
    if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < 0.1) continue;
    rawSegs.push([a.x, a.y, b.x, b.y]);
  }
  for (const arc of graph.arcs || []) {
    if (arc.construction) continue;
    const pts = sampleArcPoints(graph, arc, 10);
    for (let i = 0; i < pts.length - 1; i++) {
      rawSegs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    }
  }
  for (const sp of graph.splines || []) {
    if (sp.construction) continue;
    const pts = sampleSplinePoints(graph, sp, 8);
    for (let i = 0; i < pts.length - 1; i++) {
      rawSegs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    }
  }

  // 1) Dividir segmentos en uniones T (punto tocando una línea) y cruces línea-línea
  const endpoints = [];
  for (const s of rawSegs) {
    endpoints.push([s[0], s[1]], [s[2], s[3]]);
  }
  const subSegs = [];
  for (let i = 0; i < rawSegs.length; i++) {
    const [ax, ay, bx, by] = rawSegs[i];
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-6) continue;
    const ts = [0, 1];
    // Puntos sobre este segmento
    for (const ep of endpoints) {
      const t = ((ep[0] - ax) * vx + (ep[1] - ay) * vy) / l2;
      if (t > 0.004 && t < 0.996) {
        const d = Math.hypot(ep[0] - (ax + vx * t), ep[1] - (ay + vy * t));
        if (d < 0.22) ts.push(t);
      }
    }
    // Cruces con otros segmentos
    for (let j = 0; j < rawSegs.length; j++) {
      if (i === j) continue;
      const [cx, cy, dx, dy] = rawSegs[j];
      const hit = segmentIntersectionParams(ax, ay, bx, by, cx, cy, dx, dy);
      if (hit && hit.t > 0.004 && hit.t < 0.996) ts.push(hit.t);
    }
    ts.sort((a, b) => a - b);
    const cleanT = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - cleanT[cleanT.length - 1] > 0.003) cleanT.push(ts[k]);
    }
    for (let k = 0; k < cleanT.length - 1; k++) {
      const t0 = cleanT[k], t1 = cleanT[k + 1];
      subSegs.push([ax + vx * t0, ay + vy * t0, ax + vx * t1, ay + vy * t1]);
    }
  }

  // 2) Agrupar vértices coincidentes (tolerancia 0.20 mm)
  const nodes = [];
  const findOrAddNode = (x, y) => {
    for (let i = 0; i < nodes.length; i++) {
      if (Math.hypot(nodes[i][0] - x, nodes[i][1] - y) < 0.20) return i;
    }
    nodes.push([x, y]);
    return nodes.length - 1;
  };

  const edgeSet = new Set();
  const adj = new Map();
  const addUndirEdge = (u, v) => {
    if (u === v) return;
    const key = u < v ? `${u}_${v}` : `${v}_${u}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u).push(v);
    adj.get(v).push(u);
  };

  for (const s of subSegs) {
    addUndirEdge(findOrAddNode(s[0], s[1]), findOrAddNode(s[2], s[3]));
  }

  // 3) Podar ramas abiertas (grado < 2) para que líneas sueltas no impidan cerrar caras
  let changed = true;
  while (changed) {
    changed = false;
    for (const [u, nbrs] of adj.entries()) {
      if (nbrs.length === 1) {
        const v = nbrs[0];
        adj.set(u, []);
        adj.set(v, (adj.get(v) || []).filter((x) => x !== u));
        changed = true;
      }
    }
  }

  // 4) Ordenar adyacencia por ángulo y extraer caras mínimas (half-edge walk)
  for (const [u, nbrs] of adj.entries()) {
    nbrs.sort(
      (a, b) =>
        Math.atan2(nodes[a][1] - nodes[u][1], nodes[a][0] - nodes[u][0]) -
        Math.atan2(nodes[b][1] - nodes[u][1], nodes[b][0] - nodes[u][0])
    );
  }

  const visited = new Set();
  const polyFaces = [];
  for (const [u, nbrs] of adj.entries()) {
    for (const v of nbrs) {
      const startKey = `${u}->${v}`;
      if (visited.has(startKey)) continue;
      const cycle = [];
      let curU = u, curV = v;
      let guard = 0;
      let valid = true;
      while (guard++ < 400) {
        const k = `${curU}->${curV}`;
        if (visited.has(k)) { valid = false; break; }
        visited.add(k);
        cycle.push(nodes[curU]);
        const vNbrs = adj.get(curV) || [];
        if (vNbrs.length < 2) { valid = false; break; }
        const idx = vNbrs.indexOf(curU);
        if (idx < 0) { valid = false; break; }
        const nextV = vNbrs[(idx - 1 + vNbrs.length) % vNbrs.length];
        curU = curV;
        curV = nextV;
        if (curU === u && curV === v) break;
      }
      if (valid && cycle.length >= 3) {
        const area = polySignedArea(cycle);
        if (area > 0.5) {
          polyFaces.push({
            kind: "polyline",
            points: simplifyCollinear(cycle).map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
            area,
            rolePref: "auto",
          });
        }
      }
    }
  }

  // 5) Añadir círculos y ranuras (no construcción) para analizar anidamiento sólido vs hueco
  const items = [...polyFaces];
  for (const cir of graph.circles || []) {
    if (cir.construction) continue;
    const c = ptMap.get(cir.center);
    if (!c) continue;
    const pts = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      pts.push([c.x + cir.r * Math.cos(a), c.y + cir.r * Math.sin(a)]);
    }
    items.push({
      kind: "circle",
      id: cir.id,
      cx: Math.round(c.x * 100) / 100,
      cy: Math.round(c.y * 100) / 100,
      diam: Math.round(cir.r * 200) / 100,
      points: pts,
      area: Math.PI * cir.r * cir.r,
      rolePref: cir.role || "auto",
    });
  }
  for (const sl of graph.slots || []) {
    if (sl.construction) continue;
    const a = ptMap.get(sl.p1), b = ptMap.get(sl.p2);
    if (!a || !b) continue;
    const cx = 0.5 * (a.x + b.x), cy = 0.5 * (a.y + b.y);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const rad = Math.max(0.5, Number(sl.r) || 3);
    const pts = [];
    const ar = (ang * Math.PI) / 180;
    const ca = Math.cos(ar), sa = Math.sin(ar);
    const hl = len * 0.5;
    for (let i = 0; i <= 8; i++) {
      const th = -Math.PI / 2 + (Math.PI * i) / 8;
      const lu = hl + rad * Math.cos(th), lv = rad * Math.sin(th);
      pts.push([cx + lu * ca - lv * sa, cy + lu * sa + lv * ca]);
    }
    for (let i = 0; i <= 8; i++) {
      const th = Math.PI / 2 + (Math.PI * i) / 8;
      const lu = -hl + rad * Math.cos(th), lv = rad * Math.sin(th);
      pts.push([cx + lu * ca - lv * sa, cy + lu * sa + lv * ca]);
    }
    items.push({
      kind: "slot",
      id: sl.id,
      cx: Math.round(cx * 100) / 100,
      cy: Math.round(cy * 100) / 100,
      len: Math.round(len * 100) / 100,
      w: Math.round(rad * 200) / 100,
      angle: Math.round(ang * 10) / 10,
      points: pts,
      area: len * rad * 2 + Math.PI * rad * rad,
      rolePref: sl.role || "auto",
    });
  }

  // 6) Clasificación de profundidad (exterior = add, dentro de otro perfil = hole)
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.rolePref === "add" || it.rolePref === "hole") {
      it.role = it.rolePref;
      continue;
    }
    const samplePt = it.kind === "polyline"
      ? [
          it.points.reduce((s, p) => s + p[0], 0) / it.points.length,
          it.points.reduce((s, p) => s + p[1], 0) / it.points.length,
        ]
      : [it.cx, it.cy];
    let depth = 0;
    for (let j = 0; j < items.length; j++) {
      if (i === j || items[j].area <= it.area + 0.5) continue;
      if (pointInPoly(samplePt[0], samplePt[1], items[j].points)) depth += 1;
    }
    it.role = depth % 2 === 1 ? "hole" : "add";
  }

  return items;
}

/**
 * Compila el grafo paramétrico 2D a la lista de `entities` que consume core/cad_engine.py
 */
export function compileGraphToEntities(graph) {
  const profiles = extractClosedProfiles(graph);
  return profiles.map((p) => {
    if (p.kind === "circle") {
      return { id: p.id || gid("e"), kind: "circle", role: p.role, cx: p.cx, cy: p.cy, diam: p.diam, angle: 0 };
    }
    if (p.kind === "slot") {
      return { id: p.id || gid("e"), kind: "slot", role: p.role, cx: p.cx, cy: p.cy, len: p.len, w: p.w, angle: p.angle };
    }
    return { id: gid("e"), kind: "polyline", role: p.role, points: p.points };
  });
}

/**
 * Convierte plantillas existentes (`entities`) en un `sketch_graph` completo con líneas, arcos,
 * círculos, ranuras y restricciones automáticas (H/V/Longitud/Diámetro) listas para editar como Fusion 360.
 */
export function entitiesToSketchGraph(entities) {
  const g = createEmptySketchGraph();
  for (const e of entities || []) {
    const kind = String(e.kind || "rect").toLowerCase();
    const role = String(e.role || "add").toLowerCase();
    const cx = Number(e.cx) || 0;
    const cy = Number(e.cy) || 0;
    const ang = ((Number(e.angle) || 0) * Math.PI) / 180;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rot = (lu, lv) => [cx + lu * ca - lv * sa, cy + lu * sa + lv * ca];

    if (kind === "rect") {
      const hw = (Number(e.w) || 30) * 0.5;
      const hh = (Number(e.h) || 20) * 0.5;
      const r = Math.max(0, Math.min(Number(e.fillet) || 0, hw - 0.5, hh - 0.5));
      if (r < 0.3) {
        const res = addConstrainedRect(g, cx - hw, cy - hh, cx + hw, cy + hh, false);
        addConstraint(g, { type: "length", line: res.lines[0].id, value: Number(e.w) || 30 });
        addConstraint(g, { type: "length", line: res.lines[1].id, value: Number(e.h) || 20 });
      } else {
        // Rectángulo redondeado con 4 líneas H/V reales + 4 arcos de esquina!
        const pB1 = addPoint(g, ...rot(-hw + r, -hh));
        const pB2 = addPoint(g, ...rot(hw - r, -hh));
        const pR1 = addPoint(g, ...rot(hw, -hh + r));
        const pR2 = addPoint(g, ...rot(hw, hh - r));
        const pT1 = addPoint(g, ...rot(hw - r, hh));
        const pT2 = addPoint(g, ...rot(-hw + r, hh));
        const pL1 = addPoint(g, ...rot(-hw, hh - r));
        const pL2 = addPoint(g, ...rot(-hw, -hh + r));

        const lB = addLine(g, pB1.id, pB2.id);
        const lR = addLine(g, pR1.id, pR2.id);
        const lT = addLine(g, pT1.id, pT2.id);
        const lL = addLine(g, pL1.id, pL2.id);

        const cBR = addPoint(g, ...rot(hw - r, -hh + r));
        const cTR = addPoint(g, ...rot(hw - r, hh - r));
        const cTL = addPoint(g, ...rot(-hw + r, hh - r));
        const cBL = addPoint(g, ...rot(-hw + r, -hh + r));

        addArc(g, cBR.id, pB2.id, pR1.id, true);
        addArc(g, cTR.id, pR2.id, pT1.id, true);
        addArc(g, cTL.id, pT2.id, pL1.id, true);
        addArc(g, cBL.id, pL2.id, pB1.id, true);

        if (Math.abs(ang) < 1e-3) {
          addConstraint(g, { type: "horizontal", line: lB.id });
          addConstraint(g, { type: "vertical", line: lR.id });
          addConstraint(g, { type: "horizontal", line: lT.id });
          addConstraint(g, { type: "vertical", line: lL.id });
        }
      }
    } else if (kind === "circle") {
      const pc = addPoint(g, cx, cy);
      const cir = addCircle(g, pc.id, (Number(e.diam) || 16) * 0.5, false, role);
      addConstraint(g, { type: "diameter", circle: cir.id, value: Number(e.diam) || 16 });
    } else if (kind === "slot") {
      const hl = (Number(e.len) || 16) * 0.5;
      const p1 = addPoint(g, ...rot(-hl, 0));
      const p2 = addPoint(g, ...rot(hl, 0));
      addSlot(g, p1.id, p2.id, (Number(e.w) || 6) * 0.5, false, role);
    } else if (kind === "polygon") {
      addRegularPolygon(g, cx, cy, (Number(e.diam) || 20) * 0.5, Number(e.sides) || 6, Number(e.angle) || 0);
    } else if (kind === "polyline") {
      const pts = (e.points || []).filter((p) => p.length >= 2);
      if (pts.length >= 3) {
        const gp = pts.map((p) => addPoint(g, Number(p[0]) || 0, Number(p[1]) || 0));
        for (let i = 0; i < gp.length; i++) {
          const a = gp[i], b = gp[(i + 1) % gp.length];
          const l = addLine(g, a.id, b.id);
          if (Math.abs(a.y - b.y) < 0.05) addConstraint(g, { type: "horizontal", line: l.id });
          else if (Math.abs(a.x - b.x) < 0.05) addConstraint(g, { type: "vertical", line: l.id });
        }
      }
    }
  }
  return g;
}

/**
 * Desfase (Offset O) estilo Fusion 360 sobre círculo, ranura o perfil cerrado de líneas.
 */
export function offsetGeometry(graph, sel, deltaMm = 3) {
  const d = Number(deltaMm) || 0;
  if (Math.abs(d) < 0.1 || !sel) return false;
  if (sel.kind === "circle") {
    const cir = getCircle(graph, sel.id);
    if (!cir) return false;
    const c = getPt(graph, cir.center);
    if (!c) return false;
    const nr = cir.r + d;
    if (nr < 0.8) return false;
    const nc = addPoint(graph, c.x, c.y);
    const nCir = addCircle(graph, nc.id, nr, cir.construction, "auto");
    addConstraint(graph, { type: "concentric", c1: cir.id, c2: nCir.id });
    addConstraint(graph, { type: "diameter", circle: nCir.id, value: Math.round(nr * 20) / 10 });
    return true;
  }
  if (sel.kind === "slot") {
    const s = (graph.slots || []).find((x) => x.id === sel.id);
    if (!s) return false;
    const a = getPt(graph, s.p1), b = getPt(graph, s.p2);
    if (!a || !b) return false;
    const nr = (Number(s.r) || 3) + d;
    if (nr < 0.6) return false;
    const na = addPoint(graph, a.x, a.y), nb = addPoint(graph, b.x, b.y);
    addSlot(graph, na.id, nb.id, nr, s.construction, "auto");
    return true;
  }
  // Para líneas: buscar el perfil cerrado MÁS CERCANO a la línea clicada!
  const profs = extractClosedProfiles(graph).filter((p) => p.kind === "polyline");
  if (!profs.length) return false;
  let chosenProf = profs[0];
  if (sel.kind === "line") {
    const cl = getLine(graph, sel.id);
    const pa = cl ? getPt(graph, cl.p1) : null, pb = cl ? getPt(graph, cl.p2) : null;
    if (pa && pb) {
      const mx = 0.5 * (pa.x + pb.x), my = 0.5 * (pa.y + pb.y);
      let bestD = 1e9;
      for (const pr of profs) {
        const pts = pr.points || [];
        for (let i = 0; i < pts.length; i++) {
          const u = pts[i], v = pts[(i + 1) % pts.length];
          const vx = v[0] - u[0], vy = v[1] - u[1], l2 = vx * vx + vy * vy + 1e-9;
          const t = Math.max(0, Math.min(1, ((mx - u[0]) * vx + (my - u[1]) * vy) / l2));
          const dist = Math.hypot(mx - (u[0] + vx * t), my - (u[1] + vy * t));
          if (dist < bestD) { bestD = dist; chosenProf = pr; }
        }
      }
    }
  }
  const poly = chosenProf.points;
  const n = poly.length;
  if (n < 3) return false;
  const offPts = [];
  for (let i = 0; i < n; i++) {
    const pPrev = poly[(i - 1 + n) % n];
    const pCur = poly[i];
    const pNext = poly[(i + 1) % n];
    const e1x = pCur[0] - pPrev[0], e1y = pCur[1] - pPrev[1];
    const e2x = pNext[0] - pCur[0], e2y = pNext[1] - pCur[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    // Normal exterior para polígono CCW: (ey, -ex) / len
    const n1x = e1y / l1, n1y = -e1x / l1;
    const n2x = e2y / l2, n2y = -e2x / l2;
    let bx = n1x + n2x, by = n1y + n2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-4) {
      offPts.push([pCur[0] + n1x * d, pCur[1] + n1y * d]);
    } else {
      bx /= bl; by /= bl;
      const denom = Math.max(0.35, bx * n1x + by * n1y);
      const scale = Math.min(Math.abs(d) * 2.5, Math.abs(d) / denom) * Math.sign(d);
      offPts.push([pCur[0] + bx * scale, pCur[1] + by * scale]);
    }
  }
  const gp = offPts.map((p) => addPoint(graph, Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100));
  for (let i = 0; i < gp.length; i++) {
    addLine(graph, gp[i].id, gp[(i + 1) % gp.length].id, false);
  }
  return true;
}

/**
 * Simetría (Mirror) estilo Fusion 360: refleja cualquier entidad (línea, círculo, ranura, arco, spline)
 * respecto a una LÍNEA de espejo elegida (`lineId`) o respecto al eje V ("U") / eje U ("V").
 */
export function mirrorGeometry(graph, sel, mirrorRef = "U") {
  ensureGraphArrays(graph);
  if (!sel) return false;
  let reflectPt;
  if (mirrorRef === "U") {
    reflectPt = (x, y) => [-x, y];
  } else if (mirrorRef === "V") {
    reflectPt = (x, y) => [x, -y];
  } else {
    const ml = getLine(graph, mirrorRef);
    if (!ml) return false;
    const a = getPt(graph, ml.p1), b = getPt(graph, ml.p2);
    if (!a || !b) return false;
    const vx = b.x - a.x, vy = b.y - a.y;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-6) return false;
    const ux = vx / Math.sqrt(l2), uy = vy / Math.sqrt(l2);
    reflectPt = (x, y) => {
      const dx = x - a.x, dy = y - a.y;
      const dot = dx * ux + dy * uy;
      const px = a.x + dot * ux, py = a.y + dot * uy;
      return [2 * px - x, 2 * py - y];
    };
  }

  if (sel.kind === "line") {
    const l = getLine(graph, sel.id);
    if (!l || l.id === mirrorRef) return false;
    const a = getPt(graph, l.p1), b = getPt(graph, l.p2);
    if (!a || !b) return false;
    const [ax, ay] = reflectPt(a.x, a.y);
    const [bx, by] = reflectPt(b.x, b.y);
    const na = addPoint(graph, ax, ay);
    const nb = addPoint(graph, bx, by);
    addLine(graph, na.id, nb.id, l.construction);
    return true;
  }
  if (sel.kind === "circle") {
    const cir = getCircle(graph, sel.id);
    if (!cir) return false;
    const c = getPt(graph, cir.center);
    if (!c) return false;
    const [cx, cy] = reflectPt(c.x, c.y);
    const nc = addPoint(graph, cx, cy);
    const nCir = addCircle(graph, nc.id, cir.r, cir.construction, cir.role);
    addConstraint(graph, { type: "equal", kind: "circle", a: cir.id, b: nCir.id });
    return true;
  }
  if (sel.kind === "slot") {
    const s = graph.slots.find((x) => x.id === sel.id);
    if (!s) return false;
    const a = getPt(graph, s.p1), b = getPt(graph, s.p2);
    if (!a || !b) return false;
    const [ax, ay] = reflectPt(a.x, a.y);
    const [bx, by] = reflectPt(b.x, b.y);
    const na = addPoint(graph, ax, ay);
    const nb = addPoint(graph, bx, by);
    addSlot(graph, na.id, nb.id, s.r, s.construction, s.role);
    return true;
  }
  if (sel.kind === "spline") {
    const sp = graph.splines.find((x) => x.id === sel.id);
    if (!sp) return false;
    const newIds = [];
    for (const pid of sp.pts || []) {
      const p = getPt(graph, pid);
      if (!p) continue;
      const [rx, ry] = reflectPt(p.x, p.y);
      newIds.push(addPoint(graph, rx, ry).id);
    }
    if (newIds.length >= 2) {
      addSpline(graph, newIds, sp.closed, sp.construction);
      return true;
    }
  }
  return false;
}

/**
 * Empalme (Fillet) entre 2 líneas que comparten vértice o se cruzan.
 */
export function filletTwoLines(graph, l1Id, l2Id, radiusMm = 5) {
  const l1 = getLine(graph, l1Id), l2 = getLine(graph, l2Id);
  if (!l1 || !l2 || l1.id === l2.id) return false;
  // Buscar vértice compartido directo
  const shared = [l1.p1, l1.p2].find((id) => id === l2.p1 || id === l2.p2);
  if (shared) return filletVertex(graph, shared, radiusMm);
  // Buscar vértices coincidentes
  for (const aId of [l1.p1, l1.p2]) {
    const pa = getPt(graph, aId);
    for (const bId of [l2.p1, l2.p2]) {
      const pb = getPt(graph, bId);
      if (pa && pb && Math.hypot(pa.x - pb.x, pa.y - pb.y) < 0.35) {
        return filletVertex(graph, aId, radiusMm);
      }
    }
  }
  return false;
}

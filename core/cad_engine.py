"""
MiaCAD 3D — Motor CAD Paramétrico CSG en Python + NumPy puro (estilo Fusion 360 / Tinkercad Pro):
 - Primitivas exactas en milímetros: Caja (con redondeo/fillet), Cilindro / Hexágono, Tubo,
   Cono / Troncocono, Esfera, Cuña / Refuerzo, Barreno Métrico (M2..M8 con avellanado / caja
   para cabeza o tuerca hexagonal), Texto 3D y Extrusión de Boceto 2D (polígono en mm).
 - Operaciones Booleanas 3D reales: JOIN (Unir), CUT (Cortar / Hueco), INTERSECT (Intersección),
   con suavizado/fillet opcional y asignación multicolor (carretes #1..#4 de Snapmaker U1).
 - Extracción de malla mediante Marching Tetrahedra (descomposición Kuhn de 6 tetraedros por cubo):
   matemáticamente 100% cerrada (2-manifold exacto, 0 bordes rotos) sin dependencias C++ externas.
 - Guardado y carga de proyectos paramétricos editables en workspace/cad_projects/.
"""

from __future__ import annotations

import base64
import json
import math
import pathlib
import re
import time
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from core.advanced_makers import _render_3d_preview_thumb, _save_adv
from core.creative_makers import _draw_fitted_text
from core.mesh_loader import LoadedModel, _normalize_hex_color

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
CAD_PROJECTS_DIR = ROOT_DIR / "workspace" / "cad_projects"

# Especificaciones métricas estándar (en mm, con holgura imprimible para PLA)
METRIC_SPECS: dict[str, dict[str, float]] = {
    "M2":   {"bore": 2.35, "head_d": 4.2,  "head_h": 2.2, "nut_af": 4.35,  "nut_h": 1.8},
    "M2.5": {"bore": 2.85, "head_d": 5.0,  "head_h": 2.6, "nut_af": 5.35,  "nut_h": 2.2},
    "M3":   {"bore": 3.35, "head_d": 6.0,  "head_h": 3.2, "nut_af": 5.85,  "nut_h": 2.6},
    "M4":   {"bore": 4.40, "head_d": 7.6,  "head_h": 4.2, "nut_af": 7.35,  "nut_h": 3.4},
    "M5":   {"bore": 5.45, "head_d": 9.2,  "head_h": 5.2, "nut_af": 8.35,  "nut_h": 4.2},
    "M6":   {"bore": 6.50, "head_d": 10.8, "head_h": 6.2, "nut_af": 10.40, "nut_h": 5.2},
    "M8":   {"bore": 8.55, "head_d": 13.8, "head_h": 8.2, "nut_af": 13.45, "nut_h": 6.8},
}


# =============================================================================
# Tabla Verificada de Marching Tetrahedra (6 Tetraedros Kuhn Positivos por Cubo)
# =============================================================================

# Los 6 tetraedros de Kuhn con det([v1-v0, v2-v0, v3-v0]) == +1 (orientación positiva exacta)
_KUHN_TETS = np.array(
    [
        [0, 1, 3, 7],
        [0, 5, 1, 7],
        [0, 2, 6, 7],
        [0, 3, 2, 7],
        [0, 4, 5, 7],
        [0, 6, 4, 7],
    ],
    dtype=np.int32,
)

# Desplazamientos (ix, iy, iz) de las 8 esquinas del cubo
_CUBE_CORNERS = np.array(
    [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
        [0, 0, 1],
        [1, 0, 1],
        [0, 1, 1],
        [1, 1, 1],
    ],
    dtype=np.int32,
)


def _build_tet_lookup_table() -> list[list[tuple[tuple[int, int], tuple[int, int], tuple[int, int]]]]:
    """
    Construye y verifica geométricamente la tabla de 16 casos de Marching Tetrahedra.
    Cada arista se almacena SIEMPRE como (vertice_dentro, vertice_fuera) para que el punto
    interpolado sea idéntico bit a bit entre tetraedros vecinos (garantiza 0 bordes rotos).
    """
    ref_pts = np.array(
        [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64
    )
    table: list[list[tuple[tuple[int, int], tuple[int, int], tuple[int, int]]]] = []

    def orient_tri(
        e0: tuple[int, int],
        e1: tuple[int, int],
        e2: tuple[int, int],
        out_dir: np.ndarray,
    ) -> tuple[tuple[int, int], tuple[int, int], tuple[int, int]]:
        p0 = 0.5 * (ref_pts[e0[0]] + ref_pts[e0[1]])
        p1 = 0.5 * (ref_pts[e1[0]] + ref_pts[e1[1]])
        p2 = 0.5 * (ref_pts[e2[0]] + ref_pts[e2[1]])
        nrm = np.cross(p1 - p0, p2 - p0)
        if float(np.dot(nrm, out_dir)) < 0.0:
            return (e0, e2, e1)
        return (e0, e1, e2)

    for mask in range(16):
        ins = [i for i in range(4) if (mask >> i) & 1]
        outs = [i for i in range(4) if not ((mask >> i) & 1)]
        if len(ins) == 0 or len(ins) == 4:
            table.append([])
            continue
        c_in = ref_pts[ins].mean(axis=0)
        c_out = ref_pts[outs].mean(axis=0)
        out_dir = c_out - c_in

        if len(ins) == 1:
            a = ins[0]
            b, c, d = outs
            table.append([orient_tri((a, b), (a, c), (a, d), out_dir)])
        elif len(ins) == 3:
            d = outs[0]
            a, b, c = ins
            table.append([orient_tri((a, d), (b, d), (c, d), out_dir)])
        else:
            # 2 dentro (a, b), 2 fuera (c, d) -> cuadrilátero de 4 aristas (a,c)-(a,d)-(b,d)-(b,c)
            a, b = ins
            c, d = outs
            e_ac, e_ad, e_bd, e_bc = (a, c), (a, d), (b, d), (b, c)
            t1 = orient_tri(e_ac, e_ad, e_bd, out_dir)
            t2 = orient_tri(e_ac, e_bd, e_bc, out_dir)
            table.append([t1, t2])
    return table


_TET_TABLE = _build_tet_lookup_table()


# =============================================================================
# Funciones de Distancia Con Signo (SDF Analíticas Vectorizadas en NumPy)
# =============================================================================


def _euler_inv_matrix(rx_deg: float, ry_deg: float, rz_deg: float) -> np.ndarray:
    """Matriz de rotación inversa R^T (de mundo -> espacio local de la pieza)."""
    ax, ay, az = math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)
    cx, sx = math.cos(ax), math.sin(ax)
    cy, sy = math.cos(ay), math.sin(ay)
    cz, sz = math.cos(az), math.sin(az)
    rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], dtype=np.float32)
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], dtype=np.float32)
    rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]], dtype=np.float32)
    # R = Rz @ Ry @ Rx -> inversa es R.T
    return (rz @ ry @ rx).T.astype(np.float32)


def _combine_extrude_sdf(
    d_2d: np.ndarray, d_z: np.ndarray, edge_fillet: float = 0.0, chamfer: float = 0.0
) -> np.ndarray:
    """Combina perfil 2D (d_2d) y semialtura (d_z) con Empalme Redondeado 3D (edge_fillet) y/o Chaflán 45° (chamfer)."""
    ef = max(0.0, float(edge_fillet or 0.0))
    ch = max(0.0, float(chamfer or 0.0))
    if ef > 0.05:
        qx = d_2d + np.float32(ef)
        qz = d_z + np.float32(ef)
        d_ext = (
            np.hypot(np.maximum(qx, 0.0), np.maximum(qz, 0.0))
            + np.minimum(np.maximum(qx, qz), 0.0)
            - np.float32(ef)
        )
    else:
        d_ext = np.hypot(np.maximum(d_2d, 0.0), np.maximum(d_z, 0.0)) + np.minimum(np.maximum(d_2d, d_z), 0.0)
    if ch > 0.05:
        d_cham = (d_2d + d_z + np.float32(ch)) * np.float32(0.70710678)
        d_ext = np.maximum(d_ext, d_cham)
    return d_ext


def _sdf_box_xy_fillet(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    w: float,
    d: float,
    h: float,
    fillet: float = 0.0,
    edge_fillet: float = 0.0,
    chamfer: float = 0.0,
) -> np.ndarray:
    """Caja exacta W×D×H centrada en (0,0,0) con redondeo vertical XY + empalme/chaflán 3D en bordes."""
    hx = max(0.2, w * 0.5)
    hy = max(0.2, d * 0.5)
    hz = max(0.2, h * 0.5)
    r = max(0.0, min(fillet, hx - 0.1, hy - 0.1))

    qx = np.abs(lx) - (hx - r)
    qy = np.abs(ly) - (hy - r)
    d_xy = np.hypot(np.maximum(qx, 0.0), np.maximum(qy, 0.0)) + np.minimum(np.maximum(qx, qy), 0.0) - r
    d_z = np.abs(lz) - hz
    ef = min(float(edge_fillet or 0.0), hz * 0.45, hx * 0.45, hy * 0.45)
    ch = min(float(chamfer or 0.0), hz * 0.45, hx * 0.45, hy * 0.45)
    return _combine_extrude_sdf(d_xy, d_z, ef, ch)


def _sdf_cylinder(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    radius: float,
    h: float,
    edge_fillet: float = 0.0,
    chamfer: float = 0.0,
) -> np.ndarray:
    rad = max(0.2, radius)
    hz = max(0.2, h * 0.5)
    d_r = np.hypot(lx, ly) - rad
    d_z = np.abs(lz) - hz
    ef = min(float(edge_fillet or 0.0), hz * 0.45, rad * 0.45)
    ch = min(float(chamfer or 0.0), hz * 0.45, rad * 0.45)
    return _combine_extrude_sdf(d_r, d_z, ef, ch)


def _sdf_regular_polygon_2d(
    lu: np.ndarray,
    lv: np.ndarray,
    apothem: float,
    sides: int = 6,
) -> np.ndarray:
    """SDF euclidiano 100% exacto de un polígono regular de N lados (sin distorsión en esquinas ni chaflanes)."""
    n = max(3, min(12, int(sides)))
    ap = max(0.2, float(apothem))
    rad = ap / max(0.2, math.cos(math.pi / n))
    pts = [
        (rad * math.cos((k + 0.5) * (2.0 * math.pi / n)), rad * math.sin((k + 0.5) * (2.0 * math.pi / n)))
        for k in range(n)
    ]
    min_d2 = np.full_like(lu, 1e18, dtype=np.float32)
    inside = np.ones(lu.shape, dtype=bool)
    for k in range(n):
        ax, ay = pts[k]
        bx, by = pts[(k + 1) % n]
        ex, ey = bx - ax, by - ay
        wx, wy = lu - ax, lv - ay
        l2 = ex * ex + ey * ey + 1e-12
        t = np.clip((wx * ex + wy * ey) / l2, 0.0, 1.0)
        dx = wx - ex * t
        dy = wy - ey * t
        min_d2 = np.minimum(min_d2, dx * dx + dy * dy)
        # Polígono CCW convexo: dentro si está a la izquierda de todas las aristas
        inside &= (ex * wy - ey * wx) >= 0.0
    return np.where(inside, np.float32(-1.0), np.float32(1.0)) * np.sqrt(np.maximum(min_d2, np.float32(0.0)))


def _sdf_regular_prism(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    across_flats: float,
    h: float,
    sides: int = 6,
    edge_fillet: float = 0.0,
    chamfer: float = 0.0,
) -> np.ndarray:
    """Prisma poligonal regular exacto (ej. hexágono para tuercas con ancho entre caras `across_flats`)."""
    n = max(3, min(12, int(sides)))
    apothem = max(0.2, across_flats * 0.5)
    hz = max(0.2, h * 0.5)
    d_xy = _sdf_regular_polygon_2d(lx, ly, apothem, n)
    d_z = np.abs(lz) - hz
    ef = min(float(edge_fillet or 0.0), hz * 0.45, apothem * 0.45)
    ch = min(float(chamfer or 0.0), hz * 0.45, apothem * 0.45)
    return _combine_extrude_sdf(d_xy, d_z, ef, ch)


def _sdf_tube(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    outer_d: float,
    inner_d: float,
    h: float,
    edge_fillet: float = 0.0,
    chamfer: float = 0.0,
) -> np.ndarray:
    ro = max(0.5, outer_d * 0.5)
    ri = max(0.1, min(ro - 0.3, inner_d * 0.5))
    r_mid = 0.5 * (ro + ri)
    half_wall = 0.5 * (ro - ri)
    hz = max(0.2, h * 0.5)
    d_r = np.abs(np.hypot(lx, ly) - r_mid) - half_wall
    d_z = np.abs(lz) - hz
    ef = min(float(edge_fillet or 0.0), hz * 0.42, half_wall * 0.45)
    ch = min(float(chamfer or 0.0), hz * 0.42, half_wall * 0.45)
    return _combine_extrude_sdf(d_r, d_z, ef, ch)


def _sdf_torus(lx: np.ndarray, ly: np.ndarray, lz: np.ndarray, major_d: float, tube_d: float) -> np.ndarray:
    """Toroide / anillo circular exacto centrado en (0,0,0) sobre el plano XY."""
    r_tube = max(0.4, tube_d * 0.5)
    r_maj = max(r_tube + 0.3, (major_d - tube_d) * 0.5)
    q_x = np.hypot(lx, ly) - r_maj
    return np.hypot(q_x, lz) - r_tube


def _sdf_cone(
    lx: np.ndarray, ly: np.ndarray, lz: np.ndarray, bot_d: float, top_d: float, h: float
) -> np.ndarray:
    """Cono / troncocono exacto (Inigo Quilez capped cone SDF) centrado en Z=0."""
    r1 = max(0.05, bot_d * 0.5)
    r2 = max(0.05, top_d * 0.5)
    hh = max(0.2, h * 0.5)
    q_x = np.hypot(lx, ly)
    q_y = lz

    # Distancia a tapas horizontal superior e inferior
    k1x, k1y = r2, hh
    k2x, k2y = r2 - r1, 2.0 * hh
    ca_x = q_x - np.minimum(q_x, np.where(q_y < 0.0, r1, r2))
    ca_y = np.abs(q_y) - hh

    denom = k2x * k2x + k2y * k2y + 1e-12
    t = np.clip(((k1x - q_x) * k2x + (k1y - q_y) * k2y) / denom, 0.0, 1.0)
    cb_x = q_x - k1x + k2x * t
    cb_y = q_y - k1y + k2y * t

    s = np.where((cb_x < 0.0) & (ca_y < 0.0), -1.0, 1.0)
    d2 = np.minimum(ca_x * ca_x + ca_y * ca_y, cb_x * cb_x + cb_y * cb_y)
    return s * np.sqrt(np.maximum(d2, 0.0))


def _sdf_wedge(
    lx: np.ndarray, ly: np.ndarray, lz: np.ndarray, w: float, d: float, h: float
) -> np.ndarray:
    """Cuña / refuerzo triangular en el plano YZ (altura h en y=-d/2 bajando a 0 en y=+d/2)."""
    hx, hy, hz = max(0.2, w * 0.5), max(0.2, d * 0.5), max(0.2, h * 0.5)
    # Intersección de caja + plano inclinado (lz + hz) / h + (ly + hy) / d <= 1
    inv_len = 1.0 / math.hypot(h, d)
    # Normal del plano inclinado apuntando hacia (+Y, +Z): (0, h, d) / hypot(h, d)
    # El plano pasa por (y=-hy, z=+hz) y (y=+hy, z=-hz) -> pasa por el origen (0,0,0)!
    d_slope = (ly * h + lz * d) * inv_len
    d_box = _sdf_box_xy_fillet(lx, ly, lz, w, d, h, 0.0)
    return np.maximum(d_box, d_slope)


def _sdf_screw_hole(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    metric: str,
    h: float,
    head_type: str = "through",
) -> np.ndarray:
    """Barreno métrico real (M2..M8) con opción de avellanado, caja cilíndrica o alojamiento hexagonal."""
    spec = METRIC_SPECS.get(metric, METRIC_SPECS["M4"])
    hh = max(1.0, h)
    # Cilindro pasante principal
    d_main = _sdf_cylinder(lx, ly, lz, spec["bore"] * 0.5, hh)
    if head_type == "counterbore":
        # Caja cilíndrica en la parte superior
        ch = min(spec["head_h"], hh * 0.65)
        d_head = _sdf_cylinder(lx, ly, lz - (hh * 0.5 - ch * 0.5), spec["head_d"] * 0.5, ch + 0.4)
        return np.minimum(d_main, d_head)
    if head_type == "countersink":
        # Avellanado cónico a 90° en la parte superior
        cs_h = max(1.2, (spec["head_d"] - spec["bore"]) * 0.55)
        d_cs = _sdf_cone(lx, ly, lz - (hh * 0.5 - cs_h * 0.5), spec["bore"], spec["head_d"] + 0.4, cs_h + 0.3)
        return np.minimum(d_main, d_cs)
    if head_type == "hex_nut":
        # Alojamiento hexagonal para tuerca en la parte inferior
        nh = min(spec["nut_h"], hh * 0.65)
        d_nut = _sdf_regular_prism(lx, ly, lz + (hh * 0.5 - nh * 0.5), spec["nut_af"], nh + 0.4, sides=6)
        return np.minimum(d_main, d_nut)
    return d_main


def _sdf_polygon_2d_extrude(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    points: list[list[float]],
    h: float,
) -> np.ndarray:
    """SDF exacto de extrusión de cualquier polígono 2D (boceto a medida en mm)."""
    pts = [(float(p[0]), float(p[1])) for p in points if len(p) >= 2]
    if len(pts) < 3:
        return _sdf_box_xy_fillet(lx, ly, lz, 20.0, 20.0, h, 0.0)

    # Centrar polígono en su centroide de caja para que X/Y sean intuitivos
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    poly = [(p[0] - cx, p[1] - cy) for p in pts]

    n = len(poly)
    min_d2 = np.full_like(lx, 1e18, dtype=np.float32)
    inside = np.zeros(lx.shape, dtype=bool)

    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        wx, wy = lx - ax, ly - ay
        l2 = ex * ex + ey * ey + 1e-12
        t = np.clip((wx * ex + wy * ey) / l2, 0.0, 1.0)
        dx = wx - ex * t
        dy = wy - ey * t
        min_d2 = np.minimum(min_d2, dx * dx + dy * dy)

        # Ray-casting para saber si está dentro
        cond_y = (ay > ly) != (by > ly)
        x_int = ax + (ly - ay) * (bx - ax) / ((by - ay) if abs(by - ay) > 1e-9 else 1e-9)
        inside ^= cond_y & (lx < x_int)

    d_xy = np.where(inside, -1.0, 1.0) * np.sqrt(np.maximum(min_d2, 0.0))
    d_z = np.abs(lz) - max(0.2, h * 0.5)
    return np.hypot(np.maximum(d_xy, 0.0), np.maximum(d_z, 0.0)) + np.minimum(np.maximum(d_xy, d_z), 0.0)


# =============================================================================
# Motor de Bocetos 2D estilo Fusion 360 -> 3D (Extrude, Revolve, Shell, Loft)
# =============================================================================


def _sdf_2d_entity(ent: dict[str, Any], u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Evalúa el SDF 2D exacto de una entidad de boceto Fusion 360 (en mm)."""
    kind = str(ent.get("kind", "rect")).lower()
    cx = float(ent.get("cx", 0.0))
    cy = float(ent.get("cy", 0.0))
    ang = math.radians(float(ent.get("angle", 0.0) or 0.0))

    du = u - cx
    dv = v - cy
    if abs(ang) > 1e-5 and kind != "polyline":
        ca, sa = math.cos(ang), math.sin(ang)
        lu = ca * du + sa * dv
        lv = -sa * du + ca * dv
    else:
        lu, lv = du, dv

    if kind == "rect":
        hw = max(0.2, float(ent.get("w", 30.0)) * 0.5)
        hh = max(0.2, float(ent.get("h", 20.0)) * 0.5)
        r = max(0.0, min(float(ent.get("fillet", 0.0) or 0.0), hw - 0.05, hh - 0.05))
        qx = np.abs(lu) - (hw - r)
        qy = np.abs(lv) - (hh - r)
        return np.hypot(np.maximum(qx, 0.0), np.maximum(qy, 0.0)) + np.minimum(np.maximum(qx, qy), 0.0) - r

    if kind == "circle":
        rad = max(0.2, float(ent.get("diam", 16.0)) * 0.5)
        return np.hypot(lu, lv) - rad

    if kind == "slot":
        # Ranura estadio (centro a centro = len, ancho = w)
        half_l = max(0.0, float(ent.get("len", 20.0)) * 0.5)
        rad = max(0.3, float(ent.get("w", 8.0)) * 0.5)
        px = np.clip(lu, -half_l, half_l)
        return np.hypot(lu - px, lv) - rad

    if kind == "polygon":
        sides = max(3, min(12, int(ent.get("sides", 6) or 6)))
        apothem = max(0.3, float(ent.get("diam", 20.0)) * 0.5)
        return _sdf_regular_polygon_2d(lu, lv, apothem, sides)

    if kind == "polyline":
        pts = [(float(p[0]), float(p[1])) for p in (ent.get("points") or []) if len(p) >= 2]
        if len(pts) < 3:
            return np.full_like(u, 1e6, dtype=np.float32)
        n = len(pts)
        min_d2 = np.full_like(u, 1e18, dtype=np.float32)
        inside = np.zeros(u.shape, dtype=bool)
        for i in range(n):
            ax, ay = pts[i]
            bx, by = pts[(i + 1) % n]
            ex, ey = bx - ax, by - ay
            wx, wy = u - ax, v - ay
            l2 = ex * ex + ey * ey + 1e-12
            t = np.clip((wx * ex + wy * ey) / l2, 0.0, 1.0)
            dx = wx - ex * t
            dy = wy - ey * t
            min_d2 = np.minimum(min_d2, dx * dx + dy * dy)
            cond_y = (ay > v) != (by > v)
            x_int = ax + (v - ay) * (bx - ax) / ((by - ay) if abs(by - ay) > 1e-9 else 1e-9)
            inside ^= cond_y & (u < x_int)
        return np.where(inside, -1.0, 1.0) * np.sqrt(np.maximum(min_d2, 0.0))

    return np.full_like(u, 1e6, dtype=np.float32)


def _sketch_entities_bounds_2d(
    entities: list[dict[str, Any]], offset_mm: float = 0.0
) -> tuple[float, float, float, float]:
    """Devuelve (u_min, u_max, v_min, v_max) del perfil 2D completo del boceto."""
    adds = [e for e in (entities or []) if str(e.get("role", "add")).lower() != "hole"]
    if not adds:
        adds = list(entities or [])
    if not adds:
        return (-20.0, 20.0, -15.0, 15.0)

    umin, umax, vmin, vmax = 1e9, -1e9, 1e9, -1e9
    for e in adds:
        kind = str(e.get("kind", "rect")).lower()
        cx, cy = float(e.get("cx", 0.0)), float(e.get("cy", 0.0))
        if kind == "rect":
            hw = float(e.get("w", 30.0)) * 0.5
            hh = float(e.get("h", 20.0)) * 0.5
            rad = math.hypot(hw, hh) if abs(float(e.get("angle", 0.0) or 0.0)) > 1e-3 else None
            if rad is not None:
                umin, umax = min(umin, cx - rad), max(umax, cx + rad)
                vmin, vmax = min(vmin, cy - rad), max(vmax, cy + rad)
            else:
                umin, umax = min(umin, cx - hw), max(umax, cx + hw)
                vmin, vmax = min(vmin, cy - hh), max(vmax, cy + hh)
        elif kind == "circle":
            r = float(e.get("diam", 16.0)) * 0.5
            umin, umax = min(umin, cx - r), max(umax, cx + r)
            vmin, vmax = min(vmin, cy - r), max(vmax, cy + r)
        elif kind == "slot":
            r = float(e.get("len", 20.0)) * 0.5 + float(e.get("w", 8.0)) * 0.5
            umin, umax = min(umin, cx - r), max(umax, cx + r)
            vmin, vmax = min(vmin, cy - r), max(vmax, cy + r)
        elif kind == "polygon":
            sides = max(3, int(e.get("sides", 6) or 6))
            r = (float(e.get("diam", 20.0)) * 0.5) / max(0.2, math.cos(math.pi / sides))
            umin, umax = min(umin, cx - r), max(umax, cx + r)
            vmin, vmax = min(vmin, cy - r), max(vmax, cy + r)
        elif kind == "polyline":
            pts = [(float(p[0]), float(p[1])) for p in (e.get("points") or []) if len(p) >= 2]
            if pts:
                umin = min(umin, min(p[0] for p in pts))
                umax = max(umax, max(p[0] for p in pts))
                vmin = min(vmin, min(p[1] for p in pts))
                vmax = max(vmax, max(p[1] for p in pts))

    if umin > umax:
        return (-20.0, 20.0, -15.0, 15.0)
    pad = max(0.0, float(offset_mm or 0.0))
    return (umin - pad, umax + pad, vmin - pad, vmax + pad)


def _eval_sketch_2d_sdf(
    entities: list[dict[str, Any]],
    u: np.ndarray,
    v: np.ndarray,
    offset_mm: float = 0.0,
) -> np.ndarray:
    """Combina todas las entidades de un boceto 2D (Unir perfiles + Cortar huecos + Offset)."""
    d = np.full_like(u, 1e6, dtype=np.float32)
    has_add = False
    for ent in entities or []:
        if str(ent.get("role", "add")).lower() != "hole":
            de = _sdf_2d_entity(ent, u, v)
            d = de if not has_add else np.minimum(d, de)
            has_add = True
    if not has_add:
        return d
    if abs(float(offset_mm or 0.0)) > 1e-4:
        d = d - np.float32(offset_mm)
    for ent in entities or []:
        if str(ent.get("role", "add")).lower() == "hole":
            dh = _sdf_2d_entity(ent, u, v)
            d = np.maximum(d, -dh)
    return d


def _eval_sketch_feature_3d_sdf(
    feat: dict[str, Any],
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
) -> np.ndarray:
    """
    Convierte un Boceto 2D Fusion 360 en sólido 3D según operación:
      - 'extrude': Extrusión con ángulo de desmoldeo (taper_deg) y chaflán opcional (chamfer_mm)
      - 'revolve': Revolución 360° (o parcial) alrededor del eje vertical Z (poleas, perillas, vasos!)
      - 'shell':   Vaciado / Carcasa hueca con espesor de pared (wall_mm) y piso (floor_mm)
      - 'loft':    Extrusión con escala superior progresiva (top_scale)
    """
    entities = feat.get("entities") or []
    mode = str(feat.get("mode_3d", "extrude")).lower()
    plane = str(feat.get("plane", "XY")).upper()
    offset_mm = float(feat.get("offset_mm", 0.0) or 0.0)
    umin, umax, vmin, vmax = _sketch_entities_bounds_2d(entities, offset_mm)
    uc = 0.5 * (umin + umax)
    vc = 0.5 * (vmin + vmax)

    # --- REVOLVE (360° o parcial alrededor del eje Z usando u = radio >= 0, v = altura) ---
    if mode == "revolve":
        r = np.hypot(lx, ly)
        u_query = -r if (umax <= 0.2 and umin < -0.5) else r
        # Mapear lz centrado en 0 -> v en [vmin..vmax]
        v_coord = lz + vc
        d_rev = _eval_sketch_2d_sdf(entities, u_query, v_coord, offset_mm)
        rev_deg = max(15.0, min(360.0, float(feat.get("revolve_deg", 360.0) or 360.0)))
        if rev_deg < 359.5:
            rev_rad = math.radians(rev_deg)
            # Sector angular [0 .. rev_rad]:
            # Inicio theta=0: dentro si ly >= 0 -> SDF = -ly
            # Fin theta=rev_rad: normal exterior = (-sin(rev_rad), cos(rev_rad))
            d_ang_start = -ly
            d_ang_end = (-math.sin(rev_rad)) * lx + (math.cos(rev_rad)) * ly
            if rev_deg <= 180.0:
                d_wedge = np.maximum(d_ang_start, d_ang_end)
            else:
                d_wedge = np.minimum(d_ang_start, d_ang_end)
            d_rev = np.maximum(d_rev, d_wedge)
        return d_rev

    # Mapear plano de boceto (XY, XZ o YZ) a coordenadas locales (u, v, w_axis)
    h = max(0.8, float(feat.get("h", 12.0)))
    if plane == "XZ":
        u_c, v_c, w_ax = lx + uc, lz + vc, ly
    elif plane == "YZ":
        u_c, v_c, w_ax = ly + uc, lz + vc, lx
    else:
        u_c, v_c, w_ax = lx + uc, ly + vc, lz

    w_from_bot = w_ax + h * 0.5
    d_w = np.abs(w_ax) - h * 0.5

    # --- LOFT (Escala progresiva de base 1.0 a top_scale) ---
    if mode == "loft":
        top_sc = max(0.2, min(2.2, float(feat.get("top_scale", 0.65) or 0.65)))
        frac = np.clip(w_from_bot / max(h, 0.1), 0.0, 1.0)
        sc = 1.0 + (top_sc - 1.0) * frac
        u_s = uc + (u_c - uc) / sc
        v_s = vc + (v_c - vc) / sc
        d_2d = _eval_sketch_2d_sdf(entities, u_s, v_s, offset_mm) * sc
        return np.hypot(np.maximum(d_2d, 0.0), np.maximum(d_w, 0.0)) + np.minimum(np.maximum(d_2d, d_w), 0.0)

    # --- SHELL (Carcasa hueca con pared wall_mm y piso floor_mm desde cualquier boceto 2D!) ---
    if mode == "shell":
        wall = max(1.0, min(15.0, float(feat.get("wall_mm", 2.6) or 2.6)))
        floor_t = max(0.8, min(h - 1.0, float(feat.get("floor_mm", 2.4) or 2.4)))
        d_2d = _eval_sketch_2d_sdf(entities, u_c, v_c, offset_mm)
        d_outer = np.hypot(np.maximum(d_2d, 0.0), np.maximum(d_w, 0.0)) + np.minimum(np.maximum(d_2d, d_w), 0.0)
        # Cavidad interior desplazada hacia adentro (+wall) desde z = floor_t hasta arriba abierto
        d_in_2d = d_2d + np.float32(wall)
        d_in_bot = np.float32(floor_t) - w_from_bot
        d_cavity = np.maximum(d_in_2d, d_in_bot)
        return np.maximum(d_outer, -d_cavity)

    # --- EXTRUDE (Estándar + Taper Angle + Edge Fillet circular + Chamfer 45°) ---
    taper_deg = max(-35.0, min(35.0, float(feat.get("taper_deg", 0.0) or 0.0)))
    chamfer = max(0.0, min(h * 0.42, float(feat.get("chamfer_mm", 0.0) or 0.0)))
    edge_fillet = max(0.0, min(h * 0.42, float(feat.get("edge_fillet_mm", 0.0) or 0.0)))
    d_2d = _eval_sketch_2d_sdf(entities, u_c, v_c, offset_mm)
    if abs(taper_deg) > 0.1:
        taper_shift = w_from_bot * math.tan(math.radians(taper_deg))
        d_2d = d_2d - np.float32(taper_shift)
    return _combine_extrude_sdf(d_2d, d_w, edge_fillet, chamfer)


def _sdf_text_3d(
    lx: np.ndarray,
    ly: np.ndarray,
    lz: np.ndarray,
    text: str,
    width_mm: float,
    depth_mm: float,
    h: float,
) -> np.ndarray:
    """SDF suave de texto 3D (para grabar o añadir relieve en cualquier cara)."""
    w_mm = max(10.0, min(200.0, float(width_mm)))
    d_mm = max(6.0, min(80.0, float(depth_mm)))
    px_w = 160
    px_h = max(40, int(round(px_w * (d_mm / w_mm))))
    img = Image.new("L", (px_w, px_h), 0)
    _draw_fitted_text(ImageDraw.Draw(img), (text or "CAD")[:16], (6, 4, px_w - 6, px_h - 4), ppm=4.0, fill=255)
    mask = np.asarray(img, dtype=np.uint8) > 127

    # Transformada de distancia 2D aproximada rápida (2 pasadas Chamfer en NumPy)
    px_size = w_mm / px_w
    dist_out = np.where(mask, 0.0, 1e4).astype(np.float32)
    dist_in = np.where(mask, 1e4, 0.0).astype(np.float32)
    for arr in (dist_out, dist_in):
        for r in range(1, px_h):
            arr[r] = np.minimum(arr[r], arr[r - 1] + 1.0)
        for r in range(px_h - 2, -1, -1):
            arr[r] = np.minimum(arr[r], arr[r + 1] + 1.0)
        for c in range(1, px_w):
            arr[:, c] = np.minimum(arr[:, c], arr[:, c - 1] + 1.0)
        for c in range(px_w - 2, -1, -1):
            arr[:, c] = np.minimum(arr[:, c], arr[:, c + 1] + 1.0)
    sdf_2d = (dist_out - dist_in) * px_size  # < 0 dentro del texto

    # Muestreo bilineal en (lx, ly)
    u = ((lx + w_mm * 0.5) / w_mm) * (px_w - 1)
    v = ((d_mm * 0.5 - ly) / d_mm) * (px_h - 1)
    in_bounds = (u >= 0) & (u <= px_w - 1) & (v >= 0) & (v <= px_h - 1)
    u_c = np.clip(u, 0.0, px_w - 1.001)
    v_c = np.clip(v, 0.0, px_h - 1.001)
    x0 = u_c.astype(np.int32)
    y0 = v_c.astype(np.int32)
    fx = u_c - x0
    fy = v_c - y0
    val = (
        sdf_2d[y0, x0] * (1 - fx) * (1 - fy)
        + sdf_2d[y0, x0 + 1] * fx * (1 - fy)
        + sdf_2d[y0 + 1, x0] * (1 - fx) * fy
        + sdf_2d[y0 + 1, x0 + 1] * fx * fy
    )
    # Fuera de la caja de texto -> distancia positiva a la caja
    d_box_xy = np.hypot(np.maximum(np.abs(lx) - w_mm * 0.5, 0.0), np.maximum(np.abs(ly) - d_mm * 0.5, 0.0))
    d_xy = np.where(in_bounds, val, np.maximum(d_box_xy, 0.5))
    d_z = np.abs(lz) - max(0.2, h * 0.5)
    return np.hypot(np.maximum(d_xy, 0.0), np.maximum(d_z, 0.0)) + np.minimum(np.maximum(d_xy, d_z), 0.0)


def _feature_dims_and_bounds(feat: dict[str, Any]) -> tuple[float, float, float, np.ndarray, np.ndarray]:
    """Devuelve (w, d, h, bbox_min[3], bbox_max[3]) en coordenadas de mundo (mm)."""
    ft = str(feat.get("type", "box")).lower()
    if ft == "box" or ft == "wedge":
        w = max(1.0, float(feat.get("w", 30.0)))
        d = max(1.0, float(feat.get("d", 30.0)))
        h = max(1.0, float(feat.get("h", 15.0)))
    elif ft == "cylinder":
        diam = max(1.0, float(feat.get("diam", 20.0)))
        w = d = diam
        h = max(1.0, float(feat.get("h", 20.0)))
    elif ft == "tube":
        od = max(2.0, float(feat.get("outer_diam", 26.0)))
        w = d = od
        h = max(1.0, float(feat.get("h", 16.0)))
    elif ft == "cone":
        md = max(1.0, float(feat.get("bottom_diam", 24.0)), float(feat.get("top_diam", 10.0)))
        w = d = md
        h = max(1.0, float(feat.get("h", 20.0)))
    elif ft == "sphere":
        diam = max(2.0, float(feat.get("diam", 24.0)))
        w = d = h = diam
    elif ft == "torus":
        md = max(4.0, float(feat.get("major_diam", 30.0)))
        td = max(1.5, min(md * 0.48, float(feat.get("tube_diam", 8.0))))
        w = d = md
        h = td
    elif ft == "screw_hole":
        spec = METRIC_SPECS.get(str(feat.get("metric", "M4")), METRIC_SPECS["M4"])
        md = max(spec["head_d"], spec["nut_af"]) + 1.0
        w = d = md
        h = max(2.0, float(feat.get("h", 20.0)))
    elif ft == "text":
        w = max(10.0, float(feat.get("w", 40.0)))
        d = max(6.0, float(feat.get("d", 14.0)))
        h = max(0.8, float(feat.get("h", 2.0)))
    elif ft == "sketch":
        pts = feat.get("points") or [[0, 0], [30, 0], [30, 20], [0, 20]]
        xs = [float(p[0]) for p in pts if len(p) >= 2] or [0.0, 20.0]
        ys = [float(p[1]) for p in pts if len(p) >= 2] or [0.0, 20.0]
        w = max(2.0, max(xs) - min(xs))
        d = max(2.0, max(ys) - min(ys))
        h = max(1.0, float(feat.get("h", 10.0)))
    elif ft == "sketch_feature":
        entities = feat.get("entities") or []
        mode = str(feat.get("mode_3d", "extrude")).lower()
        plane = str(feat.get("plane", "XY")).upper()
        offset_mm = float(feat.get("offset_mm", 0.0) or 0.0)
        umin, umax, vmin, vmax = _sketch_entities_bounds_2d(entities, offset_mm)
        span_u = max(2.0, umax - umin)
        span_v = max(2.0, vmax - vmin)
        if mode == "revolve":
            rmax = max(abs(umin), abs(umax), 2.0)
            w = d = rmax * 2.0
            h = span_v
        else:
            ext_h = max(1.0, float(feat.get("h", 12.0)))
            extra = 0.0
            if mode == "extrude":
                td = float(feat.get("taper_deg", 0.0) or 0.0)
                if td > 0.1:
                    extra = ext_h * math.tan(math.radians(min(35.0, td))) * 2.0
            elif mode == "loft":
                ts = max(1.0, float(feat.get("top_scale", 1.0) or 1.0))
                span_u *= ts
                span_v *= ts
            if plane == "XZ":
                w, d, h = span_u + extra, ext_h, span_v + extra
            elif plane == "YZ":
                w, d, h = ext_h, span_u + extra, span_v + extra
            else:
                w, d, h = span_u + extra, span_v + extra, ext_h
    else:
        w = d = h = 20.0

    cx = float(feat.get("x", 0.0))
    cy = float(feat.get("y", 0.0))
    cz = float(feat.get("z", 0.0)) + h * 0.5
    rx = float(feat.get("rx", 0.0))
    ry = float(feat.get("ry", 0.0))
    rz = float(feat.get("rz", 0.0))

    # Calcular AABB rotado de los 8 vértices locales
    rot = _euler_inv_matrix(rx, ry, rz).T  # R directo
    hx, hy, hz = w * 0.5, d * 0.5, h * 0.5
    corners = np.array(
        [[sx * hx, sy * hy, sz * hz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)],
        dtype=np.float32,
    )
    world_c = (corners @ rot.T) + np.array([cx, cy, cz], dtype=np.float32)
    return w, d, h, world_c.min(axis=0), world_c.max(axis=0)


def _eval_feature_sdf(
    feat: dict[str, Any],
    gx: np.ndarray,
    gy: np.ndarray,
    gz: np.ndarray,
) -> np.ndarray:
    """Evalúa el SDF exacto de una característica CAD en la grilla 3D (gx, gy, gz)."""
    w, d, h, _, _ = _feature_dims_and_bounds(feat)
    cx = float(feat.get("x", 0.0))
    cy = float(feat.get("y", 0.0))
    cz = float(feat.get("z", 0.0)) + h * 0.5
    rx = float(feat.get("rx", 0.0))
    ry = float(feat.get("ry", 0.0))
    rz = float(feat.get("rz", 0.0))

    dx = gx - cx
    dy = gy - cy
    dz = gz - cz

    if abs(rx) > 1e-4 or abs(ry) > 1e-4 or abs(rz) > 1e-4:
        m = _euler_inv_matrix(rx, ry, rz)
        lx = m[0, 0] * dx + m[0, 1] * dy + m[0, 2] * dz
        ly = m[1, 0] * dx + m[1, 1] * dy + m[1, 2] * dz
        lz = m[2, 0] * dx + m[2, 1] * dy + m[2, 2] * dz
    else:
        lx, ly, lz = dx, dy, dz

    ef = max(0.0, float(feat.get("edge_fillet_mm", 0.0) or 0.0))
    ch = max(0.0, float(feat.get("chamfer_mm", 0.0) or 0.0))
    ft = str(feat.get("type", "box")).lower()
    if ft == "box":
        d_out = _sdf_box_xy_fillet(lx, ly, lz, w, d, h, float(feat.get("fillet", 0.0)), ef, ch)
    elif ft == "cylinder":
        sides = int(feat.get("sides", 0) or 0)
        if sides >= 3:
            d_out = _sdf_regular_prism(lx, ly, lz, w, h, sides=sides, edge_fillet=ef, chamfer=ch)
        else:
            d_out = _sdf_cylinder(lx, ly, lz, w * 0.5, h, edge_fillet=ef, chamfer=ch)
    elif ft == "tube":
        d_out = _sdf_tube(
            lx, ly, lz, float(feat.get("outer_diam", 26.0)), float(feat.get("inner_diam", 16.0)), h, ef, ch
        )
    elif ft == "cone":
        d_out = _sdf_cone(lx, ly, lz, float(feat.get("bottom_diam", 24.0)), float(feat.get("top_diam", 10.0)), h)
    elif ft == "sphere":
        d_out = np.sqrt(lx * lx + ly * ly + lz * lz) - (w * 0.5)
    elif ft == "torus":
        d_out = _sdf_torus(lx, ly, lz, float(feat.get("major_diam", 30.0)), float(feat.get("tube_diam", 8.0)))
    elif ft == "wedge":
        d_out = _sdf_wedge(lx, ly, lz, w, d, h)
    elif ft == "screw_hole":
        d_out = _sdf_screw_hole(lx, ly, lz, str(feat.get("metric", "M4")), h, str(feat.get("head_type", "through")))
    elif ft == "text":
        d_out = _sdf_text_3d(lx, ly, lz, str(feat.get("text", "CAD")), w, d, h)
    elif ft == "sketch":
        d_out = _sdf_polygon_2d_extrude(lx, ly, lz, feat.get("points") or [], h)
    elif ft == "sketch_feature":
        d_out = _eval_sketch_feature_3d_sdf(feat, lx, ly, lz)
    else:
        d_out = _sdf_box_xy_fillet(lx, ly, lz, w, d, h, 0.0)

    # Vaciado universal (Shell) sobre CUALQUIER primitiva 3D (caja, cilindro, cono, esfera, cuña!)
    shell_wall = float(feat.get("shell_wall_mm", 0.0) or 0.0)
    if shell_wall > 0.3 and ft != "sketch_feature":
        floor_t = max(0.8, min(h * 0.6, float(feat.get("shell_floor_mm", shell_wall) or shell_wall)))
        d_cav = np.maximum(d_out + np.float32(shell_wall), -(lz + np.float32(h * 0.5 - floor_t)))
        d_out = np.maximum(d_out, -d_cav)

    return d_out


# =============================================================================
# Extractor Vectorizado de Malla Cerrada: Marching Tetrahedra (MT6)
# =============================================================================


def _extract_marching_tetrahedra(
    sdf: np.ndarray,
    color_grid: np.ndarray,
    xs: np.ndarray,
    ys: np.ndarray,
    zs: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Extrae una malla 100% cerrada (2-manifold exacto, 0 bordes rotos) de la isosuperficie sdf == 0
    usando los 6 tetraedros de Kuhn por cubo activo en NumPy vectorizado.
    """
    # Evitar valores casi cero (< 1e-4 mm) para que ningún triángulo colapse al cuantizar a micras
    val = np.where(np.abs(sdf) < np.float32(1e-4), np.float32(1e-4), sdf).astype(np.float32)

    # 8 esquinas de cada cubo (nx-1, ny-1, nz-1)
    c0 = val[:-1, :-1, :-1]
    c1 = val[1:, :-1, :-1]
    c2 = val[:-1, 1:, :-1]
    c3 = val[1:, 1:, :-1]
    c4 = val[:-1, :-1, 1:]
    c5 = val[1:, :-1, 1:]
    c6 = val[:-1, 1:, 1:]
    c7 = val[1:, 1:, 1:]

    c_min = np.minimum(np.minimum(np.minimum(c0, c1), np.minimum(c2, c3)), np.minimum(np.minimum(c4, c5), np.minimum(c6, c7)))
    c_max = np.maximum(np.maximum(np.maximum(c0, c1), np.maximum(c2, c3)), np.maximum(np.maximum(c4, c5), np.maximum(c6, c7)))
    active = (c_min < 0.0) & (c_max > 0.0)
    ix, iy, iz = np.nonzero(active)
    if len(ix) == 0:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)

    # Coordenadas y valores de las 8 esquinas de los cubos activos: shape (M, 8)
    M = len(ix)
    corner_vals = np.empty((M, 8), dtype=np.float32)
    corner_pts = np.empty((M, 8, 3), dtype=np.float32)
    corner_cols = np.empty((M, 8), dtype=np.uint8)

    for k in range(8):
        ox, oy, oz = int(_CUBE_CORNERS[k, 0]), int(_CUBE_CORNERS[k, 1]), int(_CUBE_CORNERS[k, 2])
        kx, ky, kz = ix + ox, iy + oy, iz + oz
        corner_vals[:, k] = val[kx, ky, kz]
        corner_pts[:, k, 0] = xs[kx]
        corner_pts[:, k, 1] = ys[ky]
        corner_pts[:, k, 2] = zs[kz]
        corner_cols[:, k] = color_grid[kx, ky, kz]

    # Expandir a los 6*M tetraedros: shape (6*M, 4)
    t_vals = corner_vals[:, _KUHN_TETS].reshape(-1, 4)
    t_pts = corner_pts[:, _KUHN_TETS, :].reshape(-1, 4, 3)
    t_cols = corner_cols[:, _KUHN_TETS].reshape(-1, 4)

    ins = t_vals < 0.0
    masks = (
        ins[:, 0].astype(np.int32)
        | (ins[:, 1].astype(np.int32) << 1)
        | (ins[:, 2].astype(np.int32) << 2)
        | (ins[:, 3].astype(np.int32) << 3)
    )

    out_tris: list[np.ndarray] = []
    out_cids: list[np.ndarray] = []

    for m_id in range(1, 15):
        entries = _TET_TABLE[m_id]
        if not entries:
            continue
        sel = masks == m_id
        if not np.any(sel):
            continue
        sv = t_vals[sel]   # (K, 4)
        sp = t_pts[sel]    # (K, 4, 3)
        sc = t_cols[sel]   # (K, 4)

        def interp_edge(i_in: int, i_out: int) -> np.ndarray:
            d0 = sv[:, i_in]
            d1 = sv[:, i_out]
            t = np.clip(-d0 / (d1 - d0), np.float32(0.005), np.float32(0.995))[:, None]
            return sp[:, i_in, :] + t * (sp[:, i_out, :] - sp[:, i_in, :])

        # Color tomado del primer vértice interior del tetraedro
        in_v0 = entries[0][0][0]
        c_arr = np.maximum(np.uint8(1), sc[:, in_v0])

        for e0, e1, e2 in entries:
            p0 = interp_edge(e0[0], e0[1])
            p1 = interp_edge(e1[0], e1[1])
            p2 = interp_edge(e2[0], e2[1])
            out_tris.append(np.stack([p0, p1, p2], axis=1))
            out_cids.append(c_arr)

    if not out_tris:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)
    return np.concatenate(out_tris, axis=0).astype(np.float32), np.concatenate(out_cids, axis=0).astype(np.uint8)


# =============================================================================
# Compilador Principal de Modelo CAD Paramétrico -> LoadedModel (.3mf)
# =============================================================================


def build_cad_model(
    features: list[dict[str, Any]],
    *,
    project_name: str = "MyCADPart",
    quality: str = "normal",
    spool_colors: list[str] | None = None,
    preview_only: bool = False,
) -> dict[str, Any]:
    """
    Compila el árbol paramétrico de características CAD (JOIN / CUT / INTERSECT) en una malla
    3D 100% cerrada (.3mf multicolor) y devuelve el LoadedModel + métricas exactas en mm y cm³.
    """
    raw_visible = [f for f in (features or []) if f.get("visible", True) is not False]
    active_feats = [
        f for f in raw_visible
        if not (
            str(f.get("type", "")).lower() == "sketch_feature"
            and str(f.get("mode_3d", "extrude")).lower() == "sketch_only"
        )
    ]
    join_feats = [f for f in active_feats if str(f.get("op", "join")).lower() == "join"]
    if not join_feats:
        has_flat_sketch = any(
            str(f.get("type", "")).lower() == "sketch_feature"
            and str(f.get("mode_3d", "")).lower() == "sketch_only"
            for f in raw_visible
        )
        if has_flat_sketch:
            raise ValueError("Tienes un Boceto 2D sin operación 3D. Selecciona un perfil azul y haz clic en Extruir, Revolución, Carcasa o Loft.")
        raise ValueError("Agrega al menos 1 sólido (Join) visible para construir la pieza CAD.")

    # Calcular caja envolvente global a partir de los sólidos JOIN
    bmin = np.array([1e9, 1e9, 1e9], dtype=np.float32)
    bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float32)
    for f in join_feats:
        _, _, _, mn, mx = _feature_dims_and_bounds(f)
        bmin = np.minimum(bmin, mn)
        bmax = np.maximum(bmax, mx)

    span = np.maximum(bmax - bmin, 2.0)
    max_span = float(span.max())
    # Resolución adaptativa rápida y exacta: 'draft' (~68), 'normal' (~96), 'fine' (~132) celdas
    target_cells = {"draft": 68, "normal": 96, "fine": 132}.get(str(quality).lower(), 96)
    step = max(0.28, min(1.8, max_span / target_cells))

    # Margen de 2 celdas alrededor para garantizar isosuperficie cerrada 100% dentro de la grilla
    pad = step * 2.5
    xs = np.arange(float(bmin[0]) - pad, float(bmax[0]) + pad + step * 0.5, step, dtype=np.float32)
    ys = np.arange(float(bmin[1]) - pad, float(bmax[1]) + pad + step * 0.5, step, dtype=np.float32)
    zs = np.arange(float(bmin[2]) - pad, float(bmax[2]) + pad + step * 0.5, step, dtype=np.float32)

    # Limitar memoria total a ~2.2M voxeles para que compile siempre en < 1.5s
    total_vox = len(xs) * len(ys) * len(zs)
    if total_vox > 2_200_000:
        scale_up = (total_vox / 2_000_000) ** (1.0 / 3.0)
        step *= float(scale_up)
        pad = step * 2.5
        xs = np.arange(float(bmin[0]) - pad, float(bmax[0]) + pad + step * 0.5, step, dtype=np.float32)
        ys = np.arange(float(bmin[1]) - pad, float(bmax[1]) + pad + step * 0.5, step, dtype=np.float32)
        zs = np.arange(float(bmin[2]) - pad, float(bmax[2]) + pad + step * 0.5, step, dtype=np.float32)

    gx, gy, gz = np.meshgrid(xs, ys, zs, indexing="ij")
    scene_sdf = np.full(gx.shape, np.float32(1e6), dtype=np.float32)
    color_grid = np.ones(gx.shape, dtype=np.uint8)

    # Paleta multicolor (usa los carretes de U1 o colores de cada sólido)
    palette: list[str] = []
    if spool_colors and len(spool_colors) >= 1:
        palette = [_normalize_hex_color(c) for c in spool_colors[:4]]
    while len(palette) < 4:
        palette.append(["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"][len(palette)])

    has_solid = False
    for feat in active_feats:
        op = str(feat.get("op", "join")).lower()
        d_feat = _eval_feature_sdf(feat, gx, gy, gz)
        blend_k = max(0.0, min(6.0, float(feat.get("smooth", 0.0) or 0.0)))

        if op == "join":
            slot = max(1, min(4, int(feat.get("spool", 1) or 1)))
            if not has_solid:
                scene_sdf = d_feat
                color_grid.fill(np.uint8(slot))
                has_solid = True
            else:
                closer = d_feat < scene_sdf
                color_grid = np.where(closer, np.uint8(slot), color_grid)
                if blend_k > 0.05:
                    # Unión suave (Fillet estilo Fusion 360)
                    h_b = np.clip(0.5 + 0.5 * (scene_sdf - d_feat) / blend_k, 0.0, 1.0)
                    scene_sdf = scene_sdf * (1.0 - h_b) + d_feat * h_b - blend_k * h_b * (1.0 - h_b)
                else:
                    scene_sdf = np.minimum(scene_sdf, d_feat)
        elif op == "cut" and has_solid:
            if blend_k > 0.05:
                h_b = np.clip(0.5 - 0.5 * (scene_sdf + d_feat) / blend_k, 0.0, 1.0)
                scene_sdf = scene_sdf * (1.0 - h_b) + (-d_feat) * h_b + blend_k * h_b * (1.0 - h_b)
            else:
                scene_sdf = np.maximum(scene_sdf, -d_feat)
        elif op == "intersect" and has_solid:
            scene_sdf = np.maximum(scene_sdf, d_feat)

    # Estimar volumen real en cm³ antes de extraer malla
    inside_vox = int((scene_sdf < 0.0).sum())
    if inside_vox < 8:
        raise ValueError("Los cortes eliminaron todo el sólido. Ajusta las posiciones o tamaños.")
    volume_cm3 = round((inside_vox * (step ** 3)) / 1000.0, 2)

    tris, cids = _extract_marching_tetrahedra(scene_sdf, color_grid, xs, ys, zs)
    if len(tris) < 12:
        raise ValueError("No se generó geometría sólida suficiente. Revisa las medidas de tu diseño.")

    # Compactar paleta a los colores realmente usados
    used = sorted({int(x) for x in np.unique(cids)})
    used_pal = [palette[u - 1] for u in used]
    remap = np.ones(5, dtype=np.uint8)
    for new_i, old_u in enumerate(used, start=1):
        remap[old_u] = new_i
    cids = remap[cids]

    mn_f = tris.min(axis=(0, 1))
    mx_f = tris.max(axis=(0, 1))
    size_mm = [round(float(mx_f[i] - mn_f[i]), 2) for i in range(3)]

    if preview_only:
        return {
            "model": None,
            "triangles": tris,
            "color_ids": cids,
            "volume_cm3": volume_cm3,
            "exact_size_mm": size_mm,
            "voxel_mm": round(step, 3),
            "triangle_count": int(len(tris)),
        }

    thumb = _render_3d_preview_thumb(tris, cids, used_pal)
    clean_name = re.sub(r"[^A-Za-z0-9 _-]", "", project_name or "MiaCAD").strip()[:28] or "MiaCAD"
    model = _save_adv(
        f"CAD_{clean_name}",
        f"CAD · {clean_name}",
        tris,
        cids,
        used_pal,
        thumb,
        creator_kind="pro_cad",
    )
    return {
        "model": model,
        "volume_cm3": volume_cm3,
        "exact_size_mm": size_mm,
        "voxel_mm": round(step, 3),
        "triangle_count": int(len(tris)),
    }


def build_cad_model_from_exact_mesh(
    exact_mesh: dict[str, Any],
    *,
    project_name: str = "MyCADPart",
    spool_colors: list[str] | None = None,
) -> dict[str, Any]:
    """
    Construye un LoadedModel (.3mf multicolor) directamente desde la malla poligonal CSG
    100% exacta calculada en MiaCAD (caras planas nítidas, cortes limpios y cero escalonado voxel).
    """
    tri_b64 = exact_mesh.get("triangles_b64")
    cid_b64 = exact_mesh.get("color_ids_b64")
    if not tri_b64 or not cid_b64:
        raise ValueError("Malla poligonal CAD vacía.")

    tri_bytes = base64.b64decode(tri_b64)
    cid_bytes = base64.b64decode(cid_b64)
    if len(tri_bytes) % 36 != 0:
        raise ValueError("Datos de triángulos CAD inválidos.")

    tris = np.frombuffer(tri_bytes, dtype="<f4").reshape(-1, 3, 3).copy()
    cids = np.frombuffer(cid_bytes, dtype=np.uint8).copy()
    if len(tris) != len(cids) or len(tris) < 4:
        raise ValueError("La malla CAD no contiene suficientes triángulos válidos.")

    # Filtrar triángulos no finitos o degenerados (área ~ 0)
    finite_mask = np.isfinite(tris).all(axis=(1, 2))
    e1 = tris[:, 1, :] - tris[:, 0, :]
    e2 = tris[:, 2, :] - tris[:, 0, :]
    cross = np.cross(e1.astype(np.float64), e2.astype(np.float64))
    area2_sq = np.einsum("ij,ij->i", cross, cross)
    valid = finite_mask & (area2_sq > 1e-10)
    tris = tris[valid]
    cids = np.clip(cids[valid], 1, 4).astype(np.uint8)
    if len(tris) < 4:
        raise ValueError("Los cortes eliminaron todo el sólido. Ajusta las posiciones o tamaños.")

    # Verificar orientación exterior positiva mediante volumen firmado
    t64 = tris.astype(np.float64)
    vol6 = float(np.sum(np.einsum("ij,ij->i", t64[:, 0, :], np.cross(t64[:, 1, :], t64[:, 2, :]))))
    if vol6 < -1e-4:
        tris = tris[:, [0, 2, 1], :].copy()
        vol6 = -vol6
    volume_cm3 = round(abs(vol6) / 6000.0, 2)

    # Paleta multicolor (carretes U1 o predeterminados)
    palette: list[str] = []
    if spool_colors and len(spool_colors) >= 1:
        palette = [_normalize_hex_color(c) for c in spool_colors[:4]]
    while len(palette) < 4:
        palette.append(["#4EA8DE", "#FF5D8F", "#2EC4B6", "#FFB703"][len(palette)])

    used = sorted({int(x) for x in np.unique(cids)})
    used_pal = [palette[u - 1] for u in used]
    remap = np.ones(5, dtype=np.uint8)
    for new_i, old_u in enumerate(used, start=1):
        remap[old_u] = new_i
    cids = remap[cids]

    mn_f = tris.min(axis=(0, 1))
    mx_f = tris.max(axis=(0, 1))
    size_mm = [round(float(mx_f[i] - mn_f[i]), 2) for i in range(3)]

    thumb = _render_3d_preview_thumb(tris, cids, used_pal)
    clean_name = re.sub(r"[^A-Za-z0-9 _-]", "", project_name or "MiaCAD").strip()[:28] or "MiaCAD"
    model = _save_adv(
        f"CAD_{clean_name}",
        f"CAD · {clean_name}",
        tris,
        cids,
        used_pal,
        thumb,
        creator_kind="pro_cad",
    )
    return {
        "model": model,
        "volume_cm3": volume_cm3,
        "exact_size_mm": size_mm,
        "voxel_mm": 0.0,
        "triangle_count": int(len(tris)),
    }


# =============================================================================
# Plantillas de Ingeniería Paramétrica (1 Clic para Editar a Medida)
# =============================================================================


CAD_TEMPLATES: dict[str, dict[str, Any]] = {
    "sketch_flange": {
        "name_en": "Sketch -> Extrude Mounting Plate",
        "name_es": "Boceto -> Extrusión (Placa con Ranuras)",
        "icon": "✏️",
        "features": [
            {
                "id": "sk1", "name": "Sketch 1 -> Extrude", "type": "sketch_feature", "op": "join",
                "plane": "XY", "mode_3d": "extrude", "h": 8, "taper_deg": 0, "chamfer_mm": 0.8,
                "offset_mm": 0, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True,
                "entities": [
                    {"id": "e1", "kind": "rect", "role": "add", "cx": 0, "cy": 0, "w": 68, "h": 42, "fillet": 8, "angle": 0},
                    {"id": "e2", "kind": "circle", "role": "hole", "cx": 0, "cy": 0, "diam": 18, "angle": 0},
                    {"id": "e3", "kind": "slot", "role": "hole", "cx": -22, "cy": 0, "len": 14, "w": 5.2, "angle": 90},
                    {"id": "e4", "kind": "slot", "role": "hole", "cx": 22, "cy": 0, "len": 14, "w": 5.2, "angle": 90},
                ],
            },
            {
                "id": "sk2", "name": "Sketch 2 -> Center Boss", "type": "sketch_feature", "op": "join",
                "plane": "XY", "mode_3d": "extrude", "h": 14, "taper_deg": -4, "chamfer_mm": 0.6,
                "offset_mm": 0, "x": 0, "y": 0, "z": 6, "rx": 0, "ry": 0, "rz": 0, "spool": 2, "visible": True,
                "entities": [
                    {"id": "e5", "kind": "circle", "role": "add", "cx": 0, "cy": 0, "diam": 28, "angle": 0},
                    {"id": "e6", "kind": "circle", "role": "hole", "cx": 0, "cy": 0, "diam": 18, "angle": 0},
                ],
            },
        ],
    },
    "sketch_pulley_revolve": {
        "name_en": "Sketch -> 360° Revolve Pulley / Knob",
        "name_es": "Boceto -> Revolución 360° (Polea/Perilla)",
        "icon": "🔄",
        "features": [
            {
                "id": "sk1", "name": "Sketch 1 -> Revolve 360°", "type": "sketch_feature", "op": "join",
                "plane": "XZ", "mode_3d": "revolve", "revolve_deg": 360,
                "offset_mm": 0, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True,
                "entities": [
                    {
                        "id": "e1", "kind": "polyline", "role": "add",
                        "points": [[6, 0], [22, 0], [22, 4], [16, 8], [16, 12], [22, 16], [22, 20], [11, 20], [11, 24], [6, 24]],
                    },
                ],
            },
        ],
    },
    "sketch_shell_case": {
        "name_en": "Sketch -> Shell Custom Enclosure",
        "name_es": "Boceto -> Carcasa Hueca (Shell)",
        "icon": "📦",
        "features": [
            {
                "id": "sk1", "name": "Sketch 1 -> Shell Housing", "type": "sketch_feature", "op": "join",
                "plane": "XY", "mode_3d": "shell", "h": 24, "wall_mm": 2.8, "floor_mm": 2.4,
                "offset_mm": 0, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True,
                "entities": [
                    {"id": "e1", "kind": "rect", "role": "add", "cx": 0, "cy": 0, "w": 64, "h": 44, "fillet": 9, "angle": 0},
                    {"id": "e2", "kind": "circle", "role": "add", "cx": -34, "cy": 0, "diam": 16, "angle": 0},
                    {"id": "e3", "kind": "circle", "role": "add", "cx": 34, "cy": 0, "diam": 16, "angle": 0},
                    {"id": "e4", "kind": "circle", "role": "hole", "cx": -34, "cy": 0, "diam": 4.4, "angle": 0},
                    {"id": "e5", "kind": "circle", "role": "hole", "cx": 34, "cy": 0, "diam": 4.4, "angle": 0},
                ],
            },
        ],
    },
    "l_bracket": {
        "name_en": "L-Bracket (M4 Holes)",
        "name_es": "Escuadra en L (Barrenos M4)",
        "icon": "📐",
        "features": [
            {"id": "f1", "name": "Base Plate", "type": "box", "op": "join", "w": 52, "d": 36, "h": 6, "fillet": 3, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 0, "visible": True},
            {"id": "f2", "name": "Vertical Wall", "type": "box", "op": "join", "w": 52, "d": 6, "h": 42, "fillet": 2, "x": 0, "y": -15, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 1.2, "visible": True},
            {"id": "f3", "name": "Left Gusset", "type": "wedge", "op": "join", "w": 5, "d": 26, "h": 30, "x": -21, "y": 0, "z": 5, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 0.8, "visible": True},
            {"id": "f4", "name": "Right Gusset", "type": "wedge", "op": "join", "w": 5, "d": 26, "h": 30, "x": 21, "y": 0, "z": 5, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 0.8, "visible": True},
            {"id": "f5", "name": "Base Hole L", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "countersink", "h": 12, "x": -11, "y": 6, "z": -3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f6", "name": "Base Hole R", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "countersink", "h": 12, "x": 11, "y": 6, "z": -3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f7", "name": "Wall Hole L", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "through", "h": 16, "x": -11, "y": -15, "z": 20, "rx": 90, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f8", "name": "Wall Hole R", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "through", "h": 16, "x": 11, "y": -15, "z": 20, "rx": 90, "ry": 0, "rz": 0, "spool": 1, "visible": True},
        ],
    },
    "project_box": {
        "name_en": "Custom Electronics Box",
        "name_es": "Caja Electrónica a Medida",
        "icon": "📦",
        "features": [
            {"id": "f1", "name": "Outer Shell", "type": "box", "op": "join", "w": 74, "d": 54, "h": 28, "fillet": 5, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f2", "name": "Inner Cavity", "type": "box", "op": "cut", "w": 66, "d": 46, "h": 28, "fillet": 3, "x": 0, "y": 0, "z": 3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f3", "name": "USB / Cable Slot", "type": "box", "op": "cut", "w": 16, "d": 12, "h": 10, "fillet": 2, "x": 0, "y": -26, "z": 8, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f4", "name": "Boss FL", "type": "cylinder", "op": "join", "diam": 8, "h": 25, "x": -28, "y": -18, "z": 2, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f5", "name": "Boss FR", "type": "cylinder", "op": "join", "diam": 8, "h": 25, "x": 28, "y": -18, "z": 2, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f6", "name": "Boss BL", "type": "cylinder", "op": "join", "diam": 8, "h": 25, "x": -28, "y": 18, "z": 2, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f7", "name": "Boss BR", "type": "cylinder", "op": "join", "diam": 8, "h": 25, "x": 28, "y": 18, "z": 2, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f8", "name": "M3 Hole FL", "type": "screw_hole", "op": "cut", "metric": "M3", "head_type": "through", "h": 20, "x": -28, "y": -18, "z": 10, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f9", "name": "M3 Hole FR", "type": "screw_hole", "op": "cut", "metric": "M3", "head_type": "through", "h": 20, "x": 28, "y": -18, "z": 10, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f10", "name": "M3 Hole BL", "type": "screw_hole", "op": "cut", "metric": "M3", "head_type": "through", "h": 20, "x": -28, "y": 18, "z": 10, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f11", "name": "M3 Hole BR", "type": "screw_hole", "op": "cut", "metric": "M3", "head_type": "through", "h": 20, "x": 28, "y": 18, "z": 10, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
        ],
    },
    "wall_hook": {
        "name_en": "Wall Hook / Mount",
        "name_es": "Gancho / Soporte Pared",
        "icon": "🪝",
        "features": [
            {"id": "f1", "name": "Back Plate", "type": "box", "op": "join", "w": 26, "d": 56, "h": 6, "fillet": 6, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f2", "name": "Hook Arm", "type": "box", "op": "join", "w": 16, "d": 8, "h": 28, "fillet": 3, "x": 0, "y": 16, "z": 3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 1.2, "visible": True},
            {"id": "f3", "name": "Hook Tip", "type": "box", "op": "join", "w": 16, "d": 14, "h": 7, "fillet": 3, "x": 0, "y": 10, "z": 25, "rx": 0, "ry": 0, "rz": 0, "spool": 2, "smooth": 1.0, "visible": True},
            {"id": "f4", "name": "Screw Top", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "countersink", "h": 12, "x": 0, "y": -16, "z": -3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f5", "name": "Screw Mid", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "countersink", "h": 12, "x": 0, "y": -2, "z": -3, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
        ],
    },
    "bushing_clamp": {
        "name_en": "Shaft Collar / Pipe Clamp",
        "name_es": "Buje / Abrazadera Tubo",
        "icon": "⭕",
        "features": [
            {"id": "f1", "name": "Main Collar", "type": "tube", "op": "join", "outer_diam": 38, "inner_diam": 22, "h": 18, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f2", "name": "Clamp Ear", "type": "box", "op": "join", "w": 18, "d": 18, "h": 18, "fillet": 3, "x": 20, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "smooth": 1.0, "visible": True},
            {"id": "f3", "name": "Split Slot", "type": "box", "op": "cut", "w": 24, "d": 2.6, "h": 22, "fillet": 0, "x": 20, "y": 0, "z": -2, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f4", "name": "Pinch Bolt M4", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "hex_nut", "h": 22, "x": 22, "y": 0, "z": -2, "rx": 90, "ry": 0, "rz": 0, "spool": 1, "visible": True},
        ],
    },
    "tolerance_plate": {
        "name_en": "M3-M6 Bolt Fit Gauge",
        "name_es": "Calibrador Tornillos M3-M6",
        "icon": "🔩",
        "features": [
            {"id": "f1", "name": "Gauge Plate", "type": "box", "op": "join", "w": 78, "d": 28, "h": 6, "fillet": 4, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f2", "name": "M3 Hole", "type": "screw_hole", "op": "cut", "metric": "M3", "head_type": "hex_nut", "h": 8, "x": -27, "y": -2, "z": -1, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f3", "name": "M4 Hole", "type": "screw_hole", "op": "cut", "metric": "M4", "head_type": "hex_nut", "h": 8, "x": -9, "y": -2, "z": -1, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f4", "name": "M5 Hole", "type": "screw_hole", "op": "cut", "metric": "M5", "head_type": "hex_nut", "h": 8, "x": 9, "y": -2, "z": -1, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f5", "name": "M6 Hole", "type": "screw_hole", "op": "cut", "metric": "M6", "head_type": "hex_nut", "h": 8, "x": 27, "y": -2, "z": -1, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
            {"id": "f6", "name": "Label", "type": "text", "op": "join", "text": "M3 M4 M5 M6", "w": 66, "d": 8, "h": 1.2, "x": 0, "y": 8.5, "z": 5.8, "rx": 0, "ry": 0, "rz": 0, "spool": 2, "visible": True},
        ],
    },
    "blank": {
        "name_en": "Blank (Starter Block)",
        "name_es": "En Blanco (Bloque Base)",
        "icon": "🧊",
        "features": [
            {"id": "f1", "name": "Base Block", "type": "box", "op": "join", "w": 40, "d": 30, "h": 12, "fillet": 2, "x": 0, "y": 0, "z": 0, "rx": 0, "ry": 0, "rz": 0, "spool": 1, "visible": True},
        ],
    },
}


# =============================================================================
# Guardado / Carga de Proyectos Paramétricos (.json)
# =============================================================================


def list_cad_projects() -> list[dict[str, Any]]:
    CAD_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    items: list[dict[str, Any]] = []
    for fp in sorted(CAD_PROJECTS_DIR.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        try:
            d = json.loads(fp.read_text(encoding="utf-8"))
            items.append(
                {
                    "id": fp.stem,
                    "name": d.get("name", fp.stem),
                    "updated": d.get("updated", ""),
                    "feature_count": len(d.get("features") or []),
                }
            )
        except Exception:
            continue
    return items[:40]


def save_cad_project(name: str, features: list[dict[str, Any]]) -> dict[str, Any]:
    CAD_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    clean_name = (name or "MyCADPart").strip()[:40] or "MyCADPart"
    slug = re.sub(r"[^A-Za-z0-9_-]+", "_", clean_name).strip("_")[:36] or f"cad_{int(time.time())}"
    fp = CAD_PROJECTS_DIR / f"{slug}.json"
    doc = {
        "id": slug,
        "name": clean_name,
        "updated": time.strftime("%Y-%m-%d %H:%M"),
        "features": features,
    }
    fp.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    return doc


def load_cad_project(project_id: str) -> dict[str, Any]:
    slug = re.sub(r"[^A-Za-z0-9_-]+", "", project_id or "")
    fp = CAD_PROJECTS_DIR / f"{slug}.json"
    if not fp.exists():
        raise FileNotFoundError(f"Proyecto CAD no encontrado: {slug}")
    return json.loads(fp.read_text(encoding="utf-8"))


def delete_cad_project(project_id: str) -> bool:
    slug = re.sub(r"[^A-Za-z0-9_-]+", "", project_id or "")
    fp = CAD_PROJECTS_DIR / f"{slug}.json"
    if fp.exists():
        fp.unlink()
        return True
    return False

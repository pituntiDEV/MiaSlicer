"""
Slicer Pro — Funciones Avanzadas de Ingeniería de Corte para MiaSlicer:
 1. Escáner de Voladizos (Overhangs) + Auto-Orientación Inteligente (6 caras + mejor cara)
 2. Cortador 3D (Split & Join) con Pines y Huecos de Encaje Automáticos (100% 2-manifold exacto)
 3. Plato Inteligente Multi-Objeto (Auto-Packing 2D para múltiples .3mf/.stl en una sola cama)
 4. Inyector de Pausa por Capa / Cambio de Color (M600 / M25 / PAUSE) para imanes o bicolor en Polaroid
"""

from __future__ import annotations

import math
import pathlib
import re
from typing import Any

import numpy as np

from core.advanced_makers import _render_3d_preview_thumb, _save_adv
from core.creative_makers import _finalize_creation
from core.mesh_loader import (
    PRINTER_BEDS,
    LoadedModel,
    _normalize_hex_color,
    load_model_file,
)


# =============================================================================
# 1. ESCÁNER DE VOLADIZOS (OVERHANGS) + AUTO-ORIENTACIÓN INTELIGENTE
# =============================================================================


_CANDIDATE_ORIENTATIONS: list[dict[str, Any]] = [
    {
        "id": "current",
        "en": "Current orientation",
        "es": "Orientación actual",
        "rot_deg": [0, 0, 0],
        "mat": np.eye(3, dtype=np.float64),
    },
    {
        "id": "flip_180",
        "en": "Flip upside down (180°)",
        "es": "Voltear boca abajo (180°)",
        "rot_deg": [180, 0, 0],
        "mat": np.array([[1, 0, 0], [0, -1, 0], [0, 0, -1]], dtype=np.float64),
    },
    {
        "id": "lay_front",
        "en": "Lay on front face (+90° X)",
        "es": "Acostar sobre cara frontal (+90° X)",
        "rot_deg": [90, 0, 0],
        "mat": np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], dtype=np.float64),
    },
    {
        "id": "lay_back",
        "en": "Lay on back face (-90° X)",
        "es": "Acostar sobre cara trasera (-90° X)",
        "rot_deg": [-90, 0, 0],
        "mat": np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64),
    },
    {
        "id": "lay_left",
        "en": "Lay on left side (+90° Y)",
        "es": "Acostar sobre lado izquierdo (+90° Y)",
        "rot_deg": [0, 90, 0],
        "mat": np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], dtype=np.float64),
    },
    {
        "id": "lay_right",
        "en": "Lay on right side (-90° Y)",
        "es": "Acostar sobre lado derecho (-90° Y)",
        "rot_deg": [0, -90, 0],
        "mat": np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]], dtype=np.float64),
    },
]


def _evaluate_orientation(tris: np.ndarray, rot_mat: np.ndarray, angle_deg: float = 48.0) -> dict[str, Any]:
    """Evalúa área de voladizos (> angle_deg desde vertical), contacto con cama y altura Z."""
    pts = tris.astype(np.float64) @ rot_mat.T
    z_min = float(pts[:, :, 2].min())
    pts[:, :, 2] -= z_min
    z_max = float(pts[:, :, 2].max())
    mn = pts.min(axis=(0, 1))
    mx = pts.max(axis=(0, 1))
    size_mm = [round(float(mx[0] - mn[0]), 1), round(float(mx[1] - mn[1]), 1), round(float(z_max), 1)]

    v0 = pts[:, 0, :]
    v1 = pts[:, 1, :]
    v2 = pts[:, 2, :]
    cross = np.cross(v1 - v0, v2 - v0)
    dbl_area = np.linalg.norm(cross, axis=1)
    areas = 0.5 * dbl_area
    total_area = float(areas.sum()) + 1e-6

    nz = np.where(dbl_area > 1e-9, cross[:, 2] / np.maximum(dbl_area, 1e-9), 0.0)
    tri_z_min = pts[:, :, 2].min(axis=1)
    tri_z_mid = pts[:, :, 2].mean(axis=1)

    # Contacto directo con la cama (caras apuntando hacia abajo en Z <= 0.45 mm)
    contact_mask = (nz < -0.92) & (tri_z_min <= 0.45)
    contact_mm2 = float(areas[contact_mask].sum())

    # Voladizos severos en el aire (pendiente > angle_deg -> nz < -sin(90-angle))
    # Ejemplo: angle_deg = 48° desde la vertical -> overhang si nz < -cos(48°) = -0.669
    ov_thresh = -math.cos(math.radians(angle_deg))
    ov_mask = (nz < ov_thresh) & (tri_z_mid > 0.65)
    ov_mm2 = float(areas[ov_mask].sum())
    ov_pct = round((ov_mm2 / total_area) * 100.0, 2)

    # Puntaje compuesto: menor es mejor (castiga voladizos fuerte, premia contacto con cama y baja altura)
    score = ov_mm2 * 3.2 - min(contact_mm2, 4000.0) * 0.12 + z_max * 2.5
    return {
        "overhang_mm2": round(ov_mm2, 1),
        "overhang_pct": ov_pct,
        "overhang_tri_count": int(ov_mask.sum()),
        "contact_mm2": round(contact_mm2, 1),
        "height_mm": round(z_max, 1),
        "size_mm": size_mm,
        "needs_supports": ov_mm2 > 22.0 or ov_pct > 2.2,
        "score": round(score, 2),
    }


def analyze_model_orientation(
    model: LoadedModel,
    piece_id: str = "piece_1",
    overhang_angle_deg: float = 48.0,
) -> dict[str, Any]:
    """Analiza la orientación actual y las 6 caras principales para recomendar la mejor."""
    piece = next((p for p in model.pieces if p.piece_id == piece_id), model.pieces[0])
    tris = piece.triangles

    results: list[dict[str, Any]] = []
    for cand in _CANDIDATE_ORIENTATIONS:
        ev = _evaluate_orientation(tris, cand["mat"], angle_deg=overhang_angle_deg)
        results.append(
            {
                "id": cand["id"],
                "label_en": cand["en"],
                "label_es": cand["es"],
                "rot_deg": cand["rot_deg"],
                **ev,
            }
        )

    cur = results[0]
    best = min(results, key=lambda r: r["score"])
    # Si la actual ya es prácticamente igual de buena (< 8% mejora y voladizos parecidos), marcar como óptima
    already_optimal = (
        best["id"] == "current"
        or (cur["overhang_mm2"] <= best["overhang_mm2"] + 8.0 and cur["score"] <= best["score"] + 15.0)
    )
    if already_optimal:
        best = cur

    ov_reduction_pct = 0.0
    if cur["overhang_mm2"] > 1.0 and not already_optimal:
        ov_reduction_pct = round(
            max(0.0, (cur["overhang_mm2"] - best["overhang_mm2"]) / cur["overhang_mm2"] * 100.0), 1
        )

    return {
        "ok": True,
        "piece_id": piece.piece_id,
        "current": cur,
        "best": best,
        "already_optimal": already_optimal,
        "overhang_reduction_pct": ov_reduction_pct,
        "recommended_supports": "tree" if best["needs_supports"] else "none",
        "candidates": results,
    }


def apply_orientation_to_model(
    model: LoadedModel,
    orientation_id: str,
    piece_id: str = "piece_1",
) -> LoadedModel:
    """Rota el modelo a la orientación seleccionada, lo apoya en Z=0 y lo guarda como .3mf."""
    cand = next((c for c in _CANDIDATE_ORIENTATIONS if c["id"] == orientation_id), _CANDIDATE_ORIENTATIONS[0])
    piece = next((p for p in model.pieces if p.piece_id == piece_id), model.pieces[0])
    rot_mat = cand["mat"]

    rotated = (piece.triangles.astype(np.float64) @ rot_mat.T).astype(np.float32)
    cids = piece.tri_color_ids.copy()
    pal = list(model.palette_hex) if model.palette_hex else ["#FF5D8F"]
    thumb = _render_3d_preview_thumb(rotated, cids, pal)

    return _save_adv(
        f"{model.display_name}_oriented_{orientation_id}",
        f"{model.display_name} (Auto-Oriented)",
        rotated,
        cids,
        pal,
        thumb,
        creator_kind="pro_orient",
    )


# =============================================================================
# 2. CORTADOR 3D (SPLIT & JOIN) CON PINES Y HUECOS DE ENCAJE AUTOMÁTICOS
# =============================================================================


def _polygon_area_2d(pts: list[tuple[float, float]]) -> float:
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        a += x1 * y2 - x2 * y1
    return 0.5 * a


def _point_in_poly_2d(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _dist_point_to_poly_edges(px: float, py: float, poly: list[tuple[float, float]]) -> float:
    best = 1e18
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        l2 = dx * dx + dy * dy
        if l2 < 1e-12:
            d = math.hypot(px - x1, py - y1)
        else:
            t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / l2))
            d = math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
        if d < best:
            best = d
    return best


def _ear_clip_2d(poly: list[tuple[float, float]]) -> list[tuple[int, int, int]]:
    """Triangulación por Ear-Clipping en 2D para polígonos simples CCW (exacta en vértices originales)."""
    n = len(poly)
    if n < 3:
        return []
    if n == 3:
        return [(0, 1, 2)]

    idx = list(range(n))
    tris: list[tuple[int, int, int]] = []

    def cross2(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def pt_in_tri(p: tuple[float, float], a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> bool:
        # Ignorar vértices coincidentes (puentes de huecos comparten coordenadas exactas)
        if (
            (abs(p[0] - a[0]) < 1e-6 and abs(p[1] - a[1]) < 1e-6)
            or (abs(p[0] - b[0]) < 1e-6 and abs(p[1] - b[1]) < 1e-6)
            or (abs(p[0] - c[0]) < 1e-6 and abs(p[1] - c[1]) < 1e-6)
        ):
            return False
        c1 = cross2(a, b, p)
        c2 = cross2(b, c, p)
        c3 = cross2(c, a, p)
        return c1 >= -1e-9 and c2 >= -1e-9 and c3 >= -1e-9

    guard = n * 4 + 50
    while len(idx) > 3 and guard > 0:
        guard -= 1
        ear_found = False
        m = len(idx)
        for i in range(m):
            ia = idx[(i - 1) % m]
            ib = idx[i]
            ic = idx[(i + 1) % m]
            a, b, c = poly[ia], poly[ib], poly[ic]
            if cross2(a, b, c) <= 1e-10:
                continue
            blocked = False
            for j in range(m):
                ij = idx[j]
                if ij in (ia, ib, ic):
                    continue
                if pt_in_tri(poly[ij], a, b, c):
                    blocked = True
                    break
            if not blocked:
                tris.append((ia, ib, ic))
                idx.pop(i)
                ear_found = True
                break
        if not ear_found:
            # Eliminar vértice degenerado (ej. ida y vuelta de puente) si a == c
            removed_deg = False
            for i in range(m):
                ia, ib, ic = idx[(i - 1) % m], idx[i], idx[(i + 1) % m]
                a, c = poly[ia], poly[ic]
                if abs(a[0] - c[0]) < 1e-6 and abs(a[1] - c[1]) < 1e-6:
                    idx.pop(i)
                    removed_deg = True
                    break
            if removed_deg:
                continue
            # Respaldo seguro para vértices casi colineales
            best_i = 0
            best_a = -1e18
            for i in range(m):
                ia, ib, ic = idx[(i - 1) % m], idx[i], idx[(i + 1) % m]
                cr = cross2(poly[ia], poly[ib], poly[ic])
                if cr > best_a:
                    best_a = cr
                    best_i = i
            ia, ib, ic = idx[(best_i - 1) % m], idx[best_i], idx[(best_i + 1) % m]
            if best_a > 1e-12:
                tris.append((ia, ib, ic))
            idx.pop(best_i)

    if len(idx) == 3:
        ia, ib, ic = idx[0], idx[1], idx[2]
        if cross2(poly[ia], poly[ib], poly[ic]) > 1e-12:
            tris.append((ia, ib, ic))
    return tris


def _seg_intersect_strict(
    a1: tuple[float, float],
    a2: tuple[float, float],
    b1: tuple[float, float],
    b2: tuple[float, float],
) -> bool:
    def orient(p: tuple[float, float], q: tuple[float, float], r: tuple[float, float]) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    o1 = orient(a1, a2, b1)
    o2 = orient(a1, a2, b2)
    o3 = orient(b1, b2, a1)
    o4 = orient(b1, b2, a2)
    return (o1 * o2 < -1e-9) and (o3 * o4 < -1e-9)


def _bridge_hole_into_outer(
    outer: list[tuple[float, float]],
    hole: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    """Une un hueco CW a un polígono exterior CCW eligiendo un vértice exterior visible sin cruces."""
    h_idx = max(range(len(hole)), key=lambda i: (hole[i][0], -hole[i][1]))
    hp = hole[h_idx]
    no = len(outer)
    nh = len(hole)

    def bridge_clear(oi: int) -> bool:
        op = outer[oi]
        for k in range(no):
            if k == oi or (k + 1) % no == oi:
                continue
            if _seg_intersect_strict(hp, op, outer[k], outer[(k + 1) % no]):
                return False
        for k in range(nh):
            if k == h_idx or (k + 1) % nh == h_idx:
                continue
            if _seg_intersect_strict(hp, op, hole[k], hole[(k + 1) % nh]):
                return False
        return True

    order = sorted(
        range(no),
        key=lambda i: (0 if outer[i][0] >= hp[0] - 1e-5 else 1, math.hypot(outer[i][0] - hp[0], outer[i][1] - hp[1])),
    )
    best_o = order[0]
    for cand in order:
        if bridge_clear(cand):
            best_o = cand
            break

    h_rot = hole[h_idx:] + hole[:h_idx]
    return outer[: best_o + 1] + h_rot + [hole[h_idx], outer[best_o]] + outer[best_o + 1 :]


def _stitch_segments_to_loops(segments: list[tuple[tuple[float, float], tuple[float, float]]]) -> list[list[tuple[float, float]]]:
    """Ensambla aristas dirigidas 2D (a -> b) en lazos poligonales cerrados."""
    def qkey(p: tuple[float, float]) -> tuple[int, int]:
        return (int(round(p[0] * 1000.0)), int(round(p[1] * 1000.0)))

    adj: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]] = {}
    for a, b in segments:
        ka, kb = qkey(a), qkey(b)
        if ka == kb:
            continue
        adj.setdefault(ka, []).append((a, b))

    loops: list[list[tuple[float, float]]] = []
    while adj:
        start_k = next(iter(adj))
        a0, b0 = adj[start_k].pop()
        if not adj[start_k]:
            del adj[start_k]
        loop = [a0]
        cur_p = b0
        cur_k = qkey(cur_p)
        guard = len(segments) + 5
        while cur_k != start_k and guard > 0:
            guard -= 1
            loop.append(cur_p)
            nxt_list = adj.get(cur_k)
            if not nxt_list:
                break
            _, nxt_p = nxt_list.pop()
            if not nxt_list:
                del adj[cur_k]
            cur_p = nxt_p
            cur_k = qkey(cur_p)
        if len(loop) >= 3 and cur_k == start_k:
            loops.append(loop)
    return loops


def _triangulate_loops_with_holes(
    loops: list[list[tuple[float, float]]],
    extra_holes: list[list[tuple[float, float]]] | None = None,
) -> list[tuple[tuple[float, float], tuple[float, float], tuple[float, float]]]:
    """Triangula múltiples contornos 2D (exteriores CCW + huecos CW) preservando todos los vértices exactos."""
    outers: list[list[tuple[float, float]]] = []
    holes: list[list[tuple[float, float]]] = []
    for lp in loops:
        ar = _polygon_area_2d(lp)
        if abs(ar) < 1e-4:
            continue
        if ar > 0:
            outers.append(lp)
        else:
            holes.append(lp)

    if extra_holes:
        for eh in extra_holes:
            if _polygon_area_2d(eh) > 0:
                eh = list(reversed(eh))
            holes.append(eh)

    # Asociar cada hueco a su contorno exterior contenedor más pequeño
    holes_by_outer: list[list[list[tuple[float, float]]]] = [[] for _ in outers]
    for h in holes:
        hp = h[0]
        containers = [
            (abs(_polygon_area_2d(o)), oi)
            for oi, o in enumerate(outers)
            if _point_in_poly_2d(hp[0], hp[1], o)
        ]
        if containers:
            _, best_oi = min(containers)
            holes_by_outer[best_oi].append(h)

    all_tris: list[tuple[tuple[float, float], tuple[float, float], tuple[float, float]]] = []
    for oi, outer in enumerate(outers):
        merged = list(outer)
        # Ordenar huecos de derecha a izquierda para puenteo limpio sin cruces
        ohs = sorted(holes_by_outer[oi], key=lambda hl: -max(p[0] for p in hl))
        for h in ohs:
            merged = _bridge_hole_into_outer(merged, h)
        for ia, ib, ic in _ear_clip_2d(merged):
            a, b, c = merged[ia], merged[ib], merged[ic]
            if abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 1e-8:
                all_tris.append((a, b, c))
    return all_tris


def _clip_mesh_by_z(
    tris: np.ndarray,
    cids: np.ndarray,
    z_cut: float,
) -> tuple[
    tuple[np.ndarray, np.ndarray],
    tuple[np.ndarray, np.ndarray],
    list[tuple[tuple[float, float], tuple[float, float]]],
]:
    """
    Corta una malla cerrada por el plano Z = z_cut.
    Devuelve ((low_tris, low_cids), (high_tris, high_cids), cut_segments_for_low_cap_ccw).
    """
    low_t: list[np.ndarray] = []
    low_c: list[int] = []
    high_t: list[np.ndarray] = []
    high_c: list[int] = []
    low_cap_segs: list[tuple[tuple[float, float], tuple[float, float]]] = []

    eps = 1e-5
    pts = tris.astype(np.float64)
    # Desplazar infinitesimalmente vértices exactamente sobre el plano para evitar degeneraciones
    z_vals = pts[:, :, 2]
    on_plane = np.abs(z_vals - z_cut) < eps
    if np.any(on_plane):
        pts = pts.copy()
        pts[:, :, 2] = np.where(on_plane, z_cut + eps * 2.0, z_vals)

    def interp(p1: np.ndarray, p2: np.ndarray) -> np.ndarray:
        t = (z_cut - p1[2]) / (p2[2] - p1[2])
        res = p1 + t * (p2 - p1)
        res[2] = z_cut
        return res

    for idx in range(len(pts)):
        tri = pts[idx]
        cid = int(cids[idx])
        below = tri[:, 2] < z_cut
        nb = int(below.sum())
        if nb == 3:
            low_t.append(tri)
            low_c.append(cid)
        elif nb == 0:
            high_t.append(tri)
            high_c.append(cid)
        elif nb == 1:
            # 1 vértice abajo (v0), 2 arriba (v1, v2) preservando orientación cíclica
            i0 = int(np.where(below)[0][0])
            v0, v1, v2 = tri[i0], tri[(i0 + 1) % 3], tri[(i0 + 2) % 3]
            p01 = interp(v0, v1)
            p02 = interp(v0, v2)
            # Parte baja: (v0, p01, p02) -> arista en plano: p01 -> p02; tapa baja requiere dirección opuesta p02 -> p01
            low_t.append(np.array([v0, p01, p02]))
            low_c.append(cid)
            low_cap_segs.append(((float(p02[0]), float(p02[1])), (float(p01[0]), float(p01[1]))))
            # Parte alta: (p01, v1, v2) y (p01, v2, p02)
            high_t.append(np.array([p01, v1, v2]))
            high_c.append(cid)
            high_t.append(np.array([p01, v2, p02]))
            high_c.append(cid)
        else:
            # 2 vértices abajo (v1, v2), 1 arriba (v0)
            i0 = int(np.where(~below)[0][0])
            v0, v1, v2 = tri[i0], tri[(i0 + 1) % 3], tri[(i0 + 2) % 3]
            p01 = interp(v0, v1)
            p02 = interp(v0, v2)
            # Parte alta: (v0, p01, p02)
            high_t.append(np.array([v0, p01, p02]))
            high_c.append(cid)
            # Parte baja: (p01, v1, v2) y (p01, v2, p02) -> arista en plano: p02 -> p01; tapa baja: p01 -> p02
            low_t.append(np.array([p01, v1, v2]))
            low_c.append(cid)
            low_t.append(np.array([p01, v2, p02]))
            low_c.append(cid)
            low_cap_segs.append(((float(p01[0]), float(p01[1])), (float(p02[0]), float(p02[1]))))

    lt = np.array(low_t, dtype=np.float32) if low_t else np.zeros((0, 3, 3), dtype=np.float32)
    lc = np.array(low_c, dtype=np.uint8) if low_c else np.zeros((0,), dtype=np.uint8)
    ht = np.array(high_t, dtype=np.float32) if high_t else np.zeros((0, 3, 3), dtype=np.float32)
    hc = np.array(high_c, dtype=np.uint8) if high_c else np.zeros((0,), dtype=np.uint8)
    return (lt, lc), (ht, hc), low_cap_segs


def _find_peg_centers(
    loops: list[list[tuple[float, float]]],
    min_clearance_r: float,
) -> list[tuple[float, float]]:
    """Encuentra 1 o 2 puntos interiores seguros en la sección de corte para pines de encaje."""
    outers = [lp for lp in loops if _polygon_area_2d(lp) > 0]
    holes = [lp for lp in loops if _polygon_area_2d(lp) < 0]
    if not outers:
        return []
    main_outer = max(outers, key=lambda lp: _polygon_area_2d(lp))
    xs = [p[0] for p in main_outer]
    ys = [p[1] for p in main_outer]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)

    cands: list[tuple[float, float]] = []
    for gx in np.linspace(x0, x1, 15):
        for gy in np.linspace(y0, y1, 15):
            px, py = float(gx), float(gy)
            if not _point_in_poly_2d(px, py, main_outer):
                continue
            if any(_point_in_poly_2d(px, py, h) for h in holes):
                continue
            d_edge = _dist_point_to_poly_edges(px, py, main_outer)
            for h in holes:
                d_edge = min(d_edge, _dist_point_to_poly_edges(px, py, h))
            if d_edge >= min_clearance_r:
                cands.append((px, py))

    if not cands:
        return []
    if len(cands) == 1:
        return [cands[0]]

    # Elegir los 2 candidatos más alejados entre sí (estabilidad rotacional perfecta!)
    best_pair = (cands[0], cands[0])
    best_d = -1.0
    for i in range(len(cands)):
        for j in range(i + 1, len(cands)):
            d = math.hypot(cands[i][0] - cands[j][0], cands[i][1] - cands[j][1])
            if d > best_d:
                best_d = d
                best_pair = (cands[i], cands[j])
    if best_d < min_clearance_r * 2.4:
        # Espacio estrecho -> 1 solo pin centrado
        cx = sum(p[0] for p in cands) / len(cands)
        cy = sum(p[1] for p in cands) / len(cands)
        return [(cx, cy)]
    return [best_pair[0], best_pair[1]]


def _make_circle_2d(cx: float, cy: float, r: float, n: int = 16, cw: bool = True) -> list[tuple[float, float]]:
    angs = np.linspace(0.0, 2.0 * math.pi, n, endpoint=False)
    if cw:
        angs = angs[::-1]
    return [(cx + r * math.cos(float(a)), cy + r * math.sin(float(a))) for a in angs]


def _make_cylinder_feature_tris(
    circle_cw: list[tuple[float, float]],
    cx: float,
    cy: float,
    z_base: float,
    z_tip: float,
    outward_normal_sign: int,
    slot: int = 1,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Genera las paredes laterales + tapa extrema de un pin saliente o hueco entrante
    conectando EXACTAMENTE con el anillo `circle_cw` cortado en la tapa (0 bordes rotos!).
    - Si outward_normal_sign == +1 (pin hacia +Z sobre tapa +Z): z_tip > z_base.
    - Si outward_normal_sign == -1 (hueco hacia +Z dentro de parte alta sobre tapa -Z): z_tip > z_base.
    """
    n = len(circle_cw)
    tris: list[list[list[float]]] = []
    # Para una tapa con normal +Z (parte baja): el borde del hueco CW va en sentido horario visto desde +Z,
    # así que la pared del pin que sube de z_base a z_tip necesita arista base inversa (b -> a) para 2-manifold!
    # Para una tapa con normal -Z (parte alta): el borde del hueco en la tapa invertida va al revés.
    for i in range(n):
        ax, ay = circle_cw[i]
        bx, by = circle_cw[(i + 1) % n]
        a0, b0 = [ax, ay, z_base], [bx, by, z_base]
        a1, b1 = [ax, ay, z_tip], [bx, by, z_tip]
        tip_c = [cx, cy, z_tip]
        if outward_normal_sign > 0:
            # Pin saliendo hacia +Z (normal lateral hacia afuera, normal punta hacia +Z)
            tris.append([b0, a0, a1])
            tris.append([b0, a1, b1])
            tris.append([tip_c, b1, a1])
        else:
            # Hueco entrando hacia +Z en parte alta (normal lateral hacia adentro, normal fondo hacia -Z)
            tris.append([a0, b0, b1])
            tris.append([a0, b1, a1])
            tris.append([tip_c, a1, b1])

    arr = np.array(tris, dtype=np.float32)
    return arr, np.full(len(arr), slot, dtype=np.uint8)


def split_model_with_pegs(
    model: LoadedModel,
    axis: str = "z",
    ratio: float = 0.5,
    add_pegs: bool = True,
    peg_diam_mm: float = 5.0,
    clearance_mm: float = 0.35,
    output_mode: str = "both_side_by_side",
    piece_id: str = "piece_1",
) -> dict[str, Any]:
    """
    Corta cualquier modelo 3D en 2 mitades cerradas (Part A + Part B) a lo largo de X, Y o Z,
    opcionalmente añade pines de encaje integrados en A y huecos calibrados en B (100% 2-manifold!),
    y devuelve el LoadedModel listo para cargar e imprimir.
    """
    piece = next((p for p in model.pieces if p.piece_id == piece_id), model.pieces[0])
    tris = piece.triangles.copy()
    cids = piece.tri_color_ids.copy()
    pal = list(model.palette_hex) if model.palette_hex else ["#FF5D8F"]
    ax = axis.lower() if axis.lower() in ("x", "y", "z") else "z"
    frac = max(0.18, min(0.82, float(ratio)))

    # Rotar temporalmente para cortar siempre sobre Z y luego des-rotar
    if ax == "x":
        rot = np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]], dtype=np.float64)
    elif ax == "y":
        rot = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], dtype=np.float64)
    else:
        rot = np.eye(3, dtype=np.float64)

    pts_r = (tris.astype(np.float64) @ rot.T).astype(np.float32)
    z_min = float(pts_r[:, :, 2].min())
    z_max = float(pts_r[:, :, 2].max())
    span = z_max - z_min
    if span < 4.0:
        raise ValueError("El modelo es demasiado delgado en ese eje para dividirlo.")
    z_cut = z_min + span * frac

    (low_t, low_c), (high_t, high_c), cap_segs = _clip_mesh_by_z(pts_r, cids, z_cut)
    loops = _stitch_segments_to_loops(cap_segs)

    # Buscar posiciones seguras para pines/huecos de encaje
    peg_r = max(1.6, min(4.5, float(peg_diam_mm) * 0.5))
    sock_r = peg_r + max(0.2, min(0.6, float(clearance_mm)))
    peg_h = min(5.5, max(2.8, span * 0.16))
    sock_d = peg_h + 0.6

    peg_centers: list[tuple[float, float]] = []
    if add_pegs and loops and (z_max - z_cut) > (sock_d + 1.5) and (z_cut - z_min) > 2.5:
        peg_centers = _find_peg_centers(loops, min_clearance_r=sock_r + 1.4)

    # Tapa de Parte A (normal +Z) + pines salientes hacia +Z
    pin_holes_a = [_make_circle_2d(cx, cy, peg_r, n=16, cw=True) for cx, cy in peg_centers]
    cap_a_2d = _triangulate_loops_with_holes(loops, extra_holes=pin_holes_a)
    cap_a_tris = np.array(
        [[[a[0], a[1], z_cut], [b[0], b[1], z_cut], [c[0], c[1], z_cut]] for a, b, c in cap_a_2d],
        dtype=np.float32,
    ) if cap_a_2d else np.zeros((0, 3, 3), dtype=np.float32)
    main_slot = int(low_c[0]) if len(low_c) else 1

    part_a_chunks = [(low_t, low_c), (cap_a_tris, np.full(len(cap_a_tris), main_slot, dtype=np.uint8))]
    for (cx, cy), circ in zip(peg_centers, pin_holes_a):
        pt, pc = _make_cylinder_feature_tris(circ, cx, cy, z_cut, z_cut + peg_h, +1, slot=main_slot)
        part_a_chunks.append((pt, pc))

    # Tapa de Parte B (normal -Z) + huecos entrantes hacia +Z dentro de B
    sock_holes_b = [_make_circle_2d(cx, cy, sock_r, n=16, cw=True) for cx, cy in peg_centers]
    cap_b_2d = _triangulate_loops_with_holes(loops, extra_holes=sock_holes_b)
    # Invertir winding (a, c, b) para normal -Z mirando hacia abajo
    cap_b_tris = np.array(
        [[[a[0], a[1], z_cut], [c[0], c[1], z_cut], [b[0], b[1], z_cut]] for a, b, c in cap_b_2d],
        dtype=np.float32,
    ) if cap_b_2d else np.zeros((0, 3, 3), dtype=np.float32)
    b_slot = int(high_c[0]) if len(high_c) else 1

    part_b_chunks = [(high_t, high_c), (cap_b_tris, np.full(len(cap_b_tris), b_slot, dtype=np.uint8))]
    for (cx, cy), circ in zip(peg_centers, sock_holes_b):
        st, sc = _make_cylinder_feature_tris(circ, cx, cy, z_cut, z_cut + sock_d, -1, slot=b_slot)
        part_b_chunks.append((st, sc))

    ta = np.concatenate([x[0] for x in part_a_chunks if len(x[0])], axis=0)
    ca = np.concatenate([x[1] for x in part_a_chunks if len(x[0])], axis=0)
    tb = np.concatenate([x[0] for x in part_b_chunks if len(x[0])], axis=0)
    cb = np.concatenate([x[1] for x in part_b_chunks if len(x[0])], axis=0)

    # Des-rotar al espacio original si se cortó en X o Y (y apoyar ambas mitades planas en la cama)
    inv_rot = rot.T
    ta = (ta.astype(np.float64) @ inv_rot.T).astype(np.float32)
    tb = (tb.astype(np.float64) @ inv_rot.T).astype(np.float32)

    # Si cortamos horizontalmente en Z, ambas mitades YA están listas para imprimir planas:
    # Parte A apoya su base original (pines hacia arriba); Parte B apoya su cara plana de corte en Z=0!
    if output_mode == "part_a":
        final_t, final_c = ta, ca
        tag = "PartA"
    elif output_mode == "part_b":
        final_t, final_c = tb, cb
        tag = "PartB"
    else:
        # Colocar lado a lado con 8 mm de separación, ambas apoyadas en Z=0
        ta_g = ta.copy()
        ta_g[:, :, 2] -= float(ta_g[:, :, 2].min())
        tb_g = tb.copy()
        tb_g[:, :, 2] -= float(tb_g[:, :, 2].min())
        a_max_x = float(ta_g[:, :, 0].max())
        b_min_x = float(tb_g[:, :, 0].min())
        tb_g[:, :, 0] += (a_max_x - b_min_x) + 8.0
        final_t = np.concatenate([ta_g, tb_g], axis=0)
        final_c = np.concatenate([ca, cb], axis=0)
        tag = "SplitAB"

    thumb = _render_3d_preview_thumb(final_t, final_c, pal)
    saved = _save_adv(
        f"{model.display_name}_{tag}_{ax.upper()}",
        f"{model.display_name} ({tag} · {len(peg_centers)} pegs)",
        final_t,
        final_c,
        pal,
        thumb,
        creator_kind="pro_split",
    )
    return {
        "model": saved,
        "pegs_added": len(peg_centers),
        "axis": ax,
        "ratio": frac,
        "output_mode": output_mode,
    }


# =============================================================================
# 3. PLATO INTELIGENTE MULTI-OBJETO (AUTO-PACKING EN UNA SOLA CAMA)
# =============================================================================


def build_smart_plate(
    items: list[dict[str, Any]],
    printer_id: str = "snapmaker_u1",
    gap_mm: float = 6.0,
) -> dict[str, Any]:
    """
    Carga múltiples archivos .3mf / .stl, los empaqueta automáticamente en la cama de la impresora
    elegida (probando rotación 0°/90°), unifica sus colores en 1..4 carretes y genera un solo .3mf.
    """
    if not items:
        raise ValueError("Agrega al menos 2 modelos para armar un Plato Inteligente.")

    bed_info = PRINTER_BEDS.get(printer_id, PRINTER_BEDS["snapmaker_u1"])
    max_w, max_d, max_h = [float(x) for x in bed_info["safe_mm"]]

    loaded_entries: list[dict[str, Any]] = []
    unified_palette: list[str] = []

    def map_hex_to_slot(hx: str) -> int:
        c = _normalize_hex_color(hx)
        if c in unified_palette:
            return unified_palette.index(c) + 1
        if len(unified_palette) < 4:
            unified_palette.append(c)
            return len(unified_palette)
        # Emparejar al color más cercano de los 4 carretes
        def rgb(h: str) -> tuple[int, int, int]:
            s = h.lstrip("#")
            return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)
        r0, g0, b0 = rgb(c)
        best_i = min(
            range(len(unified_palette)),
            key=lambda idx: sum((a - b) ** 2 for a, b in zip((r0, g0, b0), rgb(unified_palette[idx]))),
        )
        return best_i + 1

    for raw in items[:10]:
        fpath = pathlib.Path(str(raw.get("path", "")))
        if not fpath.exists():
            continue
        scale_pct = max(25.0, min(200.0, float(raw.get("scale_pct", 100.0))))
        copies = max(1, min(4, int(raw.get("copies", 1))))
        m = load_model_file(fpath)
        piece = m.pieces[0]
        tris = piece.triangles.copy() * np.float32(scale_pct / 100.0)
        # Centrar en origen y apoyar en Z=0
        mn = tris.min(axis=(0, 1))
        mx = tris.max(axis=(0, 1))
        tris[:, :, 0] -= (mn[0] + mx[0]) * 0.5
        tris[:, :, 1] -= (mn[1] + mx[1]) * 0.5
        tris[:, :, 2] -= mn[2]

        # Limitar si un objeto individual supera la cama
        sz = tris.max(axis=(0, 1)) - tris.min(axis=(0, 1))
        fit_factor = min(
            1.0,
            (max_w * 0.92) / max(float(sz[0]), 0.1),
            (max_d * 0.92) / max(float(sz[1]), 0.1),
            (max_h * 0.95) / max(float(sz[2]), 0.1),
        )
        if fit_factor < 1.0:
            tris *= np.float32(fit_factor)

        # Mapear colores originales al esquema unificado 1..4
        orig_pal = m.palette_hex or ["#FF5D8F"]
        lut = np.ones(32, dtype=np.uint8)
        for sl in range(1, 32):
            hx = orig_pal[(sl - 1) % len(orig_pal)]
            lut[sl] = map_hex_to_slot(hx)
        mapped_cids = lut[np.clip(piece.tri_color_ids, 1, 31)]

        sz2 = tris.max(axis=(0, 1)) - tris.min(axis=(0, 1))
        for ci in range(copies):
            loaded_entries.append(
                {
                    "name": m.display_name,
                    "tris": tris.copy(),
                    "cids": mapped_cids.copy(),
                    "w": float(sz2[0]),
                    "d": float(sz2[1]),
                    "h": float(sz2[2]),
                }
            )

    if not loaded_entries:
        raise ValueError("No se encontraron archivos válidos para el Plato Inteligente.")
    if not unified_palette:
        unified_palette = ["#FF5D8F"]

    # Empaquetado 2D por estantes (Shelf Bin-Packing ordenando de mayor a menor profundidad/área)
    loaded_entries.sort(key=lambda e: -(max(e["w"], e["d"]) * min(e["w"], e["d"])))
    gap = max(3.0, min(15.0, float(gap_mm)))

    placed: list[dict[str, Any]] = []
    skipped: list[str] = []
    cursor_x = 0.0
    cursor_y = 0.0
    row_h = 0.0

    for ent in loaded_entries:
        w, d = ent["w"], ent["d"]
        rot90 = False
        # Intentar orientación que mejor quepa en la fila actual
        fits_normal = (cursor_x + w <= max_w) and (cursor_y + max(row_h, d) <= max_d)
        fits_rot = (cursor_x + d <= max_w) and (cursor_y + max(row_h, w) <= max_d)

        if fits_normal and fits_rot:
            # Preferir la orientación que minimiza la altura de fila
            if w < d and (cursor_x + d <= max_w):
                rot90 = True
        elif fits_rot and not fits_normal:
            rot90 = True
        elif not fits_normal and not fits_rot:
            # Saltar a la siguiente fila
            cursor_x = 0.0
            cursor_y += row_h + gap
            row_h = 0.0
            if (w <= max_w) and (cursor_y + d <= max_d):
                rot90 = False
            elif (d <= max_w) and (cursor_y + w <= max_d):
                rot90 = True
            else:
                skipped.append(ent["name"])
                continue

        t = ent["tris"].copy()
        if rot90:
            # Rotar 90° en Z: (x, y) -> (-y, x)
            tx = -t[:, :, 1].copy()
            ty = t[:, :, 0].copy()
            t[:, :, 0] = tx
            t[:, :, 1] = ty
            pw, pd = d, w
        else:
            pw, pd = w, d

        # Posicionar esquina inferior izquierda en (cursor_x, cursor_y)
        mn = t.min(axis=(0, 1))
        t[:, :, 0] += cursor_x - mn[0]
        t[:, :, 1] += cursor_y - mn[1]
        t[:, :, 2] -= mn[2]

        placed.append(
            {
                "name": ent["name"],
                "tris": t,
                "cids": ent["cids"],
                "x_mm": round(cursor_x + pw * 0.5, 1),
                "y_mm": round(cursor_y + pd * 0.5, 1),
                "w_mm": round(pw, 1),
                "d_mm": round(pd, 1),
                "rotated_90": rot90,
            }
        )
        cursor_x += pw + gap
        row_h = max(row_h, pd)

    if not placed:
        raise ValueError("Ningún modelo cupo en la cama seleccionada. Prueba con la Snapmaker U1 (27 cm) o escala más pequeña.")

    all_t = np.concatenate([p["tris"] for p in placed], axis=0)
    all_c = np.concatenate([p["cids"] for p in placed], axis=0)
    thumb = _render_3d_preview_thumb(all_t, all_c, unified_palette)
    names_short = "_".join(p["name"][:8] for p in placed[:3])
    saved = _save_adv(
        f"SmartPlate_{len(placed)}pcs_{names_short}",
        f"Smart Plate ({len(placed)} items)",
        all_t,
        all_c,
        unified_palette,
        thumb,
        creator_kind="pro_plate",
    )

    return {
        "model": saved,
        "placed_count": len(placed),
        "skipped": skipped,
        "placements": [
            {k: v for k, v in p.items() if k not in ("tris", "cids")} for p in placed
        ],
    }


# =============================================================================
# 4. INYECTOR DE PAUSA POR CAPA / CAMBIO DE COLOR (M600 / M25 / PAUSE)
# =============================================================================


_Z_COMMENT_RE = re.compile(r"^\s*;\s*Z\s*:\s*([0-9]+(?:\.[0-9]+)?)", re.IGNORECASE)
_G_MOVE_Z_RE = re.compile(r"^\s*G[01]\b[^;]*\bZ([0-9]+(?:\.[0-9]+)?)", re.IGNORECASE)


def inject_layer_pauses_into_gcode(
    gcode_path: pathlib.Path,
    pause_heights_mm: list[float],
    printer_id: str = "polaroid",
    pause_mode: str = "color_change",
) -> list[dict[str, Any]]:
    """
    Inyecta pausas reales en el G-code generado por OrcaSlicer en las alturas Z solicitadas:
    - En Polaroid PlaySmart (Marlin / OctoPrint): usa M600 (cambio de color) o M25 + aparcado seguro (imán).
    - En Snapmaker U1 (Klipper / Moonraker): usa PAUSE + M117 amigable (nativo de Klipper).
    Devuelve la lista de pausas efectivamente inyectadas con su altura real y número de capa.
    """
    targets = sorted({round(float(z), 2) for z in pause_heights_mm if 0.3 <= float(z) <= 250.0})
    if not targets:
        return []

    lines = gcode_path.read_text(encoding="utf-8", errors="replace").splitlines(keepends=True)
    injected: list[dict[str, Any]] = []
    remaining = list(targets)
    layer_num = 0
    out_lines: list[str] = []
    in_body = False

    def make_pause_block(z_actual: float, lnum: int) -> str:
        if printer_id == "snapmaker_u1":
            if pause_mode == "magnet_pause":
                return (
                    f"; === MiaSlicer Pro: MAGNET PAUSE at Z={z_actual:.2f}mm (Layer {lnum}) ===\n"
                    f"M117 Insert magnets now (Z={z_actual:.1f}mm)\n"
                    f"PAUSE\n"
                    f"; === End MiaSlicer Pause ===\n"
                )
            return (
                f"; === MiaSlicer Pro: FILAMENT CHANGE PAUSE at Z={z_actual:.2f}mm (Layer {lnum}) ===\n"
                f"M117 Swap filament now (Z={z_actual:.1f}mm)\n"
                f"PAUSE\n"
                f"; === End MiaSlicer Pause ===\n"
            )
        # Polaroid PlaySmart (Marlin via OctoPrint bridge)
        if pause_mode == "magnet_pause":
            z_lift = round(z_actual + 10.0, 2)
            return (
                f"; === MiaSlicer Pro: MAGNET PAUSE at Z={z_actual:.2f}mm (Layer {lnum}) ===\n"
                f"M117 Insert magnets now!\n"
                f"G91 ; relative\n"
                f"G1 E-2.5 F1800 ; tiny retract\n"
                f"G90 ; absolute\n"
                f"G1 Z{z_lift:.2f} F900 ; lift head safely\n"
                f"G1 X10 Y10 F3000 ; park out of the way\n"
                f"M25 ; pause SD/OctoPrint job\n"
                f"G1 Z{z_actual:.2f} F900 ; return to print height\n"
                f"G91\n"
                f"G1 E2.5 F1800\n"
                f"G90\n"
                f"; === End MiaSlicer Pause ===\n"
            )
        return (
            f"; === MiaSlicer Pro: COLOR CHANGE (M600) at Z={z_actual:.2f}mm (Layer {lnum}) ===\n"
            f"M117 Change Filament Color!\n"
            f"M600 X10 Y10 Z10 E-4 ; filament change pause\n"
            f"; === End MiaSlicer Pause ===\n"
        )

    for line in lines:
        s = line.strip()
        if s.startswith(";LAYER_CHANGE") or s.startswith("; CHANGE_LAYER"):
            layer_num += 1
            in_body = True
        z_hit: float | None = None
        mz = _Z_COMMENT_RE.match(s)
        if mz:
            z_hit = float(mz.group(1))
            in_body = True
        elif in_body and remaining:
            mg = _G_MOVE_Z_RE.match(s)
            if mg:
                z_hit = float(mg.group(1))

        if z_hit is not None and remaining and z_hit >= remaining[0] - 0.05:
            req_z = remaining.pop(0)
            out_lines.append(make_pause_block(z_hit, max(1, layer_num)))
            injected.append(
                {
                    "requested_z_mm": req_z,
                    "actual_z_mm": round(z_hit, 2),
                    "layer": max(1, layer_num),
                    "mode": pause_mode,
                    "command": "PAUSE" if printer_id == "snapmaker_u1" else ("M25" if pause_mode == "magnet_pause" else "M600"),
                }
            )
        out_lines.append(line)

    if injected:
        gcode_path.write_text("".join(out_lines), encoding="utf-8")
    return injected

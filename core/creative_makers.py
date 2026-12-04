"""
Motor creativo 3D de MiaSlicer ("Magic 3D Creator Studio").

Genera mallas 3D 100% cerradas (2-manifold exacto, sin caras internas ni soportes)
y archivos .3mf multicolor (1 a 4 colores compatibles con Polaroid PlaySmart y Snapmaker U1)
para 12 creadores interactivos:
  1. Keychain Pro (10 formas + íconos + hasta 4 colores)
  2. Magic Doodle -> 3D (dibujo libre a mano alzada en 4 colores: llavero / imán / plano / con base)
  3. Pixel Art 3D (cuadrícula 12x12 o 16x16 en 4 colores + plantillas)
  4. Cookie & Play-Doh Cutters (8 formas o silueta dibujada + sellito interior opcional)
  5. Custom Bookmarks (separadores delgados con clip opcional para sujetar hojas)
  6. Door & Desk Signs (letrero para puerta con hoyitos o letrero de escritorio con base)
  7. Pencil Toppers (adorno 1 pieza con clip flexible integrado para lápices)
  8. School Ruler & Stencils (regla de 10 cm o 15 cm con nombre y figuritas caladas para calcar)
  9. 3D Stamps (sellos de texto o imagen PNG/JPG con espejo automático + mango encajable)
 10. Friendship Bracelet Letter Beads (cuentas con letras y túnel horizontal para hilo)
 11. Award Medals & 4-Color Coasters (medallas con ranura para listón y portavasos multicolor)
 12. Shoe Charms / Crocs Jibbitz (dije multicolor + botón encajable sin soportes)
"""

from __future__ import annotations

import base64
import io
import json
import math
import pathlib
import re
import zipfile
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from core.mesh_loader import LoadedModel, PieceMesh, _center_and_ground, _normalize_hex_color

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
CREATIONS_DIR = ROOT_DIR / "workspace" / "creations"
KEYCHAINS_DIR = ROOT_DIR / "workspace" / "keychains"

FONT_CANDIDATES = [
    pathlib.Path(r"C:\Windows\Fonts\comicbd.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\segoeuib.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\arialbd.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\calibrib.ttf"),
]

EXT_TO_PAINT_CODE: dict[int, str] = {
    1: "4",
    2: "8",
    3: "0C",
    4: "1C",
}

CONTENT_TYPES_XML = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="config" ContentType="text/plain"/>
</Types>
"""

RELS_XML = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
"""


# ==============================================================================
# Utilidades de texto, fuentes, colores y morfología 2D
# ==============================================================================


def sanitize_text(raw: str, max_len: int = 12, default: str = "MIA") -> str:
    cleaned = re.sub(r"[^0-9A-Za-zÁÉÍÓÚáéíóúÑñÜü #&!.'\-]", "", (raw or "")).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        return default
    return cleaned[:max_len].strip() or default


def _load_bold_font(px_size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    size = max(10, int(px_size))
    for fp in FONT_CANDIDATES:
        if fp.exists():
            try:
                return ImageFont.truetype(str(fp), size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _hex_to_rgba(hex_str: str, alpha: int = 255) -> tuple[int, int, int, int]:
    s = _normalize_hex_color(hex_str).lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)


def _disk_offsets(radius_px: int) -> list[tuple[int, int]]:
    r = max(1, int(radius_px))
    r2 = r * r
    return [
        (dr, dc)
        for dr in range(-r, r + 1)
        for dc in range(-r, r + 1)
        if dr * dr + dc * dc <= r2
    ]


def _dilate_disk(mask: np.ndarray, radius_px: int) -> np.ndarray:
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    pad = int(radius_px)
    padded = np.pad(mask, pad, mode="constant", constant_values=False)
    out = np.zeros_like(mask, dtype=bool)
    for dr, dc in _disk_offsets(pad):
        out |= padded[pad + dr : pad + dr + h, pad + dc : pad + dc + w]
    return out


def _erode_disk(mask: np.ndarray, radius_px: int) -> np.ndarray:
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    pad = int(radius_px)
    padded = np.pad(mask, pad, mode="constant", constant_values=False)
    out = np.ones_like(mask, dtype=bool)
    for dr, dc in _disk_offsets(pad):
        out &= padded[pad + dr : pad + dr + h, pad + dc : pad + dc + w]
    return out


def _erode_square(mask: np.ndarray, radius_px: int) -> np.ndarray:
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    pad = int(radius_px)
    padded = np.pad(mask, pad, mode="constant", constant_values=False)
    out = np.ones_like(mask, dtype=bool)
    for dr in range(-pad, pad + 1):
        for dc in range(-pad, pad + 1):
            out &= padded[pad + dr : pad + dr + h, pad + dc : pad + dc + w]
    return out


def _fix_saddles(mask: np.ndarray) -> np.ndarray:
    m = mask.copy()
    for _ in range(4):
        s1 = m[:-1, :-1] & (~m[:-1, 1:]) & (~m[1:, :-1]) & m[1:, 1:]
        s2 = (~m[:-1, :-1]) & m[:-1, 1:] & m[1:, :-1] & (~m[1:, 1:])
        if not (s1.any() or s2.any()):
            break
        m[:-1, 1:] |= s1
        m[:-1, :-1] |= s2
    return m


def _pad_clear_border(mask: np.ndarray, margin: int = 2) -> np.ndarray:
    m = mask.copy()
    if margin > 0:
        m[:margin, :] = False
        m[-margin:, :] = False
        m[:, :margin] = False
        m[:, -margin:] = False
    return _fix_saddles(m)


def _smooth_mask_boundary(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    orig_vx: np.ndarray,
    orig_vy: np.ndarray,
    px_mm: float,
    passes: int = 2,
) -> None:
    h, w = mask.shape
    h_edge = mask[:-1, :] ^ mask[1:, :]
    v_edge = mask[:, :-1] ^ mask[:, 1:]
    max_shift = 0.34 * px_mm
    alpha = 0.34

    for _ in range(passes):
        sum_x = np.zeros_like(vx)
        sum_y = np.zeros_like(vy)
        deg = np.zeros_like(vx)

        sum_x[1:h, :w] += np.where(h_edge, vx[1:h, 1 : w + 1], 0.0)
        sum_y[1:h, :w] += np.where(h_edge, vy[1:h, 1 : w + 1], 0.0)
        deg[1:h, :w] += h_edge

        sum_x[1:h, 1 : w + 1] += np.where(h_edge, vx[1:h, :w], 0.0)
        sum_y[1:h, 1 : w + 1] += np.where(h_edge, vy[1:h, :w], 0.0)
        deg[1:h, 1 : w + 1] += h_edge

        sum_x[:h, 1:w] += np.where(v_edge, vx[1 : h + 1, 1:w], 0.0)
        sum_y[:h, 1:w] += np.where(v_edge, vy[1 : h + 1, 1:w], 0.0)
        deg[:h, 1:w] += v_edge

        sum_x[1 : h + 1, 1:w] += np.where(v_edge, vx[:h, 1:w], 0.0)
        sum_y[1 : h + 1, 1:w] += np.where(v_edge, vy[:h, 1:w], 0.0)
        deg[1 : h + 1, 1:w] += v_edge

        active = deg > 0
        avg_x = np.where(active, sum_x / np.where(active, deg, 1.0), vx)
        avg_y = np.where(active, sum_y / np.where(active, deg, 1.0), vy)

        vx[:] = np.clip(vx + alpha * (avg_x - vx), orig_vx - max_shift, orig_vx + max_shift)
        vy[:] = np.clip(vy + alpha * (avg_y - vy), orig_vy - max_shift, orig_vy + max_shift)


# ==============================================================================
# Extrusor exacto 2-manifold por pila de capas Z (1..4 colores por píxel)
# ==============================================================================


def _emit_cap_tris_colored(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    z_val: float,
    upward: bool,
    color_grid: np.ndarray | int,
) -> tuple[np.ndarray, np.ndarray]:
    rs, cs = np.nonzero(mask)
    n = len(rs)
    if n == 0:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)

    z = np.full(n, z_val, dtype=np.float32)
    tl = np.stack([vx[rs, cs], vy[rs, cs], z], axis=1)
    tr = np.stack([vx[rs, cs + 1], vy[rs, cs + 1], z], axis=1)
    bl = np.stack([vx[rs + 1, cs], vy[rs + 1, cs], z], axis=1)
    br = np.stack([vx[rs + 1, cs + 1], vy[rs + 1, cs + 1], z], axis=1)

    if upward:
        t1 = np.stack([bl, br, tr], axis=1)
        t2 = np.stack([bl, tr, tl], axis=1)
    else:
        t1 = np.stack([bl, tr, br], axis=1)
        t2 = np.stack([bl, tl, tr], axis=1)

    tris = np.concatenate([t1, t2], axis=0).astype(np.float32)
    if isinstance(color_grid, int):
        cols = np.full(len(tris), color_grid, dtype=np.uint8)
    else:
        c = color_grid[rs, cs].astype(np.uint8)
        cols = np.concatenate([c, c], axis=0)
    return tris, cols


def _emit_wall_quads_colored(
    p0x: np.ndarray,
    p0y: np.ndarray,
    p1x: np.ndarray,
    p1y: np.ndarray,
    z_lo: float,
    z_hi: float,
    cell_colors: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    n = len(p0x)
    if n == 0:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)
    zlo = np.full(n, z_lo, dtype=np.float32)
    zhi = np.full(n, z_hi, dtype=np.float32)

    a = np.stack([p0x, p0y, zlo], axis=1)
    b = np.stack([p1x, p1y, zlo], axis=1)
    c = np.stack([p1x, p1y, zhi], axis=1)
    d = np.stack([p0x, p0y, zhi], axis=1)

    t1 = np.stack([a, b, c], axis=1)
    t2 = np.stack([a, c, d], axis=1)
    tris = np.concatenate([t1, t2], axis=0).astype(np.float32)
    cols = np.concatenate([cell_colors, cell_colors], axis=0).astype(np.uint8)
    return tris, cols


def _emit_perimeter_walls_colored(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    z_lo: float,
    z_hi: float,
    color_grid: np.ndarray | int,
) -> tuple[np.ndarray, np.ndarray]:
    h, w = mask.shape
    cgrid = (
        np.full((h, w), int(color_grid), dtype=np.uint8)
        if isinstance(color_grid, int)
        else color_grid.astype(np.uint8)
    )
    t_chunks: list[np.ndarray] = []
    c_chunks: list[np.ndarray] = []

    # Pad 1 pixel around mask so cells on the very border still close cleanly
    padded = np.pad(mask, 1, mode="constant", constant_values=False)

    # Right (+X): cell (r, c) solid, (r, c+1) empty -> BR -> TR
    rr, cr = np.nonzero(mask & (~padded[1 : h + 1, 2 : w + 2]))
    if len(rr):
        t, c = _emit_wall_quads_colored(
            vx[rr + 1, cr + 1], vy[rr + 1, cr + 1],
            vx[rr, cr + 1], vy[rr, cr + 1],
            z_lo, z_hi, cgrid[rr, cr],
        )
        t_chunks.append(t)
        c_chunks.append(c)

    # Left (-X): cell (r, c) solid, (r, c-1) empty -> TL -> BL
    rl, cl = np.nonzero(mask & (~padded[1 : h + 1, 0:w]))
    if len(rl):
        t, c = _emit_wall_quads_colored(
            vx[rl, cl], vy[rl, cl],
            vx[rl + 1, cl], vy[rl + 1, cl],
            z_lo, z_hi, cgrid[rl, cl],
        )
        t_chunks.append(t)
        c_chunks.append(c)

    # North (+Y): cell (r, c) solid, (r-1, c) empty -> TR -> TL
    rn, cn = np.nonzero(mask & (~padded[0:h, 1 : w + 1]))
    if len(rn):
        t, c = _emit_wall_quads_colored(
            vx[rn, cn + 1], vy[rn, cn + 1],
            vx[rn, cn], vy[rn, cn],
            z_lo, z_hi, cgrid[rn, cn],
        )
        t_chunks.append(t)
        c_chunks.append(c)

    # South (-Y): cell (r, c) solid, (r+1, c) empty -> BL -> BR
    rs, cs = np.nonzero(mask & (~padded[2 : h + 2, 1 : w + 1]))
    if len(rs):
        t, c = _emit_wall_quads_colored(
            vx[rs + 1, cs], vy[rs + 1, cs],
            vx[rs + 1, cs + 1], vy[rs + 1, cs + 1],
            z_lo, z_hi, cgrid[rs, cs],
        )
        t_chunks.append(t)
        c_chunks.append(c)

    if not t_chunks:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)
    return np.concatenate(t_chunks, axis=0), np.concatenate(c_chunks, axis=0)


def extrude_layer_stack(
    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]],
    px_mm: float,
    smooth_masks: list[np.ndarray] | None = None,
    smooth_passes: int = 2,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Extruye una pila ordenada de capas horizontales contiguas:
      layers = [(mask, z_lo, z_hi, color_grid_or_int), ...]
    donde z_lo de cada capa >= z_hi de la anterior (y si coinciden, cancela caras internas).
    Garantiza malla 100% cerrada (2-manifold), sin caras internas ni auto-intersecciones.
    """
    if not layers:
        raise ValueError("No geometry layers to extrude.")

    h, w = layers[0][0].shape
    vr = np.arange(h + 1, dtype=np.float64)[:, None]
    vc = np.arange(w + 1, dtype=np.float64)[None, :]
    orig_vx = np.broadcast_to((vc - w * 0.5) * px_mm, (h + 1, w + 1)).copy()
    orig_vy = np.broadcast_to((h * 0.5 - vr) * px_mm, (h + 1, w + 1)).copy()
    vx = orig_vx.copy()
    vy = orig_vy.copy()

    if smooth_passes > 0 and smooth_masks:
        for sm in smooth_masks:
            if sm is not None and sm.any():
                _smooth_mask_boundary(sm, vx, vy, orig_vx, orig_vy, px_mm, passes=smooth_passes)

    vx32 = vx.astype(np.float32)
    vy32 = vy.astype(np.float32)

    all_t: list[np.ndarray] = []
    all_c: list[np.ndarray] = []
    n_layers = len(layers)
    empty = np.zeros((h, w), dtype=bool)

    for idx, (mask, z_lo, z_hi, col) in enumerate(layers):
        if z_hi <= z_lo + 1e-5 or not mask.any():
            continue

        below_mask = empty
        if idx > 0 and abs(layers[idx - 1][2] - z_lo) < 1e-4:
            below_mask = layers[idx - 1][0]

        above_mask = empty
        if idx + 1 < n_layers and abs(layers[idx + 1][1] - z_hi) < 1e-4:
            above_mask = layers[idx + 1][0]

        bot_cap = mask & (~below_mask)
        if bot_cap.any():
            t, c = _emit_cap_tris_colored(bot_cap, vx32, vy32, z_lo, upward=False, color_grid=col)
            all_t.append(t)
            all_c.append(c)

        top_cap = mask & (~above_mask)
        if top_cap.any():
            t, c = _emit_cap_tris_colored(top_cap, vx32, vy32, z_hi, upward=True, color_grid=col)
            all_t.append(t)
            all_c.append(c)

        tw, cw = _emit_perimeter_walls_colored(mask, vx32, vy32, z_lo, z_hi, color_grid=col)
        if len(tw):
            all_t.append(tw)
            all_c.append(cw)

    if not all_t:
        raise ValueError("Generated 3D model was empty.")
    return np.concatenate(all_t, axis=0), np.concatenate(all_c, axis=0)


# ==============================================================================
# Primitivas analíticas 3D cerradas (botón Crocs, juntar partes en la cama)
# ==============================================================================


def _make_revolved_solid(
    profile_rz: list[tuple[float, float]],
    segments: int = 36,
    color_slot: int = 1,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Construye un sólido de revolución 100% cerrado y 2-manifold a partir de un
    perfil (r, z) ordenado desde el fondo (z=0) hasta la cima (z=max).
    """
    angles = np.linspace(0.0, 2.0 * math.pi, segments, endpoint=False)
    cos_a = np.cos(angles)
    sin_a = np.sin(angles)

    tris: list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]] = []

    # Tapa inferior (z = profile_rz[0][1], normal -Z)
    r0, z0 = profile_rz[0]
    if r0 > 1e-4:
        center = (0.0, 0.0, z0)
        for i in range(segments):
            j = (i + 1) % segments
            p1 = (r0 * cos_a[i], r0 * sin_a[i], z0)
            p2 = (r0 * cos_a[j], r0 * sin_a[j], z0)
            tris.append((center, p2, p1))

    # Anillos laterales
    for k in range(len(profile_rz) - 1):
        ra, za = profile_rz[k]
        rb, zb = profile_rz[k + 1]
        if abs(ra - rb) < 1e-5 and abs(za - zb) < 1e-5:
            continue
        for i in range(segments):
            j = (i + 1) % segments
            a0 = (ra * cos_a[i], ra * sin_a[i], za)
            a1 = (ra * cos_a[j], ra * sin_a[j], za)
            b0 = (rb * cos_a[i], rb * sin_a[i], zb)
            b1 = (rb * cos_a[j], rb * sin_a[j], zb)
            tris.append((a0, a1, b1))
            tris.append((a0, b1, b0))

    # Tapa superior (normal +Z)
    rn, zn = profile_rz[-1]
    if rn > 1e-4:
        center = (0.0, 0.0, zn)
        for i in range(segments):
            j = (i + 1) % segments
            p1 = (rn * cos_a[i], rn * sin_a[i], zn)
            p2 = (rn * cos_a[j], rn * sin_a[j], zn)
            tris.append((center, p1, p2))

    arr = np.array(tris, dtype=np.float32)
    cols = np.full(len(arr), int(color_slot), dtype=np.uint8)
    return arr, cols


def _place_side_by_side(
    parts: list[tuple[np.ndarray, np.ndarray]],
    gap_mm: float = 6.0,
    max_cols: int | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Acomoda varias piezas cerradas sobre Z=0 lado a lado o en cuadrícula limpia."""
    valid = [(t, c) for t, c in parts if len(t) > 0]
    if not valid:
        raise ValueError("No valid parts to arrange.")
    if len(valid) == 1:
        g, _ = _center_and_ground(valid[0][0])
        return g, valid[0][1]

    grounded_parts: list[tuple[np.ndarray, np.ndarray, tuple[float, float, float]]] = []
    for t, c in valid:
        gt, sz = _center_and_ground(t)
        grounded_parts.append((gt, c, sz))

    cols = max_cols if max_cols else max(1, math.ceil(math.sqrt(len(grounded_parts))))
    cur_x = 0.0
    cur_y = 0.0
    row_max_y = 0.0
    out_t: list[np.ndarray] = []
    out_c: list[np.ndarray] = []

    for idx, (gt, gc, (sx, sy, _)) in enumerate(grounded_parts):
        if idx > 0 and idx % cols == 0:
            cur_x = 0.0
            cur_y -= row_max_y + gap_mm
            row_max_y = 0.0
        cp = gt.copy()
        cp[:, :, 0] += cur_x + sx * 0.5
        cp[:, :, 1] += cur_y - sy * 0.5
        out_t.append(cp)
        out_c.append(gc)
        cur_x += sx + gap_mm
        row_max_y = max(row_max_y, sy)

    combined_t = np.concatenate(out_t, axis=0)
    combined_c = np.concatenate(out_c, axis=0)
    final_t, _ = _center_and_ground(combined_t)
    return final_t, combined_c


# ==============================================================================
# Biblioteca de formas vectoriales adorables e íconos (supersampling 2x)
# ==============================================================================


def _heart_polygon(cx: float, cy: float, w: float, h: float, steps: int = 160) -> list[tuple[float, float]]:
    xs, ys = [], []
    for i in range(steps):
        t = (2.0 * math.pi * i) / steps
        xs.append(16.0 * (math.sin(t) ** 3))
        ys.append(-(13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)))
    mnx, mxx = min(xs), max(xs)
    mny, mxy = min(ys), max(ys)
    sx = w / max(mxx - mnx, 1e-6)
    sy = h / max(mxy - mny, 1e-6)
    mx, my = 0.5 * (mnx + mxx), 0.5 * (mny + mxy)
    return [(cx + (x - mx) * sx, cy + (y - my) * sy) for x, y in zip(xs, ys)]


def _star_polygon(cx: float, cy: float, outer_r: float, inner_r: float, points: int = 5) -> list[tuple[float, float]]:
    pts = []
    for i in range(points * 2):
        ang = -math.pi / 2.0 + i * (math.pi / points)
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    return pts


def _draw_shape_on(
    draw: ImageDraw.ImageDraw,
    shape: str,
    x0: float,
    y0: float,
    bw: float,
    bh: float,
    fill: int = 255,
) -> tuple[float, float, float, float]:
    """
    Dibuja `shape` dentro del rectángulo (x0, y0, x0+bw, y0+bh) y devuelve
    el `text_box` seguro (tx0, ty0, tx1, ty1) para centrar texto/íconos.
    """
    cx = x0 + bw * 0.5
    cy = y0 + bh * 0.5

    if shape == "heart":
        draw.polygon(_heart_polygon(cx, cy, bw, bh), fill=fill)
        return (cx - bw * 0.34, cy - bh * 0.24, cx + bw * 0.34, cy + bh * 0.14)

    if shape == "star":
        outer = min(bw, bh) * 0.49
        inner = outer * 0.56
        draw.polygon(_star_polygon(cx, cy + bh * 0.03, outer, inner), fill=fill)
        return (cx - outer * 0.52, cy - outer * 0.20, cx + outer * 0.52, cy + outer * 0.28)

    if shape == "cloud":
        r_base = max(4, int(round(bh * 0.30)))
        draw.rounded_rectangle(
            (x0 + bw * 0.08, y0 + bh * 0.42, x0 + bw * 0.92, y0 + bh * 0.96),
            radius=r_base,
            fill=fill,
        )
        for fx, fy, fr in [
            (0.22, 0.58, 0.24),
            (0.36, 0.38, 0.27),
            (0.53, 0.31, 0.31),
            (0.70, 0.41, 0.26),
            (0.81, 0.60, 0.22),
        ]:
            px, py, pr = x0 + bw * fx, y0 + bh * fy, bh * fr
            draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=fill)
        return (x0 + bw * 0.15, y0 + bh * 0.38, x0 + bw * 0.85, y0 + bh * 0.86)

    if shape == "butterfly":
        # Alas superiores grandes, alas inferiores gorditas y cuerpo central unido
        for side in (-1, 1):
            ux = cx + side * bw * 0.24
            uy = cy - bh * 0.15
            urx, ury = bw * 0.25, bh * 0.30
            draw.ellipse((ux - urx, uy - ury, ux + urx, uy + ury), fill=fill)
            lx = cx + side * bw * 0.19
            ly = cy + bh * 0.20
            lrx, lry = bw * 0.19, bh * 0.23
            draw.ellipse((lx - lrx, ly - lry, lx + lrx, ly + lry), fill=fill)
        # Cuerpo central y placa puente para letras legibles
        draw.rounded_rectangle(
            (cx - bw * 0.34, cy - bh * 0.22, cx + bw * 0.34, cy + bh * 0.22),
            radius=int(round(bh * 0.18)),
            fill=fill,
        )
        draw.ellipse((cx - bw * 0.09, y0 + bh * 0.06, cx + bw * 0.09, y0 + bh * 0.92), fill=fill)
        return (cx - bw * 0.35, cy - bh * 0.22, cx + bw * 0.35, cy + bh * 0.22)

    if shape == "cat":
        # Carita kawaii de gatito: cabeza ovalada + 2 orejitas triangulares redondeadas
        draw.ellipse((x0 + bw * 0.06, y0 + bh * 0.24, x0 + bw * 0.94, y0 + bh * 0.96), fill=fill)
        left_ear = [
            (x0 + bw * 0.13, y0 + bh * 0.45),
            (x0 + bw * 0.20, y0 + bh * 0.05),
            (x0 + bw * 0.45, y0 + bh * 0.30),
        ]
        right_ear = [
            (x0 + bw * 0.87, y0 + bh * 0.45),
            (x0 + bw * 0.80, y0 + bh * 0.05),
            (x0 + bw * 0.55, y0 + bh * 0.30),
        ]
        draw.polygon(left_ear, fill=fill)
        draw.polygon(right_ear, fill=fill)
        # Redondear puntas de orejas
        for ex, ey in [(x0 + bw * 0.21, y0 + bh * 0.10), (x0 + bw * 0.79, y0 + bh * 0.10)]:
            er = bw * 0.065
            draw.ellipse((ex - er, ey - er, ex + er, ey + er), fill=fill)
        return (x0 + bw * 0.17, y0 + bh * 0.38, x0 + bw * 0.83, y0 + bh * 0.83)

    if shape == "crown":
        # Corona real de 3 puntas con joyitas arriba
        pts = [
            (x0 + bw * 0.10, y0 + bh * 0.88),
            (x0 + bw * 0.04, y0 + bh * 0.26),
            (x0 + bw * 0.28, y0 + bh * 0.48),
            (x0 + bw * 0.50, y0 + bh * 0.14),
            (x0 + bw * 0.72, y0 + bh * 0.48),
            (x0 + bw * 0.96, y0 + bh * 0.26),
            (x0 + bw * 0.90, y0 + bh * 0.88),
        ]
        draw.polygon(pts, fill=fill)
        draw.rounded_rectangle(
            (x0 + bw * 0.09, y0 + bh * 0.60, x0 + bw * 0.91, y0 + bh * 0.94),
            radius=int(round(bh * 0.12)),
            fill=fill,
        )
        for jx, jy, jr in [
            (x0 + bw * 0.06, y0 + bh * 0.24, bh * 0.095),
            (x0 + bw * 0.50, y0 + bh * 0.12, bh * 0.105),
            (x0 + bw * 0.94, y0 + bh * 0.24, bh * 0.095),
        ]:
            draw.ellipse((jx - jr, jy - jr, jx + jr, jy + jr), fill=fill)
        return (x0 + bw * 0.15, y0 + bh * 0.50, x0 + bw * 0.85, y0 + bh * 0.87)

    if shape == "paw":
        # Huella de perrito/gatito unida sólidamente
        # Almohadilla principal
        draw.ellipse((x0 + bw * 0.14, y0 + bh * 0.36, x0 + bw * 0.86, y0 + bh * 0.95), fill=fill)
        # 4 deditos gorditos superpuestos suavemente a la almohadilla para que sea 1 pieza sólida
        toes = [
            (0.20, 0.36, 0.14, 0.19),
            (0.40, 0.22, 0.14, 0.19),
            (0.60, 0.22, 0.14, 0.19),
            (0.80, 0.36, 0.14, 0.19),
        ]
        for fx, fy, rx, ry in toes:
            tx, ty = x0 + bw * fx, y0 + bh * fy
            draw.ellipse((tx - bw * rx, ty - bh * ry, tx + bw * rx, ty + bh * ry), fill=fill)
            # Puente sólido al centro
            draw.line([(tx, ty), (cx, y0 + bh * 0.62)], fill=fill, width=max(4, int(round(bw * 0.14))))
        return (x0 + bw * 0.20, y0 + bh * 0.45, x0 + bw * 0.80, y0 + bh * 0.86)

    if shape == "rainbow":
        # Arcoíris con nubes esponjosas en los dos extremos
        rx = bw * 0.45
        ry = bh * 0.62
        draw.pieslice((cx - rx, y0 + bh * 0.06, cx + rx, y0 + bh * 0.06 + ry * 2.0), 180, 360, fill=fill)
        draw.rounded_rectangle(
            (x0 + bw * 0.06, y0 + bh * 0.48, x0 + bw * 0.94, y0 + bh * 0.94),
            radius=int(round(bh * 0.22)),
            fill=fill,
        )
        for nx, ny, nr in [
            (0.14, 0.72, 0.20),
            (0.24, 0.66, 0.18),
            (0.76, 0.66, 0.18),
            (0.86, 0.72, 0.20),
        ]:
            px, py, pr = x0 + bw * nx, y0 + bh * ny, bh * nr
            draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=fill)
        return (x0 + bw * 0.14, y0 + bh * 0.42, x0 + bw * 0.86, y0 + bh * 0.86)

    if shape == "bolt":
        # Rayo grueso y divertido
        pts = [
            (x0 + bw * 0.34, y0 + bh * 0.04),
            (x0 + bw * 0.78, y0 + bh * 0.04),
            (x0 + bw * 0.56, y0 + bh * 0.42),
            (x0 + bw * 0.94, y0 + bh * 0.42),
            (x0 + bw * 0.26, y0 + bh * 0.96),
            (x0 + bw * 0.44, y0 + bh * 0.56),
            (x0 + bw * 0.08, y0 + bh * 0.56),
        ]
        draw.polygon(pts, fill=fill)
        # Banda horizontal suave en el centro para texto legible
        draw.rounded_rectangle(
            (x0 + bw * 0.10, y0 + bh * 0.30, x0 + bw * 0.90, y0 + bh * 0.70),
            radius=int(round(bh * 0.18)),
            fill=fill,
        )
        return (x0 + bw * 0.15, y0 + bh * 0.34, x0 + bw * 0.85, y0 + bh * 0.67)

    if shape == "flower":
        # Flor gordita de 6 pétalos
        rad = min(bw, bh) * 0.48
        petal_r = rad * 0.48
        ring_r = rad * 0.52
        draw.ellipse((cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r), fill=fill)
        for i in range(6):
            ang = i * (math.pi / 3.0) - math.pi / 2.0
            px = cx + math.cos(ang) * ring_r
            py = cy + math.sin(ang) * ring_r
            draw.ellipse((px - petal_r, py - petal_r, px + petal_r, py + petal_r), fill=fill)
        return (cx - rad * 0.60, cy - rad * 0.45, cx + rad * 0.60, cy + rad * 0.45)

    if shape == "scallop":
        # Medallón con borde ondeado de galleta/sello (12 ondas)
        rad = min(bw, bh) * 0.44
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=fill)
        bump_r = rad * 0.22
        for i in range(12):
            ang = i * (2.0 * math.pi / 12.0)
            px = cx + math.cos(ang) * (rad * 0.88)
            py = cy + math.sin(ang) * (rad * 0.88)
            draw.ellipse((px - bump_r, py - bump_r, px + bump_r, py + bump_r), fill=fill)
        return (cx - rad * 0.68, cy - rad * 0.55, cx + rad * 0.68, cy + rad * 0.55)

    if shape == "circle":
        rad = min(bw, bh) * 0.48
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=fill)
        return (cx - rad * 0.68, cy - rad * 0.52, cx + rad * 0.68, cy + rad * 0.52)

    if shape == "hexagon":
        rad = min(bw, bh) * 0.48
        pts = [
            (cx + math.cos(i * math.pi / 3.0) * rad, cy + math.sin(i * math.pi / 3.0) * rad)
            for i in range(6)
        ]
        draw.polygon(pts, fill=fill)
        return (cx - rad * 0.64, cy - rad * 0.50, cx + rad * 0.64, cy + rad * 0.50)

    if shape == "dino":
        # Dinosaurio brontosaurio tierno (ideal para cortadores y sellitos)
        # Cuerpo ovalado
        draw.ellipse((x0 + bw * 0.24, y0 + bh * 0.42, x0 + bw * 0.78, y0 + bh * 0.82), fill=fill)
        # Cuello largo curvo hacia arriba izquierda
        draw.polygon(
            [
                (x0 + bw * 0.28, y0 + bh * 0.56),
                (x0 + bw * 0.22, y0 + bh * 0.16),
                (x0 + bw * 0.36, y0 + bh * 0.16),
                (x0 + bw * 0.44, y0 + bh * 0.50),
            ],
            fill=fill,
        )
        # Cabecita redonda mirando a la izquierda
        draw.ellipse((x0 + bw * 0.10, y0 + bh * 0.08, x0 + bw * 0.40, y0 + bh * 0.30), fill=fill)
        # Colita hacia la derecha
        draw.polygon(
            [
                (x0 + bw * 0.68, y0 + bh * 0.52),
                (x0 + bw * 0.96, y0 + bh * 0.64),
                (x0 + bw * 0.94, y0 + bh * 0.72),
                (x0 + bw * 0.68, y0 + bh * 0.76),
            ],
            fill=fill,
        )
        # Patitas gorditas
        draw.rounded_rectangle((x0 + bw * 0.30, y0 + bh * 0.70, x0 + bw * 0.45, y0 + bh * 0.95), radius=int(bw * 0.06), fill=fill)
        draw.rounded_rectangle((x0 + bw * 0.56, y0 + bh * 0.70, x0 + bw * 0.71, y0 + bh * 0.95), radius=int(bw * 0.06), fill=fill)
        return (x0 + bw * 0.30, y0 + bh * 0.48, x0 + bw * 0.72, y0 + bh * 0.74)

    if shape == "unicorn":
        # Silueta tierna de cabeza de unicornio con cuerno mágico y melena
        # Cuello y cabeza
        draw.polygon(
            [
                (x0 + bw * 0.32, y0 + bh * 0.94),
                (x0 + bw * 0.30, y0 + bh * 0.44),
                (x0 + bw * 0.68, y0 + bh * 0.44),
                (x0 + bw * 0.76, y0 + bh * 0.94),
            ],
            fill=fill,
        )
        draw.ellipse((x0 + bw * 0.24, y0 + bh * 0.28, x0 + bw * 0.76, y0 + bh * 0.70), fill=fill)
        # Hocico mirando a la izquierda
        draw.ellipse((x0 + bw * 0.08, y0 + bh * 0.42, x0 + bw * 0.46, y0 + bh * 0.68), fill=fill)
        # Cuerno mágico hacia arriba-izquierda
        draw.polygon(
            [
                (x0 + bw * 0.28, y0 + bh * 0.36),
                (x0 + bw * 0.14, y0 + bh * 0.05),
                (x0 + bw * 0.42, y0 + bh * 0.28),
            ],
            fill=fill,
        )
        # Orejita
        draw.polygon(
            [
                (x0 + bw * 0.46, y0 + bh * 0.30),
                (x0 + bw * 0.56, y0 + bh * 0.10),
                (x0 + bw * 0.64, y0 + bh * 0.32),
            ],
            fill=fill,
        )
        # Melena esponjosa a la derecha
        for mx, my, mr in [(0.74, 0.38, 0.13), (0.80, 0.54, 0.14), (0.82, 0.72, 0.13)]:
            draw.ellipse(
                (x0 + bw * (mx - mr), y0 + bh * (my - mr), x0 + bw * (mx + mr), y0 + bh * (my + mr)),
                fill=fill,
            )
        return (x0 + bw * 0.30, y0 + bh * 0.45, x0 + bw * 0.70, y0 + bh * 0.80)

    # Default: pill (etiqueta redondeada)
    rad = max(4, int(round(bh * 0.48)))
    draw.rounded_rectangle((x0, y0, x0 + bw, y0 + bh), radius=rad, fill=fill)
    return (x0 + bh * 0.28, y0 + bh * 0.16, x0 + bw - bh * 0.28, y0 + bh * 0.84)


def _draw_icon_on(
    draw: ImageDraw.ImageDraw,
    icon: str,
    cx: float,
    cy: float,
    size: float,
    fill: int = 255,
) -> None:
    """Dibuja un ícono geométrico limpio (sin depender de fuentes de emoji)."""
    if not icon or icon == "none":
        return
    r = size * 0.5
    if icon == "heart":
        draw.polygon(_heart_polygon(cx, cy, size, size * 0.92), fill=fill)
    elif icon == "star":
        draw.polygon(_star_polygon(cx, cy + size * 0.03, r, r * 0.48), fill=fill)
    elif icon == "sparkle":
        draw.polygon(_star_polygon(cx, cy, r, r * 0.32, points=4), fill=fill)
    elif icon == "crown":
        _draw_shape_on(draw, "crown", cx - r, cy - r * 0.85, size, size * 0.85, fill=fill)
    elif icon == "paw":
        _draw_shape_on(draw, "paw", cx - r, cy - r, size, size, fill=fill)
    elif icon == "flower":
        _draw_shape_on(draw, "flower", cx - r, cy - r, size, size, fill=fill)
    elif icon == "butterfly":
        _draw_shape_on(draw, "butterfly", cx - r, cy - r * 0.85, size, size * 0.85, fill=fill)
    elif icon == "lightning":
        pts = [
            (cx + r * 0.15, cy - r),
            (cx - r * 0.55, cy + r * 0.08),
            (cx + r * 0.02, cy + r * 0.08),
            (cx - r * 0.18, cy + r),
            (cx + r * 0.58, cy - r * 0.10),
            (cx + r * 0.02, cy - r * 0.10),
        ]
        draw.polygon(pts, fill=fill)
    elif icon == "music":
        # Corchea musical sólida
        stem_w = max(2, int(round(size * 0.14)))
        draw.ellipse((cx - r * 0.72, cy + r * 0.15, cx + r * 0.02, cy + r * 0.82), fill=fill)
        draw.rectangle((cx - r * 0.12, cy - r * 0.82, cx - r * 0.12 + stem_w, cy + r * 0.50), fill=fill)
        draw.polygon(
            [
                (cx - r * 0.12, cy - r * 0.82),
                (cx + r * 0.72, cy - r * 0.42),
                (cx + r * 0.72, cy - r * 0.08),
                (cx - r * 0.12, cy - r * 0.46),
            ],
            fill=fill,
        )
    elif icon == "trophy":
        # Copa trofeo
        draw.rounded_rectangle((cx - r * 0.62, cy - r * 0.85, cx + r * 0.62, cy + r * 0.08), radius=int(r * 0.25), fill=fill)
        draw.rectangle((cx - r * 0.18, cy, cx + r * 0.18, cy + r * 0.55), fill=fill)
        draw.rounded_rectangle((cx - r * 0.58, cy + r * 0.50, cx + r * 0.58, cy + r * 0.85), radius=int(r * 0.14), fill=fill)
        # Asas laterales
        draw.ellipse((cx - r * 0.92, cy - r * 0.72, cx - r * 0.42, cy - r * 0.12), outline=fill, width=max(2, int(size * 0.12)))
        draw.ellipse((cx + r * 0.42, cy - r * 0.72, cx + r * 0.92, cy - r * 0.12), outline=fill, width=max(2, int(size * 0.12)))
    elif icon == "smiley":
        draw.ellipse((cx - r * 0.9, cy - r * 0.9, cx + r * 0.9, cy + r * 0.9), outline=fill, width=max(2, int(size * 0.12)))
        er = r * 0.14
        draw.ellipse((cx - r * 0.34 - er, cy - r * 0.25 - er, cx - r * 0.34 + er, cy - r * 0.25 + er), fill=fill)
        draw.ellipse((cx + r * 0.34 - er, cy - r * 0.25 - er, cx + r * 0.34 + er, cy - r * 0.25 + er), fill=fill)
        draw.arc((cx - r * 0.48, cy - r * 0.12, cx + r * 0.48, cy + r * 0.55), 15, 165, fill=fill, width=max(2, int(size * 0.12)))
    elif icon in ("cloud", "cat", "rainbow", "bolt", "dino", "unicorn"):
        _draw_shape_on(draw, icon, cx - r, cy - r * 0.9, size, size * 0.9, fill=fill)


def _draw_fitted_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    box: tuple[float, float, float, float],
    ppm: float,
    fill: int = 255,
    stroke_mm: float = 0.34,
) -> None:
    x0, y0, x1, y1 = box
    bw = max(16.0, x1 - x0)
    bh = max(16.0, y1 - y0)
    sw = max(1, int(round(stroke_mm * ppm)))
    best_font = _load_bold_font(int(bh * 0.6))
    for pt in range(int(bh * 1.15), 10, -2):
        fnt = _load_bold_font(pt)
        bb = draw.textbbox((0, 0), text, font=fnt, stroke_width=sw)
        if (bb[2] - bb[0]) <= bw * 0.94 and (bb[3] - bb[1]) <= bh * 0.88:
            best_font = fnt
            break
    bb = draw.textbbox((0, 0), text, font=best_font, stroke_width=sw)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    tx = x0 + (bw - tw) * 0.5 - bb[0]
    ty = y0 + (bh - th) * 0.5 - bb[1]
    draw.text((tx, ty), text, fill=fill, font=best_font, stroke_width=sw, stroke_fill=fill)


# ==============================================================================
# Miniaturas PNG y guardado .3mf multicolor (1..4 colores)
# ==============================================================================


def _render_color_map_thumb(
    base_mask: np.ndarray,
    color_map: np.ndarray,
    palette_hex: list[str],
    highlight_mask: np.ndarray | None = None,
) -> bytes:
    """Genera miniatura PNG 300x300 vistosa con sombra 3D para cualquier creación."""
    h, w = base_mask.shape
    pal_rgba = [_hex_to_rgba(c) for c in (palette_hex or ["#FF5D8F", "#FFFFFF", "#FFB703", "#2EC4B6"])]
    while len(pal_rgba) < 4:
        pal_rgba.append((255, 255, 255, 255))

    c0 = pal_rgba[0]
    shadow = (max(0, int(c0[0] * 0.55)), max(0, int(c0[1] * 0.55)), max(0, int(c0[2] * 0.55)), 255)
    arr = np.zeros((h + 8, w + 8, 4), dtype=np.uint8)
    arr[5 : 5 + h, 5 : 5 + w][base_mask] = shadow
    arr[2 : 2 + h, 2 : 2 + w][base_mask] = pal_rgba[0]

    for slot in range(1, 5):
        m = base_mask & (color_map == slot)
        if m.any():
            off = 1 if (highlight_mask is not None and slot > 1) else 2
            arr[off : off + h, off : off + w][m] = pal_rgba[slot - 1]

    if highlight_mask is not None:
        for slot in range(1, 5):
            m = highlight_mask & (color_map == slot)
            if m.any():
                arr[1 : 1 + h, 1 : 1 + w][m] = pal_rgba[slot - 1]

    sprite = Image.fromarray(arr, mode="RGBA")
    bbox = sprite.getbbox()
    if bbox:
        sprite = sprite.crop(bbox)
    canvas = Image.new("RGBA", (300, 300), (255, 248, 241, 255))
    sprite.thumbnail((256, 256), Image.Resampling.LANCZOS)
    canvas.paste(sprite, ((300 - sprite.width) // 2, (300 - sprite.height) // 2), sprite)
    buf = io.BytesIO()
    canvas.save(buf, format="PNG")
    return buf.getvalue()


def _save_multicolor_3mf(
    out_path: pathlib.Path,
    display_name: str,
    triangles: np.ndarray,
    tri_color_ids: np.ndarray,
    palette_hex: list[str],
    thumb_png: bytes,
) -> pathlib.Path:
    """Guarda cualquier creación como .3mf multicolor estándar (1..4 colores)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    flat = triangles.reshape(-1, 3)
    quant = np.round(flat * 10000.0).astype(np.int64)
    _, uniq_idx, inv = np.unique(quant, axis=0, return_index=True, return_inverse=True)
    verts = flat[uniq_idx]
    tri_idx = inv.reshape(-1, 3)

    v_lines = [
        f'          <vertex x="{x:.4f}" y="{y:.4f}" z="{z:.4f}"/>'
        for x, y, z in verts.tolist()
    ]
    t_lines = [
        f'          <triangle v1="{a}" v2="{b}" v3="{c}" paint_color="{EXT_TO_PAINT_CODE.get(int(col), "4")}"/>'
        for (a, b, c), col in zip(tri_idx.tolist(), tri_color_ids.tolist())
    ]

    safe_obj_name = re.sub(r'[<>&"\']', "", display_name) or "Creation"
    model_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n'
        "  <resources>\n"
        f'    <object id="1" name="{safe_obj_name}" type="model">\n'
        "      <mesh>\n"
        "        <vertices>\n"
        + "\n".join(v_lines)
        + "\n        </vertices>\n"
        "        <triangles>\n"
        + "\n".join(t_lines)
        + "\n        </triangles>\n"
        "      </mesh>\n"
        "    </object>\n"
        "  </resources>\n"
        "  <build>\n"
        '    <item objectid="1"/>\n'
        "  </build>\n"
        "</model>\n"
    )

    proj_cfg = json.dumps({"filament_colour": palette_hex}, indent=2)
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", CONTENT_TYPES_XML)
        zf.writestr("_rels/.rels", RELS_XML)
        zf.writestr("3D/3dmodel.model", model_xml.encode("utf-8"))
        zf.writestr("Metadata/project_settings.config", proj_cfg.encode("utf-8"))
        zf.writestr("Auxiliaries/.thumbnails/thumbnail_3mf.png", thumb_png)
    return out_path


def _finalize_creation(
    *,
    filename_stem: str,
    display_name: str,
    triangles: np.ndarray,
    tri_color_ids: np.ndarray,
    palette_hex: list[str],
    thumb_png: bytes,
    out_dir: pathlib.Path = CREATIONS_DIR,
    is_keychain: bool = False,
    creator_kind: str = "studio",
) -> LoadedModel:
    grounded, size_mm = _center_and_ground(triangles)
    safe_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", filename_stem).strip("_")[:48] or "Creation"
    out_3mf = out_dir / f"{safe_stem}.3mf"
    norm_pal = [_normalize_hex_color(c) for c in palette_hex] or ["#FF5D8F"]
    _save_multicolor_3mf(out_3mf, display_name, grounded, tri_color_ids, norm_pal, thumb_png)

    used_slots = sorted({int(x) for x in np.unique(tri_color_ids)})
    piece = PieceMesh(
        piece_id="piece_1",
        name=display_name,
        triangles=grounded,
        tri_color_ids=tri_color_ids,
        size_mm=size_mm,
        triangle_count=int(len(grounded)),
        used_slots=used_slots,
    )
    return LoadedModel(
        source_path=str(out_3mf),
        display_name=display_name,
        file_ext=".3mf",
        pieces=[piece],
        thumbnail_png=thumb_png,
        palette_hex=norm_pal,
        is_multicolor=len(used_slots) > 1,
        is_keychain=is_keychain,
        creator_kind=creator_kind,
    )


def _build_stand_foot_mesh(
    plaque_width_mm: float,
    plaque_thick_mm: float,
    px_mm: float = 0.35,
    color_slot: int = 1,
) -> tuple[np.ndarray, np.ndarray]:
    """Genera una base con ranura encajable (sin soportes) para parar letreros/dibujos."""
    foot_w = max(36.0, min(110.0, plaque_width_mm * 0.72))
    foot_d = 22.0
    slot_w = max(22.0, foot_w - 10.0)
    slot_d = plaque_thick_mm + 0.45  # holgura cómoda para encajar sin forzar

    pad = 3.0
    w_px = int(math.ceil((foot_w + 2 * pad) / px_mm))
    h_px = int(math.ceil((foot_d + 2 * pad) / px_mm))

    full_img = Image.new("L", (w_px, h_px), 0)
    fd = ImageDraw.Draw(full_img)
    x0, y0 = pad / px_mm, pad / px_mm
    fw, fh = foot_w / px_mm, foot_d / px_mm
    fd.rounded_rectangle((x0, y0, x0 + fw, y0 + fh), radius=int(fh * 0.35), fill=255)
    base_m = _pad_clear_border(np.array(full_img) >= 128, 2)

    slot_img = Image.new("L", (w_px, h_px), 0)
    sd = ImageDraw.Draw(slot_img)
    cx, cy = w_px * 0.5, h_px * 0.5
    sw_px = (slot_w / px_mm) * 0.5
    sd_px = (slot_d / px_mm) * 0.5
    sd.rectangle((cx - sw_px, cy - sd_px, cx + sw_px, cy + sd_px), fill=255)
    slot_m = np.array(slot_img) >= 128

    upper_m = _pad_clear_border(base_m & (~slot_m), 2)
    return extrude_layer_stack(
        [
            (base_m, 0.0, 2.2, color_slot),
            (upper_m, 2.2, 8.2, color_slot),
        ],
        px_mm=px_mm,
        smooth_masks=[base_m],
        smooth_passes=2,
    )


def _add_keyring_ear(
    base_mask: np.ndarray,
    ring_cx_lo: float,
    ring_cy_lo: float,
    body_cx_lo: float,
    body_cy_lo: float,
    px_mm: float,
    outer_r_mm: float = 6.6,
    hole_r_mm: float = 2.45,
) -> tuple[np.ndarray, np.ndarray]:
    """Agrega un aro reforzado con agujero de llavero y devuelve (nueva_base, zona_excluida)."""
    h_lo, w_lo = base_mask.shape
    yy, xx = np.ogrid[:h_lo, :w_lo]
    r_out = outer_r_mm / px_mm
    r_in = hole_r_mm / px_mm
    dist2 = (xx - ring_cx_lo) ** 2 + (yy - ring_cy_lo) ** 2
    ear_outer = dist2 <= (r_out * r_out)
    ear_hole = dist2 <= (r_in * r_in)

    bridge_img = Image.new("L", (w_lo, h_lo), 0)
    bd = ImageDraw.Draw(bridge_img)
    bd.line([(ring_cx_lo, ring_cy_lo), (body_cx_lo, body_cy_lo)], fill=255, width=max(4, int(round(r_out * 1.45))))
    bridge = (np.array(bridge_img) >= 128) & (dist2 <= ((r_out * 2.2) ** 2))

    out_base = (base_mask | ear_outer | bridge) & (~ear_hole)
    exclude = dist2 <= ((r_out + 1.6 / px_mm) ** 2)
    return out_base, exclude


def _add_magnet_pocket(
    base_mask: np.ndarray,
    px_mm: float,
    pocket_diam_mm: float = 6.5,
) -> np.ndarray:
    """Crea máscara booleana de hueco trasero centrado para imán de neodimio 6x2 mm."""
    h, w = base_mask.shape
    rs, cs = np.nonzero(base_mask)
    if len(rs) == 0:
        return np.zeros_like(base_mask, dtype=bool)
    cy = float(rs.mean())
    cx = float(cs.mean())
    r_px = (pocket_diam_mm * 0.5) / px_mm
    yy, xx = np.ogrid[:h, :w]
    pocket = ((xx - cx) ** 2 + (yy - cy) ** 2) <= (r_px * r_px)
    safe = _erode_disk(base_mask, max(3, int(round(2.0 / px_mm))))
    return _fix_saddles(pocket & safe)


# ==============================================================================
# 1. KEYCHAIN PRO (10 formas + íconos + 2 a 4 colores)
# ==============================================================================

KEYCHAIN_PRO_SHAPES = (
    "pill", "heart", "star", "cloud", "butterfly",
    "cat", "crown", "paw", "rainbow", "bolt",
)


def create_keychain_pro(
    text: str = "MIA",
    shape: str = "pill",
    *,
    icon: str = "none",
    include_ring: bool = True,
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str | None = None,
    icon_hex: str | None = None,
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=12, default="MIA")
    clean_shape = shape if shape in KEYCHAIN_PRO_SHAPES else "pill"
    clean_icon = (icon or "none").strip().lower()
    if clean_icon not in ("none", "heart", "star", "crown", "paw", "flower", "butterfly", "music", "sparkle", "lightning"):
        clean_icon = "none"

    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(rim_hex) if rim_hex else c2
    c4 = _normalize_hex_color(icon_hex) if icon_hex else c3

    palette = [c1, c2]
    rim_slot = 2
    if c3 != c2:
        palette.append(c3)
        rim_slot = len(palette)
    icon_slot = rim_slot
    if clean_icon != "none":
        if c4 == c2:
            icon_slot = 2
        elif c4 == c3:
            icon_slot = rim_slot
        else:
            palette.append(c4)
            icon_slot = len(palette)

    px_mm = 0.28
    ss = 2
    ppm = (1.0 / px_mm) * ss
    n_chars = len(clean_text)
    has_icon = clean_icon != "none"
    icon_bonus = 8.0 if has_icon else 0.0

    if clean_shape == "pill":
        body_w_mm = max(56.0, min(92.0, 28.0 + 6.0 * n_chars + icon_bonus))
        body_h_mm = 32.0
        ring_mode = "left_mid"
    elif clean_shape == "heart":
        body_w_mm = max(64.0, min(80.0, 56.0 + 2.2 * n_chars))
        body_h_mm = 58.0
        ring_mode = "left_upper"
    elif clean_shape == "star":
        body_w_mm = max(68.0, min(82.0, 62.0 + 1.8 * n_chars))
        body_h_mm = body_w_mm * 0.96
        ring_mode = "top_center"
    elif clean_shape == "cloud":
        body_w_mm = max(70.0, min(88.0, 52.0 + 3.4 * n_chars + icon_bonus * 0.5))
        body_h_mm = 46.0
        ring_mode = "left_mid"
    elif clean_shape == "butterfly":
        body_w_mm = max(74.0, min(88.0, 66.0 + 2.0 * n_chars))
        body_h_mm = 56.0
        ring_mode = "top_center"
    elif clean_shape == "cat":
        body_w_mm = max(64.0, min(80.0, 58.0 + 2.0 * n_chars))
        body_h_mm = 58.0
        ring_mode = "left_upper"
    elif clean_shape == "crown":
        body_w_mm = max(72.0, min(88.0, 60.0 + 2.4 * n_chars))
        body_h_mm = 50.0
        ring_mode = "top_center"
    elif clean_shape == "paw":
        body_w_mm = max(66.0, min(80.0, 60.0 + 1.8 * n_chars))
        body_h_mm = 62.0
        ring_mode = "top_center"
    elif clean_shape == "rainbow":
        body_w_mm = max(76.0, min(92.0, 62.0 + 2.6 * n_chars))
        body_h_mm = 48.0
        ring_mode = "top_center"
    else:  # bolt
        body_w_mm = max(72.0, min(88.0, 56.0 + 2.6 * n_chars))
        body_h_mm = 54.0
        ring_mode = "top_center"

    ring_extra_left = 9.0 if (include_ring and ring_mode != "top_center") else 0.0
    ring_extra_top = 8.5 if (include_ring and ring_mode == "top_center") else 0.0
    pad_mm = 4.0

    total_w = body_w_mm + ring_extra_left + 2.0 * pad_mm
    total_h = body_h_mm + ring_extra_top + 2.0 * pad_mm
    w_hi = int(math.ceil(total_w * ppm))
    h_hi = int(math.ceil(total_h * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bdraw = ImageDraw.Draw(body_img)
    bx0 = (pad_mm + ring_extra_left) * ppm
    by0 = (pad_mm + ring_extra_top) * ppm
    bw, bh = body_w_mm * ppm, body_h_mm * ppm
    text_box = _draw_shape_on(bdraw, clean_shape, bx0, by0, bw, bh, fill=255)

    body_lo = np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128
    if clean_shape in ("star", "bolt"):
        round_r = max(2, int(round(2.0 / px_mm)))
        body_lo = _dilate_disk(_erode_disk(body_lo, round_r), round_r)

    base_mask = body_lo.copy()
    hole_excl = np.zeros_like(base_mask, dtype=bool)
    if include_ring:
        if ring_mode == "top_center":
            rcx, rcy = (bx0 + bw * 0.5) / ss, (by0 + 1.0 * ppm) / ss
        elif ring_mode == "left_upper":
            rcx, rcy = (bx0 + 2.6 * ppm) / ss, (by0 + bh * 0.27) / ss
        else:
            rcx, rcy = (bx0 - 1.5 * ppm) / ss, (by0 + bh * 0.5) / ss
        base_mask, hole_excl = _add_keyring_ear(
            base_mask, rcx, rcy, (bx0 + bw * 0.5) / ss, (by0 + bh * 0.5) / ss, px_mm
        )

    base_mask = _pad_clear_border(base_mask, 2)
    safe_inner = _erode_square(base_mask, 2)

    # Borde decorativo (rim_slot)
    rim_out = max(3, int(round(0.95 / px_mm)))
    rim_in = max(rim_out + 3, int(round(2.35 / px_mm)))
    rim_mask = _erode_disk(body_lo, rim_out) & (~_erode_disk(body_lo, rim_in))
    rim_mask = _fix_saddles(rim_mask & (~hole_excl) & safe_inner) & safe_inner

    # Ícono opcional + texto
    tx0, ty0, tx1, ty1 = text_box
    icon_img = Image.new("L", (w_hi, h_hi), 0)
    if has_icon:
        ic_size = min((ty1 - ty0) * 0.72, (tx1 - tx0) * 0.24)
        ic_cx = tx0 + ic_size * 0.55
        ic_cy = 0.5 * (ty0 + ty1)
        _draw_icon_on(ImageDraw.Draw(icon_img), clean_icon, ic_cx, ic_cy, ic_size, fill=255)
        tx0 = ic_cx + ic_size * 0.62

    text_img = Image.new("L", (w_hi, h_hi), 0)
    _draw_fitted_text(ImageDraw.Draw(text_img), clean_text, (tx0, ty0, tx1, ty1), ppm, fill=255)

    text_lo = _fix_saddles((np.array(text_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    icon_lo = _fix_saddles((np.array(icon_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    detail_mask = _fix_saddles((rim_mask | text_lo | icon_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), rim_slot, dtype=np.uint8)
    detail_cols[icon_lo] = icon_slot
    detail_cols[text_lo] = 2

    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, 3.0, 1),
            (detail_mask, 3.0, 4.6, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, detail_mask],
        smooth_passes=2,
    )

    color_preview = np.where(detail_mask, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, color_preview, palette, highlight_mask=detail_mask)
    prefix = "Llavero" if lang == "es" else "Keychain"
    display_name = f"{clean_text} {prefix}"
    ring_tag = "" if include_ring else "_flat"
    icon_tag = f"_{clean_icon}" if has_icon else ""
    return _finalize_creation(
        filename_stem=f"Keychain_{clean_text}_{clean_shape}{icon_tag}{ring_tag}",
        display_name=display_name,
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        out_dir=KEYCHAINS_DIR,
        is_keychain=True,
        creator_kind="keychain",
    )


# ==============================================================================
# 2. MAGIC DOODLE -> 3D (Dibujo libre en hasta 4 colores)
# ==============================================================================


def create_doodle_3d(
    image_b64: str,
    *,
    title: str = "My Drawing",
    style: str = "keychain",  # keychain | magnet | flat | stand
    palette_hex: list[str] | None = None,
    base_hex: str = "#FFFFFF",
    size_mm: float = 68.0,
    lang: str = "en",
) -> LoadedModel:
    """
    Convierte un dibujo PNG (de la pizarra HTML5 con fondo transparente y hasta 4 colores)
    en un objeto 3D sólido con contorno protector (base) + trazos en relieve multicolor.
    """
    if not image_b64:
        raise ValueError("¡Dibuja algo en la pizarra primero!" if lang == "es" else "Draw something on the pad first!")

    raw_b64 = image_b64.split(",", 1)[1] if "," in image_b64 else image_b64
    img = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGBA")

    # Recortar al área realmente dibujada
    alpha = np.array(img)[:, :, 3]
    ys, xs = np.nonzero(alpha > 40)
    if len(xs) < 12:
        raise ValueError("¡Dibuja un poquito más en la pizarra!" if lang == "es" else "Draw a little more on the pad first!")

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    cropped = img.crop((x0, y0, x1, y1))

    target_mm = max(38.0, min(110.0, float(size_mm or 68.0)))
    px_mm = 0.34
    max_side_px = int(round(target_mm / px_mm))
    cw, ch = cropped.size
    scale = max_side_px / max(cw, ch)
    nw = max(24, int(round(cw * scale)))
    nh = max(24, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.NEAREST)

    pad_px = int(round(12.0 / px_mm)) if style == "keychain" else int(round(7.0 / px_mm))
    canvas = Image.new("RGBA", (nw + 2 * pad_px, nh + 2 * pad_px), (0, 0, 0, 0))
    canvas.paste(resized, (pad_px, pad_px))
    arr = np.array(canvas)
    h, w = arr.shape[:2]

    drawn_mask = arr[:, :, 3] > 60
    # Engrosar levemente trazos finos para garantizar 100% imprimibilidad (>= 1.0 mm)
    drawn_mask = _dilate_disk(drawn_mask, 1)

    # Paleta: slot 1 = base, slots 2..4 (o 1..4) = colores del dibujo mapeados al más cercano
    src_pal = [_normalize_hex_color(c) for c in (palette_hex or ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7"])][:4]
    while len(src_pal) < 4:
        src_pal.append("#FFFFFF")
    bhex = _normalize_hex_color(base_hex)

    # Mapear cada píxel dibujado al color más cercano en src_pal
    pal_rgb = np.array([_hex_to_rgba(c)[:3] for c in src_pal], dtype=np.int32)
    pix_rgb = arr[:, :, :3].astype(np.int32)
    # Distancias cuadradas (H, W, 4)
    dists = ((pix_rgb[:, :, None, :] - pal_rgb[None, None, :, :]) ** 2).sum(axis=3)
    nearest_idx = dists.argmin(axis=2)  # 0..3

    # Usar los 4 slots directamente: si base_hex coincide con uno de los 4 carretes, úsalo; si no, slot 1 = base
    base_rgb = np.array(_hex_to_rgba(bhex)[:3], dtype=np.int32)
    base_d = ((pal_rgb - base_rgb) ** 2).sum(axis=1)
    if base_d.min() <= 1200:
        base_slot = int(base_d.argmin()) + 1
        final_pal = list(src_pal)
        detail_slots = (nearest_idx + 1).astype(np.uint8)
    else:
        # Base = slot 1, colores del dibujo mapeados a slots 2, 3, 4
        final_pal = [bhex, src_pal[0], src_pal[1], src_pal[2]]
        pal3 = np.array([_hex_to_rgba(c)[:3] for c in final_pal[1:]], dtype=np.int32)
        d3 = ((pix_rgb[:, :, None, :] - pal3[None, None, :, :]) ** 2).sum(axis=3)
        detail_slots = (d3.argmin(axis=2) + 2).astype(np.uint8)
        base_slot = 1

    # Contorno sólido unificador (como sticker 3D) para que trazos separados jamás queden sueltos
    outline_r = max(4, int(round(3.2 / px_mm)))
    base_mask = _dilate_disk(drawn_mask, outline_r)
    # Cerrar huequitos diminutos internos (morphological closing)
    base_mask = _erode_disk(_dilate_disk(base_mask, 3), 3)

    if style == "keychain":
        top_rs, top_cs = np.nonzero(base_mask)
        top_r = float(top_rs.min())
        top_c_near = float(top_cs[top_rs <= top_r + 6].mean())
        base_mask, _ = _add_keyring_ear(
            base_mask, top_c_near, max(8.0, top_r - 2.0 / px_mm), float(top_cs.mean()), float(top_rs.mean()), px_mm
        )

    base_mask = _pad_clear_border(base_mask, 2)
    safe_inner = _erode_square(base_mask, 2)
    detail_mask = _fix_saddles(drawn_mask & safe_inner) & safe_inner

    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []
    if style == "magnet":
        pocket = _add_magnet_pocket(base_mask, px_mm, pocket_diam_mm=6.6)
        layers.append((_pad_clear_border(base_mask & (~pocket), 2), 0.0, 2.2, base_slot))
        layers.append((base_mask, 2.2, 3.4, base_slot))
        layers.append((detail_mask, 3.4, 4.8, detail_slots))
    else:
        layers.append((base_mask, 0.0, 2.8, base_slot))
        layers.append((detail_mask, 2.8, 4.4, detail_slots))

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=[base_mask], smooth_passes=2)

    if style == "stand":
        _, sz = _center_and_ground(tris)
        foot_t, foot_c = _build_stand_foot_mesh(sz[0], 2.9, px_mm=0.35, color_slot=base_slot)
        tris, cols = _place_side_by_side([(tris, cols), (foot_t, foot_c)], gap_mm=6.0, max_cols=1)

    preview_cols = np.where(detail_mask, detail_slots, base_slot).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_cols, final_pal, highlight_mask=detail_mask)
    clean_title = sanitize_text(title, max_len=18, default="Mi Dibujo" if lang == "es" else "My Drawing")
    return _finalize_creation(
        filename_stem=f"Doodle_{clean_title}_{style}",
        display_name=clean_title,
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=final_pal,
        thumb_png=thumb,
        creator_kind="doodle",
    )


# ==============================================================================
# 3. 3D PIXEL ART MAKER (Cuadrícula 12x12 o 16x16 en 4 colores)
# ==============================================================================


def create_pixel_art_3d(
    grid: list[list[int]],
    *,
    title: str = "Pixel Art",
    palette_hex: list[str] | None = None,
    style: str = "keychain",  # keychain | magnet | coaster | stand
    stepped_relief: bool = True,
    lang: str = "en",
) -> LoadedModel:
    if not grid or not isinstance(grid, list) or not isinstance(grid[0], list):
        raise ValueError("¡Pinta algunos cuadritos primero!" if lang == "es" else "Paint some pixels first!")

    g_raw = np.array([[max(0, min(4, int(v or 0))) for v in row] for row in grid], dtype=np.uint8)
    nz_r, nz_c = np.nonzero(g_raw > 0)
    if len(nz_r) == 0:
        raise ValueError("¡Pinta al menos un cuadrito!" if lang == "es" else "Paint at least one pixel!")

    if style != "coaster":
        g_raw = g_raw[nz_r.min() : nz_r.max() + 1, nz_c.min() : nz_c.max() + 1]

    gh, gw = g_raw.shape
    pal = [_normalize_hex_color(c) for c in (palette_hex or ["#E72F1D", "#2EC4B6", "#FFB703", "#FFFFFF"])][:4]
    while len(pal) < 4:
        pal.append("#FFFFFF")

    target_mm = 84.0 if style == "coaster" else 64.0
    cell_mm = max(2.8, min(5.5, target_mm / max(gh, gw)))
    sub = 8  # 8 subpíxeles por bloque de pixel art -> bordes nítidos + aro suave
    px_mm = cell_mm / sub

    pad_cells = 2 if style == "keychain" else 1
    up = np.kron(g_raw, np.ones((sub, sub), dtype=np.uint8))
    pad_px = pad_cells * sub
    col_grid = np.pad(up, pad_px, mode="constant", constant_values=0)
    pixel_mask = col_grid > 0
    h, w = pixel_mask.shape

    # Determinar color base (el más usado en la cuadrícula)
    vals, cnts = np.unique(g_raw[g_raw > 0], return_counts=True)
    dom_slot = int(vals[cnts.argmax()])

    if style == "coaster":
        # Base cuadrada redondeada de portavasos detrás de los píxeles
        img = Image.new("L", (w, h), 0)
        ImageDraw.Draw(img).rounded_rectangle(
            (sub * 0.5, sub * 0.5, w - sub * 0.5, h - sub * 0.5),
            radius=int(sub * 1.4),
            fill=255,
        )
        base_mask = _pad_clear_border(np.array(img) >= 128, 2)
    else:
        # Base unida suavemente (1 subpíxel extra si hay píxeles solo en diagonal)
        base_mask = _fix_saddles(_dilate_disk(pixel_mask, 1))
        if style == "keychain":
            rs, cs = np.nonzero(base_mask)
            top_r = float(rs.min())
            top_c = float(cs[rs <= top_r + sub].mean())
            base_mask, _ = _add_keyring_ear(
                base_mask, top_c, max(sub * 0.8, top_r - 1.5 / px_mm), float(cs.mean()), float(rs.mean()), px_mm
            )
        base_mask = _pad_clear_border(base_mask, 2)

    base_col_grid = np.where(col_grid > 0, col_grid, dom_slot).astype(np.uint8)
    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []

    if style == "magnet":
        pocket = _add_magnet_pocket(base_mask, px_mm, pocket_diam_mm=6.6)
        layers.append((_pad_clear_border(base_mask & (~pocket), 2), 0.0, 2.2, base_col_grid))
        layers.append((base_mask, 2.2, 3.4, base_col_grid))
        z_cur = 3.4
    else:
        base_h = 2.6 if style == "coaster" else 3.0
        layers.append((base_mask, 0.0, base_h, base_col_grid))
        z_cur = base_h

    if stepped_relief:
        # Relieve escalonado suave por cada color (da efecto LEGO / 3D táctil increíble)
        step_h = 0.5
        for slot in range(1, 5):
            m = pixel_mask & (col_grid >= slot)
            if m.any():
                layers.append((m, z_cur, z_cur + step_h, base_col_grid))
                z_cur += step_h
    else:
        layers.append((pixel_mask, z_cur, z_cur + 1.2, base_col_grid))

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=None, smooth_passes=0)

    if style == "stand":
        _, sz = _center_and_ground(tris)
        foot_t, foot_c = _build_stand_foot_mesh(sz[0], 3.1, px_mm=0.35, color_slot=dom_slot)
        tris, cols = _place_side_by_side([(tris, cols), (foot_t, foot_c)], gap_mm=6.0, max_cols=1)

    thumb = _render_color_map_thumb(base_mask, base_col_grid, pal, highlight_mask=pixel_mask)
    clean_title = sanitize_text(title, max_len=18, default="Pixel Art")
    return _finalize_creation(
        filename_stem=f"PixelArt_{clean_title}_{style}",
        display_name=f"{clean_title} Pixel 3D",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=pal,
        thumb_png=thumb,
        creator_kind="pixel",
    )


# ==============================================================================
# 4. COOKIE & PLAY-DOH CUTTER MAKER (8 formas o dibujo + sellito interior)
# ==============================================================================

CUTTER_SHAPES = ("heart", "star", "flower", "butterfly", "dino", "unicorn", "paw", "cat")


def create_cookie_cutter(
    shape: str = "heart",
    *,
    size_mm: float = 70.0,
    include_stamp: bool = True,
    stamp_text: str = "",
    custom_image_b64: str | None = None,
    cutter_hex: str = "#FF5D8F",
    stamp_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    clean_shape = shape if shape in CUTTER_SHAPES else "heart"
    sz_mm = max(48.0, min(92.0, float(size_mm or 70.0)))
    c1 = _normalize_hex_color(cutter_hex)
    c2 = _normalize_hex_color(stamp_hex)
    px_mm = 0.30
    ss = 2
    ppm = (1.0 / px_mm) * ss
    pad_mm = 6.5

    if custom_image_b64 and shape == "custom":
        raw_b64 = custom_image_b64.split(",", 1)[1] if "," in custom_image_b64 else custom_image_b64
        img = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGBA")
        alpha = np.array(img)[:, :, 3]
        ys, xs = np.nonzero(alpha > 40)
        if len(xs) < 12:
            raise ValueError("¡Dibuja una silueta primero!" if lang == "es" else "Draw a silhouette first!")
        cropped = img.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        cw, ch = cropped.size
        target_px = int(round(sz_mm / px_mm))
        sc = target_px / max(cw, ch)
        nw, nh = max(30, int(round(cw * sc))), max(30, int(round(ch * sc)))
        pad_px = int(round(pad_mm / px_mm))
        c_img = Image.new("L", (nw + 2 * pad_px, nh + 2 * pad_px), 0)
        mask_src = Image.fromarray((np.array(cropped.resize((nw, nh), Image.Resampling.BILINEAR))[:, :, 3] > 50).astype(np.uint8) * 255)
        c_img.paste(mask_src, (pad_px, pad_px))
        # Rellenar la silueta dibujada para que sea un cortador cerrado
        sil = np.array(c_img) >= 128
        sil = _dilate_disk(sil, max(2, int(round(1.5 / px_mm))))
        # Flood fill desde la esquina para rellenar el interior
        inv = ~sil
        visited = np.zeros_like(inv, dtype=bool)
        stack = [(0, 0)]
        visited[0, 0] = True
        ih, iw = inv.shape
        while stack:
            r, c = stack.pop()
            for nr, nc in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
                if 0 <= nr < ih and 0 <= nc < iw and inv[nr, nc] and not visited[nr, nc]:
                    visited[nr, nc] = True
                    stack.append((nr, nc))
        solid = _pad_clear_border(~visited, 3)
        h_lo, w_lo = solid.shape
        text_box_lo = (w_lo * 0.25, h_lo * 0.35, w_lo * 0.75, h_lo * 0.65)
        label_shape = "Custom" if lang == "en" else "Dibujo"
    else:
        total_mm = sz_mm + 2.0 * pad_mm
        w_hi = int(math.ceil(total_mm * ppm))
        h_hi = int(math.ceil(total_mm * ppm))
        w_hi += w_hi % ss
        h_hi += h_hi % ss
        w_lo, h_lo = w_hi // ss, h_hi // ss
        img = Image.new("L", (w_hi, h_hi), 0)
        tb_hi = _draw_shape_on(ImageDraw.Draw(img), clean_shape, pad_mm * ppm, pad_mm * ppm, sz_mm * ppm, sz_mm * ppm, fill=255)
        solid = _pad_clear_border(np.array(img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 3)
        text_box_lo = tuple(v / ss for v in tb_hi)
        label_shape = clean_shape.capitalize()

    # Geometría real de cortador de galletas / Play-Doh (sin soportes):
    # - Borde cómodo para los dedos en Z=0..3.2 mm (ancho 4.2 mm hacia afuera)
    # - Pared cortadora firme en Z=0..12.5 mm (grosor 1.5 mm)
    # - Filo seguro en Z=12.5..14.0 mm (grosor 0.9 mm)
    rim_out = _dilate_disk(solid, max(3, int(round(4.0 / px_mm))))
    inner_cut = _erode_disk(solid, max(2, int(round(1.5 / px_mm))))
    lip_outer = _erode_disk(solid, max(1, int(round(0.3 / px_mm))))
    lip_inner = _erode_disk(solid, max(2, int(round(1.2 / px_mm))))

    finger_rim = _pad_clear_border(rim_out & (~inner_cut), 2)
    blade_wall = _pad_clear_border(solid & (~inner_cut), 2)
    cutting_lip = _pad_clear_border(lip_outer & (~lip_inner), 2)

    cutter_t, cutter_c = extrude_layer_stack(
        [
            (finger_rim, 0.0, 3.2, 1),
            (blade_wall, 3.2, 12.2, 1),
            (cutting_lip, 12.2, 13.8, 1),
        ],
        px_mm=px_mm,
        smooth_masks=[rim_out, solid, inner_cut],
        smooth_passes=2,
    )

    parts: list[tuple[np.ndarray, np.ndarray]] = [(cutter_t, cutter_c)]
    palette = [c1]

    if include_stamp:
        # Sellito interior a juego que entra holgado dentro del cortador (2.4 mm de margen)
        stamp_base = _pad_clear_border(_erode_disk(solid, max(4, int(round(2.6 / px_mm)))), 2)
        if stamp_base.sum() > 80:
            stamp_inner = _erode_square(stamp_base, 2)
            det_img = Image.new("L", (w_lo * 2, h_lo * 2), 0)
            dd = ImageDraw.Draw(det_img)
            clean_st = sanitize_text(stamp_text, max_len=10, default="")
            if clean_st:
                # Espejado para que al presionar sobre plastilina/masa se lea al derecho
                tb2 = tuple(v * 2.0 for v in text_box_lo)
                _draw_fitted_text(dd, clean_st, tb2, 2.0 / px_mm, fill=255, stroke_mm=0.45)
                det_img = det_img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            else:
                # Carita kawaii (ojitos + sonrisa) para marcar en la galleta/plastilina!
                rs, cs = np.nonzero(stamp_base)
                cy, cx = float(rs.mean()) * 2.0, float(cs.mean()) * 2.0
                span = min(float(rs.max() - rs.min()), float(cs.max() - cs.min())) * 2.0
                er = max(4.0, span * 0.08)
                dd.ellipse((cx - span * 0.18 - er, cy - span * 0.10 - er, cx - span * 0.18 + er, cy - span * 0.10 + er), fill=255)
                dd.ellipse((cx + span * 0.18 - er, cy - span * 0.10 - er, cx + span * 0.18 + er, cy - span * 0.10 + er), fill=255)
                dd.arc(
                    (cx - span * 0.22, cy - span * 0.06, cx + span * 0.22, cy + span * 0.26),
                    15, 165, fill=255, width=max(4, int(round(span * 0.065))),
                )
            # Borde interior decorativo en relieve
            st_rim = _erode_disk(stamp_base, max(2, int(round(1.4 / px_mm)))) & (~_erode_disk(stamp_base, max(4, int(round(2.8 / px_mm)))))
            det_lo = (np.array(det_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) | st_rim
            det_lo = _fix_saddles(det_lo & stamp_inner) & stamp_inner

            stamp_slot = 2 if c2 != c1 else 1
            if stamp_slot == 2:
                palette.append(c2)

            st_t, st_c = extrude_layer_stack(
                [
                    (stamp_base, 0.0, 3.0, stamp_slot),
                    (det_lo, 3.0, 5.4, stamp_slot),
                ],
                px_mm=px_mm,
                smooth_masks=[stamp_base, det_lo],
                smooth_passes=2,
            )
            parts.append((st_t, st_c))

    final_t, final_c = _place_side_by_side(parts, gap_mm=7.0, max_cols=2)
    preview_col = np.where(blade_wall, 1, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(finger_rim, preview_col, palette, highlight_mask=blade_wall)
    prefix = "Cortador" if lang == "es" else "Cutter"
    return _finalize_creation(
        filename_stem=f"Cutter_{label_shape}_{int(sz_mm)}mm",
        display_name=f"{label_shape} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="cutter",
    )


# ==============================================================================
# 5. CUSTOM BOOKMARK MAKER (Separador delgado con clip para página)
# ==============================================================================


def create_bookmark(
    text: str = "MIA",
    *,
    top_shape: str = "heart",
    include_clip: bool = True,
    base_hex: str = "#9B72F2",
    text_hex: str = "#FFFFFF",
    accent_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=16, default="MIA")
    clean_top = top_shape if top_shape in ("heart", "star", "cat", "butterfly", "crown", "cloud", "rainbow", "paw") else "heart"
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(accent_hex)
    palette = [c1, c2]
    accent_slot = 2
    if c3 != c2 and c3 != c1:
        palette.append(c3)
        accent_slot = 3
    elif c3 == c1:
        accent_slot = 1

    px_mm = 0.28
    ss = 2
    ppm = (1.0 / px_mm) * ss

    # Separador horizontal en la cama (cabe en Polaroid 106 mm cómodamente: 102 x 32 mm!)
    body_w_mm = 98.0
    body_h_mm = 26.0
    top_d_mm = 32.0
    pad_mm = 3.5

    total_w = body_w_mm + 2 * pad_mm
    total_h = max(body_h_mm, top_d_mm) + 2 * pad_mm
    w_hi = int(math.ceil(total_w * ppm))
    h_hi = int(math.ceil(total_h * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    cy = h_hi * 0.5
    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)

    # Cuerpo del separador
    bx0 = pad_mm * ppm
    bx1 = (pad_mm + body_w_mm) * ppm
    by0 = cy - (body_h_mm * 0.5) * ppm
    by1 = cy + (body_h_mm * 0.5) * ppm
    bd.rounded_rectangle((bx0 + 12 * ppm, by0, bx1, by1), radius=int(round(body_h_mm * 0.36 * ppm)), fill=255)

    # Adorno en el extremo izquierdo (la punta que asoma arriba del libro)
    _draw_shape_on(bd, clean_top, bx0, cy - (top_d_mm * 0.5) * ppm, top_d_mm * ppm, top_d_mm * ppm, fill=255)

    # Clip recortado en U opcional para abrazar la página
    if include_clip:
        clip_x0 = bx0 + 34 * ppm
        clip_x1 = bx1 - 7 * ppm
        clip_y0 = by0 + 4.2 * ppm
        clip_y1 = by1 - 4.2 * ppm
        bd.rounded_rectangle((clip_x0, clip_y0, clip_x1, clip_y1), radius=int(round(4.5 * ppm)), fill=0)
        # Lengüeta interior sólida conectada por la izquierda
        bd.rounded_rectangle(
            (clip_x0 - 2.5 * ppm, clip_y0 + 2.2 * ppm, clip_x1 - 2.2 * ppm, clip_y1 - 2.2 * ppm),
            radius=int(round(3.0 * ppm)),
            fill=255,
        )

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    # Texto en relieve sobre la lengüeta / cuerpo
    txt_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = (bx0 + 34 * ppm, by0 + 6.5 * ppm, bx1 - 10 * ppm, by1 - 6.5 * ppm)
    _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, tbox, ppm, fill=255, stroke_mm=0.30)
    text_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    # Ícono de acento en el adorno izquierdo
    acc_img = Image.new("L", (w_hi, h_hi), 0)
    ic_name = clean_top if clean_top in ("heart", "star", "crown", "paw", "butterfly") else "star"
    _draw_icon_on(ImageDraw.Draw(acc_img), ic_name, bx0 + (top_d_mm * 0.48) * ppm, cy, 13.5 * ppm, fill=255)
    acc_lo = _fix_saddles((np.array(acc_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    detail_mask = _fix_saddles((text_lo | acc_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), accent_slot, dtype=np.uint8)
    detail_cols[text_lo] = 2

    # Delgado (1.4 mm base + 0.8 mm relieve = 2.2 mm total -> imprime en ~12 min!)
    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, 1.4, 1),
            (detail_mask, 1.4, 2.2, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, detail_mask],
        smooth_passes=2,
    )

    preview_c = np.where(detail_mask, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_mask)
    prefix = "Separador" if lang == "es" else "Bookmark"
    return _finalize_creation(
        filename_stem=f"Bookmark_{clean_text}_{clean_top}",
        display_name=f"{clean_text} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="bookmark",
    )


# ==============================================================================
# 6. DOOR SIGN & DESK STAND-UP NAMEPLATE
# ==============================================================================


def create_name_sign(
    line1: str = "MIA'S ROOM",
    *,
    line2: str = "",
    mode: str = "door",  # door | desk
    side_icon: str = "star",  # none | star | heart | crown | paw | butterfly | flower
    hanging_holes: bool = True,
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    icon_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    l1 = sanitize_text(line1, max_len=16, default="CUARTO DE MIA" if lang == "es" else "MIA'S ROOM")
    l2 = sanitize_text(line2, max_len=16, default="")
    ic = side_icon if side_icon in ("none", "star", "heart", "crown", "paw", "butterfly", "flower") else "star"

    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(rim_hex)
    c4 = _normalize_hex_color(icon_hex)

    palette = [c1, c2]
    rim_slot = 2
    if c3 != c2 and c3 != c1:
        palette.append(c3)
        rim_slot = len(palette)
    ic_slot = rim_slot
    if ic != "none":
        if c4 not in palette and len(palette) < 4:
            palette.append(c4)
            ic_slot = len(palette)
        elif c4 in palette:
            ic_slot = palette.index(c4) + 1

    px_mm = 0.34
    ss = 2
    ppm = (1.0 / px_mm) * ss

    max_chars = max(len(l1), len(l2))
    sign_w = max(100.0, min(175.0, 56.0 + 7.2 * max_chars + (22.0 if ic != "none" else 0.0)))
    sign_h = 56.0 if l2 else 44.0
    pad_mm = 4.0

    w_hi = int(math.ceil((sign_w + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((sign_h + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw, bh = sign_w * ppm, sign_h * ppm

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    bd.rounded_rectangle((bx0, by0, bx0 + bw, by0 + bh), radius=int(round(12.0 * ppm)), fill=255)

    # Dos hoyitos arriba para colgar con listón si es letrero de puerta
    hole_excl = np.zeros((h_lo, w_lo), dtype=bool)
    if mode == "door" and hanging_holes:
        hr = 2.6 * ppm
        hy = by0 + 6.5 * ppm
        for hx in (bx0 + 11.0 * ppm, bx0 + bw - 11.0 * ppm):
            bd.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=0)
            yy, xx = np.ogrid[:h_lo, :w_lo]
            hole_excl |= ((xx - hx / ss) ** 2 + (yy - hy / ss) ** 2) <= ((4.8 / px_mm) ** 2)

    body_lo = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(body_lo, 2)

    # Borde decorativo doble bonito
    rim_out = max(3, int(round(1.6 / px_mm)))
    rim_in = max(rim_out + 3, int(round(3.6 / px_mm)))
    rim_mask = _erode_disk(body_lo, rim_out) & (~_erode_disk(body_lo, rim_in))
    rim_mask = _fix_saddles(rim_mask & (~hole_excl) & safe_inner) & safe_inner

    # Íconos decorativos izquierda y derecha
    icon_img = Image.new("L", (w_hi, h_hi), 0)
    margin_x = 12.0 * ppm
    if ic != "none":
        ic_sz = min(bh * 0.44, 18.0 * ppm)
        ic_y = by0 + bh * 0.54 if (mode == "door" and hanging_holes) else by0 + bh * 0.50
        _draw_icon_on(ImageDraw.Draw(icon_img), ic, bx0 + 14.0 * ppm, ic_y, ic_sz, fill=255)
        _draw_icon_on(ImageDraw.Draw(icon_img), ic, bx0 + bw - 14.0 * ppm, ic_y, ic_sz, fill=255)
        margin_x = 26.0 * ppm

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    td = ImageDraw.Draw(txt_img)
    if l2:
        _draw_fitted_text(td, l1, (bx0 + margin_x, by0 + bh * 0.14, bx0 + bw - margin_x, by0 + bh * 0.52), ppm, fill=255, stroke_mm=0.38)
        _draw_fitted_text(td, l2, (bx0 + margin_x, by0 + bh * 0.52, bx0 + bw - margin_x, by0 + bh * 0.86), ppm, fill=255, stroke_mm=0.34)
    else:
        _draw_fitted_text(td, l1, (bx0 + margin_x, by0 + bh * 0.20, bx0 + bw - margin_x, by0 + bh * 0.80), ppm, fill=255, stroke_mm=0.40)

    text_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    icon_lo = _fix_saddles((np.array(icon_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    detail_mask = _fix_saddles((rim_mask | text_lo | icon_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), rim_slot, dtype=np.uint8)
    detail_cols[icon_lo] = ic_slot
    detail_cols[text_lo] = 2

    base_h = 3.2 if mode == "door" else 3.6
    tris, cols = extrude_layer_stack(
        [
            (body_lo, 0.0, base_h, 1),
            (detail_mask, base_h, base_h + 1.8, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[body_lo, detail_mask],
        smooth_passes=2,
    )

    if mode == "desk":
        foot_t, foot_c = _build_stand_foot_mesh(sign_w, base_h + 0.1, px_mm=0.36, color_slot=1)
        tris, cols = _place_side_by_side([(tris, cols), (foot_t, foot_c)], gap_mm=7.0, max_cols=1)

    preview_c = np.where(detail_mask, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(body_lo, preview_c, palette, highlight_mask=detail_mask)
    suffix = ("Letrero" if mode == "door" else "Escritorio") if lang == "es" else ("Door Sign" if mode == "door" else "Desk Sign")
    return _finalize_creation(
        filename_stem=f"Sign_{l1}_{mode}",
        display_name=f"{l1} {suffix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="sign",
    )


# ==============================================================================
# 7. PENCIL TOPPER MAKER (1 pieza con clip flexible integrado, cero soportes)
# ==============================================================================


def create_pencil_topper(
    text: str = "M",
    *,
    shape: str = "heart",
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=6, default="M")
    clean_shape = shape if shape in ("heart", "star", "crown", "cat", "butterfly", "paw", "cloud", "circle") else "heart"
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(rim_hex)
    palette = [c1, c2]
    rim_slot = 2
    if c3 != c2 and c3 != c1:
        palette.append(c3)
        rim_slot = 3

    px_mm = 0.25
    ss = 2
    ppm = (1.0 / px_mm) * ss

    topper_w = 34.0 if len(clean_text) <= 2 else min(48.0, 26.0 + 4.5 * len(clean_text))
    topper_h = 34.0
    sleeve_len = 15.0  # Tubo flexible inferior para encajar el lápiz
    sleeve_w = 13.0
    pad_mm = 3.5

    total_w = max(topper_w, sleeve_w) + 2 * pad_mm
    total_h = topper_h + sleeve_len + 2 * pad_mm
    w_hi = int(math.ceil(total_w * ppm))
    h_hi = int(math.ceil(total_h * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    cx_hi = w_hi * 0.5
    bx0 = cx_hi - (topper_w * 0.5) * ppm
    by0 = pad_mm * ppm

    # 1) Silueta de la plaquita superior
    plaque_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = _draw_shape_on(ImageDraw.Draw(plaque_img), clean_shape, bx0, by0, topper_w * ppm, topper_h * ppm, fill=255)
    plaque_lo = np.array(plaque_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128

    # 2) Tubo-clip C horizontal en la parte inferior (Z = 0..10.6 mm, agujero Ø 8.0 mm con ranura flexible arriba)
    #    Cada capa Z del clip se construye con un perfil circular real -> 0 soportes y 0 puentes!
    cx_lo = w_lo * 0.5
    sleeve_y0 = int(round((pad_mm + topper_h - 3.0) / px_mm))
    sleeve_y1 = int(round((pad_mm + topper_h + sleeve_len - 2.0) / px_mm))

    yy, xx = np.ogrid[:h_lo, :w_lo]
    in_sleeve_y = (yy >= sleeve_y0) & (yy <= sleeve_y1)
    dx_mm = np.abs(xx - cx_lo) * px_mm

    # Base del tubo + placa unidos suavemente
    sleeve_foot = in_sleeve_y & (dx_mm <= 6.4)
    base_mask = _pad_clear_border(plaque_lo | sleeve_foot, 2)
    safe_plaque = _erode_square(_pad_clear_border(plaque_lo, 2), 2)

    # Borde y letras sobre la plaquita (Z = 3.0..4.5 mm)
    rim_out = max(2, int(round(0.9 / px_mm)))
    rim_in = max(rim_out + 2, int(round(2.1 / px_mm)))
    rim_lo = _fix_saddles((_erode_disk(plaque_lo, rim_out) & (~_erode_disk(plaque_lo, rim_in))) & safe_plaque) & safe_plaque

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, tbox, ppm, fill=255, stroke_mm=0.30)
    text_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_plaque) & safe_plaque

    detail_lo = _fix_saddles((rim_lo | text_lo) & safe_plaque) & safe_plaque
    detail_cols = np.full((h_lo, w_lo), rim_slot, dtype=np.uint8)
    detail_cols[text_lo] = 2

    # Perfil Z escalonado en 10 pasos para el clip C (Ø interior 8.0 mm centrado en z=5.8 mm, pared 2.3 mm, ranura superior 2.6 mm)
    zc = 5.8
    r_in = 4.05
    r_out = 6.35
    z_breaks = [0.0, 1.8, 3.0, 4.5, 5.8, 7.0, 8.2, 9.2, 10.2]
    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []

    for i in range(len(z_breaks) - 1):
        z0, z1 = z_breaks[i], z_breaks[i + 1]
        zm = 0.5 * (z0 + z1)
        dz = zm - zc
        outer_half = math.sqrt(max(0.0, r_out * r_out - dz * dz)) if abs(dz) < r_out else 0.0
        if zm < 2.2:
            outer_half = max(outer_half, 5.2)  # Base plana firme sobre Z=0
        if abs(dz) < r_in:
            inner_half = math.sqrt(max(0.0, r_in * r_in - dz * dz))
        else:
            inner_half = 0.0
        if zm > 8.0:
            inner_half = max(inner_half, 1.5)  # Ranura flexible arriba (sin puentes ni soportes!)

        sleeve_slice = in_sleeve_y & (dx_mm <= outer_half) & (dx_mm >= inner_half)
        sleeve_slice = _pad_clear_border(sleeve_slice, 2)

        if z1 <= 3.01:
            m = _pad_clear_border(plaque_lo | sleeve_slice, 2)
            layers.append((m, z0, z1, 1))
        elif z0 < 4.51:
            m = _pad_clear_border(detail_lo | sleeve_slice, 2)
            cgrid = np.where(detail_lo, detail_cols, 1).astype(np.uint8)
            layers.append((m, z0, z1, cgrid))
        else:
            if sleeve_slice.any():
                layers.append((sleeve_slice, z0, z1, 1))

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=[plaque_lo], smooth_passes=2)
    preview_c = np.where(detail_lo, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_lo)
    prefix = "Adorno Lápiz" if lang == "es" else "Pencil Topper"
    return _finalize_creation(
        filename_stem=f"PencilTopper_{clean_text}_{clean_shape}",
        display_name=f"{clean_text} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="pencil",
    )


# ==============================================================================
# 8. SCHOOL RULER + DRAWING STENCILS MAKER
# ==============================================================================


def create_school_ruler(
    name: str = "MIA",
    *,
    length_cm: int = 15,  # 10 (Polaroid) o 15 (Snapmaker U1)
    stencil_theme: str = "stars",  # stars | nature | magic
    base_hex: str = "#4EA8DE",
    text_hex: str = "#FFFFFF",
    accent_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_name = sanitize_text(name, max_len=14, default="MIA")
    len_cm = 10 if int(length_cm or 15) <= 10 else 15
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(accent_hex)
    palette = [c1, c2]
    acc_slot = 2
    if c3 != c2 and c3 != c1:
        palette.append(c3)
        acc_slot = 3

    px_mm = 0.28
    ss = 2
    ppm = (1.0 / px_mm) * ss

    # 10 cm -> 104 mm total (cabe exacto en Polaroid 106 mm!) | 15 cm -> 158 mm total (Snapmaker U1)
    ruler_w = 104.0 if len_cm == 10 else 158.0
    ruler_h = 34.0
    pad_mm = 3.0

    w_hi = int(math.ceil((ruler_w + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((ruler_h + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw, bh = ruler_w * ppm, ruler_h * ppm

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    bd.rounded_rectangle((bx0, by0, bx0 + bw, by0 + bh), radius=int(round(3.2 * ppm)), fill=255)

    # Figuras caladas (plantillas para calcar en el cuaderno!) en la franja inferior
    themes = {
        "stars": ["heart", "star", "cloud", "crown"],
        "nature": ["flower", "butterfly", "paw", "cat"],
        "magic": ["star", "rainbow", "heart", "bolt"],
    }
    stencils = themes.get(stencil_theme, themes["stars"])
    n_st = 3 if len_cm == 10 else 4
    st_size = 11.5 * ppm
    st_y = by0 + 23.0 * ppm
    st_start = bx0 + (18.0 if len_cm == 10 else 22.0) * ppm
    st_step = ((ruler_w - (36.0 if len_cm == 10 else 44.0)) / max(1, n_st - 1)) * ppm if n_st > 1 else 0.0
    for i in range(n_st):
        sx = st_start + i * st_step
        _draw_icon_on(bd, stencils[i % len(stencils)], sx, st_y, st_size, fill=0)

    # Agujerito pequeño en el extremo derecho para colgar
    hr = 2.0 * ppm
    bd.ellipse((bx0 + bw - 5.5 * ppm - hr, by0 + bh * 0.5 - hr, bx0 + bw - 5.5 * ppm + hr, by0 + bh * 0.5 + hr), fill=0)

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 1)

    # Marcas reales de centímetros y medios centímetros en el borde superior (Color 3 / accent)
    ticks_img = Image.new("L", (w_hi, h_hi), 0)
    td = ImageDraw.Draw(ticks_img)
    zero_x = bx0 + (2.0 if len_cm == 10 else 4.0) * ppm
    tick_w = max(2, int(round(0.65 * ppm)))
    num_font = _load_bold_font(int(round(3.8 * ppm)))

    for half_cm in range(len_cm * 2 + 1):
        mm_val = half_cm * 5.0
        tx = zero_x + mm_val * ppm
        is_cm = (half_cm % 2 == 0)
        th = (5.2 if is_cm else 3.2) * ppm
        td.rectangle((tx - tick_w * 0.5, by0 + 0.6 * ppm, tx + tick_w * 0.5, by0 + 0.6 * ppm + th), fill=255)
        if is_cm:
            lbl = str(half_cm // 2)
            bb = td.textbbox((0, 0), lbl, font=num_font)
            tw = bb[2] - bb[0]
            td.text((tx - tw * 0.5 - bb[0], by0 + 6.2 * ppm - bb[1]), lbl, fill=255, font=num_font)

    # Nombre de Mia en la franja central (Color 2)
    name_img = Image.new("L", (w_hi, h_hi), 0)
    _draw_fitted_text(
        ImageDraw.Draw(name_img),
        clean_name,
        (bx0 + 10.0 * ppm, by0 + 10.6 * ppm, bx0 + bw - 12.0 * ppm, by0 + 16.8 * ppm),
        ppm,
        fill=255,
        stroke_mm=0.22,
    )

    ticks_lo = _fix_saddles((np.array(ticks_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    name_lo = _fix_saddles((np.array(name_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    detail_lo = _fix_saddles((ticks_lo | name_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), acc_slot, dtype=np.uint8)
    detail_cols[name_lo] = 2

    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, 2.0, 1),
            (detail_lo, 2.0, 2.8, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask],
        smooth_passes=1,
    )

    preview_c = np.where(detail_lo, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_lo)
    prefix = f"Regla {len_cm}cm" if lang == "es" else f"{len_cm}cm Ruler"
    return _finalize_creation(
        filename_stem=f"Ruler_{clean_name}_{len_cm}cm",
        display_name=f"{clean_name} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="ruler",
    )


# ==============================================================================
# 9. 3D STAMP MAKER (Texto o Imagen PNG/JPG -> Sello espejado + Mango encajable)
# ==============================================================================


def create_stamp_3d(
    *,
    mode: str = "text",  # text | image
    text: str = "MIA",
    icon: str = "star",
    frame: str = "circle",  # circle | rect | heart | star
    image_b64: str | None = None,
    mirror: bool = True,
    include_handle: bool = True,
    base_hex: str = "#845EF7",
    relief_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(relief_hex)
    palette = [c1] if c2 == c1 else [c1, c2]
    rel_slot = 2 if c2 != c1 else 1

    px_mm = 0.28
    ss = 2
    ppm = (1.0 / px_mm) * ss
    stamp_mm = 46.0
    pad_mm = 4.0

    w_hi = int(math.ceil((stamp_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((stamp_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw = bh = stamp_mm * ppm

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    if frame == "rect":
        bd.rounded_rectangle((bx0, by0 + bh * 0.14, bx0 + bw, by0 + bh * 0.86), radius=int(6 * ppm), fill=255)
        tbox = (bx0 + 4 * ppm, by0 + bh * 0.22, bx0 + bw - 4 * ppm, by0 + bh * 0.78)
    elif frame in ("heart", "star"):
        tbox = _draw_shape_on(bd, frame, bx0, by0, bw, bh, fill=255)
    else:
        tbox = _draw_shape_on(bd, "circle", bx0, by0, bw, bh, fill=255)

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    relief_img = Image.new("L", (w_hi, h_hi), 0)
    clean_label = sanitize_text(text, max_len=10, default="MIA")

    if mode == "image" and image_b64:
        raw_b64 = image_b64.split(",", 1)[1] if "," in image_b64 else image_b64
        up = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGBA")
        # Componer sobre blanco para que píxeles oscuros (o opacos en PNG) formen el relieve
        bg = Image.new("RGBA", up.size, (255, 255, 255, 255))
        comp = Image.alpha_composite(bg, up).convert("L")
        arr_l = np.array(comp)
        # Umbral automático de Otsu / media adaptativa
        thresh = max(70, min(210, int(arr_l.mean() * 0.82)))
        dark = arr_l < thresh
        if dark.sum() < 20:
            # Si era un dibujo claro sobre fondo oscuro, invertir
            dark = arr_l > 160
        if dark.sum() < 20:
            raise ValueError("No se detectó dibujo en la imagen." if lang == "es" else "No drawing detected in that image.")
        ys, xs = np.nonzero(dark)
        crop_m = Image.fromarray(dark[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].astype(np.uint8) * 255)
        fit_w = int(round((tbox[2] - tbox[0]) * 0.92))
        fit_h = int(round((tbox[3] - tbox[1]) * 0.92))
        crop_m.thumbnail((max(16, fit_w), max(16, fit_h)), Image.Resampling.LANCZOS)
        ox = int(round(0.5 * (tbox[0] + tbox[2]) - crop_m.width * 0.5))
        oy = int(round(0.5 * (tbox[1] + tbox[3]) - crop_m.height * 0.5))
        relief_img.paste(crop_m, (ox, oy))
        clean_label = "Imagen" if lang == "es" else "Image"
    else:
        rd = ImageDraw.Draw(relief_img)
        if icon and icon != "none":
            ic_sz = (tbox[3] - tbox[1]) * 0.36
            _draw_icon_on(rd, icon, 0.5 * (tbox[0] + tbox[2]), tbox[1] + ic_sz * 0.55, ic_sz, fill=255)
            txt_box2 = (tbox[0], tbox[1] + ic_sz * 1.05, tbox[2], tbox[3])
            _draw_fitted_text(rd, clean_label, txt_box2, ppm, fill=255, stroke_mm=0.38)
        else:
            _draw_fitted_text(rd, clean_label, tbox, ppm, fill=255, stroke_mm=0.40)

    if mirror:
        relief_img = relief_img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    rim_lo = _erode_disk(base_mask, max(2, int(round(1.1 / px_mm)))) & (~_erode_disk(base_mask, max(4, int(round(2.4 / px_mm)))))
    rel_lo = (np.array(relief_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) | rim_lo
    rel_lo = _fix_saddles(rel_lo & safe_inner) & safe_inner

    # Si lleva mango encajable, abrimos un encaje cuadrado 10.6x10.6 mm en la cara inferior (Z=0..2.2 mm)
    stamp_layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []
    if include_handle:
        yy, xx = np.ogrid[:h_lo, :w_lo]
        cy_lo, cx_lo = h_lo * 0.5, w_lo * 0.5
        half_sock = 5.3 / px_mm
        socket = (np.abs(xx - cx_lo) <= half_sock) & (np.abs(yy - cy_lo) <= half_sock) & safe_inner
        stamp_layers.append((_pad_clear_border(base_mask & (~socket), 2), 0.0, 2.2, 1))
        stamp_layers.append((base_mask, 2.2, 4.4, 1))
        stamp_layers.append((rel_lo, 4.4, 7.0, rel_slot))
    else:
        stamp_layers.append((base_mask, 0.0, 4.0, 1))
        stamp_layers.append((rel_lo, 4.0, 6.6, rel_slot))

    stamp_t, stamp_c = extrude_layer_stack(stamp_layers, px_mm=px_mm, smooth_masks=[base_mask, rel_lo], smooth_passes=2)
    parts: list[tuple[np.ndarray, np.ndarray]] = [(stamp_t, stamp_c)]

    if include_handle:
        # Mango ergonómico de revolución que imprime parado desde Z=0 (cero soportes!) y encaja atrás
        handle_profile = [
            (9.5, 0.0),    # Pomito redondo cómodo en Z=0
            (11.0, 4.0),
            (10.5, 8.0),
            (6.0, 13.5),   # Cuello ergonómico a 45°
            (5.0, 18.0),
            (5.0, 20.5),   # Pivote encajable (Ø 10.0 mm entra en hueco 10.6 mm!)
        ]
        ht, hc = _make_revolved_solid(handle_profile, segments=32, color_slot=1)
        parts.append((ht, hc))

    final_t, final_c = _place_side_by_side(parts, gap_mm=7.0, max_cols=2)
    preview_c = np.where(rel_lo, rel_slot, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=rel_lo)
    prefix = "Sello" if lang == "es" else "Stamp"
    return _finalize_creation(
        filename_stem=f"Stamp_{clean_label}_{frame}",
        display_name=f"{clean_label} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="stamp",
    )


# ==============================================================================
# 10. FRIENDSHIP BRACELET LETTER BEADS MAKER (Túnel horizontal 3.4 mm)
# ==============================================================================


def create_bracelet_beads(
    text: str = "MIA",
    *,
    shape: str = "cube",  # cube | heart | circle | star
    bead_mm: float = 12.0,
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    lang: str = "en",
) -> LoadedModel:
    cleaned = re.sub(r"[^0-9A-Za-zÁÉÍÓÚáéíóúÑñ♥★]", "", (text or "").upper()).strip()
    if not cleaned:
        cleaned = "MIA"
    chars = list(cleaned[:10])

    clean_shape = shape if shape in ("cube", "heart", "circle", "star") else "cube"
    sz_mm = max(10.5, min(16.0, float(bead_mm or 12.0)))
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    palette = [c1] if c2 == c1 else [c1, c2]
    let_slot = 2 if c2 != c1 else 1

    px_mm = 0.22
    ss = 2
    ppm = (1.0 / px_mm) * ss
    pad_mm = 1.6

    w_hi = int(math.ceil((sz_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((sz_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw = bh = sz_mm * ppm

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    if clean_shape == "cube":
        bd.rounded_rectangle((bx0, by0, bx0 + bw, by0 + bh), radius=int(round(2.4 * ppm)), fill=255)
        tbox = (bx0 + bw * 0.14, by0 + bh * 0.14, bx0 + bw * 0.86, by0 + bh * 0.86)
    else:
        tbox = _draw_shape_on(bd, clean_shape, bx0, by0, bw, bh, fill=255)

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    # Túnel horizontal para hilo elástico (3.4 mm de ancho × 3.4 mm de alto en Z=2.3..5.7 mm)
    yy = np.arange(h_lo)[:, None]
    cy_lo = h_lo * 0.5
    tunnel_band = np.abs(yy - cy_lo) <= (1.7 / px_mm)
    mid_mask = _pad_clear_border(base_mask & (~np.broadcast_to(tunnel_band, (h_lo, w_lo))), 2)

    parts: list[tuple[np.ndarray, np.ndarray]] = []
    first_let_lo = None

    for ch in chars:
        let_img = Image.new("L", (w_hi, h_hi), 0)
        ld = ImageDraw.Draw(let_img)
        if ch == "♥":
            _draw_icon_on(ld, "heart", w_hi * 0.5, h_hi * 0.5, bw * 0.55, fill=255)
        elif ch == "★":
            _draw_icon_on(ld, "star", w_hi * 0.5, h_hi * 0.5, bw * 0.58, fill=255)
        else:
            _draw_fitted_text(ld, ch, tbox, ppm, fill=255, stroke_mm=0.28)
        let_lo = _fix_saddles((np.array(let_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
        if first_let_lo is None:
            first_let_lo = let_lo

        bt, bc = extrude_layer_stack(
            [
                (base_mask, 0.0, 2.3, 1),
                (mid_mask, 2.3, 5.7, 1),
                (base_mask, 5.7, 8.0, 1),
                (let_lo, 8.0, 9.0, let_slot),
            ],
            px_mm=px_mm,
            smooth_masks=[base_mask, let_lo],
            smooth_passes=2,
        )
        parts.append((bt, bc))

    max_cols = min(5, len(parts))
    final_t, final_c = _place_side_by_side(parts, gap_mm=4.5, max_cols=max_cols)

    hl = first_let_lo if first_let_lo is not None else np.zeros_like(base_mask, dtype=bool)
    preview_c = np.where(hl, let_slot, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=hl)
    label_word = "".join(chars)
    prefix = "Cuentas" if lang == "es" else "Beads"
    return _finalize_creation(
        filename_stem=f"Beads_{label_word}_{clean_shape}",
        display_name=f"{label_word} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="beads",
    )


# ==============================================================================
# 11. AWARD MEDALS & 4-COLOR COASTERS
# ==============================================================================


def create_medal_or_coaster(
    *,
    mode: str = "medal",  # medal | coaster
    title: str = "#1",
    subtitle: str = "BEST FRIEND",
    shape: str = "scallop",  # scallop | circle | star | flower | hexagon
    icon: str = "trophy",    # trophy | star | heart | crown | paw | flower | rainbow
    base_hex: str = "#FFB703",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FF5D8F",
    accent_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(rim_hex)
    c4 = _normalize_hex_color(accent_hex)
    palette = [c1]
    for cx in (c2, c3, c4):
        if cx not in palette and len(palette) < 4:
            palette.append(cx)
    s_text = palette.index(c2) + 1 if c2 in palette else 1
    s_rim = palette.index(c3) + 1 if c3 in palette else s_text
    s_acc = palette.index(c4) + 1 if c4 in palette else s_rim

    px_mm = 0.30
    ss = 2
    ppm = (1.0 / px_mm) * ss

    diam_mm = 64.0 if mode == "medal" else 88.0
    extra_top = 11.0 if mode == "medal" else 0.0
    pad_mm = 4.0

    w_hi = int(math.ceil((diam_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((diam_mm + extra_top + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0 = pad_mm * ppm
    by0 = (pad_mm + extra_top) * ppm
    bw = bh = diam_mm * ppm
    cx, cy = bx0 + bw * 0.5, by0 + bh * 0.5

    clean_shape = shape if shape in ("scallop", "circle", "star", "flower", "hexagon") else ("scallop" if mode == "medal" else "circle")

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    _draw_shape_on(bd, clean_shape, bx0, by0, bw, bh, fill=255)

    slot_excl = np.zeros((h_lo, w_lo), dtype=bool)
    if mode == "medal":
        # Orejita superior con ranura para listón de medalla
        tab_w, tab_h = 24.0 * ppm, 13.0 * ppm
        bd.rounded_rectangle((cx - tab_w * 0.5, by0 - 9.0 * ppm, cx + tab_w * 0.5, by0 + 6.0 * ppm), radius=int(4.5 * ppm), fill=255)
        # Ranura para listón (16 x 3.8 mm)
        sl_w, sl_h = 16.0 * ppm, 3.8 * ppm
        bd.rounded_rectangle((cx - sl_w * 0.5, by0 - 6.2 * ppm, cx + sl_w * 0.5, by0 - 6.2 * ppm + sl_h), radius=int(1.6 * ppm), fill=0)
        yy, xx = np.ogrid[:h_lo, :w_lo]
        slot_excl = (yy < (by0 + 5.0 * ppm) / ss)

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    rim_out = max(3, int(round(1.4 / px_mm)))
    rim_in = max(rim_out + 3, int(round(4.0 / px_mm)))
    rim_lo = _fix_saddles((_erode_disk(base_mask, rim_out) & (~_erode_disk(base_mask, rim_in))) & (~slot_excl) & safe_inner) & safe_inner

    t_img = Image.new("L", (w_hi, h_hi), 0)
    a_img = Image.new("L", (w_hi, h_hi), 0)
    r_img = Image.new("L", (w_hi, h_hi), 0)
    td = ImageDraw.Draw(t_img)
    ad = ImageDraw.Draw(a_img)
    rd = ImageDraw.Draw(r_img)

    clean_title = sanitize_text(title, max_len=10, default="#1" if mode == "medal" else "MIA")
    clean_sub = sanitize_text(subtitle, max_len=14, default="")

    if mode == "medal":
        if icon and icon != "none":
            _draw_icon_on(ad, icon, cx, cy - bh * 0.21, bh * 0.24, fill=255)
            _draw_fitted_text(td, clean_title, (cx - bw * 0.34, cy - bh * 0.04, cx + bw * 0.34, cy + bh * 0.19), ppm, fill=255, stroke_mm=0.38)
        else:
            _draw_fitted_text(td, clean_title, (cx - bw * 0.34, cy - bh * 0.20, cx + bw * 0.34, cy + bh * 0.14), ppm, fill=255, stroke_mm=0.40)
        if clean_sub:
            _draw_fitted_text(rd, clean_sub, (cx - bw * 0.32, cy + bh * 0.18, cx + bw * 0.32, cy + bh * 0.34), ppm, fill=255, stroke_mm=0.28)
        display_name = f"{clean_title} {'Medalla' if lang == 'es' else 'Medal'}"
        stem = f"Medal_{clean_title}"
    else:
        # Portavasos multicolor (anillos arcoíris o ícono grande + nombre)
        if icon == "rainbow":
            for idx_ring, (rad_f, target_d) in enumerate([(0.36, rd), (0.27, ad), (0.18, td)]):
                rr = bw * rad_f
                w_ring = max(4, int(round(4.6 * ppm)))
                target_d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=255, width=w_ring)
            if clean_title:
                _draw_fitted_text(td, clean_title, (cx - bw * 0.22, cy - bh * 0.11, cx + bw * 0.22, cy + bh * 0.11), ppm, fill=255, stroke_mm=0.32)
        else:
            if icon and icon != "none":
                _draw_icon_on(ad, icon, cx, cy - bh * 0.08 if clean_title else cy, bh * 0.38, fill=255)
            if clean_title:
                _draw_fitted_text(td, clean_title, (cx - bw * 0.32, cy + bh * 0.14, cx + bw * 0.32, cy + bh * 0.33), ppm, fill=255, stroke_mm=0.35)
        display_name = f"{clean_title} {'Portavasos' if lang == 'es' else 'Coaster'}"
        stem = f"Coaster_{clean_title}_{clean_shape}"

    t_lo = _fix_saddles((np.array(t_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    a_lo = _fix_saddles((np.array(a_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    r_lo = _fix_saddles(((np.array(r_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) | rim_lo) & safe_inner) & safe_inner

    detail_mask = _fix_saddles((r_lo | a_lo | t_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    detail_cols[a_lo] = s_acc
    detail_cols[t_lo] = s_text

    base_h = 3.0 if mode == "medal" else 3.4
    rel_h = 4.6 if mode == "medal" else 4.4  # Portavasos con relieve cómodo de 1.0 mm
    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, base_h, 1),
            (detail_mask, base_h, rel_h, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, detail_mask],
        smooth_passes=2,
    )

    preview_c = np.where(detail_mask, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_mask)
    return _finalize_creation(
        filename_stem=stem,
        display_name=display_name,
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="medal",
    )


# ==============================================================================
# 12. SHOE CHARMS / CROCS JIBBITZ MAKER (2 piezas encajables sin soportes)
# ==============================================================================


def create_shoe_charm(
    text: str = "M",
    *,
    shape: str = "circle",  # circle | heart | star | cloud | cat | butterfly | flower | rainbow
    icon: str = "none",
    base_hex: str = "#2EC4B6",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FF5D8F",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=5, default="")
    clean_shape = shape if shape in ("circle", "heart", "star", "cloud", "cat", "butterfly", "flower", "rainbow") else "circle"
    clean_icon = icon if icon in ("none", "heart", "star", "crown", "paw", "flower", "butterfly", "sparkle", "lightning", "smiley") else "none"
    if not clean_text and clean_icon == "none":
        clean_text = "M"

    c1 = _normalize_hex_color(base_hex)
    c2 = _normalize_hex_color(text_hex)
    c3 = _normalize_hex_color(rim_hex)
    palette = [c1]
    for cx in (c2, c3):
        if cx not in palette:
            palette.append(cx)
    s_txt = palette.index(c2) + 1
    s_rim = palette.index(c3) + 1

    px_mm = 0.22
    ss = 2
    ppm = (1.0 / px_mm) * ss
    charm_mm = 28.0
    pad_mm = 2.5

    w_hi = int(math.ceil((charm_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((charm_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw = bh = charm_mm * ppm

    body_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = _draw_shape_on(ImageDraw.Draw(body_img), clean_shape, bx0, by0, bw, bh, fill=255)
    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    rim_out = max(2, int(round(0.8 / px_mm)))
    rim_in = max(rim_out + 2, int(round(1.9 / px_mm)))
    rim_lo = _fix_saddles((_erode_disk(base_mask, rim_out) & (~_erode_disk(base_mask, rim_in))) & safe_inner) & safe_inner

    fg_img = Image.new("L", (w_hi, h_hi), 0)
    fd = ImageDraw.Draw(fg_img)
    if clean_icon != "none" and not clean_text:
        _draw_icon_on(fd, clean_icon, 0.5 * (tbox[0] + tbox[2]), 0.5 * (tbox[1] + tbox[3]), min(tbox[2] - tbox[0], tbox[3] - tbox[1]) * 0.85, fill=255)
    else:
        _draw_fitted_text(fd, clean_text, tbox, ppm, fill=255, stroke_mm=0.25)

    fg_lo = _fix_saddles((np.array(fg_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    detail_mask = _fix_saddles((rim_lo | fg_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    detail_cols[fg_lo] = s_txt

    # Encaje trasero circular (Ø 6.5 mm × 1.8 mm) para pegar/encajar el botón Crocs
    socket = _add_magnet_pocket(base_mask, px_mm, pocket_diam_mm=6.5)
    charm_t, charm_c = extrude_layer_stack(
        [
            (_pad_clear_border(base_mask & (~socket), 2), 0.0, 1.8, 1),
            (base_mask, 1.8, 3.4, 1),
            (detail_mask, 3.4, 4.6, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, detail_mask],
        smooth_passes=2,
    )

    # Botón estándar Crocs parado desde Z=0 (cero soportes!):
    # Base disco Ø 12.2 mm -> chamfer 45° -> tallo Ø 6.8 mm (alto 4.8 mm) -> pivote Ø 6.1 mm (encaja atrás!)
    stud_profile = [
        (6.1, 0.0),
        (6.1, 1.8),
        (3.4, 4.0),
        (3.4, 8.2),
        (3.05, 8.5),
        (3.05, 10.1),
    ]
    stud_t, stud_c = _make_revolved_solid(stud_profile, segments=32, color_slot=1)

    final_t, final_c = _place_side_by_side([(charm_t, charm_c), (stud_t, stud_c)], gap_mm=6.0, max_cols=2)
    preview_c = np.where(detail_mask, detail_cols, 1).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_mask)

    tag = clean_text or clean_icon.capitalize()
    prefix = "Dije Crocs" if lang == "es" else "Shoe Charm"
    return _finalize_creation(
        filename_stem=f"ShoeCharm_{tag}_{clean_shape}",
        display_name=f"{tag} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="charm",
    )


# ==============================================================================
# Despachador unificado para POST /api/create-studio
# ==============================================================================


def create_studio_model(payload: dict[str, Any], lang: str = "en") -> LoadedModel:
    kind = str(payload.get("kind", "keychain")).strip().lower()

    if kind == "keychain":
        return create_keychain_pro(
            text=str(payload.get("text", "MIA")),
            shape=str(payload.get("shape", "pill")),
            icon=str(payload.get("icon", "none")),
            include_ring=bool(payload.get("include_ring", True)),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=payload.get("rim_hex"),
            icon_hex=payload.get("icon_hex"),
            lang=lang,
        )

    if kind == "doodle":
        return create_doodle_3d(
            image_b64=str(payload.get("image_b64", "")),
            title=str(payload.get("title", "My Drawing")),
            style=str(payload.get("style", "keychain")),
            palette_hex=payload.get("palette_hex"),
            base_hex=str(payload.get("base_hex", "#FFFFFF")),
            size_mm=float(payload.get("size_mm", 68.0) or 68.0),
            lang=lang,
        )

    if kind == "pixel":
        return create_pixel_art_3d(
            grid=payload.get("grid") or [],
            title=str(payload.get("title", "Pixel Art")),
            palette_hex=payload.get("palette_hex"),
            style=str(payload.get("style", "keychain")),
            stepped_relief=bool(payload.get("stepped_relief", True)),
            lang=lang,
        )

    if kind == "cutter":
        return create_cookie_cutter(
            shape=str(payload.get("shape", "heart")),
            size_mm=float(payload.get("size_mm", 70.0) or 70.0),
            include_stamp=bool(payload.get("include_stamp", True)),
            stamp_text=str(payload.get("stamp_text", "")),
            custom_image_b64=payload.get("custom_image_b64"),
            cutter_hex=str(payload.get("cutter_hex", "#FF5D8F")),
            stamp_hex=str(payload.get("stamp_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "bookmark":
        return create_bookmark(
            text=str(payload.get("text", "MIA")),
            top_shape=str(payload.get("top_shape", "heart")),
            include_clip=bool(payload.get("include_clip", True)),
            base_hex=str(payload.get("base_hex", "#9B72F2")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            accent_hex=str(payload.get("accent_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "sign":
        return create_name_sign(
            line1=str(payload.get("line1", "MIA'S ROOM")),
            line2=str(payload.get("line2", "")),
            mode=str(payload.get("mode", "door")),
            side_icon=str(payload.get("side_icon", "star")),
            hanging_holes=bool(payload.get("hanging_holes", True)),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            icon_hex=str(payload.get("icon_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "pencil":
        return create_pencil_topper(
            text=str(payload.get("text", "M")),
            shape=str(payload.get("shape", "heart")),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "ruler":
        return create_school_ruler(
            name=str(payload.get("name", "MIA")),
            length_cm=int(payload.get("length_cm", 15) or 15),
            stencil_theme=str(payload.get("stencil_theme", "stars")),
            base_hex=str(payload.get("base_hex", "#4EA8DE")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            accent_hex=str(payload.get("accent_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "stamp":
        return create_stamp_3d(
            mode=str(payload.get("mode", "text")),
            text=str(payload.get("text", "MIA")),
            icon=str(payload.get("icon", "star")),
            frame=str(payload.get("frame", "circle")),
            image_b64=payload.get("image_b64"),
            mirror=bool(payload.get("mirror", True)),
            include_handle=bool(payload.get("include_handle", True)),
            base_hex=str(payload.get("base_hex", "#845EF7")),
            relief_hex=str(payload.get("relief_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "beads":
        return create_bracelet_beads(
            text=str(payload.get("text", "MIA")),
            shape=str(payload.get("shape", "cube")),
            bead_mm=float(payload.get("bead_mm", 12.0) or 12.0),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            lang=lang,
        )

    if kind == "medal":
        return create_medal_or_coaster(
            mode=str(payload.get("mode", "medal")),
            title=str(payload.get("title", "#1")),
            subtitle=str(payload.get("subtitle", "BEST FRIEND")),
            shape=str(payload.get("shape", "scallop")),
            icon=str(payload.get("icon", "trophy")),
            base_hex=str(payload.get("base_hex", "#FFB703")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FF5D8F")),
            accent_hex=str(payload.get("accent_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "charm":
        return create_shoe_charm(
            text=str(payload.get("text", "M")),
            shape=str(payload.get("shape", "circle")),
            icon=str(payload.get("icon", "none")),
            base_hex=str(payload.get("base_hex", "#2EC4B6")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FF5D8F")),
            lang=lang,
        )

    from core.creative_makers_v2 import create_studio_model_v2

    v2_res = create_studio_model_v2(kind, payload, lang=lang)
    if v2_res is not None:
        return v2_res

    raise ValueError(f"Tipo de creador desconocido: {kind}")

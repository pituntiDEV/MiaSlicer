"""
Creador mágico de Llaveros 3D con Nombre para MiaSlicer (2 colores automáticos).

Genera mallas 3D 100% cerradas (2-manifold exacto de 2 niveles de altura, sin caras internas)
con:
- 4 formas divertidas: etiqueta redondeada ("pill"), corazón ("heart"), estrella ("star") y nube ("cloud")
- Aro integrado con orificio de 4.8 mm para llavero o mochila (opcional)
- Base sólida de 3.0 mm (Color 1) + letras en relieve y borde decorativo hasta 4.6 mm (Color 2)
- Suavizado vectorial de contornos en NumPy puro (sin dependencias externas)
- Exportación directa a .3mf multicolor reutilizable en MiaSlicer y OrcaSlicer + miniatura PNG 300x300
"""

from __future__ import annotations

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
KEYCHAINS_DIR = ROOT_DIR / "workspace" / "keychains"

FONT_CANDIDATES = [
    pathlib.Path(r"C:\Windows\Fonts\comicbd.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\segoeuib.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\arialbd.ttf"),
    pathlib.Path(r"C:\Windows\Fonts\calibrib.ttf"),
]

VALID_SHAPES = ("pill", "heart", "star", "cloud")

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


def sanitize_keychain_text(raw: str) -> str:
    cleaned = re.sub(r"[^0-9A-Za-zÁÉÍÓÚáéíóúÑñÜü ♥★!.\-]", "", (raw or "")).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        return "MIA"
    return cleaned[:12].strip() or "MIA"


def _load_bold_font(px_size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    size = max(12, int(px_size))
    for fp in FONT_CANDIDATES:
        if fp.exists():
            try:
                return ImageFont.truetype(str(fp), size=size)
            except Exception:
                continue
    return ImageFont.load_default()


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
    """Elimina vértices silla diagonales [[1,0],[0,1]] para que el contorno tenga grado 2 exacto."""
    m = mask.copy()
    for _ in range(4):
        s1 = m[:-1, :-1] & (~m[:-1, 1:]) & (~m[1:, :-1]) & m[1:, 1:]
        s2 = (~m[:-1, :-1]) & m[:-1, 1:] & m[1:, :-1] & (~m[1:, 1:])
        if not (s1.any() or s2.any()):
            break
        m[:-1, 1:] |= s1
        m[:-1, :-1] |= s2
    return m


def _smooth_mask_boundary(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    orig_vx: np.ndarray,
    orig_vy: np.ndarray,
    px_mm: float,
    passes: int = 2,
) -> None:
    """Suaviza en sitio los vértices del borde de `mask` manteniendo celdas estrictamente convexas."""
    h, w = mask.shape
    h_edge = mask[:-1, :] ^ mask[1:, :]
    v_edge = mask[:, :-1] ^ mask[:, 1:]
    max_shift = 0.35 * px_mm
    alpha = 0.35

    for _ in range(passes):
        sum_x = np.zeros_like(vx)
        sum_y = np.zeros_like(vy)
        deg = np.zeros_like(vx)

        # Aristas horizontales (vr, c) -- (vr, c+1) para vr in 1..H-1, c in 0..W-1
        sum_x[1:h, :w] += np.where(h_edge, vx[1:h, 1 : w + 1], 0.0)
        sum_y[1:h, :w] += np.where(h_edge, vy[1:h, 1 : w + 1], 0.0)
        deg[1:h, :w] += h_edge

        sum_x[1:h, 1 : w + 1] += np.where(h_edge, vx[1:h, :w], 0.0)
        sum_y[1:h, 1 : w + 1] += np.where(h_edge, vy[1:h, :w], 0.0)
        deg[1:h, 1 : w + 1] += h_edge

        # Aristas verticales (r, vc) -- (r+1, vc) para r in 0..H-1, vc in 1..W-1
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


def _emit_cap_tris(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    z_val: float,
    upward: bool,
) -> np.ndarray:
    rs, cs = np.nonzero(mask)
    n = len(rs)
    if n == 0:
        return np.zeros((0, 3, 3), dtype=np.float32)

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
    return np.concatenate([t1, t2], axis=0).astype(np.float32)


def _emit_wall_quads(
    p0x: np.ndarray,
    p0y: np.ndarray,
    p1x: np.ndarray,
    p1y: np.ndarray,
    z_lo: float,
    z_hi: float,
) -> np.ndarray:
    n = len(p0x)
    if n == 0:
        return np.zeros((0, 3, 3), dtype=np.float32)
    zlo = np.full(n, z_lo, dtype=np.float32)
    zhi = np.full(n, z_hi, dtype=np.float32)

    a = np.stack([p0x, p0y, zlo], axis=1)
    b = np.stack([p1x, p1y, zlo], axis=1)
    c = np.stack([p1x, p1y, zhi], axis=1)
    d = np.stack([p0x, p0y, zhi], axis=1)

    t1 = np.stack([a, b, c], axis=1)
    t2 = np.stack([a, c, d], axis=1)
    return np.concatenate([t1, t2], axis=0).astype(np.float32)


def _emit_perimeter_walls(
    mask: np.ndarray,
    vx: np.ndarray,
    vy: np.ndarray,
    z_lo: float,
    z_hi: float,
) -> np.ndarray:
    chunks: list[np.ndarray] = []

    # Pared derecha (+X): mask[r, c] & ~mask[r, c+1], borde BR -> TR
    r_right, c_right = np.nonzero(mask[:, :-1] & (~mask[:, 1:]))
    if len(r_right):
        chunks.append(
            _emit_wall_quads(
                vx[r_right + 1, c_right + 1],
                vy[r_right + 1, c_right + 1],
                vx[r_right, c_right + 1],
                vy[r_right, c_right + 1],
                z_lo,
                z_hi,
            )
        )

    # Pared izquierda (-X): mask[r, c] & ~mask[r, c-1], borde TL -> BL
    r_left, c_left_raw = np.nonzero(mask[:, 1:] & (~mask[:, :-1]))
    if len(r_left):
        c_left = c_left_raw + 1
        chunks.append(
            _emit_wall_quads(
                vx[r_left, c_left],
                vy[r_left, c_left],
                vx[r_left + 1, c_left],
                vy[r_left + 1, c_left],
                z_lo,
                z_hi,
            )
        )

    # Pared norte/atrás (+Y): mask[r, c] & ~mask[r-1, c], borde TR -> TL
    r_north_raw, c_north = np.nonzero(mask[1:, :] & (~mask[:-1, :]))
    if len(r_north_raw):
        r_north = r_north_raw + 1
        chunks.append(
            _emit_wall_quads(
                vx[r_north, c_north + 1],
                vy[r_north, c_north + 1],
                vx[r_north, c_north],
                vy[r_north, c_north],
                z_lo,
                z_hi,
            )
        )

    # Pared sur/frente (-Y): mask[r, c] & ~mask[r+1, c], borde BL -> BR
    r_south, c_south = np.nonzero(mask[:-1, :] & (~mask[1:, :]))
    if len(r_south):
        chunks.append(
            _emit_wall_quads(
                vx[r_south + 1, c_south],
                vy[r_south + 1, c_south],
                vx[r_south + 1, c_south + 1],
                vy[r_south + 1, c_south + 1],
                z_lo,
                z_hi,
            )
        )

    if not chunks:
        return np.zeros((0, 3, 3), dtype=np.float32)
    return np.concatenate(chunks, axis=0)


def _draw_heart_polygon(cx: float, cy: float, width_px: float, height_px: float, steps: int = 160) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    # Curva paramétrica clásica de corazón gordito y simétrico
    xs_raw: list[float] = []
    ys_raw: list[float] = []
    for i in range(steps):
        t = (2.0 * math.pi * i) / steps
        x = 16.0 * (math.sin(t) ** 3)
        y = 13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)
        xs_raw.append(x)
        ys_raw.append(-y)  # PIL Y crece hacia abajo

    min_x, max_x = min(xs_raw), max(xs_raw)
    min_y, max_y = min(ys_raw), max(ys_raw)
    sx = width_px / max(max_x - min_x, 1e-6)
    sy = height_px / max(max_y - min_y, 1e-6)
    mid_x = 0.5 * (min_x + max_x)
    mid_y = 0.5 * (min_y + max_y)
    for x, y in zip(xs_raw, ys_raw):
        pts.append((cx + (x - mid_x) * sx, cy + (y - mid_y) * sy))
    return pts


def _draw_star_polygon(cx: float, cy: float, outer_r: float, inner_r: float) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in range(10):
        ang = -math.pi / 2.0 + i * (math.pi / 5.0)
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    return pts


def _build_keychain_masks(
    text: str,
    shape: str,
    include_ring: bool,
    px_mm: float = 0.28,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Construye `base_mask` (Color 1) y `detail_mask` (Color 2: letras + borde decorativo)
    a `px_mm` por píxel con supersampling 2x para curvas suaves.
    """
    ss = 2
    ppm = (1.0 / px_mm) * ss  # píxeles supersampled por mm
    n_chars = len(text)

    # Dimensiones del cuerpo en mm y caja segura para el texto
    if shape == "heart":
        body_w_mm = max(62.0, min(78.0, 56.0 + 2.2 * n_chars))
        body_h_mm = 56.0
        ring_mode = "left_upper"
    elif shape == "star":
        body_w_mm = max(66.0, min(78.0, 62.0 + 1.8 * n_chars))
        body_h_mm = body_w_mm * 0.96
        ring_mode = "top_star"
    elif shape == "cloud":
        body_w_mm = max(68.0, min(86.0, 52.0 + 3.6 * n_chars))
        body_h_mm = 45.0
        ring_mode = "left_mid"
    else:  # pill
        body_w_mm = max(54.0, min(88.0, 26.0 + 6.4 * n_chars))
        body_h_mm = 32.0
        ring_mode = "left_mid"

    ring_outer_r_mm = 6.8
    ring_hole_r_mm = 2.45
    ring_extra_left_mm = 9.0 if (include_ring and ring_mode != "top_star") else 0.0
    ring_extra_top_mm = 8.5 if (include_ring and ring_mode == "top_star") else 0.0
    pad_mm = 4.0

    total_w_mm = body_w_mm + ring_extra_left_mm + 2.0 * pad_mm
    total_h_mm = body_h_mm + ring_extra_top_mm + 2.0 * pad_mm

    w_hi = int(math.ceil(total_w_mm * ppm))
    h_hi = int(math.ceil(total_h_mm * ppm))
    # Asegurar pares para downsampling exacto 2x
    w_hi += w_hi % ss
    h_hi += h_hi % ss

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bdraw = ImageDraw.Draw(body_img)

    body_x0 = (pad_mm + ring_extra_left_mm) * ppm
    body_y0 = (pad_mm + ring_extra_top_mm) * ppm
    body_w = body_w_mm * ppm
    body_h = body_h_mm * ppm
    body_cx = body_x0 + body_w * 0.5
    body_cy = body_y0 + body_h * 0.5

    if shape == "pill":
        rad = int(round(body_h * 0.48))
        bdraw.rounded_rectangle(
            (body_x0, body_y0, body_x0 + body_w, body_y0 + body_h),
            radius=rad,
            fill=255,
        )
        text_box = (
            body_x0 + body_h * 0.30,
            body_y0 + body_h * 0.16,
            body_x0 + body_w - body_h * 0.30,
            body_y0 + body_h * 0.84,
        )
        ring_cx = body_x0 - 2.0 * ppm
        ring_cy = body_cy

    elif shape == "heart":
        poly = _draw_heart_polygon(body_cx, body_cy, body_w, body_h)
        bdraw.polygon(poly, fill=255)
        text_box = (
            body_cx - body_w * 0.34,
            body_cy - body_h * 0.24,
            body_cx + body_w * 0.34,
            body_cy + body_h * 0.15,
        )
        ring_cx = body_x0 + 3.0 * ppm
        ring_cy = body_y0 + body_h * 0.27

    elif shape == "star":
        outer_r = min(body_w, body_h) * 0.48
        inner_r = outer_r * 0.56  # Estrella gordita amigable para niños y texto legible
        poly = _draw_star_polygon(body_cx, body_cy + body_h * 0.03, outer_r, inner_r)
        bdraw.polygon(poly, fill=255)
        text_box = (
            body_cx - outer_r * 0.54,
            body_cy - outer_r * 0.20,
            body_cx + outer_r * 0.54,
            body_cy + outer_r * 0.30,
        )
        ring_cx = body_cx
        ring_cy = body_y0 + 1.2 * ppm

    else:  # cloud
        # Nube esponjosa con base plana redondeada y 5 pompones suaves
        r_base = body_h * 0.30
        bdraw.rounded_rectangle(
            (body_x0 + body_w * 0.08, body_y0 + body_h * 0.42, body_x0 + body_w * 0.92, body_y0 + body_h * 0.96),
            radius=int(round(r_base)),
            fill=255,
        )
        puffs = [
            (0.22, 0.58, 0.24),
            (0.36, 0.38, 0.27),
            (0.53, 0.31, 0.31),
            (0.70, 0.41, 0.26),
            (0.81, 0.60, 0.22),
        ]
        for fx, fy, fr in puffs:
            px_c = body_x0 + body_w * fx
            py_c = body_y0 + body_h * fy
            pr = body_h * fr
            bdraw.ellipse((px_c - pr, py_c - pr, px_c + pr, py_c + pr), fill=255)
        text_box = (
            body_x0 + body_w * 0.16,
            body_y0 + body_h * 0.36,
            body_x0 + body_w * 0.84,
            body_y0 + body_h * 0.86,
        )
        ring_cx = body_x0 + 1.2 * ppm
        ring_cy = body_y0 + body_h * 0.60

    # Bajar resolución 2x para base del cuerpo (para aplicar redondeo en estrella y borde limpio)
    w_lo = w_hi // ss
    h_lo = h_hi // ss
    body_lo = np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128

    if shape == "star":
        # Redondeo suave de puntas (apertura morfológica) para que no pinchen a los niños
        round_r = max(2, int(round(2.4 / px_mm)))
        body_lo = _dilate_disk(_erode_disk(body_lo, round_r), round_r)

    # Construir máscara del aro (unión con puente sólido y sustracción del agujero)
    base_mask = body_lo.copy()
    hole_exclude_lo = np.zeros_like(base_mask, dtype=bool)
    if include_ring:
        yy, xx = np.ogrid[:h_lo, :w_lo]
        rcx = ring_cx / ss
        rcy = ring_cy / ss
        r_out = ring_outer_r_mm / px_mm
        r_in = ring_hole_r_mm / px_mm
        dist2 = (xx - rcx) ** 2 + (yy - rcy) ** 2
        ear_outer = dist2 <= (r_out * r_out)
        ear_hole = dist2 <= (r_in * r_in)

        # Conectar suavemente la oreja al cuerpo si quedara un hueco diminuto
        bridge_img = Image.new("L", (w_lo, h_lo), 0)
        br_draw = ImageDraw.Draw(bridge_img)
        br_w = max(4, int(round(r_out * 1.45)))
        br_draw.line([(rcx, rcy), (body_cx / ss, body_cy / ss)], fill=255, width=br_w)
        # Limitar el puente a la vecindad cercana al aro para no deformar la silueta
        near_ring = dist2 <= ((r_out * 2.1) ** 2)
        bridge_mask = (np.array(bridge_img) >= 128) & near_ring

        base_mask = (base_mask | ear_outer | bridge_mask) & (~ear_hole)
        hole_exclude_lo = dist2 <= ((r_out + 1.8 / px_mm) ** 2)

    # Borde decorativo en relieve en el contorno del cuerpo (excluyendo zona del aro)
    rim_outer_inset = max(3, int(round(0.95 / px_mm)))
    rim_inner_inset = max(rim_outer_inset + 3, int(round(2.45 / px_mm)))
    rim_mask = _erode_disk(body_lo, rim_outer_inset) & (~_erode_disk(body_lo, rim_inner_inset))
    rim_mask &= ~hole_exclude_lo

    # Renderizar el nombre con autoajuste dentro de `text_box`
    tb_x0, tb_y0, tb_x1, tb_y1 = text_box
    box_w = max(20.0, tb_x1 - tb_x0)
    box_h = max(20.0, tb_y1 - tb_y0)

    text_img = Image.new("L", (w_hi, h_hi), 0)
    tdraw = ImageDraw.Draw(text_img)

    # Buscar tamaño de fuente máximo que quepa holgadamente en text_box
    best_font = _load_bold_font(int(box_h * 0.7))
    best_stroke = 2
    for pt in range(int(box_h * 1.15), 14, -2):
        fnt = _load_bold_font(pt)
        sw = max(1, int(round(0.35 * ppm)))
        bbox = tdraw.textbbox((0, 0), text, font=fnt, stroke_width=sw)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        if tw <= box_w * 0.94 and th <= box_h * 0.88:
            best_font = fnt
            best_stroke = sw
            break

    bbox = tdraw.textbbox((0, 0), text, font=best_font, stroke_width=best_stroke)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = tb_x0 + (box_w - tw) * 0.5 - bbox[0]
    ty = tb_y0 + (box_h - th) * 0.5 - bbox[1]
    tdraw.text(
        (tx, ty),
        text,
        fill=255,
        font=best_font,
        stroke_width=best_stroke,
        stroke_fill=255,
    )

    text_lo = np.array(text_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115

    # Garantizar borde exterior vacío de 2px y separación >= 2px entre detail_mask y borde de base_mask
    base_mask[:2, :] = False
    base_mask[-2:, :] = False
    base_mask[:, :2] = False
    base_mask[:, -2:] = False
    base_mask = _fix_saddles(base_mask)

    safe_inner = _erode_square(base_mask, 2)
    detail_mask = (text_lo | rim_mask) & safe_inner
    detail_mask = _fix_saddles(detail_mask)
    # Reafirmar strict inset tras fix_saddles
    detail_mask &= safe_inner

    return base_mask, detail_mask


def _extrude_two_level_keychain(
    base_mask: np.ndarray,
    detail_mask: np.ndarray,
    px_mm: float = 0.28,
    z_base: float = 3.0,
    z_top: float = 4.6,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Construye una malla 3D 2-manifold exacta de 2 niveles (0..z_base = slot 1, z_base..z_top = slot 2)
    sin caras internas ni auto-intersecciones.
    """
    h, w = base_mask.shape
    vr = np.arange(h + 1, dtype=np.float64)[:, None]
    vc = np.arange(w + 1, dtype=np.float64)[None, :]

    orig_vx = np.broadcast_to((vc - w * 0.5) * px_mm, (h + 1, w + 1)).copy()
    orig_vy = np.broadcast_to((h * 0.5 - vr) * px_mm, (h + 1, w + 1)).copy()
    vx = orig_vx.copy()
    vy = orig_vy.copy()

    # Suavizar contornos disjuntos de base y detalle
    _smooth_mask_boundary(base_mask, vx, vy, orig_vx, orig_vy, px_mm, passes=2)
    _smooth_mask_boundary(detail_mask, vx, vy, orig_vx, orig_vy, px_mm, passes=2)

    vx32 = vx.astype(np.float32)
    vy32 = vy.astype(np.float32)

    # Slot 1 (Color base): tapa inferior (z=0), paredes exteriores (0..z_base), tapa media sin detalle (z=z_base)
    flat_base_top = base_mask & (~detail_mask)
    s1_chunks = [
        _emit_cap_tris(base_mask, vx32, vy32, 0.0, upward=False),
        _emit_perimeter_walls(base_mask, vx32, vy32, 0.0, z_base),
        _emit_cap_tris(flat_base_top, vx32, vy32, z_base, upward=True),
    ]
    tris_s1 = np.concatenate([c for c in s1_chunks if len(c) > 0], axis=0)
    cols_s1 = np.ones(len(tris_s1), dtype=np.uint8)

    # Slot 2 (Color texto/borde): paredes en relieve (z_base..z_top) y tapa superior (z=z_top)
    s2_chunks = [
        _emit_perimeter_walls(detail_mask, vx32, vy32, z_base, z_top),
        _emit_cap_tris(detail_mask, vx32, vy32, z_top, upward=True),
    ]
    non_empty_s2 = [c for c in s2_chunks if len(c) > 0]
    if non_empty_s2:
        tris_s2 = np.concatenate(non_empty_s2, axis=0)
        cols_s2 = np.full(len(tris_s2), 2, dtype=np.uint8)
        all_tris = np.concatenate([tris_s1, tris_s2], axis=0)
        all_cols = np.concatenate([cols_s1, cols_s2], axis=0)
    else:
        all_tris = tris_s1
        all_cols = cols_s1

    return all_tris, all_cols


def _hex_to_rgba(hex_str: str, alpha: int = 255) -> tuple[int, int, int, int]:
    s = _normalize_hex_color(hex_str).lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)


def _render_keychain_thumbnail(
    base_mask: np.ndarray,
    detail_mask: np.ndarray,
    base_hex: str,
    text_hex: str,
) -> bytes:
    """Genera una miniatura PNG 300x300 vistosa del llavero con sombra suave."""
    h, w = base_mask.shape
    base_rgba = _hex_to_rgba(base_hex)
    text_rgba = _hex_to_rgba(text_hex)
    shadow_rgba = (
        max(0, int(base_rgba[0] * 0.58)),
        max(0, int(base_rgba[1] * 0.58)),
        max(0, int(base_rgba[2] * 0.58)),
        255,
    )

    arr = np.zeros((h + 8, w + 8, 4), dtype=np.uint8)
    # Sombra desplazada para dar efecto 3D inmediato
    arr[5 : 5 + h, 5 : 5 + w][base_mask] = shadow_rgba
    arr[2 : 2 + h, 2 : 2 + w][base_mask] = base_rgba
    arr[1 : 1 + h, 1 : 1 + w][detail_mask] = text_rgba

    sprite = Image.fromarray(arr, mode="RGBA")
    bbox = sprite.getbbox()
    if bbox:
        sprite = sprite.crop(bbox)

    canvas = Image.new("RGBA", (300, 300), (255, 248, 241, 255))
    sprite.thumbnail((256, 256), Image.Resampling.LANCZOS)
    ox = (300 - sprite.width) // 2
    oy = (300 - sprite.height) // 2
    canvas.paste(sprite, (ox, oy), sprite)

    buf = io.BytesIO()
    canvas.save(buf, format="PNG")
    return buf.getvalue()


def _save_keychain_3mf(
    out_path: pathlib.Path,
    display_name: str,
    triangles: np.ndarray,
    tri_color_ids: np.ndarray,
    palette_hex: list[str],
    thumb_png: bytes,
) -> pathlib.Path:
    """Guarda el llavero como .3mf multicolor estándar recargable desde My Toy Box u OrcaSlicer."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    flat = triangles.reshape(-1, 3)
    # Cuantizar a 0.0001 mm para deduplicar vértices compartidos limpiamente
    quant = np.round(flat * 10000.0).astype(np.int64)
    _, uniq_idx, inv = np.unique(quant, axis=0, return_index=True, return_inverse=True)
    verts = flat[uniq_idx]
    tri_idx = inv.reshape(-1, 3)

    v_lines = [
        f'          <vertex x="{x:.4f}" y="{y:.4f}" z="{z:.4f}"/>'
        for x, y, z in verts.tolist()
    ]
    t_lines = [
        f'          <triangle v1="{a}" v2="{b}" v3="{c}" paint_color="{"8" if int(col) == 2 else "4"}"/>'
        for (a, b, c), col in zip(tri_idx.tolist(), tri_color_ids.tolist())
    ]

    safe_obj_name = re.sub(r'[<>&"\']', "", display_name) or "Keychain"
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


def create_keychain_model(
    text: str,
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
    """
    Crea un llavero 3D multicolor (2 a 4 colores, 10 formas + íconos)
    listo para previsualizar, multiplicar e imprimir.
    """
    from core.creative_makers import create_keychain_pro

    return create_keychain_pro(
        text=text,
        shape=shape,
        icon=icon,
        include_ring=include_ring,
        base_hex=base_hex,
        text_hex=text_hex,
        rim_hex=rim_hex,
        icon_hex=icon_hex,
        lang=lang,
    )

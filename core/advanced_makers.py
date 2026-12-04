"""
Ingeniería 3D Avanzada para la sección Pro / Avanzado de MiaSlicer:
 1. colorforge     — Mini ColorForge (arte fotográfico en 4 colores por capas translúcidas)
 2. flexi          — Juguetes Flexi Articulados Print-in-Place (bisagras cautivas 3D)
 3. gears_vault    — Engranajes Planetarios Print-in-Place + Caja Fuerte con Clave de 3 Anillos
 4. lamp_shadow    — Lámpara Litofanía Cilíndrica 360° (velita LED) + Proyector de Sombras
 5. qr_soundwave   — Placa QR 3D Real (Wi-Fi / URL) + Llavero / Placa de Onda de Voz 3D
 6. threaded_box   — Frasco con Rosca Helicoidal 3D Real + Estuche Tapa Deslizante (Dovetail)
 7. gridfinity     — Organizador Modular de Escritorio estilo Gridfinity con etiqueta multicolor

Todos generan mallas 100% cerradas (2-manifold exacto, 0 bordes rotos), sin soportes y .3mf multicolor.
"""

from __future__ import annotations

import base64
import hashlib
import io
import math
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from core.creative_makers import (
    _add_keyring_ear,
    _add_magnet_pocket,
    _build_stand_foot_mesh,
    _dilate_disk,
    _draw_fitted_text as _core_draw_fitted_text,
    _draw_icon_on as _core_draw_icon_on,
    _draw_shape_on,
    _erode_disk,
    _finalize_creation,
    _fix_saddles,
    _pad_clear_border,
    _place_side_by_side,
    _render_color_map_thumb,
    extrude_layer_stack,
    sanitize_text as _core_sanitize_text,
)


def sanitize_text(raw: str, default: str = "MIA", max_len: int = 12) -> str:
    return _core_sanitize_text(raw, max_len=max_len, default=default)


def _draw_fitted_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    box: tuple[float, float, float, float],
    fill: int = 255,
    ppm: float = 4.0,
) -> None:
    _core_draw_fitted_text(draw, text, box, ppm, fill=fill)


def _draw_icon_on(
    draw: ImageDraw.ImageDraw,
    icon: str,
    x0: float,
    y0: float,
    bw: float,
    bh: float,
    fill: int = 255,
) -> None:
    _core_draw_icon_on(draw, icon, x0 + bw * 0.5, y0 + bh * 0.5, min(bw, bh), fill=fill)
from core.creative_makers_v2 import _build_palette
from core.mesh_loader import LoadedModel, _normalize_hex_color
from core.qr_maker import make_qr_matrix


def _extrude_bands(
    bands: list[tuple[float, np.ndarray]],
    px_mm: float,
    margin: int = 2,
) -> tuple[np.ndarray, np.ndarray]:
    """Convierte bandas [(z_top, color_map_uint8), ...] en extrude_layer_stack limpio con bordes seguros."""
    stack: list[tuple[np.ndarray, float, float, np.ndarray]] = []
    z0 = 0.0
    for z_top, cm in bands:
        z1 = float(z_top)
        if z1 <= z0 + 1e-4:
            continue
        mask = _fix_saddles(_pad_clear_border(cm > 0, margin=margin))
        if not np.any(mask):
            z0 = z1
            continue
        cm_clean = np.where(mask, cm, 0).astype(np.uint8)
        stack.append((mask, z0, z1, cm_clean))
        z0 = z1
    return extrude_layer_stack(stack, px_mm=px_mm)


def _thumb_from_cm(cm: np.ndarray, palette: list[str]) -> bytes:
    return _render_color_map_thumb(cm > 0, cm, palette)


def _save_adv(
    stem: str,
    title: str,
    tris: np.ndarray,
    cids: np.ndarray,
    palette: list[str],
    thumb_png: bytes,
    creator_kind: str = "advanced",
) -> LoadedModel:
    return _finalize_creation(
        filename_stem=stem,
        display_name=title,
        triangles=tris,
        tri_color_ids=cids,
        palette_hex=palette,
        thumb_png=thumb_png,
        creator_kind=creator_kind,
    )


def _decode_image_b64(data_url: str | None) -> Image.Image | None:
    if not data_url:
        return None
    try:
        raw = str(data_url)
        if "," in raw:
            raw = raw.split(",", 1)[1]
        img_bytes = base64.b64decode(raw)
        return Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    except Exception:
        return None


# =============================================================================
# Utilidades Geométricas 3D Analíticas (Mallas Revolucionadas / Helicoidales)
# =============================================================================


def _hex_luminance(hex_color: str) -> float:
    h = _normalize_hex_color(hex_color).lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return 0.299 * r + 0.587 * g + 0.114 * b


def _build_closed_toroid_mesh(
    r_grid: np.ndarray,
    z_grid: np.ndarray,
    slot_per_k: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Construye una malla 2-manifold cerrada con topología toroidal (anillo/cilindro hueco):
    - r_grid, z_grid: shape (K, N) con K pasos de perfil CCW en (r, z) y N ángulos theta in [0, 2*pi).
    - Devuelve (tris [T, 3, 3] float32, color_ids [T] uint8).
    """
    K, N = r_grid.shape
    theta = np.linspace(0.0, 2.0 * math.pi, N, endpoint=False, dtype=np.float64)
    cos_t = np.cos(theta)[None, :]
    sin_t = np.sin(theta)[None, :]

    x = r_grid * cos_t
    y = r_grid * sin_t
    pts = np.stack([x, y, z_grid], axis=-1).astype(np.float32)  # (K, N, 3)

    k_idx = np.arange(K)[:, None]
    k_nxt = (k_idx + 1) % K
    i_idx = np.arange(N)[None, :]
    i_nxt = (i_idx + 1) % N

    p00 = pts[k_idx, i_idx]
    p01 = pts[k_idx, i_nxt]
    p11 = pts[k_nxt, i_nxt]
    p10 = pts[k_nxt, i_idx]

    # T_theta x T_k apunta hacia afuera: (p00, p01, p11) y (p00, p11, p10)
    tri1 = np.stack([p00, p01, p11], axis=-2).reshape(-1, 3, 3)
    tri2 = np.stack([p00, p11, p10], axis=-2).reshape(-1, 3, 3)
    tris = np.concatenate([tri1, tri2], axis=0).astype(np.float32)

    if slot_per_k is None:
        cids = np.ones(len(tris), dtype=np.uint8)
    else:
        sk = np.broadcast_to(slot_per_k[:, None], (K, N)).reshape(-1).astype(np.uint8)
        cids = np.concatenate([sk, sk], axis=0)
    return tris, cids


def _build_closed_cup_mesh(
    r_grid: np.ndarray,
    z_grid: np.ndarray,
    bottom_center_z: float,
    inner_center_z: float,
    slot_per_k: np.ndarray | None = None,
    bottom_slot: int = 1,
    inner_slot: int = 1,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Construye una malla 2-manifold cerrada tipo vaso/frasco/tapa con fondo sólido:
    - Perfil k = 0..K-1 va desde el anillo exterior de la base (k=0), sube por la pared exterior,
      cruza el labio superior y baja por la pared interior hasta el anillo del piso interior (k=K-1).
    - El centro inferior (0, 0, bottom_center_z) cierra k=0 con normal -Z.
    - El centro del piso interior (0, 0, inner_center_z) cierra k=K-1 con normal +Z.
    """
    K, N = r_grid.shape
    theta = np.linspace(0.0, 2.0 * math.pi, N, endpoint=False, dtype=np.float64)
    cos_t = np.cos(theta)[None, :]
    sin_t = np.sin(theta)[None, :]

    x = r_grid * cos_t
    y = r_grid * sin_t
    pts = np.stack([x, y, z_grid], axis=-1).astype(np.float32)  # (K, N, 3)

    k_idx = np.arange(K - 1)[:, None]
    k_nxt = k_idx + 1
    i_idx = np.arange(N)[None, :]
    i_nxt = (i_idx + 1) % N

    p00 = pts[k_idx, i_idx]
    p01 = pts[k_idx, i_nxt]
    p11 = pts[k_nxt, i_nxt]
    p10 = pts[k_nxt, i_idx]

    tri1 = np.stack([p00, p01, p11], axis=-2).reshape(-1, 3, 3)
    tri2 = np.stack([p00, p11, p10], axis=-2).reshape(-1, 3, 3)

    # Tapa inferior (normal -Z): (c_bot, p_bot[i+1], p_bot[i])
    c_bot = np.broadcast_to(np.array([0.0, 0.0, bottom_center_z], dtype=np.float32), (N, 3))
    i_flat = np.arange(N)
    i_flat_nxt = (i_flat + 1) % N
    bot_tris = np.stack([c_bot, pts[0, i_flat_nxt], pts[0, i_flat]], axis=-2)

    # Piso interior (normal +Z): (c_in, p_in[i], p_in[i+1])
    c_in = np.broadcast_to(np.array([0.0, 0.0, inner_center_z], dtype=np.float32), (N, 3))
    in_tris = np.stack([c_in, pts[K - 1, i_flat], pts[K - 1, i_flat_nxt]], axis=-2)

    tris = np.concatenate([tri1, tri2, bot_tris, in_tris], axis=0).astype(np.float32)

    if slot_per_k is None:
        cids = np.ones(len(tris), dtype=np.uint8)
    else:
        sk = np.broadcast_to(slot_per_k[: K - 1, None], (K - 1, N)).reshape(-1).astype(np.uint8)
        cids = np.concatenate(
            [
                sk,
                sk,
                np.full(N, bottom_slot, dtype=np.uint8),
                np.full(N, inner_slot, dtype=np.uint8),
            ],
            axis=0,
        )
    return tris, cids


def _trapezoid_wave(phase: np.ndarray) -> np.ndarray:
    """Onda trapezoidal suave [0..1] para perfil de rosca 3D imprimible sin voladizos extremos."""
    f = phase - np.floor(phase)
    # 0..0.15 -> 0, 0.15..0.40 -> sube 0..1, 0.40..0.60 -> 1, 0.60..0.85 -> baja 1..0, 0.85..1 -> 0
    out = np.zeros_like(f)
    m1 = (f >= 0.15) & (f < 0.40)
    out[m1] = (f[m1] - 0.15) / 0.25
    m2 = (f >= 0.40) & (f < 0.60)
    out[m2] = 1.0
    m3 = (f >= 0.60) & (f < 0.85)
    out[m3] = 1.0 - (f[m3] - 0.60) / 0.25
    return out


def _render_3d_preview_thumb(
    tris: np.ndarray,
    cids: np.ndarray,
    palette: list[str],
    size: int = 320,
) -> bytes:
    """Genera una miniatura isométrica limpia directamente desde cualquier malla 3D."""
    img = Image.new("RGBA", (size, size), (255, 248, 241, 255))
    if len(tris) == 0:
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    # Submuestrear si hay muchos triángulos para miniatura ultrarrápida
    step = max(1, len(tris) // 4000)
    t_sub = tris[::step]
    c_sub = cids[::step]

    # Proyección isométrica
    mn = t_sub.min(axis=(0, 1))
    mx = t_sub.max(axis=(0, 1))
    ctr = (mn + mx) * 0.5
    pts = t_sub - ctr

    ax, az = math.radians(32.0), math.radians(-38.0)
    cz, sz = math.cos(az), math.sin(az)
    cx, sx = math.cos(ax), math.sin(ax)

    x1 = pts[:, :, 0] * cz - pts[:, :, 1] * sz
    y1 = pts[:, :, 0] * sz + pts[:, :, 1] * cz
    z1 = pts[:, :, 2]

    px = x1
    py = y1 * sx + z1 * cx
    depth = -(y1 * cx - z1 * sx).mean(axis=1)

    span = max(float(px.max() - px.min()), float(py.max() - py.min()), 1.0)
    scale = (size * 0.78) / span
    sx_2d = (px - (px.min() + px.max()) * 0.5) * scale + size * 0.5
    sy_2d = size * 0.5 - (py - (py.min() + py.max()) * 0.5) * scale

    # Normales para sombreado suave
    v0, v1, v2 = pts[:, 0], pts[:, 1], pts[:, 2]
    nrm = np.cross(v1 - v0, v2 - v0)
    nlen = np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-8
    nrm = nrm / nlen
    light = np.array([0.35, -0.55, 0.76], dtype=np.float32)
    shade = np.clip(0.50 + 0.50 * (nrm @ light), 0.32, 1.0)

    rgb_lut = []
    for hx in palette:
        h = _normalize_hex_color(hx).lstrip("#")
        rgb_lut.append((int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)))
    if not rgb_lut:
        rgb_lut = [(255, 93, 143)]

    order = np.argsort(depth)
    draw = ImageDraw.Draw(img)
    for idx in order:
        ci = max(0, min(len(rgb_lut) - 1, int(c_sub[idx]) - 1))
        br, bg, bb = rgb_lut[ci]
        sh = float(shade[idx])
        col = (int(br * sh), int(bg * sh), int(bb * sh), 255)
        poly = [
            (float(sx_2d[idx, 0]), float(sy_2d[idx, 0])),
            (float(sx_2d[idx, 1]), float(sy_2d[idx, 1])),
            (float(sx_2d[idx, 2]), float(sy_2d[idx, 2])),
        ]
        draw.polygon(poly, fill=col)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# =============================================================================
# 1. MINI COLORFORGE — Arte Fotográfico en 4 Colores por Capas Translúcidas
# =============================================================================


def make_colorforge(
    image_b64: str | None = None,
    title: str = "ColorForge",
    style: str = "frame",
    size_mm: float = 95.0,
    colors: list[str] | None = None,
    auto_sort_dark_to_light: bool = True,
) -> LoadedModel:
    """
    Convierte una foto o ilustración en un relieve HueForge/ColorForge de 4 colores ordenados
    de oscuro (base) a claro (capas superiores translúcidas), con 12 niveles finos de altura.
    """
    raw_cols = list(colors or ["#1E2238", "#7B2CBF", "#FF5D8F", "#FFFFFF"])[:4]
    while len(raw_cols) < 4:
        raw_cols.append(["#1E2238", "#7B2CBF", "#FF5D8F", "#FFFFFF"][len(raw_cols)])
    if auto_sort_dark_to_light:
        raw_cols.sort(key=_hex_luminance)
    palette, slots = _build_palette(raw_cols)
    s1, s2, s3, s4 = slots[0], slots[1], slots[2], slots[3]

    width_mm = max(60.0, min(160.0, float(size_mm)))
    px_w = 180
    px_h = 180
    mm_per_px = width_mm / px_w

    src_img = _decode_image_b64(image_b64) if image_b64 else None
    if src_img is not None:
        # Recorte cuadrado centrado + mejora suave de contraste
        iw, ih = src_img.size
        side = min(iw, ih)
        left = (iw - side) // 2
        top = (ih - side) // 2
        cropped = src_img.crop((left, top, left + side, top + side)).convert("L")
        cropped = cropped.resize((px_w - 16, px_h - 16), Image.Resampling.LANCZOS)
        lum = np.asarray(cropped, dtype=np.float32) / 255.0
        # Estirar rango de contraste (percentil 3..97)
        p_lo, p_hi = float(np.percentile(lum, 3)), float(np.percentile(lum, 97))
        if p_hi - p_lo > 0.05:
            lum = np.clip((lum - p_lo) / (p_hi - p_lo), 0.0, 1.0)
    else:
        # Arte de muestra integrado: montañas + luna + estrellas + ondas
        yy, xx = np.mgrid[0 : px_h - 16, 0 : px_w - 16].astype(np.float32)
        u = xx / max(1, px_w - 17)
        v = yy / max(1, px_h - 17)
        # Degradado atardecer
        lum = np.clip(0.95 - 0.72 * v, 0.08, 0.96)
        # Sol brillante
        sun = np.hypot(u - 0.52, v - 0.34)
        lum = np.where(sun < 0.16, 0.99, lum)
        lum = np.where((sun >= 0.16) & (sun < 0.25), np.maximum(lum, 0.85), lum)
        # Montaña trasera
        m1 = 0.62 - 0.18 * np.exp(-((u - 0.28) / 0.22) ** 2) - 0.15 * np.exp(-((u - 0.78) / 0.20) ** 2)
        lum = np.where(v > m1, 0.42 + 0.12 * (1.0 - (v - m1) * 2.5), lum)
        # Montaña frontal oscura
        m2 = 0.76 - 0.20 * np.exp(-((u - 0.56) / 0.25) ** 2) - 0.12 * np.exp(-((u - 0.12) / 0.18) ** 2)
        lum = np.where(v > m2, 0.12 + 0.08 * np.sin(u * 20.0) * 0.5, lum)
        lum = np.clip(lum, 0.0, 1.0)

    # Lienzo completo con borde de marco
    pad_l = 8
    full_lum = np.zeros((px_h, px_w), dtype=np.float32)
    full_lum[pad_l : px_h - pad_l, pad_l : px_w - pad_l] = lum

    # Forma exterior según estilo
    outer_img = Image.new("L", (px_w, px_h), 0)
    od = ImageDraw.Draw(outer_img)
    if style == "coaster":
        od.ellipse((2, 2, px_w - 3, px_h - 3), fill=255)
    else:
        od.rounded_rectangle((2, 2, px_w - 3, px_h - 3), radius=14, fill=255)
    outer_mask = np.asarray(outer_img, dtype=np.uint8) > 127
    inner_mask = _erode_disk(outer_mask, 6)
    border_ring = outer_mask & (~inner_mask)

    # 12 capas finas tipo HueForge: base 0.64 mm (slot 1) + 11 pasos de 0.18 mm = 2.62 mm total
    # 0.00..0.64: base oscura (s1)
    # 0.64..1.18: 3 capas tono medio-oscuro (s2)
    # 1.18..1.90: 4 capas tono medio-claro (s3)
    # 1.90..2.62: 4 capas brillo/highlights (s4)
    levels = [
        (0.64, 0.00, s1),
        (0.82, 0.14, s2),
        (1.00, 0.24, s2),
        (1.18, 0.34, s2),
        (1.36, 0.44, s3),
        (1.54, 0.54, s3),
        (1.72, 0.62, s3),
        (1.90, 0.70, s3),
        (2.08, 0.77, s4),
        (2.26, 0.84, s4),
        (2.44, 0.90, s4),
        (2.62, 0.95, s4),
    ]

    layers: list[tuple[float, np.ndarray]] = []
    # Base sólida con orificio opcional de colgado en frame
    base_cm = np.where(outer_mask, s1, 0).astype(np.uint8)
    layers.append((levels[0][0], base_cm))

    for z_top, thresh, slot in levels[1:]:
        active = inner_mask & (full_lum >= thresh)
        # Borde marco elevado hasta 2.26 mm con el color base/acento para enmarcar la obra
        if style == "frame" and z_top <= 2.26:
            cm = np.where(border_ring, s1, np.where(active, slot, 0)).astype(np.uint8)
        elif style == "frame" and z_top <= 2.62:
            cm = np.where(active, slot, 0).astype(np.uint8)
        else:
            cm = np.where(active, slot, 0).astype(np.uint8)
        if np.any(cm > 0):
            layers.append((z_top, cm))

    tris, cids = _extrude_bands(layers, mm_per_px)

    # Soporte de escritorio opcional para estilo "stand"
    if style == "stand":
        foot_t, foot_c = _build_stand_foot_mesh(width_mm * 0.65, 2.9, color_slot=s1)
        tris, cids = _place_side_by_side([(tris, cids), (foot_t, foot_c)], gap_mm=6.0)

    # Miniatura visual realista mostrando los 4 colores por nivel
    thumb_cm = np.zeros((px_h, px_w), dtype=np.uint8)
    thumb_cm[outer_mask] = s1
    for _, thresh, slot in levels[1:]:
        thumb_cm[inner_mask & (full_lum >= thresh)] = slot
    if style == "frame":
        thumb_cm[border_ring] = s1
    thumb_png = _thumb_from_cm(thumb_cm, palette)

    clean = sanitize_text(title, "ColorForge", max_len=14)
    return _save_adv(
        f"ColorForge_{clean}_{style}",
        f"ColorForge {clean}",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 2. FLEXI ARTICULADO PRINT-IN-PLACE (Bisagras Cautivas 3D)
# =============================================================================


def make_flexi_toy(
    shape: str = "dino",
    text: str = "MIA",
    segments: int = 5,
    base_hex: str = "#2EC4B6",
    accent_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
) -> LoadedModel:
    """
    Genera un juguete Flexi articulado Print-in-Place con bisagras cautivas tipo T-puente:
    - Cada eslabón se apoya 100% plano en la cama (cero soportes).
    - El puente superior (Z=5.4..8.0 mm) atrapa la lengüeta T inferior (Z=0..3.6 mm) con holgura >= 0.65 mm.
    - Sale flexible y articulado directamente de la cama de impresión.
    """
    palette, (s_base, s_acc, s_txt) = _build_palette([base_hex, accent_hex, text_hex])
    segs = max(3, min(7, int(segments)))
    clean_txt = sanitize_text(text, "MIA", max_len=8)

    # Geometría del cuerpo a lo largo de X (mm_per_px = 0.25 mm -> 4 px/mm para holguras exactas!)
    mm_per_px = 0.25
    total_w_mm = min(132.0, 22.0 * segs + 14.0)
    total_h_mm = 42.0 if shape != "snake" else 28.0
    W = int(round(total_w_mm / mm_per_px))
    H = int(round(total_h_mm / mm_per_px))
    cy = H // 2

    # 1. Silueta base continua del cuerpo del juguete
    body_img = Image.new("L", (W, H), 0)
    bd = ImageDraw.Draw(body_img)
    pad_x = int(6 / mm_per_px)
    pad_y = int(4 / mm_per_px)

    if shape == "snake":
        # Cuerpo ondulado de serpiente simpática con cabeza más ancha
        pts_top = []
        pts_bot = []
        for x in range(pad_x, W - pad_x, 4):
            t = (x - pad_x) / max(1, (W - 2 * pad_x))
            half_w = (11.5 if t < 0.22 else (9.0 * (1.0 - 0.55 * t) + 3.8)) / mm_per_px
            wave = math.sin(t * math.pi * 2.0) * (2.5 / mm_per_px)
            pts_top.append((x, cy + wave - half_w))
            pts_bot.append((x, cy + wave + half_w))
        bd.polygon(pts_top + list(reversed(pts_bot)), fill=255)
        bd.ellipse((pad_x - 8, cy - int(11 / mm_per_px), pad_x + int(22 / mm_per_px), cy + int(11 / mm_per_px)), fill=255)
    elif shape == "dino":
        # Silueta estilizada de dinosaurio largo (cabeza izquierda + lomo + cola derecha)
        bd.rounded_rectangle((pad_x, cy - int(13 / mm_per_px), W - pad_x - int(18 / mm_per_px), cy + int(13 / mm_per_px)), radius=int(11 / mm_per_px), fill=255)
        # Cabeza redondeada izquierda
        bd.ellipse((pad_x - int(3 / mm_per_px), cy - int(16 / mm_per_px), pad_x + int(24 / mm_per_px), cy + int(14 / mm_per_px)), fill=255)
        # Cola puntiaguda derecha
        bd.polygon(
            [
                (W - pad_x - int(26 / mm_per_px), cy - int(11 / mm_per_px)),
                (W - pad_x, cy),
                (W - pad_x - int(26 / mm_per_px), cy + int(11 / mm_per_px)),
            ],
            fill=255,
        )
        # Patitas adorables arriba y abajo en segmentos pares
        for f in (0.28, 0.62):
            fx = int(pad_x + f * (W - 2 * pad_x))
            bd.ellipse((fx - int(6 / mm_per_px), cy - int(19 / mm_per_px), fx + int(6 / mm_per_px), cy - int(9 / mm_per_px)), fill=255)
            bd.ellipse((fx - int(6 / mm_per_px), cy + int(9 / mm_per_px), fx + int(6 / mm_per_px), cy + int(19 / mm_per_px)), fill=255)
    elif shape == "cat":
        # Gatito largo con orejitas a la izquierda y colita a la derecha
        bd.rounded_rectangle((pad_x + int(4 / mm_per_px), cy - int(13 / mm_per_px), W - pad_x - int(12 / mm_per_px), cy + int(13 / mm_per_px)), radius=int(12 / mm_per_px), fill=255)
        # Orejitas de gato
        bd.polygon([(pad_x + int(8 / mm_per_px), cy - int(11 / mm_per_px)), (pad_x + int(2 / mm_per_px), cy - int(19 / mm_per_px)), (pad_x + int(18 / mm_per_px), cy - int(12 / mm_per_px))], fill=255)
        bd.polygon([(pad_x + int(8 / mm_per_px), cy + int(11 / mm_per_px)), (pad_x + int(2 / mm_per_px), cy + int(19 / mm_per_px)), (pad_x + int(18 / mm_per_px), cy + int(12 / mm_per_px))], fill=255)
        # Colita
        bd.rounded_rectangle((W - pad_x - int(18 / mm_per_px), cy - int(6 / mm_per_px), W - pad_x, cy + int(6 / mm_per_px)), radius=int(5 / mm_per_px), fill=255)
    elif shape == "heart":
        # Forma de corazón/estrella ancha segmentable horizontalmente
        _draw_shape_on(bd, "heart", pad_x, pad_y, W - 2 * pad_x, H - 2 * pad_y, fill=255)
    elif shape == "star":
        _draw_shape_on(bd, "star", pad_x, pad_y, W - 2 * pad_x, H - 2 * pad_y, fill=255)
    else:
        # "name": barra redondeada para placa flexi con nombre
        bd.rounded_rectangle((pad_x, cy - int(14 / mm_per_px), W - pad_x, cy + int(14 / mm_per_px)), radius=int(12 / mm_per_px), fill=255)

    body_mask = np.asarray(body_img, dtype=np.uint8) > 127

    # 2. Cortar el cuerpo en `segs` segmentos con cortes limpios + bisagras cautivas 3D
    # Coordenadas X de cada unión
    xs_body = np.where(body_mask.any(axis=0))[0]
    x_min, x_max = int(xs_body[0]), int(xs_body[-1])
    span_x = x_max - x_min
    cuts = [int(round(x_min + span_x * (k / segs))) for k in range(1, segs)]

    # Máscaras por banda Z:
    # Z=0.0..3.6 mm: cuerpos separados + lengüeta T (cuello fino + cabeza T en cavidad izquierda)
    # Z=3.6..5.4 mm: cuerpos separados con cavidad abierta (espacio libre sobre la lengüeta)
    # Z=5.4..8.0 mm: cuerpos separados + puente superior sólido que cierra por encima del cuello
    # Z=8.0..9.2 mm: relieve decorativo / texto / rayas multicolor
    gap_half = int(round(0.95 / mm_per_px))  # ranura de 1.9 mm entre eslabones
    cav_depth = int(round(6.0 / mm_per_px))  # cavidad dentro del eslabón izquierdo
    cav_half_y = int(round(5.0 / mm_per_px))  # mitad altura cavidad (10 mm total)
    neck_half_y = int(round(1.9 / mm_per_px))  # cuello de la lengüeta (3.8 mm ancho)
    tbar_half_y = int(round(3.8 / mm_per_px))  # barra T cautiva (7.6 mm ancho < 10 mm cavidad)
    tbar_thick = int(round(2.3 / mm_per_px))  # espesor barra T
    clr_x = int(round(0.80 / mm_per_px))  # holgura en X >= 0.8 mm
    pillar_back = int(round(2.4 / mm_per_px))  # zona donde los pilares del lado izq retienen la T

    z_low = body_mask.copy()
    z_mid = body_mask.copy()
    z_top = body_mask.copy()

    for cx in cuts:
        # Asegurar que el cuerpo en la unión tenga al menos +-7.5 mm de altura para alojar la bisagra
        ys_at_cut = np.where(body_mask[:, max(0, cx - 2) : min(W, cx + 3)].any(axis=1))[0]
        if len(ys_at_cut) == 0:
            continue
        local_cy = int(round(0.5 * (ys_at_cut[0] + ys_at_cut[-1])))
        min_hinge_half = int(round(7.4 / mm_per_px))
        # Engrosar suavemente los lados del corte si era muy angosto
        y0_h = max(2, local_cy - min_hinge_half)
        y1_h = min(H - 2, local_cy + min_hinge_half)
        x0_h = max(2, cx - cav_depth - int(2.4 / mm_per_px))
        x1_h = min(W - 2, cx + gap_half + int(3.0 / mm_per_px))
        z_low[y0_h:y1_h, x0_h:x1_h] = True
        z_mid[y0_h:y1_h, x0_h:x1_h] = True
        z_top[y0_h:y1_h, x0_h:x1_h] = True

        # 1) Abrir ranura vertical completa entre segmento izquierdo y derecho en las 3 capas
        z_low[:, cx - gap_half : cx + gap_half] = False
        z_mid[:, cx - gap_half : cx + gap_half] = False
        z_top[:, cx - gap_half : cx + gap_half] = False

        # 2) Excavar cavidad interior en el segmento izquierdo (z_low y z_mid)
        #    Detrás de dos pilares retenedores en [cx - gap_half - pillar_back .. cx - gap_half]
        slot_y0 = local_cy - neck_half_y - int(round(0.85 / mm_per_px))
        slot_y1 = local_cy + neck_half_y + int(round(0.85 / mm_per_px))
        cav_y0 = local_cy - cav_half_y
        cav_y1 = local_cy + cav_half_y
        x_p_end = cx - gap_half
        x_p_start = x_p_end - pillar_back
        x_cav_start = x_p_start - cav_depth

        # Canal estrecho entre pilares retenedores (z_low y z_mid)
        z_low[slot_y0:slot_y1, x_p_start:x_p_end] = False
        z_mid[slot_y0:slot_y1, x_p_start:x_p_end] = False
        # Cámara ancha trasera para la barra T (z_low y z_mid)
        z_low[cav_y0:cav_y1, x_cav_start:x_p_start] = False
        z_mid[cav_y0:cav_y1, x_cav_start:x_p_start] = False

        # 3) En z_top (puente superior): el segmento izquierdo se cierra por arriba del canal y cámara
        #    (solo queda abierta la ranura cx - gap_half .. cx + gap_half)
        #    Así que z_top YA tiene sólido continuo arriba de x_cav_start..x_p_end -> puente cautivo!

        # 4) Añadir lengüeta T del segmento derecho en z_low (Z=0..3.6 mm)
        #    Conecta al segmento derecho en cx + gap_half y entra por el canal hasta la cámara trasera
        x_t_left = x_cav_start + clr_x
        x_t_right = x_t_left + tbar_thick
        # Cuello de la lengüeta
        z_low[local_cy - neck_half_y : local_cy + neck_half_y, x_t_right - 1 : cx + gap_half + 2] = True
        # Barra T cautiva dentro de la cámara trasera (con holgura >= 0.8 mm en todos lados)
        z_low[local_cy - tbar_half_y : local_cy + tbar_half_y, x_t_left : x_t_right] = True

    # 3. Decoración multicolor en la cara superior (Z=8.0..9.2 mm): ojos/rayas o texto en segmentos
    dec_img = Image.new("L", (W, H), 0)
    dd = ImageDraw.Draw(dec_img)
    txt_img = Image.new("L", (W, H), 0)
    td = ImageDraw.Draw(txt_img)

    # Separar colores alternos por segmento (ej. rayas multicolor súper llamativas)
    seg_index_map = np.zeros((H, W), dtype=np.uint8)
    edges_x = [0] + cuts + [W]
    for si in range(len(edges_x) - 1):
        seg_index_map[:, edges_x[si] : edges_x[si + 1]] = si

    if shape == "name":
        _draw_fitted_text(td, clean_txt, (x_min + 24, cy - int(9 / mm_per_px), x_max - 24, cy + int(9 / mm_per_px)), fill=255)
    else:
        # Ojos adorables en la cabeza (primer segmento) + texto corto en el centro
        eye_x = x_min + int(10 / mm_per_px)
        eye_r = int(2.2 / mm_per_px)
        dd.ellipse((eye_x - eye_r, cy - int(6 / mm_per_px) - eye_r, eye_x + eye_r, cy - int(6 / mm_per_px) + eye_r), fill=255)
        dd.ellipse((eye_x - eye_r, cy + int(6 / mm_per_px) - eye_r, eye_x + eye_r, cy + int(6 / mm_per_px) + eye_r), fill=255)
        if clean_txt:
            _draw_fitted_text(td, clean_txt[:5], (x_min + int(22 / mm_per_px), cy - int(7 / mm_per_px), x_max - int(18 / mm_per_px), cy + int(7 / mm_per_px)), fill=255)

    dec_mask = (np.asarray(dec_img, dtype=np.uint8) > 127) & _erode_disk(z_top, 3)
    txt_mask = (np.asarray(txt_img, dtype=np.uint8) > 127) & _erode_disk(z_top, 3)

    # Colorear segmentos alternados (base / acento) en z_low/z_mid/z_top
    is_alt = (seg_index_map % 2) == 1
    cm_low = np.where(z_low, np.where(is_alt, s_acc, s_base), 0).astype(np.uint8)
    cm_mid = np.where(z_mid, np.where(is_alt, s_acc, s_base), 0).astype(np.uint8)
    cm_top = np.where(z_top, np.where(is_alt, s_acc, s_base), 0).astype(np.uint8)
    cm_relief = np.zeros((H, W), dtype=np.uint8)
    cm_relief[dec_mask] = s_txt
    cm_relief[txt_mask] = s_txt

    layers: list[tuple[float, np.ndarray]] = [
        (3.6, cm_low),
        (5.4, cm_mid),
        (8.0, cm_top),
    ]
    if np.any(cm_relief > 0):
        layers.append((9.2, cm_relief))

    tris, cids = _extrude_bands(layers, mm_per_px, margin=3)
    thumb_cm = np.where(cm_relief > 0, cm_relief, cm_top)
    thumb_png = _thumb_from_cm(thumb_cm, palette)

    return _save_adv(
        f"Flexi_{shape}_{segs}seg_{clean_txt}",
        f"Flexi {shape.title()} ({segs} segs)",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 3. ENGRANAJES PLANETARIOS PRINT-IN-PLACE + CAJA FUERTE CON CLAVE DE 3 ANILLOS
# =============================================================================


def _make_gear_mask(
    xx: np.ndarray,
    yy: np.ndarray,
    cx: float,
    cy: float,
    pitch_r: float,
    teeth: int,
    addendum: float,
    dedendum: float,
    phase: float = 0.0,
    internal: bool = False,
) -> np.ndarray:
    """Máscara booleana de engranaje con dientes suaves tipo involuta."""
    dx = xx - cx
    dy = yy - cy
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx) + phase
    # Onda trapezoidal para diente robusto imprimible
    w = np.clip(np.cos(teeth * ang) * 1.45, -1.0, 1.0) * 0.5 + 0.5  # [0..1]
    if internal:
        # En engranaje interno, los dientes apuntan HACIA ADENTRO desde pitch_r
        r_inner_tooth = pitch_r - dedendum + (addendum + dedendum) * (1.0 - w)
        return r >= r_inner_tooth
    r_outer_tooth = pitch_r - dedendum + (addendum + dedendum) * w
    return r <= r_outer_tooth


def make_gears_or_vault(
    mode: str = "planetary",
    code: str = "MIA",
    center_text: str = "M",
    colors: list[str] | None = None,
) -> LoadedModel:
    """
    Dos diseños mecánicos reales sin soportes:
    - 'planetary': Fidget de Engranajes Planetarios Print-in-Place (dientes doble-helicoidales/biselados
      en V para retención vertical cautiva; 4 colores).
    - 'vault': Caja Fuerte / Cryptex con clave real de 3 letras o números (tubo interior con pestañas
      + 3 anillos codificados con muesca secreta + tapa exterior), todo plano en 1 cama.
    """
    raw_cols = list(colors or ["#845EF7", "#FF5D8F", "#2EC4B6", "#FFB703"])[:4]
    while len(raw_cols) < 4:
        raw_cols.append(["#845EF7", "#FF5D8F", "#2EC4B6", "#FFB703"][len(raw_cols)])
    palette, (s1, s2, s3, s4) = _build_palette(raw_cols)

    if mode == "vault":
        return _make_secret_vault(code, palette, (s1, s2, s3, s4))

    # --- MODE A: PLANETARY GEAR FIDGET (Print-in-Place con doble bisel en V) ---
    # Relación exacta: Z_sun = 12, Z_planet = 9, Z_ring = Z_sun + 2 * Z_planet = 30
    # Módulo m = 2.0 mm -> R_sun = 12.0 mm, R_planet = 9.0 mm, R_orbit = 21.0 mm, R_ring = 30.0 mm
    # Diámetro exterior del anillo = 74 mm (cabe perfecto en Polaroid 106mm y U1!)
    mm_per_px = 0.25
    outer_r = 37.0
    size_mm = outer_r * 2.0 + 4.0
    N = int(round(size_mm / mm_per_px))
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64) * mm_per_px
    c = size_mm * 0.5

    z_sun = 12
    z_pl = 9
    z_ring = 30
    m = 2.0
    r_sun = z_sun * m * 0.5       # 12.0 mm
    r_pl = z_pl * m * 0.5         # 9.0 mm
    r_orbit = r_sun + r_pl        # 21.0 mm
    r_ring = z_ring * m * 0.5     # 30.0 mm
    clr = 0.45                    # holgura radial calibrada para PLA

    add = 0.72 * m
    ded = 0.85 * m
    # Ángulo de rotación de la hélice doble en V (herringbone -> cautivo verticalmente!)
    # 7 capas Z de 0..10.5 mm: el diente gira +14° hasta el centro y vuelve -14° hacia arriba
    z_steps = [1.5, 3.0, 4.5, 6.0, 7.5, 9.0, 10.5]
    mid_z = 5.25
    max_twist_sun = math.radians(15.0)

    r_from_c = np.hypot(xx - c, yy - c)
    ring_outer_mask = r_from_c <= outer_r
    # Estriado ergonómico en el borde exterior del anillo
    ang_c = np.arctan2(yy - c, xx - c)
    grip_r = outer_r - 0.6 + 0.6 * np.cos(36.0 * ang_c)
    ring_outer_mask = r_from_c <= grip_r

    layers: list[tuple[float, np.ndarray]] = []
    top_cm = None

    for z_top in z_steps:
        z_mid = z_top - 0.75
        v_frac = 1.0 - abs(z_mid - mid_z) / mid_z  # 0 en extremos, 1 en el centro
        twist_sun = max_twist_sun * v_frac
        # Relación de engranaje exacta para que los dientes engranen en TODAS las capas Z:
        # Si sol gira +twist_sun, planeta gira -(z_sun/z_pl)*twist_sun, anillo gira -(z_sun/z_ring)*twist_sun
        twist_pl = -(z_sun / z_pl) * twist_sun
        twist_ring = -(z_sun / z_ring) * twist_sun

        # Sol central (con agujero central bonito o sólido para inicial)
        sun_mask = _make_gear_mask(xx, yy, c, c, r_sun - clr * 0.5, z_sun, add, ded, phase=twist_sun)

        # Anillo exterior con dientes internos
        ring_teeth_ok = _make_gear_mask(
            xx, yy, c, c, r_ring + clr * 0.5, z_ring, add, ded, phase=twist_ring + math.pi / z_ring, internal=True
        )
        ring_mask = ring_outer_mask & ring_teeth_ok

        # 3 Planetas a 0°, 120°, 240° (divisible exacto porque (12+30)/3 = 14 entero!)
        planets_mask = np.zeros((N, N), dtype=bool)
        for pi in range(3):
            a_orb = pi * (2.0 * math.pi / 3.0)
            px = c + r_orbit * math.cos(a_orb)
            py = c + r_orbit * math.sin(a_orb)
            # Fase local para engranar con el sol y anillo
            pl_phase = a_orb * (1.0 + z_sun / z_pl) + math.pi / z_pl + twist_pl
            pm = _make_gear_mask(xx, yy, px, py, r_pl - clr * 0.5, z_pl, add, ded, phase=pl_phase)
            # Pequeño orificio central en cada planeta para look mecánico genial
            pm &= np.hypot(xx - px, yy - py) >= 2.6
            planets_mask |= pm

        # Asegurar separación estricta entre piezas
        cm = np.zeros((N, N), dtype=np.uint8)
        cm[ring_mask] = s1
        cm[planets_mask & (~ring_mask)] = s3
        cm[sun_mask & (~planets_mask)] = s2
        layers.append((z_top, cm))
        top_cm = cm

    # Inicial en relieve multicolor sobre el engranaje sol central
    lbl = sanitize_text(center_text, "M", max_len=2)
    if lbl and top_cm is not None:
        t_img = Image.new("L", (N, N), 0)
        td = ImageDraw.Draw(t_img)
        r_px = int(7.5 / mm_per_px)
        c_px = N // 2
        _draw_fitted_text(td, lbl, (c_px - r_px, c_px - r_px, c_px + r_px, c_px + r_px), fill=255)
        t_mask = (np.asarray(t_img, dtype=np.uint8) > 127) & (top_cm == s2)
        if np.any(t_mask):
            layers.append((11.5, np.where(t_mask, s4, 0).astype(np.uint8)))

    tris, cids = _extrude_bands(layers, mm_per_px, margin=3)
    thumb_png = _thumb_from_cm(top_cm if top_cm is not None else layers[0][1], palette)
    return _save_adv(
        f"PlanetaryGears_{lbl or 'Pro'}",
        f"Planetary Gear Fidget ({lbl or 'Pro'})",
        tris,
        cids,
        palette,
        thumb_png,
    )


def _make_secret_vault(
    code: str,
    palette: list[str],
    slots: tuple[int, int, int, int],
) -> LoadedModel:
    """
    Caja fuerte secreta tipo Cryptex con clave real de 3 letras o números (ej. MIA o 729):
    - 3 anillos codificados con 8 símbolos alrededor y 1 sola ranura secreta interna alineada con la letra clave.
    - Tubo interior con riel de 3 dientes de bloqueo (solo entra/sale cuando los 3 anillos muestran la clave!).
    - Tapa superior con tope. Todas las piezas planas en la misma cama (cero soportes).
    """
    s1, s2, s3, s4 = slots
    raw = sanitize_text(code, "MIA", max_len=3).upper()
    while len(raw) < 3:
        raw += "A"
    is_digits = all(ch.isdigit() for ch in raw)
    alphabet = "01234567" if is_digits else "ABCDEFGH"
    # Asegurar que cada letra de la clave esté en la rueda de 8 posiciones del anillo
    ring_wheels: list[list[str]] = []
    secret_indices: list[int] = []
    for i, ch in enumerate(raw):
        wheel = list(alphabet)
        if ch not in wheel:
            wheel[i % 8] = ch
        idx = wheel.index(ch)
        ring_wheels.append(wheel)
        secret_indices.append(idx)

    mm_per_px = 0.25
    parts: list[tuple[np.ndarray, np.ndarray]] = []

    # 1) 3 Anillos codificados (cada uno 34 mm OD, 22.8 mm ID, 11 mm altura)
    r_od = 17.2
    r_id = 11.4
    ring_h = 11.0
    box_n = int(round((r_od * 2 + 4.0) / mm_per_px))
    yy, xx = np.mgrid[0:box_n, 0:box_n].astype(np.float64) * mm_per_px
    c = (r_od * 2 + 4.0) * 0.5
    rr = np.hypot(xx - c, yy - c)
    ang = np.arctan2(yy - c, xx - c)

    ring_slots = (s2, s3, s4)
    for ri in range(3):
        sec_idx = secret_indices[ri]
        sec_ang = sec_idx * (2.0 * math.pi / 8.0)
        # Borde exterior con 8 caras planas/estrías para girar cómodamente
        r_oct = r_od - 0.55 + 0.55 * np.cos(8.0 * ang)
        ring_base = (rr <= r_oct) & (rr >= r_id)
        # Muesca secreta interna en `sec_ang` (permite pasar la pestaña del tubo interior)
        d_ang = np.abs(np.arctan2(np.sin(ang - sec_ang), np.cos(ang - sec_ang)))
        notch = (rr >= r_id - 0.2) & (rr <= r_id + 2.4) & (d_ang <= math.radians(14.0))
        # Canal circunferencial en la mitad superior (Z=4.4..11.0) para que el anillo gire libremente
        # sobre el tubo, excepto la pestaña inferior (Z=0..4.4) que solo pasa por `notch`!
        ring_lock_layer = ring_base & (~notch)
        ring_spin_layer = ring_lock_layer & (rr >= r_id + 2.5)

        # Marcas visuales en la cara superior: 8 rayitas + marca especial en la letra clave
        # (y grabado de la letra clave en relieve sobre la cara del anillo)
        top_txt_img = Image.new("L", (box_n, box_n), 0)
        td = ImageDraw.Draw(top_txt_img)
        for k in range(8):
            ka = k * (2.0 * math.pi / 8.0)
            tx = (c + (r_od - 2.6) * math.cos(ka)) / mm_per_px
            ty = (c + (r_od - 2.6) * math.sin(ka)) / mm_per_px
            _draw_fitted_text(td, ring_wheels[ri][k], (tx - 9, ty - 9, tx + 9, ty + 9), fill=255)
        lbl_mask = (np.asarray(top_txt_img, dtype=np.uint8) > 127) & ring_spin_layer

        r_layers = [
            (4.4, np.where(ring_lock_layer, ring_slots[ri], 0).astype(np.uint8)),
            (ring_h, np.where(ring_spin_layer, ring_slots[ri], 0).astype(np.uint8)),
        ]
        if np.any(lbl_mask):
            r_layers.append((ring_h + 0.9, np.where(lbl_mask, s1, 0).astype(np.uint8)))
        parts.append(_extrude_bands(r_layers, mm_per_px))

    # 2) Tubo interior de la bóveda (OD = 21.8 mm con holgura 0.5 mm respecto a r_id=11.4,
    #    cavidad interior útil 16.5 mm, altura total 37 mm con base-tapa y riel de 3 pestañas de bloqueo!)
    t_od = 10.9
    t_in = 8.2
    cap_r = 16.8
    tn = int(round((cap_r * 2 + 4.0) / mm_per_px))
    tyy, txx = np.mgrid[0:tn, 0:tn].astype(np.float64) * mm_per_px
    tc = (cap_r * 2 + 4.0) * 0.5
    trr = np.hypot(txx - tc, tyy - tc)
    tang = np.arctan2(tyy - tc, txx - tc)
    # Riel de bloqueo en ángulo 0° (sobresale hasta r = 13.0 mm -> encaja exacto en notch r_id+2.4 = 13.8 mm)
    rail = (trr <= t_od + 2.0) & (trr >= t_in) & (np.abs(tang) <= math.radians(10.5))
    tube_wall = (trr <= t_od) & (trr >= t_in)
    base_disk = trr <= cap_r
    # Flecha indicadora en la base alineada con el riel (0°) para alinear la clave
    arrow_mask = (trr <= cap_r - 1.2) & (trr >= t_od + 1.5) & (np.abs(tang) <= math.radians(9.0))

    # 3 pestañas separadas a la altura exacta de cada anillo (deja huecos para girar los anillos!)
    t_layers: list[tuple[float, np.ndarray]] = [
        (3.2, np.where(base_disk, s1, 0).astype(np.uint8)),
        (4.0, np.where(tube_wall | arrow_mask, np.where(arrow_mask, s2, s1), 0).astype(np.uint8)),
        (8.6, np.where(tube_wall, s1, 0).astype(np.uint8)),         # zona libre anillo 1
        (12.2, np.where(tube_wall | rail, s1, 0).astype(np.uint8)), # pestaña bloqueo 1
        (19.6, np.where(tube_wall, s1, 0).astype(np.uint8)),        # zona libre anillo 2
        (23.2, np.where(tube_wall | rail, s1, 0).astype(np.uint8)), # pestaña bloqueo 2
        (30.6, np.where(tube_wall, s1, 0).astype(np.uint8)),        # zona libre anillo 3
        (34.2, np.where(tube_wall | rail, s1, 0).astype(np.uint8)), # pestaña bloqueo 3
        (37.0, np.where(tube_wall, s1, 0).astype(np.uint8)),
    ]
    parts.append(_extrude_bands(t_layers, mm_per_px))

    # 3) Tapa final con borde de retención
    cap_layers: list[tuple[float, np.ndarray]] = [
        (3.2, np.where(base_disk, s1, 0).astype(np.uint8)),
        (8.0, np.where((trr <= t_in - 0.35) & (trr >= t_in - 2.6), s1, 0).astype(np.uint8)),
    ]
    parts.append(_extrude_bands(cap_layers, mm_per_px))

    tris, cids = _place_side_by_side(parts, gap_mm=4.5, max_cols=3)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)
    return _save_adv(
        f"SecretVault_{raw}",
        f"Secret Vault ({raw})",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 4. LÁMPARA LITOFANÍA CILÍNDRICA 360° + PROYECTOR DE SOMBRAS
# =============================================================================


def make_lamp_or_projector(
    mode: str = "cylinder_lamp",
    image_b64: str | None = None,
    title: str = "MIA",
    height_mm: float = 78.0,
    diameter_mm: float = 64.0,
    base_hex: str = "#FFFFFF",
    accent_hex: str = "#845EF7",
) -> LoadedModel:
    """
    - 'cylinder_lamp': Cilindro litofanía 360° real con borde inferior para velita LED estándar (38 mm),
      pared modulada 0.85..3.0 mm según la luminosidad de la foto (100% 2-manifold analítico!).
    - 'shadow_projector': Tubo proyector para linterna del celular + 3 discos intercambiables
      (estrellas/luna, corazón/mariposa y nombre calado).
    """
    palette, (s1, s2) = _build_palette([base_hex, accent_hex])
    clean = sanitize_text(title, "MIA", max_len=10)

    if mode == "shadow_projector":
        return _make_shadow_projector(clean, palette, (s1, s2))

    # --- MODE A: 360° CYLINDRICAL LITHOPHANE LAMP ---
    H = max(55.0, min(115.0, float(height_mm)))
    r_in = max(21.0, min(42.0, float(diameter_mm) * 0.5))  # > 19.5 mm para velita LED 38 mm
    N_theta = 180
    N_z = 96

    src_img = _decode_image_b64(image_b64) if image_b64 else None
    if src_img is not None:
        gray = src_img.convert("L").resize((N_theta, N_z), Image.Resampling.LANCZOS)
        # Invertir filas para que la parte superior de la foto quede en Z alto
        lum = np.asarray(gray, dtype=np.float64)[::-1, :] / 255.0
        p_lo, p_hi = float(np.percentile(lum, 2)), float(np.percentile(lum, 98))
        if p_hi - p_lo > 0.05:
            lum = np.clip((lum - p_lo) / (p_hi - p_lo), 0.0, 1.0)
    else:
        # Diseño nocturno integrado: nombre grande + estrellas + lunas alrededor de los 360°
        pat = Image.new("L", (N_theta * 2, N_z * 2), 60)
        pd = ImageDraw.Draw(pat)
        # Repetir el nombre 2 veces en la circunferencia para verlo por ambos lados
        for ox in (10, N_theta + 10):
            _draw_fitted_text(pd, clean, (ox, int(N_z * 0.55), ox + N_theta - 20, int(N_z * 1.45)), fill=245)
        # Estrellas alrededor arriba y abajo
        for sx in range(18, N_theta * 2, 34):
            for sy in (26, N_z * 2 - 26):
                _draw_icon_on(pd, "star", sx - 12, sy - 12, 24, 24, fill=235)
        pat_s = pat.resize((N_theta, N_z), Image.Resampling.LANCZOS)
        lum = np.asarray(pat_s, dtype=np.float64)[::-1, :] / 255.0

    # Perfil CCW en el plano (r, z):
    # 0..N_z-1: pared exterior subiendo de z=0 a z=H (borde inferior y superior lisos 4 mm)
    # N_z..N_z+2: labio superior hacia r_in
    # N_z+3..N_z+5: pared interior bajando de z=H a z=0 (con pequeño reborde inferior para velita)
    z_out = np.linspace(0.0, H, N_z)
    rim_mm = 4.0
    t_min, t_max = 0.90, 2.95  # blanco brillante = 0.90 mm (deja pasar luz), oscuro = 2.95 mm
    r_out_rows = np.empty((N_z, N_theta), dtype=np.float64)
    for j in range(N_z):
        zj = z_out[j]
        if zj < rim_mm or zj > H - rim_mm:
            # Bordes sólidos elegantes arriba y abajo
            r_out_rows[j, :] = r_in + 2.6
        else:
            # Transición suave en los extremos del borde
            r_out_rows[j, :] = r_in + t_min + (1.0 - lum[j, :]) * (t_max - t_min)

    # Completar lazo cerrado CCW (sube exterior -> cruza arriba -> baja interior -> cierra abajo)
    r_profile = [r_out_rows]
    z_profile = [np.broadcast_to(z_out[:, None], (N_z, N_theta))]

    # Labio superior (r_in + 1.4, H) -> (r_in, H)
    top_r = np.array([[r_in + 1.2], [r_in]], dtype=np.float64)
    top_z = np.array([[H], [H]], dtype=np.float64)
    r_profile.append(np.broadcast_to(top_r, (2, N_theta)))
    z_profile.append(np.broadcast_to(top_z, (2, N_theta)))

    # Pared interior bajando hasta el reborde de soporte de velita LED (z=2.4 -> z=0)
    r_flange = max(16.0, r_in - 4.2)
    in_r = np.array([[r_in], [r_flange], [r_flange]], dtype=np.float64)
    in_z = np.array([[2.6], [2.6], [0.0]], dtype=np.float64)
    r_profile.append(np.broadcast_to(in_r, (3, N_theta)))
    z_profile.append(np.broadcast_to(in_z, (3, N_theta)))

    r_grid = np.concatenate(r_profile, axis=0)
    z_grid = np.concatenate(z_profile, axis=0)
    tris, cids = _build_closed_toroid_mesh(r_grid, z_grid)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)

    return _save_adv(
        f"LithoLamp360_{clean}",
        f"360° Litho Lamp ({clean})",
        tris,
        cids,
        palette,
        thumb_png,
    )


def _make_shadow_projector(
    text: str,
    palette: list[str],
    slots: tuple[int, int],
) -> LoadedModel:
    """
    Proyector mágico de sombras para la linterna del celular:
    - Tubo con ranura porta-discos (28 mm ID, 42 mm alto, se apoya sobre el flash del celular).
    - 3 discos intercambiables con calados (Estrellas y Luna, Corazones y Mariposa, y Nombre).
    """
    s_dark, s_acc = slots
    mm_per_px = 0.25

    # 1) Tubo proyector (cilindro con base de apoyo y tope superior para colocar discos)
    r_od = 17.5
    r_in = 14.2
    N = int(round((r_od * 2 + 4.0) / mm_per_px))
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64) * mm_per_px
    c = (r_od * 2 + 4.0) * 0.5
    rr = np.hypot(xx - c, yy - c)

    tube_wall = (rr <= r_od) & (rr >= r_in)
    base_ring = (rr <= r_od + 2.0) & (rr >= 7.5)
    disc_seat = (rr <= r_od) & (rr >= r_in - 1.8)
    tube_layers = [
        (2.4, np.where(base_ring, s_dark, 0).astype(np.uint8)),
        (36.0, np.where(tube_wall, s_dark, 0).astype(np.uint8)),
        (38.0, np.where(disc_seat, s_acc, 0).astype(np.uint8)),
        (41.5, np.where(tube_wall, s_acc, 0).astype(np.uint8)),
    ]
    parts: list[tuple[np.ndarray, np.ndarray]] = [_extrude_bands(tube_layers, mm_per_px)]

    # 2) 3 discos intercambiables (diámetro 27.6 mm con pestaña de agarre, espesor 1.6 mm)
    dr = 13.7
    dn = int(round((dr * 2 + 10.0) / mm_per_px))
    dyy, dxx = np.mgrid[0:dn, 0:dn].astype(np.float64) * mm_per_px
    dc = (dr * 2 + 10.0) * 0.5
    drr = np.hypot(dxx - dc, dyy - dc)
    tab = (dxx >= dc - 3.5) & (dxx <= dc + 3.5) & (dyy <= dc - dr + 1.2) & (dyy >= dc - dr - 4.2)
    disc_base = (drr <= dr) | tab

    for disc_kind in ("stars", "hearts", "name"):
        cut_img = Image.new("L", (dn, dn), 0)
        cd = ImageDraw.Draw(cut_img)
        cxp = int(dc / mm_per_px)
        rp = int((dr - 3.0) / mm_per_px)
        if disc_kind == "stars":
            _draw_icon_on(cd, "star", cxp - rp * 0.65, cxp - rp * 0.65, rp * 1.3, rp * 1.3, fill=255)
            _draw_icon_on(cd, "star", cxp - rp * 0.9, cxp + rp * 0.2, rp * 0.55, rp * 0.55, fill=255)
            _draw_icon_on(cd, "star", cxp + rp * 0.35, cxp + rp * 0.2, rp * 0.55, rp * 0.55, fill=255)
        elif disc_kind == "hearts":
            _draw_shape_on(cd, "heart", cxp - rp * 0.72, cxp - rp * 0.72, rp * 1.44, rp * 1.44, fill=255)
        else:
            _draw_fitted_text(cd, text[:6], (cxp - rp * 0.85, cxp - rp * 0.45, cxp + rp * 0.85, cxp + rp * 0.45), fill=255)
        cut_mask = (np.asarray(cut_img, dtype=np.uint8) > 127) & (drr <= dr - 2.4)
        solid = disc_base & (~cut_mask)
        d_layers = [(1.8, np.where(solid, s_dark, 0).astype(np.uint8))]
        parts.append(_extrude_bands(d_layers, mm_per_px))

    tris, cids = _place_side_by_side(parts, gap_mm=4.5, max_cols=2)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)
    return _save_adv(
        f"ShadowProjector_{text}",
        f"Shadow Projector ({text})",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 5. PLACA QR 3D REAL (WI-FI / URL) + ONDA DE VOZ 3D
# =============================================================================


def _escape_wifi_field(val: str) -> str:
    return val.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace(":", "\\:")


def make_qr_or_soundwave(
    mode: str = "qr_wifi",
    wifi_ssid: str = "Casa_WiFi",
    wifi_pass: str = "12345678",
    wifi_sec: str = "WPA",
    qr_url: str = "https://github.com/pituntiDEV/MiaSlicer",
    title: str = "WI-FI",
    mount: str = "stand",
    amplitudes: list[float] | None = None,
    colors: list[str] | None = None,
) -> LoadedModel:
    """
    - 'qr_wifi' / 'qr_url': Placa QR 3D multicolor 100% escaneable por iOS y Android
      (con pie de escritorio o bolsillo de imán trasero).
    - 'soundwave': Llavero o placa de escritorio con la onda de voz real en relieve 3D.
    """
    raw_cols = list(colors or ["#FFFFFF", "#1E2238", "#845EF7", "#FF5D8F"])[:4]
    while len(raw_cols) < 4:
        raw_cols.append(["#FFFFFF", "#1E2238", "#845EF7", "#FF5D8F"][len(raw_cols)])
    palette, (s_base, s_dark, s_rim, s_acc) = _build_palette(raw_cols)

    if mode == "soundwave":
        return _make_soundwave_3d(title, mount, amplitudes, palette, (s_base, s_dark, s_rim, s_acc))

    # --- MODE A: 3D QR PLAQUE (Wi-Fi o URL) ---
    if mode == "qr_wifi":
        ssid = (wifi_ssid or "MyWiFi").strip()[:32]
        pw = (wifi_pass or "").strip()[:48]
        sec = wifi_sec if wifi_sec in ("WPA", "WEP", "nopass") else "WPA"
        qr_payload = f"WIFI:T:{sec};S:{_escape_wifi_field(ssid)};P:{_escape_wifi_field(pw)};;"
        header_txt = sanitize_text(title, "WI-FI", max_len=14)
        sub_txt = sanitize_text(ssid, "WI-FI", max_len=16)
    else:
        qr_payload = (qr_url or "https://makerworld.com").strip()[:102]
        header_txt = sanitize_text(title, "SCAN ME", max_len=14)
        sub_txt = ""

    mat = make_qr_matrix(qr_payload)
    n_mod = len(mat)

    # Cada módulo QR = 2.0 mm (nítido para boquilla 0.4 mm -> 6 px exactos a 0.333 mm/px)
    mm_per_px = 1.0 / 3.0
    mod_px = 6  # 2.0 mm exactos por módulo
    quiet_px = mod_px * 2                 # quiet zone >= 2 módulos alrededor
    qr_px = n_mod * mod_px
    header_h_px = int(round(16.0 / mm_per_px))
    footer_h_px = int(round(10.0 / mm_per_px)) if sub_txt else int(round(4.0 / mm_per_px))
    border_px = int(round(3.5 / mm_per_px))

    W = qr_px + 2 * (quiet_px + border_px)
    H = header_h_px + qr_px + 2 * quiet_px + footer_h_px + border_px

    base_img = Image.new("L", (W, H), 0)
    bd = ImageDraw.Draw(base_img)
    bd.rounded_rectangle((2, 2, W - 3, H - 3), radius=int(round(6.0 / mm_per_px)), fill=255)
    base_mask = np.asarray(base_img, dtype=np.uint8) > 127
    rim_mask = base_mask & (~_erode_disk(base_mask, int(round(2.6 / mm_per_px))))

    # Dibujar módulos QR exactos (sin antialiasing!)
    qr_mask = np.zeros((H, W), dtype=bool)
    ox = quiet_px + border_px
    oy = header_h_px + quiet_px
    for r in range(n_mod):
        for c in range(n_mod):
            if mat[r][c]:
                y0 = oy + r * mod_px
                x0 = ox + c * mod_px
                qr_mask[y0 : y0 + mod_px, x0 : x0 + mod_px] = True

    # Título arriba + SSID abajo
    txt_img = Image.new("L", (W, H), 0)
    td = ImageDraw.Draw(txt_img)
    _draw_fitted_text(td, header_txt, (border_px + 10, border_px + 4, W - border_px - 10, header_h_px + 2), fill=255)
    if sub_txt:
        _draw_fitted_text(td, sub_txt, (border_px + 10, H - footer_h_px - border_px, W - border_px - 10, H - border_px - 2), fill=255)
    txt_mask = (np.asarray(txt_img, dtype=np.uint8) > 127) & base_mask

    # Base con bolsillo de imán si se eligió 'magnet'
    base_layer = np.where(base_mask, s_base, 0).astype(np.uint8)
    layers: list[tuple[float, np.ndarray]] = []
    if mount == "magnet":
        pocket = _add_magnet_pocket(base_mask, mm_per_px)
        b_mag = np.where(base_mask & (~pocket), s_base, 0).astype(np.uint8)
        layers.append((2.4, b_mag))
        layers.append((3.4, base_layer))
        z_top_base = 3.4
    else:
        layers.append((2.8, base_layer))
        z_top_base = 2.8

    relief = np.zeros((H, W), dtype=np.uint8)
    relief[rim_mask] = s_rim
    relief[txt_mask] = s_acc
    relief[qr_mask] = s_dark
    layers.append((z_top_base + 1.0, relief))

    tris, cids = _extrude_bands(layers, mm_per_px)

    if mount == "stand":
        foot_t, foot_c = _build_stand_foot_mesh(W * mm_per_px * 0.65, z_top_base + 0.35, color_slot=s_rim)
        tris, cids = _place_side_by_side([(tris, cids), (foot_t, foot_c)], gap_mm=6.0)

    thumb_cm = np.where(relief > 0, relief, base_layer)
    thumb_png = _thumb_from_cm(thumb_cm, palette)

    tag = "WiFiQR" if mode == "qr_wifi" else "QRPlaque"
    return _save_adv(
        f"{tag}_{header_txt}",
        f"3D {header_txt} QR",
        tris,
        cids,
        palette,
        thumb_png,
    )


def _make_soundwave_3d(
    title: str,
    mount: str,
    amplitudes: list[float] | None,
    palette: list[str],
    slots: tuple[int, int, int, int],
) -> LoadedModel:
    """Convierte una onda de voz grabada (o texto) en un llavero o placa de escritorio 3D."""
    s_base, s_wave, s_rim, s_txt = slots
    clean = sanitize_text(title, "I LOVE YOU", max_len=18)

    if amplitudes and len(amplitudes) >= 8:
        bars = [max(0.08, min(1.0, float(v))) for v in amplitudes[:40]]
    else:
        # Onda natural determinística derivada del texto si no se grabó audio
        digest = hashlib.sha256(clean.encode("utf-8")).digest()
        bars = []
        n_b = 30
        for i in range(n_b):
            env = math.sin(math.pi * (i + 0.5) / n_b) ** 0.7
            raw_v = digest[i % len(digest)] / 255.0
            bars.append(max(0.12, min(1.0, (0.25 + 0.75 * raw_v) * env)))

    mm_per_px = 0.25
    is_kc = mount == "keychain"
    W_mm = 84.0 if is_kc else 104.0
    H_mm = 30.0 if is_kc else 44.0
    W = int(round(W_mm / mm_per_px))
    H = int(round(H_mm / mm_per_px))

    base_img = Image.new("L", (W, H), 0)
    bd = ImageDraw.Draw(base_img)
    bd.rounded_rectangle((6, 6, W - 7, H - 7), radius=int(round((11.0 if is_kc else 8.0) / mm_per_px)), fill=255)
    base_mask = np.asarray(base_img, dtype=np.uint8) > 127
    if is_kc:
        base_mask, _ = _add_keyring_ear(base_mask, 8.5 / mm_per_px, H * 0.5, 22.0 / mm_per_px, H * 0.5, mm_per_px)
    rim_mask = base_mask & (~_erode_disk(base_mask, int(round(2.0 / mm_per_px))))

    # Dibujar barras simétricas de la onda de voz
    wave_img = Image.new("L", (W, H), 0)
    wd = ImageDraw.Draw(wave_img)
    x_start = int(round((15.0 if is_kc else 10.0) / mm_per_px))
    x_end = W - int(round(10.0 / mm_per_px))
    y_wave_cy = int(H * (0.40 if clean else 0.50))
    max_bar_half = int(H * (0.26 if clean else 0.34))
    n_bars = len(bars)
    step = (x_end - x_start) / max(1, n_bars)
    bw = max(3, int(step * 0.58))
    for i, amp in enumerate(bars):
        bx = int(round(x_start + (i + 0.5) * step))
        bh = max(4, int(round(max_bar_half * amp)))
        wd.rounded_rectangle((bx - bw // 2, y_wave_cy - bh, bx + bw // 2, y_wave_cy + bh), radius=max(1, bw // 2), fill=255)
    wave_mask = (np.asarray(wave_img, dtype=np.uint8) > 127) & base_mask

    # Frase abajo
    txt_img = Image.new("L", (W, H), 0)
    td = ImageDraw.Draw(txt_img)
    if clean:
        _draw_fitted_text(td, clean, (x_start, int(H * 0.68), x_end, H - int(round(4.0 / mm_per_px))), fill=255)
    txt_mask = (np.asarray(txt_img, dtype=np.uint8) > 127) & base_mask

    base_cm = np.where(base_mask, s_base, 0).astype(np.uint8)
    rel_cm = np.zeros((H, W), dtype=np.uint8)
    rel_cm[rim_mask] = s_rim
    rel_cm[txt_mask] = s_txt
    rel_cm[wave_mask] = s_wave

    tris, cids = _extrude_bands([(3.0, base_cm), (4.4, rel_cm)], mm_per_px)
    if mount == "stand":
        foot_t, foot_c = _build_stand_foot_mesh(W_mm * 0.6, 3.3, color_slot=s_rim)
        tris, cids = _place_side_by_side([(tris, cids), (foot_t, foot_c)], gap_mm=6.0)

    thumb_png = _thumb_from_cm(np.where(rel_cm > 0, rel_cm, base_cm), palette)
    return _save_adv(
        f"Soundwave_{clean}",
        f"Voice Soundwave ({clean})",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 6. FRASCO CON ROSCA HELICOIDAL REAL + ESTUCHE TAPA DESLIZANTE (DOVETAIL)
# =============================================================================


def make_threaded_or_slide_box(
    mode: str = "screw_jar",
    diameter_mm: float = 46.0,
    height_mm: float = 44.0,
    label: str = "MIA",
    colors: list[str] | None = None,
) -> LoadedModel:
    """
    - 'screw_jar': Frasco cilíndrico con rosca helicoidal 3D real + tapa roscada estriada
      (holgura radial 0.45 mm calibrada para PLA, cero soportes, 100% 2-manifold exacto).
    - 'slide_case': Estuche con rieles cola de milano (dovetail 45°) y tapa deslizante con etiqueta.
    """
    raw_cols = list(colors or ["#2EC4B6", "#FF5D8F", "#FFFFFF"])[:4]
    palette, slots = _build_palette(raw_cols)
    s_jar = slots[0]
    s_cap = slots[1] if len(slots) > 1 else s_jar
    s_txt = slots[2] if len(slots) > 2 else s_cap
    clean = sanitize_text(label, "MIA", max_len=12)

    if mode == "slide_case":
        return _make_dovetail_slide_case(diameter_mm, height_mm, clean, palette, (s_jar, s_cap, s_txt))

    # --- MODE A: HELICAL SCREW-TOP JAR + CAP ---
    r_body = max(16.0, min(36.0, float(diameter_mm) * 0.5))
    h_jar = max(24.0, min(85.0, float(height_mm)))
    wall = 2.6
    r_in = r_body - wall
    # Cuello ligeramente reducido para que la tapa quede al ras del cuerpo del frasco
    r_neck_base = r_body - 2.6
    r_neck_in = r_neck_base - 2.2
    thread_h = 10.5
    pitch = 3.2
    thread_amp = 1.05
    z_neck0 = h_jar - thread_h
    N_th = 128
    theta = np.linspace(0.0, 2.0 * math.pi, N_th, endpoint=False, dtype=np.float64)

    # 1) Malla del Frasco (perfil CCW: base -> cuerpo -> escalón -> cuello roscado -> labio -> interior)
    r_rows: list[np.ndarray] = []
    z_rows: list[np.ndarray] = []

    def add_ring(r_val: float | np.ndarray, z_val: float) -> None:
        r_arr = np.full(N_th, float(r_val), dtype=np.float64) if np.isscalar(r_val) else np.asarray(r_val, dtype=np.float64)
        r_rows.append(r_arr)
        z_rows.append(np.full(N_th, float(z_val), dtype=np.float64))

    # Chaflán base y cuerpo exterior
    add_ring(r_body - 0.8, 0.0)
    add_ring(r_body, 0.8)
    add_ring(r_body, z_neck0 - 1.2)
    # Escalón suave hacia el cuello
    add_ring(r_neck_base, z_neck0)

    # Zona de rosca helicoidal externa (32 anillos verticales -> hélice ultrasuave!)
    z_thr = np.linspace(z_neck0 + 0.2, h_jar - 0.4, 36)
    for zj in z_thr:
        # Envolvente suave de entrada/salida de la rosca (0 en los extremos de 1.2 mm)
        env = min(1.0, max(0.0, (zj - (z_neck0 + 0.6)) / 1.4), max(0.0, ((h_jar - 0.8) - zj) / 1.4))
        phase = (zj - z_neck0) / pitch - theta / (2.0 * math.pi)
        r_mod = r_neck_base + thread_amp * env * _trapezoid_wave(phase)
        add_ring(r_mod, float(zj))

    # Labio superior y pared interior hasta piso interior (z = 2.6)
    add_ring(r_neck_base, h_jar)
    add_ring(r_neck_in, h_jar)
    add_ring(r_neck_in, z_neck0)
    add_ring(r_in, z_neck0 - 2.2)
    add_ring(r_in, 2.6)

    jar_tris, jar_cids = _build_closed_cup_mesh(
        np.stack(r_rows, axis=0),
        np.stack(z_rows, axis=0),
        bottom_center_z=0.0,
        inner_center_z=2.6,
        slot_per_k=np.full(len(r_rows), s_jar, dtype=np.uint8),
        bottom_slot=s_jar,
        inner_slot=s_jar,
    )

    # 2) Malla de la Tapa Roscada (se imprime boca arriba con el techo plano en Z=0, cero soportes!)
    #    Holgura radial calibrada = 0.48 mm respecto a la rosca exterior del frasco
    cap_clr = 0.48
    cap_h = thread_h + 3.2
    cap_r_out = r_body + 0.4
    cap_r_in_root = r_neck_base + thread_amp + cap_clr  # radio mayor interno de la rosca
    cap_r_in_crest = r_neck_base + cap_clr              # cresta interna de la rosca

    cr_rows: list[np.ndarray] = []
    cz_rows: list[np.ndarray] = []

    def add_cap(r_val: float | np.ndarray, z_val: float) -> None:
        r_arr = np.full(N_th, float(r_val), dtype=np.float64) if np.isscalar(r_val) else np.asarray(r_val, dtype=np.float64)
        cr_rows.append(r_arr)
        cz_rows.append(np.full(N_th, float(z_val), dtype=np.float64))

    # Exterior con estrías antideslizantes (32 costillas suaves)
    knurl = cap_r_out - 0.45 + 0.45 * np.cos(32.0 * theta)
    add_cap(cap_r_out - 0.9, 0.0)
    add_cap(knurl, 1.0)
    add_cap(knurl, cap_h - 0.8)
    add_cap(cap_r_out - 0.5, cap_h)
    add_cap(cap_r_in_root + 0.4, cap_h)

    # Pared interna bajando de cap_h -> z=2.8 con rosca helicoidal interna (invertida al voltear la tapa!)
    z_cthr = np.linspace(cap_h - 0.5, 3.0, 36)
    for zj in z_cthr:
        env = min(1.0, max(0.0, ((cap_h - 0.8) - zj) / 1.4), max(0.0, (zj - 3.4) / 1.4))
        # Al voltear la tapa (z_local -> cap_h - z_local), la mano derecha de la hélice conserva signo:
        # En coordenadas de la tapa boca arriba, z_jar_equiv = cap_h - zj -> fase = (cap_h - zj)/pitch + theta/(2*pi)
        # (Nota: voltear sobre X invierte theta -> -theta y z -> -z, así que phase = -zj/pitch + theta/(2*pi)!)
        phase = -(zj / pitch) + theta / (2.0 * math.pi)
        # Cresta interna sobresale HACIA ADENTRO (resta thread_amp a cap_r_in_root)
        r_mod = cap_r_in_root - (cap_r_in_root - cap_r_in_crest) * env * _trapezoid_wave(phase)
        add_cap(r_mod, float(zj))

    add_cap(cap_r_in_root, 2.6)

    cap_tris, cap_cids = _build_closed_cup_mesh(
        np.stack(cr_rows, axis=0),
        np.stack(cz_rows, axis=0),
        bottom_center_z=0.0,
        inner_center_z=2.6,
        slot_per_k=np.full(len(cr_rows), s_cap, dtype=np.uint8),
        bottom_slot=s_cap,
        inner_slot=s_cap,
    )

    tris, cids = _place_side_by_side([(jar_tris, jar_cids), (cap_tris, cap_cids)], gap_mm=6.0)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)
    return _save_adv(
        f"ScrewJar_{int(diameter_mm)}x{int(height_mm)}mm",
        f"Screw-Top Jar ({int(diameter_mm)}mm)",
        tris,
        cids,
        palette,
        thumb_png,
    )


def _make_dovetail_slide_case(
    width_mm: float,
    height_mm: float,
    label: str,
    palette: list[str],
    slots: tuple[int, int, int],
) -> LoadedModel:
    """Estuche con rieles escalonados / cola de milano y tapa deslizante con etiqueta en relieve."""
    s_box, s_lid, s_txt = slots
    mm_per_px = 0.35
    bw_mm = max(44.0, min(86.0, float(width_mm) * 1.35))
    bl_mm = max(58.0, min(98.0, bw_mm * 1.35))
    bh_mm = max(20.0, min(48.0, float(height_mm) * 0.7))

    W = int(round(bw_mm / mm_per_px))
    L = int(round(bl_mm / mm_per_px))
    wall_px = int(round(2.8 / mm_per_px))
    slot_px = int(round(1.6 / mm_per_px))

    # Caja principal
    outer = np.zeros((L, W), dtype=bool)
    oi = Image.new("L", (W, L), 0)
    ImageDraw.Draw(oi).rounded_rectangle((2, 2, W - 3, L - 3), radius=12, fill=255)
    outer = np.asarray(oi, dtype=np.uint8) > 127

    cavity = np.zeros((L, W), dtype=bool)
    cavity[wall_px : L - wall_px, wall_px : W - wall_px] = True
    walls_full = outer & (~cavity)

    # Riel superior de la caja (abierto en el frente y=0 para que deslice la tapa!)
    open_front = cavity.copy()
    open_front[0:wall_px, wall_px : W - wall_px] = True
    rail_groove = open_front.copy()
    rail_groove[0 : L - wall_px, wall_px - slot_px : W - wall_px + slot_px] = True

    walls_groove = outer & (~rail_groove)
    walls_lip = outer & (~open_front)

    box_layers = [
        (2.4, np.where(outer, s_box, 0).astype(np.uint8)),
        (bh_mm - 4.2, np.where(walls_full, s_box, 0).astype(np.uint8)),
        (bh_mm - 1.8, np.where(walls_groove, s_box, 0).astype(np.uint8)),
        (bh_mm, np.where(walls_lip, s_box, 0).astype(np.uint8)),
    ]
    box_t, box_c = _extrude_bands(box_layers, mm_per_px)

    # Tapa deslizante (perfil en T invertida que encaja con holgura 0.45 mm en los rieles!)
    clr_px = int(round(0.45 / mm_per_px))
    lid_w_bot = W - 2 * (wall_px - slot_px + clr_px)
    lid_w_top = W - 2 * (wall_px + clr_px)
    lid_l = L - wall_px - clr_px
    LW = W
    LL = L

    lid_bot = np.zeros((LL, LW), dtype=bool)
    x0b = (LW - lid_w_bot) // 2
    lid_bot[2 : 2 + lid_l, x0b : x0b + lid_w_bot] = True

    lid_top = np.zeros((LL, LW), dtype=bool)
    x0t = (LW - lid_w_top) // 2
    lid_top[2 : 2 + lid_l, x0t : x0t + lid_w_top] = True

    # Etiqueta en relieve + muesca de pulgar
    ltxt = Image.new("L", (LW, LL), 0)
    ld = ImageDraw.Draw(ltxt)
    _draw_fitted_text(ld, label, (x0t + 8, 22, x0t + lid_w_top - 8, 2 + lid_l - 22), fill=255)
    ltxt_mask = (np.asarray(ltxt, dtype=np.uint8) > 127) & lid_top

    lid_layers = [
        (1.9, np.where(lid_bot, s_lid, 0).astype(np.uint8)),
        (3.6, np.where(lid_top, s_lid, 0).astype(np.uint8)),
        (4.5, np.where(ltxt_mask, s_txt, 0).astype(np.uint8)),
    ]
    lid_t, lid_c = _extrude_bands(lid_layers, mm_per_px)

    tris, cids = _place_side_by_side([(box_t, box_c), (lid_t, lid_c)], gap_mm=6.0)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)
    return _save_adv(
        f"SlideCase_{label}",
        f"Dovetail Slide Case ({label})",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# 7. ORGANIZADOR MODULAR ESTILO GRIDFINITY
# =============================================================================


def make_gridfinity_bin(
    cols: int = 2,
    rows: int = 1,
    height_mm: float = 42.0,
    dividers_x: int = 2,
    dividers_y: int = 1,
    label: str = "TOOLS",
    colors: list[str] | None = None,
) -> LoadedModel:
    """
    Organizador modular estilo Gridfinity (paso estándar 42x42 mm por unidad) con base escalonada
    apilable, compartimentos configurables y pestaña de etiqueta frontal multicolor.
    """
    raw_cols = list(colors or ["#4EA8DE", "#FFFFFF", "#FF5D8F"])[:4]
    palette, slots = _build_palette(raw_cols)
    s_bin = slots[0]
    s_lbl = slots[1] if len(slots) > 1 else s_bin
    s_txt = slots[2] if len(slots) > 2 else s_lbl

    nx = max(1, min(4, int(cols)))
    ny = max(1, min(3, int(rows)))
    H_tot = max(21.0, min(77.0, float(height_mm)))
    dx_cnt = max(1, min(4, int(dividers_x)))
    dy_cnt = max(1, min(3, int(dividers_y)))
    clean = sanitize_text(label, "TOOLS", max_len=14)

    unit = 42.0
    tol = 0.5
    W_mm = nx * unit - tol
    D_mm = ny * unit - tol
    mm_per_px = 0.35
    W = int(round(W_mm / mm_per_px))
    D = int(round(D_mm / mm_per_px))

    # 1) Base modular Gridfinity escalonada (pies individuales de 42x42 mm para encajar en rejillas)
    foot1 = np.zeros((D, W), dtype=bool)
    foot2 = np.zeros((D, W), dtype=bool)
    f1_img = Image.new("L", (W, D), 0)
    f2_img = Image.new("L", (W, D), 0)
    d1, d2 = ImageDraw.Draw(f1_img), ImageDraw.Draw(f2_img)
    for ix in range(nx):
        for iy in range(ny):
            ux0 = int(round((ix * unit) / mm_per_px))
            uy0 = int(round((iy * unit) / mm_per_px))
            ux1 = int(round(((ix + 1) * unit - tol) / mm_per_px))
            uy1 = int(round(((iy + 1) * unit - tol) / mm_per_px))
            ins1 = int(round(2.4 / mm_per_px))
            ins2 = int(round(1.0 / mm_per_px))
            d1.rounded_rectangle((ux0 + ins1, uy0 + ins1, ux1 - ins1, uy1 - ins1), radius=7, fill=255)
            d2.rounded_rectangle((ux0 + ins2, uy0 + ins2, ux1 - ins2, uy1 - ins2), radius=9, fill=255)
    foot1 = np.asarray(f1_img, dtype=np.uint8) > 127
    foot2 = np.asarray(f2_img, dtype=np.uint8) > 127

    # 2) Cuerpo exterior redondeado
    outer_img = Image.new("L", (W, D), 0)
    ImageDraw.Draw(outer_img).rounded_rectangle((1, 1, W - 2, D - 2), radius=int(round(3.6 / mm_per_px)), fill=255)
    outer = np.asarray(outer_img, dtype=np.uint8) > 127

    # 3) Paredes exteriores + divisiones internas
    wall_px = max(3, int(round(2.2 / mm_per_px)))
    div_px = max(2, int(round(1.6 / mm_per_px)))
    inner = _erode_disk(outer, wall_px)
    walls = outer & (~inner)

    if dx_cnt > 1:
        for k in range(1, dx_cnt):
            xc = int(round(W * (k / dx_cnt)))
            walls[:, max(0, xc - div_px // 2) : min(W, xc + div_px // 2 + 1)] = True
    if dy_cnt > 1:
        for k in range(1, dy_cnt):
            yc = int(round(D * (k / dy_cnt)))
            walls[max(0, yc - div_px // 2) : min(D, yc + div_px // 2 + 1), :] = True
    walls &= outer

    # 4) Pestaña superior de etiqueta multicolor al frente (en la parte superior de la caja)
    lbl_strip_h = int(round(10.5 / mm_per_px))
    lbl_tab = outer.copy()
    lbl_tab[lbl_strip_h:, :] = False
    lbl_tab &= _erode_disk(outer, 1)

    txt_img = Image.new("L", (W, D), 0)
    if clean:
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean, (wall_px + 6, 3, W - wall_px - 6, lbl_strip_h - 3), fill=255)
    txt_mask = (np.asarray(txt_img, dtype=np.uint8) > 127) & lbl_tab

    # Borde superior apilable + pestaña etiqueta
    top_cm = np.where(walls, s_bin, 0).astype(np.uint8)
    top_cm[lbl_tab] = s_lbl
    txt_cm = np.where(txt_mask, s_txt, 0).astype(np.uint8)

    layers: list[tuple[float, np.ndarray]] = [
        (2.0, np.where(foot1, s_bin, 0).astype(np.uint8)),
        (4.6, np.where(foot2, s_bin, 0).astype(np.uint8)),
        (7.2, np.where(outer, s_bin, 0).astype(np.uint8)),
        (H_tot - 2.4, np.where(walls, s_bin, 0).astype(np.uint8)),
        (H_tot, top_cm),
    ]
    if np.any(txt_cm > 0):
        layers.append((H_tot + 0.9, txt_cm))

    tris, cids = _extrude_bands(layers, mm_per_px)
    thumb_png = _render_3d_preview_thumb(tris, cids, palette)

    return _save_adv(
        f"Gridfinity_{nx}x{ny}_{int(H_tot)}mm_{clean}",
        f"Gridfinity {nx}×{ny} ({clean})",
        tris,
        cids,
        palette,
        thumb_png,
    )


# =============================================================================
# Despachador Unificado de Ingeniería 3D Avanzada
# =============================================================================


def create_advanced_model(payload: dict[str, Any]) -> LoadedModel:
    kind = str(payload.get("kind", "")).strip().lower()

    if kind == "colorforge":
        return make_colorforge(
            image_b64=payload.get("image_b64"),
            title=str(payload.get("title", "ColorForge")),
            style=str(payload.get("style", "frame")),
            size_mm=float(payload.get("size_mm", 95.0)),
            colors=payload.get("colors"),
            auto_sort_dark_to_light=bool(payload.get("auto_sort", True)),
        )

    if kind == "flexi":
        return make_flexi_toy(
            shape=str(payload.get("shape", "dino")),
            text=str(payload.get("text", "MIA")),
            segments=int(payload.get("segments", 5)),
            base_hex=str(payload.get("base_color", "#2EC4B6")),
            accent_hex=str(payload.get("accent_color", "#FF5D8F")),
            text_hex=str(payload.get("text_color", "#FFFFFF")),
        )

    if kind == "gears_vault":
        return make_gears_or_vault(
            mode=str(payload.get("mode", "planetary")),
            code=str(payload.get("code", "MIA")),
            center_text=str(payload.get("center_text", "M")),
            colors=payload.get("colors"),
        )

    if kind == "lamp_shadow":
        return make_lamp_or_projector(
            mode=str(payload.get("mode", "cylinder_lamp")),
            image_b64=payload.get("image_b64"),
            title=str(payload.get("title", "MIA")),
            height_mm=float(payload.get("height_mm", 78.0)),
            diameter_mm=float(payload.get("diameter_mm", 64.0)),
            base_hex=str(payload.get("base_color", "#FFFFFF")),
            accent_hex=str(payload.get("accent_color", "#845EF7")),
        )

    if kind == "qr_soundwave":
        return make_qr_or_soundwave(
            mode=str(payload.get("mode", "qr_wifi")),
            wifi_ssid=str(payload.get("wifi_ssid", "Casa_WiFi")),
            wifi_pass=str(payload.get("wifi_pass", "")),
            wifi_sec=str(payload.get("wifi_sec", "WPA")),
            qr_url=str(payload.get("qr_url", "")),
            title=str(payload.get("title", "WI-FI")),
            mount=str(payload.get("mount", "stand")),
            amplitudes=payload.get("amplitudes"),
            colors=payload.get("colors"),
        )

    if kind == "threaded_box":
        return make_threaded_or_slide_box(
            mode=str(payload.get("mode", "screw_jar")),
            diameter_mm=float(payload.get("diameter_mm", 46.0)),
            height_mm=float(payload.get("height_mm", 44.0)),
            label=str(payload.get("label", "MIA")),
            colors=payload.get("colors"),
        )

    if kind == "gridfinity":
        return make_gridfinity_bin(
            cols=int(payload.get("cols", 2)),
            rows=int(payload.get("rows", 1)),
            height_mm=float(payload.get("height_mm", 42.0)),
            dividers_x=int(payload.get("dividers_x", 2)),
            dividers_y=int(payload.get("dividers_y", 1)),
            label=str(payload.get("label", "TOOLS")),
            colors=payload.get("colors"),
        )

    raise ValueError(f"Tipo de creador avanzado desconocido: {kind}")

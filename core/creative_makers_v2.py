"""
10 Nuevos Creadores 3D del Taller Mágico de MiaSlicer (v2):
 13. Custom 3D Jigsaw Puzzle (4, 6 o 9 piezas encajables con pestañas reales)
 14. Print-in-Place Gyro Fidget (anillos concéntricos biselados que salen girando)
 15. Cake & Cupcake Toppers (adornos para pastel/cupcakes con palitos integrados)
 16. Portable Tic-Tac-Toe Game (tablero 3x3 + 5 fichas J1 + 5 fichas J2 en una cama)
 17. Magic Photo Lithophane (foto real -> relieve translúcido de 10 niveles de luz)
 18. Mini Treasure / Trinket Box + Custom Lid (cajita con rebaje + tapa multicolor encajable)
 19. Instax / Mini Photo Frame (marco con ranura trasera para foto + base o imán)
 20. 2-Piece Snap-Fit Phone / Tablet Stand (soporte plano encajable en X, cero soportes)
 21. Pet ID Collar Tag (huesito, pez, huella, corazón con nombre + teléfono)
 22. Hair Clip Ornaments & Party Glasses (broches con ranura trasera + lentes con patitas)

Todos generan mallas 100% cerradas (2-manifold exacto), cero soportes y .3mf multicolor (1..4 colores).
"""

from __future__ import annotations

import base64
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
    _draw_fitted_text,
    _draw_icon_on,
    _draw_shape_on,
    _erode_disk,
    _erode_square,
    _finalize_creation,
    _fix_saddles,
    _pad_clear_border,
    _place_side_by_side,
    _render_color_map_thumb,
    extrude_layer_stack,
    sanitize_text,
)
from core.mesh_loader import LoadedModel, _normalize_hex_color


def _build_palette(colors: list[str]) -> tuple[list[str], list[int]]:
    """Construye paleta deduplicada de 1..4 colores y devuelve (paleta, [slot_por_cada_color])."""
    pal: list[str] = []
    slots: list[int] = []
    for raw in colors:
        c = _normalize_hex_color(raw)
        if c in pal:
            slots.append(pal.index(c) + 1)
        elif len(pal) < 4:
            pal.append(c)
            slots.append(len(pal))
        else:
            slots.append(len(pal))
    if not pal:
        pal = ["#FF5D8F"]
        slots = [1 for _ in colors]
    return pal, slots


def _draw_extra_shape(
    draw: ImageDraw.ImageDraw,
    shape: str,
    x0: float,
    y0: float,
    bw: float,
    bh: float,
    fill: int = 255,
) -> tuple[float, float, float, float]:
    """Formas adicionales (bone, fish, bow, rect) + delegación a _draw_shape_on."""
    cx = x0 + bw * 0.5
    cy = y0 + bh * 0.5

    if shape == "bone":
        # Huesito adorable de perrito
        bar_h = bh * 0.44
        draw.rounded_rectangle(
            (x0 + bw * 0.16, cy - bar_h * 0.5, x0 + bw * 0.84, cy + bar_h * 0.5),
            radius=int(bar_h * 0.25),
            fill=fill,
        )
        knob_r = bh * 0.27
        for kx, ky in [
            (x0 + bw * 0.16, cy - bh * 0.21),
            (x0 + bw * 0.16, cy + bh * 0.21),
            (x0 + bw * 0.84, cy - bh * 0.21),
            (x0 + bw * 0.84, cy + bh * 0.21),
        ]:
            draw.ellipse((kx - knob_r, ky - knob_r, kx + knob_r, ky + knob_r), fill=fill)
        return (x0 + bw * 0.20, cy - bar_h * 0.46, x0 + bw * 0.80, cy + bar_h * 0.46)

    if shape == "fish":
        # Pescadito kawaii para collar de gatito
        draw.ellipse((x0 + bw * 0.04, y0 + bh * 0.12, x0 + bw * 0.76, y0 + bh * 0.88), fill=fill)
        tail = [
            (x0 + bw * 0.66, cy),
            (x0 + bw * 0.96, y0 + bh * 0.14),
            (x0 + bw * 0.88, cy),
            (x0 + bw * 0.96, y0 + bh * 0.86),
        ]
        draw.polygon(tail, fill=fill)
        # Redondear puntas de la cola
        tr = bh * 0.09
        draw.ellipse((x0 + bw * 0.93 - tr, y0 + bh * 0.17 - tr, x0 + bw * 0.93 + tr, y0 + bh * 0.17 + tr), fill=fill)
        draw.ellipse((x0 + bw * 0.93 - tr, y0 + bh * 0.83 - tr, x0 + bw * 0.93 + tr, y0 + bh * 0.83 + tr), fill=fill)
        return (x0 + bw * 0.14, y0 + bh * 0.24, x0 + bw * 0.68, y0 + bh * 0.76)

    if shape == "bow":
        # Moño coqueto para el cabello
        for side in (-1, 1):
            pts = [
                (cx, cy),
                (cx + side * bw * 0.46, y0 + bh * 0.08),
                (cx + side * bw * 0.48, y0 + bh * 0.92),
            ]
            draw.polygon(pts, fill=fill)
            rx = bw * 0.22
            ry = bh * 0.40
            ex = cx + side * bw * 0.30
            draw.ellipse((ex - rx, cy - ry, ex + rx, cy + ry), fill=fill)
        kr = min(bw, bh) * 0.25
        draw.ellipse((cx - kr, cy - kr, cx + kr, cy + kr), fill=fill)
        return (cx - bw * 0.30, cy - bh * 0.28, cx + bw * 0.30, cy + bh * 0.28)

    if shape == "rect":
        rad = max(4, int(round(min(bw, bh) * 0.16)))
        draw.rounded_rectangle((x0, y0, x0 + bw, y0 + bh), radius=rad, fill=fill)
        return (x0 + bw * 0.10, y0 + bh * 0.14, x0 + bw * 0.90, y0 + bh * 0.86)

    return _draw_shape_on(draw, shape, x0, y0, bw, bh, fill=fill)


# ==============================================================================
# 13. CUSTOM 3D JIGSAW PUZZLE (4, 6 o 9 piezas encajables con pestañas reales)
# ==============================================================================


def create_puzzle_3d(
    text: str = "MIA",
    *,
    pieces_count: int = 4,  # 4 (2x2) | 6 (3x2) | 9 (3x3)
    shape: str = "rect",    # rect | heart | circle
    icon: str = "star",
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    icon_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=12, default="MIA")
    clean_shape = shape if shape in ("rect", "heart", "circle") else "rect"
    clean_icon = icon if icon in ("none", "heart", "star", "crown", "paw", "flower", "butterfly", "rainbow") else "star"

    if int(pieces_count or 4) >= 9:
        cols_n, rows_n = 3, 3
        pw_mm, ph_mm = 92.0, 92.0
    elif int(pieces_count or 4) >= 6:
        cols_n, rows_n = 3, 2
        pw_mm, ph_mm = 98.0, 68.0
    else:
        cols_n, rows_n = 2, 2
        pw_mm, ph_mm = 86.0, 74.0

    palette, [s_base, s_txt, s_rim, s_ic] = _build_palette([base_hex, text_hex, rim_hex, icon_hex])
    px_mm = 0.34
    ss = 2
    ppm = (1.0 / px_mm) * ss
    pad_mm = 4.0

    w_hi = int(math.ceil((pw_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((ph_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw, bh = pw_mm * ppm, ph_mm * ppm

    # Silueta completa del rompecabezas
    full_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = _draw_extra_shape(ImageDraw.Draw(full_img), clean_shape, bx0, by0, bw, bh, fill=255)
    full_mask = _pad_clear_border(np.array(full_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)

    # Arte multicolor superior (borde + texto + ícono)
    rim_out = max(3, int(round(1.5 / px_mm)))
    rim_in = max(rim_out + 3, int(round(3.6 / px_mm)))
    rim_lo = _erode_disk(full_mask, rim_out) & (~_erode_disk(full_mask, rim_in))

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    ic_img = Image.new("L", (w_hi, h_hi), 0)
    if clean_icon != "none":
        ic_sz = (tbox[3] - tbox[1]) * 0.44
        _draw_icon_on(ImageDraw.Draw(ic_img), clean_icon, 0.5 * (tbox[0] + tbox[2]), tbox[1] + ic_sz * 0.50, ic_sz, fill=255)
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, (tbox[0], tbox[1] + ic_sz * 0.92, tbox[2], tbox[3]), ppm, fill=255, stroke_mm=0.38)
    else:
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, tbox, ppm, fill=255, stroke_mm=0.42)

    txt_lo = np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115
    ic_lo = np.array(ic_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115

    detail_all = (rim_lo | txt_lo | ic_lo) & full_mask
    detail_cols_all = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    detail_cols_all[ic_lo] = s_ic
    detail_cols_all[txt_lo] = s_txt

    # Asignar cada píxel a su celda (row, col) + pestañas circulares reales con holgura 0.42 mm
    yy, xx = np.mgrid[:h_lo, :w_lo]
    x_min_lo = pad_mm / px_mm
    y_min_lo = pad_mm / px_mm
    cell_w_lo = (pw_mm / cols_n) / px_mm
    cell_h_lo = (ph_mm / rows_n) / px_mm

    # Mapa inicial de dueño de celda
    col_idx = np.clip(((xx - x_min_lo) / cell_w_lo).astype(np.int32), 0, cols_n - 1)
    row_idx = np.clip(((yy - y_min_lo) / cell_h_lo).astype(np.int32), 0, rows_n - 1)
    owner = row_idx * cols_n + col_idx

    # Construir pestañas encajables en cada arista interna (horizontal y vertical)
    tab_r = min(cell_w_lo, cell_h_lo) * 0.165
    tab_off = tab_r * 0.72
    neck_hw = tab_r * 0.52

    # Aristas verticales entre (r, c) y (r, c+1)
    for r in range(rows_n):
        for c in range(cols_n - 1):
            seam_x = x_min_lo + (c + 1) * cell_w_lo
            mid_y = y_min_lo + (r + 0.5) * cell_h_lo
            sign = 1.0 if ((r + c) % 2 == 0) else -1.0
            giver = r * cols_n + (c if sign > 0 else c + 1)
            bulb = ((xx - (seam_x + sign * tab_off)) ** 2 + (yy - mid_y) ** 2) <= (tab_r * tab_r)
            neck = (np.abs(yy - mid_y) <= neck_hw) & (
                (xx >= seam_x) & (xx <= seam_x + tab_off) if sign > 0 else (xx <= seam_x) & (xx >= seam_x - tab_off)
            )
            owner[bulb | neck] = giver

    # Aristas horizontales entre (r, c) y (r+1, c)
    for r in range(rows_n - 1):
        for c in range(cols_n):
            mid_x = x_min_lo + (c + 0.5) * cell_w_lo
            seam_y = y_min_lo + (r + 1) * cell_h_lo
            sign = 1.0 if ((r + c) % 2 == 0) else -1.0
            giver = (r if sign > 0 else r + 1) * cols_n + c
            bulb = ((xx - mid_x) ** 2 + (yy - (seam_y + sign * tab_off)) ** 2) <= (tab_r * tab_r)
            neck = (np.abs(xx - mid_x) <= neck_hw) & (
                (yy >= seam_y) & (yy <= seam_y + tab_off) if sign > 0 else (yy <= seam_y) & (yy >= seam_y - tab_off)
            )
            owner[bulb | neck] = giver

    # Extruir cada pieza recortando 1 píxel (~0.34 mm por lado -> 0.42-0.68 mm de holgura cómoda!)
    clearance_px = max(1, int(round(0.24 / px_mm)))
    parts: list[tuple[np.ndarray, np.ndarray]] = []
    for pid in range(rows_n * cols_n):
        pmask = full_mask & (owner == pid)
        # Aplicar pequeña holgura en las costuras internas para que encajen fácil en la mano
        pmask = _erode_disk(pmask, clearance_px)
        pmask = _pad_clear_border(pmask, 2)
        if pmask.sum() < 40:
            continue
        p_safe = _erode_square(pmask, 1)
        p_det = _fix_saddles(detail_all & p_safe) & p_safe

        # Recortar a bounding box de la pieza para máxima velocidad
        rs, cs = np.nonzero(pmask)
        r0, r1 = max(0, int(rs.min()) - 2), min(h_lo, int(rs.max()) + 3)
        c0, c1 = max(0, int(cs.min()) - 2), min(w_lo, int(cs.max()) + 3)
        pm_sub = _pad_clear_border(pmask[r0:r1, c0:c1], 2)
        pd_sub = _fix_saddles(p_det[r0:r1, c0:c1] & _erode_square(pm_sub, 1)) & _erode_square(pm_sub, 1)
        pc_sub = detail_cols_all[r0:r1, c0:c1]

        pt, pc = extrude_layer_stack(
            [
                (pm_sub, 0.0, 2.8, s_base),
                (pd_sub, 2.8, 4.0, pc_sub),
            ],
            px_mm=px_mm,
            smooth_masks=[pm_sub],
            smooth_passes=1,
        )
        parts.append((pt, pc))

    final_t, final_c = _place_side_by_side(parts, gap_mm=4.5, max_cols=cols_n)
    preview_c = np.where(detail_all, detail_cols_all, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(full_mask, preview_c, palette, highlight_mask=detail_all)
    prefix = f"Rompecabezas {rows_n * cols_n}p" if lang == "es" else f"{rows_n * cols_n}pc Puzzle"
    return _finalize_creation(
        filename_stem=f"Puzzle_{clean_text}_{rows_n * cols_n}pc",
        display_name=f"{clean_text} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="puzzle",
    )


# ==============================================================================
# 14. PRINT-IN-PLACE GYRO FIDGET (Anillos concéntricos biselados que giran)
# ==============================================================================


def create_fidget_gyro(
    *,
    shape: str = "circle",  # circle | heart | star | flower | hexagon
    rings: int = 4,         # 3 | 4
    center_text: str = "M",
    colors: list[str] | None = None,
    lang: str = "en",
) -> LoadedModel:
    clean_shape = shape if shape in ("circle", "heart", "star", "flower", "hexagon") else "circle"
    n_rings = 3 if int(rings or 4) <= 3 else 4
    clean_txt = sanitize_text(center_text, max_len=3, default="")

    raw_cols = list(colors or ["#FF5D8F", "#2EC4B6", "#FFB703", "#845EF7"])
    while len(raw_cols) < 4:
        raw_cols.append("#FFFFFF")
    palette, col_slots = _build_palette(raw_cols[:4])

    px_mm = 0.28
    ss = 2
    ppm = (1.0 / px_mm) * ss
    outer_mm = 70.0 if n_rings == 4 else 58.0
    pad_mm = 4.0

    w_hi = int(math.ceil((outer_mm + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((outer_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    # Dibujar forma exterior a resolución alta y calcular distancia exacta desde el borde (por erosiones)
    outer_img = Image.new("L", (w_hi, h_hi), 0)
    _draw_extra_shape(ImageDraw.Draw(outer_img), clean_shape, pad_mm * ppm, pad_mm * ppm, outer_mm * ppm, outer_mm * ppm, fill=255)
    outer_lo = _pad_clear_border(np.array(outer_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 3)

    # Mapa de distancia aproximada al borde (mm hacia el centro) por erosiones sucesivas de 1 px
    dist_px = np.zeros((h_lo, w_lo), dtype=np.float32)
    cur = outer_lo.copy()
    step = 0
    while cur.any() and step < 160:
        step += 1
        dist_px[cur] = float(step)
        cur = _erode_disk(cur, 1)
    dist_mm = dist_px * px_mm
    max_d = float(dist_mm.max())

    # Repartir `n_rings` anillos concéntricos + medallón central con holgura real de 0.65 mm
    # y perfil biselado < > (ensanchado en z medio para que queden cautivos sin salirse!)
    gap_mm = 0.65
    ring_w = max(3.6, min(5.4, (max_d * 0.68) / n_rings))

    # Calcular bandas radiales (d_outer, d_inner) desde el borde exterior (d=0) hacia adentro
    bands: list[tuple[float, float, int]] = []
    d_cursor = 0.0
    for idx in range(n_rings):
        d0 = d_cursor
        d1 = d0 + ring_w
        if d1 >= max_d - 4.0:
            break
        bands.append((d0, d1, col_slots[idx % len(col_slots)]))
        d_cursor = d1 + gap_mm
    # Medallón central sólido
    center_d0 = d_cursor
    center_slot = col_slots[len(bands) % len(col_slots)]

    # 7 capas Z (0..8.4 mm): el perfil de cada anillo se desplaza radialmente hacia adentro en las capas medias
    # creando un encaje en V (><) de 22° que imprime SIN soportes y mantiene cada anillo cautivo!
    z_breaks = [0.0, 1.2, 2.4, 3.6, 4.8, 6.0, 7.2, 8.4]
    # Desplazamiento radial (mm hacia el centro) en cada capa: 0 en base/cima, +1.05 mm en el centro
    shifts = [0.0, 0.35, 0.75, 1.05, 0.75, 0.35, 0.0]

    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []
    preview_mask = np.zeros((h_lo, w_lo), dtype=bool)
    preview_cols = np.ones((h_lo, w_lo), dtype=np.uint8)

    for k in range(len(z_breaks) - 1):
        z0, z1 = z_breaks[k], z_breaks[k + 1]
        sh = shifts[k]
        layer_m = np.zeros((h_lo, w_lo), dtype=bool)
        layer_c = np.ones((h_lo, w_lo), dtype=np.uint8)

        for b_idx, (d0, d1, slot) in enumerate(bands):
            # El anillo exterior mantiene borde externo recto; las paredes entre anillos llevan el bisel < >
            eff_d0 = d0 if b_idx == 0 else (d0 + sh)
            eff_d1 = d1 + sh
            rm = (dist_mm >= eff_d0) & (dist_mm <= eff_d1) & outer_lo
            layer_m |= rm
            layer_c[rm] = slot

        cm = (dist_mm >= (center_d0 + sh)) & outer_lo
        layer_m |= cm
        layer_c[cm] = center_slot

        layer_m = _pad_clear_border(layer_m, 2)
        layers.append((layer_m, z0, z1, layer_c))
        if k == 0:
            preview_mask = layer_m.copy()
            preview_cols = layer_c.copy()

    # Inicial o ícono opcional en relieve en el centro del medallón (Z = 8.4..9.4 mm)
    if clean_txt:
        center_top = (dist_mm >= (center_d0 + 1.2)) & outer_lo
        if center_top.sum() > 30:
            rs, cs = np.nonzero(center_top)
            tbox = (float(cs.min()) * ss, float(rs.min()) * ss, float(cs.max()) * ss, float(rs.max()) * ss)
            txt_img = Image.new("L", (w_hi, h_hi), 0)
            _draw_fitted_text(ImageDraw.Draw(txt_img), clean_txt, tbox, ppm, fill=255, stroke_mm=0.25)
            txt_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & _erode_square(center_top, 1))
            if txt_lo.any():
                txt_slot = col_slots[0] if col_slots[0] != center_slot else col_slots[1 % len(col_slots)]
                layers.append((txt_lo, 8.4, 9.4, txt_slot))
                preview_cols[txt_lo] = txt_slot

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=[outer_lo], smooth_passes=1)
    thumb = _render_color_map_thumb(preview_mask, preview_cols, palette)
    prefix = "Fidget Giratorio" if lang == "es" else "Gyro Fidget"
    return _finalize_creation(
        filename_stem=f"Fidget_{clean_shape}_{clean_txt or 'gyro'}",
        display_name=f"{clean_shape.capitalize()} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="fidget",
    )


# ==============================================================================
# 15. CAKE & CUPCAKE TOPPERS (Adornos con palitos integrados)
# ==============================================================================


def create_cake_topper(
    line1: str = "HAPPY BDAY",
    *,
    line2: str = "MIA",
    mode: str = "cake",       # cake (2 palitos) | cupcake (1 palito)
    top_icon: str = "crown",  # crown | star | heart | butterfly | rainbow | none
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    icon_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    l1 = sanitize_text(line1, max_len=14, default="FELIZ CUMPLE" if lang == "es" else "HAPPY BDAY")
    l2 = sanitize_text(line2, max_len=12, default="MIA")
    ic = top_icon if top_icon in ("none", "crown", "star", "heart", "butterfly", "rainbow") else "crown"
    palette, [s_base, s_txt, s_rim, s_ic] = _build_palette([base_hex, text_hex, rim_hex, icon_hex])

    is_cupcake = (mode == "cupcake")
    px_mm = 0.28 if is_cupcake else 0.34
    ss = 2
    ppm = (1.0 / px_mm) * ss

    head_w = 54.0 if is_cupcake else max(106.0, min(148.0, 62.0 + 6.4 * max(len(l1), len(l2))))
    head_h = 38.0 if is_cupcake else (60.0 if l2 else 46.0)
    stake_len = 28.0 if is_cupcake else 46.0
    pad_mm = 4.0

    total_w = head_w + 2 * pad_mm
    total_h = head_h + stake_len + 2 * pad_mm
    w_hi = int(math.ceil(total_w * ppm))
    h_hi = int(math.ceil(total_h * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw, bh = head_w * ppm, head_h * ppm
    cx = bx0 + bw * 0.5

    body_img = Image.new("L", (w_hi, h_hi), 0)
    bd = ImageDraw.Draw(body_img)
    # Silueta festiva tipo nube/cartel redondeado
    bd.rounded_rectangle((bx0, by0 + bh * 0.14, bx0 + bw, by0 + bh), radius=int(bh * 0.34), fill=255)
    # Adorno corona/estrella sobresaliendo arriba al centro
    if ic != "none":
        crest_r = bh * 0.26
        bd.ellipse((cx - crest_r * 1.15, by0, cx + crest_r * 1.15, by0 + crest_r * 1.75), fill=255)

    # Palitos puntiagudos integrados abajo (1 al centro para cupcake, 2 firmes para pastel)
    stake_y0 = by0 + bh - 4.0 * ppm
    stake_y1 = by0 + bh + stake_len * ppm
    sw_top = (2.4 if is_cupcake else 3.2) * ppm
    sw_tip = 0.8 * ppm
    stake_xs = [cx] if is_cupcake else [bx0 + bw * 0.27, bx0 + bw * 0.73]
    for sx in stake_xs:
        bd.polygon(
            [
                (sx - sw_top, stake_y0),
                (sx + sw_top, stake_y0),
                (sx + sw_tip, stake_y1 - 5.0 * ppm),
                (sx, stake_y1),
                (sx - sw_tip, stake_y1 - 5.0 * ppm),
            ],
            fill=255,
        )

    base_mask = _pad_clear_border(np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_inner = _erode_square(base_mask, 2)

    # Borde festivo solo en la placa superior
    head_only_img = Image.new("L", (w_hi, h_hi), 0)
    ImageDraw.Draw(head_only_img).rounded_rectangle((bx0, by0 + bh * 0.14, bx0 + bw, by0 + bh), radius=int(bh * 0.34), fill=255)
    head_lo = np.array(head_only_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128
    rim_lo = _erode_disk(head_lo, max(2, int(round(1.2 / px_mm)))) & (~_erode_disk(head_lo, max(4, int(round(2.8 / px_mm)))))
    rim_lo = _fix_saddles(rim_lo & safe_inner) & safe_inner

    ic_img = Image.new("L", (w_hi, h_hi), 0)
    if ic != "none":
        _draw_icon_on(ImageDraw.Draw(ic_img), ic, cx, by0 + bh * 0.20, bh * 0.34, fill=255)
    ic_lo = _fix_saddles((np.array(ic_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    td = ImageDraw.Draw(txt_img)
    top_pad = bh * (0.34 if ic != "none" else 0.20)
    if l2:
        _draw_fitted_text(td, l1, (bx0 + bw * 0.08, by0 + top_pad, bx0 + bw * 0.92, by0 + top_pad + (bh - top_pad) * 0.48), ppm, fill=255, stroke_mm=0.35)
        _draw_fitted_text(td, l2, (bx0 + bw * 0.08, by0 + top_pad + (bh - top_pad) * 0.46, bx0 + bw * 0.92, by0 + bh * 0.94), ppm, fill=255, stroke_mm=0.38)
    else:
        _draw_fitted_text(td, l1, (bx0 + bw * 0.08, by0 + top_pad, bx0 + bw * 0.92, by0 + bh * 0.92), ppm, fill=255, stroke_mm=0.38)
    txt_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner

    detail_mask = _fix_saddles((rim_lo | ic_lo | txt_lo) & safe_inner) & safe_inner
    detail_cols = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    detail_cols[ic_lo] = s_ic
    detail_cols[txt_lo] = s_txt

    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, 2.8, s_base),
            (detail_mask, 2.8, 4.4, detail_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, detail_mask],
        smooth_passes=2,
    )

    preview_c = np.where(detail_mask, detail_cols, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=detail_mask)
    tag = ("Cupcake" if is_cupcake else "Pastel") if lang == "es" else ("Cupcake Topper" if is_cupcake else "Cake Topper")
    return _finalize_creation(
        filename_stem=f"CakeTopper_{l2 or l1}_{mode}",
        display_name=f"{l2 or l1} {tag}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="caketopper",
    )


# ==============================================================================
# 16. PORTABLE TIC-TAC-TOE GAME (Tablero 3x3 + 5 fichas J1 + 5 fichas J2)
# ==============================================================================


def create_tictactoe_game(
    *,
    p1_symbol: str = "heart",   # heart | star | cat | paw | crown | flower | X | O | custom letter
    p2_symbol: str = "star",
    board_hex: str = "#FFFFFF",
    grid_hex: str = "#845EF7",
    p1_hex: str = "#FF5D8F",
    p2_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    palette, [s_board, s_grid, s_p1, s_p2] = _build_palette([board_hex, grid_hex, p1_hex, p2_hex])
    px_mm = 0.30
    ss = 2
    ppm = (1.0 / px_mm) * ss

    # 1) Tablero 3x3 compacto (78 x 78 mm, 3 casillas de 22x22 mm)
    board_mm = 78.0
    pad_mm = 3.0
    w_hi = int(math.ceil((board_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    w_lo = w_hi // ss
    b0 = pad_mm * ppm
    bw = board_mm * ppm

    b_img = Image.new("L", (w_hi, w_hi), 0)
    ImageDraw.Draw(b_img).rounded_rectangle((b0, b0, b0 + bw, b0 + bw), radius=int(6.0 * ppm), fill=255)
    board_base = _pad_clear_border(np.array(b_img.resize((w_lo, w_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    b_safe = _erode_square(board_base, 2)

    g_img = Image.new("L", (w_hi, w_hi), 0)
    gd = ImageDraw.Draw(g_img)
    # Marco exterior + líneas 3x3 en relieve (ancho 3.2 mm)
    gd.rounded_rectangle((b0, b0, b0 + bw, b0 + bw), radius=int(6.0 * ppm), outline=255, width=int(3.6 * ppm))
    inner = board_mm - 7.2
    for frac in (1.0 / 3.0, 2.0 / 3.0):
        pos = b0 + (3.6 + inner * frac) * ppm
        hw = 1.6 * ppm
        gd.rectangle((pos - hw, b0 + 2 * ppm, pos + hw, b0 + bw - 2 * ppm), fill=255)
        gd.rectangle((b0 + 2 * ppm, pos - hw, b0 + bw - 2 * ppm, pos + hw), fill=255)

    grid_lo = _fix_saddles((np.array(g_img.resize((w_lo, w_lo), Image.Resampling.BILINEAR)) >= 115) & b_safe) & b_safe
    board_t, board_c = extrude_layer_stack(
        [
            (board_base, 0.0, 2.2, s_board),
            (grid_lo, 2.2, 4.6, s_grid),
        ],
        px_mm=px_mm,
        smooth_masks=[board_base],
        smooth_passes=2,
    )

    # 2) Fichas (5 de Jugador 1 + 5 de Jugador 2, 18 x 18 mm cada una -> caben holgadas en cada casilla de 22 mm!)
    def _make_token(sym: str, slot: int) -> tuple[np.ndarray, np.ndarray]:
        tok_mm = 18.0
        tp = 2.0
        tw_hi = int(math.ceil((tok_mm + 2 * tp) * ppm))
        tw_hi += tw_hi % ss
        tw_lo = tw_hi // ss
        t_img = Image.new("L", (tw_hi, tw_hi), 0)
        td = ImageDraw.Draw(t_img)
        clean_s = (sym or "X").strip()
        if clean_s.lower() in ("heart", "star", "cat", "paw", "crown", "flower", "butterfly", "bolt"):
            _draw_shape_on(td, clean_s.lower(), tp * ppm, tp * ppm, tok_mm * ppm, tok_mm * ppm, fill=255)
        else:
            letter = sanitize_text(clean_s.upper(), max_len=1, default="X")
            _draw_fitted_text(td, letter, (tp * ppm, tp * ppm, (tp + tok_mm) * ppm, (tp + tok_mm) * ppm), ppm, fill=255, stroke_mm=0.65)
        tm = _pad_clear_border(np.array(t_img.resize((tw_lo, tw_lo), Image.Resampling.BILINEAR)) >= 115, 2)
        return extrude_layer_stack([(tm, 0.0, 3.8, slot)], px_mm=px_mm, smooth_masks=[tm], smooth_passes=2)

    tok1_t, tok1_c = _make_token(p1_symbol, s_p1)
    tok2_t, tok2_c = _make_token(p2_symbol, s_p2)

    # Acomodar las 10 fichas en 2 filas compactas de 5 y colocarlas debajo del tablero
    row1_t, row1_c = _place_side_by_side([(tok1_t, tok1_c)] * 5, gap_mm=3.0, max_cols=5)
    row2_t, row2_c = _place_side_by_side([(tok2_t, tok2_c)] * 5, gap_mm=3.0, max_cols=5)
    tokens_t, tokens_c = _place_side_by_side([(row1_t, row1_c), (row2_t, row2_c)], gap_mm=3.5, max_cols=1)

    # En Polaroid (106 mm) acomodamos tablero arriba y fichas al lado si hiciera falta, o compacto vertical (78 + 4 + 39 = 121 -> autoescala 87%!)
    # Mejor aún: 2 columnas -> tablero (78) + fichas en 2 cols x 5 filas (39) -> 121x78 o compacto vertical 78x120; ambos quedan perfectos!
    final_t, final_c = _place_side_by_side([(board_t, board_c), (tokens_t, tokens_c)], gap_mm=5.0, max_cols=1)

    preview_c = np.where(grid_lo, s_grid, s_board).astype(np.uint8)
    thumb = _render_color_map_thumb(board_base, preview_c, palette, highlight_mask=grid_lo)
    title = "Juego de Gato" if lang == "es" else "Tic-Tac-Toe"
    return _finalize_creation(
        filename_stem=f"TicTacToe_{p1_symbol}_vs_{p2_symbol}",
        display_name=title,
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="tictactoe",
    )


# ==============================================================================
# 17. MAGIC PHOTO LITHOPHANE (Foto real -> Relieve de 10 niveles de luz)
# ==============================================================================


def create_lithophane(
    image_b64: str,
    *,
    title: str = "Magic Photo",
    style: str = "desk",   # keychain | suncatcher | desk
    frame_hex: str = "#FFFFFF",
    border_hex: str = "#FFFFFF",
    lang: str = "en",
) -> LoadedModel:
    if not image_b64:
        raise ValueError("¡Sube una foto primero!" if lang == "es" else "Upload a photo first!")

    raw_b64 = image_b64.split(",", 1)[1] if "," in image_b64 else image_b64
    src_img = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGB")
    palette, [s_photo, s_border] = _build_palette([frame_hex, border_hex])

    # Tamaño según formato (llavero 46 mm, colgante ventana 80 mm, portarretrato 86 mm)
    max_photo_mm = 42.0 if style == "keychain" else (74.0 if style == "suncatcher" else 80.0)
    px_mm = 0.42 if style != "keychain" else 0.34
    border_mm = 3.2

    sw, sh = src_img.size
    ratio = sw / max(1, sh)
    if ratio >= 1.0:
        pw_mm = max_photo_mm
        ph_mm = max(28.0, max_photo_mm / ratio)
    else:
        ph_mm = max_photo_mm
        pw_mm = max(28.0, max_photo_mm * ratio)

    pw_px = max(40, int(round(pw_mm / px_mm)))
    ph_px = max(40, int(round(ph_mm / px_mm)))
    b_px = max(5, int(round(border_mm / px_mm)))
    top_extra_px = int(round(10.0 / px_mm)) if style in ("keychain", "suncatcher") else 0
    pad_px = 4

    gray_img = src_img.resize((pw_px, ph_px), Image.Resampling.LANCZOS).convert("L")
    gray = np.array(gray_img, dtype=np.float32)
    # Estirar contraste suavemente (percentiles 2..98) para máxima nitidez a contraluz
    lo_p, hi_p = float(np.percentile(gray, 2)), float(np.percentile(gray, 98))
    if hi_p > lo_p + 5.0:
        gray = np.clip((gray - lo_p) / (hi_p - lo_p) * 255.0, 0.0, 255.0)

    # Más oscuro = más grueso (2.8 mm bloquea luz), más blanco = más delgado (0.7 mm deja pasar luz!)
    n_levels = 10
    darkness = 1.0 - (gray / 255.0)
    level_idx = np.clip(np.round(darkness * (n_levels - 1)).astype(np.int32), 0, n_levels - 1)

    total_h = ph_px + 2 * b_px + top_extra_px + 2 * pad_px
    total_w = pw_px + 2 * b_px + 2 * pad_px

    full_frame = np.zeros((total_h, total_w), dtype=bool)
    y0 = pad_px + top_extra_px
    x0 = pad_px
    full_frame[y0 : y0 + ph_px + 2 * b_px, x0 : x0 + pw_px + 2 * b_px] = True

    photo_area = np.zeros((total_h, total_w), dtype=bool)
    photo_area[y0 + b_px : y0 + b_px + ph_px, x0 + b_px : x0 + b_px + pw_px] = True
    border_only = full_frame & (~photo_area)

    if style in ("keychain", "suncatcher"):
        cx_lo = total_w * 0.5
        full_frame, _ = _add_keyring_ear(
            full_frame, cx_lo, float(y0 - 2.0 / px_mm), cx_lo, float(y0 + ph_px * 0.5), px_mm,
            outer_r_mm=5.8, hole_r_mm=2.2,
        )
        border_only = full_frame & (~photo_area)

    full_frame = _pad_clear_border(full_frame, 2)
    border_only = full_frame & (~photo_area)

    level_grid = np.zeros((total_h, total_w), dtype=np.int32)
    level_grid[y0 + b_px : y0 + b_px + ph_px, x0 + b_px : x0 + b_px + pw_px] = level_idx

    # Construir pila de capas exactas: base 0..0.72 mm + 9 escalones de luz hasta 2.8 mm + marco 3.2 mm
    z_min, z_max = 0.72, 2.80
    dz = (z_max - z_min) / (n_levels - 1)
    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []

    base_col_grid = np.where(border_only, s_border, s_photo).astype(np.uint8)
    layers.append((full_frame, 0.0, z_min, base_col_grid))
    z_prev = z_min
    for lv in range(1, n_levels):
        z_next = z_min + lv * dz
        m = _fix_saddles(border_only | (photo_area & (level_grid >= lv)))
        c = np.where(border_only, s_border, s_photo).astype(np.uint8)
        layers.append((m, z_prev, z_next, c))
        z_prev = z_next
    # Marco perimetral ligeramente elevado a 3.2 mm para rigidez y look de cuadro
    layers.append((_fix_saddles(border_only), z_prev, 3.20, s_border))

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=None, smooth_passes=0)

    if style == "desk":
        foot_t, foot_c = _build_stand_foot_mesh(pw_mm + 2 * border_mm, 3.3, px_mm=0.35, color_slot=s_border)
        tris, cols = _place_side_by_side([(tris, cols), (foot_t, foot_c)], gap_mm=6.0, max_cols=1)

    # Miniatura usando la propia foto en escala de grises cálida
    thumb_canvas = Image.new("RGBA", (300, 300), (255, 248, 241, 255))
    prev = src_img.convert("L").convert("RGBA")
    prev.thumbnail((248, 248), Image.Resampling.LANCZOS)
    thumb_canvas.paste(prev, ((300 - prev.width) // 2, (300 - prev.height) // 2))
    tbuf = io.BytesIO()
    thumb_canvas.save(tbuf, format="PNG")

    clean_t = sanitize_text(title, max_len=16, default="Foto Mágica" if lang == "es" else "Magic Photo")
    return _finalize_creation(
        filename_stem=f"Lithophane_{clean_t}_{style}",
        display_name=f"{clean_t} Litho",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=tbuf.getvalue(),
        creator_kind="lithophane",
    )


# ==============================================================================
# 18. MINI TREASURE / TRINKET BOX + CUSTOM MULTICOLOR LID
# ==============================================================================


def create_trinket_box(
    text: str = "MIA",
    *,
    shape: str = "heart",   # heart | circle | rect | star | flower
    icon: str = "crown",
    size_mm: float = 64.0,
    box_hex: str = "#9B72F2",
    lid_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    accent_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=10, default="MIA")
    clean_shape = shape if shape in ("heart", "circle", "rect", "star", "flower") else "heart"
    clean_icon = icon if icon in ("none", "heart", "star", "crown", "paw", "flower", "butterfly") else "crown"
    sz_mm = max(52.0, min(78.0, float(size_mm or 64.0)))

    palette, [s_box, s_lid, s_txt, s_acc] = _build_palette([box_hex, lid_hex, text_hex, accent_hex])
    px_mm = 0.32
    ss = 2
    ppm = (1.0 / px_mm) * ss
    pad_mm = 3.5

    w_hi = int(math.ceil((sz_mm + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    w_lo = w_hi // ss

    img = Image.new("L", (w_hi, w_hi), 0)
    tbox = _draw_extra_shape(ImageDraw.Draw(img), clean_shape, pad_mm * ppm, pad_mm * ppm, sz_mm * ppm, sz_mm * ppm, fill=255)
    outer_m = _pad_clear_border(np.array(img.resize((w_lo, w_lo), Image.Resampling.BILINEAR)) >= 128, 2)

    # 1) CAJITA con rebaje superior interno (cero soportes):
    #    - Piso sólido Z=0..2.4 mm
    #    - Paredes gruesas (3.8 mm) Z=2.4..20.5 mm -> forman un escalón/repisa interior!
    #    - Borde exterior delgado (1.8 mm) Z=20.5..23.5 mm -> abraza la tapa para que no se mueva!
    cavity_inner = _erode_disk(outer_m, max(4, int(round(3.8 / px_mm))))
    rabbet_inner = _erode_disk(outer_m, max(2, int(round(1.8 / px_mm))))

    wall_lower = _pad_clear_border(outer_m & (~cavity_inner), 2)
    wall_rim = _pad_clear_border(outer_m & (~rabbet_inner), 2)

    box_t, box_c = extrude_layer_stack(
        [
            (outer_m, 0.0, 2.4, s_box),
            (wall_lower, 2.4, 20.5, s_box),
            (wall_rim, 20.5, 23.5, s_box),
        ],
        px_mm=px_mm,
        smooth_masks=[outer_m],
        smooth_passes=2,
    )

    # 2) TAPA MULTICOLOR encajable (imprime boca arriba con texto + ícono nítido!):
    #    - Encaja dentro de rabbet_inner con 0.45 mm de holgura
    lid_mask = _pad_clear_border(_erode_disk(rabbet_inner, max(1, int(round(0.45 / px_mm)))), 2)
    lid_safe = _erode_square(lid_mask, 2)

    lid_rim = _erode_disk(lid_mask, max(2, int(round(1.0 / px_mm)))) & (~_erode_disk(lid_mask, max(4, int(round(2.4 / px_mm)))))
    lid_rim = _fix_saddles(lid_rim & lid_safe) & lid_safe

    txt_img = Image.new("L", (w_hi, w_hi), 0)
    ic_img = Image.new("L", (w_hi, w_hi), 0)
    if clean_icon != "none":
        ic_sz = (tbox[3] - tbox[1]) * 0.40
        _draw_icon_on(ImageDraw.Draw(ic_img), clean_icon, 0.5 * (tbox[0] + tbox[2]), tbox[1] + ic_sz * 0.55, ic_sz, fill=255)
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, (tbox[0], tbox[1] + ic_sz * 0.95, tbox[2], tbox[3]), ppm, fill=255, stroke_mm=0.32)
    else:
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, tbox, ppm, fill=255, stroke_mm=0.35)

    txt_lo = _fix_saddles((np.array(txt_img.resize((w_lo, w_lo), Image.Resampling.BILINEAR)) >= 115) & lid_safe) & lid_safe
    ic_lo = _fix_saddles((np.array(ic_img.resize((w_lo, w_lo), Image.Resampling.BILINEAR)) >= 115) & lid_safe) & lid_safe

    det_lid = _fix_saddles((lid_rim | ic_lo | txt_lo) & lid_safe) & lid_safe
    det_cols = np.full((w_lo, w_lo), s_acc, dtype=np.uint8)
    det_cols[txt_lo] = s_txt

    lid_t, lid_c = extrude_layer_stack(
        [
            (lid_mask, 0.0, 2.8, s_lid),
            (det_lid, 2.8, 4.4, det_cols),
        ],
        px_mm=px_mm,
        smooth_masks=[lid_mask, det_lid],
        smooth_passes=2,
    )

    final_t, final_c = _place_side_by_side([(box_t, box_c), (lid_t, lid_c)], gap_mm=6.0, max_cols=2)
    preview_c = np.where(det_lid, det_cols, s_lid).astype(np.uint8)
    thumb = _render_color_map_thumb(lid_mask, preview_c, palette, highlight_mask=det_lid)
    prefix = "Cajita" if lang == "es" else "Treasure Box"
    return _finalize_creation(
        filename_stem=f"TrinketBox_{clean_text}_{clean_shape}",
        display_name=f"{clean_text} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="trinketbox",
    )


# ==============================================================================
# 19. INSTAX / MINI PHOTO FRAME (Marco con ranura trasera + base o imán)
# ==============================================================================


def create_photo_frame(
    text: str = "MIA",
    *,
    photo_format: str = "instax",  # instax (54x86 mm) | square (62x62 mm)
    mount: str = "desk",           # desk | magnet
    corner_icon: str = "heart",    # heart | star | flower | butterfly | paw | crown | none
    base_hex: str = "#FF5D8F",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    icon_hex: str = "#2EC4B6",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=14, default="MIA")
    ic = corner_icon if corner_icon in ("none", "heart", "star", "flower", "butterfly", "paw", "crown") else "heart"
    palette, [s_base, s_txt, s_rim, s_ic] = _build_palette([base_hex, text_hex, rim_hex, icon_hex])

    # Medidas reales: Instax Mini (54x86 mm) / Cuadrada (62x62 mm)
    if photo_format == "square":
        win_w, win_h = 56.0, 56.0
        border_side, border_top, border_bot = 11.0, 11.0, 19.0
    else:
        win_w, win_h = 48.0, 74.0
        border_side, border_top, border_bot = 10.0, 10.0, 18.0

    frame_w = win_w + 2 * border_side
    frame_h = win_h + border_top + border_bot
    px_mm = 0.34
    ss = 2
    ppm = (1.0 / px_mm) * ss
    pad_mm = 3.5

    w_hi = int(math.ceil((frame_w + 2 * pad_mm) * ppm))
    h_hi = int(math.ceil((frame_h + 2 * pad_mm) * ppm))
    w_hi += w_hi % ss
    h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, pad_mm * ppm
    bw, bh = frame_w * ppm, frame_h * ppm

    # Cara frontal con ventana de foto
    front_img = Image.new("L", (w_hi, h_hi), 0)
    fd = ImageDraw.Draw(front_img)
    fd.rounded_rectangle((bx0, by0, bx0 + bw, by0 + bh), radius=int(6.5 * ppm), fill=255)
    wx0 = bx0 + border_side * ppm
    wy0 = by0 + border_top * ppm
    fd.rounded_rectangle((wx0, wy0, wx0 + win_w * ppm, wy0 + win_h * ppm), radius=int(2.2 * ppm), fill=0)

    # Cara trasera con ranura deslizable abierta por arriba (para meter la foto!)
    back_img = Image.new("L", (w_hi, h_hi), 0)
    bkd = ImageDraw.Draw(back_img)
    bkd.rounded_rectangle((bx0, by0, bx0 + bw, by0 + bh), radius=int(6.5 * ppm), fill=255)
    slot_x0 = wx0 - 3.6 * ppm
    slot_x1 = wx0 + (win_w + 3.6) * ppm
    slot_y1 = wy0 + (win_h + 3.6) * ppm
    bkd.rectangle((slot_x0, by0 - 2 * ppm, slot_x1, slot_y1), fill=0)

    # Si es imán, abrir 2 huequitos traseros abajo en las esquinas para imanes 6x2 mm
    front_m = _pad_clear_border(np.array(front_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    back_m = _pad_clear_border(np.array(back_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_front = _erode_square(front_m, 2)

    # Decoración frontal: borde + nombre en la franja inferior + íconos en esquinas superiores
    rim_lo = _erode_disk(front_m, max(2, int(round(1.1 / px_mm)))) & (~_erode_disk(front_m, max(4, int(round(2.4 / px_mm)))))
    rim_lo = _fix_saddles(rim_lo & safe_front) & safe_front

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = (bx0 + 10 * ppm, wy0 + win_h * ppm + 2.5 * ppm, bx0 + bw - 10 * ppm, by0 + bh - 2.5 * ppm)
    _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, tbox, ppm, fill=255, stroke_mm=0.32)
    txt_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_front) & safe_front

    ic_img = Image.new("L", (w_hi, h_hi), 0)
    if ic != "none":
        idrw = ImageDraw.Draw(ic_img)
        ic_sz = 8.6 * ppm
        _draw_icon_on(idrw, ic, bx0 + 6.0 * ppm, by0 + 6.0 * ppm, ic_sz, fill=255)
        _draw_icon_on(idrw, ic, bx0 + bw - 6.0 * ppm, by0 + 6.0 * ppm, ic_sz, fill=255)
        _draw_icon_on(idrw, ic, bx0 + 6.0 * ppm, by0 + bh - 6.5 * ppm, ic_sz * 0.85, fill=255)
        _draw_icon_on(idrw, ic, bx0 + bw - 6.0 * ppm, by0 + bh - 6.5 * ppm, ic_sz * 0.85, fill=255)
    ic_lo = _fix_saddles((np.array(ic_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_front) & safe_front

    det_m = _fix_saddles((rim_lo | ic_lo | txt_lo) & safe_front) & safe_front
    det_c = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    det_c[ic_lo] = s_ic
    det_c[txt_lo] = s_txt

    # Pila sin soportes (imprime boca arriba!):
    # Z=0..1.6: respaldo con ranura trasera (back_m)
    # Z=1.6..3.6: cara frontal completa (front_m)
    # Z=3.6..4.8: nombre, borde e íconos multicolor (det_m)
    # Nota: para evitar voladizo en la parte superior del marco, back_m cubre los costados y base,
    # y front_m une por encima (puente de 3.6 mm en los bordes, 100% limpio sin soportes!)
    layers: list[tuple[np.ndarray, float, float, np.ndarray | int]] = []
    if mount == "magnet":
        yy, xx = np.ogrid[:h_lo, :w_lo]
        mr = 3.3 / px_mm
        my = (by0 + bh - 9.0 * ppm) / ss
        m1 = ((xx - (bx0 + 13 * ppm) / ss) ** 2 + (yy - my) ** 2) <= mr * mr
        m2 = ((xx - (bx0 + bw - 13 * ppm) / ss) ** 2 + (yy - my) ** 2) <= mr * mr
        mag_cut = (m1 | m2) & _erode_square(back_m, 2)
        layers.append((_pad_clear_border(back_m & (~mag_cut), 2), 0.0, 2.0, s_base))
        layers.append((front_m, 2.0, 3.8, s_base))
        layers.append((det_m, 3.8, 5.0, det_c))
    else:
        layers.append((back_m, 0.0, 1.4, s_base))
        layers.append((front_m, 1.4, 3.4, s_base))
        layers.append((det_m, 3.4, 4.6, det_c))

    tris, cols = extrude_layer_stack(layers, px_mm=px_mm, smooth_masks=[front_m], smooth_passes=2)
    if mount == "desk":
        foot_t, foot_c = _build_stand_foot_mesh(frame_w, 3.5, px_mm=0.35, color_slot=s_base)
        tris, cols = _place_side_by_side([(tris, cols), (foot_t, foot_c)], gap_mm=6.0, max_cols=1)

    preview_c = np.where(det_m, det_c, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(front_m, preview_c, palette, highlight_mask=det_m)
    prefix = "Marco" if lang == "es" else "Photo Frame"
    return _finalize_creation(
        filename_stem=f"PhotoFrame_{clean_text}_{photo_format}",
        display_name=f"{clean_text} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="photoframe",
    )


# ==============================================================================
# 20. 2-PIECE SNAP-FIT PHONE / TABLET STAND (Encajable en X, plano sin soportes)
# ==============================================================================


def create_phone_stand(
    text: str = "MIA",
    *,
    top_style: str = "cat",   # cat | heart | crown | cloud | round
    icon: str = "heart",
    base_hex: str = "#845EF7",
    text_hex: str = "#FFFFFF",
    accent_hex: str = "#FF5D8F",
    lang: str = "en",
) -> LoadedModel:
    clean_text = sanitize_text(text, max_len=12, default="MIA")
    clean_top = top_style if top_style in ("cat", "heart", "crown", "cloud", "round") else "cat"
    clean_ic = icon if icon in ("none", "heart", "star", "crown", "paw", "flower", "butterfly") else "heart"
    palette, [s_base, s_txt, s_acc] = _build_palette([base_hex, text_hex, accent_hex])

    px_mm = 0.34
    ss = 2
    ppm = (1.0 / px_mm) * ss
    thick_mm = 4.0

    # PIEZA A: Respaldo frontal (74 x 114 mm) con arco para cable cargador + ranura central de ensamble
    aw, ah = 74.0, 114.0
    pad = 3.5
    wa_hi = int(math.ceil((aw + 2 * pad) * ppm)); wa_hi += wa_hi % ss
    ha_hi = int(math.ceil((ah + 2 * pad) * ppm)); ha_hi += ha_hi % ss
    wa_lo, ha_lo = wa_hi // ss, ha_hi // ss
    ax0, ay0 = pad * ppm, pad * ppm

    a_img = Image.new("L", (wa_hi, ha_hi), 0)
    ad = ImageDraw.Draw(a_img)
    # Cuerpo principal
    ad.rounded_rectangle((ax0, ay0 + 14 * ppm, ax0 + aw * ppm, ay0 + ah * ppm), radius=int(8 * ppm), fill=255)
    # Remate decorativo superior
    if clean_top == "cat":
        ad.polygon([(ax0 + 6 * ppm, ay0 + 24 * ppm), (ax0 + 16 * ppm, ay0), (ax0 + 30 * ppm, ay0 + 20 * ppm)], fill=255)
        ad.polygon([(ax0 + (aw - 6) * ppm, ay0 + 24 * ppm), (ax0 + (aw - 16) * ppm, ay0), (ax0 + (aw - 30) * ppm, ay0 + 20 * ppm)], fill=255)
    elif clean_top == "crown":
        _draw_shape_on(ad, "crown", ax0 + 12 * ppm, ay0, (aw - 24) * ppm, 26 * ppm, fill=255)
    elif clean_top == "cloud":
        for fx, fr in [(0.26, 13), (0.50, 16), (0.74, 13)]:
            ad.ellipse((ax0 + aw * fx * ppm - fr * ppm, ay0 + 2 * ppm, ax0 + aw * fx * ppm + fr * ppm, ay0 + (2 + 2 * fr) * ppm), fill=255)
    elif clean_top == "heart":
        _draw_shape_on(ad, "heart", ax0 + 22 * ppm, ay0, 30 * ppm, 26 * ppm, fill=255)
    else:
        ad.rounded_rectangle((ax0, ay0 + 6 * ppm, ax0 + aw * ppm, ay0 + ah * ppm), radius=int(16 * ppm), fill=255)

    # Arco inferior para cable cargador (18 x 16 mm)
    cx_a = ax0 + aw * 0.5 * ppm
    ad.rounded_rectangle((cx_a - 9 * ppm, ay0 + (ah - 14) * ppm, cx_a + 9 * ppm, ay0 + (ah + 4) * ppm), radius=int(7 * ppm), fill=0)

    # Ranura horizontal donde cruza la Pieza B (ancho 42 mm, alto 4.45 mm -> holgura exacta para 4.0 mm!)
    slot_y = ay0 + (ah - 34) * ppm
    ad.rectangle((cx_a - 21 * ppm, slot_y - 2.25 * ppm, cx_a + 21 * ppm, slot_y + 2.25 * ppm), fill=0)

    a_base = _pad_clear_border(np.array(a_img.resize((wa_lo, ha_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    a_safe = _erode_square(a_base, 2)

    # Nombre + ícono en la mitad superior del respaldo
    txt_img = Image.new("L", (wa_hi, ha_hi), 0)
    ic_img = Image.new("L", (wa_hi, ha_hi), 0)
    if clean_ic != "none":
        _draw_icon_on(ImageDraw.Draw(ic_img), clean_ic, cx_a, ay0 + 36 * ppm, 22 * ppm, fill=255)
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, (ax0 + 7 * ppm, ay0 + 50 * ppm, ax0 + (aw - 7) * ppm, ay0 + 72 * ppm), ppm, fill=255, stroke_mm=0.35)
    else:
        _draw_fitted_text(ImageDraw.Draw(txt_img), clean_text, (ax0 + 7 * ppm, ay0 + 30 * ppm, ax0 + (aw - 7) * ppm, ay0 + 70 * ppm), ppm, fill=255, stroke_mm=0.38)

    t_lo = _fix_saddles((np.array(txt_img.resize((wa_lo, ha_lo), Image.Resampling.BILINEAR)) >= 115) & a_safe) & a_safe
    i_lo = _fix_saddles((np.array(ic_img.resize((wa_lo, ha_lo), Image.Resampling.BILINEAR)) >= 115) & a_safe) & a_safe
    det_a = _fix_saddles((t_lo | i_lo) & a_safe) & a_safe
    det_c = np.full((ha_lo, wa_lo), s_acc, dtype=np.uint8)
    det_c[t_lo] = s_txt

    part_a_t, part_a_c = extrude_layer_stack(
        [
            (a_base, 0.0, thick_mm, s_base),
            (det_a, thick_mm, thick_mm + 1.2, det_c),
        ],
        px_mm=px_mm,
        smooth_masks=[a_base, det_a],
        smooth_passes=2,
    )

    # PIEZA B: Pata trasera + labio delantero que sostiene el teléfono (encaja por la ranura de 42 mm!)
    bw_mm, bh_mm = 68.0, 92.0
    wb_hi = int(math.ceil((bw_mm + 2 * pad) * ppm)); wb_hi += wb_hi % ss
    hb_hi = int(math.ceil((bh_mm + 2 * pad) * ppm)); hb_hi += hb_hi % ss
    wb_lo, hb_lo = wb_hi // ss, hb_hi // ss
    bx0, by0 = pad * ppm, pad * ppm
    cx_b = bx0 + bw_mm * 0.5 * ppm

    b_img = Image.new("L", (wb_hi, hb_hi), 0)
    bd = ImageDraw.Draw(b_img)
    # Parte trasera ancha que apoya en la mesa
    bd.rounded_rectangle((bx0, by0, bx0 + bw_mm * ppm, by0 + 52 * ppm), radius=int(8 * ppm), fill=255)
    # Lengüeta central (41.2 mm de ancho) que pasa por la ranura de 42 mm y sostiene el teléfono adelante!
    bd.rounded_rectangle((cx_b - 20.6 * ppm, by0 + 46 * ppm, cx_b + 20.6 * ppm, by0 + bh_mm * ppm), radius=int(6 * ppm), fill=255)
    # Rebaje superior de agarre para que el teléfono no resbale hacia adelante
    bd.rounded_rectangle((cx_b - 13 * ppm, by0 + (bh_mm - 10) * ppm, cx_b + 13 * ppm, by0 + (bh_mm + 4) * ppm), radius=int(4 * ppm), fill=0)

    b_base = _pad_clear_border(np.array(b_img.resize((wb_lo, hb_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    part_b_t, part_b_c = extrude_layer_stack([(b_base, 0.0, thick_mm, s_base)], px_mm=px_mm, smooth_masks=[b_base], smooth_passes=2)

    final_t, final_c = _place_side_by_side([(part_a_t, part_a_c), (part_b_t, part_b_c)], gap_mm=6.0, max_cols=2)
    preview_c = np.where(det_a, det_c, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(a_base, preview_c, palette, highlight_mask=det_a)
    prefix = "Soporte Celular" if lang == "es" else "Phone Stand"
    return _finalize_creation(
        filename_stem=f"PhoneStand_{clean_text}_{clean_top}",
        display_name=f"{clean_text} {prefix}",
        triangles=final_t,
        tri_color_ids=final_c,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="phonestand",
    )


# ==============================================================================
# 21. PET ID COLLAR TAG (Plaquita para mascotas: nombre + teléfono + aro fuerte)
# ==============================================================================


def create_pet_tag(
    pet_name: str = "LUNA",
    *,
    phone: str = "",
    shape: str = "bone",  # bone | paw | heart | fish | circle
    base_hex: str = "#2EC4B6",
    text_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_pet = sanitize_text(pet_name, max_len=12, default="LUNA")
    clean_phone = sanitize_text(phone, max_len=15, default="")
    clean_shape = shape if shape in ("bone", "paw", "heart", "fish", "circle") else "bone"
    palette, [s_base, s_txt, s_rim] = _build_palette([base_hex, text_hex, rim_hex])

    px_mm = 0.25
    ss = 2
    ppm = (1.0 / px_mm) * ss

    if clean_shape == "bone":
        bw_mm, bh_mm = 58.0, 32.0
    elif clean_shape == "fish":
        bw_mm, bh_mm = 56.0, 36.0
    else:
        bw_mm, bh_mm = 42.0, 42.0

    extra_top = 8.5
    pad_mm = 3.5
    w_hi = int(math.ceil((bw_mm + 2 * pad_mm) * ppm)); w_hi += w_hi % ss
    h_hi = int(math.ceil((bh_mm + extra_top + 2 * pad_mm) * ppm)); h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    bx0, by0 = pad_mm * ppm, (pad_mm + extra_top) * ppm
    body_img = Image.new("L", (w_hi, h_hi), 0)
    tbox = _draw_extra_shape(ImageDraw.Draw(body_img), clean_shape, bx0, by0, bw_mm * ppm, bh_mm * ppm, fill=255)
    body_lo = np.array(body_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128

    # Aro reforzado superior para argolla de collar (agujero Ø 5.6 mm)
    cx_lo = (bx0 + bw_mm * 0.5 * ppm) / ss
    rcy_lo = (by0 + 0.8 * ppm) / ss
    if clean_shape == "bone":
        rcy_lo = (by0 + bh_mm * 0.22 * ppm) / ss
    base_mask, hole_excl = _add_keyring_ear(
        body_lo, cx_lo, rcy_lo, cx_lo, (by0 + bh_mm * 0.5 * ppm) / ss, px_mm,
        outer_r_mm=6.6, hole_r_mm=2.8,
    )
    base_mask = _pad_clear_border(base_mask, 2)
    safe_inner = _erode_square(base_mask, 2)

    rim_lo = _erode_disk(body_lo, max(2, int(round(0.9 / px_mm)))) & (~_erode_disk(body_lo, max(4, int(round(2.1 / px_mm)))))
    rim_lo = _fix_saddles(rim_lo & (~hole_excl) & safe_inner) & safe_inner

    txt_img = Image.new("L", (w_hi, h_hi), 0)
    td = ImageDraw.Draw(txt_img)
    tx0, ty0, tx1, ty1 = tbox
    if clean_phone:
        mid_y = ty0 + (ty1 - ty0) * 0.56
        _draw_fitted_text(td, clean_pet, (tx0, ty0, tx1, mid_y), ppm, fill=255, stroke_mm=0.28)
        _draw_fitted_text(td, clean_phone, (tx0, mid_y, tx1, ty1), ppm, fill=255, stroke_mm=0.22)
    else:
        _draw_fitted_text(td, clean_pet, tbox, ppm, fill=255, stroke_mm=0.32)

    txt_lo = _fix_saddles((np.array(txt_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_inner) & safe_inner
    det_m = _fix_saddles((rim_lo | txt_lo) & safe_inner) & safe_inner
    det_c = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    det_c[txt_lo] = s_txt

    tris, cols = extrude_layer_stack(
        [
            (base_mask, 0.0, 3.2, s_base),
            (det_m, 3.2, 4.6, det_c),
        ],
        px_mm=px_mm,
        smooth_masks=[base_mask, det_m],
        smooth_passes=2,
    )

    preview_c = np.where(det_m, det_c, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(base_mask, preview_c, palette, highlight_mask=det_m)
    prefix = "Placa Mascota" if lang == "es" else "Pet Tag"
    return _finalize_creation(
        filename_stem=f"PetTag_{clean_pet}_{clean_shape}",
        display_name=f"{clean_pet} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="pettag",
    )


# ==============================================================================
# 22. HAIR CLIP ORNAMENTS & PARTY GLASSES (Broches de pelo + Lentes de fiesta)
# ==============================================================================


def create_hair_or_glasses(
    *,
    mode: str = "hairclip",  # hairclip | glasses
    text: str = "MIA",
    shape: str = "bow",      # hairclip: bow/heart/star/butterfly/crown/flower/cat | glasses: heart/star/cat
    base_hex: str = "#FF5D8F",
    accent_hex: str = "#FFFFFF",
    rim_hex: str = "#FFB703",
    lang: str = "en",
) -> LoadedModel:
    clean_txt = sanitize_text(text, max_len=8, default="")
    palette, [s_base, s_acc, s_rim] = _build_palette([base_hex, accent_hex, rim_hex])

    if mode == "glasses":
        # LENTES DIVERTIDOS DE FIESTA (tamaño infantil ~118 mm frente + 2 patitas encajables planas!)
        clean_sh = shape if shape in ("heart", "star", "cat") else "heart"
        px_mm = 0.34
        ss = 2
        ppm = (1.0 / px_mm) * ss
        fw_mm, fh_mm = 116.0, 46.0
        pad = 3.5

        w_hi = int(math.ceil((fw_mm + 2 * pad) * ppm)); w_hi += w_hi % ss
        h_hi = int(math.ceil((fh_mm + 2 * pad) * ppm)); h_hi += h_hi % ss
        w_lo, h_lo = w_hi // ss, h_hi // ss
        bx0, by0 = pad * ppm, pad * ppm
        cy = by0 + fh_mm * 0.5 * ppm

        f_img = Image.new("L", (w_hi, h_hi), 0)
        fd = ImageDraw.Draw(f_img)

        lens_w, lens_h = 46.0 * ppm, 40.0 * ppm
        lx0 = bx0 + 8.0 * ppm
        rx0 = bx0 + (fw_mm - 54.0) * ppm
        ly0 = by0 + 3.0 * ppm

        # Aros exteriores izquierdo y derecho
        _draw_extra_shape(fd, clean_sh, lx0, ly0, lens_w, lens_h, fill=255)
        _draw_extra_shape(fd, clean_sh, rx0, ly0, lens_w, lens_h, fill=255)
        # Puente nasal
        fd.rounded_rectangle((lx0 + lens_w - 6 * ppm, cy - 5.5 * ppm, rx0 + 6 * ppm, cy + 4.0 * ppm), radius=int(3 * ppm), fill=255)
        # Orejitas laterales con ranura de encaje para las patitas (ancho 3.4 mm)
        for ex0, ex1 in [(bx0, lx0 + 8 * ppm), (rx0 + lens_w - 8 * ppm, bx0 + fw_mm * ppm)]:
            fd.rounded_rectangle((ex0, cy - 6.5 * ppm, ex1, cy + 6.5 * ppm), radius=int(2.5 * ppm), fill=255)

        # Huecos oculares (recortados 6.8 mm hacia adentro de cada lente)
        inset = 7.2 * ppm
        _draw_extra_shape(fd, clean_sh, lx0 + inset, ly0 + inset, lens_w - 2 * inset, lens_h - 2 * inset, fill=0)
        _draw_extra_shape(fd, clean_sh, rx0 + inset, ly0 + inset, lens_w - 2 * inset, lens_h - 2 * inset, fill=0)

        # Agujeros rectangulares en las esquinas exteriores donde encajan las 2 patitas
        for sx in (bx0 + 3.8 * ppm, bx0 + (fw_mm - 3.8) * ppm):
            fd.rectangle((sx - 1.75 * ppm, cy - 3.6 * ppm, sx + 1.75 * ppm, cy + 3.6 * ppm), fill=0)

        frame_m = _pad_clear_border(np.array(f_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
        f_safe = _erode_square(frame_m, 2)
        f_rim = _erode_disk(frame_m, max(2, int(round(1.0 / px_mm)))) & (~_erode_disk(frame_m, max(4, int(round(2.4 / px_mm)))))
        f_rim = _fix_saddles(f_rim & f_safe) & f_safe

        front_t, front_c = extrude_layer_stack(
            [
                (frame_m, 0.0, 3.2, s_base),
                (f_rim, 3.2, 4.4, s_rim),
            ],
            px_mm=px_mm,
            smooth_masks=[frame_m],
            smooth_passes=2,
        )

        # 2 patitas encajables planas (108 mm de largo con curva trasera para la oreja + nombre en relieve!)
        arm_w, arm_h = 104.0, 22.0
        aw_hi = int(math.ceil((arm_w + 2 * pad) * ppm)); aw_hi += aw_hi % ss
        ah_hi = int(math.ceil((arm_h + 2 * pad) * ppm)); ah_hi += ah_hi % ss
        aw_lo, ah_lo = aw_hi // ss, ah_hi // ss
        ax0, ay0 = pad * ppm, pad * ppm

        a_img = Image.new("L", (aw_hi, ah_hi), 0)
        ad = ImageDraw.Draw(a_img)
        # Lengüeta frontal de encaje (6.8 mm x 4.5 mm) -> entra en ranura de 7.2 mm
        ad.rectangle((ax0, ay0 + 2.0 * ppm, ax0 + 6.0 * ppm, ay0 + 8.6 * ppm), fill=255)
        # Brazo principal recto
        ad.rounded_rectangle((ax0 + 4.5 * ppm, ay0 + 1.2 * ppm, ax0 + (arm_w - 6) * ppm, ay0 + 10.6 * ppm), radius=int(3.5 * ppm), fill=255)
        # Gancho suave detrás de la oreja
        ad.rounded_rectangle((ax0 + (arm_w - 13) * ppm, ay0 + 3.0 * ppm, ax0 + arm_w * ppm, ay0 + arm_h * ppm), radius=int(4.5 * ppm), fill=255)

        arm_m = _pad_clear_border(np.array(a_img.resize((aw_lo, ah_lo), Image.Resampling.BILINEAR)) >= 128, 2)
        arm_safe = _erode_square(arm_m, 1)
        arm_txt_lo = np.zeros_like(arm_m, dtype=bool)
        if clean_txt:
            at_img = Image.new("L", (aw_hi, ah_hi), 0)
            _draw_fitted_text(ImageDraw.Draw(at_img), clean_txt, (ax0 + 14 * ppm, ay0 + 2.2 * ppm, ax0 + 78 * ppm, ay0 + 9.6 * ppm), ppm, fill=255, stroke_mm=0.22)
            arm_txt_lo = _fix_saddles((np.array(at_img.resize((aw_lo, ah_lo), Image.Resampling.BILINEAR)) >= 115) & arm_safe) & arm_safe

        arm_t, arm_c = extrude_layer_stack(
            [
                (arm_m, 0.0, 3.0, s_base),
                (arm_txt_lo, 3.0, 4.0, s_acc),
            ],
            px_mm=px_mm,
            smooth_masks=[arm_m],
            smooth_passes=1,
        )

        final_t, final_c = _place_side_by_side([(front_t, front_c), (arm_t, arm_c), (arm_t, arm_c)], gap_mm=5.0, max_cols=1)
        preview_c = np.where(f_rim, s_rim, s_base).astype(np.uint8)
        thumb = _render_color_map_thumb(frame_m, preview_c, palette, highlight_mask=f_rim)
        title = f"Lentes {clean_txt or clean_sh.capitalize()}" if lang == "es" else f"{clean_txt or clean_sh.capitalize()} Glasses"
        return _finalize_creation(
            filename_stem=f"PartyGlasses_{clean_sh}_{clean_txt or 'fun'}",
            display_name=title,
            triangles=final_t,
            tri_color_ids=final_c,
            palette_hex=palette,
            thumb_png=thumb,
            creator_kind="hair_glasses",
        )

    # BROCHE / ADORNO PARA PASADOR DE CABELLO (túnel horizontal trasero para pasador metálico!)
    clean_sh = shape if shape in ("bow", "heart", "star", "butterfly", "crown", "flower", "cat") else "bow"
    px_mm = 0.24
    ss = 2
    ppm = (1.0 / px_mm) * ss
    cw_mm = 50.0 if clean_sh in ("bow", "butterfly", "crown") else 40.0
    ch_mm = 32.0 if clean_sh in ("bow", "crown") else 38.0
    pad = 3.0

    w_hi = int(math.ceil((cw_mm + 2 * pad) * ppm)); w_hi += w_hi % ss
    h_hi = int(math.ceil((ch_mm + 2 * pad) * ppm)); h_hi += h_hi % ss
    w_lo, h_lo = w_hi // ss, h_hi // ss

    img = Image.new("L", (w_hi, h_hi), 0)
    tbox = _draw_extra_shape(ImageDraw.Draw(img), clean_sh, pad * ppm, pad * ppm, cw_mm * ppm, ch_mm * ppm, fill=255)
    base_m = _pad_clear_border(np.array(img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 128, 2)
    safe_in = _erode_square(base_m, 2)

    # Túnel trasero horizontal en Z=1.2..3.2 mm (ancho 10.5 mm) para deslizar un pasador/pinza metálica!
    yy = np.arange(h_lo)[:, None]
    cy_lo = h_lo * 0.5
    slot_band = np.abs(yy - cy_lo) <= (5.25 / px_mm)
    mid_m = _pad_clear_border(base_m & (~np.broadcast_to(slot_band, (h_lo, w_lo))), 2)

    rim_lo = _erode_disk(base_m, max(2, int(round(0.9 / px_mm)))) & (~_erode_disk(base_m, max(4, int(round(2.1 / px_mm)))))
    rim_lo = _fix_saddles(rim_lo & safe_in) & safe_in

    txt_lo = np.zeros_like(base_m, dtype=bool)
    if clean_txt:
        t_img = Image.new("L", (w_hi, h_hi), 0)
        _draw_fitted_text(ImageDraw.Draw(t_img), clean_txt, tbox, ppm, fill=255, stroke_mm=0.28)
        txt_lo = _fix_saddles((np.array(t_img.resize((w_lo, h_lo), Image.Resampling.BILINEAR)) >= 115) & safe_in) & safe_in

    det_m = _fix_saddles((rim_lo | txt_lo) & safe_in) & safe_in
    det_c = np.full((h_lo, w_lo), s_rim, dtype=np.uint8)
    det_c[txt_lo] = s_acc

    tris, cols = extrude_layer_stack(
        [
            (base_m, 0.0, 1.2, s_base),
            (mid_m, 1.2, 3.2, s_base),
            (base_m, 3.2, 4.8, s_base),
            (det_m, 4.8, 6.0, det_c),
        ],
        px_mm=px_mm,
        smooth_masks=[base_m, det_m],
        smooth_passes=2,
    )

    preview_c = np.where(det_m, det_c, s_base).astype(np.uint8)
    thumb = _render_color_map_thumb(base_m, preview_c, palette, highlight_mask=det_m)
    prefix = "Broche" if lang == "es" else "Hair Clip"
    return _finalize_creation(
        filename_stem=f"HairClip_{clean_txt or clean_sh}_{clean_sh}",
        display_name=f"{clean_txt or clean_sh.capitalize()} {prefix}",
        triangles=tris,
        tri_color_ids=cols,
        palette_hex=palette,
        thumb_png=thumb,
        creator_kind="hair_glasses",
    )


# ==============================================================================
# Despachador de creadores v2
# ==============================================================================


def create_studio_model_v2(kind: str, payload: dict[str, Any], lang: str = "en") -> LoadedModel | None:
    if kind == "puzzle":
        return create_puzzle_3d(
            text=str(payload.get("text", "MIA")),
            pieces_count=int(payload.get("pieces_count", 4) or 4),
            shape=str(payload.get("shape", "rect")),
            icon=str(payload.get("icon", "star")),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            icon_hex=str(payload.get("icon_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "fidget":
        return create_fidget_gyro(
            shape=str(payload.get("shape", "circle")),
            rings=int(payload.get("rings", 4) or 4),
            center_text=str(payload.get("center_text", "M")),
            colors=payload.get("colors"),
            lang=lang,
        )

    if kind == "caketopper":
        return create_cake_topper(
            line1=str(payload.get("line1", "HAPPY BDAY")),
            line2=str(payload.get("line2", "MIA")),
            mode=str(payload.get("mode", "cake")),
            top_icon=str(payload.get("top_icon", "crown")),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            icon_hex=str(payload.get("icon_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "tictactoe":
        return create_tictactoe_game(
            p1_symbol=str(payload.get("p1_symbol", "heart")),
            p2_symbol=str(payload.get("p2_symbol", "star")),
            board_hex=str(payload.get("board_hex", "#FFFFFF")),
            grid_hex=str(payload.get("grid_hex", "#845EF7")),
            p1_hex=str(payload.get("p1_hex", "#FF5D8F")),
            p2_hex=str(payload.get("p2_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "lithophane":
        return create_lithophane(
            image_b64=str(payload.get("image_b64", "")),
            title=str(payload.get("title", "Magic Photo")),
            style=str(payload.get("style", "desk")),
            frame_hex=str(payload.get("frame_hex", "#FFFFFF")),
            border_hex=str(payload.get("border_hex", "#FFFFFF")),
            lang=lang,
        )

    if kind == "trinketbox":
        return create_trinket_box(
            text=str(payload.get("text", "MIA")),
            shape=str(payload.get("shape", "heart")),
            icon=str(payload.get("icon", "crown")),
            size_mm=float(payload.get("size_mm", 64.0) or 64.0),
            box_hex=str(payload.get("box_hex", "#9B72F2")),
            lid_hex=str(payload.get("lid_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            accent_hex=str(payload.get("accent_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "photoframe":
        return create_photo_frame(
            text=str(payload.get("text", "MIA")),
            photo_format=str(payload.get("photo_format", "instax")),
            mount=str(payload.get("mount", "desk")),
            corner_icon=str(payload.get("corner_icon", "heart")),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            icon_hex=str(payload.get("icon_hex", "#2EC4B6")),
            lang=lang,
        )

    if kind == "phonestand":
        return create_phone_stand(
            text=str(payload.get("text", "MIA")),
            top_style=str(payload.get("top_style", "cat")),
            icon=str(payload.get("icon", "heart")),
            base_hex=str(payload.get("base_hex", "#845EF7")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            accent_hex=str(payload.get("accent_hex", "#FF5D8F")),
            lang=lang,
        )

    if kind == "pettag":
        return create_pet_tag(
            pet_name=str(payload.get("pet_name", "LUNA")),
            phone=str(payload.get("phone", "")),
            shape=str(payload.get("shape", "bone")),
            base_hex=str(payload.get("base_hex", "#2EC4B6")),
            text_hex=str(payload.get("text_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            lang=lang,
        )

    if kind == "hair_glasses":
        return create_hair_or_glasses(
            mode=str(payload.get("mode", "hairclip")),
            text=str(payload.get("text", "MIA")),
            shape=str(payload.get("shape", "bow")),
            base_hex=str(payload.get("base_hex", "#FF5D8F")),
            accent_hex=str(payload.get("accent_hex", "#FFFFFF")),
            rim_hex=str(payload.get("rim_hex", "#FFB703")),
            lang=lang,
        )

    return None

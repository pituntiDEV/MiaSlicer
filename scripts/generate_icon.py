"""
Genera los íconos oficiales de MiaSlicer representando un Slicer de Impresión 3D:
- Boquilla / extrusor 3D en la parte superior con filamento extruyendo
- Modelo isométrico 3D dividido en 4 capas (slices) de colores vibrantes
- Cama de impresión 3D con acento turquesa sobre un squircle limpio con esquinas transparentes

Produce:
  static/icon.svg
  static/icon.png      (512x512 RGBA)
  static/icon_192.png  (192x192 RGBA)
  static/icon.ico      (multi-resolución 16..256 px para Windows 10/11)
"""

from __future__ import annotations

import pathlib
from PIL import Image, ImageDraw

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT_DIR / "static"

ICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#241954"/>
      <stop offset="55%" stop-color="#3C2387"/>
      <stop offset="100%" stop-color="#6036B8"/>
    </linearGradient>
    <linearGradient id="rimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#A88BFF" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="#2EC4B6" stop-opacity="0.75"/>
    </linearGradient>
    <linearGradient id="nozzleGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFE066"/>
      <stop offset="55%" stop-color="#FFB703"/>
      <stop offset="100%" stop-color="#D98200"/>
    </linearGradient>
    <linearGradient id="headGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#CBD5E1"/>
    </linearGradient>
  </defs>

  <!-- Rounded Studio Squircle Badge -->
  <rect x="20" y="20" width="472" height="472" rx="112" fill="url(#bgGrad)" stroke="url(#rimGrad)" stroke-width="10"/>

  <!-- Subtle Glow behind 3D Print -->
  <ellipse cx="256" cy="304" rx="154" ry="96" fill="#9D7BFF" opacity="0.22"/>

  <!-- 3D Printer Build Plate -->
  <polygon points="256,348 424,406 256,454 88,406" fill="#E2E8F0"/>
  <polygon points="88,406 256,454 256,467 88,418" fill="#94A3B8"/>
  <polygon points="424,406 256,454 256,467 424,418" fill="#64748B"/>
  <polygon points="106,405 256,447 406,405 256,362" fill="none" stroke="#2EC4B6" stroke-width="4" opacity="0.82"/>

  <!-- Layer 1 (Bottom Slice - Sky Blue) -->
  <g>
    <polygon points="256,318 376,360 256,402 136,360" fill="#70C1F8"/>
    <polygon points="136,360 256,402 256,430 136,388" fill="#4EA8DE"/>
    <polygon points="376,360 256,402 256,430 376,388" fill="#2A75B3"/>
  </g>

  <!-- Layer 2 (Mint Turquoise Slice) -->
  <g>
    <polygon points="256,278 376,320 256,362 136,320" fill="#5CE8DA"/>
    <polygon points="136,320 256,362 256,390 136,348" fill="#2EC4B6"/>
    <polygon points="376,320 256,362 256,390 376,348" fill="#1C9186"/>
  </g>

  <!-- Layer 3 (Sunny Gold Slice) -->
  <g>
    <polygon points="256,238 376,280 256,322 136,280" fill="#FFE07D"/>
    <polygon points="136,280 256,322 256,350 136,308" fill="#FFB703"/>
    <polygon points="376,280 256,322 256,350 376,308" fill="#D48800"/>
  </g>

  <!-- Layer 4 (Top Active Slice - Coral Pink) -->
  <g>
    <polygon points="256,198 376,240 256,282 136,240" fill="#FF8EB2"/>
    <polygon points="136,240 256,282 256,310 136,268" fill="#FF5D8F"/>
    <polygon points="376,240 256,282 256,310 376,268" fill="#CF3368"/>
  </g>

  <!-- Glowing Filament Extrusion Bead on Top Layer -->
  <path d="M256,184 C256,208 256,224 256,238" stroke="#FF5D8F" stroke-width="14" stroke-linecap="round"/>
  <path d="M256,188 C256,208 256,222 256,236" stroke="#FFD6E5" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="256" cy="240" rx="22" ry="9" fill="#FFF0F6" opacity="0.92"/>

  <!-- 3D Printer Extruder Carriage & Heatsink -->
  <rect x="242" y="38" width="28" height="24" rx="8" fill="#FF5D8F"/>
  <rect x="196" y="56" width="120" height="72" rx="18" fill="url(#headGrad)" stroke="#475569" stroke-width="4"/>
  <!-- Cooling Fins -->
  <rect x="210" y="71" width="92" height="9" rx="4.5" fill="#475569"/>
  <rect x="210" y="88" width="92" height="9" rx="4.5" fill="#475569"/>
  <rect x="210" y="105" width="92" height="9" rx="4.5" fill="#475569"/>
  <!-- Heater Block -->
  <rect x="216" y="128" width="80" height="22" rx="7" fill="#94A3B8" stroke="#334155" stroke-width="3"/>
  <!-- Brass Conical Nozzle Tip -->
  <polygon points="228,150 284,150 265,190 247,190" fill="url(#nozzleGrad)" stroke="#9A5B00" stroke-width="3" stroke-linejoin="round"/>
</svg>
"""


def _lerp_color(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return (
        int(round(c1[0] + (c2[0] - c1[0]) * t)),
        int(round(c1[1] + (c2[1] - c1[1]) * t)),
        int(round(c1[2] + (c2[2] - c1[2]) * t)),
    )


def _scaled_pts(pts: list[tuple[float, float]], s: float) -> list[tuple[float, float]]:
    return [(x * s, y * s) for x, y in pts]


def render_icon_rgba(size: int = 1024) -> Image.Image:
    """Renderiza el ícono 3D Slicer en RGBA con bordes suavizados y esquinas transparentes."""
    s = size / 512.0
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # Fondo degradado diagonal en squircle redondeado
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gpx = grad.load()
    c_tl = (36, 25, 84)
    c_mid = (60, 35, 135)
    c_br = (96, 54, 184)
    inv = 1.0 / max(1, 2 * (size - 1))
    for y in range(size):
        for x in range(size):
            t = (x + y) * inv
            if t < 0.55:
                r, g, b = _lerp_color(c_tl, c_mid, t / 0.55)
            else:
                r, g, b = _lerp_color(c_mid, c_br, (t - 0.55) / 0.45)
            gpx[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    pad = int(round(20 * s))
    rad = int(round(112 * s))
    mdraw.rounded_rectangle((pad, pad, size - pad, size - pad), radius=rad, fill=255)
    img.paste(grad, (0, 0), mask)

    # Resplandor sutil compuesto con alpha_composite (mantiene 100% opacidad interior)
    glow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow_layer)
    gdraw.ellipse(
        (int(102 * s), int(208 * s), int(410 * s), int(400 * s)),
        fill=(157, 123, 255, 58),
    )
    img = Image.alpha_composite(img, glow_layer)
    draw = ImageDraw.Draw(img)

    # Borde suave luminoso alrededor del squircle
    draw.rounded_rectangle(
        (pad, pad, size - pad, size - pad),
        radius=rad,
        outline=(152, 132, 245, 255),
        width=max(2, int(round(10 * s))),
    )

    # Cama de impresión 3D (Build Plate)
    draw.polygon(_scaled_pts([(256, 348), (424, 406), (256, 454), (88, 406)], s), fill=(226, 232, 240, 255))
    draw.polygon(_scaled_pts([(88, 406), (256, 454), (256, 467), (88, 418)], s), fill=(148, 163, 184, 255))
    draw.polygon(_scaled_pts([(424, 406), (256, 454), (256, 467), (424, 418)], s), fill=(100, 116, 139, 255))
    draw.line(
        _scaled_pts([(106, 405), (256, 447), (406, 405), (256, 362), (106, 405)], s),
        fill=(46, 196, 182, 255),
        width=max(2, int(round(4 * s))),
    )

    # 4 Capas isométricas apiladas (Slicer Layers)
    layers = [
        (318, (112, 193, 248, 255), (78, 168, 222, 255), (42, 117, 179, 255)),   # Azul cielo
        (278, (92, 232, 218, 255), (46, 196, 182, 255), (28, 145, 134, 255)),    # Turquesa
        (238, (255, 224, 125, 255), (255, 183, 3, 255), (212, 136, 0, 255)),     # Amarillo oro
        (198, (255, 142, 178, 255), (255, 93, 143, 255), (207, 51, 104, 255)),   # Rosa coral
    ]
    for y_top, c_top, c_left, c_right in layers:
        y_mid = y_top + 42
        y_bot = y_top + 84
        h = 28
        draw.polygon(
            _scaled_pts([(256, y_top), (376, y_mid), (256, y_bot), (136, y_mid)], s),
            fill=c_top,
        )
        draw.polygon(
            _scaled_pts([(136, y_mid), (256, y_bot), (256, y_bot + h), (136, y_mid + h)], s),
            fill=c_left,
        )
        draw.polygon(
            _scaled_pts([(376, y_mid), (256, y_bot), (256, y_bot + h), (376, y_mid + h)], s),
            fill=c_right,
        )

    # Filamento fundido saliendo de la boquilla sobre la capa superior
    draw.line(
        _scaled_pts([(256, 184), (256, 238)], s),
        fill=(255, 93, 143, 255),
        width=max(3, int(round(14 * s))),
    )
    draw.line(
        _scaled_pts([(256, 188), (256, 236)], s),
        fill=(255, 214, 229, 255),
        width=max(2, int(round(5 * s))),
    )
    draw.ellipse(
        (int(234 * s), int(231 * s), int(278 * s), int(249 * s)),
        fill=(255, 240, 246, 255),
    )

    # Cabezal extrusor + disipador + bloque calefactor + boquilla de latón
    draw.rounded_rectangle(
        (int(242 * s), int(38 * s), int(270 * s), int(62 * s)),
        radius=int(round(8 * s)),
        fill=(255, 93, 143, 255),
    )
    draw.rounded_rectangle(
        (int(196 * s), int(56 * s), int(316 * s), int(128 * s)),
        radius=int(round(18 * s)),
        fill=(241, 245, 249, 255),
        outline=(71, 85, 105, 255),
        width=max(2, int(round(4 * s))),
    )
    for fy in (71, 88, 105):
        draw.rounded_rectangle(
            (int(210 * s), int(fy * s), int(302 * s), int((fy + 9) * s)),
            radius=int(round(4.5 * s)),
            fill=(71, 85, 105, 255),
        )
    draw.rounded_rectangle(
        (int(216 * s), int(128 * s), int(296 * s), int(150 * s)),
        radius=int(round(7 * s)),
        fill=(148, 163, 184, 255),
        outline=(51, 65, 85, 255),
        width=max(2, int(round(3 * s))),
    )
    # Boquilla cónica de latón
    draw.polygon(
        _scaled_pts([(228, 150), (284, 150), (265, 190), (247, 190)], s),
        fill=(255, 183, 3, 255),
        outline=(154, 91, 0, 255),
    )
    # Brillo lateral en la boquilla
    draw.polygon(
        _scaled_pts([(236, 153), (253, 153), (252, 187), (248, 187)], s),
        fill=(255, 224, 102, 255),
    )

    return img


def generate_all() -> None:
    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    (STATIC_DIR / "icon.svg").write_text(ICON_SVG.strip() + "\n", encoding="utf-8")

    hi = render_icon_rgba(1024)
    img_512 = hi.resize((512, 512), Image.Resampling.LANCZOS)
    img_512.save(STATIC_DIR / "icon.png", format="PNG", optimize=True)

    img_192 = hi.resize((192, 192), Image.Resampling.LANCZOS)
    img_192.save(STATIC_DIR / "icon_192.png", format="PNG", optimize=True)

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img_512.save(STATIC_DIR / "icon.ico", format="ICO", sizes=ico_sizes)
    print(f"Generated icons in {STATIC_DIR}: icon.svg, icon.png, icon_192.png, icon.ico")


if __name__ == "__main__":
    generate_all()

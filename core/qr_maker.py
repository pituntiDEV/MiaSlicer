"""
Generador puro en Python de códigos QR estándar (ISO/IEC 18004, modo Byte, ECC-L,
Versiones 1..4 hasta 78 caracteres) sin dependencias externas.

Produce SVG nítido para mostrar el enlace Wi-Fi de MiaSlicer y abrirlo en iPad / tablet / celular.
"""

from __future__ import annotations

import socket

# Capacidad en bytes para modo Byte con nivel ECC-L (Versiones 1..5, 1 bloque RS, hasta 106 bytes)
# (version, size, data_codewords, ec_codewords, alignment_centers)
_QR_VERSIONS = [
    (1, 21, 19, 7, []),
    (2, 25, 34, 10, [6, 18]),
    (3, 29, 55, 15, [6, 22]),
    (4, 33, 80, 20, [6, 26]),
    (5, 37, 108, 26, [6, 30]),
]

# Tablas GF(256) con polinomio primitivo 0x11D
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator(degree: int) -> list[int]:
    poly = [1]
    for i in range(degree):
        root = _GF_EXP[i]
        nxt = [0] * (len(poly) + 1)
        for j, coef in enumerate(poly):
            nxt[j] ^= coef
            nxt[j + 1] ^= _gf_mul(coef, root)
        poly = nxt
    return poly


def _rs_remainder(data: list[int], ec_len: int) -> list[int]:
    gen = _rs_generator(ec_len)
    rem = list(data) + [0] * ec_len
    for i in range(len(data)):
        factor = rem[i]
        if factor != 0:
            for j, g in enumerate(gen):
                rem[i + j] ^= _gf_mul(g, factor)
    return rem[len(data) :]


def _format_bits(ecc_bits: int, mask_id: int) -> int:
    """Calcula los 15 bits de formato BCH(15, 5) con máscara XOR 0x5412."""
    data = (ecc_bits << 3) | mask_id
    d = data << 10
    for i in range(4, -1, -1):
        if d & (1 << (i + 10)):
            d ^= 0x537 << i
    return ((data << 10) | d) ^ 0x5412


def _make_qr_matrix(text: str) -> list[list[bool]]:
    raw = text.encode("utf-8")
    chosen = None
    for ver, sz, data_cw, ec_cw, aligns in _QR_VERSIONS:
        # 4 bits modo + 8 bits longitud + data + 4 bits terminador <= data_cw * 8
        if len(raw) + 2 <= data_cw:
            chosen = (ver, sz, data_cw, ec_cw, aligns)
            break
    if chosen is None:
        raise ValueError("Texto demasiado largo para código QR (máx. 106 bytes).")

    _, size, data_cw, ec_cw, aligns = chosen

    # 1. Codificar flujo de bits (modo Byte = 0100)
    bits: list[int] = [0, 1, 0, 0]
    for sh in range(7, -1, -1):
        bits.append((len(raw) >> sh) & 1)
    for b in raw:
        for sh in range(7, -1, -1):
            bits.append((b >> sh) & 1)
    cap_bits = data_cw * 8
    for _ in range(min(4, cap_bits - len(bits))):
        bits.append(0)
    while len(bits) % 8 != 0:
        bits.append(0)

    codewords: list[int] = []
    for i in range(0, len(bits), 8):
        v = 0
        for b in bits[i : i + 8]:
            v = (v << 1) | b
        codewords.append(v)

    pad_seq = (0xEC, 0x11)
    pi = 0
    while len(codewords) < data_cw:
        codewords.append(pad_seq[pi % 2])
        pi += 1

    ec = _rs_remainder(codewords, ec_cw)
    all_cw = codewords + ec
    stream: list[int] = []
    for cw in all_cw:
        for sh in range(7, -1, -1):
            stream.append((cw >> sh) & 1)

    # 2. Construir matriz base y mapa de módulos funcionales
    mat: list[list[bool]] = [[False] * size for _ in range(size)]
    func: list[list[bool]] = [[False] * size for _ in range(size)]

    def set_func(r: int, c: int, val: bool) -> None:
        if 0 <= r < size and 0 <= c < size:
            mat[r][c] = val
            func[r][c] = True

    # Patrones de localización (3 esquinas) + separadores
    for fr, fc in ((0, 0), (0, size - 7), (size - 7, 0)):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = fr + dr, fc + dc
                if 0 <= r < size and 0 <= c < size:
                    in_outer = 0 <= dr <= 6 and 0 <= dc <= 6
                    on_border = dr in (0, 6) or dc in (0, 6)
                    in_core = 2 <= dr <= 4 and 2 <= dc <= 4
                    set_func(r, c, in_outer and (on_border or in_core))

    # Líneas de sincronización (timing)
    for i in range(8, size - 8):
        set_func(6, i, i % 2 == 0)
        set_func(i, 6, i % 2 == 0)

    # Patrones de alineación (versiones >= 2)
    for ar in aligns:
        for ac in aligns:
            if func[ar][ac]:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = max(abs(dr), abs(dc)) != 1
                    set_func(ar + dr, ac + dc, val)

    # Reservar zonas de información de formato y módulo oscuro fijo
    for i in range(9):
        if i != 6:
            set_func(8, i, False)
            set_func(i, 8, False)
    for i in range(8):
        set_func(8, size - 1 - i, False)
        set_func(size - 1 - i, 8, False)
    set_func(size - 8, 8, True)  # Dark module

    # 3. Colocar bits de datos + ECC en zigzag de derecha a izquierda
    bit_idx = 0
    upward = True
    c = size - 1
    while c > 0:
        if c == 6:
            c -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                cc = c + dc
                if not func[r][cc]:
                    val = bool(stream[bit_idx]) if bit_idx < len(stream) else False
                    mat[r][cc] = val
                    bit_idx += 1
        upward = not upward
        c -= 2

    # 4. Aplicar máscara óptima (evaluar las 8 máscaras estándar con penalización)
    mask_fns = [
        lambda r, c: (r + c) % 2 == 0,
        lambda r, c: r % 2 == 0,
        lambda r, c: c % 3 == 0,
        lambda r, c: (r + c) % 3 == 0,
        lambda r, c: ((r // 2) + (c // 3)) % 2 == 0,
        lambda r, c: ((r * c) % 2) + ((r * c) % 3) == 0,
        lambda r, c: (((r * c) % 2) + ((r * c) % 3)) % 2 == 0,
        lambda r, c: (((r + c) % 2) + ((r * c) % 3)) % 2 == 0,
    ]

    def apply_format(grid: list[list[bool]], mask_id: int) -> None:
        fmt = _format_bits(0b01, mask_id)  # ECC-L = 01
        # Copia 1 alrededor de esquina superior izquierda
        for i in range(6):
            grid[8][i] = bool((fmt >> (14 - i)) & 1)
        grid[8][7] = bool((fmt >> 8) & 1)
        grid[8][8] = bool((fmt >> 7) & 1)
        grid[7][8] = bool((fmt >> 6) & 1)
        for i in range(6):
            grid[5 - i][8] = bool((fmt >> (5 - i)) & 1)
        # Copia 2 (abajo-izq y arriba-der)
        for i in range(7):
            grid[size - 1 - i][8] = bool((fmt >> (14 - i)) & 1)
        for i in range(8):
            grid[8][size - 8 + i] = bool((fmt >> (7 - i)) & 1)

    def penalty(grid: list[list[bool]]) -> int:
        score = 0
        # Rachas horizontales/verticales >= 5
        for r in range(size):
            run = 1
            for col in range(1, size):
                if grid[r][col] == grid[r][col - 1]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for col in range(size):
            run = 1
            for r in range(1, size):
                if grid[r][col] == grid[r - 1][col]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        # Bloques 2x2 iguales
        for r in range(size - 1):
            for col in range(size - 1):
                v = grid[r][col]
                if v == grid[r][col + 1] == grid[r + 1][col] == grid[r + 1][col + 1]:
                    score += 3
        # Balance blanco/negro
        dark = sum(1 for row in grid for v in row if v)
        pct = abs((dark * 100) // (size * size) - 50)
        score += (pct // 5) * 10
        return score

    best_grid = None
    best_score = 10**9
    for mid, mfn in enumerate(mask_fns):
        cand = [
            [mat[r][col] ^ (mfn(r, col) if not func[r][col] else False) for col in range(size)]
            for r in range(size)
        ]
        apply_format(cand, mid)
        sc = penalty(cand)
        if sc < best_score:
            best_score = sc
            best_grid = cand

    return best_grid or mat


make_qr_matrix = _make_qr_matrix


def generate_qr_svg(text: str, quiet_zone: int = 3) -> str:
    """Genera un SVG limpio y 100% escaneable por iOS y Android."""
    mat = _make_qr_matrix(text)
    n = len(mat)
    total = n + quiet_zone * 2
    rects: list[str] = []
    for r in range(n):
        for c in range(n):
            if mat[r][c]:
                rects.append(f'<rect x="{c + quiet_zone}" y="{r + quiet_zone}" width="1" height="1"/>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" '
        f'shape-rendering="crispEdges">'
        f'<rect width="{total}" height="{total}" fill="#ffffff"/>'
        f'<g fill="#262344">{"".join(rects)}</g>'
        f"</svg>"
    )


def get_lan_ipv4() -> str:
    """Obtiene la IP Wi-Fi/LAN local de esta computadora para conectar tablets o celulares."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    try:
        host_ip = socket.gethostbyname(socket.gethostname())
        if host_ip and not host_ip.startswith("127."):
            return host_ip
    except Exception:
        pass
    return "127.0.0.1"

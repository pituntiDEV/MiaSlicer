"""
Motor de corte 3D para MiaSlicer basado en OrcaSlicer CLI.

Características:
- Ejecuta `orca-slicer.exe` de forma invisible sin abrir ventanas
- Aplica únicamente opciones simples y seguras (Soportes árbol/no, Resistencia)
- Soporta Polaroid PlaySmart (1 extrusor) y Snapmaker U1 (4 cabezales multicolor real)
- Soporta modelos `.3mf` ya pintados de MakerWorld y pintura 3D interactiva (RLE)
  mediante el pipeline verificado: STL -> --export-3mf -> inyección paint_color -> --slice 0
- Inyecta miniaturas PNG 48x48 y 300x300 estándar al inicio del G-code
- Extrae tiempo en lenguaje infantil, hora aproximada de fin, gramos totales y por cabezal
"""

from __future__ import annotations

import base64
import datetime
import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import time
import uuid
import zipfile
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from core.mesh_loader import LoadedModel, tile_color_ids, transform_for_printer, write_binary_stl
from scripts.build_profiles import PROFILES_DIR, ensure_profiles

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE_DIR = ROOT_DIR / "workspace"
JOBS_DIR = WORKSPACE_DIR / "jobs"
READY_DIR = ROOT_DIR / "Impresiones_Listas"

ORCA_EXE_CANDIDATES = [
    ROOT_DIR / "OrcaSlicer" / "orca-slicer.exe",
    pathlib.Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "OrcaSlicer" / "orca-slicer.exe",
    pathlib.Path(r"C:\Program Files\OrcaSlicer\orca-slicer.exe"),
    pathlib.Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "OrcaSlicer" / "orca-slicer.exe",
    pathlib.Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "OrcaSlicer" / "orca-slicer.exe",
]

EXT_TO_PAINT_CODE: dict[int, str] = {
    1: "4",
    2: "8",
    3: "0C",
    4: "1C",
}

DEFAULT_U1_SPOOLS = ["#E72F1D", "#8C9099", "#FFFFFF", "#E65100"]

MATERIAL_PRESETS: dict[str, dict[str, dict[str, int]]] = {
    "pla": {
        "snapmaker_u1": {"bed": 60, "nozzle_first": 220, "nozzle": 215},
        "polaroid": {"bed": 55, "nozzle_first": 205, "nozzle": 200},
    },
    "pla_silk": {
        "snapmaker_u1": {"bed": 60, "nozzle_first": 225, "nozzle": 220},
        "polaroid": {"bed": 55, "nozzle_first": 215, "nozzle": 210},
    },
    "petg": {
        "snapmaker_u1": {"bed": 75, "nozzle_first": 245, "nozzle": 240},
        "polaroid": {"bed": 70, "nozzle_first": 235, "nozzle": 230},
    },
}

_ALL_BED_TEMP_KEYS = (
    "cool_plate_temp",
    "cool_plate_temp_initial_layer",
    "eng_plate_temp",
    "eng_plate_temp_initial_layer",
    "hot_plate_temp",
    "hot_plate_temp_initial_layer",
    "textured_plate_temp",
    "textured_plate_temp_initial_layer",
    "textured_cool_plate_temp",
    "textured_cool_plate_temp_initial_layer",
    "supertack_plate_temp",
    "supertack_plate_temp_initial_layer",
)


def _apply_filament_temps(
    fil_data: dict[str, Any],
    printer_id: str,
    material_preset: str = "pla",
    bed_override: int | None = None,
    nozzle_override: int | None = None,
) -> dict[str, Any]:
    out = dict(fil_data)
    preset_key = material_preset if material_preset in MATERIAL_PRESETS else "pla"
    p_key = "snapmaker_u1" if printer_id == "snapmaker_u1" else "polaroid"
    defaults = MATERIAL_PRESETS[preset_key][p_key]

    bed_t = int(bed_override) if (bed_override is not None and 25 <= int(bed_override) <= 105) else defaults["bed"]
    noz_t = int(nozzle_override) if (nozzle_override is not None and 175 <= int(nozzle_override) <= 270) else defaults["nozzle"]
    noz_first = (noz_t + 5) if nozzle_override is not None else defaults["nozzle_first"]
    noz_first = min(275, noz_first)

    for k in _ALL_BED_TEMP_KEYS:
        out[k] = [str(bed_t)]
    out["nozzle_temperature"] = [str(noz_t)]
    out["nozzle_temperature_initial_layer"] = [str(noz_first)]
    if preset_key == "petg":
        out["filament_type"] = ["PETG"]
        out["fan_min_speed"] = ["30"]
        out["fan_max_speed"] = ["50"]
    return out

_MODEL_VERTEX_RE = re.compile(
    r'<vertex\b[^>]*?\bx="([^"]+)"[^>]*?\by="([^"]+)"[^>]*?\bz="([^"]+)"'
)
_MODEL_TRI_TAG_RE = re.compile(
    r'(<triangle\b[^>]*?\bv1="(\d+)"[^>]*?\bv2="(\d+)"[^>]*?\bv3="(\d+)"[^/>]*?)/?>'
)


def find_orca_exe(configured_path: str | None = None) -> pathlib.Path:
    if configured_path:
        p = pathlib.Path(os.path.expandvars(configured_path))
        if p.exists():
            return p
    for cand in ORCA_EXE_CANDIDATES:
        if cand.exists():
            return cand
    which_orca = shutil.which("orca-slicer") or shutil.which("orca-slicer.exe")
    if which_orca:
        return pathlib.Path(which_orca)
    raise FileNotFoundError(
        "No se encontró orca-slicer.exe. Ejecuta Instalar_MiaSlicer.bat o instala OrcaSlicer en esta PC."
    )


def _sanitize_filename(name: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9áéíóúÁÉÍÓÚñÑ _-]", "", name or "Toy").strip()
    clean = re.sub(r"\s+", "_", clean)
    return (clean[:42] or "Toy").strip("_")


def _parse_duration_seconds(text: str) -> int:
    total = 0
    for val, unit in re.findall(r"(\d+)\s*([dhms])", text.lower()):
        n = int(val)
        if unit == "d":
            total += n * 86400
        elif unit == "h":
            total += n * 3600
        elif unit == "m":
            total += n * 60
        elif unit == "s":
            total += n
    return total


def format_friendly_duration(seconds: int, lang: str = "en") -> str:
    if lang == "es":
        if seconds <= 0:
            return "unos minutos"
        mins_total = max(1, int(round(seconds / 60.0)))
        hours, mins = divmod(mins_total, 60)
        if hours == 0:
            return f"{mins} minuto" if mins == 1 else f"{mins} minutos"
        h_txt = "1 hora" if hours == 1 else f"{hours} horas"
        if mins == 0:
            return h_txt
        m_txt = "1 minuto" if mins == 1 else f"{mins} minutos"
        return f"{h_txt} y {m_txt}"

    if seconds <= 0:
        return "a few minutes"
    mins_total = max(1, int(round(seconds / 60.0)))
    hours, mins = divmod(mins_total, 60)
    if hours == 0:
        return f"{mins} minute" if mins == 1 else f"{mins} minutes"
    h_txt = "1 hour" if hours == 1 else f"{hours} hours"
    if mins == 0:
        return h_txt
    m_txt = "1 minute" if mins == 1 else f"{mins} minutes"
    return f"{h_txt} and {m_txt}"


def format_friendly_grams(grams: float, lang: str = "en") -> str:
    g_round = round(grams, 1)
    if lang == "es":
        if grams <= 0:
            return "muy poquito plástico"
        if g_round < 10:
            return f"poquito plástico ({g_round} g)"
        if g_round < 35:
            return f"plástico mediano ({g_round} g)"
        return f"bastante plástico ({g_round} g)"

    if grams <= 0:
        return "tiny bit of plastic"
    if g_round < 10:
        return f"a little plastic ({g_round} g)"
    if g_round < 35:
        return f"medium plastic ({g_round} g)"
    return f"lots of plastic ({g_round} g)"


def parse_gcode_metadata(gcode_path: pathlib.Path, lang: str = "en") -> dict[str, Any]:
    stat = gcode_path.stat()
    with gcode_path.open("rb") as fh:
        head_text = fh.read(131072).decode("utf-8", errors="ignore")
        if stat.st_size > 49152:
            fh.seek(stat.st_size - 49152)
        else:
            fh.seek(0)
        tail_text = fh.read(49152).decode("utf-8", errors="ignore")

    total_layers = 0
    max_z = 0.0
    filament_g = 0.0
    filament_g_fallback = 0.0
    filament_per_spool_g: list[float] = []
    est_str = ""
    est_sec = 0

    for ln in head_text.splitlines()[:1500]:
        s = ln.strip()
        if s.startswith("; total layer number:"):
            try:
                total_layers = int(s.split(":", 1)[1].strip())
            except Exception:
                pass
        elif s.startswith("; max_z_height:"):
            try:
                max_z = float(s.split(":", 1)[1].strip())
            except Exception:
                pass

    for ln in tail_text.splitlines():
        s = ln.strip()
        if s.startswith("; total layers count =") and total_layers == 0:
            try:
                total_layers = int(s.split("=", 1)[1].strip())
            except Exception:
                pass
        elif s.startswith("; total filament used [g] ="):
            try:
                val = float(s.split("=", 1)[1].strip())
                if val > 0:
                    filament_g = val
            except Exception:
                pass
        elif s.startswith("; filament used [g] ="):
            try:
                parts = [round(float(x.strip()), 2) for x in s.split("=", 1)[1].split(",") if x.strip()]
                if parts:
                    filament_per_spool_g = parts
                total_p = sum(parts)
                if total_p > 0:
                    filament_g_fallback = total_p
            except Exception:
                pass
        elif s.startswith("; estimated printing time (normal mode)") or (
            s.startswith("; estimated printing time") and not est_str
        ):
            if "=" in s:
                est_str = s.split("=", 1)[1].strip()
                est_sec = _parse_duration_seconds(est_str)

    if filament_g <= 0 and filament_g_fallback > 0:
        filament_g = filament_g_fallback

    eta_clock = ""
    if est_sec > 0:
        finish_dt = datetime.datetime.now() + datetime.timedelta(seconds=est_sec)
        eta_clock = finish_dt.strftime("%I:%M %p").lstrip("0")

    return {
        "total_layers": total_layers,
        "max_z_mm": round(max_z, 2),
        "filament_g": round(filament_g, 2),
        "filament_per_spool_g": filament_per_spool_g,
        "filament_friendly": format_friendly_grams(filament_g, lang=lang),
        "estimated_seconds": est_sec,
        "estimated_str": est_str or "N/D",
        "friendly_time": format_friendly_duration(est_sec, lang=lang),
        "eta_clock": eta_clock,
        "size_kb": round(stat.st_size / 1024.0, 1),
    }


def _make_fallback_thumbnail_png(label: str = "MiaSlicer") -> bytes:
    img = Image.new("RGBA", (300, 300), (255, 246, 238, 255))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((18, 18, 282, 282), radius=34, fill=(255, 127, 159, 255))
    draw.rounded_rectangle((46, 56, 254, 244), radius=26, fill=(255, 255, 255, 235))
    draw.polygon([(150, 82), (218, 120), (150, 158), (82, 120)], fill=(78, 205, 196, 255))
    draw.polygon([(82, 120), (150, 158), (150, 218), (82, 180)], fill=(155, 114, 242, 255))
    draw.polygon([(218, 120), (150, 158), (150, 218), (218, 180)], fill=(255, 179, 71, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _decode_thumbnail_source(
    canvas_thumb_b64: str | None, fallback_png: bytes | None, label: str
) -> bytes:
    if canvas_thumb_b64:
        try:
            raw_b64 = canvas_thumb_b64.split(",", 1)[1] if "," in canvas_thumb_b64 else canvas_thumb_b64
            raw_bytes = base64.b64decode(raw_b64)
            Image.open(io.BytesIO(raw_bytes)).verify()
            return raw_bytes
        except Exception:
            pass
    if fallback_png:
        try:
            Image.open(io.BytesIO(fallback_png)).verify()
            return fallback_png
        except Exception:
            pass
    return _make_fallback_thumbnail_png(label)


def _format_thumbnail_block(png_bytes: bytes, size: tuple[int, int]) -> str:
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    w, h = size
    canvas = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    copy = img.copy()
    copy.thumbnail((w, h), Image.Resampling.LANCZOS)
    ox = (w - copy.width) // 2
    oy = (h - copy.height) // 2
    canvas.paste(copy, (ox, oy), copy)

    out = io.BytesIO()
    canvas.save(out, format="PNG", optimize=True)
    b64 = base64.b64encode(out.getvalue()).decode("ascii")
    lines = [f"; thumbnail begin {w}x{h} {len(b64)}"]
    for i in range(0, len(b64), 78):
        lines.append(f"; {b64[i : i + 78]}")
    lines.append("; thumbnail end")
    lines.append("")
    return "\n".join(lines)


def _inject_thumbnails_into_gcode(gcode_path: pathlib.Path, thumb_png: bytes) -> None:
    block_48 = _format_thumbnail_block(thumb_png, (48, 48))
    block_300 = _format_thumbnail_block(thumb_png, (300, 300))
    header = (
        "; generated by MiaSlicer (OrcaSlicer Engine)\n"
        + block_48
        + "\n"
        + block_300
        + "\n"
    ).encode("utf-8")
    existing = gcode_path.read_bytes()
    gcode_path.write_bytes(header + existing)


def _build_kid_process_json(
    base_process_path: pathlib.Path,
    output_path: pathlib.Path,
    supports: str,
    strength: str,
    enable_prime_tower: bool = False,
) -> pathlib.Path:
    proc = json.loads(base_process_path.read_text(encoding="utf-8"))
    proc["skirt_loops"] = "0"
    proc["curr_bed_type"] = "Textured PEI Plate"

    if supports == "tree":
        proc["enable_support"] = "1"
        proc["support_type"] = "tree(auto)"
        proc["support_threshold_angle"] = "30"
        proc["support_on_build_plate_only"] = "0"
        proc["brim_type"] = "auto_brim"
    else:
        proc["enable_support"] = "0"
        proc["brim_type"] = "auto_brim"

    if strength == "strong":
        proc["sparse_infill_density"] = "25%"
        proc["wall_loops"] = "4"
        proc["top_shell_layers"] = "5"
        proc["bottom_shell_layers"] = "5"
        proc["layer_height"] = "0.2"
    elif strength == "fast":
        proc["sparse_infill_density"] = "12%"
        proc["wall_loops"] = "2"
        proc["layer_height"] = "0.24"
    else:
        proc["sparse_infill_density"] = "15%"
        proc["wall_loops"] = "3"
        proc["layer_height"] = "0.2"

    if enable_prime_tower:
        proc["enable_prime_tower"] = "1"

    output_path.write_text(json.dumps(proc, indent=2, ensure_ascii=False), encoding="utf-8")
    return output_path


def _expand_rle_slots(
    rle: list[list[int]] | None, expected_len: int
) -> np.ndarray | None:
    if not rle:
        return None
    total = 0
    pairs: list[tuple[int, int]] = []
    for item in rle:
        if not isinstance(item, (list, tuple)) or len(item) != 2:
            return None
        spool = max(1, min(4, int(item[0])))
        cnt = int(item[1])
        if cnt < 0:
            return None
        pairs.append((spool, cnt))
        total += cnt
    if total != expected_len:
        return None
    out = np.empty(expected_len, dtype=np.uint8)
    pos = 0
    for spool, cnt in pairs:
        if cnt > 0:
            out[pos : pos + cnt] = spool
            pos += cnt
    return out


def _resolve_final_spools(
    orig_tri_colors: np.ndarray,
    slot_to_spool: dict[str, int] | None,
    painted_slots_rle: list[list[int]] | None,
    single_count: int = 0,
    copies: int = 1,
) -> np.ndarray:
    count = len(orig_tri_colors)
    expanded = _expand_rle_slots(painted_slots_rle, count)
    if expanded is not None:
        return expanded
    if copies > 1 and single_count > 0 and count == single_count * copies:
        single_exp = _expand_rle_slots(painted_slots_rle, single_count)
        if single_exp is not None:
            return np.tile(single_exp, copies)

    lut = np.zeros(32, dtype=np.uint8)
    for i in range(32):
        lut[i] = ((max(1, i) - 1) % 4) + 1
    if slot_to_spool:
        for k, v in slot_to_spool.items():
            try:
                ki = int(k)
                vi = max(1, min(4, int(v)))
                if 0 <= ki < 32:
                    lut[ki] = vi
            except Exception:
                pass
    clipped = np.clip(orig_tri_colors, 1, 31)
    return lut[clipped]


def _inject_paint_into_3mf(
    base_3mf: pathlib.Path,
    out_3mf: pathlib.Path,
    final_spools: np.ndarray,
    stl_tris: np.ndarray,
) -> pathlib.Path:
    """
    Inyecta `paint_color="4"|"8"|"0C"|"1C"` en los triángulos del `.3mf` exportado por OrcaSlicer,
    eliminando `Metadata/project_settings.config` para que prevalezcan los perfiles del trabajo.
    """
    default_spool = int(final_spools[0]) if len(final_spools) else 1

    with zipfile.ZipFile(base_3mf, "r") as zin, zipfile.ZipFile(
        out_3mf, "w", compression=zipfile.ZIP_DEFLATED
    ) as zout:
        for item in zin.infolist():
            if item.filename == "Metadata/project_settings.config":
                continue
            raw = zin.read(item.filename)
            if item.filename.startswith("3D/Objects/") and item.filename.endswith(".model"):
                txt = raw.decode("utf-8", errors="ignore")
                tri_matches = list(_MODEL_TRI_TAG_RE.finditer(txt))
                n_model = len(tri_matches)

                if n_model == len(final_spools):
                    spools_for_model = final_spools
                elif n_model > 0:
                    # Emparejamiento por centroide cuantizado si OrcaSlicer reparó algún triángulo
                    v_matches = _MODEL_VERTEX_RE.findall(txt)
                    mv = np.array(v_matches, dtype=np.float32) if v_matches else np.zeros((0, 3), dtype=np.float32)
                    if len(mv) > 0:
                        stl_c = stl_tris.mean(axis=1)
                        stl_c = stl_c - stl_tris.reshape(-1, 3).min(axis=0)
                        q_stl = np.round(stl_c * 10.0).astype(np.int32)
                        cmap: dict[tuple[int, int, int], int] = {}
                        for idx_s in range(len(q_stl)):
                            cmap[(int(q_stl[idx_s, 0]), int(q_stl[idx_s, 1]), int(q_stl[idx_s, 2]))] = int(
                                final_spools[idx_s]
                            )
                        mt = np.array(
                            [(int(m.group(2)), int(m.group(3)), int(m.group(4))) for m in tri_matches],
                            dtype=np.int32,
                        )
                        mc = mv[mt].mean(axis=1) - mv.min(axis=0)
                        q_m = np.round(mc * 10.0).astype(np.int32)
                        spools_for_model = np.empty(n_model, dtype=np.uint8)
                        for idx_m in range(n_model):
                            key = (int(q_m[idx_m, 0]), int(q_m[idx_m, 1]), int(q_m[idx_m, 2]))
                            spools_for_model[idx_m] = cmap.get(key, default_spool)
                    else:
                        spools_for_model = np.full(n_model, default_spool, dtype=np.uint8)
                else:
                    spools_for_model = np.zeros((0,), dtype=np.uint8)

                if n_model > 0:
                    parts: list[str] = []
                    last = 0
                    for i, m in enumerate(tri_matches):
                        parts.append(txt[last : m.start()])
                        tag_prefix = re.sub(
                            r'\s+(?:paint_color|mmu_segmentation)="[^"]*"', "", m.group(1)
                        )
                        code = EXT_TO_PAINT_CODE.get(int(spools_for_model[i]), "4")
                        parts.append(f'{tag_prefix} paint_color="{code}"/>')
                        last = m.end()
                    parts.append(txt[last:])
                    raw = "".join(parts).encode("utf-8")

            zout.writestr(item, raw)
    return out_3mf


def _build_u1_filament_jsons(
    base_fil_path: pathlib.Path,
    job_dir: pathlib.Path,
    spool_colors: list[str] | None,
    *,
    material_preset: str = "pla",
    bed_override: int | None = None,
    nozzle_override: int | None = None,
) -> list[pathlib.Path]:
    colors = list(spool_colors or DEFAULT_U1_SPOOLS)
    while len(colors) < 4:
        colors.append(DEFAULT_U1_SPOOLS[len(colors)])
    base_data = _apply_filament_temps(
        json.loads(base_fil_path.read_text(encoding="utf-8")),
        "snapmaker_u1",
        material_preset=material_preset,
        bed_override=bed_override,
        nozzle_override=nozzle_override,
    )
    out_paths: list[pathlib.Path] = []
    for idx in range(4):
        d = dict(base_data)
        c = str(colors[idx] or DEFAULT_U1_SPOOLS[idx]).strip()
        if not c.startswith("#"):
            c = "#" + c
        d["default_filament_colour"] = [c.upper()]
        fp = job_dir / f"u1_fil_{idx + 1}.json"
        fp.write_text(json.dumps(d, indent=2, ensure_ascii=False), encoding="utf-8")
        out_paths.append(fp)
    return out_paths


def slice_loaded_model(
    model: LoadedModel,
    *,
    piece_id: str = "piece_1",
    printer_id: str = "polaroid",
    scale_pct: float = 100.0,
    rot_z_deg: int = 0,
    flip_step: int = 0,
    copies: int = 1,
    supports: str = "none",
    strength: str = "normal",
    canvas_thumb_b64: str | None = None,
    orca_exe_override: str | None = None,
    lang: str = "en",
    spool_colors: list[str] | None = None,
    slot_to_spool: dict[str, int] | None = None,
    painted_slots_rle: list[list[int]] | None = None,
    material_preset: str = "pla",
    bed_temp_override: int | None = None,
    nozzle_temp_override: int | None = None,
    pause_heights_mm: list[float] | None = None,
    pause_mode: str = "color_change",
) -> dict[str, Any]:
    """
    Transforma, exporta a STL o 3MF pintado (para Snapmaker U1 multicolor),
    corta con OrcaSlicer CLI, inyecta miniaturas y guarda el G-code listo en Impresiones_Listas/.
    """
    ensure_profiles()
    orca_exe = find_orca_exe(orca_exe_override)

    JOBS_DIR.mkdir(parents=True, exist_ok=True)
    READY_DIR.mkdir(parents=True, exist_ok=True)

    copies_n = max(1, min(4, int(copies or 1)))
    raw_tris, raw_cols, piece_label = model.get_piece_triangles(piece_id, lang=lang)
    final_tris, transform_meta = transform_for_printer(
        raw_tris,
        printer_id=printer_id,
        scale_pct=scale_pct,
        rot_z_deg=rot_z_deg,
        flip_step=flip_step,
        tri_color_ids=raw_cols,
        copies=copies_n,
    )
    tiled_cols = tile_color_ids(raw_cols, len(raw_tris), copies_n)

    job_id = f"{time.strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}"
    job_dir = JOBS_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    slice_stl = write_binary_stl(final_tris, job_dir / "slice_input.stl")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    t0 = time.perf_counter()

    used_spools_list = [1]
    is_multicolor_slice = False

    if printer_id == "snapmaker_u1":
        machine_json = PROFILES_DIR / "snapmaker_u1_machine.json"
        base_process_json = PROFILES_DIR / "snapmaker_u1_process.json"
        base_fil_json = PROFILES_DIR / "snapmaker_u1_filament.json"
        printer_tag = "SnapmakerU1"

        final_spools = _resolve_final_spools(
            tiled_cols,
            slot_to_spool,
            painted_slots_rle,
            single_count=len(raw_tris),
            copies=copies_n,
        )
        used_spools_list = sorted({int(x) for x in np.unique(final_spools)})
        is_multicolor_slice = len(used_spools_list) >= 2
        needs_3mf_paint = is_multicolor_slice or (used_spools_list != [1])

        u1_fil_paths = _build_u1_filament_jsons(
            base_fil_json,
            job_dir,
            spool_colors,
            material_preset=material_preset,
            bed_override=bed_temp_override,
            nozzle_override=nozzle_temp_override,
        )
        filaments_arg = ";".join(str(p) for p in u1_fil_paths)

        job_process_json = _build_kid_process_json(
            base_process_json,
            job_dir / "process_job.json",
            supports=supports,
            strength=strength,
            enable_prime_tower=is_multicolor_slice,
        )

        slice_input_file = slice_stl
        if needs_3mf_paint:
            base_3mf = job_dir / "job_base.3mf"
            exp_cmd = [
                str(orca_exe),
                "--load-settings",
                f"{machine_json};{job_process_json}",
                "--load-filaments",
                filaments_arg,
                "--export-3mf",
                str(base_3mf),
                str(slice_stl),
            ]
            exp_res = subprocess.run(
                exp_cmd,
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=creationflags,
            )
            if exp_res.returncode != 0 or not base_3mf.exists():
                raise RuntimeError(
                    f"No se pudo preparar el archivo multicolor 3MF (código {exp_res.returncode})."
                    if lang == "es"
                    else f"Could not build multicolor 3MF file (code {exp_res.returncode})."
                )
            painted_3mf = _inject_paint_into_3mf(
                base_3mf, job_dir / "job_painted.3mf", final_spools, final_tris
            )
            slice_input_file = painted_3mf
    else:
        machine_json = PROFILES_DIR / "polaroid_machine.json"
        base_process_json = PROFILES_DIR / "polaroid_process.json"
        base_pol_fil = PROFILES_DIR / "polaroid_filament.json"
        pol_data = _apply_filament_temps(
            json.loads(base_pol_fil.read_text(encoding="utf-8")),
            "polaroid",
            material_preset=material_preset,
            bed_override=bed_temp_override,
            nozzle_override=nozzle_temp_override,
        )
        filament_json = job_dir / "polaroid_fil.json"
        filament_json.write_text(json.dumps(pol_data, indent=2, ensure_ascii=False), encoding="utf-8")
        filaments_arg = str(filament_json)
        printer_tag = "Polaroid"
        job_process_json = _build_kid_process_json(
            base_process_json,
            job_dir / "process_job.json",
            supports=supports,
            strength=strength,
            enable_prime_tower=False,
        )
        slice_input_file = slice_stl

    cmd = [
        str(orca_exe),
        "--load-settings",
        f"{machine_json};{job_process_json}",
        "--load-filaments",
        filaments_arg,
        "--arrange",
        "1",
        "--ensure-on-bed",
        "--slice",
        "0",
        "--outputdir",
        str(job_dir),
        str(slice_input_file),
    ]

    res = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=240,
        creationflags=creationflags,
    )
    elapsed_slice = round(time.perf_counter() - t0, 2)

    plate_gcode = job_dir / "plate_1.gcode"
    if res.returncode != 0 or not plate_gcode.exists():
        gcodes = sorted(job_dir.glob("*.gcode"))
        if gcodes and res.returncode == 0:
            plate_gcode = gcodes[0]
        else:
            detail = (res.stderr or res.stdout or "").strip()[:400]
            raise RuntimeError(
                f"OrcaSlicer no pudo preparar el juguete (código {res.returncode}). {detail}"
                if lang == "es"
                else f"OrcaSlicer couldn't prepare this toy (code {res.returncode}). {detail}"
            )

    injected_pauses: list[dict[str, Any]] = []
    if pause_heights_mm:
        from core.advanced_slicer import inject_layer_pauses_into_gcode

        injected_pauses = inject_layer_pauses_into_gcode(
            plate_gcode,
            pause_heights_mm=pause_heights_mm,
            printer_id=printer_id,
            pause_mode=pause_mode,
        )

    thumb_png = _decode_thumbnail_source(canvas_thumb_b64, model.thumbnail_png, piece_label)
    _inject_thumbnails_into_gcode(plate_gcode, thumb_png)

    meta = parse_gcode_metadata(plate_gcode, lang=lang)

    base_clean = _sanitize_filename(piece_label or model.display_name)
    copies_suffix = f"_x{copies_n}" if copies_n > 1 else ""
    color_suffix = "_MC" if is_multicolor_slice else ""
    pause_suffix = "_PAUSE" if injected_pauses else ""
    out_filename = f"{base_clean}{copies_suffix}{color_suffix}{pause_suffix}_{printer_tag}.gcode"
    final_path = READY_DIR / out_filename
    if final_path.exists():
        out_filename = f"{base_clean}{copies_suffix}{color_suffix}_{printer_tag}_{time.strftime('%H%M%S')}.gcode"
        final_path = READY_DIR / out_filename

    final_path.write_bytes(plate_gcode.read_bytes())
    thumb_preview_b64 = "data:image/png;base64," + base64.b64encode(thumb_png).decode("ascii")

    return {
        "ok": True,
        "job_id": job_id,
        "printer_id": printer_id,
        "printer_name": "Snapmaker U1" if printer_id == "snapmaker_u1" else "Polaroid PlaySmart",
        "gcode_filename": out_filename,
        "gcode_path": str(final_path),
        "slice_seconds": elapsed_slice,
        "transform": transform_meta,
        "copies": copies_n,
        "supports": supports,
        "strength": strength,
        "is_multicolor_slice": is_multicolor_slice,
        "used_spools": used_spools_list,
        "injected_pauses": injected_pauses,
        "thumbnail_data_uri": thumb_preview_b64,
        **meta,
    }

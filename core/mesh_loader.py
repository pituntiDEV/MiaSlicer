"""
Cargador rápido y seguro de archivos 3D (.3mf de MakerWorld / Bambu Studio y .stl)
para MiaSlicer, con soporte completo de modelos MULTICOLOR.

Soporta:
- .stl binario y ASCII
- .3mf clásico (3D/3dmodel.model) y Production Extension (/3D/Objects/*.model)
- Decodificación completa de colores de MakerWorld:
  - Paleta filament_colour en Metadata/project_settings.config
  - Asignación de extrusor por objeto y por parte en Metadata/model_settings.config
  - Pintado por triángulo (paint_color / mmu_segmentation, árbol de nibbles Slic3r/Bambu)
- Codificación del color por triángulo en el campo uint16 `attr` del STL binario de vista previa
- Múltiples piezas/platos, rotaciones amigables, auto-apoyo en Z=0 y límite seguro de cama
"""

from __future__ import annotations

import io
import json
import math
import pathlib
import re
import struct
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image

PRINTER_BEDS: dict[str, dict[str, Any]] = {
    "polaroid": {
        "name": "Polaroid PlaySmart",
        "bed_mm": (120.0, 120.0, 120.0),
        "safe_mm": (106.0, 106.0, 115.0),
    },
    "snapmaker_u1": {
        "name": "Snapmaker U1",
        "bed_mm": (270.0, 270.0, 270.0),
        "safe_mm": (248.0, 248.0, 260.0),
    },
}

DEFAULT_MULTICOLOR_PALETTE = [
    "#E72F1D",
    "#2EC4B6",
    "#FFB703",
    "#845EF7",
    "#1D3557",
    "#52B788",
    "#F77F00",
    "#FFFFFF",
]

STL_DTYPE = np.dtype(
    [("normal", "<f4", 3), ("v", "<f4", (3, 3)), ("attr", "<u2")], align=False
)

_OBJ_BLOCK_RE = re.compile(
    r"<object\b([^>]*)>(.*?)</object>", re.DOTALL | re.IGNORECASE
)
_ATTR_ID_RE = re.compile(r'\bid="([^"]+)"')
_ATTR_NAME_RE = re.compile(r'\bname="([^"]+)"')
_VERTEX_RE = re.compile(
    r'<vertex\b[^>]*?\bx="([^"]+)"[^>]*?\by="([^"]+)"[^>]*?\bz="([^"]+)"'
)
_TRI_RE = re.compile(
    r'<triangle\b[^>]*?\bv1="(\d+)"[^>]*?\bv2="(\d+)"[^>]*?\bv3="(\d+)"'
)
_TRI_PAINT_RE = re.compile(
    r'<triangle\b([^>]*?)\bv1="(\d+)"[^>]*?\bv2="(\d+)"[^>]*?\bv3="(\d+)"([^>]*)/?>'
)
_PAINT_VAL_RE = re.compile(r'(?:paint_color|mmu_segmentation)="([^"]+)"')
_COMP_TAG_RE = re.compile(r"<component\b([^>]*)/?>", re.IGNORECASE)
_ATTR_PAIR_RE = re.compile(r'([\w:.-]+)="([^"]*)"')

_PAINT_DEC_CACHE: dict[tuple[str, int], int] = {}

FLIP_ORIENTATIONS: list[tuple[float, float]] = [
    (0.0, 0.0),      # 0: Original MakerWorld
    (90.0, 0.0),     # 1: Acostado frente
    (180.0, 0.0),    # 2: Boca abajo
    (270.0, 0.0),    # 3: Acostado espalda
    (0.0, 90.0),     # 4: De lado derecho
    (0.0, 270.0),    # 5: De lado izquierdo
]


def decode_paint_color(hex_str: str, default_ext: int = 1) -> int:
    """
    Decodifica el árbol hexadecimal `paint_color` / `mmu_segmentation` de
    Bambu Studio / OrcaSlicer / PrusaSlicer al extrusor dominante (1-based).
    """
    key = (hex_str, default_ext)
    cached = _PAINT_DEC_CACHE.get(key)
    if cached is not None:
        return cached

    s = hex_str.strip()
    if not s:
        return default_ext

    # Vía ultrarrápida para triángulos enteros (95% de los casos)
    if s == "4":
        res = 1
    elif s == "8":
        res = 2
    elif len(s) == 2 and s[1] in ("C", "c"):
        try:
            res = int(s[0], 16) + 3
        except ValueError:
            res = default_ext
    else:
        try:
            nibs = [int(ch, 16) for ch in reversed(s)]
        except ValueError:
            res = default_ext
        else:
            pos = 0
            counts: Counter[int] = Counter()

            def walk(weight: float) -> None:
                nonlocal pos
                if pos >= len(nibs):
                    counts[default_ext] += weight
                    return
                b = nibs[pos]
                pos += 1
                split = b & 3
                if split == 0:
                    val = b >> 2
                    if val == 3:
                        extra = nibs[pos] if pos < len(nibs) else 0
                        pos += 1
                        ext = extra + 3
                    else:
                        ext = val if val > 0 else default_ext
                    counts[ext] += weight
                else:
                    n_children = split + 1
                    cw = weight / n_children
                    for _ in range(n_children):
                        walk(cw)

            walk(1.0)
            res = counts.most_common(1)[0][0] if counts else default_ext

    res = max(1, min(16, int(res)))
    if len(_PAINT_DEC_CACHE) > 25000:
        _PAINT_DEC_CACHE.clear()
    _PAINT_DEC_CACHE[key] = res
    return res


@dataclass
class PieceMesh:
    piece_id: str
    name: str
    triangles: np.ndarray  # shape (T, 3, 3), dtype float32, centered X/Y=0, min_z=0
    tri_color_ids: np.ndarray  # shape (T,), dtype uint8, 1-based color slot
    size_mm: tuple[float, float, float]
    triangle_count: int
    used_slots: list[int] = field(default_factory=lambda: [1])


@dataclass
class LoadedModel:
    source_path: str
    display_name: str
    file_ext: str
    pieces: list[PieceMesh] = field(default_factory=list)
    thumbnail_png: bytes | None = None
    palette_hex: list[str] = field(default_factory=list)
    is_multicolor: bool = False
    is_keychain: bool = False
    creator_kind: str = ""

    def get_piece_triangles(
        self, piece_id: str, lang: str = "en"
    ) -> tuple[np.ndarray, np.ndarray, str]:
        if not self.pieces:
            raise ValueError(
                "El archivo no contiene geometría 3D imprimible."
                if lang == "es"
                else "This file doesn't contain any printable 3D geometry."
            )
        if piece_id == "all" and len(self.pieces) > 1:
            suffix = "Todas" if lang == "es" else "All"
            tris, cols = pack_pieces_on_bed(self.pieces)
            return tris, cols, f"{self.display_name} ({suffix})"
        for p in self.pieces:
            if p.piece_id == piece_id:
                return p.triangles, p.tri_color_ids, p.name
        p0 = self.pieces[0]
        return p0.triangles, p0.tri_color_ids, p0.name


def _identity_4x4() -> np.ndarray:
    return np.eye(4, dtype=np.float64)


def _parse_3mf_transform(attr: str | None) -> np.ndarray:
    """Convierte atributo transform de 3MF (12 floats) en matriz 4x4 para vectores fila."""
    if not attr:
        return _identity_4x4()
    parts = [float(x) for x in attr.strip().split()]
    if len(parts) != 12:
        return _identity_4x4()
    m = np.eye(4, dtype=np.float64)
    m[0, :3] = parts[0:3]
    m[1, :3] = parts[3:6]
    m[2, :3] = parts[6:9]
    m[3, :3] = parts[9:12]
    return m


def _apply_row_transform(verts: np.ndarray, mat: np.ndarray) -> np.ndarray:
    """Aplica transformación afín 3MF: v_out = v @ M[:3,:3] + M[3,:3]."""
    if verts.size == 0:
        return verts.astype(np.float32)
    out = verts.astype(np.float64) @ mat[:3, :3] + mat[3, :3]
    return out.astype(np.float32)


def _center_and_ground(tris: np.ndarray) -> tuple[np.ndarray, tuple[float, float, float]]:
    """Centra en X=0, Y=0 y apoya en Z=0."""
    if tris.size == 0:
        return tris, (0.0, 0.0, 0.0)
    flat = tris.reshape(-1, 3)
    mn = flat.min(axis=0)
    mx = flat.max(axis=0)
    cx = (mn[0] + mx[0]) * 0.5
    cy = (mn[1] + mx[1]) * 0.5
    cz = mn[2]
    shifted = tris.copy()
    shifted[:, :, 0] -= cx
    shifted[:, :, 1] -= cy
    shifted[:, :, 2] -= cz
    size = (float(mx[0] - mn[0]), float(mx[1] - mn[1]), float(mx[2] - mn[2]))
    return shifted, size


def pack_pieces_on_bed(
    pieces: list[PieceMesh], gap_mm: float = 6.0
) -> tuple[np.ndarray, np.ndarray]:
    """Acomoda varias piezas lado a lado sobre Z=0 preservando sus colores por triángulo."""
    if not pieces:
        return np.zeros((0, 3, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint8)
    if len(pieces) == 1:
        return pieces[0].triangles.copy(), pieces[0].tri_color_ids.copy()

    cols = max(1, math.ceil(math.sqrt(len(pieces))))
    placed_tris: list[np.ndarray] = []
    placed_cols: list[np.ndarray] = []
    cur_x = 0.0
    cur_y = 0.0
    row_max_y = 0.0

    for idx, piece in enumerate(pieces):
        sx, sy, _ = piece.size_mm
        if idx > 0 and idx % cols == 0:
            cur_x = 0.0
            cur_y += row_max_y + gap_mm
            row_max_y = 0.0
        t = piece.triangles.copy()
        t[:, :, 0] += cur_x + sx * 0.5
        t[:, :, 1] += cur_y + sy * 0.5
        placed_tris.append(t)
        placed_cols.append(piece.tri_color_ids.copy())
        cur_x += sx + gap_mm
        row_max_y = max(row_max_y, sy)

    combined = np.concatenate(placed_tris, axis=0)
    combined_cols = np.concatenate(placed_cols, axis=0)
    grounded, _ = _center_and_ground(combined)
    return grounded, combined_cols


def _parse_stl_bytes(raw: bytes) -> np.ndarray:
    if len(raw) >= 84:
        tri_count = struct.unpack_from("<I", raw, 80)[0]
        if 84 + tri_count * 50 == len(raw) and tri_count > 0:
            arr = np.frombuffer(raw, dtype=STL_DTYPE, count=tri_count, offset=84)
            return np.ascontiguousarray(arr["v"], dtype=np.float32)

    text = raw.decode("utf-8", errors="ignore")
    coords = re.findall(
        r"vertex\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+"
        r"([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+"
        r"([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)",
        text,
        re.IGNORECASE,
    )
    if not coords:
        raise ValueError("No valid triangles were found in this STL file.")
    pts = np.array(coords, dtype=np.float32)
    usable = (len(pts) // 3) * 3
    if usable == 0:
        raise ValueError("Incomplete ASCII STL file.")
    return pts[:usable].reshape(-1, 3, 3)


def _clean_piece_name(raw_name: str, fallback_idx: int, lang: str = "en") -> str:
    prefix = "Pieza" if lang == "es" else "Piece"
    name = (raw_name or "").strip()
    if not name:
        return f"{prefix} {fallback_idx}"
    name = re.sub(r"\.(stl|obj|3mf|step|stp)$", "", name, flags=re.IGNORECASE)
    name = name.replace("_", " ").replace("+", " ").strip()
    if len(name) > 28:
        name = name[:26].rstrip() + "…"
    return name or f"{prefix} {fallback_idx}"


def _normalize_hex_color(raw: str) -> str:
    s = (raw or "").strip().lstrip("#")
    if len(s) == 8:
        s = s[:6]
    if len(s) == 6 and all(c in "0123456789abcdefABCDEF" for c in s):
        return "#" + s.upper()
    return "#FF6B9D"


def _extract_project_palette(zf: zipfile.ZipFile) -> list[str]:
    if "Metadata/project_settings.config" not in zf.namelist():
        return []
    try:
        cfg = json.loads(zf.read("Metadata/project_settings.config").decode("utf-8", errors="ignore"))
        cols = cfg.get("filament_colour") or cfg.get("default_filament_colour") or []
        if isinstance(cols, list):
            return [_normalize_hex_color(str(c)) for c in cols if str(c).strip()]
    except Exception:
        pass
    return []


def _extract_model_settings_info(
    zf: zipfile.ZipFile,
) -> tuple[dict[str, str], dict[str, int], dict[tuple[str, str], int]]:
    """
    Extrae nombres de objetos y asignaciones de extrusor (1-based) por objeto y por parte
    desde Metadata/model_settings.config.
    """
    names: dict[str, str] = {}
    obj_ext: dict[str, int] = {}
    part_ext: dict[tuple[str, str], int] = {}

    if "Metadata/model_settings.config" not in zf.namelist():
        return names, obj_ext, part_ext
    try:
        root = ET.fromstring(zf.read("Metadata/model_settings.config"))
        for obj in root.findall(".//object"):
            oid = obj.get("id")
            if not oid:
                continue
            for md in obj.findall("metadata"):
                k = md.get("key")
                v = md.get("value") or ""
                if k == "name" and v:
                    names[oid] = v
                elif k == "extruder" and v.isdigit():
                    obj_ext[oid] = max(1, int(v))
            for part in obj.findall("part"):
                pid = part.get("id")
                if not pid:
                    continue
                for md in part.findall("metadata"):
                    if md.get("key") == "extruder" and (md.get("value") or "").isdigit():
                        part_ext[(oid, pid)] = max(1, int(md.get("value", "1")))
    except Exception:
        pass
    return names, obj_ext, part_ext


def extract_3mf_thumbnail_png(path: pathlib.Path, max_size: int = 320) -> bytes | None:
    """Extrae rápidamente una foto/miniatura PNG de un .3mf de MakerWorld sin leer mallas."""
    try:
        with zipfile.ZipFile(path, "r") as zf:
            return _extract_thumbnail_from_zip(zf, max_size=max_size)
    except Exception:
        return None


def _extract_thumbnail_from_zip(zf: zipfile.ZipFile, max_size: int = 320) -> bytes | None:
    entries = zf.namelist()
    preferred = [
        "Auxiliaries/.thumbnails/thumbnail_3mf.png",
        "Auxiliaries/.thumbnails/thumbnail_middle.png",
        "Metadata/plate_1.png",
        "Metadata/plate_no_light_1.png",
    ]
    candidates: list[str] = [p for p in preferred if p in entries]
    for name in entries:
        low = name.lower()
        if low.startswith("auxiliaries/model pictures/") and low.endswith(
            (".png", ".webp", ".jpg", ".jpeg")
        ):
            candidates.append(name)
        elif low.startswith("metadata/plate_") and low.endswith(".png") and name not in candidates:
            candidates.append(name)

    for cand in candidates:
        try:
            raw = zf.read(cand)
            img = Image.open(io.BytesIO(raw)).convert("RGBA")
            img.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            return buf.getvalue()
        except Exception:
            continue
    return None


def _parse_single_model_xml(raw_bytes: bytes) -> dict[str, dict[str, Any]]:
    """
    Parsea un archivo .model de 3MF devolviendo por object_id:
      verts (V, 3), tris (T, 3), tri_paint_raw (list[str | None] | None), components.
    """
    text = raw_bytes.decode("utf-8", errors="ignore")
    objects: dict[str, dict[str, Any]] = {}

    for m in _OBJ_BLOCK_RE.finditer(text):
        header_attrs = m.group(1)
        body = m.group(2)
        id_m = _ATTR_ID_RE.search(header_attrs)
        if not id_m:
            continue
        oid = id_m.group(1)
        name_m = _ATTR_NAME_RE.search(header_attrs)
        obj_name = name_m.group(1) if name_m else ""

        verts = None
        tris = None
        tri_paint_raw: list[str | None] | None = None
        components: list[dict[str, Any]] = []

        v_start = body.find("<vertices")
        if v_start != -1:
            v_end = body.find("</vertices>", v_start)
            t_start = body.find("<triangles", v_end if v_end != -1 else 0)
            t_end = body.find("</triangles>", t_start) if t_start != -1 else -1

            if v_end != -1 and t_start != -1 and t_end != -1:
                v_block = body[v_start:v_end]
                t_block = body[t_start:t_end]
                v_matches = _VERTEX_RE.findall(v_block)
                has_paint_attr = ('paint_color="' in t_block) or ('mmu_segmentation="' in t_block)

                if v_matches:
                    verts = np.array(v_matches, dtype=np.float32)

                if verts is not None and has_paint_attr:
                    tm = _TRI_PAINT_RE.findall(t_block)
                    if tm:
                        tris = np.array([(a, b, c) for _, a, b, c, _ in tm], dtype=np.int32)
                        paints: list[str | None] = []
                        for pre, _, _, _, post in tm:
                            extra = (pre + " " + post) if pre else post
                            if "paint_color=" in extra or "mmu_segmentation=" in extra:
                                pm = _PAINT_VAL_RE.search(extra)
                                paints.append(pm.group(1) if pm else None)
                            else:
                                paints.append(None)
                        tri_paint_raw = paints
                elif verts is not None:
                    t_matches = _TRI_RE.findall(t_block)
                    if t_matches:
                        tris = np.array(t_matches, dtype=np.int32)

                if verts is None or tris is None:
                    try:
                        frag = ET.fromstring(f"<mesh>{v_block}</vertices>{t_block}</triangles></mesh>")
                        v_list = [
                            (float(el.attrib["x"]), float(el.attrib["y"]), float(el.attrib["z"]))
                            for el in frag.iter()
                            if el.tag.endswith("vertex")
                        ]
                        t_list = []
                        p_list: list[str | None] = []
                        any_p = False
                        for el in frag.iter():
                            if el.tag.endswith("triangle"):
                                t_list.append((int(el.attrib["v1"]), int(el.attrib["v2"]), int(el.attrib["v3"])))
                                pv = el.attrib.get("paint_color") or el.attrib.get("mmu_segmentation")
                                if pv:
                                    any_p = True
                                p_list.append(pv)
                        if v_list and t_list:
                            verts = np.array(v_list, dtype=np.float32)
                            tris = np.array(t_list, dtype=np.int32)
                            tri_paint_raw = p_list if any_p else None
                    except Exception:
                        pass

        if "<components" in body:
            for cm in _COMP_TAG_RE.finditer(body):
                attrs = dict(_ATTR_PAIR_RE.findall(cm.group(1)))
                comp_oid = attrs.get("objectid")
                if not comp_oid:
                    continue
                comp_path = None
                for ak, av in attrs.items():
                    if ak == "path" or ak.endswith(":path"):
                        comp_path = av.lstrip("/")
                        break
                components.append(
                    {
                        "objectid": comp_oid,
                        "path": comp_path,
                        "transform": _parse_3mf_transform(attrs.get("transform")),
                    }
                )

        objects[oid] = {
            "name": obj_name,
            "verts": verts,
            "tris": tris,
            "tri_paint_raw": tri_paint_raw,
            "components": components,
        }

    return objects


def _parse_3mf_file(path: pathlib.Path, lang: str = "en") -> LoadedModel:
    with zipfile.ZipFile(path, "r") as zf:
        entries_map = {name.lstrip("/"): name for name in zf.namelist()}
        main_key = None
        for cand in ("3D/3dmodel.model", "3d/3dmodel.model"):
            if cand in entries_map:
                main_key = entries_map[cand]
                break
        if not main_key:
            model_files = [n for n in zf.namelist() if n.lower().endswith(".model")]
            if not model_files:
                raise ValueError(
                    "El archivo .3mf no contiene ningún modelo 3D."
                    if lang == "es"
                    else "This .3mf file does not contain any 3D model."
                )
            main_key = model_files[0]

        thumb_png = _extract_thumbnail_from_zip(zf, max_size=360)
        palette_hex = _extract_project_palette(zf)
        settings_names, obj_ext_map, part_ext_map = _extract_model_settings_info(zf)

        parsed_models_cache: dict[str, dict[str, dict[str, Any]]] = {}

        def get_model_objects(model_rel_path: str) -> dict[str, dict[str, Any]]:
            norm = model_rel_path.lstrip("/")
            if norm not in parsed_models_cache:
                real_name = entries_map.get(norm)
                if real_name is None:
                    low = norm.lower()
                    for k, v in entries_map.items():
                        if k.lower() == low:
                            real_name = v
                            break
                if real_name is None:
                    parsed_models_cache[norm] = {}
                else:
                    parsed_models_cache[norm] = _parse_single_model_xml(zf.read(real_name))
            return parsed_models_cache[norm]

        main_bytes = zf.read(main_key)
        main_norm = main_key.lstrip("/")
        parsed_models_cache[main_norm] = _parse_single_model_xml(main_bytes)

        def collect_triangles_and_colors(
            model_path: str,
            object_id: str,
            parent_mat: np.ndarray,
            default_ext: int = 1,
            root_obj_id: str = "",
            depth: int = 0,
        ) -> tuple[list[np.ndarray], list[np.ndarray]]:
            if depth > 16:
                return [], []
            objs = get_model_objects(model_path)
            obj = objs.get(object_id)
            if not obj:
                return [], []

            cur_ext = default_ext
            if depth == 0 and object_id in obj_ext_map:
                cur_ext = obj_ext_map[object_id]
            elif root_obj_id and (root_obj_id, object_id) in part_ext_map:
                cur_ext = part_ext_map[(root_obj_id, object_id)]

            tri_chunks: list[np.ndarray] = []
            col_chunks: list[np.ndarray] = []

            verts = obj.get("verts")
            tris = obj.get("tris")
            paint_raw = obj.get("tri_paint_raw")

            if verts is not None and tris is not None and len(tris) > 0:
                valid_mask = (
                    (tris[:, 0] >= 0)
                    & (tris[:, 0] < len(verts))
                    & (tris[:, 1] >= 0)
                    & (tris[:, 1] < len(verts))
                    & (tris[:, 2] >= 0)
                    & (tris[:, 2] < len(verts))
                )
                tris_valid = tris[valid_mask]
                if len(tris_valid) > 0:
                    transformed = _apply_row_transform(verts, parent_mat)
                    if np.linalg.det(parent_mat[:3, :3]) < 0:
                        tris_valid = tris_valid[:, [0, 2, 1]]
                    tri_chunks.append(transformed[tris_valid])

                    if paint_raw is not None:
                        valid_indices = np.flatnonzero(valid_mask)
                        c_arr = np.empty(len(valid_indices), dtype=np.uint8)
                        for out_i, src_i in enumerate(valid_indices):
                            pv = paint_raw[src_i]
                            c_arr[out_i] = decode_paint_color(pv, cur_ext) if pv else cur_ext
                        col_chunks.append(c_arr)
                    else:
                        col_chunks.append(np.full(len(tris_valid), cur_ext, dtype=np.uint8))

            for comp in obj.get("components", []):
                combined_mat = comp["transform"] @ parent_mat
                target_path = comp["path"] or model_path
                comp_ext = part_ext_map.get((root_obj_id or object_id, comp["objectid"]), cur_ext)
                sub_t, sub_c = collect_triangles_and_colors(
                    target_path,
                    comp["objectid"],
                    combined_mat,
                    default_ext=comp_ext,
                    root_obj_id=root_obj_id or object_id,
                    depth=depth + 1,
                )
                tri_chunks.extend(sub_t)
                col_chunks.extend(sub_c)

            return tri_chunks, col_chunks

        main_text = main_bytes.decode("utf-8", errors="ignore")
        build_start = main_text.find("<build")
        build_end = main_text.find("</build>", build_start) if build_start != -1 else -1
        build_items: list[dict[str, str]] = []
        if build_start != -1 and build_end != -1:
            build_block = main_text[build_start:build_end]
            for im in re.finditer(r"<item\b([^>]*)/?>", build_block, re.IGNORECASE):
                attrs = dict(_ATTR_PAIR_RE.findall(im.group(1)))
                if attrs.get("objectid") and attrs.get("printable", "1") != "0":
                    build_items.append(attrs)

        pieces: list[PieceMesh] = []
        all_used_slots: set[int] = set()

        def _append_piece(
            oid: str,
            raw_name: str,
            t_chunks: list[np.ndarray],
            c_chunks: list[np.ndarray],
            idx_num: int,
        ) -> None:
            if not t_chunks:
                return
            all_tris = np.concatenate(t_chunks, axis=0)
            all_cols = np.concatenate(c_chunks, axis=0)
            grounded, size = _center_and_ground(all_tris)
            if max(size) < 0.1:
                return
            used = sorted({int(x) for x in np.unique(all_cols)})
            all_used_slots.update(used)
            pieces.append(
                PieceMesh(
                    piece_id=f"piece_{idx_num}",
                    name=_clean_piece_name(raw_name, idx_num, lang),
                    triangles=grounded,
                    tri_color_ids=all_cols,
                    size_mm=size,
                    triangle_count=int(len(grounded)),
                    used_slots=used,
                )
            )

        if not build_items:
            for oid in parsed_models_cache[main_norm]:
                t_chunks, c_chunks = collect_triangles_and_colors(
                    main_norm, oid, _identity_4x4(), default_ext=obj_ext_map.get(oid, 1), root_obj_id=oid
                )
                raw_name = settings_names.get(oid) or parsed_models_cache[main_norm][oid].get("name", "")
                _append_piece(oid, raw_name, t_chunks, c_chunks, len(pieces) + 1)
        else:
            for item in build_items:
                oid = item["objectid"]
                item_mat = _parse_3mf_transform(item.get("transform"))
                item_path = main_norm
                for ak, av in item.items():
                    if ak == "path" or ak.endswith(":path"):
                        item_path = av.lstrip("/")
                        break
                t_chunks, c_chunks = collect_triangles_and_colors(
                    item_path, oid, item_mat, default_ext=obj_ext_map.get(oid, 1), root_obj_id=oid
                )
                raw_name = settings_names.get(oid) or parsed_models_cache[main_norm].get(oid, {}).get("name", "")
                _append_piece(oid, raw_name, t_chunks, c_chunks, len(pieces) + 1)

    if not pieces:
        raise ValueError(
            "No se encontró ninguna figura 3D válida dentro del archivo .3mf."
            if lang == "es"
            else "No valid 3D toy was found inside this .3mf file."
        )

    is_multicolor = len(all_used_slots) > 1
    max_slot = max(all_used_slots) if all_used_slots else 1
    # Garantizar suficientes colores en palette_hex para todos los slots usados
    while len(palette_hex) < max_slot:
        palette_hex.append(DEFAULT_MULTICOLOR_PALETTE[len(palette_hex) % len(DEFAULT_MULTICOLOR_PALETTE)])

    return LoadedModel(
        source_path=str(path),
        display_name=_clean_piece_name(path.stem, 1, lang),
        file_ext=".3mf",
        pieces=pieces,
        thumbnail_png=thumb_png,
        palette_hex=palette_hex[: max(max_slot, len(palette_hex))] if is_multicolor else palette_hex[:1],
        is_multicolor=is_multicolor,
    )


def load_model_file(path: pathlib.Path, lang: str = "en") -> LoadedModel:
    """Carga un archivo .3mf o .stl y devuelve todas sus piezas listas sobre Z=0."""
    ext = path.suffix.lower()
    if ext == ".3mf":
        return _parse_3mf_file(path, lang=lang)
    if ext == ".stl":
        tris = _parse_stl_bytes(path.read_bytes())
        grounded, size = _center_and_ground(tris)
        cols = np.ones(len(grounded), dtype=np.uint8)
        piece = PieceMesh(
            piece_id="piece_1",
            name=_clean_piece_name(path.stem, 1, lang),
            triangles=grounded,
            tri_color_ids=cols,
            size_mm=size,
            triangle_count=int(len(grounded)),
            used_slots=[1],
        )
        return LoadedModel(
            source_path=str(path),
            display_name=_clean_piece_name(path.stem, 1, lang),
            file_ext=".stl",
            pieces=[piece],
            thumbnail_png=None,
            palette_hex=[],
            is_multicolor=False,
        )
    raise ValueError(
        f"Formato no soportado ({ext}). Usa archivos .3mf de MakerWorld o .stl."
        if lang == "es"
        else f"Unsupported file type ({ext}). Please use MakerWorld .3mf or .stl files."
    )


def _rot_x(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, s], [0.0, -s, c]], dtype=np.float64)


def _rot_y(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[c, 0.0, -s], [0.0, 1.0, 0.0], [s, 0.0, c]], dtype=np.float64)


def _rot_z(deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return np.array([[c, s, 0.0], [-s, c, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64)


def tile_color_ids(
    tri_color_ids: np.ndarray | None, single_count: int, copies: int = 1
) -> np.ndarray:
    """Repite el arreglo de colores por triángulo para `copies` copias."""
    c = max(1, min(4, int(copies or 1)))
    if tri_color_ids is None or len(tri_color_ids) != single_count:
        base = np.ones(single_count, dtype=np.uint8)
    else:
        base = np.asarray(tri_color_ids, dtype=np.uint8)
    if c == 1:
        return base
    return np.tile(base, c)


def transform_for_printer(
    triangles: np.ndarray,
    printer_id: str,
    scale_pct: float = 100.0,
    rot_z_deg: int = 0,
    flip_step: int = 0,
    tri_color_ids: np.ndarray | None = None,
    copies: int = 1,
) -> tuple[np.ndarray, dict[str, Any]]:
    """
    Aplica rotación, multiplicador de copias (1..4) con acomodo óptimo automático,
    escala uniforme y límite seguro para que jamás salga de la cama de la impresora.
    """
    bed_info = PRINTER_BEDS.get(printer_id, PRINTER_BEDS["polaroid"])
    safe_x, safe_y, safe_z = bed_info["safe_mm"]
    copies_n = max(1, min(4, int(copies or 1)))
    gap_mm = 5.0
    single_triangle_count = int(len(triangles))

    rx_deg, ry_deg = FLIP_ORIENTATIONS[int(flip_step) % len(FLIP_ORIENTATIONS)]
    rz_deg = float(int(rot_z_deg) % 360)
    rot_mat = _rot_x(rx_deg) @ _rot_y(ry_deg) @ _rot_z(rz_deg)

    pts = triangles.reshape(-1, 3).astype(np.float64)
    if rx_deg != 0.0 or ry_deg != 0.0 or rz_deg != 0.0:
        pts = pts @ rot_mat

    mn = pts.min(axis=0)
    mx = pts.max(axis=0)
    base_size = mx - mn
    bx = max(float(base_size[0]), 0.1)
    by = max(float(base_size[1]), 0.1)
    bz = max(float(base_size[2]), 0.1)

    if copies_n == 1:
        grid_candidates = [(1, 1)]
    elif copies_n == 2:
        grid_candidates = [(2, 1), (1, 2)]
    elif copies_n == 3:
        grid_candidates = [(2, 2), (3, 1), (1, 3)]
    else:
        grid_candidates = [(2, 2), (4, 1), (1, 4)]

    best_nx, best_ny = grid_candidates[0]
    best_s_cand = -1.0
    for nx, ny in grid_candidates:
        avail_x = max(10.0, safe_x - (nx - 1) * gap_mm)
        avail_y = max(10.0, safe_y - (ny - 1) * gap_mm)
        s_cand = min(avail_x / (nx * bx), avail_y / (ny * by), safe_z / bz)
        if s_cand > best_s_cand:
            best_s_cand = s_cand
            best_nx, best_ny = nx, ny

    max_safe_scale = max(0.05, best_s_cand)
    max_safe_pct = max(10.0, round(max_safe_scale * 100.0, 1))

    requested_pct = max(20.0, float(scale_pct))
    clamped = False
    applied_pct = requested_pct
    if applied_pct > max_safe_pct:
        applied_pct = max_safe_pct
        clamped = True

    factor = applied_pct / 100.0
    center_xy = np.array([(mn[0] + mx[0]) * 0.5, (mn[1] + mx[1]) * 0.5, mn[2]], dtype=np.float64)
    pts = (pts - center_xy) * factor

    new_mn = pts.min(axis=0)
    new_mx = pts.max(axis=0)
    pts[:, 2] -= new_mn[2]
    single_tris = pts.reshape(-1, 3, 3).astype(np.float32)
    single_size = new_mx - new_mn
    sx = float(single_size[0])
    sy = float(single_size[1])

    if copies_n == 1:
        out_tris = single_tris
        final_size = single_size
    else:
        used_rows = math.ceil(copies_n / best_nx)
        placed: list[np.ndarray] = []
        for idx in range(copies_n):
            r = idx // best_nx
            c = idx % best_nx
            row_count = min(best_nx, copies_n - r * best_nx)
            x_off = (c - (row_count - 1) * 0.5) * (sx + gap_mm)
            y_off = (r - (used_rows - 1) * 0.5) * (sy + gap_mm)
            cp = single_tris.copy()
            cp[:, :, 0] += x_off
            cp[:, :, 1] += y_off
            placed.append(cp)
        combined = np.concatenate(placed, axis=0)
        out_tris, grounded_size = _center_and_ground(combined)
        final_size = np.array(grounded_size, dtype=np.float64)

    used_slots = (
        sorted({int(x) for x in np.unique(tri_color_ids)})
        if tri_color_ids is not None and len(tri_color_ids) == single_triangle_count
        else [1]
    )

    meta = {
        "printer_id": printer_id,
        "bed_mm": list(bed_info["bed_mm"]),
        "safe_mm": list(bed_info["safe_mm"]),
        "base_size_mm": [round(bx, 1), round(by, 1), round(bz, 1)],
        "size_mm": [round(float(final_size[0]), 1), round(float(final_size[1]), 1), round(float(final_size[2]), 1)],
        "size_cm": [round(float(final_size[0]) / 10.0, 1), round(float(final_size[1]) / 10.0, 1), round(float(final_size[2]) / 10.0, 1)],
        "requested_scale_pct": round(requested_pct, 1),
        "applied_scale_pct": round(applied_pct, 1),
        "max_safe_scale_pct": max_safe_pct,
        "clamped_to_bed": clamped,
        "rot_z_deg": int(rz_deg),
        "flip_step": int(flip_step) % len(FLIP_ORIENTATIONS),
        "copies": copies_n,
        "single_triangle_count": single_triangle_count,
        "triangle_count": int(len(out_tris)),
        "used_slots": used_slots,
    }
    return out_tris, meta


def write_binary_stl(
    triangles: np.ndarray,
    output_path: pathlib.Path,
    tri_color_ids: np.ndarray | None = None,
) -> pathlib.Path:
    """
    Exporta triángulos (T, 3, 3) float32 a STL binario de alta velocidad.
    Si se pasa `tri_color_ids`, guarda el índice de color (1..16) en el campo `attr` (uint16).
    """
    tris = np.ascontiguousarray(triangles, dtype=np.float32)
    count = int(len(tris))
    if count == 0:
        raise ValueError("Cannot export an empty STL.")

    v0 = tris[:, 0, :]
    v1 = tris[:, 1, :]
    v2 = tris[:, 2, :]
    normals = np.cross(v1 - v0, v2 - v0)
    lens = np.linalg.norm(normals, axis=1, keepdims=True)
    lens = np.where(lens > 1e-12, lens, 1.0)
    normals = (normals / lens).astype(np.float32)

    rec = np.zeros(count, dtype=STL_DTYPE)
    rec["normal"] = normals
    rec["v"] = tris
    if tri_color_ids is not None and len(tri_color_ids) == count:
        rec["attr"] = np.asarray(tri_color_ids, dtype=np.uint16)
    else:
        rec["attr"] = 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    header = b"MiaSlicer Binary STL".ljust(80, b"\x00")
    with output_path.open("wb") as fh:
        fh.write(header)
        fh.write(struct.pack("<I", count))
        fh.write(rec.tobytes())
    return output_path

"""
MiaSlicer — Servidor local ASGI + Lanzador en ventana de app de escritorio.

Usa únicamente dependencias ya instaladas en Python 3.12 (uvicorn, httpx, numpy, PIL)
sin requerir instalaciones extra.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import mimetypes
import os
import pathlib
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from typing import Any

import httpx
import uvicorn

from core.advanced_makers import create_advanced_model
from core.cad_engine import (
    CAD_TEMPLATES,
    METRIC_SPECS,
    build_cad_model,
    build_cad_model_from_exact_mesh,
    delete_cad_project,
    list_cad_projects,
    load_cad_project,
    save_cad_project,
)
from core.solidcraft_host import (
    SOLIDCRAFT_PROJECTS_DIR,
    SOLIDCRAFT_WEB_DIR,
    decode_base64_payload,
    delete_solidcraft_project,
    get_solidcraft_status,
    list_solidcraft_projects,
    load_solidcraft_export_bytes,
    load_solidcraft_mesh_bodies,
    load_solidcraft_project,
    save_solidcraft_project,
    start_solidcraft_install,
)
from core.advanced_slicer import (
    analyze_model_orientation,
    apply_orientation_to_model,
    build_smart_plate,
    split_model_with_pegs,
)
from core.creative_makers import CREATIONS_DIR, create_studio_model
from core.keychain_maker import KEYCHAINS_DIR, create_keychain_model
from core.workshop_pro import (
    delete_spool,
    estimate_cost_and_warnings,
    fetch_camera_snapshot,
    load_workshop_pro,
    record_print_filament_usage,
    send_telegram_alert,
    update_pro_settings,
    upsert_spool,
)
from core.mesh_loader import (
    PRINTER_BEDS,
    LoadedModel,
    load_model_file,
    tile_color_ids,
    transform_for_printer,
    write_binary_stl,
)
from core.printer_client import (
    THUMBS_CACHE_DIR,
    control_printer_job,
    copy_to_usb,
    discover_printers_on_lan,
    fetch_printer_job_thumb,
    get_polaroid_status,
    get_snapmaker_status,
    list_printer_saved_files,
    list_usb_drives,
    maybe_autodiscover_printers,
    reprint_saved_file,
    reveal_in_explorer,
    scan_recent_models,
    send_gcode_wifi,
)
from core.qr_maker import generate_qr_svg, get_lan_ipv4
from core.slicer_engine import (
    MATERIAL_PRESETS,
    READY_DIR,
    WORKSPACE_DIR,
    find_orca_exe,
    slice_loaded_model,
)
from core.toy_box import (
    TOY_BOX_THUMBS_DIR,
    delete_toy_box_item,
    get_toy_box_state,
    mark_toy_printed,
    record_sliced_toy,
)
from scripts.build_profiles import ensure_profiles

ROOT_DIR = pathlib.Path(__file__).resolve().parent
STATIC_DIR = ROOT_DIR / "static"
CONFIG_PATH = ROOT_DIR / "config.json"
UPLOADS_DIR = WORKSPACE_DIR / "uploads"
PREVIEW_STL_PATH = WORKSPACE_DIR / "preview.stl"
CAD_PREVIEW_STL_PATH = WORKSPACE_DIR / "cad_preview.stl"
APP_VERSION = "2.12"


def _compute_backend_fingerprint() -> str:
    """Huella corta del código backend cargado en memoria para detectar actualizaciones."""
    h = hashlib.sha1()
    files = [ROOT_DIR / "app.py"] + sorted((ROOT_DIR / "core").glob("*.py"))
    for fp in files:
        try:
            h.update(fp.name.encode("utf-8"))
            h.update(fp.read_bytes())
        except Exception:
            pass
    return f"{APP_VERSION}-{h.hexdigest()[:8]}"


APP_BUILD = _compute_backend_fingerprint()

DEFAULT_CONFIG: dict[str, Any] = {
    "language": "en",
    "default_printer": "polaroid",
    "long_print_warn_hours": 3.0,
    "polaroid": {
        "url": "http://192.168.1.44:5000",
        "api_key": "playsmart",
    },
    "snapmaker_u1": {
        "url": "http://192.168.1.119:7125",
        "api_key": "",
    },
    "polaroid_spool_color": "#FF6B9D",
    "u1_custom_spools": ["#E72F1D", "#8C9099", "#FFFFFF", "#E65100"],
    "material_preset": "pla",
    "u1_bed_temp": 60,
    "u1_nozzle_temp": 215,
    "polaroid_bed_temp": 55,
    "polaroid_nozzle_temp": 200,
    "allow_lan": True,
    "watch_folders": [
        r"%USERPROFILE%\Downloads",
    ],
    "orca_exe": r"C:\Program Files\OrcaSlicer\orca-slicer.exe",
    "port": 8420,
}

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".wasm": "application/wasm",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".stl": "application/octet-stream",
    ".3mf": "model/3mf",
}


class AppState:
    def __init__(self) -> None:
        self.model: LoadedModel | None = None
        self.preview_version: int = 0
        self.last_slice: dict[str, Any] | None = None
        self.active_port: int = 8420
        self.lan_enabled: bool = True
        self.lock = threading.Lock()


STATE = AppState()


def load_config() -> dict[str, Any]:
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if CONFIG_PATH.exists():
        try:
            saved = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            for k, v in saved.items():
                if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                    cfg[k].update(v)
                else:
                    cfg[k] = v
        except Exception:
            pass
    return cfg


def save_config(new_cfg: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config()
    if new_cfg.get("language") in ("en", "es"):
        cfg["language"] = new_cfg["language"]
    if "default_printer" in new_cfg and new_cfg["default_printer"] in ("polaroid", "snapmaker_u1"):
        cfg["default_printer"] = new_cfg["default_printer"]
    if isinstance(new_cfg.get("polaroid"), dict):
        cfg["polaroid"]["url"] = str(new_cfg["polaroid"].get("url", "")).strip()
        cfg["polaroid"]["api_key"] = str(new_cfg["polaroid"].get("api_key", "")).strip()
    if isinstance(new_cfg.get("snapmaker_u1"), dict):
        cfg["snapmaker_u1"]["url"] = str(new_cfg["snapmaker_u1"].get("url", "")).strip()
        cfg["snapmaker_u1"]["api_key"] = str(new_cfg["snapmaker_u1"].get("api_key", "")).strip()
    if isinstance(new_cfg.get("watch_folders"), list):
        cfg["watch_folders"] = [str(f).strip() for f in new_cfg["watch_folders"] if str(f).strip()]
    if isinstance(new_cfg.get("polaroid_spool_color"), str) and new_cfg["polaroid_spool_color"].strip().startswith("#"):
        cfg["polaroid_spool_color"] = new_cfg["polaroid_spool_color"].strip().upper()
    if isinstance(new_cfg.get("u1_custom_spools"), list) and len(new_cfg["u1_custom_spools"]) == 4:
        cfg["u1_custom_spools"] = [str(c).strip().upper() for c in new_cfg["u1_custom_spools"]]
    if "long_print_warn_hours" in new_cfg:
        try:
            wh = float(new_cfg["long_print_warn_hours"])
            cfg["long_print_warn_hours"] = round(max(0.0, min(48.0, wh)), 1)
        except (TypeError, ValueError):
            pass
    if new_cfg.get("material_preset") in ("pla", "pla_silk", "petg", "custom"):
        cfg["material_preset"] = new_cfg["material_preset"]
    for tkey, lo, hi in (
        ("u1_bed_temp", 25, 105),
        ("u1_nozzle_temp", 175, 270),
        ("polaroid_bed_temp", 25, 90),
        ("polaroid_nozzle_temp", 175, 250),
    ):
        if tkey in new_cfg:
            try:
                cfg[tkey] = max(lo, min(hi, int(round(float(new_cfg[tkey])))))
            except (TypeError, ValueError):
                pass
    if "allow_lan" in new_cfg:
        cfg["allow_lan"] = bool(new_cfg["allow_lan"])
    if isinstance(new_cfg.get("orca_exe"), str) and new_cfg["orca_exe"].strip():
        cfg["orca_exe"] = new_cfg["orca_exe"].strip()
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    return cfg


def _resolve_lang(
    explicit: str | None = None,
    query_params: dict[str, list[str]] | None = None,
    cfg: dict[str, Any] | None = None,
) -> str:
    if explicit in ("en", "es"):
        return explicit
    if query_params and "lang" in query_params:
        qval = query_params["lang"][0]
        if qval in ("en", "es"):
            return qval
    c = cfg if cfg is not None else load_config()
    val = c.get("language", "en")
    return val if val in ("en", "es") else "en"


def _serialize_model_summary(
    model: LoadedModel,
    piece_id: str,
    printer_id: str,
    scale_pct: float = 100.0,
    rot_z_deg: int = 0,
    flip_step: int = 0,
    copies: int = 1,
    lang: str = "en",
) -> dict[str, Any]:
    raw_tris, raw_cols, _ = model.get_piece_triangles(piece_id, lang=lang)
    transformed_tris, meta = transform_for_printer(
        raw_tris,
        printer_id=printer_id,
        scale_pct=scale_pct,
        rot_z_deg=rot_z_deg,
        flip_step=flip_step,
        tri_color_ids=raw_cols,
        copies=copies,
    )
    tiled_cols = tile_color_ids(raw_cols, len(raw_tris), meta["copies"])
    WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
    write_binary_stl(transformed_tris, PREVIEW_STL_PATH, tri_color_ids=tiled_cols)
    STATE.preview_version += 1

    pieces_info = [
        {
            "piece_id": p.piece_id,
            "name": p.name,
            "size_cm": [round(x / 10.0, 1) for x in p.size_mm],
            "size_mm": [round(x, 1) for x in p.size_mm],
            "triangle_count": p.triangle_count,
            "used_slots": p.used_slots,
        }
        for p in model.pieces
    ]
    if len(model.pieces) > 1:
        all_name = (
            f"Todas juntas ({len(model.pieces)} piezas)"
            if lang == "es"
            else f"All together ({len(model.pieces)} pieces)"
        )
        all_slots = sorted({s for p in model.pieces for s in p.used_slots})
        pieces_info.append(
            {
                "piece_id": "all",
                "name": all_name,
                "size_cm": None,
                "size_mm": None,
                "triangle_count": sum(p.triangle_count for p in model.pieces),
                "used_slots": all_slots,
            }
        )

    return {
        "ok": True,
        "source_path": model.source_path,
        "display_name": model.display_name,
        "file_ext": model.file_ext,
        "is_multicolor": model.is_multicolor,
        "is_keychain": bool(model.is_keychain),
        "creator_kind": str(getattr(model, "creator_kind", "") or ("keychain" if model.is_keychain else "")),
        "palette_hex": model.palette_hex,
        "has_thumbnail": model.thumbnail_png is not None,
        "thumbnail_url": f"/api/model-thumb?v={STATE.preview_version}" if model.thumbnail_png else None,
        "piece_id": piece_id,
        "pieces": pieces_info,
        "transform": meta,
        "preview_url": f"/api/preview.stl?v={STATE.preview_version}",
    }


async def _read_body(receive) -> bytes:
    chunks: list[bytes] = []
    while True:
        msg = await receive()
        body = msg.get("body", b"")
        if body:
            chunks.append(body)
        if not msg.get("more_body", False):
            break
    return b"".join(chunks)


async def _send_bytes(
    send,
    status: int,
    data: bytes,
    content_type: str,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
) -> None:
    headers = [
        (b"content-type", content_type.encode("ascii")),
        (b"content-length", str(len(data)).encode("ascii")),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": data})


async def _send_json(send, status: int, payload: Any) -> None:
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    await _send_bytes(
        send,
        status,
        raw,
        "application/json; charset=utf-8",
        [(b"cache-control", b"no-store")],
    )


def _parse_multipart_single_file(content_type: str, body: bytes) -> tuple[str, bytes, dict[str, str]]:
    """Parser ligero y seguro de multipart/form-data sin dependencias externas."""
    m = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', content_type, re.IGNORECASE)
    if not m:
        raise ValueError("Falta el delimitador boundary en la subida de archivo.")
    boundary = (m.group(1) or m.group(2)).encode("latin-1")
    delim = b"--" + boundary
    parts = body.split(delim)

    filename = ""
    file_bytes = b""
    fields: dict[str, str] = {}

    for part in parts[1:]:
        if part.startswith(b"--"):
            break
        if part.startswith(b"\r\n"):
            part = part[2:]
        if part.endswith(b"\r\n"):
            part = part[:-2]
        sep = part.find(b"\r\n\r\n")
        if sep == -1:
            continue
        hdr_text = part[:sep].decode("utf-8", errors="replace")
        payload = part[sep + 4 :]

        nm = re.search(r'name="([^"]+)"', hdr_text)
        fnm = re.search(r'filename="([^"]*)"', hdr_text)
        field_name = nm.group(1) if nm else ""
        if fnm and fnm.group(1):
            filename = pathlib.Path(fnm.group(1)).name
            file_bytes = payload
        elif field_name:
            fields[field_name] = payload.decode("utf-8", errors="replace")

    if not filename or not file_bytes:
        raise ValueError("No se recibió ningún archivo 3D (.3mf o .stl).")
    return filename, file_bytes, fields


def _serve_file_bytes(file_path: pathlib.Path) -> tuple[bytes, str]:
    ext = file_path.suffix.lower()
    ctype = MIME_MAP.get(ext) or mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
    return file_path.read_bytes(), ctype


async def _send_file_stream(
    send,
    file_path: pathlib.Path,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
    *,
    head_only: bool = False,
    chunk_size: int = 1024 * 1024,
) -> None:
    ext = file_path.suffix.lower()
    ctype = MIME_MAP.get(ext) or mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
    size = file_path.stat().st_size
    headers = [
        (b"content-type", ctype.encode("ascii")),
        (b"content-length", str(size).encode("ascii")),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    await send({"type": "http.response.start", "status": 200, "headers": headers})
    if head_only:
        await send({"type": "http.response.body", "body": b"", "more_body": False})
        return
    with file_path.open("rb") as fh:
        while True:
            chunk = fh.read(chunk_size)
            if not chunk:
                await send({"type": "http.response.body", "body": b"", "more_body": False})
                break
            more = fh.tell() < size
            await send({"type": "http.response.body", "body": chunk, "more_body": more})
            if not more:
                break


async def asgi_app(scope: dict[str, Any], receive, send) -> None:
    if scope["type"] == "lifespan":
        while True:
            msg = await receive()
            if msg["type"] == "lifespan.startup":
                ensure_profiles()
                WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
                UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
                KEYCHAINS_DIR.mkdir(parents=True, exist_ok=True)
                CREATIONS_DIR.mkdir(parents=True, exist_ok=True)
                TOY_BOX_THUMBS_DIR.mkdir(parents=True, exist_ok=True)
                READY_DIR.mkdir(parents=True, exist_ok=True)
                SOLIDCRAFT_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
                await send({"type": "lifespan.startup.complete"})
            elif msg["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
        return

    if scope["type"] != "http":
        return

    method = scope["method"].upper()
    path = urllib.parse.unquote(scope["path"])
    query_params = urllib.parse.parse_qs(scope.get("query_string", b"").decode("utf-8", errors="ignore"))
    headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}

    try:
        # ---- Archivos estáticos e interfaz ----
        if method == "GET" and path == "/":
            index_file = STATIC_DIR / "index.html"
            await _send_bytes(
                send,
                200,
                index_file.read_bytes(),
                "text/html; charset=utf-8",
                [(b"cache-control", b"no-cache")],
            )
            return

        if method == "GET" and path == "/favicon.ico":
            ico_file = STATIC_DIR / "icon.ico"
            if not ico_file.is_file():
                await _send_json(send, 404, {"error": "Icon not found"})
                return
            await _send_bytes(
                send,
                200,
                ico_file.read_bytes(),
                "image/x-icon",
                [(b"cache-control", b"no-cache")],
            )
            return

        if method == "GET" and path.startswith("/static/"):
            rel = path[len("/static/") :]
            target = (STATIC_DIR / rel).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
                await _send_json(send, 404, {"error": "Recurso no encontrado"})
                return
            data, ctype = _serve_file_bytes(target)
            await _send_bytes(send, 200, data, ctype, [(b"cache-control", b"no-cache")])
            return

        # ---- SolidCraft WebAssembly CAD local mount (/solidcraft/*) ----
        if method in ("GET", "HEAD") and path == "/solidcraft":
            qs_raw = scope.get("query_string", b"").decode("utf-8", errors="ignore")
            loc = "/solidcraft/" + (f"?{qs_raw}" if qs_raw else "")
            await send(
                {
                    "type": "http.response.start",
                    "status": 302,
                    "headers": [(b"location", loc.encode("ascii"))],
                }
            )
            await send({"type": "http.response.body", "body": b""})
            return

        if method in ("GET", "HEAD") and path.startswith("/solidcraft/"):
            rel = path[len("/solidcraft/") :] or "index.html"
            sc_root = SOLIDCRAFT_WEB_DIR.resolve()
            target = (SOLIDCRAFT_WEB_DIR / rel).resolve()
            if not str(target).startswith(str(sc_root)) or not target.is_file():
                await _send_json(send, 404, {"error": "SolidCraft asset not found"})
                return
            name_low = target.name.lower()
            ext_low = target.suffix.lower()
            is_immutable = (
                ext_low in (".wasm", ".ttf", ".otf", ".woff2", ".png", ".svg")
                or (name_low.startswith("solidcraft-web-") and ext_low == ".js")
                or (name_low.startswith("loading-") and ext_low == ".css")
            )
            cache_hdr = (
                b"public, max-age=31536000, immutable"
                if is_immutable
                else b"no-cache"
            )
            await _send_file_stream(
                send,
                target,
                [(b"cache-control", cache_hdr)],
                head_only=(method == "HEAD"),
            )
            return

        if method == "GET" and path.startswith("/api/thumb/"):
            safe_name = pathlib.Path(path[len("/api/thumb/") :]).name
            tf = THUMBS_CACHE_DIR / safe_name
            if not tf.is_file():
                await _send_json(send, 404, {"error": "Miniatura no encontrada"})
                return
            await _send_bytes(
                send,
                200,
                tf.read_bytes(),
                "image/png",
                [(b"cache-control", b"public, max-age=86400")],
            )
            return

        if method == "GET" and path == "/api/model-thumb":
            if STATE.model is None or not STATE.model.thumbnail_png:
                await _send_json(send, 404, {"error": "Sin foto de modelo"})
                return
            await _send_bytes(
                send,
                200,
                STATE.model.thumbnail_png,
                "image/png",
                [(b"cache-control", b"no-store")],
            )
            return

        if method == "GET" and path == "/api/preview.stl":
            if not PREVIEW_STL_PATH.is_file():
                await _send_json(send, 404, {"error": "Todavía no hay ningún modelo cargado."})
                return
            await _send_bytes(
                send,
                200,
                PREVIEW_STL_PATH.read_bytes(),
                "application/octet-stream",
                [(b"cache-control", b"no-store")],
            )
            return

        # ---- API de Configuración y Descubrimiento ----
        if method == "GET" and path == "/api/lan-qr":
            lan_ip = await asyncio.to_thread(get_lan_ipv4)
            port = STATE.active_port or int(load_config().get("port", 8420))
            lan_url = f"http://{lan_ip}:{port}"
            qr_svg = generate_qr_svg(lan_url)
            await _send_json(
                send,
                200,
                {
                    "ok": True,
                    "ip": lan_ip,
                    "port": port,
                    "url": lan_url,
                    "lan_enabled": STATE.lan_enabled,
                    "qr_svg": qr_svg,
                },
            )
            return

        if method == "POST" and path == "/api/shutdown":
            client_host = (scope.get("client") or ("", 0))[0]
            if client_host in ("127.0.0.1", "::1", "localhost"):
                await _send_json(send, 200, {"ok": True, "restarting": True})
                threading.Timer(0.15, lambda: os._exit(0)).start()
                return
            await _send_json(send, 403, {"error": "Local shutdown only"})
            return

        if method == "GET" and path == "/api/config":
            cfg = load_config()
            lang = _resolve_lang(None, query_params, cfg)
            await _send_json(
                send,
                200,
                {
                    "app": "MiaSlicer",
                    "version": APP_VERSION,
                    "build": APP_BUILD,
                    "config": cfg,
                    "beds": PRINTER_BEDS,
                    "material_presets": MATERIAL_PRESETS,
                    "usb_drives": await asyncio.to_thread(list_usb_drives, lang),
                },
            )
            return

        if method == "POST" and path == "/api/config":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = save_config(payload)
            await _send_json(send, 200, {"ok": True, "config": cfg})
            return

        if method == "GET" and path == "/api/recent-files":
            cfg = load_config()
            lang = _resolve_lang(None, query_params, cfg)
            files = await asyncio.to_thread(scan_recent_models, cfg.get("watch_folders", []), 10, lang)
            await _send_json(send, 200, {"ok": True, "files": files, "lang": lang})
            return

        if method == "GET" and path == "/api/printers/status":
            cfg = load_config()
            lang = _resolve_lang(None, query_params, cfg)
            p_cfg = cfg.get("polaroid", {})
            u1_cfg = cfg.get("snapmaker_u1", {})
            p_status, u1_status, usbs = await asyncio.gather(
                asyncio.to_thread(get_polaroid_status, p_cfg.get("url", ""), p_cfg.get("api_key", ""), lang),
                asyncio.to_thread(get_snapmaker_status, u1_cfg.get("url", ""), u1_cfg.get("api_key", ""), lang),
                asyncio.to_thread(list_usb_drives, lang),
            )
            # Auto-curar IP en segundo plano (sin bloquear esta respuesta HTTP)
            if not p_status.get("online") or not u1_status.get("online"):
                def _bg_heal() -> None:
                    found = maybe_autodiscover_printers()
                    if not found:
                        return
                    cur = load_config()
                    changed = False
                    if not p_status.get("online") and found.get("polaroid") and found["polaroid"] != cur["polaroid"].get("url"):
                        cur["polaroid"]["url"] = found["polaroid"]
                        changed = True
                    if not u1_status.get("online") and found.get("snapmaker_u1") and found["snapmaker_u1"] != cur["snapmaker_u1"].get("url"):
                        cur["snapmaker_u1"]["url"] = found["snapmaker_u1"]
                        changed = True
                    if changed:
                        save_config(cur)

                threading.Thread(target=_bg_heal, daemon=True).start()
            await _send_json(
                send,
                200,
                {
                    "ok": True,
                    "lang": lang,
                    "printers": {
                        "polaroid": p_status,
                        "snapmaker_u1": u1_status,
                    },
                    "usb_drives": usbs,
                },
            )
            return

        if method == "POST" and path == "/api/printers/discover":
            cfg = load_config()
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}") if raw else {}
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            found = await asyncio.to_thread(discover_printers_on_lan)
            if found.get("polaroid"):
                cfg["polaroid"]["url"] = found["polaroid"]
            if found.get("snapmaker_u1"):
                cfg["snapmaker_u1"]["url"] = found["snapmaker_u1"]
            if found:
                cfg = save_config(cfg)
            p_status, u1_status = await asyncio.gather(
                asyncio.to_thread(get_polaroid_status, cfg["polaroid"]["url"], cfg["polaroid"].get("api_key", ""), lang),
                asyncio.to_thread(get_snapmaker_status, cfg["snapmaker_u1"]["url"], cfg["snapmaker_u1"].get("api_key", ""), lang),
            )
            await _send_json(
                send,
                200,
                {
                    "ok": True,
                    "discovered": found,
                    "config": cfg,
                    "printers": {
                        "polaroid": p_status,
                        "snapmaker_u1": u1_status,
                    },
                },
            )
            return

        if method == "GET" and path == "/api/printers/job-thumb":
            cfg = load_config()
            printer_id = (query_params.get("printer_id") or ["polaroid"])[0]
            file_or_rel = (query_params.get("file") or query_params.get("rel") or [""])[0]
            p_cfg = cfg.get(printer_id, {})
            png = await asyncio.to_thread(
                fetch_printer_job_thumb,
                printer_id,
                p_cfg.get("url", ""),
                p_cfg.get("api_key", ""),
                file_or_rel,
            )
            if not png:
                await _send_json(send, 404, {"error": "No thumbnail"})
                return
            await _send_bytes(
                send,
                200,
                png,
                "image/png",
                [(b"cache-control", b"public, max-age=300")],
            )
            return

        if method == "POST" and path == "/api/printers/control":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id", "polaroid"))
            action = str(payload.get("action", ""))
            val = payload.get("value")
            p_cfg = cfg.get(printer_id, {})
            res = await asyncio.to_thread(
                control_printer_job,
                printer_id,
                action,
                p_cfg.get("url", ""),
                p_cfg.get("api_key", ""),
                lang,
                val,
            )
            if printer_id == "snapmaker_u1":
                st = await asyncio.to_thread(
                    get_snapmaker_status, p_cfg.get("url", ""), p_cfg.get("api_key", ""), lang
                )
            else:
                st = await asyncio.to_thread(
                    get_polaroid_status, p_cfg.get("url", ""), p_cfg.get("api_key", ""), lang
                )
            res["printer"] = st
            await _send_json(send, 200, res)
            return

        if method == "GET" and path == "/api/printers/files":
            cfg = load_config()
            printer_id = (query_params.get("printer_id") or ["polaroid"])[0]
            p_cfg = cfg.get(printer_id, {})
            files = await asyncio.to_thread(
                list_printer_saved_files, printer_id, p_cfg.get("url", ""), p_cfg.get("api_key", ""), 8
            )
            await _send_json(send, 200, {"ok": True, "printer_id": printer_id, "files": files})
            return

        if method == "POST" and path == "/api/printers/reprint":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id", "polaroid"))
            filename = str(payload.get("filename", ""))
            p_cfg = cfg.get(printer_id, {})
            res = await asyncio.to_thread(
                reprint_saved_file,
                printer_id,
                p_cfg.get("url", ""),
                p_cfg.get("api_key", ""),
                filename,
                lang,
            )
            await _send_json(send, 200, res)
            return

        if method == "GET" and path.startswith("/api/toy-box/thumb/"):
            safe_name = pathlib.Path(path[len("/api/toy-box/thumb/") :]).name
            tf = TOY_BOX_THUMBS_DIR / safe_name
            if not tf.is_file():
                await _send_json(send, 404, {"error": "Thumbnail not found"})
                return
            await _send_bytes(
                send,
                200,
                tf.read_bytes(),
                "image/png",
                [(b"cache-control", b"public, max-age=86400")],
            )
            return

        if method == "GET" and path == "/api/toy-box":
            cfg = load_config()
            lang = _resolve_lang(None, query_params, cfg)
            data = await asyncio.to_thread(get_toy_box_state, lang)
            await _send_json(send, 200, data)
            return

        if method == "POST" and path == "/api/toy-box/delete":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            item_id = str(payload.get("id", ""))
            await asyncio.to_thread(delete_toy_box_item, item_id)
            data = await asyncio.to_thread(get_toy_box_state, lang)
            await _send_json(send, 200, data)
            return

        # ---- API de Carga, Transformación y Corte 3D ----
        if method == "POST" and path == "/api/create-studio":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))
            copies = int(payload.get("copies", 1) or 1)

            def _do_studio() -> dict[str, Any]:
                with STATE.lock:
                    model = create_studio_model(payload, lang=lang)
                    STATE.model = model
                    return _serialize_model_summary(
                        model,
                        "piece_1",
                        printer_id,
                        100.0,
                        0,
                        0,
                        copies=copies,
                        lang=lang,
                    )

            result = await asyncio.to_thread(_do_studio)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/create-keychain":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            text = str(payload.get("text", "MIA"))
            shape = str(payload.get("shape", "pill"))
            icon = str(payload.get("icon", "none"))
            include_ring = bool(payload.get("include_ring", True))
            base_hex = str(payload.get("base_hex", "#FF5D8F"))
            text_hex = str(payload.get("text_hex", "#FFFFFF"))
            rim_hex = payload.get("rim_hex")
            icon_hex = payload.get("icon_hex")
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))
            copies = int(payload.get("copies", 1) or 1)

            def _do_keychain() -> dict[str, Any]:
                with STATE.lock:
                    model = create_keychain_model(
                        text,
                        shape,
                        icon=icon,
                        include_ring=include_ring,
                        base_hex=base_hex,
                        text_hex=text_hex,
                        rim_hex=rim_hex,
                        icon_hex=icon_hex,
                        lang=lang,
                    )
                    STATE.model = model
                    return _serialize_model_summary(
                        model,
                        "piece_1",
                        printer_id,
                        100.0,
                        0,
                        0,
                        copies=copies,
                        lang=lang,
                    )

            result = await asyncio.to_thread(_do_keychain)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/upload":
            raw = await _read_body(receive)
            filename, file_bytes, fields = _parse_multipart_single_file(
                headers.get("content-type", ""), raw
            )
            cfg = load_config()
            lang = _resolve_lang(fields.get("lang"), query_params, cfg)
            ext = pathlib.Path(filename).suffix.lower()
            if ext not in (".3mf", ".stl"):
                await _send_json(
                    send,
                    400,
                    {
                        "error": (
                            "Por favor elige un archivo .3mf de MakerWorld o un archivo .stl."
                            if lang == "es"
                            else "Please pick a MakerWorld .3mf file or an .stl file."
                        )
                    },
                )
                return

            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            saved_path = UPLOADS_DIR / filename
            saved_path.write_bytes(file_bytes)
            printer_id = fields.get("printer_id") or cfg.get("default_printer", "polaroid")

            def _do_load() -> dict[str, Any]:
                with STATE.lock:
                    model = load_model_file(saved_path, lang=lang)
                    STATE.model = model
                    return _serialize_model_summary(model, "piece_1", printer_id, 100.0, 0, 0, lang=lang)

            result = await asyncio.to_thread(_do_load)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/load-path":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            src = pathlib.Path(str(payload.get("path", "")))
            if not src.is_file() or src.suffix.lower() not in (".3mf", ".stl"):
                await _send_json(
                    send,
                    404,
                    {
                        "error": (
                            "No encontré ese archivo 3D en la computadora."
                            if lang == "es"
                            else "I couldn't find that 3D file on the computer."
                        )
                    },
                )
                return
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))

            def _do_load_path() -> dict[str, Any]:
                with STATE.lock:
                    model = load_model_file(src, lang=lang)
                    try:
                        if str(src.resolve()).startswith(str(KEYCHAINS_DIR.resolve())):
                            model.is_keychain = True
                    except Exception:
                        pass
                    STATE.model = model
                    return _serialize_model_summary(model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang)

            result = await asyncio.to_thread(_do_load_path)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/transform":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)

            def _do_transform() -> dict[str, Any]:
                with STATE.lock:
                    if STATE.model is None:
                        raise ValueError(
                            "Primero elige un juguete 3D." if lang == "es" else "Pick a 3D toy first!"
                        )
                    return _serialize_model_summary(
                        STATE.model,
                        piece_id=str(payload.get("piece_id", "piece_1")),
                        printer_id=str(payload.get("printer_id", "polaroid")),
                        scale_pct=float(payload.get("scale_pct", 100.0)),
                        rot_z_deg=int(payload.get("rot_z_deg", 0)),
                        flip_step=int(payload.get("flip_step", 0)),
                        copies=int(payload.get("copies", 1) or 1),
                        lang=lang,
                    )

            result = await asyncio.to_thread(_do_transform)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/slice":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)

            def _do_slice() -> dict[str, Any]:
                with STATE.lock:
                    if STATE.model is None:
                        raise ValueError(
                            "Primero carga un juguete 3D para poder prepararlo."
                            if lang == "es"
                            else "Load a 3D toy first before preparing it!"
                        )
                    model = STATE.model
                copies_n = max(1, min(4, int(payload.get("copies", 1) or 1)))
                pid = str(payload.get("printer_id", "polaroid"))
                mat_preset = str(cfg.get("material_preset", "pla") or "pla")
                bed_ovr = None
                noz_ovr = None
                if mat_preset == "custom":
                    if pid == "snapmaker_u1":
                        bed_ovr = cfg.get("u1_bed_temp")
                        noz_ovr = cfg.get("u1_nozzle_temp")
                    else:
                        bed_ovr = cfg.get("polaroid_bed_temp")
                        noz_ovr = cfg.get("polaroid_nozzle_temp")
                res = slice_loaded_model(
                    model,
                    piece_id=str(payload.get("piece_id", "piece_1")),
                    printer_id=pid,
                    scale_pct=float(payload.get("scale_pct", 100.0)),
                    rot_z_deg=int(payload.get("rot_z_deg", 0)),
                    flip_step=int(payload.get("flip_step", 0)),
                    copies=copies_n,
                    supports=str(payload.get("supports", "none")),
                    strength=str(payload.get("strength", "normal")),
                    canvas_thumb_b64=payload.get("thumbnail_b64"),
                    orca_exe_override=cfg.get("orca_exe"),
                    lang=lang,
                    spool_colors=payload.get("spool_colors") or cfg.get("u1_custom_spools"),
                    slot_to_spool=payload.get("slot_to_spool"),
                    painted_slots_rle=payload.get("painted_slots_rle"),
                    material_preset=mat_preset,
                    bed_temp_override=bed_ovr,
                    nozzle_temp_override=noz_ovr,
                    pause_heights_mm=payload.get("pause_heights_mm"),
                    pause_mode=str(payload.get("pause_mode", "color_change")),
                )
                STATE.last_slice = res
                res["usb_drives"] = list_usb_drives(lang=lang)
                try:
                    res["cost_estimate"] = estimate_cost_and_warnings(
                        res["printer_id"],
                        float(res.get("filament_g") or 0.0),
                        res.get("filament_per_spool_g"),
                        lang=lang,
                    )
                except Exception:
                    pass
                try:
                    is_kc = bool(model.is_keychain) or str(model.source_path).startswith(
                        str(KEYCHAINS_DIR)
                    )
                    res["toy_box_update"] = record_sliced_toy(
                        name=model.display_name,
                        printer_id=res["printer_id"],
                        copies=copies_n,
                        is_multicolor=bool(res.get("is_multicolor_slice") or model.is_multicolor),
                        is_keychain=is_kc,
                        has_custom_paint=bool(payload.get("user_painted", False)),
                        filament_g=float(res.get("filament_g") or 0.0),
                        estimated_seconds=int(res.get("estimated_seconds") or 0),
                        source_path=model.source_path,
                        gcode_path=res["gcode_path"],
                        thumbnail_data_uri=res.get("thumbnail_data_uri"),
                        job_id=res.get("job_id"),
                        creator_kind=str(getattr(model, "creator_kind", "") or ("keychain" if is_kc else "")),
                        lang=lang,
                    )
                except Exception:
                    pass
                return res

            result = await asyncio.to_thread(_do_slice)
            await _send_json(send, 200, result)
            return

        # ---- API de Envío a Impresora / USB / Carpeta ----
        if method == "POST" and path == "/api/send-wifi":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id", "polaroid"))
            gcode_path = pathlib.Path(str(payload.get("gcode_path") or (STATE.last_slice or {}).get("gcode_path", "")))
            start_print = bool(payload.get("start_print", False))
            p_cfg = cfg.get(printer_id, {})

            res = await asyncio.to_thread(
                send_gcode_wifi,
                printer_id,
                p_cfg.get("url", ""),
                p_cfg.get("api_key", ""),
                gcode_path,
                start_print,
                lang,
            )
            await asyncio.to_thread(mark_toy_printed, str(gcode_path))
            if start_print and STATE.last_slice:
                try:
                    ls = STATE.last_slice
                    if str(ls.get("gcode_path", "")) == str(gcode_path):
                        await asyncio.to_thread(
                            record_print_filament_usage,
                            printer_id,
                            str(ls.get("gcode_filename") or gcode_path.name),
                            float(ls.get("filament_g") or 0.0),
                            ls.get("filament_per_spool_g"),
                        )
                except Exception:
                    pass
            await _send_json(send, 200, res)
            return

        if method == "POST" and path == "/api/save-usb":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            gcode_path = pathlib.Path(str(payload.get("gcode_path") or (STATE.last_slice or {}).get("gcode_path", "")))
            drive_root = str(payload.get("drive_root", ""))
            dest = await asyncio.to_thread(copy_to_usb, gcode_path, drive_root, lang)
            await asyncio.to_thread(mark_toy_printed, str(gcode_path))
            msg = (
                f"¡Guardado en tu memoria USB ({dest.name})!"
                if lang == "es"
                else f"Saved to your USB drive ({dest.name})!"
            )
            await _send_json(
                send,
                200,
                {"ok": True, "dest_path": str(dest), "message": msg},
            )
            return

        if method == "POST" and path == "/api/open-folder":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            gcode_path = pathlib.Path(str(payload.get("gcode_path") or (STATE.last_slice or {}).get("gcode_path", "")))
            if not gcode_path.exists():
                gcode_path = READY_DIR
            await asyncio.to_thread(reveal_in_explorer, gcode_path)
            await _send_json(send, 200, {"ok": True, "path": str(gcode_path)})
            return

        if method == "POST" and path == "/api/open-orca":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            orca_exe = find_orca_exe(cfg.get("orca_exe"))
            model_path = str(payload.get("model_path") or (STATE.model.source_path if STATE.model else ""))
            cmd = [str(orca_exe)] + ([model_path] if model_path and pathlib.Path(model_path).exists() else [])
            subprocess.Popen(cmd)
            await _send_json(send, 200, {"ok": True})
            return

        # ---- API Sección Avanzada (Pro Lab: Ingeniería 3D, Slicer Pro, Carretes, Cámara y Alertas) ----
        if method == "POST" and path == "/api/pro/create":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))

            def _do_pro_create() -> dict[str, Any]:
                with STATE.lock:
                    model = create_advanced_model(payload)
                    STATE.model = model
                    return _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )

            result = await asyncio.to_thread(_do_pro_create)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/pro/analyze-orientation":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            piece_id = str(payload.get("piece_id", "piece_1"))
            angle = float(payload.get("overhang_angle_deg", 48.0))

            def _do_analyze() -> dict[str, Any]:
                with STATE.lock:
                    if STATE.model is None:
                        raise ValueError(
                            "Primero carga un modelo 3D para analizar."
                            if lang == "es"
                            else "Load a 3D model first to analyze."
                        )
                    model = STATE.model
                return analyze_model_orientation(model, piece_id=piece_id, overhang_angle_deg=angle)

            result = await asyncio.to_thread(_do_analyze)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/pro/apply-orientation":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            orientation_id = str(payload.get("orientation_id", "current"))
            piece_id = str(payload.get("piece_id", "piece_1"))
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))

            def _do_apply_orient() -> dict[str, Any]:
                with STATE.lock:
                    if STATE.model is None:
                        raise ValueError("Load a 3D model first.")
                    model = apply_orientation_to_model(STATE.model, orientation_id, piece_id=piece_id)
                    STATE.model = model
                    return _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )

            result = await asyncio.to_thread(_do_apply_orient)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/pro/split-model":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))

            def _do_split() -> dict[str, Any]:
                with STATE.lock:
                    if STATE.model is None:
                        raise ValueError(
                            "Primero carga un modelo 3D para cortarlo."
                            if lang == "es"
                            else "Load a 3D model first before splitting."
                        )
                    info = split_model_with_pegs(
                        STATE.model,
                        axis=str(payload.get("axis", "z")),
                        ratio=float(payload.get("ratio", 0.5)),
                        add_pegs=bool(payload.get("add_pegs", True)),
                        peg_diam_mm=float(payload.get("peg_diam_mm", 5.0)),
                        clearance_mm=float(payload.get("clearance_mm", 0.35)),
                        output_mode=str(payload.get("output_mode", "both_side_by_side")),
                        piece_id=str(payload.get("piece_id", "piece_1")),
                    )
                    model = info["model"]
                    STATE.model = model
                    summary = _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )
                    summary["pegs_added"] = info["pegs_added"]
                    return summary

            result = await asyncio.to_thread(_do_split)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/pro/smart-plate":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "snapmaker_u1"))
            items = payload.get("items") or []
            gap_mm = float(payload.get("gap_mm", 6.0))

            def _do_plate() -> dict[str, Any]:
                with STATE.lock:
                    info = build_smart_plate(items, printer_id=printer_id, gap_mm=gap_mm)
                    model = info["model"]
                    STATE.model = model
                    summary = _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )
                    summary["placed_count"] = info["placed_count"]
                    summary["skipped"] = info["skipped"]
                    summary["placements"] = info["placements"]
                    return summary

            result = await asyncio.to_thread(_do_plate)
            await _send_json(send, 200, result)
            return

        if method == "GET" and path == "/api/pro/workshop":
            cfg = load_config()
            lang = _resolve_lang(None, query_params, cfg)
            ws_data = await asyncio.to_thread(load_workshop_pro)
            last_cost = None
            if STATE.last_slice:
                try:
                    last_cost = estimate_cost_and_warnings(
                        STATE.last_slice["printer_id"],
                        float(STATE.last_slice.get("filament_g") or 0.0),
                        STATE.last_slice.get("filament_per_spool_g"),
                        lang=lang,
                    )
                except Exception:
                    pass
            await _send_json(
                send,
                200,
                {
                    **ws_data,
                    "last_slice_cost": last_cost,
                    "last_slice_name": (STATE.last_slice or {}).get("gcode_filename", ""),
                },
            )
            return

        if method == "POST" and path == "/api/pro/spools":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            st_data = await asyncio.to_thread(upsert_spool, payload)
            await _send_json(send, 200, st_data)
            return

        if method == "POST" and path == "/api/pro/spools/delete":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            st_data = await asyncio.to_thread(delete_spool, str(payload.get("id", "")))
            await _send_json(send, 200, st_data)
            return

        if method == "POST" and path == "/api/pro/settings":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            st_data = await asyncio.to_thread(update_pro_settings, payload)
            await _send_json(send, 200, st_data)
            return

        if method == "GET" and path == "/api/pro/camera/snapshot":
            cfg = load_config()
            pid = query_params.get("printer_id", "polaroid")
            img_bytes, ctype, info = await asyncio.to_thread(fetch_camera_snapshot, pid, cfg)
            if img_bytes:
                await _send_bytes(send, 200, img_bytes, ctype or "image/jpeg")
            else:
                await _send_json(send, 404, {"error": info})
            return

        if method == "POST" and path == "/api/pro/alerts/test":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            pid = str(payload.get("printer_id", "snapmaker_u1"))
            photo, _, _ = await asyncio.to_thread(fetch_camera_snapshot, pid, cfg)
            msg = (
                "🧪 ¡Hola desde MiaSlicer Pro! Tus alertas de Telegram están funcionando perfectamente 🚀"
                if lang == "es"
                else "🧪 Hello from MiaSlicer Pro! Your Telegram printer alerts are working 🚀"
            )
            res = await asyncio.to_thread(
                send_telegram_alert,
                msg,
                photo,
                payload.get("telegram_bot_token"),
                payload.get("telegram_chat_id"),
            )
            await _send_json(send, 200 if res.get("ok") else 400, res)
            return

        if method == "POST" and path == "/api/pro/alerts/notify":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            ws = await asyncio.to_thread(load_workshop_pro)
            al = ws.get("alerts") or {}
            if not al.get("telegram_enabled"):
                await _send_json(send, 200, {"ok": False, "skipped": True})
                return
            pid = str(payload.get("printer_id", "snapmaker_u1"))
            message = str(payload.get("message") or "🎉 Print finished in MiaSlicer!")
            photo, _, _ = await asyncio.to_thread(fetch_camera_snapshot, pid, cfg)
            res = await asyncio.to_thread(send_telegram_alert, message, photo)
            await _send_json(send, 200, res)
            return

        # ---- API MiaCAD 3D (Diseño CAD Paramétrico estilo Fusion 360 dentro de Avanzado) ----
        if method == "GET" and path == "/api/cad/templates":
            projects = await asyncio.to_thread(list_cad_projects)
            await _send_json(
                send,
                200,
                {
                    "templates": CAD_TEMPLATES,
                    "metric_specs": METRIC_SPECS,
                    "projects": projects,
                },
            )
            return

        if method == "GET" and path == "/api/cad/preview.stl":
            if not CAD_PREVIEW_STL_PATH.exists():
                await _send_json(send, 404, {"error": "No CAD preview yet."})
                return
            await _send_bytes(send, 200, CAD_PREVIEW_STL_PATH.read_bytes(), "application/octet-stream")
            return

        if method == "POST" and path == "/api/cad/preview":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            features = payload.get("features") or []
            quality = str(payload.get("quality", "draft"))
            project_name = str(payload.get("name", "CADPreview"))
            spools = payload.get("spool_colors") or cfg.get("u1_custom_spools")

            def _do_cad_preview() -> dict[str, Any]:
                info = build_cad_model(
                    features,
                    project_name=project_name,
                    quality=quality,
                    spool_colors=spools,
                    preview_only=True,
                )
                write_binary_stl(info["triangles"], CAD_PREVIEW_STL_PATH, info.get("color_ids"))
                return {
                    "ok": True,
                    "preview_url": f"/api/cad/preview.stl?t={int(time.time() * 1000)}",
                    "exact_size_mm": info["exact_size_mm"],
                    "volume_cm3": info["volume_cm3"],
                    "triangle_count": info["triangle_count"],
                    "voxel_mm": info["voxel_mm"],
                }

            result = await asyncio.to_thread(_do_cad_preview)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/cad/build":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            cfg = load_config()
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))
            features = payload.get("features") or []
            exact_mesh = payload.get("exact_mesh")
            quality = str(payload.get("quality", "normal"))
            project_name = str(payload.get("name", "MyCADPart"))
            spools = payload.get("spool_colors") or cfg.get("u1_custom_spools")

            def _do_cad_build() -> dict[str, Any]:
                with STATE.lock:
                    if isinstance(exact_mesh, dict) and exact_mesh.get("triangles_b64"):
                        info = build_cad_model_from_exact_mesh(
                            exact_mesh,
                            project_name=project_name,
                            spool_colors=spools,
                        )
                    else:
                        info = build_cad_model(
                            features,
                            project_name=project_name,
                            quality=quality,
                            spool_colors=spools,
                        )
                    model = info["model"]
                    STATE.model = model
                    summary = _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )
                    summary["cad_volume_cm3"] = info["volume_cm3"]
                    summary["cad_exact_size_mm"] = info["exact_size_mm"]
                    return summary

            result = await asyncio.to_thread(_do_cad_build)
            await _send_json(send, 200, result)
            return

        if method == "POST" and path == "/api/cad/projects/save":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            doc = await asyncio.to_thread(
                save_cad_project,
                str(payload.get("name", "MyCADPart")),
                payload.get("features") or [],
            )
            projects = await asyncio.to_thread(list_cad_projects)
            await _send_json(send, 200, {"ok": True, "project": doc, "projects": projects})
            return

        if method == "POST" and path == "/api/cad/projects/load":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            doc = await asyncio.to_thread(load_cad_project, str(payload.get("id", "")))
            await _send_json(send, 200, {"ok": True, "project": doc})
            return

        if method == "POST" and path == "/api/cad/projects/delete":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            await asyncio.to_thread(delete_cad_project, str(payload.get("id", "")))
            projects = await asyncio.to_thread(list_cad_projects)
            await _send_json(send, 200, {"ok": True, "projects": projects})
            return

        # ---- API SolidCraft CAD B-Rep (WebAssembly integrado + proyectos locales + puente 3D) ----
        if method == "GET" and path == "/api/solidcraft/status":
            status_info = await asyncio.to_thread(get_solidcraft_status)
            await _send_json(send, 200, status_info)
            return

        if method == "POST" and path == "/api/solidcraft/install":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            force = bool(payload.get("force", False))
            status_info = await asyncio.to_thread(start_solidcraft_install, force)
            await _send_json(send, 200, status_info)
            return

        if method == "GET" and path == "/api/solidcraft/projects":
            projects = await asyncio.to_thread(list_solidcraft_projects)
            await _send_json(send, 200, {"ok": True, "projects": projects})
            return

        if method == "POST" and path == "/api/solidcraft/projects/save":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            meta = await asyncio.to_thread(
                save_solidcraft_project,
                str(payload.get("name", "SolidCraftPart")),
                str(payload.get("text", "")),
                feature_count=int(payload.get("feature_count") or 0),
                body_count=int(payload.get("body_count") or 0),
            )
            projects = await asyncio.to_thread(list_solidcraft_projects)
            await _send_json(send, 200, {"ok": True, "project": meta, "projects": projects})
            return

        if method == "POST" and path == "/api/solidcraft/projects/load":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            doc = await asyncio.to_thread(load_solidcraft_project, str(payload.get("id", "")))
            await _send_json(send, 200, {"ok": True, "project": doc})
            return

        if method == "POST" and path == "/api/solidcraft/projects/delete":
            raw = await _read_body(receive)
            payload = json.loads(raw.decode("utf-8") or "{}")
            await asyncio.to_thread(delete_solidcraft_project, str(payload.get("id", "")))
            projects = await asyncio.to_thread(list_solidcraft_projects)
            await _send_json(send, 200, {"ok": True, "projects": projects})
            return

        if method == "POST" and path == "/api/solidcraft/send-to-slicer":
            raw = await _read_body(receive)
            cfg = load_config()
            ctype_raw = headers.get("content-type", "")
            ctype = ctype_raw.lower()

            if "multipart/form-data" in ctype:
                filename, file_bytes, fields = _parse_multipart_single_file(ctype_raw, raw)
                lang = _resolve_lang(fields.get("lang"), query_params, cfg)
                printer_id = fields.get("printer_id") or cfg.get("default_printer", "polaroid")
                project_name = str(fields.get("name") or pathlib.Path(filename).stem or "SolidCraftPart")
                ext = pathlib.Path(filename).suffix.lower() or ".3mf"

                def _do_sc_file() -> dict[str, Any]:
                    with STATE.lock:
                        model = load_solidcraft_export_bytes(
                            file_bytes,
                            project_name=project_name,
                            ext=ext,
                            lang=lang,
                        )
                        STATE.model = model
                        return _serialize_model_summary(
                            model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                        )

                result = await asyncio.to_thread(_do_sc_file)
                await _send_json(send, 200, result)
                return

            payload = json.loads(raw.decode("utf-8") or "{}")
            lang = _resolve_lang(payload.get("lang"), query_params, cfg)
            printer_id = str(payload.get("printer_id") or cfg.get("default_printer", "polaroid"))
            project_name = str(payload.get("name") or "SolidCraftPart")
            spools = payload.get("spool_colors") or cfg.get("u1_custom_spools")

            def _do_sc_json() -> dict[str, Any]:
                with STATE.lock:
                    if payload.get("data_b64"):
                        file_bytes = decode_base64_payload(str(payload["data_b64"]))
                        ext = str(payload.get("format") or "3mf")
                        model = load_solidcraft_export_bytes(
                            file_bytes,
                            project_name=project_name,
                            ext=ext,
                            lang=lang,
                        )
                    elif isinstance(payload.get("mesh_bodies"), list):
                        model = load_solidcraft_mesh_bodies(
                            payload["mesh_bodies"],
                            project_name=project_name,
                            spool_colors=spools,
                            lang=lang,
                        )
                    else:
                        raise ValueError("No se recibieron datos de malla 3D desde SolidCraft.")
                    STATE.model = model
                    return _serialize_model_summary(
                        model, "piece_1", printer_id, 100.0, 0, 0, copies=1, lang=lang
                    )

            result = await asyncio.to_thread(_do_sc_json)
            await _send_json(send, 200, result)
            return

        await _send_json(send, 404, {"error": f"Ruta no encontrada: {path}"})
    except ValueError as exc:
        await _send_json(send, 400, {"error": str(exc)})
    except FileNotFoundError as exc:
        await _send_json(send, 404, {"error": str(exc)})
    except Exception as exc:
        await _send_json(send, 500, {"error": str(exc)})


def _find_edge_exe() -> pathlib.Path | None:
    for cand in (
        pathlib.Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        pathlib.Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
    ):
        if cand.exists():
            return cand
    return None


def _maximize_miaslicer_window(timeout_sec: float = 6.0) -> None:
    """Asegura que la ventana gráfica de MiaSlicer se abra maximizada y al frente en Windows."""
    if os.name != "nt":
        return
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        SW_MAXIMIZE = 3
        WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        deadline = time.time() + timeout_sec
        while time.time() < deadline:
            found_hwnds: list[int] = []

            def _cb(hwnd: int, _lparam: int) -> bool:
                if user32.IsWindowVisible(hwnd):
                    length = user32.GetWindowTextLengthW(hwnd)
                    if length > 0:
                        buf = ctypes.create_unicode_buffer(length + 1)
                        user32.GetWindowTextW(hwnd, buf, length + 1)
                        if "MiaSlicer" in buf.value:
                            cls_buf = ctypes.create_unicode_buffer(64)
                            user32.GetClassNameW(hwnd, cls_buf, 64)
                            cls_name = cls_buf.value
                            if "Chrome_WidgetWin" in cls_name or "MozillaWindowClass" in cls_name:
                                found_hwnds.append(hwnd)
                return True

            user32.EnumWindows(WNDENUMPROC(_cb), 0)
            if found_hwnds:
                for hwnd in found_hwnds:
                    user32.ShowWindow(hwnd, SW_MAXIMIZE)
                    user32.SetForegroundWindow(hwnd)
                return
            time.sleep(0.25)
    except Exception:
        pass


def _open_app_window(url: str) -> None:
    edge = _find_edge_exe()
    if edge:
        try:
            edge_profile_dir = WORKSPACE_DIR / "edge_profile"
            edge_profile_dir.mkdir(parents=True, exist_ok=True)
            subprocess.Popen(
                [
                    str(edge),
                    f"--user-data-dir={edge_profile_dir}",
                    f"--app={url}",
                    "--start-maximized",
                    "--no-first-run",
                    "--no-default-browser-check",
                ]
            )
            threading.Thread(target=_maximize_miaslicer_window, daemon=True).start()
            return
        except Exception:
            pass
    webbrowser.open(url)
    threading.Thread(target=_maximize_miaslicer_window, daemon=True).start()


def _check_running_instance(host: str, port: int) -> str:
    """Devuelve 'none', 'current' o 'outdated' según el servidor MiaSlicer activo en host:port."""
    try:
        r = httpx.get(f"http://{host}:{port}/api/config", timeout=0.8)
        if r.status_code == 200:
            data = r.json()
            if data.get("app") == "MiaSlicer":
                if data.get("version") == APP_VERSION and data.get("build") == APP_BUILD:
                    return "current"
                return "outdated"
    except Exception:
        pass
    return "none"


def _stop_outdated_instance(host: str, port: int) -> None:
    """Cierra limpiamente una instancia anterior de MiaSlicer para cargar la nueva versión."""
    shutdown_accepted = False
    try:
        r = httpx.post(f"http://{host}:{port}/api/shutdown", timeout=1.0)
        shutdown_accepted = r.status_code == 200
    except Exception:
        pass
    if shutdown_accepted:
        deadline = time.time() + 2.0
        while time.time() < deadline:
            if _check_running_instance(host, port) == "none":
                return
            time.sleep(0.12)
    # Respaldo rápido en Windows si la versión vieja aún no tenía /api/shutdown
    if os.name == "nt":
        no_win = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            ns = subprocess.run(
                ["netstat", "-ano", "-p", "tcp"],
                capture_output=True,
                text=True,
                timeout=5,
                creationflags=no_win,
            )
            pids: set[int] = set()
            port_suffix = f":{int(port)}"
            for line in (ns.stdout or "").splitlines():
                parts = line.split()
                if (
                    len(parts) >= 5
                    and parts[0].upper() == "TCP"
                    and parts[1].endswith(port_suffix)
                    and parts[2].endswith(":0")
                    and parts[-1].isdigit()
                ):
                    pid = int(parts[-1])
                    if pid > 0 and pid != os.getpid():
                        pids.add(pid)
            for pid in pids:
                tl = subprocess.run(
                    ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    creationflags=no_win,
                )
                first_col = (tl.stdout or "").strip().split(",")[0].strip('"').lower()
                if first_col.startswith("python"):
                    subprocess.run(
                        ["taskkill", "/PID", str(pid), "/F"],
                        capture_output=True,
                        timeout=5,
                        creationflags=no_win,
                    )
            deadline2 = time.time() + 2.0
            while time.time() < deadline2:
                if _check_running_instance(host, port) == "none":
                    break
                time.sleep(0.12)
            time.sleep(0.15)
        except Exception:
            pass


def _pick_free_port(host: str, preferred: int) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex((host, preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


def _launch_browser_when_ready(host: str, port: int) -> None:
    url = f"http://{host}:{port}"
    deadline = time.time() + 10.0
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.4):
                time.sleep(0.2)
                _open_app_window(url)
                return
        except OSError:
            time.sleep(0.2)


def main() -> None:
    parser = argparse.ArgumentParser(description="MiaSlicer — Slicer 3D infantil")
    parser.add_argument("--host", default="")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    cfg = load_config()
    preferred_port = args.port or int(cfg.get("port", 8420))
    allow_lan = bool(cfg.get("allow_lan", True))
    bind_host = args.host or ("0.0.0.0" if allow_lan else "127.0.0.1")
    local_host = "127.0.0.1" if bind_host in ("0.0.0.0", "::", "") else bind_host

    running_state = _check_running_instance(local_host, preferred_port)
    if running_state == "current":
        if not args.no_browser:
            _open_app_window(f"http://{local_host}:{preferred_port}")
        print(f"MiaSlicer v{APP_VERSION} ya está abierto en http://{local_host}:{preferred_port}")
        return
    if running_state == "outdated":
        print(f"Detectada versión anterior de MiaSlicer en puerto {preferred_port}, reiniciando...")
        _stop_outdated_instance(local_host, preferred_port)

    port = _pick_free_port(local_host, preferred_port)
    STATE.active_port = port
    STATE.lan_enabled = bind_host == "0.0.0.0"
    ensure_profiles()

    if not args.no_browser:
        threading.Thread(
            target=_launch_browser_when_ready, args=(local_host, port), daemon=True
        ).start()

    lan_ip = get_lan_ipv4() if STATE.lan_enabled else local_host
    print(f"=== MiaSlicer listo en http://{local_host}:{port} (Tablet/Wi-Fi: http://{lan_ip}:{port}) ===")
    uvicorn.run(asgi_app, host=bind_host, port=port, log_level="warning")


if __name__ == "__main__":
    main()

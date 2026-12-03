"""
Cliente Wi-Fi y utilidades de archivos/USB para MiaSlicer (Bilingüe EN/ES).

Soporta:
- Descubrimiento automático de descargas recientes (.3mf y .stl) en Descargas y carpeta Mia
- Telemetría en vivo unificada (progreso, capas, tiempo restante, temperaturas, miniatura 3D)
  para Polaroid PlaySmart Studio Bridge y Snapmaker U1 (Moonraker 4 cabezales)
- Control de impresión seguro: Pausar (pause), Reanudar (resume) y Detener (cancel)
- Auto-descubrimiento en red local (LAN /24)
- Detección de memorias USB en Windows y apertura de carpeta en el Explorador
"""

from __future__ import annotations

import asyncio
import ctypes
import datetime
import hashlib
import os
import pathlib
import re
import shutil
import socket
import subprocess
import time
import urllib.parse
from typing import Any

import httpx

from core.mesh_loader import extract_3mf_thumbnail_png

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
THUMBS_CACHE_DIR = ROOT_DIR / "workspace" / "thumbs"

_LAST_AUTODISCOVER_AT: float = 0.0
_AUTODISCOVER_COOLDOWN_SEC: float = 90.0
_U1_META_CACHE: dict[str, dict[str, Any]] = {}


def _friendly_age(mtime: float, lang: str = "en") -> str:
    delta = max(0.0, time.time() - mtime)
    if lang == "es":
        if delta < 90:
            return "Justo ahora"
        if delta < 3600:
            mins = int(delta // 60)
            return f"Hace {mins} min"
        if delta < 86400:
            hrs = int(delta // 3600)
            return "Hace 1 hora" if hrs == 1 else f"Hace {hrs} horas"
        if delta < 172800:
            return "Ayer"
        return time.strftime("%d/%m", time.localtime(mtime))

    if delta < 90:
        return "Just now"
    if delta < 3600:
        mins = int(delta // 60)
        return f"{mins} min ago"
    if delta < 86400:
        hrs = int(delta // 3600)
        return "1 hr ago" if hrs == 1 else f"{hrs} hrs ago"
    if delta < 172800:
        return "Yesterday"
    return time.strftime("%b %d", time.localtime(mtime))


def _folder_info(folder: pathlib.Path, lang: str = "en") -> tuple[str, str]:
    low = str(folder).lower()
    if "download" in low or "descarga" in low:
        return "downloads", ("Descargas" if lang == "es" else "Downloads")
    if "mia" in low:
        return "mia", ("Carpeta Mia" if lang == "es" else "Mia's Folder")
    return "custom", (folder.name or ("Carpeta" if lang == "es" else "Folder"))


def _clean_gcode_label(raw_name: str) -> str:
    if not raw_name:
        return ""
    name = pathlib.Path(raw_name).name
    name = re.sub(r"\.gcode$", "", name, flags=re.IGNORECASE)
    name = name.replace("_", " ").replace("+", " ").strip()
    return name


def _format_eta_clock(remaining_sec: int) -> str:
    if remaining_sec <= 0:
        return ""
    finish_dt = datetime.datetime.now() + datetime.timedelta(seconds=remaining_sec)
    return finish_dt.strftime("%I:%M %p").lstrip("0")


def _get_or_create_thumb_id(path: pathlib.Path) -> str | None:
    if path.suffix.lower() != ".3mf":
        return None
    THUMBS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    stat = path.stat()
    key = hashlib.md5(f"{path}|{stat.st_mtime}|{stat.st_size}".encode("utf-8")).hexdigest()[:16]
    cache_file = THUMBS_CACHE_DIR / f"{key}.png"
    if not cache_file.exists():
        png = extract_3mf_thumbnail_png(path, max_size=220)
        if not png:
            return None
        cache_file.write_bytes(png)
    return key


def scan_recent_models(
    folders: list[str], limit: int = 10, lang: str = "en"
) -> list[dict[str, Any]]:
    found: list[tuple[float, pathlib.Path, str, str]] = []
    seen: set[str] = set()

    for raw_folder in folders:
        if not raw_folder:
            continue
        folder = pathlib.Path(os.path.expandvars(raw_folder)).expanduser()
        if not folder.exists() or not folder.is_dir():
            continue
        fkind, flabel = _folder_info(folder, lang=lang)
        try:
            for item in folder.iterdir():
                if not item.is_file():
                    continue
                if item.suffix.lower() not in (".3mf", ".stl"):
                    continue
                norm = str(item.resolve()).lower()
                if norm in seen:
                    continue
                seen.add(norm)
                try:
                    st = item.stat()
                    if st.st_size > 100:
                        found.append((st.st_mtime, item, fkind, flabel))
                except OSError:
                    continue
        except OSError:
            continue

    found.sort(key=lambda t: t[0], reverse=True)
    out: list[dict[str, Any]] = []
    for mtime, item, fkind, flabel in found[:limit]:
        thumb_id = _get_or_create_thumb_id(item)
        clean_name = item.stem.replace("_", " ").replace("+", " ").strip()
        out.append(
            {
                "path": str(item),
                "filename": item.name,
                "display_name": clean_name or item.stem,
                "ext": item.suffix.lower(),
                "folder_kind": fkind,
                "folder_label": flabel,
                "age_text": _friendly_age(mtime, lang=lang),
                "mtime": mtime,
                "size_mb": round(item.stat().st_size / (1024 * 1024), 2),
                "thumb_url": f"/api/thumb/{thumb_id}.png" if thumb_id else None,
            }
        )
    return out


def _normalize_url(url: str) -> str:
    u = (url or "").strip().rstrip("/")
    if u and not u.startswith(("http://", "https://")):
        u = "http://" + u
    return u


def _get_with_retry(
    client: httpx.Client, url: str, headers: dict[str, str], retries: int = 1
) -> httpx.Response | None:
    for attempt in range(retries + 1):
        try:
            return client.get(url, headers=headers)
        except httpx.TimeoutException:
            if attempt < retries:
                continue
            return None
        except Exception:
            return None
    return None


def _empty_live(phase_label: str = "") -> dict[str, Any]:
    return {
        "active": False,
        "is_paused": False,
        "phase_label": phase_label,
        "file": "",
        "raw_file": "",
        "percent": 0.0,
        "layer": 0,
        "total_layers": 0,
        "elapsed_sec": 0,
        "remaining_sec": 0,
        "eta_clock": "",
        "nozzle_actual": 0.0,
        "nozzle_target": 0.0,
        "bed_actual": 0.0,
        "bed_target": 0.0,
        "speed_factor": 100,
        "thumb_url": None,
    }


def _translate_polaroid_phase(
    raw_phase: str, layer: int, total_layers: int, state: str, lang: str
) -> str:
    es = lang == "es"
    low = (raw_phase or "").lower()
    if state == "Paused" or "pausa" in low:
        return "En pausa ⏸️" if es else "Paused ⏸️"
    if state == "Cancelling" or "cancelando" in low:
        return "Deteniendo y bajando cama..." if es else "Stopping & lowering bed..."
    if "calentando cama" in low:
        return "Calentando camita 🔥" if es else "Heating up bed 🔥"
    if "calentando boquilla" in low:
        return "Calentando boquilla 🔥" if es else "Heating up nozzle 🔥"
    if "home" in low:
        return "Acomodando cabezal..." if es else "Moving to start..."
    if "bajando cama" in low:
        return "Terminando y bajando cama 🎉" if es else "Finishing & lowering bed 🎉"
    if state == "Printing":
        if layer > 0 and total_layers > 0:
            return (
                f"Imprimiendo capita {layer} de {total_layers} 🎨"
                if es
                else f"Printing layer {layer} of {total_layers} 🎨"
            )
        return "Imprimiendo tu juguete 🎨" if es else "Printing your toy 🎨"
    if state == "Operational":
        return "Lista para imprimir ✨" if es else "Ready to print ✨"
    return raw_phase or ("Desconectada" if es else "Offline")


def get_polaroid_status(
    base_url: str, api_key: str = "playsmart", lang: str = "en"
) -> dict[str, Any]:
    es = lang == "es"
    url = _normalize_url(base_url)
    if not url:
        lbl = "Falta configurar el Wi-Fi" if es else "Wi-Fi not set up yet"
        return {
            "printer_id": "polaroid",
            "configured": False,
            "online": False,
            "printer_ready": False,
            "state": "Unconfigured",
            "friendly_status": lbl,
            "panel_url": "",
            "live": _empty_live(lbl),
        }

    headers = {"X-Api-Key": api_key} if api_key else {}
    try:
        with httpx.Client(timeout=httpx.Timeout(4.0, connect=2.5)) as client:
            # 1) Preferir /panel/status del Polaroid PlaySmart Studio Bridge v2 (da capas, fase, temps y miniatura)
            r = _get_with_retry(client, f"{url}/panel/status", headers, retries=1)
            if r is not None and r.status_code == 200:
                d = r.json()
                connected = bool(d.get("connected", False))
                state = str(d.get("state", "Offline"))
                phase = str(d.get("phase", ""))
                job = d.get("job") or {}
                nozzle = d.get("nozzle") or {}
                bed = d.get("bed") or {}
                tuning = d.get("tuning") or {}

                raw_file = str(job.get("file") or "")
                pct = round(float(job.get("percent") or 0.0), 1)
                layer = int(job.get("layer") or 0)
                total_layers = int(job.get("total_layers") or 0)
                elapsed_sec = int(job.get("elapsed_sec") or 0)
                rem_sec = int(job.get("remaining_sec") or 0)
                rem_min = int(round(rem_sec / 60.0))
                eta_clock = str(job.get("eta_clock") or "").lstrip("0") or _format_eta_clock(rem_sec)
                active = state in ("Printing", "Paused", "Cancelling")
                is_paused = state == "Paused"

                if state == "Printing":
                    friendly = (
                        f"Imprimiendo {pct:.0f}% (faltan ~{max(1, rem_min)} min)"
                        if es
                        else f"Printing {pct:.0f}% (~{max(1, rem_min)} min left)"
                    )
                elif state == "Paused":
                    friendly = "En pausa" if es else "Paused"
                elif state == "Cancelling":
                    friendly = "Cancelando..." if es else "Stopping..."
                elif connected:
                    friendly = "Polaroid Lista por Wi-Fi" if es else "Polaroid Ready on Wi-Fi"
                else:
                    friendly = (
                        "Raspberry conectada (enciende la Polaroid)"
                        if es
                        else "Raspberry connected (turn on Polaroid)"
                    )

                thumb_url = None
                if active and raw_file and job.get("has_thumb"):
                    thumb_url = f"/api/printers/job-thumb?printer_id=polaroid&file={urllib.parse.quote(raw_file)}"

                live = {
                    "active": active,
                    "is_paused": is_paused,
                    "phase_label": _translate_polaroid_phase(phase, layer, total_layers, state, lang),
                    "file": _clean_gcode_label(raw_file) if active else "",
                    "raw_file": raw_file if active else "",
                    "percent": pct if active else 0.0,
                    "layer": layer if active else 0,
                    "total_layers": total_layers if active else 0,
                    "elapsed_sec": elapsed_sec if active else 0,
                    "remaining_sec": rem_sec if active else 0,
                    "eta_clock": eta_clock if active else "",
                    "nozzle_actual": round(float(nozzle.get("actual") or 0.0), 1),
                    "nozzle_target": round(float(nozzle.get("target") or 0.0), 1),
                    "bed_actual": round(float(bed.get("actual") or 0.0), 1),
                    "bed_target": round(float(bed.get("target") or 0.0), 1),
                    "speed_factor": int(tuning.get("speed") or 100),
                    "thumb_url": thumb_url,
                }

                return {
                    "printer_id": "polaroid",
                    "configured": True,
                    "online": True,
                    "printer_ready": connected and state == "Operational",
                    "state": state,
                    "friendly_status": friendly,
                    "percent": pct,
                    "remaining_min": rem_min,
                    "current_file": raw_file if active else "",
                    "panel_url": url,
                    "live": live,
                }

            # 2) Respaldo OctoPrint estándar (/api/printer + /api/job)
            rp = _get_with_retry(client, f"{url}/api/printer", headers, retries=0)
            if rp is not None and rp.status_code == 200:
                pd = rp.json()
                st_obj = pd.get("state", {})
                st_txt = str(st_obj.get("text", "Operational"))
                flags = st_obj.get("flags", {})
                operational = bool(flags.get("operational"))
                printing = bool(flags.get("printing"))
                paused = bool(flags.get("paused"))
                temps = pd.get("temperature") or {}
                t0 = temps.get("tool0") or {}
                tb = temps.get("bed") or {}

                pct = 0.0
                rem_sec = 0
                elapsed_sec = 0
                raw_file = ""
                if printing or paused:
                    rj = _get_with_retry(client, f"{url}/api/job", headers, retries=0)
                    if rj is not None and rj.status_code == 200:
                        jd = rj.json()
                        prog = jd.get("progress") or {}
                        pct = round(float(prog.get("completion") or 0.0), 1)
                        rem_sec = int(prog.get("printTimeLeft") or 0)
                        elapsed_sec = int(prog.get("printTime") or 0)
                        raw_file = str(((jd.get("job") or {}).get("file") or {}).get("name") or "")

                rem_min = int(round(rem_sec / 60.0))
                if printing:
                    friendly = (
                        f"Imprimiendo {pct:.0f}% (faltan ~{max(1, rem_min)} min)"
                        if es
                        else f"Printing {pct:.0f}% (~{max(1, rem_min)} min left)"
                    )
                elif paused:
                    friendly = "En pausa" if es else "Paused"
                elif operational:
                    friendly = "Polaroid Lista por Wi-Fi" if es else "Polaroid Ready on Wi-Fi"
                else:
                    friendly = (
                        "Raspberry conectada (enciende la Polaroid)"
                        if es
                        else "Raspberry connected (turn on Polaroid)"
                    )

                active = printing or paused
                live = {
                    "active": active,
                    "is_paused": paused,
                    "phase_label": _translate_polaroid_phase("", 0, 0, st_txt, lang),
                    "file": _clean_gcode_label(raw_file) if active else "",
                    "raw_file": raw_file if active else "",
                    "percent": pct if active else 0.0,
                    "layer": 0,
                    "total_layers": 0,
                    "elapsed_sec": elapsed_sec if active else 0,
                    "remaining_sec": rem_sec if active else 0,
                    "eta_clock": _format_eta_clock(rem_sec) if active else "",
                    "nozzle_actual": round(float(t0.get("actual") or 0.0), 1),
                    "nozzle_target": round(float(t0.get("target") or 0.0), 1),
                    "bed_actual": round(float(tb.get("actual") or 0.0), 1),
                    "bed_target": round(float(tb.get("target") or 0.0), 1),
                    "speed_factor": 100,
                    "thumb_url": (
                        f"/api/printers/job-thumb?printer_id=polaroid&file={urllib.parse.quote(raw_file)}"
                        if active and raw_file
                        else None
                    ),
                }
                return {
                    "printer_id": "polaroid",
                    "configured": True,
                    "online": True,
                    "printer_ready": operational and not active,
                    "state": st_txt,
                    "friendly_status": friendly,
                    "percent": pct,
                    "remaining_min": rem_min,
                    "current_file": raw_file if active else "",
                    "panel_url": url,
                    "live": live,
                }
    except Exception:
        pass

    off_lbl = "Polaroid apagada o sin Wi-Fi" if es else "Polaroid off or no Wi-Fi"
    return {
        "printer_id": "polaroid",
        "configured": True,
        "online": False,
        "printer_ready": False,
        "state": "Offline",
        "friendly_status": off_lbl,
        "panel_url": url,
        "live": _empty_live(off_lbl),
    }


def _snapmaker_panel_url(api_url: str) -> str:
    if api_url.endswith(":7125"):
        return api_url[:-5]
    return api_url


def _pick_active_extruder(status_obj: dict[str, Any]) -> tuple[float, float]:
    """Elige el cabezal activo (de los 4 de Snapmaker U1) con target > 0 o mayor temperatura."""
    cands: list[tuple[float, float]] = []
    for key in ("extruder", "extruder1", "extruder2", "extruder3"):
        ex = status_obj.get(key)
        if isinstance(ex, dict) and "temperature" in ex:
            cands.append((float(ex.get("temperature") or 0.0), float(ex.get("target") or 0.0)))
    if not cands:
        return 0.0, 0.0
    heating = [c for c in cands if c[1] > 0.0]
    chosen = max(heating, key=lambda x: x[0]) if heating else max(cands, key=lambda x: x[0])
    return round(chosen[0], 1), round(chosen[1], 1)


def _get_u1_file_meta(
    client: httpx.Client, base_url: str, headers: dict[str, str], filename: str
) -> dict[str, Any]:
    if not filename:
        return {}
    cache_key = f"{base_url}|{filename}"
    if cache_key in _U1_META_CACHE:
        return _U1_META_CACHE[cache_key]
    try:
        r = client.get(
            f"{base_url}/server/files/metadata?filename={urllib.parse.quote(filename)}",
            headers=headers,
            timeout=2.5,
        )
        if r.status_code == 200:
            res = r.json().get("result") or {}
            thumbs = res.get("thumbnails") or []
            best_rel = ""
            if thumbs:
                best = max(thumbs, key=lambda t: int(t.get("width") or 0))
                best_rel = str(best.get("relative_path") or "")
            parsed = {
                "estimated_time": float(res.get("estimated_time") or 0.0),
                "thumb_rel": best_rel,
            }
            if len(_U1_META_CACHE) > 24:
                _U1_META_CACHE.clear()
            _U1_META_CACHE[cache_key] = parsed
            return parsed
    except Exception:
        pass
    return {}


def get_snapmaker_status(
    base_url: str, api_key: str = "", lang: str = "en"
) -> dict[str, Any]:
    es = lang == "es"
    url = _normalize_url(base_url)
    if not url:
        lbl = (
            "Lista para USB (o configura Wi-Fi en ⚙️ Papá)"
            if es
            else "Ready for USB (or set Wi-Fi in ⚙️ Dad)"
        )
        return {
            "printer_id": "snapmaker_u1",
            "configured": False,
            "online": False,
            "printer_ready": False,
            "state": "USB",
            "friendly_status": lbl,
            "panel_url": "",
            "live": _empty_live(lbl),
        }

    headers = {"X-Api-Key": api_key} if api_key else {}
    panel_url = _snapmaker_panel_url(url)
    try:
        with httpx.Client(timeout=httpx.Timeout(4.0, connect=2.5)) as client:
            query_url = (
                f"{url}/printer/objects/query"
                "?print_stats&virtual_sdcard&heater_bed&extruder&extruder1&extruder2&extruder3"
                "&print_task_config&gcode_move"
            )
            r = _get_with_retry(client, query_url, headers, retries=1)
            if r is not None and r.status_code == 200:
                st = r.json().get("result", {}).get("status", {})
                ps = st.get("print_stats", {})
                vsd = st.get("virtual_sdcard", {})
                hb = st.get("heater_bed", {})
                ptc = st.get("print_task_config") or {}
                gm = st.get("gcode_move") or {}
                info = ps.get("info") or {}

                # Extraer los 4 carretes reales cargados en la Snapmaker U1
                raw_rgba = ptc.get("filament_color_rgba") or []
                raw_types = ptc.get("filament_type") or []
                raw_exist = ptc.get("filament_exist") or []
                default_cols = ["#E72F1D", "#8C9099", "#FFFFFF", "#E65100"]
                spools = []
                for idx_s in range(4):
                    col_raw = str(raw_rgba[idx_s]) if idx_s < len(raw_rgba) else ""
                    col_hex = (
                        "#" + col_raw[:6].upper()
                        if len(col_raw) >= 6 and all(c in "0123456789abcdefABCDEF" for c in col_raw[:6])
                        else default_cols[idx_s]
                    )
                    spools.append(
                        {
                            "spool": idx_s + 1,
                            "color": col_hex,
                            "type": str(raw_types[idx_s]) if idx_s < len(raw_types) else "PLA",
                            "present": bool(raw_exist[idx_s]) if idx_s < len(raw_exist) else True,
                        }
                    )
                speed_pct = int(round(float(gm.get("speed_factor") or 1.0) * 100.0))

                state = str(ps.get("state", "standby")).lower()
                raw_file = str(ps.get("filename") or "")
                progress = float(vsd.get("progress") or 0.0)
                pct = round(progress * 100.0, 1)
                layer = int(info.get("current_layer") or 0)
                total_layers = int(info.get("total_layer") or 0)
                print_duration = int(float(ps.get("print_duration") or 0.0))
                total_duration = int(float(ps.get("total_duration") or 0.0))

                nozzle_actual, nozzle_target = _pick_active_extruder(st)
                bed_actual = round(float(hb.get("temperature") or 0.0), 1)
                bed_target = round(float(hb.get("target") or 0.0), 1)

                active = state in ("printing", "paused")
                is_paused = state == "paused"

                rem_sec = 0
                thumb_url = None
                if active and raw_file:
                    fmeta = _get_u1_file_meta(client, url, headers, raw_file)
                    est_total = float(fmeta.get("estimated_time") or 0.0)
                    if est_total > 0 and progress < 1.0:
                        rem_sec = max(0, int(est_total * (1.0 - progress)))
                    elif progress > 0.02 and print_duration > 0:
                        rem_sec = max(0, int(print_duration * (1.0 - progress) / progress))
                    if fmeta.get("thumb_rel"):
                        thumb_url = (
                            f"/api/printers/job-thumb?printer_id=snapmaker_u1&rel="
                            f"{urllib.parse.quote(fmeta['thumb_rel'])}"
                        )

                rem_min = int(round(rem_sec / 60.0))
                if state == "printing":
                    friendly = (
                        f"Snapmaker imprimiendo ({pct:.0f}%)"
                        if es
                        else f"Snapmaker printing ({pct:.0f}%)"
                    )
                    if layer > 0 and total_layers > 0:
                        phase_lbl = (
                            f"Imprimiendo capita {layer} de {total_layers} 🎨"
                            if es
                            else f"Printing layer {layer} of {total_layers} 🎨"
                        )
                    else:
                        phase_lbl = "Imprimiendo tu juguete 🎨" if es else "Printing your toy 🎨"
                elif state == "paused":
                    friendly = "Snapmaker en pausa" if es else "Snapmaker paused"
                    phase_lbl = "En pausa ⏸️" if es else "Paused ⏸️"
                else:
                    friendly = (
                        "Snapmaker U1 Lista por Wi-Fi" if es else "Snapmaker U1 Ready on Wi-Fi"
                    )
                    phase_lbl = "Lista para imprimir ✨" if es else "Ready to print ✨"

                live = {
                    "active": active,
                    "is_paused": is_paused,
                    "phase_label": phase_lbl,
                    "file": _clean_gcode_label(raw_file) if active else "",
                    "raw_file": raw_file if active else "",
                    "percent": pct if active else 0.0,
                    "layer": layer if active else 0,
                    "total_layers": total_layers if active else 0,
                    "elapsed_sec": total_duration if active else 0,
                    "remaining_sec": rem_sec if active else 0,
                    "eta_clock": _format_eta_clock(rem_sec) if active else "",
                    "nozzle_actual": nozzle_actual,
                    "nozzle_target": nozzle_target,
                    "bed_actual": bed_actual,
                    "bed_target": bed_target,
                    "speed_factor": speed_pct,
                    "thumb_url": thumb_url,
                }

                return {
                    "printer_id": "snapmaker_u1",
                    "configured": True,
                    "online": True,
                    "printer_ready": state in ("standby", "complete", "cancelled", "ready"),
                    "state": state,
                    "friendly_status": friendly,
                    "percent": pct,
                    "remaining_min": rem_min,
                    "current_file": raw_file if active else "",
                    "panel_url": panel_url,
                    "spools": spools,
                    "live": live,
                }

            ro = _get_with_retry(client, f"{url}/api/printer", headers, retries=0)
            if ro is not None and ro.status_code == 200:
                od = ro.json()
                st_txt = od.get("state", {}).get("text", "Operational")
                ready = bool(od.get("state", {}).get("flags", {}).get("ready"))
                lbl = (
                    ("Snapmaker U1 Lista por Wi-Fi" if es else "Snapmaker U1 Ready on Wi-Fi")
                    if ready
                    else (f"Estado: {st_txt}" if es else f"Status: {st_txt}")
                )
                return {
                    "printer_id": "snapmaker_u1",
                    "configured": True,
                    "online": True,
                    "printer_ready": ready,
                    "state": st_txt,
                    "friendly_status": lbl,
                    "panel_url": panel_url,
                    "live": _empty_live(lbl),
                }
    except Exception:
        pass

    off_lbl = "Snapmaker U1 apagada o sin Wi-Fi" if es else "Snapmaker U1 off or no Wi-Fi"
    return {
        "printer_id": "snapmaker_u1",
        "configured": True,
        "online": False,
        "printer_ready": False,
        "state": "Offline",
        "friendly_status": off_lbl,
        "panel_url": panel_url,
        "live": _empty_live(off_lbl),
    }


def fetch_printer_job_thumb(
    printer_id: str, base_url: str, api_key: str, file_or_rel: str
) -> bytes | None:
    """Obtiene la miniatura PNG de la impresión actualmente en curso desde la impresora."""
    url = _normalize_url(base_url)
    if not url or not file_or_rel:
        return None
    headers = {"X-Api-Key": api_key} if api_key else {}
    try:
        with httpx.Client(timeout=4.0) as client:
            if printer_id == "polaroid":
                safe = pathlib.Path(file_or_rel).name
                r = client.get(f"{url}/panel/thumb/{urllib.parse.quote(safe)}", headers=headers)
                if r.status_code == 200 and r.content:
                    return r.content
            else:
                rel = file_or_rel.lstrip("/")
                encoded_rel = "/".join(urllib.parse.quote(seg, safe="") for seg in rel.split("/"))
                r = client.get(f"{url}/server/files/gcodes/{encoded_rel}", headers=headers)
                if r.status_code == 200 and r.content:
                    return r.content
    except Exception:
        return None
    return None


def control_printer_job(
    printer_id: str,
    action: str,
    base_url: str,
    api_key: str = "",
    lang: str = "en",
    value: int | None = None,
) -> dict[str, Any]:
    """Envía comando de pausa, reanudación, cancelación o velocidad (M220) a Polaroid o Snapmaker U1."""
    es = lang == "es"
    act = (action or "").strip().lower()
    if act not in ("pause", "resume", "cancel", "speed"):
        raise ValueError("Acción inválida." if es else "Invalid printer action.")

    url = _normalize_url(base_url)
    if not url:
        raise ValueError(
            "Esta impresora no tiene Wi-Fi configurado."
            if es
            else "No Wi-Fi address is configured for this printer."
        )

    headers = {"X-Api-Key": api_key} if api_key else {}

    if act == "speed":
        pct = max(50, min(150, int(value or 100)))
        gcode = f"M220 S{pct}"
        with httpx.Client(timeout=6.0) as client:
            if printer_id == "polaroid":
                r = client.post(f"{url}/panel/gcode", headers=headers, json={"command": gcode})
            else:
                r = client.post(f"{url}/printer/gcode/script", headers=headers, json={"script": gcode})
            if r.status_code in (200, 201, 204):
                msg = (
                    f"⚡ Velocidad cambiada a {pct}%"
                    if es
                    else f"⚡ Print speed set to {pct}%"
                )
                return {"ok": True, "action": "speed", "value": pct, "message": msg}
            raise RuntimeError(
                f"No se pudo cambiar la velocidad (HTTP {r.status_code})."
                if es
                else f"Could not change speed (HTTP {r.status_code})."
            )

    def _ok_msg() -> str:
        if act == "pause":
            return "⏸️ ¡Impresión en pausa!" if es else "⏸️ Print paused!"
        if act == "resume":
            return "▶️ ¡Impresión reanudada!" if es else "▶️ Print resumed!"
        return "🛑 Impresión detenida de forma segura." if es else "🛑 Print stopped safely."

    with httpx.Client(timeout=8.0) as client:
        if printer_id == "polaroid":
            r = client.post(f"{url}/panel/job/{act}", headers=headers)
            if r.status_code in (200, 201, 204):
                return {"ok": True, "action": act, "message": _ok_msg()}
            if r.status_code not in (404, 405):
                raise RuntimeError(
                    f"La Polaroid no aceptó la acción (HTTP {r.status_code})."
                    if es
                    else f"Polaroid couldn't perform that action (HTTP {r.status_code})."
                )
        else:
            r = client.post(f"{url}/printer/print/{act}", headers=headers)
            if r.status_code in (200, 201, 204):
                return {"ok": True, "action": act, "message": _ok_msg()}
            if r.status_code not in (404, 405):
                raise RuntimeError(
                    f"Snapmaker U1 no aceptó la acción (HTTP {r.status_code})."
                    if es
                    else f"Snapmaker U1 couldn't perform that action (HTTP {r.status_code})."
                )

        payload = (
            {"command": "cancel"}
            if act == "cancel"
            else {"command": "pause", "action": act}
        )
        ro = client.post(f"{url}/api/job", headers=headers, json=payload)
        if ro.status_code in (200, 201, 204):
            return {"ok": True, "action": act, "message": _ok_msg()}
        raise RuntimeError(
            f"No se pudo controlar la impresora (HTTP {ro.status_code})."
            if es
            else f"Could not control printer (HTTP {ro.status_code})."
        )


def list_printer_saved_files(
    printer_id: str, base_url: str, api_key: str = "", limit: int = 8
) -> list[dict[str, Any]]:
    """Lista los archivos G-code guardados en la memoria de la impresora para reimprimir en 1 clic."""
    url = _normalize_url(base_url)
    if not url:
        return []
    headers = {"X-Api-Key": api_key} if api_key else {}
    out: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=4.5) as client:
            if printer_id == "polaroid":
                r = client.get(f"{url}/panel/status", headers=headers)
                if r.status_code == 200:
                    for item in (r.json().get("files") or [])[:limit]:
                        fn = str(item.get("name") or "")
                        if not fn:
                            continue
                        out.append(
                            {
                                "filename": fn,
                                "display_name": _clean_gcode_label(fn),
                                "est": str(item.get("est") or ""),
                                "grams": round(float(item.get("grams") or 0.0), 1),
                                "layers": int(item.get("layers") or 0),
                                "thumb_url": (
                                    f"/api/printers/job-thumb?printer_id=polaroid&file={urllib.parse.quote(fn)}"
                                    if item.get("has_thumb")
                                    else None
                                ),
                            }
                        )
            else:
                r = client.get(f"{url}/server/files/list?root=gcodes", headers=headers)
                if r.status_code == 200:
                    items = [
                        it
                        for it in (r.json().get("result") or [])
                        if str(it.get("path") or "").lower().endswith(".gcode")
                    ]
                    items.sort(key=lambda x: float(x.get("modified") or 0.0), reverse=True)
                    for item in items[:limit]:
                        fn = str(item.get("path") or "")
                        fmeta = _get_u1_file_meta(client, url, headers, fn)
                        est_sec = int(float(fmeta.get("estimated_time") or 0.0))
                        est_txt = ""
                        if est_sec > 0:
                            mins = max(1, int(round(est_sec / 60.0)))
                            h, m = divmod(mins, 60)
                            est_txt = f"{h}h {m}m" if h else f"{m}m"
                        thumb_url = (
                            f"/api/printers/job-thumb?printer_id=snapmaker_u1&rel={urllib.parse.quote(fmeta['thumb_rel'])}"
                            if fmeta.get("thumb_rel")
                            else None
                        )
                        out.append(
                            {
                                "filename": fn,
                                "display_name": _clean_gcode_label(fn),
                                "est": est_txt,
                                "grams": 0.0,
                                "layers": 0,
                                "thumb_url": thumb_url,
                            }
                        )
    except Exception:
        return []
    return out


def reprint_saved_file(
    printer_id: str,
    base_url: str,
    api_key: str,
    filename: str,
    lang: str = "en",
) -> dict[str, Any]:
    """Reimprime con 1 clic un archivo G-code ya almacenado en la Polaroid o Snapmaker U1."""
    es = lang == "es"
    url = _normalize_url(base_url)
    if not url or not filename:
        raise ValueError("Faltan datos para reimprimir." if es else "Missing data to reprint.")
    headers = {"X-Api-Key": api_key} if api_key else {}
    with httpx.Client(timeout=10.0) as client:
        if printer_id == "polaroid":
            r = client.post(
                f"{url}/panel/job/start?filename={urllib.parse.quote(pathlib.Path(filename).name)}",
                headers=headers,
            )
        else:
            r = client.post(
                f"{url}/printer/print/start?filename={urllib.parse.quote(filename)}",
                headers=headers,
            )
        if r.status_code in (200, 201, 204):
            clean = _clean_gcode_label(filename)
            msg = (
                f"🔁 ¡Reimprimiendo '{clean}'!"
                if es
                else f"🔁 Re-printing '{clean}'!"
            )
            return {"ok": True, "filename": filename, "message": msg}
        raise RuntimeError(
            f"La impresora no pudo iniciar la reimpresión (HTTP {r.status_code})."
            if es
            else f"The printer could not start reprinting (HTTP {r.status_code})."
        )


def _get_local_ipv4_prefix() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
        s.close()
        parts = local_ip.split(".")
        if len(parts) == 4:
            return ".".join(parts[:3])
    except Exception:
        pass
    return "192.168.1"


async def _async_discover_lan() -> dict[str, str]:
    prefix = _get_local_ipv4_prefix()
    sem = asyncio.Semaphore(48)
    found: dict[str, str] = {}

    async with httpx.AsyncClient(timeout=2.0) as client:
        async def probe_host(ip: str) -> None:
            async with sem:
                if "polaroid" not in found:
                    try:
                        r = await client.get(f"http://{ip}:5000/api/version")
                        if r.status_code == 200 and "playsmart" in r.text.lower():
                            found["polaroid"] = f"http://{ip}:5000"
                    except Exception:
                        pass
                if "snapmaker_u1" not in found:
                    try:
                        r2 = await client.get(f"http://{ip}:7125/server/info")
                        if r2.status_code == 200 and "klippy_state" in r2.text:
                            found["snapmaker_u1"] = f"http://{ip}:7125"
                    except Exception:
                        pass

        await asyncio.gather(*(probe_host(f"{prefix}.{i}") for i in range(2, 255)))
    return found


def discover_printers_on_lan() -> dict[str, str]:
    """Escanea la red local /24 en busca de Polaroid PlaySmart (:5000) y Snapmaker U1 (:7125)."""
    global _LAST_AUTODISCOVER_AT
    _LAST_AUTODISCOVER_AT = time.time()
    try:
        return asyncio.run(_async_discover_lan())
    except RuntimeError:
        loop = asyncio.new_event_loop()
        try:
            return loop.run_until_complete(_async_discover_lan())
        finally:
            loop.close()


def maybe_autodiscover_printers() -> dict[str, str]:
    """Auto-descubrimiento con enfriamiento de 90s para no saturar la red."""
    if time.time() - _LAST_AUTODISCOVER_AT < _AUTODISCOVER_COOLDOWN_SEC:
        return {}
    return discover_printers_on_lan()


def send_gcode_wifi(
    printer_id: str,
    base_url: str,
    api_key: str,
    gcode_path: pathlib.Path,
    start_print: bool = False,
    lang: str = "en",
) -> dict[str, Any]:
    es = lang == "es"
    url = _normalize_url(base_url)
    if not url:
        raise ValueError(
            "No hay dirección Wi-Fi configurada para esta impresora (revisa ⚙️ Papá)."
            if es
            else "No Wi-Fi address is set up for this printer (check ⚙️ Dad)."
        )
    if not gcode_path.exists():
        raise FileNotFoundError(
            f"No se encontró el archivo G-code: {gcode_path.name}"
            if es
            else f"Could not find the G-code file: {gcode_path.name}"
        )

    raw_bytes = gcode_path.read_bytes()
    headers = {"X-Api-Key": api_key} if api_key else {}
    print_flag = "true" if start_print else "false"

    with httpx.Client(timeout=45.0) as client:
        if printer_id == "snapmaker_u1":
            try:
                r = client.post(
                    f"{url}/server/files/upload",
                    headers=headers,
                    files={"file": (gcode_path.name, raw_bytes, "application/octet-stream")},
                    data={"print": print_flag},
                )
                if r.status_code in (200, 201):
                    if es:
                        msg = (
                            "¡Enviado y empezando a imprimir en la Snapmaker U1!"
                            if start_print
                            else "¡Enviado a la lista de la Snapmaker U1! Lista para empezar cuando quieran."
                        )
                    else:
                        msg = (
                            "Sent! Your Snapmaker U1 is starting to print!"
                            if start_print
                            else "Sent to your Snapmaker U1 queue (not heating yet)."
                        )
                    return {
                        "ok": True,
                        "protocol": "moonraker",
                        "started": start_print,
                        "message": msg,
                    }
            except httpx.HTTPError:
                pass

        r = client.post(
            f"{url}/api/files/local",
            headers=headers,
            files={"file": (gcode_path.name, raw_bytes, "application/octet-stream")},
            data={"print": print_flag},
        )
        if r.status_code in (200, 201):
            pname = "Snapmaker U1" if printer_id == "snapmaker_u1" else "Polaroid PlaySmart"
            if es:
                msg = (
                    f"¡Yujuuu! Ya se mandó y está empezando en tu {pname}."
                    if start_print
                    else f"¡Listo! Se guardó en la cola Wi-Fi de tu {pname} (sin calentar todavía)."
                )
            else:
                msg = (
                    f"Yay! Sent and starting now on your {pname}!"
                    if start_print
                    else f"Done! Saved in your {pname} Wi-Fi queue (not heating yet)."
                )
            return {
                "ok": True,
                "protocol": "octoprint",
                "started": start_print,
                "message": msg,
            }
        detail = ""
        try:
            detail = r.json().get("detail") or r.text[:200]
        except Exception:
            detail = r.text[:200]
        if r.status_code == 409:
            raise RuntimeError(
                f"La impresora está ocupada o desconectada: {detail}"
                if es
                else f"The printer is busy or disconnected: {detail}"
            )
        raise RuntimeError(
            f"Error al enviar por Wi-Fi (HTTP {r.status_code}): {detail}"
            if es
            else f"Couldn't send over Wi-Fi (HTTP {r.status_code}): {detail}"
        )


def list_usb_drives(lang: str = "en") -> list[dict[str, str]]:
    """Detecta memorias USB removibles conectadas en Windows."""
    drives: list[dict[str, str]] = []
    if os.name != "nt":
        return drives
    default_label = "Memoria USB" if lang == "es" else "USB Drive"
    try:
        kernel32 = ctypes.windll.kernel32
        buf = ctypes.create_unicode_buffer(512)
        length = kernel32.GetLogicalDriveStringsW(len(buf), buf)
        raw = buf.value[:length]
        for root in [d for d in raw.split("\x00") if d]:
            dtype = kernel32.GetDriveTypeW(root)
            if dtype == 2:  # DRIVE_REMOVABLE
                vol_buf = ctypes.create_unicode_buffer(256)
                ok = kernel32.GetVolumeInformationW(
                    root, vol_buf, len(vol_buf), None, None, None, None, 0
                )
                label = vol_buf.value.strip() if ok and vol_buf.value.strip() else default_label
                drives.append({"root": root, "label": f"{label} ({root.rstrip(chr(92))})"})
    except Exception:
        pass
    return drives


def copy_to_usb(gcode_path: pathlib.Path, drive_root: str, lang: str = "en") -> pathlib.Path:
    es = lang == "es"
    if not gcode_path.exists():
        raise FileNotFoundError(
            "No existe el archivo G-code preparado." if es else "Prepared G-code file not found."
        )
    dest_dir = pathlib.Path(drive_root)
    if not dest_dir.exists():
        raise FileNotFoundError(
            f"La memoria USB '{drive_root}' ya no está conectada."
            if es
            else f"USB drive '{drive_root}' is no longer connected."
        )
    dest = dest_dir / gcode_path.name
    shutil.copy2(gcode_path, dest)
    return dest


def reveal_in_explorer(file_path: pathlib.Path) -> None:
    if os.name == "nt" and file_path.exists():
        subprocess.Popen(["explorer.exe", f"/select,{file_path}"])

"""
Taller & Monitoreo Pro para MiaSlicer (sección Avanzado):
 1. Inventario de Carretes (Spool Tracker) + Calculadora de Costo Real + Alerta de Filamento Bajo
 2. Proxy de Cámara en Vivo (auto-descubre webcams de Moonraker/OctoPrint o URL personalizada)
 3. Alertas al Celular por Telegram Bot API (con foto en vivo opcional al terminar o pausar)
"""

from __future__ import annotations

import json
import pathlib
import time
import urllib.parse
import uuid
from typing import Any

import httpx

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE_DIR = ROOT_DIR / "workspace"
WORKSHOP_PRO_PATH = WORKSPACE_DIR / "workshop_pro.json"


DEFAULT_SPOOLS: list[dict[str, Any]] = [
    {
        "id": "spool_u1_1",
        "name": "PLA Rojo U1 #1",
        "color_hex": "#E72F1D",
        "material": "PLA",
        "total_g": 1000.0,
        "remaining_g": 850.0,
        "price_per_kg": 22.0,
        "assigned_slot": "u1_1",
    },
    {
        "id": "spool_u1_2",
        "name": "PLA Gris U1 #2",
        "color_hex": "#8C9099",
        "material": "PLA",
        "total_g": 1000.0,
        "remaining_g": 900.0,
        "price_per_kg": 22.0,
        "assigned_slot": "u1_2",
    },
    {
        "id": "spool_u1_3",
        "name": "PLA Blanco U1 #3",
        "color_hex": "#FFFFFF",
        "material": "PLA",
        "total_g": 1000.0,
        "remaining_g": 820.0,
        "price_per_kg": 20.0,
        "assigned_slot": "u1_3",
    },
    {
        "id": "spool_u1_4",
        "name": "PLA Naranja U1 #4",
        "color_hex": "#E65100",
        "material": "PLA",
        "total_g": 1000.0,
        "remaining_g": 920.0,
        "price_per_kg": 22.0,
        "assigned_slot": "u1_4",
    },
    {
        "id": "spool_polaroid",
        "name": "PLA Rosa Polaroid",
        "color_hex": "#FF6B9D",
        "material": "PLA",
        "total_g": 1000.0,
        "remaining_g": 780.0,
        "price_per_kg": 22.0,
        "assigned_slot": "polaroid",
    },
]


def _default_state() -> dict[str, Any]:
    return {
        "currency": "USD",
        "spools": [dict(s) for s in DEFAULT_SPOOLS],
        "history": [],
        "cameras": {
            "polaroid_url": "",
            "snapmaker_u1_url": "",
        },
        "alerts": {
            "telegram_enabled": False,
            "telegram_bot_token": "",
            "telegram_chat_id": "",
            "browser_notify": True,
            "notify_on_complete": True,
            "notify_on_pause": True,
        },
    }


def load_workshop_pro() -> dict[str, Any]:
    WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
    data = _default_state()
    if WORKSHOP_PRO_PATH.exists():
        try:
            raw = json.loads(WORKSHOP_PRO_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                if raw.get("currency") in ("USD", "MXN", "EUR"):
                    data["currency"] = raw["currency"]
                if isinstance(raw.get("spools"), list):
                    data["spools"] = raw["spools"]
                if isinstance(raw.get("history"), list):
                    data["history"] = raw["history"][-50:]
                if isinstance(raw.get("cameras"), dict):
                    data["cameras"].update(raw["cameras"])
                if isinstance(raw.get("alerts"), dict):
                    data["alerts"].update(raw["alerts"])
        except Exception:
            pass
    return data


def save_workshop_pro(data: dict[str, Any]) -> dict[str, Any]:
    WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
    WORKSHOP_PRO_PATH.write_text(
        json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return data


def upsert_spool(payload: dict[str, Any]) -> dict[str, Any]:
    st = load_workshop_pro()
    sid = str(payload.get("id") or "").strip() or f"spool_{uuid.uuid4().hex[:8]}"
    slot = str(payload.get("assigned_slot") or "shelf").strip()
    if slot not in ("u1_1", "u1_2", "u1_3", "u1_4", "polaroid", "shelf"):
        slot = "shelf"

    # Si se asigna a una ranura específica, desasignar el carrete anterior en esa misma ranura
    if slot != "shelf":
        for sp in st["spools"]:
            if sp.get("id") != sid and sp.get("assigned_slot") == slot:
                sp["assigned_slot"] = "shelf"

    total_g = max(50.0, min(5000.0, float(payload.get("total_g", 1000.0))))
    rem_g = max(0.0, min(total_g, float(payload.get("remaining_g", total_g))))
    price = max(0.0, min(5000.0, float(payload.get("price_per_kg", 22.0))))
    color = str(payload.get("color_hex") or "#FF5D8F").strip().upper()
    if not color.startswith("#") or len(color) != 7:
        color = "#FF5D8F"

    entry = {
        "id": sid,
        "name": (str(payload.get("name") or "PLA Spool").strip()[:36] or "PLA Spool"),
        "color_hex": color,
        "material": str(payload.get("material") or "PLA").strip()[:16],
        "total_g": round(total_g, 1),
        "remaining_g": round(rem_g, 1),
        "price_per_kg": round(price, 2),
        "assigned_slot": slot,
    }

    replaced = False
    for i, sp in enumerate(st["spools"]):
        if sp.get("id") == sid:
            st["spools"][i] = entry
            replaced = True
            break
    if not replaced:
        st["spools"].append(entry)

    save_workshop_pro(st)
    return st


def delete_spool(spool_id: str) -> dict[str, Any]:
    st = load_workshop_pro()
    st["spools"] = [sp for sp in st["spools"] if sp.get("id") != spool_id]
    save_workshop_pro(st)
    return st


def _find_spool_for_slot(spools: list[dict[str, Any]], slot: str) -> dict[str, Any] | None:
    for sp in spools:
        if sp.get("assigned_slot") == slot:
            return sp
    return None


def estimate_cost_and_warnings(
    printer_id: str,
    filament_g: float,
    filament_per_spool_g: list[float] | None = None,
    lang: str = "es",
) -> dict[str, Any]:
    st = load_workshop_pro()
    spools = st["spools"]
    currency = st.get("currency", "USD")
    sym = "$" if currency in ("USD", "MXN") else "€"

    total_cost = 0.0
    warnings: list[str] = []
    breakdown: list[dict[str, Any]] = []

    if printer_id == "snapmaker_u1" and filament_per_spool_g and sum(filament_per_spool_g) > 0:
        for idx, g_raw in enumerate(filament_per_spool_g[:4]):
            g = float(g_raw or 0.0)
            if g <= 0:
                continue
            sp = _find_spool_for_slot(spools, f"u1_{idx + 1}")
            price_kg = float(sp.get("price_per_kg", 22.0)) if sp else 22.0
            cost = (g / 1000.0) * price_kg
            total_cost += cost
            rem = float(sp.get("remaining_g", 1000.0)) if sp else None
            low = rem is not None and rem < g
            if low and sp:
                warnings.append(
                    f"⚠️ {sp['name']} solo tiene {rem:.0f} g y necesitas {g:.1f} g"
                    if lang == "es"
                    else f"⚠️ {sp['name']} only has {rem:.0f} g left (needs {g:.1f} g)"
                )
            breakdown.append(
                {
                    "slot": f"u1_{idx + 1}",
                    "spool_name": sp["name"] if sp else f"U1 #{idx + 1}",
                    "grams": round(g, 1),
                    "cost": round(cost, 2),
                    "remaining_g": round(rem, 1) if rem is not None else None,
                    "low": low,
                }
            )
    else:
        g = max(0.0, float(filament_g or 0.0))
        slot = "u1_1" if printer_id == "snapmaker_u1" else "polaroid"
        sp = _find_spool_for_slot(spools, slot)
        price_kg = float(sp.get("price_per_kg", 22.0)) if sp else 22.0
        total_cost = (g / 1000.0) * price_kg
        rem = float(sp.get("remaining_g", 1000.0)) if sp else None
        low = rem is not None and rem < g
        if low and sp:
            warnings.append(
                f"⚠️ {sp['name']} solo tiene {rem:.0f} g y necesitas {g:.1f} g"
                if lang == "es"
                else f"⚠️ {sp['name']} only has {rem:.0f} g left (needs {g:.1f} g)"
            )
        breakdown.append(
            {
                "slot": slot,
                "spool_name": sp["name"] if sp else ("Snapmaker U1" if printer_id == "snapmaker_u1" else "Polaroid"),
                "grams": round(g, 1),
                "cost": round(total_cost, 2),
                "remaining_g": round(rem, 1) if rem is not None else None,
                "low": low,
            }
        )

    return {
        "currency": currency,
        "estimated_cost": round(total_cost, 2),
        "cost_label": f"{sym}{total_cost:.2f} {currency}",
        "warnings": warnings,
        "breakdown": breakdown,
    }


def record_print_filament_usage(
    printer_id: str,
    job_name: str,
    filament_g: float,
    filament_per_spool_g: list[float] | None = None,
) -> dict[str, Any]:
    """Descuenta gramos reales de los carretes asignados y registra el gasto en el historial."""
    st = load_workshop_pro()
    spools = st["spools"]
    est = estimate_cost_and_warnings(printer_id, filament_g, filament_per_spool_g)

    for b in est["breakdown"]:
        sp = _find_spool_for_slot(spools, b["slot"])
        if sp and b["grams"] > 0:
            sp["remaining_g"] = round(max(0.0, float(sp.get("remaining_g", 0.0)) - float(b["grams"])), 1)

    total_g = round(sum(float(b["grams"]) for b in est["breakdown"]) or float(filament_g or 0.0), 1)
    if total_g > 0:
        st["history"].append(
            {
                "ts": int(time.time()),
                "date": time.strftime("%Y-%m-%d %H:%M"),
                "printer_id": printer_id,
                "job_name": str(job_name or "Print")[:48],
                "grams": total_g,
                "cost": est["estimated_cost"],
                "currency": est["currency"],
            }
        )
        st["history"] = st["history"][-50:]
        save_workshop_pro(st)
    return st


def update_pro_settings(payload: dict[str, Any]) -> dict[str, Any]:
    st = load_workshop_pro()
    if payload.get("currency") in ("USD", "MXN", "EUR"):
        st["currency"] = payload["currency"]
    if isinstance(payload.get("cameras"), dict):
        for k in ("polaroid_url", "snapmaker_u1_url"):
            if k in payload["cameras"]:
                st["cameras"][k] = str(payload["cameras"][k] or "").strip()
    if isinstance(payload.get("alerts"), dict):
        al = payload["alerts"]
        for k in ("telegram_enabled", "browser_notify", "notify_on_complete", "notify_on_pause"):
            if k in al:
                st["alerts"][k] = bool(al[k])
        for k in ("telegram_bot_token", "telegram_chat_id"):
            if k in al:
                st["alerts"][k] = str(al[k] or "").strip()
    return save_workshop_pro(st)


# =============================================================================
# 2. PROXY DE CÁMARA EN VIVO (Moonraker / OctoPrint / MJPEG Snapshot)
# =============================================================================


def _candidate_camera_urls(printer_id: str, printer_cfg: dict[str, Any], pro_state: dict[str, Any]) -> list[str]:
    cands: list[str] = []
    cam_key = "snapmaker_u1_url" if printer_id == "snapmaker_u1" else "polaroid_url"
    custom = str((pro_state.get("cameras") or {}).get(cam_key, "")).strip()
    if custom:
        cands.append(custom)

    base = str((printer_cfg or {}).get("url", "")).strip().rstrip("/")
    if not base:
        return cands
    parsed = urllib.parse.urlparse(base)
    host = parsed.hostname
    scheme = parsed.scheme or "http"
    if not host:
        return cands

    # Auto-descubrimiento Moonraker webcams para Snapmaker U1
    if printer_id == "snapmaker_u1":
        try:
            r = httpx.get(f"{base}/server/webcams/list", timeout=1.5)
            if r.status_code == 200:
                cams = (r.json().get("result") or {}).get("webcams") or []
                for cam in cams:
                    snap = str(cam.get("snapshot_url") or "").strip()
                    if snap:
                        if snap.startswith("/"):
                            cands.append(f"{scheme}://{host}{snap}")
                            cands.append(f"{base}{snap}")
                        elif snap.startswith("http"):
                            cands.append(snap)
        except Exception:
            pass

    # Rutas estándar de OctoPrint / Klipper / Mainsail / mjpg-streamer
    cands.extend(
        [
            f"{scheme}://{host}:8080/?action=snapshot",
            f"{scheme}://{host}/webcam/?action=snapshot",
            f"{base}/webcam/?action=snapshot",
            f"{scheme}://{host}:8081/?action=snapshot",
        ]
    )
    # Deduplicar manteniendo orden
    seen: set[str] = set()
    uniq: list[str] = []
    for u in cands:
        if u and u not in seen:
            seen.add(u)
            uniq.append(u)
    return uniq


def fetch_camera_snapshot(
    printer_id: str,
    app_config: dict[str, Any],
) -> tuple[bytes | None, str, str]:
    """
    Intenta capturar un frame JPEG real de la cámara de la impresora.
    Devuelve (bytes | None, content_type, source_url_or_error).
    """
    pro = load_workshop_pro()
    p_cfg = app_config.get(printer_id) or {}
    cands = _candidate_camera_urls(printer_id, p_cfg, pro)
    if not cands:
        return None, "", "No printer URL or camera URL configured."

    for url in cands:
        try:
            r = httpx.get(url, timeout=2.5, follow_redirects=True)
            ctype = (r.headers.get("content-type") or "").lower()
            if r.status_code == 200 and r.content and (
                "image/" in ctype or r.content[:2] == b"\xff\xd8" or r.content[:8] == b"\x89PNG\r\n\x1a\n"
            ):
                return r.content, (ctype.split(";")[0] or "image/jpeg"), url
        except Exception:
            continue
    return None, "", "No live webcam snapshot found at configured or standard camera URLs."


# =============================================================================
# 3. ALERTAS AL CELULAR POR TELEGRAM BOT API
# =============================================================================


def send_telegram_alert(
    message: str,
    photo_bytes: bytes | None = None,
    override_token: str | None = None,
    override_chat_id: str | None = None,
) -> dict[str, Any]:
    st = load_workshop_pro()
    alerts = st.get("alerts") or {}
    token = (override_token if override_token is not None else alerts.get("telegram_bot_token", "")).strip()
    chat_id = (override_chat_id if override_chat_id is not None else alerts.get("telegram_chat_id", "")).strip()
    if not token or not chat_id:
        return {"ok": False, "error": "Falta Bot Token o Chat ID de Telegram."}

    try:
        if photo_bytes:
            url = f"https://api.telegram.org/bot{token}/sendPhoto"
            r = httpx.post(
                url,
                data={"chat_id": chat_id, "caption": message[:1000]},
                files={"photo": ("printer_cam.jpg", photo_bytes, "image/jpeg")},
                timeout=8.0,
            )
        else:
            url = f"https://api.telegram.org/bot{token}/sendMessage"
            r = httpx.post(
                url,
                json={"chat_id": chat_id, "text": message[:4000]},
                timeout=8.0,
            )
        body = r.json() if r.content else {}
        if r.status_code == 200 and body.get("ok"):
            return {"ok": True}
        return {"ok": False, "error": str(body.get("description") or f"HTTP {r.status_code}")}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

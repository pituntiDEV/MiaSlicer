"""
Álbum de creaciones "My Toy Box" + Medallas / Stickers desbloqueables para MiaSlicer.

Guarda historial persistente en `workspace/toy_box.json` y miniaturas PNG en
`workspace/toy_box_thumbs/` de forma segura entre hilos.
"""

from __future__ import annotations

import base64
import datetime
import json
import pathlib
import threading
import time
import uuid
from typing import Any

from core.slicer_engine import WORKSPACE_DIR, format_friendly_duration

TOY_BOX_JSON = WORKSPACE_DIR / "toy_box.json"
TOY_BOX_THUMBS_DIR = WORKSPACE_DIR / "toy_box_thumbs"

_LOCK = threading.Lock()

BADGE_DEFS: list[dict[str, str]] = [
    {
        "id": "first_toy",
        "icon": "🌟",
        "title_en": "First Creation!",
        "title_es": "¡Primera Creación!",
        "desc_en": "Prepare your very first 3D toy",
        "desc_es": "Prepara tu primer juguete 3D",
    },
    {
        "id": "rainbow_artist",
        "icon": "🎨",
        "title_en": "Rainbow Artist",
        "title_es": "Artista Arcoíris",
        "desc_en": "Make a multicolor or 3D-painted toy",
        "desc_es": "Crea un juguete multicolor o pintado en 3D",
    },
    {
        "id": "keychain_designer",
        "icon": "🏷️",
        "title_en": "Keychain Designer",
        "title_es": "Diseñadora de Llaveros",
        "desc_en": "Design your own 3D Name Keychain",
        "desc_es": "Diseña tu propio llavero 3D con nombre",
    },
    {
        "id": "gift_friend",
        "icon": "🎁",
        "title_en": "Sharing Friend",
        "title_es": "Amiga Generosa",
        "desc_en": "Multiply a toy (×2, ×3, or ×4) to share",
        "desc_es": "Multiplica un juguete (×2, ×3 o ×4) para regalar",
    },
    {
        "id": "super_maker",
        "icon": "🚀",
        "title_en": "Super Maker",
        "title_es": "Súper Creadora",
        "desc_en": "Collect 5 toys in your Toy Box",
        "desc_es": "Colecciona 5 juguetes en tu Caja de Juguetes",
    },
    {
        "id": "master_creator",
        "icon": "👑",
        "title_en": "3D Queen",
        "title_es": "Reina del 3D",
        "desc_en": "Collect 10 toys in your Toy Box",
        "desc_es": "Colecciona 10 juguetes en tu Caja de Juguetes",
    },
    {
        "id": "doodle_artist",
        "icon": "🖍️",
        "title_en": "Doodle Wizard",
        "title_es": "Maga del Dibujo",
        "desc_en": "Turn a drawing or pixel art into 3D",
        "desc_es": "Convierte un dibujo o pixel art en 3D",
    },
    {
        "id": "craft_chef",
        "icon": "🍪",
        "title_en": "Craft & Play Master",
        "title_es": "Maestra Creativa",
        "desc_en": "Make a cutter, stamp, bookmark, or beads",
        "desc_es": "Crea un cortador, sello, separador o cuentas",
    },
    {
        "id": "studio_inventor",
        "icon": "🪄",
        "title_en": "Studio Inventor",
        "title_es": "Inventora 3D",
        "desc_en": "Try 3 different Magic Studio creators",
        "desc_es": "Prueba 3 creadores del Taller Mágico",
    },
    {
        "id": "puzzle_pro",
        "icon": "🧩",
        "title_en": "Game & Puzzle Pro",
        "title_es": "Maestra de Juegos",
        "desc_en": "Make a 3D Puzzle or Tic-Tac-Toe game",
        "desc_es": "Crea un Rompecabezas 3D o Juego de Gato",
    },
    {
        "id": "photo_magician",
        "icon": "📸",
        "title_en": "Gift Magician",
        "title_es": "Maga de Regalos",
        "desc_en": "Create a Lithophane, Photo Frame, or Treasure Box",
        "desc_es": "Crea una Litofanía, Marco de Foto o Cajita",
    },
    {
        "id": "party_designer",
        "icon": "🎂",
        "title_en": "Party & Style Star",
        "title_es": "Estrella de Fiestas",
        "desc_en": "Make a Cake Topper, Fidget, Glasses, Clip, or Pet Tag",
        "desc_es": "Crea un Adorno de Pastel, Fidget, Lentes, Broche o Plaquita",
    },
]


def _load_db() -> dict[str, Any]:
    if TOY_BOX_JSON.is_file():
        try:
            data = json.loads(TOY_BOX_JSON.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {
                    "unlocked_badges": list(dict.fromkeys(data.get("unlocked_badges") or [])),
                    "items": list(data.get("items") or []),
                }
        except Exception:
            pass
    return {"unlocked_badges": [], "items": []}


def _save_db(db: dict[str, Any]) -> None:
    WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
    TOY_BOX_JSON.write_text(
        json.dumps(db, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def _evaluate_badges(items: list[dict[str, Any]], already_unlocked: list[str]) -> list[str]:
    unlocked = set(already_unlocked)
    total = len(items)
    if total >= 1:
        unlocked.add("first_toy")
    if total >= 5:
        unlocked.add("super_maker")
    if total >= 10:
        unlocked.add("master_creator")
    studio_kinds: set[str] = set()
    for it in items:
        if it.get("is_multicolor") or it.get("has_custom_paint"):
            unlocked.add("rainbow_artist")
        if it.get("is_keychain") or it.get("creator_kind") == "keychain":
            unlocked.add("keychain_designer")
        if int(it.get("copies") or 1) >= 2:
            unlocked.add("gift_friend")
        ck = str(it.get("creator_kind") or "").strip().lower()
        if ck:
            studio_kinds.add(ck)
        elif it.get("is_keychain"):
            studio_kinds.add("keychain")
        if ck in ("doodle", "pixel"):
            unlocked.add("doodle_artist")
        if ck in ("cutter", "stamp", "bookmark", "beads", "pencil", "ruler", "charm", "medal", "sign"):
            unlocked.add("craft_chef")
        if ck in ("puzzle", "tictactoe"):
            unlocked.add("puzzle_pro")
        if ck in ("lithophane", "photoframe", "trinketbox"):
            unlocked.add("photo_magician")
        if ck in ("caketopper", "fidget", "hair_glasses", "pettag", "phonestand"):
            unlocked.add("party_designer")
    if len(studio_kinds) >= 3:
        unlocked.add("studio_inventor")
    return [b["id"] for b in BADGE_DEFS if b["id"] in unlocked]


def _format_badges(unlocked_ids: list[str], lang: str = "en") -> list[dict[str, Any]]:
    uset = set(unlocked_ids)
    out: list[dict[str, Any]] = []
    for b in BADGE_DEFS:
        out.append(
            {
                "id": b["id"],
                "icon": b["icon"],
                "unlocked": b["id"] in uset,
                "title": b["title_es"] if lang == "es" else b["title_en"],
                "desc": b["desc_es"] if lang == "es" else b["desc_en"],
            }
        )
    return out


def _save_thumb_from_data_uri(entry_id: str, data_uri: str | None) -> str | None:
    if not data_uri:
        return None
    try:
        raw_b64 = data_uri.split(",", 1)[1] if "," in data_uri else data_uri
        png_bytes = base64.b64decode(raw_b64)
        TOY_BOX_THUMBS_DIR.mkdir(parents=True, exist_ok=True)
        fname = f"{entry_id}.png"
        (TOY_BOX_THUMBS_DIR / fname).write_bytes(png_bytes)
        return fname
    except Exception:
        return None


def record_sliced_toy(
    *,
    name: str,
    printer_id: str,
    copies: int,
    is_multicolor: bool,
    is_keychain: bool,
    has_custom_paint: bool,
    filament_g: float,
    estimated_seconds: int,
    source_path: str,
    gcode_path: str,
    thumbnail_data_uri: str | None = None,
    job_id: str | None = None,
    creator_kind: str = "",
    lang: str = "en",
) -> dict[str, Any]:
    """Registra una creación recién preparada en My Toy Box y devuelve medallas nuevas."""
    with _LOCK:
        db = _load_db()
        items: list[dict[str, Any]] = db["items"]
        prev_unlocked = list(db["unlocked_badges"])
        now_ts = time.time()
        date_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")

        # Evitar duplicados accidentales si repite el mismo modelo/impresora en < 90 segundos
        existing_idx = None
        for idx, it in enumerate(items[:5]):
            if (
                it.get("source_path") == source_path
                and it.get("printer_id") == printer_id
                and int(it.get("copies") or 1) == int(copies or 1)
                and (now_ts - float(it.get("created_ts") or 0)) < 90.0
            ):
                existing_idx = idx
                break

        entry_id = (
            items[existing_idx]["id"]
            if existing_idx is not None
            else (job_id or f"toy_{int(now_ts)}_{uuid.uuid4().hex[:6]}")
        )
        thumb_file = _save_thumb_from_data_uri(entry_id, thumbnail_data_uri)

        entry: dict[str, Any] = {
            "id": entry_id,
            "name": name or "Toy",
            "created_ts": now_ts,
            "created_date": date_str,
            "printer_id": printer_id,
            "copies": max(1, min(4, int(copies or 1))),
            "is_multicolor": bool(is_multicolor),
            "is_keychain": bool(is_keychain),
            "creator_kind": str(creator_kind or ("keychain" if is_keychain else "")),
            "has_custom_paint": bool(has_custom_paint),
            "filament_g": round(float(filament_g or 0.0), 2),
            "estimated_seconds": int(estimated_seconds or 0),
            "source_path": str(source_path or ""),
            "gcode_path": str(gcode_path or ""),
            "printed": (
                bool(items[existing_idx].get("printed", False))
                if existing_idx is not None
                else False
            ),
            "thumb_file": thumb_file
            or (items[existing_idx].get("thumb_file") if existing_idx is not None else None),
        }

        if existing_idx is not None:
            items[existing_idx] = entry
        else:
            items.insert(0, entry)

        # Conservar hasta 60 creaciones más recientes
        if len(items) > 60:
            items = items[:60]

        new_unlocked_all = _evaluate_badges(items, prev_unlocked)
        newly_unlocked_ids = [bid for bid in new_unlocked_all if bid not in set(prev_unlocked)]

        db["items"] = items
        db["unlocked_badges"] = new_unlocked_all
        _save_db(db)

        newly_unlocked_info = [
            b for b in _format_badges(new_unlocked_all, lang=lang) if b["id"] in newly_unlocked_ids
        ]
        return {
            "entry": entry,
            "newly_unlocked": newly_unlocked_info,
            "unlocked_count": len(new_unlocked_all),
            "total_badges": len(BADGE_DEFS),
        }


def mark_toy_printed(gcode_path: str) -> None:
    if not gcode_path:
        return
    target = str(gcode_path)
    with _LOCK:
        db = _load_db()
        changed = False
        for it in db["items"]:
            if it.get("gcode_path") == target and not it.get("printed"):
                it["printed"] = True
                changed = True
        if changed:
            _save_db(db)


def get_toy_box_state(lang: str = "en") -> dict[str, Any]:
    with _LOCK:
        db = _load_db()
        items_out: list[dict[str, Any]] = []
        for it in db["items"]:
            src = str(it.get("source_path") or "")
            gc = str(it.get("gcode_path") or "")
            tf = it.get("thumb_file")
            thumb_exists = bool(tf and (TOY_BOX_THUMBS_DIR / tf).is_file())
            items_out.append(
                {
                    **it,
                    "thumb_url": f"/api/toy-box/thumb/{tf}" if thumb_exists else None,
                    "source_exists": bool(src and pathlib.Path(src).is_file()),
                    "gcode_exists": bool(gc and pathlib.Path(gc).is_file()),
                    "friendly_time": format_friendly_duration(
                        int(it.get("estimated_seconds") or 0), lang=lang
                    ),
                }
            )
        unlocked_all = _evaluate_badges(db["items"], db["unlocked_badges"])
        badges = _format_badges(unlocked_all, lang=lang)
        return {
            "ok": True,
            "items": items_out,
            "badges": badges,
            "unlocked_count": len(unlocked_all),
            "total_badges": len(BADGE_DEFS),
        }


def delete_toy_box_item(item_id: str) -> bool:
    if not item_id:
        return False
    with _LOCK:
        db = _load_db()
        before = len(db["items"])
        kept: list[dict[str, Any]] = []
        removed_thumb = None
        for it in db["items"]:
            if it.get("id") == item_id:
                removed_thumb = it.get("thumb_file")
            else:
                kept.append(it)
        if len(kept) == before:
            return False
        db["items"] = kept
        _save_db(db)
        if removed_thumb:
            try:
                (TOY_BOX_THUMBS_DIR / removed_thumb).unlink(missing_ok=True)
            except Exception:
                pass
        return True

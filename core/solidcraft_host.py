"""
SolidCraft Web Host & Project Manager for MiaSlicer.

Manages the local installation of the official open-source SolidCraft WebAssembly build
(workspace/solidcraft_web/), saves/loads editable SolidCraft parametric designs in
workspace/solidcraft_projects/, and converts exported 3MF/STL/mesh payloads into
MiaSlicer LoadedModels ready for Polaroid PlaySmart and Snapmaker U1 printing.
"""

from __future__ import annotations

import base64
import json
import pathlib
import re
import shutil
import threading
import time
import zipfile
from typing import Any

import httpx
import numpy as np

from core.advanced_makers import _render_3d_preview_thumb, _save_adv
from core.mesh_loader import LoadedModel, load_model_file
from core.slicer_engine import WORKSPACE_DIR

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
SOLIDCRAFT_VERSION = "0.58.0"
SOLIDCRAFT_WEB_URL = (
    f"https://github.com/tangency-labs/solidcraft/releases/download/"
    f"v{SOLIDCRAFT_VERSION}/solidcraft-web-{SOLIDCRAFT_VERSION}.zip"
)
SOLIDCRAFT_WEB_DIR = WORKSPACE_DIR / "solidcraft_web"
SOLIDCRAFT_PROJECTS_DIR = WORKSPACE_DIR / "solidcraft_projects"
CREATIONS_DIR = WORKSPACE_DIR / "creations"


class _InstallState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.installing: bool = False
        self.progress: float = 0.0
        self.stage: str = ""
        self.error: str | None = None


_INSTALL = _InstallState()


def _slugify(name: str, default: str = "design") -> str:
    s = re.sub(r"[^a-zA-Z0-9_\-\s]+", "", (name or "").strip())
    s = re.sub(r"\s+", "_", s).strip("_").lower()
    return (s[:48] or default)


def is_solidcraft_installed() -> bool:
    if not (SOLIDCRAFT_WEB_DIR / "index.html").is_file():
        return False
    return any(SOLIDCRAFT_WEB_DIR.glob("solidcraft-web-*.wasm"))


def get_installed_version() -> str | None:
    bf = SOLIDCRAFT_WEB_DIR / "build.json"
    if bf.is_file():
        try:
            data = json.loads(bf.read_text(encoding="utf-8"))
            v = str(data.get("version") or "").strip()
            if v:
                return v
        except Exception:
            pass
    return SOLIDCRAFT_VERSION if is_solidcraft_installed() else None


def get_installed_base_version() -> str | None:
    ver = get_installed_version()
    if not ver:
        return None
    return ver.split("-", 1)[0].strip()


def needs_solidcraft_update() -> bool:
    if not is_solidcraft_installed():
        return False
    base = get_installed_base_version()
    return bool(base and base != SOLIDCRAFT_VERSION)


def get_solidcraft_status() -> dict[str, Any]:
    installed = is_solidcraft_installed()
    with _INSTALL.lock:
        installing = _INSTALL.installing
        progress = round(_INSTALL.progress, 1)
        stage = _INSTALL.stage
        error = _INSTALL.error
    projects = list_solidcraft_projects()
    return {
        "installed": installed,
        "version": get_installed_version(),
        "target_version": SOLIDCRAFT_VERSION,
        "update_available": needs_solidcraft_update(),
        "installing": installing,
        "progress": progress,
        "stage": stage,
        "error": error,
        "projects": projects,
    }


def _run_install_worker(force: bool = False) -> None:
    tmp_zip = WORKSPACE_DIR / f"_solidcraft_web_{int(time.time())}.zip"
    tmp_dir = WORKSPACE_DIR / f"_solidcraft_web_stage_{int(time.time())}"
    try:
        WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
        with _INSTALL.lock:
            _INSTALL.progress = 2.0
            _INSTALL.stage = "downloading"
            _INSTALL.error = None

        with httpx.stream("GET", SOLIDCRAFT_WEB_URL, follow_redirects=True, timeout=300.0) as resp:
            resp.raise_for_status()
            total = int(resp.headers.get("content-length") or 0)
            received = 0
            with tmp_zip.open("wb") as fh:
                for chunk in resp.iter_bytes(chunk_size=256 * 1024):
                    if not chunk:
                        continue
                    fh.write(chunk)
                    received += len(chunk)
                    if total > 0:
                        pct = 2.0 + (received / total) * 78.0
                        with _INSTALL.lock:
                            _INSTALL.progress = min(80.0, pct)

        with _INSTALL.lock:
            _INSTALL.progress = 82.0
            _INSTALL.stage = "extracting"

        tmp_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(tmp_zip, "r") as zf:
            members = zf.infolist()
            total_m = max(1, len(members))
            for idx, info in enumerate(members):
                # Guard against zip slip
                dest_path = (tmp_dir / info.filename).resolve()
                if not str(dest_path).startswith(str(tmp_dir.resolve())):
                    continue
                zf.extract(info, tmp_dir)
                if idx % 10 == 0:
                    with _INSTALL.lock:
                        _INSTALL.progress = 82.0 + (idx / total_m) * 14.0

        # Flatten single top-level wrapper folder (e.g. solidcraft-web-0.58.0/)
        src_root = tmp_dir
        entries = list(tmp_dir.iterdir())
        if len(entries) == 1 and entries[0].is_dir() and (entries[0] / "index.html").is_file():
            src_root = entries[0]

        if not (src_root / "index.html").is_file():
            raise RuntimeError("El archivo descargado no contiene index.html de SolidCraft Web.")

        with _INSTALL.lock:
            _INSTALL.progress = 97.0
            _INSTALL.stage = "finalizing"

        backup_dir = WORKSPACE_DIR / f"_solidcraft_web_old_{int(time.time())}"
        if SOLIDCRAFT_WEB_DIR.exists():
            if force:
                shutil.move(str(SOLIDCRAFT_WEB_DIR), str(backup_dir))
            else:
                shutil.rmtree(SOLIDCRAFT_WEB_DIR, ignore_errors=True)
        shutil.move(str(src_root), str(SOLIDCRAFT_WEB_DIR))
        shutil.rmtree(backup_dir, ignore_errors=True)

        with _INSTALL.lock:
            _INSTALL.progress = 100.0
            _INSTALL.stage = "done"
            _INSTALL.installing = False
            _INSTALL.error = None
    except Exception as exc:
        with _INSTALL.lock:
            _INSTALL.installing = False
            _INSTALL.stage = "error"
            _INSTALL.error = str(exc)
    finally:
        try:
            tmp_zip.unlink(missing_ok=True)
        except Exception:
            pass
        shutil.rmtree(tmp_dir, ignore_errors=True)


def start_solidcraft_install(force: bool = False) -> dict[str, Any]:
    if is_solidcraft_installed() and not force:
        return get_solidcraft_status()
    with _INSTALL.lock:
        if _INSTALL.installing:
            return get_solidcraft_status()
        _INSTALL.installing = True
        _INSTALL.progress = 1.0
        _INSTALL.stage = "starting"
        _INSTALL.error = None

    t = threading.Thread(target=_run_install_worker, args=(force,), daemon=True)
    t.start()
    return get_solidcraft_status()


# =============================================================================
# Parametric Project Persistence (workspace/solidcraft_projects/)
# =============================================================================


def list_solidcraft_projects() -> list[dict[str, Any]]:
    SOLIDCRAFT_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    items: list[dict[str, Any]] = []
    for fp in sorted(
        SOLIDCRAFT_PROJECTS_DIR.glob("*.sc.json"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    ):
        proj_id = fp.name[: -len(".sc.json")]
        meta_fp = SOLIDCRAFT_PROJECTS_DIR / f"{proj_id}.meta.json"
        meta: dict[str, Any] = {}
        if meta_fp.is_file():
            try:
                meta = json.loads(meta_fp.read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        st = fp.stat()
        items.append(
            {
                "id": proj_id,
                "name": str(meta.get("name") or proj_id),
                "updated_at": int(meta.get("updated_at") or st.st_mtime),
                "size_kb": round(st.st_size / 1024.0, 1),
                "feature_count": int(meta.get("feature_count") or 0),
                "body_count": int(meta.get("body_count") or 0),
                "engine": "solidcraft",
            }
        )
    return items


def save_solidcraft_project(
    name: str,
    design_text: str,
    *,
    feature_count: int = 0,
    body_count: int = 0,
) -> dict[str, Any]:
    if not isinstance(design_text, str) or not design_text.strip():
        raise ValueError("El diseño de SolidCraft está vacío.")
    # Validate JSON payload
    try:
        parsed = json.loads(design_text)
    except Exception as exc:
        raise ValueError(f"JSON de diseño inválido: {exc}") from exc

    SOLIDCRAFT_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    clean_name = (name or "").strip() or "SolidCraftPart"
    proj_id = _slugify(clean_name, default="solidcraft_part")
    sc_path = SOLIDCRAFT_PROJECTS_DIR / f"{proj_id}.sc.json"
    meta_path = SOLIDCRAFT_PROJECTS_DIR / f"{proj_id}.meta.json"

    if feature_count <= 0 and isinstance(parsed, dict):
        feats = parsed.get("features")
        if isinstance(feats, list):
            feature_count = len(feats)

    now = int(time.time())
    meta = {
        "id": proj_id,
        "name": clean_name,
        "updated_at": now,
        "feature_count": int(feature_count),
        "body_count": int(body_count),
        "engine": "solidcraft",
        "version": get_installed_version() or SOLIDCRAFT_VERSION,
    }
    sc_path.write_text(design_text, encoding="utf-8")
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta


def load_solidcraft_project(proj_id: str) -> dict[str, Any]:
    safe_id = _slugify(proj_id, default="")
    if not safe_id:
        raise FileNotFoundError("Proyecto SolidCraft no encontrado.")
    sc_path = SOLIDCRAFT_PROJECTS_DIR / f"{safe_id}.sc.json"
    if not sc_path.is_file():
        raise FileNotFoundError("Proyecto SolidCraft no encontrado.")
    meta_path = SOLIDCRAFT_PROJECTS_DIR / f"{safe_id}.meta.json"
    meta: dict[str, Any] = {}
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            meta = {}
    return {
        "id": safe_id,
        "name": str(meta.get("name") or safe_id),
        "updated_at": int(meta.get("updated_at") or sc_path.stat().st_mtime),
        "text": sc_path.read_text(encoding="utf-8"),
        "feature_count": int(meta.get("feature_count") or 0),
        "body_count": int(meta.get("body_count") or 0),
    }


def delete_solidcraft_project(proj_id: str) -> None:
    safe_id = _slugify(proj_id, default="")
    if not safe_id:
        return
    (SOLIDCRAFT_PROJECTS_DIR / f"{safe_id}.sc.json").unlink(missing_ok=True)
    (SOLIDCRAFT_PROJECTS_DIR / f"{safe_id}.meta.json").unlink(missing_ok=True)


# =============================================================================
# Exporting SolidCraft 3MF / STL / Mesh Payloads into MiaSlicer LoadedModel
# =============================================================================


def load_solidcraft_export_bytes(
    raw_bytes: bytes,
    *,
    project_name: str = "SolidCraftPart",
    ext: str = ".3mf",
    lang: str = "es",
) -> LoadedModel:
    if not raw_bytes or len(raw_bytes) < 64:
        raise ValueError(
            "El modelo exportado desde SolidCraft está vacío. Crea primero un sólido 3D."
            if lang == "es"
            else "The exported SolidCraft model is empty. Create a 3D solid first."
        )
    clean_ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
    if clean_ext not in (".3mf", ".stl"):
        clean_ext = ".3mf"

    CREATIONS_DIR.mkdir(parents=True, exist_ok=True)
    slug = _slugify(project_name, default="solidcraft_part")
    out_path = CREATIONS_DIR / f"sc_{slug}_{int(time.time())}{clean_ext}"
    out_path.write_bytes(raw_bytes)

    model = load_model_file(out_path, lang=lang)
    model.display_name = (project_name or "SolidCraftPart").strip() or "SolidCraftPart"
    model.creator_kind = "cad"
    if model.thumbnail_png is None and model.pieces:
        try:
            p0 = model.pieces[0]
            model.thumbnail_png = _render_3d_preview_thumb(
                p0.triangles,
                p0.color_ids,
                model.palette_hex or ["#3B82F6"],
            )
        except Exception:
            pass
    return model


def load_solidcraft_mesh_bodies(
    bodies: list[dict[str, Any]],
    *,
    project_name: str = "SolidCraftPart",
    spool_colors: list[str] | None = None,
    lang: str = "es",
) -> LoadedModel:
    """Fallback builder from SolidCraft `model.mesh` JSON bodies (positions + triangle indices)."""
    tri_chunks: list[np.ndarray] = []
    cid_chunks: list[np.ndarray] = []
    palette: list[str] = list(spool_colors or ["#3B82F6", "#E72F1D", "#FFB703", "#52B788"])

    for idx, b in enumerate(bodies or []):
        positions = b.get("positions")
        triangles = b.get("triangles")
        if not positions or not triangles:
            continue
        verts = np.asarray(positions, dtype=np.float32)
        faces = np.asarray(triangles, dtype=np.int32)
        if verts.ndim != 2 or verts.shape[1] != 3 or faces.ndim != 2 or faces.shape[1] != 3:
            continue
        valid = (
            (faces[:, 0] >= 0)
            & (faces[:, 0] < len(verts))
            & (faces[:, 1] >= 0)
            & (faces[:, 1] < len(verts))
            & (faces[:, 2] >= 0)
            & (faces[:, 2] < len(verts))
        )
        faces = faces[valid]
        if len(faces) == 0:
            continue
        tris = verts[faces]
        tri_chunks.append(tris)
        slot = min(4, max(1, (idx % 4) + 1))
        cid_chunks.append(np.full(len(tris), slot, dtype=np.uint8))

    if not tri_chunks:
        raise ValueError(
            "No hay cuerpos sólidos visibles para enviar a MiaSlicer."
            if lang == "es"
            else "No visible solid bodies to send to MiaSlicer."
        )

    all_tris = np.concatenate(tri_chunks, axis=0)
    all_cids = np.concatenate(cid_chunks, axis=0)
    # Place neatly on Z=0 and center X/Y
    mins = all_tris.reshape(-1, 3).min(axis=0)
    maxs = all_tris.reshape(-1, 3).max(axis=0)
    cx = float(0.5 * (mins[0] + maxs[0]))
    cy = float(0.5 * (mins[1] + maxs[1]))
    all_tris[:, :, 0] -= cx
    all_tris[:, :, 1] -= cy
    all_tris[:, :, 2] -= float(mins[2])

    title = (project_name or "SolidCraftPart").strip() or "SolidCraftPart"
    slug = _slugify(title, default="solidcraft_part")
    thumb_png = _render_3d_preview_thumb(all_tris, all_cids, palette)
    return _save_adv(
        stem=f"sc_{slug}",
        title=title,
        tris=all_tris,
        cids=all_cids,
        palette=palette,
        thumb_png=thumb_png,
        creator_kind="cad",
    )


def decode_base64_payload(data_b64: str) -> bytes:
    if not data_b64:
        return b""
    return base64.b64decode(data_b64)


def ensure_solidcraft_cli(*, check_only: bool = False, force: bool = False) -> int:
    """CLI entry point for Instalar_MiaSlicer.bat & Actualizar_MiaSlicer.bat."""
    installed = is_solidcraft_installed()
    cur_ver = get_installed_base_version()
    outdated = installed and cur_ver != SOLIDCRAFT_VERSION

    if installed and not outdated and not force:
        print(f"[OK] SolidCraft Web v{cur_ver} ya esta instalado y actualizado.")
        return 0

    if check_only:
        if not installed:
            print(f"[AVISO] SolidCraft Web v{SOLIDCRAFT_VERSION} no esta instalado todavia.")
            return 2
        print(f"[AVISO] Hay actualizacion de SolidCraft Web: v{cur_ver} -> v{SOLIDCRAFT_VERSION}.")
        return 3

    action = "Actualizando" if installed else "Descargando e instalando"
    print(f"  {action} SolidCraft Web v{SOLIDCRAFT_VERSION} (~98 MB, solo esta vez)...")
    start_solidcraft_install(force=installed or force)

    last_pct = -10
    last_stage = ""
    while True:
        st = get_solidcraft_status()
        pct = int(st.get("progress") or 0)
        stage = str(st.get("stage") or "")
        if stage != last_stage or pct - last_pct >= 10:
            if stage == "downloading":
                print(f"  Descargando SolidCraft Web... {pct}%", flush=True)
            elif stage == "extracting":
                print(f"  Extrayendo archivos locales... {pct}%", flush=True)
            elif stage == "finalizing":
                print("  Finalizando instalacion...", flush=True)
            last_pct = pct
            last_stage = stage
        if not st.get("installing"):
            if st.get("installed") and not st.get("error"):
                print(f"[OK] SolidCraft Web v{SOLIDCRAFT_VERSION} quedo listo en workspace/solidcraft_web/")
                return 0
            print(f"[AVISO] No se pudo descargar SolidCraft Web ahora: {st.get('error') or 'error desconocido'}")
            return 1
        time.sleep(0.5)


if __name__ == "__main__":
    import argparse
    import sys

    parser = argparse.ArgumentParser(description="Gestion local de SolidCraft Web para MiaSlicer")
    parser.add_argument("--check", action="store_true", help="Solo verificar si esta instalado y actualizado")
    parser.add_argument("--ensure", action="store_true", help="Instalar o actualizar si falta o hay nueva version")
    parser.add_argument("--force", action="store_true", help="Reinstalar aunque ya este actualizado")
    cli_args = parser.parse_args()
    sys.exit(ensure_solidcraft_cli(check_only=cli_args.check, force=cli_args.force))

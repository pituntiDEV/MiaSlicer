"""
Generador de perfiles autónomos de OrcaSlicer para MiaSlicer.

Copia los perfiles de Polaroid PlaySmart y extrae/aplana los perfiles oficiales
de Snapmaker U1 desde Snapmaker.opc para que `orca-slicer.exe` en modo CLI
pueda cortar modelos sin depender de herencia (.opc).
"""

from __future__ import annotations

import json
import math
import os
import pathlib
import struct
from typing import Any

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
PROFILES_DIR = ROOT_DIR / "profiles"

POLAROID_SRC_DIR = (
    pathlib.Path(os.environ.get("USERPROFILE", ""))
    / "OneDrive"
    / "Escritorio"
    / "PituntiBot"
    / "orcaslicer_polaroid_playsmart"
)
ORCA_APPDATA = pathlib.Path(os.environ.get("APPDATA", "")) / "OrcaSlicer"
SNAPMAKER_OPC_CANDIDATES = [
    ORCA_APPDATA / "system" / "Snapmaker.opc",
    pathlib.Path(r"C:\Program Files\OrcaSlicer\resources\profiles\Snapmaker.opc"),
]
PLA_MODIFICADO_CANDIDATES = [
    ORCA_APPDATA / "user" / "default" / "filament" / "base" / "PLA Modificado.json",
]


class OpcReader:
    """Lector binario para paquetes ORCZ v2 (.opc) de OrcaSlicer."""

    def __init__(self, raw: bytes) -> None:
        if raw[:4] != b"ZCRO":
            raise ValueError(f"Cabecera OPC inválida: {raw[:4]!r}")
        self.raw = raw
        self.pos = 24
        self.vendor = self._r_str()
        self.version = self._r_str()
        self.keys = [self._r_str() for _ in range(self._r_u64())]
        n_types = self._r_u64()
        self.types = struct.unpack_from(f"<{n_types}H", self.raw, self.pos)
        self.pos += 2 * n_types
        self.enums = [self._r_str() for _ in range(self._r_u64())]

    def _r_u64(self) -> int:
        v = struct.unpack_from("<Q", self.raw, self.pos)[0]
        self.pos += 8
        return v

    def _r_u32(self) -> int:
        v = struct.unpack_from("<I", self.raw, self.pos)[0]
        self.pos += 4
        return v

    def _r_i32(self) -> int:
        v = struct.unpack_from("<i", self.raw, self.pos)[0]
        self.pos += 4
        return v

    def _r_u16(self) -> int:
        v = struct.unpack_from("<H", self.raw, self.pos)[0]
        self.pos += 2
        return v

    def _r_u8(self) -> int:
        v = self.raw[self.pos]
        self.pos += 1
        return v

    def _r_f64(self) -> float:
        v = struct.unpack_from("<d", self.raw, self.pos)[0]
        self.pos += 8
        return v

    def _r_str(self) -> str:
        n = self._r_u64()
        s = self.raw[self.pos : self.pos + n].decode("utf-8", errors="replace")
        self.pos += n
        return s

    @staticmethod
    def _fmt_float(val: float, pct: bool = False) -> str:
        if math.isnan(val):
            return "nil"
        return f"{val:g}%" if pct else f"{val:g}"

    def _read_scalar(self, base_type: int) -> str:
        if base_type == 1:
            return self._fmt_float(self._r_f64(), False)
        if base_type == 2:
            v = self._r_i32()
            return "nil" if v == 2147483647 else str(v)
        if base_type == 3:
            return self._r_str()
        if base_type == 4:
            return self._fmt_float(self._r_f64(), True)
        if base_type == 5:
            val = self._r_f64()
            pct = self._r_u8()
            return self._fmt_float(val, bool(pct))
        if base_type == 6:
            x = self._r_f64()
            y = self._r_f64()
            return f"{x:g}x{y:g}"
        if base_type == 8:
            v = self._r_u8()
            return "nil" if v == 255 else ("1" if v else "0")
        if base_type == 9:
            cnt = self._r_u32()
            vals = [
                "nil" if (idx := self._r_u16()) == 65535 else self.enums[idx]
                for _ in range(cnt)
            ]
            return vals[0] if vals else ""
        raise ValueError(f"Tipo OPC desconocido: {base_type}")

    def parse_subpath(self, subpath: str) -> dict[str, Any]:
        needle = subpath.encode("utf-8")
        idx = self.raw.find(needle)
        if idx == -1:
            raise KeyError(f"No se encontró '{subpath}' en OPC")
        self.pos = idx + len(needle)
        n_opts = self._r_u32()
        out: dict[str, Any] = {}
        for _ in range(n_opts):
            kid = self._r_u16()
            kname = self.keys[kid]
            kt = self.types[kid]
            if kt == 0x4009:
                cnt = self._r_u32()
                out[kname] = [
                    "nil" if (ix := self._r_u16()) == 65535 else self.enums[ix]
                    for _ in range(cnt)
                ]
            elif kt & 0x4000:
                bt = kt & 0x3FFF
                cnt = self._r_u64()
                out[kname] = [self._read_scalar(bt) for _ in range(cnt)]
            else:
                out[kname] = self._read_scalar(kt)
        return out

    def merge_chain(self, subpaths: list[str], overrides: dict[str, Any]) -> dict[str, Any]:
        merged: dict[str, Any] = {}
        for sp in subpaths:
            merged.update(self.parse_subpath(sp))
        merged.update(overrides)
        return merged


def _first_existing(candidates: list[pathlib.Path]) -> pathlib.Path | None:
    for p in candidates:
        if p.exists():
            return p
    return None


def _build_polaroid_profiles() -> None:
    mapping = {
        "Polaroid PlaySmart 0.4 nozzle.json": (
            "polaroid_machine.json",
            {
                "type": "machine",
                "name": "Polaroid PlaySmart 0.4 nozzle",
                "printer_settings_id": "Polaroid PlaySmart 0.4 nozzle",
                "inherits": "",
                "is_custom_defined": "1",
                "from": "User",
            },
        ),
        "0.20mm Standard @Polaroid PlaySmart.json": (
            "polaroid_process.json",
            {
                "type": "process",
                "name": "0.20mm Standard @Polaroid PlaySmart",
                "print_settings_id": "0.20mm Standard @Polaroid PlaySmart",
                "inherits": "",
                "is_custom_defined": "1",
                "from": "User",
                "compatible_printers": ["Polaroid PlaySmart 0.4 nozzle"],
            },
        ),
        "PLA @Polaroid PlaySmart.json": (
            "polaroid_filament.json",
            {
                "type": "filament",
                "name": "PLA @Polaroid PlaySmart",
                "filament_settings_id": ["PLA @Polaroid PlaySmart"],
                "inherits": "",
                "is_custom_defined": "1",
                "from": "User",
                "compatible_printers": ["Polaroid PlaySmart 0.4 nozzle"],
                "cool_plate_temp": ["55"],
                "cool_plate_temp_initial_layer": ["55"],
                "eng_plate_temp": ["55"],
                "eng_plate_temp_initial_layer": ["55"],
                "hot_plate_temp": ["55"],
                "hot_plate_temp_initial_layer": ["55"],
                "textured_plate_temp": ["55"],
                "textured_plate_temp_initial_layer": ["55"],
                "supertack_plate_temp": ["55"],
                "supertack_plate_temp_initial_layer": ["55"],
            },
        ),
    }

    fallback_orca_dirs = {
        "Polaroid PlaySmart 0.4 nozzle.json": ORCA_APPDATA / "user" / "default" / "machine" / "base" / "Polaroid PlaySmart 0.4 nozzle.json",
        "0.20mm Standard @Polaroid PlaySmart.json": ORCA_APPDATA / "user" / "default" / "process" / "base" / "0.20mm Standard @Polaroid PlaySmart.json",
        "PLA @Polaroid PlaySmart.json": ORCA_APPDATA / "user" / "default" / "filament" / "base" / "PLA @Polaroid PlaySmart.json",
    }

    for src_name, (dst_name, overrides) in mapping.items():
        src = POLAROID_SRC_DIR / src_name
        if not src.exists():
            src = fallback_orca_dirs[src_name]
        if not src.exists():
            raise FileNotFoundError(f"No se encontró el perfil Polaroid: {src_name}")
        data = json.loads(src.read_text(encoding="utf-8"))
        data.update(overrides)
        (PROFILES_DIR / dst_name).write_text(
            json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8"
        )


def _build_snapmaker_u1_profiles() -> None:
    opc_path = _first_existing(SNAPMAKER_OPC_CANDIDATES)
    if opc_path is None:
        raise FileNotFoundError("No se encontró Snapmaker.opc en OrcaSlicer.")

    reader = OpcReader(opc_path.read_bytes())

    u1_machine = reader.merge_chain(
        [
            "machine/fdm_common.json",
            "machine/fdm_klipper.json",
            "machine/fdm_toolchanger.json",
            "machine/fdm_U1.json",
            "machine/Snapmaker U1 (0.4 nozzle).json",
        ],
        {
            "type": "machine",
            "name": "Snapmaker U1 (0.4 nozzle)",
            "printer_settings_id": "Snapmaker U1 (0.4 nozzle)",
            "from": "User",
            "is_custom_defined": "1",
            "inherits": "",
            "version": reader.version or "2.4.0.20",
        },
    )

    u1_process = reader.merge_chain(
        [
            "process/fdm_process_common.json",
            "process/fdm_process_U1_common.json",
            "process/fdm_process_U1.json",
            "process/fdm_process_U1_0.20.json",
            "process/0.20 Standard @Snapmaker U1 (0.4 nozzle).json",
        ],
        {
            "type": "process",
            "name": "0.20 Standard @Snapmaker U1 (0.4 nozzle)",
            "print_settings_id": "0.20 Standard @Snapmaker U1 (0.4 nozzle)",
            "from": "User",
            "is_custom_defined": "1",
            "inherits": "",
            "version": reader.version or "2.4.0.20",
            "compatible_printers": ["Snapmaker U1 (0.4 nozzle)"],
        },
    )

    pla_mod = _first_existing(PLA_MODIFICADO_CANDIDATES)
    if pla_mod is not None:
        u1_filament = json.loads(pla_mod.read_text(encoding="utf-8"))
        u1_filament.update(
            {
                "type": "filament",
                "name": "PLA Modificado",
                "filament_settings_id": ["PLA Modificado"],
                "from": "User",
                "is_custom_defined": "1",
                "inherits": "",
                "version": reader.version or "2.4.0.20",
            }
        )
        if not u1_filament.get("filament_density") or u1_filament.get("filament_density") == ["0"]:
            u1_filament["filament_density"] = ["1.24"]
    else:
        u1_filament = reader.merge_chain(
            [
                "filament/fdm_filament_common.json",
                "filament/Generic PLA @U1 0.4 nozzle.json",
            ],
            {
                "type": "filament",
                "name": "Generic PLA @U1 0.4 nozzle",
                "filament_settings_id": ["Generic PLA @U1 0.4 nozzle"],
                "from": "User",
                "is_custom_defined": "1",
                "inherits": "",
                "version": reader.version or "2.4.0.20",
            },
        )
        if not u1_filament.get("filament_density") or u1_filament.get("filament_density") == ["0"]:
            u1_filament["filament_density"] = ["1.24"]

    # Garantizar temperaturas de cama reales para PLA en Snapmaker U1 (60°C en todos los platos)
    # y boquilla 220/215°C para evitar caidas a Cool Plate 35°C en OrcaSlicer CLI
    for plate_key in (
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
    ):
        u1_filament[plate_key] = ["60"]
    u1_filament["nozzle_temperature_initial_layer"] = ["220"]
    u1_filament["nozzle_temperature"] = ["215"]
    u1_filament["temperature_vitrification"] = ["60"]

    (PROFILES_DIR / "snapmaker_u1_machine.json").write_text(
        json.dumps(u1_machine, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (PROFILES_DIR / "snapmaker_u1_process.json").write_text(
        json.dumps(u1_process, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (PROFILES_DIR / "snapmaker_u1_filament.json").write_text(
        json.dumps(u1_filament, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def ensure_profiles(force: bool = False) -> list[pathlib.Path]:
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)
    expected = [
        PROFILES_DIR / "polaroid_machine.json",
        PROFILES_DIR / "polaroid_process.json",
        PROFILES_DIR / "polaroid_filament.json",
        PROFILES_DIR / "snapmaker_u1_machine.json",
        PROFILES_DIR / "snapmaker_u1_process.json",
        PROFILES_DIR / "snapmaker_u1_filament.json",
    ]
    if force or not all(p.exists() for p in expected):
        _build_polaroid_profiles()
        _build_snapmaker_u1_profiles()
    return expected


if __name__ == "__main__":
    files = ensure_profiles(force=True)
    for fp in files:
        data = json.loads(fp.read_text(encoding="utf-8"))
        print(
            f"OK: {fp.name} | type={data.get('type')} | inherits={data.get('inherits')!r} | keys={len(data)}"
        )

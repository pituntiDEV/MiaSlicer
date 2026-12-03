$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$OutZip  = Join-Path $RootDir "MiaSlicer_Para_Otra_PC.zip"

$TempBase = Join-Path $env:TEMP ("MiaSlicer_pkg_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$StageDir = Join-Path $TempBase "MiaSlicer"

try {
    New-Item -ItemType Directory -Path $StageDir -Force | Out-Null

    # 1. Archivos raiz esenciales
    $rootFiles = @(
        "app.py",
        "requirements.txt",
        "config.example.json",
        "Instalar_MiaSlicer.bat",
        "Iniciar_MiaSlicer.bat",
        "Actualizar_MiaSlicer.bat",
        "Crear_Acceso_Escritorio.bat",
        "LEEME_INSTALAR.txt",
        "README.md"
    )
    foreach ($f in $rootFiles) {
        $src = Join-Path $RootDir $f
        if (-not (Test-Path $src)) {
            throw "Falta archivo requerido: $f"
        }
        Copy-Item -Path $src -Destination (Join-Path $StageDir $f) -Force
    }

    # 2. Carpetas de codigo, perfiles y frontend (sin __pycache__ ni workspace/Impresiones_Listas)
    $dirsToCopy = @("core", "profiles", "scripts", "static")
    foreach ($d in $dirsToCopy) {
        $srcDir = Join-Path $RootDir $d
        if (-not (Test-Path $srcDir)) {
            throw "Falta carpeta requerida: $d"
        }
        $files = Get-ChildItem -Path $srcDir -Recurse -File | Where-Object {
            $_.FullName -notmatch "\\__pycache__\\" -and $_.Extension -ne ".pyc"
        }
        foreach ($item in $files) {
            $rel = $item.FullName.Substring($RootDir.Length).TrimStart("\")
            $dst = Join-Path $StageDir $rel
            $dstParent = Split-Path $dst -Parent
            if (-not (Test-Path $dstParent)) {
                New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
            }
            Copy-Item -Path $item.FullName -Destination $dst -Force
        }
    }

    # 3. config.json limpio (conserva IPs de impresoras, colores e idioma; quita rutas de usuario local)
    $srcCfg = Join-Path $RootDir "config.json"
    if (Test-Path $srcCfg) {
        $cfg = Get-Content $srcCfg -Raw -Encoding UTF8 | ConvertFrom-Json
        $cfg.watch_folders = @("%USERPROFILE%\Downloads")
        $cfg.orca_exe = "C:\Program Files\OrcaSlicer\orca-slicer.exe"
        $jsonOut = $cfg | ConvertTo-Json -Depth 10
        [System.IO.File]::WriteAllText((Join-Path $StageDir "config.json"), $jsonOut, (New-Object System.Text.UTF8Encoding($false)))
    }

    if (Test-Path $OutZip) {
        Remove-Item -Path $OutZip -Force
    }

    Compress-Archive -Path $StageDir -DestinationPath $OutZip -CompressionLevel Optimal -Force

    $sizeMb = [math]::Round((Get-Item $OutZip).Length / 1MB, 2)
    Write-Host "[OK] Paquete creado: $OutZip ($sizeMb MB)" -ForegroundColor Green
}
finally {
    if (Test-Path $TempBase) {
        Remove-Item -Path $TempBase -Recurse -Force -ErrorAction SilentlyContinue
    }
}

param(
    [switch]$NoLaunch,
    [switch]$CheckOnly
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ReqFile = Join-Path $RootDir "requirements.txt"
$VenvDir = Join-Path $RootDir ".venv"
$VenvPy  = Join-Path $VenvDir "Scripts\python.exe"
$ConfigPath = Join-Path $RootDir "config.json"

function Write-Step($num, $text) {
    Write-Host ""
    Write-Host "[$num/6] $text" -ForegroundColor Cyan
}

function Write-Ok($text) {
    Write-Host "  [OK] $text" -ForegroundColor Green
}

function Write-Warn($text) {
    Write-Host "  [AVISO] $text" -ForegroundColor Yellow
}

function Write-Err($text) {
    Write-Host "  [ERROR] $text" -ForegroundColor Red
}

function Refresh-EnvPath {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $parts = @()
    if ($machinePath) { $parts += $machinePath }
    if ($userPath) { $parts += $userPath }
    $env:Path = ($parts -join ";")
}

function Test-PythonExe($exePath) {
    if (-not $exePath) { return $false }
    if (-not (Test-Path $exePath)) { return $false }
    if ($exePath -like "*\WindowsApps\*") { return $false }
    try {
        $ver = & $exePath -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null
        if ($LASTEXITCODE -ne 0 -or -not $ver) { return $false }
        $parts = $ver.Trim().Split(".")
        $maj = [int]$parts[0]
        $min = [int]$parts[1]
        return ($maj -eq 3 -and $min -ge 10)
    } catch {
        return $false
    }
}

function Find-RealPython {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python312\python.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python313\python.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python311\python.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Python\Python310\python.exe"),
        (Join-Path $env:ProgramFiles "Python312\python.exe"),
        (Join-Path $env:ProgramFiles "Python313\python.exe"),
        (Join-Path $env:ProgramFiles "Python311\python.exe"),
        (Join-Path $env:ProgramFiles "Python310\python.exe"),
        "C:\Python312\python.exe",
        "C:\Python313\python.exe",
        "C:\Python311\python.exe"
    )

    foreach ($c in $candidates) {
        if (Test-PythonExe $c) {
            return $c
        }
    }

    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        try {
            $resolved = & py -3 -c "import sys; print(sys.executable)" 2>$null
            if ($LASTEXITCODE -eq 0 -and $resolved) {
                $r = $resolved.Trim()
                if (Test-PythonExe $r) {
                    return $r
                }
            }
        } catch {}
    }

    $pyCmds = Get-Command python -All -ErrorAction SilentlyContinue
    foreach ($cmd in $pyCmds) {
        if (Test-PythonExe $cmd.Source) {
            return $cmd.Source
        }
    }

    return $null
}

function Find-OrcaExe {
    $candidates = @()

    if (Test-Path $ConfigPath) {
        try {
            $cfg = Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($cfg.orca_exe) {
                $expanded = [Environment]::ExpandEnvironmentVariables([string]$cfg.orca_exe)
                $candidates += $expanded
            }
        } catch {}
    }

    $candidates += (Join-Path $RootDir "OrcaSlicer\orca-slicer.exe")
    $candidates += (Join-Path $env:ProgramFiles "OrcaSlicer\orca-slicer.exe")
    $candidates += "C:\Program Files\OrcaSlicer\orca-slicer.exe"
    if (${env:ProgramFiles(x86)}) {
        $candidates += (Join-Path ${env:ProgramFiles(x86)} "OrcaSlicer\orca-slicer.exe")
    }
    $candidates += (Join-Path $env:LOCALAPPDATA "Programs\OrcaSlicer\orca-slicer.exe")

    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) {
            return (Resolve-Path $c).Path
        }
    }

    $w = Get-Command orca-slicer -ErrorAction SilentlyContinue
    if ($w -and $w.Source -and (Test-Path $w.Source)) {
        return $w.Source
    }

    return $null
}

# ------------------------------------------------------------------
# 1. Verificar archivos esenciales del proyecto
# ------------------------------------------------------------------
Write-Step 1 "Verificando archivos de MiaSlicer..."

$requiredFiles = @(
    "app.py",
    "requirements.txt",
    "static\index.html",
    "profiles\polaroid_machine.json",
    "profiles\polaroid_process.json",
    "profiles\polaroid_filament.json",
    "profiles\snapmaker_u1_machine.json",
    "profiles\snapmaker_u1_process.json",
    "profiles\snapmaker_u1_filament.json"
)

$missing = @()
foreach ($rel in $requiredFiles) {
    if (-not (Test-Path (Join-Path $RootDir $rel))) {
        $missing += $rel
    }
}

if ($missing.Count -gt 0) {
    Write-Err "Faltan archivos importantes dentro de la carpeta de MiaSlicer:"
    foreach ($m in $missing) {
        Write-Host "    - $m" -ForegroundColor Red
    }
    Write-Host "  Copia la carpeta completa (o usa MiaSlicer_Para_Otra_PC.zip)." -ForegroundColor Yellow
    exit 1
}
Write-Ok "Todos los archivos y perfiles de impresoras estan completos."

# ------------------------------------------------------------------
# 2. Verificar o instalar Python 3.10+
# ------------------------------------------------------------------
Write-Step 2 "Verificando Python 3..."

$PythonExe = Find-RealPython
if ($PythonExe) {
    $pyVer = (& $PythonExe --version 2>&1) -join " "
    Write-Ok "Encontrado: $pyVer ($PythonExe)"
} elseif ($CheckOnly) {
    Write-Warn "Python 3.10+ no esta instalado en esta laptop."
} else {
    Write-Warn "No se encontro Python 3.10+ en esta laptop."
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "  Instalando Python 3.12 automaticamente con winget..." -ForegroundColor White
        Write-Host "  (Esto puede tardar 1-2 minutos; acepta si Windows pide permiso)" -ForegroundColor Gray
        & winget install --id Python.Python.3.12 -e --source winget --accept-package-agreements --accept-source-agreements
        Refresh-EnvPath
        Start-Sleep -Seconds 2
        $PythonExe = Find-RealPython
    }

    if (-not $PythonExe) {
        Write-Err "No se pudo instalar Python automaticamente."
        Write-Host "  1. Descarga Python 3.12 desde: https://www.python.org/downloads/windows/" -ForegroundColor Yellow
        Write-Host "  2. Al instalarlo, marca la casilla 'Add python.exe to PATH'." -ForegroundColor Yellow
        Write-Host "  3. Luego vuelve a ejecutar Instalar_MiaSlicer.bat." -ForegroundColor Yellow
        exit 1
    }
    $pyVer = (& $PythonExe --version 2>&1) -join " "
    Write-Ok "Python instalado correctamente: $pyVer"
}

# ------------------------------------------------------------------
# 3. Crear entorno virtual (.venv) e instalar librerias
# ------------------------------------------------------------------
Write-Step 3 "Preparando entorno Python y librerias (uvicorn, httpx, numpy, pillow)..."

if ($CheckOnly) {
    if ($PythonExe) {
        $checkPy = if (Test-Path $VenvPy) { $VenvPy } else { $PythonExe }
        & $checkPy -c "import uvicorn, httpx, numpy, PIL; print('OK')" 2>$null
        if ($LASTEXITCODE -eq 0) {
            Write-Ok "Librerias verificadas en: $checkPy"
        } else {
            Write-Warn "Faltan librerias de Python (uvicorn, httpx, numpy, pillow)."
        }
    }
} else {
    $venvOk = $false
    if (Test-Path $VenvPy) {
        try {
            & $VenvPy -c "import sys; print(sys.version)" *> $null
            if ($LASTEXITCODE -eq 0) {
                $venvOk = $true
            }
        } catch {}
    }

    if (-not $venvOk) {
        if (Test-Path $VenvDir) {
            Write-Warn "Recreando entorno .venv para esta computadora..."
            Remove-Item -Recurse -Force $VenvDir -ErrorAction SilentlyContinue
        }
        Write-Host "  Creando entorno virtual local (.venv)..." -ForegroundColor White
        & $PythonExe -m venv $VenvDir
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $VenvPy)) {
            Write-Err "No se pudo crear el entorno virtual (.venv)."
            exit 1
        }
    }

    Write-Host "  Instalando dependencias de requirements.txt..." -ForegroundColor White
    & $VenvPy -m pip install --upgrade pip --disable-pip-version-check --quiet 2>$null
    & $VenvPy -m pip install -r $ReqFile --disable-pip-version-check
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Error al instalar librerias con pip. Verifica tu conexion a Internet."
        exit 1
    }

    & $VenvPy -c "import uvicorn, httpx, numpy, PIL; print('DEPS_OK')"
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Las librerias no se pudieron importar correctamente."
        exit 1
    }
    Write-Ok "Todas las librerias de Python quedaron listas en .venv"
}

# ------------------------------------------------------------------
# 4. Verificar o instalar OrcaSlicer (motor de corte 3D)
# ------------------------------------------------------------------
Write-Step 4 "Verificando OrcaSlicer (motor de corte 3D)..."

$OrcaExe = Find-OrcaExe
$orcaMissing = $false

if ($OrcaExe) {
    Write-Ok "OrcaSlicer encontrado: $OrcaExe"
} elseif ($CheckOnly) {
    Write-Warn "OrcaSlicer NO esta instalado."
    $orcaMissing = $true
} else {
    Write-Warn "No se encontro OrcaSlicer en esta laptop."
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "  Instalando OrcaSlicer automaticamente con winget..." -ForegroundColor White
        Write-Host "  (Acepta la ventana de permisos de Windows si aparece)" -ForegroundColor Gray
        & winget install --id SoftFever.OrcaSlicer -e --source winget --accept-package-agreements --accept-source-agreements
        Refresh-EnvPath
        Start-Sleep -Seconds 2
        $OrcaExe = Find-OrcaExe
    }

    if ($OrcaExe) {
        Write-Ok "OrcaSlicer instalado correctamente: $OrcaExe"
    } else {
        $orcaMissing = $true
        Write-Warn "No se pudo instalar OrcaSlicer automaticamente."
        Write-Host "  Descargalo e instalalo manualmente desde:" -ForegroundColor Yellow
        Write-Host "    https://github.com/OrcaSlicer/OrcaSlicer/releases" -ForegroundColor Yellow
        Write-Host "  (MiaSlicer abrira sin problema, pero necesita OrcaSlicer para preparar/cortar los juguetes)." -ForegroundColor Yellow
    }
}

# Crear config.json desde config.example.json si es instalacion nueva desde GitHub
$ExampleConfig = Join-Path $RootDir "config.example.json"
if (-not $CheckOnly -and -not (Test-Path $ConfigPath) -and (Test-Path $ExampleConfig)) {
    Copy-Item -Path $ExampleConfig -Destination $ConfigPath -Force
    Write-Ok "config.json inicial creado desde config.example.json."
}

# Ajustar config.json para esta PC (ruta de OrcaSlicer y carpetas validas)
if (-not $CheckOnly -and (Test-Path $ConfigPath)) {
    try {
        $cfg = Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $changed = $false

        if ($OrcaExe -and $cfg.orca_exe -ne $OrcaExe) {
            $cfg | Add-Member -MemberType NoteProperty -Name "orca_exe" -Value $OrcaExe -Force
            $changed = $true
        }

        if ($cfg.watch_folders) {
            $cleanFolders = @()
            foreach ($f in $cfg.watch_folders) {
                $fs = [string]$f
                $exp = [Environment]::ExpandEnvironmentVariables($fs)
                # Conservar variables como %USERPROFILE%\Downloads y carpetas que existan en esta PC
                if ($fs -like "*%*" -or (Test-Path $exp)) {
                    $cleanFolders += $fs
                }
            }
            if ($cleanFolders.Count -eq 0) {
                $cleanFolders = @("%USERPROFILE%\Downloads")
            }
            if (($cleanFolders -join "|") -ne (($cfg.watch_folders | ForEach-Object { [string]$_ }) -join "|")) {
                $cfg.watch_folders = $cleanFolders
                $changed = $true
            }
        }

        if ($changed) {
            $jsonOut = $cfg | ConvertTo-Json -Depth 10
            [System.IO.File]::WriteAllText($ConfigPath, $jsonOut, (New-Object System.Text.UTF8Encoding($false)))
            Write-Ok "config.json actualizado automaticamente para esta laptop."
        }
    } catch {
        Write-Warn "No se pudo actualizar config.json automaticamente (no afecta el funcionamiento)."
    }
}

# ------------------------------------------------------------------
# 5. Verificar o descargar SolidCraft Web (Motor CAD B-Rep offline)
# ------------------------------------------------------------------
Write-Step 5 "Verificando motor CAD 3D SolidCraft (WebAssembly offline)..."

$scPy = if (Test-Path $VenvPy) { $VenvPy } else { $PythonExe }
if ($scPy) {
    Push-Location $RootDir
    try {
        if ($CheckOnly) {
            & $scPy -m core.solidcraft_host --check
        } else {
            & $scPy -m core.solidcraft_host --ensure
            if ($LASTEXITCODE -ne 0) {
                Write-Warn "SolidCraft Web no se pudo descargar ahora (puedes instalarlo luego en 1 clic dentro de 'Diseno CAD')."
            }
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Warn "Se omitio SolidCraft Web porque falta Python."
}

# ------------------------------------------------------------------
# 6. Crear acceso directo en el Escritorio
# ------------------------------------------------------------------
Write-Step 6 "Creando acceso directo en el Escritorio..."

if ($CheckOnly) {
    Write-Ok "Modo verificacion: se omitio crear el acceso directo."
} else {
    try {
        $ws = New-Object -ComObject WScript.Shell
        $desk = [Environment]::GetFolderPath("Desktop")
        $lnkPath = Join-Path $desk "MiaSlicer.lnk"
        $lnk = $ws.CreateShortcut($lnkPath)
        $lnk.TargetPath = Join-Path $RootDir "Iniciar_MiaSlicer.bat"
        $lnk.WorkingDirectory = $RootDir
        $lnk.WindowStyle = 7
        $lnk.Description = "MiaSlicer - Taller 3D facil para Mia"
        $lnk.IconLocation = (Join-Path $RootDir "static\icon.ico") + ",0"
        $lnk.Save()
        Write-Ok "Acceso directo creado en el Escritorio: MiaSlicer"
    } catch {
        Write-Warn "No se pudo crear el acceso directo automaticamente. Puedes usar Crear_Acceso_Escritorio.bat."
    }
}

Write-Host ""
Write-Host "=========================================================" -ForegroundColor Green
if ($orcaMissing) {
    Write-Host "  Instalacion casi lista (falta instalar OrcaSlicer)" -ForegroundColor Yellow
} else {
    Write-Host "  LISTO! MiaSlicer quedo instalado en esta laptop" -ForegroundColor Green
}
Write-Host "=========================================================" -ForegroundColor Green
Write-Host "  Para abrirlo: haz doble clic en el icono 'MiaSlicer' del Escritorio"
Write-Host "  (o en Iniciar_MiaSlicer.bat dentro de esta carpeta)."

if (-not $CheckOnly -and -not $NoLaunch) {
    Write-Host ""
    $ans = Read-Host "Quieres abrir MiaSlicer ahora mismo? [S/N]"
    if ($ans -match "^[sSyY]") {
        Start-Process -FilePath (Join-Path $RootDir "Iniciar_MiaSlicer.bat") -WorkingDirectory $RootDir
    }
}

exit 0

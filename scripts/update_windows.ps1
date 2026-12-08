$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RootDir   = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$RepoOwner = if ($env:MIASLICER_OWNER) { $env:MIASLICER_OWNER } else { "pituntiDEV" }
$RepoName  = if ($env:MIASLICER_REPO)  { $env:MIASLICER_REPO }  else { "MiaSlicer" }
$Branch    = if ($env:MIASLICER_BRANCH) { $env:MIASLICER_BRANCH } else { "main" }

Write-Host "Actualizando MiaSlicer desde GitHub ($RepoOwner/$RepoName)..." -ForegroundColor Cyan

$updated = $false
$gitCmd = Get-Command git -ErrorAction SilentlyContinue
if ($gitCmd -and (Test-Path (Join-Path $RootDir ".git"))) {
    Push-Location $RootDir
    try {
        & git pull --ff-only origin $Branch
        if ($LASTEXITCODE -eq 0) {
            $updated = $true
            Write-Host "[OK] Actualizado correctamente con git pull." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
}

if (-not $updated) {
    $zipUrl = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$Branch.zip"
    $tmpBase = Join-Path $env:TEMP ("MiaSlicer_upd_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    $zipPath = Join-Path $tmpBase "MiaSlicer.zip"
    $extDir  = Join-Path $tmpBase "extracted"
    try {
        New-Item -ItemType Directory -Path $tmpBase -Force | Out-Null
        Write-Host "Descargando la version mas reciente..." -ForegroundColor Yellow
        Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing
        Expand-Archive -Path $zipPath -DestinationPath $extDir -Force
        $inner = Get-ChildItem -Path $extDir -Directory | Select-Object -First 1
        if (-not $inner) { throw "ZIP de actualizacion invalido." }

        $files = Get-ChildItem -Path $inner.FullName -Recurse -File
        foreach ($item in $files) {
            $rel = $item.FullName.Substring($inner.FullName.Length).TrimStart("\")
            if ($rel -ieq "config.json" -and (Test-Path (Join-Path $RootDir "config.json"))) {
                continue
            }
            $dst = Join-Path $RootDir $rel
            $dstParent = Split-Path $dst -Parent
            if (-not (Test-Path $dstParent)) {
                New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
            }
            Copy-Item -Path $item.FullName -Destination $dst -Force
        }
        Write-Host "[OK] Archivos de MiaSlicer actualizados (se conservaron tus ajustes y juguetes)." -ForegroundColor Green
    } catch {
        Write-Host "[ERROR] No se pudo descargar la actualizacion: $_" -ForegroundColor Red
        exit 1
    } finally {
        if (Test-Path $tmpBase) {
            Remove-Item -Path $tmpBase -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

# Actualizar librerias si existe .venv local
$VenvPy = Join-Path $RootDir ".venv\Scripts\python.exe"
$ReqFile = Join-Path $RootDir "requirements.txt"
$PyForTools = $null
if ((Test-Path $VenvPy) -and (Test-Path $ReqFile)) {
    Write-Host "Verificando librerias Python..." -ForegroundColor Cyan
    & $VenvPy -m pip install -r $ReqFile --disable-pip-version-check --quiet
    $PyForTools = $VenvPy
} else {
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pyCmd) { $PyForTools = $pyCmd.Source }
}

# Instalar o actualizar motor CAD B-Rep SolidCraft Web (conserva tus proyectos en workspace/solidcraft_projects/)
if ($PyForTools -and (Test-Path (Join-Path $RootDir "core\solidcraft_host.py"))) {
    Write-Host "Verificando motor CAD 3D SolidCraft Web..." -ForegroundColor Cyan
    Push-Location $RootDir
    try {
        & $PyForTools -m core.solidcraft_host --ensure
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[AVISO] No se pudo descargar SolidCraft ahora; podras instalarlo luego desde 'Diseno CAD' en MiaSlicer." -ForegroundColor Yellow
        }
    } finally {
        Pop-Location
    }
}

# Cerrar cualquier instancia vieja de MiaSlicer en segundo plano para que cargue la nueva version
try {
    $conns = Get-NetTCPConnection -LocalPort 8420 -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $c.OwningProcess) -ErrorAction SilentlyContinue
        if ($p -and $p.CommandLine -like "*app.py*") {
            Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
            Write-Host "[OK] Se cerro la version anterior en segundo plano para aplicar la actualizacion." -ForegroundColor Yellow
        }
    }
} catch {}

Write-Host ""
Write-Host "LISTO! MiaSlicer esta actualizado a la ultima version." -ForegroundColor Green
Write-Host "Ahora abre MiaSlicer desde el icono del Escritorio." -ForegroundColor White
exit 0

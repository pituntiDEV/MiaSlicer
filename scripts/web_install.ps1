# Instalador online en 1 linea para MiaSlicer (Windows 10/11)
# Uso en PowerShell (sin USB y sin necesitar Git):
#   irm https://raw.githubusercontent.com/pituntiDEV/MiaSlicer/main/scripts/web_install.ps1 | iex

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoOwner  = if ($env:MIASLICER_OWNER) { $env:MIASLICER_OWNER } else { "pituntiDEV" }
$RepoName   = if ($env:MIASLICER_REPO)  { $env:MIASLICER_REPO }  else { "MiaSlicer" }
$Branch     = if ($env:MIASLICER_BRANCH) { $env:MIASLICER_BRANCH } else { "main" }
$InstallDir = if ($env:MIASLICER_DIR)   { $env:MIASLICER_DIR }   else { Join-Path $env:USERPROFILE "MiaSlicer" }

Write-Host ""
Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  MiaSlicer - Instalador Online desde GitHub" -ForegroundColor Cyan
Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  Repositorio : https://github.com/$RepoOwner/$RepoName ($Branch)"
Write-Host "  Carpeta     : $InstallDir"
Write-Host ""

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
$usedGit = $false

if ($gitCmd) {
    $repoUrl = "https://github.com/$RepoOwner/$RepoName.git"
    if (Test-Path (Join-Path $InstallDir ".git")) {
        Write-Host "[Descarga] Actualizando instalacion existente con git pull..." -ForegroundColor Yellow
        Push-Location $InstallDir
        try {
            & git pull --ff-only origin $Branch
            if ($LASTEXITCODE -eq 0) { $usedGit = $true }
        } finally {
            Pop-Location
        }
    } elseif (-not (Test-Path $InstallDir)) {
        Write-Host "[Descarga] Clonando MiaSlicer con git..." -ForegroundColor Yellow
        & git clone --depth 1 --branch $Branch $repoUrl $InstallDir
        if ($LASTEXITCODE -eq 0) { $usedGit = $true }
    }
}

if (-not $usedGit) {
    $zipUrl = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$Branch.zip"
    $tmpBase = Join-Path $env:TEMP ("MiaSlicer_web_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    $zipPath = Join-Path $tmpBase "MiaSlicer.zip"
    $extDir  = Join-Path $tmpBase "extracted"

    try {
        New-Item -ItemType Directory -Path $tmpBase -Force | Out-Null
        Write-Host "[Descarga] Bajando paquete desde GitHub (sin necesitar Git)..." -ForegroundColor Yellow
        Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing

        Write-Host "[Descarga] Extrayendo archivos en $InstallDir ..." -ForegroundColor Yellow
        Expand-Archive -Path $zipPath -DestinationPath $extDir -Force

        $inner = Get-ChildItem -Path $extDir -Directory | Select-Object -First 1
        if (-not $inner) {
            throw "El archivo ZIP descargado de GitHub esta vacio."
        }

        if (-not (Test-Path $InstallDir)) {
            New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
        }

        # Copiar archivos sin sobreescribir config.json, workspace/ ni Impresiones_Listas/
        $items = Get-ChildItem -Path $inner.FullName -Recurse -File
        foreach ($item in $items) {
            $rel = $item.FullName.Substring($inner.FullName.Length).TrimStart("\")
            if ($rel -ieq "config.json" -and (Test-Path (Join-Path $InstallDir "config.json"))) {
                continue
            }
            $dst = Join-Path $InstallDir $rel
            $dstParent = Split-Path $dst -Parent
            if (-not (Test-Path $dstParent)) {
                New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
            }
            Copy-Item -Path $item.FullName -Destination $dst -Force
        }
        Write-Host "  [OK] Archivos listos en $InstallDir" -ForegroundColor Green
    } finally {
        if (Test-Path $tmpBase) {
            Remove-Item -Path $tmpBase -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

$installer = Join-Path $InstallDir "scripts\install_windows.ps1"
if (-not (Test-Path $installer)) {
    throw "No se encontro scripts\install_windows.ps1 dentro de $InstallDir"
}

Write-Host ""
Write-Host "[Instalacion] Ejecutando instalador automatico de dependencias..." -ForegroundColor Cyan
& powershell -NoProfile -ExecutionPolicy Bypass -File $installer

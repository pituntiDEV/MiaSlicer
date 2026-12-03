@echo off
setlocal
chcp 65001 >nul
title Instalador de MiaSlicer
cd /d "%~dp0"

echo =========================================================
echo   Instalador Automatico de MiaSlicer
echo =========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install_windows.ps1" %*
set "RC=%errorlevel%"
echo.
if not "%RC%"=="0" (
    echo La instalacion termino con advertencias o errores (codigo %RC%).
)
pause
exit /b %RC%

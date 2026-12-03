@echo off
setlocal
chcp 65001 >nul
title Actualizar MiaSlicer desde GitHub
cd /d "%~dp0"

echo =========================================================
echo   Actualizar MiaSlicer desde GitHub
echo =========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\update_windows.ps1"
echo.
pause

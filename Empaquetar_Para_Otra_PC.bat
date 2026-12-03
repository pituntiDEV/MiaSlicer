@echo off
setlocal
chcp 65001 >nul
title Empaquetar MiaSlicer para otra laptop
cd /d "%~dp0"

echo =========================================================
echo   Creando paquete limpio MiaSlicer_Para_Otra_PC.zip ...
echo =========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\package_portable.ps1"
set "RC=%errorlevel%"
echo.
if "%RC%"=="0" (
    echo Copia "MiaSlicer_Para_Otra_PC.zip" a la otra laptop,
    echo descomprimelo y haz doble clic en "Instalar_MiaSlicer.bat".
) else (
    echo Hubo un error al crear el paquete (codigo %RC%).
)
pause
exit /b %RC%

@echo off
setlocal
chcp 65001 >nul
title MiaSlicer — 3D Toy Workshop / Taller 3D
cd /d "%~dp0"

set "PY_CMD="
set "PY_IS_LAUNCHER="

call :try_exe "%~dp0.venv\Scripts\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%LOCALAPPDATA%\Programs\Python\Python310\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%ProgramFiles%\Python312\python.exe"
if defined PY_CMD goto :run_app

call :try_exe "%ProgramFiles%\Python313\python.exe"
if defined PY_CMD goto :run_app

py -3 -c "import uvicorn, httpx, numpy, PIL" >nul 2>&1
if not errorlevel 1 (
    set "PY_CMD=py"
    set "PY_IS_LAUNCHER=1"
    goto :run_app
)

python -c "import uvicorn, httpx, numpy, PIL" >nul 2>&1
if not errorlevel 1 (
    set "PY_CMD=python"
    goto :run_app
)

echo =========================================================
echo   Falta instalar MiaSlicer en esta laptop
echo =========================================================
echo.
echo   No se encontro Python 3 o faltan las librerias necesarias
echo   (uvicorn, httpx, numpy, pillow).
echo.
echo   Solucion: ejecuta "Instalar_MiaSlicer.bat" una sola vez
echo   y luego vuelve a abrir MiaSlicer.
echo.
if not exist "%~dp0Instalar_MiaSlicer.bat" (
    pause
    exit /b 1
)
set "RUN_INST="
set /p "RUN_INST=Quieres ejecutar Instalar_MiaSlicer.bat ahora? [S/N]: "
if /i "%RUN_INST%"=="S" goto :launch_installer
if /i "%RUN_INST%"=="Y" goto :launch_installer
pause
exit /b 1

:launch_installer
call "%~dp0Instalar_MiaSlicer.bat"
exit /b %errorlevel%

:try_exe
if not exist "%~1" exit /b 1
"%~1" -c "import uvicorn, httpx, numpy, PIL" >nul 2>&1
if not errorlevel 1 (
    set "PY_CMD=%~1"
    exit /b 0
)
exit /b 1

:run_app
echo =========================================================
echo   MiaSlicer — 3D Toy Workshop / Taller 3D
echo   Opening MiaSlicer window... / Abriendo MiaSlicer...
echo   (Keep this small window open while using MiaSlicer)
echo =========================================================
if defined PY_IS_LAUNCHER (
    py -3 app.py %*
) else (
    "%PY_CMD%" app.py %*
)
if errorlevel 1 (
    echo.
    echo Algo salio mal al iniciar MiaSlicer / Something went wrong starting MiaSlicer.
    echo Si es una laptop nueva, ejecuta primero "Instalar_MiaSlicer.bat".
    pause
    exit /b 1
)
exit /b 0

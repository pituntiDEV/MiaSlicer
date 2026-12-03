@echo off
chcp 65001 >nul
title Crear acceso directo de MiaSlicer
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desk = [Environment]::GetFolderPath('Desktop'); " ^
  "$lnk = $ws.CreateShortcut((Join-Path $desk 'MiaSlicer.lnk')); " ^
  "$lnk.TargetPath = '%~dp0Iniciar_MiaSlicer.bat'; " ^
  "$lnk.WorkingDirectory = '%~dp0'; " ^
  "$lnk.WindowStyle = 7; " ^
  "$lnk.Description = 'MiaSlicer - Taller 3D facil para Mia'; " ^
  "$lnk.IconLocation = '%~dp0static\icon.ico,0'; " ^
  "$lnk.Save(); " ^
  "Write-Host 'Listo! Se creo el acceso directo MiaSlicer en el Escritorio.'"
pause

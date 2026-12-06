@echo off
rem HJN e-Petition NPKI certificate helper. Double-click to start, close the window to stop.
chcp 65001 >nul
title HJN NPKI helper - close this window to stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0hjn-npki-helper.ps1" %*
echo.
pause

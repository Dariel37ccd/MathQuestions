@echo off
chcp 65001 >nul
title Restablecer contrasena de PostgreSQL
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restablecer-postgres.ps1"
pause

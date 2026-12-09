@echo off
chcp 65001 >nul
title MathQuest - Restaurar
cd /d "%~dp0"
node backend\scripts\respaldo.cjs restaurar
pause

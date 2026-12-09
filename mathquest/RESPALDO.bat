@echo off
chcp 65001 >nul
title MathQuest - Respaldo
cd /d "%~dp0"
node backend\scripts\respaldo.cjs
pause

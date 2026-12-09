@echo off
chcp 65001 >nul
title MathQuest - Don Bosco
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Falta instalar Node.js. Descargalo en https://nodejs.org ^(version LTS^) y vuelve a abrir este archivo.
  pause
  exit /b 1
)

if not exist "backend\node_modules" (
  echo Instalando dependencias, espera un momento...
  call npm install
  if errorlevel 1 ( echo No se pudo instalar. Revisa tu internet. & pause & exit /b 1 )
)

rem Primera vez: pregunta los datos de PostgreSQL, crea la base y las tablas.
if not exist "backend\.env" (
  node backend\scripts\local-setup.cjs
  if errorlevel 1 ( pause & exit /b 1 )
)

rem Crea la cuenta de administrador si todavia no existe (pide la contrasena sin mostrarla).
node backend\scripts\setup-admin.cjs
if errorlevel 1 ( pause & exit /b 1 )

echo.
echo Iniciando MathQuest... ^(deja esta ventana abierta; cierrala para apagar el servidor^)
start "" /b cmd /c "timeout /t 4 >nul & start http://localhost:3000/panel.html"
call npm start
pause

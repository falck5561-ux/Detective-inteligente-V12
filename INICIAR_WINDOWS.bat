@echo off
setlocal
cd /d "%~dp0"
title Clue Notes V14
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado.
  echo Instalalo y vuelve a abrir este archivo.
  pause
  exit /b 1
)
echo Iniciando Clue Notes V14...
start "" http://localhost:5173
node server.mjs
pause

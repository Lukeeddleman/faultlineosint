@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="--quiet" if exist ".faultline\power.off" exit /b 0
title Fault Line - Private monitor
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 before starting Fault Line.
  pause
  exit /b 1
)
if not exist "node_modules\fast-xml-parser" (
  call npm ci --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node engine/background.cjs start
if errorlevel 1 (
  pause
  exit /b 1
)
if /i not "%~1"=="--quiet" start "" "http://127.0.0.1:4317/"

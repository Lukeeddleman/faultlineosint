@echo off
setlocal
cd /d "%~dp0"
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
node -e "fetch('http://127.0.0.1:4317/data').then(r=>r.json()).then(d=>process.exit(Array.isArray(d.feeds)?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:4317/"
  exit /b 0
)
echo Keep this window open to keep the monitor running. Press Ctrl+C to stop.
node engine/server.cjs --open
if errorlevel 1 pause

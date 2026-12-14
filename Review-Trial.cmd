@echo off
setlocal
cd /d "%~dp0"
node engine/trial.cjs --once
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "%~dp0.faultline\Fault-Line-Trial.html"

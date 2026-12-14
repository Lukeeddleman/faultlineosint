@echo off
setlocal
cd /d "%~dp0"
node engine/background.cjs stop
if errorlevel 1 pause

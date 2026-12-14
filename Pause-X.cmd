@echo off
cd /d "%~dp0"
node -e "require('./engine/x.cjs').pause(); console.log('New X posts paused. Collection continues.')"
pause

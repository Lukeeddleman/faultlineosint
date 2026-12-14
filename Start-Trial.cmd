@echo off
setlocal
cd /d "%~dp0"
node -e "if(require('./engine/x.cjs').mode()){console.error('Pause X first.');process.exit(1)}"
if errorlevel 1 goto fail
node engine/background.cjs stop
if errorlevel 1 goto fail
node engine/trial.cjs --once
if errorlevel 1 goto fail
call Start-Fault-Line.cmd
exit /b
:fail
echo Could not start the trial. Check the messages above.
pause
exit /b 1

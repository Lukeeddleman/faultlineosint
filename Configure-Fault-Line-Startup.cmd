@echo off
setlocal
cd /d "%~dp0"
echo Start the private Fault Line monitor when you sign in to Windows?
echo This only affects your Windows account. It does not open a browser.
choice /c EDC /m "Enable, Disable, or Cancel"
if errorlevel 3 exit /b
if errorlevel 2 (
  set "FL_STARTUP=disable"
) else (
  set "FL_STARTUP=enable"
)
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $file=Join-Path ([Environment]::GetFolderPath('Startup')) 'Fault Line Private Monitor.lnk'; if ($env:FL_STARTUP -eq 'enable') { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($file); $s.TargetPath=(Resolve-Path 'Start-Fault-Line.cmd').Path; $s.Arguments='--quiet'; $s.WorkingDirectory=$PWD.Path; $s.WindowStyle=7; $s.Save(); Write-Host 'Enabled for next sign-in.' } elseif (Test-Path -LiteralPath $file) { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($file); if ($s.TargetPath -ne (Resolve-Path 'Start-Fault-Line.cmd').Path) { throw 'Shortcut belongs to a different installation.' }; Remove-Item -LiteralPath $file; Write-Host 'Disabled for next sign-in.' } else { Write-Host 'Already disabled.' }"
pause

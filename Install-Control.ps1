param([switch]$Local)
$ErrorActionPreference = 'Stop'
$python = Join-Path $env:USERPROFILE 'AppData\Local\Python\pythoncore-3.14-64\pythonw.exe'
if (!(Test-Path -LiteralPath $python)) { $python = (Get-Command pythonw.exe).Source }
$program = Join-Path $PSScriptRoot 'Fault Line.pyw'
$icon = Join-Path $PSScriptRoot '.faultline\control.ico'
$desktop = [Environment]::GetFolderPath('Desktop')
if ($Local) { $desktop = $PSScriptRoot }
$link = Join-Path $desktop 'Fault Line.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
if ((Test-Path -LiteralPath $link) -and $shortcut.Arguments -ne ('"'+$program+'"')) {throw 'Another shortcut already uses this name.'}
$shortcut.TargetPath = $python
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Arguments = '"'+$program+'"'
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Fault Line controls for the monitor, X publisher and Qwen'
$shortcut.Save()
Write-Output $link

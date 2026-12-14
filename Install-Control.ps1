param([switch]$Local)
$ErrorActionPreference = 'Stop'
$python = Join-Path $env:USERPROFILE 'AppData\Local\Python\pythoncore-3.14-64\python.exe'
$program = Join-Path $PSScriptRoot 'Fault Line.pyw'
$icon = Join-Path $PSScriptRoot '.faultline\control.ico'
$exe = Join-Path $PSScriptRoot 'Fault Line.exe'
$source = Join-Path $PSScriptRoot 'engine\ControlHost.cs'
if (!(Test-Path -LiteralPath $icon)) {
    & $python -c "import runpy,sys; runpy.run_path(sys.argv[1])['make_icon']()" $program
    if ($LASTEXITCODE) { throw 'Could not generate the Fault Line icon.' }
}
if (!(Test-Path -LiteralPath $exe) -or (Get-Item $source).LastWriteTime -gt (Get-Item $exe).LastWriteTime -or (Get-Item $icon).LastWriteTime -gt (Get-Item $exe).LastWriteTime) {
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$exe" $source
    if ($LASTEXITCODE) { throw 'Could not build Fault Line.exe.' }
}
$desktop = [Environment]::GetFolderPath('Desktop')
if ($Local) { $desktop = $PSScriptRoot }
$link = Join-Path $desktop 'Fault Line.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
if ((Test-Path -LiteralPath $link) -and $shortcut.TargetPath -ne $exe -and $shortcut.Arguments -ne ('"'+$program+'"')) {throw 'Another shortcut already uses this name.'}
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Arguments = ''
$shortcut.IconLocation = "$exe,0"
$shortcut.Description = 'Fault Line controls for the monitor, X publisher and Qwen'
$shortcut.Save()
Write-Output $link

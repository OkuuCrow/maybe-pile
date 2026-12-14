# Electron vs Tauri on Windows (docs/migration/tauri-decisions.md, "Measurements").
# Idle memory of the whole process tree (the app plus its Chromium / WebView2 children) after
# -IdleSeconds on a fresh data folder. Usage:
#   powershell -File scripts/measure-windows.ps1 -Name tauri -Exe target\debug\maybe-pile.exe
#   powershell -File scripts/measure-windows.ps1 -Name electron -Exe node_modules\electron\dist\electron.exe -ArgList .
param(
  [Parameter(Mandatory)] [string] $Name,
  [Parameter(Mandatory)] [string] $Exe,
  [string[]] $ArgList = @(),
  [int] $IdleSeconds = 60
)
$ErrorActionPreference = 'Stop'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
foreach ($v in 'MP_COMPAT_OUT', 'MP_COMPAT_EXIT', 'MP_COMPAT_MODE') { Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
$data = Join-Path ([IO.Path]::GetTempPath()) ("mp-measure-" + [guid]::NewGuid())
New-Item -ItemType Directory $data | Out-Null
$env:MAYBEPILE_USER_DATA = $data
$start = @{ FilePath = $Exe; PassThru = $true }
if ($ArgList.Count) { $start.ArgumentList = $ArgList }
$p = Start-Process @start
Start-Sleep -Seconds $IdleSeconds
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
$tree = @($p.Id); $frontier = @($p.Id)
while ($frontier.Count) {
  $next = @($all | Where-Object { $frontier -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })
  $tree += $next; $frontier = $next
}
$procs = @($tree | ForEach-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
$ws = ($procs | Measure-Object WorkingSet64 -Sum).Sum / 1MB
$priv = ($procs | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB
foreach ($id in ($tree | Sort-Object -Descending)) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
$r = [ordered]@{ shell = $Name; os = 'windows'; idleSeconds = $IdleSeconds; processes = $procs.Count;
  workingSetMiB = [math]::Round($ws, 1); privateMiB = [math]::Round($priv, 1) }
New-Item -ItemType Directory -Force target\measure | Out-Null
# UTF-8 without BOM (Tee-Object in Windows PowerShell 5.1 writes UTF-16).
$json = $r | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path (Resolve-Path target\measure) "idle-windows-$Name.json"), "$json`n")
$json

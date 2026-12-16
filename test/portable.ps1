# Essai complet de la version portable sur une machine jetable (GitHub Actions). Ne pas lancer sur son propre PC.
# -Dir : dossier "Quetes Tarkov". -ExpectUpdateTo : version que l'app doit atteindre toute seule.
param([Parameter(Mandatory)][string]$Dir, [string]$ExpectUpdateTo = '')
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Ce script est reserve a GitHub Actions.' }
$Dir = (Resolve-Path $Dir).Path
$exe = "$Dir\Quetes Tarkov.exe"
$data = "$env:APPDATA\tarkov-quest-overlay"
Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $data | Out-Null
'{"lang":"en","opacity":0.5,"compactOpacity":0.76,"compact":true,"hotkeys":{"toggleVisible":"Control+PageUp"}}' | Out-File -Encoding ascii "$data\settings.json"
function Open-AndClose([scriptblock]$While = { Start-Sleep 15 }) {
  $p = Start-Process $exe -PassThru
  Start-Sleep 5
  & $While
  if ($p.HasExited) { throw "L'app s'est fermee toute seule" }
  $p.Refresh(); $p.CloseMainWindow() | Out-Null
  if (-not $p.WaitForExit(30000)) { throw "L'app ne se ferme pas" }
  Start-Sleep 2
}
if ($ExpectUpdateTo) {
  $new = "$Dir\versions\app-$ExpectUpdateTo.asar"
  Open-AndClose { for ($i = 0; $i -lt 60 -and -not (Test-Path $new); $i++) { Start-Sleep 3 }; if (-not (Test-Path $new)) { throw 'Mise a jour non telechargee' }; Start-Sleep 3 }
  Open-AndClose
} else {
  $env:ELECTRON_RUN_AS_NODE = '1'
  & $exe test/packaged-smoke.js (Get-ChildItem "$Dir\versions\*.asar").FullName | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'packaged-smoke a echoue' }
  Remove-Item Env:\ELECTRON_RUN_AS_NODE
  Open-AndClose
}
$s = Get-Content "$data\settings.json" -Raw | ConvertFrom-Json
if ($ExpectUpdateTo -and $s.appVersion -ne $ExpectUpdateTo) { throw "Toujours en $($s.appVersion)" }
if ($s.opacity -ne 0.5 -or $s.compactOpacity -ne 0.76 -or -not $s.compact -or $s.hotkeys.toggleVisible -ne 'Control+PageUp') { throw 'Reglages perdus' }
$starts = Get-Content "$Dir\versions\starts.json" -Raw | ConvertFrom-Json
if ($starts.($s.appVersion) -ne 0) { throw "L'interface ne s'est pas chargee" }
"Version portable OK : $($s.appVersion), reglages conserves"

# Essai complet de l'installateur sur une machine jetable (GitHub Actions). Ne pas lancer sur son propre PC.
# -Installer : fichier .exe a installer. -ExpectUpdateTo : version que l'app installee doit atteindre toute seule.
param([Parameter(Mandatory)][string]$Installer, [string]$ExpectUpdateTo = '')
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Ce script est reserve a GitHub Actions.' }
$dir = "$env:LOCALAPPDATA\Programs\tarkov-quest-overlay"
$exe = "$dir\Quetes Tarkov.exe"
$data = "$env:APPDATA\tarkov-quest-overlay"
function Get-InstalledVersion { (Get-Item $exe).VersionInfo.ProductVersion -replace '^(\d+\.\d+\.\d+).*', '$1' }

# Profil au format de la v0.7.1, pour verifier que rien n'est perdu.
New-Item -ItemType Directory -Force $data | Out-Null
'{"lang":"en","opacity":0.5,"compactOpacity":0.76,"compact":true,"hotkeys":{"toggleVisible":"Control+PageUp"}}' | Out-File -Encoding ascii "$data\settings.json"

Start-Process -Wait $Installer '/S'
if (-not (Test-Path $exe)) { throw "Non installe : $exe" }
if (-not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Quetes Tarkov.lnk")) { throw 'Raccourci absent' }
"Installe : $(Get-InstalledVersion)"
if (-not $ExpectUpdateTo) {
  $env:ELECTRON_RUN_AS_NODE = '1'
  & $exe test/packaged-smoke.js "$dir\resources\app.asar" | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'packaged-smoke a echoue' }
  Remove-Item Env:\ELECTRON_RUN_AS_NODE
}

$p = Start-Process $exe -PassThru
Start-Sleep 20
if ($p.HasExited) { throw "L'app s'est fermee toute seule" }
if ($ExpectUpdateTo) {
  $pending = "$env:LOCALAPPDATA\tarkov-quest-overlay-updater\pending\update-info.json"
  for ($i = 0; $i -lt 60 -and -not (Test-Path $pending); $i++) { Start-Sleep 5 }
  if (-not (Test-Path $pending)) { throw 'Mise a jour non telechargee' }
  Start-Sleep 10
}
$p.Refresh(); $p.CloseMainWindow() | Out-Null
if (-not $p.WaitForExit(30000)) { throw "L'app ne se ferme pas" }
if ($ExpectUpdateTo) {
  for ($i = 0; $i -lt 60; $i++) { Start-Sleep 3; if ((Test-Path $exe) -and (Get-InstalledVersion) -eq $ExpectUpdateTo) { break } }
  if ((Get-InstalledVersion) -ne $ExpectUpdateTo) { throw "Toujours en $(Get-InstalledVersion)" }
  "Mise a jour automatique : $(Get-InstalledVersion)"
  Start-Sleep 10
  $p = Start-Process $exe -PassThru; Start-Sleep 15; $p.Refresh(); $p.CloseMainWindow() | Out-Null; $p.WaitForExit(30000) | Out-Null
}
$s = Get-Content "$data\settings.json" -Raw | ConvertFrom-Json
if ($s.opacity -ne 0.5 -or $s.compactOpacity -ne 0.76 -or -not $s.compact -or $s.hotkeys.toggleVisible -ne 'Control+PageUp') { throw 'Reglages perdus' }
if (-not (Get-ChildItem "$data\backups" -Directory)) { throw 'Aucune sauvegarde' }
if (-not (Test-Path "$data\progress.json") -and -not $ExpectUpdateTo) { 'progress.json : pas encore de progression, normal' }
"Reglages conserves (version $($s.appVersion)), sauvegarde presente"

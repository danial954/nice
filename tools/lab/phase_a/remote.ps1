# Laptop-side driver for phase A. Usage (PowerShell, from the repo root):
#   .\tools\lab\phase_a\remote.ps1 -Server 1.2.3.4 -Step checks|setup|upload|run|fetch
# Key: ~/.ssh/ferdowsi_ed25519 (public half goes into the Ferdowsi panel). Add -Port if not 22.
param(
  [Parameter(Mandatory)] [string] $Server,
  [Parameter(Mandatory)] [ValidateSet('checks','setup','upload','run','fetch')] [string] $Step,
  [int] $Port = 22,
  [string] $Samples = "$HOME\Documents\Nice-samples",
  [string] $RunArgs = ""
)
$ErrorActionPreference = 'Stop'
$key = "$HOME\.ssh\ferdowsi_ed25519"
$ssh = @('-i', $key, '-p', $Port, '-o', 'StrictHostKeyChecking=accept-new')
$scp = @('-i', $key, '-P', $Port, '-o', 'StrictHostKeyChecking=accept-new')
$pkg = Join-Path $PSScriptRoot '.'
$model = Join-Path $PSScriptRoot '..\..\..\face\engine\src\main\assets\face_landmarker.task'

function Run($cmd) { & ssh @ssh "root@$Server" $cmd }

switch ($Step) {
  'upload' {
    Run 'mkdir -p ~/phase_a/pkg ~/phase_a/samples'
    foreach ($f in 'geometry.py','teachers.py','run_phase_a.py','styles.json','server_checks.sh','setup_server.sh') {
      & scp @scp (Join-Path $PSScriptRoot $f) "root@${Server}:phase_a/pkg/"
    }
    & scp @scp $model "root@${Server}:phase_a/pkg/face_landmarker.task"
    # Windows scp does not expand "*": send each photo explicitly (top level only, so the
    # phase_a_out results folder that 'fetch' writes there is never uploaded back).
    $photos = @(Get-ChildItem -File $Samples -ErrorAction SilentlyContinue |
                Where-Object { $_.Extension -in '.jpg','.jpeg','.png','.webp' })
    if ($photos.Count -eq 0) { Write-Host "No sample photos in $Samples" }
    foreach ($p in $photos) { & scp @scp $p.FullName "root@${Server}:phase_a/samples/" }
  }
  'checks' { Run 'mkdir -p ~/phase_a/pkg'; & scp @scp (Join-Path $PSScriptRoot 'server_checks.sh') "root@${Server}:phase_a/pkg/"
             Run 'bash ~/phase_a/pkg/server_checks.sh'
             & scp @scp "root@${Server}:phase_a/checks.txt" (Join-Path $PSScriptRoot 'checks_last.txt') }
  'setup'  { Run 'bash ~/phase_a/pkg/setup_server.sh' }
  'run'    { Run "cd ~/phase_a && . venv/bin/activate && HF_HOME=~/phase_a/hf python -I pkg/run_phase_a.py --samples samples --out out $RunArgs 2>&1 | tee -a run.log" }
  'fetch'  { $dst = Join-Path $HOME 'Documents\Nice-samples\phase_a_out'
             New-Item -ItemType Directory -Force $dst | Out-Null
             & scp @scp -r "root@${Server}:phase_a/out/*" $dst
             Write-Host "Results in $dst  (open blind\index.html)" }
}
if ($Step -in 'run','fetch') { Write-Host "Reminder: STOP the server in the Ferdowsi panel when idle (hourly billing)." }

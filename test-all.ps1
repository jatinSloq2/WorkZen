# Runs the API tests and the typecheck, and saves the output to test-logs\*.txt
#   .\test-all.ps1         everything
#   .\test-all.ps1 -Fast   skips the 5,000-row import test
param([switch]$Fast)

Set-Location $PSScriptRoot
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$env:NO_COLOR = '1'
if ($Fast) { $env:SKIP_SLOW = '1' } else { Remove-Item Env:SKIP_SLOW -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path test-logs | Out-Null
$log = "test-logs\test-$(Get-Date -Format 'yyyy-MM-dd_HH-mm-ss').txt"
$start = Get-Date
"Run started $start (fast: $Fast)" | Tee-Object -FilePath $log

cmd /c "pnpm --filter @work/api test 2>&1" | Tee-Object -FilePath $log -Append
$testExit = $LASTEXITCODE
cmd /c "pnpm --filter @work/api typecheck 2>&1" | Tee-Object -FilePath $log -Append
$typeExit = $LASTEXITCODE

$minutes = [math]::Round(((Get-Date) - $start).TotalMinutes, 1)
$testResult = if ($testExit -eq 0) { 'PASSED' } else { 'FAILED' }
$typeResult = if ($typeExit -eq 0) { 'PASSED' } else { 'FAILED' }
"Tests: $testResult   Typecheck: $typeResult   Time: $minutes min" | Tee-Object -FilePath $log -Append
"Saved to $log"
Remove-Item Env:SKIP_SLOW, Env:NO_COLOR -ErrorAction SilentlyContinue
if ($testExit -ne 0 -or $typeExit -ne 0) { exit 1 }

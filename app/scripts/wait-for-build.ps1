# Waits for an EAS build to finish and prints its status and APK link.
# Usage: powershell -File scripts\wait-for-build.ps1 <build-id>
param([Parameter(Mandatory = $true)][string]$BuildId)
$env:EAS_NO_VCS = '1'
Set-Location (Split-Path $PSScriptRoot -Parent)
$deadline = (Get-Date).AddMinutes(90)
while ((Get-Date) -lt $deadline) {
  $raw = npx --yes eas-cli@26.0.0 build:view $BuildId --json 2>$null | Out-String
  try { $b = $raw | ConvertFrom-Json } catch { $b = $null }
  if ($b) {
    $status = $b.status
    Write-Output ("{0:HH:mm:ss} status: {1}" -f (Get-Date), $status)
    if ($status -in @('FINISHED', 'ERRORED', 'CANCELED')) {
      Write-Output "FINAL STATUS: $status"
      if ($b.artifacts.buildUrl) { Write-Output "APK: $($b.artifacts.buildUrl)" }
      if ($b.error) { Write-Output "ERROR: $($b.error.message)" }
      exit 0
    }
  }
  Start-Sleep -Seconds 60
}
Write-Output 'Gave up waiting after 90 minutes.'

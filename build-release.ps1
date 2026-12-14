[CmdletBinding()]
param(
  [string]$Version = '1.0.0',
  [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $root

try {
  if (-not $SkipInstall) {
    Write-Host 'Installing npm dependencies...'
    if (Test-Path -LiteralPath 'package-lock.json') {
      npm ci
    } else {
      npm install
    }
    if ($LASTEXITCODE -ne 0) {
      throw 'npm install failed'
    }
  }

  Write-Host 'Building roster extractor...'
  dotnet build '.\extractor\RosterDump.csproj' -c Release
  if ($LASTEXITCODE -ne 0) {
    throw 'dotnet build failed'
  }

  $stage = Join-Path $root 'release\roster-to-draft'
  if (Test-Path -LiteralPath $stage) {
    Remove-Item -LiteralPath $stage -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $stage | Out-Null

  foreach ($item in @('src', 'bin', 'node_modules')) {
    Copy-Item -Path (Join-Path $root $item) -Destination $stage -Recurse -Force
  }

  foreach ($file in @('package.json', 'package-lock.json', 'README.md', 'config.example.json')) {
    Copy-Item -Path (Join-Path $root $file) -Destination $stage -Force
  }

  New-Item -ItemType Directory -Force -Path (Join-Path $stage 'extractor\bin\Release\net10.0') | Out-Null
  Get-ChildItem -Path (Join-Path $root 'extractor') -File |
    Copy-Item -Destination (Join-Path $stage 'extractor') -Force
  Copy-Item -Path (Join-Path $root 'extractor\bin\Release\net10.0\*') `
    -Destination (Join-Path $stage 'extractor\bin\Release\net10.0') -Force

  [IO.File]::WriteAllText(
    (Join-Path $stage 'roster-to-draft.cmd'),
    "@echo off`r`nnode `"%~dp0src\build.mjs`" %*`r`n",
    [Text.Encoding]::ASCII
  )
  [IO.File]::WriteAllText(
    (Join-Path $stage 'verify.cmd'),
    "@echo off`r`nnode `"%~dp0src\verify.mjs`" %*`r`n",
    [Text.Encoding]::ASCII
  )

  $zip = Join-Path $root ("release\roster-to-draft-v{0}-win-x64.zip" -f $Version)
  if (Test-Path -LiteralPath $zip) {
    Remove-Item -LiteralPath $zip -Force
  }
  Compress-Archive -LiteralPath $stage -DestinationPath $zip -CompressionLevel Optimal
  Remove-Item -LiteralPath $stage -Recurse -Force

  $size = (Get-Item -LiteralPath $zip).Length
  Write-Host ("Created {0} ({1:N0} bytes)" -f $zip, $size)
}
finally {
  Pop-Location
}

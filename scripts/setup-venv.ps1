# Sets up the project's isolated .venv, in the style of a Python venv:
#   .venv/node/          portable Node 24 LTS (verified with SHA-256)
#   .venv/node_modules/  every development library
#   .venv/activate.ps1   adds both to the current terminal's PATH
# Nothing is installed globally. To clean the machine, delete .venv
# (except .venv/package.json and its lock, which are committed).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # PS 5.1's progress bar makes downloads very slow.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
$venv = Join-Path $root '.venv'
$nodeDir = Join-Path $venv 'node'

if (-not (Test-Path (Join-Path $nodeDir 'node.exe'))) {
    # Store it in a variable first: in PS 5.1 the JSON array is not enumerated when piped directly.
    $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
    $release = $index | Where-Object { $_.version -like 'v24.*' -and $_.lts } | Select-Object -First 1
    $version = $release.version
    $name = "node-$version-win-x64"
    $tmp = Join-Path $venv '_download'
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $zip = Join-Path $tmp "$name.zip"

    Write-Host "Downloading Node $version..."
    Invoke-WebRequest "https://nodejs.org/dist/$version/$name.zip" -OutFile $zip -UseBasicParsing
    $sums = (Invoke-WebRequest "https://nodejs.org/dist/$version/SHASUMS256.txt" -UseBasicParsing).Content
    $line = ($sums -split "`n") | Where-Object { $_ -match "\s$([regex]::Escape($name)).zip\s*$" } | Select-Object -First 1
    if (-not $line) { throw "$name.zip not found in SHASUMS256.txt" }
    $expected = ($line -split '\s+')[0].ToLower()
    $actual = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $expected) { throw "SHA-256 mismatch for $name.zip: expected $expected, got $actual" }

    Expand-Archive $zip -DestinationPath $tmp -Force
    Move-Item (Join-Path $tmp $name) $nodeDir
    Remove-Item $tmp -Recurse -Force
}

# Activation script, like Python's .venv\Scripts\Activate.ps1.
@'
# Usage: . .\.venv\activate.ps1   (and "deactivate" to leave)
$env:_LAPIDARIUS_OLD_PATH = $env:PATH
$env:PATH = "$PSScriptRoot\node;$PSScriptRoot\node_modules\.bin;$env:PATH"
function global:deactivate {
    $env:PATH = $env:_LAPIDARIUS_OLD_PATH
    Remove-Item Env:_LAPIDARIUS_OLD_PATH -ErrorAction SilentlyContinue
    Remove-Item Function:deactivate
}
Write-Host "Lapidarius .venv activated (node $(& "$PSScriptRoot\node\node.exe" --version))"
'@ | Set-Content -Encoding utf8 (Join-Path $venv 'activate.ps1')

$npm = Join-Path $nodeDir 'npm.cmd'
$env:PATH = "$nodeDir;$env:PATH"  # npm.cmd and its scripts must use the .venv Node.
if (Test-Path (Join-Path $venv 'package-lock.json')) {
    & $npm ci --prefix $venv
} else {
    & $npm install --prefix $venv
}
if ($LASTEXITCODE -ne 0) { throw "npm failed with code $LASTEXITCODE" }
Write-Host "Done. Activate the environment with: . .\.venv\activate.ps1"

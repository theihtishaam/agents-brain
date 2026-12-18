# Run from PowerShell with ./publish.ps1 after npm ci.
# The last step asks for confirmation before uploading to the public registry.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$npmExecutable = if ($env:OS -eq 'Windows_NT') { 'npm.cmd' } else { 'npm' }
$registry = 'https://registry.npmjs.org/'
function Invoke-ReleaseNpm {
  param([string[]] $Arguments)
  & $npmExecutable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "npm $($Arguments[0]) failed. Release stopped." }
}

# Read package.json
$pkgJson = Get-Content package.json -Raw | ConvertFrom-Json
$name = $pkgJson.name
$version = $pkgJson.version

Write-Host ""
Write-Host "===========================================================" -ForegroundColor Cyan
Write-Host "  Publish $name@$version to npm" -ForegroundColor Cyan
Write-Host "===========================================================" -ForegroundColor Cyan
Write-Host ""

# Step 1 - Check against the same registry used for publication.
Write-Host "[1/6] Checking npm login..." -ForegroundColor Cyan
$who = Invoke-ReleaseNpm -Arguments @('whoami', '--registry', $registry)
Write-Host "  Logged in as $who"
if ($who -ne 'theihtisham') {
  $continue = Read-Host "Another account is signed in. Publish as $who? (yes/no)"
  if ($continue -ne 'yes') { return }
}

# Step 2 - Version changes also need a matching CLI, lockfile and release notes.
Write-Host "[2/6] Checking versions..." -ForegroundColor Cyan
$versions = (Invoke-ReleaseNpm -Arguments @('view', $name, 'versions', '--json', '--registry', $registry)) -join [Environment]::NewLine | ConvertFrom-Json
$latest = Invoke-ReleaseNpm -Arguments @('view', $name, 'version', '--registry', $registry)
if (!$versions -or !$latest) { throw 'Could not verify the published versions.' }
if ($versions -contains $version) { throw "$name@$version has already been published." }
if ([version]$version -le [version]$latest) { throw "The release must be newer than $latest." }
if (!(Test-Path -LiteralPath "docs/launch/RELEASE_NOTES_v$version.md")) { throw 'Missing release notes.' }
if (!(Test-Path -LiteralPath 'node_modules/typescript/bin/tsc')) { throw 'Install the locked dependencies with npm ci first.' }

# Step 3 - build
Write-Host ""
Write-Host "[3/6] Building..." -ForegroundColor Cyan
Invoke-ReleaseNpm -Arguments @('run', 'build')
$cliVersion = & node dist/cli.js --version
if ($LASTEXITCODE -ne 0 -or $cliVersion -ne $version) { throw 'Built CLI version mismatch.' }

# Step 4 - Check the source and the consumer installation.
Write-Host "[4/6] Testing the release..." -ForegroundColor Cyan
Invoke-ReleaseNpm -Arguments @('test')
foreach ($suite in @('test:relay', 'test:workspace-memory', 'test:context-eval', 'test:package')) {
  Invoke-ReleaseNpm -Arguments @('run', $suite)
}

# Step 5 - Check the final file list and metadata without uploading.
Write-Host "[5/6] Reviewing the package..." -ForegroundColor Cyan
Invoke-ReleaseNpm -Arguments @('pack', '--dry-run')
$confirm = Read-Host "Publish $name@$version as $who to $registry with public access? Type 'yes' to continue"
if ($confirm -ne 'yes') { Write-Host 'Aborted. Nothing uploaded.'; return }

# Step 6 - Keep the package's prepublishOnly checks enabled.
Write-Host "[6/6] Publishing $name@$version..." -ForegroundColor Cyan
Invoke-ReleaseNpm -Arguments @('publish', '--access', 'public', '--registry', $registry)
foreach ($delay in @(3, 7, 15)) {
  Start-Sleep -Seconds $delay
  $live = & $npmExecutable view $name version --registry $registry
  if ($LASTEXITCODE -eq 0 -and $live -eq $version) {
    Write-Host "Verified $name@$version at https://www.npmjs.com/package/$name" -ForegroundColor Green
    return
  }
}
Write-Warning 'Publish returned success. The latest tag is still unconfirmed. Check the registry before retrying.'

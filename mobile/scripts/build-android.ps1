param(
  [ValidateSet('debug', 'release')]
  [string]$Variant = 'debug'
)

$ErrorActionPreference = 'Stop'

$mobileRoot = Split-Path -Parent $PSScriptRoot | Resolve-Path
$androidRoot = Join-Path $mobileRoot 'android'
$sdkRoot = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$androidStudioJava = Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'

if (-not (Test-Path -LiteralPath $androidRoot)) {
  throw 'The Android project has not been generated yet. Run npm install, then npx cap add android.'
}

if (Test-Path -LiteralPath (Join-Path $androidStudioJava 'bin\java.exe')) {
  $env:JAVA_HOME = $androidStudioJava
}

if (Test-Path -LiteralPath $sdkRoot) {
  $env:ANDROID_HOME = $sdkRoot
  $env:ANDROID_SDK_ROOT = $sdkRoot
}

Push-Location $mobileRoot
try {
  npm run sync
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Push-Location $androidRoot
  try {
    $task = if ($Variant -eq 'release') { 'bundleRelease' } else { 'assembleDebug' }
    & .\gradlew.bat $task
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
} finally {
  Pop-Location
}

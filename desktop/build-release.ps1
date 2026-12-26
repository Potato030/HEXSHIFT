param([switch]$CachedCrt)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$target = Join-Path $project 'build\desktop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

function Invoke-DesktopNpm {
    & npm.cmd @args
    if ($LASTEXITCODE -ne 0) { throw "npm $args failed" }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    & python tests/test_game_catalog.py
    if ($LASTEXITCODE -ne 0) { throw 'Game catalog checks failed' }
    & python tests/game-artwork.py
    if ($LASTEXITCODE -ne 0) { throw 'Game artwork checks failed' }
    & (Join-Path $project 'build-engine.ps1') -OutputDirectory 'build\desktop' -CachedCrt:$CachedCrt
    if ($LASTEXITCODE -ne 0) { throw 'Engine build failed' }

    & $compiler /nologo /codepage:65001 /platform:x64 /optimize+ /target:winexe /r:System.Windows.Forms.dll "/win32icon:$target\resources\icons\hexshift.ico" "/out:$target\DesktopLauncher.exe" scripts\DesktopLauncher.cs
    if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed' }
    & $compiler /nologo /codepage:65001 /platform:x64 /optimize+ /target:exe /r:System.IO.Compression.dll /r:System.Web.Extensions.dll "/out:$target\ExtractUpdate.exe" scripts\ExtractUpdate.cs
    if ($LASTEXITCODE -ne 0) { throw 'Update helper build failed' }

    & (Join-Path $project 'tests\run-modules.ps1') -Target $target
    if ($LASTEXITCODE -ne 0) { throw 'Module tests failed' }
    & python ..\tests\engine_host_protocol.py
    if ($LASTEXITCODE -ne 0) { throw 'Engine protocol checks failed' }
    & python tests\extract-update.py "$target\ExtractUpdate.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Update extraction checks failed' }
    Invoke-DesktopNpm run build
    Invoke-DesktopNpm test
    Invoke-DesktopNpm run package
} finally { Pop-Location }

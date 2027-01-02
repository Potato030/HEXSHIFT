param([string]$Target = (Join-Path $PSScriptRoot '..\build\desktop'), [string]$Game)
$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$root = Split-Path $PSScriptRoot -Parent
& python "$root\desktop\scripts\game_catalog.py"
if ($LASTEXITCODE) { throw 'Game catalog compilation failed' }
if (!$Game) {
    $hostSources = @("$root\src\EngineHost.cs", "$PSScriptRoot\host\SessionRecoveryTests.cs")
    foreach ($folder in 'Games','Input','Preferences','Protocol') {
        $hostSources += (Get-ChildItem -LiteralPath "$root\src\$folder" -File -Filter '*.cs').FullName
    }
    & $compiler /nologo /codepage:65001 /platform:x64 /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll "/out:$Target\SessionRecoveryTests.exe" @hostSources
    if ($LASTEXITCODE) { throw 'Host recovery tests failed to compile' }
    & "$Target\SessionRecoveryTests.exe"
    if ($LASTEXITCODE) { throw 'Host recovery tests failed' }
    & "$PSScriptRoot\host\ModeKeys.test.ps1" -Target $Target
    & $compiler /nologo /codepage:65001 /platform:x64 /r:System.Web.Extensions.dll "/out:$Target\RuntimeReliabilityTests.exe" "$root\src\Games\SteamLibraries.cs" "$root\src\Protocol\StateFeed.cs" "$root\src\Protocol\LocalLog.cs" "$PSScriptRoot\RuntimeReliabilityTests.cs"
    if ($LASTEXITCODE) { throw 'Runtime tests failed to compile' }
    & "$Target\RuntimeReliabilityTests.exe"
    if ($LASTEXITCODE) { throw 'Runtime tests failed' }
    & $compiler /nologo /codepage:65001 /platform:x64 /define:UNIT_TEST "/out:$Target\HotkeyRegistryTests.exe" "$root\src\Input\HotkeyRegistry.cs" "$root\src\Input\PadChords.cs" "$root\src\Input\HeldHotkey.cs" "$PSScriptRoot\HotkeyRegistryTests.cs"
    if ($LASTEXITCODE) { throw 'Hotkey registry tests failed to compile' }
    & "$Target\HotkeyRegistryTests.exe"
    if ($LASTEXITCODE) { throw 'Hotkey registry tests failed' }
    foreach ($name in 'PadTests','HeldHotkeyTests') {
        $unit = @{PadTests='PadChords'; HeldHotkeyTests='HeldHotkey'}[$name]
        & $compiler /nologo /codepage:65001 /platform:x64 /define:UNIT_TEST "/out:$Target\$name.exe" "$root\src\Input\$unit.cs" "$PSScriptRoot\$name.cs"
        if ($LASTEXITCODE) { throw "$name compilation failed" }
        & "$Target\$name.exe"
        if ($LASTEXITCODE) { throw "$name failed" }
    }
}
$folders = Get-ChildItem -LiteralPath "$root\games" -Directory | Where-Object { !$Game -or $_.Name -ceq $Game }
if (!$folders) { throw 'Unknown game' }
foreach ($folder in $folders) {
    $tests = Join-Path $folder.FullName 'tests'
    if (!(Test-Path -LiteralPath $tests)) { continue }
    $scripts = @(Get-ChildItem -LiteralPath $tests -Filter '*.test.cjs' -File | Sort-Object Name)
    if ($scripts.Count -gt 0) {
        # Splat an array even when the game has just one test file.
        $paths = @($scripts.FullName)
        & node --test @paths
        if ($LASTEXITCODE) { throw "$($folder.Name) desktop tests failed" }
    }
    $runner = Join-Path $folder.FullName 'tests\run.ps1'
    if (Test-Path -LiteralPath $runner) {
        & $runner -Compiler $compiler -Target $Target
        if ($LASTEXITCODE) { throw "$($folder.Name) failed" }
    }
}

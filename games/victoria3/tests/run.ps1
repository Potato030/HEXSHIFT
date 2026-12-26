param([Parameter(Mandatory=$true)][string]$Compiler, [Parameter(Mandatory=$true)][string]$Target)
$ErrorActionPreference = 'Stop'
$module = Split-Path $PSScriptRoot -Parent
$root = Split-Path (Split-Path $module -Parent) -Parent
$files = @("$root\src\Games\GameModule.cs") + (Get-ChildItem "$module\engine" -File -Filter '*.cs').FullName
$exe = Join-Path $Target 'VictoriaTests.exe'
& $Compiler /nologo /codepage:65001 /platform:x64 /optimize+ /target:exe /r:System.Web.Extensions.dll "/out:$exe" @files "$PSScriptRoot\VictoriaTests.cs"
if ($LASTEXITCODE) { throw 'Victoria 3 test build failed' }
& $exe $Target
if ($LASTEXITCODE) { throw 'Victoria 3 tests failed' }

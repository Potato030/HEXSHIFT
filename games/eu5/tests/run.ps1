param($Compiler, $Target)
$ErrorActionPreference = 'Stop'
& $Compiler /nologo /codepage:65001 /platform:x64 /r:System.Web.Extensions.dll "/r:$Target\HEXSHIFT.Engine.exe" "/out:$Target\Eu5ProfileTest.exe" "$PSScriptRoot\Eu5ProfileTest.cs"
if ($LASTEXITCODE) { throw 'EU5 profile compilation failed' }
& "$Target\Eu5ProfileTest.exe" "$Target\resources"
if ($LASTEXITCODE) { throw 'EU5 profile test failed' }

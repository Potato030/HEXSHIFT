param($Compiler, $Target)
$ErrorActionPreference = 'Stop'
& $Compiler /nologo /codepage:65001 /platform:x64 /r:System.Web.Extensions.dll "/r:$Target\HEXSHIFT.Engine.exe" "/out:$Target\Eu5ProfileTest.exe" "$PSScriptRoot\Eu5ProfileTest.cs"
if ($LASTEXITCODE) { throw 'EU5 profile compilation failed' }
& "$Target\Eu5ProfileTest.exe" "$Target\resources"
if ($LASTEXITCODE) { throw 'EU5 profile test failed' }
$sources = @('Eu5Effects', 'Eu5Stock', 'Eu5Bonus', 'Eu5OneShot', 'Eu5Location', 'Eu5LocalCap', 'Eu5Widget', 'Eu5Grants', 'Eu5LinkFiles', 'Eu5WindowGuard', 'Eu5RepeatGuard', 'Eu5ReplyReader', 'Eu5Link') | ForEach-Object { "$PSScriptRoot\..\engine\$_.cs" }
& $Compiler /nologo /codepage:65001 /platform:x64 /r:System.Web.Extensions.dll "/out:$Target\Eu5LinkTest.exe" "$PSScriptRoot\Eu5LinkTest.cs" "$PSScriptRoot\Eu5ClockTest.cs" @sources
if ($LASTEXITCODE) { throw 'EU5 link compilation failed' }
& "$Target\Eu5LinkTest.exe" "$Target\resources"
if ($LASTEXITCODE) { throw 'EU5 link test failed' }

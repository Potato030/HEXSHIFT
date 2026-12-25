param($Compiler, $Target)
$ErrorActionPreference = 'Stop'
foreach ($name in 'Eu4FieldTest','Eu4LeaderTest') {
    $unit = @{Eu4FieldTest='Eu4Data'; Eu4LeaderTest='Eu4Leader'}[$name]
    & $Compiler /nologo /codepage:65001 /platform:x64 /define:UNIT_TEST "/out:$Target\$name.exe" "$PSScriptRoot\..\engine\$unit.cs" "$PSScriptRoot\$name.cs"
    if ($LASTEXITCODE) { throw "$name compilation failed" }
    & "$Target\$name.exe"
    if ($LASTEXITCODE) { throw "$name failed" }
}

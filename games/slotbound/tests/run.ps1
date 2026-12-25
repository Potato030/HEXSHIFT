param($Compiler, $Target)
$ErrorActionPreference = 'Stop'
$engine = Join-Path $PSScriptRoot '..\engine'
& $Compiler /nologo /codepage:65001 /platform:x64 /optimize+ "/out:$Target\SlotboundTests.exe" `
    "$engine\SlotCampaign.cs" "$engine\SlotReader.cs" "$engine\LocalRuns.cs" "$PSScriptRoot\CampaignFixture.cs" "$PSScriptRoot\CampaignTests.cs"
if ($LASTEXITCODE) { throw 'Slotbound tests did not compile' }
& "$Target\SlotboundTests.exe"
if ($LASTEXITCODE) { throw 'Slotbound tests failed' }

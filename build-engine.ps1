param([string]$OutputDirectory = 'build\desktop',[switch]$CachedCrt)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
$output = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot $OutputDirectory))
$trainer = Join-Path $output 'runtime\HEXSHIFT.Trainer.dll'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$zig = Join-Path $PSScriptRoot 'tools\zig-x86_64-windows-0.14.1\zig.exe'
if (-not (Test-Path -LiteralPath $zig)) { $zig = (Get-Command zig.exe -CommandType Application).Source }
if ((& $zig version) -ne '0.14.1') { throw 'Expected Zig 0.14.1.' }
New-Item -ItemType Directory -Force -Path (Join-Path $output 'runtime') | Out-Null
& python desktop/scripts/prepare-release.py "$output\resources"
if ($LASTEXITCODE -ne 0) { throw 'Module compilation failed' }
$catalog = Get-Content -Raw -Encoding UTF8 -LiteralPath "$output\resources\catalog.json" | ConvertFrom-Json
$interop = @('src\Interop\NativeActionClient.cs')
$engine = @('src\Program.cs', 'src\EngineHost.cs')
foreach ($folder in 'Games','Input','Preferences','Protocol') {
    $engine += (Get-ChildItem -LiteralPath "src\$folder" -Filter '*.cs' -File | Sort-Object Name).FullName
}
foreach ($entry in $catalog.games.PSObject.Properties) {
    if ($entry.Value.kind -ne 'trainer') { continue }
    $folder = Join-Path 'games' $entry.Name
    if (Test-Path -LiteralPath "$folder\interop") {
        $interop += (Get-ChildItem -LiteralPath "$folder\interop" -File -Filter '*.cs' | Sort-Object Name).FullName
    }
    $engine += (Get-ChildItem -LiteralPath "$folder\engine" -File -Filter '*.cs' | Sort-Object Name).FullName
}
# Use the bundled clang and linker directly when the cache cannot rename temporary files.
if ($CachedCrt) {
$zigLib = Join-Path (Split-Path $zig -Parent) 'lib'
$ccArgs=@('-cc1','-triple','x86_64-unknown-windows-gnu','-emit-obj','-O2','-fms-extensions','-mms-bitfields','-mrelocation-model','pic','-pic-level','2','-fgnuc-version=4.2.1','-ferror-limit','4','-DNDEBUG','-exception-model=seh','-funwind-tables=2','-D_WIN32_WINNT=0x0a00','-D__MSVCRT_VERSION__=0xE00','-internal-isystem',"$zigLib\include",'-internal-isystem',"$zigLib\libc\include\any-windows-any")
& $zig @ccArgs -o "$output\NativeActions.obj" -x c src\Interop\NativeActions.c
if ($LASTEXITCODE -ne 0) { throw 'Native compile failed' }
$libs=Get-ChildItem tools\zig-cache\o -Recurse -File |Where-Object { $_.Name -in @('kernel32.lib','user32.lib','libmingw32.lib','compiler_rt.lib','dllcrt2.obj') -or $_.Name -like 'api-ms-win-crt-*.lib' }|Sort-Object Name -Unique|ForEach-Object {$_.FullName}
& $zig lld-link -lldmingw /dll /entry:DllMainCRTStartup /machine:x64 /nodefaultlib /dynamicbase /nxcompat "/out:$output\runtime\HEXSHIFT.Native.dll" "/implib:$output\NativeActions.lib" "$output\NativeActions.obj" @libs
} else {
& $zig cc -target x86_64-windows-gnu -shared -O2 -g0 -fms-extensions '-Wl,--dynamicbase' -o "$output\runtime\HEXSHIFT.Native.dll" src\Interop\NativeActions.c -luser32 -lkernel32
}
if ($LASTEXITCODE -ne 0) { throw 'Native action build failed' }
& $compiler /nologo /codepage:65001 /unsafe /optimize+ /target:library /platform:x64 "/out:$trainer" @interop
if ($LASTEXITCODE -ne 0) { throw 'Trainer build failed' }
& $compiler /nologo /codepage:65001 /optimize+ /target:exe /platform:x64 /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll "/r:$trainer" "/out:$output\HEXSHIFT.Engine.exe" @engine
if ($LASTEXITCODE -ne 0) { throw 'Engine host build failed' }
Write-Output "Engine host built: $output\HEXSHIFT.Engine.exe"
} finally { Pop-Location }

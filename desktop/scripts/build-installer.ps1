$ErrorActionPreference = 'Stop'
$desktop = Split-Path $PSScriptRoot -Parent
$version = (Get-Content -Raw -LiteralPath "$desktop\package.json" | ConvertFrom-Json).version
$fixture = '2.0.14'
if ($version -notmatch '^\d+\.\d+\.\d+$' -or [version]$version -le [version]$fixture) {
    throw "Expected a stable version newer than the $fixture update fixture."
}
$source = Join-Path $desktop "release\HEXSHIFT-$version"
$setup = Join-Path $desktop 'release\HEXSHIFT-Setup.exe'
if ((Get-Content -Raw -LiteralPath "$source\current.version").Trim() -ne $version -or
    !(Test-Path -LiteralPath "$source\bin\HEXSHIFT.exe" -PathType Leaf)) {
    throw 'Release folder does not match package version.'
}
$iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
if (!$iscc) { $iscc = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Inno Setup 6\ISCC.exe' }
if (!(Test-Path -LiteralPath $iscc -PathType Leaf)) { throw 'Inno Setup 6 ISCC.exe is required.' }
$project = Split-Path $desktop -Parent
$art = Join-Path $project 'build\installer-art'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
New-Item -ItemType Directory -Path $art -Force | Out-Null
& $compiler /nologo /target:exe /codepage:65001 /r:System.Drawing.dll "/out:$art\InstallerArtwork.exe" "$PSScriptRoot\InstallerArtwork.cs"
if ($LASTEXITCODE) { throw 'Installer artwork compiler failed.' }
& "$art\InstallerArtwork.exe" "$project\resources\icons\hexshift.png" $art $version
if ($LASTEXITCODE) { throw 'Unable to render installer artwork.' }
& $compiler /nologo /target:exe /codepage:65001 /r:System.Web.Extensions.dll "/out:$art\InstallLayout.exe" "$PSScriptRoot\InstallLayout.cs"
if ($LASTEXITCODE) { throw 'Installer layout helper compilation failed.' }
& python "$desktop\tests\install-layout.py" "$art\InstallLayout.exe" "$source"
if ($LASTEXITCODE) { throw 'Runtime migration and rollback tests failed.' }
& $iscc "/DAppVersion=$version" "$PSScriptRoot\installer.iss"
if ($LASTEXITCODE) { throw 'Installer compilation failed.' }
$file = (Get-Item -LiteralPath $setup).VersionInfo
# Inno pads the string fields of the PE version resource with spaces.
Write-Output "Product '$($file.ProductName)' description '$($file.FileDescription)' file '$($file.FileVersion)' product version '$($file.ProductVersion)'"
if (([string]$file.ProductName).TrimEnd(' ') -cne 'HEXSHIFT' -or ([string]$file.FileDescription).TrimEnd(' ') -cne 'HEXSHIFT Setup' -or
    "$($file.FileMajorPart).$($file.FileMinorPart).$($file.FileBuildPart)" -ne $version -or
    "$($file.ProductMajorPart).$($file.ProductMinorPart).$($file.ProductBuildPart)" -ne $version) {
    throw 'Unexpected installer product or file version.'
}
Write-Output "Built $setup ($version)"

# Real installation changes the current user's uninstaller registration. Only run on disposable hosted runners.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { return }
$runner = (Resolve-Path -LiteralPath $env:RUNNER_TEMP).ProviderPath
$target = Join-Path $runner ("HEXSHIFT test " + [guid]::NewGuid())
$current = 'bin'
$previous = "electron-$fixture"
$marker = Join-Path $target 'current.version'
$settings = Join-Path $env:LOCALAPPDATA 'HEXSHIFT\data\settings.json'
$favorites = Join-Path $env:LOCALAPPDATA 'HEXSHIFT\data\desktop-options.json'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'HEXSHIFT.lnk'
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'HEXSHIFT.lnk'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HEXSHIFT_is1'
foreach ($path in $target, $registration, $shortcut, $desktopLink, $settings, $favorites) {
    if (Test-Path -LiteralPath $path) { throw "Refusing to modify an existing test location: $path" }
}

function Invoke-SetupTest([string]$Executable, [string]$Arguments, [int]$Expected = 0) {
    $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne $Expected) { throw "Expected exit $Expected, got $($process.ExitCode) for $Executable." }
}

function Get-BundleHashes([string]$Folder) {
    $hashes = @{}
    foreach ($item in Get-ChildItem -LiteralPath $Folder -File -Recurse) {
        $hashes[[IO.Path]::GetRelativePath($Folder, $item.FullName)] = (Get-FileHash -LiteralPath $item.FullName).Hash
    }
    return $hashes
}

function Assert-BundleHashes([string]$Folder, [hashtable]$Hashes) {
    foreach ($name in $Hashes.Keys) {
        if ((Get-FileHash -LiteralPath (Join-Path $Folder $name)).Hash -ne $Hashes[$name]) {
            throw "Installed file mismatch: $name"
        }
    }
}

function Assert-Settings {
    if ((Get-FileHash -LiteralPath $settings).Hash -ne $sentinel) { throw 'User settings changed.' }
    if ((Get-FileHash -LiteralPath $favorites).Hash -ne $favoritesHash) { throw 'Desktop preferences or favorites changed.' }
}

function Assert-Shortcuts([bool]$ExpectDesktop) {
    if ((Test-Path -LiteralPath $desktopLink) -ne $ExpectDesktop) { throw 'Unexpected desktop shortcut state.' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($path in $shortcut, $desktopLink) {
        if ($path -eq $desktopLink -and !$ExpectDesktop) { continue }
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing shortcut: $path" }
        $link = $shell.CreateShortcut($path)
        if ($link.TargetPath -ne "$target\HEXSHIFT.exe" -or $link.WorkingDirectory -ne $target -or $link.Arguments) {
            throw "Incorrect shortcut target, working directory or arguments: $path"
        }
    }
}

function Invoke-TestUninstall {
    Invoke-SetupTest "$target\unins000.exe" $flags
    Assert-Settings
    foreach ($path in "$target\HEXSHIFT.exe", "$target\$current\HEXSHIFT.exe", "$target\current.version", $shortcut, $desktopLink, $registration) {
        if (Test-Path -LiteralPath $path) { throw "Uninstall left $path behind." }
    }
}

$hashes = Get-BundleHashes $source
New-Item -ItemType Directory -Path (Split-Path $settings -Parent) -Force | Out-Null
New-Item -ItemType File -Path $settings -Value '{"fixture":"preserve","Hotkeys":false}' | Out-Null
$sentinel = (Get-FileHash -LiteralPath $settings).Hash
New-Item -ItemType File -Path $favorites -Value '{"favorites":["eu5","victoria3"],"theme":"violet"}' | Out-Null
$favoritesHash = (Get-FileHash -LiteralPath $favorites).Hash
$flags = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
$install = $flags + ' /SP- /DIR="' + $target + '"'
Invoke-SetupTest $setup $install
try {
    Assert-BundleHashes $target $hashes
    Assert-Settings
    Assert-Shortcuts $true
    if ((Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion) -ne $version) {
        throw 'Incorrect HKCU registration.'
    }

    Write-Output 'Fresh install, shortcut and registration verified.'
    # Simulate the previous installation without downloading or launching an old binary.
    $installed = Get-Item -LiteralPath "$target\$current"
    if ($installed.Parent.FullName -ne $target -or $installed.LinkType) { throw 'Unsafe installed runtime path.' }
    Rename-Item -LiteralPath $installed.FullName -NewName $previous
    foreach ($fileName in 'resources\app\package.json', 'BUILD-MANIFEST.json') {
        $path = Join-Path "$target\$previous" $fileName
        $meta = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
        $meta.version = $fixture
        $meta | ConvertTo-Json -Depth 15 | Set-Content -LiteralPath $path -Encoding utf8NoBOM
    }
    Set-Content -LiteralPath $marker -Value $previous -Encoding ascii
    Set-Content -LiteralPath "$marker.previous" -Value 'electron-2.0.13' -Encoding ascii
    & node "$desktop\tests\setup-update.cjs" "$target" "$setup"
    if ($LASTEXITCODE) { throw 'Updater integration failed.' }

    # The application exits first. The detached installer can now finish /WAITPID.
    $deadline = [DateTime]::UtcNow.AddSeconds(150)
    do {
        Start-Sleep -Milliseconds 500
        $active = Get-Process -Name 'HEXSHIFT-Setup' -ErrorAction SilentlyContinue
        $selected = Get-Content -Raw -LiteralPath $marker -ErrorAction SilentlyContinue
        if ([DateTime]::UtcNow -gt $deadline) { throw 'Timed out waiting for the installed update.' }
    } until (!$active -and "$selected".Trim() -ceq $version)
    # Expect exactly one visible window from the newly installed runtime, without a manual launch.
    $deadline = [DateTime]::UtcNow.AddSeconds(45)
    do {
        Start-Sleep -Milliseconds 350
        $windows = @(Get-Process -Name 'HEXSHIFT' -ErrorAction SilentlyContinue | Where-Object {
            $_.Path -eq "$target\$current\HEXSHIFT.exe" -and $_.MainWindowHandle -ne 0
        })
        if ([DateTime]::UtcNow -gt $deadline) { throw 'The updated application did not reopen.' }
    } until ($windows.Count)
    if ($windows.Count -ne 1 -or !$windows[0].CloseMainWindow() -or !$windows[0].WaitForExit(30000)) {
        throw 'The updated window failed to close normally.'
    }
    Write-Output 'One-click upgrade reopened the new desktop version and closed cleanly.'
    if ((Test-Path -LiteralPath "$marker.previous") -or (Test-Path -LiteralPath "$target\$previous") -or
        (Get-ChildItem -LiteralPath $target -Directory -Filter '.hexshift-*')) {
        throw 'Obsolete runtime, backup marker or setup download remains.'
    }
    Assert-BundleHashes $target $hashes
    Assert-Settings
    Assert-Shortcuts $true

    Write-Output 'Upgrade to a single bin, legacy cleanup, settings and favorites verified.'
    # Exit code 7 means that PrepareToInstall refused to proceed.
    $v = [version]$version
    $future = @('electron-65535.65535.65535', '65535.65535.65535')
    if ($v.Build -lt 65535) {
        $future += "$($v.Major).$($v.Minor).$($v.Build+1)"
    }
    foreach ($newer in $future) {
        Set-Content -LiteralPath $marker -Value $newer -Encoding ascii
        $installLog = Join-Path $runner "downgrade-$newer.log"
        try {
            Invoke-SetupTest $setup ($install + ' /LOG="' + $installLog + '"') 7
        } finally {
            Get-Content -LiteralPath $installLog -ErrorAction SilentlyContinue |
                Select-String -Pattern 'HEXSHIFT version check|exit code|newer HEXSHIFT'
        }
        if ((Get-Content -LiteralPath $marker -Raw).Trim() -cne $newer) {
            throw 'The installer changed the current marker during a rejected downgrade.'
        }
    }
    Copy-Item -LiteralPath "$source\current.version" -Destination $marker -Force
    Assert-BundleHashes $target $hashes
} finally {
    Invoke-TestUninstall
}

# A new installation can opt out. An unattended repair must reuse that choice.
$target = Join-Path $runner ("HEXSHIFT opt-out " + [guid]::NewGuid())
if (Test-Path -LiteralPath $target) { throw "Test location exists: $target" }
$install = $flags + ' /SP- /DIR="' + $target + '"'
Invoke-SetupTest $setup ($install + ' /MERGETASKS="!desktopicon"')
try {
    Assert-Shortcuts $false
    Set-Content -LiteralPath "$target\bin\user-note.txt" -Value 'keep'
    Invoke-SetupTest $setup $install
    Assert-BundleHashes $target $hashes
    if ((Get-Content -LiteralPath "$target\bin\user-note.txt") -ne 'keep' -or
        (Get-ChildItem -LiteralPath $target -Directory -Filter '.hexshift-*')) {
        throw 'Repair changed an unrelated file or left a temporary runtime.'
    }
    Assert-Shortcuts $false
    Assert-Settings
} finally {
    Invoke-TestUninstall
}
Write-Output "HEXSHIFT $version passed install, update, shortcut preferences, downgrade prevention, settings and uninstall checks."

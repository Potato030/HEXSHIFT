param([string]$Target = (Join-Path $PSScriptRoot '..\..\build\desktop'))
$ErrorActionPreference = 'Stop'
$bundle = (Resolve-Path -LiteralPath $Target).Path
$testId = [guid]::NewGuid().ToString('N')
$name = "HEXSHIFT.Test.ModeSigning.v1.$testId"
$profile = Join-Path $bundle "mode-keys-$testId"
$provider = [Security.Cryptography.CngProvider]::MicrosoftSoftwareKeyStorageProvider
if ((Test-Path -LiteralPath $profile) -or [Security.Cryptography.CngKey]::Exists($name, $provider)) {
    throw 'Fixture name was already in use.'
}

function Start-ModeKeyFixture([string]$id) {
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = Join-Path $bundle 'HEXSHIFT.Engine.exe'
    $info.Arguments = '--no-process-access --root "{0}" --data "{1}"' -f $bundle, $profile
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.EnvironmentVariables['HEXSHIFT_MODE_TEST_ID'] = $id
    $process = [Diagnostics.Process]::Start($info)
    $first = $process.StandardOutput.ReadLineAsync()
    if (!$first.Wait(15000) -or ($first.Result | ConvertFrom-Json).event -ne 'state') {
        $process.StandardInput.Close()
        throw 'Missing fixture snapshot.'
    }
    return $process
}

function Invoke-ModeKeyFixture([string]$method, [hashtable]$params, [bool]$ok = $true) {
    $request = @{id = 1; method = $method; params = $params} | ConvertTo-Json -Compress
    $engine.StandardInput.WriteLine($request)
    do {
        $line = $engine.StandardOutput.ReadLineAsync()
        if (!$line.Wait(15000) -or !$line.Result) { throw 'Missing engine reply.' }
        $reply = $line.Result | ConvertFrom-Json
    } while ($reply.event -eq 'heartbeat')
    if ($reply.id -ne 1 -or $reply.ok -ne $ok -or $reply.event -or $reply.result.features) {
        throw "Unexpected event or result for $method."
    }
    return $reply.result
}

function Stop-ModeKeyFixture {
    Invoke-ModeKeyFixture 'shutdown' @{} | Out-Null
    if (!$engine.WaitForExit(5000) -or $engine.ExitCode -ne 0 -or $engine.StandardError.ReadToEnd()) {
        throw 'Fixture did not exit cleanly.'
    }
    $engine.Dispose()
}

function Test-ModeSignature([byte[]]$payload) {
    $reply = Invoke-ModeKeyFixture 'modeSign' @{payload = [Convert]::ToBase64String($payload)}
    $point = [Convert]::FromBase64String($reply.publicKey)
    $signature = [Convert]::FromBase64String($reply.signature)
    if ($point.Length -ne 64 -or $signature.Length -ne 64 -or @($reply.PSObject.Properties).Count -ne 2) {
        throw 'Expected a P-256 public point and a P1363 signature only.'
    }
    # Import only X and Y into a new verifier, without access to the signer's key.
    [byte[]]$public = [Text.Encoding]::ASCII.GetBytes('ECS1') + [BitConverter]::GetBytes(32) + $point
    $key = [Security.Cryptography.CngKey]::Import($public, [Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
    try {
        $verifier = [Security.Cryptography.ECDsaCng]::new($key)
        try {
            $verifier.HashAlgorithm = [Security.Cryptography.CngAlgorithm]::Sha256
            if (!$verifier.VerifyData($payload, $signature)) { throw 'Invalid signature.' }
            $changed = $payload.Clone()
            $changed[32] = $changed[32] -bxor 1
            if ($verifier.VerifyData($changed, $signature)) { throw 'Accepted modified content.' }
            $signature[0] = $signature[0] -bxor 1
            if ($verifier.VerifyData($payload, $signature)) { throw 'Accepted modified signature.' }
        } finally { $verifier.Dispose() }
    } finally { $key.Dispose() }
    return $reply.publicKey
}

$engine = $null
try {
    $engine = Start-ModeKeyFixture $testId
    [byte[]]$magic = 0x48, 0x58, 0x4D, 1
    [byte[]]$small = $magic + (New-Object byte[] 45)
    [byte[]]$large = $magic + (New-Object byte[] 32764)
    $encoded = [Convert]::ToBase64String($small)
    $wrong = $small.Clone()
    $wrong[3] = 2
    foreach ($bad in @(
        @{}, @{payload = $null}, @{payload = $false}, @{payload = $encoded; name = 'other'},
        @{payload = '!invalid'}, @{payload = $encoded + ' '},
        @{payload = [Convert]::ToBase64String((New-Object byte[] 49))},
        @{payload = [Convert]::ToBase64String($wrong)},
        @{payload = [Convert]::ToBase64String($small, 0, 48)},
        @{payload = [Convert]::ToBase64String([byte[]]($large + 0))}
    )) { Invoke-ModeKeyFixture 'modeSign' $bad $false | Out-Null }
    if ([Security.Cryptography.CngKey]::Exists($name, $provider)) { throw 'Invalid request created a key.' }
    $first = Test-ModeSignature $small
    $stored = [Security.Cryptography.CngKey]::Open($name, $provider)
    try {
        if ($stored.IsMachineKey -or $stored.IsEphemeral -or $stored.ExportPolicy -ne 'None' -or
            $stored.KeyUsage -ne 'Signing' -or $stored.KeySize -ne 256 -or
            $stored.Algorithm -ne [Security.Cryptography.CngAlgorithm]::ECDsaP256) { throw 'Invalid key policy.' }
    } finally { $stored.Dispose() }
    Stop-ModeKeyFixture
    $engine = $null
    $engine = Start-ModeKeyFixture $testId
    if ((Test-ModeSignature $large) -cne $first) { throw 'Signing key changed on restart.' }
    Stop-ModeKeyFixture
    $engine = $null
    $engine = Start-ModeKeyFixture ''
    $ephemeral = Test-ModeSignature $small
    if ($ephemeral -ceq $first -or (Test-ModeSignature $small) -cne $ephemeral) { throw 'Fixture isolation failed.' }
    Stop-ModeKeyFixture
    $engine = $null
} finally {
    if ($engine) {
        if (!$engine.HasExited) { $engine.StandardInput.Close(); [void]$engine.WaitForExit(5000) }
        $engine.Dispose()
    }
    if ([Security.Cryptography.CngKey]::Exists($name, $provider)) {
        $stored = [Security.Cryptography.CngKey]::Open($name, $provider)
        try { $stored.Delete() } finally { $stored.Dispose() }
    }
    if ((Test-Path -LiteralPath $profile) -and (Resolve-Path -LiteralPath $profile).Path -eq (Join-Path $bundle "mode-keys-$testId")) {
        Remove-Item -LiteralPath $profile -Recurse -Force
    }
}
Write-Output 'Mode signing: P-256 policy, restart, tamper detection, size limits and isolation passed.'

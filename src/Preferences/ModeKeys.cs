using System;
using System.Collections.Generic;
using System.Security.Cryptography;

namespace HEXSHIFT.Engine
{
    // The desktop and TEST builds have separate preferences but use the same
    // current-user CNG key. The private key never crosses the engine boundary.
    internal static class ModeKeys
    {
        const string UserKey = "HEXSHIFT.ModeSigning.v1";
        const int MaxPayload = 32768;
        static readonly CngProvider Provider = CngProvider.MicrosoftSoftwareKeyStorageProvider;
        static readonly object Gate = new object();
        static CngKey temporary;

        static CngKey Create(string name)
        {
            var options = new CngKeyCreationParameters
            {
                Provider = Provider,
                ExportPolicy = CngExportPolicies.None,
                KeyUsage = CngKeyUsages.Signing
            };
            // Never use MachineKey or OverwriteExistingKey.
            return CngKey.Create(CngAlgorithm.ECDsaP256, name, options);
        }

        static CngKey Open(bool fixture)
        {
            string name = UserKey;
            if (fixture)
            {
                // Fixtures cannot access the production key. Tests that span
                // process restarts use a unique, separately owned test name.
                Guid id;
                if (!Guid.TryParseExact(Environment.GetEnvironmentVariable("HEXSHIFT_MODE_TEST_ID"), "N", out id))
                {
                    if (temporary == null) temporary = Create(null);
                    using (var handle = temporary.Handle)
                        return CngKey.Open(handle, CngKeyHandleOpenOptions.EphemeralKey);
                }
                name = "HEXSHIFT.Test.ModeSigning.v1." + id.ToString("N");
            }
            if (CngKey.Exists(name, Provider, CngKeyOpenOptions.Silent))
                return CngKey.Open(name, Provider, CngKeyOpenOptions.Silent);
            return Create(name);
        }

        internal static object Sign(bool fixture, Dictionary<string, object> p)
        {
            object arg;
            if (p.Count != 1 || !p.TryGetValue("payload", out arg) || !(arg is string) ||
                ((string)arg).Length > ((MaxPayload + 2) / 3) * 4)
                throw new ArgumentException();
            // HXM v1, 16-byte salt, 12-byte IV, nonempty ciphertext, 16-byte tag.
            // Reject other formats before opening or creating the signing key.
            var bytes = Convert.FromBase64String((string)arg);
            if (bytes.Length < 49 || bytes.Length > MaxPayload || bytes[0] != 'H' ||
                bytes[1] != 'X' || bytes[2] != 'M' || bytes[3] != 1 ||
                Convert.ToBase64String(bytes) != (string)arg)
                throw new ArgumentException();

            lock (Gate)
            using (var key = Open(fixture))
            {
                if (key.IsMachineKey || key.Algorithm != CngAlgorithm.ECDsaP256 || key.KeySize != 256 ||
                    key.ExportPolicy != CngExportPolicies.None || key.KeyUsage != CngKeyUsages.Signing)
                    throw new CryptographicException();
                using (var signer = new ECDsaCng(key) { HashAlgorithm = CngAlgorithm.Sha256 })
                {
                    var point = signer.ExportParameters(false).Q;
                    var signature = signer.SignData(bytes);
                    // Fixed-width P-256 coordinates and IEEE P1363 r || s.
                    if (point.X.Length != 32 || point.Y.Length != 32 || signature.Length != 64)
                        throw new CryptographicException();
                    var publicKey = new byte[64];
                    Buffer.BlockCopy(point.X, 0, publicKey, 0, 32);
                    Buffer.BlockCopy(point.Y, 0, publicKey, 32, 32);
                    return new { publicKey = Convert.ToBase64String(publicKey), signature = Convert.ToBase64String(signature) };
                }
            }
        }
    }
}

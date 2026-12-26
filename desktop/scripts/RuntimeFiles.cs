using System;
using System.Collections.Generic;

// Keep retired names here. Setup also requires a match in the previous
// installation's inventory, so an unrelated file never qualifies by name alone.
internal static class RuntimeFiles
{
    internal static readonly HashSet<string> Root = new HashSet<string>(StringComparer.Ordinal) {
        "HEXSHIFT.exe", "HEXSHIFT_wer.dll", "LICENSE.electron.txt", "LICENSES.chromium.html",
        "THIRD-PARTY-NOTICES.txt", "chrome_100_percent.pak", "chrome_200_percent.pak",
        "d3dcompiler_47.dll", "dxcompiler.dll", "dxil.dll", "ffmpeg.dll", "icudtl.dat",
        "resources.pak", "snapshot_blob.bin", "v8_context_snapshot.bin", "version",
        "vk_swiftshader.dll", "vk_swiftshader_icd.json", "vulkan-1.dll"
    };
}

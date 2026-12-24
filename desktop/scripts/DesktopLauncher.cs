using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class DesktopLauncher
{
    const string Product = "HEXSHIFT";

    [STAThread]
    static void Main()
    {
        try
        {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string marker = Path.Combine(root, "current.version");
            if (!File.Exists(marker))
                throw new FileNotFoundException("current.version 파일이 없습니다. HEXSHIFT-Setup.exe로 다시 설치해 주세요.");
            string version = File.ReadAllText(marker).Trim();
            if (!Regex.IsMatch(version, @"\A(electron|app)-[0-9]+\.[0-9]+\.[0-9]+\z"))
                throw new InvalidDataException("앱 버전 정보가 올바르지 않습니다.");
            string name = Product + (version.StartsWith("electron-", StringComparison.Ordinal) ? ".exe" : ".App.exe");
            string directory = Path.Combine(root, version);
            string exe = Path.Combine(directory, name);
            if (!File.Exists(exe))
                throw new FileNotFoundException("앱 파일이 없습니다. HEXSHIFT-Setup.exe로 다시 설치해 주세요.", exe);
            Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = directory, UseShellExecute = false });
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}

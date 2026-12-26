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
            if (!Regex.IsMatch(version, @"\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}\z"))
                throw new InvalidDataException("앱 버전 정보가 올바르지 않습니다.");
            string directory = Path.Combine(root, "bin");
            string exe = Path.Combine(directory, Product + ".exe");
            if (!File.Exists(exe) || (File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0 ||
                (File.GetAttributes(exe) & FileAttributes.ReparsePoint) != 0)
                throw new FileNotFoundException("앱 파일이 없습니다. HEXSHIFT-Setup.exe로 다시 설치해 주세요.", exe);
            var info = FileVersionInfo.GetVersionInfo(exe);
            if (info.ProductName != Product ||
                version != new Version(info.FileMajorPart, info.FileMinorPart, info.FileBuildPart).ToString())
                throw new InvalidDataException("설치된 파일의 버전이 다릅니다. HEXSHIFT-Setup.exe를 다시 실행하세요.");
            Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = directory, UseShellExecute = false });
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}

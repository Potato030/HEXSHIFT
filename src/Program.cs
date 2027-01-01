using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace HEXSHIFT.Engine
{
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == Eu5.Eu5RepeatGuard.Mode)
                return Eu5.Eu5RepeatGuard.WaitForExpiry();
            if (args.Length == 1 && args[0] == Eu5.Eu5WindowGuard.Mode)
                return Eu5.Eu5WindowGuard.WaitForCleanup();
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            string root = AppDomain.CurrentDomain.BaseDirectory, data = Path.GetFullPath(Path.Combine(root, "..", "data"));
            bool fixture = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--root" && i + 1 < args.Length)
                    root = Path.GetFullPath(args[++i]);
                else if (args[i] == "--data" && i + 1 < args.Length)
                    data = Path.GetFullPath(args[++i]);
                else if (args[i] == "--no-process-access")
                    fixture = true;
                else
                    return 2;
            }

            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                string file = Path.Combine(root, "runtime", new System.Reflection.AssemblyName(e.Name).Name + ".dll");
                return File.Exists(file) ? System.Reflection.Assembly.LoadFrom(file) : null;
            };
            try
            {
                return Run(root, data, fixture);
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e);
                return 1;
            }
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static int Run(string root, string data, bool fixture)
        {
            bool created;
            using (var mutex = new Mutex(true, fixture ? "Local\\HEXSHIFT.EngineFixture." + Process.GetCurrentProcess().Id : "Local\\YhCheat.Desktop", out created))
            {
                if (!created)
                {
                    Console.Error.WriteLine("HEXSHIFT 또는 다른 테스트/백업 앱이 실행 중입니다. 기존 앱을 닫고 HEXSHIFT를 다시 실행하세요.");
                    return 3;
                }

                using (var host = new EngineHost(root, data, fixture))
                {
                    host.Start();
                    Application.Run(host);
                    return 0;
                }
            }
        }
    }
}

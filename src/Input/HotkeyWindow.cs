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
    sealed class HotkeyWindow : NativeWindow, IDisposable
    {
        readonly Action<int> action;
        readonly Action<IntPtr> padInput;
        public HotkeyWindow(Action<int> action, Action<IntPtr> input)
        {
            this.action = action;
            padInput = input;
            CreateHandle(new CreateParams { Caption = "HEXSHIFT.Engine.Message", Parent = new IntPtr(-3) });
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0xff)
                padInput(m.LParam);
            if (m.Msg == 0x312)
                action(m.WParam.ToInt32());
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            DestroyHandle();
        }
    }
}

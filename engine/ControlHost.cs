using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[assembly: AssemblyTitle("Fault Line")]
[assembly: AssemblyProduct("Fault Line")]
[assembly: AssemblyDescription("Fault Line control panel")]

// Host Tk in the branded process so Windows pins the correct executable.
internal static class ControlHost {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
    [DllImport("python314.dll", CallingConvention=CallingConvention.Cdecl)]
    static extern int Py_Main(int count, IntPtr args);

    [STAThread]
    static int Main() {
        try {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                                       @"AppData\Local\Python\pythoncore-3.14-64");
            string script = Path.Combine(root, "Fault Line.pyw");
            if (!File.Exists(script)) throw new FileNotFoundException("Keep Fault Line.exe beside Fault Line.pyw.");
            if (LoadLibraryEx(Path.Combine(home,"python314.dll"), IntPtr.Zero, 0x1100)==IntPtr.Zero)
                throw new Exception("Could not load the installed 64-bit Python 3.14 runtime.");
            Environment.SetEnvironmentVariable("PYTHONHOME",home);
            Environment.SetEnvironmentVariable("TCL_LIBRARY",Path.Combine(home,@"tcl\tcl8.6"));
            Environment.SetEnvironmentVariable("TK_LIBRARY",Path.Combine(home,@"tcl\tk8.6"));
            string[] args = { Path.Combine(home,"pythonw.exe"), script };
            IntPtr argv = Marshal.AllocHGlobal((args.Length+1)*IntPtr.Size);
            for (int i=0; i<args.Length; i++)
                Marshal.WriteIntPtr(argv,i*IntPtr.Size,Marshal.StringToHGlobalUni(args[i]));
            Marshal.WriteIntPtr(argv,args.Length*IntPtr.Size,IntPtr.Zero);
            int result = Py_Main(args.Length,argv);
            if (result!=0) throw new Exception("Control panel startup failed. Check the Python installation.");
            return result;
        } catch (Exception error) {
            MessageBox.Show(error.Message,"Fault Line",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}

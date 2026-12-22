// Starts the local server without a console window, opens the program in its own window,
// and stops the server when that window is closed. C# 5, built by build.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Albion Profit Finder")]
[assembly: AssemblyProduct("Albion Profit Finder")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Launcher
{
    const string Title = "Albion Profit Finder";
    const string Address = "http://127.0.0.1:8310/";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly Queue<string> Errors = new Queue<string>();

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        bool first;
        using (new Mutex(true, "AlbionProfitFinder.Launcher", out first))
        {
            Process server = null;
            try
            {
                if (!Answers())
                {
                    if (!first) return; // The other copy is still starting and will open the window.
                    server = StartServer();
                    if (server == null) return;
                }
                Process window = OpenWindow();
                if (server == null) return; // Already running: the copy that started it looks after it.
                if (window != null) window.WaitForExit();
                else MessageBox.Show("Albion Profit Finder is open in your browser.\n\nPress OK when you are done, and it stops.", Title);
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                if (server != null && !server.HasExited) server.Kill();
            }
        }
    }

    static bool Answers()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Address + "api/ping");
            req.Proxy = null;
            req.Timeout = 1000;
            using (var res = req.GetResponse())
            using (var reader = new StreamReader(res.GetResponseStream()))
                return reader.ReadToEnd().Contains("albion-profit-finder");
        }
        catch (WebException)
        {
            return false;
        }
    }

    static Process StartServer()
    {
        string node = FindNode();
        if (node == null)
        {
            var pick = MessageBox.Show("This program needs Node.js 22 or newer, which is free.\n\nOpen the download page?", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (pick == DialogResult.Yes) Process.Start("https://nodejs.org/en/download");
            return null;
        }
        var info = new ProcessStartInfo(node, "src/server.js --parent=" + Process.GetCurrentProcess().Id)
        {
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true
        };
        Process p = Process.Start(info);
        p.OutputDataReceived += delegate { };
        p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            lock (Errors)
            {
                Errors.Enqueue(e.Data);
                if (Errors.Count > 8) Errors.Dequeue();
            }
        };
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        for (int i = 0; i < 150; i++)
        {
            if (Answers()) return p;
            if (p.HasExited) break;
            Thread.Sleep(100);
        }
        if (!p.HasExited) p.Kill();
        p.WaitForExit();
        string text;
        lock (Errors) text = string.Join("\n", Errors.ToArray());
        MessageBox.Show("The program could not start.\n\n" + text, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        return null;
    }

    static string FindNode()
    {
        var folders = new List<string>((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
        folders.Add(Path.Combine(Environment.GetEnvironmentVariable("ProgramW6432") ?? "", "nodejs"));
        foreach (string folder in folders)
        {
            try
            {
                string file = Path.Combine(folder.Trim().Trim('"'), "node.exe");
                if (folder.Trim() != "" && File.Exists(file)) return file;
            }
            catch (ArgumentException) { } // A broken PATH entry.
        }
        return null;
    }

    /// <summary>Opens the page as a window of its own. Null when it had to go to the ordinary browser instead.</summary>
    static Process OpenWindow()
    {
        string browser = FindBrowser("msedge.exe") ?? FindBrowser("chrome.exe");
        if (browser == null)
        {
            Process.Start(Address);
            return null;
        }
        // A profile of its own keeps the window apart from the normal browser, so closing it can be noticed.
        string profile = Path.Combine(Root, "data", "window");
        Directory.CreateDirectory(profile);
        return Process.Start(new ProcessStartInfo(browser,
            "--app=" + Address + " --user-data-dir=\"" + profile + "\" --window-size=1500,950 --no-first-run --no-default-browser-check --disable-background-mode --disable-extensions --disable-sync")
        {
            UseShellExecute = false
        });
    }

    static string FindBrowser(string exe)
    {
        foreach (RegistryKey hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            using (RegistryKey key = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
            {
                string path = key == null ? null : key.GetValue(null) as string;
                if (path != null && File.Exists(path.Trim('"'))) return path.Trim('"');
            }
        }
        return null;
    }
}

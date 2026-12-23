// Passes on what the Albion Online server sends to this PC, so that Albion Profit Finder can find what the player asked for in it: spec levels, market pages and trade mails.
// It only listens, through the Npcap driver, and only to packets that come from the game server's port. It sends nothing,
// writes nothing to disk, and never touches the game itself. Started by the program with "reader/SpecReader.exe".
// C# 5, for the compiler that comes with Windows.
//
// Output, for each message: the length of what follows (4 bytes, little endian), a kind (1 byte), and
//   kind 1: the server's address (4 bytes), the port on this PC (2 bytes, big endian), the content of the packet
//   kind 2: a line of text: "listening N" or "failed why"
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class SpecReader
{
    const string Filter = "udp src port 5056";
    // Windows can hand over several packets joined into one, so there has to be room for them.
    const int Most = 262144;
    const int NoDriver = 3;

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetDllDirectory(string path);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibrary(string name);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern int pcap_findalldevs(out IntPtr all, StringBuilder error);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern void pcap_freealldevs(IntPtr all);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl, CharSet = CharSet.Ansi)] static extern IntPtr pcap_open_live(string device, int most, int promiscuous, int wait, StringBuilder error);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern int pcap_datalink(IntPtr handle);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl, CharSet = CharSet.Ansi)] static extern int pcap_compile(IntPtr handle, out Program program, string filter, int optimize, uint mask);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern int pcap_setfilter(IntPtr handle, ref Program program);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern void pcap_freecode(ref Program program);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern int pcap_next_ex(IntPtr handle, out IntPtr header, out IntPtr data);
    [DllImport("wpcap", CallingConvention = CallingConvention.Cdecl)] static extern void pcap_close(IntPtr handle);

    [StructLayout(LayoutKind.Sequential)] struct Program { public uint Length; public IntPtr Code; }
    [StructLayout(LayoutKind.Sequential)] struct Device { public IntPtr Next, Name, Description, Addresses; public uint Flags; }

    static readonly object Lock = new object();
    static readonly Dictionary<string, bool> Open = new Dictionary<string, bool>();
    static Stream Out;

    static int Main()
    {
        Out = Console.OpenStandardOutput();
        SetDllDirectory(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "Npcap"));
        if (LoadLibrary("wpcap.dll") == IntPtr.Zero) return NoDriver;

        // The program holds the other end of our input. When it is gone, so are we.
        var watch = new Thread(delegate()
        {
            var input = Console.OpenStandardInput();
            var one = new byte[64];
            try { while (input.Read(one, 0, one.Length) > 0) { } } catch (IOException) { }
            Environment.Exit(0);
        });
        watch.IsBackground = true;
        watch.Start();

        int said = -1;
        while (true)
        {
            string why = Listen();
            int count;
            lock (Open) count = Open.Count;
            if (count != said)
            {
                said = count;
                Say(count > 0 ? "listening " + count : "failed " + why);
            }
            Thread.Sleep(10000); // A VPN or another network may be switched on later.
        }
    }

    /// <summary>Starts listening on every network connection that is not listened to yet.</summary>
    static string Listen()
    {
        var error = new StringBuilder(512);
        IntPtr all;
        if (pcap_findalldevs(out all, error) != 0) return error.ToString();
        try
        {
            for (IntPtr at = all; at != IntPtr.Zero; )
            {
                var device = (Device)Marshal.PtrToStructure(at, typeof(Device));
                at = device.Next;
                string name = Marshal.PtrToStringAnsi(device.Name);
                if ((device.Flags & 1) != 0) continue; // This PC talking to itself.
                lock (Open) if (Open.ContainsKey(name)) continue;
                IntPtr handle = pcap_open_live(name, Most, 0, 200, error);
                if (handle == IntPtr.Zero) continue; // Some connections cannot be listened to. The others still can.
                Program program;
                if (pcap_compile(handle, out program, Filter, 1, 0xffffffff) != 0) { pcap_close(handle); continue; }
                bool ok = pcap_setfilter(handle, ref program) == 0;
                pcap_freecode(ref program);
                if (!ok) { pcap_close(handle); continue; }
                lock (Open) Open[name] = true;
                var thread = new Thread(delegate() { Read(handle, name); });
                thread.IsBackground = true;
                thread.Start();
            }
        }
        finally { pcap_freealldevs(all); }
        return error.Length > 0 ? error.ToString() : "no network connection";
    }

    static void Read(IntPtr handle, string name)
    {
        int link = pcap_datalink(handle);
        while (true)
        {
            IntPtr header, data;
            int got = pcap_next_ex(handle, out header, out data);
            if (got < 0) break; // The connection is gone.
            if (got == 0) continue;
            int length = Marshal.ReadInt32(header, 8);
            var packet = new byte[length];
            Marshal.Copy(data, packet, 0, length);
            Pass(packet, link);
        }
        pcap_close(handle);
        lock (Open) Open.Remove(name);
    }

    static void Pass(byte[] p, int link)
    {
        int ip;
        if (link == 1)
        {
            if (p.Length < 18) return;
            ip = p[12] == 0x81 && p[13] == 0 ? 18 : 14;
            if (p[ip - 2] != 8 || p[ip - 1] != 0) return;
        }
        else if (link == 0) ip = 4;
        else if (link == 12 || link == 14 || link == 101 || link == 228) ip = 0;
        else return;
        if (p.Length < ip + 28 || p[ip] >> 4 != 4 || p[ip + 9] != 17) return;
        if (((p[ip + 6] & 0x1f) << 8 | p[ip + 7]) != 0) return; // The rest of a packet that was cut up.
        int udp = ip + (p[ip] & 15) * 4;
        int total = p[ip + 2] << 8 | p[ip + 3];
        int end = total == 0 ? p.Length : Math.Min(p.Length, ip + total); // Without the filling of short packets.
        int length = end - udp - 8;
        if (length <= 0) return;
        var body = new byte[6 + length];
        Buffer.BlockCopy(p, ip + 12, body, 0, 4);
        Buffer.BlockCopy(p, udp + 2, body, 4, 2);
        Buffer.BlockCopy(p, udp + 8, body, 6, length);
        Write(1, body);
    }

    static void Say(string text) { Write(2, Encoding.UTF8.GetBytes(text)); }

    static void Write(byte kind, byte[] body)
    {
        var message = new byte[5 + body.Length];
        BitConverter.GetBytes(body.Length + 1).CopyTo(message, 0);
        message[4] = kind;
        body.CopyTo(message, 5);
        lock (Lock)
        {
            try { Out.Write(message, 0, message.Length); Out.Flush(); }
            catch (IOException) { Environment.Exit(0); }
        }
    }
}

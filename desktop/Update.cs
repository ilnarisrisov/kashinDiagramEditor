using System;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Net.Http;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;

internal static class Update
{
    const string Manifest = "Kashin-update.txt";
    const string Store = "KashinVersions";
    static readonly string Here = Application.StartupPath;
    static readonly DirectoryInfo Parent = Directory.GetParent(Here);
    static readonly bool InStore = Parent != null && Parent.Name == Store;
    internal static readonly string Root = InStore ? Parent.Parent.FullName : Here;
    static readonly string Versions = Path.Combine(Root, Store);
    static readonly string Active = Path.Combine(Versions, "current");
    static readonly string[] Files = {
        "Kashin.exe", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
        "WebView2Loader.dll", "LICENSE.txt", "editor/index.html", "editor/editor.js", "editor/editor.css"
    };

    static string Hash(string file)
    {
        using (var stream = File.OpenRead(file))
        using (var algorithm = SHA256.Create())
            return BitConverter.ToString(algorithm.ComputeHash(stream)).Replace("-", "");
    }

    sealed class Entry
    {
        public string Name, Digest;
        public int Size;
        public bool Matches(string path)
        {
            return File.Exists(path) && new FileInfo(path).Length == Size && Hash(path) == Digest;
        }
    }

    static Entry[] Verify(string text, string expected)
    {
        int split = text.IndexOf('\n');
        if (split < 1) throw new InvalidDataException();
        var body = text.Substring(split + 1);
        using (var key = new RSACryptoServiceProvider(new CspParameters(24)))
        {
            key.PersistKeyInCsp = false;
            key.FromXmlString(Release.Key);
            if (!key.VerifyData(Encoding.ASCII.GetBytes(body), "SHA256",
                Convert.FromBase64String(text.Substring(0, split)))) throw new InvalidDataException();
        }
        var lines = body.Split('\n');
        if (lines.Length != Files.Length + 1 || lines[0] != expected ||
            new Version(expected) <= new Version(Release.Version)) throw new InvalidDataException();
        var entries = new Entry[Files.Length];
        for (int i = 0; i < Files.Length; i++)
        {
            var fields = lines[i+1].Split(' ');
            if (fields.Length != 3 || fields[0] != Path.GetFileName(Files[i])) throw new InvalidDataException();
            int size = int.Parse(fields[1]);
            if (size <= 0 || size > 32*1024*1024) throw new InvalidDataException();
            entries[i] = new Entry { Name = Files[i], Size = size, Digest = fields[2] };
        }
        return entries;
    }

    // Only the MSI entry point follows the pointer. A damaged copy cannot replace the base.
    internal static bool LaunchCurrent()
    {
        if (InStore || !File.Exists(Active)) return false;
        try
        {
            var id = Guid.ParseExact(File.ReadAllText(Active), "N").ToString("N");
            var directory = Path.Combine(Versions, id);
            var text = File.ReadAllText(Path.Combine(directory, Manifest));
            var version = text.Split('\n')[1];
            if (new Version(version) <= new Version(Release.Version)) return false;
            foreach (var item in Verify(text, version))
                if (!item.Matches(Path.Combine(directory, item.Name))) throw new InvalidDataException();
            Start(directory, "");
            return true;
        }
        catch
        {
            MessageBox.Show("Не удалось открыть обновление. Запускается установленная версия.");
            return false;
        }
    }

    static Process Start(string directory, string arguments)
    {
        return Process.Start(new ProcessStartInfo(Path.Combine(directory, "Kashin.exe"), arguments) {
            WorkingDirectory = directory, UseShellExecute = false
        });
    }

    static async Task<byte[]> Get(string version, string name, int limit, Action<int> received, CancellationToken token)
    {
        using (var buffer = new MemoryStream())
        {
#if TEST_BUILD
            using (var input = File.OpenRead(Path.Combine(Root, "fixture", name)))
#else
            using (var client = new HttpClient())
            using (var response = await client.GetAsync("https://github.com/ilnarisrisov/kashinDiagramEditor/releases/download/v"
                + version + "/" + name, HttpCompletionOption.ResponseHeadersRead, token))
            using (var input = await response.EnsureSuccessStatusCode().Content.ReadAsStreamAsync())
            using (token.Register(input.Dispose))
#endif
            {
                var chunk = new byte[16384];
                int n;
                while ((n = await input.ReadAsync(chunk, 0, chunk.Length, token)) > 0)
                {
                    if (buffer.Length + n > limit) throw new InvalidDataException();
                    buffer.Write(chunk, 0, n);
                    received(n);
#if TEST_BUILD
                    await Task.Delay(180, token);
#endif
                }
            }
            return buffer.ToArray();
        }
    }

    internal static async Task Install(string version, string snapshot, Action<string> report, CancellationToken token)
    {
        if (!Regex.IsMatch(version, @"\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z") ||
            Encoding.UTF8.GetByteCount(snapshot) > 32*1024*1024) throw new InvalidDataException();
        Directory.CreateDirectory(Versions);
        using (var mutex = File.Open(Path.Combine(Versions, "lock"), FileMode.OpenOrCreate, FileAccess.Write, FileShare.None))
        {
            string original = File.Exists(Active) ? File.ReadAllText(Active) : "";
            if (InStore && original != new DirectoryInfo(Here).Name) throw new IOException();
            if (!InStore && Regex.IsMatch(original, "^[0-9a-f]{32}$"))
            {
                var previous = Path.Combine(Versions, original, Manifest);
                if (File.Exists(previous) && new Version(File.ReadAllLines(previous)[1]) > new Version(version))
                    throw new InvalidDataException();
            }
            report("verify");
            var text = Encoding.ASCII.GetString(await Get(version, Manifest, 8192, n => {}, token));
            var entries = Verify(text, version);
            string id = Guid.NewGuid().ToString("N");
            var directory = Path.Combine(Versions, id);
            Directory.CreateDirectory(Path.Combine(directory, "editor"));
            bool committed = false;
            try
            {
                File.WriteAllText(Path.Combine(directory, Manifest), text);
                int total = 0, done = 0;
                foreach (var item in entries)
                {
                    string source = Path.Combine(Here, item.Name);
                    if (item.Matches(source)) File.Copy(source, Path.Combine(directory, item.Name));
                    else total += item.Size;
                }
                report("0");
                foreach (var item in entries)
                {
                    token.ThrowIfCancellationRequested();
                    string target = Path.Combine(directory, item.Name);
                    if (!File.Exists(target))
                    {
                        var bytes = await Get(version, Path.GetFileName(item.Name), item.Size, n => {
                            done += n;
                            report((100L * done / total).ToString());
                        }, token);
                        File.WriteAllBytes(target, bytes);
                    }
                    if (!item.Matches(target)) throw new InvalidDataException();
                }
                token.ThrowIfCancellationRequested();
                report("restart");
                var resume = Path.Combine(directory, "resume.bin");
                File.WriteAllBytes(resume, ProtectedData.Protect(Encoding.UTF8.GetBytes(snapshot),
                    null, DataProtectionScope.CurrentUser));
                using (var ready = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\KashinReady" + id))
                using (var accept = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\KashinAccept" + id))
                using (var child = Start(directory, "--trial"))
                {
                    for (int i=0; i<450 && !child.HasExited; i++)
                    {
                        if (ready.WaitOne(0))
                        {
                            var pending = Path.Combine(directory, "pointer");
                            File.WriteAllText(pending, id);
                            if (File.Exists(Active)) File.Replace(pending, Active, null);
                            else File.Move(pending, Active);
                            committed = true;
                            accept.Set();
                            return;
                        }
                        await Task.Delay(100);
                    }
                    throw new IOException("Startup failed");
                }
            }
            finally
            {
                if (!committed)
                {
                    // This unique staging directory was created by this invocation.
                    try { Directory.Delete(directory, true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
                }
            }
        }
    }

    internal static async Task<bool> Confirm()
    {
        if (!InStore) return false;
        var id = new DirectoryInfo(Here).Name;
        using (var ready = EventWaitHandle.OpenExisting("Local\\KashinReady" + id))
        using (var accept = EventWaitHandle.OpenExisting("Local\\KashinAccept" + id))
        {
            ready.Set();
            return await Task.Run(() => accept.WaitOne(50000));
        }
    }
}

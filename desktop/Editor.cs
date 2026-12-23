using System;
using System.IO;
using System.Net.Http;
using System.Threading.Tasks;
using System.Text;
using System.Security.Cryptography;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Editor : Form
{
    const string Home = "https://kashin.invalid/index.html";
    const string Filter = "Диаграмма Кашина (*.json)|*.json";
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        System.Net.ServicePointManager.SecurityProtocol = System.Net.SecurityProtocolType.Tls12;
        if (global::Update.LaunchCurrent()) return;
        bool test = args.Length == 1 && args[0] == "--trial";
#if TEST_BUILD
        if (test && Environment.GetEnvironmentVariable("KASHIN_SMOKE") == "fail") return;
#endif
        Application.Run(new Editor { trial = test, Opacity = test ? 0 : 1, ShowInTaskbar = !test });
    }

    Editor()
    {
        Text = "Редактор диаграмм Кашина";
        WindowState = FormWindowState.Maximized;
        Controls.Add(view);
    }

    protected override async void OnShown(EventArgs args)
    {
        base.OnShown(args);
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                       "Kashin", "WebView");
#if TEST_BUILD
            profile = Path.Combine(global::Update.Root, "TestProfile");
            Text += " (DEV)";
#endif
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(env);
            var browser = view.CoreWebView2;
            browser.SetVirtualHostNameToFolderMapping("kashin.invalid",
                Path.Combine(Application.StartupPath, "editor"), CoreWebView2HostResourceAccessKind.Deny);
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.Settings.AreDevToolsEnabled = false;
            browser.Settings.AreBrowserAcceleratorKeysEnabled = false;
            browser.NavigationStarting += (s, e) => e.Cancel = e.Uri != Home;
            browser.NewWindowRequested += (s, e) => e.Handled = true;
            if (trial)
            {
                var bytes = ProtectedData.Unprotect(File.ReadAllBytes(Path.Combine(Application.StartupPath, "resume.bin")),
                    null, DataProtectionScope.CurrentUser);
                await browser.AddScriptToExecuteOnDocumentCreatedAsync(
                    "window.kashinResume='" + Convert.ToBase64String(bytes) + "';");
            }
#if TEST_BUILD
            await browser.AddScriptToExecuteOnDocumentCreatedAsync("window.kashinDemo='" + Release.DemoVersion + "';");
#endif
            browser.WebMessageReceived += (s, e) => {
                if (e.Source != Home) return;
                var request = e.TryGetWebMessageAsString();
                BeginInvoke(new Action(() => HandleRequest(request)));
            };
            browser.Navigate(Home);
        }
        catch (Exception ex)
        {
            if (trial) { allowExit = true; Close(); return; }
            MessageBox.Show("Проверьте установку Microsoft Edge WebView2 Runtime.\n" + ex.Message, Text);
            Close();
        }
    }

    bool trial;
    System.Threading.CancellationTokenSource transfer;

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (transfer != null) e.Cancel = true;
        else if (unsaved && !allowExit && !trial)
        {
            e.Cancel = true;
            view.CoreWebView2.PostWebMessageAsString("confirm-close");
        }
        base.OnFormClosing(e);
    }

    async void HandleRequest(string request)
    {
        var browser = view.CoreWebView2;
        if (request == "dirty" || request == "clean") { unsaved = request == "dirty"; return; }
        if (request == "close-approved") { allowExit = true; Close(); return; }
        if (request.StartsWith("server\n", StringComparison.Ordinal))
        {
            var response = await ContactServer(request);
            if (!IsDisposed && !view.IsDisposed) browser.PostWebMessageAsString("server:" + response);
            return;
        }
        if (request == "ready")
        {
            if (!trial) return;
            trial = false;
            allowExit = true;
            try
            {
                if (!await global::Update.Confirm()) { Close(); return; }

#if TEST_BUILD
                if (Environment.GetEnvironmentVariable("KASHIN_SMOKE") == "1")
                {
                    var state = await view.ExecuteScriptAsync("document.querySelector('.updates').innerText + '|' + document.querySelector('.triangle title').textContent");
                    File.WriteAllText(Path.Combine(global::Update.Root, "result.txt"), state);
                    Close();
                    return;
                }
#endif
                allowExit = false;
                Opacity = 1;
                ShowInTaskbar = true;
                Activate();
                File.Delete(Path.Combine(Application.StartupPath, "resume.bin"));
            }
            catch { if (Opacity == 0) Close(); }
            return;
        }
        if (request == "cancel-update")
        {
            if (transfer != null) transfer.Cancel();
            return;
        }
        if (transfer != null || trial) return;
        if (!request.StartsWith("update:", StringComparison.Ordinal))
        {
            browser.PostWebMessageAsString("file:" + ChooseFile(request));
            return;
        }
        int split = request.IndexOf('\n');
        if (split < 8) return;
        Action<string> report = value => browser.PostWebMessageAsString("update:" + value);
        transfer = new System.Threading.CancellationTokenSource(TimeSpan.FromMinutes(3));
        bool success = false;
        try
        {
            await global::Update.Install(request.Substring(7, split-7), request.Substring(split+1), report, transfer.Token);
            success = true;
        }
        catch (InvalidDataException) { report("invalid"); }
        catch (Exception) { report(transfer.IsCancellationRequested ? "stopped" : "failed"); }
        finally { transfer.Dispose(); transfer = null; }
        if (success) { allowExit = true; Close(); }
    }


    bool unsaved;
    bool allowExit;
    string currentFile, pendingFile, savePath;
    bool createOnly;
    DateTime modified, pendingModified;
    const int MaxBytes = 16 * 1024 * 1024;
#if TEST_BUILD
    const string Server = "http://127.0.0.1:5173/api/diagrams";
    string FolderRecord { get { return Path.Combine(global::Update.Root, "folder.txt"); } }
#else
    const string Server = "https://ilnar.taila388b6.ts.net/api/diagrams";
    string FolderRecord { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Kashin", "folder.txt"); } }
#endif

    static async Task<string> ContactServer(string request)
    {
        try
        {
            var fields = request.Split(new[] { '\n' }, 4);
            var method = fields[1];
            Guid id;
            string url = Server;
            if (method == "GET" || method == "PATCH")
            {
                if (!Guid.TryParseExact(fields[2], "D", out id)) throw new InvalidDataException();
                url += "/" + id;
            }
            else if (method != "POST") throw new InvalidDataException();
            using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
            using (var message = new HttpRequestMessage(new HttpMethod(method), url))
            {
                client.Timeout = TimeSpan.FromSeconds(10);
                client.MaxResponseContentBufferSize = MaxBytes;
                if (method != "GET") message.Content = new StringContent(fields[3], Encoding.UTF8, "application/json");
                using (var response = await client.SendAsync(message))
                {
                    if (!response.IsSuccessStatusCode) return "error:Ошибка сервера " + (int)response.StatusCode;
                    return await response.Content.ReadAsStringAsync();
                }
            }
        }
        catch { return "error:Сервер недоступен"; }
    }

    string PreviousFolder()
    {
        try
        {
            var folder = File.ReadAllText(FolderRecord);
            if (Directory.Exists(folder)) return folder;
        }
        catch (IOException) {}
        catch (UnauthorizedAccessException) {}
        return "";
    }

    void Remember(string path, DateTime stamp)
    {
        currentFile = path;
        modified = stamp;
        try { File.WriteAllText(FolderRecord, Path.GetDirectoryName(path)); }
        catch (IOException) {}
        catch (UnauthorizedAccessException) {}
    }

    static void CheckExtension(string path)
    {
        if (!String.Equals(Path.GetExtension(path), ".json", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Выберите файл .json");
    }

    void WriteDocument(string path, string text, bool quick, bool mustCreate = false)
    {
        CheckExtension(path);
        if (Encoding.UTF8.GetByteCount(text) > MaxBytes) throw new IOException("Размер файла превышает 16 МБ");
        var temp = Path.Combine(Path.GetDirectoryName(path), Guid.NewGuid().ToString("N") + ".tmp");
        bool replace = !mustCreate && File.Exists(path);
        try
        {
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                var bytes = Encoding.UTF8.GetBytes(text);
                output.Write(bytes, 0, bytes.Length);
                output.Flush(true);
            }
            if (quick && (!replace || modified != File.GetLastWriteTimeUtc(path)))
                throw new IOException("Файл удалён или изменён извне. Используйте «Сохранить как…»");
            if (replace) File.Replace(temp, path, null);
            else File.Move(temp, path);
            Remember(path, File.GetLastWriteTimeUtc(path));
        }
        finally
        {
            try { File.Delete(temp); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }

    string ChooseFile(string request)
    {
        try
        {
            if (request == "accept-open" && pendingFile != null)
            {
                Remember(pendingFile, pendingModified);
                pendingFile = null;
                return "ok";
            }
            pendingFile = null;
            if (request == "show-folder" && currentFile != null)
            {
                var folder = Path.GetDirectoryName(currentFile);
                if (!Directory.Exists(folder)) throw new IOException("Папка недоступна");
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(folder) { UseShellExecute = true });
                return "ok";
            }
            if (request == "open")
            {
                using (var dialog = new OpenFileDialog { Filter = Filter, InitialDirectory = PreviousFolder(), RestoreDirectory = true })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK) return "";
                    var path = dialog.FileName;
                    CheckExtension(path);
                    var info = new FileInfo(path);
                    if (info.Length > MaxBytes) throw new IOException("Размер файла превышает 16 МБ");
                    pendingModified = info.LastWriteTimeUtc;
                    var text = File.ReadAllText(path);
                    pendingFile = path;
                    return info.Name + "\n" + text;
                }
            }
            var parts = request.Split(new[] { '\n' }, 2);
            if (parts.Length != 2) throw new InvalidDataException();
            if (parts[0] == "commit-save" && savePath != null)
            {
                string chosen = savePath;
                savePath = null;
                WriteDocument(chosen, parts[1], false, createOnly);
                return Path.GetFileName(chosen);
            }
            savePath = null;
            if (parts[0] == "save" && currentFile != null)
            {
                var document = parts[1].Split(new[] { '\n' }, 2);
                if (document.Length != 2 || document[0] != Path.GetFileName(currentFile))
                    throw new IOException("Проверьте имя файла и используйте «Сохранить как…»");
                WriteDocument(currentFile, document[1], true);
                return Path.GetFileName(currentFile);
            }
            if (parts[0] != "rename" && parts[0] != "choose-save") throw new InvalidDataException();
            string name = parts[1];
            if (name != Path.GetFileName(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                throw new InvalidDataException("Недопустимое имя файла");
            CheckExtension(name);
            var saveFolder = PreviousFolder();
            if (parts[0] == "rename" && currentFile != null)
            {
                saveFolder = Path.GetDirectoryName(currentFile);
                var sibling = Path.Combine(saveFolder, name);
                // Never replace a file that appears between the collision check and the move.
                if (Directory.Exists(saveFolder) && !File.Exists(sibling) && !Directory.Exists(sibling))
                {
                    savePath = sibling;
                    createOnly = true;
                    return name;
                }
            }
            using (var dialog = new SaveFileDialog { Filter = Filter, DefaultExt = "json", FileName = name,
                RestoreDirectory = true, InitialDirectory = saveFolder, OverwritePrompt = true })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return "";
                CheckExtension(dialog.FileName);
                savePath = dialog.FileName;
                createOnly = !File.Exists(savePath);
                return Path.GetFileName(savePath);
            }
        }
        catch (Exception ex) { return "error:" + ex.Message; }
    }
}

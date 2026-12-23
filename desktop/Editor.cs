using System;
using System.IO;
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
            if (trial) { Close(); return; }
            MessageBox.Show("Проверьте установку Microsoft Edge WebView2 Runtime.\n" + ex.Message, Text);
            Close();
        }
    }

    bool trial;
    System.Threading.CancellationTokenSource transfer;

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (transfer != null) e.Cancel = true;
        base.OnFormClosing(e);
    }

    async void HandleRequest(string request)
    {
        var browser = view.CoreWebView2;
        if (request == "ready")
        {
            if (!trial) return;
            trial = false;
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
            browser.PostWebMessageAsString(ChooseFile(request));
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
        if (success) Close();
    }


    string ChooseFile(string request)
    {
        try
        {
            if (request == "open")
            {
                using (var dialog = new OpenFileDialog { Filter = Filter })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK) return "";
                    if (new FileInfo(dialog.FileName).Length > 16 * 1024 * 1024)
                        throw new IOException("Размер файла превышает 16 МБ");
                    return File.ReadAllText(dialog.FileName);
                }
            }
            if (System.Text.Encoding.UTF8.GetByteCount(request) > 16 * 1024 * 1024)
                throw new IOException("Размер файла превышает 16 МБ");
            using (var dialog = new SaveFileDialog { Filter = Filter, DefaultExt = "json", FileName = "Диаграмма.json" })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return "";
                File.WriteAllText(dialog.FileName, request);
                return Path.GetFileName(dialog.FileName);
            }
        }
        catch (Exception ex) { return "error:" + ex.Message; }
    }
}

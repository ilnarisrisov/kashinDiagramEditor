using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Editor : Form
{
    const string Home = "https://kashin.invalid/index.html";
    const string Filter = "Диаграмма Кашина (*.json)|*.json";
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.Run(new Editor());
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
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(env);
            var browser = view.CoreWebView2;
            browser.SetVirtualHostNameToFolderMapping("kashin.invalid",
                Path.Combine(Application.StartupPath, "editor"), CoreWebView2HostResourceAccessKind.Deny);
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.Settings.AreDevToolsEnabled = false;
            browser.Settings.AreBrowserAcceleratorKeysEnabled = false;
            browser.NavigationStarting += (s, e) => e.Cancel = e.Uri != Home;
            browser.NewWindowRequested += (s, e) => {
                e.Handled = true;
                // Only a user click on the release MSI may leave the editor.
                if (!e.IsUserInitiated || browser.Source != Home ||
                    !System.Text.RegularExpressions.Regex.IsMatch(e.Uri,
                        @"\Ahttps://github\.com/ilnarisrisov/kashinDiagramEditor/releases/download/v[0-9]+\.[0-9]+\.[0-9]+/Kashin-x64\.msi\z")) return;
                try
                {
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
                catch (System.ComponentModel.Win32Exception)
                {
                    MessageBox.Show("Не удалось открыть ссылку. Проверьте браузер по умолчанию.", Text);
                }
            };
            browser.WebMessageReceived += (s, e) => {
                if (e.Source != Home) return;
                var request = e.TryGetWebMessageAsString();
                BeginInvoke(new Action(() => browser.PostWebMessageAsString(ChooseFile(request))));
            };
            browser.Navigate(Home);
        }
        catch (Exception ex)
        {
            MessageBox.Show("Проверьте установку Microsoft Edge WebView2 Runtime.\n" + ex.Message, Text);
            Close();
        }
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

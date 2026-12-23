using System;
using System.IO;
using System.Windows.Forms;
using System.Reflection;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;

class Smoke
{
    static WebView2 web;
    static async Task WaitFor(string expr)
    {
        for (int i=0; i<150; i++)
        {
            if (await web.ExecuteScriptAsync(expr) == "true") return;
            await Task.Delay(100);
        }
        throw new Exception(expr + " timed out " + await web.ExecuteScriptAsync("document.body.innerText"));
    }

    [STAThread] static int Main()
    {
        Application.EnableVisualStyles();
        var type = Assembly.LoadFrom("Kashin.exe").GetType("Editor");
        var form = (Form)Activator.CreateInstance(type,true);
        form.Opacity=0;
        form.ShowInTaskbar=false;
        web = (WebView2)form.Controls[0];
        var timer = new Timer { Interval=90000 };
        int result=1;
        timer.Tick+=(s,e)=>Application.Exit();
        web.NavigationCompleted+=async(s,e)=>{
            try
            {
                await WaitFor("!!document.querySelector('.updates .download')");
                await web.ExecuteScriptAsync("document.querySelector('.toolbar button').click()");
                await WaitFor("!!document.querySelector('.triangle')");
                const string manifest = "fixture/Kashin-update.txt";
                const string js = "fixture/editor.js";
                const string retry = "document.querySelector('.update-dialog[open] .primary').click()";
                const string error = "!!document.querySelector('.update-dialog[open] .primary')";
                const string progress = "document.querySelector('progress')?.position > 0 && document.querySelector('progress').position < 1";
                File.Move(manifest,manifest+".bak");
                await web.ExecuteScriptAsync("document.querySelector('.updates .download').click()");
                await WaitFor(error);
                Console.WriteLine("Missing source handled");
                File.WriteAllText(manifest,File.ReadAllText(manifest+".bak")+"x");
                await web.ExecuteScriptAsync(retry);
                await WaitFor("document.querySelector('.update-dialog[open]').innerText.includes('Проверка пакета')");
                Console.WriteLine("Bad signature rejected");
                File.Copy(manifest+".bak",manifest,true);
                var bytes=File.ReadAllBytes(js);
                bytes[0]^=1;
                File.WriteAllBytes(js,bytes);
                await web.ExecuteScriptAsync(retry);
                await WaitFor(progress);
                await WaitFor(error);
                Console.WriteLine("Bad component rejected");
                bytes[0]^=1;
                File.WriteAllBytes(js,bytes);
                await web.ExecuteScriptAsync(retry);
                await WaitFor(progress);
                Console.WriteLine(await web.ExecuteScriptAsync("document.querySelector('.update-dialog[open]').innerText"));
                await web.ExecuteScriptAsync("document.querySelector('.update-dialog[open] button').click()");
                await WaitFor(error);
                if (File.Exists("KashinVersions/current")) throw new Exception("Premature activation");
                Console.WriteLine("Cancelled, simulating failed startup");
                Environment.SetEnvironmentVariable("KASHIN_SMOKE","fail");
                await web.ExecuteScriptAsync(retry);
                await WaitFor(progress);
                await WaitFor(error);
                if (File.Exists("KashinVersions/current")) throw new Exception("Failed trial activated");
                await WaitFor("!!document.querySelector('.triangle')");
                Console.WriteLine("Failed trial kept original, retrying");
                Environment.SetEnvironmentVariable("KASHIN_SMOKE","1");
                await web.ExecuteScriptAsync(retry);
                await WaitFor("document.querySelector('progress')?.position === 1");
                result=0;
            }
            catch(Exception ex) { Console.WriteLine(ex); Application.Exit(); }
        };
        timer.Start();
        Application.Run(form);
        return File.Exists("KashinVersions/current") ? result : 1;
    }
}

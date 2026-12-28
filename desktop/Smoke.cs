using System;
using System.IO;
using System.Windows.Forms;
using System.Reflection;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;

class Smoke
{
    static WebView2 web;
    static async Task Mouse(string action, int x, int row = 4, bool right = false)
    {
        var point = await web.ExecuteScriptAsync(
            "(() => {const p = new DOMPoint(" + x + ", 90 + " + row + " * 19 * Math.sqrt(3))" +
            ".matrixTransform(" + (right ? "window.panStart" : "document.querySelector('.canvas').getScreenCTM()") + ");" +
            "return {x:p.x,y:p.y};})()");
        var args = point.TrimEnd('}') + ",\"type\":\"" + action +
            "\",\"button\":\"" + (right ? "right" : "left") + "\",\"buttons\":" + (action == "mouseReleased" ? 0 : right ? 2 : 1) +
            ",\"clickCount\":1}";
        await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", args);
    }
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
                await web.ExecuteScriptAsync("document.querySelector('.history-trigger').click()");
                await WaitFor("!!document.querySelector('.history[open] article time') && document.querySelectorAll('.history nav button').length > 1");
                await web.ExecuteScriptAsync("document.querySelector('.history header button').click()");
                await WaitFor("!document.querySelector('.history[open]')");
                Console.WriteLine("Bundled release history OK");
                // Draw a four-step base to the right, starting at grid row four.
                await Mouse("mousePressed", 500);
                await Mouse("mouseMoved", 652);
                await WaitFor("!!document.querySelector('.canvas polygon[stroke-dasharray]')");
                await Mouse("mouseReleased", 652);
                await WaitFor("document.querySelector('.triangle polygon')?.points[0].x === 576");
                await WaitFor("(() => {const field = document.querySelector('.triangle-name'); return !!field && document.activeElement === field && field.value.length > 0 && field.selectionStart === 0 && field.selectionEnd === field.value.length;})()");
                Console.WriteLine("New triangle name focused and selected OK");
                await Mouse("mousePressed", 519);
                await Mouse("mouseReleased", 519);
                await WaitFor("document.querySelectorAll('[data-vertex]').length === 3");
                await Mouse("mousePressed", 652);
                await Mouse("mouseMoved", 690, 6);
                await Mouse("mouseReleased", 690, 6);
                await WaitFor("document.querySelectorAll('.triangle').length === 1 && document.querySelector('.triangle polygon').points[2].x === 690");
                Console.WriteLine("Contour selection and resize OK");
                await web.ExecuteScriptAsync("document.querySelector('.zoom-tools button:last-child').click()");
                await WaitFor("document.querySelector('.zoom-value').textContent.trim() === '125%'");
                await Mouse("mousePressed", 690, 6);
                await Mouse("mouseMoved", 652, 4);
                await Mouse("mouseReleased", 652, 4);
                await WaitFor("document.querySelectorAll('.triangle').length === 1 && document.querySelector('.triangle polygon').points[2].x === 652");
                Console.WriteLine("Zoom and resize OK");
                // Keep screen coordinates relative to the original view while it pans.
                await web.ExecuteScriptAsync("window.panStart = document.querySelector('.canvas').getScreenCTM()");
                await Mouse("mousePressed", 652, 4, true);
                await Mouse("mouseMoved", 728, 4, true);
                await WaitFor("Math.abs(document.querySelector('.canvas').getScreenCTM().e - window.panStart.e - 95) < 2");
                await Mouse("mouseReleased", 728, 4, true);
                await WaitFor("!document.querySelector('.canvas.panning') && document.querySelectorAll('[data-vertex]').length === 3 && document.querySelectorAll('.triangle').length === 1 && document.querySelector('.triangle polygon').points[2].x === 652");
                Console.WriteLine("Right-button pan over selected vertex OK");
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

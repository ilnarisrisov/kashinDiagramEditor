using System;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

class FileSmoke {
    [STAThread] static void Main() {
        var type = Assembly.LoadFrom("Kashin.exe").GetType("Editor");
        var flags = BindingFlags.Instance | BindingFlags.NonPublic;
        var url = (string)type.GetField("Server",BindingFlags.Static|BindingFlags.NonPublic).GetRawConstantValue();
        if (url != "http://127.0.0.1:5173/api/diagrams") throw new Exception("Test edition required");
        using (var form=(Form)Activator.CreateInstance(type,true)) {
            var path = Path.Combine(Application.StartupPath, Guid.NewGuid().ToString("N")+".json");
            string doc = "{\"title\":\"Проверка DEV\",\"data\":{\"schemaVersion\":1,\"triangles\":[]}}";
            var write = type.GetMethod("WriteDocument",flags);
            var choose = type.GetMethod("ChooseFile",flags);
            write.Invoke(form,new object[]{path,doc,false,false});
            if ((string)type.GetMethod("PreviousFolder",flags).Invoke(form,null)!=Application.StartupPath) throw new Exception("Folder");
            var changed=doc.Replace("DEV","DEV 2");
            string command="save\n"+Path.GetFileName(path)+"\n"+changed;
            if ((string)choose.Invoke(form,new object[]{command})!=Path.GetFileName(path) || File.ReadAllText(path)!=changed) throw new Exception("Save");
            File.WriteAllText(path,doc);
            File.SetLastWriteTimeUtc(path,DateTime.UtcNow.AddMinutes(-3));
            if (!((string)choose.Invoke(form,new object[]{command})).StartsWith("error:") || File.ReadAllText(path)!=doc) throw new Exception("External change");
            Console.WriteLine("Local create, folder, overwrite, external edit OK");
            Func<string,string> send = input => (string)choose.Invoke(form,new object[]{input});
            var sibling = Path.Combine(Application.StartupPath,"Проект.2.json");
            var renamed = doc.Replace("Проверка DEV","Проект.2");
            if (send("rename\nПроект.2.json")!="Проект.2.json" ||
                send("commit-save\n"+renamed)!="Проект.2.json" ||
                File.ReadAllText(path)!=doc || File.ReadAllText(sibling)!=renamed) throw new Exception("Rename");
            if (send("save\nПроект.2.json\n"+renamed)!="Проект.2.json") throw new Exception("Quick after rename");
            if (!send("rename\n..\\escape.json").StartsWith("error:")) throw new Exception("Unsafe path");
            var collision=Path.Combine(Application.StartupPath,"occupied.json");
            send("rename\noccupied.json");
            File.WriteAllText(collision,doc);
            if (!send("commit-save\n"+renamed).StartsWith("error:") || File.ReadAllText(collision)!=doc)
                throw new Exception("Collision");
            if (send("save\nПроект.2.json\n"+renamed)!="Проект.2.json") throw new Exception("Target after failure");
            Console.WriteLine("Sibling, original, collision and active file OK");
            var server=type.GetMethod("ContactServer",BindingFlags.Static|BindingFlags.NonPublic);
            var call=(Task<string>)server.Invoke(null,new object[]{"server\nPOST\n\n"+doc});
            while(!call.IsCompleted) {Application.DoEvents();System.Threading.Thread.Sleep(10);}
            if (!call.Result.Contains("\"id\"")) throw new Exception(call.Result);
            Console.WriteLine("DEV server copy OK");
        }
    }
}

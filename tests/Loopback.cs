using System;
using System.IO;
using System.Text;

namespace Swt.Tests
{
    // A line-oriented test transport with a private test database. No server or TCP port.
    static class Loopback
    {
        static object ReadDrop(Bridge bridge, Request r, string path)
        {
            var source = path + ".swt";
            File.WriteAllBytes(source, Convert.FromBase64String(r.content));
            var world = bridge.RestoreFile(source);
            if (Convert.ToBase64String(File.ReadAllBytes(source)) != r.content)
                throw new Exception("Source changed");
            return world;
        }

        // Only the temporary test database is reachable from this host.
        static object MissingOriginal(string path,Request r)
        {
            using (var db=new Database(path))
            {
                db.Sql("DELETE FROM images WHERE id=? AND hash=?",r.id,r.hash);
                return db.Sql("SELECT changes()")[0][0];
            }
        }

        static object Supplement(Bridge bridge,Request r,string path)
        {
            var file=path+".supplement.swt";
            File.WriteAllBytes(file,Convert.FromBase64String(r.content));
            return bridge.Supplement(r,file);
        }

        static object Exchange(Bridge bridge,Request r,string path)
        {
            if (r.op=="exchangeSave")
            {
                bridge.WriteExchange(r,path+".out.json");
                return path+".out.json";
            }
            var input=path+".in.json";
            File.WriteAllBytes(input,Convert.FromBase64String(r.content));
            return bridge.ReadExchange(r,input);
        }

        static object SaveText(Request r, string path)
        {
            bool json = r.op == "contextJson";
            var file = path + (json ? ".json" : ".md");
            Bridge.WriteDocument(file,r.content,json);
            var data = File.ReadAllBytes(file);
            if (Encoding.UTF8.GetString(data) != r.content) throw new Exception("Markdown mismatch");
            return file;
        }

        static string EvidenceDemo(WorldStore store, string id, string name)
        {
            var archive = store.Backup(id);
            var path = Path.Combine("build",name);
            archive.Export(path);
            return store.Restore(Archive.Read(path)).graph.claims.Length.ToString();
        }

        static string RejectionBackup(WorldStore store, string id, string path)
        {
            var file = path + ".t20.swt";
            store.Backup(id).Export(file);
            return Convert.ToBase64String(File.ReadAllBytes(file));
        }

        static void Main(string[] args)
        {
            if (SyncFolder.Relay(args) || McpTransport.Relay(args)) return;
            if (PracticeAgent.Start(args)) return;
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var path = Path.Combine("build", Guid.NewGuid().ToString() + ".sqlite");
            if (args.Length==1 && args[0]=="--migration")
                using (var db=new Database(path))
                    foreach (var sql in File.ReadAllLines("tests/v19.sql")) db.Sql(sql);
            using (var store = new WorldStore(path))
            {
                string fixture=args.Length==2 && args[0]=="--fixture-tools" ? Path.GetFullPath(args[1]) : null;
                bool probe=fixture!=null || (args.Length==1 && args[0]=="--live-tools");
                if (fixture!=null)
                {
                    var catalog=DshModels.Read(fixture);
                    var selected=catalog.Resolve(catalog.Default,true,true);
                    if (selected.Provider!="swt-fixture" || selected.KeyRef!=null) throw new InvalidDataException();
                }
                var bridge = new Bridge(store,null,probe || (args.Length==1 && args[0]=="--live-dsh"),probe,fixture);
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    var r = Json.Read<Request>(line);
                    if (r.op == "ready" || r.op == "flushed" || r.op == "keepOpen") continue;
                    try
                    {
                        if (r.op == "backup" || r.op == "snapshotBackup" || r.op == "import")
                            throw new InvalidDataException("No native dialogs in headless tests.");
                        if (r.op=="readerPage")
                        {
                            Bridge.WriteBook(path+".html",r.content);
                            Console.WriteLine(Json.Write(new {token=r.token,result=path+".html"}));
                            continue;
                        }
                        if (r.op=="saveDiagnostics")
                        {
                            bridge.WriteDiagnostics(r,path+".diagnosis.json");
                            Console.WriteLine(Json.Write(new {token=r.token,result=path+".diagnosis.json"}));
                            continue;
                        }
                        var result = r.op == "testEvidenceDemo" ? EvidenceDemo(store,r.id,"t13-demo.swt")
                            : r.op == "testRevisionDemo" ? EvidenceDemo(store,r.id,"t14-demo.swt")
                            : r.op == "testLayerDemo" ? EvidenceDemo(store,r.id,"t15-demo.swt")
                            : r.op == "testSearchDemo" ? EvidenceDemo(store,r.id,"t16-demo.swt")
                            : r.op == "testRejectionBackup" ? RejectionBackup(store,r.id,path)
                            : r.op == "dropBackup" ? ReadDrop(bridge,r,path)
                            : r.op == "independentFile" ? Supplement(bridge,r,path)
                            : r.op == "testMissingOriginal" ? MissingOriginal(path,r)
                            : (r.op=="exchangeRead" || r.op=="exchangeImport" || r.op=="exchangeSave")
                                ? Exchange(bridge,r,path)
                            : (r.op == "share" || r.op == "markdown" || r.op == "contextJson") ? SaveText(r,path) : bridge.Execute(r);
                        Console.WriteLine(Json.Write(new { token = r.token, result }));
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine(Json.Write(new { token = r.token, error = ex.Message }));
                    }
                }
            }
        }
    }
}

using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class BindingTests
    {
        public static void Run()
        {
            var root=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString()));
            var path=Path.Combine(root.FullName,"linked.sqlite");
            using (var db=new Database(path))
            {
                foreach(var line in File.ReadAllLines("tests/v20.sql")) db.Sql(line);
                db.Sql("CREATE TRIGGER stop21 BEFORE UPDATE ON points BEGIN SELECT RAISE(ABORT,'stop21'); END");
            }
            try { new WorldStore(path).Dispose(); throw new Exception("Expected migration rollback"); }
            catch(IOException e) { Check.Equal(e.Message.Contains("stop21"),true); }
            using (var db=new Database(path))
            using (var backup=new Database(Directory.GetFiles(root.FullName,"*.v20-*.bak").Single()))
            {
                Check.Equal(db.Sql("PRAGMA user_version").Single()[0],"20");
                foreach(var table in new[]{"timeline","points","worlds","current_edges","images","sources"})
                {
                    var sql="SELECT * FROM "+table+" ORDER BY rowid";
                    Check.Equal(Json.Write(db.Sql(sql)),Json.Write(backup.Sql(sql)));
                }
                db.Sql("DROP TRIGGER stop21");
            }
            using(var store=new WorldStore(path))
            {
                var w=store.Open("3f473a25-5ea0-4a02-8172-a87f12d103f0");
                Check.Equal(w.graph.works.All(t=>t.canvas.Length==0),true);
                var author=w.graph.works[0];
                var setting=author.settings.Single();
                var cmd=new WorkCommand {action="toCanvas",work=author.id,setting=setting.id,kind="人物",version=1};
                Action run=()=>w=(World)store.WorkRequest(w.id,w.revision,cmd,w.view);
                Check.Throws(run);
                cmd.confirmed=true;
                cmd.version=2;
                Check.Throws(run);
                cmd.version=1;
                run();
                var id=w.graph.nodes.Single().id;
                Check.Equal(w.graph.works[0].canvas.Single().node,id);
                Check.Equal(w.graph.nodes[0].body,setting.versions[0].text);
                Check.Throws(run);
                w=store.Change(w.id,w.revision,null,-1,w.view);
                Check.Equal(w.graph.nodes.Length+w.graph.works[0].canvas.Length,0);
                w=store.Change(w.id,w.revision,null,1,w.view);
                cmd.action="linkNode";
                cmd.work=w.graph.works[1].id;
                cmd.node=id;
                run();
                Check.Equal(w.graph.nodes.Length,1);
                Check.Equal(w.graph.works[1].canvas.Single().node,id);
                store.Backup(w.id).Export(path+".swt");
                var restored=store.Restore(Archive.Read(path+".swt"));
                Check.Equal(restored.graph.works[0].canvas.Single().node,id);
                cmd.action="unlinkNode";
                run();
                Check.Equal(w.graph.works[1].canvas.Length,0);
                Check.Equal(w.graph.nodes[0].id,id);
                cmd.action="lock";
                run();
                cmd.action="toCanvas";
                Check.Throws(run);
            }
            Console.WriteLine("PASS v20 rollback and retry, binding confirmation, version checks, duplicate prevention, undo/redo, archive, unlink and final lock");
        }
    }
}

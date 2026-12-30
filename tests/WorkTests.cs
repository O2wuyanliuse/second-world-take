// Fictional two-work scope, revision and rollback checks. No assistant or source files.
using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class WorkTests
    {
        static string Migrate(string file)
        {
            // v0.7 r2 fixture. Field enumeration order must not determine the migration input.
            const string id="92b34b78-53a2-4a72-a10e-65df6982ea23";
            using (var db=new Database(file))
            {
                foreach (var sql in File.ReadAllLines("tests/v17.sql")) db.Sql(sql);
                db.Sql("CREATE TRIGGER stop18 BEFORE UPDATE ON points BEGIN SELECT RAISE(ABORT,'stop18'); END");
            }
            try { new WorldStore(file).Dispose(); throw new Exception("Missing migration failure"); }
            catch (IOException e) { Check.Equal(e.Message.Contains("stop18"),true); }
            var backup=Directory.GetFiles(Path.GetDirectoryName(file),"*.v17-*.bak").Single();
            using (var db=new Database(file))
            using (var copy=new Database(backup))
            {
                Check.Equal(db.Sql("PRAGMA user_version").Single()[0],"17");
                foreach (var table in new[]{"timeline","points","worlds","images","sources","current_edges"})
                {
                    var sql="SELECT * FROM "+table+" ORDER BY rowid";
                    Check.Equal(Json.Write(db.Sql(sql)),Json.Write(copy.Sql(sql)));
                }
                db.Sql("DROP TRIGGER stop18");
            }
            using (var store=new WorldStore(file)) Check.Equal(store.Open(id).graph.works.Length,0);
            using (var db=new Database(file)) Check.Equal(db.Sql("PRAGMA user_version").Single()[0],WorldStore.Format.ToString());
            return id;
        }

        static void Scope(string file,string id)
        {
            using (var store=new WorldStore(file))
            {
                var w=store.Open(id);
                Action<WorkCommand> save=c=>w=(World)store.WorkRequest(id,w.revision,c,w.view);
                save(new WorkCommand {action="create",name="北岸"});
                Check.Throws(()=>save(new WorkCommand {action="create",name=" 北岸 "}));
                save(new WorkCommand {action="create",name="南岸"});
                var a=w.graph.works[0].id;
                var b=w.graph.works[1].id;
                save(new WorkCommand {action="add",work=a,content=new SettingVersion {
                    title="灯号",text="两短一长",when="冬季",reveal="第二章"}});
                var key=w.graph.works[0].settings.Single().id;
                var adopt=new WorkCommand {action="apply",work=b,setting=key,version=1,confirmed=true};
                var grant=new WorkCommand {action="share",work=a,setting=key,readers=new[]{b},confirmed=true};
                Func<string> rows=()=>Json.Write(store.WorkRequest(id,w.revision,new WorkCommand {action="read",work=b},null));
                Check.Equal(rows(),"[]");
                Check.Throws(()=>save(adopt));
                Check.Throws(()=>save(new WorkCommand {action="share",work=a,setting=key,readers=new[]{a},confirmed=true}));
                save(grant);
                Check.Equal(rows().Contains("两短一长") && rows().Contains("\"active\":false"),true);
                Check.Equal(w.graph.works[1].pins.Length,0);
                adopt.confirmed=false;
                Check.Throws(()=>save(adopt));
                adopt.confirmed=true;
                using (var db=new Database(file))
                    db.Sql("CREATE TRIGGER failPin BEFORE INSERT ON timeline BEGIN SELECT RAISE(ABORT,'pin failed'); END");
                int before=w.revision;
                try { save(adopt); throw new Exception("Missing write failure"); }
                catch (IOException e) { Check.Equal(e.Message.Contains("pin failed"),true); }
                Check.Equal(store.Open(id).revision,before);
                Check.Equal(store.Open(id).graph.works[1].pins.Length,0);
                using (var db=new Database(file)) db.Sql("DROP TRIGGER failPin");
                save(adopt);
                Check.Throws(()=>store.WorkRequest(id,before,adopt,w.view));
                w=store.Change(id,w.revision,null,-1,w.view);
                Check.Equal(w.graph.works[1].pins.Length,0);
                w=store.Change(id,w.revision,null,1,w.view);
                Check.Equal(w.graph.works[1].pins.Single().version,1);
                save(new WorkCommand {action="lock",work=b,confirmed=true});
                save(new WorkCommand {action="revise",work=a,setting=key,version=1,
                    content=new SettingVersion {title="灯号",text="三长"}});
                Check.Equal(rows().Contains("两短一长") && rows().Contains("三长"),true);
                adopt.version=2;
                Check.Throws(()=>save(adopt));
                grant.readers=new string[0];
                save(grant);
                Check.Equal(rows().Contains("两短一长") && !rows().Contains("三长"),true);
                var tamper=store.Open(id).graph;
                tamper.works[1].locked=false;
                Check.Throws(()=>store.Change(id,w.revision,tamper,0,w.view));
                tamper.works[1].pins[0].version=3;
                Check.Throws(tamper.Validate);
                Check.Equal(w.graph.nodes.Length,0);
                store.Backup(id).Export(file+".swt");
            }
        }

        public static void Run()
        {
            var dir=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString()));
            var file=Path.Combine(dir.FullName,"works.sqlite");
            var id=Migrate(file);
            Scope(file,id);
            using (var store=new WorldStore(file))
            {
                var original=store.Open(id);
                var copy=store.Restore(Archive.Read(file+".swt"));
                Check.SameJson(Json.Write(copy.graph.works),Json.Write(original.graph.works));
                Check.Equal(copy.graph.works[1].locked,true);
                Check.Equal(copy.graph.works[1].pins.Single().version,1);
                Check.Equal(copy.graph.works[0].settings.Single().versions[0].reveal,"第二章");
                var empty=store.Create(new Graph {name="另一个世界"});
                Check.Throws(()=>WorldStore.WorkRows(empty.graph,copy.graph.works[1].id));
            }
            Console.WriteLine("PASS T41 v17 rollback/retry, scope, confirmation, failed write, undo/redo, lock, revoke and archive");
        }
    }
}

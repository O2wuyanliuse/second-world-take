// T44. The frozen 19 database has an authorized follower and a checkpoint.
using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class ScopeTests
    {
        const string Id="4e11d268-0049-437f-9e88-037f734c4ec0";
        static void Migrate(string file)
        {
            using (var db=new Database(file))
            {
                foreach (var line in File.ReadAllLines("tests/v19.sql")) db.Sql(line);
                db.Sql("CREATE TRIGGER stop20 BEFORE UPDATE ON points BEGIN SELECT RAISE(ABORT,'stop20'); END");
            }
            try { new WorldStore(file).Dispose(); throw new Exception("Expected stop20"); }
            catch (IOException e) { Check.Equal(e.Message.Contains("stop20"),true); }
            using (var db=new Database(file))
            using (var bak=new Database(Directory.GetFiles(Path.GetDirectoryName(file),"*.v19-*.bak").Single()))
            {
                Check.Equal(db.Sql("PRAGMA user_version").Single()[0],"19");
                foreach (var table in new[]{"timeline","points","worlds","current_edges","images","sources"})
                {
                    var query="SELECT * FROM "+table+" ORDER BY rowid";
                    Check.Equal(Json.Write(db.Sql(query)),Json.Write(bak.Sql(query)));
                }
                db.Sql("DROP TRIGGER stop20");
            }
        }

        public static void Run()
        {
            var dir=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString()));
            var file=Path.Combine(dir.FullName,"scope.sqlite");
            Migrate(file);
            using (var db=new WorldStore(file))
            {
                var w=db.Open(Id);
                var a=w.graph.works.First();
                var b=w.graph.works.Last();
                Check.Equal(a.settings.Single().versions[0].scope,null);
                Check.Equal(b.pins.Single().follow,true);
                Check.Equal(db.FromPoint(Id,"1").graph.works[1].pins[0].follow,true);
                var scope=new RuleScope {subject=Guid.NewGuid().ToString(),place="海港",branch="本线",
                    calendar="世界历",attribute="职务",value="领航员",start=-10,end=0,exclusive=true};
                var c=new WorkCommand {work=a.id,action="revise",setting=a.settings[0].id,version=1,
                    content=new SettingVersion {title="旧灯号",text="白灯",scope=scope}};
                scope.end=-10;
                Check.Throws(()=>db.WorkRequest(Id,w.revision,c,w.view));
                scope.end=3.5;
                Check.Throws(()=>db.WorkRequest(Id,w.revision,c,w.view));
                scope.end=0;
                scope.requires="invalid";
                Check.Throws(()=>db.WorkRequest(Id,w.revision,c,w.view));
                scope.requires=Guid.NewGuid().ToString();
                Check.Equal(db.Open(Id).revision,w.revision);
                var next=(World)db.WorkRequest(Id,w.revision,c,w.view);
                Check.Equal(next.graph.works[1].pins.Single().version,2);
                Check.Equal(Json.Write(WorldStore.WorkRows(next.graph,b.id)).Contains("领航员"),true);
                var undo=db.Change(Id,next.revision,null,-1,next.view);
                Check.Equal(undo.graph.works[0].settings.Single().versions.Length,1);
                db.Change(Id,undo.revision,null,1,undo.view);
                db.Backup(Id).Export(file+".swt");
            }
            using (var raw=new Database(file)) Check.Equal(raw.Sql("PRAGMA user_version").Single()[0],WorldStore.Format.ToString());
            using (var db=new WorldStore(file))
            {
                var copy=db.Restore(Archive.Read(file+".swt"));
                Check.SameJson(Json.Write(copy.graph.works),Json.Write(db.Open(Id).graph.works));
            }
            Console.WriteLine("PASS T44 v19 rollback/retry, optional scope, invalid ranges, follower, undo/redo, checkpoint and archive");
        }
    }
}

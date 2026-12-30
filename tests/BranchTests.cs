using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class BranchTests
    {
        static string Key() { return Guid.NewGuid().ToString(); }

        static Graph Fixture()
        {
            var a = new Node { id=Key(), title="港口", kind="地点", body="旧港" };
            var b = new Node { id=Key(), title="绕航", kind="设定", body="走外海" };
            var c = new Node { id=Key(), title="停航", kind="设定", body="留港" };
            var batch = Key();
            var family = Key();
            var group = Key();
            var rows = new[] { b,c }.Select(n => new ConnectionRecord {
                id=Key(), target=n.id, note="封港三十天", label="方向", intent="共同推演", revision=1,
                inputs=new[] { new InputSnapshot { role="前提", node=a } },
                branch=new BranchInfo { batch=batch, family=family, previous="", author="手写",
                    action="初次推演", conditions="当前条件", versions=new[] {
                        new BranchVersion { revision=1, content=n, action="初次推演", status="临时",
                           basis="潮汐历", open="待查", note="" }
                    } }
            }).ToArray();
            return new Graph { name="虚构港", nodes=new[] {a,b,c}, records=rows,
                placements=new[] {new Placement {nodeId=a.id}, new Placement {nodeId=b.id,groupId=group},
                    new Placement {nodeId=c.id,groupId=group} } };
        }

        static void Migrate11()
        {
            var path = Path.Combine("build",Key()+".sqlite");
            var g = Fixture();
            foreach (var r in g.records) r.branch = null;
            string id;
            using (var store = new WorldStore(path)) id=store.Create(g).id;
            using (var db = new Database(path))
            {
                Check.OldRows(db,"timeline",",\"branch\":null");
                db.Sql("PRAGMA user_version=11");
                db.Sql("CREATE TRIGGER stop19 BEFORE UPDATE ON timeline BEGIN SELECT RAISE(ABORT,'stop19'); END");
            }
            bool stopped=false;
            try { new WorldStore(path).Dispose(); }
            catch (IOException ex) { stopped=ex.Message.Contains("stop19"); }
            Check.Equal(stopped,true);
            var backup=Directory.GetFiles("build",Path.GetFileName(path)+".v11-*.bak").Single();
            using (var db=new Database(path))
            using (var copy=new Database(backup))
            {
                Check.Equal(db.Sql("PRAGMA user_version")[0][0],"11");
                Check.Equal(copy.Sql("PRAGMA user_version")[0][0],"11");
                Check.Equal(db.Sql("SELECT state FROM timeline")[0][0],copy.Sql("SELECT state FROM timeline")[0][0]);
                db.Sql("DROP TRIGGER stop19");
            }
            using (var retry=new WorldStore(path))
            {
                var w=retry.Open(id);
                Check.Equal(w.graph.records[0].branch,null);
                Check.Equal(w.graph.records[1].inputs[0].node.body,"旧港");
            }
        }

        public static void Run()
        {
            Migrate11();
            var g=Fixture();
            g.Validate();
            g = Json.Read<Graph>(Json.Write(g));
            g.records[0].inputs[0].node.details.Add("one","1");
            g.records[0].inputs[0].node.details.Add("two","2");
            g.records[1].inputs[0].node.details.Add("two","2");
            g.records[1].inputs[0].node.details.Add("one","1");
            g.Validate();
            g.records[1].inputs[0].role="灵感";
            Check.Throws(g.Validate);
            g=Fixture();
            g.records[0].branch.versions[0].status="错误";
            Check.Throws(g.Validate);
            g=Fixture();
            g.records[0].branch.versions[0].status="已否决";
            g.records[0].branch.versions[0].mode="独立保留";
            g.Validate();
            g=Json.Read<Graph>(Json.Write(g));
            Check.Equal(g.records[0].branch.versions[0].status,"已否决");
            Check.Equal(g.records[0].branch.versions[0].mode,"独立保留");
            g.records[0].branch.versions[0].mode="错误";
            Check.Throws(g.Validate);
            g=Fixture();
            g.records[0].branch.versions[0].content=g.nodes[2];
            Check.Throws(g.Validate);
            var path=Path.Combine("build",Key()+".sqlite");
            using (var store=new WorldStore(path))
            {
                var w=store.Create(Fixture());
                var saved=w.graph.records[0].branch.batch;
                w.graph.records[0].branch.versions=null;
                Check.Throws(() => store.Change(w.id,w.revision,w.graph,0,w.view));
                Check.Equal(store.Open(w.id).revision,w.revision);
                var file=path+".swt";
                store.Backup(w.id).Export(file);
                var restored=store.Restore(Archive.Read(file));
                Check.Equal(restored.graph.records[0].branch.batch,saved);
                Check.Equal(restored.graph.records[1].branch.versions[0].open,"待查");
            }
            Console.WriteLine("PASS T19 v11 backup, forced rollback, retry, mixed batch rejection and archive round trip");
        }
    }
}

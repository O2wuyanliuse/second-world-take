// Frozen v13 files were produced by d27389b with fictional data and a pending redo.
using System;
using System.IO;
using System.Linq;
using System.Text;

namespace Swt.Tests
{
    static class SnapshotTests
    {
        const string Id = "2e212d5c-1707-461d-ad31-e6c3749541e7";

        static void CheckCodec()
        {
            var tiny = new Graph {name="小图"};
            Check.Equal(Snapshots.Pack(tiny),Json.Write(tiny));
            var large = new Graph {name="中文🌊",nodes=new[] {
                new Node {id=Guid.NewGuid().ToString(),kind="设定",title="海图",body=new string('港',4000)}
            }};
            var original = Json.Write(large);
            var row = Snapshots.Pack(large);
            Check.Equal(row.StartsWith("SWTZ1:"),true);
            // Compare bytes before deserialization. Reflection may reorder fields after a type is read.
            Check.Equal(new Snapshots().Unpack(row),original);
            var restored = Snapshots.GraphAt(row);
            Check.Equal(restored.name,large.name);
            Check.Equal(restored.nodes.Single().body,large.nodes[0].body);
            Check.Equal(restored.nodes[0].id,large.nodes[0].id);
            long bytes = Encoding.UTF8.GetByteCount(original);
            Check.Equal(Snapshots.ExpandedBytes(row),bytes);
            var decoder = new Snapshots(bytes);
            decoder.Read<Graph>(row);
            Check.Throws(() => decoder.Read<Graph>(Snapshots.Pack(tiny)));
            Check.Throws(() => Snapshots.GraphAt("SWTZ1:%%%"));
            Check.Throws(() => Snapshots.GraphAt("SWTZ1:AAAA"));
            var gzip = Convert.FromBase64String(row.Substring(6));
            Check.Throws(() => Snapshots.GraphAt("SWTZ1:"+Convert.ToBase64String(gzip,0,gzip.Length-8)));
            gzip[gzip.Length-4] ^= 1;
            Check.Throws(() => Snapshots.GraphAt("SWTZ1:"+Convert.ToBase64String(gzip)));
            gzip[gzip.Length-4] ^= 1;
            gzip[gzip.Length-8] ^= 1;
            Check.Throws(() => Snapshots.GraphAt("SWTZ1:"+Convert.ToBase64String(gzip)));
        }

        static void Verify(WorldStore store,World w,bool withAuto = false)
        {
            Check.Equal(w.canUndo && w.canRedo,true);
            Check.Equal(w.view.draft,"潮位待定");
            Check.Equal(w.graph.records[0].branch.versions.Last().mode,"独立保留");
            var points = Json.Read<UpgradeTests.DictionaryPoint[]>(Json.Write(store.Points(w.id)));
            Check.Equal(points.Length,withAuto ? 2 : 1);
            var point = points.Single(p => p.label.EndsWith("手动保存"));
            if (withAuto)
            {
                var automatic = points.Single(p => p.label.EndsWith("自动保存"));
                var recovered = store.FromPoint(w.id,automatic.seq);
                Check.Equal(recovered.graph.records[0].branch.versions.Last().status,"已否决");
            }
            var snapshot = store.FromPoint(w.id,point.seq);
            Check.Equal(snapshot.graph.records[0].branch.versions.Last().status,"已采纳");
            var next = store.Change(w.id,w.revision,null,1,w.view);
            var v = next.graph.records[0].branch.versions.Last();
            Check.Equal(v.status,"已否决");
            Check.Equal(v.note,"北线取消");
            var previous = store.Change(w.id,next.revision,null,-1,next.view);
            Check.Equal(previous.cursor,w.cursor);
            Check.SameJson(Json.Write(previous.graph),Json.Write(w.graph));
        }

        static void Migrate(string folder)
        {
            var path = Path.Combine(folder,"worlds.sqlite");
            using (var db = new Database(path))
            {
                foreach (var sql in File.ReadAllLines("tests/v13.sql")) db.Sql(sql);
                db.Sql("CREATE TRIGGER abort14 BEFORE UPDATE ON points BEGIN SELECT RAISE(ABORT,'abort14'); END");
            }
            try { new WorldStore(path).Dispose(); throw new Exception("Upgrade failure not injected"); }
            catch (IOException e) { Check.Equal(e.Message.Contains("abort14"),true); }
            var file = Directory.GetFiles(folder,"*.v13-*.bak").Single();
            using (var original = new Database(path))
            using (var backup = new Database(file))
            {
                Check.Equal(original.Sql("PRAGMA user_version")[0][0],"13");
                Check.Equal(backup.Sql("PRAGMA user_version")[0][0],"13");
                Check.Equal(original.Sql("PRAGMA integrity_check").Single()[0],"ok");
                foreach (var table in new[] {"worlds","timeline","points","current_edges","images","sources"})
                {
                    string sql = "SELECT * FROM " + table + " ORDER BY rowid";
                    Check.Equal(Json.Write(original.Sql(sql)),Json.Write(backup.Sql(sql)));
                }
                Console.WriteLine("PASS abort14 rollback before retry: v13, integrity and six raw tables match backup");
                original.Sql("DROP TRIGGER abort14");
                // Force the first redo to checkpoint, regardless of when the fixture was exported.
                original.Sql("UPDATE worlds SET saved=0 WHERE id=?",Id);
            }
            using (var store = new WorldStore(path)) Verify(store,store.Open(Id));
            using (var db = new Database(path))
            {
                Check.Equal(db.Sql("PRAGMA user_version")[0][0],WorldStore.Format.ToString());
                foreach (var table in new[] {"timeline","points"})
                    Check.Equal(db.Sql("SELECT state FROM "+table+" WHERE id=?",Id)
                        .Any(r => r[0].StartsWith("SWTZ1:")),true);
            }
            using (var store = new WorldStore(path))
            {
                var full = path+".swt";
                store.Backup(Id).Export(full);
                Verify(store,store.Restore(Archive.Read(full)),true);
                var old = path+".v13.swt";
                File.WriteAllBytes(old,Convert.FromBase64String(File.ReadAllText("tests/v13-backup.b64")));
                Verify(store,store.Restore(Archive.Read(old)));
            }
            Check.Equal(Directory.GetFiles(folder,"*.v13-*.bak").Length,2);
        }

        public static void Run()
        {
            const string row = "[{\"id\":1,\"life\":null},2]";
            Check.SameJson("[{\"life\":null,\"id\":1},2]",row);
            Check.Throws(() => Check.SameJson("[{\"id\":1},2]",row));
            Check.Throws(() => Check.SameJson("[{\"id\":1,\"life\":0},2]",row));
            Check.Throws(() => Check.SameJson("[2,{\"id\":1,\"life\":null}]",row));
            Check.Throws(() => Check.SameJson("[{\"id\":\"1\",\"life\":null},2]",row));
            CheckCodec();
            Migrate(Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString())).FullName);
            Console.WriteLine("PASS frozen v13 to current, rollback, retry, checkpoint, decisions, redo, archive and corrupt gzip");
        }
    }
}

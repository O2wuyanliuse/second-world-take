// v14 was exported by 5fb98f9 from the fictional v13 port, including compressed rows and a redo.
using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class RemovalTests
    {
        const string Id = "2e212d5c-1707-461d-ad31-e6c3749541e7";

        static void Upgrade(string file)
        {
            using (var db = new Database(file))
            {
                foreach (var line in File.ReadAllLines("tests/v14.sql")) db.Sql(line);
                db.Sql("CREATE TRIGGER halt BEFORE UPDATE ON points BEGIN SELECT RAISE(ABORT,'stop15'); END");
            }
            try { new WorldStore(file).Dispose(); throw new Exception("Expected upgrade rollback"); }
            catch (IOException e) { Check.Equal(e.Message.Contains("stop15"),true); }
            string bak = Directory.GetFiles(Path.GetDirectoryName(file),"*.v14-*.bak").Single();
            using (var db = new Database(file))
            using (var copy = new Database(bak))
            {
                Check.Equal(db.Sql("PRAGMA user_version")[0][0],"14");
                foreach (var table in new[] {"timeline","worlds","current_edges","points"})
                {
                    string sql = "SELECT * FROM " + table + " ORDER BY rowid";
                    Check.Equal(Json.Write(db.Sql(sql)),Json.Write(copy.Sql(sql)));
                }
                db.Sql("DROP TRIGGER halt");
            }
            File.WriteAllBytes(file+".swt",Convert.FromBase64String(File.ReadAllText("tests/v14-backup.b64")));
            using (var store = new WorldStore(file))
            {
                var old = store.Open(Id);
                var restored = store.Restore(Archive.Read(file+".swt"));
                Check.SameJson(Json.Write(restored.graph),Json.Write(old.graph));
                Check.Equal(old.canUndo && restored.canRedo && restored.view.draft=="潮位待定",true);
                Check.Equal(old.graph.nodes.All(n=>n.life==null) && old.graph.bin.nodes.Length==0,true);
                Check.Equal(store.FromPoint(Id,"1").graph.records[0].branch.versions.Last().status,"已采纳");
            }
            using (var db = new Database(file)) Check.Equal(db.Sql("PRAGMA user_version")[0][0],WorldStore.Format.ToString());
        }

        static void Bin(string file)
        {
            var key = Guid.NewGuid().ToString();
            var life = new Lifetime {start=-3,end=0};
            Check.Equal(life.Contains(-3),true);
            Check.Equal(life.Contains(0),false);
            Check.Equal(new Lifetime {end=400}.Contains(399),null);
            Check.Throws(() => new Lifetime {start=0,end=0}.Validate());
            Check.Throws(() => new Lifetime {end=0.5}.Validate());
            const string pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
            var asset = new ImageAsset {hash=ImageAsset.Digest(Convert.FromBase64String(pixel)),content=pixel};
            var node = new Node {id=key,title="旧港",kind="地点",body="",life=life,images=new[]{asset.hash}};
            using (var store = new WorldStore(file))
            {
                var w = store.Create(new Graph {name="回收测试"});
                w.graph.bin.nodes = new[]{node};
                Check.Throws(w.graph.Validate);
                w.graph.bin.placements = new[]{new Placement {nodeId=key}};
                Check.Throws(()=>store.Change(w.id,w.revision,w.graph,0,w.view));
                Check.Equal(store.Open(w.id).revision,w.revision);
                w = store.Change(w.id,w.revision,w.graph,0,w.view,new[]{new ImageUpload {asset=asset}});
                store.Checkpoint(w.id,w.revision,true);
                var data = store.Backup(w.id,true);
                data.Export(file+".current.swt");
                var copy = store.Restore(Archive.Read(file+".current.swt"));
                Check.Equal(copy.canUndo,false);
                Check.Equal(copy.graph.bin.nodes.Single().life.end,0);
                Check.Equal(store.Image(copy.id,asset.hash,false),"data:image/png;base64,"+pixel);
                Check.Equal(store.FromPoint(w.id,"1").graph.bin.nodes.Single().id,key);
                var bad = w.graph;
                bad.bin.nodes = new[]{node,node};
                Check.Throws(bad.Validate);
                bad.bin = null;
                Check.Throws(()=>store.Change(w.id,w.revision,bad,0,w.view));
                Check.Equal(store.Open(w.id).revision,w.revision);
            }
        }

        public static void Run()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString())).FullName;
            Upgrade(Path.Combine(folder,"old.sqlite"));
            Bin(Path.Combine(folder,"new.sqlite"));
            Console.WriteLine("PASS T21 v14 rollback, retry, restore, year boundaries, bin, current copy, images and checkpoint");
        }
    }
}

using System;
using System.IO;
using System.Linq;
using System.Text;

namespace Swt.Tests
{
    public class EvidenceTests
    {
        public class Edge { public int value; public bool valid; }
        public Edge[] edges;
        public string excerpt, speaker, place;

        public static void Run()
        {
            var test = Json.Read<EvidenceTests>(File.ReadAllText("tests/evidence.json"));
            foreach (var edge in test.edges)
            {
                var a = new Evidence { block = -1, source = "a", key = "k", direction = "相关",
                    x = 200, w = edge.value - 200, h = 10, excerpt = "" };
                var keys = new System.Collections.Generic.Dictionary<string,string> { { "a", "k" } };
                if (edge.valid) a.Validate(keys);
                else Check.Throws(() => a.Validate(keys));
                a.h = int.MaxValue;
                Check.Throws(() => a.Validate(keys));
            }
            test.RoundTrip();
            LayerHistory();
            Console.WriteLine("PASS v7 upgrade, evidence bounds, versions, transaction rollback, undo, backup and point");
        }

        static void LayerHistory()
        {
            var file = Path.Combine("build",Guid.NewGuid()+".sqlite");
            var node = new Node { id = Guid.NewGuid().ToString(), kind = "人物", title = "渡员", body = "" };
            var g = new Graph { name = "渡口", nodes = new[] { node },
                placements = new[] { new Placement { nodeId = node.id } } };
            string id;
            using (var store = new WorldStore(file))
            {
                id = store.Create(g).id;
                var w = store.Open(id);
                var content = Encoding.UTF8.GetBytes("钟未响");
                var hash = ImageAsset.Digest(content);
                var doc = new SourceAsset { hash = hash, content = Convert.ToBase64String(content),
                    key = hash+"/TXT/utf-8", format = "TXT", encoding = "utf-8",
                    blocks = new[] { new SourceBlock { kind = "正文", at = "行 1", text = "钟未响" } } };
                var src = new SourceRef { id = Guid.NewGuid().ToString(), path = "钟.txt", category = "正文",
                    key = doc.key, work = "", volume = "", chapter = "", edition = "" };
                var a = new Evidence { source = src.id, key = src.key, excerpt = "钟未响", direction = "支持" };
                g.sources = new[] { src };
                g.claims = new[] { new Claim { id = Guid.NewGuid().ToString(), node = node.id,
                    text = "无人敲钟", evidence = new[] { a } } };
                w = store.Change(id,w.revision,g,0,w.view,null,new[] { doc });
                store.Checkpoint(id,w.revision,true);
            }
            using (var db = new Database(file))
            {
                var suffix = ",\"layer\":" + Json.Write(new ClaimLayer()) + ",\"decisions\":[]";
                foreach (var table in new[] { "timeline","points" })
                {
                    Check.OldRows(db,table,suffix);
                    Check.Equal(db.Sql("SELECT count(*) FROM "+table+" WHERE instr(state,'decisions')>0")[0][0],"0");
                }
                db.Sql("PRAGMA user_version=8");
            }
            using (var store = new WorldStore(file)) CheckLayers(store,store.Open(id));
            Check.Equal(Directory.GetFiles("build", Path.GetFileName(file)+".v8-*.bak").Length,1);
        }

        static void CheckLayers(WorldStore store, World w)
        {
            var c = w.graph.claims.Single();
            Check.Equal(c.layer.kind,"未分类");
            Check.Equal(store.FromPoint(w.id,"1").graph.claims.Single().layer.truth,"未知");
            c.layer = new ClaimLayer { kind = "推论", reasoning = "钟声应传到岸边", reveal = 6, review = true };
            c.decisions = new[] { new AuthorDecision { action = "已采用", text = c.text, layer = c.layer,
                note = "暂作本支线设定", evidence = c.evidence } };
            c.evidence = new Evidence[0];
            w = store.Change(w.id,w.revision,w.graph,0,w.view);
            Check.Equal(w.graph.claims[0].layer.kind,"推论");
            var bad = w.graph.claims[0].layer;
            bad.reveal = -1;
            Check.Throws(w.graph.Validate);
            bad.reveal = 0;
            bad.belief = "一定为真";
            Check.Throws(w.graph.Validate);
            var undo = store.Change(w.id,w.revision,null,-1,w.view);
            Check.Equal(undo.graph.claims.Single().decisions.Length,0);
            var redo = store.Change(w.id,undo.revision,null,1,w.view);
            Check.Equal(redo.graph.claims[0].decisions.Single().layer.reveal,6);
            var archive = store.Backup(w.id);
            archive.states.Last().claims[0].decisions[0].evidence[0].excerpt = "错误";
            Check.Throws(archive.Validate);
            Console.WriteLine("PASS v8 upgrade, unclassified legacy claims, decision snapshots, validation and history");
        }

        void RoundTrip()
        {
            var file = Path.Combine("build",Guid.NewGuid() + ".sqlite");
            var node = new Node { id = Guid.NewGuid().ToString(), kind = "人物", title = speaker, body = "" };
            var graph = new Graph { name = place, nodes = new[] { node },
                placements = new[] { new Placement { nodeId = node.id } } };
            string id;
            using (var old = new WorldStore(file)) id = old.Create(graph).id;
            using (var db = new Database(file))
            {
                Check.OldRows(db,"timeline",",\"claims\":[]");
                Check.Equal(db.Sql("SELECT instr(state,'claims') FROM timeline")[0][0],"0");
                db.Sql("PRAGMA user_version=7");
            }
            var text = speaker + "：「" + excerpt + "」";
            var bytes = Encoding.UTF8.GetBytes(place + "\n\n灯亮了。\n" + text);
            var hash = ImageAsset.Digest(bytes);
            var asset = new SourceAsset { hash = hash, content = Convert.ToBase64String(bytes), format = "TXT",
                encoding = "utf-8", key = hash+"/TXT/utf-8", blocks = new[] {
                    new SourceBlock { at = "行 1", kind = "正文", text = place },
                    new SourceBlock { at = "行 3", kind = "正文", text = "灯亮了。" },
                    new SourceBlock { at = "行 4", kind = "正文", text = text } } };
            using (var store = new WorldStore(file))
            using (var db = new Database(file))
            {
                var world = store.Open(id);
                Check.Equal(world.graph.claims.Length,0);
                Check.Equal(db.Sql("PRAGMA user_version")[0][0],WorldStore.Format.ToString());
                Check.Equal(Directory.GetFiles("build", Path.GetFileName(file)+".v7-*.bak").Length,1);
                var source = new SourceRef { id = Guid.NewGuid().ToString(), path = "守灯.txt", category = "正文",
                    work = "", chapter = "", volume = "", edition = "", key = asset.key };
                var a = new Evidence { source = source.id, key = source.key, direction = "支持",
                    block = 2, start = text.IndexOf(excerpt,StringComparison.Ordinal), excerpt = excerpt };
                graph.sources = new[] { source };
                graph.claims = new[] { new Claim { id = Guid.NewGuid().ToString(), node = node.id,
                    text = "今夜由弥川守灯", evidence = new[] { a } } };
                CheckWrite(store, db, world, graph, asset, a);
            }
        }

        void CheckWrite(WorldStore store, Database db, World w, Graph g, SourceAsset asset, Evidence a)
        {
            Func<World> save = () => store.Change(w.id,w.revision,g,0,w.view,null,new[] { asset });
            foreach (int bad in new[] { 3,4,-2 })
            {
                a.block = bad;
                Check.Throws(() => save());
            }
            a.block = 2;
            a.key = "other";
            Check.Throws(() => save());
            a.key = asset.key;
            a.start++;
            Check.Throws(() => save());
            a.start--;
            Check.Equal(db.Sql("SELECT count(*) FROM sources")[0][0],"0");
            w = save();
            store.Checkpoint(w.id,w.revision,true);
            Check.Equal(store.FromPoint(w.id,"1").graph.claims[0].text,g.claims[0].text);
            w = store.Change(w.id,w.revision,null,-1,w.view);
            Check.Equal(w.graph.claims.Length,0);
            var archive = store.Backup(w.id);
            var file = Path.Combine("build",Guid.NewGuid()+".swt");
            archive.Export(file);
            var copy = store.Restore(Archive.Read(file));
            copy = store.Change(copy.id,copy.revision,null,1,copy.view);
            Check.Equal(copy.graph.claims[0].evidence[0].excerpt,excerpt);
            archive.states.Last().claims[0].evidence[0].excerpt = "伪造";
            Check.Throws(archive.Validate);
        }
    }
}

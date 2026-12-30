using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class StoreTests
    {
        static Node Site(string name)
        {
            return new Node { id = Guid.NewGuid().ToString(), title = name, kind = "地点", body = "离线" };
        }

        static Link Rule(Node from, Node to)
        {
            return new Link { id = Guid.NewGuid().ToString(), from = from.id, to = to.id, label = "管辖" };
        }

        static void RecordHistory(string folder)
        {
            using (var store = new WorldStore(Path.Combine(folder, "records.db")))
            {
                Node a = Site("岛"), b = Site("湾"), c = Site("港");
                var w = store.Create(new Graph { name = "输入记录", nodes = new[] { a, b, c },
                    placements = new[] { a, b, c }.Select(n => new Placement { nodeId = n.id }).ToArray() });
                var record = new ConnectionRecord {
                    id = Guid.NewGuid().ToString(), target = c.id, intent = "质疑关联", note = "待核",
                    revision = w.revision, label = "所属", inputs = new[] {
                        new InputSnapshot { node = a, role = "主对象" },
                        new InputSnapshot { edge = Rule(a, b), fromTitle = a.title, toTitle = b.title, role = "反例" }
                    }
                };
                w.graph.records = new[] { record };
                a.kind = "人物";
                a.body = "小传第一段\n第二段";
                a.traits = new string('甲', 12001);
                Check.Throws(() => w.graph.Validate());
                a.traits = "蓝眼睛";
                a.details["identity"] = new string('乙', 12001);
                Check.Throws(() => store.Change(w.id, w.revision, w.graph, 0, w.view));
                a.details["identity"] = "守塔人";
                w.graph.nodes[1].details["region"] = "雾海北岸";
                w.graph.nodes[1].details["terrain"] = "峭壁\n海湾";
                record.inputs[1].role = "无效";
                Check.Throws(() => store.Change(w.id, w.revision, w.graph, 0, w.view));
                record.inputs[1].role = "反例";
                record.target = a.id;
                Check.Throws(() => w.graph.Validate());
                record.target = c.id;
                w = store.Change(w.id, w.revision, w.graph, 0, w.view);
                w = store.Change(w.id, w.revision, null, -1, w.view);
                Check.Equal(w.graph.records.Length, 0);
                var path = Path.Combine(folder, "inputs.swt");
                store.Backup(w.id).Export(path);
                var copy = store.Restore(Archive.Read(path));
                copy = store.Change(copy.id, copy.revision, null, 1, copy.view);
                Check.Equal(copy.graph.records.Single().inputs[1].edge.label, "管辖");
                Check.Equal(copy.graph.links.Length, 0);
                Check.Equal(copy.graph.nodes[1].details["region"], "雾海北岸");
                Check.Equal(copy.graph.nodes[1].details["terrain"], "峭壁\n海湾");
                Check.Equal(copy.graph.records[0].inputs[0].node.details["identity"], "守塔人");
                Check.Equal(copy.graph.records[0].inputs[0].node.traits, "蓝眼睛");
                Check.Equal(copy.graph.records[0].inputs[0].node.body, "小传第一段\n第二段");
            }
        }

        static void Coordinates(string folder)
        {
            using (var store=new WorldStore(Path.Combine(folder,"move.db")))
            {
                var a=Site("塔");
                var b=Site("岛");
                var w=store.Create(new Graph {name="位置测试",nodes=new[]{a,b},links=new[]{Rule(a,b)},
                    placements=new[]{new Placement{nodeId=a.id},new Placement{nodeId=b.id}}});
                var move=new Placement {nodeId=a.id,x=33,y=44,groupId="忽略其余字段"};
                var input=new[]{move};
                Check.Throws(()=>store.Change(w.id,w.revision,null,0,w.view,moves:new[]{move,move}));
                move.x=1e10;
                Check.Throws(()=>store.Change(w.id,w.revision,null,0,w.view,moves:input));
                move.x=33;
                var next=store.Change(w.id,w.revision,null,0,w.view,moves:input);
                Check.Throws(()=>store.Change(w.id,w.revision,null,0,w.view,moves:input));
                Check.Equal(next.graph.placements[0].x,33d);
                Check.Equal(next.graph.placements[0].groupId,null);
                Check.Equal(next.graph.links[0].id,w.graph.links[0].id);
                var old=store.Change(next.id,next.revision,null,-1,w.view);
                Check.Equal(old.graph.placements[0].x,0d);
                Check.Equal(store.Change(old.id,old.revision,null,1,w.view).graph.placements[0].y,44d);
            }
            Console.WriteLine("PASS T49 coordinate-only move, duplicate, stale, bounds, ignored fields, undo and redo");
        }

        public static void Run()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Guid.NewGuid().ToString())).FullName;
            Coordinates(folder);
            RecordHistory(folder);
            var file = Path.Combine(folder, "demo.db");
            string id;
            using (var store = new WorldStore(file))
            {
                var w = store.Create(new Graph { name = "岚港" });
                id = w.id;
                var port = Site("岚港");
                var govt = Site("北境议会");
                var sea = Site("海盟");
                w.graph.nodes = new[] { port, govt, sea };
                w.graph.placements = w.graph.nodes.Select(n => new Placement { nodeId = n.id }).ToArray();
                var layout = w.graph.placements;
                w.graph.placements = new[] { layout[0], layout[0], layout[2] };
                Check.Throws(() => w.graph.Validate());
                w.graph.placements = new[] { layout[0], layout[1] };
                Check.Throws(() => w.graph.Validate());
                w.graph.placements = layout;
                w.graph.links = new[] { Rule(govt, port) };
                w.view.draft = "未发出的草稿";
                w = store.Change(id, 1, w.graph, 0, w.view);
                Check.Throws(() => store.Change(id, 1, w.graph, 0, w.view));
                w.graph.links[0].period = new Span { start = 100, end = 400 };
                var more = Rule(sea, port);
                more.period = new Span { start = 400 };
                w.graph.links = new[] { w.graph.links[0], more };
                InjectFailure(file, store, w);
            }
            using (var store = new WorldStore(file))
            {
                var w = store.Open(id);
                Check.Equal(w.revision, 2);
                Check.Equal(w.graph.links.Length, 1);
                Check.Equal(w.graph.links[0].period, null);
                Check.Equal(w.view.draft, "未发出的草稿");
                GroupBackup(store, w, folder);
                ExerciseHistory(store, w, folder);
                Check.Equal(store.ArchiveWorld(id, store.Open(id).revision, true).archived, true);
                Check.Equal(store.ArchiveWorld(id, store.Open(id).revision, false).archived, false);
            }
            Console.WriteLine("PASS rollback, restart, history, checkpoint, archive, copy, corruption");
        }

        static void InjectFailure(string file, WorldStore store, World w)
        {
            using (var db = new Database(file))
                db.Sql(@"CREATE TRIGGER fail_second BEFORE INSERT ON current_edges
                    WHEN (SELECT COUNT(*) FROM current_edges)=1
                    BEGIN SELECT RAISE(ABORT, 'second_edge_failure'); END");
            bool failed = false;
            try { store.Change(w.id, w.revision, w.graph, 0, w.view); }
            catch (IOException e) { failed = e.Message.Contains("second_edge_failure"); }
            Check.Equal(failed, true);
            using (var db = new Database(file))
            {
                Check.Equal(db.Sql("SELECT COUNT(*) FROM current_edges")[0][0], "1");
                Check.Equal(Json.Read<Link>(db.Sql("SELECT data FROM current_edges")[0][0]).period, null);
                db.Sql("DROP TRIGGER fail_second");
            }
        }

        static void GroupBackup(WorldStore store, World source, string folder)
        {
            var w = store.Create(source.graph);
            var group = Guid.NewGuid().ToString();
            w.graph.placements[0].groupId = group;
            Check.Throws(() => store.Change(w.id, w.revision, w.graph, 0, w.view));
            w.graph.placements[1].groupId = group;
            w.view.selected = w.graph.nodes[0].id;
            w.view.others = new[] { w.graph.nodes[1].id };
            w = store.Change(w.id, w.revision, w.graph, 0, w.view);
            var path = Path.Combine(folder, "分组.swt");
            store.Backup(w.id).Export(path);
            var copy = store.Restore(Archive.Read(path));
            Check.Equal(copy.graph.placements.Count(p => p.groupId == group), 2);
            Check.Equal(copy.view.others.Single(), w.graph.nodes[1].id);
            copy = store.Change(copy.id, copy.revision, null, -1, copy.view);
            Check.Equal(copy.graph.placements.All(p => p.groupId == null), true);
            Check.Equal(store.Open(w.id).graph.placements[0].groupId, group);
        }

        static void ExerciseHistory(WorldStore db, World w, string folder)
        {
            for (int i = 1; i <= 19; i++)
            {
                w.graph.placements[0].x = i;
                w = db.Change(w.id, w.revision, w.graph, 0, w.view);
            }
            Check.Equal(db.Backup(w.id).points.Length, 1);
            w = db.Change(w.id, w.revision, null, -1, w.view);
            Check.Equal(w.graph.placements[0].x, 18.0);
            var backup = Path.Combine(folder, "试验.swt");
            db.Backup(w.id).Export(backup);
            var copy = db.Restore(Archive.Read(backup));
            Check.Equal(copy.id != w.id, true);
            copy = db.Change(copy.id, copy.revision, null, 1, copy.view);
            Check.Equal(copy.graph.placements[0].x, 19.0);
            Check.Equal(db.Open(w.id).graph.placements[0].x, 18.0);
            w.graph.name = "新名字";
            w = db.Change(w.id, w.revision, w.graph, 0, w.view);
            Check.Equal(w.canRedo, false);
            File.AppendAllText(backup, "x");
            Check.Throws(() => Archive.Read(backup));
            var edge = w.graph.links[0];
            edge.to = edge.from;
            Check.Throws(() => db.Change(w.id, w.revision, w.graph, 0, w.view));
        }
    }
}

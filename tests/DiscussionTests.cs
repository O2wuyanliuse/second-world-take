using System;
using System.IO;

namespace Swt.Tests
{
    // Discussions live beside the world, survive reopen, stay per world and never enter the graph.
    static class DiscussionTests
    {
        static DiscussionMessage Sample(string role, string text)
        {
            return new DiscussionMessage {
                id = Guid.NewGuid().ToString(), role = role, text = text,
                at = "2026-12-23 10:00", batch = "T18-20261223-0001", node = ""
            };
        }

        static Graph SampleWorld(out string nodeId)
        {
            nodeId = Guid.NewGuid().ToString();
            var node = new Node { id = nodeId, kind = "设定", title = "简禾", body = "" };
            return new Graph { name = "讨论演练", nodes = new[] { node },
                placements = new[] { new Placement { nodeId = nodeId } } };
        }

        static void Rejects(Action<DiscussionMessage> edit)
        {
            var m = Sample("助手", "消息正文");
            edit(m);
            Check.Throws(() => m.Validate());
        }

        // 字段边界：标识、角色、长度和附属字段都要拒绝越界值。
        static void FieldBounds()
        {
            Rejects(m => m.id = "not-a-guid");
            Rejects(m => m.id = null);
            Rejects(m => m.role = "系统");
            Rejects(m => m.role = null);
            Rejects(m => m.text = "");
            Rejects(m => m.text = "   ");
            Rejects(m => m.text = null);
            Rejects(m => m.text = new string('字', 20001));
            Rejects(m => m.at = null);
            Rejects(m => m.batch = new string('b', 161));
            Rejects(m => m.node = null);
        }

        // 追加、重复、隔离与归档：讨论不进世界图，世界之间互不影响。
        static void AppendAndIsolation()
        {
            var file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            string nodeId, id, other;
            using (var store = new WorldStore(file))
            {
                var world = store.Create(SampleWorld(out nodeId));
                id = world.id;
                // 没有讨论时不创建侧挂库，读取返回空。
                Check.Equal(store.Discussions(id).Length, 0);
                Check.Equal(File.Exists(file + ".discussions"), false);

                var added = store.AddDiscussion(id, Sample("作者", "守夜人是谁？"));
                Check.Equal(added.Length, 1);
                Check.Equal(added[0].role, "作者");
                Check.Equal(added[0].text, "守夜人是谁？");
                Check.Equal(File.Exists(file + ".discussions"), true);

                var second = store.AddDiscussion(id, Sample("助手", "从材料看是简禾。"));
                Check.Equal(second.Length, 2);
                Check.Equal(second[1].role, "助手");
                Check.Equal(second[0].text, "守夜人是谁？");

                // 重复标识要拒绝，不能覆盖已有消息。
                var repeated = second[0];
                Check.Throws(() => store.AddDiscussion(id, repeated));
                Check.Equal(store.Discussions(id).Length, 2);

                // 讨论不进世界图：图里没有讨论字段，备份也不含讨论。
                var reopened = store.Open(id);
                Check.Equal(reopened.graph.nodes.Length, 1);
                Check.Equal(reopened.graph.candidates.Length, 0);

                // 世界之间互相隔离。
                var otherWorld = store.Create(SampleWorld(out other));
                Check.Equal(store.Discussions(otherWorld.id).Length, 0);
                Check.Equal(store.Discussions(id).Length, 2);

                // 归档的世界不能追加讨论。
                store.ArchiveWorld(id, store.Open(id).revision, true);
                Check.Throws(() => store.AddDiscussion(id, Sample("作者", "归档后追加")));
                Check.Equal(store.Discussions(id).Length, 2);
                store.ArchiveWorld(id, store.Open(id).revision, false);
            }

            // 重开侧挂库仍在，顺序不变；清空只影响本世界。
            using (var store = new WorldStore(file))
            {
                var messages = store.Discussions(id);
                Check.Equal(messages.Length, 2);
                Check.Equal(messages[0].text, "守夜人是谁？");
                Check.Equal(messages[1].text, "从材料看是简禾。");
                Check.Equal(messages[0].batch, "T18-20261223-0001");
                Check.Equal(store.ClearDiscussions(id).Length, 0);
                Check.Equal(store.Open(id).graph.nodes.Length, 1);
            }
        }

        // 侧挂库版本更高时要拒绝，不能静默丢讨论。
        static void VersionGuard()
        {
            string nodeId;
            var broken = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            string brokenId;
            using (var store = new WorldStore(broken))
            {
                var world = store.Create(SampleWorld(out nodeId));
                brokenId = world.id;
                store.AddDiscussion(brokenId, Sample("作者", "用于制造侧挂库"));
            }
            using (var db = new Database(broken + ".discussions"))
            {
                db.Sql("PRAGMA user_version=2");
            }
            using (var store = new WorldStore(broken))
            {
                Check.Throws(() => store.Discussions(brokenId));
            }
        }

        // 上限：单世界最多 200 条。
        static void Cap()
        {
            string nodeId;
            var capped = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            using (var store = new WorldStore(capped))
            {
                var world = store.Create(SampleWorld(out nodeId));
                for (var i = 0; i < 200; i++)
                    store.AddDiscussion(world.id, Sample("作者", "第 " + i + " 条"));
                Check.Equal(store.Discussions(world.id).Length, 200);
                Check.Throws(() => store.AddDiscussion(world.id, Sample("作者", "超出上限")));
                Check.Equal(store.Discussions(world.id).Length, 200);
            }
        }

        static void ReviewTransactions()
        {
            var file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            string node, id, state;
            using (var store = new WorldStore(file))
            {
                var w = store.Create(SampleWorld(out node));
                id = w.id;
                state = Json.Write(new { version=1, world=id, proposals=new[] {"待确认"} });
                Check.Equal(store.DiscussionReview(id), null);
                var msg = Sample("助手","两项提案");
                Check.Throws(() => store.AddDiscussion(id,msg,"{}",w.revision));
                Check.Equal(store.Discussions(id).Length,0);
                store.AddDiscussion(id,msg,state,w.revision);
                Check.Equal(store.DiscussionReview(id),state);
                var other = store.Create(SampleWorld(out node));
                Check.Throws(() => store.SaveReview(other.id,other.revision,state));
                Check.Equal(store.DiscussionReview(other.id),null);
                Check.Throws(() => store.Change(id,w.revision,w.graph,0,w.view,null,null,null,"{}"));
                Check.Equal(store.Open(id).revision,w.revision);
                Check.Equal(store.DiscussionReview(id),state);
                state = Json.Write(new { version=1, world=id, proposals=new[] {"已采纳"} });
                store.Change(id,w.revision,w.graph,0,w.view,null,null,null,state);
                Check.Throws(() => store.SaveReview(id,w.revision,state));
            }
            using (var store = new WorldStore(file))
            {
                Check.Equal(store.DiscussionReview(id),state);
                store.ClearDiscussions(id);
                Check.Equal(store.DiscussionReview(id),null);
                Check.Equal(store.Discussions(id).Length,0);
            }
            Console.WriteLine("PASS T18.3 local review atomic append, adoption rollback, revision, reopen and clear");
        }

        public static void Run()
        {
            ReviewTransactions();
            FieldBounds();
            AppendAndIsolation();
            VersionGuard();
            Cap();
            Console.WriteLine("PASS discussions stored beside the world, per world, capped, reopened and version guarded");
        }
    }
}

using System;
using System.IO;

namespace Swt.Tests
{
    // Pending candidates survive storage, reject malformed input and never resolve sources.
    static class CandidateTests
    {
        static Candidate Sample(string title)
        {
            return new Candidate {
                id = Guid.NewGuid().ToString(), batch = "T17-20261222-0001", title = title,
                text = "北岸称简禾为夜鸟。", basis = "两段称呼一致", origin = "structured",
                refs = new[] { "n:1" }, unknown = new[] { "M9" }, lost = new[] { "s:old" }
            };
        }

        static Graph SampleWorld(out string nodeId)
        {
            nodeId = Guid.NewGuid().ToString();
            var node = new Node { id = nodeId, kind = "人物", title = "简禾", body = "" };
            return new Graph { name = "往返演练", nodes = new[] { node },
                placements = new[] { new Placement { nodeId = nodeId } } };
        }

        static void Rejects(Action<Candidate> edit)
        {
            var c = Sample("候选");
            edit(c);
            Check.Throws(() => Candidate.ValidateAll(new[] { c }));
        }

        static void SharedClaim()
        {
            string first;
            var graph = SampleWorld(out first);
            string other = Guid.NewGuid().ToString();
            graph.nodes = new[] { graph.nodes[0], new Node { id = other, title = "鹤纹灯", kind = "设定", body = "" } };
            graph.placements = new[] { graph.placements[0], new Placement { nodeId = other, x = 360 } };
            var c = new Claim { id = Guid.NewGuid().ToString(), node = first, text = "待核对",
                evidence = new Evidence[0], sharedWith = new[] { other } };
            graph.claims = new[] { c };
            graph.Validate();
            var file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            using (var store = new WorldStore(file))
            {
                var w = store.Create(graph);
                store.Backup(w.id).Export(file + ".swt");
                var copy = store.Restore(Archive.Read(file + ".swt"));
                Check.Equal(copy.graph.claims.Length, 1);
                Check.Equal(copy.graph.claims[0].sharedWith[0], other);
            }
            c.sharedWith = new[] { first };
            Check.Throws(() => graph.Validate());
            c.sharedWith = new[] { other, other };
            Check.Throws(() => graph.Validate());
            c.sharedWith = new[] { Guid.NewGuid().ToString() };
            Check.Throws(() => graph.Validate());
            c.sharedWith = null;
            Check.Throws(() => graph.Validate());
        }

        public static void Run()
        {
            SharedClaim();
            Console.WriteLine("PASS shared claim archive, unique owners and missing owner rejection");
            var file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            string nodeId, id;
            using (var store = new WorldStore(file))
            {
                var world = store.Create(SampleWorld(out nodeId));
                id = world.id;
                Check.Equal(world.graph.candidates.Length, 0);
                var edit = world.graph;
                edit.candidates = new[] { Sample("简禾即夜鸟") };
                var next = store.Change(id, world.revision, edit, 0, new Camera());
                Check.Equal(next.graph.candidates.Length, 1);
                Check.Equal(next.graph.candidates[0].title, "简禾即夜鸟");
                Check.Equal(next.graph.candidates[0].refs[0], "n:1");
                Check.Equal(next.graph.candidates[0].lost[0], "s:old");
                Check.Equal(store.Open(id).graph.candidates[0].batch, "T17-20261222-0001");
            }
            using (var store = new WorldStore(file))
            {
                var world = store.Open(id);
                Check.Equal(world.graph.candidates[0].lost[0], "s:old");
                var archive = file + ".swt";
                store.Backup(id).Export(archive);
                var restored = store.Restore(Archive.Read(archive)).graph.candidates[0];
                Check.Equal(restored.lost[0], "s:old");
                Check.Equal(restored.unknown[0], "M9");
                Check.Equal(restored.refs[0], "n:1");
                // 候选不参与撤销历史以外的引用完整性，删除节点后世界仍可写入。
                var edit = world.graph;
                edit.nodes = new Node[0];
                edit.placements = new Placement[0];
                edit.candidates = new[] { Sample("无来源候选") };
                edit.candidates[0].refs = new string[0];
                var next = store.Change(id, world.revision, edit, 0, new Camera());
                Check.Equal(next.graph.candidates.Length, 1);
                Check.Equal(next.graph.nodes.Length, 0);
            }

            Check.Throws(() => Candidate.ValidateAll(null));
            Check.Throws(() => Candidate.ValidateAll(new Candidate[] { null }));
            var a = Sample("甲");
            var b = Sample("乙");
            b.id = a.id;
            Check.Throws(() => Candidate.ValidateAll(new[] { a, b }));
            Rejects(c => c.id = "not-a-guid");
            Rejects(c => c.title = "");
            Rejects(c => c.title = new string('长', 101));
            Rejects(c => c.text = "");
            Rejects(c => c.text = new string('字', 1001));
            Rejects(c => c.batch = null);
            Rejects(c => c.basis = null);
            Rejects(c => c.origin = null);
            Rejects(c => c.refs = null);
            Rejects(c => c.unknown = null);
            Rejects(c => c.refs = new string[13]);
            Rejects(c => c.refs = new[] { new string('x', 161) });
            Rejects(c => c.unknown = new[] { new string('x', 161) });
            Rejects(c => c.lost = null);
            Rejects(c => c.lost = new string[13]);
            Rejects(c => c.lost = new[] { new string('x', 161) });
        }
    }
}

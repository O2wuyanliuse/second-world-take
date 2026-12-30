// T19. A batch describes how a candidate was written. Group membership is purely spatial.
// Input snapshots remain on the connection, even if a referenced object has since been removed.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public class BranchVersion
    {
        public Node content;
        public int revision;
        public string action, status, basis, open, note;
        public string mode = "依赖";
    }

    public class BranchInfo
    {
        public string family, batch, previous, action, conditions, author;
        public BranchVersion[] versions;

        static bool Key(string value)
        {
            Guid id;
            return Guid.TryParseExact(value, "D", out id);
        }

        static bool SameInput(InputSnapshot a, InputSnapshot b)
        {
            if (a.role != b.role || a.pinned != b.pinned || a.fromTitle != b.fromTitle || a.toTitle != b.toTitle)
                return false;
            if (a.node == null || b.node == null)
            {
                if (a.node != b.node) return false;
                var l = a.edge;
                var r = b.edge;
                if (l.id != r.id || l.from != r.from || l.to != r.to || l.label != r.label) return false;
                if (l.period == null || r.period == null) return l.period == r.period;
                return l.period.start == r.period.start && l.period.end == r.period.end;
            }
            var x = a.node;
            var y = b.node;
            return x.id == y.id && x.kind == y.kind && x.title == y.title && x.body == y.body &&
                x.traits == y.traits && x.images.SequenceEqual(y.images) && x.details.Count == y.details.Count &&
                x.details.All(p => y.details.ContainsKey(p.Key) && y.details[p.Key] == p.Value);
        }

        internal static void Normalize(Graph graph)
        {
            if (graph == null || graph.records == null) return;
            foreach (var record in graph.records)
                if (record != null && record.branch != null && record.branch.versions != null)
                    foreach (var version in record.branch.versions)
                        if (version != null && version.mode == null) version.mode = "依赖";
        }

        internal static void Validate(ConnectionRecord[] records)
        {
            var seen = new HashSet<string>();
            var batches = new Dictionary<string, ConnectionRecord>();
            foreach (var r in records)
            {
                var b = r.branch;
                if (b == null) continue;
                if (r.intent != "共同推演" || !seen.Add(r.target) || !Key(b.family) || !Key(b.batch) ||
                    b.previous == null || (b.previous != "" && (!Key(b.previous) || b.previous == b.batch)) ||
                    String.IsNullOrWhiteSpace(b.author) || b.author.Length > 100)
                    throw new InvalidDataException("推演的目标、批次或记录者无效。");
                bool valid = (b.action == "初次推演" && b.conditions == "当前条件" && b.previous == "") ||
                    (b.action == "重新推演" && b.previous != "" &&
                       (b.conditions == "原条件" || b.conditions == "最新条件")) ||
                    (b.action == "继续推演" && b.conditions == "当前结果" && b.previous != "");
                if (!valid || b.versions == null || b.versions.Length == 0)
                    throw new InvalidDataException("推演动作、条件或修订记录无效。");
                ConnectionRecord first;
                if (batches.TryGetValue(b.batch, out first))
                {
                    var seed = first.branch;
                    if (seed.family != b.family || seed.previous != b.previous || seed.action != b.action ||
                        seed.conditions != b.conditions || seed.author != b.author || first.note != r.note ||
                        first.revision != r.revision)
                        throw new InvalidDataException("同批候选的条件或要求不一致。");
                    if (first.inputs.Length != r.inputs.Length || !first.inputs.Zip(r.inputs,SameInput).All(equal => equal))
                        throw new InvalidDataException("同批候选的输入快照不一致。");
                }
                else batches.Add(b.batch,r);
                foreach (var v in b.versions)
                {
                    if (v == null || v.content == null || v.content.id != r.target || v.revision < 1 ||
                        (v.status != "临时" && v.status != "已采纳" && v.status != "已否决") ||
                        (v.mode != "依赖" && v.mode != "独立保留") || v.basis == null || v.open == null ||
                        v.note == null || v.basis.Length > 2000 || v.open.Length > 2000 || v.note.Length > 2000)
                        throw new InvalidDataException("推演修订的内容或状态无效。");
                    Graph.Title(v.action);
                    Graph.ValidateNode(v.content);
                }
            }
        }
    }
}

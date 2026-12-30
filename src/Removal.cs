// World years belong to the entity. The recycle bin belongs to the current graph snapshot.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Swt
{
    public sealed class Lifetime
    {
        // Keep original JSON number types until validation. Conversion to int can round fractions.
        public object start, end;

        public void Validate()
        {
            if ((start == null && end == null) || (start != null && !(start is int)) ||
                (end != null && !(end is int)))
                throw new InvalidDataException("存在期需要有效的整数年份。");
            if (start != null && end != null && (int)end <= (int)start)
                throw new InvalidDataException("结束年须晚于起始年。");
        }

        public bool? Contains(int year)
        {
            if (end != null && year >= (int)end) return false;
            if (start == null) return null;
            return year >= (int)start;
        }
    }

    public sealed class SavedGroup
    {
        public string canvasId, groupId;
        public string[] members;
        public bool collapsed;
    }

    public sealed class RecycleBin
    {
        public Node[] nodes = new Node[0];
        public Placement[] placements = new Placement[0];
        public ConnectionRecord[] records = new ConnectionRecord[0];
        public Claim[] claims = new Claim[0];
        public SavedGroup[] groups = new SavedGroup[0];
        // Incident links follow their endpoints. Separately removed links require explicit restoration.
        public Link[] links = new Link[0], separate = new Link[0];

        internal void Validate(Graph active)
        {
            if (nodes == null || placements == null || records == null || claims == null ||
                links == null || separate == null || groups == null || nodes.Any(n => n == null))
                throw new InvalidDataException("回收站结构无效。");
            if (nodes.Length + placements.Length + records.Length + claims.Length +
                links.Length + separate.Length + groups.Length == 0) return;
            var absent = new HashSet<string>(nodes.Select(n => n.id));
            if (records.Any(r => r == null || !absent.Contains(r.target)) ||
                links.Any(l => l == null || !(absent.Contains(l.from) || absent.Contains(l.to))) ||
                placements.Any(p => p == null || p.groupId != null ||
                    !(absent.Contains(p.nodeId) || absent.Contains(p.canvasId))))
                throw new InvalidDataException("回收站记录与节点不匹配。");
            // Validate even dormant snapshots and all references across the active/bin boundary.
            var combined = new Graph {
                name=active.name, nodes=active.nodes.Concat(nodes).ToArray(),
                placements=active.placements.Concat(placements).ToArray(),
                links=active.links.Concat(links).Concat(separate).ToArray(),
                records=active.records.Concat(records).ToArray()
            };
            combined.ValidateActive();
            Claim.ValidateAll(claims,absent,active.sources);
            ValidateGroups(combined,absent);
        }

        void ValidateGroups(Graph combined, HashSet<string> absent)
        {
            var keys = new HashSet<string>(combined.placements.Select(p => p.canvasId + "/" + p.nodeId));
            var seen = new HashSet<string>();
            foreach (var group in groups)
            {
                Guid id;
                if (group == null || !Guid.TryParseExact(group.groupId,"D",out id) ||
                    !seen.Add(group.groupId) || group.members == null || group.members.Length < 2 ||
                    group.members.Distinct().Count() != group.members.Length ||
                    group.members.Any(n => !keys.Contains(group.canvasId + "/" + n)) ||
                    !(absent.Contains(group.canvasId) || group.members.Any(absent.Contains)))
                    throw new InvalidDataException("回收站编组无效。");
            }
        }
    }
}

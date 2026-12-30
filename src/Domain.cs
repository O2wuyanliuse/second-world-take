using System;
using System.IO;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace Swt
{
    static class Json
    {
        public static string Write(object data)
        {
            return new JavaScriptSerializer { MaxJsonLength = 64000000 }.Serialize(data);
        }

        public static T Read<T>(string data)
        {
            return Decode(() => new JavaScriptSerializer { MaxJsonLength = 64000000 }.Deserialize<T>(data));
        }

        // Only wrap JSON conversion. Filesystem failures keep their original meaning.
        internal static T Decode<T>(Func<T> parse)
        {
            try
            {
                var value = parse();
                if (ReferenceEquals(value, null)) throw new InvalidDataException("缺少数据对象。");
                return value;
            }
            catch (Exception e)
            {
                // .NET Framework number converters can wrap FormatException in a plain Exception.
                var cause = e.GetBaseException();
                if (!(e is ArgumentException || e is InvalidOperationException || cause is FormatException ||
                      cause is InvalidCastException || cause is OverflowException))
                    throw;
                throw new InvalidDataException("数据格式损坏，请检查文件内容或版本。", e);
            }
        }

        internal static byte[] DecodeBytes(string content, string label)
        {
            if (String.IsNullOrWhiteSpace(content)) throw new InvalidDataException(label + "内容为空。");
            try { return Convert.FromBase64String(content); }
            catch (FormatException e) { throw new InvalidDataException(label + "编码损坏。", e); }
        }
    }

    public class Span
    {
        public int start;
        public int? end;

        public void Validate()
        {
            if (end.HasValue && end.Value <= start)
                throw new InvalidDataException("结束年须晚于起始年。");
        }

        public bool Contains(int year)
        {
            return year >= start && (!end.HasValue || year < end.Value);
        }
    }

    public class Node
    {
        public string id, kind, title, body;
        public Lifetime life;
        public string traits = "";
        // Sparse per-kind fields survive kind changes, pins and input snapshots.
        public Dictionary<string, string> details = new Dictionary<string, string>();
        public string[] images = new string[0];
    }

    public class Placement
    {
        public string nodeId;
        public string canvasId = "root";
        public string groupId;
        public bool collapsed, hidden;
        public Node pinned;
        public double x, y;
    }

    public class Link
    {
        public string id, from, to, label;
        public Span period;
    }

    // Source snapshots survive renames and removals. They never participate in live topology.
    public class InputSnapshot
    {
        public string role, fromTitle, toTitle;
        public bool pinned;
        public Node node;
        public Link edge;
    }

    public class ConnectionRecord
    {
        public string id, target, intent, label, note;
        public int revision;
        public InputSnapshot[] inputs;
        public BranchInfo branch;
    }

    public class ViewFrame
    {
        public double x, y;
        public double zoom = 1;
        public string canvasId = "root";
        public string selected = "";
        public string[] others = new string[0];
        public bool panel;

        public void ValidateFrame()
        {
            Guid id;
            if (canvasId != "root" && !Guid.TryParseExact(canvasId, "D", out id))
                throw new InvalidDataException("画布入口无效。");
            Graph.Coordinates(x, y);
            if (!(zoom >= 0.1 && zoom <= 3) || selected == null || others == null ||
                Array.Exists(others, value => value == null))
                throw new InvalidDataException("画布视角无效。");
        }
    }

    public class Camera : ViewFrame
    {
        public string draft = "";
        public ViewFrame[] trail = new ViewFrame[0];

        public void Validate()
        {
            ValidateFrame();
            if (trail == null || trail.Length > 64) throw new InvalidDataException("返回路径过长。");
            foreach (var frame in trail)
            {
                if (frame == null) throw new InvalidDataException("返回路径缺少视图。");
                frame.ValidateFrame();
            }
            if (draft == null || draft.Length > 12000)
                throw new InvalidDataException("视图或草稿无效。");
        }
    }

    public class Graph
    {
        public string name;
        public Node[] nodes = new Node[0];
        public Placement[] placements = new Placement[0];
        public Link[] links = new Link[0];
        public ConnectionRecord[] records = new ConnectionRecord[0];
        public SourceRef[] sources = new SourceRef[0];
        public Claim[] claims = new Claim[0];
        public Candidate[] candidates = new Candidate[0];
        public RecycleBin bin = new RecycleBin();
        public AtlasMap[] maps = new AtlasMap[0];
        public CreativeWork[] works = new CreativeWork[0];
        public Studio studio = new Studio();
        public WorldOrigin[] origins = new WorldOrigin[0];

        public static void Coordinates(double x, double y)
        {
            if (!(Math.Abs(x) <= 100000000 && Math.Abs(y) <= 100000000))
                throw new InvalidDataException("坐标超出可用范围。");
        }

        public static void Title(string text)
        {
            if (String.IsNullOrWhiteSpace(text) || text.Length > 100)
                throw new InvalidDataException("名称需要 1 到 100 个字符。");
        }

        static void Identity(HashSet<string> ids, string id)
        {
            Guid parsed;
            if (!Guid.TryParseExact(id, "D", out parsed) || !ids.Add(id))
                throw new InvalidDataException("标识无效或重复。");
        }

        internal static void ValidateNode(Node node)
        {
            if (node == null) throw new InvalidDataException("节点缺失。");
            Title(node.title);
            Title(node.kind);
            if (node.life != null) node.life.Validate();
            if (node.images == null) throw new InvalidDataException("图片列表无效。");
            var hashes = new HashSet<string>();
            foreach (var hash in node.images)
                if (hash == null || hash.Length != 64 || !hashes.Add(hash))
                    throw new InvalidDataException("图片标识无效或重复。");
            if (node.details == null || node.details.Count > 128)
                throw new InvalidDataException("节点资料栏无效。");
            foreach (var field in node.details)
            {
                if (String.IsNullOrWhiteSpace(field.Key) || field.Key.Length > 64 ||
                    field.Value == null || field.Value.Length > 12000)
                    throw new InvalidDataException("节点资料栏名称或内容无效。");
            }
            if (node.traits == null || node.traits.Length > 12000)
                throw new InvalidDataException("人物特征与备注长度无效。");
            if (node.body == null || node.body.Length > 12000)
                throw new InvalidDataException("正文长度无效。");
        }

        public void Validate()
        {
            ValidateActive();
            if (bin == null) throw new InvalidDataException("回收站数据缺失。");
            bin.Validate(this);
            AtlasMap.Validate(this);
            CreativeWork.Validate(works);
            WorldOrigin.Validate(origins);
            if(studio==null) throw new InvalidDataException("缺少世界工作台信息。");
            studio.Validate();
        }

        internal void ValidateActive()
        {
            if (nodes == null || placements == null || links == null || records == null || sources == null ||
                claims == null || candidates == null)
                throw new InvalidDataException("世界结构缺失。");
            Title(name);
            var ids = new HashSet<string>();
            foreach (var node in nodes)
            {
                if (node == null) throw new InvalidDataException("节点缺失。");
                Identity(ids, node.id);
                ValidateNode(node);
            }
            ValidateLayout(ids);
            ValidateLinks(ids);
            ValidateRecords(ids);
            BranchInfo.Validate(records);
            var versions = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var sourceIds = new HashSet<string>();
            foreach (var source in sources)
            {
                if (source == null) throw new InvalidDataException("资料位置缺失。");
                source.Validate();
                Identity(sourceIds, source.id);
                if (!versions.Add(source.key + "/" + source.path))
                    throw new InvalidDataException("同一位置的资料版本重复。");
            }
            Claim.ValidateAll(claims, ids, sources);
            Candidate.ValidateAll(candidates);
            ChronologyEngine.Validate(ChronologyEngine.Read(this), ids);
        }

        void ValidateRecords(HashSet<string> ids)
        {
            if (records == null) throw new InvalidDataException("缺少输入记录。");
            var unique = new HashSet<string>();
            var intents = new[] { "自己写", "留未知", "共同推演", "建立关系", "探索关联", "质疑关联" };
            var roles = new[] { "主对象", "前提", "限制", "灵感", "反例" };
            foreach (var record in records)
            {
                if (record == null) throw new InvalidDataException("输入记录缺失。");
                Identity(unique, record.id);
                Title(record.label);
                if (!ids.Contains(record.target) || record.revision < 1 || record.note == null ||
                    record.note.Length > 12000 || Array.IndexOf(intents, record.intent) < 0 ||
                    record.inputs == null || record.inputs.Length == 0)
                    throw new InvalidDataException("输入记录的目标、意图或内容无效。");
                var sources = new HashSet<string> { record.target };
                foreach (var input in record.inputs)
                {
                    if (input == null || (input.node == null) == (input.edge == null) ||
                        Array.IndexOf(roles, input.role) < 0)
                        throw new InvalidDataException("输入来源或角色无效。");
                    if (input.node != null)
                    {
                        Identity(sources, input.node.id);
                        ValidateNode(input.node);
                    }
                    else
                    {
                        var edge = input.edge;
                        Identity(sources, edge.id);
                        var ends = new HashSet<string> { edge.id };
                        Identity(ends, edge.from);
                        Identity(ends, edge.to);
                        Title(input.fromTitle);
                        Title(input.toTitle);
                        Title(edge.label);
                        if (edge.period != null) edge.period.Validate();
                    }
                }
            }
        }

        void ValidateLayout(HashSet<string> ids)
        {
            var root = new HashSet<string>();
            var placed = new HashSet<string>();
            var owners = new Dictionary<string, string>();
            var groups = new Dictionary<string, int>();
            var folded = new Dictionary<string, bool>();
            foreach (var item in placements)
            {
                if (item == null) throw new InvalidDataException("摆放记录缺失。");
                if (!ids.Contains(item.nodeId) || !placed.Add(item.canvasId + "/" + item.nodeId))
                    throw new InvalidDataException("摆放重复或引用无效。");
                if (item.canvasId == "root") root.Add(item.nodeId);
                else if (!ids.Contains(item.canvasId)) throw new InvalidDataException("局部画布主体不存在。");
                if ((item.hidden || item.pinned != null) && (item.canvasId == "root" || item.canvasId == item.nodeId))
                    throw new InvalidDataException("主体不能隐藏或固定。");
                if (item.hidden && (item.groupId != null || item.pinned != null))
                    throw new InvalidDataException("移除的引用不能保留编组或固定版本。");
                if (item.pinned != null)
                {
                    if (item.pinned.id != item.nodeId) throw new InvalidDataException("固定内容与引用不符。");
                    ValidateNode(item.pinned);
                }
                Coordinates(item.x, item.y);
                if (item.collapsed && item.groupId == null) throw new InvalidDataException("折叠项缺少编组。");
                if (item.groupId != null)
                {
                    if (owners.ContainsKey(item.groupId) && owners[item.groupId] != item.canvasId)
                        throw new InvalidDataException("编组不能跨画布。");
                    owners[item.groupId] = item.canvasId;
                    Guid group;
                    if (!Guid.TryParseExact(item.groupId, "D", out group))
                        throw new InvalidDataException("编组标识无效。");
                    if (!groups.ContainsKey(item.groupId)) groups.Add(item.groupId, 0);
                    if (folded.ContainsKey(item.groupId) && folded[item.groupId] != item.collapsed)
                        throw new InvalidDataException("同组折叠状态不一致。");
                    folded[item.groupId] = item.collapsed;
                    groups[item.groupId]++;
                }
            }
            foreach (var size in groups.Values)
                if (size < 2) throw new InvalidDataException("编组至少需要两个节点。");
            if (!root.SetEquals(ids)) throw new InvalidDataException("根画布缺少节点摆放。");
        }

        void ValidateLinks(HashSet<string> ids)
        {
            var all = new HashSet<string>(ids);
            foreach (var edge in links)
            {
                if (edge == null) throw new InvalidDataException("关系记录缺失。");
                Identity(all, edge.id);
                Title(edge.label);
                if (edge.from == edge.to || !ids.Contains(edge.from) || !ids.Contains(edge.to))
                    throw new InvalidDataException("关系需要两个不同的现有节点。");
                if (edge.period != null) edge.period.Validate();
            }
        }
    }
}

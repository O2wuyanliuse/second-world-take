// One claim may be shared across a primary node and other live nodes. Each anchor identifies both a location and immutable content.
// Text offsets count UTF-16 code units. Rectangles use 1/10000 of the displayed image on each axis.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Swt
{
    public class Claim
    {
        public string id, node, text;
        public string[] sharedWith = new string[0];
        public Evidence[] evidence;
        public ClaimLayer layer = new ClaimLayer();
        public AuthorDecision[] decisions = new AuthorDecision[0];

        public IEnumerable<Evidence> AllEvidence()
        {
            return evidence.Concat(decisions.SelectMany(d => d.evidence));
        }

        public static void ValidateAll(Claim[] claims, HashSet<string> nodes, SourceRef[] sources)
        {
            if (claims == null) throw new InvalidDataException("缺少说法列表。");
            var keys = sources.ToDictionary(s => s.id, s => s.key);
            var unique = new HashSet<Guid>();
            foreach (var c in claims)
            {
                Guid parsed;
                if (c == null || !Guid.TryParseExact(c.id, "D", out parsed) || !unique.Add(parsed) ||
                    !nodes.Contains(c.node) || String.IsNullOrWhiteSpace(c.text) || c.text.Length > 1000 ||
                    c.evidence == null || c.layer == null || c.decisions == null)
                    throw new InvalidDataException("说法、所属节点或出处无效。");
                var owners = new HashSet<string> { c.node };
                if (c.sharedWith == null || c.sharedWith.Any(n => !nodes.Contains(n) || !owners.Add(n)))
                    throw new InvalidDataException("共享说法的节点重复或已不存在。");
                c.layer.Validate();
                foreach (var d in c.decisions)
                {
                    if (d == null) throw new InvalidDataException("作者决定缺失。");
                    d.Validate();
                    foreach (var a in d.evidence)
                    {
                        if (a == null) throw new InvalidDataException("作者决定的出处缺失。");
                        a.Validate(keys);
                    }
                }
                var seen = new HashSet<string>();
                foreach (var anchor in c.evidence)
                {
                    if (anchor == null || !seen.Add(Json.Write(anchor)))
                        throw new InvalidDataException("同一说法不能重复引用相同出处。");
                    anchor.Validate(keys);
                }
            }
        }
    }

    public class Evidence
    {
        public string source, key, direction, excerpt;
        public int block, start, x, y, w, h;

        public void Validate(Dictionary<string,string> keys)
        {
            string match;
            if (source == null || !keys.TryGetValue(source, out match) || key != match ||
                (direction != "支持" && direction != "反驳" && direction != "相关"))
                throw new InvalidDataException("出处缺失、版本不符或方向无效。");
            if (block == -1)
            {
                if (x < 0 || y < 0 || w < 1 || h < 1 || x > 10000 - w || y > 10000 - h ||
                    start != 0 || excerpt != "")
                    throw new InvalidDataException("图片选区无效。");
            }
            else if (block < 0 || start < 0 || String.IsNullOrWhiteSpace(excerpt) ||
                excerpt.Length > 12000 || x != 0 || y != 0 || w != 0 || h != 0)
                throw new InvalidDataException("请选择同一段内 1 到 12000 字符的原文。");
        }

        public void CheckContent(SourceAsset asset)
        {
            bool image = asset.format == "PNG" || asset.format == "JPEG" || asset.format == "WEBP";
            if (asset.key != key || image != (block == -1))
                throw new InvalidDataException("出处类型或版本不符。");
            if (image) return;
            if (block >= asset.blocks.Length || asset.blocks[block].kind == "待提取")
                throw new InvalidDataException("出处段落不存在或尚未提取。");
            var text = asset.blocks[block].text;
            if (start > text.Length - excerpt.Length || text.Substring(start, excerpt.Length) != excerpt)
                throw new InvalidDataException("摘录与当前版本的原文不一致。");
        }
    }
}

// World history keeps source locations. The original and extracted blocks are immutable per reading.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public class SourceRef
    {
        public string id, path, key, category, work, volume, chapter, edition;

        public void Validate()
        {
            if (String.IsNullOrWhiteSpace(path) || path.Length > 1024 || path.IndexOfAny(new[] { '\\', ':', '\0' }) >= 0 ||
                path.Split('/').Any(p => p.Length == 0 || p == "." || p == ".."))
                throw new InvalidDataException("资料位置必须是相对路径。");
            Graph.Title(category);
            if (String.IsNullOrEmpty(key) || key.Length > 120 ||
                new[] { work, volume, chapter, edition }.Any(s => s == null || s.Length > 160))
                throw new InvalidDataException("资料分类或版本无效。");
        }
    }

    public class SourceBlock
    {
        public string at, kind, text;
    }

    public class SourceAsset
    {
        public string key, hash, content, format, encoding;
        public SourceBlock[] blocks;

        public void Validate()
        {
            if (String.IsNullOrEmpty(content) || content.Length > 16777216 ||
                !new[] { "TXT", "MD", "DOCX", "PDF", "PNG", "JPEG", "WEBP" }.Contains(format))
                throw new InvalidDataException("资料格式无效或超过单份 12 MiB。");
            var bytes = Json.DecodeBytes(content, "资料副本");
            if (hash != ImageAsset.Digest(bytes) || key != hash + "/" + format + "/" + encoding)
                throw new InvalidDataException("资料副本内容与版本不一致。");
            Graph.Title(encoding);
            if (format == "PNG" || format == "JPEG" || format == "WEBP")
                new ImageAsset { hash = hash, content = content }.Validate();
            if (blocks == null || blocks.Any(b => b == null || b.at == null || b.kind == null || b.text == null))
                throw new InvalidDataException("资料段落缺失。");
            if (blocks.Length > 50000 || blocks.Sum(b => (long)b.text.Length) > 2000000)
                throw new InvalidDataException("单份资料最多 5 万段、200 万字符。");
            foreach (var block in blocks)
            {
                Graph.Title(block.at);
                Graph.Title(block.kind);
            }
        }

        public static HashSet<string> Keys(IEnumerable<Graph> states)
        {
            return new HashSet<string>(states.SelectMany(g => g.sources).Select(s => s.key));
        }
    }

    sealed partial class WorldStore
    {
        void CreateSources()
        {
            db.Sql("CREATE TABLE sources(id TEXT, ref TEXT, data TEXT NOT NULL, PRIMARY KEY(id,ref))");
        }

        public SourceAsset Source(string id, string key)
        {
            var row = db.Sql("SELECT data FROM sources WHERE id=? AND ref=?", id, key).SingleOrDefault();
            if (row == null) throw new InvalidDataException("缺少资料副本。");
            var asset = Json.Read<SourceAsset>(row[0]);
            asset.Validate();
            if (asset.key != key) throw new InvalidDataException("资料版本不符。");
            return asset;
        }

        void StoreSources(World world, Graph graph, SourceAsset[] uploads)
        {
            var required = SourceAsset.Keys(new[] { graph });
            var seen = new HashSet<string>();
            foreach (var asset in uploads ?? new SourceAsset[0])
            {
                if (asset == null || !required.Contains(asset.key) || !seen.Add(asset.key))
                    throw new InvalidDataException("重复或未引用的资料副本。");
                asset.Validate();
                db.Sql("INSERT OR IGNORE INTO sources VALUES(?,?,?)", world.id, asset.key, Json.Write(asset));
            }
            required.ExceptWith(SourceAsset.Keys(new[] { world.graph }));
            foreach (var key in required) Source(world.id, key);
            var unchanged = new HashSet<string>(world.graph.claims.Concat(world.graph.bin.claims).SelectMany(c => c.AllEvidence())
                .Select(a => Json.Write(a)));
            foreach (var group in graph.claims.Concat(graph.bin.claims).SelectMany(c => c.AllEvidence())
                .Where(a => !unchanged.Contains(Json.Write(a))).GroupBy(a => a.key))
            {
                var snapshot = Source(world.id, group.Key);
                foreach (var anchor in group) anchor.CheckContent(snapshot);
            }
        }

        SourceAsset[] CollectSources(string id, IEnumerable<Graph> states)
        {
            return SourceAsset.Keys(states).Select(key => Source(id, key)).ToArray();
        }
    }
}

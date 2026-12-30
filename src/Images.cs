using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace Swt
{
    // Embedded originals are immutable, keyed by content within a world. Thumbnails are disposable.
    public class ImageAsset
    {
        public string hash, content;
        [ScriptIgnore] public string Mime { get; private set; }

        public static string Digest(byte[] bytes)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }

        public void Validate()
        {
            if (content == null || content.Length > 16777216)
                throw new InvalidDataException("单张原图上限为 12 MiB。");
            var bytes = Json.DecodeBytes(content, "图片原件");
            if (hash != Digest(bytes)) throw new InvalidDataException("图片版本不符，请选择相同原件。");
            if (bytes.Length < 12) throw new InvalidDataException("图片不完整。");
            if (bytes.Take(8).SequenceEqual(new byte[] {137,80,78,71,13,10,26,10})) Mime = "image/png";
            else if (bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255) Mime = "image/jpeg";
            else if (System.Text.Encoding.ASCII.GetString(bytes,0,4) == "RIFF" &&
                System.Text.Encoding.ASCII.GetString(bytes,8,4) == "WEBP") Mime = "image/webp";
            else throw new InvalidDataException("请使用 PNG、JPG 或 WebP 图片。");
        }

        public static HashSet<string> References(IEnumerable<Graph> states)
        {
            var ids = new HashSet<string>();
            foreach (var g in states)
            {
                foreach (var map in g.maps) if (map.hash!=null) ids.Add(map.hash);
                foreach (var n in g.nodes.Concat(g.bin.nodes)) ids.UnionWith(n.images);
                foreach (var p in g.placements.Concat(g.bin.placements)) if (p.pinned != null) ids.UnionWith(p.pinned.images);
                foreach (var record in g.records.Concat(g.bin.records))
                {
                    foreach (var input in record.inputs)
                        if (input.node != null) ids.UnionWith(input.node.images);
                    if (record.branch != null)
                        foreach (var version in record.branch.versions) ids.UnionWith(version.content.images);
                }
            }
            return ids;
        }
    }

    public class ImageUpload
    {
        public ImageAsset asset;
        public string thumb;
    }

    sealed partial class WorldStore
    {
        void CreateImages()
        {
            db.Sql(@"CREATE TABLE images(id TEXT, hash TEXT, original TEXT NOT NULL,
                thumb TEXT NOT NULL, PRIMARY KEY(id,hash))");
        }

        ImageAsset ReadImage(string id, string hash)
        {
            var row = db.Sql("SELECT original FROM images WHERE id=? AND hash=?", id, hash).SingleOrDefault();
            if (row == null) throw new InvalidDataException("缺少原图，请重新定位。");
            var image = new ImageAsset { hash = hash, content = row[0] };
            image.Validate();
            return image;
        }

        public string Image(string id, string hash, bool small)
        {
            if (small)
            {
                var row = db.Sql("SELECT thumb FROM images WHERE id=? AND hash=?", id, hash).SingleOrDefault();
                if (row != null && row[0].Length > 0) return row[0];
            }
            var image = ReadImage(id, hash);
            return "data:" + image.Mime + ";base64," + image.content;
        }

        void SaveImage(string id, ImageAsset asset, string thumb)
        {
            asset.Validate();
            if (thumb != null && (thumb.Length > 2400000 || !thumb.StartsWith("data:image/png;base64,")))
                throw new InvalidDataException("缩略图无效。");
            db.Sql("INSERT OR REPLACE INTO images VALUES(?,?,?,?)", id, asset.hash, asset.content, thumb ?? "");
        }

        public bool Locate(string id, int revision, string expected, ImageAsset asset, string thumb)
        {
            return db.Atomic(() => {
                var w = Current(id, revision);
                if (w.archived || asset == null || asset.hash != expected ||
                    !ImageAsset.References(new[] { w.graph }).Contains(expected))
                    throw new InvalidDataException("请选择与原图相同的文件。");
                SaveImage(id, asset, thumb);
                return true;
            });
        }

        void StoreImages(World w, Graph graph, ImageUpload[] uploads)
        {
            var refs = ImageAsset.References(new[] { graph });
            foreach (var upload in uploads ?? new ImageUpload[0])
            {
                if (upload == null || upload.asset == null || !refs.Contains(upload.asset.hash))
                    throw new InvalidDataException("找不到图片挂载位置。");
                SaveImage(w.id, upload.asset, upload.thumb);
            }
            refs.ExceptWith(ImageAsset.References(new[] { w.graph }));
            foreach (var hash in refs) ReadImage(w.id, hash);
        }

        ImageAsset[] CollectImages(string id, IEnumerable<Graph> states)
        {
            return ImageAsset.References(states).Select(hash => ReadImage(id, hash)).ToArray();
        }
    }
}

using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace Swt
{
    public class PointRecord
    {
        public string label;
        public Camera view;
        public Graph graph;
    }

    public class Archive
    {
        public int format, cursor;
        public Camera view;
        public Graph[] states;
        public PointRecord[] points;
        public ImageAsset[] images = new ImageAsset[0];
        public SourceAsset[] documents = new SourceAsset[0];
        public string[] packedStates;
        public string[] packedPoints;

        public void Validate()
        {
            if (view == null || states == null || points == null || images == null || documents == null ||
                format != WorldStore.Format || cursor < 0 || cursor >= states.Length)
                throw new InvalidDataException("备份版本或当前位置无效。");
            if (states.Any(s => s == null) || points.Any(p => p == null || p.graph == null || p.view == null) ||
                images.Any(i => i == null) || documents.Any(d => d == null))
                throw new InvalidDataException("备份状态缺失。");
            view.Validate();
            foreach (var state in states) state.Validate();
            foreach (var point in points)
            {
                Graph.Title(point.label);
                point.view.Validate();
                point.graph.Validate();
            }
            var refs = ImageAsset.References(states.Concat(points.Select(p => p.graph)));
            foreach (var image in images)
            {
                image.Validate();
                if (!refs.Remove(image.hash)) throw new InvalidDataException("备份图片重复或未引用。");
            }
            if (refs.Count != 0) throw new InvalidDataException("备份缺少图片。");
            var keys = SourceAsset.Keys(states.Concat(points.Select(p => p.graph)));
            foreach (var asset in documents)
            {
                asset.Validate();
                if (!keys.Remove(asset.key)) throw new InvalidDataException("资料重复或未引用。");
            }
            if (keys.Count != 0) throw new InvalidDataException("备份缺少资料。");
            var lookup = documents.ToDictionary(a => a.key);
            foreach (var graph in states.Concat(points.Select(p => p.graph)))
                foreach (var anchor in graph.claims.Concat(graph.bin.claims).SelectMany(c => c.AllEvidence()))
                    anchor.CheckContent(lookup[anchor.key]);
        }

        // Archive size is independent of the single-command limit.
        internal const int MaxBody = 128000000;

        static void WriteArray<T>(StreamWriter writer, string key, T[] values, bool pack = false)
        {
            writer.Write(",\"" + key + "\":[");
            for (int i = 0; i < values.Length; i++)
            {
                if (i != 0) writer.Write(',');
                writer.Write(pack ? Json.Write(Snapshots.Pack(values[i])) : Json.Write(values[i]));
                if (writer.BaseStream.Position > MaxBody + 32) throw TooLarge();
            }
            writer.Write(']');
        }

        static InvalidDataException TooLarge()
        {
            return new InvalidDataException("完整备份正文超过 128 MB，未覆盖原文件。");
        }

        void WriteChecked(string temp)
        {
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.ReadWrite))
            using (var sha = SHA256.Create())
            {
                output.Position = 32;
                using (var writer = new StreamWriter(output, new UTF8Encoding(false), 32768, true))
                {
                    writer.Write("{\"format\":" + format + ",\"cursor\":" + cursor + ",\"view\":");
                    writer.Write(Json.Write(view));
                    WriteArray(writer, "packedStates", states,true);
                    WriteArray(writer, "packedPoints", points,true);
                    WriteArray(writer, "images", images);
                    WriteArray(writer, "documents", documents);
                    writer.Write('}');
                }
                if (output.Length > MaxBody + 32) throw TooLarge();
                output.Position = 32;
                var hash = sha.ComputeHash(output);
                output.Position = 0;
                output.Write(hash, 0, hash.Length);
                output.Flush(true);
            }
        }

        public void Export(string path, bool newFileOnly = false)
        {
            Validate();
            var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                WriteChecked(temp);
                Read(temp);
                if (!newFileOnly && File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        public static Archive Read(string path)
        {
            object fields;
            var serializer = new JavaScriptSerializer { MaxJsonLength = MaxBody };
            using (var input = File.OpenRead(path))
            using (var sha = SHA256.Create())
            {
                if (input.Length > MaxBody + 32) throw TooLarge();
                var hash = new byte[32];
                if (input.Read(hash, 0, 32) != 32 || !hash.SequenceEqual(sha.ComputeHash(input)))
                    throw new InvalidDataException("文件不完整或格式不符。原世界未修改。");
                input.Position = 32;
                using (var reader = new StreamReader(input, new UTF8Encoding(false, true), false))
                    fields = Json.Decode(() => serializer.DeserializeObject(reader.ReadToEnd()));
            }
            var header=fields as System.Collections.Generic.IDictionary<string,object>;
            object raw;
            if (header==null || !header.TryGetValue("format",out raw) || !(raw is int))
                throw new InvalidDataException("备份格式标识无效，原文件未改动。");
            var version=(int)raw;
            if (version < 1 || version > WorldStore.Format)
                throw new InvalidDataException("备份格式未知或更新，请升级 SWT 后打开。");
            var result = version == 1 ? Json.Decode(() => serializer.ConvertToType<LegacyArchive>(fields)).Convert()
                : Json.Decode(() => serializer.ConvertToType<Archive>(fields));
            if (version >= 14)
            {
                if (result.states != null || result.points != null ||
                    result.packedStates == null || result.packedPoints == null)
                    throw new InvalidDataException("压缩历史快照结构无效。");
                var decoder = new Snapshots();
                result.states = result.packedStates.Select(decoder.Read<Graph>).ToArray();
                result.points = result.packedPoints.Select(decoder.Read<PointRecord>).ToArray();
                result.packedStates = result.packedPoints = null;
            }
            else if (result.packedStates != null || result.packedPoints != null)
                throw new InvalidDataException("旧版备份包含不匹配的快照格式。");
            if (version < 13)
            {
                if (result.states != null) foreach (var graph in result.states) BranchInfo.Normalize(graph);
                if (result.points != null)
                    foreach (var point in result.points) if (point != null) BranchInfo.Normalize(point.graph);
            }
            result.format = WorldStore.Format;
            result.Validate();
            return result;
        }
    }

    sealed partial class WorldStore
    {
        bool NeedsPoint(string id)
        {
            return db.Sql(@"SELECT id FROM worlds WHERE id=? AND edits>0
                AND (edits>=20 OR saved <= CAST(? AS INTEGER))", id, Now - 300000).Count > 0;
        }

        void SavePoint(World world, string reason)
        {
            string label = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " · " + reason;
            db.Sql("INSERT INTO points(id,label,state,view) VALUES(?,?,?,?)",
                world.id, label, Snapshots.Pack(world.graph), Json.Write(world.view));
            db.Sql("UPDATE worlds SET saved=?, edits=0 WHERE id=?", Now, world.id);
        }

        public bool Checkpoint(string id, int rev, bool manual)
        {
            if (!manual && !NeedsPoint(id)) return false;
            return db.Atomic(() => {
                SavePoint(Current(id, rev), manual ? "手动保存" : "自动保存");
                return true;
            });
        }

        public object Points(string id)
        {
            return db.Sql("SELECT seq,label FROM points WHERE id=? ORDER BY seq DESC", id)
                .Select(row => new { seq = row[0], label = row[1] }).ToArray();
        }

        public World FromPoint(string id, string seq)
        {
            var row = db.Sql("SELECT state,view FROM points WHERE id=? AND seq=?", id, seq).Single();
            var graph = Snapshots.GraphAt(row[0]);
            graph.name = CopyName(graph.name);
            return Restore(new Archive {
                format = Format, states = new [] { graph }, view = Json.Read<Camera>(row[1]),
                images = CollectImages(id, new[] { graph }), documents = CollectSources(id, new[] { graph }),
                points = new PointRecord[0]
            });
        }

        public static string CopyName(string name)
        {
            return (name.Length > 92 ? name.Substring(0, 92) : name) + " · 恢复副本";
        }

        // Estimate before materializing every state. Stored assets may include unused historical versions.
        long StoredBytes(string id, string table, string field, ref long expanded)
        {
            long total = 0;
            foreach (var row in db.Sql("SELECT rowid FROM " + table + " WHERE id=?", id))
            {
                var data = db.Sql("SELECT " + field + " FROM " + table + " WHERE rowid=?", row[0]).Single()[0];
                if (field == "state") expanded += Snapshots.ExpandedBytes(data);
                total += Encoding.UTF8.GetByteCount(field == "state" ? Json.Write(data) : data);
            }
            return total;
        }

        public long BackupEstimate(string id, out long expanded)
        {
            expanded = 0;
            var images = db.Sql("SELECT IFNULL(SUM(length(original)),0) FROM images WHERE id=?",id);
            return StoredBytes(id,"timeline","state",ref expanded) + StoredBytes(id,"points","state",ref expanded)
                + StoredBytes(id,"sources","data",ref expanded) + long.Parse(images.Single()[0]);
        }

        public Archive Backup(string id, bool currentOnly = false)
        {
            var world = Open(id);
            if (currentOnly)
            {
                var current = new[] {world.graph};
                return new Archive {
                    format = Format, cursor = 0, view = world.view, states = current, points = new PointRecord[0],
                    images = CollectImages(id,current), documents = CollectSources(id,current)
                };
            }
            var archive = HistoryOf(world);
            var graphs = archive.states.Concat(archive.points.Select(p => p.graph));
            archive.images = CollectImages(id, graphs);
            archive.documents = CollectSources(id, graphs);
            return archive;
        }

        Archive HistoryOf(World world)
        {
            var id=world.id;
            var decoder = new Snapshots();
            return new Archive {
                format = Format, cursor = world.cursor, view = world.view,
                states = db.Sql("SELECT state FROM timeline WHERE id=? ORDER BY pos", id)
                    .Select(row => decoder.Read<Graph>(row[0])).ToArray(),
                points = db.Sql("SELECT label,state,view FROM points WHERE id=? ORDER BY seq", id)
                    .Select(row => new PointRecord {
                        label = row[0], graph = decoder.Read<Graph>(row[1]), view = Json.Read<Camera>(row[2])
                    }).ToArray()
            };
        }

        public World Restore(Archive data)
        {
            return RestoreChecked(data,null);
        }

        World RestoreChecked(Archive data,Action verify,bool readBack=false,Action<string> register=null)
        {
            if (data == null) throw new InvalidDataException("备份缺失。");
            data.Validate();
            var id = Guid.NewGuid().ToString();
            return db.Atomic(() => {
                if (verify!=null) verify();
                db.Sql("INSERT INTO worlds VALUES(?,1,?,?,0,?,?,?,0)",
                    id, data.cursor, data.states.Length - 1, Json.Write(data.view), Now, Now);
                for (int i = 0; i < data.states.Length; i++)
                    db.Sql("INSERT INTO timeline VALUES(?,?,?)", id, i, Snapshots.Pack(data.states[i]));
                foreach (var p in data.points)
                    db.Sql("INSERT INTO points(id,label,state,view) VALUES(?,?,?,?)",
                        id, p.label, Snapshots.Pack(p.graph), Json.Write(p.view));
                foreach (var image in data.images) SaveImage(id, image, null);
                foreach (var asset in data.documents)
                    db.Sql("INSERT INTO sources VALUES(?,?,?)", id, asset.key, Json.Write(asset));
                Project(id, data.states[data.cursor]);
                if (register!=null) register(id);
                if (readBack) Backup(id).Validate();
                return Open(id);
            });
        }
    }
}

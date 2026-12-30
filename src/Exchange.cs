// One current world snapshot, packaged for personal transfer. No camera drafts, queue or assistant sessions.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace Swt
{
    public sealed class ExchangePacket
    {
        public string format,source;
        public object formatVersion,schema,revision;
        public Graph world;
        public ImageAsset[] images;
        public SourceAsset[] documents;
        public string digest;

        internal Archive AsArchive()
        {
            if (format!="swt-world-exchange" || !Object.Equals(formatVersion,1) ||
                (!Object.Equals(schema,WorldStore.Format) && !Object.Equals(schema,22) && !Object.Equals(schema,21)) || !(revision is int) || (int)revision<1 ||
                !CreativeWork.ValidId(source) || world==null || images==null || documents==null)
                throw new InvalidDataException("交换文件格式、版本或来源无效，请使用兼容的 SWT。");
            if (Object.Equals(schema,21) && Json.Write(world.studio)!=Json.Write(new Studio()))
                throw new InvalidDataException("旧版交换文件不能携带新版工作台数据。");
            var data=new Archive {format=WorldStore.Format,view=new Camera(),states=new[]{world},
                points=new PointRecord[0],images=images,documents=documents};
            data.Validate();
            if ((int)schema<23 && world.maps.Any(m=>m.parent!=null || m.region!=null))
                throw new InvalidDataException("旧格式不能带入地图层级。");
            if (world.candidates.Length!=0) throw new InvalidDataException("交换文件不能带入未审核候选。");
            return data;
        }

        // Sort object keys only. Preserve array order, numeric types and every text value.
        static object Ordered(object raw)
        {
            var map=raw as Dictionary<string,object>;
            if (map!=null)
            {
                var ordered=new SortedDictionary<string,object>(StringComparer.Ordinal);
                foreach (var kv in map) ordered.Add(kv.Key,Ordered(kv.Value));
                return ordered;
            }
            var array=raw as object[];
            return array==null ? raw : array.Select(Ordered).ToArray();
        }

        internal string Fingerprint()
        {
            var raw=Json.Write(new {format,formatVersion,schema,source,revision,world,images,documents});
            var reader=new JavaScriptSerializer {MaxJsonLength=64000000};
            var body=(Dictionary<string,object>)reader.DeserializeObject(raw);
            // v21 did not serialize Studio. Reproduce its original digest without dropping new data.
            var graph=(Dictionary<string,object>)body["world"];
            if (Object.Equals(schema,21)) graph.Remove("studio");
            if ((int)schema<23)
                foreach (Dictionary<string,object> entry in (object[])graph["maps"])
                {
                    entry.Remove("parent");
                    entry.Remove("region");
                }
            return ImageAsset.Digest(Encoding.UTF8.GetBytes(Json.Write(Ordered(body))));
        }

        internal static ExchangePacket Read(string path)
        {
            if (!String.Equals(Path.GetExtension(path),".json",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请选择 SWT 的 .json 世界交换文件。");
            using (var input=File.OpenRead(path))
            {
                if (input.Length>64000000) throw new InvalidDataException("JSON 文件超过 64 MB，请使用完整备份。");
                using (var reader=new StreamReader(input,new UTF8Encoding(false,true),false))
                {
                    var packet=Json.Read<ExchangePacket>(reader.ReadToEnd().TrimStart('\uFEFF'));
                    packet.AsArchive();
                    if (packet.digest!=packet.Fingerprint()) throw new InvalidDataException("内容与交换清单不符，请重新导出。");
                    return packet;
                }
            }
        }

        internal void Write(string path)
        {
            if (!String.Equals(Path.GetExtension(path),".json",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请使用 .json 扩展名。");
            var temp=path+"."+Guid.NewGuid().ToString("N")+".json";
            try
            {
                var bytes=Encoding.UTF8.GetBytes(Json.Write(this));
                if (bytes.Length>64000000) throw new InvalidDataException("交换文件超过 64 MB，请改用完整备份。");
                using (var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write))
                {
                    stream.Write(bytes,0,bytes.Length);
                    stream.Flush(true);
                }
                Read(temp);
                if (File.Exists(path)) File.Replace(temp,path,null);
                else File.Move(temp,path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        internal object Summary(string existing)
        {
            return new {source,revision,digest,world.name,existing,nodes=world.nodes.Length,links=world.links.Length,
                works=world.works.Length,maps=world.maps.Length,claims=world.claims.Length,
                images=images.Length,documents=documents.Length,recycled=world.bin.nodes.Length};
        }
    }

    sealed partial class WorldStore
    {
        internal ExchangePacket ExportExchange(string id,int revision)
        {
            var w=Current(id,revision);
            if (w.archived) throw new InvalidDataException("请先恢复已归档的世界。");
            w.graph.candidates=new Candidate[0];
            var graphs=new[]{w.graph};
            var packet=new ExchangePacket {format="swt-world-exchange",formatVersion=1,schema=Format,
                source=w.id,revision=w.revision,world=w.graph,
                images=CollectImages(id,graphs).OrderBy(x=>x.hash,StringComparer.Ordinal).ToArray(),
                documents=CollectSources(id,graphs).OrderBy(x=>x.key,StringComparer.Ordinal).ToArray()};
            packet.AsArchive();
            packet.digest=packet.Fingerprint();
            return packet;
        }

        string ExistingExchange(ExchangePacket packet)
        {
            var same=db.Sql("SELECT id FROM worlds WHERE id=? AND rev=?",packet.source,packet.revision);
            if (same.Count!=0)
            {
                var original=ExportExchange(packet.source,(int)packet.revision);
                original.schema=packet.schema;
                original.AsArchive();
                if (original.Fingerprint()!=packet.digest)
                    throw new InvalidDataException("本机原世界与交换文件的同一修订内容不同。已保留本机版本。");
                return packet.source;
            }
            if (db.Sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exchange_receipts'").Count==0)
                return null;
            var row=db.Sql("SELECT local,digest FROM exchange_receipts WHERE source=? AND revision=?",
                packet.source,packet.revision).SingleOrDefault();
            if (row==null) return null;
            if (row[1]!=packet.digest) throw new InvalidDataException("同一来源与修订已有不同内容。未覆盖已导入的世界。");
            if (Open(row[0]).archived) throw new InvalidDataException("此版本已导入并归档，请从「已归档」恢复。");
            return row[0];
        }

        public object ImportExchange(string path,string expected)
        {
            var packet=ExchangePacket.Read(path);
            var existing=ExistingExchange(packet);
            if (expected==null) return packet.Summary(existing);
            if (packet.digest!=expected) throw new InvalidDataException("预览后文件已变化，请重新选择并核对。");
            if (existing!=null) return new {duplicate=true,world=Open(existing)};
            var world=RestoreChecked(packet.AsArchive(),null,true,id=>{
                db.Sql(@"CREATE TABLE IF NOT EXISTS exchange_receipts(
                    source TEXT NOT NULL, revision INTEGER NOT NULL, digest TEXT NOT NULL,
                    local TEXT NOT NULL UNIQUE, PRIMARY KEY(source,revision))");
                db.Sql("INSERT INTO exchange_receipts(source,revision,digest,local) VALUES(?,?,?,?)",
                    packet.source,packet.revision,packet.digest,id);
            });
            return new {duplicate=false,world};
        }

        public object ExchangeSource(string id)
        {
            if (db.Sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exchange_receipts'").Count==0)
                return null;
            var row=db.Sql("SELECT source,revision FROM exchange_receipts WHERE local=?",id).SingleOrDefault();
            return row==null ? null : new {source=row[0],revision=int.Parse(row[1])};
        }
    }
}

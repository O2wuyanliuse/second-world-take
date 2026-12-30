// The local queue is attached on demand. Published rows and their receipts commit together.
// Queue bytes never enter an archive until the author saves the corresponding sources.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public class ImportItem
    {
        public SourceRef source;
        public string task, state, attempt, hash, reason, encoding;
        public int blocks, pages;
    }

    sealed partial class WorldStore
    {
        readonly string queuePath;
        bool attached;

        void AttachQueue()
        {
            if (attached) return;
            db.Sql("ATTACH DATABASE ? AS staging",queuePath);
            try
            {
                var version = db.Sql("PRAGMA staging.user_version")[0][0];
                if (version == "0") db.Atomic(() => {
                    db.Sql(@"CREATE TABLE staging.queue(world TEXT, item TEXT, meta TEXT NOT NULL,
                        raw TEXT, result TEXT, PRIMARY KEY(world,item))");
                    db.Sql("PRAGMA staging.user_version=1");
                    return true;
                });
                else if (version != "1") throw new InvalidDataException("导入任务版本不支持，请使用更新的 SWT。");
                attached = true;
            }
            catch { db.Sql("DETACH DATABASE staging"); throw; }
        }

        public ImportItem[] Queue(string id)
        {
            if (!attached && !File.Exists(queuePath)) return new ImportItem[0];
            AttachQueue();
            return db.Sql("SELECT meta FROM staging.queue WHERE world=? ORDER BY rowid",id)
                .Select(row => Json.Read<ImportItem>(row[0])).ToArray();
        }

        public ImportItem[] StartQueue(string id, SourceRef[] refs)
        {
            AttachQueue();
            if (refs == null || refs.Length == 0 || refs.Length > 500)
                throw new InvalidDataException("每批请选择 1 至 500 份资料。");
            return db.Atomic(() => {
                if (Open(id).archived || Queue(id).Length != 0)
                    throw new InvalidDataException("请先恢复世界或完成现有导入任务。");
                var task = Guid.NewGuid().ToString();
                foreach (var source in refs)
                {
                    if (source == null) throw new InvalidDataException("导入清单缺少资料。");
                    source.id = Guid.NewGuid().ToString();
                    source.key = "pending";
                    source.Validate();
                    var row = new ImportItem { source = source, task = task, state = "missing", reason = "" };
                    db.Sql("INSERT INTO staging.queue(world,item,meta) VALUES(?,?,?)",id,source.id,Json.Write(row));
                }
                return Queue(id);
            });
        }

        ImportItem Item(string id, string item)
        {
            AttachQueue();
            var row = db.Sql("SELECT meta FROM staging.queue WHERE world=? AND item=?",id,item).SingleOrDefault();
            if (row == null) throw new InvalidDataException("此导入项已失效，请重新打开资料库。");
            return Json.Read<ImportItem>(row[0]);
        }

        public ImportItem StageFile(string id, string item, string content, string encoding, string error)
        {
            var row = Item(id,item);
            if (row.state == "published" || row.state == "skipped")
                throw new InvalidDataException("该项已经处理。");
            if (!String.IsNullOrEmpty(error))
            {
                if (row.state != "missing") throw new InvalidDataException("原快照保留，请重新选择文件。");
                row.reason = error;
                db.Sql("UPDATE staging.queue SET meta=? WHERE world=? AND item=?",Json.Write(row),id,item);
                return row;
            }
            if (content != null)
            {
                if (content.Length > 16777216) throw new InvalidDataException("单份资料最多 12 MiB。");
                row.hash = ImageAsset.Digest(Json.DecodeBytes(content,"暂存资料"));
            }
            else if (String.IsNullOrEmpty(row.hash)) throw new InvalidDataException("请补选原文件。");
            row.state = "pending";
            row.attempt = Guid.NewGuid().ToString();
            row.encoding = encoding;
            row.reason = "";
            row.source.key = "pending";
            row.pages = row.blocks = 0;
            db.Sql(@"UPDATE staging.queue SET meta=?,raw=CASE WHEN ?='1' THEN ? ELSE raw END,
                result=NULL WHERE world=? AND item=?",Json.Write(row),content == null ? 0 : 1,content,id,item);
            return row;
        }

        public string QueuedBytes(string id, string item)
        {
            var row = Item(id,item);
            if (row.state != "pending") throw new InvalidDataException("不是待处理的文件。");
            return db.Sql("SELECT raw FROM staging.queue WHERE world=? AND item=?",id,item).Single()[0];
        }

        public ImportItem FinishFile(string id, string item, string attempt, SourceAsset asset, string error)
        {
            var row = Item(id,item);
            if (row.state != "pending" || row.attempt != attempt)
                throw new InvalidDataException("该次处理已结束或文件已更换。");
            string result = "";
            if (asset == null)
            {
                row.state = "failed";
                row.reason = String.IsNullOrWhiteSpace(error) ? "未能读取文件。" : error;
            }
            else
            {
                asset.Validate();
                if (row.hash != asset.hash) throw new InvalidDataException("文件已变更，请核对后重试。");
                row.source.key = asset.key;
                row.encoding = asset.encoding;
                row.pages = asset.blocks.Count(b => b.kind == "待提取");
                row.blocks = asset.blocks.Length - row.pages;
                row.state = "ready";
                if (asset.blocks.Any(b => b.text.Contains("\ufffd"))) row.reason = "请核对编码";
                result = Json.Write(asset);
            }
            db.Sql("UPDATE staging.queue SET meta=?,result=? WHERE world=? AND item=?",
                Json.Write(row),result,id,item);
            return row;
        }

        public SourceAsset PreviewFile(string id,string item)
        {
            var row = Item(id,item);
            if (row.state == "published" || row.state == "skipped") return Source(id,row.source.key);
            if (row.state != "ready") throw new InvalidDataException("该文件还未完成解析。");
            var data = db.Sql("SELECT result FROM staging.queue WHERE world=? AND item=?",id,item).Single()[0];
            var asset = Json.Read<SourceAsset>(data);
            asset.Validate();
            if (asset.key != row.source.key) throw new InvalidDataException("暂存版本不符。");
            return asset;
        }

        Graph PublishQueue(World world,string task)
        {
            var rows = Queue(world.id).Where(r => r.task == task && r.state == "ready").ToArray();
            if (rows.Length == 0) throw new InvalidDataException("没有待保存的完成项。");
            var graph = Json.Read<Graph>(Json.Write(world.graph));
            var refs = graph.sources.ToList();
            var seen = new HashSet<string>(refs.Select(s => s.key + "/" + s.path),StringComparer.OrdinalIgnoreCase);
            foreach (var row in rows)
            {
                var source = row.source;
                if (seen.Add(source.key + "/" + source.path))
                {
                    db.Sql(@"INSERT OR IGNORE INTO sources(id,ref,data)
                        SELECT world,?,result FROM staging.queue WHERE world=? AND item=?",
                        source.key,world.id,source.id);
                    refs.Add(source);
                    row.state = "published";
                }
                else row.state = "skipped";
                db.Sql("UPDATE staging.queue SET meta=?,raw=NULL,result=NULL WHERE world=? AND item=?",
                    Json.Write(row),world.id,source.id);
            }
            if (refs.Count == graph.sources.Length) return null;
            graph.sources = refs.ToArray();
            graph.Validate();
            return graph;
        }

        public bool ClearQueue(string id,string task)
        {
            var rows = Queue(id);
            if (!rows.Any() || rows.Any(r => r.task != task))
                throw new InvalidDataException("导入任务已变化，请重新打开。");
            db.Sql("DELETE FROM staging.queue WHERE world=?",id);
            return true;
        }
    }
}

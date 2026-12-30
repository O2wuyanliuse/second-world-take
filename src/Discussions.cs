// Discussions live in a sidecar database attached on demand. They never enter the world
// graph or a .swt archive, so an old program can still open the world without them.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public class DiscussionMessage
    {
        public string id, role, text, at, batch, node;

        public void Validate()
        {
            Guid parsed;
            if (id == null || !Guid.TryParseExact(id, "D", out parsed))
                throw new InvalidDataException("讨论消息标识无效。");
            if (role != "作者" && role != "助手")
                throw new InvalidDataException("讨论消息角色无效。");
            if (String.IsNullOrWhiteSpace(text) || text.Length > 20000)
                throw new InvalidDataException("讨论消息需要 1 到 20000 个字符。");
            if (new[] { at, batch, node }.Any(s => s == null || s.Length > 160))
                throw new InvalidDataException("讨论消息时间、批次或节点标识无效。");
        }
    }

    sealed partial class WorldStore
    {
        readonly string discussPath;
        bool discussAttached;

        void AttachDiscussions()
        {
            if (discussAttached) return;
            db.Sql("ATTACH DATABASE ? AS discuss", discussPath);
            try
            {
                var version = db.Sql("PRAGMA discuss.user_version")[0][0];
                if (version == "0") db.Atomic(() => {
                    db.Sql(@"CREATE TABLE discuss.messages(world TEXT, item TEXT, meta TEXT NOT NULL,
                        PRIMARY KEY(world,item))");
                    db.Sql("PRAGMA discuss.user_version=1");
                    return true;
                });
                else if (version != "1") throw new InvalidDataException("讨论记录版本不支持，请使用更新的 SWT。");
                db.Sql("CREATE TABLE IF NOT EXISTS discuss.review(world TEXT PRIMARY KEY, state TEXT NOT NULL)");
                discussAttached = true;
            }
            catch { db.Sql("DETACH DATABASE discuss"); throw; }
        }

        // Reading never creates the sidecar. A world without discussions simply has none.
        public DiscussionMessage[] Discussions(string id)
        {
            if (!discussAttached && !File.Exists(discussPath)) return new DiscussionMessage[0];
            AttachDiscussions();
            return db.Sql("SELECT meta FROM discuss.messages WHERE world=? ORDER BY rowid", id)
                .Select(row => Json.Read<DiscussionMessage>(row[0])).ToArray();
        }

        // Keep review progress local. A missing sidecar or legacy history has no queue yet.
        public string DiscussionReview(string id)
        {
            if (!discussAttached && !File.Exists(discussPath)) return null;
            AttachDiscussions();
            var row = db.Sql("SELECT state FROM discuss.review WHERE world=?", id).SingleOrDefault();
            return row == null ? null : row[0];
        }

        void WriteReview(string id, string state)
        {
            if (String.IsNullOrEmpty(state) || state.Length > 12000000)
                throw new InvalidDataException("讨论进度为空或过大，请先处理已有提案。");
            var data = Json.Read<Dictionary<string,object>>(state);
            if (data == null || !data.ContainsKey("version") || Convert.ToString(data["version"]) != "1"
                || !data.ContainsKey("world") || Convert.ToString(data["world"]) != id || !data.ContainsKey("proposals"))
                throw new InvalidDataException("讨论进度与世界不匹配。");
            db.Sql("INSERT OR REPLACE INTO discuss.review(world,state) VALUES(?,?)", id, state);
        }

        public bool SaveReview(string id, int revision, string state)
        {
            AttachDiscussions();
            return db.Atomic(() => {
                if (Current(id,revision).archived) throw new InvalidDataException("世界已归档。");
                WriteReview(id,state);
                return true;
            });
        }

        public DiscussionMessage[] AddDiscussion(string id, DiscussionMessage message, string review = null, int revision = 0)
        {
            AttachDiscussions();
            if (message == null) throw new InvalidDataException("缺少讨论消息。");
            message.Validate();
            return db.Atomic(() => {
                if (Open(id).archived) throw new InvalidDataException("世界已归档，不能追加讨论。");
                // 上限按条数查，不反序列化整段讨论，否则逐条追加会退化成平方开销。
                var count = db.Sql("SELECT COUNT(*) FROM discuss.messages WHERE world=?", id)[0][0];
                if (count == "200") throw new InvalidDataException("本世界讨论已达 200 条上限。");
                if (db.Sql("SELECT 1 FROM discuss.messages WHERE world=? AND item=?", id, message.id).Count > 0)
                    throw new InvalidDataException("这条讨论消息已经存在。");
                db.Sql("INSERT INTO discuss.messages(world,item,meta) VALUES(?,?,?)", id, message.id, Json.Write(message));
                if (review != null) {
                    Current(id,revision);
                    WriteReview(id,review);
                }
                return Discussions(id);
            });
        }

        // Clearing is per world and never touches the world itself.
        public DiscussionMessage[] ClearDiscussions(string id)
        {
            AttachDiscussions();
            return db.Atomic(() => {
                db.Sql("DELETE FROM discuss.messages WHERE world=?", id);
                db.Sql("DELETE FROM discuss.review WHERE world=?", id);
                return Discussions(id);
            });
        }
    }
}

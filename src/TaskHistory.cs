// Status receipts stay in the local discussion database. No prompts, answers, permissions,
// credentials or external session handles are needed to reopen a receipt.
using System;
using System.IO;
using System.Linq;

namespace Swt
{
    sealed class RunStatus
    {
        public string state, failure, stop;
        public bool submitted, requested, cancelSent, confirmed;
    }

    sealed partial class WorldStore
    {
        void TaskTables()
        {
            db.Sql(@"CREATE TABLE IF NOT EXISTS discuss.agent_jobs(
                world TEXT, node TEXT, ticket TEXT, kind TEXT, revision INTEGER, updated INTEGER, data TEXT,
                PRIMARY KEY(world,node,ticket))");
            db.Sql(@"CREATE TABLE IF NOT EXISTS discuss.agent_questions(
                world TEXT, node TEXT, question TEXT NOT NULL, PRIMARY KEY(world,node))");
        }

        void TrackRun(AcpRun run,World w,string node,string ticket,string kind)
        {
            if (run.Tracked) return;
            DshTable();
            var id=w.id;
            var revision=w.revision;
            run.Track(data=>db.Sql("INSERT OR REPLACE INTO discuss.agent_jobs VALUES(?,?,?,?,?,?,?)",
                id,node,ticket,kind,revision,Now,data));
        }

        object LocalTasks(World w,Node n,DshInput input)
        {
            DshTable();
            if (input.action=="saveQuestion")
            {
                if (!input.confirmed || String.IsNullOrWhiteSpace(input.question) || input.question.Length>12000)
                    throw new InvalidDataException("请填写 1 到 12000 字的问题。");
                db.Sql("INSERT OR REPLACE INTO discuss.agent_questions VALUES(?,?,?)",w.id,n.id,input.question);
            }
            if (input.action=="deleteQuestion")
            {
                if (!input.confirmed) throw new InvalidDataException("请先确认删除。");
                db.Sql("DELETE FROM discuss.agent_questions WHERE world=? AND node=?",w.id,n.id);
            }
            var draft=db.Sql("SELECT question FROM discuss.agent_questions WHERE world=? AND node=?",w.id,n.id)
                .Select(r=>r[0]).SingleOrDefault();
            var jobs=db.Sql(@"SELECT ticket,kind,revision,updated,data FROM discuss.agent_jobs
                WHERE world=? AND node=? ORDER BY updated DESC,rowid DESC LIMIT 30",w.id,n.id)
                .Select(r=>new {ticket=r[0],kind=r[1],revision=r[2],updated=Int64.Parse(r[3]),
                    status=Json.Read<RunStatus>(r[4])}).ToArray();
            return new {draft,jobs};
        }

        object SavedRun(World w,string node,string ticket)
        {
            var row=db.Sql(@"SELECT data,revision FROM discuss.agent_jobs
                WHERE world=? AND node=? AND ticket=? AND kind='direct'",w.id,node,ticket).SingleOrDefault();
            if (row==null) throw new InvalidDataException("找不到这次任务，请查看原节点的本机记录。");
            var last=Json.Read<RunStatus>(row[0]);
            var state=last.state=="cancelled" || last.state=="failed" ? last.state : "unknown";
            return new {state,ticket,node,revision=Int32.Parse(row[1]),failure=state=="unknown"?"interrupted":last.failure,
                answer="",deferred=true,receipt=last};
        }
    }
}

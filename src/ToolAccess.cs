// T26. Only host commands can grant access and accept a proposal.
// Simulated and DSH tools see projections of one revision and have no graph mutation entry.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class ToolCall
    {
        public string action, client, stamp, node, query, title, text, ticket, modelKey, proposalId;
        public string[] ids;
        public bool body, confirmed, follow, resources, large;
    }

    sealed partial class ToolService
    {
        AssistantGrant grant;
        int revision;
        long expires;
        bool enabled;
        Candidate pending;
        string pendingKey;

        public void Revoke()
        {
            if (round!=null) round.Dispose();
            round=null;
            grant=null;
            enabled=false;
            pending=null;
            pendingKey=null;
        }

        public void Invalidate(string world)
        {
            if (grant!=null && grant.world==world) Revoke();
        }

        public bool End(string world,ToolCall call)
        {
            if (grant==null || call==null || world!=grant.world ||
                call.client!=grant.client || call.stamp!=grant.stamp) return false;
            Revoke();
            return true;
        }

        public object Prepare(World w,ToolCall call)
        {
            if (call==null || call.ids==null || call.ids.Length<1 || call.ids.Length>12 ||
                call.ids.Distinct().Count()!=call.ids.Length)
                throw new InvalidDataException("请选择 1 到 12 个不同节点。");
            var scope=new AssistantGrant {
                world=w.id,client=call.client,stamp=Guid.NewGuid().ToString(),scope="selected",
                name="单次工具演练",allowed=call.ids.ToArray(),excluded=new string[0],
                body=call.body,warn=4000,limit=48000
            };
            scope.Validate(true);
            var visible=scope.Visible(w).ToArray();
            if (visible.Length!=scope.allowed.Length)
                throw new InvalidDataException("所选节点不属于当前世界，或已被移除。");
            var nodes=visible.Select(n=>Project(n,scope.body)).ToArray();
            var links=Relations(w.graph,new HashSet<string>(scope.allowed));
            int size=Json.Write(new {nodes,links}).Length;
            if (size>scope.limit)
                throw new InvalidDataException("本次材料过长，请减少节点或取消正文。");
            Revoke();
            grant=scope;
            revision=w.revision;
            projectionSize=size;
            expires=WorldStore.Now+300000;
            return new {scope.stamp,nodes,links};
        }

        void Check(World w,ToolCall call,bool requireEnabled=true)
        {
            if (grant==null || call==null || w.archived || w.id!=grant.world || call.client!=grant.client ||
                call.stamp!=grant.stamp || WorldStore.Now>=expires || (requireEnabled && !enabled))
                throw new InvalidDataException("本次工具授权无效或已结束，请重新选择范围。");
            if (w.revision!=revision)
                throw new InvalidDataException("世界已经修改，请重新核对授权和候选。");
        }

        public object Authorize(World w,ToolCall call)
        {
            Check(w,call,false);
            if (grant.client=="dsh-tools" || enabled || !call.confirmed) throw new InvalidDataException("请先确认授权预览。");
            enabled=true;
            return true;
        }

        static object Project(Node n,bool body)
        {
            return new {n.id,n.title,n.kind,body=body?n.body:""};
        }

        static object[] Relations(Graph graph,HashSet<string> ids)
        {
            return graph.links.Where(l=>ids.Contains(l.from) && ids.Contains(l.to))
                .Select(l=>(object)new {l.id,l.from,l.to,l.label,l.period}).ToArray();
        }

        public object Execute(World w,ToolCall call)
        {
            Check(w,call);
            if (grant.client=="dsh-tools") throw new InvalidDataException("请通过已授权的工具会话调用。");
            if (call.ids!=null || call.body || call.confirmed)
                throw new InvalidDataException("工具不能变更授权范围或代替作者确认。");
            var visible=grant.Visible(w).ToArray();
            var node=visible.SingleOrDefault(n=>n.id==call.node);
            switch (call.action)
            {
                case "readNodes":
                    var q=(call.query??"").Trim();
                    if (q.Length>100) throw new InvalidDataException("搜索词过长。");
                    return visible.Where(n=>n.title.IndexOf(q,StringComparison.OrdinalIgnoreCase)>=0)
                        .Select(n=>Project(n,grant.body)).ToArray();
                case "readRelations": return Relations(w.graph,new HashSet<string>(visible.Select(n=>n.id)));
                case "readNode":
                    if (node!=null) return Project(node,grant.body);
                    break;
                case "submitCandidate":
                    if (node!=null) return Stage(node,call);
                    break;
                case "proposeEdit": throw new InvalidDataException("工具只能提交候选，不能直接修改正式世界。");
                default: throw new InvalidDataException("工具操作未获授权。");
            }
            throw new InvalidDataException("节点不在工具授权范围内。");
        }

        object Stage(Node target,ToolCall call)
        {
            if (call.proposalId!=null && (String.IsNullOrWhiteSpace(call.proposalId) || call.proposalId.Length>128))
                throw new InvalidDataException("候选编号无效。");
            if (pending!=null)
            {
                if (pendingKey==call.proposalId && pending.title==call.title && pending.text==call.text &&
                    pending.refs[0]=="n:"+target.id)
                    return new {ticket=pending.id,pending.title,pending.text,node=target.id};
                throw new InvalidDataException("本轮已经收到其他候选，未替换原建议。");
            }
            var label=grant.client=="dsh-tools" ? "DSH 工具协作" : "本地工具演练";
            var c=new Candidate {
                id=Guid.NewGuid().ToString(),batch=label,origin="tool",
                title=call.title,text=call.text,basis=label+" · 来源修订 "+revision,
                refs=new[]{"n:"+target.id}.Concat(grant.allowed.Where(id=>id!=target.id).Select(id=>"n:"+id)).ToArray()
            };
            c.Validate();
            pendingKey=call.proposalId;
            pending=c;
            return new {ticket=c.id,c.title,c.text,node=target.id};
        }

        public Candidate Accept(World w,ToolCall call)
        {
            Check(w,call);
            if (round!=null && !round.Acceptable) throw new InvalidDataException("工具任务尚未完成。");
            if (pending==null || !call.confirmed || pending.id!=call.ticket)
                throw new InvalidDataException("请确认本轮工具提交的候选。");
            return pending;
        }
    }

    sealed partial class WorldStore
    {
        readonly ToolService tools=new ToolService();

        internal object ToolRequest(string op,string id,int expected,ToolCall call,Camera view=null,
            DshHost host=null,bool probe=false)
        {
            if (op=="toolEnd") return tools.End(id,call);
            var w=Current(id,expected);
            if (w.archived) throw new InvalidDataException("请先恢复归档世界。");
            switch (op)
            {
                case "toolPreview": return tools.Prepare(w,call);
                case "toolPlan": return tools.Plan(w,call,host,probe);
                case "toolStart": return tools.Start(w,call,host,(run,node,ticket)=>TrackRun(run,w,node,ticket,"tools"));
                case "toolStatus":
                case "toolCancel": return tools.Poll(w,call,host,op=="toolCancel");
                case "toolAllow": return tools.Authorize(w,call);
                case "tool": return tools.Execute(w,call);
                case "keepTool":
                    var c=tools.Accept(w,call);
                    w.graph.candidates=new[]{c}.Concat(w.graph.candidates).ToArray();
                    var result=Change(w.id,w.revision,w.graph,0,view);
                    tools.Revoke();
                    return result;
                default: throw new InvalidDataException("未知工具请求。");
            }
        }
    }
}

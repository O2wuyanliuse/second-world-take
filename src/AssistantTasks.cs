// All SQLite access stays on the host thread. The ACP worker has no store or bridge.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    sealed partial class WorldStore
    {
        readonly string assistantPath;
        readonly Dictionary<string,AssistantTasks> tasks=new Dictionary<string,AssistantTasks>();

        void ClearTask(string id)
        {
            tools.Invalidate(id);
            AssistantTasks task;
            if (tasks.TryGetValue(id,out task)) task.Dispose();
            tasks.Remove(id);
        }

        public object Assist(string id,int revision,AssistantInput input,Camera view,bool keep)
        {
            if (input==null) throw new InvalidDataException("缺少协作请求。");
            var w=Current(id,revision);
            if (w.archived) throw new InvalidDataException("归档世界不可协作。");
            AssistantTasks task;
            if (!tasks.TryGetValue(id,out task)) tasks[id]=task=new AssistantTasks(assistantPath);
            if (!keep) return task.Execute(w,input);
            var candidate=task.CandidateFor(w,input);
            w.graph.candidates=new[]{candidate}.Concat(w.graph.candidates).ToArray();
            return Change(id,revision,w.graph,0,view);
        }
    }

    sealed class AssistantTasks : IDisposable
    {
        readonly AssistantPolicy access;
        readonly string root;
        AssistantPreview preview;
        AcpRun running;
        long expiry;

        public AssistantTasks(string path)
        {
            access=new AssistantPolicy(path);
            root=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),"assistant-work");
        }

        public void Dispose()
        {
            if (running!=null) running.Dispose();
            running=null;
            preview=null;
        }

        public void Clear(string id)
        {
            if (preview!=null && preview.world==id) Dispose();
        }

        void CheckTicket(World w,AssistantInput a)
        {
            if (preview==null || preview.ticket!=a.ticket || preview.world!=w.id || preview.client!=a.client ||
                preview.stamp!=a.stamp || preview.revision!=w.revision)
                throw new InvalidDataException("任务、授权或世界修订已变化，请重新核对。");
        }

        public object Execute(World w,AssistantInput a)
        {
            if (preview!=null && preview.world==w.id && preview.revision!=w.revision) Clear(w.id);
            if (a.action=="settings")
            {
                var p=access.Read(w.id);
                bool own=preview!=null && preview.world==w.id && running!=null;
                if (own && (p==null || p.stamp!=preview.stamp)) { Clear(w.id); own=false; }
                return new {policy=p,ticket=own?preview.ticket:null, node=own?preview.node:null};
            }
            if (a.action=="grant" || a.action=="revoke")
            {
                if (a.action=="grant" && (a.policy==null || a.policy.client!=a.client || !a.confirmed))
                    throw new InvalidDataException("请明确确认本机授权。");
                if (a.action=="revoke" && access.Read(w.id)==null) return null;
                var saved=access.Replace(w,a.action=="grant"?a.policy:null,a.stamp);
                Clear(w.id);
                return saved;
            }
            if (a.action=="search") return access.Search(w,a);
            var policy=access.Require(w,a);
            if (a.action=="preview")
            {
                if (running!=null) throw new InvalidDataException("请先处理这个世界的上一个模拟任务。");
                preview=new AssistantPreview(w,policy,a);
                expiry=WorldStore.Now+300000;
                return preview;
            }
            CheckTicket(w,a);
            if (a.action=="start") return Start(w,a,policy);
            if (running==null) throw new InvalidDataException("该任务尚未开始。");
            if (a.action=="discard")
            {
                if (!running.Finished) throw new InvalidDataException("请先取消进行中的任务。");
                Clear(w.id);
                return true;
            }
            if (a.action=="cancel") running.Cancel();
            else if (a.action!="status") throw new InvalidDataException("不支持该协作操作。");
            if (a.action=="status" && running.State=="ready")
            {
                ValidatePayload(w,policy);
                running.Release(preview.text);
            }
            return Status();
        }

        void ValidatePayload(World w,AssistantGrant p)
        {
            var keys=p.Visible(w).Select(n=>n.id);
            if (preview.ids.Except(keys).Any() || preview.blocked || preview.chars>p.limit)
                throw new InvalidDataException("材料超出授权或预算，请精简后重新预览。");
        }

        object Start(World w,AssistantInput a,AssistantGrant p)
        {
            if (running!=null) return Status();
            if (WorldStore.Now>expiry) throw new InvalidDataException("预览已过期，请重新生成。");
            ValidatePayload(w,p);
            if (!a.confirmed || (preview.large && !a.acceptLarge))
                throw new InvalidDataException("请先确认发送内容和用量提醒。");
            running=new AcpRun(root);
            return Status();
        }

        object Status()
        {
            var state=running.State;
            return new {preview.ticket,preview.node,preview.revision,preview.client,preview.title,state,
                answer=state=="done" || state=="running" ? running.Answer : ""};
        }

        public Candidate CandidateFor(World w,AssistantInput a)
        {
            var p=access.Require(w,a);
            CheckTicket(w,a);
            ValidatePayload(w,p);
            if (!a.confirmed || running==null || running.State!="done" || running.Answer.Length>1000)
                throw new InvalidDataException("需要已完成且经核对的回复，候选最多 1000 字符。");
            return new Candidate {id=preview.ticket,batch="本地模拟",origin="manual",title=preview.title,
                text=running.Answer,basis="本地模拟演练，未调用模型。发起修订 "+preview.revision,
                refs=preview.ids.Select(k=>"n:"+k).ToArray()};
        }
    }
}

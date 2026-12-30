// Offline status after a complete store close and reopen. No external account or network.
using System;
using System.IO;
using System.Threading;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt.Tests
{
    static class TaskHistoryTests
    {
        static Map Wait(Func<string,Map> call,string expected)
        {
            for (int i=0;i<240;i++)
            {
                var result=call("status");
                if ((string)result["state"]==expected) return result;
                Thread.Sleep(16);
            }
            throw new Exception("Missing "+expected);
        }

        static void Reopen(string mode)
        {
            var path=Path.Combine("build",Guid.NewGuid()+".sqlite");
            var host=new DshHost("build",true);
            var n=new Node {id=Guid.NewGuid().ToString(),title="灯塔",body="勿附正文",kind="地点"};
            var input=new DshInput {node=n.id,modelKey=host.Models().Default,follow=true,confirmed=true};
            World world=null;
            WorldStore db=null;
            Func<string,Map> call=op=>{
                input.action=op;
                return Json.Read<Map>(Json.Write(db.DshRequest(host,world.id,world.revision,input)));
            };
            bool confirmed=mode=="confirmCancel";
            using (db=new WorldStore(path))
            {
                world=db.Create(new Graph {name="离线任务",nodes=new[]{n},placements=new[]{new Placement {nodeId=n.id}}});
                input.question="仅存本机";
                call("saveQuestion");
                input.question="当前问题";
                var preview=call("preview");
                Check.Equal(preview["text"].ToString().Contains("仅存本机"),false);
                input.ticket=(string)preview["ticket"];
                db.DeliveryPeer(world.id,mode);
                Wait(call,"running");
                if (mode!="interrupt")
                {
                    var result=call("cancel");
                    Check.Equal(((Map)result["receipt"])["requested"],true);
                    Wait(call,confirmed?"cancelled":"unknown");
                }
            }
            using (db=new WorldStore(path))
            {
                var tasks=call("tasks");
                Check.Equal(tasks["draft"],"仅存本机");
                var encoded=Json.Write(tasks["jobs"]);
                Check.Equal(encoded.Contains("当前问题") || encoded.Contains("勿附正文") || encoded.Contains("半段"),false);
                var jobs=Json.Read<Map[]>(encoded);
                Check.Equal(jobs.Length,1);
                var saved=(Map)jobs[0]["status"];
                Check.Equal(saved["submitted"],true);
                Check.Equal(saved["requested"],mode!="interrupt");
                Check.Equal(saved["cancelSent"],mode!="interrupt");
                Check.Equal(saved["confirmed"],confirmed);
                var status=call("status");
                Check.Equal(status["state"],confirmed?"cancelled":"unknown");
                Check.Equal(status["answer"],"");
                Check.Throws(()=>call("start"));
                Check.Throws(()=>db.KeepDsh(world.id,world.revision,input,world.view));
                Check.Equal(db.Open(world.id).graph.candidates.Length,0);
                Check.Equal(call("deleteQuestion")["draft"],null);
                Check.Equal(Json.Write(call("tasks")["jobs"]),encoded);
            }
        }

        public static void Run()
        {
            foreach (var mode in new[]{"confirmCancel","loseCancel","interrupt"}) Reopen(mode);
            Console.WriteLine("PASS T29 confirmed/lost cancellation, interrupted process, local draft, no replay on reopen");
        }
    }
}

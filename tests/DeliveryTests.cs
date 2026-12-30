// Offline replay, ambiguous delivery and terminal status across a host restart.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Reflection;
using System.Diagnostics;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt
{
    sealed partial class WorldStore
    {
        // Test assembly only. Replace the simulator with a scripted child before the first poll.
        public void DeliveryPeer(string world,string mode)
        {
            direct[world].run=new AcpRun(HostDirectory,dir=>new ProcessStartInfo(
                Assembly.GetEntryAssembly().Location,"--delivery "+mode) {
                UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=dir,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=Encoding.UTF8
            },null,timeoutMs:3000);
        }
    }
}

namespace Swt.Tests
{
    static class DeliveryTests
    {
        static string Update(string id,int sequence,string text,string turn="t",int request=3)
        {
            return Json.Write(new {jsonrpc="2.0",method="session/update",@params=new {sessionId="s",
                update=new {sessionUpdate="agent_message_chunk",eventId=id,sequence,turnId=turn,
                    bindingId="s",requestId=request,content=new {type="text",text}}}});
        }

        static string Result(int id,object result)
        {
            return Json.Write(new {jsonrpc="2.0",id,result});
        }

        static AcpClient Begin(List<string> lines)
        {
            var client=new AcpClient(lines.Add);
            client.Initialize();
            client.Receive(Result(1,new {protocolVersion=1}),"");
            client.Receive(Result(2,new {sessionId="s"}),"");
            client.Prompt("demo");
            return client;
        }

        static void Events()
        {
            var lines=new List<string>();
            var end=Result(3,new {stopReason="end_turn"});
            var client=Begin(lines);
            client.Receive(Update("b",2,"港"),"");
            Check.Equal(client.Answer,"");
            client.Receive(Update("a",1,"岚"),"");
            client.Receive(Update("a",1,"岚"),"");
            client.Receive(Update("c",3,"港"),"");
            client.Receive(end,"");
            client.Receive(end,"");
            client.Receive(Update("d",4,"迟到"),"");
            Check.Equal(client.State,"done");
            Check.Equal(client.Answer,"岚港港");
            Check.Equal(client.TextUpdates,3);
            Check.Equal(lines.Count(line=>line.Contains("session/prompt")),1);
            foreach (var bad in new[]{Update("b",3,"缺号"),Update("a",1,"冲突"),Update("b",1,"占号"),
                Update("b",2,"混入","other"),Update("b",2,"别的任务","t",4),Update("b",99,"超窗")})
            {
                client=Begin(lines);
                client.Receive(Update("a",1,"未核实"),"");
                client.Receive(bad,"");
                client.Receive(end,"");
                Check.Equal(client.State,"unknown");
                Check.Equal(client.Failure,"unmatched");
                Check.Equal(client.Answer,"");
            }
            client=Begin(lines);
            foreach (var text in new[]{"海","海","潮"})
                client.Receive(Json.Write(new {jsonrpc="2.0",method="session/update",@params=new {sessionId="s",
                    update=new {sessionUpdate="agent_message_chunk",messageId="m",content=new {type="text",text}}}}),"");
            client.Receive(end,"");
            Check.Equal(client.Answer,"海海潮");
        }

        public static void Serve(string mode)
        {
            Console.OutputEncoding=new UTF8Encoding(false);
            Console.ReadLine();
            Console.WriteLine(Result(1,new {protocolVersion=1}));
            Console.ReadLine();
            Console.WriteLine(Result(2,new {sessionId="s"}));
            if (!Console.ReadLine().Contains("session/prompt")) return;
            Console.WriteLine(Update("a",1,"半段"));
            if (mode=="confirmCancel" || mode=="loseCancel" || mode=="interrupt")
            {
                var line=Console.ReadLine();
                if (line==null || !line.Contains("session/cancel")) return;
                if (mode=="confirmCancel") Console.WriteLine(Result(3,new {stopReason="cancelled"}));
                return;
            }
            if (mode=="slow") Thread.Sleep(500);
            if (mode=="disconnect") return;
            if (mode=="timeout") { Console.ReadLine(); return; }
            Console.WriteLine(Update("a",1,"半段"));
            Console.WriteLine(Update("b",2,"回复",mode=="merged" ? "other" : "t"));
            Console.WriteLine(Result(3,new {stopReason="end_turn"}));
        }

        static Map Row(object data) { return Json.Read<Map>(Json.Write(data)); }

        static void Delivery(string mode,string expectedFailure)
        {
            var file=Path.Combine("build",Guid.NewGuid()+".sqlite");
            var host=new DshHost("build",true);
            var n=new Node {id=Guid.NewGuid().ToString(),kind="地点",title="岚港",body=""};
            var a=new DshInput {action="preview",node=n.id,question="虚构提问",modelKey=host.Models().Default,follow=true};
            World w;
            using (var store=new WorldStore(file))
            {
                w=store.Create(new Graph {name="测试",nodes=new[]{n},placements=new[]{new Placement {nodeId=n.id}}});
                Func<Map> call=()=>Row(store.DshRequest(host,w.id,w.revision,a));
                a.ticket=(string)call()["ticket"];
                store.DeliveryPeer(w.id,mode);
                a.action="status";
                var result=call();
                for (int i=0;i<400 && !new[]{"done","unknown","failed"}.Contains((string)result["state"]);i++)
                {
                    Thread.Sleep(20);
                    result=call();
                }
                Check.Equal(result["state"],expectedFailure==null?"done":"unknown");
                Check.Equal(result["failure"],expectedFailure);
                Check.Equal(Json.Write(call()),Json.Write(result));
                a.action="start";
                a.confirmed=true;
                Check.Throws(()=>call());
            }
            using (var store=new WorldStore(file))
            {
                Func<object> call=()=>store.DshRequest(host,w.id,w.revision,a);
                a.action="status";
                Check.Equal(Row(call())["answer"],expectedFailure==null?"半段回复":"");
                a.action="history";
                var rows=(DshReply[])call().GetType().GetProperty("rows").GetValue(call(),null);
                Check.Equal(rows.Length,1);
                if (expectedFailure!=null)
                {
                    Check.Equal(rows[0].decision,"待核");
                    Check.Equal(rows[0].answer,null);
                    Check.Throws(()=>store.KeepDsh(w.id,w.revision,a,w.view));
                    a.action="preview";
                    a.prior=a.ticket;
                    Check.Throws(()=>call());
                }
                else
                {
                    var saved=store.KeepDsh(w.id,w.revision,a,w.view);
                    Check.Throws(()=>store.KeepDsh(w.id,saved.revision,a,w.view));
                    Check.Equal(store.Open(w.id).graph.candidates.Length,1);
                }
            }
        }

        public static void Run()
        {
            Events();
            Delivery("success",null);
            Delivery("merged","unmatched");
            Delivery("disconnect","connection");
            Delivery("timeout","timeout");
            Console.WriteLine("PASS T27 replay, sequence gaps, mixed turns, disconnect, timeout, durable status and single candidate");
        }
    }
}

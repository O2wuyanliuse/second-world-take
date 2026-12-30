using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Threading;

namespace Swt.Tests
{
    static class AssistantTests
    {
        static string Id() {return Guid.NewGuid().ToString();}
        static Graph Fixture()
        {
            var nodes=new[]{"港口","航线","禁止读取"}.Select(title=>new Node {
                id=Id(),title=title,kind="地点",body="虚构正文"+title
            }).ToArray();
            return new Graph {name="秘密世界名",nodes=nodes,
                placements=nodes.Select(n=>new Placement {nodeId=n.id}).ToArray()};
        }

        static AssistantGrant Policy(World w)
        {
            return new AssistantGrant {name="练习授权",client="lab-a",scope="world",body=true,
                warn=30,limit=600,allowed=new string[0],excluded=new[]{w.graph.nodes[2].id}};
        }

        static AssistantInput Input(World w,AssistantGrant p)
        {
            var key=w.graph.nodes[0].id;
            return new AssistantInput {client=p.client,stamp=p.stamp,kind="nodeText",node=key,
                ids=new[]{key},question="能否开航",purpose="reason"};
        }

        static object Call(WorldStore store,World w,AssistantInput a,string op)
        {
            a.action=op;
            return store.Assist(w.id,w.revision,a,null,false);
        }

        static string State(WorldStore store,World w,AssistantInput a,string op)
        {
            return Json.Read<Dictionary<string,object>>(Json.Write(Call(store,w,a,op)))["state"].ToString();
        }

        static void Until(WorldStore store,World w,AssistantInput a,string expected)
        {
            string state="";
            for (int i=0;i<220;i++)
            {
                state=State(store,w,a,"status");
                if (state==expected) return;
                if (state=="unknown" || state=="failed") break;
                Thread.Sleep(40);
            }
            throw new Exception("ACP expected "+expected+", got "+state);
        }

        static void Permissions(WorldStore store,World w,AssistantGrant p)
        {
            var a=Input(w,p);
            var other=store.Create(Fixture());
            Check.Throws(()=>Call(store,other,a,"search"));
            foreach (var kind in new[]{"privateChat","attachment","worldFile","history","write","terminal",null})
            {
                a.kind=kind;
                Check.Throws(()=>Call(store,w,a,"search"));
                Check.Throws(()=>Call(store,w,a,"preview"));
            }
            a.kind="nodeText";
            a.client="lab-b";
            Check.Throws(()=>Call(store,w,a,"search"));
            a.client=p.client;
            a.query="虚构正文";
            var results=Json.Write(Call(store,w,a,"search"));
            Check.Equal(results.Contains("航线") && !results.Contains("禁止读取"),true);
            a.ids=new[]{a.node,w.graph.nodes[2].id};
            Check.Throws(()=>Call(store,w,a,"preview"));
            a.ids=new[]{a.node,other.graph.nodes[0].id};
            Check.Throws(()=>Call(store,w,a,"preview"));
            a.ids=new[]{a.node};
            a.question=new string('港',650);
            var blocked=(AssistantPreview)Call(store,w,a,"preview");
            Check.Equal(blocked.blocked && blocked.large && blocked.suggestion=="",true);
            a.ticket=blocked.ticket;
            a.confirmed=a.acceptLarge=true;
            Check.Throws(()=>Call(store,w,a,"start"));
        }

        static void Exercise(WorldStore store,World w,AssistantGrant p)
        {
            var a=Input(w,p);
            var preview=(AssistantPreview)Call(store,w,a,"preview");
            Check.Equal(preview.text.Contains("虚构正文港口"),true);
            Check.Equal(preview.text.Contains("秘密世界名") || preview.text.Contains("禁止读取"),false);
            a.ticket=preview.ticket;
            a.confirmed=true;
            Check.Throws(()=>Call(store,w,a,"start"));
            a.acceptLarge=true;
            Call(store,w,a,"start");
            Until(store,w,a,"running");
            Call(store,w,a,"cancel");
            Until(store,w,a,"cancelled");
            Check.Throws(()=>store.Assist(w.id,w.revision,a,w.view,true));
            Call(store,w,a,"discard");
            a.ticket=((AssistantPreview)Call(store,w,a,"preview")).ticket;
            Call(store,w,a,"start");
            Call(store,w,a,"start");
            Until(store,w,a,"done");
            var changed=(World)store.Assist(w.id,w.revision,a,w.view,true);
            Check.Equal(changed.graph.candidates.Single().refs.Single(),"n:"+a.node);
            Check.Equal(changed.graph.nodes[0].body,w.graph.nodes[0].body);
            Check.Throws(()=>store.Assist(w.id,w.revision,a,w.view,true));
            var copy=store.Restore(store.Backup(w.id));
            Check.Throws(()=>Call(store,copy,a,"search"));
            Call(store,changed,a,"revoke");
            Check.Throws(()=>Call(store,changed,a,"search"));
        }

        static void Wire()
        {
            var lines=new List<string>();
            var client=new AcpClient(lines.Add);
            client.Initialize();
            client.Receive(Json.Write(new {jsonrpc="2.0",id=1,result=new {protocolVersion=1}}),"C:\\lab");
            client.Receive(Json.Write(new {jsonrpc="2.0",id=2,result=new {sessionId="mine"}}),"");
            client.Prompt("demo");
            foreach (var session in new[]{"other","mine"})
                client.Receive(Json.Write(new {jsonrpc="2.0",method="session/update",@params=new {
                    sessionId=session,update=new {sessionUpdate="agent_message_chunk",content=new {type="text",text=session}}}}),"");
            client.Receive(Json.Write(new {jsonrpc="2.0",id=55,method="session/request_permission"}),"");
            Check.Equal(lines.Last().Contains("cancelled"),true);
            client.Receive(Json.Write(new {jsonrpc="2.0",id=56,method="fs/read_text_file"}),"");
            Check.Equal(lines.Last().Contains("-32601"),true);
            client.Receive(Json.Write(new {jsonrpc="2.0",id=45,result=new {stopReason="end_turn"}}),"");
            Check.Equal(client.State,"running");
            Check.Equal(client.Answer,"mine");
            client.BreakConnection();
            Check.Equal(client.State,"unknown");
            Check.Equal(lines.Count(x=>x.Contains("session/prompt")),1);
            var bad=new AcpClient(lines.Add);
            bad.Initialize();
            bad.Receive(Json.Write(new {jsonrpc="2.0",id=1,result=new {protocolVersion=2}}),"");
            Check.Equal(bad.State,"failed");
        }

        static void AccountWire()
        {
            const string route="account-test";
            var configs=new[]{new {id="model",currentValue="other",options=new[]{new {options=new[]{new {value=route}}}}}};
            foreach (var outcome in new[]{"cancelled","error","end_turn"})
            {
                var lines=new List<string>();
                var c=new AcpClient(lines.Add,route);
                c.Initialize();
                c.Receive(Json.Write(new {jsonrpc="2.0",id=1,result=new {protocolVersion=1}}),"");
                c.Receive(Json.Write(new {jsonrpc="2.0",id=2,result=new {sessionId="new",configOptions=configs}}),"");
                Check.Equal(c.State,"configuring");
                Check.Equal(lines.Last().Contains("session/set_config_option"),true);
                var selected=new[]{new {id="model",currentValue=route}};
                c.Receive(Json.Write(new {jsonrpc="2.0",id=4,result=new {configOptions=selected}}),"");
                Check.Equal(c.ModelConfirmed,true);
                c.Prompt("fictional");
                c.Cancel();
                c.Cancel();
                var message=Json.Read<Dictionary<string,object>>(lines.Last());
                Check.Equal(message.ContainsKey("id"),false);
                Check.Equal(message["method"],"session/cancel");
                Check.Equal(lines.Count(x=>x.Contains("session/cancel")),1);
                Check.Equal(c.State,"cancelling");
                if (outcome=="error")
                    c.Receive(Json.Write(new {jsonrpc="2.0",id=3,error=new {code=-32603}}),"");
                else c.Receive(Json.Write(new {jsonrpc="2.0",id=3,result=new {stopReason=outcome}}),"");
                Check.Equal(c.State,outcome=="cancelled" ? "cancelled" : "unknown");
            }
            var unavailable=new AcpClient(line=>{},route);
            unavailable.Initialize();
            unavailable.Receive(Json.Write(new {jsonrpc="2.0",id=1,result=new {protocolVersion=1}}),"");
            unavailable.Receive(Json.Write(new {jsonrpc="2.0",id=2,result=new {sessionId="new"}}),"");
            Check.Equal(unavailable.State,"failed");
            Check.Equal(unavailable.Submitted,false);
        }

        static void DshScope()
        {
            var file=Path.Combine("build",Id()+".sqlite");
            var host=new DshHost("build",true);
            using (var store=new WorldStore(file))
            {
                var w=store.Create(Fixture());
                var n=w.graph.nodes[0];
                var input=new DshInput {action="preview",node=n.id,question="问港口",modelKey=host.Models().Default,follow=true};
                Func<object> execute=()=>store.DshRequest(host,w.id,w.revision,input);
                var preview=Json.Read<Dictionary<string,object>>(Json.Write(execute()));
                var text=preview["text"].ToString();
                Check.Equal(text.Contains(n.body)||text.Contains(w.graph.name),false);
                input.ticket=(string)preview["ticket"];
                input.action="start";
                Check.Throws(()=>execute());
                input.confirmed=true;
                input.node=w.graph.nodes[1].id;
                Check.Throws(()=>execute());
                input.node=n.id;
                w=store.Change(w.id,w.revision,w.graph,0,w.view);
                Check.Throws(()=>execute());
                input.action="preview";
                input.prior=Id();
                Check.Throws(()=>execute());
                input.prior=null;
                input.question=new string('港',4500);
                preview=Json.Read<Dictionary<string,object>>(Json.Write(execute()));
                Check.Equal(preview["large"],true);
                input.ticket=(string)preview["ticket"];
                input.action="start";
                Check.Throws(()=>execute());
                n=w.graph.nodes[0];
                n.body=new string('海',12000);
                w=store.Change(w.id,w.revision,w.graph,0,w.view);
                input.body=true;
                input.action="preview";
                preview=Json.Read<Dictionary<string,object>>(Json.Write(execute()));
                Check.Equal(preview["blocked"],true);
                input.ticket=(string)preview["ticket"];
                input.action="start";
                input.large=true;
                Check.Throws(()=>execute());
            }
            Console.WriteLine("PASS T25-C scope, missing confirmation, wrong node, outdated preview and budget");
        }

        public static void Run()
        {
            Wire();
            AccountWire();
            DshScope();
            var file=Path.Combine("build",Id()+".sqlite");
            World w;
            AssistantGrant p;
            using (var store=new WorldStore(file))
            {
                w=store.Create(Fixture());
                p=Policy(w);
                var a=Input(w,p);
                a.policy=p;
                Check.Throws(()=>Call(store,w,a,"grant"));
                a.confirmed=true;
                p=(AssistantGrant)Call(store,w,a,"grant");
            }
            using (var store=new WorldStore(file))
            {
                Permissions(store,w,p);
                var old=Input(w,p);
                old.ticket=((AssistantPreview)Call(store,w,old,"preview")).ticket;
                var next=Input(w,p);
                next.confirmed=true;
                next.policy=Policy(w);
                next.policy.scope="selected";
                next.policy.allowed=new[]{old.node};
                next.policy.body=false;
                var narrow=(AssistantGrant)Call(store,w,next,"grant");
                Check.Throws(()=>Call(store,w,old,"start"));
                var a=Input(w,narrow);
                Check.Equal(((AssistantPreview)Call(store,w,a,"preview")).text.Contains("虚构正文"),false);
                a.policy=Policy(w);
                a.confirmed=true;
                Exercise(store,w,(AssistantGrant)Call(store,w,a,"grant"));
            }
            Console.WriteLine("PASS T23 isolation and revoke, T24 budget, T25-A ACP stdio, cancel, unknown, candidate and no retry");
        }
    }
}

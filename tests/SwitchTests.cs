// Delayed deliveries use the test child and the real history and candidate commands.
using System;
using System.IO;
using System.Threading;
using System.Linq;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt.Tests
{
    sealed class SwitchTests
    {
        readonly DshHost host=new DshHost("build",true);
        readonly WorldStore store;
        World world;
        readonly string node=Guid.NewGuid().ToString();
        readonly string second=Guid.NewGuid().ToString();

        SwitchTests(WorldStore db)
        {
            store=db;
            world=db.Create(new Graph {name="旧航线",nodes=new[]{
                new Node {id=node,title="岚港",kind="地点",body="原稿"},
                new Node {id=second,title="灯塔",kind="地点",body=""}},
                placements=new[]{new Placement {nodeId=node},new Placement {nodeId=second}}});
        }

        object Call(string action,string ticket=null,string target=null,bool background=false)
        {
            var input=new DshInput {node=target??node,ticket=ticket,action=action,confirmed=true,
                reason="改走北线",background=background};
            return store.DshRequest(host,world.id,world.revision,input);
        }

        static Map Row(object result) { return Json.Read<Map>(Json.Write(result)); }

        DshReply[] Rows()
        {
            var result=Call("history");
            return (DshReply[])result.GetType().GetProperty("rows").GetValue(result,null);
        }

        string Preview(string prior=null,bool other=false)
        {
            var input=new DshInput {action="preview",node=node,question="测试",prior=prior,
                modelKey=other?host.Models().Items.Last().Key:host.Models().Default,follow=!other};
            return (string)Row(store.DshRequest(host,world.id,world.revision,input))["ticket"];
        }

        Map Until(string ticket,string state,bool background=false)
        {
            for (int i=0;i<180;i++)
            {
                var row=Row(Call("status",ticket,null,background));
                if ((string)row["state"]==state) return row;
                Thread.Sleep(20);
            }
            throw new Exception("Missing delivery state "+state);
        }

        string Start(string prior=null)
        {
            string ticket=Preview(prior);
            store.DeliveryPeer(world.id,"slow");
            Until(ticket,"running");
            return ticket;
        }

        void Keep(string ticket,bool checkedOld=false)
        {
            var input=new DshInput {node=node,ticket=ticket,confirmed=true,rechecked=checkedOld};
            world=store.KeepDsh(world.id,world.revision,input,world.view);
        }

        void RejectPrior()
        {
            var first=Start();
            Until(first,"done");
            Check.Throws(()=>Preview(first,true));
            var ticket=Start(first);
            Call("reject",first);
            Check.Equal(Until(ticket,"done")["answer"],"");
            var rows=Rows();
            Check.Equal(rows[0].prior,first);
            Check.Equal(rows[0].review.Contains("裁定"),true);
            Check.Equal(rows[1].decision,"已否决");
            Check.Equal(rows[1].reason,"改走北线");
            Check.Equal(Row(Call("status",first))["answer"],"");
            Check.Throws(()=>Keep(first,true));
            Check.Throws(()=>Keep(ticket));
            Check.Throws(()=>Preview(ticket));
        }

        void SwitchAndEdit()
        {
            var other=store.Create(world.graph);
            var ticket=Start();
            var history=Row(Call("history",null,second));
            Check.Equal(history["active"],null);
            Check.Equal(history["other"],node);
            Check.Throws(()=>Call("status",ticket,second));
            var wrong=new DshInput {action="status",ticket=ticket,node=node};
            Check.Throws(()=>store.DshRequest(host,other.id,other.revision,wrong));
            Check.Equal(Until(ticket,"done",true)["deferred"],true);
            Check.Throws(()=>Keep(ticket));
            var changed=Start();
            world.graph.nodes[0].body="保留新稿";
            world=store.Change(world.id,world.revision,world.graph,0,world.view);
            Check.Equal(Until(changed,"done")["answer"],"");
            Check.Equal(Rows()[0].answer,"半段回复");
            Check.Throws(()=>Keep(changed));
            Keep(changed,true);
            Check.Equal(world.graph.nodes[0].body,"保留新稿");
            Check.Equal(world.graph.candidates.Single().refs.Single(),"n:"+node);
            Check.Equal(store.Open(other.id).graph.candidates.Length,0);
        }

        void StopAccess()
        {
            var ticket=Start();
            Call("decline",ticket);
            Check.Equal(Row(Call("status",ticket))["answer"],"");
            Check.Equal(Rows()[0].decision,"已否决");
            Check.Equal(Rows()[0].answer,null);
            Check.Throws(()=>Keep(ticket,true));
            var restricted=Start();
            host.Restrict(true);
            Check.Equal(Until(restricted,"unknown")["failure"],"scope");
            Check.Equal(Rows()[0].answer,null);
            Check.Throws(()=>Keep(restricted,true));
            host.Restrict(false);
            var removed=Start();
            world.graph.nodes=world.graph.nodes.Skip(1).ToArray();
            world.graph.placements=world.graph.placements.Skip(1).ToArray();
            world=store.Change(world.id,world.revision,world.graph,0,world.view);
            Check.Equal(Until(removed,"unknown")["failure"],"scope");
            world=store.Change(world.id,world.revision,null,-1,world.view);
            Check.Equal(Rows()[0].answer,null);
        }

        public static void Run()
        {
            using (var db=new WorldStore(Path.Combine("build",Guid.NewGuid()+".sqlite")))
            {
                new SwitchTests(db).RejectPrior();
                new SwitchTests(db).SwitchAndEdit();
                new SwitchTests(db).StopAccess();
            }
            Console.WriteLine("PASS T28 world/node, edits, model, prior rejection, declined delivery and revoked scope");
        }
    }
}

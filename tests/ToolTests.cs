// Offline T26 exercise through the same host boundary as the desktop bridge.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt.Tests
{
    static class ToolTests
    {
        static string Id() { return Guid.NewGuid().ToString(); }

        static Graph Fixture()
        {
            var a=new Node {id=Id(),title="岚港",kind="地点",body="虚构港口"};
            var b=new Node {id=Id(),title="冬季航线",kind="设定",body="每三日补给"};
            var c=new Node {id=Id(),title="私人节点",kind="设定",body="不准读取"};
            return new Graph {name="工具演练",nodes=new[]{a,b,c},
                placements=new[]{new Placement {nodeId=a.id},new Placement {nodeId=b.id},new Placement {nodeId=c.id}},
                links=new[]{new Link {id=Id(),from=a.id,to=b.id,label="始发"},
                    new Link {id=Id(),from=c.id,to=a.id,label="隐藏关系"}}};
        }

        static string Field(object row,string key)
        {
            return (string)Json.Read<Dictionary<string,object>>(Json.Write(row))[key];
        }

        static ToolCall Scope(WorldStore store,World w,bool body)
        {
            var input=new ToolCall {client="lab-a",body=body,ids=w.graph.nodes.Take(2).Select(n=>n.id).ToArray()};
            var preview=store.ToolRequest("toolPreview",w.id,w.revision,input);
            var visible=Json.Write(preview);
            Check.Equal(visible.Contains("私人节点")||visible.Contains("隐藏关系"),false);
            Check.Equal(visible.Contains("虚构港口"),body);
            Check.Equal(visible.Contains("始发"),true);
            var call=new ToolCall {stamp=Field(preview,"stamp"),client=input.client,action="readNodes"};
            Check.Throws(()=>store.ToolRequest("tool",w.id,w.revision,call));
            Check.Throws(()=>store.ToolRequest("toolAllow",w.id,w.revision,call));
            call.confirmed=true;
            store.ToolRequest("toolAllow",w.id,w.revision,call);
            call.confirmed=false;
            return call;
        }

        static void Access(WorldStore store,World w,World other)
        {
            var call=Scope(store,w,false);
            Func<object> invoke=()=>store.ToolRequest("tool",w.id,w.revision,call);
            var rows=Json.Write(invoke());
            Check.Equal(rows.Contains("岚港") && rows.Contains("冬季航线") && !rows.Contains("虚构港口"),true);
            call.action="readRelations";
            var edges=Json.Write(invoke());
            Check.Equal(edges.Contains("始发") && !edges.Contains("隐藏关系"),true);
            call.action="readNode";
            call.node=w.graph.nodes[2].id;
            Check.Throws(()=>invoke());
            call.node=w.graph.nodes[0].id;
            call.body=true;
            Check.Throws(()=>invoke());
            call.body=false;
            call.ids=new[]{w.graph.nodes[2].id};
            Check.Throws(()=>invoke());
            call.ids=null;
            call.client="lab-b";
            Check.Throws(()=>invoke());
            call.client="lab-a";
            Check.Throws(()=>store.ToolRequest("tool",other.id,other.revision,call));
            Check.Throws(()=>store.ToolRequest("tool",w.id,w.revision+1,call));
            var stamp=call.stamp;
            call.stamp=Id();
            Check.Throws(()=>invoke());
            call.stamp=stamp;
            foreach (var op in new[]{"proposeEdit","change","keepTool","readHistory","readChat","readAttachment",null})
            {
                call.action=op;
                Check.Throws(()=>invoke());
            }
            call.action="readNodes";
            store.ToolRequest("toolEnd",w.id,w.revision,call);
            Check.Throws(()=>invoke());
            Check.Equal(store.Open(w.id).revision,w.revision);
        }

        static void Inbox(WorldStore store,World w)
        {
            var call=Scope(store,w,true);
            call.node=w.graph.nodes[1].id;
            call.action="readNode";
            Func<object> invoke=()=>store.ToolRequest("tool",w.id,w.revision,call);
            Check.Equal(Field(invoke(),"body"),"每三日补给");
            call.action="submitCandidate";
            call.title="工具建议";
            call.text=new string('港',1001);
            Check.Throws(()=>invoke());
            call.text="先核对潮表。";
            call.proposalId="p1";
            var item=invoke();
            Check.Equal(Field(invoke(),"ticket"),Field(item,"ticket"));
            call.proposalId="p2";
            Check.Throws(()=>invoke());
            call.proposalId="p1";
            call.text="同一编号不能替换内容";
            Check.Throws(()=>invoke());
            call.text="先核对潮表。";
            call.node=w.graph.nodes[0].id;
            Check.Throws(()=>invoke());
            call.node=w.graph.nodes[1].id;
            Check.Equal(store.Open(w.id).graph.candidates.Length,0);
            Func<object> accept=()=>store.ToolRequest("keepTool",w.id,w.revision,call,w.view);
            call.ticket=Field(item,"ticket");
            Check.Throws(()=>accept());
            call.confirmed=true;
            call.text="不能替换已核对的内容";
            var updated=(World)accept();
            var candidate=updated.graph.candidates.Single();
            Check.Equal(candidate.text,"先核对潮表。");
            Check.Equal(candidate.origin,"tool");
            Check.Equal(candidate.refs[0],"n:"+w.graph.nodes[1].id);
            Check.SameJson(Json.Write(updated.graph.nodes),Json.Write(w.graph.nodes));
            Check.SameJson(Json.Write(updated.graph.links),Json.Write(w.graph.links));
            Check.Equal(updated.graph.claims.Length,0);
            Check.Throws(()=>accept());
            Check.Equal(store.Restore(store.Backup(w.id)).graph.candidates.Single().id,candidate.id);
            var undo=store.Change(updated.id,updated.revision,null,-1,updated.view);
            Check.Equal(undo.graph.candidates.Length,0);
            call.confirmed=false;
            call.action="readNode";
            Check.Throws(()=>store.ToolRequest("tool",undo.id,undo.revision,call));
        }

        static void Protocol()
        {
            var protocol=new McpProtocol(false);
            Func<string,string,string> send=(method,data)=>protocol.Receive(
                "{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\""+method+"\",\"params\":"+data+"}",
                (name,args)=>{throw new InvalidDataException();});
            Check.Equal(McpProtocol.Discover("{\"method\":\"server/discover\",\"id\":1}").Contains("-32601"),true);
            Check.Equal(send("tools/list","{}").Contains("Not ready"),true);
            Check.Equal(send("initialize","{\"protocolVersion\":\"2025-11-25\"}").Contains("serverInfo"),true);
            protocol.Receive("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}",null);
            string list=send("tools/list","{}");
            Check.Equal(list.Contains("submit_candidate") && !list.Contains("request_edit"),true);
            Check.Equal(send("tools/call","{\"name\":\"request_edit\"}").Contains("Denied"),true);
            Check.Equal(send("tools/call","{\"name\":\"read_node\",\"arguments\":[]}").Contains("Denied"),true);
            Check.Equal(send("keepTool","{}").Contains("-32601"),true);
        }

        static void CodexSettings()
        {
            var plain=CodexTurn.Launch("codex.exe","model-name","build");
            Check.Equal(plain.Arguments.EndsWith("--model model-name -"),true);
            Check.Equal(plain.EnvironmentVariables.ContainsKey("HTTPS_PROXY"),false);
            var local=CodexTurn.Launch("codex.exe",null,"build","http://127.0.0.1:9123");
            Check.Equal(local.Arguments.Contains("--model"),false);
            Check.Equal(local.Arguments.Contains("--ignore-user-config"),true);
            Check.Equal(local.EnvironmentVariables["HTTPS_PROXY"],"http://127.0.0.1:9123");
            Check.Equal(local.EnvironmentVariables["NO_PROXY"],"localhost,127.0.0.1,::1");
            Check.Equal(CodexTurn.LocalProxy(new Uri("http://[::1]:8123")),"http://[::1]:8123");
            foreach(var p in new[]{"https://chatgpt.com","http://example.org","http://localhost.invalid",
                "http://localhost:8000/somepath","http://localhost?x","http://localhost#x",
                "http://127.0.0.1:0","http://user@localhost:9001"})
                Check.Throws(()=>CodexTurn.LocalProxy(new Uri(p)));
            Check.Throws(()=>CodexTurn.Launch("codex.exe","a --other","build"));
            Check.Throws(()=>CodexTurn.Launch("codex.exe","","build"));
            Console.WriteLine("PASS Codex explicit default, named model, isolated proxy and rejected routes");
        }

        static void Prefill()
        {
            var dir=Path.Combine(Path.GetTempPath(),"SWT-Link-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try
            {
                var url=Collab.DoubaoLink(dir,true);
                Check.Equal(url.StartsWith("doubaowork://flow/chat/chat_page?open_new_conversation=1&input_text="),true);
                Check.Equal(url.Contains("auto_send_text"),false);
                Check.Equal(Uri.UnescapeDataString(url).Contains(dir),true);
                Check.Equal(Uri.UnescapeDataString(url).Contains("swt-state.json"),true);
                Check.Throws(()=>Collab.DoubaoLink(dir,false));
                Check.Throws(()=>Collab.DoubaoLink(Path.GetTempPath(),true));
            }
            finally {Directory.Delete(dir);}
        }

        static void AutoPolicy(WorldStore store,World w)
        {
            using(var folder=new SyncFolder(store))
            {
                var consent=new CollabInput{action="connect",ids=new[]{w.graph.nodes[0].id},confirmed=true};
                var first=folder.Execute(w.id,w.revision,consent);
                var path=Field(first,"folder");
                var start=Field(first,"ticket");
                var policy=new CollabInput{action="policy",autoApply=true,ticket=start};
                Check.Throws(()=>folder.Execute(w.id,w.revision,policy));
                policy.confirmed=true;
                Check.Throws(()=>folder.Execute(w.id,w.revision+1,policy));
                var file=Path.Combine(path,start+".json");
                File.WriteAllText(file,"{}");
                Check.Throws(()=>folder.Execute(w.id,w.revision,policy));
                Check.Throws(()=>folder.Execute(w.id,w.revision,new CollabInput{
                    action="check",ticket=start,autoApply=true}));
                File.Delete(file);
                var granted=folder.Execute(w.id,w.revision,policy);
                var next=Field(granted,"ticket");
                Check.Equal(next==start,false);
                Check.Throws(()=>folder.Execute(w.id,w.revision,policy));
                var state=File.ReadAllText(Path.Combine(path,"swt-state.json"));
                Check.Equal(state.Contains("私人节点")||state.Contains("虚构港口"),false);
                Check.Throws(()=>folder.Execute(w.id,w.revision,new CollabInput{
                    action="check",ticket=next,autoApply=true}));
                folder.Execute(w.id,w.revision,new CollabInput{action="disconnect",ticket=start});
                Check.Equal(File.Exists(Path.Combine(path,"swt-state.json")),false);
            }
            Console.WriteLine("PASS scoped auto policy, pending proposal, user-only activation and stable disconnect");
        }

        public static void Run()
        {
            Prefill();
            CodexSettings();
            Check.Equal(AgentDirectory.Client("DoubaoWork.exe"),"chat");
            Check.Equal(AgentDirectory.Client("豆包工作.exe"),"chat");
            Check.Equal(AgentDirectory.Client("doubaowork.EXE"),"chat");
            Check.Equal(AgentDirectory.Client("Doubao.exe"),"doubao");
            Check.Equal(AgentDirectory.Client("豆包.exe"),"doubao");
            Check.Equal(AgentDirectory.Client("DoubaoWorkHelper.exe"),"other");
            Protocol();
            using (var store=new WorldStore(Path.Combine("build",Id()+".sqlite")))
            {
                var w=store.Create(Fixture());
                AutoPolicy(store,w);
                Access(store,w,store.Create(Fixture()));
                Inbox(store,w);
            }
            Console.WriteLine("PASS T26-B host authorization, scoped reads, no direct edits, revoke, inbox, backup and undo");
        }
    }
}

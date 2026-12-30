// Deterministic offline ACP peer. This entry runs before any UI, account or database is opened.
using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;

namespace Swt
{
    static class PracticeAgent
    {
        public sealed class Part { public string text {get;set;} }
        public sealed class Params {
            public string sessionId {get;set;}
            public string cwd {get;set;}
            public Part[] prompt {get;set;}
        }
        public sealed class Message {
            public int id {get;set;}
            public string method {get;set;}
            public Params @params {get;set;}
        }
        public sealed class Material { public string title {get;set;} }
        public sealed class Plan {
            public string task {get;set;}
            public Material[] materials {get;set;}
        }

        static string[] Example(string text)
        {
            if (text.StartsWith("SWT-GEO/1\n",StringComparison.Ordinal))
                return new[]{GeoSamples.Answer(text.Split('\n')[1])};
            if (text.StartsWith("请作为创作助手",StringComparison.Ordinal))
                return new[]{"【模拟测试】",text.Contains("作者决定：已否决") ? "已按否决意见调整方案。" : "建议先考察港湾。"};
            var plan=Json.Read<Plan>(text);
            var name=plan.materials[0].title;
            string intro="【本地模拟】围绕「"+name+"」，收到 "+plan.materials.Length+" 个节点。";
            return new[] {intro,plan.task=="推演" ? "可以先列出成立所需的前提，" : "可以将已有材料分为已知事实和待核问题，",
                "再由作者核对来源。这是固定演示回复，未调用模型。"};
        }

        static object Chunk(string session,int requestId,int sequence,string text)
        {
            return new {jsonrpc="2.0",method="session/update",@params=new {sessionId=session,
                update=new {sessionUpdate="agent_message_chunk",content=new {type="text",text},
                    _meta=new {swt=new {turnId="demo",eventId="part"+sequence,sequence,requestId}}}}};
        }

        static void Serve(StreamReader input,StreamWriter output)
        {
            var session=Guid.NewGuid().ToString();
            Action<object> send=data=>output.WriteLine(Json.Write(data));
            var line=input.ReadLine();
            if (line==null) return;
            var init=Json.Read<Message>(line);
            if (init.method!="initialize") return;
            send(new {jsonrpc="2.0",init.id,result=new {protocolVersion=1,agentCapabilities=new object()}});
            var create=Json.Read<Message>(input.ReadLine());
            if (create.method!="session/new" || create.@params.cwd!=Directory.GetCurrentDirectory()) return;
            send(new {jsonrpc="2.0",create.id,result=new {sessionId=session}});
            line=input.ReadLine();
            if (line==null) return;
            var request=Json.Read<Message>(line);
            if (request.method!="session/prompt" || request.@params.sessionId!=session) return;
            var cancel=input.ReadLineAsync();
            int sequence=0;
            string prompt=request.@params.prompt[0].text;
            int delay=850;
#if PRACTICE
            if (prompt.StartsWith("请作为创作助手",StringComparison.Ordinal)) delay=5000;
#endif
            var parts=Example(prompt);
            foreach (string text in parts)
            {
                if (cancel.Wait(delay))
                {
                    if (cancel.Result==null) return;
                    var msg=Json.Read<Message>(cancel.Result);
                    if (msg.method!="session/cancel" || msg.@params.sessionId!=session) return;
#if PRACTICE
                    System.Threading.Thread.Sleep(1200);
#endif
                    send(new {jsonrpc="2.0",request.id,result=new {stopReason="cancelled"}});
                    return;
                }
                sequence++;
#if PRACTICE
                if (delay==5000)
                {
                    int index=parts.Length-sequence;
                    var part=Chunk(session,request.id,index+1,parts[index]);
                    send(part);
                    send(part);
                    continue;
                }
#endif
                send(Chunk(session,request.id,sequence,text));
            }
            send(new {jsonrpc="2.0",request.id,result=new {stopReason="end_turn"}});
        }

        public static bool Start(string[] args)
        {
            if (args.Length!=1 || args[0]!="--swt-acp-simulator") return false;
            try
            {
                var utf8=new UTF8Encoding(false,true);
                var input=new StreamReader(Console.OpenStandardInput(),utf8);
                var output=new StreamWriter(Console.OpenStandardOutput(),utf8) {AutoFlush=true,NewLine="\n"};
                Serve(input,output);
            }
            catch (Exception) { Environment.ExitCode=2; } // Never echo private request text to stderr.
            return true;
        }
    }
}

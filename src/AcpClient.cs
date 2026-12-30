// ACP v1 line protocol. A transport owns one fresh session and one prompt.
// Only the visible assistant text channel may reach the candidate inbox.
using System;
using System.IO;
using System.Collections.Generic;

namespace Swt
{
    sealed class AcpClient
    {
        readonly Action<string> write;
        readonly ReplyStream stream=new ReplyStream();
        string session;
        const int PromptId=3, ModelId=4;
        readonly string model;
        readonly object mcpServer;
        public bool Negotiated { get; private set; }
        public bool NewSession { get; private set; }
        public bool ModelConfirmed { get; private set; }
        public bool CancelSent { get; private set; }
        public int TextUpdates { get { return stream.Count; } }
        public string StopReason { get; private set; }
        public string Failure { get; private set; }
        public string State { get; private set; }
        public string Answer { get { return State=="unknown" ? "" : stream.Answer; } }
        public bool Finished { get { return State=="done" || State=="cancelled" || State=="unknown" || State=="failed"; } }
        public bool Submitted { get; private set; }

        public AcpClient(Action<string> writeLine,string requestedModel=null,object server=null)
        {
            write=writeLine;
            model=requestedModel;
            mcpServer=server;
            State="starting";
        }

        public void Initialize()
        {
            if (State!="starting") throw new InvalidOperationException();
            State="initializing";
            write(Json.Write(new {jsonrpc="2.0",id=1,method="initialize",@params=new {
                protocolVersion=1,clientInfo=new {name="swt",version="0.6.0"},clientCapabilities=new Dictionary<string,object>()
            }}));
        }

        public void Prompt(string text)
        {
            if (State!="ready" || Submitted) throw new InvalidOperationException("此请求不可重复发送。");
            Submitted=true;
            State="running";
            write(Json.Write(new {jsonrpc="2.0",id=PromptId,method="session/prompt",
                @params=new {sessionId=session,prompt=new[]{new {type="text",text}}}}));
        }

        public void Cancel()
        {
            if (Finished || State=="cancelling") return;
            if (!Submitted) { State="cancelled"; return; }
            State="cancelling";
            // ACP cancel is a notification. Only the prompt's stopReason confirms cancellation.
            write(Json.Write(new {jsonrpc="2.0",method="session/cancel",@params=new {sessionId=session}}));
            CancelSent=true;
        }

        public void BreakConnection()
        {
            if (!Finished) State=Submitted ? "unknown" : "failed";
        }

        static object Field(Dictionary<string,object> row,string key)
        {
            object v;
            return row!=null && row.TryGetValue(key,out v) ? v : null;
        }

        public void Receive(string line,string cwd)
        {
            if (Finished) return;
            if (String.IsNullOrWhiteSpace(line) || line.Length>262144)
                throw new InvalidDataException("ACP 消息无效。");
            var row=Json.Read<Dictionary<string,object>>(line);
            if (!Object.Equals(Field(row,"jsonrpc"),"2.0")) throw new InvalidDataException("ACP 协议无效。");
            var method=Field(row,"method") as string;
            var id=Field(row,"id");
            if (method!=null)
            {
                if (id!=null) Deny(method,id);
                else if (method=="session/update") Update(Field(row,"params") as Dictionary<string,object>);
                return;
            }
            int expected = State=="initializing" ? 1 : State=="creating" ? 2 : State=="configuring" ? ModelId :
                State=="running" || State=="cancelling" ? PromptId : -1;
            if (expected<0 || !Object.Equals(id,expected)) return;
            var result=Field(row,"result") as Dictionary<string,object>;
            if (Field(row,"error")!=null || result==null)
            {
                var error=Field(row,"error") as Dictionary<string,object>;
                var message=(Field(error,"message") as string ?? "").ToLowerInvariant();
                if (message.Contains("sign in") || message.Contains("login") || message.Contains("unauthorized") ||
                    message.Contains("no api key") || message.Contains("credential")) Failure="login";
                else if (message.Contains("transport") || message.Contains("network")) Failure="network";
                else Failure=Submitted ? "request" : "connection";
                BreakConnection();
                return;
            }
            if (expected==1)
            {
                if (!Object.Equals(Field(result,"protocolVersion"),1)) { State="failed"; return; }
                Negotiated=true;
                State="creating";
                var servers=mcpServer==null ? new object[0] : new[]{mcpServer};
                write(Json.Write(new {jsonrpc="2.0",id=2,method="session/new",@params=new {cwd,mcpServers=servers}}));
            }
            else if (expected==2)
            {
                session=Field(result,"sessionId") as string;
                if (String.IsNullOrWhiteSpace(session) || session.Length>512) { State="failed"; return; }
                NewSession=true;
                if (model==null) State="ready";
                else SelectModel(result,false);
            }
            else if (expected==ModelId) SelectModel(result,true);
            else
            {
                var reason=Field(result,"stopReason") as string;
                StopReason=reason=="cancelled" || reason=="end_turn" ? reason : "other";
                if (reason=="cancelled") State="cancelled";
                else if (reason=="end_turn" && State=="running")
                {
                    if (!stream.Complete || (mcpServer==null && String.IsNullOrWhiteSpace(Answer))) Unmatched();
                    else State="done";
                }
                else State="unknown";
            }
        }

        static IEnumerable<Dictionary<string,object>> Rows(object list)
        {
            var items=list as System.Collections.IEnumerable;
            if (items==null || list is string) yield break;
            foreach (var item in items)
            {
                var row=item as Dictionary<string,object>;
                if (row!=null) yield return row;
            }
        }

        bool Offered(Dictionary<string,object> option)
        {
            foreach (var group in Rows(Field(option,"options")))
            {
                if (Object.Equals(Field(group,"value"),model)) return true;
                foreach (var choice in Rows(Field(group,"options")))
                    if (Object.Equals(Field(choice,"value"),model)) return true;
            }
            return false;
        }

        void SelectModel(Dictionary<string,object> result,bool sent)
        {
            foreach (var option in Rows(Field(result,"configOptions")))
            {
                if (!Object.Equals(Field(option,"id"),"model")) continue;
                if (Object.Equals(Field(option,"currentValue"),model))
                {
                    ModelConfirmed=true;
                    State="ready";
                    return;
                }
                if (sent || !Offered(option)) break;
                State="configuring";
                write(Json.Write(new {jsonrpc="2.0",id=ModelId,method="session/set_config_option",
                    @params=new {sessionId=session,configId="model",value=model}}));
                return;
            }
            Failure="model";
            State="failed";
        }

        void Update(Dictionary<string,object> data)
        {
            if (session==null || !Object.Equals(Field(data,"sessionId"),session)) return;
            var update=Field(data,"update") as Dictionary<string,object>;
            if (model!=null && ModelConfirmed && Object.Equals(Field(update,"sessionUpdate"),"config_option_update"))
            {
                foreach (var item in Rows(Field(update,"configOptions")))
                    if (Object.Equals(Field(item,"id"),"model") && !Object.Equals(Field(item,"currentValue"),model))
                    {
                        Failure="model";
                        BreakConnection();
                        return;
                    }
            }
            if (State!="running") return;
            if (!Object.Equals(Field(update,"sessionUpdate"),"agent_message_chunk")) return;
            var content=Field(update,"content") as Dictionary<string,object>;
            if (!Object.Equals(Field(content,"type"),"text")) return;
            var value=Field(content,"text") as string;
            if (!stream.Push(update,value,session,PromptId,mcpServer!=null)) Unmatched();
        }

        void Unmatched()
        {
            Failure="unmatched";
            State="unknown";
        }

        void Deny(string method,object id)
        {
            if (!(id is int || id is string)) throw new InvalidDataException("请求编号无效。");
            if (method=="session/request_permission")
                write(Json.Write(new {jsonrpc="2.0",id,result=new {outcome=new {outcome="cancelled"}}}));
            else write(Json.Write(new {jsonrpc="2.0",id,error=new {code=-32601,message="Unavailable"}}));
        }
    }
}

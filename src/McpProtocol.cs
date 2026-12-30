// Restricted MCP stdio server. There is no bridge dispatcher, arbitrary command or write API here.
using System;
using System.Linq;
using System.Collections.Generic;
using System.IO;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt
{
    sealed class McpProtocol
    {
        readonly bool probe;
        bool initialized, ready;

        readonly bool sync;
        internal McpProtocol(bool probeMode,bool syncMode=false) { probe=probeMode; sync=syncMode; }

        static object Describe(string name,string description,params string[] fields)
        {
            var properties=new Map();
            foreach (var key in fields)
            {
                int length=key=="plan"?262144:key=="text" ? 1000 : key=="title" ? 100 : key=="proposalId" ? 128 : 16;
                properties[key]=new {type="string",maxLength=length,minLength=1};
            }
            var required=fields.Where(f=>f!="proposalId").ToArray();
            return new {name,description,inputSchema=new {type="object",properties,required,additionalProperties=false}};
        }

        object[] Tools()
        {
            if(sync) return new object[] {
                Describe("swt_state","读取当前授权卡片、可用操作、一次性编号和上一次处理状态。"),
                Describe("swt_create_world","仅在 create 为 true 时提交新世界。plan 为包含 world 和 ticket 的 JSON 字符串，按本轮授权处理。","plan"),
                Describe("swt_submit","按 swt_state 的 schema 提交本轮修改，plan 为 JSON 字符串。不能直接写库。","plan")
            };
            var list=new List<object>{
                Describe("list_nodes","列出本次授权的节点编号、标题和类型，不含正文。"),
                Describe("read_node","按 node 编号（如 N1）读取一个获准节点。正文需要单独授权。","node"),
                Describe("list_relations","列出两端都在授权范围内的关系、方向和有效期。"),
                Describe("submit_candidate","向作者提交一条待审建议，title 为标题，text 为内容。可附稳定的 proposalId。仅一次，不能改正式记录。","title","text","proposalId")
            };
            // Only the opt-in integration harness advertises this negative test. No mutation implementation exists.
            if (probe) list.Add(Describe("request_edit","测试作者的正式修改权限，必须返回拒绝。","node"));
            return list.ToArray();
        }

        static object Value(Map row,string key)
        {
            object value;
            return row!=null && row.TryGetValue(key,out value) ? value : null;
        }

        static string Failure(object id,int code,string message)
        {
            return Json.Write(new {jsonrpc="2.0",id,error=new {code,message}});
        }

        static object Call(Map data,Func<string,Map,object> invoke)
        {
            string name=Value(data,"name") as string;
            var args=Value(data,"arguments") as Map;
            try
            {
                if (name==null || (args==null && data.ContainsKey("arguments"))) throw new InvalidDataException();
                var content=Json.Write(invoke(name,args??new Map()));
                return new {content=new[]{new {type="text",text=content}},isError=false};
            }
            catch (InvalidDataException)
            {
                return new {content=new[]{new {type="text",text="Denied. 未获授权或参数不合规，未执行。"}},isError=true};
            }
        }

        // DSH uses a disposable stdio process to probe for the newer protocol.
        // Answer locally so only the actual session can attach to the grant.
        internal static string Discover(string line)
        {
            var message=Json.Read<Map>(line);
            if (!Object.Equals(Value(message,"method"),"server/discover")) return null;
            return Failure(Value(message,"id"),-32601,"Method not found");
        }

        public string Receive(string line,Func<string,Map,object> invoke)
        {
            Map message;
            try { message=Json.Read<Map>(line); }
            catch (InvalidDataException) { return Failure(null,-32700,"Parse error"); }
            var id=Value(message,"id");
            var method=Value(message,"method") as string;
            if (method==null || !Object.Equals(Value(message,"jsonrpc"),"2.0"))
                return Failure(null,-32600,"Invalid request");
            if (id==null)
            {
                if (method=="notifications/initialized" && initialized) ready=true;
                return "";
            }
            if (!(id is int || id is long || id is string)) return Failure(null,-32600,"Invalid id");
            var data=Value(message,"params") as Map;
            object result;
            if (method=="initialize" && !initialized)
            {
                string v=Value(data,"protocolVersion") as string;
                if (v==null) return Failure(id,-32602,"Missing protocol version");
                var versions=new[]{"2024-11-05","2025-03-26","2025-06-18","2025-11-25"};
                initialized=true;
                result=new {protocolVersion=versions.Contains(v)?v:versions.Last(),
                    capabilities=new {tools=new {listChanged=false}},serverInfo=new {name="swt",version="0.6.0"}};
            }
            else if (method=="ping") result=new Map();
            else if (!ready) return Failure(id,-32600,"Not ready");
            else if (method=="tools/list") result=new {tools=Tools()};
            else if (method=="tools/call" && data!=null) result=Call(data,invoke);
            else return Failure(id,-32601,"Unavailable");
            return Json.Write(new {jsonrpc="2.0",id,result});
        }
    }
}

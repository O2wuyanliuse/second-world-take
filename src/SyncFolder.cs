// Project-local stdio MCP, Stop hook and CLI use the same single-use revision ticket.
// Never inspect a transcript, user config or a project outside the generated exchange folder.
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt
{
    sealed class SyncFolder : IDisposable
    {
        static readonly Encoding Utf8=new UTF8Encoding(false,true);
        readonly WorldStore store;
        string folder,ticket,world,initialTicket;
        int revision;
        string[] allowed;
        bool body,autoApply,held;
        static long UnixNow { get { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); } }
        long until;
        public SyncFolder(WorldStore w){store=w;}

        static string Root(string key)
        {
            Guid id;
            if (!Guid.TryParseExact(key,"N",out id)) throw new InvalidDataException("同步编号无效。");
            return Path.Combine(Path.GetTempPath(),"SWT-Link-"+id.ToString("N"));
        }

        // ReplaceFile can briefly hide the destination on Windows. Use one same-directory rename
        // for snapshots. Proposals still use non-replacing File.Move for exactly one writer.
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
        static extern bool MoveFileEx(string source,string destination,int flags);

        static void Write(string path,string value,bool replace=false)
        {
            string temp=path+"."+Guid.NewGuid().ToString("N");
            using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            using(var writer=new StreamWriter(file,Utf8)) writer.Write(value);
            try {
                if (replace){
                    const int replaceExisting=1;
                    if(!MoveFileEx(temp,path,replaceExisting))
                        throw new IOException("状态发布失败。",new System.ComponentModel.Win32Exception());
                }
                else File.Move(temp,path);
            } finally { if(File.Exists(temp))File.Delete(temp); }
        }

        static void CheckDir(string path)
        {
            if (!Directory.Exists(path)||(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("协作目录不可用。");
        }

        static string Read(string root,string file)
        {
            CheckDir(root);
            var info=new FileInfo(Path.Combine(root,file));
            if(!info.Exists || (info.Attributes&FileAttributes.ReparsePoint)!=0 || info.Length>1048576)
                throw new InvalidDataException("同步文件不可用。");
            using(var input=new FileStream(info.FullName,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete))
            using(var reader=new StreamReader(input,Utf8))
            {
                if(input.Length>1048576)throw new InvalidDataException("同步文件过大。");
                return reader.ReadToEnd();
            }
        }

        void Project(string key)
        {
            if (Directory.Exists(Root(key))) throw new IOException();
            folder=Root(key);
            Directory.CreateDirectory(folder);
            var config=Directory.CreateDirectory(Path.Combine(folder,".codex")).FullName;
            var exe=Assembly.GetEntryAssembly().Location;
            var args=new[]{"--swt-sync",key};
            var command="\""+exe+"\" --swt-stop "+key;
            var toml="[mcp_servers.swt]\ncommand = "+Json.Write(exe)+"\nargs = "+Json.Write(args)+"\n";
            Write(Path.Combine(config,"config.toml"),toml);
            var settings=Json.Write(new {mcpServers=new {swt=new {command=exe,args}}});
            Write(Path.Combine(folder,"mcp.json"),settings);
            var buddy=Directory.CreateDirectory(Path.Combine(folder,".workbuddy")).FullName;
            Write(Path.Combine(buddy,"mcp.json"),settings);
            var zcode=Directory.CreateDirectory(Path.Combine(folder,".zcode")).FullName;
            var server=new {type="stdio",command=exe,args};
            Write(Path.Combine(zcode,"config.json"),Json.Write(new {mcp=new {servers=new {swt=server}}}));
            var hook=new {type="command",command,timeout=10};
            Write(Path.Combine(config,"hooks.json"),Json.Write(new {hooks=new {Stop=new[]{new {hooks=new[]{hook}}}}}));
            Write(Path.Combine(folder,"AGENTS.md"),
                "# SWT 协作项目\n仅在用户要求同步到 SWT 时操作。先调用 swt_state 查看本次授权、版本和格式。"+
                "只把用户明确要同步的结论按 schema 组织。新建世界用 swt_create_world，更新用 swt_submit。"+
                "只提交一次，queued 表示排队，不能当作成功。autoApply 为 true 时会自动应用合规提案，否则需要作者核对。使用 swt_state 查询回执。不要重复提交或改写项目其他文件。"+
                "图片只放入本目录，用文件名引用。禁止访问原库、历史会话或密钥。"+
                "\n没有 MCP 时，每轮先读本目录的 swt-state.json。文件不存在或已过 until（Unix 毫秒时间戳）就停止。"+
                "只在本目录按 replyFile（当前 ticket 加 .json）新建 UTF-8 提案文件。先写临时文件再改名，禁止覆盖。"+
                "不要改动状态和配置。提交后重读状态，previous 等于提交编号时查看 status 和 applied（如 cards[0]，从零计数）。"+
                "等待回执时不要重复写入。切换同步方式会更新票据，更新后重读 N 编号，不能沿用上一轮的编号。"+
                "\n仅当已启用 Codex Stop 且未用工具或文件提交时，可在最终回答末尾用独立的 swt 代码块转交同一 JSON。");
        }

        public object Execute(string id,int rev,CollabInput input)
        {
            if(input==null)throw new InvalidDataException("缺少同步请求。");
            if(input.action=="connect"){
                if(!input.confirmed || folder!=null)throw new InvalidDataException("先确认同步范围或断开旧连接。");
                var key=Guid.NewGuid().ToString("N");
                try
                {
                    Project(key);
                    until=UnixNow+3600000;
                    autoApply=input.autoApply;
                    body=input.body;
                    world=id;
                    allowed=input.ids??new string[0];
                    var result=Publish(id,rev,"项目已准备，等待助手请求",null);
                    initialTicket=ticket;
                    return result;
                }
                catch(Exception)
                {
                    Dispose();
                    throw new InvalidDataException("无法创建协作项目。请检查本机临时目录，并最多选择 12 张卡片。");
                }
            }
            if(folder==null || (input.ticket!=ticket &&
                !(input.action=="disconnect" && input.ticket==initialTicket)))
                throw new InvalidDataException("请重新连接创作会话。");
            if(input.action=="disconnect"){
                if(!Disconnect())throw new InvalidDataException("已停止接收，请检查协作目录中的共享状态。");
                return true;
            }
            if(UnixNow>=until){Dispose();throw new InvalidDataException("本次连接已到期。");}
            CheckDir(folder);
            if(input.action=="refresh" && world!=null && world==id && rev>revision)
                return Publish(id,rev,"画布已更新，旧请求已失效",ticket);
            if(input.action=="receipt"){
                if(world!=null && id!=world)throw new InvalidDataException("世界已切换。");
                if(input.ids!=null)allowed=allowed.Concat(input.ids).Distinct().Take(12).ToArray();
                var outcome=input.confirmed?"已应用":"未应用";
                if(input.confirmed && input.applied!=null && input.applied.Length<input.proposed)
                    outcome="部分应用";
                return Publish(id,rev,outcome,ticket,input.confirmed?input.applied:null);
            }
            if(world!=id || revision!=rev)throw new InvalidDataException("画布版本变化，请重新同步。");
            if(input.action=="policy")return ChangeMode(id,rev,input);
            if(input.action=="hold" && autoApply)
                return Publish(id,rev,"本轮需要人工核对",null,null,true);
            if(input.action=="check"){
                if(input.autoApply && (!autoApply || !File.Exists(Path.Combine(folder,ticket+".json"))))
                    throw new InvalidDataException("自动应用已关闭或本轮请求已撤回。");
                return true;
            }
            if(input.action=="prefill" && input.confirmed && input.client=="chat")
                return Collab.DoubaoLink(folder,true);
            if(input.action=="image" && Collab.AcceptName(input.file))
                return Collab.Image(folder,input.file);
            if(input.action!="poll")throw new InvalidDataException("未知同步操作。");
            var proposal=Proposal();
            if(input.mode=="sync")return new {proposal,seen=File.Exists(Path.Combine(folder,"swt-read"))};
            return proposal;
        }

        object ChangeMode(string id,int rev,CollabInput input)
        {
            if(!input.confirmed || autoApply==input.autoApply)
                throw new InvalidDataException("请在 SWT 核对本次同步方式。");
            if(input.autoApply && File.Exists(Path.Combine(folder,ticket+".json")))
                throw new InvalidDataException("已有提案，请先核对或拒绝本轮，再开启自动应用。");
            autoApply=input.autoApply;
            try {
                if(held&&!autoApply)return Publish(id,rev,"本轮需要人工核对",null,null,true);
                return Publish(id,rev,autoApply?"已开启自动应用":"已恢复逐轮核对",ticket);
            }
            catch {
                autoApply=!input.autoApply;
                throw;
            }
        }

        string Proposal()
        {
            var file=ticket+".json";
            if(!File.Exists(Path.Combine(folder,file)))return null;
            try {return Read(folder,file);}
            catch(IOException) {return null;} // A file-writing client may still hold the proposal.
        }

        object Publish(string id,int rev,string status,string previous,string[] applied=null,bool keepTicket=false)
        {
            string data="{}";
            if(id!=null){
                var w=store.Open(id);
                if(w.revision!=rev||w.archived)throw new InvalidDataException("世界版本已变化。");
                allowed=allowed.Where(k=>w.graph.nodes.Any(n=>n.id==k)).ToArray();
                data=Collab.Materials(w,new CollabInput{ids=allowed,body=body,question="只处理本轮讨论中要求同步的结论。"});
            }
            var next=keepTicket?ticket:Guid.NewGuid().ToString("N");
            var schema=Collab.Prompt(next,data,false,true);
            if(id==null)schema+="\n本轮需在 JSON 顶层另加 world 字段，填写要创建的新世界名称。";
            if(schema.Length>48000)throw new InvalidDataException("同步材料过长，请减少卡片或取消正文。");
            var state=new {ticket=next,previous,status,applied=applied??new string[0],replyFile=next+".json",
                revision=rev,create=id==null,until,autoApply,schema};
            Write(Path.Combine(folder,"swt-state.json"),Json.Write(state),true);
            world=id; revision=rev; ticket=next;
            held=keepTicket;
            return new {folder,ticket,status,autoApply};
        }

        static Map State(string root)
        {
            var state=Json.Read<Map>(Read(root,"swt-state.json"));
            if(Convert.ToInt64(state["until"])<=UnixNow)throw new InvalidDataException();
            return state;
        }

        static object Submit(string root,string raw,string method)
        {
            var state=State(root);
            var value=Json.Read<Map>(raw);
            string key=state["ticket"] as string;
            Guid check;
            if(!Guid.TryParseExact(key,"N",out check) || !value.ContainsKey("ticket") ||
                !Object.Equals(value["ticket"],key) || (bool)state["create"]!=value.ContainsKey("world") ||
                (method=="swt_create_world"&&!value.ContainsKey("world")) ||
                (method=="swt_submit"&&value.ContainsKey("world")) || raw.Length>262144)
                throw new InvalidDataException("世界或版本不匹配。");
            try {Write(Path.Combine(root,key+".json"),raw);}
            catch(IOException){throw new InvalidDataException("已有本轮请求。");}
            return new {status="queued",ticket=key};
        }

        static object Invoke(string folder,string name,Map args)
        {
            try {
                if(name=="swt_state" && args.Count==0){
                    var state=State(folder);
                    var seen=Path.Combine(folder,"swt-read");
                    try {if(!File.Exists(seen))Write(seen,"MCP");}
                    catch(IOException) { /* Concurrent clients share the same read indicator. */ }
                    catch(UnauthorizedAccessException) { /* A read-only client can still read state. */ }
                    return state;
                }
                if((name=="swt_submit"||name=="swt_create_world") && args.Count==1 && args.ContainsKey("plan"))
                    return Submit(folder,(string)args["plan"],name);
            } catch(Exception) { /* Do not expose filesystem errors to remote models. */ }
            throw new InvalidDataException("请重新读取本轮状态。");
        }

        public static bool Relay(string[] args)
        {
            if(args.Length!=2 || (args[0]!="--swt-sync" && args[0]!="--swt-stop"))return false;
            var stop=args[0]=="--swt-stop";
            using(var input=new StreamReader(Console.OpenStandardInput(),Utf8))
            using(var output=new StreamWriter(Console.OpenStandardOutput(),Utf8){AutoFlush=true,NewLine="\n"})
            try{
                var root=Root(args[1]);
                if(stop){
                    var evt=Json.Read<Map>(input.ReadToEnd());
                    object value;
                    if(evt.ContainsKey("hook_event_name") && Object.Equals(evt["hook_event_name"],"Stop") &&
                        evt.TryGetValue("last_assistant_message",out value) && value is string){
                        var match=Regex.Match((string)value,@"(?:^|\n)\x60{3}swt\s*\r?\n([\s\S]{1,262144}?)\r?\n\x60{3}\s*\z");
                        if(match.Success)Submit(root,match.Groups[1].Value,"hook");
                    }
                } else {
                    var protocol=new McpProtocol(false,true);
                    string line;
                    while((line=input.ReadLine())!=null && line.Length<=1048576){
                        var reply=protocol.Receive(line,(name,data)=>Invoke(root,name,data));
                        if(!String.IsNullOrEmpty(reply))output.WriteLine(reply);
                    }
                }
            }catch(Exception){if(!stop)Environment.ExitCode=2;}
            finally {if(stop)output.WriteLine("{}");}
            return true;
        }

        public void Dispose() { Disconnect(); }

        bool Disconnect()
        {
            if(folder==null)return true;
            bool cleared=true;
            try{
                CheckDir(folder);
                File.Delete(Path.Combine(folder,"swt-state.json"));
            } catch(Exception){ cleared=false; }
            folder=ticket=world=initialTicket=null;
            autoApply=held=false;
            return cleared;
        }
    }
}

// One signed Codex CLI process, no shell command interpolation or session resume.
// The scoped request goes to stdin. Only completed assistant text crosses back.
using System;
using System.IO;
using System.Net;
using System.Text;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Swt
{
    sealed class CodexTurn : IDisposable
    {
        readonly Process process;
        readonly string folder;
        readonly Task<string> result;
        public static bool ValidModel(string model)
        {
            return model!=null && Regex.IsMatch(model,@"\A[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}\z");
        }

        // Pass only an explicit loopback HTTP proxy, never credentials, paths or the full environment.
        internal static string LocalProxy(Uri address)
        {
            if(address==null || !address.IsAbsoluteUri || address.Scheme!="http" ||
                (address.Host!="127.0.0.1" && address.Host!="localhost" &&
                    !(address.HostNameType==UriHostNameType.IPv6 && address.IsLoopback)) ||
                address.Port<=0 || address.UserInfo!="" || address.AbsolutePath!="/" ||
                address.Query!="" || address.Fragment!="")
                throw new InvalidDataException("未找到可用的 Windows 本机 HTTP 代理。请核对系统设置或取消本轮代理选项。");
            if(address.HostNameType==UriHostNameType.IPv6)return "http://[::1]:"+address.Port;
            return address.GetLeftPart(UriPartial.Authority);
        }

        internal static string WindowsProxy()
        {
            var target=new Uri("https://chatgpt.com");
            var system=WebRequest.GetSystemWebProxy();
            return LocalProxy(system.GetProxy(target));
        }

        internal static ProcessStartInfo Launch(string path,string model,string directory,string proxy=null)
        {
            if (model!=null && !ValidModel(model)) throw new InvalidDataException("请填入可用的 Codex 模型名。");
            string args="exec --ephemeral --ignore-user-config --no-read-memories --no-subagents "+
                "--sandbox read-only --web-search disabled --disable shell_tool --disable hooks "+
                "--disable plugins --disable apps --skip-git-repo-check --color never --json "+
                (model==null?"":"--model "+model+" ")+"-";
            var info=new ProcessStartInfo(path,args) {
                WorkingDirectory=directory,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=new UTF8Encoding(false,true),StandardErrorEncoding=Encoding.UTF8
            };
            info.EnvironmentVariables.Clear();
            foreach (var key in new[]{"SystemRoot","WINDIR","SystemDrive","USERPROFILE","LOCALAPPDATA",
                "APPDATA","TEMP","TMP","PROCESSOR_ARCHITECTURE","PROGRAMFILES","ComSpec"})
            {
                var value=Environment.GetEnvironmentVariable(key);
                if (!String.IsNullOrEmpty(value)) info.EnvironmentVariables[key]=value;
            }
            info.EnvironmentVariables["PATH"]=Environment.SystemDirectory;
            if(proxy!=null){
                info.EnvironmentVariables["HTTPS_PROXY"]=LocalProxy(new Uri(proxy));
                info.EnvironmentVariables["NO_PROXY"]="localhost,127.0.0.1,::1";
            }
            return info;
        }

        public CodexTurn(string path,string model,string prompt,string proxy)
        {
            if (!AgentDirectory.CodexCli(path)) throw new InvalidDataException("请重新检测经过签名的 Codex CLI。");
            folder=Path.Combine(Path.GetTempPath(),"SWT-turn-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            try
            {
                process=Process.Start(Launch(path,model,folder,proxy));
                result=Run(prompt);
            }
            catch (Exception)
            {
                Dispose();
                throw new InvalidDataException("未能启动 Codex CLI，请检查版本和登录状态。");
            }
        }

        static async Task Drain(StreamReader r)
        {
            var buffer=new char[4096];
            while (await r.ReadAsync(buffer,0,buffer.Length).ConfigureAwait(false)>0) { }
        }

        async Task<string> Run(string prompt)
        {
            try
            {
                var drain=Drain(process.StandardError);
                var bytes=new UTF8Encoding(false).GetBytes(prompt+"\n");
                await process.StandardInput.BaseStream.WriteAsync(bytes,0,bytes.Length).ConfigureAwait(false);
                process.StandardInput.Close();
                var answer="";
                bool complete=false;
                string line;
                while ((line=await process.StandardOutput.ReadLineAsync().ConfigureAwait(false))!=null)
                {
                    if (line.Length>1048576) return null;
                    var evt=Json.Read<Dictionary<string,object>>(line);
                    object type,item,value;
                    if (!evt.TryGetValue("type",out type)) continue;
                    if (Object.Equals(type,"turn.completed")) complete=true;
                    if (!Object.Equals(type,"item.completed") || !evt.TryGetValue("item",out item)) continue;
                    var data=item as Dictionary<string,object>;
                    if (data!=null && data.TryGetValue("type",out value) && Object.Equals(value,"agent_message")
                        && data.TryGetValue("text",out value)) answer=value as string;
                }
                await drain.ConfigureAwait(false);
                return complete && answer!=null && answer.Length<=262144 ? answer : null;
            }
            catch (Exception) { return null; } // Never propagate CLI diagnostics or raw account information.
        }

        public bool Finished { get {return result.IsCompleted && process.HasExited;} }
        public string Answer { get {return Finished && process.ExitCode==0 ? result.Result : null;} }

        public void Dispose()
        {
            if (process!=null)
            {
                try { if (!process.HasExited) process.Kill(); }
                catch (Exception) { /* Exit can race with cancellation. No request is retried. */ }
                process.Dispose();
            }
            try { Directory.Delete(folder); }
            catch (IOException) { /* Keep any unexpected files. Only remove an empty work directory. */ }
            catch (UnauthorizedAccessException) { /* Temporary directory still owned by a closing process. */ }
        }
    }
}

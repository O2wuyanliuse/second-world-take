// DSH launches this application's stdio relay. One random, same-user Windows pipe
// connects it to one live desktop grant. The relay never opens a world database.
using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Reflection;
using System.Threading.Tasks;
using System.Security.Principal;
using System.Security.AccessControl;

namespace Swt
{
    sealed class McpTransport : IDisposable
    {
        const string Variable="SWT_MCP_CHANNEL";
        static readonly Encoding Utf8=new UTF8Encoding(false,true);
        readonly string channel=Guid.NewGuid().ToString("N");
        readonly NamedPipeServerStream pipe;
        Task<string> next;
        StreamReader reader;
        StreamWriter writer;

        public McpTransport()
        {
            var acl=new PipeSecurity();
            acl.SetAccessRuleProtection(true,false);
            acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,
                PipeAccessRights.FullControl,AccessControlType.Allow));
            pipe=new NamedPipeServerStream("Swt-"+channel,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous,16384,65536,acl);
            next=Connect();
        }

        public object Declaration()
        {
            return new {name="swt",command=Assembly.GetEntryAssembly().Location,
                args=new[]{"--swt-mcp"},env=new[]{new {name=Variable,value=channel}}};
        }

        async Task<string> Connect()
        {
            await pipe.WaitForConnectionAsync().ConfigureAwait(false);
            reader=new StreamReader(pipe,Utf8,false,4096,true);
            writer=new StreamWriter(pipe,Utf8,4096,true) {NewLine="\n",AutoFlush=true};
            return await reader.ReadLineAsync().ConfigureAwait(false);
        }

        async Task<string> Reply(string response)
        {
            await writer.WriteLineAsync(response).ConfigureAwait(false);
            return await reader.ReadLineAsync().ConfigureAwait(false);
        }

        // Dispatch only on the host thread, where revision checks and SQLite are serialized.
        public void Pump(Func<string,string> dispatch)
        {
            if (next==null || !next.IsCompleted) return;
            string line=next.GetAwaiter().GetResult();
            next=line==null ? null : Reply(dispatch(line));
        }

        public void Dispose()
        {
            pipe.Dispose();
            if (next!=null) next.ContinueWith(t=>t.Exception.Handle(e=>true),TaskContinuationOptions.OnlyOnFaulted);
        }

        public static bool Relay(string[] args)
        {
            if (args.Length!=1 || args[0]!="--swt-mcp") return false;
            try
            {
                Guid key;
                if (!Guid.TryParseExact(Environment.GetEnvironmentVariable(Variable),"N",out key))
                    throw new InvalidDataException();
                var input=new StreamReader(Console.OpenStandardInput(),Utf8);
                var output=new StreamWriter(Console.OpenStandardOutput(),Utf8){NewLine="\n",AutoFlush=true};
                string line;
                while ((line=input.ReadLine())!=null)
                {
                    if (line.Length>65536) throw new InvalidDataException();
                    var reply=McpProtocol.Discover(line);
                    if (reply==null) break;
                    output.WriteLine(reply);
                }
                if (line==null) return true;
                using (var socket=new NamedPipeClientStream(".","Swt-"+key.ToString("N"),PipeDirection.InOut,
                    PipeOptions.None,TokenImpersonationLevel.Identification))
                {
                    socket.Connect(5000);
                    var fromHost=new StreamReader(socket,Utf8);
                    var toHost=new StreamWriter(socket,Utf8){NewLine="\n",AutoFlush=true};
                    do
                    {
                        if (line.Length>65536) throw new InvalidDataException();
                        toHost.WriteLine(line);
                        var response=fromHost.ReadLine();
                        if (response==null) break;
                        if (response.Length>0) output.WriteLine(response);
                    } while ((line=input.ReadLine())!=null);
                }
            }
            catch (Exception) { Environment.ExitCode=2; } // Keep stdout protocol-only, never print payloads.
            return true;
        }
    }
}

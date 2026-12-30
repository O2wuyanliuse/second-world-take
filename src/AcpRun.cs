// Desktop calls default to the simulator. Only a host can provide another transport.
using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Swt
{
    sealed class AcpRun : IDisposable
    {
        readonly object gate=new object();
        readonly string folder;
        readonly AcpClient client;
        readonly Func<string,ProcessStartInfo> launch;
        readonly Action cleanup;
        readonly int timeout;
        string failure;
        readonly Task worker;
        volatile bool cancelled, stopping;
        StreamWriter output;
        string approved;
        Action<string> record;
        string previous;
        bool releasing;
        internal bool Tracked { get { return record!=null; } }

        // Called only by the host. The ACP worker never touches SQLite.
        internal void Track(Action<string> save)
        {
            record=save;
            Observe();
        }

        internal RunStatus Observe()
        {
            RunStatus status;
            lock(gate)
            {
                status=new RunStatus {
                    state=releasing && client.State=="ready" ? "dispatching" : client.State,
                    failure=failure??client.Failure,stop=client.StopReason,submitted=client.Submitted,
                    requested=cancelled,cancelSent=client.CancelSent,confirmed=client.StopReason=="cancelled"
                };
            }
            if (record!=null)
            {
                string data=Json.Write(status);
                if (previous!=data) { record(data); previous=data; }
            }
            return status;
        }

        public AcpRun(string root) : this(root,null,null) {}

        internal AcpRun(string root,Func<string,ProcessStartInfo> launcher,string model,Action afterExit=null,
            object mcp=null,int? timeoutMs=null)
        {
            folder=Path.Combine(root,"task-"+Guid.NewGuid().ToString("N"));
            launch=launcher;
            cleanup=afterExit;
            timeout=timeoutMs ?? (launch==null ? 30000 : 120000);
            client=new AcpClient(line=>output.WriteLine(line),model,mcp);
            worker=Task.Run((Action)Run);
        }

        public string State { get { lock(gate) return client.State; } }
        public string Answer { get { lock(gate) return client.Answer; } }
        public bool Finished { get { lock(gate) return client.Finished; } }
        public string Failure { get { lock(gate) return failure ?? client.Failure; } }
        internal bool CancellationConfirmed
        {
            get { lock(gate) return client.CancelSent && client.StopReason=="cancelled"; }
        }

        internal string Diagnostics()
        {
            lock(gate) return Json.Write(new {client.Negotiated,client.NewSession,client.ModelConfirmed,
                client.Submitted,client.TextUpdates,client.CancelSent,client.StopReason,client.State});
        }

        public void Release(string prompt)
        {
            releasing=true;
            if (Tracked) Observe();
            lock(gate)
            {
                if (client.State=="ready" && !cancelled && !stopping) approved=prompt;
            }
        }

        public void Cancel()
        {
            lock(gate)
            {
                if (client.Finished || cancelled) return;
                cancelled=true;
            }
            if (Tracked) Observe();
        }

        ProcessStartInfo Simulator()
        {
            var start=new ProcessStartInfo(Assembly.GetEntryAssembly().Location,"--swt-acp-simulator") {
                UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=folder,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=new UTF8Encoding(false,true),StandardErrorEncoding=Encoding.UTF8
            };
            start.EnvironmentVariables.Clear();
            start.EnvironmentVariables["SystemRoot"]=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            start.EnvironmentVariables["TEMP"]=folder;
            start.EnvironmentVariables["TMP"]=folder;
            return start;
        }

        void Pump(Process child)
        {
            var timer=Stopwatch.StartNew();
            long cancelAt=-1;
            lock(gate) client.Initialize();
            var read=child.StandardOutput.ReadLineAsync();
            while (!stopping && !Finished)
            {
                lock(gate)
                {
                    if (cancelled && cancelAt<0) { cancelAt=timer.ElapsedMilliseconds; client.Cancel(); }
                    if (client.Finished) break;
                    if (!cancelled && approved!=null && client.State=="ready")
                    {
                        client.Prompt(approved);
                        approved=null;
                    }
                    if (timer.ElapsedMilliseconds>timeout ||
                        (cancelAt>=0 && timer.ElapsedMilliseconds-cancelAt>(launch==null ? 3000 : 15000)))
                        throw new TimeoutException();
                }
                if (!read.Wait(30)) continue;
                var line=read.Result;
                if (line==null) throw new EndOfStreamException();
                lock(gate) client.Receive(line,folder);
                if (!Finished) read=child.StandardOutput.ReadLineAsync();
            }
        }

        void Run()
        {
            try
            {
                Directory.CreateDirectory(folder);
                using (var child=new Process {StartInfo=launch==null ? Simulator() : launch(folder)})
                {
                    child.Start();
                    try
                    {
                        child.BeginErrorReadLine();
                        output=new StreamWriter(child.StandardInput.BaseStream,new UTF8Encoding(false)) {
                            AutoFlush=true,NewLine="\n"
                        };
                        Pump(child);
                    }
                    finally
                    {
                        try { child.StandardInput.Close(); }
                        finally { if (!child.WaitForExit(launch==null ? 500 : 3000)) child.Kill(); }
                    }
                }
            }
            catch (Exception ex)
            {
                // Disconnection after dispatch is ambiguous. Do not expose remote output or retry.
                lock(gate)
                {
                    if (!client.Finished) failure=ex is TimeoutException ? "timeout" : "connection";
                    client.BreakConnection();
                }
            }
            finally
            {
                try
                {
                    if (cleanup!=null) cleanup();
                    else if (Directory.Exists(folder)) Directory.Delete(folder,false);
                }
                catch (IOException) { Trace.WriteLine("SWT: retained task directory"); }
                catch (UnauthorizedAccessException) { Trace.WriteLine("SWT: task directory not writable"); }
            }
        }

        public void Dispose()
        {
            stopping=true;
            if (!worker.IsCompleted) worker.Wait(launch==null ? 1200 : 4500);
            if (Tracked) Observe();
        }
    }
}

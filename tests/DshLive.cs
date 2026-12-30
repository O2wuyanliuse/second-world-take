// Explicit real-account test only. Never run by build, check, browser or desktop smoke.
// Arguments: the installed dsh.cmd, a dedicated authenticated DSH_HOME, and an explicit test mode.
using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Threading;

namespace Swt.Tests
{
    static class DshLive
    {
        const string Account = "[\"deepseek-account\",\"deepseek-flash\"]";

        static ProcessStartInfo Start(string cli,string home,string cwd)
        {
            string root=Path.GetFullPath(Path.Combine(Path.GetDirectoryName(cli),@"..\..\..\.."));
            string exe=Path.Combine(root,"DeepSeek Harness.exe");
            string entry=Path.Combine(root,@"resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js");
            string path=Path.Combine(root,@"resources\runtime\cli\bin\dsh.cmd");
            if (!String.Equals(path,cli,StringComparison.OrdinalIgnoreCase) || !File.Exists(exe) ||
                !File.Exists(Path.Combine(root,@"resources\app.asar")) || !File.Exists(path))
                throw new InvalidDataException("Unexpected desktop launcher.");
            // Same arguments as the packaged Windows launcher, without a shell or another process to orphan.
            var info=new ProcessStartInfo(exe,"--expose-internals \""+entry+"\" --profile acp") {
                UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=cwd,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=new UTF8Encoding(false,true),StandardErrorEncoding=Encoding.UTF8
            };
            info.EnvironmentVariables.Clear();
            foreach (string key in new[]{"SystemRoot","SystemDrive","WINDIR","ComSpec","PROCESSOR_ARCHITECTURE"})
            {
                var value=Environment.GetEnvironmentVariable(key);
                if (!String.IsNullOrEmpty(value)) info.EnvironmentVariables[key]=value;
            }
            info.EnvironmentVariables["PATH"]=Environment.SystemDirectory;
            foreach (string key in new[]{"TMP","TEMP","USERPROFILE","HOME","APPDATA","LOCALAPPDATA"})
                info.EnvironmentVariables[key]=home;
            info.EnvironmentVariables["DSH_HOME"]=home;
            info.EnvironmentVariables["ELECTRON_RUN_AS_NODE"]="1";
            return info;
        }

        static int Test(string cli,string home,bool cancel)
        {
            string root=Path.Combine(Path.GetDirectoryName(home),"swt-acp-work");
            string prompt=cancel ?
                "Fictional test only. No tools, files or searches. Write a numbered list of 40 short fictional harbor names, one per line, starting with SWT-HARBOR." :
                "Fictional test only. No tools, files or searches. Reply exactly SWT-ACP-TEST.";
            using (var run=new AcpRun(root,dir=>Start(cli,home,dir),Account))
            {
                var timer=Stopwatch.StartNew();
                bool released=false;
                bool requested=false;
                while (!run.Finished && timer.ElapsedMilliseconds<80000)
                {
                    if (!released && run.State=="ready")
                    {
                        run.Release(prompt);
                        released=true;
                    }
                    // DSH can publish the first visible text only after the answer is complete.
                    if (cancel && !requested && run.State=="running")
                    {
                        requested=true;
                        Thread.Sleep(400);
                        run.Cancel();
                    }
                    Thread.Sleep(25);
                }
                Console.WriteLine(run.Diagnostics());
                bool ok=cancel ? run.CancellationConfirmed :
                    run.State=="done" && run.Answer.Trim()=="SWT-ACP-TEST";
                Console.WriteLine(ok ? "PASS" : "INCOMPLETE");
                return ok ? 0 : 1;
            }
        }

        static int Fixture(string profile)
        {
            var host=new DshHost(profile,false,profile);
            if (!host.Detect()) { Console.WriteLine("No installed desktop host"); return 2; }
            var catalog=host.Models();
            var route=catalog.Resolve(catalog.Default,true,true);
            if (route.Provider!="swt-fixture" || route.Name!="swt-tiny" || route.KeyRef!=null) return 2;
            using (var run=host.Begin(profile,route))
            {
                var timer=Stopwatch.StartNew();
                bool sent=false;
                while (!run.Finished && timer.ElapsedMilliseconds<45000)
                {
                    if (!sent && run.State=="ready")
                    {
                        run.Release("Fictional localhost test. Reply with SWT-LOCAL-OK.");
                        sent=true;
                    }
                    Thread.Sleep(25);
                }
                Console.WriteLine(run.Diagnostics()+" "+run.Failure);
                return run.State=="done" && run.Answer.Trim()=="SWT-LOCAL-OK" ? 0 : 1;
            }
        }

        public static int Main(string[] args)
        {
            if (args.Length==2 && args[0]=="--fixture") return Fixture(Path.GetFullPath(args[1]));
            if (args.Length!=3 || (args[2]!="--live-cancel" && args[2]!="--live-reply")) return 2;
            var home=Path.GetFullPath(args[1]).TrimEnd('\\');
            var normal=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".dsh");
            if (!Directory.Exists(home) || String.Equals(home,normal,StringComparison.OrdinalIgnoreCase)) return 2;
            return Test(Path.GetFullPath(args[0]),home,args[2]=="--live-cancel");
        }
    }
}

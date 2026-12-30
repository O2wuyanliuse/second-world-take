// Only compiled into the isolated WebView2 test host. Never reads the preview profile.
using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Swt
{
    sealed partial class Desktop
    {
        const string Report = "build/startup-test.txt";
        int phase;
        string trace;

        void StartupLog(string message)
        {
            if (trace == null) trace = Path.Combine(home, "startup-events.txt");
            File.AppendAllText(trace,DateTime.UtcNow.ToString("o")+" phase="+phase+" ready="+ready+" "+message+"\n");
        }

        void ObserveStartup(CoreWebView2Environment env, CoreWebView2 core)
        {
            var pid = core.BrowserProcessId;
            StartupLog("WebView2 PID " + pid);
            core.NavigationCompleted += (s,e) => StartupLog("Navigation " + pid + " " + e.IsSuccess + " " + e.WebErrorStatus);
            core.ProcessFailed += (s,e) => StartupLog("ProcessFailed " + pid + " " + e.ProcessFailedKind);
            env.BrowserProcessExited += (s,e) => StartupLog("BrowserProcessExited " + pid + " " + e.BrowserProcessExitKind);
        }

        static void SeedOldLibrary(string root)
        {
            if (Environment.GetEnvironmentVariable("SWT_TEST_LOST_CORE")!="1") return;
            using (var db=new Database(Path.Combine(root,"worlds.sqlite")))
                foreach (var line in File.ReadAllLines("tests/v19.sql")) db.Sql(line);
        }

        void Baseline()
        {
            var host=System.Diagnostics.Process.GetCurrentProcess();
            var elapsed=(DateTime.UtcNow-host.StartTime.ToUniversalTime()).TotalMilliseconds;
            var env=web.CoreWebView2.Environment;
            var processes=env.GetProcessInfos();
            long working=host.WorkingSet64, committed=host.PrivateMemorySize64;
            foreach (var info in processes)
                using (var child=System.Diagnostics.Process.GetProcessById(info.ProcessId))
                {
                    working+=child.WorkingSet64;
                    committed+=child.PrivateMemorySize64;
                }
            File.AppendAllText(Report,String.Format(
                "Ready {0:0} ms, host+{1} WebView2 processes, working set {2}, private bytes {3}, runtime {4}\n",
                elapsed,processes.Count,working,committed,env.BrowserVersionString));
        }

        async Task VerifyHome()
        {
            StartupLog("Check home");
            if (!ready || failed || web.IsDisposed || web.CoreWebView2 == null)
                throw new Exception("WebView2 unavailable before home check. See " + trace);
            var visible = await web.CoreWebView2.ExecuteScriptAsync(
                "document.querySelector('#hero .create')?.offsetWidth>0 && !document.getElementById('demo')");
            StartupLog("Home visible " + visible);
            if (!ready || failed) throw new Exception("WebView2 lost during home check. See " + trace);
            if (visible != "true") throw new Exception("Home element missing or hidden. See " + trace);
            if (Environment.GetEnvironmentVariable("SWT_TEST_LOST_CORE")=="1")
            {
                var upgraded=await web.CoreWebView2.ExecuteScriptAsync(
                    "document.querySelector('#upgradeNotice:not([hidden])')?.innerText.includes('19 → "+WorldStore.Format+"')");
                if (upgraded!="true" || Directory.GetFiles(home,"*.v19-*.bak").Length!=1)
                    throw new Exception("Missing migration receipt or backup");
                File.AppendAllText(Report,"PASS T46 upgraded v19 library and verified backup notice\n");
            }
        }

        async Task CheckFinalWrite()
        {
            var core = web.CoreWebView2;
            await core.ExecuteScriptAsync("document.querySelector('#hero .create').click();" +
                "document.querySelector('#fields input').value='虚构空世界';document.getElementById('form').requestSubmit()");
            for (int i = 0; i < 50; ++i)
            {
                if (await core.ExecuteScriptAsync("!document.getElementById('editor').hidden") == "true") break;
                await Task.Delay(100);
            }
            var rows = Json.Read<Request[]>(Json.Write(bridge.Execute(new Request { op = "catalog" })));
            if (rows.Length != 1) throw new Exception("Expected one blank world");
            FormClosed += (s, e) => {
                var w = (World)bridge.Execute(new Request { op = "open", id = rows[0].id });
                if (w.view.draft != "末次草稿" || ready || !closing) Environment.ExitCode = 3;
                else File.AppendAllText(Report, "PASS close acknowledged and draft persisted\n");
            };
            await core.ExecuteScriptAsync("const d=document.getElementById('draft');d.value='末次草稿';d.dispatchEvent(new InputEvent('input'))");
            Close();
        }

        async void CheckStartup()
        {
            try
            {
                if (++phase == 1)
                {
                    File.WriteAllText(Report, "WebView2 PID " + web.CoreWebView2.BrowserProcessId + "\n" +
                        "Events " + Path.GetFileName(home) + "/startup-events.txt\n");
                    Baseline();
                    await Task.Delay(10500);
                    await VerifyHome();
                    using (var file = File.Create("build/startup-home.png"))
                        await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, file);
                    File.AppendAllText(Report, "PASS home at 10.5s\n");
                    if (Environment.GetEnvironmentVariable("SWT_TEST_LOST_CORE") == "1")
                    {
                        // Close only the isolated control. Wait for WebView2's own browser-exit event.
                        web.Dispose();
                        for (int i = 0; i < 100 && !failed; ++i) await Task.Delay(100);
                        File.AppendAllText(Report, "Browser exit event: " + status.Text.Split('\n')[2] + "\n");
                    }
                    else Unavailable(web, CoreWebView2ProcessFailedKind.BrowserProcessExited.ToString());
                    if (ready || closing || web.Visible || !retry.Visible || !status.Visible)
                        throw new Exception("Missing recovery controls");
                    File.AppendAllText(Report, "PASS native recovery controls\n");
                    retry.PerformClick();
                    return;
                }
                await Task.Delay(500);
                var events = File.ReadAllText(trace);
                if (!events.Contains("Navigation ") || !events.Contains("Home visible true") ||
                    !events.Contains("Unavailable ") || (Environment.GetEnvironmentVariable("SWT_TEST_LOST_CORE") == "1"
                    && !events.Contains("BrowserProcessExited ")))
                    throw new Exception("Incomplete startup diagnostics. See " + trace);
                File.AppendAllText(Report, "PASS startup diagnostics\n");
                if (Environment.GetEnvironmentVariable("SWT_TEST_LOST_CORE") == "1")
                {
                    web.Dispose();
                    if (web.CoreWebView2 != null || !ready) throw new Exception("Missing null core race");
                    FormClosed += (s, e) => File.AppendAllText(Report, "PASS retry and close without core\n");
                    Close();
                }
                else await CheckFinalWrite();
            }
            catch (Exception ex) { StartupLog("FAIL " + ex.Message); Fatal(ex); ready = false; Close(); }
        }
    }
}

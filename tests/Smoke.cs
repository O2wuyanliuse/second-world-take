using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Swt
{
    sealed partial class Desktop
    {
        int discardPrompts;
        bool unexpectedPrompt;

        // A test-only desktop has no operator. Exercise cancel, then discard, only for this edit.
        void ObserveDiscard(CoreWebView2 core)
        {
            core.Settings.AreDefaultScriptDialogsEnabled = false;
            core.ScriptDialogOpening += (sender, args) =>
            {
                if (args.Kind != CoreWebView2ScriptDialogKind.Confirm ||
                    !args.Message.StartsWith("放弃还没保存的关系修改？", StringComparison.Ordinal))
                {
                    unexpectedPrompt = true;
                    return;
                }
                discardPrompts++;
                if (discardPrompts == 2) args.Accept();
            };
        }

        async Task DropFixture()
        {
            string path = Path.Combine(home, "云渡.SWT");
            File.WriteAllBytes(path, Convert.FromBase64String(File.ReadAllText("tests/v6-backup.b64")));
            await web.CoreWebView2.ExecuteScriptAsync("window.smokeResult = ''");
            foreach (var type in new[] { "dragEnter", "dragOver", "drop" })
            {
                var args = new { type, x = 350, y = 350,
                    data = new { items = new object[0], files = new[] { path }, dragOperationsMask = 1 } };
                await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchDragEvent", Json.Write(args));
            }
        }

        async Task CaptureFrame(string name)
        {
            using (var file = File.Create(Path.Combine("build", name + ".png")))
                await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, file);
        }

        async void BeginSmoke()
        {
            try
            {
                await Task.Delay(450);
                await CaptureFrame("home");
                await web.CoreWebView2.ExecuteScriptAsync(File.ReadAllText("tests/demo.js"));
                await web.CoreWebView2.ExecuteScriptAsync(File.ReadAllText("tests/smoke.js"));
                for (int i = 0; i < 120; i++)
                {
                    await Task.Delay(120);
                    string state = await web.CoreWebView2.ExecuteScriptAsync("window.smokeResult || ''");
                    if (state == "\"\"") continue;
                    if (state == "\"DROP\"")
                    {
                        await CaptureFrame("materials");
                        await DropFixture();
                        continue;
                    }
                    await CaptureFrame("canvas");
                    if (state.Contains("PASS") && (unexpectedPrompt || discardPrompts != 2))
                        throw new InvalidOperationException("Unexpected dialog or missing relation discard confirmation.");
                    File.WriteAllText("build/smoke-result.txt", state);
                    if (!state.Contains("PASS")) Environment.ExitCode = 2;
                    return;
                }
                throw new TimeoutException("UI smoke timed out.");
            }
            catch (Exception ex) { Fatal(ex); }
            finally { ready = false; Close(); }
        }
    }
}

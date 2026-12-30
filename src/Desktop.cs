using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Swt
{
    sealed partial class Desktop : Form
    {
        const string Origin = "https://swt.invalid/";
        WebView2 web;
        readonly Button retry = new Button();
        readonly Label status = new Label();
        readonly Timer startup = new Timer { Interval = 30000 };
        readonly string home;
        readonly Bridge bridge;
        bool ready, closing, failed;

        [DllImport("user32.dll")]
        static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [STAThread]
        public static void Main(string[] args)
        {
            if (SyncFolder.Relay(args) || McpTransport.Relay(args)) return;
            if (PracticeAgent.Start(args)) return;
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles();
#if PRODUCTION
            bool offline=true;
            string root;
            try { root=ReleaseData(AppDomain.CurrentDomain.BaseDirectory); }
            catch(Exception ex) { Fatal(ex); return; }
#elif FIRST_USE_TRIAL
            bool offline=true;
            string location=AppDomain.CurrentDomain.BaseDirectory;
            var program=new DirectoryInfo(location);
            if (program.Name=="程序" && program.Parent!=null && program.Parent.Name=="SWT-本地候选" &&
                File.Exists(Path.Combine(location,".swt-managed-rc")) &&
                File.Exists(Path.Combine(program.Parent.FullName,".swt-managed-rc"))) location=program.Parent.FullName;
            string root = Path.Combine(location, "首用试用数据");
#elif PRACTICE
            bool offline=MessageBox.Show("要用离线模拟助手验收吗？\n\n是：固定示例回复，约 10 秒，方便切换和取消。不连接 DSH。\n否：使用本机 DSH，确认发送后可能消耗额度。\n\n两种模式的练习数据分别保存。",
                "SWT · 联合试用",MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes;
            string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,offline ? "离线演练数据" : "练习数据");
#else
            bool offline=false;
            string root = Path.Combine(Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData), "SecondWorldTake-v0.3-Preview");
#endif
#if UI_TEST || STARTUP_TEST
            root = Path.GetFullPath(Path.Combine("build", "smoke-" + Guid.NewGuid().ToString("N")));
#endif
            try
            {
                Directory.CreateDirectory(root);
#if STARTUP_TEST
                SeedOldLibrary(root);
#endif
                using (var guard = new FileStream(Path.Combine(root, "instance.lock"),
                    FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
                using (var store = new WorldStore(Path.Combine(root, "worlds.sqlite")))
                using (var window = new Desktop(root, store,offline))
                    Application.Run(window);
            }
            catch (Exception ex) { Fatal(ex); }
        }

#if PRODUCTION
        static string ReleaseData(string path)
        {
            var dir=new DirectoryInfo(path);
            const string marker=".swt-managed";
            const string identity="Second World Take managed 1";
            var local=Path.Combine(dir.FullName,marker);
            bool installed=dir.Name=="程序" && dir.Parent!=null && dir.Parent.Name=="Second World Take";
            if(File.Exists(local) || (installed && File.Exists(Path.Combine(dir.Parent.FullName,marker))))
            {
                if(!installed || File.ReadAllText(local)!=identity ||
                   File.ReadAllText(Path.Combine(dir.Parent.FullName,marker))!=identity)
                    throw new IOException("请从正式安装目录的「程序」启动，勿运行历史备份中的程序。");
                dir=dir.Parent;
            }
            var data=Path.Combine(dir.FullName,"作品数据");
            if(Directory.Exists(data) && (File.GetAttributes(data)&FileAttributes.ReparsePoint)!=0)
                throw new IOException("作品数据目录不能是链接。请保留原件并检查位置。");
            return data;
        }
#endif

        static void Fatal(Exception ex)
        {
#if UI_TEST || STARTUP_TEST
            File.WriteAllText("build/smoke-error.txt", ex.ToString());
            Environment.ExitCode = 1;
#else
            var upgrade=ex.Data["swtUpgrade"] as string;
            var message=upgrade ?? "未能启动。请检查 SWT 是否已运行、数据目录权限及 Edge WebView2 运行时。";
            MessageBox.Show(message+"\n\n"+ex.Message, "SWT", MessageBoxButtons.OK, MessageBoxIcon.Error);
#endif
        }

        Desktop(string root, WorldStore store,bool offline)
        {
            home = root;
            bridge = new Bridge(store, this,practiceOffline:offline);
#if PRODUCTION
            Text = "Second World Take 1.0.0  /  这个世界，再来一条。";
#elif PRACTICE
            Text = offline ? "SWT  1.0 RC12   /   默认离线模拟助手 · 实机协作需确认" : "SWT   /   真实 DSH · 隔离试用";
#else
            Text = "SWT   /   这个世界，再来一条。";
#endif
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1390, 900);
            MinimumSize = new Size(840, 620);
            WindowState = FormWindowState.Maximized;
            BackColor = Color.FromArgb(17, 18, 20);
            status.Dock = DockStyle.Fill;
            status.TextAlign = ContentAlignment.MiddleCenter;
            status.ForeColor = Color.White;
            status.Font = new Font("Microsoft YaHei UI", 11);
            retry.Text = "重新加载首页";
            retry.BackColor = Color.FromArgb(148, 224, 204);
            retry.Dock = DockStyle.Bottom;
            retry.Height = 48;
            retry.Visible = false;
            retry.Click += Start;
            Controls.Add(status);
            Controls.Add(retry);
            startup.Tick += (s, e) => Unavailable(web, "启动超时");
            FormClosed += (s, e) => startup.Dispose();
#if UI_TEST
            Opacity = 0;
            ShowInTaskbar = false;
#endif
            Shown += Start;
            FormClosing += FlushOnClose;
        }

        async void Start(object sender, EventArgs args)
        {
            failed = false;
            retry.Visible = false;
            status.Text = "正在打开 SWT…";
            var previous = web;
            var view = web = new WebView2 { DefaultBackgroundColor = BackColor, Dock = DockStyle.Fill };
            if (previous != null) previous.Dispose();
            Controls.Add(view);
            view.BringToFront();
            startup.Start();
            try
            {
                var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui");
                if (!File.Exists(Path.Combine(dir, "index.html")))
                    throw new FileNotFoundException("缺少 ui 文件夹。请解压完整安装目录。");
                // Limit the graphics workaround to this app's WebView2 environment.
                var options = new CoreWebView2EnvironmentOptions("--disable-gpu");
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(home, "WebView"), options);
                if (!Active(view)) return;
                await view.EnsureCoreWebView2Async(environment);
                if (!Active(view)) return;
                var core = view.CoreWebView2;
                if (core == null) { Unavailable(view, "WebView2 未连接"); return; }
#if STARTUP_TEST
                ObserveStartup(environment,core);
#endif
                environment.BrowserProcessExited += (s, e) => Unavailable(view, "WebView2 浏览器已退出");
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
#if UI_TEST
                ObserveDiscard(core);
#endif
                core.SetVirtualHostNameToFolderMapping("swt.invalid", dir, CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting += (s, e) => e.Cancel = e.Uri != Origin + "index.html";
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.WebMessageReceived += (s, e) => { if (Active(view)) Receive(view, e); };
                core.NavigationCompleted += (s, e) => {
                    if (!e.IsSuccess) Unavailable(view, "页面加载失败 · " + e.WebErrorStatus);
                };
                core.ProcessFailed += (s, e) => {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                        Unavailable(view, e.ProcessFailedKind.ToString());
                };
#if FIRST_USE_TRIAL || PRODUCTION
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "document.addEventListener('DOMContentLoaded',()=>document.querySelectorAll('.offlineMark').forEach(e=>e.hidden=false))");
                if (!Active(view)) return;
#endif
                core.Navigate(Origin + "index.html");
            }
            catch (Exception ex) { Unavailable(view, ex.Message); }
        }

        bool Active(WebView2 view)
        {
            return !IsDisposed && !Disposing && web == view && !failed;
        }

        void Unavailable(WebView2 view, string reason)
        {
            if (!Active(view)) return;
#if STARTUP_TEST
            StartupLog("Unavailable " + reason);
#endif
            startup.Stop();
            failed = true;
            ready = closing = false;
            status.Text = "SWT 暂时无法显示界面\n\n" + reason +
                "\n请重新加载首页或关闭窗口。尚未保存的编辑可能丢失。\n若反复出现，请检查 WebView2 运行时或屏幕叠加工具。";
            if (!view.IsDisposed) view.Visible = false;
            retry.Visible = true;
        }

        bool Send(WebView2 view, string message, bool flush = false)
        {
            if (!Active(view)) return false;
            try
            {
                var core = view.CoreWebView2;
                if (core != null)
                {
                    if (flush) core.PostWebMessageAsString(message);
                    else core.PostWebMessageAsJson(message);
                    return true;
                }
            }
            catch (InvalidOperationException) { }
            catch (COMException) { }
            Unavailable(view, "WebView2 连接中断");
            return false;
        }

        void Receive(WebView2 view, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (e.Source != Origin + "index.html") return;
            Request r = null;
            try
            {
                r = Json.Read<Request>(e.WebMessageAsJson);
                if (r.op == "ready")
                {
                    startup.Stop();
                    ready = true;
#if UI_TEST
                    BeginSmoke();
#elif STARTUP_TEST
                    CheckStartup();
#endif
                    return;
                }
                if (r.op == "flushed")
                {
                    if (closing) { ready = false; BeginInvoke(new Action(Close)); }
                    return;
                }
                if (r.op == "keepOpen") { closing = false; return; }
                object result;
                if (r.op == "dropBackup" || r.op=="independentFile" || r.op=="exchangeRead" || r.op=="exchangeImport")
                {
                    var objects = e.AdditionalObjects;
                    var file = objects != null && objects.Count == 1 ? objects[0] as CoreWebView2File : null;
                    if (file == null || String.IsNullOrEmpty(file.Path))
                        throw new InvalidDataException("请重新选择单个本地文件。");
                    result = r.op=="independentFile" ? bridge.Supplement(r,file.Path) :
                        r.op=="dropBackup" ? bridge.RestoreFile(file.Path) : bridge.ReadExchange(r,file.Path);
                }
                else result = bridge.Execute(r);
                Send(view, Json.Write(new { token = r.token, result }));
            }
            catch (Exception ex)
            {
                var error = new { token = r == null ? -1 : r.token, error = ex.Message };
                Send(view, Json.Write(error));
            }
        }

        void FlushOnClose(object sender, FormClosingEventArgs e)
        {
            if (!ready) return;
            if (closing)
            {
                e.Cancel = MessageBox.Show("保存尚未完成。强制退出可能丢失未保存修改，仍然退出？",
                    "SWT", MessageBoxButtons.YesNo) != DialogResult.Yes;
                return;
            }
            closing = true;
            e.Cancel = Send(web, "flush", true);
        }
    }
}

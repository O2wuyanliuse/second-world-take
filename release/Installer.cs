// Per-folder installation. Swap programs on the same volume and never move the library.
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

namespace Swt.Install
{
    internal static class Versions
    {
#if PRODUCTION
        internal const string Product="Second World Take";
        internal const string Data="作品数据";
        internal const string Marker=".swt-managed";
        internal const string Identity="Second World Take managed 1";
#else
        internal const string Product="SWT-本地候选";
        internal const string Data="首用试用数据";
        internal const string Marker=".swt-managed-rc";
        internal const string Identity="SWT portable managed RC 1";
#endif
        internal const string Active="程序";
        internal const string Previous="上一版";

        static void Local(string folder)
        {
            if (Directory.Exists(folder) && (File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)
                throw new IOException("请选择普通本机目录。");
        }

        static void Check(string dir)
        {
            Local(dir);
            var marker=Path.Combine(dir,Marker);
            if (!File.Exists(marker) || File.ReadAllText(marker)!=Identity ||
                !File.Exists(Path.Combine(dir,"SWT.exe")) || !File.Exists(Path.Combine(dir,"ui","index.html")))
                throw new IOException("程序目录不完整或不由本工具管理。请保留现有目录，改用空目录。");
        }

        static string Digest(Stream input)
        {
            using (input)
            using (var hash=SHA256.Create()) return Convert.ToBase64String(hash.ComputeHash(input));
        }

        static string Stage(string root,Stream zip)
        {
            var temp=Path.Combine(root,"准备-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);
            using (var payload=new ZipArchive(zip,ZipArchiveMode.Read))
                foreach (var item in payload.Entries)
                {
                    var parts=item.FullName.Split('/');
                    if (parts.Length<2 || parts[0]!="SWT" ||
                        parts.Any(s=>s.Length==0 || s=="." || s==".." || s.Contains("\\") || s.Contains(":")))
                        throw new InvalidDataException("程序清单无效。");
                    var path=Path.Combine(temp,Path.Combine(parts.Skip(1).ToArray()));
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using (var source=item.Open())
                    using (var dest=new FileStream(path,FileMode.CreateNew,FileAccess.Write))
                        source.CopyTo(dest);
                    if (Digest(item.Open())!=Digest(File.OpenRead(path))) throw new IOException("写入检查失败。");
                }
            File.WriteAllText(Path.Combine(temp,Marker),Identity);
            Check(temp);
            return temp;
        }

        internal static void Apply(string parent,string mode,Stream zip)
        {
            var root=Path.Combine(Path.GetFullPath(parent),Product);
            Local(parent);
            Local(root);
            var key=Path.Combine(root,Marker);
            if (!Directory.Exists(root))
            {
                if (mode!="安装或更新") throw new IOException("未找到已安装的程序。");
                Directory.CreateDirectory(root);
                File.WriteAllText(key,Identity);
            }
            if (!File.Exists(key) || File.ReadAllText(key)!=Identity) throw new IOException("同名目录已存在，请换一个位置。");
            var data=Path.Combine(root,Data);
            Local(data);
            Directory.CreateDirectory(data);
            using (var guard=new FileStream(Path.Combine(data,"instance.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None))
                Switch(root,mode,zip);
        }

        static void Switch(string root,string mode,Stream zip)
        {
            var active=Path.Combine(root,Active);
            var previous=Path.Combine(root,Previous);
            var archive=Path.Combine(root,"保留-"+Guid.NewGuid().ToString("N"));
            bool current=Directory.Exists(active);
            if (current) Check(active);
            if (Directory.Exists(previous)) Check(previous);
            if (mode=="卸载并保留数据")
            {
                Check(active);
                Directory.Move(active,archive);
                return;
            }
            if (mode!="安装或更新" && mode!="回退程序") throw new InvalidDataException("未知操作。");
            bool rollback=mode=="回退程序";
            if (rollback) Check(previous);
            var next=rollback?previous:Stage(root,zip);
            if (!current) { Directory.Move(next,active); return; }
            if (!rollback && Directory.Exists(previous)) Directory.Move(previous,archive);
            var old=rollback?archive:previous;
            Directory.Move(active,old);
            try { Directory.Move(next,active); }
            catch { Directory.Move(old,active); throw; }
            if (rollback)
            {
                try { Directory.Move(old,previous); }
                catch {
                    Directory.Move(active,previous);
                    Directory.Move(old,active);
                    throw;
                }
            }
        }
    }

#if !INSTALL_TEST
    static class Installer
    {
        [STAThread]
        public static void Main(string[] args)
        {
#if PRODUCTION
            if(args.Length!=0)
            {
                // Explicit unattended first install only. Never update an existing directory here.
                try {
                    if(args.Length!=2 || args[0]!="--install-new" || !Path.IsPathRooted(args[1]) ||
                       !Directory.Exists(args[1]) || Directory.EnumerateFileSystemEntries(args[1]).Any())
                        throw new IOException();
                    using(var zip=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                        Versions.Apply(args[1],"安装或更新",zip);
                } catch { Environment.ExitCode=2; }
                return;
            }
#endif
            Application.EnableVisualStyles();
            var window=new Form { Text="SWT 1.0.0 · 本地安装与维护",Width=560,Height=290,
                StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog };
            window.Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            var panel=new FlowLayoutPanel {Dock=DockStyle.Fill,Padding=new Padding(18)};
            panel.Controls.Add(new Label {Width=490,Height=135,Text=
                "选择一个本机可写目录。安装后运行 "+Versions.Product+"\\程序\\SWT.exe。\n\n"+
                "需要 Windows x64、.NET Framework 4.7.2 或更高版本、系统 SQLite 和 WebView2。默认离线。可按次启用真实助手和项目协作。\n\n"+
                "更新前请退出 SWT 并保留备份。回退只切换程序，不降级资料库。卸载会将程序移入保留目录，资料和备份原地保留。"});
            foreach (string action in new[]{"安装或更新","回退程序","卸载并保留数据"})
            {
                var button=new Button {Text=action,Width=150,Height=38};
                button.Click+=(sender,evt)=>Choose(window,action);
                panel.Controls.Add(button);
            }
            window.Controls.Add(panel);
            Application.Run(window);
        }

        static void Choose(Form owner,string action)
        {
            using (var pick=new FolderBrowserDialog {Description="选择安装时的上级目录，工具会在此查找或创建 "+Versions.Product+"。"})
            {
                if (pick.ShowDialog(owner)!=DialogResult.OK) return;
                string target=Path.Combine(pick.SelectedPath,Versions.Product);
                if (MessageBox.Show(owner,action+"？\n"+target,"核对位置",MessageBoxButtons.OKCancel)!=DialogResult.OK) return;
                try
                {
                    using (var zip=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                        Versions.Apply(pick.SelectedPath,action,zip);
                    MessageBox.Show(owner,action+"完成。\n"+target+
                        (action=="卸载并保留数据"?"\n作品仍在「"+Versions.Data+"」中。":"\n请打开「程序」中的 SWT.exe。"));
                    owner.Close();
                }
                catch (Exception ex) { MessageBox.Show(owner,"请确认 SWT 已退出、位置正确且可写。\n"+ex.Message); }
            }
        }
    }
#endif
}

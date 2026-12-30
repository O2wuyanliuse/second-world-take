// Identify known local entry points. Discovery never launches them or opens account data.
// Only the host keeps executable paths. An item in the list is not permission to run it.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;

namespace Swt
{
    sealed class AgentDirectory
    {
        internal sealed class Entry
        {
            public string id, version, source;
            public bool executable;
        }

        static readonly Dictionary<string,string[]> Programs = new Dictionary<string,string[]> {
            {"codex",new[]{"Codex"}}, {"harness",new[]{"DeepSeek Harness"}},
            {"workbuddy",new[]{"WorkBuddy"}}, {"zcode",new[]{"ZCode"}},
            {"qwenGo",new[]{"千问","Qianwen","Qwen","通义千问"}},
            {"doubao",new[]{"豆包","Doubao"}}, {"code",new[]{"WorkBuddy Code"}},
            {"office",new[]{"千问办公"}}, {"chat",new[]{"豆包工作","DoubaoWork"}}
        };

        readonly Dictionary<string,string> picked=new Dictionary<string,string>();
        internal string CodexPath { get; private set; }

        [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
        static extern int GetPackagesByPackageFamily(string family,ref uint count,IntPtr names,
            ref uint size,IntPtr buffer);

        static bool CodexPackage()
        {
            uint count=0,size=0;
            try
            {
                return GetPackagesByPackageFamily("OpenAI.Codex_2p2nqsd0c76g0",ref count,
                    IntPtr.Zero,ref size,IntPtr.Zero)==122 && count>0;
            }
            catch (EntryPointNotFoundException) { return false; }
        }

        internal static bool LocalFile(string path)
        {
            try
            {
                if (String.IsNullOrEmpty(path) || !Regex.IsMatch(path,@"^[a-zA-Z]:[\\/]") ||
                    !path.EndsWith(".exe",StringComparison.OrdinalIgnoreCase) ||
                    new DriveInfo(Path.GetPathRoot(path)).DriveType!=DriveType.Fixed) return false;
                var file=new FileInfo(path);
                for (var dir=file.Directory;dir!=null;dir=dir.Parent)
                    if (!dir.Exists || (dir.Attributes & FileAttributes.ReparsePoint)!=0) return false;
                return file.Exists && (file.Attributes & FileAttributes.ReparsePoint)==0;
            }
            catch (Exception) { return false; } // Unreadable locations are not candidates.
        }

        internal static string Client(string path)
        {
            var name=Path.GetFileNameWithoutExtension(path);
            foreach (var row in Programs)
                if (row.Value.Contains(name,StringComparer.OrdinalIgnoreCase)) return row.Key;
            return "other";
        }

        static string VersionOf(string path)
        {
            try {
                var info=FileVersionInfo.GetVersionInfo(path);
                var v=info.FileVersion;
                return v!=null && Regex.IsMatch(v,@"\A[0-9]{1,5}(\.[0-9]{1,5}){1,3}(-[a-zA-Z0-9.]{1,16})?\z")
                    && v!="0.0.0.0" ? v : null;
            } catch (Exception) { return null; } // Entries without version resources remain selectable.
        }

        static IEnumerable<string> CodexBins()
        {
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string root=Path.Combine(local,@"OpenAI\Codex\bin");
            yield return Path.Combine(root,"codex.exe");
            string[] versions;
            try {
                versions=Directory.Exists(root) && (File.GetAttributes(root)&FileAttributes.ReparsePoint)==0
                    ? Directory.GetDirectories(root) : new string[0];
            } catch (Exception) { versions=new string[0]; } // Try PATH and the manual picker instead.
            foreach (string dir in (Environment.GetEnvironmentVariable("PATH")??"").Split(';'))
            {
                string d=dir.Trim().Trim('"');
                if (Regex.IsMatch(d,@"^[a-zA-Z]:[\\/]") && d.IndexOfAny(Path.GetInvalidPathChars())<0)
                    yield return Path.Combine(d,"codex.exe");
            }
            foreach (string dir in versions.OrderByDescending(Directory.GetLastWriteTimeUtc))
                yield return Path.Combine(dir,"codex.exe");
        }

        static IEnumerable<string> Locations(string id)
        {
            if (id=="codex")
                foreach (var path in CodexBins()) yield return path;
            foreach (var name in Programs[id])
            {
                foreach (var area in new[]{Environment.SpecialFolder.Programs,Environment.SpecialFolder.CommonPrograms})
                {
                    string shortcut=null;
                    try { shortcut=DshHost.Shortcut(area,name); }
                    catch (Exception) { /* Ignore an unavailable shortcut and try the normal install location. */ }
                    if (!String.IsNullOrEmpty(shortcut)) yield return shortcut;
                }
                var local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                foreach (var folder in new[]{Path.Combine(local,"Programs"),local,
                    Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)})
                    yield return Path.Combine(folder,name,name+".exe");
            }
        }

        internal static bool CodexCli(string path)
        {
            return LocalFile(path) && String.Equals(Path.GetFileName(path),"codex.exe",StringComparison.OrdinalIgnoreCase)
                && !File.Exists(Path.Combine(Path.GetDirectoryName(path),"resources","app.asar"))
                && DshTrust.Verified(path,"OpenAI OpCo, LLC");
        }

        Entry Inspect(string id,string path,bool manual)
        {
            if (!LocalFile(path) || Client(path)!=id) return null;
            var entry=new Entry {id=id,version=VersionOf(path),source=manual?"picked":"program"};
            if (id=="codex" && CodexCli(path)) { CodexPath=path; entry.executable=true; }
            if (id=="harness") entry.executable=DshHost.Installation(path);
            return entry;
        }

        public Entry Choose(string path)
        {
            if (!LocalFile(path)) throw new InvalidDataException("请选择本机磁盘上的客户端程序。");
            var id=Client(path);
            var result=Inspect(id,path,true);
            if (result==null) throw new InvalidDataException("未能识别该程序。");
            if (id=="codex" && !result.executable) CodexPath=null;
            picked[id]=path;
            return result;
        }

        public string Selected(string id)
        {
            string result;
            return picked.TryGetValue(id,out result) ? result : null;
        }

        public object Scan()
        {
            CodexPath=null;
            var found=new List<Entry>();
            foreach (var id in Programs.Keys)
            {
                try
                {
                    var chosen=Selected(id);
                    Entry result=chosen==null ? null : Inspect(id,chosen,true);
                    if (result==null)
                        foreach (var p in Locations(id))
                        {
                            var item=Inspect(id,p,false);
                            if (item==null) continue;
                            result=item;
                            if (id!="codex" || item.executable) break;
                        }
                    if (result==null && id=="codex" && CodexPackage())
                        result=new Entry {id=id,source="package"};
                    if (result!=null) found.Add(result);
                }
                catch (Exception) { /* A broken installation cannot block discovery of the others. */ }
            }
            return found.ToArray();
        }
    }
}

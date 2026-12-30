using System;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace Swt
{
    public class Request
    {
        public string op, id, seq;
        public int token, revision;
        public Graph graph;
        public Placement[] moves;
        public Camera view;
        public ImageAsset asset;
        public ImageUpload[] uploads;
        public SourceAsset[] documents;
        public SourceRef[] refs;
        public SourceAsset document;
        public string encoding, error;
        public string hash, thumb, content, review;
        public DiscussionMessage message;
        public AssistantInput assist;
        public DshInput dsh;
        public ToolCall tool;
        public string mapAction;
        public AtlasMap map;
        public MapCandidate mapCandidate;
        public GeoInput geo;
        public ChronologyInput chronology;
        public WorkCommand work;
        public FusionPlan fusion;
        public IndependentPlan independent;
        public bool archived, installedAgent;
        public CollabInput collab;
    }

    sealed class Bridge
    {
        readonly WorldStore store;
        readonly Form owner;
        readonly DshHost dsh, installed;
        readonly AgentDirectory agents;
        readonly Collab collaboration;
        readonly SyncFolder syncFolder;
        readonly bool toolProbe;
        const string Filter = "SWT 备份 (*.swt)|*.swt";

        public Bridge(WorldStore store, Form owner, bool liveTest=false, bool testTools=false,string fixtureHome=null,
            bool practiceOffline=false)
        {
            toolProbe=owner==null && testTools;
            this.store = store;
            this.owner = owner;
#if !UI_TEST && !STARTUP_TEST
            if (owner!=null || liveTest) {
                agents=new AgentDirectory();
                installed=new DshHost(store.HostDirectory,false);
            }
#else
            agents=null;
            installed=null;
#endif
            collaboration=new Collab(store,agents,installed);
            syncFolder=new SyncFolder(store);
            if (owner!=null) owner.FormClosed+=(sender,e)=>{collaboration.Dispose();syncFolder.Dispose();};
#if UI_TEST || STARTUP_TEST
            dsh=new DshHost(store.HostDirectory,true);
#elif PRACTICE
            dsh=new DshHost(store.HostDirectory,practiceOffline);
#else
            dsh=new DshHost(store.HostDirectory,owner==null && !liveTest,toolProbe?fixtureHome:null);
#endif
        }

        object Collaboration(Request r)
        {
            var result=r.op=="syncLink"?syncFolder.Execute(r.id,r.revision,r.collab):
                collaboration.Execute(r.id,r.revision,r.collab);
            if(r.collab.action!="prefill")return result;
            var url=result as string;
            if(owner==null || agents==null || url==null ||
                !url.StartsWith("doubaowork://flow/chat/chat_page?",StringComparison.Ordinal))
                throw new InvalidDataException("此环境不能打开豆包工作。请复制指令。");
            try
            {
                using(var process=System.Diagnostics.Process.Start(
                    new System.Diagnostics.ProcessStartInfo(url){UseShellExecute=true}))return true;
            }
            catch(Exception)
            {
                throw new InvalidDataException("无法打开豆包工作。请复制指令并在客户端新建对话。");
            }
        }

        public object Execute(Request r)
        {
            var dsh=r.installedAgent ? installed : this.dsh;
            if (r.installedAgent && dsh==null) throw new InvalidDataException("此环境仅允许离线演练。");
            switch (r.op)
            {
                case "agentList": return agents==null ? new object[0] : agents.Scan();
                case "agentPick": return ClientVersion(true);
                case "syncLink":
                case "collab": return Collaboration(r);
                case "dshDetect": return DetectDsh(false,dsh);
                case "dshModels": return dsh.Models().Describe(dsh.OnlyLocal);
                case "dshChoose": return DetectDsh(true,dsh);
                case "dshLocalOnly":
                    if (r.dsh==null || !r.dsh.confirmed) throw new InvalidDataException("请确认发送限制。");
                    dsh.Restrict(r.dsh.onlyLocal);
                    return dsh.Models().Describe(dsh.OnlyLocal);
                case "dsh": return store.DshRequest(dsh,r.id,r.revision,r.dsh);
                case "keepDsh": return store.KeepDsh(r.id,r.revision,r.dsh,r.view);
                case "toolPreview":
                case "toolPlan":
                case "toolStart":
                case "toolStatus":
                case "toolCancel":
                case "toolAllow":
                case "toolEnd":
                case "tool":
                case "keepTool": return store.ToolRequest(r.op,r.id,r.revision,r.tool,r.view,dsh,toolProbe);
                case "assistant": return store.Assist(r.id,r.revision,r.assist,null,false);
                case "keepCandidate": return store.Assist(r.id,r.revision,r.assist,r.view,true);
                case "map": return store.MapRequest(r.id,r.revision,r.mapAction,r.map,r.mapCandidate,r.view,r.uploads);
                case "geography": return store.Geography(dsh,r.id,r.revision,r.geo);
                case "chronology": return store.ChronologyRequest(r.id,r.revision,r.chronology,r.view);
                case "work": return store.WorkRequest(r.id,r.revision,r.work,r.view);
                case "fusionPreview": return store.FusionPreview(r.id,r.revision);
                case "fuse": return store.Fuse(r.fusion);
                case "independent": return store.Independent(r.id,r.revision,r.independent,null);
                case "mapPng": return SaveMapPng(r);
                case "diagnostics": return Diagnosis(r.seq);
                case "saveDiagnostics": return SaveDiagnostics(r);
                case "readerPage": return SaveDocument(r,false);
                case "share": return SaveDocument(r,false);
                case "setupInfo": return SetupInfo();
                case "clientVersion": return ClientVersion();
                default: return ExecuteWorld(r);
            }
        }

        object ExecuteWorld(Request r)
        {
            switch (r.op)
            {
                case "catalog": return store.Catalog();
                case "upgradeInfo": return store.Migration;
                case "exchangePreview": return store.ExportExchange(r.id,r.revision).Summary(null);
                case "exchangeSource": return store.ExchangeSource(r.id);
                case "exchangeSave": return SaveExchange(r);
                case "create": return store.Create(r.graph);
                case "open": return store.Open(r.id);
                case "archive": return store.ArchiveWorld(r.id, r.revision, r.archived);
                case "moveRoot":
                    if (r.moves==null) throw new InvalidDataException("缺少移动坐标。");
                    var moved=store.Change(r.id,r.revision,null,0,r.view,moves:r.moves);
                    return new { moved.id,moved.revision,moved.cursor,moved.last,moved.canUndo,moved.canRedo,
                        moved.archived,moved.view,moved.graph.placements };
                case "change": return store.Change(r.id, r.revision, r.graph, 0, r.view, r.uploads, r.documents, null, r.review);
                case "source": return store.Source(r.id, r.hash);
                case "sourceBlocks": return store.Source(r.id, r.hash).blocks;
                case "queue": return store.Queue(r.id);
                case "queueStart": return store.StartQueue(r.id,r.refs);
                case "queueStage": return store.StageFile(r.id,r.seq,r.content,r.encoding,r.error);
                case "queueBytes": return store.QueuedBytes(r.id,r.seq);
                case "queueFinish": return store.FinishFile(r.id,r.seq,r.hash,r.document,r.error);
                case "queuePreview": return store.PreviewFile(r.id,r.seq);
                case "queuePublish": return store.Change(r.id,r.revision,null,0,r.view,null,null,r.hash);
                case "queueClear": return store.ClearQueue(r.id,r.hash);
                case "docx": return WordDocument.Read(r.content);
                case "thumb": return store.Image(r.id, r.hash, true);
                case "original": return store.Image(r.id, r.hash, false);
                case "locateImage": return store.Locate(r.id, r.revision, r.hash, r.asset, r.thumb);
                case "undo": return store.Change(r.id, r.revision, null, -1, r.view);
                case "redo": return store.Change(r.id, r.revision, null, 1, r.view);
                case "view": return store.SaveView(r.id, r.revision, r.view);
                case "checkpoint": return store.Checkpoint(r.id, r.revision, true);
                case "tick": return store.Checkpoint(r.id, r.revision, false);
                case "points": return store.Points(r.id);
                case "recover": return store.FromPoint(r.id, r.seq);
                case "backupEstimate":
                    long expanded;
                    var bytes = store.BackupEstimate(r.id,out expanded);
                    return new { bytes,limit=Archive.MaxBody,expanded,historyLimit=Snapshots.MaxHistory };
                case "backup": return SaveBackup(r,false);
                case "snapshotBackup": return SaveBackup(r,true);
                case "import": return Import();
                case "discussions": return store.Discussions(r.id);
                case "addDiscussion": return store.AddDiscussion(r.id, r.message, r.review, r.revision);
                case "discussionReview": return store.DiscussionReview(r.id);
                case "saveReview": return store.SaveReview(r.id,r.revision,r.review);
                case "clearDiscussions": return store.ClearDiscussions(r.id);
                case "markdown": return SaveDocument(r, false);
                case "contextJson": return SaveDocument(r, true);
                default: throw new InvalidOperationException("未知操作。");
            }
        }

        internal string Diagnosis(string stage)
        {
            var stages=new[]{"环境检查","打开","编辑","导入","备份","导出","地图","助手"};
            if (Array.IndexOf(stages,stage)<0) throw new InvalidDataException("请选择诊断步骤。");
            return Json.Write(new {
                app="SWT 1.0 RC12", format=WorldStore.Format, x64=Environment.Is64BitProcess,
                assistant=dsh.Simulated ? "模拟" : "可选", stage
            });
        }

        internal void WriteDiagnostics(Request r,string path)
        {
            string report=Diagnosis(r.seq);
            if (report!=r.content) throw new InvalidDataException("请重新核对诊断内容。");
            WriteDocument(path,report,true);
        }

        bool SaveDiagnostics(Request r)
        {
            using (var dialog=new SaveFileDialog {Filter="SWT 诊断 (*.json)|*.json",FileName="SWT-诊断.json"})
            {
                if (dialog.ShowDialog(owner)!=DialogResult.OK) return false;
                WriteDiagnostics(r,dialog.FileName);
                return true;
            }
        }

        object DetectDsh(bool choose,DshHost dsh)
        {
            if (!choose) dsh.Detect(dsh==installed && agents!=null ? agents.Selected("harness") : null);
            else if (owner!=null && !dsh.Simulated)
            {
                using (var dialog=new OpenFileDialog())
                {
                    dialog.Title="选择电脑上已安装的 DeepSeek Harness.exe";
                    dialog.RestoreDirectory=true;
                    dialog.Filter="DeepSeek Harness|DeepSeek Harness.exe";
                    if (dialog.ShowDialog(owner)==DialogResult.OK) dsh.Detect(dialog.FileName);
                }
            }
            return new {found=dsh.Found,version=dsh.Version,simulated=dsh.Simulated,
                models=dsh.Found ? dsh.Models().Describe(dsh.OnlyLocal) : null};
        }

        // This probe reports only the running app. Never enumerate clients, profiles or world files.
        static object SetupInfo()
        {
            var root = AppDomain.CurrentDomain.BaseDirectory;
            var program = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var location = root.StartsWith(program + "\\",StringComparison.OrdinalIgnoreCase) ? "program" :
                root.StartsWith(local + "\\",StringComparison.OrdinalIgnoreCase) ? "local" : "folder";
            return new {
                windows64 = Environment.OSVersion.Platform == PlatformID.Win32NT && Environment.Is64BitProcess,
                location, format = WorldStore.Format,
                manual = File.Exists(Path.Combine(root,"ui","roundtripView.js")) &&
                    File.Exists(Path.Combine(root,"ui","discussionView.js"))
            };
        }

        object ClientVersion(bool pickAgent=false)
        {
            if (owner == null) throw new InvalidOperationException("当前环境不能选择客户端。");
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "选择本机客户端，只读版本号，不运行程序";
                dialog.Filter = "Windows 程序 (*.exe)|*.exe";
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(owner) != DialogResult.OK) return null;
                try
                {
                    string path = dialog.FileName;
                      if (pickAgent) {
                          if (agents==null) throw new InvalidDataException();
                          return agents.Choose(path);
                      }
                    if (!String.Equals(Path.GetExtension(path),".exe",StringComparison.OrdinalIgnoreCase) ||
                        new DriveInfo(Path.GetPathRoot(path)).DriveType != DriveType.Fixed)
                        throw new InvalidDataException();
                    var v = System.Diagnostics.FileVersionInfo.GetVersionInfo(path);
                    return new { version = String.Join(".",v.FileMajorPart,v.FileMinorPart,v.FileBuildPart,v.FilePrivatePart) };
                }
                catch (Exception)
                {
                    // Exception messages can include the full private path.
                    throw new InvalidDataException("无法读取版本。请选择本机磁盘上的客户端，或跳过此步。");
                }
            }
        }

        object SaveExchange(Request r)
        {
            using (var dialog=new SaveFileDialog {Filter="SWT 世界交换 (*.json)|*.json",DefaultExt="json",
                FileName="SWT-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".json",Title="保存个人世界交换文件"})
            {
                if (dialog.ShowDialog(owner)!=DialogResult.OK) return false;
                WriteExchange(r,dialog.FileName);
                return true;
            }
        }

        internal void WriteExchange(Request r,string path)
        {
            var packet=store.ExportExchange(r.id,r.revision);
            if (packet.digest!=r.hash) throw new InvalidDataException("导出预览已变化，请重新核对。");
            packet.Write(path);
        }

        internal object ReadExchange(Request r,string path)
        {
            if (r.op=="exchangeImport" && String.IsNullOrEmpty(r.hash))
                throw new InvalidDataException("请先预览世界交换文件。");
            return store.ImportExchange(path,r.op=="exchangeImport"?r.hash:null);
        }

        object SaveMapPng(Request r)
        {
            if (store.Open(r.id).revision!=r.revision || r.asset==null)
                throw new InvalidDataException("导出版本不匹配。");
            r.asset.Validate();
            if (r.asset.Mime!="image/png") throw new InvalidDataException("请导出 PNG 图片。");
            if (owner==null) return r.asset.content.Length;
            using (var dialog=new SaveFileDialog {Filter="地图 (*.png)|*.png",FileName="SWT-地图.png"})
            {
                if (dialog.ShowDialog(owner)!=DialogResult.OK) return false;
                if (!String.Equals(Path.GetExtension(dialog.FileName),".png",StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("请使用 .png 扩展名。");
                var bytes=Convert.FromBase64String(r.asset.content);
                using (var file=new FileStream(dialog.FileName,FileMode.Create,FileAccess.Write))
                    file.Write(bytes,0,bytes.Length);
                return true;
            }
        }

        object SaveBackup(Request request, bool currentOnly)
        {
            var id = request.id;
            using (var dialog = new SaveFileDialog())
            {
                dialog.Filter = Filter;
                dialog.DefaultExt = "swt";
                dialog.Title = currentOnly ? "另存当前状态副本（不含撤销历史和恢复点）" : "保存个人完整备份（含原件、历史和草稿，未加密，请勿公开）";
                dialog.FileName = (currentOnly ? "SWT-当前状态-" : "SWT-") + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".swt";
                if (dialog.ShowDialog(owner) != DialogResult.OK) return false;
                if (!dialog.FileName.EndsWith(".swt", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("请选择 .swt 文件。");
                if (store.Open(id).revision != request.revision)
                    throw new InvalidDataException("世界已变化，请重新备份。");
                if (currentOnly && File.Exists(dialog.FileName))
                    throw new InvalidDataException("当前状态副本请另存为新文件，保留原备份。");
                store.Backup(id,currentOnly).Export(dialog.FileName,currentOnly);
                return new FileInfo(dialog.FileName).Length > 64000032 ? "large" : "saved";
            }
        }

        static string SuggestedName(string title)
        {
            if (String.IsNullOrWhiteSpace(title)) title = "世界";
            foreach (char c in Path.GetInvalidFileNameChars()) title = title.Replace(c, '_');
            if (title.Length > 64) title = title.Substring(0, 64).TrimEnd();
            return "SWT-" + title + ".md";
        }

        bool SaveDocument(Request r, bool json)
        {
            var world = store.Open(r.id);
            if (world.revision != r.revision) throw new InvalidOperationException("世界已变化，请重新导出。");
            using (var dialog = new SaveFileDialog())
            {
                dialog.Filter = json ? "SWT 上下文 (*.json)|*.json" : "Markdown 文档 (*.md)|*.md";
                dialog.DefaultExt = json ? "json" : "md";
                var name = r.op=="share" ? "SWT-分享稿.md" : SuggestedName(world.graph.name);
                dialog.FileName = json ? Path.ChangeExtension(name, ".json") : name;
                if (r.op=="readerPage")
                {
                    dialog.Filter="离线读者页 (*.html)|*.html";
                    dialog.DefaultExt="html";
                    dialog.FileName="SWT-读者版.html";
                }
                dialog.OverwritePrompt = true;
                if (dialog.ShowDialog(owner) != DialogResult.OK) return false;
                if (world.revision != store.Open(r.id).revision) throw new InvalidOperationException("世界已变化，请重新导出。");
                if(r.op=="readerPage")WriteBook(dialog.FileName,r.content);
                else WriteDocument(dialog.FileName, r.content, json);
                return true;
            }
        }

        internal static void WriteDocument(string path, string content, bool json)
        {
            AtomicText(path,content,json ? ".json" : ".md");
        }

        internal static void WriteBook(string path,string request)
        {
            AtomicText(path,ReaderPage.Render(request),".html");
        }

        static void AtomicText(string path,string content,string ext)
        {
            if (!String.Equals(Path.GetExtension(path), ext, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请使用 " + ext + " 扩展名。");
            if (String.IsNullOrWhiteSpace(content)) throw new InvalidDataException("没有可导出的正文。");
            var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
                using (var writer = new StreamWriter(file, new UTF8Encoding(false, true)))
                {
                    writer.Write(content);
                    writer.Flush();
                    file.Flush(true);
                }
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        internal object Supplement(Request r,string path)
        {
            if (!String.Equals(Path.GetExtension(path), ".swt", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请选择包含所缺原件的 .swt 备份。");
            return store.Independent(r.id,r.revision,r.independent,Archive.Read(path));
        }

        internal World RestoreFile(string path)
        {
            if (!String.Equals(Path.GetExtension(path), ".swt", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请选择一个 .swt 文件。");
            var archive = Archive.Read(path);
            var current = archive.states[archive.cursor];
            current.name = WorldStore.CopyName(current.name);
            return store.Restore(archive);
        }

        World Import()
        {
            using (var dialog = new OpenFileDialog())
            {
                dialog.Filter = Filter;
                if (dialog.ShowDialog(owner) != DialogResult.OK) return null;
                return RestoreFile(dialog.FileName);
            }
        }
    }
}

using System;
using System.IO;
using System.Linq;

namespace Swt
{
    public class World
    {
        public string id;
        public int revision, cursor, last;
        public bool archived;
        public Graph graph;
        public Camera view;
        public bool canUndo { get { return cursor > 0; } }
        public bool canRedo { get { return cursor < last; } }
    }

    sealed partial class WorldStore : IDisposable
    {
        readonly Database db;
        public static long Now { get { return DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond; } }
        public void Dispose()
        {
            CloseGeo();
            tools.Revoke();
            foreach (var turn in direct.Values) turn.Dispose();
            foreach (var job in tasks.Values) job.Dispose();
            db.Dispose();
        }

        public WorldStore(string file)
        {
            assistantPath = Path.GetFullPath(file) + ".assistant";
            queuePath = Path.GetFullPath(file) + ".imports";
            discussPath = Path.GetFullPath(file) + ".discussions";
            db = new Database(file);
            try
            {
                int version = int.Parse(db.Sql("PRAGMA user_version")[0][0]);
                if (version == 0 && db.Sql("SELECT 1 FROM sqlite_master LIMIT 1").Count == 0)
                    db.Atomic(CreateSchema);
                else if (version >= 1 && version < Format) Upgrade(file, version);
                else if (version != Format)
                {
                    var exception=new InvalidDataException("资料库格式未知或更新，请升级 SWT 后打开。");
                    exception.Data["swtUpgrade"]="当前 SWT 支持格式 "+Format+"，检测到格式 "+version+
                        "。未执行转换。请保留原件，使用兼容版本打开，勿用旧备份覆盖。";
                    throw exception;
                }
            }
            catch
            {
                db.Dispose();
                throw;
            }
        }

        bool CreateSchema()
        {
            db.Sql(@"CREATE TABLE worlds(
                id TEXT PRIMARY KEY, rev INTEGER, pos INTEGER, last INTEGER,
                archived INTEGER, view TEXT, changed INTEGER, saved INTEGER, edits INTEGER)");
            db.Sql(@"CREATE TABLE timeline(
                id TEXT, pos INTEGER, state TEXT, PRIMARY KEY(id,pos))");
            db.Sql(@"CREATE TABLE points(
                id TEXT, seq INTEGER PRIMARY KEY, label TEXT, state TEXT, view TEXT)");
            db.Sql(@"CREATE TABLE current_edges(
                id TEXT, edge TEXT, data TEXT, PRIMARY KEY(id,edge))");
            CreateImages();
            CreateSources();
            db.Sql("PRAGMA user_version=" + Format);
            return true;
        }

        public object Catalog()
        {
            var rows = db.Sql(@"SELECT w.id, w.archived, w.changed, t.state, w.rev
                FROM worlds w JOIN timeline t ON w.id=t.id AND w.pos=t.pos
                ORDER BY w.changed DESC,w.rowid DESC");
            return rows.Select(row => {
                var graph = Snapshots.GraphAt(row[3]);
                return new { id = row[0], archived = row[1] == "1", name = graph.name,
                    nodes = graph.nodes.Length, links = graph.links.Length, revision = int.Parse(row[4]),
                    sources = graph.sources.Length, works = graph.works.Length,
                    origins = graph.origins.Select(o=>new {o.world,o.name,o.revision,count=o.items.Length}).ToArray(),
                    theme=graph.studio.theme, cover=Cover(graph), eras=graph.studio.eras.Length,format = Format };
            }).ToArray();
        }

        static string Cover(Graph graph)
        {
            var node=graph.nodes.FirstOrDefault(n=>n.id==graph.studio.cover);
            return node==null ? null : node.images.FirstOrDefault();
        }

        public World Open(string id)
        {
            var row = db.Sql(@"SELECT rev, w.pos, last, archived, view, state
                FROM worlds w JOIN timeline t ON w.id=t.id AND w.pos=t.pos WHERE w.id=?", id)
                .SingleOrDefault();
            if (row == null) throw new InvalidDataException("找不到此世界。");
            return new World {
                id = id, revision = int.Parse(row[0]), cursor = int.Parse(row[1]), last = int.Parse(row[2]),
                archived = row[3] == "1", view = Json.Read<Camera>(row[4]), graph = Snapshots.GraphAt(row[5])
            };
        }

        World Current(string id, int revision)
        {
            var world = Open(id);
            if (world.revision != revision)
                throw new InvalidDataException("此世界已有更新，请先保存草稿并重新打开。");
            return world;
        }

        public World Create(Graph graph)
        {
            if (graph!=null && graph.origins!=null && graph.origins.Length>0)
                throw new InvalidDataException("创建衍生世界需要核对来源。");
            return Restore(new Archive {
                format = Format, states = new [] { graph }, view = new Camera(), points = new PointRecord[0]
            });
        }

        public World ArchiveWorld(string id, int revision, bool archived)
        {
            return db.Atomic(() => {
                Current(id, revision);
                EndDirect(id);
                ClearTask(id);
                db.Sql("UPDATE worlds SET archived=?, rev=rev+1, changed=? WHERE id=?",
                    archived ? 1 : 0, Now, id);
                return Open(id);
            });
        }

        public bool SaveView(string id, int revision, Camera view)
        {
            if (view == null) throw new InvalidDataException("视图缺失。");
            view.Validate();
            db.Sql("UPDATE worlds SET view=? WHERE id=? AND rev=?", Json.Write(view), id, revision);
            if (db.Sql("SELECT changes()")[0][0] != "1")
                throw new InvalidDataException("视图已过期，未写入。");
            return true;
        }

        // Rebuild the active relation projection inside the same transaction as the new revision.
        void Project(string id, Graph graph)
        {
            db.Sql("DELETE FROM current_edges WHERE id=?", id);
            foreach (var edge in graph.links)
                db.Sql("INSERT INTO current_edges VALUES(?,?,?)", id, edge.id, Json.Write(edge));
        }

        // Apply only root coordinates to the revision read inside the write transaction.
        // Group changes and creation of local references still require the full edit path.
        static Graph MoveRoot(World world,Placement[] moves,Camera view)
        {
            if (view.canvasId!="root" || moves.Length==0)
                throw new InvalidDataException("请在根画布选择要移动的对象。");
            var graph=world.graph;
            var positions=graph.placements.Where(p=>p.canvasId=="root").ToDictionary(p=>p.nodeId);
            foreach (var m in moves)
            {
                Placement p;
                if (m==null || m.nodeId==null || m.canvasId!="root" || !positions.TryGetValue(m.nodeId,out p))
                    throw new InvalidDataException("移动的对象缺失或重复。");
                p.x=m.x;
                p.y=m.y;
                positions.Remove(m.nodeId);
            }
            graph.Validate();
            return graph;
        }

        public World Change(string id, int revision, Graph edit, int step, Camera view,
            ImageUpload[] uploads = null, SourceAsset[] documents = null, string task = null, string review = null,
            DshReply dshItem = null, bool workEdit = false, Placement[] moves = null)
        {
            if (moves!=null && (edit!=null || step!=0 || task!=null || uploads!=null || documents!=null ||
                review!=null || workEdit || dshItem!=null)) throw new InvalidDataException("移动不能混入其他操作。");
            if (view == null || (task == null && step == 0 && edit == null && moves==null))
                throw new InvalidDataException("缺少视图或画布数据。");
            view.Validate();
            if (review != null) AttachDiscussions();
            if (task != null) AttachQueue();
            else if (step == 0 && moves==null) edit.Validate();
            return db.Atomic(() => {
                var world = Current(id, revision);
                if (world.archived) throw new InvalidDataException("请先恢复归档世界。");
                if (moves!=null) edit=MoveRoot(world,moves,view);
                int pos = world.cursor + step;
                int last = world.last;
                if (step == 0)
                {
                    if (task != null)
                    {
                        edit = PublishQueue(world,task);
                        if (edit == null)
                        {
                            SaveView(id,revision,view);
                            return Open(id);
                        }
                    }
                    if (!workEdit && (edit.works.Length!=world.graph.works.Length ||
                        !edit.works.Zip(world.graph.works,(a,b)=>a.Same(b)).All(x=>x)))
                        throw new InvalidDataException("请在作品设定中确认使用范围与版本。");
                    if (edit.origins.Length!=world.graph.origins.Length ||
                        !edit.origins.Zip(world.graph.origins,(a,b)=>a.Same(b)).All(x=>x))
                        throw new InvalidDataException("创建时的来源记录不可修改。");
                    AtlasMap.CheckVersions(world.graph,edit);
                    StoreImages(world, edit, uploads);
                    StoreSources(world, edit, documents);
                    if (edit.nodes.Length < world.graph.nodes.Length || edit.links.Length < world.graph.links.Length)
                        SavePoint(world, "删除前");
                    pos = last = world.cursor + 1;
                    db.Sql("DELETE FROM timeline WHERE id=? AND pos>=?", id, pos);
                    db.Sql("INSERT INTO timeline VALUES(?,?,?)", id, pos, Snapshots.Pack(edit));
                }
                else if (pos < 0 || pos > last || Math.Abs(step) != 1)
                    throw new InvalidDataException("无法继续撤销或重做。");
                db.Sql(@"UPDATE worlds SET pos=?, last=?, rev=rev+1, view=?, changed=?, edits=edits+1
                    WHERE id=?", pos, last, Json.Write(view), Now, id);
                var next = Open(id);
                if (moves==null) Project(id, next.graph);
                if (review != null) WriteReview(id,review);
                if (dshItem != null) WriteDsh(id,dshItem);
                if (NeedsPoint(id)) SavePoint(next, "自动保存");
                ClearTask(id);
                return next;
            });
        }
    }
}

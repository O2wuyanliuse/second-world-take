using System;
using System.IO;
using System.Linq;

namespace Swt
{
    // Only these readers know that format 1 embedded root coordinates in each entity.
    public class LegacyNode : Node
    {
        public double? x, y;
    }

    public class LegacyGraph
    {
        public string name;
        public LegacyNode[] nodes;
        public Link[] links;

        public Graph Convert()
        {
            if (nodes == null || links == null || nodes.Any(n => n == null || !n.x.HasValue || !n.y.HasValue))
                throw new InvalidDataException("旧版画布缺少节点、关系或坐标。");
            var graph = new Graph {
                name = name, links = links,
                nodes = nodes.Select(n => new Node {
                    id = n.id, kind = n.kind, title = n.title, body = n.body
                }).ToArray(),
                placements = nodes.Select(n => new Placement {
                    nodeId = n.id, x = n.x.Value, y = n.y.Value
                }).ToArray()
            };
            graph.Validate();
            return graph;
        }
    }

    public class ArchiveHeader
    {
        public int format;
    }

    public class LegacyPoint
    {
        public string label;
        public Camera view;
        public LegacyGraph graph;
    }

    public class LegacyArchive : ArchiveHeader
    {
        public int cursor;
        public Camera view;
        public LegacyGraph[] states;
        public LegacyPoint[] points;

        public Archive Convert()
        {
            if (states == null || states.Any(g => g == null) || points == null ||
                points.Any(p => p == null || p.graph == null))
                throw new InvalidDataException("旧版备份状态缺失。");
            return new Archive {
                format = WorldStore.Format, cursor = cursor, view = view,
                states = states.Select(g => g.Convert()).ToArray(),
                points = points.Select(p => new PointRecord {
                    label = p.label, view = p.view, graph = p.graph.Convert()
                }).ToArray()
            };
        }
    }

    sealed partial class WorldStore
    {
        public const int Format = 23;
        public object Migration { get; private set; }

        static void CheckDatabase(Database database,int version)
        {
            var checks=database.Sql("PRAGMA integrity_check");
            if (checks.Count!=1 || checks[0][0]!="ok" ||
                database.Sql("PRAGMA user_version").Single()[0]!=version.ToString())
                throw new InvalidDataException("资料库完整性或格式校验失败。");
        }

        void Upgrade(string file,int version)
        {
            string stem=Path.GetFullPath(file)+".v"+version+"-"+Guid.NewGuid().ToString("N");
            string staging=stem+".partial",copy=stem+".bak";
            var stamp=db.Sql("PRAGMA data_version").Single()[0];
            bool verified=false;
            try
            {
                // Only a closed and verified SQLite snapshot earns the .bak extension.
                db.Sql("VACUUM INTO ?",staging);
#if STORE_TEST
                Tests.MigrationTests.Probe("staged",db);
#endif
                using (var backup=new Database(staging)) CheckDatabase(backup,version);
                File.Move(staging,copy);
                verified=true;
                int count=UpgradeAtomic(version,stamp);
                Migration=new {from=version,to=Format,worlds=count,backup=Path.GetFileName(copy)};
            }
            catch (Exception ex)
            {
                ex.Data["swtUpgrade"]=verified ?
                    "资料库升级未完成。请保留原库及同目录下的升级前备份 "+Path.GetFileName(copy)+"，检查磁盘空间后重新打开。" :
                    "未能生成并校验升级前备份，尚未开始转换。请检查数据目录权限和磁盘空间后重试。";
                throw;
            }
        }

        int UpgradeAtomic(int version,string stamp)
        {
            return db.Atomic(() => {
                if (db.Sql("PRAGMA data_version")[0][0] != stamp ||
                    db.Sql("PRAGMA user_version").Single()[0]!=version.ToString())
                    throw new InvalidDataException("备份期间资料库已改变，请重新打开。");
                var worlds=db.Sql("SELECT id,pos,last,view FROM worlds");
                foreach (var row in worlds)
                {
                    Json.Read<Camera>(row[3]).Validate();
                    int pos = int.Parse(row[1]), last = int.Parse(row[2]);
                    var history = db.Sql("SELECT pos FROM timeline WHERE id=? ORDER BY pos", row[0]);
                    if (pos < 0 || pos > last || history.Count - 1 != last ||
                        history.Where((step, i) => int.Parse(step[0]) != i).Any())
                        throw new InvalidDataException("旧版编辑历史不完整。");
                }
                foreach (var table in new[]{"timeline","points"})
                    if (db.Sql("SELECT 1 FROM "+table+" t LEFT JOIN worlds w ON w.id=t.id WHERE w.id IS NULL LIMIT 1").Count!=0)
                        throw new InvalidDataException("历史或恢复点没有对应的世界。");
                ConvertStates("timeline", version);
#if STORE_TEST
                Tests.MigrationTests.Probe("converted",db);
#endif
                ConvertStates("points", version);
                if (version < 3) CreateImages();
                if (version < 7) CreateSources();
                db.Sql("PRAGMA user_version=" + Format);
                CheckDatabase(db,Format);
                return worlds.Count;
            });
        }

        void ConvertStates(string table, int version)
        {
            // Read one snapshot at a time so long histories don't need to fit in memory.
            foreach (var key in db.Sql("SELECT rowid FROM " + table))
            {
                var state = db.Sql("SELECT state FROM " + table + " WHERE rowid=?", key[0]).Single()[0];
                var graph = version == 1 ? Json.Read<LegacyGraph>(state).Convert() :
                    version >= 14 ? Snapshots.GraphAt(state) : Json.Read<Graph>(state);
                if (version < 13) BranchInfo.Normalize(graph);
                graph.Validate();
                if (table == "points")
                {
                    var p = db.Sql("SELECT label,view FROM points WHERE rowid=?", key[0]).Single();
                    Graph.Title(p[0]);
                    Json.Read<Camera>(p[1]).Validate();
                }
                var packed=Snapshots.Pack(graph);
                db.Sql("UPDATE " + table + " SET state=? WHERE rowid=?", packed,key[0]);
                if (db.Sql("SELECT changes()")[0][0] != "1" ||
                    db.Sql("SELECT 1 FROM "+table+" WHERE rowid=? AND state=?",key[0],packed).Count!=1)
                    throw new InvalidDataException("无法升级画布快照。");
            }
        }
    }
}

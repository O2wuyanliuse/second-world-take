using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    // Frozen SQL and backup exported by 29e04de. Never regenerate with the reader under test.
    static class UpgradeTests
    {
        const string Id = "d57ee7d6-764d-4c7d-ab0e-4d5c1788d497";

        static string Key() { return Guid.NewGuid().ToString(); }

        static Graph T20Graph()
        {
            var source = new Node { id=Key(), title="旧港", kind="地点", body="存粮两周" };
            var candidate = new Node { id=Key(), title="转运", kind="设定", body="借船接驳" };
            var record = new ConnectionRecord {
                id=Key(), target=candidate.id, label="方向", intent="共同推演", revision=1,
                note="封港三十天", inputs=new[] { new InputSnapshot { role="主对象", node=source } },
                branch=new BranchInfo { batch=Key(), family=Key(), previous="", action="初次推演",
                    conditions="当前条件", author="手写", versions=new[] {
                        new BranchVersion { content=candidate, revision=1, action="初次推演",
                            status="临时", basis="", open="", note="" }
                    } }
            };
            return new Graph { name="T20 迁移", nodes=new[] {source,candidate}, records=new[] {record},
                placements=new[] {new Placement {nodeId=source.id}, new Placement {nodeId=candidate.id}} };
        }

        static string T20Backup(string file)
        {
            return Directory.GetFiles(Path.GetDirectoryName(file), "worlds.sqlite.v12-*.bak").Single();
        }

        static void MigrateT20()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Key())).FullName;
            var file = Path.Combine(folder, "worlds.sqlite");
            string id;
            using (var store = new WorldStore(file)) id = store.Create(T20Graph()).id;
            using (var db = new Database(file))
            {
                Check.OldRows(db,"timeline",",\"mode\":\"依赖\"");
                db.Sql("PRAGMA user_version=12");
            }
            using (var store = new WorldStore(file))
            {
                var world = store.Open(id);
                Check.Equal(world.graph.records[0].branch.versions[0].mode, "依赖");
                Check.Equal(world.graph.records[0].branch.versions[0].status, "临时");
                using (var db = new Database(file))
                    Check.Equal(db.Sql("PRAGMA user_version")[0][0], WorldStore.Format.ToString());
            }
            Check.Equal(Directory.GetFiles(folder, "worlds.sqlite.v12-*.bak").Length, 1);
            using (var backup = new Database(T20Backup(file)))
            {
                Check.Equal(backup.Sql("PRAGMA user_version")[0][0], "12");
                Check.Equal(backup.Sql("SELECT state FROM timeline").Single()[0].Contains("\"mode\""), false);
            }
        }

        static void RollbackT20()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Key())).FullName;
            var file = Path.Combine(folder, "worlds.sqlite");
            string id;
            using (var store = new WorldStore(file)) id = store.Create(T20Graph()).id;
            using (var db = new Database(file))
            {
                Check.OldRows(db,"timeline",",\"mode\":\"依赖\"");
                db.Sql("PRAGMA user_version=12");
                db.Sql("CREATE TRIGGER stop_t20 BEFORE UPDATE ON timeline BEGIN SELECT RAISE(ABORT,'stop_t20'); END");
            }
            bool failed = false;
            try { new WorldStore(file).Dispose(); }
            catch (IOException e) { failed = e.Message.Contains("stop_t20"); }
            Check.Equal(failed, true);
            using (var original = new Database(file))
            using (var backup = new Database(T20Backup(file)))
            {
                Check.Equal(original.Sql("PRAGMA user_version")[0][0], "12");
                Check.Equal(Json.Write(original.Sql("SELECT * FROM timeline")),
                    Json.Write(backup.Sql("SELECT * FROM timeline")));
                original.Sql("DROP TRIGGER stop_t20");
            }
            using (var retry = new WorldStore(file))
            {
                var world = retry.Open(id);
                Check.Equal(world.graph.records[0].branch.versions[0].mode, "依赖");
            }
        }

        static string Fixture()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Guid.NewGuid().ToString())).FullName;
            var file = Path.Combine(folder, "worlds.sqlite");
            using (var db = new Database(file))
                foreach (var line in File.ReadAllLines("tests/v1.sql")) db.Sql(line);
            return file;
        }

        public class DictionaryPoint
        {
            public string seq { get; set; }
            public string label { get; set; }
        }

        static void Verify(WorldStore store, World w)
        {
            Check.Equal(w.graph.name, "云渡测试");
            Check.Equal(w.graph.placements[0].x, -12.5);
            Check.Equal(w.graph.placements[0].y, 8.0);
            Check.Equal(w.graph.nodes[0].id, w.view.selected);
            Check.Equal(w.graph.links.Single().to, w.graph.nodes[0].id);
            Check.Equal(w.graph.links.Single().period.end, 78);
            Check.Equal(w.view.draft, "潮汐待查");
            Check.Equal(w.view.zoom, 1.25);
            Check.Equal(w.canUndo && w.canRedo, true);
            var seq = Json.Read<DictionaryPoint[]>(Json.Write(store.Points(w.id))).Single().seq;
            var copy = store.FromPoint(w.id, seq);
            Check.Equal(copy.graph.placements[0].x, -12.5);
            var next = store.Change(w.id, w.revision, null, 1, w.view);
            Check.Equal(next.graph.placements[0].x, 99.0);
        }

        static string OnlyBackup(string file)
        {
            return Directory.GetFiles(Path.GetDirectoryName(file), "worlds.sqlite.v1-*.bak").Single();
        }

        static void RejectFuture()
        {
            var file = Fixture();
            using (var db = new Database(file)) db.Sql("PRAGMA user_version=99");
            var bytes = File.ReadAllBytes(file);
            Check.Throws(() => new WorldStore(file).Dispose());
            Check.Equal(File.ReadAllBytes(file).SequenceEqual(bytes), true);
            Check.Equal(Directory.GetFiles(Path.GetDirectoryName(file), "*.bak").Length, 0);
        }

        static void Rollback()
        {
            var file = Fixture();
            using (var db = new Database(file))
                db.Sql(@"CREATE TRIGGER stop_upgrade BEFORE UPDATE ON points
                    BEGIN SELECT RAISE(ABORT, 'stop_upgrade'); END");
            bool interrupted = false;
            try { new WorldStore(file).Dispose(); }
            catch (IOException e) { interrupted = e.Message.Contains("stop_upgrade"); }
            Check.Equal(interrupted, true);
            using (var original = new Database(file))
            using (var copy = new Database(OnlyBackup(file)))
            {
                Check.Equal(original.Sql("PRAGMA user_version")[0][0], "1");
                foreach (var table in new[] { "worlds", "timeline", "points", "current_edges" })
                {
                    var sql = "SELECT * FROM " + table + " ORDER BY rowid";
                    Check.Equal(Json.Write(original.Sql(sql)), Json.Write(copy.Sql(sql)));
                }
                original.Sql("DROP TRIGGER stop_upgrade");
            }
            using (var retry = new WorldStore(file)) Verify(retry, retry.Open(Id));
            Check.Equal(Directory.GetFiles(Path.GetDirectoryName(file), "*.bak").Length, 2);
        }

        static void ReopenAndRestore(string file)
        {
            using (var store = new WorldStore(file))
                Check.Equal(store.Open(Id).graph.placements[0].x, 99.0);
            var backup = OnlyBackup(file);
            using (var copy = new Database(backup))
                Check.Equal(copy.Sql("PRAGMA user_version")[0][0], "1");
            var restored = file + ".restored";
            File.Copy(backup, restored);
            using (var store = new WorldStore(restored)) Verify(store, store.Open(Id));
        }

        static void UpgradeGroups()
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Guid.NewGuid().ToString())).FullName;
            var file = Path.Combine(folder, "groups.sqlite");
            using (var db = new Database(file))
                foreach (var line in File.ReadAllLines("tests/v2.sql")) db.Sql(line);
            using (var store = new WorldStore(file))
            {
                var w = store.Open("a8ff5979-23c1-46da-a677-fdba38aa09c7");
                Check.Equal(w.graph.placements[0].groupId != null, true);
                Check.Equal(w.graph.placements[0].collapsed, false);
                Verify(store, w);
                Check.Equal(Directory.GetFiles(folder, "*.v2-*.bak").Length, 1);
            }
            File.WriteAllBytes(file+".swt", Convert.FromBase64String(File.ReadAllText("tests/v2-backup.b64")));
            using (var store = new WorldStore(file+".new"))
                Verify(store, store.Restore(Archive.Read(file+".swt")));
        }

        // Frozen v3 data from 0275f26 includes an embedded image, a redo step and a checkpoint.
        // v4 from c8cabd8 also carries a character with a legacy body and an input snapshot.
        // v5 from 9001916 adds separate traits on the live and snapshotted character.
        static void UpgradePictures(int version)
        {
            var folder = Directory.CreateDirectory(Path.Combine("build", Guid.NewGuid().ToString())).FullName;
            var file = Path.Combine(folder, "pictures.sqlite");
            string id;
            using (var db = new Database(file))
            {
                foreach (var line in File.ReadAllLines("tests/v" + version + ".sql")) db.Sql(line);
                id = db.Sql("SELECT id FROM images").Single()[0];
                db.Sql(@"CREATE TRIGGER stop_pictures BEFORE UPDATE ON points
                    BEGIN SELECT RAISE(ABORT, 'stop_pictures'); END");
            }
            bool failed = false;
            try { new WorldStore(file).Dispose(); }
            catch (IOException e) { failed = e.Message.Contains("stop_pictures"); }
            Check.Equal(failed, true);
            using (var db = new Database(file))
            {
                Check.Equal(db.Sql("PRAGMA user_version")[0][0], version.ToString());
                db.Sql("DROP TRIGGER stop_pictures");
            }
            File.WriteAllBytes(file+".swt", Convert.FromBase64String(File.ReadAllText("tests/v" + version + "-backup.b64")));
            using (var store = new WorldStore(file))
            {
                foreach (var w in new[] { store.Open(id), store.Restore(Archive.Read(file+".swt")) })
                {
                    Check.Equal(w.graph.records.Length, version >= 4 ? 1 : 0);
                    if (version >= 4)
                    {
                        Check.Equal(w.graph.nodes[0].kind, "人物");
                        Check.Equal(w.graph.nodes[0].body, "旧版人物的正文");
                    Check.Equal(w.graph.nodes[0].traits, version >= 5 ? "保留的旧备注" : "");
                    Check.Equal(w.graph.nodes[0].details.Count, version == 6 ? 1 : 0);
                    if (version == 6) Check.Equal(w.graph.nodes[0].details["identity"], "引航员");
                    Check.Equal(w.graph.sources.Length, 0);
                        Check.Equal(w.graph.records[0].inputs[0].node.traits, w.graph.nodes[0].traits);
                        Check.Equal(w.graph.records[0].inputs[0].node.body, "旧版人物的正文");
                    }
                    Check.Equal(store.Image(w.id, w.graph.nodes[0].images.Single(), false).StartsWith("data:image/png"), true);
                    Verify(store, w);
                }
            }
            Check.Equal(Directory.GetFiles(folder, "*.v" + version + "-*.bak").Length, 2);
        }

        public static void Run()
        {
            var file = Fixture();
            using (var store = new WorldStore(file))
            {
                Check.Equal(store.Open(Id).revision, 4);
                Check.Equal(store.Open("4387bfc8-972a-4af0-8d57-6737e0ade833").archived, true);
                Verify(store, store.Open(Id));
            }
            UpgradeGroups();
            UpgradePictures(3);
            UpgradePictures(4);
            UpgradePictures(5);
            UpgradePictures(6);
            MigrateT20();
            RollbackT20();
            ReopenAndRestore(file);
            Rollback();
            RejectFuture();
            var backup = file + ".swt";
            File.WriteAllBytes(backup, Convert.FromBase64String(File.ReadAllText("tests/v1-backup.b64")));
            using (var store = new WorldStore(file + ".fresh"))
            {
                var imported = store.Restore(Archive.Read(backup));
                Check.Equal(imported.id != Id, true);
                Verify(store, imported);
            }
            Console.WriteLine("PASS frozen v1/v2/v3/v4/v5/v6 and T20 v12-to-current database migration, backup, rollback, retry, restore and future refusal");
        }
    }
}

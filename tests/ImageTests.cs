using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class ImageTests
    {
        const string Pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";

        static void FailWrite(string file, WorldStore store, World w, ImageAsset asset)
        {
            using (var db = new Database(file))
            {
                db.Sql(@"CREATE TRIGGER fail_image BEFORE INSERT ON timeline
                    BEGIN SELECT RAISE(ABORT,'fail_image'); END");
                bool failed = false;
                try { store.Change(w.id, w.revision, w.graph, 0, w.view, new[] { new ImageUpload { asset = asset } }); }
                catch (IOException e) { failed = e.Message.Contains("fail_image"); }
                Check.Equal(failed, true);
                db.Sql("DROP TRIGGER fail_image");
                Check.Equal(db.Sql("SELECT count(*) FROM images")[0][0], "0");
                Check.Equal(store.Open(w.id).revision, w.revision);
            }
        }

        static void InvalidBatch(string file, WorldStore store, World w, ImageAsset asset)
        {
            var graph = Json.Read<Graph>(Json.Write(w.graph));
            var bad = new ImageAsset { hash = new string('0', 64), content = Pixel };
            graph.nodes[0].images = new[] { asset.hash, bad.hash };
            var uploads = new[] { new ImageUpload { asset = asset }, new ImageUpload { asset = bad } };
            Check.Throws(() => store.Change(w.id, w.revision, graph, 0, w.view, uploads));
            using (var db = new Database(file))
                Check.Equal(db.Sql("SELECT count(*) FROM images")[0][0], "0");
            Check.Equal(store.Open(w.id).revision, w.revision);
        }

        static void CheckRecovery(WorldStore store, World w, string file, ImageAsset asset)
        {
            var original = "data:image/png;base64," + Pixel;
            store.Checkpoint(w.id, w.revision, true);
            var checkpoint = store.FromPoint(w.id, "1");
            Check.Equal(store.Image(checkpoint.id, asset.hash, false), original);
            w = store.Change(w.id, w.revision, null, -1, w.view);
            var data = store.Backup(w.id);
            Check.Equal(data.images.Length, 1);
            data.Export(file + ".swt");
            using (var fresh = new WorldStore(file + ".fresh"))
            {
                var copy = fresh.Restore(Archive.Read(file + ".swt"));
                copy = fresh.Change(copy.id, copy.revision, null, 1, copy.view);
                Check.Equal(fresh.Image(copy.id, asset.hash, false), original);
                Check.Equal(copy.graph.placements.Last().pinned.images.Single(), asset.hash);
            }
            data.images = new ImageAsset[0];
            Check.Throws(() => store.Restore(data));
            w = store.Change(w.id, w.revision, null, 1, w.view);
            using (var db = new Database(file)) db.Sql("DELETE FROM images WHERE id=?", w.id);
            Check.Throws(() => store.Image(w.id, asset.hash, false));
            Check.Throws(() => store.Backup(w.id));
            var wrong = new ImageAsset { hash = asset.hash };
            wrong.content = Convert.ToBase64String(Convert.FromBase64String(Pixel).Concat(new byte[] { 0 }).ToArray());
            Check.Throws(() => store.Locate(w.id, w.revision, asset.hash, wrong, null));
            store.Locate(w.id, w.revision, asset.hash, asset, null);
            Check.Equal(store.Image(w.id, asset.hash, false), original);
        }

        public static void Run()
        {
            string file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            var asset = new ImageAsset { hash = ImageAsset.Digest(Convert.FromBase64String(Pixel)), content = Pixel };
            using (var store = new WorldStore(file))
            {
                var w = store.Create(new Graph { name = "岛图" });
                var a = Guid.NewGuid().ToString();
                var b = Guid.NewGuid().ToString();
                var island = new Node { id = a, title = "岛", kind = "图片", body = "", images = new[] {asset.hash} };
                var bay = new Node { id = b, title = "湾", kind = "地点", body = "", images = new[] {asset.hash} };
                w.graph.nodes = new[] { island, bay };
                w.graph.placements = new[] { new Placement { nodeId = a }, new Placement { nodeId = b },
                    new Placement { canvasId = b, nodeId = a, pinned = island } };
                Check.Throws(() => store.Change(w.id, w.revision, w.graph, 0, w.view));
                InvalidBatch(file, store, w, asset);
                FailWrite(file, store, w, asset);
                w = store.Change(w.id, w.revision, w.graph, 0, w.view, new[] { new ImageUpload { asset = asset } });
                CheckRecovery(store, w, file, asset);
            }
            Console.WriteLine("PASS image batch rollback, deduplication, backup, checkpoint, missing and wrong original");
        }
    }
}

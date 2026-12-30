using System;
using System.IO;
using System.Text;
using System.Linq;

namespace Swt.Tests
{
    static class SourceTests
    {
        static SourceRef Location(string path, string key)
        {
            return new SourceRef { id = Guid.NewGuid().ToString(), path = path, key = key,
                work = "岚港", volume = "", chapter = "序章", category = "正文", edition = "草案" };
        }

        public static void Run()
        {
            string file = Path.Combine("build", Guid.NewGuid() + ".sqlite");
            var bytes = Encoding.UTF8.GetBytes("海上有雾");
            var hash = ImageAsset.Digest(bytes);
            var asset = new SourceAsset { hash = hash, content = Convert.ToBase64String(bytes), format = "TXT",
                encoding = "utf-8", key = hash + "/TXT/utf-8",
                blocks = new[] { new SourceBlock { at = "行 1", kind = "正文", text = "海上有雾" } } };
            using (var store = new WorldStore(file))
            using (var db = new Database(file))
            {
                var w = store.Create(new Graph { name = "岚港" });
                var g = new Graph { name = w.graph.name, sources = new[] {
                    Location("甲/序章.txt", asset.key), Location("乙/序章.txt", asset.key)
                }};
                Check.Throws(() => store.Change(w.id, w.revision, g, 0, w.view));
                var batch = new[] { asset };
                db.Sql("CREATE TRIGGER stop_import BEFORE INSERT ON timeline BEGIN SELECT RAISE(ABORT,'stop_import'); END");
                try { store.Change(w.id, w.revision, g, 0, w.view, null, batch); }
                catch (IOException ex) { Check.Equal(ex.Message.Contains("stop_import"), true); }
                Check.Equal(db.Sql("SELECT count(*) FROM sources")[0][0], "0");
                db.Sql("DROP TRIGGER stop_import");
                w = store.Change(w.id, w.revision, g, 0, w.view, null, batch);
                store.Checkpoint(w.id, w.revision, true);
                var current = store.Backup(w.id,true);
                current.Validate();
                Check.Equal(current.documents.Single().content,asset.content);
                Check.Equal(current.points.Length,0);
                var point = store.FromPoint(w.id, "1");
                Check.Equal(store.Source(point.id, asset.key).content, asset.content);
                w = store.Change(w.id, w.revision, null, -1, w.view);
                Check.Equal(w.graph.sources.Length, 0);
                Check.Equal(store.Backup(w.id,true).documents.Length,0);
                var archive = store.Backup(w.id);
                Check.Equal(archive.documents.Length, 1);
                archive.Export(file + ".swt");
                using (var other = new WorldStore(file + ".new"))
                {
                    var copy = other.Restore(Archive.Read(file + ".swt"));
                    copy = other.Change(copy.id, copy.revision, null, 1, copy.view);
                    Check.Equal(copy.graph.sources.Length, 2);
                    Check.Equal(other.Source(copy.id, asset.key).blocks.Single().text, "海上有雾");
                }
                archive.documents[0].content = "AAAA";
                Check.Throws(() => store.Restore(archive));
                archive.documents = new SourceAsset[0];
                Check.Throws(() => store.Restore(archive));
                g.sources[0].path = "../原文.txt";
                Check.Throws(g.Validate);
            }
            Console.WriteLine("PASS document transaction, shared contents, undo, restore, redo and invalid assets");
        }
    }
}

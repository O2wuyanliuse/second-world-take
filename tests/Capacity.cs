// Standalone capacity regression. Valid deterministic PNGs contain random RGB pixels.
using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Swt.Tests
{
    static class Capacity
    {
        static ImageUpload Picture(int seed)
        {
            using (var bmp = new Bitmap(2048, 1024, PixelFormat.Format24bppRgb))
            using (var stream = new MemoryStream())
            {
                var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
                var data = bmp.LockBits(rect, ImageLockMode.WriteOnly, bmp.PixelFormat);
                var rgb = new byte[data.Stride * bmp.Height];
                new Random(seed).NextBytes(rgb);
                Marshal.Copy(rgb, 0, data.Scan0, rgb.Length);
                bmp.UnlockBits(data);
                bmp.Save(stream, ImageFormat.Png);
                var bytes = stream.ToArray();
                return new ImageUpload { asset = new ImageAsset {
                    hash = ImageAsset.Digest(bytes), content = Convert.ToBase64String(bytes)
                } };
            }
        }

        static World Populate(WorldStore store)
        {
            var w = store.Create(new Graph { name = "海图档案" });
            var graph = w.graph;
            graph.nodes = Enumerable.Range(1, 12).Select(i => new Node {
                id = Guid.NewGuid().ToString(), title = "海图 " + i, body = new string('海', 400), kind = "图片"
            }).ToArray();
            graph.placements = graph.nodes.Select(n => new Placement { nodeId = n.id }).ToArray();
            for (int i = 0; i < 8; i++)
            {
                var pic = Picture(i);
                graph.nodes[i].images = new[] { pic.asset.hash };
                graph.nodes[11].images = graph.nodes[11].images.Concat(new[] { pic.asset.hash }).ToArray();
                w = store.Change(w.id, w.revision, graph, 0, w.view, new[] { pic });
            }
            var size = new FileInfo(file).Length;
            for (int i = 1; i <= 120; i++)
            {
                graph.placements[0].x = i;
                w = store.Change(w.id, w.revision, graph, 0, w.view);
            }
            Console.WriteLine("DB bytes after images {0}, after moves {1}", size, new FileInfo(file).Length);
            store.Checkpoint(w.id, w.revision, true);
            return store.Change(w.id, w.revision, null, -1, w.view);
        }

        static readonly string file = Path.Combine("build", "capacity-" + Guid.NewGuid());

        static void CheckLimit(Archive archive, string path)
        {
            var target = path + ".protected";
            File.WriteAllText(target, "existing");
            // A repeated short text now compresses easily. Use actual low-compressibility content.
            var graph = Json.Read<Graph>(Json.Write(archive.states.Last()));
            var bytes = new byte[9000];
            new Random(39).NextBytes(bytes);
            graph.nodes[0].body = Convert.ToBase64String(bytes);
            var size = System.Text.Encoding.UTF8.GetByteCount(Json.Write(Snapshots.Pack(graph)));
            int payload = archive.images.Sum(i => i.content.Length);
            int count = (Archive.MaxBody-payload)/size+1;
            archive.states = Enumerable.Repeat(graph,count).ToArray();
            archive.cursor = 0;
            try { archive.Export(target); throw new Exception("oversize archive accepted"); }
            catch (InvalidDataException ex) {
                if (!ex.Message.Contains("128 MB") || File.ReadAllText(target) != "existing" ||
                    Directory.GetFiles("build", Path.GetFileName(target) + ".*.tmp").Any()) throw;
            }
            Console.WriteLine("PASS oversize refusal, previous file intact, no partial file");
        }

        static void TextHistory()
        {
            var path = file + ".text";
            var nodes = Enumerable.Range(0,100).Select(i => new Node {
                id=Guid.NewGuid().ToString(),kind="设定",title="虚构设定"+i,body=new string('港',4000)
            }).ToArray();
            var g = new Graph {name="长正文",nodes=nodes,placements=nodes.Select((n,i) =>
                new Placement {nodeId=n.id,x=i*240}).ToArray()};
            using (var store = new WorldStore(path))
            {
                var w = store.Create(g);
                var original = path + ".swt";
                for (int i=1; i<=110; ++i)
                {
                    g.placements[0].y = i;
                    w.view.draft = "移动"+i;
                    w = store.Change(w.id,w.revision,g,0,w.view);
                    if (i == 10) store.Backup(w.id).Export(original);
                }
                long expanded;
                var estimate = store.BackupEstimate(w.id,out expanded);
                var full = path + ".full.swt";
                store.Backup(w.id).Export(full);
                var fullArchive = Archive.Read(full);
                var length = new FileInfo(full).Length;
                if (fullArchive.states.Length != 111 || fullArchive.cursor != 110 ||
                    fullArchive.points.Length < 5 || length >= Archive.MaxBody || expanded <= Archive.MaxBody ||
                    estimate >= expanded || Math.Abs(estimate-length) > length/10)
                    throw new Exception("Compressed history archive mismatch");
                for (int i=0;i<fullArchive.states.Length;i++)
                    if (fullArchive.states[i].placements[0].y != i || fullArchive.states[i].nodes[0].body != nodes[0].body)
                        throw new Exception("History changed at step " + i);
                using (var db = new Database(path))
                    if (!db.Sql("SELECT state FROM timeline WHERE id=? AND pos=0",w.id).Single()[0].StartsWith("SWTZ1:"))
                        throw new Exception("Timeline snapshot was not compressed");
                var current = store.Backup(w.id,true);
                try { current.Export(original,true); throw new Exception("Snapshot replaced backup"); }
                catch (IOException) { if (Archive.Read(original).cursor != 10) throw; }
                current.Export(path+".current.swt",true);
                var restored = store.Restore(Archive.Read(path+".current.swt"));
                if (restored.canUndo || restored.canRedo || restored.graph.placements[0].y != 110 ||
                    restored.view.draft != "移动110" || restored.graph.nodes.Length != 100 ||
                    store.Open(w.id).cursor != 110 || store.Backup(w.id).states.Length != 111)
                    throw new Exception("Current copy or live history changed");
                Console.WriteLine("PASS 100 x 4000 repeated text, 110 moves, 111 states, {0} points, original intact",fullArchive.points.Length);
                Console.WriteLine("History bytes expanded {0}, estimated {1}, full {2}, current {3}, database {4}",
                    expanded,estimate,length,new FileInfo(path+".current.swt").Length,new FileInfo(path).Length);
            }
        }

        static int Main()
        {
            try { Run(); return Environment.ExitCode; }
            catch (Exception error) { Console.Error.WriteLine("FAIL " + error.Message + "\n" + error.StackTrace); return 1; }
        }

        static void Run()
        {
            var timer = Stopwatch.StartNew();
            TextHistory();
            var path = file + ".swt";
            using (var store = new WorldStore(file))
            {
                var w = Populate(store);
                var data = store.Backup(w.id);
                var shortCopy = store.Backup(w.id,true);
                shortCopy.Validate();
                if (shortCopy.images.Length != 8 || shortCopy.states.Length != 1 || shortCopy.points.Length != 0)
                    throw new Exception("Snapshot lost referenced images");
                Console.WriteLine("{0} states, {1} points, {2} unique images, {3} Base64 bytes",
                    data.states.Length, data.points.Length, data.images.Length, data.images.Sum(n => n.content.Length));
                if (data.states.Length != 129 || data.images.Length != 8 || data.points.Length < 7)
                    throw new Exception("unexpected history");
                try { data.Export(path); }
                catch (Exception ex) {
                    Console.Error.WriteLine("FAIL " + ex.Message);
                    Environment.ExitCode = 1;
                    return;
                }
                Console.WriteLine("Exported {0} bytes at {1} ms", new FileInfo(path).Length, timer.ElapsedMilliseconds);
                var archive = Archive.Read(path);
                var copy = store.Restore(archive);
                var restored = store.Open(copy.id);
                if (!restored.canRedo || restored.graph.placements[0].x != 119 ||
                    archive.points.Length != data.points.Length) throw new Exception("restore mismatch");
                restored = store.Change(copy.id, copy.revision, null, 1, copy.view);
                if (restored.graph.placements[0].x != 120) throw new Exception("redo");
                foreach (var picture in data.images)
                    if (!store.Image(copy.id, picture.hash, false).EndsWith(picture.content, StringComparison.Ordinal))
                        throw new Exception("original");
                File.AppendAllText(path, "x");
                try { Archive.Read(path); throw new Exception("corrupted backup accepted"); }
                catch (InvalidDataException) { Console.WriteLine("PASS corrupt backup rejected"); }
                CheckLimit(data, path);
            }
            Console.WriteLine("PASS large image history, restore and redo. {0} ms, peak working set {1} bytes",
                timer.ElapsedMilliseconds, Process.GetCurrentProcess().PeakWorkingSet64);
        }
    }
}

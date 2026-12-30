using System;
using System.IO;
using System.Linq;
using System.Text;

namespace Swt.Tests
{
    static class QueueTests
    {
        static SourceRef Entry(string name)
        {
            return new SourceRef { path = name, work = "引航录", category = "正文",
                chapter = "", volume = "", edition = "" };
        }

        static SourceAsset Text(string text)
        {
            var bytes = Encoding.UTF8.GetBytes(text);
            var hash = ImageAsset.Digest(bytes);
            return new SourceAsset { key = hash + "/TXT/utf-8", format = "TXT", hash = hash,
                encoding = "utf-8", content = Convert.ToBase64String(bytes),
                blocks = new[] { new SourceBlock { at = "行 1", text = text, kind = "正文" } } };
        }

        static void Rollback(WorldStore store, World world, string file, string task)
        {
            using (var other = new Database(file))
            {
                other.Sql("CREATE TRIGGER interrupt BEFORE INSERT ON timeline BEGIN SELECT RAISE(ABORT,'interrupt'); END");
                try { store.Change(world.id,world.revision,null,0,world.view,null,null,task); }
                catch (IOException e) { Check.Equal(e.Message.Contains("interrupt"),true); }
                Check.Equal(other.Sql("SELECT count(*) FROM sources")[0][0],"0");
                other.Sql("DROP TRIGGER interrupt");
            }
            Check.Equal(store.Queue(world.id).Count(r => r.state == "ready"),1);
            Check.Equal(store.Open(world.id).graph.sources.Length,0);
        }

        public static void Run()
        {
            var file = Path.Combine("build",Guid.NewGuid() + ".sqlite");
            var doc = Text("海图已收妥");
            World world;
            using (var store = new WorldStore(file))
            {
                world = store.Create(new Graph { name = "引航录" });
                var list = store.StartQueue(world.id,new[] { Entry("甲.txt"),Entry("乙.txt"),Entry("甲.txt") });
                Check.Throws(() => store.StartQueue(world.id,new[] { Entry("丙.txt") }));
                var item = list[0].source.id;
                var row = store.StageFile(world.id,item,doc.content,null,null);
                Check.Throws(() => store.FinishFile(world.id,item,row.attempt,Text("另一版"),null));
                store.FinishFile(world.id,item,row.attempt,doc,null);
                Check.Throws(() => store.FinishFile(world.id,item,row.attempt,doc,null));
                store.StageFile(world.id,list[1].source.id,doc.content,null,null);
                Check.Equal(store.Backup(world.id).documents.Length,0);
                Rollback(store,world,file,row.task);
            }
            using (var store = new WorldStore(file))
            {
                var id = world.id;
                var list = store.Queue(id);
                var task = list[0].task;
                Check.Equal(String.Join(",",list.Select(i => i.state)),"ready,pending,missing");
                Check.Equal(store.PreviewFile(id,list[0].source.id).blocks.Single().text,"海图已收妥");
                Check.Equal(store.QueuedBytes(id,list[1].source.id),doc.content);
                Check.Throws(() => store.Change(id,0,null,0,world.view,null,null,task));
                world = store.Change(id,world.revision,null,0,world.view,null,null,task);
                Check.Equal(world.graph.sources.Length,1);
                Check.Equal(store.Queue(store.Restore(store.Backup(id)).id).Length,0);
                var second = list[1].source.id;
                store.FinishFile(id,second,list[1].attempt,null,"中断");
                var retry = store.StageFile(id,second,null,"utf-8",null);
                Check.Throws(() => store.FinishFile(id,second,list[1].attempt,doc,null));
                store.FinishFile(id,second,retry.attempt,doc,null);
                var third = list[2].source.id;
                var last = store.StageFile(id,third,doc.content,null,null);
                store.FinishFile(id,third,last.attempt,doc,null);
                world = store.Change(id,world.revision,null,0,world.view,null,null,task);
                Check.Equal(world.graph.sources.Length,2);
                Check.Equal(store.Queue(id).Last().state,"skipped");
                Check.Equal(store.Backup(id).documents.Length,1);
                Check.Throws(() => store.Change(id,world.revision,null,0,world.view,null,null,task));
                Check.Throws(() => store.ClearQueue(id,"old"));
                store.ClearQueue(id,task);
                Check.Equal(store.Queue(id).Length,0);
                world = store.Change(id,world.revision,null,-1,world.view);
                Check.Equal(world.graph.sources.Length,1);
                world = store.Change(id,world.revision,null,1,world.view);
                Check.Equal(world.graph.sources.Length,2);
            }
            Console.WriteLine("PASS import queue restart, rollback, stale retries, backup isolation and deduplication");
        }
    }
}

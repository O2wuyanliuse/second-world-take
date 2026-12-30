using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt.Tests
{
    static class StudioTests
    {
        static void VerifyReader()
        {
            var page=new ReaderPage {title="虚构海岸",theme="mist",chapters=new[]{
                new ReadingSection {name="开篇",text="<script>fake()</script> & 海"}}};
            string html=ReaderPage.Render(Json.Write(page));
            Check.Equal(html.Contains("<script>"),false);
            Check.Equal(html.Contains("&lt;script&gt;"),true);
            Check.Equal(html.Contains("default-src 'none'"),true);
            page.theme="other";
            Check.Throws(()=>ReaderPage.Render(Json.Write(page)));
            Console.WriteLine("PASS U07 standalone reader page, safe markup, theme and invalid request");
        }

        public static void Run()
        {
            VerifyReader();
            string folder=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString())).FullName;
            string file=Path.Combine(folder,"old.sqlite");
            using(var db=new Database(file))
            {
                foreach(var line in File.ReadAllLines("tests/v21.sql")) db.Sql(line);
                db.Sql("CREATE TRIGGER stop22 BEFORE UPDATE ON timeline BEGIN SELECT RAISE(ABORT,'stop22'); END");
            }
            try {new WorldStore(file).Dispose();throw new Exception("Expected v21 rollback");}
            catch(IOException e){Check.Equal(e.Message.Contains("stop22"),true);}
            using(var db=new Database(file))
            using(var copy=new Database(Directory.GetFiles(folder,"*.v21-*.bak").Single()))
            {
                Check.Equal(db.Sql("PRAGMA user_version").Single()[0],"21");
                Check.Equal(db.Sql("SELECT state FROM timeline")[0][0],copy.Sql("SELECT state FROM timeline")[0][0]);
                db.Sql("DROP TRIGGER stop22");
            }
            using(var store=new WorldStore(file))
            {
                var w=store.Open("37fbfabc-918a-43d4-bec0-fbfd089ccae7");
                Check.Equal(w.graph.studio.eras.Length,0);
                var legacy=store.ExportExchange(w.id,w.revision);
                legacy.schema=21;
                legacy.digest=legacy.Fingerprint();
                var fields=Json.Read<Dictionary<string,object>>(Json.Write(legacy));
                ((Dictionary<string,object>)fields["world"]).Remove("studio");
                File.WriteAllText(file+".json",Json.Write(fields));
                Check.Equal(Json.Write(store.ImportExchange(file+".json",legacy.digest)).Contains("duplicate"),true);
                var era=new StoryEra {id=Guid.NewGuid().ToString(),name="北隘时期",track="交通",
                    fromId=w.graph.nodes[0].id,start=300,end=400,follow=true};
                w.graph.studio.eras=new[]{era};
                Check.Throws(()=>legacyWithNewData(legacy,w));
                era.start=401;
                Check.Throws(()=>w.graph.Validate());
                era.start=300;
                var saved=store.Change(w.id,w.revision,w.graph,0,w.view);
                store.Backup(saved.id).Export(file+".swt");
                var recovered=store.Restore(Archive.Read(file+".swt"));
                Check.Equal(recovered.graph.studio.eras[0].fromId,era.fromId);
                var undo=store.Change(w.id,saved.revision,null,-1,w.view);
                Check.Equal(undo.graph.studio.eras.Length,0);
                var again=store.Change(w.id,undo.revision,null,1,w.view);
                Check.Equal(again.graph.studio.eras[0].end,400);
                var modern=store.ExportExchange(w.id,again.revision);
                modern.Write(file+".v22.json");
                Check.Equal(ExchangePacket.Read(file+".v22.json").world.studio.eras[0].name,era.name);
            }
            Console.WriteLine("PASS U04 v21 rollback, verified backup, v21 exchange, v22 series, invalid periods, history, JSON and restore");
        }

        static void legacyWithNewData(ExchangePacket legacy,World w)
        {
            legacy.world=w.graph;
            legacy.AsArchive();
        }
    }
}

// Only Tests.exe compiles the interruption probes. A new child process opens a fictional fixture.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class MigrationTests
    {
        const string Id="4e11d268-0049-437f-9e88-037f734c4ec0";
        static string interrupt;
        static Action concurrentWrite;

        static string Seed()
        {
            var folder=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString()));
            var file=Path.Combine(folder.FullName,"migration.sqlite");
            using (var db=new Database(file))
                foreach (var sql in File.ReadAllLines("tests/v19.sql")) db.Sql(sql);
            return file;
        }

        public static int Interrupt(string step,string key)
        {
            Guid parsed;
            if (!Guid.TryParseExact(key,"D",out parsed) || (step!="staged" && step!="converted")) return 2;
            interrupt=step;
            using (var store=new WorldStore(Path.Combine("build",parsed.ToString(),"migration.sqlite"))) return 3;
        }

        public static void Probe(string step,Database db)
        {
            if (step=="staged" && concurrentWrite!=null) concurrentWrite();
            if (interrupt==null) return;
            if (step=="staged") db.Sql("PRAGMA cache_size=1");
            if (step!=interrupt) return;
            if (step=="converted")
            {
                var state=db.Sql("SELECT state FROM timeline WHERE pos=5").Single()[0];
                Check.Equal(new Snapshots().Unpack(state).Contains("\"scope\":null"),true);
            }
            Environment.Exit(step=="staged"?73:74);
        }

        static string Snapshot(string path)
        {
            using (var db=new Database(path))
            {
                Check.Equal(db.Sql("PRAGMA integrity_check").Single()[0],"ok");
                Check.Equal(db.Sql("PRAGMA user_version").Single()[0],"19");
                var tables=new[]{"worlds","points","timeline","images","sources","current_edges"};
                return Json.Write(tables.Select(t=>db.Sql("SELECT * FROM "+t+" ORDER BY rowid")).ToArray());
            }
        }

        static void Crash(string step)
        {
            var path=Seed();
            var dir=Path.GetDirectoryName(path);
            var before=Snapshot(path);
            var start=new ProcessStartInfo(typeof(Check).Assembly.Location,
                "--interrupt-upgrade "+step+" "+Path.GetFileName(dir)) {UseShellExecute=false,CreateNoWindow=true};
            using (var process=Process.Start(start))
            {
                if (!process.WaitForExit(30000)) throw new Exception("Migration fixture timeout");
                Check.Equal(process.ExitCode,step=="staged"?73:74);
            }
            Check.Equal(Snapshot(path),before);
            Check.Equal(Directory.GetFiles(dir,"*.partial").Length,step=="staged"?1:0);
            var backups=Directory.GetFiles(dir,"*.bak");
            Check.Equal(backups.Length,step=="staged"?0:1);
            foreach (var backup in backups) Check.Equal(Snapshot(backup),before);
            using (var store=new WorldStore(path))
            {
                var world=store.Open(Id);
                Check.Equal(world.graph.works[1].pins.Single().follow,true);
                Check.Equal(store.FromPoint(Id,"1").graph.works.Length,2);
                Check.Equal(store.Migration!=null,true);
            }
            var after=Directory.GetFiles(dir,"*.bak");
            Check.Equal(after.Length,backups.Length+1);
            using (var again=new WorldStore(path)) Check.Equal(again.Migration,null);
            Check.Equal(Directory.GetFiles(dir,"*.bak").Length,after.Length);
            var restored=Path.Combine(dir,"restored.sqlite");
            File.Copy(after[0],restored);
            using (var store=new WorldStore(restored))
                Check.Equal(store.Open(Id).graph.works[1].pins[0].version,1);
        }

        static void WalRace()
        {
            var file=Seed();
            using (var writer=new Database(file))
            {
                Check.Equal(writer.Sql("PRAGMA journal_mode=WAL").Single()[0],"wal");
                writer.Sql("UPDATE worlds SET edits=14");
                concurrentWrite=()=>writer.Sql("UPDATE worlds SET edits=15");
                try { new WorldStore(file).Dispose(); throw new Exception("Concurrent update overwritten"); }
                catch (InvalidDataException e) { Check.Equal(e.Message.Contains("备份期间"),true); }
                finally { concurrentWrite=null; }
                Check.Equal(writer.Sql("PRAGMA user_version").Single()[0],"19");
                Check.Equal(writer.Sql("SELECT edits FROM worlds").Single()[0],"15");
                var bak=Directory.GetFiles(Path.GetDirectoryName(file),"*.bak").Single();
                using (var snapshot=new Database(bak))
                    Check.Equal(snapshot.Sql("SELECT edits FROM worlds").Single()[0],"14");
            }
            using (var store=new WorldStore(file)) Check.Equal(store.Open(Id).graph.works.Length,2);
            using (var db=new Database(file)) Check.Equal(db.Sql("SELECT edits FROM worlds").Single()[0],"15");
        }

        static void MutatedRow()
        {
            var file=Seed();
            using (var db=new Database(file))
                db.Sql("CREATE TRIGGER scramble AFTER UPDATE ON points BEGIN UPDATE points SET state='{}' WHERE seq=new.seq; END");
            var before=Snapshot(file);
            try { new WorldStore(file).Dispose(); throw new Exception("Invalid migrated row accepted"); }
            catch (InvalidDataException e) { Check.Equal(e.Data["swtUpgrade"].ToString().Contains(".bak"),true); }
            Check.Equal(Snapshot(file),before);
        }

        static void Future()
        {
            var file=Seed();
            using (var db=new Database(file)) db.Sql("PRAGMA user_version=201");
            var bytes=File.ReadAllBytes(file);
            try { new WorldStore(file).Dispose(); throw new Exception("Opened a future database"); }
            catch (InvalidDataException e) { Check.Equal(e.Data["swtUpgrade"].ToString().Contains("201"),true); }
            Check.Equal(bytes.SequenceEqual(File.ReadAllBytes(file)),true);
            Check.Equal(Directory.GetFiles(Path.GetDirectoryName(file)).Length,1);
        }

        public static void Run()
        {
            Crash("staged");
            Crash("converted");
            WalRace();
            MutatedRow();
            Future();
            Console.WriteLine("PASS T46 interrupted backup and conversion, WAL race, six-table rollback, verified restore, silent mutation, future refusal");
        }
    }
}

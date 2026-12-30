using System;
using System.IO;
using System.Linq;
using Swt.Install;

namespace Swt.Tests
{
    static class InstallTests
    {
        static string Read(string root,string version)
        {
            return File.ReadAllText(Path.Combine(root,Versions.Product,version,"ui","index.html"));
        }

        static void Update(string root,string zip)
        {
            using (var file=File.OpenRead(zip)) Versions.Apply(root,"安装或更新",file);
        }

        static void Main(string[] args)
        {
            var root=Directory.CreateDirectory(Path.Combine("build","install-"+Guid.NewGuid())).FullName;
#if PRODUCTION
            var legacy=Directory.CreateDirectory(Path.Combine(root,"SWT-本地候选","首用试用数据")).FullName;
            string witness=Path.Combine(legacy,"do-not-touch");
            File.WriteAllText(witness,"isolated");
#endif
            Update(root,args[0]);
            var first=Read(root,Versions.Active);
            string folder=Path.Combine(root,Versions.Product,Versions.Data);
            var db=Path.Combine(folder,"worlds.sqlite");
            var file=Path.Combine(folder,"保留.swt");
            string id;
            using (var store=new WorldStore(db))
            {
                var world=store.Create(new Graph{name="灯船测试"});
                id=world.id;
                store.Backup(id).Export(file);
            }
            byte[] original=File.ReadAllBytes(file);
            using (var guard=File.Open(Path.Combine(folder,"instance.lock"),FileMode.Open,FileAccess.ReadWrite,FileShare.None))
            {
                try { Update(root,args[1]); throw new Exception("Updated while open"); }
                catch (IOException) { }
            }
            using (var broken=new MemoryStream(new byte[64]))
            {
                try { Versions.Apply(root,"安装或更新",broken); throw new Exception("Damaged ZIP accepted"); }
                catch (InvalidDataException) { }
            }
            if (Read(root,Versions.Active)!=first) throw new Exception("Previous version changed");
            Update(root,args[1]);
            var second=Read(root,Versions.Active);
            if (first==second || Read(root,Versions.Previous)!=first) throw new Exception("Update failed");
            Versions.Apply(root,"回退程序",null);
            if (Read(root,Versions.Active)!=first || Read(root,Versions.Previous)!=second) throw new Exception("Rollback");
            Versions.Apply(root,"回退程序",null);
            Versions.Apply(root,"卸载并保留数据",null);
            if (Directory.Exists(Path.Combine(root,Versions.Product,Versions.Active))) throw new Exception("Still active");
            if (!original.SequenceEqual(File.ReadAllBytes(file))) throw new Exception("Backup changed");
            Update(root,args[1]);
            using (var store=new WorldStore(db))
                if (store.Open(id).graph.name!="灯船测试" || store.Restore(Archive.Read(file)).graph.name!="灯船测试")
                    throw new Exception("Recovery failed");
            var installed=Path.Combine(root,Versions.Product,Versions.Active);
            if (Directory.Exists(Path.Combine(installed,"样本")))
            {
                foreach (var name in new[]{"鸣潮港","群岛夜航","松岬半岛"})
                using (var store=new WorldStore(Path.Combine(root,name+".sqlite")))
                {
                    var sample=Archive.Read(Path.Combine(installed,"样本",name+".swt"));
                    var demo=store.Restore(sample);
                    if (demo.graph.name!=name || !demo.canUndo) throw new Exception("Sample restore failed");
                    if (name=="鸣潮港" && (demo.graph.claims.Length!=1 || demo.graph.maps.Length!=1 ||
                        demo.graph.links.Length!=2 || demo.graph.sources.Length!=1 ||
                        ChronologyEngine.Read(demo.graph).calendar!="白帆历")) throw new Exception("Incomplete sample");
                }
                Console.WriteLine("PASS all three packaged fictional worlds independently restored with history");
            }
#if PRODUCTION
            if(File.ReadAllText(witness)!="isolated" || Directory.Exists(Path.Combine(installed,"作品数据")))
                throw new Exception("Unexpected data location");
            Console.WriteLine("PASS stable data separation and RC directory preserved");
#endif
            Console.WriteLine("PASS T50 install, busy lock, broken ZIP, update, rollback twice, detach, reinstall, database and backup restore");
        }
    }
}

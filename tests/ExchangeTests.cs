// T47. The only shared data between the two throwaway libraries is a checked JSON file.
using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class ExchangeTests
    {
        static void InvalidFiles(WorldStore store,string path,ExchangePacket original)
        {
            var bad=path+".bad.json";
            Action<Action<ExchangePacket>> reject=mutate=>{
                var p=ExchangePacket.Read(path);
                mutate(p);
                File.WriteAllText(bad,Json.Write(p));
                Check.Throws(()=>store.ImportExchange(bad,null));
            };
            reject(p=>p.images=new ImageAsset[0]);
            reject(p=>p.documents=new SourceAsset[0]);
            reject(p=>p.documents[0].content="AAAA");
            reject(p=>p.world.sources[0].path="../lost.txt");
            reject(p=>p.world.nodes=new[]{p.world.nodes[0],p.world.nodes[0]});
            reject(p=>p.world.links[0].to=Guid.NewGuid().ToString());
            reject(p=>p.formatVersion=2);
            reject(p=>p.schema=99);
            reject(p=>p.revision=1.5);
            reject(p=>p.world.name="修改后内容");
            Check.Throws(()=>store.ImportExchange(path,"changed"));
            Check.Equal(Json.Write(store.Catalog()),"[]");
            Check.Equal(ExchangePacket.Read(path).digest,original.digest);
        }

        static World FirstImport(WorldStore store,string path,ExchangePacket packet,string file)
        {
            var info=Json.Write(store.ImportExchange(path,null));
            Check.Equal(info.Contains(packet.source) && info.Contains(packet.digest),true);
            Check.Equal(Json.Write(store.Catalog()),"[]");
            using (var raw=new Database(file))
            {
                raw.Sql("CREATE TRIGGER fail_import BEFORE INSERT ON sources BEGIN SELECT RAISE(ABORT,'no space'); END");
                try { store.ImportExchange(path,packet.digest); throw new Exception("Expected failed import"); }
                catch (IOException e) { Check.Equal(e.Message.Contains("no space"),true); }
                raw.Sql("DROP TRIGGER fail_import");
                Check.Equal(raw.Sql("SELECT count(*) FROM worlds").Single()[0],"0");
                Check.Equal(raw.Sql("SELECT count(*) FROM images").Single()[0],"0");
            }
            store.ImportExchange(path,packet.digest);
            using (var raw=new Database(file))
            {
                var id=raw.Sql("SELECT id FROM worlds").Single()[0];
                var w=store.Open(id);
                Check.Equal(id!=packet.source && w.view.draft=="" && !w.canUndo,true);
                Check.SameJson(Json.Write(w.graph),Json.Write(packet.world));
                Check.Equal(store.Source(id,w.graph.sources[0].key).blocks[0].text,"北岸灯塔");
                Check.Equal(store.Image(id,w.graph.nodes[0].images[0],false).StartsWith("data:image/png"),true);
                Check.Equal(Json.Write(store.ExchangeSource(id)).Contains(packet.source),true);
                return w;
            }
        }

        public static void Run()
        {
            var root=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString())).FullName;
            var path=Path.Combine(root,"islands.json");
            var file=Path.Combine(root,"destination.sqlite");
            ExchangePacket packet;
            using (var source=new WorldStore(Path.Combine(root,"source.sqlite")))
            {
                var w=IndependentTests.Fixture(source);
                var other=new Node {id=Guid.NewGuid().ToString(),title="港口",kind="地点",body="虚构港口"};
                w.graph.nodes=w.graph.nodes.Concat(new[]{other}).ToArray();
                w.graph.placements=w.graph.placements.Concat(new[]{new Placement {nodeId=other.id,x=320}}).ToArray();
                w.graph.links=new[]{new Link {id=Guid.NewGuid().ToString(),label="通往",from=w.graph.nodes[0].id,to=other.id}};
                w=source.Change(w.id,w.revision,w.graph,0,w.view);
                packet=source.ExportExchange(w.id,w.revision);
                packet.Write(path);
                Check.Equal(File.ReadAllText(path).Contains("未完成的灯号"),false);
                Check.Equal(source.ExportExchange(w.id,w.revision).digest,packet.digest);
                Check.Equal(Json.Write(source.ImportExchange(path,packet.digest)).Contains("\"duplicate\":true"),true);
            }
            string local;
            using (var fresh=new WorldStore(file))
            {
                InvalidFiles(fresh,path,packet);
                var w=FirstImport(fresh,path,packet,file);
                local=w.id;
                w.graph.name="本地修订";
                fresh.Change(w.id,w.revision,w.graph,0,w.view);
            }
            using (var again=new WorldStore(file))
            {
                var result=Json.Write(again.ImportExchange(path,packet.digest));
                Check.Equal(result.Contains("\"duplicate\":true") && result.Contains("本地修订"),true);
                var conflict=ExchangePacket.Read(path);
                conflict.world.name="同身份不同内容";
                conflict.digest=conflict.Fingerprint();
                conflict.Write(path+".changed.json");
                Check.Throws(()=>again.ImportExchange(path+".changed.json",null));
                Check.Equal(again.Open(local).graph.name,"本地修订");
                using (var raw=new Database(file)) Check.Equal(raw.Sql("SELECT count(*) FROM worlds").Single()[0],"1");
            }
            Console.WriteLine("PASS T47 clean library JSON, work versions, evidence and image closure, invalid paths/links, rollback, changed preview, duplicate after restart");
        }
    }
}

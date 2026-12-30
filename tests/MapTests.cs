// T30-T35 map contracts. Geometry is versioned, measured only with a scale, and
// suggestions enter the same candidate inbox as other author-reviewed proposals.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt.Tests
{
    static class MapTests
    {
        static string Id() { return Guid.NewGuid().ToString(); }
        static AtlasMap Map()
        {
            return new AtlasMap {id=Id(),name="岚港区域",width=1000,height=600,km=100,
                layers=new[]{"基础","路线"},features=new[]{
                new MapFeature {id=Id(),layer="基础",type="point",name="岚港",
                    points=new[]{new[]{.3,.5}},period=null},
                new MapFeature {id=Id(),layer="路线",type="line",name="补给线",
                    points=new[]{new[]{.1,.5},new[]{.3,.5},new[]{.6,.4}},period=null}}};
        }
        static Graph Graph()
        {
            var n=new Node {id=Id(),title="岚港",kind="地点",body="虚构港口"};
            return new Graph {name="地图验收",nodes=new[]{n},
                placements=new[]{new Placement {nodeId=n.id}}};
        }
        static Map Row(object value) { return Json.Read<Map>(Json.Write(value)); }

        static void Calibration(WorldStore store,World w,AtlasMap map)
        {
            Func<Map> measure=()=>Row(store.MapRequest(w.id,w.revision,"measure",map,null,w.view,null));
            var f=map.features[1];
            f.points=new[]{new[]{0d,.5},new[]{1d,.5}};
            Check.Equal(Convert.ToDouble(measure()["km"]),100d);
            f.type="area";
            f.points=new[]{new[]{0d,0d},new[]{1d,0d},new[]{1d,1d},new[]{0d,1d},new[]{0d,0d}};
            Check.Equal(Convert.ToDouble(measure()["area"]),6000d);
            map.km=null;
            Check.Equal(measure()["area"],null);
            Check.Equal(Convert.ToDouble(measure()["portion"]),1d);
            f.points[4]=new[]{.1,.2};
            Check.Throws(()=>measure());
            f.points[4]=new[]{0d,0d};
            f.points[0][0]=-1;
            Check.Throws(()=>measure());
        }

        static void Versions(WorldStore store,World w)
        {
            var m=Map();
            var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
            m.hash=ImageAsset.Digest(png);
            m.features=new MapFeature[0];
            var upload=new ImageUpload {asset=new ImageAsset {hash=m.hash,content=Convert.ToBase64String(png)}};
            var result=(World)store.MapRequest(w.id,w.revision,"save",m,null,w.view,new[]{upload});
            Check.Equal(result.graph.maps.Length,2);
            var copy=store.Restore(store.Backup(w.id));
            Check.Equal(copy.graph.maps[1].features.Length,0);
            Check.Equal(copy.graph.maps[0].features.Length,2);
            Check.Equal(store.Image(copy.id,m.hash,false).StartsWith("data:image/png"),true);
            var undo=store.Change(result.id,result.revision,null,-1,result.view);
            Check.Equal(undo.graph.maps.Length,1);
            var restored=store.Change(undo.id,undo.revision,null,1,undo.view);
            Check.Equal(restored.graph.maps.Length,2);
        }

        static void SeedStorage()
        {
            var file=Path.Combine("build",Id()+".sqlite");
            string world;
            using (var db=new WorldStore(file)) world=db.Create(Graph()).id;
            using (var db=new Database(file)) db.Sql("PRAGMA user_version=16");
            using (var store=new WorldStore(file))
            {
                var w=store.Open(world);
                var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
                var map=Map();
                map.width=1920;
                map.height=960;
                map.recipe=Json.Write(new {v=1,config=new {seed="852741"}});
                map.features[0].generated="towns";
                map.hash=ImageAsset.Digest(png);
                var upload=new ImageUpload {asset=new ImageAsset {hash=map.hash,content=Convert.ToBase64String(png)}};
                var next=(World)store.MapRequest(w.id,w.revision,"save",map,null,w.view,new[]{upload});
                var copy=store.Restore(store.Backup(next.id));
                Check.Equal(copy.graph.maps[0].recipe,map.recipe);
                Check.Equal(copy.graph.maps[0].features[0].generated,"towns");
                map.features[0].generated="rivers";
                Check.Throws(()=>store.MapRequest(w.id,next.revision,"save",map,null,w.view,null));
            }
            Check.Equal(Directory.GetFiles("build",Path.GetFileName(file)+".v16-*.bak").Length,1);
            Console.WriteLine("PASS v16 upgrade copy, generator metadata, layer type and seed backup recovery");
        }

        static void Hierarchy()
        {
            string file=Path.Combine("build",Id()+".sqlite");
            using(var db=new Database(file))
            {
                foreach(var line in File.ReadAllLines("tests/v22.sql"))db.Sql(line);
                db.Sql("CREATE TRIGGER block23 BEFORE UPDATE ON timeline BEGIN SELECT RAISE(ABORT,'block23'); END");
            }
            try{new WorldStore(file).Dispose();throw new Exception("Expected v22 migration failure");}
            catch(IOException e){Check.Equal(e.Message.Contains("block23"),true);}
            using(var db=new Database(file))
            {
                Check.Equal(db.Sql("PRAGMA user_version")[0][0],"22");
                db.Sql("DROP TRIGGER block23");
            }
            using(var store=new WorldStore(file))
            {
                var w=store.Open("36416588-41ec-42ac-bb98-b2b742e7a2e4");
                var top=Map();
                var local=Map();
                local.parent=top.id;
                local.region=new[]{.1,.15,.7,.6};
                w.graph.maps=new[]{local};
                Check.Throws(()=>w.graph.Validate());
                w.graph.maps=new[]{top,local};
                w.graph.Validate();
                top.parent=local.id;top.region=local.region;
                Check.Throws(()=>w.graph.Validate());
                top.parent=null;top.region=null;
                local.region[1]=-1;
                Check.Throws(()=>w.graph.Validate());
                local.region[1]=.15;
                var saved=store.Change(w.id,w.revision,w.graph,0,w.view);
                store.Backup(w.id).Export(file+".swt");
                var copy=store.Restore(Archive.Read(file+".swt"));
                Check.Equal(copy.graph.maps[1].parent,copy.graph.maps[0].id);
                var packet=store.ExportExchange(saved.id,saved.revision);
                packet.Write(file+".json");
                Check.Equal(ExchangePacket.Read(file+".json").world.maps[1].region[2],.7);
                packet.schema=22;
                Check.Throws(()=>packet.AsArchive());
                Check.Equal(Directory.GetFiles("build",Path.GetFileName(file)+".v22-*.bak").Length,2);
            }
            Console.WriteLine("PASS v22 migration interruption, recovery, map parent, cycle, extent, archive and JSON");
        }

        public static void Run()
        {
            Hierarchy();
            SeedStorage();
            var file=Path.Combine("build",Id()+".sqlite");
            using (var store=new WorldStore(file))
            {
                var world=store.Create(Graph());
                var map=Map();
                var saved=(World)store.MapRequest(world.id,world.revision,"save",map,null,world.view,null);
                Check.Equal(saved.graph.maps.Length,1);
                var read=(AtlasMap[])store.MapRequest(saved.id,saved.revision,"read",null,null,saved.view,null);
                Check.Equal(read[0].features.Length,2);
                var measured=Row(store.MapRequest(saved.id,saved.revision,"measure",read[0],null,saved.view,null));
                Check.Equal(measured["ok"],true);
                Check.Equal(Convert.ToDouble(measured["km"])>0,true);
                read[0].km=null;
                Check.Equal(Row(store.MapRequest(saved.id,saved.revision,"measure",read[0],null,saved.view,null))["ok"],false);
                var draft=(World)store.MapRequest(saved.id,saved.revision,"candidate",null,
                    new MapCandidate {title="补给线草案",text="建议先核对港口与补给线的比例尺。",refs=saved.graph.nodes.Select(n=>n.id).ToArray()},
                    saved.view,null);
                Check.Equal(draft.graph.candidates[0].batch,"地图草案");
                Check.Equal(draft.graph.maps.Length,1);
                var bad=Map();
                bad.features[1].points=new[]{new[]{.1,.5},new[]{.1,.5}};
                Check.Throws(()=>store.MapRequest(draft.id,draft.revision,"save",bad,null,draft.view,null));
                var area=Map();
                area.features=new[]{new MapFeature {id=Id(),layer="基础",type="area",name="港区",
                    points=new[]{new[]{.1,.1},new[]{.9,.1},new[]{.1,.9},new[]{.9,.9},new[]{.1,.1}}}};
                Check.Throws(()=>store.MapRequest(draft.id,draft.revision,"save",area,null,draft.view,null));
                var changed=Map(); changed.id=read[0].id; changed.width=2000;
                Check.Throws(()=>store.MapRequest(draft.id,draft.revision,"save",changed,null,draft.view,null));
                Calibration(store,draft,Map());
                Versions(store,draft);
            }
            Console.WriteLine("PASS map versions, image restore, undo, geometry, 100 km width, 6000 square km, no invented scale");
        }
    }
}

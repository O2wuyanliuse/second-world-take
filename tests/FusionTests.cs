using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    static class FusionTests
    {
        static World Seed(WorldStore db,string name)
        {
            var key=Guid.NewGuid().ToString();
            var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
            var image=new ImageAsset {hash=ImageAsset.Digest(png),content=Convert.ToBase64String(png)};
            var node=new Node {id=key,title="同名灯塔",kind="地点",body=name,images=new[]{image.hash}};
            return db.Restore(new Archive {format=WorldStore.Format,view=new Camera {draft="不带入"},
                images=new[]{image},points=new PointRecord[0],states=new[]{new Graph {name=name,
                    nodes=new[]{node},placements=new[]{new Placement {nodeId=key}}}}});
        }

        public static void Run()
        {
            string file=Path.Combine("build",Guid.NewGuid()+".sqlite");
            using (var db=new WorldStore(file))
            {
                var a=Seed(db,"北港");
                var b=Seed(db,"南港");
                var plan=new FusionPlan {name="对照",sources=new[]{a,b}.Select(w=>new FusionSource {
                    id=w.id,revision=w.revision,nodes=new[]{w.graph.nodes[0].id}}).ToArray()};
                Check.Throws(()=>db.Fuse(plan));
                plan.confirmed=true;
                plan.sources[1].revision++;
                Check.Throws(()=>db.Fuse(plan));
                plan.sources[1].revision--;
                var second=plan.sources[1];
                plan.sources[1]=plan.sources[0];
                Check.Throws(()=>db.Fuse(plan));
                plan.sources[1]=second;
                using (var raw=new Database(file))
                    raw.Sql("CREATE TRIGGER noimage BEFORE INSERT ON images BEGIN SELECT RAISE(ABORT,'noimage'); END");
                try { db.Fuse(plan); throw new Exception("No failure injected"); }
                catch (IOException e) { Check.Equal(e.Message.Contains("noimage"),true); }
                using (var raw=new Database(file))
                {
                    raw.Sql("DROP TRIGGER noimage");
                    Check.Equal(raw.Sql("SELECT count(*) FROM worlds").Single()[0],"2");
                }
                var branches=new[]{"晨","昼","夜"}.Select(n=>{plan.name=n; return db.Fuse(plan);}).ToArray();
                var child=branches[0];
                var g=child.graph;
                Check.Equal(g.nodes.Select(x=>x.id).Distinct().Count(),2);
                Check.Equal(g.origins[0].items[0].node,a.graph.nodes[0].id);
                Check.Equal(g.origins[0].items[0].local,g.nodes[0].id);
                Check.Equal(g.origins[1].world,b.id);
                Check.Equal(child.view.draft,"");
                Check.Equal(g.records.Length+g.links.Length,0);
                Check.Equal(db.Backup(child.id).images.Length,1);
                g.nodes[0].title="晨塔";
                g.placements[0].x=123;
                db.Change(child.id,child.revision,g,0,child.view);
                foreach (var w in branches.Skip(1).Concat(new[]{a,b}))
                {
                    var same=db.Open(w.id);
                    Check.Equal(same.revision,w.revision);
                    Check.Equal(same.graph.nodes[0].title,"同名灯塔");
                    Check.Equal(same.graph.placements[0].x,w.graph.placements[0].x);
                }
                var next=db.Open(child.id);
                next.graph.origins[0].name="替换来源";
                Check.Throws(()=>db.Change(child.id,next.revision,next.graph,0,next.view));
                db.Backup(child.id).Export(file+".swt");
            }
            using (var fresh=new WorldStore(file+".copy"))
            {
                var restored=fresh.Restore(Archive.Read(file+".swt"));
                Check.Equal(restored.graph.origins.Length,2);
                Check.Equal(restored.graph.nodes[0].title,"晨塔");
                Check.Equal(fresh.Image(restored.id,restored.graph.nodes[0].images[0],false).StartsWith("data:image/png"),true);
            }
            Console.WriteLine("PASS T43 two parents, three independent branches, stale revision, atomic images, historical origins, offline restore");
        }
    }
}

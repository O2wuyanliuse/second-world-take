// T45. Only generated images, text and throwaway directories take part in these checks.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;

namespace Swt.Tests
{
    static class IndependentTests
    {
        internal static World Fixture(WorldStore db)
        {
            var bytes=Encoding.UTF8.GetBytes("北岸灯塔");
            var hash=ImageAsset.Digest(bytes);
            var doc=new SourceAsset {hash=hash,content=Convert.ToBase64String(bytes),format="TXT",
                encoding="utf-8",key=hash+"/TXT/utf-8",blocks=new[]{new SourceBlock {at="行 1",kind="正文",text="北岸灯塔"}}};
            var src=new SourceRef {id=Guid.NewGuid().ToString(),key=doc.key,path="航志.txt",category="正文",
                work="北岸",chapter="",volume="",edition="第 1 版"};
            var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
            var picture=new ImageAsset {hash=ImageAsset.Digest(png),content=Convert.ToBase64String(png)};
            var node=new Node {id=Guid.NewGuid().ToString(),kind="地点",title="北岸",body="虚构",
                images=new[]{picture.hash}};
            var claim=new Claim {id=Guid.NewGuid().ToString(),node=node.id,text="北岸有灯塔",
                evidence=new[]{new Evidence {source=src.id,key=src.key,direction="支持",excerpt="北岸灯塔"}}};
            var g=new Graph {name="双港",nodes=new[]{node},placements=new[]{new Placement {nodeId=node.id}},
                sources=new[]{src},claims=new[]{claim}};
            var w=db.Restore(new Archive {format=WorldStore.Format,view=new Camera {draft="未完成的灯号"},
                states=new[]{g},points=new PointRecord[0],images=new[]{picture},documents=new[]{doc}});
            Action<WorkCommand> run=c=>w=(World)db.WorkRequest(w.id,w.revision,c,w.view);
            foreach (var name in new[]{"北岸","南岸","西岸"})
                run(new WorkCommand {action="create",name=name});
            var a=w.graph.works[0].id;
            var b=w.graph.works[1].id;
            var cId=w.graph.works[2].id;
            run(new WorkCommand {action="add",work=a,content=new SettingVersion {title="航标",text="蓝灯",
                scope=new RuleScope {subject=node.id,attribute="颜色",value="蓝色"}}});
            var key=w.graph.works[0].settings[0].id;
            run(new WorkCommand {action="share",work=a,setting=key,confirmed=true,readers=new[]{b,cId}});
            run(new WorkCommand {action="reuse",mode="follow",work=b,setting=key,version=1,confirmed=true});
            run(new WorkCommand {action="reuse",mode="derivation",work=cId,setting=key,version=1,
                content=new SettingVersion {title="航标",text="红灯"},note="不同水域",confirmed=true});
            db.Checkpoint(w.id,w.revision,true);
            run(new WorkCommand {action="revise",work=a,setting=key,version=1,
                content=new SettingVersion {title="航标",text="白灯"}});
            return w;
        }

        static void DamageAndCopy(WorldStore db,string file,string output)
        {
            var w=Fixture(db);
            var extra=db.Backup(w.id);
            var plan=new IndependentPlan {name="新群岛"};
            var stamp=w.revision;
            Check.Throws(()=>db.Independent(w.id,stamp-1,plan,null));
            using (var raw=new Database(file))
            {
                raw.Sql("DELETE FROM images WHERE id=?",w.id);
                raw.Sql("DELETE FROM sources WHERE id=?",w.id);
                var info=Json.Write(db.Independent(w.id,stamp,plan,null));
                Check.Equal(info.Contains("航志.txt") && info.Contains("原图"),true);
                plan.confirmed=true;
                Check.Throws(()=>db.Independent(w.id,stamp,plan,null));
                var wrong=new Archive {states=new[]{new Graph {name="空"}},format=WorldStore.Format,
                    view=new Camera(),points=new PointRecord[0]};
                Check.Throws(()=>db.Independent(w.id,stamp,plan,wrong));
                raw.Sql("CREATE TRIGGER fullDisk BEFORE INSERT ON sources BEGIN SELECT RAISE(ABORT,'disk full'); END");
                try { db.Independent(w.id,stamp,plan,extra); throw new Exception("Expected failed copy"); }
                catch (IOException e) { Check.Equal(e.Message.Contains("disk full"),true); }
                raw.Sql("DROP TRIGGER fullDisk");
                Check.Equal(raw.Sql("SELECT count(*) FROM worlds").Single()[0],"1");
                Check.Equal(raw.Sql("SELECT count(*) FROM images").Single()[0],"0");
                Check.Equal(db.Open(w.id).graph.works[1].pins[0].follow,true);
                var copy=(World)db.Independent(w.id,stamp,plan,extra);
                Check.Equal(copy.id!=w.id && copy.graph.name==plan.name,true);
                Check.Equal(copy.view.draft,w.view.draft);
                Check.Equal(db.Open(w.id).revision,stamp);
                Check.Equal(raw.Sql("SELECT count(*) FROM sources WHERE id=?",w.id).Single()[0],"0");
                var archive=db.Backup(copy.id);
                Check.Equal(archive.states.Length,extra.states.Length);
                Check.Equal(archive.points.Length,extra.points.Length);
                Check.Equal(archive.states.Concat(archive.points.Select(p=>p.graph)).SelectMany(g=>g.works)
                    .All(work=>work.pins.Length==0 && work.uses.All(u=>u.mode!="derivation")),true);
                archive.Export(output,true);
            }
        }

        static void RequiredReference()
        {
            var path=Path.Combine("build",Guid.NewGuid()+".sqlite");
            using (var db=new WorldStore(path))
            {
                var w=Fixture(db);
                var work=w.graph.works[0];
                var rule=work.settings[0];
                var cmd=new WorkCommand {action="revise",work=work.id,setting=rule.id,version=2,
                    content=new SettingVersion {title="雾号",text="缺少引航员",
                        scope=new RuleScope {requires=Guid.NewGuid().ToString()}}};
                var next=(World)db.WorkRequest(w.id,w.revision,cmd,w.view);
                var plan=new IndependentPlan {name="已补齐"};
                var pending=Json.Write(db.Independent(next.id,next.revision,plan,null));
                Check.Equal(pending.Contains("雾号"),true);
                plan.confirmed=true;
                Check.Throws(()=>db.Independent(next.id,next.revision,plan,null));
                cmd.version=3;
                cmd.content.scope.requires=w.graph.nodes[0].id;
                var fixedWorld=(World)db.WorkRequest(next.id,next.revision,cmd,next.view);
                var copy=(World)db.Independent(next.id,fixedWorld.revision,plan,null);
                Check.Equal(copy.graph.works[1].uses[0].local.scope.requires,copy.graph.nodes[0].id);
            }
        }

        public static void Run()
        {
            RequiredReference();
            var root=Directory.CreateDirectory(Path.Combine("build",Guid.NewGuid().ToString()));
            var folder=root.CreateSubdirectory("source").FullName;
            var file=Path.Combine(folder,"worlds.sqlite");
            var saved=Path.Combine(root.FullName,"independent.swt");
            using (var db=new WorldStore(file)) DamageAndCopy(db,file,saved);
            Directory.Move(folder,Path.Combine(root.FullName,"offline"));
            using (var fresh=new WorldStore(Path.Combine(root.FullName,"fresh.sqlite")))
            {
                var w=fresh.Restore(Archive.Read(saved));
                var g=w.graph;
                Check.Equal(fresh.Source(w.id,g.claims[0].evidence[0].key).blocks[0].text,"北岸灯塔");
                Check.Equal(fresh.Image(w.id,g.nodes[0].images[0],false).StartsWith("data:image/png"),true);
                Check.Equal(g.works[1].uses[0].local.text,"白灯");
                Check.Equal(g.works[2].uses[0].frozenBasis.text,"蓝灯");
                Check.Equal(g.works[2].uses[0].local.text,"红灯");
                Check.Equal(g.works[0].settings[0].versions[0].scope.subject,g.nodes[0].id);
                Check.Equal(fresh.FromPoint(w.id,"1").graph.works[1].uses[0].local.text,"蓝灯");
                var prev=fresh.Change(w.id,w.revision,null,-1,w.view);
                Check.Equal(prev.graph.works[1].uses[0].local.text,"蓝灯");
                Check.Equal(prev.graph.works[1].uses[0].id,g.works[1].uses[0].id);
                Check.Equal(fresh.Change(w.id,prev.revision,null,1,prev.view).graph.works[1].uses[0].local.text,"白灯");
            }
            Console.WriteLine("PASS T45 missing image/document, wrong archive, simulated disk error, atomic copy, moved source, fresh reopen, works, provenance, history and points");
        }
    }
}

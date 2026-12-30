// Materialize a separate world from its current revision, all history and checkpoints.
// A supplemental archive contributes matching assets only. The source world is never repaired in place.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class IndependentPlan
    {
        public string name;
        public bool confirmed;
    }

    sealed partial class WorldStore
    {
        sealed class Inventory
        {
            public readonly List<string> missing=new List<string>();
            public readonly List<string> unresolved=new List<string>();
            public int images,documents,repaired;
        }

        static IEnumerable<Graph> AllGraphs(Archive archive)
        {
            return archive.states.Concat(archive.points.Select(p=>p.graph));
        }

        static string MissingImage(IEnumerable<Graph> graphs,string hash)
        {
            foreach (var g in graphs)
            {
                var item=g.nodes.Concat(g.bin.nodes).FirstOrDefault(n=>n.images.Contains(hash));
                if (item!=null) return "原图 · "+item.title+" · "+hash.Substring(0,12);
                var map=g.maps.FirstOrDefault(m=>m.hash==hash);
                if (map!=null) return "地图底图 · "+map.name+" · "+hash.Substring(0,12);
            }
            return "历史原图 · "+hash.Substring(0,Math.Min(hash.Length,12));
        }

        Inventory IndependentAssets(string id,Archive data,Archive extra)
        {
            var result=new Inventory();
            var graphs=AllGraphs(data);
            var images=ImageAsset.References(graphs);
            var documents=SourceAsset.Keys(graphs);
            result.images=images.Count;
            result.documents=documents.Count;
            var originals=new List<ImageAsset>();
            var sources=new List<SourceAsset>();
            var suppliedImages=(extra==null?new ImageAsset[0]:extra.images).ToDictionary(a=>a.hash);
            var suppliedSources=(extra==null?new SourceAsset[0]:extra.documents).ToDictionary(a=>a.key);
            foreach (var hash in images)
            {
                try { originals.Add(ReadImage(id,hash)); }
                catch (InvalidDataException)
                {
                    ImageAsset asset;
                    if (suppliedImages.TryGetValue(hash,out asset)) { originals.Add(asset); result.repaired++; }
                    else result.missing.Add(MissingImage(graphs,hash));
                }
            }
            foreach (var key in documents)
            {
                try { sources.Add(Source(id,key)); }
                catch (InvalidDataException)
                {
                    SourceAsset asset;
                    if (suppliedSources.TryGetValue(key,out asset)) { sources.Add(asset); result.repaired++; }
                    else result.missing.Add("资料 · "+graphs.SelectMany(g=>g.sources).First(s=>s.key==key).path);
                }
            }
            data.images=originals.ToArray();
            data.documents=sources.ToArray();
            return result;
        }

        static void RequiredObjects(Graph graph,Inventory result)
        {
            var nodes=new HashSet<string>(graph.nodes.Select(n=>n.id));
            var sources=graph.works.SelectMany(w=>w.settings).ToDictionary(s=>s.id);
            foreach (var w in graph.works)
            {
                var current=w.settings.Select(s=>s.versions.Last())
                    .Concat(w.pins.Select(p=>sources[p.setting].versions[p.version-1]))
                    .Concat(w.uses.Where(u=>u.mode!="inspiration").Select(u=>u.local));
                foreach (var rule in current)
                {
                    var scope=rule.scope;
                    if (scope==null) continue;
                    if ((scope.requires!="" && !nodes.Contains(scope.requires)) ||
                        (scope.subject!="" && !nodes.Contains(scope.subject)))
                        result.unresolved.Add("《"+w.name+"》 · "+rule.title);
                }
            }
        }

        static void Materialize(Graph g,Dictionary<string,string> keys)
        {
            var entries=g.works.SelectMany(w=>w.settings.Select(s=>new {owner=w.name,setting=s}))
                .ToDictionary(item=>item.setting.id);
            foreach (var w in g.works)
            {
                var uses=w.uses.ToList();
                foreach (var use in uses.Where(u=>u.mode=="derivation"))
                {
                    use.frozenBasis=entries[use.setting].setting.versions[use.version-1];
                    use.mode="copy";
                }
                foreach (var pin in w.pins)
                {
                    var source=entries[pin.setting];
                    var version=source.setting.versions[pin.version-1];
                    var identity=w.id+"/"+pin.setting;
                    if (!keys.ContainsKey(identity)) keys.Add(identity,Guid.NewGuid().ToString());
                    uses.Add(new WorkUse {id=keys[identity],setting=pin.setting,source=source.owner,
                        original=version.title,mode="copy",note="",version=pin.version,local=version});
                }
                w.uses=uses.ToArray();
                w.pins=new WorkPin[0];
            }
        }

        static object DescribeIndependent(World w,Archive data,Inventory inv)
        {
            var graph=w.graph;
            var works=graph.works;
            return new {
                name=graph.name,revision=w.revision,images=inv.images,documents=inv.documents,
                history=data.states.Length,points=data.points.Length,objects=graph.nodes.Length,
                canvases=1+graph.placements.Where(p=>p.canvasId!="root").Select(p=>p.canvasId).Distinct().Count(),
                maps=graph.maps.Length,origins=graph.origins.Select(o=>new {o.name,o.revision}).ToArray(),
                works=works.Select(work=>work.name).ToArray(),
                follow=works.Sum(work=>work.pins.Count(p=>p.follow)),
                fixedCount=works.Sum(work=>work.pins.Count(p=>!p.follow)),
                derivations=works.Sum(work=>work.uses.Count(u=>u.mode=="derivation")),
                versions=works.Sum(work=>work.settings.Sum(s=>s.versions.Length)),
                repaired=inv.repaired,missing=inv.missing.ToArray(),unresolved=inv.unresolved.ToArray()
            };
        }

        public object Independent(string id,int revision,IndependentPlan plan,Archive extra)
        {
            var stamp=db.Sql("PRAGMA data_version").Single()[0];
            var world=Current(id,revision);
            if (world.archived || plan==null) throw new InvalidDataException("请打开未归档的世界。");
            var data=HistoryOf(world);
            foreach (var graph in AllGraphs(data)) graph.Validate();
            if (extra!=null) extra.Validate();
            var inv=IndependentAssets(id,data,extra);
            RequiredObjects(world.graph,inv);
            if (inv.missing.Count==0) data.Validate();
            if (!plan.confirmed) return DescribeIndependent(world,data,inv);
            if (inv.missing.Count!=0 || inv.unresolved.Count!=0)
                throw new InvalidDataException("仍有缺失原件或必要引用，请先补齐。原世界未修改。");
            Graph.Title(plan.name);
            var name=plan.name.Trim();
            if (name==world.graph.name) throw new InvalidDataException("请为独立副本指定不同的名称。");
            var keys=new Dictionary<string,string>();
            foreach (var g in AllGraphs(data))
            {
                Materialize(g,keys);
                if (g.name==world.graph.name) g.name=name;
            }
            return RestoreChecked(data,()=>{
                if (Current(id,revision).archived || db.Sql("PRAGMA data_version").Single()[0]!=stamp)
                    throw new InvalidDataException("原世界已变化，请重新核对。");
            },true);
        }
    }
}

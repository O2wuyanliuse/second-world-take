// Authored branches record two distinct source revisions. No calendar or shared history is inferred.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class OriginItem
    {
        public string node,local,title;
    }

    public sealed class WorldOrigin
    {
        public string world,name;
        public int revision;
        public OriginItem[] items;

        internal static void Validate(WorldOrigin[] origins)
        {
            if (origins==null || (origins.Length!=0 && origins.Length!=2))
                throw new InvalidDataException("衍生世界来源不完整。");
            var worlds=new HashSet<string>();
            var local=new HashSet<string>();
            foreach (var source in origins)
            {
                if (source==null || !CreativeWork.ValidId(source.world) || !worlds.Add(source.world) ||
                    source.revision<1 || source.items==null || source.items.Length==0)
                    throw new InvalidDataException("衍生世界的来源或修订无效。");
                Graph.Title(source.name);
                var nodes=new HashSet<string>();
                foreach (var item in source.items)
                {
                    if (item==null || !CreativeWork.ValidId(item.node) || !CreativeWork.ValidId(item.local) ||
                        item.node==item.local || !nodes.Add(item.node) || !local.Add(item.local))
                        throw new InvalidDataException("来源对象身份无效。");
                    Graph.Title(item.title);
                }
            }
        }

        internal bool Same(WorldOrigin b)
        {
            return world==b.world && name==b.name && revision==b.revision && items.Length==b.items.Length &&
                items.Zip(b.items,(x,y)=>x.local==y.local && x.node==y.node && x.title==y.title).All(x=>x);
        }
    }

    public sealed class FusionSource
    {
        public string id;
        public int revision;
        public string[] nodes;
    }

    public sealed class FusionPlan
    {
        public FusionSource[] sources;
        public string name;
        public bool confirmed;
    }

    sealed partial class WorldStore
    {
        static Node[] Eligible(World w)
        {
            var pending=new HashSet<string>(w.graph.records.Where(r=>r.branch!=null &&
                r.branch.versions.Last().status!="已采纳").Select(r=>r.target));
            return w.graph.nodes.Where(n=>!pending.Contains(n.id)).ToArray();
        }

        World FusionParent(FusionSource pick)
        {
            if (pick==null || !CreativeWork.ValidId(pick.id)) throw new InvalidDataException("请选择有效来源。");
            var w=Current(pick.id,pick.revision);
            if (w.archived) throw new InvalidDataException("来源已归档，请重新选择。");
            return w;
        }

        public object FusionPreview(string id,int revision)
        {
            var w=FusionParent(new FusionSource {id=id,revision=revision});
            var nodes=Eligible(w);
            return new {w.id,w.revision,w.graph.name,skipped=w.graph.nodes.Length-nodes.Length,
                nodes=nodes.Select(n=>new {n.id,n.kind,n.title,images=n.images.Length,
                    preview=n.body.Substring(0,Math.Min(n.body.Length,100))}).ToArray()};
        }

        WorldOrigin ImportSide(World w,string[] selection,int side,List<Node> nodes,List<Placement> layout,
            Dictionary<string,ImageAsset> images)
        {
            if (selection==null || selection.Length==0 || selection.Distinct().Count()!=selection.Length)
                throw new InvalidDataException("请从每个来源至少选择一个对象，不能重复。");
            var available=Eligible(w).ToDictionary(n=>n.id);
            var items=new List<OriginItem>();
            foreach (var id in selection)
            {
                Node n;
                if (id==null || !available.TryGetValue(id,out n)) throw new InvalidDataException("来源对象已变化。");
                foreach (var hash in n.images) images[hash]=ReadImage(w.id,hash);
                var key=Guid.NewGuid().ToString();
                nodes.Add(new Node {id=key,kind=n.kind,title=n.title,body=n.body,images=n.images});
                layout.Add(new Placement {nodeId=key,x=side==0?-185:185,y=(items.Count-(selection.Length-1)/2.0)*390});
                items.Add(new OriginItem {node=n.id,local=key,title=n.title});
            }
            return new WorldOrigin {world=w.id,name=w.graph.name,revision=w.revision,items=items.ToArray()};
        }

        public World Fuse(FusionPlan plan)
        {
            if (plan==null || !plan.confirmed || plan.sources==null || plan.sources.Length!=2)
                throw new InvalidDataException("请核对两份来源，并确认创建新世界。");
            Graph.Title(plan.name);
            var parents=plan.sources.Select(FusionParent).ToArray();
            if (parents[0].id==parents[1].id) throw new InvalidDataException("请选择两个不同的世界。");
            var nodes=new List<Node>();
            var layout=new List<Placement>();
            var images=new Dictionary<string,ImageAsset>();
            var origins=parents.Select((w,i)=>ImportSide(w,plan.sources[i].nodes,i,nodes,layout,images)).ToArray();
            var graph=new Graph {name=plan.name.Trim(),nodes=nodes.ToArray(),placements=layout.ToArray(),origins=origins};
            var data=new Archive {format=Format,states=new[]{graph},view=new Camera(),
                points=new PointRecord[0],images=images.Values.ToArray()};
            return RestoreChecked(data,()=>{ foreach (var p in plan.sources) FusionParent(p); });
        }
    }
}

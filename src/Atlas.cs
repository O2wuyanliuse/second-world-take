// Versioned map geometry belongs to the graph snapshot. Coordinates never depend on topology.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class MapFeature
    {
        public string id,layer,type,name,node,note;
        public string generated;
        public double[][] points;
        public Lifetime period;

        static double Cross(double[] a,double[] b,double[] c)
        {
            return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
        }

        static bool Intersects(double[] a,double[] b,double[] c,double[] d)
        {
            for (int k=0;k<2;k++)
                if (Math.Max(a[k],b[k])<Math.Min(c[k],d[k]) || Math.Max(c[k],d[k])<Math.Min(a[k],b[k]))
                    return false;
            return Cross(a,b,c)*Cross(a,b,d)<=0 && Cross(c,d,a)*Cross(c,d,b)<=0;
        }

        void ValidateArea()
        {
            int n=points.Length-1;
            if (!points[0].SequenceEqual(points[n])) throw new InvalidDataException("区域尚未闭合。");
            double area=0;
            for (int i=0;i<n;i++)
            {
                area+=Cross(points[0],points[i],points[i+1]);
                for (int j=i+2;j<n;j++)
                    if (!(i==0 && j==n-1) && Intersects(points[i],points[i+1],points[j],points[j+1]))
                        throw new InvalidDataException("区域边界相交。");
            }
            if (Math.Abs(area)<1e-12) throw new InvalidDataException("区域没有有效面积。");
        }

        internal void Validate(HashSet<string> layers,HashSet<string> nodes)
        {
            Graph.Title(name);
            if (generated!=null && !(generated=="towns" && type=="point" ||
                (generated=="rivers" || generated=="roads" || generated=="states") && type=="line"))
                throw new InvalidDataException("种子地图的生成层无效。");
            if (!layers.Contains(layer) || (node!=null && !nodes.Contains(node)) || (note??"").Length>4000)
                throw new InvalidDataException("地物图层、关联节点或说明无效。");
            if (period!=null) period.Validate();
            if (points==null || points.Length>512 || !(type=="point" && points.Length==1 ||
                type=="line" && points.Length>=2 || type=="area" && points.Length>=4))
                throw new InvalidDataException("请检查地物类型与端点数。");
            for (int i=0;i<points.Length;i++)
            {
                var p=points[i];
                if (p==null || p.Length!=2 || p.Any(x=>!(x>=0 && x<=1)))
                    throw new InvalidDataException("坐标超出底图。");
                if (i>0 && p.SequenceEqual(points[i-1])) throw new InvalidDataException("相邻端点不能重合。");
            }
            if (type=="area") ValidateArea();
        }
    }

    public sealed class AtlasMap
    {
        public string id,name,hash;
        public string recipe;
        public string parent;
        public double[] region;
        public int width,height;
        public double? km;
        public string[] layers;
        public MapFeature[] features;

        static void CheckHierarchy(AtlasMap[] maps)
        {
            var lookup=maps.ToDictionary(m=>m.id);
            foreach(var child in maps)
            {
                if(child.parent==null && child.region==null)continue;
                var r=child.region;
                if(child.parent==null || r==null || r.Length!=4 || r.Any(v=>!(v>=0 && v<=1)) ||
                    r[0]>=r[2] || r[1]>=r[3])
                    throw new InvalidDataException("局部地图必须标明上级版本和有效范围。");
                var seen=new HashSet<string>();
                var item=child;
                while(item.parent!=null)
                {
                    if(!seen.Add(item.id)||!lookup.TryGetValue(item.parent,out item))
                        throw new InvalidDataException("地图上级缺失或出现循环。");
                }
            }
        }

        internal static void Validate(Graph g)
        {
            if (g.maps==null) g.maps=new AtlasMap[0];
            if (g.maps.Length>128) throw new InvalidDataException("地图版本数量无效。");
            if (g.maps.Length==0) return;
            var nodes=new HashSet<string>(g.nodes.Concat(g.bin.nodes).Select(n=>n.id));
            var ids=new HashSet<string>();
            foreach (var map in g.maps)
            {
                Guid uuid;
                if (map==null || !Guid.TryParseExact(map.id,"D",out uuid) || !ids.Add(map.id) ||
                    map.width<1 || map.height<1 || map.width>32768 || map.height>32768 ||
                    (map.km.HasValue && !(map.km>0 && map.km<=100000000)) ||
                    (map.hash!=null && (map.hash.Length!=64 || !map.hash.All(Uri.IsHexDigit))))
                    throw new InvalidDataException("底图标识、尺寸或比例尺无效。");
                Graph.Title(map.name);
                if (map.recipe!=null && (map.hash==null || map.recipe.Length>96000 ||
                    map.width<256 || map.height<256 || map.width>2048 || map.height>2048 ||
                    map.width%4!=0 || map.height%4!=0 || map.width*map.height>2400000))
                    throw new InvalidDataException("种子地图缺少对应的底图或参数过长。");
                if (map.layers==null || map.layers.Length<1 || map.layers.Length>64 ||
                    map.features==null || map.features.Length>5000)
                    throw new InvalidDataException("地图图层或地物数量无效。");
                var layers=new HashSet<string>();
                foreach (var layer in map.layers)
                {
                    Graph.Title(layer);
                    if (!layers.Add(layer)) throw new InvalidDataException("图层名称重复。");
                }
                foreach (var f in map.features)
                {
                    if (f==null || !Guid.TryParseExact(f.id,"D",out uuid) || !ids.Add(f.id))
                        throw new InvalidDataException("地物标识缺失或重复。");
                    f.Validate(layers,nodes);
                }
                foreach (var group in map.features.Where(f=>f.type=="point" && f.node!=null).GroupBy(f=>f.node))
                {
                    long last=Int64.MinValue;
                    foreach (var f in group.OrderBy(x=>x.period==null || x.period.start==null ? Int32.MinValue : (int)x.period.start))
                    {
                        long start=f.period==null || f.period.start==null ? Int32.MinValue : (int)f.period.start;
                        if (start<last) throw new InvalidDataException("同一地点的点位时段重叠，请用迁址或调整起止年。");
                        last=f.period==null || f.period.end==null ? Int64.MaxValue : (int)f.period.end;
                    }
                }
            }
            CheckHierarchy(g.maps);
        }

        internal static void CheckVersions(Graph original,Graph next)
        {
            if (original.maps==null) original.maps=new AtlasMap[0];
            if (next.maps==null) next.maps=new AtlasMap[0];
            var before=original.maps.ToDictionary(m=>m.id);
            foreach (var m in next.maps)
            {
                AtlasMap old;
                if (before.TryGetValue(m.id,out old) && (m.hash!=old.hash || m.width!=old.width || m.height!=old.height ||
                    m.parent!=old.parent || !(m.region??new double[0]).SequenceEqual(old.region??new double[0])))
                    throw new InvalidDataException("更换底图必须创建新版本。");
            }
        }
    }
}

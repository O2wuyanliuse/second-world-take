// Map commands validate versioned geometry before the normal world transaction.
// Geographic suggestions remain candidates until the author accepts them.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class MapCandidate
    {
        public string title,text;
        public string[] refs=new string[0];
    }

    sealed partial class WorldStore
    {
        static AtlasMap CopyMap(AtlasMap map) { return Json.Read<AtlasMap>(Json.Write(map)); }

        public object MapRequest(string id,int revision,string action,AtlasMap map,MapCandidate candidate,
            Camera view,ImageUpload[] uploads)
        {
            var world=Current(id,revision);
            if (world.archived) throw new InvalidDataException("归档世界不可编辑地图。");
            if (action=="read") return world.graph.maps ?? new AtlasMap[0];
            if (action=="measure")
            {
                if (map==null) throw new InvalidDataException("请先选择地图。");
                map=CopyMap(map);
                // Measurement checks only the local geometry. The parent lives in the full snapshot.
                map.parent=null;
                map.region=null;
                var sample=new Graph {name="测量",nodes=world.graph.nodes,bin=world.graph.bin,maps=new[]{map}};
                AtlasMap.Validate(sample);
                return Measure(map);
            }
            if (action=="candidate") return SaveMapCandidate(world,candidate,view);
            if (action!="save" || map==null) throw new InvalidDataException("地图操作无效。");
            map=CopyMap(map);
            var graph=Json.Read<Graph>(Json.Write(world.graph));
            graph.maps=(graph.maps??new AtlasMap[0]).Where(m=>m.id!=map.id).Concat(new[]{map}).ToArray();
            graph.Validate();
            var changed=Change(id,revision,graph,0,view,uploads);
            return changed;
        }

        static object Measure(AtlasMap map)
        {
            var line=map.features.FirstOrDefault(f=>f.type=="line" || f.type=="area");
            if (line==null) return new {ok=false,reason="请先选择一条折线或一个区域。"};
            double total=0,area=0;
            for (int i=1;i<line.points.Length;i++)
            {
                var a=line.points[i-1]; var b=line.points[i];
                total+=Math.Sqrt(Math.Pow((b[0]-a[0])*map.width,2)+Math.Pow((b[1]-a[1])*map.height,2));
                area+=a[0]*b[1]-a[1]*b[0];
            }
            double? portion=line.type=="area" ? (double?)(Math.Abs(area)/2) : null;
            double? km=total*map.km/map.width;
            return new {ok=map.km.HasValue,km,relative=total/map.width,portion,
                area=portion*map.km*map.km*map.height/map.width,assumption="横向全宽标尺，等比平面近似"};
        }

        object SaveMapCandidate(World world,MapCandidate candidate,Camera view)
        {
            if (candidate==null || String.IsNullOrWhiteSpace(candidate.text) || candidate.text.Length>1000)
                throw new InvalidDataException("地理草案内容无效。");
            var ids=new HashSet<string>(world.graph.nodes.Select(n=>n.id));
            if (candidate.refs==null || candidate.refs.Any(id=>!ids.Contains(id)))
                throw new InvalidDataException("地理草案引用了不存在的节点。");
            var graph=Json.Read<Graph>(Json.Write(world.graph));
            var item=new Candidate {id=Guid.NewGuid().ToString(),batch="地图草案",origin="manual",
                title=String.IsNullOrWhiteSpace(candidate.title)?"地理草案":candidate.title.Trim(),
                text=candidate.text.Trim(),basis="地图校验后的待审草案 · 修订 "+world.revision,
                refs=candidate.refs.Select(x=>"n:"+x).ToArray()};
            item.Validate();
            graph.candidates=new[]{item}.Concat(graph.candidates).ToArray();
            return Change(world.id,world.revision,graph,0,view);
        }
    }
}

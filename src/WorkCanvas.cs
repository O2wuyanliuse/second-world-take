// A placement is an explicit snapshot. Neither editor can silently rewrite the other one.
using System;
using System.IO;
using System.Linq;

namespace Swt
{
    sealed partial class WorldStore
    {
        static SettingVersion CanvasContent(Graph graph,CreativeWork work,WorkCommand c)
        {
            var local=work.uses.SingleOrDefault(u=>u.setting==c.setting && u.mode!="inspiration");
            if (local!=null && c.localId==local.id && c.version==local.version) return local.local;
            var own=work.settings.SingleOrDefault(s=>s.id==c.setting);
            if (own!=null && c.version==own.versions.Length) return own.versions.Last();
            var pin=work.pins.SingleOrDefault(p=>p.setting==c.setting);
            if (pin!=null && c.version==pin.version)
                return graph.works.SelectMany(w=>w.settings).Single(s=>s.id==pin.setting).versions[pin.version-1];
            throw new InvalidDataException("只能关联本作当前生效的设定，请重新核对版本。");
        }

        static void CanvasBinding(Graph g,CreativeWork work,WorkCommand c,Camera view)
        {
            if (!c.confirmed || view==null || !CreativeWork.ValidId(c.setting))
                throw new InvalidDataException("请确认设定和画布对象。");
            var content=CanvasContent(g,work,c);
            var previous=work.canvas.SingleOrDefault(b=>b.setting==c.setting);
            if (c.action=="unlinkNode")
            {
                if (previous==null || previous.node!=c.node) throw new InvalidDataException("关联已经变化。");
                work.canvas=work.canvas.Where(b=>b!=previous).ToArray();
                return;
            }
            if (previous!=null) throw new InvalidDataException("这条设定已有画布对象，请先定位或解除关联。");
            string id=c.node;
            if (c.action=="toCanvas")
            {
                if (!new[]{"通用对象","设定","人物","地点","组织","事件","灵感","问题"}.Contains(c.kind))
                    throw new InvalidDataException("请选择对象类型。");
                if (view.canvasId!="root" && !g.nodes.Any(n=>n.id==view.canvasId))
                    throw new InvalidDataException("当前画布已变化，请重新打开。");
                Graph.Coordinates(c.x,c.y);
                id=Guid.NewGuid().ToString();
                var node=new Node {id=id,title=content.title,body=content.text,kind=c.kind};
                var spot=new Placement {nodeId=id,canvasId=view.canvasId,x=c.x,y=c.y};
                g.nodes=g.nodes.Concat(new[]{node}).ToArray();
                g.placements=g.placements.Concat(new[]{spot}).ToArray();
                if (view.canvasId!="root")
                {
                    double x=g.placements.Where(p=>p.canvasId=="root").Select(p=>p.x).DefaultIfEmpty(0).Max();
                    g.placements=g.placements.Concat(new[]{new Placement {nodeId=id,x=x+300,y=0}}).ToArray();
                }
                view.selected=id;
                view.others=new string[0];
            }
            else if (!g.nodes.Any(n=>n.id==id)) throw new InvalidDataException("关联对象已移除。");
            var link=new WorkBinding {setting=c.setting,node=id,version=c.version};
            work.canvas=work.canvas.Concat(new[]{link}).ToArray();
        }
    }
}

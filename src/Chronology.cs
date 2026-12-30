using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    // Integer world years stay separate from short relative-day scenarios.
    public sealed class TimelineSpan
    {
        public string id,node,kind,state,owner,map,layer,group;
        public int? start,end;
        public double[] xy;
        public bool shared;

        public bool Contains(int year)
        {
            return start.HasValue && year>=start.Value && (!end.HasValue || year<end.Value);
        }
    }

    public sealed class TimelineEvent
    {
        public string id,name,node,detail;
        public int? year;
    }

    public sealed class WorldChronology
    {
        public string calendar = "世界历";
        public TimelineSpan[] spans = new TimelineSpan[0];
        public TimelineEvent[] events = new TimelineEvent[0];
    }

    public sealed class ChronologySlice
    {
        public int year;
        public string calendar;
        public TimelineSpan[] spans;
        public TimelineEvent[] events;
        public Link[] links;
        public MapFeature[] features;
        public string[] unknown;
    }

    public sealed class ChronologyCorrection
    {
        public string action="preview",targetId;
        public int oldYear,newYear;
        public bool confirmed;
    }

    public sealed class CorrectionPlan
    {
        public Graph graph;
        public int oldYear,newYear,changed;
        public string[] differences = new string[0];
    }

    public sealed class ProjectionRequest
    {
        public string mode,question;
        public int days=30;
        public int year;
        public string[] assumptions = new string[0];
    }

    public sealed class ProjectionStage
    {
        public int day;
        public string title,summary;
        public string[] nodes = new string[0];
    }

    public sealed class ProjectionPlan
    {
        public string id,label,mode,calendar;
        public int sourceRevision,days;
        public int? worldYear;
        public string[] assumptions = new string[0];
        public ProjectionStage[] stages = new ProjectionStage[0];
    }

    public sealed class ProjectionBatch
    {
        public string id,mode,question;
        public int sourceRevision,days;
        public int? worldYear;
        public string[] assumptions = new string[0];
        public ProjectionPlan[] plans = new ProjectionPlan[0];
    }

    public sealed class ChronologyInput
    {
        public string action,targetId,mode,question;
        public int year,oldYear,newYear,days;
        public bool confirmed;
        public string[] assumptions = new string[0],selected = new string[0];
        public ProjectionBatch batch;
    }

    public static class ChronologyEngine
    {
        static readonly string[] Kinds={"state","position","governance","area","custom"};
        const string StorageKey="__swt:chronology";

        public static bool Empty(WorldChronology chronology)
        {
            return chronology==null || (chronology.spans==null || chronology.spans.Length==0) &&
                (chronology.events==null || chronology.events.Length==0) && chronology.calendar=="世界历";
        }

        public static WorldChronology Read(Graph graph)
        {
            if(graph==null || graph.nodes==null) return new WorldChronology();
            var node=Carrier(graph);
            if(node==null || String.IsNullOrWhiteSpace(node.details[StorageKey])) return new WorldChronology();
            return Json.Read<WorldChronology>(node.details[StorageKey]);
        }

        // Format 21 keeps the world clock in a reserved field. Recycling its carrier must
        // not change the calendar or create a second competing clock on restore.
        static Node Carrier(Graph graph)
        {
            var removed=graph.bin==null || graph.bin.nodes==null ? new Node[0] : graph.bin.nodes;
            return graph.nodes.Concat(removed).FirstOrDefault(x=>x!=null && x.details!=null && x.details.ContainsKey(StorageKey));
        }

        public static void Set(Graph graph,WorldChronology chronology)
        {
            if(graph==null || graph.nodes==null || graph.nodes.Length==0)
                throw new InvalidDataException("时间数据需要至少一个世界节点。");
            if(chronology==null) chronology=new WorldChronology();
            var node=Carrier(graph) ?? graph.nodes[0];
            if(node.details==null) node.details=new Dictionary<string,string>();
            if(Empty(chronology)) node.details.Remove(StorageKey);
            else node.details[StorageKey]=Json.Write(chronology);
        }

        public static void Validate(WorldChronology chronology,HashSet<string> nodes=null)
        {
            if (chronology==null || String.IsNullOrWhiteSpace(chronology.calendar) ||
                chronology.calendar.Length>80 || chronology.spans==null || chronology.events==null)
                throw new InvalidDataException("世界时间结构无效。");
            var ids=new HashSet<string>();
            foreach(var span in chronology.spans) ValidateSpan(span,ids,nodes);
            foreach(var item in chronology.events) ValidateEvent(item,ids,nodes);
            CheckOverlap(chronology.spans);
        }

        static void ValidateSpan(TimelineSpan span,HashSet<string> ids,HashSet<string> nodes)
        {
            if(span==null || String.IsNullOrWhiteSpace(span.id) || span.id.Length>100 || !ids.Add(span.id) ||
                String.IsNullOrWhiteSpace(span.kind) || !Kinds.Contains(span.kind) ||
                (nodes!=null && (String.IsNullOrWhiteSpace(span.node) || !nodes.Contains(span.node))))
                throw new InvalidDataException("时间段标识或类型无效。");
            if((span.start==null)!=(span.end==null) && span.start==null)
                throw new InvalidDataException("未知时段不能只有结束年。");
            if(span.start.HasValue && span.end.HasValue && span.end<=span.start)
                throw new InvalidDataException("时间段结束年须晚于起始年。");
            if(span.xy!=null && (span.xy.Length!=2 || span.xy.Any(x=>!(x>=0 && x<=1))))
                throw new InvalidDataException("时间地点坐标必须在 0 到 1 之间。");
            if((span.state??"").Length>200 || (span.owner??"").Length>200 || (span.group??"").Length>100)
                throw new InvalidDataException("时间段说明过长。");
        }

        static void ValidateEvent(TimelineEvent item,HashSet<string> ids,HashSet<string> nodes)
        {
            if(item==null || String.IsNullOrWhiteSpace(item.id) || item.id.Length>100 || !ids.Add(item.id) ||
                String.IsNullOrWhiteSpace(item.name) || item.name.Length>200 ||
                (nodes!=null && (String.IsNullOrWhiteSpace(item.node) || !nodes.Contains(item.node))))
                throw new InvalidDataException("时间事件无效。");
            if((item.detail??"").Length>4000) throw new InvalidDataException("时间事件说明过长。");
        }

        static void CheckOverlap(TimelineSpan[] spans)
        {
            foreach(var group in spans.Where(x=>x.start.HasValue).GroupBy(x=>x.node+"|"+x.kind))
            {
                var ordered=group.OrderBy(x=>x.start.Value).ToArray();
                for(int i=1;i<ordered.Length;i++)
                {
                    var prior=ordered[i-1];
                    if((prior.end==null || ordered[i].start==null || prior.end.Value>ordered[i].start.Value) &&
                        !(prior.shared || ordered[i].shared || group.Key.EndsWith("|custom")))
                        throw new InvalidDataException("同一对象的独占时间段重叠，请改为共同治理或调整边界。");
                }
            }
        }

        public static ChronologySlice Project(Graph graph,int year)
        {
            if(graph==null) throw new InvalidDataException("缺少世界图。");
            var chronology=Read(graph);
            ChronologyEngine.Validate(chronology,new HashSet<string>(graph.nodes.Select(x=>x.id)));
            var active=chronology.spans.Where(x=>x.Contains(year)).ToArray();
            var unknown=chronology.spans.Where(x=>!x.start.HasValue).Select(x=>x.id)
                .Concat(chronology.events.Where(x=>!x.year.HasValue).Select(x=>x.id)).ToArray();
            var links=graph.links.Where(x=>x.period==null || x.period.Contains(year)).ToArray();
            var features=(graph.maps??new AtlasMap[0]).SelectMany(x=>x.features??new MapFeature[0])
                .Where(x=>x.period==null || x.period.Contains(year)==true).ToArray();
            return new ChronologySlice {year=year,calendar=chronology.calendar,spans=active,
                events=chronology.events.Where(x=>x.year==year).ToArray(),links=links,features=features,unknown=unknown};
        }

        public static CorrectionPlan Correct(Graph original,ChronologyCorrection request)
        {
            if(original==null || request==null || String.IsNullOrWhiteSpace(request.targetId) ||
                request.oldYear==request.newYear) throw new InvalidDataException("更正请求无效。");
            var graph=Json.Read<Graph>(Json.Write(original));
            int changed=0; var differences=new List<string>();
            var chronology=Read(graph);
            changed+=ShiftSpans(chronology,request,differences);
            changed+=ShiftLinks(graph,request,differences);
            changed+=ShiftFeatures(graph,request,differences);
            if(changed==0) throw new InvalidDataException("没有找到要更正的时间边界。");
            Set(graph,chronology);
            graph.Validate();
            return new CorrectionPlan {graph=graph,oldYear=request.oldYear,newYear=request.newYear,changed=changed,
                differences=differences.ToArray()};
        }

        static int ShiftSpans(WorldChronology chronology,ChronologyCorrection request,List<string> differences)
        {
            if(chronology==null) return 0;
            var target=chronology.spans.FirstOrDefault(x=>x.id==request.targetId);
            if(target==null) return 0;
            int changed=0;
            foreach(var span in chronology.spans.Where(x=>x.node==target.node && x.kind==target.kind))
                changed+=ShiftTimeline(span,request.oldYear,request.newYear,differences,span.id);
            return changed;
        }

        static int ShiftLinks(Graph graph,ChronologyCorrection request,List<string> differences)
        {
            var target=graph.links.FirstOrDefault(x=>x.id==request.targetId);
            if(target==null || target.period==null) return 0;
            int changed=0;
            if (target.period.start!=request.oldYear && target.period.end!=request.oldYear) return 0;
            var group=graph.links.Where(x=>x.to==target.to && x.label==target.label && x.period!=null &&
                (x.period.start==request.oldYear || x.period.end==request.oldYear)).ToArray();
            if (group.Count(x=>x.period.start==request.oldYear)>1 || group.Count(x=>x.period.end==request.oldYear)>1)
                throw new InvalidDataException("有多段同名关系，请在关系编辑中指定交接双方。");
            foreach(var link in group)
                changed+=ShiftSpan(link.period,request.oldYear,request.newYear,differences,link.id);
            return changed;
        }

        static int ShiftFeatures(Graph graph,ChronologyCorrection request,List<string> differences)
        {
            int changed=0;
            foreach(var map in graph.maps??new AtlasMap[0])
                foreach(var feature in map.features??new MapFeature[0])
                    if(feature.id==request.targetId && feature.period!=null)
                        changed+=ShiftLifetime(feature.period,request.oldYear,request.newYear,differences,feature.id);
            return changed;
        }

        static int ShiftLifetime(Lifetime span,int oldYear,int newYear,List<string> differences,string id)
        {
            int changed=0;
            if(span.start is int && (int)span.start==oldYear){span.start=newYear;changed++;differences.Add(id+" · 起年 "+oldYear+"→"+newYear);}
            if(span.end is int && (int)span.end==oldYear){span.end=newYear;changed++;differences.Add(id+" · 止年 "+oldYear+"→"+newYear);}
            return changed;
        }

        static int ShiftTimeline(TimelineSpan span,int oldYear,int newYear,List<string> differences,string id)
        {
            int changed=0;
            if(span.start==oldYear){span.start=newYear;changed++;differences.Add(id+" · 起年 "+oldYear+"→"+newYear);}
            if(span.end==oldYear){span.end=newYear;changed++;differences.Add(id+" · 止年 "+oldYear+"→"+newYear);}
            return changed;
        }

        static int ShiftSpan(Span span,int oldYear,int newYear,List<string> differences,string id)
        {
            int changed=0;
            if(span.start==oldYear){span.start=newYear;changed++;differences.Add(id+" · 起年 "+oldYear+"→"+newYear);}
            if(span.end==oldYear){span.end=newYear;changed++;differences.Add(id+" · 止年 "+oldYear+"→"+newYear);}
            return changed;
        }
    }

    public static class WorldProjection
    {
        public static ProjectionBatch Build(Graph graph,int revision,ProjectionRequest input)
        {
            if(graph==null || input==null || String.IsNullOrWhiteSpace(input.mode))
                throw new InvalidDataException("推演任务缺少类型。");
            var mode=input.mode.Trim();
            if(!new[]{"terrain","climate","trade","封港"}.Contains(mode))
                throw new InvalidDataException("不支持的世界推演类型。");
            var days=input.days<=0?30:Math.Min(input.days,3650);
            var names=graph.nodes.Take(3).Select(x=>x.title).ToArray();
            var assumptions=(input.assumptions??new string[0]).Where(x=>!String.IsNullOrWhiteSpace(x)).Take(12).ToArray();
            if(assumptions.Length==0) assumptions=new[]{"仅使用当前世界快照与作者填写的条件。","日序为相对时间，不换算为世界年。"};
            var plans=new[]{"保守方案","分流方案","高风险方案"}.Select((label,index)=>Plan(mode,label,index,revision,days,names,assumptions)).ToArray();
            return new ProjectionBatch {id=Guid.NewGuid().ToString(),mode=mode,question=input.question??"",sourceRevision=revision,
                days=days,worldYear=null,assumptions=assumptions,plans=plans};
        }

        static ProjectionPlan Plan(string mode,string label,int index,int revision,int days,string[] names,string[] assumptions)
        {
            var first=names;
            var stages=new[]{0,Math.Max(1,days/2),days}.Distinct().Select(day=>new ProjectionStage {day=day,
                title=day==0?"起点":day==days?"结束":"中段",summary=Summary(mode,index,day,days),nodes=first}).ToArray();
            return new ProjectionPlan {id=Guid.NewGuid().ToString(),label=label,mode=mode,calendar="相对日序",
                sourceRevision=revision,days=days,worldYear=null,assumptions=assumptions,stages=stages};
        }

        static string Summary(string mode,int index,int day,int days)
        {
            var topic=mode=="terrain"?"地形通行":mode=="climate"?"气候与风险":mode=="封港"?"港口封锁":"贸易与补给";
            var action=index==0?"维持现有路线":index==1?"启用备选路线":"集中资源承担风险";
            var details=mode=="封港" ? new[]{"盘点码头余粮","改走内河运粮","集中配给并防范短缺"} :
                mode=="terrain" ? new[]{"核对坡度与渡口","绕过陡坡试走支路","穿越险段并预留撤回时间"} :
                mode=="climate" ? new[]{"核对降雨与避风点","转移低洼区库存","在强风前抢运并准备停航"} :
                new[]{"盘点货栈与需求","分批改道补货","优先保障单一航线并预防断供"};
            string phase=day==0?"核对起始条件":day==days?"复盘代价与剩余风险":"检查途中变化";
            return "第"+day+"天 · "+topic+" · "+phase+" · "+action+"，"+details[index]+"（共"+days+"天）";
        }

        public static Graph Adopt(Graph original,ProjectionBatch batch,string[] selected)
        {
            if(original==null || batch==null || batch.plans==null || selected==null || selected.Length==0)
                throw new InvalidDataException("没有选择可采纳的推演方案。");
            var ids=new HashSet<string>(selected);
            var plans=batch.plans.Where(x=>x!=null && ids.Contains(x.id)).ToArray();
            if(plans.Length==0) throw new InvalidDataException("所选推演方案不存在或已过期。");
            var graph=Json.Read<Graph>(Json.Write(original));
            if (batch.assumptions==null || batch.assumptions.Length>12 || batch.assumptions.Any(s=>s==null) ||
                plans.Length!=ids.Count || batch.plans.Any(p=>p==null || p.stages==null || p.stages.Any(s=>s==null)))
                throw new InvalidDataException("请重新预览方案。");
            var basis="相对日序 "+batch.days+" 天 · 来源修订 "+batch.sourceRevision+" · "+String.Join(" · ",batch.assumptions);
            var refs=graph.nodes.Take(3).Select(x=>"n:"+x.id).ToArray();
            var items=plans.Select(x=>new Candidate {id=Guid.NewGuid().ToString(),batch=batch.id,origin="world-projection",
                title=x.label+" · "+x.mode,text=String.Join("\n",x.stages.Select(s=>s.summary)),basis=basis,refs=refs}).ToArray();
            foreach(var item in items){item.Validate();}
            graph.candidates=items.Concat(graph.candidates??new Candidate[0]).ToArray();
            graph.Validate();
            return graph;
        }
    }

    sealed partial class WorldStore
    {
        internal object ChronologyRequest(string id,int revision,ChronologyInput input,Camera view)
        {
            if(input==null) throw new InvalidDataException("缺少时间任务。");
            var world=Current(id,revision);
            if(input.action=="calendar")
            {
                var clock=ChronologyEngine.Read(world.graph);
                clock.calendar=(input.question??"").Trim();
                ChronologyEngine.Validate(clock);
                ChronologyEngine.Set(world.graph,clock);
                return Change(id,revision,world.graph,0,view);
            }
            if(input.action=="slice") return ChronologyEngine.Project(world.graph,input.year);
            if(input.action=="previewCorrection")
            {
                var plan=ChronologyEngine.Correct(world.graph,new ChronologyCorrection {
                    targetId=input.targetId,oldYear=input.oldYear,newYear=input.newYear});
                return new {plan.changed,plan.differences};
            }
            if(input.action=="commitCorrection")
            {
                var plan=ChronologyEngine.Correct(world.graph,new ChronologyCorrection {
                    targetId=input.targetId,oldYear=input.oldYear,newYear=input.newYear,confirmed=input.confirmed});
                if(!input.confirmed) return plan;
                return Change(id,revision,plan.graph,0,view);
            }
            if(input.action=="scenario") return WorldProjection.Build(world.graph,revision,new ProjectionRequest {
                mode=input.mode,question=input.question,days=input.days,year=input.year,assumptions=input.assumptions});
            if(input.action=="adopt")
            {
                if(input.batch==null || input.batch.sourceRevision!=revision) throw new InvalidDataException("推演批次已过期，请重新生成。");
                var graph=WorldProjection.Adopt(world.graph,input.batch,input.selected);
                return Change(id,revision,graph,0,view);
            }
            throw new InvalidDataException("时间任务操作无效。");
        }
    }
}

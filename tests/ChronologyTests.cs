using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt.Tests
{
    // T36-T40 use a small fictional harbor and never read user material.
    static class ChronologyTests
    {
        static string Id() { return Guid.NewGuid().ToString(); }

        static Graph Graph()
        {
            var port=new Node {id=Id(),title="岚港",kind="地点",body="虚构港口"};
            var north=new Node {id=Id(),title="北境议会",kind="组织",body=""};
            var sea=new Node {id=Id(),title="海盟",kind="组织",body=""};
            var graph=new Graph {name="T36 岚港",nodes=new[]{port,north,sea},placements=new[]{
                new Placement {nodeId=port.id},new Placement {nodeId=north.id},new Placement {nodeId=sea.id}},
                links=new[]{
                    new Link {id=Id(),from=north.id,to=port.id,label="管辖",period=new Span {start=100,end=400}},
                    new Link {id=Id(),from=sea.id,to=port.id,label="管辖",period=new Span {start=400,end=600}}}};
            ChronologyEngine.Set(graph,new WorldChronology {
                    spans=new[]{
                        new TimelineSpan {id=Id(),node=port.id,kind="state",state="active",start=100,end=600},
                        new TimelineSpan {id=Id(),node=port.id,kind="state",state="ruin",start=600},
                        new TimelineSpan {id=Id(),node=port.id,kind="position",state="西岸",start=100,end=300,xy=new[]{.22,.45}},
                        new TimelineSpan {id=Id(),node=port.id,kind="position",state="东岸",start=300,end=600,xy=new[]{.72,.55}},
                        new TimelineSpan {id=Id(),node=port.id,kind="position",state="遗址",start=600,layer="ruin",xy=new[]{.72,.55}}},
                    events=new[]{
                        new TimelineEvent {id=Id(),name="建港",node=port.id,year=100},
                        new TimelineEvent {id=Id(),name="迁址",node=port.id,year=300},
                        new TimelineEvent {id=Id(),name="交接",node=port.id,year=400},
                        new TimelineEvent {id=Id(),name="废港",node=port.id,year=600}}});
            return graph;
        }

        static void Slices(Graph graph)
        {
            var years=new[]{99,100,299,300,399,400,599,600};
            var states=new[]{0,1,1,1,1,1,1,1};
            var places=new[]{0,1,1,1,1,1,1,1};
            for(var i=0;i<years.Length;i++)
            {
                var slice=ChronologyEngine.Project(graph,years[i]);
                Check.Equal(slice.spans.Count(x=>x.kind=="state"),states[i]);
                Check.Equal(slice.spans.Count(x=>x.kind=="position"),places[i]);
                Check.Equal(slice.links.Length,years[i]<100||years[i]>=600?0:1);
            }
            var unknown=Json.Read<Graph>(Json.Write(graph));
            var unknownChronology=ChronologyEngine.Read(unknown);
            unknownChronology.events=new[]{new TimelineEvent {id=Id(),name="待定",node=unknown.nodes[0].id}};
            unknownChronology.spans=new[]{new TimelineSpan {id=Id(),node=unknown.nodes[0].id,kind="custom"}};
            ChronologyEngine.Set(unknown,unknownChronology);
            var pending=ChronologyEngine.Project(unknown,400);
            Check.Equal(pending.unknown.Length,2);
        }

        static void Correction(Graph graph)
        {
            graph=Json.Read<Graph>(Json.Write(graph));
            var target=graph.links[0].id;
            var trade=new Link {id=Id(),label="贸易",from=graph.nodes[2].id,to=graph.nodes[0].id,period=new Span{start=400}};
            graph.links=graph.links.Concat(new[]{trade}).ToArray();
            var plan=ChronologyEngine.Correct(graph,new ChronologyCorrection {targetId=target,oldYear=400,newYear=405});
            Check.Equal(plan.changed,2);
            Check.Equal(plan.graph.links[2].period.start,400);
            Check.Throws(()=>ChronologyEngine.Correct(graph,new ChronologyCorrection {targetId=target,oldYear=600,newYear=605}));
            trade.label="管辖";
            Check.Throws(()=>ChronologyEngine.Correct(graph,new ChronologyCorrection {targetId=target,oldYear=400,newYear=405}));
            Check.Equal(plan.graph.links[0].period.end,405);
            Check.Equal(plan.graph.links[1].period.start,405);
            Check.Equal(graph.links[0].period.end,400);
            Check.Equal(plan.differences.Length,2);
            Check.Throws(()=>ChronologyEngine.Correct(graph,new ChronologyCorrection {targetId=target,oldYear=700,newYear=701}));
        }

        static void Projection(Graph graph)
        {
            var batch=WorldProjection.Build(graph,7,new ProjectionRequest {mode="trade",question="封港三十天",days=30});
            Check.Equal(batch.plans.Length,3);
            Check.Equal(batch.worldYear,null);
            Check.Equal(batch.days,30);
            Check.Equal(batch.plans.All(p=>p.calendar=="相对日序" && p.worldYear==null &&
                p.stages.Last().day==30),true);
            Check.Throws(()=>WorldProjection.Build(graph,7,new ProjectionRequest {mode="unknown"}));
        }

        static void StorageAndFailure(Graph graph)
        {
            var file=Path.Combine("build",Id()+".sqlite");
            string id;
            using(var store=new WorldStore(file))
            {
                var world=store.Create(graph); id=world.id;
                var reopened=store.Open(id);
                Check.Equal(ChronologyEngine.Read(reopened.graph).spans.Length,5);
                var batch=WorldProjection.Build(reopened.graph,reopened.revision,new ProjectionRequest {mode="封港",days=30});
                using(var db=new Database(file)) db.Sql("CREATE TRIGGER fail_chronology BEFORE INSERT ON timeline BEGIN SELECT RAISE(ABORT,'fail chronology'); END");
                try
                {
                    store.ChronologyRequest(id,reopened.revision,new ChronologyInput {
                        action="adopt",batch=batch,selected=new[]{batch.plans[0].id}},reopened.view);
                    throw new Exception("Expected atomic adoption failure");
                }
                catch(IOException) { }
                var unchanged=store.Open(id);
                Check.Equal(unchanged.graph.candidates.Length,0);
                Check.Equal(unchanged.revision,reopened.revision);
                using(var db=new Database(file)) db.Sql("DROP TRIGGER fail_chronology");
                var saved=(World)store.ChronologyRequest(id,unchanged.revision,new ChronologyInput {
                    action="adopt",batch=batch,selected=new[]{batch.plans[0].id}},unchanged.view);
                Check.Equal(saved.graph.candidates.Length,1);
                var undone=store.Change(saved.id,saved.revision,null,-1,saved.view);
                Check.Equal(undone.graph.candidates.Length,0);
                Check.Throws(()=>store.ChronologyRequest(id,undone.revision,new ChronologyInput {
                    action="adopt",batch=batch,selected=new[]{batch.plans[1].id}},undone.view));
            }
        }

        public static void Run()
        {
            var graph=Graph(); graph.Validate();
            Slices(graph); Correction(graph); Projection(graph); StorageAndFailure(graph);
            var overlap=Graph();
            var overlapChronology=new WorldChronology {spans=new[]{
                new TimelineSpan {id=Id(),node=overlap.nodes[0].id,kind="position",start=100,end=300},
                new TimelineSpan {id=Id(),node=overlap.nodes[0].id,kind="position",start=200,end=400}}};
            ChronologyEngine.Set(overlap,overlapChronology);
            Check.Throws(()=>overlap.Validate());
            overlapChronology.spans[0].shared=overlapChronology.spans[1].shared=true;
            ChronologyEngine.Set(overlap,overlapChronology);
            overlap.Validate();
            Console.WriteLine("PASS T36-T40 chronology slices, correction preview, unknown/exclusive rules, relative-day projection and atomic adoption");
        }
    }
}

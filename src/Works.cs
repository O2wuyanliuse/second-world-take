// Works belong to a single world. A reading grant covers one setting and its future revisions.
// References default to fixed. A revoked or finalized follow freezes at its last authorized revision.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Swt
{
    // Scope is optional and versioned. A removed object keeps its key for later repair.
    public sealed class RuleScope
    {
        public string subject="", attribute="", value="", place="", branch="", calendar="", requires="";
        public object start,end;
        public bool exclusive,allTime;

        internal void Validate()
        {
            foreach (var s in new[]{attribute,value,place,branch,calendar})
                if (s==null || s.Length>100) throw new InvalidDataException("适用条件每项最多 100 字。");
            foreach (var id in new[]{subject,requires})
                if (id!="" && !CreativeWork.ValidId(id)) throw new InvalidDataException("设定引用的对象编号无效。");
            if (allTime && (start!=null || end!=null)) throw new InvalidDataException("不限年份时请清空起止年。");
            if (start!=null || end!=null) new Lifetime {start=start,end=end}.Validate();
        }

        internal bool Same(RuleScope b)
        {
            return b!=null && subject==b.subject && attribute==b.attribute && value==b.value &&
                place==b.place && branch==b.branch && calendar==b.calendar && requires==b.requires &&
                Object.Equals(start,b.start) && Object.Equals(end,b.end) && exclusive==b.exclusive && allTime==b.allTime;
        }
    }

    public sealed class SettingVersion
    {
        public string title, text, when="", reveal="";
        public RuleScope scope;

        internal void Validate()
        {
            Graph.Title(title);
            if (scope!=null) scope.Validate();
            if (String.IsNullOrWhiteSpace(text) || text.Length>12000 || when==null || when.Length>100 ||
                reveal==null || reveal.Length>100) throw new InvalidDataException("请核对设定内容、时间和披露位置。");
        }

        internal bool Same(SettingVersion b)
        {
            return title==b.title && text==b.text && when==b.when && reveal==b.reveal &&
                (scope==null ? b.scope==null : scope.Same(b.scope));
        }
    }

    public sealed class WorkSetting
    {
        public string id;
        public string[] readers=new string[0];
        public SettingVersion[] versions=new SettingVersion[0];

        internal bool Same(WorkSetting b)
        {
            return id==b.id && readers.SequenceEqual(b.readers) && versions.Length==b.versions.Length &&
                versions.Zip(b.versions,(a,v)=>a.Same(v)).All(x=>x);
        }
    }

    public sealed class WorkPin
    {
        public string setting;
        public int version;
        public bool follow;
        public int since;
    }

    public sealed class WorkBinding
    {
        public string setting,node;
        public int version;
    }

    public sealed class CreativeWork
    {
        public string id, name;
        public bool locked;
        public WorkSetting[] settings=new WorkSetting[0];
        public WorkPin[] pins=new WorkPin[0];
        public WorkUse[] uses=new WorkUse[0];
        public WorkBinding[] canvas=new WorkBinding[0];

        internal bool Same(CreativeWork b)
        {
            return id==b.id && name==b.name && locked==b.locked && settings.Length==b.settings.Length &&
                pins.Length==b.pins.Length && uses.Length==b.uses.Length &&
                settings.Zip(b.settings,(a,s)=>a.Same(s)).All(x=>x) &&
                pins.Zip(b.pins,(a,p)=>a.setting==p.setting && a.version==p.version &&
                    a.follow==p.follow && a.since==p.since).All(x=>x) &&
                uses.Zip(b.uses,(a,u)=>a.Same(u)).All(x=>x) && canvas.Length==b.canvas.Length &&
                canvas.Zip(b.canvas,(a,c)=>a.setting==c.setting && a.node==c.node && a.version==c.version).All(x=>x);
        }

        internal static bool ValidId(string value)
        {
            Guid parsed;
            return Guid.TryParseExact(value,"D",out parsed) && parsed.ToString()==value && parsed!=Guid.Empty;
        }

        internal static void Validate(CreativeWork[] works)
        {
            if (works==null) throw new InvalidDataException("作品列表缺失。");
            var ids=new HashSet<string>();
            var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var entries=new Dictionary<string,WorkSetting>();
            foreach (var w in works)
            {
                if (w==null || !ValidId(w.id) || !ids.Add(w.id) || w.settings==null || w.pins==null ||
                    w.uses==null || w.canvas==null)
                    throw new InvalidDataException("作品标识重复或内容缺失。");
                Graph.Title(w.name);
                if (!names.Add(w.name.Trim())) throw new InvalidDataException("当前世界已有同名作品。");
                foreach (var s in w.settings)
                {
                    if (s==null || !ValidId(s.id) || entries.ContainsKey(s.id) || s.readers==null ||
                        s.versions==null || s.versions.Length==0 || s.versions.Any(v=>v==null))
                        throw new InvalidDataException("作品设定缺少版本或标识重复。");
                    foreach (var v in s.versions) v.Validate();
                    entries.Add(s.id,s);
                }
            }
            var localIds=new HashSet<string>(entries.Keys);
            foreach (var w in works) w.ValidateScope(ids,entries,localIds);
        }

        void ValidateScope(HashSet<string> ids,Dictionary<string,WorkSetting> entries,HashSet<string> localIds)
        {
            var seen=new HashSet<string>();
            foreach (var s in settings)
            {
                seen.Add(s.id);
                if (s.readers.Any(r=>r==id || !ids.Contains(r)) || s.readers.Distinct().Count()!=s.readers.Length)
                    throw new InvalidDataException("设定的可查作品范围无效。");
            }
            foreach (var pin in pins)
            {
                WorkSetting source;
                if (pin==null || pin.setting==null || !seen.Add(pin.setting) ||
                    !entries.TryGetValue(pin.setting,out source) || pin.version<1 || pin.version>source.versions.Length)
                    throw new InvalidDataException("作品使用的设定版本重复或缺失。");
                if (pin.follow ? locked || !source.readers.Contains(id) || pin.version!=source.versions.Length ||
                    pin.since<1 || pin.since>pin.version : pin.since!=0)
                    throw new InvalidDataException("跟随引用的授权或版本无效。");
            }
            foreach (var use in uses) WorkUse.Validate(use,seen,entries,localIds);
            var linked=new HashSet<string>();
            foreach (var link in canvas)
                if (link==null || !ValidId(link.node) || !seen.Contains(link.setting) || !linked.Add(link.setting) ||
                    link.version<1 || uses.Any(u=>u.setting==link.setting && u.mode=="inspiration") ||
                    (entries.ContainsKey(link.setting) && link.version>entries[link.setting].versions.Length))
                    throw new InvalidDataException("设定与画布的关联无效。");
        }
    }

    public sealed class WorkCommand
    {
        public string action, work, name, setting;
        public SettingVersion content;
        public string[] readers;
        public int version;
        public bool confirmed;
        public string mode, note, localId;
        public string node,kind;
        public double x,y;
    }

    sealed partial class WorldStore
    {
        static CreativeWork RequireWork(Graph graph,string id)
        {
            var work=graph.works.SingleOrDefault(w=>w.id==id);
            if (work==null) throw new InvalidDataException("请先选择当前世界的作品。");
            return work;
        }

        static void ApplyWork(Graph graph,WorkCommand c,Camera view)
        {
            if (c.action=="create")
            {
                Graph.Title(c.name);
                var created=new CreativeWork {id=Guid.NewGuid().ToString(),name=c.name.Trim()};
                graph.works=graph.works.Concat(new[]{created}).ToArray();
                return;
            }
            var work=RequireWork(graph,c.work);
            var own=work.settings.SingleOrDefault(s=>s.id==c.setting);
            if (c.action=="share" && own!=null && c.confirmed && c.readers!=null)
            {
                own.readers=c.readers;
                SyncFollowers(graph,own);
                return;
            }
            if (work.locked) throw new InvalidDataException("作品已定稿，设定和使用的版本已固定。");
            if (c.action=="toCanvas" || c.action=="linkNode" || c.action=="unlinkNode")
            {
                CanvasBinding(graph,work,c,view);
                return;
            }
            if (c.action=="lock" && c.confirmed)
            {
                foreach (var pin in work.pins) Freeze(pin);
                work.locked=true;
                return;
            }
            if (c.action=="add" && c.content!=null)
            {
                var entry=new WorkSetting {id=Guid.NewGuid().ToString(),versions=new[]{c.content}};
                work.settings=work.settings.Concat(new[]{entry}).ToArray();
                if (!String.IsNullOrEmpty(c.node))
                    CanvasBinding(graph,work,new WorkCommand {action="linkNode",setting=entry.id,node=c.node,
                        version=1,confirmed=c.confirmed},view);
                return;
            }
            if (c.action=="revise" && own!=null && c.content!=null && c.version==own.versions.Length)
            {
                if (c.content.Same(own.versions.Last())) throw new InvalidDataException("设定内容没有变化。");
                own.versions=own.versions.Concat(new[]{c.content}).ToArray();
                SyncFollowers(graph,own);
                return;
            }
            ApplyReuse(graph,work,c);
            if (c.action=="remove") work.canvas=work.canvas.Where(link=>link.setting!=c.setting).ToArray();
        }

        public object WorkRequest(string id,int revision,WorkCommand command,Camera view)
        {
            var w=Current(id,revision);
            if (command==null || w.archived) throw new InvalidDataException("请在未归档的世界中选择作品。");
            if (command.action=="read") return WorkRows(w.graph,command.work);
            ApplyWork(w.graph,command,view);
            return Change(id,revision,w.graph,0,view,workEdit:true);
        }
    }
}

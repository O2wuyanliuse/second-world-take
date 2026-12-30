// A local use has its own identity and never reads through to a newer source as its own text.
// Only derivations retain a versioned dependency. Copies and excerpts keep historical attribution.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace Swt
{
    public sealed class WorkUse
    {
        public string id, setting, source, original, mode, note;
        public int version;
        public SettingVersion local;
        public SettingVersion frozenBasis;

        internal bool Same(WorkUse b)
        {
            return id==b.id && setting==b.setting && source==b.source && original==b.original &&
                mode==b.mode && note==b.note && version==b.version && local.Same(b.local) &&
                (frozenBasis==null ? b.frozenBasis==null : frozenBasis.Same(b.frozenBasis));
        }

        internal static void Validate(WorkUse u,HashSet<string> seen,Dictionary<string,WorkSetting> entries,
            HashSet<string> ids)
        {
            if (u==null || !CreativeWork.ValidId(u.id) || !ids.Add(u.id) || !CreativeWork.ValidId(u.setting) ||
                u.id==u.setting || !seen.Add(u.setting) || u.version<1 || u.local==null ||
                u.note==null || u.note.Length>2000 || !new[]{"copy","inspiration","derivation"}.Contains(u.mode))
                throw new InvalidDataException("复用设定的身份、内容或方式无效。");
            Graph.Title(u.source);
            Graph.Title(u.original);
            u.local.Validate();
            if (u.frozenBasis!=null)
            {
                if (u.mode!="copy") throw new InvalidDataException("独立基线只适用于本地副本。");
                u.frozenBasis.Validate();
            }
            if (u.mode=="inspiration" && (u.local.when!="" || u.local.reveal!="" || u.local.scope!=null))
                throw new InvalidDataException("灵感只能保存摘录和评论。");
            if (u.mode!="derivation") return;
            WorkSetting source;
            if (!entries.TryGetValue(u.setting,out source) || u.version>source.versions.Length ||
                String.IsNullOrWhiteSpace(u.note)) throw new InvalidDataException("演绎基线或理由缺失。");
        }
    }

    sealed partial class WorldStore
    {
        static void Freeze(WorkPin pin)
        {
            pin.follow=false;
            pin.since=0;
        }

        static void SyncFollowers(Graph graph,WorkSetting source)
        {
            foreach (var target in graph.works)
            foreach (var pin in target.pins.Where(p=>p.follow && p.setting==source.id))
            {
                if (target.locked || !source.readers.Contains(target.id)) Freeze(pin);
                else pin.version=source.versions.Length;
            }
        }

        static void ApplyReuse(Graph graph,CreativeWork work,WorkCommand c)
        {
            if (!c.confirmed || c.setting==null) throw new InvalidDataException("请先确认复用操作。");
            var pin=work.pins.SingleOrDefault(p=>p.setting==c.setting);
            var use=work.uses.SingleOrDefault(u=>u.setting==c.setting);
            if (use!=null)
            {
                if (c.localId!=use.id || c.version!=use.version) throw new InvalidDataException("本地版本已变化。");
                if (c.action=="remove") work.uses=work.uses.Where(u=>u!=use).ToArray();
                else if (c.action=="editLocal" && c.content!=null && use.mode!="inspiration")
                {
                    use.local=c.content;
                    use.note=c.note ?? use.note;
                }
                else if (c.action=="comment" && use.mode=="inspiration") use.note=c.note ?? "";
                else throw new InvalidDataException("这条设定已经在本作使用。");
                return;
            }
            if (pin!=null && c.version==pin.version)
            {
                if (c.action=="remove") { work.pins=work.pins.Where(p=>p!=pin).ToArray(); return; }
                if (c.action=="freeze" && pin.follow) { Freeze(pin); return; }
            }
            var author=graph.works.SingleOrDefault(a=>a.settings.Any(s=>s.id==c.setting));
            var source=author==null ? null : author.settings.Single(s=>s.id==c.setting);
            if (source==null || !source.readers.Contains(work.id) || c.version!=source.versions.Length)
                throw new InvalidDataException("来源版本或查阅范围已变，请重新核对。");
            if (pin!=null)
            {
                if (c.action!="apply" || pin.follow || pin.version>=c.version)
                    throw new InvalidDataException("这条设定已经在本作使用。");
                pin.version=c.version;
                return;
            }
            if (c.action=="apply" || (c.action=="reuse" && (c.mode=="fixed" || c.mode=="follow")))
            {
                bool follow=c.action=="reuse" && c.mode=="follow";
                work.pins=work.pins.Concat(new[]{new WorkPin {setting=c.setting,version=c.version,
                    follow=follow,since=follow?c.version:0}}).ToArray();
                return;
            }
            if (c.action!="reuse") throw new InvalidDataException("请重新选择复用方式。");
            AddLocal(work,author,source,c);
        }

        static void AddLocal(CreativeWork work,CreativeWork author,WorkSetting source,WorkCommand c)
        {
            var baseline=source.versions.Last();
            var use=new WorkUse {id=Guid.NewGuid().ToString(),setting=source.id,version=c.version,
                mode=c.mode,source=author.name,original=baseline.title,note=c.note ?? ""};
            if (c.mode=="copy") use.local=Json.Read<SettingVersion>(Json.Write(baseline));
            else if (c.mode=="inspiration")
            {
                if (c.content==null || String.IsNullOrWhiteSpace(c.content.text) || !baseline.text.Contains(c.content.text))
                    throw new InvalidDataException("请从来源原文中选择一段文字。");
                use.local=new SettingVersion {title=baseline.title,text=c.content.text};
            }
            else if (c.mode=="derivation" && c.content!=null && !baseline.Same(c.content))
                use.local=c.content;
            else throw new InvalidDataException("请选择复用方式。演绎需要填写不同于原文的本作内容。");
            work.uses=work.uses.Concat(new[]{use}).ToArray();
        }

        internal static object[] WorkRows(Graph graph,string id)
        {
            var work=RequireWork(graph,id);
            var pins=work.pins.ToDictionary(p=>p.setting);
            var imported=new HashSet<string>(work.uses.Select(u=>u.setting));
            var rows=new List<object>();
            var sources=new Dictionary<string,WorkSetting>();
            foreach (var author in graph.works)
            foreach (var s in author.settings)
            {
                if (imported.Contains(s.id)) { sources.Add(s.id,s); continue; }
                bool own=author==work, readable=own || s.readers.Contains(id);
                WorkPin pin;
                pins.TryGetValue(s.id,out pin);
                if (!readable && pin==null) continue;
                int latest=s.versions.Length;
                int version=pin==null ? latest : pin.version;
                rows.Add(new {setting=s.id,source=author.name,own,readable,active=own || pin!=null,
                    mode=pin==null?null:pin.follow?"follow":"fixed",version,content=s.versions[version-1],
                    baseline=pin!=null && pin.follow && pin.since<version ? s.versions[pin.since-1] : null,
                    since=pin==null?0:pin.since,latest=readable ? latest : version,
                    update=readable && version<latest ? s.versions.Last() : null,
                    readers=own ? s.readers : null});
            }
            foreach (var u in work.uses)
            {
                var s=u.mode=="derivation" ? sources[u.setting] : null;
                bool readable=s!=null && s.readers.Contains(id);
                rows.Add(new {u.setting,u.source,u.original,u.mode,u.version,u.note,localId=u.id,
                    own=false,readable,active=u.mode!="inspiration",content=u.local,
                    baseline=s==null ? u.frozenBasis : s.versions[u.version-1],
                    latest=readable ? s.versions.Length : u.version,
                    update=readable && u.version<s.versions.Length ? s.versions.Last() : null});
            }
            return rows.ToArray();
        }
    }
}

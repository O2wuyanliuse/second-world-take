// World-scoped presentation, field templates, identity references and story periods.
// Missing source events retain the last known boundary until the author relinks them.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Swt
{
    public class StoryEra
    {
        public string id,name,track,fromId,toId;
        public int? start,end;
        public bool include,follow;
        public void Validate()
        {
            Graph.Title(name);
            Graph.Title(track);
            if (!CreativeWork.ValidId(id) || (fromId!=null && !CreativeWork.ValidId(fromId)) ||
                (toId!=null && !CreativeWork.ValidId(toId)) || (fromId!=null && fromId==toId))
                throw new InvalidDataException("年代或边界事件身份无效。");
            if (!start.HasValue || (end.HasValue && (start>end || (start==end && !include))) ||
                (end==null && (include || toId!=null)))
                throw new InvalidDataException("请检查年代起止年和末年是否计入。");
        }
    }

    public class CardReference
    {
        public string from,to;
    }

    public class CanvasSheet
    {
        public string id,canvas,kind,target;
        public double x,y;
        public void Validate()
        {
            if (!CreativeWork.ValidId(id) || (canvas!="root" && !CreativeWork.ValidId(canvas)) ||
                !new[]{"card","atlas","time","source","register","work"}.Contains(kind) ||
                (kind!="time" && kind!="register" && !CreativeWork.ValidId(target)))
                throw new InvalidDataException("画布面板类型或来源无效。");
            Graph.Coordinates(x,y);
        }
    }

    public class Studio
    {
        public StoryEra[] eras=new StoryEra[0];
        public string[] major=new string[0];
        public string[] template=new string[0];
        public CardReference[] mentions=new CardReference[0];
        public CanvasSheet[] sheets=new CanvasSheet[0];
        public string cover;
        public string theme="海湾";

        public void Validate()
        {
            if (eras==null || major==null || template==null || mentions==null || eras.Length>4096 ||
                major.Length>50000 || template.Length>32 || mentions.Length>50000)
                throw new InvalidDataException("年代、引用或模板清单无效。");
            if (cover!=null && !CreativeWork.ValidId(cover) || !new[]{"海湾","松林","暮色","琥珀"}.Contains(theme))
                throw new InvalidDataException("封面或主题无效。");
            var ids=new HashSet<string>();
            foreach (var era in eras)
            {
                if (era==null || !ids.Add(era.id)) throw new InvalidDataException("年代缺失或重复。");
                era.Validate();
            }
            if (major.Any(id=>!CreativeWork.ValidId(id)) || major.Distinct().Count()!=major.Length)
                throw new InvalidDataException("大事表清单无效。");
            if (template.Any(key=>String.IsNullOrWhiteSpace(key) || key.Length>30) ||
                template.Distinct().Count()!=template.Length)
                throw new InvalidDataException("字段名称无效或重复。");
            if (sheets==null || sheets.Length>256)
                throw new InvalidDataException("每个世界最多放置 256 个画布面板。");
            foreach(var panel in sheets)
            {
                if(panel==null || !ids.Add(panel.id)) throw new InvalidDataException("画布面板重复或缺失。");
                panel.Validate();
            }
            var pairs=new HashSet<string>();
            foreach(var item in mentions)
                if (item==null || !CreativeWork.ValidId(item.from) || !CreativeWork.ValidId(item.to) ||
                    item.from==item.to || !pairs.Add(item.from+":"+item.to))
                    throw new InvalidDataException("关联条目无效或重复。");
        }
    }
}

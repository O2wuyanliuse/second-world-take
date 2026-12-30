// One fresh ACP session and prompt per stream. Only visible text enters this buffer.
// Numbered events use one-based positions. Plain ACP chunks retain their wire order.
using System;
using System.Collections.Generic;
using System.Text;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Swt
{
    sealed class ReplyStream
    {
        sealed class Part
        {
            public int position;
            public string text, id;
        }

        readonly Dictionary<string,Part> events=new Dictionary<string,Part>();
        readonly Dictionary<int,Part> positions=new Dictionary<int,Part>();
        readonly StringBuilder answer=new StringBuilder();
        string turn,message;
        int next=1,size;
        bool numbered,identified;
        public bool Complete { get { return positions.Count==next-1; } }
        public string Answer { get { return answer.ToString(); } }
        public int Count { get { return next-1; } }

        static bool Key(Map data,string name,out string value)
        {
            object raw;
            value=null;
            if (!data.TryGetValue(name,out raw)) return true;
            value=raw as string;
            return !String.IsNullOrWhiteSpace(value) && value.Length<=512;
        }

        public bool Push(Map update,string text,string session,int prompt,bool tools)
        {
            var meta=update;
            object raw;
            if (update.TryGetValue("_meta",out raw) && raw is Map && ((Map)raw).TryGetValue("swt",out raw))
            {
                meta=raw as Map;
                if (meta==null) return false;
            }
            string id,round,block;
            if (!Key(meta,"eventId",out id) || !Key(meta,"turnId",out round) ||
                !Key(update,"messageId",out block)) return false;
            if (meta.TryGetValue("requestId",out raw) && !Object.Equals(raw,prompt) &&
                !Object.Equals(raw,prompt.ToString())) return false;
            if (meta.TryGetValue("bindingId",out raw) && !Object.Equals(raw,session)) return false;
            bool ordered=meta.TryGetValue("sequence",out raw);
            if (ordered && (!(raw is int) || (int)raw<1 || (int)raw>20000)) return false;
            if (positions.Count==0)
            {
                turn=round;
                message=block;
                numbered=ordered;
                identified=id!=null;
            }
            // Tool calls may legitimately span multiple assistant messages within the same prompt.
            if (turn!=round || (!tools && message!=block) || numbered!=ordered || identified!=(id!=null))
                return false;
            int position=ordered ? (int)raw : next;
            Part seen;
            if (id!=null && events.TryGetValue(id,out seen))
                return (!ordered || seen.position==position) && seen.text==text;
            if (positions.TryGetValue(position,out seen)) return seen.id==id && seen.text==text;
            if (position>next+64 || position>20000 || text==null || size+text.Length>20000) return false;
            var part=new Part {id=id,text=text,position=position};
            positions.Add(position,part);
            if (id!=null) events.Add(id,part);
            size+=text.Length;
            while (positions.TryGetValue(next,out seen))
            {
                answer.Append(seen.text);
                next++;
            }
            return true;
        }
    }
}

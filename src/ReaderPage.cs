// Render a standalone document from the approved text fields only. No script or external resources.
using System;
using System.IO;
using System.Net;
using System.Text;

namespace Swt
{
    public sealed class ReadingSection
    {
        public string name,text;
    }

    public sealed class ReaderPage
    {
        public string title,theme;
        public ReadingSection[] chapters;

        internal static string Render(string request)
        {
            var book=Json.Read<ReaderPage>(request);
            if(book.chapters==null || book.chapters.Length<1 || book.chapters.Length>10000)
                throw new InvalidDataException("请确认所选内容。每次最多导出一万项。");
            Graph.Title(book.title);
            string palette;
            switch(book.theme)
            {
                case "paper":palette="background:#f3ebd7;color:#433b2c";break;
                case "night":palette="background:#131e24;color:#e7eaea";break;
                case "mist":palette="background:#dce9e7;color:#1d3837";break;
                default:throw new InvalidDataException("未知阅读主题。");
            }
            var name=WebUtility.HtmlEncode(book.title);
            var text=new StringBuilder("<!doctype html><html lang='zh-CN'><meta charset='utf-8'>");
            text.Append("<meta name='viewport' content='width=device-width,initial-scale=1'>");
            text.Append("<meta http-equiv='Content-Security-Policy' content=\"default-src 'none';style-src 'unsafe-inline';base-uri 'none'\">");
            text.Append("<title>"+name+"</title><style>body{"+palette+";max-width:45rem;margin:6vh auto;padding:0 6%;");
            text.Append("font:17px/1.95 Georgia,SimSun,serif;overflow-wrap:anywhere}h1{font-size:2.2em}p{white-space:pre-wrap}");
            text.Append("h2{font-size:1.35em;margin-top:2em}a{color:inherit}nav{border-block:1px solid;padding-block:18px}");
            text.Append("nav a{display:block}small{letter-spacing:2px;opacity:.8}</style><header id='top'><small>SWT　/　读者版</small>");
            text.Append("<h1>"+name+"</h1></header><nav>");
            int i=0;
            foreach(var c in book.chapters)
            {
                if(c==null || c.text==null || c.text.Length>12000)throw new InvalidDataException("读者条目无效。");
                Graph.Title(c.name);
                text.Append("<a href='#s"+(++i)+"'>"+i+"　"+WebUtility.HtmlEncode(c.name)+"</a>");
            }
            text.Append("</nav>");
            i=0;
            foreach(var c in book.chapters)
            {
                text.Append("<section id='s"+(++i)+"'><h2>"+WebUtility.HtmlEncode(c.name)+"</h2>");
                text.Append("<p>"+WebUtility.HtmlEncode(c.text)+"</p><a href='#top'>返回目录</a></section>");
            }
            return text.Append("</html>").ToString();
        }
    }
}

// Read only main-story paragraphs from an in-memory DOCX. Never follow package relationships.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace Swt
{
    static class WordDocument
    {
        static XDocument Part(ZipArchiveEntry entry)
        {
            if (entry == null || entry.Length > 16000000) throw new InvalidDataException("DOCX 缺少正文或内容过大。");
            var settings = new XmlReaderSettings {
                XmlResolver = null, DtdProcessing = DtdProcessing.Prohibit, MaxCharactersInDocument = 16000000
            };
            using (var input = entry.Open())
            using (var xml = XmlReader.Create(input, settings)) return XDocument.Load(xml);
        }

        static string Attr(XElement node, string name)
        {
            if (node == null) return "";
            var attr = node.Attributes().FirstOrDefault(a => a.Name.LocalName == name);
            return attr == null ? "" : attr.Value;
        }

        static string TypeOf(XElement p, XNamespace w, Dictionary<string,string> styles)
        {
            if (p.Ancestors(w + "tc").Any()) return "表格";
            var props = p.Element(w + "pPr");
            if (props == null) return "正文";
            int level;
            if (int.TryParse(Attr(props.Element(w + "outlineLvl"), "val"), out level) && level >= 0 && level < 9)
                return "标题 " + (level + 1);
            var id = Attr(props.Element(w + "pStyle"), "val");
            var style = styles.ContainsKey(id) ? styles[id] : id;
            var m = Regex.Match(style, @"^(?:heading|标题)\s*([1-9])$", RegexOptions.IgnoreCase);
            if (m.Success) return "标题 " + m.Groups[1].Value;
            return style == "Title" || style == "标题" ? "标题" : "正文";
        }

        public static SourceBlock[] Read(string content)
        {
            if (content == null || content.Length > 16777216) throw new InvalidDataException("DOCX 超过 12 MiB。");
            using (var zip = new ZipArchive(new MemoryStream(Json.DecodeBytes(content,"DOCX")), ZipArchiveMode.Read))
            {
                var root = Part(zip.GetEntry("word/document.xml")).Root;
                var w = root.Name.Namespace;
                var body = root.Element(w + "body");
                if (body == null) throw new InvalidDataException("找不到 DOCX 正文。");
                var styles = new Dictionary<string,string>();
                var part = zip.GetEntry("word/styles.xml");
                if (part != null)
                    foreach (var style in Part(part).Descendants(w + "style"))
                        styles[Attr(style, "styleId")] = Attr(style.Element(w + "name"), "val");
                var blocks = new List<SourceBlock>();
                int number = 0, total = 0;
                foreach (var p in body.Descendants(w + "p"))
                {
                    number++;
                    var text = new StringBuilder();
                    foreach (var e in p.Descendants().Where(e => e.Ancestors(w + "p").First() == p))
                    {
                        if (e.Name == w + "t") text.Append(e.Value);
                        if (e.Name == w + "tab") text.Append('\t');
                        if (e.Name == w + "br" || e.Name == w + "cr") text.Append('\n');
                    }
                    if (text.Length == 0) continue;
                    total += text.Length;
                    if (total > 2000000 || blocks.Count >= 50000)
                        throw new InvalidDataException("DOCX 正文超过 200 万字符或 5 万段。");
                    blocks.Add(new SourceBlock { at = "段 " + number, kind = TypeOf(p,w,styles), text = text.ToString() });
                }
                return blocks.ToArray();
            }
        }
    }
}

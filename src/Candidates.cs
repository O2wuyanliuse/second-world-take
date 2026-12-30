// Pending round trip candidates. They are never world facts and never become claims on their own.
using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;

namespace Swt
{
    public class Candidate
    {
        public string id, batch, title, text, basis, origin;
        public string[] refs = new string[0];
        public string[] unknown = new string[0];
        public string[] lost = new string[0];

        public void Validate()
        {
            Guid parsed;
            if (id == null || !Guid.TryParseExact(id, "D", out parsed))
                throw new InvalidDataException("候选标识无效。");
            Graph.Title(title);
            if (String.IsNullOrWhiteSpace(text) || text.Length > 1000)
                throw new InvalidDataException("候选内容需要 1 到 1000 个字符。");
            if (batch == null || batch.Length > 160)
                throw new InvalidDataException("候选批次无效。");
            if (basis == null || basis.Length > 2000 || origin == null || origin.Length > 160)
                throw new InvalidDataException("候选依据或来源说明无效。");
            if (refs == null || unknown == null || lost == null || refs.Length > 12 ||
                unknown.Length > 12 || lost.Length > 12)
                throw new InvalidDataException("候选来源列表无效。");
            foreach (var token in refs.Concat(unknown).Concat(lost))
                if (token == null || token.Length > 160)
                    throw new InvalidDataException("候选来源标识无效。");
        }

        // Sources are pointers, not anchors. They are never resolved here so deleting a
        // node or a source cannot make the rest of the world unwritable.
        public static void ValidateAll(Candidate[] candidates)
        {
            if (candidates == null) throw new InvalidDataException("缺少候选列表。");
            var unique = new HashSet<string>();
            foreach (var c in candidates)
            {
                if (c == null || c.id == null || !unique.Add(c.id))
                    throw new InvalidDataException("候选重复或缺失。");
                c.Validate();
            }
        }
    }
}

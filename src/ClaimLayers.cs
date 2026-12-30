// Attribution, truth and narrative disclosure are independent. Zero means no known reveal chapter.
using System;
using System.Linq;
using System.IO;

namespace Swt
{
    public class ClaimLayer
    {
        public string kind = "未分类", recorder = "未记录", batch = "";
        public string actor = "", listener = "", perspective = "", understanding = "未记录", belief = "未记录";
        public string basis = "未说明", truth = "未知", scope = "", worldTime = "", reasoning = "";
        public int reveal;
        public bool review;

        public void Validate()
        {
            if (!new[] { "未分类","叙述","角色发言","角色认知","转述","作者设定","推论" }.Contains(kind) ||
                !new[] { "未记录","作者填写","助手提取","人工校订" }.Contains(recorder) ||
                !new[] { "未记录","未听懂","部分理解","理解" }.Contains(understanding) ||
                !new[] { "未记录","相信","怀疑","不信" }.Contains(belief) ||
                !new[] { "未说明","明示","猜测","隐瞒","跨段推断" }.Contains(basis) ||
                !new[] { "未知","明确为真","明确为假" }.Contains(truth))
                throw new InvalidDataException("说法身份、依据或认知状态无效。");
            if (reveal < 0 || reveal > 999999 || reasoning == null || reasoning.Length > 2000 ||
                new[] { batch,actor,listener,perspective,scope,worldTime }.Any(s => s == null || s.Length > 160))
                throw new InvalidDataException("呈现章次或说法补充信息无效。");
        }
    }

    public class AuthorDecision
    {
        public string action, note, text;
        public ClaimLayer layer;
        public Evidence[] evidence;

        public void Validate()
        {
            if (!new[] { "临时","已采用","否决","保留待议" }.Contains(action) ||
                String.IsNullOrWhiteSpace(text) || text.Length > 1000 || note == null || note.Length > 1000 ||
                layer == null || evidence == null)
                throw new InvalidDataException("作者决定或原说法快照无效。");
            layer.Validate();
        }
    }
}

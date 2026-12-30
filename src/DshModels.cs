// DSH desktop saves its new-session default separately from the ACP profile.
// Parse data nodes only. Do not execute YAML tags, import plugins, or forward a whole profile.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using YamlDotNet.Core;
using YamlDotNet.Core.Events;
using YamlDotNet.RepresentationModel;

namespace Swt
{
    sealed class DshModel
    {
        internal string Provider, Name, Address, KeyRef, Api;
        internal int Context, Output;
        internal bool Local { get { return Address!=null; } }
        internal string Route { get { return Json.Write(new[]{Provider,Name}); } }
        internal string Label
        {
            get
            {
                if (Provider=="mock") return "模拟助手";
                if (Provider=="deepseek-account") return "DeepSeek 账号 · "+Name;
                if (Provider=="deepseek-official") return "DeepSeek API · "+Name;
                return Name+" · "+Provider;
            }
        }
        internal string Key
        {
            get
            {
                string value=Json.Write(new {Provider,Name,Address,KeyRef,Api,Context,Output});
                using (var sha=SHA256.Create())
                    return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");
            }
        }

        internal object PublicInfo()
        {
            return new {key=Key,label=Label,place=Local?"loopback":Provider=="mock"?"test":"cloud",
                endpoint=Local?new Uri(Address).Authority:""};
        }

        internal void AppendOverlay(StringBuilder patch)
        {
            if (!Local) return;
            var model=new Dictionary<string,object> {{"id",Name},{"input",new[]{"text"}}};
            if (Context>0) model["contextWindow"]=Context;
            if (Output>0) model["maxTokens"]=Output;
            var route=new Dictionary<string,object> {{"api",Api},{"baseURL",Address},{"models",new[]{model}}};
            // The OpenAI-compatible adapter requires a non-empty value even for a keyless local server.
            route["apiKeyEnv"]=KeyRef ?? "SWT_LOOPBACK_PLACEHOLDER";
            var providers=new Dictionary<string,object> {{Provider,route}};
            patch.AppendLine("- id: llm-pi-ai").AppendLine("  config: "+Json.Write(new {providers}));
            patch.AppendLine("- id: acp").AppendLine("  config: "+Json.Write(new {provider=Provider,model=Name}));
            patch.AppendLine("- id: agent-default-model").AppendLine("  config: "+Json.Write(new {provider=Provider,model=Name}));
            foreach (var key in new[]{"llm-deepseek-account","llm-deepseek","session-log-deepseek","web-search-deepseek",
                "web-deepseek-api","session-title-llm","remote-access"})
                patch.AppendLine("- id: "+key).AppendLine("  disabled: true");
        }
    }

    sealed class DshModels
    {
        [StructLayout(LayoutKind.Sequential)]
        struct MemoryStatus
        {
            public uint size, load;
            public ulong total, available, pageFile, freePageFile, virtualSize, freeVirtual, extended;
        }

        [DllImport("kernel32.dll")]
        static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

        internal static object Memory()
        {
            var status=new MemoryStatus {size=(uint)Marshal.SizeOf(typeof(MemoryStatus))};
            if (!GlobalMemoryStatusEx(ref status)) return null;
            return new {total=Math.Round(status.total/1073741824.0,1),free=Math.Round(status.available/1073741824.0,1)};
        }

        internal string Default, Problem;
        internal readonly List<DshModel> Items=new List<DshModel>();

        internal object Describe(bool onlyLocal)
        {
            return new {selected=Default,problem=Problem,onlyLocal,memory=Memory(),items=Items.Select(m=>m.PublicInfo()).ToArray()};
        }

        internal DshModel Resolve(string key,bool follow,bool onlyLocal)
        {
            var picked=Items.FirstOrDefault(m=>m.Key==key);
            if (picked==null || (follow && key!=Default))
                throw new InvalidDataException("DSH 的模型选择已变化，请点「刷新模型」再预览。");
            if (onlyLocal && !picked.Local) throw new InvalidDataException("已开启仅本机，不能向云端或未知位置发送。");
            return picked;
        }

        internal static DshModels Simulated()
        {
            var result=new DshModels();
            var mock=new DshModel {Provider="mock",Name="test"};
            result.Items.Add(mock);
            result.Items.Add(new DshModel {Provider="practice",Name="3B 练习模型",Address="http://127.0.0.1:1234/v1",
                Api="openai-completions"});
            result.Default=mock.Key;
            return result;
        }

        static string Scalar(YamlNode parent,string name)
        {
            return (Child(parent,name) as YamlScalarNode ?? new YamlScalarNode("")).Value ?? "";
        }

        static YamlNode Child(YamlNode parent,string name)
        {
            var map=parent as YamlMappingNode;
            YamlNode result;
            return map!=null && map.Children.TryGetValue(new YamlScalarNode(name),out result) ? result : null;
        }

        static int Size(YamlNode n,string key)
        {
            int value;
            return Int32.TryParse(Scalar(n,key),out value) && value>0 && value<=4000000 ? value : 0;
        }

        static bool Identifier(string s)
        {
            return Regex.IsMatch(s,@"\A[\p{L}\p{N}_][\p{L}\p{N}_./:+-]{0,159}\z");
        }

        static bool LocalEndpoint(string value)
        {
            Uri uri;
            if (!Regex.IsMatch(value,@"\Ahttps?://(?:127\.0\.0\.1|localhost|\[::1\]):[0-9]{1,5}(?:/[a-zA-Z0-9_-]+)*/?\z"))
                return false;
            return Uri.TryCreate(value,UriKind.Absolute,out uri) && uri.IsLoopback && uri.Port>0;
        }

        void AddLocal(string provider,YamlNode settings)
        {
            var url=Scalar(settings,"baseURL");
            var api=Scalar(settings,"api");
            var key=Scalar(settings,"apiKeyEnv");
            var entries=Child(settings,"models") as YamlSequenceNode;
            if (!Regex.IsMatch(provider,@"\A[a-z0-9][a-z0-9._-]{0,62}\z") ||
                provider.StartsWith("deepseek-") || provider=="mock" || provider=="constructor" ||
                provider=="prototype" || !LocalEndpoint(url) || entries==null ||
                (api!="openai-completions" && api!="openai-responses")) return;
            var derived=Regex.Replace(provider.ToUpperInvariant(),"[^A-Z0-9]","_")+"_API_KEY";
            if (key!="" && (key!=derived || key=="DEEPSEEK_API_KEY")) return;
            foreach (var entry in entries.Children)
            {
                var model=Scalar(entry,"id");
                if (!Identifier(model)) continue;
                Items.Add(new DshModel {Provider=provider,Name=model,Address=url,Api=api,
                    KeyRef=key==""?null:key,Context=Size(entry,"contextWindow"),Output=Size(entry,"maxTokens")});
            }
        }

        static YamlNode Config(YamlSequenceNode rows,string id)
        {
            var matches=rows.Children.Where(n=>Scalar(n,"id")==id).ToArray();
            if (matches.Length==0) return null;
            if (matches.Length!=1 || Child(matches[0],"disabled")!=null && Scalar(matches[0],"disabled")!="false")
                throw new InvalidDataException("无法唯一确认模型设置。");
            return Child(matches[0],"config");
        }

        internal static DshModels Parse(string yaml)
        {
            var parser=new Parser(new StringReader(yaml));
            int depth=0,events=0;
            while (parser.MoveNext())
            {
                if (parser.Current is SequenceStart || parser.Current is MappingStart) depth++;
                if (parser.Current is SequenceEnd || parser.Current is MappingEnd) depth--;
                if (++events>50000 || depth>32 || parser.Current is AnchorAlias)
                    throw new InvalidDataException("模型设置过于复杂。");
            }
            var tree=new YamlStream();
            tree.Load(new StringReader(yaml));
            var rows=tree.Documents.Count==1 ? tree.Documents[0].RootNode as YamlSequenceNode : null;
            if (rows==null) throw new InvalidDataException("无法读取模型列表。");
            var active=Config(rows,"agent-default-model");
            var provider=Scalar(active,"provider");
            var name=Scalar(active,"model");
            var result=new DshModels();
            var profiles=Child(Config(rows,"llm-pi-ai"),"providers") as YamlMappingNode;
            if (profiles!=null)
                foreach (var item in profiles.Children)
                    if (item.Key is YamlScalarNode) result.AddLocal(((YamlScalarNode)item.Key).Value??"",item.Value);
            if ((provider=="deepseek-account" || provider=="deepseek-official") && Identifier(name))
                result.Items.Add(new DshModel {Provider=provider,Name=name});
            var selected=result.Items.SingleOrDefault(m=>m.Provider==provider && m.Name==name);
            if (selected!=null) result.Default=selected.Key;
            else result.Problem="未能确认 DSH 的默认模型或服务位置。请在 DSH 选择支持的模型后刷新，或手选已识别的模型。";
            return result;
        }

        internal static DshModels Read(string home)
        {
            try
            {
                var file=Path.Combine(home,@"profiles\desktop\cordis.patch.yml");
                if (new FileInfo(file).Length>1048576) throw new InvalidDataException();
                return Parse(File.ReadAllText(file,new UTF8Encoding(false,true)));
            }
            catch (Exception)
            {
                // A malformed profile must never select a different provider or leak its contents.
                return new DshModels {Problem="未读到 DSH 的默认模型。请在 DSH 选择模型后点「刷新模型」。"};
            }
        }
    }
}

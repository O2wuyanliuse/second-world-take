using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;

namespace Swt.Tests
{
    static class MalformedTests
    {
        static void BadArchive(string json)
        {
            var file = Path.Combine("build",Guid.NewGuid()+".swt");
            var data = Encoding.UTF8.GetBytes(json);
            using (var sha = SHA256.Create())
            using (var stream = File.Create(file))
            {
                stream.Write(sha.ComputeHash(data),0,32);
                stream.Write(data,0,data.Length);
            }
            Check.Throws(() => Archive.Read(file));
        }

        static void Archives()
        {
            foreach (var graph in new[] {"{\"name\":\"甲\",\"bin\":null}", "{\"name\":\"甲\",\"bin\":{\"nodes\":[null]}}",
                "{\"name\":\"甲\",\"bin\":{\"links\":[null]}}", "{\"name\":\"甲\",\"bin\":{\"claims\":null}}"})
                BadArchive(Json.Write(new {format=15,view=new Camera(),packedStates=new[]{graph},packedPoints=new string[0]}));
            BadArchive(Json.Write(new {format=15,view=new Camera(),packedStates=new[]{"{}"}}));
            BadArchive(Json.Write(new {format=14,view=new Camera(),packedStates=new[]{"SWTZ1:AAAA"},packedPoints=new string[0]}));
            BadArchive(Json.Write(new {format=14,view=new Camera(),packedStates=new[]{Json.Write(new Graph {name="甲"})},
                packedPoints=new[]{"SWTZ1:%%%"}}));
            BadArchive(Json.Write(new {format=14,view=new Camera(),states=new[]{new Graph {name="甲"}},points=new PointRecord[0],
                packedStates=new string[0],packedPoints=new string[0]}));
            BadArchive(Json.Write(new {format=13,view=new Camera(),packedStates=new[]{Json.Write(new Graph {name="甲"})},
                packedPoints=new string[0]}));
            foreach (var text in new[] { "null", "{", "[]", "{\"format\":\"bad\"}", "{\"format\":99}",
                "{\"format\":1,\"points\":[null],\"states\":[]}",
                "{\"format\":12,\"points\":[null],\"states\":[{\"name\":\"甲\"}]}",
                "{\"format\":12,\"points\":[],\"states\":[{\"name\":\"甲\",\"records\":[null]}],\"view\":{}}",
                "{\"format\":13,\"points\":[],\"states\":[{\"name\":\"甲\"}],\"view\":null}" })
                BadArchive(text);
            var a = new Archive {format=WorldStore.Format,points=new PointRecord[0],view=new Camera()};
            Check.Throws(a.Validate);
            a.states = new[] {new Graph {name="原图"}};
            a.Validate();
            a.images = new ImageAsset[] {null};
            Check.Throws(a.Validate);
            a.images = new ImageAsset[0];
            a.documents = new SourceAsset[] {null};
            Check.Throws(a.Validate);
            a.documents = new SourceAsset[0];
            a.points = new[] {new PointRecord {label="坏点",graph=null,view=new Camera()}};
            Check.Throws(a.Validate);
        }

        static void Sources()
        {
            var hash = ImageAsset.Digest(new byte[] {1});
            var asset = new SourceAsset {key=hash+"/TXT/utf-8",hash=hash,content="AQ==",format="TXT",
                encoding="utf-8",blocks=new[] {new SourceBlock {at="行 1",kind="正文",text="原文"}}};
            asset.Validate();
            asset.blocks[0].text = null;
            Check.Throws(asset.Validate);
            asset.blocks[0] = null;
            Check.Throws(asset.Validate);
            asset.blocks = null;
            Check.Throws(asset.Validate);
            asset.blocks = new SourceBlock[0];
            asset.content = "%%%";
            Check.Throws(asset.Validate);
            Check.Throws(() => new ImageAsset {hash="bad",content="%%% "}.Validate());
            Check.Throws(() => WordDocument.Read("%%%"));
        }

        static void RejectWithoutWrites()
        {
            using (var store = new WorldStore(Path.Combine("build", Guid.NewGuid()+".sqlite")))
            {
                var w = store.Create(new Graph {name="未改变"});
                Check.Throws(() => store.Change(w.id,w.revision,null,0,w.view));
                Check.Throws(() => store.SaveView(w.id,w.revision,null));
                Check.Throws(() => store.Restore(null));
                Check.Throws(() => store.StartQueue(w.id,new SourceRef[] { null }));
                Check.Equal(store.Queue(w.id).Length,0);
                var row = store.StartQueue(w.id,new[] {new SourceRef {path="甲.txt",category="正文",
                    work="",volume="",chapter="",edition=""}})[0];
                Check.Throws(() => store.StageFile(w.id,row.source.id,"%%%",null,null));
                Check.Equal(store.Queue(w.id)[0].state,"missing");
                Check.Equal(store.Open(w.id).revision,w.revision);
                Check.Equal(store.Open(w.id).canUndo,false);
            }
        }

        public static void Run()
        {
            Check.Throws(() => new Graph {name="坏样本",nodes=null}.Validate());
            Check.Throws(() => new Graph {name="坏样本",nodes=new Node[] {null}}.Validate());
            Check.Throws(() => new Graph {name="坏样本",sources=new SourceRef[] {null}}.Validate());
            Check.Throws(() => new Graph {name="坏样本",links=new Link[] {null}}.Validate());
            Check.Throws(() => new Graph {name="坏样本",records=new ConnectionRecord[] {null}}.Validate());
            Check.Throws(() => new Graph {name="坏样本",placements=new Placement[] {null}}.Validate());
            Check.Throws(() => new Camera {trail=new ViewFrame[] {null}}.Validate());
            Check.Throws(() => new Camera {others=new string[] {null}}.Validate());
            Archives();
            Sources();
            RejectWithoutWrites();
            Console.WriteLine("PASS malformed JSON, archive, graph, camera, source, queue and image validation without writes");
        }
    }
}

// Offline ACP fixture for map acceptance. The illustration contains no vector objects.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;

namespace Swt
{
    static class GeoSamples
    {
        public sealed class Spec
        {
            public string mode {get;set;}
            public string map {get;set;}
            public int revision {get;set;}
            public double x {get;set;}
            public double y {get;set;}
        }

        static string Coast()
        {
            using (var image=new Bitmap(640,400))
            using (var g=Graphics.FromImage(image))
            using (var land=new SolidBrush(Color.FromArgb(189,181,141)))
            using (var hills=new SolidBrush(Color.FromArgb(132,152,119)))
            using (var river=new Pen(Color.FromArgb(70,125,138),10))
            using (var sea=new Pen(Color.FromArgb(61,109,127),2))
            using (var bytes=new MemoryStream())
            {
                g.Clear(Color.FromArgb(48,91,114));
                for (int i=0;i<10;i++) g.DrawEllipse(sea,420-i*20,180-i*14,190+i*40,110+i*28);
                g.FillPolygon(land,new[]{new Point(0,0),new Point(468,0),new Point(394,59),
                    new Point(465,111),new Point(418,171),new Point(349,202),new Point(397,252),
                    new Point(530,280),new Point(443,300),new Point(404,400),new Point(0,400)});
                g.FillEllipse(land,501,142,74,35);
                g.FillEllipse(land,552,199,31,50);
                for (int i=0;i<6;i++) g.FillEllipse(hills,35+i*38,35+(i%2)*20,85,84);
                g.DrawBezier(river,0,320,124,159,241,301,375,190);
                g.DrawBezier(river,188,0,200,145,280,130,296,225);
                image.Save(bytes,ImageFormat.Png);
                return Convert.ToBase64String(bytes.ToArray());
            }
        }

        static object PointAt(string id,string name,double x,double y,string parent,string why,string risk)
        {
            return new {id,name,layer=parent==null?"城镇":"街巷",type="point",points=new[]{new[]{x,y}},
                parent,kind=id=="person"?"人物":"地点",why,risk};
        }

        static object Shape(string id,string name,string layer,string type,string why,string risk,params double[] coords)
        {
            var points=new double[coords.Length/2][];
            for (int i=0;i<points.Length;i++) points[i]=new[]{coords[2*i],coords[2*i+1]};
            return new {id,name,layer,type,points,why,risk};
        }

        static object[] City(Spec s)
        {
            double dx=s.x>.8?-.036:.036,dy=s.y>.8?-.042:.042;
            return new[]{
                PointAt("city","回潮城",s.x,s.y,null,"河海换装，沿上游引淡水，岬角可设瞭望台。","风暴倒灌与泥沙淤积。"),
                PointAt("street","盐栈街",s.x+dx,s.y+dy,"city","仓储靠近堤内车道，退潮时仍能通行。","仓库连片，须隔离火源。"),
                PointAt("inn","半帆酒馆",s.x+2*dx,s.y+dy,"street","领航员在仓街与码头间候潮。","汛期需架高地板。"),
                PointAt("person","引水员阿芦",s.x+2.4*dx,s.y+1.5*dy,"inn","熟悉潮窗，在酒馆登记过港船只。","大雾时误判沙洲位置。"),
                PointAt("post","外湾哨塔",s.x+dx,s.y+3*dy,"city","高处观察航道。","孤立时补给困难。")};
        }

        public static string Answer(string raw)
        {
            var s=Json.Read<Spec>(raw);
            if (s.mode=="image") return Json.Write(new {s.map,s.revision,png=Coast()});
            object[] items;
            if (s.mode=="city") items=City(s);
            else if (s.mode=="terrain") items=new[]{
                PointAt("ford","渡口备选",s.x,s.y,null,"按河口标注推测可设临时渡口，需核对流速。","涨潮淹没低滩。"),
                Shape("flood","易涝带","地形","area","低洼河岸可能受潮水影响。","缺高程数据，范围仅示意。",.39,.44,.55,.39,.62,.56,.46,.61,.39,.44)};
            else if (s.mode=="scenario") items=new[]{
                Shape("diversion","首周 · 沿岸转运","商路","line","假定外港封闭，首周经背风岸短驳。","风向改变会迫使停航。",.27,.48,.46,.68,.64,.56),
                PointAt("stop","第二周 · 临时粮栈",s.x,s.y,null,"若封港持续，先将粮食分批入栈。","连续降雨可能造成霉损。")};
            else items=new[]{
                Shape("land","潮汐半岛","地形","area","西岸高地向海伸展。","海岸线待勘。",.08,.16,.56,.1,.78,.32,.62,.55,.72,.84,.14,.89,.08,.16),
                Shape("river","青苇河","水系","line","汇水自西向河口。","枯水季可能断航。",.13,.28,.28,.47,.42,.38,.62,.55),
                Shape("border","北岭分界","边界","line","沿山脊标示可能边界。","不代表法理管辖。",.12,.61,.28,.58,.43,.64,.53,.75),
                PointAt("port","青苇港",.62,.55,null,"水陆换装点。","泥沙淤积。"),
                Shape("road","驿路","路线","line","沿岸连接驿站与港口。","雨季易损。",.22,.74,.48,.69,.62,.55)};
            return Json.Write(new {s.map,s.revision,unit="normalized",items});
        }
    }
}

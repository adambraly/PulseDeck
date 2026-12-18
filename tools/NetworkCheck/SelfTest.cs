#if DIAGNOSTIC_TESTS
using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PulseDeck.NetworkCheck;

// No credentials, devices or external services are used by this test.
internal static class SelfTest
{
    static void Require(bool value, string name)
    {
        if(!value)throw new InvalidOperationException(name);
    }

    internal static int Run()
    {
        var output=Path.GetFullPath("test-output");
        Directory.CreateDirectory(output);
        var work=Directory.CreateDirectory(Path.Combine(output,"sample-"+Guid.NewGuid().ToString("N")));
        try
        {
            var from=DateTimeOffset.Parse("2026-02-03T10:11:12+00:00", CultureInfo.InvariantCulture);
            var folder=work.FullName;
            var file=Path.Combine(folder,"paired-20260203101112000-"+Guid.NewGuid()+".jsonl");
            var report=new Report(from,folder);
            void Append(object row)=>File.AppendAllText(file,JsonSerializer.Serialize(row)+"\n");
            Append(new {schema=1,startedUtc=from.AddSeconds(-2).ToString("O"),mode="manual",@event="start",title="private-fixture"});
            Append(new {id=1,tMs=10,@event="request",operation="state",model="ultra"});
            Append(new {id=1,tMs=100,@event="reply",ms=90,outcome="ok"});
            report.Reader.Poll(from);
            Require(report.Reader.Replies.Count==0,"Pre-existing session history");
            Append(new {id=2,tMs=2000,@event="request",operation="state",model="ultra",attempt="retry",check=1});
            File.AppendAllText(file,"{\"id\":2,\"tMs\":2970,\"event\":\"reply\",");
            report.Reader.Poll(from.AddSeconds(2));
            Require(report.Reader.Replies.Count==0,"Partial live line");
            File.AppendAllText(file,"\"ms\":970,\"outcome\":\"ok\"}\n");
            Append(new {tMs=2980,@event="check",check=1,result="recovered",recoveryMs=980,ultraLeadMs=1});
            Append(new {id=3,tMs=3040,@event="request",operation="state",model="glide"});
            Append(new {id=3,tMs=3060,@event="reply",outcome="cancelled",ms=20});
            Append(new {id=4,tMs=4000,@event="request",operation="=private-fixture",model="glide"});
            Append(new {id=4,tMs=4012,@event="reply",outcome="ok",ms=12});
            Append(new {tMs=4018,@event="stopping",reason="timing_uncertain"});
            Append(new {tMs=4023,@event="end",reason="private-fixture"});
            report.Reader.Poll(from.AddSeconds(5));
            report.Reader.Poll(from.AddSeconds(5));
            report.Samples.Add(new(from,Reading.Ok(0),Reading.Ok(5),Reading.Ok(8),2));
            report.Samples.Add(new(from.AddSeconds(2),Reading.Missing("no_echo"),Reading.Ok(6),Reading.Ok(9),0));
            report.Samples.Add(new(from.AddSeconds(8),Reading.Ok(0),Reading.Ok(5),Reading.Ok(8),0));
            var view=report.Snapshot(from.AddSeconds(4));
            Require(report.Reader.Replies.Count==3 && view.Delays==1 && view.Retries==1,"Clock join or duplicate row");
            Require(view.Stats[4].Missing==1 && view.Stats[4].Median==null && view.Stats[0].Missing==1,"Missing responses");
            Require(report.Nearest(report.Reader.Replies[0])?.Time==from,"Nearest timestamp");
            Require(report.Nearest(report.Reader.Replies[0] with {Start=from.AddSeconds(4),End=from.AddSeconds(5)})==null,"No extrapolation over gaps");
            report.Write(folder,from.AddSeconds(9));
            var summary=File.ReadAllText(Path.Combine(folder,"summary.txt"));
            Require(summary.Contains("clock reading uncertain") && !summary.Contains("private-fixture"),"Stop categories");
            var raw=File.ReadAllText(Path.Combine(folder,"device-requests.csv"));
            Require(!raw.Contains("private-fixture") && raw.Contains("recovered") && raw.Contains(",970,"),"Report allowlist");
            Require(new Stats("reference",Enumerable.Range(1,100).Reverse().ToArray(),0).P95==95,"P95");
            var movieFile="paired-20260203101113000-"+Guid.NewGuid()+".jsonl";
            File.WriteAllLines(Path.Combine(folder,movieFile), new[]{
                JsonSerializer.Serialize(new {schema=1,startedUtc=from.ToString("O"),mode="media",@event="start"}),
                JsonSerializer.Serialize(new {id=1,tMs=10,@event="request",operation="state",model="ultra"}),
                JsonSerializer.Serialize(new {id=1,tMs=90,@event="reply",ms=80,outcome="ok"})
            });
            var movie=new Report(from,folder,movieFile);
            movie.Reader.Poll(from.AddSeconds(1));
            Require(movie.Snapshot(from.AddSeconds(1)).Source.StartsWith("Media Center") && movie.Reader.Replies.Count==1,"Media run");
            _=new Application();
            var ui=new Dashboard();
            var surface=(FrameworkElement)ui.Content;
            void Render(string name,int width,int height)
            {
                surface.Measure(new Size(width,height));
                surface.Arrange(new Rect(0,0,width,height));
                surface.UpdateLayout();
                var bitmap=new RenderTargetBitmap(width,height,96,96,PixelFormats.Pbgra32);
                bitmap.Render(surface);
                var encoder=new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(bitmap));
                using var png=File.Create(Path.Combine(output,name+".png"));
                encoder.Save(png);
            }
            Render("network-ready",1000,725);
            var demo=new Report(from,folder);
            var rnd=new Random(24);
            for(int i=0;i<150;i++){
                demo.Samples.Add(new(from.AddSeconds(i*2),Reading.Ok(i%19==0?3:0),
                    Reading.Ok(rnd.Next(4,12)),Reading.Ok(rnd.Next(6,16)),0));
            }
            for(int i=0;i<86;i++){
                var t=from.AddSeconds(3.5*i);
                foreach(var m in new[]{"ultra","glide"}){
                    var ms=m=="ultra" && i%23==0?755:rnd.Next(22,48);
                    demo.Reader.Replies.Add(new(t,t.AddMilliseconds(ms),1,"manual",m,"state",i,"",null,ms,"ok",200));
                }
            }
            ui.PreviewComplete(demo.Snapshot(from.AddMinutes(5)));
            Render("network-results",1000,725);
            Render("network-small",870,651);
            File.WriteAllText(Path.Combine(output,"check-result.txt"),"PASS: live tail, timing join, gaps, cancellations, exports, P95, desktop views");
            return 0;
        }
        catch(Exception e){File.WriteAllText(Path.Combine(output,"check-result.txt"),e.ToString());return 1;}
    }
}
#endif

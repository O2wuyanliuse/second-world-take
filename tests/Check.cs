using System;
using System.Collections.Generic;
using System.IO;

namespace Swt.Tests
{
    static class Check
    {
        public static void Equal(object actual, object expected)
        {
            if (!object.Equals(actual, expected))
                throw new Exception("Expected " + expected + ", got " + actual);
        }

        // Reflection order can change between two serializations. Only object key order is immaterial.
        public static void SameJson(string actual, string expected)
        {
            var reader = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 64000000 };
            CompareValue(reader.DeserializeObject(actual),reader.DeserializeObject(expected),"$");
        }

        static void CompareValue(object actual, object expected, string path)
        {
            var left = actual as IDictionary<string,object>;
            var right = expected as IDictionary<string,object>;
            if (left != null && right != null && left.Count == right.Count)
            {
                foreach (var pair in right)
                {
                    object value;
                    if (!left.TryGetValue(pair.Key,out value))
                        throw new InvalidDataException("Missing key at " + path + "." + pair.Key);
                    CompareValue(value,pair.Value,path+"."+pair.Key);
                }
                return;
            }
            var a = actual as object[];
            var b = expected as object[];
            if (a != null && b != null && a.Length == b.Length)
            {
                for (int i=0; i<b.Length; i++) CompareValue(a[i],b[i],path+"["+i+"]");
                return;
            }
            if (!Object.Equals(actual,expected)) throw new InvalidDataException("JSON mismatch at " + path);
        }

        public static void Throws(Action operation)
        {
            try { operation(); }
            catch (InvalidDataException) { return; }
            throw new Exception("Expected validation failure");
        }

        // Construct genuine plain JSON for simulated old schemas before removing a later field.
        public static void OldRows(Database db, string table, string suffix)
        {
            int changed = 0;
            foreach (var row in db.Sql("SELECT rowid,state FROM " + table))
            {
                var plain = new Snapshots().Unpack(row[1]);
                if (plain.Contains(suffix)) changed++;
                db.Sql("UPDATE " + table + " SET state=? WHERE rowid=?",plain.Replace(suffix,""),row[0]);
            }
            Equal(changed > 0,true);
        }

        public static int Main(string[] args)
        {
            if (args.Length==2 && args[0]=="--delivery") { DeliveryTests.Serve(args[1]); return 0; }
            if (PracticeAgent.Start(args)) return Environment.ExitCode;
            try
            {
                if (args.Length==3 && args[0]=="--interrupt-upgrade")
                    return MigrationTests.Interrupt(args[1],args[2]);
                Run();
                return 0;
            }
            catch (Exception failure)
            {
                // Keep the original failed assertion visible in the build log, including nested converter errors.
                for (var error = failure; error != null; error = error.InnerException)
                {
                    Console.Error.WriteLine("FAIL {0}: {1}", error.GetType().Name, error.Message);
                    Console.Error.WriteLine(error.StackTrace);
                }
                return 1;
            }
        }

        static void Run()
        {
            Chronology.Run();
            Console.WriteLine("PASS 8 timeline snapshots and invalid intervals");
            ChronologyTests.Run();
            StoreTests.Run();
            UpgradeTests.Run();
            MigrationTests.Run();
            ExchangeTests.Run();
            BindingTests.Run();
            StudioTests.Run();
            SnapshotTests.Run();
            WorkTests.Run();
            ReuseTests.Run();
            FusionTests.Run();
            ScopeTests.Run();
            IndependentTests.Run();
            RemovalTests.Run();
            AssistantTests.Run();
            ToolTests.Run();
            DeliveryTests.Run();
            SwitchTests.Run();
            TaskHistoryTests.Run();
            MapTests.Run();
            ImageTests.Run();
            SourceTests.Run();
            EvidenceTests.Run();
            QueueTests.Run();
            CandidateTests.Run();
            Console.WriteLine("PASS candidates stored, reopened, independent of deleted sources and rejected when malformed");
            MalformedTests.Run();
            DiscussionTests.Run();
            BranchTests.Run();
        }
    }
}

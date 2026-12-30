using System;
using System.IO;
using System.Linq;

namespace Swt.Tests
{
    public class Place : Span
    {
        public string bank;
        public string state;
        public string from;
    }

    public class Expected : Place
    {
        public int year;
        public string governor;
    }

    public class Fixture
    {
        public Place[] relations;
        public Place[] periods;
        public Place[] positions;
        public Expected[] expect;
    }

    static class Chronology
    {
        public static void Run()
        {
            var data = Json.Read<Fixture>(File.ReadAllText("tests/harbor.json"));
            Check.Equal(data.expect.Length, 8);
            foreach (var row in data.expect)
            {
                var site = data.positions.SingleOrDefault(x => x.Contains(row.year));
                var rule = data.relations.SingleOrDefault(x => x.Contains(row.year));
                var state = data.periods.SingleOrDefault(x => x.Contains(row.year));
                Check.Equal(site == null ? null : site.bank, row.bank);
                Check.Equal(rule == null ? null : rule.from, row.governor);
                Check.Equal(state == null ? "absent" : state.state, row.state);
            }
            Check.Throws(() => new Span { start = 400, end = 400 }.Validate());
            Check.Throws(() => new Span { start = 401, end = 400 }.Validate());
            Check.Equal(new Span { start = -1, end = 0 }.Contains(-1), true);
        }
    }
}

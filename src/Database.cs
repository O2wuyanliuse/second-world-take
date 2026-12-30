using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Swt
{
    // Only the storage layer uses the system SQLite library. Values are always bound as parameters.
    sealed class Database : IDisposable
    {
        const string Library = "winsqlite3.dll";
        IntPtr db;

        [DllImport(Library, CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int sqlite3_open16(string path, out IntPtr handle);
        [DllImport(Library)] static extern int sqlite3_close(IntPtr handle);
        [DllImport(Library)] static extern IntPtr sqlite3_errmsg16(IntPtr handle);
        [DllImport(Library, CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int sqlite3_prepare16_v2(IntPtr db, string sql, int len, out IntPtr stmt, IntPtr tail);
        [DllImport(Library, CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int sqlite3_bind_text16(IntPtr stmt, int idx, string value, int bytes, IntPtr copy);
        [DllImport(Library)] static extern int sqlite3_step(IntPtr stmt);
        [DllImport(Library)] static extern int sqlite3_column_count(IntPtr stmt);
        [DllImport(Library)] static extern IntPtr sqlite3_column_text16(IntPtr stmt, int i);
        [DllImport(Library)] static extern int sqlite3_finalize(IntPtr stmt);

        public Database(string file)
        {
            int result = sqlite3_open16(file, out db);
            if (result != 0)
            {
                Dispose();
                throw new IOException("无法打开本地资料库，请检查目录权限。");
            }
            Sql("PRAGMA busy_timeout=3000");
            Sql("PRAGMA synchronous=FULL");
        }

        void Ensure(int code)
        {
            if (code != 0)
                throw new IOException("本地写入或读取失败：" + Marshal.PtrToStringUni(sqlite3_errmsg16(db)));
        }

        public List<string[]> Sql(string statement, params object[] args)
        {
            IntPtr stmt;
            Ensure(sqlite3_prepare16_v2(db, statement, -1, out stmt, IntPtr.Zero));
            try
            {
                for (int i = 0; i < args.Length; i++)
                {
                    var value = Convert.ToString(args[i], System.Globalization.CultureInfo.InvariantCulture);
                    Ensure(sqlite3_bind_text16(stmt, i + 1, value, value.Length * 2, new IntPtr(-1)));
                }
                var result = new List<string[]>();
                int step;
                while ((step = sqlite3_step(stmt)) == 100)
                {
                    var row = new string[sqlite3_column_count(stmt)];
                    for (int i = 0; i < row.Length; i++)
                        row[i] = Marshal.PtrToStringUni(sqlite3_column_text16(stmt, i));
                    result.Add(row);
                }
                if (step != 101) Ensure(step);
                return result;
            }
            finally { sqlite3_finalize(stmt); }
        }

        public T Atomic<T>(Func<T> action)
        {
            Sql("BEGIN IMMEDIATE");
            try
            {
                T result = action();
                Sql("COMMIT");
                return result;
            }
            catch
            {
                Sql("ROLLBACK");
                throw;
            }
        }

        public void Dispose()
        {
            if (db != IntPtr.Zero) sqlite3_close(db);
            db = IntPtr.Zero;
        }
    }
}

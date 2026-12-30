// Format 14 uses a separate codec for history only. Plain rows remain valid.
// One instance per archive bounds the aggregate decoded history, including checkpoints.
using System;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace Swt
{
    sealed class Snapshots
    {
        const string Prefix = "SWTZ1:";
        const int MaxEntry = 3 * 64000000; // UTF-8 bytes for at most 64M UTF-16 units.
        internal const long MaxHistory = 512000000;
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false,true);
        long remaining;

        internal Snapshots(long budget = MaxHistory) { remaining = budget; }

        internal static string Pack(object value)
        {
            var json = Json.Write(value);
            if (json.Length < 1024) return json;
            var bytes = Utf8.GetBytes(json);
            using (var output = new MemoryStream())
            {
                using (var gzip = new GZipStream(output,CompressionMode.Compress,true))
                    gzip.Write(bytes,0,bytes.Length);
                var packed = Prefix + Convert.ToBase64String(output.GetBuffer(),0,(int)output.Length);
                return packed.Length < bytes.Length ? packed : json;
            }
        }

        static uint Size(byte[] data)
        {
            if (data.Length < 18 || data[0] != 31 || data[1] != 139 || data[2] != 8)
                throw new InvalidDataException("压缩快照头损坏。");
            return BitConverter.ToUInt32(data,data.Length-4);
        }

        internal static long ExpandedBytes(string row)
        {
            if (!row.StartsWith(Prefix,StringComparison.Ordinal)) return Utf8.GetByteCount(row);
            return Size(Json.DecodeBytes(row.Substring(Prefix.Length),"历史快照"));
        }

        internal static InvalidDataException Limit()
        {
            return new InvalidDataException("历史快照展开后过大，请另存当前状态副本。");
        }

        static string Inflate(byte[] data, uint size)
        {
            using (var input = new GZipStream(new MemoryStream(data),CompressionMode.Decompress))
            using (var output = new MemoryStream())
            {
                var buffer = new byte[16384];
                int count;
                while ((count = input.Read(buffer,0,buffer.Length)) > 0)
                {
                    if (output.Length + count > size) throw new InvalidDataException("快照展开长度不符。");
                    output.Write(buffer,0,count);
                }
                if (output.Length != size) throw new InvalidDataException("快照不完整。");
                return Utf8.GetString(output.GetBuffer(),0,(int)output.Length);
            }
        }

        internal string Unpack(string row)
        {
            if (String.IsNullOrWhiteSpace(row)) throw new InvalidDataException("缺少历史快照。");
            var bytes = row.StartsWith(Prefix,StringComparison.Ordinal)
                ? Json.DecodeBytes(row.Substring(Prefix.Length),"历史快照") : null;
            long size = bytes == null ? (long)Utf8.GetByteCount(row) : Size(bytes);
            if (size > MaxEntry || size > remaining) throw Limit();
            remaining -= size;
            if (bytes == null) return row;
            try { return Inflate(bytes,(uint)size); }
            catch (InvalidDataException e) { throw new InvalidDataException("压缩快照损坏。",e); }
            catch (DecoderFallbackException e) { throw new InvalidDataException("快照文本损坏。",e); }
        }

        internal T Read<T>(string row) { return Json.Read<T>(Unpack(row)); }
        internal static Graph GraphAt(string row) { return new Snapshots().Read<Graph>(row); }
    }
}

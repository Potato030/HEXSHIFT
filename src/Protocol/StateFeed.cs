using System;
using System.Collections.Generic;
using System.Linq;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine
{
    // Requests still return complete snapshots. Only unsolicited events are
    // incremental, with a fresh baseline on connection or game selection.
    sealed class StateFeed
    {
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        string previousGame;
        string[] previousRows;
        Dictionary<string, string> previousHeader;
        long version;

        internal void Reset() { previousRows = null; }

        internal object Next(Dictionary<string, object> state)
        {
            var game = (string)state["game"];
            var rows = (object[])state["features"];
            bool full = previousRows == null || game != previousGame || previousRows.Length != rows.Length;
            var header = new Dictionary<string, string>();
            var changes = new Dictionary<string, object>();
            foreach (var field in state)
            {
                if (field.Key == "features") continue;
                string text = json.Serialize(field.Value), old;
                header[field.Key] = text;
                if (!full && (!previousHeader.TryGetValue(field.Key, out old) || old != text))
                    changes[field.Key] = field.Value;
            }
            var encoded = rows.Select(json.Serialize).ToArray();
            var updated = new List<object>();
            if (!full)
                for (int i = 0; i < rows.Length; i++)
                    if (previousRows[i] != encoded[i]) updated.Add(new { index = i, value = rows[i] });

            previousGame = game;
            previousRows = encoded;
            previousHeader = header;
            if (full) return new { @event = "state", version = ++version, data = state };
            if (updated.Count == 0 && changes.Count == 0) return new { @event = "heartbeat", version };
            return new { @event = "statePatch", version = ++version, data = new { changes, rows = updated } };
        }
    }
}

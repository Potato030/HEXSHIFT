using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

namespace HEXSHIFT.Engine
{
    public sealed class GameCatalog
    {
        public string defaultGame;
        public Dictionary<string, GameSpec> games;
        [ScriptIgnore]
        internal Dictionary<string, GameModule> Modules = new Dictionary<string, GameModule>(StringComparer.Ordinal);
        [ScriptIgnore]
        internal List<Feature> Features;
        internal static GameCatalog Load(string root, string data, Action<string, string, bool> notice, Action<string> log, Action stateChanged)
        {
            var json = new JavaScriptSerializer();
            var resources = Path.Combine(root, "resources");
            var catalog = json.Deserialize<GameCatalog>(File.ReadAllText(Path.Combine(resources, "catalog.json")));
            var rows = json.Deserialize<List<Feature>>(File.ReadAllText(Path.Combine(resources, "features.json")));
            if (catalog == null || catalog.games == null || !catalog.games.ContainsKey(catalog.defaultGame) || rows == null || rows.Any(f => !catalog.games.ContainsKey(f.game)))
                throw new InvalidDataException("게임 목록과 기능 구성이 일치하지 않습니다.");
            catalog.Features = rows;
            // Discover only types linked by build-engine.ps1. Never load code from the catalog or user folders.
            var implementations = typeof(GameModule).Assembly.GetTypes().Where(t => t.IsSubclassOf(typeof(GameModule)) && !t.IsAbstract && t != typeof(PreviewGame)).Select(t => (GameModule)Activator.CreateInstance(t, true)).ToDictionary(m => m.Id, StringComparer.Ordinal);
            foreach (var pair in catalog.games)
            {
                var spec = pair.Value;
                GameModule module;
                if (spec.kind == "preview")
                    module = new PreviewGame(pair.Key);
                else if (spec.kind != "trainer" || !implementations.TryGetValue(pair.Key, out module))
                    throw new InvalidDataException("게임 모듈이 누락되었습니다: " + pair.Key);
                else
                    implementations.Remove(pair.Key);
                var local = rows.Where(f => f.game == pair.Key).ToDictionary(f => f.id, StringComparer.Ordinal);
                module.Initialize(spec, local, root, data, notice, log, stateChanged);
                catalog.Modules.Add(pair.Key, module);
            }

            if (implementations.Count != 0)
                throw new InvalidDataException("등록되지 않은 게임 모듈입니다.");
            return catalog;
        }
    }
}

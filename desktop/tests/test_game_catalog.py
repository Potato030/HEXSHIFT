"""Game additions must remain local to one directory and compile deterministically."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from game_catalog import collect, write_json

PREVIEW = dict(schema=1, kind='preview', title='Sample', initials='S', steamId='100',
               genres=['전략'], subtitle='Demo', badge='미구현',
               installDir='Example Game', executable='game/game.exe')
ROW = dict(id='test', label='Example', group='General', kind='number', mode='pending',
           status='pending', min=0, max=10, step=1, value=0, unitScale=1)


class CatalogTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.add('first', default=True)

    def add(self, name, rows=None, **overrides):
        meta = {**PREVIEW, **overrides}
        folder = self.root / name
        write_json(folder / 'game.json', meta)
        if meta['kind'] != 'library':
            write_json(folder / 'features.json', [] if rows is None else rows)
        return folder

    def reject(self, message):
        with self.assertRaisesRegex(ValueError, message):
            collect(self.root)

    def test_additions_have_no_central_registration_or_directory_order_dependency(self):
        self.add('zulu', [ROW], steamId='300')
        self.add('alpha', [ROW], steamId='250')
        self.add('extra', steamId='200', kind='library')
        catalog, rows, files = collect(self.root)
        self.assertEqual(catalog['defaultGame'], 'first')
        self.assertEqual(list(catalog['games']), ['alpha', 'first', 'zulu'])
        self.assertEqual(list(catalog['library']), ['200'])
        self.assertEqual(rows, [dict(ROW, game=name) for name in ('alpha', 'zulu')])
        self.assertEqual(collect(self.root), (catalog, rows, files))

    def test_single_line_feature_hints(self):
        self.add('first', [dict(ROW, hint='룬 설정')], default=True)
        self.assertEqual(collect(self.root)[1][0]['hint'], '룬 설정')
        for hint in ('', '첫째\n둘째', 10):
            self.add('first', [dict(ROW, hint=hint)], default=True)
            self.reject('Invalid hint')

    def test_effect_templates_are_scoped_to_each_module(self):
        self.add('first', [dict(ROW, effect={'text': '레벨 {value} 설정'})], default=True)
        self.add('second', [dict(ROW, effect={'text': '선원 {value} {change}', 'unit': '명'})], steamId='101')
        catalog, rows, _ = collect(self.root)
        self.assertEqual(catalog['games']['first']['effects']['test']['text'], '레벨 {value} 설정')
        self.assertEqual(catalog['games']['second']['effects']['test']['unit'], '명')
        self.assertTrue(all('effect' not in row for row in rows))
        for effect in (None, {}, {'text': '수치'}, {'text': '{input}'}, {'text': '{target} {value}'},
                       {'text': '{value}\n추가'}, {'text': '{value}', 'scale': False},
                       {'text': '{value}', 'negative': '{value}{value}'}):
            self.add('first', [dict(ROW, effect=effect)], default=True)
            self.reject('Invalid effect')
        self.add('first', [dict(ROW, min=-10, effect={'text': '잔액 {value} 추가'})], default=True)
        self.reject('Invalid effect direction')
        self.add('first', default=True, effects={})
        self.reject('Declare effects on individual features')

    def test_steam_id_and_default_are_unique(self):
        self.add('other')
        self.reject('Duplicate Steam app ID')
        self.add('other', steamId='201', default=True)
        self.reject('one default')
        self.add('first')
        self.add('other', steamId='201')
        self.reject('one default')

    def test_module_identity_and_paths(self):
        for key, value in [('initials', ''), ('schema', True), ('steamId', '001'),
                           ('installDir', '..'), ('executable', 'C:/demo.exe'),
                           ('executable', 'game/../other.exe'), ('legacyKey', 'Eu4'),
                           ('stores', {'gog': 'https://example.org/'}),
                           ('help', [None]), ('default', 'true')]:
            with self.subTest(key=key, value=value):
                self.add('first', **{**{'default': True}, key: value})
                self.reject('games/first')

    def test_preview_is_display_only(self):
        self.add('first', default=True, assistedLaunch=True)
        self.reject('Launch hooks require a trainer')
        self.add('first', [dict(ROW, mode='external')], default=True)
        self.reject('must stay pending')
        folder = self.add('first', default=True)
        (folder / 'engine').mkdir()
        self.reject('Only trainers')

    def test_trainer_owns_its_engine_and_shortcuts(self):
        row = dict(ROW, mode='external', defaultKey=96)
        folder = self.add('first', [row], kind='trainer', default=True)
        self.reject('Module.cs')
        (folder / 'engine').mkdir()
        (folder / 'engine' / 'Module.cs').touch()
        self.assertEqual(collect(self.root)[1][0]['defaultKey'], 96)
        self.add('first', [row, dict(row, id='other')], kind='trainer', default=True)
        self.reject('Conflicting hotkey')
        self.add('first', [row], kind='trainer', default=True, tool='mods', modFolder=['..', 'other'])
        self.reject('mod folder')
        self.add('first', [row], kind='trainer', default=True, tool='mods', modFolder=['Game', 'mod'])
        self.assertEqual(collect(self.root)[0]['games']['first']['modFolder'], ['Game', 'mod'])

    def test_save_import_requires_an_isolated_launch_and_safe_paths(self):
        opts = dict(kind='trainer', default=True, assistedLaunch=True, saveExtension='v3',
                    saveSource=['Company', 'Example Game', 'save games'],
                    tool='mods', modFolder=['profiles', 'first', 'mod'])
        rows = [dict(ROW, mode='external')]
        folder = self.add('first', rows, **opts)
        (folder / 'engine').mkdir()
        (folder / 'engine' / 'Module.cs').touch()
        self.assertEqual(collect(self.root)[0]['games']['first']['saveExtension'], 'v3')
        for field, value in [('assistedLaunch', False), ('saveExtension', '*.v3'),
                             ('saveExtension', '../v3'), ('saveSource', []), ('saveSource', ['..']),
                             ('saveSource', ['C:/Users']), ('modFolder', ['profiles', 'other', 'mod'])]:
            with self.subTest(field=field, value=value):
                self.add('first', rows, **{**opts, field: value})
                self.reject('games/first')

    def test_invalid_rows_block_the_build(self):
        for bad in [dict(ROW, game='other'), ROW, dict(ROW, id='bad id'),
                    dict(ROW, id='next', step=0), dict(ROW, id='next', value=-1),
                    dict(ROW, id='next', canStopBusy=True), dict(ROW, id='next', unitLabel=''),
                    dict(ROW, id='next', warning=''), dict(ROW, id='next', warning=None)]:
            with self.subTest(row=bad):
                self.add('first', [ROW, bad], default=True)
                self.reject('games/first')

    def test_targets_support_numbers_and_modifiers(self):
        instant = dict(ROW, mode='external', targets=['자동 1곳', '정복지 전체', '지도에서 선택'])
        persistent = dict(ROW, id='limit', mode='external', kind='modifier', targets=['지도에서 선택', '국가 전체'])
        folder = self.add('first', [instant, persistent], kind='trainer', default=True)
        (folder / 'engine').mkdir()
        (folder / 'engine' / 'Module.cs').touch()
        self.assertEqual(collect(self.root)[1], [dict(row, game='first') for row in (instant, persistent)])
        for invalid in [
            *(dict(persistent, kind=kind) for kind in ('toggle', 'action', 'percent')),
            *(dict(persistent, targets=targets) for targets in (
                [], ['x', 'x'], ['x', ''], ['x', None], 'text', [str(i) for i in range(65)])),
        ]:
            with self.subTest(row=invalid):
                write_json(folder / 'features.json', [invalid])
                self.reject('Invalid targets')

    def test_paired_hotkeys_are_distinct_per_chord(self):
        primary = dict(ROW, id='base', kind='toggle', mode='external', defaultKey=97)
        paired = dict(ROW, mode='external', defaultKey=97, defaultMod=2, decreaseKey=97, decreaseMod=3)
        folder = self.add('trainer', [primary, paired], steamId='350', kind='trainer')
        (folder / 'engine').mkdir()
        (folder / 'engine/Module.cs').touch()
        self.assertEqual(collect(self.root)[1][1]['decreaseMod'], 3)
        for bad in [dict(paired, defaultMod=0), dict(paired, decreaseMod=2),
                    dict(paired, decreaseMod=8), dict(paired, defaultMod=True),
                    dict(paired, kind='toggle'), dict(paired, decreaseKey=0),
                    dict(ROW, defaultMod=2), dict(ROW, decreaseKey=98)]:
            with self.subTest(row=bad):
                write_json(folder / 'features.json', [primary, bad])
                self.reject('games/trainer')

    def test_duplicate_keys_are_not_silently_overwritten(self):
        (self.root / 'first' / 'game.json').write_text('{"schema":1,"schema":2}', encoding='utf8')
        self.reject('Duplicate property')

    def test_resource_names_are_case_insensitively_unique_and_owned(self):
        folder = self.add('second', steamId='200', profile='build.json')
        self.reject('Profile must belong')
        write_json(folder / 'resources/build.json', {})
        self.assertEqual(collect(self.root)[0]['resources'], ['build.json'])
        write_json(self.root / 'first/resources/BUILD.json', {})
        self.reject('Duplicate packaged resource')

    def test_existing_games_have_one_canonical_home(self):
        catalog, rows, files = collect()
        self.assertTrue(rows)
        apps = [item['steamId'] for item in catalog['games'].values()]
        self.assertFalse(set(apps).intersection(catalog['library']))
        for game, spec in catalog['games'].items():
            if spec.get('profile'):
                profile = json.loads(files[spec['profile']].read_text(encoding='utf-8-sig'))
                self.assertLessEqual({field['id'] for field in profile['fields']},
                                     {row['id'] for row in rows if row['game'] == game})


if __name__ == '__main__':
    unittest.main()

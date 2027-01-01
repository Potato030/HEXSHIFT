"""Engine JSON transport tests. Explicit fixture flag prohibits game process access."""
import json
import queue
import subprocess
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / 'build' / 'desktop'


def run():
    count = 0
    with tempfile.TemporaryDirectory(prefix='hexshift-engine-protocol-') as temp:
        proc = subprocess.Popen(
            [str(BUNDLE / 'HEXSHIFT.Engine.exe'), '--root', str(BUNDLE),
             '--data', temp, '--no-process-access'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW)
        replies = queue.Queue()

        def read():
            for line in proc.stdout:
                try:
                    replies.put(json.loads(line))
                except Exception as error:
                    replies.put(error)

        threading.Thread(target=read, daemon=True).start()
        sequence = 0

        def request(method, params=None, ok=True):
            nonlocal sequence, count
            sequence += 1
            proc.stdin.write(json.dumps({'id': sequence, 'method': method,
                                         'params': params or {}}, ensure_ascii=False) + '\n')
            proc.stdin.flush()
            while True:
                result = replies.get(timeout=12)
                if isinstance(result, Exception):
                    raise result
                if result.get('id') != sequence:
                    continue
                assert result['ok'] is ok, result
                count += 1
                return result.get('result') if ok else result

        try:
            state = request('snapshot')
            source = json.loads((BUNDLE / 'resources' / 'features.json').read_text(encoding='utf-8-sig'))
            assert len(state['features']) == len(source)
            for expected, actual in zip(source, state['features']):
                held = False  # Test channel intentionally exposes implemented experimental actions
                for name in ('id', 'label', 'group', 'game', 'kind', 'mode', 'status', 'step', 'min', 'max', 'value', 'unitScale'):
                    want = 'experimental-validation-hold' if name == 'status' and held else expected[name]
                    assert want == actual[name], (name, expected['id'])
                assert expected.get('unitLabel') == actual.get('unitLabel')
                assert actual['appliedValue'] is None
                assert expected.get('targets') == actual.get('targets') and actual['targetIndex'] == 0
                assert expected.get('warning') == actual.get('warning')
                if expected['game'] == 'eu5':
                    if expected['id'] in ('culture_tradition', 'culture_influence'):
                        assert actual['warning'] == '같은 문화의 AI 국가에도 적용'
                    elif expected['id'] == 'B8':
                        assert not actual['warning']  # No legacy shared market selected in this fixture.
                assert expected.get('canStopBusy', False) == actual['canStopBusy']
                assert actual['stepKeys'] is ('decreaseKey' in expected)
                for slot, prefix in [('hotkey', 'default'), ('decreaseHotkey', 'decrease')]:
                    if prefix + 'Key' in expected:
                        assert actual[slot]['vk'] == expected[prefix + 'Key']
                        assert actual[slot]['mod'] == expected.get(prefix + 'Mod', 0)
                    elif prefix == 'decrease':
                        assert actual[slot] is None
                hint = actual['hint']
                assert hint.strip() and '\n' not in hint and '재검증 대기' not in hint, (expected['id'], hint)
                if expected.get('hint'):
                    assert hint == expected['hint']
                assert not actual['unavailableReason']  # No game connected in this fixture.
                if held:
                    assert not actual['ready']
            catalog = json.loads((BUNDLE / 'resources/catalog.json').read_text(encoding='utf-8-sig'))
            assert state['game'] == catalog['defaultGame']
            assert set(state['settings']['paths']) == set(catalog['games'])
            assert not state['connected'] and not state['processRunning']
            for key, spec in catalog['games'].items():
                snapshot = request('selectGame', {'game': key})
                assert snapshot['game'] == key and not snapshot['connected']
                checked = request('checkGameProcess', {'game': key})
                assert checked['game'] == key and not checked['processRunning'] and not checked['connected']
                request('checkGameProcess', {'game': 'not-selected'}, False)
                request('prepareGameLaunch', {'game': key}, False)
                request('prepareSaveFolder', {'game': key}, False)
                assert not any(f['ready'] for f in snapshot['features'])
                for paired in (f for f in snapshot['features'] if f['game'] == key and f['stepKeys']):
                    down = {'id': paired['id'], 'decrease': True}
                    request('setHotkey', dict(down, vk=paired['hotkey']['vk'], mod=paired['hotkey']['mod']), False)
                    request('setHotkey', dict(down, vk=0, decrease='true'), False)
                    changed = request('setHotkey', dict(down, vk=0))
                    row = next(f for f in changed['features'] if f['game'] == key and f['id'] == paired['id'])
                    assert row['decreaseHotkey'] is None and row['hotkey'] == paired['hotkey']
                    reset = request('resetGameSettings', {'game': key, 'section': 'hotkeys'})
                    assert reset['features'] == snapshot['features']
                if spec['kind'] == 'preview':
                    request('connect', {'offline': True}, False)
                    request('setModeSave', {'game': key, 'enabled': True}, False)
            state = request('selectGame', {'game': catalog['defaultGame']})
            request('setHotkey', {'id': 'A12', 'vk': 97, 'decrease': True}, False)
            request('connectWhenReady',{'game':'eu5','processId':123},False)
            request('connectWhenReady',{'game':'eu4','processId':123},False)
            request('retryLink', {'game':'eu5', 'processId':123, 'country':'KOR'}, False)
            disconnected = request('snapshot')
            assert not any(disconnected[k] for k in ('connected','resuming','scanning','canRetryLink'))
            assert not any(f['ready'] for f in state['features'])
            assert state['settings']['savedModes'] is None
            assert state['settings']['gameHotkeys'] is True
            request('setModeSave', {'game': 'eu4', 'enabled': True}, False)
            request('setModeSave', {'game': 'eu5', 'enabled': 1}, False)
            state = request('setModeSave', {'game': 'eu5', 'enabled': True})
            assert state['settings']['savedModes'] == {}
            preset = dict(game='eu5', id='A12', country='KOR', processId=123, value=37.5)
            # This fixture can validate requests but cannot connect or execute.
            denied = request('restorePresetMode', preset, False)
            assert '현재 연결' in denied['error']
            for omit in preset:
                request('restorePresetMode', {k: v for k, v in preset.items() if k != omit}, False)
            for change in (dict(id='A1'), dict(id='control_cap'), dict(id='unknown'),
                           dict(value=True), dict(value=None), dict(value='10'), dict(value=[5]),
                           dict(value=0), dict(value=-1), dict(value=1001), dict(id='A10', value=0.5),
                           dict(processId=0), dict(processId='123'), dict(processId=1.5),
                           dict(country=True), dict(game=1), dict(targetIndex=0), dict(path='ignored')):
                invalid = request('restorePresetMode', {**preset, **change}, False)
                assert '현재 연결' not in invalid['error'], change
            after = request('snapshot')
            assert after['settings']['savedModes'] == {} and after['features'] == state['features']
            request('setValue', {'game': 'eu4', 'id': 'control_cap', 'value': 107}, False)
            state = request('setValue', {'game': 'eu5', 'id': 'control_cap', 'value': 108})
            cap = next(f for f in state['features'] if f['id'] == 'control_cap')
            assert cap['targets'] == ['지도에서 선택', '국가 전체'] and cap['value'] == 108
            target = {'game': 'eu5', 'id': 'control_cap', 'index': 1}
            state = request('setTarget', target)
            cap = next(f for f in state['features'] if f['id'] == 'control_cap')
            assert cap['targetIndex'] == 1 and not cap['ready'] and not cap['enabled']
            for change in ({'index': -1}, {'index': 2}, {'index': 0.5}, {'game': 'eu4'}, {'id': 'A12'}):
                request('setTarget', {**target, **change}, False)
            request('apply', {'id': 'control_cap'}, False)
            request('setEnabled', {'game': 'eu5', 'id': 'control_cap', 'enabled': True,
                                   'value': 130, 'targetIndex': 1, 'country': 'KOR', 'processId': 1}, False)
            request('setEnabled', {'id': 'A11', 'enabled': True}, False)
            state = request('disconnect')
            cap = next(f for f in state['features'] if f['id'] == 'control_cap')
            assert cap['targetIndex'] == 1 and cap['value'] == 108 and not cap['enabled']
            assert state['settings']['savedModes'] == {}
            state = request('resetGameSettings', {'game': 'eu5', 'section': 'values'})
            assert next(f for f in state['features'] if f['id'] == 'control_cap')['targetIndex'] == 0
            request('setValue', {'id': 'control_cap', 'value': 108})
            for enabled in (True, False):
                denied = request('setEnabled', {'id': 'control_cap', 'enabled': enabled}, False)
                assert '테스트 모드' in denied['error']  # Valid toggle; fixture blocks execution.
            request('setValue', {'id': 'A12', 'value': 70})
            request('setEnabled', {'id': 'A12', 'enabled': True}, False)
            assert request('snapshot')['settings']['savedModes'] == {}
            state = request('setModeSave', {'game': 'eu5', 'enabled': False})
            assert state['settings']['savedModes'] is None
            request('selectGame', {'game': 'victoria3'})
            global_action = dict(game='victoria3', id='V3_battle', country='KOR', processId=123, value=1)
            assert '지속 기능' in request('restorePresetMode', global_action, False)['error']
            assert request('snapshot')['settings']['savedModes'] is None
            request('selectGame', {'game': 'eu5'})
            request('setModeSave', {'game': 'eu5', 'enabled': True})
            request('setGameHotkeys', {'game': 'eu4', 'enabled': False}, False)
            state = request('setGameHotkeys', {'game': 'eu5', 'enabled': False})
            assert not state['settings']['gameHotkeys'] and state['settings']['hotkeys']
            request('resetGameSettings', {'game': 'eu4', 'section': 'values'}, False)
            request('resetGameSettings', {'game': 'eu5', 'section': 'all'}, False)
            a1 = next(f for f in state['features'] if f['game'] == 'eu5' and f['id'] == 'A1')
            assert a1['hotkey']['vk'] == 104
            state = request('setValue', {'id': 'A1', 'value': -20000})
            assert next(f for f in state['features'] if f['game'] == 'eu5' and f['id'] == 'A1')['value'] == -20000
            request('setValue', {'id': 'A1', 'value': 1000001}, False)
            request('setValue', {'id': 'missing', 'value': 1}, False)
            state = request('setValue', {'id': 'A9', 'value': 0.1})
            assert next(f for f in state['features'] if f['game'] == 'eu5' and f['id'] == 'A9')['value'] == 0.1
            state = request('setPinned', {'id': 'A1', 'pinned': True})
            assert 'eu5:A1' in state['settings']['pins']
            request('setPinned', {'id': 'A1', 'pinned': True})
            assert json.loads((Path(temp) / 'settings.json').read_text(encoding='utf-8'))['Pins'] == ['eu5:A1']
            state = request('setPreferences', {'sound': False, 'toasts': False, 'hotkeys': False})
            assert state['settings']['sound'] is False and state['settings']['hotkeys'] is False
            request('setHotkey', {'id': 'A2', 'vk': 104, 'mod': 0}, False)
            request('setHotkey', {'id': 'A1', 'vk': 0, 'mod': 0})
            state = request('setHotkey', {'id': 'A2', 'vk': 104, 'mod': 0})
            assert next(f for f in state['features'] if f['game'] == 'eu5' and f['id'] == 'A2')['hotkey']['label'] == 'Num 8'
            request('setHotkey', {'id': 'A1', 'vk': 65, 'mod': 0}, False)
            request('setHotkey', {'id': 'A1', 'vk': 65, 'mod': 2})
            request('connect', {'offline': True}, False)
            request('apply', {'id': 'A1'}, False)
            request('setEnabled', {'id': 'A12', 'enabled': True}, False)
            request('setEnabled', {'id': 'A1', 'enabled': True}, False)
            request('setEnabled', {'id': 'A11', 'enabled': False}, False)
            request('diagnostics', ok=False)
            state = request('selectGame', {'game':'eu4'})
            assert not state['connected'] and not state['offline']
            assert state['settings']['savedModes'] is None and state['settings']['gameHotkeys']
            request('setModeSave', {'game': 'eu4', 'enabled': True}, False)
            assert len([f for f in state['features'] if f['game']=='eu4']) == 15
            eu4 = [f for f in state['features'] if f['game']=='eu4']
            assert [f['label'] for f in eu4] == '두캇 인력 선원 행정력 외교력 군사력 위신 안정도 정통성 부패도 인플레이션'.split() + ['전쟁 피로도', '세력 투사', '장군 무료 모집', '제독 무료 모집']
            for f,key in zip(eu4[-2:],['F7','F8']):
                assert f['kind']=='action' and f['hotkey']['label']==key and not f['ready']
                request('apply',{'id':f['id']},False)
            assert eu4[2]['id']=='EU4_sailors' and eu4[2]['mode']=='external'
            request('setValue', {'id':'EU4_sailors','value':1000})
            request('setHotkey', {'id':'EU4_sailors','vk':102,'mod':5})
            request('setHotkey', {'id':'EU4_sailors','vk':0,'mod':0})
            request('setValue', {'id':'EU4_cash','value':4321})
            request('setValue', {'id':'EU4_cash','value':1.5}, False)
            request('setHotkey', {'id':'EU4_cash','vk':104,'mod':0})
            request('setHotkey', {'id':'EU4_adm','vk':104,'mod':0}, False)
            for game, first, second in [('eu5','A3','A4'),('eu4','EU4_adm','EU4_dip')]:
                request('selectGame', {'game':game})
                for mod in range(8):
                    state = request('setHotkey', {'id':first,'vk':97,'mod':mod})
                    assigned = next(f['hotkey'] for f in state['features'] if f['game']==game and f['id']==first)
                    assert assigned['mod']==mod and assigned['vk']==97
                    request('setHotkey', {'id':second,'vk':97,'mod':mod}, False)
                request('setHotkey', {'id':first,'vk':97,'mod':4})
                state = request('setHotkey', {'id':second,'vk':102,'mod':5})
                assert next(f['hotkey'] for f in state['features'] if f['game']==game and f['id']==second)['label']=='Shift + Alt + Num 6'
                request('setHotkey', {'id':second,'vk':102,'mod':8}, False)
            request('apply', {'id':'EU4_cash'}, False)
            request('apply', {'id':'A1'}, False)
            request('connect', {'offline':True}, False)
            request('setPinned', {'id':'EU4_cash','pinned':True})
            for section in ('pins','hotkeys','values'):
                state = request('resetGameSettings', {'game':'eu4','section':section})
            assert state['settings']['pins']==['eu5:A1']
            cash = next(f for f in state['features'] if f['id']=='EU4_cash')
            assert cash['value']==next(f['value'] for f in source if f['id']=='EU4_cash')
            assert not cash['hotkey']
            assert next(f for f in state['features'] if f['id']=='EU4_general')['hotkey']['label']=='F7'
            state = request('selectGame', {'game': 'elden'})
            assert state['game'] == 'elden' and not state['connected']
            request('setModeSave', {'game': 'elden', 'enabled': True}, False)
            request('apply', {'id': 'god'}, False)
            request('setEnabled', {'id': 'god', 'enabled': True}, False)
            request('setHotkey', {'id': 'god', 'vk': 105, 'mod': 0}, False)
            request('connect', {'offline': True}, False)
            request('selectGame', {'game': 'unknown'}, False)
            request('setGamePath', {'game': 'eu5', 'path': str(BUNDLE / 'HEXSHIFT.Engine.exe')}, False)
            request('unknown', ok=False)
            # A malformed/null request must fail without killing the hidden host.
            proc.stdin.write('null\n{not-json}\n')
            proc.stdin.flush()
            request('snapshot')
            request('disconnect')
            request('shutdown')
            proc.wait(timeout=10)
            assert proc.returncode == 0, proc.stderr.read()
            saved = json.loads((Path(temp) / 'settings.json').read_text(encoding='utf-8'))
            assert saved['Values']['eu5:A1'] == -20000
            assert saved['SavedModes']=={'eu5': {}}
            # A previous Victoria 3 build bound F4 to a retired action.
            removed = 'victoria3:V3_retool'
            kept = 'victoria3:V3_battle'
            saved['Keys'][removed] = {'Key': 'V3_retool', 'Vk': 115, 'Mod': 0}
            saved['Pins'].extend([removed, kept])
            saved['Values'][removed] = 1
            saved['Keys'][kept] = {'Key': 'V3_battle', 'Vk': 120, 'Mod': 6}
            # Keep a legacy scalar for a now-targeted modifier, but never restore it.
            retained_modes = {'A12': 45, 'A10': 0, 'control_cap': 125}
            saved['SavedModes'] = {
                'eu5': {**retained_modes, 'A13': 9999, 'A1': 10, 'A5': 0, 'missing': 1},
                'eu4': {'EU4_cash': 123}, 'other': {'A12': 80}}
            (Path(temp)/'settings.json').write_text(json.dumps(saved), encoding='utf-8')
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.wait(timeout=5)
        # Restart must retain user settings, including deliberately removed default hotkey.
        restarted = subprocess.Popen(
            [str(BUNDLE / 'HEXSHIFT.Engine.exe'), '--root', str(BUNDLE),
             '--data', temp, '--no-process-access'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW)
        calls = [
            ('snapshot', {}),
            ('restoreSavedMode', {'game':'eu5','id':'A1','country':'FRA','processId':123}),
            ('restoreSavedMode', {'game':'eu5','id':'A12','country':'FRA','processId':123}),
            ('setValue', {'id':'A12','value':90}),
            ('restoreSavedMode', {'game':'eu5','id':'control_cap','country':'KOR','processId':123}),
            ('disconnect', {}),
            ('setModeSave', {'game':'eu5','enabled':False}),
            ('selectGame', {'game':'victoria3'}),
            ('setHotkey', {'id':'V3_retool','vk':115,'mod':0}),
            ('setHotkey', {'id':'V3_supply','vk':115,'mod':0}),
        ]
        output, errors = restarted.communicate(''.join(
            json.dumps({'id': 99+i, 'method': method, 'params': params})+'\n'
            for i,(method,params) in enumerate(calls)),timeout=12)
        assert restarted.returncode == 0, errors
        persisted = next(json.loads(line)['result'] for line in output.splitlines()
                         if json.loads(line).get('id') == 99)
        a1 = next(f for f in persisted['features'] if f['game'] == 'eu5' and f['id'] == 'A1')
        assert a1['value'] == -20000 and a1['hotkey']['vk'] == 65
        assert persisted['settings']['sound'] is False
        assert 'eu5:A1' in persisted['settings']['pins']
        assert removed not in persisted['settings']['pins'] and kept in persisted['settings']['pins']
        assert all(f['id'] != 'V3_retool' for f in persisted['features'])
        battle = next(f for f in persisted['features'] if f['id'] == 'V3_battle')
        assert battle['pinned'] and battle['hotkey']['vk'] == 120 and battle['hotkey']['mod'] == 6
        assert not persisted['settings']['gameHotkeys']
        assert persisted['settings']['savedModes'] == retained_modes
        assert next(f for f in persisted['features'] if f['id']=='A12')['value']==70
        assert not any(f['enabled'] for f in persisted['features'])
        results={item['id']:item for item in map(json.loads,output.splitlines()) if 'id' in item}
        assert not results[100]['ok'] and not results[101]['ok']
        assert results[102]['result']['settings']['savedModes'] == retained_modes
        assert not results[103]['ok'] and '직접 켜세요' in results[103]['error']
        assert results[104]['result']['settings']['savedModes'] == retained_modes
        assert results[105]['result']['settings']['savedModes'] is None
        assert results[106]['ok'] and not results[107]['ok'] and results[108]['ok']
        reloaded = json.loads((Path(temp)/'settings.json').read_text(encoding='utf-8'))
        assert reloaded['SavedModes'] == {}
        assert removed not in reloaded['Keys'] and removed not in reloaded['Values']
        assert reloaded['Keys'][kept] == saved['Keys'][kept]
        assert reloaded['Keys']['victoria3:V3_supply']['Vk'] == 115
        count += len(calls)
        print(f'Engine host protocol: {count} requests passed; no game process access.')


if __name__ == '__main__':
    run()

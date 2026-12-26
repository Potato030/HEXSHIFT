"""Run only on throwaway profiles, against the built engine in fixture mode."""
from contextlib import contextmanager
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / 'build' / 'desktop'
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.CreateFileW.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                               wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
kernel.CreateFileW.restype = wintypes.HANDLE
kernel.CloseHandle.argtypes = (wintypes.HANDLE,)


@contextmanager
def exclusive(file):
    h = kernel.CreateFileW(str(file), 0x80000000, 0, None, 3, 0x80, None)
    if h == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        yield
    finally:
        kernel.CloseHandle(h)


@contextmanager
def engine(profile):
    with subprocess.Popen([str(BUNDLE / 'HEXSHIFT.Engine.exe'), '--root', str(BUNDLE),
                           '--data', str(profile), '--no-process-access'],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW) as proc:
        replies = queue.Queue()

        def read():
            for line in proc.stdout:
                replies.put(json.loads(line))

        threading.Thread(target=read, daemon=True).start()
        seq = 0

        def request(method, params=None, ok=True):
            nonlocal seq
            seq += 1
            proc.stdin.write(json.dumps(dict(id=seq, method=method, params=params or {})) + '\n')
            proc.stdin.flush()
            while True:
                event = replies.get(timeout=8)
                if event.get('id') == seq:
                    assert event['ok'] is ok, event.get('error')
                    return event.get('result')

        try:
            first = replies.get(timeout=8)
            assert first['event'] == 'state' and not first['data']['processRunning']
            yield first['data'], request
            request('shutdown')
            assert proc.wait(8) == 0
        finally:
            if proc.poll() is None:
                proc.stdin.close()
                proc.wait(8)


def verify(data):
    assert data['Pins'] == ['eu5:A1'] and data['Values']['eu5:A1'] == 321
    assert data['Keys']['A1']['Vk'] == 103
    assert data['SavedModes']['slotbound']['base_hp'] == 1
    assert data['Eu5'] == 'example-path'


def run(profile):
    settings = profile / 'settings.json'
    backup = profile / 'settings.json.bak'
    raw = json.dumps(dict(Pins=['eu5:A1'], Values={'eu5:A1': 321}, Sound=False, Eu5='example-path',
                          Keys={'A1': dict(Key='A1', Vk=103, Mod=0)},
                          SavedModes={'slotbound': {'base_hp': 1}})).encode()
    settings.write_bytes(raw)
    with exclusive(settings):
        with engine(profile) as (state, request):
            assert state['settingsReadOnly'] and state['settingsWarning']
            request('setPinned', dict(id='A2', pinned=True), ok=False)
    assert settings.read_bytes() == raw
    with engine_while_locked(profile, settings):
        pass
    assert settings.read_bytes() == raw
    with engine_while_locked(profile, settings) as request:
        state = request('setPreferences', {'sound': True})
        assert not state['settingsReadOnly'] and state['settings']['sound']
        assert state['settings']['pins'] == ['eu5:A1']
    verify(json.loads(settings.read_bytes()))
    verify(json.loads(backup.read_bytes()))
    assert json.loads(backup.read_bytes())['Sound']
    for damaged in (b'{"Keys":', b'null', b'[]', b'{"Keys":{"A1":null}}', b'\xff'):
        settings.write_bytes(damaged)
        with engine(profile) as (state, _):
            assert state['settingsWarning'] and not state['settingsReadOnly']
            assert state['settings']['pins'] == ['eu5:A1']
        verify(json.loads(settings.read_bytes()))
        verify(json.loads(backup.read_bytes()))
        assert any(f.read_bytes() == damaged for f in profile.glob('settings.json.corrupt-*'))
    settings.unlink()
    with engine(profile) as (state, _):
        assert state['settings']['pins'] == ['eu5:A1']
    verify(json.loads(settings.read_bytes()))
    settings.write_bytes(b'null')
    backup.write_bytes(b'{')
    with engine(profile) as (state, _):
        feature = next(f for f in state['features'] if f['game'] == 'eu5' and f['id'] == 'A1')
        assert feature['hotkey']['vk'] == 104 and state['settingsWarning']
    assert any(f.read_bytes() == b'{' for f in profile.glob('settings.json.bak.corrupt-*'))
    assert json.loads(settings.read_bytes())['Keys']['A1']['Vk'] == 104
    assert not list(profile.glob('*.tmp'))
    with engine(profile) as (_, request):
        settings.write_bytes(raw)
        request('setValue', dict(id='A1', value=777), ok=False)
    assert settings.read_bytes() == raw, 'concurrent edits must survive'


@contextmanager
def engine_while_locked(profile, settings):
    from contextlib import ExitStack
    with ExitStack() as stack:
        with exclusive(settings):
            first, request = stack.enter_context(engine(profile))
            assert first['settingsReadOnly']
        yield request


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='hexshift-recovery-') as tmp:
        run(Path(tmp))
    print('Engine settings: locks, recovery, defaults and external edits passed.')

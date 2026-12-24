# HEXSHIFT

<img src="resources/icons/hexshift.png" width="96" alt="HEXSHIFT">

Windows x64에서 사용하는 오프라인 싱글플레이용 트레이너입니다. 게임 버전이 바뀌면 동작이 달라질 수 있습니다. 게임을 일시정지하고 세이브 파일을 백업한 뒤 사용하세요. 멀티플레이와 철인 모드는 지원하지 않습니다.

## 설치와 실행

1. Windows x64 PC에서 [HEXSHIFT-Setup.exe](https://github.com/Potato030/HEXSHIFT/releases/latest/download/HEXSHIFT-Setup.exe) **한 개**를 받아 실행하세요. 이전 개발판을 사용 중이면 종료한 뒤 처음 한 번 이 설치 파일을 실행하세요.
2. 현재 Windows 계정에 설치됩니다. 기본 경로는 `%LOCALAPPDATA%\Programs\HEXSHIFT`입니다. 설치 중 **바탕화면에 바로가기 만들기**를 선택할 수 있습니다. 새 설치 시 기본으로 선택되며 이후 업데이트에서는 이전 선택을 기억합니다. 시작 메뉴에서도 **HEXSHIFT**를 실행할 수 있습니다. 제거할 때는 Windows 설정의 **설치된 앱**에서 HEXSHIFT를 선택하세요.
3. 게임에서 세이브를 불러온 후 앱에서 게임을 선택하고 연결합니다. 비철인 오프라인 싱글플레이 여부를 확인합니다.
4. 단축키는 게임 창이 활성화되어 있을 때 사용합니다. Shift, Ctrl, Alt와 숫자 패드를 조합할 수 있습니다.

## 지원 범위

| 게임 | 기능 | 검증 범위 |
| --- | --- | --- |
| Europa Universalis IV | 자원 등 13개 수치와 장군·제독 무료 모집 | 수치 계산과 단축키는 자동 테스트 대상입니다. 이전 빌드에서 두캇과 지휘관 모집을 실게임으로 확인했습니다. 모든 수치의 변경·저장·재로드 검증은 진행 중입니다. |
| Europa Universalis V | 기능 27개 | 일부 항목은 실험 단계입니다. 부족한 식량의 충전량과 세이브 재로드 후 국가 보정 재적용은 확인이 필요합니다. |
| ELDEN RING | 항목 32개 표시 | 게임 연결 및 값 변경은 지원하지 않습니다. |

이전 앱에서 옮길 때는 기존 앱을 먼저 종료하세요. 첫 실행 시 이 PC에 저장된 단축키와 창 설정을 복사합니다. 기존 HEXSHIFT 설정은 덮어쓰지 않습니다.

## 업데이트

시작 시 GitHub의 최신 정식 릴리스를 확인합니다. 설정에서 설치 버전과 최신 버전을 확인하고 수동으로 다시 조회할 수 있습니다. 네트워크 없이도 앱은 실행됩니다. 개발 빌드나 저장소를 지정하지 않은 빌드는 조회하지 않습니다.

- 새 버전이 있으면 호환성 경고와 버전을 표시합니다. **나중에**를 선택하거나 창을 닫으면 파일을 받지 않습니다.
- **업데이트**를 선택하면 같은 설치 EXE를 받아 GitHub의 SHA-256과 크기, 제품명, 파일 버전을 확인합니다. 다운로드가 끝난 뒤 정상 종료하면 다시 검증하고 설치를 시작합니다. 설치가 끝난 뒤 앱을 다시 실행하세요. 다운로드 도중 종료하면 취소됩니다.
- 이전 버전 폴더와 단축키 설정을 유지합니다. 업데이트 후 문제가 있으면 앱을 종료하고 설치 폴더에서 PowerShell로 `Copy-Item -LiteralPath .\current.version.previous -Destination .\current.version -Force`를 실행해 이전 버전을 선택할 수 있습니다.
- [정식 릴리스](https://github.com/Potato030/HEXSHIFT/releases/latest)의 설치 파일은 Windows 코드 서명이 없어 경고가 표시될 수 있습니다. SHA-256은 GitHub에 게시된 파일과 일치하는지 확인합니다. 게시자를 신뢰할 때만 설치하세요.

## 브랜치와 배포

- `develop`에서 개발하고 검증한 작업을 PR로 `main`에 병합합니다. `main`은 정식 배포 기준입니다.
- 버전은 `desktop/package.json`과 `desktop/package-lock.json`에서 함께 올립니다. `desktop` 폴더에서 `npm version patch --no-git-tag-version`으로 패치 번호를 올릴 수 있습니다.
- 두 브랜치의 푸시와 PR에서 Windows 빌드, 화면 검사, 새 설치, 바탕화면 바로가기 선택과 해제, 모의 구버전에서 실제 EXE로 업그레이드, 설정 보존, 다운그레이드 차단과 제거를 검증합니다.
- Actions의 **Windows build and release**를 `main`에서 수동 실행할 때 `publish_tag`를 비우면 검증 후 초안만 만듭니다. 정식 배포하려면 새 버전과 일치하는 `vX.Y.Z`를 입력하세요. 이 경우 설치 파일의 해시를 확인한 다음 정식으로 게시하고 공개 업데이트 경로로 다시 받아 대조합니다. 이미 작성한 초안은 Releases에서 확인하고 직접 게시하세요.
- Actions 빌드는 현재 GitHub 저장소를 업데이트 대상으로 사용합니다. 개인 토큰, 설정, 게임 파일, 빌드 결과물을 Git에 올리지 마세요.

## Windows에서 빌드

Node.js 24 x64와 npm, Python 3.12와 Pillow, Zig 0.14.1, Inno Setup 6.7.4, .NET Framework 4.8이 필요합니다. `zig.exe`가 PATH에 있어야 합니다.

```powershell
python -m pip install pillow==11.3.0
npm ci --prefix desktop
$env:HEXSHIFT_REPOSITORY = 'owner/repo'
.\desktop\build-release.ps1
.\desktop\scripts\build-installer.ps1
```

저장소 지정을 생략하면 로컬 배포판은 Potato030/HEXSHIFT를 확인합니다. 배포 파일은 `desktop/release/HEXSHIFT-Setup.exe`입니다. ZIP은 내부 빌드 검사에만 사용합니다. 동일 버전의 기존 폴더와 ZIP은 덮어쓰지 않습니다. 테스트는 실행 중인 게임을 조작하지 않습니다.

# HEXSHIFT

<img src="resources/icons/hexshift.png" width="96" alt="HEXSHIFT">

Windows x64에서 사용하는 오프라인 싱글플레이용 트레이너입니다. 게임 버전이 바뀌면 동작이 달라질 수 있습니다. 게임을 일시정지하고 세이브 파일을 백업한 뒤 사용하세요. 멀티플레이와 철인 모드는 지원하지 않습니다.

## 실행

1. [GitHub Releases](https://github.com/Potato030/HEXSHIFT/releases)에서 정식 버전의 `HEXSHIFT-X.Y.Z-win-x64.zip`을 내려받습니다. GitHub가 자동 생성하는 Source code 압축 파일에는 실행 파일이 없습니다.
2. 쓰기 가능한 새 폴더에 전체를 풉니다. `current.version` 옆에 있는 `HEXSHIFT.exe`를 실행합니다.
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
- **업데이트**를 선택하면 ZIP 크기와 GitHub의 SHA-256, 압축 경로 및 앱·버전·저장소를 확인합니다. 준비가 완료된 뒤 앱을 정상 종료하면 다음 실행부터 새 버전이 적용됩니다. 다운로드 중 종료하면 취소됩니다.
- 이전 버전 폴더는 보관합니다. 이전 버전으로 돌아가려면 앱을 종료한 후 설치 폴더에서 PowerShell로 `Copy-Item -LiteralPath .\current.version.previous -Destination .\current.version -Force`를 실행하세요. 같은 버전으로 다시 업데이트하려면 사용하지 않는 새 버전 폴더를 설치 폴더 밖으로 먼저 옮기세요.
- 배포판은 Windows 코드 서명이 없는 ZIP입니다. 해시 대조는 GitHub에 올라온 파일과의 일치 여부를 점검합니다. 저장소 권한이 있는 게시자를 신뢰할 때만 업데이트하세요.

## 브랜치와 배포

- `develop`에서 개발하고 검증한 작업을 PR로 `main`에 병합합니다. `main`은 정식 배포 기준입니다.
- 버전은 `desktop/package.json`과 `desktop/package-lock.json`에서 함께 올립니다. `desktop` 폴더에서 `npm version patch --no-git-tag-version`으로 패치 번호를 올릴 수 있습니다.
- 두 브랜치의 푸시와 PR에서 Windows 빌드와 테스트를 실행합니다. Actions의 **Windows build and release**를 `main`에서 수동 실행하면 `vX.Y.Z` 릴리스 초안과 ZIP을 만듭니다. 새 ZIP 및 게임 동작을 확인하고 정식으로 게시하세요. 초안과 프리릴리스는 앱에 배포되지 않습니다.
- Actions 빌드는 현재 GitHub 저장소를 업데이트 대상으로 사용합니다. 개인 토큰, 설정, 게임 파일, 빌드 결과물을 Git에 올리지 마세요.

## Windows에서 빌드

Node.js 24 x64와 npm, Python 3.12와 Pillow, Zig 0.14.1, .NET Framework 4.8이 필요합니다. `zig.exe`가 PATH에 있어야 합니다.

```powershell
python -m pip install pillow==11.3.0
npm ci --prefix desktop
$env:HEXSHIFT_REPOSITORY = 'owner/repo'
.\desktop\build-release.ps1
```

저장소 지정을 생략하면 로컬 배포판은 Potato030/HEXSHIFT를 확인합니다. 결과물은 `desktop/release/`에 생성됩니다. 동일 버전의 기존 폴더와 ZIP은 덮어쓰지 않습니다. 테스트는 실행 중인 게임을 조작하지 않습니다.

# HEXSHIFT 개발과 병합

## 작업 단위

한 저장소에서 `main`은 공개 배포 기준, `develop`은 통합 기준으로 둡니다. 게임 작업은 `feature/<id>`, 화면 작업은 `ui/<주제>`에서 진행합니다. 두 브랜치 모두 공통 구조가 반영된 `develop`에서 시작합니다. 각 작업을 별도의 PR로 검증해 원하는 순서대로 병합할 수 있습니다.

공통 계약을 바꿀 때는 기존 모듈도 처리하는 변경을 먼저 통합하세요. 게임 브랜치에서 앱 버전이나 공용 목록, 화면별 분기문을 수정할 필요가 없습니다. `develop`은 문자 태그가 붙은 TEST판을 만들고 `main`에 병합하면 다음 숫자 버전이 자동으로 공개됩니다. 로컬 버전 표시를 갱신할 때는 `git fetch origin --tags`로 최신 태그를 가져오세요.

| 책임 | 위치 |
| --- | --- |
| 한 게임의 등록 정보와 기능, 이미지, 구현, 전용 검증 | `games/<id>/` |
| 공통 엔진 계약, 게임 선택과 연결 수명 | `src/Games/` |
| 입력, 설정과 저장 모드, 명령과 상태 | `src/Input/`, `src/Preferences/`, `src/Protocol/` |
| 네이티브 통신, 이전 구현과의 호환 | `src/Interop/` |
| 창과 프로세스 조립 | `desktop/electron/main.cjs`, `desktop/electron/desktop-window.cjs` |
| 라이브러리, 실행, 설정, 도구, 업데이트와 엔진 통신 | `desktop/electron/*-ipc.cjs`, `game-tools.cjs`와 각 서비스 |
| 전체 레이아웃과 화면 이동 | `desktop/src/app/`, `desktop/src/App.tsx` |
| 게임 화면, 라이브러리, 플레이, 설정, 저장 모드 | `desktop/src/game/`, `library/`, `play/`, `settings/`, `modes/` |
| 알림, 단축키, 세션, 녹화, 업데이트 | `desktop/src/notifications/`, `hotkeys/`, `sessions/`, `recording/`, `updates/` |
| 창과 엔진 사이의 데이터 형식 | `desktop/shared/types.ts` |
| 목록 검증·생성, 이미지 준비, 배포 묶음 확인 | `desktop/scripts/game_catalog.py`, `prepare-release.py`, `desktop/tests/release-smoke.py` |

녹화는 기본적으로 비활성화되어 있습니다. 메인 프로세스가 화면 캡처를 거절하며 영상 파일 쓰기 요청을 등록하지 않습니다.

## 게임별 폴더

게임 ID는 폴더 이름입니다. 영문 소문자로 시작하고 소문자, 숫자, 밑줄과 하이픈만 사용합니다. `steam_`은 자동 검색 항목용 접두사입니다. Steam 앱 번호는 전체에서 유일해야 합니다.

1. `library`는 `game.json`의 `schema`(1), `kind`, `title`, `initials`, `steamId`(문자열), `genres`(배열)를 사용합니다. Steam의 설치 기록과 합치며 미구현 상태로 표시합니다.
2. `preview`는 여기에 `subtitle`, `badge`, `installDir`, `executable`을 추가합니다. 실행 파일은 설치 폴더 기준 상대 경로이며 하위 경로 구분자는 `/`입니다. `features.json`은 빈 배열 또는 `mode`가 `pending`인 행만 허용합니다. 게임 실행과 목록 확인만 가능합니다.
3. `trainer`는 기능 목록, `engine/Module.cs`에 선언한 `GameModule` 구현과 테스트를 갖습니다. 컴파일된 클래스의 `Id`가 폴더 이름과 같아야 합니다. 빌드는 해당 폴더의 C# 파일을 검색합니다. 외부 DLL이나 사용자가 내려받은 스크립트를 실행하는 플러그인 로더는 없습니다.

기존 게임을 전용 화면으로 전환할 때는 같은 폴더를 사용하고 Steam 앱 번호를 유지합니다. 즐겨찾기와 숨김 목록은 기존 `steam_<번호>`에서 게임 ID로 변환합니다. `legacyKey`는 기존 앱의 경로 설정을 읽는 용도입니다. 새 게임에는 필요 없습니다.

### 선택 항목

- `art/icon.jpg`, `art/cover.jpg`, `art/hero.jpg` 중 없는 이미지는 게임별 이니셜로 빌드합니다. `preferSteamArt`를 켜면 로컬 Steam 캐시에서 표지와 배경을 먼저 찾습니다.
- `features.json` 행의 소유 게임은 폴더에서 결정합니다. `id`는 게임 내에서 유일합니다. 다른 게임과 같은 이름의 기능을 사용할 수 있습니다. `unitLabel`은 행의 표시 단위, `defaultKey`는 기본 단축키입니다.
- ⓘ 오른쪽의 한 줄 설명은 각 행의 `effect`에 작성합니다. 예를 들어 `{"text":"인력 {value} {change}","unit":"명","scale":1000}`은 입력 50을 ‘인력 50,000명 증가’로 보여 줍니다. `scale`은 화면 표시용이며 게임 입력값과 범위를 바꾸지 않습니다.
- 숫자 설명에는 `{value}`를 한 번 넣습니다. 음수를 허용하면 `{change}`로 증가·감소를 구분하거나 `negative`에 음수용 설명을 적습니다. `{target}`은 선택한 대상, `{hint}`는 엔진 설명, `zero`는 0일 때의 문구입니다. `effect`가 없으면 엔진 설명을 사용합니다. AI 적용 범위는 `warning`으로 구분합니다.
- `resources/`는 앱에 포함할 JSON과 텍스트 파일을 담습니다. 파일명은 모든 모듈에서 유일해야 합니다. 빌드별 지원 목록이 필요하면 같은 폴더의 파일명을 `profile`에 지정합니다.
- `tool`이 `mods`이면 `modFolder`에 문서 폴더 기준의 하위 폴더 이름을 배열로 지정합니다. 관련 도구가 없는 모듈은 두 항목을 생략합니다. `leaders`는 기존 EU4 설치 전용입니다.
- `help`에는 사용자가 도움말을 열었을 때만 표시할 문장을 배열로 넣습니다.
- 게임별 테스트는 `tests/*.test.cjs` 또는 `tests/run.ps1`로 둡니다. 공통 실행기가 자동으로 찾습니다. 빌드에 테스트 코드와 테스트 데이터는 포함하지 않습니다.

### 공통 플레이 동작

본문과 사이드바의 플레이 버튼은 같은 실행 절차를 사용합니다. 새 게임에도 별도 설정 없이 적용됩니다.

- 플레이를 누르면 선택한 게임이 실행 중인지 확인합니다. 실행 경로를 준비한 뒤에도 한 번 더 확인하고, 게임이 꺼져 있을 때만 실행합니다. 실행 상태가 불분명하면 중복 실행을 막습니다.
- `trainer`는 플레이 한 번으로 확인한 게임 프로세스에 자동 연결합니다. 추가 확인창이나 게임별 선택 기억 설정을 사용하지 않습니다. 로딩 중에 다시 시도할 수 있는 경우만 모듈의 `WaitingForGame`에서 구분합니다. 다른 오류는 사용자에게 알립니다.
- 선택한 게임에서 지원하는 기능 중 하나라도 `Ready`를 반환해야 ‘플레이 중’으로 표시합니다. ×는 대기를 취소하거나 연결을 끊습니다. 게임은 계속 실행됩니다.
- `preview`와 `library`는 게임만 실행합니다. 지원되지 않는 버전과 ‘모드 없이 실행’도 자동으로 연결하지 않습니다.
- `desktop/tests/electron-smoke.cjs`가 등록된 모든 트레이너의 로딩, 준비, 연결 해제와 재연결을 모의 상태로 검사합니다.

## 로컬 확인

Windows 빌드 준비는 [README](../README.md)를 따릅니다. 한 체크아웃에서 같은 버전의 배포 폴더와 ZIP은 덮어쓰지 않습니다. 평소 개발에는 다음 명령을 사용합니다.

```powershell
npm ci --prefix desktop
python desktop/tests/test_game_catalog.py
python desktop/tests/game-artwork.py
.\build-engine.ps1
.\tests\run-modules.ps1
python tests/engine_host_protocol.py
python tests/settings_recovery.py
npm run build --prefix desktop
npm test --prefix desktop
npm run test:main --prefix desktop
```

특정 모듈만 확인할 때는 엔진을 빌드한 후 `.\tests\run-modules.ps1 -Game eu4`처럼 게임 ID를 지정합니다. 전체 설치 및 업그레이드 검사는 GitHub의 일회용 Windows 실행 환경에서 수행합니다. 엔진 테스트는 `--no-process-access`로 실행하며 게임 실행 요청은 테스트용 함수가 받습니다.

`desktop/shared/catalog.generated.json`과 `build/desktop/resources/`는 빌드 결과입니다. 각각의 게임 폴더가 원본입니다. Git에 생성 파일을 추가하지 마세요. 두 브랜치를 합치기 전에 `git merge-tree --write-tree <UI 브랜치> <게임 브랜치>`를 양방향으로 실행해 충돌과 결과 트리를 검사하고, 통합 상태에서 위 검사를 반복합니다.

## 설정과 연결 복구

- 엔진은 `settings.json`, 데스크톱은 `desktop-options.json`을 관리합니다. 정상 저장본은 각 파일 옆의 `.bak`에 보관합니다. 읽기 잠금 중에는 저장을 멈추고 다시 읽습니다. 손상된 파일은 `.corrupt-*`로 보존하고 백업이 없으면 기본값을 사용합니다.
- 자동 연결을 기다려야 하는 새 로딩 상태는 `GameLoadingException`으로 전달합니다. 게임이나 플레이어 확인에 실패하면 연결을 중단합니다. 사용자가 요청한 동작은 자동으로 다시 실행하지 않습니다.
- 최초 연결과 게임 변경 시에는 전체 상태를 보냅니다. 이후에는 변경된 필드와 기능 행만 보내고, 변화가 없는 동안에는 자동 연결을 진행할 수 있도록 `heartbeat`를 보냅니다. 순번이 누락되면 엔진 클라이언트가 전체 상태를 다시 요청합니다.
- 앱에서 종료를 요청하면 엔진이 대기 중인 요청을 취소하고 진행 중인 작업의 완료를 최대 40초 기다립니다. 데스크톱의 종료 응답 대기 시간은 45초입니다. 대기 중인 작업이 끝나지 않으면 사용자에게 알리고 재시도할 수 있도록 합니다.

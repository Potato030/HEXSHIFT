#!/usr/bin/env bash
set -euo pipefail

repo="repos/$GITHUB_REPOSITORY"
tag="v$RELEASE_VERSION"
file=download/HEXSHIFT-Setup.exe
hash=$(sha256sum "$file" | cut -d ' ' -f 1)

check_target() {
  [[ "$GITHUB_REF" == refs/heads/main && "$RELEASE_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
  [[ "$(gh api "$repo/commits/main" --jq .sha)" == "$GITHUB_SHA" ]]
  [[ "$(gh api "$repo/releases/latest" --jq .tag_name)" == "v$PREVIOUS_VERSION" ]]
}

check_target
# A rerun may resume a matching draft, never replace a public release or a different build.
if ! id=$(gh release view "$tag" --json databaseId --jq .databaseId 2>/dev/null); then
  if gh api "$repo/git/ref/tags/$tag" --silent 2>/dev/null; then
    echo "Tag $tag already exists" >&2
    exit 1
  fi
  if [[ -f ".github/releases/$tag.md" ]]; then
    cat ".github/releases/$tag.md" > notes.md
  else
    : > notes.md
  fi
  cat >> notes.md <<'NOTES'

## Windows x64 설치 및 업데이트

- 처음 설치할 때는 **HEXSHIFT-Setup.exe**를 내려받아 실행하세요.
- 기존 사용자는 **설정 → 일반 → 업데이트 확인**에서 **업데이트**를 누르세요. 2.0.21부터 설치 후 앱이 자동으로 다시 열립니다.
- 2.0.20 이하를 사용 중이면 이번에는 다운로드 후 HEXSHIFT를 한 번 종료해야 설치가 시작됩니다.
- 설치 파일에 Windows 코드 서명이 없어 보안 경고가 표시될 수 있습니다. 설치 전 아래 SHA-256과 대조할 수 있습니다.

NOTES
  printf 'SHA-256 `%s`\n' "$hash" >> notes.md
  gh release create "$tag" "$file" --target "$GITHUB_SHA" --title "HEXSHIFT $RELEASE_VERSION" --draft --notes-file notes.md
  id=$(gh release view "$tag" --json databaseId --jq .databaseId)
fi

[[ "$id" =~ ^[0-9]+$ ]]
gh api "$repo/releases/$id" | jq -e --arg digest "sha256:$hash" --arg tag "$tag" --arg sha "$GITHUB_SHA" '
  .draft and (.prerelease == false) and .tag_name == $tag and .target_commitish == $sha and
  (.assets | length == 1) and .assets[0].name == "HEXSHIFT-Setup.exe" and
  .assets[0].state == "uploaded" and .assets[0].digest == $digest'
if [[ "$PUBLISH" == true ]]; then
  check_target
  gh release edit "$tag" --draft=false --latest
fi

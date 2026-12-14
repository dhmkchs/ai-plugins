---
name: view
description: >
  현재 브랜치에서 작업한 화면을 찍어, 바뀐 자리에 빨간 상자·번호를 그리고 그 화면에 닿는 경로와 함께
  Claude artifact 한 페이지로 게시한다. Use after `start` finishes (or anytime on a work branch) when the
  user wants to SEE what was built — "/work:view", "작업한 거 화면으로 보여줘", "뭐 바꿨는지 화면으로",
  "변경된 화면 artifact로", "리뷰어한테 화면 보여줄 거 만들어줘", "화면 검수지 만들어줘".
  코드 diff 대신 실제 앱 캡처로 변경을 설명한다. 게시에는 claude-artifacts MCP가 필요하다.
model: sonnet
---

# View — 작업한 화면을 보여준다

`start`가 끝나면 코드는 바뀌었지만 **화면에서 무엇이 달라졌는지**는 diff로 알기 어렵다.
이 스킬은 바뀐 화면을 실제로 띄워 찍고, 바뀐 요소마다 빨간 상자와 번호를 그리고,
**그 화면에 어떻게 들어가는지**(메뉴 경로 + 클릭 단계 + URL)를 함께 적어 artifact 한 장으로 만든다.

결과 페이지 구성 (고정 템플릿 — `scripts/build.mjs`):
머리(티켓·브랜치·PR·날짜·캡처 환경) → **결론 한 문장 제목** → 범례 → 목차 → 바뀐 점 표 →
화면별 카드(경로 · 캡처 · 번호 설명) → 캡처하지 못한 것 → 커밋 목록(접힘)

## 토큰 규율 — 품질은 구조가 지키고, 모델은 판단에만 쓴다

| 하지 않는다 | 대신 |
|---|---|
| 페이지 HTML을 직접 쓴다 | `build.mjs` 템플릿이 만든다. 모델은 `scenes.json`의 짧은 문장만 쓴다 |
| 전체 diff를 읽는다 | `--stat`으로 화면 파일을 고른 뒤 **그 파일의 hunk만** 읽는다 |
| 캡처를 한 장씩 연다 | `shoot.mjs`가 기계적 오류를 텍스트로 거르고, 검수는 **모아보기 `contact.jpg` 한 장**으로 한다. 의심 가는 장면만 따로 연다 |
| 실패하면 전부 다시 찍는다 | `--only <id>`로 그 장면만 다시 찍는다 |
| 스크립트 출력을 통째로 읽는다 | 판정 줄(✓/✗/⚠)만 본다 |

## 0. 준비

```bash
BRANCH=$(git branch --show-current)
BASE=$(git config branch.$BRANCH.base 2>/dev/null || echo main)
TICKET=$(echo "$BRANCH" | grep -oE '[A-Z][A-Z0-9]+-[0-9]+' || echo current)
DIR=.claude/snapshots/$TICKET/view
mkdir -p "$DIR"
grep -qx ".claude/snapshots/" .git/info/exclude || echo ".claude/snapshots/" >> .git/info/exclude   # 커밋하지 않는다
cp <이 스킬 디렉터리>/scripts/shoot.mjs .claude/shoot.mjs   # playwright 를 프로젝트에서 찾도록 프로젝트 안에 둔다. 매번 덮어쓴다
```

- `main`·`base` 브랜치 자체에 있으면 보여줄 변경이 없다. 멈추고 알린다
- Playwright가 없으면 `npm i -D playwright && npx playwright install chromium` (설치 전 사용자에게 확인)
- `$DIR/published.json`이 있으면 **이전에 게시한 artifact가 있다** — 7단계에서 새로 만들지 않고 갱신한다

## 1. 무엇이 바뀌었나 — 사용자 눈에 보이는 변경 목록

```bash
UI='\.(tsx|jsx|vue|svelte|astro|css|scss|sass|less|html|hbs|ejs|jsp)$|/(pages|views|components|templates|layouts|app|routes)/'
git diff --stat "$BASE"...HEAD | grep -E "$UI"
git log --format='%h %s' "$BASE"..HEAD
```

- 플랜 `.claude/plans/<TICKET>.md`가 있으면 목표·슬라이스·`screens`를 먼저 읽는다 — 의도가 거기 있다
- 고른 화면 파일의 hunk만 읽고, **사용자가 보는 변화**로 번역해 목록을 만든다: 새로 생긴 버튼·문구·배지·창, 바뀐 동작(잠김·필수·안내 문구), 사라진 요소
- 화면에 드러나지 않는 변경(타입·리팩터링·API 클라이언트)은 장면을 만들지 않는다
- 변경이 생기는 **조건**(역할, 데이터 상태, 기한 경과 등)을 같이 적어 둔다 — 장면 설계에 필요하다

화면 변경이 하나도 없으면 여기서 멈추고 "화면에 보이는 변경이 없다"고 보고한다.

## 2. 장면을 짠다 — `scenes.json`

형식: `references/scenes-format.md`. 장면 = **한 장의 캡처**. 하나의 URL이 아니라 **하나의 상태**다
(창을 연 상태, 특정 카드까지 스크롤한 상태, 기한이 지난 데이터).

- **`path`는 코드에서 확인한다.** 라우트 정의와 메뉴·탭 구성(사이드바, 탭 목록, 링크)에서 사용자가 그 URL에 닿는 순서를 찾는다. 추측한 메뉴 이름을 쓰지 않는다
- **`url`은 실제로 열리는 데이터로.** 목 데이터·시드에서 조건에 맞는 ID를 찾는다 (예: 통지 기한이 지난 계약)
- **상자는 바뀐 요소에만, 딱 맞게.** 카드 전체가 아니라 새 배지, 영역 전체가 아니라 새 버튼 묶음. 창 전체가 새것이면 창에
- **번호는 페이지 전체에서 이어 매긴다.** 같은 변경이 두 화면에 나오면 같은 번호
- **`shot`으로 맥락을 남기고 군더더기는 자른다.** 창은 `role=dialog`, 머리 부분은 `marks`, 화면 전체 흐름이 중요하면 `viewport`
- **설명(`text`)은 사용자 말로.** 컴포넌트 이름이 아니라 "무엇이 보이고 무엇을 할 수 있게 됐나"와 이유(시안·정책). 1–2문장. 표에는 `short`가 들어간다
- **`title`(페이지 제목)은 결론 한 문장** — "자동 연장 결정을 계약 단위에서 서브 계약 단위로 바꿨습니다"
- 로컬에서 만들 수 없는 상태(권한·데이터 부족)는 장면을 억지로 만들지 말고 **`missed`에 이유와 함께**. 다른 방법으로 확인했으면(단위 테스트 등) 그것도 적는다

## 3. 개발 서버

```bash
curl -s -o /dev/null -w '%{http_code}' "<baseUrl>"
```

- 안 떠 있으면 플랜 정찰 노트·`package.json`의 dev 명령을 **백그라운드로** 띄우고 응답을 기다린다
- 로그인이 필요하면 `browser` 스킬 `references/recipes.md`의 로그인 상태 저장으로 `storage` 파일을 만든다. 비밀번호를 파일·scenes.json에 쓰지 않는다
- **프로덕션 URL로 찍지 않는다.** 로컬이나 스테이징만. 단계에 쓰기 동작(저장·삭제·결제 확정)을 넣지 않는다 — 창을 여는 데서 멈춘다

## 4. 찍는다

```bash
node .claude/shoot.mjs --dir "$DIR"
```

장면마다 `✓`/`✗` 와 실제 경로·URL, 경고가 나온다. 경고별 대처:

| 경고 | 대처 |
|---|---|
| 단계 실패 | 셀렉터를 고친다. 실제 이름은 `browser` 스킬 `check.mjs`의 aria 스냅샷으로 확인 |
| 표시 대상 못 찾음 | 셀렉터 수정, 또는 상태가 안 만들어진 것 (앞 단계·데이터 확인) |
| 대상이 화면 밖 | `shot`을 그 요소로 바꾸거나 `steps`에 `scroll` |
| 로그인 화면으로 이동됨 | `storage` 준비 |

고친 장면만: `node .claude/shoot.mjs --dir "$DIR" --only stop-dialog,past`

**같은 장면을 세 번 고쳐도 안 되면** 그 장면은 `missed`로 옮기고 넘어간다. 붙잡고 있지 않는다.

## 5. 검수 — 한 장으로

`$DIR/contact.jpg`를 **Read로 한 번** 연다. 장면마다 확인:

- 원하는 상태인가 (창이 열렸나, 빈 화면·에러·로딩 스피너가 아닌가)
- 상자가 **바뀐 요소에** 있나 (엉뚱한 첫 번째 매치를 집지 않았나)
- 번호가 설명과 맞나

모아보기에서 판단이 안 서는 장면만 `$DIR/shots/NN-<id>.jpg`를 따로 연다. 틀린 장면은 4단계로 돌아가 `--only`.

## 6. 페이지를 만든다

```bash
node <이 스킬 디렉터리>/scripts/build.mjs --dir "$DIR"
```

마지막 줄이 `publish_files`에 넘길 `files` 배열(JSON)이다. 그대로 쓴다.
캡처가 없거나 표시가 하나도 안 된 장면은 자동으로 "캡처하지 못한 것"으로 간다.

## 7. 게시한다 — claude-artifacts

세션에서 처음 게시하면 `guide`(topic `pages`)를 먼저 읽는다 (서버 규칙).

| 상황 | 호출 |
|---|---|
| `$DIR/published.json` 없음 | `publish_files` — `files`(위 배열), `title`(빌드 출력의 제목), `icon: "screen"` |
| 있음 (재실행) | `get_artifact(slug)` → `list_files(slug)` → `publish_files` — `slug`, `base_version`, `mode: "replace"`(옛 캡처 제거), `read`가 `users`/`org`/`public`이면 `shared_live`도 |

게시 후 `$DIR/published.json`에 `{"slug","url","version"}`을 쓴다 — 다음 실행이 같은 artifact를 갱신한다.

artifact는 **본인에게만 보이는 상태로** 만들어진다. 목표 공유 범위는 **링크가 있는 사용자 허용**(`read: "public"`)이지만, claude-artifacts MCP에는 공유 범위를 바꾸는 도구가 없다 — `shared_live`는 현재 값을 알리는 확인용일 뿐 권한을 바꾸지 않는다. 그래서 공유 설정은 사용자가 claude.ai에서 직접 하고, 이 스킬은 **매번 보고에서 그 한 단계를 안내**한다 (8절).

- 게시 결과(신규) 또는 `get_artifact`(재실행)의 `read` 값을 확인한다
- `read`가 `public`이 아니면 보고에 공유 안내 줄을 넣는다. `public`이면 넣지 않는다
- 브라우저 자동화로 공유 버튼을 누르지 않는다 — 화면 구조에 기대 깨지기 쉽고, 확인 없는 외부 공개가 된다

캡처에 실제 고객 데이터가 찍혔으면 게시 전에 알리고 확인받는다. 이 경우 공유 안내 줄 대신 "고객 데이터가 있어 링크 공개는 권하지 않음"을 적는다.

## 8. 보고

```
화면 변경 페이지: <url>
- 화면 5장 · 표시 10곳 (①–⑩) · 못 찍은 것 2건 (승인 창: 권한 / 연장 배지: 목 데이터 없음)
- 경로 예: 딜 목록 › 딜 상세 › 계약 관리 탭 › [연장 중단 요청] 클릭
- 공유: 지금은 나만 볼 수 있음 → 위 링크를 열고 [공유] › "링크가 있는 사용자" 허용으로 바꿔 주세요 (MCP로는 바꿀 수 없음)
```

`공유:` 줄은 `read`가 `public`이 아닐 때만 쓴다.

PR이 있으면 PR 본문에 링크를 붙일지 묻는다.

## 하지 말 것

| 안티패턴 | 실제 비용 |
|---|---|
| 상자를 카드·페이지 전체에 | 어디가 바뀌었는지 다시 찾아야 한다 — 표시의 의미가 없다 |
| 경로를 추측해서 적기 | 리뷰어가 그대로 따라가다 못 찾는다. 코드의 라우트·메뉴에서 확인한다 |
| 못 찍은 화면을 설명만으로 장면처럼 | 확인하지 않은 것을 확인한 것처럼 보인다. `missed`로 |
| 장면마다 번호를 1부터 | 표와 캡처의 번호가 겹쳐 대응이 깨진다 |
| `scenes.json`·캡처를 커밋 | 바이너리가 쌓인다. 머지 후 `cleanup`이 `.claude/snapshots/<TICKET>/`째 지운다 |
| 단계에 저장·삭제 클릭 | 로컬 데이터라도 상태가 바뀌어 다음 장면이 어긋난다 |

## 참고 파일

- `scripts/shoot.mjs` — 장면 캡처: 단계 실행 · 상자/번호 그리기 · 경로 기록 · 모아보기 (playwright 필요, 프로젝트로 복사해 실행)
- `scripts/build.mjs` — artifact 디렉터리 빌드 (의존성 없음, 제자리에서 실행)
- `references/scenes-format.md` — `scenes.json` 필드·단계·셀렉터·번호 규칙
- `browser` 스킬 — 로그인 상태 저장, aria 스냅샷으로 셀렉터 찾기

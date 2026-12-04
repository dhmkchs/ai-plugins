# scenes.json 형식

`shoot.mjs`가 읽고 `build.mjs`가 페이지로 만든다. 위치: `.claude/snapshots/<TICKET>/view/scenes.json`

```json
{
  "ticket": "A3E-1930",
  "title": "자동 연장 결정을 계약 단위에서 서브 계약 단위로 바꿨습니다",
  "lead": "계약 하나에 한 번 정하던 배너와 창을 걷어내고, 서브 계약마다 확인 · 중단 요청을 하도록 바꿨습니다.",
  "env": "로컬 개발 서버(MSW 목) 캡처",
  "dataNote": "화면 데이터는 전부 목입니다.",
  "pr": "#781",
  "baseUrl": "http://localhost:5173",
  "storage": ".claude/auth.json",
  "viewport": { "width": 1440, "height": 900 },
  "scenes": [
    {
      "id": "stop-dialog",
      "title": "[연장 중단 요청] 창",
      "path": ["딜 목록", "딜 상세", "계약 관리 탭"],
      "url": "/deals/123/contracts",
      "condition": "영업 역할",
      "steps": [
        { "click": "role=button[name=\"연장 중단 요청\"]" },
        { "wait": "role=dialog" }
      ],
      "marks": [
        { "n": 8, "target": "role=dialog", "text": "서브 계약을 골라 계약팀에 중단을 요청합니다. 증빙 파일은 꼭 있어야 합니다.", "short": "서브 계약별 중단 요청, 증빙 필수" }
      ],
      "extra": ["통지 기한이 지난 서브 계약을 고르면 사유도 필수가 됩니다."],
      "shot": "role=dialog"
    }
  ],
  "missed": [
    { "title": "계약팀 [중단 요청 승인] 창", "why": "이 계정이 목 데이터의 검토자 명부에 없어 버튼이 뜨지 않았습니다. 단위 테스트로 확인했습니다." }
  ]
}
```

## 최상위

| 필드 | 필수 | 뜻 |
|---|---|---|
| `title` | ✓ | 페이지 제목 = **결론 한 문장**. "화면 변경 보고서" 같은 이름이 아니라 무엇을 바꿨는지 |
| `lead` | | 제목 아래 2–3문장. 바뀐 개념을 사용자 말로 |
| `baseUrl` | ✓ | 개발 서버 주소. 장면 `url`은 이 기준 상대경로 |
| `env` / `dataNote` | | 머리 메타 줄 · 데이터 주석 (목 데이터·테스트 계정 등) |
| `ticket` / `pr` | | 없으면 브랜치명에서 티켓을 뽑는다 |
| `storage` | | 로그인 상태 파일 (`browser` 스킬 recipes의 로그인 상태 저장) |
| `viewport` / `mobile` / `scale` | | 기본 1440×900, 배율 2 (선명하게). `mobile: true`면 390×844 |
| `pageTitle` | | 브라우저 탭 제목. 기본 `<TICKET> 화면 변경` |
| `missed` | | 찍지 못한 변경 `{title, why}` — 지어내지 않고 여기 적는다 |

## 장면 (`scenes[]`) — 한 장의 캡처

| 필드 | 필수 | 뜻 |
|---|---|---|
| `id` | ✓ | 영문 슬러그. 앵커·파일명 |
| `title` | ✓ | 카드 제목 "화면 — 부분" (예: `계약 관리 조회 — 머리 부분`) |
| `path` | ✓ | **사용자가 메뉴로 그 URL에 닿는 경로**. 코드의 라우트 정의·메뉴 구성에서 확인한다 |
| `url` | ✓ | 시작 URL (상대경로) |
| `steps` | | 그 URL에서 장면 상태를 만드는 동작. 클릭 등은 자동으로 경로 뒤에 이어 붙는다 |
| `condition` | | 이 화면을 보려면 필요한 역할·데이터 조건 |
| `marks` | ✓ | 빨간 상자 `{n, target, text, short?}` |
| `extra` | | 번호 없는 보충 설명 줄 |
| `shot` | | 찍을 영역: `"viewport"`(기본) · `"marks"`(상자들을 감싼 영역) · 셀렉터(그 요소, 예: `role=dialog`) |
| `pad` | | `shot` 영역 여백 px (기본 32) |

화면에 보이는 경로 = `path` + 실제로 성공한 `steps`의 라벨 + 도달 URL. 단계가 중간에 실패하면 거기까지만 나온다.

### steps — 한 객체에 동작 하나

| 동작 | 예 | 경로 라벨(자동) |
|---|---|---|
| `click` | `{ "click": "role=tab[name=\"계약 관리\"]" }` | `[계약 관리] 클릭` |
| `fill` + `value` | `{ "fill": "role=textbox[name=\"검색\"]", "value": "ACME" }` | `검색에 «ACME» 입력` |
| `select` + `value` | `{ "select": "#role", "value": "dev" }` | |
| `check` / `hover` | | |
| `press` | `{ "press": "Escape" }` | |
| `goto` | `{ "goto": "/settings" }` | |
| `scroll` / `wait` | `{ "wait": "role=dialog" }` | 경로에 안 넣는다 |
| `waitUrl` | `{ "waitUrl": "/contracts/\\d+" }` | 경로에 안 넣는다 |

`label`을 주면 자동 라벨 대신 쓴다 (예: `"label": "개발자 역할로 전환"`). `timeout` 기본 8000ms.

### 셀렉터

Playwright 셀렉터 문자열. **`role=` 우선** — 화면 문구로 찾으니 경로 라벨도 자연스럽게 나온다.

- `role=button[name="자동 연장 확인"]`, `role=dialog`, `role=tab[name="계약 관리"]`
- `text=연장 이력`
- CSS (`[data-testid=sub-badge]`, `.alert`) — 위 둘로 못 집을 때만

여러 개가 맞으면 **첫 번째**를 쓴다. 두 번째 이후를 집으려면 `>> nth=1`.

### 번호

- **페이지 전체에서 이어지는 번호**(①②③…). 장면마다 1부터 다시 세지 않는다
- **같은 변경이 여러 화면에 나오면 같은 번호**를 쓴다 (예: 딜 목록과 계약 관리 탭의 같은 아이콘 = 둘 다 ①)
- 한 장면에서 같은 `n`을 여러 상자에 주면 번호표는 첫 상자에만 붙는다

# 📅 약속 맞추기 (meet-sync)

클라이언트와 **서로 되는 시간을 서버(구글 시트)에 저장해 맞추는** 웹앱입니다.
봄님이 되는 시간을 골라 링크를 보내면, 클라이언트는 **로그인 없이** 링크를 열어 되는 시간을 골라 저장하고, 그 응답이 봄님 화면에 모여 겹치는 시간이 추천됩니다.

- **라이브 주소(배포 후)**: https://bom636365-458.github.io/meet-sync/
- **구글 시트(서버 저장소)**: [클라이언트 약속 시간 조율](https://docs.google.com/spreadsheets/d/1w5dlOLHp_yXx-oHj0HdhW8Px3QwpHx05_W9AIkzSoQ0/edit) (`bom636365@gmail.com` 드라이브)
- **파일**:
  - `apps/meet-sync/index.html` — 앱 전체(단일 HTML, CSS·JS 포함)
  - `work/meet-sync/Code.gs` — 구글 Apps Script 백엔드 (시트에 붙여넣는 코드)
  - `work/meet-sync/tests/` — `test_code_gs.py`(Code.gs 단위 테스트), `mock_server.py` + `pro_redesign_test.py`(주간 타임블록·팔레트·대비·스크린샷 검증), `grid_colors_test.py`(data-slot 정렬·초록/빨강 색·이름/메모 입력칸·문구·인라인 SVG 아이콘·라이브 chromium+webkit 검증), `test_e2e.py`(구 UI 기준 E2E), `headers.json`
  - `work/meet-sync/shots/` — 검증 스크린샷
  - `work/meet-sync/push.sh` — GitHub Pages 배포 스크립트

---

## 1. 봄님이 한 번만 해 주실 것 (2가지)

### ① 구글 시트에 Code.gs 붙여넣고 웹앱 배포 (약 1분)

1. [「클라이언트 약속 시간 조율」 시트](https://docs.google.com/spreadsheets/d/1w5dlOLHp_yXx-oHj0HdhW8Px3QwpHx05_W9AIkzSoQ0/edit)를 엽니다.
2. 메뉴 **확장 프로그램 → Apps Script**.
3. 편집기에 처음 있던 코드를 모두 지우고, 피클이 보내 드린 **`Code.gs` 내용을 전부 붙여넣고 저장(💾)**.
4. **배포 → 새 배포 → 웹앱**
   - 설명: `meet-sync` (아무거나)
   - 실행 계정: **나**
   - 액세스 권한: **모든 사용자** ← 꼭! (클라이언트가 로그인 없이 저장하려면 필요)
5. **배포** → 권한 승인(내 계정 허용) → 나온 **웹앱 URL**(`https://script.google.com/macros/s/…/exec`)을 복사.

> 주소가 `…/exec`로 끝나야 합니다. `…/edit`(편집기 주소)가 아닙니다.
> 코드를 고친 뒤에는 **배포 → 배포 관리 → ✏️ 수정 → 새 버전**으로 다시 배포해야 반영됩니다. (URL은 그대로)

### ② GitHub에 `meet-sync` 공개 저장소 만들기

GitHub `bom636365-458` 계정에 **공개(Public)** 저장소 **`meet-sync`**를 하나 만듭니다(README 없이 빈 저장소).
그다음 피클에게 "만들었어"라고 알려 주시면 `work/meet-sync/push.sh`로 올려 드리고 라이브를 확인합니다.

---

## 2. 앱 연결 (한 번)

1. https://bom636365-458.github.io/meet-sync/ 를 엽니다. (아이폰 사파리 권장)
   - 또는 `https://bom636365-458.github.io/meet-sync/?api=<웹앱 주소 URL 인코딩>` 링크로 열면 붙여넣기 없이 바로 저장·연결되고 주소창의 파라미터는 지워집니다(주최자 화면용 1회 연결 링크).
2. 첫 화면 **「처음 한 번만 연결하면 돼요」** 3단계 카드에서 ①에서 복사한 웹앱 주소를 붙여넣고 **연결 확인**.
3. 상단 배지가 **● 서버 연결됨**으로 바뀌면 준비 끝! (이 브라우저에 주소가 기억됩니다)

> 연결 전에 화면이 궁금하면 **「연결 전에 미리보기로 둘러보기」**.
> 미리보기는 상단에 **미리보기(저장 안 됨)** 배지가 항상 떠 있고, 실제 서버·시트에는 저장되지 않습니다.

---

## 3. 쓰는 방법

> 색상: 딥 슬레이트 네이비(`#1E293B`, hover `#0F172A`) + 아이스 슬레이트 블루(`#EFF3F8` / `#1B365D`) + 모노크롬 그레이(`#F7F8FA`·`#FFFFFF`·`#E5E7EB`·`#111827`·`#6B7280`) + 뮤트 레드(`#B91C1C`). 초록/청록 계열 없음.
> 날짜·시간 데이터 형식은 그대로입니다: `dates: ["YYYY-MM-DD"]`, `slots: ["YYYY-MM-DD HH:MM"]` (dates는 slots에서 파생).

### 주최자(봄님) 화면 — 기본 주소

- **＋ 새 약속**: 제목 · 소요 시간(30/60/90/120분) · 안내 메모 → **주간 타임블록 시간표**(가로 월~일 7일 · 세로 오전 9시~오후 7시 타임(30분 단위는 19:30까지), 1시간/30분 단위, `‹ 이전 주 / 다음 주 ›`로 오늘부터 3주 이동)에서 되는 칸을 **눌러서** 선택. 마우스로 **끌어서 여러 칸 칠하기**, 휴대폰은 `끌어서 칠하기`를 켜고 문지르기, 날짜 머리글을 누르면 그날 전체 켜기/끄기, `이번 주 평일 전체`·`다음 주 전체`·`선택 지우기` 버튼 → **약속방 만들기**.
- 방을 만들면 **클라이언트에게 보낼 링크**가 생깁니다 → **링크 복사** → 카톡으로 전송(복사되면 버튼이 잠깐 체크 아이콘 + `복사했어요`로 바뀝니다).
- 방을 열면 목록에서 미리 받아 둔 방 정보(제목·클라이언트 링크·주간 시간표)로 **즉시(0.1초 안에)** 화면을 그리고, 응답 같은 최신 정보는 뒤에서 `getRoom`으로 조용히 확인합니다. 확인 중에는 `최신 정보 확인 중…` 작은 배지만 돌고, 확인에 실패하면 미리 그린 내용은 그대로 둔 채 `최신 정보를 확인하지 못했어요 · 다시 시도` 줄만 띄웁니다.
- 모든 서버 요청(fetch POST 시도 + JSONP GET 대체 시도)에는 **각각 12초의 하드 데드라인**이 걸립니다(타이머가 프로미스를 직접 끝냄). 어느 요청도 영원히 기다리지 않으며, 둘 다 실패하면 오류 안내 + `다시 시도` 버튼이 뜹니다.
- 클라이언트가 저장하면 방 화면에 바로 모입니다(15초마다 자동 새로고침, `새로고침` 버튼도 있음):
  - **겹치는 시간**: 응답이 많은 순서로 추천, `이 시간으로 확정` 버튼.
  - **주간 시간표**: 같은 주간 타임블록 격자에 상태를 색으로 구분 — 열림(0명) 차분한 세이지 그린(`#DDEEE3`/테두리 `#8FB99D`) · 응답 있음 로즈/테라코타(1명 `#E9B3AE` / 과반 `#D68881` / 전원·최다 `#C4655E`) · 확정은 네이비(`#1E293B`) 굵은 테두리 · 열지 않은 칸은 연회색(`#F4F5F7`). 범례: 열림 (0명) / 응답 있음 / 확정 / 안 열음.
  - **응답한 사람**: 이름 · 메모 · 제출 시각 · 고른 시간(연락처는 받지 않으므로 빈 줄은 숨김).
- **이 시간으로 확정** → 확정 배너 → **확정 안내 문구 복사**(카톡에 붙여넣어 전송), `확정 취소`로 다시 받기 가능.
- **응답 그만 받기**(닫기) / **다시 응답 받기** / **방 삭제**(인라인 확인 후 삭제).
- **홈 목록 카드의 휴지통 버튼**: 카드 오른쪽 위 휴지통을 누르면 확인 모달(제목·방 ID·만든 날·응답 N명 경고)이 뜨고, [삭제]를 누르면 `deleteRoom` 후 목록에서 바로 사라지고 `삭제했어요` 토스트가 뜹니다. 같은 제목의 방이 여러 개일 때 방 ID·만든 날로 구분합니다(휴지통을 눌러도 상세 화면은 열리지 않아요).

### 클라이언트 화면 — `?room=ROOM_ID&api=…` 링크

- 로그인·설치 없이 링크만 열면 바로 **되는 시간**을 고르는 화면.
- 주최자가 연 시간만 **주간 타임블록 격자**로 보입니다(가능한 칸 = 초록 면 + 그린 테두리 + 점, 열지 않은 칸 = 아주 연한 회색, 누른 칸 = 차분한 로즈 레드 + 흰 체크). 여러 주에 걸쳐 있으면 `‹ ›`로 주를 넘겨요. 되는 시간을 모두 누르면 → 이름(필수) · 메모(선택) → **되는 시간 저장하기**. (연락처/이메일 칸은 없고, `submitResponse`에는 `clientContact: ''`를 보내 Code.gs와 호환됩니다.)
- 저장하면 **"잘 전달됐어요"** 화면. 다시 열면 지난 선택을 불러오며, **같은 이름으로 다시 저장하면 앞 선택이 바뀝니다**.
- 상단에는 **"미팅 일정 예약"** 배지(달력 체크 아이콘)가 표시됩니다. 소요 시간·되는 날 칩, 카드 헤더, 이름·메모 라벨, 저장 버튼에도 인라인 SVG 아이콘이 들어갑니다.
- 이미 확정된 약속이면 확정 시간만 보여 줍니다.

---

## 4. 서버 API (Code.gs)

- POST `<웹앱 URL>` · `Content-Type: text/plain;charset=utf-8` · body `{"action":"…","data":{…}}` (CORS 프리플라이트 없음)
- GET `<웹앱 URL>?action=…&data=<JSON>` (읽기 확인용, `&callback=cb` 붙이면 JSONP — 앱은 POST가 막히면 이 경로로 자동 재시도)
- 응답: `{ok:true, …}` 또는 `{ok:false, error:"한국어 설명", code:"…"}`

| action | 하는 일 |
| --- | --- |
| `ping` | 연결 확인 (version·roomCount·responseCount) |
| `listRooms` | 삭제되지 않은 약속방 목록 + 응답 수·최근 응답 시각·확정 시간 |
| `getRoom` | `{roomId}` → 방 정보 + `responses` 배열 |
| `createRoom` | 새 방 (`title`, `hostName`, `durationMin`, `note`, `dates[]`, `slots[]`) → `roomId` |
| `updateRoom` | 제목·메모·소요시간·날짜·시간 수정, `status: open/closed` (확정된 방에 `open` → 확정 취소) |
| `submitResponse` | 클라이언트 응답 저장 (`roomId`, `clientName`, `clientContact`, `selectedSlots[]`, `memo`) — 같은 이름이면 그 응답을 고침 |
| `confirmSlot` | 최종 확정 (`roomId`, `confirmedSlot`) → `status:'confirmed'` |
| `deleteRoom` | `status:'deleted'` (목록·조회에서 숨김, 행은 남음) |

- 쓰기 액션은 `LockService.getScriptLock().tryLock(15000)`으로 잠그고 처리합니다(못 잡으면 `busy`).
- 시트 탭 2개: **약속방** (`roomId, title, hostName, durationMin, note, dates, slots, status, createdAt, updatedAt, confirmedSlot, confirmedAt`) / **응답** (`responseId, roomId, clientName, clientContact, selectedSlots, memo, createdAt, updatedAt`). `dates`·`slots`·`selectedSlots`는 JSON 배열 문자열. 탭·헤더가 없으면 `ensureSheets_()`가 자동 생성합니다.
- 아이폰 구글 시트 다크모드에서 글자가 안 보이는 문제를 피하러 **배경색·글자색은 지정하지 않았고**, 1행 헤더 고정만 했습니다.

> ⚠️ **보안**: 배포를 `모든 사용자`로 하면 웹앱 URL을 아는 사람은 누구나 이 시트의 약속방을 읽고 쓸 수 있습니다.
> 클라이언트 링크에는 이 주소가 들어 있으니, 링크는 해당 클라이언트에게만 보내고 웹앱 주소를 공개 게시판·SNS에 올리지 마세요.

---

## 5. 검증

```bash
# 1) Code.gs 단위 테스트 (가짜 SpreadsheetApp·LockService로 실제 Code.gs 실행)
LD_LIBRARY_PATH=/workspace/.libs:/workspace/.tmp/root/usr/lib/x86_64-linux-gnu \
    python3 work/meet-sync/tests/test_code_gs.py
# → 94/94 passed

# 2) 브라우저 E2E (실제 index.html + HTTP 가짜 서버, 390×844 / 320×640 / 1280×800)
LD_LIBRARY_PATH=/workspace/.libs:/workspace/.tmp/root/usr/lib/x86_64-linux-gnu \
    python3 work/meet-sync/tests/test_e2e.py
# → 141/141 passed · 콘솔/페이지 오류 0 · alert/confirm 0회

# 3) 방 상세 무한 로딩 회귀 테스트 (mock: getRoom이 영원히 멈추는 상황)
LD_LIBRARY_PATH=/workspace/.libs:/workspace/.tmp/root/usr/lib/x86_64-linux-gnu \
    python3 work/meet-sync/tests/detail_timeout_test.py
# → 21/21 passed · 즉시 렌더 / 12초+12초 뒤 안내 + 다시 시도 / JSONP 복구 / 오류 카드

# 4) 라이브 검증 — 홈 → M-CAR(rgd24z5a) → 상세 (chromium, webkit)
LD_LIBRARY_PATH=/workspace/.libs:/workspace/.tmp/root/usr/lib/x86_64-linux-gnu \
    python3 work/meet-sync/tests/mcar_live_fix_test.py chromium
# → 스크린샷 work/meet-sync/shots/50-mcar-detail-fixed-390.png

# 5) 칸 정렬(data-slot)·초록/빨강 UI·주최자 시간표 색·입력칸(이름+메모)·문구·인라인 SVG 아이콘 — mock + 실제 라이브 chromium·webkit
.tmp/run_webkit.sh python3 work/meet-sync/tests/grid_colors_test.py
# → 128/128 passed · 스크린샷 60~63, 70~72
```

E2E가 확인하는 것: 첫 연결(잘못된 주소 오류 포함) → 새 약속(달력·클릭·마우스 드래그·30분 전환·전체/지우기) → 서버 저장 →
클라이언트 1(검증·저장·재저장 수정) → 클라이언트 2 → 주최자 새로고침 후 결과(추천 순위·이름 칩·응답자) → 확정·카톡 문구 →
새로고침 유지 → 확정 취소·닫기·다시 열기·재확정 → 두 번째 방 삭제(인라인 확인) → 320px 가로 넘침 0 →
1280px 화면 → 미리보기(저장 안 됨 배지) → 오류 화면 → POST 차단 시 JSONP 대체 경로.

## 6. 배포

```bash
bash work/meet-sync/push.sh        # bom636365-458/meet-sync (공개 저장소가 이미 있어야 함)
```

`apps/meet-sync/index.html` · `Code.gs` · `README.md`를 `main`·`gh-pages` 브랜치로 올리고
`https://bom636365-458.github.io/meet-sync/`가 HTTP 200 + 같은 sha256으로 뜨는지 확인합니다.

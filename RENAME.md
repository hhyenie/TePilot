# TePilot 저장소 이름 변경·이전 계획

작성: 2026-12-24 (2026-12-25 `8b05173` 기준 점검 반영). 며칠 뒤 실행 예정. 아직 아무것도 바꾸지 않은 상태의 계획이다.

## 결정 사항

- 기존 저장소 이름을 직접 바꾸지 않는다. 새 저장소를 만들어 옮기고, 옛 저장소는 이동 안내만 남긴 채 서서히 종료한다.
- 이유: 저장소 이름을 바꾸면 배포 주소(`hhyenie.github.io/TePilot/`)가 바뀌고 옛 주소는 리다이렉트되지 않아, 텔레그램 봇 링크와 홈 화면 앱 두 개가 한꺼번에 깨진다.

## 사전 준비 (이름 정하기 전에 할 수 있는 것)

1. HTML 쪽 경로 상수화
   - `viewer.html`의 설치 안내·사용설명서 링크(`github.com/hhyenie/TePilot/blob/main/...`)를 한 곳의 상수에서 만들게 한다. (메뉴 432·433행 + 설정/안내 영역 551행, 총 3곳)
   - `index.html` 설정의 설치 안내 링크(131행)도 같은 상수를 쓴다.
   - 상대 경로 링크(운전 시작, viewer 이동)는 그대로 둔다. 저장소가 바뀌어도 동작한다.
2. Apps Script 쪽 경로 속성 분리
   - 봇이 경로 링크를 만들 때 쓰는 뷰어 기본 주소를 스크립트 속성(`VIEWER_BASE_URL`)으로 뺀다. 이름 변경 시 속성 값만 고치면 된다.
   - `INSTALL.md`의 AI 프롬프트에는 `VIEWER_BASE_URL` 안내가 이미 반영돼 있다(143행). 실제 Apps Script 코드 쪽만 확인하면 된다.
3. 문서·코드 속 주소 및 이름 목록 파악
   - 하드코딩된 GitHub / Pages 주소:
     - `README.md`: 9행(`hhyenie.github.io/TePilot/viewer.html`), 20행(`hhyenie.github.io/TePilot/`)
     - `INSTALL.md`: 143행(`VIEWER_BASE_URL` 예시), 179행(운전 시작 주소), 180행(운행기록 주소)
     - `index.html`: 131행(`github.com/hhyenie/TePilot/blob/main/INSTALL.md`)
     - `viewer.html`: 432행(`INSTALL.md`), 433행(`MANUAL.md`), 551행(`INSTALL.md`)
     - `MANUAL.md`: 현재 하드코딩된 GitHub/Pages 주소 없음(0건)
   - 호스트 검증 코드(동일 `hhyenie.github.io` 호스트면 변경 불필요):
     - `index.html`: 2661행(`u.hostname === 'hhyenie.github.io'`)
     - `viewer.html`: 7460행(`u.hostname === 'hhyenie.github.io'`)
   - 앱·브랜드 이름까지 함께 바꿀 경우 검토할 항목(동작에는 영향 없음):
     - `<title>`: `index.html`, `start.html`, `start2.html`, `start3d.html`
     - 매니페스트 설명: `start.webmanifest`, `viewer.webmanifest`
     - 네이버 지도 `appname=TePilot`: `start-core.js`(35·36행), `start3d.html`(177·178행)
     - 구글 시트 파일명 규칙 `TePilot-History-연도-v1` 유지 여부 결정(`INSTALL.md`)

## 실행 순서 (새 이름 확정 후)

1. 새 저장소 생성, 현재 파일 전체 복사, GitHub Pages 활성화.
2. 새 주소에서 두 앱이 뜨는지, 샘플 일정이 보이는지 확인.
3. 상수·문서 속 주소를 새 저장소 주소로 교체해 새 저장소에 푸시.
4. Apps Script 스크립트 속성(`VIEWER_BASE_URL`)을 새 주소로 교체하고 재배포. 봇 링크가 새 주소로 오는지 확인.
5. 옛 저장소에는 이동 안내 페이지(새 주소 링크 + 자동 이동)만 남긴다.
   - GitHub Pages는 경로별 파일로 열리므로 `index.html`뿐 아니라 **`viewer.html`**(필요하면 `start.html`도) 각각 리다이렉트 페이지를 둔다.
   - 자동 이동(`location.replace`) 시 **`location.search`와 `location.hash`를 그대로 이어 붙여 넘긴다** (기존 텔레그램 봇 링크의 `api`·`k`·날짜 파라미터 유지).
6. 폰에서 홈 화면 앱 두 개를 지우고 새 주소에서 다시 추가. 설정은 복사 링크로 옮긴다.
7. 며칠 지켜본 뒤 옛 저장소 종료(보관 또는 삭제)를 결정한다.

## 주의

- 홈 화면 앱은 옛 주소를 가리키므로 재설치가 필요하다. 설정(주소·키)은 경로가 바뀌면 새로 입력해야 하며, 설정 복사 링크로 옮기는 게 가장 쉽다.
- 옛 저장소를 바로 지우면 옛 봇 링크가 전부 깨진다. 이동 안내를 남긴 채 서서히 종료한다.
- 공개 샘플 일정 등 개인 요소 제거 상태는 복사본에도 그대로 유지되는지 확인한다.

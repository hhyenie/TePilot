# TePilot 2D / 3D 뷰어 분리 계획

작성일: 2026-12-25 (기준: `viewer.html` `Version 382`)

## 목적
- 현재 `viewer.html` 한 파일 안에 2D(Leaflet)와 3D(MapLibre, `iframe` 내장)가 함께 들어 있어 발생하는 문제 해결:
  - 3D 재생바·게이지·구간 칩이 `postMessage`를 거쳐 갱신되면서 2D보다 버벅임
  - 2D·3D 변수명(`state`, `$`, `map`)과 CSS가 겹쳐 수정 시 상호 영향 및 디버깅 부담 증가
  - 약 7,600줄 단일 파일 구조로 인한 유지보수 비용 증가

## 목표 파일 구조
| 파일 | 역할 |
| --- | --- |
| `viewer.html` | **2D 전용 뷰어** (기존 텔레그램·캘린더·`start.html` 링크 호환을 위해 파일명 유지) |
| `viewer3d.html` | **3D 전용 뷰어** (`iframe` 제거, 자기 페이지에서 MapLibre + 재생바·게이지 직접 60fps 구동) |
| `common.css` | 바텀시트, 배터리·FSD·TPMS 게이지, 재생바, 구간 칩, 로딩 오버레이, 상단 메뉴 공통 스타일 |
| `common.js` | Apps Script 데이터 로딩·파싱, URL 파라미터 처리, `sessionStorage` 캐시 공유, 게이지·배터리·FSD·TPMS·구간 칩·바텀시트 공통 로직 |

> 참고: 기존 `index.html`, `start.html`, `start2.html`, `start3d.html`과 Apps Script 링크는 그대로 유지.

## 핵심 설계 원칙
1. **기존 링크 100% 호환**
   - `viewer.html` URL은 그대로 2D 기본 진입점으로 유지한다.
   - `viewer.html?mode=3d&...`처럼 3D로 들어오면 쿼리·해시를 그대로 붙여 `viewer3d.html`로 즉시 이동시킨다.
2. **`sessionStorage`로 전환 속도 확보**
   - 데이터 로딩 직후 주행 배열·조회 조건·선택 구간·현재 재생 위치(`p`)·배터리 표시 단위(`%`/`kWh`) 등을 `sessionStorage`에 저장한다.
   - 2D ↔ 3D 탭 클릭 시 `location.replace()`로 이동하고, 새 페이지가 같은 키의 캐시를 먼저 읽어 API 재호출 없이 바로 그린다(캐시가 없거나 새로고침된 경우에만 Apps Script 재호출).
3. **2D / 3D 탭 이동 및 메모리 자동 해제**
   - 페이지 전환 시 브라우저가 기존 문서를 닫으면서 MapLibre WebGL 컨텍스트와 Leaflet 메모리를 자동으로 완전히 해제한다.
4. **모드별 차이 유지**
   - 2D 모드: 재생바 파란색(`#3e6ae1`), Leaflet 경로선, 기존 2D 영상 저장 로직 유지
   - 3D 모드: 재생바 빨간색(`#ef4444`), MapLibre 3D 틸트·지형·경로선, `postMessage` 없이 직접 60fps 갱신
   - 재생바 손잡이: 2D·3D 공통 테슬라식 빨간 화살표 SVG (`#ef4444`, `drop-shadow` 없음)

## 진행 순서
1. **기준 백업**
   - 분리 직전 `viewer.html` 커밋 해시 기록(또는 git tag 생성)해 언제든 롤백 가능하게 둔다.
2. **공통 자산 분리 (`common.css`, `common.js`)**
   - CSS 중 2D/3D 공통 UI 스타일을 `common.css`로 추출
   - 데이터 로딩(`loadData`), URL 파싱, `sessionStorage` 캐시 헬퍼, 게이지(`renderBatt`, `updateBattLive`, `renderFsdGauge`, `renderTpms`), 칩(`#chips2d`), 바텀시트 드래그 로직을 `common.js`로 추출
3. **`viewer.html` 경량화 (2D 전용)**
   - 3D `iframe`·`EMBED`·`postMessage` 브리지 제거
   - `2D` 탭은 현재 페이지 유지, `3D` 탭은 상태 저장 후 `viewer3d.html`로 이동
   - `mode=3d` 쿼리 수신 시 `viewer3d.html`로 리다이렉트
4. **`viewer3d.html` 신설 (3D 전용)**
   - 기존 `EMBED` 내부 MapLibre 코드를 최상위 페이지로 승격(`embedPostState`, `window.parent.postMessage` 제거)
   - `drawML()` 루프 안에서 재생바·배터리·FSD·TPMS·구간 칩을 직접 60fps 호출
   - `2D` 탭은 상태 저장 후 `viewer.html`로 이동
5. **영상 저장·캐시·링크 점검**
   - 2D·3D 각각 영상 저장 중 게이지·칩 고정 동작 확인
   - 단일 경로 / 복수 경로(22건 등)에서 2D↔3D 왕복 전환 시 선택 구간·재생 위치·`%`/`kWh` 유지 확인
   - `?v=` 캐시 무효화 쿼리 적용 및 실기기(안드로이드) 확인
6. **배포 및 정리**
   - `RENAME.md` 저장소 이전 계획과 순서 조율(분리 완료 후 이전하거나, 이전 직후 분리 진행)
   - `INSTALL.md`·`MANUAL.md`에 파일 목록(`viewer3d.html`, `common.js`, `common.css`) 반영

## 주의 사항
- **Apps Script 수정 불필요**: `viewer.html` 파일명과 쿼리 파라미터 규격을 유지하므로 텔레그램·캘린더에 이미 발송된 기존 링크는 그대로 동작한다.
- **`sessionStorage` 용량 제한**: 브라우저당 약 5MB 한도이므로 장기간(예: 1년치 전체) 조회 시에는 캐시 저장을 건너뛰거나 압축하고, 초과 에러(`QuotaExceededError`)는 조용히 무시해 API 재호출로 폴백한다.
- **단계적 전환**: 한 번에 기존 `viewer.html`을 덮어쓰지 않고, 먼저 `viewer3d.html`을 별도 추가해 검증한 뒤 `viewer.html`에서 `iframe`을 제거한다.

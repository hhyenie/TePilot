# TePilot

테슬라 운행 기록을 지도 위에서 다시 보고, 출발을 텔레그램으로 알리는 폰 웹앱 두 개입니다.
빌드 과정 없이 GitHub Pages에서 그대로 동작합니다.

- **운전 시작** — 탭 한 번으로 텔레그램에 출발 메시지를 보내고 내비 앱을 엽니다.
- **운행기록** — 운행 경로를 2D/3D 지도로 재생하고 MP4 영상으로 저장합니다.

👉 먼저 구경하기: [샘플 일정으로 운행기록 열어보기](https://hhyenie.github.io/TePilot/viewer.html)
(2026-10-30~11-01 남해 여행 20구간 샘플이 바로 재생됩니다)

👉 내 기록으로 쓰기: [설치 안내](INSTALL.md)
(테파일럿 앱이 만든 Google Sheet + 본인 Apps Script + 텔레그램 봇 연결 순서)

👉 사용법: [사용설명서](MANUAL.md)
(운전 시작·운행기록 조작법)

## 운전 시작

루트 주소(<https://hhyenie.github.io/TePilot/>)를 폰 홈 화면에 추가해 쓰는 화면입니다.

- 측면·탑뷰 두 장면 중 하나가 랜덤으로 뜨고, 좌우 스와이프로 바꿀 수 있습니다.
- 탭하면 텔레그램으로 위치 포함 출발 메시지를 보내고, 전송이 끝나면 내비 앱을 엽니다.
- 설정에서 메시지 전송·내비 열기를 각각 끌 수 있습니다. 꺼진 동작은 화면 위 빨간 글자로 표시됩니다.

## 운행기록

텔레그램 알림 링크나 홈 화면 아이콘으로 여는 화면입니다.

- 상단 탭으로 **2D 지도 / 3D 지도**를 오가며 경로를 재생합니다. 지나온 경로만 그려지고,
  중간 기점마다 라벨이 나타납니다.
- 하단 패널을 쓸어올리면 구간별 거리·시간과 **FSD 사용률, 배터리 잔량·충전,
  타이어 공기압** 현황을 볼 수 있습니다.
- 구간 칩을 눌러 특정 구간만 재생할 수 있고, 재생 속도와 주행 줌·경로 줌·차 크기를 조절할 수 있습니다.
- **MP4 저장**: 2D/3D 모두 1920×1080 영상으로 저장됩니다 (Chrome/Edge 권장).

## 개인정보

- 운행 데이터는 각자 본인의 Google Sheet와 Apps Script에서만 오갑니다. 이 저장소에는
  실제 주소·키·토큰이 들어 있지 않습니다.
- 샘플 일정은 집 출발·도착 구간을 빼고 지번 주소를 지운 공개용 데이터입니다.
- 링크에 포함된 접근 키(`k`)는 링크를 받은 사람에게 그대로 보이니, 공유에 주의하세요.

## 라이선스

[MIT](LICENSE) © 2026 hhyenie

---

## 기술 세부

### 운행기록 URL 파라미터

- `?api=<Apps Script /exec 주소>` — 운행 기록 JSONP 엔드포인트
  (https://script.google.com 만 허용, 주소만 브라우저에 저장)
- `?id=<운행 id>` 또는 `?day=YYYY-MM-DD` 또는 `?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `?k=<접근 키>` — Apps Script 쪽에서 검사하는 키 (저장하지 않음)
- `?mode=3d` — 3D 지도로 시작 (기본은 2D)
- 파라미터가 없으면 샘플 일정이 표시됩니다.

Apps Script 응답 형식과 배포 방법은 [설치 안내](INSTALL.md)의 AI 에이전트 프롬프트에
명세로 들어 있습니다.

### 파일 불러오기

운행기록은 엑셀/CSV 파일도 직접 불러올 수 있습니다.

1. Google 스프레드시트에서 **파일 → 다운로드 → Microsoft Excel(.xlsx)** 로 내려받습니다.
   (CSV도 가능, 탭이 여러 개면 모두 합쳐서 읽습니다)
2. 파일을 끌어다 놓거나 선택합니다.
   `출발시각 · 도착시각 · 출발지 · 도착지 · 거리(km) · 경로` 열을 이름으로 자동 인식하고,
   `경로` 열은 Google 인코딩 폴리라인 문자열이어야 합니다.
3. 시트 행 복사·붙여넣기, `.csv`/`.tsv`/`.txt` 업로드도 됩니다.
   불러온 파일은 브라우저 안에서만 처리되며 서버로 전송되지 않습니다.

### MP4 저장과 브라우저 지원

- Chrome / Edge: WebCodecs(H.264) + mp4-muxer로 프레임 단위 렌더링해
  1920×1080 · 30fps MP4를 만듭니다. 재생 화면과 같은 프레이밍으로 저장됩니다.
- WebCodecs가 없는 브라우저에서는 실시간 녹화로 대체되며, MP4를 지원하지 않으면
  WebM으로 저장되고 안내가 표시됩니다.
- 엑셀 파싱(SheetJS)과 MP4 muxer는 필요할 때만 CDN(jsDelivr)에서 불러옵니다.
- 지도는 **MapLibre GL JS** + **OpenFreeMap** 벡터 타일(API 키 없음)을 쓰고,
  3D 지형은 Mapterhorn DEM을 사용합니다. 불러오지 못하면 Esri 래스터 타일로 자동 대체됩니다.
  바탕 데이터가 OpenStreetMap 기반이라 한국 소규모 건물·상호 이름 수는
  네이버/카카오 지도보다 적을 수 있습니다.

### 출처

- 지도 엔진: [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause)
- 지도 타일/스타일: [OpenFreeMap](https://openfreemap.org) ©
  [OpenMapTiles](https://www.openmaptiles.org) · 데이터 ©
  [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- 3D 지형 DEM: © [Mapterhorn](https://mapterhorn.com/attribution)
- 대체 지도(폴백): Esri World Street Map + World Hillshade
  © Esri, HERE, Garmin, © OpenStreetMap contributors
- 차량 이미지: Tesla Model Y 3D 모델 by
  [tonielpro520](https://sketchfab.com/tonielpro520) (CC Attribution)을
  방향별 스프라이트로 렌더링해 포함했습니다.
- 엑셀 파싱: [SheetJS](https://sheetjs.com) (Apache-2.0),
  MP4 muxer: [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (MIT)

# 루프런(LOOPRUN) 포트폴리오 어필 포인트 & 면접 대비 공부 가이드

이 문서는 **루프런(LOOPRUN)** 프로젝트를 이력서/포트폴리오에 제출하고 기술 면접에서 자신 있게 설명하기 위해 정리한 핵심 가이드입니다.

---

## 1. 이 프로젝트의 5가지 강력한 어필 포인트 (면접관이 좋아하는 이유)

1. **단순 CRUD가 아닌 "실시간 공간 연산(Geospatial) + 인터랙티브 WebGL 지도" 프로젝트**
   - 브라우저 클라이언트에서 GPS 좌표를 수집해 **폐곡선 판별 → 자기교차 제거(`unkink-polygon`) → 면적 계산(`area`) → 다각형 차집합 잘라먹기(`difference`)**까지 직접 구현했습니다.
2. **기획적 문제 발견 → 데이터 구조 피벗 경험 (스토리텔링 최강)**
   - *"처음엔 150m 육각형 격자로 만들었으나, 러닝 크루가 줄지어 뛸 때 맨 뒤 사람이 1초 늦게 밟아 땅을 뺏는 엣지 케이스를 발견하고 폴리곤 도형 점령 + 주간 20인 리그로 피벗했다"* — 실무 개발자처럼 **사용자 시나리오에서 기술적/기획적 한계를 스스로 검증하고 구조를 바꾼 경험**은 면접에서 엄청난 가산점입니다.
3. **웹 코드베이스 1개로 모바일 웹 + Android 네이티브 APK + 자동 CI/CD까지 완성**
   - React + Vite + Capacitor 9 + GitHub Actions(`.github/workflows/build-android.yml`)로 푸시 한 번에 웹(Vercel)과 안드로이드 설치 파일(`.apk`)이 동시에 빌드·배포됩니다.
4. **현실 세계 GPS/모바일 환경의 엣지 케이스 해결 경험**
   - 실내 GPS 타임아웃 2단계 폴백, 오차 `55m` 초과 GPS 튐 좌표 필터링, `5.5~19.5 km/h` 러닝 전용 안티치트, 신호등 자동 일시정지, `Wake Lock` 화면 꺼짐 방지, `safe-area-inset` 노치 대응까지 실제 야외 사용성을 고려했습니다.
5. **0원 서버리스 아키텍처 & 보안(RLS) 설계**
   - Supabase Auth(카카오/구글), Realtime Presence(실시간 러너 위치), PostgreSQL Row Level Security(RLS)를 활용해 서버 운영비 0원으로 멀티플레이어 동기화를 구현했습니다.

---

## 2. 면접관이 100% 물어볼 핵심 질문 8가지 & 꼭 알아야 할 개념

### Q1. "지도 위에 영토를 어떻게 그리고, 남의 영토를 어떻게 잘라먹나요?"
* **알아야 할 개념**: **GeoJSON (`Polygon`, `MultiPolygon`, `LineString`)**, **Turf.js 공간 연산**
* **핵심 설명**:
  - GPS 경로 배열(`[{lat, lng}]`)의 첫 점과 끝 점을 이어 닫힌 고리(LinearRing)를 만든 뒤, 사람이 8자 모양으로 뛰어 선이 겹칠 때 발생하는 **자기교차(Self-Intersection)** 오류를 `@turf/unkink-polygon`으로 분리해 유효한 폴리곤으로 정제합니다.
  - 기존 라이벌 영토와 내 새 영토를 `@turf/difference`로 **차집합(A - B)** 연산해 겹친 부분만 잘라내고, `@turf/area`로 구면(WGS84) 기준 정확한 `m²` 면적을 계산합니다.
  - 한강처럼 직선 왕복만 뛰어서 둘러싼 면적이 0에 가까울 때는 `@turf/buffer`로 24m 폭의 코스 폴리곤을 자동 생성해 예외를 처리했습니다.

### Q2. "두 GPS 좌표 사이의 거리는 어떻게 계산하나요?"
* **알아야 할 개념**: **Haversine (하버사인) 공식** (`src/geo/geoUtils.js`)
* **핵심 설명**: 지구는 평면이 아닌 구(Sphere, 반지름 약 6,371km)이므로 단순 피타고라스 거리 대신 위도·경도의 구면 삼각함수인 **하버사인 공식**을 사용해 미터(`m`) 단위 거리를 계산합니다.

### Q3. "Leaflet이 아니라 MapLibre GL을 쓴 이유와, 렌더링 버그는 어떻게 잡았나요?"
* **알아야 할 개념**: **DOM/SVG 기반 지도 vs WebGL GPU 캔버스 지도**, **React Closure(Stale Closure)**
* **핵심 설명**:
  - MapLibre GL은 WebGL GPU로 폴리곤과 궤적을 60fps로 렌더링해 모바일에서 줌·팬이 훨씬 부드럽습니다.
  - 초기 구현 시 `map.on('load')` 콜백 안에서 React state를 직접 참조해 오래된 값이 들어가는 **Stale Closure** 버그가 있었고, 이를 `propsRef`로 최신 상태를 동기화해 해결했습니다.
  - 또한 숨겨진 타일 소스가 `load` 이벤트를 지연시켜 레이어가 안 뜨던 문제를, GeoJSON 소스/레이어를 **초기 스타일 JSON에 프레임 0부터 내장**하고 `style.load`에서 동기화하는 구조로 근본 해결했습니다.

### Q4. "차량이나 자전거로 치팅하는 걸 어떻게 막았나요?"
* **알아야 할 개념**: **속도 기반 휴리스틱 필터링 (`runGuard.js`) & GPS 정확도(`coords.accuracy`)**
* **핵심 설명**:
  - 일반 조깅~질주 구간인 `5.5 ~ 19.5 km/h`만 점령을 허용하고, `20km/h` 이상(자전거·킥보드·차량) 및 GPS 정확도 오차 `55m` 초과 튀는 좌표는 자동 차단합니다.
  - 한계점도 솔직히 말하면 좋습니다: *"클라이언트 GPS 속도 검증만으로는 모의 위치(Mock GPS) 앱까지 완벽히 막기 어렵기 때문에, 다음 단계에서는 Android Health Connect의 **심박수·케이던스(보폭) 데이터**와 서버 측 경로 검증을 결합할 계획입니다."* (이런 한계 인식 + 대안 제시를 면접관이 아주 좋아합니다!)

### Q5. "실시간 멀티플레이어와 보안은 어떻게 구현했나요?"
* **알아야 할 개념**: **WebSocket (Supabase Realtime Presence / Postgres Changes)**, **PostgreSQL RLS (Row Level Security)**
* **핵심 설명**:
  - 러닝 중인 주변 유저 위치는 DB에 매초 쓰지 않고 메모리 기반 **Realtime Presence** 채널로 브로드캐스트해 DB 부하를 0으로 줄였습니다.
  - 확정된 영토 폴리곤만 `polygon_territories` 테이블에 저장하고, **RLS 정책**을 켜서 비인가 쓰기를 차단했습니다.

### Q6. "워치(갤럭시 워치·가민) 연동은 어떻게 구현했나요?"
* **알아야 할 개념**: **GPX XML 스펙 (`<trkpt lat lon><time>`)**, **DOMParser**
* **핵심 설명**:
  - 표준 GPS 교환 포맷인 `.gpx` 파일을 브라우저 내장 `DOMParser`로 파싱해 트랙 좌표와 타임스탬프를 추출하고, 동일하게 속도 안티치트 검증을 거친 뒤 폴리곤 점령 엔진에 태웠습니다.

### Q7. "React Native가 아니라 Capacitor를 선택한 이유는?"
* **알아야 할 개념**: **하이브리드(WebView + Native Bridge) vs 크로스플랫폼 네이티브**
* **핵심 설명**:
  - 1인 개발로 빠른 기획 검증과 웹(Vercel)·안드로이드(`.apk`) 동시 배포가 핵심이었기 때문에, 기존 React/MapLibre 코드베이스를 100% 재사용하면서 네이티브 GPS 권한과 APK 빌드를 지원하는 **Capacitor 9**을 선택했습니다.

### Q8. "코드 리팩토링은 어떤 기준으로 했나요?"
* **핵심 설명**:
  - 초기 프로토타입(안개 걷기·육각형 격자) 잔재 파일 6개와 미사용 패키지(`leaflet`, `exifr`)를 제거해 의존성과 번들 가독성을 정리했습니다.
  - 1,950줄이 넘던 `App.jsx`에서 UI 책임을 분리해 `WeeklyLeagueSheet`, `RunReportSheet`, `SettingsSheet`, `RunSummaryModal` 4개 프레젠테이션 컴포넌트로 모듈화하고, 순수 지오메트리/통계 로직을 `src/geo/` 계층으로 분리했습니다.

---

## 3. 앞으로 더 공부하면 취업·실무 경쟁력이 확 올라가는 5가지 키워드

1. **PostGIS (PostgreSQL 공간 데이터베이스)**
   - 지금은 영토 `difference` 연산을 클라이언트(브라우저)에서 하지만, 유저가 1만 명이 되면 서버 DB에서 **PostGIS `ST_Difference`, `ST_Intersects` + GiST 공간 인덱스**로 처리해야 합니다. (이미 `집핀` 프로젝트에서도 PostGIS를 쓰셨으니 두 프로젝트를 연결해 어필하면 강력합니다!)
2. **TypeScript 전환**
   - 현재 JavaScript(`.jsx/.js`)로 되어 있는데, `Territory`, `RunSummary`, `LeagueRow` 같은 도메인 모델을 TypeScript 인터페이스로 정의해 두면 코드 안정성과 포트폴리오 신뢰도가 한 단계 더 올라갑니다.
3. **Web Worker (백그라운드 스레드 연산)**
   - 폴리곤이 수백 개로 늘어날 때 `@turf/difference` 연산이 메인 UI 스레드를 잠깐 멈추지 않도록 Web Worker로 분리하는 개념을 알아두시면 프론트엔드 면접에서 큰 무기가 됩니다.
4. **OAuth 2.0 & Webhook (Strava API 연동)**
   - 액세스 토큰 / 리프레시 토큰 갱신 흐름과 외부 서비스 Webhook 수신 구조를 이해하면 실전 워치 자동 연동까지 확장할 수 있습니다.
5. **React 렌더링 최적화 (`useMemo`, `useCallback`, `useRef` vs `useState`)**
   - GPS가 1초마다 들어오는 앱에서는 불필요한 리렌더링을 막는 게 핵심입니다. 이 프로젝트에서 `runPathRef`, `propsRef`를 왜 `useState` 대신 `useRef`로 썼는지 설명할 수 있으면 React 이해도를 확실히 증명할 수 있습니다.

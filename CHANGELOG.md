# Changelog

루프런(LOOPRUN)의 버전별 주요 업데이트 및 트러블슈팅 이력입니다.

## [v2.8.1] - 2026-12-24
### Fixed & Upgraded (CartoDB `API KEY REQUIRED` Fix + Realistic Satellite Map)
- **CartoDB `API key required` 타일 차단 완전 해결 (`src/components/HexRunMap.jsx`)**:
  - 키 요구가 발생한 CartoDB 타일을 전면 제거하고, 100% 무료·무키 **Esri World Imagery(고해상도 사실적 위성 사진)** + **공식 OpenStreetMap(한글 도로·건물·공원)** + **야간 다크 모드** 3종 전환으로 교체
  - 기본 지도를 사실적인 **위성 지도(`satellite`)**로 설정하고, 우측 상단 캡슐에서 `위성 · 일반 · 다크` 원탭 전환 지원

## [v2.8] - 2026-12-24
### Refactored & Documented (Portfolio-Grade Clean Architecture)
- **컴포넌트 모듈화 리팩토링 (`src/App.jsx` → 4개 전용 컴포넌트 분리)**:
  - 1,950줄이 넘던 `App.jsx`에서 `WeeklyLeagueSheet`, `RunReportSheet`, `SettingsSheet`, `RunSummaryModal`을 독립 컴포넌트로 분리해 관심사 분리(SoC) 및 가독성 대폭 개선
- **레거시 데드 코드 & 미사용 의존성 정리**:
  - 초기 프로토타입 잔재 파일 6개(`FogMap.jsx`, `fogStore.js`, `hexGrid.js`, `importers.js`, `landmarks.js`, `missions.js`) 삭제 및 공통 지리 유틸 `src/geo/geoUtils.js` 추출
  - 미사용 패키지(`leaflet`, `exifr`) `package.json`에서 제거
- **포트폴리오 문서 정비**:
  - [README.md](./README.md) 전면 리뉴얼 (아키텍처, 폴더 구조, 핵심 트러블슈팅 4선)
  - 면접 대비 & 학습 가이드 [docs/PORTFOLIO_INTERVIEW_GUIDE.md](./docs/PORTFOLIO_INTERVIEW_GUIDE.md) 작성

## [v2.7] - 2026-12-24
### Added & Polished (Watch GPX Import + Ultra-Clean Single-Row Dock)
- **워치 러닝 기록 가져오기 (`.gpx`) (`src/geo/watchGpxImport.js`)**:
  - 갤럭시 워치(삼성 헬스) · 가민(Garmin Connect) · 스트라바(Strava) · 애플 워치에서 내보낸 GPX 트랙 파일을 업로드하면 속도 안티치트 검증 후 즉시 도형 영토로 점령 & 상대 영토 탈취 반영
- **UI 미니멀리즘 극대화 (`src/App.jsx`, `src/components/HexRunMap.jsx`)**:
  - 하단 대기 독을 **단일 행 슬림 필 독**으로 축소하고 목표 거리(`3K/5K/10K`)를 원탭 토글 배지로 통합해 지도 시야 극대화
  - 지도 위 영토 라벨을 이름 중심의 컴팩트 미니 배지로 정돈해 도로 가독성 개선

## [v2.6] - 2026-12-23
### Polished (Real-World Runner Reliability & Retention)
- **실전 GPS 정확도 필터 & 신호 강도 배지 (`src/geo/runGuard.js`, `src/App.jsx`)**:
  - 야외 러닝 시 오차 `55m` 초과 GPS 튐 좌표를 자동 필터링해 도형 왜곡 방지 + 러닝 HUD에 실시간 GPS 신호 표시
- **신호등 자동 일시정지 (Auto-Pause)**:
  - 횡단보도·신호등 앞에서 6초 이상 정지하면 타이머가 자동 일시정지되고 다시 뛰는 순간 자동 재개 (설정에서 ON/OFF)
- **1km 구간별 랩 타임(Splits) 기록**:
  - 1km마다 정확한 구간 페이스를 기록해 러닝 완료 결과 카드에 `1K 5'32"` 형태로 표시
- **실제 뛴 도형 실루엣이 그려지는 인증 카드 PNG (`src/geo/shareCard.js`)**:
  - 고정 장식 도형 대신 사용자가 실제로 뛴 GPS 폴리곤 모양과 출발 핀을 인증 카드에 그대로 렌더링
- **이번 주 러닝 챌린지 3종 (`src/geo/runStats.js`)**:
  - 러닝 리포트 시트에 `첫 루프 완성 · 주간 10km · 이웃 영토 탈취` 주간 미션 진행률 바 추가

## [v2.5] - 2026-12-22
### Upgraded (Bold Vector Brand Icon + Apple Maps Capsule + INTVL Takeover Preview)
- **고해상도 벡터 브랜드 아이콘 전면 업그레이드 (`public/icon-*.png`, `android/.../mipmap-*`)**:
  - 48dp 작은 안드로이드 홈 화면에서도 또렷하게 돋보이는 시그니처 바이올렛 그라데이션(`#7C6CF0 → #5B4CE6`) + 볼드 화이트 루프 트랙·러닝 화살표 + 코랄 시작 핀 아이콘으로 교체 (어댑티브 배경 `#6C5CE7` 통일)
- **Apple Maps · WillU 스타일 UI 다이어트 (`src/App.jsx`)**:
  - 지도에 흩어져 있던 3개 버튼(내 위치 · 테마 · 설정)을 우측 상단 **단일 수직 글래스 캡슐**로 통합
  - 떠 있던 목표 거리(`3K/5K/10K`) 바를 하단 단일 화이트 카드 독 안으로 깔끔하게 합쳐 지도 시야를 30% 이상 넓힘
- **INTVL 벤치마킹 — 라이벌 영토 탈취 시 예상 순위 상승 미리보기**:
  - 지도에서 상대 영토를 탭하면 *"이 영토 탈취 시 예상 순위 #12 → #7"* 즉시 계산 표시
- **Nike Run Club 스타일 실시간 페이스 존 표시**: 러닝 중 `워밍업 · 이지 조깅 · 템포런 · 질주` 존 실시간 안내

## [v2.4] - 2026-12-21
### Added (Commercial Running App Polish — INTVL · NRC · Strava · 런데이 · WillU Benchmark)
- **첫 방문 3단계 온보딩 가이드 (`src/components/OnboardingModal.jsx`)**: 도형 점령 · 영토 탈취 · 주간 20인 리그 규칙을 깔끔한 3장 카드로 안내 (설정에서 언제든 다시 보기 가능)
- **러닝 시작 3-2-1 카운트다운 (Nike Run Club / 런데이 방식)**: 야외 러닝 시작 전 준비 시간을 주는 풀스크린 글래스 카운트다운 (`바로 시작` / `취소` 지원, 실내 테스트 모드 시 생략)
- **한국어 음성 코치 (`src/geo/voiceCoach.js`)**: Web Speech API(`ko-KR`) 기반으로 러닝 시작 · 1km 돌파 · 목표 달성 · 출발지 복귀 · 속도 초과 · 완료 시 실시간 음성 피드백 (HUD 및 설정에서 원탭 음소거)
- **주간 7일 러닝 리포트 & 스트릭 · PB (`src/geo/runStats.js`)**: 기록 시트에 최근 7일 일별 막대 차트, 연속 러닝 일수(`N일 연속`), 개인 최고 기록(최장 거리 · 최대 단일 영토 · 총 횟수) 추가
- **주간 리그 라이벌 영토 1-Tap 이동 (`flyToRivalTerritory`)**: 리그 순위표에서 주변 라이벌을 탭하면 해당 영토로 지도가 부드럽게 날아가 공략 코스를 바로 확인 가능
- **실전 러닝 편의 보완**: 러닝 중 화면 꺼짐 방지(`navigator.wakeLock`), 러너 닉네임 커스텀, 안드로이드 상/하단 노치·내비게이션 바 `safe-area-inset` 대응

## [v2.3] - 2026-12-17
### Rebranded (루프런 · LOOPRUN 네이밍 & 전용 러닝 앱 아이콘 적용)
- **브랜드 리네이밍 (`MISTMAP → 루프런 / LOOPRUN`)**:
  - 안드로이드 홈 화면 표시 이름(`android/app/src/main/res/values/strings.xml`, `capacitor.config.json`), 웹 타이틀(`index.html`), PWA 매니페스트(`public/manifest.json`), 공유용 인증 카드(`src/geo/shareCard.js`), 문서(`README.md`) 전체를 **루프런(LOOPRUN)**으로 통일
- **전용 러닝 앱 아이콘 제작 & 전 해상도 자동 적용**:
  - 화이트 & 시그니처 바이올렛(`#6C5CE7`) 러너 실루엣 + 도형 루프 미니멀 앱 아이콘 제작
  - 안드로이드 `mipmap-mdpi ~ xxxhdpi` (`ic_launcher`, `ic_launcher_round`, `ic_launcher_foreground`, `#FFFFFF` adaptive background) 및 웹/PWA 파비콘(`icon-192.png`, `icon-512.png`) 전 해상도 반영

## [v2.2] - 2026-12-17
### Fixed & Redesigned (Polygon Rendering Bug Fix + WillU Clean Bright UI/UX)
- **영토 & 러닝 도형 미표시 치명적 버그 수정 (`src/components/HexRunMap.jsx`)**:
  - 기존 `map.on('load')`는 숨겨진 타일 소스까지 모든 네트워크 타일이 끝나야 발화해 모바일/일부 환경에서 GeoJSON 영토·도형 미리보기·러닝 궤적 레이어가 추가되지 않는 문제가 있었음.
  - `poly-territories`, `live-preview`, `run-trail` 소스 및 레이어를 **초기 MapLibre 스타일 JSON에 프레임 0부터 내장**하고 `style.load`에서 즉시 동기화하도록 수정해 접속 즉시 영토와 도형이 100% 렌더링됨.
  - 주변 라이벌 영토 배치 거리를 사용자 주변 `120~260m`로 좁혀 초기 화면에서 바로 보이고, 작은 테스트 루프(`>= 30m²`)도 실시간 도형 미리보기 및 확정이 되도록 임계치 조정.
- **윌유(WillU) 감성 밝고 정돈된 화이트 & 바이올렛 UI/UX 전면 리디자인 (`src/App.jsx`, `src/geo/shareCard.js`)**:
  - 어두운 네온 초록 톤을 완전히 제거하고, **밝은 레티나 라이트 지도(기본) + 퓨어 화이트 플로팅 카드 + 시그니처 바이올렛(`#6C5CE7`) & 코랄(`#FF6B81`) 포인트 + 딥 차콜(`#191F28`) 타이포그래피**로 전면 재설계.
  - 실내 테스트 모드 ON 시 상단에 원탭 해제(`X`) 배지를 표시해 클릭 이동 상태를 명확히 인지하도록 개선.

## [v2.1] - 2026-12-17
### Polished (60fps Retina Map Smoothness & Premium Athletic UI/UX)
- **고해상도 레티나(@2x) 지도 타일 & 60fps 팬/줌 최적화 (`src/components/HexRunMap.jsx`)**:
  - 일반 256px OSM 래스터 필터 대신 **CartoDB Dark Matter / Voyager `@2x` 레티나 타일** 듀얼 레이어 적용 (다크/라이트 0ms 크로스페이드 전환)
  - `dragstart` 시 GPS 자동 추적 일시 해제(`onUserDrag`)로 지도를 손가락으로 움직일 때 튕김 현상 완전 제거, 부드러운 관성 스크롤(`deceleration: 2100`) 및 3차 이징 카메라 이동 적용
  - 영토 폴리곤 이중 네온 글로우 테두리 + 영토 중앙 소유자/면적 미니 배지 렌더링
- **프리미엄 애슬레틱 UI/UX 전면 리디자인 (`src/App.jsx`, `index.html`)**:
  - Pretendard Variable 공식 웹폰트 적용, 과도한 이모지 제거 및 Lucide 아이콘·옵시디언 글래스(`backdrop-blur-2xl`)·헤어라인 보더 시스템 통일
  - 네이티브 바텀 시트 그랩 핸들, 미니멀 세그먼트 목표 선택(`3K/5K/10K`), 대형 `tabular-nums` 러닝 텔레메트리 HUD 구축

## [v2.0] - 2026-12-17
### Major Upgrade (Polygon Turf War + Weekly 20-Runner League)
- **도형(폴리곤) 땅따먹기 엔진 (`src/geo/polygonTurf.js`)**:
  - 기존 육각형 격자 방식의 '줄지어 뛰기·저녁 피크타임 1초 뺏김' 문제를 근본적으로 해결하고 직관성과 비주얼을 극대화한 **INTVL / Paper.io 스타일 도형 점령 엔진** 도입
  - 뛰어서 한 바퀴(폐곡선)를 그리면 `@turf/area`·`@turf/unkink-polygon` 기반으로 안쪽 면적(`m²`) 전체를 내 영토로 확정 (한강 직선 왕복 러너를 위한 24m 코스 버퍼 자동 지원)
  - 남의 영토 위를 겹쳐 그리면 `@turf/difference` 지오메트리 연산으로 **겹친 조각만 정밀하게 잘라먹는(Carving) 영토 탈취 시스템** 구현
  - 러닝 중 실시간 **반투명 점선 도형 미리보기** + 예상 면적(`m²`) + 출발지 복귀 시 **루프 완성 알림 배너** 표시
- **주간 동네 20인 리그 (`src/geo/weeklyLeague.js`)**:
  - 듀오링고 리그 방식을 러닝에 접목해 매주 월요일 00시 리셋되는 **비슷한 실력의 동네 러너 20인 리그** 구현 (브론즈→실버→골드→에메랄드→다이아)
  - 상위 5명 **▲ 승급권**, 하위 5명 **▼ 강등권** 구분선, 마감 카운트다운(`D-N`), 승급권까지 남은 면적 실시간 안내
- **Supabase `polygon_territories` 주간 리그 스키마 & 인증 카드 v2 업그레이드**
- **초기 다크 지도 페인트 즉시 적용 버그 수정** (`HexRunMap.jsx` `map.on('load')` 시점 테마 즉시 반영)

## [v1.0] - 2026-12-16
### Added & Polished (Commercial Running Turf War UI/UX)
- **다크/라이트 지도 전환 (INTVL/Strava 감성)**: MapLibre 래스터 페인트 필터로 야간 러닝에 최적화된 다크 네온 지도 기본 적용 및 원탭 라이트 전환
- **육각형 영토 탭 상세 팝업**: 지도 위 아무 육각형을 클릭하면 점령자·점령 시각·뺏기 안내 카드 표시
- **Nike Run Club급 러닝 콘솔 UX**:
  - 대기 화면: 오늘의 목표 거리(`3km / 5km / 10km`) 선택 + `랭킹 · 러닝 시작 · 기록` 황금 3버튼 바
  - 러닝 중: 대형 거리·페이스·점령 영토 타이포그래피, 목표 달성률 프로그레스 바, 칼로리(`kcal`), **1km 랩 돌파 알림**, **일시정지/재개**, **오조작 방지 2단계 종료**
- **인스타·카톡 공유용 러닝 인증 카드 PNG 생성 (`src/geo/shareCard.js`)**: 러닝 종료 및 기록 목록에서 720×900 다크 네온 요약 카드 원클릭 저장
- **GitHub Actions 안드로이드 `.apk` 자동 빌드 (`.github/workflows/build-android.yml`)**: 푸시 시 Android Studio 없이도 설치용 `mistmap-debug.apk` 자동 빌드

## [v0.9] - 2026-12-16
### Added
- **실시간 멀티플레이어 러너 & 영토 뺏김 알림 (Supabase Realtime)**:
  - `hexrun-live-arena` Realtime Presence 채널로 현재 러닝 중인 주변 러너 아바타를 지도에 실시간 표시
  - `postgres_changes` 구독으로 내 영토가 뺏기면 즉시 토스트 알림 & 지도 실시간 반영
  - 상단 영토 필 클릭 시 **영토 점령 랭킹 TOP 10** 시트 제공
- **Capacitor 안드로이드 네이티브 프로젝트(`/android`) 세팅**:
  - `@capacitor/core`, `@capacitor/android`, `@capacitor/geolocation` 설치 및 `com.youyuns.mistmap` 안드로이드 앱 프로젝트 생성
  - `AndroidManifest.xml`에 정밀 GPS 위치 권한(`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`) 자동 등록

## [v0.8.2] - 2026-12-16
### Fixed
- **육각형 영토 미표시(Stale Closure) 버그 수정**: `HexRunMap`의 `map.on('load')` 시점에 최신 `territories` 상태를 `propsRef`로 동기화하도록 수정해 본인 실제 위치 이동 즉시 육각형 영토가 정상 표시됨

## [v0.8.1] - 2026-12-16
### Fixed
- **모바일 지도 미표시 문제 해결**: OpenFreeMap 벡터 스타일 대신 MapLibre GL 내부에 100% 안정적인 OpenStreetMap 타일 소스 적용
- **초기 접속 시 내 위치 자동 탐색**: 성수동 기본 좌표에 머무르지 않고 접속 즉시 본인 실제 위치로 이동하도록 개선 (권한 차단 시 안내 표시)
- **불필요한 `3D / 2D` 버튼 제거**: 깔끔한 평면 탑다운 지도 뷰로 단순화

## [v0.8] - 2026-12-16
### Changed (Pivot to Running-Only Hex Turf War)
- **러닝 전용 육각형 땅따먹기 엔진 (`src/geo/hexGrid.js`, `src/components/HexRunMap.jsx`)**:
  - 지도를 150m 크기 육각형(Hex) 격자로 분할, MapLibre GL WebGL GeoJSON 네이티브 레이어로 60fps 3D 렌더링
  - 내가 뛴 경로의 육각형을 실시간 점령하고, 상대 영토를 지나가면 즉시 빼앗는 초단순 룰
  - **폐곡선 루프 보너스 (Paper.io 방식)**: 320m 이상 러닝 후 출발지(140m 이내)로 돌아와 닫힌 고리를 완성하면 Ray-Casting 알고리즘으로 안쪽 육각형 전체 일괄 점령
- **차량·자전거·킥보드 치팅 차단 (`src/geo/runGuard.js`)**:
  - 시속 `5.5 ~ 19.5 km/h` 러닝 구간만 점령 인정, `20km/h` 초과 시 즉시 경고 및 점령 차단
- **Supabase 실시간 멀티플레이어 영토 테이블 (`hex_territories`)** 추가 및 실내 테스트 조깅 시뮬레이터(걷기 4km/h · 러닝 10.5km/h · 차량 38km/h 차단 검증) 탑재

## [v0.7] - 2026-12-16
### Changed
- **지도 엔진 전면 업그레이드 (`Leaflet 2D → MapLibre GL 60fps 3D 벡터 지도`)**:
  - OpenFreeMap Liberty 3D 벡터 스타일 적용 (3D 건물, 두 손가락 회전·기울기, `2D / 3D` 원탭 전환 버튼)
- **살아 움직이는 구름 안개 엔진**:
  - 정적인 안개 대신 지도 위를 서서히 흐르는 다층 반투명 구름 안개 + 오프스크린 가우시안 블러 마스크 적용

### Added
- **색다른 조건형 미션 6종** (단순 이동/방문 포인트 배제):
  - `🔄 완벽한 한 바퀴 (GPS 폐곡선 루프)` · `🌉 강북↔강남 한강 횡단` · `📸 기억의 큐레이터 (500m 이상 떨어진 3곳 사진 스토리)` · `🌙 새벽·미드나잇 워커 (21시~08시)` · `✈️ 하늘길 개척` · `🏅 대한민국 랜드마크 수집가`
- **미션 달성 보상 — 안개 테마 4종 해금**:
  - `미드나잇 미스트` · `새벽 숲 안개` · `트와일라잇 로즈` · `골든 아워`

## [v0.6] - 2026-12-16
### Added
- **내 사진 앨범 모아보기 탭**: 지도에 남긴 모든 사진 핀을 최신순 2열 갤러리로 조회하고, 탭 시 해당 좌표로 부드럽게 `flyTo` 이동 후 폴라로이드 카드 오픈
- **폴라로이드 카드 인라인 메모 수정**: 지도 위 사진 핀 또는 앨범에서 카드를 열어 메모를 즉시 수정·저장 (클라우드 자동 동기화 연동)
- **단일 사진 핀 EXIF 촬영 위치 자동 감지**: 앨범에서 사진 1장 선택 시 EXIF GPS가 있으면 실제 촬영 위치에 꽂고 해당 위치 안개를 자동 걷기 (현재 위치 전환 가능)

### Changed
- **폴라로이드 지도 핀 비주얼 고도화**: 흰색 폴라로이드 프레임 + 하단 포인터 꼬리 디자인 적용
- **통합 시트 4탭 개편**: `도감 · 앨범 · 가져오기 · 계정` 4개 섹션으로 정리

## [v0.5] - 2026-12-16
### Fixed
- **실내 GPS 위치 탐색 실패 수정** (`7ca7256`):
  - `getCurrentPosition(enableHighAccuracy: false)` 기반 실내 초고속 초기 위치 탐색(0.3초) 추가
  - 위성 GPS 타임아웃 시 자동 네트워크 위치 폴백으로 전환되어 실내에서도 끊김 없이 작동
  - 우측 `◎` 내 위치 버튼 클릭 시 GPS 미활성 상태면 자동으로 위치 탐색 시작

## [v0.4] - 2026-12-16
### Added
- **특정 날짜 이후 과거 기록 필터링 & 일괄 가져오기** (`b891bd2`):
  - `exifr` 기반 폰 사진첩 EXIF GPS · 촬영일 일괄 추출 및 안개 걷기 / 도감 자동 해금 / 폴라로이드 핀 자동 생성
  - 구글 지도 타임라인(`semanticSegments`, `locations` JSON) 및 GPX 운동 경로 파일 파싱 지원
- **카카오 · 구글 로그인 및 Supabase 클라우드 동기화** (`b891bd2`):
  - Supabase OAuth(`kakao`, `google`) 연동 및 `mistmap_user_data` RLS 테이블 스키마 추가
  - 오프라인 우선 로컬 저장 + 로그인 시 로컬/클라우드 병합 및 자동 백업

## [v0.3] - 2026-12-16
### Changed
- **브랜드 리브랜딩 (`fog-korea → MISTMAP / 미스트맵`)** (`5ba46d5`)
- **자연스러운 GPU 가우시안 블러 반투명 안개 엔진 재설계**:
  - 불투명 원형 펀치 안개에서 오프스크린 `blur()` 마스크 + 반투명 구름결 텍스처 합성으로 전면 개선
- **UI/UX 미니멀 개편**:
  - 보물상자·포인트 등 불필요한 게임 요소를 제거하고 Apple Maps 스타일 단일 상단 필 + 하단 3탭 플로팅 바로 정리

## [v0.2] - 2026-12-16
### Added
- **대한민국 현실 랜드마크 도감 (25곳)** 및 반경 280m 자동 해금
- **지도 위 폴라로이드 사진 핀** 촬영/앨범 업로드 및 추억 카드 뷰어
- **비행기 여행 항로** 공항 간 곡선 항로 렌더링 및 누적 비행 거리 기록
- **OpenStreetMap 공식 타일 전환** (CartoDB API 키 오류 해결)

## [v0.1] - 2026-12-16
### Added
- 프로젝트 초기화 (`React 19 + Vite 6 + Tailwind 4 + Leaflet`)
- 실시간 GPS 위치 추적 및 격자 기반 영토 면적/이동 거리 계산 구현

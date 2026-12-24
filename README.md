# 루프런 (LOOPRUN) — GPS 러닝 도형 땅따먹기 × 주간 리그 앱

> **뛰어서 그린 도형이 곧 내 영토! 실시간 폴리곤 영토 탈취 & 동네 20인 주간 리그 러닝 앱**  
> **Live Web**: https://mistmap.vercel.app  
> **Android App**: Capacitor 9 네이티브 래핑 + GitHub Actions 자동 `.apk` 빌드 파이프라인

![Status](https://img.shields.io/badge/Status-v2.8_Production-6C5CE7?style=flat-square)
![Stack](https://img.shields.io/badge/React_19-Vite_6-3b82f6?style=flat-square)
![Geo](https://img.shields.io/badge/MapLibre_GL-Turf.js_v7_Polygon_Engine-06b6d4?style=flat-square)
![Android](https://img.shields.io/badge/Capacitor_9-Android_APK_CI-10b981?style=flat-square)
![Backend](https://img.shields.io/badge/Supabase-Realtime_%26_RLS-3ecf8e?style=flat-square)

---

## 1. 프로젝트 기획 배경 및 핵심 차별점

기존 워킹/러닝 앱은 단순 거리·걸음수 집계에 머물러 사용자가 매일 같은 코스를 반복하다 쉽게 흥미를 잃는 한계가 있었습니다.  
**루프런(LOOPRUN)**은 해외 인기 러닝 영토전 앱 **INTVL**의 폴리곤 점령 메커니즘에 **듀오링고(Duolingo)의 주간 20인 리그**와 **런데이/NRC의 실전 러닝 편의성**을 결합해 설계했습니다.

- **1줄로 이해되는 직관적 규칙**: 뛰어서 한 바퀴(폐곡선) 도형을 그리면 안쪽 면적(`m²`) 전체가 내 영토, 남의 영토를 겹쳐 그리면 겹친 조각만 정밀하게 잘라서 탈취
- **고인물 독점 차단**: 전 국민 랭킹 대신 매주 월요일 00시 리셋되는 **동네 20인 승급/강등 리그**
- **실전 러닝 완성도**: 차량·자전거 치팅 차단(`5.5~19.5 km/h`), GPS 튐 좌표 필터(`55m`), 신호등 자동 일시정지, 한국어 음성 코치, 1km 랩 타임, **워치 `.gpx` 러닝 기록 가져오기**
- **0원 서버리스 + 자동 CI/CD**: `Vercel` + `Supabase Realtime` + `GitHub Actions Android APK 자동 빌드`

---

## 2. 시스템 아키텍처

```mermaid
flowchart LR
    A["Android App (Capacitor 9) / Mobile Web"] --> B["React 19 + Vite 6 + Tailwind CSS"]
    B --> C["MapLibre GL (WebGL 60fps + Retina @2x Tiles)"]
    B --> D["Turf.js v7 Polygon Engine (Unkink / Area / Difference / Buffer)"]
    B --> E["Weekly 20-Runner League & Run Analytics"]
    B --> F["Watch GPX Parser & Canvas Share Card"]
    B <--> G["Supabase Auth (Kakao / Google OAuth)"]
    B <--> H["Supabase Realtime (Presence + polygon_territories RLS)"]
```

---

## 3. 프로젝트 구조 (리팩토링 완료)

```text
src/
├── App.jsx                         # 메인 상태 조율 · GPS 트래킹 · 러닝 세션 라이프사이클
├── components/
│   ├── HexRunMap.jsx               # MapLibre GL WebGL 60fps 지도 · 듀얼 레티나 타일 · 폴리곤/궤적 레이어
│   ├── OnboardingModal.jsx         # 첫 방문 3단계 온보딩 가이드
│   ├── WeeklyLeagueSheet.jsx       # 주간 동네 20인 리그 시트 · 라이벌 영토 1-Tap 이동
│   ├── RunReportSheet.jsx          # 7일 러닝 차트 · 연속 스트릭 · PB · 주간 챌린지 3종
│   ├── SettingsSheet.jsx           # 워치 GPX 가져오기 · 닉네임 · 음성 코치 · 자동 일시정지 · OAuth
│   └── RunSummaryModal.jsx         # 러닝 완료 결과 · 1km 랩 타임 · 인증 카드 저장
├── geo/
│   ├── polygonTurf.js              # 폐곡선 폴리곤 생성 · 자기교차 정리(unkink) · 영토 잘라먹기(difference)
│   ├── weeklyLeague.js             # ISO 주차 리셋 · 20인 리그 순위 산출 · 주변 라이벌 시드
│   ├── runGuard.js                 # 러닝 전용 속도 안티치트 · GPS 정확도 등급 · 페이스 포맷터
│   ├── runStats.js                 # 7일 막대 차트 · 연속 러닝 스트릭 · PB · 주간 미션 계산
│   ├── watchGpxImport.js           # 갤럭시 워치/가민/스트라바/애플 워치 GPX XML 파서 & 속도 검증
│   ├── shareCard.js                # 실제 뛴 GPS 도형 실루엣을 렌더링하는 720×900 Canvas 인증 카드
│   ├── geoUtils.js                 # Haversine 구면 거리 계산 · Nominatim 한글 지명 역지오코딩
│   ├── voiceCoach.js               # Web Speech API(ko-KR) 실시간 한국어 음성 코치
│   └── sound.js                    # Web Audio API 경량 효과음 합성기
└── lib/
    └── supabase.js                 # OAuth · 주간 폴리곤 영토 CRUD · Realtime Presence/DB 구독
```

---

## 4. 핵심 엔지니어링 트러블슈팅 & 의사결정

1. **육각형 격자 → 폴리곤 도형 땅따먹기 피벗 (프로덕트/알고리즘 의사결정)**
   - **문제**: 초기 150m 육각형 격자 방식은 저녁 피크타임이나 러닝 크루가 줄지어 뛸 때 "1초 늦게 밟은 꼴찌가 영토를 뺏는 불공정"과 복잡한 동점 예외 규칙이 발생.
   - **해결**: 러닝 종료 시 자신이 그린 폐곡선 도형 전체를 점령하고, 기존 영토와 겹친 영역만 `@turf/difference`로 잘라내는 방식으로 전환. 직선 왕복 러너(한강 등)도 `@turf/buffer` 24m 코스 폴리곤으로 자연스럽게 지원.
2. **MapLibre `map.on('load')` 대기로 인한 영토·궤적 미표시 버그 해결**
   - **문제**: 듀얼 테마(라이트/다크) 타일 소스를 함께 둘 때, 숨겨진 타일까지 모두 로드되어야 `load` 이벤트가 발화해 GeoJSON 영토·궤적 레이어가 올라가지 않는 현상 발생.
   - **해결**: `poly-territories`, `live-preview`, `run-trail` 소스 및 레이어를 **초기 MapLibre 스타일 JSON에 프레임 0부터 내장**하고 `style.load` 시점에 즉시 동기화해 100% 렌더링 안정화.
3. **모바일 지도 드래그 튕김 해결 & 0ms 테마 전환**
   - **문제**: GPS 갱신마다 `easeTo`가 호출되어 사용자가 손가락으로 지도를 탐색할 때 원래 위치로 튕겨 돌아오는 UX 저하.
   - **해결**: `dragstart` 이벤트에서 자동 추적(`followUser`)을 즉시 해제하고, CartoDB `@2x` 레티나 타일 2개 레이어의 `raster-opacity` 크로스페이드로 0ms 다크/라이트 전환 구현.
4. **GitHub Actions Android `.apk` 자동 빌드 파이프라인 구축**
   - **문제**: Capacitor 9의 Node 24 요구사항, Windows `gradlew` CRLF 개행 오류, GitHub Runner의 Maven Central `429 Too Many Requests` 실패.
   - **해결**: Node 24 환경 구성, `sed` LF 정규화, Google Maven Central Mirror 우선 적용 및 Gradle 캐싱으로 푸시마다 자동 APK 빌드 성공.

---

## 5. 포트폴리오 · 면접 대비 문서

- 전체 버전별 업데이트 이력: [CHANGELOG.md](./CHANGELOG.md)
- 개발자 면접 & 학습 가이드: [docs/PORTFOLIO_INTERVIEW_GUIDE.md](./docs/PORTFOLIO_INTERVIEW_GUIDE.md)

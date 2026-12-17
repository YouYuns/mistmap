# MISTMAP (미스트맵) — GPS 러닝 도형 땅따먹기 × 주간 리그 앱

> **뛰어서 그린 도형이 곧 내 영토! 실시간 영토 잘라먹기 & 동네 20인 주간 리그 러닝 앱**  
> **Live Web**: https://mistmap.vercel.app  
> **Android App**: Capacitor 9 네이티브 래핑 + GitHub Actions 자동 APK 빌드

![Status](https://img.shields.io/badge/Status-v2.0_Production-10b981?style=flat-square)
![Stack](https://img.shields.io/badge/React_19-Vite_6-3b82f6?style=flat-square)
![Geo](https://img.shields.io/badge/MapLibre_GL-Turf.js_Polygon_Engine-06b6d4?style=flat-square)
![Android](https://img.shields.io/badge/Capacitor_9-Android_APK_CI-a4c639?style=flat-square)
![Backend](https://img.shields.io/badge/Supabase-Realtime_%26_RLS-3ecf8e?style=flat-square)

---

## 1. 프로젝트 개요

기존 러닝 앱의 단순 거리 기록을 넘어, **실제 GPS 러닝 경로로 지도 위에 나만의 도형(폴리곤) 영토를 그리고 매주 동네 러너 20명과 승급전을 펼치는 위치 기반 러닝 게임 앱**입니다.

- **직관적인 1줄 규칙**: 뛰어서 한 바퀴 도형을 그리면 안쪽 면적(`m²`) 전체가 내 영토! 남의 영토 위를 겹쳐 그리면 겹친 조각만 정밀하게 잘라서 뺏어옴
- **고인물 독점 차단**: 매주 월요일 00시 리셋되는 **주간 동네 20인 리그** (TOP 5 승급 · 하위 5명 강등)
- **러닝 전용 안티치트**: 시속 `5.5 ~ 19.5 km/h` 구간만 점령 인정 (차량·자전거·킥보드 자동 차단)
- **0원 서버리스 + 자동 CI/CD**: `Vercel` + `Supabase Realtime` + `GitHub Actions Android APK 자동 빌드`

---

## 2. 핵심 기능

| 기능 | 기술 구현 |
| :--- | :--- |
| **도형(폴리곤) 점령 & 잘라먹기 엔진** | `src/geo/polygonTurf.js` — `@turf/unkink-polygon`, `@turf/area`, `@turf/difference` 기반 정밀 다각형 연산 & 직선 왕복 러너용 24m 코스 버퍼 자동 전환 |
| **실시간 도형 미리보기 & 루프 감지** | 러닝 중 반투명 점선 도형 + 예상 면적(`m²`) 실시간 표시, 출발지(`🏁`) 복귀 시 루프 완성 배너 알림 |
| **주간 동네 20인 리그** | `src/geo/weeklyLeague.js` — ISO 주차(`YYYY-Www`) 기반 월요일 00시 리셋, 5개 티어(브론즈~다이아), TOP 5 승급권 / 하위 5명 강등권 실시간 순위 계산 |
| **실시간 멀티플레이어 & 라이벌 표시** | `src/lib/supabase.js` — Supabase Realtime `Presence`로 현재 뛰는 주변 러너 표시 & `postgres_changes`로 영토 탈취 실시간 알림 |
| **Nike Run Club급 러닝 콘솔** | 다크/라이트 지도 전환, 목표 거리(`3/5/10km`) 프로그레스 바, 1km 랩 돌파 알림, 일시정지/재개, 오조작 방지 2단계 종료 |
| **인스타·카톡 공유용 인증 카드 PNG** | `src/geo/shareCard.js` — 720×900 다크 네온 러닝 요약 카드(거리·페이스·점령 면적·리그 순위) 원클릭 저장 |
| **안드로이드 네이티브 앱 자동 빌드** | Capacitor 9 (`/android`) + `.github/workflows/build-android.yml` (푸시마다 `mistmap-debug-apk` 자동 생성) |

---

## 3. 아키텍처

```mermaid
flowchart LR
    A["Android App (Capacitor 9) / Mobile Web"] --> B["React 19 + Vite + Tailwind CSS"]
    B --> C["MapLibre GL (WebGL 60fps + OSM Dark/Light)"]
    B --> D["Turf.js Polygon Engine (Unkink / Area / Difference)"]
    B --> E["Weekly 20-Runner League Engine"]
    B <--> F["Supabase Auth (Kakao / Google OAuth)"]
    B <--> G["Supabase Realtime (Presence + polygon_territories)"]
```

---

## 4. 주요 트러블슈팅 & 의사결정

1. **육각형 격자 → 폴리곤 도형 땅따먹기 피벗 (UX 의사결정)**
   - 150m 육각형 타일 방식은 저녁 피크타임·러닝 크루가 줄지어 뛸 때 "1초 늦게 밟은 꼴찌가 땅을 뺏는 문제"와 복잡한 동점 규칙이 발생함.
   - 러닝 종료 시 자신이 그린 폐곡선 도형 면적 전체를 점령하고, 겹친 영역만 `@turf/difference`로 잘라내는 방식으로 전환해 규칙을 1줄로 단순화하고 시각적 완성도를 대폭 향상.
2. **GitHub Actions Android APK 빌드 오류 해결 (Node 24 + Maven Central 429)**
   - `@capacitor/cli@9.2.0`의 `Node >= 24` 요구사항 충족 및 `gradlew` CRLF 개행 정규화.
   - GitHub Runner에서 발생한 Maven Central `429 Too Many Requests` 오류를 Google Maven Central Mirror(`maven-central.storage-download.googleapis.com`) 우선 적용 + Gradle 캐싱으로 해결.
3. **모바일 지도 렌더링 안정화 및 초기 다크 테마 적용**
   - OpenFreeMap 벡터 타일의 모바일 로드 실패 이슈를 MapLibre GL 내 공식 OpenStreetMap 래스터 타일 + WebGL `raster-saturation/brightness` 다크 필터로 해결.

---

## 5. 업데이트 이력

전체 버전별 변경 이력은 [CHANGELOG.md](./CHANGELOG.md)에서 확인할 수 있습니다.

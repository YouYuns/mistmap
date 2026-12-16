# MISTMAP (미스트맵)

> **내 발자취로 완성하는 대한민국 안개 걷기 · 현실 랜드마크 도감 · 인생 사진 지도**  
> **Live Service**: https://mistmap.vercel.app

![Status](https://img.shields.io/badge/Status-Production-10b981?style=flat-square)
![Stack](https://img.shields.io/badge/React_19-Vite_6-3b82f6?style=flat-square)
![Map](https://img.shields.io/badge/MapLibre_GL-3D_Vector_%26_Gaussian_Fog-06b6d4?style=flat-square)
![Auth](https://img.shields.io/badge/Supabase-Auth_%26_RLS_Sync-3ecf8e?style=flat-square)

---

## 1. 프로젝트 개요

기존 워킹/만보기 앱의 단순 걸음수 집계에서 벗어나, **실제 지도 위의 반투명 안개를 내 이동 경로로 걷어내며 대한민국 현실 도감과 폴라로이드 사진 핀, 비행 항로를 평생 기록으로 쌓아가는 위치 기반 탐험 앱**입니다.

- **0원 서버리스 아키텍처**: 별도 백엔드 서버(콜드스타트) 없이 `Vercel + Supabase (Auth / PostgreSQL RLS)` 조합으로 24시간 즉시 응답
- **오프라인 우선(Local-First) + 클라우드 자동 동기화**: 산책·이동 중 네트워크가 끊겨도 로컬에 즉시 기록되고, 카카오/구글 로그인 시 클라우드와 자동 병합

---

## 2. 핵심 기능

| 기능 | 설명 |
| :--- | :--- |
| **GPU 가우시안 블러 반투명 안개** | 실제 OpenStreetMap 도로·한강 윤곽이 은은하게 비치는 반투명 안개 텍스처 + 오프스크린 `blur()` 마스크 기반 연속 붓터치 렌더링 |
| **실내/실외 하이브리드 GPS 추적** | 실내 초고속 네트워크 위치 탐색(`0.3s`) + 위성 고정밀 추적 자동 폴백, 이동 속도 기반 도보/자전거/드라이브/KTX 구간 보간 |
| **특정 날짜 이후 과거 기록 가져오기** | 사진첩 **EXIF GPS + 촬영일(`DateTimeOriginal`)** 일괄 추출 및 **구글 타임라인(JSON) · GPX** 파일 파싱 (기준 날짜 이후 필터링 지원) |
| **대한민국 현실 랜드마크 도감** | 한강·공원 / 서울 명소 / 전국 여행지 25개 실제 좌표 반경 280m 진입 시 자동 해금 |
| **지도 위 폴라로이드 사진 핀** | 브라우저 Canvas 경량 압축(`420px JPEG`) 후 현재 위치에 폴라로이드 썸네일 핀 배치 및 추억 카드 뷰어 |
| **비행기 여행 항로** | 공항 간 곡선 비행 항로 렌더링 및 누적 비행 거리 기록 |
| **카카오 · 구글 로그인 & 자동 백업** | Supabase OAuth + Row Level Security(RLS) 기반 사용자별 클라우드 자동 동기화 |

---

## 3. 아키텍처

```mermaid
flowchart LR
    A["사용자 (Mobile / Web)"] --> B["React 19 + Vite (Vercel)"]
    B --> C["Leaflet + OpenStreetMap 타일"]
    B --> D["Offscreen Canvas Gaussian Fog Engine"]
    B --> E["Client EXIF / Timeline JSON / GPX Parser"]
    B --> F["LocalStorage (오프라인 즉시 저장)"]
    B <--> G["Supabase Auth (Kakao / Google OAuth)"]
    B <--> H["Supabase PostgreSQL (mistmap_user_data + RLS)"]
```

---

## 4. 기술적 트러블슈팅 & 의사결정

1. **타일 서버 API 키 차단 문제 해결 (`CartoDB → OpenStreetMap`)**
   - 초기 Voyager 타일에서 모바일 환경 `API key required` 오류가 발생해, 별도 키 없이 한글 도로·지하철 지명을 제공하는 OpenStreetMap 공식 타일로 전환.
2. **인위적인 원형 펀치 안개 개선 (`원형 구멍 → 오프스크린 가우시안 블러 마스크`)**
   - 기존 `destination-out` 원형 반복 렌더링은 경계가 인위적이고 고속 이동 시 점이 끊기는 한계가 있었음.
   - 연속 폴리라인(`lineCap: round`)을 오프스크린 캔버스에 `ctx.filter = blur()`로 렌더링한 뒤 반투명 구름결 안개 레이어와 합성해 자연스러운 안개 경계 구현.
3. **실내 GPS 타임아웃 실패 해결 (`2단계 하이브리드 위치 탐색`)**
   - 실내에서 `enableHighAccuracy: true` 단독 호출 시 12초 타임아웃으로 위치 탐색이 중단되는 문제 발생.
   - `getCurrentPosition(enableHighAccuracy: false)`로 즉시 초기 위치를 확보한 뒤, `watchPosition` 타임아웃 시 자동으로 네트워크 위치로 폴백하도록 개선.
4. **프라이버시 안전한 과거 여행 일괄 복원 (`클라이언트 EXIF 파싱`)**
   - 사진을 서버로 업로드하지 않고 브라우저 내에서 `exifr`로 GPS/촬영일만 추출·압축해 개인정보 노출과 서버 비용을 0으로 유지.

---

## 5. 기술 스택

- **Frontend**: React 19, Vite 6, Tailwind CSS 4, Lucide React
- **Map & Graphics**: Leaflet 1.9, HTML5 Canvas 2D (`destination-out`, Gaussian Blur Offscreen Mask)
- **Data Parsing**: `exifr` (EXIF GPS & DateTimeOriginal), DOMParser (GPX), Google Timeline JSON Parser
- **Backend / Auth**: Supabase (`@supabase/supabase-js`, PostgreSQL RLS, Kakao & Google OAuth)
- **Deployment**: Vercel (Production CI/CD)

---

## 6. 로컬 실행 및 환경변수

```bash
npm install
npm run dev
```

클라우드 로그인·동기화 활성화 시 `.env.local` (또는 Vercel Environment Variables)에 아래 키를 설정하고 `supabase/schema.sql`을 실행합니다.

```env
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-or-publishable-key>
```

---

## 7. 변경 이력
자세한 버전별 업데이트 내역은 [CHANGELOG.md](./CHANGELOG.md)를 참고하세요.

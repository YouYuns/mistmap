import { haversineMeters } from './fogStore';

export const MIST_THEMES = {
  midnight: {
    id: 'midnight',
    name: '미드나잇 미스트',
    desc: '깊은 밤하늘의 차분한 네이비 안개',
    reqMissions: 0,
    baseRgba: 'rgba(10, 16, 32, 0.64)',
    wisp1: 'rgba(186, 214, 250, 0.11)',
    wisp2: 'rgba(110, 150, 210, 0.08)',
    swatch: 'from-slate-800 to-blue-950',
  },
  emerald: {
    id: 'emerald',
    name: '새벽 숲 안개',
    desc: '비 온 뒤 새벽 숲을 감싸는 에메랄드 안개',
    reqMissions: 1,
    baseRgba: 'rgba(7, 26, 24, 0.62)',
    wisp1: 'rgba(110, 231, 183, 0.11)',
    wisp2: 'rgba(45, 212, 191, 0.08)',
    swatch: 'from-emerald-800 to-teal-950',
  },
  sakura: {
    id: 'sakura',
    name: '트와일라잇 로즈',
    desc: '해 질 녘 노을과 보랏빛이 섞인 감성 안개',
    reqMissions: 2,
    baseRgba: 'rgba(28, 13, 30, 0.62)',
    wisp1: 'rgba(249, 168, 212, 0.12)',
    wisp2: 'rgba(192, 132, 252, 0.08)',
    swatch: 'from-rose-700 to-purple-950',
  },
  golden: {
    id: 'golden',
    name: '골든 아워',
    desc: '황금빛 노을이 스며든 프리미엄 안개',
    reqMissions: 4,
    baseRgba: 'rgba(30, 21, 10, 0.60)',
    wisp1: 'rgba(253, 224, 71, 0.12)',
    wisp2: 'rgba(251, 146, 60, 0.08)',
    swatch: 'from-amber-600 to-stone-950',
  },
};

export const MIST_THEME_LIST = Object.values(MIST_THEMES);

// Detect if any path segment forms a closed loop (start & end within 120m after walking > 400m)
function hasClosedLoop(paths = []) {
  for (const seg of paths) {
    if (!seg || seg.length < 6) continue;
    let total = 0;
    for (let i = 1; i < seg.length; i++) {
      total += haversineMeters(seg[i - 1].lat, seg[i - 1].lng, seg[i].lat, seg[i].lng);
    }
    if (total < 400) continue;
    const endDist = haversineMeters(
      seg[0].lat,
      seg[0].lng,
      seg[seg.length - 1].lat,
      seg[seg.length - 1].lng
    );
    if (endDist <= 130) return true;
  }
  return false;
}

// Detect if user has stepped on BOTH north & south sides of Han River in Seoul
function hasCrossedHanRiver(paths = []) {
  let north = false;
  let south = false;
  for (const seg of paths) {
    for (const p of seg || []) {
      if (p.lng > 126.75 && p.lng < 127.22) {
        if (p.lat >= 37.532) north = true;
        if (p.lat <= 37.515) south = true;
      }
    }
  }
  return north && south;
}

// Count photo pins with meaningful memos (>= 6 chars) spread across different locations (>= 500m apart)
function countStoryPhotos(photoPins = []) {
  const valid = photoPins.filter((p) => (p.memo || '').trim().length >= 6);
  const distinct = [];
  for (const p of valid) {
    const tooClose = distinct.some((d) => haversineMeters(d.lat, d.lng, p.lat, p.lng) < 500);
    if (!tooClose) distinct.push(p);
  }
  return distinct.length;
}

export function evaluateMissions(data) {
  const paths = data.paths || [];
  const pins = data.photoPins || [];
  const flights = data.flights || [];
  const unlocked = data.unlockedLandmarks || [];
  const hours = data.visitedHours || [];

  const loopDone = hasClosedLoop(paths);
  const riverDone = hasCrossedHanRiver(paths);
  const storyCount = countStoryPhotos(pins);
  const hasNightOrDawn = hours.some((h) => h >= 21 || h < 8);
  const hasFlight = flights.length >= 1;
  const dexCount = unlocked.length;

  return [
    {
      id: 'closed_loop',
      emoji: '🔄',
      title: '완벽한 한 바퀴 (GPS 루프)',
      tag: '경로 모양',
      desc: '400m 이상 걸은 뒤 출발 지점 근처(130m 이내)로 돌아와 닫힌 고리를 완성하세요.',
      reward: '칭호 [루프 개척자]',
      done: loopDone,
      progressText: loopDone ? '달성 완료' : '미완성',
    },
    {
      id: 'han_river_cross',
      emoji: '🌉',
      title: '강북 ↔ 강남 횡단',
      tag: '지형 돌파',
      desc: '한강 북쪽과 남쪽 땅을 모두 밟아 서울의 두 권역을 연결하세요.',
      reward: '칭호 [한강 횡단자]',
      done: riverDone,
      progressText: riverDone ? '횡단 완료' : '진행 중',
    },
    {
      id: 'story_curator',
      emoji: '📸',
      title: '기억의 큐레이터',
      tag: '사진 스토리',
      desc: '서로 500m 이상 떨어진 3곳에 6자 이상의 메모와 함께 사진 핀을 남기세요.',
      reward: '칭호 [여행 기록가]',
      done: storyCount >= 3,
      progressText: `${Math.min(3, storyCount)} / 3`,
    },
    {
      id: 'night_dawn',
      emoji: '🌙',
      title: '새벽 · 미드나잇 워커',
      tag: '시간대 도전',
      desc: '밤 9시 이후 또는 아침 8시 이전 시간대에 안개를 걷어내세요.',
      reward: '칭호 [야간 탐험가]',
      done: hasNightOrDawn,
      progressText: hasNightOrDawn ? '달성 완료' : '21시~08시',
    },
    {
      id: 'sky_pioneer',
      emoji: '✈️',
      title: '하늘길 개척',
      tag: '장거리 여정',
      desc: '비행기 항로를 1개 이상 지도에 기록해 하늘 위 궤적을 남기세요.',
      reward: '칭호 [하늘의 개척자]',
      done: hasFlight,
      progressText: hasFlight ? `${flights.length}개 항로` : '0 / 1',
    },
    {
      id: 'landmark_collector',
      emoji: '🏅',
      title: '대한민국 랜드마크 수집가',
      tag: '현실 도감',
      desc: '대한민국 현실 도감 명소 5곳 이상을 직접 방문해 해금하세요.',
      reward: '칭호 [전국 개척자]',
      done: dexCount >= 5,
      progressText: `${Math.min(5, dexCount)} / 5`,
    },
  ];
}

const STORAGE_KEY = 'fog_korea_v2';

const LAT_STEP = 0.00025;
const LNG_STEP = 0.00031;
const CELL_AREA_M2 = 760;

export const AIRPORTS = [
  { code: 'GMP', name: '김포 (서울)', lat: 37.5583, lng: 126.7906 },
  { code: 'ICN', name: '인천 국제공항', lat: 37.4602, lng: 126.4407 },
  { code: 'CJU', name: '제주 국제공항', lat: 33.5113, lng: 126.493 },
  { code: 'PUS', name: '김해 (부산)', lat: 35.1796, lng: 128.9382 },
  { code: 'TAE', name: '대구 국제공항', lat: 35.8941, lng: 128.6589 },
  { code: 'CJJ', name: '청주 국제공항', lat: 36.7166, lng: 127.4991 },
  { code: 'RSU', name: '여수 공항', lat: 34.8423, lng: 127.6169 },
  { code: 'NRT', name: '도쿄 나리타', lat: 35.772, lng: 140.3929 },
  { code: 'KIX', name: '오사카 간사이', lat: 34.4347, lng: 135.244 },
  { code: 'FUK', name: '후쿠오카', lat: 33.5859, lng: 130.451 },
];

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function detectTransportMode(speedKmh) {
  if (speedKmh < 14) return { id: 'walk', label: '도보', emoji: '🚶', allowChest: true };
  if (speedKmh < 34) return { id: 'bike', label: '자전거', emoji: '🚲', allowChest: true };
  if (speedKmh < 145) return { id: 'car', label: '드라이브', emoji: '🚗', allowChest: false };
  return { id: 'train', label: 'KTX/고속', emoji: '🚄', allowChest: false };
}

export function cellKey(lat, lng) {
  const r = Math.round(lat / LAT_STEP);
  const c = Math.round(lng / LNG_STEP);
  return `${r}_${c}`;
}

export function cellCenter(key) {
  const [r, c] = key.split('_').map(Number);
  return { lat: r * LAT_STEP, lng: c * LNG_STEP };
}

// Interpolate intermediate grid cells along fast car/train segments so stats stay accurate
export function cellsAlongSegment(lat1, lng1, lat2, lng2) {
  const dist = haversineMeters(lat1, lng1, lat2, lng2);
  const steps = Math.max(1, Math.min(80, Math.ceil(dist / 24)));
  const keys = new Set();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    keys.add(cellKey(lat1 + (lat2 - lat1) * t, lng1 + (lng2 - lng1) * t));
  }
  return Array.from(keys);
}

export function loadFogData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        cells: [],
        paths: [],
        flights: [],
        unlockedLandmarks: [],
        photoPins: [],
        visitedHours: [],
        mistThemeId: 'midnight',
        distanceM: 0,
        flightKm: 0,
        points: 0,
        chestsFound: 0,
      };
    }
    const p = JSON.parse(raw);
    return {
      cells: Array.isArray(p.cells) ? p.cells : [],
      paths: Array.isArray(p.paths) ? p.paths : [],
      flights: Array.isArray(p.flights) ? p.flights : [],
      unlockedLandmarks: Array.isArray(p.unlockedLandmarks) ? p.unlockedLandmarks : [],
      photoPins: Array.isArray(p.photoPins) ? p.photoPins : [],
      visitedHours: Array.isArray(p.visitedHours) ? p.visitedHours : [],
      mistThemeId: p.mistThemeId || 'midnight',
      distanceM: Number(p.distanceM) || 0,
      flightKm: Number(p.flightKm) || 0,
      points: Number(p.points) || 0,
      chestsFound: Number(p.chestsFound) || 0,
    };
  } catch {
    return {
      cells: [],
      paths: [],
      flights: [],
      unlockedLandmarks: [],
      photoPins: [],
      visitedHours: [],
      mistThemeId: 'midnight',
      distanceM: 0,
      flightKm: 0,
      points: 0,
      chestsFound: 0,
    };
  }
}

export function saveFogData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function computeStats(data) {
  const cellCount = data.cells.length;
  const areaM2 = cellCount * CELL_AREA_M2;
  const areaKm2 = areaM2 / 1_000_000;
  const districtPct = Math.min(100, (areaKm2 / 25) * 100);
  const seoulPct = Math.min(100, (areaKm2 / 605.2) * 100);

  const levels = [
    { lv: 1, title: '동네 산책러', minCells: 0 },
    { lv: 2, title: '골목 탐험가', minCells: 18 },
    { lv: 3, title: '구역 개척자', minCells: 60 },
    { lv: 4, title: '도시 정복자', minCells: 180 },
    { lv: 5, title: '대한민국 탐험왕', minCells: 450 },
  ];
  let rank = levels[0];
  let nextMin = levels[1].minCells;
  for (let i = 0; i < levels.length; i++) {
    if (cellCount >= levels[i].minCells) {
      rank = levels[i];
      nextMin = levels[i + 1]?.minCells || levels[i].minCells * 2;
    }
  }

  return {
    areaM2,
    areaKm2,
    districtPct,
    seoulPct,
    distanceKm: data.distanceM / 1000,
    flightKm: data.flightKm || 0,
    points: data.points,
    chestsFound: data.chestsFound || 0,
    rank,
    progressPct: Math.min(100, ((cellCount - rank.minCells) / Math.max(1, nextMin - rank.minCells)) * 100),
  };
}

export function spawnNearbyChests(lat, lng, count = 4) {
  const chests = [];
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.85;
    const distM = 110 + Math.random() * 230;
    const dLat = (distM * Math.cos(angle)) / 111320;
    const dLng = (distM * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180));
    chests.push({
      id: `${Date.now()}_${i}_${Math.random()}`,
      lat: lat + dLat,
      lng: lng + dLng,
      reward: 30 + Math.floor(Math.random() * 4) * 15,
      collected: false,
    });
  }
  return chests;
}

// Free OpenStreetMap Nominatim reverse geocoding for Korean dong/gu label
export async function fetchKoreanPlaceName(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&accept-language=ko`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const addr = json.address || {};
    const city = addr.city || addr.province || '';
    const gu = addr.borough || addr.county || addr.suburb || '';
    const dong = addr.quarter || addr.neighbourhood || addr.town || addr.village || '';
    const parts = [gu, dong].filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
    return city || '대한민국';
  } catch {
    return null;
  }
}

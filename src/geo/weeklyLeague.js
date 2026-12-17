// MISTMAP v2.0 — Weekly 20-Runner Neighborhood League (Duolingo-style)
// Resets every Monday 00:00! Top 5 promote, Bottom 5 demote.
// Matches you with 19 nearby runners of similar pace so beginners can win #1 too!

import { createOrganicPolygon, MY_TERRITORY_COLOR } from './polygonTurf';

export const LEAGUE_TIERS = [
  { id: 'bronze', name: '브론즈 리그', badge: '🥉', color: '#f59e0b' },
  { id: 'silver', name: '실버 리그', badge: '🥈', color: '#cbd5e1' },
  { id: 'gold', name: '골드 리그', badge: '🥇', color: '#facc15' },
  { id: 'emerald', name: '에메랄드 리그', badge: '💎', color: '#34d399' },
  { id: 'diamond', name: '다이아 리그', badge: '👑', color: '#38bdf8' },
];

export const PROMOTE_CUTOFF = 5; // Top 5 promote
export const DEMOTE_START = 16;  // 16~20 demote

export function getCurrentWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getLeagueTimeLeftLabel(now = new Date()) {
  // Next Monday 00:00 local time
  const nextMon = new Date(now);
  const day = now.getDay(); // 0=Sun, 1=Mon, ...
  const daysUntilMon = day === 0 ? 1 : 8 - day;
  nextMon.setDate(now.getDate() + daysUntilMon);
  nextMon.setHours(0, 0, 0, 0);

  const diffMs = Math.max(0, nextMon.getTime() - now.getTime());
  const days = Math.floor(diffMs / 86400000);
  const hours = Math.floor((diffMs % 86400000) / 3600000);

  if (days >= 1) return `마감 D-${days} · ${hours}시간`;
  const mins = Math.floor((diffMs % 3600000) / 60000);
  return `오늘 마감 · ${hours}시간 ${mins}분`;
}

// 19 realistic neighborhood league rivals (6 visible polygons right around user + 13 league-table peers)
// Soft, curated WillU-inspired pastel/vivid editorial palette
const LEAGUE_RIVAL_PRESETS = [
  { id: 'lg_r1', name: '성수치타', color: '#FF6B81', baseAreaM2: 34200, pace: "5'12\"", mapOffset: [0.0014, 0.0015], radiusM: 95, seed: 1 },
  { id: 'lg_r2', name: '한강러너', color: '#3B82F6', baseAreaM2: 28900, pace: "5'28\"", mapOffset: [-0.0015, 0.0013], radiusM: 90, seed: 2 },
  { id: 'lg_r3', name: '새벽질주', color: '#F59E0B', baseAreaM2: 24500, pace: "5'40\"", mapOffset: [0.0013, -0.0017], radiusM: 85, seed: 3 },
  { id: 'lg_r4', name: '야간조깅러', color: '#0EA5E9', baseAreaM2: 19800, pace: "5'55\"", mapOffset: [-0.0014, -0.0015], radiusM: 82, seed: 4 },
  { id: 'lg_r5', name: '5키로장인', color: '#EC4899', baseAreaM2: 16400, pace: "6'05\"", mapOffset: [0.0024, -0.0002], radiusM: 76, seed: 5 },
  { id: 'lg_r6', name: '동네마라토너', color: '#14B8A6', baseAreaM2: 13200, pace: "6'15\"", mapOffset: [-0.0024, 0.0003], radiusM: 72, seed: 6 },
  { id: 'lg_r7', name: '퇴근후러닝', color: '#fb7185', baseAreaM2: 11800, pace: "6'10\"" },
  { id: 'lg_r8', name: '커피런', color: '#c084fc', baseAreaM2: 10400, pace: "6'22\"" },
  { id: 'lg_r9', name: '무릎지킴이', color: '#fb923c', baseAreaM2: 9100, pace: "6'30\"" },
  { id: 'lg_r10', name: '슬로우조거', color: '#60a5fa', baseAreaM2: 7900, pace: "6'45\"" },
  { id: 'lg_r11', name: '주말러너', color: '#f472b6', baseAreaM2: 6800, pace: "6'35\"" },
  { id: 'lg_r12', name: '공원한바퀴', color: '#facc15', baseAreaM2: 5900, pace: "6'50\"" },
  { id: 'lg_r13', name: '초보탈출', color: '#fb7185', baseAreaM2: 4700, pace: "7'05\"" },
  { id: 'lg_r14', name: '러닝입문', color: '#a78bfa', baseAreaM2: 3800, pace: "7'12\"" },
  { id: 'lg_r15', name: '다이어트런', color: '#fdba74', baseAreaM2: 2900, pace: "7'20\"" },
  { id: 'lg_r16', name: '산책에서러닝', color: '#7dd3fc', baseAreaM2: 2100, pace: "7'30\"" },
  { id: 'lg_r17', name: '밤바람러너', color: '#f9a8d4', baseAreaM2: 1400, pace: "7'45\"" },
  { id: 'lg_r18', name: '첫3키로', color: '#fde047', baseAreaM2: 850, pace: "7'55\"" },
  { id: 'lg_r19', name: '작심삼일탈출', color: '#fda4af', baseAreaM2: 400, pace: "8'10\"" },
];

export function createWeeklyLeagueRivals() {
  return LEAGUE_RIVAL_PRESETS.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    baseAreaM2: r.baseAreaM2,
    pace: r.pace,
    hasMapPolygon: Boolean(r.mapOffset),
  }));
}

export function seedRivalPolygonsAround(centerLat, centerLng, weekKey) {
  const now = Date.now();
  return LEAGUE_RIVAL_PRESETS.filter((r) => r.mapOffset).map((r, idx) => {
    const lat = centerLat + r.mapOffset[0];
    const lng = centerLng + r.mapOffset[1];
    const poly = createOrganicPolygon(lat, lng, r.radiusM, 9, r.seed);
    return {
      id: `seed_${r.id}_${weekKey}`,
      ownerId: r.id,
      ownerName: r.name,
      color: r.color,
      geometry: poly.geometry,
      areaM2: poly.areaM2,
      updatedAt: now - (idx + 1) * 35 * 60000,
      weekKey,
      isSeed: true,
    };
  });
}

/**
 * Compute live 20-runner Weekly League standings from actual polygon areas + league cohort!
 */
export function buildWeeklyLeagueStandings(territories, myOwnerId, myOwnerName, leagueRivals) {
  // Sum actual polygon areas per owner
  const areaByOwner = new Map();
  const nameByOwner = new Map();
  const colorByOwner = new Map();

  for (const t of territories || []) {
    if (!t?.ownerId) continue;
    areaByOwner.set(t.ownerId, (areaByOwner.get(t.ownerId) || 0) + (t.areaM2 || 0));
    if (t.ownerName) nameByOwner.set(t.ownerId, t.ownerName);
    if (t.color) colorByOwner.set(t.ownerId, t.color);
  }

  const rows = [];
  const seenIds = new Set();

  // Add me
  seenIds.add(myOwnerId);
  rows.push({
    id: myOwnerId,
    name: myOwnerName || '나',
    color: MY_TERRITORY_COLOR,
    areaM2: Math.round(areaByOwner.get(myOwnerId) || 0),
    isMe: true,
    pace: '내 기록',
  });

  // Add 19 league cohort peers
  for (const r of leagueRivals || LEAGUE_RIVAL_PRESETS) {
    if (seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    // If rival has polygons on the map, use their real live (carvable!) map area;
    // otherwise use their base weekly score.
    const liveArea = areaByOwner.has(r.id) ? areaByOwner.get(r.id) : r.baseAreaM2;
    rows.push({
      id: r.id,
      name: r.name,
      color: r.color,
      areaM2: Math.round(liveArea || 0),
      isMe: false,
      pace: r.pace || "6'00\"",
    });
  }

  // Also include any real multiplayer Supabase runners in this week's league!
  for (const [ownerId, totalArea] of areaByOwner.entries()) {
    if (seenIds.has(ownerId)) continue;
    seenIds.add(ownerId);
    rows.push({
      id: ownerId,
      name: nameByOwner.get(ownerId) || '러너',
      color: colorByOwner.get(ownerId) || '#f43f5e',
      areaM2: Math.round(totalArea),
      isMe: false,
      pace: 'LIVE',
    });
  }

  rows.sort((a, b) => b.areaM2 - a.areaM2);
  return rows.slice(0, 20);
}

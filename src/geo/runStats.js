// Weekly 7-Day Running Stats, Consecutive Streak, Personal Bests & Polygon Fly-To Center

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

export function computeWeeklyChart(runHistory) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const kmByDate = new Map();
  for (const r of runHistory || []) {
    if (!r?.date) continue;
    kmByDate.set(r.date, (kmByDate.get(r.date) || 0) + (r.distanceKm || 0));
  }

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.push({
      key,
      label: DAY_LABELS[d.getDay()],
      isToday: i === 0,
      km: Number((kmByDate.get(key) || 0).toFixed(2)),
    });
  }

  const maxKm = Math.max(1, ...days.map((d) => d.km));
  const weekTotalKm = days.reduce((acc, d) => acc + d.km, 0);
  return { days, maxKm, weekTotalKm };
}

export function computeRunningStreak(runHistory) {
  if (!runHistory || runHistory.length === 0) return 0;
  const uniqueDates = new Set(runHistory.map((r) => r.date).filter(Boolean));
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const toKey = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  let streak = 0;
  const cursor = new Date(today);
  // If haven't run today yet, check starting from yesterday so active streak stays encouraging
  if (!uniqueDates.has(toKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (uniqueDates.has(toKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computePersonalBests(runHistory) {
  let maxDistKm = 0;
  let maxAreaM2 = 0;
  for (const r of runHistory || []) {
    if ((r.distanceKm || 0) > maxDistKm) maxDistKm = r.distanceKm || 0;
    if ((r.claimedAreaM2 || 0) > maxAreaM2) maxAreaM2 = r.claimedAreaM2 || 0;
  }
  return { maxDistKm, maxAreaM2, totalRuns: (runHistory || []).length };
}

export function getTerritoryCenter(geometry) {
  try {
    const ring =
      geometry?.type === 'Polygon'
        ? geometry.coordinates[0]
        : geometry?.type === 'MultiPolygon'
        ? geometry.coordinates[0][0]
        : null;
    if (!ring || ring.length < 3) return null;
    let sumLng = 0;
    let sumLat = 0;
    const len = ring.length - 1;
    for (let i = 0; i < len; i++) {
      sumLng += ring[i][0];
      sumLat += ring[i][1];
    }
    return { lng: sumLng / len, lat: sumLat / len };
  } catch {
    return null;
  }
}

export function sampleRunPath(path, maxPts = 42) {
  if (!path || path.length <= maxPts) return path || [];
  const step = (path.length - 1) / (maxPts - 1);
  const out = [];
  for (let i = 0; i < maxPts; i++) {
    out.push(path[Math.round(i * step)]);
  }
  return out;
}

export function computeWeeklyMissions(runHistory, weekTotalKm) {
  const list = runHistory || [];
  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(now.getDate() - 6);
  const minDateStr = sevenDaysAgo.toISOString().slice(0, 10);

  const recentRuns = list.filter((r) => (r.date || '') >= minDateStr);
  const loopRuns = recentRuns.filter((r) => r.shapeType === 'LOOP' || (r.claimedAreaM2 || 0) > 0).length;
  const stolenRuns = recentRuns.filter((r) => (r.stolenAreaM2 || 0) > 0).length;

  return [
    {
      id: 'first_loop',
      title: '이번 주 영토 도형 완성',
      progress: Math.min(1, loopRuns),
      target: 1,
      unit: '회',
      done: loopRuns >= 1,
    },
    {
      id: 'weekly_10k',
      title: '주간 누적 10km 달리기',
      progress: Math.min(10, Number((weekTotalKm || 0).toFixed(1))),
      target: 10,
      unit: 'km',
      done: (weekTotalKm || 0) >= 10,
    },
    {
      id: 'steal_turf',
      title: '이웃 영토 탈취 성공',
      progress: Math.min(1, stolenRuns),
      target: 1,
      unit: '회',
      done: stolenRuns >= 1,
    },
  ];
}

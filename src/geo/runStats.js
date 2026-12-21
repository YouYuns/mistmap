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

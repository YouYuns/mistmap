// Strict Running-Only Speed Anti-Cheat Guard (blocks cars, bicycles, e-scooters!)

export const MIN_RUN_KMH = 5.5;  // ~10'54"/km (jogging threshold)
export const MAX_RUN_KMH = 19.5; // ~3'05"/km (blocks bikes/scooters/cars!)
export const MAX_GPS_ACCURACY_M = 55; // Ignore noisy indoor/tunnel GPS jumps > 55m

export function classifyRunSpeed(speedKmh) {
  if (!Number.isFinite(speedKmh) || speedKmh < 0.8) {
    return {
      status: 'IDLE',
      allowed: false,
      label: '정지 중',
      hint: '뛰기 시작하면 도형 영토가 그려집니다',
    };
  }
  if (speedKmh < MIN_RUN_KMH) {
    return {
      status: 'WALK',
      allowed: false,
      label: '걷는 중 · 점령 대기',
      hint: `시속 ${MIN_RUN_KMH}km 이상 러닝 시 점령`,
    };
  }
  if (speedKmh > MAX_RUN_KMH) {
    return {
      status: 'OVERSPEED',
      allowed: false,
      label: '속도 초과 · 점령 차단',
      hint: '차량·자전거·킥보드는 점령이 불가합니다',
    };
  }
  return {
    status: 'RUNNING',
    allowed: true,
    label: '러닝 점령 중',
    hint: '한 바퀴 도형을 그리면 안쪽 전체가 내 영토가 됩니다',
  };
}

export function classifyGpsSignal(accuracyM) {
  if (accuracyM == null || !Number.isFinite(accuracyM)) {
    return { level: 'UNKNOWN', label: 'GPS 탐색', color: '#8B95A1' };
  }
  if (accuracyM <= 18) {
    return { level: 'GOOD', label: `GPS 양호 (±${Math.round(accuracyM)}m)`, color: '#10B981' };
  }
  if (accuracyM <= 45) {
    return { level: 'FAIR', label: `GPS 보통 (±${Math.round(accuracyM)}m)`, color: '#F59E0B' };
  }
  return { level: 'WEAK', label: `GPS 약함 (±${Math.round(accuracyM)}m)`, color: '#FF4769' };
}

export function formatPace(speedKmh) {
  if (!Number.isFinite(speedKmh) || speedKmh < 1.5) return `--'--"`;
  const minPerKm = 60 / speedKmh;
  const mins = Math.floor(minPerKm);
  const secs = Math.round((minPerKm - mins) * 60);
  if (secs === 60) return `${mins + 1}'00"`;
  return `${mins}'${String(secs).padStart(2, '0')}"`;
}

export function formatPaceFromSec(secPerKm) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 1800) return `--'--"`;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  if (secs === 60) return `${mins + 1}'00"`;
  return `${mins}'${String(secs).padStart(2, '0')}"`;
}

export function formatDuration(sec) {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

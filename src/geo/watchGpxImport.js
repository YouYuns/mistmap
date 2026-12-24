// LOOPRUN v2.7 — Watch & Strava GPX Importer (Galaxy Watch · Garmin · Apple Watch · Strava)
// Parses GPX trackpoints, verifies running-only speed (anti-cheat), and returns clean run metrics + path.

import { haversineMeters } from './geoUtils';
import { formatPace, MAX_RUN_KMH, MIN_RUN_KMH } from './runGuard';

export function parseWatchGpxText(gpxXmlText) {
  if (!gpxXmlText || typeof gpxXmlText !== 'string') {
    throw new Error('올바른 GPX 파일이 아닙니다.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(gpxXmlText, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error('GPX XML 형식을 읽을 수 없습니다.');
  }

  const trkpts = Array.from(doc.getElementsByTagName('trkpt'));
  if (trkpts.length < 3) {
    throw new Error('GPX 파일에 충분한 GPS 경로 좌표(3개 이상)가 없습니다.');
  }

  const rawPoints = [];
  for (const pt of trkpts) {
    const lat = parseFloat(pt.getAttribute('lat'));
    const lng = parseFloat(pt.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const timeEl = pt.getElementsByTagName('time')[0];
    const t = timeEl?.textContent ? Date.parse(timeEl.textContent) : null;
    rawPoints.push({ lat, lng, t: Number.isFinite(t) ? t : null });
  }

  if (rawPoints.length < 3) {
    throw new Error('유효한 GPS 좌표를 찾지 못했습니다.');
  }

  let totalDistM = 0;
  let overspeedDistM = 0;
  for (let i = 1; i < rawPoints.length; i++) {
    const a = rawPoints[i - 1];
    const b = rawPoints[i];
    const d = haversineMeters(a.lat, a.lng, b.lat, b.lng);
    if (d > 300) continue; // ignore single GPS teleport glitch
    totalDistM += d;
    if (a.t && b.t && b.t > a.t) {
      const dtSec = (b.t - a.t) / 1000;
      const kmh = (d / dtSec) * 3.6;
      if (kmh > MAX_RUN_KMH + 3) {
        overspeedDistM += d;
      }
    }
  }

  if (totalDistM < 60) {
    throw new Error('러닝 거리가 너무 짧습니다 (최소 60m 이상).');
  }

  const firstT = rawPoints[0].t;
  const lastT = rawPoints[rawPoints.length - 1].t;
  let elapsedSec = firstT && lastT && lastT > firstT ? Math.round((lastT - firstT) / 1000) : 0;

  // Estimate duration if GPX has no timestamps (assuming 10 km/h jog)
  if (elapsedSec <= 0) {
    elapsedSec = Math.max(30, Math.round((totalDistM / 1000 / 10) * 3600));
  }

  const avgSpeedKmh = (totalDistM / 1000) / (elapsedSec / 3600);

  // Running-only anti-cheat check for uploaded watch files
  if (avgSpeedKmh > MAX_RUN_KMH || overspeedDistM / totalDistM > 0.35) {
    throw new Error(
      `평균 속도 ${avgSpeedKmh.toFixed(1)}km/h — 차량·자전거 기록은 영토로 등록할 수 없습니다.`
    );
  }
  if (avgSpeedKmh < MIN_RUN_KMH - 1.0) {
    throw new Error(
      `평균 속도 ${avgSpeedKmh.toFixed(1)}km/h — 걷기 기록은 영토로 등록할 수 없습니다.`
    );
  }

  const runDate = firstT
    ? new Date(firstT).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  return {
    path: rawPoints.map((p) => ({ lat: p.lat, lng: p.lng })),
    distanceKm: totalDistM / 1000,
    elapsedSec,
    avgSpeedKmh,
    avgPace: formatPace(avgSpeedKmh),
    date: runDate,
  };
}

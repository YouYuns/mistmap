import { haversineMeters } from './fogStore';

// 150m-diameter flat-top hexagonal grid (radius = 75m)
export const HEX_RADIUS_M = 75;
const ORIGIN_LAT = 37.5445;
const ORIGIN_LNG = 127.056;
const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LNG = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function latLngToMeters(lat, lng) {
  return {
    x: (lng - ORIGIN_LNG) * METERS_PER_DEG_LNG,
    y: (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT,
  };
}

export function metersToLatLng(x, y) {
  return {
    lat: ORIGIN_LAT + y / METERS_PER_DEG_LAT,
    lng: ORIGIN_LNG + x / METERS_PER_DEG_LNG,
  };
}

// Convert (lat, lng) -> exact axial hex coordinate (q, r)
export function latLngToHex(lat, lng) {
  const { x, y } = latLngToMeters(lat, lng);
  const fq = ((2 / 3) * x) / HEX_RADIUS_M;
  const fr = ((-1 / 3) * x + (Math.sqrt(3) / 3) * y) / HEX_RADIUS_M;
  return cubeRound(fq, fr);
}

function cubeRound(fq, fr) {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }
  return { q: rq, r: rr, id: `${rq}_${rr}` };
}

export function hexCenterLatLng(q, r) {
  const x = HEX_RADIUS_M * (3 / 2) * q;
  const y = HEX_RADIUS_M * Math.sqrt(3) * (r + q / 2);
  return metersToLatLng(x, y);
}

// 6 vertices in [lng, lat] order for MapLibre GL GeoJSON Polygon
export function hexToGeoJsonRing(q, r) {
  const cx = HEX_RADIUS_M * (3 / 2) * q;
  const cy = HEX_RADIUS_M * Math.sqrt(3) * (r + q / 2);
  const ring = [];
  // Slight 0.96 inset so adjacent hexagons show sleek glowing borders
  const rad = HEX_RADIUS_M * 0.965;
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    const vx = cx + rad * Math.cos(angle);
    const vy = cy + rad * Math.sin(angle);
    const { lat, lng } = metersToLatLng(vx, vy);
    ring.push([lng, lat]);
  }
  ring.push(ring[0]);
  return ring;
}

export function parseHexId(id) {
  const [q, r] = id.split('_').map(Number);
  return { q, r };
}

// Interpolate hexes along a running step so fast jogs never skip a hexagon
export function hexesAlongSegment(lat1, lng1, lat2, lng2) {
  const dist = haversineMeters(lat1, lng1, lat2, lng2);
  const steps = Math.max(1, Math.min(24, Math.ceil(dist / 35)));
  const map = new Map();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const h = latLngToHex(lat1 + (lat2 - lat1) * t, lng1 + (lng2 - lng1) * t);
    map.set(h.id, h);
  }
  return Array.from(map.values());
}

// Ray-casting Point-in-Polygon in meter coordinates
function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// PAPER.IO LOOP BONUS: If runner completes a closed loop (>320m, end within 130m of start),
// capture EVERY hexagon enclosed inside the loop!
export function findLoopBonusHexes(runPoints) {
  if (!runPoints || runPoints.length < 6) return [];

  let totalDist = 0;
  for (let i = 1; i < runPoints.length; i++) {
    totalDist += haversineMeters(
      runPoints[i - 1].lat,
      runPoints[i - 1].lng,
      runPoints[i].lat,
      runPoints[i].lng
    );
  }
  if (totalDist < 320) return [];

  const first = runPoints[0];
  const last = runPoints[runPoints.length - 1];
  const closeDist = haversineMeters(first.lat, first.lng, last.lat, last.lng);
  if (closeDist > 140) return [];

  const polyMeters = runPoints.map((p) => latLngToMeters(p.lat, p.lng));
  let minQ = Infinity;
  let maxQ = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;

  for (const p of runPoints) {
    const h = latLngToHex(p.lat, p.lng);
    if (h.q < minQ) minQ = h.q;
    if (h.q > maxQ) maxQ = h.q;
    if (h.r < minR) minR = h.r;
    if (h.r > maxR) maxR = h.r;
  }

  // Cap bounding box for instant mobile performance
  if (maxQ - minQ > 35 || maxR - minR > 35) return [];

  const enclosed = [];
  for (let q = minQ; q <= maxQ; q++) {
    for (let r = minR; r <= maxR; r++) {
      const cx = HEX_RADIUS_M * (3 / 2) * q;
      const cy = HEX_RADIUS_M * Math.sqrt(3) * (r + q / 2);
      if (pointInPolygon(cx, cy, polyMeters)) {
        enclosed.push({ q, r, id: `${q}_${r}` });
      }
    }
  }
  return enclosed;
}

// Build MapLibre GeoJSON FeatureCollection from territory map
export function territoriesToGeoJson(territories, myOwnerId) {
  const features = [];
  for (const [hexId, info] of Object.entries(territories || {})) {
    const { q, r } = parseHexId(hexId);
    const isMine = info.ownerId === myOwnerId;
    features.push({
      type: 'Feature',
      properties: {
        id: hexId,
        isMine: isMine ? 1 : 0,
        ownerName: info.ownerName || '',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [hexToGeoJsonRing(q, r)],
      },
    });
  }
  return {
    type: 'FeatureCollection',
    features,
  };
}

// Generate a few nearby rival territories around a new area so solo testing immediately feels alive!
export function seedSampleRivals(lat, lng, existing = {}) {
  const center = latLngToHex(lat, lng);
  const offsets = [
    [2, -1], [3, -1], [2, 0],
    [-2, 1], [-2, 2], [-3, 2],
    [1, 2], [0, 3],
  ];
  const next = { ...existing };
  for (const [dq, dr] of offsets) {
    const id = `${center.q + dq}_${center.r + dr}`;
    if (!next[id]) {
      next[id] = {
        ownerId: 'rival_runner',
        ownerName: '성수 러너',
        updatedAt: Date.now(),
      };
    }
  }
  return next;
}

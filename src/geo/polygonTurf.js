// MISTMAP v2.0 — Polygon Turf War Engine (INTVL / Paper.io style)
// Draw a closed shape while running -> claim the entire interior area!
// Overlap a rival's polygon -> carve out the exact overlapping slice!

import area from '@turf/area';
import buffer from '@turf/buffer';
import difference from '@turf/difference';
import { feature, featureCollection, lineString, polygon } from '@turf/helpers';
import simplify from '@turf/simplify';
import unkinkPolygon from '@turf/unkink-polygon';
import { haversineMeters } from './geoUtils';

export const MY_TERRITORY_COLOR = '#6C5CE7'; // WillU Signature Violet-Indigo
export const LOOP_CLOSE_HINT_M = 130;
export const MIN_RUN_CLAIM_M = 30;
const MIN_REMAINING_AREA_M2 = 45;

export function formatArea(m2) {
  const v = Math.max(0, Math.round(m2 || 0));
  if (v < 10000) return `${v.toLocaleString()} m²`;
  if (v < 1000000) return `${(v / 10000).toFixed(2)}만 m²`;
  return `${(v / 1000000).toFixed(2)} km²`;
}

export function computeGeoAreaM2(geometry) {
  if (!geometry) return 0;
  try {
    return Math.round(area(feature(geometry)));
  } catch {
    return 0;
  }
}

function dedupeCoords(coords) {
  const out = [];
  for (const c of coords) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev[0] - c[0]) > 1e-6 || Math.abs(prev[1] - c[1]) > 1e-6) {
      out.push(c);
    }
  }
  return out;
}

function makeCleanPolygonFeature(coords) {
  const deduped = dedupeCoords(coords);
  if (deduped.length < 3) return null;

  const ring = [...deduped];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  if (ring.length < 4) return null;

  try {
    let poly = polygon([ring]);
    try {
      poly = simplify(poly, { tolerance: 0.000025, highQuality: false });
    } catch {
      // keep unsimplified if too few vertices
    }
    try {
      const unkinked = unkinkPolygon(poly);
      if (unkinked?.features?.length === 1) {
        return unkinked.features[0];
      }
      if (unkinked?.features?.length > 1) {
        // Combine valid non-trivial rings into a MultiPolygon or pick largest
        const valid = unkinked.features
          .map((f) => ({ f, a: computeGeoAreaM2(f.geometry) }))
          .filter((x) => x.a >= 50)
          .sort((a, b) => b.a - a.a);
        if (valid.length === 1) return valid[0].f;
        if (valid.length > 1) {
          return feature({
            type: 'MultiPolygon',
            coordinates: valid.map((v) => v.f.geometry.coordinates),
          });
        }
      }
    } catch {
      return poly;
    }
    return poly;
  } catch {
    return null;
  }
}

/**
 * Convert a GPS run path [{lat, lng}, ...] into a valid GeoJSON Polygon/MultiPolygon.
 * - If the path encloses a real loop (>= 400 m²), claims the full enclosed polygon!
 * - If the path is an out-and-back straight line (e.g., Han River bike path),
 *   automatically buffers a 24m corridor around the run so straight runners still claim sleek turf!
 */
export function buildPolygonFromRunPath(path) {
  if (!path || path.length < 3) return null;

  let totalM = 0;
  for (let i = 1; i < path.length; i++) {
    totalM += haversineMeters(path[i - 1].lat, path[i - 1].lng, path[i].lat, path[i].lng);
  }
  if (totalM < MIN_RUN_CLAIM_M) return null;

  const coords = path.map((p) => [p.lng, p.lat]);
  const closedPoly = makeCleanPolygonFeature(coords);
  const closedArea = closedPoly ? computeGeoAreaM2(closedPoly.geometry) : 0;

  if (closedPoly && closedArea >= 80) {
    return {
      geometry: closedPoly.geometry,
      areaM2: closedArea,
      shapeType: 'LOOP',
    };
  }

  // Fallback for straight / narrow out-and-back runs: 24m sleek ribbon polygon
  try {
    const deduped = dedupeCoords(coords);
    if (deduped.length < 2) return null;
    const buffered = buffer(lineString(deduped), 0.024, { units: 'kilometers', steps: 8 });
    if (buffered?.geometry) {
      return {
        geometry: buffered.geometry,
        areaM2: computeGeoAreaM2(buffered.geometry),
        shapeType: 'CORRIDOR',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Live preview polygon while running (shown as glowing translucent shape on map)
 */
export function previewPolygonFromRunPath(path) {
  if (!path || path.length < 3) return null;
  const coords = path.map((p) => [p.lng, p.lat]);
  const closedPoly = makeCleanPolygonFeature(coords);
  if (!closedPoly) return null;
  const areaM2 = computeGeoAreaM2(closedPoly.geometry);
  if (areaM2 < 30) return null;
  return {
    geometry: closedPoly.geometry,
    areaM2,
  };
}

/**
 * Check if runner is back near the starting flag after running >= 220m
 */
export function isReadyToCloseLoop(path, runDistanceM) {
  if (!path || path.length < 6 || runDistanceM < 220) return false;
  const start = path[0];
  const cur = path[path.length - 1];
  return haversineMeters(start.lat, start.lng, cur.lat, cur.lng) <= LOOP_CLOSE_HINT_M;
}

/**
 * Core Paper.io / INTVL Carving Mechanic:
 * Adds the newly claimed polygon and slices off overlapping regions from rival territories!
 */
export function claimPolygonTerritory(
  existingTerritories,
  newGeometry,
  ownerId,
  ownerName,
  ownerColor = MY_TERRITORY_COLOR,
  weekKey = ''
) {
  const newFeat = feature(newGeometry);
  const claimedAreaM2 = computeGeoAreaM2(newGeometry);
  if (claimedAreaM2 < 40) {
    return {
      territories: existingTerritories,
      claimedAreaM2: 0,
      stolenAreaM2: 0,
      stolenFrom: [],
      newTerritory: null,
    };
  }

  let stolenAreaM2 = 0;
  const stolenFromSet = new Set();
  const updatedList = [];

  for (const terr of existingTerritories) {
    if (!terr?.geometry) continue;

    // Also trim our own older overlapping polygons so total area is never double-counted!
    const isRival = terr.ownerId !== ownerId;
    try {
      const terrFeat = feature(terr.geometry);
      const carved = difference(featureCollection([terrFeat, newFeat]));
      if (!carved || !carved.geometry) {
        // Completely swallowed!
        if (isRival) {
          stolenAreaM2 += terr.areaM2 || computeGeoAreaM2(terr.geometry);
          stolenFromSet.add(terr.ownerName || '러너');
        }
        continue;
      }

      const nextArea = computeGeoAreaM2(carved.geometry);
      const prevArea = terr.areaM2 || computeGeoAreaM2(terr.geometry);
      const lost = Math.max(0, prevArea - nextArea);

      if (isRival && lost > 15) {
        stolenAreaM2 += lost;
        stolenFromSet.add(terr.ownerName || '러너');
      }

      if (nextArea >= MIN_REMAINING_AREA_M2) {
        updatedList.push({
          ...terr,
          geometry: carved.geometry,
          areaM2: nextArea,
        });
      }
    } catch {
      // If geometry op fails on degenerate shape, keep original safely
      updatedList.push(terr);
    }
  }

  const newTerritory = {
    id: `poly_${ownerId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerId,
    ownerName: ownerName || '나',
    color: ownerColor,
    geometry: newGeometry,
    areaM2: claimedAreaM2,
    updatedAt: Date.now(),
    weekKey,
  };

  updatedList.push(newTerritory);

  return {
    territories: updatedList,
    claimedAreaM2,
    stolenAreaM2: Math.round(stolenAreaM2),
    stolenFrom: Array.from(stolenFromSet),
    newTerritory,
  };
}

/**
 * Convert territory list into MapLibre GeoJSON FeatureCollection
 */
export function polygonsToGeoJson(territories, myOwnerId) {
  const features = (territories || [])
    .filter((t) => t?.geometry)
    .map((t) => ({
      type: 'Feature',
      properties: {
        id: t.id,
        ownerId: t.ownerId,
        ownerName: t.ownerName || '러너',
        color: t.ownerId === myOwnerId ? MY_TERRITORY_COLOR : t.color || '#f43f5e',
        areaM2: t.areaM2 || 0,
        isMine: t.ownerId === myOwnerId ? 1 : 0,
        updatedAt: t.updatedAt || Date.now(),
      },
      geometry: t.geometry,
    }));

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Helper to generate an organic, realistic running-loop polygon around (lat, lng)
 */
export function createOrganicPolygon(centerLat, centerLng, radiusM, sides = 8, seed = 1) {
  const latDegPerM = 1 / 111320;
  const lngDegPerM = 1 / (111320 * Math.cos((centerLat * Math.PI) / 180));
  const ring = [];

  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides + seed * 0.4;
    const wobble = 0.72 + 0.45 * Math.abs(Math.sin(i * 1.9 + seed * 2.7));
    const r = radiusM * wobble;
    const lat = centerLat + Math.sin(angle) * r * latDegPerM;
    const lng = centerLng + Math.cos(angle) * r * lngDegPerM;
    ring.push([lng, lat]);
  }
  ring.push(ring[0]);

  const geom = {
    type: 'Polygon',
    coordinates: [ring],
  };
  return {
    geometry: geom,
    areaM2: computeGeoAreaM2(geom),
  };
}

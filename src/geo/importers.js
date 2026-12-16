import exifr from 'exifr';
import { cellsAlongSegment, cellKey, haversineMeters } from './fogStore';

function parseSinceTs(sinceDate) {
  if (!sinceDate) return 0;
  const t = new Date(`${sinceDate}T00:00:00`).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function compressPhotoFile(file, maxSide = 360) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// 1. Batch import phone photos via EXIF GPS + DateTimeOriginal with sinceDate filter!
export async function importPhotosWithExif(fileList, sinceDate = '') {
  const sinceTs = parseSinceTs(sinceDate);
  const files = Array.from(fileList || []);
  const points = [];
  const pins = [];
  let skippedNoGps = 0;
  let skippedBeforeDate = 0;

  for (const file of files) {
    try {
      const meta = await exifr.parse(file, ['latitude', 'longitude', 'DateTimeOriginal', 'CreateDate']);
      if (!meta || typeof meta.latitude !== 'number' || typeof meta.longitude !== 'number') {
        skippedNoGps += 1;
        continue;
      }

      const rawDate = meta.DateTimeOriginal || meta.CreateDate || new Date(file.lastModified);
      const photoDate = rawDate instanceof Date ? rawDate : new Date(rawDate);
      const photoTs = photoDate.getTime();
      if (sinceTs > 0 && !Number.isNaN(photoTs) && photoTs < sinceTs) {
        skippedBeforeDate += 1;
        continue;
      }

      const dateStr = !Number.isNaN(photoTs) ? photoDate.toISOString().slice(0, 10) : '';
      points.push({ lat: meta.latitude, lng: meta.longitude, date: dateStr });

      // Save up to 15 Polaroid photo pins per batch to keep storage fast
      if (pins.length < 15) {
        try {
          const dataUrl = await compressPhotoFile(file, 320);
          pins.push({
            id: Date.now() + Math.random(),
            lat: meta.latitude,
            lng: meta.longitude,
            dataUrl,
            memo: dateStr ? `${dateStr}의 기록` : '사진 기록',
            placeName: '사진첩 기록',
            date: dateStr || new Date().toISOString().slice(0, 10),
          });
        } catch {
          // still keep GPS point even if thumbnail fails
        }
      }
    } catch {
      skippedNoGps += 1;
    }
  }

  const cells = new Set();
  for (const pt of points) {
    cells.add(cellKey(pt.lat, pt.lng));
  }

  return {
    points,
    cells: Array.from(cells),
    pins,
    skippedNoGps,
    skippedBeforeDate,
  };
}

// Parse Google Maps geo string like "37.5445°, 127.0560°" or "geo:37.5445,127.0560"
function parseGeoString(str) {
  if (typeof str !== 'string') return null;
  const cleaned = str.replace(/^geo:/i, '').replace(/°/g, '');
  const parts = cleaned.split(',').map((s) => parseFloat(s.trim()));
  if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return { lat: parts[0], lng: parts[1] };
  }
  return null;
}

// 2. Import Google Maps Timeline JSON or Standard GPX file with sinceDate filter!
export async function importTimelineOrGpx(file, sinceDate = '') {
  const sinceTs = parseSinceTs(sinceDate);
  const text = await file.text();
  const rawPoints = [];

  if (file.name.toLowerCase().endsWith('.gpx') || text.trim().startsWith('<?xml') || text.includes('<gpx')) {
    const parser = new DOMParser();
    const xml = parser.parseFromString(text, 'application/xml');
    const trkpts = xml.querySelectorAll('trkpt, rtept, wpt');
    trkpts.forEach((node) => {
      const lat = parseFloat(node.getAttribute('lat'));
      const lng = parseFloat(node.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const timeEl = node.querySelector('time');
      const ts = timeEl?.textContent ? new Date(timeEl.textContent).getTime() : 0;
      if (sinceTs > 0 && ts > 0 && ts < sinceTs) return;
      rawPoints.push({ lat, lng, ts });
    });
  } else {
    // Google Maps Timeline JSON (supports 2024+ mobile export semanticSegments + legacy Records/Takeout)
    const json = JSON.parse(text);

    // Format A: New Google Timeline on-device JSON (`semanticSegments`)
    if (Array.isArray(json.semanticSegments)) {
      for (const seg of json.semanticSegments) {
        const segTs = seg.startTime ? new Date(seg.startTime).getTime() : 0;
        if (sinceTs > 0 && segTs > 0 && segTs < sinceTs) continue;

        if (Array.isArray(seg.timelinePath)) {
          for (const p of seg.timelinePath) {
            const pt = parseGeoString(p.point);
            if (pt) rawPoints.push({ ...pt, ts: segTs });
          }
        }
        if (seg.visit?.topCandidate?.placeLocation?.latLng) {
          const pt = parseGeoString(seg.visit.topCandidate.placeLocation.latLng);
          if (pt) rawPoints.push({ ...pt, ts: segTs });
        }
        if (seg.activity?.start?.latLng) {
          const pt = parseGeoString(seg.activity.start.latLng);
          if (pt) rawPoints.push({ ...pt, ts: segTs });
        }
        if (seg.activity?.end?.latLng) {
          const pt = parseGeoString(seg.activity.end.latLng);
          if (pt) rawPoints.push({ ...pt, ts: segTs });
        }
      }
    }

    // Format B: Legacy Google Takeout `locations` array
    if (Array.isArray(json.locations)) {
      for (const loc of json.locations) {
        const ts = loc.timestamp ? new Date(loc.timestamp).getTime() : Number(loc.timestampMs) || 0;
        if (sinceTs > 0 && ts > 0 && ts < sinceTs) continue;
        const lat = loc.latitudeE7 ? loc.latitudeE7 / 1e7 : loc.lat;
        const lng = loc.longitudeE7 ? loc.longitudeE7 / 1e7 : loc.lng;
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          rawPoints.push({ lat, lng, ts });
        }
      }
    }
  }

  // Group into clean continuous polylines + collect grid cells
  const cellSet = new Set();
  const segments = [];
  let currentSeg = [];
  let totalDistM = 0;

  for (let i = 0; i < rawPoints.length; i++) {
    const pt = rawPoints[i];
    if (currentSeg.length === 0) {
      currentSeg.push({ lat: pt.lat, lng: pt.lng, mode: 'import' });
      cellSet.add(cellKey(pt.lat, pt.lng));
      continue;
    }
    const prev = currentSeg[currentSeg.length - 1];
    const dist = haversineMeters(prev.lat, prev.lng, pt.lat, pt.lng);
    if (dist < 15) continue; // skip noisy duplicates

    if (dist > 1800) {
      segments.push(currentSeg);
      currentSeg = [{ lat: pt.lat, lng: pt.lng, mode: 'import' }];
      cellSet.add(cellKey(pt.lat, pt.lng));
    } else {
      currentSeg.push({ lat: pt.lat, lng: pt.lng, mode: 'import' });
      totalDistM += dist;
      cellsAlongSegment(prev.lat, prev.lng, pt.lat, pt.lng).forEach((k) => cellSet.add(k));
    }
  }
  if (currentSeg.length > 0) segments.push(currentSeg);

  return {
    pointCount: rawPoints.length,
    cells: Array.from(cellSet),
    segments,
    totalDistM,
    firstPoint: rawPoints[0] || null,
  };
}

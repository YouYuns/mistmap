import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { formatArea, MY_TERRITORY_COLOR, polygonsToGeoJson } from '../geo/polygonTurf';

// High-DPI (@2x Retina) CartoDB Dark Matter & Voyager tiles — crisp, zero API key, 60fps smooth
const RETINA_DUAL_STYLE = {
  version: 8,
  sources: {
    'carto-dark': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
    'carto-light': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: 'bg-fill',
      type: 'background',
      paint: { 'background-color': '#090d16' },
    },
    {
      id: 'layer-dark',
      type: 'raster',
      source: 'carto-dark',
      paint: { 'raster-opacity': 1, 'raster-fade-duration': 150 },
    },
    {
      id: 'layer-light',
      type: 'raster',
      source: 'carto-light',
      paint: { 'raster-opacity': 0, 'raster-fade-duration': 150 },
    },
  ],
};

function getPolygonCenter(geometry) {
  try {
    const ring =
      geometry.type === 'Polygon'
        ? geometry.coordinates[0]
        : geometry.type === 'MultiPolygon'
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
    return [sumLng / len, sumLat / len];
  } catch {
    return null;
  }
}

export default function HexRunMap({
  position,
  territories,
  myOwnerId,
  liveRunners = [],
  runPath,
  livePreviewGeom = null,
  isRunning,
  darkMap = true,
  simMode,
  followUser,
  onUserDrag,
  onMapTapSim,
  onTerritoryClick,
  mapRefOut,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const userMarkerRef = useRef(null);
  const startMarkerRef = useRef(null);
  const rivalMarkersRef = useRef([]);
  const labelMarkersRef = useRef([]);
  const loadedRef = useRef(false);
  const lastCameraPosRef = useRef(null);

  const propsRef = useRef({
    simMode,
    isRunning,
    onMapTapSim,
    onTerritoryClick,
    onUserDrag,
    territories,
    myOwnerId,
    runPath,
    livePreviewGeom,
    darkMap,
  });

  propsRef.current = {
    simMode,
    isRunning,
    onMapTapSim,
    onTerritoryClick,
    onUserDrag,
    territories,
    myOwnerId,
    runPath,
    livePreviewGeom,
    darkMap,
  };

  const syncGeoJson = () => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const {
      territories: curTerr,
      myOwnerId: curOwner,
      runPath: curPath,
      livePreviewGeom: curPreview,
    } = propsRef.current;

    const polySrc = map.getSource('poly-territories');
    if (polySrc) {
      polySrc.setData(polygonsToGeoJson(curTerr, curOwner));
    }

    const previewSrc = map.getSource('live-preview');
    if (previewSrc) {
      previewSrc.setData(
        curPreview
          ? {
              type: 'FeatureCollection',
              features: [{ type: 'Feature', properties: {}, geometry: curPreview }],
            }
          : { type: 'FeatureCollection', features: [] }
      );
    }

    const trailSrc = map.getSource('run-trail');
    if (trailSrc) {
      const coords = (curPath || []).map((p) => [p.lng, p.lat]);
      trailSrc.setData({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: coords.length >= 2 ? coords : [],
        },
      });
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: RETINA_DUAL_STYLE,
      center: [position.lng, position.lat],
      zoom: 15.2,
      pitch: 0,
      bearing: 0,
      minZoom: 10.5,
      maxZoom: 18.5,
      touchPitch: false,
      dragRotate: false,
      dragPan: {
        linearity: 0.18,
        maxSpeed: 1800,
        deceleration: 2100,
      },
      renderWorldCopies: false,
      fadeDuration: 120,
      attributionControl: false,
    });

    // Instantly pause GPS auto-follow when user drags/pans so the map NEVER fights your finger
    map.on('dragstart', () => {
      propsRef.current.onUserDrag?.();
    });

    map.on('load', () => {
      loadedRef.current = true;

      // Apply initial theme cleanly
      const isDark = propsRef.current.darkMap;
      map.setPaintProperty('layer-dark', 'raster-opacity', isDark ? 1 : 0);
      map.setPaintProperty('layer-light', 'raster-opacity', isDark ? 0 : 1);
      map.setPaintProperty('bg-fill', 'background-color', isDark ? '#090d16' : '#e8ecf2');

      // 1. Organic Polygon Territories with Double-Layer Neon Glow
      map.addSource('poly-territories', {
        type: 'geojson',
        data: polygonsToGeoJson(propsRef.current.territories, propsRef.current.myOwnerId),
      });

      map.addLayer({
        id: 'poly-territories-fill',
        type: 'fill',
        source: 'poly-territories',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': [
            'case',
            ['==', ['get', 'isMine'], 1],
            0.36,
            0.26,
          ],
        },
      });

      map.addLayer({
        id: 'poly-territories-glow',
        type: 'line',
        source: 'poly-territories',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'case',
            ['==', ['get', 'isMine'], 1],
            9,
            6,
          ],
          'line-opacity': 0.22,
          'line-blur': 4,
        },
      });

      map.addLayer({
        id: 'poly-territories-outline',
        type: 'line',
        source: 'poly-territories',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'case',
            ['==', ['get', 'isMine'], 1],
            2.6,
            2,
          ],
          'line-opacity': 0.95,
        },
      });

      // 2. Live Drawing Shape Preview while Running
      map.addSource('live-preview', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'live-preview-fill',
        type: 'fill',
        source: 'live-preview',
        paint: {
          'fill-color': '#10b981',
          'fill-opacity': 0.22,
        },
      });

      map.addLayer({
        id: 'live-preview-outline',
        type: 'line',
        source: 'live-preview',
        paint: {
          'line-color': '#6ee7b7',
          'line-width': 2.2,
          'line-dasharray': [3, 2],
          'line-opacity': 0.95,
        },
      });

      // 3. Glowing Run Trail
      map.addSource('run-trail', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } },
      });

      map.addLayer({
        id: 'run-trail-glow',
        type: 'line',
        source: 'run-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#34d399',
          'line-width': 12,
          'line-opacity': 0.3,
          'line-blur': 3,
        },
      });

      map.addLayer({
        id: 'run-trail-core',
        type: 'line',
        source: 'run-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 3.5,
          'line-opacity': 0.98,
        },
      });

      // Tap polygon territory to inspect
      map.on('click', 'poly-territories-fill', (e) => {
        const { simMode: s, isRunning: r, onTerritoryClick: cb, territories: curTerr } = propsRef.current;
        if (s && r) return;
        const feat = e.features?.[0];
        if (feat && cb) {
          const terrId = feat.properties.id;
          const info = (curTerr || []).find((t) => t.id === terrId);
          if (info) cb(info);
        }
      });

      syncGeoJson();
    });

    map.on('click', (e) => {
      const { simMode: s, isRunning: r, onMapTapSim: cb } = propsRef.current;
      if (s && r && cb) {
        cb(e.lngLat.lat, e.lngLat.lng);
      }
    });

    // Premium minimalist GPS pulse dot
    const runnerEl = document.createElement('div');
    runnerEl.innerHTML = `
      <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
        <div style="position:absolute;inset:2px;border-radius:9999px;background:rgba(16,185,129,0.28);animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>
        <div style="width:15px;height:15px;border-radius:9999px;background:#10b981;border:2.5px solid #ffffff;box-shadow:0 2px 12px rgba(16,185,129,0.85);"></div>
      </div>
    `;
    userMarkerRef.current = new Marker({ element: runnerEl })
      .setLngLat([position.lng, position.lat])
      .addTo(map);

    mapRef.current = map;
    if (mapRefOut) mapRefOut.current = map;

    return () => {
      userMarkerRef.current?.remove();
      startMarkerRef.current?.remove();
      rivalMarkersRef.current.forEach((m) => m.remove());
      labelMarkersRef.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  useEffect(() => {
    syncGeoJson();

    // Render subtle, non-blocking centroid owner pills on significant territories
    const map = mapRef.current;
    if (!map) return;

    labelMarkersRef.current.forEach((m) => m.remove());
    labelMarkersRef.current = [];

    (territories || [])
      .filter((t) => (t.areaM2 || 0) >= 1200)
      .slice(0, 16)
      .forEach((t) => {
        const center = getPolygonCenter(t.geometry);
        if (!center) return;
        const isMine = t.ownerId === myOwnerId;
        const accent = isMine ? MY_TERRITORY_COLOR : t.color || '#f43f5e';
        const el = document.createElement('div');
        el.style.pointerEvents = 'none';
        el.innerHTML = `
          <div style="display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:9999px;background:rgba(9,13,22,0.78);backdrop-filter:blur(8px);border:1px solid ${accent}66;box-shadow:0 4px 12px rgba(0,0,0,0.35);white-space:nowrap;">
            <span style="width:6px;height:6px;border-radius:9999px;background:${accent};"></span>
            <span style="font-size:10px;font-weight:700;color:#f8fafc;letter-spacing:-0.02em;">${isMine ? '내 영토' : t.ownerName}</span>
            <span style="font-size:9px;font-weight:600;color:#94a3b8;">${formatArea(t.areaM2)}</span>
          </div>
        `;
        const marker = new Marker({ element: el }).setLngLat(center).addTo(map);
        labelMarkersRef.current.push(marker);
      });
  }, [territories, myOwnerId, runPath, livePreviewGeom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    rivalMarkersRef.current.forEach((m) => m.remove());
    rivalMarkersRef.current = [];

    (liveRunners || []).forEach((r) => {
      const el = document.createElement('div');
      el.style.pointerEvents = 'none';
      el.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;">
          <div style="padding:2px 7px;border-radius:9999px;background:rgba(15,23,42,0.92);border:1px solid rgba(244,63,94,0.6);color:#fda4af;font-size:9px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);margin-bottom:3px;">
            ${r.name}
          </div>
          <div style="width:11px;height:11px;border-radius:9999px;background:#f43f5e;border:2px solid #ffffff;box-shadow:0 0 12px rgba(244,63,94,0.9);"></div>
        </div>
      `;
      const marker = new Marker({ element: el, anchor: 'bottom' })
        .setLngLat([r.lng, r.lat])
        .addTo(map);
      rivalMarkersRef.current.push(marker);
    });
  }, [liveRunners]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (isRunning && runPath && runPath.length > 0) {
      const startPt = runPath[0];
      if (!startMarkerRef.current) {
        const el = document.createElement('div');
        el.style.pointerEvents = 'none';
        el.innerHTML = `
          <div style="padding:3px 9px;border-radius:9999px;background:#090d16;color:#34d399;border:1px solid rgba(52,211,153,0.65);font-size:10px;font-weight:800;letter-spacing:-0.02em;box-shadow:0 4px 14px rgba(0,0,0,0.5);white-space:nowrap;">
            START
          </div>
        `;
        startMarkerRef.current = new Marker({ element: el, anchor: 'bottom' })
          .setLngLat([startPt.lng, startPt.lat])
          .addTo(map);
      } else {
        startMarkerRef.current.setLngLat([startPt.lng, startPt.lat]);
      }
    } else if (startMarkerRef.current) {
      startMarkerRef.current.remove();
      startMarkerRef.current = null;
    }
  }, [isRunning, runPath?.length > 0 ? runPath[0]?.lat : null]);

  // Smooth, non-fighting camera follow
  useEffect(() => {
    if (userMarkerRef.current && position) {
      userMarkerRef.current.setLngLat([position.lng, position.lat]);
    }
    if (followUser && mapRef.current && position) {
      const prev = lastCameraPosRef.current;
      const movedEnough =
        !prev ||
        Math.abs(prev.lat - position.lat) > 0.00003 ||
        Math.abs(prev.lng - position.lng) > 0.00003;
      if (movedEnough) {
        lastCameraPosRef.current = position;
        mapRef.current.easeTo({
          center: [position.lng, position.lat],
          duration: 650,
          easing: (t) => 1 - Math.pow(1 - t, 3),
        });
      }
    }
  }, [position, followUser]);

  // Instant 0ms Dark / Light crossfade (zero reload)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.setPaintProperty('layer-dark', 'raster-opacity', darkMap ? 1 : 0);
    map.setPaintProperty('layer-light', 'raster-opacity', darkMap ? 0 : 1);
    map.setPaintProperty('bg-fill', 'background-color', darkMap ? '#090d16' : '#e8ecf2');
  }, [darkMap]);

  return <div ref={containerRef} className="w-full h-full" />;
}

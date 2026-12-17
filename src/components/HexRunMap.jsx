import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { formatArea, MY_TERRITORY_COLOR, polygonsToGeoJson } from '../geo/polygonTurf';

// Build initial MapLibre style with GeoJSON sources & layers baked in from frame 0!
// This guarantees territories, live polygon preview, and run trail ALWAYS render immediately
// without ever being blocked by slow remote raster tiles!
function createInitialStyle(initialGeoJson, darkMap) {
  return {
    version: 8,
    sources: {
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
      'poly-territories': {
        type: 'geojson',
        data: initialGeoJson,
      },
      'live-preview': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
      'run-trail': {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } },
      },
    },
    layers: [
      {
        id: 'bg-fill',
        type: 'background',
        paint: { 'background-color': darkMap ? '#0f1320' : '#f2f4f7' },
      },
      {
        id: 'layer-light',
        type: 'raster',
        source: 'carto-light',
        paint: { 'raster-opacity': darkMap ? 0 : 1, 'raster-fade-duration': 120 },
      },
      {
        id: 'layer-dark',
        type: 'raster',
        source: 'carto-dark',
        paint: { 'raster-opacity': darkMap ? 1 : 0, 'raster-fade-duration': 120 },
      },
      // 1. Territory Polygons
      {
        id: 'poly-territories-fill',
        type: 'fill',
        source: 'poly-territories',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': ['case', ['==', ['get', 'isMine'], 1], 0.34, 0.25],
        },
      },
      {
        id: 'poly-territories-outline',
        type: 'line',
        source: 'poly-territories',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['==', ['get', 'isMine'], 1], 3, 2.2],
          'line-opacity': 0.95,
        },
      },
      // 2. Live Drawing Polygon Preview while Running
      {
        id: 'live-preview-fill',
        type: 'fill',
        source: 'live-preview',
        paint: {
          'fill-color': MY_TERRITORY_COLOR,
          'fill-opacity': 0.24,
        },
      },
      {
        id: 'live-preview-outline',
        type: 'line',
        source: 'live-preview',
        paint: {
          'line-color': MY_TERRITORY_COLOR,
          'line-width': 2.5,
          'line-dasharray': [3, 2],
          'line-opacity': 0.95,
        },
      },
      // 3. Crisp Running Trail
      {
        id: 'run-trail-glow',
        type: 'line',
        source: 'run-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': MY_TERRITORY_COLOR,
          'line-width': 10,
          'line-opacity': 0.28,
        },
      },
      {
        id: 'run-trail-core',
        type: 'line',
        source: 'run-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': MY_TERRITORY_COLOR,
          'line-width': 4,
          'line-opacity': 1,
        },
      },
    ],
  };
}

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
  darkMap = false,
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
  const styleReadyRef = useRef(false);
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
    if (!map) return;
    const {
      territories: curTerr,
      myOwnerId: curOwner,
      runPath: curPath,
      livePreviewGeom: curPreview,
    } = propsRef.current;

    try {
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
    } catch {
      // ignore if style is mid-init; style.load will re-sync
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialGeo = polygonsToGeoJson(propsRef.current.territories, propsRef.current.myOwnerId);
    const map = new MapLibreMap({
      container: containerRef.current,
      style: createInitialStyle(initialGeo, propsRef.current.darkMap),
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

    map.on('dragstart', () => {
      propsRef.current.onUserDrag?.();
    });

    map.on('style.load', () => {
      styleReadyRef.current = true;
      syncGeoJson();
    });

    map.on('load', () => {
      styleReadyRef.current = true;
      syncGeoJson();
    });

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

    map.on('click', (e) => {
      const { simMode: s, isRunning: r, onMapTapSim: cb } = propsRef.current;
      if (s && r && cb) {
        cb(e.lngLat.lat, e.lngLat.lng);
      }
    });

    // Clean WillU Violet-Indigo GPS pulse dot
    const runnerEl = document.createElement('div');
    runnerEl.innerHTML = `
      <div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
        <div style="position:absolute;inset:2px;border-radius:9999px;background:rgba(108,92,231,0.26);animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>
        <div style="width:16px;height:16px;border-radius:9999px;background:#6C5CE7;border:3px solid #ffffff;box-shadow:0 3px 12px rgba(108,92,231,0.55);"></div>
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
      styleReadyRef.current = false;
    };
  }, []);

  useEffect(() => {
    syncGeoJson();

    const map = mapRef.current;
    if (!map) return;

    labelMarkersRef.current.forEach((m) => m.remove());
    labelMarkersRef.current = [];

    (territories || [])
      .filter((t) => (t.areaM2 || 0) >= 300)
      .slice(0, 16)
      .forEach((t) => {
        const center = getPolygonCenter(t.geometry);
        if (!center) return;
        const isMine = t.ownerId === myOwnerId;
        const accent = isMine ? MY_TERRITORY_COLOR : t.color || '#FF6B81';
        const el = document.createElement('div');
        el.style.pointerEvents = 'none';
        el.innerHTML = `
          <div style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:9999px;background:rgba(255,255,255,0.94);border:1px solid rgba(25,31,40,0.08);box-shadow:0 4px 14px rgba(25,31,40,0.12);white-space:nowrap;">
            <span style="width:7px;height:7px;border-radius:9999px;background:${accent};"></span>
            <span style="font-size:10px;font-weight:700;color:#191F28;letter-spacing:-0.02em;">${isMine ? '내 영토' : t.ownerName}</span>
            <span style="font-size:9px;font-weight:600;color:#6B7684;">${formatArea(t.areaM2)}</span>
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
          <div style="padding:3px 8px;border-radius:9999px;background:#ffffff;border:1px solid rgba(255,107,129,0.4);color:#E11D48;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(25,31,40,0.15);margin-bottom:3px;">
            ${r.name}
          </div>
          <div style="width:12px;height:12px;border-radius:9999px;background:#FF6B81;border:2.5px solid #ffffff;box-shadow:0 2px 10px rgba(255,107,129,0.6);"></div>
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
          <div style="padding:4px 10px;border-radius:9999px;background:#191F28;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:0.02em;box-shadow:0 4px 14px rgba(25,31,40,0.3);white-space:nowrap;">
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
          duration: 600,
          easing: (t) => 1 - Math.pow(1 - t, 3),
        });
      }
    }
  }, [position, followUser]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    try {
      map.setPaintProperty('layer-dark', 'raster-opacity', darkMap ? 1 : 0);
      map.setPaintProperty('layer-light', 'raster-opacity', darkMap ? 0 : 1);
      map.setPaintProperty('bg-fill', 'background-color', darkMap ? '#0f1320' : '#f2f4f7');
    } catch {
      // ignore if style not ready
    }
  }, [darkMap]);

  return <div ref={containerRef} className="w-full h-full" />;
}

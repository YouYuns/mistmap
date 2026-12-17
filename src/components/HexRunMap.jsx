import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { polygonsToGeoJson } from '../geo/polygonTurf';

const RELIABLE_OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function applyMapTheme(map, darkMap) {
  if (!map || !map.getLayer('osm-tiles')) return;
  if (darkMap) {
    map.setPaintProperty('osm-tiles', 'raster-saturation', -0.68);
    map.setPaintProperty('osm-tiles', 'raster-brightness-max', 0.4);
    map.setPaintProperty('osm-tiles', 'raster-contrast', 0.28);
  } else {
    map.setPaintProperty('osm-tiles', 'raster-saturation', 0);
    map.setPaintProperty('osm-tiles', 'raster-brightness-max', 1);
    map.setPaintProperty('osm-tiles', 'raster-contrast', 0);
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
  onMapTapSim,
  onTerritoryClick,
  mapRefOut,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const userMarkerRef = useRef(null);
  const startMarkerRef = useRef(null);
  const rivalMarkersRef = useRef([]);
  const loadedRef = useRef(false);
  const propsRef = useRef({
    simMode,
    isRunning,
    onMapTapSim,
    onTerritoryClick,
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
      style: RELIABLE_OSM_STYLE,
      center: [position.lng, position.lat],
      zoom: 15.2,
      pitch: 0,
      bearing: 0,
      minZoom: 10,
      maxZoom: 18.5,
      attributionControl: false,
    });

    map.on('load', () => {
      loadedRef.current = true;
      applyMapTheme(map, propsRef.current.darkMap);

      // 1. Organic Polygon Territories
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
            0.44,
            0.34,
          ],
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
            3.2,
            2.4,
          ],
          'line-opacity': 0.96,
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
          'fill-color': '#34d399',
          'fill-opacity': 0.24,
        },
      });

      map.addLayer({
        id: 'live-preview-outline',
        type: 'line',
        source: 'live-preview',
        paint: {
          'line-color': '#6ee7b7',
          'line-width': 2.5,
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
          'line-color': '#22d3ee',
          'line-width': 11,
          'line-opacity': 0.35,
        },
      });

      map.addLayer({
        id: 'run-trail-core',
        type: 'line',
        source: 'run-trail',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 4,
          'line-opacity': 0.98,
        },
      });

      // Tap any polygon territory to inspect owner & exact m² area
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

    const runnerEl = document.createElement('div');
    runnerEl.innerHTML = `
      <div style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;">
        <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(52,211,153,0.35);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></div>
        <div style="width:16px;height:16px;border-radius:9999px;background:#10b981;border:3px solid #ffffff;box-shadow:0 0 16px rgba(16,185,129,0.95);"></div>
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
      rivalMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  useEffect(() => {
    syncGeoJson();
  }, [territories, myOwnerId, runPath, livePreviewGeom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    rivalMarkersRef.current.forEach((m) => m.remove());
    rivalMarkersRef.current = [];

    (liveRunners || []).forEach((r) => {
      const el = document.createElement('div');
      el.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;">
          <div style="padding:2px 6px;border-radius:9999px;background:rgba(244,63,94,0.95);color:#fff;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.45);margin-bottom:2px;">
            🏃 ${r.name}
          </div>
          <div style="width:12px;height:12px;border-radius:9999px;background:#f43f5e;border:2px solid #ffffff;box-shadow:0 0 10px rgba(244,63,94,0.9);"></div>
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
        el.innerHTML = `
          <div style="padding:3px 8px;border-radius:9999px;background:#0f172a;color:#34d399;border:1.5px solid #34d399;font-size:10px;font-weight:900;box-shadow:0 4px 12px rgba(0,0,0,0.5);white-space:nowrap;">
            🏁 출발지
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
      mapRef.current.easeTo({ center: [position.lng, position.lat], duration: 350 });
    }
  }, [position, followUser]);

  useEffect(() => {
    if (mapRef.current && loadedRef.current) {
      applyMapTheme(mapRef.current, darkMap);
    }
  }, [darkMap]);

  return <div ref={containerRef} className="w-full h-full" />;
}

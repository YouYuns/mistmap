import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { territoriesToGeoJson } from '../geo/hexGrid';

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

export default function HexRunMap({
  position,
  territories,
  myOwnerId,
  liveRunners = [],
  runPath,
  isRunning,
  darkMap = true,
  simMode,
  followUser,
  onMapTapSim,
  onHexClick,
  mapRefOut,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const userMarkerRef = useRef(null);
  const startMarkerRef = useRef(null);
  const rivalMarkersRef = useRef([]);
  const loadedRef = useRef(false);
  const propsRef = useRef({ simMode, isRunning, onMapTapSim, onHexClick, territories, myOwnerId, runPath });

  propsRef.current = { simMode, isRunning, onMapTapSim, onHexClick, territories, myOwnerId, runPath };

  const syncGeoJson = () => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const { territories: curTerr, myOwnerId: curOwner, runPath: curPath } = propsRef.current;

    const hexSrc = map.getSource('hex-territories');
    if (hexSrc) {
      hexSrc.setData(territoriesToGeoJson(curTerr, curOwner));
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

      map.addSource('hex-territories', {
        type: 'geojson',
        data: territoriesToGeoJson(propsRef.current.territories, propsRef.current.myOwnerId),
      });

      map.addLayer({
        id: 'hex-territories-fill',
        type: 'fill',
        source: 'hex-territories',
        paint: {
          'fill-color': [
            'case',
            ['==', ['get', 'isMine'], 1],
            '#10b981',
            '#f43f5e',
          ],
          'fill-opacity': [
            'case',
            ['==', ['get', 'isMine'], 1],
            0.44,
            0.35,
          ],
        },
      });

      map.addLayer({
        id: 'hex-territories-outline',
        type: 'line',
        source: 'hex-territories',
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'isMine'], 1],
            '#34d399',
            '#fb7185',
          ],
          'line-width': 2.4,
          'line-opacity': 0.95,
        },
      });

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

      // Click on a hexagon to inspect its owner!
      map.on('click', 'hex-territories-fill', (e) => {
        const { simMode: s, isRunning: r, onHexClick: cb, territories: curTerr } = propsRef.current;
        if (s && r) return; // prioritize tap-to-jog while simulating
        const feat = e.features?.[0];
        if (feat && cb) {
          const hexId = feat.properties.id;
          const info = curTerr[hexId];
          if (info) {
            cb({ hexId, ...info });
          }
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
  }, [territories, myOwnerId, runPath]);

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

  // Apply sleek INTVL/Strava dark-mode tint to OSM raster tiles cleanly via MapLibre paint!
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (darkMap) {
      map.setPaintProperty('osm-tiles', 'raster-saturation', -0.65);
      map.setPaintProperty('osm-tiles', 'raster-brightness-max', 0.42);
      map.setPaintProperty('osm-tiles', 'raster-contrast', 0.25);
    } else {
      map.setPaintProperty('osm-tiles', 'raster-saturation', 0);
      map.setPaintProperty('osm-tiles', 'raster-brightness-max', 1);
      map.setPaintProperty('osm-tiles', 'raster-contrast', 0);
    }
  }, [darkMap]);

  return <div ref={containerRef} className="w-full h-full" />;
}

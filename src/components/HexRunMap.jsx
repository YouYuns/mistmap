import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { territoriesToGeoJson } from '../geo/hexGrid';

export default function HexRunMap({
  position,
  territories,
  myOwnerId,
  runPath,
  isRunning,
  is3D,
  simMode,
  followUser,
  onMapTapSim,
  mapRefOut,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const userMarkerRef = useRef(null);
  const startMarkerRef = useRef(null);
  const loadedRef = useRef(false);
  const propsRef = useRef({ simMode, isRunning, onMapTapSim });

  propsRef.current = { simMode, isRunning, onMapTapSim };

  const syncGeoJson = () => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const hexSrc = map.getSource('hex-territories');
    if (hexSrc) {
      hexSrc.setData(territoriesToGeoJson(territories, myOwnerId));
    }

    const trailSrc = map.getSource('run-trail');
    if (trailSrc) {
      const coords = (runPath || []).map((p) => [p.lng, p.lat]);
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
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [position.lng, position.lat],
      zoom: 15.2,
      pitch: is3D ? 42 : 0,
      bearing: 0,
      minZoom: 10,
      maxZoom: 18.5,
      attributionControl: false,
    });

    map.on('load', () => {
      loadedRef.current = true;

      map.addSource('hex-territories', {
        type: 'geojson',
        data: territoriesToGeoJson(territories, myOwnerId),
      });

      // Translucent neon hex territory fill (Emerald = Mine, Coral-Rose = Rival)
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
            0.38,
            0.3,
          ],
        },
      });

      // Crisp glowing hex outline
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
          'line-width': 2.2,
          'line-opacity': 0.9,
        },
      });

      // Live running trail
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
          'line-width': 10,
          'line-opacity': 0.28,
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
          'line-opacity': 0.95,
        },
      });

      syncGeoJson();
    });

    map.on('click', (e) => {
      const { simMode: s, isRunning: r, onMapTapSim: cb } = propsRef.current;
      if (s && r && cb) {
        cb(e.lngLat.lat, e.lngLat.lng);
      }
    });

    // Live Runner Beacon Marker
    const runnerEl = document.createElement('div');
    runnerEl.innerHTML = `
      <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
        <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(16,185,129,0.28);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></div>
        <div style="width:16px;height:16px;border-radius:9999px;background:#10b981;border:3px solid #ffffff;box-shadow:0 0 14px rgba(16,185,129,0.9);"></div>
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
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  // Update GeoJSON layers whenever territories or active run trail changes
  useEffect(() => {
    syncGeoJson();
  }, [territories, myOwnerId, runPath]);

  // Show start-point flag while running so runner knows where to close the Loop!
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (isRunning && runPath && runPath.length > 0) {
      const startPt = runPath[0];
      if (!startMarkerRef.current) {
        const el = document.createElement('div');
        el.innerHTML = `
          <div style="padding:3px 7px;border-radius:9999px;background:#0f172a;color:#34d399;border:1.5px solid #34d399;font-size:10px;font-weight:900;box-shadow:0 4px 12px rgba(0,0,0,0.45);white-space:nowrap;">
            🏁 출발지 (돌아오면 루프!)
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

  // Move runner marker & follow camera
  useEffect(() => {
    if (userMarkerRef.current && position) {
      userMarkerRef.current.setLngLat([position.lng, position.lat]);
    }
    if (followUser && mapRef.current && position) {
      mapRef.current.easeTo({ center: [position.lng, position.lat], duration: 350 });
    }
  }, [position, followUser]);

  // Toggle 3D pitch smoothly
  useEffect(() => {
    mapRef.current?.easeTo({ pitch: is3D ? 42 : 0, duration: 500 });
  }, [is3D]);

  return <div ref={containerRef} className="w-full h-full" />;
}

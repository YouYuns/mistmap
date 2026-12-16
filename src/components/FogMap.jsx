import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { AIRPORTS, cellCenter } from '../geo/fogStore';
import { LANDMARKS } from '../geo/landmarks';
import { MIST_THEMES } from '../geo/missions';

const REVEAL_RADIUS_M = 58;

function buildThemeMistPattern(ctx, theme) {
  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');

  tctx.fillStyle = theme.baseRgba;
  tctx.fillRect(0, 0, size, size);

  const wisps = [
    { x: 34, y: 44, rx: 98, ry: 54, col: theme.wisp1 },
    { x: 170, y: 38, rx: 112, ry: 60, col: theme.wisp2 },
    { x: 104, y: 150, rx: 122, ry: 68, col: theme.wisp1 },
    { x: 224, y: 196, rx: 95, ry: 56, col: theme.wisp2 },
    { x: 56, y: 222, rx: 90, ry: 50, col: theme.wisp1 },
  ];

  for (const w of wisps) {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = w.x + ox;
        const py = w.y + oy;
        tctx.save();
        tctx.translate(px, py);
        tctx.scale(1, w.ry / w.rx);
        const g = tctx.createRadialGradient(0, 0, 2, 0, 0, w.rx);
        g.addColorStop(0, w.col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        tctx.fillStyle = g;
        tctx.beginPath();
        tctx.arc(0, 0, w.rx, 0, Math.PI * 2);
        tctx.fill();
        tctx.restore();
      }
    }
  }

  return ctx.createPattern(tile, 'repeat');
}

export default function FogMap({
  position,
  cells,
  paths,
  flights,
  unlockedLandmarks,
  photoPins,
  mistThemeId = 'midnight',
  is3D = true,
  walkMode,
  followUser,
  onMapTapWalk,
  onSelectPhotoPin,
  mapRefOut,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const maskCanvasRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const patternCacheRef = useRef({ id: null, pattern: null });
  const markersRef = useRef([]);
  const driftRef = useRef(0);

  const stateRef = useRef({
    position,
    cells,
    paths,
    flights,
    unlockedLandmarks,
    mistThemeId,
    walkMode,
  });

  stateRef.current = {
    position,
    cells,
    paths,
    flights,
    unlockedLandmarks,
    mistThemeId,
    walkMode,
  };

  const redrawFog = () => {
    const map = mapInstanceRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    if (!maskCanvasRef.current) {
      maskCanvasRef.current = document.createElement('canvas');
    }
    const mask = maskCanvasRef.current;
    if (mask.width !== w || mask.height !== h) {
      mask.width = w;
      mask.height = h;
    }

    const ctx = canvas.getContext('2d');
    const mctx = mask.getContext('2d');

    const {
      paths: curPaths,
      cells: curCells,
      position: curPos,
      flights: curFlights,
      unlockedLandmarks: curUnlocked,
      mistThemeId: curThemeId,
    } = stateRef.current;

    const theme = MIST_THEMES[curThemeId] || MIST_THEMES.midnight;
    if (patternCacheRef.current.id !== theme.id) {
      patternCacheRef.current = { id: theme.id, pattern: buildThemeMistPattern(ctx, theme) };
    }

    const center = map.getCenter();
    const zoom = map.getZoom();
    const metersPerPixel = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, zoom);
    const radiusPx = Math.max(11, REVEAL_RADIUS_M / Math.max(0.05, metersPerPixel));

    // 1. Offscreen GPU-Feathered Gaussian Blur Reveal Mask
    mctx.clearRect(0, 0, w, h);
    mctx.save();
    const blurPx = Math.max(9, Math.min(26, radiusPx * 0.48));
    mctx.filter = `blur(${blurPx}px)`;
    mctx.strokeStyle = '#ffffff';
    mctx.fillStyle = '#ffffff';
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';
    mctx.lineWidth = radiusPx * 2.05;

    for (const seg of curPaths) {
      if (!seg || seg.length === 0) continue;
      mctx.beginPath();
      for (let i = 0; i < seg.length; i++) {
        const pt = map.project([seg[i].lng, seg[i].lat]);
        if (i === 0) mctx.moveTo(pt.x, pt.y);
        else mctx.lineTo(pt.x, pt.y);
      }
      if (seg.length === 1) {
        const pt = map.project([seg[0].lng, seg[0].lat]);
        mctx.lineTo(pt.x + 0.1, pt.y + 0.1);
      }
      mctx.stroke();
    }

    if (curPaths.length === 0) {
      for (const k of curCells) {
        const { lat, lng } = cellCenter(k);
        const pt = map.project([lng, lat]);
        mctx.beginPath();
        mctx.arc(pt.x, pt.y, radiusPx, 0, Math.PI * 2);
        mctx.fill();
      }
    }

    if (curPos) {
      const pt = map.project([curPos.lng, curPos.lat]);
      mctx.beginPath();
      mctx.arc(pt.x, pt.y, radiusPx * 1.18, 0, Math.PI * 2);
      mctx.fill();
    }

    for (const fl of curFlights) {
      const a1 = AIRPORTS.find((a) => a.code === fl.from);
      const a2 = AIRPORTS.find((a) => a.code === fl.to);
      if (a1) {
        const p1 = map.project([a1.lng, a1.lat]);
        mctx.beginPath();
        mctx.arc(p1.x, p1.y, Math.max(24, radiusPx * 1.6), 0, Math.PI * 2);
        mctx.fill();
      }
      if (a2) {
        const p2 = map.project([a2.lng, a2.lat]);
        mctx.beginPath();
        mctx.arc(p2.x, p2.y, Math.max(24, radiusPx * 1.6), 0, Math.PI * 2);
        mctx.fill();
      }
    }
    mctx.restore();

    // 2. Render Alive Drifting Dual-Layer Cloud Mist & Melt Away Mask
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const originPt = map.project([127.0, 37.5]);
    const drift = driftRef.current;

    // Layer 1: world-anchored + gentle horizontal drift
    ctx.save();
    ctx.translate((originPt.x + drift) % 256, (originPt.y + drift * 0.35) % 256);
    ctx.fillStyle = patternCacheRef.current.pattern;
    ctx.fillRect(-256, -256, w + 512, h + 512);
    ctx.restore();

    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, 0, 0, w, h);

    // 3. Draw Landmarks, Flight Arcs & User Beacon OVER Fog
    ctx.globalCompositeOperation = 'source-over';

    const unlockedSet = new Set(curUnlocked || []);
    for (const lm of LANDMARKS) {
      const pt = map.project([lm.lng, lm.lat]);
      if (pt.x < -40 || pt.x > w + 40 || pt.y < -40 || pt.y > h + 40) continue;
      const isUnlocked = unlockedSet.has(lm.id);
      if (!isUnlocked && zoom < 12.5) continue;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isUnlocked ? 14 : 9, 0, Math.PI * 2);
      ctx.fillStyle = isUnlocked ? '#ffffff' : 'rgba(15, 23, 42, 0.72)';
      ctx.strokeStyle = isUnlocked ? '#10b981' : 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = isUnlocked ? 2.5 : 1.5;
      if (isUnlocked) {
        ctx.shadowColor = 'rgba(16, 185, 129, 0.45)';
        ctx.shadowBlur = 10;
      }
      ctx.fill();
      ctx.stroke();

      if (isUnlocked) {
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lm.emoji, pt.x, pt.y + 1);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (zoom >= 12.5 || isUnlocked) {
        ctx.font = isUnlocked ? '700 11px Pretendard, sans-serif' : '600 10px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = isUnlocked ? '#ffffff' : 'rgba(226, 232, 240, 0.78)';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 5;
        ctx.fillText(lm.name, pt.x, pt.y + (isUnlocked ? 24 : 18));
      }
      ctx.restore();
    }

    // Flight Arcs
    for (const fl of curFlights) {
      const a1 = AIRPORTS.find((a) => a.code === fl.from);
      const a2 = AIRPORTS.find((a) => a.code === fl.to);
      if (!a1 || !a2) continue;
      const p1 = map.project([a1.lng, a1.lat]);
      const p2 = map.project([a2.lng, a2.lat]);
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const ctrlX = mx - (p2.y - p1.y) * 0.14;
      const ctrlY = my + (p2.x - p1.x) * 0.14 - Math.min(64, distPx * 0.14);

      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Crisp Apple-Maps-style User Beacon
    if (curPos) {
      const pt = map.project([curPos.lng, curPos.lat]);
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#3b82f6';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  };

  useEffect(() => {
    if (!containerRef.current || mapInstanceRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [position.lng, position.lat],
      zoom: 15,
      pitch: is3D ? 42 : 0,
      bearing: 0,
      minZoom: 4.5,
      maxZoom: 18.5,
      attributionControl: false,
    });

    map.on('move', redrawFog);
    map.on('zoom', redrawFog);
    map.on('rotate', redrawFog);
    map.on('pitch', redrawFog);
    map.on('resize', redrawFog);
    map.on('load', redrawFog);

    map.on('click', (e) => {
      if (stateRef.current.walkMode && onMapTapWalk) {
        onMapTapWalk(e.lngLat.lat, e.lngLat.lng);
      }
    });

    mapInstanceRef.current = map;
    if (mapRefOut) mapRefOut.current = map;

    // Gentle living cloud drift animation (~15fps subtle movement, ultra low battery!)
    const driftTimer = setInterval(() => {
      driftRef.current = (driftRef.current + 0.45) % 256;
      redrawFog();
    }, 66);

    return () => {
      clearInterval(driftTimer);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Toggle 2D / 3D pitch smoothly
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.easeTo({ pitch: is3D ? 42 : 0, duration: 550 });
  }, [is3D]);

  // Interactive Polaroid Photo Pins above the fog canvas
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    (photoPins || []).forEach((pin) => {
      const el = document.createElement('div');
      el.style.zIndex = '460';
      el.innerHTML = `
        <div style="position:relative;width:46px;background:#ffffff;padding:3px 3px 9px 3px;border-radius:8px;box-shadow:0 10px 24px rgba(0,0,0,0.52);border:1.5px solid rgba(255,255,255,0.95);cursor:pointer;">
          <img src="${pin.dataUrl}" style="width:40px;height:36px;object-fit:cover;border-radius:5px;display:block;background:#e2e8f0;" />
          <div style="position:absolute;left:50%;bottom:-6px;transform:translateX(-50%) rotate(45deg);width:10px;height:10px;background:#ffffff;box-shadow:3px 3px 6px rgba(0,0,0,0.22);"></div>
        </div>
      `;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectPhotoPin?.(pin);
      });

      const marker = new Marker({ element: el, anchor: 'bottom' })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map);
      markersRef.current.push(marker);
    });
  }, [photoPins, onSelectPhotoPin]);

  useEffect(() => {
    redrawFog();
    if (followUser && mapInstanceRef.current && position) {
      mapInstanceRef.current.easeTo({ center: [position.lng, position.lat], duration: 350 });
    }
  }, [position, cells, paths, flights, unlockedLandmarks, mistThemeId, followUser]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full z-0" />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-[400]"
      />
    </div>
  );
}

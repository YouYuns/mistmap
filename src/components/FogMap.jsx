import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { AIRPORTS, cellCenter } from '../geo/fogStore';
import { LANDMARKS } from '../geo/landmarks';

const REVEAL_RADIUS_M = 58;

// Generate an organic, subtle atmospheric mist texture (not harsh cartoon puffs)
function createOrganicMistPattern(ctx) {
  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');

  // Translucent twilight mist so real map contours (Han River, roads) subtly peek through!
  tctx.fillStyle = 'rgba(13, 19, 34, 0.62)';
  tctx.fillRect(0, 0, size, size);

  // Soft low-contrast organic mist wisps (seamless wrap)
  const wisps = [
    { x: 32, y: 48, rx: 95, ry: 52, a: 0.09 },
    { x: 168, y: 36, rx: 110, ry: 60, a: 0.08 },
    { x: 102, y: 152, rx: 120, ry: 65, a: 0.1 },
    { x: 224, y: 196, rx: 92, ry: 54, a: 0.08 },
    { x: 54, y: 220, rx: 88, ry: 48, a: 0.07 },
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
        g.addColorStop(0, `rgba(210, 226, 248, ${w.a})`);
        g.addColorStop(0.6, `rgba(148, 175, 215, ${w.a * 0.35})`);
        g.addColorStop(1, 'rgba(13, 19, 34, 0)');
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
  const patternRef = useRef(null);
  const photoLayerRef = useRef(null);

  const stateRef = useRef({
    position,
    cells,
    paths,
    flights,
    unlockedLandmarks,
    walkMode,
  });

  stateRef.current = {
    position,
    cells,
    paths,
    flights,
    unlockedLandmarks,
    walkMode,
  };

  const redrawFog = () => {
    const map = mapInstanceRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return;

    const size = map.getSize();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.floor(size.x * dpr);
    const ch = Math.floor(size.y * dpr);

    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    // Offscreen mask canvas for GPU-feathered Gaussian blur fog clearing!
    if (!maskCanvasRef.current) {
      maskCanvasRef.current = document.createElement('canvas');
    }
    const mask = maskCanvasRef.current;
    if (mask.width !== size.x || mask.height !== size.y) {
      mask.width = Math.max(1, size.x);
      mask.height = Math.max(1, size.y);
    }

    const ctx = canvas.getContext('2d');
    const mctx = mask.getContext('2d');
    if (!patternRef.current) {
      patternRef.current = createOrganicMistPattern(ctx);
    }

    const centerLat = map.getCenter().lat;
    const zoom = map.getZoom();
    const metersPerPixel = (156543.03392 * Math.cos((centerLat * Math.PI) / 180)) / Math.pow(2, zoom);
    const radiusPx = Math.max(11, REVEAL_RADIUS_M / Math.max(0.05, metersPerPixel));

    const {
      paths: curPaths,
      cells: curCells,
      position: curPos,
      flights: curFlights,
      unlockedLandmarks: curUnlocked,
    } = stateRef.current;

    // 1. Paint smooth blurred reveal mask on offscreen canvas (ZERO harsh circular holes!)
    mctx.clearRect(0, 0, mask.width, mask.height);
    mctx.save();
    const blurPx = Math.max(8, Math.min(24, radiusPx * 0.45));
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
        const pt = map.latLngToContainerPoint([seg[i].lat, seg[i].lng]);
        if (i === 0) mctx.moveTo(pt.x, pt.y);
        else mctx.lineTo(pt.x, pt.y);
      }
      if (seg.length === 1) {
        const pt = map.latLngToContainerPoint([seg[0].lat, seg[0].lng]);
        mctx.lineTo(pt.x + 0.1, pt.y + 0.1);
      }
      mctx.stroke();
    }

    if (curPaths.length === 0) {
      for (const k of curCells) {
        const { lat, lng } = cellCenter(k);
        const pt = map.latLngToContainerPoint([lat, lng]);
        mctx.beginPath();
        mctx.arc(pt.x, pt.y, radiusPx, 0, Math.PI * 2);
        mctx.fill();
      }
    }

    if (curPos) {
      const pt = map.latLngToContainerPoint([curPos.lat, curPos.lng]);
      mctx.beginPath();
      mctx.arc(pt.x, pt.y, radiusPx * 1.15, 0, Math.PI * 2);
      mctx.fill();
    }

    for (const fl of curFlights) {
      const a1 = AIRPORTS.find((a) => a.code === fl.from);
      const a2 = AIRPORTS.find((a) => a.code === fl.to);
      if (a1) {
        const p1 = map.latLngToContainerPoint([a1.lat, a1.lng]);
        mctx.beginPath();
        mctx.arc(p1.x, p1.y, Math.max(24, radiusPx * 1.6), 0, Math.PI * 2);
        mctx.fill();
      }
      if (a2) {
        const p2 = map.latLngToContainerPoint([a2.lat, a2.lng]);
        mctx.beginPath();
        mctx.arc(p2.x, p2.y, Math.max(24, radiusPx * 1.6), 0, Math.PI * 2);
        mctx.fill();
      }
    }
    mctx.restore();

    // 2. Render Organic Translucent Mist onto main canvas & melt away the blurred mask
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.x, size.y);

    const originPt = map.latLngToContainerPoint([37.5, 127.0]);
    ctx.save();
    ctx.translate(originPt.x % 256, originPt.y % 256);
    ctx.fillStyle = patternRef.current;
    ctx.fillRect(-256, -256, size.x + 512, size.y + 512);
    ctx.restore();

    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, 0, 0, size.x, size.y);

    // 3. Draw Clean, Refined Map Markers OVER Fog
    ctx.globalCompositeOperation = 'source-over';

    // Unlocked & nearby Landmarks (minimal, refined pins)
    const unlockedSet = new Set(curUnlocked || []);
    for (const lm of LANDMARKS) {
      const pt = map.latLngToContainerPoint([lm.lat, lm.lng]);
      if (pt.x < -40 || pt.x > size.x + 40 || pt.y < -40 || pt.y > size.y + 40) continue;
      const isUnlocked = unlockedSet.has(lm.id);
      if (!isUnlocked && zoom < 13) continue;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isUnlocked ? 14 : 9, 0, Math.PI * 2);
      ctx.fillStyle = isUnlocked ? '#ffffff' : 'rgba(15, 23, 42, 0.72)';
      ctx.strokeStyle = isUnlocked ? '#10b981' : 'rgba(255, 255, 255, 0.32)';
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
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (zoom >= 13 || isUnlocked) {
        ctx.font = isUnlocked ? '700 11px Pretendard, sans-serif' : '600 10px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = isUnlocked ? '#ffffff' : 'rgba(226, 232, 240, 0.72)';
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
      const p1 = map.latLngToContainerPoint([a1.lat, a1.lng]);
      const p2 = map.latLngToContainerPoint([a2.lat, a2.lng]);
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const ctrlX = mx - (p2.y - p1.y) * 0.14;
      const ctrlY = my + (p2.x - p1.x) * 0.14 - Math.min(64, distPx * 0.14);

      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Apple-Maps-style Crisp User Beacon
    if (curPos) {
      const pt = map.latLngToContainerPoint([curPos.lat, curPos.lng]);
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

    const map = L.map(containerRef.current, {
      center: [position.lat, position.lng],
      zoom: 15,
      minZoom: 5,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    map.createPane('photoPinsPane');
    map.getPane('photoPinsPane').style.zIndex = 460;
    photoLayerRef.current = L.layerGroup().addTo(map);

    map.on('move zoom resize viewreset', redrawFog);
    map.on('click', (e) => {
      if (stateRef.current.walkMode && onMapTapWalk) {
        onMapTapWalk(e.latlng.lat, e.latlng.lng);
      }
    });

    mapInstanceRef.current = map;
    if (mapRefOut) mapRefOut.current = map;
    redrawFog();

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Polaroid Photo Pins
  useEffect(() => {
    const layer = photoLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    (photoPins || []).forEach((pin) => {
      const icon = L.divIcon({
        className: '',
        iconSize: [48, 58],
        iconAnchor: [24, 54],
        html: `
          <div style="position:relative;width:46px;background:#ffffff;padding:3px 3px 9px 3px;border-radius:8px;box-shadow:0 10px 24px rgba(0,0,0,0.52);border:1.5px solid rgba(255,255,255,0.95);cursor:pointer;">
            <img src="${pin.dataUrl}" style="width:40px;height:36px;object-fit:cover;border-radius:5px;display:block;background:#e2e8f0;" />
            <div style="position:absolute;left:50%;bottom:-6px;transform:translateX(-50%) rotate(45deg);width:10px;height:10px;background:#ffffff;box-shadow:3px 3px 6px rgba(0,0,0,0.22);"></div>
          </div>
        `,
      });
      const marker = L.marker([pin.lat, pin.lng], { icon, pane: 'photoPinsPane' });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectPhotoPin?.(pin);
      });
      marker.addTo(layer);
    });
  }, [photoPins, onSelectPhotoPin]);

  useEffect(() => {
    redrawFog();
    if (followUser && mapInstanceRef.current && position) {
      mapInstanceRef.current.panTo([position.lat, position.lng], { animate: true, duration: 0.35 });
    }
  }, [position, cells, paths, flights, unlockedLandmarks, followUser]);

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

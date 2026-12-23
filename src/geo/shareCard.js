// Generate a clean, editorial WillU-style shareable Run Turf Card PNG
// Renders the ACTUAL GPS polygon/route shape you just ran!
import { formatArea } from './polygonTurf';

function drawActualRunShape(ctx, path, boxX, boxY, boxW, boxH) {
  if (!path || path.length < 3) {
    // Fallback decorative polygon if path wasn't recorded
    ctx.strokeStyle = 'rgba(108, 92, 231, 0.25)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(boxX + 35, boxY + 35);
    ctx.lineTo(boxX + boxW - 25, boxY + 75);
    ctx.lineTo(boxX + boxW - 10, boxY + boxH - 45);
    ctx.lineTo(boxX + 85, boxY + boxH - 15);
    ctx.lineTo(boxX + 12, boxY + boxH * 0.55);
    ctx.closePath();
    ctx.fillStyle = 'rgba(108, 92, 231, 0.09)';
    ctx.fill();
    ctx.stroke();
    return;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const p of path) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const latSpan = Math.max(0.0002, maxLat - minLat);
  const lngSpan = Math.max(0.0002, maxLng - minLng);
  const pad = 22;
  const availW = boxW - pad * 2;
  const availH = boxH - pad * 2;
  const scale = Math.min(availW / lngSpan, availH / latSpan);

  const drawnW = lngSpan * scale;
  const drawnH = latSpan * scale;
  const offsetX = boxX + (boxW - drawnW) / 2;
  const offsetY = boxY + (boxH - drawnH) / 2;

  const toPt = (p) => [
    offsetX + (p.lng - minLng) * scale,
    offsetY + (maxLat - p.lat) * scale,
  ];

  // Draw soft filled territory polygon
  ctx.beginPath();
  path.forEach((p, idx) => {
    const [x, y] = toPt(p);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(108, 92, 231, 0.14)';
  ctx.fill();

  // Draw crisp violet route outline
  ctx.strokeStyle = '#6C5CE7';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Start point coral pin dot
  const [sx, sy] = toPt(path[0]);
  ctx.beginPath();
  ctx.arc(sx, sy, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FF6B81';
  ctx.fill();
}

export function downloadRunShareCard(summary, totalMyAreaM2, myRank = 1) {
  const w = 720;
  const h = 900;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Clean soft warm-white & lavender gradient background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.6, '#F8F7FF');
  bg.addColorStop(1, '#F1EEFF');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle rounded frame for the real drawn polygon silhouette
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.roundRect(410, 110, 254, 254, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(108, 92, 231, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawActualRunShape(ctx, summary.path, 410, 110, 254, 254);

  // Brand header
  ctx.fillStyle = '#6C5CE7';
  ctx.font = '800 24px Pretendard, sans-serif';
  ctx.fillText('LOOPRUN · RUNNING TURF', 56, 86);

  ctx.fillStyle = '#6B7684';
  ctx.font = '600 21px Pretendard, sans-serif';
  ctx.fillText(`${summary.date}  ·  ${summary.placeName}`, 56, 124);

  // Big Hero Distance
  ctx.fillStyle = '#191F28';
  ctx.font = '900 116px Pretendard, sans-serif';
  ctx.fillText((summary.distanceKm || 0).toFixed(2), 52, 290);

  ctx.fillStyle = '#6C5CE7';
  ctx.font = '800 28px Pretendard, sans-serif';
  ctx.fillText('KILOMETERS', 58, 338);

  // Clean White Stat Cards
  const drawBox = (x, y, label, val, accent) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(x, y, 290, 145, 24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(25, 31, 40, 0.07)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#6B7684';
    ctx.font = '600 20px Pretendard, sans-serif';
    ctx.fillText(label, x + 26, y + 48);

    ctx.fillStyle = accent;
    ctx.font = '800 38px Pretendard, sans-serif';
    ctx.fillText(val, x + 26, y + 112);
  };

  drawBox(56, 430, '평균 페이스', summary.avgPace || "--'--\"", '#191F28');
  drawBox(374, 430, '새로 그린 영토', `+${formatArea(summary.claimedAreaM2 || 0)}`, '#6C5CE7');
  drawBox(56, 600, '탈취한 영토', formatArea(summary.stolenAreaM2 || 0), '#FF6B81');
  drawBox(374, 600, `주간 리그 #${myRank}/20`, formatArea(totalMyAreaM2 || 0), '#191F28');

  // Footer
  ctx.fillStyle = '#8B95A1';
  ctx.font = '600 20px Pretendard, sans-serif';
  ctx.fillText('루프런 (LOOPRUN)  ·  러닝으로 내 동네를 그려보세요', 56, 840);

  const link = document.createElement('a');
  link.download = `looprun-turf-${summary.date}.png`;
  link.href = c.toDataURL('image/png');
  link.click();
}

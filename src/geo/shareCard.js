// Generate a sleek Instagram-Story / KakaoTalk shareable Polygon Turf Card PNG!
import { formatArea } from './polygonTurf';

export function downloadRunShareCard(summary, totalMyAreaM2, myRank = 1) {
  const w = 720;
  const h = 900;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Deep premium dark gradient background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#070c18');
  bg.addColorStop(0.55, '#0d192b');
  bg.addColorStop(1, '#051a17');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative organic polygon outlines
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.14)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(460, 120);
  ctx.lineTo(630, 180);
  ctx.lineTo(665, 310);
  ctx.lineTo(520, 360);
  ctx.lineTo(420, 250);
  ctx.closePath();
  ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
  ctx.fill();
  ctx.stroke();

  // Brand header
  ctx.fillStyle = '#34d399';
  ctx.font = '900 26px Pretendard, sans-serif';
  ctx.fillText('MISTMAP · POLYGON TURF RUN', 56, 86);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px Pretendard, sans-serif';
  ctx.fillText(`${summary.date}  ·  ${summary.placeName}`, 56, 126);

  // Big Hero Distance
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 128px Pretendard, sans-serif';
  ctx.fillText((summary.distanceKm || 0).toFixed(2), 54, 310);

  ctx.fillStyle = '#34d399';
  ctx.font = '800 34px Pretendard, sans-serif';
  ctx.fillText('KILOMETERS', 58, 362);

  // 4-Stat Grid Card
  const drawBox = (x, y, label, val, accent) => {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(x, y, 290, 145, 24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px Pretendard, sans-serif';
    ctx.fillText(label, x + 26, y + 46);

    ctx.fillStyle = accent;
    ctx.font = '900 40px Pretendard, sans-serif';
    ctx.fillText(val, x + 26, y + 112);
  };

  drawBox(56, 430, '평균 페이스', summary.avgPace || "--'--\"", '#ffffff');
  drawBox(374, 430, '새로 그린 영토', `+${formatArea(summary.claimedAreaM2 || 0)}`, '#34d399');
  drawBox(56, 600, '잘라먹은 상대 영토', `⚔ ${formatArea(summary.stolenAreaM2 || 0)}`, '#fbbf24');
  drawBox(374, 600, `주간 리그 #${myRank}/20`, formatArea(totalMyAreaM2 || 0), '#38bdf8');

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '700 20px Pretendard, sans-serif';
  ctx.fillText('mistmap.vercel.app  ·  도형을 그려 내 동네를 점령하세요', 56, 840);

  const link = document.createElement('a');
  link.download = `mistmap-turf-${summary.date}.png`;
  link.href = c.toDataURL('image/png');
  link.click();
}

// Generate a clean, editorial WillU-style shareable Run Turf Card PNG!
import { formatArea } from './polygonTurf';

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

  // Decorative soft violet polygon shape
  ctx.strokeStyle = 'rgba(108, 92, 231, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(460, 120);
  ctx.lineTo(635, 175);
  ctx.lineTo(660, 310);
  ctx.lineTo(520, 355);
  ctx.lineTo(425, 245);
  ctx.closePath();
  ctx.fillStyle = 'rgba(108, 92, 231, 0.08)';
  ctx.fill();
  ctx.stroke();

  // Brand header
  ctx.fillStyle = '#6C5CE7';
  ctx.font = '800 24px Pretendard, sans-serif';
  ctx.fillText('MISTMAP · RUNNING TURF', 56, 86);

  ctx.fillStyle = '#6B7684';
  ctx.font = '600 22px Pretendard, sans-serif';
  ctx.fillText(`${summary.date}  ·  ${summary.placeName}`, 56, 126);

  // Big Hero Distance
  ctx.fillStyle = '#191F28';
  ctx.font = '900 128px Pretendard, sans-serif';
  ctx.fillText((summary.distanceKm || 0).toFixed(2), 52, 310);

  ctx.fillStyle = '#6C5CE7';
  ctx.font = '800 30px Pretendard, sans-serif';
  ctx.fillText('KILOMETERS', 58, 360);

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
  ctx.fillText('mistmap.vercel.app  ·  러닝으로 내 동네를 그려보세요', 56, 840);

  const link = document.createElement('a');
  link.download = `mistmap-turf-${summary.date}.png`;
  link.href = c.toDataURL('image/png');
  link.click();
}

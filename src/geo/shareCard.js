// Generate a sleek Instagram-Story / KakaoTalk shareable Run Territory Card PNG!

export function downloadRunShareCard(summary, totalMyHexes) {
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

  // Subtle decorative hex pattern
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.12)';
  ctx.lineWidth = 2;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = 90 + col * 140 + (row % 2 ? 70 : 0);
      const cy = 110 + row * 155;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = cx + Math.cos(a) * 52;
        const py = cy + Math.sin(a) * 52;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Brand header
  ctx.fillStyle = '#34d399';
  ctx.font = '900 26px Pretendard, sans-serif';
  ctx.fillText('MISTMAP · HEX RUN', 56, 86);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px Pretendard, sans-serif';
  ctx.fillText(`${summary.date}  ·  ${summary.placeName}`, 56, 126);

  // Big Hero Distance
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 128px Pretendard, sans-serif';
  ctx.fillText(summary.distanceKm.toFixed(2), 54, 310);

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
    ctx.font = '900 46px Pretendard, sans-serif';
    ctx.fillText(val, x + 26, y + 112);
  };

  drawBox(56, 430, '평균 페이스', summary.avgPace, '#ffffff');
  drawBox(374, 430, '새로 점령한 영토', `+${summary.captured}칸`, '#34d399');
  drawBox(56, 600, '뺏은 영토 · 루프', `⚔${summary.stolen}  🔄${summary.loopBonus}`, '#fbbf24');
  drawBox(374, 600, '누적 보유 영토', `${totalMyHexes}칸`, '#38bdf8');

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '700 20px Pretendard, sans-serif';
  ctx.fillText('mistmap.vercel.app  ·  러닝으로 내 동네를 점령하세요', 56, 840);

  const link = document.createElement('a');
  link.download = `mistmap-run-${summary.date}.png`;
  link.href = c.toDataURL('image/png');
  link.click();
}

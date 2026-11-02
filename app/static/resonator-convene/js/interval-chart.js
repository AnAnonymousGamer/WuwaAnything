(() => {
  'use strict';

  const label = days => days === null ? '尚未开启' : days === 0 ? 'UP 中' : `${days} 天`;

  async function download(rows, day) {
    if (!rows.length) return;
    await Promise.all([
      document.fonts.load('400 14px "Noto Sans SC"'),
      document.fonts.load('700 22px "Noto Sans SC"')
    ]);

    const width = 900, padding = 24, top = 76, rowHeight = 48;
    const height = top + rows.length * rowHeight + padding;
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = '#19141f';
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#eee6f5';
    ctx.fillText('卡池倒计时', padding, 34);
    ctx.fillStyle = '#403448';
    ctx.fillRect(padding, 60, width - padding * 2, 1);

    ctx.font = '400 14px "Noto Sans SC", sans-serif';
    const nameWidth = Math.max(...rows.map(({character}) => ctx.measureText(character.name).width));
    const valueWidth = Math.max(...rows.map(({days}) => ctx.measureText(label(days)).width));
    const trackX = padding + 32 + 6 + nameWidth + 8;
    const trackWidth = width - padding - valueWidth - 8 - trackX;
    const maxDays = Math.max(1, ...rows.map(({days}) => days ?? 0));
    const gradient = ctx.createLinearGradient(trackX, 0, trackX + trackWidth, 0);
    gradient.addColorStop(0, '#8b6d48');
    gradient.addColorStop(1, '#dfc18b');

    for (const [index, {character, days}] of rows.entries()) {
      const y = top + index * rowHeight;
      ctx.fillStyle = '#eee6f5';
      ctx.textAlign = 'left';
      ctx.fillText(character.name, padding + 38, y + 20);
      ctx.fillStyle = '#302635';
      ctx.beginPath();
      ctx.roundRect(trackX, y + 11, trackWidth, 18, 4);
      ctx.fill();
      if (days > 0) {
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(trackX, y + 11, trackWidth * days / maxDays, 18, 4);
        ctx.fill();
      }
      ctx.textAlign = 'right';
      ctx.fillStyle = days === 0 ? '#9ae0d1' : '#eee6f5';
      ctx.fillText(label(days), width - padding, y + 20);

      // Decode every portrait, including rows below the dialog's scroll viewport.
      const image = new Image();
      image.src = character.artwork;
      try {
        await image.decode();
        const scale = Math.min(32 / image.naturalWidth, 40 / image.naturalHeight);
        const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
        ctx.drawImage(image, padding + (32 - w) / 2, y + (40 - h) / 2, w, h);
      } catch {
        // An unavailable portrait must not prevent exporting the chart data.
      }
    }

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG export failed');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `convene-countdown-${day}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.IntervalChart = {label, download};
})();

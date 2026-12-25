/**
 * Generates a realistic Swiss Migros receipt PNG in-browser so users can
 * test the multimodal Gemini receipt scanner immediately without needing
 * a physical receipt photo on hand.
 */
export function renderSampleSwissReceiptDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 760;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Paper receipt background
  ctx.fillStyle = '#faf9f5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#1f2321';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('MIGROS', 40, 62);

  ctx.font = '16px monospace';
  ctx.fillText('Genossenschaft Zuerich', 40, 92);
  ctx.fillText('Limmatplatz 4, 8005 Zuerich', 40, 114);
  ctx.fillText('02.12.2026  17:42   Kasse 04', 40, 146);

  ctx.strokeStyle = '#6b7280';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, 168);
  ctx.lineTo(520, 168);
  ctx.stroke();

  const lines: Array<[string, string]> = [
    ['BIO HAFERDRINK BARISTA 1L', '2.60'],
    ['POULETBRUST CH 400G', '8.90'],
    ['BIO AVOCADO 2 STK', '3.80'],
    ['CHERRY TOMATEN 250G', '2.95'],
    ['VOLLKORNTOAST 500G', '2.80'],
    ['GRUYERE MILD AOP 200G', '5.40'],
    ['BARILLA SPAGHETTI 500G', '2.10'],
    ['TRAGTASCHE PAPIER', '0.40'],
    ['CUMULUS RABATT', '-1.00'],
  ];

  ctx.font = '18px monospace';
  let y = 212;
  for (const [label, price] of lines) {
    ctx.fillText(label, 40, y);
    const w = ctx.measureText(price).width;
    ctx.fillText(price, 520 - w, y);
    y += 42;
  }

  ctx.beginPath();
  ctx.moveTo(40, y + 8);
  ctx.lineTo(520, y + 8);
  ctx.stroke();

  ctx.font = 'bold 22px monospace';
  ctx.fillText('TOTAL CHF', 40, y + 48);
  const totalStr = '27.95';
  const tw = ctx.measureText(totalStr).width;
  ctx.fillText(totalStr, 520 - tw, y + 48);

  ctx.font = '15px monospace';
  ctx.fillStyle = '#4b5563';
  ctx.fillText('Vielen Dank fuer Ihren Einkauf', 40, y + 96);

  return canvas.toDataURL('image/png');
}

// lib/downloadPass.ts

export async function downloadPassAsJpeg({
  barcode,
  name,
  participantId,
  teamName,
  domainId,
}: {
  barcode: string;
  name: string;
  participantId: string;
  teamName?: string;
  domainId?: string;
}): Promise<void> {
  const width = 800;
  const height = 1100;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Crisp white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // 2. Outer decorative frame
  ctx.strokeStyle = '#243B42';
  ctx.lineWidth = 10;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // Inner subtle border
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, width - 64, height - 64);

  // 3. Header Banner
  ctx.fillStyle = '#243B42';
  ctx.fillRect(34, 34, width - 68, 120);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEXTGEN BUILDATHON 2', width / 2, 85);

  ctx.font = '600 16px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#A0D2DB';
  ctx.fillText('OFFICIAL EVENT & MEAL VERIFICATION PASS', width / 2, 122);

  // 4. Participant Name
  ctx.fillStyle = '#243B42';
  ctx.font = 'bold 44px Georgia, serif';
  ctx.fillText(name, width / 2, 220);

  // 5. Details Pill
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(60, 250, width - 120, 56);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(60, 250, width - 120, 56);

  ctx.fillStyle = '#334155';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  const subText = `Domain: ${domainId || 'N/A'}   •   Team: ${teamName || 'N/A'}`;
  ctx.fillText(subText, width / 2, 286);

  // 6. Code128 Barcode
  const { default: JsBarcode } = await import('jsbarcode');
  const barcodeCanvas = document.createElement('canvas');
  JsBarcode(barcodeCanvas, barcode, {
    format: 'CODE128',
    height: 120,
    width: 3,
    displayValue: false,
    margin: 10,
    background: '#FFFFFF',
    lineColor: '#000000',
  });

  const bcWidth = Math.min(680, barcodeCanvas.width);
  const bcHeight = 120;
  const bcX = (width - bcWidth) / 2;
  ctx.drawImage(barcodeCanvas, bcX, 335, bcWidth, bcHeight);

  // Barcode string
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(barcode, width / 2, 485);

  // Divider
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(80, 515);
  ctx.lineTo(width - 80, 515);
  ctx.stroke();

  // 7. QR Code
  const QRCode = (await import('qrcode')).default;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, barcode, {
    width: 270,
    margin: 2,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
  ctx.drawImage(qrCanvas, (width - 270) / 2, 545, 270, 270);

  // 8. Instructions
  ctx.fillStyle = '#64748B';
  ctx.font = '16px system-ui, -apple-system, sans-serif';
  ctx.fillText('Present this pass at Entry & Meal Verification Counters', width / 2, 860);

  ctx.fillStyle = '#B45309';
  ctx.font = '600 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('☀ Set phone screen to full brightness before scanning', width / 2, 895);

  // Footer seal
  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Pass generated for event verification • NextGen`, width / 2, 970);

  // 9. Export as JPEG Photo
  const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
  const a = document.createElement('a');
  const safeName = (name || domainId || 'EventPass').replace(/[^A-Za-z0-9_-]/g, '_');
  a.download = `Pass-${safeName}.jpg`;
  a.href = dataUrl;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

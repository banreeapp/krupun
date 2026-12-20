import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { AgencySettings, AssetCategory, AssetItem } from '../types/asset';
import { formatThaiDateNumeric } from './depreciation';

export type QrPayloadMode = 'url' | 'code_only' | 'detail';
export type LabelCodeMode = 'qr_only' | 'qr_and_barcode' | 'barcode_only';
export type BarcodeSourceMode = 'asset_code' | 'gfmis' | 'serial';

export interface QrLabelOptions {
  agencyDisplayName: string;
  codeMode: LabelCodeMode;
  payloadMode: QrPayloadMode;
  barcodeSource: BarcodeSourceMode;
  showBorder: boolean;
  showGfmisAndDate: boolean;
}

export function buildQrPayload(
  asset: AssetItem,
  settings: AgencySettings,
  mode: QrPayloadMode
): string {
  if (mode === 'code_only') {
    return asset.assetCode || asset.id;
  }
  if (mode === 'detail') {
    const gf =
      asset.cost < settings.minDepreciationCost
        ? 'ต่ำกว่าเกณฑ์'
        : asset.gfmisAssetNo && asset.gfmisAssetNo !== '-'
        ? asset.gfmisAssetNo
        : '-';
    return `${asset.assetCode}\n${asset.name}\n${settings.agencyName}\nGFMIS: ${gf} | ${asset.location}`;
  }
  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  const param = encodeURIComponent(asset.assetCode || asset.id);
  return `${baseUrl}?asset=${param}`;
}

function toAsciiCode128(raw: string): string {
  // Code 128 supports printable ASCII characters (0x20 - 0x7E)
  return raw.replace(/[^\x20-\x7E]/g, '').trim();
}

export function buildBarcodePayload(
  asset: AssetItem,
  source: BarcodeSourceMode
): { value: string; usedFallback: boolean; label: string } {
  const pick = (candidate: string | undefined, label: string) => {
    const trimmed = (candidate || '').trim();
    if (!trimmed || trimmed === '-') return null;
    const ascii = toAsciiCode128(trimmed);
    if (!ascii) return null;
    return { value: ascii, usedFallback: ascii !== trimmed, label };
  };

  if (source === 'gfmis') {
    const gf = pick(asset.gfmisAssetNo, 'GFMIS');
    if (gf) return gf;
  } else if (source === 'serial') {
    const sn = pick(asset.serialNumber, 'S/N');
    if (sn) return sn;
  }

  const primary = pick(asset.assetCode, 'รหัสครุภัณฑ์');
  if (primary) {
    return {
      value: primary.value,
      usedFallback: source !== 'asset_code' || primary.usedFallback,
      label: primary.label,
    };
  }

  const idFallback = toAsciiCode128(asset.id) || 'ASSET';
  return { value: idFallback, usedFallback: true, label: 'รหัสอ้างอิง' };
}

function drawCode128Barcode(
  ctx: CanvasRenderingContext2D,
  value: string,
  boxX: number,
  boxY: number,
  boxW: number,
  barHeight: number,
  humanTextY: number,
  humanFontSize: number
) {
  const safeValue = toAsciiCode128(value) || 'ASSET';
  const rawCanvas = document.createElement('canvas');
  // Render at crisp unit module width (4px) first, then fit cleanly inside boxW preserving quiet zone
  JsBarcode(rawCanvas, safeValue, {
    format: 'CODE128',
    width: 4,
    height: barHeight,
    margin: 0,
    displayValue: false,
    lineColor: '#0f172a',
    background: '#ffffff',
  });

  const maxDrawW = boxW;
  const drawW = Math.min(maxDrawW, rawCanvas.width);
  const drawX = Math.round(boxX + (boxW - drawW) / 2);

  // Clean white quiet zone backdrop
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(boxX - 24, boxY - 6, boxW + 48, barHeight + 12);

  const prevSmoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rawCanvas, drawX, boxY, Math.round(drawW), barHeight);
  ctx.imageSmoothingEnabled = prevSmoothing;

  // Human-readable code centered directly under the bars
  let fontSize = humanFontSize;
  ctx.font = `600 ${fontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
  while (fontSize > 16 && ctx.measureText(safeValue).width > boxW) {
    fontSize -= 1;
    ctx.font = `600 ${fontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
  }
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(safeValue, boxX + boxW / 2, humanTextY);
  ctx.textAlign = 'left';
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushCharByChar = (segment: string) => {
    for (const ch of segment) {
      if (ctx.measureText(current + ch).width <= maxWidth) {
        current += ch;
      } else {
        if (current) lines.push(current);
        current = ch;
        if (lines.length >= maxLines) return;
      }
    }
  };

  for (const word of words) {
    if (lines.length >= maxLines) break;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      pushCharByChar(word);
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        current = '';
        pushCharByChar(word);
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Ellipsis on last line if truncated
  if (lines.length === maxLines) {
    const joined = lines.join('');
    if (joined.length < cleaned.replace(/\s+/g, '').length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }

  return lines.slice(0, maxLines);
}

function getGfmisAndDateLine(asset: AssetItem, settings: AgencySettings): string {
  const isBelow = asset.cost < settings.minDepreciationCost;
  const gfLabel = isBelow
    ? 'GF: ต่ำกว่าเกณฑ์'
    : asset.gfmisAssetNo && asset.gfmisAssetNo !== '-'
    ? `GF: ${asset.gfmisAssetNo}`
    : 'GF: -';
  const dateLabel = formatThaiDateNumeric(asset.acquisitionDate);
  return `${gfLabel} · ${dateLabel}`;
}

/**
 * Renders a crisp 50mm x 30mm asset QR / Barcode label onto a high-DPI HTML5 Canvas
 * Resolution: 1200 x 720 px (24 px/mm ≈ 610 DPI), exact 5:3 ratio.
 */
export async function renderQrLabelCanvas(
  asset: AssetItem,
  settings: AgencySettings,
  category: AssetCategory | undefined,
  options: QrLabelOptions
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading failures
    }
  }

  const width = 1200; // 50mm * 24px/mm
  const height = 720; // 30mm * 24px/mm
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ไม่สามารถสร้าง Canvas สำหรับส่งออกภาพสติกเกอร์ได้');
  }

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (options.showBorder) {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, width - 4, height - 4);
  }

  const agencyTitle = options.agencyDisplayName.trim() || settings.agencyName;
  const codeText = asset.assetCode || asset.id;
  const footerText = `${asset.location || category?.name || ''}`;

  if (options.codeMode === 'barcode_only') {
    const padX = 48;
    const innerW = width - padX * 2;
    let cursorY = 38;

    // Agency header
    ctx.fillStyle = '#064e3b';
    ctx.font = '700 32px "Noto Sans Thai", "Sarabun", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const agencyLines = wrapTextLines(ctx, agencyTitle, innerW, 1);
    if (agencyLines[0]) {
      ctx.fillText(agencyLines[0], width / 2, cursorY);
      cursorY += 42;
    }

    ctx.strokeStyle = '#065f46';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padX, cursorY);
    ctx.lineTo(width - padX, cursorY);
    ctx.stroke();
    cursorY += 16;

    // Asset name
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 31px "Noto Sans Thai", "Sarabun", sans-serif';
    const nameLines = wrapTextLines(ctx, asset.name, innerW, 2);
    for (const line of nameLines) {
      ctx.fillText(line, width / 2, cursorY);
      cursorY += 38;
    }
    ctx.textAlign = 'left';

    // Centered large Code 128 barcode with generous quiet zone
    const barcode = buildBarcodePayload(asset, options.barcodeSource);
    const barcodeTop = Math.max(cursorY + 26, 206);
    const barHeight = 292;
    drawCode128Barcode(
      ctx,
      barcode.value,
      72,
      barcodeTop,
      width - 144,
      barHeight,
      barcodeTop + barHeight + 16,
      34
    );

    // Bottom metadata bar
    const bottomY = height - 34;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, bottomY - 40);
    ctx.lineTo(width - padX, bottomY - 40);
    ctx.stroke();

    ctx.textBaseline = 'bottom';
    if (options.showGfmisAndDate) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 24px "IBM Plex Mono", "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(getGfmisAndDateLine(asset, settings), padX, bottomY);
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = '500 24px "Noto Sans Thai", "Sarabun", sans-serif';
    ctx.textAlign = options.showGfmisAndDate ? 'right' : 'center';
    const locMaxW = options.showGfmisAndDate ? innerW * 0.48 : innerW;
    const locLines = wrapTextLines(ctx, footerText, locMaxW, 1);
    if (locLines[0]) {
      ctx.fillText(
        locLines[0],
        options.showGfmisAndDate ? width - padX : width / 2,
        bottomY
      );
    }
    ctx.textAlign = 'left';
    return canvas;
  }

  if (options.codeMode === 'qr_and_barcode') {
    // Top-left QR Code (~17.5mm x 17.5mm = 420 x 420 px)
    const payload = buildQrPayload(asset, settings, options.payloadMode);
    const qrSize = 420;
    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, payload, {
      width: qrSize,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    const qrX = 34;
    const qrY = 30;
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

    // Vertical divider inside top zone
    const sepX = qrX + qrSize + 20;
    const topZoneBottom = 468;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sepX, 32);
    ctx.lineTo(sepX, topZoneBottom - 8);
    ctx.stroke();

    // Top-right details column
    const textX = sepX + 22;
    const textW = width - textX - 34;
    let cursorY = 34;

    // 1. Agency name
    ctx.fillStyle = '#064e3b';
    ctx.font = '700 28px "Noto Sans Thai", "Sarabun", sans-serif';
    ctx.textBaseline = 'top';
    const agencyLines = wrapTextLines(ctx, agencyTitle, textW, 2);
    for (const line of agencyLines) {
      ctx.fillText(line, textX, cursorY);
      cursorY += 34;
    }

    cursorY += 4;
    ctx.strokeStyle = '#065f46';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(textX, cursorY);
    ctx.lineTo(textX + textW, cursorY);
    ctx.stroke();
    cursorY += 12;

    // 2. Prominent asset code
    let codeFontSize = 38;
    ctx.font = `700 ${codeFontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
    while (codeFontSize > 22 && ctx.measureText(codeText).width > textW) {
      codeFontSize -= 2;
      ctx.font = `700 ${codeFontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillText(codeText, textX, cursorY);
    cursorY += codeFontSize + 12;

    // 3. Asset name
    ctx.fillStyle = '#334155';
    ctx.font = '600 27px "Noto Sans Thai", "Sarabun", sans-serif';
    const maxNameLines = agencyLines.length > 1 ? 2 : 2;
    const nameLines = wrapTextLines(ctx, asset.name, textW, maxNameLines);
    const metaTopLimit = options.showGfmisAndDate
      ? topZoneBottom - 68
      : topZoneBottom - 36;
    for (const line of nameLines) {
      if (cursorY + 28 > metaTopLimit) break;
      ctx.fillText(line, textX, cursorY);
      cursorY += 33;
    }

    // 4. Compact GFMIS/date & location anchored above divider
    ctx.textBaseline = 'bottom';
    if (options.showGfmisAndDate) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 22px "IBM Plex Mono", "Noto Sans Thai", sans-serif';
      const gfLines = wrapTextLines(
        ctx,
        getGfmisAndDateLine(asset, settings),
        textW,
        1
      );
      if (gfLines[0]) {
        ctx.fillText(gfLines[0], textX, topZoneBottom - 36);
      }
    }
    ctx.fillStyle = '#0f172a';
    ctx.font = '500 23px "Noto Sans Thai", "Sarabun", sans-serif';
    const locLines = wrapTextLines(ctx, footerText, textW, 1);
    if (locLines[0]) {
      ctx.fillText(locLines[0], textX, topZoneBottom - 6);
    }

    // Horizontal divider before full-width barcode band
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(34, topZoneBottom + 8);
    ctx.lineTo(width - 34, topZoneBottom + 8);
    ctx.stroke();

    // Full-width bottom Code 128 barcode band (~45mm printable bar span + generous quiet zone)
    const barcode = buildBarcodePayload(asset, options.barcodeSource);
    const barcodeY = topZoneBottom + 24;
    const barHeight = 148;
    drawCode128Barcode(
      ctx,
      barcode.value,
      64,
      barcodeY,
      width - 128,
      barHeight,
      barcodeY + barHeight + 10,
      25
    );

    return canvas;
  }

  // Default: QR Code only (original 50 x 30 mm layout)
  const payload = buildQrPayload(asset, settings, options.payloadMode);
  const qrSize = 560;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, {
    width: qrSize,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });

  const qrX = 36;
  const qrY = Math.round((height - qrSize) / 2);
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Subtle vertical separator
  const sepX = qrX + qrSize + 24;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sepX, 42);
  ctx.lineTo(sepX, height - 42);
  ctx.stroke();

  // Right text column
  const textX = sepX + 26;
  const textW = width - textX - 36;
  let cursorY = 50;

  // 1. Agency name header
  ctx.fillStyle = '#064e3b';
  ctx.font = '700 32px "Noto Sans Thai", "Sarabun", sans-serif';
  const agencyLines = wrapTextLines(ctx, agencyTitle, textW, 2);
  for (const line of agencyLines) {
    ctx.textBaseline = 'top';
    ctx.fillText(line, textX, cursorY);
    cursorY += 38;
  }

  cursorY += 6;
  ctx.strokeStyle = '#065f46';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(textX, cursorY);
  ctx.lineTo(textX + textW, cursorY);
  ctx.stroke();
  cursorY += 16;

  // 2. Prominent Asset Code
  let codeFontSize = 44;
  ctx.font = `700 ${codeFontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
  while (codeFontSize > 24 && ctx.measureText(codeText).width > textW) {
    codeFontSize -= 2;
    ctx.font = `700 ${codeFontSize}px "IBM Plex Mono", "Noto Sans Thai", monospace`;
  }
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'top';
  ctx.fillText(codeText, textX, cursorY);
  cursorY += codeFontSize + 16;

  // 3. Asset Name
  ctx.fillStyle = '#334155';
  ctx.font = '600 30px "Noto Sans Thai", "Sarabun", sans-serif';
  const nameLines = wrapTextLines(ctx, asset.name, textW, 2);
  for (const line of nameLines) {
    ctx.fillText(line, textX, cursorY);
    cursorY += 36;
  }

  // 4. Bottom numeric & location details
  const bottomY = height - 44;
  ctx.textBaseline = 'bottom';

  if (options.showGfmisAndDate) {
    ctx.fillStyle = '#475569';
    ctx.font = '500 24px "IBM Plex Mono", "Noto Sans Thai", sans-serif';
    ctx.fillText(getGfmisAndDateLine(asset, settings), textX, bottomY - 34);
  }

  ctx.fillStyle = '#0f172a';
  ctx.font = '500 25px "Noto Sans Thai", "Sarabun", sans-serif';
  const locLines = wrapTextLines(ctx, footerText, textW, 1);
  if (locLines[0]) {
    ctx.fillText(locLines[0], textX, bottomY);
  }

  return canvas;
}

function getFilePrefix(mode: LabelCodeMode): string {
  if (mode === 'qr_and_barcode') return 'QR_Barcode';
  if (mode === 'barcode_only') return 'Barcode';
  return 'QR';
}

function triggerDownload(blobOrUrl: Blob | string, filename: string) {
  const url =
    typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (typeof blobOrUrl !== 'string') {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

function safeFileSegment(input: string): string {
  return input.replace(/[^\w\u0E00-\u0E7F-]+/g, '_').replace(/^_+|_+$/g, '') || 'asset';
}

export async function downloadSingleLabelPng(
  asset: AssetItem,
  settings: AgencySettings,
  category: AssetCategory | undefined,
  options: QrLabelOptions
) {
  const canvas = await renderQrLabelCanvas(asset, settings, category, options);
  const dataUrl = canvas.toDataURL('image/png');
  triggerDownload(
    dataUrl,
    `${getFilePrefix(options.codeMode)}_${safeFileSegment(asset.assetCode)}_50x30mm.png`
  );
}

/**
 * Exports selected labels arranged on A4 Portrait PNG sheet(s)
 * with exact 50mm x 30mm proportions (3 cols x 8 rows = 24 labels/page at 300 DPI).
 */
export async function downloadBatchLabelsA4Png(
  assets: AssetItem[],
  settings: AgencySettings,
  categories: AssetCategory[],
  options: QrLabelOptions
) {
  if (assets.length === 0) return;

  // A4 at 300 DPI: 210mm x 297mm -> 2480 x 3508 px (~11.811 px/mm)
  const pxPerMm = 300 / 25.4;
  const pageW = Math.round(210 * pxPerMm);
  const pageH = Math.round(297 * pxPerMm);
  const labelW = Math.round(50 * pxPerMm);
  const labelH = Math.round(30 * pxPerMm);
  const marginX = Math.round(18 * pxPerMm);
  const marginY = Math.round(16 * pxPerMm);
  const gapX = Math.round(12 * pxPerMm);
  const gapY = Math.round(4 * pxPerMm);

  const perPage = 24; // 3 x 8
  const totalPages = Math.ceil(assets.length / perPage);
  const prefix = getFilePrefix(options.codeMode);

  for (let p = 0; p < totalPages; p++) {
    const slice = assets.slice(p * perPage, (p + 1) * perPage);
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = pageW;
    pageCanvas.height = pageH;
    const ctx = pageCanvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageW, pageH);

    for (let i = 0; i < slice.length; i++) {
      const item = slice[i];
      const cat = categories.find((c) => c.apcCode === item.categoryCode);
      const labelCanvas = await renderQrLabelCanvas(item, settings, cat, options);
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = marginX + col * (labelW + gapX);
      const y = marginY + row * (labelH + gapY);
      ctx.drawImage(labelCanvas, x, y, labelW, labelH);
    }

    const suffix = totalPages > 1 ? `_หน้า${p + 1}` : '';
    const dataUrl = pageCanvas.toDataURL('image/png');
    triggerDownload(
      dataUrl,
      `${prefix}_รวมสติกเกอร์_A4_50x30mm${suffix}.png`
    );
  }
}

/**
 * Exports a PDF where EVERY page is literally 50mm x 30mm (for thermal sticker printers).
 */
export async function downloadLabelsPdfExact50x30(
  assets: AssetItem[],
  settings: AgencySettings,
  categories: AssetCategory[],
  options: QrLabelOptions
) {
  if (assets.length === 0) return;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [50, 30],
    compress: true,
  });

  for (let i = 0; i < assets.length; i++) {
    if (i > 0) doc.addPage([50, 30], 'landscape');
    const item = assets[i];
    const cat = categories.find((c) => c.apcCode === item.categoryCode);
    const canvas = await renderQrLabelCanvas(item, settings, cat, options);
    const dataUrl = canvas.toDataURL('image/png');
    doc.addImage(dataUrl, 'PNG', 0, 0, 50, 30, undefined, 'FAST');
  }

  const prefix = getFilePrefix(options.codeMode);
  const filename =
    assets.length === 1
      ? `${prefix}_${safeFileSegment(assets[0].assetCode)}_50x30mm.pdf`
      : `${prefix}_สติกเกอร์_50x30mm_${assets.length}รายการ.pdf`;
  doc.save(filename);
}

/**
 * Exports an A4 Portrait PDF containing 50mm x 30mm labels arranged in 3x8 grid.
 */
export async function downloadLabelsPdfA4Sheet(
  assets: AssetItem[],
  settings: AgencySettings,
  categories: AssetCategory[],
  options: QrLabelOptions
) {
  if (assets.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const labelW = 50;
  const labelH = 30;
  const marginX = 18;
  const marginY = 16;
  const gapX = 12;
  const gapY = 4;
  const perPage = 24; // 3 cols x 8 rows

  for (let i = 0; i < assets.length; i++) {
    if (i > 0 && i % perPage === 0) {
      doc.addPage('a4', 'portrait');
    }
    const idxOnPage = i % perPage;
    const col = idxOnPage % 3;
    const row = Math.floor(idxOnPage / 3);
    const x = marginX + col * (labelW + gapX);
    const y = marginY + row * (labelH + gapY);

    const item = assets[i];
    const cat = categories.find((c) => c.apcCode === item.categoryCode);
    const canvas = await renderQrLabelCanvas(item, settings, cat, options);
    const dataUrl = canvas.toDataURL('image/png');
    doc.addImage(dataUrl, 'PNG', x, y, labelW, labelH, undefined, 'FAST');
  }

  const prefix = getFilePrefix(options.codeMode);
  doc.save(`${prefix}_สติกเกอร์ครุภัณฑ์_A4_50x30mm_${settings.fiscalYear}.pdf`);
}

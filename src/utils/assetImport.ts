import * as XLSX from 'xlsx';
import {
  AcquisitionMethod,
  AgencySettings,
  AssetItem,
  AssetStatus,
  FundingSource,
  ReferenceConfig,
} from '../types/asset';

export type ImportFieldKey =
  | 'assetCode'
  | 'gfmisAssetNo'
  | 'name'
  | 'brandModel'
  | 'serialNumber'
  | 'categoryCode'
  | 'location'
  | 'acquisitionDate'
  | 'acquisitionMethod'
  | 'fundingSource'
  | 'cost'
  | 'usefulLifeYears'
  | 'status'
  | 'responsiblePerson'
  | 'unit'
  | 'documentNo'
  | 'gfmisRecordedCost'
  | 'notes';

export const IMPORT_FIELD_LABELS: Record<ImportFieldKey, string> = {
  assetCode: 'รหัสครุภัณฑ์ *',
  gfmisAssetNo: 'เลขที่สินทรัพย์ GFMIS',
  name: 'รายการ / ชื่อครุภัณฑ์ *',
  brandModel: 'ยี่ห้อ / รุ่น / รายละเอียด',
  serialNumber: 'Serial Number / S/N',
  categoryCode: 'ประเภทครุภัณฑ์ / รหัส APC',
  location: 'สถานที่ / ห้อง',
  acquisitionDate: 'วันที่ได้มา / ตรวจรับ',
  acquisitionMethod: 'วิธีได้มา',
  fundingSource: 'แหล่งเงิน',
  cost: 'ราคาทุน (บาท) *',
  usefulLifeYears: 'อายุการใช้งาน (ปี)',
  status: 'สถานะการใช้งาน',
  responsiblePerson: 'ผู้รับผิดชอบ',
  unit: 'หน่วยนับ',
  documentNo: 'เลขที่เอกสาร',
  gfmisRecordedCost: 'ราคาทุนใน GFMIS',
  notes: 'หมายเหตุ',
};

export type ColumnMapping = Partial<Record<ImportFieldKey, string>>;

export interface ParsedWorkbookSheet {
  sheetName: string;
  headers: string[];
  rows: Record<string, unknown>[];
}

export interface ImportPreviewRow {
  rowIndex: number; // 1-based data row number in source sheet
  asset: AssetItem;
  duplicateMatchId?: string;
  duplicateMatchCode?: string;
  warnings: string[];
  isNewLocation: boolean;
}

export type DuplicatePolicy = 'update' | 'skip';

const FIELD_HEADER_SYNONYMS: Record<ImportFieldKey, string[]> = {
  assetCode: [
    'รหัสครุภัณฑ์',
    'เลขที่ครุภัณฑ์',
    'assetcode',
    'asset_code',
    'หมายเลขครุภัณฑ์',
    'รหัสพัสดุ',
    'รหัส',
  ],
  gfmisAssetNo: [
    'เลขที่สินทรัพย์gfmis',
    'เลขที่gfmis',
    'gfmis',
    'เลขที่สินทรัพย์',
    'assetno',
    'รหัสสินทรัพย์ถาวร',
    'สินทรัพย์ถาวร',
  ],
  name: [
    'รายการครุภัณฑ์',
    'ชื่อครุภัณฑ์',
    'รายการ',
    'คำอธิบายสินทรัพย์',
    'ชื่อสินทรัพย์',
    'assetdescription',
    'description',
    'name',
  ],
  brandModel: [
    'ยี่ห้อ/รุ่น/รายละเอียด',
    'ยี่ห้อ/รุ่น',
    'ยี่ห้อรุ่น',
    'รุ่น',
    'brandmodel',
    'ยี่ห้อ',
    'คุณลักษณะ',
  ],
  serialNumber: ['serialnumber', 's/n', 'sn', 'หมายเลขเครื่อง', 'ซีเรียล'],
  categoryCode: [
    'รหัสประเภท(apc)',
    'ประเภท(apc)',
    'รหัสapc',
    'apc',
    'ประเภทสินทรัพย์',
    'ประเภทครุภัณฑ์',
    'หมวดครุภัณฑ์',
    'category',
  ],
  location: ['สถานที่/ห้อง', 'สถานที่', 'ห้อง', 'หน่วยงานย่อย', 'location', 'room'],
  acquisitionDate: [
    'วันที่ได้มา',
    'วันเดือนปีที่ได้มา',
    'วันที่ตรวจรับ',
    'วันที่รับเข้า',
    'capdate',
    'acquisitiondate',
    'วันเริ่มคิดค่าเสื่อม',
  ],
  acquisitionMethod: ['วิธีได้มา', 'วิธีการได้มา', 'acquisitionmethod'],
  fundingSource: ['แหล่งเงิน', 'แหล่งงบประมาณ', 'งบประมาณ', 'fundingsource'],
  cost: [
    'ราคาทุน',
    'มูลค่าการได้มา',
    'ราคาต่อหน่วย',
    'ราคาทุน(บาท)',
    'มูลค่ารวม',
    'acquisitionvalue',
    'cost',
    'มูลค่า',
  ],
  usefulLifeYears: ['อายุการใช้งาน', 'อายุ(ปี)', 'อายุใช้งาน', 'usefullife'],
  status: ['สถานะการใช้งาน', 'สถานะ', 'สภาพ', 'status'],
  responsiblePerson: ['ผู้รับผิดชอบ', 'ผู้เบิก', 'ผู้ดูแล', 'responsible'],
  unit: ['หน่วยนับ', 'หน่วย', 'unit'],
  documentNo: ['เลขที่เอกสาร', 'เลขที่ใบสั่งซื้อ', 'เลขที่สัญญา', 'documentno'],
  gfmisRecordedCost: ['ราคาทุนในgfmis', 'ยอดgfmis', 'gfmisrecordedcost'],
  notes: ['หมายเหตุ', 'note', 'notes'],
};

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[._\-:]/g, '');
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: normalizeHeader(h),
  }));

  const usedHeaders = new Set<string>();

  (Object.keys(FIELD_HEADER_SYNONYMS) as ImportFieldKey[]).forEach((field) => {
    const synonyms = FIELD_HEADER_SYNONYMS[field].map(normalizeHeader);

    // Exact normalized match first
    const exact = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && synonyms.includes(h.norm)
    );
    if (exact) {
      mapping[field] = exact.raw;
      usedHeaders.add(exact.raw);
      return;
    }

    // Partial contains match fallback
    const partial = normalizedHeaders.find(
      (h) =>
        !usedHeaders.has(h.raw) &&
        synonyms.some(
          (syn) => syn.length >= 3 && (h.norm.includes(syn) || syn.includes(h.norm))
        )
    );
    if (partial) {
      mapping[field] = partial.raw;
      usedHeaders.add(partial.raw);
    }
  });

  return mapping;
}

const THAI_MONTH_MAP: Record<string, number> = {
  'ม.ค.': 1,
  มกราคม: 1,
  'ก.พ.': 2,
  กุมภาพันธ์: 2,
  'มี.ค.': 3,
  มีนาคม: 3,
  'เม.ย.': 4,
  เมษายน: 4,
  'พ.ค.': 5,
  พฤษภาคม: 5,
  'มิ.ย.': 6,
  มิถุนายน: 6,
  'ก.ค.': 7,
  กรกฎาคม: 7,
  'ส.ค.': 8,
  สิงหาคม: 8,
  'ก.ย.': 9,
  กันยายน: 9,
  'ต.ค.': 10,
  ตุลาคม: 10,
  'พ.ย.': 11,
  พฤศจิกายน: 11,
  'ธ.ค.': 12,
  ธันวาคม: 12,
};

function toISODate(yearAD: number, month: number, day: number): string {
  if (
    !Number.isFinite(yearAD) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return '';
  }
  return `${String(yearAD).padStart(4, '0')}-${String(month).padStart(
    2,
    '0'
  )}-${String(day).padStart(2, '0')}`;
}

export function normalizeImportDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    let y = raw.getFullYear();
    if (y > 2400) y -= 543;
    return toISODate(y, raw.getMonth() + 1, raw.getDate());
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const y = parsed.y > 2400 ? parsed.y - 543 : parsed.y;
      return toISODate(y, parsed.m, parsed.d);
    }
  }

  const str = String(raw).trim();
  if (!str) return '';

  // YYYY-MM-DD or YYYY/MM/DD (handle Buddhist year > 2400 too)
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    let y = Number(isoMatch[1]);
    if (y > 2400) y -= 543;
    return toISODate(y, Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY or DD.MM.YYYY (Thai BE or AD)
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) {
      y = y >= 40 ? 2500 + y - 543 : 2000 + y;
    } else if (y > 2400) {
      y -= 543;
    }
    return toISODate(y, m, d);
  }

  // Thai text month format e.g. "15 ต.ค. 2568" or "15 ตุลาคม 68"
  const thaiParts = str.replace(/,/g, ' ').trim().split(/\s+/);
  if (thaiParts.length >= 3) {
    const d = Number(thaiParts[0]);
    const m = THAI_MONTH_MAP[thaiParts[1]];
    let y = Number(thaiParts[2]);
    if (d && m && y) {
      if (y < 100) y = 2500 + y - 543;
      else if (y > 2400) y -= 543;
      return toISODate(y, m, d);
    }
  }

  return '';
}

function parseCostNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const cleaned = String(raw ?? '')
    .replace(/[,฿บาท\s]/g, '')
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function matchCategoryCode(
  raw: unknown,
  reference: ReferenceConfig
): { code: string; defaultLife: number; matched: boolean } {
  const val = String(raw ?? '').trim();
  const fallback = reference.categories[0];
  if (!val) {
    return {
      code: fallback?.apcCode || '1206010101',
      defaultLife: fallback?.defaultUsefulLife || 5,
      matched: false,
    };
  }

  const byApc = reference.categories.find(
    (c) => c.apcCode === val || val.includes(c.apcCode)
  );
  if (byApc) {
    return { code: byApc.apcCode, defaultLife: byApc.defaultUsefulLife, matched: true };
  }

  const byClass = reference.categories.find(
    (c) => c.classCode === val || val.startsWith(c.classCode)
  );
  if (byClass) {
    return {
      code: byClass.apcCode,
      defaultLife: byClass.defaultUsefulLife,
      matched: true,
    };
  }

  const norm = val.toLowerCase();
  const byName = reference.categories.find(
    (c) =>
      c.name.toLowerCase().includes(norm) || norm.includes(c.name.toLowerCase())
  );
  if (byName) {
    return {
      code: byName.apcCode,
      defaultLife: byName.defaultUsefulLife,
      matched: true,
    };
  }

  return {
    code: fallback?.apcCode || '1206010101',
    defaultLife: fallback?.defaultUsefulLife || 5,
    matched: false,
  };
}

function matchStatus(raw: unknown): AssetStatus {
  const s = String(raw ?? '').trim();
  if (!s) return 'ใช้งานปกติ';
  if (s.includes('จำหน่ายแล้ว') || s === 'จำหน่าย') return 'จำหน่ายแล้ว';
  if (s.includes('ชำรุดรอจำหน่าย') || s.includes('รอจำหน่าย')) return 'ชำรุดรอจำหน่าย';
  if (s.includes('สูญหาย')) return 'สูญหาย';
  if (s.includes('อยู่ระหว่างซ่อม') || s.includes('กำลังซ่อม')) return 'อยู่ระหว่างซ่อม';
  if (s.includes('รอซ่อม') || s.includes('เสีย')) return 'รอซ่อม';
  return 'ใช้งานปกติ';
}

function matchAcquisitionMethod(raw: unknown): AcquisitionMethod {
  const s = String(raw ?? '').trim();
  if (s.includes('บริจาค')) return 'รับบริจาค';
  if (s.includes('โอน')) return 'รับโอน';
  if (s.includes('ปรับปรุง')) return 'ปรับปรุงบัญชี';
  return 'ซื้อ';
}

function matchFundingSource(
  raw: unknown,
  reference: ReferenceConfig
): FundingSource {
  const s = String(raw ?? '').trim();
  if (!s) return reference.fundingSources[0] || 'เงินบำรุง รพ.สต.';
  const exact = reference.fundingSources.find((f) => f === s || s.includes(f));
  if (exact) return exact;
  if (s.includes('บำรุง')) return 'เงินบำรุง รพ.สต.';
  if (s.includes('แผ่นดิน') || s.includes('งบประมาณ')) return 'งบประมาณแผ่นดิน';
  if (s.includes('บริจาค')) return 'เงินบริจาค';
  if (s.includes('อปท') || s.includes('อบจ') || s.includes('เทศบาล'))
    return 'งบ อปท./อบจ.';
  return 'เงินนอกงบประมาณอื่น';
}

export async function parseAssetSpreadsheetFile(
  file: File
): Promise<ParsedWorkbookSheet[]> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array', cellDates: true });

  const sheets: ParsedWorkbookSheet[] = [];
  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });

    // Find the first non-empty row that looks like a header (>= 2 non-empty cells)
    let headerIdx = matrix.findIndex(
      (row) =>
        Array.isArray(row) &&
        row.filter((c) => String(c ?? '').trim() !== '').length >= 2
    );
    if (headerIdx < 0) continue;

    const rawHeaders = (matrix[headerIdx] || []).map((c, idx) => {
      const label = String(c ?? '').trim();
      return label || `คอลัมน์_${idx + 1}`;
    });

    const rows: Record<string, unknown>[] = [];
    for (let i = headerIdx + 1; i < matrix.length; i++) {
      const rowArr = matrix[i];
      if (!Array.isArray(rowArr)) continue;
      const hasAnyValue = rowArr.some((c) => String(c ?? '').trim() !== '');
      if (!hasAnyValue) continue;
      const rec: Record<string, unknown> = {};
      rawHeaders.forEach((h, colIdx) => {
        rec[h] = rowArr[colIdx] ?? '';
      });
      rows.push(rec);
    }

    if (rows.length > 0) {
      sheets.push({ sheetName, headers: rawHeaders, rows });
    }
  }

  return sheets;
}

export function buildImportPreview(
  sheet: ParsedWorkbookSheet,
  mapping: ColumnMapping,
  existingAssets: AssetItem[],
  reference: ReferenceConfig,
  settings: AgencySettings
): ImportPreviewRow[] {
  const byCode = new Map<string, AssetItem>();
  const byGfmis = new Map<string, AssetItem>();
  for (const asset of existingAssets) {
    if (asset.assetCode.trim()) {
      byCode.set(asset.assetCode.trim().toLowerCase(), asset);
    }
    if (asset.gfmisAssetNo.trim() && asset.gfmisAssetNo.trim() !== '-') {
      byGfmis.set(asset.gfmisAssetNo.trim().toLowerCase(), asset);
    }
  }

  const knownLocations = new Set(reference.locations.map((l) => l.trim()));
  const stampBase = Date.now();

  return sheet.rows.map((row, idx) => {
    const getVal = (key: ImportFieldKey): unknown => {
      const header = mapping[key];
      return header ? row[header] : undefined;
    };

    const rawCode = String(getVal('assetCode') ?? '').trim();
    const rawGfmis = String(getVal('gfmisAssetNo') ?? '').trim();
    const rawName = String(getVal('name') ?? '').trim();
    const warnings: string[] = [];

    if (!rawCode && !rawGfmis) {
      warnings.push('ไม่มีรหัสครุภัณฑ์หรือเลข GFMIS');
    }
    if (!rawName) {
      warnings.push('ไม่มีชื่อรายการครุภัณฑ์');
    }

    const dup =
      (rawCode ? byCode.get(rawCode.toLowerCase()) : undefined) ||
      (rawGfmis && rawGfmis !== '-'
        ? byGfmis.get(rawGfmis.toLowerCase())
        : undefined);

    const catMatch = matchCategoryCode(getVal('categoryCode'), reference);
    if (getVal('categoryCode') && !catMatch.matched) {
      warnings.push('เทียบรหัสประเภท APC ไม่ตรง (ใช้ค่าเริ่มต้นแทน)');
    }

    const parsedDate = normalizeImportDate(getVal('acquisitionDate'));
    if (!parsedDate) {
      warnings.push('ไม่พบหรือแปลงวันที่ได้มาไม่สำเร็จ');
    }

    const cost = parseCostNumber(getVal('cost'));
    if (cost <= 0) {
      warnings.push('ราคาทุนเป็น 0');
    }

    const rawLife = Number(getVal('usefulLifeYears'));
    const usefulLifeYears =
      Number.isFinite(rawLife) && rawLife > 0 ? rawLife : catMatch.defaultLife;

    const location =
      String(getVal('location') ?? '').trim() ||
      dup?.location ||
      reference.locations[0] ||
      'ห้องตรวจโรคทั่วไป';

    const gfmisRecordedRaw = getVal('gfmisRecordedCost');
    const gfmisRecordedCost =
      gfmisRecordedRaw !== undefined && String(gfmisRecordedRaw).trim() !== ''
        ? parseCostNumber(gfmisRecordedRaw)
        : undefined;

    const assetCode =
      rawCode || rawGfmis || `IMP-${settings.fiscalYear}-${idx + 1}`;

    const asset: AssetItem = {
      id: dup?.id || `ast-imp-${stampBase}-${idx}`,
      assetCode,
      gfmisAssetNo: rawGfmis || dup?.gfmisAssetNo || '-',
      name: rawName || dup?.name || `ครุภัณฑ์นำเข้า #${idx + 1}`,
      brandModel:
        String(getVal('brandModel') ?? '').trim() || dup?.brandModel || '',
      serialNumber:
        String(getVal('serialNumber') ?? '').trim() || dup?.serialNumber || '',
      categoryCode: getVal('categoryCode')
        ? catMatch.code
        : dup?.categoryCode || catMatch.code,
      location,
      acquisitionDate:
        parsedDate ||
        dup?.acquisitionDate ||
        `${settings.fiscalYear - 543}-01-01`,
      acquisitionMethod: getVal('acquisitionMethod')
        ? matchAcquisitionMethod(getVal('acquisitionMethod'))
        : dup?.acquisitionMethod || 'ซื้อ',
      fundingSource: getVal('fundingSource')
        ? matchFundingSource(getVal('fundingSource'), reference)
        : dup?.fundingSource || 'เงินบำรุง รพ.สต.',
      cost: cost > 0 ? cost : dup?.cost || 0,
      usefulLifeYears,
      status: getVal('status')
        ? matchStatus(getVal('status'))
        : dup?.status || 'ใช้งานปกติ',
      responsiblePerson:
        String(getVal('responsiblePerson') ?? '').trim() ||
        dup?.responsiblePerson ||
        settings.preparer.name ||
        '',
      unit: String(getVal('unit') ?? '').trim() || dup?.unit,
      documentNo:
        String(getVal('documentNo') ?? '').trim() || dup?.documentNo,
      gfmisRecordedCost: gfmisRecordedCost ?? dup?.gfmisRecordedCost,
      notes: String(getVal('notes') ?? '').trim() || dup?.notes,
      disposalDate: dup?.disposalDate,
      disposalReason: dup?.disposalReason,
      disposalDocNo: dup?.disposalDocNo,
      warrantyExpiryDate: dup?.warrantyExpiryDate,
      nextMaintenanceDate: dup?.nextMaintenanceDate,
      maintenanceIntervalDays: dup?.maintenanceIntervalDays,
      lastInspectedAt: dup?.lastInspectedAt,
      lastInspectedBy: dup?.lastInspectedBy,
      lastInspectionResult: dup?.lastInspectionResult,
      lastInspectionNote: dup?.lastInspectionNote,
    };

    return {
      rowIndex: idx + 1,
      asset,
      duplicateMatchId: dup?.id,
      duplicateMatchCode: dup?.assetCode,
      warnings,
      isNewLocation: Boolean(location && !knownLocations.has(location)),
    };
  });
}

export function downloadAssetImportTemplate(settings: AgencySettings): void {
  const rows = [
    [
      'รหัสครุภัณฑ์',
      'เลขที่สินทรัพย์ GFMIS',
      'รายการครุภัณฑ์',
      'ยี่ห้อ/รุ่น',
      'Serial Number',
      'รหัสประเภท (APC)',
      'สถานที่/ห้อง',
      'วันที่ได้มา',
      'วิธีได้มา',
      'แหล่งเงิน',
      'ราคาทุน',
      'อายุการใช้งาน',
      'สถานะการใช้งาน',
      'ผู้รับผิดชอบ',
      'หน่วยนับ',
      'เลขที่เอกสาร',
      'หมายเหตุ',
    ],
    [
      'รพสต-69-001',
      '100000012345',
      'เครื่องวัดความดันโลหิตอัตโนมัติ',
      'OMRON HBP-9030',
      'OMR-9030-881',
      '1206090101',
      'ห้องตรวจโรคทั่วไป',
      '15/10/2568',
      'ซื้อ',
      'เงินบำรุง รพ.สต.',
      24500,
      5,
      'ใช้งานปกติ',
      settings.preparer.name || 'เจ้าหน้าที่พัสดุ',
      'เครื่อง',
      'บส. 12/2569',
      'ตัวอย่างแถวสำหรับนำเข้า (ลบหรือแก้ทับได้)',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 18 },
    { wch: 30 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 14 },
    { wch: 12 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 20 },
    { wch: 10 },
    { wch: 16 },
    { wch: 28 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'นำเข้าครุภัณฑ์');
  XLSX.writeFile(wb, `แบบฟอร์มนำเข้าครุภัณฑ์_${settings.fiscalYear}.xlsx`);
}

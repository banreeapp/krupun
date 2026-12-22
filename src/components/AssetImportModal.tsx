import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  AgencySettings,
  AssetItem,
  ReferenceConfig,
} from '../types/asset';
import {
  autoDetectColumnMapping,
  buildImportPreview,
  ColumnMapping,
  downloadAssetImportTemplate,
  DuplicatePolicy,
  IMPORT_FIELD_LABELS,
  ImportFieldKey,
  parseAssetSpreadsheetFile,
  ParsedWorkbookSheet,
} from '../utils/assetImport';
import { formatInt, formatThaiDate, formatTHB } from '../utils/depreciation';

interface AssetImportModalProps {
  open: boolean;
  onClose: () => void;
  settings: AgencySettings;
  reference: ReferenceConfig;
  existingAssets: AssetItem[];
  onImportAssets: (payload: {
    mergedAssets: AssetItem[];
    newLocations: string[];
    addedCount: number;
    updatedCount: number;
  }) => void;
}

const ORDERED_FIELDS: ImportFieldKey[] = [
  'assetCode',
  'gfmisAssetNo',
  'name',
  'brandModel',
  'serialNumber',
  'categoryCode',
  'location',
  'acquisitionDate',
  'cost',
  'usefulLifeYears',
  'acquisitionMethod',
  'fundingSource',
  'status',
  'responsiblePerson',
  'unit',
  'documentNo',
  'gfmisRecordedCost',
  'notes',
];

export function AssetImportModal({
  open,
  onClose,
  settings,
  reference,
  existingAssets,
  onImportAssets,
}: AssetImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState<number>(0);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [duplicatePolicy, setDuplicatePolicy] =
    useState<DuplicatePolicy>('update');
  const [addNewLocations, setAddNewLocations] = useState<boolean>(true);
  const [showMappingEditor, setShowMappingEditor] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string>('');

  const activeSheet = sheets[selectedSheetIndex] || null;

  const previewRows = useMemo(() => {
    if (!activeSheet) return [];
    return buildImportPreview(
      activeSheet,
      mapping,
      existingAssets,
      reference,
      settings
    );
  }, [activeSheet, mapping, existingAssets, reference, settings]);

  const summaryStats = useMemo(() => {
    let newCount = 0;
    let duplicateCount = 0;
    let warningCount = 0;
    const newLocs = new Set<string>();

    for (const r of previewRows) {
      if (r.duplicateMatchId) {
        duplicateCount += 1;
      } else {
        newCount += 1;
      }
      if (r.warnings.length > 0) warningCount += 1;
      if (r.isNewLocation && (!r.duplicateMatchId || duplicatePolicy === 'update')) {
        newLocs.add(r.asset.location);
      }
    }

    const willApplyCount =
      duplicatePolicy === 'update' ? newCount + duplicateCount : newCount;

    return {
      total: previewRows.length,
      newCount,
      duplicateCount,
      warningCount,
      willApplyCount,
      newLocations: Array.from(newLocs),
    };
  }, [previewRows, duplicatePolicy]);

  if (!open) return null;

  const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setParseError('');
    try {
      const parsed = await parseAssetSpreadsheetFile(file);
      if (parsed.length === 0) {
        setParseError('ไม่พบข้อมูลตารางหรือแถวหัวตารางในไฟล์นี้');
        setSheets([]);
        setFileName('');
        return;
      }
      setFileName(file.name);
      setSheets(parsed);
      setSelectedSheetIndex(0);
      setMapping(autoDetectColumnMapping(parsed[0].headers));
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถอ่านไฟล์ Excel/CSV นี้ได้ กรุณาตรวจสอบรูปแบบไฟล์'
      );
      setSheets([]);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleSheetChange = (idx: number) => {
    setSelectedSheetIndex(idx);
    const target = sheets[idx];
    if (target) {
      setMapping(autoDetectColumnMapping(target.headers));
    }
  };

  const handleConfirmImport = () => {
    if (!activeSheet || summaryStats.willApplyCount === 0) return;

    const updatedMap = new Map<string, AssetItem>();
    for (const a of existingAssets) {
      updatedMap.set(a.id, a);
    }

    const newAssetsToPrepend: AssetItem[] = [];
    let addedCount = 0;
    let updatedCount = 0;

    for (const row of previewRows) {
      if (row.duplicateMatchId) {
        if (duplicatePolicy === 'update') {
          updatedMap.set(row.duplicateMatchId, row.asset);
          updatedCount += 1;
        }
      } else {
        newAssetsToPrepend.push(row.asset);
        addedCount += 1;
      }
    }

    const mergedAssets = [
      ...newAssetsToPrepend,
      ...existingAssets.map((a) => updatedMap.get(a.id) || a),
    ];

    onImportAssets({
      mergedAssets,
      newLocations: addNewLocations ? summaryStats.newLocations : [],
      addedCount,
      updatedCount,
    });
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-950 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                นำเข้าข้อมูลครุภัณฑ์จาก Excel / CSV / รายงาน New GFMIS
              </h2>
              <p className="text-xs text-slate-500 truncate">
                เทียบคอลัมน์อัตโนมัติ แปลงวันที่ พ.ศ./ค.ศ. ตรวจสอบรหัสซ้ำและพรีวิวก่อนบันทึก
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* File Upload & Template Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-8 border-2 border-dashed border-slate-300 rounded-xl p-4 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900">
                  {fileName
                    ? `ไฟล์ที่เลือก: ${fileName}`
                    : 'เลือกไฟล์ Excel (.xlsx / .xls) หรือ CSV จากทะเบียนเดิม / New GFMIS Thai'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  รองรับคอลัมน์ภาษาไทยและอังกฤษ วันที่ พ.ศ. (dd/mm/2569) หรือ Excel Date
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleSelectFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {loading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{fileName ? 'เปลี่ยนไฟล์ใหม่' : 'เลือกไฟล์นำเข้า'}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-4 border border-slate-200 rounded-xl p-4 bg-white flex flex-col justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">
                ยังไม่มีไฟล์ต้นแบบ?
              </div>
              <p className="text-[11px] text-slate-500">
                ดาวน์โหลดไฟล์ Excel ต้นแบบพร้อมหัวตารางมาตรฐานเพื่อกรอกหรือวางข้อมูลจำนวนมาก
              </p>
              <button
                type="button"
                onClick={() => downloadAssetImportTemplate(settings)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ดาวน์โหลดแบบฟอร์ม Excel</span>
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {activeSheet && (
            <>
              {/* Sheet selector + Duplicate Handling + Mapping Toggle */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {sheets.length > 1 && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-700">
                          แผ่นงาน (Sheet):
                        </span>
                        <select
                          value={selectedSheetIndex}
                          onChange={(e) =>
                            handleSheetChange(Number(e.target.value))
                          }
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {sheets.map((s, idx) => (
                            <option key={s.sheetName} value={idx}>
                              {s.sheetName} ({s.rows.length} แถว)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1">
                      <button
                        type="button"
                        onClick={() => setDuplicatePolicy('update')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          duplicatePolicy === 'update'
                            ? 'bg-emerald-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        อัปเดตรหัสซ้ำ + เพิ่มรายการใหม่
                      </button>
                      <button
                        type="button"
                        onClick={() => setDuplicatePolicy('skip')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          duplicatePolicy === 'skip'
                            ? 'bg-emerald-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        ข้ามรหัสซ้ำ เพิ่มเฉพาะรายการใหม่
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMappingEditor((v) => !v)}
                    className="text-xs font-medium text-emerald-900 hover:underline whitespace-nowrap"
                  >
                    {showMappingEditor
                      ? 'ซ่อนตารางเทียบคอลัมน์'
                      : 'แก้ไขการจับคู่คอลัมน์'}
                  </button>
                </div>

                {showMappingEditor && (
                  <div className="pt-2 border-t border-slate-200">
                    <div className="text-[11px] font-semibold text-slate-700 mb-2">
                      ตรวจสอบ/ปรับการเทียบคอลัมน์จากไฟล์ ({activeSheet.headers.length} คอลัมน์)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                      {ORDERED_FIELDS.map((fieldKey) => (
                        <div key={fieldKey}>
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5 truncate">
                            {IMPORT_FIELD_LABELS[fieldKey]}
                          </label>
                          <select
                            value={mapping[fieldKey] || ''}
                            onChange={(e) =>
                              setMapping((prev) => ({
                                ...prev,
                                [fieldKey]: e.target.value || undefined,
                              }))
                            }
                            className={`w-full px-2 py-1.5 text-xs rounded-lg border bg-white ${
                              mapping[fieldKey]
                                ? 'border-emerald-300 text-slate-900'
                                : 'border-slate-300 text-slate-500'
                            }`}
                          >
                            <option value="">-- ไม่นำเข้า --</option>
                            {activeSheet.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {summaryStats.newLocations.length > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={addNewLocations}
                      onChange={(e) => setAddNewLocations(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-900 focus:ring-emerald-800"
                    />
                    <span>
                      เพิ่มสถานที่/ห้องใหม่ที่พบในไฟล์ ({summaryStats.newLocations.join(', ')}) เข้ารายการอ้างอิงอัตโนมัติ
                    </span>
                  </label>
                )}
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-lg px-3.5 py-2.5 bg-white">
                  <div className="text-[11px] text-slate-500">ทั้งหมดในไฟล์</div>
                  <div className="text-lg font-bold font-mono-num text-slate-900">
                    {formatInt(summaryStats.total)} รายการ
                  </div>
                </div>
                <div className="border border-emerald-200 rounded-lg px-3.5 py-2.5 bg-emerald-50/60">
                  <div className="text-[11px] text-emerald-800">รายการใหม่</div>
                  <div className="text-lg font-bold font-mono-num text-emerald-950">
                    +{formatInt(summaryStats.newCount)} รายการ
                  </div>
                </div>
                <div className="border border-amber-200 rounded-lg px-3.5 py-2.5 bg-amber-50/60">
                  <div className="text-[11px] text-amber-800">
                    รหัสซ้ำ ({duplicatePolicy === 'update' ? 'อัปเดตทับ' : 'ข้าม'})
                  </div>
                  <div className="text-lg font-bold font-mono-num text-amber-950">
                    {formatInt(summaryStats.duplicateCount)} รายการ
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg px-3.5 py-2.5 bg-white">
                  <div className="text-[11px] text-slate-500">แถวที่มีคำเตือน</div>
                  <div className="text-lg font-bold font-mono-num text-slate-900">
                    {formatInt(summaryStats.warningCount)} รายการ
                  </div>
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-[320px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[11px] text-slate-700 z-10">
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap">แถว</th>
                        <th className="py-2 px-3 whitespace-nowrap">การดำเนินการ</th>
                        <th className="py-2 px-3 whitespace-nowrap">รหัสครุภัณฑ์ / GFMIS</th>
                        <th className="py-2 px-3 min-w-[180px]">รายการครุภัณฑ์</th>
                        <th className="py-2 px-3 whitespace-nowrap">ประเภท (APC)</th>
                        <th className="py-2 px-3 whitespace-nowrap">สถานที่</th>
                        <th className="py-2 px-3 whitespace-nowrap">วันที่ได้มา</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">ราคาทุน</th>
                        <th className="py-2 px-3 min-w-[140px]">หมายเหตุตรวจสอบ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {previewRows.slice(0, 200).map((row) => {
                        const actionLabel = row.duplicateMatchId
                          ? duplicatePolicy === 'update'
                            ? 'อัปเดตเดิม'
                            : 'ข้ามรายการซ้ำ'
                          : 'เพิ่มใหม่';
                        const actionCls = row.duplicateMatchId
                          ? duplicatePolicy === 'update'
                            ? 'text-amber-800 bg-amber-50 border-amber-200'
                            : 'text-slate-600 bg-slate-100 border-slate-200'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200';
                        return (
                          <tr key={row.rowIndex} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono-num text-slate-500">
                              {row.rowIndex}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${actionCls}`}
                              >
                                {actionLabel}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono-num">
                              <div className="font-medium text-slate-900">
                                {row.asset.assetCode}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                GFMIS: {row.asset.gfmisAssetNo}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-medium text-slate-900">
                                {row.asset.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.asset.brandModel || '-'}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-mono-num text-slate-700">
                              {row.asset.categoryCode}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              {row.asset.location}
                            </td>
                            <td className="py-2 px-3 font-mono-num whitespace-nowrap text-slate-700">
                              {formatThaiDate(row.asset.acquisitionDate)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                              {formatTHB(row.asset.cost)}
                            </td>
                            <td className="py-2 px-3 text-[11px]">
                              {row.warnings.length > 0 ? (
                                <span className="text-amber-700">
                                  {row.warnings.join(', ')}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>ข้อมูลพร้อมนำเข้า</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {previewRows.length > 200 && (
                  <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                    แสดงตัวอย่าง 200 แถวแรกจากทั้งหมด {formatInt(previewRows.length)} แถว (เมื่อกดนำเข้าจะประมวลผลครบทั้งหมด)
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            {activeSheet
              ? `พร้อมนำเข้าจริง ${formatInt(summaryStats.willApplyCount)} รายการ (เพิ่มใหม่ ${formatInt(
                  summaryStats.newCount
                )}${
                  duplicatePolicy === 'update'
                    ? `, อัปเดต ${formatInt(summaryStats.duplicateCount)}`
                    : `, ข้ามซ้ำ ${formatInt(summaryStats.duplicateCount)}`
                })`
              : 'กรุณาเลือกไฟล์ Excel หรือ CSV เพื่อเริ่มต้นนำเข้า'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={!activeSheet || summaryStats.willApplyCount === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-900 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                ยืนยันนำเข้า ({formatInt(summaryStats.willApplyCount)} รายการ)
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

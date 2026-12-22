import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  FileText,
  MapPin,
  QrCode,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AgencySettings,
  AssetItem,
  AssetStatus,
  InspectionResult,
  ReferenceConfig,
} from '../types/asset';
import { formatInt, formatThaiDate, formatTHB } from '../utils/depreciation';
import { AssetStatusLabel } from './StatusBadge';

export interface AssetInspectionUpdate {
  assetId: string;
  status?: AssetStatus;
  location?: string;
  inspectionResult: InspectionResult;
  inspectionNote?: string;
}

interface QrScanInspectModalProps {
  open: boolean;
  onClose: () => void;
  assets: AssetItem[];
  reference: ReferenceConfig;
  settings: AgencySettings;
  inspectorName: string;
  onRecordInspection: (update: AssetInspectionUpdate) => void;
  onOpenMaintenanceForAsset: (assetId: string) => void;
  onViewIndividual: (assetId: string) => void;
}

export function resolveAssetFromScannedPayload(
  rawText: string,
  assets: AssetItem[]
): AssetItem | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const param = url.searchParams.get('asset');
      if (param) candidate = param.trim();
    } else if (trimmed.includes('?asset=')) {
      const idx = trimmed.indexOf('?asset=');
      candidate = decodeURIComponent(trimmed.slice(idx + 7).split('&')[0]).trim();
    }
  } catch {
    // fallback to raw text
  }

  const q = candidate.toLowerCase();
  return (
    assets.find((a) => a.assetCode.trim().toLowerCase() === q) ||
    assets.find((a) => a.id.trim().toLowerCase() === q) ||
    assets.find(
      (a) =>
        a.gfmisAssetNo.trim() &&
        a.gfmisAssetNo.trim() !== '-' &&
        a.gfmisAssetNo.trim().toLowerCase() === q
    ) ||
    assets.find(
      (a) => a.serialNumber.trim() && a.serialNumber.trim().toLowerCase() === q
    ) ||
    null
  );
}

const READER_ELEMENT_ID = 'asset-qr-camera-reader';

export function QrScanInspectModal({
  open,
  onClose,
  assets,
  reference,
  inspectorName,
  onRecordInspection,
  onOpenMaintenanceForAsset,
  onViewIndividual,
}: QrScanInspectModalProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [lastScannedRaw, setLastScannedRaw] = useState('');
  const [matchedAssetId, setMatchedAssetId] = useState<string | null>(null);
  const [notFoundText, setNotFoundText] = useState('');
  const [observedLocation, setObservedLocation] = useState('');
  const [inspectionNote, setInspectionNote] = useState('');
  const [actionBanner, setActionBanner] = useState('');
  const [sessionScannedIds, setSessionScannedIds] = useState<string[]>([]);

  const matchedAsset = useMemo(
    () => assets.find((a) => a.id === matchedAssetId) || null,
    [assets, matchedAssetId]
  );

  const suggestions = useMemo(() => {
    const q = manualInput.trim().toLowerCase();
    if (!q) return [];
    return assets
      .filter((a) => {
        const hay =
          `${a.assetCode} ${a.gfmisAssetNo} ${a.name} ${a.serialNumber} ${a.location}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 6);
  }, [assets, manualInput]);

  const stopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // ignore stop error
      }
      try {
        instance.clear();
      } catch {
        // ignore clear error
      }
    }
    setCameraActive(false);
  };

  const handleDecodedCode = (decodedText: string) => {
    setLastScannedRaw(decodedText);
    setActionBanner('');
    const found = resolveAssetFromScannedPayload(decodedText, assets);
    if (found) {
      setMatchedAssetId(found.id);
      setObservedLocation(found.location);
      setInspectionNote('');
      setNotFoundText('');
    } else {
      setMatchedAssetId(null);
      setNotFoundText(decodedText);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    setNotFoundText('');
    await stopCamera();

    try {
      const scanner = new Html5Qrcode(READER_ELEMENT_ID, { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 230, height: 180 },
        },
        (decodedText) => {
          handleDecodedCode(decodedText);
          void stopCamera();
        },
        () => {
          // ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์กล้องหรือพิมพ์รหัสครุภัณฑ์ด้านล่าง';
      setCameraError(msg);
      setCameraActive(false);
    }
  };

  useEffect(() => {
    if (!open) {
      void stopCamera();
      return;
    }
    setMatchedAssetId(null);
    setNotFoundText('');
    setActionBanner('');
    setManualInput('');
    // Auto-start camera when opened (fails gracefully on devices without camera)
    const timer = window.setTimeout(() => {
      void startCamera();
    }, 150);

    return () => {
      window.clearTimeout(timer);
      void stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedCode(manualInput);
  };

  const applyInspectionAction = (
    mode: 'normal' | 'repair' | 'disposal'
  ) => {
    if (!matchedAsset) return;
    const movedRoom =
      observedLocation.trim() && observedLocation !== matchedAsset.location;

    if (mode === 'normal') {
      onRecordInspection({
        assetId: matchedAsset.id,
        status: 'ใช้งานปกติ',
        location: movedRoom ? observedLocation : undefined,
        inspectionResult: movedRoom
          ? 'ย้ายสถานที่/รออัปเดต'
          : 'พบตรงตามทะเบียน',
        inspectionNote: inspectionNote.trim() || undefined,
      });
      setActionBanner(
        movedRoom
          ? `บันทึกตรวจพบแล้ว และอัปเดตสถานที่ใหม่เป็น "${observedLocation}" เรียบร้อย`
          : 'บันทึกยืนยันตรวจพบครุภัณฑ์สภาพปกติเรียบร้อย'
      );
    } else if (mode === 'repair') {
      onRecordInspection({
        assetId: matchedAsset.id,
        status: 'รอซ่อม',
        location: movedRoom ? observedLocation : undefined,
        inspectionResult: 'พบแต่ชำรุด/รอซ่อม',
        inspectionNote: inspectionNote.trim() || 'แจ้งซ่อมจากการสแกน QR หน้าเครื่อง',
      });
      setSessionScannedIds((prev) =>
        prev.includes(matchedAsset.id) ? prev : [...prev, matchedAsset.id]
      );
      void stopCamera();
      onClose();
      onOpenMaintenanceForAsset(matchedAsset.id);
      return;
    } else {
      onRecordInspection({
        assetId: matchedAsset.id,
        status: 'ชำรุดรอจำหน่าย',
        location: movedRoom ? observedLocation : undefined,
        inspectionResult: 'พบแต่ชำรุด/รอซ่อม',
        inspectionNote: inspectionNote.trim() || 'แจ้งชำรุดรอเสนอจำหน่ายหน้าเครื่อง',
      });
      setActionBanner('บันทึกสถานะ "ชำรุดรอจำหน่าย" และเวลาตรวจนับเรียบร้อย');
    }

    setSessionScannedIds((prev) =>
      prev.includes(matchedAsset.id) ? prev : [...prev, matchedAsset.id]
    );
  };

  const handleScanNext = () => {
    setMatchedAssetId(null);
    setNotFoundText('');
    setActionBanner('');
    setManualInput('');
    setInspectionNote('');
    void startCamera();
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-emerald-950 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className="w-5 h-5 text-emerald-200 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">
                สแกน QR / บาร์โค้ด เพื่อตรวจนับพัสดุหน้าเครื่อง
              </h2>
              <p className="text-[11px] text-emerald-200 truncate">
                ผู้ตรวจ: {inspectorName || 'เจ้าหน้าที่พัสดุ'} · ตรวจแล้วในรอบนี้{' '}
                {formatInt(sessionScannedIds.length)} / {formatInt(assets.length)} รายการ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void stopCamera();
              onClose();
            }}
            className="p-1.5 text-emerald-100 hover:text-white hover:bg-emerald-900 rounded-lg"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Camera Viewfinder + Manual Search */}
          {!matchedAsset && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-6 space-y-2.5">
                <div className="rounded-xl overflow-hidden border border-slate-300 bg-slate-950 min-h-[220px] flex flex-col items-center justify-center relative">
                  <div id={READER_ELEMENT_ID} className="w-full" />
                  {!cameraActive && (
                    <div className="p-5 text-center space-y-2.5">
                      <Camera className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="text-xs text-slate-300">
                        {cameraError
                          ? cameraError
                          : 'กดปุ่มด้านล่างเพื่อเปิดกล้องสแกน QR Code หรือบาร์โค้ด Code 128'}
                      </div>
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-600 rounded-lg"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>เปิดกล้องสแกน</span>
                      </button>
                    </div>
                  )}
                </div>
                {cameraActive && (
                  <button
                    type="button"
                    onClick={() => void stopCamera()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>หยุดกล้องชั่วคราว</span>
                  </button>
                )}
              </div>

              <div className="md:col-span-6 space-y-3">
                <form onSubmit={handleManualLookup} className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    หรือค้นหา / ยิงเครื่องอ่านบาร์โค้ด (USB/Bluetooth)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={manualInput}
                        onChange={(e) => setManualInput(e.target.value)}
                        placeholder="พิมพ์รหัสครุภัณฑ์, GFMIS, S/N, หรือชื่อ..."
                        className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      ค้นหา
                    </button>
                  </div>
                </form>

                {suggestions.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
                    {suggestions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setMatchedAssetId(item.id);
                          setObservedLocation(item.location);
                          setNotFoundText('');
                          setActionBanner('');
                          void stopCamera();
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-emerald-50 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold font-mono-num text-emerald-950">
                            {item.assetCode}
                          </span>
                          <AssetStatusLabel status={item.status} />
                        </div>
                        <div className="text-xs text-slate-800 truncate mt-0.5">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.location}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {notFoundText && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        ไม่พบครุภัณฑ์ตรงกับรหัสที่สแกน
                      </div>
                      <div className="text-[11px] font-mono-num break-all mt-0.5">
                        ค่าที่อ่านได้: {notFoundText}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Matched Asset & Instant Field Inspection Actions */}
          {matchedAsset && (
            <div className="space-y-4">
              {actionBanner && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{actionBanner}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleScanNext}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                  >
                    สแกนรายการถัดไป
                  </button>
                </div>
              )}

              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-sm font-bold text-emerald-950">
                        {matchedAsset.assetCode}
                      </span>
                      <AssetStatusLabel status={matchedAsset.status} />
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">
                      {matchedAsset.name}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {matchedAsset.brandModel || '-'} · GFMIS:{' '}
                      <span className="font-mono-num">
                        {matchedAsset.gfmisAssetNo || '-'}
                      </span>{' '}
                      · ราคาทุน{' '}
                      <span className="font-mono-num font-semibold">
                        {formatTHB(matchedAsset.cost)} บาท
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void stopCamera();
                      onClose();
                      onViewIndividual(matchedAsset.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>ดูทะเบียนรายตัว</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs bg-white border border-slate-200 rounded-lg p-3">
                  <div>
                    <span className="text-slate-500">สถานที่ในทะเบียน:</span>{' '}
                    <span className="font-medium text-slate-900">
                      {matchedAsset.location}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">ผู้รับผิดชอบ:</span>{' '}
                    <span className="font-medium text-slate-900">
                      {matchedAsset.responsiblePerson || '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">ตรวจนับล่าสุด:</span>{' '}
                    <span className="font-medium text-slate-900">
                      {matchedAsset.lastInspectedAt
                        ? `${formatThaiDate(
                            matchedAsset.lastInspectedAt.slice(0, 10)
                          )} (${matchedAsset.lastInspectionResult || 'ตรวจแล้ว'})`
                        : 'ยังไม่เคยบันทึกตรวจนับ'}
                    </span>
                  </div>
                </div>

                {lastScannedRaw && (
                  <div className="text-[11px] text-slate-400 font-mono-num truncate">
                    รหัสที่สแกน: {lastScannedRaw}
                  </div>
                )}
              </div>

              {/* Field Update Form */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-800" />
                      <span>สถานที่ที่ตรวจพบจริง (ปรับหากย้ายห้อง)</span>
                    </label>
                    <select
                      value={observedLocation}
                      onChange={(e) => setObservedLocation(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {!reference.locations.includes(matchedAsset.location) && (
                        <option value={matchedAsset.location}>
                          {matchedAsset.location}
                        </option>
                      )}
                      {reference.locations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      หมายเหตุตรวจนับหน้าเครื่อง (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      value={inspectionNote}
                      onChange={(e) => setInspectionNote(e.target.value)}
                      placeholder="เช่น สภาพสมบูรณ์ ใช้งานได้ปกติ / สายชาร์จชำรุด"
                      className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => applyInspectionAction('normal')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>ยืนยันตรวจพบสภาพปกติ</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyInspectionAction('repair')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>พบปัญหา / แจ้งซ่อมทันที</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyInspectionAction('disposal')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>แจ้งชำรุดรอจำหน่าย</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleScanNext}
                    className="ml-auto px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    สแกนรายการอื่น
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

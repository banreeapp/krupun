import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import {
  AgencySettings,
  AssetItem,
  ReferenceConfig,
} from '../types/asset';
import {
  calculateAssetDepreciation,
  formatInt,
  formatTHB,
  getFiscalYearOfDate,
  getFiscalYearWindow,
  parseISODate,
  round2,
} from '../utils/depreciation';

interface AccumulatedDepreciationChartProps {
  settings: AgencySettings;
  reference: ReferenceConfig;
  assets: AssetItem[];
}

type RangeMode = '5y' | 'all' | 'forecast';

interface YearlyAccumPoint {
  fiscalYear: number;
  periodLabel: string;
  assetCount: number;
  depreciableCount: number;
  totalCost: number;
  broughtForward: number;
  thisYearDep: number;
  accumulatedDep: number;
  netBookValue: number;
  isCurrent: boolean;
  isForecast: boolean;
}

function getNiceScaleMax(rawMax: number): number {
  if (rawMax <= 0) return 100_000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let niceNormalized = 1;
  if (normalized <= 1.2) niceNormalized = 1.2;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  else niceNormalized = 10;
  return niceNormalized * magnitude;
}

function formatCompactTHB(value: number): string {
  if (value === 0) return '0';
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${m >= 10 ? m.toFixed(1) : m.toFixed(2).replace(/\.?0+$/, '')} ลบ.`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(value));
}

export function AccumulatedDepreciationChart({
  settings,
  reference,
  assets,
}: AccumulatedDepreciationChartProps) {
  const [rangeMode, setRangeMode] = useState<RangeMode>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [selectedFY, setSelectedFY] = useState<number>(settings.fiscalYear);
  const [hoveredFY, setHoveredFY] = useState<number | null>(null);
  const [showTable, setShowTable] = useState<boolean>(false);

  useEffect(() => {
    setSelectedFY(settings.fiscalYear);
  }, [settings.fiscalYear]);

  const availableCategories = useMemo(() => {
    const usedCodes = new Set(
      assets
        .filter((a) => a.status !== 'จำหน่ายแล้ว')
        .map((a) => a.categoryCode)
    );
    return reference.categories.filter((c) => usedCodes.has(c.apcCode));
  }, [assets, reference.categories]);

  const series = useMemo<YearlyAccumPoint[]>(() => {
    const activeAssets = assets.filter((a) => {
      if (a.status === 'จำหน่ายแล้ว') return false;
      if (categoryFilter !== 'ALL' && a.categoryCode !== categoryFilter) {
        return false;
      }
      return true;
    });

    if (activeAssets.length === 0) return [];

    let earliestFY = settings.fiscalYear;
    for (const asset of activeAssets) {
      const d = parseISODate(asset.acquisitionDate);
      if (!d) continue;
      const fy = getFiscalYearOfDate(d);
      if (fy < earliestFY) earliestFY = fy;
    }

    const endFY =
      rangeMode === 'forecast' ? settings.fiscalYear + 3 : settings.fiscalYear;
    const startFY =
      rangeMode === '5y'
        ? Math.max(earliestFY, settings.fiscalYear - 4)
        : earliestFY;

    const bucketMap = new Map<number, YearlyAccumPoint>();
    for (let fy = startFY; fy <= endFY; fy++) {
      bucketMap.set(fy, {
        fiscalYear: fy,
        periodLabel: getFiscalYearWindow(fy).labelShort,
        assetCount: 0,
        depreciableCount: 0,
        totalCost: 0,
        broughtForward: 0,
        thisYearDep: 0,
        accumulatedDep: 0,
        netBookValue: 0,
        isCurrent: fy === settings.fiscalYear,
        isForecast: fy > settings.fiscalYear,
      });
    }

    const catByCode = new Map(
      reference.categories.map((c) => [c.apcCode, c] as const)
    );
    const horizonSettings: AgencySettings = { ...settings, fiscalYear: endFY };

    for (const asset of activeAssets) {
      const acqDate = parseISODate(asset.acquisitionDate);
      if (!acqDate) continue;
      const acqFY = getFiscalYearOfDate(acqDate);
      if (acqFY > endFY) continue;

      const cat = catByCode.get(asset.categoryCode);
      const dep = calculateAssetDepreciation(asset, horizonSettings, cat);
      const scheduleByFY = new Map(
        dep.schedule.map((row) => [row.fiscalYear, row] as const)
      );
      const lastScheduleRow =
        dep.schedule.length > 0 ? dep.schedule[dep.schedule.length - 1] : null;

      for (let fy = Math.max(startFY, acqFY); fy <= endFY; fy++) {
        const bucket = bucketMap.get(fy);
        if (!bucket) continue;
        bucket.assetCount += 1;
        bucket.totalCost += asset.cost;

        if (!dep.isDepreciable) {
          bucket.netBookValue += asset.cost;
          continue;
        }

        bucket.depreciableCount += 1;
        const row = scheduleByFY.get(fy);
        if (row) {
          bucket.broughtForward += row.broughtForward;
          bucket.thisYearDep += row.depreciationThisYear;
          bucket.accumulatedDep += row.accumulated;
          bucket.netBookValue += row.netBookValue;
        } else if (lastScheduleRow && fy > lastScheduleRow.fiscalYear) {
          bucket.broughtForward += lastScheduleRow.accumulated;
          bucket.accumulatedDep += lastScheduleRow.accumulated;
          bucket.netBookValue += lastScheduleRow.netBookValue;
        }
      }
    }

    return Array.from(bucketMap.values()).map((b) => ({
      ...b,
      totalCost: round2(b.totalCost),
      broughtForward: round2(b.broughtForward),
      thisYearDep: round2(b.thisYearDep),
      accumulatedDep: round2(b.accumulatedDep),
      netBookValue: round2(b.netBookValue),
    }));
  }, [assets, categoryFilter, rangeMode, reference.categories, settings]);

  const activePoint = useMemo(() => {
    if (series.length === 0) return null;
    const targetFY = hoveredFY ?? selectedFY;
    return (
      series.find((p) => p.fiscalYear === targetFY) ||
      series.find((p) => p.fiscalYear === settings.fiscalYear) ||
      series[series.length - 1]
    );
  }, [hoveredFY, selectedFY, series, settings.fiscalYear]);

  // SVG layout coordinates
  const padLeft = 64;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 42;
  const plotHeight = 220;
  const svgHeight = padTop + plotHeight + padBottom;
  const slotWidth = series.length > 12 ? 56 : series.length > 8 ? 68 : 88;
  const plotWidth = Math.max(640, series.length * slotWidth);
  const svgWidth = padLeft + plotWidth + padRight;
  const actualSlot = series.length > 0 ? plotWidth / series.length : slotWidth;
  const barWidth = Math.min(44, Math.max(20, actualSlot * 0.56));

  const rawMaxAccum = Math.max(0, ...series.map((p) => p.accumulatedDep));
  const scaleMax = getNiceScaleMax(rawMaxAccum);
  const tickCount = 4;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) =>
    round2((scaleMax / tickCount) * i)
  );

  const activeDepRatio =
    activePoint && activePoint.totalCost > 0
      ? Math.min(100, (activePoint.accumulatedDep / activePoint.totalCost) * 100)
      : 0;

  return (
    <section className="print-surface bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              แผนภูมิแท่งสถิติค่าเสื่อมราคาสะสมแยกตามปีงบประมาณ
            </h2>
            <p className="text-xs text-slate-500">
              แสดงยอดค่าเสื่อมราคาสะสมของครุภัณฑ์คงอยู่ ณ สิ้นปีงบประมาณ (30 ก.ย.) ตามวิธีเส้นตรง (มูลค่าซาก 1 บาท)
            </p>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="กรองตามประเภทครุภัณฑ์"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 max-w-[210px]"
          >
            <option value="ALL">ทุกประเภทครุภัณฑ์</option>
            {availableCategories.map((cat) => (
              <option key={cat.apcCode} value={cat.apcCode}>
                {cat.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                { id: '5y', label: '5 ปีล่าสุด' },
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'forecast', label: 'คาดการณ์ +3 ปี' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeMode(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  rangeMode === opt.id
                    ? 'bg-white text-emerald-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {series.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg">
          ยังไม่มีข้อมูลครุภัณฑ์ที่ระบุวันที่ได้มาสำหรับแสดงกราฟค่าเสื่อมราคาสะสม
        </div>
      ) : (
        <>
          {/* Interactive Selected / Hovered Fiscal Year Summary Strip */}
          {activePoint && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">
                  ปีงบประมาณที่แสดง{' '}
                  {activePoint.isCurrent
                    ? '(ปีปัจจุบัน)'
                    : activePoint.isForecast
                    ? '(คาดการณ์)'
                    : '(ย้อนหลัง)'}
                </div>
                <div className="text-sm font-bold text-slate-900 font-mono-num mt-0.5">
                  พ.ศ. {activePoint.fiscalYear}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {activePoint.periodLabel} · {formatInt(activePoint.depreciableCount)}/{formatInt(activePoint.assetCount)} รายการคิดค่าเสื่อม
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">ค่าเสื่อมราคาสะสมสิ้นปี</div>
                <div className="text-sm font-bold text-emerald-900 font-mono-num mt-0.5">
                  {formatTHB(activePoint.accumulatedDep)} ฿
                </div>
                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                  คิดเป็น {activeDepRatio.toFixed(1)}% ของราคาทุนรวม
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">ค่าเสื่อมราคาเพิ่มในปีนี้</div>
                <div className="text-sm font-bold text-amber-700 font-mono-num mt-0.5">
                  +{formatTHB(activePoint.thisYearDep)} ฿
                </div>
                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                  ยกมาจากปีก่อน {formatTHB(activePoint.broughtForward)} ฿
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500">มูลค่าสุทธิตามบัญชี (NBV)</div>
                <div className="text-sm font-bold text-slate-900 font-mono-num mt-0.5">
                  {formatTHB(activePoint.netBookValue)} ฿
                </div>
                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                  ราคาทุนสะสม {formatTHB(activePoint.totalCost)} ฿
                </div>
              </div>
            </div>
          )}

          {/* Vector Bar Chart */}
          <div className="w-full overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full min-w-[600px] h-auto select-none"
              role="img"
              aria-label="แผนภูมิแท่งแสดงสถิติค่าเสื่อมราคาสะสมแยกตามปีงบประมาณ"
              onMouseLeave={() => setHoveredFY(null)}
            >
              <defs>
                <pattern
                  id="forecast-bar-stripe"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="#d1fae5" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="#059669"
                    strokeOpacity="0.32"
                    strokeWidth="2"
                  />
                </pattern>
              </defs>

              {/* Horizontal Gridlines & Y-Axis Labels */}
              {ticks.map((tick) => {
                const y = padTop + plotHeight - (tick / scaleMax) * plotHeight;
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={padLeft + plotWidth}
                      y2={y}
                      stroke={tick === 0 ? '#94a3b8' : '#e2e8f0'}
                      strokeWidth={tick === 0 ? 1.2 : 1}
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 10}
                      y={y + 4}
                      textAnchor="end"
                      fill="#64748b"
                      fontSize="11"
                      className="font-mono-num"
                    >
                      {formatCompactTHB(tick)}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {series.map((point, idx) => {
                const slotX = padLeft + idx * actualSlot;
                const barX = slotX + (actualSlot - barWidth) / 2;
                const centerX = slotX + actualSlot / 2;
                const baselineY = padTop + plotHeight;

                const totalBarH =
                  point.accumulatedDep > 0
                    ? Math.max(3, (point.accumulatedDep / scaleMax) * plotHeight)
                    : 0;
                const bfH =
                  point.accumulatedDep > 0
                    ? (point.broughtForward / point.accumulatedDep) * totalBarH
                    : 0;
                const thisYearH = Math.max(0, totalBarH - bfH);

                const topY = baselineY - totalBarH;
                const bfY = baselineY - bfH;
                const isActive = activePoint?.fiscalYear === point.fiscalYear;

                const bfFill = point.isForecast
                  ? 'url(#forecast-bar-stripe)'
                  : point.isCurrent
                  ? '#064e3b'
                  : '#047857';
                const annualFill = point.isForecast
                  ? '#34d399'
                  : point.isCurrent
                  ? '#d97706'
                  : '#10b981';

                return (
                  <g
                    key={point.fiscalYear}
                    className="cursor-pointer focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`ปีงบประมาณ ${point.fiscalYear} ค่าเสื่อมราคาสะสม ${formatTHB(
                      point.accumulatedDep
                    )} บาท ค่าเสื่อมปีนี้ ${formatTHB(point.thisYearDep)} บาท`}
                    onMouseEnter={() => setHoveredFY(point.fiscalYear)}
                    onFocus={() => setHoveredFY(point.fiscalYear)}
                    onBlur={() => setHoveredFY(null)}
                    onClick={() => setSelectedFY(point.fiscalYear)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedFY(point.fiscalYear);
                      }
                    }}
                  >
                    <title>
                      {`ปีงบประมาณ ${point.fiscalYear} (${point.periodLabel})\nค่าเสื่อมราคาสะสม: ${formatTHB(
                        point.accumulatedDep
                      )} บาท\n- ยกมา: ${formatTHB(
                        point.broughtForward
                      )} บาท\n- เพิ่มในปีนี้: ${formatTHB(
                        point.thisYearDep
                      )} บาท\nมูลค่าสุทธิ (NBV): ${formatTHB(
                        point.netBookValue
                      )} บาท`}
                    </title>

                    {/* Hover / active vertical rail */}
                    <rect
                      x={slotX + 3}
                      y={padTop - 8}
                      width={Math.max(0, actualSlot - 6)}
                      height={plotHeight + 12}
                      rx={6}
                      fill={isActive ? '#f1f5f9' : 'transparent'}
                    />

                    {/* Brought-forward base segment */}
                    {bfH > 0 && (
                      <rect
                        x={barX}
                        y={bfY}
                        width={barWidth}
                        height={bfH}
                        fill={bfFill}
                      />
                    )}

                    {/* Current-year depreciation increment cap */}
                    {thisYearH > 0 && (
                      <rect
                        x={barX}
                        y={topY}
                        width={barWidth}
                        height={thisYearH}
                        fill={annualFill}
                      />
                    )}

                    {/* Crisp border outline for forecast or active highlight */}
                    {totalBarH > 0 && (point.isForecast || isActive) && (
                      <rect
                        x={barX}
                        y={topY}
                        width={barWidth}
                        height={totalBarH}
                        rx={2}
                        fill="none"
                        stroke={
                          point.isCurrent
                            ? '#064e3b'
                            : point.isForecast
                            ? '#059669'
                            : '#065f46'
                        }
                        strokeWidth={isActive ? 1.5 : 1}
                        strokeDasharray={point.isForecast ? '3 2' : undefined}
                      />
                    )}

                    {/* Value label directly above bar */}
                    <text
                      x={centerX}
                      y={topY - 7}
                      textAnchor="middle"
                      fill={
                        point.isCurrent
                          ? '#064e3b'
                          : isActive
                          ? '#0f172a'
                          : '#475569'
                      }
                      fontSize="10.5"
                      fontWeight={point.isCurrent || isActive ? 700 : 500}
                      className="font-mono-num"
                    >
                      {formatCompactTHB(point.accumulatedDep)}
                    </text>

                    {/* Fiscal Year X-axis label */}
                    <text
                      x={centerX}
                      y={baselineY + 18}
                      textAnchor="middle"
                      fill={
                        point.isCurrent
                          ? '#064e3b'
                          : isActive
                          ? '#0f172a'
                          : '#475569'
                      }
                      fontSize="11.5"
                      fontWeight={point.isCurrent || isActive ? 700 : 500}
                      className="font-mono-num"
                    >
                      {point.fiscalYear}
                    </text>

                    {(point.isCurrent || point.isForecast) && (
                      <text
                        x={centerX}
                        y={baselineY + 32}
                        textAnchor="middle"
                        fill={point.isCurrent ? '#b45309' : '#059669'}
                        fontSize="9.5"
                        fontWeight={600}
                      >
                        {point.isCurrent ? 'ปีปัจจุบัน' : 'คาดการณ์'}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend & Optional Yearly Breakdown Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-emerald-700 inline-block" />
                <span>ค่าเสื่อมสะสมยกมา</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-emerald-500 inline-block" />
                <span>ค่าเสื่อมเพิ่มในปีงบประมาณ</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-emerald-900 inline-block" />
                <span className="w-3 h-3 rounded-xs bg-amber-600 inline-block -ml-1" />
                <span>ปีงบประมาณปัจจุบัน ({settings.fiscalYear})</span>
              </span>
              {rangeMode === 'forecast' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-emerald-100 border border-dashed border-emerald-600 inline-block" />
                  <span>ประมาณการล่วงหน้า</span>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowTable((prev) => !prev)}
              className="no-print inline-flex items-center gap-1 text-xs font-medium text-emerald-900 hover:underline whitespace-nowrap"
            >
              <span>{showTable ? 'ซ่อนตารางตัวเลขรายปี' : 'ดูตารางตัวเลขรายปี'}</span>
              {showTable ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Expandable Yearly Table */}
          {showTable && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <th className="py-2 px-3">ปีงบประมาณ</th>
                    <th className="py-2 px-3">รอบบัญชี</th>
                    <th className="py-2 px-3 text-right">ครุภัณฑ์คงอยู่</th>
                    <th className="py-2 px-3 text-right">ราคาทุนรวม (บาท)</th>
                    <th className="py-2 px-3 text-right">ค่าเสื่อมยกมา (บาท)</th>
                    <th className="py-2 px-3 text-right">ค่าเสื่อมปีนี้ (บาท)</th>
                    <th className="py-2 px-3 text-right">ค่าเสื่อมสะสม (บาท)</th>
                    <th className="py-2 px-3 text-right">มูลค่าสุทธิ (บาท)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {series.map((row) => (
                    <tr
                      key={row.fiscalYear}
                      onClick={() => setSelectedFY(row.fiscalYear)}
                      className={`cursor-pointer ${
                        row.isCurrent
                          ? 'bg-emerald-50/70 font-semibold text-emerald-950'
                          : selectedFY === row.fiscalYear
                          ? 'bg-slate-100/80'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 px-3 font-mono-num whitespace-nowrap">
                        {row.fiscalYear}
                        {row.isCurrent ? ' (ปัจจุบัน)' : row.isForecast ? ' (คาดการณ์)' : ''}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                        {row.periodLabel}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatInt(row.assetCount)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatTHB(row.totalCost)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatTHB(row.broughtForward)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num text-amber-800">
                        {formatTHB(row.thisYearDep)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num text-emerald-900 font-semibold">
                        {formatTHB(row.accumulatedDep)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num">
                        {formatTHB(row.netBookValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

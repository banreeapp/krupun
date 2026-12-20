import { useMemo, useState } from 'react';
import { PieChart } from 'lucide-react';
import { formatInt, formatTHB, round2 } from '../utils/depreciation';

export interface CategoryNBVDatum {
  apcCode: string;
  name: string;
  count: number;
  cost: number;
  nbv: number;
}

interface NetBookValueDonutChartProps {
  categories: CategoryNBVDatum[];
  totalNBV: number;
  fiscalYear: number;
}

interface DonutSlice {
  id: string;
  name: string;
  count: number;
  cost: number;
  nbv: number;
  pct: number;
  color: string;
  subCategoryCount?: number;
}

const SLICE_COLORS = [
  '#064e3b', // emerald-900
  '#059669', // emerald-600
  '#0f766e', // teal-700
  '#d97706', // amber-600
  '#334155', // slate-700
  '#0284c7', // sky-600
  '#10b981', // emerald-500
  '#b45309', // amber-700
  '#475569', // slate-600
  '#64748b', // slate-500
];

function splitCenterLabel(text: string, maxCharsPerLine = 16): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxCharsPerLine) return [trimmed];
  const first = trimmed.slice(0, maxCharsPerLine);
  const rest = trimmed.slice(maxCharsPerLine).trim();
  if (rest.length <= maxCharsPerLine) return [first, rest];
  return [first, `${rest.slice(0, maxCharsPerLine - 1)}…`];
}

export function NetBookValueDonutChart({
  categories,
  totalNBV,
  fiscalYear,
}: NetBookValueDonutChartProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAllSlices, setShowAllSlices] = useState(false);

  const positiveCategories = useMemo(
    () =>
      categories
        .filter((c) => c.nbv > 0)
        .slice()
        .sort((a, b) => b.nbv - a.nbv),
    [categories]
  );

  const computedTotal = useMemo(() => {
    if (totalNBV > 0) return round2(totalNBV);
    return round2(positiveCategories.reduce((sum, c) => sum + c.nbv, 0));
  }, [positiveCategories, totalNBV]);

  const slices = useMemo<DonutSlice[]>(() => {
    if (positiveCategories.length === 0 || computedTotal <= 0) return [];

    const maxGrouped = 7;
    if (showAllSlices || positiveCategories.length <= maxGrouped + 1) {
      return positiveCategories.map((c, idx) => ({
        id: c.apcCode,
        name: c.name,
        count: c.count,
        cost: round2(c.cost),
        nbv: round2(c.nbv),
        pct: (c.nbv / computedTotal) * 100,
        color: SLICE_COLORS[idx % SLICE_COLORS.length],
      }));
    }

    const head = positiveCategories.slice(0, maxGrouped).map((c, idx) => ({
      id: c.apcCode,
      name: c.name,
      count: c.count,
      cost: round2(c.cost),
      nbv: round2(c.nbv),
      pct: (c.nbv / computedTotal) * 100,
      color: SLICE_COLORS[idx % SLICE_COLORS.length],
    }));

    const tail = positiveCategories.slice(maxGrouped);
    const tailNbv = round2(tail.reduce((s, c) => s + c.nbv, 0));
    const tailCost = round2(tail.reduce((s, c) => s + c.cost, 0));
    const tailCount = tail.reduce((s, c) => s + c.count, 0);

    return [
      ...head,
      {
        id: '__others__',
        name: `หมวดหมู่อื่นๆ (${formatInt(tail.length)} ประเภท)`,
        count: tailCount,
        cost: tailCost,
        nbv: tailNbv,
        pct: (tailNbv / computedTotal) * 100,
        color: '#94a3b8',
        subCategoryCount: tail.length,
      },
    ];
  }, [positiveCategories, computedTotal, showAllSlices]);

  const activeId = hoveredId ?? selectedId;
  const activeSlice = useMemo(
    () => slices.find((s) => s.id === activeId) || null,
    [slices, activeId]
  );

  // SVG Donut geometry
  const size = 256;
  const center = size / 2;
  const radius = 86;
  const strokeWidth = 36;
  const activeStrokeWidth = 43;
  const circumference = 2 * Math.PI * radius;
  const sliceGap = slices.length > 1 ? 1.8 : 0;

  let cumulativeOffset = 0;
  const segments = slices.map((slice) => {
    const rawLen = (slice.nbv / computedTotal) * circumference;
    const drawLen = Math.max(0.8, rawLen - sliceGap);
    const offset = cumulativeOffset;
    cumulativeOffset += rawLen;
    return { slice, drawLen, offset };
  });

  const centerAmountText = formatTHB(
    activeSlice ? activeSlice.nbv : computedTotal
  );
  const centerAmountFontSize =
    centerAmountText.length >= 14
      ? 12.5
      : centerAmountText.length >= 11
      ? 14.5
      : 16.5;
  const centerTitleLines = activeSlice
    ? splitCenterLabel(activeSlice.name, 16)
    : ['มูลค่าสุทธิรวม'];

  const totalActiveCount = useMemo(
    () => positiveCategories.reduce((s, c) => s + c.count, 0),
    [positiveCategories]
  );

  const toggleSelect = (id: string) => {
    setSelectedId((prev) => (prev === id ? null : id));
  };

  return (
    <section className="print-surface bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 shrink-0">
            <PieChart className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              กราฟวงกลม (Donut Chart) สัดส่วนมูลค่าสุทธิของครุภัณฑ์แยกตามประเภทหมวดหมู่
            </h2>
            <p className="text-xs text-slate-500">
              มูลค่าตามบัญชีสุทธิ (Net Book Value) ของครุภัณฑ์คงอยู่ ปีงบประมาณ {fiscalYear} · คลิกหรือชี้ที่แต่ละส่วนเพื่อดูรายละเอียด
            </p>
          </div>
        </div>

        {positiveCategories.length > 8 && (
          <button
            type="button"
            onClick={() => {
              setShowAllSlices((prev) => !prev);
              setSelectedId(null);
            }}
            className="no-print px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {showAllSlices
              ? 'จัดกลุ่มหมวดย่อย (7 อันดับแรก)'
              : `แสดงครบทุกหมวด (${formatInt(positiveCategories.length)} ประเภท)`}
          </button>
        )}
      </div>

      {slices.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg">
          ยังไม่มีข้อมูลมูลค่าสุทธิของครุภัณฑ์คงอยู่สำหรับแสดงสัดส่วน
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Donut Graphic */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center">
            <svg
              viewBox={`0 0 ${size} ${size}`}
              className="w-60 h-60 sm:w-64 sm:h-64 select-none"
              role="img"
              aria-label={`กราฟวงกลมแสดงสัดส่วนมูลค่าสุทธิของครุภัณฑ์แยกตามประเภทหมวดหมู่ มูลค่าสุทธิรวม ${formatTHB(
                computedTotal
              )} บาท`}
              onMouseLeave={() => setHoveredId(null)}
            >
              {/* Subtle track ring */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth={strokeWidth}
              />

              {segments.map(({ slice, drawLen, offset }) => {
                const isActive = activeId === slice.id;
                const isDimmed = activeId !== null && !isActive;

                if (slices.length === 1) {
                  return (
                    <circle
                      key={slice.id}
                      cx={center}
                      cy={center}
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isActive ? activeStrokeWidth : strokeWidth}
                      className="cursor-pointer transition-all focus:outline-none"
                      tabIndex={0}
                      role="button"
                      aria-label={`${slice.name} มูลค่าสุทธิ ${formatTHB(
                        slice.nbv
                      )} บาท (${slice.pct.toFixed(1)}%)`}
                      onMouseEnter={() => setHoveredId(slice.id)}
                      onFocus={() => setHoveredId(slice.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={() => toggleSelect(slice.id)}
                    >
                      <title>{`${slice.name}: ${formatTHB(slice.nbv)} บาท (${slice.pct.toFixed(
                        1
                      )}%)`}</title>
                    </circle>
                  );
                }

                return (
                  <circle
                    key={slice.id}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isActive ? activeStrokeWidth : strokeWidth}
                    strokeDasharray={`${drawLen} ${Math.max(0, circumference - drawLen)}`}
                    strokeDashoffset={-offset}
                    opacity={isDimmed ? 0.38 : 1}
                    transform={`rotate(-90 ${center} ${center})`}
                    className="cursor-pointer transition-all duration-150 focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`${slice.name} มูลค่าสุทธิ ${formatTHB(
                      slice.nbv
                    )} บาท (${slice.pct.toFixed(1)}%)`}
                    onMouseEnter={() => setHoveredId(slice.id)}
                    onFocus={() => setHoveredId(slice.id)}
                    onBlur={() => setHoveredId(null)}
                    onClick={() => toggleSelect(slice.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleSelect(slice.id);
                      }
                    }}
                  >
                    <title>
                      {`${slice.name}\nมูลค่าสุทธิ: ${formatTHB(
                        slice.nbv
                      )} บาท (${slice.pct.toFixed(1)}%)\nราคาทุน: ${formatTHB(
                        slice.cost
                      )} บาท · ${formatInt(slice.count)} รายการ`}
                    </title>
                  </circle>
                );
              })}

              {/* Center readout */}
              <g className="pointer-events-none">
                {centerTitleLines.map((line, i) => (
                  <text
                    key={`${line}-${i}`}
                    x={center}
                    y={
                      centerTitleLines.length === 2
                        ? center - 28 + i * 13
                        : center - 20
                    }
                    textAnchor="middle"
                    fill="#475569"
                    fontSize="10.5"
                    fontWeight={600}
                  >
                    {line}
                  </text>
                ))}
                <text
                  x={center}
                  y={center + 6}
                  textAnchor="middle"
                  fill="#0f172a"
                  fontSize={centerAmountFontSize}
                  fontWeight={700}
                  className="font-mono-num"
                >
                  {centerAmountText}
                </text>
                <text
                  x={center}
                  y={center + 23}
                  textAnchor="middle"
                  fill={activeSlice ? '#065f46' : '#64748b'}
                  fontSize="10.5"
                  fontWeight={activeSlice ? 700 : 500}
                  className="font-mono-num"
                >
                  {activeSlice
                    ? `บาท · ${activeSlice.pct.toFixed(1)}%`
                    : `บาท (${formatInt(positiveCategories.length)} ประเภท)`}
                </text>
                <text
                  x={center}
                  y={center + 38}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="10"
                >
                  {formatInt(activeSlice ? activeSlice.count : totalActiveCount)} รายการ
                </text>
              </g>
            </svg>

            {selectedId && (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="no-print mt-1 text-[11px] font-medium text-emerald-900 hover:underline"
              >
                แสดงยอดรวมทุกหมวดหมู่
              </button>
            )}
          </div>

          {/* Interactive Legend & Exact Share Breakdown */}
          <div className="lg:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
            {slices.map((slice) => {
              const isActive = activeId === slice.id;
              return (
                <button
                  key={slice.id}
                  type="button"
                  onMouseEnter={() => setHoveredId(slice.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(slice.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => toggleSelect(slice.id)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    isActive ? 'bg-emerald-50/75' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <svg
                      className="w-3 h-3 mt-0.5 shrink-0"
                      viewBox="0 0 12 12"
                      aria-hidden="true"
                    >
                      <rect width="12" height="12" rx="3" fill={slice.color} />
                    </svg>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">
                        {slice.name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        {formatInt(slice.count)} รายการ · ราคาทุน {formatTHB(slice.cost)} ฿
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold text-slate-900 font-mono-num">
                      {formatTHB(slice.nbv)} ฿
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-800 font-mono-num">
                      {slice.pct.toFixed(1)}%
                    </div>
                  </div>
                </button>
              );
            })}

            <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-900">
              <span>
                รวมมูลค่าสุทธิทั้งหมด ({formatInt(totalActiveCount)} รายการ)
              </span>
              <span className="font-mono-num text-emerald-950">
                {formatTHB(computedTotal)} ฿ (100.0%)
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

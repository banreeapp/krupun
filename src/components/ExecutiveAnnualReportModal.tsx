import { useMemo, useState } from 'react';
import { CheckSquare, FileText, Printer, Square, X } from 'lucide-react';
import {
  AgencySettings,
  AssetItem,
  AssetStatus,
  MaintenanceRecord,
  ReferenceConfig,
} from '../types/asset';
import {
  calculateAssetDepreciation,
  formatInt,
  formatThaiDate,
  formatThaiDateLong,
  formatTHB,
  getFiscalYearWindow,
} from '../utils/depreciation';

export interface ExecutiveReportOptions {
  reportTitle: string;
  includeAssetList: boolean;
  includeAttentionItems: boolean;
  includeDisposedSection: boolean;
  executiveRemark: string;
}

interface ExecutiveAnnualReportDocumentProps {
  settings: AgencySettings;
  reference: ReferenceConfig;
  assets: AssetItem[];
  maintenance: MaintenanceRecord[];
  options: ExecutiveReportOptions;
}

const STATUS_ORDER: AssetStatus[] = [
  'ใช้งานปกติ',
  'รอซ่อม',
  'อยู่ระหว่างซ่อม',
  'ชำรุดรอจำหน่าย',
  'สูญหาย',
  'จำหน่ายแล้ว',
];

function formatTodayThaiBE(): string {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(now.getDate()).padStart(2, '0')}`;
  return formatThaiDateLong(iso);
}

export function ExecutiveAnnualReportDocument({
  settings,
  reference,
  assets,
  maintenance,
  options,
}: ExecutiveAnnualReportDocumentProps) {
  const fyWindow = getFiscalYearWindow(settings.fiscalYear);

  const reportData = useMemo(() => {
    const activeAssets = assets.filter((a) => a.status !== 'จำหน่ายแล้ว');
    const disposedAssets = assets.filter((a) => a.status === 'จำหน่ายแล้ว');

    let totalActiveCost = 0;
    let totalBroughtForwardDep = 0;
    let totalThisYearDep = 0;
    let totalAccumDep = 0;
    let totalNBV = 0;
    let depreciableCount = 0;
    let belowThresholdCount = 0;
    let acquiredCurrentFYCount = 0;
    let acquiredCurrentFYCost = 0;
    let disposedCurrentFYCount = 0;
    let disposedCurrentFYCost = 0;
    let gfmisDiffCount = 0;

    const statusMap = new Map<
      AssetStatus,
      {
        status: AssetStatus;
        count: number;
        cost: number;
        accumDep: number;
        nbv: number;
      }
    >();
    for (const st of STATUS_ORDER) {
      statusMap.set(st, { status: st, count: 0, cost: 0, accumDep: 0, nbv: 0 });
    }

    const catMap = new Map<
      string,
      {
        apcCode: string;
        name: string;
        count: number;
        cost: number;
        bfDep: number;
        thisYearDep: number;
        accumDep: number;
        nbv: number;
      }
    >();

    const enrichedActive: Array<{
      asset: AssetItem;
      categoryName: string;
      accumDep: number;
      thisYearDep: number;
      nbv: number;
      isDepreciable: boolean;
    }> = [];

    for (const asset of assets) {
      const cat = reference.categories.find(
        (c) => c.apcCode === asset.categoryCode
      );
      const dep = calculateAssetDepreciation(asset, settings, cat);

      const stRow = statusMap.get(asset.status);
      if (stRow) {
        stRow.count += 1;
        stRow.cost += asset.cost;
        stRow.accumDep += dep.accumulatedDep;
        stRow.nbv += dep.netBookValue;
      }

      if (dep.isAcquiredInCurrentFY) {
        acquiredCurrentFYCount += 1;
        acquiredCurrentFYCost += asset.cost;
      }
      if (dep.isDisposedInCurrentFY) {
        disposedCurrentFYCount += 1;
        disposedCurrentFYCost += asset.cost;
      }

      if (asset.status === 'จำหน่ายแล้ว') continue;

      totalActiveCost += asset.cost;
      totalBroughtForwardDep += dep.broughtForwardDep;
      totalThisYearDep += dep.thisYearDep;
      totalAccumDep += dep.accumulatedDep;
      totalNBV += dep.netBookValue;

      if (dep.isDepreciable) depreciableCount += 1;
      if (asset.cost < settings.minDepreciationCost) belowThresholdCount += 1;
      if (
        typeof asset.gfmisRecordedCost === 'number' &&
        Math.abs(asset.gfmisRecordedCost - asset.cost) > 0.01
      ) {
        gfmisDiffCount += 1;
      }

      const catEntry = catMap.get(asset.categoryCode) || {
        apcCode: asset.categoryCode,
        name: cat?.name || asset.categoryCode,
        count: 0,
        cost: 0,
        bfDep: 0,
        thisYearDep: 0,
        accumDep: 0,
        nbv: 0,
      };
      catEntry.count += 1;
      catEntry.cost += asset.cost;
      catEntry.bfDep += dep.broughtForwardDep;
      catEntry.thisYearDep += dep.thisYearDep;
      catEntry.accumDep += dep.accumulatedDep;
      catEntry.nbv += dep.netBookValue;
      catMap.set(asset.categoryCode, catEntry);

      enrichedActive.push({
        asset,
        categoryName: cat?.name || asset.categoryCode,
        accumDep: dep.accumulatedDep,
        thisYearDep: dep.thisYearDep,
        nbv: dep.netBookValue,
        isDepreciable: dep.isDepreciable,
      });
    }

    const byCategory = Array.from(catMap.values()).sort(
      (a, b) => b.cost - a.cost
    );

    const byFunding = reference.fundingSources
      .map((fs) => {
        const fsAssets = activeAssets.filter((a) => a.fundingSource === fs);
        const totalCost = fsAssets.reduce((s, a) => s + a.cost, 0);
        const currentFYSpend = fsAssets
          .filter((a) => {
            const cat = reference.categories.find(
              (c) => c.apcCode === a.categoryCode
            );
            return calculateAssetDepreciation(a, settings, cat)
              .isAcquiredInCurrentFY;
          })
          .reduce((s, a) => s + a.cost, 0);
        const maintSpend = maintenance
          .filter((m) => m.fundingSource === fs)
          .reduce((s, m) => s + m.cost, 0);
        return {
          fundingSource: fs,
          count: fsAssets.length,
          totalCost,
          currentFYSpend,
          maintSpend,
        };
      })
      .filter(
        (r) => r.count > 0 || r.currentFYSpend > 0 || r.maintSpend > 0
      );

    const totalMaintSpend = maintenance.reduce((s, m) => s + m.cost, 0);
    const activeMaintCount = maintenance.filter(
      (m) => m.status !== 'เสร็จสิ้น'
    ).length;

    const attentionAssets = enrichedActive.filter(
      (e) => e.asset.status !== 'ใช้งานปกติ'
    );

    const sortedActiveList = [...enrichedActive].sort((a, b) =>
      a.asset.assetCode.localeCompare(b.asset.assetCode, 'th')
    );

    const capitalBudgetPct =
      settings.annualCapitalBudget > 0
        ? (acquiredCurrentFYCost / settings.annualCapitalBudget) * 100
        : 0;
    const maintBudgetPct =
      settings.annualMaintenanceBudget > 0
        ? (totalMaintSpend / settings.annualMaintenanceBudget) * 100
        : 0;

    return {
      activeCount: activeAssets.length,
      disposedCount: disposedAssets.length,
      totalCount: assets.length,
      totalActiveCost,
      totalBroughtForwardDep,
      totalThisYearDep,
      totalAccumDep,
      totalNBV,
      depreciableCount,
      belowThresholdCount,
      acquiredCurrentFYCount,
      acquiredCurrentFYCost,
      disposedCurrentFYCount,
      disposedCurrentFYCost,
      gfmisDiffCount,
      statusRows: Array.from(statusMap.values()),
      byCategory,
      byFunding,
      totalMaintSpend,
      activeMaintCount,
      attentionAssets,
      sortedActiveList,
      disposedAssets,
      capitalBudgetPct,
      maintBudgetPct,
    };
  }, [assets, maintenance, reference, settings]);

  const printedDateText = formatTodayThaiBE();

  return (
    <div className="print-surface font-sarabun text-slate-900 bg-white">
      <style media="print">
        {`
          @page {
            size: A4 portrait;
            margin: 12mm 14mm;
          }
        `}
      </style>

      {/* PAGE 1+: EXECUTIVE SUMMARY & TABLES */}
      <div>
        {/* Official Thai Government Report Masthead */}
        <header className="border-b-2 border-slate-900 pb-3 mb-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
                เอกสารสรุปรายงานสำหรับผู้บริหาร · รูปแบบกระดาษ A4 แนวตั้ง
              </div>
              <h1 className="text-lg font-bold text-slate-950 leading-snug mt-0.5">
                {options.reportTitle ||
                  `รายงานสรุปผลการบริหารจัดการครุภัณฑ์ประจำปีงบประมาณ พ.ศ. ${settings.fiscalYear}`}
              </h1>
              <p className="text-xs text-slate-700 mt-0.5">
                งวดบัญชี {fyWindow.labelShort} (เกณฑ์คำนวณค่าเสื่อมราคาแบบเส้นตรง กรมบัญชีกลาง)
              </p>
            </div>
            <div className="text-right shrink-0 text-[11px] text-slate-700 border border-slate-400 px-2.5 py-1.5 rounded">
              <div>
                ปีงบประมาณ:{' '}
                <strong className="font-mono-num text-slate-950">
                  พ.ศ. {settings.fiscalYear}
                </strong>
              </div>
              <div>พิมพ์เมื่อ: {printedDateText}</div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-[11.5px] bg-slate-50 border border-slate-300 px-3 py-2 rounded">
            <div>
              <span className="text-slate-600">หน่วยงาน:</span>{' '}
              <span className="font-semibold text-slate-900">
                {settings.agencyName}
              </span>
            </div>
            <div>
              <span className="text-slate-600">รหัสหน่วยงาน / หน่วยเบิกจ่าย:</span>{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {settings.agencyCode || '-'} / {settings.disbursementUnit || '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-600">ส่วนราชการ / สังกัด:</span>{' '}
              <span className="text-slate-900">{settings.department || '-'}</span>
            </div>
            <div>
              <span className="text-slate-600">คำสั่งตรวจสอบพัสดุ / วันที่ตรวจนับ:</span>{' '}
              <span className="text-slate-900">
                {settings.committeeOrderNo || '-'} (
                {formatThaiDateLong(settings.inspectionDate)})
              </span>
            </div>
          </div>
        </header>

        {/* Section 1: Executive Key Indicators */}
        <section className="mb-4">
          <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
            1. บทสรุปผู้บริหารและภาพรวมมูลค่าสินทรัพย์ ณ สิ้นปีงบประมาณ {settings.fiscalYear}
          </h2>
          <div className="grid grid-cols-3 gap-2.5 text-[11px]">
            <div className="border border-slate-300 rounded px-3 py-2 bg-white">
              <div className="text-slate-600">ครุภัณฑ์คงเหลือสิ้นปี</div>
              <div className="text-base font-bold font-mono-num text-slate-950 mt-0.5">
                {formatInt(reportData.activeCount)}{' '}
                <span className="text-[11px] font-normal">รายการ</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                ได้มาใหม่ปีนี้ {formatInt(reportData.acquiredCurrentFYCount)} · จำหน่ายสะสม{' '}
                {formatInt(reportData.disposedCount)}
              </div>
            </div>

            <div className="border border-slate-300 rounded px-3 py-2 bg-white">
              <div className="text-slate-600">มูลค่าราคาทุนคงอยู่รวม</div>
              <div className="text-base font-bold font-mono-num text-slate-950 mt-0.5">
                {formatTHB(reportData.totalActiveCost)}{' '}
                <span className="text-[11px] font-normal">บาท</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                คิดค่าเสื่อม {formatInt(reportData.depreciableCount)} · ต่ำกว่าเกณฑ์{' '}
                {formatInt(reportData.belowThresholdCount)} รายการ
              </div>
            </div>

            <div className="border border-slate-400 rounded px-3 py-2 bg-slate-50">
              <div className="text-slate-700 font-semibold">
                มูลค่าสุทธิตามบัญชี (NBV)
              </div>
              <div className="text-base font-bold font-mono-num text-slate-950 mt-0.5">
                {formatTHB(reportData.totalNBV)}{' '}
                <span className="text-[11px] font-normal">บาท</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                ค่าเสื่อมสะสม {formatTHB(reportData.totalAccumDep)} บาท
              </div>
            </div>

            <div className="border border-slate-300 rounded px-3 py-2 bg-white">
              <div className="text-slate-600">ค่าเสื่อมราคาประจำปี {settings.fiscalYear}</div>
              <div className="text-sm font-bold font-mono-num text-slate-950 mt-0.5">
                {formatTHB(reportData.totalThisYearDep)}{' '}
                <span className="text-[11px] font-normal">บาท</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                ค่าเสื่อมยกมา {formatTHB(reportData.totalBroughtForwardDep)} บาท
              </div>
            </div>

            <div className="border border-slate-300 rounded px-3 py-2 bg-white">
              <div className="text-slate-600">เบิกจ่ายจัดซื้อปี {settings.fiscalYear}</div>
              <div className="text-sm font-bold font-mono-num text-slate-950 mt-0.5">
                {formatTHB(reportData.acquiredCurrentFYCost)}{' '}
                <span className="text-[11px] font-normal">บาท</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                {reportData.capitalBudgetPct.toFixed(1)}% ของงบลงทุน{' '}
                {formatTHB(settings.annualCapitalBudget)} บาท
              </div>
            </div>

            <div className="border border-slate-300 rounded px-3 py-2 bg-white">
              <div className="text-slate-600">ค่าใช้จ่ายซ่อมบำรุงสะสม</div>
              <div className="text-sm font-bold font-mono-num text-slate-950 mt-0.5">
                {formatTHB(reportData.totalMaintSpend)}{' '}
                <span className="text-[11px] font-normal">บาท</span>
              </div>
              <div className="text-[10.5px] text-slate-600 mt-0.5">
                {reportData.maintBudgetPct.toFixed(1)}% ของงบซ่อม{' '}
                {formatTHB(settings.annualMaintenanceBudget)} · ค้าง{' '}
                {formatInt(reportData.activeMaintCount)} งาน
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Status Breakdown Table */}
        <section className="mb-4">
          <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
            2. สรุปสถานะและสภาพการใช้งานครุภัณฑ์ในทะเบียนทั้งหมด
          </h2>
          <table className="w-full border-collapse border border-slate-400 text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 py-1.5 px-2 text-left">
                  สถานะการใช้งาน
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-center w-20">
                  จำนวน (รายการ)
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-center w-16">
                  สัดส่วน
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-28">
                  ราคาทุน (บาท)
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-28">
                  ค่าเสื่อมสะสม (บาท)
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-28">
                  มูลค่าสุทธิ NBV (บาท)
                </th>
              </tr>
            </thead>
            <tbody>
              {reportData.statusRows.map((row) => {
                const pct =
                  reportData.totalCount > 0
                    ? (row.count / reportData.totalCount) * 100
                    : 0;
                return (
                  <tr key={row.status}>
                    <td className="border border-slate-300 py-1 px-2 font-medium">
                      {row.status}
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono-num">
                      {formatInt(row.count)}
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono-num">
                      {pct.toFixed(1)}%
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-right font-mono-num">
                      {formatTHB(row.cost)}
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-right font-mono-num">
                      {formatTHB(row.accumDep)}
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-right font-mono-num font-semibold">
                      {formatTHB(row.nbv)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td className="border border-slate-400 py-1.5 px-2">
                  รวมคงเหลือใช้งาน/รอจำหน่าย (ไม่รวมจำหน่ายแล้ว)
                </td>
                <td className="border border-slate-400 py-1.5 px-2 text-center font-mono-num">
                  {formatInt(reportData.activeCount)}
                </td>
                <td className="border border-slate-400 py-1.5 px-2 text-center font-mono-num">
                  {reportData.totalCount > 0
                    ? (
                        (reportData.activeCount / reportData.totalCount) *
                        100
                      ).toFixed(1)
                    : '0.0'}
                  %
                </td>
                <td className="border border-slate-400 py-1.5 px-2 text-right font-mono-num">
                  {formatTHB(reportData.totalActiveCost)}
                </td>
                <td className="border border-slate-400 py-1.5 px-2 text-right font-mono-num">
                  {formatTHB(reportData.totalAccumDep)}
                </td>
                <td className="border border-slate-400 py-1.5 px-2 text-right font-mono-num">
                  {formatTHB(reportData.totalNBV)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        {/* Section 3: Category (APC) Depreciation Summary */}
        <section className="mb-4">
          <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
            3. สรุปมูลค่าทรัพย์สินและค่าเสื่อมราคาจำแนกตามประเภทครุภัณฑ์ (รหัส APC)
          </h2>
          <table className="w-full border-collapse border border-slate-400 text-[10.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 py-1.5 px-1.5 text-left w-22">
                  รหัส APC
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-left">
                  ประเภทครุภัณฑ์
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-center w-12">
                  จำนวน
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-right w-24">
                  ราคาทุน
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-right w-24">
                  ค่าเสื่อมปีนี้
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-right w-24">
                  ค่าเสื่อมสะสม
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-right w-24">
                  มูลค่าสุทธิ NBV
                </th>
                <th className="border border-slate-400 py-1.5 px-1.5 text-right w-14">
                  % NBV
                </th>
              </tr>
            </thead>
            <tbody>
              {reportData.byCategory.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="border border-slate-300 py-3 text-center text-slate-500"
                  >
                    ไม่มีข้อมูลครุภัณฑ์คงเหลือ
                  </td>
                </tr>
              ) : (
                reportData.byCategory.map((cat) => {
                  const nbvShare =
                    reportData.totalNBV > 0
                      ? (cat.nbv / reportData.totalNBV) * 100
                      : 0;
                  return (
                    <tr key={cat.apcCode}>
                      <td className="border border-slate-300 py-1 px-1.5 font-mono-num">
                        {cat.apcCode}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5">
                        {cat.name}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-center font-mono-num">
                        {formatInt(cat.count)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {formatTHB(cat.cost)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {formatTHB(cat.thisYearDep)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {formatTHB(cat.accumDep)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num font-semibold">
                        {formatTHB(cat.nbv)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {nbvShare.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td
                  colSpan={2}
                  className="border border-slate-400 py-1.5 px-1.5 text-right"
                >
                  รวมทั้งสิ้น
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-center font-mono-num">
                  {formatInt(reportData.activeCount)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalActiveCost)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalThisYearDep)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalAccumDep)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalNBV)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  100.0%
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        {/* Section 4: Funding Source Summary & GFMIS Reconciliation Note */}
        <section className="mb-4">
          <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
            4. สรุปงบประมาณจำแนกตามแหล่งเงินและความสอดคล้องทางบัญชี (New GFMIS Thai)
          </h2>
          <table className="w-full border-collapse border border-slate-400 text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 py-1.5 px-2 text-left">
                  แหล่งเงินงบประมาณ
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-center w-20">
                  จำนวนคงอยู่
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-32">
                  ราคาทุนคงอยู่ (บาท)
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-32">
                  จัดซื้อปี {settings.fiscalYear} (บาท)
                </th>
                <th className="border border-slate-400 py-1.5 px-2 text-right w-32">
                  ซ่อมบำรุงสะสม (บาท)
                </th>
              </tr>
            </thead>
            <tbody>
              {reportData.byFunding.map((fs) => (
                <tr key={fs.fundingSource}>
                  <td className="border border-slate-300 py-1 px-2">
                    {fs.fundingSource}
                  </td>
                  <td className="border border-slate-300 py-1 px-2 text-center font-mono-num">
                    {formatInt(fs.count)}
                  </td>
                  <td className="border border-slate-300 py-1 px-2 text-right font-mono-num">
                    {formatTHB(fs.totalCost)}
                  </td>
                  <td className="border border-slate-300 py-1 px-2 text-right font-mono-num">
                    {formatTHB(fs.currentFYSpend)}
                  </td>
                  <td className="border border-slate-300 py-1 px-2 text-right font-mono-num">
                    {formatTHB(fs.maintSpend)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-2 border border-slate-300 bg-slate-50 rounded px-3 py-2 text-[11px] text-slate-800 space-y-1">
            <div>
              • <strong>ผลการสอบทานบัญชี New GFMIS Thai:</strong>{' '}
              {reportData.gfmisDiffCount > 0
                ? `พบผลต่างยอดบันทึก GFMIS กับทะเบียนคุมจำนวน ${formatInt(
                    reportData.gfmisDiffCount
                  )} รายการ (โปรดตรวจสอบเพิ่มเติมในรายงานเอกสารหมายเลข 5)`
                : 'ยอดมูลค่าครุภัณฑ์ตามเกณฑ์ในทะเบียนคุมสอดคล้องกับข้อมูลอ้างอิง GFMIS ไม่พบผลต่างคงค้าง'}
            </div>
            <div>
              • <strong>เกณฑ์การรับรู้สินทรัพย์:</strong>{' '}
              ครุภัณฑ์ราคาตั้งแต่ {formatTHB(settings.minDepreciationCost)} บาทขึ้นไปคิดค่าเสื่อมราคาแบบเส้นตรง ({formatInt(
                reportData.depreciableCount
              )} รายการ) และครุภัณฑ์ต่ำกว่าเกณฑ์ลงทะเบียนคุมเป็นพัสดุ ({formatInt(
                reportData.belowThresholdCount
              )} รายการ)
            </div>
          </div>
        </section>

        {/* Section 5: Attention / Executive Action Items */}
        {options.includeAttentionItems && (
          <section className="mb-4">
            <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
              5. ประเด็นสำคัญและรายการครุภัณฑ์ที่ต้องติดตาม/พิจารณาอนุมัติ ({formatInt(
                reportData.attentionAssets.length
              )} รายการ)
            </h2>
            {reportData.attentionAssets.length === 0 ? (
              <div className="border border-slate-300 rounded px-3 py-2 text-[11px] text-slate-700">
                ครุภัณฑ์คงอยู่ทั้งหมด {formatInt(reportData.activeCount)} รายการอยู่ในสภาพใช้งานปกติ ไม่มีรายการค้างซ่อม ชำรุดรอจำหน่าย หรือสูญหาย
              </div>
            ) : (
              <table className="w-full border-collapse border border-slate-400 text-[10.5px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    <th className="border border-slate-400 py-1 px-1.5 text-center w-8">
                      ลำดับ
                    </th>
                    <th className="border border-slate-400 py-1 px-1.5 text-left w-28">
                      รหัสครุภัณฑ์
                    </th>
                    <th className="border border-slate-400 py-1 px-1.5 text-left">
                      รายการ / สถานที่ตั้ง
                    </th>
                    <th className="border border-slate-400 py-1 px-1.5 text-center w-24">
                      สถานะปัจจุบัน
                    </th>
                    <th className="border border-slate-400 py-1 px-1.5 text-right w-22">
                      ราคาทุน
                    </th>
                    <th className="border border-slate-400 py-1 px-1.5 text-right w-22">
                      มูลค่าสุทธิ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.attentionAssets.map((item, idx) => (
                    <tr key={item.asset.id}>
                      <td className="border border-slate-300 py-1 px-1.5 text-center font-mono-num">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 font-mono-num">
                        {item.asset.assetCode}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5">
                        <div className="font-medium">{item.asset.name}</div>
                        <div className="text-[9.5px] text-slate-600">
                          {item.asset.location}
                          {item.asset.notes ? ` · ${item.asset.notes}` : ''}
                        </div>
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-center font-semibold">
                        {item.asset.status}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {formatTHB(item.asset.cost)}
                      </td>
                      <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                        {formatTHB(item.nbv)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {/* Section 5B: Disposed Assets in Inventory (Optional) */}
        {options.includeDisposedSection && reportData.disposedAssets.length > 0 && (
          <section className="mb-4">
            <h2 className="text-[13px] font-bold text-slate-950 border-l-4 border-slate-900 pl-2 mb-2">
              รายการครุภัณฑ์ที่จำหน่ายออกจากทะเบียน ({formatInt(
                reportData.disposedAssets.length
              )} รายการ)
            </h2>
            <table className="w-full border-collapse border border-slate-400 text-[10.5px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 py-1 px-1.5 text-center w-8">
                    ลำดับ
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-left w-28">
                    รหัสครุภัณฑ์
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-left">
                    รายการครุภัณฑ์
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-center w-22">
                    วันที่จำหน่าย
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-left w-36">
                    เหตุผล / หลักฐาน
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-right w-22">
                    ราคาทุนเดิม
                  </th>
                </tr>
              </thead>
              <tbody>
                {reportData.disposedAssets.map((a, idx) => (
                  <tr key={a.id}>
                    <td className="border border-slate-300 py-1 px-1.5 text-center font-mono-num">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 font-mono-num">
                      {a.assetCode}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5">
                      {a.name}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 text-center font-mono-num">
                      {formatThaiDate(a.disposalDate)}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5">
                      {a.disposalReason || '-'}
                      {a.disposalDocNo ? ` (${a.disposalDocNo})` : ''}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                      {formatTHB(a.cost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Executive Remark Box */}
        {options.executiveRemark.trim() && (
          <section className="mb-4 border border-slate-400 rounded px-3 py-2 text-[11px] bg-white">
            <div className="font-bold text-slate-900 mb-0.5">
              ความเห็น / ข้อเสนอแนะเพื่อโปรดพิจารณา:
            </div>
            <div className="text-slate-800 whitespace-pre-line leading-relaxed">
              {options.executiveRemark.trim()}
            </div>
          </section>
        )}

        {/* Official Sign-Off Block (unless appendix takes separate page, keep summary sign-off right after summary!) */}
        <section
          className="mt-5 pt-3 border-t border-slate-300"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div className="text-[11px] text-slate-800 mb-4">
            จึงเรียนมาเพื่อโปรดทราบผลการสรุปรายงานครุภัณฑ์ประจำปีงบประมาณ พ.ศ.{' '}
            {settings.fiscalYear} และพิจารณาอนุมัติตามเสนอ
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-6 text-[11px] text-center">
            <div>
              <div>ลงชื่อ ........................................................ ผู้จัดทำรายงาน</div>
              <div className="mt-1 font-semibold">
                ({settings.preparer.name || '........................................'})
              </div>
              <div className="text-slate-700">
                {settings.preparer.position || 'เจ้าหน้าที่พัสดุ'}
              </div>
              <div className="text-slate-600 mt-0.5">วันที่ ........../........../..........</div>
            </div>

            <div>
              <div>ลงชื่อ ........................................................ ผู้ตรวจสอบ</div>
              <div className="mt-1 font-semibold">
                ({settings.verifier.name || '........................................'})
              </div>
              <div className="text-slate-700">
                {settings.verifier.position || 'หัวหน้าเจ้าหน้าที่'}
              </div>
              <div className="text-slate-600 mt-0.5">วันที่ ........../........../..........</div>
            </div>

            <div>
              <div>ลงชื่อ ........................................................ ประธานกรรมการ</div>
              <div className="mt-1 font-semibold">
                (
                {settings.committeeChair?.name ||
                  '........................................'}
                )
              </div>
              <div className="text-slate-700">
                {settings.committeeChair?.position ||
                  'ประธานกรรมการตรวจสอบพัสดุประจำปี'}
              </div>
              <div className="text-slate-600 mt-0.5">วันที่ ........../........../..........</div>
            </div>

            <div className="border border-slate-300 rounded py-2 px-3 bg-slate-50/50">
              <div className="text-[10.5px] font-semibold text-slate-800 mb-2">
                คำสั่งผู้บริหาร: [ &nbsp; ] ทราบ &nbsp; [ &nbsp; ] อนุมัติ &nbsp; [ &nbsp; ] เห็นชอบ
              </div>
              <div>ลงชื่อ ........................................................</div>
              <div className="mt-1 font-semibold">
                ({settings.director.name || '........................................'})
              </div>
              <div className="text-slate-700">
                {settings.director.position || 'ผู้อำนวยการ / หัวหน้าหน่วยงาน'}
              </div>
              <div className="text-slate-600 mt-0.5">วันที่ ........../........../..........</div>
            </div>
          </div>
        </section>
      </div>

      {/* APPENDIX: FULL ITEMIZED ASSET SUMMARY (NEW A4 PORTRAIT PAGE) */}
      {options.includeAssetList && (
        <div
          className="mt-8 pt-6 border-t-2 border-dashed border-slate-300 print:mt-0 print:pt-0 print:border-t-0"
          style={{ breakBefore: 'page', pageBreakBefore: 'always' }}
        >
          <header className="border-b-2 border-slate-900 pb-2 mb-3 flex items-end justify-between gap-4">
            <div>
              <div className="text-[10.5px] font-semibold text-slate-600">
                ภาคผนวกท้ายรายงานสรุปสำหรับผู้บริหาร · {settings.agencyName}
              </div>
              <h2 className="text-sm font-bold text-slate-950">
                บัญชีสรุปรายการครุภัณฑ์คงเหลือประจำปีงบประมาณ พ.ศ.{' '}
                {settings.fiscalYear} ({formatInt(reportData.sortedActiveList.length)}{' '}
                รายการ)
              </h2>
            </div>
            <div className="text-[10px] text-slate-600 font-mono-num shrink-0">
              ณ สิ้นงวด {fyWindow.labelShort}
            </div>
          </header>

          <table className="w-full border-collapse border border-slate-400 text-[9.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 py-1 px-1 text-center w-7">
                  ที่
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-left w-24">
                  รหัสครุภัณฑ์
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-left">
                  รายการ / ยี่ห้อรุ่น / ประเภท
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-left w-24">
                  สถานที่ / ผู้รับผิดชอบ
                </th>
                <th className="border border-slate-400 py-1 px-1 text-center w-16">
                  วันที่ได้มา
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-right w-20">
                  ราคาทุน
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-right w-20">
                  ค่าเสื่อมสะสม
                </th>
                <th className="border border-slate-400 py-1 px-1.5 text-right w-20">
                  มูลค่าสุทธิ
                </th>
                <th className="border border-slate-400 py-1 px-1 text-center w-18">
                  สถานะ
                </th>
              </tr>
            </thead>
            <tbody>
              {reportData.sortedActiveList.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="border border-slate-300 py-4 text-center text-slate-500"
                  >
                    ไม่มีรายการครุภัณฑ์คงเหลือ
                  </td>
                </tr>
              ) : (
                reportData.sortedActiveList.map((entry, idx) => (
                  <tr key={entry.asset.id}>
                    <td className="border border-slate-300 py-1 px-1 text-center font-mono-num">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 font-mono-num">
                      <div className="font-medium text-slate-900">
                        {entry.asset.assetCode}
                      </div>
                      {entry.asset.gfmisAssetNo && (
                        <div className="text-[8.5px] text-slate-500">
                          {entry.asset.gfmisAssetNo}
                        </div>
                      )}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5">
                      <div className="font-medium text-slate-900">
                        {entry.asset.name}
                      </div>
                      <div className="text-[8.5px] text-slate-600">
                        {entry.asset.brandModel || '-'} · {entry.categoryName}
                      </div>
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5">
                      <div>{entry.asset.location}</div>
                      <div className="text-[8.5px] text-slate-500">
                        {entry.asset.responsiblePerson || '-'}
                      </div>
                    </td>
                    <td className="border border-slate-300 py-1 px-1 text-center font-mono-num whitespace-nowrap">
                      {formatThaiDate(entry.asset.acquisitionDate)}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                      {formatTHB(entry.asset.cost)}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num">
                      {entry.isDepreciable ? formatTHB(entry.accumDep) : '0.00'}
                    </td>
                    <td className="border border-slate-300 py-1 px-1.5 text-right font-mono-num font-semibold">
                      {formatTHB(entry.nbv)}
                    </td>
                    <td className="border border-slate-300 py-1 px-1 text-center">
                      {entry.asset.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td
                  colSpan={5}
                  className="border border-slate-400 py-1.5 px-2 text-right"
                >
                  รวมครุภัณฑ์คงเหลือทั้งสิ้น ({formatInt(reportData.activeCount)}{' '}
                  รายการ)
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalActiveCost)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalAccumDep)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1.5 text-right font-mono-num">
                  {formatTHB(reportData.totalNBV)}
                </td>
                <td className="border border-slate-400 py-1.5 px-1"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

interface ExecutiveAnnualReportModalProps {
  open: boolean;
  onClose: () => void;
  settings: AgencySettings;
  reference: ReferenceConfig;
  assets: AssetItem[];
  maintenance: MaintenanceRecord[];
  options: ExecutiveReportOptions;
  onChangeOptions: (next: ExecutiveReportOptions) => void;
}

export function ExecutiveAnnualReportModal({
  open,
  onClose,
  settings,
  reference,
  assets,
  maintenance,
  options,
  onChangeOptions,
}: ExecutiveAnnualReportModalProps) {
  const [showCustomize, setShowCustomize] = useState(true);

  if (!open) return null;

  const toggleOption = (
    key: 'includeAssetList' | 'includeAttentionItems' | 'includeDisposedSection'
  ) => {
    onChangeOptions({
      ...options,
      [key]: !options[key],
    });
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex flex-col bg-slate-900/70 backdrop-blur-[1px]">
      {/* Sticky Top Modal Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-950 text-white flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 truncate">
              รายงานสรุปรายการครุภัณฑ์ประจำปีสำหรับผู้บริหาร (A4 แนวตั้ง)
            </h2>
            <p className="text-xs text-slate-500 truncate">
              ตัวอย่างก่อนพิมพ์ขนาดกระดาษ A4 แนวตั้ง (210 × 297 มม.) · ปีงบประมาณ{' '}
              {settings.fiscalYear}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCustomize((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {showCustomize ? 'ซ่อนตัวเลือกจัดหน้า' : 'ปรับแต่งเนื้อหารายงาน'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>สั่งพิมพ์ A4 แนวตั้ง</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Print Customization Strip */}
      {showCustomize && (
        <div className="bg-slate-50 border-b border-slate-200 px-4 lg:px-6 py-3 shrink-0">
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            <div className="lg:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                หัวข้อรายงาน
              </label>
              <input
                type="text"
                value={options.reportTitle}
                onChange={(e) =>
                  onChangeOptions({ ...options, reportTitle: e.target.value })
                }
                placeholder={`รายงานสรุปผลการบริหารจัดการครุภัณฑ์ประจำปีงบประมาณ พ.ศ. ${settings.fiscalYear}`}
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
              />
            </div>

            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                ความเห็น / ข้อเสนอผู้บริหาร (แสดงก่อนช่องลงนาม)
              </label>
              <input
                type="text"
                value={options.executiveRemark}
                onChange={(e) =>
                  onChangeOptions({
                    ...options,
                    executiveRemark: e.target.value,
                  })
                }
                placeholder="เช่น เห็นควรจัดสรรงบประมาณซ่อมบำรุงและพิจารณาจำหน่ายพัสดุชำรุด..."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
              />
            </div>

            <div className="lg:col-span-3 flex flex-col gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => toggleOption('includeAttentionItems')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-800 hover:text-emerald-900 text-left"
              >
                {options.includeAttentionItems ? (
                  <CheckSquare className="w-4 h-4 text-emerald-800 shrink-0" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span>แนบรายการรอซ่อม / รอจำหน่าย</span>
              </button>
              <button
                type="button"
                onClick={() => toggleOption('includeDisposedSection')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-800 hover:text-emerald-900 text-left"
              >
                {options.includeDisposedSection ? (
                  <CheckSquare className="w-4 h-4 text-emerald-800 shrink-0" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span>แนบรายการจำหน่ายออกแล้ว</span>
              </button>
              <button
                type="button"
                onClick={() => toggleOption('includeAssetList')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-800 hover:text-emerald-900 text-left"
              >
                {options.includeAssetList ? (
                  <CheckSquare className="w-4 h-4 text-emerald-800 shrink-0" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span>แนบภาคผนวกบัญชีครุภัณฑ์ทั้งหมด</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scrollable A4 Portrait Paper Preview Canvas */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 flex justify-center">
        <div className="w-full max-w-[210mm] bg-white shadow-2xl border border-slate-300 rounded-xs p-[12mm_14mm] h-fit">
          <ExecutiveAnnualReportDocument
            settings={settings}
            reference={reference}
            assets={assets}
            maintenance={maintenance}
            options={options}
          />
        </div>
      </div>
    </div>
  );
}

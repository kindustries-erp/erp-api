/**
 * scripts/check-cases-garage-invariants.ts
 *
 * CHỈ ĐỌC. Kiểm bất biến của cases-garage V2 theo `money-rules.md`:
 *   1. cột đang lưu = kết quả `rules/`;
 *   2. mỗi dòng đúng quy tắc doanh thu, chi phí, lãi, còn thu;
 *   3. dòng tổng của danh sách = tổng các dòng cùng bộ lọc;
 *   4. tab Tổng quan = tab Phiếu dịch vụ theo từng tháng hoàn thành;
 *   5. phân loại mọi chỗ số V2 khác số màn hình V1 hiện (tính lại theo `KgaraCaseListQueryService`:
 *      doanh thu, chi phí, lãi lấy cột của phiếu rồi tới lãi gộp; đã thu lấy cấn trừ, không có thì số
 *      KGara). Dòng lãi gộp chọn như V2 (theo mã hồ sơ, hoặc số chứng từ cùng đơn vị).
 * Chạy service thật của API trên phiên `default_transaction_read_only=on`.
 * In `MISMATCH <n>` và `UNEXPLAINED <m>`; exit 1 khi một trong hai khác 0, exit 2 khi lỗi chạy.
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 * Ví dụ: TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *   scripts/check-cases-garage-invariants.ts .env
 */
import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { resolveStoredNetPayable } from '../src/kgara-api-core/utils/kgara-parser.util';
import {
  adjustRecordedCost,
  adjustRecordedProfit,
  getKgaraCommissions,
} from '../src/kgara-api-core/utils/kgara-commission.util';
import { resolveScriptEnv } from '../src/common/scripts/load-script-env';
import type { CaseListItem } from '../src/v2/modules/cases-garage/dto/case-list.types';
import {
  classifyV1Differences,
  rowRuleViolations,
  sumOf,
  UNEXPLAINED,
  vnMonthKey,
} from '../src/v2/modules/cases-garage/helpers/case-invariant.helper';
import { changedProps } from '../src/v2/modules/cases-garage/helpers/case-quote-backfill.plan';
import {
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
  planLineQuoteBackfill,
} from '../src/v2/modules/cases-garage/helpers/case-quote-backfill.plan';
import { indexKgaraRawLines } from '../src/v2/modules/cases-garage/helpers/kgara-case-line-quote.mapper';
import {
  BACKFILL_CASES_SQL,
  BACKFILL_LINES_SQL,
  planStoredCase,
  type BackfillRow,
} from '../src/v2/modules/cases-garage/legacy-source/legacy-case-backfill.source';
import { getCaseCommissions } from '../src/v2/modules/cases-garage/rules/case-commission.rules';
import {
  summarizeJournal,
  toAmount,
} from '../src/v2/modules/cases-garage/rules/case-money.rules';
import type { CaseStatus } from '../src/v2/modules/cases-garage/entities/case-garage.enums';

const SAMPLE_SIZE = 5;

const V1_SCREEN_SQL = `
SELECT k.id, k.raw_data, k.tinh_trang_dich_vu, k.tien_co_thue, k.tien_da_thanh_toan,
  k.doanh_thu, k.chi_phi, k.loi_nhuan,
  gp.doanh_thu AS gp_revenue, gp.chi_phi AS gp_cost, gp.loi_nhuan AS gp_profit,
  r.amount AS receipts
FROM kgara_cases k
LEFT JOIN LATERAL (
  SELECT p.doanh_thu, p.chi_phi, p.loi_nhuan FROM kgara_gross_profit p
  WHERE p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id
     OR (p.vu_viec_code = k.so_chung_tu AND p.branch_external_id = k.branch_external_id)
  ORDER BY p.updated_at DESC LIMIT 1) gp ON true
LEFT JOIN LATERAL (
  SELECT sum(s.amount) AS amount FROM kgara_case_settlements s
  WHERE s.case_id = k.id AND s.settlement_type = 'RECEIPT') r ON true`;

/** Số tiền màn hình danh sách V1 hiện cho một phiếu. */
function v1ScreenMoney(k: BackfillRow, src: BackfillRow) {
  const total = resolveStoredNetPayable({
    rawData: k.raw_data,
    tienCoThue: k.tien_co_thue,
  });
  const paid =
    k.receipts !== null
      ? Number(k.receipts)
      : Number(k.tien_da_thanh_toan) || 0;
  const commissions = getKgaraCommissions({
    tinhTrangDichVu: k.tinh_trang_dich_vu,
    rawData: k.raw_data,
  });
  const recorded = (own: unknown, ledger: unknown): number | null =>
    toAmount(own ?? (src.gp_found ? ledger : null));
  return {
    total,
    paid,
    outstanding: Math.max(0, total - paid),
    revenue: k.doanh_thu ?? (src.gp_found ? k.gp_revenue : null),
    cost: adjustRecordedCost(recorded(k.chi_phi, k.gp_cost), commissions),
    profit: adjustRecordedProfit(
      recorded(k.loi_nhuan, k.gp_profit),
      commissions,
    ),
  };
}

/** Cột tổng của danh sách → field của dòng. */
const SUMMARY_FIELDS: Record<string, (row: CaseListItem) => unknown> = {
  revenue: (r) => r.revenue,
  cost: (r) => r.cost,
  costProgress: (r) => r.payableAmount,
  profit: (r) => r.profit,
  totalAmountWithTax: (r) => r.totalAmountWithTax,
  paidAmount: (r) => r.paidAmount,
  outstandingAmount: (r) => r.outstandingAmount,
  remainingPayable: (r) => r.remainingPayable,
  customerOutstandingAmount: (r) => r.customerOutstandingAmount,
  insurerOutstandingAmount: (r) => r.insurerOutstandingAmount,
  customerReceivableAmount: (r) => r.customerReceivableAmount,
  insurerReceivableAmount: (r) => r.insurerReceivableAmount,
  partsAmount: (r) => r.partsAmount,
  serviceAmount: (r) => r.serviceAmount,
  discountAmount: (r) => r.discountAmount,
  preTaxAmount: (r) => r.preTaxAmount,
  vatAmount: (r) => r.vatAmount,
};

const TAB_FIELDS = [
  'revenue',
  'cost',
  'profit',
  'totalAmountWithTax',
  'paidAmount',
  'outstandingAmount',
] as const;

const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN');
const close = (a: number, b: number) => Math.abs(a - b) <= 1;

class Findings {
  private readonly found = new Map<string, string[]>();
  add(kind: string, sample: string): void {
    const list = this.found.get(kind) ?? [];
    list.push(sample);
    this.found.set(kind, list);
  }
  print(title: string): number {
    let total = 0;
    for (const [kind, samples] of this.found) {
      total += samples.length;
      console.log(`  ✗ ${kind}: ${samples.length}`);
      for (const s of samples.slice(0, SAMPLE_SIZE)) console.log(`      ${s}`);
    }
    if (!total) console.log(`  ✓ ${title}: không có chỗ lệch`);
    return total;
  }
}

async function checkStored(ds: DataSource): Promise<number> {
  console.log('\n=== 1. Cột đang lưu = rules/');
  const cases: BackfillRow[] = await ds.query(BACKFILL_CASES_SQL);
  const lines: BackfillRow[] = await ds.query(BACKFILL_LINES_SQL);
  const byCase = new Map<string, BackfillRow[]>();
  for (const line of lines) {
    byCase.set(line.case_id, [...(byCase.get(line.case_id) ?? []), line]);
  }
  const findings = new Findings();
  const rawLines = new Map<string, ReturnType<typeof indexKgaraRawLines>>();
  for (const row of cases) {
    rawLines.set(row.id, indexKgaraRawLines(row.v1_raw));
    const plan = planStoredCase(row, byCase.get(row.id) ?? []);
    for (const prop of changedProps(CASE_QUOTE_COLUMNS, row, plan)) {
      findings.add(`phiếu.${prop}`, row.case_code);
    }
  }
  for (const row of lines.filter((l) => l.external_id)) {
    const plan = planLineQuoteBackfill(
      rawLines.get(row.case_id) ?? indexKgaraRawLines(null),
      row.external_id,
      row.overrides ?? {},
    );
    for (const prop of changedProps(LINE_QUOTE_COLUMNS, row, plan)) {
      findings.add(`dòng.${prop}`, row.id);
    }
  }
  console.log(`  ${cases.length} phiếu đồng bộ, ${lines.length} dòng.`);
  return findings.print('cột đang lưu');
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) throw new Error('Phải chỉ định file env tường minh.');
  console.log(`ENV : ${env.envSource}\nDB  : ${env.dbLabel}\nMODE: READ ONLY`);

  /* eslint-disable @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve */
  const base: DataSource = require('../src/db/data-source').default;
  const {
    CaseGarage,
  } = require('../src/v2/modules/cases-garage/entities/case-garage.entity');
  const {
    ErpModuleCategory,
  } = require('../src/module-config/entities/erp_module_category.entity');
  const {
    CaseInvoiceLinkGarage,
  } = require('../src/v2/modules/cases-garage/entities/case-invoice-link-garage.entity');
  const {
    LegacyCaseReader,
  } = require('../src/v2/modules/cases-garage/legacy-source/legacy-case.reader');
  const {
    CaseListEnrichmentService,
  } = require('../src/v2/modules/cases-garage/services/case-list-enrichment.service');
  const {
    CaseListQueryService,
  } = require('../src/v2/modules/cases-garage/services/case-list-query.service');
  const {
    CaseDashboardKpiQueryService,
  } = require('../src/v2/modules/cases-garage/services/case-dashboard-kpi-query.service');
  const {
    periodRangesFor,
  } = require('../src/v2/modules/cases-garage/helpers/case-dashboard-range');
  const {
    CASE_SUMMARY_KEYS,
  } = require('../src/v2/modules/cases-garage/helpers/case-query.columns');
  /* eslint-enable @typescript-eslint/no-require-imports */

  const options = base.options as DataSourceOptions & {
    extra?: Record<string, unknown>;
  };
  const ds = new DataSource({
    ...options,
    extra: { ...options.extra, options: '-c default_transaction_read_only=on' },
  } as DataSourceOptions);
  await ds.initialize();
  try {
    const [info] = await ds.query(
      `SELECT current_database() AS db, current_setting('default_transaction_read_only') AS ro`,
    );
    console.log(`current_database() = ${info.db} | read_only=${info.ro}`);
    if (info.ro !== 'on') throw new Error('Phiên chưa ở chế độ chỉ đọc.');

    const reader = new LegacyCaseReader(
      ds.getRepository(CaseInvoiceLinkGarage),
    );
    const list = new CaseListQueryService(
      ds.getRepository(CaseGarage),
      new CaseListEnrichmentService(
        reader,
        ds.getRepository(ErpModuleCategory),
        // Hóa đơn Viettel không tham gia phép kiểm nào.
        { exportedByDocuments: () => Promise.resolve(new Map()) },
      ),
    );
    const dashboard = new CaseDashboardKpiQueryService(
      ds.getRepository(CaseGarage),
    );

    let mismatch = await checkStored(ds);

    const all: CaseListItem[] = (await list.findAll({})).items;

    console.log(`\n=== 2. Quy tắc từng dòng (${all.length} phiếu đang hiện)`);
    const rows = new Findings();
    for (const row of all) {
      for (const code of rowRuleViolations(row)) rows.add(code, row.caseCode);
    }
    mismatch += rows.print('quy tắc từng dòng');

    console.log('\n=== 3. Dòng tổng = tổng các dòng cùng bộ lọc');
    const completed = {
      column_filters: JSON.stringify({ status: ['COMPLETED'] }),
    };
    const scenarios: Array<[string, Record<string, string>]> = [
      ['không lọc', {}],
      ['phiếu hoàn thành', completed],
      ...[...new Set(all.map((r) => r.accountKey).filter(Boolean))].map(
        (key): [string, Record<string, string>] => [
          `tài khoản ${key}`,
          { column_filters: JSON.stringify({ accountKey: [key] }) },
        ],
      ),
      ['tháng phát sinh 2026-10', { from: '2026-10-01', to: '2026-10-31' }],
    ];
    const totals = new Findings();
    for (const [name, filter] of scenarios) {
      const items: CaseListItem[] = (await list.findAll(filter)).items;
      const page = await list.findPage({
        ...filter,
        pageSize: 20,
        summaryKeys: CASE_SUMMARY_KEYS.join(','),
      });
      if (page.pagination.total !== items.length) {
        totals.add(
          'số dòng',
          `${name}: ${page.pagination.total} ≠ ${items.length}`,
        );
      }
      for (const key of CASE_SUMMARY_KEYS as string[]) {
        const shown = page.summaries[key]?.total;
        const expected = sumOf(items, SUMMARY_FIELDS[key]);
        if (shown === undefined || !close(shown, expected)) {
          totals.add(key, `${name}: ${String(shown)} ≠ ${fmt(expected)}`);
        }
      }
      console.log(`  ${name}: ${items.length} phiếu`);
    }
    mismatch += totals.print(`${scenarios.length} bộ lọc`);

    console.log(
      '\n=== 4. Tab Tổng quan = tab Phiếu dịch vụ (theo tháng hoàn thành)',
    );
    const months = new Map<string, CaseListItem[]>();
    for (const row of all) {
      if (!row.completedAt) continue;
      if (String(row.status) === 'CANCELLED' || row.excludeFromReports)
        continue;
      const key = vnMonthKey(new Date(row.completedAt));
      months.set(key, [...(months.get(key) ?? []), row]);
    }
    const tabs = new Findings();
    for (const [month, items] of [...months].sort()) {
      const ranges = periodRangesFor(new Date(`${month}-15T05:00:00Z`));
      const kpi = (await dashboard.getPeriodKpis(ranges)).month;
      if (kpi.totalCases !== items.length) {
        tabs.add('số phiếu', `${month}: ${kpi.totalCases} ≠ ${items.length}`);
      }
      for (const field of TAB_FIELDS) {
        const expected = sumOf(items, (r) => r[field]);
        if (!close(Number(kpi[field]), expected)) {
          tabs.add(
            field,
            `${month}: ${fmt(Number(kpi[field]))} ≠ ${fmt(expected)}`,
          );
        }
      }
    }
    mismatch += tabs.print(`${months.size} tháng`);

    console.log('\n=== 5. Chỗ V2 khác số màn hình V1');
    const stored: BackfillRow[] = await ds.query(BACKFILL_CASES_SQL);
    const sources = new Map(stored.map((r) => [r.id, r]));
    const v1Rows: BackfillRow[] = await ds.query(V1_SCREEN_SQL);
    const v1ById = new Map(v1Rows.map((r) => [r.id, r]));
    const causes = new Map<string, number>();
    const unexplained = new Findings();
    let compared = 0;
    for (const row of all) {
      const src = sources.get(row.id);
      const k = v1ById.get(row.id);
      if (!src || !k) continue;
      compared += 1;
      for (const d of classifyV1Differences(
        {
          total: row.totalAmountWithTax,
          paid: row.paidAmount,
          outstanding: row.outstandingAmount,
          revenue: row.revenue,
          cost: row.cost,
          profit: row.profit,
        },
        v1ScreenMoney(k, src),
        {
          status: row.status,
          receipts: Number(src.v1_receipts),
          overCollected: row.overCollectedAmount,
          discount: summarizeJournal(src.gp_journal)?.discount ?? 0,
          generalCommission: getCaseCommissions(
            row.status as CaseStatus,
            src.v1_raw,
          ).general,
          ledger: src.gp_found
            ? { revenue: src.gp_revenue, cost: src.gp_cost }
            : null,
          headerRevenue: src.v1_raw?.TongTienHang,
        },
      )) {
        const key = `${d.field} · ${d.cause}`;
        causes.set(key, (causes.get(key) ?? 0) + 1);
        if (d.cause === UNEXPLAINED) unexplained.add(d.field, row.caseCode);
      }
    }
    console.log(
      `  So ${compared} phiếu. Số phiếu khác theo khoản và nguyên nhân:`,
    );
    for (const [key, count] of [...causes].sort())
      console.log(`  ${key}: ${count}`);
    const unknown = unexplained.print('nguyên nhân');

    console.log(`\nMISMATCH ${mismatch}\nUNEXPLAINED ${unknown}`);
    return mismatch + unknown;
  } finally {
    await ds.destroy();
  }
}

main()
  .then((n) => process.exit(n > 0 ? 1 : 0))
  .catch((err) => {
    console.error(err instanceof Error ? err.stack : err);
    process.exit(2);
  });

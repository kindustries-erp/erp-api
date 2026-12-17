import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { In, type EntityManager } from 'typeorm';

import { syncCaseCollection } from '../../cases-garage/helpers/case-collection.sync';
import { OperatingExpenseGarage } from '../../operating-expenses-garage/entities/operating-expense-garage.entity';
import { syncOpexFromGarageVoucher } from '../../operating-expenses-garage/helpers/voucher-opex.sync';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import type { GarageAllocationSyncService } from '../services/garage-allocation-sync.service';
import {
  PARTNER_UPSERT_SQL,
  toPartnerUpsertParams,
} from '../services/cashflow-partner-garage.service';
import {
  toV2Opex,
  toV2Voucher,
  type MigrationDefaults,
} from './v1-migration.mapper';
import {
  loadV1Opex,
  loadV1Vouchers,
  V1_CASE_FIELDS_SQL,
  V1_CASE_SETTLED_SQL,
  V1_VOUCHER_TOTALS_SQL,
} from './v1-migration.source';
import {
  compareCaseSettled,
  compareTotals,
  toCsv,
  V2_CASE_SETTLED_SQL,
  V2_VOUCHER_TOTALS_SQL,
  type CaseSettledRow,
  type V2CaseSettledRow,
  type VoucherTotalRow,
} from './v1-migration.verify';
import {
  WIPE_REBUILD_CASES_SQL,
  WIPE_STEPS,
  wipeCountSql,
  wipeDeleteSql,
} from './v1-migration.wipe';

/**
 * Các bước của `scripts/migrate-garage-v1-to-v2.ts` (KINDU-4961). Mỗi bước chạy trong `manager` của MỘT
 * transaction do script mở; chạy lại không đổi dữ liệu (ghi theo id, dựng sổ nợ idempotent).
 */

const CHUNK = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chi nhánh mặc định: theo mã ERP (mặc định `PQ`, garage chỉ chạy ở Phổ Quang) và đơn vị KGara trong env. */
export async function loadDefaults(
  m: EntityManager,
): Promise<MigrationDefaults> {
  const code = process.env.GARAGE_MIGRATION_BRANCH_CODE || 'PQ';
  const [row] = (await m.query(
    'SELECT id::text AS id FROM branches_management WHERE code = $1 AND is_deleted = false LIMIT 1',
    [code],
  )) as Array<{ id: string }>;
  return {
    branchId: row?.id ?? null,
    branchExternalId: process.env.GARAGE_DEFAULT_BRANCH_EXTERNAL_ID || null,
  };
}

export async function stepWipe(m: EntityManager): Promise<void> {
  const before: Array<{ bảng: string; nội_dung: string; dòng: number }> = [];
  for (const step of WIPE_STEPS) {
    const [r] = (await m.query(wipeCountSql(step))) as Array<{ n: number }>;
    before.push({ bảng: step.table, nội_dung: step.label, dòng: r.n });
  }
  for (const step of WIPE_STEPS) await m.query(wipeDeleteSql(step));
  console.table(before);
}

/** Chép phiếu V1 (giữ id); phiếu mới chép thì ghi danh bạ đối tượng như lúc lưu phiếu V2. */
export async function stepVouchers(
  m: EntityManager,
  defaults: MigrationDefaults,
): Promise<void> {
  const rows = await loadV1Vouchers(m);
  const repo = m.getRepository(CashflowVoucherGarage);
  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const existing = new Set(
      (
        await repo.find({
          select: { id: true },
          where: { id: In(chunk.map((r) => r.id)) },
        })
      ).map((v) => v.id),
    );
    for (const row of chunk) {
      const voucher = repo.create(toV2Voucher(row, defaults));
      await repo.save(voucher);
      if (existing.has(row.id)) {
        updated++;
        continue;
      }
      inserted++;
      const params = toPartnerUpsertParams(voucher);
      if (params) await m.query(PARTNER_UPSERT_SQL, params);
    }
  }
  console.log(
    `Phiếu V1: ${rows.length} (chép mới ${inserted}, ghi lại ${updated}).`,
  );
}

/** Chi phí V1 nhập tay chép cùng id; chi phí sinh từ phiếu chi do luồng V2 dựng lại từ phiếu đã chép. */
export async function stepOpex(
  m: EntityManager,
  defaults: MigrationDefaults,
): Promise<void> {
  const rows = await loadV1Opex(m);
  const manual = rows.filter((r) => !r.source_cashflow_voucher_id);
  const repo = m.getRepository(OperatingExpenseGarage);
  const branchIds = defaults.branchId ? [defaults.branchId] : [];
  for (const row of manual)
    await repo.save(repo.create(toV2Opex(row, branchIds)));

  const payments = await m.getRepository(CashflowVoucherGarage).find({
    where: { source: 'LEGACY', voucherType: 'PAYMENT', isDeleted: false },
    order: { createdAt: 'ASC', id: 'ASC' },
  });
  // Người tạo phiếu V1 có thể là nhãn nhập liệu (`data-import:...`); cột của chi phí là uuid.
  for (const voucher of payments)
    await syncOpexFromGarageVoucher(m, {
      ...voucher,
      createdBy: UUID.test(voucher.createdBy ?? '') ? voucher.createdBy : null,
    });
  const [fromVoucher] = (await m.query(
    `SELECT COUNT(*)::int AS n FROM operating_expenses_garage
     WHERE source_cashflow_voucher_id IS NOT NULL AND is_deleted = false`,
  )) as Array<{ n: number }>;
  console.log(
    `Chi phí V1: ${rows.length} (nhập tay chép ${manual.length}; từ phiếu chi V1 ${rows.length - manual.length}, V2 dựng lại ${fromVoucher.n}).`,
  );
}

/** Chép field ERP vụ việc, rồi dựng nợ gốc, phân bổ, đã thu/còn thu cho mọi vụ việc. */
export async function stepLedger(
  m: EntityManager,
  sync: GarageAllocationSyncService,
): Promise<void> {
  const [fields] = (await m.query(V1_CASE_FIELDS_SQL)) as Array<{ n: number }>;
  console.log(`Field ERP vụ việc chép từ V1: ${fields.n} vụ việc đổi.`);
  const cases = (await m.query(WIPE_REBUILD_CASES_SQL)) as Array<{
    id: string;
  }>;
  for (const c of cases) await sync.syncCase(m, c.id);
  await syncCaseCollection(
    m,
    cases.map((c) => c.id),
  );
  const [debts] = (await m.query(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(balance_amount), 0)::text AS bal,
       COALESCE(SUM(settled_amount), 0)::text AS settled
     FROM debts_garage WHERE is_deleted = false AND status <> 'VOID'`,
  )) as Array<{ n: number; bal: string; settled: string }>;
  const [allocs] = (await m.query(
    'SELECT COUNT(*)::int AS n FROM debt_allocations_garage',
  )) as Array<{ n: number }>;
  console.log(
    `Dựng lại ${cases.length} vụ việc: ${debts.n} dòng nợ, số dư ${debts.bal}, đã trừ ${debts.settled}, phân bổ ${allocs.n}.`,
  );
}

/** Đối chiếu V1 ↔ V2, in tóm tắt và ghi CSV chi tiết vào `outDir`. Trả số chỗ lệch. */
export async function stepVerify(
  m: EntityManager,
  outDir: string,
  tag: string,
): Promise<number> {
  const totals = compareTotals(
    (await m.query(V1_VOUCHER_TOTALS_SQL)) as VoucherTotalRow[],
    (await m.query(V2_VOUCHER_TOTALS_SQL)) as VoucherTotalRow[],
  );
  console.table(totals);
  const mismatches = compareCaseSettled(
    (await m.query(V1_CASE_SETTLED_SQL)) as CaseSettledRow[],
    (await m.query(V2_CASE_SETTLED_SQL)) as V2CaseSettledRow[],
  );
  const byReason = mismatches.reduce<Record<string, number>>((acc, r) => {
    acc[`${r.field}:${r.reason}`] = (acc[`${r.field}:${r.reason}`] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`Lệch đã trừ theo vụ việc: ${mismatches.length} dòng`, byReason);
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `verify-${tag}.csv`);
  writeFileSync(file, toCsv(mismatches.map((r) => ({ ...r }))));
  console.log(`Chi tiết: ${file}`);
  return totals.filter((t) => !t.ok).length + mismatches.length;
}

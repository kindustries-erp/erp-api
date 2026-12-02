/**
 * fix-garage-commission-reclassify.ts — bước `reclassify` (D13, D14).
 *
 * Đổi nội dung phiếu chi cũ theo file CSV đã được kế toán xác nhận (`helpers/legacy-commission-reclassify.plan.ts`),
 * cả bản V1 (`kgara_cashflow_vouchers`) lẫn bản V2 cùng id (`cashflow_vouchers_garage`, nếu có). Theo quy tắc
 * của app khi sửa phiếu: gỡ cấn trừ PAYMENT (6.x và `12` không trừ công nợ NCC) và đồng bộ dòng garage-opex
 * (`12` ghi Giá vốn nhóm `CHI_NGOAI_PHIEU_DV`). Không đụng sổ nợ: bước `ledger` dựng lại sau đó.
 *
 * Mặc định DRY-RUN. Ghi: `--apply --confirm=<tên DB> --expect-vouchers=<n> --expect-amount=<tổng>`. Còn dòng
 * bị từ chối thì không ghi. Trước COMMIT ghi file giá trị cũ vào `--out-dir`.
 *   --file=<csv>        file yêu cầu (mặc định `scripts/data/garage-commission-reclassify-d13.csv` cạnh script)
 *   --restore=<json>    hoàn tác theo file giá trị cũ (cũng cần --apply --confirm --expect-vouchers)
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-reclassify.ts .env.greenway-staging
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import type { EntityManager } from 'typeorm';
import { KgaraCashflowVoucher } from '@/kgara-api-core/entities/kgara_cashflow_voucher.entity';
import { syncOpexFromVoucher } from '@/kgara-api-core/helpers/garage-cashflow-opex-sync.helper';
import { shouldHaveSettlement } from '@/kgara-api-core/helpers/garage-cashflow-payment-rules';
import { readKgaraCommissionAmounts } from '@/kgara-api-core/utils/kgara-commission.util';
import {
  argValue,
  assertExpectations,
  CommissionFixGuardError,
} from '../helpers/fix-garage-commission.guard';
import {
  parseReclassifyCsv,
  planReclassify,
  RECLASSIFY_SKIPS,
  RECLASSIFY_TARGETS,
  type ReclassifyVoucher,
} from '../helpers/legacy-commission-reclassify.plan';
import { SPLIT_KINDS } from '../helpers/legacy-commission-split.plan';
import {
  type CommissionFixContext,
  runCommissionFixStep,
} from './fix-garage-commission.session';

const DEFAULT_FILE =
  'src/v2/modules/debts-flow-garage/scripts/data/garage-commission-reclassify-d13.csv';

const VOUCHERS_SQL = `
SELECT v.id::text AS id, v.voucher_code, v.voucher_type, v.payment_status, v.payment_content, v.amount,
       v.case_id::text AS case_id, k.so_chung_tu AS case_code, k.raw_data
FROM kgara_cashflow_vouchers v LEFT JOIN kgara_cases k ON k.id = v.case_id
WHERE v.voucher_code = ANY($1)`;

const OTHER_PAID_SQL = `
SELECT cv.payment_content AS content, SUM(cv.amount) AS total FROM kgara_cashflow_vouchers cv
WHERE cv.case_id = $1 AND cv.id <> $2 AND cv.voucher_type = 'PAYMENT' AND cv.payment_status = 'PAID'
  AND cv.payment_content = ANY($3) GROUP BY cv.payment_content
UNION ALL
SELECT cs.commission_type, SUM(cs.amount) FROM commission_settlements_garage cs
WHERE cs.case_id = $1 AND cs.is_deleted = false GROUP BY cs.commission_type`;

const SNAPSHOT_SQL = {
  v1: `SELECT to_jsonb(v) AS row FROM kgara_cashflow_vouchers v WHERE v.id = $1`,
  v2: `SELECT to_jsonb(v) AS row FROM cashflow_vouchers_garage v WHERE v.id = $1`,
  settlements: `SELECT to_jsonb(s) AS row FROM kgara_case_settlements s WHERE s.cashflow_voucher_id = $1`,
  opex: `SELECT to_jsonb(o) AS row FROM kgara_operating_expenses o WHERE o.source_cashflow_voucher_id = $1`,
  allocations: `SELECT to_jsonb(a) AS row FROM debt_allocations_garage a WHERE a.voucher_id = $1`,
};

const fmt = (n: number) => n.toLocaleString('vi-VN');

interface OldValues {
  voucherId: string;
  voucherCode: string;
  fromContent: string | null;
  toContent: string;
  v1: { updated_at: string };
  v2: { updated_at: string } | null;
  settlements: unknown[];
  opex: unknown[];
  allocations: unknown[];
}

const rowsOf = async (ctx: CommissionFixContext, sql: string, id: string) =>
  (await ctx.query<{ row: unknown }>(sql, [id])).map((r) => r.row);

async function loadVouchers(
  ctx: CommissionFixContext,
  codes: string[],
): Promise<ReclassifyVoucher[]> {
  const rows = await ctx.query<Record<string, any>>(VOUCHERS_SQL, [codes]);
  const contentOfType = new Map<string, string>(
    SPLIT_KINDS.map((k) => [k.type, k.voucherContent]),
  );
  return Promise.all(
    rows.map(async (r) => {
      const other: Record<string, number> = {};
      if (r.case_id) {
        for (const o of await ctx.query<{ content: string; total: string }>(
          OTHER_PAID_SQL,
          [r.case_id, r.id, RECLASSIFY_TARGETS],
        )) {
          const content = contentOfType.get(o.content) ?? o.content;
          other[content] = (other[content] ?? 0) + Number(o.total);
        }
      }
      return {
        id: r.id,
        voucherCode: r.voucher_code,
        voucherType: r.voucher_type,
        paymentStatus: r.payment_status,
        paymentContent: r.payment_content,
        amount: Number(r.amount),
        caseId: r.case_id,
        caseCode: r.case_code,
        dues: readKgaraCommissionAmounts({ rawData: r.raw_data }),
        otherPaidByContent: other,
      };
    }),
  );
}

/** Đổi nội dung một phiếu theo quy tắc của app (cấn trừ, opex). Trả về phiếu V1 sau khi lưu. */
async function applyContent(
  manager: EntityManager,
  voucherId: string,
  content: string,
): Promise<KgaraCashflowVoucher> {
  const repo = manager.getRepository(KgaraCashflowVoucher);
  const v1 = await repo.findOneOrFail({ where: { id: voucherId } });
  v1.paymentContent = content;
  const saved = await repo.save(v1);
  await manager.query(
    `UPDATE cashflow_vouchers_garage SET payment_content = $2, updated_at = now() WHERE id = $1`,
    [voucherId, content],
  );
  if (!shouldHaveSettlement(saved)) {
    await manager.query(
      `DELETE FROM kgara_case_settlements WHERE cashflow_voucher_id = $1`,
      [voucherId],
    );
  }
  await syncOpexFromVoucher(manager, saved);
  return saved;
}

async function reclassify(ctx: CommissionFixContext, outDir: string) {
  const file = resolve(argValue(ctx.argv, 'file') ?? DEFAULT_FILE);
  const requests = parseReclassifyCsv(readFileSync(file, 'utf8'));
  const items = planReclassify(
    requests,
    await loadVouchers(
      ctx,
      requests.map((r) => r.voucherCode),
    ),
  );
  console.log(`File: ${file} (${requests.length} dòng)`);
  console.table(
    items.map((i) => ({
      Dòng: i.request.line,
      'Phiếu chi': i.request.voucherCode,
      'Phiếu DV': i.request.caseCode,
      'Số tiền': fmt(i.request.amount),
      'Nội dung hiện tại': i.voucher?.paymentContent ?? '-',
      'Nội dung mới': i.request.toContent,
      'Kết quả': i.outcome,
    })),
  );
  const changes = items.filter((i) => i.outcome === 'CHANGE');
  const rejected = items.filter(
    (i) => i.outcome !== 'CHANGE' && !RECLASSIFY_SKIPS.includes(i.outcome),
  );
  const amount = changes.reduce((s, i) => s + i.voucher!.amount, 0);
  console.log(
    `Đổi: ${changes.length} phiếu, ${fmt(amount)}. Bỏ qua: ${items.length - changes.length - rejected.length}. Từ chối: ${rejected.length}.`,
  );
  console.log(
    `Cờ ghi: --expect-vouchers=${changes.length} --expect-amount=${amount}`,
  );
  if (!ctx.mode.write) return;
  if (rejected.length) {
    throw new CommissionFixGuardError(
      `Còn ${rejected.length} dòng bị từ chối; sửa file rồi chạy lại.`,
    );
  }
  assertExpectations(ctx.argv, { vouchers: changes.length, amount });

  const old: OldValues[] = [];
  for (const i of changes) {
    const id = i.voucher!.id;
    old.push({
      voucherId: id,
      voucherCode: i.voucher!.voucherCode,
      fromContent: i.voucher!.paymentContent,
      toContent: i.request.toContent,
      v1: (await rowsOf(ctx, SNAPSHOT_SQL.v1, id))[0] as OldValues['v1'],
      v2: ((await rowsOf(ctx, SNAPSHOT_SQL.v2, id))[0] ??
        null) as OldValues['v2'],
      settlements: await rowsOf(ctx, SNAPSHOT_SQL.settlements, id),
      opex: await rowsOf(ctx, SNAPSHOT_SQL.opex, id),
      allocations: await rowsOf(ctx, SNAPSHOT_SQL.allocations, id),
    });
    await applyContent(ctx.manager, id, i.request.toContent);
  }
  const backup = join(outDir, `reclassify-old-values-${ctx.db}.json`);
  writeFileSync(
    backup,
    JSON.stringify({ database: ctx.db, file, vouchers: old }, null, 2),
  );
  console.log(`Giá trị cũ: ${backup}. Chạy bước ledger sau bước này.`);
}

/** Hoàn tác theo file giá trị cũ: chỉ phiếu còn đúng nội dung đã đổi. */
async function restore(ctx: CommissionFixContext, path: string) {
  const data = JSON.parse(readFileSync(resolve(path), 'utf8')) as {
    database: string;
    vouchers: OldValues[];
  };
  if (data.database !== ctx.db) {
    throw new CommissionFixGuardError(
      `File giá trị cũ của ${data.database}, không phải ${ctx.db}.`,
    );
  }
  const current = await ctx.query<{ id: string; content: string }>(
    `SELECT id::text AS id, payment_content AS content FROM kgara_cashflow_vouchers WHERE id = ANY($1)`,
    [data.vouchers.map((v) => v.voucherId)],
  );
  const moved = data.vouchers.filter(
    (v) => current.find((c) => c.id === v.voucherId)?.content !== v.toContent,
  );
  console.log(
    `Hoàn tác ${data.vouchers.length} phiếu về nội dung cũ; phiếu đã đổi nội dung khác: ${moved.length}.`,
  );
  console.log(`Cờ ghi: --expect-vouchers=${data.vouchers.length}`);
  if (!ctx.mode.write) return;
  if (moved.length) {
    throw new CommissionFixGuardError(
      `Phiếu ${moved.map((v) => v.voucherCode).join(', ')} đã đổi sau bước reclassify; không hoàn tác.`,
    );
  }
  assertExpectations(ctx.argv, { vouchers: data.vouchers.length });
  for (const v of data.vouchers) {
    await applyContent(ctx.manager, v.voucherId, v.fromContent ?? '');
    // Trả đúng nguyên trạng: lưu phiếu làm đổi `updated_at`.
    await ctx.query(
      `UPDATE kgara_cashflow_vouchers SET updated_at = $2 WHERE id = $1`,
      [v.voucherId, v.v1.updated_at],
    );
    if (v.v2) {
      await ctx.query(
        `UPDATE cashflow_vouchers_garage SET updated_at = $2 WHERE id = $1`,
        [v.voucherId, v.v2.updated_at],
      );
    }
    for (const s of v.settlements) {
      await ctx.query(
        `INSERT INTO kgara_case_settlements SELECT * FROM jsonb_populate_record(NULL::kgara_case_settlements, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(s)],
      );
    }
    await ctx.query(
      `DELETE FROM kgara_operating_expenses WHERE source_cashflow_voucher_id = $1`,
      [v.voucherId],
    );
    for (const o of v.opex) {
      await ctx.query(
        `INSERT INTO kgara_operating_expenses SELECT * FROM jsonb_populate_record(NULL::kgara_operating_expenses, $1::jsonb)`,
        [JSON.stringify(o)],
      );
    }
  }
  console.log('Đã đưa phiếu về nội dung cũ. Chạy bước ledger sau bước này.');
}

void runCommissionFixStep('reclassify', async (ctx) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = resolve(
    argValue(ctx.argv, 'out-dir') ??
      join('backups', 'garage-commission', `${ctx.db}-${stamp}`),
  );
  mkdirSync(outDir, { recursive: true });
  const restoreFile = argValue(ctx.argv, 'restore');
  if (restoreFile) await restore(ctx, restoreFile);
  else await reclassify(ctx, outDir);
});

/**
 * scripts/create-legacy-kgara-opening-receipts.ts
 *
 * MỘT LẦN. Tạo cấn trừ thu trên ERP cho phiếu cũ đã ghi nhận thanh toán trên KGara.
 * Chỉ thêm dòng `kgara_case_settlements` (không phiếu thu chi, không quỹ).
 * Mặc định DRY-RUN trong phiên chỉ đọc.
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 * Ghi: thêm --apply --expect-cases=<n> --expect-total=<số> đúng theo báo cáo dry-run đã duyệt.
 * Ví dụ: TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *   scripts/create-legacy-kgara-opening-receipts.ts .env
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import { resolveStoredNetPayable } from '../src/kgara-api-core/utils/kgara-parser.util';
import {
  LegacyReceiptRow,
  planLegacyOpeningReceipts,
} from '../src/v2/modules/cases-garage/helpers/legacy-opening-receipt.plan';

type Row = Record<string, any>;

const raw = (key: string) => `COALESCE((k.raw_data->>'${key}')::numeric, 0)`;

const SELECT_CASES = `
SELECT g.id, g.case_code, g.status, g.total_amount_with_tax AS total, g.paid_amount AS v2_paid,
  k.raw_data, k.tien_co_thue, k.tien_da_thanh_toan, k.tien_con_phai_thanh_toan,
  k.ngay_phat_sinh::date::text AS issued, k.ngay_hoan_thanh_cong_viec::date::text AS completed,
  ${raw('TienDaThanhToan')} AS paid, ${raw('TienDaThanhToanKH')} AS paid_kh,
  ${raw('TienDaThanhToanBH')} AS paid_bh,
  k.raw_data->>'KhachHangName' AS customer_name, k.raw_data->>'BaoHiemName' AS insurer_name,
  s.cnt::int AS receipt_count, s.total AS receipt_total
FROM cases_garage g
JOIN kgara_cases k ON k.id = g.id
CROSS JOIN LATERAL (
  SELECT count(*) AS cnt, COALESCE(sum(amount), 0) AS total
  FROM kgara_case_settlements WHERE case_id = g.id AND settlement_type = 'RECEIPT') s
WHERE g.origin = 'KGARA_SYNC' AND g.is_deleted = false AND k.kgara_deleted_at IS NULL
  AND ${raw('TienDaThanhToan')} > 0
ORDER BY g.case_code, g.id`;

const INSERT_RECEIPT = `
INSERT INTO kgara_case_settlements
  (id, case_id, settlement_type, source_channel, payment_method, payer_type, category, amount,
   trans_date, partner_name, note, created_at, updated_at)
VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), now())
RETURNING id`;

const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN');
const differs = (a: unknown, b: number) => Math.abs(Number(a ?? 0) - b) > 1;
const argValue = (argv: string[], name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
  const guard = getWriteGuard(env, argv);
  console.log(describeScriptEnv(env, guard));
  if (guard.apply && !guard.allowed) throw new ScriptEnvError(guard.message);

  const client = new Client({
    connectionString: env.databaseUrl,
    ssl: env.ssl,
    options: guard.allowed ? undefined : '-c default_transaction_read_only=on',
  });
  await client.connect();
  try {
    const db = await client.query('SELECT current_database() AS name');
    console.log(`current_database(): ${db.rows[0].name}`);
    await client.query(
      guard.allowed ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'BEGIN READ ONLY',
    );
    await run(client, argv, guard.allowed);
    await client.query(guard.allowed ? 'COMMIT' : 'ROLLBACK');
    console.log(guard.allowed ? 'ĐÃ COMMIT.' : 'Không ghi gì.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function run(client: Client, argv: string[], write: boolean) {
  const cases: Row[] = (await client.query(SELECT_CASES)).rows;
  const targets: { source: Row; rows: LegacyReceiptRow[] }[] = [];
  const skipped: Record<string, Row[]> = {};
  const fromIssue: string[] = [];
  const drift: string[] = [];

  for (const c of cases) {
    const paid = Number(c.paid);
    const plan = planLegacyOpeningReceipts({
      caseId: c.id,
      receiptCount: c.receipt_count,
      paid,
      paidCustomer: Number(c.paid_kh),
      paidInsurer: Number(c.paid_bh),
      totalWithTax: Number(c.total),
      issuedDate: c.issued,
      completedDate: c.completed,
      customerName: c.customer_name,
      insurerName: c.insurer_name,
    });
    if (plan.skip !== null) {
      (skipped[plan.skip] ??= []).push(c);
      continue;
    }
    targets.push({ source: c, rows: plan.rows });
    if (plan.dateFromIssue) fromIssue.push(c.case_code);

    // Số V1 sẽ ghi lại khi tính lại cấn trừ phải trùng số đang lưu, nếu không thì chèn xong sẽ lệch.
    const net = resolveStoredNetPayable({
      rawData: c.raw_data,
      tienCoThue: c.tien_co_thue,
    });
    if (
      differs(c.tien_co_thue, net) ||
      differs(c.tien_da_thanh_toan, paid) ||
      differs(c.tien_con_phai_thanh_toan, Math.max(0, net - paid)) ||
      differs(c.v2_paid, paid)
    ) {
      drift.push(c.case_code);
    }
  }

  const rows = targets.flatMap((t) => t.rows);
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  console.log(
    `\n== Sẽ tạo: ${targets.length} phiếu, ${rows.length} dòng, ${fmt(total)}`,
  );
  for (const payer of ['KH', 'BH']) {
    const part = rows.filter((r) => r.payerType === payer);
    console.log(
      `   ${payer}: ${part.length} dòng, ${fmt(part.reduce((s, r) => s + r.amount, 0))}`,
    );
  }
  const byMonth = new Map<string, number>();
  for (const r of rows) {
    const month = r.transDate.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + r.amount);
  }
  console.log('   Theo tháng của ngày cấn trừ:');
  for (const [month, amount] of [...byMonth].sort()) {
    console.log(`     ${month}: ${fmt(amount)}`);
  }
  console.log(
    `   Lấy ngày phát sinh (thiếu ngày hoàn thành): ${fromIssue.join(', ') || 'không'}`,
  );
  const notDone = targets.filter((t) => t.source.status !== 'COMPLETED');
  console.log(
    `   Phiếu chưa hoàn thành: ${notDone.map((t) => `${t.source.case_code} [${t.source.status}] ${fmt(Number(t.source.paid))}`).join(', ') || 'không'}`,
  );
  const open = targets.filter(
    (t) => Number(t.source.total) - Number(t.source.paid) > 1,
  );
  console.log(
    `   Còn nợ sau cấn trừ: ${open.length} phiếu, ${fmt(open.reduce((s, t) => s + Number(t.source.total) - Number(t.source.paid), 0))}`,
  );
  console.log(
    `   Số đang lưu bị đổi sau khi chèn: ${drift.length} ${drift.slice(0, 10).join(', ')}`,
  );

  console.log('\n== Bỏ qua');
  for (const [reason, list] of Object.entries(skipped)) {
    console.log(`   ${reason}: ${list.length}`);
  }
  const short = (skipped.HAS_RECEIPT ?? []).filter(
    (c) => Number(c.paid) - Number(c.receipt_total) > 1,
  );
  console.log(
    `\n== Đã có cấn trừ nhưng KGara ghi thu nhiều hơn ERP (không đụng): ${short.length} phiếu, chênh ${fmt(short.reduce((s, c) => s + Number(c.paid) - Number(c.receipt_total), 0))}`,
  );
  for (const c of short) {
    console.log(
      `   ${c.case_code} phát sinh ${c.issued}: KGara ${fmt(Number(c.paid))}, ERP ${fmt(Number(c.receipt_total))}, tổng phiếu ${fmt(Number(c.total))}`,
    );
  }

  if (!write) return;

  const expectCases = Number(argValue(argv, 'expect-cases'));
  const expectTotal = Number(argValue(argv, 'expect-total'));
  if (targets.length !== expectCases || Math.abs(total - expectTotal) > 1) {
    throw new ScriptEnvError(
      'Số phiếu hoặc tổng tiền khác --expect-cases/--expect-total. Không ghi.',
    );
  }
  if (drift.length > 0) {
    throw new ScriptEnvError('Có phiếu sẽ bị đổi số đang lưu. Không ghi.');
  }

  const dir = path.resolve(process.cwd(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const record = path.join(dir, `legacy-opening-receipts-${fileStamp()}.json`);
  const insertedIds: string[] = [];
  for (const row of rows) {
    const result = await client.query(INSERT_RECEIPT, [
      row.caseId,
      row.settlementType,
      row.sourceChannel,
      row.paymentMethod,
      row.payerType,
      row.category,
      row.amount,
      row.transDate,
      row.partnerName,
      row.note,
    ]);
    insertedIds.push(result.rows[0].id);
  }
  // Ghi file hoàn tác trước khi COMMIT: xóa đúng các id này là trở về như cũ.
  fs.writeFileSync(record, JSON.stringify({ insertedIds, rows }, null, 2));
  console.log(`Đã chèn ${insertedIds.length} dòng. Danh sách id: ${record}`);
}

const fileStamp = () => new Date().toISOString().replace(/[:.]/g, '-');

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});

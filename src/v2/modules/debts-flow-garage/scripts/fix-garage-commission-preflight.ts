/**
 * fix-garage-commission-preflight.ts — bước `preflight` (chỉ đọc, luôn dry-run).
 *
 * In tên DB, migration cần có, lượt đồng bộ KGara đang chạy, phiếu TK 1543 lệch, phiếu chưa lưu HH chung,
 * phiếu chi theo nội dung 6.1/6.2/6.3/12, khoản ghi nhận và dòng nợ hoa hồng hiện có, và bảng phân loại
 * của bước `split` (khi bảng `commission_settlements_garage` đã có). Có điều chặn thì thoát mã 3.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-preflight.ts .env.greenway-staging
 */
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  evaluatePreflight,
  REQUIRED_MIGRATIONS,
} from '../helpers/fix-garage-commission.preflight';
import {
  classifyLegacyCommissionCase,
  summarizeSplit,
} from '../helpers/legacy-commission-split.plan';
import {
  LEGACY_SPLIT_CASES_SQL,
  toLegacySplitCase,
} from '../helpers/legacy-commission-split.source';
import { runCommissionFixStep } from './fix-garage-commission.session';

const COMMISSION_CONTENTS = [
  '6.1. HH môi giới',
  '6.2. HH giám định viên',
  '6.3. HH chung',
  '12. Chi ngoài phiếu dịch vụ',
];

const fmt = (n: number) =>
  Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

const count = async (
  client: { query: (q: string, p?: unknown[]) => Promise<{ rows: any[] }> },
  sql: string,
  params: unknown[] = [],
): Promise<number> => Number((await client.query(sql, params)).rows[0].n);

const GENERAL_NOT_BACKFILLED_SQL = `
SELECT COUNT(*) AS n FROM cases_garage c JOIN kgara_cases k ON k.id = c.id
WHERE c.status = 'COMPLETED' AND c.is_deleted = false
  AND COALESCE(c.kgara_commission_amount, 0) <> CASE WHEN (k.raw_data ->> 'TienFeedback') ~ '^[0-9]+(\\.[0-9]+)?$'
    THEN (k.raw_data ->> 'TienFeedback')::numeric ELSE 0 END`;

let exitCode = 0;

void runCommissionFixStep(
  'preflight',
  async ({ client }) => {
    const appliedMigrations = (
      await client.query('SELECT name FROM migrations')
    ).rows.map((r: { name: string }) => r.name);
    /** Thiếu migration thì bỏ các truy vấn cần cột, bảng mới; điều chặn vẫn được báo ở cuối. */
    const migrated = REQUIRED_MIGRATIONS.every((m) =>
      appliedMigrations.includes(m),
    );

    const lastSync = (
      await client.query(
        `SELECT request_started_at, request_ended_at, status FROM kgara_sync_runs ORDER BY request_started_at DESC LIMIT 1`,
      )
    ).rows[0];
    const facts = {
      appliedMigrations,
      runningSyncs: await count(
        client,
        `SELECT COUNT(*) AS n FROM kgara_sync_runs WHERE request_ended_at IS NULL AND request_started_at > now() - interval '2 hours'`,
      ),
      ledgerMismatchCases: await count(
        client,
        `SELECT COUNT(*) AS n FROM cases_garage WHERE is_deleted = false AND data_warnings ? 'COMMISSION_LEDGER_MISMATCH'`,
      ),
      generalNotBackfilled: migrated
        ? await count(client, GENERAL_NOT_BACKFILLED_SQL)
        : 0,
      pendingCommissionVouchers: await count(
        client,
        `SELECT COUNT(*) AS n FROM kgara_cashflow_vouchers WHERE voucher_type = 'PAYMENT' AND payment_status <> 'PAID' AND payment_content = ANY($1)`,
        [COMMISSION_CONTENTS.slice(0, 3)],
      ),
    };

    console.log(
      `Lượt đồng bộ KGara gần nhất: ${lastSync ? `${lastSync.request_started_at?.toISOString?.() ?? lastSync.request_started_at} (${lastSync.status ?? 'chưa xong'})` : 'không có'}`,
    );
    console.log(
      `Phiếu có cảnh báo COMMISSION_DUPLICATE: ${await count(client, `SELECT COUNT(*) AS n FROM cases_garage WHERE is_deleted = false AND data_warnings ? 'COMMISSION_DUPLICATE'`)}`,
    );
    console.log('\nPhiếu chi theo nội dung:');
    console.table(
      (
        await client.query(
          `SELECT payment_content AS "Nội dung", payment_status AS "Trạng thái", COUNT(*)::int AS "Số phiếu", SUM(amount) AS "Tổng"
         FROM kgara_cashflow_vouchers WHERE voucher_type = 'PAYMENT' AND payment_content = ANY($1)
         GROUP BY 1, 2 ORDER BY 1, 2`,
          [COMMISSION_CONTENTS],
        )
      ).rows.map((r) => ({ ...r, Tổng: fmt(r['Tổng']) })),
    );
    console.log(
      `Dòng nợ hoa hồng trên sổ: ${await count(client, `SELECT COUNT(*) AS n FROM debts_garage WHERE party_type LIKE 'COMMISSION\\_%' AND is_deleted = false AND status <> 'VOID'`)}`,
    );

    if (migrated) {
      console.log('\nKhoản ghi nhận hoa hồng hiện có:');
      console.table(
        (
          await client.query(
            `SELECT source AS "Nguồn", method AS "Cách", commission_type AS "Loại", COUNT(*)::int AS "Số khoản", SUM(amount) AS "Tổng", COUNT(DISTINCT batch_id)::int AS "Batch"
           FROM commission_settlements_garage WHERE is_deleted = false GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
          )
        ).rows.map((r) => ({ ...r, Tổng: fmt(r['Tổng']) })),
      );
      const decisions = (await client.query(LEGACY_SPLIT_CASES_SQL)).rows
        .map(toLegacySplitCase)
        .flatMap((c) => classifyLegacyCommissionCase(c, BASELINE));
      console.log(`\nPhân loại hoa hồng theo đơn (mốc ${BASELINE}):`);
      console.table(
        summarizeSplit(decisions).map((r) => ({
          'Trạng thái': r.status,
          Loại: r.type,
          'Số vụ': r.cases,
          'Số tiền': fmt(r.amount),
        })),
      );
    }

    const result = evaluatePreflight(facts);
    console.log('\nLưu ý:');
    (result.notes.length ? result.notes : ['(không)']).forEach((n) =>
      console.log(`  - ${n}`),
    );
    console.log('Chặn:');
    (result.blockers.length ? result.blockers : ['(không)']).forEach((b) =>
      console.log(`  - ${b}`),
    );
    if (result.blockers.length) exitCode = 3;
  },
  { readOnly: true },
).then(() => {
  if (exitCode) process.exit(exitCode);
});

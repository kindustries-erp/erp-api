/**
 * unify-business-partners.ts
 *
 * Đưa dữ liệu cũ về danh mục đối tác dùng chung (`business_partners_management`):
 *  1. Khách Garage (`garage_customers`) nối về danh mục gốc: trùng MST thì nối, còn lại tạo đối tác giữ mã khách.
 *     Khóa phân hệ là tài khoản + mã KGara gốc, để phiếu cũ tra ra đúng khách (`garage-customer-link.sql.ts`).
 *  2. Khách trên phiếu dịch vụ (tài khoản KGara + mã) và nhà cung cấp trong sổ công nợ Garage thành đối tác
 *     có dòng phân hệ Garage. Không sửa phiếu, không sửa mã khách.
 *  3. MST trên hóa đơn chưa có đối tác thì tạo đối tác (`create-invoice-partners.ts`).
 *  4. Bút toán cũ nhận đối tượng của chứng từ nguồn; dòng 131/331 ghi theo.
 * Không tự liên kết các đối tác trùng tên: việc đó do người dùng duyệt trên màn hình Đối tác.
 * Khách Garage trùng mã phiếu MAIN mà khác tên thì không tự ghép; xem danh sách bằng --review=<file.csv>.
 * Chạy lại an toàn: bước nào cũng bỏ qua dòng đã xử lý.
 * Cần migration CreateBusinessPartnerScopesLinks20261224140000 và AddJournalEntryPartner20261224141000.
 *
 * Env: <.env.xxx> (tham số vị trí) | --env=<file> | --target=<tenant>-<stage> | ENV_FILE | .env
 * Mặc định là DRY-RUN (chạy trong transaction rồi ROLLBACK). Ghi DB cần --apply --confirm=<tên DB>.
 *
 * Chạy (trong thư mục erp-api):
 *   bun src/v2/modules/business-partners-management/scripts/unify-business-partners.ts .env
 *   bun src/v2/modules/business-partners-management/scripts/unify-business-partners.ts .env --apply --confirm=<tên DB>
 */
import * as fs from 'fs';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
  type WriteGuard,
} from '../../../../common/scripts/load-script-env';
import { withPgSession } from '../../../../common/scripts/script-db';
import { GARAGE_CUSTOMERS_TO_REVIEW_SQL } from '../../customers-garage/helpers/garage-customer-link.sql';
import { createInvoicePartners } from './create-invoice-partners';
import {
  JOURNAL_STEPS,
  PARTNER_STEPS,
  type UnifyStep,
} from './unify-business-partners.sql';

const argOf = (argv: string[], name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

interface ReviewRow {
  code: string;
  customer_name: string;
  case_names: string | null;
}

const csvCell = (v: string | null) => `"${(v ?? '').replace(/"/g, '""')}"`;
function writeReviewCsv(file: string, rows: ReviewRow[]) {
  const lines = [
    'Mã khách,Tên khách Garage,Tên trên phiếu cùng mã',
    ...rows.map((r) =>
      [r.code, r.customer_name, r.case_names].map(csvCell).join(','),
    ),
  ];
  fs.writeFileSync(file, '\uFEFF' + lines.join('\n'));
}

async function main() {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  let guard: WriteGuard = getWriteGuard(scriptEnv, argv);
  if (guard.apply && argOf(argv, 'confirm') !== scriptEnv.dbName) {
    guard = {
      apply: true,
      allowed: false,
      message: `Cần thêm --confirm=${scriptEnv.dbName} để ghi.`,
    };
  }
  console.log(describeScriptEnv(scriptEnv, guard));

  const { result, outcome } = await withPgSession(
    scriptEnv,
    guard,
    async (client) => {
      const db = await client.query<{ db: string }>(
        'SELECT current_database() AS db',
      );
      console.log(`current_database(): ${db.rows[0].db}`);
      const counts: Record<string, number> = {};
      const run = async (steps: UnifyStep[]) => {
        for (const step of steps) {
          const res = await client.query(step.sql);
          counts[step.label] = res.rowCount ?? 0;
        }
      };
      await run(PARTNER_STEPS);
      counts['MST trên hóa đơn tạo đối tác'] =
        await createInvoicePartners(client);
      await run(JOURNAL_STEPS);
      const review = await client.query<ReviewRow>(
        GARAGE_CUSTOMERS_TO_REVIEW_SQL,
      );
      const left = await client.query<{ name: string; n: string }>(`
        SELECT 'Dòng 131/331 chưa có đối tượng' AS name, count(*)::text AS n
          FROM journal_entry_lines_finance l
          JOIN journal_entries_finance e ON e.id = l.entry_id AND e.is_deleted = false
          JOIN chart_of_accounts_management a ON a.id = l.account_id
         WHERE e.status IN ('PENDING', 'POSTED') AND l.partner_id IS NULL
           AND (a.account_code LIKE '131%' OR a.account_code LIKE '331%')
        UNION ALL
        SELECT 'Khách Garage chưa nối danh mục gốc', count(*)::text
          FROM garage_customers WHERE is_deleted = false AND business_partner_id IS NULL`);
      return { counts, left: left.rows, review: review.rows };
    },
  );

  console.table(result.counts);
  for (const row of result.left) console.log(`${row.name}: ${row.n}`);
  console.log(`Khách trùng mã khác tên, cần xem tay: ${result.review.length}`);
  const reviewFile = argOf(argv, 'review');
  if (reviewFile) {
    writeReviewCsv(reviewFile, result.review);
    console.log(`Đã xuất danh sách xem tay: ${reviewFile}`);
  }
  console.log(
    outcome === 'COMMITTED'
      ? 'ĐÃ GHI (COMMIT).'
      : 'DRY-RUN: đã ROLLBACK, DB không đổi.',
  );
}

main().catch((err: unknown) => {
  if (err instanceof ScriptEnvError) console.error(err.message);
  else console.error(err);
  process.exit(1);
});

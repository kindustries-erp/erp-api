/**
 * CHỈ ĐỌC. Đối soát phiếu dịch vụ, hóa đơn, thu chi, sao kê garage V1 và V2 của một tháng (theo ngày hoàn thành),
 * xuất trang HTML mỗi phiếu một thẻ (`index.html`), trang bảng tính nhiều sheet như file Excel (`excel.html`)
 * và trang bảng để tải CSV (`bang.html`). Quy trình: `.agents/skills/erp-garage-debt-reconciliation/SKILL.md`.
 *
 * Dùng: TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *   scripts/reconcile-garage-debts.ts .env.greenway-production --month=2026-07 [--out=<thư mục>]
 * Thêm `--ket-qua` để đọc kết quả người dùng đã chốt trên trang (`ket-qua.json`), không dựng lại trang.
 * Có `nhan-dinh.json` cạnh trang thì thẻ hiện nhận định đó thay lý do chấm tự động.
 * Mặc định ghi vào `../erp-web/e2e/.artifacts/doi-soat-garage-<db>-<tháng>/` (không commit).
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import {
  describeScriptEnv,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import { buildReport } from './garage-debt-reconciliation/build';
import { renderCardPage } from './garage-debt-reconciliation/card-page';
import { renderExcelPage } from './garage-debt-reconciliation/excel-page';
import { renderPage } from './garage-debt-reconciliation/page';
import { loadWork } from './garage-debt-reconciliation/work';
import { describeReview } from './garage-debt-reconciliation/review';
import {
  CASES_SQL,
  DEBTS_SQL,
  FREE_LINES_SQL,
  INVOICES_SQL,
  VOUCHERS_SQL,
} from './garage-debt-reconciliation/queries';

const WEB = path.resolve(__dirname, '../../erp-web');

/** Link web dev theo IP Tailscale; kiểm tên trang vì sai đường dẫn vẫn trả trang chủ với mã 200. */
async function shareLink(name: string, title: string): Promise<string> {
  try {
    const port = /^PORT=(\d+)/m.exec(
      fs.readFileSync(path.join(WEB, '.env'), 'utf8'),
    )?.[1];
    const ip = execFileSync('tailscale', ['ip', '-4'], { encoding: 'utf8' })
      .trim()
      .split('\n')[0];
    const url = `http://${ip}:${port}/e2e/.artifacts/${name}/index.html`;
    const html = await (await fetch(url)).text();
    return html.includes(`<title>${title}</title>`)
      ? `Link: ${url}`
      : `Link chưa trả đúng trang, kiểm web dev: ${url}`;
  } catch (error) {
    return `Chưa kiểm được link: ${(error as Error).message}`;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const month = argv.find((a) => a.startsWith('--month='))?.slice(8) ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new ScriptEnvError('Thiếu --month=YYYY-MM.');
  }
  if (argv.includes('--apply')) {
    throw new ScriptEnvError('Script chỉ đọc, không nhận --apply.');
  }
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
  console.log(describeScriptEnv(env));

  const client = new Client({
    connectionString: env.databaseUrl,
    ssl: env.ssl,
    options: '-c default_transaction_read_only=on -c statement_timeout=60000',
  });
  await client.connect();
  try {
    // Một ảnh chụp dữ liệu cho mọi câu đọc
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const rows = async (sql: string, args: unknown[] = []) =>
      (await client.query(sql, args)).rows;
    const [info] = await rows(
      `SELECT current_database() AS db, (SELECT to_char(max(trans_date), 'YYYY-MM-DD')
         FROM cashflow_vouchers_management WHERE source_type = 'BANK' AND NOT is_deleted) AS "to"`,
    );
    const from = [`${month}-01`];
    const cases = await rows(CASES_SQL, from);
    const raw = {
      cases,
      invoices: await rows(INVOICES_SQL, from),
      vouchers: await rows(VOUCHERS_SQL, from),
      freeLines: await rows(FREE_LINES_SQL, from),
      debts: await rows(DEBTS_SQL, from),
    };
    const report = buildReport(raw, await loadWork(cases, month, rows));
    const name = `doi-soat-garage-${info.db}-${month}`;
    const custom = argv.find((a) => a.startsWith('--out='))?.slice(6);
    const out = custom ?? path.join(WEB, 'e2e/.artifacts', name);
    if (argv.includes('--ket-qua')) {
      const file = path.join(out, 'ket-qua.json');
      if (!fs.existsSync(file)) {
        console.log(`Chưa có kết quả nào: ${file}`);
        return;
      }
      const review = JSON.parse(fs.readFileSync(file, 'utf8'));
      console.log(describeReview(report, review.rows).join('\n'));
      return;
    }
    const meta = {
      month,
      db: info.db,
      at: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      statementTo: info.to ?? '',
    };
    fs.mkdirSync(out, { recursive: true });
    const verdicts = path.join(out, 'nhan-dinh.json');
    const notes = fs.existsSync(verdicts)
      ? JSON.parse(fs.readFileSync(verdicts, 'utf8'))
      : {};
    const html = renderCardPage(report, { ...meta, notes });
    fs.writeFileSync(
      path.join(out, 'excel.html'),
      renderExcelPage(report, { ...meta, notes }),
    );
    fs.writeFileSync(path.join(out, 'bang.html'), renderPage(report, meta));
    fs.writeFileSync(path.join(out, 'index.html'), html);
    console.log(JSON.stringify(report.totals, null, 2));
    console.log(`File: ${path.join(out, 'index.html')}`);
    if (!custom) {
      const title = /<title>(.*?)<\/title>/.exec(html)![1];
      console.log(await shareLink(name, title));
    }
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

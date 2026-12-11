/**
 * check-garage-bank-link-invariants.ts — CHỈ ĐỌC (KINDU-4109).
 *
 * Kiểm bất biến sao kê ↔ phiếu thu chi garage, chạy sau mỗi lần dọn/gắn sao kê:
 * - `OVERLINK n`: số dòng sao kê có tổng phiếu garage còn hiệu lực lớn hơn số tiền của dòng.
 * - `ON_CANCELLED_CASE m`: số phiếu PAID nằm trên phiếu dịch vụ đã hủy.
 * Chạy trong transaction READ ONLY rồi ROLLBACK. Exit code 1 khi n + m > 0; 2 khi lỗi chạy.
 *
 * Env tường minh (load-script-env.ts), ví dụ:
 *   bunx ts-node -r tsconfig-paths/register src/v2/modules/debts-flow-garage/scripts/check-garage-bank-link-invariants.ts --target=greenway-production
 */

import type { DataSource } from 'typeorm';
import { resolveScriptEnv } from '../../../../common/scripts/load-script-env';
import {
  buildInvariantReport,
  ON_CANCELLED_CASE_SQL,
  OVERLINK_SQL,
  type OnCancelledCaseRow,
  type OverlinkRow,
} from '../helpers/garage-bank-link-invariants.sql';

const argv = process.argv.slice(2);
const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

async function main(): Promise<number> {
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new Error(
      'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
    );
  }
  console.log(`ENV : ${scriptEnv.envSource}`);
  console.log(
    `DB  : ${scriptEnv.dbLabel}${scriptEnv.isProduction ? ' [PRODUCTION]' : ''}`,
  );
  console.log('MODE: READ ONLY');

  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  try {
    await qr.query('BEGIN TRANSACTION READ ONLY');
    const [{ current_database: db }] = await qr.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);
    const overlinkRows = (await qr.query(OVERLINK_SQL)) as OverlinkRow[];
    const onCancelledRows = (await qr.query(
      ON_CANCELLED_CASE_SQL,
    )) as OnCancelledCaseRow[];
    const report = buildInvariantReport(overlinkRows, onCancelledRows);

    if (report.overlink.length) {
      console.log('\n=== Dòng sao kê bị gắn vượt tiền ===');
      console.table(
        report.overlink.map((r) => ({
          'Dòng sao kê': r.bank_id,
          Loại: r.voucher_type,
          'Số tiền dòng': fmt(Number(r.bank_amount)),
          'Tổng phiếu gắn': fmt(Number(r.linked_amount)),
          Dư: fmt(r.surplus),
          Phiếu: r.voucher_codes,
        })),
      );
    }
    if (report.onCancelledCase.length) {
      console.log('\n=== Phiếu PAID trên phiếu dịch vụ đã hủy ===');
      console.table(
        report.onCancelledCase.map((r) => ({
          Phiếu: r.voucher_code,
          Loại: r.voucher_type,
          'Số tiền': fmt(Number(r.amount)),
          'Phiếu dịch vụ': r.case_code,
        })),
      );
    }
    console.log(`\nOVERLINK ${report.overlink.length}`);
    console.log(`ON_CANCELLED_CASE ${report.onCancelledCase.length}`);
    return report.ok ? 0 : 1;
  } finally {
    await qr.query('ROLLBACK').catch(() => undefined);
    await qr.release();
    await ds.destroy();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error('[FAILED]', e instanceof Error ? e.message : e);
    process.exit(2);
  });

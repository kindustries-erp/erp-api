/**
 * import-garage-customers.ts
 *
 * Import khách garage từ file đối tác KGara (`Khach hang - NCC`, định dạng .xlsx) vào `garage_customers`.
 * Giữ mã KH của file, loại khách theo "Tên nhóm" (xem `customerTypeOf`). SĐT trống/sai định dạng vẫn thêm
 * với `phone = null` (SĐT gốc lưu ở `extra_data.rawPhone`). Bỏ qua dòng trùng mã/SĐT/MST (trong file hoặc với
 * khách chưa xóa). Chạy lại an toàn: dòng đã import bị bỏ vì trùng mã.
 * Nhập xong nối luôn về danh mục đối tác gốc, trong cùng transaction.
 * Cần migration AllowGarageCustomersNullPhone20261218120000 và CreateBusinessPartnerScopesLinks20261224140000.
 * File .xls cũ: mở bằng Excel rồi "Save As" .xlsx.
 *
 * Env: <.env.xxx> (tham số vị trí) | --env=<file> | --target=<tenant>-<stage> | ENV_FILE | .env
 * Mặc định là DRY-RUN (chạy trong transaction rồi ROLLBACK). Ghi DB cần --apply --confirm=<tên DB>.
 * --skipped=<file.csv>: xuất danh sách dòng bị bỏ qua.
 *
 * Chạy (trong thư mục erp-api):
 *   bun src/v2/modules/customers-garage/scripts/import-garage-customers.ts .env.greenway-staging --file="<đường dẫn>.xlsx"
 *   bun src/v2/modules/customers-garage/scripts/import-garage-customers.ts .env.greenway-staging --file="<đường dẫn>.xlsx" --apply --confirm=<tên DB>
 */
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
  type WriteGuard,
} from '../../../../common/scripts/load-script-env';
import { withPgSession } from '../../../../common/scripts/script-db';
import { LINK_GARAGE_CUSTOMER_STEPS } from '../helpers/garage-customer-link.sql';
import {
  type ExistingCustomerKeys,
  KGARA_PARTNER_COLUMNS,
  type KgaraPartnerRow,
  planGarageCustomerImport,
  type SkippedRow,
} from './import-garage-customers.plan';

const argOf = (argv: string[], name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function readPartnerRows(file: string): Promise<KgaraPartnerRow[]> {
  if (!/\.xlsx$/i.test(file))
    throw new ScriptEnvError(
      'Chỉ đọc .xlsx. Mở file .xls bằng Excel rồi "Save As" .xlsx.',
    );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const sheet = wb.worksheets[0];
  const fields = new Map<number, keyof KgaraPartnerRow>();
  sheet.getRow(1).eachCell((cell, col) => {
    const field = KGARA_PARTNER_COLUMNS[cell.text.trim()];
    if (field) fields.set(col, field);
  });
  for (const required of ['code', 'name', 'phone'] as const)
    if (![...fields.values()].includes(required))
      throw new ScriptEnvError(`File thiếu cột cho "${required}".`);

  const rows: KgaraPartnerRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const excelRow = sheet.getRow(r);
    const row = {
      code: '',
      name: '',
      phone: '',
      address: '',
      group: '',
      email: '',
      identityNumber: '',
      taxCode: '',
    } as KgaraPartnerRow;
    for (const [col, field] of fields)
      row[field] = excelRow.getCell(col).text ?? '';
    if (Object.values(row).some((v) => v.trim())) rows.push(row);
  }
  return rows;
}

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
function writeSkippedCsv(file: string, skipped: SkippedRow[]) {
  const lines = [
    'Mã KH,Tên khách hàng,Điện thoại,Lý do',
    ...skipped.map((s) =>
      [s.code, s.name, s.phone, s.reason].map(csvCell).join(','),
    ),
  ];
  fs.writeFileSync(file, '﻿' + lines.join('\n'));
}

async function main() {
  const argv = process.argv.slice(2);
  const file = argOf(argv, 'file');
  if (!file) throw new ScriptEnvError('Thiếu --file=<đường dẫn .xlsx>.');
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

  const rows = await readPartnerRows(file);
  const { result: plan, outcome } = await withPgSession(
    scriptEnv,
    guard,
    async (client) => {
      const db = await client.query<{ db: string }>(
        'SELECT current_database() AS db',
      );
      console.log(`current_database(): ${db.rows[0].db}`);
      const current = await client.query<{
        code: string;
        phone: string | null;
        tax_code: string | null;
      }>(
        `SELECT code, phone, tax_code FROM garage_customers WHERE is_deleted = false`,
      );
      const existing: ExistingCustomerKeys = {
        codes: new Set(current.rows.map((r) => r.code)),
        phones: new Set(
          current.rows.map((r) => r.phone).filter((p): p is string => !!p),
        ),
        taxCodes: new Set(
          current.rows.map((r) => r.tax_code).filter((t): t is string => !!t),
        ),
      };
      const planned = planGarageCustomerImport(rows, existing);
      for (const c of planned.inserts) {
        await client.query(
          `INSERT INTO garage_customers
             (code, name, name_search, phone, email, address, customer_type, identity_number, tax_code, extra_data)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
          [
            c.code,
            c.name,
            c.nameSearch,
            c.phone,
            c.email,
            c.address,
            c.customerType,
            c.identityNumber,
            c.taxCode,
            JSON.stringify(c.extraData),
          ],
        );
      }
      // Khách vừa nhập (và khách cũ chưa nối) phải có ở danh mục đối tác gốc.
      for (const step of LINK_GARAGE_CUSTOMER_STEPS) {
        const res = await client.query(step.sql);
        console.log(`${step.label}: ${res.rowCount ?? 0}`);
      }
      return planned;
    },
  );

  const byType: Record<string, number> = {};
  for (const c of plan.inserts)
    byType[c.customerType] = (byType[c.customerType] ?? 0) + 1;
  const byReason: Record<string, number> = {};
  for (const s of plan.skipped)
    byReason[s.reason] = (byReason[s.reason] ?? 0) + 1;
  console.log(`Dòng trong file: ${rows.length}`);
  console.log(
    `Thêm mới: ${plan.inserts.length} (không có SĐT hợp lệ: ${plan.withoutPhone})`,
  );
  console.table(byType);
  console.log(`Bỏ qua: ${plan.skipped.length}`);
  console.table(byReason);
  for (const w of plan.warnings) console.log(`Cảnh báo: ${w}`);
  const skippedFile = argOf(argv, 'skipped');
  if (skippedFile) {
    writeSkippedCsv(skippedFile, plan.skipped);
    console.log(`Đã xuất danh sách bỏ qua: ${skippedFile}`);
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

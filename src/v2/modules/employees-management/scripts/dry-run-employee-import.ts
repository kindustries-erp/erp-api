/**
 * dry-run-employee-import.ts
 *
 * Kiểm tra một file Excel/CSV nhân viên bằng đúng luồng import của API (`EmployeeImportService.preview`),
 * KHÔNG ghi DB (không có `--apply`; muốn ghi thì dùng màn hình hoặc `POST /api/v2/employees/import`).
 * In tổng số dòng, số tạo mới/cập nhật, lỗi chặn và cảnh báo gom theo cột. Không in CCCD.
 *
 * Env tường minh (load-script-env.ts), ví dụ:
 *   bun src/v2/modules/employees-management/scripts/dry-run-employee-import.ts .env "<đường dẫn file.xlsx>"
 *   bun src/v2/modules/employees-management/scripts/dry-run-employee-import.ts --target=greenway-staging "<file>"
 */

import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';

import {
  describeScriptEnv,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { BranchManagement } from '../../branches-management/entities/branch-management.entity';
import { BranchManagementExternalLink } from '../../branches-management/entities/branch-management-external-link.entity';
import { EmployeeManagement } from '../entities/employee-management.entity';
import { EmployeeImportService } from '../import/employee-import.service';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const filePath = argv.find(
    (a) => !a.startsWith('-') && !path.basename(a).startsWith('.env'),
  );
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Thiếu đường dẫn file import hợp lệ (tham số vị trí)');
  }
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new Error('Chỉ định env tường minh (.env.xxx | --env= | --target=)');
  }
  console.log(describeScriptEnv(scriptEnv));

  const ds = new DataSource({
    type: 'postgres',
    url: scriptEnv.databaseUrl,
    ssl: scriptEnv.ssl,
    extra: scriptEnv.ssl ? { ssl: scriptEnv.ssl } : {},
    entities: [
      EmployeeManagement,
      BranchManagement,
      BranchManagementExternalLink,
    ],
  });
  await ds.initialize();
  try {
    const [{ db }] = await ds.query<{ db: string }[]>(
      'SELECT current_database() AS db',
    );
    console.log(`DB thực tế: ${db} (chỉ đọc)`);
    const service = new EmployeeImportService(ds);
    const preview = await service.preview(
      {
        buffer: fs.readFileSync(filePath),
        originalname: path.basename(filePath),
      },
      {},
    );
    console.log(
      `Dòng: ${preview.totalRows} | hợp lệ: ${preview.validCount} | lỗi: ${preview.errorCount} | cảnh báo: ${preview.warningCount}`,
    );
    console.log(`Summary: ${JSON.stringify(preview.summary ?? {})}`);
    const noNationalId = preview.rows.filter((r) => !r.data.nationalId);
    const noted = noNationalId.filter((r) => r.invalid?.nationalId).length;
    console.log(
      `Vẫn tạo nhưng không có CCCD: ${noNationalId.length} (ô ghi chú/sai: ${noted}, ô trống: ${noNationalId.length - noted})`,
    );
    const byColumn = new Map<string, number>();
    for (const w of preview.warnings) {
      const key = `${w.column ?? '-'} / ${w.code}`;
      byColumn.set(key, (byColumn.get(key) ?? 0) + 1);
    }
    console.log('Cảnh báo theo cột:');
    for (const [key, count] of byColumn) console.log(`  ${key}: ${count}`);
    console.log('Lỗi chặn:');
    for (const e of preview.errors) console.log(`  ${e.message} [${e.code}]`);
  } finally {
    await ds.destroy();
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exit(1);
});

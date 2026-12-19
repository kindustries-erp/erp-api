import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';

import { assertValidExtraData } from '@/v2/core/platform/base/helpers/extra-data.util';
import {
  AbstractXlsxImportService,
  ImportParsedRow,
  ImportRowError,
} from '@/v2/core/engines/xlsx';

import { EmployeeManagement } from '../entities/employee-management.entity';
import {
  EMPLOYEE_CODE_LOCK_KEY,
  nextEmployeeCode,
} from '../helpers/employee-code.helper';
import { getEmployeeCatalog } from '../helpers/employee-org.catalog';
import { fillEmptyEmployeeFields } from './employee-import.fill';
import { BranchCodeMap, planEmployeeRow } from './employee-import.mapper';
import {
  ExistingEmployeeRef,
  matchExistingEmployees,
} from './employee-import.matcher';
import { buildBankLookup, ImportBankRow } from './employee-import.bank';
import {
  EMPLOYEE_IMPORT_SCHEMA,
  EmployeeImportRow,
} from './employee-import.schema';

export interface EmployeeImportCtx {
  /** Mốc thời gian kiểm tra ngày sinh không ở tương lai (mặc định lúc chạy). */
  now?: Date;
}

export interface EmployeeImportResult {
  created: number;
  /** Nhân viên đã có được điền thêm ô trống */
  updated: number;
  /** Nhân viên đã có, không có ô trống nào để điền */
  unchanged: number;
}

const PG_UNIQUE_VIOLATION = '23505';
const PG_FK_VIOLATION = '23503';
const SAVE_CHUNK = 100;

interface BranchRow {
  id: string;
  code: string;
  name: string;
}

/**
 * Import nhân viên từ Excel/CSV trên lõi `xlsx-core`.
 * Dòng mới luôn sinh mã `NV-xxx` (bỏ qua mã trong file); dòng khớp nhân viên đã có (CCCD, rồi mã) chỉ điền ô đang trống,
 * không ghi đè giá trị trong DB (`fillEmptyEmployeeFields`).
 */
@Injectable()
export class EmployeeImportService extends AbstractXlsxImportService<
  EmployeeImportRow,
  EmployeeImportCtx,
  EmployeeImportResult
> {
  protected readonly schema = EMPLOYEE_IMPORT_SCHEMA;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  protected async validateBusiness(
    rows: ImportParsedRow<EmployeeImportRow>[],
    ctx: EmployeeImportCtx,
  ): Promise<ImportRowError[]> {
    const manager = this.dataSource.manager;
    const branches = toBranchMap(await this.loadBranches(manager));
    const banks = buildBankLookup(await this.loadBanks(manager));
    const issues = rows.flatMap(
      (r) => planEmployeeRow(r, branches, ctx.now, banks).issues,
    );
    const existing = await this.loadExisting(manager, rows);
    return [...issues, ...matchExistingEmployees(rows, existing).errors];
  }

  protected async summarize(rows: ImportParsedRow<EmployeeImportRow>[]) {
    const existing = await this.loadExisting(this.dataSource.manager, rows);
    const { matches } = matchExistingEmployees(rows, existing);
    const toUpdate = [...matches.values()].filter((m) => m.target).length;
    return { toCreate: rows.length - toUpdate, toUpdate };
  }

  protected commit(
    rows: ImportParsedRow<EmployeeImportRow>[],
    ctx: EmployeeImportCtx,
  ): Promise<EmployeeImportResult> {
    return this.dataSource
      .transaction((manager) => this.writeRows(manager, rows, ctx))
      .catch((error: unknown) => {
        throw translateDbError(error);
      });
  }

  /** File mẫu: header từ schema, thêm sheet tra cứu mã chi nhánh, phòng ban và ngân hàng. */
  async buildEmployeeTemplate(): Promise<Buffer> {
    const branches = await this.loadBranches(this.dataSource.manager);
    const banks = await this.loadBanks(this.dataSource.manager);
    return this.buildTemplate({
      sheetName: 'Nhân viên',
      referenceSheets: [
        {
          name: 'Chi nhánh',
          columns: [
            { header: 'Mã chi nhánh', width: 16 },
            { header: 'Tên chi nhánh', width: 40 },
          ],
          rows: branches.map((b) => [b.code, b.name]),
        },
        {
          name: 'Phòng ban',
          columns: [
            { header: 'Phòng ban', width: 28 },
            { header: 'Mã', width: 18 },
          ],
          rows: getEmployeeCatalog().departments.map((d) => [d.label, d.code]),
        },
        {
          name: 'Ngân hàng',
          columns: [
            { header: 'Mã', width: 12 },
            { header: 'Tên viết tắt', width: 20 },
            { header: 'Tên ngân hàng', width: 50 },
          ],
          rows: banks.map((b) => [b.code, b.short_name, b.name]),
        },
      ],
    });
  }

  private async writeRows(
    manager: EntityManager,
    rows: ImportParsedRow<EmployeeImportRow>[],
    ctx: EmployeeImportCtx,
  ): Promise<EmployeeImportResult> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      EMPLOYEE_CODE_LOCK_KEY,
    ]);
    const repo = manager.getRepository(EmployeeManagement);
    // Đọc lại trong transaction: dữ liệu có thể đã đổi từ lúc xem trước
    const branches = toBranchMap(await this.loadBranches(manager));
    const banks = buildBankLookup(await this.loadBanks(manager));
    const existing = await this.loadExisting(manager, rows);
    const { matches, errors } = matchExistingEmployees(rows, existing);
    const plans = rows.map((r) => ({
      row: r,
      plan: planEmployeeRow(r, branches, ctx.now, banks),
    }));
    const blocking = [
      ...errors,
      ...plans.flatMap((p) =>
        p.plan.issues.filter((i) => i.severity === 'error'),
      ),
    ];
    if (blocking.length) {
      throw new BadRequestException({
        message: `Dữ liệu đã thay đổi, file có ${blocking.length} lỗi, chưa ghi dữ liệu nào`,
        errors: blocking,
      });
    }

    const codes = (
      await repo
        .createQueryBuilder('e')
        .select('e.employeeCode', 'code')
        .getRawMany<{ code: string }>()
    ).map((r) => r.code);
    const targetIds = [...matches.values()].flatMap((m) =>
      m.target ? [m.target.id] : [],
    );
    const targets = targetIds.length
      ? await repo.findBy({ id: In(targetIds) })
      : [];
    const targetById = new Map(targets.map((t) => [t.id, t]));
    const toSave: EmployeeManagement[] = [];
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    for (const { row, plan } of plans) {
      const target = matches.get(row.rowNumber)?.target;
      const entity = target ? targetById.get(target.id) : undefined;
      if (entity) {
        const changed = fillEmptyEmployeeFields(
          entity,
          plan.fields,
          plan.extraData,
          ctx.now,
        );
        if (changed) {
          assertValidExtraData(entity.extraData);
          toSave.push(entity);
          updated++;
        } else {
          unchanged++;
        }
        continue;
      }
      // Nhân viên mới luôn nhận mã hệ thống; cột "Mã nhân viên" trong file chỉ dùng để khớp người đã có
      const employeeCode = nextEmployeeCode(codes);
      codes.push(employeeCode);
      assertValidExtraData(plan.extraData);
      toSave.push(
        repo.create({
          ...plan.fields,
          employeeCode,
          isDeleted: false,
          extraData: plan.extraData,
        }),
      );
      created++;
    }

    if (toSave.length) await repo.save(toSave, { chunk: SAVE_CHUNK });
    this.logger.log(
      `Import nhân viên: tạo ${created}, điền thêm ${updated}, giữ nguyên ${unchanged}`,
    );
    return { created, updated, unchanged };
  }

  /**
   * Chi nhánh đọc bằng SQL thay vì inject repository của module branches-management,
   * để không tạo phụ thuộc chéo module chỉ cho một tra cứu mã.
   */
  /** Ngân hàng đang hoạt động (danh mục banks_management), đọc bằng SQL như chi nhánh. */
  private loadBanks(manager: EntityManager): Promise<ImportBankRow[]> {
    return manager.query(
      `SELECT id, code, short_name, name, aliases FROM banks_management
        WHERE is_deleted = false AND is_active = true ORDER BY code`,
    );
  }

  private loadBranches(manager: EntityManager): Promise<BranchRow[]> {
    return manager.query(
      `SELECT id, code, name FROM branches_management WHERE is_deleted = false ORDER BY code`,
    );
  }

  private async loadExisting(
    manager: EntityManager,
    rows: ImportParsedRow<EmployeeImportRow>[],
  ): Promise<ExistingEmployeeRef[]> {
    const nationalIds = [
      ...new Set(
        rows.flatMap((r) => (r.data.nationalId ? [r.data.nationalId] : [])),
      ),
    ];
    const codes = [
      ...new Set(
        rows.flatMap((r) =>
          r.data.employeeCode ? [r.data.employeeCode.toLowerCase()] : [],
        ),
      ),
    ];
    if (!nationalIds.length && !codes.length) return [];
    const qb = manager
      .getRepository(EmployeeManagement)
      .createQueryBuilder('e')
      .select(['e.id', 'e.employeeCode', 'e.nationalId'])
      .where('e.isDeleted = false')
      .andWhere(
        nationalIds.length && codes.length
          ? '(e.nationalId IN (:...nationalIds) OR LOWER(e.employeeCode) IN (:...codes))'
          : nationalIds.length
            ? 'e.nationalId IN (:...nationalIds)'
            : 'LOWER(e.employeeCode) IN (:...codes)',
        { nationalIds, codes },
      );
    const found = await qb.getMany();
    return found.map((e) => ({
      id: e.id,
      employeeCode: e.employeeCode,
      nationalId: e.nationalId,
    }));
  }
}

function toBranchMap(rows: BranchRow[]): BranchCodeMap {
  return new Map(rows.map((b) => [b.code.trim().toUpperCase(), b.id]));
}

/** Lỗi ràng buộc DB (ghi đồng thời, chi nhánh vừa bị xóa) thành lỗi 4xx; lỗi khác giữ nguyên. */
function translateDbError(error: unknown): unknown {
  const code = (error as { driverError?: { code?: string } }).driverError?.code;
  if (error instanceof QueryFailedError && code === PG_UNIQUE_VIOLATION) {
    return new ConflictException(
      'Mã nhân viên hoặc CCCD đã tồn tại, vui lòng kiểm tra lại file',
    );
  }
  if (error instanceof QueryFailedError && code === PG_FK_VIOLATION) {
    return new BadRequestException('Chi nhánh không tồn tại');
  }
  return error;
}

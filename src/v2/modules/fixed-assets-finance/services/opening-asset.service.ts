import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  AbstractXlsxImportService,
  ImportErrorCode,
  type ImportParsedRow,
  type ImportRowError,
} from '@/v2/core/engines/xlsx';
import { assertBranchExists } from '@/v2/core/platform/branches';
import type { CreateOpeningAssetDto } from '../dto/fixed-asset.dto';
import { monthlyAmountOf } from '../engines/straight-line.engine';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetCategory } from '../entities/fixed-asset-category.entity';
import { FIRST_PERIOD, OPENING_DATE } from '../fixed-assets.constants';
import { nextAssetCodes } from '../helpers/asset-code.helper';
import { recordAssetEvents } from '../helpers/asset-events.helper';
import { assertPeriodOpen, lockBranches } from '../helpers/asset-lock.helper';
import { openingError } from '../helpers/opening-asset.rules';
import {
  OPENING_ASSET_SCHEMA,
  type OpeningAssetRow,
} from '../import/opening-asset.schema';
import {
  FixedAssetCommandService,
  requireCategory,
} from './fixed-asset-command.service';

export interface OpeningImportCtx {
  actorId: string | null;
  /** Chi nhánh đang chọn; file chỉ được chứa chi nhánh này. */
  branchId?: string;
}

const dayOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const COLUMN_OF = {
  assetCode: 'Mã tài sản',
  categoryCode: 'Mã nhóm',
  branchCode: 'Mã chi nhánh',
  openingAccumulated: 'Hao mòn lũy kế',
} as const;

/** Số đầu kỳ của tài sản có trước 01/2027: nhập từng món hoặc bằng Excel. Không sinh bút toán. */
@Injectable()
export class OpeningAssetService extends AbstractXlsxImportService<
  OpeningAssetRow,
  OpeningImportCtx,
  { created: number }
> {
  protected readonly schema = OPENING_ASSET_SCHEMA;

  constructor(
    private readonly dataSource: DataSource,
    private readonly command: FixedAssetCommandService,
  ) {
    super();
  }

  create(
    dto: CreateOpeningAssetDto,
    branchId: string | undefined,
    actorId: string | null,
  ): Promise<string> {
    const target = dto.branchId ?? branchId;
    if (!target) throw new BadRequestException('Hãy chọn chi nhánh');
    return this.dataSource.transaction(async (m) => {
      await assertBranchExists(m, target);
      await lockBranches(m, [target]);
      await assertPeriodOpen(m, target, FIRST_PERIOD);
      const category = await requireCategory(m, dto.categoryId);
      return this.insert(m, dto, category, target, actorId);
    });
  }

  protected async validateBusiness(
    rows: ImportParsedRow<OpeningAssetRow>[],
    ctx: OpeningImportCtx,
  ): Promise<ImportRowError[]> {
    const m = this.dataSource.manager;
    const { categories, branches } = await this.lookups(m);
    const taken = await this.takenCodes(
      m,
      rows.map((r) => r.data.assetCode),
    );
    const closed = await this.closedBranches(m);
    return rows.flatMap(({ rowNumber, data }) => {
      const errors: ImportRowError[] = [];
      const add = (key: keyof typeof COLUMN_OF, message: string) =>
        errors.push({
          row: rowNumber,
          key,
          column: COLUMN_OF[key],
          code: ImportErrorCode.BUSINESS,
          message,
        });
      if (data.assetCode && taken.has(data.assetCode)) {
        add('assetCode', `Mã ${data.assetCode} đã có`);
      }
      if (!categories.has(data.categoryCode)) {
        add('categoryCode', `Không có nhóm ${data.categoryCode} đang dùng`);
      }
      const branchId = branches.get(data.branchCode);
      if (!branchId) {
        add('branchCode', `Không có chi nhánh ${data.branchCode}`);
      } else if (ctx.branchId && branchId !== ctx.branchId) {
        add('branchCode', 'Khác chi nhánh đang chọn');
      } else if (closed.has(branchId)) {
        add('branchCode', 'Chi nhánh đã chốt khấu hao, hãy bỏ chốt trước');
      }
      const wrong = openingError({
        ...data,
        inUseDate: dayOf(data.inUseDate),
      });
      if (wrong) add('openingAccumulated', wrong);
      return errors;
    });
  }

  protected commit(
    rows: ImportParsedRow<OpeningAssetRow>[],
    ctx: OpeningImportCtx,
  ): Promise<{ created: number }> {
    return this.dataSource.transaction(async (m) => {
      const { categories, branches } = await this.lookups(m);
      const branchIds = rows.map((r) => branches.get(r.data.branchCode)!);
      await lockBranches(m, branchIds);
      for (const id of new Set(branchIds)) {
        await assertPeriodOpen(m, id, FIRST_PERIOD);
      }
      for (const [i, { data }] of rows.entries()) {
        const category = categories.get(data.categoryCode)!;
        await this.insert(
          m,
          {
            ...data,
            categoryId: category.id,
            invoiceFlag: data.invoice === 'Có' ? 1 : 0,
            inUseDate: dayOf(data.inUseDate),
          },
          category,
          branchIds[i],
          ctx.actorId,
        );
      }
      return { created: rows.length };
    });
  }

  private async insert(
    m: EntityManager,
    dto: CreateOpeningAssetDto,
    category: FixedAssetCategory,
    branchId: string,
    actorId: string | null,
  ): Promise<string> {
    const inUseDate = dto.inUseDate.slice(0, 10);
    const error = openingError({ ...dto, inUseDate });
    if (error) throw new BadRequestException(error);
    const code = dto.assetCode?.trim().toUpperCase();
    if (code && (await this.takenCodes(m, [code])).size) {
      throw new ConflictException(`Mã tài sản ${code} đã có`);
    }
    const [assetCode] = code
      ? [code]
      : await nextAssetCodes(m, category.assetClass, 1, OPENING_DATE);
    const asset = await m.save(
      m.create(FixedAsset, {
        assetCode,
        name: dto.name.trim(),
        assetClass: category.assetClass,
        categoryId: category.id,
        branchId,
        invoiceFlag: dto.invoiceFlag,
        status: 'IN_USE',
        sourceType: 'OPENING',
        originalCost: dto.originalCost,
        months: dto.months,
        monthlyAmount: monthlyAmountOf(
          dto.originalCost - dto.openingAccumulated,
          dto.months - dto.openingMonths,
        ),
        inUseDate,
        startPeriod: FIRST_PERIOD,
        openingMonths: dto.openingMonths,
        openingAccumulated: dto.openingAccumulated,
        accumulated: dto.openingAccumulated,
        chargedMonths: dto.openingMonths,
        assetAccountId: category.assetAccountId,
        accumulatedAccountId: category.accumulatedAccountId,
        expenseAccountId: dto.expenseAccountId ?? category.expenseAccountId,
        isDeleted: false,
        createdBy: actorId,
        extraData: {},
      }),
    );
    await this.command.applyDetails(m, asset, dto, actorId, true);
    await m.save(asset);
    await recordAssetEvents(m, [
      {
        assetId: asset.id,
        eventType: 'CREATED',
        eventDate: OPENING_DATE,
        actorId,
        note: 'Số đầu kỳ',
      },
    ]);
    return asset.id;
  }

  private async lookups(m: EntityManager) {
    const categories = await m.find(FixedAssetCategory, {
      where: { isDeleted: false, isActive: true },
    });
    const branches: { id: string; code: string }[] = await m.query(
      'SELECT id, upper(code) AS code FROM branches_management WHERE is_deleted = false',
    );
    return {
      categories: new Map(categories.map((c) => [c.code.toUpperCase(), c])),
      branches: new Map(branches.map((b) => [b.code, b.id])),
    };
  }

  private async takenCodes(
    m: EntityManager,
    codes: (string | null)[],
  ): Promise<Set<string>> {
    const wanted = codes.filter((c): c is string => !!c);
    if (!wanted.length) return new Set();
    const rows: { code: string }[] = await m.query(
      `SELECT upper(asset_code) AS code FROM fixed_assets_finance
        WHERE is_deleted = false AND upper(asset_code) = ANY($1)`,
      [wanted],
    );
    return new Set(rows.map((r) => r.code));
  }

  private async closedBranches(m: EntityManager): Promise<Set<string>> {
    const rows: { branch_id: string }[] = await m.query(
      'SELECT DISTINCT branch_id FROM fixed_asset_runs_finance WHERE is_deleted = false',
    );
    return new Set(rows.map((r) => r.branch_id));
  }
}

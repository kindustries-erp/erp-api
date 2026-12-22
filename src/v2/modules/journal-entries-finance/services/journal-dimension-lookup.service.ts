import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager, IsNull, Not } from 'typeorm';
import {
  postingDimensionKey,
  resolveDimensionAccounts,
  toBaseAccounts,
  type PostingDimensionLookup,
  type PostingDimensionResult,
  type PostingLine,
  type PostingWarningCode,
} from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';

interface ChildDimension {
  accountCode: string;
  branchId: string;
  invoiceFlag: number;
}

export interface JournalDimensionLookup extends PostingDimensionLookup {
  /** Chiều của từng tài khoản con đang dùng. */
  dimensionByChild: ReadonlyMap<string, ChildDimension>;
}

const MISSING: PostingWarningCode = 'CHILD_ACCOUNT_MISSING';

/** Thêm hoặc gỡ cảnh báo thiếu tài khoản con, giữ nguyên các cảnh báo khác. */
export function withDimensionWarning(
  warnings: readonly PostingWarningCode[],
  missing: boolean,
): PostingWarningCode[] {
  const rest = warnings.filter((w) => w !== MISSING);
  return missing ? [...rest, MISSING] : rest;
}

/**
 * Tra tài khoản con theo chi nhánh và hóa đơn cho sổ nhật ký. Đọc danh mục
 * tài khoản trong transaction của lệnh ghi; không tài khoản nào tách thì bảng tra rỗng.
 */
@Injectable()
export class JournalDimensionLookupService {
  async load(manager: EntityManager): Promise<JournalDimensionLookup> {
    const rows = await manager.getRepository(ChartOfAccount).find({
      select: {
        id: true,
        accountCode: true,
        baseAccountId: true,
        branchId: true,
        invoiceFlag: true,
        isActive: true,
        isPostable: true,
      },
      where: [
        { isDeleted: false, baseAccountId: Not(IsNull()) },
        { isDeleted: false, isPostable: false },
      ],
    });
    const splitBaseIds = new Set<string>();
    const childIdByKey = new Map<string, string>();
    const baseIdByChild = new Map<string, string>();
    const dimensionByChild = new Map<string, ChildDimension>();
    for (const row of rows ?? []) {
      if (!row.baseAccountId) {
        if (row.isPostable === false) splitBaseIds.add(row.id);
        continue;
      }
      baseIdByChild.set(row.id, row.baseAccountId);
      if (!row.isActive || !row.branchId || row.invoiceFlag == null) continue;
      childIdByKey.set(
        postingDimensionKey(row.baseAccountId, row.branchId, row.invoiceFlag),
        row.id,
      );
      dimensionByChild.set(row.id, {
        accountCode: row.accountCode,
        branchId: row.branchId,
        invoiceFlag: row.invoiceFlag,
      });
    }
    return { splitBaseIds, childIdByKey, baseIdByChild, dimensionByChild };
  }

  /** Dòng đã chia chi nhánh → tài khoản con tương ứng. */
  async resolve(
    manager: EntityManager,
    lines: PostingLine[],
  ): Promise<PostingDimensionResult> {
    return resolveDimensionAccounts(lines, await this.load(manager));
  }

  /** Đưa dòng về tài khoản gốc trước khi gộp và chia lại chi nhánh. */
  async toBase(
    manager: EntityManager,
    lines: PostingLine[],
  ): Promise<PostingLine[]> {
    return toBaseAccounts(lines, await this.load(manager));
  }

  /**
   * Dòng nhập tay: không hạch toán thẳng vào tài khoản đã tách; chọn tài khoản
   * con thì chi nhánh và cờ hóa đơn của dòng đi theo tài khoản con.
   */
  async alignManual(
    manager: EntityManager,
    lines: PostingLine[],
  ): Promise<PostingLine[]> {
    const lookup = await this.load(manager);
    return lines.map((line) => {
      if (lookup.splitBaseIds.has(line.accountId)) {
        throw new BadRequestException(
          'Tài khoản đã tách theo chi nhánh và hóa đơn, hãy chọn tài khoản con.',
        );
      }
      const child = lookup.dimensionByChild.get(line.accountId);
      if (!child) return line;
      if (line.branchId && line.branchId !== child.branchId) {
        throw new BadRequestException(
          `Tài khoản ${child.accountCode} thuộc chi nhánh khác với chi nhánh của dòng.`,
        );
      }
      return {
        ...line,
        branchId: child.branchId,
        invoiceFlag: child.invoiceFlag,
      };
    });
  }
}

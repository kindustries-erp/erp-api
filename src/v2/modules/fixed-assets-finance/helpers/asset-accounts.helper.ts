import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AssetClass } from '../fixed-assets.constants';

type Queryable = Pick<EntityManager, 'query'>;

/** Mã tài khoản mặc định theo loại; bút toán ghi tăng dùng cùng mã. */
const CODES: Record<
  AssetClass,
  { asset: string; accumulated: string; expense: string }
> = {
  FIXED_ASSET: { asset: '211', accumulated: '214', expense: '6424' },
  TOOL: { asset: '242', accumulated: '242', expense: '6423' },
};

export interface AssetAccounts {
  assetAccountId: string | null;
  accumulatedAccountId: string | null;
  expenseAccountId: string | null;
}

/** Id tài khoản mặc định của loại tài sản; null khi danh mục chưa có mã đó. */
export async function defaultAssetAccounts(
  m: Queryable,
  assetClass: AssetClass,
): Promise<AssetAccounts> {
  const codes = CODES[assetClass];
  const rows: { id: string; code: string }[] = await m.query(
    `SELECT id, account_code AS code FROM chart_of_accounts_management
      WHERE account_code = ANY($1) AND is_deleted = false`,
    [Object.values(codes)],
  );
  const idOf = (code: string) => rows.find((r) => r.code === code)?.id ?? null;
  return {
    assetAccountId: idOf(codes.asset),
    accumulatedAccountId: idOf(codes.accumulated),
    expenseAccountId: idOf(codes.expense),
  };
}

/** Tài khoản chọn tay phải đang dùng và không phải tài khoản con theo chi nhánh (hệ thống tự tách). */
export async function assertUsableAccounts(
  m: Queryable,
  ids: (string | null | undefined)[],
): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  const rows: { id: string }[] = await m.query(
    `SELECT id FROM chart_of_accounts_management
      WHERE id = ANY($1::uuid[]) AND is_deleted = false AND is_active AND base_account_id IS NULL`,
    [wanted],
  );
  if (rows.length !== wanted.length) {
    throw new BadRequestException('Tài khoản không tồn tại hoặc đã ngừng dùng');
  }
}

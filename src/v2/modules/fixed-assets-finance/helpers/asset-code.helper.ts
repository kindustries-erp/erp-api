import type { EntityManager } from 'typeorm';
import { formatVnDateCompact } from '@/common/numbering/document-numbering';
import { ASSET_CODE_PREFIX, type AssetClass } from '../fixed-assets.constants';

/**
 * Cấp liền `count` mã tài sản trong một transaction (khóa theo tiền tố và ngày). So theo số chứ không theo chữ,
 * vì một lần nhập đầu kỳ có thể vượt 999 mã trong một ngày.
 */
export async function nextAssetCodes(
  m: EntityManager,
  assetClass: AssetClass,
  count: number,
  day: string,
): Promise<string[]> {
  const base = `${ASSET_CODE_PREFIX[assetClass]}-${formatVnDateCompact(day)}-`;
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [base]);
  const [row] = (await m.query(
    `SELECT coalesce(max(substr(asset_code, $2)::int), 0) AS last FROM fixed_assets_finance
      WHERE starts_with(asset_code, $1) AND substr(asset_code, $2) ~ '^[0-9]{1,8}$'`,
    [base, base.length + 1],
  )) as { last: number }[];
  const last = Number(row?.last ?? 0);
  return Array.from(
    { length: count },
    (_, i) => `${base}${String(last + i + 1).padStart(3, '0')}`,
  );
}

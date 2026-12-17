import type { EntityManager } from 'typeorm';
import { formatVnDateCompact } from '@/common/numbering/document-numbering';
import { CaseGarage } from '../entities/case-garage.entity';
import {
  findOjCategoryId,
  OJ_CLASSIFICATION,
} from './case-oj-classification.helper';

/** Mã phiếu dịch vụ: `GR-PDVYYMM-XXXX` (xe trong), `OJ-PDVYYMM-XXXX` (xe ngoài OJ). */
export const GARAGE_CASE_CODE_PREFIX = { MAIN: 'GR', OJ: 'OJ' } as const;
const SEQ_DIGITS = 4;

/** Phần đầu mã theo phân loại và tháng (giờ VN), ví dụ `GR-PDV2612-`. */
export function garageCaseCodeBase(isOj: boolean, at?: Date | string): string {
  const yymm = formatVnDateCompact(at).slice(2, 6);
  const prefix = isOj
    ? GARAGE_CASE_CODE_PREFIX.OJ
    : GARAGE_CASE_CODE_PREFIX.MAIN;
  return `${prefix}-PDV${yymm}-`;
}

/** Phiếu nhập tay là xe ngoài khi phân loại `OJ` hoặc chọn danh mục OJ. */
export async function isOjCaseInput(
  m: EntityManager,
  input: { classification?: string | null; categoryId?: string | null },
): Promise<boolean> {
  if (input.classification === OJ_CLASSIFICATION) return true;
  if (!input.categoryId) return false;
  return input.categoryId === (await findOjCategoryId(m));
}

/**
 * Mã kế tiếp trong tháng: số lớn nhất của các mã đúng dạng `<base>XXXX` cộng 1. Mã có hậu tố
 * (`-Copy1`...) hay sai dạng không làm lệch số. Tính cả phiếu đã xóa mềm để không cấp lại số cũ.
 * Khóa advisory theo `base` trong transaction: hai request đồng thời không nhận cùng mã.
 */
export async function nextGarageCaseCode(
  m: EntityManager,
  isOj: boolean,
  at?: Date | string,
): Promise<string> {
  const base = garageCaseCodeBase(isOj, at);
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [base]);
  const pattern = `^${base}[0-9]{${SEQ_DIGITS}}$`;
  const row = await m
    .getRepository(CaseGarage)
    .createQueryBuilder('c')
    .select(`MAX(CAST(RIGHT(c.caseCode, ${SEQ_DIGITS}) AS integer))`, 'seq')
    .where('c.caseCode ~ :pattern', { pattern })
    .getRawOne<{ seq: number | string | null }>();
  const seq = Number(row?.seq) || 0;
  return `${base}${String(seq + 1).padStart(SEQ_DIGITS, '0')}`;
}

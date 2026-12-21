import type { SelectQueryBuilder } from 'typeorm';
import { KgaraAccountKey } from '@/kgara-api-core/enums/kgara-account.enum';
import { CaseOrigin, CaseSource } from '../entities/case-garage.enums';

/** Điều kiện của phiếu đồng bộ từ TK2 KGara (account `OJ`). Hai nhóm `REGULAR`/`KGARA_OJ` rời nhau. */
const kgaraOjSql = (alias: string) =>
  `("${alias}"."origin" = :caseSourceOrigin AND "${alias}"."account_key" = :caseSourceAccount)`;

/** Lọc theo tab nguồn phiếu. Bỏ trống thì không đổi truy vấn (dashboard, báo cáo, màn khách). */
export function applyCaseSource<T extends object>(
  qb: SelectQueryBuilder<T>,
  alias: string,
  source?: CaseSource | null,
): void {
  if (!source) return;
  const params = {
    caseSourceOrigin: CaseOrigin.KGARA_SYNC,
    caseSourceAccount: KgaraAccountKey.OJ,
  };
  qb.andWhere(
    source === CaseSource.KGARA_OJ
      ? kgaraOjSql(alias)
      : `NOT ${kgaraOjSql(alias)}`,
    params,
  );
}

import { CaseStatus } from '../entities/case-garage.enums';
import { CASE_ORDER_COLUMNS, countedAmountSql } from './case-list-order';

describe('case-list-order', () => {
  it('xếp Báo giá, Đang làm (gồm Tiếp nhận), Kết thúc, Hủy và đủ mọi trạng thái', () => {
    const { sql } = CASE_ORDER_COLUMNS.statusOrder;
    const order = (status: CaseStatus) =>
      Number(new RegExp(`WHEN '${status}' THEN (\\d)`).exec(sql)?.[1]);
    expect(order(CaseStatus.QUOTED)).toBeLessThan(order(CaseStatus.INTAKE));
    expect(order(CaseStatus.INTAKE)).toBe(order(CaseStatus.IN_PROGRESS));
    expect(order(CaseStatus.IN_PROGRESS)).toBeLessThan(
      order(CaseStatus.COMPLETED),
    );
    expect(order(CaseStatus.COMPLETED)).toBeLessThan(
      order(CaseStatus.CANCELLED),
    );
    for (const status of Object.values(CaseStatus)) {
      expect(order(status)).not.toBeNaN();
    }
  });

  it('phiếu hủy tính là 0 trong dòng tổng', () => {
    expect(countedAmountSql('x')).toBe(
      `CASE WHEN "c"."status" IS DISTINCT FROM 'CANCELLED' THEN COALESCE(x, 0) ELSE 0 END`,
    );
  });
});

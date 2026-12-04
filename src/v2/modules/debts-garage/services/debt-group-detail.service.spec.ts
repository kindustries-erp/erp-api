import { NotFoundException } from '@nestjs/common';
import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { DebtGroupDetailService } from './debt-group-detail.service';

describe('DebtGroupDetailService', () => {
  let cap: SqlCapture;
  let service: DebtGroupDetailService;

  beforeEach(async () => {
    cap = await createSqlCapture();
    service = new DebtGroupDetailService(cap.dataSource);
  });

  const respond = () =>
    cap.respond((sql) => {
      if (sql.includes('"license_plates_text"'))
        return [
          {
            group_by: 'vehicle',
            group_key: '51A-1',
            group_label: '51A-1',
            balance_amount: '300',
          },
        ];
      if (sql.includes('COUNT(*)')) return [{ total: '2' }];
      if (sql.includes('"party_type"'))
        return [
          {
            group_by: 'party',
            group_key: 'CUSTOMER|KH1',
            group_label: 'An',
            party_type: 'CUSTOMER',
            balance_amount: '100',
          },
          {
            group_by: 'party',
            group_key: 'INSURER|BV',
            group_label: 'Bảo Việt',
            party_type: 'INSURER',
            balance_amount: '200',
          },
        ];
      return [
        {
          row_key: 'c1',
          case_id: 'c1',
          case_code: 'PDV1',
          license_plate: '51A-1',
          balance_amount: '300',
          customer_balance: '100',
          insurer_balance: '200',
        },
      ];
    });

  it('mọi truy vấn chỉ lấy đúng chiều + nhóm, trong chi nhánh, kẹp mốc theo dõi', async () => {
    respond();
    await service.findGroupCases({
      direction: 'RECEIVABLE',
      groupBy: 'vehicle',
      groupKey: '51A-1',
      branchId: 'b1',
      from: '2020-01-01',
    });

    expect(cap.calls.length).toBeGreaterThanOrEqual(3);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('debts_garage');
      expect(sql).toContain(
        "COALESCE(NULLIF(UPPER(TRIM(d.license_plate)), '')",
      );
      expect(params).toEqual(
        expect.arrayContaining(['RECEIVABLE', 'b1', '51A-1', '2026-07-01']),
      );
      expect(params).not.toContain('2020-01-01');
    }
  });

  it('gộp theo xe: bảng phụ tách theo đối tượng; trả phiếu, dòng tổng, phân trang', async () => {
    respond();
    const res = await service.findGroupCases({
      direction: 'RECEIVABLE',
      groupBy: 'vehicle',
      groupKey: '51A-1',
    });

    expect(res.items[0]).toMatchObject({
      caseId: 'c1',
      caseCode: 'PDV1',
      balanceAmount: 300,
      customerBalance: 100,
      insurerBalance: 200,
    });
    expect(res.pagination).toMatchObject({ total: 2 });
    expect(res.extraData.group).toMatchObject({
      groupBy: 'vehicle',
      groupKey: '51A-1',
      balanceAmount: 300,
    });
    expect(res.extraData.breakdown.map((b) => b.partyType)).toEqual([
      'CUSTOMER',
      'INSURER',
    ]);
    const breakdownSql = cap.calls.find((c) => c.sql.includes('"party_type"'))!;
    expect(breakdownSql.sql).toContain("GROUP BY d.party_type || '|' ||");
  });

  it('gộp theo khách: lọc theo khóa (tài khoản|mã), bảng phụ tách theo xe', async () => {
    respond();
    await service.findGroupCases({
      direction: 'PAYABLE',
      groupBy: 'customer',
      groupKey: 'MAIN|KH1',
    });
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain("COALESCE(cg.account_key, '') || '|' ||");
      expect(params).toEqual(expect.arrayContaining(['PAYABLE', 'MAIN|KH1']));
    }
    const breakdownSql = cap.calls.find((c) => c.sql.includes('"party_type"'))!;
    expect(breakdownSql.sql).toContain(
      "GROUP BY COALESCE(NULLIF(UPPER(TRIM(d.license_plate)), '')",
    );
  });

  it('nhóm không có khoản nợ nào thì 404', async () => {
    cap.respond(() => []);
    await expect(
      service.findGroupCases({
        direction: 'RECEIVABLE',
        groupBy: 'vehicle',
        groupKey: 'X',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('scope outstanding chỉ lấy phiếu còn nợ', async () => {
    respond();
    await service.findGroupCases({
      direction: 'RECEIVABLE',
      groupBy: 'vehicle',
      groupKey: '51A-1',
      scope: 'outstanding',
    });
    const caseSql = cap.calls.filter((c) => c.sql.includes('"row_key"'));
    expect(caseSql.length).toBeGreaterThan(0);
    expect(caseSql.every((c) => c.sql.includes('g.balance_amount > 0'))).toBe(
      true,
    );
  });
});

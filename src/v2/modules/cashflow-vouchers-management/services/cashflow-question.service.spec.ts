import {
  createSqlCapture,
  type SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import type { CashflowManagementDetailService } from './cashflow-management-detail.service';
import { CashflowManagementQueryService } from './cashflow-management-query.service';
import { CashflowQuestionService } from './cashflow-question.service';
import type { CashflowSourceAccessService } from './cashflow-source-access.service';

const CALLER = { userId: 'u-1', branchId: 'b-1' };
const row = (id: string, over = {}) => ({
  id,
  voucherCode: `BNK-20261215-000${id}`,
  referenceNumber: 'FT001',
  status: 'PAID',
  sourceType: 'BANK',
  transDate: '2026-12-15',
  amount: 500,
  creditAmount: 500,
  debitAmount: 0,
  partnerName: 'Tên sao kê',
  partnerMasterName: 'Tên danh mục',
  accountName: 'NH Mẫu',
  description: 'ck',
  linkedInvoices: [],
  linkedGarageVouchers: [],
  ...over,
});

describe('CashflowQuestionService', () => {
  let cap: SqlCapture;
  let query: CashflowManagementQueryService;
  const resolveSourceType = jest.fn();
  const findOne = jest.fn();
  let service: CashflowQuestionService;

  /** Kết quả giả của truy vấn; câu SQL thật vẫn được ghi lại khi không giả. */
  const found = (rows: unknown[], total = rows.length) => {
    const real = query.createScopedQuery.bind(query);
    jest.spyOn(query, 'createScopedQuery').mockImplementation((q) => {
      const qb = real(q);
      jest.spyOn(qb, 'getMany').mockResolvedValue([]);
      jest
        .spyOn(qb, 'getManyAndCount')
        .mockResolvedValue([rows as CashflowVoucherManagement[], total]);
      return qb;
    });
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    resolveSourceType.mockResolvedValue(undefined);
    cap = await createSqlCapture([CashflowVoucherManagement]);
    query = new CashflowManagementQueryService(
      cap.dataSource.getRepository(CashflowVoucherManagement),
    );
    service = new CashflowQuestionService(
      query,
      { findOne } as unknown as CashflowManagementDetailService,
      { resolveSourceType } as unknown as CashflowSourceAccessService,
    );
  });

  it('luôn lọc chi nhánh và nguồn theo quyền; giá trị trong câu hỏi đi bằng tham số', async () => {
    resolveSourceType.mockResolvedValue('CASH');
    await service.ask(CALLER, "Công ty O'Mẫu 500.000 ngày 15/12 C26T-45");
    expect(resolveSourceType).toHaveBeenCalledWith('u-1');
    expect(cap.calls.length).toBeGreaterThan(1);
    for (const { sql, params } of cap.calls) {
      expect(sql).toMatch(/"v"\."branch_id" = \$\d/);
      expect(sql).toMatch(/"v"\."source_type" = \$\d/);
      expect(params).toEqual(expect.arrayContaining(['b-1', 'CASH']));
      expect(sql).not.toContain("O'M");
    }
    const { sql, params } = cap.calls[cap.calls.length - 1];
    expect(sql).toContain('to_char("v"."trans_date", \'MM-DD\')');
    expect(params).toEqual(
      expect.arrayContaining(["%cong ty o'mau%", 500_000, '12-15', 'C26T-45']),
    );
  });

  it('không có quyền thì không đọc dữ liệu', async () => {
    resolveSourceType.mockRejectedValue(new Error('403'));
    await expect(service.ask(CALLER, '500.000')).rejects.toThrow('403');
    expect(cap.calls).toHaveLength(0);
  });

  it('câu không có gì để tìm thì không truy vấn', async () => {
    const out = await service.ask(CALLER, 'dòng tiền này sao rồi');
    expect(out.type).toBe('NOT_FOUND');
    expect(cap.calls).toHaveLength(0);
  });

  it('không khớp thì trả lại những gì đã hiểu', async () => {
    found([]);
    expect(await service.ask(CALLER, '9.999.000')).toMatchObject({
      type: 'NOT_FOUND',
      understood: { amounts: [9_999_000] },
    });
  });

  it('nhiều dòng khớp: trả danh sách chọn kèm tổng số', async () => {
    found([row('1'), row('2', { creditAmount: 0, debitAmount: 500 })], 25);
    jest
      .spyOn(query, 'withPartnerNames')
      .mockImplementation((rows) => Promise.resolve(rows));
    const out = await service.ask(CALLER, '500');
    expect(out).toMatchObject({
      type: 'CHOICES',
      total: 25,
      choices: [
        { id: '1', direction: 'IN', amount: 500 },
        { id: '2', direction: 'OUT' },
      ],
    });
    expect(findOne).not.toHaveBeenCalled();
  });

  it('một dòng khớp: gộp hóa đơn vừa gắn vừa cấn, tính phần còn lại', async () => {
    found([row('1')]);
    findOne.mockResolvedValue(
      row('1', {
        linkedInvoices: [
          { invoiceId: 'i', invoiceNo: '45', serialNo: 'C26T', kind: 'LINK' },
          {
            invoiceId: 'i',
            invoiceNo: '45',
            serialNo: 'C26T',
            kind: 'NET_OFF',
            netOffAmount: 300,
          },
        ],
        linkedGarageVouchers: [
          { id: 'g', voucherCode: 'PT-1', licensePlate: '50E95703' },
        ],
      }),
    );
    jest
      .spyOn(cap.dataSource.manager, 'query')
      .mockResolvedValue([{ voucherId: '1', netted: 300 }]);
    expect(await service.ask(CALLER, '500')).toEqual({
      type: 'LINE',
      line: {
        id: '1',
        voucherCode: 'BNK-20261215-0001',
        referenceNumber: 'FT001',
        sourceType: 'BANK',
        direction: 'IN',
        transDate: '2026-12-15',
        amount: 500,
        partnerName: 'Tên danh mục',
        accountName: 'NH Mẫu',
        description: 'ck',
        verdict: 'NETTED_PARTIAL',
        nettedAmount: 300,
        unnettedAmount: 200,
        invoices: [
          {
            invoiceId: 'i',
            invoiceNo: '45',
            serialNo: 'C26T',
            nettedAmount: 300,
          },
        ],
        garageVouchers: [
          { id: 'g', voucherCode: 'PT-1', licensePlate: '50E95703' },
        ],
      },
    });
    expect(findOne).toHaveBeenCalledWith('b-1', '1');
  });
});

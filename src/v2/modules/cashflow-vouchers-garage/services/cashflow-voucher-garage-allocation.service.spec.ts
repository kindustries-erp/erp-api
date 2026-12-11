import { NotFoundException } from '@nestjs/common';
import { CashflowVoucherGarageAllocationService } from './cashflow-voucher-garage-allocation.service';

const sqlRow = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  debt_id: 'd1',
  case_id: 'c1',
  case_code: 'PDV001',
  license_plate: '51A12345',
  direction: 'RECEIVABLE',
  party_type: 'CUSTOMER',
  party_code: 'KH01',
  party_name: 'Khách A',
  payer_type: 'KH',
  amount: '1500000.00',
  trans_date: '2026-11-20',
  reversed_at: null,
  reversal_of_id: null,
  origin: 'NATIVE',
  created_at: new Date('2026-11-20T03:00:00Z'),
  ...over,
});

function make(exists: boolean, rows: unknown[] = []) {
  const repo = {
    exists: jest.fn().mockResolvedValue(exists),
    query: jest.fn().mockResolvedValue(rows),
  };
  return {
    service: new CashflowVoucherGarageAllocationService(repo as never),
    repo,
  };
}

describe('CashflowVoucherGarageAllocationService', () => {
  it('phiếu không có (hoặc khác chi nhánh) → 404, không đọc phân bổ', async () => {
    const { service, repo } = make(false);
    await expect(service.findByVoucher('b1', 'v1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.exists).toHaveBeenCalledWith({
      where: { id: 'v1', branchId: 'b1', isDeleted: false },
    });
    expect(repo.query).not.toHaveBeenCalled();
  });

  it('không gửi chi nhánh → không lọc chi nhánh', async () => {
    const { service, repo } = make(true);
    await service.findByVoucher(undefined, 'v1');
    expect(repo.exists).toHaveBeenCalledWith({
      where: { id: 'v1', isDeleted: false },
    });
    expect(repo.query.mock.calls[0][1]).toEqual(['v1']);
  });

  it('trả cả dòng gốc và dòng đảo; tiền là number, ngày gọn', async () => {
    const { service } = make(true, [
      sqlRow(),
      sqlRow({
        id: 'a2',
        amount: '-1500000.00',
        reversal_of_id: 'a1',
        // Như driver pg trả cột `date`: 00:00 giờ máy chủ (ở +07 là 17:00 UTC hôm trước).
        trans_date: new Date(2026, 10, 21),
      }),
    ]);
    const out = await service.findByVoucher('b1', 'v1');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      id: 'a1',
      debtId: 'd1',
      caseCode: 'PDV001',
      amount: 1500000,
      transDate: '2026-11-20',
      createdAt: '2026-11-20T03:00:00.000Z',
      reversedAt: null,
    });
    expect(out[1]).toMatchObject({
      amount: -1500000,
      reversalOfId: 'a1',
      transDate: '2026-11-21',
    });
  });

  it('SQL đọc trans_date dạng chữ để không lệch ngày theo múi giờ', async () => {
    const { service, repo } = make(true);
    await service.findByVoucher('b1', 'v1');
    expect(repo.query.mock.calls[0][0]).toContain(
      'a.trans_date::text AS trans_date',
    );
  });
});

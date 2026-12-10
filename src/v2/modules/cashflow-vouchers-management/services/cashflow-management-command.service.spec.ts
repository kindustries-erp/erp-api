import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { CreateManualCashflowDto } from '../dto/cashflow-management-command.dto';
import type { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';
import { vnDateOf } from '../helpers/statement-import.helper';
import { CashflowManagementCommandService } from './cashflow-management-command.service';
import type { CashflowPostingService } from './cashflow-posting.service';
import type { ManagementVoucherCodeService } from './management-voucher-code.service';

const BANK_ACC = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';
const PARTNER = '33333333-3333-4333-8333-333333333333';

function setup(
  opts: { missing?: string[]; existing?: Record<string, unknown> } = {},
) {
  const saved: Record<string, unknown>[] = [];
  const repo = {
    exists: jest.fn().mockResolvedValue(false),
    create: jest.fn((x: Record<string, unknown>) => x),
    save: jest.fn((x: Record<string, unknown>) => {
      const row = { id: 'new-id', ...x };
      saved.push(row);
      return Promise.resolve(row);
    }),
    createQueryBuilder: jest.fn(() => {
      const qb = {
        setLock: () => qb,
        where: () => qb,
        andWhere: () => qb,
        getOne: () => Promise.resolve(opts.existing ?? null),
      };
      return qb;
    }),
  };
  const manager = {
    getRepository: jest.fn(() => repo),
    query: jest.fn((_sql: string, [ids]: [string[]]) =>
      Promise.resolve(
        ids.filter((x) => !opts.missing?.includes(x)).map((id) => ({ id })),
      ),
    ),
  };
  const dataSource = {
    transaction: jest.fn((fn: (m: unknown) => unknown) =>
      Promise.resolve(fn(manager)),
    ),
  };
  const codes = { next: jest.fn().mockResolvedValue('BNK-20261210-0001') };
  const mirror = { mirror: jest.fn().mockResolvedValue(undefined) };
  const posting = { reallocate: jest.fn().mockResolvedValue(undefined) };
  const svc = new CashflowManagementCommandService(
    dataSource as unknown as DataSource,
    codes as unknown as ManagementVoucherCodeService,
    mirror as unknown as LegacyBankTransactionMirrorService,
    posting as unknown as CashflowPostingService,
  );
  return { svc, manager, codes, mirror, saved, dataSource, posting };
}

const manual = (o: Partial<CreateManualCashflowDto> = {}) =>
  ({
    sourceType: 'BANK',
    bankAccountId: BANK_ACC,
    transactedAt: '2026-12-10T17:30:00.000Z',
    direction: 'IN',
    amount: 1500000,
    description: 'KH chuyen khoan',
    branchIds: [BRANCH],
    partnerId: PARTNER,
    ...o,
  }) as CreateManualCashflowDto;

describe('vnDateOf', () => {
  it('lấy ngày theo giờ VN (17:30Z là sáng hôm sau)', () => {
    expect(vnDateOf(new Date('2026-12-10T17:30:00Z'))).toBe('2026-12-11');
    expect(vnDateOf(new Date('2026-12-10T16:59:59Z'))).toBe('2026-12-10');
  });
});

describe('CashflowManagementCommandService.createManual', () => {
  it('tạo dòng tiền vào PAID/MANUAL, cấp mã theo ngày VN, mirror V1 trong cùng transaction', async () => {
    const { svc, codes, mirror, saved, manager } = setup();
    const row = await svc.createManual(manual(), 'user-1');

    expect(codes.next).toHaveBeenCalledWith(manager, 'BANK', '2026-12-11');
    expect(saved[0]).toMatchObject({
      voucherCode: 'BNK-20261210-0001',
      voucherType: 'RECEIPT',
      status: 'PAID',
      source: 'MANUAL',
      createdBy: 'user-1',
      amount: '1500000.00',
      creditAmount: '1500000.00',
      debitAmount: '0',
      transDate: '2026-12-11',
      branchId: BRANCH,
      branchIds: [BRANCH],
      bankAccountId: BANK_ACC,
      cashBookId: null,
      paymentMethod: 'Chuyển khoản',
    });
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['new-id']);
    expect(row.id).toBe('new-id');
  });

  it('tiền ra ghi debit, sổ quỹ dùng cashBookId', async () => {
    const { svc, saved } = setup();
    await svc.createManual(
      manual({
        sourceType: 'CASH',
        bankAccountId: undefined,
        cashBookId: BANK_ACC,
        direction: 'OUT',
      }),
    );
    expect(saved[0]).toMatchObject({
      voucherType: 'PAYMENT',
      debitAmount: '1500000.00',
      creditAmount: '0',
      cashBookId: BANK_ACC,
      bankAccountId: null,
      paymentMethod: 'Tiền mặt',
    });
  });

  it.each([
    ['BANK thiếu tài khoản', { bankAccountId: undefined }],
    ['BANK kèm sổ quỹ', { cashBookId: BANK_ACC }],
    [
      'cặp phân loại/mục đích sai',
      { cashflowClassification: 'FINANCING', cashflowPurpose: 'SALARY' },
    ],
    ['có mục đích mà thiếu phân loại', { cashflowPurpose: 'SALARY' }],
  ] as const)('chặn %s', async (_name, patch) => {
    const { svc, mirror } = setup();
    await expect(
      svc.createManual(manual(patch as Partial<CreateManualCashflowDto>)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('chặn đối tác không tồn tại trước khi ghi', async () => {
    const { svc, saved, mirror } = setup({ missing: [PARTNER] });
    await expect(svc.createManual(manual())).rejects.toThrow(PARTNER);
    expect(saved).toHaveLength(0);
    expect(mirror.mirror).not.toHaveBeenCalled();
  });
});

describe('CashflowManagementCommandService.update', () => {
  const existing = () => ({
    id: 'row-1',
    branchId: null,
    branchIds: [],
    note: 'cũ',
    description: 'diễn giải gốc',
    amount: '100.00',
    cashflowClassification: 'OPERATING',
    cashflowPurpose: 'CUSTOMER_PAYMENT',
    partnerId: null,
  });

  it('sửa nhãn + chi nhánh, giữ số tiền và diễn giải, mirror V1', async () => {
    const { svc, saved, mirror, manager } = setup({ existing: existing() });
    await svc.update('row-1', {
      note: 'mới',
      branchIds: [BRANCH],
      partnerId: PARTNER,
      cashflowPurpose: 'REFUND',
    });
    expect(saved[0]).toMatchObject({
      note: 'mới',
      branchId: BRANCH,
      branchIds: [BRANCH],
      partnerId: PARTNER,
      cashflowClassification: 'OPERATING',
      cashflowPurpose: 'REFUND',
      amount: '100.00',
      description: 'diễn giải gốc',
    });
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['row-1']);
  });

  it('đổi chi nhánh thì chia lại bút toán đã ghi sổ; không đổi thì không đụng bút toán', async () => {
    const a = setup({ existing: existing() });
    await a.svc.update('row-1', { branchIds: [BRANCH] });
    expect(a.posting.reallocate).toHaveBeenCalledWith(
      a.manager,
      expect.objectContaining({ branchIds: [BRANCH] }),
    );
    const b = setup({ existing: existing() });
    await b.svc.update('row-1', { note: 'x' });
    expect(b.posting.reallocate).not.toHaveBeenCalled();
  });

  it('null xóa giá trị; bỏ trống thì giữ nguyên', async () => {
    const { svc, saved } = setup({ existing: existing() });
    await svc.update('row-1', {
      cashflowClassification: null,
      cashflowPurpose: null,
    });
    expect(saved[0]).toMatchObject({
      cashflowClassification: null,
      cashflowPurpose: null,
      note: 'cũ',
    });
  });

  it('chặn mục đích không thuộc phân loại hiện có', async () => {
    const { svc, saved } = setup({ existing: existing() });
    await expect(
      svc.update('row-1', { cashflowPurpose: 'CAPITAL' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(saved).toHaveLength(0);
  });

  it('không có dòng (hoặc khác chi nhánh) thì 404', async () => {
    const { svc } = setup();
    await expect(svc.update('x', { note: 'a' }, BRANCH)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

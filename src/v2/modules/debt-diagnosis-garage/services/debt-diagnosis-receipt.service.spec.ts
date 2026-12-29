import { ConflictException, NotFoundException } from '@nestjs/common';
import { internalFlowMeta } from '@/v2/core/flows/base';
import {
  memoryIdempotency,
  noNetting,
} from '@/v2/modules/cashflow-garage/testing/voucher-flow.testing';
import {
  LOCK_RECEIPT_DEBTS_SQL,
  RECEIPT_DEBTS_SQL,
  RECEIPT_LINE_SQL,
  RECEIPT_LINE_VOUCHERS_SQL,
} from '../helpers/diagnosis-receipt.sql';
import { DebtDiagnosisReceiptService } from './debt-diagnosis-receipt.service';

const line = {
  id: 'l1',
  code: 'BNK-1',
  sourceType: 'BANK',
  date: '2026-12-20',
  amount: 5_000_000,
  isInternal: false,
};
const dto = {
  managementId: 'l1',
  party: 'CUSTOMER' as const,
  partnerName: 'Khách A',
  caseSplits: [{ caseId: 'c1', amount: 5_000_000 }],
};
const META = { ...internalFlowMeta('u1'), idempotencyKey: 'k1' };

/** `used`: phiếu đang gắn dòng tiền ở lần kiểm trước và sau khi khóa dòng. */
function setup({ lines = [line], used = [[], []] as { code: string }[][] }) {
  const calls: string[] = [];
  const left = [...used];
  const query = jest.fn((sql: string, params: unknown[]) => {
    if (sql === RECEIPT_LINE_SQL) return Promise.resolve(lines);
    if (sql === RECEIPT_LINE_VOUCHERS_SQL) {
      calls.push(`kiểm trừ ${String(params[1])}`);
      return Promise.resolve(left.shift() ?? []);
    }
    if (sql.includes('pg_advisory_xact_lock'))
      calls.push(`khóa ${String(params[0])}`);
    if (sql === LOCK_RECEIPT_DEBTS_SQL) calls.push('khóa nợ');
    if (sql !== RECEIPT_DEBTS_SQL) return Promise.resolve([]);
    return Promise.resolve([
      {
        caseId: 'c1',
        caseCode: 'PDV-1',
        party: 'CUSTOMER',
        outstanding: 5_000_000,
      },
    ]);
  });
  const getRepository = () => ({
    find: () => {
      calls.push('khóa phiếu DV');
      return Promise.resolve([]);
    },
  });
  let committed = false;
  const dataSource = {
    transaction: async (work: (m: unknown) => Promise<unknown>) => {
      const result = await work({ query, getRepository });
      committed = true;
      return result;
    },
  };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const vouchers = {
    recordVoucherWithin: jest.fn((_m: unknown, emit: (e: object) => void) => {
      calls.push('ghi phiếu');
      emit({ documentId: 'v1' });
      return Promise.resolve({ id: 'v1' });
    }),
  };
  const links = {
    linkWithin: jest.fn(() => {
      calls.push('gắn dòng');
      return Promise.resolve({ id: 'v1', cashflowManagementId: 'l1' });
    }),
  };
  const service = new DebtDiagnosisReceiptService(
    dataSource as never,
    events as never,
    memoryIdempotency(),
    noNetting(),
    vouchers as never,
    links as never,
  );
  return {
    service,
    calls,
    events,
    vouchers,
    links,
    isCommitted: () => committed,
  };
}

describe('DebtDiagnosisReceiptService', () => {
  it('khóa dãy số trước nợ, ghi phiếu, gắn dòng tiền rồi kiểm lại trong một transaction', async () => {
    const s = setup({});
    const out = await s.service.create('b1', dto, META);
    expect(s.calls).toEqual([
      'khóa PT-GARA',
      'kiểm trừ null',
      'khóa phiếu DV',
      'khóa nợ',
      'ghi phiếu',
      'gắn dòng',
      'kiểm trừ v1',
    ]);
    expect(s.vouchers.recordVoucherWithin).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Function),
      'b1',
      expect.objectContaining({
        amount: 5_000_000,
        caseSplits: dto.caseSplits,
      }),
      'u1',
      { extraData: { createdFrom: 'DEBT_DIAGNOSIS' } },
    );
    expect(out.data).toEqual({ id: 'v1', cashflowManagementId: 'l1' });
    expect(s.events.publish).toHaveBeenCalledTimes(1);
  });

  it('dòng tiền đã có phiếu thu: 409, không ghi gì', async () => {
    const s = setup({ used: [[{ code: 'PT-1' }]] });
    await expect(s.service.create('b1', dto, META)).rejects.toThrow('PT-1');
    expect(s.vouchers.recordVoucherWithin).not.toHaveBeenCalled();
  });

  it('người khác vừa lập trước: 409, hủy cả transaction, không phát sự kiện', async () => {
    const s = setup({ used: [[], [{ code: 'PT-2' }]] });
    await expect(s.service.create('b1', dto, META)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(s.isCommitted()).toBe(false);
    expect(s.events.publish).not.toHaveBeenCalled();
  });

  it('không có dòng tiền trong chi nhánh: 404', async () => {
    const s = setup({ lines: [] });
    await expect(s.service.create('b1', dto, META)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('gửi lại cùng khóa: trả phiếu cũ, không ghi lần hai', async () => {
    const s = setup({});
    await s.service.create('b1', dto, META);
    const again = await s.service.create('b1', dto, META);
    expect(again).toMatchObject({ replayed: true, data: { id: 'v1' } });
    expect(s.links.linkWithin).toHaveBeenCalledTimes(1);
  });
});

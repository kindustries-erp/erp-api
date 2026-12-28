import { NotFoundException } from '@nestjs/common';
import { DebtAllocationGarage } from '../entities/debt-allocation-garage.entity';
import { createInMemoryLedger } from '../testing/in-memory-ledger.testing';
import { VoucherCaseDebtLinesService } from './voucher-case-debt-lines.service';

function setup() {
  const db = createInMemoryLedger();
  db.seedCase();
  const payable = (partyType: string, over: object = {}) =>
    db.seedDebt({ direction: 'PAYABLE', partyType, ...over });
  payable('COMMISSION_BROKER');
  payable('SUPPLIER', { partyKey: 'N1', partyName: 'NCC 1' });
  const stock = payable('SUPPLIER', {
    partyKey: '',
    settledAmount: '400.00',
    balanceAmount: '600.00',
  });
  payable('SUPPLIER', { partyKey: 'CU', status: 'VOID' });
  db.seedDebt({ partyType: 'CUSTOMER' });
  const service = new VoucherCaseDebtLinesService({
    manager: db.manager,
  } as never);
  return { db, service, stock };
}

describe('VoucherCaseDebtLinesService', () => {
  it('trả các khoản còn hiệu lực theo thứ tự khách, kho, NCC, hoa hồng', async () => {
    const { service } = setup();
    const rows = await service.find('B1', 'case-1');
    expect(rows.map((r) => [r.partyType, r.partyKey, r.balance])).toEqual([
      ['CUSTOMER', '', 1000],
      ['SUPPLIER', '', 600],
      ['SUPPLIER', 'N1', 1000],
      ['COMMISSION_BROKER', '', 1000],
    ]);
  });

  it('đang sửa phiếu: cộng lại phần chính phiếu đó đã trừ', async () => {
    const { db, service, stock } = setup();
    db.vouchers().push({ id: 'v1', branchId: 'B1', isDeleted: false });
    db.rows(DebtAllocationGarage).push({
      id: 'a1',
      debtId: stock.id,
      voucherId: 'v1',
      amount: '300.00',
      reversedAt: null,
    });
    const row = (await service.find('B1', 'case-1', 'v1')).find(
      (r) => r.debtId === stock.id,
    );
    expect(row).toMatchObject({
      settledAmount: 100,
      balance: 900,
      voucherAmount: 300,
    });
  });

  it('phiếu dịch vụ hoặc phiếu thu chi khác chi nhánh: 404', async () => {
    const { db, service } = setup();
    db.vouchers().push({ id: 'v2', branchId: 'B2', isDeleted: false });
    await expect(service.find('B2', 'case-1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.find('B1', 'case-1', 'v2')).rejects.toThrow(
      NotFoundException,
    );
  });
});

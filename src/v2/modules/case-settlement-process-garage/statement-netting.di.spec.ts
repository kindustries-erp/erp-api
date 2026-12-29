import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';

import { STATEMENT_NETTING } from '@/v2/modules/cashflow-garage/ports/statement-netting.port';
import { StatementNettingGate } from '@/v2/modules/cashflow-garage/services/statement-netting.gate';

import { CaseSettlementProcessGarageModule } from './case-settlement-process-garage.module';
import { StatementNettingService } from './services/statement-netting.service';

const port = {
  around: jest.fn(
    (_c: unknown, _m: unknown, _s: unknown, work: () => unknown) => work(),
  ),
  publish: jest.fn(() => Promise.resolve()),
};

@Module({ providers: [StatementNettingGate], exports: [StatementNettingGate] })
class CashflowSide {}
@Module({ providers: [{ provide: STATEMENT_NETTING, useValue: port }] })
class ProcessSide {}

const run = (gate: StatementNettingGate) =>
  gate.around({} as never, {} as never, {}, () => Promise.resolve('xong'));

describe('cổng cấn sao kê với hóa đơn', () => {
  it('module process khai đúng cài đặt cho cổng', () => {
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      CaseSettlementProcessGarageModule,
    ) as unknown[];
    expect(providers).toContainEqual({
      provide: STATEMENT_NETTING,
      useExisting: StatementNettingService,
    });
  });

  it('tìm được cài đặt ở module không import nhau', async () => {
    const ref = await Test.createTestingModule({
      imports: [CashflowSide, ProcessSide],
    }).compile();
    const gate = ref.get(StatementNettingGate, { strict: false });
    await expect(run(gate)).resolves.toBe('xong');
    await gate.publish([
      { type: 'NETOFF_REVERSED', documentType: 'CASHFLOW', documentId: 'L' },
      { type: 'NETOFF_ALLOCATED', documentType: 'INVOICE', documentId: 'I' },
      { type: 'GARAGE_VOUCHER_CHANGED', documentType: 'X', documentId: 'v' },
    ] as never);
    expect(port.publish).toHaveBeenCalledWith([
      expect.objectContaining({ documentId: 'L' }),
    ]);
  });

  it('thiếu cài đặt thì báo lỗi, không âm thầm bỏ qua', async () => {
    const ref = await Test.createTestingModule({
      imports: [CashflowSide],
    }).compile();
    expect(() => run(ref.get(StatementNettingGate, { strict: false }))).toThrow(
      STATEMENT_NETTING,
    );
  });
});

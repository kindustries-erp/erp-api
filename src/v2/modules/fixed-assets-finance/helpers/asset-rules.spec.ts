import type { CreateAssetMovementDto } from '../dto/asset-movement.dto';
import {
  type ReportFlowRow,
  toLedgerCheck,
  toReportRows,
} from '../engines/asset-report.engine';
import type { FixedAsset } from '../entities/fixed-asset.entity';
import { assertPostablePeriod } from '../services/asset-run.service';
import { unitCosts } from './asset-intake';
import { assetWarnings } from './fixed-asset.mapper';
import { assertChargedBefore, planMovement, snapshotOf } from './movement-plan';
import { openingError } from './opening-asset.rules';
import { computeCharges } from './run-charges.helper';

const asset = (over: Partial<FixedAsset> = {}) =>
  ({
    id: 'a1',
    assetCode: 'TSCD-1',
    assetClass: 'FIXED_ASSET',
    branchId: 'pq',
    status: 'IN_USE',
    originalCost: 60_000_000,
    accumulated: 12_000_000,
    months: 60,
    chargedMonths: 12,
    monthlyAmount: 1_000_000,
    startPeriod: '2027-01-01',
    chargedThrough: null,
    expenseAccountId: '6424',
    holderName: 'An',
    location: null,
    ...over,
  }) as FixedAsset;

const dto = (over: Partial<CreateAssetMovementDto>) =>
  ({
    movementType: 'ADJUST',
    movementDate: '2027-02-10',
    reason: 'x',
    ...over,
  }) as CreateAssetMovementDto;

it('một lần nhận N cái: chia đủ từng đồng, cái cuối nhận phần lẻ', () => {
  expect(unitCosts(100_000_001, 5)).toEqual([
    20_000_000, 20_000_000, 20_000_000, 20_000_000, 20_000_001,
  ]);
  expect(unitCosts(10.5, 1)).toEqual([10.5]);
});

it('số đầu kỳ: báo lỗi khi mốc ngày, số tháng hoặc hao mòn sai', () => {
  const ok = {
    originalCost: 100,
    months: 10,
    openingMonths: 4,
    openingAccumulated: 40,
    inUseDate: '2026-08-01',
  };
  expect(openingError(ok)).toBeNull();
  expect(openingError({ ...ok, inUseDate: '2027-01-01' })).toContain('đơn mua');
  expect(openingError({ ...ok, openingAccumulated: 101 })).toContain('giá gốc');
  expect(openingError({ ...ok, openingMonths: 11 })).toContain('số tháng');
  expect(openingError({ ...ok, openingMonths: 10 })).toContain('bằng giá gốc');
  expect(openingError({ ...ok, openingMonths: 0 })).toContain('phải có');
});

it('kỳ chốt: từ 01/2027 tới hết tháng sau', () => {
  expect(assertPostablePeriod('2027-01', '2026-12-26')).toBe('2027-01-01');
  expect(() => assertPostablePeriod('2026-12', '2027-01-05')).toThrow(
    '01/2027',
  );
  expect(() => assertPostablePeriod('2027-02', '2026-12-26')).toThrow('Chưa');
});

it('tính kỳ: chia chi phí theo tỷ lệ, chặn khi còn tháng trước', () => {
  const shares = new Map([
    [
      'a1',
      [
        { branchId: 'pq', expenseAccountId: null, percent: 70 },
        { branchId: 'dt', expenseAccountId: '6414', percent: 30 },
      ],
    ],
  ]);
  const { charges } = computeCharges([asset()], shares, '2027-01-01');
  expect(charges[0]).toMatchObject({
    amount: 1_000_000,
    accumulatedAfter: 13_000_000,
  });
  expect(charges[0].splits.map((s) => s.amount)).toEqual([700_000, 300_000]);
  expect(computeCharges([asset()], shares, '2027-02-01')).toEqual({
    charges: [],
    blocked: ['TSCD-1'],
  });
});

describe('phiếu biến động', () => {
  it('điều chỉnh giá gốc tính lại mức trích trên phần còn lại', () => {
    const changes = planMovement(asset(), dto({ delta: 4_800_000 }));
    expect(changes).toEqual({
      originalCost: 64_800_000,
      months: 60,
      monthlyAmount: 1_100_000,
    });
    expect(snapshotOf(asset(), changes)).toEqual({
      originalCost: 60_000_000,
      months: 60,
      monthlyAmount: 1_000_000,
    });
  });

  it.each([
    [dto({}), 'tăng giảm'],
    [dto({ delta: -50_000_000 }), 'không nhỏ hơn hao mòn'],
    [dto({ months: 12 }), 'lớn hơn số tháng đã trích'],
    [dto({ movementType: 'TRANSFER', holderName: 'An' }), 'chi nhánh nhận'],
  ])('chặn phiếu không hợp lệ %#', (input, message) => {
    expect(() => planMovement(asset(), input)).toThrow(message);
  });

  it('thẻ nháp chỉ điều chỉnh được, thẻ đã thanh lý không lập phiếu', () => {
    const disposal = dto({ movementType: 'DISPOSAL' });
    expect(() => planMovement(asset({ status: 'DRAFT' }), disposal)).toThrow(
      'đưa tài sản vào sử dụng',
    );
    expect(() => planMovement(asset({ status: 'DISPOSED' }), disposal)).toThrow(
      'đã thanh lý',
    );
    expect(planMovement(asset(), disposal)).toEqual({
      status: 'DISPOSED',
      disposedAt: '2027-02-10',
    });
  });

  it('phải chốt đủ các tháng trước, không lùi vào tháng đã chốt', () => {
    expect(() => assertChargedBefore(asset(), '2027-02-10')).toThrow('01/2027');
    const charged = asset({ chargedThrough: '2027-01-01' });
    expect(() => assertChargedBefore(charged, '2027-02-10')).not.toThrow();
    expect(() => assertChargedBefore(charged, '2027-01-20')).toThrow(
      'tháng sau',
    );
  });
});

it('cảnh báo ngưỡng giá trị và thời gian', () => {
  const category = { thresholdAmount: 30_000_000 };
  expect(assetWarnings(asset({ originalCost: 1 }), category)).toEqual([
    'BELOW_THRESHOLD',
  ]);
  expect(
    assetWarnings(asset({ assetClass: 'TOOL', months: 48 }), category),
  ).toEqual(['ABOVE_THRESHOLD', 'TOOL_TOO_LONG']);
  expect(assetWarnings(asset(), category)).toEqual([]);
});

it('báo cáo: cuối kỳ bằng đầu kỳ cộng biến động, so đúng dấu với sổ cái', () => {
  const names = new Map([['pq', 'Phổ Quang']]);
  const flow = (
    kind: ReportFlowRow['kind'],
    cost: number,
    accumulated: number,
    assetClass: ReportFlowRow['assetClass'] = 'FIXED_ASSET',
  ): ReportFlowRow => ({
    branchId: 'pq',
    assetClass,
    invoiceFlag: 1,
    kind,
    cost,
    accumulated,
  });
  const rows = toReportRows(
    [
      flow('OPENING', 100, 20),
      flow('CHARGE', 0, 5),
      flow('ADJUST', 10, 0),
      flow('DECREASE', -40, -10),
      flow('INCREASE', 30, 0, 'TOOL'),
      flow('CHARGE', 0, 10, 'TOOL'),
    ],
    names,
  );
  expect(rows[0]).toMatchObject({
    charge: 5,
    closing: { cost: 70, accumulated: 15 },
  });
  const ledger = toLedgerCheck(
    rows,
    [
      {
        account: '211',
        branchId: 'pq',
        invoiceFlag: 1,
        posted: 70,
        pending: 0,
      },
      {
        account: '214',
        branchId: 'pq',
        invoiceFlag: 1,
        posted: -10,
        pending: -5,
      },
    ],
    names,
  );
  expect(
    ledger.map((r) => [
      r.account,
      r.register,
      r.posted,
      r.pending,
      r.difference,
    ]),
  ).toEqual([
    ['211', 70, 70, 0, 0],
    ['214', 15, 10, 5, 5],
    ['242', 20, 0, 0, 20],
  ]);
});

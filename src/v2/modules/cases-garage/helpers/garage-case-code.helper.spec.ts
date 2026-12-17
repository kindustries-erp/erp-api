import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';

import {
  garageCaseCodeBase,
  isOjCaseInput,
  nextGarageCaseCode,
} from './garage-case-code.helper';

const DEC_2026 = new Date('2026-12-17T05:00:00Z');

function manager(maxSeq: number | null, ojCategoryId: string | null = null) {
  const qb = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue({ seq: maxSeq }),
  };
  const m = {
    query: jest.fn().mockResolvedValue([]),
    getRepository: jest.fn().mockReturnValue({
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    }),
    findOne: jest.fn(async (entity: unknown) =>
      entity === ErpModuleCategory && ojCategoryId
        ? { id: ojCategoryId }
        : null,
    ),
  };
  return { m, qb };
}

describe('garageCaseCodeBase', () => {
  it('YYMM theo giờ VN: 31/12 23:30 giờ VN vẫn là tháng 12', () => {
    expect(garageCaseCodeBase(false, new Date('2026-12-31T16:30:00Z'))).toBe(
      'GR-PDV2612-',
    );
    expect(garageCaseCodeBase(false, new Date('2026-12-31T17:30:00Z'))).toBe(
      'GR-PDV2701-',
    );
  });

  it('xe ngoài OJ dùng tiền tố OJ, không dùng GN của KGara', () => {
    expect(garageCaseCodeBase(true, DEC_2026)).toBe('OJ-PDV2612-');
  });
});

describe('nextGarageCaseCode', () => {
  it('đầu tháng chưa có mã: -0001', async () => {
    const { m } = manager(null);
    await expect(nextGarageCaseCode(m as never, false, DEC_2026)).resolves.toBe(
      'GR-PDV2612-0001',
    );
  });

  it('nối tiếp số lớn nhất, 4 chữ số', async () => {
    const { m } = manager(41);
    await expect(nextGarageCaseCode(m as never, false, DEC_2026)).resolves.toBe(
      'GR-PDV2612-0042',
    );
  });

  it('chỉ xét mã đúng dạng <base>XXXX: mã -Copy1 không làm lệch số', async () => {
    const { m, qb } = manager(41);
    await nextGarageCaseCode(m as never, false, DEC_2026);
    const [, params] = qb.where.mock.calls[0] as [string, { pattern: string }];
    const re = new RegExp(params.pattern);
    expect(re.test('GR-PDV2612-0041')).toBe(true);
    expect(re.test('GR-PDV2612-0041-Copy1')).toBe(false);
    expect(re.test('GN-PDV2612-0041')).toBe(false);
    expect(re.test('VV-20261217-001')).toBe(false);
  });

  it('khóa advisory theo base trước khi đọc số lớn nhất', async () => {
    const { m, qb } = manager(1);
    await nextGarageCaseCode(m as never, true, DEC_2026);
    expect(m.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['OJ-PDV2612-'],
    );
    expect(m.query.mock.invocationCallOrder[0]).toBeLessThan(
      qb.getRawOne.mock.invocationCallOrder[0],
    );
  });
});

describe('isOjCaseInput', () => {
  it('phân loại OJ hoặc danh mục OJ là xe ngoài', async () => {
    const { m } = manager(null, 'cat-oj');
    await expect(
      isOjCaseInput(m as never, { classification: 'OJ' }),
    ).resolves.toBe(true);
    await expect(
      isOjCaseInput(m as never, { categoryId: 'cat-oj' }),
    ).resolves.toBe(true);
    await expect(
      isOjCaseInput(m as never, { categoryId: 'cat-x' }),
    ).resolves.toBe(false);
    await expect(isOjCaseInput(m as never, {})).resolves.toBe(false);
  });
});

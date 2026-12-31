import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DataSource } from 'typeorm';
import { CreateVatRateSettingDto } from './dto/vat-rate-setting.dto';
import { VatRateSettingsService } from './vat-rate-settings.service';

const make = (days: string[]) => {
  const rows = days.map((effectiveFrom, i) => ({
    id: `r${i}`,
    rate: '8.00',
    effectiveFrom,
    isDeleted: false,
  }));
  const m = {
    query: jest.fn(),
    find: jest.fn(async () => rows),
    create: jest.fn((_e: unknown, v: object) => ({ id: 'new', ...v })),
    save: jest.fn(async (v: object) => v),
  };
  const ds = {
    manager: m,
    transaction: (cb: (x: unknown) => unknown) => cb(m),
  };
  return {
    m,
    rows,
    svc: new VatRateSettingsService(ds as unknown as DataSource),
  };
};

describe('VatRateSettingsService', () => {
  it('thêm mức mới, ghi người tạo, trả thuế suất dạng số', async () => {
    const { svc, m } = make(['2025-07-01']);
    const res = await svc.create(
      { rate: 10, effectiveFrom: '2027-01-01' },
      'u1',
    );
    expect(res).toMatchObject({ rate: 10, effectiveFrom: '2027-01-01' });
    expect(m.save).toHaveBeenCalledWith(
      expect.objectContaining({ rate: '10.00', createdBy: 'u1' }),
    );
  });

  it('chặn trùng ngày khi thêm và khi sửa, sửa giữ nguyên ngày thì được', async () => {
    const { svc } = make(['2025-07-01', '2027-01-01']);
    await expect(
      svc.create({ rate: 10, effectiveFrom: '2027-01-01' }, null),
    ).rejects.toThrow('Ngày này đã có');
    await expect(
      svc.update('r0', { effectiveFrom: '2027-01-01' }, null),
    ).rejects.toThrow('Ngày này đã có');
    await expect(
      svc.update('r1', { rate: 8, effectiveFrom: '2027-01-01' }, null),
    ).resolves.toMatchObject({ rate: 8 });
  });

  it('xóa mềm, không cho xóa mức cuối cùng hoặc mức không tồn tại', async () => {
    const two = make(['2025-07-01', '2027-01-01']);
    await two.svc.remove('r1', 'u1');
    expect(two.rows[1]).toMatchObject({ isDeleted: true, updatedBy: 'u1' });
    await expect(two.svc.remove('nope', null)).rejects.toThrow('không tồn tại');
    await expect(make(['2025-07-01']).svc.remove('r0', null)).rejects.toThrow(
      'ít nhất một mức',
    );
  });

  it.each([
    [{ rate: 9, effectiveFrom: '2027-01-01' }],
    [{ rate: 10, effectiveFrom: '2027-02-31' }],
    [{ rate: 10, effectiveFrom: '2027-01-01T00:00:00Z' }],
  ])('DTO từ chối %j', async (body) => {
    const errors = await validate(
      plainToInstance(CreateVatRateSettingDto, body),
    );
    expect(errors).toHaveLength(1);
  });
});

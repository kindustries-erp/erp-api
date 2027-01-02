import type { DataSource } from 'typeorm';
import { SEED_SETTINGS } from '@/migrations/20270102100000-create-payroll-finance';
import type { StatutorySettings } from '@/v2/core/engines/payroll';
import { PayrollSettingService } from './payroll-setting.service';

const rules = SEED_SETTINGS[0].rules as StatutorySettings;
const AT = '2027-01-02T03:04:05.678Z';

function setup(found: Record<string, unknown> | null) {
  const saved: Record<string, unknown>[] = [];
  const m = {
    findOne: () => Promise.resolve(found),
    create: (_e: unknown, row: object) => ({ ...row }),
    save: (row: Record<string, unknown>) => {
      saved.push(row);
      return Promise.resolve({ id: 's1', ...row });
    },
  };
  return {
    saved,
    service: new PayrollSettingService({
      manager: m,
      transaction: (run: (x: unknown) => unknown) => run(m),
    } as unknown as DataSource),
  };
}

describe('PayrollSettingService', () => {
  it('sửa bộ mức đã duyệt thì mất duyệt', async () => {
    const { service, saved } = setup({ id: 's1', approvedAt: new Date() });
    await service.save('2027-02', rules, ' theo NĐ ', 'u1');
    expect(saved[0]).toMatchObject({
      approvedAt: null,
      approvedBy: null,
      note: 'theo NĐ',
    });
  });

  it('biểu thuế sai thứ tự thì không lưu', async () => {
    const { service, saved } = setup(null);
    const brackets = [
      { upTo: 10, rate: 5 },
      { upTo: 5, rate: 10 },
      { upTo: null, rate: 20 },
    ];
    await expect(
      service.save('2027-02', { ...rules, brackets }, null, null),
    ).rejects.toThrow('tăng dần');
    expect(saved).toEqual([]);
  });

  it('chỉ duyệt đúng bản đang xem', async () => {
    const row = { id: 's1', updatedAt: new Date(AT) };
    await expect(
      setup(row).service.approve('s1', '2027-01-01T00:00:00Z', 'u1'),
    ).rejects.toThrow('vừa được sửa');
    const { service, saved } = setup(row);
    await service.approve('s1', AT, 'u1');
    expect(saved[0]).toMatchObject({
      approvedBy: 'u1',
      approvedAt: expect.any(Date) as Date,
    });
  });
});

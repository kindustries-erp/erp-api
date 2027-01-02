import type { DataSource } from 'typeorm';
import { type ItemInput, PayrollItemService } from './payroll-item.service';

function setup(latest: string | null = null) {
  const writes: { text: string; params: unknown[] }[] = [];
  const m = {
    query: (text: string, params: unknown[] = []) => {
      if (/INSERT|DELETE/.test(text)) writes.push({ text, params });
      if (text.includes('max(period)'))
        return Promise.resolve([{ month: latest }]);
      if (text.includes('FROM payroll_profiles_finance'))
        return Promise.resolve([
          { employeeId: 'a', branchId: 'dt' },
          { employeeId: 'b', branchId: 'lvl' },
        ]);
      return Promise.resolve([]);
    },
  };
  const service = new PayrollItemService({
    transaction: (run: (x: unknown) => unknown) => run(m),
  } as unknown as DataSource);
  const save = (items: ItemInput[]) =>
    service.save('2027-02', 'dt', items, 'u');
  return { save, writes };
}
const bonus = (over: Partial<ItemInput> = {}): ItemInput => ({
  employeeId: 'a',
  kind: 'BONUS',
  amount: 5,
  ...over,
});

describe('PayrollItemService', () => {
  it('ghi đè số tiền, 0 là xóa', async () => {
    const { save, writes } = setup();
    await expect(
      save([bonus(), bonus({ kind: 'ADVANCE', amount: 0 })]),
    ).resolves.toEqual({ saved: 1, removed: 1 });
    expect(writes[0].params).toEqual(['2027-02-01', ['a'], ['ADVANCE']]);
    expect(writes[1].text).toContain('ON CONFLICT (employee_id, period, kind)');
    expect(writes[1].params.slice(2, 6)).toEqual([
      ['a'],
      ['BONUS'],
      [5],
      [null],
    ]);
  });

  it('chặn người do nơi khác trả, khoản gửi trùng và tháng đã chốt', async () => {
    const { save, writes } = setup();
    await expect(save([bonus({ employeeId: 'b' })])).rejects.toThrow(
      'chưa có hồ sơ lương ở chi nhánh này',
    );
    await expect(save([bonus(), bonus()])).rejects.toThrow('hai lần');
    expect(writes).toEqual([]);
    await expect(setup('2027-02').save([bonus()])).rejects.toThrow('Đã chốt');
  });
});

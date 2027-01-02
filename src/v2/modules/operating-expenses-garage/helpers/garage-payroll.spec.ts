import {
  assertNotAutoPayroll,
  garagePayroll,
  payrollMonths,
} from './garage-payroll';

/** Câu đầu tìm chi nhánh Garage, câu sau đọc lương đã chốt. */
const db = (rows: { period: string; amount: number }[] = []) => {
  const query = jest.fn();
  query.mockImplementation((sql: string) =>
    Promise.resolve(
      sql.includes('branches_management')
        ? [{ id: 'pq', name: 'Phổ Quang' }]
        : rows,
    ),
  );
  return { query };
};
const staff = (periodYear: number, periodMonth: number) => ({
  categoryKey: 'NHAN_SU',
  periodYear,
  periodMonth,
});

describe('chi phí nhân sự Garage từ lương', () => {
  it('chỉ hỏi từ 02/2027; trước đó giữ số nhập tay', async () => {
    const m = db();
    expect(await garagePayroll(m, '2026-01', '2027-01')).toEqual([]);
    expect(m.query).not.toHaveBeenCalled();
    await garagePayroll(m, '2027-01', '2027-12');
    expect(m.query).toHaveBeenLastCalledWith(expect.any(String), [
      '2027-02-01',
      '2027-12-01',
      'pq',
    ]);
  });

  it('chặn nhập tay tháng đã chốt, tháng chưa chốt và loại khác thì cho', async () => {
    const locked = db([{ period: '2027-02', amount: 5 }]);
    await expect(assertNotAutoPayroll(locked, staff(2027, 2))).rejects.toThrow(
      'lấy từ bảng lương',
    );
    await expect(
      assertNotAutoPayroll(db(), staff(2027, 3)),
    ).resolves.toBeUndefined();
    await expect(
      assertNotAutoPayroll(locked, { ...staff(2027, 2), categoryKey: 'KHAC' }),
    ).resolves.toBeUndefined();
  });

  it('hỏi một lần cho cả chuỗi lặp', async () => {
    const m = db([{ period: '2027-02', amount: 5 }]);
    const months = await payrollMonths(m, 'NHAN_SU', [
      { year: 2027, month: 3 },
      { year: 2027, month: 2 },
    ]);
    expect([...months]).toEqual(['2027-02']);
    expect(m.query).toHaveBeenCalledTimes(2);
  });
});

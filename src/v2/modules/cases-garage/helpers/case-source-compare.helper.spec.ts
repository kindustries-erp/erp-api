import {
  CASE_SOURCE_FIELDS,
  countBaselineDiff,
  diffBaseline,
  LINE_SOURCE_FIELDS,
  normalizeSource,
  sourceDifferences,
} from './case-source-compare.helper';

describe('đối chiếu field báo giá với nguồn KGara', () => {
  it('đọc số có dấu phẩy hàng nghìn', () => {
    expect(normalizeSource('number', '103,942')).toBe(103942);
    expect(normalizeSource('number', ' 1,234,567.5 ')).toBe(1234567.5);
    expect(normalizeSource('number', '')).toBeNull();
    expect(normalizeSource('number', '12a')).toBeNull();
    expect(normalizeSource('number', '1,2')).toBeNull();
  });

  const raw = { SoKM: '103,942', TenLaiXe: '  An  ', TienFeedback: 0 };
  const stored = {
    odometerKm: 103942,
    driverName: 'An',
    generalCommissionAmount: 0,
    isInsuranceVehicle: false,
  };

  it('khớp thì không báo', () => {
    expect(sourceDifferences(CASE_SOURCE_FIELDS, stored, raw)).toEqual([]);
  });

  it('báo số km bị đọc thành trống và số 0 bị mất', () => {
    expect(
      sourceDifferences(
        CASE_SOURCE_FIELDS,
        { ...stored, odometerKm: null, generalCommissionAmount: null },
        raw,
      ),
    ).toEqual(['odometerKm', 'generalCommissionAmount']);
  });

  it('so dòng: số lưu dạng chuỗi, khóa dự phòng, không khớp dòng thô thì phải trống', () => {
    const line = {
      print_group_name: 'Sơn',
      is_insurance: false,
      insurance_approved_amount: '0.00',
      total_cost: '1500000.00',
      cost_allocation_type: null,
    };
    const rawLine = {
      NhomInName: 'Sơn',
      CoBaoHiemChiTiet: false,
      TienBaoHiemDuyet: 0,
      tongVon: 1500000,
    };
    expect(sourceDifferences(LINE_SOURCE_FIELDS, line, rawLine)).toEqual([]);
    expect(sourceDifferences(LINE_SOURCE_FIELDS, line, undefined)).toEqual([
      'print_group_name',
      'is_insurance',
      'insurance_approved_amount',
      'total_cost',
    ]);
  });
});

describe('so mốc trước và sau backfill', () => {
  const before = [
    { id: 'a', cols: { note: '1', status: '2' } },
    { id: 'b', cols: { note: '3', status: '4' } },
  ];

  it('cột mới do migration không tính là lệch', () => {
    const diff = diffBaseline(
      before,
      before.map((r) => ({ id: r.id, cols: { ...r.cols, added_col: '9' } })),
    );
    expect(diff.newColumns).toEqual(['added_col']);
    expect(countBaselineDiff(diff)).toBe(0);
  });

  it('báo ô đổi, dòng mất, dòng thêm', () => {
    const diff = diffBaseline(before, [
      { id: 'a', cols: { note: 'x', status: '2' } },
      { id: 'c', cols: { note: '1', status: '2' } },
    ]);
    expect(diff).toMatchObject({
      added: ['c'],
      removed: ['b'],
      changed: { note: ['a'] },
    });
    expect(countBaselineDiff(diff)).toBe(3);
  });
});

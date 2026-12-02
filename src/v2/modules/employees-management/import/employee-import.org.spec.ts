import { resolveImportOrg } from './employee-import.org';

describe('resolveImportOrg', () => {
  it('khớp phòng ban theo tên/viết tắt và hình thức theo ô riêng', () => {
    const r = resolveImportOrg(5, {
      department: 'Phòng dịch vụ',
      employmentType: 'Thử việc',
      jobTitle: 'CVDV',
    });
    expect(r.fields).toEqual({
      department: 'SERVICE',
      employmentType: 'PROBATION',
    });
    expect(r.issues).toEqual([]);
  });

  it('ô hình thức trống → đoán từ chức vụ "HỌC VIỆC ..."', () => {
    const r = resolveImportOrg(6, {
      department: null,
      employmentType: null,
      jobTitle: 'HỌC VIỆC CVDV',
    });
    expect(r.fields).toEqual({ employmentType: 'APPRENTICE' });
  });

  it('ô hình thức ghi rõ thắng chức vụ', () => {
    const r = resolveImportOrg(6, {
      department: null,
      employmentType: 'Chính thức',
      jobTitle: 'HỌC VIỆC CVDV',
    });
    expect(r.fields.employmentType).toBe('OFFICIAL');
  });

  it('không khớp danh mục → cảnh báo, để trống, giữ giá trị gốc', () => {
    const r = resolveImportOrg(7, {
      department: 'Phòng bí mật',
      employmentType: 'Cộng tác',
      jobTitle: null,
    });
    expect(r.fields).toEqual({});
    expect(r.extraRaw).toEqual({
      department: 'Phòng bí mật',
      employmentType: 'Cộng tác',
    });
    expect(r.issues.map((i) => [i.key, i.severity])).toEqual([
      ['department', 'warning'],
      ['employmentType', 'warning'],
    ]);
  });

  it('không ghi hình thức, chức vụ không có học việc / thử việc → mặc định Chính thức', () => {
    expect(
      resolveImportOrg(8, {
        department: null,
        employmentType: null,
        jobTitle: 'KTV sơn',
      }),
    ).toEqual({
      fields: { employmentType: 'OFFICIAL' },
      extraRaw: {},
      issues: [],
    });
    expect(
      resolveImportOrg(9, {
        department: null,
        employmentType: null,
        jobTitle: null,
      }).fields.employmentType,
    ).toBe('OFFICIAL');
  });
});

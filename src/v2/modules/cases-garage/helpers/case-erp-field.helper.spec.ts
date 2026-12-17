import {
  buildErpFieldWrite,
  CASE_ERP_FIELD_KEYS,
} from './case-erp-field.helper';
import { CASE_OVERRIDABLE_KEYS } from './case-override.keys';
import { KGARA_CASE_FIELD_MAP } from './kgara-case.field-map';
import { mapForward } from './kgara-field-map.engine';

const current = {
  sourceSnapshot: {
    classification: 'SUA_CHUA',
    excludeFromDebt: false,
    licensePlate: '51A-00001',
  },
  overrides: { classification: true, licensePlate: true } as Record<
    string,
    true
  >,
};

describe('buildErpFieldWrite', () => {
  it('ghi cột hiệu lực, cập nhật snapshot và gỡ override của field ERP', () => {
    const out = buildErpFieldWrite(
      { classification: 'OJ', excludeFromDebt: true },
      current,
    );
    expect(out.values).toEqual({ classification: 'OJ', excludeFromDebt: true });
    expect(out.sourceSnapshot).toEqual({
      classification: 'OJ',
      excludeFromDebt: true,
      licensePlate: '51A-00001',
    });
    expect(out.overrides).toEqual({ licensePlate: true });
  });

  it('bỏ qua field không phải field ERP và giá trị không gửi', () => {
    const out = buildErpFieldWrite(
      { licensePlate: '51A-99999', internalNotes: undefined },
      current,
    );
    expect(out.values).toEqual({});
    expect(out.sourceSnapshot).toEqual(current.sourceSnapshot);
    expect(out.overrides).toEqual(current.overrides);
  });

  it('không sửa object đầu vào', () => {
    const before = JSON.stringify(current);
    buildErpFieldWrite({ classification: null }, current);
    expect(JSON.stringify(current)).toBe(before);
  });

  it('giữ null khi bỏ phân loại; ghi chú trống thành null', () => {
    const out = buildErpFieldWrite(
      {
        classification: null,
        categoryId: null,
        classificationManuallyCleared: true,
        internalNotes: '   ',
      },
      current,
    );
    expect(out.values).toEqual({
      classification: null,
      categoryId: null,
      classificationManuallyCleared: true,
      internalNotes: null,
    });
  });

  it('chịu được snapshot và overrides rỗng', () => {
    const out = buildErpFieldWrite(
      { internalNotes: ' gọi lại khách ' },
      { sourceSnapshot: null, overrides: null },
    );
    expect(out.values).toEqual({ internalNotes: 'gọi lại khách' });
    expect(out.sourceSnapshot).toEqual({ internalNotes: 'gọi lại khách' });
    expect(out.overrides).toEqual({});
  });

  it('snapshot trùng giá trị projector chiếu lại sau khi V1 nhận cùng giá trị', () => {
    const input = {
      classification: ' KHACH_LE ',
      categoryId: '00000000-0000-4000-8000-000000000001',
      classificationManuallyCleared: false,
      excludeFromReports: true,
      excludeFromDebt: false,
      internalNotes: '',
    };
    const v1 = Object.fromEntries(
      KGARA_CASE_FIELD_MAP.filter((e) => CASE_ERP_FIELD_KEYS.has(e.to)).map(
        (e) => [e.from, (input as Record<string, unknown>)[e.to]],
      ),
    );
    const out = buildErpFieldWrite(input, current);
    expect(out.values).toEqual(
      mapForward(
        KGARA_CASE_FIELD_MAP.filter((e) => CASE_ERP_FIELD_KEYS.has(e.to)),
        v1,
      ),
    );
  });

  it('mọi field ERP đều có trong từ điển KGara và là field sửa được', () => {
    const mapped = new Set(KGARA_CASE_FIELD_MAP.map((e) => e.to));
    for (const key of CASE_ERP_FIELD_KEYS) {
      expect(mapped.has(key)).toBe(true);
      expect(CASE_OVERRIDABLE_KEYS.has(key)).toBe(true);
    }
    expect(CASE_ERP_FIELD_KEYS.size).toBe(6);
  });
});

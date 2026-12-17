import { CaseConfigQueryService } from './case-config-query.service';

const def = (id: string, code: string) => ({
  id,
  code,
  name: code,
  fieldType: 'TEXT',
  options: null,
  isRequired: false,
  isActive: true,
  sortOrder: 0,
});

const setup = (defs: unknown[] = [], values: unknown[] = []) => {
  const categories = {
    find: jest.fn().mockResolvedValue([
      {
        id: 'k1',
        code: 'OJ',
        name: 'Xe ngoài',
        semanticKey: 'OJ',
        isActive: false,
        defaultDebitAccountId: 'secret',
      },
    ]),
  };
  const defRepo = { find: jest.fn().mockResolvedValue(defs) };
  const valueRepo = { find: jest.fn().mockResolvedValue(values) };
  const service = new CaseConfigQueryService(
    categories as never,
    defRepo as never,
    valueRepo as never,
  );
  return { service, categories, defRepo, valueRepo };
};

describe('CaseConfigQueryService', () => {
  it('chỉ đọc cấu hình GARAGE_CASE chưa xóa, không phải hệ thống', async () => {
    const { service, categories, defRepo } = setup();
    await service.configOptions();
    expect(categories.find.mock.calls[0][0].where).toEqual({
      moduleKey: 'GARAGE_CASE',
      isDeleted: false,
    });
    expect(defRepo.find.mock.calls[0][0].where).toEqual({
      isGlobal: true,
      moduleKeyGlobal: 'GARAGE_CASE',
      isDeleted: false,
      isSystem: false,
    });
  });

  it('giữ mục đã tắt, bỏ trường có cột riêng, không lộ field entity thừa', async () => {
    const { service } = setup([
      def('d1', 'mau_son'),
      def('d2', 'excludeFromDebt'),
      def('d3', 'category_id'),
    ]);
    const result = await service.configOptions();
    expect(result.categories[0]).toEqual({
      id: 'k1',
      code: 'OJ',
      name: 'Xe ngoài',
      nameEn: null,
      description: null,
      semanticKey: 'OJ',
      isActive: false,
    });
    expect(result.attributeDefs.map((d) => [d.id, d.options])).toEqual([
      ['d1', []],
    ]);
  });

  it('customAttributes: khóa theo id định nghĩa, bỏ định nghĩa không hợp lệ và giá trị rỗng', async () => {
    const { service, valueRepo } = setup(
      [def('d1', 'mau_son'), def('d4', 'ghi_chu')],
      [
        { attrDefId: 'd1', valueText: 'đỏ' },
        { attrDefId: 'd4', valueText: null },
        { attrDefId: 'đã-xóa', valueText: 'x' },
      ],
    );
    await expect(service.customAttributes('c1')).resolves.toEqual({ d1: 'đỏ' });
    expect(valueRepo.find.mock.calls[0][0].where).toEqual({
      entityType: 'GARAGE_CASE',
      entityId: 'c1',
    });
  });

  it('lỗi truy vấn được ném ra, không trả rỗng', async () => {
    const { service, valueRepo } = setup();
    valueRepo.find.mockRejectedValue(new Error('db'));
    await expect(service.customAttributes('c1')).rejects.toThrow('db');
  });
});

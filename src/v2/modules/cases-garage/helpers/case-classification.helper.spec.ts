import { NotFoundException } from '@nestjs/common';
import { resolveClassification } from './case-classification.helper';

const cat = (over: Record<string, unknown>) => ({
  id: 'c1',
  code: 'SUA_CHUA',
  semanticKey: null,
  isDeleted: false,
  ...over,
});

const manager = (found: unknown) => {
  const findOne = jest.fn().mockResolvedValue(found);
  return { findOne, m: { findOne } as never };
};

describe('resolveClassification', () => {
  it('không gửi gì thì không đụng phân loại', async () => {
    const { m, findOne } = manager(null);
    await expect(resolveClassification(m, {}, 'c1')).resolves.toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('chọn danh mục thì mã lấy theo danh mục', async () => {
    const { m } = manager(cat({}));
    await expect(
      resolveClassification(
        m,
        { categoryId: 'c1', classification: 'KHAC' },
        null,
      ),
    ).resolves.toEqual({
      categoryId: 'c1',
      classification: 'SUA_CHUA',
      classificationManuallyCleared: false,
    });
  });

  it('danh mục OJ nhận theo semanticKey hoặc mã cũ', async () => {
    for (const over of [
      { code: 'XE_NGOAI', semanticKey: 'OJ' },
      { code: 'OJ_NGOAI' },
    ]) {
      const { m } = manager(cat(over));
      const out = await resolveClassification(m, { categoryId: 'c1' }, null);
      expect(out?.classification).toBe('OJ');
    }
  });

  it('danh mục không tồn tại hoặc đã xóa thì 404', async () => {
    for (const found of [null, cat({ isDeleted: true })]) {
      const { m } = manager(found);
      await expect(
        resolveClassification(m, { categoryId: 'c1' }, 'khac'),
      ).rejects.toThrow(NotFoundException);
    }
  });

  it('phiếu đang dùng danh mục đã xóa vẫn lưu lại được', async () => {
    const { m } = manager(cat({ isDeleted: true }));
    await expect(
      resolveClassification(m, { categoryId: 'c1' }, 'c1'),
    ).resolves.toMatchObject({ categoryId: 'c1' });
  });

  it('chọn theo mã: đổi OJ_NGOAI thành OJ; chưa có danh mục thì bỏ danh mục cũ', async () => {
    const { m } = manager(null);
    await expect(
      resolveClassification(m, { classification: ' OJ_NGOAI ' }, 'cu'),
    ).resolves.toEqual({
      categoryId: null,
      classification: 'OJ',
      classificationManuallyCleared: false,
    });
  });

  it('categoryId trống kèm mã thì theo mã', async () => {
    const { m } = manager(cat({ id: 'c2', code: 'KHAC' }));
    await expect(
      resolveClassification(
        m,
        { categoryId: null, classification: 'KHAC' },
        'c1',
      ),
    ).resolves.toMatchObject({ categoryId: 'c2', classification: 'KHAC' });
  });

  it('gửi trống là chủ động bỏ phân loại', async () => {
    const { m } = manager(null);
    for (const input of [
      { categoryId: null },
      { classification: '' },
      { categoryId: null, classification: null },
    ]) {
      await expect(resolveClassification(m, input, 'c1')).resolves.toEqual({
        categoryId: null,
        classification: null,
        classificationManuallyCleared: true,
      });
    }
  });
});

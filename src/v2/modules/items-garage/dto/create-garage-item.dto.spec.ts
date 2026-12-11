import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateGarageItemDto } from './create-garage-item.dto';
import { UpdateGarageItemDto } from './update-garage-item.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const create = (body: unknown) =>
  pipe.transform(body, {
    type: 'body',
    metatype: CreateGarageItemDto,
  } as ArgumentMetadata);
const update = (body: unknown) =>
  pipe.transform(body, {
    type: 'body',
    metatype: UpdateGarageItemDto,
  } as ArgumentMetadata);

describe('CreateGarageItemDto / UpdateGarageItemDto: unitPrice', () => {
  const base = { itemCode: 'DV-1', itemName: 'Thay dầu' };

  it('nhận đơn giá không âm, tối đa 2 số lẻ; không gửi thì bỏ trống', async () => {
    await expect(create({ ...base, unitPrice: 150000.5 })).resolves.toEqual(
      expect.objectContaining({ unitPrice: 150000.5 }),
    );
    await expect(create({ ...base, unitPrice: 0 })).resolves.toEqual(
      expect.objectContaining({ unitPrice: 0 }),
    );
    const dto = (await create(base)) as CreateGarageItemDto;
    expect(dto.unitPrice).toBeUndefined();
  });

  it('cập nhật nhận null để xóa giá', async () => {
    await expect(update({ unitPrice: null })).resolves.toEqual(
      expect.objectContaining({ unitPrice: null }),
    );
  });

  it('từ chối giá âm, quá 2 số lẻ, quá trần hoặc không phải số', async () => {
    for (const unitPrice of [-1, 1.234, 1e13, '1000']) {
      await expect(create({ ...base, unitPrice })).rejects.toThrow();
    }
  });
});

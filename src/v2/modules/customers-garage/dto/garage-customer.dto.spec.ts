import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import {
  CreateGarageCustomerDto,
  UpdateGarageCustomerDto,
} from './garage-customer.dto';

const errorsOf = (cls: new () => object, body: object) =>
  validateSync(plainToInstance(cls, body)).map((e) => e.property);

describe('CreateGarageCustomerDto.phone', () => {
  it('không gửi, "" hoặc null đều hợp lệ (khách chưa có SĐT); "" thành null', () => {
    expect(errorsOf(CreateGarageCustomerDto, { name: 'An' })).toEqual([]);
    expect(
      errorsOf(CreateGarageCustomerDto, { name: 'An', phone: null }),
    ).toEqual([]);
    const dto = plainToInstance(CreateGarageCustomerDto, {
      name: 'An',
      phone: '  ',
    });
    expect(dto.phone).toBeNull();
    expect(validateSync(dto)).toHaveLength(0);
  });

  it('có SĐT thì chuẩn hóa về 84 và vẫn bắt đúng định dạng', () => {
    const dto = plainToInstance(CreateGarageCustomerDto, {
      name: 'An',
      phone: '0912 345 678',
    });
    expect(dto.phone).toBe('84912345678');
    expect(
      errorsOf(CreateGarageCustomerDto, { name: 'An', phone: '0912' }),
    ).toEqual(['phone']);
  });

  it('Update cho phép xóa SĐT bằng null', () => {
    expect(errorsOf(UpdateGarageCustomerDto, { phone: null })).toEqual([]);
  });
});

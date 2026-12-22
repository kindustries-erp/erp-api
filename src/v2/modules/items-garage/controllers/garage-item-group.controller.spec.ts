import { PATH_METADATA } from '@nestjs/common/constants';
import { ItemsGarageModule } from '../items-garage.module';
import { GarageItemGroupService } from '../services/garage-item-group.service';
import { GarageItemController } from './garage-item.controller';
import { GarageItemGroupController } from './garage-item-group.controller';

describe('GarageItemGroupController', () => {
  const service = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const controller = new GarageItemGroupController(
    service as unknown as GarageItemGroupService,
  );

  it('chuyển từng lệnh xuống service với id và DTO', async () => {
    const query = { page: 1 };
    const dto = { groupCode: 'VT-PT', groupName: 'Phụ tùng' };

    await controller.findAll(query);
    await controller.findOne('id-1');
    await controller.create(dto);
    await controller.update('id-1', { groupName: 'Mới' });
    await controller.remove('id-1');

    expect(service.findAll).toHaveBeenCalledWith(query);
    expect(service.findOne).toHaveBeenCalledWith('id-1');
    expect(service.create).toHaveBeenCalledWith(dto);
    expect(service.update).toHaveBeenCalledWith('id-1', { groupName: 'Mới' });
    expect(service.remove).toHaveBeenCalledWith('id-1');
  });

  it('dùng route api/v2/items-garage/groups và đăng ký trước controller mã hàng', () => {
    expect(Reflect.getMetadata(PATH_METADATA, GarageItemGroupController)).toBe(
      'api/v2/items-garage/groups',
    );
    const controllers = Reflect.getMetadata(
      'controllers',
      ItemsGarageModule,
    ) as unknown[];
    expect(controllers.indexOf(GarageItemGroupController)).toBeLessThan(
      controllers.indexOf(GarageItemController),
    );
  });
});

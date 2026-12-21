import { Injectable } from '@nestjs/common';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import {
  CreateGarageCustomerDto,
  QueryGarageCustomerDto,
  UpdateGarageCustomerDto,
} from './dto/garage-customer.dto';
import type { GarageCustomerType } from './enums/garage-customer-type.enum';
import { toGarageCustomerResponse } from './helpers/garage-customer.mapper';
import { GarageCustomerCommandService } from './services/garage-customer-command.service';
import { GarageCustomerQueryService } from './services/garage-customer-query.service';
import { GarageCustomerVehiclesService } from './services/garage-customer-vehicles.service';

/**
 * Facade của controller: đọc ở query service, ghi ở command service.
 * Danh sách trả `{ items, pagination }`; bản ghi đơn trả `{ message?, data }` như các module v2 khác.
 */
@Injectable()
export class GarageCustomersService {
  constructor(
    private readonly query: GarageCustomerQueryService,
    private readonly command: GarageCustomerCommandService,
    private readonly vehicles: GarageCustomerVehiclesService,
  ) {}

  async findAll(dto: QueryGarageCustomerDto) {
    const page = await this.query.findAll(dto);
    return toPaginatedResult(
      page.items.map(toGarageCustomerResponse),
      page.page,
      page.pageSize,
      page.total,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
    );
  }

  async suggest(q: string, limit?: number, customerType?: GarageCustomerType) {
    const rows = await this.query.suggest(q, limit, customerType);
    return { data: rows.map(toGarageCustomerResponse) };
  }

  async lookup(phone: string) {
    const row = await this.query.lookup(phone);
    return { data: row ? toGarageCustomerResponse(row) : null };
  }

  async findOne(id: string) {
    return { data: toGarageCustomerResponse(await this.query.findOne(id)) };
  }

  /** 404 khi khách không tồn tại hoặc đã xóa. */
  async findVehicles(id: string) {
    await this.query.findOne(id);
    return { data: await this.vehicles.findByCustomer(id) };
  }

  async create(dto: CreateGarageCustomerDto, actorId?: string) {
    const row = await this.command.create(dto, actorId);
    return {
      message: 'Đã thêm khách hàng',
      data: toGarageCustomerResponse(row),
    };
  }

  async update(id: string, dto: UpdateGarageCustomerDto, actorId?: string) {
    const row = await this.command.update(id, dto, actorId);
    return {
      message: 'Đã cập nhật khách hàng',
      data: toGarageCustomerResponse(row),
    };
  }

  async remove(id: string, actorId?: string) {
    await this.command.softDelete(id, actorId);
    return { message: 'Đã xóa khách hàng' };
  }
}

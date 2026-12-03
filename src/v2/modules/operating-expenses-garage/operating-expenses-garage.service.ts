import { Injectable, NotFoundException } from '@nestjs/common';

import { toPaginatedResult } from '@/common/utils/paginated-result';
import { ApplyRecurringOperatingExpenseGarageDto } from './dto/apply-recurring-operating-expense-garage.dto';
import { CreateOperatingExpenseGarageDto } from './dto/create-operating-expense-garage.dto';
import { QueryOperatingExpenseGarageDto } from './dto/query-operating-expense-garage.dto';
import { UpdateOperatingExpenseGarageDto } from './dto/update-operating-expense-garage.dto';
import { OperatingExpenseGarage } from './entities/operating-expense-garage.entity';
import { toOperatingExpenseGarageResponse } from './helpers/operating-expense-garage.mapper';
import { SyncOperatingExpensesGarageDto } from './dto/sync-operating-expenses-garage.dto';
import { OperatingExpenseGarageProjectorService } from './services/operating-expense-garage-projector.service';
import { OperatingExpenseGarageCommandService } from './services/operating-expense-garage-command.service';
import { OperatingExpenseGarageQueryService } from './services/operating-expense-garage-query.service';
import { OperatingExpenseGarageRecurrenceService } from './services/operating-expense-garage-recurrence.service';

/** Facade opex garage V2: điều phối query/command/recurrence, luôn trả response DTO, không lộ entity. */
@Injectable()
export class OperatingExpensesGarageService {
  constructor(
    private readonly query: OperatingExpenseGarageQueryService,
    private readonly command: OperatingExpenseGarageCommandService,
    private readonly recurrence: OperatingExpenseGarageRecurrenceService,
    private readonly projector: OperatingExpenseGarageProjectorService,
  ) {}

  async findAll(dto: QueryOperatingExpenseGarageDto, branchId?: string) {
    const page = await this.query.findAll(dto, branchId);
    const branches = await this.query.findBranches(page.items);
    return toPaginatedResult(
      page.items.map((item) =>
        toOperatingExpenseGarageResponse(item, branches),
      ),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
    branchId?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
      branchId,
    );
  }

  async findOne(id: string) {
    return {
      message: 'Lấy thông tin thành công',
      data: await this.toResponse(await this.requireById(id)),
    };
  }

  /** Bản chụp trước khi ghi, cho audit (`req.beforeSnapshot`). */
  async snapshot(id: string) {
    return this.toResponse(await this.requireById(id));
  }

  /** Tạo; nếu có lặp tháng kèm hạn thì trải luôn các tháng sau (giống V1). */
  async create(dto: CreateOperatingExpenseGarageDto, actorId?: string) {
    const created = await this.command.create(dto, actorId);
    if (
      created.recurrenceType &&
      created.recurrenceUntilYear &&
      created.recurrenceUntilMonth
    ) {
      await this.recurrence.apply(
        created,
        { scope: 'this_and_future' },
        actorId,
      );
    }
    return {
      message: 'Tạo thành công',
      data: await this.toResponse(await this.requireById(created.id)),
    };
  }

  async update(
    id: string,
    dto: UpdateOperatingExpenseGarageDto,
    actorId?: string,
  ) {
    await this.command.update(await this.requireById(id), dto, actorId);
    return {
      message: 'Cập nhật thành công',
      data: await this.toResponse(await this.requireById(id)),
    };
  }

  async applyRecurring(
    id: string,
    dto: ApplyRecurringOperatingExpenseGarageDto,
    actorId?: string,
  ) {
    const result = await this.recurrence.apply(
      await this.requireById(id),
      dto,
      actorId,
    );
    return {
      message: 'Áp dụng lặp tháng thành công',
      data: {
        ...result,
        item: await this.toResponse(await this.requireById(id)),
      },
    };
  }

  async remove(id: string, actorId?: string) {
    await this.command.softDelete(await this.requireById(id), actorId);
    return { message: 'Xóa thành công', data: { id } };
  }

  /** Đồng bộ lại V1 → V2 (bù các lần V1 ghi không qua hook: script, SQL tay). */
  async sync(dto: SyncOperatingExpensesGarageDto) {
    const toPeriod = (raw?: string) =>
      raw
        ? { year: Number(raw.slice(0, 4)), month: Number(raw.slice(5, 7)) }
        : undefined;
    const result = await this.projector.syncAll({
      from: toPeriod(dto.periodFrom),
      to: toPeriod(dto.periodTo),
    });
    return { message: 'Đồng bộ thành công', data: result };
  }

  private async requireById(id: string): Promise<OperatingExpenseGarage> {
    const entity = await this.query.findById(id);
    if (!entity) {
      throw new NotFoundException(`Chi phí vận hành ${id} không tồn tại`);
    }
    return entity;
  }

  private async toResponse(entity: OperatingExpenseGarage) {
    const branches = await this.query.findBranches([entity]);
    return toOperatingExpenseGarageResponse(entity, branches);
  }
}

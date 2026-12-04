import { CreateOperatingExpenseGarageDto } from '../dto/create-operating-expense-garage.dto';
import {
  OpexBranchDto,
  OperatingExpenseGarageResponseDto,
} from '../dto/operating-expense-garage-response.dto';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';

/** `MM/YYYY`, cùng định dạng cột kỳ của V1. */
export function formatOpexPeriod(year: number, month: number): string {
  return `${String(month).padStart(2, '0')}/${year}`;
}

/**
 * Entity → response DTO. Hàm thuần, không gọi DB.
 * `branches`: chi nhánh đã nạp sẵn theo id; id không có trong map (đã xóa) bị bỏ khỏi `branches`.
 */
export function toOperatingExpenseGarageResponse(
  entity: OperatingExpenseGarage,
  branches: ReadonlyMap<string, OpexBranchDto> = new Map(),
): OperatingExpenseGarageResponseDto {
  const branchIds = entity.branchIds ?? [];
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    periodYear: entity.periodYear,
    periodMonth: entity.periodMonth,
    period: formatOpexPeriod(entity.periodYear, entity.periodMonth),
    periodStart: entity.periodStart,
    categoryKey: entity.categoryKey,
    categoryName: entity.categoryName,
    costGroup: entity.costGroup,
    amount: entity.amount ?? '0.00',
    ojAmount: entity.ojAmount ?? '0.00',
    note: entity.note ?? undefined,
    recurrenceType: entity.recurrenceType ?? undefined,
    recurrenceUntilYear: entity.recurrenceUntilYear ?? undefined,
    recurrenceUntilMonth: entity.recurrenceUntilMonth ?? undefined,
    recurrenceAnchorId: entity.recurrenceAnchorId ?? undefined,
    source: entity.source,
    sourceCashflowVoucherId: entity.sourceCashflowVoucherId ?? undefined,
    isReadOnly: !!entity.sourceCashflowVoucherId,
    branchIds,
    branches: branchIds.flatMap((id) => {
      const b = branches.get(id);
      return b ? [{ id: b.id, code: b.code, name: b.name }] : [];
    }),
    createdBy: entity.createdBy ?? undefined,
    updatedBy: entity.updatedBy ?? undefined,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

/** Trường ghi từ DTO tạo/sửa; `undefined` = không đổi. `costGroup`, `periodStart` tính ở command service. */
export function toOperatingExpenseGarageFields(
  dto: Partial<CreateOperatingExpenseGarageDto>,
): Partial<OperatingExpenseGarage> {
  const fields: Partial<OperatingExpenseGarage> = {};
  if (dto.periodYear !== undefined) fields.periodYear = Number(dto.periodYear);
  if (dto.periodMonth !== undefined)
    fields.periodMonth = Number(dto.periodMonth);
  if (dto.categoryKey !== undefined)
    fields.categoryKey = dto.categoryKey.trim();
  if (dto.categoryName !== undefined)
    fields.categoryName = dto.categoryName.trim();
  if (dto.amount !== undefined) fields.amount = dto.amount;
  if (dto.ojAmount !== undefined) fields.ojAmount = dto.ojAmount;
  if (dto.note !== undefined) fields.note = dto.note?.trim() || null;
  if (dto.recurrenceType !== undefined)
    fields.recurrenceType = dto.recurrenceType || null;
  if (dto.recurrenceUntilYear !== undefined)
    fields.recurrenceUntilYear = dto.recurrenceUntilYear || null;
  if (dto.recurrenceUntilMonth !== undefined)
    fields.recurrenceUntilMonth = dto.recurrenceUntilMonth || null;
  if (dto.branchIds !== undefined) fields.branchIds = [...dto.branchIds];
  return fields;
}

import { Logger, NotFoundException } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { notifyLedgerProjector } from '@/kgara-api-core/hub/ledger-projector.port';
import { CASE_ERP_FIELD_KEYS } from '../helpers/case-erp-field.helper';
import { KGARA_CASE_FIELD_MAP } from '../helpers/kgara-case.field-map';

/** Tên cột V2 → property V1, chỉ gồm field ERP. */
const V1_PROPERTY = new Map(
  KGARA_CASE_FIELD_MAP.filter((e) => CASE_ERP_FIELD_KEYS.has(e.to)).map((e) => [
    e.to,
    e.from,
  ]),
);

/**
 * Ghi ngược một chiều V2 → V1 cho field ERP, trong transaction của người gọi. Tạm thời: gỡ khi V1 và
 * các module còn đọc `kgara_cases` được tắt. Field ngoài danh sách ERP bị bỏ qua.
 */
export async function mirrorCaseConfig(
  m: EntityManager,
  caseId: string,
  values: Record<string, unknown>,
): Promise<void> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const property = V1_PROPERTY.get(key);
    if (property) patch[property] = value;
  }
  if (Object.keys(patch).length === 0) return;
  const result = await m.update(KgaraCase, { id: caseId }, patch as never);
  // Phiếu đồng bộ phải có dòng V1; thiếu thì hủy cả lần ghi để hai bên không lệch.
  if (result.affected !== 1) {
    throw new NotFoundException('Không tìm thấy vụ việc ở nguồn KGara.');
  }
}

/** Dựng lại sổ nợ của vụ việc. Chỉ gọi SAU khi commit; lỗi chỉ ghi log như luồng V1. */
export function refreshCaseDebts(
  moduleRef: ModuleRef | undefined,
  logger: Logger,
  caseId: string,
): Promise<void> {
  return notifyLedgerProjector(moduleRef, logger, (p) => p.projectCase(caseId));
}

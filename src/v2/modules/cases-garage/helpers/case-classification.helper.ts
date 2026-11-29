import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { GARAGE_CASE_SEMANTIC } from '@/module-config/registry/module-field-registry';
import { OJ_CLASSIFICATION } from './case-oj-classification.helper';

const GARAGE_CASE_MODULE = 'GARAGE_CASE';
/** Mã cũ của xe ngoài; luôn lưu là `OJ`. */
const OJ_LEGACY_CODE = 'OJ_NGOAI';

export interface CaseClassificationInput {
  categoryId?: string | null;
  classification?: string | null;
}

export interface CaseClassificationFields {
  classification: string | null;
  categoryId: string | null;
  classificationManuallyCleared: boolean;
}

const normalize = (code: string) =>
  code === OJ_LEGACY_CODE ? OJ_CLASSIFICATION : code;

/** Danh mục ứng với mã phân loại; xe ngoài nhận theo `semanticKey` vì admin sửa được mã. */
async function findByCode(
  m: EntityManager,
  code: string,
): Promise<ErpModuleCategory | null> {
  const base = { moduleKey: GARAGE_CASE_MODULE, isDeleted: false };
  const where =
    code === OJ_CLASSIFICATION
      ? [
          { ...base, semanticKey: GARAGE_CASE_SEMANTIC.OJ },
          { ...base, code: OJ_CLASSIFICATION },
          { ...base, code: OJ_LEGACY_CODE },
        ]
      : [{ ...base, code }];
  return m.findOne(ErpModuleCategory, { where });
}

async function byCategoryId(
  m: EntityManager,
  categoryId: string,
  currentCategoryId: string | null,
): Promise<CaseClassificationFields> {
  const category = await m.findOne(ErpModuleCategory, {
    where: { id: categoryId, moduleKey: GARAGE_CASE_MODULE },
  });
  // Danh mục đã xóa chỉ được giữ nguyên trên phiếu đang dùng nó, không gán mới.
  if (!category || (category.isDeleted && categoryId !== currentCategoryId)) {
    throw new NotFoundException('Không tìm thấy danh mục phân loại.');
  }
  const isOj =
    category.semanticKey === GARAGE_CASE_SEMANTIC.OJ ||
    category.code === OJ_LEGACY_CODE;
  return {
    categoryId: category.id,
    classification: isOj ? OJ_CLASSIFICATION : category.code,
    classificationManuallyCleared: false,
  };
}

/**
 * Giữ `categoryId` và `classification` luôn cùng chỉ một loại. Có `categoryId` thì danh mục quyết định;
 * không thì theo mã; gửi cả hai trống là chủ động bỏ phân loại (chặn sync KGara tự gán lại).
 * Không gửi gì trả `null`.
 */
export async function resolveClassification(
  m: EntityManager,
  input: CaseClassificationInput,
  currentCategoryId: string | null,
): Promise<CaseClassificationFields | null> {
  if (input.categoryId === undefined && input.classification === undefined) {
    return null;
  }
  if (input.categoryId) {
    return byCategoryId(m, input.categoryId, currentCategoryId);
  }
  const code = input.classification?.trim();
  if (!code) {
    return {
      categoryId: null,
      classification: null,
      classificationManuallyCleared: true,
    };
  }
  const classification = normalize(code);
  const category = await findByCode(m, classification);
  return {
    // Mã chưa có danh mục thì bỏ danh mục cũ, để không hiển thị loại cũ.
    categoryId: category?.id ?? null,
    classification,
    classificationManuallyCleared: false,
  };
}

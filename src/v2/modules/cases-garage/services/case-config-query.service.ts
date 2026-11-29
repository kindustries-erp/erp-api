import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ErpEntityAttributeValue } from '@/module-config/entities/erp_entity_attribute_value.entity';
import { ErpModuleAttributeDef } from '@/module-config/entities/erp_module_attribute_def.entity';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { isBuiltinCode } from '@/module-config/registry/module-field-registry';
import type {
  CaseConfigOptions,
  CaseCustomAttributes,
} from '../dto/case-config.types';

/** Khóa phân hệ cố định của module này; không nhận từ client. */
const MODULE_KEY = 'GARAGE_CASE';

/**
 * Cấu hình phân loại và thuộc tính tùy chỉnh của vụ việc garage (chỉ đọc). Chỉ đọc dòng của
 * `GARAGE_CASE`. Lỗi truy vấn được ném ra, không trả rỗng.
 */
@Injectable()
export class CaseConfigQueryService {
  constructor(
    @InjectRepository(ErpModuleCategory)
    private readonly categories: Repository<ErpModuleCategory>,
    @InjectRepository(ErpModuleAttributeDef)
    private readonly defs: Repository<ErpModuleAttributeDef>,
    @InjectRepository(ErpEntityAttributeValue)
    private readonly values: Repository<ErpEntityAttributeValue>,
  ) {}

  async configOptions(): Promise<CaseConfigOptions> {
    const [categories, defs] = await Promise.all([
      this.categories.find({
        where: { moduleKey: MODULE_KEY, isDeleted: false },
        order: { createdAt: 'ASC' },
      }),
      this.customDefs(),
    ]);
    return {
      categories: categories.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        nameEn: c.nameEn ?? null,
        description: c.description ?? null,
        semanticKey: c.semanticKey ?? null,
        isActive: c.isActive,
      })),
      attributeDefs: defs.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        nameEn: d.nameEn ?? null,
        fieldType: d.fieldType,
        options: d.options ?? [],
        parentAttrCode: d.parentAttrCode ?? null,
        isRequired: d.isRequired,
        isActive: d.isActive,
        sortOrder: d.sortOrder,
      })),
    };
  }

  /** Người gọi phải kiểm quyền xem vụ việc trước. */
  async customAttributes(caseId: string): Promise<CaseCustomAttributes> {
    const [defs, rows] = await Promise.all([
      this.customDefs(),
      this.values.find({
        where: { entityType: MODULE_KEY, entityId: caseId },
      }),
    ]);
    const allowed = new Set(defs.map((d) => d.id));
    const result: CaseCustomAttributes = {};
    for (const row of rows) {
      if (allowed.has(row.attrDefId) && row.valueText !== null) {
        result[row.attrDefId] = row.valueText;
      }
    }
    return result;
  }

  /** Thuộc tính tùy chỉnh: bỏ định nghĩa hệ thống và các trường đã có cột riêng trên vụ việc. */
  private async customDefs(): Promise<ErpModuleAttributeDef[]> {
    const defs = await this.defs.find({
      where: {
        isGlobal: true,
        moduleKeyGlobal: MODULE_KEY,
        isDeleted: false,
        isSystem: false,
      },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return defs.filter((d) => !isBuiltinCode(MODULE_KEY, d.code));
  }
}

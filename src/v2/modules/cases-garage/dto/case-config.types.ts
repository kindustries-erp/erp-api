import type {
  ModuleAttributeFieldType,
  ModuleAttributeOption,
} from '@/module-config/entities/erp_module_attribute_def.entity';

export interface CaseCategoryOption {
  id: string;
  code: string;
  name: string;
  nameEn: string | null;
  description: string | null;
  semanticKey: string | null;
  isActive: boolean;
}

export interface CaseAttributeDefOption {
  id: string;
  code: string;
  name: string;
  nameEn: string | null;
  fieldType: ModuleAttributeFieldType;
  options: ModuleAttributeOption[];
  parentAttrCode: string | null;
  isRequired: boolean;
  isActive: boolean;
  sortOrder: number;
}

/** Lựa chọn cấu hình của riêng vụ việc garage. Gồm cả mục đã tắt (`isActive: false`) để hiện giá trị cũ. */
export interface CaseConfigOptions {
  categories: CaseCategoryOption[];
  attributeDefs: CaseAttributeDefOption[];
}

/** Giá trị thuộc tính tùy chỉnh của một vụ việc: khóa là id định nghĩa, giá trị là chuỗi đang lưu. */
export type CaseCustomAttributes = Record<string, string>;

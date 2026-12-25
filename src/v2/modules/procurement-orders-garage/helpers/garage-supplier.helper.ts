import type { EntityManager } from 'typeorm';

interface SupplierFields {
  supplierId?: string | null;
  supplierName?: string | null;
}

/** Tên nhà cung cấp còn dùng trong danh mục đối tác, theo id. Id không có trong kết quả là chưa có hoặc đã xóa. */
export async function readSupplierNames(
  manager: EntityManager,
  ids: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows: { id: string; name: string }[] = await manager.query(
    `SELECT id, name FROM business_partners_management
      WHERE id = ANY($1::uuid[]) AND is_deleted = false`,
    [wanted],
  );
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Chứng từ có mã nhà cung cấp mà không lưu tên: lấy tên từ danh mục để hiển thị. Sửa thẳng trên `rows`. */
export async function fillSupplierNames(
  manager: EntityManager,
  rows: SupplierFields[],
): Promise<void> {
  const blank = rows.filter((r) => r.supplierId && !r.supplierName?.trim());
  const names = await readSupplierNames(
    manager,
    blank.map((r) => r.supplierId),
  );
  for (const row of blank) {
    row.supplierName = names.get(row.supplierId as string) ?? row.supplierName;
  }
}

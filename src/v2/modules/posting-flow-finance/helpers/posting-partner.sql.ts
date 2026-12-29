/**
 * Biểu thức SQL tìm đối tượng của chứng từ trong danh mục đối tác gốc (`business_partners_management`).
 * Tham số là tên cột hoặc alias do adapter viết sẵn, không nhận giá trị từ client.
 */

/** Đối tác đang giữ một MST; MST trống hoặc chưa có trong danh mục thì `NULL`. */
export const partnerByTaxCodeSql = (taxCodeSql: string): string =>
  `(SELECT b.id FROM business_partners_management b
     WHERE b.is_deleted = false AND b.tax_code = NULLIF(TRIM(${taxCodeSql}), '')
     ORDER BY b.created_at LIMIT 1)`;

/** Đối tác còn hiệu lực theo id (nhà cung cấp của chứng từ mua). */
export const activePartnerSql = (idSql: string): string =>
  `(SELECT b.id FROM business_partners_management b
     WHERE b.id = ${idSql} AND b.is_deleted = false)`;

/**
 * Khách của phiếu dịch vụ Garage: khách đã nối danh mục gốc, không thì tra phân hệ Garage theo
 * tài khoản + mã khách trên phiếu (cùng mã khác tài khoản là khách khác).
 */
export const partnerOfGarageCaseSql = (alias: string): string =>
  `coalesce(
     (SELECT g.business_partner_id FROM garage_customers g
       WHERE g.id = ${alias}.customer_id AND g.is_deleted = false),
     (SELECT s.partner_id FROM business_partner_scopes_management s
       WHERE s.is_deleted = false AND s.group_key = 'GARAGE'
         AND coalesce(s.account_key, '') = coalesce(${alias}.account_key, '')
         AND s.local_code = NULLIF(TRIM(${alias}.customer_code), '')
       LIMIT 1))`;

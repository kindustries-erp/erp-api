import type { EntityManager } from 'typeorm';
import type { InsurancePerson } from '../social-insurance.types';

type Db = Pick<EntityManager, 'query'>;

/** Mã số BHXH và CCCD để nối C12; người đang đóng cùng người thuộc chi nhánh (đã nghỉ vẫn còn trên C12). */
export function loadPeople(
  db: Db,
  branchId: string,
  employeeIds: string[],
): Promise<(InsurancePerson & { fullName: string; employeeCode: string })[]> {
  return db.query(
    `SELECT e.id AS "employeeId", e.employee_code AS "employeeCode", e.full_name AS "fullName",
            NULLIF(trim(e.national_id), '') AS "nationalId", c.code
       FROM employees_management e
       LEFT JOIN social_insurance_codes_finance c ON c.employee_id = e.id
      WHERE e.is_deleted = false AND ($1::uuid = ANY(e.branch_ids) OR e.id = ANY($2::uuid[]))`,
    [branchId, employeeIds],
  );
}

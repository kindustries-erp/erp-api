import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { allocationError } from '@/v2/core/engines/allocation';
import { assertBranchIdsExist } from '@/v2/core/platform/branches';
import { PayrollProfile } from '../entities/payroll-profile.entity';
import {
  assertMonth,
  assertOpenFrom,
  firstDay,
  lockBranches,
} from '../helpers/payroll-period.helper';
import {
  loadBranches,
  loadEmployees,
  loadProfiles,
  PROFILE_COLUMNS,
} from '../helpers/payroll.sql';
import type {
  PayrollActor,
  ProfileInput,
  ProfileListRow,
  ProfileRow,
} from '../payroll.types';

/** Hồ sơ lương theo tháng hiệu lực. Đổi lương là thêm bản mới, bản cũ vẫn giữ cho kỳ trước. */
@Injectable()
export class PayrollProfileService {
  constructor(private readonly dataSource: DataSource) {}

  /** Nhân viên của chi nhánh kèm hồ sơ đang hiệu lực. Người do nơi khác trả thì không lộ số tiền. */
  async list(month: string, branchId: string): Promise<ProfileListRow[]> {
    assertMonth(month);
    const m = this.dataSource.manager;
    const profiles = await loadProfiles(m, month);
    const branches = await loadBranches(m);
    const byEmployee = new Map(profiles.map((p) => [p.employeeId, p]));
    const names = new Map(branches.map((b) => [b.id, b.name]));
    const employees = await loadEmployees(
      m,
      month,
      branchId,
      profiles.filter((p) => p.branchId === branchId).map((p) => p.employeeId),
    );
    return employees.map((employee) => {
      const profile = byEmployee.get(employee.employeeId) ?? null;
      const own = profile?.branchId === branchId;
      return {
        ...employee,
        profile: own ? profile : null,
        paidBy: profile && !own ? (names.get(profile.branchId) ?? '') : null,
      };
    });
  }

  history(
    employeeId: string,
    allowedBranchIds: string[] | null,
  ): Promise<ProfileRow[]> {
    return this.dataSource.query(
      `SELECT ${PROFILE_COLUMNS} FROM payroll_profiles_finance p
        WHERE p.employee_id = $1 AND p.is_deleted = false
          AND ($2::uuid[] IS NULL OR p.branch_id = ANY($2::uuid[]))
        ORDER BY p.effective_from DESC`,
      [employeeId, allowedBranchIds],
    );
  }

  save(input: ProfileInput, actor: PayrollActor): Promise<{ id: string }> {
    return this.dataSource.transaction((m) => this.write(m, input, actor));
  }

  /** Ghi một hồ sơ: trùng tháng hiệu lực thì sửa bản đó, chưa có thì thêm bản mới. */
  async write(
    m: EntityManager,
    input: ProfileInput,
    actor: PayrollActor,
  ): Promise<{ id: string }> {
    assertMonth(input.effectiveFrom);
    assertTerms(input);
    const splitBranches = input.costSplits.map((s) => s.branchId);
    await assertBranchIdsExist(m, [input.branchId, ...splitBranches]);
    await this.assertEmployee(m, input);
    const before = (await this.branchesPaying(m, input)).sort();
    await lockBranches(m, 'payroll', [input.branchId, ...before]);
    if ((await this.branchesPaying(m, input)).sort().join() !== before.join()) {
      throw new BadRequestException(
        'Hồ sơ vừa được người khác sửa, hãy tải lại',
      );
    }
    const { allowedBranchIds } = actor;
    if (
      allowedBranchIds &&
      before.some((id) => !allowedBranchIds.includes(id))
    ) {
      throw new ForbiddenException(
        'Chi nhánh khác đang trả lương người này, tài khoản của bạn không chuyển được',
      );
    }
    await assertOpenFrom(m, [input.branchId, ...before], input.effectiveFrom);
    const effectiveFrom = firstDay(input.effectiveFrom);
    const found = await m.findOne(PayrollProfile, {
      where: { employeeId: input.employeeId, effectiveFrom, isDeleted: false },
    });
    const saved = await m.save(
      Object.assign(
        found ?? m.create(PayrollProfile, { isDeleted: false, extraData: {} }),
        {
          ...input,
          effectiveFrom,
          insuranceSalary: input.insured ? input.insuranceSalary : 0,
          note: input.note?.trim() || null,
          updatedBy: actor.actorId,
        },
      ),
    );
    return { id: saved.id };
  }

  /** Xóa mềm một bản hồ sơ; kỳ sau đó quay về dùng bản liền trước. */
  remove(id: string, actor: PayrollActor): Promise<{ id: string }> {
    return this.dataSource.transaction(async (m) => {
      const found = await m.findOne(PayrollProfile, {
        where: { id, isDeleted: false },
      });
      if (!found) throw new NotFoundException('Không tìm thấy hồ sơ lương');
      // Xóa xong người này có thể quay về chi nhánh trả lương trước đó, nên xét cả các nơi ấy
      const rows = (await m.query(
        `SELECT DISTINCT branch_id AS id FROM payroll_profiles_finance
          WHERE employee_id = $1 AND is_deleted = false`,
        [found.employeeId],
      )) as { id: string }[];
      const branches = [found.branchId, ...rows.map((r) => r.id)];
      await lockBranches(m, 'payroll', branches);
      await assertOpenFrom(m, branches, found.effectiveFrom.slice(0, 7));
      found.isDeleted = true;
      found.updatedBy = actor.actorId;
      await m.save(found);
      return { id };
    });
  }

  /** Người nhận lương phải thuộc chi nhánh trả lương. */
  private async assertEmployee(
    m: EntityManager,
    input: ProfileInput,
  ): Promise<void> {
    const [row] = (await m.query(
      `SELECT $2::uuid = ANY(branch_ids) AS member FROM employees_management
        WHERE id = $1 AND is_deleted = false`,
      [input.employeeId, input.branchId],
    )) as { member: boolean }[];
    if (!row) throw new NotFoundException('Không tìm thấy nhân viên');
    if (!row.member) {
      throw new BadRequestException(
        'Nhân viên chưa thuộc chi nhánh trả lương, hãy gán chi nhánh ở trang Nhân sự',
      );
    }
  }

  /** Chi nhánh đang hoặc sẽ trả lương người này từ tháng hiệu lực trở đi. */
  private async branchesPaying(
    m: EntityManager,
    input: ProfileInput,
  ): Promise<string[]> {
    const rows = (await m.query(
      `SELECT DISTINCT branch_id AS id FROM payroll_profiles_finance p
        WHERE p.employee_id = $1 AND p.is_deleted = false AND p.effective_from >= COALESCE((
          SELECT max(effective_from) FROM payroll_profiles_finance
           WHERE employee_id = $1 AND is_deleted = false AND effective_from <= $2::date), $2::date)`,
      [input.employeeId, firstDay(input.effectiveFrom)],
    )) as { id: string }[];
    return rows.map((r) => r.id);
  }
}

function assertTerms(input: ProfileInput): void {
  const splitError = allocationError(
    input.costSplits.map((s) => ({ ...s, expenseAccountId: null })),
  );
  if (splitError) throw new BadRequestException(splitError);
  if (input.insured && !(input.insuranceSalary > 0)) {
    throw new BadRequestException('Người tham gia bảo hiểm phải có mức đóng');
  }
  const names = input.allowances.map((a) => a.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) {
    throw new BadRequestException('Mỗi loại phụ cấp chỉ khai một dòng');
  }
}

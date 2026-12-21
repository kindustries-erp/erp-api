import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { EmployeeManagement } from '../entities/employee-management.entity';
import { CreateEmployeeManagementDto } from '../dto/create-employee-management.dto';
import { UpdateEmployeeManagementDto } from '../dto/update-employee-management.dto';
import { toEmployeeManagementEntityFields } from '../helpers/employee-management.mapper';
import { assertEmployeeDates } from '../helpers/employee-dates.rules';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import { assertBranchIdsExist } from '@/v2/core/platform/branches';
import { assertBankActive } from '@/v2/core/data/banks';
import { assertEmployeeBankAccount } from '../helpers/employee-bank.rules';
import {
  EMPLOYEE_CODE_LOCK_KEY,
  nextEmployeeCode,
} from '../helpers/employee-code.helper';

const PG_UNIQUE_VIOLATION = '23505';
const PG_FK_VIOLATION = '23503';

/** Ghi dữ liệu: kiểm tra trùng, quy tắc ngày, tạo, cập nhật, đổi trạng thái, xóa mềm. Kiểm tra tồn tại theo id do Facade đảm nhiệm. */
@Injectable()
export class EmployeeCommandService {
  constructor(
    @InjectRepository(EmployeeManagement)
    private readonly repo: Repository<EmployeeManagement>,
  ) {}

  async assertNationalIdAvailable(
    nationalId: string,
    excludeId?: string,
  ): Promise<void> {
    const qb = this.repo
      .createQueryBuilder('e')
      .where('e.nationalId = :nationalId', { nationalId })
      .andWhere('e.isDeleted = :isDeleted', { isDeleted: false });
    if (excludeId) qb.andWhere('e.id != :excludeId', { excludeId });
    if (await qb.getOne()) {
      throw new ConflictException('CCCD đã thuộc về nhân viên khác');
    }
  }

  async create(dto: CreateEmployeeManagementDto): Promise<EmployeeManagement> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const fields = toEmployeeManagementEntityFields(dto);
    assertEmployeeDates(fields);
    assertEmployeeBankAccount(fields);
    await assertBranchIdsExist(this.repo.manager, fields.branchIds);
    await assertBankActive(this.repo.manager, fields.bankId);
    // Cấp mã trong transaction có khóa (chung với import) để hai lượt tạo không lấy cùng một mã
    return this.repo.manager.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        EMPLOYEE_CODE_LOCK_KEY,
      ]);
      const repo = manager.getRepository(EmployeeManagement);
      const codes = await repo
        .createQueryBuilder('e')
        .select('e.employeeCode', 'code')
        .getRawMany<{ code: string }>();
      const entity = repo.create({
        ...fields,
        employeeCode: nextEmployeeCode(codes.map((r) => r.code)),
        isDeleted: false,
        extraData: dto.extraData ?? {},
      });
      return this.save(entity, repo);
    });
  }

  async update(
    entity: EmployeeManagement,
    dto: UpdateEmployeeManagementDto,
  ): Promise<EmployeeManagement> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const fields = toEmployeeManagementEntityFields(dto);
    // `null` là xóa ngày, nên so với giá trị sau khi áp dụng chứ không phải giá trị cũ
    const pick = <K extends 'birthDate' | 'startDate' | 'leaveDate'>(key: K) =>
      fields[key] !== undefined ? fields[key] : entity[key];
    assertEmployeeDates({
      birthDate: pick('birthDate'),
      startDate: pick('startDate'),
      leaveDate: pick('leaveDate'),
    });
    assertEmployeeBankAccount({
      bankId: fields.bankId !== undefined ? fields.bankId : entity.bankId,
      bankAccountNumber:
        fields.bankAccountNumber !== undefined
          ? fields.bankAccountNumber
          : entity.bankAccountNumber,
    });
    await assertBranchIdsExist(this.repo.manager, fields.branchIds);
    await assertBankActive(this.repo.manager, fields.bankId);
    Object.assign(entity, fields);
    if (dto.extraData !== undefined) {
      entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
    }
    return this.save(entity);
  }

  /** INACTIVE đặt ngày nghỉ việc là hôm nay nếu chưa có; ACTIVE xóa ngày nghỉ việc. */
  setStatus(
    entity: EmployeeManagement,
    status: string,
    now = new Date(),
  ): Promise<EmployeeManagement> {
    entity.status = status;
    if (status === 'INACTIVE' && !entity.leaveDate) entity.leaveDate = now;
    if (status === 'ACTIVE') entity.leaveDate = null;
    return this.save(entity);
  }

  softDelete(entity: EmployeeManagement): Promise<EmployeeManagement> {
    entity.isDeleted = true;
    return this.save(entity);
  }

  /** Dịch lỗi ràng buộc DB (đua ghi đồng thời trùng mã/CCCD) sang lỗi 4xx. */
  private async save(
    entity: EmployeeManagement,
    repo: Repository<EmployeeManagement> = this.repo,
  ): Promise<EmployeeManagement> {
    try {
      return await repo.save(entity);
    } catch (error) {
      const code = (error as { driverError?: { code?: string } }).driverError
        ?.code;
      if (error instanceof QueryFailedError && code === PG_UNIQUE_VIOLATION) {
        throw new ConflictException('Mã nhân viên hoặc CCCD đã tồn tại');
      }
      // Ngân hàng vừa bị xóa giữa lúc kiểm tra và lúc ghi
      if (error instanceof QueryFailedError && code === PG_FK_VIOLATION) {
        throw new BadRequestException('Ngân hàng không tồn tại');
      }
      throw error;
    }
  }
}

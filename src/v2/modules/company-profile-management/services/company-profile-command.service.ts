import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  In,
  IsNull,
  Repository,
} from 'typeorm';
import {
  AbstractCompanyProfileCommandService,
  type BaseUpdateCompanyProfileDto,
} from '@/v2/core/data/company-profile';
import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { isAccountingRegime } from '../constants/accounting-regime.constants';
import type { UpdateCompanyProfileDto } from '../dto/update-company-profile.dto';
import { CompanyProfileManagement } from '../entities/company-profile-management.entity';
import { CompanyProfileQueryService } from './company-profile-query.service';

@Injectable()
export class CompanyProfileCommandService extends AbstractCompanyProfileCommandService<CompanyProfileManagement> {
  constructor(
    @InjectDataSource() dataSource: DataSource,
    @InjectRepository(CompanyProfileManagement)
    repository: Repository<CompanyProfileManagement>,
    queryService: CompanyProfileQueryService,
  ) {
    super(dataSource, repository, queryService);
  }

  protected override beforeUpdate(
    manager: EntityManager,
    current: CompanyProfileManagement,
    dto: BaseUpdateCompanyProfileDto,
  ): Promise<void> {
    return assertAccrualAccounts(
      manager,
      current,
      dto as UpdateCompanyProfileDto,
    );
  }

  /** Chế độ kế toán và tài khoản treo chỉ có ở bảng V2, không mirror sang bảng legacy. */
  protected override applyUpdates(
    profile: CompanyProfileManagement,
    dto: BaseUpdateCompanyProfileDto,
  ): void {
    const input = dto as UpdateCompanyProfileDto;
    if (isAccountingRegime(input.accountingRegime)) {
      profile.accountingRegime = input.accountingRegime;
    }
    if (input.purchaseAccrualAccountId !== undefined) {
      profile.purchaseAccrualAccountId = input.purchaseAccrualAccountId;
    }
    if (input.saleAccrualAccountId !== undefined) {
      profile.saleAccrualAccountId = input.saleAccrualAccountId;
    }
  }

  /**
   * Mirror 1 chiều các trường hồ sơ sang bảng legacy `company_profile` trong cùng transaction
   * (không chạm các cột `gdt_portal_*`).
   */
  protected override async afterSave(
    manager: EntityManager,
    saved: CompanyProfileManagement,
  ): Promise<void> {
    const legacyRepo = manager.getRepository(CompanyProfile);
    let legacy = await legacyRepo.findOne({
      where: { id: saved.id },
    });
    if (!legacy) {
      legacy = await legacyRepo.findOne({
        where: {},
        order: { created_at: 'ASC' },
      });
    }
    if (!legacy) {
      legacy = legacyRepo.create({
        id: saved.id,
        company_name: saved.companyName,
      });
    }

    legacy.company_name = saved.companyName;
    legacy.tax_code = saved.taxCode;
    legacy.address = saved.address;
    legacy.mobi_phone = saved.mobiPhone;
    legacy.email = saved.email;
    legacy.note = saved.note;
    legacy.logo = saved.logo;

    await legacyRepo.save(legacy);
  }
}

/**
 * Tài khoản treo mới chọn phải là tài khoản gốc đang dùng (không phải tài khoản con theo chi nhánh), và hai chiều
 * mua, bán dùng hai tài khoản khác nhau. Tài khoản đã chọn từ trước mà nay ngừng dùng thì không chặn việc lưu các
 * thông tin khác của hồ sơ.
 */
async function assertAccrualAccounts(
  manager: EntityManager,
  current: CompanyProfileManagement,
  dto: UpdateCompanyProfileDto,
): Promise<void> {
  const pairs = [
    [current.purchaseAccrualAccountId, dto.purchaseAccrualAccountId],
    [current.saleAccrualAccountId, dto.saleAccrualAccountId],
  ].map(([before, sent]) => ({
    before: before ?? null,
    next: (sent === undefined ? before : sent) ?? null,
  }));
  const changed = pairs
    .filter(({ before, next }) => next && next !== before)
    .map(({ next }) => next as string);
  if (!changed.length) return;
  if (pairs[0].next === pairs[1].next) {
    throw new BadRequestException(
      'Tài khoản treo mua và bán phải là hai tài khoản khác nhau.',
    );
  }
  const found = await manager.getRepository(ChartOfAccount).count({
    where: {
      id: In(changed),
      isDeleted: false,
      isActive: true,
      baseAccountId: IsNull(),
    },
  });
  if (found !== changed.length) {
    throw new BadRequestException(
      'Tài khoản treo phải là tài khoản gốc đang sử dụng.',
    );
  }
}

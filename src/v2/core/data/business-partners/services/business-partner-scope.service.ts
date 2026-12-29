import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type {
  BusinessPartnerScopeInputDto,
  BusinessPartnerScopeResponseDto,
} from '../dto/business-partner-scope.dto';
import { BusinessPartnerScope } from '../entities/business-partner-scope.entity';
import type {
  PartnerScopeGroup,
  PartnerScopeRole,
} from '../contracts/business-partner.contract';

const blankToNull = (value?: string | null): string | null =>
  value?.trim() || null;

export function toScopeResponse(
  scope: BusinessPartnerScope,
): BusinessPartnerScopeResponseDto {
  return {
    id: scope.id,
    groupKey: scope.groupKey,
    role: scope.role,
    accountKey: scope.accountKey,
    localCode: scope.localCode,
  };
}

/** Phân hệ của đối tác: đọc theo lô, thay toàn bộ khi sửa, thêm nếu chưa có khi phân hệ tự tạo đối tác. */
@Injectable()
export class BusinessPartnerScopeService {
  constructor(
    @InjectRepository(BusinessPartnerScope)
    private readonly repo: Repository<BusinessPartnerScope>,
  ) {}

  /** Phân hệ còn hiệu lực của nhiều đối tác, gom theo id đối tác. */
  async listByPartnerIds(
    partnerIds: string[],
  ): Promise<Map<string, BusinessPartnerScopeResponseDto[]>> {
    const result = new Map<string, BusinessPartnerScopeResponseDto[]>();
    if (partnerIds.length === 0) return result;
    const rows = await this.repo.find({
      where: { partnerId: In(partnerIds), isDeleted: false },
      order: { groupKey: 'ASC' },
    });
    for (const row of rows) {
      const list = result.get(row.partnerId) ?? [];
      list.push(toScopeResponse(row));
      result.set(row.partnerId, list);
    }
    return result;
  }

  /** Thay toàn bộ phân hệ của một đối tác: có thì sửa, thiếu thì thêm, không còn trong `inputs` thì gỡ (xóa mềm). */
  async replace(
    partnerId: string,
    inputs: BusinessPartnerScopeInputDto[],
    defaultRole: PartnerScopeRole = 'CUSTOMER',
  ): Promise<BusinessPartnerScopeResponseDto[]> {
    const groups = inputs.map((input) => input.groupKey);
    if (new Set(groups).size !== groups.length) {
      throw new BadRequestException('Mỗi phân hệ chỉ khai một lần');
    }
    const current = await this.repo.find({
      where: { partnerId, isDeleted: false },
    });
    const kept: BusinessPartnerScope[] = [];
    for (const input of inputs) {
      const scope =
        current.find((row) => row.groupKey === input.groupKey) ??
        this.repo.create({
          partnerId,
          groupKey: input.groupKey,
          extraData: {},
        });
      // Không gửi tài khoản hay mã thì giữ giá trị đang có (mã khách trên phiếu Garage); gửi rỗng mới là xóa.
      const accountKey =
        input.accountKey === undefined
          ? (scope.accountKey ?? null)
          : blankToNull(input.accountKey);
      const localCode =
        input.localCode === undefined
          ? (scope.localCode ?? null)
          : blankToNull(input.localCode);
      await this.assertLocalKeyFree(
        input.groupKey,
        accountKey,
        localCode,
        partnerId,
      );
      Object.assign(scope, {
        role: input.role ?? scope.role ?? defaultRole,
        accountKey,
        localCode,
        isDeleted: false,
      });
      kept.push(scope);
    }
    const removed = current
      .filter((row) => !groups.includes(row.groupKey))
      .map((row) => Object.assign(row, { isDeleted: true }));
    await this.repo.save([...removed, ...kept]);
    return kept
      .sort((a, b) => a.groupKey.localeCompare(b.groupKey))
      .map(toScopeResponse);
  }

  /** Thêm phân hệ nếu đối tác chưa thuộc; đã thuộc thì giữ nguyên dòng cũ. Dùng khi phân hệ tự tạo đối tác. */
  async ensure(
    partnerId: string,
    input: BusinessPartnerScopeInputDto,
  ): Promise<BusinessPartnerScope> {
    const existing = await this.repo.findOne({
      where: { partnerId, groupKey: input.groupKey, isDeleted: false },
    });
    if (existing) return existing;
    return this.repo.save(
      this.repo.create({
        partnerId,
        groupKey: input.groupKey,
        role: input.role ?? 'CUSTOMER',
        accountKey: blankToNull(input.accountKey),
        localCode: blankToNull(input.localCode),
        extraData: {},
      }),
    );
  }

  /** Đối tác đang giữ một mã trong phân hệ (khóa khách trên phiếu), không có thì `null`. */
  async findPartnerIdByLocalKey(
    groupKey: PartnerScopeGroup,
    accountKey: string | null,
    localCode: string,
  ): Promise<string | null> {
    const qb = this.repo
      .createQueryBuilder('s')
      .select('s.partnerId', 'partnerId')
      .where('s.groupKey = :groupKey', { groupKey })
      .andWhere('s.localCode = :localCode', { localCode })
      .andWhere("COALESCE(s.accountKey, '') = :accountKey", {
        accountKey: accountKey ?? '',
      })
      .andWhere('s.isDeleted = false');
    const row = await qb.getRawOne<{ partnerId: string }>();
    return row?.partnerId ?? null;
  }

  private async assertLocalKeyFree(
    groupKey: PartnerScopeGroup,
    accountKey: string | null,
    localCode: string | null,
    partnerId: string,
  ): Promise<void> {
    if (!localCode) return;
    const owner = await this.findPartnerIdByLocalKey(
      groupKey,
      accountKey,
      localCode,
    );
    if (owner && owner !== partnerId) {
      throw new BadRequestException(
        `Mã "${localCode}" trong phân hệ ${groupKey} đã thuộc đối tác khác`,
      );
    }
  }
}

import { Injectable } from '@nestjs/common';
import {
  BusinessPartnerLinkService,
  BusinessPartnerScopeService,
  BusinessPartnersCoreService,
  CreateBusinessPartnerDto,
  CreateBusinessPartnerLinkDto,
  QueryBusinessPartnerDto,
  QueryBusinessPartnerOptionsDto,
  UpdateBusinessPartnerDto,
} from '@/v2/core/data/business-partners';
import { GaragePartnerBridgeService } from '@/v2/modules/customers-garage';

/**
 * Facade Service của module Business Partners Management.
 * Điều phối các nghiệp vụ HTTP cho controller và delegate sang BusinessPartnersCoreService.
 * Phân hệ (`scopes`) ghép vào response ở đây; liên kết đối tác đi qua BusinessPartnerLinkService.
 */
@Injectable()
export class BusinessPartnersManagementService {
  constructor(
    private readonly core: BusinessPartnersCoreService,
    private readonly scopes: BusinessPartnerScopeService,
    private readonly links: BusinessPartnerLinkService,
    private readonly garage: GaragePartnerBridgeService,
  ) {}

  ensurePartnerForInvoiceKey(ref: {
    taxCode: string | null;
    name: string;
    partnerType: 'CUSTOMER' | 'VENDOR';
  }) {
    return this.core.ensurePartnerForInvoiceKey(ref);
  }

  listOptions(dto: QueryBusinessPartnerOptionsDto) {
    return this.core.listOptions(dto);
  }

  syncFromInvoices(dryRun = false) {
    return this.core.syncFromInvoices(dryRun);
  }

  async findAll(dto: QueryBusinessPartnerDto) {
    const page = await this.core.findAll(dto);
    const scopes = await this.scopes.listByPartnerIds(
      page.items.map((item) => item.id),
    );
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        scopes: scopes.get(item.id) ?? [],
      })),
    };
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
    partnerType?: string,
  ) {
    return this.core.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
      partnerType,
    );
  }

  getNextCode(partnerType?: string) {
    return this.core.getNextCode(partnerType);
  }

  async findOne(id: string) {
    const result = await this.core.findOne(id);
    const scopes = await this.scopes.listByPartnerIds([id]);
    return {
      ...result,
      data: { ...result.data, scopes: scopes.get(id) ?? [] },
    };
  }

  async create(dto: CreateBusinessPartnerDto) {
    const result = await this.core.create(dto);
    const scopes = await this.replaceScopes(
      result.data.id,
      dto.scopes ?? [],
      result.data.partnerType,
    );
    return { ...result, data: { ...result.data, scopes } };
  }

  /** `scopes` không gửi thì giữ nguyên phân hệ hiện có; gửi (kể cả mảng rỗng) là thay toàn bộ. */
  async update(id: string, dto: UpdateBusinessPartnerDto) {
    const result = await this.core.update(id, dto);
    const scopes = dto.scopes
      ? await this.replaceScopes(id, dto.scopes, result.data.partnerType)
      : ((await this.scopes.listByPartnerIds([id])).get(id) ?? []);
    return { ...result, data: { ...result.data, scopes } };
  }

  /** Thay phân hệ; đối tác thuộc Garage thì bảo đảm có khách tương ứng trong Garage. */
  private async replaceScopes(
    id: string,
    inputs: NonNullable<CreateBusinessPartnerDto['scopes']>,
    partnerType: string,
  ) {
    // Phân hệ mới chưa khai vai trò thì theo loại đối tác.
    const scopes = await this.scopes.replace(
      id,
      inputs,
      partnerType === 'VENDOR' ? 'VENDOR' : 'CUSTOMER',
    );
    if (!scopes.some((scope) => scope.groupKey === 'GARAGE')) return scopes;
    await this.garage.syncFromPartner(id);
    // Khách Garage vừa tạo có thể điền mã phân hệ, đọc lại để trả đúng.
    return (await this.scopes.listByPartnerIds([id])).get(id) ?? scopes;
  }

  async listLinks(id: string) {
    await this.core.findOne(id);
    return { items: await this.links.list(id) };
  }

  async createLink(
    id: string,
    dto: CreateBusinessPartnerLinkDto,
    userId: string | null,
  ) {
    return {
      message: 'Liên kết thành công',
      items: await this.links.create(id, dto, userId),
    };
  }

  async removeLink(id: string, linkId: string) {
    return {
      message: 'Đã gỡ liên kết',
      items: await this.links.remove(id, linkId),
    };
  }

  remove(id: string) {
    return this.core.remove(id);
  }
}

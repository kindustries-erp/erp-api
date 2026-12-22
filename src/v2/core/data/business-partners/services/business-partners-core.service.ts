import { toPaginatedResult } from '@/common/utils/paginated-result';
import { Injectable, NotFoundException } from '@nestjs/common';
import { BusinessPartner } from '../entities/business-partner.entity';
import { CreateBusinessPartnerDto } from '../dto/create-business-partner.dto';
import { QueryBusinessPartnerDto } from '../dto/query-business-partner.dto';
import { UpdateBusinessPartnerDto } from '../dto/update-business-partner.dto';
import { toBusinessPartnerResponse } from '../helpers/business-partner.mapper';
import {
  nextPartnerCode,
  normalizePartnerCode,
} from '../helpers/business-partner-code.helper';
import { BusinessPartnerCommandService } from './business-partner-command.service';
import { BusinessPartnerQueryService } from './business-partner-query.service';
import { BusinessPartnerInvoiceSyncService } from './business-partner-invoice-sync.service';
import { BusinessPartnerOptionsService } from './business-partner-options.service';
import { QueryBusinessPartnerOptionsDto } from '../dto/query-business-partner-options.dto';
import { normalizeTaxCode } from '@/common/utils/invoice-partner-key.util';

/** Facade của module: điều phối query/command, sinh mã và luôn trả response DTO, không lộ entity. */
@Injectable()
export class BusinessPartnersCoreService {
  constructor(
    private readonly query: BusinessPartnerQueryService,
    private readonly command: BusinessPartnerCommandService,
    private readonly invoiceSync: BusinessPartnerInvoiceSyncService,
    private readonly options: BusinessPartnerOptionsService,
  ) {}

  /** Tìm hoặc tạo đối tác từ người mua/bán hóa đơn, trả về id (dùng khi gán Đối tượng sao kê). */
  ensurePartnerForInvoiceKey(ref: {
    taxCode: string | null;
    name: string;
    partnerType: 'CUSTOMER' | 'VENDOR';
  }): Promise<string> {
    return this.invoiceSync.ensureFromInvoiceKey(ref);
  }

  /** Danh sách chọn Đối tượng cho sao kê (danh mục + người mua/bán từ hóa đơn). */
  listOptions(dto: QueryBusinessPartnerOptionsDto) {
    return this.options.listOptions(dto);
  }

  /** Đồng bộ đối tác từ hóa đơn. dryRun chỉ trả danh sách sẽ tạo. */
  async syncFromInvoices(dryRun = false) {
    if (dryRun) {
      const items = await this.invoiceSync.findMissingCandidates();
      return {
        message: 'Xem trước đồng bộ',
        dryRun: true,
        count: items.length,
        items,
      };
    }
    const result = await this.invoiceSync.run();
    return {
      message: 'Đồng bộ thành công',
      dryRun: false,
      count: result.created,
      items: result.items,
    };
  }

  async findAll(dto: QueryBusinessPartnerDto) {
    const page = await this.query.findAll(dto);
    return toPaginatedResult(
      page.items.map((item) => toBusinessPartnerResponse(item)),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
    partnerType?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
      partnerType,
    );
  }

  /** Mã kế tiếp theo loại đối tác, dùng để điền sẵn khi tạo mới. */
  async getNextCode(partnerType?: string): Promise<{ nextCode: string }> {
    return { nextCode: await this.generateCode(partnerType) };
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    return {
      message: 'Lấy thông tin thành công',
      data: toBusinessPartnerResponse(entity),
    };
  }

  async create(dto: CreateBusinessPartnerDto) {
    // Không nhập mã thì tự sinh theo loại; nhập thì chuẩn hóa và kiểm tra trùng
    const code = dto.code?.trim()
      ? normalizePartnerCode(dto.code)
      : await this.generateCode(dto.partnerType);
    await this.command.assertCodeAvailable(code);
    const taxCode = normalizeTaxCode(dto.taxCode);
    if (taxCode) await this.command.assertTaxCodeAvailable(taxCode);

    const entity = await this.command.create({
      ...dto,
      code,
      taxCode: taxCode ?? undefined,
    });
    return {
      message: 'Tạo thành công',
      data: toBusinessPartnerResponse(entity),
    };
  }

  async update(id: string, dto: UpdateBusinessPartnerDto) {
    const entity = await this.requireById(id);

    // Mã rỗng hoặc bỏ trống thì giữ mã cũ
    const code = dto.code?.trim() ? normalizePartnerCode(dto.code) : undefined;
    if (code) await this.command.assertCodeAvailable(code, id);
    const taxCode = normalizeTaxCode(dto.taxCode);
    if (taxCode) await this.command.assertTaxCodeAvailable(taxCode, id);

    const saved = await this.command.update(entity, {
      ...dto,
      code,
      taxCode: taxCode ?? undefined,
    });
    return {
      message: 'Cập nhật thành công',
      data: toBusinessPartnerResponse(saved),
    };
  }

  async remove(id: string) {
    const entity = await this.requireById(id);
    const saved = await this.command.softDelete(entity);
    return {
      message: 'Xóa thành công',
      data: toBusinessPartnerResponse(saved),
    };
  }

  private async generateCode(partnerType?: string): Promise<string> {
    const codes = await this.query.findCodesForNextCode(partnerType);
    return nextPartnerCode(codes, partnerType);
  }

  private async requireById(id: string): Promise<BusinessPartner> {
    const entity = await this.query.findById(id);
    if (!entity) {
      throw new NotFoundException(
        `Không tìm thấy BusinessPartner với id ${id}`,
      );
    }
    return entity;
  }
}

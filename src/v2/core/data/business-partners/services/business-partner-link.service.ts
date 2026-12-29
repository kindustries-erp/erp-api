import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type {
  BusinessPartnerLinkResponseDto,
  CreateBusinessPartnerLinkDto,
} from '../dto/business-partner-link.dto';
import { BusinessPartnerLink } from '../entities/business-partner-link.entity';
import { BusinessPartner } from '../entities/business-partner.entity';

/** Liên kết hai đối tác (không gộp): tạo, gỡ và liệt kê theo một đối tác. Gỡ là xóa mềm, liên kết lại được. */
@Injectable()
export class BusinessPartnerLinkService {
  constructor(
    @InjectRepository(BusinessPartnerLink)
    private readonly links: Repository<BusinessPartnerLink>,
    @InjectRepository(BusinessPartner)
    private readonly partners: Repository<BusinessPartner>,
  ) {}

  async list(partnerId: string): Promise<BusinessPartnerLinkResponseDto[]> {
    const rows = await this.links.find({
      where: [
        { partnerId, isDeleted: false },
        { relatedPartnerId: partnerId, isDeleted: false },
      ],
      order: { createdAt: 'DESC' },
    });
    if (rows.length === 0) return [];
    const otherId = (row: BusinessPartnerLink) =>
      row.partnerId === partnerId ? row.relatedPartnerId : row.partnerId;
    const others = await this.partners.find({
      where: { id: In(rows.map(otherId)), isDeleted: false },
    });
    const byId = new Map(others.map((partner) => [partner.id, partner]));
    return rows.flatMap((row) => {
      const other = byId.get(otherId(row));
      // Bên kia đã bị xóa mềm thì không hiện liên kết.
      if (!other) return [];
      return [
        {
          id: row.id,
          linkType: row.linkType,
          note: row.note,
          createdAt: row.createdAt,
          partner: {
            id: other.id,
            code: other.code,
            name: other.name,
            taxCode: other.taxCode,
            partnerType: other.partnerType,
          },
        },
      ];
    });
  }

  async create(
    partnerId: string,
    dto: CreateBusinessPartnerLinkDto,
    userId: string | null,
  ): Promise<BusinessPartnerLinkResponseDto[]> {
    if (partnerId === dto.relatedPartnerId) {
      throw new BadRequestException('Không liên kết đối tác với chính nó');
    }
    const found = await this.partners.count({
      where: { id: In([partnerId, dto.relatedPartnerId]), isDeleted: false },
    });
    if (found !== 2) {
      throw new NotFoundException('Không tìm thấy đối tác cần liên kết');
    }
    // Cặp lưu theo thứ tự id để (A, B) và (B, A) là một.
    const [low, high] = [partnerId, dto.relatedPartnerId].sort();
    const existing = await this.links.findOne({
      where: { partnerId: low, relatedPartnerId: high, isDeleted: false },
    });
    if (existing) {
      throw new BadRequestException('Hai đối tác này đã được liên kết');
    }
    await this.links.save(
      this.links.create({
        partnerId: low,
        relatedPartnerId: high,
        linkType: dto.linkType ?? 'SAME_ENTITY',
        note: dto.note?.trim() || null,
        createdBy: userId,
      }),
    );
    return this.list(partnerId);
  }

  async remove(
    partnerId: string,
    linkId: string,
  ): Promise<BusinessPartnerLinkResponseDto[]> {
    const link = await this.links.findOne({
      where: { id: linkId, isDeleted: false },
    });
    if (
      !link ||
      (link.partnerId !== partnerId && link.relatedPartnerId !== partnerId)
    ) {
      throw new NotFoundException('Không tìm thấy liên kết của đối tác này');
    }
    link.isDeleted = true;
    await this.links.save(link);
    return this.list(partnerId);
  }
}

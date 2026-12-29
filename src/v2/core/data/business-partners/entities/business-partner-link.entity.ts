import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { PartnerLinkType } from '../contracts/business-partner.contract';

/**
 * Liên kết hai đối tác, không gộp: cả hai giữ mã, chứng từ và công nợ riêng. Cặp lưu theo thứ tự
 * `partnerId < relatedPartnerId` để một cặp chỉ có một dòng còn hiệu lực.
 */
@Entity({ name: 'business_partner_links_management' })
@Index(
  'UQ_business_partner_links_management_pair',
  ['partnerId', 'relatedPartnerId'],
  {
    unique: true,
    where: '"is_deleted" = false',
  },
)
export class BusinessPartnerLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @Column({ type: 'uuid', name: 'related_partner_id' })
  relatedPartnerId: string;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'link_type',
    default: 'SAME_ENTITY',
  })
  linkType: PartnerLinkType;

  @Column({ type: 'text', name: 'note', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Liên kết vụ việc garage ↔ hóa đơn của V2 (`case_invoice_links_garage`). `caseId` dùng chung id với
 * `cases_garage` (và `kgara_cases` với xe đồng bộ KGara); `invoiceId` là id `finance_invoices`.
 * Không khai báo quan hệ ORM: FK nằm ở migration, service đọc bằng truy vấn rõ ràng.
 */
@Entity('case_invoice_links_garage')
@Unique('UQ_case_invoice_links_garage_case_invoice', ['caseId', 'invoiceId'])
export class CaseInvoiceLinkGarage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_case_invoice_links_garage_case')
  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  @Index('IDX_case_invoice_links_garage_invoice')
  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({ type: 'varchar', length: 10, name: 'link_type', default: 'OUT' })
  linkType: 'IN' | 'OUT';

  @Column({ type: 'varchar', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

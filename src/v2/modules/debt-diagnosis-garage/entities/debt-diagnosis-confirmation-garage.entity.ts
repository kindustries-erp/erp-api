import { Column, Entity, Index } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base';
import type { DiagnosisParty } from '../helpers/diagnosis.types';

/** Người dùng xác nhận một dòng tiền vào đúng là tiền trả cho phiếu dịch vụ. Không đổi công nợ. */
@Entity({ name: 'debt_diagnosis_confirmations_garage' })
@Index(
  'UQ_debt_diagnosis_confirmations_garage_active',
  ['caseId', 'managementId'],
  { unique: true, where: '"is_deleted" = false' },
)
export class DebtDiagnosisConfirmationGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  @Column({ type: 'varchar', length: 20, name: 'party_type' })
  partyType: DiagnosisParty;

  @Column({ type: 'uuid', name: 'management_id' })
  managementId: string;

  @Column({ type: 'varchar', length: 64, name: 'confirmed_by', nullable: true })
  confirmedBy: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'confirmed_by_name',
    nullable: true,
  })
  confirmedByName: string | null;

  @Column({ type: 'varchar', length: 64, name: 'removed_by', nullable: true })
  removedBy: string | null;
}

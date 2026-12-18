import { Entity } from 'typeorm';
import { BaseAccountClassificationRuleEntity } from '@/v2/core/data/chart-of-accounts';

/** Quy tắc "phân loại → tài khoản". Một bảng chung, mỗi module đọc ghi đúng `scope` của mình. */
@Entity('account_classification_rules')
export class AccountClassificationRule extends BaseAccountClassificationRuleEntity {}

import { Entity } from 'typeorm';
import { BaseAccountClassificationRuleEntity } from '@/v2/core/chart-of-accounts-core';

/** Quy tắc "phân loại → tài khoản". Một bảng chung, mỗi module đọc ghi đúng `scope` của mình. */
@Entity('account_classification_rules')
export class AccountClassificationRule extends BaseAccountClassificationRuleEntity {}

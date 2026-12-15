import type { PostingRuleEntity } from '../entities/posting-rule.entity';

export function toPostingRuleResponse(rule: PostingRuleEntity) {
  return {
    id: rule.id,
    scope: rule.scope,
    direction: rule.direction,
    classificationCode: rule.classificationCode,
    note: rule.note,
    isActive: rule.isActive,
    lines: [...(rule.lines ?? [])]
      .sort((a, b) => a.sort - b.sort)
      .map((l) => ({
        id: l.id,
        side: l.side,
        accountSource: l.accountSource,
        accountId: l.accountId,
        accountCode: l.account?.accountCode ?? null,
        accountName: l.account?.accountName ?? null,
        amountBase: l.amountBase,
      })),
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

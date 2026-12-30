/** Phần đọc câu hỏi dùng chung cho các chat hỏi đáp; giữ tên cũ cho module dòng tiền. */
export {
  hasQuestionTerms,
  parseQuestionTerms as parseCashflowQuestion,
  type QuestionDate as CashflowQuestionDate,
  type QuestionTerms as CashflowQuestionTerms,
} from '@/common/utils/question-terms.util';

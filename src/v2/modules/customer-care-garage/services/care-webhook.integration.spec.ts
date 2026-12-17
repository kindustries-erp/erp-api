import { toCareFeedbackResponse } from '../helpers/customer-care.mapper';
import {
  buildCareFlow,
  CARE_FLOW_NOW,
  signedWebhook,
} from '../testing/care-flow.testing';

/**
 * Webhook Zalo trên dữ liệu thật của luồng (KINDU-3290): đánh giá, báo quản lý, user_withdraw.
 * Tin được xếp và gửi bằng service thật trước, để đánh giá ghép đúng `tracking_id` của tin đã gửi.
 */
async function sentFlow(opts: Parameters<typeof buildCareFlow>[0] = {}) {
  const flow = buildCareFlow(opts);
  await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
  await flow.dispatch.dispatchDue(CARE_FLOW_NOW);
  const [msg] = flow.db.messages;
  expect(msg.status).toBe('SENT');
  return { flow, msg };
}

function feedbackEvent(
  message: Record<string, unknown>,
  rate: number,
  extra: Record<string, unknown> = {},
) {
  return signedWebhook({
    event_name: 'user_feedback',
    message: {
      tracking_id: message.trackingId,
      msg_id: message.zaloMsgId,
      rate,
      submit_time: String(CARE_FLOW_NOW.getTime() + 60_000),
      note: '',
      feedbacks: [],
      ...extra,
    },
  });
}

describe('Chăm sóc khách: webhook Zalo (integration)', () => {
  it('đánh giá thấp có lời bình: lưu NEW, báo người nhận trong cài đặt', async () => {
    const { flow, msg } = await sentFlow();
    const { raw, header } = feedbackEvent(msg, 2, {
      note: 'Chờ lâu',
      feedbacks: ['Quy trình nhanh hơn'],
    });

    await expect(flow.webhook.handle(raw, header)).resolves.toBe('FEEDBACK');
    expect(flow.db.feedbacks).toEqual([
      expect.objectContaining({
        messageId: msg.id,
        caseId: 'c1',
        customerId: 'gc1',
        rating: 2,
        comment: 'Chờ lâu; Quy trình nhanh hơn',
        handlingStatus: 'NEW',
        receivedAt: new Date(CARE_FLOW_NOW.getTime() + 60_000),
      }),
    ]);
    const notify = flow.calls.find((c) => c.kind === 'notifyUsers');
    expect(notify?.args[0]).toEqual(['manager1']);
    expect(notify?.args[1]).toMatchObject({ type: 'WARNING' });
  });

  it('đánh giá 5 sao không lời bình: RESOLVED, không báo ai', async () => {
    const { flow, msg } = await sentFlow();
    const { raw, header } = feedbackEvent(msg, 5);
    await expect(flow.webhook.handle(raw, header)).resolves.toBe('FEEDBACK');
    expect(flow.db.feedbacks[0]).toMatchObject({ handlingStatus: 'RESOLVED' });
    expect(flow.calls.filter((c) => c.kind.startsWith('notify'))).toHaveLength(
      0,
    );
  });

  it('Zalo gửi lại cùng đánh giá: chỉ một dòng, không báo lại', async () => {
    const { flow, msg } = await sentFlow();
    const event = feedbackEvent(msg, 1);
    await flow.webhook.handle(event.raw, event.header);
    await expect(flow.webhook.handle(event.raw, event.header)).resolves.toBe(
      'NOT_MATCHED',
    );
    expect(flow.db.feedbacks).toHaveLength(1);
    expect(flow.calls.filter((c) => c.kind === 'notifyUsers')).toHaveLength(1);
  });

  it('sự kiện thử của Zalo (tracking_id không có trong DB): NOT_MATCHED, không lưu', async () => {
    const { flow } = await sentFlow();
    const { raw, header } = feedbackEvent(
      { trackingId: '1956', zaloMsgId: '7e4c33cfc20b05575c18' },
      5,
    );
    await expect(flow.webhook.handle(raw, header)).resolves.toBe('NOT_MATCHED');
    expect(flow.db.feedbacks).toHaveLength(0);
  });

  it('sai chữ ký: REJECTED, không lưu đánh giá', async () => {
    const { flow, msg } = await sentFlow();
    const { raw } = feedbackEvent(msg, 1);
    await expect(flow.webhook.handle(raw, 'mac=deadbeef')).resolves.toBe(
      'REJECTED',
    );
    expect(flow.db.feedbacks).toHaveLength(0);
  });

  it('nhân viên xử lý đánh giá: cập nhật trạng thái, response không lộ entity', async () => {
    const { flow, msg } = await sentFlow();
    const event = feedbackEvent(msg, 2);
    await flow.webhook.handle(event.raw, event.header);
    const id = flow.db.feedbacks[0].id as string;

    const { before, after } = await flow.feedbacks.updateHandling(
      id,
      { handlingStatus: 'RESOLVED', handlingNote: 'Đã gọi khách' },
      'staff1',
    );
    expect(before.handlingStatus).toBe('NEW');
    const response = toCareFeedbackResponse(after);
    expect(response).toMatchObject({
      id,
      handlingStatus: 'RESOLVED',
      handlingNote: 'Đã gọi khách',
      handledBy: 'staff1',
    });
    expect(Object.keys(response).sort()).toEqual(
      [
        'caseId',
        'comment',
        'customerId',
        'handledAt',
        'handledBy',
        'handlingNote',
        'handlingStatus',
        'id',
        'messageId',
        'rating',
        'receivedAt',
      ].sort(),
    );
  });

  it('user_withdraw không tra được SĐT: cờ theo Zalo user_id và báo quản lý', async () => {
    const { flow } = await sentFlow({ sharedPhone: null });
    const { raw, header } = signedWebhook({
      event_name: 'user_withdraw',
      user_id: 'zalo-user-2',
    });
    await expect(flow.webhook.handle(raw, header)).resolves.toBe('WITHDRAW');
    await expect(
      flow.webhook.resolveWithdrawPhone('zalo-user-2'),
    ).resolves.toBeNull();

    expect(flow.db.optOuts).toEqual([
      expect.objectContaining({
        zaloUserId: 'zalo-user-2',
        source: 'ZALO_WITHDRAW',
      }),
    ]);
    const alert = flow.calls.find((c) => c.kind === 'alert');
    expect(alert?.args[0]).toBe('WITHDRAW_NO_PHONE');
    expect(alert?.args[1]).toMatchObject({ extraUserIds: ['manager1'] });
    // tin đã gửi không bị đổi
    expect(flow.db.messages[0].status).toBe('SENT');
  });
});

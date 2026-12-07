import {
  buildCareFlow,
  careCaseRow,
  CARE_FLOW_NOW,
  CARE_FLOW_PHONE,
  signedWebhook,
} from '../testing/care-flow.testing';

/**
 * Luồng tin cảm ơn sau dịch vụ (KINDU-3289): xếp tin → gửi ZBS (giả lập HTTP Zalo) → webhook đã nhận.
 * Chạy các service thật trên DB trong bộ nhớ; không gửi tin thật.
 */
describe('Chăm sóc khách: luồng tin cảm ơn (integration)', () => {
  it('xếp tin, gửi đúng tham số và tracking_id, nhận webhook thì DELIVERED', async () => {
    const flow = buildCareFlow();

    const queued = await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    expect(queued).toMatchObject({ candidates: 1, pending: 1 });
    const [msg] = flow.db.messages;
    expect(msg).toMatchObject({
      status: 'PENDING',
      phone: CARE_FLOW_PHONE,
      dedupeKey: 'THANKS:c1',
    });

    const sent = await flow.dispatch.dispatchDue(CARE_FLOW_NOW);
    expect(sent).toMatchObject({ claimed: 1, sent: 1, stopped: false });
    expect(flow.zaloRequests).toEqual([
      {
        mode: 'development',
        phone: CARE_FLOW_PHONE,
        template_id: '678505',
        template_data: { customer_name: 'Anh Nam', plate: '51A-123.45' },
        tracking_id: msg.trackingId,
      },
    ]);
    expect(msg).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(msg.zaloMsgId).toMatch(/^zmsg-/);

    const { raw, header } = signedWebhook({
      event_name: 'user_received_message',
      message: {
        tracking_id: msg.trackingId,
        msg_id: msg.zaloMsgId,
        delivery_time: String(CARE_FLOW_NOW.getTime() + 5000),
      },
    });
    await expect(flow.webhook.handle(raw, header)).resolves.toBe('DELIVERED');
    expect(msg.status).toBe('DELIVERED');
    expect(msg.deliveredAt).toEqual(new Date(CARE_FLOW_NOW.getTime() + 5000));
  });

  it('chạy xếp tin lại trong ngày: không tạo tin trùng cho cùng phiếu', async () => {
    const flow = buildCareFlow();
    await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    const again = await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    expect(again.pending).toBe(0);
    expect(flow.db.messages).toHaveLength(1);
  });

  it('chưa đến giờ gửi của tin: job gửi không nhận tin', async () => {
    const flow = buildCareFlow({
      // giao xe 06/12 → đến hạn 08/12
      cases: [
        careCaseRow({ caseDeliveredAt: new Date('2026-12-06T04:00:00Z') }),
      ],
    });
    await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    // ngoài khoảng mốc đến hạn hôm nay thì reader thật không trả phiếu; ở đây phiếu vẫn được xếp với giờ hẹn sau
    const [msg] = flow.db.messages;
    expect((msg.scheduledAt as Date) > CARE_FLOW_NOW).toBe(true);
    await expect(
      flow.dispatch.dispatchDue(CARE_FLOW_NOW),
    ).resolves.toMatchObject({
      claimed: 0,
    });
    expect(flow.zaloRequests).toHaveLength(0);
  });

  it('khách rút đồng ý trên Zalo sau khi xếp tin: hủy tin chờ, không gọi Zalo', async () => {
    const flow = buildCareFlow({ sharedPhone: CARE_FLOW_PHONE });
    await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);

    const { raw, header } = signedWebhook({
      event_name: 'user_withdraw',
      user_id: 'zalo-user-1',
    });
    await expect(flow.webhook.handle(raw, header)).resolves.toBe('WITHDRAW');
    await flow.webhook.resolveWithdrawPhone('zalo-user-1');

    expect(flow.db.messages[0]).toMatchObject({ status: 'SKIPPED_OPT_OUT' });
    expect(
      flow.db.optOuts.filter((o) => o.revokedAt == null).map((o) => o.source),
    ).toEqual(['ZALO_WITHDRAW', 'ZALO_WITHDRAW']);
    await flow.dispatch.dispatchDue(CARE_FLOW_NOW);
    expect(flow.zaloRequests).toHaveLength(0);
  });

  it('Zalo báo khách chặn OA (-139): tin FAILED và bật cờ không nhận tin ZALO_BLOCK', async () => {
    const flow = buildCareFlow({
      reply: () => ({ error: -139, message: 'User has blocked OA' }),
    });
    await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    await flow.dispatch.dispatchDue(CARE_FLOW_NOW);

    expect(flow.db.messages[0]).toMatchObject({
      status: 'FAILED',
      errorCode: -139,
    });
    expect(flow.db.optOuts).toEqual([
      expect.objectContaining({ phone: CARE_FLOW_PHONE, source: 'ZALO_BLOCK' }),
    ]);
    await expect(flow.optOuts.isOptedOut(CARE_FLOW_PHONE)).resolves.toBe(true);
  });

  it('phiếu không còn hoàn thành lúc gửi: CANCELLED_STALE, không gọi Zalo', async () => {
    const row = careCaseRow();
    const flow = buildCareFlow({ cases: [row] });
    await flow.enqueue.enqueueThanks(CARE_FLOW_NOW);
    row.status = 'IN_PROGRESS';
    await flow.dispatch.dispatchDue(CARE_FLOW_NOW);
    expect(flow.db.messages[0]).toMatchObject({ status: 'CANCELLED_STALE' });
    expect(flow.zaloRequests).toHaveLength(0);
  });
});

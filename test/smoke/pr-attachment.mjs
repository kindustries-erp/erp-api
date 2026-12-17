// Đính 1 tệp PNG vào đề nghị mua garage: gửi duyệt bắt buộc có ít nhất 1 tệp.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

export async function attachPrFile(base, session, requestId) {
  const form = new FormData();
  form.append(
    'files',
    new Blob([PNG], { type: 'image/png' }),
    `smoke-${Date.now()}.png`,
  );
  form.append('category', 'HOP_DONG');
  const r = await fetch(
    `${base}/api/v2/procurement-requests-garage/${requestId}/attachments`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.token}` },
      body: form,
    },
  );
  if (r.status !== 200 && r.status !== 201) {
    throw new Error(`attach ${requestId} -> ${r.status} ${await r.text()}`);
  }
}

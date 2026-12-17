import { renameNetoffMarkers } from './garage-netoff-marker-rename';

describe('renameNetoffMarkers', () => {
  it('đổi mọi dòng PB-* và giữ phần còn lại', () => {
    expect(
      renameNetoffMarkers('x\n[PB-CT] a\n[PB-1080] b\n[PB-WO] c, xem [PB-WO]'),
    ).toBe(
      'x\n[Cấn trừ đợt 2] a\n[Cấn trừ đợt 2 - 1080] b\n[Cấn trừ đợt 2 - WO] c, xem [Cấn trừ đợt 2 - WO]',
    );
    expect(renameNetoffMarkers('Plan B 10/12/2026: ghi chú')).toBe(
      'Cấn trừ đợt 2 10/12/2026: ghi chú',
    );
  });

  it('chạy lại không đổi, null giữ nguyên', () => {
    const once = renameNetoffMarkers('[PB-TD] a') as string;
    expect(renameNetoffMarkers(once)).toBe(once);
    expect(renameNetoffMarkers(null)).toBeNull();
  });
});

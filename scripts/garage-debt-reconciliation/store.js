/** Chốt và ghi chú của người đối soát: tải, giữ dự phòng trong trình duyệt, tự gửi về `ket-qua.json`. Dùng chung cho hai trang. */
const createReviewStore = () => {
  const KEY = `doi-soat-garage:${document.body.dataset.page}`;
  const LOCAL = `${KEY}:v2`;
  const URL_KQ = new URL('ket-qua.json', location.href).href;
  const LABELS = {
    OK: 'Đúng',
    WRONG: 'Sai',
    ASK: 'Hỏi lại',
    SEEN: 'Đã xem',
    '': '',
  };
  const load = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  };
  // Bản trong trình duyệt chỉ để dự phòng: `pending` là các dòng máy chủ chưa nhận
  const local = load(LOCAL) || {};
  const state = local.rows || {};
  const pending = new Set(local.pending || []);
  const keep = () => {
    try {
      localStorage.setItem(
        LOCAL,
        JSON.stringify({ rows: state, pending: [...pending] }),
      );
    } catch {
      /* trình duyệt chặn lưu: máy chủ vẫn nhận */
    }
  };
  const painters = [];
  const paintAll = () => painters.forEach((paint) => paint());
  const savedText = document.getElementById('saved');
  const say = (text, bad = false) => {
    savedText.textContent = text;
    savedText.classList.toggle('bad', bad);
  };

  let loaded = false;
  let sending = false;
  let timer = 0;
  const later = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  };
  const ask = async (options) => {
    const res = await fetch(URL_KQ, { cache: 'no-store', ...options });
    if (!res.ok)
      throw new Error(
        (await res.json().catch(() => ({}))).message || res.status,
      );
    return res.json();
  };

  /** Lần đầu lấy kết quả từ máy chủ, sau đó gửi các dòng đang chờ. Lỗi thì giữ lại và thử tiếp. */
  async function sync() {
    if (sending) return;
    sending = true;
    try {
      if (!loaded) {
        const { rows } = await ask();
        for (const [key, row] of Object.entries(rows))
          if (!pending.has(key)) state[key] = row;
        // Dòng máy chủ không có và cũng không chờ gửi là bản cũ của trình duyệt này
        for (const key of Object.keys(state)) {
          if (!rows[key] && !pending.has(key)) delete state[key];
        }
        for (const [key, old] of Object.entries(load(KEY) || {})) {
          if (state[key] || !(old.done || old.note)) continue;
          state[key] = {
            verdict: old.done ? 'SEEN' : '',
            note: old.note || '',
          };
          pending.add(key);
        }
        loaded = true;
        keep();
        paintAll();
        say('Kết quả tự lưu về máy chủ');
      }
      if (pending.size) {
        say('Đang lưu…');
        const sent = {};
        for (const key of pending) {
          sent[key] = { verdict: state[key].verdict, note: state[key].note };
        }
        const body = JSON.stringify({ rows: sent });
        const { at } = await ask({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: body.length < 60000,
        });
        for (const [key, row] of Object.entries(sent)) {
          // Người dùng sửa tiếp trong lúc gửi thì để lại cho lượt sau
          if (
            state[key].verdict === row.verdict &&
            state[key].note === row.note
          ) {
            pending.delete(key);
          }
        }
        keep();
        const time = new Date(at).toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        });
        say(`Đã lưu ${time}`);
        if (pending.size) later(300);
      }
      localStorage.removeItem(KEY);
    } catch (error) {
      say(
        `Chưa ${loaded ? 'lưu' : 'tải'} được, đang thử lại (${error.message})`,
        true,
      );
      later(4000);
    } finally {
      sending = false;
    }
  }
  const change = (key, patch, wait) => {
    state[key] = { verdict: '', note: '', ...state[key], ...patch };
    pending.add(key);
    keep();
    say('Chưa lưu…');
    later(wait);
  };
  addEventListener('online', () => later(0));
  addEventListener('visibilitychange', () => {
    if (document.hidden && pending.size) sync();
  });
  const verdictOf = (r) => state[r.dataset.key]?.verdict || '';
  const decided = (r) => ['OK', 'WRONG', 'ASK'].includes(verdictOf(r));
  return { LABELS, state, painters, change, verdictOf, decided, sync };
};

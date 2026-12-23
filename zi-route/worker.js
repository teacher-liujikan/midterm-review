// 生字差異化闖關・Cloudflare Worker 後台（不用 AI、不用金鑰）
// 部署：Cloudflare → Workers → 建立 → 名稱填 zi-route → 貼上這份程式 → 部署
// 再到 Storage & Databases → D1 → 建立資料庫（名稱 zi-route）
// 回到這個 Worker → 設定 → 繫結(Bindings) → 新增 D1 資料庫，變數名稱填 DB，選 zi-route → 部署
// 資料表會自動建立；班級資料 60 天後自動刪除。
// © 范范老師（老師媽咪）設計｜歡迎教學使用，請勿商用

const ALLOW = ['https://teacher-liujikan.github.io', 'http://localhost:8765'];
const KEEP_DAYS = 60;

const hdr = req => {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : ALLOW[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
  };
};
const J = (req, o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: hdr(req) });
const rnd = (n, abc) => { const a = crypto.getRandomValues(new Uint8Array(n)); return [...a].map(x => abc[x % abc.length]).join(''); };

async function setup(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS cls (code TEXT PRIMARY KEY, tkey TEXT, cfg TEXT, made INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS rec (code TEXT, seat INTEGER, stage TEXT, data TEXT, at INTEGER, PRIMARY KEY (code, seat, stage))'),
  ]);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: hdr(req) });
    if (req.method !== 'POST') return J(req, { ok: true, msg: '生字差異化闖關後台運作中' });
    if (!env.DB) return J(req, { error: '後台還沒繫結 D1 資料庫（變數名稱 DB）' }, 500);
    const db = env.DB;
    let b; try { b = await req.json(); } catch { return J(req, { error: '資料格式不對' }, 400); }
    await setup(db);
    const now = Date.now();

    if (b.act === 'open') {
      const cfg = b.cfg || {};
      if (!cfg.ed || !cfg.gr || !Array.isArray(cfg.ls) || !cfg.ls.length) return J(req, { error: '請先選版本、年級和課次' }, 400);
      const safe = { ed: String(cfg.ed).slice(0, 10), gr: String(cfg.gr).slice(0, 4), ls: cfg.ls.slice(0, 20).map(Number), name: String(cfg.name || '').slice(0, 20) };
      // 順便清掉過期資料
      const old = now - KEEP_DAYS * 864e5;
      await db.batch([db.prepare('DELETE FROM rec WHERE at < ?').bind(old), db.prepare('DELETE FROM cls WHERE made < ?').bind(old)]);
      let code;
      for (let i = 0; i < 5; i++) {
        code = rnd(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
        if (!(await db.prepare('SELECT 1 FROM cls WHERE code=?').bind(code).first())) break;
      }
      const tkey = rnd(6, '0123456789');
      await db.prepare('INSERT INTO cls VALUES (?,?,?,?)').bind(code, tkey, JSON.stringify(safe), now).run();
      return J(req, { ok: true, code, tkey });
    }

    const code = String(b.code || '').toUpperCase().slice(0, 8);
    const c = await db.prepare('SELECT * FROM cls WHERE code=?').bind(code).first();
    if (!c) return J(req, { error: '找不到這個班級代碼，請再確認一次' }, 404);

    if (b.act === 'cfg') return J(req, { ok: true, cfg: JSON.parse(c.cfg) });

    if (b.act === 'save') {
      const seat = Math.round(Number(b.seat));
      if (!(seat >= 1 && seat <= 40)) return J(req, { error: '座號要是 1～40' }, 400);
      if (!['pre', 'route', 'post'].includes(b.stage)) return J(req, { error: '資料不對' }, 400);
      const data = JSON.stringify(b.data || {}).slice(0, 4000);
      await db.prepare('INSERT OR REPLACE INTO rec VALUES (?,?,?,?,?)').bind(code, seat, b.stage, data, now).run();
      return J(req, { ok: true });
    }

    if (b.act === 'dash' || b.act === 'reset') {
      if (String(b.tkey || '') !== c.tkey) return J(req, { error: '老師碼不對' }, 403);
      if (b.act === 'reset') {
        const seat = Math.round(Number(b.seat));
        await db.prepare('DELETE FROM rec WHERE code=? AND seat=?').bind(code, seat).run();
        return J(req, { ok: true });
      }
      const r = await db.prepare('SELECT seat, stage, data, at FROM rec WHERE code=? ORDER BY seat').bind(code).all();
      return J(req, { ok: true, cfg: JSON.parse(c.cfg), recs: r.results.map(x => ({ ...x, data: JSON.parse(x.data) })) });
    }
    return J(req, { error: '不認得的動作' }, 400);
  },
};

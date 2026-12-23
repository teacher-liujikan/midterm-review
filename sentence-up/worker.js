// 句子升級產生器・Cloudflare Worker（後台）
// 部署：Cloudflare → Workers → 建立 → 名稱填 sentence-up → 貼上這份程式 → 部署
// 設定 → 變數與密碼（Secrets）：
//   ANTHROPIC_API_KEY  你的 Claude API 金鑰（必填，只放這裡，網頁看不到）
//   EVENT_CODE         研習當天公布的活動碼，例如 1225（選填；有設定才需要輸入）
// © 范范老師（老師媽咪）設計｜歡迎教學使用，請勿商用

const MODEL = 'claude-haiku-5-5'; // 想要更好的品質可改成 'claude-sonnet-5-5'（費用較高）
const ALLOW = ['https://teacher-liujikan.github.io', 'http://localhost:8765'];

const SYS = `你是台灣國小國語科的資深老師，熟悉差異化教學與「句子升級」設計。
老師會給你一篇課文（文字或照片）。請只根據這篇課文裡真的出現的句型與修辭，設計「句子升級階梯」，讓不同程度的學生都寫得出來。
規則：
1. 全部用台灣繁體中文與台灣用語，符合指定年級的程度，不用簡體字。
2. 從課文挑出四個由簡到難的技巧：第1層通常是課文裡的基本句型骨架；第2、3層是課文裡出現的修辭（例如摹寫、擬人、譬喻、誇飾、排比、疊字等，以課文實際有的為準）；第4層是課文裡較難的句型或關聯詞。
3. 每層都要附上課文原句（必須逐字出自課文，不可編造）。如果是照片，先讀出課文文字。
4. 四層都圍繞同一個「主角」寫，四句接起來要能成為一段通順的小短文，第2～4句可以用「它／他」代替主角。
5. 任務說明要讓孩子一看就懂，句子短；提示詞給 3～5 個孩子用得到的語詞。
6. 只輸出 JSON，不要任何其他文字。格式：
{"lesson":"課名（看不出來就寫空字串）","hero":"主角","levels":[{"skill":"技巧名稱，例如 句型「＿的＿好＿」 或 擬人","source":"課文原句","task":"給學生的任務說明","frame":"填空骨架，例如 ＿＿的＿＿好＿＿！","hints":["提示詞"],"example":"用主角寫的範例句"}],"paragraph":"四句範例句連成的小短文","tip":"給老師的一句使用建議"}`;

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : ALLOW[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
  };
}
const out = (req, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors(req) });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    if (req.method !== 'POST') return out(req, { ok: true, msg: '句子升級產生器後台運作中' });
    let b;
    try { b = await req.json(); } catch { return out(req, { error: '資料格式不對' }, 400); }

    if (env.EVENT_CODE && String(b.code || '').trim() !== String(env.EVENT_CODE).trim())
      return out(req, { error: '活動碼不對，請看講師公布的活動碼' }, 403);
    if (b.ping) return out(req, { ok: true });
    if (!env.ANTHROPIC_API_KEY) return out(req, { error: '後台還沒設定 AI 金鑰' }, 500);

    const text = String(b.text || '').slice(0, 4000);
    const imgs = Array.isArray(b.images) ? b.images.slice(0, 3) : [];
    if (!text.trim() && !imgs.length) return out(req, { error: '請先貼上課文或拍一張課文照片' }, 400);
    for (const s of imgs) if (typeof s !== 'string' || s.length > 2_000_000) return out(req, { error: '照片太大了，請重拍或少拍幾張' }, 400);

    const grade = String(b.grade || '三').slice(0, 2);
    const hero = String(b.hero || '').slice(0, 20).trim();
    const content = [];
    for (const s of imgs) {
      const m = s.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (m) content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    }
    content.push({
      type: 'text',
      text: `年級：國小${grade}年級\n主角：${hero || '請你依課文挑一個容易發揮的主角'}\n${text.trim() ? '課文：\n' + text : '課文在上面的照片裡。'}`,
    });

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 2500, system: SYS, messages: [{ role: 'user', content }] }),
    });
    if (!r.ok) {
      const t = await r.text();
      return out(req, { error: r.status === 429 ? '使用的人太多了，請等 30 秒再按一次' : 'AI 暫時沒有回應，請再按一次', detail: t.slice(0, 300) }, 502);
    }
    const j = await r.json();
    const raw = (j.content || []).map(c => c.text || '').join('');
    const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
    try {
      const data = JSON.parse(raw.slice(s, e + 1));
      if (!Array.isArray(data.levels) || !data.levels.length) throw 0;
      return out(req, { ok: true, data });
    } catch {
      return out(req, { error: 'AI 回傳的格式怪怪的，請再按一次' }, 502);
    }
  },
};

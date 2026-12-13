// 地上波・無料BSの放送データを「しょぼいカレンダー」から取得して tv-data.js に保存する。
// 使い方:  node update-tv.js            … 前・今・次のクールを取得
//          node update-tv.js FALL 2026  … 指定したクールだけ取得
// しょぼいカレンダーはブラウザから直接読めない（CORS 非対応）ため、このスクリプトで事前に取得する。
// サーバーに負担をかけないよう、リクエストは 1 秒ずつ間隔をあけて順番に送る。
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'tv-data.js');
const API = 'https://cal.syoboi.jp/db.php';
const SEAS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const MON = { WINTER: 1, SPRING: 4, SUMMER: 7, FALL: 10 };

// 地上波：テレビの地域グループ（関東・近畿・全国・東海・中国・北海道・九州・東北・甲信越・四国・北陸・沖縄）
const TV_GROUPS = new Set(['1', '8', '11', '13', '14', '18', '19', '20', '21', '22', '25', '26', '27']);
const TV_EXCLUDE = new Set(['192', '245']); // NHKワンセグ2、J:COMテレビ（ケーブル）
// 無料BS：NHK BS、民放BS（BS日テレ・BS朝日・BS-TBS・BSテレ東・BSフジ）、BS11、BS12、BS松竹東急、BSよしもと、BSJapanext、BS10、J:COM BS、BSスカパー！
const BS_FREE = new Set(['9', '10', '11', '179', '283', '15', '16', '17', '18', '71', '288', '128', '129', '271', '272', '273', '285', '287', '196']);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const dec = s => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'").replace(/&amp;/g, '&');
const tag = (x, t) => dec((x.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1]);
const items = (xml, t) => [...xml.matchAll(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'g'))].map(m => m[1]);

async function get(params) {
  const url = API + '?' + new URLSearchParams(params);
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': 'anime-season-list/1.0' } });
    if (r.ok) { await sleep(1000); return r.text(); }
    await sleep(3000);
  }
  throw new Error('取得できませんでした: ' + url);
}

const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}${pad(m)}${pad(d)}`;

async function fetchSeason(s, y, chs) {
  const m0 = MON[s];
  const tids = new Map(); // TID → 放送局名の集合
  // 各月の 8〜14 日の 1 週間ずつを見る（毎週放送なので 1 週間で全曜日がそろう）
  for (let k = 0; k < 3; k++) {
    const m = m0 + k;
    const range = `${ymd(y, m, 8)}_000000-${ymd(y, m, 14)}_235959`;
    const xml = await get({ Command: 'ProgLookup', Range: range, ChID: [...chs.keys()].join(',') });
    for (const p of items(xml, 'ProgItem')) {
      if (tag(p, 'Deleted') === '1') continue;
      if (Number(tag(p, 'Flag')) & 8) continue; // 再放送は除く
      const tid = tag(p, 'TID'), ch = chs.get(tag(p, 'ChID'));
      if (!tid || !ch) continue;
      if (!tids.has(tid)) tids.set(tid, new Set());
      tids.get(tid).add(ch);
    }
    console.log(`  ${y}/${m}/8〜14: 番組 ${tids.size} 件`);
  }
  // 作品名を 50 件ずつ取得
  const out = [];
  const list = [...tids.keys()];
  for (let i = 0; i < list.length; i += 50) {
    const xml = await get({ Command: 'TitleLookup', TID: list.slice(i, i + 50).join(',') });
    for (const t of items(xml, 'TitleItem')) {
      const tid = tag(t, 'TID'), title = tag(t, 'Title');
      if (title && tids.has(tid)) out.push([title, [...tids.get(tid)]]);
    }
  }
  return out;
}

function seasonsToFetch() {
  const [s, y] = process.argv.slice(2);
  if (s) {
    if (!SEAS.includes(s.toUpperCase()) || !/^\d{4}$/.test(y || '')) throw new Error('例: node update-tv.js FALL 2026');
    return [{ s: s.toUpperCase(), y: Number(y) }];
  }
  const d = new Date(Date.now() + 9 * 3600e3);
  const cur = { y: d.getUTCFullYear(), i: Math.floor(d.getUTCMonth() / 3) };
  return [-1, 0, 1].map(o => {
    let i = cur.i + o, y = cur.y;
    if (i < 0) { i = 3; y--; } if (i > 3) { i = 0; y++; }
    return { s: SEAS[i], y };
  });
}

(async () => {
  const targets = seasonsToFetch();
  let data = { updated: '', seasons: {} };
  if (fs.existsSync(OUT)) {
    try { data = JSON.parse(fs.readFileSync(OUT, 'utf8').replace(/^[^{]*/, '').replace(/;\s*$/, '')); } catch { }
  }
  const chXml = await get({ Command: 'ChLookup' });
  const chs = new Map();
  for (const c of items(chXml, 'ChItem')) {
    const id = tag(c, 'ChID'), g = tag(c, 'ChGID');
    if ((TV_GROUPS.has(g) && !TV_EXCLUDE.has(id)) || BS_FREE.has(id)) chs.set(id, tag(c, 'ChName'));
  }
  console.log(`対象チャンネル: ${chs.size} 局`);
  for (const { s, y } of targets) {
    console.log(`${y}年 ${s} を取得中…`);
    const list = await fetchSeason(s, y, chs);
    data.seasons[s + y] = list;
    console.log(`  → 地上波・無料BSの作品 ${list.length} 件`);
  }
  const d = new Date(Date.now() + 9 * 3600e3);
  data.updated = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  fs.writeFileSync(OUT, '// update-tv.js が生成（しょぼいカレンダーの地上波・無料BSの放送データ）。手で編集しない。\nwindow.TV_DATA=' + JSON.stringify(data) + ';\n');
  console.log('保存しました: ' + OUT);
})().catch(e => { console.error(e.message); process.exit(1); });

// 全期間検索用に、AniList の日本のアニメ（MV を除く）の作品名一覧を titles.json に保存する。
// 使い方:  node update-titles.js
// AniList の検索は日本語の言葉をうまく区切れず「転生」で「無職転生」が出ないため、アプリ側で作品名の一部一致で探す。
// AniList は 1 つの条件で 5000 件までしかたどれないので、開始年ごとに分けて取る。回数制限（1 分 30 回）に合わせて間を空ける。
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'titles.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SEAS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const FMT = { TV: 'T', TV_SHORT: 'S', MOVIE: 'M', SPECIAL: 'P', OVA: 'O', ONA: 'N' };
const JA = /[ぁ-んァ-ヶ一-龠々ー]/;
const Q = `query($p:Int,$a:FuzzyDateInt,$b:FuzzyDateInt,$st:MediaStatus){Page(page:$p,perPage:50){pageInfo{hasNextPage}
  media(type:ANIME,countryOfOrigin:"JP",format_not:MUSIC,startDate_greater:$a,startDate_lesser:$b,status:$st,sort:ID){
  id title{native romaji} synonyms format season seasonYear startDate{year month} popularity}}}`;

let calls = 0;
async function gql(variables) {
  for (let tries = 0; ; tries++) {
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: Q, variables }) });
    calls++;
    if (r.status === 429 || r.status >= 500) {
      if (tries > 8) throw new Error('AniList から取得できませんでした: ' + r.status);
      await sleep((Number(r.headers.get('retry-after')) || 30) * 1000 + 1000);
      continue;
    }
    const j = await r.json();
    if (!j.data?.Page) throw new Error('AniList のエラー: ' + JSON.stringify(j.errors));
    await sleep(2200);
    return j.data.Page;
  }
}
async function bucket(v, label) {
  const out = [];
  for (let p = 1; ; p++) {
    const d = await gql({ ...v, p });
    out.push(...d.media);
    if (!d.pageInfo.hasNextPage) break;
  }
  console.log(label, out.length);
  return out;
}

(async () => {
  const all = new Map();
  const add = l => { for (const m of l) all.set(m.id, m); };
  const last = new Date().getFullYear() + 3;
  add(await bucket({ b: 19600000 }, '〜1959'));
  for (let y = 1960; y <= last; y++) add(await bucket({ a: y * 10000 - 1, b: (y + 1) * 10000 }, String(y)));
  add(await bucket({ st: 'NOT_YET_RELEASED' }, '放送前（時期未定を含む）'));

  const rows = [];
  for (const m of all.values()) {
    const name = m.title.native || m.title.romaji;
    if (!name || !FMT[m.format]) continue;
    // 別名は日本語を含むものだけ（略称など）。作品名と同じものは省く
    const syn = [...new Set((m.synonyms || []).filter(s => JA.test(s) && s !== name && s.length <= 60))].slice(0, 6);
    const st = m.startDate || {};
    const sk = m.season && m.seasonYear ? m.season + m.seasonYear : st.year && st.month ? SEAS[Math.floor((st.month - 1) / 3)] + st.year : '';
    rows.push([m.id, name, syn.join('|'), sk, FMT[m.format], m.popularity || 0]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  if (rows.length < 5000) throw new Error('件数が少なすぎます: ' + rows.length); // 取得失敗で空のデータを公開しないように
  const d = new Date(Date.now() + 9 * 3600e3), pad = n => String(n).padStart(2, '0');
  const data = { updated: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, rows };
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${rows.length} 作品を保存（問い合わせ ${calls} 回、${(fs.statSync(OUT).size / 1024).toFixed(0)} KB）`);
})().catch(e => { console.error(e.message); process.exit(1); });

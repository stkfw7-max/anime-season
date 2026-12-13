// 日本のプライム会員特典（見放題）のアニメのタイトル一覧を JustWatch から取得して prime-data.js に保存する。
// 使い方:  node update-prime.js
// JustWatch は github.io などからのブラウザの読み込みを許可していないため、公開版ではこのファイルを使う。
// （localhost や index.html を直接開いたときは、ブラウザが JustWatch から直接取得する）
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'prime-data.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Q = ot => `query($a:String){popularTitles(country:JP,first:100,after:$a,filter:{packages:["amp"],monetizationTypes:[FLATRATE],genres:["ani"],objectTypes:[${ot}]}){pageInfo{hasNextPage endCursor} edges{node{content(country:JP,language:"ja"){title originalTitle}}}}}`;

(async () => {
  const raw = new Set();
  for (const ot of ['SHOW', 'MOVIE']) {
    let after = null;
    for (let i = 0; i < 40; i++) {
      const r = await fetch('https://apis.justwatch.com/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'anime-season-list/1.0' }, body: JSON.stringify({ query: Q(ot), variables: { a: after } }) });
      if (r.status === 429) { await sleep(5000); i--; continue; }
      const p = (await r.json()).data?.popularTitles;
      if (!p) throw new Error('取得できませんでした');
      for (const e of p.edges) for (const t of [e.node.content?.title, e.node.content?.originalTitle]) if (t) raw.add(t);
      if (!p.pageInfo.hasNextPage) break;
      after = p.pageInfo.endCursor;
      await sleep(500);
    }
  }
  if (raw.size < 100) throw new Error('件数が少なすぎます: ' + raw.size); // 取得失敗で空のデータを公開しないように
  const d = new Date(Date.now() + 9 * 3600e3), pad = n => String(n).padStart(2, '0');
  const data = { updated: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, titles: [...raw].sort() };
  fs.writeFileSync(OUT, '// update-prime.js が生成（JustWatch の日本のプライム見放題アニメのタイトル）。手で編集しない。\nwindow.PRIME_DATA=' + JSON.stringify(data) + ';\n');
  console.log(`保存しました: ${OUT}（${raw.size} 件）`);
})().catch(e => { console.error(e.message); process.exit(1); });

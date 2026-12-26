// The private location page is a data-free shell. Only the tab holds the bearer
// token. No map requests run until the user unlocks the page.
export function locationPage(): string {
  return `<!doctype html>
<html lang="zh-Hant"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="strict-origin">
<title>位置足跡 · Infovore</title>
<style>
:root{color-scheme:light dark;--bg:#f4f3ef;--card:#fff;--ink:#15171c;--muted:#565d67;--line:#dededb;--accent:#3d5f8f;--soft:#e8edf5;--gold:#7a5c2c;--error:#a32b24;--track:#ba490f;--visit:#335884;--halo:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e0f12;--card:#16181d;--ink:#f3f4f6;--muted:#aab1bb;--line:#343940;--accent:#a9c1e6;--soft:#252f40;--gold:#cfae78;--error:#ffaba4;--track:#ff994f;--visit:#a9c1e6;--halo:#20242b}}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--bg);font:16px/1.55 system-ui,"PingFang TC","Noto Sans TC",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
[hidden]{display:none!important}a{color:var(--accent);text-underline-offset:4px}p,h1,h2{margin:0}h1{font-size:clamp(26px,4vw,36px);line-height:1.3}h2{font-size:18px}
button,input{min-width:0;min-height:48px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:inherit;font:inherit;padding:8px 14px}
button{cursor:pointer;font-weight:600}@media(hover:hover){button:hover:enabled{background:var(--soft);border-color:var(--accent)}}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}input:not([type=checkbox]){border-color:var(--muted)}input[aria-invalid=true]{border-color:var(--error)}#title:focus{outline:none}
.primary:disabled{opacity:1;cursor:wait}.primary,.primary:hover:enabled{background:var(--accent);color:var(--bg);border-color:var(--accent)}.primary:hover:enabled{filter:brightness(1.1)}
.meta,.time{font-size:14px;color:var(--muted)}.meta{white-space:pre-line}.label{font-size:14px;font-weight:650;color:var(--gold);letter-spacing:.05em}
header{border-bottom:1px solid var(--line)}.wrap{max-width:1192px;margin:auto;padding-inline:24px}.row,.brand,.tools,.dates,.legend,.fog{display:flex;align-items:center;gap:10px}.row,.fog{justify-content:space-between;flex-wrap:wrap}
header .row{min-height:72px}.brand{text-decoration:none;font-size:22px;font-weight:700;letter-spacing:-.6px;color:var(--ink);min-height:48px}.brand img{border-radius:9px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:22px;min-width:0}
#unlock{max-width:480px;margin:clamp(32px,10vh,120px) auto;padding:clamp(22px,5vw,40px);box-shadow:0 14px 40px -28px #15171c55}
#unlock h1{margin:6px 0 10px}#unlock label{display:block;font-weight:650;margin-top:26px}#unlock input,#unlock button{width:100%;margin-top:8px}
#unlock button{margin-top:20px}#unlock .meta{margin-top:10px}#unlock .privacy{padding-top:16px;margin-top:22px;border-top:1px solid var(--line)}
#error{color:var(--error);margin-top:10px;font-size:15px}#error:empty{margin:0}#unlock code{font-size:13px}
main{padding-block-end:44px}.heading{padding-block:28px 20px}.heading .meta{margin-top:4px}.tools,.dates{flex-wrap:wrap;gap:8px}.dates button,.icon{min-width:48px;padding:6px 10px;font-size:21px}
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-bottom:16px}.week button{display:grid;justify-items:center;gap:1px;min-height:62px;padding:6px 2px 8px;border-radius:12px;font-weight:400;line-height:1.25}.week span{color:var(--muted);font-size:14px}.week b{font-size:18px;font-variant-numeric:tabular-nums}.week i{width:6px;height:6px;border-radius:50%;background:transparent}.week .has i{background:var(--track)}.week [aria-current]{background:var(--accent);border-color:var(--accent);color:var(--bg)}.week [aria-current] span{color:inherit}.week [aria-current].has i{background:currentColor}.week button:disabled{opacity:.4;cursor:default}
.secret{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}.secret input{width:100%}
.picker{display:grid;position:relative;width:178px;min-height:48px;place-items:center;border-radius:12px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line)}
.picker:hover{box-shadow:inset 0 0 0 1px var(--accent)}#dateText{font-weight:600;white-space:nowrap}
#day{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;padding-inline:6px}
#day::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:auto;height:auto;cursor:pointer}
#day:focus-visible{opacity:1}#day:focus-visible::-webkit-calendar-picker-indicator{position:static;width:1em;height:1em}
#today{font-size:16px}.icon{display:grid;place-items:center}.icon svg{width:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#notice{padding:clamp(28px,7vh,72px) 20px;text-align:center}#notice p{margin:8px auto 0;max-width:38em;text-wrap:balance}#notice button{margin-top:20px}
.layout.no-day{display:block;margin-top:16px}.no-day #journey{padding:0}.layout{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(340px,1fr);gap:20px;align-items:start}
#journey{padding:0;overflow:hidden}.summary{padding:16px 20px}.number{font-size:26px;font-weight:700}.summary .meta{margin-top:3px}
.map{height:clamp(320px,49vh,540px);position:relative;overflow:hidden;background:var(--line);touch-action:none;cursor:grab;isolation:isolate}
.map:focus-visible{outline-offset:-4px}.map:active{cursor:grabbing}.map img{position:absolute;width:256px;height:256px;user-select:none;-webkit-user-drag:none;pointer-events:none}
#overlay,#plane{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}#plane{transform-origin:0 0}
@media(prefers-color-scheme:dark){#tiles img{filter:invert(.83) hue-rotate(180deg) saturate(.6)}#fog img{filter:invert(1) opacity(.42)}}
.fogkey{width:16px;height:16px;border-radius:4px;border:1px solid var(--line);background:rgba(17,24,39,.59)}@media(prefers-color-scheme:dark){.fogkey{background:rgba(238,231,216,.3)}}
.zoom{position:absolute;right:12px;top:12px;display:grid;gap:6px}.zoom button{width:48px;font-size:22px;padding:0;box-shadow:0 2px 8px #1112}
.credit{position:absolute;right:0;bottom:0;background:var(--card);font-size:12px;padding:4px 8px;border-top-left-radius:8px}
.legend{padding:6px 18px;flex-wrap:wrap;gap:12px;min-height:56px}.legend span:before,.kind:before{content:"";display:inline-block;width:10px;height:10px;background:var(--accent);border-radius:50%;margin-right:6px}
.legend .track:before,.trip .kind:before{width:18px;height:4px;vertical-align:middle;background:var(--track);border-radius:3px}
#fit{margin-left:auto;color:var(--accent);padding:6px 10px;font-size:15px;border-color:transparent}
.fog{margin-top:16px;padding:14px 20px;justify-content:flex-start;gap:10px 32px}.fog strong{font-size:18px}#fogLabel{display:flex;gap:8px;align-items:center;min-height:48px;cursor:pointer}
#fogToggle{width:22px;height:22px;min-height:0;margin:0;accent-color:var(--accent)}#fogMeta{flex:1 1 280px}#tileError{padding:8px 20px;color:var(--error)}
#noMap{padding:0 20px 18px}.stop{display:inline-flex;align-items:center;gap:7px}.stop:before{display:none}.stop b{background:var(--visit);color:var(--halo);display:inline-grid;place-items:center;min-width:22px;height:22px;padding-inline:4px;border-radius:20px;font-size:13px}
#message:not(:empty){margin-top:10px}.entry{padding:18px 0;border-top:1px solid var(--line)}.entry:first-child{margin-top:14px}.entry:last-child{padding-bottom:0}
.kind{color:var(--accent);font-weight:600;font-size:14px}.entry h3{margin:4px 0;font-size:17px}.entry button{border:0;color:var(--accent);padding:6px 0;background:transparent;font-size:15px}.entry a,#nowLink{display:inline-flex;align-items:center;min-height:48px;font-size:15px}
.entry .actions{justify-content:flex-start;gap:20px}.entry button[aria-pressed=true]{text-decoration:underline;text-underline-offset:5px}
.archive{margin-top:20px;display:grid;grid-template-columns:1fr 1fr;gap:24px}.archive .meta{margin-top:6px}.archive section+section{padding-left:24px;border-left:1px solid var(--line)}
#now{font-size:19px;font-weight:600;margin-top:6px}footer{margin-top:16px}
@media(max-width:820px){.layout,.archive{grid-template-columns:1fr;gap:14px}.archive section+section{border:0;padding:14px 0 0;border-top:1px solid var(--line)}.wrap{padding-inline:16px}.heading{padding-block:18px 14px}.panel{padding:18px}.map{height:clamp(230px,30svh,330px)}header .row{min-height:64px}.tools{width:100%;justify-content:space-between}.summary,.fog{padding:14px 16px}.number{font-size:23px}.dates{flex:1;flex-wrap:nowrap}.dates .picker{width:0;flex:1;min-width:130px}.legend{padding-inline:14px;gap:6px}.meta{font-size:14px}}
@media(max-width:520px){.heading>div:first-child{display:flex;align-items:baseline;justify-content:space-between;width:100%;gap:6px;flex-wrap:wrap}.summary{padding-block:10px}.legend{justify-content:space-between;padding:2px 12px}#fit{margin-left:0;padding-inline:4px}.entry{padding:14px 0}.entry:first-child{margin-top:10px}}
@media(max-width:420px){.tools,.dates{gap:5px}.picker,#day{font-size:15px}#day{padding-inline:4px}#today{padding-inline:8px}.dates button,.icon{padding-inline:6px}}
@media(max-width:368px){.tools{flex-wrap:nowrap}.dates{display:grid;grid-template-columns:48px minmax(130px,1fr) 48px}.dates .picker{width:100%}#today{grid-column:1/-1}.tools{align-items:flex-start}#refresh{min-width:48px}.wrap{padding-inline:10px}}
</style><script src="/location.js" defer></script></head>
<body>
<header><div class="wrap row">
  <a class="brand" href="/"><img src="/logos/infovore.png?v=muted" width="36" height="36" alt="">infovore</a>
  <span class="meta" id="private">私人紀錄</span><button id="logout" hidden>鎖定</button>
</div></header>
<main class="wrap">
<form id="unlock" class="panel" autocomplete="off">
  <div class="label">私人位置紀錄</div><h1>位置足跡</h1>
  <p>解鎖後就能查看手機記錄的路線，以及從 Google 地圖時間軸匯入的停留與移動。</p>
  <label for="token">存取金鑰</label>
  <div class="secret"><input id="token" type="password" autocomplete="off" spellcheck="false" required minlength="32" aria-describedby="hint error" placeholder="貼上金鑰"><button type="button" id="reveal" aria-pressed="false" aria-controls="token">顯示</button></div>
  <p id="error" role="alert"></p>
  <p class="meta" id="hint">就是 Infovore App「連線設定」裡的存取金鑰，至少 32 個字元。伺服器若另設了位置專用金鑰，請改用那一把。</p>
  <button id="submit" class="primary">解鎖</button>
  <button type="button" id="cancel" hidden>取消</button>
  <p class="meta privacy">金鑰只保留在此分頁。鎖定、重新整理網頁或離開後，需要再次輸入。</p>
</form>
<div id="workspace" hidden>
  <div class="heading row">
    <div><h1 id="title" tabindex="-1">位置足跡</h1><p class="meta" id="dateLabel"></p></div>
    <div class="tools">
      <div class="dates"><button id="previous" aria-label="前一天">←</button><label class="picker"><span id="dateText" aria-hidden="true"></span><input id="day" type="date" aria-label="日期" required></label><button id="next" aria-label="後一天">→</button><button id="today">今天</button></div>
      <button id="refresh" class="icon" aria-label="重新整理" title="重新整理"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 5v6h-6M20 11a8 8 0 1 0-2 6"/></svg></button>
    </div>
  </div>
  <nav id="week" class="week" aria-label="鄰近七天，有圓點的日子有紀錄"></nav>
  <div id="notice" class="panel" hidden><h2 id="noticeTitle"></h2><p class="meta" id="noticeText"></p><button id="retry" class="primary">重試</button></div>
  <div id="results" hidden>
    <div class="layout" id="dayLayout">
      <section class="panel" id="journey" aria-label="當天路線">
        <div class="summary row" id="summary"><div><h2>當天移動</h2><p class="meta" id="counts"></p></div><strong id="distance" class="number"></strong></div>
        <div id="map" class="map" tabindex="0" role="region" aria-label="當天軌跡地圖，方向鍵移動，加減鍵縮放，Home 回到全程">
          <div id="plane"><div id="tiles"></div><div id="fog"></div><svg id="overlay" aria-hidden="true"></svg></div>
          <div class="zoom"><button id="zoomIn" aria-label="放大">+</button><button id="zoomOut" aria-label="縮小">−</button></div>
          <div class="credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></div>
        </div>
        <div class="legend meta" id="legend"><span class="track" id="trackKey">路線</span><span id="visitKey">停留</span><label id="fogLabel"><input id="fogToggle" type="checkbox"><i class="fogkey" aria-hidden="true"></i>未探索的地方</label><button id="fit">顯示全程</button></div>
        <p id="noMap" class="meta" hidden>這一天的移動沒有座標，無法顯示路線。</p>
        <p id="tileError" class="meta" role="status" hidden></p>
      </section>
      <section class="panel" id="events"><h2>當天時間軸</h2><p id="message" class="meta"></p><div id="timeline"></div></section>
    </div>
    <div id="fogPanel" class="panel fog" hidden>
      <div><p class="label">Fog of World</p><strong>累計探索 <span id="fogArea"></span></strong></div>
      <button id="explore" hidden>查看探索地圖</button>
      <p id="fogMeta" class="meta"></p>
    </div>
    <aside class="archive panel">
      <section><h2>最近一次定位</h2><p id="now"></p><p id="nowMeta" class="meta"></p><a id="nowLink" target="_blank" rel="noopener noreferrer" hidden>在 Google 地圖開啟 ↗</a></section>
      <section><h2>全部紀錄</h2><p id="status" class="meta"></p></section>
    </aside>
    <footer class="meta">每天從台北時間 00:00 起算。定位為抽樣紀錄，室內或關閉定位時可能有空白。</footer>
  </div>
</div>
<p id="announce" role="status" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)"></p>
</main></body></html>`;
}

export const locationScript = String.raw`(() => {
const $ = id => document.getElementById(id);
const map = $('map'), dayInput = $('day');
let token = '', request = 0, controller, data = null, view = null, focus = [], fogReady = false;
const fogTiles = new Map();
// The page CSP accepts data: images, not blob: URLs. Keep private tiles in a
// bounded in-memory cache and discard it on lock, refresh or a change of day.
function fogTile(key) {
  if (!fogTiles.has(key)) {
    if (fogTiles.size >= 160) fogTiles.delete(fogTiles.keys().next().value);
    const tile = fetch('/api/location/fog/'+key+'.png', {headers: {Authorization: 'Bearer '+token}, cache: 'no-store', signal:controller.signal})
      .then(r => r.ok ? r.blob() : Promise.reject())
      .then(blob => new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      })).catch(() => {
        if (fogTiles.get(key) === tile) fogTiles.delete(key);
        return null;
      });
    fogTiles.set(key, tile);
  }
  return fogTiles.get(key);
}
function tileError(img) {
  if (!img.isConnected) return;
  $('tileError').hidden = false;
  $('tileError').textContent = '部分底圖或迷霧未載入。請確認網路後重新整理，時間軸仍可查看。';
}
const TZ = 'Asia/Taipei';
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
$('day').value = today(); $('day').max = today();
const time = v => new Date(v).toLocaleTimeString('zh-TW',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hour12:false});
const stamp = v => new Date(v).toLocaleString('zh-TW',{timeZone:TZ,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const node = (tag, text, cls) => { const el = document.createElement(tag); if (text != null) el.textContent = text; if (cls) el.className = cls; return el; };
const minutes = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000));
const duration = m => m >= 60 ? Math.floor(m/60)+' 小時'+(m%60 ? ' '+(m%60)+' 分' : '') : m+' 分鐘';
const km = m => m >= 1000 ? (m/1000).toFixed(m >= 10000 ? 0 : 1)+' 公里' : Math.round(m)+' 公尺';
const ago = v => { const m = Math.round((Date.now() - Date.parse(v)) / 60000); return m < 1 ? '剛剛' : m < 60 ? m+' 分鐘前' : m < 1440 ? Math.round(m/60)+' 小時前' : Math.round(m/1440)+' 天前'; };
const coords = (lat, lng) => lat.toFixed(5)+', '+lng.toFixed(5);
const mapsLink = (lat, lng, placeId) => 'https://www.google.com/maps/search/?api=1&query='+lat+','+lng+(placeId ? '&query_place_id='+encodeURIComponent(placeId) : '');
const PLACE = {HOME:'住家',INFERRED_HOME:'住家',WORK:'工作地點',INFERRED_WORK:'工作地點',SEARCHED_ADDRESS:'搜尋過的地址',ALIASED_LOCATION:'已命名地點'};
const MODE = {WALKING:'步行',ON_FOOT:'步行',RUNNING:'跑步',CYCLING:'騎自行車',ON_BICYCLE:'騎自行車',IN_PASSENGER_VEHICLE:'開車',IN_VEHICLE:'搭車',DRIVING:'開車',IN_TAXI:'計程車',IN_BUS:'公車',IN_TRAIN:'火車',IN_SUBWAY:'捷運',IN_TRAM:'電車',IN_FERRY:'渡輪',FLYING:'飛行',MOTORCYCLING:'騎機車',SAILING:'航行',SKIING:'滑雪',STILL:'停留'};
const modeName = m => { if (!m) return '移動'; const k = m.toUpperCase().replace(/[^A-Z]+/g,'_').replace(/^_|_$/g,''); return MODE[k] || m.toLowerCase().replace(/_/g,' '); };
const placeName = v => v.name?.trim() || PLACE[(v.semanticType||'').toUpperCase()] || '停留地點';

// Only compare the fix to stops already loaded for the selected day. A nearby
// stop is a landmark, never evidence that the user is still at that place.
function nearbyStop(point, visits) {
  if (point.accuracy > 100) return '';
  const rad = Math.PI/180;
  let best = 1000, description = '';
  visits.forEach((v,i) => {
    const h = Math.sin((v.lat-point.lat)*rad/2)**2 +
      Math.cos(v.lat*rad)*Math.cos(point.lat*rad)*Math.sin((v.lng-point.lng)*rad/2)**2;
    const meters = 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
    if (meters >= best) return;
    best = meters;
    const place = placeName(v);
    const name = place === '停留地點' ? '第 '+(i+1)+' 個停留點' : place;
    description = meters < 100 ? name+'附近' : '距離'+name+'約 '+km(Math.round(meters/50)*50);
  });
  return description;
}

// Web Mercator tile maths (256 px tiles).
const project = (lat, lng, z) => { const s = 256 * 2 ** z, r = Math.PI / 180, y = Math.log(Math.tan(Math.PI/4 + Math.max(-85.05, Math.min(85.05, lat)) * r / 2)); return [(lng + 180) / 360 * s, (1 - y / Math.PI) / 2 * s]; };
function fit(points) {
  const box = $('map').getBoundingClientRect();
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (const [lat,lng] of points) {
    const [x,y] = project(lat,lng,0);
    west = Math.min(west,x); east = Math.max(east,x);
    north = Math.min(north,y); south = Math.max(south,y);
  }
  // Fit the usable rectangle. Reserve space for numbered markers, the
  // right-hand zoom controls and the attribution along the bottom.
  const left = Math.min(72,box.width*.13), right = Math.max(88,left+28);
  const top = 38, bottom = 58;
  const scale = Math.min(Math.max(1,box.width-left-right)/(east-west),Math.max(1,box.height-top-bottom)/(south-north));
  const z = Math.max(2,Math.min(17,Math.log2(scale)));
  return {z,center:[(west+east)*2**(z-1)+(right-left)/2,(north+south)*2**(z-1)+(bottom-top)/2]};
}
function draw() {
  if (!view) return;
  const {z, center} = view, box = $('map').getBoundingClientRect(); view.w = box.width; view.h = box.height;
  // Scale the two tile layers together from the next integral zoom. This
  // keeps the route legible when a whole zoom step would halve its width.
  const tileZoom = Math.ceil(z), scale = 2 ** (z-tileZoom);
  // Snap adjacent edges to the same pixel to avoid bright seams in the fog.
  const edge = (tile,origin) => Math.round((tile*256-origin)*scale);
  const left = Math.round((center[0] - view.w/2)/scale), top = Math.round((center[1] - view.h/2)/scale);
  const n = 2 ** tileZoom, tiles = [];
  for (let ty = Math.floor(top / 256); ty <= Math.floor((top + view.h/scale) / 256); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(left / 256); tx <= Math.floor((left + view.w/scale) / 256); tx++) {
      const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy';
      img.dataset.key = tileZoom+'/'+(((tx % n) + n) % n)+'/'+ty;
      img.onerror = () => tileError(img);
      img.src = 'https://tile.openstreetmap.org/'+img.dataset.key+'.png';
      const x = edge(tx,left), y = edge(ty,top);
      img.style.left = x+'px'; img.style.top = y+'px';
      img.style.width = (edge(tx+1,left)-x)+'px'; img.style.height = (edge(ty+1,top)-y)+'px';
      tiles.push(img);
    }
  }
  $('tiles').replaceChildren(...tiles);
  const fog = [];
  if (fogReady && $('fogToggle').checked && token) {
    for (const tile of tiles) {
      const key = tile.dataset.key;
      const img = document.createElement('img'); img.alt = ''; img.style.cssText = tile.style.cssText;
      fogTile(key).then(url => { if (url) img.src = url; else tileError(img); });
      fog.push(img);
    }
  }
  $('fog').replaceChildren(...fog);
  const svg = $('overlay'), NS = 'http://www.w3.org/2000/svg', parts = [];
  const at = (lat, lng) => { const p = project(lat, lng, tileZoom); return [(p[0] - left)*scale, (p[1] - top)*scale]; };
  const el = (name, attrs) => { const e = document.createElementNS(NS, name); for (const k in attrs) { const v = String(attrs[k]); if (v.startsWith('var(')) e.style.setProperty(k, v); else e.setAttribute(k, v); } return e; };
  if (data) {
    const track = data.points.map(p => at(p.lat, p.lng).map(v => v.toFixed(1)).join(',')).join(' ');
    if (data.points.length > 1) {
      parts.push(el('polyline', {points: track, fill: 'none', stroke: 'var(--halo)', 'stroke-width': 7, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: .8}));
      parts.push(el('polyline', {points: track, fill: 'none', stroke: 'var(--track)', 'stroke-width': 4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'}));
    }
    for (const a of data.activities) {
      for (const pair of tripPoints(a)) {
        const p = at(...pair);
        parts.push(el('circle', {cx:p[0],cy:p[1],r:5,fill:'var(--track)',stroke:'var(--halo)','stroke-width':2}));
      }
    }
    const last = data.points[data.points.length - 1];
    if (last) { const p = at(last.lat, last.lng); parts.push(el('circle', {cx: p[0], cy: p[1], r: 13, fill: 'var(--track)', opacity: .25}), el('circle', {cx: p[0], cy: p[1], r: 6, fill: 'var(--track)', stroke: 'var(--halo)', 'stroke-width': 2})); }
    // Match each numbered stop to its timeline row, even when the last fix
    // coincides with a stay.
    data.visits.forEach((v,index) => {
      const [x,y] = at(v.lat,v.lng);
      const label = el('text',{x,y,'text-anchor':'middle','dominant-baseline':'central',
        'font-size':12,'font-weight':700,fill:'var(--halo)'});
      label.textContent = String(index+1);
      parts.push(el('circle',{cx:x,cy:y,r:index<99 ? 12 : 17,fill:'var(--visit)',stroke:'var(--halo)','stroke-width':2}),label);
    });
  }
  svg.replaceChildren(...parts);
}
// Keep the same geographic point under the cursor or midpoint of a pinch.
const pointers = new Map();
let gesture;
function clearGesture() {
  pointers.clear();
  gesture = null;
  $('plane').style.transform = '';
}
function showArea(points) {
  clearGesture();
  view = fit(points);
  draw();
}
function fitDay() {
  if (!data || map.hidden) return;
  if (!focus.length) {
    // An explicit exploration view on days without a route. No point is
    // drawn for another day's fix.
    clearGesture();
    const latest = data.latest;
    view = latest ? {z:12,center:project(latest.lat,latest.lng,12)} : {z:2,center:project(0,0,2)};
    draw();
    return;
  }
  showArea(focus);
  for (const button of $('timeline').querySelectorAll('button')) button.setAttribute('aria-pressed','false');
}
function zoom(delta, x = 0, y = 0) {
  if (!view) return;
  const z = Math.max(2, Math.min(19, view.z + delta)), f = 2 ** (z - view.z);
  view = {...view, z, center:[(view.center[0]+x)*f-x, (view.center[1]+y)*f-y]};
  draw();
}
$('zoomIn').onclick = () => zoom(1);
$('zoomOut').onclick = () => zoom(-1);
$('fit').onclick = fitDay;
map.addEventListener('keydown', e => {
  if (!view || e.target !== map || e.ctrlKey || e.metaKey || e.altKey) return;
  const directions = {ArrowLeft:[-80,0],ArrowRight:[80,0],ArrowUp:[0,-80],ArrowDown:[0,80]};
  const shift = directions[e.key];
  if (shift) { view.center = view.center.map((v,i) => v+shift[i]); draw(); }
  else if (e.key === '+' || e.key === '=') zoom(1);
  else if (e.key === '-') zoom(-1);
  else if (e.key === 'Home') fitDay();
  else return;
  e.preventDefault();
});
function position() {
  const [a,b=a] = pointers.values();
  const rect = map.getBoundingClientRect();
  return {x:(a.x+b.x-rect.left-rect.right)/2, y:(a.y+b.y-rect.top-rect.bottom)/2,
    distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))};
}
function updateGesture(commit) {
  const p = position();
  const change = Math.log2(p.distance/gesture.distance);
  const z = Math.max(2, Math.min(19, view.z+(commit ? Math.round(change) : change)));
  const scale = 2 ** (z-view.z);
  if (commit) {
    view.center = [(view.center[0]+gesture.x)*scale-p.x, (view.center[1]+gesture.y)*scale-p.y];
    view.z = z;
    $('plane').style.transform = '';
    draw();
  } else {
    // Move the existing tiles during the gesture. Request new tiles only on release.
    const x = (1-scale)*view.w/2 + p.x-gesture.x*scale;
    const y = (1-scale)*view.h/2 + p.y-gesture.y*scale;
    $('plane').style.transform = 'translate('+x+'px,'+y+'px) scale('+scale+')';
  }
}
map.addEventListener('pointerdown', e => {
  if (!view || e.button !== 0 || e.target.closest('button,a') || pointers.size >= 2) return;
  if (gesture) updateGesture(true);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  map.setPointerCapture(e.pointerId);
  gesture = position();
});
map.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  updateGesture(false);
});
function stop(e) {
  if (!pointers.has(e.pointerId)) return;
  updateGesture(true);
  pointers.delete(e.pointerId);
  gesture = pointers.size ? position() : null;
}
for (const type of ['pointerup','pointercancel','lostpointercapture']) map.addEventListener(type,stop);
map.addEventListener('wheel', e => {
  if (gesture || !view || !e.deltaY) return;
  e.preventDefault();
  const r = map.getBoundingClientRect();
  zoom(e.deltaY < 0 ? 1 : -1, e.clientX-r.left-r.width/2, e.clientY-r.top-r.height/2);
},{passive:false});
window.addEventListener('resize', () => { if (view) draw(); });

function tripPoints(a) {
  return [[a.startLat,a.startLng],[a.endLat,a.endLng]].filter(pair => pair.every(Number.isFinite));
}
function timeline() {
  const items = [...data.visits.map((v,index) => ({at:v.start,v,index})), ...data.activities.map(a => ({at:a.start,a}))].sort((x,y) => Date.parse(x.at)-Date.parse(y.at));
  const list = $('timeline');
  const clock = v => localDay(v) === data.day ? time(v) : stamp(v);
  for (const {v,a,index} of items) {
    const item = v || a, title = v ? placeName(v) : modeName(a.mode);
    const row = node('article',null,v ? 'entry' : 'entry trip');
    const head = node('div',null,'row');
    const kind = node('span',v ? '停留' : '移動',v ? 'kind stop' : 'kind');
    if (v) kind.prepend(node('b',index+1));
    head.append(kind,node('span',clock(item.start)+' – '+clock(item.end),'time'));
    // A named stop needs no coordinates; they stay one tap away on the map links.
    const detail = v ? (title === '停留地點' ? coords(v.lat,v.lng) : '') : a.distanceMeters ? km(a.distanceMeters) : '';
    row.append(head,node('h3',title),node('p',duration(minutes(item.start,item.end))+(detail ? ' · '+detail : ''),'meta'));
    const points = v ? [[v.lat,v.lng]] : tripPoints(a);
    if (points.length) {
      const actions = node('div',null,'row actions');
      const locate = node('button',v ? '在地圖上查看' : '查看起訖點');
      locate.setAttribute('aria-label',locate.textContent+'：'+title+'，'+clock(item.start));
      locate.setAttribute('aria-pressed','false');
      locate.onclick = () => {
        for (const button of list.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button === locate));
        showArea(points);
        map.focus({preventScroll:true});
        map.scrollIntoView({block:'nearest'});
      };
      actions.append(locate);
      if (v) {
        const link = node('a','Google 地圖 ↗');
        link.href = mapsLink(v.lat,v.lng,v.placeId);
        link.setAttribute('aria-label','在 Google 地圖開啟 '+title+'（新分頁）');
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        actions.append(link);
      }
      row.append(actions);
    }
    list.append(row);
  }
  if (!items.length && data.points.length) {
    $('message').textContent = '這一天只有定位點，沒有停留或移動的詳細紀錄。';
    for (const point of new Set([data.points[0],data.points.at(-1)])) {
      const row = node('div',null,'entry');
      const what = data.points.length === 1 ? '唯一定位' : point === data.points[0] ? '首次定位' : '最後定位';
      row.append(node('strong',what+' · '+time(point.time)),node('p',coords(point.lat,point.lng),'meta'));
      list.append(row);
    }
  }
}
function clear() {
  data = view = null;
  focus = [];
  clearGesture();
  fogReady = false;
  fogTiles.clear();
  for (const id of ['timeline','tiles','overlay','fog','distance','counts','now','nowMeta','status','message',
                     'fogArea','fogMeta','noticeTitle','noticeText','dateLabel','announce','tileError']) $(id).replaceChildren();
  for (const id of ['results','notice','nowLink','fogPanel','tileError']) $(id).hidden = true;
  $('nowLink').removeAttribute('href');
  $('retry').onclick = null;
}
function lock() {
  request++;
  controller?.abort();
  token = '';
  clear();
  dayInput.value = dayInput.max = today();
  $('dateText').textContent = '';
  known = new Map();
  $('week').replaceChildren();
  $('token').value = $('error').textContent = '';
  $('token').removeAttribute('aria-invalid');
  $('workspace').hidden = $('logout').hidden = true;
  $('unlock').hidden = $('private').hidden = false;
  $('cancel').hidden = true;
  $('token').readOnly = $('submit').disabled = $('refresh').disabled = false;
  $('submit').textContent = '解鎖';
  $('fogToggle').checked = false;
  $('token').type = 'password';
  $('reveal').textContent = '顯示';
  $('reveal').setAttribute('aria-pressed','false');
}
const localDay = v => new Date(Date.parse(v)+8*3600000).toISOString().slice(0,10);
function notice(title,detail,action) {
  $('notice').hidden = false;
  $('noticeTitle').textContent = title;
  $('noticeText').textContent = detail;
  $('retry').hidden = !action;
  $('retry').textContent = action || '';
  $('announce').textContent = title+'。'+detail;
}
function display(day,status,fog) {
  data = day;
  const latest = status.latest;
  const count = day.points.length+day.visits.length+day.activities.length;
  $('results').hidden = false;
  if (!count) {
    const recent = latest && localDay(latest.time) !== day.day && localDay(latest.time) <= today() ? localDay(latest.time) : null;
    notice('這一天沒有位置紀錄','換個日期，或確認已開啟「持續記錄位置」。',recent ? '前往最近定位日' : '查看前一天');
    $('retry').onclick = () => recent ? selectDay(recent) : move(-1);
  } else {
    $('distance').textContent = km(day.distanceMeters);
    $('counts').textContent = day.points.length+' 個定位點'+(day.thinned ? '（已抽樣）' : '')+' · '+day.visits.length+' 次停留 · '+day.activities.length+' 段移動';
    $('announce').textContent = day.day+'，'+$('counts').textContent+'，'+$('distance').textContent;
    timeline();
    focus = [...day.points,...day.visits].map(p => [p.lat,p.lng]).concat(day.activities.flatMap(tripPoints));
  }
  // Exploration totals are global and still useful on a day without a track.
  const hasMap = focus.length > 0;
  fogReady = Boolean(fog?.configured && fog.tiles > 0);
  $('dayLayout').hidden = !count;
  $('dayLayout').classList.toggle('no-day',!count);
  $('summary').hidden = $('events').hidden = !count;
  map.hidden = $('legend').hidden = !hasMap;
  $('noMap').hidden = !count || hasMap;
  $('trackKey').hidden = !day.points.length && !day.activities.length;
  $('visitKey').hidden = !day.visits.length;
  $('fit').textContent = hasMap ? '顯示全程' : '回到原位';
  $('fogPanel').hidden = !fog?.configured;
  $('explore').hidden = hasMap || !fogReady;
  $('fogLabel').hidden = !hasMap || !fogReady;
  if (fog?.configured) {
    $('fogArea').textContent = fog.exploredKm2.toLocaleString('zh-TW',{maximumFractionDigits:1})+' km²';
    $('fogMeta').textContent = '迷霧覆蓋尚未探索的區域。'+fog.tiles.toLocaleString('zh-TW')+' 個圖格'+(fog.lastSuccessAt ? ' · 同步於 '+stamp(fog.lastSuccessAt) : ' · 尚未同步')+(fog.lastError ? '\n最近一次同步失敗：'+fog.lastError : '');
  }
  if (hasMap) fitDay();
  if (latest) {
    const near = nearbyStop(latest,day.visits);
    $('now').textContent = (near ? near+' · ' : '')+ago(latest.time);
    $('nowMeta').textContent = stamp(latest.time)+(latest.source === 'timeline' ? ' · 來自時間軸匯入' : '')+
      '\n'+coords(latest.lat,latest.lng)+(latest.accuracy ? ' · 誤差約 '+Math.round(latest.accuracy)+' 公尺' : '');
    $('nowLink').href = mapsLink(latest.lat,latest.lng);
    $('nowLink').hidden = false;
  } else {
    $('now').textContent = '尚無定位';
    $('nowMeta').textContent = '在 App 的「位置紀錄」開啟持續記錄。';
  }
  $('status').textContent = status.points.toLocaleString()+' 個定位點 · '+status.visits.toLocaleString()+' 次停留 · '+status.activities.toLocaleString()+' 段移動'
    + (status.lastLiveAt ? '\n手機最近定位：'+stamp(status.lastLiveAt) : '\n手機尚未上傳定位')
    + (status.timelineRange ? '\n時間軸匯入範圍：'+localDay(status.timelineRange.from)+' – '+localDay(status.timelineRange.to) : '');
}
async function get(path,signal) {
  const response = await fetch(path,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal});
  if (!response.ok) throw Object.assign(new Error(),{unauthorized:response.status===401 || response.status===403});
  return response.json();
}
// Seven days around the chosen one, never past today. A dot marks a day with
// records, so nobody has to step through empty days to find one.
const shift = (day,n) => { const d = new Date(day+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
function weekOf(day) {
  const ahead = shift(day,3), last = ahead > today() ? today() : ahead;
  return Array.from({length:7},(_,i) => shift(last,i-6));
}
const weekday = day => '日一二三四五六'[new Date(day+'T12:00:00Z').getUTCDay()];
// Day -> has records. A day the server has not answered for is absent, and is not called empty.
let known = new Map();
function showWeek(day,recorded) {
  if (recorded) for (const value of weekOf(day)) known.set(value,recorded.includes(value));
  const focused = $('week').contains(document.activeElement) && document.activeElement.dataset.day;
  $('week').replaceChildren(...weekOf(day).map(value => {
    const has = known.get(value), button = node('button');
    button.type = 'button';
    button.dataset.day = value;
    if (has) button.className = 'has';
    if (value === day) button.setAttribute('aria-current','date');
    button.setAttribute('aria-label',Number(value.slice(5,7))+'月'+Number(value.slice(8))+'日，星期'+weekday(value)+(has === undefined ? '' : has ? '，有紀錄' : '，沒有紀錄'));
    button.append(node('span',weekday(value)),node('b',String(Number(value.slice(8)))),node('i'));
    button.onclick = () => { if (value !== dayInput.value) selectDay(value); };
    return button;
  }));
  if (focused) {
    const buttons = Array.from($('week').children);
    (buttons.find(button => button.dataset.day === focused) || $('week').querySelector('[aria-current]')).focus({preventScroll:true});
  }
}
async function load() {
  const id = ++request;
  controller?.abort();
  controller = new AbortController();
  const active = controller;
  const timeout = setTimeout(() => active.abort(),20000);
  const signal = active.signal;
  const unlocking = !$('unlock').hidden;
  const retrying = document.activeElement === $('retry');
  clear();
  const day = dayInput.value;
  $('error').textContent = '';
  $('token').removeAttribute('aria-invalid');
  $('refresh').disabled = true;
  dayInput.max = today();
  $('next').disabled = day >= today();
  $('today').disabled = day === today();
  const date = new Date(day+'T00:00:00+08:00');
  $('dateText').textContent = date.toLocaleDateString('zh-TW',{timeZone:TZ,year:'numeric',month:'long',day:'numeric'});
  const label = date.toLocaleDateString('zh-TW',{timeZone:TZ,weekday:'long'})+' · 台北時間';
  if (unlocking) {
    $('token').readOnly = $('submit').disabled = true;
    $('cancel').hidden = false;
    $('submit').textContent = $('announce').textContent = '正在解鎖…';
  } else {
    $('dateLabel').textContent = label;
    showWeek(day);
    notice('正在讀取位置紀錄…','');
  }
  try {
    const days = weekOf(day);
    const [result,status,fog,week] = await Promise.all([
      get('/api/location/day?day='+encodeURIComponent(day),signal),
      get('/api/location/status',signal),
      get('/api/location/fog/status',signal).catch(() => null),
      get('/api/location/days?from='+days[0]+'&to='+days[6],signal).catch(() => null)
    ]);
    if (id !== request) return;
    $('unlock').hidden = $('private').hidden = $('notice').hidden = true;
    $('workspace').hidden = $('logout').hidden = false;
    $('token').value = '';
    $('dateLabel').textContent = label;
    showWeek(day,week?.days);
    display(result,status,fog);
    if (unlocking || retrying) $('title').focus({preventScroll:true});
  } catch (e) {
    if (id !== request) return;
    if (e.unauthorized || unlocking) {
      const draft = $('token').value;
      lock();
      if (e.unauthorized) {
        // Keep what was typed: most mistakes are a missing end, not a wrong key.
        $('token').value = draft;
        $('token').setAttribute('aria-invalid','true');
        $('error').textContent = '這把金鑰無法解鎖。請和 App「連線設定」裡的金鑰比對，常見原因是少貼了幾個字。';
      } else {
        $('token').value = draft;
        $('error').textContent = '無法連線。請確認網路後再按「解鎖」。';
      }
      $('token').focus();
    } else {
      clear();
      $('dateLabel').textContent = label;
      notice('無法讀取 '+Number(day.slice(5,7))+' 月 '+Number(day.slice(8))+' 日的紀錄','請確認網路連線後再試一次。','重試');
      $('retry').onclick = load;
      if (retrying) $('retry').focus();
    }
  } finally {
    clearTimeout(timeout);
    if (id === request) {
      $('cancel').hidden = true;
      $('token').readOnly = $('refresh').disabled = $('submit').disabled = false;
      $('submit').textContent = '解鎖';
    }
  }
}
$('unlock').addEventListener('submit', e => {
  e.preventDefault();
  token = $('token').value.trim();
  load();
});
$('explore').onclick = () => {
  $('dayLayout').hidden = false;
  $('explore').hidden = $('noMap').hidden = true;
  map.hidden = $('legend').hidden = $('fogLabel').hidden = false;
  $('fogToggle').checked = true;
  fitDay();
  map.focus();
};
$('fogToggle').onchange = draw;
$('reveal').onclick = () => {
  const show = $('token').type === 'password';
  $('token').type = show ? 'text' : 'password';
  $('reveal').textContent = show ? '隱藏' : '顯示';
  $('reveal').setAttribute('aria-pressed',String(show));
};
$('cancel').onclick = $('logout').onclick = () => { lock(); $('token').focus(); };
$('refresh').onclick = load;
function selectDay(value) {
  dayInput.max = today();
  dayInput.value = value;
  if (!dayInput.checkValidity() || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    dayInput.value = data?.day || today();
    return;
  }
  load();
}
dayInput.onfocus = () => { dayInput.max = today(); };
dayInput.onchange = () => selectDay(dayInput.value);
dayInput.onclick = () => {
  // A tap anywhere on the displayed date opens the native picker. Keep
  // direct keyboard editing available in browsers without showPicker.
  try { dayInput.showPicker?.(); } catch { dayInput.focus(); }
};
$('today').onclick = () => selectDay(today());
function move(n) {
  const d = new Date(dayInput.value+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+n);
  if (Number.isFinite(d.getTime())) selectDay(d.toISOString().slice(0,10));
}
$('previous').onclick = () => move(-1);
$('next').onclick = () => move(1);
window.addEventListener('pagehide',lock);
})();`;

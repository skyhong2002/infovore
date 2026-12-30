// The site-wide stylesheet. Served once from /styles.css (fingerprinted and
// cached for a year) instead of being inlined into every page; page modules add
// their own small `extraStyles` on top. Colour comes from tokens only, so the
// light and dark themes are the same rules with a different root.

const tokens = `
:root{
  color-scheme:dark;
  --bg:#0e0f12;--surface:#16181d;--surface-raised:#1e2127;--surface-hover:#22262d;
  --line:#262a31;--line-strong:#383d47;
  --text:#f3f4f6;--muted:#aab1bb;--quiet:#8a929e;
  --accent:#a9c1e6;--accent-strong:#c5d6f1;--accent-soft:rgba(169,193,230,.14);
  --gold:#cfae78;--brand-blue:#7086a5;--brand-gold:#be9b65;--blue:var(--accent);--violet:#b8b8bd;--green:#1ed760;
  --ok:#5fd38a;--warn:#f0b35a;--danger:#c93a3a;
  --shadow:0 1px 2px rgba(0,0,0,.35),0 10px 30px -18px rgba(0,0,0,.7);
  --radius:16px;--radius-sm:11px;
  --font:Figtree,"Figtree Fallback",ui-sans-serif,system-ui,-apple-system,"Segoe UI","PingFang TC","Noto Sans TC",sans-serif;
  --display:"Instrument Serif",Georgia,"Times New Roman",serif;
  --header-bg:rgba(14,15,18,.78);
}
:root[data-theme=light]{
  color-scheme:light;
  --bg:#f4f3ef;--surface:#ffffff;--surface-raised:#edece7;--surface-hover:#f6f5f1;
  --line:rgba(21,23,28,.09);--line-strong:rgba(21,23,28,.2);
  --text:#15171c;--muted:#565d67;--quiet:#5f6670;
  --accent:#3d5f8f;--accent-strong:#2b4a76;--accent-soft:rgba(61,95,143,.1);
  --gold:#7a5c2c;--brand-blue:#5e7599;--brand-gold:#a07f4a;--violet:#5e6168;--green:#179f46;
  --ok:#0f5c2f;--warn:#7a4e0d;--danger:#b3261e;
  --shadow:0 1px 2px rgba(21,23,28,.05),0 10px 30px -20px rgba(21,23,28,.25);
  --header-bg:rgba(244,243,239,.8);
}
@media(prefers-color-scheme:light){:root:not([data-theme=dark]){
  color-scheme:light;
  --bg:#f4f3ef;--surface:#ffffff;--surface-raised:#edece7;--surface-hover:#f6f5f1;
  --line:rgba(21,23,28,.09);--line-strong:rgba(21,23,28,.2);
  --text:#15171c;--muted:#565d67;--quiet:#5f6670;
  --accent:#3d5f8f;--accent-strong:#2b4a76;--accent-soft:rgba(61,95,143,.1);
  --gold:#7a5c2c;--brand-blue:#5e7599;--brand-gold:#a07f4a;--violet:#5e6168;--green:#179f46;
  --ok:#0f5c2f;--warn:#7a4e0d;--danger:#b3261e;
  --shadow:0 1px 2px rgba(21,23,28,.05),0 10px 30px -20px rgba(21,23,28,.25);
  --header-bg:rgba(244,243,239,.8);
}}
@font-face{font-family:Figtree;font-style:normal;font-weight:400;font-display:swap;src:url(/fonts/Figtree-Regular.ttf) format("truetype")}
@font-face{font-family:Figtree;font-style:normal;font-weight:700;font-display:swap;src:url(/fonts/Figtree-Bold.ttf) format("truetype")}
@font-face{font-family:"Instrument Serif";font-style:normal;font-weight:400;font-display:swap;src:url(/fonts/InstrumentSerif-Regular.ttf) format("truetype")}
`;

const base = `
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:88px}
body{background:var(--bg);color:var(--text);font:16px/1.55 var(--font);margin:0;min-height:100vh;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:var(--accent)}a:hover{color:var(--accent-strong)}a:focus-visible,button:focus-visible,summary:focus-visible,select:focus-visible{border-radius:5px;outline:2px solid var(--accent);outline-offset:3px}
h1,h2,h3,p{overflow-wrap:anywhere}h1,h2,h3{font-weight:700;letter-spacing:-.01em}
img{max-width:100%}
img.img-failed{background:var(--surface-raised);color:transparent;object-position:-9999px 0}
.muted{color:var(--muted)}
.skip-link{background:var(--text);border-radius:0 0 10px 0;color:var(--bg);font-weight:700;left:0;padding:10px 16px;position:absolute;top:-60px;z-index:50}.skip-link:focus{top:0;color:var(--bg)}
.site-main:focus{outline:none}
.visually-hidden{clip:rect(0 0 0 0);clip-path:inset(50%);height:1px;overflow:hidden;position:absolute;white-space:nowrap;width:1px}
.button{align-items:center;border:1px solid var(--line-strong);border-radius:999px;color:var(--text);display:inline-flex;font-size:15px;font-weight:600;min-height:44px;padding:8px 18px;text-decoration:none;transition:border-color .15s,background .15s}
.button:hover{background:var(--surface-raised);border-color:var(--quiet);color:var(--text)}
.button.primary{background:var(--text);border-color:var(--text);color:var(--bg)}.button.primary:hover{opacity:.9;color:var(--bg)}
`;

const shell = `
.site-header{border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
.site-header::before{background:var(--header-bg);backdrop-filter:saturate(160%) blur(14px);-webkit-backdrop-filter:saturate(160%) blur(14px);content:"";inset:0;position:absolute;z-index:-1}
.site-header-inner{align-items:center;display:flex;gap:28px;margin:0 auto;max-width:1160px;min-height:64px;padding:0 24px}
.site-brand{align-items:center;color:var(--text);display:flex;flex:none;gap:11px;min-height:44px;text-decoration:none}.site-brand:hover{color:var(--text)}
.brand-mark{border-radius:9px;display:block;flex:0 0 34px;height:34px;object-fit:contain;width:34px}
.site-brand strong{display:block;font-size:17px;letter-spacing:-.01em;line-height:1.2}
.site-nav{display:flex;flex:1;gap:2px}
.site-nav a{align-items:center;border-radius:999px;color:var(--muted);display:inline-flex;font-size:15px;font-weight:500;min-height:44px;padding:8px 14px;text-decoration:none;transition:background .15s,color .15s}
.site-nav svg{display:none}
.site-nav a:hover{background:var(--surface-raised);color:var(--text)}.site-nav a[aria-current]{background:var(--surface-raised);color:var(--text);font-weight:700}
.site-tools{align-items:center;display:flex;flex:none;gap:8px}
.theme-toggle,.site-search-link{align-items:center;background:transparent;border:0;border-radius:12px;color:var(--muted);cursor:pointer;display:inline-flex;height:44px;justify-content:center;padding:0;width:44px;transition:background .15s,color .15s}
.theme-toggle:hover,.site-search-link:hover{background:var(--surface-raised);color:var(--text)}
.theme-toggle svg,.site-search-link svg,.site-search svg,.icon{fill:none;height:19px;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8;width:19px}
.theme-toggle .icon-moon{display:none}:root[data-theme=dark] .theme-toggle .icon-moon{display:block}:root[data-theme=dark] .theme-toggle .icon-sun{display:none}
.site-main{margin:0 auto;max-width:1160px;min-height:62vh;padding:40px 24px 80px}
.site-footer{border-top:1px solid var(--line);display:grid;gap:30px;grid-template-columns:minmax(220px,1fr) repeat(3,minmax(110px,auto));margin:0 auto;max-width:1160px;padding:36px 24px 56px}
.site-footer .site-brand strong{font-size:16px}.site-footer p{color:var(--quiet);font-size:14px;margin:8px 0 0;max-width:320px}
.footer-group span{color:var(--quiet);display:block;font-size:13px;font-weight:700;margin-bottom:4px}
.footer-group a{color:var(--muted);display:flex;align-items:center;font-size:14.5px;min-height:36px;text-decoration:none}.footer-group a:hover{color:var(--text);text-decoration:underline}
`;

const layout = `
.page-intro{display:grid;gap:14px 40px;grid-template-columns:minmax(0,1fr) auto;margin-bottom:32px}
.page-intro>div:first-child{min-width:0}
.page-intro h1{font-family:var(--display);font-size:clamp(42px,5vw,58px);font-weight:400;letter-spacing:-.02em;line-height:1;margin:0 0 10px;text-wrap:balance}
.page-intro p{color:var(--muted);font-size:16.5px;margin:0;max-width:62ch;text-wrap:pretty}
.page-intro-aside{align-self:end;color:var(--quiet);font-size:14px;max-width:340px;text-align:right}.page-intro-aside a{display:inline-block;padding:4px 0}
.context-line{color:var(--quiet);font-size:14px;margin:0 0 14px}.context-line a{align-items:center;color:var(--muted);display:inline-flex;gap:6px;min-height:36px;text-decoration:none}.context-line a:hover{color:var(--text);text-decoration:underline}
.section-heading{align-items:baseline;display:flex;gap:4px 16px;justify-content:space-between;margin:0 0 14px}
.section-heading>div{align-items:center;display:flex;flex:1;flex-wrap:wrap;min-width:0}
.section-heading h2,.platform-section-heading h2{font-size:22px;letter-spacing:-.015em;line-height:1.25;margin:0}
.section-heading p{color:var(--muted);flex:0 0 100%;font-size:14.5px;margin:3px 0 0}
.section-heading>span{color:var(--quiet);font-size:14px;text-align:right}
.section-heading a,.more-link{align-items:center;color:var(--accent);display:inline-flex;font-size:14.5px;font-weight:600;min-height:36px;text-decoration:none;white-space:nowrap}.section-heading a:hover,.more-link:hover{text-decoration:underline}
.content-section{margin-top:52px}.content-section:first-child{margin-top:0}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:20px 22px}
.notice-icon{color:var(--warn);flex:none;height:24px;width:24px}.notice>span{flex:1 1 0;min-width:0}.notice{align-items:center;background:color-mix(in srgb,var(--warn) 11%,var(--surface));border:1px solid color-mix(in srgb,var(--warn) 34%,var(--line));border-radius:var(--radius-sm);display:flex;flex-wrap:wrap;font-size:15px;gap:4px 14px;margin:0 0 28px;padding:12px 16px}
.notice a{font-weight:600;padding:5px 0}.notice strong{color:var(--text)}
img[data-adaptive-media]{aspect-ratio:var(--media-ratio,.75);display:block;max-width:100%;object-fit:cover;width:auto}
`;

// One way to list what happened: day headings and hairline rows. Posters are
// for things still in progress or queued, where the cover is the identity.
const log = `
.log-day{display:grid;gap:0 28px;grid-template-columns:132px minmax(0,1fr)}
.log-day+.log-day{border-top:1px solid var(--line);margin-top:6px;padding-top:6px}
.log-day>h3{color:var(--text);font-size:15px;line-height:1.3;margin:0;padding:15px 0}.log-day>h3 small{color:var(--quiet);display:block;font-size:13px;font-weight:400;margin-top:2px}
.log-list{list-style:none;margin:0;min-width:0;padding:0}
.log-row{align-items:center;display:grid;gap:14px;grid-template-columns:48px minmax(0,1fr) auto;min-height:68px;padding:9px 0}
.log-row+.log-row{border-top:1px solid var(--line)}
.log-art{align-items:center;display:flex;height:50px;justify-content:center;width:48px}.log-art img{background:var(--surface-raised);border-radius:6px;height:50px;max-width:48px;object-fit:cover}.log-art img[data-adaptive-media]{height:auto;max-height:50px}
.log-art img[src^="/logos/"]{border-radius:10px;height:40px;object-fit:contain;width:40px}.log-art img[src="/logos/healthconnect.png"]{background:#fff;padding:6px}
.log-blank{align-items:center;background:var(--surface-raised);border-radius:6px;color:var(--quiet);display:flex;height:50px;justify-content:center;width:38px}
.log-copy{min-width:0}.log-copy h3,.log-copy h4{color:var(--text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:16px;font-weight:700;line-height:1.3;margin:0;overflow:hidden;overflow-wrap:anywhere}
.log-copy :is(h3,h4) a{color:inherit;text-decoration:none}.log-copy :is(h3,h4) a:hover{color:var(--accent);text-decoration:underline}
.entry-meta{color:var(--muted);font-size:14px;line-height:1.4;margin-top:2px}
.entry-meta-main{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.log-source{align-items:center;color:var(--muted);display:inline-flex;gap:6px}.log-source::before{background:var(--dot,var(--quiet));border-radius:50%;content:"";flex:none;height:7px;width:7px}
.narrow-only{display:none}.log-when{color:var(--quiet);font-size:14px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.log-when time{color:var(--muted)}
.log-row mark{background:color-mix(in srgb,var(--gold) 28%,transparent);border-radius:3px;color:var(--text);padding:0 1px}
.log-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.log-tags span{background:var(--surface-raised);border-radius:5px;color:var(--muted);font-size:13px;padding:1px 7px}
.shelf{display:grid;gap:22px 16px;grid-template-columns:repeat(6,minmax(0,1fr));list-style:none;margin:0;padding:0}
.poster{color:inherit;display:block;min-width:0;text-decoration:none}
.poster-art{align-items:flex-end;aspect-ratio:2/3;background:var(--surface-raised);border-radius:10px;box-shadow:var(--shadow);display:flex;overflow:hidden;position:relative}
.poster-art img{height:100%;object-fit:cover;width:100%}
.poster-blank{align-items:center;color:var(--quiet);display:flex;height:100%;justify-content:center;width:100%}.poster-blank .icon{height:40px;stroke-width:1.3;width:40px}
.poster-bar{background:rgba(10,11,14,.55);bottom:0;height:6px;left:0;position:absolute;right:0}.poster-bar span{background:#fff;display:block;height:100%}
.poster h3{color:var(--text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:15.5px;line-height:1.3;margin:10px 0 0;overflow:hidden}
.poster p{color:var(--muted);font-size:14px;line-height:1.4;margin:2px 0 0}.poster .poster-age{color:var(--quiet)}
a.poster:hover h3{color:var(--accent);text-decoration:underline}
.ticket-list{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr));list-style:none;margin:0;padding:0}
.ticket{align-items:center;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);box-shadow:var(--shadow);display:grid;gap:16px;grid-template-columns:58px minmax(0,1fr);padding:14px 16px}
.ticket-date{border-right:1px solid var(--line-strong);color:var(--muted);font-size:13.5px;line-height:1.25;padding-right:12px;text-align:center}.ticket-date b{color:var(--text);display:block;font-family:var(--display);font-size:34px;font-weight:400;line-height:1}
.ticket h3{font-size:16px;line-height:1.3;margin:0}.ticket p{color:var(--muted);font-size:14px;margin:3px 0 0}
.fold>summary{align-items:center;border:1px solid var(--line-strong);border-radius:999px;color:var(--text);cursor:pointer;display:inline-flex;font-size:14.5px;font-weight:600;gap:8px;list-style:none;margin-top:16px;min-height:44px;padding:8px 18px;transition:background .15s}
.fold>summary::-webkit-details-marker{display:none}.fold>summary::after{border-bottom:2px solid;border-right:2px solid;content:"";height:6px;margin-top:-3px;transform:rotate(45deg);width:6px}.fold[open]>summary::after{margin-top:3px;transform:rotate(225deg)}
.fold>summary:hover{background:var(--surface-raised)}.fold[open]>summary{margin-bottom:14px}.compare>summary{margin-top:0}
.empty-state{border:1px dashed var(--line-strong);border-radius:var(--radius);color:var(--muted);padding:32px 24px;text-align:center}.empty-state strong{color:var(--text);display:block;font-size:17px;margin-bottom:4px}.empty-state p{margin:0 auto;max-width:52ch}.empty-state .button{margin-top:16px}
`;

const components = `
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);box-shadow:var(--shadow);padding:16px 18px}
.card p.muted{font-size:15px;margin:0}
.pill{color:var(--muted);font-size:14px;font-weight:600}
.count{font-size:30px;font-variant-numeric:tabular-nums;font-weight:700;letter-spacing:-.03em;line-height:1.1}
.bar{background:var(--surface-raised);border-radius:9px;height:8px;overflow:hidden}.bar span{background:var(--accent);border-radius:9px;display:block;height:100%}
.metric-card{display:flex;flex-direction:column}.metric-card-head{align-items:center;display:flex}
.archive-total{color:var(--text)}
.archive-grid{align-items:start;display:grid;gap:52px 56px;grid-template-columns:minmax(0,1fr) 340px;margin-top:44px}
.source-list{list-style:none;margin:0;padding:0}.source-row{align-items:center;border-top:1px solid var(--line);color:var(--text);display:grid;font-size:15px;gap:12px;grid-template-columns:32px 82px minmax(0,1fr) auto;min-height:52px;text-decoration:none}.source-list li:first-child .source-row{border-top:0}.source-row img{border-radius:8px;height:32px;object-fit:contain}.source-row span:nth-child(2){font-weight:600}.source-row:hover span:nth-child(2){color:var(--accent);text-decoration:underline}.source-row strong{font-variant-numeric:tabular-nums}
.year-list{align-items:center;display:flex;flex-wrap:wrap;gap:4px;margin:-6px 0 0}.year-list span{color:var(--muted);font-size:15px;margin-right:8px}.year-list a{align-items:center;border-radius:999px;color:var(--accent);display:inline-flex;font-size:15px;font-variant-numeric:tabular-nums;font-weight:600;min-height:40px;padding:4px 12px}.year-list a:hover{background:var(--surface-raised)}
.way-on{list-style:none;margin:0;max-width:640px;padding:0}.way-on a{border-top:1px solid var(--line);display:block;padding:16px 0;text-decoration:none}.way-on strong{color:var(--text);display:block;font-size:17px}.way-on a:hover strong{color:var(--accent);text-decoration:underline}.way-on span{color:var(--muted);font-size:15px}
.card-grid{display:grid;gap:32px 28px;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));list-style:none;margin:0;padding:0}.card-item{min-width:0}.card-preview,.card-pending{align-items:center;background:var(--surface-raised);border:1px solid var(--line);border-radius:var(--radius);display:flex;height:360px;justify-content:center;overflow:hidden;padding:14px}.card-preview img{border-radius:8px;height:100%;object-fit:contain;width:auto}.card-preview:hover{border-color:var(--quiet)}.card-pending{color:var(--muted);font-size:15px;padding:24px;text-align:center}
.card-item h3{font-size:17px;margin:14px 0 0}.card-item p{color:var(--muted);font-size:14.5px;margin:2px 0 0}.card-actions{align-items:center;display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:8px}.card-copy,.card-formats{display:inline-flex;gap:8px 14px}.card-actions a{align-items:center;color:var(--muted);display:inline-flex;font-size:14.5px;min-height:40px}.card-actions a:hover{color:var(--accent)}.card-actions button{background:none;cursor:pointer;font-family:inherit}
.feed-note{color:var(--quiet);font-size:14px;margin-top:16px;max-width:78ch}
.now-place{margin-top:8px!important}
`;

const platforms = `
.platform-nav{display:flex;gap:0;justify-content:space-between;margin:-14px 0 28px;overflow-x:auto;padding:4px 0;scrollbar-width:none}.platform-nav::-webkit-scrollbar{display:none}
.platform-nav a{align-items:center;border-radius:999px;color:var(--muted);display:inline-flex;flex:none;font-size:14px;gap:6px;min-height:40px;padding:6px 9px 6px 7px;text-decoration:none;transition:background .15s,color .15s}.platform-nav img{border-radius:5px;object-fit:contain}
.platform-nav a:hover,.platform-nav a[aria-current=page]{background:var(--surface-raised);color:var(--text)}.platform-nav a[aria-current=page]{font-weight:700}
.platform-index{list-style:none;margin:0;padding:0}
.platform-tile{align-items:center;border-top:1px solid var(--line);color:inherit;display:grid;gap:4px 20px;grid-template-columns:44px minmax(0,1.1fr) minmax(0,1fr) 92px;min-height:76px;padding:12px 0;text-decoration:none}.platform-tile>img{border-radius:11px;object-fit:contain}
.platform-tile h3{font-size:18px;line-height:1.25;margin:0}.platform-tile:hover h3{color:var(--accent);text-decoration:underline}.platform-tile p{color:var(--muted);font-size:14.5px;line-height:1.4;margin:2px 0 0}.platform-tile-fact{font-size:15.5px;line-height:1.4}.platform-tile-fact strong{display:block}.platform-tile-fact span{color:var(--muted);font-size:14.5px}.platform-tile-sync{color:var(--quiet);font-size:14px;text-align:right}
.platform-tile img[src="/logos/healthconnect.png"],.platform-avatar[src="/logos/healthconnect.png"],.source-row img[src="/logos/healthconnect.png"],.time-row img[src="/logos/healthconnect.png"],.platform-nav img[src="/logos/healthconnect.png"],.status-table img[src="/logos/healthconnect.png"]{background:#fff}
.platform-hero{align-items:center;display:grid;gap:12px 20px;grid-template-columns:auto minmax(0,1fr) auto;margin-bottom:26px}
.platform-avatar{border-radius:18px;height:72px;object-fit:contain;width:72px}
.platform-hero .platform-avatar[src="/logos/taikologo.png"]{width:clamp(94px,14vw,170px);height:auto;border-radius:0;box-shadow:none}
.platform-hero h1{font-family:var(--display);font-size:clamp(40px,5vw,54px);font-weight:400;letter-spacing:-.02em;line-height:1;margin:0 0 6px}.platform-hero p{color:var(--muted);font-size:16px;margin:0;max-width:60ch}
.platform-actions{align-items:flex-end;display:flex;flex-direction:column;gap:6px}.platform-freshness{color:var(--quiet);font-size:14px}
.platform-section-heading{align-items:baseline;display:flex;flex-wrap:wrap;gap:2px 16px;justify-content:space-between;margin:0 0 14px}.platform-section-heading span{color:var(--quiet);font-size:14px}.platform-section-heading a{color:var(--accent);font-size:14.5px;font-weight:600;padding:6px 0;text-decoration:none}.platform-section-heading a:hover{text-decoration:underline}
.sub-heading{color:var(--muted);font-size:15px;margin:18px 0 8px}
.platform-card-grid{display:grid;gap:12px;grid-auto-columns:minmax(200px,240px);grid-auto-flow:column;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x proximity;scrollbar-width:thin}
.platform-card-grid a{align-items:center;background:var(--surface-raised);border:1px solid var(--line);border-radius:12px;display:flex;height:220px;justify-content:center;overflow:hidden;padding:10px;scroll-snap-align:start}.platform-card-grid a:hover{border-color:var(--quiet)}.platform-card-grid img{border-radius:6px;height:100%;object-fit:contain;width:100%}
.platform-stats{display:grid;gap:18px 24px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}
.platform-stat strong{display:block;font-size:28px;font-variant-numeric:tabular-nums;letter-spacing:-.025em;line-height:1.15}.platform-stat span{color:var(--muted);display:block;font-size:14.5px;line-height:1.35;margin-top:2px}.platform-stat small{color:var(--quiet);display:block;font-size:13.5px}
.platform-totals{border-block:1px solid var(--line);padding:18px 0}
.taiko-cover{display:inline-grid;place-items:center;position:relative;isolation:isolate;overflow:hidden;border-radius:7px;width:48px;height:48px;background:var(--base);box-shadow:0 0 0 1px var(--line)}
.taiko-cover::before{content:"";position:absolute;inset:-20%;background:repeating-conic-gradient(from 8deg,var(--ink) 0deg 10deg,transparent 10deg 22.5deg)}
.taiko-cover.print-1::before{background:radial-gradient(circle at 50% 100%,transparent 20%,var(--ink) 21% 32%,transparent 33% 47%,var(--ink) 48% 57%,transparent 58%) 0 0/16px 10px}
.taiko-cover.print-2::before{background:repeating-linear-gradient(45deg,var(--ink) 0 4px,transparent 4px 9px)}
.taiko-cover.print-3::before{background:conic-gradient(var(--ink) 25%,transparent 0 50%,var(--ink) 0 75%,transparent 0) 0 0/14px 14px;transform:rotate(15deg)}
.taiko-cover b{display:grid;place-items:center;position:relative;border-radius:50%;width:65%;height:65%;background:#fff2d6;color:var(--base);font:bold 19px/1 var(--display);box-shadow:0 0 0 2px var(--base);transform:rotate(-8deg)}
.taiko-cover>img,.log-art .taiko-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.taiko-cover>img.img-failed{display:none}
#taiko-charts{scroll-margin-top:76px}
#taiko-charts .log-row{grid-template-columns:auto minmax(0,1fr) auto}
#taiko-charts .taiko-cover{width:38px;height:38px}
#taiko-charts .taiko-cover b{font-size:16px}
#taiko-ranking .platform-note{margin:0 0 12px}
#taiko-ranking .taiko-ranks li{grid-template-columns:28px auto minmax(0,1fr) auto;gap:12px}
.taiko-ranks h3{overflow-wrap:anywhere}
.taiko-ranks .play-bar{height:4px;background:var(--line);border-radius:4px;margin-top:7px}
.taiko-ranks .play-bar i{display:block;background:#ed7259;border-radius:inherit;height:100%}
.taiko-ranks .platform-rank{font-family:inherit;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
#taiko-ranking>ol>li:first-child .platform-rank{color:var(--gold)}
#taiko-ranking summary{padding-block:16px}
.taiko-more{font:inherit;font-weight:600;font-size:15px;color:var(--accent);background:none;border:0;border-top:1px solid var(--line);width:100%;padding:14px 0;cursor:pointer;text-align:left}
#taiko-charts [hidden]{display:none}
#taiko-charts h3{margin:20px 0 6px;font-size:16px}
#taiko-charts small{font-weight:400;color:var(--muted);margin-left:6px}
.taiko-filter{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}
.taiko-filter input,.taiko-filter select{font:inherit;color:var(--text);background:var(--surface-raised);border:1px solid var(--line);border-radius:10px;padding:10px 12px;min-width:0}
.taiko-filter input{flex:1 1 170px}
.platform-note{color:var(--muted);font-size:14.5px;margin-top:14px;max-width:72ch}
.how{margin-top:14px}.how>summary{color:var(--muted);cursor:pointer;display:inline-block;font-size:14.5px;padding:9px 0;text-decoration:underline;text-decoration-color:var(--line-strong);text-underline-offset:3px}.how>summary:hover{color:var(--text)}.how p{color:var(--muted);font-size:14.5px;margin:4px 0 8px;max-width:72ch}
.platform-tags{display:flex;flex-wrap:wrap;gap:6px}.platform-tags>span{background:var(--surface-raised);border-radius:8px;color:var(--text);font-size:14.5px;padding:4px 10px}.platform-tags b{color:var(--muted);font-variant-numeric:tabular-nums;font-weight:400;margin-left:3px}.strong-tags>span{background:var(--accent-soft)}.platform-tags p{margin:0}
.split-list{display:flex;flex-wrap:wrap;gap:6px 22px;list-style:none;margin:12px 0 0;padding:0}.split-list li{align-items:center;display:inline-flex;font-size:15px;gap:7px}.split-list i{border-radius:3px;height:10px;width:10px}.split-list strong{font-variant-numeric:tabular-nums}
.rank-list{list-style:none;margin:0;padding:0}.rank-list li{align-items:center;border-top:1px solid var(--line);display:grid;gap:14px;grid-template-columns:22px auto minmax(0,1fr) auto;min-height:68px;padding:8px 0}.rank-list li:first-child{border-top:0}
.rank-columns{column-gap:40px;display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;grid-template-rows:repeat(var(--rows),auto)}
.watch-list li{grid-template-columns:auto minmax(0,1fr) auto}
.rank-list img{background:var(--surface-raised);border-radius:7px;display:block;object-fit:cover}.platform-rank{color:var(--quiet);font-family:var(--display);font-size:22px;line-height:1;text-align:center}
.rank-list h3{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:16px;line-height:1.3;margin:0;overflow:hidden}.rank-list h3 a{color:var(--text);text-decoration:none}.rank-list h3 a:hover{color:var(--accent);text-decoration:underline}.rank-list p{color:var(--muted);font-size:14px;margin:1px 0 0}.rank-value{color:var(--muted);font-size:14px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.rank-value strong{color:var(--text);font-size:15px;margin-right:3px}
.library-fold{border-top:1px solid var(--line)}.library-fold>summary{color:var(--text);cursor:pointer;font-size:15.5px;font-weight:600;padding:13px 0}.library-fold>summary:hover{color:var(--accent)}
.library-tiles{display:grid;gap:18px 14px;grid-template-columns:repeat(6,minmax(0,1fr));margin-top:4px}.library-tile{color:var(--text);display:block;font-size:14px;line-height:1.3;text-decoration:none}.library-tile strong{font-weight:600}.library-tile:hover{color:var(--accent);text-decoration:underline}.library-tile img,.library-nocover{aspect-ratio:3/4;background:var(--surface-raised);border-radius:8px;display:block;margin-bottom:7px;object-fit:cover;width:100%}
.fold .library-tiles{grid-template-columns:repeat(8,minmax(0,1fr))}.kitsu-tile-meta{color:var(--muted);display:block;font-size:13.5px;margin-top:2px}
.bl-review{border-top:1px solid var(--line);display:flex;gap:16px;padding:16px 0}.bl-review>div{min-width:0}.bl-review-cover{border-radius:6px;flex:none;height:76px;object-fit:cover;width:57px}.bl-review h3{font-size:16.5px;margin:0}.bl-review h3 a{color:var(--text);display:inline-block;padding:2px 0;text-decoration:none}.bl-review h3 a:hover{color:var(--accent);text-decoration:underline}.bl-meta{color:var(--quiet);font-size:14px;margin:2px 0 6px}.bl-review p,.bl-review summary{font-size:15.5px;line-height:1.6;margin:0;max-width:68ch;white-space:pre-line}.bl-review summary{cursor:pointer}
.bl-list{color:var(--muted);font-size:15px;margin:0 0 14px;padding-left:24px}.bl-list li{padding:4px 0}.bl-list a{color:var(--text)}
.library-table{border-collapse:collapse;width:100%}.library-table th{background:var(--surface-raised);color:var(--muted);font-size:14px;padding:11px 12px;text-align:left;white-space:nowrap}.library-table td{border-top:1px solid var(--line);font-size:14.5px;padding:8px 12px}.library-table td a{color:var(--text);display:inline-block;padding:4px 0;text-decoration:none}.library-table td a:hover{color:var(--accent);text-decoration:underline}.library-title{align-items:center;display:flex;gap:12px;min-width:220px}.library-thumb{background:var(--surface-raised);border-radius:4px;flex:none;height:42px;object-fit:cover;width:31px}.library-table td.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.health-day{align-items:center;border-top:1px solid var(--line);display:grid;gap:2px 16px;grid-template-columns:104px minmax(0,1fr) 104px;padding:10px 0}.health-days>.health-day:first-child{border-top:0}
.health-day time{font-size:15px;font-weight:600}.health-day strong{font-size:15px;font-variant-numeric:tabular-nums;text-align:right}.health-day p b{color:var(--text)}.health-day p{color:var(--muted);font-size:14px;grid-column:2/-1;margin:0}
.health-step-track{background:var(--surface-raised);border-radius:5px;display:flex;height:12px;overflow:hidden}.health-step-track span{background:var(--accent);display:block;height:100%}
`;

const time = `
.segmented{display:flex;gap:4px;margin:0 0 26px;overflow-x:auto;padding:3px;scrollbar-width:none}.segmented::-webkit-scrollbar{display:none}
.segmented a{align-items:center;border:1px solid var(--line-strong);border-radius:999px;color:var(--text);display:inline-flex;flex:none;font-size:15px;min-height:42px;padding:6px 16px;text-decoration:none}.segmented a:hover{background:var(--surface-raised)}.segmented a[aria-current]{background:var(--text);border-color:var(--text);color:var(--bg);font-weight:700}
.time-total{align-items:end;display:flex;flex-wrap:wrap;gap:16px 40px;justify-content:space-between;margin-bottom:18px}.time-total p{align-items:baseline;display:flex;flex-wrap:wrap;gap:0 12px;margin:0}.time-total p strong{font-family:var(--display);font-size:clamp(60px,8vw,88px);font-weight:400;letter-spacing:-.03em;line-height:1}.time-total p>span{align-items:center;color:var(--muted);display:inline-flex;font-size:18px}.time-total small{color:var(--quiet);flex-basis:100%;font-size:14px}.metric-trend{color:var(--muted);display:grid;font-size:14px;gap:6px}.metric-trend .spark{max-width:100%}
.time-rows-head{color:var(--quiet);font-size:14px;margin:0 0 4px;text-align:right}.time-rows{list-style:none;margin:0;padding:0}.time-row{align-items:center;border-top:1px solid var(--line);color:inherit;display:grid;gap:16px;grid-template-columns:32px 120px minmax(0,1fr) 84px 92px;min-height:56px;text-decoration:none}.time-row img{border-radius:8px;object-fit:contain}.time-row .bar{height:12px;border-radius:5px}.time-row .bar span{border-radius:0}.time-row-name{font-size:16px;font-weight:600}.time-row:hover .time-row-name{color:var(--accent);text-decoration:underline}.time-row strong{font-size:16px;font-variant-numeric:tabular-nums;text-align:right}.time-row-change{text-align:right}
.method-list{margin:0}.method-list>div{border-top:1px solid var(--line);display:grid;gap:4px 28px;grid-template-columns:200px minmax(0,1fr);padding:16px 0}.method-list dt{font-size:16px;font-weight:700}.method-list dd{color:var(--muted);font-size:15px;margin:0;max-width:72ch;text-align:left}.method-list dd a{padding:1px 0}
.time-table-wrap{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain}
.time-table{border-collapse:separate;border-spacing:0;width:100%}
.time-table th:first-child,.time-table td:first-child{background:var(--surface);left:0;padding-left:18px;position:sticky;text-align:left;z-index:1}.time-table thead th:first-child,.time-table tfoot td:first-child{background:var(--surface-raised)}.time-table tbody tr:hover td,.time-table tbody tr:hover th{background:var(--surface-hover)}
.time-table th{background:var(--surface-raised);color:var(--muted);font-size:14px;font-weight:600;padding:12px 10px;text-align:right;white-space:nowrap}
.time-table td{border-top:1px solid var(--line);font-size:15px;font-variant-numeric:tabular-nums;padding:12px 10px;text-align:right;white-space:nowrap}
.time-table tbody th{background:none;border-top:1px solid var(--line)}.time-table th:last-child,.time-table td:last-child{padding-right:18px}.time-table .spark{margin-left:auto}.time-table .time-trend .spark{width:84px}
.time-table td:first-child a{color:var(--text);display:inline-block;font-weight:700;padding:4px 0;text-decoration:none}.time-table td:first-child a:hover{color:var(--accent);text-decoration:underline}
.time-table tfoot td{background:var(--surface-raised);border-top:1px solid var(--line-strong);font-weight:700}
.time-method{color:var(--muted);font-size:14px;text-transform:capitalize}
.time-table-hint{color:var(--quiet);font-size:14px;margin:0 0 6px}.time-table-hint[hidden]{display:none}
`;

// The sleep timeline keeps Google Fit's stage palette (data colours) but takes
// its chrome from the theme tokens. It fits any width: nothing scrolls sideways.
const sleep = `
.sleep-latest-label{color:var(--muted);font-size:15px;margin:-6px 0 14px}
.sleep-stats{border-bottom:1px solid var(--line);grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:22px;padding-bottom:20px}
.sleep-chart-heading{align-items:center;display:flex;flex-wrap:wrap;gap:6px 20px;justify-content:space-between;margin:0 0 8px}.sleep-chart-heading h3{font-size:16px;margin:0}
.sleep-legend{color:var(--muted);display:flex;flex-wrap:wrap;font-size:14px;gap:4px 14px}.sleep-legend>span{align-items:center;display:flex;gap:6px}.sleep-color{border-radius:3px;display:inline-block;flex-shrink:0;height:10px;width:10px}
.sleep-color.deep,.sleep-segment.deep{background:#4285f4}.sleep-color.light,.sleep-segment.light{background:#a8c7fa}.sleep-color.rem,.sleep-segment.rem{background:#67d5c3}.sleep-color.awake,.sleep-segment.awake{background:#f6b26b}.sleep-color.asleep,.sleep-segment.asleep{background:#7893b2}.sleep-color.unknown,.sleep-segment.unknown{background:repeating-linear-gradient(135deg,var(--quiet) 0px,var(--quiet) 2px,var(--surface-raised) 2px,var(--surface-raised) 6px)}
.sleep-axis,.sleep-row-summary{align-items:center;column-gap:14px;display:grid;grid-template-columns:148px minmax(0,1fr) 124px}.sleep-axis{color:var(--quiet);font-size:13.5px;height:40px}.sleep-axis>div{height:100%;position:relative}.sleep-axis>span:last-child{text-align:right}.sleep-tick{font-size:13.5px;font-variant-numeric:tabular-nums;position:absolute;top:9px;transform:translateX(-50%);white-space:nowrap}.sleep-tick.first{transform:none}.sleep-tick.last{transform:translateX(-100%)}.sleep-tick small{display:none}
.sleep-row{border-top:1px solid var(--line)}.sleep-row-summary{cursor:pointer;list-style:none;min-height:44px}.sleep-row-summary::-webkit-details-marker{display:none}.sleep-row-summary:hover,.sleep-row[open]>.sleep-row-summary{background:var(--surface-hover)}
.sleep-date{align-items:baseline;display:flex;font-variant-numeric:tabular-nums;gap:8px;white-space:nowrap}.sleep-date time{font-size:15px;font-weight:600;min-width:50px}.sleep-date>span{color:var(--muted);font-size:13.5px}.sleep-date small{color:var(--quiet);font-size:13px}
.sleep-track{align-self:stretch;display:block;min-height:44px;position:relative}.sleep-gridline{border-left:1px solid var(--line);bottom:0;opacity:0;pointer-events:none;position:absolute;top:0;width:0}.sleep-gridline.major{opacity:1}.sleep-gridline.midnight{border-color:var(--quiet);border-left-style:dashed}.sleep-segment{height:18px;min-width:1px;position:absolute;top:13px}.sleep-segment:hover{filter:brightness(1.15)}
.sleep-quality{align-items:center;display:flex;font-variant-numeric:tabular-nums;gap:8px;justify-content:flex-end;white-space:nowrap}.sleep-quality>strong{font-size:15px}.sleep-quality>span{color:var(--muted);font-size:13.5px}.sleep-quality .sleep-expand{color:var(--quiet);font-size:12px;transition:transform .15s}.sleep-row[open] .sleep-expand{transform:rotate(90deg)}
.sleep-expanded{background:var(--surface-raised);border-radius:0 0 10px 10px;padding:14px 16px}.sleep-expanded>p{color:var(--muted);font-size:14.5px;margin:0 0 10px}.sleep-breakdown{display:flex;flex-wrap:wrap;gap:6px 18px}.sleep-breakdown>span{align-items:center;color:var(--muted);display:flex;font-size:14.5px;gap:6px}.sleep-breakdown strong{color:var(--text)}.sleep-segment-list{color:var(--muted);display:grid;font-size:13.5px;font-variant-numeric:tabular-nums;gap:3px 14px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));list-style:none;margin:12px 0 0;padding:0}.sleep-history{color:var(--muted);font-size:14.5px;margin:14px 0 0;max-width:72ch}
`;

// Dark marks need an edge on the dark theme.
const marks = `
/* Simkl's mark is cut out of its black tile: give the cut-out its white. */
img[src="/logos/simkl.png"]{background:#fff}
.home-platform-tile>img,.platform-tile>img,.platform-avatar,.source-row img,.time-row img,.platform-nav img,.status-table th img,.log-art img[src^="/logos/"]{box-shadow:0 0 0 1px var(--line)}
`;

const responsive = `
.time-window-pick{display:none}.time-window-pick[hidden]{display:none!important}.time-method-inline{display:none}.tw-hide{display:none!important}
@media(max-width:1024px){.time-method-inline{color:var(--quiet);display:block;font-size:13.5px;font-weight:400;text-transform:capitalize}.time-window-pick{align-items:center;color:var(--muted);display:flex;font-size:15px;gap:10px;margin:0 0 12px}.time-window-pick select{background:var(--surface);border:1px solid var(--line-strong);border-radius:10px;color:var(--text);font:inherit;min-height:44px;padding:6px 12px}.time-table:not(.status-table) th:nth-child(2),.time-table:not(.status-table) td:nth-child(2),.time-table:not(.status-table) th:nth-child(3),.time-table:not(.status-table) td:nth-child(3){display:none}}
@media(max-width:1000px){.archive-grid{grid-template-columns:minmax(0,1fr)}.shelf{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:900px){.site-search{display:none}.site-search-link{display:inline-flex}.site-header-inner{gap:12px}}
@media(max-width:760px){
.platform-tile{gap:0 14px;grid-template-columns:40px minmax(0,1fr) auto;min-height:64px}.platform-tile>img{grid-row:1/3;height:40px;width:40px}.platform-tile h3{font-size:16.5px}.platform-tile p,.platform-tile-fact span{display:none}.platform-tile-fact{grid-column:2/-1;grid-row:2}.platform-tile-fact strong{color:var(--muted);font-weight:400}.platform-tile-sync{font-size:13px;grid-column:3;grid-row:1}.platform-tile:not(:has(.platform-tile-fact)) p{display:block}
.notice>span{flex-basis:calc(100% - 60px)}
.time-strip dl{display:grid;flex-basis:100%;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr));justify-content:stretch}.time-strip div{display:block}.fact-list{gap:10px 28px}.segmented{flex-wrap:wrap;overflow:visible}.segmented a{font-size:14.5px;min-height:40px;padding:5px 13px}
.site-header-inner{justify-content:space-between;min-height:56px;padding:0 10px 0 16px}
.site-nav{background:var(--bg);border-top:1px solid var(--line);bottom:0;gap:0;left:0;padding:4px max(6px,env(safe-area-inset-right)) max(4px,env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left));position:fixed;right:0}
.site-nav a{border-radius:12px;flex:1;flex-direction:column;font-size:12.5px;gap:2px;justify-content:center;min-height:52px;padding:4px 2px}.site-nav svg{display:block;height:22px;width:22px}.site-nav a[aria-current]{background:none;color:var(--accent)}.site-nav a[aria-current] svg{stroke-width:2.3}
.site-main{padding:24px 16px 56px}.site-footer{gap:20px 12px;grid-template-columns:repeat(3,minmax(0,1fr));padding:24px 16px 96px}.footer-about{grid-column:1/-1}.footer-about p{margin-top:2px}.footer-group a{font-size:14px;min-height:40px}.footer-group span{font-size:12.5px}
.page-intro{gap:10px;grid-template-columns:minmax(0,1fr);margin-bottom:24px}.page-intro p{font-size:16px}.page-intro-aside{max-width:none;text-align:left}
.content-section{margin-top:44px}.section-heading{flex-wrap:wrap}.section-heading>div{flex:1 1 0;min-width:48%}.section-heading>span{flex-basis:100%;text-align:left}.section-heading h2,.platform-section-heading h2{font-size:21px}
.log-day{display:block}.log-day>h3{align-items:baseline;display:flex;gap:8px;padding:14px 0 4px}.log-day>h3 small{margin:0}.log-day+.log-day{margin-top:2px;padding-top:2px}.log-row{gap:12px}
.shelf{gap:20px 12px;grid-template-columns:repeat(3,minmax(0,1fr))}.poster h3{font-size:14.5px}.poster p{font-size:13.5px}
.platform-hero{align-items:start;gap:12px 14px;grid-template-columns:auto minmax(0,1fr);margin-bottom:20px}.platform-avatar{border-radius:14px;height:56px;width:56px}.platform-actions{align-items:center;flex-direction:row;flex-wrap:wrap;gap:6px 14px;grid-column:1/-1}.platform-nav{margin:-10px -16px 20px;padding-inline:16px}
.platform-totals{gap:16px;grid-template-columns:repeat(2,minmax(0,1fr))}.platform-stat strong{font-size:25px}
.library-tiles,.fold .library-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}
.rank-columns{grid-auto-flow:row;grid-template-rows:none}.wide-only,.sleep-tick.minor{display:none}.narrow-only{display:inline}
.periods{display:grid;gap:3px;grid-template-columns:repeat(7,auto);margin-inline:0!important;padding-inline:0!important}.periods a{justify-content:center;padding:5px 2px!important}
.chosen-filters{display:flex}.searching p{display:none}.searching{margin-bottom:12px}.search-form{margin-bottom:10px}.filter-rows{display:flex;gap:16px;margin:0 -16px;overflow-x:auto;padding:0 16px;scrollbar-width:none}.filter-rows .search-filters{flex:none;margin:0;overflow:visible;padding:3px 0}.search-summary{margin-top:8px;padding-bottom:8px}.search-views{margin:10px 0 2px}.search-people h2,.search-heading{margin-top:12px}.rank-list li{gap:12px}
.watch-list li{grid-template-columns:auto minmax(0,1fr)}.watch-list .rank-value{grid-column:2;margin-top:-12px;text-align:left}
.health-day{grid-template-columns:86px minmax(0,1fr) 92px}.health-day p{grid-column:1/-1}.health-day time{font-size:14px}
.sleep-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.sleep-axis,.sleep-row-summary{column-gap:8px;grid-template-columns:48px minmax(0,1fr) 78px}.sleep-date{flex-wrap:wrap;gap:0 6px}.sleep-hours,.sleep-quality>span[title]{display:none}.sleep-tick{font-size:12.5px}.sleep-date time{font-size:14px;min-width:0}
.segmented,.search-filters{margin-inline:-16px;padding-inline:16px}
.time-row{gap:2px 12px;grid-template-columns:32px minmax(0,1fr) auto;padding:10px 0}.time-row img{grid-row:1/3}.time-row .bar{grid-column:2/-1;grid-row:2;height:8px}.time-row-change,.time-rows-head{display:none}.metric-trend{width:100%}.metric-trend .spark{width:100%}
.method-list>div{grid-template-columns:minmax(0,1fr)}
.cloud{gap:2px 14px}.cloud a{font-size:calc(var(--s)*.76);min-height:32px;padding:5px 2px}
.card-grid{gap:14px;grid-auto-columns:82%;grid-auto-flow:column;grid-template-columns:none;margin-inline:-16px;overflow-x:auto;padding:0 16px 8px;scroll-padding-inline:16px;scroll-snap-type:x mandatory;scrollbar-width:none}.card-item{scroll-snap-align:start}.card-item:only-child{width:calc(100vw - 32px)}.card-preview,.card-pending{height:270px;padding:10px}.card-actions{gap:2px 14px}.card-copy{gap:8px}.card-actions .button{font-size:14px;padding:6px 13px;white-space:nowrap}
}
@media(max-width:400px){.source-row{grid-template-columns:32px 78px minmax(0,1fr) auto}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
`;


const widgets = `
.spark{display:block;overflow:visible}
.info{align-items:center;background:none;border:0;border-radius:50%;color:var(--muted);cursor:help;display:inline-flex;flex:0 0 auto;font:italic 12px/1 var(--display);height:28px;justify-content:center;margin:-5px -5px -5px 1px;padding:0;position:relative;vertical-align:middle;width:28px}
.info::before{align-items:center;background:transparent;border:1px solid var(--quiet);border-radius:50%;content:"i";display:inline-flex;height:18px;justify-content:center;width:18px}
.info::after{content:"";inset:-8px;position:absolute}
.info:hover::before,.info[aria-expanded=true]::before{border-color:var(--accent);color:var(--text)}
.info:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.info-tip{background:var(--text);border-radius:8px;box-shadow:var(--shadow);color:var(--bg);display:none;font:400 13px/1.5 var(--font);letter-spacing:0;max-width:min(300px,calc(100vw - 24px));padding:9px 11px;position:fixed;text-align:left;text-transform:none;white-space:normal;width:max-content;z-index:60}
.info-tip.open{display:block}
.delta{border-radius:999px;font-size:13.5px;font-variant-numeric:tabular-nums;font-weight:700;padding:2px 7px;white-space:nowrap}
.delta{background:var(--surface-raised);color:var(--muted)}.delta.flat{color:var(--quiet)}
.site-search{align-items:center;background:var(--surface);border:1px solid var(--line-strong);border-radius:12px;display:flex;height:42px;overflow:hidden;transition:border-color .15s}
.site-search:focus-within{border-color:var(--accent)}
.site-search input{align-self:stretch;background:transparent;border:0;color:var(--text);font:inherit;font-size:15px;height:100%;min-width:0;outline:0;padding:0 0 0 14px;width:190px}
.site-search input::placeholder{color:var(--quiet)}
.site-search button{align-items:center;background:transparent;border:0;color:var(--muted);cursor:pointer;display:inline-flex;height:40px;justify-content:center;padding:0;width:42px}.site-search button:hover{color:var(--text)}
.site-search-link{display:none}
.share-track{border-radius:6px;display:flex;gap:2px;height:14px;overflow:hidden}
.share-track span{display:block;height:100%;min-width:2px}
.cloud{align-items:baseline;display:flex;flex-wrap:wrap;gap:4px 18px;justify-content:center;line-height:1.15;padding:8px 0;text-align:center}
.cloud a{font-size:var(--s);border-radius:6px;color:var(--text);display:inline-block;padding:6px 2px;text-decoration:none;transition:color .15s}.cloud a:hover{text-decoration:underline}
.cloud a.hot{color:var(--accent)}
th[data-sort]{user-select:none}.th-sort{background:none;border:0;color:inherit;cursor:pointer;font:inherit;letter-spacing:inherit;min-height:32px;padding:0;text-transform:inherit}.th-sort:focus-visible{outline:2px solid var(--accent);outline-offset:2px}th[data-sort]:hover{color:var(--text)}th[data-sort][aria-sort]::after{content:" ↓";color:var(--accent)}th[data-sort][aria-sort=ascending]::after{content:" ↑"}
.search-form{display:flex;gap:8px;margin:0 0 20px}
.search-form input{background:var(--surface);border:1px solid var(--line-strong);border-radius:12px;color:var(--text);flex:1;font:inherit;font-size:17px;min-height:52px;min-width:0;padding:12px 18px}
.search-form input:focus{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:1px}
.search-form button{background:var(--text);border:0;border-radius:12px;color:var(--bg);cursor:pointer;font:inherit;font-weight:700;padding:0 20px}
.search-filters{display:flex;position:relative;gap:6px;margin:0 0 10px;overflow-x:auto;padding:3px 0;scrollbar-width:none}.search-filters::-webkit-scrollbar{display:none}
.search-filters a{align-items:center;border:1px solid var(--line);border-radius:999px;color:var(--muted);display:inline-flex;flex:none;font-size:14.5px;gap:6px;min-height:42px;padding:6px 14px;text-decoration:none}.search-filters a.chip-zero:not([aria-current]){border-style:dashed;color:var(--quiet)}
.search-filters small{font-size:13.5px}.search-filters .chip-count{border-left:1px solid var(--line);font-variant-numeric:tabular-nums;padding-left:6px}.search-filters a:hover,.search-filters a[aria-current=true]{border-color:var(--quiet);color:var(--text)}.search-filters a[aria-current=true]{background:var(--text);border-color:var(--text);color:var(--bg);font-weight:700}
.search-summary{align-items:center;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between;margin:16px 0 6px;padding-bottom:12px}.search-summary p{color:var(--muted);font-size:15px;margin:0}.search-summary strong{color:var(--text)}.search-views{margin:18px 0 6px}.search-work{margin:14px 0 6px}.chosen-filters{display:none;flex-wrap:wrap;gap:6px;list-style:none;margin:0;padding:0}.chosen-filters a{align-items:center;background:var(--text);border-radius:999px;color:var(--bg);display:inline-flex;font-size:14.5px;font-weight:700;gap:8px;min-height:42px;padding:6px 14px;text-decoration:none}.search-heading,.search-people h2{font-size:19px;margin:22px 0 4px}.search-people ul{display:grid;gap:0 40px;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));list-style:none;margin:0;padding:0}.search-people li{align-items:baseline;border-top:1px solid var(--line);display:flex;gap:12px;justify-content:space-between;padding:4px 0}.search-people a{align-items:center;color:var(--text);display:inline-flex;font-weight:700;min-height:40px;text-decoration:none;white-space:pre-wrap}.search-people a:hover{color:var(--accent);text-decoration:underline}.search-people span{color:var(--muted);font-size:14px;white-space:nowrap}.search-people mark{background:color-mix(in srgb,var(--gold) 28%,transparent);border-radius:3px;color:inherit}.log-when strong{color:var(--text)}.search-scope{color:var(--quiet);font-size:14px;margin:36px 0 0;max-width:72ch}.search-intro{margin-bottom:20px}
.pager{align-items:center;display:flex;gap:10px;justify-content:space-between;margin-top:24px}
.platform-main{display:grid;gap:52px;margin-top:40px;min-width:0}.platform-main>*{min-width:0}
.time-strip{align-items:baseline;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:6px 12px;padding:16px 0}.time-strip h2{font-size:16px;margin:0}.time-strip dl{display:flex;flex:1;flex-wrap:wrap;gap:6px 36px;justify-content:flex-end;margin:0}.time-strip div{align-items:baseline;display:flex;gap:8px}.time-strip dt{color:var(--muted);font-size:14.5px}.time-strip dd{font-size:16px;font-variant-numeric:tabular-nums;font-weight:700;margin:0}
.about-copy{border-top:1px solid var(--line);padding-top:18px}.about-copy h2{font-size:17px;margin:0 0 10px}.fact-list{display:flex;flex-wrap:wrap;font-size:14.5px;gap:10px 44px;margin:0}.fact-list dt{color:var(--muted)}.fact-list dd{margin:0;overflow-wrap:anywhere}
.search-hint{color:var(--muted);font-size:14.5px;margin:-8px 0 16px}
.api-doc h2{font-size:22px;margin:52px 0 10px}
.api-doc table{border-collapse:collapse;table-layout:fixed;width:100%}.api-doc th:first-child{width:250px}
.api-doc th{color:var(--muted);font-size:14px;font-weight:600;padding:8px 10px;text-align:left}
.api-doc td{border-top:1px solid var(--line);font-size:15px;padding:10px;vertical-align:top}
.api-doc code,.api-doc pre{font-family:var(--mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:14px}
.api-doc code{background:var(--surface-raised);border-radius:5px;padding:1px 5px}
.api-doc pre code{white-space:pre-wrap;overflow-wrap:anywhere}.api-doc pre{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);overflow-x:auto;padding:14px 16px}
.api-doc pre code{background:none;padding:0}.api-doc pre:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.api-doc .table-scroll{max-width:100%;overflow-x:auto;overscroll-behavior-x:contain}.api-doc .table-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.api-doc td{overflow-wrap:anywhere}.api-doc td:first-child code{white-space:nowrap}
@media(max-width:560px){.api-doc thead{clip:rect(0 0 0 0);clip-path:inset(50%);height:1px;overflow:hidden;position:absolute;white-space:nowrap;width:1px}.api-doc tr{border-top:1px solid var(--line);display:block;padding:10px 0}.api-doc td{border-top:0;display:block;padding:2px 0}.api-doc td:first-child code{white-space:normal}}
`;

export const baseStyles = [tokens, base, shell, layout, log, components, platforms, time, sleep, widgets, marks, responsive].join('\n');

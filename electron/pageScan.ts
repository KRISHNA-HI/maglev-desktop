export const COSMETIC_CSS = `
ins.adsbygoogle,.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],
iframe[src*="doubleclick.net"],iframe[src*="googlesyndication.com"],
.ad-banner,.ad-slot,.ad-container,.advertisement,#ad-banner,.adsbox {
  display: none !important;
}
`;

export function buildPageScanScript(nonce: string): string {
  return `
(function(){
  var N = ${JSON.stringify(nonce)};
  if (window.__maglevN === N) { if (window.__maglevScanNow) window.__maglevScanNow(false); return; }
  window.__maglevN = N;
  var sent = {}, count = 0, MAX = 500, timer = 0, last = 0, emeSent = false, blobSeen = false, blobSent = false;
  var FILE = /\\.(pdf|epub|mobi|djvu|docx?|xlsx?|pptx?|od[tsp]|txt|rtf|csv|md|zip|rar|7z|tar|gz|bz2|xz|iso|apk|exe|msi|dmg|bat|cmd|scr|torrent|srt|vtt|ass|mp4|m4v|webm|mkv|mov|avi|mp3|m4a|aac|flac|ogg|opus|wav|m3u8|mpd)([?#]|$)/i;
  function post(o){ try { o.n = N; if (window.__maglevPostScan) window.__maglevPostScan(o); } catch (e) {} }
  function abs(u){ try { return new URL(u, document.baseURI).href; } catch (e) { return ''; } }
  setTimeout(function(){ try { post({ items: [], ua: navigator.userAgent }); } catch (e) {} }, 0);
  function eme(){ if (emeSent) return; emeSent = true; post({ items: [], eme: true }); }
  function push(list, u, t, w, h){
    if (!u || typeof u !== 'string') return;
    if (/^blob:/i.test(u)) { if (t === 'video' || t === 'audio') blobSeen = true; return; }
    if (/^data:/i.test(u)) return;
    u = abs(u);
    if (!/^https?:/i.test(u)) return;
    var k = t + ' ' + u;
    if (sent[k]) return;
    sent[k] = 1;
    if (++count > MAX) return;
    list.push({ u: u, t: t, w: w | 0, h: h | 0 });
  }
  function best(s){
    var out = '', bw = 0;
    String(s || '').split(',').forEach(function(p){
      var a = p.trim().split(/\\s+/); if (!a[0]) return;
      var v = parseFloat(a[1] || '1') || 1;
      if (v >= bw) { bw = v; out = a[0]; }
    });
    return out;
  }
  function scan(){
    last = Date.now(); timer = 0;
    var list = [], i, j, els, m, t, ss;
    els = document.querySelectorAll('video,audio');
    for (i = 0; i < els.length; i++) {
      m = els[i]; t = m.tagName.toLowerCase();
      push(list, m.currentSrc, t); push(list, m.getAttribute('src'), t);
      ss = m.querySelectorAll('source');
      for (j = 0; j < ss.length; j++) push(list, ss[j].getAttribute('src'), t);
      if (m.mediaKeys) eme();
    }
    els = document.images;
    for (i = 0; i < els.length && i < 1000; i++) {
      m = els[i];
      if (m.naturalWidth >= 200 && m.naturalHeight >= 200) {
        push(list, best(m.srcset) || m.currentSrc || m.src, 'image', m.naturalWidth, m.naturalHeight);
      }
    }
    els = document.querySelectorAll('meta[property="og:image"],meta[property="og:image:url"],meta[property="og:image:secure_url"]');
    for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'meta-image');
    els = document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:video:secure_url"]');
    for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'meta-video');
    els = document.querySelectorAll('a[href]');
    for (i = 0; i < els.length && i < 3000; i++) {
      var href = els[i].getAttribute('href');
      if (href && FILE.test(href)) push(list, href, 'link');
    }
    var blob = blobSeen && !blobSent;
    if (blob) blobSent = true;
    if (list.length || blob) post({ items: list, blob: blob });
  }
  function schedule(){
    if (timer) return;
    timer = setTimeout(scan, Math.max(0, 1000 - (Date.now() - last)));
  }
  window.__maglevScanNow = function(reset){ if (reset) { sent = {}; count = 0; } if (timer) { clearTimeout(timer); timer = 0; } scan(); };
  try {
    var nav = navigator, orig = nav.requestMediaKeySystemAccess;
    if (orig && !orig.__mg) {
      var w = function(){ eme(); return orig.apply(this, arguments); };
      w.__mg = 1;
      nav.requestMediaKeySystemAccess = w;
    }
  } catch (e) {}
  try {
    document.addEventListener('encrypted', eme, true);
    document.addEventListener('loadedmetadata', schedule, true);
    window.addEventListener('load', schedule);
    if (document.documentElement) new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href', 'srcset'] });
  } catch (e) {}
  scan();
})();
`;
}

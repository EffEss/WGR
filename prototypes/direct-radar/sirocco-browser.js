// The desktop app uses its native Sirocco bridge. This preview uses browser image loading.
const siroccoListeners = new Set();
const siroccoUrls = new Map();
const siroccoPrefix = 'https://sirocco.accuweather.com/';
window.RADAR_CACHE_PREFIX = siroccoPrefix;
function publishSirocco(data) {
  queueMicrotask(() => siroccoListeners.forEach(listener => listener({data})));
}
window.chrome = window.chrome || {};
window.chrome.webview = {
  addEventListener(type, listener) {
    if (type === 'message') siroccoListeners.add(listener);
  },
  postMessage(message) {
    const [action, key, , url] = message.split('|');
    if (action === 'CLEARCACHE') {
      siroccoUrls.clear();
      publishSirocco({type:'cacheCleared'});
    } else if (action === 'CACHESIZE') {
      document.getElementById('cacheStatus').textContent = '';
    } else if (action === 'LOOKUPCACHE') {
      const file = siroccoUrls.get(key);
      publishSirocco({type:'cacheLookup', key, file, cached:Boolean(file), time:Date.now()});
    } else if (action === 'DOWNLOAD') {
      if (!url?.startsWith(siroccoPrefix)) {
        publishSirocco({type:'radarError', key, error:'Invalid Sirocco address'});
        return;
      }
      const image = new Image();
      const time = Date.now();
      const file = url.slice(siroccoPrefix.length);
      const timeout = setTimeout(failed, 12000);
      function failed() {
        clearTimeout(timeout);
        image.onload = image.onerror = null;
        publishSirocco({type:'radarError', key, status:404, error:'Sirocco image unavailable'});
      }
      image.onerror = failed;
      image.onload = () => {
        clearTimeout(timeout);
        siroccoUrls.set(key,file);
        publishSirocco({type:'radarReady', key, file, time, cached:false});
      };
      image.src = url;
    }
  }
};

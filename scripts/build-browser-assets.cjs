const { copyFileSync, readFileSync, readdirSync, writeFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { join } = require('node:path')

const dist = process.argv[2]
const base = '/pocket/'
const index = join(dist, 'index.html')
const icon = 'ppcoffe-icon.png'
const manifest = 'manifest.webmanifest'

// Taro 的生产构建会为底部菜单生成根路径图标地址，网页本地版挂载在 /pocket/。
for (const file of readdirSync(join(dist, 'js')).filter(name => /^app\..+\.js$/.test(name))) {
  const path = join(dist, 'js', file)
  const source = readFileSync(path, 'utf8')
  const patched = source.replaceAll('"/static/images/', `"${base}static/images/`)
  if (patched !== source) writeFileSync(path, patched)
}

copyFileSync('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', join(dist, icon))
writeFileSync(join(dist, 'version.json'), JSON.stringify({
  version: require('../package.json').version,
  mode: 'browser', storage: 'IndexedDB'
}, null, 2) + '\n')
writeFileSync(join(dist, manifest), JSON.stringify({
  id: base, start_url: base, scope: base, name: 'ppCoffe', short_name: 'ppCoffe',
  lang: 'zh-CN', display: 'standalone', background_color: '#f3f4f5', theme_color: '#f3f4f5',
  icons: [{ src: icon, sizes: '1024x1024', type: 'image/png' }]
}, null, 2) + '\n')

const html = readFileSync(index, 'utf8').replace('<title>scaffold</title>', '<title>ppCoffe</title>')
  .replace('<meta name="apple-mobile-web-app-status-bar-style" content="white">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">')
  .replace('</head>', `  <link rel="manifest" href="${base}${manifest}">
  <link rel="apple-touch-icon" href="${base}${icon}">
  <script>
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('${base}sw.js').catch(function (error) { console.warn('离线缓存未就绪', error) });
      });
    }
  </script>
</head>`)
writeFileSync(index, html)

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name !== 'sw.js' && !entry.name.endsWith('.map'))
  .map(entry => join(entry.parentPath, entry.name).slice(dist.length + 1))
  .sort()
const hash = createHash('sha256')
for (const file of files) hash.update(file).update(readFileSync(join(dist, file)))
const cache = `ppcoffe-pocket-${hash.digest('hex').slice(0, 14)}`

writeFileSync(join(dist, 'sw.js'), `const CACHE = ${JSON.stringify(cache)};
const INDEX = '${base}index.html';
const ASSETS = new Set(${JSON.stringify(files.map(file => base + file))});

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...ASSETS])));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('ppcoffe-pocket-') && key !== CACHE)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && (url.pathname === '${base}' || url.pathname === INDEX)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(INDEX)).then(saved => saved || fetch(event.request)));
  } else if (ASSETS.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname)).then(saved => saved || fetch(event.request)));
  }
});
`)

/* 비서실 Service Worker — 오프라인(비행기 모드) 지원
 *
 * 이 파일은 원본 템플릿입니다. build.py 가 아래 BUILD_ID 자리를 빌드 시각으로 바꿔
 * dashboard/sw.js 로 저장하고, 매일 자동 재빌드 때마다 캐시 이름이 새로 올라갑니다.
 *   원본: dashboard-lock-build/sw-template.js
 *   결과: dashboard/sw.js
 */
'use strict';

var BUILD_ID = '20261225233521';
var CACHE_PREFIX = 'jh-office-';
var CACHE = CACHE_PREFIX + BUILD_ID;

var SCOPE = self.registration.scope;                      /* …/Secretary-dashboard/ */
var ROOT_URL = new URL('./', SCOPE).href;
var INDEX_URL = new URL('./index.html', SCOPE).href;
var BASE = new URL('./', SCOPE).pathname;

/* 필수 자산 — 비행기 모드에서도 첫 화면부터 카드 장기까지 열려야 하는 것들 */
var PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './apple-touch-icon.png',
  './icon-512.png',
  './icon-1024.png',
  './assets/office.webp',
  './assets/badge-flight.webp',
  './assets/badge-lounge.webp',
  './assets/badge-sheet.webp',
  './assets/badge-todo.webp',
  './assets/badge-workout.webp',
  './card-janggi/',
  './card-janggi/index.html'
];

/* ---------- install : 프리캐시 + 바로 대기열 건너뛰기 ---------- */
self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    var cache = await caches.open(CACHE);
    /* 하나가 실패해도 전체 설치가 무너지지 않게 항목별로 담는다. */
    await Promise.all(PRECACHE.map(function (url) {
      return cache.add(new Request(url, { cache: 'reload' })).catch(function (err) {
        console.warn('[sw] precache 실패:', url, err && err.message);
      });
    }));
    await self.skipWaiting();
  })());
});

/* ---------- activate : 이전 비서실 캐시 정리 + 즉시 제어 ---------- */
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (key) {
      if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE) return caches.delete(key);
      return null;
    }));
    await self.clients.claim();
  })());
});

/* ---------- 요청 분류 ---------- */
function isHTMLRequest(request, url) {
  if (request.mode === 'navigate') return true;
  var p = url.pathname;
  if (p === BASE || p === BASE.replace(/\/$/, '') || p === BASE + 'index.html') return true;
  return /\/index\.html$/.test(p);
}

function isDashboardPage(url) {
  var p = url.pathname;
  return p === BASE || p === BASE.replace(/\/$/, '') || p === BASE + 'index.html';
}

function isStaticAsset(url) {
  var p = url.pathname;
  if (p.indexOf(BASE + 'assets/') === 0) return true;
  if (p.indexOf(BASE + 'card-janggi/') === 0) return true;
  return /\.(png|webp|jpg|jpeg|svg|ico|webmanifest|json|css|js)$/i.test(p);
}

/* ---------- 전략 : HTML = Network-First ---------- */
async function networkFirstHTML(request) {
  var url = new URL(request.url);
  try {
    /* GitHub Pages 의 cache-control(max-age=600)에 걸려 배포 직후 옛 화면이
       남지 않도록 항상 서버에 재확인한다. */
    var res = await fetch(request, { cache: 'no-cache' });
    if (res && res.ok) {
      var copy = res.clone();
      var cache = await caches.open(CACHE);
      /* ?v=... 쿼리를 때어 같은 화면은 한 자리에 담는다.
         카드 장기처럼 화면이 다른 페이지는 그 주소에 그대로 담는다. */
      cache.put(url.origin + url.pathname, copy).catch(function () {});
    }
    return res;
  } catch (err) {
    return offlineHTML(request);
  }
}

async function offlineHTML(request) {
  var url = new URL(request.url);
  var path = url.origin + url.pathname;
  /* 연 요청에 해당하는 캐시를 먼저 찾는다 (카드 장기는 카드 장기 화면으로). */
  var hit = await caches.match(path, { ignoreSearch: true });
  if (!hit) hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  if (isDashboardPage(url)) {
    hit = await caches.match(INDEX_URL, { ignoreSearch: true });
    if (!hit) hit = await caches.match(ROOT_URL, { ignoreSearch: true });
    if (hit) return hit;
  }
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>비서실 · 오프라인</title>' +
    '<body style="font:16px/1.6 -apple-system,Apple SD Gothic Neo,sans-serif;padding:40px 22px;text-align:center;color:#1d1d1f;background:#f4ece2">' +
    '<h1 style="font-size:19px;margin:0 0 10px">저장된 비서실 화면이 없습니다</h1>' +
    '<p style="color:#52525a;margin:0">와이파이나 데이터가 연결된 상태에서 비서실을 한 번 열어 두면 비행기 모드에서도 열립니다.</p>' +
    '</body>',
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* ---------- 전략 : 정적 자산 = Cache-First ---------- */
async function cacheFirst(request) {
  var hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    var res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) {
      var copy = res.clone();
      var cache = await caches.open(CACHE);
      cache.put(request, copy).catch(function () {});
    }
    return res;
  } catch (err) {
    var again = await caches.match(request, { ignoreSearch: true });
    if (again) return again;
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

/* ---------- fetch ---------- */
self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  if (request.headers.get('range')) return;          /* 미디어 부분 요청은 건드리지 않는다 */

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  /* 외부 도메인(Open-Meteo 날씨·미세먼지 등)은 가로채지 않는다.
     오프라인이면 브라우저가 실패시키고, 화면은 저장된 값을 그대로 보여 준다. */
  if (url.origin !== self.location.origin) return;

  if (isHTMLRequest(request, url)) {
    event.respondWith(networkFirstHTML(request));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
  }
});

/* ---------- 확인용 : 버전 문의 ---------- */
self.addEventListener('message', function (event) {
  var data = event.data || {};
  if (data.type === 'VERSION' && event.source && event.source.postMessage) {
    event.source.postMessage({ type: 'VERSION', buildId: BUILD_ID, cache: CACHE, precache: PRECACHE });
  }
});

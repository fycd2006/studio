const CACHE_NAME = 'ntut-cd-camp-v12';
const STATIC_ASSETS = [
  '/offline.html',
  '/beep.wav',
  '/alarm-urgent.wav',
  '/timer-worker.js'
];

// 從主畫面開 App 時先回啟動頁（src/app/launch），LOGO 馬上會動，不用等網路。
// 正式頁同時就開始抓；啟動頁重新載入時直接交給它，所以沒有多等一輪，HTML 也一定是新的。
const LAUNCH_PAGE = '/launch';
const LAUNCH_FLAG = 'launch-enabled'; // 由 layout.tsx 在 App 模式下建立
let pendingLaunch = null;

// Install event: Pre-cache static assets
self.addEventListener('install', function(event) {
  console.log('[SW] Installing and pre-caching static assets');
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return Promise.all([
        cache.addAll(STATIC_ASSETS),
        // 抓不到啟動頁就照舊開，不要連鬧鐘的離線檔一起裝不起來
        cache.add(LAUNCH_PAGE).catch(function() {})
      ]);
    }).then(function() {
      return self.skipWaiting(); // Activate immediately
    })
  );
});

// Activate event: Clean up old caches
self.addEventListener('activate', function(event) {
  console.log('[SW] Activating, cleaning old caches');
  event.waitUntil(
    caches.keys().then(function(cacheNames) {
      return Promise.all(
        cacheNames
          .filter(function(name) { return name !== CACHE_NAME && name !== LAUNCH_FLAG; })
          .map(function(name) { return caches.delete(name); })
      );
    }).then(function() {
      return self.clients.claim(); // Take control of all pages immediately
    })
  );
});

// Fetch event: keep app shell/chunks fresh while preserving simple offline support.
self.addEventListener('fetch', function(event) {
  const url = new URL(event.request.url);
  
  // Skip non-GET requests
  if (event.request.method !== 'GET') return;
  
  // Only handle same-origin requests.
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/beep.wav' || url.pathname === '/alarm-urgent.wav') {
    event.respondWith(serveAlarmAudio(event.request, url.pathname));
    return;
  }

  // Skip Firestore, Firebase Auth, analytics, API, and auth proxy requests (always network)
  if (url.hostname.includes('firestore') || 
      url.hostname.includes('firebase') ||
      url.hostname.includes('googleapis') ||
      url.hostname.includes('google-analytics') ||
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/__/auth/') ||
      url.pathname.startsWith('/__/firebase/')) {
    return;
  }

  // Skip Next.js App Router RSC / prefetch requests so SPA navigation never
  // receives a stale cached flight payload and falls back to a hard reload.
  if (
    event.request.headers.get('RSC') === '1' ||
    event.request.headers.get('Next-Router-Prefetch') === '1' ||
    event.request.headers.get('Next-Router-State-Tree') ||
    url.searchParams.has('_rsc')
  ) {
    return;
  }

  // 檔名帶內容雜湊的檔案不會變，有快取就直接用。開發伺服器的檔名沒有雜湊，走下面那條。
  if (/^\/_next\/static\/.*[.\/-][0-9a-f]{16}[^\/]*\.(js|css|woff2)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then(function(cached) {
        return cached || fetchAndCache(event.request);
      })
    );
    return;
  }

  // Never serve stale Next.js build artifacts after new deploys.
  if (url.pathname.startsWith('/_next/')) {
    event.respondWith(
      fetch(event.request).then(function(networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var clonedResponse = networkResponse.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put(event.request, clonedResponse);
          });
        }
        return networkResponse;
      }).catch(function() {
        return caches.match(event.request);
      })
    );
    return;
  }

  // Navigations should prefer network so HTML points to latest chunk hashes.
  if (event.request.mode === 'navigate') {
    event.respondWith(openPage(event));
    return;
  }

  // Cache First strategy for static assets
  event.respondWith(
    caches.match(event.request).then(function(cachedResponse) {
      if (cachedResponse) {
        // Return cached version but also fetch fresh in background
        fetch(event.request).then(function(networkResponse) {
          if (networkResponse && networkResponse.status === 200) {
            caches.open(CACHE_NAME).then(function(cache) {
              cache.put(event.request, networkResponse);
            });
          }
        }).catch(function() {}); // Ignore network errors for background refresh
        return cachedResponse;
      }
      
      // If not in cache, fetch from network and cache it
      return fetch(event.request).then(function(networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var clonedResponse = networkResponse.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put(event.request, clonedResponse);
          });
        }
        return networkResponse;
      }).catch(function() {
        // If both cache and network fail, return offline fallback for navigation
        if (event.request.mode === 'navigate') {
          return caches.match('/');
        }
      });
    })
  );
});

self.addEventListener('message', function(event) {
  if (event.data && event.data.type === 'LAUNCH_READY' && pendingLaunch) pendingLaunch.ready = true;
});

function fetchAndCache(request) {
  return fetch(request).then(function(response) {
    if (response && response.status === 200) {
      var copy = response.clone();
      caches.open(CACHE_NAME).then(function(cache) { cache.put(request, copy); });
    }
    return response;
  });
}

function fetchPage(request) {
  return fetchAndCache(request).catch(function() {
    return caches.match(request).then(function(cached) {
      // Serve cached page if available, otherwise show branded offline page
      return cached || caches.match('/offline.html');
    });
  });
}

async function openPage(event) {
  const request = event.request;
  // 重新載入時 request.cache 不是 default
  const isFresh = request.cache === 'default';

  const pending = pendingLaunch;
  if (pending && pending.url === request.url && (!isFresh || pending.ready)) {
    pendingLaunch = null;
    if (Date.now() - pending.at < 30000) return pending.page;
  }

  // 站內連結不是「打開 App」，不用啟動頁
  if (isFresh && !request.referrer.startsWith(self.location.origin) && await caches.has(LAUNCH_FLAG)) {
    const launch = await caches.match(LAUNCH_PAGE);
    if (launch) {
      // 不能直接用 request：啟動頁一重新載入，瀏覽器就會取消它，連帶取消這次抓取
      const page = fetchPage(new Request(request.url, { credentials: 'include', redirect: 'manual', headers: request.headers }));
      pendingLaunch = { url: request.url, at: Date.now(), page: page, ready: false };
      event.waitUntil(page);
      return launch;
    }
  }
  return fetchPage(request);
}

// Media elements can request a byte range from the pre-cached WAV while offline.
async function serveAlarmAudio(request, assetPath) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(assetPath || '/beep.wav');
  if (!cached) return fetch(request);

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range || (!range[1] && !range[2])) return cached;

  const audio = await cached.blob();
  const start = range[1] ? Number(range[1]) : Math.max(0, audio.size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), audio.size - 1) : audio.size - 1;
  if (start > end || start >= audio.size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + audio.size } });
  }
  return new Response(audio.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': audio.type || 'audio/wav',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + audio.size,
      'Accept-Ranges': 'bytes',
    },
  });
}

// Push notification handler
self.addEventListener('push', function(event) {
  if (event.data) {
    var data = event.data.json();
    var options = {
      body: data.body,
      icon: data.icon || '/logo.png',
      badge: data.badge || '/logo.png',
      vibrate: [200, 100, 200, 100, 200],
      requireInteraction: true,
      data: {
        dateOfArrival: Date.now(),
        primaryKey: '1'
      }
    };
    event.waitUntil(
      self.registration.showNotification(data.title, options)
    );
  }
});

// Notification click handler
self.addEventListener('notificationclick', function(event) {
  event.notification.close();

  // Handle action button clicks
  if (event.action === 'dismiss') {
    return;
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(windowClients) {
      // Focus existing window if available
      for (var i = 0; i < windowClients.length; i++) {
        var client = windowClients[i];
        if ('focus' in client) {
          return client.focus();
        }
      }
      // If not, open a new window
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
    })
  );
});

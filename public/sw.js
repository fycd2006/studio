const CACHE_NAME = 'ntut-cd-camp-v8';
const STATIC_ASSETS = [
  '/offline.html',
  '/beep.wav',
  '/timer-worker.js'
];

// Install event: Pre-cache static assets
self.addEventListener('install', function(event) {
  console.log('[SW] Installing and pre-caching static assets');
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(STATIC_ASSETS);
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
          .filter(function(name) { return name !== CACHE_NAME; })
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

  if (url.pathname === '/beep.wav') {
    event.respondWith(serveAlarmAudio(event.request));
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
        return caches.match(event.request).then(function(cachedResponse) {
          // Serve cached page if available, otherwise show branded offline page
          return cachedResponse || caches.match('/offline.html');
        });
      })
    );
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

// Media elements can request a byte range from the pre-cached WAV while offline.
async function serveAlarmAudio(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match('/beep.wav');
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

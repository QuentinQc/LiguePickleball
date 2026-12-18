// Service worker minimal pour les notifications push de Dinkeo.
// À déployer à la RACINE du site (à côté de index.html), par ex. dinkeo.ca/sw.js
// — la portée d'un service worker est limitée à son propre dossier et ceux
// en dessous, donc il doit être au même niveau que la page qui l'enregistre.

self.addEventListener('install', function(event){
  self.skipWaiting();
});

// Ouverture de l'app : toujours la page la plus récente depuis le réseau (jamais une vieille copie
// gardée par le téléphone). Sans réseau, on retombe sur la copie habituelle.
self.addEventListener('fetch', function(event){
  const req = event.request;
  if(req.mode !== 'navigate' || req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
      // Réponse redirigée : refusée par les navigateurs pour une ouverture de page, on laisse faire la requête normale.
      .then(function(r){ return (r && r.ok && !r.redirected) ? r : fetch(req); })
      .catch(function(){ return fetch(req.url, { cache: 'force-cache', credentials: 'same-origin' }).catch(function(){ return fetch(req); }); })
  );
});

self.addEventListener('activate', function(event){
  event.waitUntil(self.clients.claim());
});

// Pastille sur l'icône de l'app : +1 à chaque notification reçue. L'app remet le compte exact
// (non lues de la cloche) dès qu'elle s'ouvre.
function bumpAppBadge(){
  if(!self.navigator || !self.navigator.setAppBadge || !self.caches) return Promise.resolve();
  return self.caches.open('dinkeo-badge').then(function(c){
    return c.match('/__badge').then(function(r){ return r ? r.text() : '0'; }).then(function(t){
      const n = (parseInt(t, 10) || 0) + 1;
      return c.put('/__badge', new Response(String(n))).then(function(){ return self.navigator.setAppBadge(n); });
    });
  }).catch(function(){});
}

// Lien d'une notification : seulement une page de ce site. Tout autre lien ouvre l'accueil de l'app.
function safeUrl(u){
  try{
    const x = new URL(String(u || '/'), self.location.origin);
    return x.origin === self.location.origin ? x.pathname + x.search + x.hash : '/';
  }catch(e){ return '/'; }
}

self.addEventListener('push', function(event){
  let data = {};
  try{
    data = event.data ? event.data.json() : {};
  }catch(e){
    data = { title: 'Dinkeo', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Dinkeo';
  const options = {
    body: data.body || '',
    data: { url: safeUrl(data.url) }
  };
  // Tournoi : une seule notification par tournoi (même tag), remplacée à chaque nouvelle ; renotify la fait sonner ou vibrer.
  if(data.tag){ options.tag = String(data.tag); options.renotify = data.renotify !== false; }
  if(data.silent) options.silent = true;
  if(data.icon) options.icon = data.icon;
  if(data.badge) options.badge = data.badge;
  // L'app ouverte (ou en arrière-plan) est prévenue : elle recharge les données sans attendre.
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    bumpAppBadge(),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
      list.forEach(function(c){ try{ c.postMessage({ type: 'push-received', url: options.data.url }); }catch(e){} });
    })
  ]));
});

self.addEventListener('notificationclick', function(event){
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  // L'app déjà ouverte : on la ramène et on lui dit quel écran ouvrir (event, historique…).
  // Sinon on l'ouvre directement sur cette adresse (?go=…), qu'elle lit au démarrage.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList){
      for(const client of clientList){
        if('focus' in client){
          try{ client.postMessage({ type: 'push-click', url: url }); }catch(e){}
          return client.focus();
        }
      }
      if(self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});

const ORBIT_VERSION = "f30777f251cff1cf";
const ORBIT_FILES = [["css/base.css","sha256-HpvlFhISwxuu9fO9QK0QM8LOAE20C1eKlDeSjMNLQyA="],["css/dispatch.css","sha256-Z64uG1Joci+gvYJltTIkzsoo7VJrIEDxEBYR0v0MNPc="],["css/lesson.css","sha256-aFYUbHFoCDI9DSJbLMwFBVoZkVoOUNe8gktb8AEKvp0="],["css/management.css","sha256-iVWDipN21nnKJgpMG9ubnYwkQ27ZmQsRN+/JxWQL4rE="],["css/map.css","sha256-+g05I2B3yDrDMdchkxlbwcIwbA9tnF3kJmQ8RCLPooM="],["css/panels.css","sha256-7scv1WH/dqtBPEbrqt6VXk7luX4C7eykwV2FjaYa/R0="],["js/app.js","sha256-2E7bL0N8VDpMoRH01qrz7jg8axVxTNy0XwnoN2uEFVg="],["js/dispatch.js","sha256-Ak8lKmRGc6rpTjG6MUxfweQYKyGloTJGl7JRa14ONfM="],["js/fleet.js","sha256-W64zVNey0xiFwU14fYSKzqNi08Ica5GO2jhxuiI0ZUA="],["js/icons.js","sha256-ZvfITA732A+umGNQtRd0bDtaU3XL4I9WQmhqcdnjV4E="],["js/lesson.js","sha256-CVAXTttmc45VDcxRrBLk03b1UvufeLmp9TsVKBMggG0="],["js/map.js","sha256-vIld0gRC7FhywzFTqFVKm5OMgJB1Z6Fo7FO3aTepdrs="],["js/panels.js","sha256-KKgJSKiFwEtAQYbCrArCJrZvjCnDK6S2M3fqG1m9kzQ="],["js/shared.js","sha256-5Vk9kHR1T+FaQEdN6Lx7OrLWz7hh4CZ6i774jqTjYPc="],["js/stats.js","sha256-HSel8OKQSY64iQpmWBwigASDHMRC6L0tXcBSucsB/g0="],["lib/vue.global.prod.js","sha256-nLqq7p2/EgUTZbZWQwK/Jjupuxd5oA7ElH5w5FIf3o4="],["fonts/Manrope.woff2","sha256-MLg3OK3Yye3Z40ULmANqmo+1Zo0MvU6wzl/mdhGX8h8="],["fonts/Onest.woff2","sha256-y013fBsUaIeikC7wG6kcs/sMhemATpV5TrKJoZZsB4I="],["img/assist.svg","sha256-Pi0g471RSiYrOXgo5UxRcezTMz0pvqvWBuGSGEkkn6s="],["img/cars.webp","sha256-itrxEB571r3It3HA8Pwxqf0KRu0wx9Tlb5LXnkGXgVw="],["img/map-day-small.webp","sha256-1HDAxH68zxnah4isPSdi3MHwJa9aRo5ygpH/WErcFOM="],["img/map-day.webp","sha256-huE1FFPMHQciRKusPUvLdKt62pCyr+G3tEju6EpByRs="],["img/map-night-small.webp","sha256-VGLKpOEW/9nvI7U77yhntRMursAjRnb2Gil1KTzTL3g="],["img/map-night.webp","sha256-aQs9ebq0r5/S4ThVcJaumowg5zqUEerjyaI+aRg0HnU="],["img/orbit.svg","sha256-U3vlI1m2OgJxwE3wJpTTbYrbAoR5WIH/qw+EH3Dzt9c="],["img/passengers.webp","sha256-Y5drTMZ56Wj2MVTJ9nXSTFqiDMzpZYjr4imVDs2vzYE="],["bridge.js","sha256-LIZtQpKBcb+j+cuMSAtrqT0x/kCc+UzFb4n2KnP78es="],["css/browser.css","sha256-Kx8eyK0rSub/YVEtylxMQxPkaiqktEjLAvsTUFdxHMg="],["orbit-worker.js","sha256-1J7dseLExeHEvlnfcyfQ71MD+Q6XR0eokn9MQW/4EpE="],["storage.js","sha256-uKVeX5gwLAcHhXGr0FrxHA9ilackmW6nsmepUKHLPZQ="],["orbit-engine.js","sha256-na2jFFnZm/3W1MzsEq6Yjv20GD8srpg9QyjQxD2z2zc="],["orbit-engine.wasm","sha256-yST78WiHFUa3saUEt6qlQQXhUfdVcff/KpKB+fD5yOo="],["img/orbit-256.png","sha256-7dUy0ePEaybdKPex/qaEAP0kuPl0ooYJDv5Gfd+G4ZY="],["img/orbit-512.png","sha256-v97yQKO2IMSyWbIQwM6o5/8zsFOj+KQTic+yVUCitz0="],["manifest.webmanifest","sha256-86Cd+lCVlFtUKz8jN+fhaPwEWTOtz26xeV5l/2KkuCc="],["index.html","sha256-T+oLTTTnbHViMKZn765GC0jlh3z3/MKheZsEzwo+1z8="]];
'use strict';
// ORBIT_VERSION and ORBIT_FILES are supplied by web/package.mjs.
const prefix = 'orbit-static:' + self.registration.scope + ':';
const bucket = prefix + ORBIT_VERSION;
const base = new URL(self.registration.scope);
const files = new Map(ORBIT_FILES.map(([file,hash]) => [new URL(file,base).href, hash]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(bucket);
    try {
      await cache.addAll([...files].map(([url,integrity]) => new Request(url, {cache:'reload',integrity})));
    } catch (error) {
      await caches.delete(bucket);
      throw error;
    }
    // Activate a complete update even when the previous tab's dedicated
    // worker has not shut down yet. Never navigate or interrupt a running game.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== bucket) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  if (url.pathname === base.pathname) url.pathname += 'index.html';
  url.search = '';
  url.hash = '';
  if (!files.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(bucket);
    return await cache.match(url.href) || fetch(event.request);
  })());
});

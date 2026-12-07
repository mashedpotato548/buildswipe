/*
 * BuildSwipe service worker: shows push notifications and opens the right
 * screen when one is tapped. It caches nothing.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // A payload we cannot read still has to show something: browsers require it.
  }
  const title = typeof message.title === "string" ? message.title : "BuildSwipe";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === "string" ? message.body : "",
      // Same tag = the newer notification replaces the older one.
      tag: typeof message.tag === "string" ? message.tag : undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      data: { url: typeof message.url === "string" ? message.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever a path inside this app, whatever the payload said.
  let target = self.location.origin + "/";
  try {
    const url = new URL(event.notification.data && event.notification.data.url, self.location.origin);
    if (url.origin === self.location.origin) target = url.href;
  } catch {
    // Keep the home page.
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("navigate" in client && "focus" in client) {
          try {
            await client.navigate(target);
            return client.focus();
          } catch {
            // This window cannot be navigated: open a new one below.
          }
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});

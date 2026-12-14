/**
 * Registers public/sw.js so the installed (Home Screen) app opens offline.
 * Production only: in development it would cache Vite's modules.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        // The worker only sees requests made after it takes control, so hand
        // it everything this visit has already loaded (scripts, styles,
        // fonts, icons) to cache now rather than on the next visit.
        const urls = performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((url) => url.startsWith(location.origin));
        registration.active?.postMessage({ type: 'cache-urls', urls });
      })
      .catch(() => {
        // Offline support is an extra; the app works the same without it.
      });
  });
}

import '@testing-library/jest-dom/vitest';

// jsdom does not provide object URLs. The ticket screen uses one to show a photo.
installObjectUrls(URL);
if (typeof window !== 'undefined' && window.URL !== URL) {
  installObjectUrls(window.URL);
}

function installObjectUrls(url: typeof URL) {
  if (typeof url.createObjectURL === 'function') return;
  let next = 0;
  url.createObjectURL = () => `blob:http://localhost/${++next}`;
  url.revokeObjectURL = () => undefined;
}

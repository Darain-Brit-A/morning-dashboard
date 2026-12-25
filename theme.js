// Applies the saved theme before first paint. A separate file so the CSP needs no inline scripts.
(function () {
  var saved = 'system';
  try { saved = localStorage.getItem('theme') || 'system'; } catch { /* storage blocked */ }
  var dark = saved === 'dark' || (saved === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();

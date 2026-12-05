// Applies the saved theme before the first paint (same logic as src/shared/lib/theme.ts).
// A file rather than an inline script, so the Content-Security-Policy can forbid inline code.
try {
  var saved = JSON.parse(localStorage.getItem('tw-theme') || '{}');
  var preference = (saved.state && saved.state.preference) || 'system';
  var dark =
    preference === 'dark' ||
    (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
} catch (e) {}

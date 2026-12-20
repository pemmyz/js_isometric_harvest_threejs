/**
 * Clipboard.js
 * Robust copy helper that works across HTTPS, HTTP / LAN IPs,
 * desktop browsers, and iOS / Android mobile devices.
 */

export async function copyToClipboard(text, inputEl = null) {
  if (!text) return false;

  // 1. Try modern Async Clipboard API (available on HTTPS and localhost)
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to fallback methods
    }
  }

  // 2. Fallback: select existing input inside modal
  if (inputEl && typeof inputEl.select === 'function') {
    try {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange(0, 99999); // Mobile iOS/Android support
      if (document.execCommand('copy')) {
        return true;
      }
    } catch {
      // Fall through to temporary textarea
    }
  }

  // 3. Fallback: temporary offscreen textarea
  try {
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.top = '-9999px';
    temp.style.left = '-9999px';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.focus();
    temp.select();
    temp.setSelectionRange(0, 99999);
    const success = document.execCommand('copy');
    document.body.removeChild(temp);
    if (success) return true;
  } catch {
    // All fallbacks failed
  }

  return false;
}

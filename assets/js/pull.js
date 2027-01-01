// Pull down to refresh, for touch screens (the Android app and phone browsers).
// Pulling from the very top of the front page past the threshold calls onRefresh().

const THRESHOLD = 72;
const MAX = 110;

export function enablePullToRefresh(onRefresh) {
  const el = document.getElementById('ptr');
  if (!el) return;
  let startY = null;
  let dy = 0;
  let busy = false;

  const canStart = () => !busy && window.scrollY <= 0 && !document.querySelector('dialog[open]');
  const show = (d) => {
    const h = Math.min(MAX, d * 0.55);
    el.style.transform = `translate(-50%, ${h - 56}px)`;
    el.style.opacity = String(Math.min(1, h / 40));
    el.classList.toggle('ready', d >= THRESHOLD);
    el.querySelector('.ptr-icon').style.transform = `rotate(${Math.min(180, d * 1.6)}deg)`;
  };
  const reset = () => {
    el.classList.remove('ready', 'busy');
    el.style.transform = '';
    el.style.opacity = '';
    startY = null;
    dy = 0;
  };

  window.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !canStart()) { startY = null; return; }
    startY = e.touches[0].clientY;
    dy = 0;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || window.scrollY > 0) { if (dy < 0) reset(); return; }
    if (e.cancelable) e.preventDefault();
    show(dy);
  }, { passive: false });

  window.addEventListener('touchend', async () => {
    if (startY == null) return;
    if (dy < THRESHOLD) { reset(); return; }
    busy = true;
    el.classList.add('busy');
    el.style.transform = 'translate(-50%, 14px)';
    el.style.opacity = '1';
    try { await onRefresh(); } finally {
      busy = false;
      reset();
    }
  });
}

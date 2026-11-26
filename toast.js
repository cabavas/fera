// toast.js
let root;

export function toast(message, { type = 'info', timeout = 2600 } = {}) {
  if (!root) {
    root = document.createElement('div');
    root.className = 'toast-root';
    root.id = 'toast-root';
    document.body.appendChild(root);
  }
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.textContent = message;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 220);
  }, timeout);
}
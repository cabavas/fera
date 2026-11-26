// ui.js
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function openSheet(innerHtml, { onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet';
  wrap.innerHTML = `
    <div class="sheet__backdrop" data-close></div>
    <div class="sheet__panel">${innerHtml}</div>
  `;
  (document.getElementById('sheet-root') || document.body).appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('is-open'));

  let closed = false;
  const close = (val) => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('is-open');
    setTimeout(() => wrap.remove(), 220);
    onClose?.(val);
  };
  wrap.querySelectorAll('[data-close]').forEach(el =>
    el.addEventListener('click', () => close(null))
  );
  return { el: wrap, close };
}

export function confirmDialog(message, { confirmText = 'Confirmar', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML = `
      <div class="sheet__backdrop" data-close></div>
      <div class="sheet__panel sheet__panel--compact" role="alertdialog" aria-modal="true">
        <div class="sheet__handle"></div>
        <p class="px-4 pt-2 pb-3 text-base leading-snug">${escapeHtml(message)}</p>
        <div class="p-4 pt-0 grid grid-cols-2 gap-2">
          <button class="btn btn-secondary" type="button" data-close>Cancelar</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-ok>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;
    (document.getElementById('sheet-root') || document.body).appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('is-open'));
    const close = (v) => {
      wrap.classList.remove('is-open');
      setTimeout(() => wrap.remove(), 220);
      finish(v);
    };
    wrap.querySelectorAll('[data-close]').forEach(el =>
      el.addEventListener('click', () => close(false))
    );
    wrap.querySelector('[data-ok]').addEventListener('click', () => close(true));
  });
}
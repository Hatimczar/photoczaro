/* Cursor spotlight + glare on cards (desktop pointers only; no effect on touch or reduced motion). */
(function () {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var SEL = '.gallery-item, .magazine-card, .model-card';
  var raf = 0, last = null;
  document.addEventListener('pointermove', function (e) {
    var el = e.target.closest ? e.target.closest(SEL) : null;
    if (!el) return;
    last = { el: el, x: e.clientX, y: e.clientY };
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = 0;
      var r = last.el.getBoundingClientRect();
      last.el.style.setProperty('--mx', (last.x - r.left) + 'px');
      last.el.style.setProperty('--my', (last.y - r.top) + 'px');
      last.el.style.setProperty('--gx', Math.round(((last.x - r.left) / r.width) * 100) + '%');
    });
  }, { passive: true });
})();

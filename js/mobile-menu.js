/*
 * Open/close behaviour for the shared mobile menu (blog posts). Matches the inline
 * script on the homepage. Focus handling and the Close button come from a11y-menu.js.
 */
(function () {
  var hamburger = document.getElementById('nav-hamburger');
  var menu = document.getElementById('mobile-menu');
  if (!hamburger || !menu) return;
  function setOpen(isOpen) {
    hamburger.classList.toggle('open', isOpen);
    menu.classList.toggle('open', isOpen);
    hamburger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    document.body.style.overflow = isOpen ? 'hidden' : '';
    Array.prototype.forEach.call(document.body.children, function (el) {
      if (el === menu) return;
      if (isOpen) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
  }
  hamburger.addEventListener('click', function () { setOpen(!hamburger.classList.contains('open')); });
  menu.querySelectorAll('.mobile-menu-nav a').forEach(function (a) {
    a.addEventListener('click', function () { setOpen(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.classList.contains('open')) { setOpen(false); hamburger.focus(); }
  });
  window.matchMedia('(min-width: 769px)').addEventListener('change', function (m) { if (m.matches) setOpen(false); });
})();

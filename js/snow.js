/* Seasonal falling snow. Switches itself off after 7 January 2027. */
(function () {
  if (new Date() >= new Date('2027-01-08T00:00:00+04:00')) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var c = document.createElement('canvas'), x = c.getContext('2d');
  if (!x) return;
  c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:90';
  var w, h, flakes, last = 0;
  function make(y) {
    var r = 0.8 + Math.random() * 2;
    return { x: Math.random() * w, y: y, r: r, v: 14 + r * 11, a: 0.25 + Math.random() * 0.4, p: Math.random() * 6.3 };
  }
  function size() {
    var d = Math.min(window.devicePixelRatio || 1, 2);
    var nw = window.innerWidth, nh = window.innerHeight;
    var rebuild = nw !== w;
    w = nw; h = nh; c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0);
    if (rebuild) {
      flakes = [];
      for (var i = 0, n = Math.min(110, Math.round(w / 14)); i < n; i++) flakes.push(make(Math.random() * h));
    }
  }
  function frame(t) {
    var s = Math.min((t - last) / 1000, 0.05); last = t;
    x.clearRect(0, 0, w, h); x.fillStyle = '#fff';
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.v * s; f.p += s; f.x += Math.sin(f.p) * 12 * s;
      if (f.y > h + 4) f = flakes[i] = make(-4);
      x.globalAlpha = f.a; x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.2832); x.fill();
    }
    requestAnimationFrame(frame);
  }
  document.body.appendChild(c);
  size();
  window.addEventListener('resize', size);
  requestAnimationFrame(function (t) { last = t; requestAnimationFrame(frame); });
})();

// Guide pages: a small floating assessment link, "How bookable are you?".
// Screens up to 1279px (phones, tablets, small laptops): a slim bar fixed to the bottom of the screen.
// Wider screens: a small two-line card in a bottom corner. From 1400px it sits bottom-left; from 1280px to 1399px the left
// margin is too narrow for it, so it sits bottom-right, where the text column has ended. No page loads the back-to-top script.
// It appears once the visitor scrolls past the opening, and hides while the closing
// assessment section, the footer, or any other booking button on the page is on screen.
// The link goes to /book/podcast-guesting-strategy with data-cta="guide-float", so
// booking.js opens the on-site assessment popup and visits.js records the click.
(function () {
  var opening = document.querySelector('.article .answer') || document.querySelector('.article h1');
  var closing = document.querySelector('main .closing');
  var footer = document.querySelector('.site-foot');
  if (!opening || !closing) return;

  var css =
    '.gfloat{position:fixed;z-index:45;display:flex;align-items:center;gap:14px;background:rgba(255,255,255,.97);' +
    'border:1px solid var(--line,#e4e9ee);box-shadow:0 10px 30px -12px rgba(12,26,36,.28);' +
    'opacity:0;visibility:hidden;transform:translateY(10px);transition:opacity .25s,transform .25s,visibility .25s}' +
    '.gfloat.on{opacity:1;visibility:visible;transform:none}' +
    '.gfloat-q{font-family:var(--font-head,inherit);font-weight:600;color:var(--ink,#0c1a24);line-height:1.3;white-space:nowrap}' +
    '.gfloat .btn{min-height:44px;padding:11px 20px;font-size:15px;white-space:nowrap;width:auto}' +
    '@media (min-width:1280px){.gfloat{bottom:24px;flex-direction:column;align-items:stretch;gap:8px;padding:14px 12px 12px;border-radius:16px;text-align:center}' +
    '.gfloat .btn{border-radius:999px;padding:11px 18px}.gfloat-q{font-size:15px}}' +
    '@media (min-width:1280px) and (max-width:1399px){.gfloat{right:24px}}' +
    '@media (min-width:1400px){.gfloat{left:24px}}' +
    '@media (max-width:1279px){.gfloat{left:0;right:0;bottom:0;justify-content:space-between;gap:12px;border-width:1px 0 0;border-radius:0;' +
    'padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px));box-shadow:0 -8px 24px -12px rgba(12,26,36,.18);transform:translateY(110%)}' +
    '.gfloat-q{font-size:14px;white-space:normal}.gfloat .btn{padding:11px 16px;font-size:14px}}' +
    '@media (max-width:360px){.gfloat{padding-inline:12px}.gfloat .btn{padding:10px 12px;font-size:13px}.gfloat-q{font-size:13px}}' +
    '@media (prefers-reduced-motion:reduce){.gfloat{transition:none}}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var box = document.createElement('div');
  box.className = 'gfloat';
  box.id = 'guide-float';
  box.setAttribute('role', 'complementary');
  box.setAttribute('aria-label', 'Free podcasting assessment');
  box.innerHTML = '<span class="gfloat-q">How bookable are you?</span>' +
    '<a class="btn" href="/book/podcast-guesting-strategy" data-cta="guide-float">Book your free assessment</a>';
  box.inert = true;
  document.body.appendChild(box);

  var others = [].slice.call(document.querySelectorAll('a[href^="/book/"]')).filter(function (a) {
    return !box.contains(a) && !a.closest('.site-nav') && !closing.contains(a);
  });

  function visible(el, margin) {
    var r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight - (margin || 0);
  }
  var queued = false;
  function update() {
    queued = false;
    var passedOpening = opening.getBoundingClientRect().bottom < 0;
    var endInView = closing.getBoundingClientRect().top < window.innerHeight || (footer && footer.getBoundingClientRect().top < window.innerHeight);
    var otherVisible = others.some(function (a) { return visible(a); });
    var menuOpen = document.documentElement.classList.contains('menu-open');
    var popupOpen = !!document.querySelector('dialog[open]');
    var on = passedOpening && !endInView && !otherVisible && !menuOpen && !popupOpen;
    box.classList.toggle('on', on);
    box.inert = !on;
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(update); } }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  document.addEventListener('click', function () { setTimeout(queue, 50); });
  document.addEventListener('close', queue, true);
  if (window.MutationObserver) {
    new MutationObserver(queue).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'open'], subtree: true });
  }
  update();
})();

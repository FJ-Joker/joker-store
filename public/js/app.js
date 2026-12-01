(function () {
  'use strict';
  document.querySelectorAll('[data-h]').forEach(function (e) { e.style.height = e.dataset.h + '%'; });
  document.querySelectorAll('[data-w]').forEach(function (e) { e.style.width = e.dataset.w + '%'; });
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (ev) { if (!window.confirm(f.dataset.confirm)) ev.preventDefault(); });
  });
  var mb = document.getElementById('menu-btn'), nav = document.getElementById('nav');
  if (mb && nav) mb.addEventListener('click', function () { nav.classList.toggle('open'); });

  // checkout live quote
  var form = document.getElementById('checkout-form');
  if (form) {
    var out = {
      sub: document.getElementById('q-sub'), disc: document.getElementById('q-disc'), pd: document.getElementById('q-pd'),
      tot: document.getElementById('q-total'), cerr: document.getElementById('q-cerr')
    };
    var timer;
    var run = function () {
      var fd = new URLSearchParams();
      ['qty', 'coupon', 'points'].forEach(function (n) { fd.set(n, form.elements[n] ? form.elements[n].value : ''); });
      if (form.elements.use_points && form.elements.use_points.checked) fd.set('use_points', '1');
      fd.set('_csrf', form.elements._csrf.value);
      fetch(form.dataset.quote, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fd.toString() })
        .then(function (r) { return r.json(); }).then(function (q) {
          if (q.total === undefined) return;
          out.sub.textContent = q.subtotal; out.disc.textContent = '-' + q.discount; out.pd.textContent = '-' + q.pdisc; out.tot.textContent = q.total;
          out.cerr.textContent = q.couponErr ? form.dataset.badcoupon : '';
        }).catch(function () {});
    };
    form.addEventListener('input', function (e) {
      if (['qty', 'coupon', 'points', 'use_points'].indexOf(e.target.name) < 0) return;
      clearTimeout(timer); timer = setTimeout(run, 350);
    });
    var tabs = form.querySelectorAll('input[name=pay_method]');
    var show = function () {
      form.querySelectorAll('[data-pm]').forEach(function (d) { d.hidden = true; });
      tabs.forEach(function (t) { if (t.checked) form.querySelector('[data-pm=' + t.value + ']').hidden = false; });
    };
    tabs.forEach(function (t) { t.addEventListener('change', show); }); show();
  }
  // admin margin <-> price calc
  var pr = document.getElementById('f-price'), co = document.getElementById('f-cost'), mg = document.getElementById('f-margin');
  if (pr && co && mg) {
    var r2 = function (n) { return Math.round(n * 100) / 100; };
    var fromMargin = function () { var c = parseFloat(co.value), m = parseFloat(mg.value); if (c > 0 && !isNaN(m)) pr.value = r2(c * (1 + m / 100)); };
    var fromPrice = function () { var c = parseFloat(co.value), p = parseFloat(pr.value); if (c > 0 && p > 0) mg.value = r2((p - c) / c * 100); };
    mg.addEventListener('input', fromMargin); pr.addEventListener('input', fromPrice); co.addEventListener('input', fromMargin);
    fromPrice();
  }
})();

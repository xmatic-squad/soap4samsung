(function (root) {
  'use strict';

  var icons = ['Авто', 'Маяк', 'Волны', 'Затмение', 'Горы', 'Лист'];
  var colors = Object.create(null);
  var entries = [];
  function columns(value) { return value === 5 || value === 6 ? value : 7; }
  function layout(count, continued) {
    var width = columns(count);
    var size = width * (width === 7 ? 3 : 2);
    return {columns: width, size: size, first: !continued ? size : width === 7 ? 14 : width === 6 ? 12 : 5};
  }
  function pageFor(index, grid) {
    return index < grid.first ? 0 : 1 + Math.floor((index - grid.first) / grid.size);
  }
  function avatar(element, value, profile) {
    value = icons[value] && Number.isInteger(value) ? value : 0;
    element.className = 'avatar avatar-' + (value || (profile.id === '0' ? 'guest' : 'initial'));
    element.textContent = !value && profile.id !== '0' ? profile.name.slice(0, 1).toUpperCase() : '';
  }
  function apply(profile, pref) {
    var body = document.body;
    body.classList.toggle('night', pref('night', false) === true);
    body.classList.toggle('winter', pref('winter', false) === true);
    body.classList.toggle('motion', pref('motion', true) === true);
    avatar(document.getElementById('profile-avatar'), pref('avatar', 0), profile);
    document.getElementById('active-profile').textContent = profile.name;
  }

  // Read only a settled focus, at most once per cached image. The canvas is
  // disposable because a cross-origin cover can taint it on some devices.
  function tint(card, image) {
    if (!card || !image || !image.naturalWidth || !card.style.setProperty) return;
    if (card !== document.activeElement || !document.body.classList.contains('motion')) return;
    var url = image.src;
    if (colors[url] === undefined) {
      colors[url] = '';
      if (entries.length >= 100) delete colors[entries.shift()];
      entries.push(url);
      try {
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 3;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, 3, 3);
        var data = ctx.getImageData(0, 0, 3, 3).data;
        var best = 30;
        for (var i = 0; i < data.length; i += 4) {
          var hi = Math.max(data[i], data[i + 1], data[i + 2]);
          var score = hi - Math.min(data[i], data[i + 1], data[i + 2]);
          if (score <= best || hi < 70) continue;
          best = score;
          colors[url] = 'rgba(' + [data[i], data[i + 1], data[i + 2], 0.53].join(',') + ')';
        }
      } catch (ignored) { /* Default accent for unreadable artwork. */ }
    }
    if (colors[url]) card.style.setProperty('--glow', colors[url]);
  }
  var pending;
  function highlight(card) {
    clearTimeout(pending);
    if (!card || !card.classList.contains('show-card')) return;
    pending = setTimeout(function () { tint(card, card.querySelector('img')); }, 130);
  }
  root.SoapAppearance = {layout: layout, pageFor: pageFor, apply: apply, avatar: avatar, icons: icons,
    highlight: highlight, tint: tint};
}(window));

'use strict';

var assert = require('node:assert/strict');
var test = require('node:test');
var {harness, SHOWS, episodes, pressBack, longPress, lastRequest, localData, media} = require('./ui-harness.js');

function find(h, kind) { return h.requests.filter(function (request) { return request.kind === kind; }).pop(); }
function option(h, label) {
  assert.equal(h.element('sort-menu').hidden, false, 'The menu remains open for ' + label);
  var item = h.element('sort-menu').querySelectorAll('button').find(function (button) { return button.textContent.includes(label); });
  assert.ok(item, 'Menu contains ' + label);
  item.focus();
  h.key(13);
  h.release(13);
}
function input(h, name) {
  var keys = h.element('keyboard-keys').querySelectorAll('button');
  keys.find(function (item) { return item.textContent === 'Очистить'; }).click();
  name.split('').forEach(function (letter) { h.key(65, {key: letter}); });
  keys.find(function (item) { return item.textContent === 'Сохранить'; }).click();
}
function recent(count, sid) {
  var now = new Date();
  var date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).toISOString().slice(0, 10);
  return episodes(count).map(function (item) {
    return Object.assign(item, {sid: sid || 1, first_aired: date});
  });
}
function schedule() {
  return '<div class="schedule-page"><div class="list-group"><h2>Завтра</h2>' +
    '<a href="/soap/example/" class="list-group-item"><strong>Alpha</strong> — s04e01</a></div></div>';
}
async function ready(saved) {
  var h = harness({saved: saved});
  lastRequest(h, 'my').resolve(SHOWS);
  await h.settle();
  return h;
}

test('dashboard works offline first and preserves focus while independently loading releases and schedule', async function () {
  var h = await ready();
  longPress(h, h.byFocus('show-1'));
  option(h, 'Закрепить на главной');
  h.element('nav-home').click();
  var pin = h.byFocus('home-pins-s1');
  assert.ok(pin);
  pin.focus();
  find(h, '/episodes/new/my/').resolve(recent(2).concat(recent(1, 99)));
  await h.settle();
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-pins-s1');
  assert.ok(h.byFocus('home-recent-1-1-1'));
  assert.equal(h.byFocus('home-recent-99-1-1'), undefined);
  find(h, '/shedule/all/').resolve(schedule());
  await h.settle();
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-pins-s1');
  assert.ok(h.byFocus('home-soon-2-4-1'));
  assert.equal(h.requests.length, 3);
  h.byFocus('home-settings').click();
  h.byFocus('up-pins').click();
  h.byFocus('visible-today').click();
  h.byFocus('home-start').click();
  pressBack(h);
  assert.equal(h.byFocus('home-today-s2'), undefined);
  var reopened = harness({saved: h.saved});
  assert.equal(reopened.element('section-title').textContent, 'Главная');
  assert.ok(reopened.byFocus('home-pins-s1'));
  assert.equal(reopened.byFocus('home-today-s2'), undefined);
  assert.ok(reopened.byFocus('home-recent-1-1-1'));
  assert.equal(reopened.store().favorites('show').length, 2);
  assert.equal(reopened.store().get(media(1)), null);
});

test('feed handles a broken schedule, pages by column, filters watched and launches exact episode', async function () {
  var h = await ready(localData(function (store) { store.setWatched(media(14), true, SHOWS[0]); }));
  h.element('nav-home').click();
  var list = recent(16);
  list[15].files = [{translate: 1}];
  find(h, '/shedule/all/').resolve('<html>changed markup</html>');
  find(h, '/episodes/new/my/').resolve(list);
  await h.settle();
  h.byFocus('home-feed').click();
  assert.match(h.element('section-summary').textContent, /расписание/);
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-recent-1-1-15');
  h.key(39); h.key(40); h.key(40); h.key(40);
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-recent-1-1-2');
  h.byFocus('feed-filter').click();
  assert.equal(h.byFocus('home-recent-1-1-14'), undefined);
  h.byFocus('home-recent-1-1-9').click();
  lastRequest(h, 'episodes').resolve(list);
  await h.settle();
  assert.equal(lastRequest(h, 'play').args.file.eid, 9);
  assert.equal(h.requests.filter(function (r) { return r.kind === 'episodes'; }).length, 1);
});

test('opening a TV-only favorite supplies confirmed dates, and a retry is independent of the detail request', async function () {
  var h = await ready();
  h.element('nav-all').click();
  lastRequest(h, 'all').resolve([{sid: 15, title: 'Local show'}]); await h.settle();
  longPress(h, h.byFocus('show-15'));
  option(h, 'В избранное');
  h.byFocus('show-15').click();
  lastRequest(h, 'episodes').resolve(recent(1, 15)); await h.settle();
  h.element('nav-home').click();
  find(h, '/episodes/new/my/').reject({code: 'TIMEOUT'});
  find(h, '/shedule/all/').reject({code: 'HTTP_ERROR'});
  await h.settle();
  assert.ok(h.byFocus('home-recent-15-1-1'));
  h.byFocus('home-feed').click();
  h.byFocus('feed-refresh').click();
  find(h, '/episodes/new/my/').resolve(recent(1));
  find(h, '/shedule/all/').resolve(schedule());
  await h.settle();
  assert.ok(h.byFocus('home-recent-15-1-1'));
  assert.ok(h.byFocus('home-recent-1-1-1'));
  h.byFocus('feed-soon').click();
  h.byFocus('home-soon-2-4-1').click();
  lastRequest(h, 'episodes').resolve(episodes(1));
  await h.settle();
  assert.equal(find(h, 'play'), undefined);
});

test('folder membership, local search, rename, delete confirmation and Back work with the TV keyboard', async function () {
  var h = await ready();
  longPress(h, h.byFocus('show-1'));
  option(h, 'Папки');
  option(h, 'Смотрим сейчас');
  option(h, 'Посмотреть позже');
  option(h, 'Создать папку');
  input(h, 'друзья');
  option(h, 'Готово');
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'show-1');
  h.element('folders').click();
  h.byFocus('folder-7').click();
  assert.ok(h.byFocus('home-folder-s1'));
  h.byFocus('folder-query').click();
  input(h, 'alpha');
  assert.equal(h.byFocus('home-folder-s1'), undefined);
  h.byFocus('folder-reset').click();
  assert.ok(h.byFocus('home-folder-s1'));
  h.byFocus('folder-rename').click();
  input(h, 'family');
  assert.equal(h.element('section-title').textContent, 'family');
  h.byFocus('folder-remove').focus();
  h.key(13); h.release(13); pressBack(h);
  assert.equal(h.element('section-title').textContent, 'family');
  h.key(13); h.release(13); h.key(13); h.release(13);
  assert.equal(h.byFocus('folder-7'), undefined);
  h.byFocus('folder-1').click();
  longPress(h, h.byFocus('home-folder-s1')); option(h, 'Убрать из этой папки');
  assert.equal(h.byFocus('home-folder-s1'), undefined);
  pressBack(h); h.byFocus('folder-2').click();
  assert.ok(h.byFocus('home-folder-s1'));
  pressBack(h); pressBack(h);
  assert.equal(h.document.activeElement.id, 'folders');
  assert.equal(h.store().favorites('show').length, 2);
});

test('hidden films stay available for resume and favorites, disappear from suggestions and can be restored', async function () {
  var movie = {id: 1, title: 'Movie A'};
  var h = await ready(localData(function (store) {
    store.toggleFavorite('movie', movie);
    store.saveProgress({kind: 'movie', id: 1}, {positionMs: 125000}, movie);
  }));
  h.element('nav-movies').click();
  lastRequest(h, 'movies').resolve([movie, {id: 2, title: 'B'}]); await h.settle();
  longPress(h, h.byFocus('movie-1')); option(h, 'Скрыть из каталога');
  assert.equal(h.byFocus('movie-1'), undefined);
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'movie-2');
  assert.ok(h.byFocus('continue-movie-1'));
  h.element('search').click(); h.key(77, {key: 'm'});
  assert.equal(h.element('keyboard-suggestions').children.length, 0);
  pressBack(h);
  h.element('movies-filter').click();
  assert.ok(h.byFocus('movie-1'));
  h.element('movies-filter').click();
  h.element('nav-my').click();
  assert.ok(h.byFocus('show-1'));
  h.element('folders').click(); h.byFocus('folder-hidden').click();
  h.byFocus('home-hidden-m1').click();
  h.element('nav-movies').click();
  assert.ok(h.byFocus('movie-1'));
  assert.equal(h.store().resumeMs({kind: 'movie', id: 1}), 120000);
});

test('a late feed never crosses profiles or repopulates cleared local state', async function () {
  var h = await ready();
  h.element('nav-home').click();
  var pending = find(h, '/episodes/new/my/');
  var future = find(h, '/shedule/all/');
  h.element('nav-settings').click();
  h.byFocus('settings-profile').click();
  var profiles = [{id: '0', name: 'Без профиля'}, {id: '7', name: 'Кино'}];
  lastRequest(h, 'family').resolve({profiles: profiles, active: profiles[0]}); await h.settle();
  h.byFocus('profile-7').click(); await h.settle();
  lastRequest(h, 'select').resolve({}); await h.settle();
  lastRequest(h, 'my').resolve(SHOWS); await h.settle();
  pending.resolve(recent(2)); future.resolve(schedule()); await h.settle();
  h.element('nav-home').click();
  assert.equal(h.byFocus('home-recent-1-1-1'), undefined);
  assert.equal(h.byFocus('home-soon-2-4-1'), undefined);
  assert.ok(h.byFocus('home-today-s1'));
});

test('home resume includes films and series outside favorites and respects actual seek offsets', async function () {
  var h = await ready(localData(function (store) {
    store.saveProgress({kind: 'episode', sid: 12, season: 1, episode: 2},
      {positionMs: 125000}, {sid: 12, title: 'Local series'});
    store.saveProgress({kind: 'movie', id: 12}, {positionMs: 83000}, {id: 12, title: 'Local film'});
  }));
  h.element('nav-home').click();
  assert.ok(h.byFocus('home-resume-s12'));
  h.byFocus('home-resume-m12').click();
  lastRequest(h, 'movie-play').resolve({stream: 'https://video.invalid/film', start_from: 99});
  await h.settle();
  assert.equal(h.player.starts[0].start_from, 78);
  h.player.stop(true); pressBack(h);
  h.byFocus('home-resume-s12').click();
  assert.equal(String(lastRequest(h, 'episodes').args), '12');
  lastRequest(h, 'episodes').resolve(episodes(3)); await h.settle();
  assert.equal(lastRequest(h, 'play').args.file.eid, 2);
  lastRequest(h, 'play').resolve({stream: 'https://video.invalid/episode', start_from: 50});
  await h.settle();
  assert.equal(h.player.starts[1].start_from, 120);
});

test('hidden item on the last page returns focus to visible content without deleting the favorite', async function () {
  var h = await ready();
  h.element('nav-all').click();
  var catalog = Array.from({length: 22}, function (_, i) { return {sid: i + 1, title: 'Title ' + (i + 1)}; });
  lastRequest(h, 'all').resolve(catalog); await h.settle();
  h.byFocus('show-21').focus();
  h.key(40);
  var last = h.document.activeElement;
  assert.equal(last.getAttribute('data-focus'), 'show-22');
  longPress(h, last);
  option(h, 'Скрыть из каталога');
  assert.equal(h.element('content').querySelectorAll('.show-grid button').length, 21);
  assert.ok(h.element('content').contains(h.document.activeElement));
  assert.equal(h.element('pagination').textContent, '');
  longPress(h, h.byFocus('show-1')); option(h, 'Скрыть из каталога');
  assert.equal(h.byFocus('show-1'), undefined);
  h.element('nav-my').click();
  assert.ok(h.byFocus('show-1'));
});

test('all sections can be hidden without losing remote access to configuration or the catalog', async function () {
  var h = await ready();
  h.element('nav-home').click();
  h.byFocus('home-settings').click();
  ['resume', 'recent', 'today', 'pins', 'soon'].forEach(function (name) { h.byFocus('visible-' + name).click(); });
  pressBack(h);
  assert.ok(h.byFocus('home-all'));
  assert.ok(h.byFocus('home-settings'));
  assert.equal(h.element('content').querySelectorAll('.home-card').length, 0);
  h.byFocus('home-all').focus();
  h.key(38);
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-feed');
  h.key(39); h.key(39);
  assert.equal(h.document.activeElement.getAttribute('data-focus'), 'home-settings');
});

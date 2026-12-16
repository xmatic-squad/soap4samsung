'use strict';

var assert = require('node:assert/strict');
var test = require('node:test');
var Home = require('../app/home');
var Folders = require('../app/folders');
var Catalog = require('../app/catalog');
var Store = require('../app/store');
var Api = require('../app/api');
var choose = Api.prototype.chooseRussianFile;
var today = Home.day(new Date(2026, 11, 31, 23, 55));
var shows = [{sid: 1, title: 'Warm & Cold', title_ru: 'Тепло и холод'}, {sid: 2, title: 'Sky'}];
var episode = {sid: 1, season: 2, episode: 3, title_ru: 'Открытие', first_aired: '2026-12-30',
  files: [{translate: 4, quality: 3, eid: 3, hash: 'synthetic-only'}]};

function storage() {
  var rows = new Map();
  return {get length() { return rows.size; }, key: function (i) { return Array.from(rows.keys())[i]; },
    getItem: function (key) { return rows.get(key) || null; },
    setItem: function (key, value) { rows.set(key, value); },
    removeItem: function (key) { rows.delete(key); }};
}
function folders(store) {
  return new Folders(store.preference('folders', null), function (data) { return store.savePreference('folders', data); });
}

test('layout keeps preferences, admits new rows once and can hide every row', function () {
  var current = Home.settings({order: ['pins', 'pins', 'unsafe'], hidden: ['bad'], start: 'bad'});
  assert.deepEqual(current.order, ['pins', 'resume', 'recent', 'today', 'soon']);
  assert.equal(current.start, 'my');
  var next = Home.change(Home.change(current, 'start'), 'resume', -1);
  assert.equal(next.start, 'home');
  assert.equal(next.order[0], 'resume');
  assert.equal(current.order[0], 'pins');
  next.order.forEach(function (key) { next = Home.change(next, key); });
  assert.equal(Home.settings(next).hidden.length, 5);
  assert.deepEqual(Home.change(next, 'pins').hidden, ['resume', 'recent', 'today', 'soon']);
});

test('feed combines profile favorites only, deduplicates and never derives air dates from counts', function () {
  var series = Home.episodes([
    episode, Object.assign({}, episode, {sid: 91}),
    Object.assign({}, episode, {episode: 4, files: [{translate: 1}]}),
    Object.assign({}, episode, {episode: 5, first_aired: null, updated: 500, unwatched: 72}),
    Object.assign({}, episode, {episode: 6, first_aired: '2026-02-31'}),
    Object.assign({}, episode, {episode: 7, first_aired: '2026-12-01'})
  ], choose);
  var local = Home.episodes([Object.assign({}, episode, {sid: undefined, watched: '1'})], choose, 2);
  var entries = Home.combine([series, local, series], today);
  assert.doesNotMatch(JSON.stringify(entries), /synthetic-only|eid|files/);
  var store = new Store({storage: storage()});
  var result = Home.feed(entries, shows, today, false, store);
  assert.deepEqual(result.recent.map(function (item) { return item.key; }), ['1-2-3', '2-2-3', '1-2-4']);
  assert.equal(result.recent[0].release.ready, true);
  assert.equal(result.recent[1].watched, true);
  assert.equal(result.recent[2].release.ready, false);
  store.setWatched({kind: 'episode', sid: 2, season: 2, episode: 3}, false, shows[1]);
  store.setWatched({kind: 'episode', sid: 1, season: 2, episode: 3}, true, shows[0]);
  assert.deepEqual(Home.feed(entries, shows, today, true, store).recent.map(function (item) { return item.key; }),
    ['2-2-3', '1-2-4']);
  assert.throws(function () { Home.episodes({episodes: [episode]}, choose); });
  assert.throws(function () { Home.episodes([{updated: 900, sid: 2, episode: 1}], choose); });
});

test('schedule uses exact unique titles and tomorrow offsets, ignores expired or embedded content', function () {
  function card(name, season) {
    return '<a href="/soap/example/" class="list-group-item border"><span><strong>' + name +
      '</strong> <span class="text-muted">— s0' + season + 'e07</span></span><span class="text-secondary small">Финал</span></a>';
  }
  var html = '<div class="schedule-page"><div class="list-group"><h2>Вчера</h2>' + card('Sky', 1) +
    '<h2>Сегодня</h2>' + card('Sky', 2) + '<h2>Завтра</h2>' + card('Warm &amp; Cold', 3) +
    card('Warm', 4) + '<script>' + card('Sky', 7) + '</script><img src="/ignored"><h2>через  3 дня</h2>' + card('Sky', 4) +
    '<h2>Неизвестный срок</h2>' + card('Sky', 5) + '</div></div>';
  var entries = Home.schedule(html, shows, today);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].title, 'Финал');
  assert.equal(entries[0].date, Date.UTC(2027, 0, 1));
  assert.equal(entries[0].ready, false);
  assert.equal(Home.formatDate(entries[1].date), '3 янв');
  assert.equal(Home.schedule(html, shows.concat({sid: 88, title: 'Sky'}), today).length, 1);
  assert.deepEqual(Home.schedule(html, [], today), []);
  assert.throws(function () { Home.schedule(html.replace(/list-group-item/g, 'new-style'), shows, today); });
  assert.equal(Home.combine([entries], Date.UTC(2027, 0, 1)).length, 1);
  assert.throws(function () { Home.schedule('<div class="schedule-page">?</div>', shows, today); });
  assert.throws(function () { Home.schedule('<h2>Завтра</h2>', shows, today); });
  var ready = Object.assign({}, entries[0], {date: today, ready: true, planned: false});
  assert.equal(Home.combine([[ready], entries], today).find(function (item) { return item.sid === '1'; }).ready, true);
});

test('feed makes only two fixed requests regardless of the favorites count', async function () {
  var paths = [];
  var calls = Home.load({_request: function (method, path, body, anonymous, transport) {
    paths.push([method, path, Boolean(transport && transport.site)]);
    return Promise.resolve(path);
  }});
  await Promise.all([calls.releases, calls.schedule]);
  assert.deepEqual(paths, [['GET', '/episodes/new/my/', false], ['GET', '/shedule/all/', true]]);
});

test('mixed resume keeps unfinished films, episodes and independent cycles in timestamp order', function () {
  var history = [
    {card: shows[0], media: {kind: 'episode'}, record: {updatedAt: 20, status: 'watched'}},
    {card: shows[1], media: {kind: 'episode'}, record: {updatedAt: 12, status: 'progress', positionMs: 1000}}
  ];
  var movies = [{card: {id: 2}, media: {kind: 'movie'}, record: {updatedAt: 11, status: 'progress', positionMs: 1000}}];
  assert.deepEqual(Home.resume(history, movies, [{show: shows[1], id: 8, updatedAt: 15}]).map(function (item) {
    return item.key;
  }), ['c8', 's2', 'm2']);
  assert.deepEqual(Home.suggestions(shows, history, {}, today), [shows[1]]);
  assert.deepEqual(Home.suggestions(shows, history, {2: true}, today), [shows[0]]);
  assert.deepEqual(Home.suggestions(shows, history, {1: true, 2: true}, today), []);
});

test('folders share typed references, preserve hidden cards and pins independently across profiles', function () {
  var disk = storage();
  var a = new Store({storage: disk, profileId: 1});
  var b = new Store({storage: disk, profileId: 2});
  var groups = folders(a);
  var film = {id: 1, title: 'Sky', title_ru: 'Небо', year: 2011, files: [{hash: 'ignore'}],
    covers: {small: 'https://example.invalid/path?secret=1'}};
  assert.equal(groups.list().length, 6);
  assert.ok(groups.save(null, '   ').error);
  assert.ok(groups.save(null, '  смотрим   СЕЙЧАС  ').error);
  var id = groups.save(null, 'Из детства', shows[0], false).id;
  assert.ok(groups.save(id, 'ПЕРЕСМАТРИВАЕМ').error);
  groups.save(id, 'С друзьями');
  groups.toggle(1, shows[0], false);
  groups.toggle(id, film, true);
  groups.toggle('hidden', film, true);
  groups.toggle('pins', shows[0], false);
  var reopened = folders(a);
  assert.equal(reopened.hidden(shows[0], false), false);
  assert.equal(reopened.hidden(film, true), true);
  assert.equal(reopened.pinned(shows[0]), true);
  assert.equal(folders(b).hidden(film, true), false);
  assert.equal(folders(b).pinned(shows[0]), false);
  assert.equal(reopened.get(id).name, 'С друзьями');
  assert.equal(reopened.cards(id).length, 2);
  assert.equal(reopened.cards(id).filter(Catalog.search('небо 2011')).length, 1);
  assert.doesNotMatch(JSON.stringify(a.preference('folders')), /secret|ignore/);
  reopened.toggle(1, shows[0], false);
  assert.equal(reopened.contains(id, shows[0], false), true);
  reopened.remove(id);
  assert.equal(reopened.pinned(shows[0]), true);
  assert.equal(reopened.hidden(film, true), true);
  assert.equal(a.favorites('show').length, 0);
  assert.equal(a.get({kind: 'movie', id: 1}), null);
  reopened.toggle('hidden', film, true);
  assert.equal(Object.keys(a.preference('folders').cards).length, 1);
  folders(b).toggle('hidden', film, true);
  a.savePreference('home', {start: 'home'});
  a.savePreference('releases', [{sid: 1}]);
  assert.ok(a.reset());
  assert.equal(folders(a).pinned(shows[0]), false);
  assert.equal(a.preference('home', null), null);
  assert.equal(a.preference('releases', null), null);
  assert.equal(folders(b).hidden(film, true), true);
});

test('failed local writes and malformed references do not corrupt the active folder model', function () {
  var groups = new Folders({groups: [{id: 5, name: 'Папка', items: ['m8', 's9']}],
    cards: {m8: {id: 2}, s9: {sid: '9'}}, hidden: ['constructor', 'm8'], pins: ['s9', 's9']},
  function () { return false; });
  assert.equal(groups.cards(5).length, 1);
  assert.equal(groups.cards('hidden').length, 0);
  assert.equal(groups.cards('pins').length, 1);
  assert.ok(groups.toggle('hidden', shows[0], false).error);
  assert.ok(groups.remove(5).error);
  assert.ok(groups.save(5, 'Заменить').error);
  assert.equal(groups.get(5).name, 'Папка');
  assert.equal(groups.hidden(shows[0], false), false);
});

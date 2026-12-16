/* A cycle freezes episode numbers only. Files and URLs are resolved at play time. */
(function (root, factory) {
  'use strict';
  var Rewatch = factory();
  if (typeof module === 'object' && module.exports) module.exports = Rewatch;
  else root.SoapRewatch = Rewatch;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function number(value) {
    if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : -1;
  }
  function time(value) {
    return typeof value === 'number' && value > 0 && value <= 9007199254740991 ? Math.floor(value) : 0;
  }
  function pair(season, episode) {
    var s = number(season);
    var e = number(episode);
    return s >= 0 && e >= 0 ? s + ':' + e : null;
  }
  function available(episodes, choose) {
    var result = Object.create(null);
    if (Array.isArray(episodes)) episodes.forEach(function (episode) {
      if (!episode) return;
      var key = pair(episode.season, episode.episode);
      var file = key && choose(episode.files);
      if (file && !result[key]) result[key] = {episode: episode, file: file};
    });
    return result;
  }
  function sorted(keys) {
    return keys.sort(function (a, b) {
      var left = a.split(':');
      var right = b.split(':');
      return left[0] - right[0] || left[1] - right[1];
    });
  }
  function create(data, show, season, files, now) {
    if (!show || number(show.sid) < 1 || (season !== null && number(season) < 0)) return null;
    var list = sorted(Object.keys(files).filter(function (key) {
      return season === null || key.split(':')[0] === String(number(season));
    }));
    if (!list.length) return null;
    var id = data.items.reduce(function (n, item) { return Math.max(n, Number(item.id) + 1); }, Math.max(1, time(now)));
    var cycle = {id: String(id), show: show, season: season === null ? null : number(season),
      list: list, progress: {}, cursor: list[0], updatedAt: time(now)};
    data.items.unshift(cycle);
    return cycle;
  }
  function read(value, card) {
    var data = {items: []};
    var ids = Object.create(null);
    if (!value || !Array.isArray(value.items)) return data;
    value.items.forEach(function (item) {
      if (!item || number(item.id) < 1 || ids[item.id] || !Array.isArray(item.list) || !item.list.length) return;
      var show = card('show', item.show);
      if (!show || number(show.sid) < 1) return;
      var season = item.season === null ? null : number(item.season);
      if (season === -1) return;
      var keys = Object.create(null);
      var progress = {};
      // Discard a broken list as a unit. Shortening it could fabricate a completion.
      for (var i = 0; i < item.list.length; i++) {
        var key = item.list[i];
        if (typeof key !== 'string' || keys[key] || !/^\d+:\d+$/.test(key)) return;
        var parts = key.split(':');
        if (pair(parts[0], parts[1]) !== key || (season !== null && Number(parts[0]) !== season)) return;
        keys[key] = true;
        var saved = item.progress && item.progress[key];
        if (saved === true) progress[key] = true;
        else if (time(saved)) progress[key] = time(saved);
      }
      ids[item.id] = true;
      data.items.push({id: String(item.id), show: show, season: season, list: item.list.slice(),
        progress: progress, cursor: keys[item.cursor] ? item.cursor : item.list[0], updatedAt: time(item.updatedAt)});
    });
    data.items.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    return data;
  }
  function done(cycle) {
    return cycle.list.reduce(function (n, key) { return n + (cycle.progress[key] === true ? 1 : 0); }, 0);
  }
  function next(cycle, files) {
    var start = Math.max(0, cycle.list.indexOf(cycle.cursor));
    for (var i = 0; i < cycle.list.length; i++) {
      var key = cycle.list[(start + i) % cycle.list.length];
      if (cycle.progress[key] !== true && (!files || files[key])) return key;
    }
    return null;
  }
  function save(cycle, key, snapshot, now) {
    if (!snapshot || cycle.list.indexOf(key) < 0 || cycle.progress[key] === true) return false;
    var duration = time(snapshot.durationMs);
    var position = time(snapshot.positionMs);
    var complete = snapshot.ended === true || (duration && position >= duration * 0.9 &&
      position <= duration && time(snapshot.playedSinceSeekMs) >= 30000);
    if (!complete && (!position || (duration && position > duration))) return false;
    cycle.progress[key] = complete ? true : position;
    cycle.cursor = key;
    if (complete) cycle.cursor = next(cycle) || key;
    cycle.updatedAt = time(now);
    return true;
  }
  function resume(cycle, key) {
    var position = time(cycle.progress[key]);
    return position > 60000 ? position - 5000 : 0;
  }
  function cards(data) {
    var result = [];
    data.items.forEach(function (cycle) {
      var key = next(cycle);
      if (!key) return;
      var parts = key.split(':');
      result.push({id: cycle.id, show: cycle.show, season: Number(parts[0]), episode: Number(parts[1]),
        positionMs: time(cycle.progress[key]), updatedAt: cycle.updatedAt, done: done(cycle), total: cycle.list.length});
    });
    return result.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  }

  return {read: read, create: create, available: available, done: done, next: next,
    save: save, resume: resume, cards: cards};
}));

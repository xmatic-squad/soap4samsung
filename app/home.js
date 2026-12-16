/* Pure helpers for the profile dashboard and episode feed. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SoapHome = factory();
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  var LABELS = {resume: 'Продолжить', recent: 'Вышли новые серии', today: 'Сегодня смотрим',
    pins: 'Любимые сериалы', soon: 'Скоро выйдет'};
  var DAY = 86400000;
  function settings(value) {
    value = value || {};
    var order = [];
    var hidden = [];
    var keys = Object.keys(LABELS);
    if (Array.isArray(value.order)) value.order.forEach(function (key) {
      if (keys.indexOf(key) !== -1 && order.indexOf(key) === -1) order.push(key);
    });
    keys.forEach(function (key) {
      if (order.indexOf(key) < 0) order.push(key);
      if (Array.isArray(value.hidden) && value.hidden.indexOf(key) >= 0) hidden.push(key);
    });
    return {start: value.start === 'home' ? 'home' : 'my', order: order, hidden: hidden};
  }
  function change(pref, key, delta) {
    var next = settings(pref);
    var index = next.order.indexOf(key);
    if (key === 'start') next.start = next.start === 'home' ? 'my' : 'home';
    else if (index >= 0 && !delta) {
      var hidden = next.hidden.indexOf(key);
      if (hidden < 0) next.hidden.push(key);
      else next.hidden.splice(hidden, 1);
    } else if (index >= 0 && next.order[index + delta]) {
      next.order.splice(index, 1);
      next.order.splice(index + delta, 0, key);
    }
    return next;
  }
  // Compare calendar days, never convert a date-only value to local midnight
  // through Date.parse (which can shift a release to the previous day).
  function day(now) { return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()); }
  function dateOf(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 0;
    var time = Date.parse(value + 'T00:00:00Z');
    return time > 0 && new Date(time).toISOString().slice(0, 10) === value ? time : 0;
  }
  function formatDate(time) {
    var date = new Date(time);
    var months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    return date.getUTCDate() + ' ' + months[date.getUTCMonth()];
  }
  function valid(sid, season, episode) {
    return /^[1-9]\d{0,14}$/.test(String(sid)) && /^\d{1,5}$/.test(String(season)) && /^\d{1,6}$/.test(String(episode));
  }
  function key(item) { return [item.sid, item.season, item.episode].join('-'); }
  function label(value) { return typeof value === 'string' ? value.trim().slice(0, 160) : ''; }
  // Never retain an API object. In particular files, hashes and start_from
  // do not belong in the release cache. Re-check the file when OK is pressed.
  function episodes(rows, choose, sid) {
    if (!Array.isArray(rows)) throw new Error('Вместо списка серий пришли другие данные.');
    var result = [];
    var recognized = false;
    rows.forEach(function (row) {
      var id = sid || (row && row.sid);
      if (!row || !valid(id, row.season, row.episode) || !Array.isArray(row.files)) return;
      var time = dateOf(row.first_aired);
      if (!time) return;
      recognized = true;
      var entry = {sid: String(id), season: Number(row.season), episode: Number(row.episode),
        title: label(row.title_ru) || label(row.title_en) || label(row.title),
        date: time, ready: !!choose(row.files)};
      if (row.watched !== undefined) entry.watched = row.watched === true || Number(row.watched) === 1;
      result.push(entry);
    });
    if (!sid && rows.length && !recognized) throw new Error('Формат ленты изменился.');
    return result;
  }
  function plain(value) {
    var entities = {amp: '&', lt: '<', gt: '>', apos: "'", quot: '"', nbsp: ' ', '#39': "'"};
    return value.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|apos|quot|nbsp|#39);/g, function (_, name) {
      return entities[name];
    }).replace(/\s+/g, ' ').trim();
  }
  // Only inspect text and the known schedule structure. No third-party markup
  // is attached to the document, no embedded sources or scripts can execute.
  function schedule(html, favorites, today) {
    if (typeof html !== 'string') throw new Error('Расписание недоступно.');
    var safe = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    var start = safe.search(/\bclass\s*=\s*["'][^"']*\bschedule-page\b/i);
    if (start < 0) throw new Error('Расписание не найдено.');
    safe = safe.slice(start).split(/<\/(?:section|main)>|<footer\b/i)[0];
    var index = Object.create(null);
    favorites.forEach(function (show) {
      [show.title, show.title_original, show.soap, show.title_ru, show.soap_ru].forEach(function (value) {
        var name = label(value);
        if (!name) return;
        var id = String(show.sid);
        index[name] = index[name] === undefined || index[name] === id ? id : null;
      });
    });
    var tokens = /<h2\b[^>]*>([\s\S]*?)<\/h2>|<a\b([^>]*)>([\s\S]*?)<\/a>/ig;
    var result = [];
    var match;
    var date = 0;
    var recognized = false;
    var hasFutureGroup = false;
    var hasFutureCard = false;
    while ((match = tokens.exec(safe))) {
      if (match[1] !== undefined) {
        var heading = plain(match[1]).toLowerCase();
        var distance = /^через (\d{1,2}) (?:день|дня|дней)$/.exec(heading);
        var days = heading === 'завтра' ? 1 : distance ? Number(distance[1]) : 0;
        date = days > 0 ? today + days * DAY : 0;
        if (date) hasFutureGroup = true;
        if (date || heading === 'сегодня' || heading === 'вчера' || /^\d+ (?:дня|дней) назад$/.test(heading)) recognized = true;
        continue;
      }
      if (!date || !/\bhref\s*=\s*["']\/soap\/[^"'?#]+\/["']/i.test(match[2]) || !/\blist-group-item\b/.test(match[2])) continue;
      var name = /<strong\b[^>]*>([\s\S]*?)<\/strong>/i.exec(match[3]);
      var number = /\bs(\d{1,5})e(\d{1,6})\b/i.exec(plain(match[3]));
      if (!name || !number || !plain(name[1])) continue;
      hasFutureCard = true;
      var sid = index[plain(name[1])];
      if (!sid || !valid(sid, number[1], number[2])) continue;
      var description = /<span\b[^>]*\btext-secondary\b[^>]*>([\s\S]*?)<\/span>/i.exec(match[3]);
      result.push({sid: sid, season: Number(number[1]), episode: Number(number[2]), date: date,
        title: description ? label(plain(description[1])) : '', ready: false, planned: true});
    }
    if (!recognized || (hasFutureGroup && !hasFutureCard)) throw new Error('Формат расписания изменился.');
    return result;
  }
  function recent(item, today) { return item.date <= today && item.date > today - 30 * DAY; }
  function combine(sources, today) {
    var byEpisode = Object.create(null);
    sources.forEach(function (source) {
      if (!Array.isArray(source)) return;
      source.forEach(function (item) {
        if (!item || !valid(item.sid, item.season, item.episode) || typeof item.date !== 'number' ||
            !(item.date > today - 30 * DAY && item.date <= today + 100 * DAY) ||
            (item.planned && item.date <= today)) return;
        var id = key(item);
        var prior = byEpisode[id];
        if (prior && item.planned && !prior.planned) return;
        var record = {sid: String(item.sid), season: Number(item.season), episode: Number(item.episode),
          date: item.date, title: label(item.title) || (prior && prior.title) || '',
          ready: item.ready === true, planned: !!item.planned};
        if (item.watched !== undefined) record.watched = !!item.watched;
        else if (prior && prior.watched !== undefined) record.watched = prior.watched;
        byEpisode[id] = record;
      });
    });
    return Object.keys(byEpisode).map(function (id) { return byEpisode[id]; }).sort(function (a, b) {
      return b.date - a.date || Number(a.sid) - Number(b.sid) || b.season - a.season || b.episode - a.episode;
    });
  }
  function feed(entries, favorites, today, unwatched, store) {
    var index = Object.create(null);
    favorites.forEach(function (show) { index[show.sid] = show; });
    var result = {recent: [], soon: []};
    var pending = [];
    entries.forEach(function (entry) {
      var card = index[entry.sid];
      if (!card) return;
      var item = {card: card, release: entry, key: key(entry)};
      if (entry.date > today) result.soon.push(item);
      else if (!entry.planned && recent(entry, today)) {
        var media = {kind: 'episode', sid: entry.sid, season: entry.season, episode: entry.episode};
        item.watched = store.effectiveWatched(media, entry.watched);
        if (!unwatched || !item.watched) (entry.ready ? result.recent : pending).push(item);
      }
    });
    // Keep chronological order within each group even on Chromium 69, whose
    // Array.sort is unstable. The dashboard should offer a playable item first.
    result.recent = result.recent.concat(pending);
    result.soon.reverse();
    return result;
  }
  function resume(series, movies, cycles) {
    var result = series.concat(movies).filter(function (entry) {
      return entry.record.status === 'progress' && entry.record.positionMs > 0;
    }).map(function (entry) {
      var movie = entry.media.kind === 'movie';
      return {key: movie ? 'm' + entry.card.id : 's' + entry.card.sid, card: entry.card,
        movie: movie, media: entry.media, record: entry.record};
    });
    cycles.forEach(function (cycle) {
      result.push({key: 'c' + cycle.id, cycle: cycle.id, card: cycle.show, media: cycle, record: cycle});
    });
    return result.sort(function (a, b) { return b.record.updatedAt - a.record.updatedAt; });
  }
  function suggestions(favorites, history, unavailable, today) {
    var candidates = favorites.filter(function (show) { return !unavailable[show.sid]; });
    if (history.length && candidates.length > 1) candidates = candidates.filter(function (show) {
      return String(show.sid) !== String(history[0].card.sid);
    });
    // Stable all day, so navigating away and back never shuffles the row.
    if (!candidates.length) return [];
    var offset = Math.floor(today / DAY) % candidates.length;
    return candidates.slice(offset).concat(candidates.slice(0, offset)).slice(0, 4);
  }
  function load(api) {
    return {
      releases: api._request('GET', '/episodes/new/my/'),
      schedule: api._request('GET', '/shedule/all/', null, false, {site: true})
    };
  }
  return {labels: LABELS, settings: settings, change: change, day: day, formatDate: formatDate,
    episodes: episodes, schedule: schedule, combine: combine, feed: feed, resume: resume, recent: recent,
    suggestions: suggestions, load: load};
}));

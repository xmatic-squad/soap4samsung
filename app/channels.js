/* A channel keeps only preferences and recent episode numbers between sessions. */
(function (root, factory) {
  'use strict';
  var Channels = factory();
  if (typeof module === 'object' && module.exports) module.exports = Channels;
  else root.SoapChannels = Channels;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var HISTORY = 30;
  function id(value) {
    return (typeof value === 'string' || typeof value === 'number') &&
      /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
  }
  function weights(value) {
    var result = {};
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.keys(value).forEach(function (key) {
        if (id(key) && [1, 2, 4].indexOf(value[key]) !== -1) result[key] = value[key];
      });
    }
    return result;
  }
  function read(value) {
    var data = {custom: [], recent: {}};
    var ids = Object.create(null);
    if (value && Array.isArray(value.custom)) value.custom.forEach(function (channel) {
      if (!channel || !id(channel.id) || ids[channel.id] || typeof channel.name !== 'string' || !channel.name.trim()) return;
      ids[channel.id] = true;
      data.custom.push({id: String(channel.id), name: channel.name.trim().slice(0, 40), weights: weights(channel.weights)});
    });
    if (value && value.recent && typeof value.recent === 'object') Object.keys(value.recent).forEach(function (key) {
      if (!/^(mix|short|comedy|quiet|decade-\d{4})$/.test(key) && !ids[key]) return;
      if (Array.isArray(value.recent[key])) data.recent[key] = value.recent[key].filter(function (name) {
        return typeof name === 'string' && /^[1-9]\d*:\d+:\d+$/.test(name);
      }).slice(-HISTORY);
    });
    return data;
  }
  function save(data, draft) {
    var copy = read({custom: [draft]}).custom[0];
    if (!copy || !Object.keys(copy.weights).length) return false;
    var index = data.custom.findIndex(function (c) { return c.id === copy.id; });
    if (index === -1) data.custom.push(copy);
    else data.custom[index] = copy;
    return true;
  }
  function remove(data, key) {
    data.custom = data.custom.filter(function (channel) { return channel.id !== key; });
    delete data.recent[key];
  }
  function minutes(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))) return 0;
    return isFinite(value) && Number(value) > 0 ? Number(value) : 0;
  }
  function year(show) {
    return show && /^\d{4}$/.test(show.year) ? Number(show.year) : 0;
  }
  function decades(shows) {
    var list = [];
    shows.forEach(function (show) {
      var first = Math.floor(year(show) / 10) * 10;
      if (first && list.indexOf(first) < 0) list.push(first);
    });
    return list.sort(function (a, b) { return b - a; });
  }
  function select(key, shows, hasGenre, custom) {
    var seen = Object.create(null);
    return shows.filter(function (show) {
      if (!show || !id(show.sid) || seen[show.sid]) return false;
      seen[show.sid] = true;
      if (custom) return !!custom.weights[show.sid];
      if (key === 'mix') return true;
      if (key === 'short') return minutes(show.episode_runtime) > 0 && minutes(show.episode_runtime) <= 25;
      if (key === 'comedy') return hasGenre(show, 'Комедия');
      if (key === 'quiet') return (hasGenre(show, 'Комедия') || hasGenre(show, 'Семейные')) &&
        !hasGenre(show, 'Ужасы') && !hasGenre(show, 'Триллер');
      if (key === 'nostalgia') return year(show) > 0;
      return /^decade-\d{4}$/.test(key) && Math.floor(year(show) / 10) * 10 === Number(key.slice(7));
    });
  }
  function remember(data, key, name) {
    var previous = data.recent[key] || [];
    data.recent[key] = previous.filter(function (item) { return item !== name; }).concat(name).slice(-HISTORY);
  }
  function draw(shows, priorities, random) {
    var total = shows.reduce(function (sum, show) { return sum + (priorities[show.sid] || 2); }, 0);
    var offset = random() * total;
    for (var i = 0; i < shows.length; i++) {
      offset -= priorities[shows[i].sid] || 2;
      if (offset < 0) return shows.splice(i, 1)[0];
    }
  }
  function unavailable(error) {
    return error && (error.status === 404 || error.status === 410 || error.code === 'API_ERROR');
  }

  // Load a series only when drawn. Exhaust fresh options before replaying the
  // oldest candidate. A failed file request is never retried during this draw.
  function next(run, api, current, random) {
    random = random || Math.random;
    var remaining = run.shows.slice();
    var recent = run.data.recent[run.key] || [];
    var repeats = [];
    var priorities = run.weights || {};
    function play(item, retry) {
      if (!current()) return null;
      return api.getPlayback(item.show.sid, item.file).then(function (playback) {
        if (!current()) return null;
        item.playback = playback;
        return item;
      }, function (error) {
        if (!unavailable(error)) throw error;
        return retry();
      });
    }
    function fallback() {
      if (!current() || !repeats.length) return null;
      return play(repeats.shift(), fallback);
    }
    function pick() {
      if (!current()) return null;
      if (!remaining.length) {
        repeats.sort(function (a, b) { return recent.indexOf(a.key) - recent.indexOf(b.key); });
        return fallback();
      }
      var show = draw(remaining, priorities, random);
      return api.getEpisodes(show.sid).then(function (response) {
        if (!current()) return null;
        var choices = [];
        var seen = Object.create(null);
        api.normalizeEpisodes(response).forEach(function (episode) {
          var key = show.sid + ':' + episode.season + ':' + episode.episode;
          if (!/^\d+:\d+:\d+$/.test(key) || seen[key]) return;
          if (run.key === 'short' && minutes(episode.runtime) > 25) return;
          var file = api.chooseRussianFile(episode.files);
          if (!file) return;
          seen[key] = true;
          var candidate = {show: show, episode: episode, file: file, key: key};
          if (recent.indexOf(key) < 0) choices.push(candidate);
          else repeats.push(candidate);
        });
        function tryFile() {
          if (!choices.length) return pick();
          return play(choices.splice(Math.floor(random() * choices.length), 1)[0], tryFile);
        }
        return tryFile();
      }, function (error) {
        if (!unavailable(error)) throw error;
        return pick();
      });
    }
    return Promise.resolve().then(pick);
  }

  return {read: read, save: save, remove: remove, select: select, decades: decades,
    remember: remember, next: next};
}));

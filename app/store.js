/* Local watch state. No DOM, service credentials or playback URLs. */
(function (root, factory) {
  "use strict";
  var SoapStore = factory();
  if (typeof module === "object" && module.exports) module.exports = SoapStore;
  else root.SoapStore = SoapStore;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var PREFIX = "soap4samsung.local.";
  var BUDGET = 1024 * 1024;
  var TEXT_FIELDS = ["title", "title_ru", "title_original", "soap", "soap_ru"];
  var NUMBER_FIELDS = ["year", "imdb_rating", "kinopoisk_rating", "soap_rating", "unwatched", "watching", "runtime", "episode_runtime", "likes"];

  function object(value) { return value && typeof value === "object" && !Array.isArray(value); }
  function numeric(value) {
    if (typeof value !== "number" &&
        (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return false;
    var result = Number(value);
    return isFinite(result) && result >= 0;
  }
  function number(value) { return numeric(value) ? Number(value) : 0; }
  function milliseconds(value) {
    var ms = number(value);
    return ms <= 9007199254740991 ? ms : 0;
  }
  function id(value) {
    if ((typeof value !== "number" && typeof value !== "string") || !/^\d+$/.test(String(value).trim())) return null;
    var result = Number(value);
    return isFinite(result) && result <= 9007199254740991 ? String(result) : null;
  }
  function kindValid(kind) { return kind === "show" || kind === "movie"; }
  function ownKey(key) { return typeof key === "string" && /^soap4samsung\.local\.(meta|favorites|show\.\d+|movie\.\d+)$/.test(key); }
  function copy(value) {
    if (Array.isArray(value)) return value.map(copy);
    if (!object(value)) return value;
    var result = {};
    Object.keys(value).forEach(function (key) {
      if (key !== "__proto__") result[key] = copy(value[key]);
    });
    return result;
  }
  function mediaInfo(media) {
    if (!object(media)) return null;
    var itemId = id(media.kind === "episode" ? media.sid : media.id);
    if (itemId === null) return null;
    if (media.kind === "movie") return {key: PREFIX + "movie." + itemId, id: itemId, kind: "movie"};
    var season = id(media.season);
    var episode = id(media.episode);
    if (media.kind !== "episode" || season === null || episode === null) return null;
    return {key: PREFIX + "show." + itemId, id: itemId, kind: "show", episode: season + ":" + episode};
  }
  function empty(key) {
    var doc = {schemaVersion: 1};
    if (key === PREFIX + "favorites") {
      doc.show = Object.create(null);
      doc.movie = Object.create(null);
    } else if (key.indexOf(PREFIX + "show.") === 0) doc.episodes = Object.create(null);
    return doc;
  }
  function record(value) {
    if (!object(value) || ["unwatched", "progress", "watched"].indexOf(value.status) === -1) return null;
    var result = {
      status: value.status,
      positionMs: value.status === "progress" ? milliseconds(value.positionMs) : 0,
      durationMs: milliseconds(value.durationMs),
      updatedAt: milliseconds(value.updatedAt)
    };
    if (result.durationMs && result.positionMs > result.durationMs) result.positionMs = 0;
    if (value.status === "progress" && value.unset === true) result.unset = true;
    return result;
  }
  // A position alone says nothing about the watched state; only explicit marks
  // and completed playback override the service.
  function following(saved) { return saved.status === "progress" && !saved.unset; }
  function serviceFlag(value) { return value === true || value === 1 || value === "1"; }
  function quotaError(error) {
    return error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED" || error.code === 22 || error.code === 1014);
  }
  function episodeKey(value) {
    if (!object(value)) return null;
    var season = id(value.season);
    var episode = id(value.episode);
    return season === null || episode === null ? null : season + ":" + episode;
  }
  function validEpisodeKey(key) { return /^\d+:\d+$/.test(key) && episodeKey({season: key.split(":")[0], episode: key.split(":")[1]}) === key; }

  function latestEpisode(doc, includeWatched, season) {
    var latest = null;
    var prefix = season === undefined ? "" : id(season) + ":";
    Object.keys(doc.episodes).forEach(function (name) {
      if (prefix && name.indexOf(prefix) !== 0) return;
      // Keep local marks for temporarily missing episodes, but do not offer to play them.
      if (doc.serverWatched && doc.serverWatched[name] === undefined) return;
      var saved = doc.episodes[name];
      if (!(saved.status === "progress" && saved.positionMs > 0) && !(includeWatched && saved.status === "watched")) return;
      if (latest) {
        var delta = saved.updatedAt - doc.episodes[latest].updatedAt;
        if (delta < 0) return;
        // All episodes in a bulk action share a timestamp. Continue after the last.
        if (delta === 0) {
          var parts = name.split(":");
          var previous = latest.split(":");
          if ((Number(parts[0]) - Number(previous[0]) || Number(parts[1]) - Number(previous[1])) < 0) return;
        }
      }
      latest = name;
    });
    return latest;
  }

  function card(kind, item) {
    if (!kindValid(kind) || !object(item)) return null;
    var field = kind === "show" ? "sid" : "id";
    var itemId = id(item[field]);
    if (itemId === null) return null;
    var result = {};
    result[field] = itemId;
    TEXT_FIELDS.forEach(function (name) {
      if (typeof item[name] === "string" && item[name].trim()) result[name] = item[name].trim();
    });
    NUMBER_FIELDS.forEach(function (name) {
      var value = number(item[name]);
      var rating = name.indexOf("_rating") !== -1;
      if (rating ? value > 0 && value <= 10 : value > 0 || (name === "unwatched" && (item[name] === 0 || item[name] === "0"))) result[name] = value;
    });
    if ([true, false, 1, 0, "1", "0"].indexOf(item["4k"]) !== -1) result["4k"] = serviceFlag(item["4k"]);
    if (kind === "show" && [0, 1, 2, "0", "1", "2"].indexOf(item.status) !== -1) result.status = Number(item.status);
    var updated = number(item.updated);
    if (updated && updated <= 9007199254740991 && Math.floor(updated) === updated) result.updated = updated;
    if (Array.isArray(item.genres)) {
      var genres = [];
      item.genres.forEach(function (name) {
        var genre = typeof name === "string" ? name.trim().toLowerCase() : "";
        if (/^[a-z][a-z &-]{0,47}$/.test(genre) && genres.indexOf(genre) === -1) genres.push(genre);
      });
      if (genres.length) result.genres = genres;
    }
    if (object(item.covers)) {
      ["big", "small"].forEach(function (name) {
        var url = item.covers[name];
        if (typeof url !== "string" || !/^https?:\/\/[^\s/?#]+(?:[/?#][^\s]*)?$/i.test(url)) return;
        if (!result.covers) result.covers = {};
        result.covers[name] = url;
      });
    }
    return result;
  }

  function sanitize(key, value) {
    var doc = empty(key);
    if (!object(value) || value.schemaVersion !== 1) return doc;
    if (key === PREFIX + "meta") {
      if (value.favoritesImported === true) doc.favoritesImported = true;
    } else if (key === PREFIX + "favorites") {
      ["show", "movie"].forEach(function (kind) {
        if (!object(value[kind])) return;
        Object.keys(value[kind]).forEach(function (itemId) {
          var entry = value[kind][itemId];
          if (id(itemId) !== itemId || !object(entry)) return;
          var snapshot = card(kind, entry.card);
          if (!snapshot || snapshot[kind === "show" ? "sid" : "id"] !== itemId) return;
          doc[kind][itemId] = {card: snapshot, updatedAt: number(entry.updatedAt)};
        });
      });
    } else {
      var kind = key.indexOf(PREFIX + "show.") === 0 ? "show" : "movie";
      var snapshot = card(kind, value.card);
      if (snapshot && snapshot[kind === "show" ? "sid" : "id"] === key.slice((PREFIX + kind + ".").length)) doc.card = snapshot;
      if (kind === "show") {
        if (object(value.episodes)) Object.keys(value.episodes).forEach(function (entry) {
          var saved = record(value.episodes[entry]);
          if (validEpisodeKey(entry) && saved) doc.episodes[entry] = saved;
        });
        if (object(value.serverWatched)) {
          doc.serverWatched = Object.create(null);
          Object.keys(value.serverWatched).forEach(function (entry) {
            if (validEpisodeKey(entry)) doc.serverWatched[entry] = serviceFlag(value.serverWatched[entry]);
          });
          doc.serverUnwatched = Object.keys(doc.serverWatched).filter(function (name) { return !doc.serverWatched[name]; }).length;
          adjust(doc);
        }
      } else {
        var saved = record(value.record);
        if (saved) doc.record = saved;
      }
    }
    return doc;
  }
  function adjust(doc) {
    if (!doc.serverWatched) return;
    var correction = 0;
    Object.keys(doc.serverWatched).forEach(function (key) {
      var local = doc.episodes[key];
      if (local && !following(local)) correction += (local.status === "watched" ? 1 : 0) - (doc.serverWatched[key] ? 1 : 0);
    });
    doc.adjustment = correction;
  }
  function docRecord(doc, info) { return info.kind === "show" ? doc.episodes[info.episode] : doc.record; }
  function putRecord(doc, info, value) {
    if (info.kind === "show") { doc.episodes[info.episode] = value; adjust(doc); }
    else doc.record = value;
  }
  function attachCard(doc, info, item) {
    var snapshot = card(info.kind, item);
    if (snapshot && snapshot[info.kind === "show" ? "sid" : "id"] === info.id) doc.card = snapshot;
  }

  function SoapStore(options) {
    options = options || {};
    var profile = id(options.profileId);
    if (options.profileId !== undefined && profile === null) throw new Error("Invalid profile");
    // Keep the 0.4 keys for the account's original lists. Scope only physical
    // storage keys so quota eviction, enumeration and reset stay in one profile.
    this.namespace = profile && profile !== "0" ? "soap4samsung.profile." + profile + "." : "";
    this.storage = options.storage;
    if (!this.storage) {
      try { this.storage = typeof localStorage !== "undefined" ? localStorage : null; } catch (ignore) {}
    }
    this.now = typeof options.now === "function" ? options.now : Date.now;
    this.onWriteError = typeof options.onWriteError === "function" ? options.onWriteError : function () {};
    this._cache = Object.create(null);
    this._lastStamp = -1;
  }
  SoapStore.card = card;
  SoapStore.prototype._error = function (error) {
    // UI error handlers must not turn a storage failure into a player exception.
    try { this.onWriteError(error); } catch (ignore) {}
  };
  SoapStore.prototype._read = function (key) {
    if (this._cache[key]) return this._cache[key];
    var raw;
    try { raw = this.storage.getItem(this.namespace + key); } catch (ignore) {
      // Never replace a temporarily inaccessible history with an empty document.
      var unavailable = empty(key);
      unavailable.readFailed = true;
      return unavailable;
    }
    var value = null;
    try { value = JSON.parse(raw); } catch (ignoreParse) {}
    this._cache[key] = sanitize(key, value);
    return this._cache[key];
  };
  SoapStore.prototype._keys = function () {
    var keys = [];
    for (var i = 0; i < this.storage.length; i += 1) {
      var key = this.storage.key(i);
      if (!key || key.indexOf(this.namespace) !== 0) continue;
      key = key.slice(this.namespace.length);
      if (ownKey(key)) keys.push(key);
    }
    return keys;
  };
  // A bulk catalog filter can skip storage reads for thousands of untouched titles.
  SoapStore.prototype.knownIds = function (kind) {
    var ids = Object.create(null);
    if (!kindValid(kind)) return ids;
    var prefix = PREFIX + kind + ".";
    try {
      this._keys().forEach(function (key) {
        if (key.indexOf(prefix) === 0) ids[key.slice(prefix.length)] = true;
      });
    } catch (ignore) { return null; }
    return ids;
  };
  SoapStore.prototype._stamp = function () {
    // Keep calls in the same millisecond ordered, even on Chromium's unstable sort.
    this._lastStamp = Math.max(number(this.now()), this._lastStamp + 1);
    return this._lastStamp;
  };

  // Approximate UTF-16 storage cost, including keys. Eviction is durable and may
  // precede a failed write. Only successful setItem calls update the read cache;
  // a failed mutation returns the actual stored record, never an optimistic one.
  SoapStore.prototype._write = function (key, doc) {
    var self = this;
    try {
      if (doc.readFailed) throw new Error("Local storage unavailable");
      var keys = this._keys();
      if (keys.indexOf(key) === -1) keys.push(key);
      var sizes = Object.create(null);
      var total = 0;
      var victims = null;
      keys.forEach(function (entry) {
        var raw = self.storage.getItem(self.namespace + entry);
        sizes[entry] = raw === null ? 0 : 2 * (self.namespace.length + entry.length + raw.length);
        total += sizes[entry];
      });
      var failure = new Error("Local storage budget exceeded");
      while (true) {
        var raw = JSON.stringify(doc);
        var nextSize = 2 * (this.namespace.length + key.length + raw.length);
        if (total - sizes[key] + nextSize <= BUDGET) {
          try {
            this.storage.setItem(this.namespace + key, raw);
            this._cache[key] = doc;
            return true;
          } catch (error) {
            if (!quotaError(error)) throw error;
            failure = error;
          }
        }
        // Routine progress writes do not parse unrelated media documents. Load
        // eviction candidates only after the budget or actual quota is reached.
        if (!victims) {
          victims = [];
          keys.forEach(function (entry) {
            var candidate = entry === key ? doc : self._read(entry);
            function victim(type, name, stamp) { victims.push({key: entry, type: type, name: name, stamp: stamp}); }
            var newest = 0;
            if (candidate.episodes) Object.keys(candidate.episodes).forEach(function (name) {
              var saved = candidate.episodes[name];
              newest = Math.max(newest, saved.updatedAt);
              if (saved.status === "progress") victim("episode", name, saved.updatedAt);
            });
            if (candidate.record) {
              newest = candidate.record.updatedAt;
              if (candidate.record.status === "progress") victim("record", null, newest);
            }
            if (candidate.card) victim("card", null, newest);
            if (entry === PREFIX + "favorites") ["show", "movie"].forEach(function (kind) {
              Object.keys(candidate[kind]).forEach(function (itemId) {
                if (Object.keys(candidate[kind][itemId].card).length > 1) victim(kind, itemId, candidate[kind][itemId].updatedAt);
              });
            });
          });
          victims.sort(function (a, b) {
            return a.stamp - b.stamp || (a.type === "card" ? 0 : 1) - (b.type === "card" ? 0 : 1);
          });
        }
        var victim = victims.shift();
        if (!victim) throw failure;
        var reduced = victim.key === key ? doc : copy(this._read(victim.key));
        if (victim.type === "card") delete reduced.card;
        else if (victim.type === "show" || victim.type === "movie") {
          var minimal = {};
          minimal[victim.type === "show" ? "sid" : "id"] = victim.name;
          reduced[victim.type][victim.name].card = minimal;
        } else {
          var saved = victim.type === "episode" ? reduced.episodes[victim.name] : reduced.record;
          if (saved.unset) {
            saved.status = "unwatched";
            saved.positionMs = 0;
            delete saved.unset;
          } else if (victim.type === "episode") delete reduced.episodes[victim.name];
          else delete reduced.record;
          if (victim.type === "episode") adjust(reduced);
        }
        if (victim.key !== key) {
          var reducedRaw = JSON.stringify(reduced);
          this.storage.setItem(this.namespace + victim.key, reducedRaw);
          this._cache[victim.key] = reduced;
          total -= sizes[victim.key];
          sizes[victim.key] = 2 * (this.namespace.length + victim.key.length + reducedRaw.length);
          total += sizes[victim.key];
        }
      }
    } catch (error) {
      delete this._cache[key];
      this._error(error);
      return false;
    }
  };

  SoapStore.prototype.get = function (media) {
    var info = mediaInfo(media);
    if (!info) return null;
    return copy(docRecord(this._read(info.key), info) || null);
  };
  SoapStore.prototype.saveProgress = function (media, snapshot, item) {
    var info = mediaInfo(media);
    if (!info) return null;
    var doc = copy(this._read(info.key));
    var previous = docRecord(doc, info);
    if (previous && previous.status === "watched") return copy(previous);
    snapshot = object(snapshot) ? snapshot : {};
    var position = milliseconds(snapshot.positionMs);
    var duration = milliseconds(snapshot.durationMs);
    var watched = snapshot.ended === true || (duration > 0 && position / duration >= 0.9 && number(snapshot.playedSinceSeekMs) >= 30000);
    if (duration && position > duration) position = 0;
    // A failed resume seek reports 0 before the first tick; keep the known position.
    if (!watched && position === 0 && previous) return copy(previous);
    var saved = {status: watched ? "watched" : "progress", positionMs: watched ? 0 : position, durationMs: duration, updatedAt: this._stamp()};
    if (!watched && previous && (previous.status === "unwatched" || previous.unset)) saved.unset = true;
    putRecord(doc, info, saved);
    attachCard(doc, info, item);
    this._write(info.key, doc);
    return this.get(media);
  };
  SoapStore.prototype.setWatched = function (media, watched, item) {
    var info = mediaInfo(media);
    if (!info) return null;
    var doc = copy(this._read(info.key));
    var previous = docRecord(doc, info);
    var status = watched === true ? "watched" : "unwatched";
    if (previous && previous.status === status && previous.positionMs === 0) return copy(previous);
    putRecord(doc, info, {status: status, positionMs: 0, durationMs: previous ? previous.durationMs : 0, updatedAt: this._stamp()});
    attachCard(doc, info, item);
    this._write(info.key, doc);
    return this.get(media);
  };
  SoapStore.prototype.setEpisodesWatched = function (sid, episodes, watched, item) {
    var itemId = id(sid);
    if (itemId === null || !Array.isArray(episodes)) return false;
    var key = PREFIX + "show." + itemId;
    var doc = copy(this._read(key));
    var stamp = this._stamp();
    var changed = false;
    var valid = false;
    episodes.forEach(function (episode) {
      var name = episodeKey(episode);
      if (!name) return;
      valid = true;
      var previous = doc.episodes[name];
      var status = watched === true ? "watched" : "unwatched";
      if (previous && previous.status === status && previous.positionMs === 0) return;
      doc.episodes[name] = {status: status, positionMs: 0, durationMs: previous ? previous.durationMs : 0, updatedAt: stamp};
      changed = true;
    });
    if (!changed) return valid;
    adjust(doc);
    attachCard(doc, {kind: "show", id: itemId}, item);
    return this._write(key, doc);
  };
  SoapStore.prototype.effectiveWatched = function (media, watched, known) {
    if (known && (!media || !known[id(media.kind === "episode" ? media.sid : media.id)])) return serviceFlag(watched);
    var saved = this.get(media);
    return saved && !following(saved) ? saved.status === "watched" : serviceFlag(watched);
  };
  SoapStore.prototype.resumeMs = function (media, serverStartFromSec) {
    var saved = this.get(media);
    return saved ? saved.status !== "watched" && saved.positionMs > 60000 ? saved.positionMs - 5000 : 0 : milliseconds(number(serverStartFromSec) * 1000);
  };
  SoapStore.prototype.syncShowEpisodes = function (sid, episodes) {
    var itemId = id(sid);
    if (itemId === null || !Array.isArray(episodes)) return;
    var key = PREFIX + "show." + itemId;
    var previous = this._read(key);
    var flags = Object.create(null);
    episodes.forEach(function (episode) {
      var name = episodeKey(episode);
      if (name) flags[name] = serviceFlag(episode.watched);
    });
    var names = Object.keys(flags);
    if (previous.serverWatched && names.length === Object.keys(previous.serverWatched).length &&
        names.every(function (name) { return previous.serverWatched[name] === flags[name]; })) return;
    var doc = copy(previous);
    doc.serverWatched = flags;
    doc.serverUnwatched = names.filter(function (name) { return !flags[name]; }).length;
    adjust(doc);
    this._write(key, doc);
  };
  SoapStore.prototype.adjustedUnwatched = function (show, known) {
    if (!object(show) || id(show.sid) === null || !numeric(show.unwatched)) return 0;
    var count = number(show.unwatched);
    if (known && !known[id(show.sid)]) return count;
    var doc = this._read(PREFIX + "show." + id(show.sid));
    // The global catalog reports zero for shows outside the service's watch list,
    // including ones watched only on this TV. Use the last episode list in that case.
    if (!count && !number(show.watching) && doc.serverWatched && Object.keys(doc.episodes).length) count = doc.serverUnwatched;
    return Math.max(0, count - (doc.adjustment || 0));
  };
  SoapStore.prototype.isShowWatched = function (show, known) {
    if (!object(show) || id(show.sid) === null || !numeric(show.unwatched) || this.adjustedUnwatched(show, known)) return false;
    if (number(show.watching)) return true;
    if (known && !known[id(show.sid)]) return false;
    var doc = this._read(PREFIX + "show." + id(show.sid));
    return !!doc.serverWatched && Object.keys(doc.serverWatched).some(function (name) {
      return doc.episodes[name] && doc.episodes[name].status === "watched";
    });
  };
  SoapStore.prototype.isFavorite = function (kind, itemId) {
    return kindValid(kind) && id(itemId) !== null && !!this._read(PREFIX + "favorites")[kind][id(itemId)];
  };
  SoapStore.prototype.toggleFavorite = function (kind, item) {
    var snapshot = card(kind, item);
    if (!snapshot) return false;
    var key = PREFIX + "favorites";
    var doc = copy(this._read(key));
    var itemId = snapshot[kind === "show" ? "sid" : "id"];
    if (doc[kind][itemId]) delete doc[kind][itemId];
    else doc[kind][itemId] = {card: snapshot, updatedAt: this._stamp()};
    this._write(key, doc);
    return this.isFavorite(kind, itemId);
  };
  SoapStore.prototype.favorites = function (kind) {
    if (!kindValid(kind)) return [];
    var entries = this._read(PREFIX + "favorites")[kind];
    return Object.keys(entries).sort(function (a, b) { return entries[b].updatedAt - entries[a].updatedAt; }).map(function (key) { return copy(entries[key].card); });
  };
  SoapStore.prototype.refreshCards = function (kind, items) {
    if (!kindValid(kind) || !Array.isArray(items)) return;
    var key = PREFIX + "favorites";
    var previous = this._read(key);
    if (!Object.keys(previous[kind]).length) return;
    var doc = copy(previous);
    var changed = false;
    items.forEach(function (item) {
      var itemId = item && id(item[kind === "show" ? "sid" : "id"]);
      if (!doc[kind][itemId]) return;
      var snapshot = card(kind, item);
      if (!snapshot) return;
      doc[kind][itemId].card = snapshot;
      changed = true;
    });
    if (changed) this._write(key, doc);
  };
  SoapStore.prototype.importFavoritesOnce = function (shows) {
    var metaKey = PREFIX + "meta";
    var meta = copy(this._read(metaKey));
    if (meta.favoritesImported || !Array.isArray(shows)) return false;
    var key = PREFIX + "favorites";
    var doc = copy(this._read(key));
    var stamp = this._stamp();
    shows.forEach(function (show) {
      var snapshot = card("show", show);
      if (snapshot && !doc.show[snapshot.sid]) doc.show[snapshot.sid] = {card: snapshot, updatedAt: stamp};
    });
    if (!this._write(key, doc)) return false;
    meta.favoritesImported = true;
    return this._write(metaKey, meta);
  };
  SoapStore.prototype._continued = function (key) {
    var doc = this._read(key);
    if (!doc.card) return null;
    if (doc.episodes) {
      // The newest activity wins: a finished episode means "go on to the next one".
      var name = latestEpisode(doc, true);
      if (!name) return null;
      var parts = name.split(":");
      return {card: copy(doc.card), media: {kind: "episode", sid: doc.card.sid, season: Number(parts[0]), episode: Number(parts[1])}, record: copy(doc.episodes[name])};
    }
    return doc.record && doc.record.status === "progress" && doc.record.positionMs > 0 ? {card: copy(doc.card), media: {kind: "movie", id: doc.card.id}, record: copy(doc.record)} : null;
  };
  SoapStore.prototype.continueForShow = function (sid) {
    var itemId = id(sid);
    return itemId === null ? null : this._continued(PREFIX + "show." + itemId);
  };
  SoapStore.prototype.continueList = function (kind, limit) {
    if (!kindValid(kind)) return [];
    var self = this;
    var result = [];
    try {
      this._keys().forEach(function (key) {
        if (key.indexOf(PREFIX + kind + ".") !== 0) return;
        var entry = self._continued(key);
        if (entry) result.push(entry);
      });
    } catch (ignore) {}
    result.sort(function (a, b) { return b.record.updatedAt - a.record.updatedAt; });
    return result.slice(0, limit === undefined ? result.length : Math.floor(number(limit)));
  };
  SoapStore.prototype.nextEpisodeLabel = function (sid, known, season) {
    var itemId = id(sid);
    if (itemId === null || (known && !known[itemId])) return null;
    var doc = this._read(PREFIX + "show." + itemId);
    var name = latestEpisode(doc, false, season);
    if (!name) return null;
    var saved = doc.episodes[name];
    var parts = name.split(":");
    return {season: Number(parts[0]), episode: Number(parts[1]), positionMs: saved.positionMs, durationMs: saved.durationMs};
  };
  // Keep optional, per-profile features outside the quota/eviction pool for
  // watch records. A failed write must never remove history to make room.
  var PREFS = PREFIX + "options.";
  SoapStore.prototype.preference = function (key, fallback) {
    try {
      var value = JSON.parse(this.storage.getItem(this.namespace + PREFS + key));
      return value === null || value === undefined ? fallback : value;
    } catch (ignore) { return fallback; }
  };
  SoapStore.prototype.savePreference = function (key, value) {
    try {
      if (value === undefined || value === null) this.storage.removeItem(this.namespace + PREFS + key);
      else this.storage.setItem(this.namespace + PREFS + key, JSON.stringify(value));
      return true;
    } catch (error) { this._error(error); return false; }
  };
  SoapStore.prototype.reset = function () {
    try {
      var self = this;
      for (var i = this.storage.length - 1; i >= 0; i--) {
        var option = this.storage.key(i);
        if (option && option.indexOf(this.namespace + PREFS) === 0) this.storage.removeItem(option);
      }
      this._keys().forEach(function (key) { self.storage.removeItem(self.namespace + key); delete self._cache[key]; });
      this._cache = Object.create(null);
      return true;
    } catch (error) { this._cache = Object.create(null); this._error(error); return false; }
  };

  return SoapStore;
}));

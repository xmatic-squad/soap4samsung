/* Holiday episodes from local favorites. No service or player state. */
(function (root, factory) {
  "use strict";
  var SoapHoliday = factory();
  if (typeof module === "object" && module.exports) module.exports = SoapHoliday;
  else root.SoapHoliday = SoapHoliday;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  function number(value) {
    if (typeof value === "string" && /^\d+$/.test(value.trim())) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : -1;
  }

  function showId(show) {
    return show && typeof show === "object" && !Array.isArray(show) ? number(show.sid) : -1;
  }

  function eachEpisode(sid, pairs, seen, visit) {
    if (sid < 1 || !Array.isArray(pairs)) return;
    pairs.forEach(function (pair) {
      if (!Array.isArray(pair) || pair.length !== 2) return;
      var season = number(pair[0]);
      var episode = number(pair[1]);
      // Soap4me can use either a season or an episode numbered zero for specials.
      if (season < 0 || episode < 0) return;
      var key = sid + ":" + season + ":" + episode;
      if (seen[key]) return;
      seen[key] = true;
      visit(season, episode);
    });
  }

  function matches(favorites, catalog) {
    var result = [];
    if (!Array.isArray(favorites) || !catalog || typeof catalog !== "object" || Array.isArray(catalog)) return result;
    var seen = Object.create(null);
    favorites.forEach(function (show) {
      var sid = showId(show);
      if (sid < 1 || !Object.prototype.hasOwnProperty.call(catalog, sid)) return;
      var episodes = [];
      eachEpisode(sid, catalog[sid], seen, function (season, episode) {
        episodes.push([season, episode]);
      });
      if (!episodes.length) return;
      episodes.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      result.push({show: show, episodes: episodes});
    });
    return result;
  }

  function queue(matches, shuffle) {
    var result = [];
    if (!Array.isArray(matches)) return result;
    var seen = Object.create(null);
    matches.forEach(function (match) {
      if (!match) return;
      eachEpisode(showId(match.show), match.episodes, seen, function (season, episode) {
        result.push({show: match.show, season: season, episode: episode});
      });
    });
    if (shuffle) {
      for (var i = result.length - 1; i > 0; i -= 1) {
        var j = Math.floor(Math.random() * (i + 1));
        var temp = result[i];
        result[i] = result[j];
        result[j] = temp;
      }
    }
    return result;
  }

  function resolve(entry, episodes, chooseRussianFile) {
    if (!entry || !Array.isArray(episodes) || typeof chooseRussianFile !== "function") return null;
    var sid = showId(entry.show);
    var season = number(entry.season);
    var episode = number(entry.episode);
    if (sid < 1 || season < 0 || episode < 0) return null;
    for (var i = 0; i < episodes.length; i += 1) {
      var item = episodes[i];
      if (!item || number(item.season) !== season || number(item.episode) !== episode) continue;
      if (item.sid !== undefined && number(item.sid) !== sid) continue;
      if (!Array.isArray(item.files) || !item.files.length) continue;
      var file = chooseRussianFile(item.files);
      if (file) return {episode: item, file: file};
    }
    return null;
  }

  return {matches: matches, queue: queue, resolve: resolve};
}));

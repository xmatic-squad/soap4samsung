/* Catalog helpers. No dependencies; compatible with Tizen 5.5. */
(function (root, factory) {
  "use strict";
  var SoapCatalog = factory();
  if (typeof module === "object" && module.exports) module.exports = SoapCatalog;
  else root.SoapCatalog = SoapCatalog;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var TITLE_FIELDS = ["title_ru", "title", "title_original", "soap_ru", "soap"];
  var GENRES = {
    action: "Боевик", "action and adventure": "Боевик и приключения", adult: "Для взрослых",
    adventure: "Приключения", animals: "Животные", animation: "Анимация", biography: "Биография",
    car: "Автомобили", children: "Детские", comedy: "Комедия", crime: "Криминал",
    documentary: "Документальные", drama: "Драма", espionage: "Шпионаж", family: "Семейные",
    fantasy: "Фэнтези", food: "Кулинария", history: "История", horror: "Ужасы", legal: "Право",
    medical: "Медицина", music: "Музыка", musical: "Мюзикл", mystery: "Детектив", nature: "Природа",
    reality: "Реалити", romance: "Мелодрама", "science fiction": "Фантастика", "science-fiction": "Фантастика",
    "space western": "Космический вестерн", sport: "Спорт", sports: "Спорт",
    supernatural: "Мистика", thriller: "Триллер", travel: "Путешествия", war: "Военные", western: "Вестерн",
    "sci-fi": "Фантастика", "film-noir": "Нуар", "short": "Короткометражные",
    "action epic": "Эпический боевик", "adventure epic": "Эпические приключения",
    "alien invasion": "Вторжение пришельцев", "animal adventure": "Приключения животных",
    "artificial intelligence": "Искусственный интеллект", "body horror": "Боди-хоррор",
    "buddy comedy": "Комедия о друзьях", "buddy cop": "Напарники-полицейские",
    "car action": "Автомобильный боевик", "coming-of-age": "Взросление", cyberpunk: "Киберпанк",
    "dark comedy": "Чёрная комедия", "dark fantasy": "Тёмное фэнтези",
    "dark romance": "Тёмная романтика", docudrama: "Докудрама",
    "romantic comedy": "Романтическая комедия", superhero: "Супергерои",
    "psychological thriller": "Психологический триллер", "martial arts": "Боевые искусства",
    "time travel": "Путешествия во времени", "space opera": "Космическая опера"
  };
  var RATING_SOURCES = [
    {source: "imdb", label: "IMDb", field: "imdb_rating"},
    {source: "kinopoisk", label: "КП", field: "kinopoisk_rating"},
    {source: "soap", label: "Soap", field: "soap_rating"}
  ];

  function number(value) {
    if (typeof value !== "number" &&
        (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return 0;
    var result = Number(value);
    return isFinite(result) && result > 0 ? result : 0;
  }

  function text(value) { return typeof value === "string" ? value.trim() : ""; }

  function title(show) {
    for (var i = 0; show && i < TITLE_FIELDS.length; i += 1) {
      var value = text(show[TITLE_FIELDS[i]]);
      if (value) return value;
    }
    return "Без названия";
  }

  // Only fields observed in the service catalog are accepted. Zero means absent.
  function rating(show, source) {
    if (!show) return 0;
    for (var i = 0; i < RATING_SOURCES.length; i += 1) {
      if (RATING_SOURCES[i].source === source) {
        var value = number(show[RATING_SOURCES[i].field]);
        return value <= 10 ? value : 0;
      }
    }
    return 0;
  }

  // Labels identify the service; text is the rating formatted for a small badge.
  function ratingBadges(show) {
    var badges = [];
    RATING_SOURCES.forEach(function (entry) {
      var value = rating(show, entry.source);
      if (value) badges.push({source: entry.source, label: entry.label, value: value, text: value.toFixed(1)});
    });
    return badges;
  }

  // Reuse a collator across the thousands of comparisons in a full catalog.
  var collator = typeof Intl !== "undefined" && Intl.Collator ?
    new Intl.Collator("ru", {sensitivity: "base", numeric: true}) : null;
  function compareText(a, b) {
    return collator ? collator.compare(a, b) : a.localeCompare(b, "ru", {sensitivity: "base", numeric: true});
  }

  function compareTitles(a, b) {
    var difference = compareText(title(a), title(b));
    for (var i = 0; !difference && i < TITLE_FIELDS.length; i += 1) {
      difference = compareText(text(a && a[TITLE_FIELDS[i]]), text(b && b[TITLE_FIELDS[i]]));
    }
    if (difference) return difference;
    var idA = a && (a.sid || a.id);
    var idB = b && (b.sid || b.id);
    return compareText(idA === undefined || idA === null ? "" : String(idA), idB === undefined || idB === null ? "" : String(idB));
  }

  function sortValue(show, mode) {
    if (!show) return 0;
    if (mode === "oldest") {
      var year = sortValue(show, "year");
      return year ? 10000 - year : 0;
    }
    if (mode === "year" || mode === "unwatched" || mode === "updated" || mode === "likes") {
      var value = number(show[mode]);
      return Math.floor(value) === value && (mode !== "year" || value <= 9999) ? value : 0;
    }
    return rating(show, mode);
  }

  // Sorting changes neither the cached array nor its objects. Equal items retain
  // their input order even on Chromium 69, whose Array.sort is not always stable.
  function sort(shows, mode) {
    if (!Array.isArray(shows)) return [];
    return shows.map(function (show, index) { return {show: show, index: index, value: sortValue(show, mode)}; }).sort(function (a, b) {
      return b.value - a.value ||
        compareTitles(a.show, b.show) || a.index - b.index;
    }).map(function (entry) { return entry.show; });
  }

  function normalize(value) {
    return text(value).toLowerCase().replace(/ё/g, "е").replace(/['’‘"`«»“”]/g, "")
      .replace(/[\s.,:;!?()\[\]\/‐‑–—-]+/g, " ").trim();
  }

  // Compile the query once per edit, including when generating TV keyboard hints.
  function search(query) {
    var normalized = normalize(query);
    if (!normalized) return function () { return true; };
    var words = normalized.split(" ");
    return function (show) {
      var haystack = normalize(TITLE_FIELDS.map(function (field) { return text(show && show[field]); }).join(" "));
      if (show && (show.interests || show.franchise)) haystack += " " + movieTopics(show).search;
      var year = sortValue(show, "year");
      return words.every(function (word) {
        return haystack.indexOf(word) !== -1 || (!!year && word === String(year));
      });
    };
  }
  function matches(show, query) { return search(query)(show); }

  // Picking a title with its year disambiguates remakes without an API request.
  function suggestions(shows, query) {
    var start = normalize(query);
    if (!start || !Array.isArray(shows)) return [];
    var match = search(query);
    var prefix = [];
    var other = [];
    var seen = Object.create(null);
    for (var i = 0; i < shows.length && prefix.length < 3; i += 1) {
      var show = shows[i];
      if (!match(show)) continue;
      var name = title(show);
      var year = sortValue(show, "year");
      var value = name + (year ? " " + year : "");
      if (seen[value]) continue;
      var group = normalize(name).indexOf(start) === 0 ? prefix : other;
      if (group.length < 3) {
        group.push({label: name + (year ? " · " + year : ""), query: value});
        seen[value] = true;
      }
    }
    return prefix.concat(other).slice(0, 3);
  }

  function inPeriod(show, period) {
    var year = sortValue(show, "year");
    if (year < 1000) return false;
    if (period === "recent") return year >= 2020;
    if (period === "early") return year < 1990;
    return Math.floor(year / 10) * 10 === Number(period);
  }

  function has4K(show) { return !!show && (show["4k"] === true || show["4k"] === "1" || show["4k"] === 1); }
  function releaseStatus(show) {
    if (!show) return "";
    if (show.status === 0 || show.status === "0") return "running";
    return [1, 2, "1", "2"].indexOf(show.status) >= 0 ? "finished" : "";
  }
  function genreLabel(value) {
    var code = text(value).toLowerCase();
    return Object.prototype.hasOwnProperty.call(GENRES, code) ? GENRES[code] : "";
  }
  function topic(value) {
    var label = text(value);
    return label.length <= 160 && !/[<>\x00-\x1f]/.test(label) ? label.replace(/\s+/g, " ") : "";
  }
  // Movie objects belong to an immutable catalog response. Cache the topic
  // index for its lifetime so that each keyboard edit needn't parse every tag.
  var topics = new WeakMap();
  function movieTopics(movie) {
    if (topics.has(movie)) return topics.get(movie);
    var franchise = topic(movie.franchise);
    var words = [franchise];
    var labels = [];
    if (Array.isArray(movie.interests)) movie.interests.forEach(function (item) {
      var name = topic(item && item.name);
      if (!name) return;
      var label = genreLabel(name) || name;
      words.push(name, label);
      if (labels.indexOf(label) < 0) labels.push(label);
    });
    var entry = {genres: labels, franchise: franchise, search: normalize(words.join(" "))};
    topics.set(movie, entry);
    return entry;
  }
  function popular(counts) {
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || compareText(a, b); });
  }
  function genres(shows) {
    var available = Object.create(null);
    var movies = false;
    shows.forEach(function (show) {
      if (show && Array.isArray(show.genres)) show.genres.forEach(function (name) {
        var label = genreLabel(name);
        if (label) available[label] = 1;
      });
      if (show && Array.isArray(show.interests)) {
        movies = true;
        movieTopics(show).genres.forEach(function (label) { available[label] = (available[label] || 0) + 1; });
      }
    });
    return movies ? popular(available) : Object.keys(available).sort(compareText);
  }
  function hasGenre(show, label) {
    if (show && Array.isArray(show.interests) && movieTopics(show).genres.indexOf(label) >= 0) return true;
    return !!show && Array.isArray(show.genres) && show.genres.some(function (name) { return genreLabel(name) === label; });
  }
  function franchises(movies) {
    var counts = Object.create(null);
    movies.forEach(function (movie) {
      var name = movie && movie.franchise && movieTopics(movie).franchise;
      if (name) counts[name] = (counts[name] || 0) + 1;
    });
    return popular(counts);
  }
  function hasFranchise(movie, label) {
    return !!(movie && movie.franchise && label && movieTopics(movie).franchise === label);
  }

  return {title: title, rating: rating, ratingBadges: ratingBadges, sort: sort, inPeriod: inPeriod, has4K: has4K,
    genres: genres, hasGenre: hasGenre, franchises: franchises, hasFranchise: hasFranchise, releaseStatus: releaseStatus,
    matches: matches, search: search, suggestions: suggestions};
}));

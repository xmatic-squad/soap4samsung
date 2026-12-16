"use strict";
var assert = require("node:assert/strict");
var test = require("node:test");
var Catalog = require("../app/catalog.js");

test("ratings accept observed string and numeric fields without guessing aliases", function () {
  assert.equal(Catalog.rating({imdb_rating: " 8.25 "}, "imdb"), 8.25);
  assert.equal(Catalog.rating({kinopoisk_rating: 7.934}, "kinopoisk"), 7.934);
  assert.equal(Catalog.rating({soap_rating: "10"}, "soap"), 10);
  assert.equal(Catalog.rating({rating: 9, imdb: 9}, "imdb"), 0);
  assert.equal(Catalog.rating({soap_rating: 9}, "rating"), 0);
  assert.equal(Catalog.rating({imdb_rating: 9}, "__proto__"), 0);
  assert.equal(Catalog.rating(null, "imdb"), 0);
  [undefined, null, "", " ", 0, "0", -1, "-1", 10.1, "8 points", "8,4", "0x8", "1e0", true, false, [8], {}, Infinity, NaN].forEach(function (value) {
    assert.equal(Catalog.rating({imdb_rating: value}, "imdb"), 0, "Reject malformed or absent rating: " + String(value));
  });
});

test("badges identify each source, round for display, and omit missing values", function () {
  assert.deepEqual(Catalog.ratingBadges({imdb_rating: "8", kinopoisk_rating: 7.934, soap_rating: "9.2"}), [
    {source: "imdb", label: "IMDb", value: 8, text: "8.0"},
    {source: "kinopoisk", label: "КП", value: 7.934, text: "7.9"},
    {source: "soap", label: "Soap", value: 9.2, text: "9.2"}
  ]);
  assert.deepEqual(Catalog.ratingBadges({imdb_rating: 0, kinopoisk_rating: "9.25", soap_rating: null}), [
    {source: "kinopoisk", label: "КП", value: 9.25, text: "9.3"}
  ]);
  assert.deepEqual(Catalog.ratingBadges({}), []);
});

test("each rating sort uses its own unrounded score and puts missing ratings last", function () {
  var shows = [
    {id: 1, title_ru: "Яблоко", imdb_rating: "8.01", kinopoisk_rating: 7, soap_rating: "10"},
    {id: 2, title_ru: "Берег", imdb_rating: 8.04, kinopoisk_rating: "9", soap_rating: 8},
    {id: 3, title_ru: "Апрель", imdb_rating: 0, kinopoisk_rating: null, soap_rating: "bad"}
  ];
  assert.deepEqual(Catalog.sort(shows, "imdb").map(function (item) { return item.id; }), [2, 1, 3]);
  assert.deepEqual(Catalog.sort(shows, "kinopoisk").map(function (item) { return item.id; }), [2, 1, 3]);
  assert.deepEqual(Catalog.sort(shows, "soap").map(function (item) { return item.id; }), [1, 2, 3]);
});

test("sort preserves cached arrays and entries while ordering years, unwatched and titles", function () {
  var shows = Object.freeze([
    Object.freeze({sid: "3", title_ru: "Яблоко", year: "2025", unwatched: "2"}),
    Object.freeze({sid: "2", title_ru: "Берег", year: "2025", unwatched: 10}),
    Object.freeze({sid: "1", title_ru: "Апрель", year: "2024", unwatched: "0"})
  ]);
  var byYear = Catalog.sort(shows, "year");
  assert.notEqual(byYear, shows);
  assert.equal(byYear[0], shows[1]);
  assert.deepEqual(byYear.map(function (item) { return item.sid; }), ["2", "3", "1"]);
  assert.deepEqual(Catalog.sort(shows, "unwatched").map(function (item) { return item.sid; }), ["2", "3", "1"]);
  assert.deepEqual(Catalog.sort(shows, "title").map(function (item) { return item.sid; }), ["1", "2", "3"]);
  assert.deepEqual(Catalog.sort(shows, "unknown"), Catalog.sort(shows, "title"));
  assert.deepEqual(shows.map(function (item) { return item.sid; }), ["3", "2", "1"]);
});

test("year and unwatched sorts ignore invalid numbers instead of ranking them first", function () {
  var shows = [
    {title: "A", year: Infinity, unwatched: -2},
    {title: "B", year: "2025x", unwatched: true},
    {title: "C", year: "2025", unwatched: "2"},
    {title: "D", year: 99999, unwatched: 2.5}
  ];
  assert.deepEqual(Catalog.sort(shows, "year").map(function (item) { return item.title; }), ["C", "A", "B", "D"]);
  assert.deepEqual(Catalog.sort(shows, "unwatched").map(function (item) { return item.title; }), ["C", "A", "B", "D"]);
  assert.deepEqual(Catalog.sort(null, "year"), []);
});

test("title ties use original title and numeric identifiers, then keep input order", function () {
  var shows = [
    {id: "10", title_ru: "Одинаково", title_original: "Alpha"},
    {id: "2", title_ru: "Одинаково", title_original: "Alpha"},
    {id: "1", title_ru: "Одинаково", title_original: "Beta"},
    {title: "Episode 10"},
    {title: "Episode 2"}
  ];
  var sorted = Catalog.sort(shows, "title");
  assert.ok(sorted.indexOf(shows[1]) < sorted.indexOf(shows[0]));
  assert.ok(sorted.indexOf(shows[0]) < sorted.indexOf(shows[2]));
  assert.ok(sorted.indexOf(shows[4]) < sorted.indexOf(shows[3]));
  var identical = Array.from({length: 30}, function (_, index) { return {title: "Equal", ordinal: index}; });
  assert.deepEqual(Catalog.sort(identical, "title"), identical);
});

test("search checks all title aliases with ё, word order and whitespace normalization", function () {
  var show = {title_ru: "Ёлки у моря", title: "Seaside trees", title_original: "Original title", soap_ru: "Другое имя", soap: "Alias name"};
  [" ЕЛКИ  МОРЯ ", "trees seaside", "original", "другое", "alias", "title елки", "", "  "].forEach(function (query) {
    assert.equal(Catalog.matches(show, query), true, query);
  });
  assert.equal(Catalog.matches(show, "моря другое неизвестное"), false);
  assert.equal(Catalog.matches(null, "film"), false);
  assert.equal(Catalog.matches(null, ""), true);
});

test("display title uses the first usable service title", function () {
  assert.equal(Catalog.title({title_ru: "  ", title: "", title_original: "Original"}), "Original");
  assert.equal(Catalog.title({title_ru: "Русское", title: "English"}), "Русское");
  assert.equal(Catalog.title({soap_ru: "Сериал"}), "Сериал");
  assert.equal(Catalog.title(null), "Без названия");
});

test("oldest and latest updates keep missing or malformed data below valid rows", function () {
  var shows = [
    {title: "A", year: 2000, updated: null},
    {title: "B", year: "1998", updated: "1712345678"},
    {title: "C", year: "2020x", updated: 1700000000},
    {title: "D", year: null, updated: 125.5}
  ];
  assert.deepEqual(Catalog.sort(shows, "oldest").map(function (item) { return item.title; }), ["B", "A", "C", "D"]);
  assert.deepEqual(Catalog.sort(shows, "updated").map(function (item) { return item.title; }), ["B", "C", "A", "D"]);
});

test("title and exact release year search ignores quote and hyphen typography", function () {
  var show = {title_ru: "«Чёрный‑белый»", title: "We're here", year: "2020"};
  ["белый черный", "2020 we’re", "черный-белый", "2020"].forEach(function (query) {
    assert.equal(Catalog.matches(show, query), true);
  });
  assert.equal(Catalog.matches(show, "202"), false);
  assert.equal(Catalog.matches(show, "черный 2021"), false);
  assert.equal(Catalog.matches({title: "1+1"}, "1+1"), true);
  assert.equal(Catalog.matches({title: "11"}, "1+1"), false);
});

test("suggestions prefer title prefixes, keep remakes and ignore duplicates", function () {
  var shows = [
    {title: "Зелёный берег"}, {title: "Берег", year: "1980"},
    {title: "Берег", year: 1980}, {title: "Берег", year: 2011},
    {title: "Seashore", title_original: "Берег моря"}
  ];
  assert.deepEqual(Catalog.suggestions(shows, "бер"), [
    {label: "Берег · 1980", query: "Берег 1980"},
    {label: "Берег · 2011", query: "Берег 2011"},
    {label: "Зелёный берег", query: "Зелёный берег"}
  ]);
  assert.deepEqual(Catalog.suggestions(shows, "  "), []);
  assert.deepEqual(Catalog.suggestions(shows, "моря"), [{label: "Seashore", query: "Seashore"}]);
  assert.deepEqual(shows.filter(Catalog.search("Берег 2011")), [shows[3]]);
});

test("movie topics are searchable in either language and ordered by number of matching movies", function () {
  var a = Object.freeze({id: 1, title: "Lemon", year: 2015, interests: [
    {name: "Car Action", url_name: "Car_Action"}, {name: "Car Action"}, {name: "Action"}, {name: "Rainy Cities"}
  ], franchise: "The Yellow Line"});
  var b = {id: 2, interests: [{name: "Action"}, {name: "Coming-of-Age"}], franchise: "The Yellow Line "};
  var c = {id: 3, interests: [null, "<bad>", {name: " "}, {name: "<html>"}, {name: 42}], franchise: "A Journey"};
  var movies = [a, b, c, {}, null, {interests: "Action", franchise: 42}];
  assert.deepEqual(Catalog.genres(movies), ["Боевик", "Автомобильный боевик", "Взросление", "Rainy Cities"]);
  assert.deepEqual(Catalog.franchises(movies), ["The Yellow Line", "A Journey"]);
  assert.equal(Catalog.hasFranchise(b, "The Yellow Line"), true);
  assert.equal(Catalog.hasFranchise(c, "The Yellow Line"), false);
  assert.equal(Catalog.hasGenre(a, "Автомобильный боевик"), true);
  assert.equal(Catalog.hasGenre(b, "Автомобильный боевик"), false);
  assert.equal(Catalog.hasGenre(a, "Rainy Cities"), true);
  ["боевик yellow 2015", "car line", "Lemon автомобильный", "cities", "rainy"].forEach(function (query) {
    assert.equal(Catalog.matches(a, query), true);
  });
  assert.equal(Catalog.matches(a, "car journey"), false);
  assert.equal(Catalog.matches(b, "взросление"), true);
  assert.equal(Catalog.matches(c, "html"), false);
  assert.deepEqual(Catalog.suggestions(movies, "автомобильный"), [{label: "Lemon · 2015", query: "Lemon 2015"}]);
});

test("series release status requires an observed value, popularity uses whole positive likes", function () {
  [0, "0"].forEach(function (status) { assert.equal(Catalog.releaseStatus({status: status}), "running"); });
  [1, 2, "1", "2"].forEach(function (status) { assert.equal(Catalog.releaseStatus({status: status}), "finished"); });
  [null, undefined, "", false, true, "3", "0x0", -1, 1.5].forEach(function (status) {
    assert.equal(Catalog.releaseStatus({status: status}), "");
  });
  var shows = [{title: "A", likes: 25.5}, {title: "B", likes: "11"}, {title: "C", likes: null}, {title: "D", likes: 2}];
  assert.deepEqual(Catalog.sort(shows, "likes").map(function (show) { return show.title; }), ["B", "D", "A", "C"]);
});

test("catalog filters trust the 4k field, numeric years and known genres only", function () {
  [null, {qualities: ["4K"]}, {"4k": "0"}, {"4k": 0}, {"4k": "true"}, {"4k": 2}].forEach(function (show) {
    assert.equal(Catalog.has4K(show), false);
  });
  [true, "1", 1].forEach(function (value) { assert.equal(Catalog.has4K({"4k": value}), true); });
  var shows = [{genres: ["Drama", "science fiction", "Science-fiction", "sports"]}, {genres: ["sport", "unknown", "__proto__", null]}, {genres: "drama"}];
  assert.deepEqual(Catalog.genres(shows), ["Драма", "Спорт", "Фантастика"]);
  assert.equal(Catalog.hasGenre(shows[0], "Фантастика"), true);
  assert.equal(Catalog.hasGenre(shows[2], "Драма"), false);
  assert.equal(Catalog.inPeriod({year: 1989}, "early"), true);
  assert.equal(Catalog.inPeriod({year: 1990}, "early"), false);
  assert.equal(Catalog.inPeriod({year: "2019"}, 2010), true);
  assert.equal(Catalog.inPeriod({year: 2020}, 2010), false);
  assert.equal(Catalog.inPeriod({year: 2020}, "recent"), true);
  [null, "", true, 0, "20x", 1999.8, 99999].forEach(function (year) {
    ["early", 1990, "recent"].forEach(function (period) { assert.equal(Catalog.inPeriod({year: year}, period), false); });
  });
});

"use strict";
var assert = require("node:assert/strict");
var test = require("node:test");
var Holiday = require("../app/holiday.js");
var Api = require("../app/api.js");

function freeze(value) {
  if (value && typeof value === "object") {
    Object.keys(value).forEach(function (key) { freeze(value[key]); });
    Object.freeze(value);
  }
  return value;
}

test("matches only local favorites, retaining show references and favorite order", function () {
  var favorites = freeze([{sid: "009", title: "First"}, {sid: 5}, {sid: "2"}, {sid: 9}, {id: 4}]);
  var catalog = freeze({
    2: [[1, 7]], 4: [[3, 10]], 7: [[2, 1]],
    9: [[10, 1], [2, 11], ["0", "03"], [2, 2], ["02", "02"], [2, 11]]
  });
  var result = Holiday.matches(favorites, catalog);
  assert.deepEqual(result, [
    {show: favorites[0], episodes: [[0, 3], [2, 2], [2, 11], [10, 1]]},
    {show: favorites[2], episodes: [[1, 7]]}
  ]);
  assert.equal(result[0].show, favorites[0]);
  assert.equal(result[1].show, favorites[2]);
  assert.notEqual(result[1].episodes[0], catalog[2][0]);
});

test("incomplete pairs, unsafe numbers, malformed lists and inherited catalog entries are skipped", function () {
  var catalog = Object.create({3: [[1, 2]]});
  catalog[1] = [null, {}, "12", [1], [1, 2, 3], [1, 0], [1, "00"], [0, "4"]];
  [null, undefined, [], {}, true, false, NaN, Infinity, -1, 3.2, 9007199254740992, "", " ", "2.0", "2e1", "0x1"].forEach(function (value) {
    catalog[1].push([value, 1], [1, value]);
  });
  catalog[0] = [[2, 3]];
  catalog[2] = [];
  catalog[4] = "2,3";
  var favorites = [null, {sid: 0}, {sid: "1"}, {sid: 2}, {sid: 3}, {sid: 4}, {sid: [1]}, {sid: "__proto__"}];
  assert.deepEqual(Holiday.matches(favorites, catalog), [{show: favorites[2], episodes: [[0, 4], [1, 0]]}]);
  assert.deepEqual(Holiday.matches(null, catalog), []);
  assert.deepEqual(Holiday.matches(favorites, null), []);
  assert.deepEqual(Holiday.matches(favorites, [null, [[1, 2]]]), []);
});

test("ordered queue keeps the same episode in distinct shows but never repeats a show/season/episode", function () {
  var a = {sid: 3}, b = {sid: "5"};
  var matches = freeze([
    {show: a, episodes: [[0, 2], [1, 2], [1, 2]]},
    {show: b, episodes: [[1, 2], [2, "10"]]},
    {show: {sid: "03"}, episodes: [[1, 2]]},
    null, {}, {show: a, episodes: null}, {show: {}, episodes: [[1, 2]]}
  ]);
  var result = Holiday.queue(matches, false);
  assert.deepEqual(result, [
    {show: a, season: 0, episode: 2}, {show: a, season: 1, episode: 2},
    {show: b, season: 1, episode: 2}, {show: b, season: 2, episode: 10}
  ]);
  assert.equal(result[0].show, a);
  assert.equal(result[3].show, b);
  assert.deepEqual(Holiday.queue(null, true), []);
  assert.deepEqual(Holiday.queue([], false), []);
});

test("shuffle produces all six permutations of three distinct entries once across equal probability choices", function (t) {
  var original = Math.random;
  t.after(function () { Math.random = original; });
  var matches = freeze([{show: {sid: 1}, episodes: [[1, 1], [1, 2], [1, 3], [1, 3]]}]);
  var permutations = [];
  [1 / 6, 1 / 2, 5 / 6].forEach(function (first) {
    [1 / 4, 3 / 4].forEach(function (second) {
      var choices = [first, second];
      Math.random = function () { return choices.shift(); };
      var queue = Holiday.queue(matches, true);
      permutations.push(queue.map(function (entry) { return entry.episode; }).join(""));
    });
  });
  assert.deepEqual(permutations.sort(), ["123", "132", "213", "231", "312", "321"]);
});

test("resolve uses the current API data and the normal Russian quality selector, including watched specials", function () {
  var entry = freeze({show: {sid: "4"}, season: 0, episode: 2});
  var original = {eid: "a", hash: "fixture", translate: 1, quality: 4};
  var russian = {eid: "b", hash: "fixture", translate: 4, quality: 2};
  var best = {eid: "c", hash: "fixture", translate: "4", quality: "4"};
  var current = freeze(Api.normalizeEpisodes({episodes: [
    {season: "0", episode: 2, files: [original]},
    {season: "0", episode: "02", files: [russian, original, best], watched: 1},
    {season: 1, episode: "2", files: [russian]}
  ]}));
  var selected = Holiday.resolve(entry, current, Api.chooseRussianFile);
  assert.equal(selected.episode, current[1]);
  assert.equal(selected.file, best);
  assert.equal(Holiday.resolve(entry, current.slice(2), Api.chooseRussianFile), null);
});

test("resolve refuses unrelated or unavailable episodes and never replaces an absent voice track", function () {
  var entry = {show: {sid: 1}, season: 1, episode: 2};
  var playable = [{eid: "a", hash: "fixture", translate: 4, quality: 4}];
  var unavailable = [null, {}, {season: 1, episode: 2}, {season: 1, episode: 2, files: []},
    {sid: 2, season: 1, episode: 2, files: playable}, {season: 1, episode: 3, files: playable},
    {season: true, episode: 2, files: playable}, {season: 1, episode: "2e0", files: playable},
    {season: 1, episode: 2, files: [{eid: "b", hash: "fixture", translate: 1, quality: 4}]}];
  assert.equal(Holiday.resolve(entry, unavailable, Api.chooseRussianFile), null);
  assert.equal(Holiday.resolve(entry, null, Api.chooseRussianFile), null);
  assert.equal(Holiday.resolve(entry, unavailable, null), null);
  assert.equal(Holiday.resolve(null, unavailable, Api.chooseRussianFile), null);
  assert.equal(Holiday.resolve({show: entry.show, season: 1, episode: -1}, unavailable, Api.chooseRussianFile), null);
});

test("the built-in holiday index has unique valid pairs, including specials and both named sitcoms", function () {
  var context = {window: {}};
  require("node:vm").runInNewContext(require("node:fs").readFileSync(require.resolve("../app/holiday-catalog.js"), "utf8"), context);
  var catalog = context.window.SoapHolidayCatalog;
  var favorites = Object.keys(catalog).map(function (sid) { return {sid: sid}; });
  var matches = Holiday.matches(favorites, catalog);
  assert.equal(matches.length, favorites.length);
  matches.forEach(function (item) {
    var pairs = catalog[item.show.sid];
    assert.ok(pairs.length);
    assert.equal(JSON.stringify(item.episodes), JSON.stringify(pairs));
  });
  assert.ok(catalog[15].some(function (pair) { return pair[0] === 7 && pair[1] === 10; }));
  assert.ok(catalog[70].some(function (pair) { return pair[0] === 4 && pair[1] === 10; }));
  assert.ok(Holiday.queue(matches, false).some(function (item) { return item.episode === 0; }));
});

"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var Channels = require("../app/channels.js");
var Api = require("../app/api.js");
var Catalog = require("../app/catalog.js");
var Store = require("../app/store.js");

function ep(number, translate, runtime) {
  return {season: 1, episode: number, runtime: runtime, files: [
    {eid: number, quality: 4, translate: translate || 4, hash: "test"}
  ]};
}
function fixture(episodes) {
  var results = {requests: [], streams: [], run: {shows: [], data: Channels.read(null), key: "mix"}};
  results.run.shows = Object.keys(episodes).map(function (sid) { return {sid: sid}; });
  results.api = {
    normalizeEpisodes: Api.normalizeEpisodes, chooseRussianFile: Api.chooseRussianFile,
    getEpisodes: function (sid) {
      results.requests.push(sid);
      return Promise.resolve(episodes[sid]);
    },
    getPlayback: function (sid, file) {
      results.streams.push([sid, file.eid]);
      return Promise.resolve({stream: "fixture"});
    }
  };
  results.pick = function (chance, current) {
    return Channels.next(results.run, results.api, current || function () { return true; }, function () { return chance || 0; });
  };
  return results;
}

test("presets use the local favorite card format, runtime bounds, multiple genres and decade boundaries", function () {
  var shows = [
    {sid: 1, year: "1999", episode_runtime: "25", genres: ["drama", "Comedy"]},
    {sid: 2, year: 2000, episode_runtime: 26, genres: ["horror", "comedy"]},
    {sid: 3, year: 2009, episode_runtime: 0, genres: ["family"]},
    {sid: 4, runtime: 20, genres: ["family", "thriller"]},
    {sid: 5, year: "bad", episode_runtime: "unknown"}
  ].map(function (show) { return Store.card("show", show); });
  function ids(key) {
    return Channels.select(key, shows.concat(null, shows[0]), Catalog.hasGenre).map(function (show) { return show.sid; });
  }
  assert.deepEqual(ids("mix"), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(ids("short"), ["1"]);
  assert.deepEqual(ids("comedy"), ["1", "2"]);
  assert.deepEqual(ids("quiet"), ["1", "3"]);
  assert.deepEqual(ids("nostalgia"), ["1", "2", "3"]);
  assert.deepEqual(ids("decade-2000"), ["2", "3"]);
  assert.deepEqual(Channels.decades(shows), [2000, 1990]);
});

test("custom channels persist independent weights, follow local favorites and remove only their own history", function () {
  var data = Channels.read(null);
  var first = {id: "1", name: "  Тест  ", weights: {8: 4, 9: 2, 10: 1}};
  assert.equal(Channels.save(data, first), true);
  first.weights[8] = 1;
  assert.equal(Channels.save(data, {id: "2", name: "Второй", weights: {9: 4}}), true);
  assert.equal(Channels.save(data, {id: "3", name: "Пустой", weights: {}}), false);
  Channels.remember(data, "1", "8:1:2");
  Channels.remember(data, "2", "9:1:4");
  data = Channels.read(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(data.custom[0], {id: "1", name: "Тест", weights: {8: 4, 9: 2, 10: 1}});
  var favorites = [{sid: 7}, {sid: 9}];
  assert.deepEqual(Channels.select("1", favorites, Catalog.hasGenre, data.custom[0]), [favorites[1]]);
  assert.deepEqual(Channels.select("1", [{sid: 7}], Catalog.hasGenre, data.custom[0]), []);
  Channels.save(data, {id: "1", name: "Другой", weights: {7: 1}});
  assert.equal(data.custom.length, 2);
  assert.deepEqual(data.custom[0].weights, {7: 1});
  Channels.remove(data, "1");
  assert.deepEqual(data.custom, [{id: "2", name: "Второй", weights: {9: 4}}]);
  assert.deepEqual(data.recent, {2: ["9:1:4"]});
});

test("malformed preferences and non-channel keys are ignored and recent history stays bounded", function () {
  var data = Channels.read({custom: [null, {}, {id: "__proto__", name: "x"}, {id: "3", name: "A", weights: {3: 0, 4: 2, x: 2}}],
    recent: {mix: [null, "1:2:3", {}, "bad"], 42: ["1:2:3"], constructor: []}});
  assert.deepEqual(data, {custom: [{id: "3", name: "A", weights: {4: 2}}], recent: {mix: ["1:2:3"]}});
  for (var i = 1; i <= 45; i++) Channels.remember(data, "mix", "1:1:" + i);
  Channels.remember(data, "mix", "1:1:40");
  assert.equal(data.recent.mix.length, 30);
  assert.equal(data.recent.mix[29], "1:1:40");
  assert.equal(new Set(data.recent.mix).size, 30);
});

test("weighted draws are per show and never fetch metadata for unneeded titles", async function () {
  var f = fixture({1: [ep(1)], 2: [ep(1), ep(2), ep(3)]});
  f.run.weights = {1: 1, 2: 4};
  assert.equal((await f.pick(0.25)).show.sid, "2");
  f.run.weights[1] = 4;
  assert.equal((await f.pick(0.25)).show.sid, "1");
  assert.deepEqual(f.requests, ["2", "1"]);
  assert.equal(f.streams.length, 2);
});

test("a fresh episode beats any recent episode, then oldest wins even after restarting", async function () {
  var f = fixture({1: [ep(1), ep(2)], 2: [ep(1)]});
  for (var expected of ["1:1:1", "1:1:2", "2:1:1", "1:1:1", "1:1:2"]) {
    var item = await f.pick();
    assert.equal(item.key, expected);
    Channels.remember(f.run.data, "mix", item.key);
    f.run.data = Channels.read(JSON.parse(JSON.stringify(f.run.data)));
  }
  var only = fixture({1: [ep(3)]});
  only.run.data.recent.mix = ["1:1:3"];
  assert.equal((await only.pick()).key, "1:1:3");
});

test("unavailable files, originals and overlong episodes are skipped with finite exhaustion", async function () {
  var f = fixture({1: [ep(1, 1)], 2: [ep(2), ep(2), ep(3, 4, 26)], 3: [ep(4, 4, 25)]});
  f.run.key = "short";
  f.api.getPlayback = function (sid, file) {
    f.streams.push(file.eid);
    return file.eid === 4 ? Promise.resolve({stream: "fixture"}) : Promise.reject({status: 404});
  };
  assert.equal((await f.pick()).key, "3:1:4");
  assert.deepEqual(f.streams, [2, 4]);
  f.run.shows.pop();
  assert.equal(await f.pick(), null);
  assert.deepEqual(f.streams, [2, 4, 2]);
});

test("authentication and transport failures stop further requests and cancellation ignores late results", async function () {
  var f = fixture({1: [ep(1)], 2: [ep(2)]});
  f.api.getPlayback = function () { return Promise.reject({code: "AUTH_REQUIRED"}); };
  await assert.rejects(f.pick(), {code: "AUTH_REQUIRED"});
  assert.deepEqual(f.requests, ["1"]);
  f.api.getEpisodes = function () { return Promise.reject({code: "TIMEOUT"}); };
  await assert.rejects(f.pick(), {code: "TIMEOUT"});
  var active = true;
  f.api.getEpisodes = function () { active = false; return Promise.resolve([ep(1)]); };
  assert.equal(await f.pick(0, function () { return active; }), null);
  assert.deepEqual(f.run.data.recent, {});
});

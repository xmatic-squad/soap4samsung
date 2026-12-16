"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var Rewatch = require("../app/rewatch.js");
var Api = require("../app/api.js");
var Store = require("../app/store.js");

function ep(season, episode, translation) {
  return {season: season, episode: episode, files: [
    {eid: 42, hash: "fixture", translate: translation || 4, quality: 4}
  ]};
}
function fixture() {
  var episodes = [ep(2, 1), ep(1, 10), ep("01", 2), ep(1, 1), ep(1, 2), ep(1, 3, 1), ep(0, 9)];
  var files = Rewatch.available(episodes, Api.chooseRussianFile);
  var data = Rewatch.read({}, Store.card);
  var show = Store.card("show", {sid: 5, title: "Тест"});
  var season = Rewatch.create(data, show, "1", files, 100);
  var whole = Rewatch.create(data, show, null, files, 100);
  return {data: data, files: files, whole: whole, season: season};
}
function reload(data) {
  return Rewatch.read(JSON.parse(JSON.stringify(data)), Store.card);
}
function completed(data) {
  return data.items.filter(function (cycle) { return !Rewatch.next(cycle); }).length;
}

test("cycle creation snapshots distinct playable episodes in numeric order without file metadata", function () {
  var f = fixture();
  assert.deepEqual(f.season.list, ["1:1", "1:2", "1:10"]);
  assert.deepEqual(f.whole.list, ["0:9", "1:1", "1:2", "1:10", "2:1"]);
  assert.notEqual(f.season.id, f.whole.id);
  assert.equal(Rewatch.create(f.data, f.whole.show, 7, f.files, 100), null);
  assert.equal(Rewatch.create(f.data, f.whole.show, 0, f.files, 101).list.length, 1);
  assert.doesNotMatch(JSON.stringify(f.data), /hash|eid|files|fixture/);
});

test("parallel cycles have independent positions, ordering, resume offset and profile storage", function () {
  var f = fixture();
  Rewatch.save(f.whole, "1:1", {positionMs: 120000, durationMs: 500000}, 210);
  Rewatch.save(f.season, "1:1", {positionMs: 60000, durationMs: 500000}, 220);
  Rewatch.save(f.season, "1:2", {positionMs: 65000, durationMs: 500000}, 230);
  var data = reload(f.data);
  assert.equal(Rewatch.resume(data.items[0], "1:1"), 0);
  assert.equal(Rewatch.resume(data.items[0], "1:2"), 60000);
  assert.equal(Rewatch.resume(data.items[1], "1:1"), 115000);
  assert.deepEqual(Rewatch.cards(data), [
    {id: f.season.id, show: f.season.show, season: 1, episode: 2, positionMs: 65000, updatedAt: 230, done: 0, total: 3},
    {id: f.whole.id, show: f.whole.show, season: 1, episode: 1, positionMs: 120000, updatedAt: 210, done: 0, total: 5}
  ]);
  assert.deepEqual(Rewatch.cards(Rewatch.read(null, Store.card)), []);
});

test("finishing the last numbered episode never completes a cycle with unseen earlier episodes", function () {
  var f = fixture();
  assert.equal(Rewatch.save(f.season, "1:10", {ended: true}, 500), true);
  assert.equal(Rewatch.next(f.season), "1:1");
  assert.equal(Rewatch.save(f.season, "1:10", {ended: true}, 501), false);
  assert.equal(completed(f.data), 0);
  Rewatch.save(f.season, "1:1", {ended: true}, 550);
  Rewatch.save(f.season, "1:2", {ended: true}, 600);
  assert.equal(Rewatch.next(f.season), null);
  assert.equal(completed(f.data), 1);
  assert.equal(Rewatch.save(f.season, "1:2", {positionMs: 70000}, 601), false);
  var data = reload(f.data);
  assert.equal(completed(data), 1);
  assert.equal(data.items.length, 2, "Completed cycles remain accessible");
  assert.equal(Rewatch.cards(data).length, 1);
  assert.equal(Rewatch.done(data.items[0]), 3);
  assert.equal(Rewatch.done(data.items[1]), 0);
});

test("a missing episode remains unfinished and a later release stays outside the frozen cycle", function () {
  var f = fixture();
  var changed = Rewatch.available([ep(1, 2), ep(1, 10), ep(1, 11)], Api.chooseRussianFile);
  assert.equal(Rewatch.next(f.season, changed), "1:2");
  Rewatch.save(f.season, "1:2", {ended: true}, 400);
  Rewatch.save(f.season, "1:10", {ended: true}, 500);
  assert.equal(Rewatch.save(f.season, "1:11", {ended: true}, 600), false);
  assert.equal(Rewatch.next(f.season, changed), null);
  assert.equal(Rewatch.next(f.season), "1:1");
  assert.equal(Rewatch.next(f.season, f.files), "1:1");
  assert.equal(completed(f.data), 0);
});

test("automatic completion follows the normal watch threshold and rejects bogus positions", function () {
  var cycle = fixture().season;
  assert.equal(Rewatch.save(cycle, "1:1", {positionMs: 90000, durationMs: 100000, playedSinceSeekMs: 29999}, 500), true);
  assert.equal(Rewatch.save(cycle, "1:1", {positionMs: 0}, 550), false);
  assert.equal(Rewatch.save(cycle, "1:1", {positionMs: 200000, durationMs: 100000, playedSinceSeekMs: 40000}, 600), false);
  assert.equal(Rewatch.resume(cycle, "1:1"), 85000);
  assert.equal(Rewatch.done(cycle), 0);
  assert.equal(Rewatch.save(cycle, "1:1", {positionMs: 90000, durationMs: 100000, playedSinceSeekMs: 30000}, 700), true);
  assert.equal(Rewatch.done(cycle), 1);
  assert.equal(Rewatch.resume(cycle, "1:1"), 0);
});

test("bad profile data cannot shorten a cycle into a finished one or leak unknown properties", function () {
  var cycle = fixture().season;
  cycle.progress = {"1:1": true, "1:2": -12, "1:10": "watched", "2:1": true};
  cycle.cursor = "2:1";
  var items = [null, {}, {id: 20, list: [null]}, {id: 4, list: [], show: cycle.show}, cycle, cycle,
    Object.assign({}, cycle, {id: "20", list: ["1:1", "bad"]}),
    Object.assign({}, cycle, {id: "21", list: ["1:1", "1:1"]}),
    Object.assign({}, cycle, {id: "22", list: ["2:1"]})];
  var data = reload({items: items});
  assert.equal(data.items.length, 1);
  assert.equal(completed(data), 0);
  assert.deepEqual(data.items[0].progress, {"1:1": true});
  assert.equal(Rewatch.next(data.items[0]), "1:2");
});

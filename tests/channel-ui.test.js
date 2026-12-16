"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var ui = require("./ui-harness.js");
var Rewatch = require("../app/rewatch.js");
var Store = require("../app/store.js");

function enter(h, button) {
  if (button) button.focus();
  h.key(13);
  h.release(13);
}
function action(h, prefix) {
  var items = h.document.querySelectorAll(".channel-sheet button");
  var item = items.find(function (b) { return b.textContent.indexOf(prefix) === 0; });
  assert.ok(item, "Expected " + prefix + " among " + items.map(function (b) { return b.textContent; }).join(", "));
  return item;
}
async function channels(options) {
  var h = ui.harness(Object.assign({random: function () { return 0; }}, options));
  if (h.requests[0].kind === "family") {
    h.requests[0].resolve({active: {id: "0", name: "Без профиля"}});
    await h.settle();
  }
  ui.lastRequest(h, "my").resolve([
    {sid: 1, title: "Alpha", year: "1998", genres: ["comedy"], episode_runtime: "22"},
    {sid: 2, title: "Beta", year: 2000, genres: ["drama"], episode_runtime: 41}
  ]);
  await h.settle();
  h.element("nav-channels").click();
  return h;
}
async function stream(h, number) {
  await h.settle();
  var request = ui.lastRequest(h, "play");
  assert.equal(request.args.file.eid, number);
  request.resolve({stream: "https://video.invalid/fixture", start_from: 123});
  await h.settle();
}
function cycles(h) {
  return Rewatch.read(h.store().preference("cycles", {}), Store.card);
}

test("custom channel editor handles keyboard, repeated OK, cancellation and confirmed deletion", async function () {
  var h = await channels();
  enter(h, h.byFocus("channel-new"));
  enter(h, action(h, "Название"));
  assert.equal(h.element("search-keyboard").hidden, false);
  var keys = h.element("keyboard-keys").querySelectorAll("button");
  enter(h, keys.find(function (key) { return key.textContent === "Очистить"; }));
  h.key(65, {key: "A"});
  enter(h, keys.find(function (key) { return key.classList.contains("primary-button"); }));
  assert.equal(h.element("search-keyboard").hidden, true);
  assert.equal(action(h, "Название").textContent, "Название · A");
  h.key(40);
  var selected = h.document.activeElement;
  assert.equal(selected.className, "channel-choice");
  h.key(13);
  h.key(13);
  h.release(13);
  assert.equal(selected.getAttribute("aria-pressed"), "true");
  assert.equal(selected.children[1].textContent, "Обычно");
  enter(h);
  assert.equal(selected.children[1].textContent, "Чаще");
  enter(h, action(h, "Сохранить"));
  var custom = h.store().preference("channels", {}).custom[0];
  assert.equal(custom.name, "A");
  assert.deepEqual(Object.values(custom.weights), [4]);
  enter(h, h.byFocus("channel-" + custom.id));
  enter(h, action(h, "Изменить"));
  h.key(40);
  enter(h);
  ui.pressBack(h);
  assert.deepEqual(Object.values(h.store().preference("channels", {}).custom[0].weights), [4]);
  var remove = action(h, "Удалить канал");
  enter(h, remove);
  assert.equal(h.store().preference("channels", {}).custom.length, 1);
  enter(h);
  assert.equal(h.store().preference("channels", {}).custom.length, 0);
  assert.equal(h.store().favorites("show").length, 2);
  assert.equal(h.document.activeElement, h.byFocus("channel-new"));
});

test("channel Down skips exactly one episode, with no ordinary viewing records or position writes", async function () {
  var h = await channels({saved: {"soap4samsung.send-position": "0"}});
  enter(h, h.byFocus("channel-short"));
  await h.settle();
  assert.equal(String(ui.lastRequest(h, "episodes").args), "1");
  ui.lastRequest(h, "episodes").resolve(ui.episodes(2));
  await stream(h, 1);
  assert.equal(h.player.starts[0].start_from, 0);
  h.player.checkpoint.positionMs = 121000;
  h.player.options.onProgress(h.player.snapshot());
  h.key(40);
  await h.settle();
  ui.lastRequest(h, "episodes").resolve(ui.episodes(2));
  await stream(h, 2);
  h.key(40);
  h.release(40);
  assert.equal(h.player.active, true);
  ui.pressBack(h);
  assert.equal(h.player.active, false);
  assert.equal(h.document.activeElement, h.byFocus("channel-short"));
  assert.equal(h.store().get(ui.media(1)), null);
  assert.equal(h.store().get(ui.media(2)), null);
  assert.equal(h.requests.some(function (r) { return r.kind === "position"; }), false);
  assert.equal(h.store().preference("channels", {}).recent.short.length, 2);
});

test("sleep channel can end with the current episode and ignores a pending request after Back", async function () {
  var h = await channels();
  enter(h, h.byFocus("channel-quiet"));
  enter(h, action(h, "В конце серии"));
  await h.settle();
  ui.lastRequest(h, "episodes").resolve(ui.episodes(2));
  await stream(h, 1);
  h.player.stop(true, undefined, "ended");
  await h.settle();
  assert.equal(h.player.active, false);
  assert.equal(h.document.activeElement, h.byFocus("channel-quiet"));
  enter(h, h.byFocus("channel-nostalgia"));
  enter(h, action(h, "1990-е"));
  await h.settle();
  var pending = ui.lastRequest(h, "episodes");
  assert.equal(String(pending.args), "1");
  ui.pressBack(h);
  pending.resolve(ui.episodes(2));
  await h.settle();
  assert.equal(h.player.starts.length, 1);
  assert.equal(h.element("busy-overlay").hidden, true);
});

test("cycle playback maintains independent progress, resumes from history and archives a single completion", async function () {
  var saved = ui.localData(function (store) { store.setWatched(ui.media(1), true, ui.SHOWS[0]); });
  saved["soap4samsung.send-position"] = "0";
  var h = ui.harness({saved: saved});
  ui.lastRequest(h, "family").resolve({active: {id: "0", name: "Без профиля"}});
  await h.settle();
  ui.lastRequest(h, "my").resolve(ui.SHOWS);
  await h.settle();
  h.byFocus("show-1").click();
  ui.lastRequest(h, "episodes").resolve(ui.episodes(2));
  await h.settle();
  enter(h, h.byFocus("show-more"));
  enter(h, h.element("cycles-new"));
  enter(h, action(h, "Сезон 1"));
  assert.equal(cycles(h).items.length, 0);
  await stream(h, 1);
  assert.equal(h.player.starts[0].start_from, 0);
  h.player.checkpoint.positionMs = 91000;
  ui.pressBack(h);
  assert.equal(Rewatch.cards(cycles(h))[0].positionMs, 91000);
  assert.equal(h.store().get(ui.media(1)).status, "watched");
  assert.equal(h.document.activeElement, h.byFocus("show-more"));
  enter(h, h.byFocus("show-more"));
  enter(h, h.element("cycles-list"));
  enter(h, action(h, "Beta"));
  enter(h, action(h, "Продолжить"));
  await stream(h, 1);
  assert.equal(h.player.starts[1].start_from, 86);
  h.player.stop(true, undefined, "ended");
  await stream(h, 2);
  assert.equal(h.player.starts[2].start_from, 0);
  h.player.stop(true, undefined, "ended");
  await h.settle();
  var data = cycles(h);
  assert.equal(data.items.length, 1);
  assert.equal(Rewatch.done(data.items[0]), 2);
  assert.equal(Rewatch.cards(data).length, 0);
  assert.equal(h.store().get(ui.media(2)), null);
  assert.equal(h.requests.some(function (request) { return request.kind === "position"; }), false);
  h.element("nav-channels").click();
  enter(h, h.byFocus("channel-cycles"));
  enter(h, action(h, "Beta"));
  assert.ok(action(h, "S1E1"));
});

test("unavailable streams and failed preference writes never start an untracked cycle", async function () {
  for (var writeError of [false, true]) {
    var h = ui.harness({writeError: writeError, saved: ui.localData(function (store) { store.importFavoritesOnce(ui.SHOWS); })});
    await ui.openDetail(h);
    enter(h, h.byFocus("show-more"));
    enter(h, h.element("cycles-new"));
    enter(h, action(h, "Весь сериал"));
    await h.settle();
    var req = ui.lastRequest(h, "play");
    if (writeError) req.resolve({stream: "https://video.invalid/fixture"});
    else req.reject({code: "API_ERROR"});
    await h.settle();
    assert.equal(h.player.starts.length, 0);
    assert.equal(cycles(h).items.length, 0);
  }
});

test("the Home resume card restores a whole-show cycle without opening ordinary history or adding new releases", async function () {
  var h = ui.harness();
  await ui.openDetail(h, ui.episodes(1).concat(ui.episodes(1, 2)));
  enter(h, h.byFocus("show-more"));
  enter(h, h.element("cycles-new"));
  enter(h, action(h, "Весь сериал"));
  await stream(h, 1);
  h.player.checkpoint.positionMs = 82000;
  ui.pressBack(h);
  var id = cycles(h).items[0].id;
  var second = ui.harness({saved: h.saved});
  second.requests[0].resolve(ui.SHOWS);
  await second.settle();
  second.element("nav-home").click();
  await second.settle();
  var key = "home-resume-c" + id;
  enter(second, second.byFocus(key));
  await second.settle();
  var newer = ui.episodes(2).concat(ui.episodes(1, 2));
  newer[2].files[0].eid = 3;
  ui.lastRequest(second, "episodes").resolve(newer);
  await stream(second, 1);
  assert.equal(second.player.starts[0].start_from, 77);
  second.player.stop(true, undefined, "ended");
  await stream(second, 3);
  ui.pressBack(second);
  assert.equal(second.document.activeElement, second.byFocus(key));
  assert.equal(cycles(second).items[0].list.length, 2);
  assert.equal(second.store().continueList("show").length, 0);
});

test("a sleep deadline survives channel advances and cancels pending metadata before the next episode", async function () {
  var h = await channels();
  enter(h, h.byFocus("channel-quiet"));
  enter(h, action(h, "15 мин"));
  await h.settle();
  ui.lastRequest(h, "episodes").resolve(ui.episodes(2));
  await stream(h, 1);
  h.advance(14 * 60000);
  h.player.stop(true, undefined, "ended");
  await h.settle();
  var pending = ui.lastRequest(h, "episodes");
  h.advance(60000);
  pending.resolve(ui.episodes(2));
  await h.settle();
  assert.equal(h.player.active, false);
  assert.equal(h.player.starts.length, 1);
  assert.equal(h.element("busy-overlay").hidden, true);
  assert.equal(h.document.activeElement, h.byFocus("channel-quiet"));
});

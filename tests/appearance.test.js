"use strict";

var assert = require("node:assert/strict");
var test = require("node:test");
var {harness, longPress, lastRequest, SHOWS, pressBack, episodes, localData, media} = require("./ui-harness.js");
var Store = require("../app/store.js");
function rows(count) {
  return Array.from({length: count}, function (_, i) {
    return {sid: i + 1, title: "Test " + String(i + 1).padStart(3, '0'), episode_runtime: '22'};
  });
}
function cards(h) { return h.element("content").querySelectorAll(".show-grid .show-card"); }
function resize(h, target, columns) {
  longPress(h, target);
  var opts = h.element("sort-menu").querySelectorAll("button");
  opts[opts.length - 1].click();
  h.byFocus("context-" + (columns - 5)).click();
}

test("resizing a catalog keeps the selected item, its page and short-page navigation without refetch", async function () {
  var h = harness();
  h.element("nav-all").click();
  assert.equal(h.element("content").querySelectorAll(".catalog-skeleton").length, 21);
  lastRequest(h, "all").resolve(rows(23)); await h.settle();
  assert.equal(cards(h).length, 21);
  resize(h, h.byFocus("show-19"), 5);
  assert.equal(cards(h).length, 10);
  assert.equal(h.document.activeElement, h.byFocus("show-19"));
  h.key(40);
  assert.equal(h.document.activeElement, h.byFocus("show-23"));
  h.advance(300); h.key(38);
  assert.equal(h.document.activeElement, h.byFocus("show-18"));
  resize(h, h.byFocus("show-18"), 6);
  assert.equal(cards(h).length, 11);
  assert.equal(h.document.activeElement, h.byFocus("show-18"));
  resize(h, h.byFocus("show-18"), 7);
  assert.equal(cards(h).length, 21);
  assert.equal(h.document.activeElement, h.byFocus("show-18"));
  assert.equal(h.requests.length, 2);
});

test("continue row and grid paginate without gaps for each density", function () {
  [5, 6, 7].forEach(function (columns) {
    var h = harness({saved: localData(function (s) {
      var shows = rows(33);
      s.importFavoritesOnce(shows);
      s.savePreference("columns", columns);
      s.saveProgress(media(1), {positionMs: 200000, durationMs: 840000}, shows[0]);
    })});
    var list = cards(h);
    assert.equal(list.length, columns === 5 ? 5 : columns === 6 ? 12 : 14);
    var all = [];
    while (true) {
      list = cards(h);
      all.push.apply(all, list.map(function (item) { return item.getAttribute("data-focus"); }));
      list[list.length - 1].focus(); h.advance(300); h.key(40);
      if (cards(h)[0] === list[0]) break;
    }
    assert.equal(new Set(all).size, 33);
    assert.equal(all.length, 33);
    assert.equal(h.store().favorites("show")[0].episode_runtime, 22);
  });
});

test("holding Back goes home once, blur cancels it and a short press still returns to the tab", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.key(10009); h.emit("blur", {}); h.advance(700); h.release(10009);
  assert.equal(h.element("section-title").textContent, "Избранное");
  pressBack(h);
  assert.equal(h.document.activeElement, h.element("nav-my"));
  h.byFocus("show-1").focus();
  h.key(10009); h.key(10009); h.advance(700); h.key(10009); h.release(10009);
  assert.equal(h.element("section-title").textContent, "Главная");
  assert.equal(h.exits(), 0);
  assert.equal(h.requests.filter(function (r) { return r.kind === "/episodes/new/my/"; }).length, 1);
});

test("Play opens a series only once and ignores a late listing after Back", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.byFocus("show-1").focus(); h.key(415); h.key(415); h.release(415);
  var req = lastRequest(h, "episodes");
  pressBack(h);
  req.resolve(episodes(2)); await h.settle();
  assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 0);
  h.byFocus("show-1").focus(); h.key(10252); h.release(10252);
  lastRequest(h, "episodes").resolve(episodes(2)); await h.settle();
  assert.equal(lastRequest(h, "play").args.file.eid, 1);
});

test("appearance, personal library and history settings are isolated and reset only for their owner", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  var other = new Store({profileId: 7, storage: h.storage});
  other.savePreference("night", true);
  other.savePreference("cycles", {items: [1]});
  h.element("nav-settings").click();
  h.byFocus("settings-display").click();
  h.byFocus("context-1").click();
  h.byFocus("context-2").click();
  h.byFocus("context-3").click();
  h.byFocus("context-4").click();
  h.byFocus("context-2").click();
  pressBack(h);
  assert.equal(h.element("profile-avatar").className, "avatar avatar-2");
  assert.equal(h.store().preference("motion", true), false);
  assert.equal(h.document.body.classList.contains("night"), true);
  assert.equal(h.document.body.classList.contains("winter"), true);
  h.byFocus("settings-autoplay").click();
  assert.equal(h.store().preference("autoplay", true), false);
  h.store().savePreference("folders", {names: ["Test"]});
  h.byFocus("settings-reset").click(); h.byFocus("settings-reset").click();
  assert.equal(h.document.body.classList.contains("night"), false);
  assert.equal(h.element("profile-avatar").className, "avatar avatar-guest");
  assert.equal(h.store().preference("folders", null), null);
  assert.equal(h.store().preference("autoplay", true), true);
  assert.equal(other.preference("night", false), true);
  assert.deepEqual(other.preference("cycles", {}).items, [1]);
  assert.ok(h.saved["soap4samsung.token"]);
});

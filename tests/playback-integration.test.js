"use strict";
var assert = require("node:assert/strict");
var test = require("node:test");
var {harness, episodes, openDetail, startEpisode, pressBack, lastRequest, localData, media} = require("./ui-harness.js");

function press(h, code) { h.key(code); h.release(code); }

test("choosing a different episode in the player saves the previous one and resumes the target", async function () {
  var saved = localData(function (store) {
    store.saveProgress(media(18, 2), {positionMs: 89000, durationMs: 240000});
  });
  var h = harness({saved: saved});
  await openDetail(h, episodes(3).concat(episodes(20, 2)));
  h.byFocus("season-1").click();
  await startEpisode(h, 1);
  h.player.checkpoint.positionMs = 41000;
  press(h, 40);
  assert.equal(h.document.activeElement, h.byFocus("pb-episode-1-1"));
  press(h, 39);
  for (var i = 1; i < 18; i++) press(h, 40);
  assert.equal(h.document.activeElement, h.byFocus("pb-episode-2-18"));
  press(h, 13);
  h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.equal(h.store().get(media(1)).positionMs, 41000);
  assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 2);
  var req = lastRequest(h, "play");
  assert.equal(req.args.file.eid, 18);
  req.resolve({stream: "https://example.invalid/fixture", start_from: 99});
  await h.settle();
  assert.equal(h.player.starts.length, 2);
  assert.equal(h.player.starts[1].start_from, 84);
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("episode-2-18"));
});

test("episode end persists before the countdown, whose cancellation restores the details screen", async function () {
  var h = harness();
  await openDetail(h);
  await startEpisode(h, 1);
  h.player.stop(true, undefined, "ended");
  assert.equal(h.store().get(media(1)).status, "watched");
  assert.equal(h.document.activeElement, h.byFocus("pb-next-watch"));
  h.advance(3000);
  pressBack(h);
  h.advance(10000);
  assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 1);
  assert.equal(h.document.activeElement, h.byFocus("episode-1-1"));
});

test("sleep until end persists completion without automatically requesting the next stream", async function () {
  var h = harness();
  await openDetail(h);
  await startEpisode(h, 1);
  h.key(10252); h.advance(700); h.release(10252);
  h.byFocus("pb-sleep-end").click();
  h.player.stop(true, undefined, "ended");
  assert.equal(h.store().get(media(1)).status, "watched");
  assert.equal(h.byFocus("pb-next-watch"), undefined);
  h.advance(10000);
  assert.equal(h.player.starts.length, 1);
  assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 1);
});

test("a network interruption retries from 40 seconds without the usual 60-second threshold", async function () {
  var h = harness();
  await openDetail(h);
  await startEpisode(h, 1);
  h.player.checkpoint.positionMs = 40000;
  h.player.stop(true, "connection", "network");
  assert.equal(h.store().get(media(1)).positionMs, 40000);
  h.advance(3000);
  var req = lastRequest(h, "play");
  assert.equal(req.args.file.eid, 1);
  req.resolve({stream: "https://example.invalid/recovered"});
  await h.settle();
  assert.equal(h.player.starts[1].start_from, 40);
  h.player.checkpoint.positionMs = 48000;
  h.player.stop(true, "connection", "network");
  pressBack(h);
  h.advance(5000);
  assert.equal(h.player.starts.length, 2);
  assert.equal(h.store().get(media(1)).positionMs, 48000);
  assert.equal(h.document.activeElement, h.byFocus("episode-1-1"));
});

test("leaving via Home while waiting for recovery invalidates the response and clears the sleep timer", async function () {
  var h = harness();
  await openDetail(h);
  await startEpisode(h, 1);
  h.key(10252); h.advance(601); h.release(10252);
  h.byFocus("pb-sleep-15").click();
  h.player.stop(true, "connection", "network");
  h.advance(3000);
  var req = lastRequest(h, "play");
  h.document.hidden = true;
  h.emit("visibilitychange");
  h.document.hidden = false;
  req.resolve({stream: "https://example.invalid/late"});
  await h.settle();
  assert.equal(h.player.active, false);
  assert.equal(h.element("app-shell").hidden, false);
  await startEpisode(h, 2);
  h.advance(900000);
  assert.equal(h.player.active, true);
  assert.equal(h.player.starts.length, 2);
});

test("Info in mock settings opens the local diagnostics without a service request", async function () {
  var h = harness({mock: true});
  h.element("nav-settings").click();
  var opener = h.byFocus("settings-info");
  opener.focus();
  press(h, 13);
  assert.equal(h.byFocus("pb-probe"), undefined);
  assert.equal(h.document.activeElement, h.byFocus("pb-history"));
  press(h, 13);
  assert.equal(h.document.activeElement, h.byFocus("pb-history-info"));
  pressBack(h);
  pressBack(h);
  assert.equal(h.document.activeElement, opener);
  assert.equal(h.requests.length, 1);
});

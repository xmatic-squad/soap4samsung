"use strict";
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var assert = require("node:assert/strict");
var test = require("node:test");
var Api = require("../app/api.js");

function harness() {
  var now = 10000;
  var tasks = [];
  var ids = {};
  var document = {hidden: false};
  function element(tag, style, text) {
    var content = text || "";
    var item = {
      style: {}, className: style, children: [],
      appendChild: function (child) { this.children.push(child); return child; },
      setAttribute: function (key, value) { this[key] = value; },
      addEventListener: function (event, fn) { this[event] = fn; },
      contains: function (child) {
        return this === child || this.children.some(function (el) { return el.contains(child); });
      },
      querySelector: function () { return null; },
      classList: {toggle: function () {}}
    };
    Object.defineProperty(item, "textContent", {
      get: function () { return content + this.children.map(function (el) { return el.textContent; }).join(" "); },
      set: function (v) { content = v; this.children = []; }
    });
    return item;
  }
  document.body = element("body");
  document.activeElement = document.body;
  var h = {starts: [], files: [], chosen: [], requests: [], saved: {}, stops: [], notices: [], history: [], seeks: [], profile: "0"};
  function request(type, args) {
    return new Promise(function (resolve, reject) { h.requests.push({type: type, args: args, resolve: resolve, reject: reject}); });
  }
  function Time(value) { return new Date(value); }
  Time.now = function () { return now; };
  var context = {
    Date: Time, document: document,
    setTimeout: function (fn, delay) {
      var task = {fn: fn, due: now + delay, live: true};
      tasks.push(task);
      return task;
    },
    clearTimeout: function (item) { if (item) item.live = false; },
    SoapNetwork: {measure: function (servers, progress) {
      h.progress = progress;
      return {promise: request("cdn"), cancel: function () { h.cancelled = true; }};
    }}
  };
  context.window = context;
  ["diagnostics.js", "playback.js"].forEach(function (name) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../app", name), "utf8"), context, {filename: name});
  });
  var player = h.player = {
    active: false, ready: false, duration: 1800000, currentTime: 0, paused: false, options: {},
    snapshot: function () { return this.active ? {positionMs: this.currentTime, durationMs: this.duration} : null; },
    start: function (playback) {
      h.starts.push(playback);
      this.active = this.ready = true;
      this.paused = !!playback.paused;
      this.currentTime = (playback.start_from || 0) * 1000;
    },
    stop: function (notify, message, reason) {
      var point = this.snapshot();
      this.active = this.ready = false;
      this.wasPaused = this.paused;
      if (notify) this.options.onStop(message, reason, point);
    },
    setPaused: function (paused) { this.paused = paused; },
    handleKey: function () { this.setPaused(!this.paused); },
    metrics: function () { return {resolution: "1920×804", bitrate: 0, bandwidth: 18000000, stalls: 1, startupMs: 1200, waitMs: 5200}; },
    seek: function (amount) { h.seeks.push(amount); this.seekTarget = this.currentTime + amount; }
  };
  var ui = h.ui = {
    api: {
      getToken: function () { return "fixture"; }, chooseRussianFile: Api.chooseRussianFile,
      getPlayback: function (sid, file) { return request("series", [sid, file]); },
      getMoviePlayback: function (mid, profile, level) { return request("film", [mid, profile, level]); },
      checkAuth: function () { return request("api"); },
      checkWebsite: function () { return request("site"); }
    },
    auth: function (error) { h.auth = error.code; },
    profile: function () { return h.profile; },
    save: function (point) { h.history.push(point); },
    focus: function (item) { document.activeElement = item; },
    toast: function (msg) { h.notices.push(msg); },
    pref: function (key, fallback) { return key in h.saved ? h.saved[key] : fallback; },
    putPref: function (key, value) { h.saved[key] = JSON.parse(JSON.stringify(value)); return true; },
    episodeTitle: function (ep) { return ep.title; }, watched: function (ep) { return !!ep.watched; },
    player: player, node: element, el: function (id) { return ids[id] || (ids[id] = element("div")); },
    button: function (label, style, click, key) {
      var button = element("button", style, label);
      button.key = key;
      button.click = click;
      return button;
    },
    changedFile: function (file) { h.files.push(file); },
    chooseEpisode: function (ep, file, first) { h.chosen.push({ep: ep, file: file, first: first}); },
    cancelPending: function () { h.cancelled = true; }
  };
  var diagnostics = h.diagnostics = ui.diagnostics = new context.SoapDiagnostics(ui);
  var ctrl = h.ctrl = new context.SoapPlayback(ui);
  var panel = h.panel = document.body.children[0];
  h.hint = document.body.children[1];
  h.key = function (code, repeat) { return ctrl.key(code, {repeat: !!repeat}); };
  h.press = function (code) { var result = h.key(code); ctrl.up(code); return result; };
  h.focus = function () { return document.activeElement.key; };
  h.click = function (key) {
    var list = panel.children[0].children.find(function (item) { return item.className === "pb-list"; });
    var row = list.children.find(function (item) { return item.key === "pb-" + key; });
    assert.ok(row, "Missing action " + key + " in " + panel.textContent);
    row.click();
  };
  h.tick = function (ms) {
    var finish = now + ms;
    while (true) {
      var live = tasks.filter(function (task) { return task.live && task.due <= finish; }).sort(function (a,b) { return a.due - b.due; });
      if (!live.length) break;
      var task = live[0];
      tasks = tasks.filter(function (item) { return item.live && task !== item; });
      now = task.due;
      task.fn();
    }
    now = finish;
  };
  h.time = function (ms) { player.currentTime = ms; player.options.onTime(ms); };
  h.episodes = [];
  [1,2].forEach(function (season) {
    for (var n = 1; n <= 31; n++) h.episodes.push({season: season, episode: n, watched: n === 5, title: "Выпуск " + n,
      files: n === 4 ? [] : [4,3,1].map(function (q) {
        return {eid: season * 1000 + n * 10 + q, translate: 4, quality: q, hash: "test"};
      })});
  });
  h.start = function (mode) {
    var ep = h.episodes[4];
    var ctx = mode === "film" ? {movie: {id: 20}} :
      {show: {sid: 15}, episode: ep, file: ep.files[0], queue: mode === "queue", episodes: h.episodes};
    ctrl.start({stream: "https://example.invalid", quality: 4, qualities: [4,3]}, "Проверка", ctx);
  };
  player.options.onStop = function (message, reason, snapshot) {
    if (ctrl.stopped(message, reason, snapshot)) return;
    h.stops.push({reason: ctrl.blockNext(reason) ? "sleep" : reason, snapshot: snapshot});
    if (reason !== "ended") ctrl.reset();
  };
  return h;
}

test("all sleep intervals span episode starts and can be changed or cancelled", function () {
  [15,30,45,60].forEach(function (min) {
    var h = harness();
    h.ctrl.setSleep(min);
    h.start("queue");
    h.tick(60000);
    h.start("queue");
    h.time(40000);
    h.tick((min - 1) * 60000 - 1);
    assert.equal(h.stops.length, 0);
    h.tick(1);
    assert.equal(h.stops.length, 1);
    assert.equal(h.stops[0].reason, "sleep");
    assert.equal(h.stops[0].snapshot.positionMs, 40000);
    h.start();
    h.ctrl.setSleep(15);
    h.ctrl.setSleep(0);
    h.tick(900000);
    assert.equal(h.stops.length, 1);
  });
});

test("end-of-episode timer blocks all queue advances, is absent from movies, and resets on leaving", function () {
  var h = harness();
  h.start("queue");
  assert.equal(h.press(40), false);
  h.press(38);
  h.click("sleep");
  h.click("sleep-end");
  h.player.stop(true, "", "ended");
  assert.equal(h.stops[0].reason, "sleep");
  h.ctrl.reset();
  assert.equal(h.ctrl.blockNext("ended"), false);
  h.start("film");
  h.press(40);
  assert.doesNotMatch(h.panel.textContent, /Сезон|Пропуски/);
  h.click("sleep");
  assert.doesNotMatch(h.panel.textContent, /конца серии/);
});

test("holding Play/Pause enters the timer once, short press toggles exactly once and blur cancels", function () {
  var h = harness();
  h.start();
  h.key(10252);
  h.tick(599);
  assert.equal(h.player.paused, false);
  h.ctrl.up(10252);
  assert.equal(h.player.paused, true);
  h.key(10252);
  h.key(10252, true);
  h.tick(600);
  h.ctrl.up(10252);
  assert.match(h.panel.textContent, /Таймер сна/);
  assert.equal(h.player.paused, true);
  h.press(27);
  h.key(10252);
  h.ctrl.blur();
  h.tick(1000);
  h.ctrl.up(10252);
  assert.equal(h.panel.hidden, true);
  assert.equal(h.player.paused, true);
});

test("up-next starts once by OK or deadline, respects Back, reset and profile preference", function () {
  ["ok","elapsed","back","reset","off"].forEach(function (how) {
    var h = harness();
    var calls = 0;
    h.saved.autoplay = how !== "off";
    assert.equal(h.ctrl.next(h.episodes[7], function () { calls++; }), how !== "off");
    if (how === "ok") { h.press(13); h.press(13); }
    if (how === "back") h.press(10009);
    if (how === "reset") h.ctrl.reset();
    h.tick(9000);
    assert.equal(calls, how === "ok" || how === "elapsed" ? 1 : 0);
  });
});

test("timer cancels pending next episode and an outstanding stream request", function () {
  [1, 5].forEach(function (seconds) {
    var h = harness();
    h.ctrl.setSleep(15);
    h.tick(900000 - seconds * 1000);
    if (seconds === 5) h.ctrl.next(h.episodes[1], function () { assert.fail("should not advance"); });
    h.tick(10000);
    assert.equal(h.cancelled, true);
    assert.equal(h.panel.hidden, true);
  });
});

test("episode panel navigates long seasons, blocks missing tracks, and restores pause on Back", function () {
  var h = harness();
  h.start();
  h.press(40);
  assert.equal(h.focus(), "pb-episode-1-5");
  assert.equal(h.player.paused, true);
  assert.match(h.panel.textContent, /✓/);
  h.press(38);
  h.press(13);
  assert.equal(h.chosen.length, 0);
  assert.equal(h.focus(), "pb-episode-1-4");
  h.press(39);
  for (var i = 1; i < 31; i++) h.press(40);
  assert.equal(h.focus(), "pb-episode-2-31");
  h.press(27);
  assert.equal(h.player.paused, false);
  assert.deepEqual(h.seeks, []);
  h.player.paused = true;
  h.press(40);
  h.press(27);
  assert.equal(h.player.paused, true);
  h.press(40);
  h.press(40);
  h.press(13);
  h.press(40);
  h.key(13);
  h.key(13, true);
  assert.equal(h.chosen.length, 1);
  assert.equal(h.chosen[0].ep.episode, 6);
  assert.equal(h.chosen[0].first, true);
});

test("quality switching does not use a resume threshold or lose pause, profile, file ID or queue isolation", async function () {
  for (var mode of ["film", "episode", "queue"]) {
    var h = harness();
    h.start(mode);
    h.player.paused = true;
    h.time(40000);
    h.press(38);
    h.click("quality");
    h.click("quality-3");
    var job = h.requests[0];
    if (mode === "film") assert.deepEqual(job.args, [20, "0", 3]);
    else assert.equal(job.args[1].quality, 3);
    job.resolve({quality: 3, qualities: [4,3], stream: "https://example.invalid"});
    await Promise.resolve();
    assert.equal(h.starts.length, 2);
    assert.equal(h.starts[1].start_from, 40);
    assert.equal(h.starts[1].paused, true);
    assert.equal(h.files.length, mode === "episode" ? 1 : 0);
  }
});

test("stall suggestion requires consent, uses the next lower track and does not repeat after refusal", function () {
  var h = harness();
  h.start();
  h.player.options.onStall(1);
  assert.equal(h.panel.hidden, true);
  h.player.options.onStall(2);
  assert.match(h.panel.textContent, /Full HD/);
  assert.equal(h.requests.length, 0);
  h.press(27);
  h.player.options.onStall(3);
  assert.equal(h.panel.hidden, true);
  assert.equal(h.requests.length, 0);
});

test("one automatic recovery per video preserves checkpoints and suggests a lower quality after a repeat", async function () {
  var h = harness();
  h.start();
  h.time(40000);
  h.player.stop(true, "", "network");
  h.tick(2999);
  assert.equal(h.requests.length, 0);
  h.tick(1);
  assert.equal(h.requests[0].args[1].quality, 4);
  h.requests[0].resolve({stream: "https://example.invalid"});
  await Promise.resolve();
  assert.equal(h.starts[1].start_from, 40);
  h.time(41000);
  h.player.stop(true, "", "network");
  h.tick(8000);
  assert.equal(h.requests.length, 1);
  h.click("lower");
  assert.equal(h.requests[1].args[1].quality, 3);
  h.requests[1].resolve({stream: "https://example.invalid"});
  await Promise.resolve();
  assert.equal(h.starts[2].start_from, 41);
  assert.equal(h.stops.length, 0);
});

test("Back can cancel before and during network recovery, and a late response cannot reopen the player", async function () {
  for (var mode of ["immediate","pending","home","changed-profile","auth"]) {
    var h = harness();
    h.start("film");
    h.player.stop(true, "", "network");
    if (mode !== "immediate") h.tick(3000);
    if (mode === "changed-profile") h.profile = "2";
    else if (mode === "home") h.ctrl.reset();
    else if (mode !== "auth") h.press(10009);
    h.tick(5000);
    if (mode === "immediate") assert.equal(h.requests.length, 0);
    else {
      if (mode === "auth") h.requests[0].reject({code: "SITE_AUTH_REQUIRED"});
      else h.requests[0].resolve({stream: "https://example.invalid"});
      await Promise.resolve();
    }
    if (mode === "auth") assert.equal(h.auth, "SITE_AUTH_REQUIRED");
    assert.equal(h.starts.length, 1);
    assert.equal(h.history.length, 1);
  }
});

test("season intervals are saved separately, reject overlap, and offer an explicit bounded skip", function () {
  var h = harness();
  h.start();
  h.time(0);
  h.press(38);
  h.click("intervals");
  h.click("interval-0");
  h.press(40);
  h.press(39);
  h.click("save");
  assert.deepEqual(h.saved["skip-15-1"], [[0,31],null]);
  h.time(1000);
  assert.equal(h.hint.hidden, false);
  h.press(13);
  h.press(13);
  assert.deepEqual(h.seeks, [30000]);
  h.player.seekTarget = null;
  h.time(31000);
  assert.equal(h.hint.hidden, true);
  h.time(1000);
  h.press(38);
  h.click("intervals");
  h.click("interval-1");
  h.click("save");
  assert.equal(h.saved["skip-15-1"][1], null);
  assert.match(h.notices.at(-1), /пересекаются/);
  h.press(27);
  h.click("interval-0");
  h.click("delete");
  assert.deepEqual(h.saved["skip-15-1"], [null,null]);
  h.saved["skip-15-1"] = [[0,31], [40,60]];
  h.start();
  h.player.duration = 20000;
  h.time(1);
  assert.equal(h.hint.hidden, true);
  h.player.duration = 0;
  h.time(1);
  assert.equal(h.hint.hidden, true);
});

test("diagnostics checks run independently, keep ten sanitized measurements and can be cleared locally", async function () {
  var h = harness();
  h.ctrl.info();
  assert.equal(h.requests.length, 0);
  h.click("probe");
  h.progress(1, 21);
  assert.match(h.panel.textContent, /D1 · 2 из 3 · 21 %/);
  assert.match(h.panel.textContent, /Отменить/);
  h.requests[0].reject({code: "AUTH_REQUIRED"});
  h.requests[1].reject({code: "TIMEOUT"});
  var sample = [
    {server: "cdn-d1", mbps: 10, metric: "do-not-store", stream: "private-playback-url"},
    {server: "cdn-fi2", mbps: 0},
    {server: "cdn-r6", mbps: 8}
  ];
  h.requests[2].resolve(sample);
  await Promise.resolve();
  assert.match(h.panel.textContent, /Нужен вход/);
  assert.match(h.panel.textContent, /Время ожидания/);
  assert.match(h.panel.textContent, /2 из 3/);
  h.press(27);
  for (var i = 0; i < 11; i++) {
    h.tick(100);
    h.diagnostics.probe(function () {});
    h.requests.at(-3).resolve({});
    h.requests.at(-2).resolve({});
    h.requests.at(-1).resolve(sample);
    await Promise.resolve();
  }
  assert.equal(h.diagnostics.history().length, 10);
  assert.doesNotMatch(JSON.stringify(h.saved), /private|do-not-store/);
  h.diagnostics.media("https://cdn-d1.soap4youand.me/path");
  h.start("film");
  h.press(38);
  assert.match(h.panel.textContent, /снизить качество/);
  assert.match(h.panel.textContent, /1920×804/);
  assert.match(h.panel.textContent, /Битрейт видео Нет данных/);
  assert.match(h.panel.textContent, /Заявлено в HLS/);
  h.tick(900000);
  h.ctrl.info();
  assert.doesNotMatch(h.panel.textContent, /снизить качество/);
  assert.equal(h.diagnostics.clearHistory(), true);
  assert.equal(h.diagnostics.history().length, 0);
});

test("cancelling a pending quality switch ignores a late master and restores the current stream", async function () {
  var h = harness();
  h.start("film");
  h.time(178000);
  h.press(38);
  h.click("quality");
  h.click("quality-3");
  assert.equal(h.player.paused, true);
  h.press(27);
  assert.equal(h.player.paused, false);
  h.requests[0].resolve({stream: "https://example.invalid/late", quality: 3, qualities: [4,3]});
  await Promise.resolve();
  assert.equal(h.starts.length, 1);
  assert.equal(h.player.currentTime, 178000);
  assert.equal(h.stops.length, 0);
});

test("rejecting an unavailable track keeps the old video and its paused state", async function () {
  var h = harness();
  h.start("film");
  h.player.paused = true;
  h.time(128000);
  h.press(40);
  h.click("quality");
  h.click("quality-3");
  h.requests[0].reject({code: "NO_COMPATIBLE_VIDEO"});
  await Promise.resolve();
  h.click("stay");
  assert.equal(h.player.paused, true);
  assert.equal(h.player.currentTime, 128000);
  assert.equal(h.starts.length, 1);
});

test("Info repaints stall durations in place and releases its timer on dismissal", function () {
  var h = harness();
  h.start();
  h.press(38);
  var calls = 0;
  h.player.metrics = function () {
    calls++;
    return {resolution: "1920×804", bitrate: 0, bandwidth: 18000000, stalls: 3, startupMs: 1200, waitMs: 12300};
  };
  h.tick(1000);
  assert.match(h.panel.textContent, /12,3 с/);
  h.press(27);
  h.tick(5000);
  assert.equal(calls, 1);
});

test("history is scoped to the current profile and aborting a probe discards late network results", async function () {
  var h = harness();
  h.ctrl.info();
  h.click("probe");
  h.press(10009);
  assert.equal(h.cancelled, true);
  h.requests[0].resolve({});
  h.requests[1].resolve({});
  h.requests[2].resolve([{server: "cdn-r6", mbps: 20}]);
  await Promise.resolve();
  assert.equal(h.diagnostics.history().length, 0);
  assert.doesNotMatch(h.panel.textContent, /из 1 доступны/);
  h.saved["speed-history"] = [{time: 9000, rows: [{server: "cdn-r6", mbps: 18}]}];
  assert.equal(h.diagnostics.speedFor("R6"), 18);
  h.saved = {};
  assert.equal(h.diagnostics.speedFor("R6"), 0);
});

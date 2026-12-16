"use strict";
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var test = require("node:test");
var vm = require("node:vm");

// Run the real application entry point and its modal controllers. This small
// DOM models focus, native Enter clicks, event bubbling and detached elements;
// layout and firmware behavior remain part of the browser/TV smoke checks.
function harness(options) {
  options = options || {};
  var ids = {};
  var requests = [];
  var saved = Object.assign({"soap4samsung.token": "synthetic-session"}, options.saved);
  var timeline = [];
  var timers = [];
  var now = 10000;
  var player;
  var document = {activeElement: null, hidden: false};
  var listeners = {};
  var exits = 0;
  function emit(name, event) { (listeners[name] || []).forEach(function (fn) { fn(event); }); }
  function descendants(item) {
    return item.children.reduce(function (all, child) { return all.concat(child, descendants(child)); }, []);
  }
  function matches(item, selector) {
    if (selector.indexOf(":not(:disabled)") !== -1 && item.disabled) return false;
    selector = selector.replace(":not(:disabled)", "");
    if (selector === "[data-focus]") return item.getAttribute("data-focus") !== null;
    if (selector.charAt(0) === "#") return item.id === selector.slice(1);
    if (selector.charAt(0) === ".") return selector.slice(1).split(".").every(function (name) { return item.classList.contains(name); });
    return item.tagName.toLowerCase() === selector;
  }
  function query(item, selectors) {
    return descendants(item).filter(function (child) {
      return selectors.split(",").some(function (selector) {
        var parts = selector.trim().split(/\s+/);
        if (!matches(child, parts.pop())) return false;
        var ancestor = child.parentNode;
        while (parts.length && ancestor) {
          if (matches(ancestor, parts[parts.length - 1])) parts.pop();
          ancestor = ancestor.parentNode;
        }
        return !parts.length;
      });
    });
  }
  function element(tag) {
    var attributes = {};
    var events = {};
    var text = "";
    var item = {tagName: tag.toUpperCase(), children: [], parentNode: null, id: "", className: "", style: {}, hidden: false, disabled: false, value: "", scrollWidth: 500};
    function setClass(name, enabled) {
      var names = item.className.split(/\s+/).filter(function (value) { return value && value !== name; });
      if (enabled) names.push(name);
      item.className = names.join(" ");
    }
    item.classList = {
      toggle: setClass,
      add: function (name) { setClass(name, true); },
      remove: function (name) { setClass(name, false); },
      contains: function (name) { return item.className.split(/\s+/).indexOf(name) !== -1; }
    };
    item.appendChild = function (child) {
      if (child.tagName === "FRAGMENT") { child.children.slice().forEach(item.appendChild); child.children = []; return child; }
      child.parentNode = item; item.children.push(child); return child;
    };
    item.contains = function (child) { return child === item || descendants(item).indexOf(child) !== -1; };
    item.removeChild = function (child) {
      if (child.contains(document.activeElement)) document.activeElement = document.body;
      item.children.splice(item.children.indexOf(child), 1);
      child.parentNode = null;
    };
    item.setAttribute = function (name, value) {
      attributes[name] = String(value);
      if (name === "id") { item.id = String(value); ids[item.id] = item; }
      if (name === "class") item.className = String(value);
      if (name === "hidden") item.hidden = true;
    };
    item.getAttribute = function (name) { return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null; };
    item.removeAttribute = function (name) { delete attributes[name]; };
    item.addEventListener = function (name, fn) { (events[name] || (events[name] = [])).push(fn); };
    item.submitForm = function () { (events.submit || []).forEach(function (fn) { fn({preventDefault: function () {}}); }); };
    item.focus = function () { if (item.getBoundingClientRect().width && !item.disabled)  { document.activeElement = item; emit("focusin", {target: item}); } };
    item.blur = function () { document.activeElement = document.body; };
    item.click = function () {
      if (item.disabled) return;
      var event = {target: item, detail: 0, preventDefault: function () {}};
      (events.click || []).forEach(function (fn) { fn(event); });
      emit("click", event);
    };
    item.querySelectorAll = function (selector) { return query(item, selector); };
    item.querySelector = function (selector) { return query(item, selector)[0] || null; };
    item.scrollIntoView = function () {};
    item.getBoundingClientRect = function () {
      for (var ancestor = item; ancestor; ancestor = ancestor.parentNode) {
        if (ancestor.hidden) return {width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0};
      }
      return {width: 100, height: 40, top: 100, bottom: 140, left: 100, right: 200};
    };
    Object.defineProperty(item, "firstChild", {get: function () { return item.children[0] || null; }});
    Object.defineProperty(item, "textContent", {
      get: function () { return text + item.children.map(function (child) { return child.textContent; }).join(""); },
      set: function (value) { while (item.firstChild) item.removeChild(item.firstChild); text = String(value); }
    });
    if (tag === "template") {
      item.content = {textContent: ""};
      Object.defineProperty(item, "innerHTML", {set: function (value) { item.content.textContent = value.replace(/<[^>]*>/g, ""); }});
    }
    return item;
  }
  var root = element("root");
  var stack = [root];
  var html = fs.readFileSync(path.join(__dirname, "../app/index.html"), "utf8");
  html.replace(/<(\/?)([a-z][\w-]*)([^>]*)>/gi, function (_, closing, tag, attributes) {
    if (closing) { stack.pop(); return ""; }
    var item = element(tag);
    attributes.replace(/([\w-]+)(?:="([^"]*)")?/g, function (_, name, value) { item.setAttribute(name, value || ""); return ""; });
    stack[stack.length - 1].appendChild(item);
    if (tag === "body") document.body = item;
    if (tag === "html") document.documentElement = item;
    if (!/^(meta|link|input|img|br|hr)$/.test(tag)) stack.push(item);
    return "";
  });
  document.activeElement = document.body;
  document.getElementById = function (id) { assert.ok(ids[id], "Real index contains " + id); return ids[id]; };
  document.createElement = element;
  document.createDocumentFragment = function () { return element("fragment"); };
  document.querySelectorAll = function (selector) { return query(root, selector); };
  document.addEventListener = function (name, fn) { (listeners[name] || (listeners[name] = [])).push(fn); };
  function request(kind, args) {
    return new Promise(function (resolve, reject) { requests.push({kind: kind, args: args, resolve: resolve, reject: reject}); });
  }
  function Api(options) { this.token = options.token; }
  Api.prototype.getToken = function () { return this.token; };
  Api.prototype.setToken = function (token) { this.token = token; };
  Api.prototype.getMyShows = function () { return request("my"); };
  Api.prototype.getAllShows = function () { return request("all"); };
  Api.prototype.getMovies = function () { return request("movies"); };
  Api.prototype.getEpisodes = function (sid) { return request("episodes", sid); };
  Api.prototype.normalizeEpisodes = function (episodes) { return episodes; };
  Api.prototype.chooseRussianFile = function (files) { return (files || []).filter(function (file) { return file.translate === 4; })[0]; };
  Api.prototype.getPlayback = function (sid, file) { return request("play", {sid: sid, file: file}); };
  Api.prototype.getMoviePlayback = function (mid, profileId) { return request("movie-play", {mid: mid, profile: profileId}); };
  Api.prototype.getSpeedTest = function (id) { return request("speed-plan", id); };
  Api.prototype.getProfiles = function () { return request("family"); };
  Api.prototype.getMovieCollection = function (name, profile, page) { return request("collection", {name: name, profile: profile, page: page}); };
  Api.prototype.selectProfile = function (fid) { return request("select", fid); };
  Api.prototype.savePosition = function (eid, seconds) { return request("position", {eid: eid, seconds: seconds}); };
  Api.prototype.renewWebsite = function () { return request("renew"); };
  Api.prototype.login = function () { this.token = "new-synthetic-session"; return request("login"); };
  function Player(options) { this.active = false; this.options = options; this.starts = []; this.checkpoint = null; player = this; }
  Player.prototype.snapshot = function () { return this.active ? this.checkpoint : null; };
  Player.prototype.stop = function (notify, message, reason) {
    var snapshot = this.snapshot();
    if (snapshot) snapshot = Object.assign({}, snapshot, {ended: reason === "ended"});
    this.active = false;
    timeline.push({type: "stop"});
    if (notify) this.options.onStop(message, reason, snapshot);
  };
  Player.prototype.start = function (playback, title) {
    timeline.push({type: "start", playback: playback});
    this.starts.push(playback);
    this.active = true;
    this.checkpoint = {positionMs: 0, durationMs: 1200000, playedSinceSeekMs: 0};
    this.options.onStart();
  };
  Player.prototype.handleKey = function (code) {
    if (!this.active) return false;
    if (code === 10009 || code === 27) this.stop(true);
    return true;
  };
  Player.prototype.handleKeyUp = function () {};
  Player.prototype.resetHold = function () {};
  var context = {
    SoapHolidayCatalog: options.holiday || {},
    SoapNetwork: {measure: function (servers, progress) {
      progress(0, 0);
      var result = request("measure", servers);
      return {promise: result, cancel: function () { timeline.push({type: "cancel-measure"}); }};
    }},
    document: document, SOAP_CONFIG: {version: "test", mock: options.mock}, SoapApi: Api, SoapPlayer: Player,
    innerHeight: 1080, scrollBy: function () {}, addEventListener: document.addEventListener,
    setTimeout: function (fn, delay) { var timer = {fn: fn, delay: delay, at: now + delay, active: true}; timers.push(timer); return timer; },
    clearTimeout: function (timer) { if (timer) timer.active = false; }, Date: {now: function () { return now; }},
    localStorage: {getItem: function (key) { return saved[key] || null; }, setItem: function (key, value) { if (options.writeError) throw new Error("Storage unavailable"); saved[key] = value; timeline.push({type: "write", key: key, value: value}); }, removeItem: function (key) { delete saved[key]; }},
    tizen: {application: {getCurrentApplication: function () { return {exit: function () { exits++; }}; }}}
  };
  Object.defineProperty(context.localStorage, "length", {get: function () { return Object.keys(saved).length; }});
  context.localStorage.key = function (index) { return Object.keys(saved)[index]; };
  if (options.random) context.Math = Object.assign(Object.create(Math), {random: options.random});
  context.window = context;
  ["catalog.js", "store.js", "keyboard.js", "diagnostics.js", "holiday.js", "main.js"].forEach(function (file) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../app/" + file), "utf8"), context, {filename: file});
  });
  return {
    element: document.getElementById, document: document, requests: requests, saved: saved,
    toastCount: function () { return timers.filter(function (timer) { return timer.delay === 5500; }).length; },
    player: player, timeline: timeline, emit: emit,
    storage: context.localStorage,
    store: function () { return new context.SoapStore({storage: context.localStorage}); },
    advance: function (ms) {
      now += ms;
      timers.slice().forEach(function (timer) { if (timer.active && timer.at <= now) { timer.active = false; timer.fn(); } });
    },
    exits: function () { return exits; },
    key: function (code, properties) {
      var target = document.activeElement;
      var event = Object.assign({keyCode: code, prevented: false, preventDefault: function () { this.prevented = true; }}, properties);
      emit("keydown", event);
      if (!event.prevented && code === 13 && target.tagName === "BUTTON") target.click();
      return event;
    },
    release: function (code) { emit("keyup", {keyCode: code, preventDefault: function () {}}); },
    settle: function () { return new Promise(function (resolve) { setImmediate(resolve); }); },
    byFocus: function (key) { return query(root, "[data-focus]").find(function (item) { return item.getAttribute("data-focus") === key; }); }
  };
}

var SHOWS = [
  {sid: 1, title: "Beta", year: 2020, unwatched: 2, imdb_rating: 8},
  {sid: 2, title: "Alpha", year: 2024, unwatched: 1, imdb_rating: 9}
];

test("search focus is inert and one held OK cannot open, type, or apply twice", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS);
  await h.settle();
  h.element("search").focus();
  assert.equal(h.element("search-keyboard").hidden, true);
  h.key(13);
  h.key(13);
  h.key(13, {repeat: true});
  assert.equal(h.element("keyboard-query").textContent, "Введите название");
  h.release(13);
  h.key(65, {key: "Alpha".charAt(0)});
  h.element("keyboard-keys").querySelectorAll("button").find(function (button) { return button.textContent === "Найти"; }).focus();
  h.key(13);
  h.key(13);
  h.key(13, {repeat: true});
  assert.equal(h.element("search-keyboard").hidden, true);
  assert.equal(h.element("search").textContent, "A");
  assert.equal(h.document.activeElement, h.element("search"));
  assert.equal(h.requests.length, 1, "Applying a query filters the loaded catalog without a GET");
});

test("sorting stays local, saves the selected order and consumes held OK across menu close", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS);
  await h.settle();
  assert.equal(h.element("content").querySelector("button").getAttribute("data-focus"), "show-1");
  h.element("sort-my").focus();
  h.key(13);
  h.key(13);
  assert.equal(h.element("sort-menu").hidden, false);
  h.release(13);
  h.key(40);
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "sort-option-title");
  h.key(13);
  h.key(13);
  h.key(13, {repeat: true});
  assert.equal(h.element("sort-menu").hidden, true);
  assert.equal(h.document.activeElement, h.element("sort-my"));
  assert.equal(h.saved["soap4samsung.my-sort"], "title");
  assert.equal(h.element("content").querySelector("button").getAttribute("data-focus"), "show-2");
  assert.equal(h.requests.length, 1);
});

test("live suggestions follow pending data, support remote selection and never apply a cancelled draft", async function () {
  var h = harness();
  h.element("search").click();
  h.key(65, {key: "A"});
  var initial = h.document.activeElement;
  assert.equal(h.element("keyboard-suggestions").children.length, 0);
  h.requests[0].resolve(SHOWS); await h.settle();
  assert.equal(h.document.activeElement, initial);
  assert.equal(h.element("keyboard-suggestions").children[0].textContent, "Alpha · 2024");
  h.key(38); h.key(38);
  assert.equal(h.document.activeElement, h.element("keyboard-suggestions").children[0]);
  h.key(8);
  assert.equal(h.document.activeElement.textContent, "й");
  h.key(65, {key: "A"});
  pressBack(h);
  assert.equal(h.element("search").textContent, "Поиск по названию");
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
  h.element("search").click();
  h.key(65, {key: "A"}); h.key(38); h.key(38);
  h.key(13); h.key(13); h.release(13);
  assert.equal(h.element("search-keyboard").hidden, true);
  assert.equal(h.element("search").textContent, "Alpha 2024");
  assert.equal(h.document.activeElement, h.element("search"));
  assert.ok(h.byFocus("show-2"));
  assert.equal(h.byFocus("show-1"), undefined);
  h.element("catalog-reset").click();
  assert.equal(h.element("catalog-reset").hidden, true);
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
  assert.equal(h.requests.length, 1);
});

test("genre grid, period, score, 4K and status work together on the favorite snapshots", async function () {
  var shows = [
    {sid: 1, title: "Lemon", genres: ["drama"], "4k": "1", year: 2020, imdb_rating: "7.0", unwatched: 1},
    {sid: 2, title: "Cherry", genres: ["DRAMA"], "4k": 1, year: 2011, imdb_rating: 8, unwatched: 1},
    {sid: 3, title: "Grape", genres: ["comedy", "thriller", "family", "science fiction"], "4k": 1, year: 2022, imdb_rating: 8, unwatched: 1},
    {sid: 4, title: "Pear", genres: ["drama"], "4k": "0", year: 2022, imdb_rating: 9, unwatched: 1},
    {sid: 5, title: "Kiwi", genres: ["drama"], "4k": true, year: 2022, imdb_rating: 6.99, unwatched: 1},
    {sid: 6, title: "Mango", genres: ["drama"], "4k": 1, year: 2022, imdb_rating: 9, unwatched: 0}
  ];
  var h = harness();
  h.requests[0].resolve(shows); await h.settle();
  h.element("catalog-filter").focus();
  h.key(13); h.key(13); h.release(13);
  assert.equal(h.document.activeElement, h.byFocus("filter-status"));
  assert.equal(h.byFocus("filter-apply").textContent, "Показать · 6");
  h.key(39); h.key(40);
  assert.equal(h.byFocus("filter-apply").textContent, "Показать · 5");
  h.key(13); h.release(13); h.key(40);
  assert.equal(h.document.activeElement, h.byFocus("genre-4"));
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("filter-genre"));
  assert.match(h.document.activeElement.textContent, /Все/);
  h.key(13); h.release(13);
  h.key(39); h.key(13); h.key(13); h.release(13);
  assert.match(h.document.activeElement.textContent, /Драма/);
  assert.equal(h.element("sort-menu").classList.contains("genre-menu"), false);
  h.key(40); h.key(39); // 2020 onwards
  h.key(40); h.key(39); // IMDb 7+
  h.key(40); h.key(39); // 4K
  h.key(40); h.key(40);
  assert.equal(h.document.activeElement.textContent, "Показать · 1");
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 6);
  h.key(13); h.key(13); h.release(13);
  assert.equal(h.document.activeElement, h.element("catalog-filter"));
  assert.equal(h.element("sort-menu").hidden, true);
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 1);
  assert.match(h.byFocus("show-1").textContent, /4K/);
  assert.match(h.element("section-summary").textContent, /Драма.*С 2020.*IMDb 7\+.*4K/);
  h.element("catalog-filter").click();
  h.byFocus("filter-rating").click();
  assert.equal(h.byFocus("filter-apply").textContent, "Показать · 0");
  pressBack(h);
  assert.ok(h.byFocus("show-1"), "Back discards filter edits");
  h.element("catalog-filter").click();
  h.byFocus("filter-rating").click(); h.byFocus("filter-apply").click();
  assert.ok(h.byFocus("reset-empty"));
  h.byFocus("reset-empty").click();
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 6);
  assert.equal(h.element("catalog-reset").hidden, true);
  assert.equal(h.requests.length, 1);
});

test("movie genres and franchises page through hundreds of local choices with remote and pointer", async function () {
  var movies = Array.from({length: 221}, function (_, i) {
    return {id: i + 1, title: "Fruit " + (i + 1), franchise: "Saga " + (i + 1), interests: [{name: "Topic " + (i + 1)}]};
  });
  var h = harness();
  h.element("nav-movies").click();
  h.requests[1].resolve(movies); await h.settle();
  h.element("catalog-filter").click();
  h.byFocus("filter-genre").click();
  function page() { return h.element("sort-menu").querySelector(".genre-page").textContent; }
  assert.equal(page(), "1 / 7");
  assert.equal(h.element("sort-menu").querySelector(".genre-cells").children.length, 36);
  h.key(39); h.key(39); h.key(39); h.key(39);
  assert.equal(h.document.activeElement, h.byFocus("genre-36"));
  assert.equal(page(), "2 / 7");
  h.key(38);
  assert.equal(h.document.activeElement, h.byFocus("genre-32"));
  h.key(40);
  assert.equal(h.document.activeElement, h.byFocus("genre-36"));
  h.key(37);
  assert.equal(h.document.activeElement, h.byFocus("genre-3"));
  h.byFocus("genre-prev").click();
  assert.equal(page(), "7 / 7");
  assert.equal(h.element("sort-menu").querySelector(".genre-cells").children.length, 6);
  h.key(40); h.key(39); h.key(13); h.release(13);
  assert.match(h.byFocus("filter-genre").textContent, /Topic 221/);
  h.byFocus("filter-franchise").click();
  assert.equal(h.document.activeElement, h.byFocus("franchise-0"));
  h.byFocus("franchise-next").click();
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("filter-franchise"));
  assert.match(h.document.activeElement.textContent, /Все/);
  h.byFocus("filter-franchise").click();
  h.byFocus("franchise-prev").click(); h.byFocus("franchise-221").click();
  h.byFocus("filter-genre").click();
  assert.equal(h.document.activeElement, h.byFocus("genre-221"));
  pressBack(h);
  h.byFocus("filter-apply").click();
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 1);
  assert.ok(h.byFocus("movie-221"));
  assert.equal(h.requests.length, 2);
});

test("local collection shortcuts switch directly between movie topics and franchises, and Back cancels", async function () {
  var h = harness();
  h.element("nav-movies").click();
  h.requests[1].resolve([
    {id: 1, title: "Pear", franchise: "Spring", interests: [{name: "Drama"}]},
    {id: 2, title: "Orange", franchise: "Winter", interests: [{name: "Action"}]},
    {id: 3, title: "Lemon", franchise: "Spring", interests: [{name: "Action"}]}
  ]);
  await h.settle();
  h.element("movie-collections").click();
  h.byFocus("collection-genre").focus();
  h.key(13); h.key(13); h.release(13);
  assert.equal(h.document.activeElement, h.byFocus("genre-0"), "Opening a second layer survives click bubbling");
  h.key(39); h.key(13); h.release(13);
  assert.equal(h.element("sort-menu").hidden, true);
  assert.ok(h.byFocus("movie-2")); assert.ok(h.byFocus("movie-3"));
  assert.equal(h.byFocus("movie-1"), undefined);
  h.element("movie-collections").click();
  h.byFocus("collection-franchise").click(); h.key(39); pressBack(h);
  assert.equal(h.document.activeElement, h.element("movie-collections"));
  assert.equal(h.byFocus("movie-1"), undefined);
  h.element("movie-collections").click();
  h.byFocus("collection-franchise").click(); h.key(39); h.key(13); h.release(13);
  assert.ok(h.byFocus("movie-1")); assert.ok(h.byFocus("movie-3"));
  assert.equal(h.byFocus("movie-2"), undefined);
  assert.equal(h.requests.length, 2, "Local choices issue no GET");
});

test("series release filter separates ended shows from running shows and ignores absent status", async function () {
  var h = harness();
  h.element("nav-all").click();
  h.requests[1].resolve([{sid: 1, status: 0}, {sid: 2, status: "1"}, {sid: 3, status: 2}, {sid: 4, status: null}, {sid: 5}]);
  await h.settle();
  h.element("catalog-filter").click();
  h.byFocus("filter-release").click(); h.byFocus("filter-apply").click();
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 2);
  assert.ok(h.byFocus("show-2")); assert.ok(h.byFocus("show-3"));
  h.element("catalog-filter").click();
  h.byFocus("filter-release").click(); h.byFocus("filter-apply").click();
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 1);
  assert.ok(h.byFocus("show-1"));
  assert.equal(h.requests.length, 2);
});

test("movie filters use local overrides, limit Continue and suggestions, and reset only this section", async function () {
  var movies = [
    {id: 1, title: "Movie A", year: 2025, watched: 1},
    {id: 2, title: "Movie B", year: 2011, watched: 0},
    {id: 3, title: "Movie C", year: 2023, watched: 0},
    {id: 4, title: "Movie D", year: 2024, watched: 1}
  ];
  var h = harness({saved: localData(function (store) {
    store.setWatched({kind: "movie", id: 1}, false, movies[0]);
    store.setWatched({kind: "movie", id: 2}, true, movies[1]);
    store.toggleFavorite("movie", movies[1]);
    store.saveProgress({kind: "movie", id: 3}, {positionMs: 120000}, movies[2]);
  })});
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("catalog-filter").click();
  h.byFocus("filter-year").click(); h.byFocus("filter-apply").click();
  h.element("nav-movies").click();
  h.requests[h.requests.length - 1].resolve(movies); await h.settle();
  assert.equal(h.element("catalog-reset").hidden, true);
  assert.match(h.byFocus("continue-movie-3").textContent, /Продолжить/);
  h.element("catalog-filter").click();
  assert.equal(h.byFocus("filter-genre"), undefined);
  h.key(37); h.key(38); h.key(13); h.release(13);
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
  assert.ok(h.byFocus("movie-2")); assert.ok(h.byFocus("movie-4"));
  assert.equal(h.byFocus("continue-movie-3"), undefined);
  h.element("movies-filter").click();
  assert.ok(h.byFocus("movie-2")); assert.equal(h.byFocus("movie-4"), undefined);
  h.element("search").click(); h.key(77, {key: "M"});
  assert.equal(h.element("keyboard-suggestions").children.length, 1);
  assert.match(h.element("keyboard-suggestions").children[0].textContent, /Movie B/);
  pressBack(h);
  h.element("catalog-reset").click();
  assert.equal(h.saved["soap4samsung.movies-filter"], "all");
  h.element("catalog-filter").click();
  h.key(39); h.key(39); h.key(38); h.key(13); h.release(13);
  assert.ok(h.byFocus("movie-3"));
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 1);
  assert.equal(h.requests.length, 2);
  h.element("nav-my").click();
  assert.match(h.element("section-summary").textContent, /С 2020/);
});

test("update order is per section and only offered for shows", async function () {
  var h = harness({saved: {"soap4samsung.movies-sort": "updated"}});
  var shows = [Object.assign({}, SHOWS[0], {updated: null}), Object.assign({}, SHOWS[1], {updated: "1780000000"})];
  h.requests[0].resolve(shows); await h.settle();
  h.element("sort-my").click(); h.byFocus("sort-option-updated").click();
  assert.equal(h.saved["soap4samsung.my-sort"], "updated");
  assert.equal(h.element("content").querySelector("button"), h.byFocus("show-2"));
  assert.equal(h.requests.length, 1);
  h.element("nav-movies").click();
  assert.match(h.element("sort-movies").textContent, /новые/);
  h.element("sort-movies").click();
  assert.equal(h.byFocus("sort-option-updated"), undefined);
  h.byFocus("sort-option-oldest").click();
  h.requests[1].resolve([{id: 7, year: 2005}, {id: 8, year: 1999}]); await h.settle();
  assert.equal(h.saved["soap4samsung.movies-sort"], "oldest");
  assert.equal(h.element("content").querySelector("button"), h.byFocus("movie-8"));
});

test("Up from the first row visits Continue then tools while Back reaches sections", async function () {
  var h = harness({saved: localData(function (store) {
    store.importFavoritesOnce(SHOWS);
    store.saveProgress(media(1), {positionMs: 120000, durationMs: 1500000}, SHOWS[0]);
  })});
  h.byFocus("show-1").focus(); h.key(38);
  assert.equal(h.document.activeElement, h.byFocus("continue-show-1"));
  h.key(38); assert.equal(h.document.activeElement, h.element("sort-my"));
  pressBack(h); assert.equal(h.document.activeElement, h.element("nav-my"));
  h.element("nav-all").click();
  h.requests[1].resolve(SHOWS); await h.settle();
  h.byFocus("show-1").focus(); h.key(38);
  assert.equal(h.document.activeElement, h.element("sort-all"));
});

test("catalog completion cannot steal focus from an open modal", async function () {
  for (var modal of ["search", "sort-my", "catalog-filter"]) {
    var h = harness();
    h.element(modal).focus();
    h.key(13);
    h.release(13);
    var selected = h.document.activeElement;
    h.requests[0].resolve(SHOWS);
    await h.settle();
    assert.equal(h.document.activeElement, selected, modal + " retains its selected key after GET completion");
    assert.equal(h.element("content").querySelectorAll("button").length, 0, "The modal defers background DOM replacement");
  }
});

test("auth failure closes any catalog modal and releases its key handling before login", async function () {
  for (var modal of ["search", "sort-my", "catalog-filter"]) {
    var h = harness();
    h.element(modal).focus();
    h.key(13);
    h.release(13);
    h.requests[0].reject({status: 401});
    await h.settle();
    assert.equal(h.element("search-keyboard").hidden, true);
    assert.equal(h.element("sort-menu").hidden, true);
    assert.equal(h.element("login-view").hidden, false);
    assert.equal(h.document.activeElement, h.element("login-name"));
    assert.equal(h.key(37).prevented, false, "Hidden modal must not capture the login cursor key");
    assert.equal(h.saved["soap4samsung.token"], undefined);
  }
});

test("held Back closes any catalog modal without exiting; distinct Back presses still exit", async function () {
  for (var modal of ["search", "sort-my", "catalog-filter"]) {
    var h = harness();
    h.requests[0].resolve(SHOWS);
    await h.settle();
    h.element(modal).focus();
    h.key(13);
    h.release(13);
    h.key(10009);
    h.key(10009);
    h.key(10009, {repeat: true});
    assert.equal(h.element("search-keyboard").hidden, true);
    assert.equal(h.element("sort-menu").hidden, true);
    assert.equal(h.exits(), 0, "Repeats after dismissing " + modal + " cannot exit the app");
    h.release(10009);
    h.key(10009);
    h.release(10009);
    h.key(10009);
    h.release(10009);
    h.key(10009);
    assert.equal(h.exits(), 1);
  }
});

function localData(prepare) {
  var data = {};
  var storage = {
    getItem: function (key) { return data[key] || null; },
    setItem: function (key, value) { data[key] = value; },
    removeItem: function (key) { delete data[key]; },
    key: function (index) { return Object.keys(data)[index]; }
  };
  Object.defineProperty(storage, "length", {get: function () { return Object.keys(data).length; }});
  prepare(new (require("../app/store.js"))({storage: storage, now: function () { return 100; }}));
  return data;
}
function episodes(count, season) {
  return Array.from({length: count}, function (_, index) {
    return {season: season || 1, episode: index + 1, title: "Episode " + (index + 1), watched: 0, files: [{eid: index + 1, translate: 4, quality: 3}]};
  });
}
function media(episode, season) { return {kind: "episode", sid: 1, season: season || 1, episode: episode}; }
async function openDetail(h, entries) {
  h.requests[0].resolve(SHOWS);
  await h.settle();
  h.byFocus("show-1").click();
  h.requests[h.requests.length - 1].resolve(entries || episodes(2));
  await h.settle();
}
async function startEpisode(h, number, playback) {
  h.byFocus("episode-1-" + (number || 1)).click();
  h.requests[h.requests.length - 1].resolve(playback || {stream: "https://video.invalid/synthetic", start_from: 0});
  await h.settle();
}
function pressBack(h) { h.key(10009); h.release(10009); }
function longPress(h, item) { item.focus(); h.key(13); h.advance(600); h.release(13); }

test("natural ends persist each immutable media before requesting and starting the next episode", async function () {
  var h = harness();
  await openDetail(h, episodes(2));
  await startEpisode(h);
  h.player.checkpoint = {positionMs: 1200000, durationMs: 1200000, playedSinceSeekMs: 40000};
  h.player.stop(true, undefined, "ended");
  assert.equal(h.store().get(media(1)).status, "watched", "Save completes synchronously before the next playback response");
  assert.equal(h.requests[h.requests.length - 1].args.file.eid, 2);
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/two", start_from: 50});
  await h.settle();
  h.player.checkpoint = {positionMs: 1000000, durationMs: 1200000, playedSinceSeekMs: 40000};
  h.player.stop(true, undefined, "ended");
  assert.equal(h.store().get(media(2)).status, "watched");
  assert.equal(h.player.starts.length, 2, "The last episode cannot cross into another season");
  var writes = h.timeline.filter(function (entry) { return entry.type === "write" && entry.key === "soap4samsung.local.show.1"; });
  var mark = writes.find(function (entry) { return JSON.parse(entry.value).episodes["1:1"]; });
  var secondStart = h.timeline.filter(function (entry) { return entry.type === "start"; })[1];
  assert.ok(h.timeline.indexOf(mark) < h.timeline.indexOf(secondStart));
  assert.equal(h.element("content").querySelectorAll(".status-watched").length, 2);
});

test("Back, Home and player errors save confirmed positions without auto advance", async function () {
  for (var reason of ["back", "home", "error"]) {
    var h = harness();
    await openDetail(h);
    await startEpisode(h);
    h.player.checkpoint = {positionMs: 125000, durationMs: 1200000, playedSinceSeekMs: 15000};
    if (reason === "back") pressBack(h);
    if (reason === "home") { h.document.hidden = true; h.emit("visibilitychange", {}); }
    if (reason === "error") h.player.stop(true, "Synthetic error");
    assert.equal(h.store().get(media(1)).positionMs, 125000, reason);
    assert.equal(h.store().get(media(1)).status, "progress");
    assert.equal(h.player.starts.length, 1);
    assert.equal(h.requests.filter(function (request) { return request.kind === "play"; }).length, 1);
  }
});

test("pagehide and login teardown checkpoint before non-notifying stop", async function () {
  for (var reason of ["pagehide", "login"]) {
    var h = harness();
    await openDetail(h);
    await startEpisode(h);
    h.player.checkpoint = {positionMs: 80000, durationMs: 1200000, playedSinceSeekMs: 10000};
    if (reason === "pagehide") h.emit("pagehide", {});
    else {
      h.element("nav-all").click();
      h.requests[h.requests.length - 1].reject({status: 401});
      await h.settle();
      assert.equal(h.element("login-view").hidden, false);
    }
    assert.equal(h.store().get(media(1)).positionMs, 80000);
    assert.equal(h.timeline[h.timeline.length - 1].type, "stop");
    assert.equal(h.player.starts.length, 1);
  }
});

test("progress callbacks and local resume override API offsets, restart remains zero", async function () {
  var h = harness({saved: localData(function (store) {
    store.saveProgress(media(2), {positionMs: 125000, durationMs: 1200000}, SHOWS[0]);
  })});
  await openDetail(h);
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "show-play");
  h.byFocus("show-play").click();
  assert.equal(h.requests[h.requests.length - 1].args.file.eid, 2, "Primary action chooses the latest unfinished episode");
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/resume", start_from: 5});
  await h.settle();
  assert.equal(h.player.starts[0].start_from, 120);
  h.player.options.onProgress({positionMs: 180000, durationMs: 1200000, playedSinceSeekMs: 20000});
  assert.equal(h.store().get(media(2)).positionMs, 180000);
  h.player.checkpoint = {positionMs: 180000, durationMs: 1200000, playedSinceSeekMs: 20000};
  pressBack(h);
  longPress(h, h.byFocus("episode-1-2"));
  h.key(13); h.release(13);
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/restart", start_from: 500});
  await h.settle();
  assert.equal(h.player.starts[1].start_from, 0);
});

test("auto advance applies resume and cancels stale playback responses after Back or Home", async function () {
  var h = harness({saved: localData(function (store) { store.saveProgress(media(2), {positionMs: 90000, durationMs: 1200000}, SHOWS[0]); })});
  await openDetail(h);
  await startEpisode(h, 1);
  h.player.stop(true, undefined, "ended");
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/next", start_from: 1});
  await h.settle();
  assert.equal(h.player.starts[1].start_from, 85);
  pressBack(h);
  h.byFocus("episode-1-1").click();
  var pending = h.requests[h.requests.length - 1];
  pressBack(h);
  pending.resolve({stream: "https://video.invalid/late"});
  await h.settle();
  assert.equal(h.player.starts.length, 2);
});

test("bulk and single undo are local and override service watched flags", async function () {
  var h = harness();
  var entries = episodes(2); entries[0].watched = 1;
  await openDetail(h, entries);
  var requestCount = h.requests.length;
  longPress(h, h.byFocus("episode-1-1"));
  h.key(40); h.key(13); h.release(13);
  assert.equal(h.store().effectiveWatched(media(1), 1), false);
  assert.equal(h.store().adjustedUnwatched(SHOWS[0]), 3);
  assert.ok(h.byFocus("episode-1-1").querySelector(".status-playable"));
  h.byFocus("show-more").click();
  h.element("mark-season").click();
  assert.equal(h.store().effectiveWatched(media(1), 1), true);
  assert.equal(h.store().effectiveWatched(media(2), 0), true);
  h.element("mark-season").click();
  assert.equal(h.store().effectiveWatched(media(1), 1), false);
  assert.equal(h.store().effectiveWatched(media(2), 0), false);
  h.element("mark-show").click();
  assert.equal(h.store().effectiveWatched(media(2), 0), true);
  assert.equal(h.requests.length, requestCount);
  pressBack(h);
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "show-more");
});

test("season progress includes the full season, and held OK targets the focused season without switching", async function () {
  var h = harness();
  var entries = episodes(20).concat(episodes(2, 2));
  entries[18].watched = 1;
  await openDetail(h, entries);
  assert.match(h.element("section-summary").textContent, /Сезон 1 · Просмотрено 1 из 20/);
  assert.equal(h.byFocus("season-1").querySelector(".season-progress").firstChild.style.width, "5%");
  var count = h.requests.length;
  longPress(h, h.byFocus("season-2"));
  assert.equal(h.document.activeElement, h.element("mark-season"));
  assert.match(h.element("more-title").textContent, /Сезон 2 · Просмотрено 0 из 2/);
  h.key(13); h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.equal(h.store().get(media(1)), null);
  assert.equal(h.store().get(media(2, 2)).status, "watched");
  assert.match(h.element("more-title").textContent, /Просмотрено 2 из 2/);
  assert.ok(h.byFocus("season-2").classList.contains("complete"));
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("season-2"));
  assert.equal(h.byFocus("season-1").getAttribute("aria-pressed"), "true");
  h.key(13); h.advance(599); h.release(13);
  assert.equal(h.byFocus("season-2").getAttribute("aria-pressed"), "true");
  assert.equal(h.requests.length, count);
  h.byFocus("show-more").focus();
  h.key(13); h.key(13); h.release(13);
  assert.equal(h.store().get(media(2, 2)).status, "watched", "Holding OK on More must not toggle the season");
});

test("choosing a season narrows Play to the most recent unfinished episode of that season", async function () {
  var h = harness({saved: localData(function (store) {
    store.saveProgress(media(3, 1), {positionMs: 120000, durationMs: 1200000}, SHOWS[0]);
    store.saveProgress(media(2, 2), {positionMs: 180000, durationMs: 1200000}, SHOWS[0]);
  })});
  await openDetail(h, episodes(3).concat(episodes(3, 2)));
  assert.match(h.byFocus("show-play").textContent, /Продолжить S2E2/);
  h.byFocus("season-1").click();
  assert.match(h.byFocus("show-play").textContent, /Продолжить S1E3/);
  h.byFocus("show-play").click();
  assert.equal(h.requests[2].args.file.eid, 3);
  h.requests[2].resolve({stream: "https://video.invalid/episode", start_from: 99});
  await h.settle();
  assert.equal(h.player.starts[0].start_from, 115);
});

test("long descriptions scroll by remote and restore focus without activating a bulk action", async function () {
  var h = harness();
  await openDetail(h);
  var description = h.element("more-description");
  description.clientHeight = 200;
  description.scrollHeight = 352;
  h.byFocus("show-more").click();
  h.element("mark-show").focus();
  h.key(38);
  assert.equal(h.document.activeElement, description);
  h.key(40);
  assert.equal(description.scrollTop, 152);
  h.key(40);
  assert.equal(h.document.activeElement, h.element("mark-show"));
  h.key(38); h.key(13); h.key(13); h.release(13);
  assert.equal(h.document.activeElement, h.element("mark-show"));
  assert.equal(h.store().get(media(1)), null);
  h.element("restart-show").focus(); h.key(9);
  assert.equal(h.document.activeElement, description);
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("show-more"));
});

test("random season uses the focused season, skips unavailable episodes, and starts from zero without clearing marks", async function () {
  var h = harness({random: function () { return 0; }, saved: localData(function (store) {
    store.setWatched(media(17, 2), true, SHOWS[0]);
    store.saveProgress(media(2, 2), {positionMs: 125000, durationMs: 1200000}, SHOWS[0]);
  })});
  var second = episodes(17, 2);
  second.forEach(function (episode) {
    if (episode.episode !== 2 && episode.episode !== 17) episode.files = [{translate: 1, eid: episode.episode}];
    else episode.files[0].eid += 200;
  });
  await openDetail(h, episodes(3).concat(second));
  h.byFocus("season-1").click();
  longPress(h, h.byFocus("season-2"));
  var original = h.saved["soap4samsung.local.show.1"];
  for (var number of [2, 17, 2]) {
    if (h.element("more-panel").hidden) h.byFocus("show-more").click();
    h.element("random-season").focus();
    var before = h.requests.length;
    h.key(13); h.key(13); h.key(13, {repeat: true}); h.release(13);
    assert.equal(h.element("more-panel").hidden, true);
    assert.equal(h.requests.length, before + 1);
    assert.equal(h.requests[before].kind, "play");
    assert.equal(h.requests[before].args.file.eid, 200 + number);
    h.requests[before].resolve({stream: "https://video.invalid/random", start_from: 500});
    await h.settle();
    assert.equal(h.player.starts[h.player.starts.length - 1].start_from, 0);
    pressBack(h);
    assert.equal(h.document.activeElement, h.byFocus("episode-2-" + number), "Focus follows the chosen episode and page");
    assert.equal(h.saved["soap4samsung.local.show.1"], original);
  }
});

test("random show considers other seasons and remembers the last start across reopening the show", async function () {
  var h = harness({random: function () { return 0; }});
  var entries = episodes(2).concat(episodes(1, 2));
  entries[1].files = [];
  entries[2].files[0].eid = 201;
  await openDetail(h, entries);
  await startEpisode(h, 1);
  pressBack(h);
  pressBack(h);
  h.byFocus("show-1").click();
  h.requests[h.requests.length - 1].resolve(entries); await h.settle();
  h.byFocus("show-more").click();
  h.element("random-show").click();
  var request = h.requests[h.requests.length - 1];
  assert.equal(request.args.file.eid, 201);
  request.resolve({stream: "https://video.invalid/random", start_from: 333});
  await h.settle();
  assert.equal(h.player.starts[1].start_from, 0);
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("episode-2-1"));
  h.byFocus("show-more").click();
  h.element("random-season").click();
  assert.equal(h.requests[h.requests.length - 1].args.file.eid, 201, "A season with one playable episode can repeat");
});

test("random episodes handle missing Russian audio and Back before the stream request settles", async function () {
  var h = harness({random: function () { return 0.999; }});
  var entries = episodes(2).concat(episodes(1, 2));
  entries[2].files = [{translate: 1, eid: 201}];
  await openDetail(h, entries);
  longPress(h, h.byFocus("season-2"));
  h.element("random-season").click();
  assert.equal(h.element("more-panel").hidden, false);
  assert.match(h.element("more-warning").textContent, /нет серий с русской озвучкой/);
  assert.equal(h.requests.length, 2);
  h.element("random-show").click();
  assert.equal(h.requests[2].args.file.eid, 2);
  pressBack(h);
  h.requests[2].resolve({stream: "https://video.invalid/late"});
  await h.settle();
  assert.equal(h.player.starts.length, 0);
  assert.equal(h.document.activeElement, h.byFocus("episode-1-2"));
  h.byFocus("show-more").click();
  h.element("random-show").click();
  assert.equal(h.requests[3].args.file.eid, 2, "A cancelled request never became the previous start");
});

test("confirmed rewatch resets only loaded episodes of the requested season, including offsets", async function () {
  var h = harness({saved: localData(function (store) {
    store.setWatched(media(1), true, SHOWS[0]);
    store.setWatched(media(1, 2), true, SHOWS[0]);
    store.saveProgress(media(2, 2), {positionMs: 125000, durationMs: 1200000}, SHOWS[0]);
    store.setWatched(media(99, 2), true, SHOWS[0]);
  })});
  var entries = episodes(2).concat(episodes(2, 2));
  entries[2].files[0].eid = 21;
  entries[2].watched = 1;
  entries[3].watched = 1;
  await openDetail(h, entries);
  h.byFocus("season-1").click();
  longPress(h, h.byFocus("season-2"));
  var restart = h.element("restart-season");
  restart.focus();
  h.key(13); h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.match(h.element("more-warning").textContent, /сезона 2.*S2E1/);
  assert.match(restart.textContent, /Сбросить и смотреть/);
  assert.equal(h.requests.length, 2);
  assert.equal(h.store().get(media(2, 2)).positionMs, 125000);
  h.element("restart-show").focus();
  assert.equal(restart.textContent, "Пересмотреть сезон 2");
  restart.focus(); h.key(13); h.release(13);
  assert.equal(h.requests.length, 2, "Confirmation was cancelled by changing focus");
  h.key(13); h.release(13);
  assert.equal(h.element("more-panel").hidden, true);
  var pending = h.requests[h.requests.length - 1];
  assert.equal(pending.kind, "play");
  assert.equal(pending.args.file.eid, 21);
  assert.equal(h.store().get(media(2, 2)).positionMs, 125000, "Do not reset while waiting for the stream");
  pending.resolve({stream: "https://video.invalid/rewatch", start_from: 123});
  await h.settle();
  assert.equal(h.player.starts[0].start_from, 0);
  assert.equal(h.store().get(media(1)).status, "watched");
  assert.equal(h.store().get(media(99, 2)).status, "watched", "Unloaded episode is preserved");
  assert.equal(h.store().get(media(1, 2)).status, "unwatched");
  assert.equal(h.store().get(media(2, 2)).positionMs, 0);
  assert.equal(h.store().effectiveWatched(media(2, 2), 1), false);
  h.player.checkpoint = {positionMs: 95000, durationMs: 1200000, playedSinceSeekMs: 70000};
  pressBack(h);
  assert.equal(h.store().effectiveWatched(media(1, 2), 1), false);
  assert.equal(h.store().resumeMs(media(1, 2), 0), 90000);
  assert.equal(h.document.activeElement, h.byFocus("episode-2-1"));
  assert.match(h.element("section-summary").textContent, /Сезон 2 · Просмотрено 0 из 2/);
});

test("rewatching a whole show begins with the first loaded episode even from another season and page", async function () {
  var h = harness();
  var entries = episodes(18, 2).concat(episodes(2));
  entries.forEach(function (entry) { entry.watched = 1; });
  entries[18].files[0].eid = 101;
  await openDetail(h, entries);
  h.byFocus("season-2").click();
  h.byFocus("episode-2-14").focus(); h.key(40);
  assert.ok(h.byFocus("episode-2-18"));
  h.byFocus("show-more").click();
  h.element("restart-show").click();
  assert.match(h.element("more-warning").textContent, /всего сериала.*S1E1/);
  h.element("restart-show").click();
  assert.equal(h.requests[2].args.file.eid, 101);
  h.requests[2].resolve({stream: "https://video.invalid/rewatch", start_from: 125});
  await h.settle();
  assert.equal(h.player.starts[0].start_from, 0);
  assert.equal(h.store().get(media(1)).status, "unwatched");
  assert.equal(h.store().get(media(18, 2)).status, "unwatched");
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("episode-1-1"));
});

test("rewatch preserves history on cancellation, late response, missing audio and failed requests or writes", async function () {
  for (var reason of ["cancel", "back", "home", "pagehide", "missing", "reject", "storage"]) {
    var h = harness({saved: localData(function (store) { store.setWatched(media(1), true, SHOWS[0]); })});
    var entries = episodes(2);
    if (reason === "missing") entries[0].files = [];
    await openDetail(h, entries);
    h.byFocus("show-more").click();
    var restart = h.element("restart-season");
    restart.focus();
    h.key(13); h.release(13);
    if (reason === "cancel") {
      pressBack(h);
      assert.equal(h.document.activeElement, h.byFocus("show-more"));
      assert.equal(restart.textContent, "Пересмотреть сезон 1");
    } else {
      h.key(13); h.release(13);
    }
    if (reason === "missing" || reason === "cancel") {
      assert.equal(h.requests.length, 2, reason);
      if (reason === "missing") assert.match(h.element("more-warning").textContent, /озвучки/);
    } else {
      if (reason === "back") pressBack(h);
      if (reason === "home") { h.document.hidden = true; h.emit("visibilitychange", {}); }
      if (reason === "pagehide") h.emit("pagehide", {});
      if (reason === "storage") h.storage.setItem = function () { throw new Error("Cannot write"); };
      if (reason === "reject") h.requests[2].reject({status: 0});
      else h.requests[2].resolve({stream: "https://video.invalid/late", start_from: 123});
      await h.settle();
      if (reason === "storage") assert.match(h.element("toast").textContent, /Пересмотр отменён/);
    }
    assert.equal(h.player.starts.length, 0, reason);
    assert.equal(h.store().get(media(1)).status, "watched", reason);
    assert.equal(h.store().get(media(2)), null, reason);
  }
});

test("stopping before a first checkpoint preserves the episode offset returned by the service", async function () {
  var h = harness();
  await openDetail(h);
  await startEpisode(h, 1, {stream: "https://video.invalid/resume", start_from: 120});
  pressBack(h);
  assert.equal(h.store().get(media(1)), null);
  await startEpisode(h, 1, {stream: "https://video.invalid/resume", start_from: 125});
  assert.equal(h.player.starts[1].start_from, 125);
});

test("detail posters prefer large season art, then smaller and show covers if images fail", async function () {
  var h = harness();
  var covers = {big: "https://art.invalid/show-large", small: "https://art.invalid/show-small"};
  var season = {big: "https://art.invalid/season-large", small: "https://art.invalid/season-small"};
  h.requests[0].resolve([Object.assign({}, SHOWS[0], {covers: covers})]);
  await h.settle();
  var thumbnail = h.element("content").querySelector(".show-grid img");
  assert.equal(thumbnail.src, covers.big);
  thumbnail.onerror(); assert.equal(thumbnail.src, covers.small);
  var rating = h.element("content").querySelector(".rating-imdb");
  assert.match(rating.getAttribute("aria-label"), /IMDb.*8/);
  assert.equal(rating.querySelector(".rating-source").getAttribute("aria-hidden"), "true");
  h.byFocus("show-1").click();
  var entries = episodes(2);
  entries[1].covers = season;
  h.requests[1].resolve(entries); await h.settle();
  var image = h.element("content").querySelector(".detail-poster img");
  assert.equal(image.src, season.big);
  image.onerror(); assert.equal(image.src, season.small);
  image.onerror(); assert.equal(image.src, covers.big);
  image.onerror(); assert.equal(image.src, covers.small);
  image.onerror(); assert.equal(image.hidden, true);
});

test("favorites snapshots render immediately, refresh preserves focus and import runs only once", async function () {
  var initial = localData(function (store) { store.importFavoritesOnce(SHOWS); store.toggleFavorite("show", SHOWS[1]); });
  var h = harness({saved: initial});
  assert.ok(h.byFocus("show-1"));
  assert.equal(h.byFocus("show-2"), undefined);
  h.byFocus("show-1").focus();
  h.requests[0].resolve([Object.assign({}, SHOWS[0], {year: 2025}), SHOWS[1]]);
  await h.settle();
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "show-1");
  assert.equal(h.store().favorites("show").length, 1);
  assert.equal(h.store().favorites("show")[0].year, 2025);
  h.element("nav-my").click();
  h.element("nav-my").focus();
  h.requests[h.requests.length - 1].reject({status: 0});
  await h.settle();
  assert.equal(h.document.activeElement, h.element("nav-my"));
  assert.ok(h.byFocus("show-1"));
});

test("favorites refresh defers DOM replacement while a modal is open and flushes on close", async function () {
  for (var modal of ["sort-my", "search", "catalog-filter"]) {
    var h = harness({saved: localData(function (store) { store.importFavoritesOnce(SHOWS); })});
    var card = h.byFocus("show-1");
    h.element(modal).focus(); h.key(13); h.release(13);
    var focused = h.document.activeElement;
    h.requests[0].resolve(SHOWS);
    await h.settle();
    assert.equal(h.document.activeElement, focused);
    assert.equal(h.byFocus("show-1"), card, "No background DOM replacement under the modal");
    pressBack(h);
    assert.equal(h.document.activeElement, h.element(modal));
    assert.notEqual(h.byFocus("show-1"), card, "Deferred data renders after modal close");
  }
});

test("catalog loads on entry, local favorites mutations and movie filter do not GET", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-movies").click();
  h.requests[h.requests.length - 1].resolve([{id: 4, title: "Movie", year: 2025, watched: 1}]); await h.settle();
  var count = h.requests.length;
  longPress(h, h.byFocus("movie-4")); h.key(13); h.release(13);
  assert.equal(h.store().favorites("movie").length, 1);
  assert.equal(h.store().favorites("show").length, 2);
  h.element("movies-filter").click();
  assert.equal(h.saved["soap4samsung.movies-filter"], "favorites");
  assert.ok(h.byFocus("movie-4"));
  assert.equal(h.requests.length, count);
  h.element("nav-my").click();
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
  assert.equal(h.byFocus("movie-4"), undefined);
});

test("movies resume, restart and local watched undo share the store", async function () {
  var h = harness({saved: localData(function (store) { store.saveProgress({kind: "movie", id: 4}, {positionMs: 100000, durationMs: 1000000}, {id: 4, title: "Movie"}); })});
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-movies").click();
  h.requests[h.requests.length - 1].resolve([{id: 4, title: "Movie", watched: 1}]); await h.settle();
  h.byFocus("movie-4").click();
  h.byFocus("movie-play").click();
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/movie", start_from: 0}); await h.settle();
  assert.equal(h.player.starts[0].start_from, 95);
  h.player.checkpoint = {positionMs: 200000, durationMs: 1000000}; pressBack(h);
  h.byFocus("movie-watched").click();
  assert.equal(h.store().effectiveWatched({kind: "movie", id: 4}, 1), false);
  h.byFocus("movie-play").click();
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/movie", start_from: 0}); await h.settle();
  h.player.checkpoint = {positionMs: 200000, durationMs: 1000000}; pressBack(h);
  h.byFocus("movie-restart").click();
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/movie", start_from: 99}); await h.settle();
  assert.equal(h.player.starts[2].start_from, 0);
  h.player.stop(true, undefined, "ended");
  assert.equal(h.player.starts.length, 3);
  assert.equal(h.store().get({kind: "movie", id: 4}).status, "watched");
});

test("grid arrows retain columns, page turns are limited to 250ms and Back has two stages", async function () {
  var h = harness();
  h.requests[0].resolve(Array.from({length: 70}, function (_, index) { return {sid: index + 1, title: "Show " + (index + 1)}; })); await h.settle();
  var grid = h.element("content").querySelector(".show-grid");
  assert.equal(grid.children.length, 21);
  grid.children[17].focus(); h.key(40);
  assert.equal(h.document.activeElement.getAttribute("data-grid-index"), "3");
  assert.equal(h.element("pagination").textContent, "‹2 / 4›");
  h.key(38, {repeat: true});
  assert.equal(h.element("pagination").textContent, "‹2 / 4›");
  h.advance(250); h.key(38, {repeat: true});
  assert.equal(h.element("pagination").textContent, "‹1 / 4›");
  assert.equal(h.document.activeElement.getAttribute("data-grid-index"), "17");
  pressBack(h);
  assert.equal(h.document.activeElement, h.element("nav-my"));
  assert.equal(h.exits(), 0);
  pressBack(h);
  assert.equal(h.exits(), 0, "Second Back shows the exit prompt");
  pressBack(h); assert.equal(h.exits(), 1);
});

test("episode paging and repeated show entry retain season, page, section and card focus", async function () {
  var h = harness();
  await openDetail(h, episodes(18).concat(episodes(18, 2)));
  h.byFocus("season-2").click();
  h.byFocus("episode-2-14").focus(); h.key(40);
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "episode-2-18");
  pressBack(h);
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "show-1");
  h.byFocus("show-1").click();
  h.requests[h.requests.length - 1].resolve(episodes(18).concat(episodes(18, 2))); await h.settle();
  assert.ok(h.byFocus("episode-2-17"));
  assert.equal(h.byFocus("episode-2-1"), undefined);
});

test("short OK clicks once, long OK opens only the context and window blur cancels it", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  var card = h.byFocus("show-1"); card.focus();
  h.key(13); h.key(13); h.key(13, {repeat: true});
  assert.equal(h.requests.length, 1);
  h.release(13); assert.equal(h.requests.length, 2);
  h.requests[1].resolve(episodes(2)); await h.settle();
  var episode = h.byFocus("episode-1-1"); episode.focus();
  h.key(13); h.advance(599);
  assert.equal(h.element("sort-menu").hidden, true);
  h.advance(1); h.key(13, {repeat: true}); h.release(13);
  assert.equal(h.element("sort-menu").hidden, false);
  assert.equal(h.requests.length, 2);
  pressBack(h);
  assert.equal(h.document.activeElement, episode);
  h.key(13); h.emit("blur", {}); h.advance(1000); h.release(13);
  assert.equal(h.element("sort-menu").hidden, true);
  assert.equal(h.requests.length, 2);
  episode.click(); assert.equal(h.requests.length, 3, "Mouse click still plays normally");
});

test("settings have no GET, confirmation cancels on focus departure, reset retains token and sort, logout retains data", async function () {
  var h = harness({saved: Object.assign(localData(function (store) { store.importFavoritesOnce(SHOWS); }), {"soap4samsung.my-sort": "year"})});
  h.element("nav-settings").click();
  assert.equal(h.requests.length, 1);
  var reset = h.byFocus("settings-reset"); reset.focus();
  h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.equal(h.store().favorites("show").length, 2);
  h.byFocus("settings-refresh").focus(); reset.focus(); h.key(13); h.release(13);
  assert.equal(h.store().favorites("show").length, 2);
  h.key(13); h.release(13);
  assert.equal(h.store().favorites("show").length, 0);
  assert.equal(h.saved["soap4samsung.token"], "synthetic-session");
  assert.equal(h.saved["soap4samsung.my-sort"], "year");
  h.store().toggleFavorite("movie", {id: 9, title: "Preserved"});
  var logout = h.byFocus("settings-logout"); logout.focus(); h.key(13); h.release(13);
  assert.equal(h.element("login-view").hidden, true);
  h.key(13); h.release(13);
  assert.equal(h.element("login-view").hidden, false);
  assert.equal(h.saved["soap4samsung.token"], undefined);
  assert.equal(h.store().favorites("movie").length, 1);
  assert.equal(h.requests.length, 1);
});

test("Continue uses fourteen cards on its first page, twenty-one afterwards and opens the next episode after completion", async function () {
  var shows = Array.from({length: 40}, function (_, index) { return {sid: index + 1, title: "Show " + (index + 1), unwatched: 2}; });
  var h = harness({saved: localData(function (store) {
    store.importFavoritesOnce(shows);
    store.setWatched(media(1), true, shows[0]);
  })});
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 14);
  var continued = h.byFocus("continue-show-1");
  assert.ok(continued);
  assert.match(continued.textContent, /После S1E1/);
  h.element("content").querySelector(".show-grid").children[10].focus(); h.key(40);
  assert.equal(h.element("content").querySelector(".show-grid").children.length, 21);
  assert.equal(h.element("content").querySelectorAll(".continue-card").length, 0);
  h.advance(250); h.key(38);
  h.byFocus("continue-show-1").click();
  h.requests[h.requests.length - 1].resolve(episodes(3)); await h.settle();
  assert.equal(h.document.activeElement.getAttribute("data-focus"), "episode-1-2");
  assert.match(h.byFocus("show-play").textContent, /S1E2/);
});

test("ordinary show entry prioritizes unfinished progress and completed shows leave Continue", async function () {
  var h = harness({saved: localData(function (store) {
    store.importFavoritesOnce(SHOWS);
    store.saveProgress(media(1, 2), {positionMs: 90000, durationMs: 1200000}, SHOWS[0]);
    store.setWatched(media(1), true, SHOWS[0]);
    store.setEpisodesWatched(2, episodes(1), true, {sid: 2, title: "Finished", unwatched: 0});
  })});
  assert.equal(h.byFocus("continue-show-2"), undefined);
  await openDetail(h, episodes(3).concat(episodes(2, 2)));
  assert.ok(h.byFocus("episode-2-1"));
  assert.match(h.byFocus("show-play").textContent, /S2E1/);
});

test("cache refresh and local reset invalidate pending catalogs instead of accepting their late data", async function () {
  for (var action of ["settings-refresh", "settings-reset"]) {
    var h = harness();
    h.element("nav-settings").click();
    h.byFocus(action).click();
    if (action === "settings-reset") h.byFocus(action).click();
    h.requests[0].resolve(SHOWS); await h.settle();
    assert.equal(h.store().favorites("show").length, 0, "Late background import cannot undo the settings action");
    h.element("nav-my").click();
    assert.equal(h.element("content").querySelectorAll(".show-card").length, 0);
    h.requests[h.requests.length - 1].resolve(SHOWS); await h.settle();
    assert.equal(h.store().favorites("show").length, 2);
  }
});

test("storage failures notify only once per launch and do not interrupt playback", async function () {
  var h = harness({writeError: true});
  h.requests[0].resolve(SHOWS); await h.settle();
  assert.equal(h.toastCount(), 1);
  h.element("nav-all").click();
  h.requests[h.requests.length - 1].resolve(SHOWS); await h.settle();
  h.byFocus("show-1").click();
  h.requests[h.requests.length - 1].resolve(episodes(2)); await h.settle();
  await startEpisode(h);
  h.player.options.onProgress({positionMs: 90000, durationMs: 1200000});
  assert.equal(h.toastCount(), 1);
  assert.equal(h.player.active, true);
});

test("pagehide cancels a pending playback response", async function () {
  var h = harness(); await openDetail(h);
  h.byFocus("episode-1-1").click();
  h.emit("pagehide", {});
  h.requests[h.requests.length - 1].resolve({stream: "https://video.invalid/late"}); await h.settle();
  assert.equal(h.player.starts.length, 0);
});

test("context selection consumes held OK until release, including remotes without repeat flags", async function () {
  var h = harness(); h.requests[0].resolve(SHOWS); await h.settle();
  longPress(h, h.byFocus("show-1"));
  h.key(13); h.key(13); h.advance(600);
  assert.equal(h.element("sort-menu").hidden, true);
  assert.equal(h.requests.length, 1);
  assert.equal(h.store().isFavorite("show", 1), false);
  h.release(13);
});

test("finished shows do not take Continue slots from an older unfinished show", function () {
  var shows = Array.from({length: 8}, function (_, index) { return {sid: index + 1, title: "Show " + (index + 1), unwatched: 0}; });
  var h = harness({saved: localData(function (store) {
    store.importFavoritesOnce(shows);
    store.saveProgress(media(1, 2), {positionMs: 90000, durationMs: 1200000}, shows[0]);
    shows.slice(1).forEach(function (show) { store.setEpisodesWatched(show.sid, episodes(1), true, show); });
  })});
  assert.ok(h.byFocus("continue-show-1"));
});

test("a zero unwatched count marks only shows the account is watching", function () {
  var shows = [{sid: 1, title: "Started", unwatched: 0, watching: 1}, {sid: 2, title: "Unseen", unwatched: 0, watching: 0}];
  var h = harness();
  h.element("nav-all").click();
  h.requests[h.requests.length - 1].resolve(shows);
  return h.settle().then(function () {
    assert.ok(h.byFocus("show-1").querySelector(".flag-watched"));
    assert.equal(h.byFocus("show-2").querySelector(".flag-watched"), null);
  });
});

function family(selected) {
  var choices = [{id: "0", name: "Без профиля"}, {id: "7", name: "Луна"}];
  return {profiles: choices, active: choices[selected ? 1 : 0]};
}
function lastRequest(h, kind) {
  var req = h.requests[h.requests.length - 1];
  assert.equal(req.kind, kind);
  return req;
}
function submitLogin(h) {
  h.element("login-name").value = "fixture";
  h.element("login-password").value = "mock";
  h.element("login-form").submitForm();
}

test("login and relaunch read the active profile before importing, even if logout cleared the marker", async function () {
  var h = harness({saved: {"soap4samsung.token": ""}});
  submitLogin(h);
  lastRequest(h, "login").resolve({});
  await h.settle();
  assert.equal(h.element("login-password").value, "");
  lastRequest(h, "family").resolve(family(true)); await h.settle();
  assert.equal(h.element("active-profile").textContent, "Луна");
  lastRequest(h, "my").resolve(SHOWS); await h.settle();
  assert.equal(h.store().favorites("show").length, 0);
  assert.ok(h.byFocus("show-1"));
  var resumed = harness({saved: h.saved});
  lastRequest(resumed, "family").reject({code: "TIMEOUT"}); await resumed.settle();
  assert.equal(resumed.requests.length, 1);
  assert.ok(resumed.byFocus("retry"));
  resumed.byFocus("retry").click();
  lastRequest(resumed, "family").resolve(family(true)); await resumed.settle();
  assert.ok(resumed.byFocus("show-1"));
  assert.equal(resumed.element("active-profile").textContent, "Луна");
});

test("profile chooser ignores closed requests and isolates late favorite imports and movie playback", async function () {
  var h = harness();
  var stale = h.requests[0];
  h.element("nav-settings").click();
  var profile = h.byFocus("settings-profile");
  profile.click();
  var first = lastRequest(h, "family");
  pressBack(h); profile.click();
  var second = lastRequest(h, "family");
  first.reject({code: "AUTH_REQUIRED"}); await h.settle();
  assert.equal(h.element("login-view").hidden, true);
  second.resolve(family(false)); await h.settle();
  h.byFocus("profile-7").click(); await h.settle();
  h.element("nav-movies").click();
  var select = lastRequest(h, "select");
  assert.equal(select.args, "7");
  select.resolve({}); await h.settle();
  stale.resolve([{sid: 99, title: "Previous profile"}]);
  lastRequest(h, "my").resolve(SHOWS); await h.settle();
  assert.ok(h.byFocus("show-1"));
  assert.equal(h.byFocus("show-99"), undefined);
  h.element("nav-movies").click();
  lastRequest(h, "movies").resolve([{id: 4, title: "Movie", runtime: "1ч 45м", countries: "DE"}]); await h.settle();
  h.byFocus("movie-4").click();
  assert.match(h.element("content").querySelector(".movie-meta").textContent, /1ч 45м.*DE/);
  h.byFocus("movie-play").click();
  assert.deepEqual(lastRequest(h, "movie-play").args, {mid: 4, profile: "7"});
  lastRequest(h, "movie-play").reject({code: "HTTP_ERROR", status: 403}); await h.settle();
  assert.equal(h.element("login-view").hidden, true, "CDN failure cannot log the user out");
});

test("a profile POST timeout is reconciled from the server before reading any list", async function () {
  var h = harness();
  h.element("nav-settings").click();
  h.byFocus("settings-profile").click();
  lastRequest(h, "family").resolve(family(false)); await h.settle();
  h.byFocus("profile-7").click(); await h.settle();
  lastRequest(h, "select").reject({code: "TIMEOUT"}); await h.settle();
  lastRequest(h, "family").resolve(family(true)); await h.settle();
  assert.equal(h.element("active-profile").textContent, "Луна");
  lastRequest(h, "my");
});

test("website reauthentication can be cancelled or completed without replacing the API session", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-movies").click();
  lastRequest(h, "movies").resolve([{id: 4, title: "Movie"}]); await h.settle();
  h.byFocus("movie-4").click();
  for (var renew of [false, true]) {
    h.byFocus("movie-play").click();
    lastRequest(h, "movie-play").reject({code: "SITE_AUTH_REQUIRED", status: 401});
    await h.settle();
    assert.equal(h.element("login-view").hidden, false);
    if (!renew) {
      h.element("login-password").value = "mock";
      pressBack(h); pressBack(h);
    } else {
      submitLogin(h);
      lastRequest(h, "renew").resolve(); await h.settle();
    }
    assert.equal(h.saved["soap4samsung.token"], "synthetic-session");
    assert.equal(h.element("login-password").value, "");
    assert.equal(h.document.activeElement, h.byFocus("movie-play"));
  }
});

test("sending playback positions requires a second OK and a matching current profile", async function () {
  var h = harness();
  h.element("nav-settings").click();
  var toggle = h.byFocus("settings-sync");
  toggle.focus(); h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.equal(h.requests.length, 1);
  h.key(13); h.release(13);
  lastRequest(h, "family").resolve(family(true)); await h.settle();
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  toggle.click(); toggle.click();
  h.element("nav-all").click();
  h.requests[h.requests.length - 2].resolve(family(false)); await h.settle();
  assert.equal(h.saved["soap4samsung.send-position"], undefined, "Leaving settings invalidates a delayed opt-in");
});

test("optional position sharing is ordered, bounded, and leaves local playback usable after failure", async function () {
  var h = harness();
  h.element("nav-settings").click();
  var toggle = h.byFocus("settings-sync");
  toggle.click(); toggle.click();
  lastRequest(h, "family").resolve(family(false)); await h.settle();
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  h.element("nav-my").click();
  lastRequest(h, "my").resolve(SHOWS); await h.settle();
  h.byFocus("show-1").click();
  lastRequest(h, "episodes").resolve(episodes(2)); await h.settle();
  await startEpisode(h);
  function point(ms) { h.player.options.onProgress({positionMs: ms, durationMs: 1200000}); }
  point(60000); await h.settle();
  lastRequest(h, "play");
  point(72083); await h.settle();
  var first = lastRequest(h, "position");
  assert.deepEqual(first.args, {eid: 1, seconds: 72});
  point(82000); await h.settle();
  assert.equal(lastRequest(h, "position"), first);
  h.advance(61000);
  point(156000);
  h.player.checkpoint = {positionMs: 159777, durationMs: 1200000};
  pressBack(h); await h.settle();
  assert.equal(lastRequest(h, "position"), first);
  first.reject({code: "TIMEOUT"}); await h.settle();
  assert.equal(h.store().get(media(1)).positionMs, 159777);
  assert.equal(lastRequest(h, "position").args.seconds, 159);
  assert.equal(h.requests.filter(function (r) { return r.kind === "position"; }).length, 2);
  assert.equal(h.element("login-view").hidden, true);
  lastRequest(h, "position").resolve();
  h.element("nav-settings").click();
  h.byFocus("settings-sync").click();
  assert.equal(h.saved["soap4samsung.send-position"], undefined);
});

async function openFilms() {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-movies").click();
  lastRequest(h, "movies").resolve([
    {id: 1, title: "Alpha", year: 2011, franchise: "Moon"},
    {id: 2, title: "Beta", year: 2020, franchise: "Moon"},
    {id: 3, title: "Gamma", year: 2022}
  ]);
  await h.settle();
  return h;
}
function chooseCollection(h, key) {
  h.element("movie-collections").click();
  h.byFocus("collection-" + key).click();
  return lastRequest(h, "collection");
}
test("a website list keeps its order, permits re-sorting, and links to a local franchise", async function () {
  var h = await openFilms();
  var req = chooseCollection(h, "popular");
  assert.equal(req.args.name, "popular");
  assert.equal(req.args.profile, "0");
  req.resolve({ids: ["1", "99", "2"]}); await h.settle();
  assert.equal(h.document.activeElement, h.byFocus("movie-1"));
  assert.equal(h.byFocus("movie-3"), undefined);
  assert.match(h.element("section-title").textContent, /30 дней/);
  h.element("sort-movies").click(); h.byFocus("sort-option-year").click();
  assert.equal(h.element("content").querySelector("button"), h.byFocus("movie-2"));
  h.element("sort-movies").click(); h.byFocus("sort-option-site").click();
  assert.equal(h.saved["soap4samsung.movies-sort"], "year");
  assert.equal(h.element("content").querySelector("button"), h.byFocus("movie-1"));
  h.byFocus("movie-1").click(); h.byFocus("movie-franchise").click();
  assert.match(h.element("section-summary").textContent, /Moon/);
  assert.equal(h.byFocus("movie-3"), undefined);
  h.element("catalog-reset").click();
  assert.ok(h.byFocus("movie-3"));
  assert.equal(h.requests.length, 3);
});
test("the franchise link from a favorite includes all installments without changing favorites", async function () {
  var h = await openFilms();
  h.byFocus("movie-1").click();
  h.byFocus("detail-favorite").click();
  pressBack(h);
  h.element("movies-filter").click();
  assert.equal(h.byFocus("movie-2"), undefined);
  h.byFocus("movie-1").click();
  h.byFocus("movie-franchise").click();
  assert.ok(h.byFocus("movie-2"));
  assert.equal(h.byFocus("movie-3"), undefined);
  assert.equal(h.saved["soap4samsung.movies-filter"], "all");
  h.element("movies-filter").click();
  assert.ok(h.byFocus("movie-1"));
  assert.equal(h.byFocus("movie-2"), undefined);
});
test("cancelled collections never overwrite the new choice and additional releases append without duplicates", async function () {
  var h = await openFilms();
  var cancelled = chooseCollection(h, "bookmarks");
  pressBack(h);
  var req = chooseCollection(h, "new");
  cancelled.reject({code: "SITE_AUTH_REQUIRED"}); await h.settle();
  assert.equal(h.element("login-view").hidden, true);
  req.resolve({ids: ["2"], next: 2}); await h.settle();
  h.key(40);
  assert.equal(h.document.activeElement, h.byFocus("more-movies"));
  h.byFocus("more-movies").click();
  var next = lastRequest(h, "collection");
  assert.equal(next.args.page, 2);
  next.resolve({ids: ["2", "3"], next: null}); await h.settle();
  assert.equal(h.document.activeElement, h.byFocus("movie-3"));
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
  assert.equal(h.byFocus("more-movies"), undefined);
  chooseCollection(h, "recommendations").reject({code: "TIMEOUT"}); await h.settle();
  assert.equal(h.element("content").querySelectorAll(".show-card").length, 2);
});
test("renewing the website retries just the requested collection without changing the catalog", async function () {
  var h = await openFilms();
  chooseCollection(h, "recommendations").reject({code: "SITE_AUTH_REQUIRED"}); await h.settle();
  submitLogin(h); lastRequest(h, "renew").resolve(); await h.settle();
  var retry = lastRequest(h, "collection");
  assert.equal(retry.args.name, "recommendations");
  retry.resolve({ids: ["3"]}); await h.settle();
  assert.equal(h.document.activeElement, h.byFocus("movie-3"));
  assert.equal(h.requests.filter(function (r) { return r.kind === "movies"; }).length, 1);
});

test("network diagnostics are manual, show the fastest recent result and share only after confirmation", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  assert.equal(h.element("network-value").textContent, "Soap4me");
  h.element("nav-settings").click();
  assert.equal(h.requests.length, 1);
  h.key(40);
  assert.equal(h.document.activeElement, h.byFocus("settings-profile"));
  h.key(39);
  assert.equal(h.document.activeElement, h.byFocus("speed-test"));
  h.key(37);
  assert.equal(h.document.activeElement, h.byFocus("settings-profile"));
  h.key(39);
  var sent = [];
  h.byFocus("speed-test").click();
  lastRequest(h, "speed-plan").resolve({servers: ["cdn-fi2", "cdn-d1", "cdn-r6"],
    submit: function (metrics) { sent.push(metrics.join(",")); return Promise.resolve(); }});
  await h.settle();
  lastRequest(h, "measure").resolve([{server: "cdn-fi2", mbps: 8, metric: "10.00"},
    {server: "cdn-d1", mbps: 0, metric: "0"}, {server: "cdn-r6", mbps: 21.3, metric: "26.63"}]);
  await h.settle();
  assert.match(h.element("network-value").textContent, /21,3 Мбит/);
  var send = h.byFocus("speed-submit");
  assert.equal(send.hidden, false);
  send.focus();
  h.key(13); h.key(13, {repeat: true}); h.release(13);
  assert.deepEqual(sent, []);
  h.byFocus("speed-test").focus(); send.focus();
  h.key(13); h.release(13);
  assert.deepEqual(sent, []);
  h.key(13); h.release(13); await h.settle();
  assert.deepEqual(sent, ["10.00,0,26.63"]);
  assert.equal(send.hidden, true);
  assert.equal(h.document.activeElement, h.byFocus("speed-test"));
  h.advance(900000);
  assert.equal(h.element("network-value").textContent, "Soap4me");
  h.emit("offline", {});
  assert.equal(h.element("network-value").textContent, "Нет связи");
});
test("Back cancels plan lookup, Home and leaving Settings stop the transfer, late speed results are ignored", async function () {
  var h = harness();
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-settings").click();
  var start = h.byFocus("speed-test");
  start.focus(); start.click();
  pressBack(h);
  lastRequest(h, "speed-plan").resolve({servers: ["cdn-fi2"]}); await h.settle();
  assert.equal(h.requests.length, 2);
  assert.equal(h.document.activeElement, start);
  for (var event of ["Home", "leave"]) {
    start.click(); lastRequest(h, "speed-plan").reject({code: "TIMEOUT"}); await h.settle();
    var req = lastRequest(h, "measure");
    assert.equal(req.args.length, 3);
    if (event === "Home") { h.document.hidden = true; h.emit("visibilitychange", {}); h.document.hidden = false; }
    else h.element("nav-my").click();
    req.resolve([{server: "cdn-fi2", mbps: 100, metric: "125.00"}]); await h.settle();
    assert.equal(h.element("network-value").textContent, "Soap4me");
  }
  assert.equal(h.timeline.filter(function (e) { return e.type === "cancel-measure"; }).length, 2);
});
test("a local-only test works without a website login and preview mock never requests a test", async function () {
  for (var mock of [false, true]) {
    var h = harness({mock: mock});
    h.requests[0].resolve(SHOWS); await h.settle();
    h.element("nav-settings").click(); h.byFocus("speed-test").click();
    if (mock) { assert.equal(h.requests.length, 1); continue; }
    lastRequest(h, "speed-plan").reject({code: "SITE_AUTH_REQUIRED"}); await h.settle();
    lastRequest(h, "measure").resolve([{server: "cdn-d1", mbps: 52.13, metric: "65.16"}]);
    await h.settle();
    assert.equal(h.byFocus("speed-submit").hidden, true);
    assert.equal(h.element("login-view").hidden, true);
    assert.match(h.element("network-value").textContent, /52,1/);
  }
});
test("settings expose just the last service node and discard it after sign-out", async function () {
  var h = await openFilms();
  h.byFocus("movie-1").click();
  h.byFocus("movie-play").click();
  lastRequest(h, "movie-play").resolve({stream: "https://cdn-r6.soap4youand.me/synthetic-path?example=fiction"});
  await h.settle();
  pressBack(h);
  h.element("nav-settings").click();
  var panel = h.element("content").querySelector(".speed-panel");
  assert.match(panel.textContent, /Сервер последнего видео · R6/);
  assert.doesNotMatch(panel.textContent, /https|synthetic-path|fiction/);
  h.byFocus("settings-logout").click(); h.byFocus("settings-logout").click();
  submitLogin(h);
  lastRequest(h, "login").resolve(); await h.settle();
  lastRequest(h, "family").resolve({active: {id: "0", name: "Без профиля"}}); await h.settle();
  h.element("nav-settings").click();
  assert.equal(h.element("content").querySelector(".video-server"), null);
});

async function openHoliday() {
  var h = harness({holiday: {1: [[1, 1], [1, 3], [2, 1]], 2: [[1, 2]], 3: [[1, 1]]}, random: function () { return 0; }});
  h.requests[0].resolve(SHOWS); await h.settle();
  h.element("nav-holiday").click();
  return h;
}
async function resolveHoliday(h, position) {
  lastRequest(h, "play").resolve({stream: "https://video.invalid/festive", start_from: position || 190});
  await h.settle();
}
test("holiday marathons span seasons without touching any local history or using the normal resume point", async function () {
  var h = await openHoliday();
  h.store().setWatched(media(1), true);
  var before = JSON.stringify(h.saved);
  assert.equal(h.document.activeElement, h.byFocus("holiday-mix"));
  assert.equal(h.byFocus("holiday-3"), undefined);
  assert.equal(h.requests.length, 1);
  h.key(40);
  var card = h.byFocus("holiday-1"); card.focus();
  h.key(13); h.release(13);
  var list = episodes(3).concat(episodes(1, 2));
  list[0].watched = 1;
  list[3].files[0].eid = 21;
  lastRequest(h, "episodes").resolve(list); await h.settle();
  for (var eid of [1, 3, 21]) {
    assert.equal(lastRequest(h, "play").args.file.eid, eid);
    await resolveHoliday(h);
    assert.equal(h.player.starts[h.player.starts.length - 1].start_from, 0);
    h.player.options.onProgress({positionMs: 200000, durationMs: 1200000, playedSinceSeekMs: 72000});
    h.player.stop(true, undefined, "ended"); await h.settle();
    assert.equal(JSON.stringify(h.saved), before);
  }
  assert.equal(h.requests.filter(function (r) { return r.kind === "episodes"; }).length, 1);
  assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 3);
  assert.equal(h.document.activeElement, card);
  assert.equal(h.element("holiday-next").hidden, true);
});
test("holiday shuffle requests only needed shows, skips missing audio and responds to Down and Back", async function () {
  var h = await openHoliday();
  var before = JSON.stringify(h.saved);
  h.byFocus("holiday-mix").click();
  var first = lastRequest(h, "episodes");
  assert.equal(String(first.args), "1");
  var list = episodes(3);
  list[2].files = [];
  first.resolve(list); await h.settle();
  var second = lastRequest(h, "episodes");
  assert.equal(String(second.args), "2");
  second.resolve(episodes(3)); await h.settle();
  assert.equal(lastRequest(h, "play").args.file.eid, 2);
  await resolveHoliday(h);
  assert.equal(h.element("holiday-next").hidden, false);
  h.key(40); h.release(40); await h.settle();
  assert.equal(lastRequest(h, "play").args.file.eid, 1);
  await resolveHoliday(h);
  pressBack(h);
  assert.equal(h.document.activeElement, h.byFocus("holiday-mix"));
  assert.equal(JSON.stringify(h.saved), before);
});
test("holiday picker starts at a selected episode and late loading never starts after cancellation", async function () {
  for (var action of ["cancel", "hide", "error", "back"]) {
    var h = await openHoliday();
    var before = JSON.stringify(h.saved);
    longPress(h, h.byFocus("holiday-1"));
    assert.match(h.byFocus("context-1").textContent, /серия 3/);
    h.byFocus("context-1").click();
    lastRequest(h, "episodes").resolve(episodes(3)); await h.settle();
    assert.equal(lastRequest(h, "play").args.file.eid, 3);
    if (action === "cancel") pressBack(h);
    if (action === "hide") { h.document.hidden = true; h.emit("visibilitychange", {}); }
    await resolveHoliday(h);
    if (action === "back") pressBack(h);
    if (action === "error") h.player.stop(true, "Synthetic error");
    assert.equal(h.player.active, false);
    assert.equal(h.player.starts.length, ["cancel","hide"].indexOf(action) === -1 ? 1 : 0);
    assert.equal(h.requests.filter(function (r) { return r.kind === "play"; }).length, 1);
    assert.equal(JSON.stringify(h.saved), before);
  }
});
test("holiday page handles first import, removed favorites and an empty collection", async function () {
  var h = harness({holiday: {1: [[1, 2]]}});
  h.element("nav-holiday").click();
  assert.equal(h.byFocus("holiday-1"), undefined);
  h.requests[0].resolve(SHOWS); await h.settle();
  assert.ok(h.byFocus("holiday-1"));
  h.element("nav-my").click();
  longPress(h, h.byFocus("show-1"));
  h.byFocus("context-0").click();
  h.element("nav-holiday").click();
  assert.equal(h.byFocus("holiday-1"), undefined);
  assert.equal(h.byFocus("holiday-mix").textContent, "Открыть сериалы");
});

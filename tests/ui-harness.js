"use strict";
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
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
  Api.prototype._request = function (method, path) { return request(path); };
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
    clearTimeout: function (timer) { if (timer) timer.active = false; }, Date: class extends Date { static now() { return now; } },
    localStorage: {getItem: function (key) { return saved[key] || null; }, setItem: function (key, value) { if (options.writeError) throw new Error("Storage unavailable"); saved[key] = value; timeline.push({type: "write", key: key, value: value}); }, removeItem: function (key) { delete saved[key]; }},
    tizen: {application: {getCurrentApplication: function () { return {exit: function () { exits++; }}; }}}
  };
  Object.defineProperty(context.localStorage, "length", {get: function () { return Object.keys(saved).length; }});
  context.localStorage.key = function (index) { return Object.keys(saved)[index]; };
  if (options.random) context.Math = Object.assign(Object.create(Math), {random: options.random});
  context.window = context;
  ["catalog.js", "store.js", "keyboard.js", "diagnostics.js", "holiday.js", "appearance.js", "home.js", "folders.js", "channels.js", "rewatch.js", "channels-view.js", "playback.js", "main.js"].forEach(function (file) {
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

function lastRequest(h, kind) {
  var req = h.requests[h.requests.length - 1];
  assert.equal(req.kind, kind);
  return req;
}

module.exports = {harness, SHOWS, episodes, openDetail, startEpisode, pressBack, longPress, lastRequest, localData, media};

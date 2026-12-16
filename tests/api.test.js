"use strict";
var assert = require("node:assert/strict");
var crypto = require("node:crypto");
var test = require("node:test");
var SoapApi = require("../app/api.js");

function fakeTransport(t, responses) {
  var previous = global.XMLHttpRequest;
  var requests = [];
  global.XMLHttpRequest = function () {
    this.headers = {};
    requests.push(this);
  };
  global.XMLHttpRequest.prototype.open = function (method, url, async) {
    this.method = method;
    this.url = url;
    this.async = async;
  };
  global.XMLHttpRequest.prototype.setRequestHeader = function (key, value) { this.headers[key] = value; };
  global.XMLHttpRequest.prototype.send = function (body) {
    this.body = body;
    var next = responses.shift();
    assert.ok(next, "Unexpected API request");
    this.status = next.status === undefined ? 200 : next.status;
    this.responseText = next.raw === undefined ? JSON.stringify(next.body) : next.raw;
    if (next.throw) throw new Error(next.throw);
    if (next.defer) return;
    if (next.event) this[next.event]();
    else this.onload();
  };
  t.after(function () {
    global.XMLHttpRequest = previous;
    assert.equal(responses.length, 0, "Not all expected requests were sent");
  });
  return requests;
}

test("MD5 follows standard vectors and UTF-8, including multi-block padding", function () {
  var known = [
    ["", "d41d8cd98f00b204e9800998ecf8427e"],
    ["a", "0cc175b9c0f1b6a831c399e269772661"],
    ["abc", "900150983cd24fb0d6963f7d28e17f72"],
    ["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
    ["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"]
  ];
  known.forEach(function (vector) { assert.equal(SoapApi.md5(vector[0]), vector[1]); });
  ["Русский сериал 📺", "unpaired\ud800surrogate", "x".repeat(55), "x".repeat(56), "x".repeat(63), "x".repeat(64), "x".repeat(1000)].forEach(function (value) {
    assert.equal(SoapApi.md5(value), crypto.createHash("md5").update(value, "utf8").digest("hex"));
  });
});

test("Russian selection prefers dubbed 4K, then FullHD, 720p and SD", function () {
  function file(eid, quality, translate) { return {eid: eid, hash: "fixture-hash", quality: quality, translate: translate}; }
  var original = file("orig", 3, 1);
  var subtitles = file("subs", 3, 3);
  var russianSd = file("sd", "1", 4);
  var russianHd = file("hd", "2", "4");
  var russianFullHd = file("full", "3", 4);
  var russian4k = file("4k", "4", 4);
  assert.equal(SoapApi.chooseRussianFile([original, subtitles]), null);
  assert.equal(SoapApi.chooseRussianFile([russian4k, original, russianFullHd, russianHd]), russian4k);
  assert.equal(SoapApi.chooseRussianFile([russianSd, russianHd, russianFullHd, russian4k]), russian4k);
  assert.equal(SoapApi.chooseRussianFile([original, russianHd, russianSd, russianFullHd]), russianFullHd);
  assert.equal(SoapApi.chooseRussianFile([file("original4k", 4, 1), russianSd, russianHd]), russianHd);
  assert.equal(SoapApi.chooseRussianFile([original, russianSd]), russianSd);
  assert.equal(SoapApi.chooseRussianFile([original, russian4k]), russian4k);
  assert.equal(SoapApi.chooseRussianFile([null, {translate: 4}, file("unknown", "8", 4)]), null);
  assert.equal(SoapApi.chooseRussianFile(null), null);
});

test("normalizes the observed flat response, preserves files and attaches season covers", function () {
  var files = [{eid: "123", hash: "fixture", quality: "3", translate: 4}];
  var cover = {season: "2", small: "https://example.invalid/cover.jpg", big: "https://example.invalid/cover-big.jpg"};
  var response = {episodes: [
    {title_ru: "Финал", season: "2", episode: "10", watched: 1, start_from: 120, files: files},
    {title_ru: "Начало", season: "1", episode: "1", files: []},
    {title_ru: "Вторая", season: "2", episode: "2"},
    {title_ru: "Спецвыпуск", season: "0", episode: "1", files: []}
  ], covers: [cover]};
  var output = new SoapApi().normalizeEpisodes(response);
  assert.deepEqual(output.map(function (e) { return e.season + ":" + e.episode; }), ["0:1", "1:1", "2:2", "2:10"]);
  assert.equal(output[3].covers, cover);
  assert.deepEqual(output[3].files, files);
  assert.equal(output[3].start_from, 120);
  assert.equal(output[3].watched, 1);
  assert.deepEqual(output[2].files, []);
  assert.equal(response.episodes[0].covers, undefined, "Source objects are not mutated");
  assert.notEqual(output[3].files, files);
  assert.deepEqual(SoapApi.normalizeEpisodes({episodes: []}), []);
  assert.deepEqual(SoapApi.normalizeEpisodes(null), []);
  assert.deepEqual(SoapApi.normalizeEpisodes([null, {season: "1", episode: "1", files: []}]).length, 1);
});

test("login sends an encoded form with cookies, then authenticates catalog and playback requests", async function (t) {
  var token = "fixture-session-token";
  var my = [{sid: "425", title_ru: "Сериал", covers: {small: "https://example.invalid/cover.jpg"}}];
  var all = [{sid: "426", title_ru: "Другой сериал"}];
  var episodes = {episodes: [{season: "1", episode: "1", files: []}], covers: []};
  var playback = {ok: 1, stream: "https://example.invalid/video.mp4?secret=fixture", start_from: 0};
  var requests = fakeTransport(t, [
    {body: {ok: 1, token: token}}, {raw: '<form action="/logout" method="post"></form>'},
    {body: {logged: 1}}, {body: my}, {body: all}, {body: episodes}, {body: playback}
  ]);
  var api = new SoapApi({baseUrl: "/api/", token: "old-token"});
  await api.login(" user+name ", "p&= пар оль");
  assert.equal(api.getToken(), token);
  assert.equal(requests[0].url, "/api/auth/");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].headers["X-API-TOKEN"], undefined);
  assert.equal(requests[0].body, "login=user%2Bname&password=p%26%3D%20%D0%BF%D0%B0%D1%80%20%D0%BE%D0%BB%D1%8C");
  assert.equal(requests[1].url, "/site/login/");
  assert.equal(requests[1].body, requests[0].body);
  assert.equal(requests[1].headers["X-API-TOKEN"], undefined, "Website login uses its own cookie, not the API token");
  await api.checkAuth();
  assert.deepEqual(await api.getMyShows(), my);
  assert.deepEqual(await api.getAllShows(), all);
  assert.deepEqual(await api.getEpisodes("425"), episodes);
  assert.deepEqual(await api.getPlayback("425", {eid: "123", hash: "source-hash", translate: 4, quality: 3}), playback);
  requests.forEach(function (request, i) {
    assert.equal(request.withCredentials, true, "Session cookie is required by Soap4me");
    assert.equal(request.timeout, 20000);
    assert.equal(request.async, true);
    if (i > 1) assert.equal(request.headers["X-API-TOKEN"], token);
  });
  assert.deepEqual(requests.slice(2).map(function (r) { return r.url; }), ["/api/auth/check/", "/api/soap/my/", "/api/soap/", "/api/episodes/425/", "/api/play/episode/123/"]);
  var expectedHash = crypto.createHash("md5").update(token + "123425source-hash").digest("hex");
  assert.equal(requests[6].body, "eid=123&hash=" + expectedHash);
  assert.equal(requests[6].body.includes(token), false);
});

test("authentication failures are actionable and never expose response secrets", async function (t) {
  var requests = fakeTransport(t, [
    {status: 401, body: {ok: 0, code: 401, msg: "secret-token https://example.invalid/private"}},
    {body: {ok: 0, code: 401, msg: "secret-token"}},
    {body: {logged: 0, loged: 0}},
    {body: {ok: 0, msg: "secret-password"}}
  ]);
  var api = new SoapApi({token: "fixture"});
  for (var action of [function () { return api.getMyShows(); }, function () { return api.getAllShows(); }, function () { return api.checkAuth(); }, function () { return api.login("name", "secret-password"); }]) {
    await assert.rejects(action, function (error) {
      assert.equal(error.name, "SoapApiError");
      assert.equal(error.code, "AUTH_REQUIRED");
      assert.doesNotMatch(error.message, /secret|example\.invalid/);
      return true;
    });
  }
  assert.equal(api.getToken(), "fixture", "Failed login must not store an invalid token");
  assert.deepEqual(requests.map(function (request) { return request.url; }), [
    "https://api.soap4youand.me/v2/soap/my/",
    "https://api.soap4youand.me/v2/soap/",
    "https://api.soap4youand.me/v2/auth/check/",
    "https://api.soap4youand.me/v2/auth/"
  ]);
});

test("network, timeout, HTTP and malformed responses produce sanitized errors", async function (t) {
  fakeTransport(t, [
    {event: "onerror"}, {event: "ontimeout"},
    {status: 503, raw: "https://example.invalid/private?token=secret"},
    {raw: "not json secret"}, {body: {unexpected: "secret"}},
    {body: {ok: 0, msg: "secret"}},
    {throw: "Browser error with token=secret"}
  ]);
  var api = new SoapApi({token: "fixture"});
  for (var code of ["NETWORK_ERROR", "TIMEOUT", "HTTP_ERROR", "INVALID_RESPONSE", "INVALID_RESPONSE", "API_ERROR", "NETWORK_ERROR"]) {
    await assert.rejects(function () { return api.getMyShows(); }, function (error) {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /secret|example\.invalid/);
      return true;
    });
  }
});

test("invalid inputs and missing session are rejected before a network request", async function (t) {
  var requests = fakeTransport(t, []);
  var api = new SoapApi();
  await assert.rejects(api.getMyShows(), {code: "AUTH_REQUIRED", status: 401});
  await assert.rejects(api.login("", "password"), {code: "BAD_INPUT"});
  await assert.rejects(api.getEpisodes(null), {code: "BAD_INPUT"});
  await assert.rejects(api.getPlayback("425", {}), {code: "BAD_INPUT"});
  assert.equal(requests.length, 0);
});

test("family profiles use normalized identifiers, short names and the authenticated API", async function (t) {
  var family = [
    {fid: "007", name: "  Фантастика  ", extra: "private-fixture"},
    {fid: 7, name: "Повтор"}, {fid: 14, name: "А".repeat(75)},
    {fid: 0, name: "Недопустимый"}, {fid: 3, name: "  "}, null,
    {fid: "7/8", name: "Испорченный"}, {fid: 8, name: {}}
  ];
  var requests = fakeTransport(t, [
    {body: {family: family, selected: {fid: "007"}}},
    {body: {ok: 1}}, {body: {ok: "1"}},
    {body: {family: [], selected: null}},
    {body: {ok: 1}}
  ]);
  var api = new SoapApi({baseUrl: "/api", token: "fixture-api"});
  var result = await api.getProfiles();
  var base = {id: "0", name: "Без профиля"};
  var selected = {id: "7", name: "Фантастика"};
  assert.deepEqual(result, {profiles: [base, selected, {id: "14", name: "А".repeat(60)}], active: selected});
  await api.selectProfile("0014");
  await api.selectProfile(0);
  assert.deepEqual(await api.getProfiles(), {profiles: [base], active: base});
  await api.savePosition(31, 129);
  assert.deepEqual(requests.map(function (r) { return [r.method, r.url, r.body]; }), [
    ["GET", "/api/family/", null],
    ["POST", "/api/family/set/14/", "fid=14"],
    ["POST", "/api/family/unset", ""],
    ["GET", "/api/family/", null],
    ["POST", "/api/play/episode/31/savets/", "eid=31&time=129"]
  ]);
  requests.forEach(function (r) {
    assert.equal(r.withCredentials, true);
    assert.equal(r.headers["X-API-TOKEN"], "fixture-api");
    assert.equal(r.headers["X-Soap-Site-Token"], undefined);
    assert.equal(r.headers["X-User-Agent"], undefined);
  });
});

test("invalid family and episode timestamp parameters never leave the device", async function (t) {
  var requests = fakeTransport(t, []);
  var api = new SoapApi({token: "fixture-api"});
  for (var value of [null, true, false, {}, [7], "", -1, 0.4, Infinity, NaN, "7/8", "1e2", "9007199254740992"]) {
    await assert.rejects(api.getMoviePlayback(1, value), {code: "PROFILE_ERROR"});
    await assert.rejects(api.selectProfile(value), {code: "PROFILE_ERROR"});
    await assert.rejects(api.savePosition(value, 120), {code: "BAD_INPUT"});
    await assert.rejects(api.savePosition(31, value), {code: "BAD_INPUT"});
  }
  await assert.rejects(api.savePosition(0, 120), {code: "BAD_INPUT"});
  await assert.rejects(api.savePosition(31, 0), {code: "BAD_INPUT"});
  await assert.rejects(api.selectProfile(), {code: "PROFILE_ERROR"});
  api.setToken("");
  await assert.rejects(api.getProfiles(), {code: "AUTH_REQUIRED"});
  await assert.rejects(api.selectProfile(4), {code: "AUTH_REQUIRED"});
  await assert.rejects(api.savePosition(31, 120), {code: "AUTH_REQUIRED"});
  await assert.rejects(api.getMoviePlayback(1, 4), {code: "AUTH_REQUIRED"});
  assert.equal(requests.length, 0);
});

test("unrecognized active profiles and failed writes surface sanitized errors without retries", async function (t) {
  var family = [{fid: "7", name: "private-fixture"}];
  var requests = fakeTransport(t, [
    {body: {family: {}, selected: null}},
    {body: {family: family, selected: {fid: 9}}},
    {body: {family: family, selected: {fid: [7]}}},
    {body: {family: family}},
    {body: {message: "private-fixture"}},
    {status: 401, body: {msg: "private-fixture"}},
    {body: {msg: "private-fixture"}},
    {body: {ok: 0, msg: "private-fixture"}},
    {event: "ontimeout"}
  ]);
  var api = new SoapApi({token: "private-api"});
  for (var i = 0; i < 4; i++) await assert.rejects(api.getProfiles(), {code: "PROFILE_ERROR"});
  await assert.rejects(api.selectProfile(7), {code: "PROFILE_ERROR"});
  await assert.rejects(api.selectProfile(7), {code: "AUTH_REQUIRED"});
  for (var code of ["API_ERROR", "API_ERROR", "TIMEOUT"]) {
    await assert.rejects(api.savePosition(31, 120), function (error) {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /private|fixture/);
      return true;
    });
  }
  assert.equal(requests.length, 9);
});

function moviePage(mid, stream) {
  return '<form action="/logout" method="post" id="exit"></form><script>' +
    'window.movieFixtureExecuted = true; cache["movie_player_' + mid + '"] = new Playerjs({' +
    'id:"movie_player_' + mid + '", file:' + JSON.stringify(stream) + ', title:"Фильм (2025)",' +
    'hlsconfig:{debug:false,maxBufferSize:60 * 1000 * 1000}});</script>';
}

var russianManifest = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio0",NAME="Русский",LANGUAGE="ru",DEFAULT=YES,URI="index-f1-a1.m3u8"\n' +
  '#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x800,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"\nindex-f5-v1.m3u8\n';

test("movies use their own IDs, fresh authenticated website pages and credential-free Russian HLS", async function (t) {
  var firstStream = "https://cdn-test.soap4youand.me/hls/fixture-one/master.m3u8";
  var secondStream = "https://cdn-test.soap4youand.me/hls/fixture-two/master.m3u8";
  var movies = [{id: "298", title: "Фильм", year: "2025", covers: {small: "/cover.jpg"}}];
  var requests = fakeTransport(t, [
    {body: movies}, {raw: moviePage(298, firstStream)}, {raw: russianManifest}, {raw: russianManifest},
    {raw: moviePage(298, secondStream)}, {raw: russianManifest}, {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-token", siteBaseUrl: "/site"});
  assert.deepEqual(await api.getMovies(), movies);
  assert.deepEqual(await api.getMoviePlayback("298"), {ok: 1, stream: firstStream.replace("master.m3u8", "master-f5-v1-f1-a1.m3u8"), start_from: 0, title: "Фильм (2025)", audioLanguage: "ru", hlsBitrate: 8000000, quality: 3, qualities: [3]});
  assert.equal((await api.getMoviePlayback(298)).stream, secondStream.replace("master.m3u8", "master-f5-v1-f1-a1.m3u8"), "Each play fetches a new signed address");
  assert.equal(global.movieFixtureExecuted, undefined, "Website HTML and JavaScript must never execute");
  assert.equal(requests[0].url, "https://api.soap4youand.me/v2/movies/");
  [1, 4].forEach(function (i) {
    assert.equal(requests[i].url, "/site/movies/298/");
    assert.equal(requests[i].withCredentials, true);
    assert.equal(requests[i].headers["X-API-TOKEN"], undefined);
  });
  [2, 3, 5, 6].forEach(function (i) {
    assert.equal(requests[i].withCredentials, false, "Do not send account cookies to the CDN");
    assert.equal(requests[i].headers["X-API-TOKEN"], undefined);
    assert.equal(requests[i].body, null);
  });
});

var websiteToken = '<div data:token="fixture-site_4" id="token"></div>';
var familyGate = '<div class="chooser" id = "family"></div>' + websiteToken;
function familyMovie(mid) {
  return '<a class="header profile-link selected"></a>' + websiteToken +
    moviePage(mid, "https://cdn-test.soap4youand.me/hls/fixture-" + mid + "/master.m3u8");
}
function nextTurn() { return new Promise(function (resolve) { setImmediate(resolve); }); }

test("website family chooser uses its own token once and keeps both credentials off the CDN", async function (t) {
  var requests = fakeTransport(t, [
    {raw: familyGate}, {body: {ok: 1}}, {raw: familyMovie(21)}, {raw: russianManifest}, {raw: russianManifest},
    {raw: familyMovie(22)}, {raw: russianManifest}, {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  assert.equal((await api.getMoviePlayback(21, "007")).hlsBitrate, 8000000);
  assert.equal((await api.getMoviePlayback(22, 7)).ok, 1);
  assert.equal(requests.length, 8);
  assert.deepEqual(requests.filter(function (r) { return r.withCredentials; }).map(function (r) {
    return [r.method, r.url, r.body];
  }), [
    ["GET", "https://soap4youand.me/movies/21/", null],
    ["POST", "https://soap4youand.me/api/v2/family/set/7/", "fid=7"],
    ["GET", "https://soap4youand.me/movies/21/", null],
    ["GET", "https://soap4youand.me/movies/22/", null]
  ]);
  requests.forEach(function (r, index) {
    assert.equal(r.headers["X-API-TOKEN"], index === 1 ? "fixture-site_4" : undefined);
    assert.equal(r.headers["X-Soap-Site-Token"], undefined);
    assert.equal(r.headers["X-User-Agent"], index === 1 ? "browser: public v0.3" : undefined);
    if (r.url.startsWith("https://cdn-")) assert.equal(r.withCredentials, false);
  });
  assert.equal(api.getToken(), "fixture-api");
  assert.equal(global.movieFixtureExecuted, undefined);
});

test("preview routes family changes separately from the API, including unsetting a profile", async function (t) {
  var requests = fakeTransport(t, [
    {raw: familyMovie(31)}, {body: {ok: 1}}, {raw: familyMovie(31)}, {raw: russianManifest}, {raw: russianManifest},
    {body: {ok: 1}},
    {raw: familyMovie(32)}, {body: {ok: 1}}, {raw: familyMovie(32)}, {raw: russianManifest}, {raw: russianManifest},
    {raw: familyMovie(33)}, {body: {ok: 1}}, {raw: familyMovie(33)}, {raw: russianManifest}, {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-api", baseUrl: "/api/v2"});
  await api.getMoviePlayback(31, 8);
  await api.selectProfile(0);
  await api.getMoviePlayback(32);
  api.setToken("fixture-other-account");
  await api.getMoviePlayback(33, "0");
  var posts = requests.filter(function (r) { return r.method === "POST"; });
  assert.deepEqual(posts.map(function (r) { return [r.url, r.body]; }), [
    ["/site/api/v2/family/set/8/", "fid=8"],
    ["/api/v2/family/unset", ""],
    ["/site/api/v2/family/unset", ""],
    ["/site/api/v2/family/unset", ""]
  ]);
  requests.forEach(function (r) {
    var websitePost = r.method === "POST" && r.url.startsWith("/site/");
    assert.equal(r.headers["X-API-TOKEN"], r === posts[1] ? "fixture-api" : undefined);
    assert.equal(r.headers["X-Soap-Site-Token"], websitePost ? "fixture-site_4" : undefined);
    assert.equal(r.withCredentials, !r.url.startsWith("https://cdn-"));
  });
});

test("similar HTML attributes do not trigger the website chooser", async function (t) {
  var html = '<div data-id="family" data-class="profile-link"></div><a class="profile-link-disabled"></a>' +
    moviePage(7, "https://cdn-test.soap4youand.me/hls/fixture-7/master.m3u8");
  var requests = fakeTransport(t, [{raw: html}, {raw: russianManifest}, {raw: russianManifest}]);
  var result = await new SoapApi({token: "fixture-api"}).getMoviePlayback(7, 1);
  assert.equal(result.ok, 1);
  assert.ok(requests.every(function (r) { return r.method === "GET"; }));
});

test("a recurring family chooser stops after one retry and errors cannot expose page data", async function (t) {
  var requests = fakeTransport(t, [
    {raw: '<div id="family"></div><div data-id="token" data:token="private"></div>'},
    {raw: '<div id="family"></div><div id="token" data:token="private/invalid"></div>'},
    {raw: familyGate}, {raw: "private-fixture"},
    {raw: familyGate}, {body: {ok: 0, msg: "private-fixture"}},
    {raw: familyGate}, {status: 403, raw: "private-fixture"},
    {raw: familyGate}, {body: {ok: 1}}, {raw: familyGate}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  for (var code of ["PROFILE_ERROR", "PROFILE_ERROR", "PROFILE_ERROR", "PROFILE_ERROR", "SITE_AUTH_REQUIRED", "PROFILE_ERROR"]) {
    await assert.rejects(api.getMoviePlayback(12, 4), function (error) {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /fixture|private|https?:|token/);
      return true;
    });
  }
  assert.equal(requests.length, 11);
  assert.equal(requests.filter(function (r) { return r.method === "POST"; }).length, 4);
  assert.ok(requests.every(function (r) { return r.withCredentials; }), "No CDN fallback on a failed profile selection");
});

test("the site profile cache updates only after the chooser has actually closed", async function (t) {
  var requests = fakeTransport(t, [
    {raw: familyGate}, {body: {ok: 1}}, {raw: familyGate},
    {raw: familyMovie(14)}, {body: {ok: 1}}, {raw: familyMovie(14)}, {raw: russianManifest}, {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  await assert.rejects(api.getMoviePlayback(14, 7), {code: "PROFILE_ERROR"});
  assert.equal(requests.length, 3);
  assert.equal((await api.getMoviePlayback(14, 7)).ok, 1);
  assert.equal(requests.filter(function (r) { return r.method === "POST"; }).length, 2);
});

test("concurrent movies serialize website selection through the retry, then fetch HLS independently", async function (t) {
  var requests = fakeTransport(t, [
    {raw: familyGate}, {body: {ok: 1}, defer: true}, {raw: familyMovie(12), defer: true},
    {raw: russianManifest, defer: true},
    {raw: familyMovie(13)}, {raw: russianManifest}, {raw: russianManifest},
    {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-api", siteBaseUrl: "/site"});
  var first = api.getMoviePlayback(12, 7);
  var second = api.getMoviePlayback(13, 7);
  await nextTurn();
  assert.deepEqual(requests.map(function (r) { return r.url; }), ["/site/movies/12/", "/site/api/v2/family/set/7/"]);
  requests[1].onload();
  await nextTurn();
  assert.equal(requests.length, 3, "The second movie waits for the page to reload");
  assert.equal(requests[2].url, "/site/movies/12/");
  requests[2].onload();
  await nextTurn();
  assert.equal(requests.length, 7, "The second movie does not wait for the first CDN");
  assert.equal(requests[4].url, "/site/movies/13/");
  assert.equal((await second).ok, 1);
  requests[3].onload();
  assert.equal((await first).ok, 1);
  assert.equal(requests.filter(function (r) { return r.method === "POST"; }).length, 1);
});

test("failed site selection releases the queue for the next requested profile", async function (t) {
  var requests = fakeTransport(t, [
    {raw: familyGate}, {event: "ontimeout"},
    {raw: familyGate}, {body: {ok: 1}}, {raw: familyMovie(2)}, {raw: russianManifest}, {raw: russianManifest}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  var failed = assert.rejects(api.getMoviePlayback(1, 7), {code: "TIMEOUT"});
  var next = api.getMoviePlayback(2, 8);
  await failed;
  assert.equal((await next).ok, 1);
  assert.deepEqual(requests.filter(function (r) { return r.method === "POST"; }).map(function (r) { return r.body; }), ["fid=7", "fid=8"]);
});

test("changing account cancels stale website GETs and queued movies before they can fetch HLS", async function (t) {
  var page = moviePage(42, "https://cdn-test.soap4youand.me/hls/fixture-42/master.m3u8");
  var requests = fakeTransport(t, [
    {raw: page, defer: true},
    {raw: familyGate}, {body: {ok: 1}}, {raw: page, defer: true}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  for (var index of [0, 3]) {
    var first = assert.rejects(api.getMoviePlayback(42, 4), {code: "ABORTED"});
    var queued = assert.rejects(api.getMoviePlayback(43, 4), {code: "ABORTED"});
    await nextTurn();
    assert.equal(requests.length, index + 1);
    api.setToken("fixture-next-" + index);
    requests[index].onload();
    await Promise.all([first, queued]);
  }
  assert.equal(requests.length, 4);
});

test("website renewal checks the current account and keeps the existing API login", async function (t) {
  var requests = fakeTransport(t, [
    {body: {logged: 1, login: "Demo"}},
    {raw: familyGate + '<form action="/logout/" method="post"></form>'}
  ]);
  var api = new SoapApi({baseUrl: "/api", token: "fixture-api"});
  await api.renewWebsite(" dEMo ", "site only&fixture");
  assert.equal(api.getToken(), "fixture-api");
  assert.deepEqual(requests.map(function (r) { return [r.method, r.url, r.body]; }), [
    ["GET", "/api/auth/check/", null],
    ["POST", "/site/login/", "login=dEMo&password=site%20only%26fixture"]
  ]);
  assert.equal(requests[0].headers["X-API-TOKEN"], "fixture-api");
  assert.equal(requests[1].headers["X-API-TOKEN"], undefined);
  assert.equal(requests[1].headers["X-Soap-Site-Token"], undefined);
  assert.equal(requests[1].withCredentials, true);
});

test("website renewal rejects a different account and login pages without repeating the password", async function (t) {
  var requests = fakeTransport(t, [
    {body: {logged: 1, login: "other"}},
    {body: {loged: 1}},
    {body: {logged: 0}},
    {body: {logged: 1, login: "demo"}},
    {raw: '<form action="/login/">private-fixture</form>'}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  for (var code of ["WRONG_ACCOUNT", "WRONG_ACCOUNT", "AUTH_REQUIRED", "SITE_AUTH_REQUIRED"]) {
    await assert.rejects(api.renewWebsite("demo", "private-fixture"), function (error) {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /fixture|other|demo|private/);
      return true;
    });
  }
  assert.equal(requests.filter(function (r) { return r.method === "POST"; }).length, 1);
  assert.equal(requests.length, 5);
  assert.equal(api.getToken(), "fixture-api");
});

test("website renewal rejects bad input locally and aborts when either response belongs to an old session", async function (t) {
  var account = {logged: 1, login: "demo"};
  var requests = fakeTransport(t, [
    {body: account, defer: true},
    {body: account}, {raw: '<form action="/logout"></form>', defer: true}
  ]);
  var api = new SoapApi({token: "fixture-api"});
  for (var pair of [[{}, "fixture"], ["   ", "fixture"], ["demo", ""], ["demo", true]]) {
    await assert.rejects(api.renewWebsite(pair[0], pair[1]), {code: "BAD_INPUT"});
  }
  assert.equal(requests.length, 0);
  for (var index of [0, 2]) {
    var pending = assert.rejects(api.renewWebsite("demo", "fixture"), {code: "ABORTED"});
    await nextTurn();
    assert.equal(requests.length, index + 1);
    api.setToken("fixture-next-" + index);
    requests[index].onload();
    await pending;
    assert.equal(requests.length, index + 1);
    assert.equal(api.getToken(), "fixture-next-" + index);
  }
});

test("missing website session requests reauthentication while an unavailable movie does not", async function (t) {
  fakeTransport(t, [
    {raw: '<html><a href="/login/">Войти</a></html>'},
    {status: 403, raw: "private-details"},
    {raw: '<form action="/logout" method="post"></form><p>Нет видео</p>'}
  ]);
  var api = new SoapApi({token: "fixture-token"});
  await assert.rejects(api.getMoviePlayback(298), {code: "SITE_AUTH_REQUIRED"});
  await assert.rejects(api.getMoviePlayback(298), {code: "SITE_AUTH_REQUIRED"});
  await assert.rejects(api.getMoviePlayback(298), {code: "INVALID_RESPONSE"});
});

test("movie parsing accepts JSON escaping and refuses foreign hosts, unsafe schemes and wrong IDs", async function (t) {
  var escaped = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8").replace(/https:\/\//g, "https:\\/\\/");
  var invalidUrls = [
    "http://cdn-test.soap4youand.me/hls/fixture/master.m3u8",
    "https://cdn-test.soap4youand.me.attacker.invalid/hls/fixture/master.m3u8",
    "https://attacker.invalid/hls/fixture/master.m3u8",
    "https://user:private@cdn-test.soap4youand.me/hls/fixture/master.m3u8",
    "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8#private",
    "javascript:alert('private')",
    "https://cdn-test.soap4youand.me/private-not-a-manifest"
  ];
  var responses = [{raw: escaped}, {raw: russianManifest}, {raw: russianManifest}].concat(invalidUrls.map(function (url) { return {raw: moviePage(298, url)}; }));
  responses.push({raw: moviePage(299, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8")});
  var requests = fakeTransport(t, responses);
  var api = new SoapApi({token: "fixture-token"});
  assert.equal((await api.getMoviePlayback(298)).ok, 1);
  for (var i = 0; i < invalidUrls.length + 1; i++) {
    await assert.rejects(api.getMoviePlayback(298), function (error) {
      assert.equal(error.code, "INVALID_RESPONSE");
      assert.doesNotMatch(error.message, /private|attacker|javascript|https?:/);
      return true;
    });
  }
  assert.equal(requests.filter(function (request) { return !request.withCredentials; }).length, 2, "Invalid destinations are rejected before fetching");
});

test("Russian subtitles do not qualify as Russian audio and malformed manifests are rejected", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  fakeTransport(t, [
    {raw: page}, {raw: '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio0",LANGUAGE="en",NAME="English"\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="audio0",LANGUAGE="ru",NAME="Русский"\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"\nvideo.m3u8\n'},
    {raw: page}, {raw: '<html>private-stream-error</html>'}
  ]);
  var api = new SoapApi({token: "fixture-token"});
  await assert.rejects(api.getMoviePlayback(298), {code: "NO_RUSSIAN_AUDIO"});
  await assert.rejects(api.getMoviePlayback(298), {code: "INVALID_RESPONSE"});
});

test("website outage during companion login preserves a successful API session", async function (t) {
  var requests = fakeTransport(t, [
    {body: {ok: 1, token: "new-fixture-token"}}, {event: "ontimeout"}, {body: []}
  ]);
  var api = new SoapApi();
  await api.login("fixture-login", "fixture-password");
  assert.equal(api.getToken(), "new-fixture-token");
  assert.deepEqual(await api.getMyShows(), []);
  assert.equal(requests[1].url, "https://soap4youand.me/login/");
  assert.equal(requests[1].headers["X-API-TOKEN"], undefined);
});

test("invalid movie IDs cannot trigger website or CDN requests", async function (t) {
  var requests = fakeTransport(t, []);
  var api = new SoapApi({token: "fixture-token"});
  for (var mid of [null, undefined, "", 0, -1, 1.5, "298/../login", true, {}]) {
    await assert.rejects(api.getMoviePlayback(mid), {code: "BAD_INPUT"});
  }
  assert.equal(requests.length, 0);
});

function movieManifest(variants, media) {
  return '#EXTM3U\n' + (media || '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio0",NAME="Русский, дубляж",LANGUAGE="ru",DEFAULT=YES,URI="index-f1-a1.m3u8"') + '\n' +
    variants.map(function (attributes) { return '#EXT-X-STREAM-INF:' + attributes + '\nindex-f5-v1.m3u8'; }).join('\n') + '\n';
}

test("mixed HLS selects the largest Russian AVC picture through 4K with bitrate tie-break", async function (t) {
  var stream = "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8";
  var manifest = movieManifest([
    'BANDWIDTH=26000000,RESOLUTION=3840x2160,CODECS="hvc1.1.6.L150.B0,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=20000000,RESOLUTION=3840x2160,CODECS="avc1.640033,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=21000000,RESOLUTION=3840x2160,CODECS="avc3.640033,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=18000000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=8000000,RESOLUTION=1920x1040,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=8235989,RESOLUTION=1920x1040,CODECS="avc3.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=15000000,RESOLUTION=1920x1080,CODECS="hev1.1.6.L120.B0,mp4a.40.2",AUDIO="audio0"'
  ]);
  var filtered = movieManifest(['BANDWIDTH=21000000,RESOLUTION=3840x2160,CODECS="avc3.640033,mp4a.40.2",AUDIO="audio0"']);
  fakeTransport(t, [{raw: moviePage(12, stream)}, {raw: manifest}, {raw: filtered}]);
  var result = await new SoapApi({token: "fixture"}).getMoviePlayback(12);
  assert.equal(result.hlsBitrate, 21000000);
  assert.equal(result.stream, stream.replace("master.m3u8", "master-f5-v1-f1-a1.m3u8"), "Use a filtered master, including external Russian audio");
});

test("Russian audio must belong to the chosen variant's AUDIO group", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var media = '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="ru-group",LANGUAGE="ru",NAME="Русский",URI="index-f1-a1.m3u8"\n' +
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="en-group",LANGUAGE="en",NAME="English",URI="index-f2-a1.m3u8"';
  var unrelated = movieManifest([
    'BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="en-group"'
  ], media);
  var matched = movieManifest([
    'BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="en-group"',
    'BANDWIDTH=3500000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="ru-group"'
  ], media);
  var filtered = movieManifest(['BANDWIDTH=3500000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="ru-group"'], media.split('\n')[0]);
  fakeTransport(t, [{raw: page}, {raw: unrelated}, {raw: page}, {raw: matched}, {raw: filtered}]);
  var api = new SoapApi({token: "fixture"});
  await assert.rejects(api.getMoviePlayback(298), {code: "NO_RUSSIAN_AUDIO"});
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 3500000);
});

test("4K AVC stays preferred with lower resolutions available and ignores video above 4K", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var higher = [
    'BANDWIDTH=30000000,RESOLUTION=7680x4320,CODECS="avc1.640034,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=19000000,RESOLUTION=3840x2160,CODECS="avc1.640033,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=17000000,RESOLUTION=3840x1604,CODECS="avc1.640033,mp4a.40.2",AUDIO="audio0"'
  ];
  var filtered = movieManifest([higher[1]]);
  fakeTransport(t, [
    {raw: page}, {raw: movieManifest(higher)}, {raw: filtered},
    {raw: page}, {raw: movieManifest(higher.concat('BANDWIDTH=1000000,RESOLUTION=720x390,CODECS="avc1.64001e,mp4a.40.2",AUDIO="audio0"'))}, {raw: filtered}
  ]);
  var api = new SoapApi({token: "fixture"});
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 19000000);
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 19000000);
});

test("movie quality falls back through FullHD, 720p and SD when higher Russian AVC is absent", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var variants = [
    'BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=3500000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=1000000,RESOLUTION=720x390,CODECS="avc1.64001e,mp4a.40.2",AUDIO="audio0"'
  ];
  fakeTransport(t, [
    {raw: page}, {raw: movieManifest(variants)}, {raw: movieManifest([variants[0]])},
    {raw: page}, {raw: movieManifest(variants.slice(1))}, {raw: movieManifest([variants[1]])},
    {raw: page}, {raw: movieManifest(variants.slice(2))}, {raw: movieManifest([variants[2]])}
  ]);
  var api = new SoapApi({token: "fixture"});
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 8000000);
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 3500000);
  assert.equal((await api.getMoviePlayback(298)).hlsBitrate, 1000000);
});

test("missing or unusable HLS video attributes yield a sanitized compatibility error", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var bad = [
    'BANDWIDTH=8000000,RESOLUTION=1920x1080,AUDIO="audio0"',
    'BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="hvc1.1.6.L120.B0,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=8000000,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=0,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=8000000.5,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=8000000,RESOLUTION=0x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"'
  ].map(function (attributes) { return movieManifest([attributes]); });
  bad.push('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio0",LANGUAGE="ru"\n');
  bad.push(movieManifest(['BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"']).replace('\nindex-f5-v1.m3u8\n', '\n'));
  fakeTransport(t, bad.reduce(function (responses, manifest) { return responses.concat([{raw: page}, {raw: manifest}]); }, []));
  var api = new SoapApi({token: "fixture"});
  for (var i = 0; i < bad.length; i++) {
    await assert.rejects(api.getMoviePlayback(298), function (error) {
      assert.equal(error.code, "NO_COMPATIBLE_VIDEO");
      assert.doesNotMatch(error.message, /cdn-|fixture|m3u8|https?:/);
      return true;
    });
  }
});

test("filtered master uses selected child directory and selectors, retaining its query and verified bitrate", async function (t) {
  var websiteMaster = "https://cdn-test.soap4youand.me/hls/site-path/master.m3u8?old=fixture";
  var childBase = "https://cdn-test.soap4youand.me/signed-child-path/real%2Cfiles/";
  var childQuery = "?signed=fixture%2Fvalue&expires=123";
  var original = movieManifest([
    'BANDWIDTH=2500000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio0"',
    'BANDWIDTH=15000000,RESOLUTION=3840x2160,CODECS="avc1.640033,mp4a.40.2",AUDIO="audio0"'
  ]).replace('URI="index-f1-a1.m3u8"', 'URI="' + childBase + 'index-f2-a1.m3u8' + childQuery + '"')
    .replace('index-f5-v1.m3u8', childBase + 'index-f3-v1.m3u8' + childQuery)
    .replace('index-f5-v1.m3u8', childBase + 'index-f7-v1.m3u8' + childQuery);
  var filtered = movieManifest(['BANDWIDTH=14999000,RESOLUTION=3840x2160,CODECS="avc1.640033,mp4a.40.2",AUDIO="audio0"'])
    .replace('index-f1-a1.m3u8', 'index-f2-a1.m3u8' + childQuery)
    .replace('index-f5-v1.m3u8', 'index-f7-v1.m3u8' + childQuery);
  var requests = fakeTransport(t, [{raw: moviePage(298, websiteMaster)}, {raw: original}, {raw: filtered}]);
  var playback = await new SoapApi({token: "fixture-token"}).getMoviePlayback(298);
  var expected = childBase + "master-f7-v1-f2-a1.m3u8" + childQuery;
  assert.equal(playback.stream, expected);
  assert.equal(playback.hlsBitrate, 14999000, "Use bitrate from the revalidated filtered master");
  assert.deepEqual(requests.slice(1).map(function (request) { return request.url; }), [websiteMaster, expected]);
  requests.slice(1).forEach(function (request) {
    assert.equal(request.withCredentials, false);
    assert.equal(request.headers["X-API-TOKEN"], undefined);
  });
});

test("invalid or mismatched child destinations cannot trigger a filtered master request", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var badChildren = [
    "https://attacker.invalid/hls/fixture/index-f5-v1.m3u8",
    "https://cdn-other.soap4youand.me/hls/fixture/index-f5-v1.m3u8",
    "http://cdn-test.soap4youand.me/hls/fixture/index-f5-v1.m3u8",
    "https://user:private@cdn-test.soap4youand.me/hls/fixture/index-f5-v1.m3u8",
    "https://cdn-test.soap4youand.me:8443/hls/fixture/index-f5-v1.m3u8",
    "index-f5-v1.m3u8#private",
    "index-f5-v1.m3u8?different=private",
    "/hls/other/index-f5-v1.m3u8",
    "index-f0-v1.m3u8",
    "index-f5-v0.m3u8",
    "index-f5-a1.m3u8",
    "index-f5-v1-extra.m3u8",
    "index-f5-v1%2Em3u8",
    "index-f5-v1.m3u8?private=\u0000",
    "sub\\index-f5-v1.m3u8"
  ].map(function (uri) { return russianManifest.replace('index-f5-v1.m3u8', uri); });
  badChildren.push(russianManifest.replace('URI="index-f1-a1.m3u8"', 'URI="https://attacker.invalid/index-f1-a1.m3u8"'));
  badChildren.push(russianManifest.replace(',URI="index-f1-a1.m3u8"', ''));
  var requests = fakeTransport(t, badChildren.reduce(function (responses, manifest) { return responses.concat([{raw: page}, {raw: manifest}]); }, []));
  var api = new SoapApi({token: "fixture-token"});
  for (var i = 0; i < badChildren.length; i++) {
    await assert.rejects(api.getMoviePlayback(298), function (error) {
      assert.equal(error.code, "INVALID_RESPONSE");
      assert.doesNotMatch(error.message, /private|attacker|cdn-|https?:|m3u8/);
      return true;
    });
  }
  assert.equal(requests.length, badChildren.length * 2, "Never request an unsafe synthesized URL");
});

test("filtered response rejects subtitles, extra video/audio and changed selection without falling back", async function (t) {
  var page = moviePage(298, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var bad = [
    russianManifest + '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",LANGUAGE="ru",URI="subtitles.m3u8"\n',
    russianManifest.replace('AUDIO="audio0"', 'AUDIO="audio0",SUBTITLES="subs"'),
    russianManifest + '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="hvc1.1.6.L120.B0",AUDIO="audio0"\nindex-f6-v1.m3u8\n',
    russianManifest + '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio1",LANGUAGE="en",URI="index-f2-a1.m3u8"\n',
    russianManifest.replace('1920x800', '1280x720'),
    russianManifest.replace('avc1.640028', 'hvc1.1.6.L120.B0'),
    russianManifest.replace('LANGUAGE="ru"', 'LANGUAGE="en"'),
    russianManifest.replace('index-f5-v1.m3u8', 'index-f6-v1.m3u8'),
    russianManifest.replace('index-f1-a1.m3u8', 'index-f2-a1.m3u8'),
    russianManifest.replace('index-f5-v1.m3u8', 'https://attacker.invalid/hls/fixture/index-f5-v1.m3u8'),
    '<html>private CDN error</html>'
  ];
  var responses = bad.reduce(function (items, manifest) { return items.concat([{raw: page}, {raw: russianManifest}, {raw: manifest}]); }, []);
  responses.push({raw: page}, {raw: russianManifest}, {status: 404, raw: "private missing filtered master"});
  var requests = fakeTransport(t, responses);
  var api = new SoapApi({token: "fixture-token"});
  for (var i = 0; i < bad.length + 1; i++) {
    await assert.rejects(api.getMoviePlayback(298), function (error) {
      assert.ok(["NO_COMPATIBLE_VIDEO", "NO_RUSSIAN_AUDIO", "INVALID_RESPONSE", "HTTP_ERROR"].includes(error.code));
      assert.doesNotMatch(error.message, /private|attacker|cdn-|https?:|m3u8/);
      return true;
    });
  }
  assert.equal(requests.length, (bad.length + 1) * 3, "Never retry the original crash-prone master");
});

test("site collections take only matching numeric grid links and preserve daily groups and order", async function (t) {
  function item(id) { return '<li id="movie-' + id + '"><a href="/movies/' + id + '/"></a></li>'; }
  function group(items) { return '<ul class="grid-list">' + items + '</ul>'; }
  var header = '<form action="/logout"></form><h2>Новые фильмы</h2>';
  var html = header + '<script>' + group(item(99)) + '</script>' + item(98) +
    group(item(31) + item(7) + '<li id="movie-12"><a href="/movies/2/"></a></li>') +
    group(item(7) + item(4) + '<li id="movie-3"><a href="https://example.invalid/movies/3/"></a></li>') +
    '<a href="/movies/new/2/">Дальше</a>';
  var requests = fakeTransport(t, [{raw: familyGate}, {body: {ok: 1}}, {raw: html},
    {raw: header + group(item(1)) + '<a href="/movies/new/9/"></a>'},
    {raw: '<form action="/logout/"></form><h2>Мои закладки</h2>'}]);
  var api = new SoapApi({baseUrl: "/api", token: "fixture"});
  assert.deepEqual(await api.getMovieCollection("new", 7), {ids: ["31", "7", "4"], next: 2});
  assert.deepEqual(await api.getMovieCollection("new", 7, 2), {ids: ["1"], next: null});
  assert.deepEqual(await api.getMovieCollection("bookmarks", 7), {ids: [], next: null});
  assert.deepEqual(requests.map(function (r) { return r.url; }), [
    "/site/movies/new/", "/site/api/v2/family/set/7/", "/site/movies/new/", "/site/movies/new/2/", "/site/movies/bookmarks/"
  ]);
  assert.ok(requests.every(function (r) { return r.withCredentials && !r.headers["X-API-TOKEN"]; }));
});

test("collection routes are closed and distinguish expired login, changed markup and an empty collection", async function (t) {
  var requests = fakeTransport(t, [
    {raw: '<form action="/login/"></form>'},
    {raw: '<form action="/logout"></form><h2>Другая страница</h2>'},
    {raw: '<form action="/logout"></form><h2>Вам понравится</h2><li id="movie-1"></li>'}
  ]);
  var api = new SoapApi({token: "fixture"});
  for (var key of ["__proto__", "../new", ["new"], "https://example.invalid/", "/new/"]) {
    await assert.rejects(api.getMovieCollection(key), {code: "BAD_INPUT"});
  }
  await assert.rejects(api.getMovieCollection("popular", 0, 2), {code: "BAD_INPUT"});
  await assert.rejects(api.getMovieCollection("new", 0, 0), {code: "BAD_INPUT"});
  assert.equal(requests.length, 0);
  await assert.rejects(api.getMovieCollection("bookmarks"), {code: "SITE_AUTH_REQUIRED"});
  await assert.rejects(api.getMovieCollection("popular"), {code: "INVALID_RESPONSE"});
  await assert.rejects(api.getMovieCollection("recommendations"), {code: "INVALID_RESPONSE"});
});

function speedPage(country) {
  // Synthetic HTML has neither a logout form nor any executable initialization.
  return '<script src="/other.js"></script><script>var token = "' + "a".repeat(40) +
    '", current_srv = "fixture", metric = [], iteration = 0, counter = null, user_country = "' + country + '";' +
    'var http = "https"; var url = ["cdn-fi2", "cdn-d1","cdn-r6"], country = ["nl","de","ru"];' +
    'var speedtest={init:function(){switch(user_country){case"CZ1":speedtest.add_location("cz");break;' +
    'case"GB1":speedtest.add_location("gb1");break;case"sg":speedtest.add_location("sg");break}this.start()},' +
    'add_location:function(c){url.push("cdn-"+c+"1");country.push(c)},' +
    'start:function(){return {url:http+"://"+url[iteration]+".soap4youand.me/__s/speedtest/10mb.jpg?_="+new Date().getTime()}},' +
    'save:function(){metric.splice(3,0,0);$.post("",{what:"save",metric:metric.join(","),token:token})}};</script>';
}

test("speed check gets only website HTML and submits an explicit metric list once", async function (t) {
  var requests = fakeTransport(t, [{raw: speedPage("XX")}, {body: 1}, {raw: speedPage("GB1")}, {body: {ok: 1}}]);
  var api = new SoapApi({baseUrl: "/api", token: "fixture-private-api"});
  var plan = await api.getSpeedTest(0);
  assert.deepEqual(Object.keys(plan).sort(), ["servers", "submit"]);
  assert.deepEqual(plan.servers, ["cdn-fi2", "cdn-d1", "cdn-r6"]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "GET");
  var metrics = ["25.02", "0", "1.50"];
  var pending = plan.submit(metrics);
  await assert.rejects(plan.submit(metrics), {code: "ABORTED"});
  assert.equal(await pending, undefined);
  assert.deepEqual(metrics, ["25.02", "0", "1.50"]);
  assert.equal(requests[1].method, "POST");
  assert.equal(requests[1].body, "what=save&metric=25.02%2C0%2C1.50%2C0&token=" + "a".repeat(40));
  var regional = await api.getSpeedTest();
  assert.deepEqual(regional.servers, ["cdn-fi2", "cdn-d1", "cdn-r6", "cdn-gb11"]);
  await regional.submit(["1", "2", "0.00", "3.7"]);
  assert.equal(requests[3].body, "what=save&metric=1%2C2%2C0.00%2C0%2C3.7&token=" + "a".repeat(40));
  requests.forEach(function (r) {
    assert.equal(r.url, "/site/speedtest/");
    assert.ok(r.withCredentials);
    assert.equal(r.headers["X-API-TOKEN"], undefined);
    assert.equal(r.headers["X-Soap-Site-Token"], undefined);
    assert.doesNotMatch(String(r.body), /fixture-private-api|results/);
  });
});

test("speed test matches the exact region and handles a profile chooser first", async function (t) {
  var requests = fakeTransport(t, [{raw: familyGate}, {body: {ok: 1}}, {raw: speedPage("CZ1")},
    {raw: speedPage("CZ")}, {raw: speedPage("SG")}, {raw: speedPage("sg")}]);
  var api = new SoapApi({token: "fixture-api"});
  assert.equal((await api.getSpeedTest(7)).servers[3], "cdn-cz1");
  assert.equal(requests[1].url, "https://soap4youand.me/api/v2/family/set/7/");
  assert.notEqual(requests[1].headers["X-API-TOKEN"], "fixture-api");
  assert.equal((await api.getSpeedTest(7)).servers.length, 3);
  assert.equal((await api.getSpeedTest(7)).servers.length, 3);
  assert.equal((await api.getSpeedTest(7)).servers[3], "cdn-sg1");
});

test("speed test rejects changed or ambiguous scripts without requests to arbitrary locations", async function (t) {
  var page = speedPage("GB1");
  var bad = [page + page, "<!--" + page + "-->", page.replace("cdn-fi2", "cdn-fi3"),
    page.replace('cdn-d1","cdn-r6', 'cdn-r6","cdn-d1'), page.replace("cdn-r6", "attacker.invalid"),
    page.replace("gb1", "gb2"), page.replace("gb1", "zz.invalid"), page.replace('case"sg"', 'case"GB1"'),
    page.replace("metric.splice(3", "metric.splice(4"), page.replace("metric.join", "other.join"),
    page.replace(".soap4youand.me/", ".other.invalid/"), page.replace('"https"', '"http"'),
    page.replace("10mb.jpg", "50mb.jpg"), page.replace("a".repeat(40), "not-a-page-token"),
    page.replace('$.post("",', '$.post("/other/",'), page.replace("switch(user_country)", "switch(other)")];
  var responses = bad.map(function (raw) { return {raw: raw}; });
  responses.push({raw: '<form action="/login/"></form>'}, {status: 403, raw: "fictional private details"});
  var requests = fakeTransport(t, responses);
  var api = new SoapApi({token: "fixture-api"});
  for (var i = 0; i < bad.length; i++) {
    await assert.rejects(api.getSpeedTest(), function (err) {
      assert.equal(err.code, "INVALID_RESPONSE");
      assert.doesNotMatch(err.message, /aaaa|private|invalid|script|fixture/);
      return true;
    });
  }
  await assert.rejects(api.getSpeedTest(), {code: "SITE_AUTH_REQUIRED"});
  await assert.rejects(api.getSpeedTest(), {code: "SITE_AUTH_REQUIRED"});
  await assert.rejects(api.getSpeedTest("bad"), {code: "PROFILE_ERROR"});
  await assert.rejects(new SoapApi().getSpeedTest(), {code: "AUTH_REQUIRED"});
  assert.ok(requests.every(function (r) { return r.method === "GET" && r.url === "https://soap4youand.me/speedtest/"; }));
});

test("speed submission validates every string including array holes and declared length", async function (t) {
  var requests = fakeTransport(t, [{raw: speedPage("XX")}]);
  var plan = await new SoapApi({token: "fixture-api"}).getSpeedTest();
  for (var invalid of [null, "123", [], ["1", "2"], ["1", "2", "3", "4"], ["1", , "3"],
    [0, "0", "0"], ["1", "-1", "0"], ["1.000", "2", "3"], ["1", "2,3", "4"],
    ["1e9", "2", "3"], ["Infinity", "0", "1"], ["1", ["3"], "4"], ["1", "2", "3&token=other"]]) {
    await assert.rejects(plan.submit(invalid), {code: "BAD_INPUT"});
  }
  assert.equal(requests.length, 1);
});

test("stale speed results cannot cross sign-in, profile, or measurement boundaries", async function (t) {
  var requests = fakeTransport(t, [{raw: speedPage("XX")}, {raw: speedPage("XX")}, {body: {ok: 1}},
    {raw: speedPage("XX")}, {raw: speedPage("XX")}, {body: true, defer: true}]);
  var api = new SoapApi({token: "fixture-api"});
  var metrics = ["10", "0", "4"];
  var plan = await api.getSpeedTest();
  api.setToken("");
  api.setToken("fixture-api");
  await assert.rejects(plan.submit(metrics), {code: "ABORTED"});
  plan = await api.getSpeedTest();
  await api.selectProfile(2);
  await assert.rejects(plan.submit(metrics), {code: "ABORTED"});
  plan = await api.getSpeedTest(2);
  var next = await api.getSpeedTest(2);
  await assert.rejects(plan.submit(metrics), {code: "ABORTED"});
  var pending = next.submit(metrics);
  await Promise.resolve();
  api.setToken("another");
  requests[5].onload();
  await assert.rejects(pending, {code: "ABORTED"});
  assert.equal(requests.filter(function (r) { return r.method === "POST" && r.url.endsWith("/speedtest/"); }).length, 1);
});

test("speed check rejects negative acknowledgments and never returns raw responses", async function (t) {
  var replies = [{body: false}, {body: 0}, {body: "0"}, {body: null}, {body: {ok: 0}},
    {body: {ok: 1, error: "private"}}, {raw: "<html>private</html>"}, {event: "ontimeout"}];
  var requests = fakeTransport(t, replies.flatMap(function (r) { return [{raw: speedPage("XX")}, r]; }));
  var api = new SoapApi({token: "fixture-api"});
  for (var i = 0; i < replies.length; i++) {
    var plan = await api.getSpeedTest();
    await assert.rejects(plan.submit(["1", "0", "2"]), function (err) {
      assert.equal(err.code, replies[i].event ? "TIMEOUT" : "API_ERROR");
      assert.doesNotMatch(err.message, /private|aaaa|fixture/);
      return true;
    });
  }
  assert.equal(requests.length, replies.length * 2);
});

test("choosing a movie quality revalidates the filtered master and never returns signed child URIs", async function (t) {
  var page = moviePage(7, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var master = russianManifest +
    '#EXT-X-STREAM-INF:BANDWIDTH=21000000,RESOLUTION=3840x2080,CODECS="avc1.640033",AUDIO="audio0"\nindex-f7-v1.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=4100000,RESOLUTION=1280x720,CODECS="hvc1.1.6.L120.B0",AUDIO="audio0"\nindex-f3-v1.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2100000,RESOLUTION=720x420,CODECS="avc1.64001f",AUDIO="original"\nindex-f4-v1.m3u8\n';
  var requests = fakeTransport(t, [
    {raw: page}, {raw: master}, {raw: russianManifest},
    {raw: page}, {raw: master},
    {raw: page}, {raw: master}, {raw: russianManifest.replace("1920x800", "1280x720")}
  ]);
  var api = new SoapApi({token: "fixture"});
  for (var bad of ["3", true, null, {}, 5]) await assert.rejects(api.getMoviePlayback(7, 0, bad), {code: "BAD_INPUT"});
  assert.equal(requests.length, 0);
  var playback = await api.getMoviePlayback(7, 0, 3);
  assert.deepEqual(playback.qualities, [4, 3]);
  assert.equal(playback.quality, 3);
  assert.equal(playback.hlsBitrate, 8000000);
  assert.match(requests[2].url, /master-f5-v1-f1-a1\.m3u8$/);
  await assert.rejects(api.getMoviePlayback(7, 0, 2), {code: "NO_COMPATIBLE_VIDEO"});
  await assert.rejects(api.getMoviePlayback(7, 0, 3), {code: "NO_COMPATIBLE_VIDEO"});
});

test("series quality selection requires Russian track and playback identifiers", function () {
  var source = [4, 2, 1].map(function (quality) { return {quality: quality, eid: quality, translate: 4, hash: "fixture"}; });
  source.push({quality: 3, eid: 3, hash: "fixture", translate: 1}, {quality: 3, eid: 3, translate: 4});
  assert.equal(SoapApi.chooseRussianFile(source), source[0]);
  assert.equal(SoapApi.chooseRussianFile(source, 2), source[1]);
  assert.equal(SoapApi.chooseRussianFile(source, 3), null);
});

test("checking site connectivity is read-only and distinguishes login and profile pages", async function (t) {
  var requests = fakeTransport(t, [
    {raw: speedPage("XX")}, {raw: '<div id="family"></div>'}, {raw: '<form action="/login/"></form>'}
  ]);
  var api = new SoapApi({token: "fixture"});
  await api.checkWebsite();
  await assert.rejects(api.checkWebsite(), {code: "PROFILE_ERROR"});
  await assert.rejects(api.checkWebsite(), {code: "SITE_AUTH_REQUIRED"});
  assert.equal(requests.length, 3);
  requests.forEach(function (r) {
    assert.equal(r.method, "GET");
    assert.equal(r.headers["X-API-TOKEN"], undefined);
    assert.equal(r.withCredentials, true);
  });
});

test("HLS restarts seek into the preceding segment using only validated duration metadata", async function (t) {
  var page = moviePage(7, "https://cdn-test.soap4youand.me/hls/fixture/master.m3u8");
  var video = "#EXTM3U\r\n#EXTINF:10.427,\r\npart1\r\n#EXTINF:8.002,\r\npart2\r\n#EXTINF:9.19,\r\npart3\r\n#EXT-X-ENDLIST";
  var cases = [
    [500, {raw: video}, {seekMs: 0, positionMs: 0}],
    [10420, {raw: video}, {seekMs: 5213, positionMs: 10427}],
    [20123, {raw: video}, {seekMs: 14428, positionMs: 18429}],
    [20123, {raw: video.replace("8.002", "bad")}, undefined],
    [20123, {event: "ontimeout"}, undefined]
  ];
  var requests = fakeTransport(t, cases.flatMap(function (entry) {
    return [{raw: page}, {raw: russianManifest}, {raw: russianManifest}, entry[1]];
  }));
  var api = new SoapApi({token: "fixture"});
  for (var entry of cases) {
    var status = await api.getMoviePlayback(7, 0, 3, entry[0]);
    assert.deepEqual(status.hlsRestart, entry[2]);
    assert.match(status.stream, /master-f5-v1-f1-a1\.m3u8$/);
    var meta = requests[requests.length - 1];
    assert.match(meta.url, /index-f5-v1\.m3u8$/);
    assert.equal(meta.withCredentials, false);
    assert.equal(meta.headers["X-API-TOKEN"], undefined);
    assert.equal(meta.timeout, 3500);
  }
});

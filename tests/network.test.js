"use strict";
var assert = require("node:assert/strict");
var test = require("node:test");
var Network = require("../app/network.js");

var SERVERS = ["cdn-fi2", "cdn-d1", "cdn-r6"];
var SAMPLE = new ArrayBuffer(10567604);

function transport(t) {
  var oldXHR = global.XMLHttpRequest;
  var oldPerformance = global.performance;
  var oldDate = Date.now;
  var state = {time: 0, requests: []};
  global.performance = {now: function () { return state.time; }};
  Date.now = function () { return 1700000000000 + state.time; };
  global.XMLHttpRequest = function () {
    state.requests.push(this);
    this.headers = {};
    this.aborts = 0;
  };
  global.XMLHttpRequest.prototype = {
    open: function (method, url, async) {
      this.method = method;
      this.url = url;
      this.async = async;
    },
    setRequestHeader: function (key, value) { this.headers[key] = value; },
    send: function (body) {
      this.body = body;
      if (state.throwOnce) {
        state.throwOnce = false;
        throw new Error("transport failure");
      }
    },
    abort: function () {
      this.aborts += 1;
      this.onabort();
    },
    load: function (elapsed, status, data) {
      state.time += elapsed;
      this.status = status;
      this.response = data;
      this.onload();
    }
  };
  t.after(function () {
    global.XMLHttpRequest = oldXHR;
    global.performance = oldPerformance;
    Date.now = oldDate;
  });
  return state;
}

function failed(server) { return {server: server, mbps: 0, metric: "0", failure: "response"}; }

test("downloads one binary sample at a time without credentials and separates Mbps from the site score", async function (t) {
  var state = transport(t);
  var servers = SERVERS.concat("cdn-xy1");
  var original = servers.slice();
  var check = Network.measure(servers);
  servers[1] = "changed";
  var expected = original.map(function (server, index) {
    assert.equal(state.requests.length, index + 1);
    var xhr = state.requests[index];
    assert.equal(xhr.method, "GET");
    assert.equal(xhr.url, "https://" + server + ".soap4youand.me/__s/speedtest/10mb.jpg?_=" + Date.now());
    assert.equal(xhr.async, true);
    assert.equal(xhr.responseType, "arraybuffer");
    assert.equal(xhr.withCredentials, false);
    assert.deepEqual(xhr.headers, {});
    assert.equal(xhr.timeout, 25000);
    assert.equal(xhr.body, undefined);
    var ms = 1004 + index * 1000;
    xhr.load(ms, index ? 200 : 206, SAMPLE);
    return {server: server, mbps: SAMPLE.byteLength * 8 / ms / 1000, metric: ["105.68", "52.84", "35.23", "26.42"][index]};
  });
  assert.deepEqual(await check.promise, expected);
  check.cancel();
  assert.equal(state.requests[3].aborts, 0);
});

test("rejects every invalid list before starting the first request", async function (t) {
  var state = transport(t);
  var invalid = [null, {}, "cdn-fi2", [], SERVERS.slice(0, 2), SERVERS.slice().reverse(),
    ["cdn-fi2", "cdn-d1", "cdn-r5"], ["cdn-fi2", "cdn-r6", "cdn-r6"], SERVERS.concat("cdn-ab1", "cdn-xy1")];
  [null, ["cdn-xy1"], "cdn-xy2", "cdn-ab11", "cdn-GB1", "cdn-abc1", "cdn-a1", "cdn-xy1.example.org", "cdn-xy1/"].forEach(function (name) {
    invalid.push(SERVERS.concat([name]));
  });
  for (var nodes of invalid) {
    var check = Network.measure(nodes);
    await assert.rejects(check.promise, {code: "INVALID_SERVERS"});
    check.cancel();
  }
  assert.equal(state.requests.length, 0);
});

test("throttles progress per request including unknown length and ignores duplicate or late events", async function (t) {
  var state = transport(t);
  var events = [];
  var check = Network.measure(SERVERS, function (i, percent) { events.push([i, percent]); });
  var first = state.requests[0];
  function report(time, loaded) {
    state.time = time;
    first.onprogress({lengthComputable: true, total: 10000000, loaded: loaded});
  }
  report(199, 1000000);
  report(200, 2000000);
  report(399, 3000000);
  report(400, 2000000);
  report(401, 4000000);
  report(601, 10000000);
  first.load(1, 200, SAMPLE);
  first.onerror();
  first.onload();
  report(1000, 10000000);
  assert.equal(state.requests.length, 2);
  state.requests[1].onprogress({lengthComputable: false, loaded: SAMPLE.byteLength / 2});
  state.requests[1].ontimeout();
  state.requests[2].load(1000, 200, SAMPLE);
  assert.equal((await check.promise).length, 3);
  assert.deepEqual(events, [[0, 0], [0, 20], [0, 40], [0, 99], [0, 100], [1, 0], [1, 50], [1, 100], [2, 0], [2, 100]]);
});

test("recognizes the special GB1 host and continues after send, network and timeout failures", async function (t) {
  var state = transport(t);
  state.throwOnce = true;
  var check = Network.measure(SERVERS.concat("cdn-gb11"));
  state.requests[1].onerror();
  state.requests[2].ontimeout();
  assert.match(state.requests[3].url, /^https:\/\/cdn-gb11\.soap4youand\.me\//);
  state.requests[3].load(1000, 200, SAMPLE);
  var expected = SERVERS.map(failed);
  expected[0].failure = expected[1].failure = "network";
  expected[2].failure = "timeout";
  assert.deepEqual(await check.promise, expected.concat({
    server: "cdn-gb11", mbps: SAMPLE.byteLength * 8 / 1000 / 1000, metric: "105.68"
  }));
});

test("non-2xx, wrong sizes, non-binary data and elapsed times rounded to zero give no speed", async function (t) {
  var state = transport(t);
  var check = Network.measure(SERVERS);
  state.requests[0].load(500, 300, SAMPLE);
  state.requests[1].load(500, 200, new ArrayBuffer(9999999));
  state.requests[2].load(500, 200, new ArrayBuffer(11000001));
  assert.deepEqual(await check.promise, SERVERS.map(failed));
  check = Network.measure(SERVERS);
  state.requests[3].load(500, 0, SAMPLE);
  state.requests[4].load(500, 200, {byteLength: SAMPLE.byteLength});
  state.requests[5].load(4, 200, SAMPLE);
  assert.deepEqual(await check.promise, SERVERS.map(failed));
});

test("oversized transfers stop early without cancelling subsequent checks", async function (t) {
  var state = transport(t);
  var check = Network.measure(SERVERS);
  state.requests[0].onprogress({lengthComputable: true, total: 11000001, loaded: 1});
  state.requests[1].onprogress({lengthComputable: false, loaded: 11000001});
  state.requests[2].onabort();
  var expected = SERVERS.map(failed);
  expected[2].failure = "network";
  assert.deepEqual(await check.promise, expected);
  assert.deepEqual(state.requests.map(function (request) { return request.aborts; }), [1, 1, 0]);
});

test("cancel aborts once and discards queued progress, completions and errors", async function (t) {
  var state = transport(t);
  var events = [];
  var check = Network.measure(SERVERS, function (i, percent) { events.push([i, percent]); });
  state.requests[0].load(500, 200, SAMPLE);
  var second = state.requests[1];
  check.cancel();
  check.cancel();
  second.load(500, 200, SAMPLE);
  second.onprogress({loaded: 4500000});
  second.ontimeout();
  await assert.rejects(check.promise, {code: "ABORTED"});
  assert.equal(second.aborts, 1);
  assert.equal(state.requests.length, 2);
  assert.deepEqual(events, [[0, 0], [0, 100], [1, 0]]);
});

test("cancel from a completion callback stops before the next request", async function (t) {
  var state = transport(t);
  var check = Network.measure(SERVERS, function (i, percent) {
    if (percent === 100) check.cancel();
  });
  state.requests[0].load(500, 200, SAMPLE);
  await assert.rejects(check.promise, {code: "ABORTED"});
  assert.equal(state.requests.length, 1);
});

test("an abort exception does not mask cancellation or trigger a later download", async function (t) {
  var state = transport(t);
  var check = Network.measure(SERVERS);
  state.requests[0].abort = function () { throw new Error("transport failure"); };
  check.cancel();
  state.requests[0].load(500, 200, SAMPLE);
  await assert.rejects(check.promise, {code: "ABORTED"});
  assert.equal(state.requests.length, 1);
});

/* Sequential, unauthenticated CDN speed checks for Tizen 5.5. */
(function (root, factory) {
  "use strict";
  var SoapNetwork = factory();
  if (typeof module === "object" && module.exports) module.exports = SoapNetwork;
  else root.SoapNetwork = SoapNetwork;
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var MIN_BYTES = 10000000;
  var MAX_BYTES = 11000000;
  var EXPECTED_BYTES = 10567604;

  function now() {
    return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
  }

  function valid(servers) {
    return servers[0] === "cdn-fi2" && servers[1] === "cdn-d1" && servers[2] === "cdn-r6" &&
      (servers.length === 3 || (typeof servers[3] === "string" && /^cdn-(?:[a-z]{2}1|gb11)$/.test(servers[3])));
  }

  function error(code, message) {
    var reason = new Error(message);
    reason.code = code;
    return reason;
  }

  function abortRequest(xhr) {
    try { xhr.abort(); } catch (ignored) { /* Stale events are also ignored. */ }
  }

  function measure(servers, onProgress) {
    var active = null;
    var stopped = false;
    var rejectRun;
    var results = [];

    function progress(index, percent) {
      if (typeof onProgress === "function") {
        try { onProgress(index, percent); } catch (ignored) { /* Keep the queue running. */ }
      }
    }

    var promise = new Promise(function (resolve, reject) {
      rejectRun = reject;
      var nodes = Array.isArray(servers) && (servers.length === 3 || servers.length === 4) ?
        Array.prototype.slice.call(servers) : [];
      if (!valid(nodes)) {
        stopped = true;
        reject(error("INVALID_SERVERS", "Неверный список серверов для проверки скорости."));
        return;
      }

      function next() {
        if (stopped) return;
        var index = results.length;
        if (index === nodes.length) {
          stopped = true;
          resolve(results);
          return;
        }

        var server = nodes[index];
        var xhr = null;
        var started, lastUpdate, percent = 0;
        function finish(bytes, abort, reason) {
          if (stopped || active !== xhr) return;
          active = null;
          if (abort) abortRequest(xhr);
          var elapsed = now() - started;
          var result = {server: server, mbps: 0, metric: "0"};
          // Keep the site's centisecond rounding separate from decimal Mbit/s.
          var h = Math.round(elapsed / 10) / 100;
          if (bytes >= MIN_BYTES && bytes <= MAX_BYTES && isFinite(h) && h > 0) {
            result.mbps = bytes * 8 / elapsed / 1000;
            result.metric = (Math.round(bytes / h / 1000) / 100).toFixed(2);
          } else result.failure = reason || "response";
          results.push(result);
          progress(index, 100);
          next();
        }

        progress(index, 0);
        if (stopped) return;
        try {
          active = xhr = new XMLHttpRequest();
          xhr.open("GET", "https://" + server + ".soap4youand.me/__s/speedtest/10mb.jpg?_=" + Date.now(), true);
          xhr.responseType = "arraybuffer";
          xhr.withCredentials = false;
          xhr.timeout = 25000;
          xhr.onprogress = function (event) {
            if (stopped || active !== xhr) return;
            var total = event.lengthComputable && event.total > 0 ? event.total : EXPECTED_BYTES;
            if (total > MAX_BYTES || event.loaded > MAX_BYTES) return finish(0, true);
            var time = now();
            var value = Math.min(99, Math.floor(event.loaded * 100 / total));
            if (time - lastUpdate >= 200 && value > percent) {
              lastUpdate = time;
              percent = value;
              progress(index, value);
            }
          };
          xhr.onload = function () {
            if (stopped || active !== xhr) return;
            finish(xhr.status >= 200 && xhr.status < 300 && xhr.response instanceof ArrayBuffer ? xhr.response.byteLength : 0);
          };
          xhr.onerror = xhr.onabort = function () { finish(0, false, "network"); };
          xhr.ontimeout = function () { finish(0, false, "timeout"); };
          started = lastUpdate = now();
          xhr.send();
        } catch (ignored) { finish(0, false, "network"); }
      }
      next();
    });

    return {promise: promise, cancel: function () {
      if (stopped) return;
      stopped = true;
      rejectRun(error("ABORTED", "Проверка скорости отменена."));
      if (active) abortRequest(active);
      active = null;
    }};
  }

  return {measure: measure};
}));

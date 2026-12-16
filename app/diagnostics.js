/* Speed tests are initiated only in Settings. No periodic downloads during playback. */
(function (root) {
  'use strict';
  var BASE = ['cdn-fi2', 'cdn-d1', 'cdn-r6'];
  var FRESH_MS = 15 * 60 * 1000;

  function speed(mbps) {
    return mbps ? mbps.toFixed(1).replace('.', ',') + ' Мбит/с' : 'Нет замера';
  }
  function serverName(server) { return server.slice(4).toUpperCase(); }

  function Diagnostics(ui) {
    var running = null;
    var last = null;
    var connected = null;
    var view = null;
    var timer;
    var videoServer = '';

    function header() {
      var element = ui.el('network-status');
      var value = '';
      if (connected === false) value = 'Нет связи';
      else if (last && last.best && Date.now() - last.time < FRESH_MS) value = 'Замер · ' + speed(last.best.mbps);
      else if (connected) value = 'Soap4me';
      element.hidden = !value;
      element.classList.toggle('problem', connected === false);
      ui.el('network-value').textContent = value;
    }
    this.connection = function (ok) { connected = ok; header(); };
    this.media = function (stream) {
      // Retain only the service's short node name, never a playback URL.
      var match = /^https:\/\/(?:cdn-([a-z0-9]{2,6})|(storage\d{1,2}))\.soap4youand\.me\//i.exec(stream || '');
      videoServer = match ? (match[1] || match[2]).toUpperCase() : '';
    };

    function drawResults() {
      if (!view) return;
      var node = ui.node;
      ui.clear(view.rows);
      view.submit.hidden = true;
      view.run.textContent = last ? 'Повторить тест' : 'Проверить скорость';
      if (ui.mock) {
        view.note.textContent = 'В деморежиме внешние загрузки отключены.';
        view.run.disabled = true;
        return;
      }
      if (!last) {
        view.note.textContent = 'Тест загрузит около 30–40 МБ с серверов Soap4me. Остановите другие загрузки. Результаты останутся на ТВ до отдельного подтверждения.';
        return;
      }
      var best = last.best;
      last.rows.forEach(function (item) {
        var row = node('div', item === best ? 'speed-row best' : 'speed-row');
        row.appendChild(node('span', 'speed-server', serverName(item.server)));
        var track = node('span', 'speed-track');
        var bar = node('span');
        bar.style.width = (best ? 100 * item.mbps / best.mbps : 0) + '%';
        track.appendChild(bar);
        row.appendChild(track);
        row.appendChild(node('span', 'speed-rate', speed(item.mbps)));
        view.rows.appendChild(row);
      });
      var summary = best ? 'Быстрее всего — ' + serverName(best.server) + '. ' : '';
      if (!best) view.note.textContent = 'Не удалось загрузить тестовый файл. Проверьте подключение и повторите тест.';
      else if (last.message) view.note.textContent = summary + last.message;
      else if (!last.submit) view.note.textContent = summary + 'Доступен только локальный тест. Не удалось получить параметры сайта.';
      else {
        view.submit.hidden = false;
        view.note.textContent = summary + 'Soap4me может выбрать сервер по замеру. При отправке результаты также попадут в статистику сервиса.';
      }
    }
    function cancel() {
      if (!running) return false;
      var run = running;
      running = null;
      clearTimeout(run.timer);
      if (run.job) run.job.cancel();
      drawResults();
      return true;
    }
    this.cancel = cancel;
    this.leave = function () { view = null; cancel(); };
    this.reset = function () {
      this.leave();
      last = null;
      videoServer = '';
      connected = null;
      clearTimeout(timer);
      header();
    };
    function start() {
      if (!view || ui.mock || cancel() || (last && last.sending)) return;
      if (last && last.submit) {
        last.submit = null;
        last.message = 'Для отправки в Soap4me повторите тест.';
      }
      var run = running = {};
      view.run.textContent = 'Отменить тест';
      view.submit.hidden = true;
      ui.clear(view.rows);
      view.note.textContent = 'Получаем список серверов…';
      ui.api.getSpeedTest(view.profileId).catch(function () {
        // The public files can still be tested if the website session expired.
        return {servers: BASE};
      }).then(function (plan) {
        if (running !== run) return;
        var track = ui.node('div', 'speed-track');
        var fill = ui.node('span');
        track.appendChild(fill);
        view.rows.appendChild(track);
        function tick() {
          if (running !== run) return;
          var left = Math.max(0, 25 - Math.floor((Date.now() - run.start) / 1000));
          view.note.textContent = 'Сервер ' + (run.index + 1) + ' из ' + plan.servers.length + ' · ' +
            serverName(plan.servers[run.index]) + ' · ' + run.percent + '% · до ' + left + ' с';
          clearTimeout(run.timer);
          run.timer = setTimeout(tick, 1000);
        }
        run.job = root.SoapNetwork.measure(plan.servers, function (i, percent) {
          if (running !== run) return;
          if (run.index !== i) run.start = Date.now();
          run.index = i;
          run.percent = percent;
          fill.style.width = (100 * i + percent) / plan.servers.length + '%';
          tick();
        });
        return run.job.promise.then(function (rows) {
          if (running !== run) return;
          clearTimeout(run.timer);
          running = null;
          var best = null;
          rows.forEach(function (row) { if (row.mbps > 0 && (!best || row.mbps > best.mbps)) best = row; });
          last = {rows: rows, best: best, time: Date.now(), submit: plan.submit};
          if (best) connected = true;
          clearTimeout(timer);
          timer = setTimeout(function () {
            if (last) {
              last.submit = null;
              last.message = 'Замер устарел. Повторите тест.';
              if (!running) {
                if (view && document.activeElement === view.submit) ui.focus(view.run);
                drawResults();
              }
            }
            header();
          }, FRESH_MS);
          drawResults();
          header();
        });
      }).catch(function () {
        if (running !== run) return;
        clearTimeout(run.timer);
        running = null;
        drawResults();
        view.note.textContent = 'Не удалось провести тест. Повторите попытку.';
      });
    }
    function send() {
      var sample = last;
      if (!sample || !sample.submit || !sample.best || running || !view || view.submit.hidden) return;
      if (Date.now() - sample.time >= FRESH_MS) {
        sample.submit = null;
        sample.message = 'Замер устарел. Повторите тест.';
        drawResults();
        ui.focus(view.run);
        return;
      }
      ui.confirm(view.submit, function () {
        if (last !== sample || !sample.submit || running) return;
        var post = sample.submit;
        sample.submit = null;
        sample.sending = true;
        sample.message = 'Отправляем результат…';
        ui.focus(view.run);
        drawResults();
        function finish(message) {
          if (last !== sample) return;
          sample.sending = false;
          sample.message = message;
          drawResults();
        }
        post(sample.rows.map(function (row) { return row.metric; })).then(function () {
          finish('Результат принят. Дальнейший выбор сервера выполняет Soap4me.');
        }, function () {
          finish('Не удалось подтвердить отправку. Для новой попытки повторите тест.');
        });
      }, 'Отправить в статистику Soap4me? Ещё OK');
    }
    this.panel = function (profileId) {
      var panel = ui.node('div', 'speed-panel');
      panel.appendChild(ui.node('h2', '', 'Скорость до Soap4me'));
      if (videoServer) panel.appendChild(ui.node('p', 'video-server', 'Сервер последнего видео · ' + videoServer));
      view = {
        profileId: profileId, rows: ui.node('div', 'speed-rows'), note: ui.node('p', 'muted'),
        run: ui.button('', '', start, 'speed-test'),
        submit: ui.button('Передать замер для выбора сервера', '', send, 'speed-submit')
      };
      [view.run, view.submit].forEach(function (item) { item.setAttribute('data-confirm', 'true'); });
      panel.appendChild(view.rows);
      panel.appendChild(view.note);
      panel.appendChild(view.run);
      panel.appendChild(view.submit);
      drawResults();
      header();
      return panel;
    };
  }
  root.SoapDiagnostics = Diagnostics;
}(window));

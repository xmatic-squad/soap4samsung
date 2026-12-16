/* Playback controls shared by ordinary media, channels and repeat sessions.
 * Everything in the controller is local to the current session. A stream URL
 * lives only in the API result passed directly to the player. */
(function (root) {
  'use strict';
  var LEVEL = ['', 'SD', '720p', 'Full HD', '4K'];
  var INTERVAL = ['Заставка', 'Предыдущее содержание'];
  var SECONDS = 7;

  function clock(seconds) {
    var whole = Math.max(0, Math.floor(seconds));
    return Math.floor(whole / 60) + ':' + ('0' + whole % 60).slice(-2);
  }
  function decimal(value) { return Number(value).toFixed(1).replace('.', ','); }
  function rate(mbps) { return mbps ? decimal(mbps) + ' Мбит/с' : 'Нет данных'; }
  function stamp(ms) {
    var d = new Date(ms);
    function pad(v) { return ('0' + v).slice(-2); }
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '  ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function validInterval(value, duration) {
    return Array.isArray(value) && value.length === 2 && value.every(function (sec) {
      return typeof sec === 'number' && Math.floor(sec) === sec && sec >= 0 && sec * 1000 < duration;
    }) && value[0] < value[1];
  }

  function Playback(ui) {
    var self = this;
    var player = ui.player;
    var diagnostics = ui.diagnostics;
    var ctx = null;
    var current = null;
    var request = 0;
    var panel = null;
    var opener = null;
    var hold = null;
    var enterDown = false;
    var deadline = null;
    var clockId = null;
    var sleepLabel = ui.node('span', 'pb-sleep');
    var hint = ui.node('button', 'pb-skip');
    var skip = null;
    var lastInfo = null;
    var alarm = null;
    var returnPaused = null;
    var host = ui.node('div', 'pb-layer');
    ui.el('player-view').setAttribute('tabindex', '-1');
    host.hidden = hint.hidden = sleepLabel.hidden = true;
    document.body.appendChild(host);
    document.body.appendChild(hint);
    ui.el('player-controls').appendChild(sleepLabel);

    function later(fn, ms) { clearAlarm(); alarm = setTimeout(fn, ms); }
    function clearAlarm() { clearTimeout(alarm); alarm = null; }
    function dismiss(resume) {
      if (!panel) return;
      var restore = opener;
      var paused = returnPaused;
      clearAlarm();
      if (panel.probe) diagnostics.cancelProbe();
      panel = opener = returnPaused = null;
      host.hidden = true;
      host.textContent = '';
      if (!player.active && restore && document.body.contains(restore)) ui.focus(restore);
      if (player.active && resume) {
        if (paused !== null && player.setPaused) player.setPaused(paused);
        ui.focus(ui.el('player-view'));
        if (player.showControls) player.showControls();
        updateSkip(player.currentTime);
      }
    }
    function close() { dismiss(true); }
    function pauseMenu() {
      if (player.ready && !player.pendingSeek && !player.seekBusy && player.setPaused && returnPaused === null) {
        returnPaused = !!player.paused;
        player.setPaused(true);
      }
    }

    // One focus owner for all sheets, including the gap between two streams.
    function show(title, rows, selected, options) {
      options = options || {};
      if (!panel) opener = document.activeElement;
      if (panel && panel.probe) diagnostics.cancelProbe();
      clearAlarm();
      host.textContent = '';
      hint.hidden = true;
      skip = null;
      host.hidden = false;
      var box = ui.node('section', 'pb-panel' + (options.wide ? ' pb-wide' : ''));
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', title);
      host.appendChild(box);
      if (options.label) box.appendChild(ui.node('p', 'pb-eyebrow', options.label));
      box.appendChild(ui.node('h2', '', title));
      var note = ui.node('p', 'pb-note', options.note || '');
      box.appendChild(note);
      var lineValues = [];
      if (options.lines) {
        var items = ui.node('div', 'pb-data');
        options.lines.forEach(function (pair) {
          var line = ui.node('div', 'pb-line');
          line.appendChild(ui.node('span', '', pair[0]));
          lineValues.push(line.appendChild(ui.node('span', '', pair[1])));
          items.appendChild(line);
        });
        box.appendChild(items);
      }
      var list = ui.node('div', 'pb-list');
      box.appendChild(list);
      var model = panel = {at: selected || 0, buttons: [], note: note, options: options, lineValues: lineValues};
      rows.forEach(function (row, index) {
        var button = ui.button('', 'pb-item' + (row.marked ? ' pb-current' : ''), function () {
          if (panel !== model) return;
          model.at = index;
          if (row.run) row.run();
        }, 'pb-' + row.key);
        button.appendChild(ui.node('span', 'pb-text', row.text));
        if (row.unavailable) button.setAttribute('aria-disabled', 'true');
        if (row.value) button.appendChild(ui.node('span', 'pb-value', row.value));
        list.appendChild(button);
        model.buttons.push(button);
      });
      box.appendChild(ui.node('p', 'pb-hint', options.hint || '↑ ↓  Выбор      OK  Подтвердить      Назад  Закрыть'));
      ui.focus(model.buttons[model.at]);
      return model;
    }
    function action(text, key, run, value) { return {text: text, key: key, run: run, value: value}; }

    function sleepText() {
      if (!deadline) return 'Выкл';
      if (deadline === 'end') return 'До конца серии';
      return clock(Math.ceil((deadline - Date.now()) / 1000));
    }
    function expired() { return typeof deadline === 'number' && deadline <= Date.now(); }
    function refreshSleep() {
      clearTimeout(clockId);
      sleepLabel.hidden = !deadline;
      if (!deadline) return;
      if (expired()) {
        deadline = null;
        sleepLabel.hidden = true;
        request++;
        dismiss(false);
        if (player.active) player.stop(true, 'Таймер сна остановил просмотр', 'sleep');
        else if (current && current.interrupted) finishInterrupted('sleep');
        else {
          ui.cancelPending();
          self.reset();
          ui.toast('Таймер сна остановил просмотр');
        }
        return;
      }
      sleepLabel.textContent = 'Сон · ' + sleepText();
      if (panel && panel.options.timer) panel.note.textContent = 'Осталось · ' + sleepText();
      if (deadline !== 'end') clockId = setTimeout(refreshSleep, Math.min(1000, deadline - Date.now()));
    }
    this.setSleep = function (minutes) {
      deadline = minutes === 'end' ? 'end' :
        [15, 30, 45, 60].indexOf(minutes) >= 0 ? Date.now() + minutes * 60000 : null;
      refreshSleep();
    };
    this.blockNext = function (reason) {
      return reason === 'sleep' || (deadline === 'end' || expired()) && (reason === 'ended' || reason === 'skip');
    };
    function timerMenu() {
      function set(value) {
        self.setSleep(value);
        close();
        ui.toast(value ? 'Таймер сна · ' + sleepText() : 'Таймер сна выключен');
      }
      var rows = [15, 30, 45, 60].map(function (minutes) {
        return action(minutes + ' минут', 'sleep-' + minutes, function () { set(minutes); });
      });
      if (ctx && !ctx.movie) rows.push(action('До конца серии', 'sleep-end', function () { set('end'); }));
      if (deadline) rows.push(action('Выключить таймер', 'sleep-off', function () { set(0); }));
      show('Таймер сна', rows, 0, {timer: true, note: deadline ? 'Осталось · ' + sleepText() : 'Сейчас выключен'});
    }
    this.next = function (episode, start) {
      if (!ui.pref('autoplay', true) || self.blockNext('ended') || document.hidden) return false;
      var end = Date.now() + SECONDS * 1000;
      function watch() {
        if (panel !== sheet || document.hidden) return;
        if (expired()) { refreshSleep(); return; }
        dismiss(false);
        start();
      }
      var sheet = show(ui.episodeTitle(episode), [
        action('Смотреть сейчас', 'next-watch', watch),
        action('Остановиться', 'next-cancel', self.reset)
      ], 0, {label: 'ДАЛЕЕ  ·  СЕЗОН ' + episode.season + '  ·  СЕРИЯ ' + episode.episode, back: self.reset});
      function tick() {
        if (panel !== sheet) return;
        var left = Math.ceil((end - Date.now()) / 1000);
        if (left <= 0) { watch(); return; }
        sheet.note.textContent = 'Начнётся через ' + left + ' с';
        later(tick, 1000);
      }
      tick();
      return true;
    };

    function rememberStats() {
      if (player.metrics) lastInfo = {stats: player.metrics(), server: diagnostics.server()};
    }
    function videoLines(stats, server) {
      var lines = [];
      if (stats) {
        lines.push(['Сервер', server || 'Нет данных'], ['Разрешение', stats.resolution || 'Нет данных'],
          ['Битрейт видео', rate(stats.bitrate / 1000000)]);
        if (stats.bandwidth) lines.push(['Заявлено в HLS', rate(stats.bandwidth / 1000000)]);
        lines.push(['Запуск', stats.startupMs === null ? 'Загрузка…' : decimal(stats.startupMs / 1000) + ' с'],
          ['Буферизация', stats.stalls + ' раз  ·  ' + decimal(stats.waitMs / 1000) + ' с']);
      }
      return lines;
    }
    function historyPage(index) {
      var records = diagnostics.history();
      var from = index || 0;
      var lines = records.slice(from, from + 5).map(function (record) {
        return [stamp(record.time), record.rows.map(function (row) {
          var error = row.failure === 'timeout' ? 'таймаут' : row.failure === 'network' ? 'сеть' : 'ответ';
          return row.server.slice(4).toUpperCase() + ' ' + (row.mbps ? decimal(row.mbps) : error);
        }).join('    ')];
      });
      var rows = [];
      if (records.length > 5) rows.push(action(from ? 'Более свежие' : 'Более ранние', 'history-page', function () {
        historyPage(from ? 0 : 5);
      }));
      if (records.length) rows.push(action('Очистить историю замеров', 'history-clear', function () {
        show('Очистить историю замеров?', [
          action('Отмена', 'history-back', function () { historyPage(from); }),
          action('Очистить', 'history-confirm', function () {
            if (!diagnostics.clearHistory()) ui.toast('Не удалось очистить историю');
            historyPage();
          })
        ]);
      }));
      rows.push(action('Вернуться к сведениям', 'history-info', self.info));
      show('История замеров', rows, 0, {wide: true, lines: lines,
        note: records.length ? 'Мбит/с по узлам или причина ошибки' : 'Замеров пока нет', back: self.info});
    }
    function probe() {
      var sheet = show('Проверка соединения', [action('Отменить', 'probe-back', self.info)], 0, {back: self.info});
      var states = {api: 'Проверяем…', site: 'Проверяем…', cdn: 'Проверяем…'};
      function paint() {
        sheet.note.textContent = 'API  ·  ' + states.api + '\nСайт  ·  ' + states.site + '\nCDN  ·  ' + states.cdn;
      }
      paint();
      sheet.probe = diagnostics.probe(function (type, message, done) {
        if (panel !== sheet) return;
        states[type] = message;
        paint();
        if (done) sheet.buttons[0].textContent = 'Готово';
      });
      if (!sheet.probe) {
        sheet.note.textContent = 'Завершите текущий замер и повторите проверку.';
        sheet.buttons[0].textContent = 'Назад';
      }
    }
    this.info = function () {
      var active = player.active && ctx;
      if (active) rememberStats();
      var stats = lastInfo && lastInfo.stats;
      var server = lastInfo && lastInfo.server;
      var lines = videoLines(stats, server);
      var mbps = server && diagnostics.speedFor(server);
      var note = active && ctx.episode ? ui.episodeTitle(ctx.episode) : '';
      if (mbps && stats && mbps * 1000000 < stats.bandwidth) {
        note += (note ? '\n' : '') + 'Замер ' + rate(mbps) + ' ниже заявленного битрейта. Попробуйте снизить качество.';
      }
      var rows = [];
      if (active) {
        rows.push(action('Качество', 'quality', qualityMenu, LEVEL[current.quality]));
        rows.push(action('Таймер сна', 'sleep', timerMenu, sleepText()));
        if (ctx.episode) rows.push(action('Пропуски сезона', 'intervals', intervalsMenu));
      } else {
        if (!ui.mock) rows.push(action('Проверить API, сайт и CDN', 'probe', probe, '≈ 30 МБ'));
        rows.push(action('История замеров', 'history', function () { historyPage(); }));
        rows.push(action('Закрыть', 'close', close));
        if (ui.mock) note = 'В деморежиме внешние проверки отключены.';
      }
      var sheet = show(active ? current.label : 'Диагностика', rows, 0, {lines: lines, note: note,
        label: active ? 'СВЕДЕНИЯ О ВИДЕО' : stats ? 'ПОСЛЕДНЕЕ ВИДЕО' : 'СЕТЬ И ВОСПРОИЗВЕДЕНИЕ'});
      // Only repaint cached counters. No AVPlay methods or network I/O on this timer.
      if (active && stats) later(function refresh() {
        if (sheet !== panel || !player.active) return;
        videoLines(player.metrics(), server).forEach(function (pair, i) {
          var value = sheet.lineValues[i];
          if (value && value.textContent !== pair[1]) value.textContent = pair[1];
        });
        later(refresh, 1000);
      }, 1000);
    };

    function fileFor(episode, level) {
      return ui.api.chooseRussianFile((episode.files || []).filter(function (file) {
        return file && (!level || Number(file.quality) === level);
      }));
    }
    function choose(episode, file, first) {
      if (player.pendingSeek || player.seekBusy) { ui.toast('Дождитесь окончания перемотки'); return; }
      dismiss(false);
      if (deadline === 'end') self.setSleep(0);
      ui.chooseEpisode(episode, file, first);
    }
    function episodeActions(episode, file, back) {
      show(ui.episodeTitle(episode), [
        action('Продолжить', 'resume', function () { choose(episode, file, false); }),
        action('Смотреть сначала', 'from-start', function () { choose(episode, file, true); })
      ], 0, {label: 'СЕЗОН ' + episode.season + '  ·  СЕРИЯ ' + episode.episode, back: back});
    }
    function actionsMenu() {
      var rows = [action('Качество', 'quality', qualityMenu, LEVEL[current.quality]),
        action('Таймер сна', 'sleep', timerMenu, sleepText())];
      if (ctx.episode) rows.push(action('Пропуски сезона', 'intervals', intervalsMenu));
      rows.push(action('Сведения о видео', 'info', self.info));
      show('Управление', rows, 0);
    }
    function picker() {
      pauseMenu();
      if (!ctx.episodes || !ctx.episodes.length || ctx.queue || ctx.movie) { actionsMenu(); return; }
      var seasons = [];
      var items = Object.create(null);
      ctx.episodes.forEach(function (episode) {
        var key = String(episode.season);
        if (!items[key]) { seasons.push(key); items[key] = []; }
        items[key].push(episode);
      });
      var season = Math.max(0, seasons.indexOf(String(ctx.episode.season)));
      var at = Math.max(0, items[seasons[season]].indexOf(ctx.episode));
      function draw() {
        var list = items[seasons[season]];
        var start = Math.max(0, Math.min(at - 2, list.length - 5));
        var rows = [action('Управление', 'actions', actionsMenu, 'Качество · Сон · Пропуски')];
        list.slice(start, start + 5).forEach(function (episode) {
          var file = fileFor(episode);
          var item = action(episode.episode + '   ' + ui.episodeTitle(episode), 'episode-' + episode.season + '-' + episode.episode,
            file ? function () { episodeActions(episode, file, draw); } : null,
            !file ? 'Нет озвучки' : ui.watched(episode) ? '✓' : LEVEL[file.quality]);
          item.unavailable = !file;
          item.marked = episode === ctx.episode;
          rows.push(item);
        });
        var model = show('Сезон ' + seasons[season], rows, at < 0 ? 0 : 1 + at - start, {
          label: 'СЕРИИ  ·  ' + (at < 0 ? '' : at + 1 + ' ИЗ ') + list.length,
          hint: '← →  Сезон      ↑ ↓  Серия      OK  Выбрать      Назад  Закрыть',
          move: function (code) {
            if (code === 37 || code === 39) {
              var target = season + (code === 37 ? -1 : 1);
              if (target >= 0 && target < seasons.length) { season = target; at = 0; draw(); }
            } else {
              at = model.at === 0 ? -1 : start + model.at - 1;
              at = Math.max(-1, Math.min(list.length - 1, at + (code === 38 ? -1 : 1)));
              draw();
            }
          }
        });
      }
      draw();
    }

    function qualityMenu() {
      if (!current) return;
      var rows = current.levels.map(function (level) {
        return action(LEVEL[level], 'quality-' + level, function () {
          if (current.quality === level) close();
          else reload(level);
        }, current.quality === level ? 'Сейчас' : '');
      });
      if (!rows.length) rows.push(action('Назад', 'close', close));
      show('Качество видео', rows, Math.max(0, current.levels.indexOf(current.quality)),
        {note: rows.length < 2 ? 'Других вариантов с русской озвучкой нет.' : 'Только для этого видео. По умолчанию — максимальное с русской озвучкой.'});
    }
    function lower() {
      return current && current.levels.filter(function (level) { return level < current.quality; })[0];
    }
    function suggestion(count) {
      if (!current || count < 2 || current.offered || panel || !lower()) return;
      current.offered = true;
      var level = lower();
      show('Видео часто останавливается', [
        action('Перейти на ' + LEVEL[level], 'lower', function () { reload(level); }),
        action('Оставить ' + LEVEL[current.quality], 'stay', close)
      ], 0, {note: 'Можно снизить качество и продолжить с этого же места.'});
    }
    player.options.onStall = suggestion;

    function finishInterrupted(reason) {
      if (!current || !current.interrupted) return;
      request++;
      dismiss(false);
      current.interrupted = null;
      player.options.onStop(reason === 'sleep' ? 'Таймер сна остановил просмотр' : '', reason || 'cancel');
    }
    function cancelRetry() { finishInterrupted('cancel'); }
    function retry(automatic) {
      var rows = [action('Повторить', 'retry', function () { reload(current.quality); })];
      var level = lower();
      if (!automatic && level) rows.push(action('Снизить до ' + LEVEL[level], 'lower', function () { reload(level); }));
      rows.push(action('Остановиться', 'retry-cancel', cancelRetry));
      var sheet = show('Прервалась загрузка видео', rows, 0,
        {note: automatic ? 'Повтор через 3 с · Назад — отменить' : 'Проверьте соединение и повторите попытку.', back: cancelRetry});
      if (automatic) {
        var due = Date.now() + 3000;
        later(function tick() {
          if (panel !== sheet || document.hidden) return;
          var left = Math.ceil((due - Date.now()) / 1000);
          if (sheet.at !== 0) { sheet.note.textContent = 'Автоповтор отменён'; return; }
          if (left <= 0) { reload(current.quality); return; }
          sheet.note.textContent = 'Повтор через ' + left + ' с · Назад — отменить';
          later(tick, 1000);
        }, 1000);
      }
    }
    function validRun(token) {
      return token === request && current && !document.hidden && !expired() &&
        current.profile === ui.profile() && current.session === ui.api.getToken();
    }
    function reload(level) {
      var interrupted = current.interrupted;
      if (!interrupted && (!player.active || player.pendingSeek || player.seekBusy || player.seekTarget != null)) {
        ui.toast('Дождитесь окончания перемотки');
        return;
      }
      var file = !ctx.movie && (level === current.quality ? ctx.file : fileFor(ctx.episode, level));
      if (!ctx.movie && !file) { ui.toast('Нет подходящей озвучки'); return; }
      if (!interrupted) pauseMenu();
      var paused = interrupted ? interrupted.paused : returnPaused === null ? !!player.paused : returnPaused;
      var point = interrupted ? interrupted.position : (player.snapshot() || {}).positionMs;
      if (!interrupted && ctx.movie && player.moviePosition) {
        var nativePosition = player.moviePosition();
        if (nativePosition !== null) point = nativePosition;
      }
      var token = ++request;
      var requestedAt = Date.now();
      function cancel() {
        request++;
        if (interrupted) cancelRetry();
        else close();
      }
      show('Получаем видео…', [action('Отменить', 'cancel', cancel)], 0, {back: cancel});
      var job = ctx.movie ? ui.api.getMoviePlayback(ctx.movie.id, current.profile, level || undefined, player.av ? point : 0) :
        ui.api.getPlayback(ctx.show.sid, file);
      job.then(function (playback) {
        if (!validRun(token)) return;
        dismiss(false);
        if (!interrupted) ui.save(player.snapshot(), true);
        current.interrupted = null;
        current.quality = level || playback.quality;
        if (ctx.movie) current.levels = playback.qualities || [];
        else {
          ctx.file = file;
          if (!ctx.queue) ui.changedFile(file);
        }
        playback.requestedAt = requestedAt;
        playback.start_from = (point || 0) / 1000;
        playback.paused = paused;
        current.startMs = point || 0;
        diagnostics.media(playback.stream);
        player.start(playback, current.label);
      }, function (error) {
        if (!validRun(token)) return;
        if (error && (error.code === 'SITE_AUTH_REQUIRED' || error.code === 'AUTH_REQUIRED')) {
          if (interrupted) cancelRetry();
          else { dismiss(false); player.stop(true); }
          ui.auth(error);
          return;
        }
        if (interrupted) { retry(false); return; }
        show('Не удалось сменить качество', [
          action('Повторить', 'retry', function () { reload(level); }),
          action('Вернуться к видео', 'stay', close)
        ]);
      });
    }

    function intervalKey() { return 'skip-' + ctx.show.sid + '-' + ctx.episode.season; }
    function readIntervals() {
      var pair = ui.pref(intervalKey(), []);
      return [0, 1].map(function (index) {
        return pair && validInterval(pair[index], Infinity) ? pair[index].slice() : null;
      });
    }
    function intervalsMenu() {
      if (!player.duration) { ui.toast('Дождитесь начала видео'); return; }
      pauseMenu();
      var rows = INTERVAL.map(function (title, index) {
        var entry = current.intervals[index];
        return action(title, 'interval-' + index, function () { editInterval(index); },
          entry ? clock(entry[0]) + ' – ' + clock(entry[1]) : 'Настроить');
      });
      show('Пропуски сезона ' + ctx.episode.season, rows, 0, {note: 'Промежутки действуют для этого сезона на телевизоре.'});
    }
    function editInterval(index) {
      var limit = Math.ceil(player.duration / 1000) - 1;
      var here = Math.min(limit, Math.floor(player.currentTime / 1000));
      var original = current.intervals[index];
      var value = original ? original.slice() : [here, Math.min(here + 30, limit)];
      function save(next) {
        var intervals = current.intervals.slice();
        var other = intervals[1 - index];
        if (next && !validInterval(next, player.duration)) {
          ui.toast('Начало должно быть раньше конца, в пределах серии.');
          return;
        }
        if (next && other && next[0] < other[1] && next[1] > other[0]) {
          ui.toast('Заставка и пересказ пересекаются. Измените границы.');
          return;
        }
        intervals[index] = next;
        if (!ui.putPref(intervalKey(), intervals)) { ui.toast('Не удалось сохранить настройку.'); return; }
        current.intervals = intervals;
        close();
        ui.toast(next ? 'Промежуток сохранён для сезона' : 'Пропуск удалён');
      }
      var rows = ['Начало', 'Конец'].map(function (label, i) {
        return action(label, 'bound-' + i, function () { adjust(i, 0); });
      });
      rows.push(action('Сохранить для сезона', 'save', function () { save(value); }));
      if (original) rows.push(action('Удалить пропуск', 'delete', function () { save(null); }));
      var sheet = show(INTERVAL[index], rows, 0, {note: '← →  Изменить на секунду     ◀◀ ▶▶  На 10 секунд\nOK на границе — взять текущую позицию ' + clock(here),
        back: intervalsMenu, step: function (amount) { if (sheet.at <= 1) adjust(sheet.at, amount); }});
      function adjust(i, amount) {
        value[i] = Math.min(limit, Math.max(0, amount ? value[i] + amount : here));
        paint();
      }
      function paint() {
        for (var i = 0; i < 2; i++) sheet.buttons[i].textContent = rows[i].text + '   ‹  ' + clock(value[i]) + '  ›';
      }
      paint();
    }
    function updateSkip(time) {
      if (!current || !current.intervals) return;
      var found = null;
      if (!panel && !player.pendingSeek && !player.seekBusy && player.seekTarget == null) {
        current.intervals.forEach(function (value, i) {
          if (validInterval(value, player.duration) && time >= value[0] * 1000 && time < value[1] * 1000) found = i;
        });
      }
      if (skip === found) return;
      skip = found;
      hint.hidden = skip === null;
      if (!hint.hidden) hint.textContent = 'OK   Пропустить ' + (skip ? 'предыдущее содержание' : 'заставку');
    }
    function skipNow() {
      if (!player.active || !current || skip === null) return false;
      updateSkip(player.currentTime);
      if (skip === null) return false;
      player.seek(current.intervals[skip][1] * 1000 - player.currentTime);
      skip = null;
      hint.hidden = true;
      return true;
    }
    hint.addEventListener('click', skipNow);
    player.options.onTime = updateSkip;

    this.start = function (playback, label, context) {
      if (expired()) {
        self.setSleep(0);
        player.options.onStop('Таймер сна остановил просмотр', 'sleep');
        return;
      }
      request++;
      dismiss(false);
      ctx = context;
      current = {label: label, profile: ui.profile(), session: ui.api.getToken(),
        startMs: (Number(playback.start_from) || 0) * 1000,
        quality: ctx.movie ? playback.quality : Number(ctx.file && ctx.file.quality),
        levels: ctx.movie ? playback.qualities || [] : [4, 3, 2, 1].filter(function (level) {
          return !!fileFor(ctx.episode, level);
        }), intervals: ctx.episode ? readIntervals() : null};
      if (ctx.requestedAt !== undefined) playback.requestedAt = ctx.requestedAt;
      if (ctx.movie && deadline === 'end') self.setSleep(0);
      var controls = ui.el('player-controls').querySelector('.player-actions');
      if (controls && controls.children.length > 1) {
        var text = controls.children[1];
        var next = ui.el('holiday-next');
        text.textContent = 'OK — пауза · ← → — перемотка · ↑ — сведения ' +
          (ctx.queue ? '' : '· ↓ — ' + (ctx.movie ? 'управление ' : 'серии ')) +
          '· Удерживайте ▶Ⅱ для таймера ';
        text.appendChild(next);
        text.appendChild(ui.node('span', '', '· Назад — вернуться'));
      }
      player.start(playback, label);
    };
    this.stopped = function (message, reason, snapshot) {
      request++;
      self.blur();
      rememberStats();
      hint.hidden = true;
      skip = null;
      var paused = returnPaused !== null ? returnPaused : player.wasPaused;
      dismiss(false);
      if (reason !== 'network' || !current || document.hidden || expired()) return false;
      if (snapshot) ui.save(snapshot, true);
      current.interrupted = {position: snapshot ? snapshot.positionMs : current.startMs, paused: paused};
      var automatic = !current.retried;
      current.retried = true;
      retry(automatic);
      return true;
    };
    this.reset = function () {
      request++;
      self.blur();
      self.setSleep(0);
      dismiss(false);
      hint.hidden = true;
      skip = null;
      var interrupted = current && current.interrupted;
      current = ctx = null;
      if (interrupted && !player.active) player.options.onStop('', 'cancel');
    };
    this.clearInfo = function () { lastInfo = null; };
    this.blur = function () {
      if (hold) clearTimeout(hold.timer);
      hold = null;
      enterDown = false;
    };
    this.up = function (code) {
      if (code === 13) enterDown = false;
      if (hold && hold.code === code) {
        var press = hold;
        hold = null;
        clearTimeout(press.timer);
        if (!press.opened && player.active && !panel && player.handleKey) player.handleKey(code);
      }
    };
    this.key = function (code, event) {
      var back = code === 27 || code === 10009;
      if (code === 13 && enterDown) return true;
      if (hold && hold.code !== code) self.blur();
      if (panel) {
        var model = panel;
        var options = model.options;
        if (back) (options.back || close)();
        else if (code === 13 || code === 32) {
          if (!event.repeat && !enterDown) {
            enterDown = code === 13;
            model.buttons[model.at].click();
          }
        } else if (options.step && (code === 37 || code === 39 || code === 412 || code === 417)) {
          options.step(code === 37 ? -1 : code === 39 ? 1 : code === 412 ? -10 : 10);
        } else if (code >= 37 && code <= 40) {
          if (options.move) options.move(code);
          else {
            var offset = code === 37 || code === 38 ? -1 : 1;
            model.at = Math.max(0, Math.min(model.buttons.length - 1, model.at + offset));
            ui.focus(model.buttons[model.at]);
          }
        } else if (code === 413) {
          if (player.active) player.stop(true);
          else self.reset();
        }
        return true;
      }
      if (!player.active || !current) return false;
      if (code === 13 && skip !== null && skipNow()) { enterDown = true; return true; }
      if (code === 10252 || code === 32) {
        if (!hold && !event.repeat) {
          var press = hold = {code: code};
          press.timer = setTimeout(function () {
            if (hold !== press || !player.active || panel) return;
            press.opened = true;
            timerMenu();
          }, 600);
        }
        return true;
      }
      if (code === 38 || code === 457) {
        if (!event.repeat) self.info();
        return true;
      }
      if (code === 40 && (!ctx.queue || ctx.cycle)) {
        if (!event.repeat) picker();
        return true;
      }
      return false;
    };
  }
  root.SoapPlayback = Playback;
}(window));

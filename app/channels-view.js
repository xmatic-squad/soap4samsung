/* Remote-friendly channel editor and cycle browser. Playback belongs to main. */
(function (root) {
  'use strict';
  var Channels = root.SoapChannels;
  var Cycles = root.SoapRewatch;
  var Catalog = root.SoapCatalog;
  var PRESETS = [
    ['mix', 'Случайный канал', 'Серии из всего избранного'],
    ['short', 'За завтраком', 'Примерно до 25 минут'],
    ['comedy', 'Комедии', 'Все сериалы с жанром «Комедия»'],
    ['quiet', 'Перед сном', 'Комедии и семейные · с таймером'],
    ['nostalgia', 'Ностальгия', 'Выберите десятилетие']
  ];

  function View(ui) {
    var overlay = null;
    var sheet;
    var rows;
    var opener;
    var returnTo;
    var view = this;
    function close(restore) {
      if (!overlay) return;
      overlay.parentNode.removeChild(overlay);
      overlay = rows = sheet = returnTo = null;
      if (restore) ui.focusKey(opener);
      opener = null;
    }
    this.close = close;
    this.back = function () {
      if (!overlay) return false;
      if (returnTo) returnTo();
      else close(true);
      return true;
    };
    this.key = function (code, event) {
      if (!overlay) return false;
      if (code === 27 || code === 10009) return view.back();
      if (code === 13 || code === 32) {
        if (!event.repeat && overlay.contains(document.activeElement)) document.activeElement.click();
        return true;
      }
      var index = rows.findIndex(function (row) { return row.indexOf(document.activeElement) >= 0; });
      if (index < 0) { ui.focus(rows[0][0]); return true; }
      var row = rows[index];
      var column = row.indexOf(document.activeElement);
      if (code === 9) {
        var all = [].concat.apply([], rows);
        ui.focus(all[(all.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1) + all.length) % all.length]);
      } else if (code === 37 || code === 39) {
        ui.focus(row[column + (code === 37 ? -1 : 1)]);
      } else if (code === 38 || code === 40) {
        var target = rows[index + (code === 38 ? -1 : 1)];
        if (target) ui.focus(target[Math.min(column, target.length - 1)]);
      }
      return true;
    };
    this.active = function () { return !!overlay; };

    function panel(title, hint, back, key) {
      if (!overlay) {
        opener = key || document.activeElement.getAttribute('data-focus');
        overlay = ui.node('div', 'channel-overlay');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        ui.el('app-shell').appendChild(overlay);
      }
      returnTo = back;
      rows = [];
      ui.clear(overlay);
      overlay.setAttribute('aria-label', title);
      sheet = ui.node('div', 'channel-sheet');
      sheet.appendChild(ui.node('h2', '', title));
      var message = ui.node('p', 'muted', hint);
      sheet.appendChild(message);
      overlay.appendChild(sheet);
      return message;
    }
    function row(actions, list) {
      var container = ui.node('div', 'channel-actions');
      var buttons = actions.map(function (action) {
        var button = ui.button(action[0], action[2] || '', function () { action[1](button); });
        container.appendChild(button);
        return button;
      });
      rows.push(buttons);
      (list || sheet).appendChild(container);
      if (rows.length === 1) ui.focus(buttons[0]);
      return buttons;
    }
    function scroll() {
      var list = ui.node('div', 'channel-scroll');
      sheet.appendChild(list);
      return list;
    }
    function commit(data) {
      if (ui.putPref('channels', data)) return true;
      ui.toast('Не удалось сохранить канал на телевизоре.');
      return false;
    }
    function edit(data, existing, back) {
      var shows = ui.favorites();
      var name = existing ? existing.name : 'Мой канал';
      var unique = data.custom.reduce(function (id, item) { return Math.max(id, Number(item.id) + 1); }, Date.now());
      var draft = {name: name, id: existing ? existing.id : String(unique), weights: {}};
      var order = [0, 2, 4, 1];
      var labels = {0: 'Добавить', 1: 'Реже', 2: 'Обычно', 4: 'Чаще'};
      var selected = 0;
      var hint = panel(existing ? 'Изменить канал' : 'Свой канал', '', back);
      function updateHint() {
        hint.textContent = 'Выбрано сериалов · ' + selected + '     OK меняет частоту или убирает сериал. Назад отменяет правки.';
      }
      function save() {
        if (!Channels.save(data, draft)) { ui.toast('Добавьте в канал хотя бы один сериал.'); return; }
        if (!commit(data)) return;
        close(false);
        view.render('channel-' + draft.id);
      }
      var actions = [['Название · ' + name, function (button) {
        ui.editName('Название канала', draft.name, button, function (value) {
          draft.name = value.trim().slice(0, 40) || draft.name;
          button.textContent = 'Название · ' + draft.name;
          ui.focus(button);
        }, function () { ui.focus(button); });
      }], ['Сохранить', save, 'primary-button'], ['Отмена', view.back]];
      row(actions);
      var list = scroll();
      shows.forEach(function (show) {
        var sid = show.sid;
        if (existing && existing.weights[sid]) {
          draft.weights[sid] = existing.weights[sid];
          selected++;
        }
        var button = row([['', function () {
          var previous = draft.weights[sid] || 0;
          var value = order[(order.indexOf(previous) + 1) % order.length];
          if (!previous) selected++;
          if (value) draft.weights[sid] = value;
          else { delete draft.weights[sid]; selected--; }
          display();
          updateHint();
        }, 'channel-choice']], list)[0];
        button.appendChild(ui.node('span', '', Catalog.title(show)));
        var frequency = ui.node('b');
        button.appendChild(frequency);
        function display() {
          frequency.textContent = labels[draft.weights[sid] || 0];
          button.setAttribute('aria-pressed', draft.weights[sid] ? 'true' : 'false');
        }
        display();
      });
      updateHint();
    }

    function showOptions(data, custom) {
      var shows = Channels.select(custom.id, ui.favorites(), Catalog.hasGenre, custom);
      panel(custom.name, shows.length ? 'Сериалов в канале · ' + shows.length : 'Все сериалы убраны из избранного. Измените канал или добавьте сериалы в избранное.');
      if (shows.length) row([['Включить канал', function () {
        play(custom.id, custom.name, shows, data, custom.weights);
      }, 'primary-button']]);
      row([['Изменить канал', function () {
        edit(data, custom, function () { showOptions(data, custom); });
      }]]);
      var remove = row([['Удалить канал', function () {
        ui.confirm(remove, function () {
          Channels.remove(data, custom.id);
          if (!commit(data)) return;
          close(false);
          view.render('channel-new');
        }, 'Удалить канал навсегда?');
      }, 'channel-remove']])[0];
      remove.setAttribute('data-confirm', 'true');
    }
    function play(key, name, shows, profile, weights, minutes) {
      var focus = opener || 'channel-' + key;
      close(false);
      ui.play({key: key, name: name, shows: shows, data: profile, weights: weights, minutes: minutes}, focus);
    }
    function empty() {
      panel('Пока нет подходящих сериалов', 'Проверьте условия канала или добавьте сериалы в избранное.');
      row([['К каналам', view.back], ['Открыть сериалы', function () { close(false); ui.library('all'); }]]);
    }
    this.render = function (restore) {
      close(false);
      var shows = ui.favorites();
      var data = Channels.read(ui.pref('channels', {}));
      var content = ui.el('content');
      ui.clear(content);
      ui.clear(ui.el('pagination'));
      ui.el('section-summary').textContent = 'В каналах история просмотра не меняется. В плеере ↓ пропускает серию.';
      var grid = ui.node('div', 'channel-grid');
      content.appendChild(grid);
      function tile(key, name, hint, count, handler) {
        var card = ui.button('', 'channel-tile', handler, 'channel-' + key);
        card.appendChild(ui.node('span', 'channel-count', count));
        card.appendChild(ui.node('strong', '', name));
        card.appendChild(ui.node('span', 'channel-rule', hint));
        grid.appendChild(card);
      }
      PRESETS.forEach(function (preset) {
        var key = preset[0];
        var selected = Channels.select(key, shows, Catalog.hasGenre);
        tile(key, preset[1], preset[2], 'Сериалов · ' + selected.length, function () {
          if (!selected.length) { empty(); return; }
          if (key === 'quiet') {
            panel('Перед сном', 'Комедии и семейные сериалы без ужасов и триллеров. Когда остановить показ?');
            row([15, 30, 45, 60].map(function (minutes) {
              return [minutes + ' мин', function () { play(key, preset[1], selected, data, null, minutes); }];
            }));
            row([['В конце серии', function () { play(key, preset[1], selected, data, null, 'end'); }]]);
          } else if (key === 'nostalgia') {
            panel('Ностальгия', 'По году выхода первого сезона');
            var list = scroll();
            Channels.decades(selected).forEach(function (year) {
              var group = 'decade-' + year;
              var items = Channels.select(group, selected, Catalog.hasGenre);
              row([[year + '-е   ·   Сериалов ' + items.length, function () {
                play(group, year + '-е', items, data);
              }]], list);
            });
          } else play(key, preset[1], selected, data);
        });
      });
      tile('holiday', 'Новый год', 'Праздничные выпуски', 'Сериалов · ' + ui.holidayCount(), function () { ui.library('holiday'); });
      data.custom.forEach(function (custom) {
        var count = Channels.select(custom.id, shows, Catalog.hasGenre, custom).length;
        tile(custom.id, custom.name, 'Смотреть или изменить', 'Сериалов · ' + count, function () { showOptions(data, custom); });
      });
      tile('new', 'Свой канал', 'Выберите сериалы и частоту', '+ Создать', function () {
        if (shows.length) edit(data);
        else empty();
      });
      var cycles = ui.cycles();
      if (cycles.items.length) tile('cycles', 'Мои пересмотры', 'Отдельный прогресс и статистика',
        'В процессе · ' + Cycles.cards(cycles).length, function () { view.cycles(); });
      ui.focusKey(restore || 'channel-mix', grid.firstChild);
    };

    function label(key) { return 'S' + key.replace(':', 'E'); }
    this.newCycle = function (season, counts, trigger) {
      panel('Новый пересмотр', 'Начните с первой серии с русской озвучкой. Обычные отметки и позиции сохранятся.', null, trigger);
      function add(text, selection, total) {
        row([[text + '   ·   Серий ' + total, function () {
          if (!total) { ui.toast('Нет серий с русской озвучкой.'); return; }
          close(false);
          ui.create(selection, trigger);
        }]]);
      }
      add('Сезон ' + season, season, counts.season);
      add('Весь сериал', null, counts.all);
    };
    this.cycles = function (show, trigger, start) {
      var data = ui.cycles();
      var items = data.items.filter(function (c) { return !show || String(show.sid) === c.show.sid; });
      var finished = items.filter(function (c) { return !Cycles.next(c); }).length;
      function back() { view.cycles(show, trigger, start); }
      panel('Мои пересмотры', items.length ? 'В процессе · ' + (items.length - finished) + '     Завершено · ' + finished :
        'Здесь появятся отдельные пересмотры сезона и сериала.', null, trigger);
      if (start) row([['Начать новый пересмотр', function () { close(false); start(); }]]);
      var list = scroll();
      items.forEach(function (cycle) {
        var scope = cycle.season === null ? 'Весь сериал' : 'Сезон ' + cycle.season;
        var name = Catalog.title(cycle.show) + ' · ' + scope;
        var next = Cycles.next(cycle);
        var status = next ? Cycles.done(cycle) + ' из ' + cycle.list.length + ' · ' + label(next) : 'Завершён · ' + cycle.list.length;
        function resume(key) {
          var focus = opener;
          close(false);
          ui.resume(cycle.id, key, focus);
        }
        row([[name + '   ·   ' + status, function () {
          panel(name, status + '     Просмотренные выпуски можно включить ещё раз.', back);
          if (next) {
            var remove = row([['Продолжить · ' + label(next), function () { resume(); }, 'primary-button'],
              ['Удалить пересмотр', function () {
                ui.confirm(remove, function () {
                  data.items = data.items.filter(function (item) { return item.id !== cycle.id; });
                  if (!ui.putPref('cycles', data)) { ui.toast('Не удалось удалить пересмотр.'); return; }
                  if (!show && !data.items.length) { close(false); view.render('channel-new'); }
                  else back();
                }, 'Удалить пересмотр?');
              }, 'channel-remove']])[1];
            remove.setAttribute('data-confirm', 'true');
          }
          var grid = scroll();
          for (var i = 0; i < cycle.list.length; i += 4) {
            row(cycle.list.slice(i, i + 4).map(function (key) {
              var progress = cycle.progress[key];
              return [label(key) + (progress === true ? '  ✓' : progress ? '  ·  ' + Math.floor(progress / 60000) + ' мин' : ''),
                function () { resume(key); }];
            }), grid);
          }
        }]], list);
      });
    };
  }
  root.SoapChannelView = View;
}(window));

/* One profile preference owns the typed references and a small shared card
   index. Opening a folder, a pin or the restore list never needs a catalog GET. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SoapFolders = factory();
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var DEFAULTS = ['Смотрим сейчас', 'Посмотреть позже', 'Пересматриваем',
    'Для совместного просмотра', 'Заброшенные', 'Любимые фильмы'];
  function key(card, movie) {
    var id = card && card[movie ? 'id' : 'sid'];
    return /^[1-9]\d{0,14}$/.test(String(id)) ? (movie ? 'm' : 's') + id : '';
  }
  function nameOf(raw) {
    return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 100).trim() : '';
  }
  function cardCopy(card, movie) {
    var field = movie ? 'id' : 'sid';
    var copy = {};
    copy[field] = String(card[field]);
    ['title_ru', 'title', 'title_original', 'soap_ru', 'soap', 'franchise', 'countries'].forEach(function (name) {
      if (typeof card[name] === 'string' && card[name]) copy[name] = card[name].slice(0, 250);
    });
    ['year', 'imdb_rating', 'kinopoisk_rating', 'soap_rating', 'runtime', 'unwatched', 'status', 'watching'].forEach(function (name) {
      if (/^\d{1,8}(?:\.\d+)?$/.test(String(card[name]))) copy[name] = Number(card[name]);
    });
    ['4k', 'watched'].forEach(function (name) {
      if (card[name] === true || card[name] === '1' || card[name] === 1) copy[name] = 1;
    });
    if (card.covers) {
      copy.covers = {};
      ['small', 'big'].forEach(function (size) {
        var src = card.covers[size];
        if (typeof src === 'string' && /^https?:\/\/[^\s/?#@]+\/[^\s?#]{1,512}$/i.test(src)) copy.covers[size] = src;
      });
    }
    return copy;
  }
  function validRefs(raw, cards) {
    var seen = Object.create(null);
    return Array.isArray(raw) ? raw.filter(function (ref) {
      if (typeof ref !== 'string' || seen[ref] || !cards[ref]) return false;
      seen[ref] = true;
      return true;
    }) : [];
  }
  function read(raw) {
    raw = raw || {};
    var cards = Object.create(null);
    Object.keys(raw.cards || {}).forEach(function (ref) {
      var movie = ref[0] === 'm';
      if (ref && key(raw.cards[ref], movie) === ref) cards[ref] = cardCopy(raw.cards[ref], movie);
    });
    var groups = [];
    var index = Object.create(null);
    var names = Object.create(null);
    var initial = Array.isArray(raw.groups) ? raw.groups : DEFAULTS.map(function (name, i) {
      return {id: i + 1, name: name};
    });
    initial.forEach(function (entry) {
      var name = nameOf(entry && entry.name);
      if (!name || names[name.toLowerCase()] || !/^[1-9]\d{0,9}$/.test(String(entry.id)) || index[entry.id]) return;
      names[name.toLowerCase()] = index[entry.id] = true;
      groups.push({id: Number(entry.id), name: name, items: validRefs(entry.items, cards)});
    });
    return {groups: groups, cards: cards, hidden: validRefs(raw.hidden, cards),
      pins: validRefs(raw.pins, cards).filter(function (ref) { return ref[0] === 's'; })};
  }
  function Folders(raw, persist) {
    var data = read(raw);
    var hidden = Object.create(null);
    function reindex() {
      hidden = Object.create(null);
      data.hidden.forEach(function (ref) { hidden[ref] = true; });
    }
    reindex();
    this.list = function () { return data.groups; };
    this.get = function (id) { return data.groups.find(function (group) { return group.id === id; }); };
    this.cards = function (target) {
      var refs = target === 'pins' || target === 'hidden' ? data[target] : (this.get(target) || {}).items;
      return (refs || []).map(function (ref) { return data.cards[ref]; });
    };
    this.hidden = function (card, movie) { return !!hidden[key(card, movie)]; };
    this.pinned = function (card) { return data.pins.indexOf(key(card, false)) !== -1; };
    this.contains = function (id, card, movie) {
      var group = this.get(id);
      return !!group && group.items.indexOf(key(card, movie)) !== -1;
    };
    // Work on a private candidate so a failed localStorage write never leaves
    // the UI reporting a successful hide, unpin, rename or deletion.
    function change(edit) {
      var draft = read(data);
      var result = edit(draft);
      if (result.error) return result;
      var used = Object.create(null);
      function keep(ref) { used[ref] = draft.cards[ref]; }
      draft.hidden.forEach(keep);
      draft.pins.forEach(keep);
      draft.groups.forEach(function (group) { group.items.forEach(keep); });
      draft.cards = used;
      if (!persist(draft)) return {error: 'Не удалось сохранить изменения на телевизоре.'};
      data = draft;
      reindex();
      return result;
    }
    this.save = function (id, text, card, movie) {
      var name = nameOf(text);
      if (!name) return {error: 'Введите название папки.'};
      if (data.groups.some(function (group) { return group.id !== id && group.name.toLowerCase() === name.toLowerCase(); })) {
        return {error: 'Папка с таким названием уже есть.'};
      }
      return change(function (draft) {
        var group = draft.groups.find(function (item) { return item.id === id; });
        if (!id) {
          var next = 1;
          draft.groups.forEach(function (item) { next = Math.max(next, item.id + 1); });
          group = {id: next, items: []};
          draft.groups.push(group);
          var ref = key(card, movie);
          if (ref) {
            draft.cards[ref] = cardCopy(card, movie);
            group.items.push(ref);
          }
        }
        if (!group) return {error: 'Папка не найдена.'};
        group.name = name;
        return {id: group.id};
      });
    };
    this.remove = function (id) {
      if (!this.get(id)) return {error: 'Папка не найдена.'};
      return change(function (draft) {
        draft.groups = draft.groups.filter(function (group) { return group.id !== id; });
        return {id: id};
      });
    };
    this.toggle = function (target, card, movie) {
      var ref = key(card, movie);
      if (!ref || (target === 'pins' && movie)) return {error: 'Карточка недоступна.'};
      return change(function (draft) {
        var group = draft.groups.find(function (item) { return item.id === target; });
        var list = target === 'hidden' || target === 'pins' ? draft[target] : group && group.items;
        if (!list) return {error: 'Папка не найдена.'};
        var index = list.indexOf(ref);
        if (index >= 0) list.splice(index, 1);
        else {
          draft.cards[ref] = cardCopy(card, movie);
          list.unshift(ref);
        }
        return {added: index < 0};
      });
    };
  }
  Folders.key = key;
  return Folders;
}));

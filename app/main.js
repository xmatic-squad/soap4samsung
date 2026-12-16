(function () {
  'use strict';

  var PAGE_SIZE = 21;
  var appearance = window.SoapAppearance;
  var backTimer = null;
  var backHandled = false;
  var mediaPlayDown = false;
  var seasonArt = Object.create(null);
  var EPISODE_PAGE_SIZE = 16;
  var appVersion = '';
  var config = window.SOAP_CONFIG || {};
  var TOKEN_KEY = 'soap4samsung.token';
  var PROFILE_KEY = 'soap4samsung.family';
  var SYNC_KEY = 'soap4samsung.send-position';
  var profile = {id: '0', name: 'Без профиля'};
  var profilePending = false;
  var menuGeneration = 0;
  var sendPosition = false;
  var positionWrite = Promise.resolve();
  var positionEpoch = 0;
  var MY_SORT_KEY = 'soap4samsung.my-sort';
  var MOVIES_SORT_KEY = 'soap4samsung.movies-sort';
  var ALL_SORT_KEY = 'soap4samsung.all-sort';
  var mySort = 'unwatched';
  var moviesSort = 'year';
  var allSort = 'title';
  var sortTrigger = null;
  var sortEnterDown = false;
  var backDown = false;
  var SORT_LABELS = { unwatched: 'Сначала непросмотренные', updated: 'Недавно обновлены', title: 'По названию', year: 'По году: новые', oldest: 'По году: старые', imdb: 'По рейтингу IMDb', kinopoisk: 'По рейтингу КП', soap: 'По рейтингу Soap' };
  var SORT_MODES = ['title', 'year', 'oldest', 'imdb', 'kinopoisk', 'soap'];
  var SHOW_SORT_MODES = SORT_MODES.concat('updated', 'likes');
  SORT_LABELS.likes = 'По популярности';
  var COLLECTIONS = [
    ['new', 'Новое на сайте'], ['popular', 'Популярное за 30 дней'],
    ['recommendations', 'Вам понравится'], ['bookmarks', 'Закладки на сайте']
  ];
  var api;
  var player;
  var diagnostics;
  var holidayRun = null;
  var holidayDown = false;
  var holidayPage = 0;
  var holidayPages;
  var keyboard;
  var requestGeneration = 0;
  var playbackGeneration = 0;
  var playPending = false;
  var toastTimer;
  var lastBack = 0;
  var lastShowFocus = null;
  var lastEpisodeFocus = null;
  var playingEpisode = null;
  var loginDestination = null;
  var store;
  var currentMedia = null;
  var freshShows = {};
  var writeErrorShown = false;
  var showPositions = {};
  var moviesFilter = storageGet('soap4samsung.movies-filter') === 'favorites';
  var pageChangedAt = -Infinity;
  var okHold = null;
  var confirmAction = null;
  var moreTarget = null;
  function section() { return { shows: null, query: '', filters: {}, page: 0 }; }
  var state = { tab: 'my', detail: null, my: section(), all: section(), movies: section(), home: section(), channels: section() };

  function el(id) { return document.getElementById(id); }
  function node(tag, className, text) {
    var item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function clear(item) { while (item.firstChild) item.removeChild(item.firstChild); }
  function storageGet(key) { try { return localStorage.getItem(key); } catch (ignored) { return null; } }
  function storageSet(key, value) {
    try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); return true; } catch (ignored) { return false; }
  }
  function pref(key, fallback) { return store ? store.preference(key, fallback) : fallback; }
  function putPref(key, value) { return !!store && store.savePreference(key, value); }
  function editName(heading, value, trigger, onApply, onCancel) {
    closeSort(false);
    keyboard.open(value, trigger, sortEnterDown, {title: heading, apply: onApply, cancel: onCancel});
  }
  function inCatalog() { return !state.detail && ['my', 'all', 'movies'].indexOf(state.tab) !== -1; }
  function toast(message) {
    if (!message) return;
    clearTimeout(toastTimer);
    el('toast').textContent = message;
    el('toast').hidden = false;
    toastTimer = setTimeout(function () { el('toast').hidden = true; }, 5500);
  }
  function focus(item) {
    if (!item || (keyboard && keyboard.active)) return;
    if (sortTrigger && !el('sort-menu').contains(item)) return;
    if (confirmAction && confirmAction.item !== item) cancelConfirmation();
    item.focus();
    try { item.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (ignored) { /* Focus still works on older engines. */ }
  }
  function focusKey(key, fallback) {
    var items = document.querySelectorAll('[data-focus]');
    for (var i = 0; i < items.length; i++) {
      if (items[i].getAttribute('data-focus') === key && !items[i].disabled) { focus(items[i]); return; }
    }
    focus(fallback || el('content').querySelector('button:not(:disabled)') || el('nav-' + state.tab));
  }
  function button(label, className, handler, key) {
    var item = node('button', className, label);
    item.type = 'button';
    item.addEventListener('click', handler);
    if (key) item.setAttribute('data-focus', key);
    return item;
  }
  function title(show) { return window.SoapCatalog.title(show); }
  function showId(show) { return show.sid; }
  function qualityLabel(file) { return ({ 1: 'SD', 2: '720p', 3: 'Full HD', 4: '4K' })[Number(file.quality)] || 'Видео'; }
  function russianFile(files) { return api.chooseRussianFile(files); }
  function episodeTitle(episode) { return String(episode.title_ru || episode.title_en || episode.title || 'Серия ' + episode.episode); }
  function episodeFocus(episode) { return 'episode-' + episode.season + '-' + episode.episode; }
  function poster(cover, fallbackText) {
    var item = node('span', 'poster');
    var fallback = node('span', 'poster-fallback', fallbackText);
    item.appendChild(fallback);
    var urls = (Array.isArray(cover) ? cover : [cover]).filter(function (url, index, list) {
      return typeof url === 'string' && /^https?:\/\//i.test(url) && list.indexOf(url) === index;
    });
    if (urls.length) {
      var image = document.createElement('img');
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.onload = function () {
        fallback.hidden = true;
        appearance.tint(item.parentNode, image);
      };
      image.onerror = function () {
        if (urls.length) image.src = urls.shift();
        else image.hidden = true;
      };
      image.src = urls.shift();
      item.appendChild(image);
    }
    return item;
  }
  function sortShows(shows, tab) {
    var mode = tab === 'my' ? mySort : tab === 'movies' ? moviesSort : allSort;
    if (mode !== 'unwatched') return window.SoapCatalog.sort(shows, mode);
    return window.SoapCatalog.sort(shows.map(function (show) {
      var copy = Object.assign({}, show);
      copy.unwatched = store.adjustedUnwatched(show);
      copy.original = show;
      return copy;
    }), mode).map(function (show) { return show.original; });
  }
  function updateSortButton() {
    el('sort-my').textContent = SORT_LABELS[mySort] + ' ▾';
    el('sort-movies').textContent = (state.movies.collection && state.movies.collection.siteOrder ? 'Как на сайте' : SORT_LABELS[moviesSort]) + ' ▾';
    el('sort-all').textContent = SORT_LABELS[allSort] + ' ▾';
  }
  function closeSort(restoreFocus) {
    menuGeneration++;
    var trigger = sortTrigger;
    sortTrigger = null;
    el('sort-menu').hidden = true;
    el('sort-menu').classList.remove('filter-menu');
    el('sort-menu').classList.remove('genre-menu');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (trigger && restoreFocus) focus(trigger);
    if (restoreFocus) flushLibrary();
  }
  function openSort() {
    if (sortTrigger) { closeSort(true); return; }
    var tab = state.tab;
    var current = tab === 'my' ? mySort : tab === 'movies' ? moviesSort : allSort;
    var modes = tab === 'my' ? ['unwatched'].concat(SHOW_SORT_MODES) : tab === 'movies' ? SORT_MODES : SHOW_SORT_MODES;
    var collection = tab === 'movies' && state.movies.collection;
    if (collection) {
      modes = ['site'].concat(modes);
      if (collection.siteOrder) current = 'site';
    }
    var menu = el('sort-menu');
    clear(menu);
    sortTrigger = el('sort-' + tab);
    sortTrigger.setAttribute('aria-expanded', 'true');
    var selected;
    modes.forEach(function (mode) {
      var option = button(mode === 'site' ? 'Как на сайте' : SORT_LABELS[mode], 'sort-option', function () {
        if (collection) collection.siteOrder = mode === 'site';
        if (tab === 'my') mySort = mode;
        else if (tab === 'movies') { if (mode !== 'site') moviesSort = mode; }
        else allSort = mode;
        if (mode !== 'site') storageSet(tab === 'my' ? MY_SORT_KEY : tab === 'movies' ? MOVIES_SORT_KEY : ALL_SORT_KEY, mode);
        state[tab].page = 0;
        updateSortButton();
        if (state[tab].shows) {
          state[tab].shows = sortShows(state[tab].shows, tab);
          renderShows(null, true);
        }
        closeSort(true);
      }, 'sort-option-' + mode);
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', mode === current ? 'true' : 'false');
      menu.appendChild(option);
      if (mode === current) selected = option;
    });
    menu.hidden = false;
    focus(selected || menu.firstChild);
  }
  function sortKey(event, code) {
    if (!sortTrigger) return false;
    var menu = el('sort-menu');
    var grid = menu.classList.contains('genre-menu') ? menu.querySelector('.genre-grid') : null;
    if (grid && (code === 27 || code === 10009)) grid.closeLayer();
    else if (grid && ((code >= 37 && code <= 40) || code === 9)) grid.move(code, event.shiftKey);
    else if (code === 27 || code === 10009) closeSort(true);
    else if ((code === 37 || code === 39) && document.activeElement.stepChoice) {
      document.activeElement.stepChoice(code === 37 ? -1 : 1);
    } else if ((code >= 37 && code <= 40) || code === 9) {
      var container = menu.querySelector('.filter-fields') || menu;
      var options = Array.prototype.slice.call(container.querySelectorAll('button'));
      var index = options.indexOf(document.activeElement);
      var direction = code === 37 || code === 38 || (code === 9 && event.shiftKey) ? -1 : 1;
      focus(options[(index + direction + options.length) % options.length]);
    } else return false;
    event.preventDefault();
    return true;
  }
  function ratingBadges(show, expanded) {
    var badges = window.SoapCatalog.ratingBadges(show);
    if (!badges.length) return null;
    var group = node('span', 'rating-badges');
    badges.slice(0, expanded ? 3 : 2).forEach(function (rating) {
      var badge = node('span', 'rating-badge rating-' + rating.source);
      var source = node('span', 'rating-source');
      source.setAttribute('aria-hidden', 'true');
      badge.appendChild(source);
      badge.appendChild(node('span', 'rating-value', rating.text));
      badge.setAttribute('aria-label', (rating.source === 'kinopoisk' ? 'Кинопоиск' : rating.source === 'soap' ? 'Soap4me' : 'IMDb') + ': ' + rating.text + ' из 10');
      group.appendChild(badge);
    });
    return group;
  }
  function episodeMedia(episode, detail) {
    return { kind: 'episode', sid: showId((detail || state.detail).show), season: episode.season, episode: episode.episode };
  }
  function movieMedia(movie) { return { kind: 'movie', id: movie.id }; }
  function watched(episode) { return store.effectiveWatched(episodeMedia(episode), episode.watched); }
  function saveProgress(snapshot, leaving) {
    if (saveCycle(snapshot)) return;
    // A cancelled or failed initial seek must not replace the server's resume point with zero.
    if (!snapshot || !currentMedia || !(snapshot.positionMs > 0 || snapshot.ended)) return;
    var saved = store.saveProgress(currentMedia.media, snapshot, currentMedia.card);
    var run = playingEpisode;
    if (!sendPosition || !run || !run.eid || !saved || saved.status !== 'progress' ||
        saved.positionMs !== snapshot.positionMs || saved.positionMs <= 60000 ||
        !snapshot.durationMs || saved.positionMs >= snapshot.durationMs * 0.9 || snapshot.ended) return;
    var seconds = Math.floor(saved.positionMs / 1000);
    if (run.lastSent === seconds || (!leaving && !player.paused && run.sentAt && Date.now() - run.sentAt < 60000)) return;
    run.lastSent = seconds;
    run.sentAt = Date.now();
    var epoch = positionEpoch;
    // Send only the most recent confirmed checkpoint. Do not retry under a
    // different login or profile. Local playback never waits for the server.
    positionWrite = positionWrite.then(function () {
      if (epoch === positionEpoch && run.lastSent === seconds) return api.savePosition(run.eid, seconds);
    }).catch(function () {
      if (epoch !== positionEpoch) return;
      if (run.lastSent === seconds) run.lastSent = null;
      if (!run.warned) toast('Позиция сохранена на ТВ. Отправить её на сайт не удалось.');
      run.warned = true;
    });
  }
  function beginMedia(media, card, playback, fromStart) {
    diagnostics.media(playback.stream);
    playback.start_from = fromStart === true ? 0 : store.resumeMs(media, playback.start_from) / 1000;
    currentMedia = Object.freeze({media: Object.freeze(media), card: Object.freeze(window.SoapStore.card(media.kind === 'movie' ? 'movie' : 'show', card))});
  }
  function selectedEpisodes(scope, season) {
    var detail = state.detail;
    var selected = season === undefined ? detail.season : season;
    return (detail.episodes || []).filter(function (episode) { return scope === 'show' || String(episode.season) === selected; });
  }
  function seasonSummary(season, finished, total) {
    return 'Сезон ' + season + ' · Просмотрено ' + finished + ' из ' + total;
  }
  function updateDetailActions() {
    if (!moreTarget) return;
    ['show', 'season'].forEach(function (scope) {
      var episodes = selectedEpisodes(scope, moreTarget.season);
      var finished = episodes.filter(watched).length;
      if (scope === 'season') el('more-title').textContent = seasonSummary(moreTarget.season, finished, episodes.length);
      var label = scope === 'show' ? 'сериал' : 'сезон ' + moreTarget.season;
      el('mark-' + scope).disabled = !episodes.length;
      el('restart-' + scope).disabled = !episodes.length;
      el('restart-' + scope).textContent = 'Сбросить ' + label + ' и начать';
      el('mark-' + scope).textContent = finished === episodes.length ? 'Снять отметки ' + (scope === 'show' ? 'сериала' : 'сезона ' + moreTarget.season) : 'Отметить ' + label + ' просмотренным';
    });
  }
  function plainDescription(value) {
    // Metadata may contain HTML; parse only into an inert template, never insert it.
    var template = document.createElement('template');
    template.innerHTML = String(value || '');
    return (template.content.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function errorText(error) {
    if (error && (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT' || error.status === 0)) return 'Не удалось связаться с Soap4me. Проверьте подключение и повторите попытку.';
    return 'Не удалось загрузить данные Soap4me. Попробуйте ещё раз.';
  }
  function isAuthError(error) {
    return error && (error.code === 'AUTH_REQUIRED' || error.code === 'SITE_AUTH_REQUIRED' ||
      (!error.code && (error.status === 401 || error.status === 403)));
  }

  function showLogin(message) {
    diagnostics.reset();
    holidayRun = null;
    closeSort(false);
    closeMore(false);
    if (keyboard) keyboard.close(false, false);
    requestGeneration++;
    playbackGeneration++;
    playPending = false;
    playingEpisode = null;
    el('busy-overlay').hidden = true;
    saveProgress(player.snapshot());
    resetChannels();
    playbackUI.reset();
    playbackUI.clearInfo();
    player.stop(false);
    currentMedia = null;
    document.body.classList.remove('playing');
    document.documentElement.classList.remove('playing');
    el('app-shell').hidden = false;
    el('login-view').hidden = false;
    el('library-view').hidden = true;
    el('navigation').hidden = true;
    el('account').hidden = true;
    el('login-error').textContent = message || '';
    focus(el('login-name'));
  }

  function handleAuth(error) {
    if (error && error.code === 'SITE_AUTH_REQUIRED') {
      loginDestination = state.detail && state.detail.kind === 'movie' ? { movie: state.detail.show } : null;
      showLogin('Обновите вход на сайт для фильмов. Назад — вернуться без входа.');
      return true;
    }
    if (!isAuthError(error)) return false;
    loginDestination = null;
    api.setToken('');
    disableTransfer();
    storageSet(TOKEN_KEY, null);
    showLogin('Сессия закончилась. Войдите ещё раз.');
    return true;
  }

  function login(event) {
    event.preventDefault();
    var loginName = el('login-name').value.trim();
    var password = el('login-password').value;
    if (!loginName || !password || el('login-submit').disabled) return;
    el('login-submit').disabled = true;
    el('login-submit').textContent = 'Входим…';
    el('login-error').textContent = '';
    var renewing = loginDestination;
    var attempt = renewing ? api.renewWebsite(loginName, password) : api.login(loginName, password);
    attempt.then(function () {
      el('login-password').value = '';
      el('login-name').value = '';
      loginDestination = null;
      if (renewing) {
        if (renewing.movie) openMovie(renewing.movie);
        else {
          openLibrary('movies');
          openCollections(renewing.collection);
        }
        return;
      }
      if (!storageSet(TOKEN_KEY, api.getToken())) toast('Вход выполнен. Сохранить его на этом устройстве не удалось.');
      disableTransfer();
      startSession(true);
    }).catch(function (error) {
      el('login-password').value = '';
      if (renewing && error.code === 'AUTH_REQUIRED') { handleAuth(error); return; }
      el('login-error').textContent = error.code === 'WRONG_ACCOUNT' ? error.message :
        isAuthError(error) ? 'Не удалось войти. Проверьте логин и пароль.' : errorText(error);
      focus(el('login-password'));
    }).then(function () {
      el('login-submit').disabled = false;
      el('login-submit').textContent = 'Войти';
    });
  }

  function loading() {
    el('catalog-hint').hidden = true;
    clear(el('content'));
    clear(el('pagination'));
    if (inCatalog() && !profilePending) {
      var layout = appearance.layout(pref('columns', 7), false);
      var grid = node('div', 'show-grid');
      grid.setAttribute('data-columns', layout.columns);
      grid.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < layout.size; i++) grid.appendChild(node('div', 'catalog-skeleton'));
      el('section-summary').textContent = 'Загружаем…';
      el('content').appendChild(grid);
      return;
    }
    var item = node('div', 'loading-state');
    item.appendChild(node('div', 'spinner'));
    item.appendChild(node('span', '', 'Загружаем…'));
    el('content').appendChild(item);
  }

  function empty(heading, text, retry) {
    el('catalog-hint').hidden = true;
    clear(el('content'));
    clear(el('pagination'));
    var item = node('div', 'empty-state');
    item.appendChild(node('h2', '', heading));
    item.appendChild(node('p', '', text));
    if (retry) item.appendChild(button('Повторить', 'primary-button', retry, 'retry'));
    el('content').appendChild(item);
  }

  function libraryHeading() {
    closeSort(false);
    el('login-view').hidden = true;
    el('library-view').hidden = false;
    el('library-view').classList.toggle('is-movie', !!state.detail && state.detail.kind === 'movie');
    el('library-view').classList.toggle('is-catalog', inCatalog());
    el('navigation').hidden = false;
    el('account').hidden = false;
    ['home', 'my', 'all', 'movies', 'channels', 'holiday', 'settings'].forEach(function (tab) {
      el('nav-' + tab).classList.toggle('active', state.tab === tab);
      el('nav-' + tab).setAttribute('aria-current', state.tab === tab ? 'page' : 'false');
    });
    el('search-box').hidden = !inCatalog();
    el('library-tools').hidden = !inCatalog();
    el('folders').hidden = state.tab !== 'my';
    el('movies-filter').hidden = state.tab !== 'movies';
    el('movie-collections').hidden = state.tab !== 'movies';
    el('sort-my').hidden = !!state.detail || state.tab !== 'my';
    el('sort-movies').hidden = !!state.detail || state.tab !== 'movies';
    el('sort-all').hidden = !!state.detail || state.tab !== 'all';
    updateSortButton();
    el('section-title').textContent = state.detail ? title(state.detail.show) : state.tab === 'my' ? 'Избранное' : state.tab === 'movies' ? 'Фильмы' : state.tab === 'holiday' ? 'Новый год' : state.tab === 'settings' ? 'Настройки' : state.tab === 'home' ? 'Главная' : state.tab === 'channels' ? 'Каналы' : 'Сериалы';
    updateSearchButton();
  }

  function updateSearchButton() {
    var data = state[state.tab];
    if (!data) return;
    var query = data.query;
    var count = Object.keys(data.filters).length;
    el('movies-filter').textContent = moviesFilter ? 'Избранные' : 'Все фильмы';
    el('movies-filter').setAttribute('aria-pressed', moviesFilter ? 'true' : 'false');
    el('movies-filter').setAttribute('aria-label', moviesFilter ? 'Показать все фильмы' : 'Показать избранные фильмы');
    el('catalog-filter').textContent = 'Фильтры' + (count ? ' · ' + count : '');
    el('catalog-filter').classList.toggle('has-query', !!count);
    el('movie-collections').classList.toggle('has-query', !!data.collection);
    el('catalog-reset').hidden = !query && !count && !data.collection && !(state.tab === 'movies' && moviesFilter);
    if (!state.detail && state.tab === 'movies') el('section-title').textContent = data.collection ? data.collection.label : 'Фильмы';
    el('search').textContent = query || 'Поиск по названию';
    el('search').classList.toggle('has-query', !!query);
    el('search').setAttribute('aria-label', query ? 'Поиск: ' + query + '. Изменить запрос' : 'Поиск по названию');
  }

  function catalogWatched(show, movie, known) {
    if (!movie) return store.isShowWatched(show, known);
    return store.effectiveWatched(movieMedia(show), show.watched, known);
  }
  function filterShows(data, filters, query, ignoreHidden) {
    var movie = state.tab === 'movies';
    var favorites = movie && moviesFilter;
    var shows = data.shows || [];
    if (!ignoreHidden && (state.tab === 'all' || movie)) {
      shows = shows.filter(function (show) { return !excluded(show, movie); });
    }
    if (movie && data.collection) {
      var order = data.collection.order;
      shows = shows.filter(function (show) { return order[show.id] !== undefined; });
      if (data.collection.siteOrder) shows.sort(function (a, b) { return order[a.id] - order[b.id]; });
    }
    if (!query && !favorites && !Object.keys(filters).length) return shows;
    var match = window.SoapCatalog.search(query);
    var known = filters.status && store.knownIds(movie ? 'movie' : 'show');
    return shows.filter(function (show) {
      if (!match(show) || (favorites && !store.isFavorite('movie', show.id))) return false;
      if (filters.genre && !window.SoapCatalog.hasGenre(show, filters.genre.value)) return false;
      if (filters.franchise && !window.SoapCatalog.hasFranchise(show, filters.franchise.value)) return false;
      if (filters.release && window.SoapCatalog.releaseStatus(show) !== filters.release.value) return false;
      if (filters.quality && !window.SoapCatalog.has4K(show)) return false;
      if (filters.year && !window.SoapCatalog.inPeriod(show, filters.year.value)) return false;
      if (filters.rating && window.SoapCatalog.rating(show, 'imdb') < filters.rating.value) return false;
      if (!filters.status) return true;
      var status = filters.status.value;
      if (status === 'new') return store.adjustedUnwatched(show, known) > 0;
      if (status === 'progress') {
        if (known && !known[movie ? show.id : show.sid]) return false;
        var saved = movie ? store.get(movieMedia(show)) : store.nextEpisodeLabel(show.sid);
        return saved && saved.positionMs > 0;
      }
      return catalogWatched(show, movie, known) === (status === 'watched');
    });
  }
  function clearCollection() {
    state.movies.collection = null;
    updateSortButton();
  }
  function showAllMovies() {
    clearCollection();
    if (moviesFilter) {
      moviesFilter = false;
      storageSet('soap4samsung.movies-filter', 'all');
    }
  }
  function openCollections(retry, opener) {
    var data = state.movies;
    if (state.tab !== 'movies' || state.detail || sortTrigger) return;
    if (!data.shows) { toast('Дождитесь загрузки каталога фильмов.'); return; }
    var trigger = opener || el('movie-collections');
    var menu = el('sort-menu');
    var generation = ++menuGeneration;
    sortTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    clear(menu);
    menu.hidden = false;
    function load(choice) {
      clear(menu);
      var loadingItem = button('Загружаем…  ·  Назад — отменить', 'sort-option', function () { closeSort(true); });
      menu.appendChild(loadingItem);
      focus(loadingItem);
      api.getMovieCollection(choice[0], profile.id, choice[2]).then(function (result) {
        if (generation !== menuGeneration || sortTrigger !== trigger || data !== state.movies) return;
        var previous = choice[2] && data.collection;
        var offset = previous ? filterShows(data, data.filters, data.query).length : 0;
        var order = previous ? previous.order : Object.create(null);
        var rank = Object.keys(order).length;
        result.ids.forEach(function (id) { if (order[id] === undefined) order[id] = rank++; });
        data.collection = {key: choice[0], label: choice[1], order: order, next: result.next, siteOrder: !previous || previous.siteOrder};
        data.page = data.collection.siteOrder ? Math.floor(offset / PAGE_SIZE) : 0;
        closeSort(false);
        updateSortButton();
        updateSearchButton();
        var firstNew = previous && data.collection.siteOrder && filterShows(data, data.filters, data.query)[offset];
        renderShows(firstNew ? 'movie-' + firstNew.id : null);
      }, function (error) {
        if (generation !== menuGeneration || sortTrigger !== trigger) return;
        closeSort(true);
        if (error.code === 'SITE_AUTH_REQUIRED') {
          loginDestination = {collection: choice};
          showLogin('Обновите вход на сайт для подборок. Назад — вернуться без входа.');
        } else if (!handleAuth(error)) toast('Не удалось загрузить подборку. Попробуйте ещё раз.');
      });
    }
    if (retry) { load(retry); return; }
    var selected;
    var choices = [['all', 'Весь каталог']].concat(COLLECTIONS, [['genre', 'Жанры и темы'], ['franchise', 'Франшизы']]);
    choices.forEach(function (choice) {
      var key = choice[0];
      var local = data.filters.franchise ? 'franchise' : data.filters.genre ? 'genre' : 'all';
      var active = data.collection ? data.collection.key === key : key === local;
      var option = button(choice[1], 'sort-option', function () {
        if (key === 'all') { closeSort(false); resetCatalog(); }
        else if (key === 'genre' || key === 'franchise') openFilters(key, trigger);
        else load(choice);
      }, 'collection-' + key);
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', active ? 'true' : 'false');
      menu.appendChild(option);
      if (active) selected = option;
    });
    focus(selected || menu.firstChild);
  }
  function resetCatalog() {
    var data = state[state.tab];
    data.query = '';
    data.filters = {};
    data.page = 0;
    if (state.tab === 'movies') showAllMovies();
    updateSearchButton();
    if (data.shows) renderShows();
    else focus(el('catalog-filter'));
  }
  // Only render one page, even for hundreds of movie interests or franchises.
  function openTopicGrid(key, label, choices, selected, choose, close) {
    var columns = 4;
    var size = columns * 9;
    var pages = Math.ceil(choices.length / size);
    var page = Math.floor(selected / size);
    var menu = el('sort-menu');
    var fields = menu.querySelector('.filter-fields');
    var grid = menu.querySelector('.genre-grid');
    if (grid) menu.removeChild(grid);
    grid = node('div', 'genre-grid');
    var heading = node('div', 'genre-heading');
    var current = node('span', 'genre-current');
    var status = node('span', 'genre-page');
    var cells = node('div', 'genre-cells');
    function render(target) {
      clear(cells);
      var start = page * size;
      status.textContent = (page + 1) + ' / ' + pages;
      choices.slice(start, start + size).forEach(function (choice, i) {
        var index = start + i;
        var item = button(choice[1], 'sort-option', function () {
          choose(index);
          grid.closeLayer(true);
        }, key + '-' + index);
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', index === selected ? 'true' : 'false');
        item.addEventListener('focus', function () { current.textContent = choice[1]; });
        cells.appendChild(item);
      });
      focus(cells.children[Math.min(target, cells.children.length - 1)]);
    }
    function turn(direction, offset) {
      page = (page + direction + pages) % pages;
      render(offset);
    }
    heading.appendChild(node('span', 'genre-title', label));
    heading.appendChild(current);
    if (pages > 1) {
      heading.appendChild(node('span', 'muted', '← → на краях листают страницы'));
      var previous = button('‹', 'genre-turn', function () { turn(-1, 0); }, key + '-prev');
      var next = button('›', 'genre-turn', function () { turn(1, 0); }, key + '-next');
      previous.setAttribute('aria-label', 'Предыдущая страница');
      next.setAttribute('aria-label', 'Следующая страница');
      heading.appendChild(previous);
      heading.appendChild(status);
      heading.appendChild(next);
    }
    grid.appendChild(heading);
    grid.appendChild(cells);
    grid.closeLayer = function (apply) {
      grid.hidden = true;
      fields.hidden = false;
      menu.classList.remove('genre-menu');
      close(apply);
    };
    grid.move = function (code, backwards) {
      var i = Array.prototype.indexOf.call(cells.children, document.activeElement);
      if (i < 0) { focus(cells.firstChild); return; }
      var count = cells.children.length;
      var direction = code === 37 || code === 38 || (code === 9 && backwards) ? -1 : 1;
      var column = i % columns;
      var rowStart = i - column;
      if (code === 38 || code === 40) {
        var target = i + direction * columns;
        if (target >= 0 && target < count) focus(cells.children[target]);
        else if (code === 40 && rowStart + columns < count) focus(cells.children[count - 1]);
        else if (pages > 1) turn(direction, code === 40 ? column : size - columns + column);
      } else if (pages > 1 && ((code === 37 && column === 0) ||
                 (code === 39 && (column === columns - 1 || i + 1 === count)))) {
        turn(direction, rowStart + (code === 37 ? columns - 1 : 0));
      } else focus(cells.children[(i + direction + count) % count]);
    };
    fields.hidden = true;
    menu.appendChild(grid);
    menu.classList.add('genre-menu');
    render(selected % size);
  }
  function openFilters(shortcut, trigger) {
    var direct = shortcut === 'genre' || shortcut === 'franchise';
    if (sortTrigger) {
      closeSort(!direct);
      if (!direct) return;
    }
    var data = state[state.tab];
    var draft = Object.assign({}, data.filters);
    var picker;
    var menu = el('sort-menu');
    clear(menu);
    menu.classList.add('filter-menu');
    var fields = node('div', 'filter-fields');
    menu.appendChild(fields);
    sortTrigger = direct && trigger ? trigger : el('catalog-filter');
    sortTrigger.setAttribute('aria-expanded', 'true');
    var apply = button('', 'sort-option primary-button', function () {
      if (direct) {
        clearCollection();
        delete draft[shortcut === 'genre' ? 'franchise' : 'genre'];
      }
      data.filters = draft;
      data.page = 0;
      updateSearchButton();
      if (data.shows) renderShows(null, true);
      closeSort(true);
    }, 'filter-apply');
    apply.setAttribute('role', 'menuitem');
    function updateCount() {
      apply.textContent = data.shows ? 'Показать · ' + filterShows(data, draft, data.query).length : 'Применить';
    }
    fields.updateCount = updateCount;
    function addChoice(key, label, choices) {
      var option = button('', 'sort-option', function () {
        if (key === 'genre' || key === 'franchise') {
          openTopicGrid(key, label, choices, index, choose, function (chosen) {
            if (!direct) focus(option);
            else if (chosen) apply.click();
            else closeSort(true);
          });
        } else option.stepChoice(1);
      }, 'filter-' + key);
      if (shortcut === key) picker = option;
      option.setAttribute('role', 'menuitemcheckbox');
      var index = 0;
      choices.forEach(function (choice, i) { if (draft[key] && choice[0] === draft[key].value) index = i; });
      function update() {
        option.textContent = label + '  ‹ ' + choices[index][1] + ' ›';
        option.setAttribute('aria-checked', index ? 'true' : 'false');
      }
      function choose(i) {
        index = i;
        if (index) draft[key] = {value: choices[index][0], label: choices[index][1]};
        else delete draft[key];
        update();
        updateCount();
      }
      option.stepChoice = function (direction) {
        choose((index + direction + choices.length) % choices.length);
      };
      update();
      fields.appendChild(option);
    }
    function addTopics(key, label, names) {
      if (draft[key] && names.indexOf(draft[key].value) < 0) names.push(draft[key].value);
      if (names.length) addChoice(key, label, [['', 'Все']].concat(names.map(function (name) { return [name, name]; })));
    }
    var statuses = [['', 'Все'], ['unwatched', 'Не просмотрено'], ['progress', 'В процессе'], ['watched', 'Просмотрено']];
    if (state.tab !== 'movies') statuses.splice(1, 0, ['new', 'Есть новые серии']);
    addChoice('status', 'Просмотр', statuses);
    addTopics('genre', state.tab === 'movies' ? 'Жанры и темы' : 'Жанр', window.SoapCatalog.genres(data.shows || []));
    if (state.tab === 'movies') addTopics('franchise', 'Франшизы', window.SoapCatalog.franchises(data.shows || []));
    addChoice('year', 'Год', [['', 'Любой'], ['recent', 'С 2020'], [2010, '2010–2019'], [2000, '2000–2009'], [1990, '1990–1999'], ['early', 'До 1990']]);
    addChoice('rating', 'IMDb', [['', 'Любой'], [7, '7+'], [8, '8+'], [9, '9+']]);
    addChoice('quality', 'Качество', [['', 'Любое'], ['4k', '4K']]);
    if (state.tab !== 'movies') addChoice('release', 'Выпуск', [['', 'Все'], ['finished', 'Завершён'], ['running', 'Выходит']]);
    updateCount();
    fields.appendChild(apply);
    menu.hidden = false;
    if (picker) picker.click();
    else if (direct) { closeSort(true); toast('В каталоге пока нет таких данных.'); }
    else focus(fields.firstChild);
  }

  function rememberShow() {
    var detail = state.detail;
    if (detail && detail.kind === 'show') showPositions[String(showId(detail.show))] = {
      season: detail.season, page: detail.page, lastPlayed: detail.lastPlayed
    };
  }
  function openLibrary(tab, force, restoreFocus) {
    if (profilePending || holidayRun || playPending || channelRun || cycleRun) return;
    resetChannels();
    diagnostics.leave();
    rememberShow();
    closeMore(false);
    state.tab = tab;
    state.detail = null;
    var generation = ++requestGeneration;
    var data = state[tab];
    if (data) data.request = generation;
    libraryHeading();
    if (tab === 'home') { renderHome(restoreFocus); return; }
    if (tab === 'channels') { renderChannels(restoreFocus); return; }
    if (tab === 'settings') { renderSettings(); return; }
    if (tab === 'holiday') { renderHoliday(); return; }
    if (tab === 'my') {
      data.shows = sortShows(store.favorites('show'), tab);
      if (data.shows.length) renderShows(restoreFocus);
      else loading();
    } else if (!force && data.shows) { renderShows(restoreFocus); return; }
    else loading();
    var token = api.getToken();
    var request = tab === 'my' ? api.getMyShows() : tab === 'movies' ? api.getMovies() : api.getAllShows();
    request.then(function (shows) {
      if (token !== api.getToken() || data.request !== generation) return;
      diagnostics.connection(true);
      shows = Array.isArray(shows) ? shows : [];
      if (tab === 'my') store.importFavoritesOnce(shows);
      store.refreshCards(tab === 'movies' ? 'movie' : 'show', shows);
      if (tab !== 'movies') shows.forEach(function (show) {
        if (tab === 'my' || !freshShows[show.sid] || show.unwatched !== undefined) freshShows[show.sid] = show;
      });
      data.shows = sortShows(tab === 'my' ? store.favorites('show') : shows, tab);
      if (tab === 'my' && state.tab === 'holiday' && !holidayRun && !sortTrigger && el('login-view').hidden &&
          !el('content').querySelector('.holiday-grid')) renderHoliday();
      if (generation !== requestGeneration || state.tab !== tab || state.detail) return;
      if (player.active || playPending || sortTrigger || okHold || keyboard.active) {
        data.backgroundReady = true;
        if (keyboard.active) keyboard.updateSuggestions();
        if (sortTrigger === el('catalog-filter')) el('sort-menu').querySelector('.filter-fields').updateCount();
        return;
      }
      var activeKey = document.activeElement && document.activeElement.getAttribute('data-focus');
      var keepFocus = !!el('content').querySelector('.show-card') || !!activeKey;
      renderShows(activeKey || restoreFocus, keepFocus);
      if (activeKey) focusKey(activeKey);
    }).catch(function (error) {
      if (generation !== requestGeneration) return;
      if (error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR') diagnostics.connection(false);
      // Cached favorites remain usable when their background refresh fails.
      if (tab === 'my' && data.shows.length) return;
      if (handleAuth(error)) return;
      el('section-summary').textContent = '';
      empty('Не получилось загрузить каталог', errorText(error), function () { openLibrary(tab, true); });
      focusKey('retry');
    });
  }

  function pageInfo(total, page, firstSize, size) {
    size = size || PAGE_SIZE;
    firstSize = firstSize || size;
    var pages = total <= firstSize ? 1 : 1 + Math.ceil((total - firstSize) / size);
    page = Math.max(0, Math.min(page, pages - 1));
    return {page: page, pages: pages, start: page ? firstSize + (page - 1) * size : 0, size: page ? size : firstSize};
  }
  function pagination(info, change) {
    var container = el('pagination');
    clear(container);
    if (info.pages <= 1) return;
    var previous = button('‹', 'page-indicator', function () { if (info.page > 0) change(info.page - 1); });
    var next = button('›', 'page-indicator', function () { if (info.page < info.pages - 1) change(info.page + 1); });
    previous.tabIndex = next.tabIndex = -1;
    previous.setAttribute('aria-label', 'Предыдущая страница');
    next.setAttribute('aria-label', 'Следующая страница');
    container.appendChild(previous);
    container.appendChild(node('span', '', (info.page + 1) + ' / ' + info.pages));
    container.appendChild(next);
  }
  function progressBar(record, className) {
    if (!record || !record.durationMs || !record.positionMs) return null;
    var track = node('span', className || 'card-progress');
    var fill = node('span');
    fill.style.width = Math.min(100, record.positionMs / record.durationMs * 100) + '%';
    track.appendChild(fill);
    return track;
  }
  function appendProgress(item, record, className) {
    var bar = progressBar(record, className);
    if (bar) item.appendChild(bar);
  }
  function favoriteLabel(kind, show) { return store.isFavorite(kind, kind === 'movie' ? show.id : show.sid) ? 'Убрать из избранного' : 'В избранное'; }
  function favoriteButton(kind, show) {
    var item = button(favoriteLabel(kind, show), '', function () { toggleFavorite(kind, show); }, 'detail-favorite');
    item.setAttribute('aria-pressed', store.isFavorite(kind, kind === 'movie' ? show.id : show.sid) ? 'true' : 'false');
    return item;
  }
  function toggleFavorite(kind, show) {
    store.toggleFavorite(kind, show);
    if (state.detail) {
      if (state.detail.kind === 'movie') renderMovie('detail-favorite');
      else renderEpisodes('detail-favorite');
    } else {
      var key = document.activeElement && document.activeElement.getAttribute('data-focus');
      if (state.tab === 'my') state.my.shows = sortShows(store.favorites('show'), 'my');
      if (state.tab === 'home') renderHome(key); else renderShows(key);
    }
  }
  function cardButton(show, isMovie, continued) {
    var kind = isMovie ? 'movie' : 'show';
    var key = (continued ? 'continue-' : '') + kind + '-' + (isMovie ? show.id : show.sid);
    var card = button('', 'show-card' + (continued ? ' continue-card' : ''), function () {
      lastShowFocus = key;
      if (isMovie) openMovie(show); else openShow(show, !!continued);
    }, key);
    card.setAttribute('data-context', 'card');
    card.playNow = function () {
      lastShowFocus = key;
      if (isMovie) { openMovie(show); playMovie(false); }
      else openShow(show, true, function (detail) {
        if (detail.next) playEpisode(detail.next, russianFile(detail.next.files));
        else toast('Нет доступных серий.');
      });
    };
    card.contextAction = function () {
      var actions = [
        {label: favoriteLabel(kind, show), action: function () { toggleFavorite(kind, show); }},
        {label: 'Продолжить просмотр', action: function () { card.playNow(); return false; }}
      ].concat(homeActions(show, isMovie, card));
      if (inCatalog()) actions.push({label: 'Размер обложек · ' + appearance.layout(pref('columns', 7)).columns + ' в ряд',
        action: function () { gridMenu(card, key); return false; }});
      openContext(card, actions);
    };
    card.setAttribute('aria-label', title(show));
    var covers = show.covers || {};
    card.appendChild(poster([!isMovie && seasonArt[show.sid], covers.big, covers.small], title(show).slice(0, 1)));
    var copy = node('span', 'show-copy');
    copy.appendChild(node('span', 'show-title', title(show)));
    if (continued) {
      var record = continued.record;
      if (!isMovie) copy.appendChild(node('span', 'show-meta', (record.status === 'watched' ? 'После ' : '') + 'S' + continued.media.season + 'E' + continued.media.episode));
      var minutes = Math.ceil((record.durationMs - record.positionMs) / 60000);
      copy.appendChild(node('span', 'show-meta', record.status === 'watched' ? 'Следующая серия' : minutes > 0 ? 'Осталось ' + minutes + ' мин' : 'Продолжить'));
      card.appendChild(copy);
      appendProgress(card, record);
      return card;
    }
    var ratings = ratingBadges(show);
    if (ratings) card.appendChild(ratings);
    var flags = node('span', 'card-flags');
    // In Favorites every card is a favorite, so the mark would only add noise.
    if (state.tab !== 'my' && store.isFavorite(kind, isMovie ? show.id : show.sid)) flags.appendChild(node('span', 'card-flag flag-favorite'));
    if (catalogWatched(show, isMovie)) flags.appendChild(node('span', 'card-flag flag-watched'));
    if (flags.firstChild) card.appendChild(flags);
    var meta = [];
    var count = isMovie ? 0 : store.adjustedUnwatched(show);
    if (show.year) meta.push(show.year);
    if (window.SoapCatalog.has4K(show)) meta.push('4K');
    var fresh = !isMovie && isNewRelease(show);
    if (count && !fresh) meta.push('Ещё ' + count);
    var line = node('span', 'show-meta');
    if (fresh) line.appendChild(node('span', 'card-new', 'Новая'));
    line.appendChild(node('span', '', meta.join(' · ')));
    copy.appendChild(line);
    card.appendChild(copy);
    appendProgress(card, isMovie ? store.get(movieMedia(show)) : store.nextEpisodeLabel(showId(show)));
    return card;
  }
  function flushLibrary() {
    if (homeFlush()) return;
    var data = state[state.tab];
    if (!data || !data.backgroundReady || state.detail || player.active || playPending || sortTrigger || keyboard.active || !el('login-view').hidden) return;
    var key = document.activeElement && document.activeElement.getAttribute('data-focus');
    renderShows(null, true);
    if (key) focusKey(key);
  }
  function continueCards(tab, filteredShows) {
    var key = tab === 'movies' ? 'id' : 'sid';
    var visible = Object.create(null);
    if (filteredShows) filteredShows.forEach(function (show) { visible[show[key]] = true; });
    var continued = [];
    var entries = store.continueList(tab === 'movies' ? 'movie' : 'show');
    for (var i = 0; i < entries.length && continued.length < 4; i += 1) {
      var entry = entries[i];
      if (filteredShows && !visible[entry.card[key]]) continue;
      // Snapshots date from playback. A loaded catalog has the current counts.
      if (tab === 'my' && freshShows[entry.card.sid]) entry.card = freshShows[entry.card.sid];
      if (entry.record.status !== 'watched' || store.adjustedUnwatched(entry.card) > 0) continued.push(entry);
    }
    return continued;
  }
  function renderShows(restoreFocus, keepFocus) {
    var tab = state.tab;
    var data = state[tab];
    data.backgroundReady = false;
    if (tab === 'my') data.shows = sortShows(store.favorites('show'), tab);
    var query = data.query.trim();
    var labels = Object.keys(data.filters).map(function (key) {
      return (key === 'rating' ? 'IMDb ' : '') + data.filters[key].label;
    });
    var filtered = !!data.collection || labels.length > 0 || (tab === 'movies' && moviesFilter);
    el('library-view').classList.toggle('has-selection', !!query || filtered);
    // The full catalogs are already sorted on load and on order changes.
    var shows = filterShows(data, data.filters, query);
    var continued = !query && !data.collection && (tab === 'my' || tab === 'movies') ? continueCards(tab, filtered ? filterShows(data, data.filters, query, true) : null) : [];
    el('catalog-hint').hidden = !shows.length && !continued.length;
    var gridLayout = appearance.layout(pref('columns', 7), continued.length);
    if (data.anchor) {
      var index = shows.findIndex(function (show) {
        return data.anchor === (tab === 'movies' ? 'movie-' + show.id : 'show-' + show.sid);
      });
      if (index >= 0) {
        data.page = appearance.pageFor(index, gridLayout);
        restoreFocus = data.anchor;
      }
      data.anchor = null;
    }
    data.layout = gridLayout;
    var info = pageInfo(shows.length, data.page, gridLayout.first, gridLayout.size);
    data.page = info.page;
    data.pageInfo = info;
    el('section-summary').textContent = [(query || filtered ? 'Найдено ' : '') + shows.length].concat(labels).join(' · ');
    clear(el('content'));
    var fragment = document.createDocumentFragment();
    if (continued.length && data.page === 0) {
      var row = node('div', 'continue-section' + (gridLayout.columns === 6 ? ' compact-resume' : ''));
      row.appendChild(node('h2', '', 'Продолжить'));
      var cards = node('div', 'continue-row');
      continued.forEach(function (entry) { cards.appendChild(cardButton(entry.card, tab === 'movies', entry)); });
      row.appendChild(cards);
      fragment.appendChild(row);
    }
    var grid = node('div', 'show-grid');
    grid.setAttribute('data-columns', gridLayout.columns);
    shows.slice(info.start, info.start + info.size).forEach(function (show, index) {
      var card = cardButton(show, tab === 'movies');
      card.setAttribute('data-grid-index', index);
      grid.appendChild(card);
    });
    fragment.appendChild(grid);
    if (!shows.length) {
      var message = node('div', 'empty-state');
      message.appendChild(node('h2', '', query || filtered ? 'Ничего не найдено' : 'Здесь пока пусто'));
      message.appendChild(node('p', '', tab === 'my' && !query && !filtered ? 'Выберите любимые сериалы в каталоге.' : 'Попробуйте другое название или фильтр.'));
      if (query || filtered) message.appendChild(button('Сбросить поиск и фильтры', 'primary-button', resetCatalog, 'reset-empty'));
      else if (tab === 'my') message.appendChild(button('К сериалам', 'primary-button', function () { openLibrary('all'); }, 'open-all'));
      fragment.appendChild(message);
    }
    el('content').appendChild(fragment);
    pagination(info, function (page) { data.page = page; renderShows(); });
    if (data.collection && data.collection.next && info.page === info.pages - 1) {
      var more = button('Ещё новинки', 'more-movies', function () {
        openCollections(['new', data.collection.label, data.collection.next], more);
      }, 'more-movies');
      el('pagination').appendChild(more);
    }
    if (!keepFocus) focusKey(restoreFocus);
  }

  // Holiday mode has no currentMedia or playingEpisode. No history, remote
  // position, episode snapshots, or ordinary season auto-advance can run here.
  function renderHoliday(keepCard) {
    var catalog = config.mock ? {1: [[1, 1], [1, 4], [2, 1]], 2: [[1, 2]], 4: [[1, 3], [3, 1]], 5: [[2, 4]]} : window.SoapHolidayCatalog;
    var matches = window.SoapHoliday.matches(store.favorites('show'), catalog);
    var total = matches.reduce(function (sum, match) { return sum + match.episodes.length; }, 0);
    var info = pageInfo(matches.length, holidayPage, 14, 14);
    holidayPage = info.page;
    holidayPages = info;
    el('section-summary').textContent = total ? 'Сериалов из избранного · ' + matches.length : '';
    clear(el('content'));
    clear(el('pagination'));
    var hero = node('div', 'holiday-hero');
    var headline = total ? 'Вперемешку · ' + total : 'Открыть сериалы';
    var shuffle = button(headline, 'primary-button holiday-shuffle', function () {
      if (total) startHoliday(matches, true, 'holiday-mix');
      else openLibrary('all');
    }, 'holiday-mix');
    hero.appendChild(shuffle);
    hero.appendChild(node('p', '', total ? 'Новый год и Рождество из вашего избранного. Без записи в историю.' :
      'Добавьте в избранное сериал с праздничными сериями, например «Друзей».'));
    el('content').appendChild(hero);
    if (!total) { focus(shuffle); return; }
    var grid = node('div', 'show-grid holiday-grid');
    matches.slice(info.start, info.start + info.size).forEach(function (match, index) {
      var show = match.show;
      var covers = show.covers || {};
      var key = 'holiday-' + show.sid;
      var card = button('', 'show-card', function () { startHoliday([match], false, key); }, key);
      card.appendChild(poster([seasonArt[show.sid], covers.big, covers.small], title(show).slice(0, 1)));
      var copy = node('span', 'show-copy');
      copy.appendChild(node('span', 'show-title', title(show)));
      copy.appendChild(node('span', 'show-meta', 'Серий · ' + match.episodes.length));
      card.appendChild(copy);
      card.setAttribute('data-grid-index', index);
      card.setAttribute('data-context', 'holiday');
      card.contextAction = function () {
        openContext(card, match.episodes.map(function (pair, i) {
          return {label: 'С сезона ' + pair[0] + ' · серия ' + pair[1], action: function () {
            startHoliday([match], false, key, i);
          }};
        }));
      };
      grid.appendChild(card);
    });
    el('content').appendChild(grid);
    el('content').appendChild(node('p', 'holiday-hint muted', 'OK — подряд   ·   Долгое OK — выбор серии   ·   ↓ в плеере — пропустить'));
    pagination(info, function (page) { holidayPage = page; renderHoliday(true); });
    focus(keepCard ? grid.firstChild : shuffle);
  }

  function startHoliday(matches, shuffle, key, offset) {
    if (playPending || player.active || state.tab !== 'holiday') return;
    lastEpisodeFocus = key;
    holidayRun = {entries: window.SoapHoliday.queue(matches, shuffle).slice(offset || 0), index: 0, cache: Object.create(null)};
    advanceHoliday();
  }
  function advanceHoliday() {
    var run = holidayRun;
    var requestedAt = Date.now();
    if (!run) return;
    var generation = ++playbackGeneration;
    function current() {
      return holidayRun === run && generation === playbackGeneration && !document.hidden && state.tab === 'holiday';
    }
    function finish(message) {
      holidayRun = null;
      playbackUI.reset();
      playPending = false;
      el('busy-overlay').hidden = true;
      el('holiday-next').hidden = true;
      focusKey(lastEpisodeFocus);
      toast(message);
    }
    function next() {
      if (!current()) return;
      var entry = run.entries[run.index++];
      if (!entry) {
        finish('Нет доступных праздничных серий с русской озвучкой.');
        return Promise.resolve();
      }
      var sid = entry.show.sid;
      var list = run.cache[sid] ? Promise.resolve(run.cache[sid]) : api.getEpisodes(sid).then(function (response) {
        if (!current()) return [];
        var episodes = api.normalizeEpisodes(response);
        // Keep only the holiday files needed again in this queue.
        var wanted = Object.create(null);
        run.entries.forEach(function (item) {
          if (item.show.sid === sid) wanted[item.season + ':' + item.episode] = true;
        });
        run.cache[sid] = episodes.filter(function (episode) { return wanted[episode.season + ':' + episode.episode]; });
        return run.cache[sid];
      });
      return list.then(function (episodes) {
        if (!current()) return;
        var selected = window.SoapHoliday.resolve(entry, episodes, russianFile);
        if (!selected) return next();
        return api.getPlayback(sid, selected.file).then(function (playback) {
          if (!current()) return;
          playPending = false;
          el('busy-overlay').hidden = true;
          el('holiday-next').hidden = run.index >= run.entries.length;
          currentMedia = playingEpisode = null;
          playback.start_from = 0;
          diagnostics.media(playback.stream);
          playbackUI.start(playback, 'Новый год · ' + title(entry.show) + ' · S' + entry.season + 'E' + entry.episode +
            ' · ' + run.index + '/' + run.entries.length,
            {requestedAt: requestedAt, show: entry.show, episode: selected.episode, file: selected.file, queue: true});
        });
      });
    }
    playPending = true;
    el('busy-overlay').hidden = false;
    next().catch(function (error) {
      if (!current()) return;
      finish();
      if (!handleAuth(error)) toast('Не удалось запустить праздничную серию. Повторите попытку.');
    });
  }

  function nextEpisode(detail, afterCompleted) {
    // Opening a show resumes globally. Explicitly choosing a season scopes Play to it.
    var episodes = detail.chosenSeason === undefined ? detail.episodes : selectedEpisodes('season', detail.chosenSeason);
    var progress = store.nextEpisodeLabel(showId(detail.show), null, detail.chosenSeason);
    var latest = afterCompleted && store.continueForShow(showId(detail.show));
    if (latest && latest.record.status === 'watched') {
      var following = episodes.find(function (episode) { return Number(episode.season) === Number(latest.media.season) && Number(episode.episode) === Number(latest.media.episode) + 1 && !watched(episode) && russianFile(episode.files); });
      if (following) return following;
    }
    var resumed = progress && episodes.find(function (episode) { return Number(episode.season) === progress.season && Number(episode.episode) === progress.episode && russianFile(episode.files); });
    return resumed || episodes.find(function (episode) { return !watched(episode) && russianFile(episode.files); }) ||
      episodes.find(function (episode) { return russianFile(episode.files); }) || episodes[0];
  }
  function openShow(show, fromContinue, ready) {
    var generation = ++requestGeneration;
    if (freshShows[show.sid]) show = freshShows[show.sid];
    var remembered = showPositions[String(showId(show))];
    state.detail = { kind: 'show', show: show, episodes: null, seasons: [], season: null, page: 0, afterCompleted: !!fromContinue };
    if (remembered) state.detail.lastPlayed = remembered.lastPlayed;
    libraryHeading();
    el('section-summary').textContent = 'Получаем список серий';
    loading();
    api.getEpisodes(showId(show)).then(function (response) {
      if (generation !== requestGeneration) return;
      var detail = state.detail;
      detail.episodes = api.normalizeEpisodes(response).slice().sort(function (a, b) { return Number(a.season) - Number(b.season) || Number(a.episode) - Number(b.episode); });
      store.syncShowEpisodes(showId(show), detail.episodes);
      rememberReleases(show, detail.episodes);
      detail.episodes.forEach(function (episode) {
        var season = String(episode.season);
        if (detail.seasons.indexOf(season) === -1) detail.seasons.push(season);
      });
      detail.next = nextEpisode(detail, fromContinue);
      detail.season = detail.next ? String(detail.next.season) : detail.seasons[0];
      var inSeason = detail.episodes.filter(function (episode) { return String(episode.season) === detail.season; });
      detail.page = Math.max(0, Math.floor(inSeason.indexOf(detail.next) / EPISODE_PAGE_SIZE));
      if (remembered && !fromContinue && detail.seasons.indexOf(remembered.season) !== -1) {
        detail.season = remembered.season;
        detail.page = remembered.page;
      }
      renderEpisodes(fromContinue && detail.next ? episodeFocus(detail.next) : 'show-play');
      if (ready) ready(detail);
    }).catch(function (error) {
      if (generation !== requestGeneration || handleAuth(error)) return;
      el('section-summary').textContent = '';
      empty('Не получилось загрузить серии', errorText(error), function () { openShow(show); });
      focusKey('retry');
    });
  }

  function openMovie(movie) {
    requestGeneration++;
    movie = (state.movies.shows || []).filter(function (item) { return String(item.id) === String(movie.id); })[0] || movie;
    state.detail = { kind: 'movie', show: movie, movie: movie };
    libraryHeading();
    renderMovie();
  }

  function artwork(show, className, covers) {
    var item = node('div', className);
    var fallback = show.covers || {};
    item.appendChild(poster([covers && covers.big, covers && covers.small, fallback.big, fallback.small], title(show).slice(0, 1)));
    var ratings = ratingBadges(show, true);
    if (ratings) item.appendChild(ratings);
    return item;
  }
  function renderMovie(restoreFocus) {
    var movie = state.detail.show;
    var media = movieMedia(movie);
    var saved = store.get(media);
    clear(el('content'));
    clear(el('pagination'));
    el('section-summary').textContent = (movie.year || '') + (store.effectiveWatched(media, movie.watched) ? ' · Просмотрено' : '');
    var layout = node('div', 'movie-layout');
    layout.appendChild(artwork(movie, 'movie-artwork'));
    var info = node('div', 'movie-info');
    var metadata = [];
    var original = movie.title_original || movie.title;
    if (original && original !== title(movie)) metadata.push(original);
    var minutes = Number(movie.runtime);
    if (minutes > 0 && minutes < 1440) metadata.push((minutes >= 60 ? Math.floor(minutes / 60) + ' ч ' : '') + (minutes % 60) + ' мин');
    else if (typeof movie.runtime === 'string' && movie.runtime.trim()) metadata.push(movie.runtime.trim());
    if (typeof movie.countries === 'string' && movie.countries) metadata.push(movie.countries);
    var genres = window.SoapCatalog.genres([movie]).slice(0, 4);
    if (genres.length) metadata.push(genres.join(', '));
    if (Array.isArray(movie.qualities) && movie.qualities.length) metadata.push(movie.qualities.join(' / '));
    if (saved && store.resumeMs(media, 0)) metadata.push('Остановились на ' + Math.floor(saved.positionMs / 60000) + ' мин');
    info.appendChild(node('p', 'movie-meta', metadata.join('  ·  ')));
    var actions = node('div', 'movie-actions');
    actions.appendChild(button(store.resumeMs(media, 0) ? 'Продолжить' : 'Смотреть', 'primary-button play-button', function () { playMovie(false); }, 'movie-play'));
    if (saved && saved.positionMs > 0) actions.appendChild(button('Сначала', '', function () { playMovie(true); }, 'movie-restart'));
    actions.appendChild(favoriteButton('movie', movie));
    var marked = store.effectiveWatched(media, movie.watched);
    var toggle = button(marked ? 'Снять отметку' : 'Отметить просмотренным', '', function () {
      store.setWatched(media, !store.effectiveWatched(media, movie.watched), movie);
      renderMovie('movie-watched');
    }, 'movie-watched');
    toggle.setAttribute('aria-pressed', marked ? 'true' : 'false');
    actions.appendChild(toggle);
    var franchise = window.SoapCatalog.franchises([movie])[0];
    if (franchise) {
      actions.appendChild(button('Франшиза · ' + franchise, 'franchise-button', function () {
        showAllMovies();
        state.movies.query = '';
        state.movies.filters = {franchise: {value: franchise, label: franchise}};
        state.movies.page = 0;
        openLibrary('movies', false, 'movie-' + movie.id);
      }, 'movie-franchise'));
    }
    info.appendChild(actions);
    var description = node('p', 'movie-description', plainDescription(movie.description));
    info.appendChild(description);
    layout.appendChild(info);
    el('content').appendChild(layout);
    focusKey(restoreFocus || 'movie-play');
    if (description.textContent) {
      var available = Math.max(100, window.innerHeight - description.getBoundingClientRect().top - 70);
      description.style.maxHeight = available + 'px';
      if (description.scrollHeight > description.clientHeight) {
        description.tabIndex = 0;
        description.setAttribute('data-focus', 'movie-description');
        info.appendChild(node('p', 'description-hint muted', '↓ Читать описание'));
      }
    }
  }

  function playMovie(fromStart) {
    if (playPending || player.active || !state.detail || state.detail.kind !== 'movie') return;
    var detail = state.detail;
    var generation = ++playbackGeneration;
    playPending = true;
    lastEpisodeFocus = 'movie-play';
    playingEpisode = null;
    el('busy-overlay').hidden = false;
    var requestedAt = Date.now();
    api.getMoviePlayback(detail.show.id, profile.id).then(function (playback) {
      if (generation !== playbackGeneration || !playPending) return;
      playPending = false;
      el('busy-overlay').hidden = true;
      if (document.hidden || state.detail !== detail) return;
      beginMedia(movieMedia(detail.show), detail.show, playback, fromStart);
      playbackUI.start(playback, title(detail.show), {requestedAt: requestedAt, movie: detail.show});
    }).catch(function (error) {
      if (generation !== playbackGeneration) return;
      playbackUI.reset();
      playPending = false;
      el('busy-overlay').hidden = true;
      if (handleAuth(error)) return;
      toast(error && (error.code === 'NO_RUSSIAN_AUDIO' || error.code === 'NO_COMPATIBLE_VIDEO' || error.code === 'INVALID_RESPONSE' || error.code === 'PROFILE_ERROR') ? error.message : errorText(error));
      focusKey('movie-play');
    });
  }

  function renderEpisodes(restoreFocus) {
    var detail = state.detail;
    updateDetailActions();
    clear(el('content'));
    clear(el('pagination'));
    if (!detail.episodes.length) {
      empty('Серий пока нет', 'Вернитесь в каталог и выберите другой сериал.');
      return;
    }
    detail.next = nextEpisode(detail, detail.afterCompleted);
    var allInSeason = selectedEpisodes('season');
    var counts = Object.create(null);
    detail.episodes.forEach(function (episode) {
      var season = String(episode.season);
      var count = counts[season] || (counts[season] = {finished: 0, total: 0});
      count.total++;
      if (watched(episode)) count.finished++;
    });
    el('section-summary').textContent = seasonSummary(detail.season, counts[detail.season].finished, allInSeason.length);
    var fragment = document.createDocumentFragment();
    var layout = node('div', 'show-layout');
    var aside = node('div', 'show-artwork');
    var withCover = allInSeason.find(function (episode) { return episode.covers && episode.covers.big; }) ||
      allInSeason.find(function (episode) { return episode.covers && episode.covers.small; });
    aside.appendChild(artwork(detail.show, 'detail-poster', withCover && withCover.covers));
    if (withCover && withCover.covers && withCover.covers.big) seasonArt[detail.show.sid] = withCover.covers.big;
    var release = window.SoapCatalog.releaseStatus(detail.show);
    var metadata = [detail.show.year, window.SoapCatalog.genres([detail.show]).slice(0, 2).join(', '),
      release === 'finished' ? 'Завершён' : release === 'running' ? 'Выходит' : ''];
    aside.appendChild(node('p', 'detail-meta', metadata.filter(Boolean).join(' · ')));
    aside.appendChild(node('p', 'detail-hint', 'Удерживайте OK на сезоне или серии, чтобы открыть меню'));
    layout.appendChild(aside);
    var info = node('div', 'show-info');
    var actions = node('div', 'show-actions');
    var next = detail.next;
    var label = next ? (store.resumeMs(episodeMedia(next), 0) ? 'Продолжить ' : 'Смотреть ') + 'S' + next.season + 'E' + next.episode : 'Смотреть';
    var play = button(label, 'primary-button play-button', function () {
      if (!next) return;
      detail.season = String(next.season);
      var episodes = selectedEpisodes('season');
      detail.page = Math.floor(episodes.indexOf(next) / EPISODE_PAGE_SIZE);
      renderEpisodes(episodeFocus(next));
      playEpisode(next, russianFile(next.files));
    }, 'show-play');
    actions.appendChild(play);
    actions.appendChild(favoriteButton('show', detail.show));
    actions.appendChild(button('Ещё', '', function () { openMore(detail.season, 'show-more'); }, 'show-more'));
    info.appendChild(actions);
    var seasons = node('div', 'season-list');
    detail.seasons.forEach(function (season) {
      var item = button(season, 'season-button' + (season === detail.season ? ' active' : ''), function () {
        detail.chosenSeason = season;
        detail.season = season;
        detail.page = 0;
        renderEpisodes('season-' + season);
      }, 'season-' + season);
      var count = counts[season];
      item.classList.toggle('complete', count.finished === count.total);
      appendProgress(item, {positionMs: count.finished, durationMs: count.total}, 'season-progress');
      item.setAttribute('aria-label', seasonSummary(season, count.finished, count.total));
      item.setAttribute('aria-pressed', season === detail.season ? 'true' : 'false');
      item.setAttribute('data-context', 'season');
      item.contextAction = function () { openMore(season, 'season-' + season); };
      seasons.appendChild(item);
    });
    info.appendChild(seasons);
    var page = pageInfo(allInSeason.length, detail.page, EPISODE_PAGE_SIZE, EPISODE_PAGE_SIZE);
    detail.page = page.page;
    detail.pageInfo = page;
    var list = node('div', 'episode-list');
    allInSeason.slice(page.start, page.start + page.size).forEach(function (episode, index) {
      var file = russianFile(episode.files);
      var media = episodeMedia(episode);
      var item = button('', 'episode-button', function () { playEpisode(episode, file); }, episodeFocus(episode));
      item.setAttribute('data-context', 'episode');
      item.setAttribute('data-grid-index', index);
      item.contextAction = function () {
        openContext(item, [
          {label: 'Смотреть сначала', action: function () { playEpisode(episode, file, true); }},
          {label: watched(episode) ? 'Снять отметку' : 'Отметить просмотренной', action: function () {
            store.setWatched(media, !watched(episode), detail.show);
            renderEpisodes(episodeFocus(episode));
          }}
        ]);
      };
      item.appendChild(node('span', 'episode-number', episode.episode));
      var copy = node('span', 'episode-copy');
      copy.appendChild(node('span', 'episode-title', episodeTitle(episode)));
      var metadata = node('span', 'episode-details');
      metadata.appendChild(watched(episode) ? node('span', 'episode-status status-watched') : file ? node('span', 'episode-status status-playable') : node('span', 'episode-status', 'нет озвучки'));
      if (file) metadata.appendChild(node('span', 'episode-meta', qualityLabel(file)));
      copy.appendChild(metadata);
      item.appendChild(copy);
      appendProgress(item, store.get(media), 'episode-progress');
      list.appendChild(item);
    });
    info.appendChild(list);
    layout.appendChild(info);
    fragment.appendChild(layout);
    el('content').appendChild(fragment);
    pagination(page, function (page) { detail.page = page; renderEpisodes(); });
    // Scroll the active season into view without moving focus away from the action.
    var activeSeason = seasons.querySelector('.active');
    if (activeSeason) activeSeason.scrollIntoView({block: 'nearest', inline: 'nearest'});
    if (!moreTarget) focusKey(restoreFocus, play);
  }
  function backToLibrary() { openLibrary(state.tab, false, lastShowFocus); }
  function showMoreHint(warning) {
    var tip = 'Действия затрагивают только загруженные серии на этом телевизоре.';
    if (document.activeElement === el('random-season') || document.activeElement === el('random-show')) {
      tip = 'Только серии с русской озвучкой. Старт с первой секунды, без сброса отметок.';
    }
    if (document.activeElement === el('cycles-new') || document.activeElement === el('cycles-list')) {
      tip = 'У каждого пересмотра свои отметки и позиция. Основная история сохранится.';
    }
    if (moreTarget && moreTarget.scrollable) tip += ' ↑ Читать описание';
    el('more-warning').textContent = warning || tip;
    el('more-warning').classList.toggle('warning', !!warning);
  }
  function openMore(season, trigger) {
    moreTarget = {season: season, trigger: trigger};
    var description = el('more-description');
    var show = state.detail.show;
    description.textContent = plainDescription(show.description) ||
      [show.title, show.year, window.SoapCatalog.genres([show]).join(', ')].filter(Boolean).join(' · ');
    updateDetailActions();
    el('more-panel').hidden = false;
    description.scrollTop = 0;
    moreTarget.scrollable = description.scrollHeight > description.clientHeight;
    description.tabIndex = moreTarget.scrollable ? 0 : -1;
    showMoreHint();
    focus(el('mark-season'));
  }
  function moreKey(event, code) {
    if (!moreTarget) return false;
    var current = document.activeElement;
    var description = el('more-description');
    if (code === 9) {
      var items = Array.prototype.slice.call(el('detail-actions').querySelectorAll('button:not(:disabled)'));
      if (moreTarget.scrollable) items.unshift(description);
      focus(items[(items.indexOf(current) + (event.shiftKey ? -1 : 1) + items.length) % items.length]);
    } else if (moreTarget.scrollable && code === 38 && (current === el('mark-season') || current === el('mark-show'))) {
      moreTarget.returnButton = current;
      focus(description);
    } else if (current === description && (code === 38 || code === 40)) {
      if (code === 40 && description.scrollTop + description.clientHeight >= description.scrollHeight - 1) {
        focus(moreTarget.returnButton || el('mark-season'));
      } else {
        description.scrollTop += (code === 38 ? -1 : 1) * Math.max(48, description.clientHeight - 48);
      }
    } else if (current === description && code === 13) {
      sortEnterDown = true;
      focus(moreTarget.returnButton || el('mark-season'));
    } else return false;
    event.preventDefault();
    return true;
  }
  function closeMore(restore) {
    if (!moreTarget) return;
    var trigger = moreTarget.trigger;
    cancelConfirmation();
    moreTarget = null;
    el('more-panel').hidden = true;
    if (restore) focusKey(trigger);
  }
  function markWatched(scope) {
    if (!moreTarget) return;
    cancelConfirmation();
    var show = state.detail.show;
    var episodes = selectedEpisodes(scope, moreTarget.season);
    if (!store.setEpisodesWatched(showId(show), episodes, !episodes.every(watched), show)) {
      toast('Не удалось сохранить отметки на телевизоре.');
      return;
    }
    renderEpisodes();
    focus(el('mark-' + scope));
  }
  function playFromMore(episode, file, reset) {
    var detail = state.detail;
    closeMore(false);
    detail.season = String(episode.season);
    detail.chosenSeason = detail.season;
    detail.page = Math.floor(selectedEpisodes('season').indexOf(episode) / EPISODE_PAGE_SIZE);
    renderEpisodes(episodeFocus(episode));
    playEpisode(episode, file, true, reset);
  }
  function randomEpisode(scope) {
    if (!moreTarget || playPending || player.active) return;
    cancelConfirmation();
    var available = selectedEpisodes(scope, moreTarget.season).filter(function (episode) {
      return russianFile(episode.files);
    });
    if (!available.length) {
      showMoreHint((scope === 'show' ? 'В сериале' : 'В сезоне') + ' пока нет серий с русской озвучкой.');
      return;
    }
    var choices = available.filter(function (episode) { return episodeFocus(episode) !== state.detail.lastPlayed; });
    if (!choices.length) choices = available;
    var episode = choices[Math.floor(Math.random() * choices.length)];
    playFromMore(episode, russianFile(episode.files));
  }
  function restartEpisodes(scope) {
    if (!moreTarget || playPending || player.active) return;
    var episodes = selectedEpisodes(scope, moreTarget.season);
    var first = episodes[0];
    var file = first && russianFile(first.files);
    if (!file) {
      cancelConfirmation();
      showMoreHint('У первой серии пока нет русской озвучки. Отметки сохранены.');
      return;
    }
    var target = scope === 'show' ? 'всего сериала' : 'сезона ' + moreTarget.season;
    confirm(el('restart-' + scope), function () {
      playFromMore(first, file, episodes);
    }, 'Сбросить и смотреть');
    if (moreTarget) showMoreHint('Сбросить отметки и позиции ' + target + ' на телевизоре и запустить S' + first.season + 'E' + first.episode + '? Назад — отмена.');
  }
  function playEpisode(episode, file, fromStart, restart) {
    if (playPending || player.active) return;
    if (!file) { toast('У серии пока нет русской озвучки.'); return; }
    var detail = state.detail;
    var generation = ++playbackGeneration;
    playPending = true;
    lastEpisodeFocus = episodeFocus(episode);
    el('busy-overlay').hidden = false;
    var requestedAt = Date.now();
    api.getPlayback(showId(detail.show), file).then(function (playback) {
      if (generation !== playbackGeneration || !playPending) return;
      playPending = false;
      el('busy-overlay').hidden = true;
      if (state.detail !== detail || document.hidden) return;
      // Commit the reset in one write only after the stream request succeeded.
      if (restart && !store.setEpisodesWatched(showId(detail.show), restart, false, detail.show)) {
        toast('Не удалось сбросить отметки на телевизоре. Пересмотр отменён.');
        focusKey(lastEpisodeFocus);
        return;
      }
      detail.lastPlayed = episodeFocus(episode);
      playingEpisode = { episode: episode, eid: file.eid, detail: detail, generation: generation };
      beginMedia(episodeMedia(episode, detail), detail.show, playback, fromStart);
      playbackUI.start(playback, title(detail.show) + ' · ' + episode.season + ' сезон, ' + episode.episode + ' серия',
        {requestedAt: requestedAt, show: detail.show, episode: episode, file: file, episodes: detail.episodes});
    }).catch(function (error) {
      if (generation !== playbackGeneration) return;
      playbackUI.reset();
      playPending = false;
      el('busy-overlay').hidden = true;
      if (handleAuth(error)) return;
      toast(errorText(error));
      focusKey(lastEpisodeFocus);
    });
  }

  function playNextEpisode(completed) {
    if (!completed || document.hidden || completed.generation !== playbackGeneration || state.detail !== completed.detail) return;
    var detail = completed.detail;
    var episodes = detail.episodes.filter(function (episode) { return String(episode.season) === String(completed.episode.season); });
    var index = -1;
    for (var i = 0; i < episodes.length; i++) {
      if (String(episodes[i].episode) === String(completed.episode.episode)) { index = i; break; }
    }
    if (index < 0 || index === episodes.length - 1) return;
    var next = episodes[index + 1];
    if (Number(next.episode) !== Number(completed.episode.episode) + 1) {
      toast('Следующая серия пока недоступна.');
      return;
    }
    var file = russianFile(next.files);
    if (!file) {
      toast('У следующей серии пока нет русской озвучки.');
      return;
    }
    return playbackUI.next(next, function () {
      if (document.hidden || state.detail !== completed.detail || completed.generation !== playbackGeneration) return;
      detail.season = String(next.season);
      detail.page = Math.floor((index + 1) / EPISODE_PAGE_SIZE);
      renderEpisodes(episodeFocus(next));
      playEpisode(next, file);
    });
  }

  function back() {
    if (diagnostics.cancel()) return;
    if (document.activeElement && document.activeElement.getAttribute('data-focus') === 'movie-description') {
      focus(document.activeElement.opener || el('content').querySelector('.play-button'));
      return;
    }
    if (loginDestination && !el('login-view').hidden && document.activeElement.tagName !== 'INPUT') {
      if (el('login-submit').disabled) return;
      var movie = loginDestination.movie;
      loginDestination = null;
      el('login-password').value = '';
      el('login-name').value = '';
      if (movie) openMovie(movie);
      else openLibrary('movies', false, lastShowFocus);
      return;
    }
    if (playPending) {
      resetChannels();
      playbackUI.reset();
      holidayRun = null;
      playbackGeneration++;
      playPending = false;
      el('busy-overlay').hidden = true;
      focusKey(lastEpisodeFocus);
      return;
    }
    if (document.activeElement && document.activeElement.tagName === 'INPUT') {
      document.activeElement.blur();
      focus(el('login-view').hidden ? el('nav-' + state.tab) : el('login-submit'));
      return;
    }
    if (!el('more-panel').hidden) { closeMore(true); return; }
    if (channelsBack()) return;
    if (state.detail && el('login-view').hidden) { backToLibrary(); return; }
    if (homeBack()) return;
    if (el('login-view').hidden && !el('navigation').contains(document.activeElement) && !el('account').contains(document.activeElement)) {
      focus(el('nav-' + state.tab));
      lastBack = 0;
      return;
    }
    if (Date.now() - lastBack < 2000 && window.tizen && window.tizen.application) {
      try { window.tizen.application.getCurrentApplication().exit(); } catch (ignored) { toast('Закройте приложение кнопкой Home.'); }
    } else {
      lastBack = Date.now();
      toast(window.tizen ? 'Нажмите Назад ещё раз, чтобы закрыть приложение' : 'Вы в главном меню');
    }
  }

  function openContext(trigger, options) {
    closeSort(false);
    sortTrigger = trigger;
    var menu = el('sort-menu');
    clear(menu);
    options.forEach(function (option, index) {
      menu.appendChild(button(option.label, 'sort-option', function () {
        closeSort(false);
        if (option.action() !== false) focusKey(trigger.getAttribute('data-focus'));
      }, 'context-' + index));
    });
    menu.hidden = false;
    focus(menu.firstChild);
  }
  function cancelOK() {
    if (okHold) clearTimeout(okHold.timer);
    okHold = null;
  }
  function longOK(event) {
    var item = document.activeElement;
    if (!item || !item.getAttribute('data-context') || sortTrigger || player.active || playPending) return false;
    event.preventDefault();
    if (okHold || event.repeat) return true;
    var hold = {item: item, opened: false};
    okHold = hold;
    hold.timer = setTimeout(function () {
      if (okHold !== hold || document.activeElement !== item) return;
      hold.opened = true;
      item.contextAction();
    }, 600);
    return true;
  }
  function cancelConfirmation() {
    if (!confirmAction) return;
    confirmAction.item.textContent = confirmAction.label;
    confirmAction = null;
    if (moreTarget) showMoreHint();
  }
  function confirm(item, action, label) {
    if (confirmAction && confirmAction.item === item) {
      cancelConfirmation();
      action();
      return;
    }
    cancelConfirmation();
    confirmAction = {item: item, label: item.textContent};
    item.textContent = label || 'Нажмите ещё раз';
  }
  function invalidateCatalogs() {
    invalidateHome();
    seasonArt = Object.create(null);
    state.movies.collection = null;
    ['my', 'all', 'movies'].forEach(function (tab) { state[tab].shows = null; state[tab].request = 0; state[tab].backgroundReady = false; });
    freshShows = {};
  }
  function disableTransfer() {
    sendPosition = false;
    positionEpoch++;
    storageSet(SYNC_KEY, null);
  }
  function activateProfile(selected) {
    playbackUI.reset();
    playbackUI.clearInfo();
    resetChannels();
    requestGeneration++;
    playbackGeneration++;
    invalidateCatalogs();
    showPositions = {};
    lastShowFocus = null;
    lastEpisodeFocus = null;
    state = {tab: 'my', detail: null, my: section(), all: section(), movies: section(), home: section(), channels: section()};
    holidayPage = 0;
    profile = selected;
    positionEpoch++;
    sendPosition = storageGet(SYNC_KEY) === profile.id;
    store = new window.SoapStore({profileId: profile.id, onWriteError: function () {
      if (writeErrorShown) return;
      writeErrorShown = true;
      toast('Не удалось сохранить локальные данные на телевизоре.');
    }});
    appearance.apply(profile, pref);
  }
  function startSession(checkProfile) {
    // Accounts that have never switched profiles keep the fast 0.4 start.
    // Once enabled, resolve the server session before reading local lists,
    // even if the previous launch ended during a switch.
    function ready(active) {
      profilePending = false;
      activateProfile(active);
      storageSet(PROFILE_KEY, active.id === '0' ? null : '1');
      openLibrary(homeStart());
    }
    if (!checkProfile && !storageGet(PROFILE_KEY) && !storageGet(SYNC_KEY)) { ready({id: '0', name: 'Без профиля'}); return; }
    profilePending = true;
    state.detail = null;
    libraryHeading();
    el('navigation').hidden = el('account').hidden = el('library-tools').hidden = true;
    el('section-title').textContent = 'Профиль Soap4me';
    el('section-summary').textContent = '';
    loading();
    api.getProfiles().then(function (family) { ready(family.active); }, function (error) {
      profilePending = false;
      if (handleAuth(error)) return;
      if (error.status === 404 && !storageGet(PROFILE_KEY)) {
        disableTransfer();
        ready({id: '0', name: 'Без профиля'});
        return;
      }
      empty('Не удалось проверить профиль', 'Повторите запрос, чтобы открыть свою историю.', function () { startSession(true); });
      focusKey('retry');
    });
  }
  function switchProfile(choice) {
    if (profilePending) return;
    closeSort(false);
    if (!storageSet(PROFILE_KEY, '1')) {
      toast('Не удалось сохранить выбор профиля на ТВ.');
      focusKey('settings-profile');
      return;
    }
    profilePending = true;
    diagnostics.reset();
    disableTransfer();
    loading();
    // A write already sent to the server must finish in the old session.
    positionWrite.then(function () { return api.selectProfile(choice.id); }).then(function () {
      profilePending = false;
      activateProfile(choice);
      openLibrary(homeStart());
      toast('Профиль · ' + profile.name);
    }, function (error) {
      profilePending = false;
      if (handleAuth(error)) return;
      // A timeout can mean the server applied the choice but lost the reply.
      toast('Не удалось подтвердить смену профиля. Проверяем выбор на сайте.');
      startSession();
    });
  }
  function openProfiles(trigger) {
    if (sortTrigger || profilePending) return;
    var generation = ++menuGeneration;
    var menu = el('sort-menu');
    clear(menu);
    sortTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    menu.appendChild(node('p', 'muted', 'Загружаем профили…'));
    menu.hidden = false;
    api.getProfiles().then(function (family) {
      if (generation !== menuGeneration || sortTrigger !== trigger || state.tab !== 'settings') return;
      clear(menu);
      var selected;
      family.profiles.forEach(function (choice) {
        var current = choice.id === profile.id && choice.id === family.active.id;
        var option = button(choice.name, 'sort-option', function () {
          if (current) closeSort(true);
          else switchProfile(choice);
        }, 'profile-' + choice.id);
        option.setAttribute('role', 'menuitemradio');
        option.setAttribute('aria-checked', current ? 'true' : 'false');
        menu.appendChild(option);
        if (current) selected = option;
      });
      focus(selected || menu.firstChild);
    }, function (error) {
      if (generation !== menuGeneration || sortTrigger !== trigger) return;
      closeSort(true);
      if (!handleAuth(error)) toast('Профили Soap4me сейчас недоступны.');
    });
  }
  function changeGrid(width, anchor) {
    if (!putPref('columns', width)) return;
    ['my', 'all', 'movies'].forEach(function (tab) {
      state[tab].anchor = state[tab].lastCard;
      state[tab].page = 0;
    });
    if (inCatalog()) {
      state[state.tab].anchor = anchor;
      renderShows(anchor);
    }
  }
  function gridMenu(trigger, anchor) {
    var current = appearance.layout(pref('columns', 7)).columns;
    var labels = ['Крупные · 5 в ряд', 'Средние · 6 в ряд', 'Компактные · 7 в ряд'];
    openContext(trigger, labels.map(function (label, i) {
      return {label: label, action: function () {
        changeGrid(i + 5, anchor);
        if (!anchor) displayMenu(trigger, 0);
        else focusKey(anchor);
        return false;
      }};
    }));
    focusKey('context-' + (current - 5));
  }
  function avatarMenu(trigger) {
    var names = appearance.icons;
    var chosen = pref('avatar', 0);
    openContext(trigger, names.map(function (name, index) {
      return {label: name, action: function () {
        if (putPref('avatar', index)) appearance.apply(profile, pref);
        displayMenu(trigger, 4);
        return false;
      }};
    }));
    var options = el('sort-menu').querySelectorAll('button');
    names.forEach(function (name, index) {
      var icon = node('span', 'avatar');
      appearance.avatar(icon, index, profile);
      options[index].textContent = '';
      options[index].appendChild(icon);
      options[index].appendChild(node('span', '', name));
    });
    focusKey('context-' + chosen, options[0]);
  }
  function displayMenu(trigger, index) {
    function toggle(label, key, initial, position) {
      var value = pref(key, initial);
      return {label: label + ' · ' + (value ? 'Вкл' : 'Выкл'), action: function () {
        if (putPref(key, !value)) appearance.apply(profile, pref);
        displayMenu(trigger, position);
        return false;
      }};
    }
    openContext(trigger, [
      {label: 'Обложки · ' + appearance.layout(pref('columns', 7)).columns + ' в ряд', action: function () {
        gridMenu(trigger); return false;
      }},
      toggle('Увеличение и свечение', 'motion', true, 1),
      toggle('Ночной режим', 'night', false, 2),
      toggle('Зимнее оформление', 'winter', false, 3),
      {label: 'Значок профиля · ' + (appearance.icons[pref('avatar', 0)] || 'Авто'), action: function () {
        avatarMenu(trigger); return false;
      }}
    ]);
    if (index) focusKey('context-' + index);
  }
  function playbackSettings(panel) {
    var display = button('Оформление и обложки', '', function () { displayMenu(display); }, 'settings-display');
    panel.appendChild(display);
    var autoplay = button('', '', function () {
      putPref('autoplay', !pref('autoplay', true));
      update();
    }, 'settings-autoplay');
    function update() {
      var enabled = pref('autoplay', true);
      autoplay.textContent = 'Следующая серия автоматически · ' + (enabled ? 'Вкл' : 'Выкл');
      autoplay.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    }
    update();
    panel.appendChild(autoplay);
  }

  function cancelBack() {
    clearTimeout(backTimer);
    backTimer = null;
    backHandled = false;
    backDown = false;
  }
  function holdBack(event) {
    if (player.active || playPending || profilePending || !el('login-view').hidden ||
        el('navigation').contains(document.activeElement) || el('account').contains(document.activeElement) ||
        moreTarget || sortTrigger || keyboard.active || (channelScreen && channelScreen.active()) ||
        (!state.detail && !inCatalog())) return false;
    event.preventDefault();
    var generation = requestGeneration;
    backTimer = setTimeout(function () {
      if (!backDown || generation !== requestGeneration || player.active || playPending) return;
      backHandled = true;
      lastBack = 0;
      homeRoot();
      openLibrary('home');
    }, 650);
    return true;
  }

  function renderSettings() {
    clear(el('content'));
    clear(el('pagination'));
    el('section-summary').textContent = 'Soap4Samsung · v' + String(config.version || appVersion || '');
    var panel = node('div', 'settings-panel');
    panel.appendChild(button('Обновить данные', '', function () {
      invalidateCatalogs();
      showPositions = {};
      toast('Данные обновятся при открытии раздела.');
    }, 'settings-refresh'));
    var profiles = button('Профиль · ' + profile.name, '', function () { openProfiles(profiles); }, 'settings-profile');
    profiles.setAttribute('aria-haspopup', 'menu');
    panel.appendChild(profiles);
    playbackSettings(panel);
    function showSyncState() {
      transfer.textContent = 'Передавать позицию серии на сайт · ' + (sendPosition ? 'Вкл' : 'Выкл');
      transfer.setAttribute('aria-pressed', sendPosition ? 'true' : 'false');
    }
    var transfer = button('', '', function () {
      if (sendPosition) {
        disableTransfer();
        showSyncState();
      } else confirm(transfer, function () {
        var epoch = ++positionEpoch;
        var generation = requestGeneration;
        api.getProfiles().then(function (family) {
          if (epoch !== positionEpoch || generation !== requestGeneration) return;
          if (family.active.id !== profile.id) { toast('Сначала выберите профиль Soap4me.'); return; }
          if (!storageSet(SYNC_KEY, profile.id)) { toast('Не удалось сохранить настройку.'); return; }
          sendPosition = true;
          showSyncState();
        }, function (error) {
          if (epoch !== positionEpoch || generation !== requestGeneration || handleAuth(error)) return;
          toast('Не удалось проверить профиль. Передача выключена.');
        });
      }, 'Отправлять позицию серии в Soap4me? Ещё OK');
    }, 'settings-sync');
    showSyncState();
    transfer.setAttribute('data-confirm', 'true');
    panel.appendChild(transfer);
    panel.appendChild(node('p', 'muted', 'Избранное и история на ТВ разделены по профилям. На сайт можно отправлять позицию незавершённых серий. Отметки и пересмотр остаются на ТВ.'));
    var reset = button('Сбросить локальные данные профиля', '', function () { confirm(reset, function () {
      var cleared = store.reset();
      diagnostics.reset();
      appearance.apply(profile, pref);
      disableTransfer();
      showSyncState();
      invalidateCatalogs();
      showPositions = {};
      playbackUI.clearInfo();
      renderSettings();
      focusKey('settings-reset');
      toast(cleared ? 'Локальные данные сброшены.' : 'Не удалось полностью сбросить локальные данные.');
    }); }, 'settings-reset');
    reset.setAttribute('data-confirm', 'true');
    panel.appendChild(reset);
    var logout = button('Выйти', '', function () { confirm(logout, function () {
      loginDestination = null;
      disableTransfer();
      storageSet(PROFILE_KEY, null);
      invalidateCatalogs();
      api.setToken('');
      storageSet(TOKEN_KEY, null);
      state.detail = null;
      showLogin();
    }); }, 'settings-logout');
    logout.setAttribute('data-confirm', 'true');
    panel.appendChild(logout);
    var layout = node('div', 'settings-layout');
    layout.appendChild(panel);
    var network = diagnostics.panel(profile.id);
    network.appendChild(button('Info · Соединение и история замеров', '', function () {
      playbackUI.info();
    }, 'settings-info'));
    layout.appendChild(network);
    el('content').appendChild(layout);
    focusKey('settings-refresh');
  }
  function focusAboveCatalog(current) {
    var row = !current.classList.contains('continue-card') && el('content').querySelector('.continue-row');
    var origin = current.getBoundingClientRect();
    var distance = Infinity;
    var nearest;
    Array.prototype.forEach.call((row || el('library-tools')).querySelectorAll('button'), function (item) {
      var rect = item.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var delta = Math.abs(rect.left + rect.width / 2 - origin.left - origin.width / 2);
      if (delta < distance) { nearest = item; distance = delta; }
    });
    focus(nearest || el('nav-' + state.tab));
  }
  function gridPage(code) {
    if (code !== 38 && code !== 40) return false;
    var current = document.activeElement;
    if (code === 38 && current && current.classList.contains('continue-card')) {
      focusAboveCatalog(current);
      return true;
    }
    var value = current && current.getAttribute('data-grid-index');
    if (value === null || value === undefined) return false;
    var grid = current.parentNode;
    var items = grid.querySelectorAll('button');
    var columns = state.detail ? 4 : inCatalog() ? state[state.tab].layout.columns : 7;
    var index = Number(value);
    var row = Math.floor(index / columns);
    var lastRow = Math.floor((items.length - 1) / columns);
    if ((code === 38 && row > 0) || (code === 40 && row < lastRow)) return false;
    var data = state.detail || state[state.tab];
    var info = state.tab === 'holiday' ? holidayPages : data.pageInfo;
    if (!info) return false;
    var direction = code === 38 ? -1 : 1;
    if (info.page + direction < 0) {
      if (state.tab === 'holiday') focusKey('holiday-mix');
      else if (state.detail) focus(el('content').querySelector('.season-button.active'));
      else focusAboveCatalog(current);
      return true;
    }
    if (info.page + direction >= info.pages) {
      focus(el('pagination').querySelector('.more-movies'));
      return true;
    }
    var now = Date.now();
    if (now - pageChangedAt < 250) return true;
    pageChangedAt = now;
    if (state.tab === 'holiday') {
      holidayPage += direction;
      renderHoliday(true);
    } else {
      data.page += direction;
      if (state.detail) renderEpisodes(); else renderShows();
    }
    var nextGrid = el('content').querySelector(state.detail ? '.episode-list' : '.show-grid');
    var nextItems = nextGrid.querySelectorAll('button');
    var target = index % columns;
    if (direction < 0) target += Math.floor((nextItems.length - 1) / columns) * columns;
    focus(nextItems[Math.min(target, nextItems.length - 1)]);
    return true;
  }
  function moveFocus(code) {
    if (homeMove(code)) return;
    if (gridPage(code)) return;
    var current = document.activeElement;
    if (state.tab === 'holiday' && current && current.getAttribute('data-focus') === 'holiday-mix') {
      if (code === 40) focus(el('content').querySelector('.holiday-grid button'));
      else if (code === 38) focus(el('nav-holiday'));
      return;
    }
    if (state.tab === 'settings' && el('login-view').hidden && current) {
      var left = el('content').querySelector('.settings-panel');
      var right = el('content').querySelector('.speed-panel');
      if (left && right && (left.contains(current) || right.contains(current))) {
        var column = left.contains(current) ? left : right;
        var items = Array.prototype.filter.call(column.querySelectorAll('button'), function (item) {
          return !item.hidden && !item.disabled;
        });
        var position = items.indexOf(current);
        if (code === 39 && column === left) {
          right.returnButton = current;
          focus(right.querySelector('button:not(:disabled)'));
        } else if (code === 37 && column === right) focus(right.returnButton || left.firstChild);
        else if (code === 38) focus(items[position - 1] || el('nav-settings'));
        else if (code === 40) focus(items[position + 1]);
        return;
      }
    }
    var description = state.detail && state.detail.kind === 'movie' && el('content').querySelector('.movie-description');
    if (description && current === description) {
      if (code === 38 && !description.scrollTop) focus(description.opener || el('content').querySelector('.play-button'));
      else if (code === 38 || code === 40) description.scrollTop += (code === 38 ? -1 : 1) * Math.max(56, description.clientHeight - 48);
      return;
    }
    var selector = !el('more-panel').hidden ? '#more-panel button:not(:disabled)' : '#app-shell button:not(:disabled), #app-shell input:not(:disabled)';
    var candidates = [];
    var origin = null;
    // One geometry read per candidate, including the currently focused item.
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (item) {
      if (item.classList.contains('page-indicator')) return;
      var rect = item.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      candidates.push({item: item, rect: rect});
      if (item === current) origin = rect;
    });
    if (!origin) { if (candidates.length) focus(candidates[0].item); return; }
    var ox = origin.left + origin.width / 2;
    var oy = origin.top + origin.height / 2;
    var horizontal = code === 37 || code === 39;
    var best = null;
    var bestScore = Infinity;
    candidates.forEach(function (entry) {
      if (entry.item === current) return;
      var rect = entry.rect;
      var dx = rect.left + rect.width / 2 - ox;
      var dy = rect.top + rect.height / 2 - oy;
      if ((code === 37 && dx >= -1) || (code === 39 && dx <= 1) || (code === 38 && dy >= -1) || (code === 40 && dy <= 1)) return;
      var primary = horizontal ? Math.abs(dx) : Math.abs(dy);
      var secondary = horizontal ? Math.abs(dy) : Math.abs(dx);
      var overlap = horizontal ? rect.bottom > origin.top && rect.top < origin.bottom : rect.right > origin.left && rect.left < origin.right;
      var score = primary + secondary * 3 + (overlap ? 0 : 2000);
      if (score < bestScore) { bestScore = score; best = entry.item; }
    });
    if (!best && code === 40 && description && description.tabIndex === 0) {
      description.opener = current;
      focus(description);
    } else if (best) focus(best);
  }

  function keydown(event) {
    var code = event.keyCode || event.which;
    if (code === 27 || code === 10009) {
      if (backDown) { event.preventDefault(); return; }
      backDown = true;
    }
    if (playbackUI.key(code, event)) { event.preventDefault(); return; }
    if (keyboard.handleKey(event)) { flushLibrary(); return; }
    if (channelsKey(event, code)) return;
    if ((code === 27 || code === 10009) && holdBack(event)) return;
    if ((code === 415 || code === 10252) && !player.active && !playPending && !sortTrigger &&
        document.activeElement && document.activeElement.playNow) {
      event.preventDefault();
      if (!mediaPlayDown && !event.repeat) { mediaPlayDown = true; document.activeElement.playNow(); }
      return;
    }
    if (code === 13 && (okHold || sortEnterDown)) { event.preventDefault(); return; }
    if (moreKey(event, code)) return;
    if (code === 13 && document.activeElement && (document.activeElement.getAttribute('data-focus') === 'holiday-mix' || moreTarget || document.activeElement.getAttribute('data-confirm') || document.activeElement.getAttribute('data-focus') === 'show-more')) {
      event.preventDefault();
      if (!sortEnterDown && !event.repeat) { sortEnterDown = true; document.activeElement.click(); }
      return;
    }
    if (code === 13 && longOK(event)) return;
    if ((code === 13 || code === 32) && (sortTrigger || el('library-tools').contains(document.activeElement) && document.activeElement !== el('search'))) {
      event.preventDefault();
      if (!sortEnterDown && !event.repeat) {
        sortEnterDown = true;
        document.activeElement.click();
      }
      return;
    }
    if (sortKey(event, code)) return;
    if (code === 13 && document.activeElement === el('search') && !state.detail && !playPending && !player.active) {
      event.preventDefault();
      if (!event.repeat && !keyboard.enterDown) keyboard.open(state[state.tab].query, el('search'), true);
      return;
    }
    if (player.active && holidayRun && code === 40 && holidayRun.index < holidayRun.entries.length) {
      event.preventDefault();
      if (!event.repeat && !holidayDown) { holidayDown = true; player.stop(true, undefined, 'skip'); }
      return;
    }
    if (player.handleKey(code, event)) { event.preventDefault(); return; }
    if (code === 10009 || code === 27) { event.preventDefault(); back(); return; }
    if (playPending) { event.preventDefault(); return; }
    var isInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    if ((code === 65376 || code === 65385) && isInput) { event.preventDefault(); back(); return; }
    if (code >= 37 && code <= 40) {
      if (isInput && (code === 37 || code === 39)) return;
      event.preventDefault();
      moveFocus(code);
    }
    // Browser and Tizen both dispatch native button clicks for Enter.
  }

  // playback integration
  var playbackUI;
  function createPlayback() {
    return new window.SoapPlayback({
      player: player, api: api, diagnostics: diagnostics, mock: config.mock,
      el: el, button: button, node: node, focus: focus, toast: toast,
      pref: pref, putPref: putPref, episodeTitle: episodeTitle, watched: watched,
      save: saveProgress, auth: handleAuth,
      profile: function () { return profile.id; },
      cancelPending: function () { if (playPending) back(); },
      changedFile: function (file) {
        if (playingEpisode && file && playingEpisode.eid !== file.eid) {
          playingEpisode.eid = file.eid;
          playingEpisode.lastSent = playingEpisode.sentAt = null;
        }
      },
      chooseEpisode: function (episode, file, fromStart) {
        var detail = state.detail;
        if (!playingEpisode || playingEpisode.detail !== detail || !player.active || document.hidden) return;
        saveProgress(player.snapshot(), true);
        player.stop(false);
        currentMedia = playingEpisode = null;
        document.body.classList.remove('playing');
        document.documentElement.classList.remove('playing');
        el('app-shell').hidden = false;
        detail.season = detail.chosenSeason = String(episode.season);
        detail.page = Math.floor(selectedEpisodes('season').indexOf(episode) / EPISODE_PAGE_SIZE);
        renderEpisodes(episodeFocus(episode));
        playEpisode(episode, file, fromStart);
      }
    });
  }

  // channels integration
  var channelRun = null;
  var cycleRun = null;
  var channelScreen = null;

  function cycleData() { return window.SoapRewatch.read(pref('cycles', {}), window.SoapStore.card); }
  function cycleCards() { return window.SoapRewatch.cards(cycleData()); }
  function channelView() {
    if (!channelScreen) channelScreen = new window.SoapChannelView({
      el: el, node: node, button: button, clear: clear, toast: toast, confirm: confirm,
      pref: pref, putPref: putPref, focus: focus, focusKey: focusKey, editName: editName,
      favorites: function () { return store.favorites('show'); },
      holidayCount: function () {
        return window.SoapHoliday.matches(store.favorites('show'), config.mock ? {
          1: [[1, 1]], 2: [[1, 2]], 4: [[1, 3]], 5: [[2, 4]]
        } : window.SoapHolidayCatalog).length;
      },
      library: openLibrary, play: startChannel, cycles: cycleData, create: createCycle, resume: continueCycle
    });
    return channelScreen;
  }
  function renderChannels(restoreFocus) { channelView().render(restoreFocus); }
  function channelsBack() { return channelScreen && channelScreen.back(); }
  function channelsKey(event, code) {
    if (player.active && channelRun && code === 40) {
      event.preventDefault();
      if (!event.repeat && !holidayDown) { holidayDown = true; player.stop(true, undefined, 'skip'); }
      return true;
    }
    if (!channelScreen || !channelScreen.active()) return false;
    event.preventDefault();
    if (code === 13 || code === 32) {
      if (sortEnterDown || event.repeat) return true;
      sortEnterDown = true;
    }
    return channelScreen.key(code, event);
  }
  function resetChannels() {
    if (channelScreen) channelScreen.close(false);
    if (!channelRun && !cycleRun) return;
    channelRun = cycleRun = null;
    el('holiday-next').hidden = true;
    if (!player.active) playbackUI.reset();
  }
  function openCycles(create) {
    if (!moreTarget || playPending || player.active) return;
    var season = moreTarget.season;
    var trigger = moreTarget.trigger;
    closeMore(false);
    function chooseScope() {
      var files = window.SoapRewatch.available(state.detail.episodes, russianFile);
      var keys = Object.keys(files);
      channelView().newCycle(season, {
        season: keys.filter(function (key) { return Number(key.split(':')[0]) === Number(season); }).length,
        all: keys.length
      }, trigger);
    }
    if (create) chooseScope();
    else channelView().cycles(state.detail.show, trigger, chooseScope);
  }

  function startChannel(run, trigger) {
    if (playPending || player.active || state.tab !== 'channels') return;
    lastEpisodeFocus = trigger;
    channelRun = run;
    advanceChannel();
  }
  function createCycle(season, trigger) {
    if (playPending || player.active || !state.detail) return;
    var data = cycleData();
    var files = window.SoapRewatch.available(state.detail.episodes, russianFile);
    var show = window.SoapStore.card('show', state.detail.show);
    var cycle = window.SoapRewatch.create(data, show, season, files, Date.now());
    if (!cycle) { toast('Нет серий с русской озвучкой.'); focusKey(trigger); return; }
    lastEpisodeFocus = trigger;
    cycleRun = {data: data, cycle: cycle, files: files, show: show, fresh: true};
    advanceChannel();
  }
  function continueCycle(id, key, trigger) {
    if (playPending || player.active) return;
    var data = cycleData();
    var cycle = data.items.find(function (item) { return item.id === id; });
    if (!cycle) { toast('Пересмотр больше недоступен.'); return; }
    var detail = state.detail;
    var loaded = detail && detail.kind === 'show' && String(detail.show.sid) === cycle.show.sid && detail.episodes;
    lastEpisodeFocus = trigger || lastShowFocus;
    cycleRun = {data: data, cycle: cycle, show: cycle.show, requested: key, single: key && cycle.progress[key] === true,
      files: loaded ? window.SoapRewatch.available(loaded, russianFile) : null};
    advanceChannel();
  }
  function nextCycleFile(run, current) {
    var request = run.files ? Promise.resolve(run.files) : api.getEpisodes(run.show.sid).then(function (response) {
      if (current()) return window.SoapRewatch.available(api.normalizeEpisodes(response), russianFile);
    });
    return request.then(function (files) {
      if (!current()) return;
      run.files = files;
      var key = run.requested || window.SoapRewatch.next(run.cycle, files);
      run.requested = null;
      if (!key || !files[key] || run.cycle.list.indexOf(key) < 0) return null;
      var match = files[key];
      return api.getPlayback(run.show.sid, match.file).then(function (playback) {
        return {key: key, episode: match.episode, file: match.file, show: run.show, playback: playback};
      });
    });
  }

  // Both modes have a separate lifetime and must never reach normal history writes.
  function advanceChannel() {
    var run = channelRun || cycleRun;
    var requestedAt = Date.now();
    var generation = ++playbackGeneration;
    function current() {
      return (channelRun === run || cycleRun === run) && generation === playbackGeneration && !document.hidden;
    }
    playPending = true;
    el('busy-overlay').hidden = false;
    var request = run.cycle ? nextCycleFile(run, current) : window.SoapChannels.next(run, api, current);
    request.then(function (item) {
      if (!current()) return;
      playPending = false;
      el('busy-overlay').hidden = true;
      if (!item) {
        finishChannel(run.cycle ? 'Серия пока недоступна. Прогресс пересмотра сохранён.' : 'Нет доступных серий с русской озвучкой.');
        return;
      }
      run.episode = item.episode;
      run.show = item.show;
      run.keyPlaying = item.key;
      if (run.cycle) {
        if (run.fresh && !putPref('cycles', run.data)) { finishChannel('Не удалось сохранить новый пересмотр.'); return; }
        run.fresh = false;
        item.playback.start_from = window.SoapRewatch.resume(run.cycle, item.key) / 1000;
      } else {
        window.SoapChannels.remember(run.data, run.key, item.key);
        if (!putPref('channels', run.data) && !run.warned) {
          run.warned = true;
          toast('Не удалось сохранить историю канала.');
        }
        if (run.minutes) { playbackUI.setSleep(run.minutes); run.minutes = null; }
        item.playback.start_from = 0;
      }
      playingEpisode = currentMedia = null;
      el('holiday-next').hidden = !!run.cycle;
      diagnostics.media(item.playback.stream);
      var label = (run.name || 'Пересмотр') + ' · ' + title(run.show) + ' · S' + item.episode.season + 'E' + item.episode.episode;
      playbackUI.start(item.playback, label, {requestedAt: requestedAt, show: item.show, episode: item.episode, file: item.file, queue: true, cycle: !!run.cycle});
    }).catch(function (error) {
      if (!current()) return;
      finishChannel();
      if (!handleAuth(error)) toast(errorText(error));
    });
  }
  function saveCycle(snapshot) {
    var run = cycleRun;
    if (!run) return !!channelRun;
    if (!run.single && window.SoapRewatch.save(run.cycle, run.keyPlaying, snapshot, Date.now())) {
      if (!putPref('cycles', run.data)) {
        if (!run.failed) toast('Не удалось сохранить прогресс пересмотра.');
        run.failed = true;
      } else run.failed = false;
    }
    return true;
  }
  function finishChannel(message) {
    playPending = false;
    el('busy-overlay').hidden = true;
    resetChannels();
    if (!document.hidden) {
      if (!state.detail && state.tab === 'home') renderHome(lastEpisodeFocus);
      else if (!state.detail && state.tab === 'channels') renderChannels(lastEpisodeFocus);
      else focusKey(lastEpisodeFocus);
      toast(message);
    }
  }
  function channelsStopped(message, reason) {
    if (!channelRun && !cycleRun) return false;
    if (!document.hidden && !message) {
      if (channelRun && (reason === 'ended' || reason === 'skip')) { advanceChannel(); return true; }
      if (cycleRun && !cycleRun.single && !cycleRun.failed && reason === 'ended') {
        if (window.SoapRewatch.next(cycleRun.cycle)) { advanceChannel(); return true; }
        message = 'Пересмотр завершён';
      }
    }
    finishChannel(message);
    return true;
  }

  // home integration
  // The entire cache is discarded together on profile change, logout or reset.
  var homeData;
  function invalidateHome() { homeData = null; }
  function homeStart() { return window.SoapHome.settings(pref('home', null)).start; }
  function homeModel() {
    if (!homeData) {
      homeData = {view: 'home', page: 0, query: '', unavailable: Object.create(null),
        settings: window.SoapHome.settings(pref('home', null)),
        folders: new window.SoapFolders(pref('folders', null), function (value) { return putPref('folders', value); })};
      indexReleases(homeData, [pref('releases', [])], false);
    }
    return homeData;
  }
  function homeRoot() {
    var data = homeModel();
    data.view = 'home';
    data.page = 0;
    data.query = '';
    data.opener = null;
    data.returnKey = null;
  }
  function excluded(show, movie) {
    if (state.tab !== 'all' && state.tab !== 'movies') return false;
    if (movie && moviesFilter && !state.movies.collection) return false;
    return homeModel().folders.hidden(show, movie);
  }
  function isNewRelease(show) { return !!(show && show.sid && homeModel().newIds[show.sid]); }
  function indexReleases(data, sources, save) {
    var today = window.SoapHome.day(new Date());
    var list = window.SoapHome.combine(sources, today);
    data.newIds = Object.create(null);
    data.entries = list;
    list.forEach(function (item) {
      if (item.ready && window.SoapHome.recent(item, today)) data.newIds[item.sid] = true;
    });
    if (save) putPref('releases', list.slice(0, 250));
  }
  function rememberReleases(show, episodes) {
    var data = homeModel();
    data.unavailable[show.sid] = !episodes.some(function (episode) { return !!russianFile(episode.files); });
    var rows = window.SoapHome.episodes(episodes, russianFile, show.sid);
    if (!rows.length) return;
    indexReleases(data, [data.entries, rows], true);
  }
  function homeFlush() {
    if (state.tab !== 'home' || state.detail || !homeData) return false;
    if (homeData.dirty && !player.active && !playPending && !okHold && !keyboard.active &&
        !confirmAction && !sortTrigger && el('login-view').hidden && !profilePending) {
      var active = document.activeElement;
      renderHome(active && active.getAttribute('data-focus'), active);
    }
    return true;
  }
  function refreshHome(data, force) {
    if (data.loading || (!force && data.fetched && Date.now() - data.fetched < 600000)) return;
    var token = api.getToken();
    var requests = window.SoapHome.load(api);
    var importNeeded = !state.my.shows;
    data.loading = importNeeded ? 3 : 2;
    data.errors = [];
    function active() {
      return homeData === data && token === api.getToken() && !profilePending;
    }
    function finish(error) {
      if (!active()) return;
      if (error) data.errors.push(error);
      data.loading--;
      data.fetched = Date.now();
      data.dirty = true;
      homeFlush();
    }
    var favorites = Promise.resolve();
    if (importNeeded) favorites = api.getMyShows().then(function (shows) {
      if (!active()) return;
      store.importFavoritesOnce(shows);
      store.refreshCards('show', shows);
      state.my.shows = sortShows(store.favorites('show'), 'my');
      shows.forEach(function (show) { freshShows[show.sid] = show; });
      finish();
    }).catch(function () { finish('избранное'); });
    requests.releases.then(function (rows) {
      if (!active()) return;
      var releases = window.SoapHome.episodes(rows, russianFile);
      indexReleases(data, [data.entries, releases], true);
      finish();
    }).catch(function () { finish('новые серии'); });
    // The schedule is a public list. Match exact, unambiguous original titles
    // only after the first profile import, without opening individual shows.
    Promise.all([requests.schedule, favorites]).then(function (values) {
      if (!active()) return;
      var soon = window.SoapHome.schedule(values[0], store.favorites('show'), window.SoapHome.day(new Date()));
      indexReleases(data, [data.entries.filter(function (entry) { return !entry.planned; }), soon], true);
      finish();
    }).catch(function () { finish('расписание'); });
  }

  function homeSave(result) {
    if (!result.error) return true;
    toast(result.error);
    return false;
  }
  function homeFolderMenu(trigger, show, movie, selected) {
    var data = homeModel();
    var folders = data.folders;
    var options = folders.list().map(function (folder, index) {
      return {label: (folders.contains(folder.id, show, movie) ? '✓  ' : '＋  ') + folder.name, action: function () {
        homeSave(folders.toggle(folder.id, show, movie));
        if (state.tab === 'home') data.dirty = true;
        homeFolderMenu(trigger, show, movie, index);
        return false;
      }};
    });
    options.push({label: 'Создать папку', action: function () {
      editName('Добавить в новую папку', '', trigger, function (name) {
        if (data !== homeData) return;
        var result = folders.save(null, name, show, movie);
        if (homeSave(result) && state.tab === 'home') data.dirty = true;
        homeFolderMenu(trigger, show, movie, folders.list().length - (result.error ? 0 : 1));
      }, function () { if (data === homeData) homeFolderMenu(trigger, show, movie, options.length - 2); });
      return false;
    }});
    options.push({label: 'Готово', action: function () { focus(trigger); homeFlush(); return false; }});
    openContext(trigger, options);
    if (selected !== undefined) focusKey('context-' + selected);
  }
  function homeActions(show, movie, trigger) {
    var data = homeModel();
    var folders = data.folders;
    trigger = trigger || document.activeElement;
    var restore = trigger.getAttribute('data-focus');
    var actions = [];
    if (!movie) actions.push({label: folders.pinned(show) ? 'Открепить от главной' : 'Закрепить на главной', action: function () {
      var result = folders.toggle('pins', show, false);
      if (homeSave(result)) toast(result.added ? 'Сериал закреплён на главной' : 'Сериал откреплён');
      if (state.tab === 'home') renderHome(restore);
      else focus(trigger);
      return false;
    }});
    actions.push({label: 'Папки', action: function () { homeFolderMenu(trigger, show, movie); return false; }});
    actions.push({label: folders.hidden(show, movie) ? 'Вернуть в каталог' : 'Скрыть из каталога', action: function () {
      var position = Number(trigger.getAttribute('data-grid-index')) || 0;
      var result = folders.toggle('hidden', show, movie);
      if (!homeSave(result)) { focus(trigger); return false; }
      toast(result.added ? 'Скрыто. Вернуть можно в папке «Скрытые».' : 'Карточка снова в каталоге');
      if (state.tab === 'home') renderHome(restore);
      else if (excluded(show, movie)) {
        renderShows(null, true);
        var cards = el('content').querySelectorAll('.show-grid button');
        focus(cards[Math.min(position, cards.length - 1)] || el('content').querySelector('button') || el('catalog-filter'));
      } else focus(trigger);
      return false;
    }});
    return actions;
  }

  function openFolders(trigger) {
    var data = homeModel();
    data.opener = state.tab === 'my' ? trigger : null;
    data.returnKey = 'home-folders';
    data.view = 'folders';
    data.page = 0;
    data.query = '';
    if (state.tab === 'home') renderHome();
    else openLibrary('home');
  }
  function homeBack() {
    if (state.tab !== 'home' || state.detail || !homeData || !el('login-view').hidden) return false;
    var data = homeData;
    if (confirmAction) { cancelConfirmation(); return true; }
    if (data.view === 'home') return false;
    if (data.view === 'folder') {
      data.view = 'folders';
      data.page = data.folderPage || 0;
      data.query = '';
      renderHome('folder-' + data.folder);
    } else if (data.view === 'folders' && data.opener) {
      var opener = data.opener;
      homeRoot();
      openLibrary('my', false, opener.getAttribute('data-focus'));
      focus(opener);
    } else {
      var previous = data.returnKey || (data.view === 'folders' ? 'home-folders' : 'home-settings');
      homeRoot();
      renderHome(previous);
    }
    return true;
  }
  function homeMove(code) {
    if (state.tab !== 'home' || state.detail || !homeData || !el('login-view').hidden) return false;
    var active = document.activeElement;
    if (!active || !active.homeRow) return false;
    var pos = active.homeRow;
    var rows = homeData.rows;
    if (code === 37 || code === 39) {
      focus(rows[pos.y][pos.x + (code === 37 ? -1 : 1)]);
    } else {
      var direction = code === 38 ? -1 : 1;
      var page = homeData.pageInfo;
      var row = rows[pos.y + direction];
      if (page && ((direction < 0 && pos.y === 1 && page.page > 0) ||
          (direction > 0 && !row && page.page + 1 < page.pages))) {
        if (Date.now() - pageChangedAt < 250) return true;
        pageChangedAt = Date.now();
        homeData.page += direction;
        renderHome();
        rows = homeData.rows;
        row = rows[direction > 0 ? 1 : rows.length - 1];
      }
      if (row) focus(row[Math.min(row.length - 1, pos.x)]);
      else if (direction < 0) focus(el('nav-home'));
    }
    return true;
  }

  function homePlay(entry) {
    if (entry.cycle !== undefined) { continueCycle(entry.cycle); return; }
    if (entry.movie) {
      openMovie(entry.card);
      if (entry.media) playMovie(false);
      return;
    }
    var target = entry.release || entry.media;
    if (!target || (entry.release && (!entry.release.ready || entry.release.date > window.SoapHome.day(new Date())))) {
      openShow(entry.card);
      return;
    }
    openShow(entry.card, true, function (detail) {
      if (state.detail !== detail || document.hidden) return;
      var season = detail.episodes.filter(function (item) { return Number(item.season) === target.season; });
      var episode = season.find(function (item) { return Number(item.episode) === target.episode; });
      var file = episode && russianFile(episode.files);
      if (!file) { toast('Эта серия с русской озвучкой пока недоступна.'); return; }
      detail.season = String(episode.season);
      detail.page = Math.floor(season.indexOf(episode) / EPISODE_PAGE_SIZE);
      renderEpisodes(episodeFocus(episode));
      playEpisode(episode, file, false);
    });
  }

  function renderHome(restoreFocus, previous) {
    var data = homeModel();
    var ui = window.SoapHome;
    var folders = data.folders;
    var settings = data.settings;
    var feedView = data.view === 'recent' || data.view === 'soon';
    var dashboard = data.view === 'home';
    data.rows = [];
    data.pageInfo = null;
    data.dirty = false;
    if (feedView || dashboard) refreshHome(data);
    var content = el('content');
    clear(content);
    clear(el('pagination'));
    el('library-view').classList.remove('is-catalog');
    el('library-view').classList.remove('has-selection');
    el('library-tools').hidden = true;
    el('section-title').textContent = 'Главная';
    el('section-summary').textContent = '';
    var screen = node('div', 'home-screen');
    var tools = node('div', 'home-tools');
    screen.appendChild(tools);
    content.appendChild(screen);
    var selected;
    function row(parent, buttons) {
      if (!buttons.length) return;
      var y = data.rows.length;
      data.rows.push(buttons);
      buttons.forEach(function (item, i) {
        item.homeRow = {x: i, y: y};
        parent.appendChild(item);
      });
      if (y === 1) selected = buttons[0];
    }
    function command(key, label, action, checked) {
      var item = button(label, 'home-command', action, key);
      item.setAttribute('data-confirm', 'true');
      if (checked !== undefined) item.setAttribute('aria-pressed', checked ? 'true' : 'false');
      return item;
    }
    function showView(name, key) {
      return function () {
        data.view = name;
        data.returnKey = key;
        data.page = 0;
        renderHome();
      };
    }
    function backButton() { return command('home-back', '‹ Назад', homeBack); }
    function emptyRow(message, offerCatalog) {
      var box = node('div', 'home-empty');
      box.appendChild(node('p', 'muted', message));
      screen.appendChild(box);
      if (offerCatalog) row(box, [command('home-all', 'К сериалам', function () { openLibrary('all'); })]);
    }
    function paged(entries, cols, size, build) {
      var info = pageInfo(entries.length, data.page, size, size);
      data.pageInfo = info;
      data.page = info.page;
      for (var start = info.start; start < Math.min(info.start + info.size, entries.length); start += cols) {
        var line = node('div', cols === 3 ? 'home-row home-folders' : 'home-row');
        screen.appendChild(line);
        row(line, entries.slice(start, start + cols).map(build));
      }
      pagination(info, function (page) { data.page = page; renderHome(); });
    }
    function tile(entry, type) {
      var key = 'home-' + type + '-' + entry.key;
      var card = entry.card;
      var release = entry.release;
      var hint;
      var extra;
      var planned = type === 'soon';
      if (release) {
        hint = 'S' + release.season + 'E' + release.episode + '  ·  Эфир ' + ui.formatDate(release.date);
        extra = !planned && !release.ready ? 'Нет русской озвучки' : release.title;
        if (entry.watched) hint = '✓ ' + hint;
      } else if (entry.media) {
        hint = entry.movie ? 'Фильм' : (entry.cycle !== undefined ? 'Пересмотр · ' : '') +
          'S' + entry.media.season + 'E' + entry.media.episode;
        var left = Math.ceil((entry.record.durationMs - entry.record.positionMs) / 60000);
        extra = left > 0 ? 'Осталось ' + left + ' мин' : 'Продолжить';
      } else {
        hint = [entry.movie ? 'Фильм' : 'Сериал', card.year].filter(Boolean).join(' · ');
        if (!entry.movie && ui.labels[type] && store.adjustedUnwatched(card)) extra = 'Новых серий · ' + store.adjustedUnwatched(card);
      }
      var item = button('', 'home-card', function () {
        if (type === 'hidden') {
          if (homeSave(folders.toggle('hidden', card, entry.movie))) {
            var pos = item.homeRow;
            renderHome();
            var line = data.rows[Math.min(data.rows.length - 1, pos.y)];
            focus(line[Math.min(line.length - 1, pos.x)]);
            toast('Карточка снова в каталоге');
          }
          return;
        }
        lastShowFocus = key;
        homePlay(entry);
      }, key);
      if (type !== 'hidden') {
        item.playNow = function () {
          if (planned) return;
          lastShowFocus = key;
          if (entry.media || release || entry.cycle !== undefined) homePlay(entry);
          else if (entry.movie) { openMovie(card); playMovie(false); }
          else openShow(card, true, function (detail) {
            if (detail.next) playEpisode(detail.next, russianFile(detail.next.files));
            else toast('Нет доступных серий.');
          });
        };
        item.setAttribute('data-context', 'card');
        item.contextAction = function () {
          var kind = entry.movie ? 'movie' : 'show';
          var options = [{label: favoriteLabel(kind, card), action: function () {
            store.toggleFavorite(kind, card);
            renderHome(key);
            return false;
          }}].concat(homeActions(card, !!entry.movie, item));
          if (type === 'folder') options.unshift({label: 'Убрать из этой папки', action: function () {
            homeSave(folders.toggle(data.folder, card, entry.movie));
            renderHome(key);
            return false;
          }});
          openContext(item, options);
        };
      } else extra = 'OK · Вернуть';
      var cover = card.covers || {};
      item.appendChild(poster([cover.small, cover.big], title(card).slice(0, 1)));
      var copy = node('span', 'home-copy');
      copy.appendChild(node('span', 'show-title', title(card)));
      copy.appendChild(node('span', 'home-hint', hint));
      if (extra) copy.appendChild(node('span', 'home-extra', extra));
      item.appendChild(copy);
      if (entry.record) appendProgress(item, entry.record);
      return item;
    }
    function basic(card) {
      var movie = card.sid === undefined;
      if (!movie && freshShows[card.sid]) card = freshShows[card.sid];
      return {key: window.SoapFolders.key(card, movie), card: card, movie: movie};
    }
    function editLayout(key, delta, focusName) {
      var next = ui.change(settings, key, delta);
      if (!putPref('home', next)) { toast('Не удалось сохранить настройки главной.'); return; }
      data.settings = next;
      renderHome(focusName);
    }
    function configure() {
      el('section-title').textContent = 'Настроить главную';
      el('section-summary').textContent = 'OK — показать или скрыть раздел. Стрелки справа меняют порядок.';
      row(tools, [backButton(), command('home-start', 'При запуске · ' + (settings.start === 'my' ? 'Избранное' : 'Главная'),
        function () { editLayout('start', 0, 'home-start'); })]);
      settings.order.forEach(function (key, i) {
        var line = node('div', 'home-config');
        screen.appendChild(line);
        var visible = settings.hidden.indexOf(key) < 0;
        var actions = [command('visible-' + key, ui.labels[key], function () {
          editLayout(key, 0, 'visible-' + key);
        }, visible)];
        if (i > 0) actions.push(command('up-' + key, '↑ Выше', function () {
          editLayout(key, -1, i > 1 ? 'up-' + key : 'visible-' + key);
        }));
        if (i + 1 < settings.order.length) actions.push(command('down-' + key, '↓ Ниже', function () {
          editLayout(key, 1, i + 2 < settings.order.length ? 'down-' + key : 'visible-' + key);
        }));
        row(line, actions);
      });
    }
    function folderList() {
      el('section-title').textContent = 'Папки';
      el('section-summary').textContent = 'Чтобы добавить фильм или сериал, удерживайте OK на его карточке.';
      var create = command('folder-new', '＋ Создать папку', function () {
        editName('Новая папка', '', create, function (name) {
          if (homeData !== data) return;
          var result = folders.save(null, name);
          if (homeSave(result)) {
            data.page = Math.floor(folders.list().length / 15);
            renderHome('folder-' + result.id);
          } else focus(create);
        }, function () { focus(create); });
      });
      row(tools, [backButton(), create]);
      var hidden = {id: 'hidden', name: 'Скрытые', items: folders.cards('hidden')};
      paged([hidden].concat(folders.list()), 3, 15, function (group) {
        var item = command('folder-' + group.id, '', function () {
          data.folderPage = data.page;
          data.view = 'folder';
          data.folder = group.id;
          data.query = '';
          data.page = 0;
          renderHome();
        });
        item.appendChild(node('span', 'home-folder-name', group.name));
        item.appendChild(node('span', 'home-count', String(group.items.length)));
        return item;
      });
    }
    function folderContents() {
      var id = data.folder;
      var hidden = id === 'hidden';
      var group = folders.get(id);
      var entries = folders.cards(id).map(basic);
      var match = window.SoapCatalog.search(data.query);
      var visible = entries.filter(function (item) { return match(item.card); });
      el('section-title').textContent = hidden ? 'Скрытые' : group.name;
      el('section-summary').textContent = (hidden ? 'OK — вернуть в каталог' : 'Долгое OK — действия') + '  ·  ' + visible.length;
      var search = command('folder-query', data.query || 'Поиск в папке', function () {
        editName('Поиск в папке', data.query, search, function (query) {
          if (homeData !== data) return;
          data.query = query.trim();
          data.page = 0;
          renderHome();
        }, function () { focus(search); });
      });
      var actions = [backButton(), search];
      if (data.query) actions.push(command('folder-reset', 'Сбросить', function () {
        data.query = '';
        data.page = 0;
        renderHome();
      }));
      if (!hidden) {
        var rename = command('folder-rename', 'Переименовать', function () {
          editName('Название папки', group.name, rename, function (name) {
            if (homeData !== data) return;
            if (homeSave(folders.save(id, name))) renderHome('folder-rename');
            else focus(rename);
          }, function () { focus(rename); });
        });
        var remove = command('folder-remove', 'Удалить папку', function () {
          confirm(remove, function () { if (homeSave(folders.remove(id))) homeBack(); }, 'OK · Удалить папку');
        });
        actions.push(rename, remove);
      }
      row(tools, actions);
      paged(visible, 4, 12, function (entry) { return tile(entry, hidden ? 'hidden' : 'folder'); });
      if (!visible.length) emptyRow(data.query ? 'Ничего не найдено' : hidden ? 'Скрытых карточек нет' :
        'Удерживайте OK на карточке в каталоге и выберите «Папки».', !hidden && !data.query);
    }
    function browse() {
      var today = ui.day(new Date());
      var favorites = store.favorites('show');
      var lists = ui.feed(data.entries, favorites, today, feedView && data.unwatched, store);
      var history = store.continueList('show');
      lists.resume = ui.resume(history, store.continueList('movie'), typeof cycleCards === 'function' ? cycleCards() : []);
      lists.today = ui.suggestions(favorites, history, data.unavailable, today).map(basic);
      lists.pins = folders.cards('pins').map(basic);
      var note = data.loading ? 'Обновляем ленту…' : data.errors && data.errors.length ?
        'Не удалось обновить · ' + data.errors.join(', ') : 'По подпискам и открытым сериалам · данные могут быть неполными';
      if (dashboard) {
        el('section-summary').textContent = note;
        row(tools, [
          command('home-feed', 'Лента серий', showView('recent', 'home-feed')),
          command('home-folders', 'Папки', function () { openFolders(); }),
          command('home-settings', 'Настроить', showView('settings', 'home-settings'))
        ]);
        settings.order.forEach(function (key) {
          if (settings.hidden.indexOf(key) >= 0 || !lists[key].length) return;
          var line = node('div', 'home-section');
          line.appendChild(node('h2', '', ui.labels[key]));
          var cards = node('div', 'home-row');
          line.appendChild(cards);
          screen.appendChild(line);
          var extra = lists[key].length > 4;
          var preview = lists[key].slice(0, extra ? 3 : 4);
          if (extra && restoreFocus) {
            var keeping = lists[key].find(function (entry) { return 'home-' + key + '-' + entry.key === restoreFocus; });
            if (keeping && preview.indexOf(keeping) < 0) preview[2] = keeping;
          }
          var items = preview.map(function (item) { return tile(item, key); });
          if (extra) items.push(command('all-' + key, 'Все · ' + lists[key].length + '   ›', showView(key, 'all-' + key)));
          row(cards, items);
        });
        if (data.rows.length === 1) emptyRow('Закрепите сериал долгим OK на карточке или выберите разделы главной.', true);
      } else {
        var buttons = [backButton()];
        el('section-title').textContent = feedView ? 'Лента серий' : ui.labels[data.view];
        el('section-summary').textContent = feedView ? note : String(lists[data.view].length);
        if (feedView) {
          ['recent', 'soon'].forEach(function (name) {
            buttons.push(command('feed-' + name, ui.labels[name] + ' · ' + lists[name].length, function () {
              data.view = name;
              data.page = 0;
              renderHome('feed-' + name);
            }, data.view === name));
          });
          if (data.view === 'recent') buttons.push(command('feed-filter', 'Непросмотренные', function () {
            data.unwatched = !data.unwatched;
            data.page = 0;
            renderHome('feed-filter');
          }, !!data.unwatched));
          buttons.push(command('feed-refresh', data.loading ? 'Обновляем…' : 'Обновить', function () {
            if (!data.loading) { refreshHome(data, true); renderHome('feed-refresh'); }
          }));
        }
        row(tools, buttons);
        if (restoreFocus) lists[data.view].some(function (item, i) {
          if ('home-' + data.view + '-' + item.key !== restoreFocus) return false;
          data.page = Math.floor(i / 12);
          return true;
        });
        paged(lists[data.view], 4, 12, function (item) { return tile(item, data.view); });
        if (!lists[data.view].length) emptyRow(data.view === 'soon' ? 'Подтверждённых анонсов пока нет.' :
          data.view === 'recent' ? 'За последние 30 дней подходящих выпусков нет.' : 'Здесь пока пусто.');
      }
    }
    if (data.view === 'settings') configure();
    else if (data.view === 'folders') folderList();
    else if (data.view === 'folder') folderContents();
    else browse();
    if (previous && !restoreFocus && document.body.contains(previous) && previous !== document.body) return;
    focusKey(restoreFocus, selected || data.rows[0][0]);
  }

  function init() {
    var version = String(config.version || '');
    if (!version) {
      try { if (window.tizen && window.tizen.application) version = window.tizen.application.getCurrentApplication().appInfo.version; } catch (ignored) { /* Browser preview gets its version from the local config. */ }
    }
    appVersion = version;
    if (version) {
      el('login-version').textContent = 'v' + version;
      el('login-version').hidden = false;
    }
    if (!window.SoapAppearance || !window.SoapFolders || !window.SoapHome || !window.SoapChannels || !window.SoapChannelView || !window.SoapRewatch || !window.SoapPlayback || !window.SoapDiagnostics || !window.SoapNetwork || !window.SoapHoliday || !window.SoapHolidayCatalog || !window.SoapApi || !window.SoapPlayer || !window.SoapKeyboard || !window.SoapCatalog || !window.SoapStore) {
      el('login-view').hidden = false;
      el('login-error').textContent = 'Приложение загружено не полностью. Переустановите пакет.';
      return;
    }
    var token = storageGet(TOKEN_KEY) || '';
    var savedMySort = storageGet(MY_SORT_KEY);
    var savedMoviesSort = storageGet(MOVIES_SORT_KEY);
    var savedAllSort = storageGet(ALL_SORT_KEY);
    mySort = Object.prototype.hasOwnProperty.call(SORT_LABELS, savedMySort) ? savedMySort : 'unwatched';
    moviesSort = SORT_MODES.indexOf(savedMoviesSort) !== -1 ? savedMoviesSort : 'year';
    allSort = SHOW_SORT_MODES.indexOf(savedAllSort) !== -1 ? savedAllSort : 'title';
    api = new window.SoapApi({ baseUrl: config.apiBase, siteBaseUrl: config.siteBase, token: token });
    diagnostics = new window.SoapDiagnostics({
      api: api, mock: config.mock, pref: pref, putPref: putPref, el: el, node: node, clear: clear, button: button, focus: focus, confirm: confirm
    });
    window.addEventListener('offline', function () { diagnostics.connection(false); });
    window.addEventListener('online', function () { diagnostics.connection(null); });
    player = new window.SoapPlayer({
      onStart: function () {
        el('app-shell').hidden = true;
        document.body.classList.add('playing');
        document.documentElement.classList.add('playing');
      },
      onProgress: saveProgress,
      onStop: function (message, reason, snapshot) {
        if (playbackUI.stopped(message, reason, snapshot)) return;
        saveProgress(snapshot, true);
        if (playbackUI.blockNext(reason)) reason = 'sleep';
        currentMedia = null;
        var completed = playingEpisode;
        if (reason === 'ended' && completed) completed.detail.afterCompleted = true;
        playingEpisode = null;
        document.body.classList.remove('playing');
        document.documentElement.classList.remove('playing');
        el('app-shell').hidden = false;
        if (channelsStopped(message, reason)) return;
        if (holidayRun) {
          el('holiday-next').hidden = true;
          if (!document.hidden && (reason === 'ended' || reason === 'skip') && holidayRun.index < holidayRun.entries.length) {
            advanceHoliday();
            return;
          }
          holidayRun = null;
        }
        if (state.detail && state.detail.kind === 'show' && state.detail.episodes) renderEpisodes(lastEpisodeFocus);
        else if (state.detail && state.detail.kind === 'movie') renderMovie(lastEpisodeFocus);
        focusKey(lastEpisodeFocus);
        toast(message);
        if (!(reason === 'ended' && playNextEpisode(completed))) playbackUI.reset();
      },
      onNotice: toast
    });
    playbackUI = createPlayback();
    el('login-form').addEventListener('submit', login);
    el('nav-home').addEventListener('click', function () { homeRoot(); openLibrary('home'); });
    el('nav-channels').addEventListener('click', function () { openLibrary('channels'); });
    el('folders').addEventListener('click', function () { openFolders(el('folders')); });
    el('cycles-new').addEventListener('click', function () { openCycles(true); });
    el('cycles-list').addEventListener('click', function () { openCycles(false); });
    el('nav-my').addEventListener('click', function () { openLibrary('my'); });
    el('nav-all').addEventListener('click', function () { openLibrary('all'); });
    el('nav-holiday').addEventListener('click', function () { openLibrary('holiday'); });
    el('nav-movies').addEventListener('click', function () { openLibrary('movies'); });
    el('detail-actions').addEventListener('focusin', function () { showMoreHint(); });
    ['season', 'show'].forEach(function (scope) {
      el('mark-' + scope).addEventListener('click', function () { markWatched(scope); });
      el('random-' + scope).addEventListener('click', function () { randomEpisode(scope); });
      el('restart-' + scope).addEventListener('click', function () { restartEpisodes(scope); });
    });
    ['my', 'all', 'movies'].forEach(function (tab) { el('sort-' + tab).addEventListener('click', openSort); });
    el('catalog-filter').addEventListener('click', openFilters);
    el('movie-collections').addEventListener('click', function () { openCollections(); });
    el('catalog-reset').addEventListener('click', resetCatalog);
    el('nav-settings').addEventListener('click', function () { openLibrary('settings'); });
    el('movies-filter').addEventListener('click', function () {
      moviesFilter = !moviesFilter;
      storageSet('soap4samsung.movies-filter', moviesFilter ? 'favorites' : 'all');
      state.movies.page = 0;
      updateSearchButton();
      if (state.movies.shows) renderShows(null, true);
      focus(el('movies-filter'));
    });
    keyboard = new window.SoapKeyboard({
      suggest: function (draft) {
        var data = state[state.tab];
        if (!draft.trim() || !data || !data.shows) return [];
        return window.SoapCatalog.suggestions(filterShows(data, data.filters), draft);
      },
      onApply: function (query) {
        state[state.tab].query = query.trim();
        state[state.tab].page = 0;
        updateSearchButton();
        if (state[state.tab].shows) renderShows(null, true);
      }
    });
    el('search').addEventListener('click', function () {
      if (!state.detail && !playPending && !player.active && !keyboard.enterDown) keyboard.open(state[state.tab].query, el('search'), false);
    });
    document.addEventListener('keydown', keydown);
    document.addEventListener('keyup', function (event) {
      keyboard.handleKeyUp(event);
      player.handleKeyUp(event.keyCode || event.which);
      var code = event.keyCode || event.which;
      playbackUI.up(code);
      if (code === 415 || code === 10252) mediaPlayDown = false;
      if (code === 40) holidayDown = false;
      if (code === 13 && okHold) {
        event.preventDefault();
        var hold = okHold;
        cancelOK();
        if (!hold.opened && document.activeElement === hold.item) hold.item.click();
        flushLibrary();
      }
      if (code === 13 || code === 32) sortEnterDown = false;
      if (code === 27 || code === 10009) {
        var shortBack = backTimer !== null && !backHandled;
        cancelBack();
        if (shortBack) back();
      }
    });
    document.addEventListener('click', function (event) {
      // Replacing a menu during click detaches the old option before bubbling.
      if (sortTrigger && event.target !== sortTrigger && document.body.contains(event.target) &&
          !el('search-keyboard').contains(event.target) && !el('sort-menu').contains(event.target)) closeSort(false);
      flushLibrary();
    });
    document.addEventListener('focusin', function (event) {
      appearance.highlight(event.target);
      if (inCatalog() && event.target.classList.contains('show-card')) state[state.tab].lastCard = event.target.getAttribute('data-focus');
      if (confirmAction && event.target !== confirmAction.item) cancelConfirmation();
      if (okHold && !okHold.opened && event.target !== okHold.item) cancelOK();
    });
    window.addEventListener('blur', function () { mediaPlayDown = false; cancelBack(); playbackUI.blur(); holidayDown = false; cancelOK(); cancelConfirmation(); player.resetHold(); keyboard.handleBlur(); sortEnterDown = false; backDown = false; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { cancelBack(); playbackUI.reset(); holidayDown = false; holidayRun = null; el('holiday-next').hidden = true; diagnostics.cancel(); cancelOK(); cancelConfirmation(); closeMore(false); keyboard.close(false); closeSort(false); player.resetHold(); }
      // Returning to the series list avoids an AVPlay session left in an invalid state after Home.
      if (document.hidden && (player.active || playPending)) {
        playbackGeneration++;
        playPending = false;
        el('busy-overlay').hidden = true;
        player.stop(true);
      }
      if (document.hidden) resetChannels();
    });
    window.addEventListener('pagehide', function () {
      holidayRun = null;
      diagnostics.cancel();
      saveProgress(player.snapshot(), true);
      cancelBack();
      playbackUI.reset();
      resetChannels();
      playbackGeneration++;
      playPending = false;
      playingEpisode = null;
      player.stop(false);
      currentMedia = null;
    });
    el('player-view').addEventListener('click', function () { player.setPaused(!player.paused); });
    try {
      if (window.tizen && window.tizen.tvinputdevice) {
        ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'Info'].forEach(function (key) {
          try { window.tizen.tvinputdevice.registerKey(key); } catch (ignored) { /* Some remotes do not expose all keys. */ }
        });
      }
    } catch (ignored) { /* Browser preview uses ordinary keyboard events. */ }
    if (token) startSession(); else showLogin();
  }

  init();
}());

/**
 * AnimeSoul 2.0 — Основной SPA-контроллер
 * - Глобальный каталог аниме (TV, MOVIE, OVA, SPECIAL, ONA, классика, новинки, малоизвестные)
 * - Полный постраничный состав персонажей любого аниме (MAIN, SUPPORTING, BACKGROUND)
 * - Реальная интеграция с серверным AnimeSoul AI (/api/profiles, очередь, 5 статусов, 15 разделов)
 * - Генератор RP с выбором персонажа, сюжетного периода, строгости канона и формата промпта
 * - Никакой имитации ИИ при отсутствии подключённого сервера
 */

(() => {
  'use strict';

  const CatalogRu = window.AnimeSoulCatalogRu;
  const CharactersData = window.AnimeSoulCharacters;
  const Localization = window.AnimeSoulLocalization;
  const AniList = window.AniListService;
  const Backend = window.AnimeSoulBackend;
  const RPStudio = window.AnimeSoulRPStudio;

  const FAVORITES_KEY = 'animesoul_favorites_v1';
  let pollTimerId = null;

  // ===========================================================================
  // Состояние приложения
  // ===========================================================================
  const state = {
    route: 'home', // home | anime | anime-detail | characters | character-detail | rp | ai | favorites
    favorites: loadFavorites(),
    homeSearchQuery: '',
    randomCharId: 'mikasa-ackerman',

    // Готовые ИИ-профили, загруженные из БД сервера (anilistCharacterId -> profileObj)
    aiProfilesById: new Map(),

    // Глобальный каталог аниме
    animeMode: 'popular', // popular | cult | classic | recent | rp
    animeSearch: '',
    animeGenre: '',
    animeFormat: '', // '' | TV | MOVIE | OVA | SPECIAL | ONA
    animeEra: '', // '' | new | mid | classic
    animePage: 1,
    animeHasNextPage: false,
    animeLoading: false,
    animeItems: [],
    animePosterMap: new Map(),

    // Страница отдельного аниме + полный постраничный состав персонажей
    activeAnimeId: 16498,
    activeAnimeDetail: null,
    activeAnimeLoading: false,
    animeChars: [],
    animeCharsPage: 1,
    animeCharsHasNext: false,
    animeCharsTotal: 0,
    animeCharsLoading: false,
    animeCharRoleFilter: 'all', // all | MAIN | SUPPORTING | BACKGROUND
    animeCharSearch: '',

    // Каталог персонажей
    charSearch: '',
    charAnimeFilter: 'all',
    charSort: 'popular',
    anilistCharResults: [],
    anilistCharLoading: false,
    anilistCharQueryUsed: '',

    // Страница персонажа (поддерживает и демо-профили, и ИИ-профили из БД)
    activeCharId: 'mikasa-ackerman', // строковый id для демо или "ai:<anilistId>"
    activeAnilistChar: null, // метаданные персонажа из AniList при открытии любого персонажа
    activeAiResponse: null, // ответ /api/profiles/{id} (status, profile, error_message, ...)
    activePeriodId: 'early',
    activeProfileTab: 'first', // ключ раздела | all | rp
    activeCanonFilter: 'all', // all | canon | inference | unknown
    onlyActivePeriodTraits: true,

    // Генератор RP
    rpCharKey: 'mikasa-ackerman',
    rpPeriodId: 'early',
    rpStrictness: 'balanced', // max | balanced | extended
    rpFormat: 'universal', // universal | compact | developer
    rpSections: {
      psychology: true,
      behavior: true,
      speech: true,
      emotions: true,
      relationships: true,
      habits: false,
      canonRules: true,
    },

    // Сравнение персонажей в разделе AnimeSoul AI
    compareLeftId: 'mikasa-ackerman',
    compareRightId: 'levi-ackerman',

    // Настройки ИИ (AnimeSoul 3.0 — ключи НЕ хранятся в state/localStorage, только в зашифрованной БД сервера)
    aiSettingsData: {
      connected: false,
      catalog: Backend.PROVIDER_CATALOG_FALLBACK,
      saved_providers: [],
      active_provider: null,
      env_fallback_configured: false,
    },
    aiFormProvider: 'gemini',
    aiFormModel: 'gemini-2.5-flash',
    aiFormBaseUrl: '',
    aiTestResult: null,
    aiTesting: false,
    aiSaving: false,
    aiCheckingServer: false,
    aiApiBaseInput: Backend.getConfiguredApiBase(),
    rpAiGenerating: false,
    rpAiGeneratedPrompt: '',
    rpAiProviderInfo: '',
    rpAiError: '',
    openRouterModels: [],
    openRouterLoading: false,

    // AnimeSoul RP Studio — конструктор миров, Cross-Anime, OC и библиотека сценариев
    rpsSubTab: 'builder', // builder | world | oc | prompt | library
    rpsScenario: RPStudio.createEmptyScenario(),
    rpsChatInput: '',
    rpsChatLoading: false,
    rpsChatError: '',
    rpsGeneratingPrompt: false,
    rpsPromptError: '',
    rpsAnimeSearchQuery: '',
    rpsAnimeSearchResults: [],
    rpsAnimeSearchLoading: false,
    rpsCharSearchQuery: '',
    rpsCharSearchResults: [],
    rpsCharSearchLoading: false,
    rpsRelFrom: '',
    rpsRelTo: '',
    rpsRelType: '',
    rpsRelDesc: '',
    rpsOCs: [],
    rpsEditingOC: RPStudio.createEmptyOC(false),
    rpsScenarios: [],
  };

  // ===========================================================================
  // Утилиты
  // ===========================================================================
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtmlTags(str) {
    if (!str) return '';
    return String(str).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  }

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(state.favorites));
    } catch (_) {
      // Игнорируем ограничения хранилища
    }
    updateFavCountBadge();
  }

  function isFavorite(charKey) {
    return state.favorites.includes(String(charKey));
  }

  function toggleFavorite(charKey, charNameRu) {
    const key = String(charKey);
    if (isFavorite(key)) {
      state.favorites = state.favorites.filter((id) => id !== key);
      showToast(`Удалено из избранного: ${charNameRu}`);
    } else {
      state.favorites.push(key);
      showToast(`Добавлено в избранное: ${charNameRu}`);
    }
    saveFavorites();
    render();
  }

  function updateFavCountBadge() {
    const badge = document.getElementById('headerFavCount');
    if (badge) badge.textContent = String(state.favorites.length);
  }

  function showToast(message) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2800);
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast('Профиль для Roleplay скопирован в буфер обмена'))
        .catch(() => fallbackCopyText(text));
    } else {
      fallbackCopyText(text);
    }
  }

  function fallbackCopyText(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    try {
      document.execCommand('copy');
      showToast('Профиль для Roleplay скопирован в буфер обмена');
    } catch (_) {
      showToast('Не удалось скопировать автоматически — выделите текст вручную');
    }
    document.body.removeChild(area);
  }

  function clearPolling() {
    if (pollTimerId) {
      clearTimeout(pollTimerId);
      pollTimerId = null;
    }
  }

  function getInitials(name) {
    const clean = (name || 'AS').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  function renderPlaceholderHtml(title, caption = 'Изображение из каталога AniList') {
    return `
      <div class="poster-placeholder" role="img" aria-label="${escapeHtml(title)}">
        <div class="poster-placeholder-monogram">${escapeHtml(getInitials(title))}</div>
        <div class="poster-placeholder-caption">${escapeHtml(caption)}</div>
      </div>
    `;
  }

  function renderSmartImage(url, alt, isLarge = false) {
    if (!url) {
      return renderPlaceholderHtml(alt, isLarge ? 'Портрет из базы AniList' : 'Заглушка каталога');
    }
    return `
      <img
        class="card-poster-img"
        src="${escapeHtml(url)}"
        alt="${escapeHtml(alt)}"
        loading="${isLarge ? 'eager' : 'lazy'}"
        decoding="async"
        data-fallback-title="${escapeHtml(alt)}"
      />
    `;
  }

  function bindImageFallbacks(rootEl) {
    rootEl.querySelectorAll('img[data-fallback-title]').forEach((img) => {
      img.addEventListener('error', () => {
        const title = img.getAttribute('data-fallback-title') || 'AnimeSoul';
        if (img.parentElement) {
          img.parentElement.innerHTML = renderPlaceholderHtml(title, 'Изображение недоступно');
        }
      });
    });
  }

  function translateRoleRu(role) {
    if (role === 'MAIN') return 'Главный персонаж';
    if (role === 'SUPPORTING') return 'Второстепенный';
    if (role === 'BACKGROUND') return 'Эпизодический';
    return 'Персонаж';
  }

  function translateFormatRu(fmt) {
    const map = {
      TV: 'TV-сериал',
      TV_SHORT: 'Короткий TV',
      MOVIE: 'Полнометражный',
      OVA: 'OVA',
      ONA: 'ONA',
      SPECIAL: 'Спешл',
      MUSIC: 'Музыкальный',
    };
    return map[fmt] || fmt || '';
  }

  function matchesPeriodScope(item, periodId) {
    if (!item || !item.periodScope || item.periodScope === 'all') return true;
    if (Array.isArray(item.periodScope)) return item.periodScope.includes(periodId);
    return item.periodScope === periodId;
  }

  function formatPeriodScopeLabel(scope, periods = []) {
    if (!scope || scope === 'all') return 'Сквозная черта (все периоды)';
    const lookup = (id) => {
      const p = periods.find((x) => x.id === id);
      if (p) return p.shortLabel || p.label;
      const fallback = CharactersData.PERIOD_SCOPE_LABELS || {};
      return fallback[id] ? fallback[id].replace('Период: ', '') : id;
    };
    if (Array.isArray(scope)) return scope.map(lookup).join(' · ');
    return `Период: ${lookup(scope)}`;
  }

  function getAllReadyProfiles() {
    const list = [...CharactersData.DEMO_CHARACTERS];
    state.aiProfilesById.forEach((p, cid) => {
      list.push({ ...p, id: `ai:${cid}`, isAiGenerated: true });
    });
    return list;
  }

  function getProfileByKey(key) {
    if (String(key).startsWith('ai:')) {
      const cid = Number(String(key).slice(3));
      const found = state.aiProfilesById.get(cid);
      if (found) return { ...found, id: `ai:${cid}`, isAiGenerated: true };
    }
    return (
      CharactersData.DEMO_CHARACTERS.find((c) => c.id === key) ||
      CharactersData.DEMO_CHARACTERS[0]
    );
  }

  function getSectionMetaForProfile(profile) {
    if (profile && (profile.schemaVersion === '2.0' || profile.isAiGenerated)) {
      return Backend.AI_SECTION_META;
    }
    return CharactersData.SECTION_META;
  }

  function findDemoCharByAniListName(fullName, nativeName) {
    const lower = (fullName || '').toLowerCase();
    return CharactersData.DEMO_CHARACTERS.find((c) =>
      c.anilistMatchNames.some(
        (alias) => alias.toLowerCase() === lower || (nativeName && alias === nativeName)
      )
    );
  }

  // ===========================================================================
  // Загрузка данных (AniList + Backend)
  // ===========================================================================
  async function hydrateCuratedPosters() {
    const ids = CatalogRu.CURATED_ANIME_RU.map((a) => a.anilistId);
    const mediaList = await AniList.fetchAnimeByIds(ids);
    if (mediaList && mediaList.length) {
      mediaList.forEach((m) => {
        state.animePosterMap.set(m.id, {
          medium: m.coverImage ? m.coverImage.medium : null,
          large: m.coverImage ? m.coverImage.large : null,
          extraLarge: m.coverImage ? m.coverImage.extraLarge : null,
          score: m.averageScore,
          episodes: m.episodes,
          year: m.seasonYear,
          format: m.format,
          description: m.description,
        });
      });
      if (state.route === 'home' || state.route === 'anime') render();
    }
  }

  async function hydrateDemoCharacterPortraits() {
    const nodes = await AniList.fetchCharactersForAnime(16498);
    if (!nodes || !nodes.length) return;

    CharactersData.DEMO_CHARACTERS.forEach((char) => {
      const match = nodes.find((n) => {
        const full = (n.name && n.name.full ? n.name.full : '').toLowerCase();
        const native = n.name && n.name.native ? n.name.native : '';
        return char.anilistMatchNames.some(
          (alias) => full === alias.toLowerCase() || native === alias
        );
      });
      if (match && match.image) {
        const hd = AniList.getHdPortrait(match.image);
        char.imageMedium = hd || match.image.medium || null;
        char.imageLarge = hd || match.image.medium || null;
        char.anilistCharacterId = match.id;
      }
    });

    if (
      state.route === 'home' ||
      state.route === 'characters' ||
      state.route === 'character-detail' ||
      state.route === 'favorites'
    ) {
      render();
    }
  }

  async function hydrateAiSettings() {
    const settingsData = await Backend.getAiSettings();
    state.aiSettingsData = settingsData;
    if (settingsData.active_provider) {
      state.aiFormProvider = settingsData.active_provider.provider_id;
      state.aiFormModel = settingsData.active_provider.active_model;
      state.aiFormBaseUrl = settingsData.active_provider.base_url || '';
    }
  }

  async function hydrateRPStudioLibraries() {
    state.rpsOCs = await RPStudio.loadOCs();
    state.rpsScenarios = await RPStudio.loadScenarios();
  }

  async function hydrateBackendState() {
    const health = await Backend.checkHealth();
    await hydrateAiSettings();
    await hydrateRPStudioLibraries();
    if (health.connected) {
      const readyList = await Backend.listReadyProfiles();
      readyList.forEach((rec) => {
        if (rec.status === 'ready' && rec.profile) {
          state.aiProfilesById.set(rec.anilist_character_id, rec.profile);
        }
      });
      render();
    }
  }

  function normalizeAniListMedia(media) {
    const local = CatalogRu.CURATED_BY_ID.get(media.id);
    const locInfo = Localization.localizeAnime(media);
    const hdPoster = AniList.getHdPoster(media.coverImage);
    return {
      anilistId: media.id,
      malId: media.idMal || null,
      titleRu: local ? local.titleRu : locInfo.titleRu,
      titleEn: media.title.english || media.title.romaji || '',
      titleNative: media.title.native || '',
      romaji: media.title.romaji || '',
      localizationMethod: local ? 'official' : locInfo.method,
      year: media.seasonYear || (local ? local.year : null),
      episodes: media.episodes || (local ? local.episodes : null),
      format: media.format || 'TV',
      score: media.averageScore || (local ? local.score : null),
      genres: media.genres || (local ? local.genres : []),
      summaryRu: local ? local.summaryRu : locInfo.summaryRu,
      descriptionOriginal: stripHtmlTags(media.description || ''),
      imageMedium: hdPoster || null,
      imageLarge: hdPoster || null,
      hasRpProfiles: local ? local.hasRpProfiles : false,
    };
  }

  function getCuratedFallbackList(mode) {
    let list = CatalogRu.CURATED_ANIME_RU.map((item) => {
      const remote = state.animePosterMap.get(item.anilistId);
      return {
        ...item,
        format: remote && remote.format ? remote.format : 'TV',
        imageMedium: remote ? remote.extraLarge || remote.large || remote.medium : null,
        imageLarge: remote ? remote.extraLarge || remote.large || remote.medium : null,
      };
    });

    if (mode === 'cult') list = list.filter((a) => a.popularityTier === 'cult');
    else if (mode === 'classic') list = list.filter((a) => (a.year || 2020) <= 2006);
    else if (mode === 'recent') list = list.filter((a) => (a.year || 2000) >= 2018);
    else if (mode === 'rp') list = list.filter((a) => a.hasRpProfiles);

    if (state.animeGenre) list = list.filter((a) => a.genres.includes(state.animeGenre));
    if (state.animeSearch.trim()) {
      const q = state.animeSearch.trim().toLowerCase();
      list = list.filter(
        (a) =>
          a.titleRu.toLowerCase().includes(q) ||
          a.titleEn.toLowerCase().includes(q) ||
          a.titleNative.toLowerCase().includes(q) ||
          (a.romaji && a.romaji.toLowerCase().includes(q))
      );
    }
    return list;
  }

  async function loadAnimeCatalog(reset = true) {
    if (reset) {
      state.animePage = 1;
      state.animeItems = [];
    }

    if (state.animeMode === 'rp') {
      state.animeItems = getCuratedFallbackList('rp');
      state.animeHasNextPage = false;
      state.animeLoading = false;
      render();
      return;
    }

    state.animeLoading = true;
    render();

    const translatedSearch = await Localization.resolveSearchViaShikimori(state.animeSearch, 'anime');
    const params = {
      page: state.animePage,
      perPage: 12,
      search: translatedSearch || '',
      genre: state.animeGenre || '',
      format: state.animeFormat || '',
      sort: 'POPULARITY_DESC',
    };

    if (state.animeEra === 'new') params.yearFrom = 2018;
    else if (state.animeEra === 'mid') {
      params.yearFrom = 2005;
      params.yearTo = 2017;
    } else if (state.animeEra === 'classic') {
      params.yearTo = 2004;
    }

    if (state.animeMode === 'cult' && !translatedSearch) {
      params.sort = 'SCORE_DESC';
      params.popularityLesser = 85000;
      params.averageScoreGreater = 72;
    } else if (state.animeMode === 'classic' && !translatedSearch) {
      params.sort = 'SCORE_DESC';
      params.yearTo = 2005;
    } else if (state.animeMode === 'recent' && !translatedSearch) {
      params.sort = 'START_DATE_DESC';
      params.yearFrom = 2022;
    }

    const pageData = await AniList.fetchAnimeList(params);
    if (pageData && Array.isArray(pageData.media)) {
      const normalized = pageData.media.map(normalizeAniListMedia);
      state.animeItems = reset ? normalized : [...state.animeItems, ...normalized];
      state.animeHasNextPage = Boolean(pageData.pageInfo && pageData.pageInfo.hasNextPage);
      // Мгновенная пакетная загрузка реальных русских названий из базы Shikimori (по idMal)
      Localization.hydrateAnimeFromShikimori(normalized).then((updatedShiki) => {
        if (updatedShiki && state.route === 'anime') {
          state.animeItems = state.animeItems.map((a) => {
            const loc = Localization.localizeAnime({
              id: a.anilistId,
              titleEn: a.titleEn,
              titleRomaji: a.romaji,
              titleNative: a.titleNative,
              format: a.format,
              year: a.year,
              episodes: a.episodes,
              genres: a.genres,
            });
            return { ...a, titleRu: loc.titleRu, summaryRu: loc.summaryRu };
          });
          render();
        }
      });

      // Фоновая серверная верификация локализации новых тайтлов (если подключён backend)
      Localization.hydrateFromBackend(
        normalized.map((a) => ({
          id: String(a.anilistId),
          entity_type: 'anime',
          name: a.titleEn || a.romaji,
          romaji: a.romaji,
          native: a.titleNative,
          description: a.descriptionOriginal || '',
        }))
      ).then((updated) => {
        if (updated && state.route === 'anime') {
          state.animeItems = state.animeItems.map((a) => {
            const loc = Localization.localizeAnime({
              id: a.anilistId,
              titleEn: a.titleEn,
              titleRomaji: a.romaji,
              titleNative: a.titleNative,
              format: a.format,
              year: a.year,
              episodes: a.episodes,
              genres: a.genres,
            });
            return { ...a, titleRu: loc.titleRu, summaryRu: loc.summaryRu };
          });
          render();
        }
      });
    } else {
      state.animeItems = getCuratedFallbackList(state.animeMode);
      state.animeHasNextPage = false;
      showToast('AniList временно недоступен — показан локальный каталог');
    }

    state.animeLoading = false;
    render();
  }

  async function loadAnimeCharactersPage(animeId, reset = true) {
    if (reset) {
      state.animeCharsPage = 1;
      state.animeChars = [];
      state.animeCharsHasNext = false;
      state.animeCharsTotal = 0;
    }
    state.animeCharsLoading = true;
    render();

    const pageData = await AniList.fetchAnimeCharactersPage(animeId, state.animeCharsPage, 25);
    if (pageData && Array.isArray(pageData.edges)) {
      const mapped = pageData.edges.map((e) => {
        const loc = Localization.localizeCharacter(e.node);
        const hdImg = AniList.getHdPortrait(e.node.image);
        return {
          role: e.role || 'SUPPORTING',
          id: e.node.id,
          nameRu: loc.nameRu,
          localizationMethod: loc.method,
          nameFull: e.node.name.full,
          nameNative: e.node.name.native || '',
          imageMedium: hdImg || null,
          imageLarge: hdImg || null,
          favourites: e.node.favourites || 0,
        };
      });
      state.animeChars = reset ? mapped : [...state.animeChars, ...mapped];
      state.animeCharsHasNext = Boolean(pageData.pageInfo && pageData.pageInfo.hasNextPage);
      state.animeCharsTotal = (pageData.pageInfo && pageData.pageInfo.total) || state.animeChars.length;

      Localization.hydrateFromBackend(
        mapped
          .filter((c) => c.localizationMethod !== 'official')
          .map((c) => ({ id: String(c.id), entity_type: 'character', name: c.nameFull, native: c.nameNative }))
      ).then((updated) => {
        if (updated && state.route === 'anime-detail') {
          state.animeChars = state.animeChars.map((c) => ({
            ...c,
            nameRu: Localization.localizeCharacter({ id: c.id, nameFull: c.nameFull, nameNative: c.nameNative }).nameRu,
          }));
          render();
        }
      });
    } else if (Number(animeId) === 16498 && reset) {
      state.animeChars = AniList.AOT_FALLBACK_ROSTER.map((c) => {
        const loc = Localization.localizeCharacter(c);
        return {
          ...c,
          nameRu: loc.nameRu,
          localizationMethod: loc.method,
          imageMedium: null,
          imageLarge: null,
        };
      });
      state.animeCharsHasNext = false;
      state.animeCharsTotal = state.animeChars.length;
    }

    state.animeCharsLoading = false;
    render();
  }

  async function openAnimeDetail(anilistId) {
    clearPolling();
    state.route = 'anime-detail';
    state.activeAnimeId = Number(anilistId);
    state.activeAnimeLoading = true;
    state.activeAnimeDetail = null;
    state.animeCharRoleFilter = 'all';
    state.animeCharSearch = '';
    updateNavActive();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const remote = await AniList.fetchAnimeDetails(anilistId);
    const local = CatalogRu.CURATED_BY_ID.get(Number(anilistId));

    if (remote) {
      state.activeAnimeDetail = {
        ...normalizeAniListMedia(remote),
        studios:
          remote.studios && remote.studios.nodes ? remote.studios.nodes.map((s) => s.name) : [],
      };
    } else if (local) {
      const cachedPoster = state.animePosterMap.get(local.anilistId);
      state.activeAnimeDetail = {
        ...local,
        format: 'TV',
        imageMedium: cachedPoster ? cachedPoster.medium : null,
        imageLarge: cachedPoster ? cachedPoster.extraLarge || cachedPoster.large : null,
        studios: [],
      };
    } else {
      state.activeAnimeDetail = null;
    }

    state.activeAnimeLoading = false;
    render();
    if (state.activeAnimeDetail) {
      const a = state.activeAnimeDetail;
      if (a.malId) {
        Localization.hydrateAnimeDetailFromShikimori(a.anilistId, a.malId).then((updatedShiki) => {
          if (updatedShiki && state.route === 'anime-detail' && state.activeAnimeDetail && state.activeAnimeDetail.anilistId === a.anilistId) {
            const loc = Localization.localizeAnime(state.activeAnimeDetail);
            state.activeAnimeDetail.titleRu = loc.titleRu;
            state.activeAnimeDetail.summaryRu = loc.summaryRu;
            render();
          }
        });
        Localization.hydrateAnimeRolesFromShikimori(a.malId).then((updatedRoles) => {
          if (updatedRoles && state.route === 'anime-detail' && state.animeChars.length) {
            state.animeChars = state.animeChars.map((c) => ({
              ...c,
              nameRu: Localization.localizeCharacter({ id: c.id, nameFull: c.nameFull, nameNative: c.nameNative }).nameRu,
            }));
            render();
          }
        });
      }
      Localization.hydrateFromBackend([
        {
          id: String(a.anilistId),
          entity_type: 'anime',
          name: a.titleEn || a.romaji,
          romaji: a.romaji,
          native: a.titleNative,
          description: a.descriptionOriginal || '',
        },
      ]).then((updated) => {
        if (updated && state.route === 'anime-detail' && state.activeAnimeDetail && state.activeAnimeDetail.anilistId === a.anilistId) {
          const loc = Localization.localizeAnime(state.activeAnimeDetail);
          state.activeAnimeDetail.titleRu = loc.titleRu;
          state.activeAnimeDetail.summaryRu = loc.summaryRu;
          render();
        }
      });
    }
    loadAnimeCharactersPage(anilistId, true);
  }

  async function openAnyAniListCharacter(charMeta) {
    clearPolling();
    state.route = 'character-detail';
    state.activeCharId = `ai:${charMeta.id}`;
    state.activeAnilistChar = charMeta;
    state.activeAiResponse = null;
    state.activeCanonFilter = 'all';
    state.onlyActivePeriodTraits = true;
    state.activeProfileTab = 'first';
    updateNavActive();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Если у персонажа нет портрета в AniList — пробуем альтернативный источник Jikan (MyAnimeList)
    if (!charMeta.imageLarge && charMeta.nameFull) {
      AniList.fetchFallbackCharacterImage(charMeta.nameFull).then((altUrl) => {
        if (altUrl && state.activeAnilistChar && state.activeAnilistChar.id === charMeta.id) {
          state.activeAnilistChar.imageLarge = altUrl;
          render();
        }
      });
    }

    const health = Backend.getHealthSnapshot();
    if (!health.connected) {
      state.activeAiResponse = {
        anilist_character_id: Number(charMeta.id),
        status: 'pending',
        status_label_ru: 'Ожидает подключения сервера ИИ',
        error_message:
          'Сервер AnimeSoul 3.0 (FastAPI) не подключён в статическом предпросмотре. Запустите backend локально или на Render и подключите API-ключ в разделе «Настройки ИИ».',
        profile: null,
      };
      render();
      return;
    }

    // 1. Проверяем, существует ли готовый профиль в базе данных (мгновенная загрузка из БД)
    const existing = await Backend.getProfile(charMeta.id);
    if (existing && existing.status === 'ready' && existing.profile) {
      state.aiProfilesById.set(Number(charMeta.id), existing.profile);
      state.activeAiResponse = existing;
      state.activePeriodId =
        existing.profile.periods && existing.profile.periods[0]
          ? existing.profile.periods[0].id
          : 'period_1';
      render();
      return;
    }

    // 2. Если профиль уже в процессе анализа — возобновляем опрос; иначе показываем кнопку запуска ИИ
    state.activeAiResponse = existing || {
      anilist_character_id: Number(charMeta.id),
      status: 'pending',
      status_label_ru: 'Профиль ещё не создан',
      error_message: null,
      profile: null,
    };
    if (existing && existing.status === 'analyzing') {
      scheduleProfilePoll(charMeta.id);
    }
    render();
  }

  async function triggerAiAnalysisForActive(forceRefresh = false) {
    const meta = state.activeAnilistChar;
    if (!meta || !meta.id) return;
    clearPolling();

    const resp = await Backend.requestAnalysis({
      anilistCharacterId: meta.id,
      animeId: meta.animeId || null,
      characterName: meta.nameFull || meta.nameRu || '',
      animeTitle: meta.animeTitleRu || meta.animeTitleEn || '',
      forceRefresh,
    });

    state.activeAiResponse = resp;
    if (resp && resp.status === 'ready' && resp.profile) {
      state.aiProfilesById.set(Number(meta.id), resp.profile);
      state.activePeriodId =
        resp.profile.periods && resp.profile.periods[0] ? resp.profile.periods[0].id : 'period_1';
      showToast('Профиль AnimeSoul AI готов и сохранён в базе данных');
    } else if (resp && (resp.status === 'pending' || resp.status === 'analyzing')) {
      showToast(forceRefresh ? 'Запущено обновление анализа ИИ' : 'Персонаж добавлен в очередь анализа ИИ');
      scheduleProfilePoll(meta.id);
    }
    render();
  }

  function scheduleProfilePoll(anilistCharId) {
    clearPolling();
    pollTimerId = setTimeout(async () => {
      if (state.route !== 'character-detail' || state.activeCharId !== `ai:${anilistCharId}`) {
        return;
      }
      const latest = await Backend.getProfile(anilistCharId);
      if (!latest) return;
      state.activeAiResponse = latest;
      if (latest.status === 'ready' && latest.profile) {
        state.aiProfilesById.set(Number(anilistCharId), latest.profile);
        state.activePeriodId =
          latest.profile.periods && latest.profile.periods[0]
            ? latest.profile.periods[0].id
            : 'period_1';
        showToast('Профиль персонажа готов!');
        render();
      } else if (latest.status === 'pending' || latest.status === 'analyzing') {
        render();
        scheduleProfilePoll(anilistCharId);
      } else {
        render();
      }
    }, 3000);
  }

  async function searchAniListCharactersLive(rawQuery) {
    const q = (rawQuery || '').trim();
    if (!q) {
      state.anilistCharResults = [];
      state.anilistCharQueryUsed = '';
      render();
      return;
    }
    state.anilistCharLoading = true;
    state.anilistCharQueryUsed = q;
    render();

    const translated = await Localization.resolveSearchViaShikimori(q, 'character');
    const pageData = await AniList.searchCharacters({ search: translated, perPage: 16 });
    if (pageData && Array.isArray(pageData.characters)) {
      state.anilistCharResults = pageData.characters;
      Localization.hydrateFromBackend(
        pageData.characters.map((c) => ({
          id: String(c.id),
          entity_type: 'character',
          name: c.name && c.name.full ? c.name.full : '',
          native: c.name && c.name.native ? c.name.native : '',
        }))
      ).then((updated) => {
        if (updated && state.route === 'characters') render();
      });
    } else {
      state.anilistCharResults = [];
      showToast('Не удалось выполнить поиск персонажей в AniList');
    }
    state.anilistCharLoading = false;
    render();
  }

  // ===========================================================================
  // Навигация
  // ===========================================================================
  function navigate(route, params = {}) {
    clearPolling();
    state.route = route;

    if (route === 'anime') {
      if (typeof params.genre === 'string') state.animeGenre = params.genre;
      if (typeof params.search === 'string') state.animeSearch = params.search;
      if (params.mode) state.animeMode = params.mode;
      updateNavActive();
      loadAnimeCatalog(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (route === 'anime-detail' && params.id) {
      openAnimeDetail(params.id);
      return;
    }

    if (route === 'character-detail') {
      if (params.anilistChar) {
        openAnyAniListCharacter(params.anilistChar);
        return;
      }
      state.activeAnilistChar = null;
      state.activeAiResponse = null;
      state.activeCharId = params.id || 'mikasa-ackerman';
      const ch = getProfileByKey(state.activeCharId);
      state.activePeriodId = ch && ch.periods && ch.periods[0] ? ch.periods[0].id : 'early';
      state.activeProfileTab = params.tab || 'first';
      state.activeCanonFilter = 'all';
    }

    if (route === 'ai') {
      updateNavActive();
      state.aiCheckingServer = true;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      (async () => {
        await Backend.checkHealth();
        await hydrateAiSettings();
        state.aiCheckingServer = false;
        if (state.route === 'ai') render();
      })();
      return;
    }

    if (route === 'rp') {
      if (params.charKey) {
        state.rpCharKey = params.charKey;
        const ch = getProfileByKey(params.charKey);
        state.rpPeriodId = params.periodId || (ch && ch.periods && ch.periods[0] ? ch.periods[0].id : 'early');
      }
    }

    updateNavActive();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateNavActive() {
    const activeGroup =
      state.route === 'anime-detail'
        ? 'anime'
        : state.route === 'character-detail'
        ? 'characters'
        : state.route;

    document.querySelectorAll('[data-route]').forEach((el) => {
      const target = el.getAttribute('data-route');
      if (el.classList.contains('nav-btn') || el.classList.contains('bottom-nav-item')) {
        el.classList.toggle('active', target === activeGroup);
      }
    });
  }

  // ===========================================================================
  // Генератор структурированного RP-профиля (для демо И ИИ-профилей)
  // ===========================================================================
  function generateRoleplayPrompt(charKey, periodId, strictness, format, sectionsConfig) {
    const ch = getProfileByKey(charKey);
    const periods = ch.periods || [];
    const period = periods.find((p) => p.id === periodId) || periods[0] || {
      id: 'all',
      label: 'Основной период',
      age: 'Не указан',
      affiliation: 'По канону',
      mindsetSummary: '',
      speechShift: '',
      rpFocus: '',
    };

    const formatHeader = {
      universal: '=== СИСТЕМНАЯ ИНСТРУКЦИЯ ДЛЯ AI ROLEPLAY (ChatGPT / Gemini / DeepSeek) ===',
      compact: '=== КОМПАКТНАЯ КАРТОЧКА ПЕРСОНАЖА (Character.AI / SillyTavern) ===',
      developer: '=== SYSTEM PROMPT (РЕЖИМ РАЗРАБОТЧИКА / API) ===',
    }[format];

    const strictnessLabel = {
      max: 'Максимальная (только канонические факты и выводы высокой уверенности)',
      balanced: 'Сбалансированная (факты и обоснованные психологические выводы)',
      extended: 'Расширенная (включая осторожные гипотезы с пометкой уверенности)',
    }[strictness];

    const lines = [];
    lines.push(formatHeader);
    lines.push(`Персонаж: ${ch.nameRu} (${ch.nameEn}${ch.nameNative ? ` / ${ch.nameNative}` : ''})`);
    lines.push(`Произведение: «${ch.animeTitleRu}»${ch.animeTitleEn ? ` (${ch.animeTitleEn})` : ''}`);
    lines.push(`Источник профиля: ${ch.verificationLabel || 'AnimeSoul'}`);
    lines.push(`Сюжетный период: ${period.label}`);
    lines.push(`Строгость соблюдения канона: ${strictnessLabel}`);
    lines.push(`Возраст в периоде: ${period.age} | Принадлежность: ${period.affiliation}`);
    lines.push('');
    lines.push('1. ЯДРО ЛИЧНОСТИ И КОНТЕКСТ ПЕРИОДА:');
    if (ch.rpGuide && ch.rpGuide.coreIdentity) lines.push(ch.rpGuide.coreIdentity);
    if (period.mindsetSummary) lines.push(`Состояние периода: ${period.mindsetSummary}`);
    if (period.speechShift) lines.push(`Речь в этом периоде: ${period.speechShift}`);

    const formatSectionKeys = (keys) => {
      const out = [];
      keys.forEach((secKey) => {
        const items = (ch.sections && ch.sections[secKey]) || [];
        items
          .filter((it) => matchesPeriodScope(it, period.id))
          .filter((it) => {
            if (strictness === 'max') {
              return it.category === 'canon' || (it.category === 'inference' && it.confidence === 'high');
            }
            if (strictness === 'balanced') {
              return it.category !== 'unknown' && it.confidence !== 'low';
            }
            return true;
          })
          .forEach((it) => {
            const catObj = CharactersData.CANON_CATEGORIES[it.category] || { shortLabel: 'Факт' };
            if (it.category === 'inference') {
              const conf =
                it.confidence && CharactersData.CONFIDENCE_LEVELS[it.confidence]
                  ? CharactersData.CONFIDENCE_LEVELS[it.confidence].label
                  : 'Уверенность: средняя';
              const parts = [`• ${it.label} [${catObj.shortLabel} · ${conf}]: ${it.value}`];
              if (it.observedBehavior) parts.push(`  Наблюдаемое поведение: ${it.observedBehavior}`);
              if (it.inferredInnerState) parts.push(`  Предполагаемые переживания: ${it.inferredInnerState}`);
              if (it.canonBasis) parts.push(`  Основание в каноне: ${it.canonBasis}`);
              out.push(parts.join('\n'));
            } else {
              out.push(`• ${it.label} [${catObj.shortLabel}]: ${it.value}`);
            }
          });
      });
      return out;
    };

    const isV2 = ch.schemaVersion === '2.0' || ch.isAiGenerated;

    if (sectionsConfig.psychology) {
      const items = formatSectionKeys(
        isV2
          ? ['core_traits', 'psychological_portrait', 'inner_conflicts', 'fears_vulnerabilities', 'motivation', 'values_principles']
          : ['personality', 'psychology']
      );
      if (items.length) {
        lines.push('', '2. ХАРАКТЕР И ПСИХОЛОГИЯ:', ...items);
      }
    }

    if (sectionsConfig.behavior) {
      const items = formatSectionKeys(isV2 ? ['conflict_behavior', 'everyday_behavior'] : ['behavior']);
      if (items.length) {
        lines.push('', '3. ПОВЕДЕНИЕ В СИТУАЦИЯХ:', ...items);
      }
    }

    if (sectionsConfig.speech) {
      const items = formatSectionKeys(isV2 ? ['speech_vocabulary'] : ['speech']);
      if (items.length) {
        lines.push('', '4. МАНЕРА РЕЧИ И СЛОВАРНЫЙ ЗАПАС:', ...items);
      }
    }

    if (sectionsConfig.emotions) {
      const items = formatSectionKeys(isV2 ? ['emotional_reactions'] : ['emotions']);
      if (items.length) {
        lines.push('', '5. ЭМОЦИОНАЛЬНЫЕ РЕАКЦИИ:', ...items);
      }
    }

    if (sectionsConfig.relationships) {
      const items = formatSectionKeys(
        isV2 ? ['attitude_to_others', 'romantic_relations', 'friendship_attachments'] : ['relationships']
      );
      if (items.length) {
        lines.push('', '6. ОТНОШЕНИЯ С ОКРУЖАЮЩИМИ:', ...items);
      }
    }

    if (sectionsConfig.habits) {
      const items = formatSectionKeys(isV2 ? ['canon_habits'] : ['habits']);
      if (items.length) {
        lines.push('', '7. ПРИВЫЧКИ, ПОДТВЕРЖДЁННЫЕ КАНОНОМ:', ...items);
      }
    }

    if (sectionsConfig.canonRules) {
      lines.push('', '8. ОГРАНИЧЕНИЯ И ИНСТРУКЦИИ КАНОНИЧНОСТИ:');
      if (period.rpFocus) lines.push(`Фокус периода: ${period.rpFocus}`);
      if (ch.rpGuide && ch.rpGuide.doList && ch.rpGuide.doList.length) {
        lines.push('Соблюдать:');
        ch.rpGuide.doList.forEach((r) => lines.push(`+ ${r}`));
      }
      if (ch.rpGuide && ch.rpGuide.dontList && ch.rpGuide.dontList.length) {
        lines.push('Избегать:');
        ch.rpGuide.dontList.forEach((r) => lines.push(`- ${r}`));
      }
      lines.push(
        '- Не выдумывай отсутствующие в каноне факты, привычки и мотивы. Не используй знания из более поздних сюжетных арок.'
      );
      lines.push('- Отвечай строго от лица персонажа на русском языке.');
    }

    return lines.join('\n');
  }

  // ===========================================================================
  // Карточки
  // ===========================================================================
  function renderAnimeCardHtml(anime) {
    const genresHtml = (anime.genres || [])
      .slice(0, 3)
      .map((g) => `<span class="tag-pill">${escapeHtml(CatalogRu.translateGenre(g))}</span>`)
      .join('');

    return `
      <article class="media-card" data-open-anime="${anime.anilistId}" tabindex="0" role="button">
        <div class="card-poster-wrap">
          ${renderSmartImage(anime.imageMedium, anime.titleRu, false)}
          ${
            anime.format
              ? `<span class="card-badge-top">${escapeHtml(translateFormatRu(anime.format))}${
                  anime.year ? ` · ${escapeHtml(anime.year)}` : ''
                }</span>`
              : ''
          }
          ${anime.score ? `<span class="card-badge-score">★ ${escapeHtml(anime.score)}%</span>` : ''}
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(anime.titleRu)}</h3>
          <div class="card-alt-names">
            ${escapeHtml(anime.titleEn || anime.romaji)}${anime.titleNative ? ` · ${escapeHtml(anime.titleNative)}` : ''}
          </div>
          <p class="card-desc">${escapeHtml(anime.summaryRu)}</p>
          <div class="card-tags">${genresHtml}</div>
        </div>
      </article>
    `;
  }

  function renderProfileCardHtml(ch) {
    const fav = isFavorite(ch.id);
    const badgeText = ch.isAiGenerated ? 'Профиль готов (ИИ)' : 'Демо-профиль';
    return `
      <article class="media-card">
        <div class="card-poster-wrap" data-open-char="${escapeHtml(ch.id)}" style="cursor:pointer;">
          ${renderSmartImage(ch.imageMedium, ch.nameRu, false)}
          <span class="card-badge-top">${escapeHtml(badgeText)}</span>
          <button
            type="button"
            class="card-fav-btn ${fav ? 'is-fav' : ''}"
            data-toggle-fav="${escapeHtml(ch.id)}"
            aria-label="${fav ? 'Убрать из избранного' : 'Добавить в избранное'}"
          >
            ${fav ? '♥' : '♡'}
          </button>
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(ch.nameRu)}</h3>
          <div class="card-alt-names">${escapeHtml(ch.nameEn)}${ch.nameNative ? ` · ${escapeHtml(ch.nameNative)}` : ''}</div>
          <div class="card-alt-names" style="color: var(--accent-blue); font-weight: 600;">
            ${escapeHtml(ch.animeTitleRu)}
          </div>
          <p class="card-desc">${escapeHtml(ch.shortBio)}</p>
          <button type="button" class="card-footer-btn" data-open-char="${escapeHtml(ch.id)}">
            Открыть полный профиль
          </button>
        </div>
      </article>
    `;
  }

  // ===========================================================================
  // РЕНДЕР СТРАНИЦ
  // ===========================================================================

  // 1. ГЛАВНАЯ
  function renderHomeView() {
    const health = Backend.getHealthSnapshot();
    const popularAnime = CatalogRu.CURATED_ANIME_RU.slice(0, 4).map((item) => {
      const remote = state.animePosterMap.get(item.anilistId);
      return {
        ...item,
        format: remote && remote.format ? remote.format : 'TV',
        imageMedium: remote ? remote.extraLarge || remote.large || remote.medium : null,
      };
    });

    const randomChar = getProfileByKey(state.randomCharId);
    const featuredGenres = [
      'Action',
      'Drama',
      'Psychological',
      'Fantasy',
      'Mystery',
      'Sci-Fi',
      'Thriller',
      'Supernatural',
      'Adventure',
      'Slice of Life',
    ];

    return `
      <section class="hero-section">
        <div class="hero-backdrop" aria-hidden="true"></div>
        <div class="hero-overlay" aria-hidden="true"></div>
        <div class="hero-content">
          <span class="hero-kicker">
            AnimeSoul 3.0 · Полная русификация · HD-изображения · Мультипровайдерный ИИ
            (${health.connected ? (health.aiConfigured ? `ИИ активен: ${escapeHtml(health.provider)}` : 'Сервер онлайн · настройте ИИ') : 'Режим предпросмотра'})
          </span>
          <h1 class="hero-title">
            Глобальная ИИ-энциклопедия характеров для <span class="grad">AI Roleplay</span>
          </h1>
          <p class="hero-subtitle">
            Каталог охватывает популярные, классические, новые и малоизвестные аниме с полным составом персонажей, а встроенный AnimeSoul AI создаёт индивидуальные 15-раздельные профили по сюжетным периодам.
          </p>

          <div class="hero-search-wrap">
            <form class="search-bar" id="homeSearchForm">
              <input
                type="text"
                id="homeSearchInput"
                value="${escapeHtml(state.homeSearchQuery)}"
                placeholder="Поиск по аниме и персонажам (Микаса, Erwin, 進撃の巨人, Монстр, OVA...)"
                autocomplete="off"
              />
              <button type="submit" class="search-submit-btn">Найти</button>
            </form>
            <div class="search-suggestions" id="homeSuggestions"></div>
          </div>

          <div class="hero-quick-tags">
            <span style="font-size:0.78rem; color:var(--text-muted);">Проверка архитектуры на «Атаке титанов»:</span>
            <button type="button" class="quick-chip" data-open-anime="16498">Полный состав персонажей АТ (16+)</button>
            <button type="button" class="quick-chip" data-open-char="mikasa-ackerman">Микаса Аккерман</button>
            <button type="button" class="quick-chip" data-open-char="levi-ackerman">Леви Аккерман</button>
            <button type="button" class="quick-chip" data-route="rp-studio">RP Studio (конструктор миров)</button>
            <button type="button" class="quick-chip" data-route="ai">Настройки ИИ (5 провайдеров)</button>
          </div>
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Доступные подробные профили</h2>
            <p class="section-subtitle">Демонстрационные анкеты + профили, сохранённые сервером AnimeSoul AI в базе данных</p>
          </div>
          <button type="button" class="link-btn" data-route="characters">Все персонажи →</button>
        </div>
        <div class="cards-grid">
          ${getAllReadyProfiles().map(renderProfileCardHtml).join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Случайный персонаж</h2>
            <p class="section-subtitle">Быстрый выбор характера для новой ролевой сцены</p>
          </div>
        </div>
        <div class="random-spotlight">
          <div class="random-spotlight-media">
            ${renderSmartImage(randomChar.imageMedium, randomChar.nameRu, false)}
          </div>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
              <span class="canon-pill inference">${escapeHtml(randomChar.verificationLabel)}</span>
              <span class="canon-pill canon">${escapeHtml(randomChar.animeTitleRu)}</span>
            </div>
            <h3 style="font-size:1.3rem; font-weight:800;">
              ${escapeHtml(randomChar.nameRu)}
              <span style="font-size:0.85rem; color:var(--text-muted); font-weight:500;">(${escapeHtml(randomChar.nameEn)})</span>
            </h3>
            <p style="font-size:0.9rem; color:var(--text-secondary);">${escapeHtml(randomChar.shortBio)}</p>
            <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:4px;">
              <button type="button" class="btn-primary" data-open-char="${escapeHtml(randomChar.id)}">Изучить профиль</button>
              <button type="button" class="btn-secondary" id="rollRandomCharBtn">↻ Другой случайный персонаж</button>
            </div>
          </div>
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Глобальный каталог аниме</h2>
            <p class="section-subtitle">TV, полнометражные фильмы, OVA, спешлы, классика и новинки через AniList API</p>
          </div>
          <button type="button" class="link-btn" data-route="anime">Весь каталог →</button>
        </div>
        <div class="cards-grid">
          ${popularAnime.map(renderAnimeCardHtml).join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Категории по жанрам</h2>
            <p class="section-subtitle">Переход к фильтрации глобального каталога</p>
          </div>
        </div>
        <div class="genre-grid">
          ${featuredGenres
            .map(
              (g) => `<button type="button" class="genre-chip" data-jump-genre="${escapeHtml(g)}">${escapeHtml(
                CatalogRu.translateGenre(g)
              )}</button>`
            )
            .join('')}
        </div>
      </section>
    `;
  }

  // 2. ГЛОБАЛЬНЫЙ КАТАЛОГ АНИМЕ (TV, MOVIE, OVA, SPECIAL, ONA, Классика, Новинки, Малоизвестные)
  function renderAnimeCatalogView() {
    const genreOptions = Object.entries(CatalogRu.GENRES_RU)
      .map(
        ([en, ru]) =>
          `<option value="${escapeHtml(en)}" ${state.animeGenre === en ? 'selected' : ''}>${escapeHtml(ru)}</option>`
      )
      .join('');

    const cardsHtml =
      state.animeLoading && !state.animeItems.length
        ? Array.from({ length: 8 })
            .map(
              () => `
              <div class="skeleton-card">
                <div class="skeleton-shimmer" style="aspect-ratio:3/4;"></div>
                <div style="padding:12px;">
                  <div class="skeleton-shimmer" style="height:16px; border-radius:6px; margin-bottom:8px;"></div>
                  <div class="skeleton-shimmer" style="height:12px; width:70%; border-radius:6px;"></div>
                </div>
              </div>
            `
            )
            .join('')
        : state.animeItems.length
        ? state.animeItems.map(renderAnimeCardHtml).join('')
        : `
            <div class="status-card" style="grid-column:1 / -1; text-align:center; padding:32px;">
              <p style="color:var(--text-secondary); margin-bottom:12px;">
                По выбранным фильтрам ничего не найдено.
              </p>
              <button type="button" class="btn-secondary" id="resetAnimeFiltersBtn">Сбросить фильтры</button>
            </div>
          `;

    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">Глобальный каталог аниме</h1>
            <p class="section-subtitle">
              Популярные, малоизвестные, классические, новые, полнометражные, OVA и спешлы напрямую из AniList API
            </p>
          </div>
        </div>

        <div class="filter-panel">
          <div class="segmented-tabs">
            <button type="button" class="seg-btn ${state.animeMode === 'popular' ? 'active' : ''}" data-anime-mode="popular">Популярные</button>
            <button type="button" class="seg-btn ${state.animeMode === 'cult' ? 'active' : ''}" data-anime-mode="cult">Малоизвестные</button>
            <button type="button" class="seg-btn ${state.animeMode === 'classic' ? 'active' : ''}" data-anime-mode="classic">Классика (до 2005)</button>
            <button type="button" class="seg-btn ${state.animeMode === 'recent' ? 'active' : ''}" data-anime-mode="recent">Новые (2022+)</button>
            <button type="button" class="seg-btn ${state.animeMode === 'rp' ? 'active' : ''}" data-anime-mode="rp">С демо-профилями</button>
          </div>

          <form class="filter-row" id="animeFilterForm">
            <input
              type="text"
              class="input-control"
              id="animeSearchInput"
              value="${escapeHtml(state.animeSearch)}"
              placeholder="Название на русском, английском или японском..."
            />
            <select class="select-control" id="animeFormatSelect" aria-label="Формат аниме">
              <option value="">Все форматы</option>
              <option value="TV" ${state.animeFormat === 'TV' ? 'selected' : ''}>TV-сериалы</option>
              <option value="MOVIE" ${state.animeFormat === 'MOVIE' ? 'selected' : ''}>Полнометражные (Movie)</option>
              <option value="OVA" ${state.animeFormat === 'OVA' ? 'selected' : ''}>OVA</option>
              <option value="SPECIAL" ${state.animeFormat === 'SPECIAL' ? 'selected' : ''}>Спешлы (Special)</option>
              <option value="ONA" ${state.animeFormat === 'ONA' ? 'selected' : ''}>ONA</option>
            </select>
            <select class="select-control" id="animeEraSelect" aria-label="Период выхода">
              <option value="">Все годы</option>
              <option value="new" ${state.animeEra === 'new' ? 'selected' : ''}>Новые (2018+)</option>
              <option value="mid" ${state.animeEra === 'mid' ? 'selected' : ''}>2005–2017</option>
              <option value="classic" ${state.animeEra === 'classic' ? 'selected' : ''}>Классика (до 2005)</option>
            </select>
            <select class="select-control" id="animeGenreSelect" aria-label="Жанр">
              <option value="">Все жанры</option>
              ${genreOptions}
            </select>
            <button type="submit" class="btn-primary" style="min-height:42px;">Искать</button>
          </form>
        </div>

        <div class="cards-grid">${cardsHtml}</div>

        ${
          state.animeHasNextPage
            ? `<div style="text-align:center; margin-top:24px;">
                <button type="button" class="btn-secondary" id="loadMoreAnimeBtn" ${state.animeLoading ? 'disabled' : ''}>
                  ${state.animeLoading ? 'Загрузка из AniList...' : 'Загрузить ещё аниме из AniList'}
                </button>
              </div>`
            : ''
        }
      </section>
    `;
  }

  // 3. СТРАНИЦА ОТДЕЛЬНОГО АНИМЕ + ПОЛНЫЙ ПОСТРАНИЧНЫЙ СОСТАВ ПЕРСОНАЖЕЙ
  function renderAnimeDetailView() {
    if (state.activeAnimeLoading) {
      return `
        <div class="back-bar"><button type="button" class="btn-secondary" data-route="anime">← Каталог аниме</button></div>
        <div class="status-card" style="padding:32px; text-align:center;">Загрузка данных произведения из AniList...</div>
      `;
    }
    const anime = state.activeAnimeDetail;
    if (!anime) {
      return `
        <div class="back-bar"><button type="button" class="btn-secondary" data-route="anime">← Каталог аниме</button></div>
        <div class="status-card" style="padding:28px; text-align:center;">Не удалось загрузить страницу аниме.</div>
      `;
    }

    const q = state.animeCharSearch.trim().toLowerCase();
    const filteredChars = state.animeChars.filter((c) => {
      if (state.animeCharRoleFilter !== 'all' && c.role !== state.animeCharRoleFilter) return false;
      if (!q) return true;
      const demo = findDemoCharByAniListName(c.nameFull, c.nameNative);
      return (
        (c.nameRu && c.nameRu.toLowerCase().includes(q)) ||
        c.nameFull.toLowerCase().includes(q) ||
        (c.nameNative && c.nameNative.toLowerCase().includes(q)) ||
        (demo && demo.nameRu.toLowerCase().includes(q))
      );
    });

    const charsHtml = filteredChars.length
      ? filteredChars
          .map((c) => {
            const demoMatch = findDemoCharByAniListName(c.nameFull, c.nameNative);
            const aiReady = state.aiProfilesById.get(Number(c.id));
            const statusText = aiReady
              ? 'Профиль готов (ИИ)'
              : demoMatch
              ? 'Демо-профиль готов'
              : 'Ожидает анализа ИИ';

            const displayRu = aiReady ? aiReady.nameRu : demoMatch ? demoMatch.nameRu : c.nameRu || Localization.localizeCharacter(c).nameRu;
            const hdPortrait = c.imageLarge || c.imageMedium || (demoMatch ? demoMatch.imageLarge || demoMatch.imageMedium : null);
            const charPayload = JSON.stringify({
              id: c.id,
              animeId: anime.anilistId,
              nameRu: displayRu,
              nameFull: c.nameFull,
              nameNative: c.nameNative,
              imageLarge: hdPortrait,
              animeTitleRu: anime.titleRu,
              animeTitleEn: anime.titleEn,
              role: c.role,
            });
            return `
              <article class="media-card">
                <div class="card-poster-wrap">
                  ${renderSmartImage(hdPortrait, displayRu, false)}
                  <span class="card-badge-top">${escapeHtml(statusText)}</span>
                </div>
                <div class="card-body">
                  <h3 class="card-title">${escapeHtml(displayRu)}</h3>
                  <div class="card-alt-names">${escapeHtml(c.nameFull)}${c.nameNative ? ` · ${escapeHtml(c.nameNative)}` : ''}</div>
                  <div class="card-alt-names" style="color:var(--accent-blue);">${escapeHtml(translateRoleRu(c.role))}</div>
                  ${
                    demoMatch && !aiReady
                      ? `<div style="display:flex; flex-direction:column; gap:6px; margin-top:auto; padding-top:6px;">
                          <button type="button" class="card-footer-btn" style="margin-top:0;" data-open-char="${escapeHtml(demoMatch.id)}">Открыть демо-профиль</button>
                          <button type="button" class="seg-btn" style="width:100%; text-align:center;" data-open-anilist-char='${escapeHtml(charPayload)}'>Создать профиль ИИ</button>
                        </div>`
                      : `<button type="button" class="card-footer-btn" data-open-anilist-char='${escapeHtml(charPayload)}'>${aiReady ? 'Открыть ИИ-профиль' : 'Открыть / Создать профиль ИИ'}</button>`
                  }
                </div>
              </article>
            `;
          })
          .join('')
      : state.animeCharsLoading
      ? `<div class="status-card" style="grid-column:1 / -1; text-align:center;">Загрузка состава персонажей...</div>`
      : `<div class="status-card" style="grid-column:1 / -1; text-align:center;">Персонажей с выбранным фильтром не найдено.</div>`;

    return `
      <div class="back-bar">
        <button type="button" class="btn-secondary" data-route="anime">← Каталог аниме</button>
      </div>

      <section class="profile-hero">
        <div class="profile-portrait-box">
          ${renderSmartImage(anime.imageLarge || anime.imageMedium, anime.titleRu, true)}
        </div>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${anime.format ? `<span class="canon-pill inference">${escapeHtml(translateFormatRu(anime.format))}</span>` : ''}
            ${anime.year ? `<span class="canon-pill canon">Год: ${escapeHtml(anime.year)}</span>` : ''}
            ${anime.episodes ? `<span class="canon-pill canon">Эпизодов: ${escapeHtml(anime.episodes)}</span>` : ''}
            ${anime.score ? `<span class="canon-pill canon">AniList: ${escapeHtml(anime.score)}%</span>` : ''}
          </div>
          <h1 style="font-size:1.65rem; font-weight:800; line-height:1.2;">${escapeHtml(anime.titleRu)}</h1>
          <div style="font-size:0.88rem; color:var(--text-muted);">
            ${escapeHtml(anime.titleEn || anime.romaji)}${anime.titleNative ? ` · ${escapeHtml(anime.titleNative)}` : ''}
          </div>
          <div class="card-tags">
            ${(anime.genres || [])
              .map(
                (g) => `<button type="button" class="tag-pill" data-jump-genre="${escapeHtml(g)}">${escapeHtml(
                  CatalogRu.translateGenre(g)
                )}</button>`
              )
              .join('')}
          </div>
          <p style="font-size:0.94rem; color:var(--text-secondary); line-height:1.6;">${escapeHtml(anime.summaryRu)}</p>
          ${
            anime.descriptionOriginal
              ? `<details style="margin-top:4px; font-size:0.82rem; color:var(--text-muted);">
                  <summary style="cursor:pointer; color:var(--accent-blue);">Показать оригинальное описание AniList (EN)</summary>
                  <p style="margin-top:8px; line-height:1.5; color:var(--text-secondary);">${escapeHtml(anime.descriptionOriginal)}</p>
                </details>`
              : ''
          }
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Полный состав персонажей (${state.animeChars.length}${state.animeCharsTotal > state.animeChars.length ? ` из ${state.animeCharsTotal}` : ''})</h2>
            <p class="section-subtitle">Главные, второстепенные и эпизодические персонажи с постраничной загрузкой и автоматическим анализом ИИ</p>
          </div>
        </div>

        <div class="filter-panel">
          <div class="segmented-tabs">
            <button type="button" class="seg-btn ${state.animeCharRoleFilter === 'all' ? 'active' : ''}" data-char-role="all">Все роли</button>
            <button type="button" class="seg-btn ${state.animeCharRoleFilter === 'MAIN' ? 'active' : ''}" data-char-role="MAIN">Главные</button>
            <button type="button" class="seg-btn ${state.animeCharRoleFilter === 'SUPPORTING' ? 'active' : ''}" data-char-role="SUPPORTING">Второстепенные</button>
            <button type="button" class="seg-btn ${state.animeCharRoleFilter === 'BACKGROUND' ? 'active' : ''}" data-char-role="BACKGROUND">Эпизодические</button>
          </div>
          <div class="filter-row">
            <input
              type="text"
              class="input-control"
              id="animeCharSearchInput"
              value="${escapeHtml(state.animeCharSearch)}"
              placeholder="Фильтр по имени персонажа внутри этого аниме..."
            />
          </div>
        </div>

        <div class="cards-grid">${charsHtml}</div>

        ${
          state.animeCharsHasNext
            ? `<div style="text-align:center; margin-top:22px;">
                <button type="button" class="btn-secondary" id="loadMoreAnimeCharsBtn" ${state.animeCharsLoading ? 'disabled' : ''}>
                  ${state.animeCharsLoading ? 'Загрузка персонажей...' : 'Загрузить ещё персонажей'}
                </button>
              </div>`
            : ''
        }
      </section>
    `;
  }

  // 4. КАТАЛОГ ПЕРСОНАЖЕЙ
  function renderCharactersCatalogView() {
    const q = state.charSearch.trim().toLowerCase();
    let list = getAllReadyProfiles().filter((ch) => {
      if (state.charAnimeFilter !== 'all' && String(ch.animeId || ch.anilistAnimeId) !== state.charAnimeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (ch.nameRu || '').toLowerCase().includes(q) ||
        (ch.nameEn || '').toLowerCase().includes(q) ||
        (ch.nameNative || '').toLowerCase().includes(q) ||
        (ch.animeTitleRu || '').toLowerCase().includes(q)
      );
    });

    if (state.charSort === 'name') list.sort((a, b) => a.nameRu.localeCompare(b.nameRu, 'ru'));
    else if (state.charSort === 'fav_first') list.sort((a, b) => Number(isFavorite(b.id)) - Number(isFavorite(a.id)));

    const anilistExtraHtml = state.anilistCharLoading
      ? `<div class="status-card" style="margin-top:16px; text-align:center;">Поиск по глобальной базе AniList...</div>`
      : state.anilistCharResults.length
      ? `
        <section class="section-block">
          <div class="section-header">
            <div>
              <h2 class="section-title">Результаты поиска в AniList («${escapeHtml(state.anilistCharQueryUsed)}»)</h2>
              <p class="section-subtitle">Нажмите на любого персонажа — сервер AnimeSoul AI проверит БД или запустит автоматический анализ</p>
            </div>
          </div>
          <div class="cards-grid">
            ${state.anilistCharResults
              .map((c) => {
                const mediaNode = c.media && c.media.nodes && c.media.nodes[0];
                const animeTitle = mediaNode
                  ? Localization.localizeAnime(mediaNode).titleRu
                  : 'Аниме не указано';
                const locChar = Localization.localizeCharacter(c);
                const aiReady = state.aiProfilesById.get(Number(c.id));
                const displayRu = aiReady ? aiReady.nameRu : locChar.nameRu;
                const hdPortrait = AniList.getHdPortrait(c.image);
                return `
                  <article class="media-card">
                    <div class="card-poster-wrap">
                      ${renderSmartImage(hdPortrait, displayRu, false)}
                      <span class="card-badge-top">${aiReady ? 'Профиль готов (ИИ)' : 'AniList · ИИ-анализ'}</span>
                    </div>
                    <div class="card-body">
                      <h3 class="card-title">${escapeHtml(displayRu)}</h3>
                      <div class="card-alt-names">${escapeHtml(c.name.full)}${c.name.native ? ` · ${escapeHtml(c.name.native)}` : ''}</div>
                      <div class="card-alt-names" style="color:var(--accent-blue);">${escapeHtml(animeTitle)}</div>
                      <button type="button" class="card-footer-btn" data-open-anilist-char='${escapeHtml(
                        JSON.stringify({
                          id: c.id,
                          animeId: mediaNode ? mediaNode.id : null,
                          nameRu: displayRu,
                          nameFull: c.name.full,
                          nameNative: c.name.native || '',
                          imageLarge: hdPortrait,
                          animeTitleRu: animeTitle,
                          animeTitleEn: mediaNode ? mediaNode.title.english || mediaNode.title.romaji : '',
                          role: 'SUPPORTING',
                        })
                      )}'>${aiReady ? 'Открыть ИИ-профиль' : 'Открыть / Создать профиль ИИ'}</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        </section>
      `
      : '';

    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">База персонажей</h1>
            <p class="section-subtitle">
              Готовые профили из БД + глобальный поиск по десяткам тысяч персонажей AniList с автоматическим анализом ИИ
            </p>
          </div>
        </div>

        <div class="filter-panel">
          <form class="filter-row" id="charFilterForm">
            <input
              type="text"
              class="input-control"
              id="charSearchInput"
              value="${escapeHtml(state.charSearch)}"
              placeholder="Имя персонажа (Микаса, Erwin, Hange, Reiner, L, Gojo...)"
            />
            <select class="select-control" id="charAnimeSelect" aria-label="Фильтр по аниме">
              <option value="all" ${state.charAnimeFilter === 'all' ? 'selected' : ''}>Все аниме с профилями</option>
              <option value="16498" ${state.charAnimeFilter === '16498' ? 'selected' : ''}>Атака титанов</option>
            </select>
            <select class="select-control" id="charSortSelect" aria-label="Сортировка">
              <option value="popular" ${state.charSort === 'popular' ? 'selected' : ''}>По популярности</option>
              <option value="name" ${state.charSort === 'name' ? 'selected' : ''}>По имени (А–Я)</option>
              <option value="fav_first" ${state.charSort === 'fav_first' ? 'selected' : ''}>Сначала избранные</option>
            </select>
            <button type="submit" class="btn-primary" style="min-height:42px;">Искать в AniList</button>
          </form>
        </div>

        <div class="cards-grid">
          ${
            list.length
              ? list.map(renderProfileCardHtml).join('')
              : `<div class="status-card" style="grid-column:1 / -1; text-align:center; padding:22px;">
                  Нажмите <strong>«Искать в AniList»</strong>, чтобы найти любого персонажа по всей базе аниме.
                </div>`
          }
        </div>

        ${anilistExtraHtml}
      </section>
    `;
  }

  // 5. СТРАНИЦА ПЕРСОНАЖА (ДЕМО ИЛИ АВТОГЕНЕРИРУЕМЫЙ ИИ-ПРОФИЛЬ)
  function renderCharacterDetailView() {
    // Если открыт произвольный персонаж из AniList и его ИИ-профиль ещё не готов
    if (state.activeAnilistChar && !(state.activeAiResponse && state.activeAiResponse.status === 'ready' && state.activeAiResponse.profile)) {
      const p = state.activeAnilistChar;
      const resp = state.activeAiResponse || {
        status: 'pending',
        status_label_ru: 'Ожидает анализа',
        error_message: null,
      };
      const statusBadgeClass =
        resp.status === 'analyzing'
          ? 'inference'
          : resp.status === 'error'
          ? 'unknown'
          : resp.status === 'insufficient_data'
          ? 'unknown'
          : 'canon';

      return `
        <div class="back-bar">
          <button type="button" class="btn-secondary" data-route="${p.animeId ? 'anime-detail' : 'characters'}" ${
            p.animeId ? `data-open-anime="${p.animeId}"` : ''
          }>← Назад</button>
          <button type="button" class="btn-primary" id="refreshAiAnalysisBtn" style="min-height:40px; padding:8px 14px; font-size:0.84rem;">
            ↻ Обновить анализ ИИ
          </button>
        </div>

        <section class="profile-hero">
          <div class="profile-portrait-box">
            ${renderSmartImage(p.imageLarge, p.nameFull, true)}
          </div>
          <div style="display:flex; flex-direction:column; gap:12px;">
            <div style="display:flex; flex-wrap:wrap; gap:8px;">
              <span class="canon-pill ${statusBadgeClass}">Статус ИИ: ${escapeHtml(resp.status_label_ru || 'Ожидает анализа')}</span>
              <span class="canon-pill canon">${escapeHtml(translateRoleRu(p.role))}</span>
            </div>
            <h1 style="font-size:1.65rem; font-weight:800;">${escapeHtml(p.nameRu || Localization.localizeCharacter(p).nameRu)}</h1>
            <div style="color:var(--text-muted);">${escapeHtml(p.nameFull)}${p.nameNative ? ` · ${escapeHtml(p.nameNative)}` : ''}</div>
            <div style="color:var(--accent-blue); font-weight:600;">Произведение: ${escapeHtml(p.animeTitleRu || p.animeTitleEn)}</div>

            <div class="demo-warning-banner">
              <span>ℹ</span>
              <span>
                ${
                  resp.error_message
                    ? escapeHtml(resp.error_message)
                    : resp.status === 'analyzing'
                    ? 'Сервер AnimeSoul AI собирает данные из AniList и Jikan и формирует 15-раздельный психологический профиль с сюжетными периодами. Страница обновится автоматически.'
                    : 'У этого персонажа ещё нет готового подробного профиля. Нажмите кнопку ниже — ИИ проанализирует канон по 15 разделам, выделит сюжетные периоды и сохранит результат в базе данных.'
                }
              </span>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:10px;">
              <button type="button" class="btn-primary" id="triggerAiAnalysisBtn">Создать подробный профиль с помощью ИИ</button>
              <button type="button" class="btn-secondary" data-route="ai">Настройки ИИ</button>
            </div>
          </div>
        </section>
      `;
    }

    // Отображение полного профиля (либо готового ИИ-профиля из БД на 15 разделов, либо демо-профиля)
    const ch =
      state.activeAiResponse && state.activeAiResponse.status === 'ready' && state.activeAiResponse.profile
        ? { ...state.activeAiResponse.profile, id: state.activeCharId, isAiGenerated: true }
        : getProfileByKey(state.activeCharId);

    const sectionMetaList = getSectionMetaForProfile(ch);
    const periods = ch.periods || [];
    const period = periods.find((p) => p.id === state.activePeriodId) || periods[0];
    const fav = isFavorite(ch.id);

    const effectiveTab =
      state.activeProfileTab === 'first' ? sectionMetaList[0].key : state.activeProfileTab;

    const filterItem = (item, sectionKey) => {
      const catOk = state.activeCanonFilter === 'all' || item.category === state.activeCanonFilter;
      if (!catOk) return false;
      if (sectionKey === 'development' || sectionKey === 'personality_evolution') return true;
      if (!state.onlyActivePeriodTraits || !period) return true;
      return matchesPeriodScope(item, period.id);
    };

    const renderSectionBlock = (meta) => {
      const items = ((ch.sections && ch.sections[meta.key]) || []).filter((it) => filterItem(it, meta.key));
      return `
        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>${escapeHtml(meta.title)}</span>
            <span class="tag-pill">${items.length} пунктов</span>
          </div>
          ${
            items.length
              ? `<div class="trait-list">
                  ${items
                    .map((it) => {
                      const cat = CharactersData.CANON_CATEGORIES[it.category] || CharactersData.CANON_CATEGORIES.inference;
                      const conf =
                        it.category === 'inference' && it.confidence
                          ? CharactersData.CONFIDENCE_LEVELS[it.confidence]
                          : null;
                      const scopeText = formatPeriodScopeLabel(it.periodScope, periods);
                      return `
                        <div class="trait-item">
                          <div class="trait-item-head">
                            <span class="trait-label">${escapeHtml(it.label)}</span>
                            <div class="trait-badges-row">
                              <span class="period-scope-pill">${escapeHtml(scopeText)}</span>
                              <span class="canon-pill ${escapeHtml(cat.key)}" title="${escapeHtml(cat.description)}">${escapeHtml(cat.label)}</span>
                              ${
                                conf
                                  ? `<span class="confidence-pill ${escapeHtml(conf.key)}" title="${escapeHtml(conf.description)}">${escapeHtml(conf.label)}</span>`
                                  : ''
                              }
                            </div>
                          </div>
                          <p class="trait-value">${escapeHtml(it.value)}</p>
                          ${
                            it.observedBehavior || it.inferredInnerState
                              ? `<div class="psych-split-grid">
                                  ${
                                    it.observedBehavior
                                      ? `<div class="psych-subbox observed"><span class="psych-subbox-title">Наблюдаемое поведение в каноне</span>${escapeHtml(it.observedBehavior)}</div>`
                                      : ''
                                  }
                                  ${
                                    it.inferredInnerState
                                      ? `<div class="psych-subbox inferred"><span class="psych-subbox-title">Предполагаемые внутренние переживания</span>${escapeHtml(it.inferredInnerState)}</div>`
                                      : ''
                                  }
                                </div>`
                              : ''
                          }
                          ${
                            it.canonBasis
                              ? `<div class="canon-basis-box"><strong>Основание в каноне:</strong> ${escapeHtml(it.canonBasis)}</div>`
                              : ''
                          }
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
              : `<p style="color:var(--text-muted); font-size:0.88rem;">В этом разделе нет пунктов для выбранного периода и фильтра достоверности.</p>`
          }
        </section>
      `;
    };

    let activeContentHtml = '';
    if (effectiveTab === 'rp') {
      const promptText = generateRoleplayPrompt(
        ch.id,
        period ? period.id : 'all',
        state.rpStrictness,
        'universal',
        state.rpSections
      );
      activeContentHtml = `
        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>Профиль для ролевой игры (${escapeHtml(period ? period.shortLabel : 'Основной')})</span>
            <button type="button" class="btn-primary" id="inlineCopyRpBtn" style="min-height:38px; padding:8px 14px; font-size:0.84rem;">
              Скопировать профиль
            </button>
          </div>
          <textarea class="rp-textarea" id="inlineRpTextarea" readonly>${escapeHtml(state.rpAiGeneratedPrompt || promptText)}</textarea>
          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:12px;">
            <button type="button" class="btn-primary" id="inlineCopyRpBtnBottom">Скопировать профиль</button>
            <button type="button" class="btn-secondary" data-open-rp="${escapeHtml(ch.id)}">Настроить строгость и формат в Генераторе RP →</button>
          </div>
        </section>
      `;
    } else if (effectiveTab === 'all') {
      activeContentHtml = sectionMetaList.map(renderSectionBlock).join('');
    } else {
      const meta = sectionMetaList.find((m) => m.key === effectiveTab) || sectionMetaList[0];
      activeContentHtml = renderSectionBlock(meta);
    }

    return `
      <div class="back-bar">
        <button type="button" class="btn-secondary" data-route="characters">← Персонажи</button>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            ch.isAiGenerated || state.activeAnilistChar
              ? `<button type="button" class="btn-secondary" id="refreshAiAnalysisBtn">↻ Обновить анализ ИИ</button>`
              : ''
          }
          <button type="button" class="btn-secondary" data-toggle-fav="${escapeHtml(ch.id)}">
            ${fav ? '♥ В избранном' : '♡ В избранное'}
          </button>
          <button type="button" class="btn-primary" data-profile-tab="rp" style="min-height:40px; padding:8px 14px; font-size:0.84rem;">
            RP-профиль
          </button>
        </div>
      </div>

      <section class="profile-hero">
        <div class="profile-portrait-box">
          ${renderSmartImage(ch.imageLarge || ch.imageMedium, ch.nameRu, true)}
        </div>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
            <span class="canon-pill inference">${escapeHtml(ch.verificationLabel || 'Профиль готов')}</span>
            <button type="button" class="canon-pill canon" data-open-anime="${ch.animeId || ch.anilistAnimeId || 16498}" style="cursor:pointer;">
              Аниме: ${escapeHtml(ch.animeTitleRu)} →
            </button>
          </div>

          <h1 style="font-size:1.75rem; font-weight:800; line-height:1.15;">${escapeHtml(ch.nameRu)}</h1>
          <div style="font-size:0.9rem; color:var(--text-muted);">
            ${escapeHtml(ch.nameEn)}${ch.nameNative ? ` · ${escapeHtml(ch.nameNative)}` : ''} · ${escapeHtml(ch.roleRu || '')}
          </div>
          <p style="font-size:0.94rem; color:var(--text-secondary);">${escapeHtml(ch.shortBio)}</p>

          <div class="canon-legend">
            <span style="font-size:0.78rem; color:var(--text-muted);">Фильтр достоверности:</span>
            <button type="button" class="seg-btn ${state.activeCanonFilter === 'all' ? 'active' : ''}" data-canon-filter="all">Все</button>
            <button type="button" class="canon-pill canon" style="cursor:pointer; opacity:${state.activeCanonFilter === 'all' || state.activeCanonFilter === 'canon' ? '1' : '0.45'};" data-canon-filter="canon">Факт из канона</button>
            <button type="button" class="canon-pill inference" style="cursor:pointer; opacity:${state.activeCanonFilter === 'all' || state.activeCanonFilter === 'inference' ? '1' : '0.45'};" data-canon-filter="inference">Психологический вывод</button>
            <button type="button" class="canon-pill unknown" style="cursor:pointer; opacity:${state.activeCanonFilter === 'all' || state.activeCanonFilter === 'unknown' ? '1' : '0.45'};" data-canon-filter="unknown">Неизвестно по канону</button>
          </div>
        </div>
      </section>

      ${
        period
          ? `<section class="period-box">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <strong style="font-size:0.96rem;">Сюжетный период персонажа</strong>
                <button type="button" class="seg-btn ${state.onlyActivePeriodTraits ? 'active' : ''}" data-toggle-period-strict="1">
                  ${state.onlyActivePeriodTraits ? '✓ Строго выбранный период (арки не смешиваются)' : 'Показаны черты всех периодов'}
                </button>
              </div>
              <div class="period-buttons">
                ${periods
                  .map(
                    (p) => `<button type="button" class="period-btn ${p.id === period.id ? 'active' : ''}" data-select-period="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`
                  )
                  .join('')}
              </div>
              <div class="period-summary-grid">
                <div class="period-stat"><strong>Возраст и принадлежность</strong>${escapeHtml(period.age)} · ${escapeHtml(period.affiliation)}</div>
                <div class="period-stat"><strong>Состояние в периоде</strong>${escapeHtml(period.mindsetSummary)}</div>
                <div class="period-stat"><strong>Особенность речи</strong>${escapeHtml(period.speechShift)}</div>
                <div class="period-stat"><strong>Акцент для AI Roleplay</strong>${escapeHtml(period.rpFocus)}</div>
              </div>
            </section>`
          : ''
      }

      <div class="profile-tabs-scroll" role="tablist">
        ${sectionMetaList
          .map(
            (m) => `<button type="button" class="profile-tab-btn ${effectiveTab === m.key ? 'active' : ''}" data-profile-tab="${escapeHtml(m.key)}">${escapeHtml(m.title)}</button>`
          )
          .join('')}
        <button type="button" class="profile-tab-btn ${effectiveTab === 'all' ? 'active' : ''}" data-profile-tab="all">Показать всё сразу</button>
        <button type="button" class="profile-tab-btn ${effectiveTab === 'rp' ? 'active' : ''}" data-profile-tab="rp">★ Профиль для ролевой игры</button>
      </div>

      ${activeContentHtml}
    `;
  }

  // 6. ГЕНЕРАТОР ПРОФИЛЕЙ ДЛЯ ROLEPLAY (с выбором строгости канона и ИИ-профилями)
  function renderRpGeneratorView() {
    const allProfiles = getAllReadyProfiles();
    const ch = getProfileByKey(state.rpCharKey);
    const periods = ch.periods || [];
    const period = periods.find((p) => p.id === state.rpPeriodId) || periods[0];
    const promptText = generateRoleplayPrompt(
      ch.id,
      period ? period.id : 'all',
      state.rpStrictness,
      state.rpFormat,
      state.rpSections
    );

    const sectionCheckboxes = [
      { key: 'psychology', label: 'Характер и психология' },
      { key: 'behavior', label: 'Поведение в ситуациях' },
      { key: 'speech', label: 'Манера речи и словарь' },
      { key: 'emotions', label: 'Эмоциональные реакции' },
      { key: 'relationships', label: 'Отношения с окружающими' },
      { key: 'habits', label: 'Привычки по канону' },
      { key: 'canonRules', label: 'Ограничения каноничности' },
    ];

    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">Генератор профиля для Roleplay</h1>
            <p class="section-subtitle">
              Использует сохранённые профили AnimeSoul AI и демонстрационные анкеты с настройкой периода, строгости канона и формата
            </p>
          </div>
        </div>

        <div class="rp-generator-grid">
          <div class="rp-controls-card" style="display:flex; flex-direction:column; gap:14px;">
            <div>
              <label for="rpCharSelect" style="display:block; font-size:0.84rem; font-weight:700; margin-bottom:6px;">1. Персонаж</label>
              <select class="select-control" id="rpCharSelect" style="width:100%;">
                ${allProfiles
                  .map(
                    (c) => `<option value="${escapeHtml(c.id)}" ${c.id === ch.id ? 'selected' : ''}>${escapeHtml(c.nameRu)} (${escapeHtml(c.animeTitleRu)})${c.isAiGenerated ? ' [ИИ]' : ''}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div>
              <label for="rpPeriodSelect" style="display:block; font-size:0.84rem; font-weight:700; margin-bottom:6px;">2. Сюжетный период</label>
              <select class="select-control" id="rpPeriodSelect" style="width:100%;">
                ${periods
                  .map(
                    (p) => `<option value="${escapeHtml(p.id)}" ${period && p.id === period.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div>
              <label for="rpStrictnessSelect" style="display:block; font-size:0.84rem; font-weight:700; margin-bottom:6px;">3. Строгость соблюдения канона</label>
              <select class="select-control" id="rpStrictnessSelect" style="width:100%;">
                <option value="max" ${state.rpStrictness === 'max' ? 'selected' : ''}>Максимальная (только факты и высокая уверенность)</option>
                <option value="balanced" ${state.rpStrictness === 'balanced' ? 'selected' : ''}>Сбалансированная (факты + обоснованные выводы)</option>
                <option value="extended" ${state.rpStrictness === 'extended' ? 'selected' : ''}>Расширенная (включая осторожные гипотезы)</option>
              </select>
            </div>

            <div>
              <label for="rpFormatSelect" style="display:block; font-size:0.84rem; font-weight:700; margin-bottom:6px;">4. Формат промпта</label>
              <select class="select-control" id="rpFormatSelect" style="width:100%;">
                <option value="universal" ${state.rpFormat === 'universal' ? 'selected' : ''}>Универсальный (ChatGPT / Gemini / DeepSeek)</option>
                <option value="compact" ${state.rpFormat === 'compact' ? 'selected' : ''}>Компактная карточка (Character.AI / SillyTavern)</option>
                <option value="developer" ${state.rpFormat === 'developer' ? 'selected' : ''}>System Prompt (API / разработчик)</option>
              </select>
            </div>

            <div>
              <div style="font-size:0.84rem; font-weight:700;">5. Разделы промпта</div>
              <div class="checkbox-grid">
                ${sectionCheckboxes
                  .map(
                    (cb) => `<label class="checkbox-pill"><input type="checkbox" data-rp-sec="${cb.key}" ${state.rpSections[cb.key] ? 'checked' : ''} /><span>${escapeHtml(cb.label)}</span></label>`
                  )
                  .join('')}
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:10px;">
              <button type="button" class="btn-primary" id="generateAiRpPromptBtn" ${state.rpAiGenerating ? 'disabled' : ''}>
                ${state.rpAiGenerating ? 'Генерация через ИИ...' : '✦ Сгенерировать через подключённый ИИ'}
              </button>
              <button type="button" class="btn-secondary" id="copyRpMainBtn">Скопировать профиль</button>
            </div>
            ${
              state.rpAiError
                ? `<div class="demo-warning-banner" style="border-color:rgba(248,113,113,0.45);"><span>⚠</span><span>${escapeHtml(state.rpAiError)}</span></div>`
                : state.rpAiProviderInfo
                ? `<div class="demo-warning-banner" style="border-color:rgba(52,211,153,0.45);"><span>✓</span><span>Сгенерировано реальной моделью: ${escapeHtml(state.rpAiProviderInfo)}</span></div>`
                : ''
            }
          </div>

          <div class="rp-output-card" style="display:flex; flex-direction:column; gap:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <strong>Готовый промпт для AI Roleplay</strong>
              <span class="tag-pill">${promptText.length} символов</span>
            </div>
            <textarea class="rp-textarea" id="rpOutputTextarea" readonly>${escapeHtml(promptText)}</textarea>
            <div style="display:flex; flex-wrap:wrap; gap:10px;">
              <button type="button" class="btn-primary" id="copyRpSecondaryBtn">Скопировать профиль</button>
              <button type="button" class="btn-secondary" data-open-char="${escapeHtml(ch.id)}">Открыть страницу персонажа</button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // 7. НАСТРОЙКИ ИИ И СТАТУС СЕРВЕРА (5 ПРОВАЙДЕРОВ, БЕЗОПАСНОЕ СЕРВЕРНОЕ ХРАНЕНИЕ, ТЕСТ ПОДКЛЮЧЕНИЯ)
  function renderAiStatusView() {
    const health = Backend.getHealthSnapshot();
    const settingsData = state.aiSettingsData || {
      connected: false,
      catalog: Backend.PROVIDER_CATALOG_FALLBACK,
      saved_providers: [],
      active_provider: null,
      env_fallback_configured: false,
    };
    const catalog = settingsData.catalog && settingsData.catalog.length
      ? settingsData.catalog
      : Backend.PROVIDER_CATALOG_FALLBACK;
    const selectedMeta = catalog.find((p) => p.id === state.aiFormProvider) || catalog[0];
    const savedForSelected = (settingsData.saved_providers || []).find((s) => s.provider_id === selectedMeta.id);

    const leftChar = getProfileByKey(state.compareLeftId);
    const rightChar = getProfileByKey(state.compareRightId);
    const getTrait = (ch, secKey, idx) =>
      ch.sections && ch.sections[secKey] && ch.sections[secKey][idx] ? ch.sections[secKey][idx].value : '—';

    const savedRowsHtml = (settingsData.saved_providers || []).length
      ? (settingsData.saved_providers || [])
          .map(
            (sp) => `
            <div class="trait-item" style="display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div>
                  <strong>${escapeHtml(sp.display_name || sp.provider_id)}</strong>
                  <span style="font-size:0.8rem; color:var(--text-muted); margin-left:8px;">Модель: ${escapeHtml(sp.active_model)}</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">
                  ${sp.is_active ? '<span class="canon-pill canon">Активен</span>' : '<span class="tag-pill">Сохранён</span>'}
                  ${
                    sp.last_test_status === 'ok'
                      ? '<span class="canon-pill canon">Проверен</span>'
                      : sp.last_test_status === 'error'
                      ? '<span class="canon-pill unknown">Ошибка теста</span>'
                      : ''
                  }
                </div>
              </div>
              <div style="font-size:0.82rem; color:var(--text-secondary);">
                API-ключ (зашифрован на сервере): <code>${escapeHtml(sp.key_masked)}</code>
                ${sp.last_test_message ? `<div style="margin-top:4px; color:var(--text-muted);">${escapeHtml(sp.last_test_message)}</div>` : ''}
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                ${
                  !sp.is_active
                    ? `<button type="button" class="btn-secondary" style="min-height:36px; padding:6px 12px; font-size:0.82rem;" data-activate-provider="${escapeHtml(sp.provider_id)}">Сделать активным</button>`
                    : ''
                }
                <button type="button" class="seg-btn" style="min-height:36px;" data-edit-provider="${escapeHtml(sp.provider_id)}">Изменить модель / ключ</button>
                <button type="button" class="seg-btn" style="min-height:36px; color:#fca5a5; border-color:rgba(248,113,113,0.35);" data-delete-provider="${escapeHtml(sp.provider_id)}">Удалить ключ</button>
              </div>
            </div>
          `
          )
          .join('')
      : `<p style="font-size:0.86rem; color:var(--text-muted);">Сохранённых провайдеров пока нет. Выберите провайдера выше, введите ключ и сохраните его на сервере.</p>`;

    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">Настройки ИИ — AnimeSoul 4.0</h1>
            <p class="section-subtitle">
              Подключение к реальному FastAPI-серверу (Render / VPS) и провайдерам Google Gemini, OpenRouter, OpenAI, DeepSeek и другим OpenAI-совместимым API. API-ключи хранятся только на сервере в зашифрованном виде.
            </p>
          </div>
          <button type="button" class="btn-secondary" id="recheckBackendBtn" ${state.aiCheckingServer ? 'disabled' : ''}>
            ${state.aiCheckingServer ? 'Проверка сервера...' : '↻ Проверить сервер'}
          </button>
        </div>

        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>Адрес сервера (API_BASE_URL)</span>
            <span class="canon-pill ${health.connected ? 'canon' : 'unknown'}">${health.connected ? 'Сервер работает' : 'Не подключён'}</span>
          </div>
          <p style="font-size:0.84rem; color:var(--text-secondary); margin-bottom:10px;">
            Укажите URL вашего развёрнутого FastAPI-сервера (например, на Render: <code>https://animesoul-4.onrender.com</code>). Если сайт открыт прямо с домена Render, адрес определяется автоматически.
          </p>
          <form id="apiBaseForm" class="ai-server-url-row">
            <input
              type="url"
              class="input-control"
              id="apiBaseUrlInput"
              value="${escapeHtml(state.aiApiBaseInput || Backend.getConfiguredApiBase() || '')}"
              placeholder="https://animesoul-4.onrender.com"
              autocomplete="url"
            />
            <button type="submit" class="btn-primary" id="saveApiBaseBtn" ${state.aiCheckingServer ? 'disabled' : ''}>
              ${state.aiCheckingServer ? 'Подключение...' : 'Подключить сервер'}
            </button>
            ${
              Backend.getConfiguredApiBase()
                ? `<button type="button" class="btn-secondary" id="resetApiBaseBtn">Сбросить URL</button>`
                : ''
            }
          </form>
        </section>

        ${(() => {
          const testChecks = (state.aiTestResult && state.aiTestResult.checks) || null;
          const serverOk = health.connected;
          const providerConnected = testChecks ? Boolean(testChecks.provider_connected) : (serverOk && health.aiConfigured && health.lastTestStatus !== 'error');
          const keyValid = testChecks
            ? testChecks.api_key_valid
            : (serverOk && health.aiConfigured ? (health.lastTestStatus === 'ok' ? true : health.lastTestStatus === 'error' ? false : null) : false);
          const modelOk = testChecks
            ? testChecks.model_available
            : (serverOk && health.aiConfigured ? (health.lastTestStatus === 'ok' ? true : health.lastTestStatus === 'error' ? false : null) : false);
          const hasErr = !serverOk || (state.aiTestResult && !state.aiTestResult.ok) || health.lastTestStatus === 'error';
          const errText = !serverOk
            ? Backend.getNotConnectedMessage()
            : (state.aiTestResult && !state.aiTestResult.ok && state.aiTestResult.message)
              || (health.lastTestStatus === 'error' && health.lastTestMessage)
              || '';

          return `
            <div class="ai-checks-grid">
              <div class="ai-check-pill ${serverOk ? 'ok' : 'err'}">
                <span>${serverOk ? '●' : '✕'}</span>
                <div><strong>Сервер работает</strong><div style="font-size:0.75rem; opacity:0.85;">${serverOk ? `API v${escapeHtml(health.version)} · БД: ${escapeHtml(health.database)}` : 'Нет соединения'}</div></div>
              </div>
              <div class="ai-check-pill ${providerConnected ? 'ok' : (serverOk ? 'warn' : 'idle')}">
                <span>${providerConnected ? '●' : '○'}</span>
                <div><strong>Провайдер подключён</strong><div style="font-size:0.75rem; opacity:0.85;">${serverOk && health.aiConfigured ? escapeHtml(health.providerName || health.provider) : 'Не настроен'}</div></div>
              </div>
              <div class="ai-check-pill ${keyValid === true ? 'ok' : keyValid === false ? 'err' : 'warn'}">
                <span>${keyValid === true ? '✓' : keyValid === false ? '✕' : '?'}</span>
                <div><strong>API-ключ действителен</strong><div style="font-size:0.75rem; opacity:0.85;">${keyValid === true ? 'Подтверждён тестом' : keyValid === false ? 'Недействителен / отсутствует' : 'Нажмите «Проверить»'}</div></div>
              </div>
              <div class="ai-check-pill ${modelOk === true ? 'ok' : modelOk === false ? 'err' : 'warn'}">
                <span>${modelOk === true ? '✓' : modelOk === false ? '✕' : '?'}</span>
                <div><strong>Модель доступна</strong><div style="font-size:0.75rem; opacity:0.85;">${serverOk && health.model ? escapeHtml(health.model) : (modelOk === false ? 'Недоступна' : 'Не проверена')}</div></div>
              </div>
              ${
                hasErr
                  ? `<div class="ai-check-pill err">
                      <span>⚠</span>
                      <div><strong>Ошибка подключения</strong><div style="font-size:0.75rem; opacity:0.9;">${serverOk ? 'Проверьте ключ/модель ниже' : 'Разверните сервер на Render'}</div></div>
                    </div>`
                  : ''
              }
            </div>
            ${
              !serverOk
                ? `<div class="demo-warning-banner" style="margin-top:14px; border-color:rgba(251,191,36,0.45); flex-direction:column; align-items:flex-start; gap:6px;">
                    <div><strong>⚠ Статический предпросмотр без активного сервера:</strong> ${escapeHtml(errText)}</div>
                    <div style="font-size:0.82rem; color:var(--text-secondary);">
                      1) Загрузите проект из архива на GitHub и разверните Web Service на <strong>Render</strong> (файл <code>render.yaml</code> уже готов).<br>
                      2) Скопируйте выданный адрес (<code>https://...onrender.com</code>) и вставьте его в поле <strong>API_BASE_URL</strong> выше.<br>
                      3) Нажмите «Подключить сервер», введите API-ключ провайдера и нажмите «Сохранить и активировать».
                    </div>
                  </div>`
                : ''
            }
          `;
        })()}

        <section class="profile-section-card" style="margin-top:18px;">
          <div class="profile-section-title">
            <span>Подключение ИИ-провайдера</span>
            <span class="canon-pill canon">Шифрование ключей на сервере</span>
          </div>

          <form id="aiSettingsForm" style="display:flex; flex-direction:column; gap:14px;">
            <div class="filter-row">
              <div style="flex:1; min-width:220px;">
                <label for="aiProviderSelect" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">1. Провайдер ИИ</label>
                <select class="select-control" id="aiProviderSelect" style="width:100%;">
                  ${catalog
                    .map(
                      (p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedMeta.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div style="flex:1; min-width:220px;">
                <label for="aiModelInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">2. Модель</label>
                <input
                  type="text"
                  class="input-control"
                  id="aiModelInput"
                  style="width:100%;"
                  value="${escapeHtml(state.aiFormModel || selectedMeta.default_model)}"
                  placeholder="${escapeHtml(selectedMeta.default_model)}"
                  required
                />
              </div>
            </div>

            ${
              selectedMeta.suggested_models && selectedMeta.suggested_models.length
                ? `<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                    <span style="font-size:0.76rem; color:var(--text-muted);">Рекомендуемые модели:</span>
                    ${selectedMeta.suggested_models
                      .map(
                        (m) => `<button type="button" class="quick-chip" data-pick-model="${escapeHtml(m)}">${escapeHtml(m)}</button>`
                      )
                      .join('')}
                  </div>`
                : ''
            }

            ${
              selectedMeta.id === 'openrouter'
                ? `<div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
                    <button type="button" class="btn-secondary" id="loadOpenRouterModelsBtn" ${state.openRouterLoading ? 'disabled' : ''}>
                      ${state.openRouterLoading ? 'Загрузка моделей OpenRouter...' : '↻ Загрузить список моделей OpenRouter'}
                    </button>
                    ${
                      state.openRouterModels.length
                        ? `<select class="select-control" id="openRouterModelSelect" style="flex:1; min-width:240px;">
                            <option value="">Выберите модель из каталога OpenRouter (${state.openRouterModels.length})...</option>
                            ${state.openRouterModels
                              .map(
                                (m) => `<option value="${escapeHtml(m.id)}" ${state.aiFormModel === m.id ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.id)})</option>`
                              )
                              .join('')}
                          </select>`
                        : ''
                    }
                  </div>`
                : ''
            }

            ${
              selectedMeta.requires_base_url
                ? `<div>
                    <label for="aiBaseUrlInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">Базовый URL OpenAI-совместимого API</label>
                    <input
                      type="url"
                      class="input-control"
                      id="aiBaseUrlInput"
                      style="width:100%;"
                      value="${escapeHtml(state.aiFormBaseUrl || selectedMeta.default_base_url)}"
                      placeholder="https://api.example.com/v1"
                    />
                  </div>`
                : ''
            }

            <div>
              <label for="aiApiKeyInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">
                3. API-ключ ${savedForSelected ? `(уже сохранён: ${escapeHtml(savedForSelected.key_masked)} — оставьте пустым, чтобы не менять)` : '(передаётся только на сервер)'}
              </label>
              <input
                type="password"
                class="input-control"
                id="aiApiKeyInput"
                style="width:100%;"
                autocomplete="new-password"
                placeholder="${savedForSelected ? 'Введите новый ключ только для замены...' : 'Вставьте API-ключ выбранного провайдера...'}"
              />
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:10px;">
              <button type="submit" class="btn-primary" id="saveAiSettingsBtn" ${state.aiSaving ? 'disabled' : ''}>
                ${state.aiSaving ? 'Сохранение...' : 'Сохранить и активировать'}
              </button>
              <button type="button" class="btn-secondary" id="testAiConnectionBtn" ${state.aiTesting ? 'disabled' : ''}>
                ${state.aiTesting ? 'Проверка подключения...' : 'Проверить подключение'}
              </button>
            </div>
          </form>

          ${
            state.aiTestResult
              ? `<div class="demo-warning-banner" id="aiTestResultBox" style="margin-top:14px; border-color:${
                  state.aiTestResult.ok ? 'rgba(52,211,153,0.45)' : 'rgba(248,113,113,0.45)'
                };">
                  <span>${state.aiTestResult.ok ? '✓' : '⚠'}</span>
                  <span>${escapeHtml(state.aiTestResult.message)}</span>
                </div>`
              : ''
          }
        </section>

        <section class="profile-section-card" style="margin-top:18px;">
          <h2 class="profile-section-title">Подключённые провайдеры на сервере</h2>
          <div class="trait-list">${savedRowsHtml}</div>
        </section>

        <section class="profile-section-card" style="margin-top:18px;">
          <h2 class="profile-section-title">Каноническое сравнение двух персонажей</h2>
          <div class="filter-row">
            <select class="select-control" id="compareLeftSelect">
              ${CharactersData.DEMO_CHARACTERS.map(
                (c) => `<option value="${escapeHtml(c.id)}" ${c.id === leftChar.id ? 'selected' : ''}>${escapeHtml(c.nameRu)}</option>`
              ).join('')}
            </select>
            <select class="select-control" id="compareRightSelect">
              ${CharactersData.DEMO_CHARACTERS.map(
                (c) => `<option value="${escapeHtml(c.id)}" ${c.id === rightChar.id ? 'selected' : ''}>${escapeHtml(c.nameRu)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="compare-grid">
            ${[leftChar, rightChar]
              .map(
                (c) => `
                <div class="trait-item">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <strong>${escapeHtml(c.nameRu)}</strong>
                    <button type="button" class="link-btn" data-open-char="${escapeHtml(c.id)}">Профиль →</button>
                  </div>
                  <p class="trait-value" style="margin-bottom:6px;"><strong style="color:var(--accent-blue);">Мотивация:</strong> ${escapeHtml(getTrait(c, 'psychology', 0))}</p>
                  <p class="trait-value" style="margin-bottom:6px;"><strong style="color:var(--accent-violet-soft);">Речь:</strong> ${escapeHtml(getTrait(c, 'speech', 0))}</p>
                  <p class="trait-value"><strong style="color:var(--accent-blue);">Поведение:</strong> ${escapeHtml(getTrait(c, 'behavior', 0))}</p>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      </section>
    `;
  }

  // 7.5 ANIMESOUL RP STUDIO — КОНСТРУКТОР МИРОВ, CROSS-ANIME, OC, ИИ-ЧАТ И БИБЛИОТЕКА СЦЕНАРИЕВ
  function renderRPStudioView() {
    const sc = state.rpsScenario;
    const health = Backend.getHealthSnapshot();
    const modeObj = RPStudio.MODES.find((m) => m.id === sc.mode) || RPStudio.MODES[0];
    const allParticipants = [
      ...(sc.characters || []).map((c) => c.nameRu),
      ...(sc.ocs || []).map((o) => `${o.name} (OC)`),
    ];

    let tabBodyHtml = '';

    // ВКЛАДКА 1: ИИ-КОНСТРУКТОР СЦЕНАРИЯ (ЦЕНТРАЛЬНЫЙ ДИАЛОГ)
    if (state.rpsSubTab === 'builder') {
      const sug = sc.lastSuggestions;
      tabBodyHtml = `
        <div class="rps-mode-grid">
          ${RPStudio.MODES.map(
            (m) => `
            <button type="button" class="rps-mode-card ${sc.mode === m.id ? 'active' : ''}" data-rps-mode="${m.id}">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong>${escapeHtml(m.title)}</strong>
                ${sc.mode === m.id ? '<span class="canon-pill canon">Выбран</span>' : ''}
              </div>
              <span style="font-size:0.82rem; color:var(--text-secondary); line-height:1.4;">${escapeHtml(m.desc)}</span>
            </button>
          `
          ).join('')}
        </div>

        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>ИИ-конструктор сценария (${escapeHtml(modeObj.short)})</span>
            <span class="canon-pill ${health.aiConfigured ? 'canon' : 'inference'}">
              ${health.aiConfigured ? `ИИ: ${escapeHtml(health.provider)}` : 'Требуется ИИ в Настройках'}
            </span>
          </div>

          <div class="rps-chat-box" id="rpsChatBox">
            ${(sc.chatHistory || [])
              .map(
                (msg) => `
                <div class="rps-msg ${msg.role === 'user' ? 'user' : 'assistant'}">
                  <div style="font-size:0.72rem; color:var(--text-muted); margin-bottom:4px;">
                    ${msg.role === 'user' ? 'Вы' : 'AnimeSoul RP Studio AI'}
                  </div>
                  ${escapeHtml(msg.content)}
                </div>
              `
              )
              .join('')}
            ${state.rpsChatLoading ? '<div class="rps-msg assistant">ИИ анализирует идею и подбирает развитие мира...</div>' : ''}
          </div>

          ${
            sug && ((sug.clarifying_questions && sug.clarifying_questions.length) || (sug.suggested_characters && sug.suggested_characters.length))
              ? `<div class="status-card" style="margin-top:12px;">
                  ${
                    sug.clarifying_questions && sug.clarifying_questions.length
                      ? `<div style="margin-bottom:8px;">
                          <strong style="font-size:0.84rem;">Уточняющие вопросы ИИ:</strong>
                          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
                            ${sug.clarifying_questions
                              .map((q) => `<button type="button" class="quick-chip" data-rps-fill-chat="${escapeHtml(q)}">${escapeHtml(q)}</button>`)
                              .join('')}
                          </div>
                        </div>`
                      : ''
                  }
                  ${
                    sug.suggested_characters && sug.suggested_characters.length
                      ? `<div>
                          <strong style="font-size:0.84rem;">Предложенные персонажи:</strong>
                          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
                            ${sug.suggested_characters
                              .map(
                                (c) => `<button type="button" class="quick-chip" data-rps-quick-search-char="${escapeHtml(c.name_en || c.name_ru)}">
                                  + Найти ${escapeHtml(c.name_ru)} (${escapeHtml(c.anime_ru || '')})
                                </button>`
                              )
                              .join('')}
                          </div>
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }

          ${
            state.rpsChatError
              ? `<div class="demo-warning-banner" style="margin-top:12px;">
                  <span>ℹ</span>
                  <span>${escapeHtml(state.rpsChatError)}</span>
                </div>`
              : ''
          }

          <form class="rps-chat-form" id="rpsChatForm">
            <textarea
              id="rpsChatInput"
              placeholder="Свободно опишите идею сценария, желаемую эпоху, героев из разных аниме или попросите ИИ внести изменения..."
            >${escapeHtml(state.rpsChatInput)}</textarea>
            <button type="submit" class="btn-primary" ${state.rpsChatLoading ? 'disabled' : ''}>
              ${state.rpsChatLoading ? 'Думаю...' : 'Отправить ИИ'}
            </button>
          </form>

          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; align-items:center;">
            <span style="font-size:0.76rem; color:var(--text-muted);">Быстрые идеи:</span>
            ${RPStudio.QUICK_IDEA_PROMPTS.map(
              (idea, idx) => `<button type="button" class="quick-chip" data-rps-fill-chat="${escapeHtml(idea)}">Идея #${idx + 1}</button>`
            ).join('')}
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:16px; padding-top:12px; border-top:1px solid var(--border-subtle);">
            <button type="button" class="btn-secondary" data-rps-tab="world">
              Мир и герои (${sc.characters.length + sc.ocs.length}) →
            </button>
            <button type="button" class="btn-secondary" data-rps-tab="oc">
              Свои персонажи (${state.rpsOCs.length})
            </button>
            <button type="button" class="btn-primary" data-rps-tab="prompt">
              Перейти к генерации RP-промпта →
            </button>
          </div>
        </section>
      `;
    }

    // ВКЛАДКА 2: МИР, CROSS ANIME UNIVERSE И ОТНОШЕНИЯ
    else if (state.rpsSubTab === 'world') {
      tabBodyHtml = `
        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>1. Параметры вселенной (${escapeHtml(modeObj.title)})</span>
          </div>
          <div class="rps-form-grid">
            <div>
              <label for="rpsTitleInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">Название сценария</label>
              <input type="text" class="input-control" id="rpsTitleInput" style="width:100%;" value="${escapeHtml(sc.title)}" placeholder="Например: Хроники Разлома — Атака титанов × Наруто" />
            </div>
            <div>
              <label for="rpsEraInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">
                ${sc.mode === 'canon' ? 'Сюжетный период канона' : 'Эпоха / сеттинг (средневековье, современность, будущее...)'}
              </label>
              <input type="text" class="input-control" id="rpsEraInput" style="width:100%;" value="${escapeHtml(sc.mode === 'canon' ? sc.universe.storyPeriod : sc.universe.era)}" placeholder="${sc.mode === 'canon' ? 'Например: 57-я вылазка за стены / арка Марлии' : 'Например: Тёмное средневековье с магией и орденами'}" />
            </div>
          </div>

          <div style="margin-top:12px;">
            <label for="rpsLoreInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">Описание мира, история, география и правила</label>
            <textarea class="input-control" id="rpsLoreInput" style="width:100%; min-height:84px; padding:10px 12px;" placeholder="Опишите устройство общества, организации, конфликты или альтернативные события (либо поручите это ИИ в чате)...">${escapeHtml(sc.universe.worldLore || '')}</textarea>
          </div>

          <div style="margin-top:12px;">
            <label for="rpsStartInput" style="display:block; font-size:0.82rem; font-weight:700; margin-bottom:6px;">Начальная ситуация (стартовая сцена)</label>
            <textarea class="input-control" id="rpsStartInput" style="width:100%; min-height:64px; padding:10px 12px;" placeholder="Где и с чего начинается ролевая игра?">${escapeHtml(sc.universe.startingSituation || '')}</textarea>
          </div>
        </section>

        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>2. Выбранные аниме-вселенные (${sc.universe.selectedAnimes.length})</span>
            <span class="tag-pill">Поддержка Cross Anime Universe</span>
          </div>
          <form class="filter-row" id="rpsAnimeSearchForm">
            <input type="text" class="input-control" id="rpsAnimeSearchInput" value="${escapeHtml(state.rpsAnimeSearchQuery)}" placeholder="Найти любое аниме (Атака титанов, Наруто, Магическая битва, Монстр...)" />
            <button type="submit" class="btn-primary" style="min-height:42px;" ${state.rpsAnimeSearchLoading ? 'disabled' : ''}>${state.rpsAnimeSearchLoading ? 'Поиск...' : 'Найти аниме'}</button>
          </form>

          ${
            sc.universe.selectedAnimes.length
              ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:12px;">
                  ${sc.universe.selectedAnimes
                    .map(
                      (a) => `<span class="canon-pill canon" style="display:inline-flex; align-items:center; gap:6px;">
                        ${escapeHtml(a.titleRu)}
                        <button type="button" data-rps-remove-anime="${a.anilistId}" style="background:none; border:none; color:inherit; cursor:pointer; font-weight:800;">×</button>
                      </span>`
                    )
                    .join('')}
                </div>`
              : '<p style="font-size:0.84rem; color:var(--text-muted); margin-top:8px;">Пока не выбрано ни одного аниме (для «Собственного мира» это необязательно).</p>'
          }

          ${
            state.rpsAnimeSearchResults.length
              ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:12px;">
                  ${state.rpsAnimeSearchResults
                    .map(
                      (a) => `<button type="button" class="quick-chip" data-rps-add-anime='${escapeHtml(
                        JSON.stringify({ anilistId: a.anilistId, malId: a.malId, titleRu: a.titleRu, titleEn: a.titleEn })
                      )}'>+ ${escapeHtml(a.titleRu)} (${escapeHtml(a.year || '')})</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </section>

        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>3. Персонажи сценария — Cross Anime Universe (${sc.characters.length})</span>
            <span class="canon-pill inference">Характеры сохраняются строго по канону</span>
          </div>

          <form class="filter-row" id="rpsCharSearchForm">
            <input type="text" class="input-control" id="rpsCharSearchInput" value="${escapeHtml(state.rpsCharSearchQuery)}" placeholder="Найти любого персонажа из любого аниме (Микаса, Наруто, Саске, Годзё, L...)" />
            <button type="submit" class="btn-primary" style="min-height:42px;" ${state.rpsCharSearchLoading ? 'disabled' : ''}>${state.rpsCharSearchLoading ? 'Поиск...' : 'Найти в базе'}</button>
          </form>

          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; align-items:center;">
            <span style="font-size:0.76rem; color:var(--text-muted);">Быстро добавить готовые профили:</span>
            ${getAllReadyProfiles()
              .slice(0, 6)
              .map(
                (ch) => `<button type="button" class="quick-chip" data-rps-add-char='${escapeHtml(
                  JSON.stringify({
                    id: ch.anilistCharacterId || ch.id,
                    demoId: ch.id,
                    nameRu: ch.nameRu,
                    nameFull: ch.nameEn,
                    animeTitleRu: ch.animeTitleRu,
                    imageLarge: ch.imageLarge || ch.imageMedium || '',
                  })
                )}'>+ ${escapeHtml(ch.nameRu)}</button>`
              )
              .join('')}
          </div>

          ${
            state.rpsCharSearchResults.length
              ? `<div class="rps-roster-grid" style="margin-top:12px;">
                  ${state.rpsCharSearchResults
                    .map((c) => {
                      const loc = Localization.localizeCharacter(c);
                      const mNode = c.media && c.media.nodes && c.media.nodes[0];
                      const aRu = mNode ? Localization.localizeAnime(mNode).titleRu : 'Аниме';
                      const img = AniList.getHdPortrait(c.image);
                      return `
                        <div class="rps-roster-chip">
                          <div class="rps-roster-avatar">${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(loc.nameRu)}" loading="lazy" />` : ''}</div>
                          <div style="flex:1; min-width:0;">
                            <div style="font-weight:700; font-size:0.86rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(loc.nameRu)}</div>
                            <div style="font-size:0.74rem; color:var(--accent-blue); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(aRu)}</div>
                            <button type="button" class="seg-btn" style="margin-top:4px; padding:4px 8px; font-size:0.74rem;" data-rps-add-char='${escapeHtml(
                              JSON.stringify({
                                id: c.id,
                                nameRu: loc.nameRu,
                                nameFull: c.name.full,
                                animeTitleRu: aRu,
                                imageLarge: img,
                              })
                            )}'>+ В сценарий</button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
              : ''
          }

          <div class="rps-roster-grid" style="margin-top:14px;">
            ${
              sc.characters.length
                ? sc.characters
                    .map(
                      (c) => `
                      <div class="rps-roster-chip">
                        <div class="rps-roster-avatar">${c.imageLarge ? `<img src="${escapeHtml(c.imageLarge)}" alt="${escapeHtml(c.nameRu)}" loading="lazy" />` : ''}</div>
                        <div style="flex:1; min-width:0;">
                          <div style="font-weight:700; font-size:0.88rem;">${escapeHtml(c.nameRu)}</div>
                          <div style="font-size:0.76rem; color:var(--accent-blue);">${escapeHtml(c.animeTitleRu || '')}</div>
                          <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap;">
                            ${
                              c.demoId
                                ? `<button type="button" class="link-btn" style="font-size:0.74rem;" data-open-char="${escapeHtml(c.demoId)}">Профиль</button>`
                                : ''
                            }
                            <button type="button" class="link-btn" style="font-size:0.74rem; color:#fca5a5;" data-rps-remove-char="${escapeHtml(String(c.id))}">Убрать</button>
                          </div>
                        </div>
                      </div>
                    `
                    )
                    .join('')
                : '<p style="font-size:0.84rem; color:var(--text-muted); grid-column:1/-1;">Добавьте персонажей из одного или разных аниме выше.</p>'
            }
          </div>
        </section>

        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>4. Отношения между персонажами (${sc.relationships.length})</span>
          </div>
          <form id="rpsRelForm" class="rps-form-grid" style="margin-bottom:12px;">
            <input type="text" class="input-control" id="rpsRelFrom" list="rpsParticipantsList" value="${escapeHtml(state.rpsRelFrom)}" placeholder="Персонаж А (например: Микаса Аккерман)" />
            <input type="text" class="input-control" id="rpsRelTo" list="rpsParticipantsList" value="${escapeHtml(state.rpsRelTo)}" placeholder="Персонаж Б (например: Наруто Удзумаки)" />
            <input type="text" class="input-control" id="rpsRelType" value="${escapeHtml(state.rpsRelType)}" placeholder="Тип связи (союзники, соперники, наставник...)" />
            <input type="text" class="input-control" id="rpsRelDesc" value="${escapeHtml(state.rpsRelDesc)}" placeholder="Детали / как оказались вместе в этом мире" />
            <button type="submit" class="btn-secondary" style="min-height:42px;">+ Добавить связь</button>
          </form>
          <datalist id="rpsParticipantsList">
            ${allParticipants.map((n) => `<option value="${escapeHtml(n)}"></option>`).join('')}
          </datalist>
          <div class="trait-list">
            ${
              sc.relationships.length
                ? sc.relationships
                    .map(
                      (r) => `
                      <div class="trait-item" style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                        <div>
                          <strong>${escapeHtml(r.fromName)} ↔ ${escapeHtml(r.toName)}</strong>
                          ${r.type ? `<span class="tag-pill" style="margin-left:6px;">${escapeHtml(r.type)}</span>` : ''}
                          ${r.description ? `<p class="trait-value" style="margin-top:4px;">${escapeHtml(r.description)}</p>` : ''}
                        </div>
                        <button type="button" class="link-btn" style="color:#fca5a5;" data-rps-remove-rel="${escapeHtml(r.id)}">Удалить</button>
                      </div>
                    `
                    )
                    .join('')
                : '<p style="font-size:0.84rem; color:var(--text-muted);">Вы можете задать связи вручную или попросить ИИ продумать их в диалоге.</p>'
            }
          </div>
        </section>
      `;
    }

    // ВКЛАДКА 3: РЕДАКТОР СОБСТВЕННЫХ ПЕРСОНАЖЕЙ (OC + НА ОСНОВЕ СЕБЯ)
    else if (state.rpsSubTab === 'oc') {
      const oc = state.rpsEditingOC;
      tabBodyHtml = `
        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>${oc.id ? 'Редактирование OC' : 'Создать собственного персонажа (OC)'}</span>
            <label class="checkbox-pill" style="margin:0;">
              <input type="checkbox" id="ocSelfInsertCheck" ${oc.is_self_insert ? 'checked' : ''} />
              <span>Персонаж на основе самого себя</span>
            </label>
          </div>

          <form id="rpsOcForm" style="display:flex; flex-direction:column; gap:12px;">
            <div class="rps-form-grid">
              <div>
                <label for="ocName" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Имя *</label>
                <input type="text" class="input-control" id="ocName" style="width:100%;" value="${escapeHtml(oc.name)}" placeholder="Имя персонажа" required />
              </div>
              <div>
                <label for="ocAge" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Возраст</label>
                <input type="text" class="input-control" id="ocAge" style="width:100%;" value="${escapeHtml(oc.age)}" placeholder="Например: 19 лет" />
              </div>
              <div>
                <label for="ocGender" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Пол</label>
                <input type="text" class="input-control" id="ocGender" style="width:100%;" value="${escapeHtml(oc.gender)}" placeholder="Мужской / Женский / др." />
              </div>
              <div>
                <label for="ocRole" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Роль в сценарии</label>
                <input type="text" class="input-control" id="ocRole" style="width:100%;" value="${escapeHtml(oc.scenario_role)}" placeholder="Например: Стратег отряда / Независимый охотник" />
              </div>
            </div>

            <div class="rps-form-grid">
              <div>
                <label for="ocAppearance" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Внешность</label>
                <textarea class="input-control" id="ocAppearance" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Черты лица, одежда, отличительные детали...">${escapeHtml(oc.appearance)}</textarea>
              </div>
              <div>
                <label for="ocPersonality" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Характер</label>
                <textarea class="input-control" id="ocPersonality" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Сильные и слабые стороны, темперамент, принципы...">${escapeHtml(oc.personality)}</textarea>
              </div>
              <div>
                <label for="ocBiography" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Биография</label>
                <textarea class="input-control" id="ocBiography" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Прошлое и ключевые события жизни...">${escapeHtml(oc.biography)}</textarea>
              </div>
              <div>
                <label for="ocHabits" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Привычки</label>
                <textarea class="input-control" id="ocHabits" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Характерные жесты, манеры, привычки...">${escapeHtml(oc.habits)}</textarea>
              </div>
              <div>
                <label for="ocAbilities" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Способности и навыки</label>
                <textarea class="input-control" id="ocAbilities" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Боевые, аналитические, магические или бытовые навыки...">${escapeHtml(oc.abilities)}</textarea>
              </div>
              <div>
                <label for="ocGoals" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Цели</label>
                <textarea class="input-control" id="ocGoals" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="К чему стремится персонаж...">${escapeHtml(oc.goals)}</textarea>
              </div>
              <div>
                <label for="ocFears" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Страхи и уязвимости</label>
                <textarea class="input-control" id="ocFears" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Чего боится или старается скрыть...">${escapeHtml(oc.fears)}</textarea>
              </div>
              <div>
                <label for="ocRelations" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Отношения с другими персонажами</label>
                <textarea class="input-control" id="ocRelations" style="width:100%; min-height:64px; padding:8px 10px;" placeholder="Связи с каноническими героями или другими OC...">${escapeHtml(oc.relationships)}</textarea>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:10px;">
              <button type="submit" class="btn-primary">Сохранить персонажа OC</button>
              <button type="button" class="btn-secondary" id="resetOcFormBtn">Очистить форму</button>
            </div>
          </form>
        </section>

        <section class="profile-section-card">
          <h2 class="profile-section-title">Сохранённые собственные персонажи (${state.rpsOCs.length})</h2>
          <div class="trait-list">
            ${
              state.rpsOCs.length
                ? state.rpsOCs
                    .map((item) => {
                      const inScenario = (sc.ocs || []).some((x) => x.id === item.id);
                      return `
                        <div class="trait-item">
                          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                            <div>
                              <strong>${escapeHtml(item.name)}</strong>
                              ${item.is_self_insert ? '<span class="canon-pill canon" style="margin-left:6px;">На основе себя</span>' : '<span class="tag-pill" style="margin-left:6px;">OC</span>'}
                              ${item.age ? `<span style="font-size:0.8rem; color:var(--text-muted); margin-left:6px;">${escapeHtml(item.age)}</span>` : ''}
                            </div>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                              <button type="button" class="${inScenario ? 'btn-secondary' : 'btn-primary'}" style="min-height:36px; padding:6px 12px; font-size:0.8rem;" data-rps-toggle-oc="${escapeHtml(item.id)}">
                                ${inScenario ? '✓ В сценарии (убрать)' : '+ Добавить в сценарий'}
                              </button>
                              <button type="button" class="seg-btn" style="min-height:36px;" data-rps-edit-oc="${escapeHtml(item.id)}">Редактировать</button>
                              <button type="button" class="seg-btn" style="min-height:36px; color:#fca5a5;" data-rps-delete-oc="${escapeHtml(item.id)}">Удалить</button>
                            </div>
                          </div>
                          ${item.scenario_role ? `<div style="font-size:0.82rem; color:var(--accent-blue); margin-top:4px;">Роль: ${escapeHtml(item.scenario_role)}</div>` : ''}
                          ${item.personality ? `<p class="trait-value" style="margin-top:6px;">${escapeHtml(item.personality)}</p>` : ''}
                        </div>
                      `;
                    })
                    .join('')
                : '<p style="font-size:0.86rem; color:var(--text-muted);">У вас пока нет сохранённых OC. Создайте первого персонажа выше — его можно будет повторно использовать в любых сценариях.</p>'
            }
          </div>
        </section>
      `;
    }

    // ВКЛАДКА 4: НАСТРОЙКИ РОЛЕВОЙ ИГРЫ И ГЕНЕРАЦИЯ ПОЛНОГО 13-РАЗДЕЛЬНОГО RP-ПРОМПТА
    else if (state.rpsSubTab === 'prompt') {
      tabBodyHtml = `
        <section class="profile-section-card" style="margin-bottom:16px;">
          <div class="profile-section-title">
            <span>Настройки ролевой игры (10 параметров)</span>
            <span class="canon-pill canon">Игрок управляет только своим персонажем</span>
          </div>
          <p style="font-size:0.84rem; color:var(--text-secondary); margin-bottom:12px;">
            По умолчанию ИИ управляет всеми NPC, миром и событиями, а каждый NPC имеет собственные цели, убеждения, память и независимые реакции.
          </p>
          <div class="rps-slider-grid">
            ${RPStudio.RP_SETTINGS_META.map(
              (m) => `
              <div class="rps-slider-card">
                <div style="display:flex; justify-content:space-between; font-size:0.82rem;">
                  <strong>${escapeHtml(m.label)}</strong>
                  <span style="color:var(--accent-blue); font-weight:700;">${escapeHtml(sc.settings[m.key])}%</span>
                </div>
                <input type="range" min="0" max="100" step="5" value="${escapeHtml(sc.settings[m.key])}" data-rps-setting="${m.key}" />
                <div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--text-muted);">
                  <span>${escapeHtml(m.left)}</span>
                  <span>${escapeHtml(m.right)}</span>
                </div>
              </div>
            `
            ).join('')}
          </div>
        </section>

        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>Генерация полного 13-раздельного RP-промпта</span>
          </div>

          <div class="filter-row" style="margin-bottom:12px;">
            <div style="flex:1; min-width:220px;">
              <label for="rpsTargetModelSelect" style="display:block; font-size:0.8rem; font-weight:700; margin-bottom:4px;">Целевая модель / платформа RP</label>
              <select class="select-control" id="rpsTargetModelSelect" style="width:100%;">
                ${RPStudio.TARGET_MODELS.map(
                  (tm) => `<option value="${tm.id}" ${sc.targetModel === tm.id ? 'selected' : ''}>${escapeHtml(tm.label)}</option>`
                ).join('')}
              </select>
            </div>
            <button type="button" class="btn-primary" id="rpsGeneratePromptBtn" style="align-self:flex-end; min-height:42px;" ${state.rpsGeneratingPrompt ? 'disabled' : ''}>
              ${state.rpsGeneratingPrompt ? 'ИИ создаёт подробный промпт...' : '★ Сгенерировать RP-промпт через ИИ'}
            </button>
          </div>

          ${
            state.rpsPromptError
              ? `<div class="demo-warning-banner" style="margin-bottom:12px;">
                  <span>ℹ</span>
                  <span>${escapeHtml(state.rpsPromptError)}</span>
                </div>`
              : ''
          }

          <textarea
            class="rp-textarea"
            id="rpsPromptOutput"
            style="min-height:280px;"
            readonly
            placeholder="Здесь появится готовый подробный 13-раздельный RP-промпт, созданный вашим подключённым ИИ (вселенная, история, правила, персонажи, канонические характеры, отношения, роль игрока, стартовая сцена, логика NPC и непротиворечивость событий)..."
          >${escapeHtml(sc.generatedPrompt || '')}</textarea>

          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:12px;">
            <button type="button" class="btn-primary" id="rpsCopyPromptBtn" ${sc.generatedPrompt ? '' : 'disabled'}>Скопировать промпт</button>
            <button type="button" class="btn-secondary" data-rps-tab="builder">Изменить сценарий</button>
            <button type="button" class="btn-secondary" id="rpsRegeneratePromptBtn" ${state.rpsGeneratingPrompt ? 'disabled' : ''}>Перегенерировать</button>
            <button type="button" class="btn-secondary" id="rpsSaveScenarioBtn">Сохранить сценарий</button>
          </div>
        </section>
      `;
    }

    // ВКЛАДКА 5: БИБЛИОТЕКА СОХРАНЁННЫХ СЦЕНАРИЕВ
    else if (state.rpsSubTab === 'library') {
      tabBodyHtml = `
        <section class="profile-section-card">
          <div class="profile-section-title">
            <span>Библиотека сценариев (${state.rpsScenarios.length})</span>
            <button type="button" class="btn-primary" id="rpsNewScenarioBtn" style="min-height:36px; padding:6px 12px; font-size:0.82rem;">+ Новый сценарий</button>
          </div>
          <div class="trait-list">
            ${
              state.rpsScenarios.length
                ? state.rpsScenarios
                    .map((item) => {
                      const m = RPStudio.MODES.find((x) => x.id === item.mode) || RPStudio.MODES[0];
                      const dt = item.created_at ? new Date(item.created_at).toLocaleDateString('ru-RU') : '';
                      const promptStr = item.generated_prompt || item.generatedPrompt || '';
                      return `
                        <div class="trait-item">
                          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                            <div>
                              <strong>${escapeHtml(item.title)}</strong>
                              <span class="canon-pill inference" style="margin-left:6px;">${escapeHtml(m.short)}</span>
                              ${dt ? `<span style="font-size:0.76rem; color:var(--text-muted); margin-left:6px;">${escapeHtml(dt)}</span>` : ''}
                            </div>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                              <button type="button" class="btn-secondary" style="min-height:36px; padding:6px 12px; font-size:0.8rem;" data-rps-load-scenario="${escapeHtml(item.id)}">Редактировать</button>
                              <button type="button" class="btn-primary" style="min-height:36px; padding:6px 12px; font-size:0.8rem;" data-rps-copy-scenario="${escapeHtml(item.id)}" ${promptStr ? '' : 'disabled'}>Копировать промпт</button>
                              <button type="button" class="seg-btn" style="min-height:36px; color:#fca5a5;" data-rps-delete-scenario="${escapeHtml(item.id)}">Удалить</button>
                            </div>
                          </div>
                          ${item.description ? `<p class="trait-value" style="margin-top:6px;">${escapeHtml(item.description)}</p>` : ''}
                          <div style="font-size:0.78rem; color:var(--text-muted); margin-top:6px;">
                            Героев из аниме: ${(item.characters || []).length} · Своих OC: ${(item.ocs || []).length} · Промпт: ${promptStr ? `${promptStr.length} симв.` : 'ещё не сгенерирован'}
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : '<p style="font-size:0.86rem; color:var(--text-muted);">Сохранённых сценариев пока нет. Создайте сценарий в конструкторе и нажмите «Сохранить сценарий».</p>'
            }
          </div>
        </section>
      `;
    }

    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">AnimeSoul RP Studio</h1>
            <p class="section-subtitle">
              Конструктор миров, Cross Anime Universe, редактор OC и ИИ-генератор подробных RP-сценариев
            </p>
          </div>
          <button type="button" class="btn-secondary" id="rpsHeaderSaveBtn">★ Сохранить сценарий</button>
        </div>

        <div class="profile-tabs-scroll" role="tablist" style="margin-bottom:16px;">
          <button type="button" class="profile-tab-btn ${state.rpsSubTab === 'builder' ? 'active' : ''}" data-rps-tab="builder">1. ИИ-конструктор</button>
          <button type="button" class="profile-tab-btn ${state.rpsSubTab === 'world' ? 'active' : ''}" data-rps-tab="world">2. Мир и герои (${sc.characters.length})</button>
          <button type="button" class="profile-tab-btn ${state.rpsSubTab === 'oc' ? 'active' : ''}" data-rps-tab="oc">3. Свои персонажи (${state.rpsOCs.length})</button>
          <button type="button" class="profile-tab-btn ${state.rpsSubTab === 'prompt' ? 'active' : ''}" data-rps-tab="prompt">4. Настройки и промпт</button>
          <button type="button" class="profile-tab-btn ${state.rpsSubTab === 'library' ? 'active' : ''}" data-rps-tab="library">5. Библиотека (${state.rpsScenarios.length})</button>
        </div>

        ${tabBodyHtml}
      </section>
    `;
  }

  // 8. ИЗБРАННОЕ
  function renderFavoritesView() {
    const favChars = getAllReadyProfiles().filter((c) => isFavorite(c.id));
    return `
      <section class="section-block" style="margin-top:16px;">
        <div class="section-header">
          <div>
            <h1 class="section-title" style="font-size:1.5rem;">Избранные персонажи</h1>
            <p class="section-subtitle">Сохраняется локально в вашем браузере (localStorage)</p>
          </div>
          <button type="button" class="link-btn" data-route="characters">К каталогу персонажей →</button>
        </div>
        ${
          favChars.length
            ? `<div class="cards-grid">${favChars.map(renderProfileCardHtml).join('')}</div>`
            : `<div class="status-card" style="text-align:center; padding:34px;">
                <p style="color:var(--text-secondary); margin-bottom:14px;">В избранном пока пусто.</p>
                <button type="button" class="btn-primary" data-route="characters">Открыть базу персонажей</button>
              </div>`
        }
      </section>
    `;
  }

  // ===========================================================================
  // Главный рендер и события
  // ===========================================================================
  function render() {
    const root = document.getElementById('appRoot');
    if (!root) return;

    let html = '';
    switch (state.route) {
      case 'home': html = renderHomeView(); break;
      case 'anime': html = renderAnimeCatalogView(); break;
      case 'anime-detail': html = renderAnimeDetailView(); break;
      case 'characters': html = renderCharactersCatalogView(); break;
      case 'character-detail': html = renderCharacterDetailView(); break;
      case 'rp-studio': html = renderRPStudioView(); break;
      case 'rp': html = renderRpGeneratorView(); break;
      case 'ai': html = renderAiStatusView(); break;
      case 'favorites': html = renderFavoritesView(); break;
      default: html = renderHomeView();
    }

    root.innerHTML = html;
    bindImageFallbacks(root);
    bindViewEvents(root);
  }

  function updateHomeSuggestions(query) {
    const box = document.getElementById('homeSuggestions');
    if (!box) return;
    const clean = (query || '').trim().toLowerCase();
    if (!clean) {
      box.classList.remove('open');
      box.innerHTML = '';
      return;
    }

    const rows = [];
    getAllReadyProfiles()
      .filter(
        (c) =>
          (c.nameRu || '').toLowerCase().includes(clean) ||
          (c.nameEn || '').toLowerCase().includes(clean) ||
          (c.nameNative || '').toLowerCase().includes(clean)
      )
      .slice(0, 4)
      .forEach((c) => {
        rows.push(`
          <button type="button" class="suggestion-item" data-open-char="${escapeHtml(c.id)}">
            <div><strong>${escapeHtml(c.nameRu)}</strong><div class="suggestion-meta">${escapeHtml(c.nameEn)} · ${escapeHtml(c.animeTitleRu)}</div></div>
            <span class="canon-pill inference">Профиль</span>
          </button>
        `);
      });

    CatalogRu.CURATED_ANIME_RU.filter(
      (a) =>
        a.titleRu.toLowerCase().includes(clean) ||
        a.titleEn.toLowerCase().includes(clean) ||
        a.titleNative.toLowerCase().includes(clean)
    )
      .slice(0, 3)
      .forEach((a) => {
        rows.push(`
          <button type="button" class="suggestion-item" data-open-anime="${a.anilistId}">
            <div><strong>${escapeHtml(a.titleRu)}</strong><div class="suggestion-meta">${escapeHtml(a.titleEn)} · ${escapeHtml(a.titleNative)}</div></div>
            <span class="canon-pill canon">Аниме</span>
          </button>
        `);
      });

    rows.push(`
      <button type="button" class="suggestion-item" id="searchAniListGlobalBtn">
        <div><strong>Искать «${escapeHtml(query.trim())}» в глобальном каталоге AniList</strong><div class="suggestion-meta">TV, полнометражные, OVA, классика и новинки</div></div>
        <span class="tag-pill">AniList →</span>
      </button>
    `);

    box.innerHTML = rows.join('');
    box.classList.add('open');

    const globalBtn = document.getElementById('searchAniListGlobalBtn');
    if (globalBtn) {
      globalBtn.addEventListener('click', () => {
        navigate('anime', { search: query.trim(), genre: '', mode: 'popular' });
      });
    }
  }

  function bindViewEvents(root) {
    const homeInput = root.querySelector('#homeSearchInput');
    const homeForm = root.querySelector('#homeSearchForm');
    if (homeInput) {
      homeInput.addEventListener('input', (e) => {
        state.homeSearchQuery = e.target.value;
        updateHomeSuggestions(state.homeSearchQuery);
      });
    }
    if (homeForm) {
      homeForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = state.homeSearchQuery.trim();
        if (!q) return;
        const lower = q.toLowerCase();
        const hit = getAllReadyProfiles().find(
          (c) =>
            (c.nameRu || '').toLowerCase().includes(lower) ||
            (c.nameEn || '').toLowerCase().includes(lower)
        );
        if (hit) navigate('character-detail', { id: hit.id });
        else navigate('anime', { search: q, genre: '', mode: 'popular' });
      });
    }

    const rollBtn = root.querySelector('#rollRandomCharBtn');
    if (rollBtn) {
      rollBtn.addEventListener('click', () => {
        const all = getAllReadyProfiles();
        const others = all.filter((c) => c.id !== state.randomCharId);
        const pick = others[Math.floor(Math.random() * others.length)];
        if (pick) {
          state.randomCharId = pick.id;
          render();
          showToast(`Случайный персонаж: ${pick.nameRu}`);
        }
      });
    }

    // Фильтры каталога аниме
    const animeForm = root.querySelector('#animeFilterForm');
    const animeSearchInput = root.querySelector('#animeSearchInput');
    const animeFormatSelect = root.querySelector('#animeFormatSelect');
    const animeEraSelect = root.querySelector('#animeEraSelect');
    const animeGenreSelect = root.querySelector('#animeGenreSelect');

    if (animeForm) {
      animeForm.addEventListener('submit', (e) => {
        e.preventDefault();
        state.animeSearch = animeSearchInput ? animeSearchInput.value : '';
        loadAnimeCatalog(true);
      });
    }
    if (animeFormatSelect) {
      animeFormatSelect.addEventListener('change', (e) => {
        state.animeFormat = e.target.value;
        loadAnimeCatalog(true);
      });
    }
    if (animeEraSelect) {
      animeEraSelect.addEventListener('change', (e) => {
        state.animeEra = e.target.value;
        loadAnimeCatalog(true);
      });
    }
    if (animeGenreSelect) {
      animeGenreSelect.addEventListener('change', (e) => {
        state.animeGenre = e.target.value;
        loadAnimeCatalog(true);
      });
    }

    const resetAnimeBtn = root.querySelector('#resetAnimeFiltersBtn');
    if (resetAnimeBtn) {
      resetAnimeBtn.addEventListener('click', () => {
        state.animeSearch = '';
        state.animeGenre = '';
        state.animeFormat = '';
        state.animeEra = '';
        state.animeMode = 'popular';
        loadAnimeCatalog(true);
      });
    }

    const loadMoreAnimeBtn = root.querySelector('#loadMoreAnimeBtn');
    if (loadMoreAnimeBtn) {
      loadMoreAnimeBtn.addEventListener('click', () => {
        state.animePage += 1;
        loadAnimeCatalog(false);
      });
    }

    // Поиск внутри состава персонажей аниме и пагинация
    const animeCharSearch = root.querySelector('#animeCharSearchInput');
    if (animeCharSearch) {
      animeCharSearch.addEventListener('input', (e) => {
        state.animeCharSearch = e.target.value;
        render();
        const restored = document.getElementById('animeCharSearchInput');
        if (restored) {
          restored.focus();
          restored.setSelectionRange(restored.value.length, restored.value.length);
        }
      });
    }
    const loadMoreCharsBtn = root.querySelector('#loadMoreAnimeCharsBtn');
    if (loadMoreCharsBtn) {
      loadMoreCharsBtn.addEventListener('click', () => {
        state.animeCharsPage += 1;
        loadAnimeCharactersPage(state.activeAnimeId, false);
      });
    }

    // Каталог персонажей
    const charForm = root.querySelector('#charFilterForm');
    const charSearchInput = root.querySelector('#charSearchInput');
    const charAnimeSelect = root.querySelector('#charAnimeSelect');
    const charSortSelect = root.querySelector('#charSortSelect');
    if (charAnimeSelect) {
      charAnimeSelect.addEventListener('change', (e) => {
        state.charAnimeFilter = e.target.value;
        render();
      });
    }
    if (charSearchInput) {
      charSearchInput.addEventListener('input', (e) => {
        state.charSearch = e.target.value;
        render();
        const restored = document.getElementById('charSearchInput');
        if (restored) {
          restored.focus();
          restored.setSelectionRange(restored.value.length, restored.value.length);
        }
      });
    }
    if (charForm) {
      charForm.addEventListener('submit', (e) => {
        e.preventDefault();
        searchAniListCharactersLive(state.charSearch);
      });
    }
    if (charSortSelect) {
      charSortSelect.addEventListener('change', (e) => {
        state.charSort = e.target.value;
        render();
      });
    }

    // Кнопки ИИ-анализа на странице персонажа
    const triggerAiBtn = root.querySelector('#triggerAiAnalysisBtn');
    const refreshAiBtn = root.querySelector('#refreshAiAnalysisBtn');
    if (triggerAiBtn) triggerAiBtn.addEventListener('click', () => triggerAiAnalysisForActive(false));
    if (refreshAiBtn) refreshAiBtn.addEventListener('click', () => triggerAiAnalysisForActive(true));

    // Копирование на странице персонажа
    const inlineCopy1 = root.querySelector('#inlineCopyRpBtn');
    const inlineCopy2 = root.querySelector('#inlineCopyRpBtnBottom');
    const inlineArea = root.querySelector('#inlineRpTextarea');
    if (inlineCopy1 && inlineArea) inlineCopy1.addEventListener('click', () => copyTextToClipboard(inlineArea.value));
    if (inlineCopy2 && inlineArea) inlineCopy2.addEventListener('click', () => copyTextToClipboard(inlineArea.value));

    // Генератор RP
    const rpCharSelect = root.querySelector('#rpCharSelect');
    const rpPeriodSelect = root.querySelector('#rpPeriodSelect');
    const rpStrictnessSelect = root.querySelector('#rpStrictnessSelect');
    const rpFormatSelect = root.querySelector('#rpFormatSelect');
    const rpOutArea = root.querySelector('#rpOutputTextarea');
    if (rpCharSelect) {
      rpCharSelect.addEventListener('change', (e) => {
        state.rpCharKey = e.target.value; state.rpAiGeneratedPrompt = ''; state.rpAiProviderInfo = ''; state.rpAiError = '';
        const ch = getProfileByKey(state.rpCharKey);
        state.rpPeriodId = ch.periods && ch.periods[0] ? ch.periods[0].id : 'all';
        render();
      });
    }
    if (rpPeriodSelect) {
      rpPeriodSelect.addEventListener('change', (e) => {
        state.rpPeriodId = e.target.value;
        render();
      });
    }
    if (rpStrictnessSelect) {
      rpStrictnessSelect.addEventListener('change', (e) => {
        state.rpStrictness = e.target.value;
        render();
      });
    }
    if (rpFormatSelect) {
      rpFormatSelect.addEventListener('change', (e) => {
        state.rpFormat = e.target.value;
        render();
      });
    }
    root.querySelectorAll('[data-rp-sec]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        state.rpSections[cb.getAttribute('data-rp-sec')] = e.target.checked;
        render();
      });
    });
    const copyMain = root.querySelector('#copyRpMainBtn');
    const copySec = root.querySelector('#copyRpSecondaryBtn');
    if (copyMain && rpOutArea) copyMain.addEventListener('click', () => copyTextToClipboard(rpOutArea.value));
    if (copySec && rpOutArea) copySec.addEventListener('click', () => copyTextToClipboard(rpOutArea.value));

    // Генерация персонального RP-промпта через реальный ИИ (AnimeSoul 4.0)
    const genAiRpBtn = root.querySelector('#generateAiRpPromptBtn');
    if (genAiRpBtn) {
      genAiRpBtn.addEventListener('click', async () => {
        if (state.rpAiGenerating) return;
        const ch = getProfileByKey(state.rpCharKey);
        const periods = ch.periods || [];
        const period = periods.find((p) => p.id === state.rpPeriodId) || periods[0];
        state.rpAiGenerating = true;
        state.rpAiError = '';
        state.rpAiProviderInfo = '';
        render();

        const res = await Backend.generateCharacterRpPrompt({
          character_name: ch.nameRu || ch.nameEn || 'Персонаж',
          anime_title: ch.animeRu || ch.animeEn || '',
          period_title: period ? period.title : '',
          strictness: state.rpStrictness,
          format_type: state.rpFormat,
          profile_summary: {
            short_bio: ch.shortBio || '',
            sections: ch.sections || {},
            speech_examples: ch.speechExamples || [],
          },
        });
        state.rpAiGenerating = false;
        if (res.ok && res.data && res.data.prompt) {
          state.rpAiGeneratedPrompt = res.data.prompt;
          state.rpAiProviderInfo = `${res.data.provider_used} · ${res.data.model_used}`;
          showToast('RP-промпт сгенерирован через подключённый ИИ!');
        } else {
          state.rpAiError = res.error || 'Не удалось сгенерировать RP-промпт через ИИ.';
          showToast('Ошибка генерации через ИИ');
        }
        render();
      });
    }

    // AnimeSoul 4.0 — Настройка API_BASE_URL, проверка сервера, Настройки ИИ и OpenRouter
    const apiBaseInput = root.querySelector('#apiBaseUrlInput');
    const apiBaseForm = root.querySelector('#apiBaseForm');
    const resetApiBaseBtn = root.querySelector('#resetApiBaseBtn');
    if (apiBaseInput) {
      apiBaseInput.addEventListener('input', (e) => {
        state.aiApiBaseInput = e.target.value;
      });
    }
    if (apiBaseForm) {
      apiBaseForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const urlVal = apiBaseInput ? apiBaseInput.value.trim() : (state.aiApiBaseInput || '').trim();
        const saved = Backend.setApiBase(urlVal);
        if (!saved.ok) {
          state.aiTestResult = { ok: false, message: saved.error };
          showToast(saved.error);
          render();
          return;
        }
        state.aiApiBaseInput = saved.apiBase;
        state.aiCheckingServer = true;
        state.aiTestResult = null;
        render();

        const h = await Backend.checkHealth();
        await hydrateAiSettings();
        await hydrateRPStudioLibraries();
        state.aiCheckingServer = false;
        if (h.connected) {
          showToast('Сервер AnimeSoul 4.0 успешно подключён!');
        } else {
          state.aiTestResult = {
            ok: false,
            checks: { server_online: false, has_api_key: false, provider_connected: false, api_key_valid: false, model_available: false },
            message: Backend.getNotConnectedMessage(),
          };
          showToast('Не удалось подключиться к серверу');
        }
        render();
      });
    }
    if (resetApiBaseBtn) {
      resetApiBaseBtn.addEventListener('click', async () => {
        Backend.resetApiBase();
        state.aiApiBaseInput = '';
        state.aiTestResult = null;
        state.aiCheckingServer = true;
        render();
        await Backend.checkHealth();
        await hydrateAiSettings();
        state.aiCheckingServer = false;
        showToast('API_BASE_URL сброшен');
        render();
      });
    }

    const recheckBtn = root.querySelector('#recheckBackendBtn');
    if (recheckBtn) {
      recheckBtn.addEventListener('click', async () => {
        state.aiCheckingServer = true;
        render();
        const h = await Backend.checkHealth();
        await hydrateAiSettings();
        state.aiCheckingServer = false;
        showToast(h.connected ? 'Сервер AnimeSoul 4.0 работает' : 'Сервер недоступен — укажите API_BASE_URL');
        render();
      });
    }

    const aiProviderSelect = root.querySelector('#aiProviderSelect');
    const aiModelInput = root.querySelector('#aiModelInput');
    const aiBaseUrlInput = root.querySelector('#aiBaseUrlInput');
    const aiApiKeyInput = root.querySelector('#aiApiKeyInput');
    const aiSettingsForm = root.querySelector('#aiSettingsForm');
    const testAiBtn = root.querySelector('#testAiConnectionBtn');
    const loadOrBtn = root.querySelector('#loadOpenRouterModelsBtn');
    const orSelect = root.querySelector('#openRouterModelSelect');

    if (aiProviderSelect) {
      aiProviderSelect.addEventListener('change', (e) => {
        const pid = e.target.value;
        state.aiFormProvider = pid;
        const catalog = (state.aiSettingsData && state.aiSettingsData.catalog) || Backend.PROVIDER_CATALOG_FALLBACK;
        const meta = catalog.find((p) => p.id === pid);
        const saved = ((state.aiSettingsData && state.aiSettingsData.saved_providers) || []).find((s) => s.provider_id === pid);
        state.aiFormModel = saved ? saved.active_model : meta ? meta.default_model : '';
        state.aiFormBaseUrl = saved ? saved.base_url : meta ? meta.default_base_url : '';
        state.aiTestResult = null;
        render();
      });
    }
    if (aiModelInput) {
      aiModelInput.addEventListener('input', (e) => {
        state.aiFormModel = e.target.value;
      });
    }
    if (aiBaseUrlInput) {
      aiBaseUrlInput.addEventListener('input', (e) => {
        state.aiFormBaseUrl = e.target.value;
      });
    }
    if (orSelect) {
      orSelect.addEventListener('change', (e) => {
        if (e.target.value) {
          state.aiFormModel = e.target.value;
          render();
        }
      });
    }
    if (loadOrBtn) {
      loadOrBtn.addEventListener('click', async () => {
        state.openRouterLoading = true;
        render();
        const res = await Backend.getOpenRouterModels();
        state.openRouterLoading = false;
        if (res.ok) {
          state.openRouterModels = res.models;
          showToast(`Загружено моделей OpenRouter: ${res.models.length}`);
        } else {
          state.aiTestResult = { ok: false, message: res.error || 'Не удалось загрузить модели OpenRouter' };
          showToast(res.error || 'Не удалось загрузить модели OpenRouter');
        }
        render();
      });
    }
    if (aiSettingsForm) {
      aiSettingsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        // Считываем все поля ДО вызова render(), чтобы не потерять значения (особенно на iPhone Safari)
        const providerId = aiProviderSelect ? aiProviderSelect.value : state.aiFormProvider;
        const modelVal = aiModelInput ? aiModelInput.value.trim() : (state.aiFormModel || '').trim();
        const baseUrlVal = aiBaseUrlInput ? aiBaseUrlInput.value.trim() : (state.aiFormBaseUrl || '').trim();
        const rawKey = aiApiKeyInput ? aiApiKeyInput.value.trim() : '';
        if (aiApiKeyInput) aiApiKeyInput.value = '';

        state.aiFormProvider = providerId;
        state.aiFormModel = modelVal;
        state.aiFormBaseUrl = baseUrlVal;
        state.aiSaving = true;
        state.aiTestResult = null;
        render();

        const res = await Backend.saveAiSettings({
          providerId,
          apiKey: rawKey,
          model: modelVal,
          baseUrl: baseUrlVal,
          setActive: true,
        });

        if (!res.ok) {
          state.aiSaving = false;
          state.aiTestResult = {
            ok: false,
            checks: {
              server_online: Backend.getHealthSnapshot().connected,
              has_api_key: Boolean(rawKey),
              provider_connected: false,
              api_key_valid: false,
              model_available: false,
            },
            message: res.error || 'Не удалось сохранить настройки на сервере',
          };
          showToast(res.error || 'Не удалось сохранить настройки');
          render();
          return;
        }

        // Сразу выполняем реальный тест подключения сохранённой конфигурации на сервере
        const testRes = await Backend.testAiConnection({
          providerId,
          model: modelVal,
          baseUrl: baseUrlVal,
        });
        state.aiSaving = false;
        await hydrateAiSettings();
        state.aiTestResult = testRes.ok
          ? { ...testRes, message: `Сохранено на сервере и активировано. ${testRes.message}` }
          : { ...testRes, message: `Конфигурация сохранена на сервере, но тест выявил проблему: ${testRes.message}` };
        showToast(testRes.ok ? 'Провайдер сохранён, активирован и проверен!' : 'Сохранено, но проверка подключения не пройдена');
        render();
      });
    }
    if (testAiBtn) {
      testAiBtn.addEventListener('click', async () => {
        const providerId = aiProviderSelect ? aiProviderSelect.value : state.aiFormProvider;
        const modelVal = aiModelInput ? aiModelInput.value.trim() : (state.aiFormModel || '').trim();
        const baseUrlVal = aiBaseUrlInput ? aiBaseUrlInput.value.trim() : (state.aiFormBaseUrl || '').trim();
        const rawKey = aiApiKeyInput ? aiApiKeyInput.value.trim() : '';

        state.aiFormProvider = providerId;
        state.aiFormModel = modelVal;
        state.aiFormBaseUrl = baseUrlVal;
        state.aiTesting = true;
        state.aiTestResult = null;
        render();

        const res = await Backend.testAiConnection({
          providerId,
          apiKey: rawKey,
          model: modelVal,
          baseUrl: baseUrlVal,
        });
        state.aiTesting = false;
        state.aiTestResult = res;
        if (res.ok) await hydrateAiSettings();
        showToast(res.ok ? 'Подключение к ИИ успешно!' : 'Ошибка подключения к ИИ');
        render();
      });
    }

    // AnimeSoul RP Studio — события вкладок, чата, поиска, OC, настроек и промпта
    const rpsChatInput = root.querySelector('#rpsChatInput');
    const rpsChatForm = root.querySelector('#rpsChatForm');
    if (rpsChatInput) {
      rpsChatInput.addEventListener('input', (e) => { state.rpsChatInput = e.target.value; });
    }
    if (rpsChatForm) {
      rpsChatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = (state.rpsChatInput || '').trim();
        if (!text || state.rpsChatLoading) return;
        state.rpsScenario.chatHistory.push({ role: 'user', content: text });
        state.rpsChatInput = '';
        state.rpsChatLoading = true;
        state.rpsChatError = '';
        render();

        const res = await Backend.rpStudioChat({
          messages: state.rpsScenario.chatHistory.map((m) => ({ role: m.role, content: m.content })),
          scenario: state.rpsScenario,
        });
        state.rpsChatLoading = false;
        if (res.ok && res.data) {
          state.rpsScenario.chatHistory.push({ role: 'assistant', content: res.data.reply });
          state.rpsScenario.lastSuggestions = {
            clarifying_questions: res.data.clarifying_questions || [],
            suggested_characters: res.data.suggested_characters || [],
          };
          const patch = res.data.scenario_patch || {};
          if (patch.title) state.rpsScenario.title = patch.title;
          if (patch.description) state.rpsScenario.description = patch.description;
          if (patch.era) state.rpsScenario.universe.era = patch.era;
          if (patch.world_lore) state.rpsScenario.universe.worldLore = patch.world_lore;
          if (patch.world_rules) state.rpsScenario.universe.worldRules = patch.world_rules;
          if (patch.starting_situation) state.rpsScenario.universe.startingSituation = patch.starting_situation;
        } else {
          state.rpsChatError = res.error || 'Не удалось получить ответ от ИИ.';
        }
        render();
        const box = document.getElementById('rpsChatBox');
        if (box) box.scrollTop = box.scrollHeight;
      });
    }

    const rpsTitleInput = root.querySelector('#rpsTitleInput');
    const rpsEraInput = root.querySelector('#rpsEraInput');
    const rpsLoreInput = root.querySelector('#rpsLoreInput');
    const rpsStartInput = root.querySelector('#rpsStartInput');
    if (rpsTitleInput) rpsTitleInput.addEventListener('input', (e) => { state.rpsScenario.title = e.target.value; });
    if (rpsEraInput) {
      rpsEraInput.addEventListener('input', (e) => {
        if (state.rpsScenario.mode === 'canon') state.rpsScenario.universe.storyPeriod = e.target.value;
        else state.rpsScenario.universe.era = e.target.value;
      });
    }
    if (rpsLoreInput) rpsLoreInput.addEventListener('input', (e) => { state.rpsScenario.universe.worldLore = e.target.value; });
    if (rpsStartInput) rpsStartInput.addEventListener('input', (e) => { state.rpsScenario.universe.startingSituation = e.target.value; });

    const rpsAnimeForm = root.querySelector('#rpsAnimeSearchForm');
    const rpsAnimeInput = root.querySelector('#rpsAnimeSearchInput');
    if (rpsAnimeInput) rpsAnimeInput.addEventListener('input', (e) => { state.rpsAnimeSearchQuery = e.target.value; });
    if (rpsAnimeForm) {
      rpsAnimeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = state.rpsAnimeSearchQuery.trim();
        if (!q) return;
        state.rpsAnimeSearchLoading = true;
        render();
        const translated = await Localization.resolveSearchViaShikimori(q, 'anime');
        const pageData = await AniList.fetchAnimeList({ search: translated, perPage: 8 });
        state.rpsAnimeSearchLoading = false;
        if (pageData && Array.isArray(pageData.media)) {
          const norm = pageData.media.map(normalizeAniListMedia);
          state.rpsAnimeSearchResults = norm;
          Localization.hydrateAnimeFromShikimori(norm).then((upd) => {
            if (upd && state.route === 'rp-studio') {
              state.rpsAnimeSearchResults = state.rpsAnimeSearchResults.map((a) => ({
                ...a,
                titleRu: Localization.localizeAnime({ id: a.anilistId, titleEn: a.titleEn, titleRomaji: a.romaji, titleNative: a.titleNative }).titleRu,
              }));
              render();
            }
          });
        } else {
          state.rpsAnimeSearchResults = [];
          showToast('Не удалось выполнить поиск аниме в AniList');
        }
        render();
      });
    }

    const rpsCharForm = root.querySelector('#rpsCharSearchForm');
    const rpsCharInput = root.querySelector('#rpsCharSearchInput');
    if (rpsCharInput) rpsCharInput.addEventListener('input', (e) => { state.rpsCharSearchQuery = e.target.value; });
    if (rpsCharForm) {
      rpsCharForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = state.rpsCharSearchQuery.trim();
        if (!q) return;
        state.rpsCharSearchLoading = true;
        render();
        const translated = await Localization.resolveSearchViaShikimori(q, 'character');
        const pageData = await AniList.searchCharacters({ search: translated, perPage: 8 });
        state.rpsCharSearchLoading = false;
        state.rpsCharSearchResults = (pageData && pageData.characters) || [];
        render();
      });
    }

    const rpsRelForm = root.querySelector('#rpsRelForm');
    const rpsRelFrom = root.querySelector('#rpsRelFrom');
    const rpsRelTo = root.querySelector('#rpsRelTo');
    const rpsRelType = root.querySelector('#rpsRelType');
    const rpsRelDesc = root.querySelector('#rpsRelDesc');
    if (rpsRelFrom) rpsRelFrom.addEventListener('input', (e) => { state.rpsRelFrom = e.target.value; });
    if (rpsRelTo) rpsRelTo.addEventListener('input', (e) => { state.rpsRelTo = e.target.value; });
    if (rpsRelType) rpsRelType.addEventListener('input', (e) => { state.rpsRelType = e.target.value; });
    if (rpsRelDesc) rpsRelDesc.addEventListener('input', (e) => { state.rpsRelDesc = e.target.value; });
    if (rpsRelForm) {
      rpsRelForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!state.rpsRelFrom.trim() || !state.rpsRelTo.trim()) {
          showToast('Укажите обоих персонажей для создания связи');
          return;
        }
        state.rpsScenario.relationships.push({
          id: `rel_${Date.now().toString(36)}`,
          fromName: state.rpsRelFrom.trim(),
          toName: state.rpsRelTo.trim(),
          type: state.rpsRelType.trim(),
          description: state.rpsRelDesc.trim(),
        });
        state.rpsRelFrom = '';
        state.rpsRelTo = '';
        state.rpsRelType = '';
        state.rpsRelDesc = '';
        showToast('Отношение добавлено в сценарий');
        render();
      });
    }

    // Форма OC
    const ocForm = root.querySelector('#rpsOcForm');
    const ocSelfCheck = root.querySelector('#ocSelfInsertCheck');
    if (ocSelfCheck) {
      ocSelfCheck.addEventListener('change', (e) => {
        state.rpsEditingOC.is_self_insert = e.target.checked;
        if (e.target.checked && !state.rpsEditingOC.scenario_role) {
          state.rpsEditingOC.scenario_role = 'Главный герой (на основе игрока)';
          render();
        }
      });
    }
    const ocFieldMap = [
      ['#ocName', 'name'], ['#ocAge', 'age'], ['#ocGender', 'gender'], ['#ocRole', 'scenario_role'],
      ['#ocAppearance', 'appearance'], ['#ocPersonality', 'personality'], ['#ocBiography', 'biography'],
      ['#ocHabits', 'habits'], ['#ocAbilities', 'abilities'], ['#ocGoals', 'goals'],
      ['#ocFears', 'fears'], ['#ocRelations', 'relationships'],
    ];
    ocFieldMap.forEach(([sel, key]) => {
      const el = root.querySelector(sel);
      if (el) el.addEventListener('input', (e) => { state.rpsEditingOC[key] = e.target.value; });
    });
    if (ocForm) {
      ocForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!state.rpsEditingOC.name.trim()) {
          showToast('Введите имя собственного персонажа');
          return;
        }
        const saved = await RPStudio.saveOC(state.rpsEditingOC);
        if (saved.ok) {
          state.rpsOCs = await RPStudio.loadOCs();
          state.rpsEditingOC = RPStudio.createEmptyOC(false);
          showToast(`Персонаж «${saved.item.name}» сохранён`);
          render();
        }
      });
    }
    const resetOcBtn = root.querySelector('#resetOcFormBtn');
    if (resetOcBtn) {
      resetOcBtn.addEventListener('click', () => {
        state.rpsEditingOC = RPStudio.createEmptyOC(false);
        render();
      });
    }

    // 10 слайдеров настроек RP
    root.querySelectorAll('[data-rps-setting]').forEach((sl) => {
      sl.addEventListener('input', (e) => {
        const key = sl.getAttribute('data-rps-setting');
        state.rpsScenario.settings[key] = Number(e.target.value);
        const labelVal = sl.parentElement && sl.parentElement.querySelector('span');
        if (labelVal) labelVal.textContent = `${e.target.value}%`;
      });
    });

    const targetModelSelect = root.querySelector('#rpsTargetModelSelect');
    if (targetModelSelect) {
      targetModelSelect.addEventListener('change', (e) => {
        state.rpsScenario.targetModel = e.target.value;
      });
    }

    const runPromptGen = async () => {
      if (state.rpsGeneratingPrompt) return;
      state.rpsGeneratingPrompt = true;
      state.rpsPromptError = '';
      render();
      const res = await Backend.rpStudioGeneratePrompt({
        scenario: state.rpsScenario,
        targetModel: state.rpsScenario.targetModel,
      });
      state.rpsGeneratingPrompt = false;
      if (res.ok && res.data) {
        state.rpsScenario.generatedPrompt = res.data.prompt;
        if (res.data.title && !state.rpsScenario.title) state.rpsScenario.title = res.data.title;
        if (res.data.summary && !state.rpsScenario.description) state.rpsScenario.description = res.data.summary;
        showToast('Подробный RP-промпт сгенерирован!');
      } else {
        state.rpsPromptError = res.error || 'Не удалось сгенерировать RP-промпт.';
      }
      render();
    };

    const genPromptBtn = root.querySelector('#rpsGeneratePromptBtn');
    const regenPromptBtn = root.querySelector('#rpsRegeneratePromptBtn');
    if (genPromptBtn) genPromptBtn.addEventListener('click', runPromptGen);
    if (regenPromptBtn) regenPromptBtn.addEventListener('click', runPromptGen);

    const copyRpsPromptBtn = root.querySelector('#rpsCopyPromptBtn');
    if (copyRpsPromptBtn) {
      copyRpsPromptBtn.addEventListener('click', () => {
        if (state.rpsScenario.generatedPrompt) copyTextToClipboard(state.rpsScenario.generatedPrompt);
      });
    }

    const doSaveScenario = async () => {
      const saved = await RPStudio.saveScenario(state.rpsScenario);
      if (saved.ok) {
        state.rpsScenario.id = saved.item.id;
        state.rpsScenario.title = saved.item.title;
        state.rpsScenarios = await RPStudio.loadScenarios();
        showToast(`Сценарий «${saved.item.title}» сохранён в библиотеке`);
        render();
      }
    };
    const saveScBtn = root.querySelector('#rpsSaveScenarioBtn');
    const hdrSaveScBtn = root.querySelector('#rpsHeaderSaveBtn');
    if (saveScBtn) saveScBtn.addEventListener('click', doSaveScenario);
    if (hdrSaveScBtn) hdrSaveScBtn.addEventListener('click', doSaveScenario);

    const newScBtn = root.querySelector('#rpsNewScenarioBtn');
    if (newScBtn) {
      newScBtn.addEventListener('click', () => {
        state.rpsScenario = RPStudio.createEmptyScenario();
        state.rpsSubTab = 'builder';
        showToast('Создан новый чистый сценарий');
        render();
      });
    }

    const cmpLeft = root.querySelector('#compareLeftSelect');
    const cmpRight = root.querySelector('#compareRightSelect');
    if (cmpLeft) cmpLeft.addEventListener('change', (e) => { state.compareLeftId = e.target.value; render(); });
    if (cmpRight) cmpRight.addEventListener('change', (e) => { state.compareRightId = e.target.value; render(); });
  }

  // Делегирование кликов
  document.addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-toggle-fav]');
    if (favBtn) {
      e.stopPropagation();
      const key = favBtn.getAttribute('data-toggle-fav');
      const ch = getProfileByKey(key);
      toggleFavorite(key, ch.nameRu);
      return;
    }

    const openAnime = e.target.closest('[data-open-anime]');
    if (openAnime) {
      navigate('anime-detail', { id: openAnime.getAttribute('data-open-anime') });
      return;
    }

    const routeBtn = e.target.closest('[data-route]');
    if (routeBtn) {
      navigate(routeBtn.getAttribute('data-route'));
      return;
    }

    const openChar = e.target.closest('[data-open-char]');
    if (openChar) {
      navigate('character-detail', { id: openChar.getAttribute('data-open-char') });
      return;
    }

    const openAnilistChar = e.target.closest('[data-open-anilist-char]');
    if (openAnilistChar) {
      try {
        const payload = JSON.parse(openAnilistChar.getAttribute('data-open-anilist-char'));
        navigate('character-detail', { anilistChar: payload });
      } catch (_) {
        showToast('Не удалось открыть персонажа');
      }
      return;
    }

    const openRp = e.target.closest('[data-open-rp]');
    if (openRp) {
      navigate('rp', { charKey: openRp.getAttribute('data-open-rp') });
      return;
    }

    const jumpGenre = e.target.closest('[data-jump-genre]');
    if (jumpGenre) {
      navigate('anime', { genre: jumpGenre.getAttribute('data-jump-genre'), search: '', mode: 'popular' });
      return;
    }

    const animeModeBtn = e.target.closest('[data-anime-mode]');
    if (animeModeBtn) {
      state.animeMode = animeModeBtn.getAttribute('data-anime-mode');
      loadAnimeCatalog(true);
      return;
    }

    const roleBtn = e.target.closest('[data-char-role]');
    if (roleBtn) {
      state.animeCharRoleFilter = roleBtn.getAttribute('data-char-role');
      render();
      return;
    }

    const periodBtn = e.target.closest('[data-select-period]');
    if (periodBtn) {
      state.activePeriodId = periodBtn.getAttribute('data-select-period');
      render();
      return;
    }

    const strictPeriodBtn = e.target.closest('[data-toggle-period-strict]');
    if (strictPeriodBtn) {
      state.onlyActivePeriodTraits = !state.onlyActivePeriodTraits;
      render();
      return;
    }

    const profileTab = e.target.closest('[data-profile-tab]');
    if (profileTab) {
      state.activeProfileTab = profileTab.getAttribute('data-profile-tab');
      render();
      return;
    }

    const canonFilter = e.target.closest('[data-canon-filter]');
    if (canonFilter) {
      state.activeCanonFilter = canonFilter.getAttribute('data-canon-filter');
      render();
      return;
    }

    const pickModel = e.target.closest('[data-pick-model]');
    if (pickModel) {
      state.aiFormModel = pickModel.getAttribute('data-pick-model');
      render();
      return;
    }

    const editProv = e.target.closest('[data-edit-provider]');
    if (editProv) {
      const pid = editProv.getAttribute('data-edit-provider');
      const saved = ((state.aiSettingsData && state.aiSettingsData.saved_providers) || []).find((s) => s.provider_id === pid);
      state.aiFormProvider = pid;
      if (saved) {
        state.aiFormModel = saved.active_model;
        state.aiFormBaseUrl = saved.base_url || '';
      }
      state.aiTestResult = null;
      render();
      return;
    }

    const activateProv = e.target.closest('[data-activate-provider]');
    if (activateProv) {
      const pid = activateProv.getAttribute('data-activate-provider');
      Backend.activateAiProvider(pid).then(async (res) => {
        if (res.ok) {
          await hydrateAiSettings();
          showToast('Активный ИИ-провайдер переключён');
        } else {
          showToast(res.error || 'Не удалось переключить провайдера');
        }
        render();
      });
      return;
    }


    const rpsTabBtn = e.target.closest('[data-rps-tab]');
    if (rpsTabBtn) {
      state.rpsSubTab = rpsTabBtn.getAttribute('data-rps-tab');
      render();
      return;
    }

    const rpsModeBtn = e.target.closest('[data-rps-mode]');
    if (rpsModeBtn) {
      state.rpsScenario.mode = rpsModeBtn.getAttribute('data-rps-mode');
      render();
      return;
    }

    const rpsFillChat = e.target.closest('[data-rps-fill-chat]');
    if (rpsFillChat) {
      state.rpsChatInput = rpsFillChat.getAttribute('data-rps-fill-chat');
      render();
      const inp = document.getElementById('rpsChatInput');
      if (inp) inp.focus();
      return;
    }

    const rpsQuickChar = e.target.closest('[data-rps-quick-search-char]');
    if (rpsQuickChar) {
      state.rpsCharSearchQuery = rpsQuickChar.getAttribute('data-rps-quick-search-char');
      state.rpsSubTab = 'world';
      render();
      return;
    }

    const rpsAddAnime = e.target.closest('[data-rps-add-anime]');
    if (rpsAddAnime) {
      try {
        const a = JSON.parse(rpsAddAnime.getAttribute('data-rps-add-anime'));
        if (!state.rpsScenario.universe.selectedAnimes.some((x) => x.anilistId === a.anilistId)) {
          state.rpsScenario.universe.selectedAnimes.push(a);
          showToast(`Аниме «${a.titleRu}» добавлено во вселенную`);
          render();
        }
      } catch (_) {}
      return;
    }

    const rpsRemAnime = e.target.closest('[data-rps-remove-anime]');
    if (rpsRemAnime) {
      const aid = Number(rpsRemAnime.getAttribute('data-rps-remove-anime'));
      state.rpsScenario.universe.selectedAnimes = state.rpsScenario.universe.selectedAnimes.filter((x) => x.anilistId !== aid);
      render();
      return;
    }

    const rpsAddChar = e.target.closest('[data-rps-add-char]');
    if (rpsAddChar) {
      try {
        const c = JSON.parse(rpsAddChar.getAttribute('data-rps-add-char'));
        if (!state.rpsScenario.characters.some((x) => String(x.id) === String(c.id))) {
          state.rpsScenario.characters.push(c);
          showToast(`Персонаж «${c.nameRu}» добавлен в сценарий`);
          render();
        } else {
          showToast(`«${c.nameRu}» уже в сценарии`);
        }
      } catch (_) {}
      return;
    }

    const rpsRemChar = e.target.closest('[data-rps-remove-char]');
    if (rpsRemChar) {
      const cid = rpsRemChar.getAttribute('data-rps-remove-char');
      state.rpsScenario.characters = state.rpsScenario.characters.filter((x) => String(x.id) !== cid);
      render();
      return;
    }

    const rpsRemRel = e.target.closest('[data-rps-remove-rel]');
    if (rpsRemRel) {
      const rid = rpsRemRel.getAttribute('data-rps-remove-rel');
      state.rpsScenario.relationships = state.rpsScenario.relationships.filter((x) => x.id !== rid);
      render();
      return;
    }

    const rpsToggleOc = e.target.closest('[data-rps-toggle-oc]');
    if (rpsToggleOc) {
      const oid = rpsToggleOc.getAttribute('data-rps-toggle-oc');
      const exists = (state.rpsScenario.ocs || []).some((x) => x.id === oid);
      if (exists) {
        state.rpsScenario.ocs = state.rpsScenario.ocs.filter((x) => x.id !== oid);
        showToast('OC убран из текущего сценария');
      } else {
        const found = state.rpsOCs.find((x) => x.id === oid);
        if (found) {
          state.rpsScenario.ocs.push(found);
          showToast(`OC «${found.name}» добавлен в сценарий`);
        }
      }
      render();
      return;
    }

    const rpsEditOc = e.target.closest('[data-rps-edit-oc]');
    if (rpsEditOc) {
      const oid = rpsEditOc.getAttribute('data-rps-edit-oc');
      const found = state.rpsOCs.find((x) => x.id === oid);
      if (found) {
        state.rpsEditingOC = { ...found };
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const rpsDelOc = e.target.closest('[data-rps-delete-oc]');
    if (rpsDelOc) {
      const oid = rpsDelOc.getAttribute('data-rps-delete-oc');
      RPStudio.deleteOC(oid).then((updated) => {
        state.rpsOCs = updated;
        state.rpsScenario.ocs = state.rpsScenario.ocs.filter((x) => x.id !== oid);
        showToast('Персонаж OC удалён');
        render();
      });
      return;
    }

    const rpsLoadSc = e.target.closest('[data-rps-load-scenario]');
    if (rpsLoadSc) {
      const sid = rpsLoadSc.getAttribute('data-rps-load-scenario');
      const found = state.rpsScenarios.find((x) => x.id === sid);
      if (found) {
        state.rpsScenario = {
          ...RPStudio.createEmptyScenario(),
          ...found,
          universe: { ...RPStudio.createEmptyScenario().universe, ...(found.universe || {}) },
          settings: { ...RPStudio.createDefaultSettings(), ...(found.settings || {}) },
          chatHistory: found.chat_history || found.chatHistory || RPStudio.createEmptyScenario().chatHistory,
          targetModel: found.target_model || found.targetModel || 'chatgpt',
          generatedPrompt: found.generated_prompt || found.generatedPrompt || '',
        };
        state.rpsSubTab = 'builder';
        showToast(`Открыт сценарий «${found.title}»`);
        render();
      }
      return;
    }

    const rpsCopySc = e.target.closest('[data-rps-copy-scenario]');
    if (rpsCopySc) {
      const sid = rpsCopySc.getAttribute('data-rps-copy-scenario');
      const found = state.rpsScenarios.find((x) => x.id === sid);
      const txt = found && (found.generated_prompt || found.generatedPrompt);
      if (txt) copyTextToClipboard(txt);
      return;
    }

    const rpsDelSc = e.target.closest('[data-rps-delete-scenario]');
    if (rpsDelSc) {
      const sid = rpsDelSc.getAttribute('data-rps-delete-scenario');
      RPStudio.deleteScenario(sid).then((updated) => {
        state.rpsScenarios = updated;
        showToast('Сценарий удалён из библиотеки');
        render();
      });
      return;
    }

    const delProv = e.target.closest('[data-delete-provider]');
    if (delProv) {
      const pid = delProv.getAttribute('data-delete-provider');
      Backend.deleteAiProvider(pid).then(async (res) => {
        if (res.ok) {
          await hydrateAiSettings();
          showToast('API-ключ удалён с сервера');
        } else {
          showToast(res.error || 'Не удалось удалить ключ');
        }
        render();
      });
      return;
    }
  });

  function init() {
    updateFavCountBadge();
    updateNavActive();
    render();
    hydrateBackendState();
    hydrateCuratedPosters();
    hydrateDemoCharacterPortraits();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/**
 * AnimeSoul 3.0 — Расширенный клиент AniList GraphQL API + Jikan HD-фоллбэк.
 * Поддерживает:
 *   - Глобальный каталог аниме (TV, MOVIE, OVA, SPECIAL, ONA, классика, новинки, малоизвестные).
 *   - Полный постраничный состав персонажей любого аниме (MAIN, SUPPORTING, BACKGROUND).
 *   - HD-изображения: coverImage.extraLarge || large для постеров, image.large для портретов.
 *   - Резервный поиск изображения через Jikan (MyAnimeList) при отсутствии портрета в AniList.
 */

window.AniListService = (() => {
  const ENDPOINT = 'https://graphql.anilist.co';
  const JIKAN_ENDPOINT = 'https://api.jikan.moe/v4';
  const CACHE_PREFIX = 'animesoul_anilist_v3_2_';
  const memoryCache = new Map();

  const AOT_FALLBACK_ROSTER = [
    { id: 40881, role: 'MAIN', nameFull: 'Mikasa Ackerman', nameNative: 'ミカサ・アッカーマン', favourites: 54000 },
    { id: 45627, role: 'MAIN', nameFull: 'Levi', nameNative: 'リヴァイ', favourites: 140000 },
    { id: 40882, role: 'MAIN', nameFull: 'Eren Yeager', nameNative: 'エレン・イェーガー', favourites: 95000 },
    { id: 46494, role: 'MAIN', nameFull: 'Armin Arlert', nameNative: 'アルミン・アルレルト', favourites: 36000 },
    { id: 46496, role: 'SUPPORTING', nameFull: 'Erwin Smith', nameNative: 'エルヴィン・スミス', favourites: 51000 },
    { id: 71121, role: 'SUPPORTING', nameFull: 'Hange Zoe', nameNative: 'ハンジ・ゾエ', favourites: 34000 },
    { id: 46498, role: 'SUPPORTING', nameFull: 'Jean Kirstein', nameNative: 'ジャン・キルシュタイン', favourites: 14000 },
    { id: 45887, role: 'SUPPORTING', nameFull: 'Sasha Blouse', nameNative: 'サシャ・ブラウス', favourites: 22000 },
    { id: 46490, role: 'SUPPORTING', nameFull: 'Historia Reiss', nameNative: 'ヒストリア・レイス', favourites: 12500 },
    { id: 46484, role: 'SUPPORTING', nameFull: 'Reiner Braun', nameNative: 'ライナー・ブラウン', favourites: 24000 },
    { id: 46482, role: 'SUPPORTING', nameFull: 'Annie Leonhart', nameNative: 'アニ・レオンハート', favourites: 13000 },
    { id: 120714, role: 'SUPPORTING', nameFull: 'Zeke Yeager', nameNative: 'ジーク・イェーガー', favourites: 15000 },
    { id: 46492, role: 'SUPPORTING', nameFull: 'Connie Springer', nameNative: 'コニー・スプリンガー', favourites: 3200 },
    { id: 46486, role: 'SUPPORTING', nameFull: 'Bertholdt Hoover', nameNative: 'ベルトルト・フーバー', favourites: 4800 },
    { id: 88276, role: 'SUPPORTING', nameFull: 'Kenny Ackerman', nameNative: 'ケニー・アッカーマン', favourites: 3900 },
    { id: 46488, role: 'BACKGROUND', nameFull: 'Marco Bott', nameNative: 'マルコ・ボット', favourites: 1800 },
  ];

  function isPlaceholderUrl(url) {
    if (!url) return true;
    const low = String(url).toLowerCase();
    return low.includes('default.jpg') || low.includes('default.png') || low.includes('questionmark');
  }

  function getHdPoster(coverImage) {
    if (!coverImage) return '';
    return coverImage.extraLarge || coverImage.large || coverImage.medium || '';
  }

  function getHdPortrait(imageObj) {
    if (!imageObj) return '';
    const candidate = imageObj.large || imageObj.medium || '';
    return isPlaceholderUrl(candidate) ? '' : candidate;
  }

  function readCache(key) {
    if (memoryCache.has(key)) return memoryCache.get(key);
    try {
      const raw = sessionStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.expiresAt > Date.now()) {
        memoryCache.set(key, parsed.data);
        return parsed.data;
      }
    } catch (_) {
      // Игнорируем ограничения sessionStorage
    }
    return null;
  }

  function writeCache(key, data, ttlMs = 30 * 60 * 1000) {
    memoryCache.set(key, data);
    try {
      sessionStorage.setItem(
        CACHE_PREFIX + key,
        JSON.stringify({ data, expiresAt: Date.now() + ttlMs })
      );
    } catch (_) {
      // Игнорируем переполнение квоты
    }
  }

  async function graphqlRequest(query, variables = {}, cacheKey = null) {
    if (cacheKey) {
      const cached = readCache(cacheKey);
      if (cached) return cached;
    }

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables }),
      });

      if (!response.ok) {
        throw new Error(`AniList HTTP ${response.status}`);
      }

      const json = await response.json();
      if (json.errors && json.errors.length > 0) {
        throw new Error(json.errors[0].message || 'Ошибка AniList GraphQL');
      }

      if (cacheKey && json.data) {
        writeCache(cacheKey, json.data);
      }
      return json.data;
    } catch (err) {
      console.warn('[AniListService] Не удалось получить данные:', err.message);
      return null;
    }
  }

  async function fetchFallbackCharacterImage(characterName) {
    if (!characterName) return '';
    const cacheKey = `jikan_char_img_${characterName.toLowerCase().trim()}`;
    const cached = readCache(cacheKey);
    if (cached !== null) return cached;
    try {
      const resp = await fetch(`${JIKAN_ENDPOINT}/characters?q=${encodeURIComponent(characterName)}&limit=1`);
      if (!resp.ok) return '';
      const json = await resp.json();
      const first = json && json.data && json.data[0];
      const url =
        (first && first.images && first.images.webp && first.images.webp.image_url) ||
        (first && first.images && first.images.jpg && first.images.jpg.image_url) ||
        '';
      const clean = isPlaceholderUrl(url) ? '' : url;
      writeCache(cacheKey, clean, 60 * 60 * 1000);
      return clean;
    } catch (_) {
      return '';
    }
  }

  async function fetchAnimeList({
    page = 1,
    perPage = 12,
    search = '',
    genre = '',
    format = '',
    yearFrom = null,
    yearTo = null,
    sort = 'POPULARITY_DESC',
    popularityLesser = null,
    averageScoreGreater = null,
  } = {}) {
    const query = `
      query (
        $page: Int, $perPage: Int, $search: String, $genre: String,
        $format: MediaFormat, $startDateGreater: FuzzyDateInt, $startDateLesser: FuzzyDateInt,
        $sort: [MediaSort], $popularityLesser: Int, $averageScoreGreater: Int
      ) {
        Page(page: $page, perPage: $perPage) {
          pageInfo {
            total
            currentPage
            lastPage
            hasNextPage
          }
          media(
            type: ANIME
            isAdult: false
            search: $search
            genre: $genre
            format: $format
            startDate_greater: $startDateGreater
            startDate_lesser: $startDateLesser
            sort: $sort
            popularity_lesser: $popularityLesser
            averageScore_greater: $averageScoreGreater
          ) {
            id
            idMal
            title { romaji english native }
            coverImage { extraLarge large medium color }
            genres
            averageScore
            popularity
            seasonYear
            episodes
            format
            status
            description(asHtml: false)
          }
        }
      }
    `;

    const variables = { page, perPage, sort: [sort] };
    if (search) variables.search = search;
    if (genre) variables.genre = genre;
    if (format) variables.format = format;
    if (yearFrom) variables.startDateGreater = Number(yearFrom) * 10000;
    if (yearTo) variables.startDateLesser = Number(yearTo) * 10000 + 1231;
    if (popularityLesser) variables.popularityLesser = popularityLesser;
    if (averageScoreGreater) variables.averageScoreGreater = averageScoreGreater;

    const cacheKey = `anime_list_v3_${JSON.stringify(variables)}`;
    const data = await graphqlRequest(query, variables, cacheKey);
    return data && data.Page ? data.Page : null;
  }

  async function fetchAnimeByIds(ids = []) {
    if (!ids.length) return [];
    const query = `
      query ($ids: [Int]) {
        Page(page: 1, perPage: 30) {
          media(id_in: $ids, type: ANIME) {
            id
            idMal
            title { romaji english native }
            coverImage { extraLarge large medium color }
            genres
            averageScore
            popularity
            seasonYear
            episodes
            format
            description(asHtml: false)
          }
        }
      }
    `;
    const sortedKey = [...ids].sort((a, b) => a - b).join('_');
    const data = await graphqlRequest(query, { ids }, `anime_ids_v3_${sortedKey}`);
    return data && data.Page && data.Page.media ? data.Page.media : [];
  }

  async function fetchAnimeDetails(anilistId) {
    const query = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          id
          idMal
          title { romaji english native }
          coverImage { extraLarge large medium color }
          genres
          averageScore
          popularity
          seasonYear
          episodes
          duration
          format
          status
          studios(isMain: true) { nodes { name } }
          description(asHtml: false)
        }
      }
    `;
    const data = await graphqlRequest(query, { id: Number(anilistId) }, `anime_detail_v3_${anilistId}`);
    return data ? data.Media : null;
  }

  async function fetchAnimeCharactersPage(anilistAnimeId, page = 1, perPage = 25) {
    const query = `
      query ($id: Int, $page: Int, $perPage: Int) {
        Media(id: $id, type: ANIME) {
          characters(page: $page, perPage: $perPage, sort: [ROLE, FAVOURITES_DESC]) {
            pageInfo {
              total
              currentPage
              lastPage
              hasNextPage
            }
            edges {
              role
              node {
                id
                name { full native }
                image { large medium }
                favourites
              }
            }
          }
        }
      }
    `;
    const cacheKey = `anime_chars_page_v3_${anilistAnimeId}_p${page}_n${perPage}`;
    const data = await graphqlRequest(
      query,
      { id: Number(anilistAnimeId), page, perPage },
      cacheKey
    );
    return data && data.Media && data.Media.characters ? data.Media.characters : null;
  }

  async function fetchCharactersForAnime(anilistAnimeId) {
    const pageData = await fetchAnimeCharactersPage(anilistAnimeId, 1, 25);
    if (!pageData || !pageData.edges) return [];
    return pageData.edges.map((e) => e.node);
  }

  async function searchCharacters({ search = '', page = 1, perPage = 16, sort = 'FAVOURITES_DESC' } = {}) {
    const query = `
      query ($page: Int, $perPage: Int, $search: String, $sort: [CharacterSort]) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage hasNextPage }
          characters(search: $search, sort: $sort) {
            id
            name { full native }
            image { large medium }
            favourites
            gender
            age
            media(type: ANIME, sort: POPULARITY_DESC, perPage: 1) {
              nodes {
                id
                idMal
                title { romaji english native }
              }
            }
          }
        }
      }
    `;
    const variables = { page, perPage, sort: [sort] };
    if (search) variables.search = search;
    const cacheKey = `char_search_v3_${JSON.stringify(variables)}`;
    const data = await graphqlRequest(query, variables, cacheKey);
    return data && data.Page ? data.Page : null;
  }

  return {
    ENDPOINT,
    AOT_FALLBACK_ROSTER,
    getHdPoster,
    getHdPortrait,
    isPlaceholderUrl,
    fetchFallbackCharacterImage,
    fetchAnimeList,
    fetchAnimeByIds,
    fetchAnimeDetails,
    fetchAnimeCharactersPage,
    fetchCharactersForAnime,
    searchCharacters,
  };
})();

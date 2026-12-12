/**
 * AnimeSoul — Русская локализация каталога, жанров и поискового словаря
 * Поддерживает поиск по русским, английским и японским названиям.
 * Постеры и портреты загружаются динамически через AniList API (или отображается заглушка).
 */

window.AnimeSoulCatalogRu = (() => {
  // Соответствие жанров AniList (EN) -> Русский интерфейс
  const GENRES_RU = {
    Action: 'Экшен',
    Adventure: 'Приключения',
    Comedy: 'Комедия',
    Drama: 'Драма',
    Fantasy: 'Фэнтези',
    Horror: 'Ужасы',
    MahouShoujo: 'Махо-сёдзё',
    Mecha: 'Меха',
    Music: 'Музыка',
    Mystery: 'Детектив и тайна',
    Psychological: 'Психология',
    Romance: 'Романтика',
    'Sci-Fi': 'Научная фантастика',
    'Slice of Life': 'Повседневность',
    Sports: 'Спорт',
    Supernatural: 'Сверхъестественное',
    Thriller: 'Триллер',
  };

  // Словарь для перевода частых русских поисковых запросов в запросы для AniList API
  const RU_TO_ANILIST_QUERY = {
    'атака титанов': 'Shingeki no Kyojin',
    'вторжение гигантов': 'Shingeki no Kyojin',
    'микаса': 'Mikasa Ackerman',
    'микаса аккерман': 'Mikasa Ackerman',
    'леви': 'Levi',
    'леви аккерман': 'Levi',
    'эрен': 'Eren Yeager',
    'эрен йегер': 'Eren Yeager',
    'армин': 'Armin Arlert',
    'армин арлерт': 'Armin Arlert',
    'психопаспорт': 'Psycho-Pass',
    'фрирен': 'Sousou no Frieren',
    'провожающая в последний путь фрирен': 'Sousou no Frieren',
    'мастер муси': 'Mushishi',
    'мусиси': 'Mushishi',
    'монстр': 'Monster',
    'эксперименты лэйн': 'Serial Experiments Lain',
    'лэйн': 'Lain Iwakura',
    'тетрадь смерти': 'Death Note',
    'лайт': 'Light Yagami',
    'врата штейна': 'Steins;Gate',
    'окабэ': 'Rintarou Okabe',
    'сага о винланде': 'Vinland Saga',
    'торфинн': 'Thorfinn',
    'берсерк': 'Berserk',
    'гатс': 'Guts',
    'евангелион': 'Neon Genesis Evangelion',
    'синдзи': 'Shinji Ikari',
    'стальной алхимик': 'Fullmetal Alchemist: Brotherhood',
    'код гиас': 'Code Geass',
    'лелуш': 'Lelouch Lamperouge',
    'магическая битва': 'Jujutsu Kaisen',
    'годжо': 'Satoru Gojo',
    'человек-бензопила': 'Chainsaw Man',
    'клинок рассекающий демонов': 'Kimetsu no Yaiba',
    'наруто': 'Naruto',
    'ван пис': 'One Piece',
    'блич': 'Bleach',
    'ковбой бибоп': 'Cowboy Bebop',
    'спайк': 'Spike Spiegel',
    'тетрадь дружбы нацумэ': 'Natsume Yuujinchou',
    'эрго прокси': 'Ergo Proxy',
    'технолайз': 'Texhnolyze',
    'альянс серокрылых': 'Haibane Renmei',
    'пинг-понг': 'Ping Pong the Animation',
    'странная история': 'Mononoke',
    'мононокэ': 'Mononoke',
    'девочка-волшебница мадока': 'Mahou Shoujo Madoka Magica',
    'хантер х хантер': 'Hunter x Hunter',
    'охотник х охотник': 'Hunter x Hunter',
    'обещанный неверленд': 'Yakusoku no Neverland',
    'токийский гуль': 'Tokyo Ghoul',
    'канеки': 'Ken Kaneki',
    'поднятие уровня в одиночку': 'Solo Leveling',
  };

  // Локализованные русские карточки-ориентиры (популярные + культовые/малоизвестные)
  // Используются для обогащения выдачи AniList русскими названиями и как резерв при офлайн-режиме
  const CURATED_ANIME_RU = [
    {
      anilistId: 16498,
      titleRu: 'Атака титанов',
      titleEn: 'Attack on Titan',
      titleNative: '進撃の巨人',
      romaji: 'Shingeki no Kyojin',
      year: 2013,
      episodes: 25,
      score: 85,
      popularityTier: 'popular',
      genres: ['Action', 'Drama', 'Fantasy', 'Mystery'],
      summaryRu:
        'Человечество столетие живёт за тремя гигантскими стенами, спасаясь от титанов. После падения стены Мария Эрен Йегер, Микаса Аккерман и Армин Арлерт вступают в армию, постепенно раскрывая жестокую правду о внешнем мире и природе конфликта.',
      hasRpProfiles: true,
    },
    {
      anilistId: 13601,
      titleRu: 'Психопаспорт',
      titleEn: 'Psycho-Pass',
      titleNative: 'サイコパス',
      romaji: 'PSYCHO-PASS',
      year: 2012,
      episodes: 22,
      score: 82,
      popularityTier: 'popular',
      genres: ['Action', 'Psychological', 'Sci-Fi', 'Thriller'],
      summaryRu:
        'В Японии будущего система «Сивилла» в реальном времени измеряет психическое состояние граждан и их коэффициент преступности. Молодой инспектор Аканэ Цунэмори сталкивается с этическими пределами тотального контроля.',
      hasRpProfiles: false,
    },
    {
      anilistId: 154587,
      titleRu: 'Провожающая в последний путь Фрирен',
      titleEn: "Frieren: Beyond Journey's End",
      titleNative: '葬送のフリーレン',
      romaji: 'Sousou no Frieren',
      year: 2023,
      episodes: 28,
      score: 91,
      popularityTier: 'popular',
      genres: ['Adventure', 'Drama', 'Fantasy'],
      summaryRu:
        'После победы над Королём Демонов эльфийская волшебница Фрирен переживает смерть смертных спутников и отправляется в новое странствие, чтобы научиться понимать человеческие чувства и ценность быстротечного времени.',
      hasRpProfiles: false,
    },
    {
      anilistId: 457,
      titleRu: 'Мастер муси',
      titleEn: 'Mushishi',
      titleNative: '蟲師',
      romaji: 'Mushishi',
      year: 2005,
      episodes: 26,
      score: 85,
      popularityTier: 'cult',
      genres: ['Adventure', 'Fantasy', 'Mystery', 'Slice of Life', 'Supernatural'],
      summaryRu:
        'Странствующий исследователь Гинко путешествует по горным деревням, изучая загадочных примитивных существ «муси», незримо влияющих на людей и природу. Созерцательная, глубоко психологичная антология.',
      hasRpProfiles: false,
    },
    {
      anilistId: 19,
      titleRu: 'Монстр',
      titleEn: 'Monster',
      titleNative: 'モンスター',
      romaji: 'MONSTER',
      year: 2004,
      episodes: 74,
      score: 88,
      popularityTier: 'cult',
      genres: ['Drama', 'Horror', 'Mystery', 'Psychological', 'Thriller'],
      summaryRu:
        'Блестящий нейрохирург Кэндзо Тэнма спасает жизнь раненому мальчику вместо влиятельного политика. Девять лет спустя он узнаёт, что спасённый им Йохан стал хладнокровным манипулятором, и отправляется по его следу.',
      hasRpProfiles: false,
    },
    {
      anilistId: 339,
      titleRu: 'Эксперименты Лэйн',
      titleEn: 'Serial Experiments Lain',
      titleNative: 'シリアルエクスペリメンツレイン',
      romaji: 'serial experiments lain',
      year: 1998,
      episodes: 13,
      score: 80,
      popularityTier: 'cult',
      genres: ['Drama', 'Mystery', 'Psychological', 'Sci-Fi', 'Supernatural'],
      summaryRu:
        'Замкнутая школьница Лэйн Ивакура получает письмо от погибшей одноклассницы и погружается в глобальную сеть «Сеть», где границы между сознанием, памятью и физической реальностью постепенно стираются.',
      hasRpProfiles: false,
    },
    {
      anilistId: 9253,
      titleRu: 'Врата Штейна',
      titleEn: 'Steins;Gate',
      titleNative: 'シュタインズ・ゲート',
      romaji: 'Steins;Gate',
      year: 2011,
      episodes: 24,
      score: 89,
      popularityTier: 'popular',
      genres: ['Drama', 'Psychological', 'Sci-Fi', 'Thriller'],
      summaryRu:
        'Эксцентричный студент Ринтаро Окабэ случайно создаёт устройство, способное отправлять сообщения в прошлое. Безобидные эксперименты оборачиваются отчаянной борьбой за сохранение жизней близких на разных мировых линиях.',
      hasRpProfiles: false,
    },
    {
      anilistId: 101348,
      titleRu: 'Сага о Винланде',
      titleEn: 'Vinland Saga',
      titleNative: 'ヴィンランド・サガ',
      romaji: 'Vinland Saga',
      year: 2019,
      episodes: 24,
      score: 87,
      popularityTier: 'popular',
      genres: ['Action', 'Adventure', 'Drama'],
      summaryRu:
        'Юный Торфинн, одержимый местью за гибель отца, проходит путь через жестокие войны викингов, чтобы постепенно переосмыслить цену насилия и понятие подлинной силы.',
      hasRpProfiles: false,
    },
    {
      anilistId: 790,
      titleRu: 'Эрго Прокси',
      titleEn: 'Ergo Proxy',
      titleNative: 'エルゴプラクシー',
      romaji: 'Ergo Proxy',
      year: 2006,
      episodes: 23,
      score: 77,
      popularityTier: 'cult',
      genres: ['Mystery', 'Psychological', 'Sci-Fi'],
      summaryRu:
        'В купольном городе Ромдо люди сосуществуют с андроидами-авторейвами под контролем корпоративного правительства. Инспектор Рил Мейер расследует вирус самосознания и тайну загадочных существ Прокси.',
      hasRpProfiles: false,
    },
    {
      anilistId: 387,
      titleRu: 'Альянс Серокрылых',
      titleEn: 'Haibane Renmei',
      titleNative: '灰羽連盟',
      romaji: 'Haibane Renmei',
      year: 2002,
      episodes: 13,
      score: 79,
      popularityTier: 'cult',
      genres: ['Drama', 'Fantasy', 'Mystery', 'Psychological', 'Slice of Life'],
      summaryRu:
        'В окружённом стенами городе Гли рождаются существа с пепельными крыльями и нимбами, не помнящие прошлой жизни. Камерная драма о принятии вины, одиночестве и исцелении.',
      hasRpProfiles: false,
    },
    {
      anilistId: 2246,
      titleRu: 'Мононокэ',
      titleEn: 'Mononoke',
      titleNative: 'モノノ怪',
      romaji: 'Mononoke',
      year: 2007,
      episodes: 12,
      score: 82,
      popularityTier: 'cult',
      genres: ['Fantasy', 'Horror', 'Mystery', 'Psychological', 'Supernatural'],
      summaryRu:
        'Безымянный Аптекарь странствует по феодальной Японии, изгоняя мстительных духов мононокэ. Чтобы обнажить меч, он обязан раскрыть форму, истину и причину каждой человеческой трагедии.',
      hasRpProfiles: false,
    },
    {
      anilistId: 1535,
      titleRu: 'Тетрадь смерти',
      titleEn: 'Death Note',
      titleNative: 'デスノート',
      romaji: 'DEATH NOTE',
      year: 2006,
      episodes: 37,
      score: 84,
      popularityTier: 'popular',
      genres: ['Mystery', 'Psychological', 'Supernatural', 'Thriller'],
      summaryRu:
        'Интеллектуальное противостояние старшеклассника Лайта Ягами, обретшего тетрадь бога смерти, и загадочного детектива L — эталон психологического поединка характеров.',
      hasRpProfiles: false,
    },
  ];

  // Быстрый поиск русской локализации по AniList ID
  const CURATED_BY_ID = new Map(CURATED_ANIME_RU.map((item) => [item.anilistId, item]));

  function translateGenre(enGenre) {
    return GENRES_RU[enGenre] || enGenre;
  }

  function resolveSearchQueryForAniList(rawQuery) {
    const clean = (rawQuery || '').trim();
    if (!clean) return '';
    const lower = clean.toLowerCase();
    if (RU_TO_ANILIST_QUERY[lower]) return RU_TO_ANILIST_QUERY[lower];

    // Частичное совпадение по русскому словарю
    for (const [ruKey, enVal] of Object.entries(RU_TO_ANILIST_QUERY)) {
      if (lower.includes(ruKey) || ruKey.includes(lower)) {
        return enVal;
      }
    }
    return clean;
  }

  return {
    GENRES_RU,
    RU_TO_ANILIST_QUERY,
    CURATED_ANIME_RU,
    CURATED_BY_ID,
    translateGenre,
    resolveSearchQueryForAniList,
  };
})();

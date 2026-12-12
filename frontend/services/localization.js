/**
 * AnimeSoul 3.0 — Универсальная система русификации всего каталога (Frontend + кэш + сервер).
 *
 * Строгий приоритет локализации:
 *   1. Устоявшееся русское название (established_ru).
 *   2. Официальное русское название (official_ru).
 *   3. Распространённый русский вариант (common_ru).
 *   4. Кэш верифицированных переводов (включая ответы сервера /api/localize/batch + ИИ).
 *   5. Двухрежимная фонетическая транслитерация (translit):
 *      - Японский ромадзи -> система Поливанова (по кандзи/хирагане и фонотактике).
 *      - Английские/европейские названия и имена -> практическая русская транскрипция (по катакане и латинским кластерам).
 *
 * Правила:
 *   - Имена персонажей никогда не переводятся дословно.
 *   - Официальные названия не выдумываются.
 *   - Описания на карточках всегда отображаются на русском (кэш/ИИ или русская сводка по метаданным).
 */

window.AnimeSoulLocalization = (() => {
  const CACHE_KEY = 'animesoul_loc_cache_v3_2';
  const cache = new Map();

  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      Object.entries(parsed).forEach(([k, v]) => cache.set(k, v));
    }
  } catch (_) {
    // Игнорируем ограничения sessionStorage
  }

  function persistCache() {
    try {
      const obj = {};
      let count = 0;
      for (const [k, v] of cache.entries()) {
        obj[k] = v;
        count += 1;
        if (count >= 800) break;
      }
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(obj));
    } catch (_) {
      // Игнорируем переполнение квоты
    }
  }

  // -------------------------------------------------------------------------
  // 1. Проверенные русские соответствия: key -> [nameRu, tier]
  //    Базовые франшизы автоматически покрывают все сезоны, части, OVA и фильмы!
  // -------------------------------------------------------------------------
  const ANIME_TITLE_MAP = {
    'shingeki no kyojin': ['Атака титанов', 'established_ru'],
    'attack on titan': ['Атака титанов', 'established_ru'],
    'psycho-pass': ['Психопаспорт', 'established_ru'],
    'sousou no frieren': ['Провожающая в последний путь Фрирен', 'official_ru'],
    "frieren: beyond journey's end": ['Провожающая в последний путь Фрирен', 'official_ru'],
    'mushishi': ['Мастер муси', 'established_ru'],
    'monster': ['Монстр', 'established_ru'],
    'serial experiments lain': ['Эксперименты Лэйн', 'established_ru'],
    'steins;gate': ['Врата Штейна', 'established_ru'],
    'steins;gate 0': ['Врата Штейна 0', 'established_ru'],
    'vinland saga': ['Сага о Винланде', 'official_ru'],
    'ergo proxy': ['Эрго Прокси', 'established_ru'],
    'haibane renmei': ['Альянс Серокрылых', 'established_ru'],
    'mononoke': ['Мононокэ', 'established_ru'],
    'death note': ['Тетрадь смерти', 'established_ru'],
    'fullmetal alchemist: brotherhood': ['Стальной алхимик: Братство', 'established_ru'],
    'fullmetal alchemist': ['Стальной алхимик', 'established_ru'],
    'hagane no renkinjutsushi': ['Стальной алхимик', 'established_ru'],
    'neon genesis evangelion': ['Евангелион', 'established_ru'],
    'shin seiki evangelion': ['Евангелион', 'established_ru'],
    'code geass: hangyaku no lelouch': ['Код Гиас: Восставший Лелуш', 'established_ru'],
    'code geass: lelouch of the rebellion': ['Код Гиас: Восставший Лелуш', 'established_ru'],
    'jujutsu kaisen': ['Магическая битва', 'official_ru'],
    'chainsaw man': ['Человек-бензопила', 'official_ru'],
    'kimetsu no yaiba': ['Клинок, рассекающий демонов', 'official_ru'],
    'demon slayer: kimetsu no yaiba': ['Клинок, рассекающий демонов', 'official_ru'],
    'demon slayer': ['Клинок, рассекающий демонов', 'official_ru'],
    'cowboy bebop': ['Ковбой Бибоп', 'established_ru'],
    'hunter x hunter': ['Охотник х Охотник', 'established_ru'],
    'berserk': ['Берсерк', 'established_ru'],
    'kenpuu denki berserk': ['Берсерк', 'established_ru'],
    'naruto': ['Наруто', 'established_ru'],
    'naruto: shippuuden': ['Наруто: Ураганные хроники', 'established_ru'],
    'naruto shippuden': ['Наруто: Ураганные хроники', 'established_ru'],
    'one piece': ['Ван-Пис', 'established_ru'],
    'bleach': ['Блич', 'established_ru'],
    'solo leveling': ['Поднятие уровня в одиночку', 'official_ru'],
    'ore dake level up na ken': ['Поднятие уровня в одиночку', 'official_ru'],
    'tokyo ghoul': ['Токийский гуль', 'established_ru'],
    'boku no hero academia': ['Моя геройская академия', 'official_ru'],
    'my hero academia': ['Моя геройская академия', 'official_ru'],
    'mob psycho 100': ['Моб Психо 100', 'official_ru'],
    'one punch man': ['Ванпанчмен', 'established_ru'],
    'spy x family': ['Семья шпиона', 'official_ru'],
    'violet evergarden': ['Вайолет Эвергарден', 'official_ru'],
    'made in abyss': ['Созданный в Бездне', 'official_ru'],
    're:zero kara hajimeru isekai seikatsu': ['Re:Zero — жизнь с нуля в альтернативном мире', 'official_ru'],
    're:zero -starting life in another world-': ['Re:Zero — жизнь с нуля в альтернативном мире', 'official_ru'],
    'kaguya-sama: love is war': ['Госпожа Кагуя: В любви как на войне', 'official_ru'],
    'bocchi the rock!': ['Одинокий рокер!', 'common_ru'],
    'cyberpunk: edgerunners': ['Киберпанк: Бегущие по краю', 'official_ru'],
    'your name.': ['Твоё имя', 'official_ru'],
    'kimi no na wa.': ['Твоё имя', 'official_ru'],
    'spirited away': ['Унесённые призраками', 'official_ru'],
    'sen to chihiro no kamikakushi': ['Унесённые призраками', 'official_ru'],
    'princess mononoke': ['Принцесса Мононоке', 'official_ru'],
    'mononoke-hime': ['Принцесса Мононоке', 'official_ru'],
    'akira': ['Акира', 'established_ru'],
    'ghost in the shell': ['Призрак в доспехах', 'established_ru'],
    'koukaku kidoutai': ['Призрак в доспехах', 'established_ru'],
    'perfect blue': ['Истинная грусть', 'established_ru'],
    'paprika': ['Паприка', 'established_ru'],
    'samurai champloo': ['Самурай Чамплу', 'established_ru'],
    'trigun': ['Триган', 'established_ru'],
    'hellsing ultimate': ['Хеллсинг Ultimate', 'established_ru'],
    'hellsing': ['Хеллсинг', 'established_ru'],
    'parasyte -the maxim-': ['Паразит: Учение о жизни', 'established_ru'],
    'kiseijuu: sei no kakuritsu': ['Паразит: Учение о жизни', 'established_ru'],
    'dororo': ['Дороро', 'established_ru'],
    'pluto': ['Плутон', 'official_ru'],
    'dandadan': ['Дандадан', 'official_ru'],
    'kusuriya no hitorigoto': ['Монолог фармацевта', 'official_ru'],
    'the apothecary diaries': ['Монолог фармацевта', 'official_ru'],
    'oshi no ko': ['Звёздное дитя', 'official_ru'],
    'sword art online': ['Мастера Меча Онлайн', 'official_ru'],
    'black clover': ['Чёрный клевер', 'official_ru'],
    'blue lock': ['Синяя тюрьма: Блю Лок', 'official_ru'],
    'death parade': ['Парад смерти', 'established_ru'],
    'jojo no kimyou na bouken': ['Невероятные приключения ДжоДжо', 'established_ru'],
    "jojo's bizarre adventure": ['Невероятные приключения ДжоДжо', 'established_ru'],
    'bungou stray dogs': ['Великий из бродячих псов', 'official_ru'],
    'bungo stray dogs': ['Великий из бродячих псов', 'official_ru'],
    'dr. stone': ['Доктор Стоун', 'official_ru'],
    'the promised neverland': ['Обещанный Неверленд', 'official_ru'],
    'yakusoku no neverland': ['Обещанный Неверленд', 'official_ru'],
    'tokyo revengers': ['Токийские мстители', 'official_ru'],
    'haikyuu!!': ['Волейбол!!', 'established_ru'],
    'haikyu!!': ['Волейбол!!', 'established_ru'],
    'kuroko no basket': ['Баскетбол Куроко', 'established_ru'],
    'tengen toppa gurren lagann': ['Гуррен-Лаганн', 'established_ru'],
    'gurren lagann': ['Гуррен-Лаганн', 'established_ru'],
    'kill la kill': ['Убить или быть убитым', 'established_ru'],
    'akame ga kill!': ['Убийца Акамэ!', 'established_ru'],
    'noragami': ['Бездомный бог', 'established_ru'],
    'soul eater': ['Пожиратель душ', 'established_ru'],
    'fairy tail': ['Хвост Феи', 'established_ru'],
    'gintama': ['Гинтама', 'established_ru'],
    'dragon ball': ['Драконий жемчуг', 'established_ru'],
    'dragon ball z': ['Драконий жемчуг Зет', 'established_ru'],
    'sailor moon': ['Сейлор Мун', 'established_ru'],
    'inuyasha': ['Инуяся', 'established_ru'],
    'yu yu hakusho': ['Отчёт о буйстве духов', 'established_ru'],
    'rurouni kenshin': ['Бродяга Кэнсин', 'established_ru'],
    'black lagoon': ['Пираты «Чёрной лагуны»', 'established_ru'],
    'baccano!': ['Шумиха!', 'established_ru'],
    'durarara!!': ['Дюрарара!!', 'established_ru'],
    'clannad': ['Кланнад', 'established_ru'],
    'angel beats!': ['Ангельские ритмы!', 'established_ru'],
    'charlotte': ['Шарлотта', 'established_ru'],
    'toradora!': ['Торадора!', 'established_ru'],
    'your lie in april': ['Твоя апрельская ложь', 'established_ru'],
    'shigatsu wa kimi no uso': ['Твоя апрельская ложь', 'established_ru'],
    'a silent voice': ['Форма голоса', 'official_ru'],
    'koe no katachi': ['Форма голоса', 'official_ru'],
    'erased': ['Город, в котором меня нет', 'established_ru'],
    'boku dake ga inai machi': ['Город, в котором меня нет', 'established_ru'],
    'no game no life': ['Нет игры — нет жизни', 'established_ru'],
    'overlord': ['Повелитель', 'official_ru'],
    'mushoku tensei: jobless reincarnation': ['Реинкарнация безработного', 'official_ru'],
    'tensei shitara slime datta ken': ['О моём перерождении в слизь', 'official_ru'],
    'that time i got reincarnated as a slime': ['О моём перерождении в слизь', 'official_ru'],
    'tate no yuusha no nariagari': ['Восхождение Героя Щита', 'official_ru'],
    'the rising of the shield hero': ['Восхождение Героя Щита', 'official_ru'],
    "konosuba: god's blessing on this wonderful world!": ['Богиня благословляет этот прекрасный мир!', 'official_ru'],
    'fate/zero': ['Судьба/Начало', 'established_ru'],
    'fate/stay night': ['Судьба/Ночь схватки', 'established_ru'],
    'mahou shoujo madoka magica': ['Девочка-волшебница Мадока Магика', 'established_ru'],
    'puella magi madoka magica': ['Девочка-волшебница Мадока Магика', 'established_ru'],
    'the eminence in shadow': ['Восхождение в тени!', 'official_ru'],
    'kage no jitsuryokusha ni naritakute!': ['Восхождение в тени!', 'official_ru'],
    '86': ['86: Восемьдесят шесть', 'official_ru'],
    '86: eighty-six': ['86: Восемьдесят шесть', 'official_ru'],
    'summertime render': ['Летнее время', 'common_ru'],
    'summer time rendering': ['Летнее время', 'common_ru'],
    'odd taxi': ['Необычное такси', 'official_ru'],
    'ping pong the animation': ['Пинг-понг', 'established_ru'],
    'texhnolyze': ['Технолайз', 'established_ru'],
    'paranoia agent': ['Агент паранойи', 'established_ru'],
    'mousou dairinin': ['Агент паранойи', 'established_ru'],
    'kaiba': ['Кайба', 'established_ru'],
    'shinsekai yori': ['Из нового света', 'established_ru'],
    'from the new world': ['Из нового света', 'established_ru'],
    'land of the lustrous': ['Страна самоцветов', 'established_ru'],
    'houseki no kuni': ['Страна самоцветов', 'established_ru'],
    'march comes in like a lion': ['Мартовский лев', 'established_ru'],
    '3-gatsu no lion': ['Мартовский лев', 'established_ru'],
    'legend of the galactic heroes': ['Легенда о героях Галактики', 'established_ru'],
    'rascal does not dream of bunny girl senpai': ['Этот глупый свин не понимает мечту девочки-зайки', 'established_ru'],
    'seishun buta yarou wa bunny girl senpai no yume wo minai': ['Этот глупый свин не понимает мечту девочки-зайки', 'established_ru'],
    'ginga eiyuu densetsu': ['Легенда о героях Галактики', 'established_ru'],
  };

  const CHARACTER_NAME_MAP = {
    'mikasa ackerman': ['Микаса Аккерман', 'established_ru'],
    'levi': ['Леви Аккерман', 'established_ru'],
    'levi ackerman': ['Леви Аккерман', 'established_ru'],
    'eren yeager': ['Эрен Йегер', 'established_ru'],
    'eren jaeger': ['Эрен Йегер', 'established_ru'],
    'armin arlert': ['Армин Арлерт', 'established_ru'],
    'armin arlelt': ['Армин Арлерт', 'established_ru'],
    'erwin smith': ['Эрвин Смит', 'established_ru'],
    'hange zoe': ['Хандзи Зоэ', 'established_ru'],
    'hanji zoe': ['Хандзи Зоэ', 'established_ru'],
    'jean kirstein': ['Жан Кирштайн', 'established_ru'],
    'sasha blouse': ['Саша Браус', 'established_ru'],
    'sasha braus': ['Саша Браус', 'established_ru'],
    'historia reiss': ['Хистория Рейсс', 'established_ru'],
    'reiner braun': ['Райнер Браун', 'established_ru'],
    'annie leonhart': ['Энни Леонхарт', 'established_ru'],
    'zeke yeager': ['Зик Йегер', 'established_ru'],
    'connie springer': ['Конни Спрингер', 'established_ru'],
    'bertholdt hoover': ['Бертольд Гувер', 'established_ru'],
    'kenny ackerman': ['Кенни Аккерман', 'established_ru'],
    'marco bott': ['Марко Ботт', 'established_ru'],
    'ymir': ['Имир', 'established_ru'],
    'floch forster': ['Флок Форстер', 'established_ru'],
    'pieck finger': ['Пик Фингер', 'established_ru'],
    'gabi braun': ['Габи Браун', 'established_ru'],
    'falco grice': ['Фалько Грайс', 'established_ru'],
    'porco galliard': ['Порко Галлиард', 'established_ru'],
    'yelena': ['Елена', 'established_ru'],
    'grisha yeager': ['Гриша Йегер', 'established_ru'],
    'carla yeager': ['Карла Йегер', 'established_ru'],
    'hannes': ['Ханнес', 'established_ru'],
    'dot pixis': ['Дот Пиксис', 'established_ru'],
    'keith shadis': ['Кит Шадис', 'established_ru'],
    'petra ral': ['Петра Рал', 'established_ru'],
    'mike zacharias': ['Мике Захариас', 'established_ru'],
    'moblit berner': ['Моблит Бернер', 'established_ru'],
    'light yagami': ['Лайт Ягами', 'established_ru'],
    'l lawliet': ['L (Эл Лоулайт)', 'established_ru'],
    'ryuk': ['Рюк', 'established_ru'],
    'misa amane': ['Миса Аманэ', 'established_ru'],
    'satoru gojo': ['Сатору Годзё', 'official_ru'],
    'yuji itadori': ['Юдзи Итадори', 'official_ru'],
    'megumi fushiguro': ['Мэгуми Фусигуро', 'official_ru'],
    'nobara kugisaki': ['Нобара Кугисаки', 'official_ru'],
    'ryomen sukuna': ['Рёмэн Сукуна', 'official_ru'],
    'rintarou okabe': ['Ринтаро Окабэ', 'established_ru'],
    'kurisu makise': ['Курису Макисэ', 'established_ru'],
    'mayuri shiina': ['Маюри Сиина', 'established_ru'],
    'spike spiegel': ['Спайк Шпигель', 'established_ru'],
    'faye valentine': ['Фэй Валентайн', 'established_ru'],
    'jet black': ['Джет Блэк', 'established_ru'],
    'shinji ikari': ['Синдзи Икари', 'established_ru'],
    'rei ayanami': ['Рэй Аянами', 'established_ru'],
    'asuka langley soryu': ['Аска Лэнгли Сорью', 'established_ru'],
    'misato katsuragi': ['Мисато Кацураги', 'established_ru'],
    'kaworu nagisa': ['Каору Нагиса', 'established_ru'],
    'frieren': ['Фрирен', 'official_ru'],
    'fern': ['Ферн', 'official_ru'],
    'stark': ['Штарк', 'official_ru'],
    'himmel': ['Химмель', 'official_ru'],
    'ginko': ['Гинко', 'established_ru'],
    'kenzo tenma': ['Кэндзо Тэнма', 'established_ru'],
    'johan liebert': ['Йохан Либерт', 'established_ru'],
    'nina fortner': ['Нина Фортнер', 'established_ru'],
    'lain iwakura': ['Лэйн Ивакура', 'established_ru'],
    'thorfinn': ['Торфинн', 'official_ru'],
    'askeladd': ['Аскеладд', 'official_ru'],
    'lelouch lamperouge': ['Лелуш Ламперуж', 'established_ru'],
    'c.c.': ['C.C. (Си-Цу)', 'established_ru'],
    'edward elric': ['Эдвард Элрик', 'established_ru'],
    'alphonse elric': ['Альфонс Элрик', 'established_ru'],
    'roy mustang': ['Рой Мустанг', 'established_ru'],
    'guts': ['Гатс', 'established_ru'],
    'griffith': ['Гриффит', 'established_ru'],
    'casca': ['Каска', 'established_ru'],
    'denji': ['Дэндзи', 'official_ru'],
    'makima': ['Макима', 'official_ru'],
    'power': ['Пауэр', 'official_ru'],
    'aki hayakawa': ['Аки Хаякава', 'official_ru'],
    'tanjiro kamado': ['Тандзиро Камадо', 'official_ru'],
    'nezuko kamado': ['Нэдзуко Камадо', 'official_ru'],
    'naruto uzumaki': ['Наруто Удзумаки', 'established_ru'],
    'sasuke uchiha': ['Саскэ Утиха', 'established_ru'],
    'kakashi hatake': ['Какаси Хатакэ', 'established_ru'],
    'monkey d. luffy': ['Монки Д. Луффи', 'established_ru'],
    'roronoa zoro': ['Ророноа Зоро', 'established_ru'],
    'ichigo kurosaki': ['Итиго Куросаки', 'established_ru'],
    'ken kaneki': ['Кэн Канэки', 'established_ru'],
    'kaneki ken': ['Кэн Канэки', 'established_ru'],
    'violet evergarden': ['Вайолет Эвергарден', 'official_ru'],
    'maomao': ['Маомао', 'official_ru'],
    'sung jin-woo': ['Сон Джин-Ву', 'official_ru'],
    'shinya kogami': ['Синъя Когами', 'established_ru'],
    'akane tsunemori': ['Аканэ Цунэмори', 'established_ru'],
    'shogo makishima': ['Сёго Макисима', 'established_ru'],
    're-l mayer': ['Рил Мейер', 'established_ru'],
    'vincent law': ['Винсент Лоу', 'established_ru'],
    'killua zoldyck': ['Киллуа Золдик', 'established_ru'],
    'gon freecss': ['Гон Фрикс', 'established_ru'],
    'hisoka morow': ['Хисока Мороу', 'established_ru'],
    'jotaro kujo': ['Дзётаро Кудзё', 'established_ru'],
    'dio brando': ['Дио Брандо', 'established_ru'],
    'jonathan joestar': ['Джонатан Джостар', 'established_ru'],
    'joseph joestar': ['Джозеф Джостар', 'established_ru'],
    'loid forger': ['Лойд Форджер', 'official_ru'],
    'yor forger': ['Йор Форджер', 'official_ru'],
    'anya forger': ['Аня Форджер', 'official_ru'],
    'osamu dazai': ['Осаму Дадзай', 'official_ru'],
    'chuuya nakahara': ['Тюя Накахара', 'official_ru'],
    'gintoki sakata': ['Гинтоки Саката', 'established_ru'],
    'shigeo kageyama': ['Сигэо Кагэяма', 'official_ru'],
    'reigen arataka': ['Аратака Рэйгэн', 'official_ru'],
    'saitama': ['Сайтама', 'established_ru'],
    'genos': ['Генос', 'established_ru'],
    'izuku midoriya': ['Идзуку Мидория', 'official_ru'],
    'katsuki bakugo': ['Кацуки Бакуго', 'official_ru'],
    'shoto todoroki': ['Сёто Тодороки', 'official_ru'],
  };

  // Обратный индекс для поиска на русском языке
  const RU_TO_EN_SEARCH = {};
  Object.entries(ANIME_TITLE_MAP).forEach(([en, [ru]]) => {
    const key = ru.toLowerCase();
    if (!RU_TO_EN_SEARCH[key]) RU_TO_EN_SEARCH[key] = en;
  });
  Object.entries(CHARACTER_NAME_MAP).forEach(([en, [ru]]) => {
    const key = ru.toLowerCase();
    if (!RU_TO_EN_SEARCH[key]) RU_TO_EN_SEARCH[key] = en;
  });

  // -------------------------------------------------------------------------
  // 2. Автоматическое распознавание суффиксов сезонов/частей/фильмов/OVA
  // -------------------------------------------------------------------------
  const SUFFIX_PATTERNS = [
    [/\s*[:\-]?\s*the\s+final\s+season$/i, () => ': Финальный сезон'],
    [/\s*[:\-]?\s*final\s+season$/i, () => ': Финальный сезон'],
    [/\s*[:\-]?\s*season\s*(\d+)$/i, (m) => ` (${m[1]} сезон)`],
    [/\s*[:\-]?\s*(\d+)(?:nd|rd|th)\s+season$/i, (m) => ` (${m[1]} сезон)`],
    [/\s*[:\-]?\s*part\s*(\d+)$/i, (m) => ` (Часть ${m[1]})`],
    [/\s*[:\-]?\s*cour\s*(\d+)$/i, (m) => ` (Часть ${m[1]})`],
    [/\s*[:\-]?\s*the\s+movie$/i, () => ': Фильм'],
    [/\s*[:\-]?\s*movie\s*(\d+)?$/i, (m) => (m[1] ? ` (Фильм ${m[1]})` : ' (Фильм)')],
    [/\s*[:\-]?\s*ova$/i, () => ' (OVA)'],
    [/\s*[:\-]?\s*specials?$/i, () => ' (Спешл)'],
    [/\s*[:\-]?\s*recap$/i, () => ' (Рекап)'],
    [/\s*[:\-]?\s*prologue$/i, () => ': Пролог'],
    [/\s*\(tv\)$/i, () => ' (TV)'],
    [/\s*\((\d{4})\)$/, (m) => ` (${m[1]})`],
  ];

  function normalizeKey(text) {
    return String(text || '')
      .trim()
      .toLowerCase()
      .replace(/×/g, 'x')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ');
  }

  function matchAnimeWithSuffixes(rawTitle) {
    const clean = String(rawTitle || '').trim();
    if (!clean) return null;
    const norm = normalizeKey(clean);
    if (ANIME_TITLE_MAP[norm]) return ANIME_TITLE_MAP[norm];

    let working = clean;
    const suffixParts = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < SUFFIX_PATTERNS.length; i += 1) {
        const [pat, replFn] = SUFFIX_PATTERNS[i];
        const m = working.match(pat);
        if (m) {
          suffixParts.unshift(replFn(m));
          working = working.slice(0, m.index).replace(/[\s:\-]+$/, '');
          changed = true;
          break;
        }
      }
    }

    const baseNorm = normalizeKey(working);
    if (ANIME_TITLE_MAP[baseNorm]) {
      const [baseRu, tier] = ANIME_TITLE_MAP[baseNorm];
      return [`${baseRu}${suffixParts.join('')}`, tier];
    }

    if (working.includes(':')) {
      const idx = working.indexOf(':');
      const head = working.slice(0, idx);
      const tail = working.slice(idx + 1).trim();
      const headNorm = normalizeKey(head);
      if (ANIME_TITLE_MAP[headNorm]) {
        const [baseRu, tier] = ANIME_TITLE_MAP[headNorm];
        const tailRu = transliterateToRussian(tail);
        return [`${baseRu}: ${tailRu}${suffixParts.join('')}`, tier];
      }
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // 3. Двухрежимный фонетический транслитератор (Японский Поливанов vs Европейский)
  // -------------------------------------------------------------------------
  const JP_MORA_RE = /^(?:[aiueo]|(?:k|g|s|z|t|d|n|h|b|p|m|y|r|w|f|j|sh|ch|ts|dz|ky|gy|ny|hy|my|ry|by|py)[aiueo]|n|kk|tt|ss|pp|gg|dd|bb|mm|rr|zz)+$/i;
  const NON_JP_MARKERS_RE = /[lvqx]|th|ph|ck|gh|wh|qu|oo|ee|ea|tion|sion|ing$|er$|ly$|ed$|ist$|ism$/i;

  const POLIVANOV_RULES = [
    ['shch', 'щ'],
    ['chi', 'ти'], ['cha', 'тя'], ['chu', 'тю'], ['cho', 'тё'],
    ['shi', 'си'], ['sha', 'ся'], ['shu', 'сю'], ['sho', 'сё'],
    ['tsu', 'цу'], ['dzu', 'дзу'], ['za', 'дза'], ['zu', 'дзу'], ['ze', 'дзэ'], ['zo', 'дзо'],
    ['ji', 'дзи'], ['ja', 'дзя'], ['ju', 'дзю'], ['jo', 'дзё'],
    ['kya', 'кя'], ['kyu', 'кю'], ['kyo', 'кё'],
    ['gya', 'гя'], ['gyu', 'гю'], ['gyo', 'гё'],
    ['nya', 'ня'], ['nyu', 'ню'], ['nyo', 'нё'],
    ['hya', 'хя'], ['hyu', 'хю'], ['hyo', 'хё'],
    ['mya', 'мя'], ['myu', 'мю'], ['myo', 'мё'],
    ['rya', 'ря'], ['ryu', 'рю'], ['ryo', 'рё'],
    ['bya', 'бя'], ['byu', 'бю'], ['byo', 'бё'],
    ['pya', 'пя'], ['pyu', 'пю'], ['pyo', 'пё'],
    ['nb', 'мб'], ['np', 'мп'], ['nm', 'мм'],
    ['ye', 'е'], ['ya', 'я'], ['yu', 'ю'], ['yo', 'ё'],
    ['ei', 'эй'], ['ai', 'ай'], ['oi', 'ой'], ['ui', 'уй'], ['ou', 'о'], ['uu', 'у'],
    ['ch', 'т'], ['sh', 'с'],
    ['a', 'а'], ['b', 'б'], ['c', 'к'], ['d', 'д'], ['e', 'э'], ['f', 'ф'],
    ['g', 'г'], ['h', 'х'], ['i', 'и'], ['j', 'дз'], ['k', 'к'], ['l', 'л'],
    ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['q', 'к'], ['r', 'р'],
    ['s', 'с'], ['t', 'т'], ['u', 'у'], ['v', 'в'], ['w', 'в'], ['x', 'кс'],
    ['y', 'й'], ['z', 'з'],
  ];

  const EUROPEAN_RULES = [
    ['shch', 'щ'], ['tsch', 'ч'], ['tion', 'шн'], ['sion', 'жн'], ['ture', 'чер'],
    ['igh', 'ай'], ['ough', 'о'], ['eigh', 'эй'],
    ['sch', 'ш'], ['tch', 'ч'], ['dge', 'дж'],
    ['ch', 'ч'], ['sh', 'ш'], ['zh', 'ж'], ['th', 'т'], ['ph', 'ф'], ['ck', 'к'],
    ['qu', 'кв'], ['wh', 'в'], ['kh', 'х'], ['gh', 'г'],
    ['oo', 'у'], ['ee', 'и'], ['ea', 'и'], ['ai', 'эй'], ['ay', 'эй'], ['ey', 'эй'],
    ['oy', 'ой'], ['oi', 'ой'], ['au', 'о'], ['aw', 'о'], ['ow', 'оу'], ['ou', 'ау'],
    ['ew', 'ью'], ['ue', 'ю'], ['ie', 'и'],
    ['ya', 'я'], ['yu', 'ю'], ['yo', 'ё'], ['ye', 'е'],
    ['ce', 'се'], ['ci', 'си'], ['cy', 'си'],
    ['ja', 'джа'], ['je', 'дже'], ['ji', 'джи'], ['jo', 'джо'], ['ju', 'джу'],
    ['a', 'а'], ['b', 'б'], ['c', 'к'], ['d', 'д'], ['e', 'е'], ['f', 'ф'],
    ['g', 'г'], ['h', 'х'], ['i', 'и'], ['j', 'дж'], ['k', 'к'], ['l', 'л'],
    ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['q', 'к'], ['r', 'р'],
    ['s', 'с'], ['t', 'т'], ['u', 'у'], ['v', 'в'], ['w', 'в'], ['x', 'кс'],
    ['y', 'и'], ['z', 'з'],
  ];

  const PRESERVE_TOKENS = new Set([
    'ova', 'ona', 'tv', 'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix', 'x', 'dx', 'hd', 'gt', 'ex', 'z', 's', 'l',
  ]);

  const JP_PARTICLES = new Set([
    'no', 'wa', 'ga', 'ni', 'de', 'wo', 'ka', 'yo', 'na', 'kara', 'made', 'kimi', 'boku', 'ore', 'kono', 'sono',
  ]);

  const EN_COMMON_WORDS = new Set([
    'the', 'to', 'in', 'on', 'of', 'a', 'an', 'and', 'or', 'for', 'be', 'me', 'he', 'we', 'go', 'so', 'do',
    'man', 'men', 'one', 'two', 'blue', 'red', 'new', 'day', 'way', 'age', 'end', 'god', 'dog', 'cat', 'boy',
    'sun', 'run', 'gun', 'fun', 'son', 'hero', 'zero', 'code', 'note', 'gate', 'fate', 'time', 'life', 'line',
    'name', 'game', 'home', 'bone', 'stone', 'shadow', 'shield', 'sword', 'black', 'white', 'death', 'demon',
    'ghost', 'angel', 'dragon', 'hunter', 'slayer', 'clover', 'family', 'spy', 'sky', 'my', 'by', 'try', 'cry', 'fly',
  ]);

  function isNativePureKatakana(native) {
    if (!native) return false;
    const letters = String(native).replace(/[\s・\-=＝0-9A-Za-z.,!?()]+/g, '');
    if (!letters) return false;
    return /^[\u30A0-\u30FFー]+$/.test(letters);
  }

  function isNativeHasKanjiOrHiragana(native) {
    if (!native) return false;
    return /[\u3040-\u309F\u4E00-\u9FFF]/.test(String(native));
  }

  function isJapaneseWord(word, nativeHint = '') {
    const low = word.toLowerCase().replace(/'/g, '');
    if (!low) return false;
    if (NON_JP_MARKERS_RE.test(low)) return false;
    if (isNativePureKatakana(nativeHint)) return false;
    if (!'aiueon'.includes(low[low.length - 1])) return false;
    if (JP_MORA_RE.test(low)) {
      if (isNativeHasKanjiOrHiragana(nativeHint)) return true;
      if (JP_PARTICLES.has(low)) return true;
      if (EN_COMMON_WORDS.has(low)) return false;
      return true;
    }
    return false;
  }

  function applyRules(lower, rules) {
    let out = '';
    let i = 0;
    while (i < lower.length) {
      let matched = false;
      for (let r = 0; r < rules.length; r += 1) {
        const [src, dst] = rules[r];
        if (lower.startsWith(src, i)) {
          out += dst;
          i += src.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        out += lower[i];
        i += 1;
      }
    }
    return out;
  }

  function transliterateEuropeanWord(word) {
    const low = word.toLowerCase().replace(/'/g, '');
    if (!low) return word;
    let trailingSuffix = '';
    let core = low;

    if (core.length >= 4 && core.endsWith('ce')) {
      core = core.slice(0, -2);
      trailingSuffix = 'с';
    } else if (core.length >= 4 && core.endsWith('ge') && !'aeiouy'.includes(core[core.length - 3])) {
      core = core.slice(0, -2);
      trailingSuffix = 'дж';
    } else if (core.length >= 4 && core.endsWith('ia')) {
      core = core.slice(0, -2);
      trailingSuffix = 'ия';
    } else {
      const silentE =
        core.length >= 4 &&
        core.endsWith('e') &&
        !'aeiouy'.includes(core[core.length - 2]) &&
        /[aeiouy]/.test(core.slice(0, -1)) &&
        !/(?:le|re|ue|oe|ee|ie)$/.test(core);
      if (silentE) core = core.slice(0, -1);
    }

    if (core.startsWith('kn') && core.length > 2) core = 'n' + core.slice(2);
    else if (core.startsWith('wr') && core.length > 2) core = 'r' + core.slice(2);

    let res = applyRules(core, EUROPEAN_RULES) + trailingSuffix;
    if (low.startsWith('e') && res.startsWith('е')) {
      res = 'э' + res.slice(1);
    }
    return res;
  }

  function transliterateWord(word, nativeHint = '') {
    if (!word) return word;
    if (/[А-Яа-яЁё]/.test(word)) return word;
    const low = word.toLowerCase();
    if (PRESERVE_TOKENS.has(low)) return word;
    const isCap = word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase();

    if (low === 'wo' && isJapaneseWord(word, nativeHint)) {
      return isCap ? 'О' : 'о';
    }
    const res = isJapaneseWord(word, nativeHint)
      ? applyRules(low.replace(/'/g, ''), POLIVANOV_RULES)
      : transliterateEuropeanWord(word);

    if (isCap && res.length > 0) return res[0].toUpperCase() + res.slice(1);
    return res;
  }

  function transliterateToRussian(text, nativeHint = '') {
    if (!text) return '';
    return String(text)
      .trim()
      .split(/(\s+|[-:/().,!?&;]+)/)
      .map((tok) => (/^[A-Za-z']+$/.test(tok) ? transliterateWord(tok, nativeHint) : tok))
      .join('');
  }

  // -------------------------------------------------------------------------
  // 4. Русское резюме по метаданным (чтобы на карточках НЕ было английского текста)
  // -------------------------------------------------------------------------
  function buildRussianMetadataSummary(media) {
    const fmtMap = {
      TV: 'TV-сериал',
      TV_SHORT: 'Короткий сериал',
      MOVIE: 'Полнометражный фильм',
      OVA: 'OVA',
      ONA: 'ONA',
      SPECIAL: 'Спешл',
      MUSIC: 'Музыкальное видео',
    };
    const parts = [];
    const fmt = fmtMap[media && media.format] || 'Аниме';
    const year = media && (media.seasonYear || media.year);
    parts.push(year ? `${fmt} (${year} г.)` : fmt);
    if (media && media.episodes) parts.push(`${media.episodes} эп.`);
    const genres = (media && media.genres) || [];
    if (genres.length) {
      const gRu = genres
        .slice(0, 3)
        .map((g) => (window.AnimeSoulCatalogRu ? window.AnimeSoulCatalogRu.translateGenre(g) : g));
      parts.push(`Жанры: ${gRu.join(', ')}`);
    }
    return `${parts.join(' · ')}. Русский синопсис загружается из базы Shikimori или переводится ИИ.`;
  }

  // -------------------------------------------------------------------------
  // 5. Основные методы локализации аниме, персонажей и поиска
  // -------------------------------------------------------------------------
  function localizeAnime(animeObj) {
    if (!animeObj) {
      return { titleRu: 'Без названия', titleOriginal: '', titleRomaji: '', titleNative: '', summaryRu: '', method: 'translit' };
    }
    const id = animeObj.id || animeObj.anilistId || '';
    const titleEn = (animeObj.title && animeObj.title.english) || animeObj.titleEn || '';
    const titleRomaji = (animeObj.title && animeObj.title.romaji) || animeObj.titleRomaji || animeObj.romaji || '';
    const titleNative = (animeObj.title && animeObj.title.native) || animeObj.titleNative || '';
    const original = titleEn || titleRomaji || titleNative || '';

    const cacheKey = `anime:${id || normalizeKey(original)}`;
    const cached = cache.get(cacheKey);

    // 1. Проверяем кураторскую базу (catalog-ru.js)
    const curated = id && window.AnimeSoulCatalogRu && window.AnimeSoulCatalogRu.CURATED_BY_ID
      ? window.AnimeSoulCatalogRu.CURATED_BY_ID.get(Number(id))
      : null;
    if (curated) {
      return {
        titleRu: curated.titleRu,
        titleOriginal: original,
        titleRomaji,
        titleNative,
        summaryRu: curated.summaryRu,
        method: 'established_ru',
      };
    }

    // 2. Устоявшиеся / официальные / распространённые названия + авто-суффиксы сезонов
    for (const cand of [titleEn, titleRomaji]) {
      if (cand) {
        const hit = matchAnimeWithSuffixes(cand);
        if (hit) {
          return {
            titleRu: hit[0],
            titleOriginal: original,
            titleRomaji,
            titleNative,
            summaryRu: (cached && cached.summary_ru) || buildRussianMetadataSummary(animeObj),
            method: hit[1],
          };
        }
      }
    }

    // 3. Кэш верифицированных/ИИ переводов
    if (cached && cached.name_ru) {
      return {
        titleRu: cached.name_ru,
        titleOriginal: original,
        titleRomaji,
        titleNative,
        summaryRu: cached.summary_ru || buildRussianMetadataSummary(animeObj),
        method: cached.method || 'ai_verified',
      };
    }

    // 4. Корректная двухрежимная транслитерация
    const sourceForTranslit =
      titleRomaji && isNativeHasKanjiOrHiragana(titleNative) ? titleRomaji : titleEn || titleRomaji || original;
    const translit = transliterateToRussian(sourceForTranslit, titleNative);
    return {
      titleRu: translit || original,
      titleOriginal: original,
      titleRomaji,
      titleNative,
      summaryRu: buildRussianMetadataSummary(animeObj),
      method: 'translit',
    };
  }

  function localizeCharacter(charObj) {
    if (!charObj) return { nameRu: 'Персонаж', nameOriginal: '', nameNative: '', method: 'translit' };
    if (charObj.nameRu && /[А-Яа-яЁё]/.test(charObj.nameRu)) {
      return {
        nameRu: charObj.nameRu,
        nameOriginal: charObj.nameEn || charObj.nameFull || '',
        nameNative: charObj.nameNative || '',
        method: charObj.localizationMethod || 'established_ru',
      };
    }

    const id = charObj.id || charObj.anilistId || '';
    const full =
      (charObj.name && charObj.name.full) ||
      charObj.nameFull ||
      charObj.nameEn ||
      (typeof charObj === 'string' ? charObj : '');
    const native = (charObj.name && charObj.name.native) || charObj.nameNative || '';
    const norm = normalizeKey(full);

    if (CHARACTER_NAME_MAP[norm]) {
      return {
        nameRu: CHARACTER_NAME_MAP[norm][0],
        nameOriginal: full,
        nameNative: native,
        method: CHARACTER_NAME_MAP[norm][1],
      };
    }

    const cacheKey = `character:${id || norm}`;
    const byNameKey = `charname:${norm}`;
    if (cache.has(cacheKey)) {
      const cached = cache.get(cacheKey);
      return { nameRu: cached.name_ru, nameOriginal: full, nameNative: native, method: cached.method || 'ai_verified' };
    }
    if (cache.has(byNameKey)) {
      const cached = cache.get(byNameKey);
      return { nameRu: cached.name_ru, nameOriginal: full, nameNative: native, method: cached.method || 'official_ru' };
    }

    const translit = transliterateToRussian(full, native);
    return { nameRu: translit || full, nameOriginal: full, nameNative: native, method: 'translit' };
  }

  const CYR_TO_LATIN_MAP = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };

  function cyrillicToLatin(text) {
    if (!text) return '';
    return String(text)
      .toLowerCase()
      .replace(/дзё/g, 'jo')
      .replace(/дзи/g, 'ji')
      .replace(/дзю/g, 'ju')
      .replace(/дзя/g, 'ja')
      .replace(/си/g, 'shi')
      .replace(/ти/g, 'chi')
      .replace(/цу/g, 'tsu')
      .split('')
      .map((ch) => (CYR_TO_LATIN_MAP[ch] !== undefined ? CYR_TO_LATIN_MAP[ch] : ch))
      .join('');
  }

  function toAniListSearchQuery(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return '';
    if (!/[А-Яа-яЁё]/.test(q)) return q;

    const low = q.toLowerCase();
    if (window.AnimeSoulCatalogRu && window.AnimeSoulCatalogRu.resolveSearchQueryForAniList) {
      const mapped = window.AnimeSoulCatalogRu.resolveSearchQueryForAniList(q);
      if (mapped && !/[А-Яа-яЁё]/.test(mapped)) return mapped;
    }
    if (RU_TO_EN_SEARCH[low]) return RU_TO_EN_SEARCH[low];
    for (const [ruKey, enVal] of Object.entries(RU_TO_EN_SEARCH)) {
      if (ruKey.includes(low) || low.includes(ruKey)) {
        return enVal;
      }
    }
    return cyrillicToLatin(q);
  }

  async function hydrateFromBackend(items = []) {
    if (!items.length || !window.AnimeSoulBackend) return false;
    const health = window.AnimeSoulBackend.getHealthSnapshot();
    if (!health || !health.connected) return false;

    const uncached = items.filter((item) => {
      const key = `${item.entity_type}:${item.id}`;
      const existing = cache.get(key);
      if (!item.id || !item.name) return false;
      if (!existing) return true;
      if (item.description && !existing.summary_ru) return true;
      return false;
    });
    if (!uncached.length) return false;

    const localized = await window.AnimeSoulBackend.localizeBatch(uncached.slice(0, 30));
    if (!localized || !localized.length) return false;

    let updated = false;
    localized.forEach((row) => {
      if (row.id && row.name_ru) {
        const key = `${row.entity_type}:${row.id}`;
        const prev = cache.get(key) || {};
        cache.set(key, {
          name_ru: row.name_ru,
          summary_ru: row.summary_ru || prev.summary_ru || null,
          method: row.method || 'translit',
        });
        updated = true;
      }
    });
    if (updated) persistCache();
    return updated;
  }


  // -------------------------------------------------------------------------
  // 6. Прямая интеграция с русской базой Shikimori (25 000+ аниме и 100 000+ персонажей)
  //    Связь по MyAnimeList ID (idMal) из AniList GraphQL — 1 запрос на всю страницу!
  // -------------------------------------------------------------------------
  const SHIKIMORI_API = 'https://shikimori.one/api';
  const fetchedShikimoriMalIds = new Set();
  const fetchedShikimoriRoles = new Set();

  function cleanShikimoriText(raw) {
    if (!raw) return '';
    return String(raw)
      .replace(/\[character=[^\]]*\]([^\[]*)\[\/character\]/gi, '$1')
      .replace(/\[anime=[^\]]*\]([^\[]*)\[\/anime\]/gi, '$1')
      .replace(/\[manga=[^\]]*\]([^\[]*)\[\/manga\]/gi, '$1')
      .replace(/\[person=[^\]]*\]([^\[]*)\[\/person\]/gi, '$1')
      .replace(/\[url=[^\]]*\]([^\[]*)\[\/url\]/gi, '$1')
      .replace(/\[\/?[a-z0-9_]+(?:=[^\]]*)?\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Пакетная загрузка реальных русских названий из Shikimori для всех аниме на странице (по idMal).
   */
  async function hydrateAnimeFromShikimori(animeList = []) {
    const malToAnilist = new Map();
    const idsToFetch = [];

    animeList.forEach((a) => {
      const malId = Number(a.malId || a.idMal);
      const aniId = a.anilistId || a.id;
      if (!malId || !aniId) return;
      const cacheKey = `anime:${aniId}`;
      const existing = cache.get(cacheKey);
      if (existing && existing.method === 'shikimori_ru') return;
      if (fetchedShikimoriMalIds.has(malId)) return;
      malToAnilist.set(malId, aniId);
      idsToFetch.push(malId);
    });

    if (!idsToFetch.length) return false;
    idsToFetch.forEach((id) => fetchedShikimoriMalIds.add(id));

    try {
      const url = `${SHIKIMORI_API}/animes?ids=${idsToFetch.slice(0, 50).join(',')}&limit=50`;
      const resp = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!resp.ok) return false;
      const rows = await resp.json();
      if (!Array.isArray(rows) || !rows.length) return false;

      let updated = false;
      rows.forEach((row) => {
        const malId = Number(row.id);
        const aniId = malToAnilist.get(malId);
        const ruTitle = (row.russian || '').trim();
        if (aniId && ruTitle && /[А-Яа-яЁё]/.test(ruTitle)) {
          const key = `anime:${aniId}`;
          const prev = cache.get(key) || {};
          cache.set(key, {
            name_ru: ruTitle,
            summary_ru: prev.summary_ru || null,
            method: 'shikimori_ru',
          });
          updated = true;
        }
      });
      if (updated) persistCache();
      return updated;
    } catch (_) {
      return false;
    }
  }

  /**
   * Загрузка реального русского названия и русского синопсиса для страницы отдельного аниме.
   */
  async function hydrateAnimeDetailFromShikimori(anilistId, malId) {
    const mid = Number(malId);
    if (!anilistId || !mid) return false;
    const key = `anime:${anilistId}`;
    const prev = cache.get(key);
    if (prev && prev.method === 'shikimori_ru' && prev.summary_ru) return false;

    try {
      const resp = await fetch(`${SHIKIMORI_API}/animes/${mid}`, { headers: { Accept: 'application/json' } });
      if (!resp.ok) return false;
      const data = await resp.json();
      const ruTitle = (data.russian || '').trim();
      const ruDesc = cleanShikimoriText(data.description || '');
      if (!ruTitle && !ruDesc) return false;

      cache.set(key, {
        name_ru: (ruTitle && /[А-Яа-яЁё]/.test(ruTitle)) ? ruTitle : (prev && prev.name_ru) || '',
        summary_ru: (ruDesc && /[А-Яа-яЁё]/.test(ruDesc)) ? ruDesc : (prev && prev.summary_ru) || null,
        method: 'shikimori_ru',
      });
      persistCache();
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * Загрузка реальных русских имён ВСЕХ персонажей аниме из Shikimori (/animes/{malId}/roles).
   */
  async function hydrateAnimeRolesFromShikimori(malId) {
    const mid = Number(malId);
    if (!mid || fetchedShikimoriRoles.has(mid)) return false;
    fetchedShikimoriRoles.add(mid);

    try {
      const resp = await fetch(`${SHIKIMORI_API}/animes/${mid}/roles`, { headers: { Accept: 'application/json' } });
      if (!resp.ok) return false;
      const roles = await resp.json();
      if (!Array.isArray(roles) || !roles.length) return false;

      let updated = false;
      roles.forEach((r) => {
        const ch = r && r.character;
        if (!ch || !ch.name || !ch.russian) return;
        const ru = String(ch.russian).trim();
        if (!/[А-Яа-яЁё]/.test(ru)) return;
        const normEn = normalizeKey(ch.name);
        cache.set(`charname:${normEn}`, { name_ru: ru, method: 'shikimori_ru' });
        // Также индексируем обратный порядок слов (Фамилия Имя <-> Имя Фамилия)
        const parts = normEn.split(' ');
        if (parts.length === 2) {
          cache.set(`charname:${parts[1]} ${parts[0]}`, { name_ru: ru, method: 'shikimori_ru' });
        }
        updated = true;
      });
      if (updated) persistCache();
      return updated;
    } catch (_) {
      return false;
    }
  }

  /**
   * Поиск оригинального названия через Shikimori для любого русского поискового запроса.
   */
  async function resolveSearchViaShikimori(rawQuery, type = 'anime') {
    const q = String(rawQuery || '').trim();
    if (!q || !/[А-Яа-яЁё]/.test(q)) return toAniListSearchQuery(q);

    // Если запрос есть в локальном обратном словаре — мгновенно
    const low = q.toLowerCase();
    if (RU_TO_EN_SEARCH[low]) return RU_TO_EN_SEARCH[low];

    try {
      const endpoint =
        type === 'character'
          ? `${SHIKIMORI_API}/characters/search?search=${encodeURIComponent(q)}`
          : `${SHIKIMORI_API}/animes?search=${encodeURIComponent(q)}&limit=1`;
      const resp = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (resp.ok) {
        const rows = await resp.json();
        if (Array.isArray(rows) && rows.length && rows[0].name) {
          return rows[0].name;
        }
      }
    } catch (_) {
      // Фоллбэк на локальную транслитерацию запроса
    }
    return toAniListSearchQuery(q);
  }

  return {
    ANIME_TITLE_MAP,
    CHARACTER_NAME_MAP,
    transliterateToRussian,
    cyrillicToLatin,
    buildRussianMetadataSummary,
    localizeAnime,
    localizeCharacter,
    toAniListSearchQuery,
    hydrateFromBackend,
    hydrateAnimeFromShikimori,
    hydrateAnimeDetailFromShikimori,
    hydrateAnimeRolesFromShikimori,
    resolveSearchViaShikimori,
  };
})();

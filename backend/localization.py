"""
AnimeSoul 3.0 — Универсальная система русификации всего каталога (Backend + БД-кэш + ИИ).

Строгий приоритет локализации:
  1. Устоявшееся русское название (established_ru).
  2. Официальное русское название (official_ru).
  3. Распространённый русский вариант (common_ru).
  4. Кэш в базе данных (localization_cache, включая ai_verified).
  5. Двухрежимная фонетическая транслитерация (translit):
     - Система Поливанова для японских имён/названий (определяется по кандзи/хирагане и фонотактике).
     - Практическая русская транскрипция для английских/европейских слов и имён (определяется по катакане и латинским кластерам).
  Правила:
  - Никогда не переводить имена персонажей дословно.
  - Никогда не выдумывать несуществующие официальные названия.
  - Автоматически распознавать и переводить структурные суффиксы сезонов/частей/фильмов/OVA.
"""

import json
import re
from typing import Any, Dict, List, Optional, Tuple

from .ai_providers import AIConfigError, get_ai_provider
from .database import LocalizationCacheRecord, SessionLocal, utcnow

# ---------------------------------------------------------------------------
# 1. Базовые проверенные соответствия (устоявшиеся / официальные / распространённые)
#    Формат: normalized_key -> (name_ru, tier)
#    Базовые франшизы автоматически покрывают все сезоны, части, OVA, фильмы и спешлы!
# ---------------------------------------------------------------------------

ANIME_TITLE_MAP: Dict[str, Tuple[str, str]] = {
    "shingeki no kyojin": ("Атака титанов", "established_ru"),
    "attack on titan": ("Атака титанов", "established_ru"),
    "psycho-pass": ("Психопаспорт", "established_ru"),
    "sousou no frieren": ("Провожающая в последний путь Фрирен", "official_ru"),
    "frieren: beyond journey's end": ("Провожающая в последний путь Фрирен", "official_ru"),
    "mushishi": ("Мастер муси", "established_ru"),
    "monster": ("Монстр", "established_ru"),
    "serial experiments lain": ("Эксперименты Лэйн", "established_ru"),
    "steins;gate": ("Врата Штейна", "established_ru"),
    "steins;gate 0": ("Врата Штейна 0", "established_ru"),
    "vinland saga": ("Сага о Винланде", "official_ru"),
    "ergo proxy": ("Эрго Прокси", "established_ru"),
    "haibane renmei": ("Альянс Серокрылых", "established_ru"),
    "mononoke": ("Мононокэ", "established_ru"),
    "death note": ("Тетрадь смерти", "established_ru"),
    "fullmetal alchemist: brotherhood": ("Стальной алхимик: Братство", "established_ru"),
    "fullmetal alchemist": ("Стальной алхимик", "established_ru"),
    "hagane no renkinjutsushi": ("Стальной алхимик", "established_ru"),
    "neon genesis evangelion": ("Евангелион", "established_ru"),
    "shin seiki evangelion": ("Евангелион", "established_ru"),
    "code geass: hangyaku no lelouch": ("Код Гиас: Восставший Лелуш", "established_ru"),
    "code geass: lelouch of the rebellion": ("Код Гиас: Восставший Лелуш", "established_ru"),
    "jujutsu kaisen": ("Магическая битва", "official_ru"),
    "chainsaw man": ("Человек-бензопила", "official_ru"),
    "kimetsu no yaiba": ("Клинок, рассекающий демонов", "official_ru"),
    "demon slayer: kimetsu no yaiba": ("Клинок, рассекающий демонов", "official_ru"),
    "demon slayer": ("Клинок, рассекающий демонов", "official_ru"),
    "cowboy bebop": ("Ковбой Бибоп", "established_ru"),
    "hunter x hunter": ("Охотник х Охотник", "established_ru"),
    "berserk": ("Берсерк", "established_ru"),
    "kenpuu denki berserk": ("Берсерк", "established_ru"),
    "naruto": ("Наруто", "established_ru"),
    "naruto: shippuuden": ("Наруто: Ураганные хроники", "established_ru"),
    "naruto shippuden": ("Наруто: Ураганные хроники", "established_ru"),
    "one piece": ("Ван-Пис", "established_ru"),
    "bleach": ("Блич", "established_ru"),
    "solo leveling": ("Поднятие уровня в одиночку", "official_ru"),
    "ore dake level up na ken": ("Поднятие уровня в одиночку", "official_ru"),
    "tokyo ghoul": ("Токийский гуль", "established_ru"),
    "boku no hero academia": ("Моя геройская академия", "official_ru"),
    "my hero academia": ("Моя геройская академия", "official_ru"),
    "mob psycho 100": ("Моб Психо 100", "official_ru"),
    "one punch man": ("Ванпанчмен", "established_ru"),
    "spy x family": ("Семья шпиона", "official_ru"),
    "violet evergarden": ("Вайолет Эвергарден", "official_ru"),
    "made in abyss": ("Созданный в Бездне", "official_ru"),
    "re:zero kara hajimeru isekai seikatsu": ("Re:Zero — жизнь с нуля в альтернативном мире", "official_ru"),
    "re:zero -starting life in another world-": ("Re:Zero — жизнь с нуля в альтернативном мире", "official_ru"),
    "kaguya-sama: love is war": ("Госпожа Кагуя: В любви как на войне", "official_ru"),
    "bocchi the rock!": ("Одинокий рокер!", "common_ru"),
    "cyberpunk: edgerunners": ("Киберпанк: Бегущие по краю", "official_ru"),
    "your name.": ("Твоё имя", "official_ru"),
    "kimi no na wa.": ("Твоё имя", "official_ru"),
    "spirited away": ("Унесённые призраками", "official_ru"),
    "sen to chihiro no kamikakushi": ("Унесённые призраками", "official_ru"),
    "princess mononoke": ("Принцесса Мононоке", "official_ru"),
    "mononoke-hime": ("Принцесса Мононоке", "official_ru"),
    "akira": ("Акира", "established_ru"),
    "ghost in the shell": ("Призрак в доспехах", "established_ru"),
    "koukaku kidoutai": ("Призрак в доспехах", "established_ru"),
    "perfect blue": ("Истинная грусть", "established_ru"),
    "paprika": ("Паприка", "established_ru"),
    "samurai champloo": ("Самурай Чамплу", "established_ru"),
    "trigun": ("Триган", "established_ru"),
    "hellsing ultimate": ("Хеллсинг Ultimate", "established_ru"),
    "hellsing": ("Хеллсинг", "established_ru"),
    "parasyte -the maxim-": ("Паразит: Учение о жизни", "established_ru"),
    "kiseijuu: sei no kakuritsu": ("Паразит: Учение о жизни", "established_ru"),
    "dororo": ("Дороро", "established_ru"),
    "pluto": ("Плутон", "official_ru"),
    "dandadan": ("Дандадан", "official_ru"),
    "kusuriya no hitorigoto": ("Монолог фармацевта", "official_ru"),
    "the apothecary diaries": ("Монолог фармацевта", "official_ru"),
    "oshi no ko": ("Звёздное дитя", "official_ru"),
    "sword art online": ("Мастера Меча Онлайн", "official_ru"),
    "black clover": ("Чёрный клевер", "official_ru"),
    "blue lock": ("Синяя тюрьма: Блю Лок", "official_ru"),
    "death parade": ("Парад смерти", "established_ru"),
    "jojo no kimyou na bouken": ("Невероятные приключения ДжоДжо", "established_ru"),
    "jojo's bizarre adventure": ("Невероятные приключения ДжоДжо", "established_ru"),
    "bungou stray dogs": ("Великий из бродячих псов", "official_ru"),
    "bungo stray dogs": ("Великий из бродячих псов", "official_ru"),
    "dr. stone": ("Доктор Стоун", "official_ru"),
    "the promised neverland": ("Обещанный Неверленд", "official_ru"),
    "yakusoku no neverland": ("Обещанный Неверленд", "official_ru"),
    "tokyo revengers": ("Токийские мстители", "official_ru"),
    "haikyuu!!": ("Волейбол!!", "established_ru"),
    "haikyu!!": ("Волейбол!!", "established_ru"),
    "kuroko no basket": ("Баскетбол Куроко", "established_ru"),
    "tengen toppa gurren lagann": ("Гуррен-Лаганн", "established_ru"),
    "gurren lagann": ("Гуррен-Лаганн", "established_ru"),
    "kill la kill": ("Убить или быть убитым", "established_ru"),
    "akame ga kill!": ("Убийца Акамэ!", "established_ru"),
    "noragami": ("Бездомный бог", "established_ru"),
    "soul eater": ("Пожиратель душ", "established_ru"),
    "fairy tail": ("Хвост Феи", "established_ru"),
    "gintama": ("Гинтама", "established_ru"),
    "dragon ball": ("Драконий жемчуг", "established_ru"),
    "dragon ball z": ("Драконий жемчуг Зет", "established_ru"),
    "sailor moon": ("Сейлор Мун", "established_ru"),
    "inuyasha": ("Инуяся", "established_ru"),
    "yu yu hakusho": ("Отчёт о буйстве духов", "established_ru"),
    "rurouni kenshin": ("Бродяга Кэнсин", "established_ru"),
    "black lagoon": ("Пираты «Чёрной лагуны»", "established_ru"),
    "baccano!": ("Шумиха!", "established_ru"),
    "durarara!!": ("Дюрарара!!", "established_ru"),
    "clannad": ("Кланнад", "established_ru"),
    "angel beats!": ("Ангельские ритмы!", "established_ru"),
    "charlotte": ("Шарлотта", "established_ru"),
    "toradora!": ("Торадора!", "established_ru"),
    "your lie in april": ("Твоя апрельская ложь", "established_ru"),
    "shigatsu wa kimi no uso": ("Твоя апрельская ложь", "established_ru"),
    "a silent voice": ("Форма голоса", "official_ru"),
    "koe no katachi": ("Форма голоса", "official_ru"),
    "erased": ("Город, в котором меня нет", "established_ru"),
    "boku dake ga inai machi": ("Город, в котором меня нет", "established_ru"),
    "no game no life": ("Нет игры — нет жизни", "established_ru"),
    "overlord": ("Повелитель", "official_ru"),
    "mushoku tensei: jobless reincarnation": ("Реинкарнация безработного", "official_ru"),
    "tensei shitara slime datta ken": ("О моём перерождении в слизь", "official_ru"),
    "that time i got reincarnated as a slime": ("О моём перерождении в слизь", "official_ru"),
    "tate no yuusha no nariagari": ("Восхождение Героя Щита", "official_ru"),
    "the rising of the shield hero": ("Восхождение Героя Щита", "official_ru"),
    "konosuba: god's blessing on this wonderful world!": ("Богиня благословляет этот прекрасный мир!", "official_ru"),
    "fate/zero": ("Судьба/Начало", "established_ru"),
    "fate/stay night": ("Судьба/Ночь схватки", "established_ru"),
    "mahou shoujo madoka magica": ("Девочка-волшебница Мадока Магика", "established_ru"),
    "puella magi madoka magica": ("Девочка-волшебница Мадока Магика", "established_ru"),
    "the eminence in shadow": ("Восхождение в тени!", "official_ru"),
    "kage no jitsuryokusha ni naritakute!": ("Восхождение в тени!", "official_ru"),
    "86": ("86: Восемьдесят шесть", "official_ru"),
    "86: eighty-six": ("86: Восемьдесят шесть", "official_ru"),
    "summertime render": ("Летнее время", "common_ru"),
    "summer time rendering": ("Летнее время", "common_ru"),
    "odd taxi": ("Необычное такси", "official_ru"),
    "ping pong the animation": ("Пинг-понг", "established_ru"),
    "texhnolyze": ("Технолайз", "established_ru"),
    "paranoia agent": ("Агент паранойи", "established_ru"),
    "mousou dairinin": ("Агент паранойи", "established_ru"),
    "kaiba": ("Кайба", "established_ru"),
    "shinsekai yori": ("Из нового света", "established_ru"),
    "from the new world": ("Из нового света", "established_ru"),
    "land of the lustrous": ("Страна самоцветов", "established_ru"),
    "houseki no kuni": ("Страна самоцветов", "established_ru"),
    "march comes in like a lion": ("Мартовский лев", "established_ru"),
    "3-gatsu no lion": ("Мартовский лев", "established_ru"),
    "legend of the galactic heroes": ("Легенда о героях Галактики", "established_ru"),
    "rascal does not dream of bunny girl senpai": ("Этот глупый свин не понимает мечту девочки-зайки", "established_ru"),
    "seishun buta yarou wa bunny girl senpai no yume wo minai": ("Этот глупый свин не понимает мечту девочки-зайки", "established_ru"),
    "ginga eiyuu densetsu": ("Легенда о героях Галактики", "established_ru"),
}

CHARACTER_NAME_MAP: Dict[str, Tuple[str, str]] = {
    "mikasa ackerman": ("Микаса Аккерман", "established_ru"),
    "levi": ("Леви Аккерман", "established_ru"),
    "levi ackerman": ("Леви Аккерман", "established_ru"),
    "eren yeager": ("Эрен Йегер", "established_ru"),
    "eren jaeger": ("Эрен Йегер", "established_ru"),
    "armin arlert": ("Армин Арлерт", "established_ru"),
    "armin arlelt": ("Армин Арлерт", "established_ru"),
    "erwin smith": ("Эрвин Смит", "established_ru"),
    "hange zoe": ("Хандзи Зоэ", "established_ru"),
    "hanji zoe": ("Хандзи Зоэ", "established_ru"),
    "jean kirstein": ("Жан Кирштайн", "established_ru"),
    "sasha blouse": ("Саша Браус", "established_ru"),
    "sasha braus": ("Саша Браус", "established_ru"),
    "historia reiss": ("Хистория Рейсс", "established_ru"),
    "reiner braun": ("Райнер Браун", "established_ru"),
    "annie leonhart": ("Энни Леонхарт", "established_ru"),
    "zeke yeager": ("Зик Йегер", "established_ru"),
    "connie springer": ("Конни Спрингер", "established_ru"),
    "bertholdt hoover": ("Бертольд Гувер", "established_ru"),
    "kenny ackerman": ("Кенни Аккерман", "established_ru"),
    "marco bott": ("Марко Ботт", "established_ru"),
    "ymir": ("Имир", "established_ru"),
    "floch forster": ("Флок Форстер", "established_ru"),
    "pieck finger": ("Пик Фингер", "established_ru"),
    "gabi braun": ("Габи Браун", "established_ru"),
    "falco grice": ("Фалько Грайс", "established_ru"),
    "porco galliard": ("Порко Галлиард", "established_ru"),
    "yelena": ("Елена", "established_ru"),
    "grisha yeager": ("Гриша Йегер", "established_ru"),
    "carla yeager": ("Карла Йегер", "established_ru"),
    "hannes": ("Ханнес", "established_ru"),
    "dot pixis": ("Дот Пиксис", "established_ru"),
    "keith shadis": ("Кит Шадис", "established_ru"),
    "petra ral": ("Петра Рал", "established_ru"),
    "mike zacharias": ("Мике Захариас", "established_ru"),
    "moblit berner": ("Моблит Бернер", "established_ru"),
    "light yagami": ("Лайт Ягами", "established_ru"),
    "l lawliet": ("L (Эл Лоулайт)", "established_ru"),
    "ryuk": ("Рюк", "established_ru"),
    "misa amane": ("Миса Аманэ", "established_ru"),
    "satoru gojo": ("Сатору Годзё", "official_ru"),
    "yuji itadori": ("Юдзи Итадори", "official_ru"),
    "megumi fushiguro": ("Мэгуми Фусигуро", "official_ru"),
    "nobara kugisaki": ("Нобара Кугисаки", "official_ru"),
    "ryomen sukuna": ("Рёмэн Сукуна", "official_ru"),
    "rintarou okabe": ("Ринтаро Окабэ", "established_ru"),
    "kurisu makise": ("Курису Макисэ", "established_ru"),
    "mayuri shiina": ("Маюри Сиина", "established_ru"),
    "spike spiegel": ("Спайк Шпигель", "established_ru"),
    "faye valentine": ("Фэй Валентайн", "established_ru"),
    "jet black": ("Джет Блэк", "established_ru"),
    "shinji ikari": ("Синдзи Икари", "established_ru"),
    "rei ayanami": ("Рэй Аянами", "established_ru"),
    "asuka langley soryu": ("Аска Лэнгли Сорью", "established_ru"),
    "misato katsuragi": ("Мисато Кацураги", "established_ru"),
    "kaworu nagisa": ("Каору Нагиса", "established_ru"),
    "frieren": ("Фрирен", "official_ru"),
    "fern": ("Ферн", "official_ru"),
    "stark": ("Штарк", "official_ru"),
    "himmel": ("Химмель", "official_ru"),
    "ginko": ("Гинко", "established_ru"),
    "kenzo tenma": ("Кэндзо Тэнма", "established_ru"),
    "johan liebert": ("Йохан Либерт", "established_ru"),
    "nina fortner": ("Нина Фортнер", "established_ru"),
    "lain iwakura": ("Лэйн Ивакура", "established_ru"),
    "thorfinn": ("Торфинн", "official_ru"),
    "askeladd": ("Аскеладд", "official_ru"),
    "lelouch lamperouge": ("Лелуш Ламперуж", "established_ru"),
    "c.c.": ("C.C. (Си-Цу)", "established_ru"),
    "edward elric": ("Эдвард Элрик", "established_ru"),
    "alphonse elric": ("Альфонс Элрик", "established_ru"),
    "roy mustang": ("Рой Мустанг", "established_ru"),
    "guts": ("Гатс", "established_ru"),
    "griffith": ("Гриффит", "established_ru"),
    "casca": ("Каска", "established_ru"),
    "denji": ("Дэндзи", "official_ru"),
    "makima": ("Макима", "official_ru"),
    "power": ("Пауэр", "official_ru"),
    "aki hayakawa": ("Аки Хаякава", "official_ru"),
    "tanjiro kamado": ("Тандзиро Камадо", "official_ru"),
    "nezuko kamado": ("Нэдзуко Камадо", "official_ru"),
    "naruto uzumaki": ("Наруто Удзумаки", "established_ru"),
    "sasuke uchiha": ("Саскэ Утиха", "established_ru"),
    "kakashi hatake": ("Какаси Хатакэ", "established_ru"),
    "monkey d. luffy": ("Монки Д. Луффи", "established_ru"),
    "roronoa zoro": ("Ророноа Зоро", "established_ru"),
    "ichigo kurosaki": ("Итиго Куросаки", "established_ru"),
    "ken kaneki": ("Кэн Канэки", "established_ru"),
    "kaneki ken": ("Кэн Канэки", "established_ru"),
    "violet evergarden": ("Вайолет Эвергарден", "official_ru"),
    "maomao": ("Маомао", "official_ru"),
    "sung jin-woo": ("Сон Джин-Ву", "official_ru"),
    "shinya kogami": ("Синъя Когами", "established_ru"),
    "akane tsunemori": ("Аканэ Цунэмори", "established_ru"),
    "shogo makishima": ("Сёго Макисима", "established_ru"),
    "re-l mayer": ("Рил Мейер", "established_ru"),
    "vincent law": ("Винсент Лоу", "established_ru"),
    "killua zoldyck": ("Киллуа Золдик", "established_ru"),
    "gon freecss": ("Гон Фрикс", "established_ru"),
    "hisoka morow": ("Хисока Мороу", "established_ru"),
    "jotaro kujo": ("Дзётаро Кудзё", "established_ru"),
    "dio brando": ("Дио Брандо", "established_ru"),
    "jonathan joestar": ("Джонатан Джостар", "established_ru"),
    "joseph joestar": ("Джозеф Джостар", "established_ru"),
    "loid forger": ("Лойд Форджер", "official_ru"),
    "yor forger": ("Йор Форджер", "official_ru"),
    "anya forger": ("Аня Форджер", "official_ru"),
    "osamu dazai": ("Осаму Дадзай", "official_ru"),
    "chuuya nakahara": ("Тюя Накахара", "official_ru"),
    "gintoki sakata": ("Гинтоки Саката", "established_ru"),
    "shigeo kageyama": ("Сигэо Кагэяма", "official_ru"),
    "reigen arataka": ("Аратака Рэйгэн", "official_ru"),
    "saitama": ("Сайтама", "established_ru"),
    "genos": ("Генос", "established_ru"),
    "izuku midoriya": ("Идзуку Мидория", "official_ru"),
    "katsuki bakugo": ("Кацуки Бакуго", "official_ru"),
    "shoto todoroki": ("Сёто Тодороки", "official_ru"),
}

# ---------------------------------------------------------------------------
# 2. Структурные суффиксы сезонов / частей / фильмов (автоматический масштаб)
# ---------------------------------------------------------------------------

_SUFFIX_PATTERNS: List[Tuple[re.Pattern, Any]] = [
    (re.compile(r"\s*[:\-]?\s*the\s+final\s+season\b", re.I), lambda m: ": Финальный сезон"),
    (re.compile(r"\s*[:\-]?\s*final\s+season\b", re.I), lambda m: ": Финальный сезон"),
    (re.compile(r"\s*[:\-]?\s*season\s*(\d+)\b", re.I), lambda m: f" ({m.group(1)} сезон)"),
    (re.compile(r"\s*[:\-]?\s*(\d+)(?:nd|rd|th)\s+season\b", re.I), lambda m: f" ({m.group(1)} сезон)"),
    (re.compile(r"\s*[:\-]?\s*part\s*(\d+)\b", re.I), lambda m: f" (Часть {m.group(1)})"),
    (re.compile(r"\s*[:\-]?\s*cour\s*(\d+)\b", re.I), lambda m: f" (Часть {m.group(1)})"),
    (re.compile(r"\s*[:\-]?\s*the\s+movie\b", re.I), lambda m: ": Фильм"),
    (re.compile(r"\s*[:\-]?\s*movie\s*(\d+)?\b", re.I), lambda m: f" (Фильм {m.group(1)})" if m.group(1) else " (Фильм)"),
    (re.compile(r"\s*[:\-]?\s*ova\b", re.I), lambda m: " (OVA)"),
    (re.compile(r"\s*[:\-]?\s*specials?\b", re.I), lambda m: " (Спешл)"),
    (re.compile(r"\s*[:\-]?\s*recap\b", re.I), lambda m: " (Рекап)"),
    (re.compile(r"\s*[:\-]?\s*prologue\b", re.I), lambda m: ": Пролог"),
    (re.compile(r"\s*\(tv\)\s*$", re.I), lambda m: " (TV)"),
    (re.compile(r"\s*\((\d{4})\)\s*$"), lambda m: f" ({m.group(1)})"),
]


def _normalize_key(text: str) -> str:
    s = (text or "").strip().lower()
    s = s.replace("×", "x").replace("’", "'").replace("`", "'")
    s = re.sub(r"\s+", " ", s)
    return s


def _match_anime_with_suffixes(raw_title: str) -> Optional[Tuple[str, str]]:
    """Пытается найти устоявшееся/официальное название по базе франшизы + перевести суффиксы сезона/части."""
    clean = (raw_title or "").strip()
    if not clean:
        return None

    norm = _normalize_key(clean)
    if norm in ANIME_TITLE_MAP:
        return ANIME_TITLE_MAP[norm]

    # Снимаем структурные суффиксы (Season 2, Part 2, OVA, Movie, (2011) и т.д.)
    working = clean
    suffix_parts: List[str] = []
    changed = True
    while changed:
        changed = False
        for pat, repl_fn in _SUFFIX_PATTERNS:
            m = pat.search(working)
            if m and m.end() >= len(working) - 1:
                suffix_parts.insert(0, repl_fn(m))
                working = working[: m.start()].strip(" :-")
                changed = True
                break

    base_norm = _normalize_key(working)
    if base_norm in ANIME_TITLE_MAP:
        base_ru, tier = ANIME_TITLE_MAP[base_norm]
        return f"{base_ru}{''.join(suffix_parts)}", tier

    # Проверяем формат "Base Franchise: Subtitle"
    if ":" in working:
        head, tail = working.split(":", 1)
        head_norm = _normalize_key(head)
        if head_norm in ANIME_TITLE_MAP:
            base_ru, tier = ANIME_TITLE_MAP[head_norm]
            tail_ru = transliterate_to_russian(tail.strip())
            return f"{base_ru}: {tail_ru}{''.join(suffix_parts)}", tier

    return None


# ---------------------------------------------------------------------------
# 3. Двухрежимный фонетический транслитератор (Японский Поливанов vs Английский/Европейский)
# ---------------------------------------------------------------------------

_JP_MORA_RE = re.compile(
    r"^(?:[aiueo]|(?:k|g|s|z|t|d|n|h|b|p|m|y|r|w|f|j|sh|ch|ts|dz|ky|gy|ny|hy|my|ry|by|py)[aiueo]|n|kk|tt|ss|pp|gg|dd|bb|mm|rr|zz)+$",
    re.I,
)
_NON_JP_MARKERS_RE = re.compile(r"[lvqx]|th|ph|ck|gh|wh|qu|oo|ee|ea|tion|sion|ing$|er$|ly$|ed$|ist$|ism$", re.I)

_POLIVANOV_RULES: List[Tuple[str, str]] = [
    ("shch", "щ"),
    ("chi", "ти"), ("cha", "тя"), ("chu", "тю"), ("cho", "тё"),
    ("shi", "си"), ("sha", "ся"), ("shu", "сю"), ("sho", "сё"),
    ("tsu", "цу"), ("dzu", "дзу"), ("za", "дза"), ("zu", "дзу"), ("ze", "дзэ"), ("zo", "дзо"),
    ("ji", "дзи"), ("ja", "дзя"), ("ju", "дзю"), ("jo", "дзё"),
    ("kya", "кя"), ("kyu", "кю"), ("kyo", "кё"),
    ("gya", "гя"), ("gyu", "гю"), ("gyo", "гё"),
    ("nya", "ня"), ("nyu", "ню"), ("nyo", "нё"),
    ("hya", "хя"), ("hyu", "хю"), ("hyo", "хё"),
    ("mya", "мя"), ("myu", "мю"), ("myo", "мё"),
    ("rya", "ря"), ("ryu", "рю"), ("ryo", "рё"),
    ("bya", "бя"), ("byu", "бю"), ("byo", "бё"),
    ("pya", "пя"), ("pyu", "пю"), ("pyo", "пё"),
    ("nb", "мб"), ("np", "мп"), ("nm", "мм"),
    ("ye", "е"), ("ya", "я"), ("yu", "ю"), ("yo", "ё"),
    ("ei", "эй"), ("ai", "ай"), ("oi", "ой"), ("ui", "уй"), ("ou", "о"), ("uu", "у"),
    ("ch", "т"), ("sh", "с"),
    ("a", "а"), ("b", "б"), ("c", "к"), ("d", "д"), ("e", "э"), ("f", "ф"),
    ("g", "г"), ("h", "х"), ("i", "и"), ("j", "дз"), ("k", "к"), ("l", "л"),
    ("m", "м"), ("n", "н"), ("o", "о"), ("p", "п"), ("q", "к"), ("r", "р"),
    ("s", "с"), ("t", "т"), ("u", "у"), ("v", "в"), ("w", "в"), ("x", "кс"),
    ("y", "й"), ("z", "з"),
]

_EUROPEAN_RULES: List[Tuple[str, str]] = [
    ("shch", "щ"), ("tsch", "ч"), ("tion", "шн"), ("sion", "жн"), ("ture", "чер"),
    ("igh", "ай"), ("ough", "о"), ("eigh", "эй"),
    ("sch", "ш"), ("tch", "ч"), ("dge", "дж"),
    ("ch", "ч"), ("sh", "ш"), ("zh", "ж"), ("th", "т"), ("ph", "ф"), ("ck", "к"),
    ("qu", "кв"), ("wh", "в"), ("kh", "х"), ("gh", "г"),
    ("oo", "у"), ("ee", "и"), ("ea", "и"), ("ai", "эй"), ("ay", "эй"), ("ey", "эй"),
    ("oy", "ой"), ("oi", "ой"), ("au", "о"), ("aw", "о"), ("ow", "оу"), ("ou", "ау"),
    ("ew", "ью"), ("ue", "ю"), ("ie", "и"),
    ("ya", "я"), ("yu", "ю"), ("yo", "ё"), ("ye", "е"),
    ("ce", "се"), ("ci", "си"), ("cy", "си"),
    ("ja", "джа"), ("je", "дже"), ("ji", "джи"), ("jo", "джо"), ("ju", "джу"),
    ("a", "а"), ("b", "б"), ("c", "к"), ("d", "д"), ("e", "е"), ("f", "ф"),
    ("g", "г"), ("h", "х"), ("i", "и"), ("j", "дж"), ("k", "к"), ("l", "л"),
    ("m", "м"), ("n", "н"), ("o", "о"), ("p", "п"), ("q", "к"), ("r", "р"),
    ("s", "с"), ("t", "т"), ("u", "у"), ("v", "в"), ("w", "в"), ("x", "кс"),
    ("y", "и"), ("z", "з"),
]

# Непереводимые короткие маркеры (римские цифры, аббревиатуры, форматы)
_PRESERVE_TOKENS = {"ova", "ona", "tv", "ii", "iii", "iv", "vi", "vii", "viii", "ix", "x", "dx", "hd", "gt", "ex", "z", "s", "l"}


def _is_native_pure_katakana(native: str) -> bool:
    if not native:
        return False
    letters = re.sub(r"[\s・\-=＝0-9A-Za-z.,!?()]+", "", native)
    if not letters:
        return False
    return bool(re.fullmatch(r"[\u30A0-\u30FFー]+", letters))


def _is_native_has_kanji_or_hiragana(native: str) -> bool:
    if not native:
        return False
    return bool(re.search(r"[\u3040-\u309F\u4E00-\u9FFF]", native))


def _is_japanese_word(word: str, native_hint: str = "") -> bool:
    low = word.lower().replace("'", "")
    if not low:
        return False
    # 1. Явные не-японские буквы/кластеры (l, v, q, x, th, ph, ck, ing, er, ...)
    if _NON_JP_MARKERS_RE.search(low):
        return False
    # 2. Если оригинал полностью на катакане — это иностранное/европейское имя или заимствование
    if _is_native_pure_katakana(native_hint):
        return False
    # 3. Конец на согласную, кроме n — не японское слово
    if low[-1] not in "aiueon":
        return False
    # 4. Проверяем японскую фонотактику (открытые моры)
    if _JP_MORA_RE.match(low):
        if _is_native_has_kanji_or_hiragana(native_hint):
            return True
        # Без native_hint: короткие английские служебные слова не считаем японскими
        if low in {"no", "wa", "ga", "ni", "de", "wo", "ka", "yo", "na", "kara", "made", "kimi", "boku", "ore", "kono", "sono"}:
            return True
        if low in {"the", "to", "in", "on", "of", "a", "an", "and", "or", "for", "be", "me", "he", "we", "go", "so", "do", "man", "men", "one", "two", "blue", "red", "new", "day", "way", "age", "end", "god", "dog", "cat", "boy", "sun", "run", "gun", "fun", "son", "hero", "zero", "code", "note", "gate", "fate", "time", "life", "line", "name", "game", "home", "bone", "stone", "shadow", "shield", "sword", "black", "white", "death", "demon", "ghost", "angel", "dragon", "hunter", "slayer", "clover", "family", "spy", "sky", "my", "by", "try", "cry", "fly"}:
            return False
        return True
    return False


def _apply_rules(lower: str, rules: List[Tuple[str, str]]) -> str:
    out: List[str] = []
    i = 0
    n = len(lower)
    while i < n:
        matched = False
        for src, dst in rules:
            if lower.startswith(src, i):
                out.append(dst)
                i += len(src)
                matched = True
                break
        if not matched:
            out.append(lower[i])
            i += 1
    return "".join(out)


def _transliterate_european_word(word: str) -> str:
    low = word.lower().replace("'", "")
    if not low:
        return word
    # Обработка конечных -ce (Alice -> Алис, Grace -> Грейс) и -ge (George -> Джордж) до снятия немой -e
    trailing_suffix = ""
    core = low
    if len(core) >= 4 and core.endswith("ce"):
        core = core[:-2]
        trailing_suffix = "с"
    elif len(core) >= 4 and core.endswith("ge") and core[-3] not in "aeiouy":
        core = core[:-2]
        trailing_suffix = "дж"
    elif len(core) >= 4 and core.endswith("ia"):
        core = core[:-2]
        trailing_suffix = "ия"
    else:
        silent_e = (
            len(core) >= 4
            and core.endswith("e")
            and core[-2] not in "aeiouy"
            and any(v in core[:-1] for v in "aeiouy")
            and not core.endswith(("le", "re", "ue", "oe", "ee", "ie"))
        )
        if silent_e:
            core = core[:-1]

    # Начальное kn- -> н, wr- -> р
    if core.startswith("kn") and len(core) > 2:
        core = "n" + core[2:]
    elif core.startswith("wr") and len(core) > 2:
        core = "r" + core[2:]

    res = _apply_rules(core, _EUROPEAN_RULES) + trailing_suffix
    # Начальное 'e' в европейских именах/словах обычно передаётся как 'э' (Edward -> Эдвард, Erwin -> Эрвин)
    if low.startswith("e") and res.startswith("е"):
        res = "э" + res[1:]
    return res


def _transliterate_word(word: str, native_hint: str = "") -> str:
    if not word:
        return word
    if re.search(r"[А-Яа-яЁё]", word):
        return word
    low = word.lower()
    if low in _PRESERVE_TOKENS:
        return word
    is_cap = word[0].isupper()

    if low == "wo" and _is_japanese_word(word, native_hint):
        return "О" if is_cap else "о"
    if _is_japanese_word(word, native_hint):
        res = _apply_rules(low.replace("'", ""), _POLIVANOV_RULES)
    else:
        res = _transliterate_european_word(word)

    if is_cap and res:
        res = res[0].upper() + res[1:]
    return res


def transliterate_to_russian(text: str, native_hint: str = "") -> str:
    if not text:
        return ""
    tokens = re.split(r"(\s+|[-:/().,!?&;]+)", text.strip())
    return "".join(
        _transliterate_word(tok, native_hint) if re.match(r"^[A-Za-z']+$", tok) else tok
        for tok in tokens
    )


# ---------------------------------------------------------------------------
# 4. Русское резюме по метаданным (чтобы НИ НА ОДНОЙ карточке не было английского текста)
# ---------------------------------------------------------------------------

GENRES_RU_BACKEND = {
    "Action": "Экшен", "Adventure": "Приключения", "Comedy": "Комедия",
    "Drama": "Драма", "Ecchi": "Этти", "Fantasy": "Фэнтези", "Horror": "Ужасы",
    "Mahou Shoujo": "Махо-сёдзё", "Mecha": "Меха", "Music": "Музыка",
    "Mystery": "Детектив", "Psychological": "Психология", "Romance": "Романтика",
    "Sci-Fi": "Фантастика", "Slice of Life": "Повседневность", "Sports": "Спорт",
    "Supernatural": "Сверхъестественное", "Thriller": "Триллер",
}

FORMAT_RU_BACKEND = {
    "TV": "TV-сериал", "TV_SHORT": "Короткий сериал", "MOVIE": "Полнометражный фильм",
    "OVA": "OVA", "ONA": "ONA", "SPECIAL": "Спешл", "MUSIC": "Музыкальное видео",
}


def build_russian_metadata_summary(
    fmt: str = "", year: Optional[int] = None, episodes: Optional[int] = None, genres: Optional[List[str]] = None
) -> str:
    parts = []
    fmt_ru = FORMAT_RU_BACKEND.get(fmt, "Аниме")
    parts.append(f"{fmt_ru} ({year} г.)" if year else fmt_ru)
    if episodes:
        parts.append(f"{episodes} эп.")
    g_ru = [GENRES_RU_BACKEND.get(g, g) for g in (genres or [])[:3]]
    if g_ru:
        parts.append(f"Жанры: {', '.join(g_ru)}")
    return " · ".join(parts) + ". Русский синопсис загружается из базы Shikimori или формируется ИИ."


# ---------------------------------------------------------------------------
# 5. Синхронная и пакетная (с БД-кэшем и ИИ) локализация
# ---------------------------------------------------------------------------

def localize_sync(
    entity_type: str,
    entity_id: int | str,
    source_name: str,
    romaji: str = "",
    native: str = "",
) -> Tuple[str, str]:
    """
    Мгновенная русификация по 4-уровневому приоритету:
    1) established_ru / 2) official_ru / 3) common_ru / 4) БД-кэш / 5) двухрежимная транслитерация.
    """
    clean = (source_name or "").strip()
    romaji_clean = (romaji or "").strip()
    if not clean and not romaji_clean:
        return "", "translit"

    if entity_type == "anime":
        for candidate in (clean, romaji_clean):
            if candidate:
                hit = _match_anime_with_suffixes(candidate)
                if hit:
                    return hit
    elif entity_type == "character":
        low = _normalize_key(clean)
        if low in CHARACTER_NAME_MAP:
            return CHARACTER_NAME_MAP[low]

    cache_key = f"{entity_type}:{entity_id}"
    db = SessionLocal()
    try:
        rec = db.query(LocalizationCacheRecord).filter(LocalizationCacheRecord.cache_key == cache_key).first()
        if rec:
            return rec.name_ru, rec.method
    except Exception:
        pass
    finally:
        db.close()

    # Для японских названий предпочитаем romaji, если native содержит кандзи/хирагану
    source_for_translit = romaji_clean if (entity_type == "anime" and romaji_clean and _is_native_has_kanji_or_hiragana(native)) else (clean or romaji_clean)
    return transliterate_to_russian(source_for_translit, native_hint=native), "translit"


async def localize_batch_with_ai(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Автоматическая пакетная русификация новых аниме, персонажей и описаний из AniList
    с сохранением в таблицу localization_cache.
    """
    results: List[Dict[str, Any]] = []
    pending_for_ai: List[Dict[str, Any]] = []

    db = SessionLocal()
    try:
        for item in items:
            etype = item.get("entity_type", "character")
            eid = str(item.get("id", ""))
            src = (item.get("name") or "").strip()
            romaji = (item.get("romaji") or "").strip()
            native = (item.get("native") or "").strip()
            desc = (item.get("description") or "").strip()[:700]
            if not src and not romaji:
                continue

            matched = None
            if etype == "anime":
                for cand in (src, romaji):
                    if cand:
                        matched = _match_anime_with_suffixes(cand)
                        if matched:
                            break
            elif etype == "character":
                low = _normalize_key(src)
                if low in CHARACTER_NAME_MAP:
                    matched = CHARACTER_NAME_MAP[low]

            cache_key = f"{etype}:{eid}"
            rec = db.query(LocalizationCacheRecord).filter(LocalizationCacheRecord.cache_key == cache_key).first()

            if matched and (not desc or (rec and rec.summary_ru)):
                results.append({
                    "id": eid,
                    "entity_type": etype,
                    "name_ru": matched[0],
                    "summary_ru": rec.summary_ru if rec else None,
                    "method": matched[1],
                })
                continue

            if rec and (not desc or rec.summary_ru):
                results.append({
                    "id": eid,
                    "entity_type": etype,
                    "name_ru": rec.name_ru,
                    "summary_ru": rec.summary_ru,
                    "method": rec.method,
                })
                continue

            pending_for_ai.append({
                "id": eid,
                "entity_type": etype,
                "name": src or romaji,
                "romaji": romaji,
                "native": native,
                "description": desc,
                "known_name_ru": matched[0] if matched else None,
                "known_method": matched[1] if matched else None,
            })

        if pending_for_ai:
            ai_map: Dict[str, Dict[str, Any]] = {}
            try:
                provider = get_ai_provider()
                sys_prompt = (
                    "Ты — старший редактор русской локализации аниме-энциклопедии AnimeSoul. "
                    "Локализуй переданный список аниме и персонажей на русский язык.\n"
                    "СТРОГИЙ ПРИОРИТЕТ ДЛЯ АНИМЕ:\n"
                    "1) Устоявшееся русское название (established_ru).\n"
                    "2) Официальное русское название, если оно существует (official_ru).\n"
                    "3) Распространённый русский вариант (common_ru).\n"
                    "4) Корректная русская транслитерация, если перевода нет (translit).\n"
                    "ПРАВИЛА ДЛЯ ПЕРСОНАЖЕЙ:\n"
                    "- НИКОГДА не переводи имена и фамилии персонажей дословно.\n"
                    "- Для японских имён используй систему Поливанова, для европейских — практическую транскрипцию.\n"
                    "- НИКОГДА не выдумывай несуществующие официальные названия.\n"
                    "- Если передано поле description, переведи его в краткий грамотный русский синопсис (2-3 предложения) в поле summary_ru.\n"
                    "Верни строго JSON: {\"items\": [{\"id\": \"...\", \"name_ru\": \"...\", \"method\": \"established_ru|official_ru|common_ru|translit\", \"summary_ru\": \"...\"}]}."
                )
                payload = [
                    {
                        "id": p["id"],
                        "entity_type": p["entity_type"],
                        "name": p["name"],
                        "romaji": p["romaji"],
                        "native": p["native"],
                        "description": p["description"],
                    }
                    for p in pending_for_ai[:25]
                ]
                ai_resp = await provider.generate_json(sys_prompt, json.dumps({"items": payload}, ensure_ascii=False))
                for row in (ai_resp.get("items") or []):
                    rid = str(row.get("id", ""))
                    if rid:
                        ai_map[rid] = row
            except (AIConfigError, Exception):
                pass

            for p in pending_for_ai:
                eid = p["id"]
                etype = p["entity_type"]
                ai_row = ai_map.get(eid) or {}
                if p["known_name_ru"]:
                    name_ru = p["known_name_ru"]
                    method = p["known_method"]
                elif ai_row.get("name_ru"):
                    name_ru = str(ai_row["name_ru"]).strip()
                    m = ai_row.get("method")
                    method = m if m in ("established_ru", "official_ru", "common_ru", "translit") else "ai_verified"
                else:
                    src_t = p["romaji"] if (etype == "anime" and p["romaji"] and _is_native_has_kanji_or_hiragana(p["native"])) else p["name"]
                    name_ru = transliterate_to_russian(src_t, native_hint=p["native"])
                    method = "translit"

                summary_ru = (ai_row.get("summary_ru") or "").strip() or None
                cache_key = f"{etype}:{eid}"
                existing = db.query(LocalizationCacheRecord).filter(LocalizationCacheRecord.cache_key == cache_key).first()
                if existing:
                    existing.name_ru = name_ru
                    existing.method = method
                    if summary_ru:
                        existing.summary_ru = summary_ru
                    existing.updated_at = utcnow()
                else:
                    db.add(
                        LocalizationCacheRecord(
                            cache_key=cache_key,
                            entity_type=etype,
                            source_name=p["name"],
                            source_native=p["native"],
                            name_ru=name_ru,
                            summary_ru=summary_ru,
                            method=method,
                        )
                    )
                results.append({
                    "id": eid,
                    "entity_type": etype,
                    "name_ru": name_ru,
                    "summary_ru": summary_ru,
                    "method": method,
                })
            db.commit()
    finally:
        db.close()

    return results

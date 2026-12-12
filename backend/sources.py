"""
AnimeSoul 3.0 — Агрегатор внешних каталогов (AniList GraphQL API + Jikan MAL API).
Обеспечивает:
  - Глобальный каталог аниме (TV, MOVIE, OVA, SPECIAL, ONA, классика, новинки, малоизвестные).
  - Полный постраничный состав персонажей любого аниме (MAIN, SUPPORTING, BACKGROUND).
  - HD-изображения (coverImage.extraLarge / large для постеров, image.large для портретов)
    и резервный поиск изображения через Jikan (MyAnimeList) при отсутствии портрета в AniList.
  - Сбор максимально полной канонической биографии персонажа для анализа ИИ.
  - Кэширование ответов в базе данных с TTL.
"""

import json
import re
from datetime import timedelta
from typing import Any, Dict, Optional, Tuple

import httpx

from .config import settings
from .database import ApiCacheRecord, SessionLocal, utcnow


def _strip_markup(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"<[^>]+>", " ", text)
    cleaned = re.sub(r"~!.*?!~", " ", cleaned, flags=re.DOTALL)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _clean_anilist_bio(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = text.replace("~!", " ").replace("!~", " ")
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _is_placeholder_image(url: Optional[str]) -> bool:
    if not url:
        return True
    low = url.lower()
    return "default.jpg" in low or "default.png" in low or "questionmark" in low


def _cache_get(cache_key: str) -> Optional[Dict[str, Any]]:
    db = SessionLocal()
    try:
        rec = db.query(ApiCacheRecord).filter(ApiCacheRecord.cache_key == cache_key).first()
        if not rec:
            return None
        now = utcnow()
        exp = rec.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=now.tzinfo)
        if exp > now:
            return json.loads(rec.payload_json)
        db.delete(rec)
        db.commit()
        return None
    except Exception:
        return None
    finally:
        db.close()


def _cache_set(cache_key: str, data: Dict[str, Any], ttl_seconds: Optional[int] = None) -> None:
    db = SessionLocal()
    try:
        ttl = ttl_seconds if ttl_seconds is not None else settings.cache_ttl_seconds
        expires = utcnow() + timedelta(seconds=ttl)
        payload = json.dumps(data, ensure_ascii=False)
        existing = db.query(ApiCacheRecord).filter(ApiCacheRecord.cache_key == cache_key).first()
        if existing:
            existing.payload_json = payload
            existing.expires_at = expires
        else:
            db.add(ApiCacheRecord(cache_key=cache_key, payload_json=payload, expires_at=expires))
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


async def anilist_graphql(query: str, variables: Dict[str, Any], cache_key: Optional[str] = None) -> Dict[str, Any]:
    if cache_key:
        cached = _cache_get(cache_key)
        if cached is not None:
            return cached

    async with httpx.AsyncClient(timeout=25.0) as client:
        resp = await client.post(
            settings.anilist_url,
            json={"query": query, "variables": variables},
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        resp.raise_for_status()
        body = resp.json()
        if body.get("errors"):
            raise RuntimeError(body["errors"][0].get("message", "AniList GraphQL error"))
        data = body.get("data") or {}
        if cache_key:
            _cache_set(cache_key, data)
        return data


async def fetch_anime_characters_page(anime_id: int, page: int = 1, per_page: int = 25) -> Dict[str, Any]:
    """Полный постраничный список персонажей аниме (главные, второстепенные, эпизодические) с HD-портретами."""
    query = """
    query ($id: Int, $page: Int, $perPage: Int) {
      Media(id: $id, type: ANIME) {
        id
        idMal
        title { romaji english native }
        coverImage { extraLarge large medium }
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
              name { full native alternative }
              image { large medium }
              gender
              age
              favourites
            }
          }
        }
      }
    }
    """
    cache_key = f"anime_chars_v3_{anime_id}_p{page}_n{per_page}"
    data = await anilist_graphql(query, {"id": anime_id, "page": page, "perPage": per_page}, cache_key)
    return data.get("Media") or {}


async def fetch_character_source_bundle(
    anilist_character_id: int, preferred_anime_id: Optional[int] = None
) -> Dict[str, Any]:
    """
    Собирает полную доступную информацию о персонаже и его произведении из AniList
    (и при возможности дополняет фактами и HD-портретом из Jikan / MyAnimeList).
    """
    query = """
    query ($id: Int) {
      Character(id: $id) {
        id
        name { full native alternative }
        image { large medium }
        description(asHtml: false)
        gender
        dateOfBirth { year month day }
        age
        bloodType
        favourites
        media(type: ANIME, sort: POPULARITY_DESC, perPage: 6) {
          edges {
            characterRole
            node {
              id
              idMal
              title { romaji english native }
              coverImage { extraLarge large }
              format
              seasonYear
              episodes
              genres
              description(asHtml: false)
            }
          }
        }
      }
    }
    """
    cache_key = f"char_bundle_v3_{anilist_character_id}"
    data = await anilist_graphql(query, {"id": anilist_character_id}, cache_key)
    char = data.get("Character")
    if not char:
        return {}

    edges = (char.get("media") or {}).get("edges") or []
    primary_edge = None
    if preferred_anime_id:
        for edge in edges:
            if edge.get("node", {}).get("id") == preferred_anime_id:
                primary_edge = edge
                break
    if not primary_edge and edges:
        primary_edge = edges[0]

    primary_media = primary_edge.get("node") if primary_edge else {}
    bio_anilist = _clean_anilist_bio(char.get("description"))

    image_large = (char.get("image") or {}).get("large")
    image_medium = (char.get("image") or {}).get("medium")

    # Дополнительное обогащение из Jikan (MyAnimeList) — биография и альтернативное HD-изображение
    jikan_about = ""
    jikan_image = None
    if settings.enable_jikan_enrichment and (char.get("name") or {}).get("full"):
        jikan_about, jikan_image = await _fetch_jikan_character_data(char["name"]["full"])

    if _is_placeholder_image(image_large) and jikan_image:
        image_large = jikan_image

    cover = primary_media.get("coverImage") or {}
    return {
        "anilist_character_id": char["id"],
        "name_full": (char.get("name") or {}).get("full") or "",
        "name_native": (char.get("name") or {}).get("native") or "",
        "alternatives": (char.get("name") or {}).get("alternative") or [],
        "gender": char.get("gender") or "",
        "age": char.get("age") or "",
        "blood_type": char.get("bloodType") or "",
        "favourites": char.get("favourites") or 0,
        "image_medium": image_large or image_medium,
        "image_large": image_large or image_medium,
        "bio_anilist": bio_anilist,
        "bio_jikan": jikan_about,
        "role": primary_edge.get("characterRole") if primary_edge else "SUPPORTING",
        "primary_anime": {
            "id": primary_media.get("id"),
            "title_en": (primary_media.get("title") or {}).get("english")
            or (primary_media.get("title") or {}).get("romaji")
            or "",
            "title_romaji": (primary_media.get("title") or {}).get("romaji") or "",
            "title_native": (primary_media.get("title") or {}).get("native") or "",
            "cover_hd": cover.get("extraLarge") or cover.get("large"),
            "format": primary_media.get("format") or "",
            "year": primary_media.get("seasonYear"),
            "episodes": primary_media.get("episodes"),
            "genres": primary_media.get("genres") or [],
            "synopsis": _strip_markup(primary_media.get("description")),
        },
        "all_appearances": [
            {
                "id": e["node"]["id"],
                "title": e["node"]["title"].get("english") or e["node"]["title"].get("romaji"),
                "role": e.get("characterRole"),
                "year": e["node"].get("seasonYear"),
            }
            for e in edges
            if e.get("node")
        ],
    }


async def _fetch_jikan_character_data(character_name: str) -> Tuple[str, Optional[str]]:
    cache_key = f"jikan_char_v3_{character_name.lower().strip()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached.get("about", ""), cached.get("image")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{settings.jikan_base_url}/characters",
                params={"q": character_name, "limit": 1},
            )
            if resp.status_code != 200:
                return "", None
            items = (resp.json() or {}).get("data") or []
            if not items:
                _cache_set(cache_key, {"about": "", "image": None}, ttl_seconds=86400)
                return "", None
            first = items[0]
            about = _strip_markup(first.get("about"))
            images = first.get("images") or {}
            img_url = (images.get("webp") or {}).get("image_url") or (images.get("jpg") or {}).get("image_url")
            if _is_placeholder_image(img_url):
                img_url = None
            _cache_set(cache_key, {"about": about, "image": img_url}, ttl_seconds=86400)
            return about, img_url
    except Exception:
        return "", None

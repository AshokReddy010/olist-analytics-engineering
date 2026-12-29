"""Turning Portuguese review text into search terms. The index build and the API both use this module, so a passage
and a query are always cut into terms the same way.

Steps: lower-case, split into words, drop common words that carry no meaning (but keep negations such as "não",
which turn a complaint around), reduce each word to its stem with the Snowball Portuguese stemmer ("atrasou",
"atrasado" and "atraso" all become "atras"), then remove accents so a query typed without them still matches.
"""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

import snowballstemmer

_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)
_STEMMER = snowballstemmer.stemmer("portuguese")

# Function words only. Negations (não, nem, nunca, nada, nenhum) are kept on purpose.
STOPWORDS = frozenset({
    "a", "ainda", "ao", "aos", "aquela", "aquele", "aqui", "as", "assim", "até", "com", "como", "da", "das", "de",
    "do", "dos", "e", "ela", "elas", "ele", "eles", "em", "entre", "então", "era", "essa", "esse", "esta", "estava",
    "este", "está", "estão", "eu", "foi", "isso", "isto", "já", "lhe", "lá", "mais", "mas", "me", "meu", "meus",
    "mim", "minha", "minhas", "muita", "muitas", "muito", "muitos", "na", "nas", "no", "nos", "nossa", "nosso", "o",
    "onde", "os", "ou", "para", "pela", "pelas", "pelo", "pelos", "pois", "por", "porque", "pra", "pro", "quando",
    "que", "se", "ser", "seu", "seus", "sobre", "sua", "suas", "são", "só", "também", "tem", "ter", "tinha", "tive",
    "um", "uma", "umas", "uns", "você", "vocês", "à", "às", "é",
})


def _strip_accents(word: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFKD", word) if not unicodedata.combining(ch))


# The stemmer would cut "não" to "na"; negations stay whole, with or without the accent.
_KEEP = {"não": "nao", "nao": "nao", "nem": "nem", "nunca": "nunca", "nada": "nada", "nenhum": "nenhum",
         "nenhuma": "nenhum"}


@lru_cache(maxsize=50_000)
def _stem(word: str) -> str:
    if word in _KEEP:
        return _KEEP[word]
    return _strip_accents(_STEMMER.stemWord(word))


def terms(text: str | None) -> list[str]:
    """The search terms of a text, in order and with repeats (term frequency matters for ranking)."""
    if not text:
        return []
    out = []
    for word in _WORD.findall(text.lower()):
        if len(word) < 2 or word in STOPWORDS:
            continue
        out.append(_stem(word))
    return out

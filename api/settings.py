"""Configuration from environment variables, read once at start-up."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    serving_db: Path = field(default_factory=lambda: Path(
        os.environ.get("OLIST_SERVING_DB", ROOT / "serving" / "olist_serving.duckdb")))
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        o.strip() for o in os.environ.get("OLIST_CORS_ORIGINS", "*").split(",") if o.strip()))
    cache_seconds: int = field(default_factory=lambda: int(os.environ.get("OLIST_CACHE_SECONDS", "300")))
    # The built web app (web/dist from `npm run build`); the Docker image copies it to api/static.
    static_dir: Path = field(default_factory=lambda: Path(os.environ.get(
        "OLIST_STATIC_DIR", ROOT / "web" / "dist" if (ROOT / "web" / "dist" / "index.html").exists()
        else ROOT / "api" / "static")))
    max_page_size: int = 100

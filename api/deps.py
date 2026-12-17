"""Shared dependencies for the routers."""
from __future__ import annotations

from fastapi import Request

from .db import ServingDB


def get_db(request: Request) -> ServingDB:
    return request.app.state.db

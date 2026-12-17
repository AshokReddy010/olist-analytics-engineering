"""Data quality and the catalog: dbt's own test results from the build that made this data, the models with their
layers and contracts, and the lineage between them."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..db import ServingDB
from ..deps import get_db

router = APIRouter(prefix="/api", tags=["quality"])


class TestSummary(BaseModel):
    total: int
    by_status: dict[str, int]
    by_kind: dict[str, int]
    tests: list[dict]


@router.get("/quality/tests", response_model=TestSummary)
def tests(db: ServingDB = Depends(get_db)) -> TestSummary:
    rows = db.rows("select * from test_results order by case status when 'fail' then 0 when 'error' then 0 "
                   "when 'warn' then 1 else 2 end, model, name")
    count = lambda key: {r[key]: n for r in db.rows(f"select {key}, count(*) n from test_results group by 1")  # noqa: E731
                         for n in [r["n"]]}
    return TestSummary(total=len(rows), by_status=count("status"), by_kind=count("kind"), tests=rows)


@router.get("/catalog/models")
def models(db: ServingDB = Depends(get_db)) -> list[dict]:
    return db.rows("""select m.*, (select count(*) from test_results t where t.model = m.name) tests
                      from catalog_models m order by case layer when 'staging' then 1 when 'snapshots' then 2
                      when 'intermediate' then 3 when 'marts' then 4 else 5 end, name""")


@router.get("/catalog/lineage")
def lineage(db: ServingDB = Depends(get_db)) -> dict:
    return {"nodes": db.rows("select name, resource_type, layer from catalog_models"),
            "edges": db.rows("select parent, child from lineage_edges")}

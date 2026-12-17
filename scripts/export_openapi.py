"""Write the API's OpenAPI spec to web/openapi.json; the frontend's types are generated from it.

CI runs this and fails if the committed spec or the generated types are out of date.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api.main import create_app

app = create_app()          # building the spec does not open the database
out = Path(__file__).resolve().parents[1] / "web" / "openapi.json"
out.write_text(json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n")
print(f"wrote {out} ({len(app.openapi()['paths'])} paths)")

# Common tasks. Windows users: run the commands under each target directly, or use scripts\replay_history.cmd.
.PHONY: study setup build metrics api test lint docker clean

setup:            ## install everything for development
	pip install -r requirements-dev.txt && dbt deps && pre-commit install

build:            ## rebuild the warehouse from scratch, replaying the seller history
	./scripts/replay_history.sh

metrics:          ## pre-compute the semantic-layer metrics into the serving database
	mf validate-configs && python scripts/build_metric_store.py

api:              ## run the API with auto-reload on http://localhost:8000
	uvicorn api.main:app --reload

test:             ## dbt tests (data and unit) and API tests
	dbt test && python -m pytest

lint:             ## SQL and Python linters
	sqlfluff lint models snapshots macros && ruff check api scripts

docker:           ## build and run the production image
	docker compose up --build

study:            ## rerun the R study on late delivery and reviews (needs R; see analysis/delivery_reviews)
	python analysis/delivery_reviews/export_data.py
	cd analysis/delivery_reviews && Rscript -e 'rmarkdown::render("study.Rmd", quiet = TRUE)'
	python analysis/delivery_reviews/check_results.py

clean:
	rm -rf target logs serving/*.duckdb olist.duckdb

---
title: Olist Marketplace Intelligence
emoji: 📦
colorFrom: blue
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: Marketplace analytics app on dbt, FastAPI and React
---

Live demo of [olist-analytics-engineering](https://github.com/AshokReddy010/olist-analytics-engineering), a portfolio
project by Ashok Reddy Bhimavarapu: the public Olist marketplace data modelled with dbt and DuckDB, metrics defined
once in the dbt semantic layer (MetricFlow), a 40-endpoint FastAPI service, and a 13-page React and TypeScript app for
running the marketplace (sales, orders, delivery, sellers, customers, products, reviews, seller acquisition with live
lead scoring, a forecast and what-if, the metrics catalog and data-quality results).

This Space runs the image that the project's CI built and tested; the code lives on GitHub. Data: Olist Brazilian
E-Commerce and Marketing Funnel public datasets (CC BY-NC-SA 4.0). The seller location history is simulated.

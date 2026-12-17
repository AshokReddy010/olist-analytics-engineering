{#- Lineage columns stamped on every mart row: when it was built and by which dbt run.
    Lets anyone reading a table trace it back to the run (and its logs) that produced it. -#}
{% macro audit_columns() -%}
    cast('{{ run_started_at.strftime("%Y-%m-%d %H:%M:%S") }}' as timestamp) as _built_at,
    '{{ invocation_id }}' as _dbt_invocation_id
{%- endmacro %}

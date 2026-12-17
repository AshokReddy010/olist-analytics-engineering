{#- Generic test: the sum of `column` in this model equals the sum of `compare_column` in `compare_model`,
    within `tolerance`, optionally per `group_by` column. Catches joins that silently drop or duplicate money.
    Fails with one row per group that does not reconcile. -#}
{% test reconciles_to(model, column_name, compare_model, compare_column, group_by=none, tolerance=0.01,
                      where=none, compare_where=none) %}

with this_side as (
    select
        {% if group_by %}{{ group_by }} as grp,{% else %}'all' as grp,{% endif %}
        sum({{ column_name }}) as total
    from {{ model }}
    {% if where %}where {{ where }}{% endif %}
    group by 1
),

other_side as (
    select
        {% if group_by %}{{ group_by }} as grp,{% else %}'all' as grp,{% endif %}
        sum({{ compare_column }}) as total
    from {{ compare_model }}
    {% if compare_where %}where {{ compare_where }}{% endif %}
    group by 1
)

select
    coalesce(t.grp, o.grp) as grp,
    t.total as model_total,
    o.total as compare_total
from this_side as t
full outer join other_side as o
    on t.grp = o.grp
where abs(coalesce(t.total, 0) - coalesce(o.total, 0)) > {{ tolerance }}

{% endtest %}

{#- Divide without failing on a zero or null denominator: returns null instead.
    Used for every rate in the marts, so one rule decides what "no data" means. -#}
{% macro safe_divide(numerator, denominator) -%}
    case
        when {{ denominator }} is null or {{ denominator }} = 0 then null
        else cast({{ numerator }} as double) / {{ denominator }}
    end
{%- endmacro %}

{#- Personal data that customers typed into free text: web links, email addresses, Brazilian tax ids (CPF and CNPJ),
    phone numbers and any other run of six or more digits (order, invoice and tracking numbers). Each match becomes a
    labelled placeholder, so a reader still sees that something was there. The patterns are listed once here and used
    by the model and by the test that proves nothing is left. -#}
{% macro pii_patterns() -%}
    {{ return([
        ('link', '(https?://|www\\.)[^ ]+'),
        ('email', '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'),
        ('tax_id', '[0-9]{2,3}\\.?[0-9]{3}\\.?[0-9]{3}[-/.]?[0-9]{2,6}'),
        ('phone', '\\(?[0-9]{2}\\)? ?9?[0-9]{4}[- ]?[0-9]{4}'),
        ('number', '[0-9]{6,}'),
    ]) }}
{%- endmacro %}

{% macro redact_pii(text) -%}
    {%- set ns = namespace(sql=text) -%}
    {%- for name, pattern in pii_patterns() -%}
        {%- set ns.sql = "regexp_replace(" ~ ns.sql ~ ", '" ~ pattern ~ "', '[" ~ name ~ "]', 'g')" -%}
    {%- endfor -%}
    {{ ns.sql }}
{%- endmacro %}

{% macro count_pii(text) -%}
    {%- for name, pattern in pii_patterns() -%}
        len(regexp_extract_all(coalesce({{ text }}, ''), '{{ pattern }}')){{ " + " if not loop.last }}
    {%- endfor -%}
{%- endmacro %}

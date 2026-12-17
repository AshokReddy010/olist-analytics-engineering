import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useState } from "react";

export interface ColumnMeta { numeric?: boolean }

interface Props<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  /** Server-side sorting: the table shows the arrow and calls back instead of sorting locally. */
  sort?: { id: string; desc: boolean; onChange: (id: string, desc: boolean) => void; sortable: string[] };
  onRowClick?: (row: T) => void;
  caption?: string;
  rowLabel?: (row: T) => string;
}

/** TanStack Table with accessible headers; sorts locally unless the page passes server-side sort state. */
export function DataTable<T>({ data, columns, sort, onRowClick, caption, rowLabel }: Props<T>) {
  const [local, setLocal] = useState<SortingState>([]);
  // TanStack Table manages its own memoisation; the React Compiler skips this component, which is intended.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data, columns, getCoreRowModel: getCoreRowModel(),
    ...(sort ? { manualSorting: true, state: { sorting: [{ id: sort.id, desc: sort.desc }] } }
      : { getSortedRowModel: getSortedRowModel(), state: { sorting: local }, onSortingChange: setLocal }),
  });
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="data">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const meta = h.column.columnDef.meta as ColumnMeta | undefined;
                const canSort = sort ? sort.sortable.includes(h.column.id) : h.column.getCanSort();
                const dir = sort ? (sort.id === h.column.id ? (sort.desc ? "desc" : "asc") : false) : h.column.getIsSorted();
                const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
                const content = flexRender(h.column.columnDef.header, h.getContext());
                return (
                  <th key={h.id} className={meta?.numeric ? "num" : undefined} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined} scope="col">
                    {canSort ? (
                      <button type="button" onClick={() => {
                        if (sort) sort.onChange(h.column.id, sort.id === h.column.id ? !sort.desc : true);
                        else h.column.toggleSorting();
                      }}>
                        {content}<Icon size={12} aria-hidden style={{ opacity: dir ? 1 : 0.35 }} />
                      </button>
                    ) : content}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((r) => (
            <tr key={r.id} className={onRowClick ? "clickable" : undefined} tabIndex={onRowClick ? 0 : undefined}
              aria-label={onRowClick && rowLabel ? rowLabel(r.original) : undefined}
              onClick={onRowClick ? () => onRowClick(r.original) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRowClick(r.original); } } : undefined}>
              {r.getVisibleCells().map((c) => {
                const meta = c.column.columnDef.meta as ColumnMeta | undefined;
                return <td key={c.id} className={meta?.numeric ? "num" : undefined}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (offset: number) => void }) {
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, total);
  return (
    <div className="pager">
      <span className="tabular">{from.toLocaleString("en-US")}–{to.toLocaleString("en-US")} of {total.toLocaleString("en-US")}</span>
      <span className="filters">
        <button type="button" className="btn" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</button>
        <button type="button" className="btn" disabled={to >= total} onClick={() => onChange(offset + limit)}>Next</button>
      </span>
    </div>
  );
}

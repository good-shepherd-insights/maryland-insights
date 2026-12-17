// A table block in a Portable Text body (Sanity type "table"):
//   { _type: "table", _key, caption?, headerRow?, headerColumn?, rows: [{ _type: "tableRow", _key, cells: string[] }] }
// rows/cells follow the shape of Sanity's official @sanity/table plugin, so the plugin's editor can be added later
// without changing any data. headerRow is on unless set to false; headerColumn is off unless set to true.
//
// Output: a labelled, keyboard-focusable region that scrolls sideways on phones (WCAG 2.1.1, the same pattern as
// ScrollTable.astro), holding a semantic <table> with <caption>, <thead>/<th scope="col"> and, when asked,
// <th scope="row">. Cell text is escaped; columns whose body cells are all numbers are right-aligned.

export type TableRow = { _key?: string; cells?: unknown[] };
export type TableValue = {
  _key?: string;
  caption?: string;
  headerRow?: boolean;
  headerColumn?: boolean;
  rows?: TableRow[];
};

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const cellText = (cell: unknown) => (cell === null || cell === undefined ? "" : String(cell)).trim();

// "$15.00", "1,250", "-3.5%" and "12" count as numbers; anything with words does not.
const NUMBER = /^[-+−]?[$€£]?\s?\d[\d,]*(\.\d+)?\s?%?$/;

export function renderTable(value: TableValue | null | undefined): string {
  const rows = (value?.rows ?? [])
    .map((row) => (Array.isArray(row?.cells) ? row.cells.map(cellText) : []))
    .filter((cells) => cells.some(Boolean));
  if (rows.length === 0) return "";

  const width = Math.max(...rows.map((cells) => cells.length));
  const grid = rows.map((cells) => [...cells, ...Array(width - cells.length).fill("")]);
  const headerRow = value?.headerRow !== false && grid.length > 1;
  const headerColumn = value?.headerColumn === true;
  const head = headerRow ? grid[0] : null;
  const body = headerRow ? grid.slice(1) : grid;

  const numeric = Array.from({ length: width }, (_, col) => {
    if (headerColumn && col === 0) return false;
    const values = body.map((cells) => cells[col]).filter(Boolean);
    return values.length > 0 && values.every((v) => NUMBER.test(v));
  });
  const num = (col: number) => (numeric[col] ? ' class="bp-num"' : "");

  const id = `table-${String(value?._key ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "x"}`;
  const caption = cellText(value?.caption);
  const label = caption
    ? `aria-labelledby="${id}"`
    : `aria-label="${escape(head ? `Table: ${head.filter(Boolean).join(", ")}` : "Table")}"`;

  const thead = head
    ? `<thead><tr>${head
        .map((text, col) =>
          text || !(headerColumn && col === 0) ? `<th scope="col"${num(col)}>${escape(text)}</th>` : "<td></td>",
        )
        .join("")}</tr></thead>`
    : "";
  const tbody = `<tbody>${body
    .map(
      (cells) =>
        `<tr>${cells
          .map((text, col) =>
            headerColumn && col === 0 ? `<th scope="row">${escape(text)}</th>` : `<td${num(col)}>${escape(text)}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("")}</tbody>`;

  return `<div class="bp-table" role="region" tabindex="0" ${label}><table>${
    caption ? `<caption id="${id}">${escape(caption)}</caption>` : ""
  }${thead}${tbody}</table></div>`;
}

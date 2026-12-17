export const MAX_IMPORT_ROWS = 500;

/** Shared with the server, which checks again. */
export const emailPattern = /^(?!\.)(?!.*\.\.)[\w'+.-]*[\w+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;

export type EmployeeRow = { full_name: string; employee_id: string | null; email: string | null };
/** `email` is null for archived employees, whose email is free to use again. `where` finishes a sentence, such as "an archived employee in Website". */
export type ExistingEmployee = EmployeeRow & { where: string };
export type ImportRow = EmployeeRow & {
  line: number;
  /** The row cannot be added. */
  error?: string;
  /** The row can be added, but may be a duplicate. */
  warning?: string;
};

/** Trims, and turns any run of spaces or line breaks into one space. */
export function tidy(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

/** Two names or employee IDs with the same key are treated as the same. */
export function matchKey(text: string) {
  return tidy(text).normalize("NFKC").toLowerCase();
}

/** Splits delimited text into cells, following the usual CSV quoting rules. */
function parseCells(text: string, delimiter: string) {
  const rows: { line: number; cells: string[] }[] = [];
  let line = 1;
  let row = { line, cells: [] as string[] };
  let cell = "";

  const endCell = () => {
    row.cells.push(tidy(cell));
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && cell.trim() === "") {
      // A quote opens a quoted cell only if it is closed again before a
      // delimiter or line end. Otherwise it is an ordinary character.
      const quoted = /^"((?:[^"]|"")*)"[^\S\r\n]*(?=[\r\n]|$|[,;\t])/.exec(text.slice(i));
      if (quoted) {
        cell = quoted[1].replaceAll('""', '"');
        line += quoted[0].split("\n").length - 1;
        i += quoted[0].length - 1;
        continue;
      }
    }
    if (char === delimiter) {
      endCell();
    } else if (char === "\n") {
      endCell();
      rows.push(row);
      line += 1;
      row = { line, cells: [] };
    } else {
      cell += char;
    }
  }
  endCell();
  rows.push(row);
  return rows.filter(({ cells }) => cells.some((value) => value !== ""));
}

function delimiterOf(text: string) {
  if (text.includes("\t")) return "\t"; // Copied from a spreadsheet.
  return !text.includes(",") && text.includes(";") ? ";" : ",";
}

const nameHeadings = ["name", "full name", "employee name", "employee"];
const idHeadings = ["employee id", "employee no", "employee number", "employee code", "emp id", "emp no", "staff id", "id"];
const emailHeadings = ["email", "e-mail", "email address", "email id", "mail"];
const headingKey = (cell: string) => matchKey(cell.replace(/[._]/g, " "));

/**
 * Reads "name" or "employee ID, name" lines, each with an optional email at the
 * end, or a CSV file. If the first row has a name heading, columns are found by
 * heading and others are ignored.
 */
export function parseEmployees(text: string): (EmployeeRow & { line: number; error?: string })[] {
  const normalised = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const rows = parseCells(normalised, delimiterOf(normalised));

  const headings = rows[0]?.cells.map(headingKey) ?? [];
  const nameColumn = headings.findIndex((heading) => nameHeadings.includes(heading));
  const idColumn = headings.findIndex((heading) => idHeadings.includes(heading));
  const emailColumn = headings.findIndex((heading) => emailHeadings.includes(heading));
  const hasHeadings = nameColumn !== -1;

  return rows.slice(hasHeadings ? 1 : 0).map(({ line, cells }) => {
    let name: string;
    let id: string;
    let email: string;
    let error: string | undefined;
    if (hasHeadings) {
      name = cells[nameColumn] ?? "";
      id = cells[idColumn] ?? "";
      email = cells[emailColumn] ?? "";
    } else {
      // Spreadsheets often leave empty cells at the end of a row.
      const filled = cells.slice(0, cells.findLastIndex((cell) => cell !== "") + 1);
      email = filled.length > 1 && filled[filled.length - 1].includes("@") ? filled.pop()! : "";
      name = filled.length === 1 ? filled[0] : (filled[1] ?? "");
      id = filled.length === 1 ? "" : filled[0];
      if (filled.length > 2) error = "Too many columns. Use an employee ID, a name and an email.";
    }
    if (!error) {
      if (!name) error = "No name on this line.";
      else if (!/\p{L}/u.test(name)) error = "The name has no letters. Put the employee ID first, then the name.";
      else if (name.length > 120) error = "The name is longer than 120 characters.";
      else if (id.length > 40) error = "The employee ID is longer than 40 characters.";
      else if (email && (email.length > 254 || !emailPattern.test(email))) error = "The email is not valid.";
    }
    return { line, full_name: name, employee_id: id || null, email: email.toLowerCase() || null, error };
  });
}

/** Marks rows that clash with, or look like, existing employees or earlier rows. */
export function checkEmployees(
  parsed: ReturnType<typeof parseEmployees>,
  existing: ExistingEmployee[],
): ImportRow[] {
  const ids = new Map<string, string>();
  const names = new Map<string, string>();
  const emails = new Map<string, string>();
  const remember = (employee: EmployeeRow, where: string) => {
    if (employee.employee_id) ids.set(matchKey(employee.employee_id), `${where} (${employee.full_name})`);
    if (employee.email) emails.set(employee.email, `${where} (${employee.full_name})`);
    names.set(matchKey(employee.full_name), where);
  };
  for (const employee of existing) remember(employee, employee.where);

  return parsed.map((row) => {
    if (row.error) return row;
    const sameId = row.employee_id && ids.get(matchKey(row.employee_id));
    if (sameId) return { ...row, error: `Employee ID already used by ${sameId}.` };
    const sameEmail = row.email && emails.get(row.email);
    if (sameEmail) return { ...row, error: `Email already used by ${sameEmail}.` };
    const sameName = names.get(matchKey(row.full_name));
    remember(row, `line ${row.line}`);
    return sameName ? { ...row, warning: `Same name as ${sameName}.` } : row;
  });
}

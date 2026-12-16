export const MAX_IMPORT_ROWS = 500;

export type StudentRow = { full_name: string; roll_number: string | null };
export type ExistingStudent = StudentRow & { archived: boolean };
export type ImportRow = StudentRow & {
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

/** Two names or roll numbers with the same key are treated as the same. */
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

const nameHeadings = ["name", "full name", "student name", "student"];
const rollHeadings = ["roll", "roll no", "roll number", "roll num", "roll #"];
const headingKey = (cell: string) => matchKey(cell.replace(/[._]/g, " "));

/**
 * Reads "name" or "roll number, name" lines, or a CSV file. If the first row
 * has a name heading, columns are found by heading and others are ignored.
 */
export function parseStudents(text: string): (StudentRow & { line: number; error?: string })[] {
  const normalised = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const rows = parseCells(normalised, delimiterOf(normalised));

  const headings = rows[0]?.cells.map(headingKey) ?? [];
  const nameColumn = headings.findIndex((heading) => nameHeadings.includes(heading));
  const rollColumn = headings.findIndex((heading) => rollHeadings.includes(heading));
  const hasHeadings = nameColumn !== -1;

  return rows.slice(hasHeadings ? 1 : 0).map(({ line, cells }) => {
    let name: string;
    let roll: string;
    let error: string | undefined;
    if (hasHeadings) {
      name = cells[nameColumn] ?? "";
      roll = cells[rollColumn] ?? "";
    } else {
      // Spreadsheets often leave empty cells at the end of a row.
      const filled = cells.slice(0, cells.findLastIndex((cell) => cell !== "") + 1);
      name = filled.length === 1 ? filled[0] : (filled[1] ?? "");
      roll = filled.length === 1 ? "" : filled[0];
      if (filled.length > 2) error = "Too many columns. Use a roll number and a name.";
    }
    if (!error) {
      if (!name) error = "No name on this line.";
      else if (!/\p{L}/u.test(name)) error = "The name has no letters. Put the roll number first, then the name.";
      else if (name.length > 120) error = "The name is longer than 120 characters.";
      else if (roll.length > 40) error = "The roll number is longer than 40 characters.";
    }
    return { line, full_name: name, roll_number: roll || null, error };
  });
}

/** Marks rows that clash with, or look like, existing students or earlier rows. */
export function checkStudents(
  parsed: ReturnType<typeof parseStudents>,
  existing: ExistingStudent[],
): ImportRow[] {
  const rolls = new Map<string, string>();
  const names = new Map<string, string>();
  const remember = (student: StudentRow, where: string) => {
    if (student.roll_number) rolls.set(matchKey(student.roll_number), `${where} (${student.full_name})`);
    names.set(matchKey(student.full_name), where);
  };
  for (const student of existing) {
    remember(student, student.archived ? "an archived student in this class" : "a student in this class");
  }

  return parsed.map((row) => {
    if (row.error) return row;
    const sameRoll = row.roll_number && rolls.get(matchKey(row.roll_number));
    if (sameRoll) return { ...row, error: `Roll number already used by ${sameRoll}.` };
    const sameName = names.get(matchKey(row.full_name));
    remember(row, `line ${row.line}`);
    return sameName ? { ...row, warning: `Same name as ${sameName}.` } : row;
  });
}

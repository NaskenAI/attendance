import { describe, expect, it } from "vitest";
import { checkStudents, parseStudents } from "@/lib/student-import";

/** Rows as [roll number, name], for short expectations. */
const pairs = (text: string) => parseStudents(text).map((row) => [row.roll_number, row.full_name]);

describe("parseStudents", () => {
  it("reads names, and roll numbers with names, in one list", () => {
    expect(pairs("Asha Rao\n102, Vikram Shetty\r\n\r\n  103 ,  Meera   Nair  ")).toEqual([
      [null, "Asha Rao"],
      ["102", "Vikram Shetty"],
      ["103", "Meera Nair"],
    ]);
  });

  it("reads columns pasted from a spreadsheet, even when names contain commas", () => {
    expect(pairs("1RV21\tRao, Asha\n1RV22\tShetty, Vikram\t")).toEqual([
      ["1RV21", "Rao, Asha"],
      ["1RV22", "Shetty, Vikram"],
    ]);
  });

  it("finds columns by heading and ignores the others", () => {
    expect(pairs("﻿Student Name,Email,Roll No.\nAsha Rao,asha@example.com,101\nVikram,,")).toEqual([
      ["101", "Asha Rao"],
      [null, "Vikram"],
    ]);
  });

  it("follows CSV quoting, including line breaks inside a cell", () => {
    expect(pairs('roll number;name\n7;"Rao; ""Ash"" Asha"\n8;"Two\nLines"\n9;Last')).toEqual([
      ["7", 'Rao; "Ash" Asha'],
      ["8", "Two Lines"],
      ["9", "Last"],
    ]);
  });

  it("keeps a stray quote from swallowing the following lines", () => {
    expect(pairs('"Ash" Rao\n"Vik\nMeera')).toEqual([
      [null, '"Ash" Rao'],
      [null, '"Vik'],
      [null, "Meera"],
    ]);
  });

  it("accepts names in other scripts", () => {
    expect(pairs("101, ಆಶಾ ರಾವ್")).toEqual([["101", "ಆಶಾ ರಾವ್"]]);
  });

  it("explains lines it cannot use, with their line numbers", () => {
    const rows = parseStudents(`Asha Rao, 101\n\n101,\n1, a, b\n${"x".repeat(121)}\n${"9".repeat(41)}, Long Roll`);
    expect(rows.map(({ line, error }) => [line, error?.split(".")[0]])).toEqual([
      [1, "The name has no letters"],
      [3, "The name has no letters"],
      [4, "Too many columns"],
      [5, "The name is longer than 120 characters"],
      [6, "The roll number is longer than 40 characters"],
    ]);
  });

  it("returns nothing for blank text or headings alone", () => {
    expect(parseStudents(" \n\n")).toEqual([]);
    expect(parseStudents("roll number,name")).toEqual([]);
  });
});

describe("checkStudents", () => {
  const existing = [
    { full_name: "Asha Rao", roll_number: "A1", archived: false },
    { full_name: "Old Student", roll_number: "A2", archived: true },
  ];
  const check = (text: string) =>
    checkStudents(parseStudents(text), existing).map(({ error, warning }) => error ?? warning ?? "ok");

  it("blocks used roll numbers and warns about repeated names", () => {
    expect(check("a1, New Person\nA2, Another\n5, asha  RAO\nOld student\n6, Fresh\n6, Other\n7, fresh")).toEqual([
      "Roll number already used by a student in this class (Asha Rao).",
      "Roll number already used by an archived student in this class (Old Student).",
      "Same name as a student in this class.",
      "Same name as an archived student in this class.",
      "ok",
      "Roll number already used by line 5 (Fresh).",
      "Same name as line 5.",
    ]);
  });
});

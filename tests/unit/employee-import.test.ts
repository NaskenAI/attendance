import { describe, expect, it } from "vitest";
import { checkEmployees, parseEmployees } from "@/lib/employee-import";

/** Rows as [employee ID, name], for short expectations. */
const pairs = (text: string) => parseEmployees(text).map((row) => [row.employee_id, row.full_name]);

describe("parseEmployees", () => {
  it("reads names, and employee IDs with names, in one list", () => {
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
    expect(pairs("﻿Employee Name,Email,Employee No.\nAsha Rao,asha@example.com,101\nVikram,,")).toEqual([
      ["101", "Asha Rao"],
      [null, "Vikram"],
    ]);
  });

  it("reads an email by heading, or at the end of a line, in lower case", () => {
    const emails = (text: string) => parseEmployees(text).map((row) => [row.employee_id, row.full_name, row.email, row.error]);
    expect(emails("Name,E-mail\nAsha Rao,ASHA@Example.com\nVikram,")).toEqual([
      [null, "Asha Rao", "asha@example.com", undefined],
      [null, "Vikram", null, undefined],
    ]);
    expect(emails("101, Asha Rao, asha@example.com\nVikram, v@example.com\nMeera, not@valid")).toEqual([
      ["101", "Asha Rao", "asha@example.com", undefined],
      [null, "Vikram", "v@example.com", undefined],
      [null, "Meera", "not@valid", "The email is not valid."],
    ]);
  });

  it("follows CSV quoting, including line breaks inside a cell", () => {
    expect(pairs('employee ID;name\n7;"Rao; ""Ash"" Asha"\n8;"Two\nLines"\n9;Last')).toEqual([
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
    const rows = parseEmployees(`Asha Rao, 101\n\n101,\n1, a, b\n${"x".repeat(121)}\n${"9".repeat(41)}, Long Roll`);
    expect(rows.map(({ line, error }) => [line, error?.split(".")[0]])).toEqual([
      [1, "The name has no letters"],
      [3, "The name has no letters"],
      [4, "Too many columns"],
      [5, "The name is longer than 120 characters"],
      [6, "The employee ID is longer than 40 characters"],
    ]);
  });

  it("returns nothing for blank text or headings alone", () => {
    expect(parseEmployees(" \n\n")).toEqual([]);
    expect(parseEmployees("employee ID,name")).toEqual([]);
  });
});

describe("checkEmployees", () => {
  const existing = [
    { full_name: "Asha Rao", employee_id: "A1", email: "asha@example.com", where: "an employee in this project" },
    { full_name: "Old Employee", employee_id: "A2", email: null, where: "an archived employee in Website" },
  ];
  const check = (text: string) =>
    checkEmployees(parseEmployees(text), existing).map(({ error, warning }) => error ?? warning ?? "ok");

  it("blocks used employee IDs and warns about repeated names", () => {
    expect(check("a1, New Person\nA2, Another\n5, asha  RAO\nOld employee\n6, Fresh\n6, Other\n7, fresh")).toEqual([
      "Employee ID already used by an employee in this project (Asha Rao).",
      "Employee ID already used by an archived employee in Website (Old Employee).",
      "Same name as an employee in this project.",
      "Same name as an archived employee in Website.",
      "ok",
      "Employee ID already used by line 5 (Fresh).",
      "Same name as line 5.",
    ]);
  });

  it("blocks emails that another active employee or an earlier line has", () => {
    expect(check("One, Asha@example.com\nTwo, two@example.com\nThree, two@example.com")).toEqual([
      "Email already used by an employee in this project (Asha Rao).",
      "ok",
      "Email already used by line 2 (Two).",
    ]);
  });
});

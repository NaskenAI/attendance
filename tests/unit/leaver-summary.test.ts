import { crc32, inflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { toCsv } from "@/lib/export";
import { summaryTables, type LeaverSummary } from "@/lib/leaver-summary";
import { makeZip } from "@/lib/zip";

vi.mock("server-only", () => ({}));

/** Reads a zip as an unzip tool would: from the central directory at the end. */
function unzip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: Record<string, string> = {};
  for (let n = 0; n < count; n++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const sum = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = zip.subarray(start, start + view.getUint32(local + 18, true));
    const data = method === 8 ? inflateRawSync(raw) : raw;
    expect(data.length).toBe(size);
    expect(crc32(data)).toBe(sum);
    files[name] = new TextDecoder().decode(data);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

const summary: LeaverSummary = {
  person: {
    id: "1", name: "Asha Example", employee_id: "E-1", email: "asha@example.com", phone: null, start_date: "2026-01-05",
    last_day: "2026-11-30", erased: false, status: "archived", github: "asha-example", note: null,
  },
  records: [{ project_id: "p", project: "Maps", from: "2026-01-05", to: "2026-11-30", moved: false, attendance: { expected: 40, attended: 36, percent: 90 } }],
  roles: [{ action: "access.granted", at: "2026-03-01T10:00:00Z", project: "Maps", level: "view" }],
  hours: [
    { project: "Maps", month: "2026-10", hours: 120.5 },
    { project: "Personal", month: "2026-11", hours: 3.25 },
  ],
  weekly_reports: [{ project: "Maps", week_start: "2026-11-23", status: "submitted", submitted_at: "2026-11-30T09:00:00Z", late: false }],
  pull_requests: [],
  review_requests: [],
  emails: [{ direction: "to them", at: "2026-11-02T08:00:00Z", subject: "=SUM(A1)", project: "Maps" }],
  files: [],
};

describe("the leaver summary", () => {
  it("has a table for each part, with totals for hours", () => {
    const tables = summaryTables(summary);
    expect(tables.map(({ name }) => name)).toEqual(["person", "projects", "roles", "hours", "weekly-reports", "pull-requests", "review-requests", "emails", "open-work-items", "blockers-raised", "files"]);
    expect(tables.find(({ name }) => name === "projects")?.table.rows).toEqual([["Maps", "2026-01-05", "2026-11-30", 40, 36, 90]]);
    expect(tables.find(({ name }) => name === "hours")?.table.footer).toEqual([["Total", null, 123.75]]);
    expect(tables.find(({ name }) => name === "roles")?.table.rows).toEqual([["2026-03-01", "Access given: View", "Maps"]]);
  });

  it("goes into a zip that unzip tools read, one CSV file for each part", () => {
    const files = summaryTables(summary).map(({ name, table }) => ({ name: `Asha Example/${name}.csv`, data: new TextEncoder().encode(toCsv(table)) }));
    const contents = unzip(makeZip(files, new Date("2026-12-18T10:00:00Z")));
    expect(Object.keys(contents)).toHaveLength(11);
    expect(contents["Asha Example/projects.csv"]).toContain("Maps,2026-01-05,2026-11-30,40,36,90");
    // A spreadsheet must not run what someone wrote as a formula.
    expect(contents["Asha Example/emails.csv"]).toContain("'=SUM(A1)");
  });

  it("keeps names in any script", () => {
    const contents = unzip(makeZip([{ name: "आशा/person.csv", data: new TextEncoder().encode("नमस्ते") }]));
    expect(contents).toEqual({ "आशा/person.csv": "नमस्ते" });
  });
});

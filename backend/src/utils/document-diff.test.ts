import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { describeFileChanges } from "./document-diff.js";

describe("document change summaries", () => {
  it("reports added and removed text in TXT files", async () => {
    const summary = await describeFileChanges("notes.txt", Buffer.from("old phrase"), Buffer.from("new phrase"));
    expect(summary).toContain("Қосылды");
    expect(summary).toContain("Өшірілді");
    expect(summary).toContain("new");
    expect(summary).toContain("old");
  });

  it("reports the cell address and values changed in XLSX files", async () => {
    const previous = new ExcelJS.Workbook();
    previous.addWorksheet("Жұмыс").getCell("A1").value = "Бұрынғы";
    const next = new ExcelJS.Workbook();
    next.addWorksheet("Жұмыс").getCell("A1").value = "Жаңа";
    const [before, after] = await Promise.all([previous.xlsx.writeBuffer(), next.xlsx.writeBuffer()]);

    const summary = await describeFileChanges("есеп.xlsx", Buffer.from(before), Buffer.from(after));
    expect(summary).toContain("Жұмыс!A1");
    expect(summary).toContain("Бұрынғы");
    expect(summary).toContain("Жаңа");
  });
});

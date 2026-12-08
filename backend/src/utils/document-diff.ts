import { diffWords } from "diff";
import ExcelJS from "exceljs";
import mammoth from "mammoth";

type Change = { added?: boolean; removed?: boolean; value: string };

function summarize(changes: Change[]) {
  const added = changes.filter(change => change.added).map(change => change.value.trim()).filter(Boolean).join(" ");
  const removed = changes.filter(change => change.removed).map(change => change.value.trim()).filter(Boolean).join(" ");
  if (!added && !removed) return "Құжаттың байттары өзгерді; мәтіндік айырмашылық анықталмады.";
  const parts = [
    added ? `Қосылды: «${added.slice(0, 600)}»` : "",
    removed ? `Өшірілді: «${removed.slice(0, 600)}»` : ""
  ].filter(Boolean);
  return parts.join(". ").slice(0, 1400);
}

async function docxText(buffer: Buffer) {
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

async function workbookCells(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const cells = new Map<string, string>();
  workbook.eachSheet(sheet => {
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
        const address = cell.address || `${rowNumber}:${columnNumber}`;
        const value = typeof cell.value === "object" && cell.value !== null && "text" in cell.value
          ? String(cell.value.text)
          : cell.text || String(cell.value ?? "");
        cells.set(`${sheet.name}!${address}`, value);
      });
    });
  });
  return cells;
}

export async function describeFileChanges(fileName: string, before: Buffer, after: Buffer) {
  const extension = fileName.toLowerCase().split(".").pop();
  if (extension === "txt") return summarize(diffWords(before.toString("utf8"), after.toString("utf8")));
  if (extension === "docx") return summarize(diffWords(await docxText(before), await docxText(after)));
  if (extension === "xlsx" || extension === "xls") {
    try {
      const [oldCells, newCells] = await Promise.all([workbookCells(before), workbookCells(after)]);
      const changed = [...new Set([...oldCells.keys(), ...newCells.keys()])]
        .filter(address => oldCells.get(address) !== newCells.get(address))
        .map(address => `${address}: ${oldCells.get(address) || "∅"} → ${newCells.get(address) || "∅"}`);
      return changed.length ? `Өзгерген ұяшықтар: ${changed.slice(0, 30).join("; ")}`.slice(0, 1400) : "Кесте байттары өзгерді; ұяшық айырмашылығы анықталмады.";
    } catch {
      return "Кесте байттары өзгерді; ұяшықтарды салыстыру мүмкін болмады.";
    }
  }
  return "Файл байттары өзгерді; бұл файл түрі үшін мәтіндік diff қолжетімсіз.";
}

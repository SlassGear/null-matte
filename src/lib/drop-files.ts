import type { DragEvent as ReactDragEvent } from "react";
import { pickedFrom, type Picked } from "@/engine/import-plan";

const entryLimit = 3000;

function fileOf(entry: FileSystemFileEntry) {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject));
}
function readBatch(reader: FileSystemDirectoryReader) {
  return new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
}

async function walk(entry: FileSystemEntry, prefix: string, out: Picked[]) {
  if (out.length >= entryLimit) return;
  const path = prefix + entry.name;
  if (entry.isFile) {
    out.push({ file: await fileOf(entry as FileSystemFileEntry), path });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns folders in batches; an empty batch means the end.
  for (let batch = await readBatch(reader); batch.length; batch = await readBatch(reader)) {
    for (const child of batch) await walk(child, path + "/", out);
  }
}

/**
 * Files from a drop, walking into dropped folders. Entries must be taken while the drop
 * event is still being dispatched, so call this synchronously from the handler.
 */
export function picksFromDrop(data: DataTransfer): Promise<Picked[]> {
  const items = Array.from(data.items ?? []).filter(item => item.kind === "file");
  const entries = items.map(item => item.webkitGetAsEntry?.() ?? null);
  const plain = pickedFrom(data.files);
  if (!entries.length || entries.some(e => !e) || entries.every(e => e!.isFile)) return Promise.resolve(plain);
  return (async () => {
    const out: Picked[] = [];
    for (const entry of entries) await walk(entry!, "", out);
    return out;
  })();
}

export function hasFiles(event: DragEvent | ReactDragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

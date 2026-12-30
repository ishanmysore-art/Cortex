import { createIsomorphicCanvasFactory, getDocumentProxy } from "unpdf";
import { readPage, type PageReading } from "@/lib/documents/read-page";

/** Less text than this on a page usually means the page is a picture: a scan, or handwriting. */
const MIN_PAGE_CHARS = 200;
/** Past this many, a document's remaining pages keep the text the file carries. */
const MAX_PICTURED_PAGES = 400;
/** Wide enough to tell a subscript from a speck. */
const PICTURE_WIDTH = 1_400;

export type SourcePage = {
  page: number;
  charStart: number;
  charEnd: number;
};

export type ExtractedDocument = {
  text: string;
  pages: SourcePage[];
  /** What reading pages from their pictures used, when any were. */
  usage?: PageReading["usage"];
};

export async function extractTextFromFile(file: File): Promise<string> {
  return (await extractDocumentFromFile(file)).text;
}

export async function extractDocumentFromFile(file: File): Promise<ExtractedDocument> {
  const fileType = file.type;
  const fileName = file.name.toLowerCase();

  if (fileType === "application/pdf" || fileName.endsWith(".pdf")) {
    return extractDocumentFromPDF(file);
  } else if (
    fileType === "text/plain" ||
    fileType === "text/markdown" ||
    fileName.endsWith(".md") ||
    fileName.endsWith(".txt")
  ) {
    const text = (await file.text()).replaceAll("\u0000", "");
    return {
      text,
      pages: [{ page: 1, charStart: 0, charEnd: text.length }],
    };
  }

  throw new Error(`Unsupported file type: ${fileType || fileName}`);
}

type PdfPage = Awaited<ReturnType<Awaited<ReturnType<typeof getDocumentProxy>>["getPage"]>>;

async function extractDocumentFromPDF(file: File): Promise<ExtractedDocument> {
  const CanvasFactory = await createIsomorphicCanvasFactory(() => import("@napi-rs/canvas"));
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), { CanvasFactory, verbosity: 0 });
  const usage: PageReading["usage"] = [];
  try {
    const carried: Array<{ page: PdfPage; text: string; fonts: string[] }> = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      carried.push({ page, ...(await carriedText(page)) });
    }
    const pictured = new Set(carried.filter(({ text, fonts }) => needsPicture(text, fonts)).slice(0, MAX_PICTURED_PAGES));
    const texts = await Promise.all(
      carried.map(async (entry) => {
        if (!pictured.has(entry)) return joinLines(entry.text);
        const reading = await readPage(() => drawPage(entry.page, new CanvasFactory()), entry.text.trim().length < MIN_PAGE_CHARS);
        if (reading) usage.push(...reading.usage);
        return reading ? reading.text : joinLines(entry.text);
      }),
    );
    // Everything looked blank, so what little the file carries is all there is.
    const kept = texts.some((text) => text.trim()) ? texts : carried.map(({ text }) => joinLines(text));

    const pages: SourcePage[] = [];
    let offset = 0;
    kept.forEach((text, index) => {
      pages.push({ page: index + 1, charStart: offset, charEnd: offset + text.length });
      offset += text.length + 2;
    });
    return { text: kept.join("\n\n"), pages, usage };
  } finally {
    await pdf.destroy();
  }
}

async function carriedText(page: PdfPage) {
  const content = await page.getTextContent();
  // Loads the page's fonts, whose names are the surest sign of mathematics.
  await page.getOperatorList();
  const fonts = new Set<string>();
  let text = "";
  for (const item of content.items) {
    if (!("str" in item)) continue;
    text += item.str + (item.hasEOL ? "\n" : "");
    if (page.commonObjs.has(item.fontName)) fonts.add(String(page.commonObjs.get(item.fontName)?.name ?? ""));
  }
  return { text, fonts: [...fonts] };
}

const MATH_FONT = /math|symbol|euclid|(?:MI|SY|EX|MIT|SYT|EXA|MSAM|MSBM|EUFM|BSY)\d*(?:-|$)/i;
const MATH_CHARACTER = /[\u0370-\u03ff\u2061-\u2064\u2190-\u22ff\u27c0-\u2aff\ue000-\uf8ff\u{1d400}-\u{1d7ff}]/gu;

/**
 * Whether the text a PDF carries for a page cannot be trusted to say what the
 * page shows. Formulas lose their layout and often their symbols, and a scan
 * or handwritten page carries almost nothing.
 */
export function needsPicture(text: string, fonts: string[]) {
  return (
    text.trim().length < MIN_PAGE_CHARS ||
     
    /[\u0000-\u0008]/.test(text) ||
    fonts.some((font) => MATH_FONT.test(font)) ||
    (text.match(MATH_CHARACTER)?.length ?? 0) >= 3
  );
}

async function drawPage(page: PdfPage, factory: InstanceType<Awaited<ReturnType<typeof createIsomorphicCanvasFactory>>>) {
  const viewport = page.getViewport({ scale: PICTURE_WIDTH / page.getViewport({ scale: 1 }).width });
  const { canvas, context } = factory.create(viewport.width, viewport.height);
  // Typed for a browser; here both come from @napi-rs/canvas.
  await page.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<PdfPage["render"]>[0]).promise;
  const picture = await (canvas as unknown as { encode(type: "png"): Promise<Uint8Array> }).encode("png");
  page.cleanup();
  return picture;
}

/** Joins lines that were only broken to fit the page, keeping real breaks. */
export function joinLines(text: string) {
  // Postgres cannot store these, and nobody can read them.
   
  const lines = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").split(/\r?\n/).map((line) => line.trim());
  const lengths = lines.filter(Boolean).map((line) => line.length).sort((a, b) => a - b);
  const full = (lengths[Math.floor(lengths.length * 0.8)] ?? 0) * 0.7;
  let joined = "";
  lines.forEach((line, n) => {
    const previous = lines[n - 1];
    if (n === 0) joined = line;
    else if (!line || !previous || previous.length < full || /^(?:[-*•–]|\(?\w{1,3}[.)])\s/.test(line)) joined += `\n${line}`;
    else if (/\p{Ll}-$/u.test(previous) && /^\p{Ll}/u.test(line)) joined = joined.slice(0, -1) + line;
    else joined += ` ${line}`;
  });
  return joined.replace(/\n{3,}/g, "\n\n").trim();
}

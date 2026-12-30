/** Something a document says, with the words that show it. */
export type DigestPoint = { text: string; quote: string; page: number | null };

export type Digest = {
  summary: string;
  points: DigestPoint[];
  /** Too long to read whole; passages were taken evenly from start to end. */
  partial: boolean;
};

export type DigestedDocument = { id: string; title: string; digest: Digest };

export const CONNECTION_KINDS = ["agrees", "disagrees", "builds_on", "same_subject"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** A passage a statement rests on. `id` is what statements refer to. */
export type SynthesisPoint = DigestPoint & { id: string; documentId: string };

export type Synthesis = {
  overview: Array<{ text: string; points: string[] }>;
  themes: Array<{ title: string; text: string; points: string[] }>;
  connections: Array<{ from: string; to: string; kind: ConnectionKind; text: string; points: string[] }>;
  points: SynthesisPoint[];
  /** Documents that could be read, and so were considered. */
  documentCount: number;
};

export type FolderStatus = "adding" | "waiting" | "working" | "ready" | "failed";

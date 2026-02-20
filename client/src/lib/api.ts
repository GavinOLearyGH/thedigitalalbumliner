export type Tone = 'Warm & Nostalgic' | 'More Journalistic' | 'Minimal';
export type OutputLength = 'Short' | 'Medium' | 'Long';

export interface LookupCandidate {
  id: string;
  title: string;
  artistCredit: string;
  firstReleaseDate?: string;
  country?: string;
  disambiguation?: string;
}

export interface LookupResponse {
  candidates: LookupCandidate[];
  sources: string[];
}

export interface GenerateRequest {
  artist: string;
  album: string;
  year?: string;
  edition?: string;
  tracklist?: string[];
  timestamps?: Record<string, string[]>;
  tone: Tone;
  length: OutputLength;
  useLookups?: boolean;
  chosenCandidateId?: string;
}

export interface GenerateResponse {
  level1: string;
  level2: string;
  exports: {
    level1Txt: string;
    level2Txt: string;
    combinedTxt: string;
    pdfMarkdown: string;
    lrc: string;
  };
  metadata?: {
    canonicalTitle?: string;
    canonicalArtist?: string;
    firstReleaseDate?: string;
    tracklist?: string[];
    coverArtUrl?: string;
    sourcesUsed: string[];
    warnings?: string[];
  };
}

async function request<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || 'Request failed');
  }
  return res.json() as Promise<T>;
}

export function lookupAlbum(artist: string, album: string) {
  return request<LookupResponse>('/api/lookup', { artist, album });
}

export function generateLiner(payload: GenerateRequest) {
  return request<GenerateResponse>('/api/generate-liner', payload);
}

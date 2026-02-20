import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import OpenAI from 'openai';
import { z } from 'zod';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT || 3000);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const USER_AGENT = process.env.MUSIC_LOOKUP_USER_AGENT || 'DigitalLinerNotesMVP/1.0 (contact: admin@example.com)';
const WIKIPEDIA_USER_AGENT = process.env.WIKIPEDIA_USER_AGENT;

if (!OPENAI_API_KEY) {
  throw new Error('OPENAI_API_KEY is required');
}

const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

type CacheItem<T> = { value: T; expiresAt: number; touchedAt: number };
class LruTtlCache<T> {
  private map = new Map<string, CacheItem<T>>();
  constructor(private readonly maxSize: number, private readonly ttlMs: number) {}
  get(key: string): T | undefined {
    const item = this.map.get(key);
    if (!item) return undefined;
    if (Date.now() > item.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    item.touchedAt = Date.now();
    return item.value;
  }
  set(key: string, value: T) {
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs, touchedAt: Date.now() });
    if (this.map.size > this.maxSize) {
      const oldest = [...this.map.entries()].sort((a, b) => a[1].touchedAt - b[1].touchedAt)[0]?.[0];
      if (oldest) this.map.delete(oldest);
    }
  }
}

const lookupCache = new LruTtlCache<LookupResult>(50, 24 * 60 * 60 * 1000);
const detailsCache = new LruTtlCache<CanonicalMetadata>(50, 24 * 60 * 60 * 1000);

const ipHits = new Map<string, number[]>();
app.use((req, res, next) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter((ts) => now - ts < 60_000);
  if (hits.length >= 10) {
    res.status(429).json({ error: 'Rate limit exceeded: 10 requests per minute.' });
    return;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  next();
});

type Candidate = {
  id: string;
  title: string;
  artistCredit: string;
  firstReleaseDate?: string;
  country?: string;
  disambiguation?: string;
};

type LookupResult = { candidates: Candidate[]; sources: string[] };
type CanonicalMetadata = {
  canonicalTitle?: string;
  canonicalArtist?: string;
  firstReleaseDate?: string;
  tracklist?: string[];
  coverArtUrl?: string;
  sourcesUsed: string[];
  wikiSnippet?: string;
  chosenReleaseId?: string;
};

const lookupSchema = z.object({ artist: z.string().min(1), album: z.string().min(1) });
const generateSchema = z.object({
  artist: z.string().min(1),
  album: z.string().min(1),
  year: z.string().optional(),
  edition: z.string().optional(),
  tracklist: z.array(z.string()).optional(),
  timestamps: z.record(z.array(z.string())).optional(),
  tone: z.enum(['Warm & Nostalgic', 'More Journalistic', 'Minimal']),
  length: z.enum(['Short', 'Medium', 'Long']),
  useLookups: z.boolean().optional(),
  chosenCandidateId: z.string().optional()
});

function normalize(text: string) {
  return text.trim().toLowerCase();
}

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers } });
  if (!res.ok) {
    throw new Error(`External lookup failed (${res.status})`);
  }
  return res.json();
}

async function lookupMusicBrainz(artist: string, album: string): Promise<LookupResult> {
  const cacheKey = `${normalize(artist)}::${normalize(album)}`;
  const cached = lookupCache.get(cacheKey);
  if (cached) return cached;

  const query = encodeURIComponent(`artist:${artist} AND releasegroup:${album}`);
  const url = `https://musicbrainz.org/ws/2/release-group/?query=${query}&fmt=json&limit=5`;
  const json = await fetchJson(url);
  const groups = (json['release-groups'] || []) as Array<Record<string, any>>;

  const candidates: Candidate[] = groups.slice(0, 5).map((g) => ({
    id: g.id,
    title: g.title,
    artistCredit: (g['artist-credit'] || []).map((a: any) => a.name).join(', ') || artist,
    firstReleaseDate: g['first-release-date'],
    disambiguation: g.disambiguation
  }));

  const result = { candidates, sources: [url] };
  lookupCache.set(cacheKey, result);
  return result;
}

async function getCanonicalMetadata(artist: string, album: string, chosenCandidateId?: string, withWiki?: boolean): Promise<CanonicalMetadata> {
  const key = `meta::${chosenCandidateId || `${normalize(artist)}::${normalize(album)}`}`;
  const cached = detailsCache.get(key);
  if (cached) return cached;

  const lookup = await lookupMusicBrainz(artist, album);
  const chosenGroupId = chosenCandidateId || lookup.candidates[0]?.id;
  if (!chosenGroupId) return { sourcesUsed: lookup.sources };

  const releasesUrl = `https://musicbrainz.org/ws/2/release?release-group=${chosenGroupId}&fmt=json&limit=25`;
  const releasesJson = await fetchJson(releasesUrl);
  const releases = (releasesJson.releases || []) as Array<Record<string, any>>;
  const chosenRelease = [...releases].sort((a, b) => {
    const ad = a.date || '9999';
    const bd = b.date || '9999';
    if (ad !== bd) return ad.localeCompare(bd);
    const atracks = Number(a['track-count'] || 0);
    const btracks = Number(b['track-count'] || 0);
    return btracks - atracks;
  })[0];

  if (!chosenRelease?.id) {
    const noRelease = { sourcesUsed: [...lookup.sources, releasesUrl] };
    detailsCache.set(key, noRelease);
    return noRelease;
  }

  const releaseDetailUrl = `https://musicbrainz.org/ws/2/release/${chosenRelease.id}?inc=recordings+artist-credits&fmt=json`;
  const releaseDetail = await fetchJson(releaseDetailUrl);
  const media = (releaseDetail.media || []) as Array<Record<string, any>>;
  const tracklist = media.flatMap((m) => (m.tracks || []).map((t: any) => t.title)).filter(Boolean);

  let coverArtUrl: string | undefined;
  const coverUrl = `https://coverartarchive.org/release/${chosenRelease.id}`;
  try {
    const coverJson = await fetchJson(coverUrl);
    const front = (coverJson.images || []).find((img: any) => img.front);
    coverArtUrl = front?.thumbnails?.small || front?.image;
  } catch {
    coverArtUrl = undefined;
  }

  let wikiSnippet: string | undefined;
  const wikiSources: string[] = [];
  if (withWiki && WIKIPEDIA_USER_AGENT) {
    const title = encodeURIComponent(`${album} (${artist} album)`);
    const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${title}`;
    try {
      const wikiRes = await fetch(wikiUrl, { headers: { 'User-Agent': WIKIPEDIA_USER_AGENT } });
      if (wikiRes.ok) {
        const wikiJson = (await wikiRes.json()) as any;
        if (wikiJson.extract && !wikiJson.type?.includes('disambiguation')) {
          wikiSnippet = String(wikiJson.extract).split('. ').slice(0, 2).join('. ');
          wikiSources.push(wikiUrl);
        }
      }
    } catch {
      wikiSnippet = undefined;
    }
  }

  const metadata: CanonicalMetadata = {
    canonicalTitle: releaseDetail.title,
    canonicalArtist: (releaseDetail['artist-credit'] || []).map((a: any) => a.name).join(', ') || artist,
    firstReleaseDate: chosenRelease.date,
    tracklist,
    coverArtUrl,
    sourcesUsed: [...lookup.sources, releasesUrl, releaseDetailUrl, ...wikiSources],
    wikiSnippet,
    chosenReleaseId: chosenRelease.id
  };
  detailsCache.set(key, metadata);
  return metadata;
}

app.post('/api/lookup', async (req, res) => {
  const parsed = lookupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const result = await lookupMusicBrainz(parsed.data.artist, parsed.data.album);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: (error as Error).message });
  }
});

app.post('/api/generate-liner', async (req, res) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;

  try {
    let metadata: CanonicalMetadata | undefined;
    const warnings: string[] = [];
    if (data.useLookups) {
      metadata = await getCanonicalMetadata(data.artist, data.album, data.chosenCandidateId, true);
      if (data.tracklist && metadata.tracklist && data.tracklist.join('|') !== metadata.tracklist.join('|')) {
        warnings.push('User-provided tracklist differs from lookup tracklist. Generation prioritizes user tracklist.');
      }
    }

    const effectiveTracklist = data.tracklist?.length ? data.tracklist : metadata?.tracklist || [];

    const prompt = `You are writing archival-quality album liner notes.
Rules:
- Never invent concrete facts (dates, studios, personnel, anecdotes).
- No fake attributed quotes unless supplied by user.
- Use interpretive language such as "reads like", "feels like", "suggests".
- If metadata is uncertain, stay generic and avoid precise claims.
- Return JSON only with shape: {"level1":"...","level2":"...","exports":{"level1Txt":"...","level2Txt":"...","combinedTxt":"...","pdfMarkdown":"...","lrc":"..."}}
- Level 2 must include each track with: what it's about, listen for, emotional anchor, read-along cue.
- TXT exports must not use markdown symbols.
- Markdown should use headings and include <!-- pagebreak --> every ~2-3 tracks.
- LRC: use provided timestamps where available, otherwise create 3-6 cue lines per track with generic offsets.

Input:
Artist: ${data.artist}
Album: ${data.album}
Year: ${data.year || 'unknown'}
Edition notes: ${data.edition || 'none'}
Tone: ${data.tone}
Length: ${data.length}
Tracklist: ${effectiveTracklist.join(' | ') || 'unknown'}
Timestamps JSON: ${JSON.stringify(data.timestamps || {})}
Canonical metadata: ${JSON.stringify(metadata || {})}
Wikipedia snippet: ${metadata?.wikiSnippet || 'omitted'}
`;

    const response = await openai.responses.create({
      model: 'gpt-4.1-mini',
      input: prompt,
      text: {
        format: {
          type: 'json_schema',
          name: 'liner_notes',
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['level1', 'level2', 'exports'],
            properties: {
              level1: { type: 'string' },
              level2: { type: 'string' },
              exports: {
                type: 'object',
                additionalProperties: false,
                required: ['level1Txt', 'level2Txt', 'combinedTxt', 'pdfMarkdown', 'lrc'],
                properties: {
                  level1Txt: { type: 'string' },
                  level2Txt: { type: 'string' },
                  combinedTxt: { type: 'string' },
                  pdfMarkdown: { type: 'string' },
                  lrc: { type: 'string' }
                }
              }
            }
          }
        }
      }
    });

    const raw = response.output_text;
    const generated = JSON.parse(raw) as {
      level1: string;
      level2: string;
      exports: {
        level1Txt: string;
        level2Txt: string;
        combinedTxt: string;
        pdfMarkdown: string;
        lrc: string;
      };
    };

    res.json({
      ...generated,
      metadata: metadata
        ? {
            canonicalTitle: metadata.canonicalTitle,
            canonicalArtist: metadata.canonicalArtist,
            firstReleaseDate: metadata.firstReleaseDate,
            tracklist: metadata.tracklist,
            coverArtUrl: metadata.coverArtUrl,
            sourcesUsed: metadata.sourcesUsed,
            warnings
          }
        : undefined
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

app.get('/health', (_, res) => {
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

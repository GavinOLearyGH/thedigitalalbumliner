# Digital Liner Notes MVP

A small full-stack app to generate AI-powered album liner notes with optional metadata lookups.

## Stack
- Client: React + TypeScript + Vite + TailwindCSS
- Server: Node + Express + TypeScript
- AI: OpenAI Responses API
- Metadata providers (optional): MusicBrainz, Cover Art Archive, Wikipedia summary endpoint

## Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Create environment file in `server/.env`:
   ```bash
   OPENAI_API_KEY=your_key_here
   MUSIC_LOOKUP_USER_AGENT="DigitalLinerNotesMVP/1.0 (contact: you@example.com)"
   WIKIPEDIA_USER_AGENT="DigitalLinerNotesMVP/1.0 (contact: you@example.com)"
   ```
   `OPENAI_API_KEY` is required. `WIKIPEDIA_USER_AGENT` is only needed if Wikipedia lookups are desired.
3. Run both apps:
   ```bash
   npm run dev
   ```
   - Client: `http://localhost:5173`
   - Server: `http://localhost:3000`

## API
### `POST /api/lookup`
Input:
```json
{ "artist": "...", "album": "..." }
```
Output:
```json
{
  "candidates": [
    {
      "id": "...",
      "title": "...",
      "artistCredit": "...",
      "firstReleaseDate": "...",
      "country": "...",
      "disambiguation": "..."
    }
  ],
  "sources": ["..."]
}
```

### `POST /api/generate-liner`
Accepts the generation payload with optional lookup mode and selected candidate id.
Returns Level 1 + Level 2 text, all export formats, and metadata block if lookups are enabled.

## How lookups work
When **Use web lookups** is ON:
1. Search MusicBrainz release groups (`/api/lookup`) and show up to 5 candidates.
2. On generation, fetch releases for selected release-group, pick a release (earliest date then most tracks), and pull tracklist from release recordings.
3. Fetch cover art from Cover Art Archive by release ID.
4. If `WIKIPEDIA_USER_AGENT` is set and a reliable title form resolves, fetch short intro from the official Wikipedia summary endpoint.
5. Show provider URLs in **Sources used**.

If lookups fail or are ambiguous, generation still proceeds using user input and generic/interpretive writing constraints.

## Rate limit and caching
- In-memory rate limit: **10 requests per minute per IP**.
- In-memory LRU+TTL cache for lookups:
  - Capacity: 50 keys
  - TTL: 24 hours

## Known limitations
- No database/storage; all state is in-memory per process.
- Wikipedia matching uses a conservative title heuristic and may return nothing.
- MusicBrainz edition resolution is best-effort and may not match niche reissues.
- Network/API failures gracefully fall back to user-provided metadata.

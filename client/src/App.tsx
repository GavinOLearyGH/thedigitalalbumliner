import { FormEvent, useMemo, useState } from 'react';
import {
  generateLiner,
  lookupAlbum,
  GenerateResponse,
  LookupCandidate,
  OutputLength,
  Tone
} from './lib/api';

type Tab = 'Level 1' | 'Level 2' | 'Exports' | 'Metadata';

const tabs: Tab[] = ['Level 1', 'Level 2', 'Exports', 'Metadata'];

const download = (filename: string, content: string) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

function parseTracklist(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseTimestamps(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const [track, values] = line.split('|').map((x) => x.trim());
      if (!track || !values) return;
      out[track] = values.split(',').map((x) => x.trim()).filter(Boolean);
    });
  return out;
}

export default function App() {
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [year, setYear] = useState('');
  const [edition, setEdition] = useState('');
  const [tracklistText, setTracklistText] = useState('');
  const [timestampsText, setTimestampsText] = useState('');
  const [tone, setTone] = useState<Tone>('Warm & Nostalgic');
  const [length, setLength] = useState<OutputLength>('Medium');
  const [useLookups, setUseLookups] = useState(false);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [candidates, setCandidates] = useState<LookupCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState('');
  const [lookupSources, setLookupSources] = useState<string[]>([]);
  const [result, setResult] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<Tab>('Level 1');

  const canLookup = useMemo(() => artist.trim() && album.trim(), [artist, album]);

  const runLookup = async () => {
    if (!canLookup) return;
    try {
      setLoadingLookup(true);
      setError('');
      const data = await lookupAlbum(artist.trim(), album.trim());
      setCandidates(data.candidates);
      setLookupSources(data.sources);
      setSelectedCandidate(data.candidates[0]?.id ?? '');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingLookup(false);
    }
  };

  const onGenerate = async (event: FormEvent) => {
    event.preventDefault();
    if (!artist.trim() || !album.trim()) {
      setError('Artist and Album are required.');
      return;
    }
    try {
      setGenerating(true);
      setError('');
      const tracklist = parseTracklist(tracklistText);
      const timestamps = parseTimestamps(timestampsText);
      const payload = {
        artist: artist.trim(),
        album: album.trim(),
        year: year.trim() || undefined,
        edition: edition.trim() || undefined,
        tracklist: tracklist.length ? tracklist : undefined,
        timestamps: Object.keys(timestamps).length ? timestamps : undefined,
        tone,
        length,
        useLookups,
        chosenCandidateId: useLookups ? selectedCandidate || undefined : undefined
      };
      const data = await generateLiner(payload);
      setResult(data);
      setActiveTab('Level 1');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="mx-auto min-h-screen max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-indigo-300">Digital Liner Notes MVP</h1>
      <p className="mt-2 text-sm text-slate-400">AI-generated companion piece.</p>
      <p className="mt-1 text-xs text-amber-300">Metadata may vary by edition; confirm if you care about a specific release.</p>

      <form className="mt-6 grid gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4" onSubmit={onGenerate}>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label>Artist *</label>
            <input value={artist} onChange={(e) => setArtist(e.target.value)} onBlur={() => useLookups && runLookup()} />
          </div>
          <div>
            <label>Album *</label>
            <input value={album} onChange={(e) => setAlbum(e.target.value)} onBlur={() => useLookups && runLookup()} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label>Year (optional)</label>
            <input value={year} onChange={(e) => setYear(e.target.value)} />
          </div>
          <div>
            <label>Edition / Release notes (optional)</label>
            <input value={edition} onChange={(e) => setEdition(e.target.value)} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label>Tracklist (one per line)</label>
            <textarea rows={8} value={tracklistText} onChange={(e) => setTracklistText(e.target.value)} />
          </div>
          <div>
            <label>Timestamps (Track | mm:ss,mm:ss,...)</label>
            <textarea rows={8} value={timestampsText} onChange={(e) => setTimestampsText(e.target.value)} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label>Tone</label>
            <select value={tone} onChange={(e) => setTone(e.target.value as Tone)}>
              <option>Warm & Nostalgic</option>
              <option>More Journalistic</option>
              <option>Minimal</option>
            </select>
          </div>
          <div>
            <label>Output length</label>
            <select value={length} onChange={(e) => setLength(e.target.value as OutputLength)}>
              <option>Short</option>
              <option>Medium</option>
              <option>Long</option>
            </select>
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-3">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={useLookups}
                onChange={(e) => setUseLookups(e.target.checked)}
              />
              Use web lookups (MusicBrainz / Cover Art Archive / Wikipedia)
            </label>
          </div>
        </div>

        {useLookups && (
          <div className="grid gap-4 md:grid-cols-[1fr_auto]">
            <div>
              <label>Pick a release</label>
              <select value={selectedCandidate} onChange={(e) => setSelectedCandidate(e.target.value)}>
                {candidates.length === 0 && <option value="">No candidates yet</option>}
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} • {c.firstReleaseDate || 'Unknown year'} • {c.country || 'N/A'}{' '}
                    {c.disambiguation ? `• ${c.disambiguation}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!canLookup || loadingLookup}
              onClick={runLookup}
              className="rounded-md bg-slate-700 px-4 py-2 text-sm hover:bg-slate-600 disabled:opacity-50"
            >
              {loadingLookup ? 'Finding…' : 'Find album metadata'}
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="submit" className="rounded-md bg-indigo-600 px-4 py-2 font-semibold hover:bg-indigo-500">
            {generating ? 'Generating…' : 'Generate Liner'}
          </button>
          {result && (
            <>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => navigator.clipboard.writeText(result.level1)}>
                Copy Level 1
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => navigator.clipboard.writeText(result.level2)}>
                Copy Level 2
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => download('level1.txt', result.exports.level1Txt)}>
                Download Level1.txt
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => download('level2.txt', result.exports.level2Txt)}>
                Download Level2.txt
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => download('combined.txt', result.exports.combinedTxt)}>
                Download Combined.txt
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => download('liner.md', result.exports.pdfMarkdown)}>
                Download Liner.md
              </button>
              <button type="button" className="rounded-md bg-slate-700 px-3 py-2" onClick={() => download('read-along.lrc', result.exports.lrc)}>
                Download ReadAlong.lrc
              </button>
            </>
          )}
        </div>
      </form>

      {error && <p className="mt-4 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      {(generating || loadingLookup) && <p className="mt-4 text-sm text-slate-300">Loading…</p>}

      <div className="mt-6 rounded-lg border border-slate-800 bg-slate-900/40">
        <div className="flex border-b border-slate-800">
          {tabs.map((tab) => (
            <button
              key={tab}
              className={`px-4 py-2 text-sm ${activeTab === tab ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>
        <div className="p-4 text-sm text-slate-200">
          {activeTab === 'Level 1' && <pre className="whitespace-pre-wrap">{result?.level1 || 'No output yet.'}</pre>}
          {activeTab === 'Level 2' && <pre className="whitespace-pre-wrap">{result?.level2 || 'No output yet.'}</pre>}
          {activeTab === 'Exports' && (
            <pre className="whitespace-pre-wrap">{result ? result.exports.pdfMarkdown : 'No exports yet.'}</pre>
          )}
          {activeTab === 'Metadata' && (
            <div className="space-y-3">
              {result?.metadata ? (
                <>
                  <p>
                    <strong>Chosen release:</strong> {result.metadata.canonicalArtist || artist} —{' '}
                    {result.metadata.canonicalTitle || album}
                  </p>
                  <p>
                    <strong>Year:</strong> {result.metadata.firstReleaseDate || year || 'Unknown'}
                  </p>
                  {result.metadata.coverArtUrl && (
                    <img src={result.metadata.coverArtUrl} alt="cover art" className="h-28 w-28 rounded object-cover" />
                  )}
                  <div>
                    <strong>Tracklist:</strong>
                    <ol className="mt-1 list-decimal space-y-1 pl-6">
                      {(result.metadata.tracklist || []).map((track) => (
                        <li key={track}>{track}</li>
                      ))}
                    </ol>
                  </div>
                  {result.metadata.warnings?.length ? (
                    <ul className="list-disc pl-6 text-amber-300">
                      {result.metadata.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div>
                    <strong>Sources used:</strong>
                    <ul className="list-disc pl-6">
                      {[...lookupSources, ...result.metadata.sourcesUsed].map((s) => (
                        <li key={s}>
                          <a className="text-indigo-300 underline" target="_blank" rel="noreferrer" href={s}>
                            {s}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              ) : (
                <p>No metadata yet.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

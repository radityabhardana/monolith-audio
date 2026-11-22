import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  Crosshair,
  FileArrowUp,
  MagnifyingGlass,
  MusicNotes,
  PencilSimple,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { LyricLine, Track } from '../types/music';
import { formatTime, parseLrc } from '../utils/id3';

interface LyricsPanelProps {
  track: Track | null;
  currentTime: number;
  duration?: number;
  onSeek: (time: number) => void;
  onSaveCustomLyrics: (trackKey: string, lyrics: LyricLine[]) => void;
  offset?: number;
  onAdjustOffset?: (delta: number) => void;
  onSetOffset?: (newOffset: number) => void;
  compact?: boolean;
}

interface LrclibCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string;
  plainLyrics?: string;
}

function cleanQueryMeta(rawTitle: string, rawArtist: string): string {
  const cleanArtist = rawArtist.replace(/\s*-\s*topic$/i, '').trim();
  let title = rawTitle
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video)|original\s*mix|extended\s*mix|radio\s*edit|remaster(?:ed)?|feat\.?[^)]*|ft\.?[^)]*|hd|hq)\)/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (
    title.includes(' - ') &&
    (!cleanArtist ||
      ['local audio', 'unknown artist', 'various artists'].includes(cleanArtist.toLowerCase()))
  ) {
    const [a, ...rest] = title.split(' - ');
    return `${a.trim()} ${rest.join(' - ').trim()}`.trim();
  }
  if (cleanArtist && title.toLowerCase().startsWith(cleanArtist.toLowerCase() + ' - ')) {
    title = title.slice(cleanArtist.length + 3).trim();
  }
  if (
    cleanArtist &&
    !['local audio', 'unknown artist', 'various artists'].includes(cleanArtist.toLowerCase())
  ) {
    return `${title} ${cleanArtist}`.trim();
  }
  return title || rawTitle;
}

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  track,
  currentTime,
  duration = 0,
  onSeek,
  onSaveCustomLyrics,
  offset = 0,
  onAdjustOffset,
  onSetOffset,
  compact = false,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftLrc, setDraftLrc] = useState('');
  const [textScale, setTextScale] = useState<'s' | 'm' | 'l'>('m');
  const [tapSyncMode, setTapSyncMode] = useState(false);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<LrclibCandidate[]>([]);
  const [showCandidates, setShowCandidates] = useState(false);

  const lyrics = track?.lyrics ?? [];
  const shift = offset;

  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTime >= lyrics[i].time + shift) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime, shift]);

  useEffect(() => {
    const list = listRef.current;
    const line = activeLineRef.current;
    if (!editing && line && list) {
      const targetTop =
        line.offsetTop - list.clientHeight / 2 + line.clientHeight / 2;
      list.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }
  }, [activeIndex, editing]);

  useEffect(() => {
    setEditing(false);
    setTapSyncMode(false);
    setShowCandidates(false);
    setCandidates([]);
    setFetchError(null);
  }, [track?.id]);

  const applyCandidate = (item: LrclibCandidate) => {
    if (!track) return;
    const synced = (item.syncedLyrics || '').trim();
    if (synced) {
      const parsed = parseLrc(synced);
      if (parsed.length > 0) {
        onSaveCustomLyrics(track.key, parsed);
        setShowCandidates(false);
        return;
      }
    }
    const plain = (item.plainLyrics || '').trim();
    if (plain) {
      const lines = plain
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((text, idx) => ({ time: idx * 4, text }));
      if (lines.length > 0) {
        onSaveCustomLyrics(track.key, lines);
        setShowCandidates(false);
      }
    }
  };

  const handleFetchLyrics = async () => {
    if (!track || fetchingLyrics) return;
    if (showCandidates && candidates.length > 0) {
      setShowCandidates(false);
      return;
    }
    setFetchingLyrics(true);
    setFetchError(null);
    try {
      const query = cleanQueryMeta(track.title, track.artist);
      const res = await fetch(
        `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`
      );
      if (!res.ok) throw new Error(`LRCLIB error ${res.status}`);
      const raw = (await res.json()) as LrclibCandidate[];
      const targetDur = duration || track.duration || 0;
      const valid = (Array.isArray(raw) ? raw : [])
        .filter((item) => (item.syncedLyrics || item.plainLyrics || '').trim().length > 0)
        .sort((a, b) => {
          const aSynced = (a.syncedLyrics || '').trim() ? 0 : 1;
          const bSynced = (b.syncedLyrics || '').trim() ? 0 : 1;
          if (aSynced !== bSynced) return aSynced - bSynced;
          const aDelta = targetDur && a.duration ? Math.abs(a.duration - targetDur) : 999;
          const bDelta = targetDur && b.duration ? Math.abs(b.duration - targetDur) : 999;
          return aDelta - bDelta;
        })
        .slice(0, 8);

      setCandidates(valid);
      if (valid.length === 0) {
        setFetchError('Lirik tidak ditemukan di LRCLIB');
        setShowCandidates(true);
      } else if (lyrics.length === 0 && (valid[0].syncedLyrics || '').trim()) {
        applyCandidate(valid[0]);
      } else {
        setShowCandidates(true);
      }
    } catch {
      setFetchError('Gagal menghubungi LRCLIB');
      setShowCandidates(true);
    } finally {
      setFetchingLyrics(false);
    }
  };

  const handleLineClick = (lineTime: number) => {
    if (tapSyncMode && track) {
      const targetOffset = Number((currentTime - lineTime).toFixed(1));
      if (onSetOffset) {
        onSetOffset(targetOffset);
      } else if (onAdjustOffset) {
        onAdjustOffset(Number((targetOffset - offset).toFixed(1)));
      }
      setTapSyncMode(false);
      return;
    }
    onSeek(Math.max(0, lineTime + shift));
  };

  const handleOpenEditor = () => {
    if (!track) return;
    const serialized = track.lyrics
      .map((l) => `[${formatTime(l.time)}] ${l.text}`)
      .join('\n');
    setDraftLrc(
      serialized ||
        `[00:00.00] ${track.title}\n[00:04.00] Paste [mm:ss.xx] or <mm:ss.xx> enhanced lyrics here...`
    );
    setEditing(true);
  };

  const handleSaveDraft = () => {
    if (!track) return;
    const parsed = parseLrc(draftLrc);
    if (parsed.length > 0) {
      onSaveCustomLyrics(track.key, parsed);
    } else {
      const plainLines = draftLrc
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((text, idx) => ({ time: idx * 4, text }));
      onSaveCustomLyrics(track.key, plainLines);
    }
    setEditing(false);
  };

  const handleLrcFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !track) return;
    const text = await file.text();
    const parsed = parseLrc(text);
    if (parsed.length > 0) {
      onSaveCustomLyrics(track.key, parsed);
    }
    e.target.value = '';
  };

  const sizeClass = compact
    ? textScale === 's'
      ? 'text-[13px]'
      : textScale === 'l'
      ? 'text-[17px]'
      : 'text-[15px]'
    : textScale === 's'
    ? 'text-lg'
    : textScale === 'l'
    ? 'text-2xl sm:text-3xl'
    : 'text-xl sm:text-2xl';

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-zinc-100">Lyrics</h3>
          <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-white/[0.07] text-zinc-400">
            SYNC
          </span>
        </div>

        {track && !editing && (
          <div className="flex items-center gap-1 flex-wrap justify-end">
            {(onSetOffset || onAdjustOffset) && lyrics.length > 0 && (
              <button
                onClick={() => setTapSyncMode((v) => !v)}
                aria-pressed={tapSyncMode}
                className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-medium transition ${
                  tapSyncMode
                    ? 'bg-white text-zinc-950 border-white font-semibold'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300'
                }`}
                title="Klik lalu tap kalimat lirik yang sedang dinyanyikan sekarang"
              >
                <Crosshair size={12} weight={tapSyncMode ? 'bold' : 'regular'} />
                <span className="hidden sm:inline">Tap Sync</span>
              </button>
            )}
            <button
              onClick={() => void handleFetchLyrics()}
              disabled={fetchingLyrics}
              className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-medium transition disabled:opacity-50 ${
                showCandidates
                  ? 'bg-white/15 border-white/25 text-white'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300'
              }`}
              title="Cari / ganti versi lirik otomatis dari LRCLIB"
            >
              {fetchingLyrics ? (
                <ArrowsClockwise size={12} className="animate-spin" />
              ) : (
                <Sparkle size={12} weight="fill" />
              )}
              <span className="hidden sm:inline">
                {lyrics.length === 0 ? 'Find' : 'Versions'}
              </span>
            </button>
            {onAdjustOffset && (
              <>
                <button
                  onClick={() => onAdjustOffset(-0.5)}
                  aria-label="Geser lirik 0,5 detik lebih awal"
                  title="Geser lirik 0,5 detik lebih awal"
                  className="px-1.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] font-mono text-[11px] leading-none text-zinc-300 transition"
                >
                  −
                </button>
                <button
                  onClick={() => onAdjustOffset(-offset)}
                  aria-label="Reset offset lirik"
                  title="Reset offset lirik"
                  className={`py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border font-mono text-[10px] tabular-nums w-9 text-center transition ${
                    offset === 0
                      ? 'border-white/[0.08] text-zinc-500'
                      : 'border-white/20 text-zinc-100'
                  }`}
                >
                  {offset === 0 ? '0.0s' : `${offset > 0 ? '+' : ''}${offset.toFixed(1)}s`}
                </button>
                <button
                  onClick={() => onAdjustOffset(0.5)}
                  aria-label="Geser lirik 0,5 detik lebih lambat"
                  title="Geser lirik 0,5 detik lebih lambat"
                  className="px-1.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] font-mono text-[11px] leading-none text-zinc-300 transition"
                >
                  +
                </button>
              </>
            )}
            <button
              onClick={() =>
                setTextScale((s) => (s === 's' ? 'm' : s === 'm' ? 'l' : 's'))
              }
              className="px-2 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] font-mono text-[10px] text-zinc-300 transition"
              title="Toggle lyric font size"
            >
              {textScale.toUpperCase()}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".lrc,.txt"
              className="hidden"
              onChange={handleLrcFileUpload}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-300 transition"
              title="Import .lrc file"
            >
              <FileArrowUp size={13} />
              <span className="hidden sm:inline">.lrc</span>
            </button>
            <button
              onClick={handleOpenEditor}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-300 transition"
              title="Edit lyrics"
            >
              <PencilSimple size={13} />
            </button>
          </div>
        )}
      </div>

      {tapSyncMode && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-white/10 border border-white/20 flex items-center justify-between gap-2 text-[11px] text-zinc-100 shrink-0">
          <span>Tap kalimat lirik yang sedang dinyanyikan saat ini ({formatTime(currentTime)})</span>
          <button
            onClick={() => setTapSyncMode(false)}
            className="text-zinc-400 hover:text-white font-mono text-[10px]"
          >
            Batal
          </button>
        </div>
      )}

      {showCandidates && (
        <div className="mt-2 p-2.5 rounded-xl bg-black/50 border border-white/15 space-y-1.5 max-h-48 overflow-y-auto shrink-0">
          <div className="flex items-center justify-between px-1 pb-1 border-b border-white/[0.06]">
            <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              LRCLIB Matches ({candidates.length})
            </span>
            <button
              onClick={() => setShowCandidates(false)}
              className="text-zinc-400 hover:text-white"
            >
              <X size={13} />
            </button>
          </div>
          {fetchError && candidates.length === 0 ? (
            <p className="text-xs text-zinc-400 px-1 py-2">{fetchError}</p>
          ) : (
            candidates.map((cand) => {
              const hasSynced = Boolean((cand.syncedLyrics || '').trim());
              return (
                <button
                  key={cand.id}
                  onClick={() => applyCandidate(cand)}
                  className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition text-xs"
                >
                  <div className="min-w-0">
                    <p className="text-zinc-100 font-medium truncate">{cand.trackName}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{cand.artistName}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`font-mono text-[9px] px-1.5 py-0.5 rounded ${
                        hasSynced
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 text-zinc-400'
                      }`}
                    >
                      {hasSynced ? 'SYNC' : 'PLAIN'}
                    </span>
                    {typeof cand.duration === 'number' && cand.duration > 0 && (
                      <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                        {formatTime(cand.duration)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {editing ? (
        <div className="flex-1 flex flex-col gap-2.5 pt-3 min-h-0">
          <textarea
            value={draftLrc}
            onChange={(e) => setDraftLrc(e.target.value)}
            placeholder="[00:12.00] Enter lyrics in .LRC or enhanced <00:12.50> word-sync format..."
            className="flex-1 w-full rounded-xl bg-black/45 border border-white/10 p-3 font-mono text-xs text-zinc-200 focus:outline-none focus:border-white/25 resize-none"
          />
          <div className="flex justify-end gap-2 shrink-0">
            <button
              onClick={() => setEditing(false)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-white/15 text-xs text-zinc-300 hover:bg-white/10"
            >
              <X size={13} /> Cancel
            </button>
            <button
              onClick={handleSaveDraft}
              className="flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
            >
              <Check size={13} weight="bold" /> Save
            </button>
          </div>
        </div>
      ) : lyrics.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-3">
          <div>
            <p className="text-sm font-medium text-zinc-300">No lyrics yet</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-[28ch]">
              Cari lirik otomatis dari LRCLIB, drop file <code className="text-zinc-300">.lrc</code>, atau klik Edit.
            </p>
          </div>
          {track && (
            <button
              onClick={() => void handleFetchLyrics()}
              disabled={fetchingLyrics}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition disabled:opacity-50"
            >
              {fetchingLyrics ? (
                <ArrowsClockwise size={14} className="animate-spin" />
              ) : (
                <MagnifyingGlass size={14} weight="bold" />
              )}
              <span>{fetchingLyrics ? 'Mencari lirik…' : 'Auto-Fetch Lyrics'}</span>
            </button>
          )}
        </div>
      ) : (
        <div
          ref={listRef}
          className="relative flex-1 overflow-y-auto py-4 space-y-2.5 pr-1 scroll-smooth"
        >
          {lyrics.map((line, idx) => {
            const isActive = idx === activeIndex;
            const isPast = idx < activeIndex;
            const nextTime =
              idx + 1 < lyrics.length
                ? lyrics[idx + 1].time
                : Math.max(line.time + 4, duration || line.time + 5);

            const rawWords = line.text.trim().split(/\s+/).filter(Boolean);
            const totalChars = rawWords.reduce((sum, w) => sum + w.length, 0);
            const gapToNext = Math.max(0.8, nextTime - line.time);
            // Natural singing speed: ~0.32s per word + ~0.042s per character (clamped between 1.1s and gapToNext * 0.88)
            const estimatedVocalSpan = Math.max(
              1.1,
              rawWords.length * 0.32 + totalChars * 0.042
            );
            const vocalSpan = Math.min(gapToNext * 0.88, estimatedVocalSpan);
            const weights = rawWords.map((w) => Math.max(2, w.length));
            const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
            let accWeight = 0;

            const words = line.words?.length
              ? line.words.map((w) => ({ ...w, time: w.time + shift }))
              : rawWords.map((word, wIdx) => {
                  const wordTime =
                    line.time + shift + (accWeight / totalWeight) * vocalSpan;
                  accWeight += weights[wIdx];
                  return { text: word, time: wordTime };
                });

            const effectiveVocalEnd = line.words?.length
              ? words[words.length - 1].time + 0.8
              : line.time + shift + vocalSpan;
            const showInstrumental =
              isActive &&
              gapToNext - (effectiveVocalEnd - (line.time + shift)) >= 4.0 &&
              currentTime >= effectiveVocalEnd + 0.4;

            return (
              <button
                key={`${line.time}-${idx}`}
                ref={isActive ? activeLineRef : null}
                onClick={() => handleLineClick(line.time)}
                className={`w-full text-left px-3 py-2 rounded-xl transition-all duration-300 block ${
                  tapSyncMode
                    ? 'hover:bg-white/15 cursor-crosshair'
                    : isActive
                    ? 'glass-inner-card'
                    : 'hover:bg-white/[0.05]'
                }`}
              >
                {isActive ? (
                  <>
                    <span className={`block leading-snug font-bold ${sizeClass}`}>
                      {words.map((w, wIdx) => {
                        const lit = currentTime >= w.time;
                        return (
                          <span
                            key={wIdx}
                            className={`inline-block mr-[0.28em] transition-all duration-200 ${
                              lit
                                ? 'text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.45)]'
                                : 'text-zinc-500/80'
                            }`}
                          >
                            {w.text}
                          </span>
                        );
                      })}
                    </span>
                    {showInstrumental && (
                      <span className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.08] border border-white/15 font-mono text-[10px] text-zinc-300 animate-pulse">
                        <MusicNotes size={11} weight="fill" />
                        <span>
                          INSTRUMENTAL ·{' '}
                          {Math.max(1, Math.ceil(nextTime + shift - currentTime))}s
                        </span>
                      </span>
                    )}
                  </>
                ) : (
                  <span
                    className={`block leading-snug transition-all duration-300 ${sizeClass} ${
                      isPast
                        ? 'text-zinc-500/75 font-medium'
                        : 'text-zinc-400/65 font-medium hover:text-zinc-200'
                    }`}
                  >
                    {line.text}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

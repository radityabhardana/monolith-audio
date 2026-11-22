import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import {
  CaretDown,
  Heart,
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward,
} from '@phosphor-icons/react';
import {
  AsciiTunerSettings,
  CoverRenderMode,
  LyricLine,
  RepeatMode,
  Track,
  VisualizerMode,
} from '../types/music';
import { formatTime } from '../utils/id3';
import { AsciiVisualizer } from './AsciiVisualizer';
import { DevaultArtworkCanvas } from './DevaultArtworkCanvas';
import { KawarpBackdrop } from './KawarpBackdrop';
import { LyricsPanel } from './LyricsPanel';
import { QueuePanel } from './QueuePanel';

interface ZenModeOverlayProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  repeat: RepeatMode;
  coverMode: CoverRenderMode;
  visualizerMode: VisualizerMode;
  tuner: AsciiTunerSettings;
  asciiOverlayEnabled: boolean;
  slowedActive: boolean;
  getFrequencyData: (target: Uint8Array<ArrayBuffer>) => boolean;
  getWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (trackKey: string) => void;
  onChangeCoverMode: (mode: CoverRenderMode) => void;
  onCycleVisualizerMode: () => void;
  onToggleSlowed: () => void;
  onSaveCustomLyrics: (trackKey: string, lyrics: LyricLine[]) => void;
  lyricOffset: number;
  onAdjustLyricOffset: (delta: number) => void;
  onSetLyricOffset?: (newOffset: number) => void;
  queueTracks?: Track[];
  upNextTracks?: Track[];
  autoRadio?: boolean;
  onToggleAutoRadio?: () => void;
  onPlayTrack?: (track: Track) => void;
  onMoveQueue?: (from: number, to: number) => void;
  onRemoveQueue?: (index: number) => void;
  onClearQueue?: () => void;
}

const ART_STYLES: { id: CoverRenderMode; label: string }[] = [
  { id: 'braille', label: 'Braille' },
  { id: 'ascii', label: 'ASCII' },
  { id: 'dither', label: 'Dither' },
  { id: 'halftone', label: 'Halftone' },
  { id: 'orbit', label: 'Orbit 3D' },
  { id: 'hd', label: 'Original' },
];

export const ZenModeOverlay: React.FC<ZenModeOverlayProps> = ({
  open,
  track,
  isPlaying,
  currentTime,
  duration,
  shuffle,
  repeat,
  coverMode,
  visualizerMode,
  tuner,
  asciiOverlayEnabled,
  slowedActive,
  getFrequencyData,
  getWaveformData,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onChangeCoverMode,
  onCycleVisualizerMode,
  onToggleSlowed,
  onSaveCustomLyrics,
  lyricOffset,
  onAdjustLyricOffset,
  onSetLyricOffset,
  queueTracks = [],
  upNextTracks = [],
  autoRadio = false,
  onToggleAutoRadio,
  onPlayTrack,
  onMoveQueue,
  onRemoveQueue,
  onClearQueue,
}) => {
  const [backdropReady, setBackdropReady] = useState(false);
  const [activeRightTab, setActiveRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [mobileTab, setMobileTab] = useState<'player' | 'lyrics' | 'queue'>('player');
  const [hoverSeek, setHoverSeek] = useState<{ pct: number; time: number } | null>(null);
  const dragControls = useDragControls();
  const didDragRef = useRef(false);
  const touchSeekRef = useRef<number | null>(null);
  const lastTouchSeekAtRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setBackdropReady(false);
      setHoverSeek(null);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setBackdropReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const accent = track?.accentColor ?? [161, 161, 170];
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const styleLabel = ART_STYLES.find((s) => s.id === coverMode)?.label ?? coverMode;
  const vizLabel =
    visualizerMode === 'ascii-bars' ? 'ASCII' : visualizerMode === 'dot-matrix' ? 'Pixel' : 'Scope';
  const nextCoverMode = () => {
    const i = ART_STYLES.findIndex((s) => s.id === coverMode);
    onChangeCoverMode(ART_STYLES[(i + 1) % ART_STYLES.length].id);
  };
  const queueTotal = queueTracks.length > 0 ? queueTracks.length : upNextTracks.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: '0%' }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          drag="y"
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.7 }}
          onDragStart={() => {
            didDragRef.current = false;
          }}
          onDrag={(_, info) => {
            if (Math.abs(info.offset.y) > 8) {
              didDragRef.current = true;
            }
          }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 110 || info.velocity.y > 420) {
              onClose();
            }
          }}
          className="fixed inset-0 z-40 bg-[#070709] border-t border-white/10 shadow-[0_-24px_64px_rgba(0,0,0,0.85)] flex flex-col justify-between px-5 py-4 md:p-10 pt-10 md:pt-14 overflow-hidden will-change-transform"
        >
          {/* Ambient radial accent glow behind deferred WebGL layer */}
          <div
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              background: `radial-gradient(ellipse at 50% 24%, rgba(${accent.join(',')}, 0.16) 0%, rgba(7,7,10,0.72) 55%, #070709 100%)`,
            }}
          />

          {/* Deferred 1-frame WebGL Kawarp so frame-0 slide starts at full 120fps */}
          {backdropReady && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-0 z-0"
            >
              <KawarpBackdrop
                coverUrl={track?.coverUrl ?? null}
                accentColor={accent}
                isPlaying={isPlaying}
                asciiOverlayEnabled={asciiOverlayEnabled}
                getFrequencyData={getFrequencyData}
              />
            </motion.div>
          )}

          {/* Top Pull-Down Handle (supports drag-to-dismiss & click) */}
          <button
            type="button"
            onPointerDown={(e) => dragControls.start(e)}
            onClick={() => {
              if (didDragRef.current) {
                didDragRef.current = false;
                return;
              }
              onClose();
            }}
            aria-label="Tarik ke bawah atau klik untuk menutup detail lagu"
            title="Tarik ke bawah / Klik untuk tutup (Esc)"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-20 py-2 px-8 group cursor-grab active:cursor-grabbing touch-none focus:outline-none"
          >
            <div className="w-11 h-1 rounded-full bg-white/25 group-hover:bg-white/55 transition-colors" />
          </button>

          {/* Top Bar (also draggable to dismiss) */}
          <div
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              dragControls.start(e);
            }}
            className="relative z-10 flex items-center justify-between gap-4 max-w-6xl w-full mx-auto cursor-grab active:cursor-grabbing touch-none"
          >
            <span className="text-xs font-mono text-zinc-300/80">
              ZEN // {track?.format ?? 'AUDIO'} · {track?.bitrate ?? 'LOCAL'}
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={onToggleSlowed}
                aria-pressed={slowedActive}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                  slowedActive
                    ? 'bg-white text-zinc-950 border-white'
                    : 'smoked-glass text-zinc-200 hover:bg-white/10'
                }`}
              >
                Slowed
              </button>
              <button
                onClick={onClose}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full smoked-glass text-xs text-zinc-200 hover:bg-white/10 transition cursor-pointer"
              >
                <CaretDown size={14} weight="bold" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Mobile 3-Tab Switcher (< lg) */}
          <div className="relative z-10 flex lg:hidden items-center justify-center pt-2 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.05] border border-white/[0.08]">
              {[
                { id: 'player' as const, label: 'Player' },
                { id: 'lyrics' as const, label: 'Lyrics' },
                { id: 'queue' as const, label: `Up Next (${queueTotal})` },
              ].map((t) => {
                const active = mobileTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setMobileTab(t.id);
                      if (t.id === 'lyrics' || t.id === 'queue') {
                        setActiveRightTab(t.id);
                      }
                    }}
                    className={`px-3.5 py-1 rounded-full text-xs font-medium transition ${
                      active
                        ? 'bg-white text-zinc-950 font-semibold shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center Split */}
          <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)_auto] gap-4 lg:gap-x-8 lg:gap-y-4 my-3 lg:my-6 min-h-0 max-w-6xl w-full mx-auto items-center">
            <div
              className={`${
                mobileTab === 'player' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-5 lg:row-span-2 flex-col items-center lg:items-start justify-center gap-4 min-h-0`}
            >
              <button
                type="button"
                onClick={nextCoverMode}
                aria-label={`Ganti gaya cover (sekarang ${styleLabel})`}
                title={`Gaya cover: ${styleLabel}`}
                className="block cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <DevaultArtworkCanvas
                  coverUrl={track?.coverUrl ?? null}
                  title={track?.title ?? 'No track'}
                  mode={coverMode}
                  accentColor={accent}
                  isPlaying={isPlaying}
                  tuner={tuner}
                  getFrequencyData={getFrequencyData}
                  className="w-52 h-52 sm:w-72 sm:h-72 lg:w-80 lg:h-80 rounded-2xl shadow-2xl"
                />
              </button>

              <div className="w-full max-w-xs text-center lg:text-left">
                <div className="flex items-center justify-center lg:justify-between gap-3">
                  <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white truncate">
                    {track?.title ?? 'Ready to play'}
                  </h1>
                  {track && (
                    <button
                      onClick={() => onToggleLike(track.key)}
                      className="p-2 rounded-full hover:bg-white/10 transition shrink-0"
                    >
                      <Heart
                        size={20}
                        weight={track.liked ? 'fill' : 'regular'}
                        style={track.liked ? { color: `rgb(${accent.join(',')})` } : undefined}
                        className={track.liked ? '' : 'text-zinc-300'}
                      />
                    </button>
                  )}
                </div>
                <p className="text-sm text-zinc-300/80 mt-1 truncate">
                  {track ? `${track.artist} · ${track.album}` : 'Local Audio'}
                </p>
              </div>
            </div>

            <div
              className={`${
                mobileTab !== 'player' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-7 lg:row-start-1 h-full smoked-glass rounded-2xl p-4 sm:p-6 min-h-[220px] overflow-hidden flex-col gap-3`}
            >
              <div className="hidden lg:flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06] shrink-0 self-start">
                {[
                  { id: 'lyrics' as const, label: 'Lyrics' },
                  { id: 'queue' as const, label: `Up Next (${queueTotal})` },
                ].map((tab) => {
                  const active = activeRightTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveRightTab(tab.id);
                        setMobileTab(tab.id);
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                        active
                          ? 'bg-white text-zinc-950 font-semibold shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 min-h-0 flex flex-col">
                {activeRightTab === 'lyrics' ? (
                  <LyricsPanel
                    track={track}
                    currentTime={currentTime}
                    duration={duration}
                    onSeek={onSeek}
                    onSaveCustomLyrics={onSaveCustomLyrics}
                    offset={lyricOffset}
                    onAdjustOffset={onAdjustLyricOffset}
                    onSetOffset={onSetLyricOffset}
                  />
                ) : (
                  <QueuePanel
                    currentTrack={track}
                    queueTracks={queueTracks}
                    upNextTracks={upNextTracks}
                    autoRadio={autoRadio}
                    onToggleAutoRadio={onToggleAutoRadio ?? (() => {})}
                    onPlayTrack={(t) => onPlayTrack?.(t)}
                    onMoveQueue={onMoveQueue ?? (() => {})}
                    onRemoveQueue={onRemoveQueue ?? (() => {})}
                    onClearQueue={onClearQueue ?? (() => {})}
                  />
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onCycleVisualizerMode}
              aria-label={`Ganti visualizer (sekarang ${vizLabel})`}
              title={`Visualizer: ${vizLabel}`}
              className={`${
                mobileTab === 'player' ? 'block' : 'hidden'
              } lg:block lg:col-span-7 lg:row-start-2 smoked-glass rounded-2xl p-3 sm:p-4 shrink-0 w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60`}
            >
              <AsciiVisualizer
                mode={visualizerMode}
                isPlaying={isPlaying}
                accentColor={accent}
                getFrequencyData={getFrequencyData}
                getWaveformData={getWaveformData}
                height={64}
              />
            </button>
          </div>

          {/* Transport */}
          <div className="relative z-10 max-w-2xl w-full mx-auto space-y-3 pb-[calc(0.25rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-3 font-mono text-xs text-zinc-300">
              <span className="tabular-nums w-11 text-right">{formatTime(currentTime)}</span>
              <div
                onMouseMove={(e) => {
                  if (!duration) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  setHoverSeek({ pct: ratio * 100, time: ratio * duration });
                }}
                onMouseLeave={() => setHoverSeek(null)}
                onTouchStart={(e) => {
                  if (!duration || !e.touches[0]) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.touches[0].clientX - rect.left) / rect.width));
                  const target = ratio * duration;
                  touchSeekRef.current = target;
                  setHoverSeek({ pct: ratio * 100, time: target });
                }}
                onTouchMove={(e) => {
                  if (!duration || !e.touches[0]) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.touches[0].clientX - rect.left) / rect.width));
                  const target = ratio * duration;
                  touchSeekRef.current = target;
                  setHoverSeek({ pct: ratio * 100, time: target });
                }}
                onTouchEnd={() => {
                  const target = touchSeekRef.current;
                  touchSeekRef.current = null;
                  setHoverSeek(null);
                  lastTouchSeekAtRef.current = Date.now();
                  if (target !== null && duration) {
                    onSeek(target);
                  }
                }}
                onClick={(e) => {
                  if (!duration) return;
                  if (Date.now() - lastTouchSeekAtRef.current < 450) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  onSeek(ratio * duration);
                }}
                className="relative flex-1 py-2 -my-2 cursor-pointer group touch-none flex items-center"
              >
                <div className="relative w-full h-2.5 lg:h-2 rounded-sm bg-white/15 flex items-center">
                  {hoverSeek && (
                    <div
                      className="absolute -top-7 -translate-x-1/2 px-1.5 py-0.5 rounded bg-zinc-900/95 border border-white/20 font-mono text-[10px] text-white pointer-events-none shadow-md tabular-nums"
                      style={{ left: `${hoverSeek.pct}%` }}
                    >
                      {formatTime(hoverSeek.time)}
                    </div>
                  )}
                  {hoverSeek && (
                    <div
                      className="absolute inset-y-0 left-0 bg-white/25 rounded-sm pointer-events-none"
                      style={{ width: `${hoverSeek.pct}%` }}
                    />
                  )}
                  <div
                    className="relative h-full rounded-sm transition-all duration-100"
                    style={{
                      width: `${progressPct}%`,
                      backgroundColor: `rgb(${accent.join(',')})`,
                    }}
                  />
                </div>
              </div>
              <span className="tabular-nums w-11">{formatTime(duration)}</span>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                onClick={onToggleShuffle}
                className={`p-2 rounded-full transition ${
                  shuffle ? 'text-white bg-white/15' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Shuffle size={17} weight={shuffle ? 'bold' : 'regular'} />
              </button>
              <button
                onClick={onPrev}
                className="p-2 rounded-full text-zinc-200 hover:bg-white/10 transition"
              >
                <SkipBack size={21} weight="fill" />
              </button>
              <button
                onClick={onTogglePlay}
                className="w-12 h-12 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shadow-lg transition active:scale-95"
              >
                {isPlaying ? <Pause size={21} weight="fill" /> : <Play size={21} weight="fill" />}
              </button>
              <button
                onClick={onNext}
                className="p-2 rounded-full text-zinc-200 hover:bg-white/10 transition"
              >
                <SkipForward size={21} weight="fill" />
              </button>
              <button
                onClick={onCycleRepeat}
                className={`p-2 rounded-full transition ${
                  repeat !== 'off' ? 'text-white bg-white/15' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {repeat === 'one' ? <RepeatOnce size={17} weight="bold" /> : <Repeat size={17} />}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

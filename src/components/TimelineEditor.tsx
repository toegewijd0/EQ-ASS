import React, { useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Music2,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeTimelineRanges,
  formatTimelineTimecode,
  type TimelineClip,
} from '../utils/timelineClips';

interface TimelineEditorProps {
  clips: TimelineClip[];
  selectedClipId: string;
  activeClipId: string;
  currentTime: number;
  totalDurationSec: number;
  bgMusicName?: string | null;
  bgMusicVolume: number;
  bgMusicLoop: boolean;
  bgMusicHasPreview: boolean;
  bgMusicMuted: boolean;
  bgMusicUrlLabel?: string | null;
  hasEq: boolean;
  hasSubs: boolean;
  hasChannel: boolean;
  primaryBgLabel: string;
  primaryVideoLabel: string;
  onSeek: (timeSec: number) => void;
  onSelectClip: (clipId: string) => void;
  onAddClip: () => void;
  onDuplicateClip: (clipId: string) => void;
  onRemoveClip: (clipId: string) => void;
  onMoveClip: (fromIndex: number, toIndex: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onPickClipVideo: (clipId: string, file: File) => void;
  onPickClipBg: (clipId: string, file: File) => void;
  onPickClipMusic: (clipId: string, file: File) => void;
  onPickClipFaceJson: (clipId: string, file: File) => void;
  onToggleBgMusicMute: () => void;
  onBgMusicVolumeChange: (vol: number) => void;
}

export function TimelineEditor({
  clips,
  selectedClipId,
  activeClipId,
  currentTime,
  totalDurationSec,
  bgMusicName,
  bgMusicVolume,
  bgMusicLoop,
  bgMusicHasPreview,
  bgMusicMuted,
  bgMusicUrlLabel,
  hasEq,
  hasSubs,
  hasChannel,
  primaryBgLabel,
  primaryVideoLabel,
  onSeek,
  onSelectClip,
  onAddClip,
  onDuplicateClip,
  onRemoveClip,
  onMoveClip,
  onUpdateClip,
  onPickClipVideo,
  onPickClipBg,
  onPickClipMusic,
  onPickClipFaceJson,
  onToggleBgMusicMute,
  onBgMusicVolumeChange,
}: TimelineEditorProps) {
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const clipVideoInputRef = useRef<HTMLInputElement | null>(null);
  const clipBgInputRef = useRef<HTMLInputElement | null>(null);
  const clipMusicInputRef = useRef<HTMLInputElement | null>(null);
  const clipFaceInputRef = useRef<HTMLInputElement | null>(null);

  const { ranges } = useMemo(() => computeTimelineRanges(clips), [clips]);
  const safeTotal = Math.max(0.5, totalDurationSec);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / safeTotal) * 100));

  const selectedIndex = Math.max(0, clips.findIndex((c) => c.id === selectedClipId));
  const selectedClip = clips[selectedIndex] ?? clips[0];
  const isPrimaryClip = selectedIndex === 0;

  const ticks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count + 1 }, (_, i) => (safeTotal * i) / count);
  }, [safeTotal]);

  const scrubAtClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(Number((ratio * safeTotal).toFixed(2)));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubAtClientX(e.clientX);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.buttons & 1) === 0) return;
    scrubAtClientX(e.clientX);
  };

  return (
    <div
      data-testid="premiere-timeline"
      className="rounded-lg border border-[#2A2F38] bg-[#111418] p-3 space-y-2.5"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E6E9ED]">
            <Layers className="h-3.5 w-3.5 text-[#E86A33]" aria-hidden="true" />
            <span>Sequence Timeline</span>
          </span>
          <span className="font-mono text-[10.5px] text-[#8B939E] tabular-nums">
            {clips.length} clip{clips.length === 1 ? '' : 's'} · {formatTimelineTimecode(safeTotal)}
          </span>
        </div>

        <button
          type="button"
          data-testid="timeline-add-clip-btn"
          onClick={onAddClip}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#E86A33]/70 bg-[#2A1B14] px-2.5 text-[11px] font-semibold text-[#F6B86B] transition-colors hover:bg-[#3A241A]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Video Clip</span>
        </button>
      </div>

      {/* Multi-track lanes */}
      <div className="grid grid-cols-[78px_minmax(0,1fr)] overflow-hidden rounded-md border border-[#262B34] bg-[#0B0D10]">
        {/* Left track headers */}
        <div className="flex flex-col border-r border-[#262B34] bg-[#14171C] text-[10px] font-mono text-[#9AA2AE]">
          <div className="flex h-6 items-center justify-center border-b border-[#222730] text-[9.5px] text-[#6D7684]">
            TIME
          </div>
          <div className="flex h-8 items-center gap-1 border-b border-[#1E232B] px-2">
            <ImageIcon className="h-3 w-3 shrink-0 text-[#72B7D9]" aria-hidden="true" />
            <span className="truncate">V2 BG</span>
          </div>
          <div className="flex h-11 items-center gap-1 border-b border-[#1E232B] px-2 text-[#E6E9ED]">
            <Film className="h-3 w-3 shrink-0 text-[#E86A33]" aria-hidden="true" />
            <span className="truncate">V1 VID</span>
          </div>
          <div className="flex h-7 items-center gap-1 border-b border-[#1E232B] px-2">
            <Volume2 className="h-3 w-3 shrink-0 text-[#78C291]" aria-hidden="true" />
            <span className="truncate">A1 AUD</span>
          </div>
          <div className="flex h-8 items-center justify-between gap-1 border-b border-[#1E232B] px-1.5">
            <div className="flex items-center gap-1 min-w-0">
              <Music2 className="h-3 w-3 shrink-0 text-[#C692F2]" aria-hidden="true" />
              <span className="truncate">A2 BGM</span>
            </div>
            <button
              type="button"
              data-testid="timeline-bgm-mute-btn"
              title={bgMusicMuted ? 'Unmute background music preview' : 'Mute background music preview'}
              onClick={onToggleBgMusicMute}
              className="rounded p-0.5 text-[#9AA2AE] hover:bg-[#242933] hover:text-[#E6E9ED]"
            >
              {bgMusicMuted ? (
                <VolumeX className="h-3 w-3 text-[#E58A87]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3 w-3 text-[#C692F2]" aria-hidden="true" />
              )}
            </button>
          </div>
          <div className="flex h-7 items-center gap-1 px-2">
            <Sparkles className="h-3 w-3 shrink-0 text-[#F6B86B]" aria-hidden="true" />
            <span className="truncate">FX/SUB</span>
          </div>
        </div>

        {/* Right scrubbable tracks area */}
        <div ref={trackAreaRef} className="relative min-w-0 select-none overflow-hidden">
          {/* Playhead line spanning all tracks */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-[#E86A33]"
            style={{ left: `${playheadPct}%` }}
          >
            <div className="absolute -left-[4px] top-0 h-2.5 w-2.5 rounded-b-sm bg-[#E86A33]" />
          </div>

          {/* Time ruler */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Master sequence playhead"
            aria-valuemin={0}
            aria-valuemax={Number(safeTotal.toFixed(1))}
            aria-valuenow={Number(currentTime.toFixed(1))}
            onPointerDown={handleRulerPointerDown}
            onPointerMove={handleRulerPointerMove}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') onSeek(Math.min(safeTotal, currentTime + 0.5));
              if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 0.5));
            }}
            className="relative flex h-6 cursor-ew-resize items-end justify-between border-b border-[#222730] bg-[#12151A] px-1 text-[9.5px] font-mono text-[#7C8594]"
          >
            {ticks.map((t, idx) => (
              <span key={idx} className="leading-none pb-0.5">
                {formatTimelineTimecode(t)}
              </span>
            ))}
          </div>

          {/* V2 BG track */}
          <div className="relative flex h-8 items-center gap-[2px] border-b border-[#1E232B] px-[2px] py-1">
            {ranges.map(({ clip, index, durationSec }) => {
              const widthPct = (durationSec / safeTotal) * 100;
              const isSelected = clip.id === selectedClipId;
              const bgLabel =
                clip.bgMode === 'none'
                  ? 'No BG'
                  : clip.bg?.name || (index === 0 ? primaryBgLabel : 'Inherit BG');
              return (
                <button
                  key={`bg_${clip.id}`}
                  type="button"
                  onClick={() => onSelectClip(clip.id)}
                  style={{ width: `${Math.max(6, widthPct)}%` }}
                  className={`flex h-full min-w-0 items-center overflow-hidden rounded-[3px] border px-1.5 text-left text-[10px] transition-colors ${
                    clip.bgMode === 'none'
                      ? 'border-[#313640] bg-[#17191E] text-[#6F7785]'
                      : isSelected
                        ? 'border-[#72B7D9] bg-[#1D323E] text-[#D8F0FA]'
                        : 'border-[#2D4655] bg-[#16242C] text-[#9AC6DA] hover:border-[#72B7D9]/70'
                  }`}
                >
                  <span className="truncate">{bgLabel}</span>
                </button>
              );
            })}
          </div>

          {/* V1 Video track */}
          <div className="relative flex h-11 items-center gap-[2px] border-b border-[#1E232B] px-[2px] py-1">
            {ranges.map(({ clip, index, startSec, durationSec }) => {
              const widthPct = (durationSec / safeTotal) * 100;
              const isSelected = clip.id === selectedClipId;
              const isActive = clip.id === activeClipId;
              const vidLabel = clip.video?.name || (index === 0 ? primaryVideoLabel : clip.label);
              const thumbUrl =
                clip.video?.type === 'image' ? clip.video.url : clip.video?.fallbackImageUrl;
              return (
                <button
                  key={`vid_${clip.id}`}
                  type="button"
                  data-testid={`timeline-clip-${index}`}
                  onClick={() => {
                    onSelectClip(clip.id);
                    onSeek(startSec);
                  }}
                  style={{ width: `${Math.max(8, widthPct)}%` }}
                  className={`relative flex h-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[3px] border px-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[#E86A33] bg-[#3A2218] text-[#FFE8D9]'
                      : isActive
                        ? 'border-[#F6B86B]/70 bg-[#2C1F1A] text-[#F4D9C6]'
                        : 'border-[#4D3428] bg-[#211815] text-[#CBB5A7] hover:border-[#E86A33]/70'
                  }`}
                >
                  {thumbUrl && (
                    <img
                      src={thumbUrl}
                      alt=""
                      className="h-6 w-6 shrink-0 rounded-[2px] object-cover opacity-85"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[10.5px] font-semibold leading-tight">
                      {index + 1}. {vidLabel}
                    </div>
                    <div className="truncate font-mono text-[9px] text-[#B9A497] leading-tight">
                      {formatTimelineTimecode(durationSec)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* A1 Main Audio track */}
          <div className="relative flex h-7 items-center gap-[2px] border-b border-[#1E232B] px-[2px] py-1">
            {ranges.map(({ clip, index, durationSec }) => {
              const widthPct = (durationSec / safeTotal) * 100;
              return (
                <div
                  key={`a1_${clip.id}`}
                  style={{ width: `${Math.max(6, widthPct)}%` }}
                  className="flex h-full min-w-0 items-center overflow-hidden rounded-[3px] border border-[#2D4D3A] bg-[#14231A] px-1.5 text-[9.5px] text-[#8CD3A5]"
                >
                  <span className="truncate">
                    {clip.video?.type === 'video' || index === 0 ? 'Speech Audio' : 'Clip Audio'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* A2 Background Music track */}
          <div className="relative flex h-8 items-center border-b border-[#1E232B] px-[2px] py-1">
            {bgMusicName ? (
              <div
                data-testid="timeline-bgm-bar"
                className={`flex h-full w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-[3px] border px-2 text-[10px] ${
                  bgMusicMuted
                    ? 'border-[#3A3542] bg-[#1A1820] text-[#7D758A]'
                    : 'border-[#5E417B] bg-[#241A30] text-[#E4CCF9]'
                }`}
              >
                <span className="truncate font-medium">
                  {bgMusicName}
                  {bgMusicLoop ? ' · loop' : ''}
                  {!bgMusicHasPreview && bgMusicUrlLabel === 'drive-only'
                    ? ' (Drive-only — upload/link to hear preview)'
                    : ''}
                </span>
                <span className="shrink-0 font-mono text-[9.5px] opacity-85">
                  {bgMusicMuted ? 'MUTED' : `${Math.round(bgMusicVolume * 100)}%`}
                </span>
              </div>
            ) : (
              <div
                data-testid="timeline-bgm-empty"
                className="flex h-full w-full items-center rounded-[3px] border border-dashed border-[#2B303A] px-2 text-[10px] text-[#667080]"
              >
                No background music selected — add one in the Audio tab
              </div>
            )}
          </div>

          {/* FX / Subtitles / Channel strip */}
          <div className="relative flex h-7 items-center gap-1 px-1 py-1 text-[9.5px] font-mono">
            <span
              className={`rounded px-1.5 py-0.5 ${
                hasEq ? 'bg-[#36281A] text-[#F6B86B]' : 'bg-[#1A1D22] text-[#5D6673]'
              }`}
            >
              EQ
            </span>
            <span
              className={`rounded px-1.5 py-0.5 ${
                hasSubs ? 'bg-[#1D2E3B] text-[#7CC4FA]' : 'bg-[#1A1D22] text-[#5D6673]'
              }`}
            >
              SUBS
            </span>
            <span
              className={`rounded px-1.5 py-0.5 ${
                hasChannel ? 'bg-[#2C2034] text-[#D8B4FE]' : 'bg-[#1A1D22] text-[#5D6673]'
              }`}
            >
              CHANNEL
            </span>
            <span className="ml-auto truncate text-[#6F7988]">
              {bgMusicHasPreview && bgMusicName
                ? 'Live preview includes BG music'
                : 'Synced multi-clip preview'}
            </span>
          </div>
        </div>
      </div>

      {/* Selected BG music quick volume strip when music is loaded */}
      {bgMusicName && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#322840] bg-[#17131E] px-2.5 py-1.5 text-[10.5px]">
          <Music2 className="h-3.5 w-3.5 shrink-0 text-[#C692F2]" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium text-[#E4CCF9]">
            {bgMusicName}
          </span>
          <span className="font-mono text-[10px] text-[#B79CD1] tabular-nums">
            {bgMusicMuted ? 'Muted' : `${Math.round(bgMusicVolume * 100)}%`}
          </span>
          <input
            type="range"
            aria-label="Preview background music volume"
            min={0}
            max={1}
            step={0.01}
            value={bgMusicMuted ? 0 : bgMusicVolume}
            onChange={(e) => onBgMusicVolumeChange(Number(e.target.value))}
            className="h-1.5 w-24 accent-[#C692F2]"
          />
          {!bgMusicHasPreview && (
            <span className="text-[10px] text-[#F6B86B]">No local audio URL yet</span>
          )}
        </div>
      )}

      {/* Selected Clip Inspector (per-clip inputs whenever user adds/selects clips) */}
      {selectedClip && (
        <div
          data-testid="timeline-clip-inspector"
          className="rounded-md border border-[#2B313B] bg-[#15181E] p-2.5 space-y-2"
        >
          <input
            ref={clipVideoInputRef}
            type="file"
            accept="video/*,image/*,.mkv,.avi,.mov,.flv,.wmv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickClipVideo(selectedClip.id, file);
              e.target.value = '';
            }}
          />
          <input
            ref={clipBgInputRef}
            type="file"
            accept="image/*,video/*,.mkv,.avi,.mov,.flv,.wmv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickClipBg(selectedClip.id, file);
              e.target.value = '';
            }}
          />
          <input
            ref={clipMusicInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickClipMusic(selectedClip.id, file);
              e.target.value = '';
            }}
          />
          <input
            ref={clipFaceInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickClipFaceJson(selectedClip.id, file);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="rounded bg-[#2A1B14] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F6B86B]">
                Clip {selectedIndex + 1}
              </span>
              <input
                type="text"
                aria-label="Clip label"
                value={selectedClip.label}
                onChange={(e) => onUpdateClip(selectedClip.id, { label: e.target.value })}
                className="h-6 w-36 rounded border border-[#2F3642] bg-[#0F1216] px-2 text-[11px] text-[#E6E9ED] focus:border-[#E86A33] focus:outline-none"
              />
              {isPrimaryClip && (
                <span className="text-[10px] text-[#7D8796]">Synced with main inputs below</span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Move clip earlier"
                disabled={selectedIndex === 0}
                onClick={() => onMoveClip(selectedIndex, selectedIndex - 1)}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#2F3642] bg-[#1A1F26] text-[#CBD2DC] disabled:opacity-35 hover:bg-[#232933]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Move clip later"
                disabled={selectedIndex >= clips.length - 1}
                onClick={() => onMoveClip(selectedIndex, selectedIndex + 1)}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#2F3642] bg-[#1A1F26] text-[#CBD2DC] disabled:opacity-35 hover:bg-[#232933]"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Duplicate clip at end"
                onClick={() => onDuplicateClip(selectedClip.id)}
                className="inline-flex h-6 items-center gap-1 rounded border border-[#2F3642] bg-[#1A1F26] px-2 text-[10px] text-[#CBD2DC] hover:bg-[#232933]"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Dup</span>
              </button>
              <button
                type="button"
                title="Remove clip"
                disabled={clips.length <= 1}
                onClick={() => onRemoveClip(selectedClip.id)}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#442C2C] bg-[#221718] text-[#E58A87] disabled:opacity-35 hover:bg-[#311E1F]"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="space-y-0.5 text-[10px] text-[#9AA2AE]">
              <span>Duration (s)</span>
              <input
                type="number"
                data-testid="timeline-clip-duration-input"
                min={0.5}
                max={3600}
                step={0.5}
                value={Number(selectedClip.durationSec.toFixed(1))}
                onChange={(e) => {
                  const val = Math.max(0.5, Number(e.target.value) || 0.5);
                  onUpdateClip(selectedClip.id, { durationSec: val });
                }}
                className="h-7 w-full rounded border border-[#2F3642] bg-[#0F1216] px-2 font-mono text-[11px] text-[#E6E9ED]"
              />
            </label>
            <label className="space-y-0.5 text-[10px] text-[#9AA2AE]">
              <span>Trim start (s)</span>
              <input
                type="number"
                min={0}
                max={3600}
                step={0.5}
                value={Number((selectedClip.trimStartSec || 0).toFixed(1))}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  onUpdateClip(selectedClip.id, { trimStartSec: val });
                }}
                className="h-7 w-full rounded border border-[#2F3642] bg-[#0F1216] px-2 font-mono text-[11px] text-[#E6E9ED]"
              />
            </label>
            <label className="space-y-0.5 text-[10px] text-[#9AA2AE]">
              <span>Clip BG mode</span>
              <select
                value={selectedClip.bgMode}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    bgMode: e.target.value as TimelineClip['bgMode'],
                  })
                }
                className="h-7 w-full rounded border border-[#2F3642] bg-[#0F1216] px-1.5 text-[11px] text-[#E6E9ED]"
              >
                <option value="inherit">Inherit global</option>
                <option value="custom">Custom clip BG</option>
                <option value="none">No BG</option>
              </select>
            </label>
            <label className="space-y-0.5 text-[10px] text-[#9AA2AE]">
              <span>Clip note / cue</span>
              <input
                type="text"
                placeholder="Optional note"
                value={selectedClip.note || ''}
                onChange={(e) => onUpdateClip(selectedClip.id, { note: e.target.value })}
                className="h-7 w-full rounded border border-[#2F3642] bg-[#0F1216] px-2 text-[11px] text-[#E6E9ED]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-4">
            <button
              type="button"
              data-testid="timeline-clip-video-btn"
              onClick={() => clipVideoInputRef.current?.click()}
              className="flex h-7 items-center justify-center gap-1 rounded border border-[#323842] bg-[#1A1E24] px-2 text-[10.5px] font-medium text-[#E6E9ED] hover:border-[#E86A33]/70"
            >
              <Film className="h-3 w-3 shrink-0 text-[#E86A33]" aria-hidden="true" />
              <span className="truncate">
                {selectedClip.video?.name || (isPrimaryClip ? 'Video' : 'Add video')}
              </span>
            </button>
            <button
              type="button"
              data-testid="timeline-clip-bg-btn"
              onClick={() => clipBgInputRef.current?.click()}
              className="flex h-7 items-center justify-center gap-1 rounded border border-[#323842] bg-[#1A1E24] px-2 text-[10.5px] font-medium text-[#E6E9ED] hover:border-[#72B7D9]/70"
            >
              <ImageIcon className="h-3 w-3 shrink-0 text-[#72B7D9]" aria-hidden="true" />
              <span className="truncate">
                {selectedClip.bg?.name || 'Clip BG'}
              </span>
            </button>
            <button
              type="button"
              data-testid="timeline-clip-music-btn"
              onClick={() => clipMusicInputRef.current?.click()}
              className="flex h-7 items-center justify-center gap-1 rounded border border-[#323842] bg-[#1A1E24] px-2 text-[10.5px] font-medium text-[#E6E9ED] hover:border-[#C692F2]/70"
            >
              <Music2 className="h-3 w-3 shrink-0 text-[#C692F2]" aria-hidden="true" />
              <span className="truncate">
                {selectedClip.bgMusicOverride?.name || 'Clip BGM'}
              </span>
            </button>
            <button
              type="button"
              data-testid="timeline-clip-face-btn"
              onClick={() => clipFaceInputRef.current?.click()}
              className="flex h-7 items-center justify-center gap-1 rounded border border-[#323842] bg-[#1A1E24] px-2 text-[10.5px] font-medium text-[#E6E9ED] hover:border-[#F6B86B]/70"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-[#F6B86B]" aria-hidden="true" />
              <span className="truncate">
                {selectedClip.faceJsonName || 'Face JSON'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

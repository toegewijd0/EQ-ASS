import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileJson,
  Film,
  FolderOpen,
  Link2,
  Loader2,
  RefreshCw,
  Scissors,
  Sparkles,
  StopCircle,
  Subtitles,
} from 'lucide-react';
import {
  type DriveMediaFile,
  downloadDriveFileAsBlobFile,
  getCachedDriveToken,
  listDriveJsonFiles,
  listDriveVisualMediaFiles,
  signInToGoogleDrive,
} from '../utils/googleDrive';
import { formatBytesReadable } from '../utils/fileMetadata';
import {
  COMPREHENSION_JSON_CHAR_LIMIT,
  compactTranscriptionJsonForComprehension,
  type ComprehensionPlan,
  type DeepLearningStore,
  DEFAULT_DEEP_LEARNING_STORE,
  generateComprehensionTrimMergeScript,
  generateSrtFromTranscriptionJson,
  type SurgeryRecordEntry,
  type TranscriptionJsonOutput,
} from '../utils/surgeryTranscribe';

type SurgerySection = 'stream' | 'transcribe' | 'comprehend' | 'feedback';

interface TransferLogItem {
  id: string;
  filename: string;
  folderName: string;
  sizeBytes: number;
  webViewLink: string;
  fileId: string;
  createdAt: string;
}

function downloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function SurgeryView() {
  const [section, setSection] = useState<SurgerySection>('stream');
  const [driveToken, setDriveToken] = useState<string | null>(() => getCachedDriveToken());
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [driveAuthBusy, setDriveAuthBusy] = useState(false);

  // ── 1) Stream to Drive state ─────────────────────────────────────────────
  const [streamUrl, setStreamUrl] = useState('');
  const [streamFileName, setStreamFileName] = useState('');
  const [streamFolderPath, setStreamFolderPath] = useState('ai/ai_video_pipeline/raw');
  const [streaming, setStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamBytes, setStreamBytes] = useState(0);
  const [streamTotalBytes, setStreamTotalBytes] = useState<number | null>(null);
  const [streamPercent, setStreamPercent] = useState<number | null>(null);
  const [transferHistory, setTransferHistory] = useState<TransferLogItem[]>([]);
  const streamAbortRef = useRef<AbortController | null>(null);

  // ── 2) Transcription state ───────────────────────────────────────────────
  const [driveVideos, setDriveVideos] = useState<DriveMediaFile[]>([]);
  const [driveVideosLoading, setDriveVideosLoading] = useState(false);
  const [selectedDriveVideo, setSelectedDriveVideo] = useState<DriveMediaFile | null>(null);
  const [localVideoFile, setLocalVideoFile] = useState<File | null>(null);
  const [txLanguage, setTxLanguage] = useState('fa');
  const [txSilenceThresh, setTxSilenceThresh] = useState(-40);
  const [txMinSilenceLen, setTxMinSilenceLen] = useState(30);
  const [txEngine, setTxEngine] = useState<'gemini' | 'local-whisper'>('local-whisper');
  const [txWhisperSize, setTxWhisperSize] = useState<'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo' | 'large-v2'>('small');
  const [txModel, setTxModel] = useState<'gemini-3.5-flash-lite' | 'gemini-helium' | 'gemini-3.5-transcribe'>('gemini-3.5-flash-lite');
  const [txChunkSec, setTxChunkSec] = useState(600);
  const [txBusy, setTxBusy] = useState(false);
  const [txStatus, setTxStatus] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [txPercent, setTxPercent] = useState<number | null>(null);
  const txAbortRef = useRef<AbortController | null>(null);
  const [extractedAudioInfo, setExtractedAudioInfo] = useState<{
    audioPath: string;
    audioName: string;
    codec: string;
    folderPath: string;
  } | null>(null);
  const [extractedHistory, setExtractedHistory] = useState<
    Array<{
      folderPath: string;
      folderName: string;
      audioPath: string;
      audioName: string;
      sizeBytes: number;
      codec: string;
      durationSec?: number;
      hasCheckpoint?: boolean;
      checkpointChunksDone?: number;
    }>
  >([]);
  const [txJson, setTxJson] = useState<TranscriptionJsonOutput | null>(null);
  const [srtMaxWords, setSrtMaxWords] = useState(4);
  const [srtMaxChars, setSrtMaxChars] = useState(20);
  const [srtSilenceBreak, setSrtSilenceBreak] = useState(0.15);
  const [generatedSrt, setGeneratedSrt] = useState('');

  // ── 3) Comprehension state ───────────────────────────────────────────────
  const [driveJsonFiles, setDriveJsonFiles] = useState<DriveMediaFile[]>([]);
  const [driveJsonLoading, setDriveJsonLoading] = useState(false);
  const [driveJsonFetching, setDriveJsonFetching] = useState(false);
  const [selectedCompDriveJson, setSelectedCompDriveJson] = useState<DriveMediaFile | null>(null);
  const [selectedCompDriveVideo, setSelectedCompDriveVideo] = useState<DriveMediaFile | null>(null);
  const [compJsonInput, setCompJsonInput] = useState('');
  const [compSourceVideo, setCompSourceVideo] = useState('');
  const [compFps, setCompFps] = useState(30);
  const [compPreset, setCompPreset] = useState('veryslow');
  const [compCrf, setCompCrf] = useState(20);
  const [compAudioMode, setCompAudioMode] = useState<'copy' | 'encode'>('copy');
  const [compTryCopyMerge, setCompTryCopyMerge] = useState(true);
  const [compBusy, setCompBusy] = useState(false);
  const [compError, setCompError] = useState<string | null>(null);
  const [compNotice, setCompNotice] = useState<string | null>(null);
  const [compPlan, setCompPlan] = useState<ComprehensionPlan | null>(null);
  const [compScript, setCompScript] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // ── 4) AI Feedback & Deep Learning state ─────────────────────────────────
  const [records, setRecords] = useState<SurgeryRecordEntry[]>([]);
  const [deepLearning, setDeepLearning] = useState<DeepLearningStore>(DEFAULT_DEEP_LEARNING_STORE);
  const [fbCategory, setFbCategory] = useState<SurgeryRecordEntry['category']>('visual');
  const [fbRating, setFbRating] = useState<SurgeryRecordEntry['rating']>('good');
  const [fbOneGoSnippet, setFbOneGoSnippet] = useState('');
  const [fbText, setFbText] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbStatus, setFbStatus] = useState<string | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);

  const loadLearningState = async () => {
    try {
      const resp = await fetch('/api/surgery/learning');
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        records?: SurgeryRecordEntry[];
        deepLearning?: DeepLearningStore;
      };
      if (Array.isArray(data.records)) setRecords(data.records);
      if (data.deepLearning) setDeepLearning(data.deepLearning);
    } catch {
      // ignore offline fetch
    }
  };

  const loadExtractedAudioHistory = async () => {
    try {
      const resp = await fetch('/api/surgery/extracted');
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        items?: Array<{
          folderPath: string;
          folderName: string;
          audioPath: string;
          audioName: string;
          sizeBytes: number;
          codec: string;
          durationSec?: number;
          hasCheckpoint?: boolean;
          checkpointChunksDone?: number;
        }>;
      };
      if (Array.isArray(data.items)) setExtractedHistory(data.items);
    } catch {
      // ignore offline fetch
    }
  };

  useEffect(() => {
    void loadLearningState();
    void loadExtractedAudioHistory();
  }, []);

  const ensureDriveAuth = async (): Promise<string> => {
    const existing = driveToken || getCachedDriveToken();
    if (existing) return existing;
    setDriveAuthBusy(true);
    try {
      const res = await signInToGoogleDrive();
      setDriveToken(res.accessToken);
      setDriveEmail(res.user.email || null);
      return res.accessToken;
    } finally {
      setDriveAuthBusy(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
  };

  // ── 1) Stream URL → Google Drive (SSE) ───────────────────────────────────
  const handleStartStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamUrl.trim()) {
      setStreamError('Enter a direct http:// or https:// file URL.');
      return;
    }
    setStreamError(null);
    setStreamStatus('Checking Google Drive authorization…');
    setStreamBytes(0);
    setStreamTotalBytes(null);
    setStreamPercent(null);

    let token: string;
    try {
      token = await ensureDriveAuth();
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Google Drive sign-in failed.');
      setStreamStatus(null);
      return;
    }

    const ctrl = new AbortController();
    streamAbortRef.current = ctrl;
    setStreaming(true);

    try {
      const resp = await fetch('/api/surgery/stream-to-drive', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          url: streamUrl.trim(),
          fileName: streamFileName.trim() || undefined,
          folderPath: streamFolderPath.trim() || 'ai/ai_video_pipeline/raw',
        }),
        signal: ctrl.signal,
      });

      if (!resp.ok || !resp.body) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Stream request failed (HTTP ${resp.status}).`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const rawEv of events) {
          const evMatch = rawEv.match(/^event:\s*(.+)$/m);
          const dataMatch = rawEv.match(/^data:\s*(.+)$/m);
          if (!evMatch || !dataMatch) continue;
          const evName = evMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]) as Record<string, unknown>;
          if (evName === 'progress') {
            setStreamStatus(String(payload.message || 'Streaming…'));
            setStreamBytes(Number(payload.bytesTransferred || 0));
            setStreamTotalBytes(payload.totalBytes !== null ? Number(payload.totalBytes) : null);
            setStreamPercent(payload.percent !== null ? Number(payload.percent) : null);
          } else if (evName === 'complete') {
            const item: TransferLogItem = {
              id: `txf_${Date.now().toString(36)}`,
              filename: String(payload.filename || 'file'),
              folderName: String(payload.folderName || streamFolderPath),
              sizeBytes: Number(payload.sizeBytes || 0),
              webViewLink: String(payload.webViewLink || ''),
              fileId: String(payload.fileId || ''),
              createdAt: new Date().toLocaleTimeString(),
            };
            setTransferHistory((prev) => [item, ...prev].slice(0, 12));
            setStreamStatus(`Uploaded "${item.filename}" to ${item.folderName}`);
            setStreamPercent(100);
          } else if (evName === 'error') {
            throw new Error(String(payload.message || 'Stream transfer failed.'));
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setStreamStatus('Stream cancelled.');
      } else {
        setStreamError(err instanceof Error ? err.message : 'Stream transfer failed.');
        setStreamStatus(null);
      }
    } finally {
      setStreaming(false);
      streamAbortRef.current = null;
    }
  };

  // ── 2) Load Drive videos & Run Extract + Gemini Transcription ────────────
  const handleLoadDriveVideos = async () => {
    setDriveVideosLoading(true);
    setTxError(null);
    try {
      const token = await ensureDriveAuth();
      const files = await listDriveVisualMediaFiles(token);
      setDriveVideos(files.filter((f) => f.mimeType.startsWith('video/')));
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Could not list Drive videos.');
    } finally {
      setDriveVideosLoading(false);
    }
  };

  const runSseTranscribe = async (audioPath: string) => {
    const ctrl = new AbortController();
    txAbortRef.current = ctrl;
    setTxPercent(2);
    try {
      const endpoint = txEngine === 'local-whisper' ? '/api/surgery/transcribe-local' : '/api/surgery/transcribe';
      const bodyPayload =
        txEngine === 'local-whisper'
          ? {
              audioPath,
              modelSize: txWhisperSize,
              language: txLanguage.trim() || 'fa',
              silenceThreshold: txSilenceThresh,
              minSilenceLen: txMinSilenceLen,
            }
          : {
              audioPath,
              language: txLanguage.trim() || 'fa',
              silenceThreshold: txSilenceThresh,
              minSilenceLen: txMinSilenceLen,
              chunkSec: txChunkSec,
              model: txModel,
              resume: true,
            };
      const txResp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: ctrl.signal,
      });

      const contentType = txResp.headers.get('content-type') || '';
      if (!txResp.ok || !txResp.body || !contentType.includes('text/event-stream')) {
        const errData = (await txResp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Gemini transcription failed (HTTP ${txResp.status}).`);
      }

      const reader = txResp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const rawEv of events) {
          const evMatch = rawEv.match(/^event:\s*(.+)$/m);
          const dataMatch = rawEv.match(/^data:\s*(.+)$/m);
          if (!evMatch || !dataMatch) continue;
          const evName = evMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]) as Record<string, unknown>;
          if (evName === 'progress') {
            setTxStatus(String(payload.message || 'Transcribing…'));
            if (typeof payload.percent === 'number') setTxPercent(payload.percent);
          } else if (evName === 'complete') {
            const transcription = payload.transcription as TranscriptionJsonOutput | undefined;
            if (!transcription) throw new Error('Transcription returned empty payload.');
            setTxJson(transcription);
            setCompJsonInput(JSON.stringify(transcription, null, 2));
            const srt = generateSrtFromTranscriptionJson(transcription, {
              maxWordsPerLine: srtMaxWords,
              maxCharsPerLine: srtMaxChars,
              silenceBreakSec: srtSilenceBreak,
            });
            setGeneratedSrt(srt);
            setTxPercent(100);
            const chunksNote =
              typeof payload.chunkCount === 'number' && payload.chunkCount > 1
                ? ` across ${payload.chunkCount} chunks`
                : '';
            setTxStatus(
              `Done! ${transcription.words.length} words transcribed${chunksNote} (${transcription.silence_intervals.length} silences detected).`,
            );
            completed = true;
          } else if (evName === 'error') {
            throw new Error(String(payload.message || 'Gemini transcription failed.'));
          }
        }
      }

      if (!completed && !ctrl.signal.aborted) {
        throw new Error('Transcription stream ended before completion.');
      }
    } finally {
      txAbortRef.current = null;
      void loadExtractedAudioHistory();
    }
  };

  const handleTranscribeExistingAudio = async (item: {
    audioPath: string;
    audioName: string;
    codec: string;
    folderPath: string;
  }) => {
    setTxBusy(true);
    setTxError(null);
    setExtractedAudioInfo(item);
    setCompSourceVideo(item.audioName.replace(/\.[^.]+$/, ''));
    setTxStatus(`Starting chunked Gemini transcription for ${item.audioName}…`);
    try {
      await runSseTranscribe(item.audioPath);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setTxStatus('Transcription cancelled.');
      } else {
        setTxError(err instanceof Error ? err.message : 'Gemini transcription failed.');
        setTxStatus(null);
      }
      setTxPercent(null);
    } finally {
      setTxBusy(false);
    }
  };

  const handleExtractAndTranscribe = async () => {
    if (!selectedDriveVideo && !localVideoFile) {
      setTxError('Select a Google Drive video or choose a local video file first.');
      return;
    }
    setTxBusy(true);
    setTxError(null);
    setTxPercent(null);
    setTxStatus('Creating folder & extracting audio via ffmpeg -c:a copy (zero re-encode)…');
    try {
      let extractData: { audioPath: string; audioName: string; codec: string; folderPath: string };

      if (localVideoFile) {
        const form = new FormData();
        form.append('media', localVideoFile);
        const resp = await fetch('/api/surgery/extract-audio-copy', {
          method: 'POST',
          body: form,
        });
        const data = (await resp.json().catch(() => ({}))) as typeof extractData & { error?: string };
        if (!resp.ok || !data.audioPath) {
          throw new Error(data.error || `Audio extract failed (HTTP ${resp.status}).`);
        }
        extractData = data;
      } else {
        const token = await ensureDriveAuth();
        const resp = await fetch('/api/surgery/extract-audio-copy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            driveFileId: selectedDriveVideo!.id,
            driveFileName: selectedDriveVideo!.name,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as typeof extractData & { error?: string };
        if (!resp.ok || !data.audioPath) {
          throw new Error(data.error || `Drive audio extract failed (HTTP ${resp.status}).`);
        }
        extractData = data;
      }

      setExtractedAudioInfo(extractData);
      setCompSourceVideo(selectedDriveVideo?.name || localVideoFile?.name || extractData.audioName);
      void loadExtractedAudioHistory();
      setTxStatus(`Audio extracted (${extractData.codec}, no re-encode). Starting chunked Gemini transcription…`);
      await runSseTranscribe(extractData.audioPath);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setTxStatus('Transcription cancelled.');
      } else {
        setTxError(err instanceof Error ? err.message : 'Transcription pipeline failed.');
        setTxStatus(null);
      }
      setTxPercent(null);
    } finally {
      setTxBusy(false);
    }
  };

  const handleRegenerateSrt = () => {
    if (!txJson) return;
    setGeneratedSrt(
      generateSrtFromTranscriptionJson(txJson, {
        maxWordsPerLine: srtMaxWords,
        maxCharsPerLine: srtMaxChars,
        silenceBreakSec: srtSilenceBreak,
      }),
    );
  };

  // ── 3) Comprehension ─────────────────────────────────────────────────────
  const handleLoadCompDriveFiles = async () => {
    setDriveJsonLoading(true);
    setCompError(null);
    setCompNotice(null);
    try {
      const token = await ensureDriveAuth();
      const [jsonFiles, visualFiles] = await Promise.all([
        listDriveJsonFiles(token),
        listDriveVisualMediaFiles(token),
      ]);
      setDriveJsonFiles(jsonFiles);
      setDriveVideos(visualFiles.filter((f) => f.mimeType.startsWith('video/')));
    } catch (err) {
      setCompError(err instanceof Error ? err.message : 'Could not list files from Google Drive.');
    } finally {
      setDriveJsonLoading(false);
    }
  };

  const handleSelectCompDriveJson = async (fileId: string) => {
    if (!fileId) {
      setSelectedCompDriveJson(null);
      return;
    }
    const item = driveJsonFiles.find((f) => f.id === fileId) || null;
    if (!item) return;
    setSelectedCompDriveJson(item);
    setDriveJsonFetching(true);
    setCompError(null);
    setCompNotice(null);
    try {
      const token = await ensureDriveAuth();
      const downloaded = await downloadDriveFileAsBlobFile(token, item);
      const text = await downloaded.text();
      try {
        JSON.parse(text);
      } catch {
        throw new Error(`"${item.name}" is not valid JSON.`);
      }
      setCompJsonInput(text);
      if (text.length > COMPREHENSION_JSON_CHAR_LIMIT) {
        const compacted = compactTranscriptionJsonForComprehension(text);
        setCompNotice(
          `Loaded "${item.name}" (${Math.round(text.length / 1000)} KB). It exceeds the server's 120 KB prompt limit, so redundant fields will be compacted to ~${Math.round(compacted.compactedChars / 1000)} KB on send${compacted.stillExceedsLimit ? ' (still over 120 KB — end of transcript will be trimmed)' : ''}.`,
        );
      } else {
        setCompNotice(`Loaded "${item.name}" from Google Drive (${Math.round(text.length / 1000)} KB).`);
      }
    } catch (err) {
      setSelectedCompDriveJson(null);
      setCompError(err instanceof Error ? err.message : 'Could not load JSON file from Google Drive.');
    } finally {
      setDriveJsonFetching(false);
    }
  };

  const handleSelectCompDriveVideo = (fileId: string) => {
    if (!fileId) {
      setSelectedCompDriveVideo(null);
      return;
    }
    const item = driveVideos.find((f) => f.id === fileId) || null;
    setSelectedCompDriveVideo(item);
    if (item) {
      setCompSourceVideo(item.name);
    }
  };

  const handleRunComprehension = async () => {
    if (!compJsonInput.trim()) {
      setCompError('Run Transcription above, pick a JSON from Google Drive, or paste a transcription JSON database first.');
      return;
    }
    setCompBusy(true);
    setCompError(null);
    try {
      const compacted = compactTranscriptionJsonForComprehension(compJsonInput);
      if (compacted.wasCompacted) {
        setCompNotice(
          `Compacted JSON from ${Math.round(compacted.originalChars / 1000)} KB → ${Math.round(compacted.compactedChars / 1000)} KB for analysis${compacted.stillExceedsLimit ? ' (still over 120 KB — server will slice the tail)' : ''}.`,
        );
      }
      const resp = await fetch('/api/surgery/comprehend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcriptionJsonText: compacted.text,
          sourceVideo: compSourceVideo.trim() || 'source.mp4',
          fps: compFps,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        plan?: ComprehensionPlan;
      };
      if (!resp.ok || !data.plan) {
        throw new Error(data.error || `Comprehension failed (HTTP ${resp.status}).`);
      }
      setCompPlan(data.plan);
      setCompScript(
        generateComprehensionTrimMergeScript(data.plan, {
          preset: compPreset,
          crf: compCrf,
          audioMode: compAudioMode,
          tryStreamCopyMergeFirst: compTryCopyMerge,
        }),
      );
    } catch (err) {
      setCompError(err instanceof Error ? err.message : 'Comprehension failed.');
    } finally {
      setCompBusy(false);
    }
  };

  useEffect(() => {
    if (!compPlan) return;
    setCompScript(
      generateComprehensionTrimMergeScript(compPlan, {
        preset: compPreset,
        crf: compCrf,
        audioMode: compAudioMode,
        tryStreamCopyMergeFirst: compTryCopyMerge,
      }),
    );
  }, [compPlan, compPreset, compCrf, compAudioMode, compTryCopyMerge]);

  // ── 4) Feedback → Records.json + auto DeepLearning.json ──────────────────
  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbText.trim()) {
      setFbError('Enter feedback describing what worked or what should improve.');
      return;
    }
    setFbBusy(true);
    setFbError(null);
    setFbStatus('Saving to Records.json and updating DeepLearning.json with Gemini…');
    try {
      const resp = await fetch('/api/surgery/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: fbCategory,
          rating: fbRating,
          feedback: fbText.trim(),
          oneGoSnippet: fbOneGoSnippet.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        records?: SurgeryRecordEntry[];
        deepLearning?: DeepLearningStore;
      };
      if (!resp.ok) {
        throw new Error(data.error || `Feedback save failed (HTTP ${resp.status}).`);
      }
      if (Array.isArray(data.records)) setRecords(data.records);
      if (data.deepLearning) setDeepLearning(data.deepLearning);
      setFbText('');
      setFbStatus(
        `Saved to styles/Records.json & auto-evolved styles/DeepLearning.json (v${data.deepLearning?.version ?? 1}).`,
      );
    } catch (err) {
      setFbError(err instanceof Error ? err.message : 'Failed to record feedback.');
      setFbStatus(null);
    } finally {
      setFbBusy(false);
    }
  };

  const handleResynthesize = async () => {
    setFbBusy(true);
    setFbError(null);
    setFbStatus('Re-synthesizing DeepLearning.json from all records…');
    try {
      const resp = await fetch('/api/surgery/resynthesize', { method: 'POST' });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        deepLearning?: DeepLearningStore;
      };
      if (!resp.ok || !data.deepLearning) {
        throw new Error(data.error || `Re-synthesis failed (HTTP ${resp.status}).`);
      }
      setDeepLearning(data.deepLearning);
      setFbStatus(`Re-synthesized DeepLearning.json (v${data.deepLearning.version}).`);
    } catch (err) {
      setFbError(err instanceof Error ? err.message : 'Re-synthesis failed.');
      setFbStatus(null);
    } finally {
      setFbBusy(false);
    }
  };

  const navItems: Array<{ id: SurgerySection; label: string; icon: typeof CloudUpload }> = [
    { id: 'stream', label: '1. Stream to Drive', icon: CloudUpload },
    { id: 'transcribe', label: '2. Transcription', icon: FileAudio },
    { id: 'comprehend', label: '3. Comprehension', icon: Scissors },
    { id: 'feedback', label: '4. AI Feedback & Learning', icon: Brain },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#262A30] pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Scissors className="h-5 w-5 text-[#E86A33]" aria-hidden="true" />
            <h1 className="text-xl font-semibold tracking-tight text-[#E6E9ED]">
              Surgery Pipeline
            </h1>
            <span className="rounded bg-[#1F242C] px-2 py-0.5 font-mono text-[11px] text-[#9CE3B8]">
              DL v{deepLearning.version} · {records.length} records
            </span>
          </div>
          <p className="max-w-2xl text-sm text-[#8B939E]">
            Ingest raw footage directly to Google Drive, extract lossless audio &amp; word-level Gemini transcripts, extract non-linear topic clips, and train the studio&apos;s deep learning feedback bank.
          </p>
        </div>

        <button
          type="button"
          disabled={driveAuthBusy}
          onClick={() => void ensureDriveAuth()}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-[#323842] bg-[#181C22] px-3 text-xs font-medium text-[#E6E9ED] hover:border-[#E86A33]"
        >
          {driveAuthBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FolderOpen className="h-3.5 w-3.5 text-[#E86A33]" aria-hidden="true" />
          )}
          <span>
            {driveToken ? `Drive linked${driveEmail ? ` (${driveEmail})` : ''}` : 'Connect Google Drive'}
          </span>
        </button>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#262A30]">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`relative inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                active ? 'text-[#E6E9ED]' : 'text-[#8B939E] hover:text-[#CBD2DC]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#E86A33]' : 'text-[#6E7785]'}`} aria-hidden="true" />
              <span>{item.label}</span>
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#E86A33]" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      {/* ── 1) STREAM TO DRIVE ────────────────────────────────────────────── */}
      {section === 'stream' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <form
            onSubmit={handleStartStream}
            className="lg:col-span-3 rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#E6E9ED]">
                <Link2 className="h-4 w-4 text-[#E86A33]" aria-hidden="true" />
                <span>Stream URL Directly to Google Drive</span>
              </h2>
              <p className="text-xs text-[#8B939E]">
                Engine ported from <span className="font-mono text-[#CBD2DC]">URL-to-Drive</span>. Streams bytes directly from remote URL to Drive via resumable upload without filling disk, creating nested folders automatically.
              </p>
            </div>

            <label className="block space-y-1 text-xs text-[#9AA2AE]">
              <span>Remote File URL (http / https)</span>
              <input
                type="url"
                value={streamUrl}
                onChange={(e) => setStreamUrl(e.target.value)}
                placeholder="https://example.com/raw_lecture_1080p.mp4"
                className="h-10 w-full rounded-md border border-[#2F353F] bg-[#111315] px-3 font-mono text-xs text-[#E6E9ED] focus:border-[#E86A33] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Target Drive Folder Path</span>
                <input
                  type="text"
                  value={streamFolderPath}
                  onChange={(e) => setStreamFolderPath(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-3 font-mono text-xs text-[#F6B86B] focus:border-[#E86A33] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Optional Filename Override</span>
                <input
                  type="text"
                  value={streamFileName}
                  onChange={(e) => setStreamFileName(e.target.value)}
                  placeholder="Auto-detect from URL / headers"
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-3 text-xs text-[#E6E9ED] focus:border-[#E86A33] focus:outline-none"
                />
              </label>
            </div>

            {(streaming || streamStatus) && (
              <div className="rounded-md border border-[#2B333E] bg-[#101318] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#CBD2DC]">{streamStatus || 'Streaming…'}</span>
                  <span className="font-mono text-[#F6B86B]">
                    {streamPercent !== null ? `${streamPercent}%` : formatBytesReadable(streamBytes)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-[#1E232B]">
                  <div
                    className="h-full bg-[#E86A33] transition-all"
                    style={{ width: `${streamPercent ?? 25}%` }}
                  />
                </div>
                <div className="font-mono text-[10.5px] text-[#8B939E]">
                  {formatBytesReadable(streamBytes)}
                  {streamTotalBytes ? ` / ${formatBytesReadable(streamTotalBytes)}` : ''}
                </div>
              </div>
            )}

            {streamError && (
              <div className="rounded-md border border-[#6E2D2C] bg-[#2B1718] px-3 py-2 text-xs text-[#F4A6A3]">
                {streamError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={streaming}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#E86A33] px-4 text-xs font-semibold text-[#111315] hover:bg-[#F07A46] disabled:opacity-50"
              >
                {streaming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Stream to Drive</span>
              </button>
              {streaming && (
                <button
                  type="button"
                  onClick={() => streamAbortRef.current?.abort()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#6E2D2C] bg-[#2B1718] px-3 text-xs text-[#F4A6A3]"
                >
                  <StopCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-2 rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#E6E9ED]">Recent Transfers</h3>
            {transferHistory.length === 0 ? (
              <p className="text-xs text-[#8B939E]">
                Completed streams appear here with direct Drive links and a one-click jump into Transcription.
              </p>
            ) : (
              <div className="space-y-2">
                {transferHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-md border border-[#252A33] bg-[#101318] p-3 space-y-1.5 text-xs"
                  >
                    <div className="font-medium text-[#E6E9ED] truncate">{item.filename}</div>
                    <div className="font-mono text-[10px] text-[#8B939E]">
                      {item.folderName} · {formatBytesReadable(item.sizeBytes)} · {item.createdAt}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <a
                        href={item.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[#7CC4FA] hover:underline"
                      >
                        <span>Open in Drive</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDriveVideo({
                            id: item.fileId,
                            name: item.filename,
                            mimeType: 'video/mp4',
                          });
                          setSection('transcribe');
                        }}
                        className="text-[11px] font-medium text-[#F6B86B] hover:underline"
                      >
                        Send to Transcription →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── 2) TRANSCRIPTION + SRT MAKER ──────────────────────────────────── */}
      {section === 'transcribe' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#E6E9ED]">
                Source Video → ffmpeg -c:a copy → Gemini Word-Level JSON
              </h2>
              <p className="text-xs text-[#8B939E]">
                Creates a dedicated folder named after the video, copies the original audio track with zero re-encode, runs silence detection, and transcribes with Gemini into the exact Whisper JSON schema.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={driveVideosLoading}
                onClick={() => void handleLoadDriveVideos()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-xs text-[#E6E9ED] hover:border-[#E86A33]"
              >
                {driveVideosLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Load Videos from Drive</span>
              </button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-xs text-[#CBD2DC] hover:border-[#7CC4FA]">
                <span>Or pick local video</span>
                <input
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setLocalVideoFile(f);
                    if (f) setSelectedDriveVideo(null);
                  }}
                />
              </label>
            </div>

            {driveVideos.length > 0 && (
              <select
                value={selectedDriveVideo?.id || ''}
                onChange={(e) => {
                  const found = driveVideos.find((v) => v.id === e.target.value) || null;
                  setSelectedDriveVideo(found);
                  if (found) setLocalVideoFile(null);
                }}
                className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-3 text-xs text-[#E6E9ED]"
              >
                <option value="">Select a Google Drive video…</option>
                {driveVideos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} {v.size ? `(${formatBytesReadable(Number(v.size))})` : ''}
                  </option>
                ))}
              </select>
            )}

            {(selectedDriveVideo || localVideoFile) && (
              <div className="rounded border border-[#28333D] bg-[#10161C] px-3 py-2 text-xs text-[#8CCBF5]">
                Selected: <strong>{selectedDriveVideo?.name || localVideoFile?.name}</strong>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Language</span>
                <input
                  type="text"
                  value={txLanguage}
                  onChange={(e) => setTxLanguage(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Silence (dBFS)</span>
                <input
                  type="number"
                  value={txSilenceThresh}
                  onChange={(e) => setTxSilenceThresh(Number(e.target.value))}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Min silence (ms)</span>
                <input
                  type="number"
                  min={10}
                  value={txMinSilenceLen}
                  onChange={(e) => setTxMinSilenceLen(Number(e.target.value))}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTxEngine('local-whisper')}
                  className={`h-8 flex-1 rounded-md border px-3 text-xs font-medium transition-colors ${
                    txEngine === 'local-whisper'
                      ? 'border-[#3DA66F] bg-[#16271E] text-[#9CE3B8]'
                      : 'border-[#2F353F] bg-[#111315] text-[#9AA2AE] hover:text-[#E6E9ED]'
                  }`}
                >
                  Local Whisper (CPU · Zero Quota)
                </button>
                <button
                  type="button"
                  onClick={() => setTxEngine('gemini')}
                  className={`h-8 flex-1 rounded-md border px-3 text-xs font-medium transition-colors ${
                    txEngine === 'gemini'
                      ? 'border-[#E86A33] bg-[#2B1B14] text-[#F6B86B]'
                      : 'border-[#2F353F] bg-[#111315] text-[#9AA2AE] hover:text-[#E6E9ED]'
                  }`}
                >
                  Gemini Cloud (API)
                </button>
              </div>

              {txEngine === 'local-whisper' ? (
                <label className="block space-y-1 text-xs text-[#9AA2AE]">
                  <span>Local Whisper Model (quantized ONNX · runs on server CPU)</span>
                  <select
                    value={txWhisperSize}
                    onChange={(e) =>
                      setTxWhisperSize(
                        e.target.value as 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo' | 'large-v2',
                      )
                    }
                    className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED]"
                  >
                    <option value="tiny">whisper-tiny (~40 MB · fastest · basic Persian)</option>
                    <option value="base">whisper-base (~75 MB · fast · fair Persian)</option>
                    <option value="small">whisper-small (~240 MB · recommended on 4 GB RAM)</option>
                    <option value="medium">whisper-medium (~770 MB · strong Persian · slower)</option>
                    <option value="large-v3-turbo">whisper-large-v3-turbo (~800 MB · near-v3 · high RAM)</option>
                    <option value="large-v2">whisper-large-v2 (~1.5 GB · highest RAM · may OOM)</option>
                  </select>
                </label>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-[#9AA2AE]">
                    <span>Transcription Model</span>
                    <select
                      value={txModel}
                      onChange={(e) =>
                        setTxModel(e.target.value as 'gemini-3.5-flash-lite' | 'gemini-helium' | 'gemini-3.5-transcribe')
                      }
                      className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED]"
                    >
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (word timestamps · lighter quota)</option>
                      <option value="gemini-3.5-transcribe">gemini-3.5-transcribe (dedicated ASR · text aligned)</option>
                      <option value="gemini-helium">gemini-helium (best Persian · 20 req/day free)</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs text-[#9AA2AE]">
                    <span>Chunk Size (API calls)</span>
                    <select
                      value={txChunkSec}
                      onChange={(e) => setTxChunkSec(Number(e.target.value))}
                      className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED]"
                    >
                      <option value={900}>15 min chunks (fewest API calls)</option>
                      <option value={600}>10 min chunks (recommended · 27m = 3 calls)</option>
                      <option value={300}>5 min chunks (27m = 6 calls)</option>
                      <option value={120}>2 min chunks (27m = 14 calls)</option>
                    </select>
                  </label>
                </div>
              )}
            </div>

            <p className="text-[11px] text-[#8B939E]">
              {txEngine === 'local-whisper'
                ? '100% local on server CPU via quantized ONNX — zero API quota, zero audio loaded in your browser. First run downloads the selected model once.'
                : 'Server-side only: audio chunking and Gemini uploads happen straight on the server — zero audio bytes are loaded into your browser. Checkpoints save after every chunk so a 429 never loses work.'}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={txBusy}
                onClick={() => void handleExtractAndTranscribe()}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-[#E86A33] px-4 text-xs font-semibold text-[#111315] hover:bg-[#F07A46] disabled:opacity-50"
              >
                {txBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Extract Audio (-c:a copy) &amp; Transcribe</span>
              </button>
              {txBusy && txAbortRef.current && (
                <button
                  type="button"
                  onClick={() => txAbortRef.current?.abort()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#6E2D2C] bg-[#2B1718] px-3 text-xs text-[#F4A6A3]"
                >
                  <StopCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#252A33] bg-[#101318] px-3 py-2">
              <span className="text-[11px] text-[#9AA2AE]">
                Need unlimited free Persian accuracy? Run Whisper <span className="font-mono text-[#E6E9ED]">large-v3</span> on Colab T4 (this server is 4 GB RAM CPU-only):
              </span>
              <button
                type="button"
                onClick={() => {
                  const audioTarget =
                    selectedDriveVideo?.name ||
                    localVideoFile?.name ||
                    extractedAudioInfo?.audioName ||
                    'video.m4a';
                  const cell = `#@title Transcribe to Json (Whisper large-v3 on Colab GPU)
!pip install -q openai-whisper pydub
import whisper, json, os
from pydub import AudioSegment
from pydub.silence import detect_silence

audio_path = "/content/drive/MyDrive/ai/ai_video_pipeline/raw/${audioTarget}"  # @param {type:"string"}
model_size = "large-v3"  # @param {type:"string"}
language = "${txLanguage.trim() || 'fa'}"  # @param {type:"string"}
silence_threshold = ${txSilenceThresh}  # @param {type:"number"}
min_silence_len = ${txMinSilenceLen}  # @param {type:"number"}

model = whisper.load_model(model_size)
result = model.transcribe(audio_path, word_timestamps=True, language=language)
audio = AudioSegment.from_file(audio_path)
silence_ranges = [(s / 1000.0, e / 1000.0) for s, e in detect_silence(audio, min_silence_len=min_silence_len, silence_thresh=silence_threshold)]

words_data, prev_end = [], 0.0
for seg in result.get("segments", []):
    for w in seg.get("words", []):
        text = str(w.get("word", "")).strip()
        if not text: continue
        ws = max(0.0, float(w["start"]))
        we = max(ws + 0.02, float(w["end"]))
        for s, e in silence_ranges:
            if s <= ws < e:
                ws = min(e, we - 0.01)
                break
        gap = ws - prev_end
        st = "silence" if gap > 0.8 else "pause" if gap > 0.2 else "gap" if gap > 0.05 else "none"
        words_data.append({
            "word": text, "start": round(ws, 3), "end": round(we, 3),
            "duration": round(we - ws, 3), "silence_before": round(gap, 3),
            "silence_type": st, "has_punctuation": any(c in text for c in ",.!?;:؟،"),
            "is_speech_start": gap > 0.1,
            "silence_intervals": [[round(s, 3), round(e, 3)] for s, e in silence_ranges if s <= we and e >= ws],
        })
        prev_end = we

out = {
    "audio_path": audio_path,
    "total_duration": round(words_data[-1]["end"], 3) if words_data else 0,
    "silence_intervals": [[round(s, 3), round(e, 3)] for s, e in silence_ranges],
    "words": words_data,
}
out_path = os.path.splitext(audio_path)[0] + "_transcription.json"
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=4)
print("Saved:", out_path, "| words:", len(words_data))`;
                  void handleCopy('colab-whisper', cell);
                }}
                className="inline-flex h-7 items-center gap-1 rounded border border-[#323842] bg-[#1A1F26] px-2.5 text-[11px] font-medium text-[#E6E9ED] hover:border-[#E86A33]"
              >
                {copiedId === 'colab-whisper' ? (
                  <Check className="h-3 w-3 text-[#9CE3B8]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{copiedId === 'colab-whisper' ? 'Copied!' : 'Copy Colab Whisper Cell'}</span>
              </button>
              <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[#28333D] bg-[#10161C] px-2.5 text-[11px] font-medium text-[#8CCBF5] hover:border-[#7CC4FA]">
                <span>Import Whisper .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const parsed = JSON.parse(await file.text()) as TranscriptionJsonOutput;
                      if (!Array.isArray(parsed.words) && !Array.isArray(parsed.chunks)) {
                        throw new Error('JSON must include a "words" or "chunks" array.');
                      }
                      setTxJson(parsed);
                      setCompJsonInput(JSON.stringify(parsed, null, 2));
                      setGeneratedSrt(
                        generateSrtFromTranscriptionJson(parsed, {
                          maxWordsPerLine: srtMaxWords,
                          maxCharsPerLine: srtMaxChars,
                          silenceBreakSec: srtSilenceBreak,
                        }),
                      );
                      setTxError(null);
                      setTxStatus(`Imported ${file.name} (${parsed.words?.length ?? parsed.chunks?.length ?? 0} entries) — ready for SRT & Comprehension.`);
                    } catch (err) {
                      setTxError(err instanceof Error ? err.message : 'Invalid transcription JSON file.');
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>

            {txStatus && (
              <div className="space-y-1.5 rounded border border-[#2E4D3B] bg-[#14231A] px-3 py-2 text-xs text-[#9CE3B8]">
                <div className="flex items-center justify-between gap-2">
                  <span>{txStatus}</span>
                  {txPercent !== null && <span className="font-mono text-[10.5px]">{txPercent}%</span>}
                </div>
                {txPercent !== null && (
                  <div className="h-1.5 w-full overflow-hidden rounded bg-[#0C1510]">
                    <div
                      className="h-full bg-[#3DA66F] transition-all"
                      style={{ width: `${Math.max(2, Math.min(100, txPercent))}%` }}
                    />
                  </div>
                )}
              </div>
            )}
            {txError && (
              <div className="rounded border border-[#6E2D2C] bg-[#2B1718] px-3 py-2 text-xs text-[#F4A6A3]">
                {txError}
              </div>
            )}

            {extractedAudioInfo && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#252A33] bg-[#101318] p-3 font-mono text-[10.5px] text-[#9AA2AE]">
                <div className="space-y-1">
                  <div>Folder: <span className="text-[#E6E9ED]">{extractedAudioInfo.folderPath}</span></div>
                  <div>Audio: <span className="text-[#9CE3B8]">{extractedAudioInfo.audioName}</span> ({extractedAudioInfo.codec})</div>
                </div>
                <button
                  type="button"
                  disabled={txBusy}
                  onClick={() => void handleTranscribeExistingAudio(extractedAudioInfo)}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[#323842] bg-[#1A1F26] px-2.5 font-sans text-[11px] font-medium text-[#E6E9ED] hover:border-[#E86A33] disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Transcribe again</span>
                </button>
              </div>
            )}

            {extractedHistory.length > 0 && (
              <div className="space-y-1.5 rounded-md border border-[#252A33] bg-[#101318] p-3">
                <div className="text-[11px] font-medium text-[#CBD2DC]">
                  Already extracted on server (skip re-download)
                </div>
                <div className="space-y-1.5">
                  {extractedHistory.map((item) => {
                    const dur = item.durationSec || 0;
                    const estCalls = dur > 0 ? Math.max(1, Math.ceil(dur / txChunkSec)) : null;
                    const durMin = dur > 0 ? `${Math.floor(dur / 60)}:${String(Math.floor(dur % 60)).padStart(2, '0')}` : null;
                    return (
                      <div
                        key={item.audioPath}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#202630] bg-[#15181E] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[#E6E9ED]">{item.audioName}</span>{' '}
                          <span className="text-[#8B939E]">
                            ({item.codec} · {formatBytesReadable(item.sizeBytes)}
                            {durMin ? ` · ${durMin}` : ''}
                            {estCalls ? ` · ~${estCalls} API ${estCalls === 1 ? 'call' : 'calls'}` : ''}
                            {item.hasCheckpoint ? ` · ${item.checkpointChunksDone} saved` : ''})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={txBusy}
                          onClick={() => void handleTranscribeExistingAudio(item)}
                          className="inline-flex h-7 items-center gap-1 rounded bg-[#1E2B23] border border-[#2E4D3B] px-2.5 text-[11px] font-medium text-[#9CE3B8] hover:border-[#49A370] disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          <span>{item.hasCheckpoint ? 'Resume' : 'Transcribe'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {txJson && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      JSON.stringify(txJson, null, 2),
                      `${(extractedAudioInfo?.audioName || 'audio').replace(/\.[^.]+$/, '')}_transcription.json`,
                      'application/json',
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded border border-[#323842] bg-[#191D24] px-3 text-xs text-[#E6E9ED] hover:border-[#E86A33]"
                >
                  <FileJson className="h-3.5 w-3.5 text-[#F6B86B]" aria-hidden="true" />
                  <span>Download _transcription.json</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('comprehend')}
                  className="inline-flex h-8 items-center gap-1.5 rounded border border-[#3B5568] bg-[#142029] px-3 text-xs text-[#8CCBF5]"
                >
                  <span>Send to Comprehension →</span>
                </button>
              </div>
            )}
          </div>

          {/* SRT Maker (exact Colab SRTGenerator port) */}
          <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#E6E9ED]">
                <Subtitles className="h-4 w-4 text-[#7CC4FA]" aria-hidden="true" />
                <span>SRT Maker (Cloned SRTGenerator Engine)</span>
              </h2>
              <p className="text-xs text-[#8B939E]">
                Exports clean, overlap-free <span className="font-mono text-[#CBD2DC]">.srt</span> straight from the transcription JSON (supports both <span className="font-mono">words</span> and Script A <span className="font-mono">chunks</span> formats).
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Max words/line</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={srtMaxWords}
                  onChange={(e) => setSrtMaxWords(Number(e.target.value) || 4)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Max chars/line</span>
                <input
                  type="number"
                  min={8}
                  max={100}
                  value={srtMaxChars}
                  onChange={(e) => setSrtMaxChars(Number(e.target.value) || 20)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Silence break (s)</span>
                <input
                  type="number"
                  min={0.05}
                  max={2}
                  step={0.05}
                  value={srtSilenceBreak}
                  onChange={(e) => setSrtSilenceBreak(Number(e.target.value) || 0.15)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!txJson}
                onClick={handleRegenerateSrt}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-xs font-medium text-[#E6E9ED] hover:border-[#7CC4FA] disabled:opacity-45"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rebuild SRT</span>
              </button>
              <button
                type="button"
                disabled={!generatedSrt}
                onClick={() =>
                  downloadText(
                    generatedSrt,
                    `${(extractedAudioInfo?.audioName || 'transcript').replace(/\.[^.]+$/, '')}.srt`,
                  )
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#7CC4FA] px-3 text-xs font-semibold text-[#0E1318] disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .srt</span>
              </button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-xs text-[#CBD2DC]">
                <span>Import .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const txt = await f.text();
                      const parsed = JSON.parse(txt) as TranscriptionJsonOutput;
                      setTxJson(parsed);
                      setCompJsonInput(txt);
                      setGeneratedSrt(
                        generateSrtFromTranscriptionJson(parsed, {
                          maxWordsPerLine: srtMaxWords,
                          maxCharsPerLine: srtMaxChars,
                          silenceBreakSec: srtSilenceBreak,
                        }),
                      );
                    } catch {
                      setTxError('Invalid transcription JSON file.');
                    }
                  }}
                />
              </label>
            </div>

            <textarea
              readOnly
              rows={11}
              value={generatedSrt}
              placeholder="Generated SRT output appears here…"
              className="w-full rounded-md border border-[#252A33] bg-[#0E1014] p-3 font-mono text-[11px] text-[#CBD2DC]"
            />
          </div>
        </div>
      )}

      {/* ── 3) COMPREHENSION ──────────────────────────────────────────────── */}
      {section === 'comprehend' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#E6E9ED]">
                Deep Topic Extraction &amp; Scattered-Clip Merger
              </h2>
              <p className="text-xs text-[#8B939E]">
                Gemini reads the full transcription JSON + <span className="font-mono text-[#CBD2DC]">DeepLearning.json</span>, discovers self-contained non-linear topics (even when scattered across the video), avoids mid-sentence cuts, and outputs a Colab/Python FFmpeg trim+merge script (`Parts/` folder created only for multi-segment topics, lossless stream-copy attempt first with <span className="font-mono">veryslow / CRF 20 / audio copy</span> fallback).
              </p>
            </div>

            {/* Drive pickers for Transcription JSON & Input Video */}
            <div className="rounded-md border border-[#252A33] bg-[#101318] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#CBD2DC]">
                  <FolderOpen className="h-3.5 w-3.5 text-[#7CC4FA]" aria-hidden="true" />
                  <span>Select JSON &amp; Input Video from Google Drive</span>
                </div>
                <button
                  type="button"
                  disabled={driveJsonLoading || driveAuthBusy}
                  onClick={() => void handleLoadCompDriveFiles()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-[11px] font-medium text-[#E6E9ED] hover:bg-[#232933] disabled:opacity-50"
                >
                  {driveJsonLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {driveJsonFiles.length > 0 || driveVideos.length > 0
                      ? 'Refresh Drive Files'
                      : 'Load JSON & Videos from Drive'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-[#9AA2AE]">
                  <span className="inline-flex items-center gap-1.5">
                    <FileJson className="h-3.5 w-3.5 text-[#F6B86B]" aria-hidden="true" />
                    <span>Transcription JSON (Drive)</span>
                    {driveJsonFetching && (
                      <Loader2 className="h-3 w-3 animate-spin text-[#7CC4FA]" aria-hidden="true" />
                    )}
                  </span>
                  <select
                    value={selectedCompDriveJson?.id || ''}
                    disabled={driveJsonFetching || driveJsonFiles.length === 0}
                    onChange={(e) => void handleSelectCompDriveJson(e.target.value)}
                    className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED] disabled:opacity-50"
                  >
                    <option value="">
                      {driveJsonFiles.length > 0
                        ? '— Choose a JSON file from Drive —'
                        : 'Click "Load JSON & Videos from Drive" first'}
                    </option>
                    {driveJsonFiles.map((file) => (
                      <option key={file.id} value={file.id}>
                        {file.name}
                        {file.size ? ` (${formatBytesReadable(Number(file.size))})` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs text-[#9AA2AE]">
                  <span className="inline-flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5 text-[#7CC4FA]" aria-hidden="true" />
                    <span>Input Video (Drive — filename only)</span>
                  </span>
                  <select
                    value={selectedCompDriveVideo?.id || ''}
                    disabled={driveVideos.length === 0}
                    onChange={(e) => handleSelectCompDriveVideo(e.target.value)}
                    className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED] disabled:opacity-50"
                  >
                    <option value="">
                      {driveVideos.length > 0
                        ? '— Choose a video file from Drive —'
                        : 'Click "Load JSON & Videos from Drive" first'}
                    </option>
                    {driveVideos.map((file) => (
                      <option key={file.id} value={file.id}>
                        {file.name}
                        {file.size ? ` (${formatBytesReadable(Number(file.size))})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <label className="col-span-2 space-y-1 text-xs text-[#9AA2AE]">
                <span>Source video filename</span>
                <input
                  type="text"
                  value={compSourceVideo}
                  onChange={(e) => {
                    setCompSourceVideo(e.target.value);
                    if (selectedCompDriveVideo && e.target.value !== selectedCompDriveVideo.name) {
                      setSelectedCompDriveVideo(null);
                    }
                  }}
                  placeholder="talk_1080.mp4"
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-3 text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>FPS</span>
                <input
                  type="number"
                  value={compFps}
                  onChange={(e) => setCompFps(Number(e.target.value) || 30)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Preset</span>
                <select
                  value={compPreset}
                  onChange={(e) => setCompPreset(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2 text-xs text-[#E6E9ED]"
                >
                  <option value="veryslow">veryslow</option>
                  <option value="slower">slower</option>
                  <option value="slow">slow</option>
                  <option value="medium">medium</option>
                  <option value="veryfast">veryfast</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>CRF</span>
                <input
                  type="number"
                  min={14}
                  max={35}
                  value={compCrf}
                  onChange={(e) => setCompCrf(Number(e.target.value) || 20)}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 font-mono text-xs text-[#E6E9ED]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#CBD2DC]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compTryCopyMerge}
                  onChange={(e) => setCompTryCopyMerge(e.target.checked)}
                />
                <span>Try lossless stream-copy merge (`-c copy`) before re-encoding</span>
              </label>
              <label className="inline-flex items-center gap-2">
                <span className="text-[#9AA2AE]">Audio:</span>
                <select
                  value={compAudioMode}
                  onChange={(e) => setCompAudioMode(e.target.value as 'copy' | 'encode')}
                  className="h-7 rounded border border-[#2F353F] bg-[#111315] px-2 text-xs text-[#E6E9ED]"
                >
                  <option value="copy">copy</option>
                  <option value="encode">encode (AAC 192k)</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#8B939E]">
                <span>Transcription JSON input</span>
                {compJsonInput.length > 0 && (
                  <span
                    className={`font-mono ${
                      compJsonInput.length > COMPREHENSION_JSON_CHAR_LIMIT
                        ? 'text-[#F6B86B]'
                        : 'text-[#8B939E]'
                    }`}
                  >
                    {Math.round(compJsonInput.length / 1000)} KB
                    {compJsonInput.length > COMPREHENSION_JSON_CHAR_LIMIT
                      ? ' (auto-compacted on send)'
                      : ''}
                  </span>
                )}
              </div>
              <textarea
                rows={7}
                value={compJsonInput}
                onChange={(e) => {
                  setCompJsonInput(e.target.value);
                  if (selectedCompDriveJson) setSelectedCompDriveJson(null);
                  setCompNotice(null);
                }}
                placeholder="Select a JSON file from Google Drive above, run Step 2, or paste transcription JSON…"
                className="w-full rounded-md border border-[#252A33] bg-[#0E1014] p-3 font-mono text-[11px] text-[#CBD2DC]"
              />
            </div>

            {compNotice && (
              <div className="flex items-start gap-2 rounded border border-[#4D3B1F] bg-[#241C11] px-3 py-2 text-xs text-[#F6B86B]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{compNotice}</span>
              </div>
            )}

            {compError && (
              <div className="rounded border border-[#6E2D2C] bg-[#2B1718] px-3 py-2 text-xs text-[#F4A6A3]">
                {compError}
              </div>
            )}

            <button
              type="button"
              disabled={compBusy}
              onClick={() => void handleRunComprehension()}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-[#E86A33] px-4 text-xs font-semibold text-[#111315] hover:bg-[#F07A46] disabled:opacity-50"
            >
              {compBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Extract Topics &amp; Build Trim/Merge Script</span>
            </button>
          </div>

          {compPlan && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#E6E9ED]">
                    Extracted Topics ({compPlan.topics.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      downloadText(JSON.stringify(compPlan, null, 2), 'comprehension_plan.json', 'application/json')
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-[#323842] bg-[#1A1F26] px-2.5 text-[11px] text-[#CBD2DC]"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>JSON</span>
                  </button>
                </div>
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {compPlan.topics.map((topic, idx) => (
                    <div
                      key={`${topic.folder_name}-${idx}`}
                      className="rounded-md border border-[#252A33] bg-[#101318] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#F6B86B]">{topic.folder_name}</span>
                        <span className="font-mono text-[10px] text-[#8B939E]">
                          {topic.segments.length} seg{topic.segments.length === 1 ? '' : 's'}
                          {topic.segments.length > 1 ? ' (Parts/)' : ''}
                        </span>
                      </div>
                      <div className="font-semibold text-[#E6E9ED]">{topic.title_en}</div>
                      {topic.title_fa && <div className="text-[11px] text-[#CBD2DC]" dir="rtl">{topic.title_fa}</div>}
                      <p className="text-[11px] text-[#9AA2AE]">{topic.thesis_one_line}</p>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {topic.segments.map((s, si) => (
                          <span
                            key={`${s.seg_id}-${si}`}
                            className="rounded bg-[#1B2028] px-1.5 py-0.5 font-mono text-[9.5px] text-[#8CCBF5]"
                          >
                            {s.seg_id}: {s.start.toFixed(1)}–{s.end.toFixed(1)}s ({s.role})
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#E6E9ED]">
                    Python / Colab Trim &amp; Merge Script
                  </h3>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy('comp-py', compScript)}
                      className="inline-flex h-7 items-center gap-1 rounded border border-[#323842] bg-[#1A1F26] px-2.5 text-[11px] text-[#CBD2DC]"
                    >
                      {copiedId === 'comp-py' ? <Check className="h-3 w-3 text-[#9CE3B8]" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedId === 'comp-py' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadText(compScript, 'surgery_trim_merge.py')}
                      className="inline-flex h-7 items-center gap-1 rounded bg-[#E86A33] px-2.5 text-[11px] font-semibold text-[#111315]"
                    >
                      <Download className="h-3 w-3" />
                      <span>.py</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={18}
                  value={compScript}
                  className="w-full rounded-md border border-[#252A33] bg-[#0E1014] p-3 font-mono text-[10.5px] text-[#CBD2DC]"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── 4) AI FEEDBACK & DEEP LEARNING ───────────────────────────────── */}
      {section === 'feedback' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <form
            onSubmit={handleSubmitFeedback}
            className="lg:col-span-3 rounded-lg border border-[#2A2F38] bg-[#15181E] p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#E6E9ED]">
                <Brain className="h-4 w-4 text-[#C692F2]" aria-hidden="true" />
                <span>Log Process Feedback → Records.json &amp; Auto DeepLearning.json</span>
              </h2>
              <p className="text-xs text-[#8B939E]">
                Paste the ONE-GO Colab cell you ran (parameters are extracted automatically) and write your feedback on visuals, clips, comprehension, audio, or subtitles. Gemini immediately updates <span className="font-mono text-[#CBD2DC]">styles/DeepLearning.json</span> in AI-native format.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Category</span>
                <select
                  value={fbCategory}
                  onChange={(e) => setFbCategory(e.target.value as SurgeryRecordEntry['category'])}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED]"
                >
                  <option value="visual">Visual / Render</option>
                  <option value="clips">Clips / Trim &amp; Merge</option>
                  <option value="comprehension">Comprehension / Topics</option>
                  <option value="transcription">Transcription / SRT</option>
                  <option value="effects">Effects / Transitions</option>
                  <option value="audio">Audio / BGM</option>
                  <option value="general">General</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-[#9AA2AE]">
                <span>Outcome Rating</span>
                <select
                  value={fbRating}
                  onChange={(e) => setFbRating(e.target.value as SurgeryRecordEntry['rating'])}
                  className="h-9 w-full rounded-md border border-[#2F353F] bg-[#111315] px-2.5 text-xs text-[#E6E9ED]"
                >
                  <option value="good">Good — repeat this</option>
                  <option value="mixed">Mixed — refine</option>
                  <option value="bad">Bad — avoid / fix</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs text-[#9AA2AE]">
              <span>ONE-GO Colab cell used (optional — auto-extracts CONFIG parameters)</span>
              <textarea
                rows={4}
                value={fbOneGoSnippet}
                onChange={(e) => setFbOneGoSnippet(e.target.value)}
                placeholder="Paste the ONE-GO Colab Python cell you executed…"
                className="w-full rounded-md border border-[#2F353F] bg-[#0E1014] p-2.5 font-mono text-[10.5px] text-[#CBD2DC]"
              />
            </label>

            <label className="block space-y-1 text-xs text-[#9AA2AE]">
              <span>Your feedback</span>
              <textarea
                rows={4}
                value={fbText}
                onChange={(e) => setFbText(e.target.value)}
                placeholder="e.g. CRF 22 on VHS2 looked crisp, #Bokeh felt too slow before the first punchline, topic 2 should have included the opening callback…"
                className="w-full rounded-md border border-[#2F353F] bg-[#111315] p-2.5 text-xs text-[#E6E9ED]"
              />
            </label>

            {fbStatus && (
              <div className="rounded border border-[#2E4D3B] bg-[#14231A] px-3 py-2 text-xs text-[#9CE3B8]">
                {fbStatus}
              </div>
            )}
            {fbError && (
              <div className="rounded border border-[#6E2D2C] bg-[#2B1718] px-3 py-2 text-xs text-[#F4A6A3]">
                {fbError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={fbBusy}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#E86A33] px-4 text-xs font-semibold text-[#111315] hover:bg-[#F07A46] disabled:opacity-50"
              >
                {fbBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Record &amp; Auto-Update DeepLearning.json</span>
              </button>
              <button
                type="button"
                disabled={fbBusy || records.length === 0}
                onClick={() => void handleResynthesize()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#323842] bg-[#1A1F26] px-3 text-xs text-[#CBD2DC] hover:border-[#C692F2] disabled:opacity-45"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Re-synthesize All</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-lg border border-[#2B2636] bg-[#15121B] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#D8C5EC]">
                  DeepLearning.json (v{deepLearning.version})
                </h3>
                <span className="font-mono text-[10px] text-[#9AA2AE]">
                  {deepLearning.recordCountAnalyzed} analyzed
                </span>
              </div>
              {deepLearning.aiNativeRules.length === 0 ? (
                <p className="text-[11px] text-[#8B939E]">
                  No synthesized rules yet. Submit feedback on the left to start evolving Gemini&apos;s deep learning brain.
                </p>
              ) : (
                <ul className="space-y-1 text-[11px] leading-snug text-[#E6DCF2]">
                  {deepLearning.aiNativeRules.slice(0, 10).map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadText(JSON.stringify(deepLearning, null, 2), 'DeepLearning.json', 'application/json')
                }
                className="inline-flex h-7 items-center gap-1 rounded border border-[#3C334F] bg-[#1C1826] px-2.5 text-[10.5px] text-[#D8C5EC]"
              >
                <Download className="h-3 w-3" />
                <span>Export DeepLearning.json</span>
              </button>
            </div>

            <div className="rounded-lg border border-[#2A2F38] bg-[#15181E] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#E6E9ED]">
                  Records.json ({records.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(JSON.stringify(records, null, 2), 'Records.json', 'application/json')
                  }
                  className="text-[10.5px] text-[#7CC4FA] hover:underline"
                >
                  Export
                </button>
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {records.length === 0 ? (
                  <p className="text-[11px] text-[#8B939E]">No records logged yet.</p>
                ) : (
                  records.slice(0, 15).map((r) => (
                    <div key={r.id} className="rounded border border-[#252A33] bg-[#101318] p-2 text-[10.5px] space-y-0.5">
                      <div className="flex items-center justify-between font-mono text-[9.5px]">
                        <span className={r.rating === 'good' ? 'text-[#9CE3B8]' : r.rating === 'bad' ? 'text-[#F4A6A3]' : 'text-[#F6B86B]'}>
                          {r.rating.toUpperCase()} · {r.category}
                        </span>
                        <span className="text-[#7D8796]">{r.createdAt.slice(0, 10)}</span>
                      </div>
                      <p className="text-[#CBD2DC]">{r.feedback}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

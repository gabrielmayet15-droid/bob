import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Camera,
  Check,
  FileAudio,
  Loader2,
  Mic,
  MicOff,
  Receipt,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import type {
  AisleCategory,
  ErrandTiming,
  ParsedIntentKind,
  ParsedReviewItem,
} from '../types/bob';
import {
  AISLE_ORDER,
  formatChf,
  formatConfidenceSummary,
  getCategoryAccent,
} from '../utils/pantryLogic';
import {
  parseAudioWithGemini,
  parseIntentWithGemini,
  parseReceiptWithGemini,
} from '../services/bobAi';
import { renderSampleSwissReceiptDataUrl } from '../utils/sampleReceipt';

interface AddSheetProps {
  open: boolean;
  initialMode?: 'voice' | 'audio' | 'receipt';
  onClose: () => void;
  onConfirmItems: (items: ParsedReviewItem[]) => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const SAMPLE_VOICE_PROMPTS = [
  'Bought chicken, basmati rice, two avocados, and dish soap at Migros.',
  'Remind me to pick up the prescription at the pharmacy and drop off dry cleaning.',
];

export const AddSheet: React.FC<AddSheetProps> = ({
  open,
  initialMode = 'voice',
  onClose,
  onConfirmItems,
}) => {
  const [mode, setMode] = useState<'voice' | 'audio' | 'receipt'>(initialMode);
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detectedStore, setDetectedStore] = useState<string | null>(null);
  const [detectedDate, setDetectedDate] = useState<string | null>(null);
  const [ruleSummary, setRuleSummary] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<ParsedReviewItem[] | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
    } else {
      recognitionRef.current?.stop();
      mediaRecorderRef.current?.stop();
      setIsListening(false);
      setIsRecordingAudio(false);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const speechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechCtor) {
      setError('Live speech dictation is unavailable in this browser—use Audio clip or type below.');
      return;
    }

    setError(null);
    const recognition = new SpeechCtor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript ?? '';
      if (text) {
        setTranscript((prev) => (prev ? `${prev} ${text}` : text));
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      setError('Could not hear microphone clearly. You can type your note instead.');
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const handleParseVoice = async (textOverride?: string) => {
    const query = (textOverride ?? transcript).trim();
    if (!query) {
      setError('Tell Bob what you bought or need to do first.');
      return;
    }
    setError(null);
    setIsParsing(true);
    try {
      const items = await parseIntentWithGemini(query);
      if (items.length === 0) {
        setError('Bob could not find any items in that note. Try naming an item or task.');
        return;
      }
      setDetectedStore(null);
      setDetectedDate(null);
      setRuleSummary('Auto-sorted intent & aisle categories with confidence grading.');
      setReviewItems(items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to parse with Bob.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const processAudioDataUrl = async (dataUrl: string, mimeType: string) => {
    setError(null);
    setIsParsing(true);
    try {
      const result = await parseAudioWithGemini(dataUrl, mimeType);
      setDetectedStore(null);
      setDetectedDate(null);
      setRuleSummary(
        result.ruleChecks ||
          (result.transcript ? `Heard: "${result.transcript}"` : 'Audio parsed and graded.')
      );
      if (result.items.length === 0) {
        setError('Heard audio, but no pantry or errand items were found.');
        return;
      }
      setReviewItems(result.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse audio.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void processAudioDataUrl(reader.result, file.type || 'audio/mp3');
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleAudioRecording = async () => {
    if (isRecordingAudio) {
      mediaRecorderRef.current?.stop();
      setIsRecordingAudio(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Audio recording is not supported in this browser. Upload an audio file instead.');
      return;
    }

    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            void processAudioDataUrl(reader.result, blob.type || 'audio/webm');
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
    } catch {
      setError('Microphone access was blocked. Upload an audio clip or type your note instead.');
    }
  };

  const processReceiptDataUrl = async (dataUrl: string, mimeType: string) => {
    setReceiptPreview(dataUrl);
    setError(null);
    setIsParsing(true);
    try {
      const result = await parseReceiptWithGemini(dataUrl, mimeType);
      setDetectedStore(result.store);
      setDetectedDate(result.date);
      setRuleSummary(
        result.ruleChecks ||
          `OCR overall confidence ${result.overallConfidence}% · bags & discounts skipped`
      );
      setReviewItems(result.items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not read receipt.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void processReceiptDataUrl(reader.result, file.type || 'image/jpeg');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleTrySampleReceipt = () => {
    const dataUrl = renderSampleSwissReceiptDataUrl();
    if (!dataUrl) return;
    void processReceiptDataUrl(dataUrl, 'image/png');
  };

  const updateReviewItem = (
    id: string,
    patch: Partial<ParsedReviewItem>
  ) => {
    setReviewItems((prev) =>
      prev ? prev.map((item) => (item.id === id ? { ...item, ...patch } : item)) : null
    );
  };

  const handleSaveReview = () => {
    if (!reviewItems) return;
    onConfirmItems(reviewItems);
    setReviewItems(null);
    setTranscript('');
    setReceiptPreview(null);
    setDetectedStore(null);
    setDetectedDate(null);
    setRuleSummary(null);
    onClose();
  };

  const confirmedCount =
    reviewItems?.filter((i) => i.confirmed && i.name.trim()).length ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add to Bob"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {reviewItems ? 'Review, rules & confidence' : 'Tell or show Bob'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add sheet"
            className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error ? (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-300"
            >
              {error}
            </div>
          ) : null}

          {!reviewItems ? (
            <>
              {/* 3-Mode Switch: Text & mic | Audio clip | Scan receipt */}
              <div
                role="tablist"
                aria-label="Input method"
                className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'voice'}
                  onClick={() => setMode('voice')}
                  className={`min-h-[42px] rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    mode === 'voice'
                      ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span>Voice & text</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'audio'}
                  onClick={() => setMode('audio')}
                  className={`min-h-[42px] rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    mode === 'audio'
                      ? 'bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <AudioLines className="w-4 h-4" />
                  <span>Audio clip</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'receipt'}
                  onClick={() => setMode('receipt')}
                  className={`min-h-[42px] rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    mode === 'receipt'
                      ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Receipt className="w-4 h-4" />
                  <span>Receipt</span>
                </button>
              </div>

              {mode === 'voice' ? (
                <div className="space-y-4">
                  <div className="flex flex-col items-center text-center py-2">
                    <button
                      type="button"
                      onClick={toggleListening}
                      aria-label={
                        isListening ? 'Stop listening' : 'Hey Bob, start speaking'
                      }
                      className={`w-16 h-16 rounded-full flex items-center justify-center transition-transform active:scale-95 cursor-pointer ${
                        isListening
                          ? 'bg-rose-600 text-white shadow-lg'
                          : 'bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-md'
                      }`}
                    >
                      {isListening ? (
                        <MicOff className="w-7 h-7" />
                      ) : (
                        <Mic className="w-7 h-7" />
                      )}
                    </button>
                    <p className="mt-2.5 text-sm font-medium text-slate-800 dark:text-slate-200">
                      {isListening
                        ? 'Listening… tap to finish'
                        : speechSupported
                          ? 'Tap to speak, or type below'
                          : 'Type what you bought or need to do'}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="bob-voice-textarea"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                    >
                      Your note to Bob
                    </label>
                    <textarea
                      id="bob-voice-textarea"
                      rows={3}
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                      placeholder="e.g. Bought chicken, rice, two avocados, and dish soap — also remind me to pick up the prescription."
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Quick examples:
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {SAMPLE_VOICE_PROMPTS.map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => setTranscript(sample)}
                          className="text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                        >
                          “{sample}”
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleParseVoice()}
                    disabled={isParsing || !transcript.trim()}
                    className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                  >
                    {isParsing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Sorting & scoring confidence…</span>
                      </>
                    ) : (
                      <span>Sort & score with Bob</span>
                    )}
                  </button>
                </div>
              ) : mode === 'audio' ? (
                <div className="space-y-4">
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleAudioFileChange}
                    className="hidden"
                  />

                  <div className="rounded-2xl border border-dashed border-violet-300 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/20 p-6 text-center space-y-3">
                    <FileAudio className="w-8 h-8 mx-auto text-violet-600 dark:text-violet-400" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Record or upload a voice memo
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        Bob transcribes your audio, checks rules, sorts into categories, and assigns confidence scores.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void toggleAudioRecording()}
                        disabled={isParsing}
                        className={`w-full sm:w-auto min-h-[44px] px-4 rounded-xl text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                          isRecordingAudio
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-violet-600 hover:bg-violet-700'
                        }`}
                      >
                        {isRecordingAudio ? (
                          <>
                            <Square className="w-4 h-4" />
                            <span>Stop & parse recording</span>
                          </>
                        ) : (
                          <>
                            <Mic className="w-4 h-4" />
                            <span>Record voice memo</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => audioInputRef.current?.click()}
                        disabled={isParsing || isRecordingAudio}
                        className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                        <span>Upload audio file</span>
                      </button>
                    </div>
                  </div>

                  {isParsing ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-sm text-slate-600 dark:text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                      <span>Transcribing audio & grading items…</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <div className="rounded-2xl border border-dashed border-sky-300 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/20 p-6 text-center space-y-3">
                    <Camera className="w-8 h-8 mx-auto text-sky-600 dark:text-sky-400" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Snap or upload a Swiss receipt
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        Works with Migros, Coop, and Lidl (DE/FR/EN). Bob skips bags, deposits, and discounts automatically.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isParsing}
                        className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Choose photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTrySampleReceipt}
                        disabled={isParsing}
                        className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                        <span>Try sample Migros receipt</span>
                      </button>
                    </div>
                  </div>

                  {isParsing ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-sm text-slate-600 dark:text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                      <span>Reading Swiss receipt items & scoring confidence…</span>
                    </div>
                  ) : null}

                  {receiptPreview && !isParsing ? (
                    <div className="flex justify-center">
                      <img
                        src={receiptPreview}
                        alt="Uploaded receipt preview"
                        className="max-h-48 rounded-xl border border-slate-200 dark:border-slate-800 object-contain"
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            /* One-tap Review Sheet with Rules Check & Confidence Scores */
            <div className="space-y-4">
              {ruleSummary ? (
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{ruleSummary}</span>
                </div>
              ) : null}

              {detectedStore ? (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Store: <strong className="text-slate-800 dark:text-slate-200">{detectedStore}</strong>
                    {detectedDate ? ` · ${detectedDate}` : ''}
                  </span>
                  <span>{reviewItems.length} items found</span>
                </div>
              ) : null}

              <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
                {reviewItems.map((item) => {
                  const confidence = formatConfidenceSummary(item.confidenceScore);
                  const accent = getCategoryAccent(item.category);

                  return (
                    <li key={item.id} className="p-3.5 bg-white dark:bg-[#171C22] space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateReviewItem(item.id, { confirmed: !item.confirmed })
                          }
                          aria-label={`Toggle ${item.name}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                              item.confirmed
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {item.confirmed ? <Check className="w-3.5 h-3.5" /> : null}
                          </span>
                        </button>

                        <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dotClass}`} />

                        <input
                          type="text"
                          aria-label="Item name"
                          value={item.name}
                          onChange={(e) =>
                            updateReviewItem(item.id, { name: e.target.value })
                          }
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-slate-100"
                        />

                        <span className={`text-xs font-semibold tabular-nums shrink-0 ${confidence.textClass}`}>
                          {confidence.label}
                        </span>

                        {item.priceChf ? (
                          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {formatChf(item.priceChf)}
                          </span>
                        ) : null}
                      </div>

                      {item.ruleNotes ? (
                        <p className="pl-12 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.ruleNotes}
                        </p>
                      ) : null}

                      <div className="pl-12 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <select
                          aria-label={`Action type for ${item.name}`}
                          value={item.kind}
                          onChange={(e) =>
                            updateReviewItem(item.id, {
                              kind: e.target.value as ParsedIntentKind,
                            })
                          }
                          className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <option value="pantry_add">Add to Pantry</option>
                          <option value="grocery_need">Grocery Errand</option>
                          <option value="errand">General Errand</option>
                        </select>

                        <input
                          type="text"
                          aria-label={`Place for ${item.name}`}
                          value={item.place}
                          onChange={(e) =>
                            updateReviewItem(item.id, { place: e.target.value })
                          }
                          placeholder="Place"
                          className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        />

                        <select
                          aria-label={`Category for ${item.name}`}
                          value={item.category}
                          onChange={(e) =>
                            updateReviewItem(item.id, {
                              category: e.target.value as AisleCategory,
                            })
                          }
                          className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          {AISLE_ORDER.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>

                        {item.kind === 'pantry_add' ? (
                          <div className="flex items-center px-2 py-1.5 text-slate-500 dark:text-slate-400 tabular-nums">
                            Est. {item.shelfLifeDays}d fresh
                          </div>
                        ) : (
                          <select
                            aria-label={`Timing for ${item.name}`}
                            value={item.timing}
                            onChange={(e) =>
                              updateReviewItem(item.id, {
                                timing: e.target.value as ErrandTiming,
                              })
                            }
                            className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <option value="today">Today</option>
                            <option value="this_week">This week</option>
                            <option value="anytime">Anytime</option>
                          </select>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReviewItems(null)}
                  className="min-h-[48px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleSaveReview}
                  disabled={confirmedCount === 0}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save {confirmedCount} items to Bob</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

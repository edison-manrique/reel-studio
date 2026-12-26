export type MediaKind = 'video' | 'image' | 'audio' | 'synth-video' | 'synth-audio';

export type TransitionType =
  | 'none'
  | 'fade'
  | 'fade-black'
  | 'slide-left'
  | 'slide-right'
  | 'wipe-left'
  | 'zoom-in';

export type TextAnimation = 'none' | 'fade' | 'slide-up' | 'pop' | 'typewriter';

export type TextAlignMode = 'left' | 'center' | 'right';

export type AspectRatioId = '16:9' | '9:16' | '1:1' | '4:5' | '21:9';

export type ExportResolutionId = '720p' | '1080p' | '1440p' | '2160p';

export type ExportFormatId = 'mp4' | 'webm' | 'mov' | 'gif';

export type ExportEngineId = 'webcodecs' | 'ffmpeg';

export type SidebarTabId = 'media' | 'overlays' | 'transitions' | 'audio' | 'text' | 'color';

export type SynthSceneId =
  | 'aurora-cinema'
  | 'sunset-horizon'
  | 'architectural-grid'
  | 'studio-ocean';

export type SynthAudioId = 'ambient-horizon' | 'pulse-studio' | 'warm-keys';

export interface ColorGrade {
  brightness: number; // 0.5 to 1.5, default 1
  contrast: number; // 0.5 to 1.5, default 1
  saturation: number; // 0 to 2, default 1
  blur: number; // 0 to 12 px, default 0
  grayscale: number; // 0 to 1, default 0
  sepia: number; // 0 to 1, default 0
  vignette: number; // 0 to 1, default 0
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  objectUrl?: string;
  file?: File;
  thumbnailUrl: string;
  synthScene?: SynthSceneId;
  synthAudio?: SynthAudioId;
  waveformPeaks?: number[];
  sampleRate?: number;
  sizeBytes?: number;
}

export interface VideoClip {
  id: string;
  assetId: string;
  name: string;
  start: number; // Calculated timeline start position (seconds)
  sourceDuration: number; // Original asset duration (seconds)
  trimStart: number; // Offset into source asset (seconds)
  trimEnd: number; // End offset inside source asset (seconds)
  speed: number; // 0.5 to 2.0
  volume: number; // 0 to 1
  muted: boolean;
  transitionIn: TransitionType;
  transitionDuration: number; // seconds
  colorGrade: ColorGrade;
}

export interface AudioClip {
  id: string;
  assetId: string;
  name: string;
  start: number; // Timeline start position (seconds)
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
  volume: number; // 0 to 1.5
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  muted: boolean;
}

export interface TextOverlay {
  id: string;
  text: string;
  start: number; // Timeline start (seconds)
  duration: number; // Timeline duration (seconds)
  fontFamily: string;
  fontSize: number; // px relative to 1080p height
  fontWeight: number; // 400..900
  color: string;
  backgroundColor: string;
  backgroundOpacity: number; // 0 to 1
  strokeColor: string;
  strokeWidth: number; // 0 to 12 px
  shadow: boolean;
  align: TextAlignMode;
  x: number; // 0 to 1 (normalized canvas center X)
  y: number; // 0 to 1 (normalized canvas center Y)
  lineHeight: number;
  letterSpacing: number;
  animation: TextAnimation;
  fadeIn?: number; // seconds at start
  fadeOut?: number; // seconds at end
  animDuration?: number; // seconds for movement/pop/typewriter reveal
  layer?: number; // z-order index (higher draws on top)
}

export interface ImageOverlay {
  id: string;
  assetId: string;
  name: string;
  start: number;
  duration: number;
  x: number; // 0 to 1
  y: number; // 0 to 1
  scale: number; // 0.05 to 1.5 (fraction of canvas width)
  opacity: number; // 0 to 1
  rotation: number; // degrees -180..180
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  layer: number; // z-order index
}

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'custom';

export interface WatermarkConfig {
  enabled: boolean;
  mode: 'text' | 'image';
  assetId?: string;
  text: string;
  position: WatermarkPosition;
  x: number; // 0 to 1 (for custom)
  y: number; // 0 to 1 (for custom)
  scale: number; // 0.05 to 0.5
  opacity: number; // 0.05 to 1
  margin: number; // 0 to 0.15 normalized edge margin
  color: string;
  fontFamily: string;
}

export interface EditorProject {
  title: string;
  aspectRatio: AspectRatioId;
  fps: 24 | 30 | 60;
  backgroundColor: string;
  videoClips: VideoClip[];
  audioClips: AudioClip[];
  textOverlays: TextOverlay[];
  imageOverlays?: ImageOverlay[];
  watermark?: WatermarkConfig;
}

export type SelectionTarget =
  | { kind: 'video'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'transition'; clipId: string }
  | null;

export interface ExportSettings {
  engine: ExportEngineId;
  format: ExportFormatId;
  resolution: ExportResolutionId;
  fps: 24 | 30 | 60;
  videoBitrateMbps: number;
  audioBitrateKbps: number;
  preferHardware: boolean;
  includeAudio: boolean;
  fileName: string;
}

export interface EncoderCapabilities {
  webCodecsAvailable: boolean;
  hardwareH264: boolean;
  softwareH264: boolean;
  hardwareVP9: boolean;
  hardwareAV1: boolean;
  aacEncoder: boolean;
  supportedH264Codec: string | null;
  sharedArrayBufferAvailable: boolean;
  userAgentSummary: string;
}

export interface ExportProgress {
  phase: 'preparing' | 'loading-ffmpeg' | 'rendering' | 'encoding' | 'muxing' | 'done' | 'error';
  percent: number;
  message: string;
  currentFrame?: number;
  totalFrames?: number;
  usedHardware?: boolean;
  etaSeconds?: number;
}

export interface MediaRuntimeEntry {
  asset: MediaAsset;
  videoEl?: HTMLVideoElement;
  imageEl?: HTMLImageElement;
  audioBuffer?: AudioBuffer;
  lastFrameCanvas?: HTMLCanvasElement;
}

export const DEFAULT_WATERMARK: WatermarkConfig = {
  enabled: false,
  mode: 'text',
  text: 'Reel Studio',
  position: 'bottom-right',
  x: 0.88,
  y: 0.9,
  scale: 0.16,
  opacity: 0.55,
  margin: 0.04,
  color: '#FFFFFF',
  fontFamily: 'Montserrat',
};

export interface TimelineFrameState {
  primaryClip: VideoClip | null;
  primarySourceTime: number;
  secondaryClip: VideoClip | null;
  secondarySourceTime: number;
  transitionType: TransitionType;
  transitionProgress: number; // 0 -> 1 (0 = full primary/outgoing, 1 = full secondary/incoming)
}

export const DEFAULT_COLOR_GRADE: ColorGrade = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  vignette: 0.12,
};

export const TRANSITION_OPTIONS: ReadonlyArray<{
  id: TransitionType;
  label: string;
  description: string;
}> = [
  { id: 'none', label: 'Corte directo', description: 'Cambio inmediato sin mezcla.' },
  { id: 'fade', label: 'Fundido cruzado', description: 'Disolvencia suave entre planos.' },
  { id: 'fade-black', label: 'Fundido a negro', description: 'Transición cinematográfica a negro.' },
  { id: 'slide-left', label: 'Deslizar izquierda', description: 'El siguiente clip entra desde la derecha.' },
  { id: 'slide-right', label: 'Deslizar derecha', description: 'El siguiente clip entra desde la izquierda.' },
  { id: 'wipe-left', label: 'Barrido horizontal', description: 'Cortina lineal revelando el plano entrante.' },
  { id: 'zoom-in', label: 'Zoom suave', description: 'Acercamiento óptico con disolvencia.' },
];

export const ASPECT_RATIO_OPTIONS: ReadonlyArray<{
  id: AspectRatioId;
  label: string;
  widthRatio: number;
  heightRatio: number;
}> = [
  { id: '16:9', label: '16:9 Horizontal', widthRatio: 16, heightRatio: 9 },
  { id: '9:16', label: '9:16 Vertical', widthRatio: 9, heightRatio: 16 },
  { id: '1:1', label: '1:1 Cuadrado', widthRatio: 1, heightRatio: 1 },
  { id: '4:5', label: '4:5 Retrato', widthRatio: 4, heightRatio: 5 },
  { id: '21:9', label: '21:9 Cine', widthRatio: 21, heightRatio: 9 },
];

export const COLOR_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  grade: ColorGrade;
}> = [
  { id: 'original', label: 'Original', grade: { ...DEFAULT_COLOR_GRADE, vignette: 0 } },
  {
    id: 'cinema',
    label: 'Cine cálido',
    grade: { brightness: 1.02, contrast: 1.14, saturation: 0.94, blur: 0, grayscale: 0, sepia: 0.14, vignette: 0.28 },
  },
  {
    id: 'vivid',
    label: 'Vívido',
    grade: { brightness: 1.05, contrast: 1.12, saturation: 1.32, blur: 0, grayscale: 0, sepia: 0, vignette: 0.08 },
  },
  {
    id: 'noir',
    label: 'Blanco y negro',
    grade: { brightness: 1.02, contrast: 1.24, saturation: 0, blur: 0, grayscale: 1, sepia: 0, vignette: 0.35 },
  },
  {
    id: 'vintage',
    label: 'Analógico',
    grade: { brightness: 0.98, contrast: 0.96, saturation: 0.8, blur: 0, grayscale: 0, sepia: 0.38, vignette: 0.32 },
  },
  {
    id: 'crisp',
    label: 'Editorial',
    grade: { brightness: 1.04, contrast: 1.16, saturation: 1.06, blur: 0, grayscale: 0, sepia: 0.04, vignette: 0.14 },
  },
];

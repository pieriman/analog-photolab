export type FilmMode = "color" | "slide" | "bw";
export type ViewId =
  | "view-home"
  | "view-load"
  | "view-camera"
  | "view-polaroid"
  | "view-polaroid-gallery"
  | "view-disposable-load"
  | "view-vintage-camera"
  | "view-vintage-lab"
  | "view-darkroom"
  | "view-contact"
  | "view-pro-simulator";

export type CameraMode35mm = "AUTO" | "AV" | "TV" | "M";
export type FacingMode = "environment" | "user";
export type FlashHardwareMode = "none" | "screen" | "flash" | "torch";
export type VintageDecadeId = "1940s" | "1950s" | "1960s" | "1970s" | "1980s" | "1990s" | "1999";
export type VintageDateMode = "era" | "today" | "off";
export type StampStyle =
  | "archival-stamp"
  | "kodachrome-serif"
  | "mod-geometric"
  | "retro-groovy"
  | "quartz"
  | "dot-matrix"
  | "compact-lcd"
  | "y2k-quartz";

export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number
];
export type Vec3 = [number, number, number];

export interface BaseIsoProfile {
  iso: number;
  grain: number;
  grainSize: number;
  contrast: number;
  toe: number;
  saturation: number;
  bloom: number;
}

export interface FilmPresetDefaults {
  toe: number;
  shoulder: number;
  contrast: number;
  temp: number;
  tint: number;
  saturation: number;
  halation: number;
  bloom: number;
  grain: number;
  grainSize: number;
}

export interface FilmStock {
  id: string;
  name: string;
  iso: number;
  mode: FilmMode;
  toe: number;
  shoulder: number;
  contrast: number;
  temp: number;
  tint: number;
  saturation: number;
  shadowTemp: number;
  highTemp: number;
  halation: number;
  halThreshold: number;
  bloom: number;
  grain: number;
  grainSize: number;
  matrix: Mat3;
  customColor?: string;
  _baseIsoProfile?: BaseIsoProfile;
  _presetDefaults?: FilmPresetDefaults;
  _isUserClone?: boolean;
}

export interface BrandProfile {
  keys: string[];
  brand: string;
  color: string;
  text: string;
  bg: string;
}

export interface ResolvedBrandTheme {
  brand: string;
  color: string;
  bg: string;
  text: string;
  isRecognizedBrand: boolean;
}

export interface PaperStock {
  id: string;
  name: string;
  isBW: boolean;
  isPositiveDirect?: boolean;
  desc: string;
  swatch: string;
  baseTint: Vec3;
  shadowTint: Vec3;
  highTint: Vec3;
  dmax: number;
  contrastOffset: number;
  satMult: number;
  texture: number;
  sheen: number;
}

export interface PrintPreset {
  id: string;
  name: string;
  sub: string;
  paperId: string;
  time: number;
  grade: number;
  cyan: number;
  mag: number;
  yel: number;
  burn: number;
  border: "none" | "white";
  tonerType: number;
  tonerAmount: number;
}

export interface DefectItem {
  active: boolean;
  intensity: number;
}

export interface FrameDefects {
  seed: number;
  lightLeak: DefectItem;
  chemStain: DefectItem;
  agedPaper: DefectItem;
  scratches: DefectItem;
}

export interface ColorGrade {
  shadowLift: Vec3;
  midGain: Vec3;
  highGain: Vec3;
}

export interface OpticsConfig {
  ca?: number;
  barrel?: number;
  softness?: number;
  focusSoftness?: number;
  fadeBlack?: number;
  flashFalloff?: number;
  edgeBleed?: number;
  vignette?: number;
  bloom?: number;
  orthoBW?: boolean;
}

export interface PrintState {
  presetId: string;
  paperId: string;
  time: number;
  enlargerApIdx: number;
  grade: number;
  cyan: number;
  mag: number;
  yel: number;
  tonerType: number;
  tonerAmount: number;
  testStrip: boolean;
  burn: number;
  border: "none" | "white";
  borderThickness: number;
  grainScale: number;
  paperTexScale: number;
  zoom: number;
  rotation: number;
  panX: number;
  panY: number;
  autoCropRotate: boolean;
  darkroomPhysics: boolean;
  bwFilter: "none" | "yellow" | "orange" | "red" | "green";
  defects: FrameDefects;
}

export interface FilmRollMeta {
  id: string;
  createdAt: number;
  film: FilmStock;
  capacity: number;
  eiISO?: number;
  status: "shooting" | "rewound" | "developed";
  pushStops: number;
  devDefects: {
    lightLeaks: boolean;
    chemStains: boolean;
    agedPaper: boolean;
  };
  frameIds: string[];
}

export interface FilmFrameRecord {
  id: string;
  rollId: string;
  number: number;
  exposureEV: number;
  aperture: number;
  shutterLabel: string;
  mode: CameraMode35mm;
  flash: boolean;
  hardwareFlashFired: boolean;
  lightingShift: number;
  optics: OpticsConfig;
  starred: boolean;
  savedLocally: boolean;
  defectSeed: number;
  defects: FrameDefects;
  printState?: Omit<PrintState, "defects" | "testStrip">;
  rawBlob?: Blob | null;
  negThumbBlob?: Blob | null;
  thumbBlob?: Blob | null;
}

export interface FilmRollHydrated extends FilmRollMeta {
  frames: FilmFrameRecord[];
}

export interface PolaroidStock {
  id: string;
  name: string;
  tag: string;
  desc: string;
  format: "classic" | "round" | "go";
  totalRatio: number;
  imgRatio: number;
  padSideFrac: number;
  mmLabel: string;
  surface: string;
  devSeconds: number;
  previewGrad: string;
  optics: OpticsConfig;
  colorGrade: ColorGrade;
  film: FilmStock;
}

export interface PolaroidFrameStyle {
  id: string;
  name: string;
  bg: string;
  text: string;
  innerBorder: string;
}

export interface PolaroidFont {
  id: string;
  name: string;
  family: string;
  label: string;
  css: string;
  weight: string;
  sizeMul: number;
}

export interface PolaroidInkColor {
  id: string;
  name: string;
  hex: string | null;
}

export interface AnalogSticker {
  id: string;
  label: string;
  defaultBorder: boolean;
  svg: string;
}

export interface StickerCategory {
  id: string;
  name: string;
  type?: "analog";
  emojis?: string[];
}

export interface PlacedSticker {
  id: string;
  type: "analog" | "emoji";
  value: string;
  whiteBorder: boolean;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface PolaroidShot {
  id: string;
  createdAt: number;
  devStartedAt: number;
  devDurationMs: number;
  devBoostMs: number;
  devCompleted: boolean;
  stockId: string;
  frameId: string;
  caption: string;
  fontId: string;
  inkColor: string | null;
  stickers: PlacedSticker[];
  flash: boolean;
  starred: boolean;
  savedLocally: boolean;
  width: number;
  height: number;
  innerBlob?: Blob | null;
  sheetBlob?: Blob | null;
  thumbBlob?: Blob | null;
}

export interface VintageDecade {
  id: VintageDecadeId;
  name: string;
  subtitle: string;
  vfSpec: string;
  tag: string;
  yearStamp: string;
  stampStyle: StampStyle;
  color: string;
  textColor: string;
  stampColor: string;
  leakMode?: 0 | 1 | 2;
  cameraModel?: string;
  filmStock?: string;
  eraLabel?: string;
  bodyHeadline?: string;
  bodyInstructions?: string;
  bodySpecLine?: string;
  isDisposable?: boolean;
  lensLabel?: string;
  focalLengthMm?: number;
  eqFocalLengthMm?: number;
  fovZoom?: number;
  aperture?: number;
  shutterSec?: number;
  shutterLabel?: string;
  flashShutterSec?: number;
  iso?: number;
  ev100?: number;
  evBase: number;
  optics: {
    ca: number;
    barrel: number;
    softness: number;
    vignette: number;
    bloom: number;
  };
  emulsion: {
    isBW: boolean;
    orthoBW: boolean;
    toe: number;
    contrast: number;
    shoulder: number;
    saturation: number;
    temp: number;
    tint: number;
    matrix: Mat3;
    halation: number;
    halThreshold: number;
    grain: number;
    grainSize: number;
  };
  labGrade: ColorGrade;
  aging: {
    leakProb: number;
    chemProb: number;
    agedProb: number;
    scratchProb: number;
  };
}

export interface VintageEdit {
  enabled: boolean;
  decadeId: VintageDecadeId;
  showStamp: boolean;
  rotation: number;
  seed: number;
  focusSoftness: number;
  lightLeak: number;
  chemStain: number;
  agedPaper: number;
  scratches: number;
  bloom: number;
  ca: number;
  vignette: number;
  ev: number;
}

export interface VintageRollMeta {
  id: string;
  createdAt: number;
  decadeId: VintageDecadeId;
  capacity: number;
  status: "shooting" | "developed";
  mixedEras?: boolean;
  frameIds: string[];
}

export interface VintageFrameRecord {
  id: string;
  rollId: string;
  number: number;
  decadeId: VintageDecadeId;
  flash: boolean;
  hardwareFlashFired: boolean;
  randomAtShot: boolean;
  nearFocusSoftness: number;
  exposureEV?: number;
  shotSeed: number;
  starred: boolean;
  savedLocally: boolean;
  stamp: string;
  dateModeAtShot: VintageDateMode;
  dateMMDD: string;
  todayYY: string;
  vintageEdit: VintageEdit | null;
  rawBlob?: Blob | null;
  thumbBlob?: Blob | null;
}

export interface VintageRollHydrated extends VintageRollMeta {
  frames: VintageFrameRecord[];
}

export interface ActiveCamCaps {
  deviceId: string | null;
  hasTorch: boolean;
  hasFlash: boolean;
  mode: FlashHardwareMode;
}

export interface ActiveFlashCapability {
  available: boolean;
  mode: FlashHardwareMode;
  label: string;
}

export interface BestCameraInfo {
  deviceId: string;
  label: string;
  maxW: number;
  maxH: number;
  hasTorch: boolean;
  score: number;
}

export interface RenderParams {
  maxDim?: number | null;
  zoom?: number;
  rotation?: number;
  autoCropRotate?: boolean;
  panX?: number;
  panY?: number;
  showOriginal?: boolean;

  barrel?: number;
  ca?: number;
  softness?: number;
  focusSoftness?: number;
  vignette?: number;
  flashFalloff?: number;

  exposure?: number;
  stripEVMode?: boolean;
  wbGain?: Vec3;
  toe?: number;
  fadeBlack?: number;
  shoulder?: number;
  contrast?: number;

  isBW?: boolean;
  orthoBW?: boolean;
  matrix?: Mat3;
  saturation?: number;
  vibrance?: number;
  shadowTint?: Vec3;
  highlightTint?: Vec3;
  bwWeights?: Vec3;
  shadowLift?: Vec3;
  midGain?: Vec3;
  highGain?: Vec3;
  isPolaroid?: boolean;

  halation?: number;
  halThreshold?: number;
  bloom?: number;
  bloomWarmth?: number;

  paperEnabled?: boolean;
  paperIsBW?: boolean;
  paperIsPositiveDirect?: boolean;
  bwGrade?: number;
  paperDmax?: number;
  paperBaseTint?: Vec3;
  paperShadowTint?: Vec3;
  paperHighTint?: Vec3;
  paperTexture?: number;
  paperSheen?: number;
  edgeBurn?: number;
  tonerType?: number;
  tonerAmount?: number;
  testStrip?: boolean;

  negativeMode?: 0 | 1 | 2;
  leakMode?: 0 | 1 | 2;
  defectSeed?: number;
  lightLeak?: number;
  chemStain?: number;
  agedPaper?: number;
  scratches?: number;

  grain?: number;
  grainSize?: number;
}

export interface BackupPayload {
  app: "AnalogPhotoLab";
  version: string;
  exportedAt: string;
  films: FilmStock[];
  rolls: Array<Record<string, unknown>>;
  vintageRolls: Array<Record<string, unknown>>;
  polaroidShots: Array<Record<string, unknown>>;
}

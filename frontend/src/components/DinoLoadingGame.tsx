import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Flame, RotateCcw, Sparkles, Volume2, VolumeX, Zap } from "lucide-react";

type ObstacleType = "cactus" | "cactus-tall" | "cactus-double" | "ptero";

interface Obstacle {
  id: number;
  type: ObstacleType;
  x: number;
  y: number;
  width: number;
  height: number;
  baseY: number;
  phase: number;
  scored: boolean;
  nearMissed: boolean;
  warned?: boolean;
}

interface Coin {
  id: number;
  x: number;
  y: number;
  baseY: number;
  size: number;
  phase: number;
  collected: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  kind?: "dot" | "ring" | "spark" | "star";
  angle?: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface Afterimage {
  x: number;
  y: number;
  w: number;
  h: number;
  tilt: number;
  sx: number;
  sy: number;
  alpha: number;
  tint: string;
  frameIdx: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface Ember {
  x: number;
  y: number;
  size: number;
  speed: number;
  driftY: number;
  phase: number;
  color: string;
}

interface Scarfpnt {
  x: number;
  y: number;
}

interface Sprites {
  backdrop: HTMLImageElement;
  dinoFrames: HTMLImageElement[];
  cactus: HTMLImageElement;
  ptero: HTMLImageElement;
  coin: HTMLImageElement;
}

const RUN_CYCLE_ORDER = [0, 1, 2, 1] as const; // Contact -> Passing -> Leap -> Passing

const WORLD_WIDTH = 920;
const WORLD_HEIGHT = 250;
const GROUND_Y = 206;

const DINO_X = 96;
const DINO_RUN_W = 80;
const DINO_RUN_H = 54;
const DINO_DUCK_W = 86;
const DINO_DUCK_H = 36;

// Snappy platformer-grade physics
const BASE_SPEED = 330;
const MAX_SPEED = 660;
const JUMP_VELOCITY = -590;
const DOUBLE_JUMP_VELOCITY = -520;
const GRAVITY_UP = 1500;
const GRAVITY_DOWN = 2280;
const FAST_FALL_VELOCITY = 990;
const COYOTE_TIME = 0.11;
const JUMP_BUFFER_TIME = 0.13;
const COMBO_DURATION = 4.0;
const MAGNET_RADIUS = 96;

const BEST_SCORE_STORAGE_KEY = "policyagentx_dino_best_v3";
const LEGACY_BEST_SCORE_KEYS = ["policyagentx_dino_best_v2", "policyagentx_dino_best_v1"];
const MUTE_STORAGE_KEY = "policyagentx_dino_muted_v1";

function loadBestScore(): number {
  try {
    // Clear previously stored legacy best scores so everyone starts fresh on v3
    for (const oldKey of LEGACY_BEST_SCORE_KEYS) {
      window.localStorage.removeItem(oldKey);
    }
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value: number) {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(Math.floor(value)));
  } catch {
    // ignore storage errors
  }
}

function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function createEmbers(): Ember[] {
  const palette = ["#FDE68A", "#FDBA74", "#5EEAD4", "#FECACA"];
  return Array.from({ length: 24 }, (_, i) => ({
    x: Math.random() * WORLD_WIDTH,
    y: 26 + Math.random() * (GROUND_Y - 34),
    size: 1.1 + Math.random() * 2.1,
    speed: 22 + Math.random() * 48,
    driftY: -6 + Math.random() * 12,
    phase: Math.random() * Math.PI * 2,
    color: palette[i % palette.length],
  }));
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.34;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function DinoLoadingGame() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioBusRef = useRef<GainNode | null>(null);
  const musicBusRef = useRef<GainNode | null>(null);
  const musicIntervalRef = useRef<number | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const spritesRef = useRef<Sprites | null>(null);
  const animTimerRef = useRef(0);
  const animStepRef = useRef(0);
  const activeDinoFrameRef = useRef(0);

  // Core simulation refs (mutated inside rAF — zero React churn)
  const lastTimeRef = useRef(0);
  const elapsedRef = useRef(0);
  const scrollDistRef = useRef(0);
  const spawnTimerRef = useRef(0.9);
  const coinTimerRef = useRef(1.2);
  const starTimerRef = useRef(2.4);
  const nextIdRef = useRef(1);

  const dinoYRef = useRef(0);
  const dinoVYRef = useRef(0);
  const groundedRef = useRef(true);
  const duckingRef = useRef(false);
  const jumpHeldRef = useRef(false);
  const coyoteTimerRef = useRef(0);
  const jumpBufferTimerRef = useRef(0);
  const airBoostsRef = useRef(1);
  const squashXRef = useRef(1);
  const squashYRef = useRef(1);
  const dustTimerRef = useRef(0);
  const ghostTimerRef = useRef(0);
  const boostFlashRef = useRef(0);
  const boostRechargeFlashRef = useRef(0);
  const fastFallingRef = useRef(false);

  // Crash tumble physics
  const crashSpinRef = useRef(0);
  const crashYRef = useRef(0);
  const crashVYRef = useRef(0);

  // Dynamic flowing scarf ribbon behind Dino's neck
  const scarfRef = useRef<Scarfpnt[]>(
    Array.from({ length: 7 }, (_, i) => ({ x: DINO_X + 42 - i * 8, y: GROUND_Y - 36 })),
  );

  // Ambient & VFX pools
  const obstaclesRef = useRef<Obstacle[]>([]);
  const coinItemsRef = useRef<Coin[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const floatsRef = useRef<FloatingText[]>([]);
  const ghostsRef = useRef<Afterimage[]>([]);
  const starsRef = useRef<ShootingStar[]>([]);
  const embersRef = useRef<Ember[]>(createEmbers());

  // Score & combo
  const scoreRef = useRef(0);
  const bestScoreRef = useRef(loadBestScore());
  const coinsRef = useRef(0);
  const comboRef = useRef(1);
  const maxComboRef = useRef(1);
  const comboTimerRef = useRef(0);
  const milestoneRef = useRef(0);
  const beatBestRef = useRef(false);

  // Screen juice
  const shakeRef = useRef(0);
  const hitstopRef = useRef(0);
  const flashAlphaRef = useRef(0);
  const flashColorRef = useRef("#FFFFFF");
  const milestoneWaveRef = useRef(0);
  const gameOverRef = useRef(false);
  const mutedRef = useRef(loadMuted());
  const hudSyncTimerRef = useRef(0);

  // Reactive HUD state
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => loadBestScore());
  const [coins, setCoins] = useState(0);
  const [combo, setCombo] = useState(1);
  const [comboPct, setComboPct] = useState(0);
  const [maxCombo, setMaxCombo] = useState(1);
  const [airBoostReady, setAirBoostReady] = useState(true);
  const [gameOver, setGameOver] = useState(false);
  const [newBest, setNewBest] = useState(false);
  const [previousBest, setPreviousBest] = useState(0);
  const [displayBestScore, setDisplayBestScore] = useState(0);
  const [muted, setMuted] = useState(() => loadMuted());
  const newBestRef = useRef(false);
  const celebrationTimerRef = useRef(0);

  const fever = combo >= 3 && !gameOver;

  const getAudioCtx = (): AudioContext | null => {
    if (mutedRef.current) return null;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;

        // Warm master bus: gentle low-pass warmth + subtle slapback room echo + soft limiter
        const input = ctx.createGain();
        input.gain.value = 1.0;

        const warmth = ctx.createBiquadFilter();
        warmth.type = "lowpass";
        warmth.frequency.value = 3600;
        warmth.Q.value = 0.7;

        const delay = ctx.createDelay(0.4);
        delay.delayTime.value = 0.092;
        const feedback = ctx.createGain();
        feedback.gain.value = 0.22;
        const wet = ctx.createGain();
        wet.gain.value = 0.16;

        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -8;
        limiter.knee.value = 14;
        limiter.ratio.value = 4;

        const master = ctx.createGain();
        master.gain.value = 0.42;

        // Dry path
        input.connect(warmth);
        warmth.connect(limiter);

        // Subtle room echo path (makes coins & chimes sparkle cleanly)
        warmth.connect(delay);
        delay.connect(feedback);
        feedback.connect(delay);
        delay.connect(wet);
        wet.connect(limiter);

        limiter.connect(master);
        master.connect(ctx.destination);
        audioBusRef.current = input;

        // Soft white-noise buffer for gentle air whooshes & cushiony landing puffs
        const len = ctx.sampleRate;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        noiseBufferRef.current = buf;
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume();
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const playTone = (
    freq: number,
    durationMs: number,
    type: OscillatorType = "sine",
    gain = 0.1,
    glideTo?: number,
    delaySec = 0,
    attackSec = 0.012,
  ) => {
    const ctx = getAudioCtx();
    const out = audioBusRef.current || ctx?.destination;
    if (!ctx || !out) return;
    const start = ctx.currentTime + delaySec;
    const dur = durationMs / 1000;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, glideTo), start + dur * 0.88);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(attackSec, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(out);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  };

  const playNoise = (
    durationMs: number,
    filterFreq: number,
    filterType: BiquadFilterType = "lowpass",
    gain = 0.06,
    glideFreqTo?: number,
    delaySec = 0,
    q = 0.85,
  ) => {
    const ctx = getAudioCtx();
    const out = audioBusRef.current || ctx?.destination;
    const buf = noiseBufferRef.current;
    if (!ctx || !out || !buf) return;
    const start = ctx.currentTime + delaySec;
    const dur = durationMs / 1000;
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(filterFreq, start);
    if (glideFreqTo) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, glideFreqTo), start + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.014, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(start, Math.random() * 0.4, dur + 0.025);
  };

  // Warm, velvety musical SFX (zero harsh square/sawtooth waves, zero spammy running footsteps)
  const sfx = {
    jump: () => {
      // Soft bouncy marimba-pop + whisper of air
      playTone(260, 150, "sine", 0.16, 470, 0, 0.01);
      playTone(390, 110, "triangle", 0.07, 587, 0.015, 0.012);
      playNoise(75, 1100, "bandpass", 0.032, 1800, 0, 0.7);
    },
    boost: () => {
      // Silky ascending harp-fifth + airy breeze whoosh
      playTone(392, 180, "sine", 0.13, 587.3, 0, 0.014);
      playTone(587.3, 210, "triangle", 0.095, 880, 0.035, 0.016);
      playNoise(150, 900, "bandpass", 0.055, 2100, 0, 0.65);
    },
    dive: () => {
      // Gentle falling wind sweep
      playNoise(130, 1400, "bandpass", 0.048, 360, 0, 0.75);
      playTone(440, 120, "sine", 0.06, 210, 0, 0.01);
    },
    duck: () => {
      // Whisper-soft slide brush
      playNoise(70, 820, "lowpass", 0.038, 340, 0, 0.6);
    },
    land: () => {
      // Cushiony soft sand landing thump (only on landing, never spammed while running!)
      playTone(135, 80, "sine", 0.11, 58, 0, 0.008);
      playNoise(55, 420, "lowpass", 0.042, 180, 0, 0.6);
    },
    slam: () => {
      // Deep warm cushioned bass thud + packed-dust puff
      playTone(145, 190, "sine", 0.24, 42, 0, 0.006);
      playTone(96, 140, "triangle", 0.11, 38, 0.01, 0.008);
      playNoise(135, 520, "lowpass", 0.09, 130, 0, 0.7);
    },
    coin: (comboLevel: number) => {
      // Crystal bell chime climbing a warm F-major pentatonic scale
      const notes = [698.46, 783.99, 880.0, 1046.5, 1174.66, 1396.91];
      const base = notes[Math.min(Math.max(0, comboLevel - 1), notes.length - 1)];
      playTone(base, 140, "sine", 0.13, base * 1.008, 0, 0.006);
      playTone(base * 1.5, 210, "sine", 0.075, base * 1.505, 0.048, 0.008);
    },
    boostRecharge: () => {
      // Uplifting major-9th harp shimmer
      playTone(587.33, 160, "sine", 0.1, undefined, 0, 0.01);
      playTone(880.0, 190, "sine", 0.09, undefined, 0.045, 0.01);
      playTone(1174.66, 260, "triangle", 0.06, undefined, 0.09, 0.012);
    },
    nearMiss: () => {
      // Delicate glassy ping + soft breeze
      playTone(1046.5, 140, "sine", 0.085, 1318.5, 0, 0.008);
      playNoise(90, 1200, "bandpass", 0.032, 480, 0, 0.8);
    },
    fever: () => {
      // Lush warm Cmaj7 chord shimmer
      playTone(523.25, 280, "sine", 0.095, undefined, 0, 0.018);
      playTone(659.25, 280, "sine", 0.085, undefined, 0.045, 0.018);
      playTone(783.99, 300, "sine", 0.085, undefined, 0.09, 0.018);
      playTone(987.77, 360, "triangle", 0.065, undefined, 0.135, 0.02);
    },
    warn: () => {
      // Subtle single soft wooden kalimba tick (non-intrusive)
      playTone(620, 75, "sine", 0.048, 520, 0, 0.006);
    },
    milestone: () => {
      // Warm gentle Alto's-Odyssey-style ascending chime flourish
      playTone(523.25, 160, "sine", 0.1, undefined, 0, 0.01);
      playTone(659.25, 160, "sine", 0.1, undefined, 0.075, 0.01);
      playTone(783.99, 180, "sine", 0.1, undefined, 0.15, 0.01);
      playTone(1046.5, 340, "sine", 0.115, undefined, 0.225, 0.012);
    },
    newBest: () => {
      // Sparkling triumphant major chord cascade
      playTone(587.33, 180, "sine", 0.105, undefined, 0, 0.01);
      playTone(739.99, 180, "sine", 0.105, undefined, 0.07, 0.01);
      playTone(880.0, 200, "sine", 0.105, undefined, 0.14, 0.01);
      playTone(1174.66, 420, "triangle", 0.09, undefined, 0.21, 0.014);
    },
    hit: () => {
      // Clean warm muffled impact + soft descending two-note sigh (no harsh buzz!)
      playTone(160, 200, "sine", 0.22, 48, 0, 0.006);
      playNoise(140, 580, "lowpass", 0.1, 140, 0, 0.7);
      playTone(329.63, 220, "sine", 0.09, 261.63, 0.07, 0.015);
      playTone(246.94, 320, "sine", 0.085, 196.0, 0.2, 0.018);
    },
    start: () => {
      // Crisp gentle two-note welcome click
      playTone(523.25, 110, "sine", 0.095, undefined, 0, 0.008);
      playTone(783.99, 160, "sine", 0.1, undefined, 0.06, 0.01);
    },
  };

  const spawnBurst = (
    x: number,
    y: number,
    count: number,
    color: string,
    speedMin: number,
    speedMax: number,
    sizeMin: number,
    sizeMax: number,
    gravity = 520,
    spreadAngle = Math.PI * 2,
    baseAngle = 0,
    kind: "dot" | "spark" | "star" = "dot",
  ) => {
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * spreadAngle;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = 0.28 + Math.random() * 0.34;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: maxLife,
        maxLife,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        gravity,
        kind,
        angle: Math.random() * Math.PI * 2,
      });
    }
  };

  const spawnRing = (x: number, y: number, size: number, color: string, duration = 0.38) => {
    particlesRef.current.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: duration,
      maxLife: duration,
      size,
      color,
      gravity: 0,
      kind: "ring",
    });
  };

  const spawnFloat = (x: number, y: number, text: string, color: string, scale = 1) => {
    floatsRef.current.push({
      x,
      y,
      vy: -60,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
      scale,
    });
  };

  const triggerFlash = (color: string, alpha: number) => {
    flashColorRef.current = color;
    flashAlphaRef.current = Math.max(flashAlphaRef.current, alpha);
  };

  const syncHud = () => {
    setScore(Math.floor(scoreRef.current));
    setBestScore(bestScoreRef.current);
    setCoins(coinsRef.current);
    setCombo(comboRef.current);
    setComboPct(comboRef.current > 1 ? Math.max(0, Math.min(100, (comboTimerRef.current / COMBO_DURATION) * 100)) : 0);
    setMaxCombo(maxComboRef.current);
    setAirBoostReady(airBoostsRef.current > 0);
  };

  const resetGame = () => {
    obstaclesRef.current = [];
    coinItemsRef.current = [];
    particlesRef.current = [];
    floatsRef.current = [];
    ghostsRef.current = [];

    spawnTimerRef.current = 0.8;
    coinTimerRef.current = 0.55;
    scoreRef.current = 0;
    coinsRef.current = 0;
    comboRef.current = 1;
    maxComboRef.current = 1;
    comboTimerRef.current = 0;
    milestoneRef.current = 0;
    beatBestRef.current = false;

    dinoYRef.current = 0;
    dinoVYRef.current = 0;
    groundedRef.current = true;
    duckingRef.current = false;
    fastFallingRef.current = false;
    coyoteTimerRef.current = COYOTE_TIME;
    jumpBufferTimerRef.current = 0;
    airBoostsRef.current = 1;
    squashXRef.current = 1;
    squashYRef.current = 1;
    boostFlashRef.current = 0;
    boostRechargeFlashRef.current = 0;

    crashSpinRef.current = 0;
    crashYRef.current = 0;
    crashVYRef.current = 0;

    scarfRef.current = Array.from({ length: 7 }, (_, i) => ({
      x: DINO_X + 42 - i * 8,
      y: GROUND_Y - 36,
    }));

    shakeRef.current = 0;
    hitstopRef.current = 0;
    flashAlphaRef.current = 0;
    milestoneWaveRef.current = 0;
    gameOverRef.current = false;
    newBestRef.current = false;
    celebrationTimerRef.current = 0;

    setGameOver(false);
    setNewBest(false);
    setPreviousBest(0);
    setDisplayBestScore(0);
    syncHud();
  };

  const executeGroundJump = () => {
    dinoVYRef.current = JUMP_VELOCITY;
    groundedRef.current = false;
    coyoteTimerRef.current = 0;
    jumpBufferTimerRef.current = 0;
    fastFallingRef.current = false;
    squashXRef.current = 0.78;
    squashYRef.current = 1.26;
    spawnRing(DINO_X + 38, GROUND_Y - 1, 10, "rgba(253, 230, 138, 0.75)", 0.3);
    spawnBurst(DINO_X + 36, GROUND_Y - 2, 10, "#E2E8F0", 45, 165, 2.2, 4.4, 240, Math.PI * 0.9, -Math.PI / 2);
    sfx.jump();
  };

  const executeAirBoost = () => {
    dinoVYRef.current = DOUBLE_JUMP_VELOCITY;
    airBoostsRef.current = 0;
    fastFallingRef.current = false;
    boostFlashRef.current = 1;
    squashXRef.current = 0.74;
    squashYRef.current = 1.32;
    shakeRef.current = Math.max(shakeRef.current, 2.6);
    triggerFlash("#FBBF24", 0.14);
    const by = GROUND_Y - dinoYRef.current - 6;
    spawnRing(DINO_X + 36, by, 14, "#FBBF24", 0.36);
    spawnRing(DINO_X + 36, by, 8, "#38BDF8", 0.28);
    spawnBurst(DINO_X + 34, by, 14, "#FBBF24", 75, 220, 2.6, 5.4, 210, Math.PI * 1.15, Math.PI / 2, "spark");
    spawnBurst(DINO_X + 34, by, 6, "#FEF08A", 50, 150, 4, 6.5, 120, Math.PI * 2, 0, "star");
    sfx.boost();
    setAirBoostReady(false);
  };

  const triggerJumpInput = () => {
    getAudioCtx();
    if (gameOverRef.current) {
      resetGame();
      sfx.start();
      return;
    }
    jumpHeldRef.current = true;
    duckingRef.current = false;
    if (groundedRef.current || coyoteTimerRef.current > 0) {
      executeGroundJump();
      return;
    }
    if (airBoostsRef.current > 0) {
      executeAirBoost();
      return;
    }
    jumpBufferTimerRef.current = JUMP_BUFFER_TIME;
  };

  const releaseJumpInput = () => {
    jumpHeldRef.current = false;
    if (!groundedRef.current && dinoVYRef.current < -160) {
      dinoVYRef.current *= 0.52;
    }
  };

  const stopVictoryMusic = () => {
    if (musicIntervalRef.current !== null) {
      window.clearInterval(musicIntervalRef.current);
      musicIntervalRef.current = null;
    }
    const ctx = audioCtxRef.current;
    const bus = musicBusRef.current;
    if (ctx && bus && ctx.state !== "closed") {
      try {
        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(bus.gain.value, now);
        bus.gain.linearRampToValueAtTime(0.0001, now + 0.08);
      } catch {
        // ignore audio teardown errors
      }
    }
  };

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (next) stopVictoryMusic();
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  // Preload Nano Banana assets once
  useEffect(() => {
    const makeImg = (src: string) => {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      return img;
    };
    spritesRef.current = {
      backdrop: makeImg("/dino/backdrop.jpg"),
      dinoFrames: [
        makeImg("/dino/dino-run-1.png"),
        makeImg("/dino/dino-run-2.png"),
        makeImg("/dino/dino-run-3.png"),
      ],
      cactus: makeImg("/dino/cactus.png"),
      ptero: makeImg("/dino/pterodactyl.png"),
      coin: makeImg("/dino/coin.png"),
    };
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        if (!e.repeat) triggerJumpInput();
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        e.preventDefault();
        if (gameOverRef.current) return;
        if (!duckingRef.current && groundedRef.current) {
          sfx.duck();
        }
        duckingRef.current = true;
        if (!groundedRef.current && !fastFallingRef.current) {
          fastFallingRef.current = true;
          dinoVYRef.current = Math.max(dinoVYRef.current, FAST_FALL_VELOCITY);
          squashXRef.current = 0.78;
          squashYRef.current = 1.28;
          sfx.dive();
          spawnBurst(DINO_X + 38, GROUND_Y - dinoYRef.current - 28, 8, "#38BDF8", 40, 140, 2, 4, -80, Math.PI, -Math.PI / 2, "spark");
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        releaseJumpInput();
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        duckingRef.current = false;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main animation & physics loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(320, Math.floor(rect.width));
      const cssH = Math.max(190, Math.floor(cssW * (WORLD_HEIGHT / WORLD_WIDTH)));
      const cappedH = Math.min(272, Math.max(204, cssH));
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cappedH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cappedH * dpr);
    };
    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    const getDinoBox = () => {
      const duck = duckingRef.current && groundedRef.current && !gameOverRef.current;
      const w = duck ? DINO_DUCK_W : DINO_RUN_W;
      const h = duck ? DINO_DUCK_H : DINO_RUN_H;
      const top = GROUND_Y - h - dinoYRef.current - crashYRef.current;
      return {
        drawX: DINO_X,
        drawY: top,
        drawW: w,
        drawH: h,
        left: DINO_X + (duck ? 16 : 20),
        right: DINO_X + w - (duck ? 12 : 15),
        top: top + (duck ? 8 : 10),
        bottom: top + h - 4,
      };
    };

    const spawnCoins = (pattern: "arc" | "low" | "high" | "single", startX: number) => {
      if (pattern === "arc") {
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          const arcY = GROUND_Y - 58 - Math.sin(t * Math.PI) * 74;
          coinItemsRef.current.push({
            id: nextIdRef.current++,
            x: startX + i * 38,
            y: arcY,
            baseY: arcY,
            size: 24,
            phase: i * 0.55,
            collected: false,
          });
        }
      } else if (pattern === "low") {
        for (let i = 0; i < 3; i++) {
          coinItemsRef.current.push({
            id: nextIdRef.current++,
            x: startX + i * 40,
            y: GROUND_Y - 30,
            baseY: GROUND_Y - 30,
            size: 24,
            phase: i * 0.45,
            collected: false,
          });
        }
      } else if (pattern === "high") {
        for (let i = 0; i < 3; i++) {
          coinItemsRef.current.push({
            id: nextIdRef.current++,
            x: startX + i * 42,
            y: GROUND_Y - 122,
            baseY: GROUND_Y - 122,
            size: 26,
            phase: i * 0.5,
            collected: false,
          });
        }
      } else {
        coinItemsRef.current.push({
          id: nextIdRef.current++,
          x: startX,
          y: GROUND_Y - 94,
          baseY: GROUND_Y - 94,
          size: 25,
          phase: Math.random() * Math.PI * 2,
          collected: false,
        });
      }
    };

    const spawnObstacle = (runSpeed: number) => {
      const s = scoreRef.current;
      const pteroChance = s < 35 ? 0.18 : Math.min(0.44, 0.28 + s / 2100);
      const roll = Math.random();

      if (roll < pteroChance) {
        const bandRoll = Math.random();
        const height = 42;
        const width = 64;
        let baseY = GROUND_Y - 78;
        if (bandRoll < 0.34) baseY = GROUND_Y - 46;
        else if (bandRoll > 0.72) baseY = GROUND_Y - 118;
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "ptero",
          x: WORLD_WIDTH + 170, // Extra runway for animated edge warning indicator!
          y: baseY,
          baseY,
          width,
          height,
          phase: Math.random() * Math.PI * 2,
          scored: false,
          nearMissed: false,
        });
        if (bandRoll < 0.72 && Math.random() < 0.55) {
          spawnCoins("low", WORLD_WIDTH + 130);
        }
      } else if (s > 95 && roll > 0.8) {
        const h1 = 44 + Math.random() * 12;
        const w1 = 42;
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "cactus-double",
          x: WORLD_WIDTH + 24,
          y: GROUND_Y - h1,
          baseY: GROUND_Y - h1,
          width: w1,
          height: h1,
          phase: 0,
          scored: false,
          nearMissed: false,
        });
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "cactus",
          x: WORLD_WIDTH + 24 + w1 - 4,
          y: GROUND_Y - 36,
          baseY: GROUND_Y - 36,
          width: 34,
          height: 36,
          phase: 0,
          scored: false,
          nearMissed: false,
        });
        if (Math.random() < 0.68) spawnCoins("arc", WORLD_WIDTH + 8);
      } else if (roll > 0.58) {
        const h = 54 + Math.random() * 8;
        const w = 48;
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "cactus-tall",
          x: WORLD_WIDTH + 24,
          y: GROUND_Y - h,
          baseY: GROUND_Y - h,
          width: w,
          height: h,
          phase: 0,
          scored: false,
          nearMissed: false,
        });
        if (Math.random() < 0.52) spawnCoins("arc", WORLD_WIDTH);
      } else {
        const h = 40 + Math.random() * 10;
        const w = 40 + Math.random() * 8;
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "cactus",
          x: WORLD_WIDTH + 24,
          y: GROUND_Y - h,
          baseY: GROUND_Y - h,
          width: w,
          height: h,
          phase: 0,
          scored: false,
          nearMissed: false,
        });
      }

      const minGapPx = 285 + Math.min(180, (runSpeed - BASE_SPEED) * 0.55);
      const maxGapPx = 455 + Math.min(190, (runSpeed - BASE_SPEED) * 0.42);
      spawnTimerRef.current = (minGapPx + Math.random() * (maxGapPx - minGapPx)) / runSpeed;
    };

    const drawParallaxRidge = (
      offset: number,
      baseY: number,
      amp: number,
      step: number,
      fill: string,
      highlight?: string,
    ) => {
      ctx.beginPath();
      ctx.moveTo(0, WORLD_HEIGHT);
      const shift = offset % (step * 4);
      for (let x = -step; x <= WORLD_WIDTH + step * 2; x += step) {
        const idx = Math.floor((x + shift) / step);
        const h = Math.sin(idx * 1.37) * amp * 0.58 + Math.cos(idx * 0.73) * amp * 0.42;
        ctx.lineTo(x - (shift % step), baseY + h);
      }
      ctx.lineTo(WORLD_WIDTH + step, WORLD_HEIGHT);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      if (highlight) {
        ctx.strokeStyle = highlight;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let x = -step; x <= WORLD_WIDTH + step * 2; x += step) {
          const idx = Math.floor((x + shift) / step);
          const h = Math.sin(idx * 1.37) * amp * 0.58 + Math.cos(idx * 0.73) * amp * 0.42;
          if (x === -step) ctx.moveTo(x - (shift % step), baseY + h);
          else ctx.lineTo(x - (shift % step), baseY + h);
        }
        ctx.stroke();
      }
    };

    const drawAurora = (t: number, alpha: number) => {
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (let band = 0; band < 2; band++) {
        const grad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, 90);
        if (band === 0) {
          grad.addColorStop(0, `rgba(45, 212, 191, 0)`);
          grad.addColorStop(0.35, `rgba(45, 212, 191, ${(alpha * 0.28).toFixed(3)})`);
          grad.addColorStop(0.65, `rgba(129, 140, 248, ${(alpha * 0.22).toFixed(3)})`);
          grad.addColorStop(1, `rgba(168, 85, 247, 0)`);
        } else {
          grad.addColorStop(0, `rgba(244, 114, 182, 0)`);
          grad.addColorStop(0.45, `rgba(251, 191, 36, ${(alpha * 0.16).toFixed(3)})`);
          grad.addColorStop(0.8, `rgba(45, 212, 191, ${(alpha * 0.22).toFixed(3)})`);
          grad.addColorStop(1, `rgba(45, 212, 191, 0)`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        const baseH = 26 + band * 24;
        ctx.moveTo(0, baseH);
        for (let x = 0; x <= WORLD_WIDTH; x += 40) {
          const wave = Math.sin(x * 0.008 + t * (0.9 + band * 0.35) + band * 2) * 14;
          ctx.lineTo(x, baseH + wave);
        }
        for (let x = WORLD_WIDTH; x >= 0; x -= 40) {
          const wave = Math.sin(x * 0.008 + t * (0.9 + band * 0.35) + band * 2) * 14;
          ctx.lineTo(x, baseH + wave + 28 + Math.sin(x * 0.015 + t) * 8);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    const drawScarf = (isFever: boolean) => {
      const pts = scarfRef.current;
      if (pts.length < 2) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      // Subtle glow trail
      ctx.strokeStyle = isFever ? "rgba(249, 115, 22, 0.45)" : "rgba(251, 191, 36, 0.28)";
      ctx.lineWidth = isFever ? 10 : 7;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();

      // Crisp inner amber ribbon
      const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y);
      grad.addColorStop(0, isFever ? "#FB923C" : "#F59E0B");
      grad.addColorStop(0.55, isFever ? "#FDE047" : "#FBBF24");
      grad.addColorStop(1, isFever ? "rgba(244, 63, 94, 0)" : "rgba(251, 191, 36, 0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawScene = (runSpeed: number) => {
      const sprites = spritesRef.current;
      const t = elapsedRef.current;
      const isFever = comboRef.current >= 3 && !gameOverRef.current;
      const cw = canvas.width;
      const ch = canvas.height;
      const scaleX = cw / WORLD_WIDTH;
      const scaleY = ch / WORLD_HEIGHT;

      ctx.save();
      ctx.scale(scaleX, scaleY);

      if (shakeRef.current > 0.2) {
        const sx = (Math.random() - 0.5) * shakeRef.current * 2;
        const sy = (Math.random() - 0.5) * shakeRef.current * 1.5;
        ctx.translate(sx, sy);
      }

      // 1. Nano Banana twilight dusk backdrop framed cleanly to mesas + sunset
      if (sprites?.backdrop.complete && sprites.backdrop.naturalWidth > 0) {
        const img = sprites.backdrop;
        const sy = Math.floor(img.naturalHeight * 0.4);
        const sh = Math.floor(img.naturalHeight * 0.525);
        ctx.drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, WORLD_WIDTH, GROUND_Y);

        const topSky = ctx.createLinearGradient(0, 0, 0, 82);
        topSky.addColorStop(0, "rgba(28, 33, 56, 0.72)");
        topSky.addColorStop(1, "rgba(28, 33, 56, 0)");
        ctx.fillStyle = topSky;
        ctx.fillRect(0, 0, WORLD_WIDTH, 82);
      } else {
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
        sky.addColorStop(0, "#1d2238");
        sky.addColorStop(0.65, "#4c3f5e");
        sky.addColorStop(1, "#b46d57");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, WORLD_WIDTH, GROUND_Y);
      }

      // Dynamic score-driven sky mood tint (sunset surge -> aurora night -> overdrive eclipse)
      const s = scoreRef.current;
      if (s > 120) {
        const sunsetAlpha = Math.min(0.28, (s - 120) / 360) * Math.max(0, 1 - Math.max(0, s - 320) / 140);
        if (sunsetAlpha > 0.01) {
          const sunGlow = ctx.createLinearGradient(0, 60, 0, GROUND_Y);
          sunGlow.addColorStop(0, "rgba(249, 115, 22, 0)");
          sunGlow.addColorStop(1, `rgba(249, 115, 22, ${sunsetAlpha.toFixed(3)})`);
          ctx.fillStyle = sunGlow;
          ctx.fillRect(0, 60, WORLD_WIDTH, GROUND_Y - 60);
        }
      }
      if (s > 260) {
        const auroraAlpha = Math.min(1, (s - 260) / 120);
        drawAurora(t, auroraAlpha);
      }

      // Pulsing crescent moon + subtle breathing halo
      ctx.save();
      const moonX = 114;
      const moonY = 44;
      const moonPulse = 44 + Math.sin(t * 1.4) * 5 + (isFever ? 10 : 0);
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, moonPulse);
      moonGlow.addColorStop(0, isFever ? "rgba(253, 186, 116, 0.36)" : "rgba(255, 244, 214, 0.28)");
      moonGlow.addColorStop(1, "rgba(255, 244, 214, 0)");
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonPulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FEF3C7";
      ctx.beginPath();
      ctx.arc(moonX, moonY, 16, 0.45 * Math.PI, 1.85 * Math.PI, false);
      ctx.quadraticCurveTo(
        moonX - 1,
        moonY + 2,
        moonX + Math.cos(0.45 * Math.PI) * 16,
        moonY + Math.sin(0.45 * Math.PI) * 16,
      );
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Twinkling stars
      for (let i = 0; i < 18; i++) {
        const px = (i * 71 + 43) % WORLD_WIDTH;
        const py = 12 + ((i * 29) % 76);
        const twinkle = 0.22 + 0.65 * (0.5 + 0.5 * Math.sin(t * (2.0 + (i % 3) * 0.6) + i * 1.9));
        ctx.fillStyle = `rgba(255, 245, 224, ${twinkle.toFixed(2)})`;
        ctx.fillRect(px, py, i % 3 === 0 ? 2 : 1.3, i % 3 === 0 ? 2 : 1.3);
      }

      // Shooting stars streaking diagonally across the dusk sky
      for (const st of starsRef.current) {
        const a = Math.max(0, st.life / st.maxLife);
        const tailX = st.x - (st.vx / Math.hypot(st.vx, st.vy)) * st.len;
        const tailY = st.y - (st.vy / Math.hypot(st.vx, st.vy)) * st.len;
        const g = ctx.createLinearGradient(st.x, st.y, tailX, tailY);
        g.addColorStop(0, `rgba(255, 251, 235, ${a.toFixed(2)})`);
        g.addColorStop(0.35, `rgba(186, 230, 253, ${(a * 0.6).toFixed(2)})`);
        g.addColorStop(1, "rgba(186, 230, 253, 0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(2)})`;
        drawFourPointStar(ctx, st.x, st.y, 4 * a + 1.5, t * 4);
      }

      // 2. Parallax ridges
      drawParallaxRidge(scrollDistRef.current * 0.14, GROUND_Y - 34, 15, 76, "rgba(37, 45, 68, 0.62)");
      drawParallaxRidge(
        scrollDistRef.current * 0.34,
        GROUND_Y - 16,
        9,
        58,
        "#1f293d",
        isFever ? "rgba(251, 146, 60, 0.45)" : "rgba(244, 162, 97, 0.22)",
      );

      // Ambient glowing canyon embers / fireflies drifting past
      for (const em of embersRef.current) {
        const glowA = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3.4 + em.phase));
        ctx.fillStyle = em.color;
        ctx.globalAlpha = glowA;
        ctx.beginPath();
        ctx.arc(em.x, em.y, em.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Speed lines (intensify with speed & fever combo)
      const speedNorm = Math.max(0, Math.min(1, (runSpeed - 400) / (MAX_SPEED - 400)));
      const lineStrength = Math.max(speedNorm, isFever ? 0.55 : 0);
      if (lineStrength > 0.05 && !gameOverRef.current) {
        ctx.save();
        const lineCount = isFever ? 10 : 6;
        for (let i = 0; i < lineCount; i++) {
          const ly = 24 + ((i * 29) % 145);
          const len = 38 + lineStrength * 68;
          const lx = WORLD_WIDTH - ((scrollDistRef.current * 1.85 + i * 165) % (WORLD_WIDTH + 180));
          ctx.strokeStyle = isFever
            ? `rgba(253, 186, 116, ${(0.12 + lineStrength * 0.22).toFixed(2)})`
            : `rgba(255, 232, 195, ${(0.08 + lineStrength * 0.16).toFixed(2)})`;
          ctx.lineWidth = isFever ? 1.8 : 1.3;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + len, ly);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Milestone radial pulse wave across canyon
      if (milestoneWaveRef.current > 0.02) {
        const prog = 1 - milestoneWaveRef.current;
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${(milestoneWaveRef.current * 0.55).toFixed(2)})`;
        ctx.lineWidth = 4 * milestoneWaveRef.current;
        ctx.beginPath();
        ctx.arc(WORLD_WIDTH * 0.5, GROUND_Y * 0.55, 40 + prog * 460, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Desert track ground plane
      const groundGrad = ctx.createLinearGradient(0, GROUND_Y - 2, 0, WORLD_HEIGHT);
      groundGrad.addColorStop(0, "#1c2233");
      groundGrad.addColorStop(0.28, "#141926");
      groundGrad.addColorStop(1, "#0b0f18");
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, GROUND_Y - 2, WORLD_WIDTH, WORLD_HEIGHT - GROUND_Y + 2);

      // Glowing horizon strip (pulses brighter during Fever!)
      const rimGrad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, 0);
      if (isFever) {
        rimGrad.addColorStop(0, "rgba(251, 191, 36, 0.7)");
        rimGrad.addColorStop(0.5, "rgba(244, 63, 94, 0.92)");
        rimGrad.addColorStop(1, "rgba(45, 212, 191, 0.75)");
      } else {
        rimGrad.addColorStop(0, "rgba(245, 158, 11, 0.38)");
        rimGrad.addColorStop(0.5, "rgba(251, 146, 60, 0.75)");
        rimGrad.addColorStop(1, "rgba(45, 212, 191, 0.45)");
      }
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, GROUND_Y - 2, WORLD_WIDTH, isFever ? 3.2 : 2.5);

      const trackOffset = scrollDistRef.current % 64;
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      for (let x = -64; x < WORLD_WIDTH + 64; x += 64) {
        const dx = x - trackOffset;
        ctx.fillRect(dx, GROUND_Y + 9, 24, 2);
        ctx.fillRect(dx + 38, GROUND_Y + 18, 10, 2);
      }

      // 4. Golden Hex Coins (3D fake-spin + glint glow)
      for (const c of coinItemsRef.current) {
        if (c.collected) continue;
        const spin = Math.cos(t * 5.8 + c.phase);
        const absSpin = Math.max(0.24, Math.abs(spin));
        const pulse = 0.32 + 0.18 * Math.sin(t * 7 + c.phase);

        const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, c.size * 0.95);
        glow.addColorStop(0, `rgba(251, 191, 36, ${pulse.toFixed(2)})`);
        glow.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.size * 0.95, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.scale(absSpin, 1);
        if (sprites?.coin.complete && sprites.coin.naturalWidth > 0) {
          ctx.drawImage(sprites.coin, -c.size / 2, -(c.size * 1.12) / 2, c.size, c.size * 1.12);
        } else {
          ctx.fillStyle = "#FBBF24";
          ctx.beginPath();
          ctx.arc(0, 0, c.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Crisp periodic star glint on coin rim
        const glint = Math.sin(t * 6.5 + c.phase * 1.7);
        if (glint > 0.72) {
          ctx.fillStyle = "#FEF9C3";
          drawFourPointStar(ctx, c.x + 6, c.y - 8, 5 * (glint - 0.55) * 2.2, t * 5);
        }
      }

      // 5. Obstacles + pterodactyl off-screen warning indicators
      for (const obs of obstaclesRef.current) {
        if (obs.type === "ptero") {
          // Off-screen pulsing danger alert pill!
          if (obs.x > WORLD_WIDTH - 4) {
            const pulse = 0.55 + 0.45 * Math.sin(t * 18);
            const wy = Math.max(26, Math.min(GROUND_Y - 26, obs.y + obs.height / 2));
            ctx.save();
            ctx.globalAlpha = pulse;
            ctx.fillStyle = "rgba(244, 63, 94, 0.2)";
            ctx.strokeStyle = "#FB7185";
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(WORLD_WIDTH - 34, wy - 12, 24, 24, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#FFE4E6";
            ctx.font = '800 13px "Inter", system-ui, sans-serif';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("!", WORLD_WIDTH - 22, wy + 0.5);
            ctx.restore();
            continue;
          }

          const heightFactor = Math.max(0.25, 1 - (GROUND_Y - (obs.y + obs.height)) / 180);
          ctx.fillStyle = `rgba(0, 0, 0, ${(0.28 * heightFactor).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(obs.x + obs.width / 2, GROUND_Y + 3, obs.width * 0.34 * heightFactor, 4, 0, 0, Math.PI * 2);
          ctx.fill();

          // Wing-tip wind streak behind pterodactyl
          ctx.strokeStyle = "rgba(251, 146, 60, 0.28)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(obs.x + obs.width - 6, obs.y + 14);
          ctx.lineTo(obs.x + obs.width + 24, obs.y + 14 + Math.sin(t * 14 + obs.phase) * 5);
          ctx.stroke();

          const flap = Math.sin(t * 14.5 + obs.phase);
          const pitch = Math.cos(t * 4.5 + obs.phase) * 0.12;
          ctx.save();
          ctx.translate(obs.x + obs.width / 2, obs.y + obs.height / 2);
          ctx.rotate(pitch + flap * 0.05);
          ctx.scale(1, 1 + flap * 0.15);
          if (sprites?.ptero.complete && sprites.ptero.naturalWidth > 0) {
            ctx.drawImage(sprites.ptero, -obs.width / 2, -obs.height / 2, obs.width, obs.height);
          } else {
            ctx.fillStyle = "#f97316";
            ctx.fillRect(-obs.width / 2, -obs.height / 2, obs.width, obs.height);
          }
          ctx.restore();
        } else {
          // Subtle crimson-amber crystal shimmer glow under cactus
          const cPulse = 0.14 + 0.1 * Math.sin(t * 4.2 + obs.id);
          const cg = ctx.createRadialGradient(
            obs.x + obs.width / 2,
            obs.y + obs.height * 0.45,
            2,
            obs.x + obs.width / 2,
            obs.y + obs.height * 0.45,
            obs.width * 0.85,
          );
          cg.addColorStop(0, `rgba(244, 63, 94, ${cPulse.toFixed(2)})`);
          cg.addColorStop(1, "rgba(244, 63, 94, 0)");
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(obs.x + obs.width / 2, obs.y + obs.height * 0.45, obs.width * 0.85, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
          ctx.beginPath();
          ctx.ellipse(obs.x + obs.width / 2, GROUND_Y + 2, obs.width * 0.42, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();

          if (sprites?.cactus.complete && sprites.cactus.naturalWidth > 0) {
            ctx.drawImage(sprites.cactus, obs.x, obs.y, obs.width, obs.height);
          } else {
            ctx.fillStyle = "#e11d48";
            ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
          }
        }
      }

      // 6. Dino afterimage ghost trail (boost / slam / fever!) matching active animation frame
      for (const g of ghostsRef.current) {
        const gf = sprites?.dinoFrames[g.frameIdx] || sprites?.dinoFrames[0];
        if (!gf || !gf.complete || gf.naturalWidth === 0) continue;
        ctx.save();
        ctx.globalAlpha = g.alpha * 0.42;
        ctx.translate(g.x + g.w * 0.48, g.y + g.h);
        ctx.rotate(g.tilt);
        ctx.scale(g.sx, g.sy);
        ctx.filter = g.tint;
        ctx.drawImage(gf, -g.w * 0.48, -g.h, g.w, g.h);
        ctx.restore();
      }

      // 7. Dino contact shadow, flowing scarf ribbon, aura & sprite
      const dinoBox = getDinoBox();
      const shadowScale = Math.max(0.28, 1 - (dinoYRef.current + crashYRef.current) / 185);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.44 * shadowScale).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(dinoBox.drawX + dinoBox.drawW * 0.46, GROUND_Y + 2, 30 * shadowScale, 5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic scarf trail ribbon behind Dino
      if (!gameOverRef.current) {
        drawScarf(isFever);
      }

      // Fever or boost-recharge aura
      if (isFever || boostRechargeFlashRef.current > 0.04) {
        const cx = dinoBox.drawX + dinoBox.drawW * 0.48;
        const cy = dinoBox.drawY + dinoBox.drawH * 0.55;
        const auraR = 40 + Math.sin(t * 14) * 4;
        const ag = ctx.createRadialGradient(cx, cy, 8, cx, cy, auraR);
        if (boostRechargeFlashRef.current > 0.04) {
          ag.addColorStop(0, `rgba(56, 189, 248, ${(boostRechargeFlashRef.current * 0.5).toFixed(2)})`);
          ag.addColorStop(1, "rgba(56, 189, 248, 0)");
        } else {
          ag.addColorStop(0, "rgba(251, 146, 60, 0.28)");
          ag.addColorStop(1, "rgba(251, 146, 60, 0)");
        }
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Animated jet-boost exhaust cone
      if (boostFlashRef.current > 0.05) {
        const alpha = boostFlashRef.current;
        const fx = dinoBox.drawX + dinoBox.drawW * 0.44;
        const fy = dinoBox.drawY + dinoBox.drawH;
        const jetGrad = ctx.createRadialGradient(fx, fy + 4, 2, fx, fy + 10, 32);
        jetGrad.addColorStop(0, `rgba(254, 240, 138, ${alpha.toFixed(2)})`);
        jetGrad.addColorStop(0.5, `rgba(249, 115, 22, ${(alpha * 0.72).toFixed(2)})`);
        jetGrad.addColorStop(1, "rgba(249, 115, 22, 0)");
        ctx.fillStyle = jetGrad;
        ctx.beginPath();
        ctx.arc(fx, fy + 6, 32, 0, Math.PI * 2);
        ctx.fill();
      }

      // Speed-synced run cycle bob + dynamic shear lean
      const running = groundedRef.current && !gameOverRef.current;
      const runFreq = 13 + (runSpeed - BASE_SPEED) * 0.018;
      const runBobY = running ? Math.abs(Math.sin(t * runFreq)) * -4.2 : 0;
      const shearX = running ? (duckingRef.current ? -0.18 : -0.05 - Math.sin(t * runFreq) * 0.035) : 0;
      const airTilt = gameOverRef.current
        ? crashSpinRef.current
        : groundedRef.current
          ? duckingRef.current
            ? 0.14
            : Math.sin(t * runFreq) * 0.05
          : Math.max(-0.26, Math.min(0.32, dinoVYRef.current / 1600));

      ctx.save();
      ctx.translate(dinoBox.drawX + dinoBox.drawW * 0.48, dinoBox.drawY + dinoBox.drawH + runBobY);
      ctx.rotate(airTilt);
      ctx.transform(1, 0, shearX, 1, 0, 0);
      ctx.scale(squashXRef.current, squashYRef.current);

      const activeFrame =
        sprites?.dinoFrames[activeDinoFrameRef.current] || sprites?.dinoFrames[0];
      if (activeFrame && activeFrame.complete && activeFrame.naturalWidth > 0) {
        ctx.drawImage(activeFrame, -dinoBox.drawW * 0.48, -dinoBox.drawH, dinoBox.drawW, dinoBox.drawH);
      } else {
        ctx.fillStyle = "#2dd4bf";
        ctx.fillRect(-dinoBox.drawW * 0.48, -dinoBox.drawH, dinoBox.drawW, dinoBox.drawH);
      }
      ctx.restore();

      // Orbiting dizzy stars when knocked out!
      if (gameOverRef.current && crashYRef.current < 4) {
        for (let i = 0; i < 3; i++) {
          const a = t * 5.2 + (i * Math.PI * 2) / 3;
          const sx = dinoBox.drawX + 46 + Math.cos(a) * 18;
          const sy = dinoBox.drawY - 4 + Math.sin(a) * 5;
          ctx.fillStyle = i === 0 ? "#FDE047" : "#FDBA74";
          drawFourPointStar(ctx, sx, sy, 4.5, a);
        }
      }

      // 8. Particles (dots, shockwave rings, directional sparks, 4-point stars)
      for (const p of particlesRef.current) {
        const alpha = Math.max(0, p.life / p.maxLife);
        if (p.kind === "ring") {
          ctx.save();
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = alpha * 0.85;
          ctx.lineWidth = 2.6 * alpha + 0.8;
          ctx.beginPath();
          const radius = p.size + (1 - alpha) * 28;
          ctx.ellipse(p.x, p.y, radius, radius * 0.4, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (p.kind === "spark") {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.4, p.size * 0.65);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
          ctx.stroke();
          ctx.restore();
        } else if (p.kind === "star") {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          drawFourPointStar(ctx, p.x, p.y, p.size * (0.45 + 0.55 * alpha), (p.angle || 0) + t * 5);
          ctx.restore();
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.35 + 0.65 * alpha), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // 9. Foreground parallax silhouettes (4th layer depth at 1.32x speed)
      const fgOffset = (scrollDistRef.current * 1.32) % 210;
      ctx.fillStyle = "#080b12";
      for (let x = -210; x < WORLD_WIDTH + 210; x += 210) {
        const fx = x - fgOffset;
        ctx.beginPath();
        ctx.moveTo(fx, WORLD_HEIGHT);
        ctx.lineTo(fx + 14, WORLD_HEIGHT - 11);
        ctx.lineTo(fx + 29, WORLD_HEIGHT - 6);
        ctx.lineTo(fx + 46, WORLD_HEIGHT - 13);
        ctx.lineTo(fx + 62, WORLD_HEIGHT);
        ctx.closePath();
        ctx.fill();
      }

      // 10. Floating callouts with pop-in bounce
      for (const f of floatsRef.current) {
        const prog = 1 - f.life / f.maxLife;
        const pop = prog < 0.16 ? 0.65 + (prog / 0.16) * 0.55 : 1.2 - Math.min(0.2, (prog - 0.16) * 0.4);
        const alpha = Math.min(1, (f.life / f.maxLife) * 1.5);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `800 ${Math.round(13 * f.scale * pop)}px "Inter", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = "rgba(11, 15, 24, 0.9)";
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      // 11. Subtle fever vignette & airborne boost pill
      if (isFever) {
        const vig = ctx.createRadialGradient(
          WORLD_WIDTH / 2,
          WORLD_HEIGHT / 2,
          WORLD_WIDTH * 0.34,
          WORLD_WIDTH / 2,
          WORLD_HEIGHT / 2,
          WORLD_WIDTH * 0.62,
        );
        vig.addColorStop(0, "rgba(251, 146, 60, 0)");
        vig.addColorStop(1, "rgba(249, 115, 22, 0.18)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      }

      if (!groundedRef.current && airBoostsRef.current > 0 && !gameOverRef.current) {
        ctx.fillStyle = "rgba(11, 15, 24, 0.68)";
        ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(14, 12, 88, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#FDE68A";
        ctx.font = '700 10px "Inter", system-ui, sans-serif';
        ctx.textAlign = "center";
        ctx.fillText("BOOST READY", 58, 26.5);
      }

      // 12. Brief screen flash overlay on boost / slam / milestone / crash
      if (flashAlphaRef.current > 0.01) {
        ctx.fillStyle = flashColorRef.current;
        ctx.globalAlpha = flashAlphaRef.current;
        ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    };

    const tick = (timestamp: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = timestamp;
      const delta = Math.min((timestamp - lastTimeRef.current) / 1000, 0.045);
      lastTimeRef.current = timestamp;

      elapsedRef.current += delta;
      shakeRef.current = Math.max(0, shakeRef.current - delta * 28);
      boostFlashRef.current = Math.max(0, boostFlashRef.current - delta * 3.5);
      boostRechargeFlashRef.current = Math.max(0, boostRechargeFlashRef.current - delta * 2.8);
      flashAlphaRef.current = Math.max(0, flashAlphaRef.current - delta * 3.8);
      milestoneWaveRef.current = Math.max(0, milestoneWaveRef.current - delta * 1.4);

      if (hitstopRef.current > 0) {
        hitstopRef.current -= delta;
        drawScene(BASE_SPEED);
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const speedRamp = Math.min(MAX_SPEED - BASE_SPEED, scoreRef.current * 0.44);
      const runSpeed = BASE_SPEED + speedRamp;

      // Ambient shooting stars keep moving even during Game Over
      starTimerRef.current -= delta;
      if (starTimerRef.current <= 0) {
        starTimerRef.current = 2.6 + Math.random() * 3.4;
        starsRef.current.push({
          x: 240 + Math.random() * (WORLD_WIDTH - 260),
          y: 8 + Math.random() * 44,
          vx: -(240 + Math.random() * 140),
          vy: 68 + Math.random() * 52,
          len: 52 + Math.random() * 48,
          life: 0.72 + Math.random() * 0.3,
          maxLife: 1.02,
        });
      }
      for (const st of starsRef.current) {
        st.life -= delta;
        st.x += st.vx * delta;
        st.y += st.vy * delta;
      }
      starsRef.current = starsRef.current.filter((st) => st.life > 0);

      // Ambient canyon embers
      for (const em of embersRef.current) {
        em.x -= (em.speed + (gameOverRef.current ? 0 : runSpeed * 0.08)) * delta;
        em.y += (em.driftY + Math.sin(elapsedRef.current * 2 + em.phase) * 8) * delta;
        if (em.x < -8) {
          em.x = WORLD_WIDTH + 8;
          em.y = 26 + Math.random() * (GROUND_Y - 34);
        }
      }

      if (!gameOverRef.current) {
        scrollDistRef.current += runSpeed * delta;
        squashXRef.current += (1 - squashXRef.current) * Math.min(1, delta * 14);
        squashYRef.current += (1 - squashYRef.current) * Math.min(1, delta * 14);

        if (groundedRef.current) coyoteTimerRef.current = COYOTE_TIME;
        else coyoteTimerRef.current = Math.max(0, coyoteTimerRef.current - delta);
        jumpBufferTimerRef.current = Math.max(0, jumpBufferTimerRef.current - delta);

        if (comboRef.current > 1) {
          comboTimerRef.current -= delta;
          if (comboTimerRef.current <= 0) {
            comboRef.current = 1;
            comboTimerRef.current = 0;
          }
        }

        // Variable-gravity vertical physics
        if (!groundedRef.current) {
          const grav = dinoVYRef.current < 0 && jumpHeldRef.current ? GRAVITY_UP : GRAVITY_DOWN;
          dinoVYRef.current += grav * delta;
          dinoYRef.current -= dinoVYRef.current * delta;

          if (dinoYRef.current <= 0) {
            const impactSpeed = dinoVYRef.current;
            dinoYRef.current = 0;
            dinoVYRef.current = 0;
            groundedRef.current = true;
            airBoostsRef.current = 1;

            if (fastFallingRef.current || impactSpeed > 640) {
              squashXRef.current = 1.32;
              squashYRef.current = 0.68;
              shakeRef.current = Math.max(shakeRef.current, fastFallingRef.current ? 5.8 : 2.6);
              if (fastFallingRef.current) {
                triggerFlash("#38BDF8", 0.14);
                spawnRing(DINO_X + 38, GROUND_Y, 14, "#38BDF8", 0.36);
                sfx.slam();
              } else {
                sfx.land();
              }
              spawnBurst(
                DINO_X + 38,
                GROUND_Y - 1,
                fastFallingRef.current ? 15 : 8,
                fastFallingRef.current ? "#FDE68A" : "#CBD5E1",
                60,
                220,
                2.5,
                5.2,
                320,
                Math.PI * 0.9,
                -Math.PI / 2,
                "spark",
              );
            } else {
              squashXRef.current = 1.15;
              squashYRef.current = 0.85;
              sfx.land();
            }
            fastFallingRef.current = false;
            if (jumpBufferTimerRef.current > 0) executeGroundJump();
          }
        }

        // Multi-frame Nano Banana running animation cycle synced to runSpeed
        if (groundedRef.current) {
          if (duckingRef.current) {
            activeDinoFrameRef.current = 1; // Compact tucked pose for aerodynamic crouch-slide
          } else {
            const fps = 8.5 + ((runSpeed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)) * 7;
            animTimerRef.current += delta;
            if (animTimerRef.current >= 1 / fps) {
              animTimerRef.current -= 1 / fps;
              animStepRef.current = (animStepRef.current + 1) % RUN_CYCLE_ORDER.length;
              activeDinoFrameRef.current = RUN_CYCLE_ORDER[animStepRef.current];
            }
          }
        } else {
          // Dynamic stretched leap pose mid-air
          activeDinoFrameRef.current = dinoVYRef.current > 240 ? 1 : 2;
        }

        // Dynamic flowing scarf simulation anchored to Dino's neck
        const dinoBox = getDinoBox();
        const anchorX = dinoBox.drawX + (duckingRef.current && groundedRef.current ? 50 : 42);
        const anchorY = dinoBox.drawY + (duckingRef.current && groundedRef.current ? 15 : 22);
        const scarf = scarfRef.current;
        scarf[0].x = anchorX;
        scarf[0].y = anchorY;
        for (let i = 1; i < scarf.length; i++) {
          const prev = scarf[i - 1];
          const cur = scarf[i];
          const targetX = prev.x - (7.5 + runSpeed * 0.004);
          const wave = Math.sin(elapsedRef.current * 18 - i * 0.9) * (2.6 + i * 0.55);
          const velDrag = groundedRef.current ? 0 : Math.max(-6, Math.min(7, dinoVYRef.current * 0.01));
          const targetY = prev.y + wave + velDrag;
          cur.x += (targetX - cur.x) * Math.min(1, delta * 26);
          cur.y += (targetY - cur.y) * Math.min(1, delta * 18);
        }

        // Afterimage ghost spawning on air-boost, fast-fall slam, or Fever mode
        const wantGhosts =
          boostFlashRef.current > 0.25 ||
          fastFallingRef.current ||
          (comboRef.current >= 3 && !groundedRef.current) ||
          runSpeed > 520;
        if (wantGhosts) {
          ghostTimerRef.current -= delta;
          if (ghostTimerRef.current <= 0) {
            ghostTimerRef.current = fastFallingRef.current ? 0.025 : 0.042;
            const airTilt = groundedRef.current ? 0.04 : Math.max(-0.26, Math.min(0.32, dinoVYRef.current / 1600));
            ghostsRef.current.push({
              x: dinoBox.drawX,
              y: dinoBox.drawY,
              w: dinoBox.drawW,
              h: dinoBox.drawH,
              tilt: airTilt,
              sx: squashXRef.current,
              sy: squashYRef.current,
              alpha: 0.95,
              tint: fastFallingRef.current
                ? "hue-rotate(155deg) brightness(1.3)"
                : comboRef.current >= 3
                  ? "sepia(1) saturate(3) hue-rotate(-15deg)"
                  : "brightness(1.25)",
              frameIdx: activeDinoFrameRef.current,
            });
          }
        }

        // Running dust & slide friction sparks
        if (groundedRef.current) {
          dustTimerRef.current -= delta;
          if (dustTimerRef.current <= 0) {
            dustTimerRef.current = duckingRef.current ? 0.03 : 0.085;
            particlesRef.current.push({
              x: DINO_X + 18 + Math.random() * 14,
              y: GROUND_Y - 2,
              vx: -runSpeed * 0.28 - Math.random() * 45,
              vy: duckingRef.current ? -28 - Math.random() * 55 : -16 - Math.random() * 28,
              life: 0.26 + Math.random() * 0.14,
              maxLife: 0.4,
              size: duckingRef.current ? 3.4 : 2.5,
              color: duckingRef.current ? "#FDBA74" : "rgba(226, 232, 240, 0.72)",
              gravity: 130,
              kind: duckingRef.current ? "spark" : "dot",
            });
          }
        }

        // Move & spawn obstacles
        for (const obs of obstaclesRef.current) {
          obs.x -= runSpeed * delta;
          if (obs.type === "ptero") {
            obs.y = obs.baseY + Math.sin(elapsedRef.current * 4.5 + obs.phase) * 7.5;
            if (!obs.warned && obs.x > WORLD_WIDTH && obs.x < WORLD_WIDTH + 150) {
              obs.warned = true;
              sfx.warn();
            }
          } else if (Math.random() < delta * 2.4) {
            // Subtle rising crimson energy sparks off crystal cacti
            particlesRef.current.push({
              x: obs.x + 8 + Math.random() * (obs.width - 16),
              y: obs.y + 6 + Math.random() * 14,
              vx: -runSpeed * 0.15,
              vy: -32 - Math.random() * 34,
              life: 0.45,
              maxLife: 0.45,
              size: 1.8,
              color: Math.random() < 0.5 ? "#FB7185" : "#FDBA74",
              gravity: -15,
              kind: "dot",
            });
          }
        }
        obstaclesRef.current = obstaclesRef.current.filter((o) => o.x + o.width > -40);

        spawnTimerRef.current -= delta;
        if (spawnTimerRef.current <= 0) spawnObstacle(runSpeed);

        // Move coins + magnetic attraction curve when nearby!
        const dcx = (dinoBox.left + dinoBox.right) / 2;
        const dcy = (dinoBox.top + dinoBox.bottom) / 2;
        for (const c of coinItemsRef.current) {
          c.x -= runSpeed * delta;
          c.baseY += 0;
          const distX = dcx - c.x;
          const distY = dcy - c.y;
          const dist = Math.hypot(distX, distY);
          if (dist < MAGNET_RADIUS && dist > 1) {
            const pull = (1 - dist / MAGNET_RADIUS) * 440;
            c.x += (distX / dist) * pull * delta;
            c.y += (distY / dist) * pull * delta;
          } else {
            c.y = c.baseY + Math.sin(elapsedRef.current * 5 + c.phase) * 5;
          }
        }
        coinItemsRef.current = coinItemsRef.current.filter((c) => !c.collected && c.x > -30);

        coinTimerRef.current -= delta;
        if (coinTimerRef.current <= 0) {
          const r = Math.random();
          spawnCoins(r < 0.36 ? "single" : r < 0.72 ? "high" : "low", WORLD_WIDTH + 60);
          coinTimerRef.current = 2.4 + Math.random() * 2.1;
        }

        // Collect coins
        for (const c of coinItemsRef.current) {
          if (c.collected) continue;
          const dx = c.x - dcx;
          const dy = c.y - dcy;
          const r = c.size * 0.72 + 22;
          if (dx * dx + dy * dy <= r * r) {
            c.collected = true;
            coinsRef.current += 1;
            const bonus = 10 * comboRef.current;
            scoreRef.current += bonus;
            comboTimerRef.current = COMBO_DURATION;
            spawnRing(c.x, c.y, 6, "#FDE047", 0.3);
            spawnBurst(c.x, c.y, 6, "#FEF08A", 55, 175, 3.8, 6.2, 140, Math.PI * 2, 0, "star");
            spawnBurst(c.x, c.y, 8, "#FBBF24", 45, 165, 2, 4, 190, Math.PI * 2, 0, "spark");

            if (!groundedRef.current && airBoostsRef.current === 0) {
              airBoostsRef.current = 1;
              boostRechargeFlashRef.current = 1;
              spawnFloat(c.x, c.y - 16, "BOOST!", "#38BDF8", 1.1);
              sfx.boostRecharge();
            } else {
              spawnFloat(c.x, c.y - 10, `+${bonus}`, "#FDE047", 0.98);
              sfx.coin(comboRef.current);
            }
          }
        }

        // Obstacle collisions & near-miss scoring
        let crashed = false;
        for (const obs of obstaclesRef.current) {
          const insetX = obs.type === "ptero" ? 9 : 7;
          const insetTop = obs.type === "ptero" ? 9 : 6;
          const oLeft = obs.x + insetX;
          const oRight = obs.x + obs.width - insetX;
          const oTop = obs.y + insetTop;
          const oBottom = obs.y + obs.height - 4;

          if (dinoBox.left < oRight && dinoBox.right > oLeft && dinoBox.top < oBottom && dinoBox.bottom > oTop) {
            crashed = true;
            break;
          }

          if (!obs.scored && obs.x + obs.width < dinoBox.left) {
            obs.scored = true;
            scoreRef.current += 12 * comboRef.current;
            const verticalGap = Math.min(Math.abs(oTop - dinoBox.bottom), Math.abs(dinoBox.top - oBottom));
            if (verticalGap < 30 && !obs.nearMissed) {
              obs.nearMissed = true;
              const prevCombo = comboRef.current;
              comboRef.current = Math.min(5, comboRef.current + 1);
              maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
              comboTimerRef.current = COMBO_DURATION;
              const nmBonus = 20 * comboRef.current;
              scoreRef.current += nmBonus;
              spawnFloat(
                DINO_X + 48,
                dinoBox.top - 12,
                comboRef.current >= 3 ? `FEVER x${comboRef.current}!` : `CLOSE! x${comboRef.current}`,
                comboRef.current >= 3 ? "#FB923C" : "#34D399",
                comboRef.current >= 3 ? 1.18 : 1.08,
              );
              spawnRing(dinoBox.left + 20, dinoBox.bottom - 6, 8, "#34D399", 0.34);
              spawnBurst(dinoBox.left + 20, dinoBox.bottom, 10, "#34D399", 55, 165, 2, 4, 140, Math.PI * 2, 0, "spark");
              if (prevCombo < 3 && comboRef.current >= 3) {
                sfx.fever();
              } else {
                sfx.nearMiss();
              }
            }
          }
        }

        if (crashed) {
          gameOverRef.current = true;
          hitstopRef.current = 0.075;
          shakeRef.current = 13;
          crashVYRef.current = 240; // Small comic bounce up on impact!
          triggerFlash("#FB7185", 0.34);
          spawnRing(dinoBox.left + 22, (dinoBox.top + dinoBox.bottom) / 2, 12, "#F97316", 0.45);
          spawnBurst(dinoBox.left + 22, (dinoBox.top + dinoBox.bottom) / 2, 22, "#F97316", 85, 280, 2.5, 6, 480, Math.PI * 2, 0, "spark");
          spawnBurst(dinoBox.left + 22, (dinoBox.top + dinoBox.bottom) / 2, 12, "#2DD4BF", 55, 210, 2.5, 5, 520, Math.PI * 2, 0, "dot");
          const finalScore = Math.floor(scoreRef.current);
          const prevBest = bestScoreRef.current;
          if (finalScore > prevBest && finalScore > 0) {
            bestScoreRef.current = finalScore;
            saveBestScore(finalScore);
            newBestRef.current = true;
            celebrationTimerRef.current = 0.7;
            setPreviousBest(prevBest);
            setDisplayBestScore(prevBest);
            setNewBest(true);
            beatBestRef.current = true;
            milestoneWaveRef.current = 1;
            triggerFlash("#FDE68A", 0.28);
            // Celebratory golden confetti cannons from both sides!
            const confettiColors = ["#FDE047", "#FBBF24", "#34D399", "#FB7185", "#38BDF8"];
            confettiColors.forEach((col) => {
              spawnBurst(90, GROUND_Y - 10, 7, col, 140, 320, 3, 5.8, 320, Math.PI * 0.48, -Math.PI * 0.32, "dot");
              spawnBurst(WORLD_WIDTH - 90, GROUND_Y - 10, 7, col, 140, 320, 3, 5.8, 320, Math.PI * 0.48, -Math.PI * 0.68, "dot");
            });
            spawnBurst(WORLD_WIDTH * 0.5, 76, 16, "#FEF08A", 80, 250, 4.5, 8, 160, Math.PI * 2, 0, "star");
            sfx.newBest();
          } else {
            sfx.hit();
          }
          setGameOver(true);
          syncHud();
        } else {
          scoreRef.current += delta * (18 + (runSpeed - BASE_SPEED) * 0.036);
          const rounded = Math.floor(scoreRef.current);
          const milestone = Math.floor(rounded / 100);
          if (milestone > milestoneRef.current && milestone > 0) {
            milestoneRef.current = milestone;
            milestoneWaveRef.current = 1;
            triggerFlash("#FDE68A", 0.16);
            spawnBurst(WORLD_WIDTH * 0.5, 60, 14, "#FDE047", 65, 210, 4, 7, 160, Math.PI * 2, 0, "star");
            spawnFloat(WORLD_WIDTH / 2, 56, `${milestone * 100}!`, "#FDE68A", 1.35);
            sfx.milestone();
          }

          if (!beatBestRef.current && bestScoreRef.current > 0 && rounded > bestScoreRef.current) {
            beatBestRef.current = true;
            milestoneWaveRef.current = 1;
            spawnFloat(WORLD_WIDTH / 2, 84, "NEW BEST!", "#34D399", 1.2);
            sfx.newBest();
          }

          hudSyncTimerRef.current += delta;
          if (hudSyncTimerRef.current >= 0.08) {
            hudSyncTimerRef.current = 0;
            syncHud();
          }
        }
      } else {
        // Dramatic bounce + tumble settle on crash
        if (crashYRef.current > 0 || crashVYRef.current > 0) {
          crashVYRef.current -= 1200 * delta;
          crashYRef.current = Math.max(0, crashYRef.current + crashVYRef.current * delta);
          crashSpinRef.current = Math.max(-0.42, crashSpinRef.current - delta * 2.2);
        }

        // Ongoing golden fireworks & falling confetti during New High Score screen
        if (newBestRef.current) {
          celebrationTimerRef.current -= delta;
          if (celebrationTimerRef.current <= 0) {
            celebrationTimerRef.current = 0.85 + Math.random() * 0.45;
            const fx = 110 + Math.random() * (WORLD_WIDTH - 220);
            const fy = 26 + Math.random() * 72;
            const colors = ["#FDE047", "#FBBF24", "#34D399", "#FB7185", "#38BDF8"];
            const col = colors[Math.floor(Math.random() * colors.length)];
            spawnRing(fx, fy, 4, col, 0.42);
            spawnBurst(fx, fy, 10, col, 55, 165, 3, 5.5, 180, Math.PI * 2, 0, "star");
            spawnBurst(fx, fy, 6, "#FEF9C3", 40, 120, 2, 3.8, 210, Math.PI * 2, 0, "spark");
          }
        }
      }

      // Fade afterimage ghosts
      for (const g of ghostsRef.current) g.alpha -= delta * 3.8;
      ghostsRef.current = ghostsRef.current.filter((g) => g.alpha > 0.03);

      // Update particles & floats
      for (const p of particlesRef.current) {
        p.life -= delta;
        p.x += p.vx * delta;
        p.y += p.vy * delta;
        p.vy += p.gravity * delta;
      }
      particlesRef.current = particlesRef.current.filter((p) => p.life > 0);

      for (const f of floatsRef.current) {
        f.life -= delta;
        f.y += f.vy * delta;
        f.vy *= 0.94;
      }
      floatsRef.current = floatsRef.current.filter((f) => f.life > 0);

      drawScene(runSpeed);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Looping celebratory music strictly for the New High Score screen (Fmaj7 -> Dm7 -> Bbmaj7 -> C9 @ 116 BPM)
  useEffect(() => {
    if (!gameOver || !newBest || muted) {
      stopVictoryMusic();
      return;
    }

    const ctx = getAudioCtx();
    const out = audioBusRef.current || ctx?.destination;
    if (!ctx || !out) return;

    // Dedicated fadeable music bus routed through the warm room-echo bus
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, ctx.currentTime);
    bus.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 0.25);
    bus.connect(out);
    musicBusRef.current = bus;

    const note = (
      freq: number,
      startOffset: number,
      durSec: number,
      type: OscillatorType,
      peakGain: number,
      attackSec = 0.015,
    ) => {
      if (ctx.state === "closed" || mutedRef.current) return;
      const t0 = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(attackSec, durSec * 0.35));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + durSec + 0.04);
    };

    const beat = 60 / 116; // ~0.517s per beat
    const bar = beat * 4;  // ~2.07s per bar
    const bars: Array<{
      bass: number;
      pad: number[];
      melody: Array<[number, number, number]>; // [beatOffset, freq, durationBeats]
    }> = [
      // Bar 1: Fmaj7 — bright victorious lift
      {
        bass: 174.61, // F3
        pad: [261.63, 329.63, 440.0, 523.25], // C4 E4 A4 C5
        melody: [
          [0.0, 698.46, 0.9],   // F5
          [1.0, 880.0, 0.5],    // A5
          [1.5, 1046.5, 0.9],   // C6
          [2.5, 880.0, 0.5],    // A5
          [3.0, 987.77, 0.9],   // B5? Warm major-7 E5/C6 -> use 783.99 (G5)
        ],
      },
      // Bar 2: Dm7 — playful hopeful bounce
      {
        bass: 146.83, // D3
        pad: [261.63, 349.23, 440.0, 523.25],
        melody: [
          [0.0, 880.0, 0.8],    // A5
          [1.0, 698.46, 0.5],   // F5
          [1.5, 783.99, 0.9],   // G5
          [2.5, 659.25, 0.5],   // E5
          [3.0, 698.46, 0.95],  // F5
        ],
      },
      // Bar 3: Bbmaj7 — soaring warm chorus
      {
        bass: 116.54, // Bb2
        pad: [233.08, 293.66, 349.23, 440.0],
        melody: [
          [0.0, 587.33, 0.5],   // D5
          [0.5, 698.46, 0.5],   // F5
          [1.0, 932.33, 0.95],  // Bb5
          [2.0, 1046.5, 0.9],   // C6
          [3.0, 880.0, 0.95],   // A5
        ],
      },
      // Bar 4: C9 — joyful sparkling resolve back to Fmaj7
      {
        bass: 130.81, // C3
        pad: [261.63, 329.63, 392.0, 466.16],
        melody: [
          [0.0, 783.99, 0.5],   // G5
          [0.5, 880.0, 0.5],    // A5
          [1.0, 1046.5, 1.2],   // C6
          [2.5, 1174.66, 0.6],  // D6
          [3.2, 1046.5, 0.7],   // C6
        ],
      },
    ];
    // Fix Bar 1 beat 3 melody note to consonant G5 (783.99)
    bars[0].melody[4] = [3.0, 783.99, 0.9];

    let barIdx = 0;
    const playBar = () => {
      if (mutedRef.current || ctx.state === "closed") return;
      const b = bars[barIdx % bars.length];
      barIdx += 1;

      // Cozy soft sub-bass pulse on beats 1 & 3
      note(b.bass, 0, beat * 1.4, "sine", 0.085, 0.025);
      note(b.bass * 1.5, beat * 2, beat * 1.2, "sine", 0.055, 0.025);

      // Dreamy warm Rhodes-style pad chord
      b.pad.forEach((f, i) => {
        note(f, i * 0.018, bar * 0.96, "sine", 0.03, 0.14);
      });

      // Sparkling kalimba / bell victory melody
      for (const [offsetBeats, freq, lenBeats] of b.melody) {
        note(freq, offsetBeats * beat, lenBeats * beat * 1.25, "sine", 0.072, 0.008);
        note(freq * 2, offsetBeats * beat + 0.008, lenBeats * beat * 0.65, "triangle", 0.016, 0.006);
      }
    };

    // Start softly right after the celebratory fanfare shimmer finishes
    const startDelay = window.setTimeout(() => {
      playBar();
      musicIntervalRef.current = window.setInterval(playBar, bar * 1000);
    }, 340);

    return () => {
      window.clearTimeout(startDelay);
      stopVictoryMusic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameOver, newBest, muted]);

  useEffect(() => {
    return () => {
      stopVictoryMusic();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Smooth score roll-up animation on the New High Score celebration screen
  useEffect(() => {
    if (!gameOver || !newBest) return;
    const target = bestScore;
    const startVal = previousBest;
    const durationMs = 820;
    const startTime = performance.now();
    let frameId = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Smooth ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayBestScore(Math.round(startVal + (target - startVal) * eased));
      if (t < 1) frameId = requestAnimationFrame(step);
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [gameOver, newBest, bestScore, previousBest]);

  return (
    <div className="space-y-3">
      {/* Compact arcade HUD bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground font-medium">
            Analysis in progress · Canyon Dino Run
          </p>
          {combo > 1 && (
            <div className="inline-flex flex-col gap-0.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums transition-transform ${
                  fever
                    ? "bg-warning-subtle border border-warning/40 text-warning animate-pulse"
                    : "bg-success-subtle border border-success/35 text-success"
                }`}
              >
                {fever && <Flame className="h-3 w-3 fill-warning/30" />}
                {combo}x {fever ? "FEVER" : "COMBO"}
              </span>
              <span className="block h-[2px] w-full overflow-hidden rounded-full bg-border/70">
                <span
                  className={`block h-full transition-all duration-100 ${fever ? "bg-warning" : "bg-success"}`}
                  style={{ width: `${comboPct}%` }}
                />
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3.5 text-xs tabular-nums font-mono">
          <span className="inline-flex items-center gap-1 text-warning font-semibold" title="Energy coins">
            <Zap className="h-3.5 w-3.5 fill-warning/30" />
            {coins}
          </span>
          <span className="font-semibold text-success">Score: {score}</span>
          <span className="font-medium text-muted-foreground">Best: {bestScore}</span>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute game sound" : "Mute game sound"}
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-border/80 bg-surface-subtle text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Game viewport with dynamic Fever glow */}
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden rounded-lg border bg-[#141926] select-none transition-all duration-300 ${
          fever
            ? "border-warning/60 shadow-[0_0_20px_-6px_hsl(var(--warning)/0.45)]"
            : "border-border shadow-sm"
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          onPointerDown={() => triggerJumpInput()}
          onPointerUp={() => releaseJumpInput()}
          onPointerLeave={() => releaseJumpInput()}
          onKeyDown={(e) => {
            if (e.code === "Enter") {
              e.preventDefault();
              triggerJumpInput();
            }
          }}
          aria-label="Canyon Dino Runner game. Press Space, Arrow Up, W, or tap to jump and double jump. Press Arrow Down or S to duck or fast fall."
          className="block w-full cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <canvas ref={canvasRef} className="block w-full" />
        </div>

        {gameOver && newBest && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
            className="absolute inset-0 flex items-center justify-center px-6 py-4 backdrop-blur-[2.5px] overflow-hidden"
            style={{
              background:
                "radial-gradient(ellipse 68% 95% at 32% 50%, rgba(251, 191, 36, 0.28) 0%, rgba(20, 14, 6, 0.72) 56%, rgba(8, 10, 18, 0.84) 100%)",
            }}
          >
            {/* Full-bleed golden shimmer floor flare */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 opacity-60"
              style={{
                background:
                  "linear-gradient(to top, rgba(251, 191, 36, 0.24), transparent)",
              }}
            />

            {/* Spacious horizontal showcase — uses the full wide banner cleanly */}
            <div className="relative z-10 flex w-full max-w-[660px] flex-col items-center justify-center gap-4 sm:flex-row sm:gap-10">
              {/* Left hero zone: big floating Nano Banana trophy + rotating sunbeam + expanding rings + twinkling sparkles */}
              <motion.div
                initial={{ scale: 0.25, rotate: -18, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.08 }}
                className="relative flex h-28 w-28 sm:h-36 sm:w-36 shrink-0 items-center justify-center"
              >
                <div className="hs-sunburst pointer-events-none absolute -inset-12 rounded-full" />
                <div className="hs-ring-pulse pointer-events-none absolute inset-2 rounded-full border-2 border-amber-300/60" />
                <div
                  className="hs-ring-pulse pointer-events-none absolute inset-2 rounded-full border border-yellow-200/45"
                  style={{ animationDelay: "1.1s" }}
                />

                {/* Twinkling sparkles orbiting trophy */}
                <Sparkles
                  className="hs-sparkle pointer-events-none absolute -top-1 left-2 h-4 w-4 text-yellow-200"
                  style={{ animationDelay: "0s" }}
                />
                <Sparkles
                  className="hs-sparkle pointer-events-none absolute top-3 -right-1 h-5 w-5 text-amber-300"
                  style={{ animationDelay: "0.55s" }}
                />
                <Sparkles
                  className="hs-sparkle pointer-events-none absolute bottom-1 left-0 h-3.5 w-3.5 text-emerald-300"
                  style={{ animationDelay: "1.1s" }}
                />
                <Sparkles
                  className="hs-sparkle pointer-events-none absolute bottom-3 right-1 h-4 w-4 text-yellow-100"
                  style={{ animationDelay: "1.45s" }}
                />

                <img
                  src="/dino/trophy.png"
                  alt="Champion trophy"
                  className="hs-trophy-float relative z-10 h-24 sm:h-32 w-auto object-contain select-none"
                />
              </motion.div>

              {/* Right showcase zone: shimmering title, huge animated score roll-up, minimal stats, gleaming CTA */}
              <div className="flex flex-1 flex-col items-center text-center sm:items-start sm:text-left">
                <motion.div
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.32, delay: 0.16, ease: "easeOut" }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-400/15 px-3 py-0.5"
                >
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  <span className="hs-gold-text text-[11px] font-extrabold uppercase tracking-[0.2em]">
                    New High Score
                  </span>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, scale: 0.86 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", stiffness: 280, damping: 18, delay: 0.24 }}
                  className="mt-1.5 flex items-baseline gap-3"
                >
                  <span
                    className="font-mono text-5xl sm:text-6xl font-black tabular-nums leading-none text-white"
                    style={{ textShadow: "0 4px 26px rgba(251, 191, 36, 0.52)" }}
                  >
                    {displayBestScore}
                  </span>
                  {previousBest > 0 && bestScore > previousBest && (
                    <span className="inline-flex items-center rounded-full border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold tabular-nums text-emerald-300">
                      +{bestScore - previousBest}
                    </span>
                  )}
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: 0.34, ease: "easeOut" }}
                  className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs tabular-nums sm:justify-start"
                >
                  <span className="text-amber-100/70">
                    Prev <strong className="font-semibold text-white">{previousBest}</strong>
                  </span>
                  <span className="text-amber-300/40" aria-hidden="true">·</span>
                  <span className="text-amber-100/70">
                    Coins <strong className="font-semibold text-amber-300">{coins}</strong>
                  </span>
                  <span className="text-amber-300/40" aria-hidden="true">·</span>
                  <span className="text-amber-100/70">
                    Max Combo <strong className="font-semibold text-emerald-300">{maxCombo}x</strong>
                  </span>
                </motion.div>

                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ duration: 0.26, delay: 0.42, ease: "easeOut" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerJumpInput();
                  }}
                  className="hs-btn-shine mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 px-6 py-2.5 text-xs font-extrabold uppercase tracking-[0.08em] text-slate-950 shadow-[0_6px_22px_-4px_rgba(251,191,36,0.65)] transition-shadow hover:shadow-[0_8px_28px_-2px_rgba(251,191,36,0.8)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Play Again
                </motion.button>
              </div>
            </div>
          </motion.div>
        )}

        {gameOver && !newBest && (
          <div className="absolute inset-0 bg-[#0b0f18]/72 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="rounded-xl border border-slate-700/90 bg-[#131826]/95 px-6 py-4 text-center shadow-2xl space-y-3 min-w-[238px] animate-in zoom-in-95 duration-200">
              <div className="space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rose-400">
                  Game Over
                </p>
                <p className="text-2xl font-bold tabular-nums text-white leading-tight">{score}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 text-[11px] tabular-nums">
                <div>
                  <p className="text-slate-400 text-[10px] uppercase">Best</p>
                  <p className="font-semibold text-slate-100">{bestScore}</p>
                </div>
                <div>
                  <p className="text-slate-400 text-[10px] uppercase">Coins</p>
                  <p className="font-semibold text-amber-400">{coins}</p>
                </div>
                <div>
                  <p className="text-slate-400 text-[10px] uppercase">Combo</p>
                  <p className="font-semibold text-emerald-400">{maxCombo}x</p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerJumpInput();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-slate-950 font-semibold text-xs py-2 px-4 transition-colors shadow-sm"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Play Again
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Controls legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.5 font-mono text-[10px]">Space</kbd> /{" "}
          <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.5 font-mono text-[10px]">↑</kbd>{" "}
          Jump & Double-jump (hold for higher arc) ·{" "}
          <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.5 font-mono text-[10px]">↓</kbd>{" "}
          Duck / Slam
        </span>
        <span className="inline-flex items-center gap-1.5">
          {!gameOver && (
            <span className={`h-1.5 w-1.5 rounded-full ${airBoostReady ? "bg-warning" : "bg-muted-foreground/40"}`} />
          )}
          {gameOver
            ? "Press Space or click Play Again."
            : airBoostReady
              ? "Boost ready · grab coins mid-air to recharge"
              : "Running"}
        </span>
      </div>
    </div>
  );
}

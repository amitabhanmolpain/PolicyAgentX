import { useEffect, useRef, useState } from "react";
import { RotateCcw, Volume2, VolumeX, Zap } from "lucide-react";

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
  ring?: boolean;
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

interface Sprites {
  backdrop: HTMLImageElement;
  dino: HTMLImageElement;
  cactus: HTMLImageElement;
  ptero: HTMLImageElement;
  coin: HTMLImageElement;
}

const WORLD_WIDTH = 920;
const WORLD_HEIGHT = 250;
const GROUND_Y = 208;

const DINO_X = 96;
const DINO_RUN_W = 80;
const DINO_RUN_H = 54;
const DINO_DUCK_W = 86;
const DINO_DUCK_H = 36;

// Snappy platformer-grade physics
const BASE_SPEED = 330;
const MAX_SPEED = 640;
const JUMP_VELOCITY = -585;
const DOUBLE_JUMP_VELOCITY = -515;
const GRAVITY_UP = 1520;
const GRAVITY_DOWN = 2280; // Heavier descent feels tighter and less floaty
const FAST_FALL_VELOCITY = 980;
const COYOTE_TIME = 0.11; // seconds
const JUMP_BUFFER_TIME = 0.13; // seconds

const BEST_SCORE_STORAGE_KEY = "policyagentx_dino_best_v2";
const MUTE_STORAGE_KEY = "policyagentx_dino_muted_v1";

function loadBestScore(): number {
  try {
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

export default function DinoLoadingGame() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const spritesRef = useRef<Sprites | null>(null);

  // Core simulation refs (mutated inside rAF, zero React churn)
  const lastTimeRef = useRef(0);
  const elapsedRef = useRef(0);
  const scrollDistRef = useRef(0);
  const spawnTimerRef = useRef(0.95);
  const coinTimerRef = useRef(1.4);
  const nextIdRef = useRef(1);

  const dinoYRef = useRef(0); // Height above ground (0 = grounded, positive = up)
  const dinoVYRef = useRef(0); // Negative = moving up, positive = falling down
  const groundedRef = useRef(true);
  const duckingRef = useRef(false);
  const jumpHeldRef = useRef(false);
  const coyoteTimerRef = useRef(0);
  const jumpBufferTimerRef = useRef(0);
  const airBoostsRef = useRef(1);
  const squashXRef = useRef(1);
  const squashYRef = useRef(1);
  const dustTimerRef = useRef(0);
  const boostFlashRef = useRef(0);
  const fastFallingRef = useRef(false);

  const scoreRef = useRef(0);
  const bestScoreRef = useRef(loadBestScore());
  const coinsRef = useRef(0);
  const comboRef = useRef(1);
  const maxComboRef = useRef(1);
  const comboTimerRef = useRef(0);
  const milestoneRef = useRef(0);
  const beatBestRef = useRef(false);

  const obstaclesRef = useRef<Obstacle[]>([]);
  const coinItemsRef = useRef<Coin[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const floatsRef = useRef<FloatingText[]>([]);

  const shakeRef = useRef(0);
  const hitstopRef = useRef(0);
  const gameOverRef = useRef(false);
  const mutedRef = useRef(loadMuted());
  const hudSyncTimerRef = useRef(0);

  // Reactive HUD state (synced conservatively, never every frame)
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => loadBestScore());
  const [coins, setCoins] = useState(0);
  const [combo, setCombo] = useState(1);
  const [maxCombo, setMaxCombo] = useState(1);
  const [airBoostReady, setAirBoostReady] = useState(true);
  const [gameOver, setGameOver] = useState(false);
  const [newBest, setNewBest] = useState(false);
  const [muted, setMuted] = useState(() => loadMuted());

  const getAudioCtx = (): AudioContext | null => {
    if (mutedRef.current) return null;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioContext();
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
    type: OscillatorType,
    gain = 0.03,
    glideTo?: number,
    delaySec = 0,
  ) => {
    const ctx = getAudioCtx();
    if (!ctx) return;

    const start = ctx.currentTime + delaySec;
    const dur = durationMs / 1000;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), start + dur);
    }

    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  const sfx = {
    jump: () => {
      playTone(300, 110, "triangle", 0.032, 620);
      playTone(460, 75, "sine", 0.016, 760, 0.02);
    },
    boost: () => {
      playTone(520, 130, "sawtooth", 0.018, 1080);
      playTone(880, 95, "triangle", 0.022, 1360, 0.025);
    },
    slam: () => {
      playTone(170, 95, "triangle", 0.04, 65);
    },
    coin: (comboLevel: number) => {
      const pitch = 680 + Math.min(comboLevel - 1, 5) * 95;
      playTone(pitch, 75, "sine", 0.024, pitch * 1.25);
      playTone(pitch * 1.5, 90, "triangle", 0.018, pitch * 1.75, 0.045);
    },
    nearMiss: () => {
      playTone(760, 70, "triangle", 0.02, 1140);
    },
    milestone: () => {
      playTone(587, 80, "triangle", 0.022, 740, 0);
      playTone(740, 80, "triangle", 0.022, 880, 0.07);
      playTone(1046, 140, "triangle", 0.024, 1175, 0.14);
    },
    hit: () => {
      playTone(210, 170, "sawtooth", 0.042, 72);
      playTone(125, 190, "square", 0.026, 48, 0.03);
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
  ) => {
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * spreadAngle;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = 0.28 + Math.random() * 0.32;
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
      });
    }
  };

  const spawnFloat = (x: number, y: number, text: string, color: string, scale = 1) => {
    floatsRef.current.push({
      x,
      y,
      vy: -56,
      text,
      color,
      life: 0.85,
      maxLife: 0.85,
      scale,
    });
  };

  const syncHud = () => {
    setScore(Math.floor(scoreRef.current));
    setBestScore(bestScoreRef.current);
    setCoins(coinsRef.current);
    setCombo(comboRef.current);
    setMaxCombo(maxComboRef.current);
    setAirBoostReady(airBoostsRef.current > 0);
  };

  const resetGame = () => {
    obstaclesRef.current = [];
    coinItemsRef.current = [];
    particlesRef.current = [];
    floatsRef.current = [];

    spawnTimerRef.current = 0.8;
    coinTimerRef.current = 0.6;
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

    shakeRef.current = 0;
    hitstopRef.current = 0;
    gameOverRef.current = false;

    setGameOver(false);
    setNewBest(false);
    syncHud();
  };

  const executeGroundJump = () => {
    dinoVYRef.current = JUMP_VELOCITY;
    groundedRef.current = false;
    coyoteTimerRef.current = 0;
    jumpBufferTimerRef.current = 0;
    fastFallingRef.current = false;
    squashXRef.current = 0.8;
    squashYRef.current = 1.24;
    spawnBurst(DINO_X + 36, GROUND_Y - 2, 8, "#E2E8F0", 40, 145, 2.2, 4.4, 240, Math.PI * 0.9, -Math.PI / 2);
    sfx.jump();
  };

  const executeAirBoost = () => {
    dinoVYRef.current = DOUBLE_JUMP_VELOCITY;
    airBoostsRef.current = 0;
    fastFallingRef.current = false;
    boostFlashRef.current = 1;
    squashXRef.current = 0.78;
    squashYRef.current = 1.28;
    particlesRef.current.push({
      x: DINO_X + 34,
      y: GROUND_Y - dinoYRef.current - 6,
      vx: 0,
      vy: 0,
      life: 0.34,
      maxLife: 0.34,
      size: 16,
      color: "#FBBF24",
      gravity: 0,
      ring: true,
    });
    spawnBurst(
      DINO_X + 32,
      GROUND_Y - dinoYRef.current - 4,
      14,
      "#FBBF24",
      70,
      200,
      2.5,
      5,
      220,
      Math.PI * 1.1,
      Math.PI / 2,
    );
    sfx.boost();
    setAirBoostReady(false);
  };

  const triggerJumpInput = () => {
    getAudioCtx();

    if (gameOverRef.current) {
      resetGame();
      sfx.milestone();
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

    // Store jump input so pressing slightly before landing still jumps immediately
    jumpBufferTimerRef.current = JUMP_BUFFER_TIME;
  };

  const releaseJumpInput = () => {
    jumpHeldRef.current = false;
    // Variable jump height: releasing early gives a crisp short hop
    if (!groundedRef.current && dinoVYRef.current < -160) {
      dinoVYRef.current *= 0.52;
    }
  };

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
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
      dino: makeImg("/dino/dino-run.png"),
      cactus: makeImg("/dino/cactus.png"),
      ptero: makeImg("/dino/pterodactyl.png"),
      coin: makeImg("/dino/coin.png"),
    };
  }, []);

  // Keyboard controls (safe against focused inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;

      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        if (!e.repeat) {
          triggerJumpInput();
        }
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        e.preventDefault();
        if (gameOverRef.current) return;
        duckingRef.current = true;
        if (!groundedRef.current && !fastFallingRef.current) {
          fastFallingRef.current = true;
          dinoVYRef.current = Math.max(dinoVYRef.current, FAST_FALL_VELOCITY);
          squashXRef.current = 0.82;
          squashYRef.current = 1.24;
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

  // Main game loop + HiDPI responsive canvas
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
      const cssH = Math.max(180, Math.floor(cssW * (WORLD_HEIGHT / WORLD_WIDTH)));
      const cappedH = Math.min(268, Math.max(200, cssH));

      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cappedH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cappedH * dpr);
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    const getDinoBox = () => {
      const duck = duckingRef.current && groundedRef.current;
      const w = duck ? DINO_DUCK_W : DINO_RUN_W;
      const h = duck ? DINO_DUCK_H : DINO_RUN_H;
      const top = GROUND_Y - h - dinoYRef.current;
      // Forgiving hitbox inset so clipping a spike tip doesn't feel cheap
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
          const arcY = GROUND_Y - 58 - Math.sin(t * Math.PI) * 72;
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
      const pteroChance = s < 40 ? 0.16 : Math.min(0.42, 0.26 + s / 2200);
      const roll = Math.random();

      if (roll < pteroChance) {
        // 3 clear flight bands: low (jump), mid (duck under or high jump!), high (safe low / jump coin risk)
        const bandRoll = Math.random();
        const height = 42;
        const width = 64;
        let baseY = GROUND_Y - 76; // Mid band — great for ducking!
        if (bandRoll < 0.35) {
          baseY = GROUND_Y - 46; // Ground skimmer — jump over
        } else if (bandRoll > 0.72) {
          baseY = GROUND_Y - 118; // High flyer — jump carefully or sprint under
        }
        obstaclesRef.current.push({
          id: nextIdRef.current++,
          type: "ptero",
          x: WORLD_WIDTH + 30,
          y: baseY,
          baseY,
          width,
          height,
          phase: Math.random() * Math.PI * 2,
          scored: false,
          nearMissed: false,
        });
        if (bandRoll < 0.72 && Math.random() < 0.55) {
          spawnCoins("low", WORLD_WIDTH + 20);
        }
      } else if (s > 110 && roll > 0.82) {
        // Twin crystal cluster — rewards full jump or double-jump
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
        if (Math.random() < 0.65) {
          spawnCoins("arc", WORLD_WIDTH + 10);
        }
      } else if (roll > 0.6) {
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
        if (Math.random() < 0.5) {
          spawnCoins("arc", WORLD_WIDTH + 0);
        }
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

      // Dynamic fair spacing scaled by current speed
      const minGapPx = 285 + Math.min(180, (runSpeed - BASE_SPEED) * 0.55);
      const maxGapPx = 460 + Math.min(200, (runSpeed - BASE_SPEED) * 0.45);
      const gapPx = minGapPx + Math.random() * (maxGapPx - minGapPx);
      spawnTimerRef.current = gapPx / runSpeed;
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
        const wx = x + shift;
        const idx = Math.floor(wx / step);
        const h1 = Math.sin(idx * 1.37) * amp * 0.58 + Math.cos(idx * 0.73) * amp * 0.42;
        const py = baseY + h1;
        ctx.lineTo(x - (shift % step), py);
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
          const wx = x + shift;
          const idx = Math.floor(wx / step);
          const h1 = Math.sin(idx * 1.37) * amp * 0.58 + Math.cos(idx * 0.73) * amp * 0.42;
          const py = baseY + h1;
          if (x === -step) ctx.moveTo(x - (shift % step), py);
          else ctx.lineTo(x - (shift % step), py);
        }
        ctx.stroke();
      }
    };

    const drawScene = (runSpeed: number) => {
      const sprites = spritesRef.current;
      const cw = canvas.width;
      const ch = canvas.height;
      const scaleX = cw / WORLD_WIDTH;
      const scaleY = ch / WORLD_HEIGHT;

      ctx.save();
      ctx.scale(scaleX, scaleY);

      // Camera shake offset
      if (shakeRef.current > 0.2) {
        const sx = (Math.random() - 0.5) * shakeRef.current * 2;
        const sy = (Math.random() - 0.5) * shakeRef.current * 1.5;
        ctx.translate(sx, sy);
      }

      // 1. Nano Banana twilight dusk panorama (horizon mesas + sunset + city domes)
      if (sprites?.backdrop.complete && sprites.backdrop.naturalWidth > 0) {
        const img = sprites.backdrop;
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        // Frame the sunset glow, both city-dome skylines, mesas, and teal hills flush to the track
        const sy = Math.floor(ih * 0.40);
        const sh = Math.floor(ih * 0.525);
        ctx.drawImage(img, 0, sy, iw, sh, 0, 0, WORLD_WIDTH, GROUND_Y);

        // Soft upper twilight vignette to blend the sky seamlessly at the top edge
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

      // Crisp pale cream crescent moon (matching Nano Banana sky palette, seamless bezier cutout)
      ctx.save();
      const moonX = 114;
      const moonY = 44;
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 44);
      moonGlow.addColorStop(0, "rgba(255, 244, 214, 0.28)");
      moonGlow.addColorStop(1, "rgba(255, 244, 214, 0)");
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FEF3C7";
      ctx.beginPath();
      ctx.arc(moonX, moonY, 16, 0.45 * Math.PI, 1.85 * Math.PI, false);
      ctx.quadraticCurveTo(moonX - 1, moonY + 2, moonX + Math.cos(0.45 * Math.PI) * 16, moonY + Math.sin(0.45 * Math.PI) * 16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Subtle atmospheric twilight shimmer + stars twinkling
      const t = elapsedRef.current;
      for (let i = 0; i < 16; i++) {
        const px = (i * 71 + 43) % WORLD_WIDTH;
        const py = 12 + ((i * 29) % 72);
        const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.9));
        ctx.fillStyle = `rgba(255, 245, 224, ${twinkle.toFixed(2)})`;
        ctx.fillRect(px, py, i % 3 === 0 ? 2 : 1.3, i % 3 === 0 ? 2 : 1.3);
      }

      // 2. Parallax scrolling ridges (real sense of velocity!)
      drawParallaxRidge(scrollDistRef.current * 0.14, GROUND_Y - 34, 15, 76, "rgba(37, 45, 68, 0.65)");
      drawParallaxRidge(
        scrollDistRef.current * 0.34,
        GROUND_Y - 16,
        9,
        58,
        "#1f293d",
        "rgba(244, 162, 97, 0.22)",
      );

      // 3. Speed lines when running fast
      const speedNorm = Math.max(0, Math.min(1, (runSpeed - 420) / (MAX_SPEED - 420)));
      if (speedNorm > 0.05 && !gameOverRef.current) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 232, 195, ${(0.08 + speedNorm * 0.18).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 6; i++) {
          const ly = 28 + ((i * 31) % 130);
          const len = 36 + speedNorm * 58;
          const lx = WORLD_WIDTH - ((scrollDistRef.current * 1.7 + i * 190) % (WORLD_WIDTH + 160));
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + len, ly);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Desert track ground plane
      const groundGrad = ctx.createLinearGradient(0, GROUND_Y - 2, 0, WORLD_HEIGHT);
      groundGrad.addColorStop(0, "#1c2233");
      groundGrad.addColorStop(0.28, "#141926");
      groundGrad.addColorStop(1, "#0b0f18");
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, GROUND_Y - 2, WORLD_WIDTH, WORLD_HEIGHT - GROUND_Y + 2);

      // Crisp warm horizon highlight edge
      const rimGrad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, 0);
      rimGrad.addColorStop(0, "rgba(245, 158, 11, 0.35)");
      rimGrad.addColorStop(0.5, "rgba(251, 146, 60, 0.72)");
      rimGrad.addColorStop(1, "rgba(45, 212, 191, 0.4)");
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, GROUND_Y - 2, WORLD_WIDTH, 2.5);

      // Scrolling ground pebbles, hash marks & lane texture
      const trackOffset = scrollDistRef.current % 64;
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      for (let x = -64; x < WORLD_WIDTH + 64; x += 64) {
        const dx = x - trackOffset;
        ctx.fillRect(dx, GROUND_Y + 9, 24, 2);
        ctx.fillRect(dx + 38, GROUND_Y + 18, 10, 2);
        ctx.fillRect(dx + 14, GROUND_Y + 28, 5, 1.5);
      }

      // 5. Collectibles (Nano Banana golden hex coins)
      for (const c of coinItemsRef.current) {
        if (c.collected) continue;
        const cy = c.y;
        const bobScale = 0.85 + 0.15 * Math.sin(t * 7 + c.phase);
        const pulse = 0.28 + 0.16 * Math.sin(t * 6 + c.phase);

        // Warm glint halo
        const glow = ctx.createRadialGradient(c.x, cy, 2, c.x, cy, c.size * 0.9);
        glow.addColorStop(0, `rgba(251, 191, 36, ${pulse.toFixed(2)})`);
        glow.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(c.x, cy, c.size * 0.9, 0, Math.PI * 2);
        ctx.fill();

        if (sprites?.coin.complete && sprites.coin.naturalWidth > 0) {
          const cwDraw = c.size * bobScale;
          const chDraw = c.size * 1.12;
          ctx.drawImage(sprites.coin, c.x - cwDraw / 2, cy - chDraw / 2, cwDraw, chDraw);
        } else {
          ctx.fillStyle = "#FBBF24";
          ctx.beginPath();
          ctx.arc(c.x, cy, c.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 6. Obstacles (Nano Banana crystal cactus & flapping pterodactyl)
      for (const obs of obstaclesRef.current) {
        // Ground contact shadow
        if (obs.type === "ptero") {
          const heightFactor = Math.max(0.25, 1 - (GROUND_Y - (obs.y + obs.height)) / 180);
          ctx.fillStyle = `rgba(0, 0, 0, ${(0.28 * heightFactor).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(obs.x + obs.width / 2, GROUND_Y + 3, obs.width * 0.34 * heightFactor, 4, 0, 0, Math.PI * 2);
          ctx.fill();

          // Dynamic wing-flap squash & tilt
          const flap = Math.sin(t * 14 + obs.phase);
          const wy = 1 + flap * 0.14;
          const tilt = flap * 0.08;
          ctx.save();
          ctx.translate(obs.x + obs.width / 2, obs.y + obs.height / 2);
          ctx.rotate(tilt);
          ctx.scale(1, wy);
          if (sprites?.ptero.complete && sprites.ptero.naturalWidth > 0) {
            ctx.drawImage(sprites.ptero, -obs.width / 2, -obs.height / 2, obs.width, obs.height);
          } else {
            ctx.fillStyle = "#f97316";
            ctx.fillRect(-obs.width / 2, -obs.height / 2, obs.width, obs.height);
          }
          ctx.restore();
        } else {
          ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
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

      // 7. Dino shadow + sprite with squash/stretch, bounce, crouch & jet flash
      const dinoBox = getDinoBox();
      const shadowScale = Math.max(0.32, 1 - dinoYRef.current / 185);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.42 * shadowScale).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(
        dinoBox.drawX + dinoBox.drawW * 0.46,
        GROUND_Y + 2,
        29 * shadowScale,
        5 * shadowScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Dynamic jet-boost aura underneath feet
      if (boostFlashRef.current > 0.05) {
        const alpha = boostFlashRef.current;
        const jetGrad = ctx.createRadialGradient(
          dinoBox.drawX + dinoBox.drawW * 0.44,
          dinoBox.drawY + dinoBox.drawH,
          2,
          dinoBox.drawX + dinoBox.drawW * 0.44,
          dinoBox.drawY + dinoBox.drawH + 10,
          28,
        );
        jetGrad.addColorStop(0, `rgba(254, 240, 138, ${alpha.toFixed(2)})`);
        jetGrad.addColorStop(0.5, `rgba(249, 115, 22, ${(alpha * 0.65).toFixed(2)})`);
        jetGrad.addColorStop(1, "rgba(249, 115, 22, 0)");
        ctx.fillStyle = jetGrad;
        ctx.beginPath();
        ctx.arc(dinoBox.drawX + dinoBox.drawW * 0.44, dinoBox.drawY + dinoBox.drawH + 4, 28, 0, Math.PI * 2);
        ctx.fill();
      }

      // Running gait animation: subtle energetic bob & forward lean
      const running = groundedRef.current && !gameOverRef.current;
      const runBobY = running ? Math.abs(Math.sin(t * 16)) * -3.5 : 0;
      const airTilt = groundedRef.current
        ? duckingRef.current
          ? 0.14
          : Math.sin(t * 16) * 0.045
        : Math.max(-0.24, Math.min(0.28, dinoVYRef.current / 1700));

      ctx.save();
      ctx.translate(dinoBox.drawX + dinoBox.drawW * 0.48, dinoBox.drawY + dinoBox.drawH + runBobY);
      ctx.rotate(gameOverRef.current ? -0.22 : airTilt);
      ctx.scale(squashXRef.current, squashYRef.current);

      if (sprites?.dino.complete && sprites.dino.naturalWidth > 0) {
        ctx.drawImage(
          sprites.dino,
          -dinoBox.drawW * 0.48,
          -dinoBox.drawH,
          dinoBox.drawW,
          dinoBox.drawH,
        );
      } else {
        ctx.fillStyle = "#2dd4bf";
        ctx.fillRect(-dinoBox.drawW * 0.48, -dinoBox.drawH, dinoBox.drawW, dinoBox.drawH);
      }
      ctx.restore();

      // 8. Particles
      for (const p of particlesRef.current) {
        const alpha = Math.max(0, p.life / p.maxLife);
        if (p.ring) {
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = alpha * 0.85;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          const radius = p.size + (1 - alpha) * 26;
          ctx.ellipse(p.x, p.y, radius, radius * 0.42, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // 9. Floating callout texts
      for (const f of floatsRef.current) {
        const alpha = Math.min(1, (f.life / f.maxLife) * 1.4);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${Math.round(13 * f.scale)}px "Inter", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      // Subtle mid-air boost indicator badge on canvas corner when airborne
      if (!groundedRef.current && airBoostsRef.current > 0 && !gameOverRef.current) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.62)";
        ctx.beginPath();
        ctx.roundRect(14, 12, 86, 22, 11);
        ctx.fill();
        ctx.fillStyle = "#FBBF24";
        ctx.font = '600 10px "Inter", system-ui, sans-serif';
        ctx.textAlign = "center";
        ctx.fillText("BOOST READY", 57, 26.5);
      }

      ctx.restore();
    };

    const tick = (timestamp: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = timestamp;
      const rawDelta = (timestamp - lastTimeRef.current) / 1000;
      lastTimeRef.current = timestamp;
      const delta = Math.min(rawDelta, 0.045);

      // Decay camera shake & flash regardless of hitstop
      shakeRef.current = Math.max(0, shakeRef.current - delta * 28);
      boostFlashRef.current = Math.max(0, boostFlashRef.current - delta * 3.6);

      if (hitstopRef.current > 0) {
        hitstopRef.current -= delta;
        drawScene(BASE_SPEED);
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const speedRamp = Math.min(MAX_SPEED - BASE_SPEED, scoreRef.current * 0.42);
      const runSpeed = BASE_SPEED + speedRamp;

      if (!gameOverRef.current) {
        elapsedRef.current += delta;
        scrollDistRef.current += runSpeed * delta;

        // Smooth squash-and-stretch spring return
        squashXRef.current += (1 - squashXRef.current) * Math.min(1, delta * 14);
        squashYRef.current += (1 - squashYRef.current) * Math.min(1, delta * 14);

        // Coyote & jump buffer timers
        if (groundedRef.current) {
          coyoteTimerRef.current = COYOTE_TIME;
        } else {
          coyoteTimerRef.current = Math.max(0, coyoteTimerRef.current - delta);
        }
        jumpBufferTimerRef.current = Math.max(0, jumpBufferTimerRef.current - delta);

        // Combo decay timer
        if (comboRef.current > 1) {
          comboTimerRef.current -= delta;
          if (comboTimerRef.current <= 0) {
            comboRef.current = 1;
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

            if (fastFallingRef.current || impactSpeed > 650) {
              squashXRef.current = 1.28;
              squashYRef.current = 0.72;
              shakeRef.current = Math.max(shakeRef.current, fastFallingRef.current ? 4.5 : 2.2);
              spawnBurst(
                DINO_X + 38,
                GROUND_Y - 1,
                fastFallingRef.current ? 12 : 7,
                "#CBD5E1",
                55,
                190,
                2.5,
                5,
                320,
                Math.PI * 0.9,
                -Math.PI / 2,
              );
              if (fastFallingRef.current) sfx.slam();
            } else {
              squashXRef.current = 1.15;
              squashYRef.current = 0.86;
            }
            fastFallingRef.current = false;

            // Execute buffered jump on the exact landing frame
            if (jumpBufferTimerRef.current > 0) {
              executeGroundJump();
            }
          }
        }

        // Running dust trail
        if (groundedRef.current) {
          dustTimerRef.current -= delta;
          if (dustTimerRef.current <= 0) {
            dustTimerRef.current = duckingRef.current ? 0.04 : 0.095;
            particlesRef.current.push({
              x: DINO_X + 18 + Math.random() * 14,
              y: GROUND_Y - 2,
              vx: -runSpeed * 0.25 - Math.random() * 35,
              vy: -18 - Math.random() * 28,
              life: 0.28 + Math.random() * 0.14,
              maxLife: 0.42,
              size: duckingRef.current ? 3.5 : 2.6,
              color: duckingRef.current ? "#FDBA74" : "rgba(226, 232, 240, 0.75)",
              gravity: 110,
            });
          }
        }

        // Move & spawn obstacles
        for (const obs of obstaclesRef.current) {
          obs.x -= runSpeed * delta;
          if (obs.type === "ptero") {
            obs.y = obs.baseY + Math.sin(elapsedRef.current * 4.5 + obs.phase) * 7;
          }
        }
        obstaclesRef.current = obstaclesRef.current.filter((o) => o.x + o.width > -30);

        spawnTimerRef.current -= delta;
        if (spawnTimerRef.current <= 0) {
          spawnObstacle(runSpeed);
        }

        // Move & spawn standalone coins
        for (const c of coinItemsRef.current) {
          c.x -= runSpeed * delta;
          c.y = c.baseY + Math.sin(elapsedRef.current * 5 + c.phase) * 5;
        }
        coinItemsRef.current = coinItemsRef.current.filter((c) => !c.collected && c.x > -30);

        coinTimerRef.current -= delta;
        if (coinTimerRef.current <= 0) {
          const r = Math.random();
          spawnCoins(r < 0.4 ? "single" : r < 0.75 ? "high" : "low", WORLD_WIDTH + 60);
          coinTimerRef.current = 2.6 + Math.random() * 2.2;
        }

        // Collision detection
        const dino = getDinoBox();

        // Collect coins
        for (const c of coinItemsRef.current) {
          if (c.collected) continue;
          const dx = c.x - (dino.left + dino.right) / 2;
          const dy = c.y - (dino.top + dino.bottom) / 2;
          const r = c.size * 0.72 + 20;
          if (dx * dx + dy * dy <= r * r) {
            c.collected = true;
            coinsRef.current += 1;
            const bonus = 10 * comboRef.current;
            scoreRef.current += bonus;
            comboTimerRef.current = 3.2;

            // Bonus: grabbing a coin mid-air refreshes your jet-boost!
            const refreshedBoost = !groundedRef.current && airBoostsRef.current === 0;
            if (refreshedBoost) {
              airBoostsRef.current = 1;
              spawnFloat(c.x, c.y - 16, "BOOST!", "#38BDF8", 1.05);
            } else {
              spawnFloat(c.x, c.y - 10, `+${bonus}`, "#FDE047", 0.96);
            }
            spawnBurst(c.x, c.y, 9, "#FBBF24", 45, 165, 2, 4, 180);
            sfx.coin(comboRef.current);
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

          if (dino.left < oRight && dino.right > oLeft && dino.top < oBottom && dino.bottom > oTop) {
            crashed = true;
            break;
          }

          if (!obs.scored && obs.x + obs.width < dino.left) {
            obs.scored = true;
            const passPts = 12 * comboRef.current;
            scoreRef.current += passPts;

            // Near-miss bonus if player cleared tightly overhead or ducked right underneath!
            const verticalGap = Math.min(Math.abs(oTop - dino.bottom), Math.abs(dino.top - oBottom));
            if (verticalGap < 28 && !obs.nearMissed) {
              obs.nearMissed = true;
              comboRef.current = Math.min(5, comboRef.current + 1);
              maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
              comboTimerRef.current = 3.8;
              const nmBonus = 20 * comboRef.current;
              scoreRef.current += nmBonus;
              spawnFloat(
                DINO_X + 46,
                dino.top - 12,
                comboRef.current > 1 ? `CLOSE! x${comboRef.current}` : `CLOSE! +${nmBonus}`,
                "#34D399",
                1.08,
              );
              spawnBurst(dino.left + 20, dino.bottom, 8, "#34D399", 40, 140, 2, 3.8, 120);
              sfx.nearMiss();
            }
          }
        }

        if (crashed) {
          gameOverRef.current = true;
          hitstopRef.current = 0.065;
          shakeRef.current = 11;
          spawnBurst(dino.left + 22, (dino.top + dino.bottom) / 2, 22, "#F97316", 70, 260, 2.5, 6, 480);
          spawnBurst(dino.left + 22, (dino.top + dino.bottom) / 2, 12, "#2DD4BF", 50, 200, 2.5, 5, 520);
          sfx.hit();

          const finalScore = Math.floor(scoreRef.current);
          if (finalScore > bestScoreRef.current) {
            bestScoreRef.current = finalScore;
            saveBestScore(finalScore);
            setNewBest(true);
            beatBestRef.current = true;
          }
          setGameOver(true);
          syncHud();
        } else {
          // Smooth distance score
          scoreRef.current += delta * (18 + (runSpeed - BASE_SPEED) * 0.035);

          const rounded = Math.floor(scoreRef.current);
          const milestone = Math.floor(rounded / 100);
          if (milestone > milestoneRef.current && milestone > 0) {
            milestoneRef.current = milestone;
            spawnFloat(WORLD_WIDTH / 2, 56, `${milestone * 100}!`, "#FDE68A", 1.3);
            sfx.milestone();
          }

          if (!beatBestRef.current && bestScoreRef.current > 0 && rounded > bestScoreRef.current) {
            beatBestRef.current = true;
            spawnFloat(WORLD_WIDTH / 2, 82, "NEW BEST!", "#34D399", 1.15);
          }

          hudSyncTimerRef.current += delta;
          if (hudSyncTimerRef.current >= 0.09) {
            hudSyncTimerRef.current = 0;
            syncHud();
          }
        }
      }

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

  // Cleanup audio on final unmount only
  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  return (
    <div className="space-y-3">
      {/* Compact arcade HUD bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground font-medium">
            Analysis in progress · Canyon Dino Run
          </p>
          {combo > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold text-emerald-400 tabular-nums">
              {combo}x COMBO
            </span>
          )}
        </div>

        <div className="flex items-center gap-3.5 text-xs tabular-nums font-mono">
          <span className="inline-flex items-center gap-1 text-amber-400 font-semibold" title="Energy coins">
            <Zap className="h-3.5 w-3.5 fill-amber-400/40" />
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

      {/* Game viewport */}
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-lg border border-border bg-[#141926] shadow-sm select-none"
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

        {gameOver && (
          <div className="absolute inset-0 bg-[#0b0f18]/72 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="rounded-xl border border-slate-700/90 bg-[#131826]/95 px-6 py-4 text-center shadow-2xl space-y-3 min-w-[230px]">
              <div className="space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rose-400">
                  {newBest ? "New High Score!" : "Game Over"}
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
            <span
              className={`h-1.5 w-1.5 rounded-full ${airBoostReady ? "bg-amber-400" : "bg-muted-foreground/40"}`}
            />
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

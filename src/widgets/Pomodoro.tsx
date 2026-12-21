import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Square, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";

type Mode = "work" | "break";
const LENGTH_MS: Record<Mode, number> = { work: 25 * 60_000, break: 5 * 60_000 };
const LABEL: Record<Mode, string> = { work: "Work", break: "Break" };
const other = (m: Mode): Mode => (m === "work" ? "break" : "work");

/** Running: `endsAt` is the wall-clock deadline. Otherwise `remaining` is frozen. */
type Timer = { mode: Mode; endsAt: number | null; remaining: number };
const idle = (mode: Mode): Timer => ({ mode, endsAt: null, remaining: LENGTH_MS[mode] });

const mmss = (ms: number) => {
  const total = Math.ceil(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

type AudioCtor = typeof AudioContext;

/** Made on a click, so the browser allows sound later. Missing or refused audio is just silence. */
function makeAudio(): AudioContext | null {
  try {
    const Ctor: AudioCtor | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

function chime(ctx: AudioContext) {
  try {
    void ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.8);
  } catch {
    // no sound is fine
  }
}

export function Pomodoro() {
  const [timer, setTimer] = useState<Timer>(() => idle("work"));
  const [now, setNow] = useState(() => Date.now());
  const [chimeOn, setChimeOn] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  const running = timer.endsAt !== null;
  const left = timer.endsAt === null ? timer.remaining : Math.max(0, timer.endsAt - now);

  // The display always comes from the deadline, so a throttled background tab catches up on the next tick.
  useEffect(() => {
    if (!running) return;
    const refresh = () => setNow(Date.now());
    const id = setInterval(refresh, 250);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [running]);

  useEffect(() => {
    if (!running || left > 0) return;
    if (chimeOn && audio.current) chime(audio.current);
    setTimer(idle(other(timer.mode)));
  }, [running, left, chimeOn, timer.mode]);

  const start = () => {
    audio.current ??= makeAudio();
    const t = Date.now();
    setNow(t);
    setTimer({ mode: timer.mode, endsAt: t + timer.remaining, remaining: timer.remaining });
  };
  const pause = () => setTimer({ mode: timer.mode, endsAt: null, remaining: Math.max(0, (timer.endsAt ?? 0) - Date.now()) });

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{LABEL[timer.mode]}</p>
      <p role="timer" aria-label="Time left" className="text-4xl font-semibold tabular-nums">{mmss(left)}</p>
      <div className="flex flex-wrap justify-center gap-1">
        {running ? (
          <Button size="sm" className="h-10" aria-label="Pause" onClick={pause}><Pause /> Pause</Button>
        ) : (
          <Button size="sm" className="h-10" aria-label="Start" onClick={start}><Play /> Start</Button>
        )}
        <Button size="sm" variant="outline" className="h-10" aria-label="Stop" onClick={() => setTimer(idle(timer.mode))}>
          <Square /> Stop
        </Button>
        <Button size="sm" variant="outline" className="h-10" aria-label="Reset" onClick={() => setTimer(idle("work"))}>
          <RotateCcw /> Reset
        </Button>
        <Button size="sm" variant="ghost" className="h-10" aria-label={`Switch to ${other(timer.mode)}`} onClick={() => setTimer(idle(other(timer.mode)))}>
          Switch to {other(timer.mode)}
        </Button>
        <Button
          size="icon" variant="ghost" className="h-10 w-10" aria-pressed={chimeOn}
          aria-label={chimeOn ? "Chime on" : "Chime off"} onClick={() => setChimeOn((v) => !v)}
        >
          {chimeOn ? <Volume2 /> : <VolumeX />}
        </Button>
      </div>
    </div>
  );
}

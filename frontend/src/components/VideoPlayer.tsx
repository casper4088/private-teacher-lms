"use client";

import Hls, { type Level } from "hls.js";
import { Maximize, Minimize, Pause, Play, RotateCcw, Settings, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, API_URL, tokens } from "@/lib/api";
import type { HeartbeatOut } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

interface Props {
  lessonId: number;
  src: string;
  startAt: number;
  completed: boolean;
  heartbeatSec: number;
  onProgress: (p: HeartbeatOut) => void;
}

/**
 * HLS player with an anti-skip heartbeat.
 * Every `heartbeatSec` seconds it reports the continuous range actually played since the last report.
 * Seeking forward beyond the furthest point reached is blocked until the lesson is completed;
 * the server independently caps what each heartbeat may credit, so the client is not trusted.
 */
export function VideoPlayer({ lessonId, src, startAt, completed, heartbeatSec, onProgress }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const segStart = useRef<number | null>(null);
  const lastTime = useRef(0);
  const furthest = useRef(startAt);
  const initialStart = useRef(startAt); // resume point is read once; later progress updates must not reload the stream
  const done = useRef(completed);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(startAt);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [reached, setReached] = useState(startAt);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [levels, setLevels] = useState<Level[]>([]);
  const [level, setLevel] = useState(-1);
  const [menu, setMenu] = useState(false);
  const [fs, setFs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    done.current = completed;
  }, [completed]);

  // ---- source setup
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const startAt = initialStart.current;
    const seekToStart = () => {
      if (startAt > 0 && startAt < (v.duration || Infinity) - 3) v.currentTime = startAt;
      lastTime.current = v.currentTime;
    };
    if (Hls.isSupported()) {
      const h = new Hls({ capLevelToPlayerSize: true, startLevel: -1 });
      hls.current = h;
      h.loadSource(src);
      h.attachMedia(v);
      h.on(Hls.Events.MANIFEST_PARSED, (_, d) => {
        setLevels(d.levels);
        seekToStart();
      });
      h.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR) h.startLoad();
        else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) h.recoverMediaError();
        else setError("Videoni yuklab bo‘lmadi. Sahifani yangilang.");
      });
      return () => h.destroy();
    }
    if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = src; // Safari / iOS native HLS
      v.addEventListener("loadedmetadata", seekToStart, { once: true });
      return;
    }
    setError("Brauzeringiz HLS videoni qo‘llab-quvvatlamaydi.");
  }, [src]);

  // ---- heartbeat
  const flush = useCallback(
    async (keepalive = false) => {
      const v = video.current;
      if (!v || segStart.current === null) return;
      const start = segStart.current;
      const end = v.currentTime;
      segStart.current = v.paused ? null : end;
      if (end - start < 0.5) return;
      const body = { start_sec: start, end_sec: end, position_sec: end, playback_rate: v.playbackRate };
      if (keepalive) {
        // page is closing: fire-and-forget
        fetch(`${API_URL}/lessons/${lessonId}/heartbeat`, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.access}` },
          body: JSON.stringify(body),
        }).catch(() => {});
        return;
      }
      try {
        const res = await api<HeartbeatOut>(`/lessons/${lessonId}/heartbeat`, { method: "POST", body });
        onProgress(res);
        if (res.just_completed) {
          done.current = true;
          toast.success("Dars yakunlandi! Keyingi dars ochildi.");
        }
      } catch {
        /* transient network error: the next beat carries on */
      }
    },
    [lessonId, onProgress],
  );

  useEffect(() => {
    const id = setInterval(() => {
      if (video.current && !video.current.paused) flush();
    }, heartbeatSec * 1000);
    const onHide = () => document.visibilityState === "hidden" && flush(true);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush, heartbeatSec]);

  useEffect(() => () => void flush(true), [flush]);

  // ---- media events
  const onTimeUpdate = () => {
    const v = video.current!;
    const t = v.currentTime;
    const delta = t - lastTime.current;
    // continuous playback advances by ~0.25s * rate per event; larger jumps are seeks
    if (delta > 0 && delta < 2 * v.playbackRate + 1) {
      furthest.current = Math.max(furthest.current, t);
      setReached(furthest.current);
    }
    lastTime.current = t;
    setTime(t);
    if (v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
  };

  const onSeeking = () => {
    const v = video.current!;
    if (!done.current && v.currentTime > furthest.current + 2) {
      v.currentTime = furthest.current;
      toast.info("Videoni oldinga o‘tkazib bo‘lmaydi: dars to‘liq ko‘rilganda ochiladi.", { id: "noskip" });
    }
  };

  const onSeeked = () => {
    const v = video.current!;
    // close the range played before the jump, then start a new one at the new position
    if (segStart.current !== null) {
      const end = lastTime.current;
      if (end > segStart.current) {
        const s = segStart.current;
        segStart.current = null;
        api<HeartbeatOut>(`/lessons/${lessonId}/heartbeat`, {
          method: "POST",
          body: { start_sec: s, end_sec: end, position_sec: v.currentTime, playback_rate: v.playbackRate },
        }).then(onProgress).catch(() => {});
      }
    }
    lastTime.current = v.currentTime;
    segStart.current = v.paused ? null : v.currentTime;
  };

  const toggle = () => {
    const v = video.current!;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const seek = (t: number) => {
    video.current!.currentTime = t;
  };

  const changeRate = (r: number) => {
    video.current!.playbackRate = r;
    setRate(r);
  };

  const changeLevel = (l: number) => {
    if (hls.current) hls.current.currentLevel = l;
    setLevel(l);
    setMenu(false);
  };

  const toggleFs = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (wrap.current?.requestFullscreen) await wrap.current.requestFullscreen();
    else (video.current as unknown as { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
  };

  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowLeft") seek(Math.max(0, time - 10));
    else if (e.key === "ArrowRight") seek(time + 10);
    else if (e.key === "f") toggleFs();
  };

  const pct = (x: number) => (duration ? (x / duration) * 100 : 0);
  const heights = [...new Set(levels.map((l) => l.height))].sort((a, b) => b - a);

  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKey}
      className={cn("group relative overflow-hidden bg-ink text-white focus:outline-none", fs ? "h-full" : "aspect-video rounded-xl")}
      aria-label="Video pleyer"
    >
      <video
        ref={video}
        playsInline
        className="h-full w-full bg-black"
        onClick={toggle}
        onPlay={() => {
          setPlaying(true);
          segStart.current = video.current!.currentTime;
        }}
        onPause={() => {
          setPlaying(false);
          flush();
        }}
        onEnded={() => {
          setPlaying(false);
          flush();
        }}
        onTimeUpdate={onTimeUpdate}
        onSeeking={onSeeking}
        onSeeked={onSeeked}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
      />

      {error && <div className="absolute inset-0 flex items-center justify-center bg-ink/90 p-6 text-center">{error}</div>}

      {!playing && !error && (
        <button onClick={toggle} className="absolute inset-0 flex items-center justify-center" aria-label="Ijro etish">
          <span className="flex size-16 items-center justify-center rounded-full bg-marker text-ink shadow-lg">
            <Play className="ml-1 size-7" fill="currentColor" />
          </span>
        </button>
      )}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-10 transition-opacity",
          playing ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" : "opacity-100",
        )}
      >
        {/* seek bar: buffered, furthest-reached (allowed zone) and current position */}
        <div className="relative h-4 cursor-pointer" onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek(((e.clientX - r.left) / r.width) * duration);
        }}>
          <div className="absolute top-1/2 h-1 w-full -translate-y-1/2 rounded bg-white/20" />
          <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-white/30" style={{ width: `${pct(buffered)}%` }} />
          {!completed && <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-white/45" style={{ width: `${pct(reached)}%` }} />}
          <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-marker" style={{ width: `${pct(time)}%` }} />
          <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-marker" style={{ left: `${pct(time)}%` }} />
        </div>

        <div className="mt-1 flex items-center gap-1 text-sm">
          <CtlButton onClick={toggle} label={playing ? "Pauza" : "Ijro"}>{playing ? <Pause /> : <Play />}</CtlButton>
          <CtlButton onClick={() => seek(Math.max(0, time - 10))} label="10 soniya orqaga"><RotateCcw /></CtlButton>
          <CtlButton onClick={() => { video.current!.muted = !muted; }} label={muted ? "Ovozni yoqish" : "Ovozsiz"}>
            {muted ? <VolumeX /> : <Volume2 />}
          </CtlButton>
          <span className="ml-1 tabular-nums text-white/85">{formatDuration(time)} / {formatDuration(duration)}</span>
          <div className="relative ml-auto">
            <CtlButton onClick={() => setMenu(!menu)} label="Sozlamalar"><Settings /></CtlButton>
            {menu && (
              <div className="absolute bottom-10 right-0 w-52 rounded-lg bg-ink/95 p-2 text-sm shadow-xl">
                <p className="px-2 pb-1 text-xs text-white/60">Tezlik</p>
                <div className="grid grid-cols-3 gap-1">
                  {SPEEDS.map((s) => (
                    <button key={s} onClick={() => changeRate(s)} className={cn("rounded px-2 py-1 hover:bg-white/10", rate === s && "bg-marker text-ink")}>
                      {s}x
                    </button>
                  ))}
                </div>
                {heights.length > 0 && (
                  <>
                    <p className="mt-2 px-2 pb-1 text-xs text-white/60">Sifat</p>
                    <div className="flex flex-col">
                      <button onClick={() => changeLevel(-1)} className={cn("rounded px-2 py-1 text-left hover:bg-white/10", level === -1 && "text-marker")}>Avto</button>
                      {heights.map((h) => {
                        const idx = levels.findIndex((l) => l.height === h);
                        return (
                          <button key={h} onClick={() => changeLevel(idx)} className={cn("rounded px-2 py-1 text-left hover:bg-white/10", level === idx && "text-marker")}>
                            {h}p
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          <CtlButton onClick={toggleFs} label="To‘liq ekran">{fs ? <Minimize /> : <Maximize />}</CtlButton>
        </div>
      </div>
    </div>
  );
}

function CtlButton({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="flex size-9 items-center justify-center rounded-md hover:bg-white/10 [&_svg]:size-5">
      {children}
    </button>
  );
}

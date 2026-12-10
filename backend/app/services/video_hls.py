"""MP4 -> adaptive HLS (360p/720p/1080p) with FFmpeg, uploaded to object storage."""

from __future__ import annotations

import json
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.core.config import settings

# height -> (video bitrate, max rate, buffer, audio bitrate)
LADDER = {
    360: ("800k", "856k", "1200k", "96k"),
    480: ("1400k", "1498k", "2100k", "128k"),
    720: ("2800k", "2996k", "4200k", "128k"),
    1080: ("5000k", "5350k", "7500k", "192k"),
}
BANDWIDTH = {360: 900_000, 480: 1_600_000, 720: 3_000_000, 1080: 5_500_000}


@dataclass
class ProbeInfo:
    duration_sec: float
    width: int
    height: int
    has_audio: bool


def probe(path: str | Path) -> ProbeInfo:
    out = subprocess.run(
        [settings.ffprobe_bin, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout
    data = json.loads(out)
    video = next((s for s in data["streams"] if s.get("codec_type") == "video"), None)
    if video is None:
        raise ValueError("Faylda video oqimi topilmadi")
    has_audio = any(s.get("codec_type") == "audio" for s in data["streams"])
    duration = float(data.get("format", {}).get("duration") or video.get("duration") or 0)
    return ProbeInfo(duration, int(video["width"]), int(video["height"]), has_audio)


def pick_renditions(source_height: int) -> list[int]:
    wanted = [h for h in settings.rendition_heights if h in LADDER]
    chosen = [h for h in wanted if h <= source_height]
    return chosen or [min(wanted)]


def transcode_to_hls(source: str | Path, out_dir: str | Path) -> tuple[ProbeInfo, list[int]]:
    """Writes out_dir/master.m3u8 and out_dir/{h}p/index.m3u8 + segments."""
    info = probe(source)
    out_dir = Path(out_dir)
    heights = pick_renditions(info.height)
    for h in heights:
        vb, maxrate, buf, ab = LADDER[h]
        rdir = out_dir / f"{h}p"
        rdir.mkdir(parents=True, exist_ok=True)
        cmd = [
            settings.ffmpeg_bin, "-y", "-v", "error", "-i", str(source),
            "-vf", f"scale=-2:{h}",
            "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-crf", "21",
            "-b:v", vb, "-maxrate", maxrate, "-bufsize", buf,
            "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
        ]
        if info.has_audio:
            cmd += ["-c:a", "aac", "-b:a", ab, "-ac", "2"]
        else:
            cmd += ["-an"]
        cmd += [
            "-hls_time", "6", "-hls_playlist_type", "vod",
            "-hls_segment_filename", str(rdir / "seg_%04d.ts"), str(rdir / "index.m3u8"),
        ]
        subprocess.run(cmd, check=True, capture_output=True)

    lines = ["#EXTM3U", "#EXT-X-VERSION:3"]
    for h in heights:
        width = int(round(info.width * h / info.height / 2) * 2)
        lines.append(f"#EXT-X-STREAM-INF:BANDWIDTH={BANDWIDTH[h]},RESOLUTION={width}x{h},NAME=\"{h}p\"")
        lines.append(f"{h}p/index.m3u8")
    (out_dir / "master.m3u8").write_text("\n".join(lines) + "\n")
    return info, heights


def process_lesson_video(source_key: str, lesson_id: int) -> tuple[str, int]:
    """Download source, transcode, upload HLS tree. Returns (master key, duration)."""
    from app.services.storage import get_storage

    storage = get_storage()
    prefix = f"hls/lesson-{lesson_id}"
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "source"
        storage.download(source_key, src)
        out = Path(tmp) / "hls"
        info, _ = transcode_to_hls(src, out)
        storage.delete_prefix(prefix + "/")
        for f in sorted(out.rglob("*")):
            if f.is_file():
                ctype = "application/vnd.apple.mpegurl" if f.suffix == ".m3u8" else "video/mp2t"
                storage.put_file(f"{prefix}/{f.relative_to(out).as_posix()}", f, ctype)
    return f"{prefix}/master.m3u8", int(round(info.duration_sec))

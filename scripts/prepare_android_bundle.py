"""Transcode inbox MP3s into 160 kbps VBR 48 kHz Opus (.ogg) + extract resized covers and app state for Android APK bundling."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import colorsys
import glob
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
INBOX_DIR = ROOT / "public" / "inbox"
MANIFEST_PATH = INBOX_DIR / "manifest.json"
APP_STATE_PATH = ROOT / "scripts" / "app_state.json"
OUT_DIR = ROOT / "android_bundle"
AUDIO_DIR = OUT_DIR / "audio"
COVERS_DIR = OUT_DIR / "covers"

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def find_ffmpeg() -> str:
    env_bin = shutil.which("ffmpeg")
    if env_bin:
        return env_bin
    for pat in [
        os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\*ffmpeg*\**\ffmpeg.exe"),
        os.path.expandvars(r"%USERPROFILE%\scoop\shims\ffmpeg.exe"),
        r"C:\ffmpeg\bin\ffmpeg.exe",
    ]:
        hits = glob.glob(pat, recursive=True)
        if hits:
            return hits[0]
    raise FileNotFoundError("ffmpeg executable not found")


FFMPEG = find_ffmpeg()


def compute_dominant_rgb(image_path: Path) -> list[int]:
    try:
        with Image.open(image_path) as im:
            im = im.convert("RGB").resize((24, 24), Image.Resampling.BILINEAR)
            best_score = -1.0
            best_rgb = [212, 212, 216]
            for r, g, b in im.getdata():
                h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
                if v < 0.14 or v > 0.96:
                    continue
                score = s * 1.5 + (0.6 if 0.25 < v < 0.85 else 0.0)
                if score > best_score:
                    best_score = score
                    sr, sg, sb = colorsys.hsv_to_rgb(h, min(1.0, max(s, 0.52)), max(v, 0.72))
                    best_rgb = [int(round(sr * 255)), int(round(sg * 255)), int(round(sb * 255))]
            return best_rgb
    except Exception:
        return [212, 212, 216]


def process_entry(entry: dict) -> dict:
    vid = entry["id"]
    src_mp3 = INBOX_DIR / entry["file"]
    if not src_mp3.exists():
        raise FileNotFoundError(f"Missing MP3: {src_mp3}")

    out_ogg = AUDIO_DIR / f"{vid}.ogg"
    if not out_ogg.exists() or out_ogg.stat().st_size == 0:
        tmp_ogg = AUDIO_DIR / f"{vid}.tmp.ogg"
        cmd = [
            FFMPEG, "-y", "-v", "error",
            "-i", str(src_mp3),
            "-vn",
            "-c:a", "libopus",
            "-b:a", "160k",
            "-vbr", "on",
            "-compression_level", "10",
            "-application", "audio",
            "-ac", "2",
            "-ar", "48000",
            str(tmp_ogg),
        ]
        subprocess.run(cmd, check=True, creationflags=NO_WINDOW)
        shutil.move(str(tmp_ogg), str(out_ogg))

    cover_rel = None
    out_cover = COVERS_DIR / f"{vid}.jpg"
    if not out_cover.exists() or out_cover.stat().st_size == 0:
        tmp_cover = COVERS_DIR / f"{vid}.raw.jpg"
        cmd_cover = [
            FFMPEG, "-y", "-v", "error",
            "-i", str(src_mp3),
            "-an", "-vcodec", "mjpeg",
            "-frames:v", "1",
            str(tmp_cover),
        ]
        res = subprocess.run(cmd_cover, creationflags=NO_WINDOW)
        if res.returncode == 0 and tmp_cover.exists() and tmp_cover.stat().st_size > 0:
            try:
                with Image.open(tmp_cover) as im:
                    im = im.convert("RGB")
                    im.thumbnail((360, 360), Image.Resampling.LANCZOS)
                    im.save(out_cover, format="JPEG", quality=80, optimize=True)
            finally:
                tmp_cover.unlink(missing_ok=True)
        elif tmp_cover.exists():
            tmp_cover.unlink(missing_ok=True)

    accent = [212, 212, 216]
    if out_cover.exists() and out_cover.stat().st_size > 0:
        cover_rel = f"{vid}.jpg"
        accent = compute_dominant_rgb(out_cover)

    return {
        "id": vid,
        "file": f"{vid}.ogg",
        "format": "OPUS",
        "bitrate": "160 kbps",
        "cover": cover_rel,
        "duration": entry.get("duration") or 0,
        "title": entry.get("title") or vid,
        "artist": entry.get("artist") or "Unknown Artist",
        "album": entry.get("album") or "Local Collection",
        "lyrics": entry.get("lyrics") or "",
        "accentColor": accent,
        "source": entry.get("source") or "",
    }


def main() -> None:
    if not MANIFEST_PATH.exists():
        print("Manifest not found:", MANIFEST_PATH, file=sys.stderr)
        sys.exit(1)

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    COVERS_DIR.mkdir(parents=True, exist_ok=True)

    with MANIFEST_PATH.open("r", encoding="utf-8") as f:
        entries = json.load(f)

    results_by_id: dict[str, dict] = {}
    done = 0
    total = len(entries)
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(process_entry, e): e["id"] for e in entries}
        for fut in as_completed(futures):
            vid = futures[fut]
            results_by_id[vid] = fut.result()
            done += 1
            if done % 20 == 0 or done == total:
                print(f"Processed {done}/{total} tracks...")

    expected_files = {f"{e['id']}.ogg" for e in entries}
    for stale in AUDIO_DIR.iterdir():
        if stale.is_file() and stale.name not in expected_files:
            stale.unlink(missing_ok=True)

    ordered_manifest = [results_by_id[e["id"]] for e in entries]
    with (OUT_DIR / "manifest.json").open("w", encoding="utf-8") as f:
        json.dump(ordered_manifest, f, ensure_ascii=False)

    state_payload: dict = {"playlists": [], "likedKeys": []}
    if APP_STATE_PATH.exists():
        with APP_STATE_PATH.open("r", encoding="utf-8") as f:
            raw_state = json.load(f)
        state_payload = {
            "playlists": raw_state.get("playlists", []),
            "likedKeys": raw_state.get("likedKeys", []),
            "eqGains": raw_state.get("eqGains", [0, 0, 0, 0, 0]),
            "eqPreamp": raw_state.get("eqPreamp", 1),
            "eqEnabled": raw_state.get("eqEnabled", True),
            "audioFx": raw_state.get("audioFx", {}),
        }
    with (OUT_DIR / "state.json").open("w", encoding="utf-8") as f:
        json.dump(state_payload, f, ensure_ascii=False)

    audio_bytes = sum(p.stat().st_size for p in AUDIO_DIR.glob("*.ogg"))
    cover_bytes = sum(p.stat().st_size for p in COVERS_DIR.glob("*.jpg"))
    print(
        f"Bundle ready: {len(ordered_manifest)} tracks, "
        f"{audio_bytes / (1024 * 1024):.1f} MB audio + "
        f"{cover_bytes / (1024 * 1024):.1f} MB covers, "
        f"{len(state_payload.get('playlists', []))} playlists."
    )


if __name__ == "__main__":
    main()

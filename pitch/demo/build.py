"""Builds the combined pitch + live demo video.
usage: python build.py [panels|voice|segments|final|all]   (default all)
Intermediates go to OUT (scratch); the result goes to ~/Downloads/Coinvac-pitch-and-demo.mp4."""
import json, sys, subprocess, pathlib, asyncio, urllib.parse, os

HERE = pathlib.Path(__file__).parent
SRC = pathlib.Path(os.environ.get("DEMO_SRC", HERE.parent.parent / "demo_1080p.mp4"))
PITCH = pathlib.Path.home() / "Downloads" / "Coinvac-pitch.mp4"
OUT = pathlib.Path(os.environ.get("DEMO_OUT", HERE / "build"))
FINAL = pathlib.Path.home() / "Downloads" / "Coinvac-pitch-and-demo.mp4"
OUT.mkdir(parents=True, exist_ok=True)
CFG = json.loads((HERE / "segments.json").read_text(encoding="utf-8"))
SEGS = CFG["segments"]
CUT = os.environ.get("CUT")          # e.g. CUT=3min: a subset of steps, the pitch trimmed to its opening
PITCH_LEN = None
PITCH_RANGES = None
INTRO = True
if CUT:
    c = CFG["cuts"][CUT]
    SEGS = [s for s in SEGS if s["title"] in c["steps"]]
    PITCH_LEN = c.get("pitch_seconds")
    PITCH_RANGES = c.get("pitch_ranges")
    INTRO = c.get("intro", True)
    FINAL = FINAL.with_name(c["file"])
    OUT = OUT / CUT
    OUT.mkdir(parents=True, exist_ok=True)
N = len(SEGS)
FPS = 30
# phone window on the 1920x1080 frame (source is 1080x2398)
PX, PY, PW, PH = 1290, 35, 455, 1010
LEAD, TAIL = 0.45, 0.75          # silence before / after each narration line
ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", str(FPS),
       "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        print(" ".join(map(str, cmd))[:2000]); print(r.stderr[-3000:]); sys.exit(1)
    return r.stdout


def dur(p):
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)]).strip())


def panels():
    from playwright.sync_api import sync_playwright
    page_url = (HERE / "panel.html").as_uri()
    geo = dict(x=PX, y=PY, w=PW, h=PH)
    jobs = [("base.png", dict(mode="base"), True)]
    for i, s in enumerate(SEGS):
        jobs.append((f"text{i:02d}.png", dict(mode="text", i=i, n=N, title=s["title"], say=s["say"]), True))
    for k in ("intro", "outro"):
        c = CFG[k]
        jobs.append((f"{k}.png", dict(mode="card", eyebrow=c["eyebrow"], title=c["title"], sub=c["sub"]), False))
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        for name, q, transparent in jobs:
            pg.goto(page_url + "?" + urllib.parse.quote(json.dumps({**geo, **q})))
            pg.evaluate("document.fonts.ready"); pg.wait_for_timeout(250)
            pg.screenshot(path=str(OUT / name), omit_background=transparent)
        b.close()
    print("panels", len(jobs))


def voice():
    lines = {f"v{i:02d}": s["say"] for i, s in enumerate(SEGS)}
    lines["vintro"] = CFG["intro"]["say"]; lines["voutro"] = CFG["outro"]["say"]
    for k, text in lines.items():
        run([sys.executable, "-m", "edge_tts", "--voice", "en-US-AndrewNeural", "--rate", "+6%",
             "--text", text, "--write-media", str(OUT / f"{k}.mp3")])
    print("voice", len(lines))


def segment(i, s):
    say = dur(OUT / f"v{i:02d}.mp3")
    # video pieces: one trimmed input each, speed change, optional hold, blur boxes in source time
    inputs, chains, labels, vlen = [], [], [], 0.0
    for j, pc in enumerate(s["pieces"]):
        a, b_, sp = pc[0], pc[1], pc[2]
        hold = pc[3] if len(pc) > 3 else 0
        inputs += ["-ss", f"{a:.3f}", "-t", f"{b_ - a:.3f}", "-i", str(SRC)]
        f = f"[{j}:v]setpts=PTS-STARTPTS"
        for (t0, t1, bx, by, bw, bh) in s.get("blur", []):
            if t1 > a and t0 < b_:
                f += (f",split[m{j}][c{j}];[c{j}]crop={bw}:{bh}:{bx}:{by},boxblur=22:3[k{j}];"
                      f"[m{j}][k{j}]overlay={bx}:{by}:enable='between(t,{max(0, t0 - a):.3f},{t1 - a:.3f})'")
        if sp != 1:
            f += f",setpts=PTS/{sp}"
        f += f",fps={FPS}"
        if hold:
            f += f",tpad=stop_mode=clone:stop_duration={hold}"
        f += f",scale={PW}:{PH}:flags=lanczos,setsar=1[p{j}]"
        chains.append(f); labels.append(f"[p{j}]")
        vlen += (b_ - a) / sp + hold
    total = max(vlen, LEAD + say + TAIL)
    k = len(s["pieces"])
    fc = ";".join(chains)
    fc += f";{''.join(labels)}concat=n={k}:v=1:a=0,tpad=stop_mode=clone:stop_duration={total - vlen + 0.2:.3f},trim=0:{total:.3f}[ph]"
    fc += (f";color=c=0xF7F6F2:s=1920x1080:r={FPS}:d={total:.3f}[bg];[bg][ph]overlay={PX}:{PY}[v1]"
           f";[{k}:v]format=rgba[base];[v1][base]overlay=0:0[v2]"
           f";[{k + 1}:v]format=rgba,fade=t=in:st=0:d=0.45:alpha=1[tx];[v2][tx]overlay=0:0:shortest=1,format=yuv420p[v]"
           f";[{k + 2}:a]adelay={int(LEAD * 1000)}:all=1,apad,atrim=0:{total:.3f}[a]")
    inputs += ["-loop", "1", "-t", f"{total:.3f}", "-i", str(OUT / "base.png"),
               "-loop", "1", "-t", f"{total:.3f}", "-i", str(OUT / f"text{i:02d}.png"),
               "-i", str(OUT / f"v{i:02d}.mp3")]
    out = OUT / f"seg{i:02d}.mp4"
    run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", fc, "-map", "[v]", "-map", "[a]", *ENC, "-t", f"{total:.3f}", str(out)])
    print(f"seg{i:02d} {s['title']:<28} video {vlen:5.1f}s  voice {say:4.1f}s  -> {total:5.1f}s", flush=True)


def card(name):
    say = dur(OUT / f"v{name}.mp3")
    total = LEAD + say + TAIL + 0.3
    out = OUT / f"{name}.mp4"
    fade = f"fade=t=in:st=0:d=0.5:color=0xF7F6F2" + (f",fade=t=out:st={total - 0.8:.3f}:d=0.8" if name == "outro" else "")
    run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-t", f"{total:.3f}", "-i", str(OUT / f"{name}.png"), "-i", str(OUT / f"v{name}.mp3"),
         "-filter_complex", f"[0:v]fps={FPS},format=yuv420p,{fade}[v];[1:a]adelay={int(LEAD * 1000)}:all=1,apad,atrim=0:{total:.3f}[a]",
         "-map", "[v]", "-map", "[a]", *ENC, "-t", f"{total:.3f}", str(out)])
    print(f"{name} -> {total:.1f}s")


def segments():
    card("intro"); card("outro")
    only = os.environ.get("ONLY")
    for i, s in enumerate(SEGS):
        if only is None or str(i) in only.split(","):
            segment(i, s)


def final():
    pitch = PITCH
    if PITCH_RANGES:   # keep whole pitch scenes only, so every line and animation stays intact
        pitch = OUT / "pitch_cut.mp4"
        fc, k = "", len(PITCH_RANGES)
        for j, (a, b) in enumerate(PITCH_RANGES):
            fc += (f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS[v{j}];"
                   f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st={b - a - 0.05:.3f}:d=0.05[a{j}];")
        fc += "".join(f"[v{j}][a{j}]" for j in range(k)) + f"concat=n={k}:v=1:a=1[v][a]"
        run(["ffmpeg", "-y", "-v", "error", "-i", str(PITCH), "-filter_complex", fc, "-map", "[v]", "-map", "[a]", *ENC, str(pitch)])
    parts = [pitch, *([OUT / "intro.mp4"] if INTRO else []), *[OUT / f"seg{i:02d}.mp4" for i in range(N)], OUT / "outro.mp4"]
    ins, fc = [], ""
    for j, p in enumerate(parts):
        if j == 0 and PITCH_LEN:
            ins += ["-t", f"{PITCH_LEN:.3f}"]
        ins += ["-i", str(p)]
        fc += (f"[{j}:v]scale=1920:1080,fps={FPS},format=yuv420p,setsar=1[v{j}];"
               f"[{j}:a]aresample=48000,aformat=channel_layouts=stereo{',volume=4dB' if j else ''}[a{j}];")
    fc += "".join(f"[v{j}][a{j}]" for j in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=1[v][a]"
    run(["ffmpeg", "-y", "-v", "error", *ins, "-filter_complex", fc, "-map", "[v]", "-map", "[a]",
         "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(FINAL)])
    print("final", FINAL, f"{dur(FINAL):.2f}s")


if __name__ == "__main__":
    step = sys.argv[1] if len(sys.argv) > 1 else "all"
    for name, fn in (("panels", panels), ("voice", voice), ("segments", segments), ("final", final)):
        if step in (name, "all"):
            fn()

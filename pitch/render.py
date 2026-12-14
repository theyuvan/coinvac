"""Renders pitch.html to frames with Edge (Playwright) and muxes with voice.wav.
usage: python render.py preview  |  python render.py full"""
import json, sys, subprocess, pathlib, shutil
from playwright.sync_api import sync_playwright
HERE = pathlib.Path(__file__).parent
tl = json.loads((HERE / "timeline.json").read_text())
(HERE / "build.html").write_text((HERE / "pitch.html").read_text(encoding="utf-8").replace("__TIMELINE__", json.dumps(tl)), encoding="utf-8")
mode = sys.argv[1] if len(sys.argv) > 1 else "preview"
FPS = 30
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge")
    pg = b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
    pg.goto((HERE / "build.html").as_uri()); pg.evaluate("window.ready"); pg.wait_for_timeout(500)
    if mode == "preview":
        out = HERE / "preview"; out.mkdir(exist_ok=True)
        sc = tl["scenes"]
        times = [sc[i] + min(5.5, (sc[i+1]-sc[i]) - 0.6) for i in range(len(sc)-1)]
        for i, t in enumerate(times):
            pg.evaluate(f"seek({t})"); pg.screenshot(path=str(out / f"s{i:02d}.jpg"), type="jpeg", quality=80)
        print("preview", [round(t,1) for t in times])
    else:
        fr = HERE / "frames"; shutil.rmtree(fr, ignore_errors=True); fr.mkdir()
        n = int(tl["total"] * FPS)
        for f in range(n):
            pg.evaluate(f"seek({f / FPS})"); pg.screenshot(path=str(fr / f"f{f:05d}.jpg"), type="jpeg", quality=95)
            if f % 300 == 0: print("frame", f, "/", n, flush=True)
        b.close()
        subprocess.run(["ffmpeg","-y","-v","error","-framerate",str(FPS),"-i",str(fr/"f%05d.jpg"),"-i",str(HERE/"voice.wav"),
            "-c:v","libx264","-preset","slow","-crf","16","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-shortest","-movflags","+faststart",
            str(HERE/"Coinvac-pitch.mp4")], check=True)
        print("done")
    b.close() if mode == "preview" else None

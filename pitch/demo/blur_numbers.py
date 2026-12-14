"""Finds the phone numbers in the demo recording by template matching and blurs them on every frame.
usage: python blur_numbers.py <demo.mp4> <out.mp4> <templates-dir>
Templates are cut from two known frames on the first run (21.0 s relay tab, 218.0 s Ask tab)."""
import sys, subprocess, pathlib, cv2, numpy as np

src, out, tdir = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
tdir.mkdir(parents=True, exist_ok=True)


def frame_at(t):
    cap = cv2.VideoCapture(src); cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap.read(); cap.release(); return f


# (name, time, x0, y0, x1, y1) in source pixels
CUTS = [("big", 21.0, 410, 1736, 662, 1784),        # 9840765027 in the relay number field
        ("pub", 21.0, 244, 1868, 530, 1916),        # +919840765027 in "Published:"
        ("askA", 218.0, 234, 1252, 528, 1296),      # +919025110874 in the Ask "No internet?" box
        ("askB", 218.0, 234, 1310, 528, 1354)]      # +919840765027 in the Ask box
S = 0.5  # match at half size
temps = []
for name, t, x0, y0, x1, y1 in CUTS:
    f = frame_at(t)
    crop = f[y0:y1, x0:x1]
    cv2.imwrite(str(tdir / f"{name}.png"), crop)
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    temps.append((name, cv2.resize(g, None, fx=S, fy=S, interpolation=cv2.INTER_AREA), x1 - x0, y1 - y0))

cap = cv2.VideoCapture(src)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
fps = cap.get(cv2.CAP_PROP_FPS)
enc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", f"{fps}",
                        "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
TH = 0.72
n, hits, log = 0, 0, []
prev = []
while True:
    ok, f = cap.read()
    if not ok:
        break
    g = cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), None, fx=S, fy=S, interpolation=cv2.INTER_AREA)
    boxes = []
    for name, tg, tw, th in temps:
        r = cv2.matchTemplate(g, tg, cv2.TM_CCOEFF_NORMED)
        ys, xs = np.where(r >= TH)
        for y, x in zip(ys, xs):
            boxes.append((int(x / S), int(y / S), tw, th))
    # keep last frame's boxes too, so a frame that misses mid-scroll stays covered
    cur = boxes
    for (x, y, w, h) in boxes + prev:
        x0, y0 = max(0, x - 14), max(0, y - 10)
        x1, y1 = min(W, x + w + 14), min(H, y + h + 10)
        f[y0:y1, x0:x1] = cv2.GaussianBlur(f[y0:y1, x0:x1], (0, 0), 14)
    if boxes:
        hits += 1; log.append(round(n / fps, 2))
    prev = cur
    enc.stdin.write(f.tobytes())
    n += 1
    if n % 1500 == 0:
        print("frame", n, flush=True)
enc.stdin.close(); enc.wait()
# summarise hit times as ranges
rng, s0, last = [], None, None
for t in log:
    if s0 is None: s0 = last = t
    elif t - last > 0.1: rng.append((s0, last)); s0 = last = t
    else: last = t
if s0 is not None: rng.append((s0, last))
print("frames", n, "with numbers", hits, "ranges", rng)

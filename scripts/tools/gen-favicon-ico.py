"""用与 public/favicon-garden.svg 相同的几何重绘 favicon.ico（透明底）。

浏览器标签用的是 favicon-garden.svg；.ico 只服务「书签栏/快捷方式/PWA 旧壳」这些仍要位图的场合，
但旧 .ico 里是一张带圆角绿底的方块图 —— 留在仓库里就会在某些界面上露出旧标识，所以一并重绘。
几何直接照着 SVG 的三段路径采样，保证两个文件看起来是同一个标。
"""
from PIL import Image, ImageDraw
import os

GREEN = (31, 157, 99, 255)
AMBER = (233, 185, 73, 255)


def cubic(p0, p1, p2, p3, steps=48):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def leaf(a, b, c, d, e, f, g):
    """两段三次贝塞尔围成的叶片：起点 (32,·) → 外沿 → 尖端 → 回起点。"""
    pts = cubic((32, a), b, c, d) + cubic(d, e, f, g)
    return pts


def draw(size):
    scale = 8  # 先按 512 画再缩，边缘更干净
    S = size * scale
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = S / 64.0

    def sc(pts):
        return [(x * k, y * k) for x, y in pts]

    # 茎
    d.rounded_rectangle(
        [28.75 * k, 35 * k, 35.25 * k, 55 * k],
        radius=3.25 * k,
        fill=GREEN,
    )
    # 左叶：M32 40 C22.6 40 14.5 31.9 14.5 22.5 C23.9 22.5 32 30.6 32 40 Z
    left = sc(
        [(32, 40)]
        + cubic((32, 40), (22.6, 40), (14.5, 31.9), (14.5, 22.5))
        + cubic((14.5, 22.5), (23.9, 22.5), (32, 30.6), (32, 40))
    )
    d.polygon(left, fill=GREEN)
    # 右叶：M32 34.5 C41.4 34.5 49.5 26.4 49.5 17 C40.1 17 32 25.1 32 34.5 Z
    right = sc(
        [(32, 34.5)]
        + cubic((32, 34.5), (41.4, 34.5), (49.5, 26.4), (49.5, 17))
        + cubic((49.5, 17), (40.1, 17), (32, 25.1), (32, 34.5))
    )
    d.polygon(right, fill=GREEN)
    # 光点
    r = 4.4 * k
    cx, cy = 46.5 * k, 8.5 * k
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=AMBER)

    return img.resize((size, size), Image.LANCZOS)


out = os.path.join(os.path.dirname(__file__), "..", "..", "public", "favicon-garden.ico")
sizes = [16, 32, 48, 64]
imgs = [draw(s) for s in sizes]
imgs[-1].save(out, format="ICO", sizes=[(s, s) for s in sizes])
print("wrote", os.path.abspath(out), os.path.getsize(out), "bytes")

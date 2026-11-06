"""生成扩展图标：粉色渐变圆角底 + 白色「译」+ 高光 + 小星点。

设计思路：为浅色白粉主题做一枚有层次的 app icon，16px 工具栏尺寸下仍清晰。
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
os.makedirs(OUT, exist_ok=True)

SIZE = 512
RADIUS = 118

# ---------- 圆角底 + 渐变 ----------
base = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=RADIUS, fill=255)

grad = Image.new("RGBA", (SIZE, SIZE))
px = grad.load()
for y in range(SIZE):
    for x in range(SIZE):
        t = (x + y) / (2 * (SIZE - 1))
        pix = (
            int(249 + (190 - 249) * t),
            int(168 + (24 - 168) * t),
            int(212 + (93 - 212) * t),
            255,
        )
        px[x, y] = pix

# 外发光阴影
shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
sh_mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(sh_mask).rounded_rectangle([8, 14, SIZE - 9, SIZE - 5], radius=RADIUS, fill=255)
sh_mask = sh_mask.filter(ImageFilter.GaussianBlur(20))
shadow.putalpha(sh_mask)
shadow_tint = Image.new("RGBA", (SIZE, SIZE), (219, 39, 119, 70))
shadow.paste(shadow_tint, (0, 0), shadow)
base.alpha_composite(shadow)

# 渐变铺到底上
grad_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
grad_layer.paste(grad, (0, 0), mask)
base.alpha_composite(grad_layer)

# 顶部柔光
gloss = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(gloss).ellipse([-140, -300, SIZE + 140, 260], fill=80)
gloss = gloss.filter(ImageFilter.GaussianBlur(46))
gloss = Image.composite(gloss, Image.new("L", (SIZE, SIZE), 0), mask)
white = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 255))
base.paste(white, (0, 0), gloss)

# 内描边高光
inner = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(inner).rounded_rectangle(
    [3, 3, SIZE - 4, SIZE - 4], radius=RADIUS - 3, outline=(255, 255, 255, 52), width=6
)
base.alpha_composite(inner)

# ---------- 「译」字 ----------
font = None
for path in (r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\msyh.ttc"):
    if os.path.exists(path):
        try:
            font = ImageFont.truetype(path, 322)
            break
        except OSError:
            continue
if font is None:
    font = ImageFont.load_default()

text = "译"
probe = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
bbox = probe.textbbox((0, 0), text, font=font)
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
tx = (SIZE - tw) / 2 - bbox[0]
ty = (SIZE - th) / 2 - bbox[1]

# 字的柔和投影
txt_mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(txt_mask).text((tx, ty + 8), text, font=font, fill=255)
txt_shadow = txt_mask.filter(ImageFilter.GaussianBlur(10))
shadow_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
shadow_layer.putalpha(txt_shadow.point(lambda v: int(v * 0.28)))
base.alpha_composite(shadow_layer)

# 白色字
draw = ImageDraw.Draw(base)
draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

# 右上角小星点（大尺寸可见，小尺寸自然忽略）
draw.ellipse([402, 74, 424, 96], fill=(255, 255, 255, 235))
draw.ellipse([380, 52, 392, 64], fill=(255, 255, 255, 190))

# ---------- 输出 ----------
for size in (128, 48, 16):
    base.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, f"{size}.png"))

print("icons written to", OUT)

"""Вырезка портрета владельца из снимка листа с фото на документы.
Только кадрирование, баланс белого/тон и маска фона (без генерации, без «улучшения» лица).
Запуск: python3 -I scripts/resume/cutout_portrait.py <photo-source.png> <out-dir>
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
# Лучший из 4 портретов — верхний левый (ровный, без бликов, крупнее остальных на снимке).
BOX = (68, 440, 370, 782)          # кадр внутри отпечатка, нижний край отпечатка ≈ 792
SCALE = 3                          # Lanczos-масштаб (без нейросетей) — для гладкого края маски

im = Image.open(SRC).convert('RGB').crop(BOX)
im = im.resize((im.width * SCALE, im.height * SCALE), Image.LANCZOS)
a = np.asarray(im).astype(np.float64)
H, W, _ = a.shape
yy, xx = np.mgrid[0:H, 0:W]

# 1. Модель фона: плоскость по каналам по краевым полосам (верх, лево/право выше плеч).
band = 10 * SCALE
m = np.zeros((H, W), bool)
m[:band, :] = True
m[: int(H * 0.62), :band] = True
m[: int(H * 0.62), -band:] = True
A = np.stack([np.ones(m.sum()), xx[m], yy[m]], 1)
bg = np.zeros_like(a)
for c in range(3):
    coef, *_ = np.linalg.lstsq(A, a[..., c][m], rcond=None)
    bg[..., c] = coef[0] + coef[1] * xx + coef[2] * yy

# 2. Отличие от фона: яркость + цветность (фон тёплый светлый, рубашка серее и темнее).
d = np.sqrt(((a - bg) ** 2).sum(-1))
print('d border p99', np.percentile(d[m], 99))

# 3. Уверенный фон = близко к фону И связно с краем (кадр сверху/сбоку) — заливка дилатацией.
lo, hi = 22.0, 48.0
cand = d < lo
seed = np.zeros_like(cand)
seed[0, :] = cand[0, :]; seed[:, 0] = cand[:, 0]; seed[:, -1] = cand[:, -1]
seed &= cand
prev = -1
while True:
    s = seed.copy()
    s[1:, :] |= seed[:-1, :]; s[:-1, :] |= seed[1:, :]
    s[:, 1:] |= seed[:, :-1]; s[:, :-1] |= seed[:, 1:]
    s &= cand
    n = s.sum()
    seed = s
    if n == prev:
        break
    prev = n
fg_sure = ~seed
# Внутренние «дырки» (блики на лице, похожие на фон) остаются передним планом: fg = не связанный с краем фон.

# 4. Мягкий альфа-край только в полосе у границы: smoothstep по d, внутри — 1.
alpha = np.clip((d - lo) / (hi - lo), 0, 1)
alpha = alpha * alpha * (3 - 2 * alpha)
alpha = np.where(seed, 0.0, np.maximum(alpha, 0.0))
# Далеко от границы фон/объект — жёстко 1.
fgimg = Image.fromarray((fg_sure * 255).astype(np.uint8))
core = np.asarray(fgimg.filter(ImageFilter.MinFilter(4 * SCALE + 1))) > 0
alpha = np.where(core, 1.0, alpha)
# Сжатие края на ~1 пиксель исходника: на отпечатке вокруг силуэта светлый ореол бумаги.
er = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(2 * SCALE + 1))
alpha = np.asarray(er).astype(np.float64) / 255
alpha = np.where(core, 1.0, alpha)
# Сглаживание края маски (лёгкое).
al = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1 * SCALE))
alpha = np.asarray(al).astype(np.float64) / 255
alpha = np.where(core, 1.0, alpha)

# 5. Очистка цвета края от фона (decontamination): C = (I - (1-a)·B) / a.
aa = np.clip(alpha, 1e-3, 1)[..., None]
dec = np.clip((a - (1 - aa) * bg) / aa, 0, 255)
# Очищаем край наполовину: полная очистка на шумном отпечатке даёт тёмный контур.
col = np.where(alpha[..., None] > 0.05, a + 0.5 * (dec - a), a)
col = np.clip(col, 0, 255)

# 6. Баланс белого по бумаге (фон должен быть нейтральным), применён на 75 %, плюс мягкий уровень.
bgm = a[m].mean(0)
gain = bgm.mean() / bgm
gain = 1 + 0.75 * (gain - 1)
col = col * gain
lum_hi = np.percentile(col[alpha > 0.9], 99.5)
col = np.clip(col * (236.0 / lum_hi), 0, 255)
# Небольшая гамма к контрасту (тон, не ретушь).
col = 255 * (col / 255) ** 1.06

# 7. Низ и бока плеч обрезаны краем отпечатка — плавно растворяем их (низ 16 %, бока 16 % ниже линии плеч),
#    чтобы на небе портрет не выглядел вырезанным ножницами.
def ss(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)
fade = ss((H - 1 - yy) / (0.16 * H))
side = (np.minimum(xx, W - 1 - xx) - 0.02 * W) / (0.16 * W)
below = ss((yy - 0.60 * H) / (0.08 * H))
fade = fade * (1 - below * (1 - ss(side)))
alpha = alpha * fade

rgba = np.dstack([col, alpha * 255]).astype(np.uint8)
out = Image.fromarray(rgba, 'RGBA')
bbox = out.getbbox()
out = out.crop(bbox)
out.save(f'{OUT}/portrait.png', optimize=True)
prev = Image.new('RGB', out.size, (11, 30, 107))
prev.paste(out, (0, 0), out)
prev.save(f'{OUT}/portrait-preview.jpg', quality=90)
print('saved', out.size, 'gain', gain.round(3))

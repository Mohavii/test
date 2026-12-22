"""Turn "I love you" in many languages into Fourier series.

Each phrase is shaped with HarfBuzz, every glyph outline becomes a closed curve
z(t) = x(t) + i*y(t), and the FFT of that curve is low-passed and saved.
The web page never loads a font: it only sums the series back up.

  pip install numpy fonttools uharfbuzz ;  python tools/bake_letters.py > letters.js
"""
import json, sys
import numpy as np, uharfbuzz as hb
from fontTools.ttLib import TTFont, TTCollection
from fontTools.pens.recordingPen import DecomposingRecordingPen

T = "/usr/share/fonts/truetype/noto/"
F = {k: (T + v, 0) for k, v in dict(
    la="NotoSerif-BoldItalic.ttf", ar="NotoNaskhArabic-Bold.ttf", ur="NotoNastaliqUrdu-Bold.ttf",
    he="NotoSerifHebrew-Bold.ttf", hi="NotoSerifDevanagari-Bold.ttf", bn="NotoSerifBengali-Bold.ttf",
    ta="NotoSerifTamil-Bold.ttf", te="NotoSerifTelugu-Bold.ttf", th="NotoSerifThai-Bold.ttf",
    ka="NotoSerifGeorgian-Bold.ttf", hy="NotoSerifArmenian-Bold.ttf").items()}
CJK = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
F.update(ja=(CJK, 0), ko=(CJK, 1), zh=(CJK, 2))

# The first entries land on the petals that face outward.
P = [l.split("|") for l in """English|la|I/love/you
French|la|Je/t’aime
Japanese|ja|愛/してる
Spanish|la|Te/amo
Arabic|ar|أحبك
Italian|la|Ti/amo
Hindi|hi|मुझे/तुमसे/प्यार है
German|la|Ich/liebe/dich
Chinese|zh|我/爱你
Russian|la|Я тебя/люблю
Korean|ko|사랑해
Portuguese|la|Eu te/amo
Greek|la|Σ’αγαπώ
Turkish|la|Seni/seviyorum
Persian|ar|دوستت/دارم
Swahili|la|Naku-/penda
Thai|th|ฉัน/รักเธอ
Hebrew|he|אני/אוהב/אותך
Georgian|ka|მიყვარ-/ხარ
Bengali|bn|আমি/তোমাকে/ভালোবাসি
Dutch|la|Ik hou/van jou
Vietnamese|la|Tôi/yêu bạn
Tamil|ta|நான்/உன்னை/காதலி-/க்கிறேன்
Swedish|la|Jag/älskar/dig
Urdu|ur|مجھے تم سے/محبت ہے
Polish|la|Kocham/cię
Hawaiian|la|Aloha wau/iā ʻoe
Ukrainian|la|Я тебе/кохаю
Indonesian|la|Aku/cinta/kamu
Telugu|te|నేను నిన్ను/ప్రేమిస్తు-/న్నాను
Irish|la|Mo ghrá/thú
Danish|la|Jeg/elsker/dig
Romanian|la|Te/iubesc
Armenian|hy|Ես քեզ/սիրում/եմ
Filipino|la|Mahal/kita
Czech|la|Miluji/tě
Norwegian|la|Jeg/elsker/deg
Hungarian|la|Szeret-/lek
Zulu|la|Ngiya-/kuthanda
Finnish|la|Minä/rakastan/sinua
Croatian|la|Volim/te
Welsh|la|Rwy’n dy/garu di
Icelandic|la|Ég/elska/þig
Bulgarian|la|Обичам/те
Catalan|la|T’estimo
Afrikaans|la|Ek is lief/vir jou
Latvian|la|Es tevi/mīlu
Albanian|la|Të/dua
Serbian|la|Волим/те
Basque|la|Maite/zaitut
Lithuanian|la|Aš tave/myliu
Slovak|la|Ľúbim/ťa
Estonian|la|Ma armastan/sind
Maltese|la|Inħobbok
Slovenian|la|Ljubim/te
Esperanto|la|Mi amas/vin
Latin|la|Te/amo""".split("\n")]

cache = {}
def font(key):
    path, idx = F[key]
    if (path, idx) not in cache:
        tt = TTFont(path, fontNumber=idx if path.endswith("ttc") else -1)
        hf = hb.Font(hb.Face(hb.Blob.from_file_path(path), idx))
        cache[path, idx] = tt.getGlyphSet(), tt.getGlyphOrder(), hf, tt["head"].unitsPerEm
    return cache[path, idx]

def curves(gs, name):
    """Glyph outline -> list of closed polylines (complex)."""
    pen = DecomposingRecordingPen(gs); gs[name].draw(pen)
    out, cur, s = [], [], np.linspace(0, 1, 13)[1:]
    for op, a in pen.value:
        a = [complex(*p) if p else None for p in a]
        if op == "moveTo": cur = [a[0]]
        elif op == "lineTo": cur.append(a[0])
        elif op == "curveTo":
            p = [cur[-1], *a]
            cur += list((1-s)**3*p[0] + 3*s*(1-s)**2*p[1] + 3*s*s*(1-s)*p[2] + s**3*p[3])
        elif op == "qCurveTo":
            if a[-1] is None:                       # closed curve with no on-curve point
                a = a[:-1]; m = (a[-1]+a[0])/2; cur = [m]; a.append(m)
            for i in range(len(a)-1):
                c, e = a[i], a[i+1] if i == len(a)-2 else (a[i]+a[i+1])/2
                b = cur[-1]; cur += list((1-s)**2*b + 2*s*(1-s)*c + s*s*e)
        elif op in ("closePath", "endPath"):
            if len(cur) > 2: out.append(np.array(cur))
            cur = []
    return out

N = 512
def series(z, top=120, tol=.007):
    """Resample by arc length, FFT, keep the fewest harmonics that stay faithful."""
    z = np.append(z, z[0]); d = np.r_[0, np.cumsum(abs(np.diff(z)))]
    t = np.arange(N)/N*d[-1]; r = np.interp(t, d, z.real) + 1j*np.interp(t, d, z.imag)
    c = np.fft.fft(r)/N; k = np.fft.fftfreq(N, 1/N)
    for K in range(4, top+1, 4):
        w = np.exp(-(k/K)**2 * .9)*(abs(k) <= K)    # Gaussian low-pass
        if np.quantile(abs(np.fft.ifft(c*w)*N - r), .97) < tol: break
    c = c*w
    return [v for j in range(-K, K+1) for v in (round(c[j].real*2e4), round(c[j].imag*2e4))]

def layout(f, text):
    gs, order, hf, upm = font(f); rows = []
    lead = {"ur": 1.75, "ar": 1.25, "hi": 1.3, "bn": 1.25, "ta": 1.25, "te": 1.45, "th": 1.45}.get(f, 1.02)
    for n, line in enumerate(text.split("/")):
        b = hb.Buffer(); b.add_str(line); b.guess_segment_properties(); hb.shape(hf, b)
        x, cs = 0, []
        for g, p in zip(b.glyph_infos, b.glyph_positions):
            assert g.codepoint, f"missing glyph in {text}"
            cs += [(c + x + p.x_offset + 1j*p.y_offset)/upm for c in curves(gs, order[g.codepoint])]
            x += p.x_advance
        lo = min(c.real.min() for c in cs); hi = max(c.real.max() for c in cs)
        rows += [c - (lo+hi)/2 - 1j*n*lead for c in cs]
    a = np.concatenate(rows)
    return rows, a

out = []
for name, f, text in P:
    rows, a = layout(f, text); mid = complex((a.real.min()+a.real.max())/2, (a.imag.min()+a.imag.max())/2)
    # Fit inside an ellipse-ish area of the petal
    size = min(.70/np.ptp(a.real), .70/np.ptp(a.imag), .36)
    plain = text.replace("-/", "").replace("/", " ")
    line, b = layout(f, plain)                      # one-line version for the tiny running text
    out.append([name, plain, round(size, 4), [series(c-mid) for c in rows],
                [round(v, 3) for v in (b.real.min(), b.real.max(), b.imag.min(), b.imag.max())],
                [series(c, 20, .02) for c in line]])
print("// Generated by tools/bake_letters.py: [language, phrase, scale, curves, one-line bounds, one-line curves]; a curve is [Re c(-K), Im c(-K), ..., Re c(K), Im c(K)] * 20000")
print("const LETTERS=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";")
print(len(out), "phrases", sum(len(o[3]) for o in out), "curves", file=sys.stderr)

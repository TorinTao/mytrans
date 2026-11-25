"""Generate original language-card logo, without system font dependencies."""
from pathlib import Path
from PIL import Image, ImageDraw
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'icons'
OUT.mkdir(exist_ok=True)
SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">
<defs><linearGradient id="pink" x1="8" y1="8" x2="120" y2="120" gradientUnits="userSpaceOnUse"><stop stop-color="#f472b6"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>
<rect x="2" y="2" width="124" height="124" rx="32" fill="url(#pink)"/>
<rect x="19" y="23" width="59" height="64" rx="13" fill="#f89acb" stroke="#fce7f3" stroke-width="2"/>
<path d="M48 34v6m-17 2h34M39 44l3 9 6 8 7 6 7 4M58 44l-3 9-6 8-7 6-7 4" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="50" y="53" width="58" height="53" rx="13" fill="#e44999"/>
<rect x="50" y="50" width="58" height="53" rx="13" fill="#fff"/>
<path d="M78 99h16l-16 13Z" fill="#fff"/>
<path d="m65 89 13-26 13 26M70 80h16" stroke="#ec4899" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>'''
(OUT / 'logo.svg').write_text(SVG,encoding='utf-8')
S=4
im=Image.new('RGBA',(128*S,128*S))
mask=Image.new('L',im.size)
ImageDraw.Draw(mask).rounded_rectangle((2*S,2*S,126*S,126*S),32*S,fill=255)
gradient=Image.new('RGBA',im.size)
pix=gradient.load()
for y in range(128*S):
 for x in range(128*S):
  t=max(0,min(1,((x+y)/S-16)/224))
  pix[x,y]=(round(244-8*t),round(114-42*t),round(182-29*t),255)
im.paste(gradient,(0,0),mask)
d=ImageDraw.Draw(im)
def line(points,color,width):
 d.line([(x*S,y*S) for x,y in points],fill=color,width=width*S,joint='curve')
 r=width*S/2
 for x,y in (points[0],points[-1]):
  d.ellipse((x*S-r,y*S-r,x*S+r,y*S+r),fill=color)
d.rounded_rectangle((19*S,23*S,78*S,87*S),13*S,fill='#f89acb',outline='#fce7f3',width=2*S)
line([(48,34),(48,40)],'white',4)
line([(31,42),(65,42)],'white',4)
line([(39,44),(42,53),(48,61),(55,67),(62,71)],'white',4)
line([(58,44),(55,53),(49,61),(42,67),(35,71)],'white',4)
d.rounded_rectangle((50*S,53*S,108*S,106*S),13*S,fill='#e44999')
d.rounded_rectangle((50*S,50*S,108*S,103*S),13*S,fill='white')
d.polygon([(78*S,99*S),(94*S,99*S),(78*S,112*S)],fill='white')
line([(65,89),(78,63),(91,89)],'#ec4899',5)
line([(70,80),(86,80)],'#ec4899',5)
for size in (16,48,128):
 im.resize((size,size),Image.Resampling.LANCZOS).save(OUT / f'{size}.png')
im.save(ROOT / 'docs/screenshots/logo.png')
print('Generated SVG logo and PNG icons.')

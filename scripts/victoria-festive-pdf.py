"""Render approved festive menus from a private workspace snapshot; never commit that snapshot."""
import sys,json,math
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
ROOT=Path(__file__).resolve().parents[1]
pdfmetrics.registerFont(TTFont('MenuSans',str(ROOT/'apps/web/src/fonts/DMSans.ttf')))
pdfmetrics.registerFont(TTFont('MenuTitle',str(ROOT/'apps/server/assets/fonts/PlayfairDisplay-Bold.ttf')))
w=json.load(open(sys.argv[1]))['data'];out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
GREEN='#174D3C';INK='#243B34';GOLD='#B18A46';RED='#A4333B';W,H=A4

def sprig(c,x,y,angle):
 c.saveState();c.translate(x,y);c.rotate(angle);c.setLineWidth(1.2);c.setStrokeColor(HexColor(GREEN));c.line(0,0,65,0)
 for i in range(8):
  p=7+i*7
  c.line(p,0,p-10,12);c.line(p,0,p-10,-12)
 c.setFillColor(HexColor(RED))
 for px,py in [(12,5),(18,-3),(24,6)]:c.circle(px,py,3.5,stroke=0,fill=1)
 c.restoreState()
def wrap(text,width,size):
 lines=[];line=''
 for word in text.split():
  nxt=(line+' '+word).strip()
  if line and pdfmetrics.stringWidth(nxt,'MenuSans',size)>width:lines.append(line);line=word
  else:line=nxt
 if line:lines.append(line)
 return lines
def text(c,t,x,y,size=14,font='MenuSans',color=INK,center=False):
 c.setFont(font,size);c.setFillColor(HexColor(color));(c.drawCentredString if center else c.drawString)(x,y,t)
def section(c,s,x,y,width,size=14):
 label=s['name'].split(' · ')[0].upper();text(c,label,x,y,11.5,'MenuSans',GREEN);y-=18
 items=[i for i in s['items'] if not i.get('hidden') and i.get('available',True)]
 if not items:text(c,'—',x,y,size);y-=19
 for item in items:
  for line in wrap(item['name'],width,size):text(c,line,x,y,size);y-=size*1.32
  y-=3
 return y-8
for m in w['menus']:
 if m['name'] not in ['Menu della Vigilia','Menu di Natale']:continue
 key='vigilia' if 'Vigilia' in m['name'] else 'natale';file=out/f'victoria-{key}-2026.pdf';c=canvas.Canvas(str(file),pagesize=A4)
 c.setTitle('Victoria Bar · '+m['name']);c.setAuthor('Victoria Bar');c.setFillColor(HexColor('#FFFEFA'));c.rect(0,0,W,H,fill=1,stroke=0)
 c.setStrokeColor(HexColor(GOLD));c.setLineWidth(.75);c.roundRect(18,18,W-36,H-36,5,stroke=1,fill=0)
 for x,y,a in [(27,H-36,-18),(W-27,H-36,198),(27,35,18),(W-27,35,162)]:sprig(c,x,y,a)
 text(c,'VICTORIA BAR',W/2,H-62,12,'MenuSans',GREEN,True);text(c,m['name'],W/2,H-102,27,'MenuTitle',GREEN,True)
 has_dishes=any(s['items'] for s in m['sections'])
 if not has_dishes:text(c,'Piatti in definizione',W/2,H-126,12,'MenuSans',INK,True)
 start=H-166;bottoms=[];xs=[42,W/2+15];colw=W/2-58
 for n,kind in enumerate(['Pesce','Carne']):
  f=next(f for f in m['formulas'] if f['name']=='Menu '+kind);x=xs[n]
  text(c,'Menu '+kind,x,start,20,'MenuTitle',GREEN);text(c,f"{f['price']:g} €",x,start-31,24,'MenuTitle',GREEN)
  y=start-62
  for sec in m['sections']:
   if sec['id'] in f.get('sectionIds',[]):y=section(c,sec,x,y,colw)
  bottoms.append(y)
 bimbi=next((f for f in m['formulas'] if f['name']=='Menu Bimbi'),None)
 if bimbi:
  y=min(bottoms)-8;c.setStrokeColor(HexColor(GOLD));c.line(42,y,W-42,y);y-=29
  text(c,f"Menu Bimbi · {bimbi['price']:g} €",W/2,y,19,'MenuTitle',GREEN,True);y-=23
  text(c,'Una bibita inclusa',W/2,y,13,'MenuSans',INK,True);y-=28
  secs=[s for s in m['sections'] if s['id'] in bimbi.get('sectionIds',[])];positions=[y,y]
  for i,s in enumerate(secs):n=i%2;positions[n]=section(c,s,xs[n],positions[n],colw,13.3)
  content_bottom=min(positions)
 else:content_bottom=min(bottoms)
 footer='I menu Pesce e Carne includono ½ litro di vino,';footer2='½ litro d’acqua, caffè e amaro.'
 if content_bottom<100:raise RuntimeError(f'Contenuto troppo vicino al footer ({content_bottom}): {m["name"]}')
 text(c,footer,W/2,74,12.5,'MenuSans',INK,True);text(c,footer2,W/2,55,12.5,'MenuSans',INK,True)
 c.showPage();c.save();print(file,'bottom',round(content_bottom,1))

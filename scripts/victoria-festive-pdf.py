"""Victoria's own print template, with festive details and current menu content."""
import sys,json,math,re
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
ROOT=Path(__file__).resolve().parents[1]
for key,name in [('Regular','Regular'),('Bold','Bold'),('Black','Black')]:pdfmetrics.registerFont(TTFont(key,str(ROOT/f'apps/server/assets/fonts/PlayfairDisplay-{name}.ttf')))
w=json.load(open(sys.argv[1]))['data'];out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
W,H=A4;BLUE='#033266';TEXT='#0b1f78';GOLD='#f4c21f';RED='#B32632';GREEN='#174F38';CONDENSE=.86
background=out/'assets/victoria-menu-cena-modello.jpg'

def text(c,t,x,y,size=15,font='Regular',color=TEXT,center=True):
 c.setFillColor(HexColor(color));o=c.beginText();o.setFont(font,size);o.setHorizScale(86);width=pdfmetrics.stringWidth(t,font,size)*CONDENSE;o.setTextOrigin(x-width/2 if center else x,y);o.textOut(t);c.drawText(o)
def wrap(t,width,size=15):
 lines=[];line=''
 for word in t.split():
  nxt=(line+' '+word).strip()
  if line and pdfmetrics.stringWidth(nxt,'Regular',size)*CONDENSE>width:lines.append(line);line=word
  else:line=nxt
 if line:lines.append(line)
 return lines
LILY=['M0 0 C4 6 8 11 7.5 17 C7 24 3.5 29 0 34 C-3.5 29 -7 24 -7.5 17 C-8 11 -4 6 0 0 Z','M1.5 33.5 C4 26 10 20.5 16 20 C21.5 19.5 23.5 24 21 27.5 C18.5 31 13 29 11 27.5 C9 30 5 32 1.5 33.5 Z','M-1.5 33.5 C-4 26 -10 20.5 -16 20 C-21.5 19.5 -23.5 24 -21 27.5 C-18.5 31 -13 29 -11 27.5 C-9 30 -5 32 -1.5 33.5 Z','M-3.2 31.5 L3.2 31.5 L0 42 Z']
def fleur(c,x,y,scale=.43):
 c.saveState();c.translate(x,y+21*scale);c.scale(scale,-scale);c.setFillColor(HexColor(GOLD))
 for svg in LILY:
  tokens=re.findall(r'[MCLZ]|-?\d*\.?\d+',svg);p=c.beginPath();i=0
  while i<len(tokens):
   op=tokens[i];i+=1
   if op=='Z':p.close();continue
   n=6 if op=='C' else 2;nums=list(map(float,tokens[i:i+n]));i+=n
   if op=='M':p.moveTo(*nums)
   elif op=='L':p.lineTo(*nums)
   else:p.curveTo(*nums)
  c.drawPath(p,fill=1,stroke=0)
 c.restoreState()
def separator(c,y,x=W/2,width=360):
 c.setStrokeColor(HexColor(GOLD));c.setLineWidth(.9);c.line(x-width/2,y,x-15,y);c.line(x+15,y,x+width/2,y);fleur(c,x,y)
def festive(c):
 # Small red-and-gold ornaments beside the original logo; the blue Victoria frame remains intact.
 for x in [67,W-67]:
  c.setStrokeColor(HexColor(GOLD));c.setLineWidth(.8);c.line(x,H-18,x,H-54)
  c.setFillColor(HexColor(RED));c.circle(x,H-67,12,fill=1,stroke=0)
  c.setFillColor(HexColor(GOLD));c.roundRect(x-3,H-55,6,4,1,fill=1,stroke=0)
  c.setStrokeColor(HexColor('#E4B25B'));c.setLineWidth(.7);c.arc(x-8,H-76,x+8,H-59,40,100)
  # Pine needles above the ornament, within the frame.
  c.setStrokeColor(HexColor(GREEN));c.setLineWidth(1.1)
  for sign in [-1,1]:
   c.line(x,H-28,x+sign*35,H-39)
   for j in range(1,6):
    px=x+sign*j*6;py=H-28-j*1.9;c.line(px,py,px-sign*3,py+7);c.line(px,py,px-sign*1,py-6)
def section(c,s,x,y,width,size=15):
 text(c,s['name'].split(' · ')[0].upper(),x,y,17,'Black',BLUE);y-=19
 items=[i for i in s['items'] if not i.get('hidden') and i.get('available',True)]
 if not items:text(c,'—',x,y,size);y-=19
 for item in items:
  for line in wrap(item['name'],width,size):text(c,line,x,y,size);y-=size*1.25
  y-=1
 return y-6
for m in w['menus']:
 if m['name'] not in ['Menu della Vigilia','Menu di Natale']:continue
 key='vigilia' if 'Vigilia' in m['name'] else 'natale';file=out/f'victoria-{key}-2026.pdf';c=canvas.Canvas(str(file),pagesize=A4)
 c.setTitle('Victoria · '+m['name']);c.setAuthor('Victoria / Takomenu');c.drawImage(str(background),0,0,width=W,height=H)
 # Replace only the template's MENU CENA title using its own blank paper texture.
 c.saveState();clip=c.beginPath();clip.rect(32,H-174,W-64,68);c.clipPath(clip,stroke=0,fill=0);c.drawImage(str(background),0,430,width=W,height=H);c.restoreState()
 text(c,m['name'].upper(),W/2,H-156,36 if key=='natale' else 32,'Black',BLUE);festive(c);separator(c,H-180)
 has_dishes=any(s['items'] for s in m['sections']);start=H-211
 if not has_dishes:text(c,'Piatti in definizione',W/2,start,14);start-=26
 xs=[W*.265,W*.735];colw=240;bottoms=[]
 for n,kind in enumerate(['Pesce','Carne']):
  f=next(f for f in m['formulas'] if f['name']=='Menu '+kind);x=xs[n]
  text(c,'MENU '+kind.upper(),x,start,23,'Black',BLUE);text(c,f"{f['price']:g} €",x,start-29,24,'Black',BLUE)
  y=start-60
  for sec in m['sections']:
   if sec['id'] in f.get('sectionIds',[]):y=section(c,sec,x,y,colw)
  bottoms.append(y)
 bimbi=next((f for f in m['formulas'] if f['name']=='Menu Bimbi'),None)
 if bimbi:
  y=min(bottoms)-1;separator(c,y,width=390);y-=31
  text(c,f"MENU BIMBI {bimbi['price']:g} €",W/2,y,23,'Black',BLUE);y-=23;text(c,'Una bibita inclusa',W/2,y,15);y-=29
  positions=[y,y];secs=[s for s in m['sections'] if s['id'] in bimbi.get('sectionIds',[])]
  for i,sec in enumerate(secs):n=i%2;positions[n]=section(c,sec,xs[n],positions[n],colw,14.5)
  content_bottom=min(positions)
 else:content_bottom=min(bottoms)
 if content_bottom<90:raise RuntimeError(f'Contenuto troppo vicino al footer ({content_bottom}): {m["name"]}')
 separator(c,81,width=390);text(c,'I MENU PESCE E CARNE COMPRENDONO',W/2,55,18,'Black',BLUE)
 text(c,'½ litro di vino e ½ litro d’acqua + caffè + amaro',W/2,33,15)
 c.showPage();c.save();print(file,'bottom',round(content_bottom,1))

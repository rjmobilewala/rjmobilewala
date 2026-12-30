#!/usr/bin/env python3
import math, subprocess, datetime
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

W,H,FPS,DUR=720,1280,30,9.0
DIST_M=150  # approx one-way from screenshot scale
SHOT='workspace/user/files/D3A723D5-1B96-4A72-B9E7-1BCC2EC627A7-photo-301E4552-5300-4014-A0E4-7FD496F226E3.jpg'
OUT='workspace/rj-travel-video/map_part.mp4'
BOLD='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
REG='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
def font(sz,bold=True): return ImageFont.truetype(BOLD if bold else REG,sz)

# background from user's own Google Maps screenshot
im=Image.open(SHOT).convert('RGB').crop((0,300,1290,2596)).resize((W,H),Image.LANCZOS)
im=ImageEnhance.Brightness(im).enhance(0.88)
im=ImageEnhance.Color(im).enhance(1.05)
# blur UI areas (search bar/chips, right buttons, bottom panel/logo)
for box in [(0,0,W,205),(600,150,W,380),(0,985,W,H),(0,955,220,1035),(590,880,W,1040)]:
    region=im.crop(box).filter(ImageFilter.GaussianBlur(18))
    im.paste(region,box)
base=im.convert('RGBA')
# top/bottom gradients
grad=Image.new('RGBA',(W,H),(0,0,0,0)); gd=ImageDraw.Draw(grad)
for y in range(H):
    if y<330: a=int(238*(1-y/330)**1.2)
    elif y>850: a=int(245*((y-850)/(H-850))**1.1)
    else: a=0
    if a: gd.line([(0,y),(W,y)],fill=(3,10,24,a))
base=Image.alpha_composite(base,grad)

START=(238,645); END=(407,462)
P1=(255,535); P2=(385,575)
def bez(t):
    x=(1-t)**3*START[0]+3*(1-t)**2*t*P1[0]+3*(1-t)*t*t*P2[0]+t**3*END[0]
    y=(1-t)**3*START[1]+3*(1-t)**2*t*P1[1]+3*(1-t)*t*t*P2[1]+t**3*END[1]
    return (x,y)
ROUTE=[bez(i/200) for i in range(201)]

def text_c(d,cx,y,s,f,fill,stroke=0):
    d.text((cx,y),s,font=f,fill=fill,anchor='ma',stroke_width=stroke,stroke_fill=(0,0,0,220))
def pill(d,cx,y,s,f,fg=(255,255,255,255),bg=(0,0,0,165)):
    bb=d.textbbox((0,0),s,font=f); tw,th=bb[2]-bb[0],bb[3]-bb[1]
    x0,y0=cx-tw/2-14,y-7; x1,y1=cx+tw/2+14,y+th+13
    d.rounded_rectangle([x0,y0,x1,y1],radius=16,fill=bg,outline=(255,255,255,90),width=2)
    d.text((cx,y),s,font=f,fill=fg,anchor='ma')

def bike(d,cx,cy,color):
    d.ellipse([cx-36,cy-36,cx+36,cy+36],fill=color+(255,),outline=(255,255,255,255),width=5)
    # simple motorcycle glyph
    ink=(10,10,10,255)
    for wx in (cx-16,cx+17):
        d.ellipse([wx-9,cy+7,wx+9,cy+25],outline=ink,width=5)
    d.line([(cx-16,cy+16),(cx-4,cy-2),(cx+8,cy-2),(cx+17,cy+16)],fill=ink,width=5,joint='curve')
    d.line([(cx-4,cy-2),(cx+2,cy+14),(cx+17,cy+16)],fill=ink,width=5)
    d.line([(cx+8,cy-2),(cx+13,cy-13),(cx+20,cy-13)],fill=ink,width=5)
    d.line([(cx-12,cy-8),(cx-1,cy-8)],fill=ink,width=5)

MONTHS=['J','F','M','A','M','J','J','A','S','O','N','D']
proc=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','18','-preset','medium',OUT],stdin=subprocess.PIPE)
frames=int(FPS*DUR)
for i in range(frames):
    t=i/FPS
    prog=min(t/8.2,1.0)
    day=max(1,min(365,round(1+prog*364)))
    date=datetime.date(2026,1,1)+datetime.timedelta(days=day-1)
    km=(day-1+prog)*2*DIST_M/1000 if prog<1 else 365*2*DIST_M/1000
    # traverse cycle
    if prog>=1:
        pos=1.0; going=True
    else:
        cyc=(t%1.64)/1.64
        if cyc<0.5:
            u=cyc*2; going=True
        else:
            u=(cyc-0.5)*2; going=False
        u=u*u*(3-2*u)  # smoothstep
        pos=u if going else 1-u
    color=(255,196,0) if going else (0,200,255)
    frame=base.copy(); d=ImageDraw.Draw(frame,'RGBA')
    # route faint + travelled glow
    d.line(ROUTE,fill=(255,255,255,110),width=4,joint='curve')
    idx=max(2,int(pos*200))
    seg=ROUTE[:idx] if going else ROUTE[idx:]
    for w,a in [(22,55),(13,110),(7,255)]:
        d.line(seg,fill=color+(a,),width=w,joint='curve')
    # endpoints
    for (x,y) in (START,END):
        d.ellipse([x-9,y-9,x+9,y+9],fill=(255,255,255,255),outline=(0,0,0,180),width=3)
    bx,by=bez(pos); bike(d,bx,by,color)
    # labels
    pill(d,150,692,'MERI LOCATION',font(24))
    pill(d,520,392,'RJ MOBILE REPAIRING',font(23),bg=(0,60,30,175))
    # header
    text_c(d,W/2,34,'MERI LOCATION  →  DUKAN',font(39),(255,255,255,255),2)
    text_c(d,W/2,88,'RJ MOBILE REPAIRING · 2026',font(24),(255,210,60,255),1)
    text_c(d,W/2,126,f"{date.day} {date.strftime('%B')}  ·  Din {day}/365",font(27),(255,210,60,255),1)
    x0,x1,ty=60,660,178
    d.line([(x0,ty),(x1,ty)],fill=(170,190,210,200),width=3)
    d.line([(x0,ty),(x0+(x1-x0)*prog,ty)],fill=(255,196,0,255),width=4)
    for m in range(12):
        mx=x0+(x1-x0)*m/11
        text_c(d,mx,ty+10,MONTHS[m],font(18),((255,210,60,255) if m==date.month-1 else (220,230,240,220)))
    px=x0+(x1-x0)*prog
    d.ellipse([px-8,ty-8,px+8,ty+8],fill=(255,255,255,255))
    # bottom counter
    direction='LOCATION  →  DUKAN' if going else 'DUKAN  →  LOCATION'
    if prog>=1: direction='DUKAN PAHUNCH GAYA! 🎉'
    # emoji may not render in DejaVu; strip it
    direction=direction.replace(' 🎉','')
    text_c(d,W/2,918,direction,font(31),color+(255,),1)
    text_c(d,W/2,958,f"{km:,.1f}",font(96),(255,255,255,255),2)
    text_c(d,W/2,1072,'km travelled',font(27),(225,235,245,255))
    text_c(d,W/2,1118,f"~{DIST_M} meter ek taraf · roz aana-jaana",font(23),(255,225,140,255))
    text_c(d,W/2,1162,'rjmobilestore.pages.dev',font(22),(180,220,255,255))
    if prog>=1:
        pill(d,W/2,752,'2026 ka sabse bada safar!',font(30),bg=(180,20,60,210))
    proc.stdin.write(frame.convert('RGB').tobytes())
    if i in (0,90,200,frames-1):
        frame.convert('RGB').save(f'workspace/rj-travel-video/preview_{i}.jpg',quality=88)
proc.stdin.close(); proc.wait()
print('done',OUT,'total_km',365*2*DIST_M/1000)

#!/usr/bin/env python3
"""Pack neutralino.config.json + resources/ into resources.neu (ASAR), same layout as microscope app."""
import hashlib, json, os, struct, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
files = []  # (arcpath parts, abspath)
files.append((['neutralino.config.json'], os.path.join(root,'neutralino.config.json')))
for dirpath,_,names in os.walk(os.path.join(root,'resources')):
    for n in sorted(names):
        p=os.path.join(dirpath,n)
        rel=os.path.relpath(p,root).split(os.sep)
        files.append((rel,p))
files.sort(key=lambda x:'/'.join(x[0]))
# keep config first like original
files.sort(key=lambda x: 0 if x[0]==['neutralino.config.json'] else 1)
header={'files':{}}; blobs=[]; offset=0
for parts,p in files:
    data=open(p,'rb').read(); h=hashlib.sha256(data).hexdigest()
    node=header
    for part in parts[:-1]:
        node=node['files'].setdefault(part,{'files':{}})
    node['files'][parts[-1]]={'size':len(data),'offset':str(offset),
        'integrity':{'algorithm':'SHA256','hash':h,'blockSize':4194304,'blocks':[h]}}
    blobs.append(data); offset+=len(data)
js=json.dumps(header,separators=(',',':')).encode()
pad=(4-len(js)%4)%4
# pickle: [4][header_len][json_len+4? ] replicate microscope: b=align4(len+9?) compute: e=len(js), c=e+5? microscope e=1091 c=1096 b=1100
# ASAR: first pickle payload 4; second pickle: total=b, string header size=c where c=4+align4(e)+? 1091->align 1092, +4=1096 yes. b=c+4=1100.
c=4+len(js)+pad; b=c+4
out=os.path.join(root,'final','resources.neu')
os.makedirs(os.path.dirname(out),exist_ok=True)
with open(out,'wb') as f:
    f.write(struct.pack('<IIII',4,b,c,len(js))); f.write(js); f.write(b'\0'*pad)
    for d in blobs: f.write(d)
print(out, os.path.getsize(out), 'files:', [ '/'.join(p) for p,_ in files])

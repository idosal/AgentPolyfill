import os,sys,json,subprocess as sp,time,signal,re,shlex,hashlib
from pathlib import Path
r=Path.cwd()
tmp=Path(os.environ['RUNNER_TEMP'])
market=tmp/'hf-market'
plugin=market/'hfhub'
out=tmp/'capture'
out.mkdir()
name=os.environ['HOST_APP']
model=os.environ['MODEL']
home=tmp/'viewer'
project=home/'demo'
project.mkdir(parents=True)
os.chdir(project)
def fingerprint():
 return hashlib.sha256(b''.join(p.read_bytes() for p in sorted(plugin.rglob('*')) if p.is_file())).hexdigest()
before=fingerprint()
print('Bundle digest',before)
os.environ.update(HOME=str(home),CODEX_HOME=str(home/'.codex'),PI_CODING_AGENT_DIR=str(home/'.pi/agent'),PI_SKIP_VERSION_CHECK='1',OPENCODE_DISABLE_AUTOUPDATE='1',OPENCODE_DISABLE_FILEWATCHER='1',OPENCODE_DISABLE_FFF='1',OPENCODE_DB=':memory:',COLORTERM='truecolor',LANG='C.UTF-8')
def put(p,v):
 p.parent.mkdir(parents=True,exist_ok=True)
 p.write_text(v if isinstance(v,str) else json.dumps(v))
url='http://127.0.0.1:11434/v1'
os.chdir(plugin)
os.environ.update(PS1='hfhub $ ',npm_config_yes='true')
cmd=['bash','--noprofile','--norc','-i']
def tm(*args):
 return sp.run(['tmux',*args],capture_output=True,text=True).stdout
def key(*args):
 tm('send-keys','-t','demo',*args)
def screen():
 return tm('capture-pane','-t','demo','-p').strip()
put(home/'tmux.conf','set -g extended-keys on\nset -g status off\nset -g default-terminal "tmux-256color"\nset -g escape-time 10\nset -g remain-on-exit on\n')
proc=sp.Popen(['xterm','-fa','DejaVu Sans Mono','-fs','16','-geometry','110x33+0+0','-bg','#11151c','-fg','#e4e8ef','-xrm','XTerm*allowWindowOps: true','-b','18','-e','tmux','-f',str(home/'tmux.conf'),'new-session','-s','demo',shlex.join(cmd)])
time.sleep(1.2)
win=sp.check_output(['xdotool','search','--class','XTerm'],text=True).splitlines()[-1]
geo=dict(x.split('=') for x in sp.check_output(['xdotool','getwindowgeometry','--shell',win],text=True).splitlines() if '=' in x)
print(geo)
w,h=[min(int(geo[k]),cap)//2*2 for k,cap in [('WIDTH',1728),('HEIGHT',1000)]]
film=sp.Popen(['ffmpeg','-nostdin','-loglevel','error','-f','x11grab','-framerate','4','-draw_mouse','0','-video_size',f'{w}x{h}','-i',os.environ['DISPLAY']+'.0','-c:v','libx264','-threads','1','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',str(out/(name+'.mp4'))])
start=time.time()
last=''
sent=False
approved=False
events=[]
def log(k):
 t=round(time.time()-start,1)
 events.append([t,k])
 print('T',t,k[:1250])
try:
 time.sleep(1)
 for c in ['cat dev.json','npx agentpolyfill@0.2.2 add --auto --host codex,pi,opencode --probe-config dev.json','agentpolyfill doctor --host codex,pi,opencode']:
  for ch in c:
   key('-l',ch)
   time.sleep(.05)
  time.sleep(1.6)
  key('Enter')
  time.sleep(1)
  for n in range(180):
   if screen().endswith('$'):break
   time.sleep(.5)
  log(screen())
  time.sleep(3)
 time.sleep(3)
finally:
 film.send_signal(signal.SIGINT);film.wait(timeout=30)
 put(out/(name+'.json'),events)
 (plugin/'dev.json').unlink()
 print('After bundling',fingerprint())
 proc.terminate()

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
if name=='codex':
 import http.server,http.client,threading
 class Inspect(http.server.BaseHTTPRequestHandler):
  def do_POST(self):
   b=self.rfile.read(int(self.headers['Content-Length']))
   data=json.loads(b)
   print('INFERENCE',self.path,len(b),[(t.get('type'),t.get('name')) for t in data.get('tools',[])],str(data).count('hf-space-static'))
   conn=http.client.HTTPConnection('127.0.0.1',11434,timeout=1700)
   conn.request('POST',self.path,b,{'Content-Type':'application/json'})
   res=conn.getresponse()
   self.send_response(res.status)
   self.send_header('Content-Type',res.getheader('Content-Type','text/event-stream'))
   self.end_headers()
   for line in res:
    if b'function_call' in line or b'error' in line:print('MODEL',line[:350])
    self.wfile.write(line)
    self.wfile.flush()
   conn.close()
 observer=http.server.ThreadingHTTPServer(('127.0.0.1',11435),Inspect)
 threading.Thread(target=observer.serve_forever,daemon=True).start()
 url='http://127.0.0.1:11435/v1'
 put(home/'assistant.md','You are a helpful assistant. Use available tools as requested. Do not modify files or publish anything.')
 put(home/'.codex/config.toml',f'''check_for_update_on_startup = false
model_provider = "localdemo"
model = "{model}"
model_context_window = 32768
model_instructions_file = "{home}/assistant.md"
sandbox_mode = "read-only"
[projects."{project}"]
trust_level = "trusted"
[model_providers.localdemo]
name="Ollama"
base_url="{url}"
wire_api="responses"
requires_openai_auth=false
''')
 sp.run(['codex','plugin','marketplace','add',market],check=True)
 sp.run(['codex','plugin','add','hfhub@hf-market'],check=True)
 cmd=['codex','--no-alt-screen','--no-daemon','--disable','skill_search','--disable','mcp_lazy_stdio_startup','--disable','incremental_tools']
elif name=='pi':
 pi=r/'polyfills/events/pi/node_modules/.bin/pi'
 put(home/'.pi/agent/settings.json',{'retry':{'provider':{'timeoutMs':1500000}}})
 put(home/'.pi/agent/models.json',{'providers':{'ollama':{'baseUrl':url,'api':'openai-completions','apiKey':'ollama','models':[{'id':model,'name':'Qwen 3','contextWindow':32768,'maxTokens':2048,'compat':{'supportsDeveloperRole':False,'supportsStore':False}}]}}})
 sp.run([pi,'install',plugin],check=True)
 cmd=[str(pi),'--no-session','--provider','ollama','--model',model]
else:
 exe=r/'tools/opencode/node_modules/@opencode/cli/bin/opencode.exe'
 put(project/'opencode.json',{'plugins':[str(plugin)],'model':'opencode/big-pickle'})
 cmd=[str(exe),'--standalone']
prompt="I have an index.html. How do I publish it as a static Hugging Face Space? First load the relevant MCP skill from Hugging Face, then give me three short steps. Don't change anything."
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
 while time.time()-start<1820:
  time.sleep(.6)
  now=time.time()-start
  s=screen()
  if s!=last:
   if not last or now<15 or abs(len(s)-len(last))>75 or 'Load it' in s: log(s[-1650:])
   last=s
   change=now
  if not s:continue
  low=s.lower()
  if not sent:
   if 'trust project folder?' in low or 'trust this folder' in low or 'trust this directory' in low or 'trust this project' in low:
    key('Enter');time.sleep(2);continue
   if now<10:continue
   if 'pane is dead' in low:break
   if not events or not any(k=='SESSION' for _,k in events):
    log('SESSION');key('-l','/new');time.sleep(1);key('Enter');time.sleep(5);continue
   log('PROMPT')
   for word in prompt.split(' '):
    key('-l',word+' ');time.sleep(.07)
   time.sleep(1.6);key('Enter');sent=time.time()-start
   continue
  if not approved and 'Load it' in s and 'skill' in low:
   log('LOAD DIALOG '+s)
   time.sleep(2.3)
   if name=='pi':
    for n in range(5):
     if re.search(r'→\s*Load it',screen()):break
     key('Down');time.sleep(.4)
    if re.search(r'→\s*Load it',screen()):key('Enter');approved=now
   elif name=='codex':
    if 'Load it' in s:
     if not re.search(r'[›❯→>]\s*(3\.\s*)?Load it',s):key('Down');time.sleep(.25);key('Down');time.sleep(.4)
     log('Selected '+screen()[-650:]);key('Enter');time.sleep(.8)
     if 'submit' in screen().lower() and 'Load it' in screen():key('Enter')
     approved=now
   continue
  if name=='opencode' and 'allow once' in low and 'skill' in low and not approved:
   log('LOAD DIALOG '+s);time.sleep(2.2);key('Enter');approved=now;continue
  if name=='codex' and 'your answer' in low and 'skill' in low and 'load it' not in low and not approved:
   log('Selection form '+s);time.sleep(2);key('Enter');time.sleep(2);continue
  if now-sent>24 and now-change>18 and not re.search(r'working \(|esc to (interrupt|cancel)|thinking|generating',low) and (approved or any(x in low for x in ['error','failed','denied','steps','sdk:','static space','space sdk'])):break
  if now-sent>100 and now-change>70 and ('timed out' in low or 'sign in to' in low):break
  if now-sent>60 and now-change>40 and not re.search(r'working |esc to interrupt',low):break
  if now-sent>120 and now-change>60 and 'load it' in low:break
  if 'allow' in low and 'skill' in low and re.search('yes, proceed|yes, allow|yes, just this once',low) and 'load it' not in low:
   log('MCP consent '+s);time.sleep(2);key('Enter');time.sleep(2)
 time.sleep(3)
 log('FINAL '+screen())
finally:
 film.send_signal(signal.SIGINT);film.wait(timeout=30)
 put(out/(name+'.json'),events)
 print('unchanged',fingerprint()==before)
 print((tmp/'server.log').read_text()[-1000:])
 proc.terminate()

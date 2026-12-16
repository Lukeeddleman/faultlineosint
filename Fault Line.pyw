"""Fault Line desktop controls. Closing this window leaves the worker alone."""
import ctypes
import json
import os
import queue
import shutil
import subprocess
import threading
import time
import tkinter as tk
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / ".faultline"
ICON = DATA / "control.ico"
MONITOR = "http://127.0.0.1:4317"
AI = "http://127.0.0.1:11434/api"
MODEL = "qwen3-vl:8b-instruct"
NODE = shutil.which("node") or r"C:\Program Files\nodejs\node.exe"
OLLAMA = Path(shutil.which("ollama") or Path.home() / "AppData/Local/Programs/Ollama/ollama.exe")
HIDDEN = subprocess.CREATE_NO_WINDOW
BG, TILE, WHITE, MUTE = "#0e1116", "#181d25", "#eff3f8", "#a1afc1"
GREEN, RED, AMBER = "#62e2b2", "#ff605c", "#f8bf69"

class LocalOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("Unexpected redirect from local service")

def rpc(url, payload=None, timeout=5):
    req = urllib.request.Request(url, None if payload is None else json.dumps(payload).encode(),
                                 headers={"Content-Type":"application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalOnly())
    try:
        with opener.open(req, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.URLError as e:
        if isinstance(e.reason, ConnectionRefusedError):
            return None
        raise

def monitor():
    data = rpc(MONITOR + "/data")
    if data is not None and not isinstance(data.get("feeds"), list):
        raise RuntimeError("Port 4317 belongs to another app.")
    return data

def activity_feed():
    """Recent operator-facing events. Small enough to poll; never fatal."""
    try:
        data = rpc(MONITOR + "/activity", timeout=4)
    except Exception:
        return []
    if not isinstance(data, dict) or not isinstance(data.get("events"), list):
        return []
    return data["events"]

def models():
    data = rpc(AI + "/ps")
    if data is None:
        return None
    return {m["name"]:m for m in data["models"]}

def run(args):
    result = subprocess.run(args, cwd=ROOT, creationflags=HIDDEN, capture_output=True, timeout=22)
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip()[-155:] or "Command failed.")

def wait_for(check, seconds, error):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(.45)
    raise RuntimeError(error)

def power_on():
    if models() is None:
        app = OLLAMA.with_name("ollama app.exe")
        command = [str(app)] if app.exists() else [str(OLLAMA), "serve"]
        subprocess.Popen(command, creationflags=HIDDEN, cwd=ROOT, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
        wait_for(lambda: models() is not None, 30, "Ollama did not start. Open Ollama and retry.")
    tags = rpc(AI + "/tags", timeout=6)
    if not tags or MODEL not in {m["name"] for m in tags["models"]}:
        raise RuntimeError("Qwen 8B is missing from Ollama.")
    if not monitor():
        run([NODE,"engine/background.cjs","start"])
    wait_for(monitor, 10, "Monitor did not start. Check background.log.")

def power_off():
    DATA.mkdir(exist_ok=True)
    (DATA / "power.off").touch()
    run([NODE,"engine/background.cjs","stop"])
    if monitor() is not None:
        raise RuntimeError("Monitor is still running. Retry shutdown.")
    unload_qwen()

def unload_qwen():
    if MODEL in (models() or {}):
        rpc(AI + "/generate", {"model":MODEL,"keep_alive":0,"stream":False}, timeout=45)
        wait_for(lambda: MODEL not in (models() or {}), 20, "Qwen is still loaded. Retry release.")

def make_icon():
    from PIL import Image, ImageDraw
    DATA.mkdir(exist_ok=True)
    image = Image.new("RGBA",(256,256))
    d = ImageDraw.Draw(image)
    d.rounded_rectangle((0,0,255,255),radius=56,fill=BG)
    for box in [(22,22,234,234),(73,22,183,234)]:
        d.ellipse(box,outline=WHITE,width=10)
    for y in [82,128,174]:
        d.line((36,y,220,y),fill=WHITE,width=8)
    points=[(192,15),(137,92),(151,126),(104,158),(67,242)]
    for color,width in [(BG,37),(RED,15)]:
        d.line(points,fill=color,width=width,joint="curve")
    image.save(ICON,sizes=[(s,s) for s in (16,24,32,48,64,128,256)])

def shortcut():
    if not ICON.exists():
        make_icon()
    source=ROOT / "Fault Line.lnk"
    if not source.exists():
        run(["powershell.exe","-NoProfile","-File",str(ROOT / "Install-Control.ps1"),"-Local"])
    desktop=ctypes.create_unicode_buffer(260)
    if ctypes.windll.shell32.SHGetFolderPathW(None,16,None,0,desktop):
        raise RuntimeError("Windows could not find the desktop.")
    target=Path(desktop.value) / source.name
    if target.exists() and target.read_bytes()!=source.read_bytes():
        raise RuntimeError("A different Fault Line shortcut already exists on the desktop.")
    if not target.exists():
        shutil.copyfile(source,target)

class Panel:
    def __init__(self, root):
        self.root = root
        self.events = queue.Queue()
        self.busy = self.reading = False
        self.up = self.loaded = self.repair = False
        self.revision = 0
        self.timer = None
        root.title("Fault Line")
        root.configure(bg=BG)
        root.resizable(False,False)
        if ICON.exists():
            root.iconbitmap(str(ICON))
        self.body = tk.Frame(root,bg=BG,width=472,height=790)
        self.body.pack()
        def label(x,y,text,size=14,fg=WHITE,bg=BG,bold=False,**kw):
            obj = tk.Label(self.body,text=text,font=("Segoe UI", -size, "bold" if bold else "normal"),
                           bg=bg,fg=fg,bd=0,padx=0,pady=0,anchor="w",justify="left",**kw)
            obj.place(x=x,y=y)
            return obj
        def button(x,y,w,h,text,command,color=TILE,fg=WHITE):
            obj=tk.Button(self.body,text=text,command=command,font=("Segoe UI",-14,"bold"),
                          fg=fg,bg=color,activebackground="#384353",activeforeground=WHITE,
                          relief="flat",bd=0,highlightthickness=0,cursor="hand2",disabledforeground=MUTE)
            obj.place(x=x,y=y,width=w,height=h)
            return obj
        mark=tk.Canvas(self.body,bg=BG,width=38,height=40,highlightthickness=0)
        mark.place(x=24,y=21)
        mark.create_oval(2,3,36,37,outline=WHITE,width=2)
        mark.create_oval(10,3,28,37,outline=WHITE,width=2)
        for y in (13,20,27):
            mark.create_line(4,y,34,y,fill=WHITE)
        for col,w in ((BG,6),(RED,3)):
            mark.create_line(29,1,20,14,22,20,15,25,10,39,fill=col,width=w)
        label(73,25,"FAULT LINE",21,bold=True)
        label(325,32,"LOCAL CONTROL",12,MUTE,bold=True)
        self.status=label(25,81,"Checking services…",28,bold=True)
        self.sub=label(26,125,"",14,MUTE)
        tk.Frame(self.body,bg=TILE).place(x=24,y=163,width=424,height=139)
        self.values=[]
        for i,name in enumerate(("News feeds","X publishing","Qwen 8B")):
            y=175+i*45
            label(40,y,name,14,MUTE,TILE)
            value=label(0,0,"…",14,WHITE,TILE,True)
            value.place(x=430,y=y,anchor="ne")
            self.values.append(value)
            if i<2:
                tk.Frame(self.body,bg="#2a323e").place(x=40,y=y+32,width=392,height=1)
        self.toggle=button(24,321,424,51,"Checking…",self.toggle_power)
        self.toggle.config(state="disabled")
        self.open=button(24,384,206,38,"Open monitor",lambda:webbrowser.open(MONITOR))
        self.open.config(state="disabled")
        self.extra=button(242,384,206,38,"Add desktop shortcut",self.secondary)
        self.note=label(26,439,"Closing this window leaves Fault Line as it is.",13,MUTE,wraplength=420)

        # Activity feed. Read-only: the panel never edits it, and the engine is
        # the only writer, so a stale or empty list is shown as-is rather than
        # treated as a fault.
        label(26,478,"RECENT ACTIVITY",12,MUTE,bold=True)
        self.feed_note=label(0,0,"",12,MUTE)
        self.feed_note.place(x=446,y=480,anchor="ne")
        frame=tk.Frame(self.body,bg=TILE)
        frame.place(x=24,y=503,width=424,height=262)
        self.feed=tk.Text(frame,bg=TILE,fg=WHITE,bd=0,highlightthickness=0,
                          font=("Segoe UI",-12),wrap="word",padx=12,pady=10,
                          state="disabled",cursor="arrow",spacing1=1,spacing3=3,
                          selectbackground="#384353",inactiveselectbackground="#384353")
        bar=tk.Scrollbar(frame,command=self.feed.yview,troughcolor=TILE,bg="#384353",
                         bd=0,highlightthickness=0,relief="flat",width=10)
        self.feed.config(yscrollcommand=bar.set)
        bar.pack(side="right",fill="y",pady=6)
        self.feed.pack(side="left",fill="both",expand=True)
        for tag,colour in (("posted",GREEN),("waiting",AMBER),("lapsed",AMBER),
                           ("fault",RED),("decision",WHITE),("collected",MUTE),
                           ("site",MUTE),("time",MUTE)):
            self.feed.tag_configure(tag,foreground=colour)
        self.feed_shown=None
        self.refresh()
        self.pump()
        root.protocol("WM_DELETE_WINDOW",self.close)

    def close(self):
        if self.busy:
            self.note.config(text="Finish the current action before closing.",fg=AMBER)
        else:
            self.root.destroy()

    def job(self,fn,kind):
        rev=self.revision
        def task():
            try:
                self.events.put((kind,rev,fn(),None))
            except Exception as e:
                self.events.put((kind,rev,None,str(e)))
        threading.Thread(target=task,daemon=True).start()

    def refresh(self):
        if not self.reading and not self.busy:
            if self.timer:
                self.root.after_cancel(self.timer)
                self.timer=None
            self.reading=True
            self.job(lambda:(monitor(),models(),activity_feed()),"read")

    def action(self,fn,title,success):
        self.busy=True
        self.revision+=1
        self.success=success
        self.toggle.config(text=title,state="disabled",bg=TILE)
        self.extra.config(state="disabled")
        self.note.config(text="Please wait…",fg=MUTE)
        self.job(fn,"action")

    def toggle_power(self):
        if self.up:
            self.action(power_off,"Stopping Fault Line…","Stopped. Collection and posting will stay off until you start them.")
        else:
            self.action(power_on,"Starting Fault Line…","Started. Qwen loads on demand when a story needs review.")

    def secondary(self):
        if self.repair:
            self.action(power_on,"Starting Ollama…","Ollama is ready.")
        elif not self.up and self.loaded:
            self.action(power_off,"Releasing Qwen…","Qwen released.")
        else:
            self.action(shortcut,"Creating shortcut…","Fault Line shortcut added to your desktop.")

    def render_feed(self,events,running):
        """Redraw only when the content changed, so the view does not jump
        while reading it every four seconds."""
        signature=[(e.get("at"),e.get("text")) for e in events]
        if signature==self.feed_shown:
            return
        self.feed_shown=signature
        position=self.feed.yview()[0]
        self.feed.config(state="normal")
        self.feed.delete("1.0","end")
        if not events:
            self.feed.insert("end","Waiting for activity. Collection runs about once a minute.\n"
                             if running else "Powered off. Activity resumes when you power on.\n",("collected",))
        for e in events:
            at=e.get("at")
            stamp=time.strftime("%H:%M",time.localtime(at/1000)) if isinstance(at,(int,float)) else "--:--"
            kind=e.get("kind") if e.get("kind") in ("posted","waiting","lapsed","fault","decision","collected","site") else "collected"
            self.feed.insert("end",stamp+"  ",("time",))
            self.feed.insert("end",str(e.get("text",""))+"\n",(kind,))
        self.feed.config(state="disabled")
        self.feed.yview_moveto(position)
        self.feed_note.config(text=(f"{len(events)} events" if events else ""))

    def display(self,data,models_now,events=()):
        self.render_feed(list(events),data is not None)
        self.up=data is not None
        self.repair=self.up and models_now is None
        model=(models_now or {}).get(MODEL)
        self.loaded=model is not None
        self.status.config(text="●  "+("Ollama offline" if self.repair else "Running" if self.up else "Powered off"),
                           fg=AMBER if self.repair else GREEN if self.up else WHITE)
        self.sub.config(text="Power off stops collection, X posts and unloads Qwen." if self.up else
                        "Power on restores your previous publishing settings.")
        feeds=data["feeds"] if self.up else []
        handle=data["publishing"]["handle"] if self.up else None
        self.values[0].config(text=(f"{sum(not f.get('error') for f in feeds)} / {len(feeds)} responding" if self.up else "Stopped"))
        self.values[1].config(text="@"+handle+" enabled" if handle else "Paused" if self.up else "Stopped")
        self.values[2].config(text=(f"{model.get('size_vram',0)/1024**3:.1f} GB VRAM" if model else
                                    "Ollama offline" if models_now is None else "Unloaded"))
        self.toggle.config(text="Power off" if self.up else "Power on",state="normal",
                           bg=RED if self.up else GREEN,fg=BG)
        self.open.config(state="normal" if self.up else "disabled")
        self.extra.config(text="Start Ollama" if self.repair else "Release Qwen" if self.loaded and not self.up else "Add desktop shortcut",state="normal")

    def pump(self):
        while not self.events.empty():
            kind,rev,result,error=self.events.get()
            if kind=="read":
                self.reading=False
                if rev!=self.revision:
                    continue
                if not error:
                    self.display(*result)
                else:
                    self.status.config(text="Checking services…",fg=AMBER)
                    self.toggle.config(state="disabled")
                    self.note.config(text=error,fg=AMBER)
                self.timer=self.root.after(4000,self.refresh)
            else:
                self.busy=False
                self.note.config(text=error or self.success,fg=AMBER if error else MUTE)
                self.refresh()
        self.root.after(120,self.pump)

if __name__=="__main__":
    # Keep older .pyw shortcuts attached to the same taskbar application.
    host = ROOT / "Fault Line.exe"
    path_buffer = ctypes.create_unicode_buffer(32768)
    ctypes.windll.kernel32.GetModuleFileNameW(None,path_buffer,len(path_buffer))
    if host.is_file() and Path(path_buffer.value).name.lower() in ("python.exe","pythonw.exe"):
        subprocess.Popen([str(host)],cwd=ROOT)
        raise SystemExit
    ctypes.windll.user32.SetProcessDPIAware()
    if not ICON.exists():
        try:
            make_icon()
        except ImportError:
            pass
    root=tk.Tk()
    Panel(root)
    root.mainloop()

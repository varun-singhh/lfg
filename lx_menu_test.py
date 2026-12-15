import json, subprocess, time, urllib.request, websocket, base64
PORT=9354
p=subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","--headless=new","--remote-debugging-port=%d"%PORT,"--user-data-dir=/tmp/cdp-menu","about:blank"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: page=next(t for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json"%PORT)) if t["type"]=="page"); break
        except Exception: time.sleep(.2)
    ws=websocket.create_connection(page["webSocketDebuggerUrl"]); n=[0]; logs=[]
    def cmd(m,**pa):
        n[0]+=1; ws.send(json.dumps({"id":n[0],"method":m,"params":pa}))
        while True:
            x=json.loads(ws.recv())
            if x.get("method")=="Runtime.exceptionThrown": logs.append(str(x["params"]["exceptionDetails"].get("exception",{}).get("description"))[:300])
            if x.get("id")==n[0]: return x.get("result",{})
    js=lambda e: cmd("Runtime.evaluate",expression=e,awaitPromise=True,returnByValue=True).get("result",{}).get("value")
    cmd("Runtime.enable"); cmd("Page.enable"); cmd("Emulation.setDeviceMetricsOverride",width=1440,height=900,deviceScaleFactor=1,mobile=False)
    cmd("Page.navigate",url="http://127.0.0.1:47920/luxe"); time.sleep(6)
    js("document.querySelector('#t-repo').click()"); time.sleep(1)
    print("menu", js("JSON.stringify({html:document.querySelector('.menu')?.outerHTML.slice(0,700),rect:(()=>{const m=document.querySelector('.menu');if(!m)return null;const r=m.getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height}})(),items:[...document.querySelectorAll('.menu button')].map(b=>({txt:b.innerText,ta:getComputedStyle(b).textAlign,jc:getComputedStyle(b).justifyContent,span:getComputedStyle(b.querySelector('span')).flex}))})"))
    open("/tmp/menu.png","wb").write(base64.b64decode(cmd("Page.captureScreenshot")["data"]))
    print("logs", logs[-3:])
finally: p.kill()

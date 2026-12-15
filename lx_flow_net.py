import json, subprocess, time, urllib.request, websocket, base64
PORT=9353
p=subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","--headless=new","--remote-debugging-port=%d"%PORT,"--user-data-dir=/tmp/cdp-flow4","about:blank"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: page=next(t for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json"%PORT)) if t["type"]=="page"); break
        except Exception: time.sleep(.2)
    ws=websocket.create_connection(page["webSocketDebuggerUrl"]); n=[0]; logs=[]; net=[]
    def cmd(m,**pa):
        n[0]+=1; ws.send(json.dumps({"id":n[0],"method":m,"params":pa}))
        while True:
            x=json.loads(ws.recv())
            if x.get("method")=="Runtime.exceptionThrown": logs.append(str(x["params"]["exceptionDetails"].get("exception",{}).get("description"))[:300])
            if x.get("method")=="Network.responseReceived":
                u=x["params"]["response"]["url"]
                if "workflow" in u: net.append((u,x["params"]["response"]["status"]))
            if x.get("id")==n[0]: return x.get("result",{})
    js=lambda e: cmd("Runtime.evaluate",expression=e,awaitPromise=True,returnByValue=True).get("result",{}).get("value")
    cmd("Runtime.enable"); cmd("Page.enable"); cmd("Network.enable"); cmd("Emulation.setDeviceMetricsOverride",width=1440,height=900,deviceScaleFactor=1,mobile=False)
    cmd("Page.navigate",url="http://127.0.0.1:47920/luxe"); time.sleep(6)
    js("document.querySelector('#rail [data-p=flows]').click()"); time.sleep(2)
    js("document.querySelector('#fw-first').click()"); time.sleep(1)
    js("document.querySelector('#fw-templates').click()"); time.sleep(1)
    js("document.querySelector('.fw-tpl').click()"); time.sleep(2)
    print("nodes", js("document.querySelectorAll('.fw-node').length"))
    # click the first node's body via real mouse
    rect=js("(()=>{const r=document.querySelector('.fw-node').getBoundingClientRect();return {x:r.left+80,y:r.top+20}})()")
    if rect:
        cmd("Input.dispatchMouseEvent",type="mousePressed",x=rect["x"],y=rect["y"],button="left",clickCount=1)
        cmd("Input.dispatchMouseEvent",type="mouseReleased",x=rect["x"],y=rect["y"],button="left",clickCount=1)
        time.sleep(1)
    print("inspector", js("JSON.stringify({sel:window.__luxe.S.selected||null, fields:document.querySelectorAll('#fw-inspector [data-cfg]').length, model:!!document.querySelector('#fw-inspector [data-field=model]'), text:document.querySelector('#fw-inspector')?.innerText.slice(0,120)})"))
    # save
    js("document.querySelector('#fw-save').click()"); time.sleep(3)
    print("saved", js("JSON.stringify({dirty:window.LuxeFlow.workflow&&window.LuxeFlow.workflow.updated, saved:document.querySelector('#fw-saved')?.innerText, toast:document.querySelector('.toast')?.innerText})"))
    print("list", js("fetch('/api/workflows?repo='+window.__luxe.S.repo).then(r=>r.json()).then(d=>JSON.stringify(d))"))
    print("net", net)
    print("logs", logs[-5:])
finally: p.kill()

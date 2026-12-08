"""Docker read-only integration: contexts, containers, stats, logs, grouped by Compose project.

Mutations (start/stop/restart) require an explicit confirmation from the UI. No `docker rm` of user
resources, no image deletion, no volume deletion.
"""
import json

from .. import common as C


class Invalid(ValueError):
    pass


def _docker(*args, timeout=30):
    if not C.which("docker"):
        raise Invalid("Docker isn't installed")
    return C.run(["docker", *args], timeout=timeout)


def status():
    if not C.which("docker"):
        return {"available": False, "why": "Docker isn't installed"}
    cp = _docker("version", "--format", "{{.Server.Version}}", timeout=15)
    if cp.returncode:
        return {"available": False, "why": "Docker isn't running"}
    return {"available": True, "version": cp.stdout.strip()}


def containers(all=True):
    args = ["ps", "--format", "{{json .}}"] + (["-a"] if all else [])
    cp = _docker(*args, timeout=20)
    if cp.returncode:
        raise Invalid((cp.stderr or cp.stdout or "docker ps failed")[-300:])
    out = []
    for line in cp.stdout.splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        labels = {}
        for pair in (d.get("Labels") or "").split(","):
            if "=" in pair:
                k, v = pair.split("=", 1)
                labels[k] = v
        out.append({"id": d.get("ID"), "name": d.get("Names"), "image": d.get("Image"),
                    "state": d.get("State"), "status": d.get("Status"), "ports": d.get("Ports"),
                    "project": labels.get("com.docker.compose.project", ""),
                    "service": labels.get("com.docker.compose.service", ""),
                    "working_dir": labels.get("com.docker.compose.project.working_dir", "")})
    return {"containers": out, "count": len(out)}


def stats():
    cp = _docker("stats", "--no-stream", "--format", "{{json .}}", timeout=25)
    if cp.returncode:
        return {"stats": []}
    out = []
    for line in cp.stdout.splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        out.append({"name": d.get("Name"), "cpu": d.get("CPUPerc"), "memory": d.get("MemUsage"),
                    "memory_pct": d.get("MemPerc"), "net": d.get("NetIO"), "block": d.get("BlockIO")})
    return {"stats": out}


def logs(name, tail=100):
    cp = _docker("logs", "--tail", str(max(1, min(int(tail or 100), 1000))), str(name), timeout=30)
    if cp.returncode:
        raise Invalid((cp.stderr or cp.stdout or "couldn't read logs")[-300:])
    return {"lines": (cp.stdout or "").splitlines(), "name": name}


def action(name, what, confirmed=False):
    if what not in ("start", "stop", "restart"):
        raise Invalid("unsupported Docker action")
    if not confirmed:
        raise Invalid("confirmation required")
    cp = _docker(what, str(name), timeout=60)
    if cp.returncode:
        raise Invalid((cp.stderr or cp.stdout or "docker %s failed" % what)[-300:])
    return {"ok": True, "name": name, "action": what}

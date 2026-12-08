"""Vercel read-only integration: deployments matched to a Git commit SHA.

Token lives in macOS Keychain. No environment-variable access and no deployment mutations.
"""
import json
import urllib.error
import urllib.parse
import urllib.request

from .. import common as C

API = "https://api.vercel.com"


class Invalid(ValueError):
    pass


def _token():
    from . import secrets
    return secrets.get_secret("vercel-token")


def status():
    return {"configured": bool(_token()), "has_token": bool(_token())}


def save_token(token):
    token = str(token or "").strip()
    if not token:
        raise Invalid("paste a Vercel token")
    from . import secrets
    secrets.set_secret("vercel-token", token)
    return status()


def _get(path, params=None):
    token = _token()
    if not token:
        raise Invalid("Vercel token isn't in Keychain")
    url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token,
                                               "User-Agent": "lfg-desktop/%s" % C.VERSION})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Invalid("Vercel token was refused") from None
        raise Invalid("Vercel request failed (%d)" % e.code) from None
    except (urllib.error.URLError, ValueError, OSError):
        raise Invalid("Vercel isn't reachable") from None


def deployments(project="", sha="", limit=10):
    params = {"limit": max(1, min(int(limit or 10), 50))}
    if project:
        params["projectId"] = project
    if sha:
        params["meta-githubCommitSha"] = sha
    d = _get("/v6/deployments", params)
    out = []
    for x in d.get("deployments") or []:
        meta = x.get("meta") or {}
        out.append({"id": x.get("uid"), "url": x.get("url"), "state": x.get("state"),
                    "target": x.get("target"), "created": x.get("created"),
                    "sha": meta.get("githubCommitSha") or "",
                    "branch": meta.get("githubCommitRef") or "",
                    "message": meta.get("githubCommitMessage") or "",
                    "project": x.get("name")})
    return {"deployments": out, "count": len(out)}


def deployment_for_sha(sha, project=""):
    if not sha:
        return {"found": False}
    d = deployments(project=project, sha=sha, limit=5)
    return {"found": bool(d["deployments"]), "deployments": d["deployments"]}

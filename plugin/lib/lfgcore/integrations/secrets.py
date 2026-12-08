"""Secrets for LFG Desktop integrations: macOS Keychain only, never config files or exports.

Uses the `security` CLI with arguments (no shell). Values are never logged. On non-macOS systems the
functions report unavailable rather than falling back to a plaintext file.
"""
import subprocess
import sys

from .. import common as C

SERVICE = "lfg-desktop"


class Invalid(ValueError):
    pass


def available():
    return sys.platform == "darwin" and bool(C.which("security"))


def _run(args, input_text=None):
    if not available():
        raise Invalid("macOS Keychain is required for integration secrets")
    try:
        return subprocess.run(["/usr/bin/security"] + args, input=input_text, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        raise Invalid("Keychain error") from None


def _quote(s):
    """Quote one value for `security -i`'s command reader: no shell, no argv exposure."""
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").replace("\r", " ") + '"'


def set_secret(account, value):
    account = str(account or "").strip()
    value = str(value or "")
    if not account or not value:
        raise Invalid("account and value are required")
    if len(account) > 200 or len(value) > 20000:
        raise Invalid("that secret is too large")
    # `security -i` reads commands from stdin, so the secret never appears in process arguments.
    command = "add-generic-password -a %s -s %s -U -w %s\n" % (
        _quote(account), _quote(SERVICE), _quote(value))
    cp = _run(["-i"], input_text=command)
    if cp.returncode:
        raise Invalid("couldn't save to Keychain")
    return {"saved": True, "account": account}


def get_secret(account):
    cp = _run(["find-generic-password", "-a", str(account or ""), "-s", SERVICE, "-w"])
    if cp.returncode:
        return ""
    return cp.stdout.rstrip("\n")


def has_secret(account):
    return bool(get_secret(account))


def delete_secret(account):
    cp = _run(["delete-generic-password", "-a", str(account or ""), "-s", SERVICE])
    if cp.returncode and "could not be found" not in (cp.stderr or "").lower():
        raise Invalid("couldn't remove it from Keychain")
    return {"deleted": True, "account": account}


def accounts():
    return {"service": SERVICE, "available": available()}

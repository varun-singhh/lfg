"""Local integrations for LFG Desktop. Each provider is read-first and optional.

No LFG server is involved. Credentials stay in macOS Keychain (integrations/secrets.py). Every external
write is an explicit, confirmed action from the UI; reads can happen while the app is open.
"""
from . import docker, github, issues, share, vercel  # noqa: F401

__all__ = ["docker", "github", "issues", "share", "vercel"]

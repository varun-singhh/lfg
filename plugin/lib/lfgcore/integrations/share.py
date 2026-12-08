"""Manual Slack/Teams share payloads. Nothing is posted automatically."""
import urllib.parse

from .. import brain as B


class Invalid(ValueError):
    pass


def payload(item, channel="slack"):
    if not item:
        raise Invalid("knowledge item not found")
    if item.get("scope") == "personal":
        raise Invalid("personal knowledge can't be shared")
    text = "*%s*" % item.get("statement", "")
    if item.get("rationale"):
        text += "\n\n" + item["rationale"]
    meta = [item.get("type"), item.get("confidence"), item.get("scope")]
    if item.get("source"):
        meta.append(item["source"])
    text += "\n\n" + " · ".join(x for x in meta if x)
    if channel == "teams":
        url = "https://teams.microsoft.com/l/chat/0/0?users=&message=" + urllib.parse.quote(text)
    else:
        url = "https://slack.com/app_redirect?"
    return {"channel": channel, "text": text, "url": url,
            "note": "Opens your app with the text; you choose the channel and press send."}


def decision_text(item_id):
    return B.card(item_id)["text"]

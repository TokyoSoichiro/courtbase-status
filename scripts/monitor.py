"""Probe Courtbase from GitHub infrastructure, recording statuses without response bodies."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
import json
import time
from urllib.request import Request, urlopen

ORIGIN = "https://courtbase-softtennis.s1rt.chatgpt.site"
SERVICES = {"live": ("/live", "pb-root"), "admin": ("/admin", "cb-app"), "database": ("/api/health", None)}
HISTORY = Path(__file__).resolve().parents[1] / "public" / "history.json"
JST = timezone(timedelta(hours=9))

def probe(service):
    path, marker = SERVICES[service]
    for attempt in range(2):
        try:
            request = Request(ORIGIN + path, headers={"User-Agent": "Courtbase-availability-monitor/1.0", "Cache-Control": "no-cache"})
            with urlopen(request, timeout=15) as response:
                if response.status != 200 or not response.geturl().startswith(ORIGIN + "/"):
                    raise ValueError("unexpected response")
                if marker is None:
                    value = json.load(response)
                    if value.get("service") != "courtbase" or value.get("database") != "ok":
                        raise ValueError("database unavailable")
                elif marker.encode() not in response.read(262144):
                    raise ValueError("page marker missing")
                return service,"ok"
        except Exception:
            if attempt == 0:
                time.sleep(3)
    return service,"down"

def record(history, now, services):
    at = now.astimezone(timezone.utc).isoformat(timespec="seconds")
    date = now.astimezone(JST).date()
    earliest = (date-timedelta(days=89)).isoformat()
    if not history.get("startedAt"):
        history["startedAt"] = at
    sample = history["days"].setdefault(date.isoformat(), {})
    for name, status in services.items():
        counts = sample.setdefault(name, {"ok":0,"down":0})
        counts[status] += 1
        active = next((x for x in history["incidents"] if x["service"]==name and not x["resolvedAt"]), None)
        if status == "down" and active is None:
            history["incidents"].append({"service":name,"startedAt":at,"resolvedAt":None})
        if status == "ok" and active:
            active["resolvedAt"] = at
    history["days"] = {d:v for d,v in history["days"].items() if d>=earliest}
    history["incidents"] = [i for i in history["incidents"] if not i["resolvedAt"] or datetime.fromisoformat(i["resolvedAt"]).astimezone(JST).date().isoformat()>=earliest]
    history["last"] = {"at":at,"services":services}
    return history

if __name__ == "__main__":
    history = json.loads(HISTORY.read_text())
    with ThreadPoolExecutor(max_workers=3) as executor:
        services = dict(executor.map(probe, SERVICES))
    record(history, datetime.now(timezone.utc), services)
    HISTORY.write_text(json.dumps(history, ensure_ascii=False, indent=2)+"\n")
    print(" | ".join(f"{k} {v}" for k,v in services.items()))

"""Probe Courtbase from GitHub infrastructure, recording statuses without response bodies."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
import json
import subprocess
import tempfile
import time

ORIGIN = "https://courtbase-softtennis.s1rt.chatgpt.site"
SERVICES = {"live": ("/live", "pb-root"), "admin": ("/admin", "cb-app"), "database": ("/api/health", None)}
HISTORY = Path(__file__).resolve().parents[1] / "public" / "history.json"
JST = timezone(timedelta(hours=9))

def classify(code, headers, body, marker):
    if any(key.strip().lower() == b"cf-mitigated" and value.strip().lower() == b"challenge"
           for key, _, value in (line.partition(b":") for line in headers.splitlines())):
        return "unknown"
    if code in (404, 410) or 500 <= code <= 599:
        return "down"
    if code != 200:
        return "unknown"
    if marker is not None:
        return "ok" if marker.encode() in body else "unknown"
    try:
        value = json.loads(body)
    except (ValueError, UnicodeError):
        return "unknown"
    if not isinstance(value, dict) or value.get("service") != "courtbase" or "database" not in value:
        return "unknown"
    return "ok" if value["database"] == "ok" else "down"

def check(path, marker):
    with tempfile.TemporaryDirectory() as directory:
        headers = Path(directory, "headers")
        body = Path(directory, "body")
        try:
            result = subprocess.run([
                "curl", "--silent", "--show-error", "--max-time", "15",
                "--dump-header", str(headers), "--output", str(body),
                "--write-out", "%{http_code}", ORIGIN + path,
            ], capture_output=True, timeout=20, check=True)
            with body.open("rb") as stream:
                return classify(int(result.stdout), headers.read_bytes(), stream.read(262144), marker)
        except (OSError, ValueError, subprocess.SubprocessError):
            return "unknown"

def probe(service):
    path, marker = SERVICES[service]
    status = check(path, marker)
    if status == "down":
        time.sleep(3)
        status = check(path, marker)
    return service, status

def record(history, now, services):
    at = now.astimezone(timezone.utc).isoformat(timespec="seconds")
    date = now.astimezone(JST).date()
    earliest = (date-timedelta(days=89)).isoformat()
    if not history.get("startedAt"):
        history["startedAt"] = at
    sample = history["days"].setdefault(date.isoformat(), {})
    for name, status in services.items():
        counts = sample.setdefault(name, {"ok":0,"down":0})
        counts[status] = counts.get(status, 0) + 1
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

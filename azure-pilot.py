"""Stage 2. Use --preview for offline validation, --run for six Azure requests."""
import argparse
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import time

parser = argparse.ArgumentParser(description=__doc__)
mode = parser.add_mutually_exclusive_group(required=True)
mode.add_argument("--preview", action="store_true")
mode.add_argument("--run", action="store_true")
args = parser.parse_args()
corpus = Path(__file__).with_name("Пилот-Azure-контрольные-примеры.md").read_text()
rows = re.findall(r"^\| (\d{2}) \| ([^|]+?) \|", corpus, re.M)
if [i for i, _ in rows] != [f"{n:02}" for n in range(1, 15)]:
    raise SystemExit("Expected IDs 01 through 14")
single = [rows[8]]
plan = [single, rows, rows, single, single, rows]
print("Planned requests:", len(plan), "source characters:",
      sum(len(src) for batch in plan for _, src in batch), flush=True)
if args.preview:
    raise SystemExit(0)

key = os.environ.get("AZURE_TRANSLATOR_KEY", "").strip()
if not key:
    result = subprocess.run(["security", "find-generic-password", "-s",
                             "JRT-Azure-Translator", "-w"], capture_output=True, text=True)
    key = result.stdout.strip() if result.returncode == 0 else ""
if not key:
    raise SystemExit("Azure Translator key unavailable")
headers = {"Content-Type": "application/json", "Ocp-Apim-Subscription-Key": key}
region = os.environ.get("AZURE_TRANSLATOR_REGION", "").strip()
if region and region.lower() != "global":
    headers["Ocp-Apim-Subscription-Region"] = region
connection = http.client.HTTPSConnection("api.cognitive.microsofttranslator.com", timeout=25)
for batch in plan:
    body = json.dumps([{"Text": src} for _, src in batch], ensure_ascii=False).encode()
    start = time.perf_counter()
    connection.request("POST", "/translate?api-version=3.0&from=ja&to=ru", body, headers)
    response = connection.getresponse()
    raw = response.read()
    elapsed = round((time.perf_counter() - start) * 1000)
    print("Items:", len(batch), "ms:", elapsed, "HTTP:", response.status,
          "metered characters:", response.getheader("X-metered-usage"), flush=True)
    if response.status != 200:
        try:
            print("Azure error code:", json.loads(raw)["error"]["code"])
        except (ValueError, KeyError, TypeError):
            pass
        raise SystemExit("Stopped without retry")
    data = json.loads(raw)
    if not isinstance(data, list) or len(data) != len(batch):
        raise SystemExit("Incomplete batch")
    for (i, _), item in zip(batch, data):
        ru = next((t["text"] for t in item["translations"] if t.get("to") == "ru"), "")
        if not ru.strip():
            raise SystemExit("Missing translation for " + i)
        print(i, ru)
connection.close()

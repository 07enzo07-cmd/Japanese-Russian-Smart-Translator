"""Preview offline by default. --run uses the user's free-project GEMINI_API_KEY."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import random
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parent
PROMPT = ("Переведи поле jp с японского на естественный русский. Поле ctx — справочный "
          "контекст того же сайта. Сохрани факты, условия, имена и числа. Не добавляй "
          "сведений из контекста. Каждый объект независим. Верни JSON-массив объектов "
          "с полями id и ru, один на каждый вход.")
def validate(items, batch):
    if not isinstance(items, list) or len(items) != len(batch):
        raise ValueError("Неполный пакет")
    answers = {}
    for item in items:
        key, ru = item["id"], item["ru"]
        if type(key) is not int or key in answers or not isinstance(ru, str) or not ru.strip():
            raise ValueError("Некорректный ID или перевод")
        answers[key] = ru.strip()
    if set(answers) != {r["id"] for r in batch}:
        raise ValueError("Ответ содержит другие ID")
    return answers

def request(batch, key, model):
    payload = [{"id": r["id"], "jp": r["jp"], "ctx": r["ctx"]} for r in batch]
    body = {"systemInstruction": {"parts": [{"text": PROMPT}]},
            "contents": [{"parts": [{"text": json.dumps(payload, ensure_ascii=False)}]}],
            "generationConfig": {"responseMimeType": "application/json"}}
    conn = http.client.HTTPSConnection("generativelanguage.googleapis.com", timeout=65)
    start = time.monotonic()
    try:
        conn.request("POST", f"/v1beta/models/{model}:generateContent",
                     json.dumps(body).encode(), {"Content-Type": "application/json", "x-goog-api-key": key})
        response = conn.getresponse()
        if response.status != 200:
            raise SystemExit(f"Gemini HTTP {response.status}. Прогон остановлен, без автоповтора.")
        data = json.loads(response.read())
    finally:
        conn.close()
    candidate = data["candidates"][0]
    if candidate.get("finishReason") != "STOP":
        raise ValueError("Ответ не завершён")
    output = "".join(p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought"))
    return {"answers": validate(json.loads(output), batch), "usage": data.get("usageMetadata", {}),
            "ms": round(1000 * (time.monotonic() - start))}

def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    tmp.replace(path)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true")
    parser.add_argument("--model", default="gemini-3.5-flash-lite")
    args = parser.parse_args()
    if not re.fullmatch(r"gemini-[a-zA-Z0-9.-]+", args.model):
        parser.error("Недопустимое имя модели")
    raw = (ROOT / "corpus.json").read_bytes()
    rows = json.loads(raw)
    assert [r["id"] for r in rows] == list(range(1, 61))
    batches = [rows[i:i+10] for i in range(0,len(rows),10)]
    print(f"{len(rows)} фрагментов, {len(batches)} пакетов по 10, модель {args.model}.")
    if not args.run:
        return
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        lookup = subprocess.run(["security", "find-generic-password", "-s", "JRT-Gemini", "-w"],
                                capture_output=True, text=True)
        key = lookup.stdout.strip() if lookup.returncode == 0 else ""
    if not key:
        raise SystemExit("Нужна запись JRT-Gemini или GEMINI_API_KEY бесплатного проекта.")
    ident = hashlib.sha256(raw + PROMPT.encode()).hexdigest()[:12]
    folder = ROOT / f"results-{args.model}-{ident}"
    folder.mkdir(exist_ok=True)
    records = {}
    for i, batch in enumerate(batches):
        path = folder / f"batch-{i+1}.json"
        if not path.exists():
            result = request(batch, key, args.model)
            save(path, result)
            if i+1 < len(batches):
                time.sleep(7)
        records.update(json.loads(path.read_text())["answers"])
    if (folder / "blind.json").exists():
        return
    blind, order = [], {}
    rng = random.SystemRandom()
    for r in rows:
        answers = [("Azure", r["azure"]), ("Gemini", records[str(r["id"])])]
        rng.shuffle(answers)
        blind.append({k:r[k] for k in ("id","jp","ctx")} | {"variants":[v for _,v in answers]})
        order[r["id"]] = [m for m,_ in answers]
    save(folder / "order.json", order)
    save(folder / "blind.json", blind)

if __name__ == "__main__":
    main()

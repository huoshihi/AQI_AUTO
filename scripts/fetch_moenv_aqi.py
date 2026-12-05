#!/usr/bin/env python3
"""
Fetch live Taiwan MOENV air quality data (aqx_p_432) once per run,
compute 3-way Leave-One-Out Cross-Validation (LOOCV) metrics for
Standard IDW, Wind-Aware IDW, and Ordinary Kriging, and write:
  1. docs/data/stations.json       (84 official MOENV stations + 3-way LOOCV)
  2. docs/data/micro_sensors.json  (~250-450 free Civil IoT EPAIoT micro-sensors)

Zero third-party dependencies (Python 3 standard library only).
"""

import concurrent.futures
import json
import math
import os
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

EARTH_RADIUS_KM = 6371.0
DEFAULT_KRIGING_RANGE_KM = 65.0
TAIPEI_TZ = timezone(timedelta(hours=8))
REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_PATH = REPO_ROOT / "docs" / "data" / "stations.json"
DEFAULT_MICRO_PATH = REPO_ROOT / "docs" / "data" / "micro_sensors.json"
LOCAL_SECRETS_PATH = REPO_ROOT / "AQI_AUTO" / "AppSettings.Secrets.config"


def get_status(aqi: float) -> str:
    if aqi <= 50:
        return "良好"
    if aqi <= 100:
        return "普通"
    if aqi <= 150:
        return "對敏感族群不健康"
    if aqi <= 200:
        return "對所有族群不健康"
    if aqi <= 300:
        return "非常不健康"
    return "危害"


def get_color(aqi: float) -> str:
    if aqi <= 50:
        return "#16a34a"
    if aqi <= 100:
        return "#eab308"
    if aqi <= 150:
        return "#f97316"
    if aqi <= 200:
        return "#dc2626"
    if aqi <= 300:
        return "#7e22ce"
    return "#7f1d1d"


def get_pm25_color(pm25: float) -> str:
    if pm25 <= 15.4:
        return "#16a34a"
    if pm25 <= 35.4:
        return "#eab308"
    if pm25 <= 54.4:
        return "#f97316"
    if pm25 <= 150.4:
        return "#dc2626"
    if pm25 <= 250.4:
        return "#7e22ce"
    return "#7f1d1d"


def get_health_advice(aqi: float) -> str:
    if aqi <= 50:
        return "空氣品質良好，污染程度低或無污染，適合各類戶外活動與運動。"
    if aqi <= 100:
        return "空氣品質普通；極少數極敏感族群建議留意身體狀況，一般民眾可正常戶外活動。"
    if aqi <= 150:
        return "對敏感族群（孩童、長者、氣喘或心血管疾病患者）不健康，建議減少長時間劇烈戶外活動並配戴口罩。"
    if aqi <= 200:
        return "對所有族群不健康，建議減少戶外活動、外出配戴口罩，室內可開啟空氣清淨機。"
    if aqi <= 300:
        return "空氣品質非常不健康，應儘量避免外出並緊閉門窗，敏感族群請留在室內。"
    return "危害等級！全體民眾皆應避免戶外活動，必要外出務必做好完整呼吸防護。"


def get_wind_direction_text(degrees):
    if degrees is None:
        return "無資料"
    norm = ((degrees % 360.0) + 360.0) % 360.0
    dirs = ["北風", "東北風", "東風", "東南風", "南風", "西南風", "西風", "西北風"]
    idx = int(round(norm / 45.0)) % 8
    return dirs[idx]


def parse_nullable_float(val):
    if val is None:
        return None
    s = str(val).strip()
    if not s or s == "-" or s.upper() == "ND":
        return None
    try:
        num = float(s)
        if math.isnan(num) or math.isinf(num):
            return None
        return num
    except ValueError:
        return None


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)
    a = (
        math.sin(d_lat / 2.0) ** 2
        + math.cos(r_lat1) * math.cos(r_lat2) * math.sin(d_lng / 2.0) ** 2
    )
    return EARTH_RADIUS_KM * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def bearing_degrees(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)
    d_lng = math.radians(lng2 - lng1)
    y = math.sin(d_lng) * math.cos(r_lat2)
    x = math.cos(r_lat1) * math.sin(r_lat2) - math.sin(r_lat1) * math.cos(r_lat2) * math.cos(d_lng)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def spherical_variogram(dist_km: float, nugget: float, partial_sill: float, range_km: float) -> float:
    if dist_km <= 1e-6:
        return 0.0
    if dist_km >= range_km:
        return nugget + partial_sill
    r = dist_km / range_km
    return nugget + partial_sill * (1.5 * r - 0.5 * r * r * r)


def solve_linear_system(mat: list, rhs: list):
    n = len(rhs)
    a = [row[:] + [rhs[i]] for i, row in enumerate(mat)]

    for col in range(n):
        pivot_row = col
        max_val = abs(a[col][col])
        for row in range(col + 1, n):
            v = abs(a[row][col])
            if v > max_val:
                max_val = v
                pivot_row = row
        if max_val < 1e-12:
            return None
        if pivot_row != col:
            a[col], a[pivot_row] = a[pivot_row], a[col]

        pivot = a[col][col]
        for row in range(col + 1, n):
            factor = a[row][col] / pivot
            if abs(factor) < 1e-15:
                continue
            for j in range(col, n + 1):
                a[row][j] -= factor * a[col][j]

    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        s = a[i][n]
        for j in range(i + 1, n):
            s -= a[i][j] * x[j]
        x[i] = s / a[i][i]
    return x


def compute_station_variance(stations: list) -> float:
    if len(stations) < 2:
        return 200.0
    mean = sum(s["aqi"] for s in stations) / len(stations)
    var = sum((s["aqi"] - mean) ** 2 for s in stations) / (len(stations) - 1)
    return max(25.0, var)


def predict_aqi(lat: float, lng: float, stations: list, mode: str = "wind_idw", k: int = 4, power: float = 2.0, sill: float = 200.0) -> float:
    scored = [(haversine_km(lat, lng, st["latitude"], st["longitude"]), st) for st in stations]
    scored.sort(key=lambda x: x[0])
    nearest = scored[: min(k, len(scored))]

    if mode == "kriging" and len(nearest) >= 2:
        m = len(nearest)
        nugget = sill * 0.15
        partial_sill = sill * 0.85
        dim = m + 1
        mat = [[0.0] * dim for _ in range(dim)]
        rhs = [0.0] * dim
        for i in range(m):
            si = nearest[i][1]
            for j in range(m):
                if i != j:
                    sj = nearest[j][1]
                    hij = haversine_km(si["latitude"], si["longitude"], sj["latitude"], sj["longitude"])
                    mat[i][j] = spherical_variogram(hij, nugget, partial_sill, DEFAULT_KRIGING_RANGE_KM)
            mat[i][m] = 1.0
            mat[m][i] = 1.0
            rhs[i] = spherical_variogram(nearest[i][0], nugget, partial_sill, DEFAULT_KRIGING_RANGE_KM)
        rhs[m] = 1.0
        sol = solve_linear_system(mat, rhs)
        if sol is not None:
            est = sum(sol[i] * nearest[i][1]["aqi"] for i in range(m))
            return max(0.0, est)

    w_sum = 0.0
    val_sum = 0.0
    for d, st in nearest:
        safe_d = max(d, 0.05)
        w = 1.0 / (safe_d ** power)
        if mode == "wind_idw":
            ws = st["windSpeed"]
            wd = st["windDirection"]
            if ws is not None and wd is not None and ws > 0.1:
                transport_dir = (wd + 180.0) % 360.0
                b = bearing_degrees(st["latitude"], st["longitude"], lat, lng)
                cos_align = math.cos(math.radians(b - transport_dir))
                speed_scale = min(ws / 5.0, 1.0)
                w *= 1.0 + 0.45 * speed_scale * cos_align
        w_sum += w
        val_sum += w * st["aqi"]

    return val_sum / w_sum if w_sum > 0 else 0.0


def run_loocv(stations: list, k: int = 4, power: float = 2.0) -> dict:
    n = len(stations)
    if n < 4:
        return {
            "evaluatedStations": 0,
            "idwMae": 0.0,
            "idwRmse": 0.0,
            "windIdwMae": 0.0,
            "windIdwRmse": 0.0,
            "krigingMae": 0.0,
            "krigingRmse": 0.0,
            "betterMethod": "wind_idw",
        }

    sill = compute_station_variance(stations)
    idw_abs = idw_sq = 0.0
    wind_abs = wind_sq = 0.0
    krig_abs = krig_sq = 0.0

    for i, target in enumerate(stations):
        others = stations[:i] + stations[i + 1 :]
        idw_pred = predict_aqi(target["latitude"], target["longitude"], others, "idw", k, power, sill)
        wind_pred = predict_aqi(target["latitude"], target["longitude"], others, "wind_idw", k, power, sill)
        krig_pred = predict_aqi(target["latitude"], target["longitude"], others, "kriging", max(k, 6), power, sill)

        idw_err = abs(idw_pred - target["aqi"])
        wind_err = abs(wind_pred - target["aqi"])
        krig_err = abs(krig_pred - target["aqi"])

        idw_abs += idw_err
        idw_sq += idw_err * idw_err
        wind_abs += wind_err
        wind_sq += wind_err * wind_err
        krig_abs += krig_err
        krig_sq += krig_err * krig_err

    idw_mae = round(idw_abs / n, 2)
    idw_rmse = round(math.sqrt(idw_sq / n), 2)
    wind_mae = round(wind_abs / n, 2)
    wind_rmse = round(math.sqrt(wind_sq / n), 2)
    krig_mae = round(krig_abs / n, 2)
    krig_rmse = round(math.sqrt(krig_sq / n), 2)

    candidates = [("wind_idw", wind_mae), ("idw", idw_mae), ("kriging", krig_mae)]
    better = min(candidates, key=lambda x: x[1])[0]

    return {
        "evaluatedStations": n,
        "idwMae": idw_mae,
        "idwRmse": idw_rmse,
        "windIdwMae": wind_mae,
        "windIdwRmse": wind_rmse,
        "krigingMae": krig_mae,
        "krigingRmse": krig_rmse,
        "betterMethod": better,
    }


def resolve_api_key() -> str:
    env_key = os.environ.get("MOENV_API_KEY", "").strip()
    if env_key:
        return env_key

    if LOCAL_SECRETS_PATH.exists():
        try:
            tree = ET.parse(LOCAL_SECRETS_PATH)
            for elem in tree.getroot().findall("add"):
                if elem.attrib.get("key") == "MoenvApiKey":
                    val = elem.attrib.get("value", "").strip()
                    if val and val != "YOUR_MOENV_API_KEY":
                        return val
        except Exception:
            pass
    return ""


def fetch_and_parse(api_key: str) -> list:
    url = (
        "https://data.moenv.gov.tw/api/v2/aqx_p_432?api_key="
        + urllib.parse.quote(api_key)
        + "&limit=1000&format=JSON"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "AQI_AUTO-Updater/3.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")

    data = json.loads(raw)
    records = data if isinstance(data, list) else data.get("records", [])

    stations = []
    seen = set()

    for item in records:
        lat = parse_nullable_float(item.get("latitude"))
        lng = parse_nullable_float(item.get("longitude"))
        aqi = parse_nullable_float(item.get("aqi"))
        if lat is None or lng is None or aqi is None:
            continue
        if not (20.0 <= lat <= 27.0 and 117.0 <= lng <= 123.5):
            continue

        site_name = str(item.get("sitename") or "").strip()
        if not site_name or site_name.lower() in seen:
            continue
        seen.add(site_name.lower())

        wind_speed = parse_nullable_float(item.get("wind_speed"))
        wind_dir = parse_nullable_float(item.get("wind_direc"))
        status = str(item.get("status") or "").strip() or get_status(aqi)

        stations.append(
            {
                "siteId": str(item.get("siteid") or "").strip(),
                "siteName": site_name,
                "county": str(item.get("county") or "").strip(),
                "latitude": lat,
                "longitude": lng,
                "aqi": round(aqi, 1),
                "status": status,
                "pollutant": str(item.get("pollutant") or "").strip(),
                "color": get_color(aqi),
                "healthAdvice": get_health_advice(aqi),
                "pm25": parse_nullable_float(item.get("pm2.5")),
                "pm25Avg": parse_nullable_float(item.get("pm2.5_avg")),
                "pm10": parse_nullable_float(item.get("pm10")),
                "pm10Avg": parse_nullable_float(item.get("pm10_avg")),
                "o3": parse_nullable_float(item.get("o3")),
                "o3_8hr": parse_nullable_float(item.get("o3_8hr")),
                "no2": parse_nullable_float(item.get("no2")),
                "so2": parse_nullable_float(item.get("so2")),
                "co": parse_nullable_float(item.get("co")),
                "windSpeed": wind_speed,
                "windDirection": wind_dir,
                "windDirectionText": get_wind_direction_text(wind_dir),
                "publishTime": str(item.get("publishtime") or "").strip(),
            }
        )

    stations.sort(key=lambda s: (s["county"], s["siteName"]))
    return stations


def fetch_epaiot_slice(skip: int) -> list:
    url = (
        f"https://sta.colife.org.tw/STA_AirQuality_EPAIoT/v1.0/Datastreams"
        f"?%24top=28&%24skip={skip}&%24filter=name%20eq%20%27PM2.5%27"
        f"&%24expand=Thing(%24select=name,properties),Thing/Locations(%24select=location),"
        f"Observations(%24top=1;%24orderby=phenomenonTime%20desc;%24select=result,phenomenonTime)"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AQI_AUTO-Updater/3.0"})
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read().decode("utf-8"))
        return d.get("value", [])
    except Exception:
        return []


def fetch_micro_sensors() -> dict:
    """Fetch free, live Taiwan Civil IoT micro-sensors (EPAIoT) strided across all counties."""
    skips = list(range(0, 10800, 600))  # 18 strided slices spanning all ~10,983 sensors
    raw_items = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for batch in ex.map(fetch_epaiot_slice, skips):
            raw_items.extend(batch)

    cutoff_utc = datetime.now(timezone.utc) - timedelta(hours=12)
    grid_seen = set()
    sensors = []

    for item in raw_items:
        obs_list = item.get("Observations") or []
        if not obs_list:
            continue
        pm25 = parse_nullable_float(obs_list[0].get("result"))
        if pm25 is None or not (0.0 < pm25 <= 250.0):
            continue

        ts_str = str(obs_list[0].get("phenomenonTime") or "")
        if ts_str:
            try:
                obs_dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                if obs_dt < cutoff_utc:
                    continue
                local_ts = obs_dt.astimezone(TAIPEI_TZ).strftime("%Y/%m/%d %H:%M")
            except Exception:
                local_ts = ts_str
        else:
            local_ts = ""

        thing = item.get("Thing") or {}
        locs = thing.get("Locations") or []
        if not locs:
            continue
        coords = (locs[0].get("location") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        lng = parse_nullable_float(coords[0])
        lat = parse_nullable_float(coords[1])
        if lat is None or lng is None or not (21.5 <= lat <= 26.5 and 118.0 <= lng <= 122.5):
            continue

        # ~1.5 km grid thinning so dots cover all Taiwan evenly without overlapping clutter
        cell_key = (int(round(lat / 0.015)), int(round(lng / 0.015)))
        if cell_key in grid_seen:
            continue
        grid_seen.add(cell_key)

        props = thing.get("properties") or {}
        name = str(props.get("stationName") or thing.get("name") or "微型感測器").strip()

        sensors.append(
            {
                "id": str(item.get("@iot.id") or ""),
                "name": name,
                "city": str(props.get("city") or "").strip(),
                "township": str(props.get("township") or "").strip(),
                "latitude": round(lat, 5),
                "longitude": round(lng, 5),
                "pm25": round(pm25, 1),
                "color": get_pm25_color(pm25),
                "time": local_ts,
            }
        )

    return {
        "source": "民生公共物聯網・環境部智慧城鄉微型感測器（免費公開）",
        "sensorCount": len(sensors),
        "fetchedAt": datetime.now(TAIPEI_TZ).strftime("%Y/%m/%d %H:%M:%S (UTC+8)"),
        "sensors": sensors,
    }


def write_json_atomic(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".json.tmp")
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    tmp_path.replace(path)


def main() -> int:
    api_key = resolve_api_key()
    if not api_key:
        print("ERROR: Missing MOENV_API_KEY environment variable.", file=sys.stderr)
        return 1

    output_path = Path(os.environ.get("AQI_OUTPUT_PATH", str(DEFAULT_OUTPUT_PATH)))
    micro_path = Path(os.environ.get("AQI_MICRO_OUTPUT_PATH", str(DEFAULT_MICRO_PATH)))

    stations = fetch_and_parse(api_key)
    if not stations:
        print("ERROR: No valid MOENV stations returned; refusing to overwrite snapshot.", file=sys.stderr)
        return 2

    publish_times = [s["publishTime"] for s in stations if s["publishTime"]]
    latest_publish = max(publish_times) if publish_times else datetime.now(TAIPEI_TZ).strftime("%Y/%m/%d %H:00:00")
    validation = run_loocv(stations, k=4, power=2.0)

    payload = {
        "stations": stations,
        "stationCount": len(stations),
        "publishTime": latest_publish,
        "fetchedAt": datetime.now(TAIPEI_TZ).strftime("%Y/%m/%d %H:%M:%S (UTC+8)"),
        "fromCache": False,
        "source": "MOENV aqx_p_432 (Hourly Snapshot)",
        "validation": validation,
        "errorMessage": None,
    }

    write_json_atomic(output_path, payload)
    print(
        f"Updated {output_path}: {len(stations)} stations, publishTime={latest_publish}, "
        f"LOOCV Wind-IDW MAE={validation['windIdwMae']}, IDW MAE={validation['idwMae']}, "
        f"Kriging MAE={validation['krigingMae']} (best={validation['betterMethod']})"
    )

    # Fetch free Civil IoT micro-sensors (non-fatal if temporarily unreachable)
    try:
        micro_payload = fetch_micro_sensors()
        if micro_payload["sensorCount"] > 0:
            write_json_atomic(micro_path, micro_payload)
            print(f"Updated {micro_path}: {micro_payload['sensorCount']} live micro-sensors.")
        else:
            print("WARN: No fresh micro-sensors fetched; keeping existing micro_sensors.json.")
    except Exception as ex:
        print(f"WARN: Micro-sensor fetch failed (non-fatal): {ex}")

    return 0


if __name__ == "__main__":
    sys.exit(main())

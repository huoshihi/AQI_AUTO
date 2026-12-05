using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using System.Web.Caching;
using System.Web.Hosting;
using AQI_AUTO.Models;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace AQI_AUTO.Services
{
    /// <summary>
    /// 免費免金鑰：台灣民生公共物聯網 — 環境部智慧城鄉空品微型感測器 (STA_AirQuality_EPAIoT)
    /// </summary>
    public class MicroSensorService
    {
        private const string CacheKey = "TAIWAN_MICRO_SENSORS_V1";
        private static readonly HttpClient SharedHttpClient;
        private static readonly SemaphoreSlim FetchLock = new SemaphoreSlim(1, 1);

        static MicroSensorService()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            SharedHttpClient = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
            SharedHttpClient.DefaultRequestHeaders.UserAgent.ParseAdd("AQI_AUTO/3.0");
        }

        private static string GetSnapshotPath()
        {
            string appData = HostingEnvironment.MapPath("~/App_Data");
            if (string.IsNullOrEmpty(appData)) appData = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "App_Data");
            if (!Directory.Exists(appData)) Directory.CreateDirectory(appData);
            return Path.Combine(appData, "micro_sensors_latest.json");
        }

        public async Task<MicroSensorsPayload> GetMicroSensorsAsync()
        {
            var cached = HttpRuntime.Cache[CacheKey] as MicroSensorsPayload;
            if (cached != null && cached.Sensors != null && cached.Sensors.Count > 0)
            {
                return cached;
            }

            await FetchLock.WaitAsync().ConfigureAwait(false);
            try
            {
                cached = HttpRuntime.Cache[CacheKey] as MicroSensorsPayload;
                if (cached != null && cached.Sensors != null && cached.Sensors.Count > 0)
                {
                    return cached;
                }

                var disk = TryLoadDiskSnapshot(60);
                if (disk != null)
                {
                    CachePayload(disk);
                    return disk;
                }

                var sensors = await FetchStridedMicroSensorsAsync().ConfigureAwait(false);
                if (sensors.Count == 0)
                {
                    var stale = TryLoadDiskSnapshot(60 * 24 * 7);
                    if (stale != null) return stale;
                    return new MicroSensorsPayload { ErrorMessage = "目前無法取得微型感測器資料。" };
                }

                var payload = new MicroSensorsPayload
                {
                    Source = "民生公共物聯網・環境部智慧城鄉微型感測器（免費公開）",
                    SensorCount = sensors.Count,
                    FetchedAt = DateTime.Now.ToString("yyyy/MM/dd HH:mm:ss"),
                    Sensors = sensors
                };

                CachePayload(payload);
                TrySaveDiskSnapshot(payload);
                return payload;
            }
            catch (Exception ex)
            {
                var stale = TryLoadDiskSnapshot(60 * 24 * 7);
                if (stale != null) return stale;
                return new MicroSensorsPayload { ErrorMessage = "載入微型感測器失敗：" + ex.Message };
            }
            finally
            {
                FetchLock.Release();
            }
        }

        private static async Task<List<MicroSensorPoint>> FetchStridedMicroSensorsAsync()
        {
            var tasks = new List<Task<string>>();
            for (int skip = 0; skip < 10500; skip += 750)
            {
                string url = string.Format(
                    "https://sta.colife.org.tw/STA_AirQuality_EPAIoT/v1.0/Datastreams?%24top=28&%24skip={0}&%24filter=name%20eq%20%27PM2.5%27&%24expand=Thing(%24select=name,properties),Thing/Locations(%24select=location),Observations(%24top=1;%24orderby=phenomenonTime%20desc;%24select=result,phenomenonTime)",
                    skip);
                tasks.Add(SafeGetStringAsync(url));
            }

            string[] responses = await Task.WhenAll(tasks).ConfigureAwait(false);
            var gridSeen = new HashSet<string>();
            var list = new List<MicroSensorPoint>();
            DateTime cutoffUtc = DateTime.UtcNow.AddHours(-12);

            foreach (string raw in responses)
            {
                if (string.IsNullOrWhiteSpace(raw)) continue;
                try
                {
                    JObject root = JObject.Parse(raw);
                    JArray values = root["value"] as JArray;
                    if (values == null) continue;

                    foreach (JToken item in values)
                    {
                        JArray obsArr = item["Observations"] as JArray;
                        if (obsArr == null || obsArr.Count == 0) continue;

                        double pm25;
                        if (!double.TryParse(Convert.ToString(obsArr[0]["result"], CultureInfo.InvariantCulture), NumberStyles.Any, CultureInfo.InvariantCulture, out pm25)) continue;
                        if (pm25 <= 0 || pm25 > 250) continue;

                        string timeStr = Convert.ToString(obsArr[0]["phenomenonTime"]);
                        DateTime obsUtc;
                        if (DateTime.TryParse(timeStr, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out obsUtc))
                        {
                            if (obsUtc < cutoffUtc) continue;
                        }

                        JToken thing = item["Thing"];
                        JArray locs = thing != null ? thing["Locations"] as JArray : null;
                        JArray coords = (locs != null && locs.Count > 0 && locs[0]["location"] != null)
                            ? locs[0]["location"]["coordinates"] as JArray
                            : null;
                        if (coords == null || coords.Count < 2) continue;

                        double lng = coords[0].Value<double>();
                        double lat = coords[1].Value<double>();
                        if (lat < 21.5 || lat > 26.5 || lng < 118.0 || lng > 122.5) continue;

                        // 約 1.5 km 空間網格去重，避免地圖圓點重疊
                        string cellKey = string.Format(CultureInfo.InvariantCulture, "{0}_{1}", (int)Math.Round(lat / 0.015), (int)Math.Round(lng / 0.015));
                        if (!gridSeen.Add(cellKey)) continue;

                        JToken props = thing["properties"];
                        string city = props != null ? Convert.ToString(props["city"]) : string.Empty;
                        string township = props != null ? Convert.ToString(props["township"]) : string.Empty;
                        string name = props != null ? Convert.ToString(props["stationName"]) : string.Empty;
                        if (string.IsNullOrWhiteSpace(name)) name = Convert.ToString(thing["name"]);

                        list.Add(new MicroSensorPoint
                        {
                            Id = Convert.ToString(item["@iot.id"]),
                            Name = string.IsNullOrWhiteSpace(name) ? "微型感測器" : name,
                            City = city ?? string.Empty,
                            Township = township ?? string.Empty,
                            Latitude = Math.Round(lat, 5),
                            Longitude = Math.Round(lng, 5),
                            Pm25 = Math.Round(pm25, 1),
                            Color = AqiHelper.GetPm25Color(pm25),
                            Time = timeStr ?? string.Empty
                        });
                    }
                }
                catch
                {
                    // 忽略單批解析異常
                }
            }

            return list;
        }

        private static async Task<string> SafeGetStringAsync(string url)
        {
            try { return await SharedHttpClient.GetStringAsync(url).ConfigureAwait(false); }
            catch { return null; }
        }

        private static void CachePayload(MicroSensorsPayload payload)
        {
            HttpRuntime.Cache.Insert(CacheKey, payload, null, DateTime.UtcNow.AddMinutes(60), Cache.NoSlidingExpiration);
        }

        private static MicroSensorsPayload TryLoadDiskSnapshot(int maxAgeMinutes)
        {
            try
            {
                string path = GetSnapshotPath();
                if (!File.Exists(path)) return null;
                if ((DateTime.UtcNow - File.GetLastWriteTimeUtc(path)).TotalMinutes > maxAgeMinutes) return null;
                string json = File.ReadAllText(path, Encoding.UTF8);
                var payload = JsonConvert.DeserializeObject<MicroSensorsPayload>(json);
                return (payload != null && payload.Sensors != null && payload.Sensors.Count > 0) ? payload : null;
            }
            catch { return null; }
        }

        private static void TrySaveDiskSnapshot(MicroSensorsPayload payload)
        {
            try
            {
                File.WriteAllText(GetSnapshotPath(), JsonConvert.SerializeObject(payload), Encoding.UTF8);
            }
            catch { }
        }
    }
}

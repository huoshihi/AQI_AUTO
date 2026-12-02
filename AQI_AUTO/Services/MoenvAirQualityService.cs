using System;
using System.Collections.Generic;
using System.Configuration;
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
    public class MoenvAirQualityService
    {
        private const string CacheKey = "MOENV_AQI_STATIONS_PAYLOAD_V2";
        private static readonly HttpClient SharedHttpClient;
        private static readonly SemaphoreSlim FetchLock = new SemaphoreSlim(1, 1);
        private static DateTime _lastApiFetchUtc = DateTime.MinValue;

        static MoenvAirQualityService()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            SharedHttpClient = new HttpClient
            {
                Timeout = TimeSpan.FromSeconds(15)
            };
            SharedHttpClient.DefaultRequestHeaders.UserAgent.ParseAdd("AQI_AUTO/2.1");
        }

        private static string GetSnapshotPath()
        {
            string appData = HostingEnvironment.MapPath("~/App_Data");
            if (string.IsNullOrEmpty(appData))
            {
                appData = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "App_Data");
            }
            if (!Directory.Exists(appData))
            {
                Directory.CreateDirectory(appData);
            }
            return Path.Combine(appData, "stations_latest.json");
        }

        private static int GetIntSetting(string key, int defaultValue)
        {
            int parsed;
            if (int.TryParse(ConfigurationManager.AppSettings[key], out parsed) && parsed > 0)
            {
                return parsed;
            }
            return defaultValue;
        }

        public async Task<StationsPayload> GetStationsAsync(bool forceRefresh = false)
        {
            int cacheMinutes = GetIntSetting("MoenvCacheMinutes", 60);
            int cooldownMinutes = GetIntSetting("MoenvManualRefreshCooldownMinutes", 5);

            // 1. 先查記憶體快取
            var cached = HttpRuntime.Cache[CacheKey] as StationsPayload;
            if (cached != null && cached.Stations != null && cached.Stations.Count > 0)
            {
                if (!forceRefresh)
                {
                    return ClonePayload(cached, true, null);
                }

                // 防止連續點擊手動更新浪費每日 300 次額度
                if (_lastApiFetchUtc != DateTime.MinValue &&
                    (DateTime.UtcNow - _lastApiFetchUtc).TotalMinutes < cooldownMinutes)
                {
                    return ClonePayload(
                        cached,
                        true,
                        string.Format("為保護環境部每日 300 次免費額度，距離上次抓取未滿 {0} 分鐘，已回傳最新快取資料。", cooldownMinutes));
                }
            }

            await FetchLock.WaitAsync().ConfigureAwait(false);
            try
            {
                cached = HttpRuntime.Cache[CacheKey] as StationsPayload;
                if (!forceRefresh && cached != null && cached.Stations != null && cached.Stations.Count > 0)
                {
                    return ClonePayload(cached, true, null);
                }

                // 2. 重啟程式後若尚未到更新時間，先讀取 App_Data/stations_latest.json 本機快照
                if (!forceRefresh)
                {
                    var diskSnapshot = TryLoadFreshDiskSnapshot(cacheMinutes);
                    if (diskSnapshot != null)
                    {
                        InsertIntoCache(diskSnapshot, cacheMinutes);
                        return ClonePayload(diskSnapshot, true, null);
                    }
                }

                string apiKey = ConfigurationManager.AppSettings["MoenvApiKey"];
                if (string.IsNullOrWhiteSpace(apiKey))
                {
                    var fallback = TryLoadAnyDiskSnapshot();
                    if (fallback != null)
                    {
                        return ClonePayload(fallback, true, "尚未設定環境部 API Key，已顯示本機歷史快照資料。");
                    }
                    return new StationsPayload
                    {
                        ErrorMessage = "尚未設定環境部 API Key（請確認 AppSettings.Secrets.config 中的 MoenvApiKey）。"
                    };
                }

                string url = string.Format(
                    "https://data.moenv.gov.tw/api/v2/aqx_p_432?api_key={0}&limit=1000&format=JSON",
                    Uri.EscapeDataString(apiKey.Trim()));

                string rawJson = await SharedHttpClient.GetStringAsync(url).ConfigureAwait(false);
                var stations = ParseMoenvJson(rawJson);

                if (stations.Count == 0)
                {
                    var fallback = TryLoadAnyDiskSnapshot();
                    if (fallback != null)
                    {
                        return ClonePayload(fallback, true, "環境部 API 目前回傳空資料，已顯示本機最新快照。");
                    }
                    return new StationsPayload
                    {
                        ErrorMessage = "環境部 API 回傳成功，但目前查無有效測站資料。"
                    };
                }

                var validation = AirQualityEstimator.RunLeaveOneOutValidation(stations, 4, 2.0);
                string latestPublishTime = stations
                    .Select(s => s.PublishTime)
                    .Where(t => !string.IsNullOrWhiteSpace(t))
                    .OrderByDescending(t => t)
                    .FirstOrDefault() ?? DateTime.Now.ToString("yyyy/MM/dd HH:mm");

                var payload = new StationsPayload
                {
                    Stations = stations,
                    StationCount = stations.Count,
                    PublishTime = latestPublishTime,
                    FetchedAt = DateTime.Now.ToString("yyyy/MM/dd HH:mm:ss"),
                    FromCache = false,
                    Validation = validation
                };

                _lastApiFetchUtc = DateTime.UtcNow;
                InsertIntoCache(payload, cacheMinutes);
                TrySaveDiskSnapshot(payload);

                return payload;
            }
            catch (Exception ex)
            {
                var stale = (HttpRuntime.Cache[CacheKey] as StationsPayload) ?? TryLoadAnyDiskSnapshot();
                if (stale != null && stale.Stations != null && stale.Stations.Count > 0)
                {
                    return ClonePayload(stale, true, "即時更新失敗，已暫時顯示本機快取資料：" + ex.Message);
                }

                return new StationsPayload
                {
                    ErrorMessage = "無法取得環境部即時空品資料：" + ex.Message
                };
            }
            finally
            {
                FetchLock.Release();
            }
        }

        private static void InsertIntoCache(StationsPayload payload, int cacheMinutes)
        {
            HttpRuntime.Cache.Insert(
                CacheKey,
                payload,
                null,
                DateTime.UtcNow.AddMinutes(cacheMinutes),
                Cache.NoSlidingExpiration);
        }

        private static StationsPayload ClonePayload(StationsPayload source, bool fromCache, string errorMessage)
        {
            return new StationsPayload
            {
                Stations = source.Stations,
                StationCount = source.StationCount,
                PublishTime = source.PublishTime,
                FetchedAt = source.FetchedAt,
                FromCache = fromCache,
                Validation = source.Validation,
                ErrorMessage = errorMessage
            };
        }

        private static StationsPayload TryLoadFreshDiskSnapshot(int maxAgeMinutes)
        {
            try
            {
                string path = GetSnapshotPath();
                if (!File.Exists(path)) return null;

                DateTime lastWriteUtc = File.GetLastWriteTimeUtc(path);
                if ((DateTime.UtcNow - lastWriteUtc).TotalMinutes > maxAgeMinutes)
                {
                    return null;
                }

                string json = File.ReadAllText(path, Encoding.UTF8);
                var payload = JsonConvert.DeserializeObject<StationsPayload>(json);
                if (payload != null && payload.Stations != null && payload.Stations.Count > 0)
                {
                    _lastApiFetchUtc = lastWriteUtc;
                    return payload;
                }
            }
            catch
            {
                // 忽略快照讀取錯誤，退回重新抓取
            }
            return null;
        }

        private static StationsPayload TryLoadAnyDiskSnapshot()
        {
            try
            {
                string path = GetSnapshotPath();
                if (!File.Exists(path)) return null;

                string json = File.ReadAllText(path, Encoding.UTF8);
                var payload = JsonConvert.DeserializeObject<StationsPayload>(json);
                if (payload != null && payload.Stations != null && payload.Stations.Count > 0)
                {
                    return payload;
                }
            }
            catch
            {
                // 忽略快照讀取錯誤
            }
            return null;
        }

        private static void TrySaveDiskSnapshot(StationsPayload payload)
        {
            try
            {
                string path = GetSnapshotPath();
                string json = JsonConvert.SerializeObject(payload, Formatting.Indented);
                File.WriteAllText(path, json, Encoding.UTF8);
            }
            catch
            {
                // 磁碟寫入失敗不影響正常回應
            }
        }

        private static List<StationAirQuality> ParseMoenvJson(string rawJson)
        {
            var result = new List<StationAirQuality>();
            if (string.IsNullOrWhiteSpace(rawJson)) return result;

            JToken root = JToken.Parse(rawJson);
            JArray records = root as JArray;
            if (records == null && root is JObject)
            {
                records = root["records"] as JArray;
            }

            if (records == null) return result;

            var seenSiteNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (JToken item in records)
            {
                double? lat = ParseNullableDouble(item["latitude"]);
                double? lng = ParseNullableDouble(item["longitude"]);
                double? aqi = ParseNullableDouble(item["aqi"]);

                if (!lat.HasValue || !lng.HasValue || !aqi.HasValue) continue;
                if (lat.Value < 20.0 || lat.Value > 27.0 || lng.Value < 117.0 || lng.Value > 123.5) continue;

                string siteName = GetString(item["sitename"]);
                if (string.IsNullOrWhiteSpace(siteName) || !seenSiteNames.Add(siteName)) continue;

                double? windSpeed = ParseNullableDouble(item["wind_speed"]);
                double? windDir = ParseNullableDouble(item["wind_direc"]);
                double aqiVal = aqi.Value;

                string status = GetString(item["status"]);
                if (string.IsNullOrWhiteSpace(status))
                {
                    status = AqiHelper.GetStatus(aqiVal);
                }

                result.Add(new StationAirQuality
                {
                    SiteId = GetString(item["siteid"]),
                    SiteName = siteName,
                    County = GetString(item["county"]),
                    Latitude = lat.Value,
                    Longitude = lng.Value,
                    Aqi = Math.Round(aqiVal, 1),
                    Status = status,
                    Pollutant = GetString(item["pollutant"]),
                    Color = AqiHelper.GetColor(aqiVal),
                    HealthAdvice = AqiHelper.GetHealthAdvice(aqiVal),
                    Pm25 = ParseNullableDouble(item["pm2.5"]),
                    Pm25Avg = ParseNullableDouble(item["pm2.5_avg"]),
                    Pm10 = ParseNullableDouble(item["pm10"]),
                    Pm10Avg = ParseNullableDouble(item["pm10_avg"]),
                    O3 = ParseNullableDouble(item["o3"]),
                    O3_8hr = ParseNullableDouble(item["o3_8hr"]),
                    No2 = ParseNullableDouble(item["no2"]),
                    So2 = ParseNullableDouble(item["so2"]),
                    Co = ParseNullableDouble(item["co"]),
                    WindSpeed = windSpeed,
                    WindDirection = windDir,
                    WindDirectionText = AqiHelper.GetWindDirectionText(windDir),
                    PublishTime = GetString(item["publishtime"])
                });
            }

            return result
                .OrderBy(s => s.County)
                .ThenBy(s => s.SiteName)
                .ToList();
        }

        private static string GetString(JToken token)
        {
            if (token == null || token.Type == JTokenType.Null) return string.Empty;
            return token.ToString().Trim();
        }

        private static double? ParseNullableDouble(JToken token)
        {
            string str = GetString(token);
            if (string.IsNullOrEmpty(str) || str == "-" || str.Equals("ND", StringComparison.OrdinalIgnoreCase))
            {
                return null;
            }

            double val;
            if (double.TryParse(str, NumberStyles.Any, CultureInfo.InvariantCulture, out val) && !double.IsNaN(val) && !double.IsInfinity(val))
            {
                return val;
            }
            return null;
        }
    }
}

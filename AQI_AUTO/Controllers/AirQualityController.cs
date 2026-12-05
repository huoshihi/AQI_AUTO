using System;
using System.Configuration;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Web.Mvc;
using AQI_AUTO.Models;
using AQI_AUTO.Services;
using Newtonsoft.Json;
using Newtonsoft.Json.Serialization;

namespace AirQuality.Controllers
{
    public class AirQualityController : Controller
    {
        private static readonly MoenvAirQualityService MoenvService = new MoenvAirQualityService();
        private static readonly MicroSensorService MicroService = new MicroSensorService();
        private static readonly JsonSerializerSettings CamelCaseJsonSettings = new JsonSerializerSettings
        {
            ContractResolver = new CamelCasePropertyNamesContractResolver(),
            NullValueHandling = NullValueHandling.Include
        };

        // 首頁直接顯示 Google Maps 即時空氣品質與無測站推估儀表板
        public ActionResult Index()
        {
            ViewBag.GoogleMapsApiKey = ConfigurationManager.AppSettings["GoogleMapsApiKey"] ?? string.Empty;
            return View("ShowMap");
        }

        // 地圖頁面路由相容
        public ActionResult ShowMap()
        {
            ViewBag.GoogleMapsApiKey = ConfigurationManager.AppSettings["GoogleMapsApiKey"] ?? string.Empty;
            return View("ShowMap");
        }

        // 保留文字查詢入口（相容舊路由，但已升級改用環境部即時資料）
        public ActionResult Search()
        {
            return View("index");
        }

        // 取得全台即時監測站資料 + LOOCV 準確度指標
        [HttpGet]
        public async Task<ActionResult> Stations(bool forceRefresh = false)
        {
            var payload = await MoenvService.GetStationsAsync(forceRefresh);
            return CamelCaseJson(payload);
        }

        // 取得免費民生公共物聯網微型感測器圖層資料
        [HttpGet]
        public async Task<ActionResult> MicroSensors()
        {
            var payload = await MicroService.GetMicroSensorsAsync();
            return CamelCaseJson(payload);
        }

        // 推估任意經緯度（特別是無測站區域）的即時空氣品質
        [HttpGet]
        public async Task<ActionResult> Estimate(
            double lat,
            double lng,
            string mode = "wind_idw",
            int k = 4,
            string locationName = null,
            string persona = "general")
        {
            if (double.IsNaN(lat) || double.IsNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)
            {
                Response.StatusCode = 400;
                return CamelCaseJson(new { error = "無效的經緯度座標。" });
            }

            var payload = await MoenvService.GetStationsAsync(false);
            if (payload.Stations == null || payload.Stations.Count == 0)
            {
                Response.StatusCode = 503;
                return CamelCaseJson(new { error = payload.ErrorMessage ?? "目前無法取得測站資料。" });
            }

            var result = AirQualityEstimator.Estimate(
                lat,
                lng,
                payload.Stations,
                mode,
                k,
                2.0,
                locationName,
                true,
                persona);

            return CamelCaseJson(result);
        }

        // 批次推估起點 A 至終點 B 沿途路線空品剖面
        [HttpPost]
        public async Task<ActionResult> EstimateRoute()
        {
            string body;
            using (var reader = new StreamReader(Request.InputStream, Encoding.UTF8))
            {
                body = await reader.ReadToEndAsync();
            }

            if (string.IsNullOrWhiteSpace(body))
            {
                Response.StatusCode = 400;
                return CamelCaseJson(new { error = "請提供路線採樣點資料。" });
            }

            RouteEstimateRequest req;
            try
            {
                req = JsonConvert.DeserializeObject<RouteEstimateRequest>(body);
            }
            catch
            {
                Response.StatusCode = 400;
                return CamelCaseJson(new { error = "路線資料 JSON 格式不正確。" });
            }

            if (req == null || req.Points == null || req.Points.Count < 2)
            {
                Response.StatusCode = 400;
                return CamelCaseJson(new { error = "至少需要起點與終點 2 個有效座標。" });
            }

            var payload = await MoenvService.GetStationsAsync(false);
            if (payload.Stations == null || payload.Stations.Count == 0)
            {
                Response.StatusCode = 503;
                return CamelCaseJson(new { error = payload.ErrorMessage ?? "目前無法取得測站資料。" });
            }

            var result = AirQualityEstimator.EstimateRoute(req, payload.Stations);
            return CamelCaseJson(result);
        }

        // 舊表單 POST 查詢相容（已由 aqicn 爬蟲改為環境部即時測站資料）
        [HttpPost]
        public async Task<ActionResult> GetAirQuality(string town)
        {
            if (string.IsNullOrWhiteSpace(town))
            {
                ViewBag.Message = "請輸入縣市或測站名稱（例如：淡水、板橋、左營）。";
                return View("index");
            }

            string keyword = town.Trim()
                .Replace("台", "臺")
                .Replace("區", "")
                .Replace("鄉", "")
                .Replace("鎮", "")
                .Replace("市", "");

            var payload = await MoenvService.GetStationsAsync(false);
            if (payload.Stations == null || payload.Stations.Count == 0)
            {
                ViewBag.Message = payload.ErrorMessage ?? "目前無法取得環境部測站資料。";
                return View("index");
            }

            var match = payload.Stations.FirstOrDefault(s =>
                s.SiteName.IndexOf(keyword, StringComparison.OrdinalIgnoreCase) >= 0 ||
                s.SiteName.IndexOf(town.Trim(), StringComparison.OrdinalIgnoreCase) >= 0 ||
                s.County.IndexOf(keyword, StringComparison.OrdinalIgnoreCase) >= 0);

            if (match == null)
            {
                ViewBag.Message = string.Format("查無「{0}」對應的官方測站；建議前往互動地圖直接點選該位置進行無測站推估！", town);
                return View("index");
            }

            var model = new AirQualityModel
            {
                Town = match.SiteName,
                County = match.County,
                AQI = match.Aqi,
                PM25 = match.Pm25 ?? 0,
                PM10 = match.Pm10 ?? 0,
                NO2 = match.No2 ?? 0,
                SO2 = match.So2 ?? 0,
                O3 = match.O3 ?? 0,
                CO = match.Co ?? 0,
                Status = match.Status,
                Color = match.Color,
                PublishTime = match.PublishTime
            };

            return View("Result", model);
        }

        private ActionResult CamelCaseJson(object data)
        {
            string json = JsonConvert.SerializeObject(data, CamelCaseJsonSettings);
            return Content(json, "application/json", Encoding.UTF8);
        }
    }
}

using System.Web.Mvc;

namespace AQI_AUTO.Controllers
{
    public class HomeController : Controller
    {
        public ActionResult Index()
        {
            return RedirectToAction("Index", "AirQuality");
        }

        public ActionResult About()
        {
            ViewBag.Message = "空氣品質即時監測與無測站空間推估系統<br />" +
                   "本系統串接台灣環境部（MOENV）全台即時監測站數據與 Google Maps API，" +
                   "並透過空間內插演算法（標準 IDW 與結合風速／風向之風場加權 IDW），" +
                   "即時推算未設置監測站區域的空氣品質數值，讓台灣各地民眾能夠隨時掌握空氣品質並採取防護措施。<br /><br />" +
                   "根據世界衛生組織（WHO）報告，空氣污染對心血管與呼吸道健康影響顯著；" +
                   "在台灣，PM2.5 濃度與慢性呼吸道疾病、心血管疾病風險息息相關。" +
                   "透過視覺化地圖、全台空間熱度圖層與即時留一法交叉驗證（LOOCV），" +
                   "能讓無測站區域的推估過程更透明且具備參考價值。<br /><br />";

            return View();
        }

        public ActionResult Contact()
        {
            ViewBag.Message = "資料來源：台灣環境部環境資料開放平臺（aqx_p_432）";

            return View();
        }
    }
}

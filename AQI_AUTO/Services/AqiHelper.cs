using System;

namespace AQI_AUTO.Services
{
    public static class AqiHelper
    {
        public static string GetStatus(double aqi)
        {
            if (aqi <= 50) return "良好";
            if (aqi <= 100) return "普通";
            if (aqi <= 150) return "對敏感族群不健康";
            if (aqi <= 200) return "對所有族群不健康";
            if (aqi <= 300) return "非常不健康";
            return "危害";
        }

        public static string GetColor(double aqi)
        {
            if (aqi <= 50) return "#16a34a";      // 綠
            if (aqi <= 100) return "#eab308";     // 黃
            if (aqi <= 150) return "#f97316";     // 橘
            if (aqi <= 200) return "#dc2626";     // 紅
            if (aqi <= 300) return "#7e22ce";     // 紫
            return "#7f1d1d";                     // 褐紅
        }

        public static string GetHealthAdvice(double aqi)
        {
            if (aqi <= 50)
                return "空氣品質良好，污染程度低或無污染，適合各類戶外活動與運動。";
            if (aqi <= 100)
                return "空氣品質普通；極少數極敏感族群建議留意身體狀況，一般民眾可正常戶外活動。";
            if (aqi <= 150)
                return "對敏感族群（孩童、長者、氣喘或心血管疾病患者）不健康，建議減少長時間劇烈戶外活動並配戴口罩。";
            if (aqi <= 200)
                return "對所有族群不健康，建議減少戶外活動、外出配戴口罩，室內可開啟空氣清淨機。";
            if (aqi <= 300)
                return "空氣品質非常不健康，應儘量避免外出並緊閉門窗，敏感族群請留在室內。";
            return "危害等級！全體民眾皆應避免戶外活動，必要外出務必做好完整呼吸防護。";
        }

        public static string GetPm25Color(double pm25)
        {
            if (pm25 <= 15.4) return "#16a34a";
            if (pm25 <= 35.4) return "#eab308";
            if (pm25 <= 54.4) return "#f97316";
            if (pm25 <= 150.4) return "#dc2626";
            if (pm25 <= 250.4) return "#7e22ce";
            return "#7f1d1d";
        }

        public static string GetPersonalizedAdvice(double aqi, double? pm25, double? o3, string persona)
        {
            string p = (persona ?? "general").Trim().ToLowerInvariant();
            string o3Note = (o3.HasValue && o3.Value >= 70.0)
                ? string.Format("（注意：目前臭氧 O₃ 偏高達 {0:F0} ppb，午後陽光強時容易刺激呼吸道。）", o3.Value)
                : string.Empty;

            if (p == "sensitive")
            {
                if (aqi <= 50) return "空氣良好，過敏／氣喘族群可正常外出，仍建議隨身備妥常用藥物。" + o3Note;
                if (aqi <= 100) return "普通等級；過敏或氣喘族群外出建議配戴醫療口罩，避免長時間停留於車流密集路段。" + o3Note;
                if (aqi <= 150) return "對敏感族群不健康！強烈建議減少外出、務必配戴貼合度佳的口罩，室內開啟空氣清淨機。" + o3Note;
                return "高風險警戒！過敏／氣喘族群請留於室內緊閉門窗，必要外出請配戴 N95 等級口罩。" + o3Note;
            }

            if (p == "elderly_child")
            {
                if (aqi <= 50) return "空氣品質良好，適合長者散步與孩童戶外遊戲。" + o3Note;
                if (aqi <= 85) return "空氣品質尚可，長者與孩童可進行溫和戶外活動，留意體力與呼吸狀況。" + o3Note;
                if (aqi <= 150) return "空氣品質偏弱，建議縮短長者與孩童戶外停留時間並配戴口罩。" + o3Note;
                return "空氣品質不良，長者與孩童應避免戶外活動並留在室內清淨空間。" + o3Note;
            }

            if (p == "athlete")
            {
                if (aqi <= 50 && (!o3.HasValue || o3.Value < 70))
                    return "極佳運動條件！適合戶外慢跑、騎行與高強度間歇訓練。";
                if (aqi <= 100 && (!o3.HasValue || o3.Value < 85))
                    return "可進行中低強度戶外運動；高強度訓練因換氣量高，建議避開尖峰車潮並縮短時間。" + o3Note;
                return "不建議進行劇烈戶外運動！運動時 PM2.5 吸入量可增為靜息的 3 倍以上，建議改為室內訓練。" + o3Note;
            }

            return GetHealthAdvice(aqi) + o3Note;
        }

        public static string GetWindDirectionText(double? degrees)
        {
            if (!degrees.HasValue) return "無資料";

            double norm = ((degrees.Value % 360.0) + 360.0) % 360.0;
            string[] dirs = new[] { "北風", "東北風", "東風", "東南風", "南風", "西南風", "西風", "西北風" };
            int idx = (int)Math.Round(norm / 45.0) % 8;
            return dirs[idx];
        }
    }
}

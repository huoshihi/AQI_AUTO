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

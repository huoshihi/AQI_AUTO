using System;
using System.Collections.Generic;
using System.Linq;
using AQI_AUTO.Models;

namespace AQI_AUTO.Services
{
    public static class AirQualityEstimator
    {
        private const double EarthRadiusKm = 6371.0;
        private const double DirectStationThresholdKm = 0.5;

        public static double HaversineDistanceKm(double lat1, double lng1, double lat2, double lng2)
        {
            double dLat = ToRadians(lat2 - lat1);
            double dLng = ToRadians(lng2 - lng1);
            double rLat1 = ToRadians(lat1);
            double rLat2 = ToRadians(lat2);

            double a = Math.Sin(dLat / 2.0) * Math.Sin(dLat / 2.0) +
                       Math.Cos(rLat1) * Math.Cos(rLat2) *
                       Math.Sin(dLng / 2.0) * Math.Sin(dLng / 2.0);
            double c = 2.0 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1.0 - a));
            return EarthRadiusKm * c;
        }

        /// <summary>
        /// 計算從起點 (lat1, lng1) 指向終點 (lat2, lng2) 的方位角（0°=正北, 90°=正東, 180°=正南, 270°=正西）。
        /// </summary>
        public static double CalculateBearingDegrees(double lat1, double lng1, double lat2, double lng2)
        {
            double rLat1 = ToRadians(lat1);
            double rLat2 = ToRadians(lat2);
            double dLng = ToRadians(lng2 - lng1);

            double y = Math.Sin(dLng) * Math.Cos(rLat2);
            double x = Math.Cos(rLat1) * Math.Sin(rLat2) -
                       Math.Sin(rLat1) * Math.Cos(rLat2) * Math.Cos(dLng);
            double bearing = ToDegrees(Math.Atan2(y, x));
            return (bearing + 360.0) % 360.0;
        }

        /// <summary>
        /// 根據鄰近測站與可選風場資料推估任意經緯度的空氣品質。
        /// mode: "wind_idw"（風場加權 IDW）或 "idw"（標準反距離權重）。
        /// </summary>
        public static AirQualityEstimateResult Estimate(
            double lat,
            double lng,
            IList<StationAirQuality> stations,
            string mode = "wind_idw",
            int k = 4,
            double power = 2.0,
            string locationName = null,
            bool allowDirectSnap = true)
        {
            if (stations == null || stations.Count == 0)
            {
                throw new InvalidOperationException("目前無可用測站資料，無法進行空間推估。");
            }

            string normalizedMode = string.Equals(mode, "idw", StringComparison.OrdinalIgnoreCase)
                ? "idw"
                : "wind_idw";

            int clampedK = Math.Max(1, Math.Min(k, Math.Min(8, stations.Count)));

            var nearest = stations
                .Select(s => new
                {
                    Station = s,
                    DistanceKm = HaversineDistanceKm(lat, lng, s.Latitude, s.Longitude)
                })
                .OrderBy(x => x.DistanceKm)
                .Take(clampedK)
                .ToList();

            var closest = nearest[0];
            bool isDirect = allowDirectSnap && closest.DistanceKm <= DirectStationThresholdKm;

            var weightedItems = new List<WeightedStationItem>();
            double totalWeight = 0.0;

            foreach (var item in nearest)
            {
                double safeDist = Math.Max(item.DistanceKm, 0.05);
                double baseWeight = 1.0 / Math.Pow(safeDist, power);
                double windFactor = 1.0;
                bool isUpwind = false;

                if (normalizedMode == "wind_idw" &&
                    item.Station.WindSpeed.HasValue &&
                    item.Station.WindDirection.HasValue &&
                    item.Station.WindSpeed.Value > 0.1)
                {
                    // 氣象風向代表「風吹來的方向」，污染物實際往反方向吹送 (+180°)
                    double transportDir = (item.Station.WindDirection.Value + 180.0) % 360.0;
                    double bearingToTarget = CalculateBearingDegrees(
                        item.Station.Latitude,
                        item.Station.Longitude,
                        lat,
                        lng);

                    double angleDiffRad = ToRadians(bearingToTarget - transportDir);
                    double cosAlignment = Math.Cos(angleDiffRad);
                    double speedScale = Math.Min(item.Station.WindSpeed.Value / 5.0, 1.0);

                    // 位於上風處最高加權至 1.45 倍，下風處最低 0.55 倍，確保數值穩定
                    windFactor = 1.0 + 0.45 * speedScale * cosAlignment;
                    isUpwind = cosAlignment > 0.25;
                }

                double finalWeight = baseWeight * windFactor;
                totalWeight += finalWeight;

                weightedItems.Add(new WeightedStationItem
                {
                    Station = item.Station,
                    DistanceKm = item.DistanceKm,
                    WindFactor = windFactor,
                    IsUpwind = isUpwind,
                    RawWeight = finalWeight
                });
            }

            double estimatedAqi;
            double? pm25;
            double? pm10;
            double? o3;
            double? no2;
            double? so2;
            double? co;

            if (isDirect)
            {
                var st = closest.Station;
                estimatedAqi = st.Aqi;
                pm25 = st.Pm25;
                pm10 = st.Pm10;
                o3 = st.O3;
                no2 = st.No2;
                so2 = st.So2;
                co = st.Co;
            }
            else
            {
                estimatedAqi = weightedItems.Sum(x => x.Station.Aqi * x.RawWeight) / totalWeight;
                pm25 = EstimatePollutant(weightedItems, s => s.Pm25);
                pm10 = EstimatePollutant(weightedItems, s => s.Pm10);
                o3 = EstimatePollutant(weightedItems, s => s.O3);
                no2 = EstimatePollutant(weightedItems, s => s.No2);
                so2 = EstimatePollutant(weightedItems, s => s.So2);
                co = EstimatePollutant(weightedItems, s => s.Co);
            }

            double roundedAqi = Math.Round(estimatedAqi, 1);

            string confidenceLevel;
            string confidenceNote;
            if (isDirect)
            {
                confidenceLevel = "實測";
                confidenceNote = string.Format("距離 {0} 測站僅 {1:F2} 公里，直接採用該站即時監測值。", closest.Station.SiteName, closest.DistanceKm);
            }
            else if (closest.DistanceKm <= 5.0)
            {
                confidenceLevel = "高";
                confidenceNote = string.Format("最近測站（{0}）距離 {1:F1} 公里（5 公里內），空間推估可靠度高。", closest.Station.SiteName, closest.DistanceKm);
            }
            else if (closest.DistanceKm <= 15.0)
            {
                confidenceLevel = "中";
                confidenceNote = string.Format("最近測站（{0}）距離 {1:F1} 公里，屬合理區域內插範圍。", closest.Station.SiteName, closest.DistanceKm);
            }
            else
            {
                confidenceLevel = "低";
                confidenceNote = string.Format("最近測站（{0}）距離 {1:F1} 公里（超過 15 公里，可能位於山區、偏鄉或海面），數值僅供趨勢參考。", closest.Station.SiteName, closest.DistanceKm);
            }

            var contributions = new List<StationContribution>();
            for (int i = 0; i < weightedItems.Count; i++)
            {
                var w = weightedItems[i];
                double pct = isDirect
                    ? (i == 0 ? 100.0 : 0.0)
                    : Math.Round((w.RawWeight / totalWeight) * 100.0, 1);

                contributions.Add(new StationContribution
                {
                    SiteName = w.Station.SiteName,
                    County = w.Station.County,
                    Latitude = w.Station.Latitude,
                    Longitude = w.Station.Longitude,
                    DistanceKm = Math.Round(w.DistanceKm, 2),
                    Aqi = w.Station.Aqi,
                    Pm25 = w.Station.Pm25,
                    WindSpeed = w.Station.WindSpeed,
                    WindDirection = w.Station.WindDirection,
                    WindDirectionText = w.Station.WindDirectionText,
                    WindFactor = Math.Round(w.WindFactor, 2),
                    WeightPercent = pct,
                    IsUpwind = w.IsUpwind
                });
            }

            string resolvedName = !string.IsNullOrWhiteSpace(locationName)
                ? locationName
                : (isDirect
                    ? string.Format("{0} {1}測站", closest.Station.County, closest.Station.SiteName)
                    : string.Format("自訂推估點（鄰近 {0}{1}）", closest.Station.County, closest.Station.SiteName));

            return new AirQualityEstimateResult
            {
                Latitude = Math.Round(lat, 6),
                Longitude = Math.Round(lng, 6),
                LocationName = resolvedName,
                Method = normalizedMode,
                MethodLabel = normalizedMode == "wind_idw" ? "風場加權 IDW" : "標準 IDW（反距離權重）",
                IsDirectStation = isDirect,
                DirectStationName = isDirect ? closest.Station.SiteName : null,
                NearestDistanceKm = Math.Round(closest.DistanceKm, 2),
                ConfidenceLevel = confidenceLevel,
                ConfidenceNote = confidenceNote,
                Aqi = roundedAqi,
                Status = AqiHelper.GetStatus(roundedAqi),
                Color = AqiHelper.GetColor(roundedAqi),
                HealthAdvice = AqiHelper.GetHealthAdvice(roundedAqi),
                Pm25 = RoundNullable(pm25, 1),
                Pm10 = RoundNullable(pm10, 1),
                O3 = RoundNullable(o3, 1),
                No2 = RoundNullable(no2, 1),
                So2 = RoundNullable(so2, 1),
                Co = RoundNullable(co, 2),
                PublishTime = closest.Station.PublishTime,
                ReferenceStations = contributions
            };
        }

        /// <summary>
        /// 沿著起點 A 至終點 B 的採樣座標批次推估沿途空品剖面與暴露統計。
        /// </summary>
        public static RouteEstimateResult EstimateRoute(
            RouteEstimateRequest request,
            IList<StationAirQuality> stations)
        {
            if (request == null || request.Points == null || request.Points.Count < 2)
            {
                throw new ArgumentException("路線採樣點不足（至少需要起點與終點 2 個座標）。");
            }
            if (stations == null || stations.Count == 0)
            {
                throw new InvalidOperationException("目前無可用測站資料，無法進行路線空品推估。");
            }

            string normalizedMode = string.Equals(request.Mode, "idw", StringComparison.OrdinalIgnoreCase)
                ? "idw"
                : "wind_idw";
            int k = request.K > 0 ? request.K : 4;

            var points = request.Points.Take(120).ToList();
            var samples = new List<RouteSampleEstimate>(points.Count);

            double cumulativeDist = 0.0;
            for (int i = 0; i < points.Count; i++)
            {
                var pt = points[i];
                double distKm = pt.DistanceFromStartKm;
                if (i > 0 && distKm <= 0.0)
                {
                    var prev = points[i - 1];
                    cumulativeDist += HaversineDistanceKm(prev.Latitude, prev.Longitude, pt.Latitude, pt.Longitude);
                    distKm = cumulativeDist;
                }
                else
                {
                    cumulativeDist = distKm;
                }

                var est = Estimate(pt.Latitude, pt.Longitude, stations, normalizedMode, k, 2.0, null, true);
                string nearestName = est.ReferenceStations.Count > 0 ? est.ReferenceStations[0].SiteName : string.Empty;

                samples.Add(new RouteSampleEstimate
                {
                    Index = i,
                    Latitude = Math.Round(pt.Latitude, 6),
                    Longitude = Math.Round(pt.Longitude, 6),
                    DistanceKm = Math.Round(distKm, 2),
                    Aqi = est.Aqi,
                    Pm25 = est.Pm25,
                    Pm10 = est.Pm10,
                    O3 = est.O3,
                    Status = est.Status,
                    Color = est.Color,
                    NearestStationName = nearestName,
                    NearestDistanceKm = est.NearestDistanceKm,
                    ConfidenceLevel = est.ConfidenceLevel
                });
            }

            // 以梯形距離加權計算整段路線平均 AQI（若距離差為 0 則退回算術平均）
            double weightedAqiSum = 0.0;
            double totalSegDist = 0.0;
            double weightedPm25Sum = 0.0;
            double totalPm25Dist = 0.0;

            for (int i = 0; i < samples.Count - 1; i++)
            {
                double segLen = Math.Max(0.0, samples[i + 1].DistanceKm - samples[i].DistanceKm);
                if (segLen > 0.0)
                {
                    weightedAqiSum += ((samples[i].Aqi + samples[i + 1].Aqi) * 0.5) * segLen;
                    totalSegDist += segLen;

                    if (samples[i].Pm25.HasValue && samples[i + 1].Pm25.HasValue)
                    {
                        weightedPm25Sum += ((samples[i].Pm25.Value + samples[i + 1].Pm25.Value) * 0.5) * segLen;
                        totalPm25Dist += segLen;
                    }
                }
            }

            double avgAqi = totalSegDist > 0.0
                ? weightedAqiSum / totalSegDist
                : samples.Average(s => s.Aqi);

            double? avgPm25 = null;
            if (totalPm25Dist > 0.0)
            {
                avgPm25 = Math.Round(weightedPm25Sum / totalPm25Dist, 1);
            }
            else
            {
                var validPm25 = samples.Where(s => s.Pm25.HasValue).Select(s => s.Pm25.Value).ToList();
                if (validPm25.Count > 0) avgPm25 = Math.Round(validPm25.Average(), 1);
            }

            var maxSample = samples.OrderByDescending(s => s.Aqi).First();
            var minSample = samples.OrderBy(s => s.Aqi).First();
            double? maxPm25 = samples.Any(s => s.Pm25.HasValue)
                ? (double?)Math.Round(samples.Where(s => s.Pm25.HasValue).Max(s => s.Pm25.Value), 1)
                : null;

            double roundedAvgAqi = Math.Round(avgAqi, 1);
            double totalDist = request.TotalDistanceKm > 0.0
                ? Math.Round(request.TotalDistanceKm, 2)
                : samples[samples.Count - 1].DistanceKm;

            string advice;
            if (maxSample.Aqi <= 50)
            {
                advice = "整段路線空氣品質皆為良好，適合騎車、步行或開窗通勤。";
            }
            else if (maxSample.Aqi <= 100)
            {
                advice = string.Format("沿途空氣品質大致普通（最高 AQI {0:F0} 出現在約 {1:F1} km 處），一般民眾可正常通行，極敏感族群可備妥口罩。", maxSample.Aqi, maxSample.DistanceKm);
            }
            else if (maxSample.Aqi <= 150)
            {
                advice = string.Format("沿途部分路段達敏感族群不健康等級（最高 AQI {0:F0}，約 {1:F1} km 處），建議騎乘機車／單車配戴口罩，開車切換車內循環。", maxSample.Aqi, maxSample.DistanceKm);
            }
            else
            {
                advice = string.Format("警戒：沿途出現高污染路段（最高 AQI {0:F0}，約 {1:F1} km 處），強烈建議配戴密合度佳的防護口罩並儘量改選替代路線或大眾運輸。", maxSample.Aqi, maxSample.DistanceKm);
            }

            string publishTime = stations
                .Select(s => s.PublishTime)
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .FirstOrDefault() ?? string.Empty;

            return new RouteEstimateResult
            {
                OriginName = string.IsNullOrWhiteSpace(request.OriginName) ? "起點 A" : request.OriginName.Trim(),
                DestinationName = string.IsNullOrWhiteSpace(request.DestinationName) ? "終點 B" : request.DestinationName.Trim(),
                Method = normalizedMode,
                MethodLabel = normalizedMode == "wind_idw" ? "風場加權 IDW" : "標準 IDW（反距離權重）",
                TotalDistanceKm = totalDist,
                DurationText = request.DurationText ?? string.Empty,
                IsRoadRoute = request.IsRoadRoute,
                SampleCount = samples.Count,
                AverageAqi = roundedAvgAqi,
                MaxAqi = maxSample.Aqi,
                MinAqi = minSample.Aqi,
                MaxAqiDistanceKm = maxSample.DistanceKm,
                AveragePm25 = avgPm25,
                MaxPm25 = maxPm25,
                OverallStatus = AqiHelper.GetStatus(roundedAvgAqi),
                OverallColor = AqiHelper.GetColor(roundedAvgAqi),
                ExposureAdvice = advice,
                PublishTime = publishTime,
                Samples = samples
            };
        }

        /// <summary>
        /// 留一法交叉驗證（LOOCV）：輪流假設每個測站不存在，用其餘測站推估並比對真實 AQI。
        /// </summary>
        public static ModelComparisonMetrics RunLeaveOneOutValidation(
            IList<StationAirQuality> stations,
            int k = 4,
            double power = 2.0)
        {
            if (stations == null || stations.Count < 3)
            {
                return new ModelComparisonMetrics();
            }

            double idwAbsSum = 0.0;
            double idwSqSum = 0.0;
            double windAbsSum = 0.0;
            double windSqSum = 0.0;
            int count = 0;

            for (int i = 0; i < stations.Count; i++)
            {
                var target = stations[i];
                var others = new List<StationAirQuality>(stations.Count - 1);
                for (int j = 0; j < stations.Count; j++)
                {
                    if (j != i) others.Add(stations[j]);
                }

                var idwPred = Estimate(target.Latitude, target.Longitude, others, "idw", k, power, null, false);
                var windPred = Estimate(target.Latitude, target.Longitude, others, "wind_idw", k, power, null, false);

                double idwErr = Math.Abs(idwPred.Aqi - target.Aqi);
                double windErr = Math.Abs(windPred.Aqi - target.Aqi);

                idwAbsSum += idwErr;
                idwSqSum += idwErr * idwErr;
                windAbsSum += windErr;
                windSqSum += windErr * windErr;
                count++;
            }

            double idwMae = Math.Round(idwAbsSum / count, 2);
            double idwRmse = Math.Round(Math.Sqrt(idwSqSum / count), 2);
            double windMae = Math.Round(windAbsSum / count, 2);
            double windRmse = Math.Round(Math.Sqrt(windSqSum / count), 2);

            return new ModelComparisonMetrics
            {
                EvaluatedStations = count,
                IdwMae = idwMae,
                IdwRmse = idwRmse,
                WindIdwMae = windMae,
                WindIdwRmse = windRmse,
                BetterMethod = windMae <= idwMae ? "wind_idw" : "idw"
            };
        }

        private static double? EstimatePollutant(
            List<WeightedStationItem> items,
            Func<StationAirQuality, double?> selector)
        {
            double weightedSum = 0.0;
            double weightTotal = 0.0;

            foreach (var item in items)
            {
                double? value = selector(item.Station);
                if (value.HasValue)
                {
                    weightedSum += value.Value * item.RawWeight;
                    weightTotal += item.RawWeight;
                }
            }

            if (weightTotal <= 0.0) return null;
            return weightedSum / weightTotal;
        }

        private static double? RoundNullable(double? val, int digits)
        {
            return val.HasValue ? (double?)Math.Round(val.Value, digits) : null;
        }

        private static double ToRadians(double degrees)
        {
            return degrees * Math.PI / 180.0;
        }

        private static double ToDegrees(double radians)
        {
            return radians * 180.0 / Math.PI;
        }

        private class WeightedStationItem
        {
            public StationAirQuality Station { get; set; }
            public double DistanceKm { get; set; }
            public double WindFactor { get; set; }
            public bool IsUpwind { get; set; }
            public double RawWeight { get; set; }
        }
    }
}
